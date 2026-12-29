# 会话清理（dsh-trash）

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
| **删完即时消失** | 删除/还原成功后宿主推送 `api-session/removed` / `api-session/added`，侧栏当场更新，**不用刷新页面** |
| **操作有回执** | 每次删除、还原、清空都弹一条提示，并记进审计 |
| **延后队列** | 删正在运行的会话会被拒，自动排进队列，空闲后重试（面板「待删」页签） |
| **清空工作区** | 「总览」页签按工作区聚合，可先预览再清空整个工作区 |
| **审计轨迹** | 每次操作写一行 JSON 到 `~/.dsh/dsh-trash/audit.jsonl`，含备份的内容指纹 |
| **打开目录** | 面板头部可直接在文件管理器里打开会话目录、回收站、插件数据目录 |
| **Token 统计** | 「总览」里按需读取每页会话的 token 用量（默认不扫，避免卡顿） |
| **Markdown 导出** | 可选把会话日志解压成 `<id>.md` 一起存进备份 |
| **版本自检** | `GET /cleanup/version` 返回包内版本、内容指纹（`contentDigest`）与远端最新版本，用于核对实际装的是哪一份 |
| **回收站过期** | 超过 `trashRetentionDays` 天的备份自动清理（默认 30 天，`0` 表示永久保留） |
| **搜索与排序** | 按标题/ID 过滤，按最近活动、体积或标题排序 |
| **空会话快捷筛选** | 一键勾选「小于 100 KB 且 7 天无活动」的会话 |
| **结构探测** | 磁盘布局不符合预期时**拒绝所有删除操作**，只允许读 |
| **左栏入口** | 左侧栏一个图标直达管理面板（`sidebar.panellist` + `main`），像插件市场、计划任务那样 |
| **设置只留开关** | 设置 → 通用设置 → 数据管理里只剩开关：删除前备份、回收站保留天数；面板本体在左栏 |
| **操作日志** | 每一步写入 `~/.dsh/dsh-trash/dsh-trash.log`（超 1 MB 自动轮转） |

## 安装

```
插件页 → 添加插件 → 输入 dsh-trash → 安装 → 立即启用
```

或直接在 profile 的 `package.json` 里把包名加入 `dsh.profile.bundles`。

**装完必须重启 DSH**——host 半（`index.js`）负责注册 HTTP 路由，不参与前端热更新。只刷新页面会出现"菜单在、点了没反应"的假象。

### 插件页看不到它？

0.1.1 及更早的包把 `cordis.patch.yml` 里的 `name` 写成了裸名 `dsh-trash`，而包名是 `@aitanser/dsh-trash`。bundle 装配时按 `name` 去 `import`，解析不到入口，那一行就不激活——插件页没有它，左栏也没有回收站图标，启动日志里是：

```
dsh: warning: 1 entry did not activate
cleanup (dsh-trash): failed to import: ModuleNotFoundError: Cannot find package 'dsh-trash'
```

0.1.2 起 `name` 已改为 `@aitanser/dsh-trash`，从插件页重装即可。

**不要用 `node_modules` 里的别名或 junction 去凑这个名字。** 同一个包一旦有了两条路径，DSH 的包元信息校验会把 `icon.svg` 判成"不在包目录内"，插件页报红：

```
...\@aitanser\dsh-trash\icon.svg: icon must remain inside its package directory
```

改包本身，别改解析环境。

## 使用

**删除单个会话**：右键会话 → 「删除会话」→ 确认框里核对体积与时间 → 勾选「删除前备份到回收站」（默认已勾）→ 删除。删完侧栏那一行立刻消失，右下角出现一条提示——不需要刷新页面。

**管理面板**：左侧栏点回收站图标（与插件市场、计划任务同一排）。五个页签铺满中央列，表格自己滚动。

**设置**：设置 → 通用设置 → 数据管理只有两个开关 —— 「删除前备份到回收站」和「回收站保留天数」（7 / 30 / 90 / 永久）。改完立刻生效；「打开管理面板」直接跳去左栏那一页。

| 页签 | 能做什么 |
|---|---|
| 会话 | 搜索、排序、勾选；「选中空会话」快速挑出小会话；批量删除 / 导出 |
| 回收站 | 每份备份的会话数、体积、时间；还原或彻底删除；一键清空 |
| 待删 | 删正在运行的会话会被拒并排进这里，空闲后自动重试；也可手动重试或放弃 |
| 记录 | 最近 20 条操作审计：时间、动作、对象、结果、备份指纹 |
| 总览 | 按工作区聚合体积/会话数/token；可先预览再清空整个工作区 |

## 为什么删完不用刷新

