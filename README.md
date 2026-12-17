# 会话清理（dsh-cleanup）

> Delete DeepSeek Harness sessions properly — backup-first trash, batch cleanup, Markdown export.

DSH 只能**归档**会话，没有任何东西把它们从磁盘上删掉，于是 `~/.dsh/sessions` 只增不减。这个插件给会话右键菜单补上真正的删除，并配一个回收站管理面板。

## 为什么需要它

| 官方做法 | 结果 |
|---|---|
| 归档会话 | 从列表里隐藏，**目录还在磁盘上** |
| 清空本地文件 | 把所有会话一起清掉，没法只删一个 |

时间一长，几百个测试会话、放弃的实验、点开又关掉的空白对话全堆在 `~/.dsh/sessions` 里。插件补的是中间那一档：**能挑着删，而且删之前先备份**。

## 功能

| 功能 | 说明 |
|---|---|
| **右键删除** | 右键任意会话 → 「删除会话」。删除前先备份，不做静默删除 |
| **自定义确认框** | 显示该会话的体积、文件数、最后活动时间，带两个勾选项 |
| **回收站** | 每次删除先复制到 `~/.dsh/session-trash/<时间戳>/`，可在面板里还原或彻底删除 |
| **批量删除** | 面板里勾选多条一次删（单次上限 200） |
| **Markdown 导出** | 可选把会话日志解压成 `<id>.md` 一起存进备份 |
| **回收站过期** | 超过 `trashRetentionDays` 天的备份自动清理（默认 30 天，`0` 表示永久保留） |
| **搜索与排序** | 按标题/ID 过滤，按最近活动、体积或标题排序 |
| **空会话快捷筛选** | 一键勾选「小于 100 KB 且 7 天无活动」的会话 |
| **结构探测** | 磁盘布局不符合预期时**拒绝所有删除操作**，只允许读 |
| **操作日志** | 每一步写入 `~/.dsh/dsh-cleanup/dsh-cleanup.log`（超 1 MB 自动轮转） |

## 安装

```
插件页 → 添加插件 → 输入 dsh-cleanup → 安装 → 立即启用
```

或直接在 profile 的 `package.json` 里把包名加入 `dsh.profile.bundles`。

**装完必须重启 DSH**——host 半（`index.js`）负责注册 HTTP 路由，不参与前端热更新。只刷新页面会出现"菜单在、点了没反应"的假象。

## 使用

**删除单个会话**：右键会话 → 「删除会话」→ 确认框里核对体积与时间 → 勾选「删除前备份到回收站」（默认已勾）→ 删除。

**批量清理**：设置 → 通用设置 → 数据管理 → 「会话清理」→ 打开面板。

- 「会话」页签：搜索、排序、勾选，「选中空会话」按钮可快速挑出小会话
- 「回收站」页签：查看每份备份的会话数、体积、时间，可还原或彻底删除

## 磁盘上发生了什么

```
~/.dsh/sessions/<工作区编码>/<会话id>/session.v4.jsonl.zstd    ← 被删除
~/.dsh/storages/session_projcache/sessions/session-<id>.json   ← 被删除
~/.dsh/session-trash/<时间戳>/<工作区编码>/<会话id>/            ← 备份在这里
~/.dsh/dsh-cleanup/dsh-cleanup.log                                        ← 操作日志
```

回收站备份保留**完整的原始目录**，直接复制回去就能手工还原。

## 配置

```yaml
- id: cleanup
  name: dsh-cleanup
  config:
    trashRetentionDays: 30   # 0 = 永久保留，负数按 0 处理
    trashAutoPurge: true     # false 只关自动清理，手动清空仍可用
```

自动清理有两个时机：插件激活后 15 秒执行一次（`setTimeout` + `unref`，不阻塞启动），以及每次读取面板数据之前。

## 安全设计

删除不可逆，所以这里做了六道约束：

