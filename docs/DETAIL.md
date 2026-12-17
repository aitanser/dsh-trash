# 会话清理（dsh-cleanup）

给 DSH 补上官方只有「归档」而没有的能力：**删除会话**。删除前一律先备份，备份完整才动原数据。

## 解决什么

DSH 只能归档，会话目录会一直留在 `~/.dsh/sessions/` 下只增不减。本插件提供真正的删除，并给删除加上备份、校验和回收站。

## 两个入口

**① 会话右键菜单 → 删除会话**

点击后弹出确认框，显示该会话的**体积、最后活动时间、文件数**，并可勾选：

- 删除前备份到回收站（默认开启）
- 同时导出一份 Markdown

**② 设置 → 通用设置 → 数据管理 → 会话清理 → 打开**

管理面板，两个页签：

| 页签 | 能力 |
|---|---|
| 会话 | 列出全部会话（按最后活动倒序）、勾选多条**批量删除**、显示体积与时间 |
| 回收站 | 列出每份备份的会话数/体积/时间，可**还原**或**彻底删除**，也可一键清空 |

## 删除流程（每步失败即中止）

```
1. 定位会话目录（兼容 <uuid> 与 session-<uuid> 两种命名）
2. 递归复制到 ~/.dsh/session-trash/<时间戳>/<工作区>/<目录名>/
3. 校验备份字节数与源一致，不一致就撤回备份并放弃删除
4. 可选：把会话日志解压成 Markdown 一起存进备份
5. 删除会话目录
6. 删除投影检查点 ~/.dsh/storages/session_projcache/sessions/session-<id>.json
7. 记录到 ~/.dsh/dsh-cleanup/dsh-cleanup.log
```

## 路由

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/cleanup/state` | 会话 + 回收站 + 汇总 |
| POST | `/cleanup/session/delete` | 删单个（`{id, backup, export}`） |
| POST | `/cleanup/session/export` | 导出 Markdown 文本 |
| POST | `/cleanup/batch` | 批量删（`{ids}`，单次上限 200） |
| POST | `/cleanup/trash/restore` | 还原一份备份 |
| POST | `/cleanup/trash/purge` | 彻底删一份，或 `{all:true}` 清空 |

全部 `auth: 'required'`，只有 owner Peer 能调用。

## 安全边界

- 路由只接受 Session id，不接受任何路径；id 必须匹配 `^[A-Za-z0-9_-]{8,64}$`
- 备份标识必须匹配 `^\d{8}-\d{6}(-\d+)?$`
- 备份字节数校验失败 → 放弃删除，原数据不动
- 还原时目标已存在 → 跳过并报告，不覆盖
- 每次操作写 `~/.dsh/dsh-cleanup/dsh-cleanup.log`

## 已知限制

- 活跃检测是**启发式**的：60 秒内有写入就拒绝删除。宿主未暴露活跃会话列表，无法精确判断，正在运行但恰好静默的会话仍可能被删
- 删除后靠页面重载刷新列表，未做增量投影更新
- 自动过期按备份目录名的时间戳判定，系统时钟被回拨时会算错
- Markdown 导出依赖 `session.v4.jsonl.zstd` 可解压；解压失败时只保留原始备份

## 还原演练提示

删除是不可逆的，所以插件会记录「用户是否已经成功还原过一次备份」：

| 状态 | 存哪 | 何时置位 |
|---|---|---|
| 未演练 | `~/.dsh/dsh-cleanup/state.json` 无 `drillCompletedAt` | 首次安装 |
| 已演练 | 同上，带 ISO 时间戳 | **任意一次成功还原之后**自动写入 |

未演练时，删除确认框显示一条黄色提示，建议先删一个测试会话、再去回收站还原一次。**这只是提示，不阻止删除**——强制拦截会让首次使用者卡住，而提示足以让他知道“备份能不能救回来”这件事应该先验证。

状态文件读写失败不影响删除功能（读失败当空、写失败只记日志），因为它只服务于提示。

## 配置

| 字段 | 默认 | 含义 |
|---|---|---|
| `trashRetentionDays` | `30` | 回收站保留天数。**0 表示永久保留**，负数按 0 处理 |
| `trashAutoPurge` | `true` | 是否自动清理过期备份；`false` 时只保留手动清空 |

自动清理有两个时机：插件激活后 15 秒执行一次（`setTimeout` + `unref`，不阻塞启动），以及每次读取 `/cleanup/state` 之前。两处都会写 `~/.dsh/dsh-cleanup/dsh-cleanup.log`，回收站页签顶部会显示当前保留天数和本次清理的份数。

```yaml
- id: cleanup
  name: 'dsh-cleanup'
  config:
    trashRetentionDays: 30
    trashAutoPurge: true
```

## 卸载

从 profile 的 bundles 移除 `dsh-cleanup`。已删除的会话不会回来，`~/.dsh/session-trash` 保留。

