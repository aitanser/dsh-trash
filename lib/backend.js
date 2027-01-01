/**
 * 删除后端选择：官方 API 优先，也可由用户指定；缺了官方 API 时用内置删除。
 *
 * 三种模式（配置项 `deleteBackend`）
 * --------------------------------
 *   auto      宿主有 `workspaceRegistry.deleteSession` 就走官方，没有就走内置（默认）
 *   official  强制官方；宿主没有该 API 时拒绝删除并说明原因，而不是偷偷回退
 *   legacy    强制内置，即使宿主有官方 API 也用内置（供用户对照、排障）
 *
 * 为什么内置路径也要做到「媲美官方」
 * --------------------------------
 * 内置路径原来只是删目录，代价是留下悬空登记（工作区成员表、归档集、置顶集、
 * 定时任务），而这类不一致不会报错，只会在以后某天以「侧栏里有个打不开的会话」
 * 的形式出现。官方那套拆开看全是公开接口，所以内置路径可以补齐同样的动作，
 * 只是不用官方那个打包好的入口：
 *
 *   workspace/session-stop        停掉工作（0.3.0-rc.2 起有该事件）
 *   sessionPersistence.reserveDeletion  拿真写锁并走宿主的删除实现（0.4.0-alpha.1 起）
 *   Workspace.detachSession       清工作区成员表（0.2.0-rc.1 起）
 *   WorkspaceRegistry.unarchiveSession / unpinSession  清归档集 / 置顶集
 *
 * 补齐之后两条路径的差别只剩「定时任务」一格（旧版本没有
 * `workspace/session-deleted` 事件，Schedule 也就没在听），
 * 这一格在文档与面板里如实标注，不假装持平。
 *
 * 版本事实（逐版本下载 `@deepseek-ai/dsh-workspace` 与
 * `@deepseek-ai/dsh-session-persistence` 核对得出，别再凭印象改）：
 *
 * | 能力                                          | 首个版本            |
 * |-----------------------------------------------|---------------------|
 * | `Workspace.attachSession/insertSessionBefore`  | `0.2.0-rc.1`        |
 * | `workspace/session-stop` 事件                  | `0.3.0-rc.2`        |
 * | persistence `reserveDeletion` + `delete` 能力   | `0.4.0-alpha.1`     |
 * | `WorkspaceRegistry.deleteSession(id)`          | `0.4.0-alpha.2`     |
 * | `DeleteSessionOptions.precondition` / `canDeleteSessions` | `0.4.1-alpha.2` |
 * | 官方右键删除入口（`DeleteSession.tsx`）          | `0.4.1-alpha.2`     |
 * | `workspace/session-deleted` 事件                | `0.4.0-alpha.2`     |
 *
 * `hasOfficialUi` 之所以等于 `precondition`：这两样在 0.4.1-alpha.2 同版落地，
 * 0.4.1-alpha.1 里既没有 precondition 也没有右键入口（已核对包内文件）。
 * 一旦将来的版本把两者拆开，这里要改成显式探测，不要继续沿用等号。
 */

/** `WorkspaceRegistry.deleteSession` 首次出现的版本。 */
export const OFFICIAL_SINCE = '0.4.0-alpha.2';

/** `precondition` 与官方右键删除入口首次出现的版本。 */
export const PRECONDITION_SINCE = '0.4.1-alpha.2';

/** `sessionPersistence.reserveDeletion` 首次出现的版本。 */
export const RESERVE_SINCE = '0.4.0-alpha.1';

/** 允许的 `deleteBackend` 取值。 */
export const MODES = ['auto', 'official', 'legacy'];

/**
 * 把配置里的值收敛到合法模式；非法值一律当 `auto`，不报错。
 * 配置写错的代价应该是「回到默认」，而不是让删除失效。
 *
 * @param {unknown} value
 * @returns {'auto' | 'official' | 'legacy'}
 */
export function normalizeMode(value) {
  const raw = String(value || '').trim().toLowerCase();
  return MODES.includes(raw) ? /** @type {any} */ (raw) : 'auto';
}

/**
 * 取一个可选服务：`ctx.get(name)` 优先，属性访问兜底。
 *
 * 不写进 `ctx.inject` 的依赖列表——那样会让整个插件（含路由）等一个
 * 可能不存在的服务，旧版本上会直接不激活。
 *
 * @param {any} ctx
 * @param {string} name
 */
