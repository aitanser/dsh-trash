# åå¸æå

ä»"ä»£ç å¨æ¬å°"å°"è¿å¥ awesome-dsh-plugin åè¡¨"çå®æ´æ­¥éª¤ãæ¯ä¸æ­¥é½æ äº**ä¸ºä»ä¹**å**æä¹éªè¯**ã

> æ¬æå¯¹åºæä»¶ v0.1.0ãè§èåæï¼`awesome-dsh-plugin/contributing.md`

## 0. å½åç¶æ

| é¡¹ | ç¶æ |
|---|---|
| åå | `dsh-cleanup`ï¼å·²ä» `@local/dsh-cleanup` æ¹ï¼ |
| `dsh.bundle` | â package.json å·²å£°æ |
| `icon.png` | â `assets/icon.png`ï¼512Ã512ï¼ |
| `engines.dsh` | â `>=0.3.0-rc.1 <0.4.0` |
| README / LICENSE | â |
| æªå¾ | â **å¾è¡¥**ï¼è§ Â§1ï¼ |
| tarball | â å¾æï¼è§ Â§2ï¼ |
| GitHub ä»åº | â å¾å»ºï¼è§ Â§3ï¼ |

---

## 1. è¡¥æªå¾ï¼å¯ä¸éè¦ä½ å¨æçç´ ææ´»ï¼

**ä¸ºä»ä¹ä¸è½ç¨ç°æç**ï¼å·²ææªå¾éåå«çå®ä¼è¯ UUIDãä¼è¯æ°éåä½ç§¯ï¼å¬å¼åå¯¹ææäººå¯è§ã

**æä¹å**ï¼

1. éå¯ DSH
2. æ°å»º **3~4 ä¸ªæµè¯ä¼è¯**ï¼éä¾¿åä¸ä¸¤å¥è¯ï¼æ é¢è®©å®èªç¶çæï¼å¦ãæµè¯ä¼è¯ Aãï¼
3. æå¼ä¼è¯æ¸çé¢æ¿ï¼æª**æ´çª**
4. å³é®ä»»æä¼è¯ï¼æª**èå**ï¼è¦åå«ãå é¤ä¼è¯ãé£ä¸è¡ï¼
5. å¾çæ¾å° `assets/`ï¼å»ºè®®å½åï¼
   ```
   assets/screenshot-1.png    é¢æ¿ Â· ä¼è¯åè¡¨
   assets/screenshot-2.png    é¢æ¿ Â· åæ¶ç«
   assets/screenshot-3.png    å³é®èå
   ```
6. å»º `screenshots.json`ï¼å package.json åçº§ï¼ï¼

   ```json
   [
     "assets/screenshot-1.png",
     "assets/screenshot-2.png",
     "assets/screenshot-3.png"
   ]
   ```

**è§èè¦æ±**ï¼1~8 å¼ ï¼è·¯å¾ç¸å¯¹ `screenshots.json`ï¼å¾çæ¬èº«å¯ä»¥å°±å°æ¾å¨ä»åºéï¼ä¸å¿å¤é¾å¾åºï¼ã

---

## 2. æ tarball

```powershell
cd C:\Users\luo\Documents\deepseek-harness\default-workspace\dsh-cleanup
npm pack
# äº§ç©ï¼dsh-cleanup-0.1.0.tgz
Rename-Item dsh-cleanup-0.1.0.tgz dsh-cleanup.tgz
```

**ä¸ºä»ä¹å¿é¡»æ¹å**ï¼è§èåæââ`latest/download/` åªå¨è¯·æ±æ¶è§£æ latestï¼**æä»¶åæ¯ç§å­é¢åç**ãå¸¦çæ¬å·çæä»¶åæäº¤å½å¤©ææï¼ä½ ä¸æ¬¡åçå°± 404ï¼èä¸æ²¡äººä¼åç°ã

**ä¸¤ç§æ­£ç¡®å½¢æ**ï¼éä¸ä¸ªï¼ï¼

```
æ¹æ¡ Aï¼æ¨èï¼ï¼èµäº§åä¸å¸¦çæ¬
  dsh-cleanup.tgz
  â https://github.com/<ä½ >/dsh-cleanup/releases/latest/download/dsh-cleanup.tgz

æ¹æ¡ Bï¼éä½ tagï¼æä»¶åå¯å¸¦çæ¬
  â https://github.com/<ä½ >/dsh-cleanup/releases/download/v0.1.0/dsh-cleanup-0.1.0.tgz
```

---

## 3. å»ºä»åºå¹¶æ¨ä»£ç 

```powershell
cd C:\Users\luo\Documents\deepseek-harness\default-workspace\dsh-cleanup
git init -b main
git add -A
git commit -m "feat: DSH session cleanup plugin v0.1.0"

gh repo create dsh-cleanup --public --source=. --push `
  --description "Delete DeepSeek Harness sessions with backup, trash restore and batch cleanup"
