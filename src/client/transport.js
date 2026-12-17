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
