/**
 * 在系统文件管理器里打开一个目录。
 *
 * 安全边界：只允许打开三个已知根目录之下的路径。
 * 不接受任意路径，也不接受文件——这个插件只该打开「会话目录 / 回收站 / 数据目录」，
 * 不该变成一个通用的「打开任意路径」后门。
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { sessionsRoot, trashRoot, dataDir } from './paths.js';

/** 允许被打开的根目录列表（解析后做前缀比对）。 */
function allowedRoots() {
  return [sessionsRoot(), trashRoot(), dataDir()].map((p) => path.resolve(p));
}

/**
 * 校验并返回可打开的绝对路径；不在白名单内则抛错。
 *
 * @param {string} target
 * @returns {string} 解析后的绝对路径
 */
export function resolveOpenTarget(target) {
  if (typeof target !== 'string' || target.trim() === '') {
    throw new Error('缺少要打开的路径');
  }
  const resolved = path.resolve(target);
  const roots = allowedRoots();
  const inside = roots.some((root) => resolved === root || resolved.startsWith(root + path.sep));
  if (!inside) {
    throw new Error('该路径不在允许打开的范围内（会话目录 / 回收站 / 数据目录）');
  }
  return resolved;
}

/**
 * 打开目录。
 *
 * 不等待子进程退出——文件管理器是一个长驻进程，等它会阻塞调用方。
 * `detached` + `unref` 让它彻底脱离插件进程生命周期。
 *
 * @param {string} target
 * @returns {{ ok: true, platform: string, path: string }}
 */
export function openInFileManager(target) {
  const resolved = resolveOpenTarget(target);
  const platform = process.platform;
  let command;
  let args;

  if (platform === 'win32') {
    command = 'explorer.exe';
    args = [resolved];
  } else if (platform === 'darwin') {
    command = 'open';
    args = [resolved];
  } else {
    command = 'xdg-open';
    args = [resolved];
  }

  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  child.unref();
  return { ok: true, platform, path: resolved };
}

/** 三个可打开的位置，供前端渲染「打开目录」按钮。 */
export function openTargets() {
  return [
    { label: '会话目录', path: sessionsRoot() },
    { label: '回收站', path: trashRoot() },
    { label: '插件数据目录', path: dataDir() },
  ].filter((row) => {
    // 只列出实际存在的目录，避免用户点开一个空路径。
    try {
      return fs.existsSync(row.path);
    } catch {
      return false;
    }
  });
}
