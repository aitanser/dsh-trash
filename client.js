/**
 * dsh-trash — Client half.
 *
 * Two surfaces:
 *  1. A row in the Session context menu (`sidebar.workspaces.session.menu.item`)
 *     that opens a confirmation dialog showing size / last activity / file count.
 *  2. A row in Settings → General → Data management that opens the management
 *     panel: session list with batch selection, and the trash with restore/purge.
 *
 * The host supplies the data through `/cleanup/*`; this half never touches the
 * filesystem.
 */
window.__ModuleLoader__.load({
  id: '@aitanser/dsh-trash',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const TEXT = {
      // 头部
      panelTitle: '会话清理',
      panelSubtitle: '删除会话、还原备份、清理延后队列。删除会先备份到回收站。',

      // 页签
      sessionsTab: '会话',
      trashTab: '回收站',
      deferredTab: '待删',
      auditTab: '记录',
      overviewTab: '总览',

      // 通用动作
      refresh: '刷新',
      openFolder: '打开目录',
      close: '关闭',
      cancel: '取消',
      confirm: '删除',
      loading: '读取中…',
      failed: '失败',

      // 会话页
      searchHint: '搜索标题或 ID',
      sortRecent: '按最近活动',
      sortSize: '按体积',
      sortTitle: '按标题',
      noMatch: '没有匹配的会话',
      empty: '没有会话',
      size: '体积',
      lastActive: '最后活动',
      files: '文件',
      selected: '已选',
      pickEmpty: '选中空会话',
      deleteSelected: '删除所选',
      exportSelected: '导出所选',
      noExport: '所选会话都没有可导出的日志',
      bulkConfirm: '将删除 {} 个会话且无法撤销（回收站里可还原）。确定继续？',
      healthWarn: '磁盘布局与预期不符，删除已被禁用：',
      menu: '删除会话',

      // 回收站页
      emptyTrash: '回收站是空的',
      restore: '还原',
      purge: '彻底删除',
      purgeAll: '清空回收站',
      purgeConfirm: '彻底删除后无法恢复，确定？',
      retentionOn: '回收站保留 {} 天，超期备份会在启动或打开本页时自动清理。',
      retentionOff: '回收站设为永久保留。',
      retentionSwept: '本次已清理 {} 份过期备份。',

      // 待删页
      deferredEmpty: '没有待删的会话。删除正在运行的会话时，它会排到这里，等空闲后自动重试。',
      deferredHint: '队列在打开本页时自动重试一轮；重试 5 次仍失败的会标记为「已重试多次」。',
      deferredRetry: '立即重试',
      deferredDrop: '放弃',
      deferredDropAll: '清空队列',
      deferredStuck: '已重试多次',
      deferredDone: '本次尝试 {} 项，成功 {} 项，仍排队 {} 项',

      // 记录页
      auditEmpty: '还没有操作记录。每次删除、还原、彻底删除都会写一条。',
      auditWhen: '时间',
      auditAction: '动作',
      auditTarget: '对象',
      auditResult: '结果',
      auditBackup: '备份',
      auditOk: '成功',
  auditDeferred: '已排队',
  auditForced: '强制删除',
  deferredWake: '唤醒并重试',
  deferredWakeHint: '请宿主停掉这个会话，然后立刻重试删除。安全：宿主不答应就什么也不会发生。',
  deferredForce: '强制删除',
  deferredForceHint: '跳过宿主的写锁直接删目录。只在该会话确实不再使用时使用。',
  deferredForceConfirm: '强制删除会绕过宿主的写锁：如果那个会话其实还在用，它的写入会失败。确认这个会话已经不用了吗？',
  activeHint: '这个会话最近还在活动，删除可能被宿主拒绝并排入延后队列——它空闲后才会真正删除。',

      // 总览页
      overviewWorkspaces: '工作区',
      overviewSessions: '会话数',
      overviewBytes: '占用',
      overviewLastActive: '最后活动',
      overviewHealth: '磁盘布局',
      overviewLock: '操作锁',
      overviewLockFree: '空闲',
      overviewLockHeld: '被占用',
      overviewHealthy: '正常',
      overviewBroken: '异常',
      overviewBackend: '删除方式',
      overviewBackendOfficial: '官方 API',
      overviewBackendLegacy: '内置实现',
      overviewBackendBlocked: '已停用',
      backendOfficialHint: '连带子代理、侧边对话与定时任务一起删，并清理宿主登记',
      backendLegacyHint: '内置实现已补齐：连带子代理、清宿主成员表与归档集；只有定时任务清不掉',
      backendLegacyHintPlain: '该宿主没有可补强的接口，只能删会话目录，宿主登记会留着',
      backendBlockedHint: '配置为「只走官方接口」，但当前宿主没有该接口；改回自动或内置即可恢复删除',
      overviewTrash: '回收站',
      overviewUsage: '统计当前页 token',
      overviewUsageDone: '重新统计 token（已统计 {} 个）',
      overviewUsageHint: '按需统计：读会话日志较慢，不自动做。',
      overviewClear: '清空工作区',
      overviewClearTitle: '先预览，再确认删除整个工作区的会话',
      overviewUsageMissing: '—',

      // 对话框
      confirmTitle: '删除会话',
      backup: '删除前备份到回收站',
      export: '同时导出一份 Markdown',
      statUnavailable: '（统计不可用，仍可删除）',
      drillHint:
        '还没演练过还原。建议先删一个测试会话，再去「会话清理 → 回收站」点还原，确认能找回来——第一次真删之前先验证一遍。',
      keepBackupHint: '不备份就是彻底删除，无法还原。',

      // 提示
      deletedToast: '已删除 1 个会话，可在回收站还原。',
      deletedManyToast: '已删除 {} 个会话，可在回收站还原。',
      deletedNoBackupToast: '已删除 1 个会话（未备份，无法还原）。',
  deferredToast: '该会话正在使用中，已排入延后队列，空闲后会自动删除。',
      restoredToast: '已还原 {} 个会话。',
  restoredFullToast: '已完整恢复 {} 个会话：文件、工作区位置、归档/置顶与定时任务都放回去了。',
  restoredPartialToast: '已还原 {} 个会话，但 {n} 项没恢复：',
  restoredLegacyToast: '已还原 {} 个会话（旧备份，只把文件放回来了；位置、归档、置顶与定时任务需要手动处理）。',
      restoreNoneToast: '没有可还原的会话：目标已存在或备份为空。',
      purgedToast: '已彻底删除 {} 份备份。',
      clearedToast: '已清空工作区：删除 {} 个会话。',
      addedToQueueToast: '该会话仍在运行，已排入延后队列。',
      exportEmpty: '没有可导出的内容。',

      // 设置页（只有开关：面板本体在左栏）
      settings: '会话清理',
      settingsHint: '管理面板在左侧栏，这里只放开关键设置。',
      settingsBackup: '删除前备份到回收站',
      settingsBackupHint: '关掉后删除即彻底删除，回收站里没有还原的依据。',
      settingsBackend: '删除方式',
      settingsBackendHint: '自动优先用宿主的删除接口；内置是插件自带的实现，老宿主上只能用它。',
      settingsBackendAuto: '自动',
      settingsBackendOfficial: '官方接口',
      settingsBackendLegacy: '内置实现',
      settingsRetention: '回收站保留',
      settingsRetentionHint: '超期的备份会在启动或打开面板时自动清理。',
      settingsForever: '永久',
      settingsSaved: '已保存',
      settingsPanel: '打开管理面板',
    };
    /* ---------- design tokens ---------- */
    //
    // 只用主题里真实存在的 token（Theme.listTokens 的清单）。之前这里写的
    // `--dsw-alias-bg-secondary` / `--dsw-alias-text-danger` / `--dsw-alias-border-secondary`
    // 都不在清单里，全部走了 fallback —— 于是深色主题下面板底色和文字色对不上，
    // 这是「界面难看」的直接原因之一。
    //
    // 字号一律用 em：主题 token 里没有字号，写死 px 就会和官方组件错位。

    const T = {
      bg: 'var(--dsw-alias-bg-base)',
      layer1: 'var(--dsw-alias-bg-layer-1)',
      layer2: 'var(--dsw-alias-bg-layer-2)',
      overlay: 'var(--dsw-alias-bg-overlay)',
      border: 'var(--dsw-alias-border-l1)',
      borderStrong: 'var(--dsw-alias-border-l2)',
      brand: 'var(--dsw-alias-brand-primary)',
      text: 'var(--dsw-alias-label-primary)',
      dim: 'var(--dsw-alias-label-secondary)',
      danger: 'var(--dsw-alias-state-error-primary)',
      success: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      idle: 'var(--dsw-alias-state-idle-primary)',
    };

    const RADIUS = { sm: 6, md: 8, lg: 12 };
    const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

    /** hover 状态：内联样式写不了 :hover，只能拿 React 状态模拟。 */
    function useHover() {
      const [hovered, setHovered] = React.useState(false);
      return [hovered, { onMouseEnter: () => setHovered(true), onMouseLeave: () => setHovered(false) }];
    }

    /**
     * 按钮。kind：
     *   default  —— 描边按钮，次要操作
     *   primary  —— 品牌色实心，主操作
     *   danger   —— 错误色描边，破坏性操作
     *   ghost    —— 无边框，工具条里的轻操作
     */
    function Btn(props) {
      const { kind = 'default', size = 'md', disabled = false, title, onClick, children, style } = props;
      const [hovered, hover] = useHover();
      const [active, setActive] = React.useState(false);
      const compact = size === 'sm';
      const base = {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: compact ? '4px 10px' : '6px 14px',
        borderRadius: RADIUS.md,
        border: '1px solid transparent',
        background: 'transparent',
        color: T.text,
        font: 'inherit',
        fontSize: compact ? '0.9em' : '1em',
        lineHeight: 1.5,
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.45 : 1,
        whiteSpace: 'nowrap',
        transition: 'background-color .12s ease, border-color .12s ease, opacity .12s ease',
        userSelect: 'none',
      };

      let look;
      if (kind === 'primary') {
        look = {
          background: T.brand,
          borderColor: T.brand,
          color: '#fff',
          ...(hovered && !disabled ? { opacity: 0.9 } : {}),
          ...(active && !disabled ? { opacity: 0.82 } : {}),
        };
      } else if (kind === 'danger') {
        look = {
          color: T.danger,
          borderColor: hovered && !disabled ? T.danger : T.border,
          background: hovered && !disabled ? 'color-mix(in srgb, currentColor 8%, transparent)' : 'transparent',
        };
      } else if (kind === 'ghost') {
        look = {
          color: hovered && !disabled ? T.text : T.dim,
          background: hovered && !disabled ? T.layer2 : 'transparent',
        };
      } else {
        look = {
          borderColor: T.border,
          background: hovered && !disabled ? T.layer2 : T.layer1,
        };
      }

      return h(
        'button',
        {
          type: 'button',
          title,
          disabled,
          onClick,
          onMouseDown: () => setActive(true),
          onMouseUp: () => setActive(false),
          onMouseLeave: () => {
            setActive(false);
            hover.onMouseLeave();
          },
          onMouseEnter: hover.onMouseEnter,
          style: { ...base, ...look, ...(style || {}) },
        },
        children,
      );
    }

    /** 页签：胶囊分段控件，选中项用面板底色「浮起」。 */
    function Tabs(props) {
      const { items, value, onChange } = props;
      return h(
        'div',
        {
          className: 'dsht-tabs',
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: 2,
            padding: 3,
            borderRadius: RADIUS.md + 2,
            background: T.layer2,
            flexWrap: 'wrap',
          },
        },
        items.map((item) =>
          h(
            'button',
            {
              key: item.id,
              type: 'button',
              onClick: () => onChange(item.id),
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '5px 12px',
                border: '1px solid transparent',
                borderRadius: RADIUS.md,
                background: value === item.id ? T.layer1 : 'transparent',
                color: value === item.id ? T.text : T.dim,
                font: 'inherit',
                fontSize: '0.92em',
                cursor: 'pointer',
                boxShadow: value === item.id ? '0 1px 2px rgba(0,0,0,0.10)' : 'none',
                transition: 'background-color .12s ease, color .12s ease',
              },
            },
            item.label,
            item.badge
              ? h(
                  'span',
                  {
                    style: {
                      minWidth: 16,
                      padding: '0 5px',
                      borderRadius: 9,
                      background: value === item.id ? T.brand : T.border,
                      color: value === item.id ? '#fff' : T.text,
                      fontSize: '0.78em',
                      lineHeight: '16px',
                      textAlign: 'center',
                    },
                  },
                  item.badge,
                )
              : null,
          ),
        ),
      );
    }

    /** 概览里的一个指标块。 */
    function Stat(props) {
      const { label, value, hint, tone } = props;
      return h(
        'div',
        {
          style: {
            flex: '1 1 150px',
            minWidth: 130,
            padding: '10px 12px',
            borderRadius: RADIUS.md,
            border: '1px solid ' + T.border,
            background: T.layer2,
          },
        },
        h('div', { style: { fontSize: '0.82em', color: T.dim, marginBottom: 4 } }, label),
        h(
          'div',
          {
            style: {
              fontSize: '1.15em',
              fontWeight: 600,
              color: tone === 'danger' ? T.danger : tone === 'warn' ? T.warn : T.text,
            },
          },
          value,
        ),
        hint ? h('div', { style: { fontSize: '0.78em', color: T.dim, marginTop: 3 } }, hint) : null,
      );
    }

    /** 空状态：灰色说明 + 可选的一个动作按钮。 */
    function Empty(props) {
      const { title, hint, action } = props;
      return h(
        'div',
        {
          style: {
            padding: '40px 20px',
            textAlign: 'center',
            color: T.dim,
            fontSize: '0.95em',
            lineHeight: 1.7,
          },
        },
        h('div', { style: { fontWeight: 600, color: T.text, marginBottom: 4 } }, title),
        hint ? h('div', {}, hint) : null,
        action ? h('div', { style: { marginTop: 12 } }, action) : null,
      );
    }

    /**
     * 开关。设置页只留这几个开关，所以它得看起来像官方控件：
     * 轨道用边框色打底、开启时品牌色，滑块纯白带一点阴影。
     */
    function Toggle(props) {
      const { checked, disabled, onChange, label } = props;
      return h(
        'button',
        {
          type: 'button',
          role: 'switch',
          'aria-checked': checked ? 'true' : 'false',
          'aria-label': label,
          disabled,
          onClick: () => {
            if (!disabled && onChange) onChange(!checked);
          },
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            flex: 'none',
            width: 36,
            height: 20,
            padding: 2,
            border: '1px solid ' + (checked ? T.brand : T.border),
            borderRadius: 10,
            background: checked ? T.brand : T.layer2,
            cursor: disabled ? 'default' : 'pointer',
            opacity: disabled ? 0.5 : 1,
            transition: 'background-color .14s ease, border-color .14s ease',
          },
        },
        h('span', {
          style: {
            width: 14,
            height: 14,
            borderRadius: 7,
            background: '#fff',
            transform: checked ? 'translateX(16px)' : 'translateX(0)',
            transition: 'transform .14s ease',
            boxShadow: '0 1px 2px rgba(0,0,0,0.25)',
          },
        }),
      );
    }

    /** 全局轻提示。
     *
     * 不用面板内的状态：删除是从右键菜单里的对话框发起的，对话框一关就没了，
     * 提示必须挂在 body 上才看得到。也不依赖 React 渲染根——纯 DOM 更省事，
     * 而且不受面板卸载影响。
     */
    function toast(text, tone) {
      if (!text) return;
      try {
        const node = document.createElement('div');
        node.setAttribute('role', 'status');
        node.textContent = text;
        const color = tone === 'danger' ? T.danger : tone === 'success' ? T.success : T.text;
        Object.assign(node.style, {
          position: 'fixed',
          right: '20px',
          bottom: '20px',
          zIndex: '2147483001',
          maxWidth: 'min(420px, calc(100vw - 40px))',
          padding: '10px 14px',
          borderRadius: RADIUS.md + 'px',
          border: '1px solid ' + T.border,
          background: T.overlay,
          color,
          fontSize: '0.92em',
          lineHeight: '1.55',
          boxShadow: '0 10px 30px rgba(0,0,0,0.18)',
          opacity: '0',
          transform: 'translateY(8px)',
          transition: 'opacity .18s ease, transform .18s ease',
        });
        document.body.appendChild(node);
        requestAnimationFrame(() => {
          node.style.opacity = '1';
          node.style.transform = 'translateY(0)';
        });
        setTimeout(() => {
          node.style.opacity = '0';
          node.style.transform = 'translateY(8px)';
        }, 2400);
        setTimeout(() => node.remove(), 2800);
      } catch {
        /* 拿不到 DOM 就算了，提示不该影响操作结果 */
      }
    }

    /* ---------- icons ---------- */

    function TrashIcon(props) {
      const size = (props && props.size) || 16;
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          style: { flex: 'none', display: 'block' },
          'aria-hidden': 'true',
        },
        h('path', { d: 'M4 7h16' }),
        h('path', { d: 'M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7' }),
        h('path', { d: 'M6.5 7l1 12.5A1.5 1.5 0 0 0 9 21h6a1.5 1.5 0 0 0 1.5-1.5L17.5 7' }),
        h('path', { d: 'M10.5 11v6M13.5 11v6' }),
      );
    }

    function CloseIcon() {
      return h(
        'svg',
        {
          width: 16,
          height: 16,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          style: { display: 'block' },
          'aria-hidden': 'true',
        },
        h('path', { d: 'M6 6l12 12M18 6L6 18' }),
      );
    }

    /* ---------- 移动端适配 ---------- */
    //
    // 手机上面板原先是一张多列表格：列被压窄、字挤在一起、还要横向滚动。
    // 窄屏（<=680px）下改成卡片：每行一块，单元格竖向堆叠，首列当标题。
    // 桌面端不命中媒体查询，完全不受影响。
    //
    // 为什么是 <style> 而不是内联样式：媒体查询写不进 style 对象；
    // 规则一律带 !important，因为组件本身用的都是内联样式，优先级更高。
    const MOBILE_CSS = `
@media (max-width: 680px) {
  .dsht-table {
    border-collapse: separate !important;
    border-spacing: 0 !important;
    width: 100% !important;
  }
  .dsht-table thead { display: none !important; }
  .dsht-table tbody { display: block !important; }
  .dsht-table tbody tr {
    display: block !important;
    margin: 0 0 8px !important;
    padding: 10px 12px !important;
    border: 1px solid var(--dsw-alias-border-l1) !important;
    border-radius: 10px !important;
    background: var(--dsw-alias-bg-layer-1) !important;
  }
  .dsht-table tbody td {
    display: flex !important;
    align-items: center !important;
    justify-content: space-between !important;
    gap: 12px !important;
    width: auto !important;
    max-width: none !important;
    padding: 4px 0 !important;
    border: 0 !important;
    text-align: left !important;
    font-size: 0.94em !important;
    line-height: 1.55 !important;
  }
  .dsht-table tbody td:first-child {
    font-weight: 600 !important;
    font-size: 1em !important;
    padding-bottom: 6px !important;
    margin-bottom: 2px !important;
    border-bottom: 1px dashed var(--dsw-alias-border-l1) !important;
  }
  .dsht-table tbody td:first-child > * {
    overflow: hidden !important;
    text-overflow: ellipsis !important;
  }
  .dsht-table tbody td:last-child {
    justify-content: flex-end !important;
    padding-top: 8px !important;
    gap: 8px !important;
  }
  .dsht-stats {
    display: grid !important;
    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
    gap: 8px !important;
    padding: 10px 14px 0 !important;
  }
  .dsht-stats > div {
    min-width: 0 !important;
    padding: 8px 10px !important;
  }
  .dsht-stats > div > div:first-child {
    font-size: 0.76em !important;
    margin-bottom: 2px !important;
  }
  .dsht-stats > div > div:nth-child(2) {
    font-size: 1.05em !important;
  }
  .dsht-stats > div > div:nth-child(n + 3) {
    font-size: 0.72em !important;
    margin-top: 2px !important;
  }
  .dsht-tabs {
    display: flex !important;
    flex-wrap: nowrap !important;
    overflow-x: auto !important;
    max-width: 100% !important;
    scrollbar-width: none;
  }
  .dsht-tabs::-webkit-scrollbar { display: none; }
  .dsht-tabs > button { flex: none !important; padding: 7px 14px !important; }
}
`;
    function retentionText(retention) {
      if (!retention) return '';
      if (!retention.days) return TEXT.retentionOff;
      const base = TEXT.retentionOn.replace('{}', String(retention.days));
      const swept = retention.purged && retention.purged.removed;
      return swept ? `${base}　${TEXT.retentionSwept.replace('{}', String(swept))}` : base;
    }

    const hintStyle = {
      padding: '6px 2px 0',
      fontSize: '0.9em',
      lineHeight: '1.6',
      opacity: 0.72,
    };

    // --- helpers ---------------------------------------------------------

    function bytes(n) {
      const v = Number(n) || 0;
      if (v >= 1024 ** 3) return `${(v / 1024 ** 3).toFixed(1)} GB`;
      if (v >= 1024 ** 2) return `${(v / 1024 ** 2).toFixed(1)} MB`;
      if (v >= 1024) return `${(v / 1024).toFixed(0)} KB`;
      return `${v} B`;
    }

    function when(ms) {
      if (!ms) return '—';
      const d = new Date(ms);
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    async function post(url, body) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body || {}),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.ok === false) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }
      return payload;
    }

    /**
     * 拉面板数据。
     *
     * 分页参数只影响会话列表：服务端只对当前页读取血缘，
     * 405 个会话从 875 ms 降到约 120 ms。
     */
    async function getState(options) {
      const opts = options || {};
      const qs = new URLSearchParams();
      if (opts.offset) qs.set('offset', String(opts.offset));
      if (opts.limit) qs.set('limit', String(opts.limit));
      const suffix = qs.toString() ? '?' + qs.toString() : '';
      const response = await fetch('/cleanup/state' + suffix, { credentials: 'same-origin' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.ok === false) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }
      return payload;
    }

    /** 只取一个会话的统计，避免确认框为它扫全库。drillDone 用于提示「先演练」。 */
    async function getSessionInfo(id) {
      const payload = await post('/cleanup/session/info', { id });
      return { session: payload.session || null, drillDone: Boolean(payload.drillDone) };
    }

    /** 读设置（保留天数 / 删除前备份）。默认值来自插件 config，界面改过的存 state.json。 */
    async function getSettings() {
      const response = await fetch('/cleanup/settings', { credentials: 'same-origin' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.ok === false) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }
      return payload.settings || {};
    }

    /**
     * 当前宿主走哪条删除路径（官方 API / 内置删除）。
     *
     * 右键菜单靠它决定要不要出场：0.4.1-alpha.2 起官方菜单自带「删除」，
     * 再挂一行就是双入口。取不到时按「没有官方入口」处理——
     * 宁可多一行能用的，也不要在一台旧宿主上把入口藏没了。
     */
    async function getBackend() {
      const response = await fetch('/cleanup/backend', { credentials: 'same-origin' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.ok === false) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }
      return payload.backend || null;
    }

    /** 保存部分设置；返回服务端生效后的完整设置。 */
    async function saveSettings(patch) {
      return post('/cleanup/settings', patch || {});
    }

    /** 可打开的三个目录（会话 / 回收站 / 数据目录），宿主已做白名单校验。 */
    async function getOpenTargets() {
      const response = await fetch('/cleanup/open', { credentials: 'same-origin' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.ok === false) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }
      return payload.targets || [];
    }

    async function openFolder(path) {
      const response = await fetch('/cleanup/open?path=' + encodeURIComponent(path), {
        credentials: 'same-origin',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.ok === false) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }
      return payload;
    }

    function readTarget(props) {
      const outer = props || {};
      const inner = outer.value && typeof outer.value === 'object' ? outer.value : outer;
      return {
        sessionId: typeof inner.sessionId === 'string' ? inner.sessionId : '',
        displayTitle: typeof inner.displayTitle === 'string' ? inner.displayTitle : '',
      };
    }

    /* ---------- shared chrome ---------- */

    /**
     * 弹窗与内嵌面板共用一张卡片。
     * 内嵌时不套遮罩——设置页里点「打开」当场展开，不该盖住整页。
     */
    const overlay = {
      position: 'fixed',
      inset: 0,
      zIndex: 2147483000,
      background: 'rgba(0,0,0,0.42)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px',
      backdropFilter: 'blur(2px)',
    };

    function cardStyle(width) {
      return {
        background: T.layer1,
        color: T.text,
        border: '1px solid ' + T.border,
        borderRadius: RADIUS.lg,
        boxShadow: '0 24px 70px rgba(0,0,0,0.26)',
        width: width || '100%',
        maxHeight: 'min(86vh, 820px)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        fontSize: '0.95em',
      };
    }

    const sheet = cardStyle('min(940px, 100%)');

    const head = {
      padding: '16px 20px',
      borderBottom: '1px solid ' + T.border,
      display: 'flex',
      alignItems: 'center',
      gap: 12,
    };

    const bodyStyle = { padding: '16px 20px', overflow: 'auto', flex: '1 1 auto' };

    const foot = {
      padding: '12px 20px',
      borderTop: '1px solid ' + T.border,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 8,
      flexWrap: 'wrap',
    };

    /** 表格统一外观：无外框、表头小字次要色、行分隔只有一条浅线。 */
    const grid = { width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' };

    const headCell = {
      textAlign: 'left',
      padding: '8px 10px',
      fontSize: '0.85em',
      fontWeight: 500,
      color: T.dim,
      borderBottom: '1px solid ' + T.border,
      whiteSpace: 'nowrap',
    };

    function cell(text, opts) {
      // 允许两种写法：直接给样式对象，或 `{ style: {...} }`（早期调用这样写的）。
      const extra = opts && opts.style ? opts.style : opts;
      return h(
        'td',
        {
          style: {
            padding: '8px 10px',
            borderBottom: '1px solid ' + T.border,
            verticalAlign: 'middle',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            ...(extra || {}),
          },
        },
        text,
      );
    }

    /** 提示条：错误 / 警告 / 说明共用。 */
    function banner(tone, content) {
      const isDanger = tone === 'danger';
      const isWarn = tone === 'warn';
      const color = isDanger ? T.danger : isWarn ? T.warn : T.dim;
      const bg = isDanger
        ? 'color-mix(in srgb, ' + T.danger + ' 10%, transparent)'
        : isWarn
          ? 'color-mix(in srgb, ' + T.warn + ' 12%, transparent)'
          : T.layer2;
      return h(
        'div',
        {
          style: {
            display: 'flex',
            gap: 8,
            alignItems: 'flex-start',
            padding: '10px 12px',
            marginBottom: 12,
            borderRadius: RADIUS.md,
            border: '1px solid ' + (isDanger ? color : T.border),
            background: bg,
            color,
            fontSize: '0.9em',
            lineHeight: 1.6,
          },
        },
        content,
      );
    }
    /**
     * 单个会话的删除确认框（从会话右键菜单进入）。
     *
     * 两处关键行为：
     * 1. 成功删除后**不刷新整页**。以前这里写的是 `window.location.reload()`，
     *    用户看到的就是「删完页面白一下、回到启动状态」——那既丢掉了正在编辑的
     *    输入，也让侧栏迟迟不更新显得像没生效。现在改为由宿主推送
     *    `api-session/removed`，界面自己把行去掉。
     * 2. 成功与否都给一条明确提示：删除不会静默结束。
     */
    function ConfirmDialog(props) {
      const { sessionId, title, onClose, onDeleted } = props;
      const [stat, setStat] = React.useState(null);
      const [statState, setStatState] = React.useState('loading');
      const [drillDone, setDrillDone] = React.useState(true);
      const [backup, setBackup] = React.useState(true);
      const [exportMd, setExportMd] = React.useState(false);
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState('');

      React.useEffect(() => {
        let alive = true;
        getSessionInfo(sessionId)
          .then((info) => {
            if (!alive) return;
            setStat(info.session);
            setDrillDone(info.drillDone);
            setStatState('ready');
          })
          .catch((cause) => {
            // 失败也必须结束「读取中」，否则界面会永远卡住且看不出原因。
            if (!alive) return;
            setStatState('failed');
            setError(cause.message);
          });
        return () => {
          alive = false;
        };
      }, [sessionId]);

      const submit = async () => {
        setBusy(true);
        setError('');
        try {
          const result = await post('/cleanup/session/delete', {
            id: sessionId,
            backup,
            export: exportMd,
          });
          // 202 + deferred：会话在忙，进了延后队列。这不是失败，也不是删完了，
          // 用中性提示说清「进队列了」，别弹「已删除」也别弹红框。
          if (result && result.deferred) {
            toast(result.message || TEXT.deferredToast, 'info');
            if (typeof onDeleted === 'function') onDeleted(result);
            onClose();
            return;
          }
          toast(backup ? TEXT.deletedToast : TEXT.deletedNoBackupToast, 'success');
          if (typeof onDeleted === 'function') onDeleted(result);
          onClose();
        } catch (cause) {
          setBusy(false);
          const message = cause.message || String(cause);
          setError(message);
          toast(message, 'danger');
        }
      };

      // 最近 5 分钟还在写入 = 宿主很可能仍持有写锁，删除会被拒并排队；先说清楚，别让人反复点。
      const recentActive = Boolean(stat && typeof stat.lastActive === 'number'
        && Date.now() - stat.lastActive < 5 * 60 * 1000);
      const rows = statsRows(stat);

      return h(
        'div',
        { style: overlay, onClick: (e) => e.target === e.currentTarget && !busy && onClose() },
        h(
          'div',
          { style: { ...sheet, width: 'min(520px, 100%)' } },
          h(
            'div',
            { style: { ...head, borderBottom: '1px solid ' + T.border } },
            h('span', { style: { color: T.danger, display: 'flex' } }, h(TrashIcon, { size: 18 })),
            h('div', { style: { flex: '1 1 auto', minWidth: 0 } },
              h('div', { style: { fontWeight: 600 } }, TEXT.confirmTitle),
              h(
                'div',
                {
                  title: (stat && stat.title) || title || sessionId,
                  style: {
                    fontSize: '0.85em',
                    color: T.dim,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  },
                },
                (stat && stat.title) || title || sessionId,
              ),
            ),
            h(Btn, { kind: 'ghost', size: 'sm', onClick: onClose, disabled: busy, title: TEXT.cancel }, h(CloseIcon, {})),
          ),
          h(
            'div',
            { style: bodyStyle },
            stat
              ? h(
                  'div',
                  {
                    style: {
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: 8,
                      marginBottom: 14,
                    },
                  },
                  rows.map((row) =>
                    h(
                      'div',
                      {
                        key: row.label,
                        style: {
                          padding: '8px 10px',
                          borderRadius: RADIUS.md,
                          background: T.layer2,
                          border: '1px solid ' + T.border,
                        },
                      },
                      h('div', { style: { fontSize: '0.8em', color: T.dim } }, row.label),
                      h('div', { style: { fontWeight: 600, marginTop: 2, wordBreak: 'break-all' } }, row.value),
                    ),
                  ),
                )
              : h('div', { style: { color: T.dim, marginBottom: 14 } }, statState === 'loading' ? TEXT.loading : TEXT.statUnavailable),
            h(
              'label',
              { style: { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, cursor: 'pointer' } },
              h('input', { type: 'checkbox', checked: backup, onChange: (e) => setBackup(e.target.checked) }),
              h('span', {}, TEXT.backup),
            ),
            !backup
              ? h('div', { style: { fontSize: '0.85em', color: T.danger, marginBottom: 8 } }, TEXT.keepBackupHint)
              : null,
            h(
              'label',
              { style: { display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' } },
              h('input', { type: 'checkbox', checked: exportMd, onChange: (e) => setExportMd(e.target.checked) }),
              h('span', {}, TEXT.export),
            ),
            recentActive && !busy ? h('div', { style: { marginTop: 14 } }, banner('warn', TEXT.activeHint)) : null,
            !drillDone && !busy ? h('div', { style: { marginTop: 14 } }, banner('warn', TEXT.drillHint)) : null,
            error ? h('div', { style: { marginTop: 14 } }, banner('danger', `${TEXT.failed}：${error}`)) : null,
          ),
          h(
            'div',
            { style: foot },
            h(Btn, { kind: 'ghost', onClick: onClose, disabled: busy }, TEXT.cancel),
            h(Btn, { kind: 'primary', onClick: submit, disabled: busy }, busy ? '…' : TEXT.confirm),
          ),
        ),
      );
    }

    /** 确认框里的三个统计格：体积 / 最后活动 / 文件数。 */
    function statsRows(stat) {
      if (!stat) return [];
      return [
        { label: TEXT.size, value: bytes(stat.sizeBytes) },
        { label: TEXT.lastActive, value: when(stat.lastActive) },
        { label: TEXT.files, value: String(stat.fileCount || 0) },
      ];
    }
    /**
     * 管理面板。
     *
     * 三种承载方式：
     *  - `page`  —— 左栏面板的中央页（铺满、无卡片边框、无关闭按钮）
     *  - `inline` —— 其它容器里就地展开的卡片（不盖遮罩）
     *  - 都不传 —— 弹窗
     */
    /**
 * 移动端（dsh-mobile）会把 <table> 搬进它自己的滚动容器，React 之后卸载这个 table 时
 * 原父节点里已经没有它，于是抛 removeChild is not a child of this node，整个面板被错误
 * 边界接管成一片红字。移动层对"只有一个子节点、且 overflow-x 为 auto/scroll"的宿主容器
 * 是直接复用的，所以这里给每张表套一层这样的容器，它就不会再被搬走。
 */
function tableBox(child) {
  // 顺手挂上 .dsht-table：窄屏下由 MOBILE_CSS 把表格改成卡片列表。
  const marked =
    child && child.props
      ? React.cloneElement(child, {
          className: [child.props.className, 'dsht-table'].filter(Boolean).join(' '),
        })
      : child;
  return h('div', { style: { overflowX: 'auto', width: '100%', minWidth: 0 } }, marked);
}

function Panel(props) {
      // `page` 不能直接用这个 prop 名：函数体里已经有分页状态 `[page, setPage]`，
      // 同一作用域重复声明是 SyntaxError，整个 client.js 都加载不起来。
      const { onClose, inline, page: asPage } = props;
      const [tab, setTab] = React.useState('sessions');
      const [state, setState] = React.useState(null);
      const [picked, setPicked] = React.useState({});
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState('');
      const [notice, setNotice] = React.useState('');
      const [query, setQuery] = React.useState('');
      const [sortBy, setSortBy] = React.useState('recent');
      const [page, setPage] = React.useState(0);
      const [usage, setUsage] = React.useState(null);
      const [targets, setTargets] = React.useState([]);
      const [menuOpen, setMenuOpen] = React.useState(false);

      // 分页：每页 100 条。服务端只对当前页读血缘，几百个会话时才不会卡。
      const PAGE_SIZE = 100;

      const reload = React.useCallback(
        (targetPage) => {
          const p = typeof targetPage === 'number' ? targetPage : page;
          setBusy(true);
          setError('');
          getState({ offset: p * PAGE_SIZE, limit: PAGE_SIZE })
            .then((next) => {
              setState(next);
              setPicked({});
            })
            .catch((cause) => setError(cause.message))
            .finally(() => setBusy(false));
        },
        [page],
      );

      React.useEffect(() => {
        reload();
      }, [reload]);

      React.useEffect(() => {
        getOpenTargets()
          .then((rows) => setTargets(rows))
          .catch(() => setTargets([]));
      }, []);

      const goPage = React.useCallback(
        (next) => {
          setPage(next);
          reload(next);
        },
        [reload],
      );

      /** 跑一个动作：统一处理 busy / 错误 / 局部刷新 / 成功提示。 */
      const run = async (fn, after) => {
        setBusy(true);
        setError('');
        setNotice('');
        try {
          const result = await fn();
          if (after) {
            const text = after(result);
            if (text) {
              setNotice(text);
              toast(text, 'success');
            }
          }
          reload();
        } catch (cause) {
          const message = (cause && cause.message) || String(cause);
          setError(message);
          setBusy(false);
        }
      };

      const loadUsage = React.useCallback((ids) => {
        if (!ids || !ids.length) return;
        setBusy(true);
        post('/cleanup/usage', { ids })
          .then((payload) => setUsage((prev) => ({ ...(prev || {}), ...(payload.usage || {}) })))
          .catch((cause) => setError(cause.message))
          .finally(() => setBusy(false));
      }, []);

      const clearWorkspace = (key) => {
        setBusy(true);
        setError('');
        post('/cleanup/workspace/clear', { key })
          .then((preview) => {
            const total = preview.total || 0;
            if (!total) {
              setBusy(false);
              setNotice(`该工作区没有可删除的会话。`);
              return;
            }
            const ok = window.confirm(
              `即将删除工作区「${key}」下的 ${total} 个会话，释放约 ${bytes(preview.freedBytes || 0)}。\n\n` +
                '删除前每个会话都会备份到回收站，可在「回收站」还原。确定继续？',
            );
            if (!ok) {
              setBusy(false);
              return;
            }
            return post('/cleanup/workspace/clear', { key, force: true }).then((result) => {
              const text = TEXT.clearedToast.replace('{}', String(result.deleted || 0));
              setNotice(text);
              toast(text, 'success');
              if (result.failed && result.failed.length) setError(`有 ${result.failed.length} 个会话删除失败。`);
              reload();
            });
          })
          .catch((cause) => {
            setError(cause.message);
            setBusy(false);
          });
      };

      const selected = Object.keys(picked).filter((k) => picked[k]);
      const trash = (state && state.trash) || [];
      const retention = (state && state.retention) || null;
      const sessions = (state && state.sessions) || [];
      const summary = (state && state.summary) || {};
      const health = (state && state.health) || null;
      const backend = (state && state.backend) || null;
      const deferred = (state && state.deferred) || [];
      const deferredRun = (state && state.deferredRun) || null;
      const auditRows = (state && state.audit) || [];
      const lock = (state && state.lock) || null;
      const pageInfo = (state && state.page) || { offset: 0, limit: PAGE_SIZE, total: 0 };
      const pageCount = Math.max(1, Math.ceil((pageInfo.total || 0) / PAGE_SIZE));

      // 搜索匹配标题与 id；排序只影响展示顺序，不影响已勾选项。
      const needle = query.trim().toLowerCase();
      const visible = React.useMemo(() => {
        const matched = needle
          ? sessions.filter(
              (s) => (s.title || '').toLowerCase().includes(needle) || s.id.toLowerCase().includes(needle),
            )
          : sessions.slice();
        const comparators = {
          recent: (a, b) => b.lastActive - a.lastActive,
          size: (a, b) => b.sizeBytes - a.sizeBytes,
          title: (a, b) => String(a.title || a.id).localeCompare(String(b.title || b.id), 'zh'),
        };
        return matched.sort(comparators[sortBy] || comparators.recent);
      }, [sessions, needle, sortBy]);

      const pickedBytes = sessions.reduce((sum, s) => (picked[s.id] ? sum + s.sizeBytes : sum), 0);

      /**
       * 分支会话的 id 集合。
       * 只用来加视觉标记——`parentSessionId` 是单向引用，父级可能已删除，
       * 所以不画树，只标「这是分支会话」。
       */
      const childIds = React.useMemo(() => {
        const set = new Set();
        for (const row of sessions) if (row.parentSessionId) set.add(row.id);
        return set;
      }, [sessions]);

      const tabs = [
        { id: 'sessions', label: TEXT.sessionsTab },
        { id: 'trash', label: TEXT.trashTab, badge: trash.length || 0 },
        { id: 'deferred', label: TEXT.deferredTab, badge: deferred.length || 0 },
        { id: 'audit', label: TEXT.auditTab },
        { id: 'overview', label: TEXT.overviewTab },
      ];

      const header = h(
        'div',
        { style: { ...head, flexWrap: 'wrap' } },
        h('span', { style: { color: T.dim, display: 'flex' } }, h(TrashIcon, { size: 18 })),
        h(
          'div',
          { style: { flex: '1 1 220px', minWidth: 0 } },
          h('div', { style: { fontWeight: 600, fontSize: '1.02em' } }, TEXT.panelTitle),
          h(
            'div',
            { style: { fontSize: '0.82em', color: T.dim, marginTop: 2 } },
            TEXT.panelSubtitle,
          ),
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto', position: 'relative' } },
          h(
            Btn,
            { kind: 'ghost', size: 'sm', disabled: !targets.length, onClick: () => setMenuOpen((v) => !v), title: TEXT.openFolder },
            TEXT.openFolder,
          ),
          menuOpen && targets.length
            ? h(
                'div',
                {
                  style: {
                    position: 'absolute',
                    top: '100%',
                    right: 0,
                    marginTop: 6,
                    zIndex: 5,
                    minWidth: 200,
                    padding: 4,
                    borderRadius: RADIUS.md,
                    border: '1px solid ' + T.border,
                    background: T.overlay,
                    boxShadow: '0 12px 30px rgba(0,0,0,0.2)',
                  },
                },
                targets.map((t) =>
                  h(
                    'button',
                    {
                      key: t.path,
                      type: 'button',
                      title: t.path,
                      onClick: () => {
                        setMenuOpen(false);
                        openFolder(t.path).catch((cause) => setError(cause.message));
                      },
                      style: {
                        display: 'block',
                        width: '100%',
                        textAlign: 'left',
                        padding: '6px 10px',
                        border: 0,
                        borderRadius: RADIUS.sm,
                        background: 'transparent',
                        color: T.text,
                        font: 'inherit',
                        fontSize: '0.9em',
                        cursor: 'pointer',
                      },
                    },
                    t.label,
                  ),
                ),
              )
            : null,
          h(Btn, { kind: 'ghost', size: 'sm', disabled: busy, onClick: () => reload() }, busy ? TEXT.loading : TEXT.refresh),
          inline || asPage ? null : h(Btn, { kind: 'ghost', size: 'sm', onClick: onClose, title: TEXT.close }, h(CloseIcon, {})),
        ),
      );

      const stats = h(
        'div',
        { className: 'dsht-stats', style: { display: 'flex', gap: 10, flexWrap: 'wrap', padding: '12px 20px 0' } },
        h(Stat, { label: TEXT.overviewSessions, value: String(summary.sessionCount || 0), hint: `${bytes(summary.sessionBytes || 0)}（当前页）` }),
        h(Stat, {
          label: TEXT.trashTab,
          value: `${summary.trashCount || 0} 份`,
          hint: `${summary.trashSessions || 0} 个会话 · ${bytes(summary.trashBytes || 0)}`,
        }),
        h(Stat, {
          label: TEXT.overviewHealth,
          value: health && health.ok ? TEXT.overviewHealthy : TEXT.overviewBroken,
          tone: health && health.ok ? undefined : 'danger',
        }),
        h(Stat, {
          label: TEXT.overviewLock,
          value: lock && lock.held ? TEXT.overviewLockHeld : TEXT.overviewLockFree,
          tone: lock && lock.held ? 'warn' : undefined,
          hint: retention && retention.days ? TEXT.retentionOn.replace('{}', String(retention.days)) : TEXT.retentionOff,
        }),
        h(Stat, {
          // 两条删除路径的行为不一样（连不连带子代理、清不清宿主登记），
          // 所以这一格必须如实显示，不能让用户以为两种模式是一回事。
          label: TEXT.overviewBackend,
          value: backendText(backend).value,
          hint: backendText(backend).hint,
        }),
      );

      const tabBar = h('div', { style: { padding: '12px 20px 0' } }, h(Tabs, { items: tabs, value: tab, onChange: setTab }));

      const notices = [];
      if (error) notices.push(h('div', { key: 'err' }, banner('danger', `${TEXT.failed}：${error}`)));
      if (notice) notices.push(h('div', { key: 'ok' }, banner('info', notice)));
      if (health && health.ok === false) {
        notices.push(
          h('div', { key: 'health' }, banner('danger', [TEXT.healthWarn, h('div', { key: 'l', style: { fontSize: '0.92em' } }, (health.issues || []).join('；'))])),
        );
      }

      let body;
      if (!state) {
        body = h('div', { style: { padding: '40px 0', textAlign: 'center', color: T.dim } }, TEXT.loading);
      } else if (tab === 'sessions') {
        body = renderSessions();
      } else if (tab === 'trash') {
        body = renderTrash();
      } else if (tab === 'deferred') {
        body = renderDeferred();
      } else if (tab === 'audit') {
        body = renderAudit();
      } else {
        body = renderOverview();
      }

      // 中央页不套卡片：边框、圆角、阴影在整列里都是多余的，撑满高度让表格自己滚。
      const containerStyle = asPage
        ? { ...cardStyle('100%'), maxHeight: 'none', height: '100%', borderRadius: 0, border: 'none', boxShadow: 'none', background: T.bg }
        : inline
          ? { ...cardStyle('100%'), maxHeight: 'none', marginTop: 12 }
          : sheet;

      const content = h(
        'div',
        { style: containerStyle },
        header,
        stats,
        tabBar,
        h('div', { style: { ...bodyStyle, paddingTop: 12 } }, notices, body),
        h(
          'div',
          { style: foot },
          h(
            'div',
            { style: { marginRight: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            tab === 'trash' && trash.length
              ? h(
                  Btn,
                  {
                    kind: 'danger',
                    size: 'sm',
                    disabled: busy,
                    onClick: () => {
                      if (window.confirm(TEXT.purgeConfirm)) {
                        run(() => post('/cleanup/trash/purge', { all: true }), (r) =>
                          TEXT.purgedToast.replace('{}', String((r && r.removed) || trash.length)),
                        );
                      }
                    },
                  },
                  TEXT.purgeAll,
                )
              : null,
            tab === 'deferred' && deferred.length
              ? h(Btn, { kind: 'default', size: 'sm', disabled: busy, onClick: () => run(() => post('/cleanup/deferred/run', {})) }, TEXT.deferredRetry)
              : null,
            tab === 'deferred' && deferred.length
              ? h(
                  Btn,
                  {
                    kind: 'danger',
                    size: 'sm',
                    disabled: busy,
                    onClick: () => run(() => post('/cleanup/deferred/drop', { all: true })),
                  },
                  TEXT.deferredDropAll,
                )
              : null,
            tab === 'sessions' && selected.length
              ? h('span', { style: { fontSize: '0.85em', color: T.dim } }, `${TEXT.selected} ${selected.length} · ${bytes(pickedBytes)}`)
              : null,
            tab === 'sessions' && selected.length
              ? h(
                  Btn,
                  {
                    kind: 'default',
                    size: 'sm',
                    disabled: busy,
                    onClick: () =>
                      run(async () => {
                        const parts = [];
                        for (const id of selected) {
                          const row = await post('/cleanup/session/export', { id });
                          if (row && row.markdown) parts.push(row.markdown);
                        }
                        if (!parts.length) throw new Error(TEXT.noExport);
                        const blob = new Blob([parts.join('\n\n---\n\n')], { type: 'text/markdown;charset=utf-8' });
                        const url = URL.createObjectURL(blob);
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = `sessions-${Date.now()}.md`;
                        link.click();
                        URL.revokeObjectURL(url);
                      }),
                  },
                  TEXT.exportSelected,
                )
              : null,
            tab === 'sessions' && selected.length
              ? h(
                  Btn,
                  {
                    kind: 'primary',
                    size: 'sm',
                    disabled: busy,
                    onClick: () => {
                      if (selected.length > 50 && !window.confirm(TEXT.bulkConfirm.replace('{}', String(selected.length)))) return;
                      run(
                        () => post('/cleanup/batch', { ids: selected }),
                        (r) => TEXT.deletedManyToast.replace('{}', String((r && r.deleted) || selected.length)),
                      );
                    },
                  },
                  `${TEXT.deleteSelected} (${selected.length})`,
                )
              : null,
          ),
          tab === 'sessions' && pageCount > 1
            ? h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85em', color: T.dim } },
                h(Btn, { kind: 'ghost', size: 'sm', disabled: busy || page === 0, onClick: () => goPage(page - 1) }, '上一页'),
                h('span', {}, `${page + 1} / ${pageCount} · 共 ${pageInfo.total}`),
                h(Btn, { kind: 'ghost', size: 'sm', disabled: busy || page >= pageCount - 1, onClick: () => goPage(page + 1) }, '下一页'),
              )
            : null,
          inline || asPage ? null : h(Btn, { kind: 'ghost', onClick: onClose }, TEXT.close),
        ),
      );

      if (inline || asPage) return content;
      return h(
        'div',
        { style: overlay, onClick: (e) => e.target === e.currentTarget && !busy && onClose() },
        content,
      );

      /* ---------- 会话页 ---------- */

      function renderSessions() {
        if (!sessions.length) {
          return h(Empty, { title: TEXT.empty, hint: '磁盘上没有会话目录了。' });
        }
        const toolbar = h(
          'div',
          { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 } },
          h('input', {
            type: 'search',
            value: query,
            placeholder: TEXT.searchHint,
            onChange: (e) => setQuery(e.target.value),
            style: {
              flex: '1 1 200px',
              maxWidth: 280,
              padding: '6px 10px',
              border: '1px solid ' + T.border,
              borderRadius: RADIUS.md,
              background: T.layer1,
              color: 'inherit',
              font: 'inherit',
              fontSize: '0.9em',
              outline: 'none',
            },
          }),
          h(
            'select',
            {
              value: sortBy,
              onChange: (e) => setSortBy(e.target.value),
              style: {
                padding: '6px 8px',
                border: '1px solid ' + T.border,
                borderRadius: RADIUS.md,
                background: T.layer1,
                color: 'inherit',
                font: 'inherit',
                fontSize: '0.9em',
              },
            },
            h('option', { value: 'recent' }, TEXT.sortRecent),
            h('option', { value: 'size' }, TEXT.sortSize),
            h('option', { value: 'title' }, TEXT.sortTitle),
          ),
          h(
            Btn,
            {
              kind: 'ghost',
              size: 'sm',
              disabled: busy,
              title: '勾选小于 100 KB 且 7 天没有活动的会话',
              onClick: () => {
                const cutoff = Date.now() - 7 * 86400000;
                const next = {};
                for (const s of sessions) {
                  if (s.sizeBytes < 100 * 1024 && s.lastActive < cutoff) next[s.id] = true;
                }
                setPicked(next);
              },
            },
            TEXT.pickEmpty,
          ),
        );

        const table = tableBox(h(
          'table',
          { style: grid },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', { style: { ...headCell, width: 36 } }, ''),
              h('th', { style: headCell }, '会话'),
              h('th', { style: { ...headCell, width: 96 } }, TEXT.size),
              h('th', { style: { ...headCell, width: 150 } }, TEXT.lastActive),
            ),
          ),
          h(
            'tbody',
            {},
            visible.map((s) =>
              h(SessionRow, {
                key: s.id,
                row: s,
                picked: !!picked[s.id],
                child: childIds.has(s.id),
                any: sessions.some((x) => x.id === s.parentSessionId),
                onToggle: (on) => setPicked((prev) => ({ ...prev, [s.id]: on })),
              }),
            ),
          ),
        ));

        return h(
          React.Fragment,
          {},
          toolbar,
          visible.length === 0 ? h(Empty, { title: TEXT.noMatch, hint: `共 ${sessions.length} 个会话，换个关键词试试。` }) : table,
        );
      }

      /* ---------- 回收站页 ---------- */

      function renderTrash() {
        if (!trash.length) return h(Empty, { title: TEXT.emptyTrash, hint: '删除会话时勾选「删除前备份到回收站」，备份会出现在这里。' });
        return h(
          React.Fragment,
          {},
          retention
            ? h('div', { style: { fontSize: '0.85em', color: T.dim, marginBottom: 10 } }, retentionText(retention))
            : null,
          tableBox(h(
            'table',
            { style: grid },
            h(
              'thead',
              {},
              h(
                'tr',
                {},
                h('th', { style: headCell }, '备份'),
                h('th', { style: { ...headCell, width: 80 } }, TEXT.sessionsTab),
                h('th', { style: { ...headCell, width: 96 } }, TEXT.size),
                h('th', { style: { ...headCell, width: 150 } }, TEXT.lastActive),
                h('th', { style: { ...headCell, width: 170 } }, ''),
              ),
            ),
            h(
              'tbody',
              {},
              trash.map((t, i) =>
                h(
                  'tr',
                  { key: t.entry },
                  cell(h('span', { style: { fontFamily: MONO, fontSize: '0.88em' } }, t.entry)),
                  cell(String(t.sessions)),
                  cell(bytes(t.sizeBytes)),
                  cell(when(t.createdAt), { style: { color: T.dim, fontSize: '0.88em' } }),
                  cell(
                    h(
                      'div',
                      { style: { display: 'flex', gap: 6, justifyContent: 'flex-end' } },
                      h(
                        Btn,
                        {
                          kind: 'default',
                          size: 'sm',
                          disabled: busy,
                          onClick: () =>
                            run(() => post('/cleanup/trash/restore', { entry: t.entry }), (r) => {
                              const rows = (r && r.restored) || [];
                              const ok = rows.filter((x) => x.ok).length;
                              if (!ok) return TEXT.restoreNoneToast;
                              // 还原分三档如实说：完整 / 部分（附未恢复项）/ 旧备份只回了文件。
                              // 以前这里恒说「已还原 N 个」——用户看不出位置和归档丢没丢。
                              const unresolved = (r && r.unresolved) || [];
                              if (r && r.legacyBackup) {
                                return TEXT.restoredLegacyToast.replace('{}', String(ok));
                              }
                              if (unresolved.length > 0) {
                                return TEXT.restoredPartialToast
                                  .replace('{}', String(ok))
                                  .replace('{n}', String(unresolved.length))
                                  + unresolved.slice(0, 2).join('；');
                              }
                              return TEXT.restoredFullToast.replace('{}', String(ok));
                            }),
                        },
                        TEXT.restore,
                      ),
                      h(
                        Btn,
                        {
                          kind: 'danger',
                          size: 'sm',
                          disabled: busy,
                          onClick: () => {
                            if (window.confirm(TEXT.purgeConfirm)) {
                              run(() => post('/cleanup/trash/purge', { entry: t.entry }), () => TEXT.purgedToast.replace('{}', '1'));
                            }
                          },
                        },
                        TEXT.purge,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          )),
        );
      }

      /* ---------- 待删页 ---------- */

      function renderDeferred() {
        if (!deferred.length) return h(Empty, { title: TEXT.deferredTab, hint: TEXT.deferredEmpty });
        const runInfo = deferredRun;
        return h(
          React.Fragment,
          {},
          runInfo && (runInfo.tried || runInfo.failed.length)
            ? h(
                'div',
                { style: { fontSize: '0.85em', color: T.dim, marginBottom: 10 } },
                TEXT.deferredDone
                  .replace('{}', String(runInfo.tried))
                  .replace('{}', String(runInfo.succeeded))
                  .replace('{}', String(runInfo.remained)) +
                  (runInfo.failed.length ? `，失败 ${runInfo.failed.length} 项` : ''),
              )
            : null,
          h('div', { style: { fontSize: '0.85em', color: T.dim, marginBottom: 10 } }, TEXT.deferredHint),
          tableBox(h(
            'table',
            { style: grid },
            h(
              'thead',
              {},
              h(
                'tr',
                {},
                h('th', { style: headCell }, '会话'),
                h('th', { style: headCell }, '原因'),
                h('th', { style: { ...headCell, width: 150 } }, '入队时间'),
                h('th', { style: { ...headCell, width: 90 } }, ''),
              ),
            ),
            h(
              'tbody',
              {},
              deferred.map((d) =>
                h(
                  'tr',
                  { key: d.id },
                  cell(d.title || d.id.slice(0, 8)),
                  cell(
                    (d.stuck ? TEXT.deferredStuck + '：' : '') + (d.lastError || d.reason || '—'),
                    { style: { fontSize: '0.88em', color: T.dim } },
                  ),
                  cell(when(d.enqueuedAt), { style: { fontSize: '0.88em', color: T.dim } }),
                  cell(
                    h(
                      'div',
                      { style: { display: 'flex', justifyContent: 'flex-end' } },
                      h(
                        Btn,
                        {
                          kind: 'default',
                          size: 'sm',
                          disabled: busy,
                          onClick: () => run(() => post('/cleanup/deferred/wake', { id: d.id })),
                          title: TEXT.deferredWakeHint,
                        },
                        TEXT.deferredWake,
                      ),
                      h(
                        Btn,
                        {
                          kind: 'danger',
                          size: 'sm',
                          disabled: busy,
                          onClick: () => {
                            const yes = typeof window !== 'undefined' && typeof window.confirm === 'function'
                              ? window.confirm(TEXT.deferredForceConfirm)
                              : true;
                            if (!yes) return;
                            run(() => post('/cleanup/session/force-delete', { id: d.id, confirm: true }));
                          },
                          title: TEXT.deferredForceHint,
                        },
                        TEXT.deferredForce,
                      ),
                      h(
                        Btn,
                        {
                          kind: 'ghost',
                          size: 'sm',
                          disabled: busy,
                          onClick: () => run(() => post('/cleanup/deferred/drop', { id: d.id })),
                        },
                        TEXT.deferredDrop,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          )),
        );
      }

      /* ---------- 记录页 ---------- */

      function renderAudit() {
        if (!auditRows.length) return h(Empty, { title: TEXT.auditTab, hint: TEXT.auditEmpty });
        return tableBox(h(
          'table',
          { style: grid },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', { style: { ...headCell, width: 150 } }, TEXT.auditWhen),
              h('th', { style: { ...headCell, width: 120 } }, TEXT.auditAction),
              h('th', { style: headCell }, TEXT.auditTarget),
              h('th', { style: { ...headCell, width: 150 } }, TEXT.auditResult),
              h('th', { style: { ...headCell, width: 130 } }, TEXT.auditBackup),
            ),
          ),
          h(
            'tbody',
            {},
            auditRows.map((a, i) => {
              const state = a.result || (a.ok === false ? 'failed' : 'ok');
            const failed = state === 'failed';
            const queued = state === 'deferred';
            const forced = state === 'forced';
              const target = a.title || a.sessionId || a.id || '';
              return h(
                'tr',
                { key: a.at + ':' + i },
                cell(when(Date.parse(a.at)), { style: { fontSize: '0.88em', color: T.dim } }),
                cell(actionLabel(a.action)),
                cell(
                  h(
                    'span',
                    { title: target, style: { display: 'inline-block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', verticalAlign: 'bottom' } },
                    target.length > 10 ? target.slice(0, 8) + '…' : target || '—',
                  ),
                ),
                cell(failed ? TEXT.failed + (a.error ? '：' + a.error : '')
                  : queued ? TEXT.auditDeferred + (a.error ? '：' + a.error : '')
                  : forced ? TEXT.auditForced
                  : TEXT.auditOk, {
                  style: { color: failed ? T.danger : queued ? T.warn : T.success, fontSize: '0.88em' },
                }),
                cell(a.backup ? a.backupSha || a.backup.slice(-8) : '—', {
                  style: { fontFamily: MONO, fontSize: '0.82em', color: T.dim },
                }),
              );
            }),
          ),
        ));
      }

      /* ---------- 总览页 ---------- */

      function renderOverview() {
        const byWorkspace = {};
        for (const s of sessions) {
          const k = s.workspaceKey || '（未知）';
          if (!byWorkspace[k]) byWorkspace[k] = { count: 0, bytes: 0, last: 0, tokens: 0, loaded: 0 };
          byWorkspace[k].count += 1;
          byWorkspace[k].bytes += s.sizeBytes || 0;
          if (s.lastActive > byWorkspace[k].last) byWorkspace[k].last = s.lastActive;
          const u = usage && usage[s.id];
          if (u) {
            byWorkspace[k].tokens += (u.inputTokens || 0) + (u.outputTokens || 0);
            byWorkspace[k].loaded += 1;
          }
        }
        const keys = Object.keys(byWorkspace).sort((a, b) => byWorkspace[b].bytes - byWorkspace[a].bytes);
        const usageLoaded = usage ? Object.keys(usage).length : 0;

        return h(
          React.Fragment,
          {},
          h(
            'div',
            { style: { display: 'flex', gap: 8, alignItems: 'center', margin: '0 0 10px', flexWrap: 'wrap' } },
            h(
              Btn,
              {
                kind: 'default',
                size: 'sm',
                disabled: busy || !loadUsage,
                onClick: () => loadUsage(sessions.map((s) => s.id)),
              },
              usageLoaded ? TEXT.overviewUsageDone.replace('{}', String(usageLoaded)) : TEXT.overviewUsage,
            ),
            h('span', { style: { fontSize: '0.82em', color: T.dim } }, TEXT.overviewUsageHint),
          ),
          keys.length === 0
            ? h(Empty, { title: TEXT.empty, hint: '当前页没有会话。' })
            : tableBox(h(
                'table',
                { style: grid },
                h(
                  'thead',
                  {},
                  h(
                    'tr',
                    {},
                    h('th', { style: headCell }, TEXT.overviewWorkspaces),
                    h('th', { style: { ...headCell, width: 76 } }, TEXT.overviewSessions),
                    h('th', { style: { ...headCell, width: 90 } }, TEXT.overviewBytes),
                    h('th', { style: { ...headCell, width: 96 } }, 'Token'),
                    h('th', { style: { ...headCell, width: 140 } }, TEXT.overviewLastActive),
                    h('th', { style: { ...headCell, width: 110 } }, ''),
                  ),
                ),
                h(
                  'tbody',
                  {},
                  keys.map((k) =>
                    h(
                      'tr',
                      { key: k },
                      cell(h('span', { title: k, style: { fontFamily: MONO, fontSize: '0.84em' } }, k), { style: { maxWidth: 0 } }),
                      cell(String(byWorkspace[k].count)),
                      cell(bytes(byWorkspace[k].bytes)),
                      cell(byWorkspace[k].loaded ? byWorkspace[k].tokens.toLocaleString('zh') : TEXT.overviewUsageMissing, {
                        style: { color: byWorkspace[k].loaded ? T.text : T.dim, fontSize: '0.9em' },
                      }),
                      cell(when(byWorkspace[k].last), { style: { fontSize: '0.88em', color: T.dim } }),
                      cell(
                        h(
                          'div',
                          { style: { display: 'flex', justifyContent: 'flex-end' } },
                          h(
                            Btn,
                            {
                              kind: 'danger',
                              size: 'sm',
                              disabled: busy,
                              title: TEXT.overviewClearTitle,
                              onClick: () => clearWorkspace(k),
                            },
                            TEXT.overviewClear,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              )),
        );
      }
    }

    /** 会话表格的一行（独立组件，hover 才有点击反馈）。 */
    /**
     * 「删除方式」这一格的取值。
     *
     * 内置实现补齐之后不能再说「只删会话目录」——那句话会让用户低估它做的清理，
     * 也会让真正的缺口（定时任务）被埋掉。所以按宿主实际提供的能力说。
     */
    function backendText(backend) {
      if (!backend) return { value: '-', hint: '' };
      const mode = String(backend.mode || 'auto');
      const suffix = mode === 'auto' ? '' : `（配置：${mode === 'official' ? '只走官方' : '只用内置'}）`;
      if (backend.kind === 'official') {
        return { value: TEXT.overviewBackendOfficial, hint: TEXT.backendOfficialHint + suffix };
      }
      if (backend.kind === 'blocked') {
        return { value: TEXT.overviewBackendBlocked, hint: TEXT.backendBlockedHint };
      }
      const parity = backend.parity || {};
      const enhanced = Boolean(parity.reserveDeletion || parity.detach || parity.stop);
      return {
        value: TEXT.overviewBackendLegacy,
        hint: (enhanced ? TEXT.backendLegacyHint : TEXT.backendLegacyHintPlain) + suffix,
      };
    }

    function SessionRow(props) {
      const { row, picked, child, any, onToggle } = props;
      const [hovered, hover] = useHover();
      const label = row.title || row.id.slice(0, 8);
      const tip =
        (child ? `分支会话，父级 ${row.parentSessionId}${any ? '' : '（已删除）'}\n` : '') +
        (row.title ? `${row.title}\n${row.id}` : row.id);
      return h(
        'tr',
        {
          ...hover,
          onClick: () => onToggle(!picked),
          style: { cursor: 'pointer', background: hovered ? T.layer2 : 'transparent' },
        },
        h(
          'td',
          { style: { padding: '8px 10px', borderBottom: '1px solid ' + T.border, width: 36 } },
          h('input', {
            type: 'checkbox',
            checked: picked,
            onChange: (e) => onToggle(e.target.checked),
            onClick: (e) => e.stopPropagation(),
          }),
        ),
        h(
          'td',
          { style: { padding: '8px 10px', borderBottom: '1px solid ' + T.border, overflow: 'hidden' } },
          h(
            'div',
            { title: tip, style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
            child ? h('span', { style: { color: T.dim, fontSize: '0.85em' } }, '└') : null,
            h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label),
          ),
        ),
        h(
          'td',
          { style: { padding: '8px 10px', borderBottom: '1px solid ' + T.border, color: T.dim, fontSize: '0.88em' } },
          bytes(row.sizeBytes),
        ),
        h(
          'td',
          { style: { padding: '8px 10px', borderBottom: '1px solid ' + T.border, color: T.dim, fontSize: '0.88em' } },
          when(row.lastActive),
        ),
      );
    }

    /** 审计动作名翻成中文；未知动作原样显示。 */
    function actionLabel(action) {
      const map = {
        delete: '删除会话',
        'batch-delete': '批量删除',
        restore: '还原',
        purge: '彻底删除',
        'purge-all': '清空回收站',
        'workspace-clear': '清空工作区',
        defer: '排入队列',
      };
      return map[action] || action || '—';
    }
    /* ---------- 左栏入口 ---------- */

    /**
     * 左栏与中央列共用的面板 id。
     *
     * 两侧必须同名：`sidebar.panellist` 的每一个 id 都「指向」`main` 里同 key 的面板，
     * 这是 SlotCore 的约定（catalog：'Each list id addresses the matching main panel'）。
     * 写错这里不会报错，只是点了图标中央列不变 —— 静默失效。
     */
    const PANEL_ID = 'dsh-trash';

    /**
     * 左栏图标。owner 传 `{ size, active }`：
     *  - `size`   —— 请求的方形边长（像素）。折叠与展开两种 rail 不同，不能写死。
     *  - `active` —— 该面板是否正显示在中央列。
     */
    function TrashRailIcon(props) {
      const size = (props && props.size) || 20;
      const active = Boolean(props && props.active);
      return h('span', { style: { display: 'flex', color: active ? T.text : 'currentColor' } }, h(TrashIcon, { size }));
    }
    /**
     * 官方后端的缓存。菜单每次右键都会重渲染，不该每次都打一次接口；
     * 但也不能缓存「失败」——宿主升级后要能自己恢复。
     */
    let backendCache = null;
    let backendRequest = null;
    function loadBackend() {
      if (backendCache) return Promise.resolve(backendCache);
      if (backendRequest) return backendRequest;
      backendRequest = getBackend()
        .then((info) => {
          backendCache = info;
          return info;
        })
        .catch(() => null)
        .finally(() => {
          backendRequest = null;
        });
      return backendRequest;
    }

    /**
     * 会话右键菜单里的一行「删除会话」。
     *
     * 颜色与官方菜单行一致：默认跟随主文字色，hover 时变错误色并铺一层浅底。
     *
     * 官方从 0.4.1-alpha.2 起自带「删除」菜单项，那时这一行必须让位，
     * 否则同一个菜单里会并排出现两个删除入口——用户点哪个都会生效，
     * 但两个确认框说的备份策略不一样，是最容易被当成 bug 的形态。
     */
    function MenuRow(props) {
      const { sessionId, displayTitle } = readTarget(props);
      const [hovered, hover] = useHover();
      const [open, setOpen] = React.useState(false);
      const [officialUi, setOfficialUi] = React.useState(
        backendCache ? backendCache.hasOfficialUi === true : false,
      );
      React.useEffect(() => {
        if (backendCache) return undefined;
        let alive = true;
        loadBackend().then((info) => {
          if (alive && info) setOfficialUi(info.hasOfficialUi === true);
        });
        return () => {
          alive = false;
        };
      }, []);
      if (officialUi) return null;
      if (!sessionId) return null;
      return h(
        React.Fragment,
        {},
        h(
          'button',
          {
            type: 'button',
            role: 'menuitem',
            ...hover,
            onClick: (e) => {
              e.preventDefault();
              e.stopPropagation();
              setOpen(true);
            },
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              width: '100%',
              boxSizing: 'border-box',
              padding: '6px 12px',
              border: 0,
              borderRadius: RADIUS.sm,
              background: hovered ? 'color-mix(in srgb, ' + T.danger + ' 10%, transparent)' : 'transparent',
              color: hovered ? T.danger : T.text,
              cursor: 'pointer',
              font: 'inherit',
              fontSize: '1em',
              lineHeight: '1.5',
              textAlign: 'left',
              transition: 'background-color .12s ease, color .12s ease',
            },
          },
          h(TrashIcon, { size: 14 }),
          h(
            'span',
            { style: { flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
            TEXT.menu,
          ),
        ),
        open ? h(ConfirmDialog, { sessionId, title: displayTitle, onClose: () => setOpen(false) }) : null,
      );
    }
    /**
     * 错误边界：面板渲染抛错时，把错误显示在这一行里，
     * 而不是让整块界面消失。
     *
     * 为什么要它：`Panel` 一旦抛错，React 会卸载最近的错误边界之上的整棵子树，
     * 表现为「点一下，整块没了」，且控制台在用户的浏览器里，作者看不到。
     */
    class PanelBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { error: null };
      }
      static getDerivedStateFromError(error) {
        return { error };
      }
      render() {
        if (this.state.error) {
          return h(
            'div',
            {
              style: {
                margin: 16,
                padding: 12,
                borderRadius: RADIUS.md,
                border: '1px solid ' + T.danger,
                background: 'color-mix(in srgb, ' + T.danger + ' 10%, transparent)',
                color: T.danger,
                fontFamily: MONO,
                fontSize: '0.85em',
                whiteSpace: 'pre-wrap',
              },
            },
            '面板渲染失败：' + String((this.state.error && this.state.error.message) || this.state.error),
          );
        }
        return this.props.children;
      }
    }

    /** 中央列的面板页：铺满、无卡片边框、无关闭按钮。 */
    function PanelPage() {
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: T.bg } },
        // 移动端样式在这里下发一次：媒体查询没法写进内联样式对象。
        h('style', { key: 'dsht-mobile', dangerouslySetInnerHTML: { __html: MOBILE_CSS } }),
        h(PanelBoundary, {}, h(Panel, { page: true })),
      );
    }

    /** 设置页里的一行：左侧标题 + 说明，右侧控件。 */
    function SettingRow(props) {
      const { title, hint, children } = props;
      return h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            padding: '10px 0',
            borderBottom: '1px solid ' + T.border,
            flexWrap: 'wrap',
          },
        },
        h(
          'div',
          { style: { flex: '1 1 240px', minWidth: 0 } },
          h('div', { style: { fontSize: '0.95em' } }, title),
          hint ? h('div', { style: { fontSize: '0.82em', color: T.dim, marginTop: 2, lineHeight: 1.55 } }, hint) : null,
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } }, children),
      );
    }

    /**
     * 设置页「数据管理」里的一行 —— 现在只有开关。
     *
     * 面板本体搬到左栏了：五页签 + 表格塞进设置页太挤（同类的插件更新也
     * 因为同一个理由搬走），设置页留配置、左栏留操作台。
     *
     * 两个经验仍在：
     * 1. `label` 必须在 register 时提供，缺它时这一行虽然进了 occupants，
     *    但 `active: false`、界面完全不显示。
     * 2. 设置块必须包进错误边界，否则它抛错会连带整行消失。
     */
    function SettingsRow(props) {
      const openPanel = (props && props.openPanel) || (() => {});
      const [settings, setSettings] = React.useState(null);
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState('');

      React.useEffect(() => {
        getSettings()
          .then((next) => setSettings(next))
          .catch((cause) => setError(cause.message));
      }, []);

      const save = (patch) => {
        setBusy(true);
        setError('');
        saveSettings(patch)
          .then((payload) => {
            setSettings(payload.settings || null);
            toast(TEXT.settingsSaved, 'success');
          })
          .catch((cause) => setError(cause.message))
          .finally(() => setBusy(false));
      };

      const header = h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: 12, padding: '4px 0 8px' } },
        h('span', { style: { color: T.dim, display: 'flex' } }, h(TrashIcon, { size: 18 })),
        h(
          'div',
          { style: { flex: '1 1 220px', minWidth: 0 } },
          h('div', { style: { fontWeight: 500 } }, String(TEXT.settings)),
          h('div', { style: { fontSize: '0.85em', color: T.dim, marginTop: 2 } }, String(TEXT.settingsHint)),
        ),
        h(Btn, { kind: 'default', size: 'sm', disabled: busy || !settings, onClick: openPanel }, TEXT.settingsPanel),
      );

      if (error) {
        return h('div', { style: { width: '100%' } }, header, banner('danger', `${TEXT.failed}：${error}`));
      }
      if (!settings) {
        return h('div', { style: { width: '100%' } }, header, h('div', { style: { padding: '8px 0', color: T.dim, fontSize: '0.9em' } }, TEXT.loading));
      }

      const dayOptions = [
        { id: 7, label: '7 天' },
        { id: 30, label: '30 天' },
        { id: 90, label: '90 天' },
        { id: 0, label: TEXT.settingsForever },
      ];

      // 三选一：自动 / 只走官方 / 只走内置。
      // 「只走官方」在宿主没有该接口时会被宿主端拒绝删除并说明原因——不偷偷回退，
      // 因为用户选的就是「不要用插件自己那套」。
      const backendOptions = [
        { id: 'auto', label: TEXT.settingsBackendAuto },
        { id: 'official', label: TEXT.settingsBackendOfficial },
        { id: 'legacy', label: TEXT.settingsBackendLegacy },
      ];

      return h(
        'div',
        { style: { width: '100%' } },
        header,
        h(
          SettingRow,
          { title: TEXT.settingsBackup, hint: TEXT.settingsBackupHint },
          h(Toggle, {
            checked: settings.backupBeforeDelete !== false,
            disabled: busy,
            label: TEXT.settingsBackup,
            onChange: (next) => save({ backupBeforeDelete: next }),
          }),
        ),
        h(
          SettingRow,
          { title: TEXT.settingsRetention, hint: TEXT.settingsRetentionHint },
          h(Tabs, {
            items: dayOptions,
            value: settings.retentionDays,
            onChange: (id) => save({ retentionDays: id }),
          }),
        ),
        h(
          SettingRow,
          { title: TEXT.settingsBackend, hint: TEXT.settingsBackendHint },
          h(Tabs, {
            items: backendOptions,
            value: settings.deleteBackend || 'auto',
            onChange: (id) => save({ deleteBackend: id }),
          }),
        ),
      );
    }

    // 设置块需要「打开面板」这个动作，而 slot 组件的签名固定，
    // 所以在这里用一层包装把 ctx 递进去（组件引用在 apply 里只建一次，不会重挂载）。
    return {
      // layout 是 client 侧的公开服务（目录里的 key 就是 `layout`），
      // 用来 selectPanel —— 设置块里的「打开管理面板」靠它切到左栏那一页。
      inject: ['slots', 'layout'],
      apply(ctx) {
        const SettingsBlock = () =>
          h(SettingsRow, { openPanel: () => ctx.layout.selectPanel(PANEL_ID) });
        // 1) 中央列的面板：key 与左栏 id 同名。
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: PANEL_ID }, PanelPage),
        );
        // 2) 左栏入口。`label` 必须是函数——rail 每次渲染都会调用它
        //    （官方代码传的是绑定 locale 的 thunk，直接给字符串会抛错）。
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 30,
              label: () => String(TEXT.panelTitle || TEXT.settings),
            },
            TrashRailIcon,
          ),
        );
        // 3) 会话右键菜单里的就地删除：最短路径，保留。
        ctx.slots.inject('sidebar.workspaces.session.menu.item', () =>
          ctx.slots.register(
            { name: 'sidebar.workspaces.session.menu.item', id: 'cleanup-delete-session', order: 900 },
            MenuRow,
          ),
        );
        // 4) 设置页只剩开关。
        ctx.slots.inject('settings.general.group.data.item', () =>
          ctx.slots.register(
            {
              name: 'settings.general.group.data.item',
              id: 'cleanup-panel',
              order: 95,
              // catalog 里 label 的说明是「owner 投影时的显示文本」，
              // 传 thunk 让它在每次投影时重读，语言切换后自动跟上。
              label: () => String(TEXT.settings),
            },
            SettingsBlock,
          ),
        );
      },
    };
  },
});
