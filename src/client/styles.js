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