DSH 的侧栏列表由浏览器端 store 持有，只在启动或 WebSocket 重连时整表重拉，之后靠 `api-session/*` 事件增量维护。删除会话目录不会自动产生事件，所以插件在删除成功后自己发一条：

```js
ctx.emit('api-session/removed', `session-${id}`)   // 删完：把行去掉
ctx.emit('api-session/added', { sessionId, updatedAt, cwd, running: false, blank: false, agentAvailable: false })  // 还原：把行加回来
```

这两个事件在 `@deepseek-ai/dsh-api-remotes` 的转发白名单里，转发器是对事件名做全局监听，**任何插件 emit 同名事件都会被送到前端**。注意 `SessionId` 在界面侧带 `session-` 前缀，插件内部的 id 是裸 UUID，漏了前缀就静默匹配不到任何一行。

## 磁盘上发生了什么

```
~/.dsh/sessions/<工作区编码>/<会话id>/session.v4.jsonl.zstd    ← 被删除
~/.dsh/storages/session_projcache/sessions/session-<id>.json   ← 被删除
~/.dsh/session-trash/<时间戳>/<工作区编码>/<会话id>/            ← 备份在这里
~/.dsh/dsh-trash/dsh-trash.log                                 ← 操作日志（排障用，超 1MB 轮转）
~/.dsh/dsh-trash/audit.jsonl                                   ← 审计（每次操作一行 JSON）
~/.dsh/dsh-trash/deferred.json                                 ← 延后队列
~/.dsh/dsh-trash/state.json                                    ← 演练标记 + 界面里改过的设置
```

回收站备份保留**完整的原始目录**，直接复制回去就能手工还原。

## 配置

```yaml
- id: cleanup
  name: dsh-trash
  config:
    trashRetentionDays: 30   # 0 = 永久保留，负数按 0 处理
    trashAutoPurge: true     # false 只关自动清理，手动清空仍可用
    backupBeforeDelete: true # false = 删除即彻底删除
```

这三个值只是**默认值**：设置页里改过之后，实际生效的写在 `~/.dsh/dsh-trash/state.json` 的 `settings` 里，优先于 config。改设置后保留天数立刻重算并清理一次过期备份。

自动清理还有两个时机：插件激活后 15 秒执行一次（`setTimeout` + `unref`，不阻塞启动），以及每次读取面板数据之前。

## 界面挂在哪

| 位置 | slot | 内容 |
|---|---|---|
| 左侧栏图标 | `sidebar.panellist`（`id: dsh-trash`） | 回收站图标 |
| 中央列面板 | `main`（`key: dsh-trash`） | 五页签管理面板，铺满、无卡片边框 |
| 会话右键菜单 | `sidebar.workspaces.session.menu.item` | 「删除会话」，就地删单个 |
| 设置页 | `settings.general.group.data.item` | 两个开关 + 「打开管理面板」 |

**左栏 id 与 main key 必须同名**——`sidebar.panellist` 的每个 id 都指向 `main` 里同 key 的面板，写错不会报错，只是点了图标中央列不变。

## 安全设计

删除不可逆，所以这里做了六道约束：

- 路由**只接受会话 id，不接受任何路径**；id 必须匹配 `^[A-Za-z0-9_-]{8,64}$`
- 所有路由 `auth: 'required'`，只有 owner peer 能调用
  - 实测（DSH `0.4.0-rc.1` / Windows）：16 个 `/cleanup/*` 路由在**不带任何认证头**时全部返回 **401**；带伪造的 `Bearer` token 同样返回 **401**
  - 对照组：请求一个不存在的路径返回 **404**。存在路由给 401、不存在给 404，两者不同，说明路径确实匹配、路由确实挂载，拦下请求的是 auth，而不是「路由不存在」
  - `index.js` 里有一处注释记的是 `POST /cleanup/session/delete` 返回 405，实测返回 401——auth 检查现在排在方法检查之前，未认证请求走不到「方法不匹配」那一步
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
| 活跃检测是启发式 | 60 秒内无写入就认为空闲。正在运行但恰好静默的会话仍可能被删——删不掉时会进延后队列，不会硬删 |
| 还原不恢复投影缓存 | 只把会话目录复制回去，标题等缓存由宿主在首次打开时重建 |
| Markdown 导出依赖 zstd | `session.v4.jsonl.zstd` 解压失败时只保留原始备份 |
| 过期判断依赖目录名时间戳 | 系统时钟回拨会算错 |
| 仅测试于 Windows | macOS / Linux 未验证 |

## 版本支持

在 **DSH `0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`、`0.4.0-rc.1`** 上开发和实测。

`package.json` 里的 `engines.dsh` 范围是 `>=0.2.3-0 <0.5.0`。

**下限 `0.2.3` 的依据**——本插件的依赖都在这一版齐备：

