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

// ---------------------------------------------------------------------------
// 场景 2：内置路径的补强版
//
// 宿主不给 `deleteSession`，但给了 `workspace/session-stop`、工作区成员表的
// `detachSession` 与归档集接口——这正是 0.2.x ~ 0.4.0-alpha.1 那段的形态。
// 这一段测的是「内置删除有没有把官方那套动作补齐」：
//   1. 先派发 stop，载荷是整个删除集合（含子代理）
//   2. 子代理目录一起被删，备份也覆盖它
//   3. 工作区成员表被清，而不是留一行打不开的会话
// ---------------------------------------------------------------------------
const routes2 = new Map();
const server2 = { register: (route) => routes2.set(route.path, route) };
const stopCalls = [];
const detached = [];
const unarchived = [];
const archivedIds = [];
const workspaces2 = [{
  id: '11111111-1111-1111-1111-111111111111',
  sessionIds: [],
  detachSession: async (sessionId) => {
    detached.push(sessionId);
    // 真实实现会持久移除；这里必须一起改，否则断言到的只是「调用过」而不是「表清了」。
    const at = workspaces2[0].sessionIds.indexOf(sessionId);
    if (at >= 0) workspaces2[0].sessionIds.splice(at, 1);
  },
}];
const registry2 = {
  list: () => workspaces2,
  get archivedSessionIds() { return archivedIds; },
  unarchiveSession: async (sessionId) => { unarchived.push(sessionId); },
  pinnedSessionIds: [],
  unpinSession: async () => {},
};
const ctx2 = {
  webServer: server2,
  inject: (_deps, fn) => fn(ctx2),
  get: (key) => {
    if (key === 'webServer') return server2;
    if (key === 'workspaceRegistry') return registry2;
    return undefined;
  },
  emit: () => {},
  // 等监听器完成的那条路径：记录载荷，用来断言「集合包含子代理」。
  parallel: async (name2, payload) => { stopCalls.push([name2, [...(payload && payload.sessionIds || [])]]); },
};
plugin.apply(ctx2, { trashRetentionDays: 0 });

const rootId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const childId = 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff';
const rootDir = path.join(dshHome, 'sessions', '--C-tmp-e2e--', `session-${rootId}`);
const childDir = path.join(dshHome, 'sessions', '--C-tmp-e2e--', `session-${childId}`);
const makeSession = (dir, headerObj) => {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'session.v4.jsonl.zstd');
  const rows = [JSON.stringify(headerObj), JSON.stringify({ type: 'user/message', data: {} })];
  fs.writeFileSync(file, zlib.zstdCompressSync(Buffer.from(rows.join('\n') + '\n', 'utf8')));
  fs.utimesSync(file, old, old);
  fs.utimesSync(dir, old, old);
};
makeSession(rootDir, { ...header, id: `session-${rootId}` });
makeSession(childDir, { ...header, id: `session-${childId}`, parentSession: `session-${rootId}` });
workspaces2[0].sessionIds.push(rootId, childId);
archivedIds.push(rootId);

const call2 = async (routePath, body, method = 'POST') => {
  const route = routes2.get(routePath);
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
};

const del4 = await call2('/cleanup/session/delete', { id: rootId, backup: true });
check('补强路径：删除成功且标记为内置', () => {
  assert.equal(del4.status, 200, JSON.stringify(del4.payload));
  assert.equal(del4.payload.ok, true);
  assert.equal(del4.payload.backend, 'legacy');
});
check('补强路径：先派发 stop，集合含子代理', () => {
  assert.equal(stopCalls.length, 1);
  assert.equal(stopCalls[0][0], 'workspace/session-stop');
  assert.deepEqual([...stopCalls[0][1]].sort(), [rootId, childId].sort());
});
check('补强路径：子代理目录一起删掉', () => {
  assert.equal(fs.existsSync(rootDir), false);
  assert.equal(fs.existsSync(childDir), false);
});
check('补强路径：备份覆盖根与子代理', () => {
  const stampDir = fs.readdirSync(path.join(dshHome, 'session-trash'))[0];
  const backed = fs.readdirSync(path.join(dshHome, 'session-trash', stampDir, '--C-tmp-e2e--'));
  assert.deepEqual([...backed].sort(), [`session-${rootId}`, `session-${childId}`].sort());
});
check('补强路径：清工作区成员表', () => {
  assert.ok(detached.includes(rootId) && detached.includes(childId), JSON.stringify(detached));
  assert.equal(workspaces2[0].sessionIds.length, 0);
});
check('补强路径：清归档集', () => {
  assert.deepEqual(unarchived, [rootId]);
});

