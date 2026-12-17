/**
 * dsh-trash 端到端自检（隔离环境）。
 *
 * 用一个临时 DSH_HOME 造出一个假会话，然后直接调用插件注册的路由处理器，
 * 验证三件以前坏掉的事：
 *   1. 删除成功后会不会 emit `api-session/removed`（界面即时更新靠它）
 *   2. 审计里有没有 sessionId / result / backupSha
 *   3. 还原还会不会抛 ReferenceError（readState 未导入）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-trash-e2e-'));
const dshHome = path.join(root, '.dsh');
const sessionsDir = path.join(dshHome, 'sessions', '--C-tmp-e2e--');
const id = '11111111-2222-3333-4444-555555555555';
const sessionDir = path.join(sessionsDir, `session-${id}`);
fs.mkdirSync(sessionDir, { recursive: true });

const header = {
  type: 'session',
  version: 4,
  id: `session-${id}`,
  createdAt: Date.now() - 3_600_000,
  cwd: 'C:\\tmp\\e2e-workspace',
  isSeeded: false,
  delegationDepth: 0,
};
const journal = path.join(sessionDir, 'session.v4.jsonl.zstd');
const lines = [JSON.stringify(header), JSON.stringify({ type: 'user/message', data: {} })];
fs.writeFileSync(journal, zlib.zstdCompressSync(Buffer.from(lines.join('\n') + '\n', 'utf8')));
// 60 秒活跃窗口之外，否则 deleteOne 会当成运行中的会话拒删。
const old = new Date(Date.now() - 600_000);
fs.utimesSync(journal, old, old);
fs.utimesSync(sessionDir, old, old);

process.env.DSH_HOME = dshHome;
process.env.USERPROFILE = root;
process.env.HOME = root;

const plugin = await import('file:///' + path.resolve(process.argv[2]).replace(/\\/g, '/').replace(/^\//, ''));

const routes = new Map();
const events = [];
const server = { register: (route) => routes.set(route.path, route) };
const ctx = {
  webServer: server,
  inject: (_deps, fn) => fn(ctx),
  get: (key) => (key === 'webServer' ? server : undefined),
  emit: (name, payload) => events.push([name, payload]),
};

plugin.apply(ctx, { trashRetentionDays: 0 });

/** 用假 req/res 调一次路由，返回 { status, payload }。 */
async function call(routePath, body, method = 'POST') {
  const route = routes.get(routePath);
  assert.ok(route, `路由未注册: ${routePath}`);
  let status = 0;
  let text = '';
  const response = {
    writeHead: (code) => { status = code; },
    end: (chunk) => { text += chunk || ''; },
  };
  await route.handler({ method, body, headers: {}, url: routePath }, response);
  let payload = {};
  try { payload = JSON.parse(text); } catch { payload = { raw: text }; }
  return { status, payload };
}

const results = [];
const check = (name, fn) => {
  try {
    fn();
    results.push(['PASS', name]);
  } catch (error) {
    results.push(['FAIL', name, error.message]);
  }
};

// 1) 删除
const del = await call('/cleanup/session/delete', { id, backup: true, export: true });
check('删除返回 200 且 ok', () => {
  assert.equal(del.status, 200);
  assert.equal(del.payload.ok, true);
});
check('会话目录已删除', () => assert.equal(fs.existsSync(sessionDir), false));

const removed = events.filter(([name]) => name === 'api-session/removed');
check('emit api-session/removed（带 session- 前缀）', () => {
  assert.equal(removed.length, 1);
  assert.equal(removed[0][1], `session-${id}`);
});

