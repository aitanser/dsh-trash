import fs from 'node:fs';
import { projCacheFile } from './paths.js';

export function sessionTitle(id) {
  try {
    const parsed = JSON.parse(fs.readFileSync(projCacheFile(id), 'utf8'));
    const rows = parsed && parsed.record && parsed.record.rows;
    if (!rows) return '';
    const direct = rows.title;
    if (typeof direct === 'string' && direct.trim()) return direct.trim();
    if (direct && typeof direct === 'object' && typeof direct.text === 'string') {
      return direct.text.trim();
    }
    const meta = rows.sessionListMetadata;
    if (meta && typeof meta.title === 'string' && meta.title.trim()) return meta.title.trim();
  } catch {
    /* 静默回退：标题缺失不该让整个列表不可用 */
  }
  return '';
}

export const titleCache = new Map();

/**
 * 标题存在投影缓存 JSON 里，350 个会话逐个读会拖慢列表。
 * 用「会话目录最新 mtime」当失效键：目录没动过，标题就不会变。
 */
export function cachedTitle(id, mtimeMs) {
  const key = `${id}|${mtimeMs}`;
  const hit = titleCache.get(key);
  if (hit !== undefined) return hit;
  const title = sessionTitle(id);
  if (titleCache.size > 2000) {
    const oldest = titleCache.keys().next();
    if (!oldest.done) titleCache.delete(oldest.value);
  }
  titleCache.set(key, title);
  return title;
}
