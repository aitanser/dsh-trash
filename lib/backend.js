/**
 * 删除后端选择：官方 API 优先，缺了回退到内置删除。
 *
 * 为什么会有两条路径
 * ------------------
 * DSH 在 0.4.0 里把「带锁、带清理链、崩溃安全」的删除做进了宿主，
 * 但官方右键删除入口直到 0.4.1-alpha.2 才出现。所以同一个插件要同时服务：
 *
 *   0.4.1-alpha.2+   官方 API + 锁内备份（precondition）+ 官方 UI 让位
 *   0.4.0-alpha.2+   官方 API，没有锁内钩子，只能删前备份
 *   ≤0.4.0-alpha.1   没有官方 API，用内置删除（依赖磁盘布局，已有结构探测兜底）
 *
 * 版本事实（逐版本下载 `@deepseek-ai/dsh-workspace` 与
 * `@deepseek-ai/dsh-session-persistence` 核对得出，别再凭印象改）：
 *
 * | 能力                                          | 首个版本            |
 * |-----------------------------------------------|---------------------|
 * | `Workspace.attachSession/insertSessionBefore`  | `0.2.0-rc.1`        |
 * | persistence `reserveDeletion` + `delete` 能力   | `0.4.0-alpha.1`     |
 * | `WorkspaceRegistry.deleteSession(id)`          | `0.4.0-alpha.2`     |
 * | `DeleteSessionOptions.precondition` / `canDeleteSessions` | `0.4.1-alpha.2` |
 * | 官方右键删除入口（`DeleteSession.tsx`）          | `0.4.1-alpha.2`     |
 *
 * `hasOfficialUi` 之所以等于 `precondition`：这两样在 0.4.1-alpha.2 同版落地，
 * 0.4.1-alpha.1 里既没有 precondition 也没有右键入口（已核对包内文件）。
 * 一旦将来的版本把两者拆开，这里要改成显式探测，不要继续沿用等号。
 */

/** `WorkspaceRegistry.deleteSession` 首次出现的版本。 */
export const OFFICIAL_SINCE = '0.4.0-alpha.2';

/** `precondition` 与官方右键删除入口首次出现的版本。 */
export const PRECONDITION_SINCE = '0.4.1-alpha.2';

/**
 * 取一个可选服务：`ctx.get(name)` 优先，属性访问兜底。
 *
 * 不写进 `ctx.inject` 的依赖列表——那样会让整个插件（含路由）等一个
 * 可能不存在的服务，旧版本上会直接不激活。
 */
function serviceOf(ctx, name) {
  if (!ctx) return undefined;
  try {
    if (typeof ctx.get === 'function') {
      const found = ctx.get(name);
      if (found !== undefined) return found;
    }
  } catch {
    // 服务访问失败等同于「没有这个服务」，由调用方回退。
  }
  try {
    return ctx[name];
  } catch {
    return undefined;
  }
}

/**
 * 判定当前宿主该走哪条删除路径。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @returns {{
 *   kind: 'official' | 'legacy',
 *   registry: object | null,
 *   precondition: boolean,
 *   hasOfficialUi: boolean,
 *   source: string,
 * }}
 */
export function resolveBackend(ctx) {
  const registry = serviceOf(ctx, 'workspaceRegistry');
  const official = Boolean(registry) && typeof registry.deleteSession === 'function';
  let precondition = false;
  if (official) {
    try {
      // getter 定义在原型上，`in` 会沿原型链找到；用 hasOwnProperty 会漏。
      precondition = 'canDeleteSessions' in registry;
    } catch {
      precondition = false;
    }
  }
  return {
    kind: official ? 'official' : 'legacy',
    registry: official ? registry : null,
    precondition,
    hasOfficialUi: precondition,
    source: official
      ? (precondition ? `官方 API（${PRECONDITION_SINCE} 起）` : `官方 API（${OFFICIAL_SINCE} 起）`)
      : '内置删除（宿主无 deleteSession）',
  };
}

/**
 * 给路由用的可 JSON 化摘要。不能把服务对象塞进响应体。
 *
 * @param {ReturnType<typeof resolveBackend>} backend
 */
export function describeBackend(backend) {
  const safe = backend || { kind: 'legacy', precondition: false, hasOfficialUi: false, source: '' };
  return {
    kind: safe.kind,
    precondition: Boolean(safe.precondition),
    hasOfficialUi: Boolean(safe.hasOfficialUi),
    officialSince: OFFICIAL_SINCE,
    preconditionSince: PRECONDITION_SINCE,
    source: safe.source || '',
  };
}

/**
 * 官方删除失败的原因归类。
 *
 * 宿主抛的是 `dsh-workspace` 自己的错误类，跨包没有类同一个性，
 * 所以只能认 `name`；远端层会换成 RemoteError 的 `code`，两条都认。
 *
 * @param {unknown} cause
 * @returns {'busy' | 'missing' | 'unsupported' | 'subagent' | 'failed'}
 */
export function officialErrorKind(cause) {
  const name = String((cause && cause.name) || '');
  if (name === 'WorkspaceSessionReleaseTimeoutError' || name === 'SessionAlreadyOwnedError') return 'busy';
  if (name === 'WorkspaceUnknownSessionError') return 'missing';
  if (name === 'WorkspaceSessionDeleteUnsupportedError') return 'unsupported';
  if (name === 'WorkspaceSessionDeleteOriginError') return 'subagent';
  if (name === 'WorkspaceSessionDeleteFailedError') return 'failed';

  const code = String((cause && cause.code) || '');
  if (code === 'workspace/session-delete-busy') return 'busy';
  if (code === 'session/not-found') return 'missing';
  if (code === 'session/delete-unsupported') return 'unsupported';
  if (code === 'workspace/session-delete-failed') return 'failed';
  if (code === 'gateway/bad-request') return 'subagent';
  return 'failed';
}
