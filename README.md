# 会话清理（dsh-trash）

> Delete DeepSeek Harness sessions properly — backup-first trash, batch cleanup, Markdown export.

DSH 从 `0.4.1` 起能删会话了，但**删掉就是真的没了**：官方删除不可撤销，也没有回收站。这个插件在删除发生的那一刻先备份一份，删完还能还原；批量清理、空会话筛选、导出、审计和体积统计也在这里。

## 为什么需要它

| 官方做法 | 结果 |
|---|---|
| 归档会话 | 从列表里隐藏，**目录还在磁盘上** |
| `0.4.1` 起的删除 | 连带子代理、侧边对话与定时任务一起清掉，**不可撤销、没有回收站** |

时间一长，几百个测试会话、放弃的实验、点开又关掉的空白对话全堆在 `~/.dsh/sessions` 里。插件补的是中间那一档：**能挑着删，而且删之前先备份——删错了还能捞回来**。

## 功能

| 功能 | 说明 |
|---|---|
| **官方删除兼容** | 宿主提供 `workspaceRegistry.deleteSession`（`0.4.0-alpha.2` 起）就把删除交给它；没有就回退内置删除。面板「总览」的「删除方式」与 `GET /cleanup/backend` 都能看到当前走哪条 |
| **右键删除** | 右键任意会话 → 「删除会话」。删除前先备份，不做静默删除。宿主已有官方删除入口（`0.4.1-alpha.2` 起）时**这一行自动让位**，避免两个删除入口并排 |
| **自定义确认框** | 显示该会话的体积、文件数、最后活动时间，带两个勾选项 |
| **回收站** | 每次删除先复制到 `~/.dsh/session-trash/<时间戳>/`，可在面板里还原或彻底删除 |
| **连带备份** | 走官方后端时会连带删除子代理与侧边对话，所以备份也覆盖整个删除集合——不然还原回来的会话会缺子代理 |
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
    trashAutoPurge: true
    deleteBackend: auto      # auto | official | legacy，见「删除方式」一节     # false 只关自动清理，手动清空仍可用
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
| **内置删除依赖未公开的磁盘布局** | 只有 `0.4.0-alpha.1` 及更早的宿主会走到这里：`~/.dsh/sessions` 与投影缓存都不是公开 API，升级可能改动（已加结构探测做防御）。官方路径不碰这两处布局 |
| 内置删除清不掉定时任务 | 旧宿主没有 `workspace/session-deleted` 事件，指向该会话的定时任务会留下（打开时找不到会话）。这一格补不了，其余四项（连带子代理、成员表、归档集、置顶集）0.1.4 已补齐 |
| 活跃检测是启发式 | 内置路径在**宿主没有 `reserveDeletion`** 时用「60 秒内无写入」判断空闲；有 reservation 时用的是真写锁。官方路径由宿主自己判定并返回 busy。删不掉时会进延后队列，不会硬删 |
| 还原不恢复投影缓存 | 只把会话目录复制回去，标题等缓存由宿主在首次打开时重建 |
| 还原位置依赖「原锚点还在」 | 0.1.5 用 `beforeId` 把会话插回原来的行；如果那条锚点会话**也被删掉了**，只能落在组顶并在提示里说明。置顶只能复原状态与次序，成员表之外的排序（如手动置顶的跨工作区顺序）无力还原 |
| 定时任务只回规则、不回历史 | 任务定义能重建；投递历史宿主没有写入 API，还原后的任务没有历史回执。规则类（`every`/`daily`）以重建时刻重新对齐锚点，下一次触发时刻可能与删除前差一个周期 |
| Markdown 导出依赖 zstd | `session.v4.jsonl.zstd` 解压失败时只保留原始备份 |
| 过期判断依赖目录名时间戳 | 系统时钟回拨会算错 |
| 仅测试于 Windows | macOS / Linux 未验证 |

## 版本支持

### 0.1.6 变了什么

**修掉一个会让大多数会话删不掉的 bug**：插件此前把会话 id 的 `session-` 前缀剥掉再交给宿主，于是宿主按裸 id 去查索引，查不到 —— 面板显示「找不到该会话」。

实测本机 285 个会话：**271 个的目录名、日志首行 `header.id`、宿主认的 SessionId 全都是带 `session-` 前缀的**，只有 14 个是裸 uuid。三者一致，所以正确做法是**原样传**，不是归一化。同一个假设还牵连了血缘匹配（父会话引用被剥前缀 → 子代理永远删不到），一并修掉。

**活跃会话的提示不再冒充失败**：以前删一个正在跑的会话，界面弹红框「失败：… `session "…" is already owned by an active write handle`」。现在：

