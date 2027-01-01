    const TEXT = {
      // 头部
      panelTitle: '会话清理',
      panelSubtitle: '删除会话、还原备份、清理延后队列。删除会先备份到回收站。',

      // 页签
      sessionsTab: '会话',
      trashTab: '回收站',
      deferredTab: '待删',
      auditTab: '记录',
      overviewTab: '总览',

      // 通用动作
      refresh: '刷新',
      openFolder: '打开目录',
      close: '关闭',
      cancel: '取消',
      confirm: '删除',
      loading: '读取中…',
      failed: '失败',

      // 会话页
      searchHint: '搜索标题或 ID',
      sortRecent: '按最近活动',
      sortSize: '按体积',
      sortTitle: '按标题',
      noMatch: '没有匹配的会话',
      empty: '没有会话',
      size: '体积',
      lastActive: '最后活动',
      files: '文件',
      selected: '已选',
      pickEmpty: '选中空会话',
      deleteSelected: '删除所选',
      exportSelected: '导出所选',
      noExport: '所选会话都没有可导出的日志',
      bulkConfirm: '将删除 {} 个会话且无法撤销（回收站里可还原）。确定继续？',
      healthWarn: '磁盘布局与预期不符，删除已被禁用：',
      menu: '删除会话',

      // 回收站页
      emptyTrash: '回收站是空的',
      restore: '还原',
      purge: '彻底删除',
      purgeAll: '清空回收站',
      purgeConfirm: '彻底删除后无法恢复，确定？',
      retentionOn: '回收站保留 {} 天，超期备份会在启动或打开本页时自动清理。',
      retentionOff: '回收站设为永久保留。',
      retentionSwept: '本次已清理 {} 份过期备份。',

      // 待删页
      deferredEmpty: '没有待删的会话。删除正在运行的会话时，它会排到这里，等空闲后自动重试。',
      deferredHint: '队列在打开本页时自动重试一轮；重试 5 次仍失败的会标记为「已重试多次」。',
      deferredRetry: '立即重试',
      deferredDrop: '放弃',
      deferredDropAll: '清空队列',
      deferredStuck: '已重试多次',
      deferredDone: '本次尝试 {} 项，成功 {} 项，仍排队 {} 项',

      // 记录页
      auditEmpty: '还没有操作记录。每次删除、还原、彻底删除都会写一条。',
      auditWhen: '时间',
      auditAction: '动作',
      auditTarget: '对象',
      auditResult: '结果',
      auditBackup: '备份',
      auditOk: '成功',

      // 总览页
      overviewWorkspaces: '工作区',
      overviewSessions: '会话数',
      overviewBytes: '占用',
      overviewLastActive: '最后活动',
      overviewHealth: '磁盘布局',
      overviewLock: '操作锁',
      overviewLockFree: '空闲',
      overviewLockHeld: '被占用',
      overviewHealthy: '正常',
      overviewBroken: '异常',
      overviewBackend: '删除方式',
      overviewBackendOfficial: '官方 API',
      overviewBackendLegacy: '内置删除',
      backendOfficialHint: '连带子代理、侧边对话与定时任务一起删，并清理宿主登记',
      backendLegacyHint: '只删会话目录；宿主升级到 0.4.0-alpha.2 起会自动改用官方 API',
      overviewTrash: '回收站',
      overviewUsage: '统计当前页 token',
      overviewUsageDone: '重新统计 token（已统计 {} 个）',
      overviewUsageHint: '按需统计：读会话日志较慢，不自动做。',
      overviewClear: '清空工作区',
      overviewClearTitle: '先预览，再确认删除整个工作区的会话',
      overviewUsageMissing: '—',

      // 对话框
      confirmTitle: '删除会话',
      backup: '删除前备份到回收站',
      export: '同时导出一份 Markdown',
      statUnavailable: '（统计不可用，仍可删除）',
      drillHint:
        '还没演练过还原。建议先删一个测试会话，再去「会话清理 → 回收站」点还原，确认能找回来——第一次真删之前先验证一遍。',
      keepBackupHint: '不备份就是彻底删除，无法还原。',

      // 提示
      deletedToast: '已删除 1 个会话，可在回收站还原。',
      deletedManyToast: '已删除 {} 个会话，可在回收站还原。',
      deletedNoBackupToast: '已删除 1 个会话（未备份，无法还原）。',
      restoredToast: '已还原 {} 个会话。',
      restoreNoneToast: '没有可还原的会话：目标已存在或备份为空。',
      purgedToast: '已彻底删除 {} 份备份。',
      clearedToast: '已清空工作区：删除 {} 个会话。',
      addedToQueueToast: '该会话仍在运行，已排入延后队列。',
      exportEmpty: '没有可导出的内容。',

      // 设置页（只有开关：面板本体在左栏）
      settings: '会话清理',
      settingsHint: '管理面板在左侧栏，这里只放开关键设置。',
      settingsBackup: '删除前备份到回收站',
      settingsBackupHint: '关掉后删除即彻底删除，回收站里没有还原的依据。',
      settingsRetention: '回收站保留',
      settingsRetentionHint: '超期的备份会在启动或打开面板时自动清理。',
      settingsForever: '永久',
      settingsSaved: '已保存',
      settingsPanel: '打开管理面板',
    };
