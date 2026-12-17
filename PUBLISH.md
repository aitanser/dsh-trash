# 发布指南

从"代码在本地"到"进入 awesome-dsh-plugin 列表"的完整步骤。每一步都标了**为什么**和**怎么验证**。

> 本文对应插件 v0.1.0。规范原文：`awesome-dsh-plugin/contributing.md`

## 0. 当前状态

| 项 | 状态 |
|---|---|
| 包名 | `dsh-cleanup`（已从 `@local/dsh-cleanup` 改） |
| `dsh.bundle` | ✅ package.json 已声明 |
| `icon.png` | ✅ `assets/icon.png`（512×512） |
| `engines.dsh` | ✅ `>=0.3.0-rc.1 <0.4.0` |
| README / LICENSE | ✅ |
| 截图 | ❌ **待补**（见 §1） |
| tarball | ❌ 待打（见 §2） |
| GitHub 仓库 | ❌ 待建（见 §3） |

---

## 1. 补截图（唯一需要你动手的素材活）

**为什么不能用现有的**：已有截图里包含真实会话 UUID、会话数量和体积，公开后对所有人可见。

**怎么做**：

1. 重启 DSH
2. 新建 **3~4 个测试会话**，随便发一两句话，标题让它自然生成（如「测试会话 A」）
3. 打开会话清理面板，截**整窗**
4. 右键任意会话，截**菜单**（要包含「删除会话」那一行）
5. 图片放到 `assets/`，建议命名：
   ```
   assets/screenshot-1.png    面板 · 会话列表
   assets/screenshot-2.png    面板 · 回收站
   assets/screenshot-3.png    右键菜单
   ```
6. 建 `screenshots.json`（和 package.json 同级）：

   ```json
   [
     "assets/screenshot-1.png",
     "assets/screenshot-2.png",
     "assets/screenshot-3.png"
   ]
   ```

**规范要求**：1~8 张；路径相对 `screenshots.json`；图片本身可以就地放在仓库里（不必外链图床）。

---

## 2. 打 tarball

```powershell
cd C:\Users\luo\Documents\deepseek-harness\default-workspace\dsh-cleanup
npm pack
# 产物：dsh-cleanup-0.1.0.tgz
Rename-Item dsh-cleanup-0.1.0.tgz dsh-cleanup.tgz
```

**为什么必须改名**：规范原文——`latest/download/` 只在请求时解析 latest，**文件名是照字面取的**。带版本号的文件名提交当天有效，你下次发版就 404，而且没人会发现。

**两种正确形态**（选一个）：

```
方案 A（推荐）：资产名不带版本
  dsh-cleanup.tgz
  → https://github.com/<你>/dsh-cleanup/releases/latest/download/dsh-cleanup.tgz

方案 B：钉住 tag，文件名可带版本
  → https://github.com/<你>/dsh-cleanup/releases/download/v0.1.0/dsh-cleanup-0.1.0.tgz
```

---

## 3. 建仓库并推代码

```powershell
cd C:\Users\luo\Documents\deepseek-harness\default-workspace\dsh-cleanup
git init -b main
git add -A
git commit -m "feat: DSH session cleanup plugin v0.1.0"

gh repo create dsh-cleanup --public --source=. --push `
  --description "Delete DeepSeek Harness sessions with backup, trash restore and batch cleanup"
```

**关键：仓库年龄必须 ≥ 1 天。** CI 有这个检查，专防提交垃圾。**当天建的仓库提 PR 会直接红**，等一天再提。

验证：

```powershell
gh repo view --web
```

---

## 4. 建 Release 并上传 tarball

```powershell
gh release create v0.1.0 dsh-cleanup.tgz `
  --title "v0.1.0" `
  --notes "Session cleanup: delete with backup, trash restore, batch cleanup, markdown export."
```

验证下载链接可访问（**这一步别跳过**，它是投稿后别人实际点的那条）：

```powershell
curl.exe -sIL "https://github.com/<你的账号>/dsh-cleanup/releases/latest/download/dsh-cleanup.tgz" |
  Select-String "HTTP/"
# 应看到 302 → 200
```

---

## 5. 投稿到 awesome-dsh-plugin

### 5.1 先看条目格式

**规范没给 yml 示例**，所以必须先照现有条目抄：

```powershell
# 在列表仓库里看别人怎么写的
gh repo clone awesome-dsh-plugin/awesome-dsh-plugin
cd awesome-dsh-plugin
ls data/plugins | Select-Object -First 5
Get-Content "data/plugins/<随便一个>.yml"
```

**照抄字段结构**，改值。别自己发明字段名。

### 5.2 提交 PR

```powershell
git checkout -b add-dsh-cleanup
# 新增 data/plugins/dsh-cleanup.yml
git add -A
git commit -m "Add dsh-cleanup"
git push -u origin add-dsh-cleanup
gh pr create --title "Add dsh-cleanup" --body "Session cleanup plugin: delete with backup, trash restore, batch cleanup."
```

**一个 PR 最多 3 条**，你只加一条，没问题。

---

## 6. 会被拒的六个原因（按踩中概率排）

| # | 原因 | 你的情况 |
|---|---|---|
| 1 | **仓库不满 1 天** | 当天提交必红 → 等一天 |
| 2 | **icon 用了 SVG** | 已换 png ✅ |
| 3 | **tarball 名字带版本** | 已改名 ✅ |
| 4 | **peerDependencies 范围排除预发布** | 你没依赖 `@deepseek-ai/*`，暂时不踩；将来加依赖时要写 `>=0.0.1-rc.1 <0.1.0 \|\| >=0.1.0-rc.1 <0.2.0-0` |
| 5 | **条目 yml 格式不对**（双语字段、分隔符） | 照抄现有条目可避 |
| 6 | **`dsh.bundle` 缺失** | 已有 ✅ |

## 7. 事后维护

- **改描述/换分类/移除失效条目**同样欢迎，走 PR
- **发了新版**：更新 Release 里的 tarball（方案 A 的链接不变）；如果条目里钉了 tag，要更新条目
- **仓库改名**：条目链接、包的 `repository` 字段、Release 链接全部要跟着改

## 8. 提交前最后一遍

```powershell
# 1. 语法
node --check index.js; node --check client.js
# 2. 仓库无敏感文件
git status --short
# 3. 确认没有把 node_modules 或 tgz 提交进去（.gitignore 已覆盖）
git ls-files | Select-String "node_modules|\.tgz"
# 4. 确认 package.json 的 name 和仓库名一致
(Get-Content package.json -Raw | ConvertFrom-Json).name
```

四条全部干净再提 PR。
