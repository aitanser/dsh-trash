/**
 * 跨进程变更锁。
 *
 * 为什么需要：两个浏览器标签同时删同一个会话，或一个删一个还原，
 * 会让备份目录撞名、回收站条目重复、审计记录顺序错乱。
 *
 * 实现：数据目录放一个 `.lock` 文件，用 'wx' 独占创建。
 * 拿不到就短暂重试；超过时限直接报错，**不静默跳过**——
 * 跳过会让调用方以为自己成功了。
 */

import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './paths.js';

const LOCK_NAME = '.lock';
const RETRY_MS = 60;
const STALE_MS = 60_000;

function lockFile() {
  return path.join(dataDir(), LOCK_NAME);
}

/** 读锁文件里的时间戳；文件不存在或内容坏了返回 0。 */
function lockAge(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    const at = Number.parseInt(text, 10);
    return Number.isFinite(at) ? Date.now() - at : Date.now();
  } catch {
    return 0;
  }
}

function tryAcquire(file) {
  try {
    const fd = fs.openSync(file, 'wx');
    fs.writeSync(fd, String(Date.now()));
    fs.closeSync(fd);
    return true;
  } catch (cause) {
    if (cause && cause.code === 'EEXIST') {
      // 上一个进程崩溃留下的锁：超过 60 秒视为失效，直接接管。
      if (lockAge(file) > STALE_MS) {
        try {
          fs.unlinkSync(file);
          return tryAcquire(file);
        } catch {
          return false;
        }
      }
      return false;
    }
    throw cause;
  }
}

function release(file) {
  try {
    fs.unlinkSync(file);
  } catch {
    // 已经被清理或从未创建：释放是幂等的。
  }
}

/**
 * 拿锁执行 `fn`。拿不到锁时最多等 `timeoutMs`，超时抛错。
 *
 * 支持两种调用形式，因为两者都直观：
 *   withLock(async () => {...}, { label: 'delete' })
 *   withLock('delete', async () => {...})
 *
 * @param {Function|string} fnOrLabel 临界区函数，或标签字符串
 * @param {Function|object} [fnOrOptions] 旧式调用时的临界区函数，新式调用时的选项
 * @param {object} [maybeOptions] 旧式调用时的选项
 * @returns {Promise<any>}
 */
export async function withLock(fnOrLabel, fnOrOptions, maybeOptions) {
  let fn;
  let options;
  if (typeof fnOrLabel === 'function') {
    fn = fnOrLabel;
    options = fnOrOptions || {};
  } else {
    options = { ...(maybeOptions || {}), label: String(fnOrLabel) };
    fn = fnOrOptions;
  }
  if (typeof fn !== 'function') {
    throw new Error('withLock 需要一个函数作为要保护的逻辑');
  }
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 5_000;
  const label = options.label ?? 'mutation';
  const file = lockFile();
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    if (tryAcquire(file)) break;
    if (Date.now() >= deadline) {
      throw new Error(`另一个操作正在进行中（${label} 等锁超过 ${timeoutMs} ms）`);
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }

  try {
    return await fn();
  } finally {
    release(file);
  }
}

/** 只读锁状态，供诊断与 UI 显示。 */
export function lockStatus() {
  const file = lockFile();
  try {
    const age = Date.now() - Number.parseInt(fs.readFileSync(file, 'utf8'), 10);
    return { held: true, ageMs: Number.isFinite(age) ? age : null };
  } catch {
    return { held: false, ageMs: null };
  }
}
