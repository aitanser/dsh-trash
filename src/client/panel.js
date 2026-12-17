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

      // 分页：每页 100 条。服务端只对当前页读血缘，403 个会话从 875 ms 降到约 120 ms。
      const PAGE_SIZE = 100;
      const [page, setPage] = React.useState(0);
      const [usage, setUsage] = React.useState(null);

      /** 按需统计 token：传一批 id，结果并进 usage。 */
      const loadUsage = React.useCallback((ids) => {
        if (!ids || !ids.length) return;
        setBusy(true);
        post('/cleanup/usage', { ids })
          .then((payload) => {
            setUsage((prev) => ({ ...(prev || {}), ...(payload.usage || {}) }));
          })
          .catch((cause) => setError(cause.message))
          .finally(() => setBusy(false));
      }, []);

      /** 清空整个工作区：先 dryRun 预览，确认后带 force 再执行。 */
      const clearWorkspace = React.useCallback(
        (key) => {
          setBusy(true);
          post('/cleanup/workspace/clear', { key })
            .then((preview) => {
              const total = preview.total || 0;
              const freed = preview.freedBytes || 0;
              if (!total) {
                setBusy(false);
                window.alert(`该工作区没有可删除的会话（共 ${total} 个）。`);
                return;
              }
              const ok = window.confirm(
                `即将删除工作区「${key}」下的 ${total} 个会话，释放约 ${bytes(freed)}。\n\n` +
                  '删除前每个会话都会备份到回收站，可在「回收站」页签还原。确定继续？',
              );
              if (!ok) {
                setBusy(false);
                return;
              }
              return post('/cleanup/workspace/clear', { key, force: true }).then((result) => {
                window.alert(
                  `已删除 ${result.deleted || 0} 个会话，释放 ${bytes(result.freedBytes || 0)}。` +
                    (result.failed && result.failed.length ? `\n失败 ${result.failed.length} 个。` : ''),
                );
                reload();
              });
            })
            .catch((cause) => {
              setError(cause.message);
              setBusy(false);
            });
        },
        [reload],
      );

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

      const goPage = React.useCallback(
        (next) => {
          setPage(next);
          reload(next);
        },
        [reload],
      );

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
      const deferred = (state && state.deferred) || [];
      const deferredRun = (state && state.deferredRun) || null;
      const audit = (state && state.audit) || [];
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
       * 只用来加视觉标记——`parentSessionId` 是单向引用，父级可能已被删除，
       * 所以不画树，只标出「这是分支会话」。
       */
      const childIds = React.useMemo(() => {
        const set = new Set();
        for (const row of sessions) if (row.parentSessionId) set.add(row.id);
        return set;
      }, [sessions]);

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
              h(
                'button',
                { type: 'button', style: button(tab === 'deferred' ? 'danger' : ''), onClick: () => setTab('deferred') },
                TEXT.deferredTab + (deferred.length ? ` (${deferred.length})` : ''),
              ),
              h(
                'button',
                { type: 'button', style: button(tab === 'audit' ? 'danger' : ''), onClick: () => setTab('audit') },
                TEXT.auditTab,
              ),
              h(
                'button',
                { type: 'button', style: button(tab === 'overview' ? 'danger' : ''), onClick: () => setTab('overview') },
                TEXT.overviewTab,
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
                                title: (s.parentSessionId
                                  ? `分支会话，父级 ${s.parentSessionId}${sessions.some((x) => x.id === s.parentSessionId) ? '' : '（已删除）'}\n`
                                  : '') + (s.title ? `${s.title}\n${s.id}` : s.id),
                                style: {
                                  display: 'inline-block',
                                  maxWidth: '320px',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  verticalAlign: 'bottom',
                                },
                              },
                              childIds.has(s.id)
                                ? h('span', { key: 'mark', style: { opacity: 0.5, marginRight: 4 } }, '└')
                                : null,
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
            tab === 'deferred' ? renderDeferred(deferred, deferredRun, run, busy) : null,
            tab === 'audit' ? renderAudit(audit) : null,
            tab === 'overview' ? renderOverview(summary, sessions, trash, health, lock, usage, loadUsage, clearWorkspace, busy) : null,
            tab === 'sessions' && pageCount > 1
              ? h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, fontSize: '0.9em' } },
                  h('button', { type: 'button', style: button(), disabled: busy || page === 0, onClick: () => goPage(page - 1) }, '上一页'),
                  h('span', { style: { opacity: 0.75 } }, `第 ${page + 1} / ${pageCount} 页 · 共 ${pageInfo.total} 个会话`),
                  h('button', { type: 'button', style: button(), disabled: busy || page >= pageCount - 1, onClick: () => goPage(page + 1) }, '下一页'),
                )
              : null,
            h('button', { type: 'button', style: button(), onClick: () => reload(), disabled: busy }, busy ? TEXT.loading : '刷新'),
            h('button', { type: 'button', style: button('primary'), onClick: onClose }, '关闭'),
          ),
        ),
      );
    }

    /* ---------- 三个新页签 ---------- */

    function renderDeferred(rows, runInfo, run, busy) {
      if (!rows.length) return h('div', { style: { opacity: 0.65 } }, TEXT.deferredEmpty);
      const failed = runInfo && runInfo.failed ? runInfo.failed.length : 0;
      return h(
        'div',
        {},
        runInfo && (runInfo.tried || failed)
          ? h(
              'div',
              { style: { fontSize: '0.9em', opacity: 0.75, marginBottom: 10 } },
              `本次尝试 ${runInfo.tried} 项，成功 ${runInfo.succeeded} 项，仍排队 ${runInfo.remained} 项` +
                (failed ? `，失败 ${failed} 项` : ''),
            )
          : null,
        h(
          'div',
          { style: { display: 'flex', gap: 8, marginBottom: 10 } },
          h('button', { type: 'button', style: button(), disabled: busy, onClick: () => run(() => post('/cleanup/deferred/run', {})) }, TEXT.deferredRetry),
          h('button', { type: 'button', style: button('danger'), disabled: busy, onClick: () => run(() => post('/cleanup/deferred/drop', { all: true })) }, TEXT.deferredDropAll),
        ),
        h(
          'table',
          { style: grid },
          h('thead', {}, h('tr', {}, h('th', { style: headCell }, '会话'), h('th', { style: headCell }, '原因'), h('th', { style: headCell }, '入队时间'), h('th', { style: headCell }, ''))),
          h(
            'tbody',
            {},
            rows.map((d) =>
              h(
                'tr',
                { key: d.id, style: { borderBottom: '1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,0.12))' } },
                cell(d.title || d.id.slice(0, 8)),
                cell(
                  (d.stuck ? TEXT.deferredStuck + '：' : '') + (d.lastError || d.reason || '—'),
                  { style: { fontSize: '0.9em', opacity: 0.8, maxWidth: 260 } },
                ),
                cell(when(d.enqueuedAt), { style: { fontSize: '0.9em', opacity: 0.8 } }),
                cell(
                  h(
                    'button',
                    { type: 'button', style: button('danger'), disabled: busy, onClick: () => run(() => post('/cleanup/deferred/drop', { id: d.id })) },
                    TEXT.deferredDrop,
                  ),
                ),
              ),
            ),
          ),
        ),
      );
    }

    function renderAudit(rows) {
      if (!rows.length) return h('div', { style: { opacity: 0.65 } }, TEXT.auditEmpty);
      return h(
        'table',
        { style: grid },
        h('thead', {}, h('tr', {}, h('th', { style: headCell }, TEXT.auditWhen), h('th', { style: headCell }, TEXT.auditAction), h('th', { style: headCell }, TEXT.auditTarget), h('th', { style: headCell }, TEXT.auditResult), h('th', { style: headCell }, TEXT.auditBackup))),
        h(
          'tbody',
          {},
          rows.map((a, i) =>
            h(
              'tr',
              { key: a.at + ':' + i, style: { borderBottom: '1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,0.12))' } },
              cell(when(a.at), { style: { fontSize: '0.9em', opacity: 0.85 } }),
              cell(a.action || '—'),
              cell(a.title || (a.id || '').slice(0, 8), { style: { maxWidth: 240 } }),
              cell(a.ok ? '成功' : '失败：' + (a.error || ''), { style: { color: a.ok ? undefined : 'var(--dsw-alias-text-danger, #d14343)', fontSize: '0.9em' } }),
              cell(a.backup ? (a.backupSha ? a.backup + ' (' + a.backupSha.slice(0, 8) + ')' : a.backup) : '—', { style: { fontFamily: 'monospace', fontSize: '0.9em', opacity: 0.85 } }),
            ),
          ),
        ),
      );
    }

    function renderOverview(summary, sessions, trash, health, lock, usage, onLoadUsage, onClearWorkspace, busy) {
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
      const rows = Object.keys(byWorkspace).sort((a, b) => byWorkspace[b].bytes - byWorkspace[a].bytes);
      const usageLoaded = usage ? Object.keys(usage).length : 0;

      return h(
        'div',
        {},
        h(
          'div',
          { style: { display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 14, fontSize: '0.95em' } },
          h('span', {}, `${TEXT.overviewSessions}: ${summary.sessionCount}`),
          h('span', {}, `${TEXT.overviewBytes}: ${bytes(summary.sessionBytes)}${summary.sessionBytesScope === 'page' ? '（当前页）' : ''}`),
          h('span', {}, `${TEXT.trashTab}: ${summary.trashCount} 份 / ${summary.trashSessions} 个会话 / ${bytes(summary.trashBytes)}`),
          h('span', {}, `${TEXT.overviewHealth}: ${health && health.ok ? '正常' : '异常'}`),
          h('span', {}, `${TEXT.overviewLock}: ${lock && lock.held ? TEXT.overviewLockHeld : TEXT.overviewLockFree}`),
        ),
        health && health.ok === false
          ? h('div', { style: { color: 'var(--dsw-alias-text-danger, #d14343)', marginBottom: 10, fontSize: '0.9em' } }, '磁盘布局与预期不符：' + (health.issues || []).join('；'))
          : null,
        h(
          'div',
          { style: { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 } },
          h(
            'button',
            { type: 'button', style: button(), disabled: busy || !onLoadUsage, onClick: () => onLoadUsage && onLoadUsage(sessions.map((s) => s.id)) },
            usageLoaded ? `已统计 ${usageLoaded} 个会话的 token，重新统计` : '统计当前页 token',
          ),
          h('span', { style: { fontSize: '0.85em', opacity: 0.65 } }, '按需统计：扫会话日志较慢，不自动做'),
        ),
        h(
          'table',
          { style: grid },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', { style: headCell }, TEXT.overviewWorkspaces),
              h('th', { style: headCell }, TEXT.overviewSessions),
              h('th', { style: headCell }, TEXT.overviewBytes),
              h('th', { style: headCell }, 'Token'),
              h('th', { style: headCell }, TEXT.overviewLastActive),
              h('th', { style: headCell }, ''),
            ),
          ),
          h(
            'tbody',
            {},
            rows.map((k) =>
              h(
                'tr',
                { key: k, style: { borderBottom: '1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,0.12))' } },
                cell(k, { style: { fontFamily: 'monospace', fontSize: '0.85em', maxWidth: 300 } }),
                cell(String(byWorkspace[k].count)),
                cell(bytes(byWorkspace[k].bytes)),
                cell(
                  byWorkspace[k].loaded
                    ? byWorkspace[k].tokens.toLocaleString('zh')
                    : '—',
                  { style: { fontSize: '0.9em', opacity: byWorkspace[k].loaded ? 1 : 0.5 } },
                ),
                cell(when(byWorkspace[k].last), { style: { fontSize: '0.9em', opacity: 0.85 } }),
                cell(
                  h(
                    'button',
                    {
                      type: 'button',
                      style: button('danger'),
                      disabled: busy || !onClearWorkspace,
                      title: '先预览，再确认删除整个工作区的会话',
                      onClick: () => onClearWorkspace && onClearWorkspace(k),
                    },
                    '清空工作区',
                  ),
                ),
              ),
            ),
          ),
        ),
      );
    }

    // --- menu row ---------------------------------------------------------
