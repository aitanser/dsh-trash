    /**
     * 官方后端的缓存。菜单每次右键都会重渲染，不该每次都打一次接口；
     * 但也不能缓存「失败」——宿主升级后要能自己恢复。
     */
    let backendCache = null;
    let backendRequest = null;
    function loadBackend() {
      if (backendCache) return Promise.resolve(backendCache);
      if (backendRequest) return backendRequest;
      backendRequest = getBackend()
        .then((info) => {
          backendCache = info;
          return info;
        })
        .catch(() => null)
        .finally(() => {
          backendRequest = null;
        });
      return backendRequest;
    }

    /**
     * 会话右键菜单里的一行「删除会话」。
     *
     * 颜色与官方菜单行一致：默认跟随主文字色，hover 时变错误色并铺一层浅底。
     *
     * 官方从 0.4.1-alpha.2 起自带「删除」菜单项，那时这一行必须让位，
     * 否则同一个菜单里会并排出现两个删除入口——用户点哪个都会生效，
     * 但两个确认框说的备份策略不一样，是最容易被当成 bug 的形态。
     */
    function MenuRow(props) {
      const { sessionId, displayTitle } = readTarget(props);
      const [hovered, hover] = useHover();
      const [open, setOpen] = React.useState(false);
      const [officialUi, setOfficialUi] = React.useState(
        backendCache ? backendCache.hasOfficialUi === true : false,
      );
      React.useEffect(() => {
        if (backendCache) return undefined;
        let alive = true;
        loadBackend().then((info) => {
          if (alive && info) setOfficialUi(info.hasOfficialUi === true);
        });
        return () => {
          alive = false;
        };
      }, []);
      if (officialUi) return null;
      if (!sessionId) return null;
      return h(
        React.Fragment,
        {},
        h(
          'button',
          {
            type: 'button',
            role: 'menuitem',
            ...hover,
            onClick: (e) => {
              e.preventDefault();
              e.stopPropagation();
              setOpen(true);
            },
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              width: '100%',
              boxSizing: 'border-box',
              padding: '6px 12px',
              border: 0,
              borderRadius: RADIUS.sm,
              background: hovered ? 'color-mix(in srgb, ' + T.danger + ' 10%, transparent)' : 'transparent',
              color: hovered ? T.danger : T.text,
              cursor: 'pointer',
              font: 'inherit',
              fontSize: '1em',
              lineHeight: '1.5',
              textAlign: 'left',
              transition: 'background-color .12s ease, color .12s ease',
            },
          },
          h(TrashIcon, { size: 14 }),
          h(
            'span',
            { style: { flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
            TEXT.menu,
          ),
        ),
        open ? h(ConfirmDialog, { sessionId, title: displayTitle, onClose: () => setOpen(false) }) : null,
      );
    }
