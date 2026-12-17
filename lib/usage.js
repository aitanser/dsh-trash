/**
 * 会话 token 用量。
 *
 * 数据来源：`session.*.jsonl.zstd` 里的 `assistant/message` 事件，字段在 `data.usage`。
 *
 * 实测字段语义（不能想当然）：
 * - `inputTokens` / `outputTokens`：**单次**调用的量，可以逐条累加
 * - `totalTokens`：**会话累计**，最后一条的值就是最终总量，累加会算错
 * - `cacheReadTokens`：从缓存读取的部分，出现在第二条起
 *
 * 所以聚合时：in/out 累加，total 取最后一条。
 */

import fs from 'node:fs';
import path from 'node:path';
import { readJournalLines, parseEvents } from './journal.js';

/** 按目录 mtime 缓存，避免每次开面板都把几百个会话全解压一遍。 */
const cache = new Map();

function emptyUsage() {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, totalTokens: 0, messages: 0, sampled: false };
}

/**
 * 统计一个会话目录的 token 用量。
 *
 * @param {string} dir 会话目录绝对路径
 * @returns {{ inputTokens: number, outputTokens: number, cacheReadTokens: number,
 *             totalTokens: number, messages: number, sampled: boolean, error?: string }}
 */
export function sessionUsage(dir) {
  let mtimeMs = 0;
  try {
    mtimeMs = fs.statSync(dir).mtimeMs;
  } catch {
    return { ...emptyUsage(), error: '会话目录不可读' };
  }

  const hit = cache.get(dir);
  if (hit && hit.mtimeMs === mtimeMs) return hit.value;

  const value = emptyUsage();
  try {
    for (const event of parseEvents(readJournalLines(dir))) {
      if (event.type !== 'assistant/message') continue;
      const usage = event.data && event.data.usage;
      if (!usage || typeof usage !== 'object') continue;
      value.messages += 1;
      value.sampled = true;
      value.inputTokens += Number(usage.inputTokens) || 0;
      value.outputTokens += Number(usage.outputTokens) || 0;
      value.cacheReadTokens += Number(usage.cacheReadTokens) || 0;
      // totalTokens 是累计值，用最后一条覆盖，不累加。
      if (Number.isFinite(usage.totalTokens)) value.totalTokens = Number(usage.totalTokens);
    }
  } catch (cause) {
    value.error = String((cause && cause.message) || cause);
  }

  if (cache.size > 500) cache.clear();
  cache.set(dir, { mtimeMs, value });
  return value;
}

/** 清掉缓存（用户点「刷新」时用）。 */
export function invalidateUsage() {
  cache.clear();
}

/**
 * 把多个会话的用量合并成一份汇总。
 *
 * @param {Array<ReturnType<typeof sessionUsage>>} list
 */
export function mergeUsage(list) {
  const total = emptyUsage();
  for (const one of list) {
    if (!one || one.error) continue;
    total.inputTokens += one.inputTokens || 0;
    total.outputTokens += one.outputTokens || 0;
    total.cacheReadTokens += one.cacheReadTokens || 0;
    total.messages += one.messages || 0;
    total.sampled = total.sampled || Boolean(one.sampled);
  }
  return total;
}

/**
 * 估算费用。单价按每百万 token 计，调用方传入当前价目；
 * 这里不写死价格，因为官方价格会变，写死就是给人一个会过期的数字。
 *
 * @param {{inputTokens: number, outputTokens: number, cacheReadTokens: number}} usage
 * @param {{inputPerMillion: number, outputPerMillion: number, cachePerMillion?: number}} price
 */
export function estimateCost(usage, price) {
  if (!price || !Number.isFinite(price.inputPerMillion) || !Number.isFinite(price.outputPerMillion)) return null;
  const cacheRate = Number.isFinite(price.cachePerMillion) ? price.cachePerMillion : price.inputPerMillion;
  const inputCost = (usage.inputTokens / 1e6) * price.inputPerMillion;
  const outputCost = (usage.outputTokens / 1e6) * price.outputPerMillion;
  const cacheCost = (usage.cacheReadTokens / 1e6) * cacheRate;
  return {
    input: inputCost,
    output: outputCost,
    cache: cacheCost,
    total: inputCost + outputCost + cacheCost,
  };
}
