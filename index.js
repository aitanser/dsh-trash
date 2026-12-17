/**
 * dsh-cleanup — Host half.
 *
 * Session deletion for DSH, which only archives. Everything destructive is
 * guarded: the session directory is copied into `~/.dsh/session-trash` first,
 * and the projection checkpoint is removed only after the copy succeeds.
 *
 * Routes (all owner-only through `auth: 'required'`):
 *   GET  /cleanup/state              sessions + trash + summary
 *   POST /cleanup/session/delete     one session (backup + optional export)
 *   POST /cleanup/session/export     markdown rendering of one session
 *   POST /cleanup/batch              many sessions, same guards
 *   POST /cleanup/trash/restore      put a backup back
 *   POST /cleanup/trash/purge        drop one backup, or all of them
 *
 * Layout that matters:
 *   ~/.dsh/sessions/<workspaceKey>/<dirName>/session.v4.jsonl.zstd
 *   ~/.dsh/storages/session_projcache/sessions/session-<id>.json
 *   ~/.dsh/session-trash/<stamp>/<workspaceKey>/<dirName>/
 *
 * `<dirName>` is either the bare Session id or `session-<id>`; both forms exist.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const name = 'dsh-cleanup';

const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/;
// 两种时间戳并存：新版 `YYYYMMDD-HHmmss`，早期内部实现 `YYYY-MM-DDTHH-mm-ss-SSSZ`。
const TRASH_ENTRY = /^(?:\d{8}-\d{6}(?:-\d+)?|\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)$/;
const JOURNAL = 'session.v4.jsonl.zstd';

/**
 * Resolve a path under the DSH home directory (~/.dsh).
 *
 * Deliberately self-contained: an earlier version called `dshHomePath` before
 * importing it, so every delete died with "dshHomePath is not defined". The
 * home directory is an environment fact — read it directly, and honour an
 * explicit override when one is set.
 */
function homePath(...parts) {
  const explicit = process.env.DSH_HOME || process.env.DSH_PROFILE_HOME;
  if (explicit) return path.join(explicit, ...parts);
  const home = process.env.USERPROFILE || process.env.HOME;
  if (!home) throw new Error('无法定位 DSH home 目录：USERPROFILE / HOME 均未设置');
  return path.join(home, '.dsh', ...parts);
}

function logFile() {
  // 不依赖 dshHomePath：它在插件加载早期可能尚未可用，会让日志静默丢失。
  try {
    const home = process.env.USERPROFILE || process.env.HOME;
    if (!home) return null;
    const dir = path.join(home, '.dsh', 'dsh-cleanup');
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      // 同上：写不了日志也不能挡住主流程。
    }
    return path.join(dir, 'dsh-cleanup.log');
  } catch {
    return null;
  }
}

const LOG_MAX_BYTES = 1048576; // 1 MB：超过就轮转，避免日志无限增长

function note(message) {
  const target = logFile();
  if (!target) return;
  try {
    try {
      if (fs.statSync(target).size > LOG_MAX_BYTES) fs.renameSync(target, `${target}.1`);
    } catch {
      /* 文件不存在或轮转失败都继续写 */
    }
    fs.appendFileSync(target, `${new Date().toISOString()} ${message}\n`, 'utf8');
  } catch {
    /* logging must never break a request */
  }
}

function readJsonBody(request) {
  if (request.body && typeof request.body === 'object') return Promise.resolve(request.body);
  return new Promise((resolve) => {
    let raw = '';
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    request.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1 << 20) finish({});
    });
    request.on('end', () => {
      try {
        finish(raw ? JSON.parse(raw) : {});
      } catch {
        finish({});
      }
    });
    request.on('error', () => finish({}));
  });
}

function send(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  response.end(body);
}

/** Web 标准 Response，供 resource 路由返回；`send()` 仅服务旧 handler 签名。 */
function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function toInt(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

// ---------------------------------------------------------------------------
// Filesystem helpers
// ---------------------------------------------------------------------------

/** The two directory spellings a Session may use on disk. */
function candidates(id) {
  return [id, `session-${id}`];
}

const STATE_FILE_NAME = 'state.json';

/** 插件数据目录，与 dsh-patchkit 的 `~/.dsh/patchkit/` 保持同一约定。 */
function dataDir() {
  const dir = path.join(homePath(), 'dsh-cleanup');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    // 建不出来时，读写在调用处各自失败并各自兜底。
  }
  return dir;
}

