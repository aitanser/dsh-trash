/**
 * 把「某个会话在磁盘上出现 / 消失」这件事通报给浏览器端。
 *
 * 为什么需要它：宿主没有删除会话的 API，侧栏的会话列表由客户端 store 持有，
 * 只在启动或 WebSocket 重连时整表重拉一次，之后靠 `api-session/*` 推送增量维护。
 * 插件把目录删掉后不发这条通知，侧栏就会一直留着已经不存在的行——
 * 过去只能刷新整页（或重启 DSH）才能让它消失。
 *
 * 事件名与载荷都在转发白名单里（@deepseek-ai/dsh-api-remotes 的
 * API_REMOTE_FORWARDED_EVENTS）。转发器是对事件名 `ctx.on(...)` 的全局监听，
 * 所以任何插件 emit 同名事件都会被送到前端，不是只有声明者能发。
 *
 * 载荷必须是 lossless JSON：SessionId 是字符串，updatedAt 是毫秒数。
 */

import { locate } from './session.js';
import { newestFileTime } from './measure.js';
import { readJournalHeader } from './journal.js';

/**
 * 界面侧的 SessionId 带 `session-` 前缀，插件内部的 id 是裸 UUID。
 * 不补前缀，`api-session/removed` 就匹配不到任何一行——静默失效。
 *
 * @param {string} id 裸 id 或已带前缀的 id
 * @returns {string}
 */
export function wireSessionId(id) {
  const raw = String(id || '');
  return raw.startsWith('session-') ? raw : `session-${raw}`;
}

/** 插件内部的裸 id，供审计与日志使用。 */
export function bareSessionId(id) {
  return String(id || '').replace(/^session-/, '');
}

/**
 * 通知界面：这个会话已经从列表里去掉。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {string} id
 */
export function announceRemoved(ctx, id) {
  if (!ctx || typeof ctx.emit !== 'function' || !id) return;
  try {
    ctx.emit('api-session/removed', wireSessionId(id));
  } catch {
    // 通知失败不影响删除结果；下一次整表重拉会把这一行清掉。
  }
}

/**
 * 通知界面：这个会话回来了（还原备份后）。
 *
 * summary 的必填字段按 SessionSummary 契约给全，`cwd` 从会话日志首行读——
 * 缺了它行会挂不到工作区下面。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {string} id
 */
export function announceAdded(ctx, id) {
  if (!ctx || typeof ctx.emit !== 'function' || !id) return;
  const found = locate(id);
  if (!found) return;
  const header = readJournalHeader(found.dir) || {};
  const updatedAt = newestFileTime(found.dir);
  const summary = {
    sessionId: wireSessionId(id),
    // mtimeMs 带小数，契约里是毫秒整数；不取整会让客户端按小数比较排序。
    updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? Math.round(updatedAt) : Date.now(),
    running: false,
    blank: false,
    agentAvailable: false,
    ...(typeof header.cwd === 'string' && header.cwd ? { cwd: header.cwd } : {}),
  };
  try {
    ctx.emit('api-session/added', summary);
  } catch {
    // 同上：通知是尽力而为的。
  }
}
