import fs from 'node:fs';
import path from 'node:path';
import { homePath, note } from './log.js';

export function candidates(id) {
  return [id, `session-${id}`];
}

export const STATE_FILE_NAME = 'state.json';

export function dataDir() {
  const dir = path.join(homePath(), 'dsh-trash');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    // 建不出来时，读写在调用处各自失败并各自兜底。
  }
  return dir;
}

export function statePath() {
  return path.join(dataDir(), STATE_FILE_NAME);
}

export function sessionsRoot() {
  return homePath('sessions');
}

/**
 * 结构探测：确认磁盘布局仍是插件假设的形状。
 *
 * 删除依赖 sessions/ 与 projcache 的位置，而这两处都不是公开 API。
 * 布局一变（DSH 升级改了存储结构），继续删就会删错东西且不报错——
 * 这是最坏的失效方式，所以宁可拒绝删除。
 */

export function trashRoot() {
  return homePath('session-trash');
}

export function projCacheFile(id) {
  return homePath('storages', 'session_projcache', 'sessions', `session-${id}.json`);
}

/**
 * 会话标题存在投影缓存的 `record.rows.title` 里，不在会话目录上——
 * 读目录只能拿到 UUID，这也是列表一度只显示编号的原因。
 * 缓存缺失、损坏或结构变化时返回空串，由调用方回退到 id 前缀。
 */

export function workspaceKeys() {
  try {
    return fs
      .readdirSync(sessionsRoot(), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch (cause) {
    note(`read sessions root failed: ${cause.message}`);
    return [];
  }
}
