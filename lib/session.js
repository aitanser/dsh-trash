import fs from 'node:fs';
import path from 'node:path';
import { note } from './log.js';
import { sessionsRoot, trashRoot, workspaceKeys, projCacheFile } from './paths.js';
import { measure, newestFileTime, statSafe } from './measure.js';
import { cachedTitle, sessionTitle } from './title.js';
import { probeLayout } from './probe.js';
import { renderMarkdown } from './export-md.js';
import { readJournalHeader } from './journal.js';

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

export function listSessions() {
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
      // 血缘只读日志首行，单帧解压；401 个会话约 1.1 秒。
      // 失败时返回 null，不阻止列表加载——血缘是附加信息，不是必需项。
      let parentSessionId = null;
      try {
        const header = readJournalHeader(dir);
        parentSessionId = typeof header.parentSession === 'string' ? normalizeParentId(header.parentSession) : null;
      } catch {
        parentSessionId = null;
      }
      rows.push({
        id,
        title: cachedTitle(id, lastActive),
        workspaceKey: key,
        dirName: entry.name,
        sizeBytes: bytes,
        fileCount: files,
        lastActive,
        parentSessionId,
      });
    }
  }
  rows.sort((a, b) => b.lastActive - a.lastActive);
  return rows;
}

// ---------------------------------------------------------------------------
// Trash
// ---------------------------------------------------------------------------

export function deleteOne(id, options) {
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
