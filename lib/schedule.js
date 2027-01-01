/**
 * 定时任务：删除前快照、还原时重建。
 *
 * 为什么需要这一层：官方删除会连带清掉指向被删会话的定时任务（`dsh-schedule`
 * 监听 `workspace/session-deleted`），内置路径在老宿主上也没有补偿手段。
 * 不备份它，「完全恢复」就缺一角——会话回来了，闹钟没了。
 *
 * 两个方向的形态不是同一套，不能原样搬运：
 * - 快照拿到 `ScheduleCatalogEntry`：已求值（kind + 间隔/时刻/表达式 + 下一次触发）
 * - 重建要 `ScheduleCreateRequest.timing`：规则形态，字段名是 snake_case
 *
 * 所以映射表写死在 `timingOf()` 里，对不上就跳过并记账，绝不「猜一个能跑的」。
 * 已核对（`@deepseek-ai/dsh-schedule` 0.4.1-alpha.2 的 types.d.ts）：
 *
 *   after  : record.afterSeconds  ↔ timing.after_seconds
 *   at     : record.scheduledAt   ↔ timing.at（AtInput 允许 RFC 3339 字符串）
 *   every  : record.everySeconds  ↔ timing.every_seconds
 *   daily  : record.time/timeZone ↔ timing.daily.time / daily.time_zone
 *   weekly : + record.weekdays    ↔ timing.weekly.weekdays
 *   cron   : record.expression    ↔ timing.cron.expression / cron.time_zone
 *   rrule  : record.rrule（DTSTART + RRULE 两行）↔ timing.rrule
 *
 * 已知限制（README 与面板要写，不假装没有）：
 * 1. 还的是「规则」不是「原来的下一次触发时刻」——`every`/`daily` 会以重建时刻重新
 *    对齐锚点，`scheduledAt` 与备份时可能差一个周期。
 * 2. 投递历史（`history()`）没有写入 API，还原后任务没有历史回执。
 * 3. `new_once` 的目标会话 id 由宿主在重建时重新预留，与原来不同（语义一致）。
 */

import { serviceOf } from './backend.js';
import { note } from './log.js';

/** 一条备份里的任务，字段刻意只留重建必需的那些。 */
export const SCHEDULE_META_VERSION = 1;

/**
 * 取 `schedule` 服务。
 *
 * 不写进 `ctx.inject`：没装 schedule bundle 的 profile 上，整条插件不该因为
 * 一个可选依赖而等不到服务（会连回收站面板一起不激活）。
 *
 * @param {any} ctx
 * @returns {any | undefined}
 */
export function scheduleService(ctx) {
  const service = serviceOf(ctx, 'schedule');
  if (!service) return undefined;
  if (typeof service.catalog !== 'function' || typeof service.create !== 'function') return undefined;
  return service;
}

/**
 * 把已求值的 record 翻回创建用的规则形态。
 *
 * @param {any} record `ScheduleCatalogEntry`（含 `kind` 与各自的求值字段）
 * @returns {{ ok: true, timing: any } | { ok: false, reason: string }}
 */
export function timingOf(record) {
  if (!record || typeof record !== 'object') return { ok: false, reason: 'not-an-object' };
  switch (record.kind) {
    case 'after':
      if (!Number.isInteger(record.afterSeconds) || record.afterSeconds <= 0) {
        return { ok: false, reason: 'after 缺少 afterSeconds' };
      }
      return { ok: true, timing: { kind: 'after', after_seconds: record.afterSeconds } };
    case 'at':
      if (typeof record.scheduledAt !== 'string' || record.scheduledAt === '') {
        return { ok: false, reason: 'at 缺少 scheduledAt' };
      }
      return { ok: true, timing: { kind: 'at', at: record.scheduledAt } };
    case 'every':
      if (!Number.isInteger(record.everySeconds) || record.everySeconds <= 0) {
        return { ok: false, reason: 'every 缺少 everySeconds' };
      }
      return { ok: true, timing: { kind: 'every', every_seconds: record.everySeconds } };
    case 'daily':
      if (typeof record.time !== 'string' || typeof record.timeZone !== 'string') {
        return { ok: false, reason: 'daily 缺少 time/timeZone' };
      }
      return {
        ok: true,
        timing: { kind: 'daily', daily: { time: record.time, time_zone: record.timeZone } },
      };
    case 'weekly':
      if (typeof record.time !== 'string' || typeof record.timeZone !== 'string'
        || !Array.isArray(record.weekdays) || record.weekdays.length === 0) {
        return { ok: false, reason: 'weekly 缺少 time/timeZone/weekdays' };
      }
      return {
        ok: true,
        timing: {
          kind: 'weekly',
          weekly: { time: record.time, time_zone: record.timeZone, weekdays: [...record.weekdays] },
        },
      };
    case 'cron':
      if (typeof record.expression !== 'string' || typeof record.timeZone !== 'string') {
        return { ok: false, reason: 'cron 缺少 expression/timeZone' };
      }
      return {
        ok: true,
        timing: { kind: 'cron', cron: { expression: record.expression, time_zone: record.timeZone } },
      };
    case 'rrule':
      if (typeof record.rrule !== 'string' || record.rrule === '') {
        return { ok: false, reason: 'rrule 缺少规则串' };
      }
      return { ok: true, timing: { kind: 'rrule', rrule: record.rrule } };
    default:
      // 未知 kind 说明宿主又加了一种规则：宁可少恢复一条，也不要拿老形态硬塞。
      return { ok: false, reason: `未知的 kind: ${String(record.kind)}` };
  }
}