- 后端返回 202 + `ok: true`（进延后队列不是失败），前端按中性提示显示；
- 文案说人话：「该会话正在使用中，已排入延后队列——它空闲后会自动删除」；
- 宿主的英文原文只进审计（`hostMessage`）与日志，不再甩给用户；
- **审计里记成 `deferred` 而不是 `failed`**，面板显示「已排队」并用警示色——「排队」被记成「失败」，用户会以为坏了，反复点。

**延后队列终于有自己的节奏**：以前它只在「刷面板 / 点删除」时被顺手带一下，实测有条目排进去 30 分钟 `attempts` 还是 0——「空闲后自动删除」等于空话。现在每 60 秒自己跑一轮（`unref`，不拖住进程退出），成功删除时会通知界面把那一行去掉。

**删除前先说清「这个会话可能删不掉」**：确认框里若该会话最近 5 分钟还有写入，会多一条提示，而不是等点了删除才告诉你排队。宿主持有写锁跟「多久没写」无关——会话没关闭就一直占着，所以静默几小时也可能删不掉。

### 删不掉时的两个人工出口

延后队列每一条现在有三个动作：**唤醒并重试** / **强制删除** / **不再排队**。

**唤醒并重试**（安全，优先用）：向宿主发一次 `workspace/session-stop`，请它停掉这个会话，400 毫秒后重试删除。写锁挂在宿主的 `SessionHandle` 上、只有持有者 `close()` 才释放——插件没有 API 能直接解锁别人，但如果是 DSH 自己的 Agent 占着，这一停它就会关会话、锁随之释放。宿主不答应就什么也不会发生。

**强制删除**（危险，需二次确认）：跳过宿主的写锁，直接删会话目录 + 用公开 API 清工作区成员表/归档/置顶。审计里 `result` 记成 `forced`，面板用红色标出来，以后回看能认出这条不是正常删除。

代价说清楚：**如果那个会话其实还在用，占用方的下次写入会失败**，甚至重建出一个幽灵目录。只在「确认这会话不用了，但它一直占着锁，又不想为它重启宿主」时用。

> 最可靠的解锁永远是**重启 DSH**：进程退出时所有 `SessionHandle` 一起销毁，锁一定释放。

### 0.1.5 变了什么

- **还原从「文件回来」升级为「完全恢复」**：删之前把宿主登记存进回收站条目的 `meta.json`，还原时按顺序放回去——
  - 工作区归属（`attachSession`）与组内位置（`insertSessionBefore`，锚点还在就能精确插回原行）
  - 归档状态（`archiveSession`）
  - 置顶状态（`pinSession`；同一批多会话还原时按原顺序逆序补，复原置顶次序）
  - **定时任务**（`schedule.catalog()` 快照 → `schedule.create()` 重建）
- **采集只发生在删除前**：删完 `resolveBySession` 就返回 `undefined`、成员表那一行也已被摘掉，那时候再问「它原来在哪」永远问不到。
- **旧备份降级但不假装**：0.1.4 及更早留下的回收站条目没有 `meta.json`，还原时只放回文件，界面明确说「旧备份，只把文件放回来了」。
- **部分恢复要说清**：还原结果分三档提示——完整恢复 / 有 N 项没恢复（附前两条原因）/ 旧备份仅文件。还原不回滚已写回的文件：文件在盘上就是最大成功。
- 备份丢不丢的判据变了：文件全回来**且**登记全恢复才删除回收站条目，差一项就留着让你再试。

**还不了的**（写在这里，不藏在代码里）：定时任务的**投递历史**（宿主只有只读的 `history()`，没有写入 API）；`every`/`daily` 这类规则还原后以重建时刻重新对齐锚点，下一次触发时刻可能差一个周期；`new_once` 的目标会话 id 由宿主重新预留。

### 0.1.4 变了什么

- **删除动作交给宿主**：有 `workspaceRegistry.deleteSession` 就用它（`0.4.0-alpha.2` 起），连带子代理、侧边对话、定时任务与宿主登记一起清；没有就回退内置删除。见下一节。
- **备份也覆盖子代理**：官方删除会连带删掉整个删除集合，所以备份跟上整个集合——否则还原回来的会话会缺子代理。
- **右键入口在官方有入口时让位**（`0.4.1-alpha.2` 起），不再出现两个「删除」。
- **审计记下走了哪条路径**（`detail` 里的 `backend=`），用来判断内置路径什么时候可以退休。
- 修 `GET /cleanup/version` 一直返回 500 的问题：它误用了 resource 路由的 `jsonResponse`。
- 修 `render-check` 的 React 替身缺 `cloneElement` 导致的自检长期误报。
- `engines.dsh` 上界从 `<0.5.0` 收紧到 `<0.5.0-0`：宿主对预发布是宽松匹配，原来的写法会放行 `0.5.0-alpha.1`。

