/**
 * 会话日志读取。
 *
 * 关键事实：`session.v4.jsonl.zstd` 是**多帧拼接**的 zstd（每次追加写入一帧），
 * 一个 7.6 MB 的文件可能有三千多个帧。Node 的 `zstdDecompressSync` 与
 * `createZstdDecompress` **都只解第一帧**——直接调用只能拿到会话头部一行，
 * 导出因此一直是空的。
 *
 * 做法：按 zstd 帧魔数 `28 b5 2f fd` 切分，逐帧解压再拼接。
 * 魔数理论上可能出现在帧内的压缩数据里，但逐帧解压失败时会被跳过并计数，
 * 不会把错误数据混进结果。
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const JOURNAL_NAME = 'session.v4.jsonl.zstd';

/** 解压后的文本上限：超过就放弃，避免把几百 MB 的会话读进内存。 */
const MAX_TEXT_BYTES = 200 * 1024 * 1024;

/** 找出所有帧起始偏移。 */
function frameStarts(buf) {
  const starts = [];
  for (let i = 0; i <= buf.length - MAGIC.length; i += 1) {
    if (
      buf[i] === MAGIC[0] &&
      buf[i + 1] === MAGIC[1] &&
      buf[i + 2] === MAGIC[2] &&
      buf[i + 3] === MAGIC[3]
    ) {
      starts.push(i);
    }
  }
  return starts;
}

/**
 * 解压整个日志文件为文本。
 *
 * @param {string} file
 * @returns {{ text: string, frames: number, failed: number } | null}
 *   文件不存在返回 null；超过上限返回 `{ text: '', truncated: true }` 形态由调用方判断
 */
export function decompressJournal(file) {
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch {
    return null;
  }
  if (!buf.length) return { text: '', frames: 0, failed: 0 };

  const starts = frameStarts(buf);
  if (!starts.length) {
    // 不是 zstd（或单帧未压缩），按原样当文本处理，交给调用方解析。
    return { text: buf.toString('utf8'), frames: 0, failed: 0 };
  }

  const chunks = [];
  let total = 0;
  let failed = 0;
  for (let k = 0; k < starts.length; k += 1) {
    const begin = starts[k];
    const end = k + 1 < starts.length ? starts[k + 1] : buf.length;
    let piece;
    try {
      piece = zlib.zstdDecompressSync(buf.subarray(begin, end));
    } catch {
      failed += 1;
      continue;
    }
    if (total + piece.length > MAX_TEXT_BYTES) {
      return { text: '', frames: starts.length, failed, truncated: true };
    }
    chunks.push(piece);
    total += piece.length;
  }
  return { text: Buffer.concat(chunks).toString('utf8'), frames: starts.length, failed };
}

/**
 * 读出一个会话目录的日志行。
 *
 * @param {string} dir 会话目录
 * @param {string} [journalName] 默认 session.v4.jsonl.zstd
 * @returns {string[] | null} 行数组；目录无日志时返回 null
 */
export function readJournalLines(dir, journalName = JOURNAL_NAME) {
  const file = path.join(dir, journalName);
  const result = decompressJournal(file);
  if (result === null) return null;
  if (result.truncated) return null;
  return result.text.split('\n').filter((line) => line.trim().length > 0);
}

/** 逐行解析 JSON，跳过坏行。 */
/**
 * 只读会话日志的头部事件，不解压整个文件。
 *
 * 首行在第一帧里，所以单帧解压就够——扫描几百个会话时，
 * 全解压（每个可能几 MB）会慢到不可用。
 *
 * 实测 0.3.0-rc.3 的头部字段里，与会话来源有关的只有：
 * - `parentSession`：父会话 id，带 `session-` 前缀；只有分支/子代理会话才有
 * - `origin`：来源类型，实测值为 `subagent`
 * - `delegationDepth`：委派层级，0 表示顶层
 * - `isSeeded`：是否种子会话
 *
 * @param {string} dir 会话目录
 * @returns {Record<string, unknown> | null}
 */
export function readJournalHeader(dir) {
  const file = path.join(dir, JOURNAL_NAME);
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch {
    return null;
  }

  let text;
  try {
    const out = zstdDecompressSync(buf);
    text = Buffer.isBuffer(out) ? out.toString('utf8') : String(out);
  } catch {
    try {
      text = decompressJournal(file).text;
    } catch {
      return null;
    }
  }

  const nl = text.indexOf('\n');
  const first = nl === -1 ? text : text.slice(0, nl);
  try {
    const parsed = JSON.parse(first);
    return parsed && parsed.type === 'session' ? parsed : null;
  } catch {
    return null;
  }
}

export function* parseEvents(lines) {
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      yield JSON.parse(trimmed);
    } catch {
      // 坏行跳过：日志是追加写的，末尾可能截断。
    }
  }
}

/** 导出名，供调用方判断日志文件名。 */
export const JOURNAL = JOURNAL_NAME;
