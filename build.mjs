#!/usr/bin/env node
/**
 * build.mjs — assemble `client.js` from `src/client/*.js`.
 *
 * Why: DSH loads a client half as ONE file through `window.__ModuleLoader__.load`.
 * The fragments are not ES modules — they share a single function scope inside
 * the loader factory. Their file names describe content only; the assembly
 * order lives here, so inserting a module means editing one array, not
 * renumbering files.
 *
 * Usage:
 *   node build.mjs           write client.js
 *   node build.mjs --check   exit 1 when client.js is stale or hand-edited
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Assembly order. Each entry is a file in `src/client/` without the extension.
 *
 * `loader` opens the `__ModuleLoader__.load({ ... factory(require) {` wrapper,
 * `register` closes it after declaring `inject` and `apply`. Everything between
 * is plain fragment code — no import/export, no per-file scope.
 */
const ORDER = [
  'loader',
  'text',
  // styles 必须在 format 之前：format.js 末尾是未闭合的
  // `async function getSessionInfo(id) {`，函数体在 transport.js 开头。
  // 任何文件被插进这两者中间，都会变成那个函数的局部代码（T 就看不见了）。
  'styles',
  'format',
  'transport',
  'dialog',
  'panel',
  'rail',
  'menu',
  'register',
];

const srcDir = path.join(here, 'src', 'client');
const target = path.join(here, 'client.js');
const checkOnly = process.argv.includes('--check');

/** Read one fragment, refusing anything that looks like a standalone module. */
function readFragment(name) {
  const file = path.join(srcDir, `${name}.js`);
  if (!fs.existsSync(file)) {
    throw new Error(`missing fragment: ${path.relative(here, file)}`);
  }
  const text = fs.readFileSync(file, 'utf8');
  if (/^\s*(import|export)\s/m.test(text)) {
    throw new Error(
      `${name}.js uses import/export — fragments share one scope and must not be modules`,
    );
  }
  return text.replace(/\n+$/, '');
}

const parts = ORDER.map(readFragment);
const assembled = `${parts.join('\n')}\n`;
const bytes = Buffer.byteLength(assembled, 'utf8');

if (checkOnly) {
  const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  const same = existing === assembled;
  if (same) {
    console.log(`build --check: up to date (${ORDER.length} fragments, ${bytes} B)`);
    process.exit(0);
  }
  const hint = existing ? 'stale or hand-edited' : 'missing';
  console.error(`build --check: client.js is ${hint} (${ORDER.length} fragments, ${bytes} B)`);
  console.error('run `node build.mjs` and commit the result');
  process.exit(1);
}

fs.writeFileSync(target, assembled, 'utf8');
console.log(`build: wrote client.js (${ORDER.length} fragments, ${bytes} B)`);
console.log(`  order: ${ORDER.join(' → ')}`);
