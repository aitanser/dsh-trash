/**
 * dsh-trash 端到端自检 · 官方后端（`workspaceRegistry.deleteSession` 存在时）。
 *
 * 为什么单独一份：`tests/e2e.mjs` 的假 ctx 没有 workspaceRegistry，
 * 因此它只覆盖内置删除；而一旦宿主里有官方 API，插件永远走另一条路，
 * 内置那条就再也跑不到了。两条都必须有真跑过的证据，
 * 否则「二级回退」等于一条从未执行的分支。
 *
 * 覆盖：
 *   1. 走官方 API，并把备份塞进 precondition（锁内）
 *   2. 备份覆盖子代理（官方删除会连带删，备份不跟上的话还原会缺人）
 *   3. 官方返回空数组（precondition 被拒）→ 不谎报成功
 *   4. 活跃/占用（busy）→ 202 + 进延后队列
 *   5. 宿主不支持删除（unsupported）→ 回退内置删除
 *   6. 官方后端不重复 emit `api-session/removed`（宿主自己会发）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-trash-official-'));
const dshHome = path.join(root, '.dsh');
const workspaceKey = '--C-tmp-official--';
const sessionsDir = path.join(dshHome, 'sessions', workspaceKey);

const ROOT_ID = 'aaaaaaaa-1111-2222-3333-444444444444';
const CHILD_ID = 'bbbbbbbb-1111-2222-3333-444444444444';

/** 造一个磁盘上的会话目录；`parentSession` 带 `session-` 前缀（宿主就是这么写的）。 */
function makeSession(id, parentSession) {
  const dir = path.join(sessionsDir, `session-${id}`);
  fs.mkdirSync(dir, { recursive: true });
  const header = {
    type: 'session',
    version: 4,
    id: `session-${id}`,
    createdAt: Date.now() - 3_600_000,
    cwd: 'C:\\tmp\\official-workspace',
    isSeeded: false,
    delegationDepth: 0,
    ...(parentSession ? { parentSession } : {}),
  };
  const journal = path.join(dir, 'session.v4.jsonl.zstd');
  const lines = [JSON.stringify(header), JSON.stringify({ type: 'user/message', data: {} })];
  fs.writeFileSync(journal, zlib.zstdCompressSync(Buffer.from(lines.join('\n') + '\n', 'utf8')));
  // 移出 60 秒活跃窗口：内置回退路径会检查它。
  const old = new Date(Date.now() - 600_000);
  fs.utimesSync(journal, old, old);
  fs.utimesSync(dir, old, old);
  return dir;
}

process.env.DSH_HOME = dshHome;
process.env.USERPROFILE = root;
process.env.HOME = root;

