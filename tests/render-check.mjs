/**
 * client.js 渲染演练：没有浏览器，就用一个最小 React 替身把组件树跑一遍。
 *
 * 目的不是截图，而是抓「渲染路径上的引用错误」——这个问题在真实环境里
 * 曾表现为「整块设置项直接消失」，而且没有任何日志。
 *
 * 做法：mock React 的 createElement 递归展开函数组件，hooks 用「按组件名 + 调用序号」
 * 注入，这样可以把 state=null / 有数据 / 五个页签都覆盖到。
 */
import fs from 'node:fs';

const clientPath = process.argv[2];
const source = fs.readFileSync(clientPath, 'utf8');

let captured = null;
globalThis.window = {
  __ModuleLoader__: {
    load: (def) => {
      captured = def;
    },
  },
};

const overrides = new Map();
const problems = [];

const React = {
  Fragment: Symbol('Fragment'),
  Component: class Component {
    constructor(props) {
      this.props = props;
    }
  },
  // React 把 children 同时放在 props.children 里 —— 错误边界读的就是
  // `this.props.children`，之前漏了这一步，于是 boundary 之后的内容从未被渲染过，
  // 「渲染演练通过」是假的。
  createElement: (type, props, ...children) => {
    const flat = children.flat(Infinity);
    const next = { ...(props || {}) };
    if (flat.length) next.children = flat.length === 1 ? flat[0] : flat;
    return { type, props: next, children: flat };
  },
  // 面板里的 Tabs 之类会用 cloneElement 给子节点补 props。
  // 替身缺它时整块面板抛错，演练会报 7 条「React.cloneElement is not a function」——
  // 那是替身的缺口，不是界面的缺陷（0.1.3 的产物也一直是这个结果），
  // 所以这里补上，让这套自检重新有判别力。
  cloneElement: (element, props, ...children) => {
    if (!element || typeof element !== 'object') return element;
    const merged = { ...(element.props || {}), ...(props || {}) };
    const flat = children.flat(Infinity);
    const nextChildren = flat.length > 0 ? flat : element.children || [];
    if (nextChildren.length > 0) merged.children = nextChildren.length === 1 ? nextChildren[0] : nextChildren;
    return { ...element, props: merged, children: nextChildren };
  },
  useState: null,
  useEffect: () => {},
  useMemo: (fn) => fn(),
  useCallback: (fn) => fn,
};

let hookIndex = 0;
let currentName = '';
React.useState = (init) => {
  const table = overrides.get(currentName) || [];
  const value = hookIndex < table.length ? table[hookIndex] : typeof init === 'function' ? init() : init;
  hookIndex += 1;
  return [value, () => {}];
};

function renderNode(node, depth = 0) {
  if (node === null || node === undefined || node === false || node === true) return null;
  if (typeof node === 'string' || typeof node === 'number') return { text: String(node) };
  if (Array.isArray(node)) return node.map((child) => renderNode(child, depth));
  const { type, props } = node;

  if (type === React.Fragment) return renderChildrenOf(node);
  if (typeof type === 'string') {
    // DOM 元素：只递归 children，顺便查一遍 style 里有没有 undefined 值。
    for (const [key, value] of Object.entries(props.style || {})) {
      if (value === undefined) problems.push(`style.${key} 为 undefined（depth ${depth}）`);
    }
    return renderChildrenOf(node);
  }
  if (typeof type === 'function') {
    // 错误边界是 class 组件。正常情况（没有错误）它渲染 children，
    // 所以这里真的调它的 render()，否则 Panel 永远在 boundary 后面渲染不到。
    if (type.prototype instanceof React.Component) {
      try {
        const instance = new type(props);
        return renderNode(instance.render(), depth + 1);
      } catch (error) {
        problems.push(`${type.name || 'class'} 渲染失败：${error.message}`);
        return null;
      }
    }
    const prevName = currentName;
    const prevIndex = hookIndex;
    currentName = type.name || 'anonymous';
    hookIndex = 0;
    try {
      const rendered = type(props);
      return renderNode(rendered, depth + 1);
    } catch (error) {
      problems.push(`${currentName} 渲染失败：${error.message}`);
      return null;
    } finally {
      currentName = prevName;
      hookIndex = prevIndex;
    }
  }
  return null;

  function renderChildrenOf(node) {
    const kids = node.props && node.props.children !== undefined ? node.props.children : node.children || [];
    const list = Array.isArray(kids) ? kids : [kids];
    return list.map((child) => renderNode(child, depth + 1));
  }
}

// 执行 client.js，拿到 factory
new Function('window', source)(globalThis.window);
if (!captured) throw new Error('client.js 没有调用 __ModuleLoader__.load');
const api = captured.factory((name) => {
  if (name === 'react') return React;
  throw new Error(`unexpected require(${name})`);
});

// 按 slot 名分组登记：main 用 key、其它列表用 id，而 main 的 key 与
// sidebar.panellist 的 id 必须同名 —— 混在一个 Map 里会把这两者盖掉。
const registered = new Map();
const ctx = {
  slots: {
    inject: (_slot, fn) => fn(),
    register: (config, component) => {
      const slot = config.name;
      if (!registered.has(slot)) registered.set(slot, new Map());
      registered.get(slot).set(config.key || config.id, component);
      return () => {};
    },
  },
  layout: { selectPanel: () => {} },
};
api.apply(ctx);

const pick = (slot, id) => (registered.get(slot) || new Map()).get(id);
const SettingsRow = pick('settings.general.group.data.item', 'cleanup-panel');
const MenuRow = pick('sidebar.workspaces.session.menu.item', 'cleanup-delete-session');
const RailIcon = pick('sidebar.panellist', 'dsh-trash');
const PanelPage = pick('main', 'dsh-trash');