- 路由**只接受会话 id，不接受任何路径**；id 必须匹配 `^[A-Za-z0-9_-]{8,64}$`
- 所有路由 `auth: 'required'`，只有 owner peer 能调用
- 备份的字节数与源比对，不一致就**中止删除**，原数据不动
- 备份目录名严格校验，防路径注入
- 60 秒内有写入的会话被拒绝删除（`可能正在运行`）——**这是启发式判断**，DSH 不暴露活跃会话列表
- 磁盘布局探测失败时，所有删除操作被拒绝，只保留只读能力
- **首次使用会提示先做还原演练**：在你成功从回收站还原过一份备份之前，删除确认框会显示一条提示，建议先拿测试会话走一遍「删除 → 还原」，确认找得回来

还原时如果目标已存在，**跳过并报告**，不覆盖。

## 已知限制

| 限制 | 说明 |
|---|---|
| **依赖未公开的磁盘布局** | `~/.dsh/sessions` 与投影缓存都不是公开 API，DSH 升级可能改动。已加结构探测做防御，但仍应视为版本耦合 |
| 活跃检测是启发式 | 60 秒内无写入就认为空闲。正在运行但恰好静默的会话仍可能被删 |
| 刷新靠重载页面 | 未做增量投影更新 |
| Markdown 导出依赖 zstd | `session.v4.jsonl.zstd` 解压失败时只保留原始备份 |
| 过期判断依赖目录名时间戳 | 系统时钟回拨会算错 |
| 仅测试于 Windows | macOS / Linux 未验证 |

## 版本支持

在 **DSH `0.3.0-rc.2` 与 `0.3.0-rc.3`** 上开发和实测。

`package.json` 里的 `engines.dsh` 范围是 `>=0.2.0-rc.1 <0.5.0`。

**下限 `0.2.0-rc.1` 的依据**——本插件的三个依赖都在这一版齐备：

| 依赖 | 具备时间 | 怎么确认的 |
|---|---|---|
| 会话菜单 slot `sidebar.workspaces.session.menu.item` | **`0.2.0-rc.1` 起** | 逐版本 grep `dsh-client-ui-workspace` 的 `client.js`：`0.0.1-rc.1` / `0.1.0-rc.2` / `0.1.0-rc.7` 全都没有，`0.2.0-rc.1` 起有 |
| `session.*.jsonl.zstd` 持久化 | **`0.2.0-rc.1` 起** | grep `dsh-session-persistence-jsonl`：`0.2.0-rc.1` 起代码里就有 `zstd` 与 `jsonl` |
| `ctx.webServer.register()` | DSH 核心服务 | 同期已有 |

**实测范围与声明范围不同**：只在 `0.3.0-rc.2`/`rc.3` 上真跑过；`0.2.x` 依赖齐备但未实测，`0.4.x` 未测。其它版本遇到问题请开 issue 并附 `~/.dsh/dsh-cleanup/dsh-cleanup.log`。

**上限 `<0.5.0` 是刻意的**：不是嫌兼容麻烦，是给自己一个重新审查的触发点。DSH 大改磁盘布局时，**装不上比装上了删错东西安全**。

## 开发

```
dsh-cleanup/
├── index.js            host 半：7 条 HTTP 路由、备份与删除、结构探测
├── client.js           client 半：右键菜单、确认框、管理面板
├── cordis.patch.yml    bundle 补丁，插入一行
├── assets/             图标与截图
└── docs/DETAIL.md      详情页文档
```

改 `client.js` 刷新页面即可；改 `index.js` 必须重启。

## 许可

Apache-2.0 —— 见 [LICENSE](./LICENSE)。

可以自由使用、修改、分发、闭源商用，只需保留版权声明与许可声明。协议同时含专利授权与商标限制：使用者不会因本插件卷入专利纠纷，也不能借用作者名义作背书。

**免责声明**：本插件执行的是**不可逆的会话删除**。作者不对数据丢失承担任何责任。使用前请确认「删除前备份到回收站」保持勾选（默认开启），并在重要环境先行验证还原流程。

---

## English summary

DSH can archive a session but cannot delete one, so `~/.dsh/sessions` grows forever. This plugin adds real deletion to the session context menu: every removal is copied to `~/.dsh/session-trash` first, batch cleanup and Markdown export are available from a management panel, and the on-disk layout is probed before any destructive operation.

Requires a DSH restart after installation (the host half registers HTTP routes). Tested on Windows only. Licensed under Apache-2.0. No warranty: session deletion is irreversible — keep the backup option on.
