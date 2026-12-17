/**
 * dsh-trash — Client half.
 *
 * Two surfaces:
 *  1. A row in the Session context menu (`sidebar.workspaces.session.menu.item`)
 *     that opens a confirmation dialog showing size / last activity / file count.
 *  2. A row in Settings → General → Data management that opens the management
 *     panel: session list with batch selection, and the trash with restore/purge.
 *
 * The host supplies the data through `/cleanup/*`; this half never touches the
 * filesystem.
 */
window.__ModuleLoader__.load({
  id: 'dsh-trash',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const TEXT = {
      searchHint: '搜索标题或 ID',
      sortRecent: '按最近活动',
      sortSize: '按体积',
      sortTitle: '按标题',
      noMatch: '没有匹配的会话',
      exportSelected: '导出所选',
      noExport: '所选会话都没有可导出的日志',
      bulkConfirm: '将删除 {} 个会话且无法撤销（回收站里可还原）。确定继续？',
      healthWarn: '磁盘布局与预期不符，删除已被禁用：',
      pickEmpty: '选中空会话',
      menu: '删除会话',
      panelTitle: '会话清理',
      settings: '会话清理',
      settingsHint: '删除会话、清理回收站',
      confirmTitle: '删除会话',
      cancel: '取消',
      confirm: '删除',
      backup: '删除前备份到回收站',
      export: '同时导出一份 Markdown',
      sessionsTab: '会话',
      trashTab: '回收站',
      empty: '没有会话',
      emptyTrash: '回收站是空的',
      restore: '还原',
      purge: '彻底删除',
      purgeAll: '清空回收站',
      retentionOn: '回收站保留 {} 天，超期备份会在启动或打开本页时自动清理。',
      retentionOff: '回收站设为永久保留。',
      retentionSwept: '本次已清理 {} 份过期备份。',
      loading: '读取中…',
      statUnavailable: '（统计不可用，仍可删除）',
      drillHint:
        '还没演练过还原。建议先删一个测试会话，再去「会话清理 → 回收站」点还原，确认能找回来——第一次真删之前先验证一遍。',
      failed: '失败',
      selected: '已选',
      deleteSelected: '删除所选',
      purgeConfirm: '彻底删除后无法恢复，确定？',
      size: '体积',
      lastActive: '最后活动',
      files: '文件',
    deferredTab: '待删',
    auditTab: '记录',
    overviewTab: '总览',
    deferredEmpty: '没有待删的会话。删除正在运行的会话时，它会排到这里，等空闲后自动重试。',
    auditEmpty: '还没有操作记录。每次删除、还原、彻底删除都会写一条。',
    deferredRetry: '立即重试',
    deferredDrop: '放弃',
    deferredDropAll: '清空队列',
    deferredStuck: '已重试多次',
    auditAction: '动作',
    auditWhen: '时间',
    auditTarget: '对象',
    auditResult: '结果',
    auditBackup: '备份',
    overviewWorkspaces: '工作区',
    overviewSessions: '会话数',
    overviewBytes: '占用',
    overviewLastActive: '最后活动',
    overviewHealth: '磁盘布局',
    overviewLock: '操作锁',
    overviewLockFree: '空闲',
    overviewLockHeld: '被占用',
    };

    /** One line describing the trash retention policy plus any sweep just performed. */
    function retentionText(retention) {
      if (!retention) return '';
      if (!retention.days) return TEXT.retentionOff;
      const base = TEXT.retentionOn.replace('{}', String(retention.days));
      const swept = retention.purged && retention.purged.removed;
      return swept ? `${base}　${TEXT.retentionSwept.replace('{}', String(swept))}` : base;
    }

    const hintStyle = {
      padding: '6px 2px 0',
      fontSize: '0.9em',
      lineHeight: '1.6',
      opacity: 0.72,
    };

    // --- helpers ---------------------------------------------------------

    function bytes(n) {
      const v = Number(n) || 0;
      if (v >= 1024 ** 3) return `${(v / 1024 ** 3).toFixed(1)} GB`;
      if (v >= 1024 ** 2) return `${(v / 1024 ** 2).toFixed(1)} MB`;
      if (v >= 1024) return `${(v / 1024).toFixed(0)} KB`;
      return `${v} B`;
    }

    function when(ms) {
      if (!ms) return '—';
      const d = new Date(ms);
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    async function post(url, body) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body || {}),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.ok === false) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }
      return payload;
    }

    /**
     * 拉面板数据。
     *
     * 分页参数只影响会话列表：服务端只对当前页读取血缘，
     * 405 个会话从 875 ms 降到约 120 ms。
     */
    async function getState(options) {
      const opts = options || {};
      const qs = new URLSearchParams();
      if (opts.offset) qs.set('offset', String(opts.offset));
      if (opts.limit) qs.set('limit', String(opts.limit));
      const suffix = qs.toString() ? '?' + qs.toString() : '';
      const response = await fetch('/cleanup/state' + suffix, { credentials: 'same-origin' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.ok === false) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }
      return payload;
    }

    /** 只取一个会话的统计，避免确认框为它扫全库。drillDone 用于提示「先演练」。 */
    async function getSessionInfo(id) {
      const payload = await post('/cleanup/session/info', { id });
      return { session: payload.session || null, drillDone: Boolean(payload.drillDone) };
    }

    function readTarget(props) {
      const outer = props || {};
      const inner = outer.value && typeof outer.value === 'object' ? outer.value : outer;
      return {
        sessionId: typeof inner.sessionId === 'string' ? inner.sessionId : '',
        displayTitle: typeof inner.displayTitle === 'string' ? inner.displayTitle : '',
      };
    }

    // --- shared chrome ---------------------------------------------------

    const overlay = {
      position: 'fixed',
      inset: 0,
      zIndex: 2147483000,
      background: 'rgba(0,0,0,0.45)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px',
    };

    const sheet = {
      background: 'var(--dsw-alias-bg-primary, #ffffff)',
      color: 'var(--dsw-alias-text-primary, #1f1f1f)',
      borderRadius: '12px',
      boxShadow: '0 18px 60px rgba(0,0,0,0.28)',
      width: 'min(880px, 100%)',
      maxHeight: 'min(84vh, 760px)',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
    };

    const head = {
      padding: '16px 20px',
      borderBottom: '1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,0.2))',
      display: 'flex',
      alignItems: 'center',
      gap: '12px',
    };

    const bodyStyle = { padding: '16px 20px', overflow: 'auto', flex: '1 1 auto' };
    const foot = {
      padding: '12px 20px',
      borderTop: '1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,0.2))',
      display: 'flex',
      justifyContent: 'flex-end',
      gap: '8px',
    };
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
    function ConfirmDialog(props) {
      const { sessionId, title, onClose } = props;
      const [stat, setStat] = React.useState(null);
      const [statState, setStatState] = React.useState('loading');
      const [drillDone, setDrillDone] = React.useState(true);
      const [backup, setBackup] = React.useState(true);
      const [exportMd, setExportMd] = React.useState(false);
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState('');

      React.useEffect(() => {
        let alive = true;
        getSessionInfo(sessionId)
          .then((info) => {
            if (!alive) return;
            setStat(info.session);
            setDrillDone(info.drillDone);
            setStatState('ready');
          })
          .catch((cause) => {
            // 失败也必须结束「读取中」，否则界面会永远卡住且看不出原因。
            if (!alive) return;
            setStatState('failed');
            setError(cause.message);
          });
        return () => {
          alive = false;
        };
      }, [sessionId]);

      const submit = async () => {
        setBusy(true);
        setError('');
        try {
          await post('/cleanup/session/delete', { id: sessionId, backup, export: exportMd });
          window.location.reload();
        } catch (cause) {
          setBusy(false);
          setError(cause.message);
        }
      };

      return h(
        'div',
        { style: overlay, onClick: (e) => e.target === e.currentTarget && onClose() },
        h(
          'div',
          { style: { ...sheet, width: 'min(520px, 100%)' } },
          h('div', { style: head }, h(TrashIcon, {}), h('strong', {}, TEXT.confirmTitle)),
          h(
            'div',
            { style: bodyStyle },
            h('div', { style: { marginBottom: 12 } }, (stat && stat.title) || title || sessionId),
            stat
              ? h(
                  'ul',
                  { style: { margin: '0 0 14px', paddingLeft: 18, color: 'var(--dsw-alias-text-secondary, #666)' } },
                  h('li', {}, `${TEXT.size}: ${bytes(stat.sizeBytes)}`),
                  h('li', {}, `${TEXT.lastActive}: ${when(stat.lastActive)}`),
                  h('li', {}, `${TEXT.files}: ${stat.fileCount}`),
                )
              : h(
                  'div',
                  { style: { opacity: 0.6, marginBottom: 14 } },
                  statState === 'loading' ? TEXT.loading : TEXT.statUnavailable,
                ),
            h(
              'label',
              { style: { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 } },
              h('input', { type: 'checkbox', checked: backup, onChange: (e) => setBackup(e.target.checked) }),
              h('span', {}, TEXT.backup),
            ),
            h(
              'label',
              { style: { display: 'flex', gap: 8, alignItems: 'center' } },
              h('input', { type: 'checkbox', checked: exportMd, onChange: (e) => setExportMd(e.target.checked) }),
              h('span', {}, TEXT.export),
            ),
            !drillDone && !busy
              ? h(
                  'div',
                  {
                    style: {
                      marginTop: 12,
                      padding: '8px 10px',
                      borderRadius: 6,
                      lineHeight: 1.5,
                      background: 'var(--dsw-alias-bg-warning, rgba(224,160,32,0.14))',
                      color: 'var(--dsw-alias-text-warning, #8a6100)',
                    },
                  },
                  TEXT.drillHint,
                )
              : null,
            error ? h('div', { style: { color: 'var(--dsw-alias-text-danger, #d14343)', marginTop: 12 } }, `${TEXT.failed}: ${error}`) : null,
          ),
          h(
            'div',
            { style: foot },
            h('button', { type: 'button', style: button(), onClick: onClose, disabled: busy }, TEXT.cancel),
            h('button', { type: 'button', style: button('primary'), onClick: submit, disabled: busy }, busy ? '…' : TEXT.confirm),
          ),
        ),
      );
    }

    // --- management panel -------------------------------------------------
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

