import fs from 'node:fs';
import path from 'node:path';
import { note } from './log.js';
import {sessionsRoot, trashRoot, workspaceKeys, projCacheFile, candidates } from './paths.js';
import { measure, newestFileTime, statSafe } from './measure.js';
import { cachedTitle, sessionTitle } from './title.js';
import { probeLayout } from './probe.js';
import { renderMarkdown } from './export-md.js';
import { readJournalHeader } from './journal.js';
import { officialErrorKind } from './backend.js';

/** 会话 id 只允许这一种形态；任何路径分隔符或点号都会被拒绝。 */
export const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * 日志首行的 `parentSession` 带 `session-` 前缀，而目录名和 id 不带。
 * 不归一化就永远匹配不上，血缘会全部断掉。
 */
function normalizeParentId(value) {
  const raw = String(value).trim();
  const stripped = raw.replace(/^session-/, '');
  return SESSION_ID.test(stripped) ? stripped : null;
}

/**
 * 血缘缓存：`父id|会话目录 mtime` → parentSessionId。
 *
 * 解压日志首帧要 1.7 ms/会话，403 个就是 671 ms，占列表加载时间的 87%。
 * 会话目录没变动时父级不会变，所以拿 mtime 当失效键。
 * 上限 5000 条，超出按插入顺序淘汰最旧的。
 */
const parentCache = new Map();

function cachedParent(id, dir, lastActive) {
  const key = `${id}|${lastActive}`;
  if (parentCache.has(key)) return parentCache.get(key);
  let parent = null;
  try {
    const header = readJournalHeader(dir);
    parent = typeof header.parentSession === 'string' ? normalizeParentId(header.parentSession) : null;
  } catch {
    parent = null;
  }
  if (parentCache.size > 5000) {
    const oldest = parentCache.keys().next();
    if (!oldest.done) parentCache.delete(oldest.value);
  }
  parentCache.set(key, parent);
  return parent;
}

export function locate(id) {
  for (const key of workspaceKeys()) {
    for (const dirName of candidates(id)) {
      const dir = path.join(sessionsRoot(), key, dirName);
      const st = statSafe(dir);
      if (st && st.isDirectory()) return { workspaceKey: key, dirName, dir };
    }
  }
  return null;
}

export function copyTree(source, target) {
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) {
      copyTree(from, to);
      continue;
    }
    fs.copyFileSync(from, to);
  }
}

export function removeTree(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

export function stampName() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const base =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  let candidate = base;
  let suffix = 1;
  while (statSafe(path.join(trashRoot(), candidate))) {
    candidate = `${base}-${suffix++}`;
  }
  return candidate;
}

// ---------------------------------------------------------------------------
// Session reading
// ---------------------------------------------------------------------------

export function summarise(id) {
  const found = locate(id);
  if (!found) return { id, present: false };
  const { bytes, files } = measure(found.dir);
  return {
    id,
    title: sessionTitle(id),
    present: true,
    workspaceKey: found.workspaceKey,
    dirName: found.dirName,
    dir: found.dir,
    sizeBytes: bytes,
    fileCount: files,
    lastActive: newestFileTime(found.dir),
  };
}

/**
 * 列出会话。
 *
 * @param {{ offset?: number, limit?: number }} [options]
 *   - 不传 `limit`：返回**全部**会话的数组（旧行为，供工作区清空等内部调用）
 *   - 传 `limit`：返回 `{ rows, total, offset, limit }`，只对当前页读血缘
 *
 * 为什么这样分：量目录 + 取 mtime 只要 109 ms（403 个），
 * 但解压日志首帧取血缘要 671 ms。分页后血缘只算当前页，成本随页大小而不是总量增长。
 */
