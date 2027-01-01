/**
 * dsh-trash — Host half.
 *
 * Session deletion for DSH. There are two backends, chosen at runtime:
 *   - `official`: the Host's `workspaceRegistry.deleteSession` (DSH 0.4.0-alpha.2+),
 *     which stops the Session, takes its write lock and removes subagents,
 *     side conversations and scheduled tasks with it.
 *   - `legacy`: the built-in directory removal (≤ 0.4.0-alpha.1), which only
 *     knows the on-disk layout.
 * Either way the Session is copied into `~/.dsh/session-trash` first.
 * See lib/backend.js for the version table behind that split.
 *
 * Routes (all owner-only through `auth: 'required'`):
 *   GET  /cleanup/state              sessions + trash + summary + backend
 *   GET  /cleanup/backend            which delete backend this host uses
 *   POST /cleanup/session/delete     one session (backup + optional export)
 *   POST /cleanup/session/export     markdown rendering of one session
 *   POST /cleanup/batch              many sessions, same guards
 *   POST /cleanup/trash/restore      put a backup back
 *   POST /cleanup/trash/purge        drop one backup, or all of them
 *
 * Layout that matters:
 *   ~/.dsh/sessions/<workspaceKey>/<dirName>/session.v4.jsonl.zstd
 *   ~/.dsh/storages/session_projcache/sessions/session-<id>.json
 *   ~/.dsh/session-trash/<stamp>/<workspaceKey>/<dirName>/
 *
 * `<dirName>` is either the bare Session id or `session-<id>`; both forms exist.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { homePath, logFile, note } from './lib/log.js';
import { readJsonBody, send } from './lib/http.js';
import { candidates, dataDir, statePath, sessionsRoot, trashRoot, projCacheFile, workspaceKeys, STATE_FILE_NAME } from './lib/paths.js';
import { readState, writeState } from './lib/state.js';
import { probeLayout, JOURNAL } from './lib/probe.js';
import { toInt, statSafe, measure, newestFileTime } from './lib/measure.js';
import { sessionTitle, cachedTitle } from './lib/title.js';
import { locate, copyTree, removeTree, stampName, summarise, listSessions, deleteOne } from './lib/session.js';
import { listTrash, restoreOne, purgeOne, purgeAll, trashAgeDays, purgeExpired, TRASH_ENTRY } from './lib/trash.js';
import { readJournalLines, textOf, renderMarkdown } from './lib/export-md.js';
import { withLock, lockStatus } from './lib/lock.js';
import { audit, readAudit, fingerprint } from './lib/audit.js';
import { enqueueDeferred, processDeferred, listDeferred, removeDeferred, clearDeferred } from './lib/deferred.js';
import { openInFileManager, openTargets, resolveOpenTarget } from './lib/open.js';
import { listWorkspaces, clearWorkspace } from './lib/workspace.js';
import { sessionUsage } from './lib/usage.js';
import { announceRemoved, announceAdded, bareSessionId } from './lib/announce.js';
import { resolveBackend, describeBackend, normalizeMode, MODES } from './lib/backend.js';
import { identity } from './lib/version.js';

export const name = 'dsh-trash';

const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/;


/**
 * 请宿主停掉一个会话（3 秒上限）。
 *
 * 用 `ctx.parallel` 而不是 `ctx.emit`：前者会等监听器完成。宿主不响应也不算失败——
 * 这只是「请求释放」，成不成由它决定。
 */