在 **DSH `0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`、`0.4.0-rc.1`** 上开发和实测。

`package.json` 里的 `engines.dsh` 范围是 `>=0.2.3-0 <0.5.0-0`。

**下限 `0.2.3` 的依据**——本插件的**内置删除路径**依赖都在这一版齐备：

| 依赖 | 具备时间 | 怎么确认的 |
|---|---|---|
| 会话菜单 slot `sidebar.workspaces.session.menu.item` | **`0.2.0-rc.1` 起** | 逐版本 grep `dsh-client-ui-workspace` 的 `client.js`：`0.0.1-rc.1` / `0.1.0-rc.2` / `0.1.0-rc.7` 全都没有，`0.2.0-rc.1` 起有 |
| `session.*.jsonl.zstd` 持久化 | **`0.2.0-rc.1` 起** | grep `dsh-session-persistence-jsonl`：`0.2.0-rc.1` 起代码里就有 `zstd` 与 `jsonl` |
| `Workspace.attachSession / insertSessionBefore / detachSession` | **`0.2.0-rc.1` 起** | 逐版本 grep `dsh-workspace` 的 `lib/types/types.d.ts`，还原靠它 |
| `ctx.webServer.register()` | DSH 核心服务 | 同期已有 |
| 路由准入 `auth: 'required'` | **`0.2.3-alpha.1` 起** | 本插件路由全部声明该字段；该字段之前不存在，装到更早版本等于端点无认证前置 |

## 删除方式：官方 API 优先，内置删除兜底

删除不再只有一条路。插件在运行时探测宿主，**同一份代码服务整个版本区间**：

| 宿主版本 | 走哪条 | 备份时机 | 右键入口 |
|---|---|---|---|
| `0.4.1-alpha.2` 及以后 | 官方 `deleteSession` | **锁内**（`precondition`，此时会话已停、写锁已拿到） | 让位官方，不再自己出 |
| `0.4.0-alpha.2` ~ `0.4.1-alpha.1` | 官方 `deleteSession` | 删前（那时还没有 precondition 钩子） | 自己出 |
| `0.2.3` ~ `0.4.0-alpha.1` | 内置删除（直接动 `~/.dsh/sessions`） | 删前 | 自己出 |

版本依据是逐版本下载 `@deepseek-ai/dsh-workspace` 与 `@deepseek-ai/dsh-session-persistence` 核对出来的，不是推测：

| 能力 | 首个版本 |
|---|---|
| persistence `reserveDeletion` + `capabilities().delete` | `0.4.0-alpha.1` |
| `WorkspaceRegistry.deleteSession(id)` | **`0.4.0-alpha.2`**（`0.4.0-alpha.1` 没有） |
| `DeleteSessionOptions.precondition` / `canDeleteSessions` | `0.4.1-alpha.2` |
| 官方右键删除入口（`DeleteSession.tsx`） | `0.4.1-alpha.2` |

两条路径的**行为差异**（面板「总览」也会显示当前是哪条）。内置删除在 0.1.4 里补齐了官方那套动作，所以差距只剩定时任务一格：

| | 官方 API | 内置删除（0.1.4 补强后） |
|---|---|---|
| 先停会话（`workspace/session-stop`） | 官方内部做 | ✅ 自己派发，等监听器完成（3 秒上限） |
| 写锁 | 官方内部 reservation | ✅ 有 `sessionPersistence.reserveDeletion` 就用它；没有才退回「60 秒无写入」启发式 |
| 子代理 / 侧边对话 | 连带删 | ✅ 枚举 `parentSession` 血缘后一起删 |
| 宿主的工作区成员表 | 连带清 | ✅ `Workspace.detachSession` |
| 归档 / 置顶集合 | 连带清 | ✅ `unarchiveSession` / `unpinSession` |
| 指向该会话的定时任务 | 连带清（`workspace/session-deleted`） | ❌ 旧宿主没有这个事件，补不了 |
| 依赖未公开磁盘布局 | 否 | 是（已有结构探测兜底） |

官方 API 不可用（`sessionPersistence` 不支持删除）时会**自动回退**内置删除，不把一个能做的事变成报错。

**开关**：`deleteBackend` 三选一（设置页 → 数据管理 → 「删除方式」，或 `cordis.patch.yml`）：