if (!SettingsRow) problems.push('设置项组件没有注册');
if (!MenuRow) problems.push('菜单项组件没有注册');
if (!RailIcon) problems.push('左栏图标没有注册（sidebar.panellist）');
if (!PanelPage) problems.push('中央面板没有注册（main）');

// 左栏 id 与 main key 必须同名，否则点图标中央列不变 —— 这是静默失效，最容易漏。
const panellistIds = [...(registered.get('sidebar.panellist') || new Map()).keys()];
const mainKeys = [...(registered.get('main') || new Map()).keys()];
if (panellistIds.length && mainKeys.length) {
  const shared = panellistIds.filter((id) => mainKeys.includes(id));
  if (shared.length === 0) problems.push(`左栏 id（${panellistIds.join(',')}）与 main key（${mainKeys.join(',')}）没有交集`);
}

const sampleSession = {
  id: 'aaaa1111',
  title: '示例会话',
  workspaceKey: '--C-tmp--',
  dirName: 'session-aaaa1111',
  sizeBytes: 2048,
  fileCount: 3,
  lastActive: Date.now() - 3600_000,
  parentSessionId: null,
};
const sampleState = {
  ok: true,
  health: { ok: true, issues: [], checked: 1 },
  sessions: [sampleSession],
  trash: [{ entry: '20261218-010203', sessions: 1, sizeBytes: 2048, fileCount: 3, createdAt: Date.now() - 60_000 }],
  deferred: [{ id: 'bbbb2222', title: '排队会话', reason: '仍在运行', enqueuedAt: new Date().toISOString(), attempts: 1, stuck: false }],
  deferredRun: { tried: 1, succeeded: 0, succeededIds: [], remained: 1, failed: [{ id: 'bbbb2222', error: '仍在运行' }] },
  audit: [
    { at: new Date().toISOString(), action: 'delete', sessionId: 'aaaa1111', title: '示例会话', result: 'ok', backup: 'C:\\x', backupSha: 'abcdef0123456789' },
    { at: new Date().toISOString(), action: 'restore', sessionId: '20261218-010203', result: 'failed', error: '目标已存在' },
  ],
  lock: { held: false },
  retention: { days: 30, autoPurge: true, purged: { removed: 0, freedBytes: 0 } },
  settings: { retentionDays: 30, autoPurge: true, backupBeforeDelete: true },
  usage: { aaaa1111: { inputTokens: 1200, outputTokens: 800 } },
  summary: {
    sessionCount: 1,
    sessionBytes: 2048,
    sessionBytesScope: 'page',
    trashCount: 1,
    trashBytes: 2048,
    trashSessions: 1,
  },
  page: { offset: 0, limit: 100, total: 1 },
};

/** Panel 的 hook 顺序：tab, state, picked, busy, error, notice, query, sortBy, page, usage, targets, menuOpen。 */
function panelHooks(tab, state) {
  return [tab, state, {}, false, '', '', '', 'recent', 0, null, [], false];
}

// 五个页签各跑一次（走 PanelPage，覆盖 page 模式：无遮罩、无关闭按钮）
for (const tab of ['sessions', 'trash', 'deferred', 'audit', 'overview']) {
  overrides.set('Panel', panelHooks(tab, sampleState));
  cooldown();
  renderNode({ type: PanelPage, props: {}, children: [] });
}

// 加载中（state = null）
overrides.set('Panel', panelHooks('sessions', null));
renderNode({ type: PanelPage, props: {}, children: [] });

// 防空转：boundary 若把整棵树吞掉，上面所有页签的「通过」都是假的。
overrides.set('Panel', panelHooks('sessions', sampleState));
cooldown();
const parked = renderNode({ type: PanelPage, props: {}, children: [] });
if (!parked || JSON.stringify(parked) === '[]') problems.push('中央面板渲染出空树（PagePanel 没真正渲染 Panel）');

// 中央页面板（page 模式）：走同一张卡片，但不套遮罩、不显示关闭按钮
overrides.set('Panel', panelHooks('sessions', sampleState));
cooldown();
renderNode({ type: PanelPage, props: {}, children: [] });

// 设置块：有数据 / 加载中
overrides.set('SettingsRow', [{ retentionDays: 30, autoPurge: true, backupBeforeDelete: true }, false, '']);
cooldown();
renderNode({ type: SettingsRow, props: { openPanel: () => {} }, children: [] });
overrides.set('SettingsRow', [null, false, '']);
renderNode({ type: SettingsRow, props: { openPanel: () => {} }, children: [] });
overrides.set('SettingsRow', [null, false, 'network down']);
renderNode({ type: SettingsRow, props: { openPanel: () => {} }, children: [] });

// 左栏图标：选中 / 未选中都必须用 owner 给的 size
cooldown();
renderNode({ type: RailIcon, props: { size: 22, active: true }, children: [] });
renderNode({ type: RailIcon, props: { size: 22, active: false }, children: [] });
renderNode({ type: RailIcon, props: {}, children: [] });

// 菜单项（含确认框的加载态）
overrides.set('MenuRow', [false, true]);
cooldown();
renderNode({ type: MenuRow, props: { value: { sessionId: 'aaaa1111', displayTitle: '示例会话' } }, children: [] });

// 菜单项没有 sessionId 时应返回 null 而不是崩
renderNode({ type: MenuRow, props: { value: {} }, children: [] });

function cooldown() {
  hookIndex = 0;
  currentName = '';
}

if (problems.length) {
  console.error('发现 ' + problems.length + ' 个渲染问题：');
  for (const line of problems) console.error('  - ' + line);
  process.exit(1);
}
console.log('渲染演练通过：左栏图标 + 中央页 + 设置块 + 5 页签 + 菜单项，均无异常');
