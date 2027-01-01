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
