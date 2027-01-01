import fs from 'node:fs';
import path from 'node:path';
import { note } from './log.js';
import { trashRoot, sessionsRoot } from './paths.js';
import { removeTree, copyTree } from './session.js';
import { measure, statSafe } from './measure.js';
import { readState, writeState } from './state.js';
import { readMeta } from './meta.js';
import { rebindBatch } from './restore.js';

export const TRASH_ENTRY = /^(?:\d{8}-\d{6}(?:-\d+)?|\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)$/;

export function listTrash() {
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

export async function restoreOne(entry, ctx) {
  if (!TRASH_ENTRY.test(entry)) return { ok: false, error: '备份标识不合法' };
  const base = path.join(trashRoot(), entry);
  if (!statSafe(base)) return { ok: false, error: '备份不存在' };

  const restored = [];
  const restoredIds = [];
  for (const key of fs.readdirSync(base, { withFileTypes: true })) {
    if (!key.isDirectory()) continue;
    const workspace = path.join(base, key.name);
    for (const session of fs.readdirSync(workspace, { withFileTypes: true })) {
      if (!session.isDirectory()) continue;
      const target = path.join(sessionsRoot(), key.name, session.name);
      const id = session.name.replace(/^session-/, '');
      if (statSafe(target)) {
        restored.push({ id: session.name, ok: false, error: '目标已存在，未覆盖' });
        continue;
      }
      try {
        copyTree(path.join(workspace, session.name), target);
        restored.push({ id: session.name, ok: true });
        restoredIds.push(id);
      } catch (cause) {
        restored.push({ id: session.name, ok: false, error: cause.message });
      }
    }
  }
  const failed = restored.filter((r) => !r.ok);
  const okCount = restored.length - failed.length;

  // 文件回来了才谈得上重绑宿主登记。没有 meta.json 的是 0.1.4 及更早留下的
  // 条目——那些只有文件，如实降级成「仅恢复文件」，不假装完整。
  const meta = readMeta(base);
  let rebind = null;
  if (meta && restoredIds.length > 0) {
    try {
      rebind = await rebindBatch(ctx, meta, restoredIds);
    } catch (cause) {
      rebind = { members: [], unresolved: [`重绑整体失败：${(cause && cause.message) || cause}`] };
    }
  }

  const unresolved = (rebind && rebind.unresolved) || [];
  // 只有「文件全回来 + 宿主登记也全恢复」才丢弃备份；差一项就留着，方便再试。
  if (failed.length === 0 && restored.length > 0 && unresolved.length === 0) removeTree(base);
  note(`restore ${entry}: ${okCount}/${restored.length} ok`
    + (meta ? `, rebind ${unresolved.length === 0 ? 'complete' : unresolved.length + ' unresolved'}` : ', 旧格式仅恢复文件'));
  // 只要成功还原过一条，就算完成「演练」——用户已经亲眼验证过备份能回来。
  if (okCount > 0 && !readState().drillCompletedAt) {
    writeState({ drillCompletedAt: new Date().toISOString() });
    note('drill completed: first successful restore');
  }
  // 一条都没还原成功时不能再报 ok：以前这里恒返回 true，
  // 界面于是显示「成功」，而磁盘上什么都没变。
  return {
    ok: okCount > 0,
    restored,
    // 旧格式条目：文件回来了，但位置/归档/置顶/定时任务都没恢复，界面要照实说。
    legacyBackup: !meta,
    rebind: rebind ? rebind.members : null,
    unresolved,
    error: okCount > 0 ? '' : restored.length ? '目标已存在，未覆盖' : '备份里没有会话',
  };
}

export function purgeOne(entry) {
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

export function purgeAll() {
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
export function trashAgeDays(entry) {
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
export function purgeExpired(days) {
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
