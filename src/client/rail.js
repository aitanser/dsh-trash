    /* ---------- 左栏入口 ---------- */

    /**
     * 左栏与中央列共用的面板 id。
     *
     * 两侧必须同名：`sidebar.panellist` 的每一个 id 都「指向」`main` 里同 key 的面板，
     * 这是 SlotCore 的约定（catalog：'Each list id addresses the matching main panel'）。
     * 写错这里不会报错，只是点了图标中央列不变 —— 静默失效。
     */
    const PANEL_ID = 'dsh-trash';

    /**
     * 左栏图标。owner 传 `{ size, active }`：
     *  - `size`   —— 请求的方形边长（像素）。折叠与展开两种 rail 不同，不能写死。
     *  - `active` —— 该面板是否正显示在中央列。
     */
    function TrashRailIcon(props) {
      const size = (props && props.size) || 20;
      const active = Boolean(props && props.active);
      return h('span', { style: { display: 'flex', color: active ? T.text : 'currentColor' } }, h(TrashIcon, { size }));
    }
