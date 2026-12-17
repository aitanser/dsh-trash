import fs from 'node:fs';
import zlib from 'node:zlib';

export function readJournalLines(dir) {
  const file = path.join(dir, JOURNAL);
  const st = statSafe(file);
  if (!st) return null;
  try {
    const raw = fs.readFileSync(file);
    const text = zlib.zstdDecompressSync(raw).toString('utf8');
    return text.split('\n').filter((line) => line.trim().length > 0);
  } catch (cause) {
    note(`decompress failed for ${file}: ${cause.message}`);
    return null;
  }
}

export function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    if (typeof block.text === 'string') parts.push(block.text);
    else if (typeof block.content === 'string') parts.push(block.content);
  }
  return parts.join('\n');
}

/** Best-effort markdown rendering; returns null when the journal is unreadable. */
export function renderMarkdown(id, dir) {
  const lines = readJournalLines(dir);
  if (!lines) return null;
  const chunks = [];
  let title = '';
  for (const line of lines) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const body = event && typeof event === 'object' ? event : {};
    const message = body.message && typeof body.message === 'object' ? body.message : body;
    const role = message.role || body.role;
    const text = textOf(message.content ?? body.content);
    if (!text) continue;
    if (!title && role === 'user') title = text.split('\n')[0].slice(0, 80);
    if (role === 'user' || role === 'assistant') {
      chunks.push(`## ${role === 'user' ? '提问' : '回答'}\n\n${text}`);
    }
  }
  const head = `# ${title || id}\n\n> 由 dsh-cleanup 于 ${new Date().toISOString()} 导出\n\n`;
  return head + chunks.join('\n\n');
}
