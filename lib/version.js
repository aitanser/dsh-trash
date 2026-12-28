/**
 * 版本身份：说清「装的是哪一份」。
 *
 * 背景：本插件以 tarball URL 分发（`releases/latest/download/dsh-trash.tgz`）。
 * URL 不变、内容可变，所以「装了什么」在安装后不可知——用户报问题、维护者
 * 判断都只能靠猜。这里把三样东西暴露出来：
 *
 *   version       包内声明的版本号（声明）
 *   contentDigest 发货文件内容的 sha256 前 16 位（事实）
 *   status        本地与远端 GitHub latest 的对比结论
 *
 * 指纹比版本号更重要：同版本号不同内容（覆盖发布）也能被看出来。文档、
 * locale、LICENSE 不计入指纹——它们不影响运行时行为，纯文档发版不该改变
 * 内容身份。
 *
 * 远端查询失败时返回 `unknown`，不伪装成 `current`。
 */

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

/** 参与内容指纹的文件，按相对路径排序后逐个哈希。 */
const SHIPPED = [
  'index.js',
  'client.js',
  'cordis.patch.yml',
  'icon.svg',
];

/** lib/ 目录整体计入：它们是运行时逻辑的一部分。 */
function shippedFiles() {
  const files = [];
  for (const rel of SHIPPED) {
    const abs = path.join(ROOT, rel);
    if (fs.existsSync(abs)) files.push(rel);
  }
  const libDir = path.join(ROOT, 'lib');
  if (fs.existsSync(libDir)) {
    for (const name of fs.readdirSync(libDir).sort()) {
      if (!name.endsWith('.js')) continue;
      files.push(path.posix.join('lib', name));
    }
  }
  return files.sort();
}

/** 包内声明的版本；读不到时为 undefined。 */
export function localVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : undefined;
  } catch {
    return undefined;
  }
}

/** 发货文件的内容指纹（sha256 前 16 位）；无文件可算时为 undefined。 */
export function contentDigest() {
  const hash = createHash('sha256');
  const files = shippedFiles();
  if (files.length === 0) return undefined;
  for (const rel of files) {
    let buf;
    try {
      buf = fs.readFileSync(path.join(ROOT, rel));
    } catch {
      return undefined;
    }
    hash.update(rel);
    hash.update('\0');
    hash.update(buf);
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}

/** GitHub 上最新的 tag，去掉了前缀 `v`；不可达或超时为 undefined。 */
export async function remoteVersion({ timeoutMs = 4000 } = {}) {
  if (typeof fetch !== 'function') return undefined;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(
      'https://api.github.com/repos/aitanser/dsh-trash/releases/latest',
      {
        signal: controller.signal,
        headers: {
          'user-agent': 'dsh-trash-version-check',
          accept: 'application/vnd.github+json',
        },
      },
    );
    if (!response.ok) return undefined;
    const body = await response.json();
    const tag = typeof body?.tag_name === 'string' ? body.tag_name : undefined;
    return tag === undefined ? undefined : tag.replace(/^v/, '');
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 汇总身份。
 *
 * `offline: true` 时只报本地，status 为 `local-only`。远端查不到时 status 为
 * `unknown`——「查不到」不等于「已是最新」。
 */
export async function identity({ offline = false } = {}) {
  const version = localVersion();
  const digest = contentDigest();
  const result = {
    version,
    contentDigest: digest,
    files: shippedFiles(),
  };
  if (offline) {
    return { ...result, status: 'local-only', detail: '未查询远端（offline）' };
  }
  const remote = await remoteVersion();
  if (remote === undefined) {
    return { ...result, status: 'unknown', detail: '远端不可达；这不代表已是最新' };
  }
  result.remoteVersion = remote;
  const status = version === remote ? 'current' : 'stale';
  return {
    ...result,
    status,
    detail: status === 'current'
      ? '与 GitHub latest 一致'
      : `本地 ${version ?? '未知'}，远端 ${remote}`,
  };
}