```

**å³é®ï¼ä»åºå¹´é¾å¿é¡» â¥ 1 å¤©ã** CI æè¿ä¸ªæ£æ¥ï¼ä¸é²æäº¤åå¾ã**å½å¤©å»ºçä»åºæ PR ä¼ç´æ¥çº¢**ï¼ç­ä¸å¤©åæã

éªè¯ï¼

```powershell
gh repo view --web
```

---

## 4. å»º Release å¹¶ä¸ä¼  tarball

```powershell
gh release create v0.1.0 dsh-cleanup.tgz `
  --title "v0.1.0" `
  --notes "Session cleanup: delete with backup, trash restore, batch cleanup, markdown export."
```

éªè¯ä¸è½½é¾æ¥å¯è®¿é®ï¼**è¿ä¸æ­¥å«è·³è¿**ï¼å®æ¯æç¨¿åå«äººå®éç¹çé£æ¡ï¼ï¼

```powershell
curl.exe -sIL "https://github.com/<ä½ çè´¦å·>/dsh-cleanup/releases/latest/download/dsh-cleanup.tgz" |
  Select-String "HTTP/"
# åºçå° 302 â 200
```

---

## 5. æç¨¿å° awesome-dsh-plugin

### 5.1 åçæ¡ç®æ ¼å¼

**è§èæ²¡ç» yml ç¤ºä¾**ï¼æä»¥å¿é¡»åç§ç°ææ¡ç®æï¼

```powershell
# å¨åè¡¨ä»åºéçå«äººæä¹åç
gh repo clone awesome-dsh-plugin/awesome-dsh-plugin
cd awesome-dsh-plugin
ls data/plugins | Select-Object -First 5
Get-Content "data/plugins/<éä¾¿ä¸ä¸ª>.yml"
```

**ç§æå­æ®µç»æ**ï¼æ¹å¼ãå«èªå·±åæå­æ®µåã

### 5.2 æäº¤ PR

```powershell
git checkout -b add-dsh-cleanup
# æ°å¢ data/plugins/dsh-cleanup.yml
git add -A
git commit -m "Add dsh-cleanup"
git push -u origin add-dsh-cleanup
gh pr create --title "Add dsh-cleanup" --body "Session cleanup plugin: delete with backup, trash restore, batch cleanup."
```

**ä¸ä¸ª PR æå¤ 3 æ¡**ï¼ä½ åªå ä¸æ¡ï¼æ²¡é®é¢ã

---

## 6. ä¼è¢«æçå­ä¸ªåå ï¼æè¸©ä¸­æ¦çæï¼

| # | åå  | ä½ çæåµ |
|---|---|---|
| 1 | **ä»åºä¸æ»¡ 1 å¤©** | å½å¤©æäº¤å¿çº¢ â ç­ä¸å¤© |
| 2 | **icon ç¨äº SVG** | å·²æ¢ png â |
| 3 | **tarball åå­å¸¦çæ¬** | å·²æ¹å â |
| 4 | **peerDependencies èå´æé¤é¢åå¸** | ä½ æ²¡ä¾èµ `@deepseek-ai/*`ï¼ææ¶ä¸è¸©ï¼å°æ¥å ä¾èµæ¶è¦å `>=0.0.1-rc.1 <0.1.0 \|\| >=0.1.0-rc.1 <0.2.0-0` |
| 5 | **æ¡ç® yml æ ¼å¼ä¸å¯¹**ï¼åè¯­å­æ®µãåéç¬¦ï¼ | ç§æç°ææ¡ç®å¯é¿ |
| 6 | **`dsh.bundle` ç¼ºå¤±** | å·²æ â |

## 7. äºåç»´æ¤

- **æ¹æè¿°/æ¢åç±»/ç§»é¤å¤±ææ¡ç®**åæ ·æ¬¢è¿ï¼èµ° PR
- **åäºæ°ç**ï¼æ´æ° Release éç tarballï¼æ¹æ¡ A çé¾æ¥ä¸åï¼ï¼å¦ææ¡ç®ééäº tagï¼è¦æ´æ°æ¡ç®
- **ä»åºæ¹å**ï¼æ¡ç®é¾æ¥ãåç `repository` å­æ®µãRelease é¾æ¥å¨é¨è¦è·çæ¹

## 8. æäº¤åæåä¸é

```powershell
# 1. è¯­æ³
node --check index.js; node --check client.js
# 2. ä»åºæ æææä»¶
git status --short
# 3. ç¡®è®¤æ²¡ææ node_modules æ tgz æäº¤è¿å»ï¼.gitignore å·²è¦çï¼
git ls-files | Select-String "node_modules|\.tgz"
# 4. ç¡®è®¤ package.json ç name åä»åºåä¸è´
(Get-Content package.json -Raw | ConvertFrom-Json).name
```

åæ¡å¨é¨å¹²ååæ PRã