// ---------------------------------------------------------------------------
// 场景 3：配置成「只走官方」而宿主没有官方接口
//
// 契约是「拒绝并说明原因」，不是偷偷回退到内置——用户选的就是不要内置那套。
// ---------------------------------------------------------------------------
const saved3 = await call2('/cleanup/settings', { deleteBackend: 'official' });
check('配置 deleteBackend=official 会被接受', () => {
  assert.equal(saved3.status, 200, JSON.stringify(saved3.payload));
  assert.equal(saved3.payload.settings.deleteBackend, 'official');
});
const backend3 = await call2('/cleanup/backend', undefined, 'GET');
check('宿主无官方接口时后端状态为 blocked', () => {
  assert.equal(backend3.payload.backend.kind, 'blocked');
  assert.ok(String(backend3.payload.backend.reason || '').length > 0);
});
makeSession(rootDir, { ...header, id: `session-${rootId}` });
const del5 = await call2('/cleanup/session/delete', { id: rootId, backup: true });
check('blocked 时拒绝删除而不是偷偷回退', () => {
  assert.equal(del5.status, 409);
  assert.equal(del5.payload.ok, false);
  assert.equal(fs.existsSync(rootDir), true, '被拒的删除不能动磁盘');
});
await call2('/cleanup/settings', { deleteBackend: 'auto' });

// ---------------------------------------------------------------------------
// 场景 4：界面侧传 `session-<uuid>` 也必须能删
//
// 本机实测磁盘目录名 255 个带 `session-` 前缀、14 个裸名，而 `listSessions()`
// 把前缀剥掉后才进 rows。两侧形态不一致时 `collectDeletionSet` 的
// `row.id === rootId` 永远不成立 —— 症状正是「弹窗能显示 3.1 MB，一点删除
// 就说找不到该会话目录」。0.1.4 的回归，这里锁死。
// ---------------------------------------------------------------------------
makeSession(rootDir, { ...header, id: `session-${rootId}` });
const delPrefixed = await call2('/cleanup/session/delete', { id: `session-${rootId}`, backup: true });
check('带 session- 前缀的 id 也能删（两套形态必须归一）', () => {
  assert.equal(delPrefixed.status, 200, JSON.stringify(delPrefixed.payload));
  assert.equal(delPrefixed.payload.ok, true, JSON.stringify(delPrefixed.payload));
  assert.equal(delPrefixed.payload.id, `session-${rootId}`, '对外回传的 id 要保持调用方形态');
  assert.equal(fs.existsSync(rootDir), false);
});

// ---------------------------------------------------------------------------
// 场景 5：完整恢复——工作区归属、组内位置、归档、置顶、定时任务
//
// 文件回磁盘只是「找回来了」。删之前必须把宿主登记一起存进 meta.json，
// 还原后再逐项放回去，否则用户在界面上看到的还是「落到未分组」的孤儿。
// ---------------------------------------------------------------------------
const routes3 = new Map();
const server3 = { register: (r) => routes3.set(r.path, r) };
const rid = 'cccccccc-dddd-eeee-ffff-000000000000';
const anchor = 'dddddddd-eeee-ffff-0000-111111111111';
const attached = [];
const repositioned = [];
const archivedCalls = [];
const pinnedCalls = [];
const scheduleCreate = [];
const workspace3 = {
  id: '33333333-3333-3333-3333-333333333333',
  // 成员表：newest 在前。目标在中间，后面还有 anchor —— 用来验「插回原位」。
  sessionIds: ['eeeeeeee-ffff-0000-1111-222222222222', rid, anchor],
  attachSession: async (sessionId) => {
    attached.push(sessionId);
    if (!workspace3.sessionIds.includes(sessionId)) workspace3.sessionIds.unshift(sessionId);
  },
  insertSessionBefore: async (sessionId, beforeId) => {
    repositioned.push([sessionId, beforeId]);
    const at = workspace3.sessionIds.indexOf(sessionId);
    if (at >= 0) workspace3.sessionIds.splice(at, 1);
    const bi = workspace3.sessionIds.indexOf(beforeId);
    if (bi >= 0) workspace3.sessionIds.splice(bi, 0, sessionId);
    else workspace3.sessionIds.push(sessionId);
  },
};
const archived3 = [rid];
const pinned3 = [rid];
const registry3 = {
  list: () => [workspace3],
  get: (wid) => (wid === workspace3.id ? workspace3 : undefined),
  get archivedSessionIds() { return archived3; },
  archiveSession: async (sessionId) => { archivedCalls.push(sessionId); },
  get pinnedSessionIds() { return pinned3; },
  pinSession: async (sessionId) => { pinnedCalls.push(sessionId); },
};
const schedule3 = {
  catalog: async () => [{
    id: 'sch-1', kind: 'every', title: '每小时的提醒', prompt: '看看进度',
    everySeconds: 3600, scheduledAt: '2027-01-02T02:00:00.000Z', status: 'active',
    target: { kind: 'session', sessionId: `session-${rid}` },
  }],
  create: async (request) => { scheduleCreate.push(request); return { id: 'sch-new' }; },
};
const ctx3 = {
  webServer: server3,
  inject: (_deps, fn) => fn(ctx3),
  get: (key) => {
    if (key === 'webServer') return server3;
    if (key === 'workspaceRegistry') return registry3;
    if (key === 'schedule') return schedule3;
    return undefined;
  },
  emit: () => {},
  parallel: async () => {},
};
plugin.apply(ctx3, { trashRetentionDays: 0 });

