# 会话清理（dsh-trash）

给 DSH 补上官方只有「归档」而没有的能力：**删除会话**。删除前一律先备份，备份完整才动原数据。

## 解决什么

DSH 只能归档，会话目录会一直留在 `~/.dsh/sessions/` 下只增不减。本插件提供真正的删除，并给删除加上备份、校验和回收站。

## 三个入口

**① 会话右键菜单 → 删除会话**

点击后弹出确认框，显示该会话的**体积、最后活动时间、文件数**，并可勾选：

- 删除前备份到回收站（默认开启，可在设置里改默认）
- 同时导出一份 Markdown

**② 左侧栏图标 → 管理面板**

左侧栏（与插件市场、计划任务同一排）的回收站图标，点开是一个**铺满中央列**的面板。它挂在 `sidebar.panellist`（`id: dsh-trash`）与 `main`（`key: dsh-trash`）上——两个 id 必须同名，否则点了图标中央列不变。

五个页签：

| 页签 | 能力 |
|---|---|
| 会话 | 列出当前页会话（按最后活动倒序）、勾选多条**批量删除**、显示体积与时间；搜索、排序、「选中空会话」 |
| 回收站 | 每份备份的会话数/体积/时间，可**还原**或**彻底删除**，也可一键清空 |
| 待删 | 被判定为运行中的删除会排到这里，打开面板时自动重试；可手动重试或放弃（不删文件，只退出队列） |
| 记录 | 最近 20 条审计：时间、动作、对象、结果、备份指纹 |
| 总览 | 按工作区聚合体积/会话数/token；可先预览再清空整个工作区 |

面板头部还有「打开目录」，可在文件管理器里直接打开会话目录、回收站、插件数据目录（宿主侧做白名单校验，只允许这三个根）。

**③ 设置 → 通用设置 → 数据管理 → 会话清理（只有开关）**

| 开关 | 作用 |
|---|---|
| 删除前备份到回收站 | 关掉后删除即彻底删除；默认值来自插件 config |
| 回收站保留 | 7 / 30 / 90 / 永久；改完立刻按新天数清理一次 |

改完写进 `~/.dsh/dsh-trash/state.json` 的 `settings`（浅合并，不动演练标记），下一轮 `apply` 时作为覆盖值读回。

## 删除流程（每步失败即中止）

删除有两条后端，运行时探测：宿主提供 `workspaceRegistry.deleteSession`（DSH `0.4.0-alpha.2` 起）就交给它，否则用内置删除。

**官方后端**（`0.4.1-alpha.2` 起还能在锁内备份）：

```
1. 枚举删除集合（根会话 + 子代理 + 侧边对话，官方会连带删）
2. 复制整个集合到 ~/.dsh/session-trash/<时间戳>/<工作区>/<目录名>/
3. 校验备份字节数与源一致
4. 调 workspaceRegistry.deleteSession(id, { precondition: → 备份步骤在这里执行 })
5. 官方：停工作 → 等释放 → 拿写锁 → 子孙先删 → 清 header 索引/成员表/归档/置顶 → 发 workspace/session-deleted
6. 补删投影缓存（幂等，文件不在就跳过）
7. 记审计（含备份 sha256 前 16 位与 backend=official）
```

**内置后端**（`0.4.0-alpha.1` 及更早）：

```
1. 定位会话目录（兼容 <uuid> 与 session-<uuid> 两种命名）
2. 递归复制到 ~/.dsh/session-trash/<时间戳>/<工作区>/<目录名>/
3. 校验备份字节数与源一致，不一致就撤回备份并放弃删除
4. 可选：把会话日志解压成 Markdown 一起存进备份
5. 删除会话目录
6. 删除投影检查点 ~/.dsh/storages/session_projcache/sessions/session-<id>.json
7. 记审计（含备份内容的 sha256 前 16 位，backend=legacy）
8. 推一条 api-session/removed，让侧栏当场把这一行去掉
```

官方后端不发第 8 步：宿主在 `workspace/session-deleted` 时自己已经推过 `api-session/removed`，再发一次是同一条事件重复投递。

## 删完为什么不用刷新

侧栏列表由浏览器端 store 持有，只在启动或 WebSocket 重连时整表重拉，之后靠 `api-session/*` 事件增量维护。删目录不会自己产生事件，所以内置后端删完自己发：

| 时机 | 事件 | 载荷 |
|---|---|---|
| 删除成功（内置后端） | `api-session/removed` | `session-<id>`（**必须带前缀**，界面侧的 SessionId 形态如此） |
| 删除成功（官方后端） | 宿主自己发 `api-session/removed` | 插件不再重复发 |
| 还原成功 | `api-session/added` | `{ sessionId, updatedAt, running:false, blank:false, agentAvailable:false, cwd }` |

两个事件都在 `@deepseek-ai/dsh-api-remotes` 的转发白名单里，转发器对事件名做全局监听，因此插件 emit 同样会被送到前端。

