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
