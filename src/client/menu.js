    function rowStyle(hovered) {
      return {
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        width: '100%',
        boxSizing: 'border-box',
        padding: '6px 12px',
        border: '0',
        borderRadius: '6px',
        background: hovered ? 'var(--dsw-alias-bg-hover, rgba(127,127,127,0.14))' : 'transparent',
        color: 'var(--dsw-alias-text-danger, #d14343)',
        cursor: 'pointer',
        font: 'inherit',
        fontSize: '1em',
        lineHeight: '1.5',
        textAlign: 'left',
      };
    }

    function MenuRow(props) {
      const { sessionId, displayTitle } = readTarget(props);
      const [hovered, setHovered] = React.useState(false);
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
            onClick: (e) => {
              e.preventDefault();
              e.stopPropagation();
              setOpen(true);
            },
            onMouseEnter: () => setHovered(true),
            onMouseLeave: () => setHovered(false),
            style: rowStyle(hovered),
          },
          h(TrashIcon, { key: 'i' }),
          h('span', { key: 't', style: { flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis' } }, TEXT.menu),
        ),
        open ? h(ConfirmDialog, { sessionId, title: displayTitle, onClose: () => setOpen(false) }) : null,
      );
    }

    // --- settings row -----------------------------------------------------
