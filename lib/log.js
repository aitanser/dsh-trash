import fs from 'node:fs';
import path from 'node:path';

export const LOG_MAX_BYTES = 1048576; // 1 MB：超过就轮转，避免日志无限增长

export function homePath(...parts) {
  const explicit = process.env.DSH_HOME || process.env.DSH_PROFILE_HOME;
  if (explicit) return path.join(explicit, ...parts);
  const home = process.env.USERPROFILE || process.env.HOME;
  if (!home) throw new Error('无法定位 DSH home 目录：USERPROFILE / HOME 均未设置');
  return path.join(home, '.dsh', ...parts);
}

export function logFile() {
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


export function note(message) {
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