function statePath() {
  return path.join(dataDir(), STATE_FILE_NAME);
}

/** 读插件自己的状态（目前只记「演练是否完成」）。读失败一律当空，不阻断功能。 */
function readState() {
  try {
    return JSON.parse(fs.readFileSync(statePath(), 'utf8'));
  } catch {
    return {};
  }
}

function writeState(patch) {
  try {
    const next = { ...readState(), ...patch };
    fs.writeFileSync(statePath(), JSON.stringify(next, null, 2), 'utf8');
  } catch (cause) {
    note(`write state failed: ${cause.message}`);
  }
}

function sessionsRoot() {
  return homePath('sessions');
}

/**
 * 结构探测：确认磁盘布局仍是插件假设的形状。
 *
 * 删除依赖 sessions/ 与 projcache 的位置，而这两处都不是公开 API。
 * 布局一变（DSH 升级改了存储结构），继续删就会删错东西且不报错——
 * 这是最坏的失效方式，所以宁可拒绝删除。
 */
function probeLayout() {
  const root = sessionsRoot();
  try {
    if (!fs.existsSync(root)) {
      return { ok: false, issues: [`会话根目录不存在：${root}`], checked: 0 };
    }
    let workspaces = 0;
    let checked = 0;
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith('--')) continue;
      workspaces += 1;
      if (checked >= 6) continue;
      const dir = path.join(root, entry.name);
      for (const child of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!child.isDirectory() || checked >= 6) continue;
        checked += 1;
        if (!fs.existsSync(path.join(dir, child.name, JOURNAL))) {
          issues.push(`${entry.name}/${child.name} 缺少 ${JOURNAL}`);
        }
      }
    }
    if (!workspaces) issues.push('会话根下没有任何 --工作区-- 目录');
    return { ok: issues.length === 0, issues: issues.slice(0, 5), checked };
  } catch (cause) {
    return { ok: false, issues: [`探测失败：${(cause && cause.message) || cause}`], checked: 0 };
  }
}

function trashRoot() {
  return homePath('session-trash');
}

function projCacheFile(id) {
  return homePath('storages', 'session_projcache', 'sessions', `session-${id}.json`);
}

/**
 * 会话标题存在投影缓存的 `record.rows.title` 里，不在会话目录上——
 * 读目录只能拿到 UUID，这也是列表一度只显示编号的原因。
 * 缓存缺失、损坏或结构变化时返回空串，由调用方回退到 id 前缀。
 */
function sessionTitle(id) {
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

const titleCache = new Map();

/**
 * 标题存在投影缓存 JSON 里，350 个会话逐个读会拖慢列表。
 * 用「会话目录最新 mtime」当失效键：目录没动过，标题就不会变。
 */
function cachedTitle(id, mtimeMs) {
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

function workspaceKeys() {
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

function statSafe(target) {
  try {
    return fs.statSync(target);
  } catch {
    return null;
  }
}

/** Directory size in bytes, skipping unreadable entries. */
function measure(target) {
  let bytes = 0;
  let files = 0;
  const walk = (current) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const child = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(child);
        continue;
      }
      const st = statSafe(child);
      if (!st) continue;
      bytes += Number(st.size) || 0;
      files += 1;
    }
  };
  walk(target);
  return { bytes, files };
}

/** Newest mtime inside the directory, ignoring the wrapper's own mtime. */
function newestFileTime(target) {
  let newest = 0;
  const walk = (current) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const child = path.join(current, entry.name);
      const st = statSafe(child);
      if (!st) continue;
      if (entry.isDirectory()) {
        walk(child);
        continue;
      }
      if (st.mtimeMs > newest) newest = st.mtimeMs;
    }
  };
  walk(target);
  if (newest === 0) {
    const own = statSafe(target);
    if (own) newest = own.mtimeMs;
  }
  return newest;
}

/** Locate one session on disk across every workspace directory. */
function locate(id) {
  for (const key of workspaceKeys()) {
    for (const dirName of candidates(id)) {
      const dir = path.join(sessionsRoot(), key, dirName);
      const st = statSafe(dir);
      if (st && st.isDirectory()) return { workspaceKey: key, dirName, dir };
    }
  }
  return null;
}

