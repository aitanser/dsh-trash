    function cell(text, opts) {
      return h('td', { style: { padding: '6px 8px', ...(opts || {}) } }, text);
    }

    function Panel(props) {
      const { onClose } = props;
      const [tab, setTab] = React.useState('sessions');
      const [state, setState] = React.useState(null);
      const [picked, setPicked] = React.useState({});
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState('');
      const [query, setQuery] = React.useState('');
      const [sortBy, setSortBy] = React.useState('recent');

      const reload = React.useCallback(() => {
        setBusy(true);
        setError('');
        getState()
          .then((next) => {
            setState(next);
            setPicked({});
          })
          .catch((cause) => setError(cause.message))
          .finally(() => setBusy(false));
      }, []);

      React.useEffect(() => {
        reload();
      }, [reload]);

      const selected = Object.keys(picked).filter((k) => picked[k]);

      const run = async (fn) => {
        setBusy(true);
        setError('');
        try {
          await fn();
          reload();
        } catch (cause) {
          setError(cause.message);
          setBusy(false);
        }
      };

      const trash = (state && state.trash) || [];
      const retention = (state && state.retention) || null;
      const sessions = (state && state.sessions) || [];
      const summary = (state && state.summary) || {};
      const health = (state && state.health) || null;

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

      const grid = {
        width: '100%',
        borderCollapse: 'collapse',
        fontSize: '1em',
      };
      const headCell = {
        textAlign: 'left',
        padding: '6px 8px',
        borderBottom: '1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,0.25))',
        fontWeight: 600,
        opacity: 0.75,
        position: 'sticky',
        top: 0,
        background: 'var(--dsw-alias-bg-primary, #fff)',
      };

      return h(
        'div',
        { style: overlay, onClick: (e) => e.target === e.currentTarget && onClose() },
        h(
          'div',
          { style: sheet },
          h(
            'div',
            { style: head },
            h(TrashIcon, {}),
            h('strong', { style: { flex: '1 1 auto' } }, TEXT.panelTitle),
            h(
              'span',
              { style: { fontSize: '0.9em', opacity: 0.65 } },
              `${sessions.length} 个会话 · ${bytes(summary.sessionBytes || 0)}　|　回收站 ${trash.length} 份 · ${bytes(summary.trashBytes || 0)}`,
            ),
          ),
          h(
            'div',
            { style: bodyStyle },
            h(
              'div',
              { style: { display: 'flex', gap: 8, marginBottom: 12 } },
              h(
                'button',
                { type: 'button', style: button(tab === 'sessions' ? 'danger' : ''), onClick: () => setTab('sessions') },
                TEXT.sessionsTab,
              ),
              h(
                'button',
                { type: 'button', style: button(tab === 'trash' ? 'danger' : ''), onClick: () => setTab('trash') },
                TEXT.trashTab,
              ),
              h('span', { style: { flex: '1 1 auto' } }),
              tab === 'sessions' && sessions.length
                ? h(
                    'button',
                    {
                      type: 'button',
                      style: button(),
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
                  )
                : null,
              tab === 'sessions' && sessions.length
                ? h('input', {
                    type: 'search',
                    value: query,
                    placeholder: TEXT.searchHint,
                    onChange: (e) => setQuery(e.target.value),
                    style: {
                      width: '150px',
                      padding: '4px 8px',
                      border: '1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,0.35))',
                      borderRadius: '6px',
                      background: 'transparent',
                      color: 'inherit',
                      font: 'inherit',
                    },
                  })
                : null,
              tab === 'sessions' && sessions.length
                ? h(
                    'select',
                    {
                      value: sortBy,
                      onChange: (e) => setSortBy(e.target.value),
                      style: {
                        padding: '4px 6px',
                        border: '1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,0.35))',
                        borderRadius: '6px',
                        background: 'transparent',
                        color: 'inherit',
                        font: 'inherit',
                      },
                    },
                    h('option', { value: 'recent' }, TEXT.sortRecent),
                    h('option', { value: 'size' }, TEXT.sortSize),
                    h('option', { value: 'title' }, TEXT.sortTitle),
                  )
                : null,
              selected.length
                ? h('span', { style: { fontSize: '0.9em', opacity: 0.7, alignSelf: 'center' } }, `${selected.length} 项 · ${bytes(pickedBytes)}`)
                : null,
              selected.length
                ? h(
                    'button',
                    {
                      type: 'button',
                      style: button(),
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
              selected.length
                ? h(
                    'button',
                    {
                      type: 'button',
                      style: button('primary'),
                      disabled: busy,
                      onClick: () => {
                        if (selected.length > 50 && !window.confirm(TEXT.bulkConfirm.replace('{}', String(selected.length)))) return;
                        run(async () => {
                          await post('/cleanup/batch', { ids: selected });
                        });
                      },
                    },
                    `${TEXT.deleteSelected} (${selected.length})`,
                  )
                : null,
            ),
            error
              ? h('div', { style: { color: 'var(--dsw-alias-text-danger, #d14343)', marginBottom: 10 } }, `${TEXT.failed}: ${error}`)
              : null,
            health && !health.ok
              ? h(
                  'div',
                  {
                    style: {
                      color: 'var(--dsw-alias-text-danger, #d14343)',
                      background: 'var(--dsw-alias-bg-secondary, rgba(127,127,127,0.08))',
                      borderRadius: '6px',
                      padding: '8px 10px',
                      marginBottom: 10,
                    },
                  },
                  TEXT.healthWarn,
                  h('div', { style: { fontSize: '0.9em', opacity: 0.8, marginTop: 4 } }, (health.issues || []).join('；')),
                )
              : null,
            tab === 'sessions'
              ? sessions.length === 0
                ? h('div', { style: { opacity: 0.6 } }, TEXT.empty)
                : visible.length === 0
                  ? h('div', { style: { opacity: 0.6 } }, TEXT.noMatch)
                  : h(
                    'table',
                    { style: grid },
                    h('thead', {}, h('tr', {}, h('th', { style: headCell }), h('th', { style: headCell }, '会话'), h('th', { style: headCell }, TEXT.size), h('th', { style: headCell }, TEXT.lastActive))),
                    h(
                      'tbody',
                      {},
                      visible.map((s) =>
                        h(
                          'tr',
                          { key: s.id, style: { borderBottom: '1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,0.12))' } },
                          cell(
                            h('input', {
                              type: 'checkbox',
                              checked: !!picked[s.id],
                              onChange: (e) => setPicked((prev) => ({ ...prev, [s.id]: e.target.checked })),
                            }),
                          ),
                          cell(
                            h(
                              'span',
                              {
                                title: s.title ? `${s.title}\n${s.id}` : s.id,
                                style: {
                                  display: 'inline-block',
                                  maxWidth: '320px',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  verticalAlign: 'bottom',
                                },
                              },
                              s.title || s.id.slice(0, 8),
                            ),
                          ),
                          cell(bytes(s.sizeBytes)),
                          cell(when(s.lastActive)),
                        ),
                      ),
                    ),
                  )
              : trash.length === 0
                ? h('div', { style: { opacity: 0.6 } }, TEXT.emptyTrash)
                : h(
                    'table',
                    { style: grid },
                    h('thead', {}, h('tr', {}, h('th', { style: headCell }, '备份'), h('th', { style: headCell }, '会话'), h('th', { style: headCell }, TEXT.size), h('th', { style: headCell }, TEXT.lastActive), h('th', { style: headCell }))),
                    h(
                      'tbody',
                      {},
                      trash.map((t) =>
                        h(
                          'tr',
                          { key: t.entry, style: { borderBottom: '1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,0.12))' } },
                          cell(h('span', { style: { fontFamily: 'monospace', fontSize: '0.9em' } }, t.entry)),
                          cell(String(t.sessions)),
                          cell(bytes(t.sizeBytes)),
                          cell(when(t.createdAt)),
                          cell(
                            h(
                              'span',
                              { style: { display: 'flex', gap: 6 } },
                              h('button', { type: 'button', style: button(), disabled: busy, onClick: () => run(() => post('/cleanup/trash/restore', { entry: t.entry })) }, TEXT.restore),
                              h(
                                'button',
                                {
                                  type: 'button',
                                  style: button('danger'),
                                  disabled: busy,
                                  onClick: () => {
                                    if (window.confirm(TEXT.purgeConfirm)) run(() => post('/cleanup/trash/purge', { entry: t.entry }));
                                  },
                                },
                                TEXT.purge,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
          ),
          tab === 'trash' && retention
            ? h('div', { style: hintStyle }, retentionText(retention))
            : null,
          h(
            'div',
            { style: foot },
            tab === 'trash' && trash.length
              ? h(
                  'button',
                  {
                    type: 'button',
                    style: button('danger'),
                    disabled: busy,
                    onClick: () => {
                      if (window.confirm(TEXT.purgeConfirm)) run(() => post('/cleanup/trash/purge', { all: true }));
                    },
                  },
                  TEXT.purgeAll,
                )
              : null,
            h('button', { type: 'button', style: button(), onClick: reload, disabled: busy }, busy ? TEXT.loading : '刷新'),
            h('button', { type: 'button', style: button('primary'), onClick: onClose }, '关闭'),
          ),
        ),
      );
    }

    // --- menu row ---------------------------------------------------------
