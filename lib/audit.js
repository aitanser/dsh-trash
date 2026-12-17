/**
 * 只增审计日志。
 *
 * 与 note() 的分工：`note` 是给人看的排障流水，格式随性；
 * `audit` 是给事后追溯用的凭证，每行一个 JSON，字段固定。
 *
 * 记录什么：动作、会话 id、标题、体积、备份路径、结果、错误原因、时间。
 * 为什么不做轮转：审计日志的价值在于完整。它比排障日志小得多（每次操作一行），
 * 攒到 10 MB 需要几万次操作。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './paths.js';

const AUDIT_NAME = 'audit.jsonl';

function auditFile() {
  return path.join(dataDir(), AUDIT_NAME);
}

/**
 * 备份内容指纹，用于事后核对「还原出来的是不是当初那份」。
 *
 * 传入的路径是**备份目录**，不是文件——以前直接 `readFileSync(dir)` 会抛
 * EISDIR 并被 catch 吞掉，指纹因此永远是空字符串：README 与 awesome 条目都
 * 写着「含备份内容的 sha256 指纹」，实际一条都没有。
 *
 * 目录按「相对路径 + 内容」依次喂给同一个哈希，顺序按名字排序保证可复现。
 *
 * @param {string} target 文件或目录
 * @returns {string|null} 前 16 位十六进制指纹；读不到时 null
 */
export function fingerprint(target) {
  try {
    const hash = crypto.createHash('sha256');
    const st = fs.statSync(target);
    if (st.isDirectory()) {
      const walk = (dir, prefix) => {
        const entries = fs
          .readdirSync(dir, { withFileTypes: true })
          .sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
          const full = path.join(dir, entry.name);
          const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
          if (entry.isDirectory()) {
            walk(full, rel);
            continue;
          }
          hash.update(rel);
          hash.update('\0');
          hash.update(fs.readFileSync(full));
        }
      };
      walk(target, '');
    } else {
      hash.update(fs.readFileSync(target));
    }
    return hash.digest('hex').slice(0, 16);
  } catch {
    return null;
  }
}

/**
 * 追加一条审计记录。写盘失败不抛错——审计不该阻断业务，
 * 但要在排障日志里留痕。
 *
 * @param {object} entry
 * @param {string} entry.action    delete | batch | restore | purge | purge-all | defer | workspace-delete
 * @param {string} [entry.sessionId] 会话 id（也接受旧字段名 `id`）
 * @param {string} [entry.title]
 * @param {number} [entry.sizeBytes]
 * @param {string} [entry.backup]
 * @param {'ok'|'failed'|'skipped'} [entry.result] 也接受旧字段 `ok: boolean`
 * @param {string} [entry.error]
 * @param {object} [entry.extra]
 */
export function audit(entry) {
  // 调用方有的传 `sessionId`/`result`，有的传 `id`/`ok`。以前下发的是后者，
  // 而这里只读前者——日志里 `sessionId` 与 `result` 因此始终缺失，
  // 界面的「结果」列永远是空的。两种写法都在这里归一化，任一种都不会丢字段。
  const sessionId = entry.sessionId || entry.id || '';
  const result =
    entry.result || (entry.ok === false ? 'failed' : 'ok');
  const record = {
    at: new Date().toISOString(),
    action: entry.action,
    result,
    ...(sessionId ? { sessionId } : {}),
    ...(entry.title ? { title: entry.title } : {}),
    ...(Number.isFinite(entry.sizeBytes) ? { sizeBytes: entry.sizeBytes } : {}),
    ...(entry.backup ? { backup: entry.backup } : {}),
    ...(entry.backupSha ? { backupSha: entry.backupSha } : {}),
    ...(entry.detail ? { detail: entry.detail } : {}),
    ...(entry.error ? { error: entry.error } : {}),
    ...(entry.extra ? { extra: entry.extra } : {}),
  };
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.appendFileSync(auditFile(), JSON.stringify(record) + '\n', 'utf8');
  } catch {
    // 审计写失败不能让删除/还原失败，调用方只关心业务结果。
  }
}

/**
 * 读最近 N 条审计记录，最新在前。供 UI 与排障使用。
 *
 * @param {number} [limit]
 * @returns {Array<object>}
 */
export function readAudit(limit = 200) {
  try {
    const text = fs.readFileSync(auditFile(), 'utf8');
    const rows = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        rows.push(JSON.parse(line));
      } catch {
        // 半行（进程被杀）跳过，不让一条坏记录挡住整份日志。
      }
    }
    rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return rows.slice(0, limit);
  } catch {
    return [];
  }
}
