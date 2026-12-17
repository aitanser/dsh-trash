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