const ridDir = path.join(dshHome, 'sessions', '--C-tmp-e2e--', `session-${rid}`);
makeSession(ridDir, { ...header, id: `session-${rid}` });

const call3 = async (routePath, body, method = 'POST') => {
  const route = routes3.get(routePath);
  assert.ok(route, `路由未注册: ${routePath}`);
  let status = 0;
  let text = '';
  const response = { writeHead: (code) => { status = code; }, end: (chunk) => { text += chunk || ''; } };
  await route.handler({ method, body, headers: {}, url: routePath }, response);
  let payload = {};
  try { payload = JSON.parse(text); } catch { payload = { raw: text }; }
  return { status, payload };
};

const del6 = await call3('/cleanup/session/delete', { id: rid, backup: true });
check('完整恢复：删除成功', () => {
  assert.equal(del6.status, 200, JSON.stringify(del6.payload));
  assert.equal(del6.payload.ok, true);
});
// 取最新那个戳：前面几个场景也留下过备份，readdir 的顺序不保证是最新的。
const stamp6 = fs.readdirSync(path.join(dshHome, 'session-trash')).sort().pop();
const meta6 = JSON.parse(fs.readFileSync(path.join(dshHome, 'session-trash', stamp6, 'meta.json'), 'utf8'));
check('完整恢复：meta.json 记下了工作区/位置/归档/置顶', () => {
  assert.equal(meta6.version, 1);
  const member = meta6.members.find((m) => m.id === rid);
  assert.ok(member, '没有该会话的成员记录');
  assert.equal(member.workspaceId, workspace3.id);
  assert.equal(member.beforeId, anchor);
  assert.equal(member.index, 1);
  assert.equal(member.archived, true);
  assert.equal(member.pinned, true);
  assert.equal(member.pinIndex, 0);
});
check('完整恢复：meta.json 记下了定时任务', () => {
  const member = meta6.members.find((m) => m.id === rid);
  assert.equal(member.scheduledTasks.length, 1);
  assert.deepEqual(member.scheduledTasks[0].timing, { kind: 'every', every_seconds: 3600 });
  assert.deepEqual(member.scheduledTasks[0].target, { kind: 'session', sessionId: `session-${rid}` });
});

const restore6 = await call3('/cleanup/trash/restore', { entry: stamp6 });
check('完整恢复：还原成功且无未恢复项', () => {
  assert.equal(restore6.status, 200, JSON.stringify(restore6.payload));
  assert.equal(restore6.payload.ok, true);
  assert.deepEqual(restore6.payload.unresolved, []);
  assert.equal(restore6.payload.legacyBackup, false);
});
check('完整恢复：文件回到磁盘', () => {
  assert.equal(fs.existsSync(ridDir), true);
});
check('完整恢复：挂回工作区', () => {
  assert.ok(attached.includes(rid), JSON.stringify(attached));
});
check('完整恢复：插回原位置', () => {
  assert.deepEqual(repositioned, [[rid, anchor]]);
  assert.equal(workspace3.sessionIds.indexOf(rid), 1, JSON.stringify(workspace3.sessionIds));
});
check('完整恢复：恢复归档', () => {
  assert.deepEqual(archivedCalls, [rid]);
});
check('完整恢复：恢复置顶', () => {
  assert.deepEqual(pinnedCalls, [rid]);
});
check('完整恢复：重建定时任务且规则正确', () => {
  assert.equal(scheduleCreate.length, 1, JSON.stringify(scheduleCreate));
  assert.deepEqual(scheduleCreate[0].timing, { kind: 'every', every_seconds: 3600 });
  assert.equal(scheduleCreate[0].title, '每小时的提醒');
  assert.equal(scheduleCreate[0].prompt, '看看进度');
});
check('完整恢复：全部恢复成功才丢弃备份', () => {
  assert.equal(fs.existsSync(path.join(dshHome, 'session-trash', stamp6)), false);
});

fs.rmSync(root, { recursive: true, force: true });

let failed = 0;
for (const [status, name, detail] of results) {
  if (status === 'FAIL') failed += 1;
  console.log(`${status}  ${name}${detail ? '  ← ' + detail : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
