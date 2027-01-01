/**
 * 回收站条目的元信息：还原时要重建的宿主登记。
 *
 * 为什么必须在**删除前**采集：删完之后 `registry.resolveBySession(id)` 返回
 * undefined，工作区成员表里那一行已经被摘掉——那时候再想问「它原来在哪个
 * 工作区、第几行」就永远问不到了。所以采集只能发生在备份那一刻。
 *
 * 这些信息全是宿主的公开接口（`0.2.0-rc.1` 起就有），不碰任何私有存储：
 *   registry.list()               → 工作区与成员顺序
 *   registry.resolveBySession(id) → 会话属于哪个工作区
 *   registry.archivedSessionIds   → 是否归档
 *   registry.pinnedSessionIds     → 是否置顶（含顺序）
 *   schedule.catalog()            → 挂在它名下的定时任务
 *
 * 拿不到就写 null 并记一条 skipped，还原时对应那一项标「未恢复」——
 * 不猜、不补默认值。
 */

import fs from 'node:fs';
import path from 'node:path';

import { serviceOf } from './backend.js';
import { note } from './log.js';
import { snapshotTasksFor } from './schedule.js';

/** 元信息文件名，放在回收站戳目录根部（与会话目录并列，不污染会话结构）。 */
export const META_FILE_NAME = 'meta.json';

/** 结构版本：以后改字段要升它，读取端按版本分支。 */
export const META_VERSION = 1;

/**
 * 会话 id 原样返回。
 *
 * 宿主的 SessionId 与磁盘目录名、日志首行的 `header.id` 三者一致，
 * 而且**两种形态都真实存在**（实测 285 个会话里 271 个带 `session-`、14 个是裸 uuid）。
 * 所以不能靠剥前缀「归一」——剥了会让 271 个会话在宿主的 header 索引里查不到。
 * 这个函数保留成恒等映射，只用于表达「这里要的是宿主 id」。
 */
export function bare(id) {
  return String(id || '');
}

/**
 * 读一个工作区注册表。
 *
 * @param {any} ctx
 * @returns {any | undefined}
 */
function registryOf(ctx) {
  const registry = serviceOf(ctx, 'workspaceRegistry');
  return registry && typeof registry.list === 'function' ? registry : undefined;
}

/** 安全读一个 getter 数组，拿不到就给空数组。 */
function idList(registry, key) {
  try {
    const value = registry && registry[key];
    return Array.isArray(value) ? value.map(bare) : [];
  } catch {
    return [];
  }
}

/**
 * 采集一条会话的宿主登记。
 *
 * @param {any} ctx
 * @param {string} id 裸会话 id
 * @returns {{ member: any, skipped: string[] }}
 */
export function snapshotOne(ctx, id) {
  const wanted = bare(id);
  const member = {
    id: wanted,
    workspaceId: null,
    // 组内位置：`beforeId` 是它后面那一条（插入时用 insertSessionBefore 放回去）；
    // `index` 只作没有锚点时的近似落点。
    beforeId: null,
    index: null,
    archived: false,
    pinned: false,
    pinIndex: null,
    scheduledTasks: [],
  };
  const skipped = [];
  const registry = registryOf(ctx);
  if (!registry) {
    skipped.push('宿主没有 workspaceRegistry，跳过工作区/归档/置顶');
    return { member, skipped };
  }

  try {
    const spaces = registry.list() || [];
    for (const space of spaces) {
      const ids = Array.isArray(space && space.sessionIds) ? space.sessionIds.map(bare) : [];
      const at = ids.indexOf(wanted);
      if (at === -1) continue;
      member.workspaceId = String(space.id || '') || null;
      member.index = at;
      // 成员表是「新的在前」，所以「后面那一条」是 at+1；没有就说明它是最后一条。
      member.beforeId = at + 1 < ids.length ? bare(ids[at + 1]) : null;
      break;
    }
    if (member.workspaceId === null) {
      // 可能是子代理/侧边对话：它们本来就不在成员表里，不算失败。
      skipped.push('不在任何工作区成员表里（子代理或侧边对话属正常）');
    }
  } catch (cause) {
    skipped.push(`读工作区失败：${(cause && cause.message) || cause}`);
  }

  const archived = idList(registry, 'archivedSessionIds');
  member.archived = archived.includes(wanted);
  const pinned = idList(registry, 'pinnedSessionIds');
  member.pinIndex = pinned.includes(wanted) ? pinned.indexOf(wanted) : null;
  member.pinned = member.pinIndex !== null;

  return { member, skipped };
}

/**
 * 采集整批会话（根 + 子代理 + 侧边对话）的元信息，并带上它们的定时任务。
 *
 * 定时任务只挂在根会话上（子代理不投递），所以整批只查一次。
 *
 * @param {any} ctx
 * @param {readonly string[]} members 裸 id 列表
 * @param {{ backend?: string }} [extra]
 * @returns {Promise<any>}
 */
export async function snapshotMeta(ctx, members, extra = {}) {
  const ids = (members || []).map(bare);
  const out = {
    version: META_VERSION,
    takenAt: new Date().toISOString(),
    backend: extra.backend || 'unknown',
    rootId: ids[0] || null,
    members: [],
    skipped: [],
  };
  for (const id of ids) {
    const { member, skipped } = snapshotOne(ctx, id);
    for (const reason of skipped) out.skipped.push(`${id}: ${reason}`);
    out.members.push(member);
  }

  const tasks = await snapshotTasksFor(ctx, ids);
  if (!tasks.available) {
    out.skipped.push('宿主没有 schedule 服务，定时任务未备份');
  } else {
    if (!out.members[0]) out.members.push({ id: ids[0] || null });
    // 任务绑定的是「哪个会话收到投递」，所以按 target 会话归到对应成员上；
    // 找不到目标成员就挂在根上（还原时统一重建，位置不影响结果）。
    for (const task of tasks.tasks) {
      const targetId = bare(task && task.target && task.target.sessionId);
      const owner = out.members.find((m) => m.id === targetId) || out.members[0];
      if (!owner.scheduledTasks) owner.scheduledTasks = [];
      owner.scheduledTasks.push(task);
    }
    for (const miss of tasks.skipped) {
      out.skipped.push(`定时任务 ${miss.title || miss.id} 未备份：${miss.reason}`);
    }
  }
  return out;
}

/**
 * 写元信息。
 *
 * 写失败不抛：备份本身已经完成，元信息丢了只是「还原不够完整」，
 * 不该因此让删除失败（用户要的是删掉，不是完美的回收站条目）。
 *
 * @param {string} entryDir 回收站戳目录
 * @param {any} meta
 * @returns {boolean} 是否写成功
 */
export function writeMeta(entryDir, meta) {
  try {
    fs.mkdirSync(entryDir, { recursive: true });
    fs.writeFileSync(path.join(entryDir, META_FILE_NAME), `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
    return true;
  } catch (cause) {
    note(`写 meta.json 失败：${(cause && cause.message) || cause}`);
    return false;
  }
}

/**
 * 读元信息。旧版本留下的回收站条目没有这个文件，返回 null 由调用方降级。
 *
 * @param {string} entryDir
 * @returns {any | null}
 */
export function readMeta(entryDir) {
  const file = path.join(entryDir, META_FILE_NAME);
  try {
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.version !== META_VERSION) {
      note(`meta.json 结构版本不符（${parsed.version}），按旧格式处理`);
      return null;
    }
    return parsed;
  } catch (cause) {
    note(`读 meta.json 失败：${(cause && cause.message) || cause}`);
    return null;
  }
}