## 路由

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/cleanup/state` | 会话（分页）+ 回收站 + 待删队列 + 审计 + 汇总 + 当前删除后端 |
| GET | `/cleanup/backend` | 当前走哪条删除路径（官方 API / 内置），界面据此决定要不要自己出右键入口 |
| POST | `/cleanup/session/info` | 单个会话的体积/时间/文件数 + 演练状态 |
| POST | `/cleanup/session/delete` | 删单个（`{id, backup, export}`） |
| POST | `/cleanup/session/export` | 导出 Markdown 文本 |
| POST | `/cleanup/batch` | 批量删（`{ids}`，单次上限 200） |
| POST | `/cleanup/usage` | 按需统计一批会话的 token 用量（上限 200） |
| POST | `/cleanup/trash/restore` | 还原一份备份 |
| POST | `/cleanup/trash/purge` | 彻底删一份，或 `{all:true}` 清空 |
| POST | `/cleanup/deferred/run` | 立即重试待删队列 |
| POST | `/cleanup/deferred/drop` | 放弃一项，或 `{all:true}` 清空队列 |
| GET | `/cleanup/audit` | 最近审计（`?limit=`，默认 50，上限 500） |
| GET | `/cleanup/workspaces` | 各工作区的会话数/体积/最后活动 |
| POST | `/cleanup/workspace/clear` | 清空工作区；不带 `force` 只预览 |
| GET | `/cleanup/open` | 列出可打开的三个目录；带 `?path=` 则在文件管理器里打开 |
| GET | `/cleanup/settings` | 当前生效的设置（保留天数 / 自动清理 / 删除前备份） |
| POST | `/cleanup/settings` | 改设置（部分字段），写 state.json 并立刻按新天数清理一次 |

全部 `auth: 'required'`，只有 owner Peer 能调用。写操作必须用 `handler` 而非 `resource`：`resource` 只接受 GET/HEAD，POST 在框架层就 405。

## 安全边界

- 路由只接受 Session id，不接受任何路径；id 必须匹配 `^[A-Za-z0-9_-]{8,64}$`
- 备份标识必须匹配 `^\d{8}-\d{6}(-\d+)?$`
- 备份字节数校验失败 → 放弃删除，原数据不动
- 还原时目标已存在 → 跳过并报告，不覆盖
- 每次操作写 `~/.dsh/dsh-trash/dsh-trash.log`

## 已知限制

- 删除有两条后端：宿主有 `workspaceRegistry.deleteSession`（`0.4.0-alpha.2` 起）就交给它，连带子代理、侧边对话、定时任务与宿主登记一起清；否则走内置删除，只动会话目录、不清宿主登记，且依赖未公开的磁盘布局
- 内置删除的活跃检测是**启发式**的：60 秒内有写入就拒绝删除。官方后端由宿主自己判定并返回 busy——两种情况下删不掉都会排进待删队列，不会硬删
- 还原只复制会话目录，不恢复投影缓存；标题由宿主在首次打开时重建
- **还原的完整度分三档**（0.1.5 起）：完整恢复（文件 + 工作区位置 + 归档/置顶 + 定时任务）／部分恢复（明确列出没恢复的项及原因）／旧备份仅文件（0.1.4 及更早的回收站条目没有 `meta.json`）
- 还原位置依赖 `meta.json` 里记的 `beforeId`：原锚点会话若也被删掉，只能落在组顶并如实提示
- 定时任务只回**规则**、不回投递历史（宿主只有只读 `history()`）；`every`/`daily` 以重建时刻重新对齐锚点，下一次触发时刻可能差一个周期
- 自动过期按备份目录名的时间戳判定，系统时钟被回拨时会算错
- Markdown 导出依赖 `session.v4.jsonl.zstd` 可解压；解压失败时只保留原始备份
- **会话 id 原样使用，不剥 `session-` 前缀**（0.1.6 修正）：宿主的 SessionId、磁盘目录名、日志首行 `header.id` 是同一个值，两种写法都真实存在（实测 285 个会话里 271 个带前缀、14 个裸 uuid）。剥前缀会让宿主按裸 id 查索引查不到，表现为面板报「找不到该会话」
- **活跃会话排进延后队列不算失败**（0.1.6 修正）：宿主拒绝活跃会话时返回 202 + 中性提示，宿主的英文原文只进审计（`hostMessage`）与日志

## 还原演练提示

删除是不可逆的，所以插件会记录「用户是否已经成功还原过一次备份」：

| 状态 | 存哪 | 何时置位 |
|---|---|---|
| 未演练 | `~/.dsh/dsh-trash/state.json` 无 `drillCompletedAt` | 首次安装 |
| 已演练 | 同上，带 ISO 时间戳 | **任意一次成功还原之后**自动写入 |

未演练时，删除确认框显示一条黄色提示，建议先删一个测试会话、再去回收站还原一次。**这只是提示，不阻止删除**——强制拦截会让首次使用者卡住，而提示足以让他知道“备份能不能救回来”这件事应该先验证。

状态文件读写失败不影响删除功能（读失败当空、写失败只记日志），因为它只服务于提示。

## 配置

| 字段 | 默认 | 含义 |
|---|---|---|
| `trashRetentionDays` | `30` | 回收站保留天数。**0 表示永久保留**，负数按 0 处理 |
| `trashAutoPurge` | `true` | 是否自动清理过期备份；`false` 时只保留手动清空 |
| `backupBeforeDelete` | `true` | 删除前是否备份；`false` 时删除即彻底删除 |

这三项都只是**默认值**。设置页改过之后，实际生效的值存在 `~/.dsh/dsh-trash/state.json` 的 `settings` 里（`writeState` 是浅合并，不会覆盖 `drillCompletedAt`），优先级高于 config，且改完立刻生效——保留天数调小会马上清一次。

自动清理还有两个时机：插件激活后 15 秒执行一次（`setTimeout` + `unref`，不阻塞启动），以及每次读取 `/cleanup/state` 之前。两处都会写 `~/.dsh/dsh-trash/dsh-trash.log`，回收站页签顶部会显示当前保留天数和本次清理的份数。

```yaml
- id: cleanup
  name: 'dsh-trash'
  config:
    trashRetentionDays: 30
    trashAutoPurge: true
    backupBeforeDelete: true
```

## 卸载

从 profile 的 bundles 移除 `dsh-trash`。已删除的会话不会回来，`~/.dsh/session-trash` 保留。