/**
 * 投递目标从存储形态翻回创建形态。
 *
 * `new_once` 在存储里带着已预留的会话 id，而创建请求不收它（宿主自己预留），
 * 所以这里刻意丢掉 sessionId，只留创建参数。
 *
 * @param {any} target `ScheduleTarget`
 * @returns {any | undefined} `ScheduleTargetRequest`
 */
export function targetOf(target) {
  if (!target || typeof target !== 'object') return undefined;
  if (target.kind === 'session' && typeof target.sessionId === 'string') {
    return { kind: 'session', sessionId: target.sessionId };
  }
  if (target.kind === 'new_once') {
    return target.create && typeof target.create === 'object'
      ? { kind: 'new_once', create: target.create }
      : { kind: 'new_once' };
  }
  if (target.kind === 'new') {
    return target.create && typeof target.create === 'object'
      ? { kind: 'new', create: target.create }
      : { kind: 'new' };
  }
  return undefined;
}

/**
 * 快照一批会话名下的定时任务。
 *
 * 只收「下一次投递落在这批会话上」的任务：`target.kind === 'session'` 且
 * `sessionId` 在集合里。`new` / `new_once` 这类目标是「每次新建会话」，
 * 与会话本体没有绑定关系，删会话不该连带它们，也不该由还原重建。
 *
 * @param {any} ctx
 * @param {readonly string[]} sessionIds 裸会话 id（不带 `session-` 前缀）
 * @returns {Promise<{ available: boolean, tasks: any[], skipped: {id: string, title: string, reason: string}[] }>}
 */
export async function snapshotTasksFor(ctx, sessionIds) {
  const service = scheduleService(ctx);
  const wanted = new Set((sessionIds || []).map((id) => String(id).replace(/^session-/, '')));
  if (!service) return { available: false, tasks: [], skipped: [] };
  if (wanted.size === 0) return { available: true, tasks: [], skipped: [] };

  let entries = [];
  try {
    entries = await service.catalog();
  } catch (cause) {
    note(`读定时任务失败：${(cause && cause.message) || cause}`);
    return { available: true, tasks: [], skipped: [] };
  }

  const tasks = [];
  const skipped = [];
  for (const entry of entries || []) {
    const target = entry && entry.target;
    if (!target || target.kind !== 'session') continue;
    const targetId = String(target.sessionId || '').replace(/^session-/, '');
    if (!wanted.has(targetId)) continue;
    const timing = timingOf(entry);
    if (!timing.ok) {
      skipped.push({ id: String(entry.id || ''), title: String(entry.title || ''), reason: timing.reason });
      continue;
    }
    tasks.push({
      version: SCHEDULE_META_VERSION,
      title: entry.title,
      prompt: entry.prompt,
      timing: timing.timing,
      target: targetOf(target),
      status: entry.status,
      // 只作人读凭据：重建后 id 会变，别拿它对账。
      originalId: String(entry.id || ''),
      originalScheduledAt: entry.scheduledAt,
    });
  }
  return { available: true, tasks, skipped };
}

/**
 * 按备份重建任务。
 *
 * 逐条独立：一条失败不影响其余，失败原因带回给面板与审计。
 * `actorSessionId` 传还原出来的会话本身，宿主据此把它记成「涉及会话」。
 *
 * @param {any} ctx
 * @param {readonly any[]} tasks 备份里 `scheduledTasks`
 * @param {string} [actorSessionId]
 * @returns {Promise<{ rebuilt: string[], failed: {title: string, reason: string}[] }>}
 */
export async function rebuildTasks(ctx, tasks, actorSessionId) {
  const service = scheduleService(ctx);
  const rebuilt = [];
  const failed = [];
  if (!service) {
    for (const task of tasks || []) {
      failed.push({ title: String(task && task.title), reason: '宿主没有 schedule 服务' });
    }
    return { rebuilt, failed };
  }

  for (const task of tasks || []) {
    if (!task || typeof task !== 'object') continue;
    // 备份里存的就是**规则形态**（`timing`），不是 record：别再走一遍 `timingOf`，
    // 那个函数的入参是 catalog 的已求值 record（camelCase + kind），两者不同源。
    const timing = task.timing;
    if (!timing || typeof timing !== 'object' || typeof timing.kind !== 'string') {
      failed.push({ title: String(task.title || ''), reason: '备份里缺少 timing' });
      continue;
    }
    const request = {
      title: task.title,
      prompt: task.prompt,
      timing,
    };
    const target = targetOf(task.target);
    if (target) request.target = target;
    try {
      const created = await service.create(request, actorSessionId);
      rebuilt.push(String((created && created.id) || ''));
    } catch (cause) {
      failed.push({ title: String(task.title || ''), reason: (cause && cause.message) || String(cause) });
    }
  }
  return { rebuilt, failed };
}