function copyTree(source, target) {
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

function removeTree(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

function stampName() {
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

function readJournalLines(dir) {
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

function textOf(content) {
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
function renderMarkdown(id, dir) {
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

function summarise(id) {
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

function listSessions() {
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
      });
    }
  }
  rows.sort((a, b) => b.lastActive - a.lastActive);
  return rows;
}

// ---------------------------------------------------------------------------
// Trash
// ---------------------------------------------------------------------------

function listTrash() {
  const root = trashRoot();
  if (!statSafe(root)) return [];
  const rows = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !TRASH_ENTRY.test(entry.name)) continue;
    const dir = path.join(root, entry.name);
    const { bytes, files } = measure(dir);
    const st = statSafe(dir);
    let sessions = 0;
    for (const key of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!key.isDirectory()) continue;
      try {
        sessions += fs
          .readdirSync(path.join(dir, key.name), { withFileTypes: true })
          .filter((e) => e.isDirectory()).length;
      } catch {
        /* skip */
      }
    }
    rows.push({
      entry: entry.name,
      sizeBytes: bytes,
      fileCount: files,
      sessions,
      createdAt: st ? st.mtimeMs : 0,
    });
  }
  rows.sort((a, b) => b.createdAt - a.createdAt);
  return rows;
}

// ---------------------------------------------------------------------------
// Destructive operation, with backup first
// ---------------------------------------------------------------------------

function deleteOne(id, options) {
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

  note(`deleted ${id} from ${found.dir} (backup ${backupRoot})`);
  return { id, ok: true, backup: backupRoot, checkpoint, exported };
}

function restoreOne(entry) {
  if (!TRASH_ENTRY.test(entry)) return { ok: false, error: '备份标识不合法' };
  const base = path.join(trashRoot(), entry);
  if (!statSafe(base)) return { ok: false, error: '备份不存在' };

  const restored = [];
  for (const key of fs.readdirSync(base, { withFileTypes: true })) {
    if (!key.isDirectory()) continue;
    const workspace = path.join(base, key.name);
    for (const session of fs.readdirSync(workspace, { withFileTypes: true })) {
      if (!session.isDirectory()) continue;
      const target = path.join(sessionsRoot(), key.name, session.name);
      if (statSafe(target)) {
        restored.push({ id: session.name, ok: false, error: '目标已存在，未覆盖' });
        continue;
      }
      try {
        copyTree(path.join(workspace, session.name), target);
        restored.push({ id: session.name, ok: true });
      } catch (cause) {
        restored.push({ id: session.name, ok: false, error: cause.message });
      }
    }
  }
  const failed = restored.filter((r) => !r.ok);
  if (failed.length === 0 && restored.length > 0) removeTree(base);
  note(`restore ${entry}: ${restored.filter((r) => r.ok).length}/${restored.length} ok`);
  // 只要成功还原过一条，就算完成「演练」——用户已经亲眼验证过备份能回来。
  if (restored.some((r) => r.ok) && !readState().drillCompletedAt) {
    writeState({ drillCompletedAt: new Date().toISOString() });
    note('drill completed: first successful restore');
  }
  return { ok: true, restored };
}

function purgeOne(entry) {
  if (!TRASH_ENTRY.test(entry)) return { ok: false, error: '备份标识不合法' };
  const base = path.join(trashRoot(), entry);
  if (!statSafe(base)) return { ok: false, error: '备份不存在' };
  try {
    removeTree(base);
    note(`purged trash ${entry}`);
    return { ok: true };
  } catch (cause) {
    return { ok: false, error: cause.message };
  }
}

function purgeAll() {
  const rows = listTrash();
  let removed = 0;
  for (const row of rows) {
    if (purgeOne(row.entry).ok) removed += 1;
  }
  return { ok: true, removed };
}

/**
 * Age in days of one trash entry, decoded from its `YYYYMMDD-HHmmss` name.
 * Falls back to the directory mtime when the name cannot be parsed.
 */
function trashAgeDays(entry) {
  const match = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(entry);
  if (match) {
    const created = new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
      Number(match[4]),
      Number(match[5]),
      Number(match[6]),
    ).getTime();
    if (Number.isFinite(created)) return (Date.now() - created) / 86_400_000;
  }
  // 早期内部实现的 ISO 形式：2026-12-17T10-45-05-333Z
  const iso = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/.exec(entry);
  if (iso) {
    const created = Date.parse(
      `${iso[1]}-${iso[2]}-${iso[3]}T${iso[4]}:${iso[5]}:${iso[6]}.${iso[7]}Z`,
    );
    if (Number.isFinite(created)) return (Date.now() - created) / 86_400_000;
  }
  const dir = path.join(trashRoot(), entry);
  const st = statSafe(dir);
  return st ? (Date.now() - st.mtimeMs) / 86_400_000 : 0;
}

