/**
 * 会话血缘。
 *
 * ## 能做到什么，做不到什么
 *
 * 实测 DSH 0.3.0-rc.3 的投影缓存（`storages/session_projcache/sessions/*.json`）里，
 * 与会话来源相关的字段**只有一个**：
 *
 * ```json
 * { "identity": { "formatVersion": 4, "createdAt": ..., "cwd": "...",
 *                 "isSeeded": false, "inheritedEventCount": 0 } }
 * ```
 *
 * - `inheritedEventCount`：这个会话从别处继承了多少条事件。> 0 说明它是分支出来的。
 * - **没有父会话 id**，也没有 fork 时间、来源标题。
 *
 * 所以这里只提供「是不是分支会话 + 继承了多长历史」，
 * **不伪造一棵家族树**——没有父 id 却画树，只能靠标题或时间猜，那是假信息。
 */

import fs from 'node:fs';
import path from 'node:path';
import { projCacheFile } from './paths.js';

/**
 * 读一个会话的血缘信息。
 *
 * @param {string} id 会话 id
 * @returns {{ known: boolean, inherited: boolean, inheritedEventCount: number,
 *             createdAt: number | null, cwd: string | null, formatVersion: number | null,
 *             error?: string }}
 */
export function lineageOf(id) {
  const unknown = {
    known: false,
    inherited: false,
    inheritedEventCount: 0,
    createdAt: null,
    cwd: null,
    formatVersion: null,
  };

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(projCacheFile(id), 'utf8'));
  } catch {
    return { ...unknown, error: '没有投影缓存，无法判断来源' };
  }

  const identity = raw && raw.record && raw.record.identity;
  if (!identity) return { ...unknown, error: '投影缓存里没有 identity' };

  const count = Number(identity.inheritedEventCount) || 0;
  return {
    known: true,
    inherited: count > 0,
    inheritedEventCount: count,
    createdAt: Number.isFinite(identity.createdAt) ? Number(identity.createdAt) : null,
    cwd: typeof identity.cwd === 'string' ? identity.cwd : null,
    formatVersion: Number.isFinite(identity.formatVersion) ? Number(identity.formatVersion) : null,
  };
}

/**
 * 按工作区目录批量标注。
 *
 * @param {string} workspaceDir 例如 `...\sessions\--C-Users-...--`
 * @returns {Array<{ id: string, inherited: boolean, inheritedEventCount: number }>}
 */
export function lineageOfWorkspace(workspaceDir) {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(workspaceDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const id = entry.name.replace(/^session-/, '');
    const info = lineageOf(id);
    out.push({ id, inherited: info.inherited, inheritedEventCount: info.inheritedEventCount });
  }
  return out;
}

/** 一句话描述血缘，给 UI 直接用。 */
export function describeLineage(info) {
  if (!info || !info.known) return '来源未知';
  if (!info.inherited) return '独立会话';
  return `分支会话（继承 ${info.inheritedEventCount} 条历史）`;
}