export function serviceOf(ctx, name) {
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

/** 读一个原型上的 getter 是否存在（`in` 会沿原型链找到，hasOwnProperty 会漏）。 */
function hasGetter(target, key) {
  try {
    return Boolean(target) && key in target;
  } catch {
    return false;
  }
}

/**
 * 探测内置路径能补齐哪些官方动作。逐项 try/catch：某一项探测失败只让那一项
 * 降级，不能让整条内置路径消失。
 *
 * @param {any} ctx
 */
export function legacyCapabilities(ctx) {
  const registry = serviceOf(ctx, 'workspaceRegistry');
  const persistence = serviceOf(ctx, 'sessionPersistence');
  let workspaceApi = false;
  try {
    const list = registry && typeof registry.list === 'function' ? registry.list() : [];
    workspaceApi = list.some((entry) => entry && typeof entry.detachSession === 'function');
  } catch {
    workspaceApi = false;
  }
  return {
    stop: Boolean(ctx) && typeof ctx.parallel === 'function',
    reserveDeletion: Boolean(persistence) && typeof persistence.reserveDeletion === 'function',
    detach: workspaceApi,
    archiveCleanup: hasGetter(registry, 'unarchiveSession'),
    pinCleanup: hasGetter(registry, 'unpinSession'),
  };
}

/**
 * 判定当前宿主该走哪条删除路径。
 *
 * @param {any} ctx
 * @param {unknown} [mode] 配置里的 `deleteBackend`
 * @returns {{
 *   kind: 'official' | 'legacy' | 'blocked',
 *   mode: 'auto' | 'official' | 'legacy',
 *   registry: any,
 *   ctx: any,
 *   precondition: boolean,
 *   hasOfficialUi: boolean,
 *   parity: { stop: boolean, reserveDeletion: boolean, detach: boolean, archiveCleanup: boolean, pinCleanup: boolean },
 *   reason: string,
 *   source: string,
 * }}
 */
export function resolveBackend(ctx, mode) {
  const requested = normalizeMode(mode);
  const registry = serviceOf(ctx, 'workspaceRegistry');
  const official = Boolean(registry) && typeof registry.deleteSession === 'function';
  const precondition = official && hasGetter(registry, 'canDeleteSessions');
  const parity = legacyCapabilities(ctx);

  let kind;
  let reason = '';
  if (requested === 'legacy') {
    kind = 'legacy';
  } else if (requested === 'official') {
    kind = official ? 'official' : 'blocked';
    if (!official) reason = `当前宿主没有 workspaceRegistry.deleteSession（需 ${OFFICIAL_SINCE} 起），已按配置拒绝删除`;
  } else {
    kind = official ? 'official' : 'legacy';
  }

  const source = kind === 'official'
    ? (precondition ? `官方 API（${PRECONDITION_SINCE} 起，锁内备份）` : `官方 API（${OFFICIAL_SINCE} 起，删前备份）`)
    : kind === 'legacy'
      ? (requested === 'legacy'
        ? `内置删除（用户在配置里指定；锁${parity.reserveDeletion ? '：宿主 reservation' : '：插件自建'}）`
        : `内置删除（宿主无 deleteSession${parity.reserveDeletion ? '，用宿主 reservation' : '，用插件自建锁'}）`)
      : '删除已按配置停用';

  return {
    kind,
    mode: requested,
    registry: kind === 'official' ? registry : null,
    ctx,
    precondition,
    hasOfficialUi: precondition,
    parity,
    reason,
    source,
  };
}

/**
 * 给路由用的可 JSON 化摘要。不能把服务对象塞进响应体。
 *
 * @param {ReturnType<typeof resolveBackend>} backend
 */
export function describeBackend(backend) {
  const safe = backend || {
    kind: 'legacy', mode: 'auto', precondition: false, hasOfficialUi: false, source: '', reason: '', parity: {},
  };
  return {
    kind: safe.kind,
    mode: safe.mode || 'auto',
    precondition: Boolean(safe.precondition),
    hasOfficialUi: Boolean(safe.hasOfficialUi),
    officialSince: OFFICIAL_SINCE,
    preconditionSince: PRECONDITION_SINCE,
    reserveSince: RESERVE_SINCE,
    // 内置路径补齐了哪几项官方动作。面板用它说明「差在哪」，不是拿来吹自己。
    parity: {
      stop: Boolean(safe.parity && safe.parity.stop),
      reserveDeletion: Boolean(safe.parity && safe.parity.reserveDeletion),
      detach: Boolean(safe.parity && safe.parity.detach),
      archiveCleanup: Boolean(safe.parity && safe.parity.archiveCleanup),
      pinCleanup: Boolean(safe.parity && safe.parity.pinCleanup),
    },
    reason: safe.reason || '',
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