/**
 * Delete every trash entry older than `days`.
 * `days <= 0` disables purging, so a misconfigured value can never wipe the trash.
 */
function purgeExpired(days) {
  if (!(days > 0)) return { removed: 0, freedBytes: 0 };
  let removed = 0;
  let freedBytes = 0;
  for (const row of listTrash()) {
    const age = trashAgeDays(row.entry);
    if (age <= days) continue;
    if (!purgeOne(row.entry).ok) continue;
    removed += 1;
    freedBytes += row.sizeBytes;
    note(`自动清理过期备份 ${row.entry}（${age.toFixed(1)} 天，${row.sizeBytes} 字节）`);
  }
  if (removed) note(`自动清理完成：${removed} 份，释放 ${freedBytes} 字节`);
  return { removed, freedBytes };
}

// ---------------------------------------------------------------------------
// Plugin
// ---------------------------------------------------------------------------

export function apply(ctx, config = {}) {
  // Trash retention: `trashRetentionDays` defaults to 30; 0 means "keep forever".
  // `trashAutoPurge: false` disables the background sweep but leaves manual purge.
  const retentionDays = Math.max(0, toInt(config.trashRetentionDays, 30));
  const autoPurge = config.trashAutoPurge !== false;

  if (autoPurge && retentionDays > 0) {
    // Delay the first sweep so plugin activation is never blocked by disk work.
    const timer = setTimeout(() => {
      try {
        purgeExpired(retentionDays);
      } catch (cause) {
        note(`启动清理失败：${(cause && cause.message) || cause}`);
      }
    }, 15_000);
    timer.unref?.();
  }

  ctx.inject?.(['webServer'], (web) => {
    const routes = [
      {
        path: '/cleanup/state',
        method: 'GET',
        label: 'cleanup state',
        handler: async (request, response) => {
          // Sweep on read too, so the panel never lists entries already past retention.
          let purged = { removed: 0, freedBytes: 0 };
          if (autoPurge && retentionDays > 0) {
            try {
              purged = purgeExpired(retentionDays);
            } catch (cause) {
              note(`读取时清理失败：${(cause && cause.message) || cause}`);
            }
          }
          const sessions = listSessions();
          const trash = listTrash();
          const health = probeLayout();
          send(response, 200, {
            ok: true,
            health,
            sessions,
            trash,
            retention: { days: retentionDays, autoPurge, purged },
            summary: {
              sessionCount: sessions.length,
              sessionBytes: sessions.reduce((sum, s) => sum + s.sizeBytes, 0),
              trashCount: trash.length,
              trashBytes: trash.reduce((sum, t) => sum + t.sizeBytes, 0),
              trashSessions: trash.reduce((sum, t) => sum + t.sessions, 0),
            },
          });
        },
      },
      {
        // 单会话轻量查询：确认框只关心一个会话，没必要为它扫全库。
        // /cleanup/state 会遍历所有会话目录，几百个会话时弹窗要卡几秒；
        // 这里走 summarise(id) 直接定位，只量一个目录。
        path: '/cleanup/session/info',
        method: 'POST',
        label: 'cleanup session info',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const id = typeof body.id === 'string' ? body.id : '';
          if (!SESSION_ID.test(id)) return send(response, 400, { ok: false, error: '会话标识不合法' });
          // 丢掉 dir（绝对路径），不把本机路径暴露给前端。
          const { dir, ...safe } = summarise(id);
          if (!safe.present) return send(response, 404, { ok: false, error: '找不到该会话' });
          // drillDone：用户是否已经成功还原过一次备份。未演练时前端会提示先做一遍。
          return send(response, 200, {
            ok: true,
            session: safe,
            drillDone: Boolean(readState().drillCompletedAt),
          });
        },
      },
      {
        path: '/cleanup/session/delete',
        method: 'POST',
        label: 'cleanup delete session',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const id = typeof body.id === 'string' ? body.id : '';
          if (!SESSION_ID.test(id)) return send(response, 400, { ok: false, error: '会话标识不合法' });
          const result = deleteOne(id, { backup: body.backup !== false, export: body.export === true });
          return send(response, result.ok ? 200 : 500, result);
        },
      },
      {
        path: '/cleanup/session/export',
        method: 'POST',
        label: 'cleanup export session',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const id = typeof body.id === 'string' ? body.id : '';
          if (!SESSION_ID.test(id)) return send(response, 400, { ok: false, error: '会话标识不合法' });
          const found = locate(id);
          if (!found) return send(response, 404, { ok: false, error: '找不到该会话目录' });
          const markdown = renderMarkdown(id, found.dir);
          if (markdown === null) return send(response, 500, { ok: false, error: '会话日志无法解压' });
          return send(response, 200, { ok: true, markdown });
        },
      },
      {
        path: '/cleanup/batch',
        method: 'POST',
        label: 'cleanup batch delete',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const ids = Array.isArray(body.ids) ? body.ids.filter((v) => typeof v === 'string' && SESSION_ID.test(v)) : [];
          const keep = new Set(Array.isArray(body.keep) ? body.keep : []);
          const targets = ids.filter((id) => !keep.has(id)).slice(0, 200);
          if (targets.length === 0) return send(response, 400, { ok: false, error: '没有可删除的会话' });
          const stamp = stampName();
          const results = targets.map((id) =>
            deleteOne(id, { stamp, backup: body.backup !== false, export: body.export === true }),
          );
          return send(response, 200, {
            ok: true,
            stamp,
            deleted: results.filter((r) => r.ok).length,
            failed: results.filter((r) => !r.ok),
          });
        },
      },
      {
        path: '/cleanup/trash/restore',
        method: 'POST',
        label: 'cleanup restore trash',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const result = restoreOne(typeof body.entry === 'string' ? body.entry : '');
          return send(response, result.ok ? 200 : 400, result);
        },
      },
      {
        path: '/cleanup/trash/purge',
        method: 'POST',
        label: 'cleanup purge trash',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const result = body.all === true ? purgeAll() : purgeOne(typeof body.entry === 'string' ? body.entry : '');
          return send(response, result.ok ? 200 : 400, result);
        },
      },
    ];

    // ctx.inject 的回调参数是 ctx 本身，服务要从 ctx.webServer 取，不能直接 ctx.register。
    const server = web?.webServer ?? (typeof web?.get === 'function' ? web.get('webServer') : undefined);
    if (!server || typeof server.register !== 'function') {
      note('ERROR: webServer 服务不可用，路由未注册');
      return;
    }
    // 关键约束（实测得出，别再走回头路）：
    //   resource 路由只接受 GET/HEAD —— POST 在框架层就被判 405，根本进不到处理器。
    //   证据：GET /cleanup/state 未认证返回 401（路径已匹配、auth 已生效），
    //         而 POST /cleanup/session/delete 返回 405 且日志里没有 REQ 记录。
    //   所以写操作必须用 handler：req 是 Node IncomingMessage（可读流），
    //   res 带 writeHead/end（早期版本用同一写法确实成功删除过会话）。
    for (const route of routes) {
      server.register({
        kind: 'exact',
        path: route.path,
        auth: 'required',
        handler: async (request, response) => {
          note(`REQ ${request.method} ${route.path}`);
          if (route.method && request.method !== route.method) {
            note(`405 ${request.method} !== ${route.method} on ${route.path}`);
            return send(response, 405, { ok: false, error: 'method not allowed' });
          }

          let body = {};
          if (request.method === 'POST' || request.method === 'PUT') {
            try {
              body = await readJsonBody(request);
            } catch (cause) {
              note(`400 ${route.path}: 请求体解析失败 ${(cause && cause.message) || cause}`);
              return send(response, 400, { ok: false, error: '请求体不是合法 JSON' });
            }
          }

          try {
            await route.handler(
              { method: request.method, body, headers: request.headers, url: request.url },
              response,
            );
          } catch (cause) {
            note(`ERROR ${route.path}: ${(cause && cause.message) || cause}`);
            try {
              send(response, 500, { ok: false, error: String((cause && cause.message) || cause) });
            } catch {
              /* 响应可能已写出，忽略二次写入错误 */
            }
          }
        },
      });
    }
    note(`mounted ${routes.length} cleanup routes`);
  });
}