async function stopOne(ctx, id) {
  if (!ctx || typeof ctx.parallel !== 'function') return false;
  let timer;
  try {
    const timedOut = new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), 3_000);
      timer.unref?.();
    });
    const done = ctx.parallel('workspace/session-stop', { sessionIds: [id] }).then(() => true, (cause) => {
      note(`唤醒 ${id} 时监听器报错：${(cause && cause.message) || cause}`);
      return false;
    });
    return await Promise.race([done, timedOut]);
  } catch (cause) {
    note(`唤醒 ${id} 失败：${(cause && cause.message) || cause}`);
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * 这个失败是不是「现在不是时候」（会话还被宿主占着），而不是真出错。
 *
 * 一处判定，两处复用：审计的 result 要记成 deferred（否则面板显示「失败」，
 * 用户以为坏了会反复点），202 分支也要靠它决定进延后队列。
 * 文案随版本变过几次，所以同时认 busy 标志与几种措辞。
 */
function isBusyOutcome(outcome) {
  if (!outcome || outcome.ok) return false;
  if (outcome.busy === true) return true;
  return /仍|正在运行|占用|使用中|in use|busy/i.test(String(outcome.error || ''));
}

export function apply(ctx, config = {}) {
  // 保留策略与开关：插件 config 提供默认值，界面里改过的存 state.json 并覆盖它。
  // 必须是 let —— 设置页保存后要立刻生效，而重建模块不在选项里。
  const configDays = Math.max(0, toInt(config.trashRetentionDays, 30));
  const configAutoPurge = config.trashAutoPurge !== false;
  const configBackup = config.backupBeforeDelete !== false;
  const configBackend = normalizeMode(config.deleteBackend);
  let retentionDays = configDays;
  let autoPurge = configAutoPurge;
  let backupBeforeDelete = configBackup;
  let deleteBackendMode = configBackend;

  const currentSettings = () => ({
    retentionDays, autoPurge, backupBeforeDelete, deleteBackend: deleteBackendMode,
    configDays, configAutoPurge, configBackup, configBackend,
  });

  /** 从 state.json 读回界面里存过的设置；缺项回落到 config。 */
  const loadSettings = () => {
    const saved = readState().settings;
    const store = saved && typeof saved === 'object' ? saved : {};
    retentionDays = Math.max(0, toInt(store.retentionDays, configDays));
    autoPurge = (typeof store.autoPurge === 'boolean' ? store.autoPurge : configAutoPurge) === true;
    backupBeforeDelete = (typeof store.backupBeforeDelete === 'boolean' ? store.backupBeforeDelete : configBackup) === true;
    deleteBackendMode = normalizeMode(store.deleteBackend === undefined ? configBackend : store.deleteBackend);
    return currentSettings();
  };
  loadSettings();

  /**
   * 当前应当使用的删除后端。每次操作现取，不缓存：
   * 服务随插件激活/停用变化，缓存一次会把「宿主升级后仍是旧判定」带到重启之前。
   */
  const currentBackend = () => resolveBackend(ctx, deleteBackendMode);

  /**
   * 删完一个会话后必须通知界面，否则侧栏会一直显示这一行，
   * 只能靠刷新整页或重启 DSH 才消失。见 lib/announce.js 的说明。
   *
   * 走官方后端时不发：宿主在 `workspace/session-deleted` 时已经推过
   * `api-session/removed`，再发一次是同一条事件重复投递。
   * 还原后的 `api-session/added` 仍由插件发——官方没有「新增」这条路径。
   */
  const announceDeletions = (ids, backendKind) => {
    if (backendKind === 'official') return;
    for (const id of ids || []) announceRemoved(ctx, id);
  };

  /**
   * 配置成 `official` 而宿主没有官方 API 时（`kind === 'blocked'`），
   * 所有删除入口统一在这里挡回去：拒绝并说明原因，而不是偷偷回退到内置路径
   * ——用户选了「只用官方」，替他改主意比报错更糟。
   *
   * @returns {boolean} 已经回过响应就返回 true，调用方直接 return。
   */
  const refuseBlockedBackend = (backend, response) => {
    if (!backend || backend.kind !== 'blocked') return false;
    send(response, 409, {
      ok: false,
      error: backend.reason || '删除已按配置停用',
      backend: describeBackend(backend),
    });
    return true;
  };

  if (autoPurge && retentionDays > 0) {
    // Delay the first sweep so plugin activation is never blocked by disk work.
    const timer = setTimeout(() => {
      try {
        purgeExpired(retentionDays);
      } catch (cause) {
        note(`启动清理失败：${(cause && cause.message) || cause}`);
      }
      // 启动后也重试一轮延后队列：上次退出时排队的会话现在可能空闲了。
      processDeferred(async (id) => deleteOne(id, { backend: currentBackend(), backup: backupBeforeDelete }))
        .then((run) => announceDeletions(run && run.succeededIds, currentBackend().kind))
        .catch((cause) => {
          note(`启动时延后队列处理失败：${(cause && cause.message) || cause}`);
        });
    }, 15_000);
    timer.unref?.();
  }

  // 延后队列的自有节奏。
  //
  // 原来它只在「刷面板 / 点删除」时被顺手带一下，于是排进去的条目可能几十分钟
  // 一次都没被重试（实测 attempts 停在 0），「空闲后自动删除」成了空话。
  // 这里给它一个 60 秒的定时器；`unref` 保证它不会拖住进程退出，
  // 且用一个在跑标志避免与面板请求里的那次并发重试。
  let deferredSweeping = false;
  const deferredTimer = setInterval(() => {
    if (deferredSweeping) return;
    deferredSweeping = true;
    processDeferred(async (id) => deleteOne(id, { backend: currentBackend(), backup: backupBeforeDelete }))
      .then((run) => {
        if (run && run.succeeded > 0) {
          announceDeletions(run.succeededIds, currentBackend().kind);
          note(`延后队列自动重试：成功 ${run.succeeded}，剩余 ${run.remained}`);
        }
      })
      .catch((cause) => note(`延后队列自动重试失败：${(cause && cause.message) || cause}`))
      .finally(() => { deferredSweeping = false; });
  }, 60_000);
  deferredTimer.unref?.();
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => clearInterval(deferredTimer), 'dsh-trash: deferred sweeper');
  }

  ctx.inject?.(['webServer'], (web) => {
    const routes = [
      {
        // 版本身份：说清「装的是哪一份」。tarball URL 不携带版本，内容变了
        // 地址不变，所以装完就无从判断。指纹比版本号更硬——覆盖发布也能看出来。
        path: '/cleanup/version',
        method: 'GET',
        label: 'cleanup version',
        handler: async (request, response) => {
          const url = new URL(request.url || '/', 'http://localhost');
          const flag = url.searchParams.get('offline');
          const offline = flag === '1' || flag === 'true';
          const result = await identity({ offline });
          note(`VERSION ${result.version ?? '?'} ${result.status}`);
          return send(response, 200, { ok: true, ...result });
        },
      },
      {
        // 当前宿主走哪条删除路径。界面用它决定「要不要自己出右键删除入口」：
        // 0.4.1-alpha.2 起官方菜单已有「删除」，再挂一个就是双入口。
        path: '/cleanup/backend',
        method: 'GET',
        label: 'cleanup backend',
        handler: async (request, response) => {
          const backend = currentBackend();
          note(`BACKEND ${backend.kind}${backend.precondition ? '+precondition' : ''}`);
          return send(response, 200, { ok: true, backend: describeBackend(backend) });
        },
      },
      {
        path: '/cleanup/state',
        method: 'GET',
        label: 'cleanup state',
        handler: async (request, response) => {
          // Sweep on read too, so the panel never lists entries already past retention.
          let purged = { removed: 0, freedBytes: 0 };
          if (autoPurge && retentionDays > 0) {
            try {
              purged = purgeExpired(retentionDays);
            } catch (cause) {
              note(`读取时清理失败：${(cause && cause.message) || cause}`);
            }
          }
          // 分页：默认每页 100 条。`listSessions({limit})` 只对当前页读血缘，
          // 把 403 个会话的 875 ms 降到约 120 ms。
          const url = new URL(request.url || '/', 'http://localhost');
          const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 100, 1), 500);
          const offset = Math.max(Number(url.searchParams.get('offset')) || 0, 0);
          const pageResult = listSessions({ offset, limit });
          const sessions = pageResult.rows;
          const total = pageResult.total;
          const trash = listTrash();
          const health = probeLayout();

          // 打开面板时顺手重试延后队列：宿主没有可靠的后台定时器，
          // 操作驱动是唯一不会因为休眠而停摆的时机。
          let deferredRun = { tried: 0, succeeded: 0, succeededIds: [], remained: 0, failed: [] };
          const backend = currentBackend();
          if (refuseBlockedBackend(backend, response)) return undefined;
          try {
            deferredRun = await processDeferred(async (id) => deleteOne(id, { backend, backup: backupBeforeDelete }));
            announceDeletions(deferredRun.succeededIds, backend.kind);
          } catch (cause) {
            note(`延后队列处理失败：${(cause && cause.message) || cause}`);
          }

          send(response, 200, {
            ok: true,
            health,
            backend: describeBackend(backend),
            sessions,
            trash,
            deferred: listDeferred(),
            deferredRun,
            audit: readAudit(20),
            lock: lockStatus(),
            retention: { days: retentionDays, autoPurge, purged },
            // 设置页只留开关，它的初值也从这里拿，省掉一次请求。
            settings: currentSettings(),
            summary: {
              // sessionCount 是**总数**，sessionBytes 是**当前页之和**——
              // 分页后无法既便宜又准确地给出全量体积，这里如实分开标注。
              sessionCount: total,
              sessionBytes: sessions.reduce((sum, s) => sum + s.sizeBytes, 0),
              sessionBytesScope: 'page',
              trashCount: trash.length,
              trashBytes: trash.reduce((sum, t) => sum + t.sizeBytes, 0),
              trashSessions: trash.reduce((sum, t) => sum + t.sessions, 0),
            },
            page: { offset, limit, total },
          });
        },
      },
      {
        // 设置：GET 读、POST 存。面板搬到左栏之后，设置页只剩这几个开关，
        // 所以必须能在界面上改——以前只有 cordis.patch.yml 里写死的 config。
        path: '/cleanup/settings',
        label: 'cleanup settings',
        handler: async (request, response) => {
          if (request.method !== 'POST') {
            return send(response, 200, {
              ok: true,
              settings: currentSettings(),
              backend: describeBackend(currentBackend()),
            });
          }
          const body = request.body && typeof request.body === 'object' ? request.body : {};
          const store = { ...(readState().settings || {}) };
          if (body.retentionDays !== undefined) store.retentionDays = Math.max(0, toInt(body.retentionDays, retentionDays));
          if (typeof body.autoPurge === 'boolean') store.autoPurge = body.autoPurge;
          if (typeof body.backupBeforeDelete === 'boolean') store.backupBeforeDelete = body.backupBeforeDelete;
          if (body.deleteBackend !== undefined) {
            // 非法值一律回到 auto：配置写错的代价应该是「回到默认」，不是让删除失效。
            store.deleteBackend = normalizeMode(body.deleteBackend);
          }
          writeState({ settings: store });
          loadSettings();
          // 天数调小之后立刻生效，否则用户要等到重启或下次打开面板才看到效果。
          let purged = { removed: 0, freedBytes: 0 };
          if (autoPurge && retentionDays > 0) {
            try {
              purged = purgeExpired(retentionDays);
            } catch (cause) {
              note(`修改保留策略后清理失败：${(cause && cause.message) || cause}`);
            }
          }
          return send(response, 200, { ok: true, settings: currentSettings(), purged });
        },
      },
      {
        // token 用量单独一条路由。
        // `/cleanup/state` 返回的是分页列表，给它附带用量会让每次打开面板都扫日志
        // （774 条消息 265 ms，100 个会话就是几十秒）。这里由前端按需请求。
        path: '/cleanup/usage',
        method: 'POST',
        label: 'cleanup usage',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const ids = Array.isArray(body.ids)
            ? body.ids.filter((v) => typeof v === 'string' && SESSION_ID.test(v))
            : [];
          if (ids.length === 0) return send(response, 400, { ok: false, error: '缺少会话 id' });
          if (ids.length > 200) return send(response, 400, { ok: false, error: '一次最多 200 个会话' });

          const usage = {};
          for (const id of ids) {
            const found = locate(id);
            if (!found || !found.dir) {
              usage[id] = null;
              continue;
            }
            try {
              usage[id] = sessionUsage(found.dir);
            } catch (cause) {
              note(`读取用量失败 ${id}: ${(cause && cause.message) || cause}`);
              usage[id] = null;
            }
          }
          return send(response, 200, { ok: true, usage });
        },
      },
      {
        // 单会话轻量查询：确认框只关心一个会话，没必要为它扫全库。
        // /cleanup/state 会遍历所有会话目录，几百个会话时弹窗要卡几秒；
        // 这里走 summarise(id) 直接定位，只量一个目录。
        path: '/cleanup/session/info',
        method: 'POST',
        label: 'cleanup session info',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const id = typeof body.id === 'string' ? body.id : '';
          if (!SESSION_ID.test(id)) return send(response, 400, { ok: false, error: '会话标识不合法' });
          // 丢掉 dir（绝对路径），不把本机路径暴露给前端。
          const { dir, ...safe } = summarise(id);
          if (!safe.present) return send(response, 404, { ok: false, error: '找不到该会话' });
          // drillDone：用户是否已经成功还原过一次备份。未演练时前端会提示先做一遍。
          return send(response, 200, {
            ok: true,
            session: safe,
            drillDone: Boolean(readState().drillCompletedAt),
          });
        },
      },
      {
        path: '/cleanup/session/delete',
        method: 'POST',
        label: 'cleanup delete session',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const id = typeof body.id === 'string' ? body.id : '';
          if (!SESSION_ID.test(id)) return send(response, 400, { ok: false, error: '会话标识不合法' });

          let result;
          const backend = currentBackend();
          if (refuseBlockedBackend(backend, response)) return undefined;
          try {
            result = await withLock('delete-session', async () => {
              const before = summarise(id);
              const outcome = await deleteOne(id, {
                backend,
                backup: body.backup === undefined ? backupBeforeDelete : body.backup !== false,
                export: body.export === true,
              });
              // 审计在锁内写，保证「备份 → 删除 → 记录」是一个不可分割的顺序。
              audit({
                action: 'delete',
                sessionId: bareSessionId(id),
                title: before.title,
                sizeBytes: before.sizeBytes,
                backup: outcome.backup || '',
                backupSha: outcome.backup ? fingerprint(outcome.backup) : '',
                result: outcome.ok ? 'ok' : (isBusyOutcome(outcome) ? 'deferred' : 'failed'),
                error: outcome.ok ? '' : outcome.error,
                // 记下用的是哪条路径：将来决定「能不能退休内置删除」要靠这份数据。
                detail: `backend=${outcome.backend || backend.kind}`,
              });
              return outcome;
            });
          } catch (cause) {
            const message = String((cause && cause.message) || cause);
            return send(response, 409, { ok: false, error: message });
          }

          // 关键一步：删成功后通知界面把这一行去掉（官方后端自己会发，不再重发）。
          if (result.ok) announceDeletions([id], result.backend || backend.kind);

          // 活跃会话被拒时进队列：用户不用自己盯着，之后每次操作会顺手重试。
          // 这是「现在不是时候」而不是失败，所以返回 202 且 payload.ok = true ——
          // 前端按 ok 判成败，写 ok: false 会让它渲染成红框「失败」，把人吓一跳。
          if (!result.ok && isBusyOutcome(result)) {
            const info = summarise(id);
            enqueueDeferred({ id, title: info.title, reason: result.error });
            return send(response, 202, {
              ok: true,
              deferred: true,
              queued: true,
              message: `${info.title ? '「' + info.title + '」' : '该会话'}正在使用中，已排入延后队列——它空闲后会自动删除。`,
            });
          }

          return send(response, result.ok ? 200 : 500, result);
        },
      },
      {
        path: '/cleanup/session/export',
        method: 'POST',
        label: 'cleanup export session',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const id = typeof body.id === 'string' ? body.id : '';
          if (!SESSION_ID.test(id)) return send(response, 400, { ok: false, error: '会话标识不合法' });
          const found = locate(id);
          if (!found) return send(response, 404, { ok: false, error: '找不到该会话目录' });
          const markdown = renderMarkdown(id, found.dir);
          if (markdown === null) return send(response, 500, { ok: false, error: '会话日志无法解压' });
          return send(response, 200, { ok: true, markdown });
        },
      },
      {
        path: '/cleanup/batch',
        method: 'POST',
        label: 'cleanup batch delete',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const ids = Array.isArray(body.ids) ? body.ids.filter((v) => typeof v === 'string' && SESSION_ID.test(v)) : [];
          const keep = new Set(Array.isArray(body.keep) ? body.keep : []);
          const targets = ids.filter((id) => !keep.has(id)).slice(0, 200);
          if (targets.length === 0) return send(response, 400, { ok: false, error: '没有可删除的会话' });
          const stamp = stampName();
          const backend = currentBackend();
          if (refuseBlockedBackend(backend, response)) return undefined;
          let results;
          try {
            results = await withLock('batch-delete', async () => {
              const out = [];
              // 逐条删：官方删除要拿写锁并停会话，并发调用没有收益，反而更难读日志。
              for (const id of targets) {
                const before = summarise(id);
                const outcome = await deleteOne(id, {
                  backend,
                  stamp,
                  backup: body.backup === undefined ? backupBeforeDelete : body.backup !== false,
                  export: body.export === true,
                });
                audit({
                  action: 'batch-delete',
                  sessionId: bareSessionId(id),
                  title: before.title,
                  sizeBytes: before.sizeBytes,
                  backup: outcome.backup || '',
                  backupSha: outcome.backup ? fingerprint(outcome.backup) : '',
                  result: outcome.ok ? 'ok' : 'failed',
                  error: outcome.ok ? '' : outcome.error,
                  detail: `backend=${outcome.backend || backend.kind}`,
                });
                out.push(outcome);
              }
              return out;
            });
          } catch (cause) {
            return send(response, 409, { ok: false, error: String((cause && cause.message) || cause) });
          }
          announceDeletions(results.filter((r) => r.ok).map((r) => r.id), backend.kind);
          return send(response, 200, {
            ok: true,
            stamp,
            deleted: results.filter((r) => r.ok).length,
            failed: results.filter((r) => !r.ok),
          });
        },
      },
      {
        path: '/cleanup/trash/restore',
        method: 'POST',
        label: 'cleanup restore trash',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const entry = typeof body.entry === 'string' ? body.entry : '';
          let result;
          try {
            result = await withLock('restore', async () => {
              // 完整恢复：文件写回后还要重绑工作区/位置/归档/置顶/定时任务，
              // 所以这条路要 ctx（`restoreOne` 内部按 meta.json 决定做到哪一步）。
              const out = await restoreOne(entry, ctx);
              audit({
                action: 'restore',
                sessionId: entry,
                title: '',
                result: out.ok ? 'ok' : 'failed',
                error: out.ok ? '' : out.error,
                extra: {
                  restored: (out.restored || []).filter((r) => r.ok).length,
                  legacyBackup: out.legacyBackup === true,
                  unresolved: (out.unresolved || []).length,
                },
              });
              return out;
            });
          } catch (cause) {
            return send(response, 409, { ok: false, error: String((cause && cause.message) || cause) });
          }
          // 还原后把会话重新塞回侧栏。不通知的话，磁盘上有、界面上没有，
          // 用户会以为还原失败。
          for (const row of result.restored || []) {
            if (row.ok) announceAdded(ctx, row.id);
          }
          return send(response, result.ok ? 200 : 400, result);
        },
      },
      {
        path: '/cleanup/trash/purge',
        method: 'POST',
        label: 'cleanup purge trash',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const entry = typeof body.entry === 'string' ? body.entry : '';
          let result;
          try {
            result = await withLock('purge', async () => {
              const out = body.all === true ? purgeAll() : purgeOne(entry);
              audit({
                action: body.all === true ? 'purge-all' : 'purge',
                sessionId: entry,
                title: '',
                result: out.ok ? 'ok' : 'failed',
                error: out.ok ? '' : out.error,
              });
              return out;
            });
          } catch (cause) {
            return send(response, 409, { ok: false, error: String((cause && cause.message) || cause) });
          }
          return send(response, result.ok ? 200 : 400, result);
        },
      },
      {
        // 手动重试延后队列。打开面板时会自动跑一轮，这个路由给「我现在就想试」用。
        path: '/cleanup/deferred/run',
        method: 'POST',
        label: 'cleanup run deferred',
        handler: async (request, response) => {
          let run;
          const backend = currentBackend();
          if (refuseBlockedBackend(backend, response)) return undefined;
          try {
            run = await withLock('deferred-run', async () =>
              processDeferred(async (id) => deleteOne(id, { backend, backup: backupBeforeDelete })),
            );
          } catch (cause) {
            return send(response, 409, { ok: false, error: String((cause && cause.message) || cause) });
          }
          announceDeletions(run.succeededIds, backend.kind);
          return send(response, 200, { ok: true, ...run, backend: describeBackend(backend), deferred: listDeferred() });
        },
      },
      {
        // 唤醒：请宿主停掉这个会话，然后立刻重试删除。
        //
        // 宿主的写锁挂在 SessionHandle 上，只有持有者 close 才释放，插件没有 API
        // 能解锁别人。但如果占着它的是 DSH 自己的 Agent，一次 workspace/session-stop
        // 就会让那个 Agent 关掉会话、锁随之释放。安全：宿主不答应就什么也不会发生。
        path: '/cleanup/deferred/wake',
        method: 'POST',
        label: 'cleanup wake deferred',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const id = typeof body.id === 'string' ? body.id : '';
          if (!SESSION_ID.test(id)) return send(response, 400, { ok: false, error: '会话标识不合法' });
          const backend = currentBackend();
          if (refuseBlockedBackend(backend, response)) return undefined;

          const stopped = await stopOne(ctx, id);
          // 给宿主一点时间关句柄，再重试；刚 stop 完就删，锁还在。
          await new Promise((resolve) => setTimeout(resolve, 400));

          let outcome;
          try {
            outcome = await withLock('delete-session', () => deleteOne(id, { backend, backup: backupBeforeDelete }));
          } catch (cause) {
            return send(response, 409, { ok: false, error: String((cause && cause.message) || cause) });
          }
          if (outcome.ok) {
            removeDeferred(id);
            announceDeletions([id], outcome.backend || backend.kind);
            return send(response, 200, { ok: true, woke: stopped, deleted: true, deferred: listDeferred() });
          }
          const busy = isBusyOutcome(outcome);
          return send(response, busy ? 202 : 409, {
            ok: busy,
            woke: stopped,
            deleted: false,
            deferred: listDeferred(),
            message: busy
              ? '宿主没有释放这个会话，它仍在使用中。可能被别的进程占着——重启 DSH 一定能释放。'
              : String(outcome.error || '删除失败'),
          });
        },
      },
      {
        // 强制删除：跳过宿主写锁，直接删目录 + 清登记。
        // 危险动作，必须显式 confirm: true；审计记 forced，面板用红色标出来。
        path: '/cleanup/session/force-delete',
        method: 'POST',
        label: 'cleanup force delete session',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const id = typeof body.id === 'string' ? body.id : '';
          if (!SESSION_ID.test(id)) return send(response, 400, { ok: false, error: '会话标识不合法' });
          if (body.confirm !== true) {
            return send(response, 400, { ok: false, error: '强制删除需要二次确认（confirm: true）' });
          }
          const backend = currentBackend();
          const before = summarise(id);
          let outcome;
          try {
            outcome = await withLock('delete-session', () =>
              deleteOne(id, { backend, force: true, backup: body.backup !== false }),
            );
          } catch (cause) {
            return send(response, 409, { ok: false, error: String((cause && cause.message) || cause) });
          }
          audit({
            action: 'delete',
            sessionId: bareSessionId(id),
            title: before.title,
            sizeBytes: before.sizeBytes,
            backup: outcome.backup || '',
            backupSha: outcome.backup ? fingerprint(outcome.backup) : '',
            result: outcome.ok ? 'forced' : 'failed',
            error: outcome.ok ? '' : outcome.error,
            detail: 'forced=true',
          });
          if (outcome.ok) {
            removeDeferred(id);
            announceDeletions([id], 'legacy');
          }
          return send(response, outcome.ok ? 200 : 409, { ...outcome, forced: true, deferred: listDeferred() });
        },
      },
      {
        // 放弃某个待删项，或清空整个队列。不删文件，只是不再排队。
        path: '/cleanup/deferred/drop',
        method: 'POST',
        label: 'cleanup drop deferred',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          if (body.all === true) {
            const count = clearDeferred();
            return send(response, 200, { ok: true, cleared: count });
          }
          const id = typeof body.id === 'string' ? body.id : '';
          if (!SESSION_ID.test(id)) return send(response, 400, { ok: false, error: '会话标识不合法' });
          return send(response, 200, { ok: true, removed: removeDeferred(id) });
        },
      },
      {
        // 最近的审计记录，新的在前。`limit` 默认 50，上限 500。
        path: '/cleanup/audit',
        method: 'GET',
        label: 'cleanup audit',
        handler: async (request, response) => {
          const url = String(request.url || '');
          const match = /[?&]limit=(\d+)/.exec(url);
          const limit = Math.min(500, Math.max(1, match ? Number(match[1]) : 50));
          return send(response, 200, { ok: true, entries: readAudit(limit) });
        },
      },
      {
        path: '/cleanup/workspaces',
        method: 'GET',
        label: 'cleanup workspaces',
        handler: async (request, response) => {
          const rows = listWorkspaces();
          return send(response, 200, {
            ok: true,
            workspaces: rows,
            total: rows.reduce((s, r) => s + r.sessionCount, 0),
            sizeBytes: rows.reduce((s, r) => s + r.sizeBytes, 0),
          });
        },
      },
      {
        // dryRun 默认 true：不传 force 就只报告「会删多少个、释放多少」，不动手。
        path: '/cleanup/workspace/clear',
        method: 'POST',
        label: 'cleanup workspace clear',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const key = typeof body.key === 'string' ? body.key : '';
          if (!key) return send(response, 400, { ok: false, error: '缺少工作区 key' });
          const dryRun = body.force !== true;
          const backend = currentBackend();
          if (refuseBlockedBackend(backend, response)) return undefined;
          try {
            const result = await withLock(`workspace:${key}`, async () =>
              clearWorkspace(key, {
                deleteOne: (id, opts) => deleteOne(id, { ...opts, backend }),
                dryRun,
              }),
            );
            if (!dryRun) {
              audit({
                action: 'workspace-clear',
                sessionId: key,
                title: key,
                result: result.failed.length === 0 ? 'ok' : 'failed',
                detail: `共 ${result.total}，删除 ${result.deleted}，失败 ${result.failed.length}，backend=${backend.kind}`,
              });
              announceDeletions(result.deletedIds, backend.kind);
            }
            return send(response, 200, { ok: true, ...result });
          } catch (cause) {
            const message = String((cause && cause.message) || cause);
            note(`workspace clear 失败：${message}`);
            return send(response, message.includes('正在进行中') ? 409 : 500, { ok: false, error: message });
          }
        },
      },
      {
        path: '/cleanup/open',
        method: 'GET',
        label: 'cleanup open targets',
        handler: async (request, response) => {
          const url = String(request.url || '');
          const raw = /[?&]path=([^&]+)/.exec(url);
          if (!raw) return send(response, 200, { ok: true, targets: openTargets() });
          const target = decodeURIComponent(raw[1]);
          try {
            resolveOpenTarget(target);
          } catch (cause) {
            return send(response, 400, { ok: false, error: String(cause.message || cause) });
          }
          try {
            const opened = openInFileManager(target);
            return send(response, 200, { ok: true, ...opened });
          } catch (cause) {
            return send(response, 500, { ok: false, error: String(cause.message || cause) });
          }
        },
      },
    ];

    // ctx.inject 的回调参数是 ctx 本身，服务要从 ctx.webServer 取，不能直接 ctx.register。
    const server = web?.webServer ?? (typeof web?.get === 'function' ? web.get('webServer') : undefined);
    if (!server || typeof server.register !== 'function') {
      note('ERROR: webServer 服务不可用，路由未注册');
      return;
    }
    // 关键约束（实测得出，别再走回头路）：
    //   resource 路由只接受 GET/HEAD —— POST 在框架层就被判 405，根本进不到处理器。
    //   证据：GET /cleanup/state 未认证返回 401（路径已匹配、auth 已生效），
    //         而 POST /cleanup/session/delete 返回 405 且日志里没有 REQ 记录。
    //   所以写操作必须用 handler：req 是 Node IncomingMessage（可读流），
    //   res 带 writeHead/end（早期版本用同一写法确实成功删除过会话）。
    for (const route of routes) {
      server.register({
        kind: 'exact',
        path: route.path,
        auth: 'required',
        handler: async (request, response) => {
          note(`REQ ${request.method} ${route.path}`);
          if (route.method && request.method !== route.method) {
            note(`405 ${request.method} !== ${route.method} on ${route.path}`);
            return send(response, 405, { ok: false, error: 'method not allowed' });
          }

          let body = {};
          if (request.method === 'POST' || request.method === 'PUT') {
            try {
              body = await readJsonBody(request);
            } catch (cause) {
              note(`400 ${route.path}: 请求体解析失败 ${(cause && cause.message) || cause}`);
              return send(response, 400, { ok: false, error: '请求体不是合法 JSON' });
            }
          }

          try {
            await route.handler(
              { method: request.method, body, headers: request.headers, url: request.url },
              response,
            );
          } catch (cause) {
            note(`ERROR ${route.path}: ${(cause && cause.message) || cause}`);
            try {
              send(response, 500, { ok: false, error: String((cause && cause.message) || cause) });
            } catch {
              /* 响应可能已写出，忽略二次写入错误 */
            }
          }
        },
      });
    }
    note(`mounted ${routes.length} cleanup routes`);
  });
}

