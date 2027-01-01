/**
 * 还原后的「重绑」：把宿主登记、组内位置、归档/置顶、定时任务放回去。
 *
 * 文件回到磁盘只是「找回来了」；要让它在界面上跟删之前一样，还得重建宿主
 * 那边的四样东西。全部走公开接口，不写任何私有存储。
 *
 * 铁律（整个文件围绕它写）：
 *   **文件写回成功后，后续任何一步失败都不许回滚文件。**
 *   文件在盘上 = 用户的数据保住了；其余是「恢复得不完美」，逐项列出来给人看，
 *   而不是整单失败、把人吓回去。
 *
 * 顺序有讲究：
 *   1. attachSession   先让它重新属于某个工作区，否则后面的定位无处可依
 *   2. insertSessionBefore  放回原来的行位置（锚点没了就退到组顶并说明）
 *   3. archiveSession / pinSession  恢复可见性状态
 *   4. rebuildTasks    重建定时任务（独立，失败不影响上面）
 */

import { serviceOf } from './backend.js';
import { note } from './log.js';
import { bare } from './meta.js';
import { rebuildTasks } from './schedule.js';

/** 一步的结果：ok / skipped（这次不需要做）/ failed（做了但没成）。 */
const ok = (detail) => ({ status: 'ok', detail: detail || '' });
const skipped = (reason) => ({ status: 'skipped', reason: reason || '' });
const failed = (reason) => ({ status: 'failed', reason: reason || '' });

/**
 * 还原一条会话的宿主登记。
 *
 * @param {any} ctx
 * @param {any} member `meta.json` 里的一个成员
 * @param {{ knownIds?: Set<string> }} [hints] `knownIds`：本批次里已确认回到磁盘的 id
 * @returns {Promise<{ id: string, steps: Record<string, any>, ok: boolean }>}
 */
export async function rebindMember(ctx, member, hints = {}) {
  const id = bare(member && member.id);
  const steps = {};
  if (!id) return { id: '', steps: {}, ok: false };

  const registry = serviceOf(ctx, 'workspaceRegistry');
  const known = hints.knownIds instanceof Set ? hints.knownIds : new Set([id]);

  // ---- 1. 挂回工作区 -------------------------------------------------------
  let space = null;
  if (!member.workspaceId) {
    steps.attach = skipped('备份里没有工作区归属');
  } else if (!registry || typeof registry.get !== 'function') {
    steps.attach = skipped('宿主没有 workspaceRegistry.get');
  } else {
    space = registry.get(member.workspaceId);
    if (!space) {
      // 原工作区在删除之后被移除了：不能瞎挂到别处，如实说明。
      steps.attach = failed('原工作区已不存在，会话仍在磁盘上但未分组');
    } else if (typeof space.attachSession !== 'function') {
      steps.attach = skipped('宿主的 Workspace 没有 attachSession');
    } else {
      try {
        await space.attachSession(id);
        steps.attach = ok(`挂回工作区 ${member.workspaceId}`);
      } catch (cause) {
        steps.attach = failed((cause && cause.message) || String(cause));
      }
    }
  }

  // ---- 2. 放回原来的行位置 -------------------------------------------------
  if (steps.attach.status !== 'ok') {
    steps.position = skipped('未挂回工作区，位置无从谈起');
  } else if (!member.beforeId) {
    steps.position = ok('原本就是组内最后一条（attach 前置后位置正确）');
  } else if (typeof space.insertSessionBefore !== 'function') {
    steps.position = skipped('宿主的 Workspace 没有 insertSessionBefore');
  } else {
    try {
      await space.insertSessionBefore(id, bare(member.beforeId));
      steps.position = ok(`插到 ${member.beforeId} 之前`);
    } catch (cause) {
      // 锚点自己也可能被单独删过：这时只能落在组顶，如实说明而不是当成致命错误。
      steps.position = skipped(`原锚点已不在成员表，退到组顶（${(cause && cause.message) || cause}）`);
    }
  }

  // ---- 3. 归档 / 置顶 ------------------------------------------------------
  if (!member.archived) {
    steps.archive = skipped('原本未归档');
  } else if (!registry || typeof registry.archiveSession !== 'function') {
    steps.archive = skipped('宿主没有 archiveSession');
  } else {
    try {
      await registry.archiveSession(id);
      steps.archive = ok('恢复归档');
    } catch (cause) {
      steps.archive = failed((cause && cause.message) || String(cause));
    }
  }

  if (!member.pinned) {
    steps.pin = skipped('原本未置顶');
  } else if (!registry || typeof registry.pinSession !== 'function') {
    steps.pin = skipped('宿主没有 pinSession');
  } else {
    try {
      // 置顶集是「最近置顶在前」，单条还原只能把它放回最前；
      // 批次还原时由调用方按 pinIndex 降序依次 pin 才能复原原顺序。
      await registry.pinSession(id);
      steps.pin = ok(member.pinIndex === null ? '恢复置顶' : `恢复置顶（原第 ${member.pinIndex + 1} 位，单条还原只保证置顶状态）`);
    } catch (cause) {
      steps.pin = failed((cause && cause.message) || String(cause));
    }
  }

  // ---- 4. 定时任务 --------------------------------------------------------
  const tasks = Array.isArray(member.scheduledTasks) ? member.scheduledTasks : [];
  if (tasks.length === 0) {
    steps.schedule = skipped('没有备份到定时任务');
  } else {
    try {
      const result = await rebuildTasks(ctx, tasks, id);
      if (result.failed.length === 0) {
        steps.schedule = ok(`重建 ${result.rebuilt.length} 个定时任务`);
      } else {
        steps.schedule = failed(
          `重建 ${result.rebuilt.length} 个，失败 ${result.failed.length} 个：`
          + result.failed.map((f) => `${f.title}（${f.reason}）`).join('；'),
        );
      }
    } catch (cause) {
      steps.schedule = failed((cause && cause.message) || String(cause));
    }
  }

  const okAll = Object.values(steps).every((step) => step.status !== 'failed');
  if (!okAll) {
    note(`rebind ${id} 有未恢复的项：` + Object.entries(steps)
      .filter(([, step]) => step.status === 'failed')
      .map(([name, step]) => `${name}=${step.reason}`).join(', '));
  }
  return { id, steps, ok: okAll };
}

