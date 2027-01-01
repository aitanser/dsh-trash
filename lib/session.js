import fs from 'node:fs';
import path from 'node:path';
import { note } from './log.js';
import {sessionsRoot, trashRoot, workspaceKeys, projCacheFile, candidates } from './paths.js';
import { measure, newestFileTime, statSafe } from './measure.js';
import { cachedTitle, sessionTitle } from './title.js';
import { probeLayout } from './probe.js';
import { renderMarkdown } from './export-md.js';
import { readJournalHeader } from './journal.js';
import { officialErrorKind, serviceOf } from './backend.js';
import { snapshotMeta, writeMeta } from './meta.js';

/** 会话 id 只允许这一种形态；任何路径分隔符或点号都会被拒绝。 */
export const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * 父会话引用原样返回。
 *
 * 目录名、日志首行的 `header.id`、`parentSession` 三者用的是同一套 SessionId
 * （实测 285 个会话里 271 个带 `session-`、14 个裸 uuid）。所以这里**不能剥前缀**：
 * 一方剥、一方不剥，血缘就会整片断掉，子代理永远删不到。
 */
function normalizeParentId(value) {
  const raw = String(value).trim();
  return SESSION_ID.test(raw) ? raw : null;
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
      // 目录名就是宿主认的 SessionId，原样用，不要剥 `session-`。
      // 实测本机 285 个会话：271 个 id 带 `session-` 前缀、14 个是裸 uuid，
      // 且目录名与日志首行的 `header.id` 完全一致。剥掉前缀会让 271 个会话
      // 在宿主的 header 索引里查不到 —— 症状是「找不到该会话」（session/not-found）。
      const id = entry.name;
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
  // 两套 id 形态必须在这里归一：界面侧传 `session-<uuid>`，而磁盘目录名与
  // `listSessions()` 的 `rows.id` 可能是裸 uuid（本机实测 255 个带前缀、
  // 14 个裸名）。不归一化时 `collectDeletionSet` 的 `row.id === rootId`
  // 永远不成立 —— 症状是弹窗能显示体积，一按删除就报「找不到该会话目录」。
  // 对外返回仍用调用方传进来的形态，前端凭它刷新那一行。
  const wire = String(id);
  // 归一化成「磁盘上的真实目录名」而不是剥前缀：宿主认的 id 就是目录名
  // （也就是日志首行的 header.id）。界面侧传 `session-<uuid>`、而某些历史会话的
  // 目录名本身就是裸 uuid，两种都要能对上，所以先用 locate 落到真实目录名。
  const found = locate(wire);
  const root = found ? found.dirName : wire;
  if (backend && backend.kind === 'blocked') {
    // 配置里强制官方、而宿主没有官方 API：拒绝删除，不偷偷回退。
    return { id: wire, ok: false, error: backend.reason || '删除已按配置停用', backend: 'blocked' };
  }
  if (options.force === true) {
    // 强制删除：绕开官方事务（只要写入方占着就会被它拒），直接删目录 + 清登记。
    return { ...(await deleteLegacy(root, { ...options, force: true }, backend)), backend: 'forced', id: wire };
  }
  if (backend && backend.kind === 'official' && backend.registry) {
    // 官方 API 收的是裸 SessionId；带前缀进去会得 `session/not-found`。
    return { ...(await deleteOfficial(root, options, backend)), id: wire };
  }
  // 兜底路径统一补 backend 标记，调用方（审计、面板）不用再判一次。
  return { ...(await deleteLegacy(root, options, backend)), backend: 'legacy', id: wire };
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
  // 元信息与备份同进同退：写失败只记一条，不让删除失败（用户要的是删掉）。
  if (options.meta) writeMeta(path.join(trashRoot(), stamp), options.meta);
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

  // 宿主登记只在**删除前**可读：删完 `resolveBySession` 返回 undefined、成员表
  // 那一行也已被摘掉。所以元信息在这里采集，随备份一起进回收站条目。
  // 采集失败不影响删除——丢掉的是「还原能不能放回原位」，不是数据本身。
  const meta = await snapshotMeta(backend && backend.ctx, members, { backend: 'official' });

  const doBackup = () => {
    const result = backupMembers(members, stamp, { ...options, meta });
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
      // 这类不是「坏了」，是「现在不是时候」：宿主还有写入方占着它。
      // 面向用户的文案说人话，宿主原文收进 hostMessage，给审计与排障用
      // （`session "…" is already owned by an active write handle` 这种整段甩给
      // 用户看，只会让人以为插件出错了）。
      return {
        id,
        ok: false,
        busy: true,
        error: '该会话正在使用中（还有写入方占着它），暂时删不掉',
        hostMessage: message,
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
 * 最小内置删除：只删根会话目录 + 投影缓存，宿主那边的登记一概不碰。
 *
 * 只在「连补强用的接口都没有」的宿主上作为最终兜底（见文件末尾
 * `deleteLegacy`）：没有停止事件、没有 reservation、连 `detachSession`
 * 都没有。留着它是因为那种宿主上唯一还能保证的事就是「至少把目录删掉」。
 */
function deleteLegacySingle(id, options) {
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

// ---------------------------------------------------------------------------
// 内置删除的补强版
//
// 目标：在「没有 workspaceRegistry.deleteSession」的宿主上，把官方那套动作
// 用公开接口复刻一遍，让两条路径的行为尽量一致，而不是留一堆悬空登记。
//
// 官方删除做五件事，这里逐条对齐：
//   1. 派发 workspace/session-stop，让 Agent 与定时任务先停
//   2. 拿写锁（有 sessionPersistence.reserveDeletion 就用它，没有才退回启发式）
//   3. 删整个删除集合（根 + 子代理 + 侧边对话），后代先删
//   4. 清工作区成员表、归档集、置顶集
//   5. 删投影缓存
// 差一格：定时任务。旧宿主没有 workspace/session-deleted 事件，Schedule
// 也就没在听，补不了。这一格在 README 与面板里如实标注。
// ---------------------------------------------------------------------------

/** 等待 `workspace/session-stop` 的上限；超时就不等了，继续删。 */
const STOP_TIMEOUT_MS = 3000;

/**
 * 派发 `workspace/session-stop`。
 *
 * 用 `ctx.parallel` 而不是 `ctx.emit`：前者等监听器完成，后者不等——
 * 删之前要的是「它们确实停了」。超时兜底必须有：某个提供方卡住不能把
 * 整个删除拖成永久挂起。
 *
 * @param {any} ctx
 * @param {string[]} members
 * @returns {Promise<boolean>} 是否在超时内完成
 */
async function dispatchStop(ctx, members) {
  if (!ctx || typeof ctx.parallel !== 'function') return false;
  let timer;
  const timedOut = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), STOP_TIMEOUT_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();
  });
  const settled = Promise.resolve()
    .then(() => ctx.parallel('workspace/session-stop', { sessionIds: members }))
    .then(() => true, (cause) => {
      // 某个监听器抛错不等于没停；报告后继续，按已完成处理。
      note(`workspace/session-stop 监听器报错：${(cause && cause.message) || cause}`);
      return true;
    });
  try {
    return Boolean(await Promise.race([settled, timedOut]));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 为整个删除集合拿写锁。宿主没有 `reserveDeletion` 时返回 `skipped`，
 * 由调用方决定要不要退回启发式判断。
 *
 * 拿锁按「后代先、根最后」的顺序失败即回滚：先给根上锁、再发现某个子代理
 * 被占用，就会剩一把根锁悬在空中。
 *
 * @param {any} ctx
 * @param {string[]} members
 */
async function acquireReservations(ctx, members) {
  const persistence = serviceOf(ctx, 'sessionPersistence');
  if (!persistence || typeof persistence.reserveDeletion !== 'function') {
    return { list: [], byId: new Map(), skipped: true, error: '' };
  }
  const order = [...members].reverse();
  const list = [];
  const byId = new Map();
  try {
    for (const memberId of order) {
      const reservation = await persistence.reserveDeletion(memberId);
      list.push(reservation);
      byId.set(memberId, reservation);
    }
    return { list, byId, skipped: false, error: '' };
  } catch (cause) {
    await releaseReservations(list);
    return { list: [], byId: new Map(), skipped: false, error: String((cause && cause.message) || cause) };
  }
}

/**
 * 释放写锁。残留的 reservation 比残留的锁文件严重，所以这里逐个 try：
 * 一个释放失败不能让后面的锁漏掉。
 *
 * @param {any[]} list
 */
async function releaseReservations(list) {
  for (const reservation of list) {
    try {
      if (reservation && typeof reservation.release === 'function') await reservation.release();
    } catch (cause) {
      note(`释放 reservation 失败：${(cause && cause.message) || cause}`);
    }
  }
}

/**
 * 清宿主侧的登记：工作区成员表、归档集、置顶集。
 *
 * 这三项就是「删了目录但侧栏还挂着 / 归档列表里点不开」的来源。全部走公开
 * 接口，逐项 try：一项失败不影响其它项，也不影响删除结果本身。
 *
 * @param {any} ctx
 * @param {string[]} members
 */
async function reconcileRegistry(ctx, members) {
  const registry = serviceOf(ctx, 'workspaceRegistry');
  const report = { detached: [], unarchived: [], unpinned: [] };
  if (!registry) return report;

  let spaces = [];
  try {
    spaces = typeof registry.list === 'function' ? registry.list() : [];
  } catch (cause) {
    note(`读工作区列表失败：${(cause && cause.message) || cause}`);
    spaces = [];
  }
  for (const space of spaces) {
    if (!space || typeof space.detachSession !== 'function' || !Array.isArray(space.sessionIds)) continue;
    for (const memberId of members) {
      if (!space.sessionIds.includes(memberId)) continue;
      try {
        await space.detachSession(memberId);
        report.detached.push(memberId);
      } catch (cause) {
        note(`detachSession(${memberId}) 失败：${(cause && cause.message) || cause}`);
      }
    }
  }

  try {
    const archived = Array.isArray(registry.archivedSessionIds) ? registry.archivedSessionIds : [];
    for (const memberId of members) {
      if (!archived.includes(memberId) || typeof registry.unarchiveSession !== 'function') continue;
      await registry.unarchiveSession(memberId);
      report.unarchived.push(memberId);
    }
  } catch (cause) {
    note(`清归档集失败：${(cause && cause.message) || cause}`);
  }

  try {
    const pinned = Array.isArray(registry.pinnedSessionIds) ? registry.pinnedSessionIds : [];
    for (const memberId of members) {
      if (!pinned.includes(memberId) || typeof registry.unpinSession !== 'function') continue;
      await registry.unpinSession(memberId);
      report.unpinned.push(memberId);
    }
  } catch (cause) {
    note(`清置顶集失败：${(cause && cause.message) || cause}`);
  }

  return report;
}

/**
 * 内置删除（补强版）。
 *
 * 与官方路径的差别只剩「定时任务」一格；其余动作都对齐了。连补强接口都没有
 * 的宿主退回 `deleteLegacySingle`，行为与 0.1.3 逐字节相同。
 *
 * @param {string} id
 * @param {{ stamp?: string, force?: boolean, backup?: boolean, export?: boolean, backend?: any }} options
 * @param {any} [backend]
 */
async function deleteLegacy(id, options = {}, backend) {
  const ctx = backend && backend.ctx;
  const parity = (backend && backend.parity) || {};
  const enhanced = Boolean(parity.stop || parity.reserveDeletion || parity.detach);
  if (!enhanced) return deleteLegacySingle(id, options);

  const health = probeLayout();
  if (!health.ok) {
    return { id, ok: false, error: `磁盘布局不符合预期，已拒绝删除：${health.issues.join('；')}` };
  }

  const members = collectDeletionSet(id);
  if (members.length === 0) return { id, ok: false, error: '找不到该会话目录' };

  // 1) 先停：不先停就动目录，会和正在写入的日志抢文件。
  const stopped = await dispatchStop(ctx, members);

  // 2) 再拿锁：有宿主的 reservation 就不再用启发式猜活跃状态。
  const reservations = await acquireReservations(ctx, members);
  if (reservations.error && options.force) {
    // 强制模式跳过这把锁：宿主一直占着、而用户已确认那会话不再使用。
    note(`强制删除 ${id}：跳过写入方占用检查`);
  } else if (reservations.error) {
    return {
      id,
      ok: false,
      busy: true,
      error: `该会话仍有写入方占用，暂时无法删除：${reservations.error}`,
    };
  }

  try {
    if (reservations.skipped && !options.force) {
      const found = locate(id);
      const age = found && found.dir ? Date.now() - newestFileTime(found.dir) : Number.POSITIVE_INFINITY;
      if (age >= 0 && age < 60_000) {
        return {
          id,
          ok: false,
          busy: true,
          error: `该会话 ${Math.round(age / 1000)} 秒前仍有写入，可能正在运行，请先停止它再删`,
        };
      }
    }

    // 3) 备份整个集合（含子代理），逐份校验字节数。
    const stamp = options.stamp || stampName();
    const wantBackup = options.backup !== false;
    let backups = [];
    let exported = null;
    // 同 deleteOfficial：登记必须在删除前读，删完就问不到了。
    const meta = await snapshotMeta(ctx, members, { backend: 'legacy' });
    try {
      const result = backupMembers(members, stamp, { ...options, meta });
      backups = result.backups;
      exported = result.exported;
    } catch (cause) {
      const message = String((cause && cause.message) || cause);
      note(`backup failed for ${id}: ${message}`);
      try {
        removeTree(path.join(trashRoot(), stamp));
      } catch {
        // 清理半成品备份失败不该盖住「备份失败」这个主因。
      }
      if (wantBackup) return { id, ok: false, error: `备份失败：${message}` };
    }

    // 4) 后代先删：先删根会让子代理失去父引用，之后它们既删不掉也还原不回去。
    for (const memberId of [...members].reverse()) {
      const reservation = reservations.byId.get(memberId);
      try {
        if (reservation && typeof reservation.delete === 'function') {
          await reservation.delete();
        } else {
          const found = locate(memberId);
          if (found && found.dir) removeTree(found.dir);
        }
      } catch (cause) {
        const message = String((cause && cause.message) || cause);
        note(`remove failed for ${memberId}: ${message}`);
        return { id, ok: false, error: `删除失败：${message}`, backup: backups[0] || '' };
      }
    }

    // 5) 清宿主登记 + 投影缓存。
    const reconciled = await reconcileRegistry(ctx, members);
    const checkpoint = cleanupProjections(members);

    note(`deleted ${id} via legacy path (${members.length} session(s), backup ${backups.length},`
      + ` reservation ${reservations.skipped ? 'off' : 'on'}, detached ${reconciled.detached.length})`);
    return {
      id,
      ok: true,
      backup: wantBackup ? (backups[0] || '') : '',
      checkpoint,
      exported,
      stopped,
      deletedIds: members,
      detached: reconciled.detached.length,
    };
  } finally {
    // 无论删成没删成都要放锁：锁泄露比删除失败更难查。
    await releaseReservations(reservations.list);
  }
}
