/**
 * 延后删除队列。
 *
 * 场景：删一个正在运行的会话会被拒绝（最近 60 秒仍有写入）。
 * 与其让用户等一下再手动重试，不如把它排进队列，之后每次操作时顺手重试。
 *
 * 设计取舍：
 * - 队列持久化到数据目录，重启不丢
 * - 每次 `processDeferred` 只尝试一轮，不做后台定时器
 *   （宿主可能随时休眠，定时器靠不住；操作驱动更可控）
 * - 尝试次数超过上限就留在队列里并标记 `stuck`，让用户自己决定
 * - 真正的删除动作由调用方传入，避免 lib 之间循环依赖
 */

import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './paths.js';

const QUEUE_NAME = 'deferred.json';
const MAX_ATTEMPTS = 5;

function queueFile() {
  return path.join(dataDir(), QUEUE_NAME);
}

function readQueue() {
  try {
    const parsed = JSON.parse(fs.readFileSync(queueFile(), 'utf8'));
    if (!parsed || !Array.isArray(parsed.items)) return { version: 1, items: [] };
    return { version: 1, items: parsed.items.filter((i) => i && typeof i.id === 'string') };
  } catch {
    return { version: 1, items: [] };
  }
}

function writeQueue(queue) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(queueFile(), JSON.stringify(queue, null, 2), 'utf8');
}

/** 当前队列内容，最新的在前。 */
export function listDeferred() {
  const queue = readQueue();
  return queue.items.slice().sort((a, b) => String(b.enqueuedAt).localeCompare(String(a.enqueuedAt)));
}

/**
 * 把一个暂时删不掉的会话排进队列。同一个 id 重复入队不叠加，只更新原因。
 *
 * @param {{ id: string, title?: string, reason?: string }} item
 */
export function enqueueDeferred(item) {
  const queue = readQueue();
  const existing = queue.items.find((i) => i.id === item.id);
  if (existing) {
    existing.reason = item.reason ?? existing.reason;
    existing.title = item.title ?? existing.title;
    existing.attempts = 0;
    existing.stuck = false;
    writeQueue(queue);
    return { added: false, total: queue.items.length };
  }
  queue.items.push({
    id: item.id,
    title: item.title ?? '',
    reason: item.reason ?? '',
    enqueuedAt: new Date().toISOString(),
    attempts: 0,
    stuck: false,
  });
  writeQueue(queue);
  return { added: true, total: queue.items.length };
}

/** 从队列里移除（成功删除或用户放弃）。 */
export function removeDeferred(id) {
  const queue = readQueue();
  const before = queue.items.length;
  queue.items = queue.items.filter((i) => i.id !== id);
  if (queue.items.length !== before) writeQueue(queue);
  return queue.items.length !== before;
}

/**
 * 尝试执行队列里的条目。
 *
 * @param {(id: string) => Promise<{ ok: boolean, error?: string }>} deleteFn
 *   真正的删除函数；返回 ok=false 且 error 含「仍」时视为还能再试
 * @returns {Promise<{ tried: number, succeeded: number, succeededIds: string[], remained: number, failed: Array<{id: string, error: string}> }>}
 *   `succeededIds` 供调用方通知界面把对应的行去掉。
 */
export async function processDeferred(deleteFn) {
  const queue = readQueue();
  const failed = [];
  const succeededIds = [];
  let succeeded = 0;
  let tried = 0;

  for (const item of queue.items) {
    if (item.stuck) continue;
    tried += 1;
    let outcome;
    try {
      outcome = await deleteFn(item.id);
    } catch (cause) {
      outcome = { ok: false, error: String((cause && cause.message) || cause) };
    }

    if (outcome && outcome.ok) {
      succeeded += 1;
      succeededIds.push(item.id);
      queue.items = queue.items.filter((i) => i.id !== item.id);
      continue;
    }

    item.attempts = (item.attempts || 0) + 1;
    item.lastError = outcome && outcome.error ? String(outcome.error) : 'unknown';
    // 达到上限后不再自动重试，但保留在队列里让用户看到，而不是悄悄丢掉。
    if (item.attempts >= MAX_ATTEMPTS) item.stuck = true;
    failed.push({ id: item.id, error: item.lastError });
  }

  writeQueue(queue);
  return { tried, succeeded, succeededIds, remained: queue.items.length, failed };
}

/** 清空队列（用户放弃所有待删项时）。 */
export function clearDeferred() {
  const queue = readQueue();
  writeQueue({ version: 1, items: [] });
  return queue.items.length;
}