/**
 * 还原一整批（一个回收站条目里的所有会话）。
 *
 * 置顶顺序单独处理：先按原 pinIndex 升序排，再**逆序**逐个 pin，
 * 因为宿主把最近 pin 的排在最前，逆序 pin 才能得到原来的顺序。
 *
 * @param {any} ctx
 * @param {any} meta
 * @param {readonly string[]} restoredIds 已确认回到磁盘的 id（裸）
 * @returns {Promise<{ members: any[], unresolved: string[] }>}
 */
export async function rebindBatch(ctx, meta, restoredIds) {
  const known = new Set((restoredIds || []).map(bare));
  const members = Array.isArray(meta && meta.members) ? meta.members : [];
  const results = [];

  // 先按原顺序处理，让 attach 与位置按成员表的前后关系落位；
  // 置顶在后面统一按 pinIndex 逆序补。
  for (const member of members) {
    const id = bare(member && member.id);
    if (!id || !known.has(id)) continue;
    results.push(await rebindMember(ctx, member, { knownIds: known }));
  }

  const pinned = members
    .filter((m) => m && m.pinned && typeof m.pinIndex === 'number' && known.has(bare(m.id)))
    .sort((a, b) => a.pinIndex - b.pinIndex);
  if (pinned.length > 1) {
    const registry = serviceOf(ctx, 'workspaceRegistry');
    if (registry && typeof registry.pinSession === 'function') {
      // 逆序再 pin 一遍：宿主按「最近置顶在前」排序，逆序后才与原顺序一致。
      for (const member of [...pinned].reverse()) {
        try {
          await registry.pinSession(bare(member.id));
        } catch (cause) {
          note(`重排置顶失败 ${member.id}：${(cause && cause.message) || cause}`);
        }
      }
      for (const result of results) {
        const member = pinned.find((m) => bare(m.id) === result.id);
        if (member && result.steps.pin && result.steps.pin.status === 'ok') {
          result.steps.pin = ok(`恢复置顶（原第 ${member.pinIndex + 1} 位）`);
        }
      }
    }
  }

  const unresolved = results
    .flatMap((result) => Object.entries(result.steps)
      .filter(([, step]) => step.status === 'failed')
      .map(([name, step]) => `${result.id}.${name}: ${step.reason}`));
  return { members: results, unresolved };
}