| 值 | 行为 |
|---|---|
| `auto`（默认） | 宿主有官方 API 就用官方，没有就用内置 |
| `official` | 强制官方。宿主没有该 API 时**拒绝删除并说明原因**，不偷偷回退 |
| `legacy` | 强制内置（排障 / 对照用；宿主有官方接口时也能用） |

**实测范围与声明范围不同**：`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`、`0.4.0-rc.1` 上真跑过；`0.1.4` 的两条路径都在隔离 `DSH_HOME` 下各有断言（见「自检」），真机只在作者本机的 `0.4.0-rc.2` 上跑过官方路径。

`0.2.3` 起可以装，但那一段没有实测——依赖齐备不等于验证过，出问题请开 issue 并附 `~/.dsh/dsh-trash/dsh-trash.log`。`0.2.0` ~ `0.2.2` 会被 `engines` 直接挡住，装不上，不必试。下限写成 `-0` 而不是裸 `>=0.2.3`，是因为后者会把 `0.2.3` 的预发布全部排除。

**上限 `<0.5.0-0` 是刻意的**：不是嫌兼容麻烦，是给自己一个重新审查的触发点。DSH 大改磁盘布局时，**装不上比装上了删错东西安全**。写成 `-0` 而不是裸 `<0.5.0`，是因为宿主对预发布是宽松匹配，裸 `<0.5.0` 会把 `0.5.0-alpha.1` 放进来——那就失去这道闸门的意义了。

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

改完先跑这四样，都在仓库里，不需要浏览器：

```powershell
node build.mjs                              # 改完 src/client/*.js 后重新拼装
node build.mjs --check                      # 产物是否与源码同步
node tests\e2e.mjs          index.js        # 内置删除路径：36 项断言（补强清理链 / 开关 / 还原 / 设置往返 / 完整恢复四件套）
node tests\e2e-official.mjs index.js        # 官方删除路径：13 项断言（precondition 备份 / 连带子代理 / busy / 开关）
node tests\render-check.mjs client.js       # 最小 React 替身渲染：左栏图标 + 中央页 + 设置块 + 5 页签 + 菜单项
```

**两条删除路径必须各跑一次。** 假 ctx 里有没有 `workspaceRegistry` 决定走哪条：`e2e.mjs` 没有它（内置），`e2e-official.mjs` 有一个假的（官方）。只跑一条等于让另一条成为从未执行的分支——而它偏偏是最危险的那条。`e2e.mjs` 的第二个场景给内置路径补了「有 stop / 有 detachSession / 有归档集」的宿主，用来验证补强后的内置路径不再留悬空登记。

三个测试都带「防空转」：渲染替身会把错误边界展开，`Panel` 若抛错必然被点名（试过故意破坏，能抓到 8 处）。`render-check` 的 React 替身原先缺 `cloneElement`，面板里的 `Tabs` 一用它就整块抛错，于是从 0.1.3 起这个自检一直是红的——0.1.4 补上了替身，它才重新有判别力。

`tests/e2e.mjs` 与 `tests/e2e-official.mjs` 都会造临时 `DSH_HOME`（不碰真实 `~/.dsh`），因此可以放心反复跑。

## 许可

Apache-2.0 —— 见 [LICENSE](./LICENSE)。

可以自由使用、修改、分发、闭源商用，只需保留版权声明与许可声明。协议同时含专利授权与商标限制：使用者不会因本插件卷入专利纠纷，也不能借用作者名义作背书。

**免责声明**：本插件执行的是**不可逆的会话删除**。作者不对数据丢失承担任何责任。使用前请确认「删除前备份到回收站」保持勾选（默认开启），并在重要环境先行验证还原流程。

---

## English summary

DSH 0.4.1 can delete a session — permanently, with no trash. This plugin backs the session up at the moment the deletion happens and keeps a recoverable copy in `~/.dsh/session-trash`, plus batch cleanup, empty-session selection, Markdown export, an audit trail and size stats.

Deletion has two backends, chosen at runtime: the Host's `workspaceRegistry.deleteSession` where it exists (DSH 0.4.0-alpha.2+, which also removes subagents, side conversations and scheduled tasks), and a built-in directory removal otherwise. On 0.4.1-alpha.2+ the backup runs inside `deleteSession`'s `precondition`, while the Session's write lock is held, and the plugin's own context-menu entry steps aside for the built-in one.

Requires a DSH restart after installation (the host half registers HTTP routes). Tested on Windows only. Licensed under Apache-2.0. No warranty: session deletion is irreversible on the Host side — keep the backup option on.
