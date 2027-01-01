    /**
     * 单个会话的删除确认框（从会话右键菜单进入）。
     *
     * 两处关键行为：
     * 1. 成功删除后**不刷新整页**。以前这里写的是 `window.location.reload()`，
     *    用户看到的就是「删完页面白一下、回到启动状态」——那既丢掉了正在编辑的
     *    输入，也让侧栏迟迟不更新显得像没生效。现在改为由宿主推送
     *    `api-session/removed`，界面自己把行去掉。
     * 2. 成功与否都给一条明确提示：删除不会静默结束。
     */
    function ConfirmDialog(props) {
      const { sessionId, title, onClose, onDeleted } = props;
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
          const result = await post('/cleanup/session/delete', {
            id: sessionId,
            backup,
            export: exportMd,
          });
          // 202 + deferred：会话在忙，进了延后队列。这不是失败，也不是删完了，
          // 用中性提示说清「进队列了」，别弹「已删除」也别弹红框。
          if (result && result.deferred) {
            toast(result.message || TEXT.deferredToast, 'info');
            if (typeof onDeleted === 'function') onDeleted(result);
            onClose();
            return;
          }
          toast(backup ? TEXT.deletedToast : TEXT.deletedNoBackupToast, 'success');
          if (typeof onDeleted === 'function') onDeleted(result);
          onClose();
        } catch (cause) {
          setBusy(false);
          const message = cause.message || String(cause);
          setError(message);
          toast(message, 'danger');
        }
      };

      // 最近 5 分钟还在写入 = 宿主很可能仍持有写锁，删除会被拒并排队；先说清楚，别让人反复点。
      const recentActive = Boolean(stat && typeof stat.lastActive === 'number'
        && Date.now() - stat.lastActive < 5 * 60 * 1000);
      const rows = statsRows(stat);

      return h(
        'div',
        { style: overlay, onClick: (e) => e.target === e.currentTarget && !busy && onClose() },
        h(
          'div',
          { style: { ...sheet, width: 'min(520px, 100%)' } },
          h(
            'div',
            { style: { ...head, borderBottom: '1px solid ' + T.border } },
            h('span', { style: { color: T.danger, display: 'flex' } }, h(TrashIcon, { size: 18 })),
            h('div', { style: { flex: '1 1 auto', minWidth: 0 } },
              h('div', { style: { fontWeight: 600 } }, TEXT.confirmTitle),
              h(
                'div',
                {
                  title: (stat && stat.title) || title || sessionId,
                  style: {
                    fontSize: '0.85em',
                    color: T.dim,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  },
                },
                (stat && stat.title) || title || sessionId,
              ),
            ),
            h(Btn, { kind: 'ghost', size: 'sm', onClick: onClose, disabled: busy, title: TEXT.cancel }, h(CloseIcon, {})),
          ),
          h(
            'div',
            { style: bodyStyle },
            stat
              ? h(
                  'div',
                  {
                    style: {
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: 8,
                      marginBottom: 14,
                    },
                  },
                  rows.map((row) =>
                    h(
                      'div',
                      {
                        key: row.label,
                        style: {
                          padding: '8px 10px',
                          borderRadius: RADIUS.md,
                          background: T.layer2,
                          border: '1px solid ' + T.border,
                        },
                      },
                      h('div', { style: { fontSize: '0.8em', color: T.dim } }, row.label),
                      h('div', { style: { fontWeight: 600, marginTop: 2, wordBreak: 'break-all' } }, row.value),
                    ),
                  ),
                )
              : h('div', { style: { color: T.dim, marginBottom: 14 } }, statState === 'loading' ? TEXT.loading : TEXT.statUnavailable),
            h(
              'label',
              { style: { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, cursor: 'pointer' } },
              h('input', { type: 'checkbox', checked: backup, onChange: (e) => setBackup(e.target.checked) }),
              h('span', {}, TEXT.backup),
            ),
            !backup
              ? h('div', { style: { fontSize: '0.85em', color: T.danger, marginBottom: 8 } }, TEXT.keepBackupHint)
              : null,
            h(
              'label',
              { style: { display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' } },
              h('input', { type: 'checkbox', checked: exportMd, onChange: (e) => setExportMd(e.target.checked) }),
              h('span', {}, TEXT.export),
            ),
            recentActive && !busy ? h('div', { style: { marginTop: 14 } }, banner('warn', TEXT.activeHint)) : null,
            !drillDone && !busy ? h('div', { style: { marginTop: 14 } }, banner('warn', TEXT.drillHint)) : null,
            error ? h('div', { style: { marginTop: 14 } }, banner('danger', `${TEXT.failed}：${error}`)) : null,
          ),
          h(
            'div',
            { style: foot },
            h(Btn, { kind: 'ghost', onClick: onClose, disabled: busy }, TEXT.cancel),
            h(Btn, { kind: 'primary', onClick: submit, disabled: busy }, busy ? '…' : TEXT.confirm),
          ),
        ),
      );
    }

    /** 确认框里的三个统计格：体积 / 最后活动 / 文件数。 */
    function statsRows(stat) {
      if (!stat) return [];
      return [
        { label: TEXT.size, value: bytes(stat.sizeBytes) },
        { label: TEXT.lastActive, value: when(stat.lastActive) },
        { label: TEXT.files, value: String(stat.fileCount || 0) },
      ];
    }
