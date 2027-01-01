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
