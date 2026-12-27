# Electron 套壳与实测（R12 后清偿的「实测类」欠账）

> shell v0.5.0 起自带正式的 Electron 套壳与自动化实测。手动与自动两条路都已验证。

## 1. 运行（手动）

```bash
npm --prefix electron/deps install          # 首次：装 Electron 运行时（~190MB，走 npmmirror）
npm run electron                            # 单窗（可见）
npm run electron -- --windows=2             # 双窗：A 改外观 → B 出「另一窗口已更新外观」横幅
npm run electron -- --windows=2 --show      # 显式可见（自动化路径默认隐藏窗口）
```

双窗同开后：任意一窗调外观 / 密度 / 语言 → 另一窗出横幅 → 「采用最新」跟随；Ctrl+Shift+N 随时开新窗（可见模式注册）。

## 2. 自动化实测

```bash
node test/electron.js                       # spawn electron --remote-debugging-port → CDP 双连接 → 16 条断言
```

| 组 | 断言 |
|---|---|
| e1 启动 | `app://mgs` 协议加载、**真 localStorage 可用（不走 hash 降级）**、求解 13 目标 + 渲染就绪、第二窗同源 |
| e2 真实跨窗同步 | A 改 → **B 真窗出横幅（BroadcastChannel，非合成事件）**、状态不自动覆盖、收播不改 rev、采用后状态与 rev 对齐、A 无反向横幅（防乒乓）、A 保持自己改动 |
| e3 偏好跟随 | 密度随广播到 B 并采用（`data-density=spacious` + `--m-density=1.15`） |
| e4 壳内功能 | 动效三态、导入预检差异表（CDP 塞文件）→ 应用导入 → Ctrl+Z 整包撤销 |
| e5 持久化 | 窗口重载恢复、**应用重启后存档仍在**（优雅退出 flush） |

## 3. 目录与协议

```
electron/
  ├─ main.js          app://mgs 协议 serve 项目根 + 窗口管理 + Ctrl+Shift+N
  ├─ package.json     应用清单（main: main.js；无依赖——见下）
  └─ deps/            Electron 运行时依赖（node_modules 被 git 忽略；**故意装在应用目录内、
                        但用「deps/ 子目录」避开 require 的祖先链**——见「为什么」）
```

- **`app://mgs` 特权协议**（`standard + secure + supportFetchAPI`）：`protocol.handle` 把 URL 映射到项目根文件。这样 `location.protocol` 不是 `file:` → 走真 localStorage 路径（`shouldUseHash()` 为 false），且两窗同源 → BroadcastChannel 直接可用。
- **file:// 兜底保留**：直接双击 shell.html 时仍是 hash 降级模式（`#s=`），功能不缺，只是无跨窗/持久化优势。
- **为什么 deps/ 不装在 electron/ 根**：npm 的 `electron` 包（index.js 无条件导出 exe 路径）在祖先链上会**遮蔽内置 electron 模块**——`require('electron')` 拿到字符串、主进程直接崩。装进非祖先的 `deps/` 后走 Electron 内置注入，`require('electron')` 返回真 API。
- **另一个实测踩坑**：宿主环境注入 `ELECTRON_RUN_AS_NODE=1` 会让 electron.exe 退化为纯 Node——`test/electron.js` spawn 时显式清掉（`cleanEnv`）。

## 4. 边界

- `--user-data-dir=` 仅测试用（隔离 userData）；手动运行的存档在 `%APPDATA%/mgs-electron`。
- 自动化窗口 `show: false`（不干扰桌面）；截图/手验加 `--show`。
- Electron 下未测：托盘/多显示器/自动更新——模板后续按需加。
