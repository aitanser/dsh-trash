    /**
     * 会话右键菜单里的一行「删除会话」。
     *
     * 颜色与官方菜单行一致：默认跟随主文字色，hover 时变错误色并铺一层浅底。
     * 这一行是整个插件唯一的入口，所以它必须看起来像菜单本身的一部分。
     */
    function MenuRow(props) {
      const { sessionId, displayTitle } = readTarget(props);
      const [hovered, hover] = useHover();
      const [open, setOpen] = React.useState(false);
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