export function listSessions(options = {}) {
  const { offset = 0, limit = 0 } = options || {};
  const rows = [];
  for (const key of workspaceKeys()) {
    let entries;
    try {
      entries = fs.readdirSync(path.join(sessionsRoot(), key), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const id = entry.name.startsWith('session-') ? entry.name.slice(8) : entry.name;
      if (!SESSION_ID.test(id)) continue;
      const dir = path.join(sessionsRoot(), key, entry.name);
      const { bytes, files } = measure(dir);
      const lastActive = newestFileTime(dir);
      rows.push({
        id,
        title: cachedTitle(id, lastActive),
        workspaceKey: key,
        dirName: entry.name,
        sizeBytes: bytes,
        fileCount: files,
        lastActive,
        parentSessionId: null, // 血缘延后到取页时再算
        _dir: dir,
      });
    }
  }

  rows.sort((a, b) => b.lastActive - a.lastActive);

  const total = rows.length;
  const page = limit > 0 ? rows.slice(offset, offset + limit) : rows;

  // 只对当前页读血缘
  for (const row of page) {
    row.parentSessionId = cachedParent(row.id, row._dir, row.lastActive);
    delete row._dir;
  }

  return limit > 0 ? { rows: page, total, offset, limit } : page;
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

/**
 * 删一个会话：有官方 API 就交给宿主，没有就自己删。
 *
 * 两条路径的差别（README「已知限制」与面板「总览」会把它显示出来）：
 * - 官方：连带子代理 / 侧边对话 / 定时任务，并清宿主的工作区成员表与归档置顶集合
 * - 内置：只删目标会话目录，宿主那边的登记不会跟着清（旧版本没有这套 API）
 *
 * @param {string} id 裸会话 id
 * @param {{
 *   backup?: boolean,
 *   export?: boolean,
 *   stamp?: string,
 *   force?: boolean,
 *   backend?: ReturnType<import('./backend.js').resolveBackend>,
 * }} [options]
 * @returns {Promise<{ id: string, ok: boolean, error?: string, backup?: string,
 *   checkpoint?: boolean, exported?: string | null, backend?: string,
 *   busy?: boolean, deletedIds?: string[] }>}
 */
export async function deleteOne(id, options = {}) {
  const backend = options.backend;
  if (backend && backend.kind === 'official' && backend.registry) {
    return deleteOfficial(id, options, backend);
  }
  // 兜底路径统一补 backend 标记，调用方（审计、面板）不用再判一次。
  return { ...deleteLegacy(id, options), backend: 'legacy' };
}

/**
 * 枚举一个会话的完整删除集合：根 + 所有后代（子代理、侧边对话）。
 *
 * 官方删除会连带删掉整个集合，所以备份也必须覆盖整个集合，
 * 否则「还原回来的会话」会缺子代理——而它自己不会报错。
 *
 * 代价：`listSessions()` 无 limit 时会给每个会话读血缘（235 个约 700 ms）。
 * 这一步刻意放在拿锁之前，不占用官方删除的锁窗口。
 */
function collectDeletionSet(rootId) {
  let rows;
  try {
    rows = listSessions();
  } catch (cause) {
    note(`collectDeletionSet 读列表失败：${(cause && cause.message) || cause}`);
    rows = [];
  }
  const byParent = new Map();
  for (const row of rows) {
    const parent = row.parentSessionId;
    if (!parent) continue;
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push(row.id);
  }
  const out = [];
  const seen = new Set();
  const queue = [rootId];
  seen.add(rootId);
  while (queue.length > 0) {
    const current = queue.shift();
    out.push(current);
    for (const child of byParent.get(current) || []) {
      if (seen.has(child)) continue;
      seen.add(child);
      queue.push(child);
    }
  }
  const rootExists = rows.some((row) => row.id === rootId);
  return rootExists ? out : [];
}

/**
 * 把整个删除集合复制进回收站，逐个校验字节数。
 * 任一成员校验失败就抛错——调用方据此放弃删除，不留半份备份。
 */
function backupMembers(members, stamp, options) {
  const backups = [];
  let exported = null;
  for (const memberId of members) {
    const found = locate(memberId);
    // 只在内存里存在、磁盘上没有目录的会话没有可备份的东西，跳过而不是失败。
    if (!found || !found.dir) continue;
    const target = path.join(trashRoot(), stamp, found.workspaceKey, found.dirName);
    copyTree(found.dir, target);
    const expected = measure(found.dir).bytes;
    const actual = measure(target).bytes;
    if (actual !== expected) {
      throw new Error(`备份校验失败（源 ${expected} / 备份 ${actual} 字节）`);
    }
    backups.push(target);

    if (options.export && memberId === members[0]) {
      try {
        const markdown = renderMarkdown(memberId, found.dir);
        if (markdown) {
          const file = path.join(trashRoot(), stamp, found.workspaceKey, `${memberId}.md`);
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, markdown, 'utf8');
          exported = file;
        }
      } catch (cause) {
        note(`export failed for ${memberId}: ${cause.message}`);
      }
    }
  }
  return { backups, exported };
}

/**
 * 删掉投影缓存里的对应记录。
 *
 * 官方删除会不会顺手清投影缓存没有保证，所以保留这一段（幂等：
 * 文件不在就什么也不做）。这是插件唯一还在碰的私有目录，
 * 面板的「磁盘布局」格仍会显示探测结果。
 */
function cleanupProjections(members) {
  let removed = false;
  for (const memberId of members) {
    try {
      const file = projCacheFile(memberId);
      if (statSafe(file)) {
        fs.rmSync(file, { force: true });
        removed = true;
      }
    } catch (cause) {
      note(`checkpoint removal failed for ${memberId}: ${cause.message}`);
    }
  }
  return removed;
}

/**
 * 走官方 API 删除。
 *
 * 有 `precondition` 时备份在锁内做（宿主已停掉工作并持有写锁，磁盘是静止的）；
 * 没有时只能删前备份，中间有极短窗口，但那时官方入口还不存在，
 * 调用方只有本插件自己，顺序是可控的。
 */
async function deleteOfficial(id, options, backend) {
  const registry = backend.registry;
  const members = collectDeletionSet(id);
  if (members.length === 0) {
    return { id, ok: false, error: '找不到该会话目录', backend: 'official' };
  }

  const stamp = options.stamp || stampName();
  const wantBackup = options.backup !== false;
  let backups = [];
  let exported = null;
  let backupError = '';

  const doBackup = () => {
    const result = backupMembers(members, stamp, options);
    backups = result.backups;
    exported = result.exported;
  };
  const dropPartialBackup = () => {
    if (backups.length === 0) return;
    try {
      removeTree(path.join(trashRoot(), stamp));
    } catch (cause) {
      note(`清理半成品备份失败 ${stamp}: ${(cause && cause.message) || cause}`);
    }
    backups = [];
  };

  let deleted;
  try {
    if (backend.precondition) {
      deleted = await registry.deleteSession(id, {
        precondition: async () => {
          if (!wantBackup) return true;
          try {
            doBackup();
            return true;
          } catch (cause) {
            backupError = String((cause && cause.message) || cause);
            // 返回 false = 官方整体放弃删除，原数据不动。
            return false;
          }
        },
      });
      if (!Array.isArray(deleted) || deleted.length === 0) {
        // precondition 拒绝时官方返回空数组，不抛错——这不是「删除成功」。
        dropPartialBackup();
        return {
          id,
          ok: false,
          error: backupError ? `备份失败，已放弃删除：${backupError}` : '官方拒绝删除（未给出删除集合）',
          backend: 'official',
        };
      }
    } else {
      if (wantBackup) {
        try {
          doBackup();
        } catch (cause) {
          dropPartialBackup();
          return {
            id,
            ok: false,
            error: `备份失败，已放弃删除：${(cause && cause.message) || cause}`,
            backend: 'official',
          };
        }
      }
      deleted = await registry.deleteSession(id);
    }
  } catch (cause) {
    const kind = officialErrorKind(cause);
    const message = String((cause && cause.message) || cause);

    if (kind === 'unsupported') {
      // 宿主的持久化层不支持删除：回退内置路径，别把一个能做的事做成报错。
      dropPartialBackup();
      note(`官方删除不可用（${message}），回退内置删除 ${id}`);
      const fallback = await deleteLegacy(id, options);
      return { ...fallback, backend: 'legacy' };
    }

    // 失败时保留备份：partial 删除已经带走了部分成员的目录，这份是仅存的副本。
    if (kind === 'failed') {
      note(`官方删除部分失败 ${id}: ${message}（备份 ${backups.length} 份已保留）`);
      return {
        id,
        ok: false,
        error: `删除未完成：${message}${backups.length ? '（已完成成员已备份，可尝试还原）' : ''}`,
        backup: backups[0] || '',
        backend: 'official',
      };
    }

    dropPartialBackup();
    if (kind === 'missing') return { id, ok: false, error: '找不到该会话', backend: 'official' };
    if (kind === 'subagent') {
      return { id, ok: false, error: `该会话是子代理，请删除它的父会话：${message}`, backend: 'official' };
    }
    if (kind === 'busy') {
      return {
        id,
        ok: false,
        busy: true,
        error: `该会话仍在运行或被另一进程占用，暂时无法删除：${message}`,
        backend: 'official',
      };
    }
    return { id, ok: false, error: `删除失败：${message}`, backend: 'official' };
  }

  const checkpoint = cleanupProjections(members);
  note(`deleted ${id} via official API (${members.length} session(s), backup ${backups.length})`);
  return {
    id,
    ok: true,
    backup: backups[0] || '',
    checkpoint,
    exported,
    backend: 'official',
    deletedIds: Array.isArray(deleted) ? deleted.map(String) : [id],
  };
}

/**
 * 内置删除：直接对 `~/.dsh/sessions` 下手。
 *
 * 只在宿主没有 `deleteSession` 时启用（≤ 0.4.0-alpha.1）。它不知道宿主的
 * 工作区成员表、归档集合与定时任务，所以删完那边会留着悬空登记——
 * 这是这条路径的固有代价，README 与面板都写明。
 */
function deleteLegacy(id, options) {
  const health = probeLayout();
  if (!health.ok) {
    return {
      id,
      ok: false,
      error: `磁盘布局不符合预期，已拒绝删除：${health.issues.join('；')}`,
    };
  }

  const found = locate(id);
  if (!found) return { id, ok: false, error: '找不到该会话目录' };

  // 启发式活跃检查：宿主未暴露活跃会话列表，用最近写入时间兜底。
  // 60 秒内有写入就当作可能在运行，拒绝删除；调用方可传 force 跳过。
  if (!options.force) {
    const age = Date.now() - newestFileTime(found.dir);
    if (age >= 0 && age < 60_000) {
      return {
        id,
        ok: false,
        error: `该会话 ${Math.round(age / 1000)} 秒前仍有写入，可能正在运行，请先停止它再删`,
      };
    }
  }

  const stamp = options.stamp || stampName();
  const backupRoot = path.join(trashRoot(), stamp, found.workspaceKey, found.dirName);

  if (options.backup !== false) {
    try {
      copyTree(found.dir, backupRoot);
      const expected = measure(found.dir).bytes;
      const actual = measure(backupRoot).bytes;
      if (actual !== expected) {
        removeTree(path.join(trashRoot(), stamp));
        return { id, ok: false, error: `备份校验失败（源 ${expected} / 备份 ${actual} 字节），已放弃删除` };
      }
    } catch (cause) {
      removeTree(path.join(trashRoot(), stamp));
      note(`backup failed for ${id}: ${cause.message}`);
      return { id, ok: false, error: `备份失败：${cause.message}` };
    }
  }

  let exported = null;
  if (options.export) {
    try {
      const markdown = renderMarkdown(id, found.dir);
      if (markdown) {
        exported = path.join(trashRoot(), stamp, found.workspaceKey, `${id}.md`);
        fs.mkdirSync(path.dirname(exported), { recursive: true });
        fs.writeFileSync(exported, markdown, 'utf8');
      }
    } catch (cause) {
      note(`export failed for ${id}: ${cause.message}`);
    }
  }

  try {
    removeTree(found.dir);
  } catch (cause) {
    note(`remove failed for ${id}: ${cause.message}`);
    return { id, ok: false, error: `删除目录失败：${cause.message}`, backup: backupRoot };
  }

  let checkpoint = false;
  try {
    const file = projCacheFile(id);
    if (statSafe(file)) {
      fs.rmSync(file, { force: true });
      checkpoint = true;
    }
  } catch (cause) {
    note(`checkpoint removal failed for ${id}: ${cause.message}`);
  }

  // 没备份就别报备份路径：审计与界面都靠这个字段判断「能不能还原」，
  // 撒谎会让回收站列表里出现一个不存在的条目。
  const backedUp = options.backup !== false;
  note(`deleted ${id} from ${found.dir} (backup ${backedUp ? backupRoot : 'none'})`);
  return { id, ok: true, backup: backedUp ? backupRoot : '', checkpoint, exported };
}
