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

/** 会话日志的内容指纹，用于事后核对「备份的是不是当初那份」。 */
export function fingerprint(filePath) {
  try {
    const buf = fs.readFileSync(filePath);
    return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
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
 * @param {string} [entry.sessionId]
 * @param {string} [entry.title]
 * @param {number} [entry.sizeBytes]
 * @param {string} [entry.backup]
 * @param {'ok'|'failed'|'skipped'} entry.result
 * @param {string} [entry.error]
 * @param {object} [entry.extra]
 */
export function audit(entry) {
  const record = {
    at: new Date().toISOString(),
    action: entry.action,
    result: entry.result,
    ...(entry.sessionId ? { sessionId: entry.sessionId } : {}),
    ...(entry.title ? { title: entry.title } : {}),
    ...(Number.isFinite(entry.sizeBytes) ? { sizeBytes: entry.sizeBytes } : {}),
    ...(entry.backup ? { backup: entry.backup } : {}),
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