| 依赖 | 具备时间 | 怎么确认的 |
|---|---|---|
| 会话菜单 slot `sidebar.workspaces.session.menu.item` | **`0.2.0-rc.1` 起** | 逐版本 grep `dsh-client-ui-workspace` 的 `client.js`：`0.0.1-rc.1` / `0.1.0-rc.2` / `0.1.0-rc.7` 全都没有，`0.2.0-rc.1` 起有 |
| `session.*.jsonl.zstd` 持久化 | **`0.2.0-rc.1` 起** | grep `dsh-session-persistence-jsonl`：`0.2.0-rc.1` 起代码里就有 `zstd` 与 `jsonl` |
| `ctx.webServer.register()` | DSH 核心服务 | 同期已有 |
| 路由准入 `auth: 'required'` | **`0.2.3-alpha.1` 起** | 本插件六条路由全部声明该字段；该字段之前不存在，装到更早版本等于端点无认证前置 |

**实测范围与声明范围不同**：在 `0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`、`0.4.0-rc.1` 上真跑过。

`engines.dsh` 下限是 `>=0.2.3-0`，所以 `0.2.3` 起可以装，但**那段没有实测**——依赖齐备不等于验证过，出问题请开 issue 并附 `~/.dsh/dsh-trash/dsh-trash.log`。`0.2.0` ~ `0.2.2` 会被 `engines` 直接挡住，装不上，不必试。下限写成 `-0` 而不是裸 `>=0.2.3`，是因为后者会把 `0.2.3` 的预发布全部排除。

`0.4.0-rc.1` 上的验证含磁盘布局探测 6/6 通过、会话目录结构未变、投影检查点仍在原位、e2e 15/15。

**上限 `<0.5.0` 是刻意的**：不是嫌兼容麻烦，是给自己一个重新审查的触发点。DSH 大改磁盘布局时，**装不上比装上了删错东西安全**。

## 开发

```
dsh-trash/
├── index.js            host 半：HTTP 路由、删除/还原编排、事件通报
├── lib/                host 逻辑：session / trash / probe / lock / deferred / audit / usage / open / announce
├── src/client/*.js     client 半源码，10 个 fragment 共享一个作用域
├── build.mjs           把 fragment 拼成 client.js（--check 校验是否过期）
├── client.js           产物，勿手改
├── cordis.patch.yml    bundle 补丁，插入一行
├── assets/             图标
└── docs/DETAIL.md      详情页文档
```

**fragment 的顺序在 `build.mjs` 里，且顺序有意义**：

- `styles` 必须在 `format` 之前——`format.js` 末尾是一个未闭合的 `async function getSessionInfo(id) {`，函数体在 `transport.js` 开头，任何文件插进这两者之间都会变成那个函数的局部代码；
- 改完跑 `node build.mjs`，再用 `node build.mjs --check` 确认没有手改产物。

改 `client.js` 刷新页面即可；改 `index.js` / `lib/` 必须重启 DSH。

## 自检

改完先跑这三样，都在仓库里，不需要浏览器：

```powershell
node build.mjs                              # 改完 src/client/*.js 后重新拼装
node build.mjs --check                      # 产物是否与源码同步
node tests\e2e.mjs     index.js             # 隔离 DSH_HOME 下 15 项断言：删除 / 审计 / 还原 / 设置往返
node tests\render-check.mjs client.js       # 最小 React 替身渲染：左栏图标 + 中央页 + 设置块 + 5 页签
```

两个测试都带「防空转」：渲染替身会把错误边界展开，`Panel` 若抛错必然被点名（试过故意破坏，能抓到 8 处）。

`tests/e2e.mjs` 会造一个临时 `DSH_HOME`（不碰真实 `~/.dsh`），因此可以放心反复跑。

## 许可

Apache-2.0 —— 见 [LICENSE](./LICENSE)。

可以自由使用、修改、分发、闭源商用，只需保留版权声明与许可声明。协议同时含专利授权与商标限制：使用者不会因本插件卷入专利纠纷，也不能借用作者名义作背书。

**免责声明**：本插件执行的是**不可逆的会话删除**。作者不对数据丢失承担任何责任。使用前请确认「删除前备份到回收站」保持勾选（默认开启），并在重要环境先行验证还原流程。

---

## English summary

DSH can archive a session but cannot delete one, so `~/.dsh/sessions` grows forever. This plugin adds real deletion to the session context menu: every removal is copied to `~/.dsh/session-trash` first, batch cleanup and Markdown export are available from a management panel, and the on-disk layout is probed before any destructive operation.

Requires a DSH restart after installation (the host half registers HTTP routes). Tested on Windows only. Licensed under Apache-2.0. No warranty: session deletion is irreversible — keep the backup option on.
