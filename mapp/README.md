# 山海吞噬录：万兽基因谱 — LINUX DO 微应用版

基于官方 `@discourse-mini-app/sdk` v0.4.0 适配的 LINUX DO 社区微应用版本，与主工程共用核心战斗模拟、PixiJS 像素渲染管线及 `src/template.html` 界面结构，不修改原网页版行为。

## 目录结构

```text
mapp/
├─ manifest.json     # 微应用清单（权限、资源、版本、应用 ID）
├─ strings.json      # 多语言宿主文案（zh_CN / zh_TW / en）
├─ README.md         # 本说明与提审自查表
├─ sdk/              # 官方 @discourse-mini-app/sdk (v0.4.0)
└─ src/
   ├─ main.ts        # 微应用入口（pixi.js/unsafe-eval + SDK 生命周期 + 字体加载）
   ├─ host.ts        # 宿主能力适配器（用户/主题/异步存档/全屏/常亮/降级）
   └─ fonts.ts       # 通过 sdk.assets.readBytes + FontFace 加载自托管字体分片
```

## 权限清单与用途说明（提审材料）

| 权限 | 用途 | 降级策略（未授权或访客模式） |
| --- | --- | --- |
| `user.read` | 读取当前社区成员名称、头像（288px Blob URL）与信任等级，并按用户 ID 隔离存档 key | 回退为访客展示与本地访客存档 key |
| `theme.read` | 同步社区明暗模式、界面语言与减弱动效（`reducedMotion`）偏好 | 沿用默认深色主题、简体中文与系统 `prefers-reduced-motion` |
| `storage.read` | 通过 `sdk.localStorage.getItem` 异步读取吞噬祭坛与图鉴局外存档 | 以默认初始存档开始，不影响游戏运行 |
| `storage.write` | 通过 `sdk.localStorage.setItem` 串行队列异步写入局外成长存档 | 提示存储不可用，进度保留在当前会话内存中 |
| `audio.webAudio` | 启用原声合成音效（Web Audio `AudioContext`），受社区总声音开关控制 | 未授权时保持静音运行，不阻塞任何操作 |
| `fullscreen` | 在封面、HUD 与暂停菜单提供可选全屏切换（`sdk.fullscreen.request/exit`） | 隐藏全屏按钮，正常运行于嵌入容器内 |
| `screen.keepAwake` | 战斗状态（`PLAYING`）下保持屏幕常亮，暂停/结束/离开时自动释放 | 忽略常亮请求，正常游玩 |

> 本应用**零外部网络请求**：不申请 `network.request`、`network.websocket`、`assets.remote`、`code.eval` 或任何设备硬件权限；字体通过包内 `assets` + `sdk.assets.readBytes()` + `FontFace` 加载，PixiJS v8 通过 `pixi.js/unsafe-eval` 消除动态 `Function`/`eval`。

## 本地开发与打包

### 1. 本地预览（不模拟平台 SDK）

```bash
npm run dev:mapp
```

访问 `http://127.0.0.1:5191/` 调试布局与游戏逻辑（处于本地预览模式）。

### 2. 构建正式包 `app.zip`

在 LINUX DO 个人资料的应用管理页创建应用并取得应用 ID（UUIDv7），将其传入环境变量或写入 `mapp/manifest.json`：

```bash
# PowerShell
$env:MINI_APP_ID="你的应用ID"; $env:MINI_APP_VERSION="1.0.0"; npm run build:mapp

# Bash / macOS / Linux
MINI_APP_ID=你的应用ID MINI_APP_VERSION=1.0.0 npm run build:mapp
```

产物输出在：
- `dist-mapp/web/`（基础文件 + `fonts/*.woff2`）
- `dist-mapp/package/app.zip`（由官方 `mapp/sdk/pack.mjs` 校验并打包）
- `dist-mapp/package/package.json`（含 `zip_sha256` 与 `zip_size`）

### 3. 构建沙箱调试包（含 inline source map）

```bash
# PowerShell
$env:MINI_APP_ID="你的应用ID"; $env:MINI_APP_VERSION="1.0.1"; npm run build:mapp:debug

# Bash
MINI_APP_ID=你的应用ID MINI_APP_VERSION=1.0.1 npm run build:mapp:debug
```

上传 `dist-mapp/package/app.zip` 至社区沙箱页签，在 `/apps-sandbox/<app-id>/<version>-<8-char-sha>` 中检查真实 SDK 能力与控制台日志。

## 提审前自查

- [ ] `mapp/manifest.json` 中 `id` 已替换为社区应用页面分配的真实 ID（非示例占位符）
- [ ] 使用正式构建（`npm run build:mapp`，非 `:debug`）生成 `dist-mapp/package/app.zip`
- [ ] 在沙箱中验证：首次渲染立即进入封面（`lifecycle.ready()` 正常结束）、游客模式、拒绝权限、全屏切换、切后台自动暂停、触摸摇杆拖拽与局外存档恢复均正常
- [ ] 若修改了任意中文文案，已重新运行 `npm run fonts` 并重新打包
