/**
 * dsh-cleanup — Host half.
 *
 * Session deletion for DSH, which only archives. Everything destructive is
 * guarded: the session directory is copied into `~/.dsh/session-trash` first,
 * and the projection checkpoint is removed only after the copy succeeds.
 *
 * Routes (all owner-only through `auth: 'required'`):
 *   GET  /cleanup/state              sessions + trash + summary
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
import { readJsonBody, send, jsonResponse } from './lib/http.js';
import { candidates, dataDir, statePath, sessionsRoot, trashRoot, projCacheFile, workspaceKeys, STATE_FILE_NAME } from './lib/paths.js';
import { readState, writeState } from './lib/state.js';
import { probeLayout, JOURNAL } from './lib/probe.js';
import { toInt, statSafe, measure, newestFileTime } from './lib/measure.js';
import { sessionTitle, cachedTitle } from './lib/title.js';
import { locate, copyTree, removeTree, stampName, summarise, listSessions, deleteOne } from './lib/session.js';
import { listTrash, restoreOne, purgeOne, purgeAll, trashAgeDays, purgeExpired, TRASH_ENTRY } from './lib/trash.js';
import { readJournalLines, textOf, renderMarkdown } from './lib/export-md.js';

export const name = 'dsh-cleanup';

const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/;


export function apply(ctx, config = {}) {
  // Trash retention: `trashRetentionDays` defaults to 30; 0 means "keep forever".
  // `trashAutoPurge: false` disables the background sweep but leaves manual purge.
  const retentionDays = Math.max(0, toInt(config.trashRetentionDays, 30));
  const autoPurge = config.trashAutoPurge !== false;

  if (autoPurge && retentionDays > 0) {
    // Delay the first sweep so plugin activation is never blocked by disk work.
    const timer = setTimeout(() => {
      try {
        purgeExpired(retentionDays);
      } catch (cause) {
        note(`启动清理失败：${(cause && cause.message) || cause}`);
      }
    }, 15_000);
    timer.unref?.();
  }

  ctx.inject?.(['webServer'], (web) => {
    const routes = [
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
          const sessions = listSessions();
          const trash = listTrash();
          const health = probeLayout();
          send(response, 200, {
            ok: true,
            health,
            sessions,
            trash,
            retention: { days: retentionDays, autoPurge, purged },
            summary: {
              sessionCount: sessions.length,
              sessionBytes: sessions.reduce((sum, s) => sum + s.sizeBytes, 0),
              trashCount: trash.length,
              trashBytes: trash.reduce((sum, t) => sum + t.sizeBytes, 0),
              trashSessions: trash.reduce((sum, t) => sum + t.sessions, 0),
            },
          });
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
          const result = deleteOne(id, { backup: body.backup !== false, export: body.export === true });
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
          const results = targets.map((id) =>
            deleteOne(id, { stamp, backup: body.backup !== false, export: body.export === true }),
          );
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
          const result = restoreOne(typeof body.entry === 'string' ? body.entry : '');
          return send(response, result.ok ? 200 : 400, result);
        },
      },
      {
        path: '/cleanup/trash/purge',
        method: 'POST',
        label: 'cleanup purge trash',
        handler: async (request, response) => {
          const body = await readJsonBody(request);
          const result = body.all === true ? purgeAll() : purgeOne(typeof body.entry === 'string' ? body.entry : '');
          return send(response, result.ok ? 200 : 400, result);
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

