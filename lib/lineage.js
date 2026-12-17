/**
 * 会话血缘。
 *
 * ## 数据在哪
 *
 * 实测 DSH 0.3.0-rc.3：`parentSession` 在**会话日志的首行**（`session` 事件），
 * 不在投影缓存里。首行形如：
 *
 * ```json
 * { "type": "session", "id": "44072c58-...",
 *   "parentSession": "session-8159e8e4-...",   ← 父会话 id
 *   "origin": "subagent",                       ← 来源类型
 *   "delegationDepth": 1,
 *   "agentPreset": "cordis" }
 * ```
 *
 * 只取首行就够，用 `readJournalHeader` 单帧解压，不解整个日志。
 *
 * ## 为什么不画家族树
 *
 * `parentSession` 是**指向父级的单向引用**。要画树，得对每个会话反查「谁的孩子」，
 * 也就是扫全部会话。实测 401 个会话里只有 4 个带这个字段——为 4 条边扫 401 个文件、
 * 画一棵稀疏到看不清的树，不值得。
 *
 * 所以这里只回答两件事：**它是不是分支出来的、父级是谁**。
 * 需要树的时候，UI 可以基于这里返回的 parentSession 自己按需反查。
 */

import { readJournalHeader } from './journal.js';

const UNKNOWN = Object.freeze({
  known: false,
  inherited: false,
  parentSession: null,
  origin: null,
  delegationDepth: 0,
  agentPreset: null,
});

/**
 * @param {string} dir 会话目录（`sessions/<workspace>/<id>`）
 */
export function lineageOf(dir) {
  const header = readJournalHeader(dir);
  if (!header) return { ...UNKNOWN };

  const parent = typeof header.parentSession === 'string' && header.parentSession !== ''
    ? header.parentSession
    : null;

  return {
    known: true,
    inherited: parent !== null,
    parentSession: parent,
    origin: typeof header.origin === 'string' ? header.origin : null,
    delegationDepth: Number(header.delegationDepth) || 0,
    agentPreset: typeof header.agentPreset === 'string' ? header.agentPreset : null,
  };
}

/**
 * 把 `session-<uuid>` 形态的父级引用归一成裸 id，方便比对。
 *
 * @param {string | null} ref
 */
export function normalizeSessionRef(ref) {
  if (typeof ref !== 'string' || ref === '') return null;
  return ref.startsWith('session-') ? ref.slice('session-'.length) : ref;
}

/**
 * 给 UI 用的一句话。
 *
 * @param {ReturnType<typeof lineageOf>} info
 * @param {(id: string) => string} [titleOf] 可选：把父级 id 换成标题
 */
export function describeLineage(info, titleOf) {
  if (!info || !info.known) return '来源未知';
  if (!info.inherited) {
    return info.delegationDepth > 0 ? `子代理（层级 ${info.delegationDepth}）` : '独立会话';
  }
  const parentId = normalizeSessionRef(info.parentSession);
  const shown = titleOf && parentId ? titleOf(parentId) : null;
  const label = shown || parentId || info.parentSession;
  const kind = info.origin === 'subagent' ? '子代理' : '分支';
  return `${kind}会话，父级：${label}`;
}
