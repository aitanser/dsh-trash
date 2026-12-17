import fs from 'node:fs';
import path from 'node:path';
import { sessionsRoot } from './paths.js';

export const JOURNAL = 'session.v4.jsonl.zstd';

export function probeLayout() {
  const root = sessionsRoot();
  try {
    if (!fs.existsSync(root)) {
      return { ok: false, issues: [`会话根目录不存在：${root}`], checked: 0 };
    }
    let workspaces = 0;
    let checked = 0;
    const issues = [];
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
