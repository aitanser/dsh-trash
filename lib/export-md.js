/**
 * 会话日志 → Markdown。
 *
 * 事件结构（实测）：
 *   { type: 'assistant/message', seq, time, data: { turn, step, message: { role, content: [...] } } }
 *   { type: 'user/message',      seq, time, data: { message: { role: 'user', content: ... } } }
 *   { type: 'session/title',     seq, time, data: { title } }
 *
 * 容易踩的两个坑：
 * 1. 正文在 `data.message`，不在顶层 `message`——早期实现读顶层，导出永远是空。
 * 2. `content` 数组里混着 `reasoning`（思考过程），导出时应当跳过，
 *    否则一份对话会被模型的长篇内心独白淹没。
 */

import { readJournalLines } from './journal.js';

export { readJournalLines };

/** 从 content 里取可读正文：跳过 reasoning，保留 text，工具调用只留标记。 */
export function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    if (block.type === 'reasoning') continue;
    if (typeof block.text === 'string') {
      parts.push(block.text);
    } else if (block.type === 'tool_use' || block.type === 'tool-call') {
      parts.push(`> [调用工具 ${block.name || '未命名'}]`);
    } else if (typeof block.content === 'string') {
      parts.push(block.content);
    }
  }
  return parts.join('\n').trim();
}

/**
 * 把一个会话目录渲染成 Markdown。
 *
 * @param {string} id 会话 id，仅用于标题兜底
 * @param {string} dir 会话目录
 * @returns {string | null} 日志不可读时返回 null
 */
export function renderMarkdown(id, dir) {
  const lines = readJournalLines(dir);
  if (!lines) return null;

  const chunks = [];
  let title = '';
  let createdAt = null;

  for (const line of lines) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (!event || typeof event !== 'object') continue;

    // 头部行：取创建时间和会话 id
    if (event.type === 'session' && typeof event.createdAt === 'number') {
      createdAt = createdAt ?? event.createdAt;
      continue;
    }

    // 标题事件：最可靠的标题来源
    if (event.type === 'session/title') {
      const t = event.data && event.data.title;
      if (typeof t === 'string' && t.trim() && !title) title = t.trim().slice(0, 120);
      continue;
    }

    // 消息在 data.message 里，不在顶层
    const data = event.data && typeof event.data === 'object' ? event.data : event;
    const message = data.message && typeof data.message === 'object' ? data.message : data;
    const role = message.role || data.role;
    const text = textOf(message.content ?? data.content);
    if (!text) continue;

    if (!title && role === 'user') {
      const first = text.split('\n')[0].trim().slice(0, 80);
      if (first) title = first;
    }
    if (role === 'user' || role === 'assistant') {
      chunks.push(`## ${role === 'user' ? '提问' : '回答'}\n\n${text}`);
    }
  }

  const when = createdAt ? new Date(createdAt).toISOString() : new Date().toISOString();
  const head = `# ${title || id}\n\n> 由 dsh-trash 导出 · ${when}\n\n`;
  return head + chunks.join('\n\n');
}
