/**
 * 工作区级操作：列出、清空。
 *
 * 「删除工作区」比「删除会话」危险得多——它一次影响几十上百个会话。
 * 所以这里的实现刻意保守：
 * - 只删会话目录，不动工作区目录本身（DSH 自己维护那个）
 * - 强制备份，不允许关闭
 * - 返回逐条结果，不吞掉失败
 */

import fs from 'node:fs';
import path from 'node:path';
import { sessionsRoot, workspaceKeys } from './paths.js';
import { measure } from './measure.js';
import { note } from './log.js';

/** 工作区编码（`--C-Users-...--`）还原成可读路径，失败时原样返回。 */
export function decodeWorkspaceKey(key) {
  if (typeof key !== 'string') return '';
  const trimmed = key.replace(/^--/, '').replace(/--$/, '');
  if (!trimmed) return '';
  // 编码规则：盘符与分隔符都变成 `-`，无法完全无损还原；
  // 这里只做「看起来像路径」的粗还原，仅用于显示。
  const guess = trimmed.replace(/-([A-Za-z])-/g, (_, d) => ':' + d.toLowerCase() + '\\').replace(/-/g, '\\');
  return trimmed.startsWith('C-') ? guess : trimmed;
}

/**
 * 列出所有工作区及其规模。
 *
 * @returns {Array<{ key: string, display: string, sessionCount: number, sizeBytes: number, lastActive: number }>}
 */
export function listWorkspaces() {
  const root = sessionsRoot();
  const out = [];
  for (const key of workspaceKeys()) {
    const dir = path.join(root, key);
    let sessionCount = 0;
    let sizeBytes = 0;
    let lastActive = 0;
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        sessionCount += 1;
        const one = path.join(dir, entry.name);
        try {
          const { bytes } = measure(one);
          sizeBytes += bytes;
          const st = fs.statSync(one);
          if (st.mtimeMs > lastActive) lastActive = st.mtimeMs;
        } catch {
          // 单个会话读不到不影响工作区整体统计。
        }
      }
    } catch (cause) {
      note(`listWorkspaces: 读 ${key} 失败：${cause.message || cause}`);
      continue;
    }
    out.push({
      key,
      display: decodeWorkspaceKey(key),
      sessionCount,
      sizeBytes,
      lastActive,
    });
  }
  return out.sort((a, b) => b.sizeBytes - a.sizeBytes);
}

/**
 * 清空一个工作区的全部会话（保留工作区目录本身）。
 *
 * @param {string} key 工作区编码
 * @param {{ deleteOne: (id: string, opts: object) => Promise<object>, dryRun?: boolean }} deps
 *   删除动作由调用方注入，避免与 session.js 形成循环依赖
 * @returns {Promise<{ key: string, total: number, deleted: number, failed: Array<{ id: string, error: string }>, freedBytes: number, dryRun: boolean }>}
 */
export async function clearWorkspace(key, deps) {
  const root = sessionsRoot();
  const dir = path.join(root, key);
  if (!workspaceKeys().includes(key)) {
    throw new Error('工作区不存在');
  }
  if (!fs.existsSync(dir)) {
    throw new Error('工作区目录不存在');
  }

  const ids = [];
  let freedBytes = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    ids.push(entry.name);
    try {
      freedBytes += measure(path.join(dir, entry.name)).bytes;
    } catch {
      // 体积统计失败不影响删除，只是估算偏小。
    }
  }

  if (deps.dryRun) {
    return { key, total: ids.length, deleted: 0, deletedIds: [], failed: [], freedBytes, dryRun: true };
  }

  const failed = [];
  const deletedIds = [];
  let deleted = 0;
  for (const id of ids) {
    let outcome;
    try {
      // 工作区级删除强制备份，调用方无法关闭——这是这条路径唯一的安全网。
      outcome = await deps.deleteOne(id, { backup: true });
    } catch (cause) {
      outcome = { ok: false, error: String((cause && cause.message) || cause) };
    }
    if (outcome && outcome.ok) {
      deleted += 1;
      deletedIds.push(id);
    } else failed.push({ id, error: (outcome && outcome.error) || 'unknown' });
  }

  note(`clearWorkspace ${key}: 共 ${ids.length}，删除 ${deleted}，失败 ${failed.length}，释放约 ${freedBytes} 字节`);
  return { key, total: ids.length, deleted, deletedIds, failed, freedBytes, dryRun: false };
}
