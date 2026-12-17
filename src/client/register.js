    function SettingsRow() {
      const [open, setOpen] = React.useState(false);
      return h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '10px 0',
            borderBottom: '1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,0.18))',
          },
        },
        h('div', { style: { flex: '1 1 auto' } }, h('div', {}, TEXT.settings), h('div', { style: { fontSize: '0.9em', opacity: 0.65 } }, TEXT.settingsHint)),
        h('button', { type: 'button', style: button(), onClick: () => setOpen(true) }, '打开'),
        open ? h(Panel, { onClose: () => setOpen(false) }) : null,
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.workspaces.session.menu.item', () =>
          ctx.slots.register(
            { name: 'sidebar.workspaces.session.menu.item', id: 'cleanup-delete-session', order: 900 },
            MenuRow,
          ),
        );
        ctx.slots.inject('settings.general.group.data.item', () =>
          ctx.slots.register(
            { name: 'settings.general.group.data.item', id: 'cleanup-panel', order: 95 },
            SettingsRow,
          ),
        );
      },
    };
  },
});