const plugin = await import('file:///' + path.resolve(process.argv[2]).replace(/\\/g, '/').replace(/^\//, ''));

const routes = new Map();
const events = [];
const parallelCalls = [];
const server = { register: (route) => routes.set(route.path, route) };

/** 假 registry：行为按宿主语义来（precondition 拒绝 → 返回空数组；否则删目录并返回集合）。 */
function makeRegistry(overrides = {}) {
  const registry = {
    canDeleteSessions: true,
    calls: [],
    async deleteSession(id, options) {
      registry.calls.push({ id, hasOptions: Boolean(options), hasPrecondition: typeof (options && options.precondition) === 'function' });
      if (overrides.throws) throw overrides.throws;
      if (typeof (options && options.precondition) === 'function') {
        const proceed = await options.precondition();
        if (!proceed) return [];
      }
      if (overrides.empty) return [];
      const ids = [id, ...(overrides.children || [])];
      for (const one of ids) {
        // 插件传进来的是宿主 id（= 目录名），原样拼目录；再套一层 session- 就成了双重前缀
        fs.rmSync(path.join(sessionsDir, one), { recursive: true, force: true });
      }
      return ids;
    },
  };
  return registry;
}

const ctx = {
  webServer: server,
  inject: (_deps, fn) => fn(ctx),
  registry: null,
  get(key) {
    if (key === 'webServer') return server;
    if (key === 'workspaceRegistry') return ctx.registry;
    return undefined;
  },
  emit: (name, payload) => events.push([name, payload]),
  parallel: (name, payload) => { parallelCalls.push([name, payload]); return Promise.resolve(); },
};

plugin.apply(ctx, { trashRetentionDays: 0 });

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

const rootDir = makeSession(ROOT_ID, null);
const childDir = makeSession(CHILD_ID, `session-${ROOT_ID}`);

// 1) 官方后端：precondition 内备份 + 连带子代理
// 宿主返回的成员 id 也是「目录名」形态
ctx.registry = makeRegistry({ children: [`session-${CHILD_ID}`] });
const del = await call('/cleanup/session/delete', { id: ROOT_ID, backup: true });
check('走官方 API 且把备份塞进 precondition', () => {
  assert.equal(del.status, 200, JSON.stringify(del.payload));
  assert.equal(del.payload.ok, true);
  assert.equal(del.payload.backend, 'official');
  assert.equal(ctx.registry.calls.length, 1);
  assert.equal(ctx.registry.calls[0].hasPrecondition, true, '没有传 precondition，锁内备份没生效');
});

check('会话与子代理都已从磁盘消失', () => {
  assert.equal(fs.existsSync(rootDir), false);
  assert.equal(fs.existsSync(childDir), false);
});

const trashRoot = path.join(dshHome, 'session-trash');
const stamps = fs.existsSync(trashRoot) ? fs.readdirSync(trashRoot) : [];
check('备份覆盖了根会话和子代理', () => {
  assert.ok(stamps.length >= 1, '回收站是空的');
  const stamp = stamps[0];
  const rootBackup = path.join(trashRoot, stamp, workspaceKey, `session-${ROOT_ID}`);
  const childBackup = path.join(trashRoot, stamp, workspaceKey, `session-${CHILD_ID}`);
  assert.equal(fs.existsSync(rootBackup), true, '根会话没备份');
  assert.equal(fs.existsSync(childBackup), true, '子代理没备份（还原会缺人）');
});

check('官方后端不重复 emit api-session/removed', () => {
  assert.equal(events.filter(([name]) => name === 'api-session/removed').length, 0);
});

const auditFile = path.join(dshHome, 'dsh-trash', 'audit.jsonl');
const auditRows = fs.existsSync(auditFile)
  ? fs.readFileSync(auditFile, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
  : [];
check('审计记下了用的是哪条后端', () => {
  const row = auditRows.find((r) => r.action === 'delete');
  assert.ok(row, '没有 delete 记录');
  assert.match(String(row.detail || ''), /backend=official/);
});

// 2) 官方返回空数组（precondition 被拒）→ 不能谎报成功
makeSession(ROOT_ID, null);
const emptyRegistry = makeRegistry({ empty: true });
ctx.registry = emptyRegistry;
const rejected = await call('/cleanup/session/delete', { id: ROOT_ID, backup: true });
check('官方返回空集合时按失败处理', () => {
  assert.notEqual(rejected.status, 200);
  assert.equal(rejected.payload.ok, false);
  assert.equal(emptyRegistry.calls.length, 1);
});
check('被拒后会话仍留在磁盘上', () => assert.equal(fs.existsSync(path.join(sessionsDir, `session-${ROOT_ID}`)), true));

// 3) busy → 202 + 延后队列
const busy = Object.assign(new Error('session is still running'), { name: 'WorkspaceSessionReleaseTimeoutError' });
ctx.registry = makeRegistry({ throws: busy });
const busyResult = await call('/cleanup/session/delete', { id: ROOT_ID, backup: true });
check('活跃会话排进延后队列而不是报 500', () => {
  assert.equal(busyResult.status, 202, JSON.stringify(busyResult.payload));
  assert.equal(busyResult.payload.deferred, true);
  const queueFile = path.join(dshHome, 'dsh-trash', 'deferred.json');
  const queue = JSON.parse(fs.readFileSync(queueFile, 'utf8'));
  assert.ok(queue.items.some((item) => item.id === ROOT_ID), '延后队列里没有这条');
});

// 4) unsupported → 回退内置删除
const unsupported = Object.assign(new Error('persistence cannot delete'), {
  name: 'WorkspaceSessionDeleteUnsupportedError',
});
ctx.registry = makeRegistry({ throws: unsupported });
const fallback = await call('/cleanup/session/delete', { id: ROOT_ID, backup: true });
check('宿主不支持删除时回退内置路径', () => {
  assert.equal(fallback.status, 200, JSON.stringify(fallback.payload));
  assert.equal(fallback.payload.ok, true);
  assert.equal(fallback.payload.backend, 'legacy');
  assert.equal(fs.existsSync(path.join(sessionsDir, `session-${ROOT_ID}`)), false);
});

// 5) 后端探测接口：界面靠它决定要不要自己出右键入口
ctx.registry = makeRegistry();
const backendInfo = await call('/cleanup/backend', {}, 'GET');
check('GET /cleanup/backend 报告官方后端与官方 UI', () => {
  assert.equal(backendInfo.status, 200);
  assert.equal(backendInfo.payload.backend.kind, 'official');
  assert.equal(backendInfo.payload.backend.hasOfficialUi, true);
  assert.equal(backendInfo.payload.backend.officialSince, '0.4.0-alpha.2');
});

// 6) 开关：宿主有官方接口时也能被用户按住只用内置（排障 / 对照用）
const forcedSaved = await call('/cleanup/settings', { deleteBackend: 'legacy' });
check('配置 deleteBackend=legacy 会被接受', () => {
  assert.equal(forcedSaved.status, 200, JSON.stringify(forcedSaved.payload));
  assert.equal(forcedSaved.payload.settings.deleteBackend, 'legacy');
});
const forced = await call('/cleanup/backend', {}, 'GET');
check('强制内置时后端切到 legacy，且不报官方入口', () => {
  assert.equal(forced.payload.backend.kind, 'legacy');
  assert.equal(forced.payload.backend.mode, 'legacy');
  assert.equal(forced.payload.backend.hasOfficialUi, true, '宿主仍具备官方 UI，只是没在用');
});
// 非法值一律回到 auto，不让配置写错把删除弄失效
const bogus = await call('/cleanup/settings', { deleteBackend: 'nonsense' });
check('非法 deleteBackend 回落 auto', () => {
  assert.equal(bogus.payload.settings.deleteBackend, 'auto');
});


// ---- 7) 唤醒（A）与强制删除（B） ------------------------------------------
const busyErr = () => Object.assign(new Error('session is still running'), {
  name: 'WorkspaceSessionReleaseTimeoutError',
});

const wakeDir = makeSession(ROOT_ID, null);
ctx.registry = makeRegistry({ throws: busyErr() });
const queuedWake = await call('/cleanup/session/delete', { id: ROOT_ID, backup: true });
ctx.registry = makeRegistry({ children: [] });
const woke = await call('/cleanup/deferred/wake', { id: ROOT_ID });
check('唤醒：请宿主停掉后重试成功', () => {
  assert.equal(queuedWake.status, 202, JSON.stringify(queuedWake.payload));
  assert.equal(woke.status, 200, JSON.stringify(woke.payload));
  assert.equal(woke.payload.deleted, true);
  assert.equal(woke.payload.woke, true, '没有向宿主发 workspace/session-stop');
  assert.ok(parallelCalls.some(([name]) => name === 'workspace/session-stop'), '宿主没收到 stop 事件');
  assert.equal(fs.existsSync(wakeDir), false, '会话目录还在');
});

const forceDir = makeSession(ROOT_ID, null);
ctx.registry = makeRegistry({ throws: busyErr() });
const queuedForce = await call('/cleanup/session/delete', { id: ROOT_ID, backup: true });
const forcedDel = await call('/cleanup/session/force-delete', { id: ROOT_ID, confirm: true });
check('强制删除：绕过写锁删掉目录并标记 forced', () => {
  assert.equal(queuedForce.status, 202, JSON.stringify(queuedForce.payload));
  assert.equal(forcedDel.status, 200, JSON.stringify(forcedDel.payload));
  assert.equal(forcedDel.payload.forced, true);
  assert.equal(fs.existsSync(forceDir), false, '会话目录还在');
});

const noConfirm = await call('/cleanup/session/force-delete', { id: ROOT_ID });
check('强制删除必须有二次确认', () => {
  assert.equal(noConfirm.status, 400, JSON.stringify(noConfirm.payload));
});


fs.rmSync(root, { recursive: true, force: true });

let failed = 0;
for (const [status, name, detail] of results) {
  if (status === 'FAIL') failed += 1;
  console.log(`${status}  ${name}${detail ? '  ← ' + detail : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
