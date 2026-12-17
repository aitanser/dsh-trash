import fs from 'node:fs';
import path from 'node:path';

export function toInt(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

// ---------------------------------------------------------------------------
// Filesystem helpers
// ---------------------------------------------------------------------------

/** The two directory spellings a Session may use on disk. */

export function statSafe(target) {
  try {
    return fs.statSync(target);
  } catch {
    return null;
  }
}

/** Directory size in bytes, skipping unreadable entries. */
export function measure(target) {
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
export function newestFileTime(target) {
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
