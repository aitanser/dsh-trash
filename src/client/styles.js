    function button(kind) {
      const base = {
        padding: '6px 14px',
        borderRadius: '7px',
        border: '1px solid transparent',
        cursor: 'pointer',
        font: 'inherit',
        fontSize: '1em',
      };
      if (kind === 'primary') return { ...base, background: 'var(--dsw-alias-text-danger, #d14343)', color: '#fff' };
      if (kind === 'danger') return { ...base, background: 'transparent', color: 'var(--dsw-alias-text-danger, #d14343)', borderColor: 'currentColor' };
      return { ...base, background: 'transparent', color: 'inherit', borderColor: 'var(--dsw-alias-border-secondary, rgba(127,127,127,0.35))' };
    }

    /** Trash glyph matching built-in menu rows: 14px, currentColor. */
    function TrashIcon() {
      return h(
        'svg',
        {
          width: 14,
          height: 14,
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

    // --- confirmation dialog (single session) ----------------------------
