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