const auditFile = path.join(dshHome, 'dsh-trash', 'audit.jsonl');
const auditRows = fs.existsSync(auditFile)
  ? fs.readFileSync(auditFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  : [];
check('审计含 sessionId / result / backupSha', () => {
  const row = auditRows.find((r) => r.action === 'delete');
  assert.ok(row, '没有 delete 记录');
  assert.equal(row.sessionId, id);
  assert.equal(row.result, 'ok');
  assert.match(String(row.backupSha || ''), /^[0-9a-f]{16}$/);
});

// 2) 还原（这条以前会抛 readState is not defined）
const entry = del.payload.backup ? del.payload.backup.split(path.sep)[0] : '';
const trashEntries = fs.existsSync(path.join(dshHome, 'session-trash'))
  ? fs.readdirSync(path.join(dshHome, 'session-trash')).filter((n) => !n.includes('.'))
  : [];
const stamp = trashEntries[0] || entry;
const restore = await call('/cleanup/trash/restore', { entry: stamp });
check('还原返回 200 且 ok', () => {
  assert.equal(restore.status, 200, JSON.stringify(restore.payload));
  assert.equal(restore.payload.ok, true);
  assert.equal(restore.payload.restored.filter((r) => r.ok).length, 1);
});
check('会话目录已回来', () => assert.equal(fs.existsSync(sessionDir), true));
check('演练标记已写入', () => {
  const stateFile = path.join(dshHome, 'dsh-trash', 'state.json');
  assert.ok(fs.existsSync(stateFile), 'state.json 不存在');
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.ok(state.drillCompletedAt, 'drillCompletedAt 为空');
});
const added = events.filter(([name]) => name === 'api-session/added');
check('emit api-session/added（含 cwd）', () => {
  assert.equal(added.length, 1);
  const summary = added[0][1];
  assert.equal(summary.sessionId, `session-${id}`);
  assert.equal(summary.cwd, 'C:\\tmp\\e2e-workspace');
  assert.equal(Number.isInteger(summary.updatedAt), true);
});

// 3) 再删一次并彻底删除备份，验证 purge 与 404 分支
const del2 = await call('/cleanup/session/delete', { id, backup: true });
check('二次删除成功', () => assert.equal(del2.payload.ok, true));
const purge = await call('/cleanup/trash/purge', { all: true });
check('清空回收站', () => {
  assert.equal(purge.status, 200);
  assert.ok(purge.payload.removed >= 1);
});
const delMissing = await call('/cleanup/session/delete', { id, backup: true });
check('删不存在的会话返回业务错误而不是 500', () => {
  assert.notEqual(delMissing.status, 200);
  assert.equal(delMissing.payload.ok, false);
});

// 4) 设置：面板搬到左栏后，设置页只剩开关，所以这几个值必须能在线改。
const getSettings = await call('/cleanup/settings', {}, 'GET');
check('GET /cleanup/settings 返回默认值', () => {
  assert.equal(getSettings.status, 200);
  assert.equal(getSettings.payload.settings.retentionDays, 0);
  assert.equal(getSettings.payload.settings.backupBeforeDelete, true);
});

const saveSettings = await call('/cleanup/settings', { backupBeforeDelete: false, retentionDays: 7 }, 'POST');
check('POST /cleanup/settings 生效', () => {
  assert.equal(saveSettings.status, 200);
  assert.equal(saveSettings.payload.settings.backupBeforeDelete, false);
  assert.equal(saveSettings.payload.settings.retentionDays, 7);
});

check('设置写进 state.json 且不覆盖演练标记', () => {
  const state = JSON.parse(fs.readFileSync(path.join(dshHome, 'dsh-trash', 'state.json'), 'utf8'));
  assert.equal(state.settings.backupBeforeDelete, false);
  assert.equal(state.settings.retentionDays, 7);
  assert.ok(state.drillCompletedAt, 'writeState 是浅合并，原有字段不该丢');
});

// 关掉「删除前备份」后，不传 backup 的删除应当真的不产生备份。
fs.mkdirSync(sessionDir, { recursive: true });
fs.writeFileSync(journal, zlib.zstdCompressSync(Buffer.from(lines.join('\n') + '\n', 'utf8')));
fs.utimesSync(journal, old, old);
fs.utimesSync(sessionDir, old, old);
const del3 = await call('/cleanup/session/delete', { id });
check('不传 backup 时按设置跳过备份', () => {
  assert.equal(del3.status, 200, JSON.stringify(del3.payload));
  assert.equal(del3.payload.ok, true);
  assert.equal(del3.payload.backup, '');
});

fs.rmSync(root, { recursive: true, force: true });

let failed = 0;
for (const [status, name, detail] of results) {
  if (status === 'FAIL') failed += 1;
  console.log(`${status}  ${name}${detail ? '  ← ' + detail : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
