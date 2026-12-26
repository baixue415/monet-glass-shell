# M4 计划：并入 monet-ui-kit + 壳层四件（引擎统一 / 标准件替换 / 路由 / 持久化 / 撤销 / 命令面板）

> 状态：**✅ M4 全部完成（2026-12-26）**——M4a（88）· M4d（108）· M4b（119）· M4c（126）· M4e（138）· M4f（146，版本 0.1.0）。后续：R10 跨标签同步 / R11 导入预检 / R16 测试分层 → M5 按需。对应 `monet-ui-kit` 侧 PROGRESS 的 M4 行（S1-6 / S2-1 / S2-4 / S3-1 / S3-3 / R9 / R10 / R15）与本仓库 backlog R1 / R4 / R9 / R13 / R15 / R16。
> 完成判据（总）：`npm run check` 全绿（verify + smoke），smoke 87 → 预计 130+；键盘完整走通主路径；撤销 / 恢复可测；ARCHITECTURE / README / DECISIONS / ISSUES 同步。

## 0. 基线（2026-12-26 实测）

| 项 | 值 |
|---|---|
| monet-glass-shell | verify **5,279** ✓ · smoke **87** ✓ · `npm run check` 全绿 · main 与 origin/main 同步（355535d） |
| monet-ui-kit | **v0.4.0**（core 514,262 不变量 · 26 自检 · 98 smoke · 像素对账 PIXEL-AUDIT.md） |
| 引擎现状 | shell `app.js`（1,543 行）自带同一套求解（与 kit core.js 同源）；`verify.js` 用**源码正则**抽常量（ARCHITECTURE 技术债：镜像漂移风险） |
| 反馈现状 | 4 处原生 `alert()`（导出复制、包导入错误 ×2、图片解码失败）；无 toast / 确认对话框 / 撤销 |
| 未做 | URL 路由（R9）、持久化迁移（R1：`loadState` `v!==1` 直接忽略）、撤销栈（R15）、命令面板升级（R13） |

## 1. 切片（每片完成后 `npm run check` 全绿并独立提交）

### M4a 引擎统一：core 单源（落地 ARCHITECTURE 技术债 D5）· ✅ 已完成（2026-12-26）
- shell 增 `vendor/core.js`（自 monet-ui-kit v0.4.0 `src/core.js` 复制，头部标注来源与同步规则；`build.js` 内联进 shell.html）。
- `app.js` 删除本地 `solveGlass / solveBare / slotAlpha / coverRect` 等实现与 `TONES / LIGHT_TONES / TARGET_CR` 常量，改用 `window.MGS_CORE`；`buildPal` 继续用 MCU（`mcu.iife.js` 不动）。
- `verify.js` 改为**直接引用同一份 core**（不再源码正则镜像；断言结构与 5,279 项保持）。
- 验收：verify 5,279 ✓ · smoke 87 ✓（语义零变化）；ARCHITECTURE「已知技术债」表核销该行；DECISIONS 记录 D5 落地方式。

### M4b 标准件替换·第一批：反馈与确认（backlog R4 / Q36）· ✅ 已完成（2026-12-26，smoke 119）
- shell 的 `apply()` 增写 **49 个 `--md-sys-color-*`** 角色（`buildPal` 已有 CorePalette，按 kit theme.apply 同一角色集写 `:root`）；vendor kit 的 `tokens.css` + `kit.css` + `monet-kit.js`（纯净库，无图鉴）。
- 替换点（不动外观结构）：4 处 `alert()` → Kit `MonetKit.toast`（导入失败 error + 「重试」action、导出成功 success）；「清空用户覆盖」等破坏性入口补 Confirm Dialog（若现无确认）；设置页状态行内提示 → `.m-alert[inline]`（可选）。
- **控件级替换（原生 select/menu → Kit）不在本切片**：87 条 smoke 与 DOM 强耦合，逐条迁移放后半程。
- 验收：smoke 87 → 全绿 + 新增断言（hook `window.alert` 断言未被调用、导入失败出 error toast、导出出 success toast、确认对话框拦截危险操作）。

### M4c URL 路由白名单（R9 / Q40）· ✅ 已完成（2026-12-26，smoke 126）
- `?view=` 只接受 `MGS_DATA` 的 canonical view id（白名单），非法回退默认视图；pushState / popstate；「复制视图链接」按钮（成功 toast）。
- 与现有 `#s=` 外观状态 hash **并存**：路由只管视图，不迁参数；file:// 场景沿用 hash 兜底策略。
- 验收：smoke +N（非法 view 回退、合法切换、浏览器后退恢复、复制链接）。

### M4d 持久化 schema / 迁移（R1 / Q26–Q28）· ✅ 已完成（2026-12-26，smoke 108）
- `LS_KEY` 升 `mgs.state.v2`：v1→v2 迁移器（字段白名单 + sanitize + 非法回退默认）；坏 v1 / 坏 v2 一律回默认并写回合法 v2；URL `#s=` 参数与 `.pack` 导入共用同一 sanitize（`.pack` 沿用 `PARAM_LIMITS` 钳制 + schema 校验）。
- 验收：smoke +N（v1 存档迁移、坏档回默认、URL 非法值回退）；ISSUES Q26–Q28 关闭。

### M4e 外观撤销栈（R15 / Q36）· ✅ 已完成（2026-12-26，smoke 138）
- 撤销单元 = 一次外观意图：预设 / 滑杆（连续拖动 400ms 合并为一次）/ 槽偏移 / 色卡 / 取色策略 / 明暗 / alpha·blur·radius·shadow / 手选种子；数据与视图导航**不进栈**。
- Ctrl+Z 撤销、Ctrl+Shift+Z 重做；栈上限 50；撤销 / 重做出 Kit toast（action「重做」）；不抢输入框焦点。
- 验收：smoke +N（拖动合并、快照回滚、重做、栈上限、撤销后 saveState 与刷新一致）。

### M4f 命令面板升级（R13）· ✅ 已完成（2026-12-26，smoke 146）
- 现有命令框（空格进 comparing）升级为可执行命令：切视图 ×N、预设 ×N、导出包、打开设置、撤销 / 重做、明暗切换；↑↓ 选择、Enter 执行、Esc 关闭；执行后 toast 反馈。
- 验收：smoke +N（切视图、应用预设、撤销命令、Esc）。

**建议顺序**：M4a → M4d → M4b → M4c → M4e → M4f（引擎统一风险最大先做；a/d 独立；e/f 依赖 M4b 的 Kit toast）。

## 2. 待确认决策（默认已填）

| # | 决定 | 默认 | 备选 |
|---|---|---|---|
| D1 | core 单源同步方式 | shell 内复制 `vendor/core.js`，头部标注「复制自 monet-ui-kit vX，改动需同步」 | build.js 跨工作区读取 kit 仓库（路径脆弱，不推荐）；npm 依赖（违背零依赖，不做） |
| D2 | Kit 引入形态 | vendor `monet-kit.js` + `tokens.css` + `kit.css`（无图鉴 page.css）；`build.js` 内联 | 只引 core（M4b 就做不了） |
| D3 | M4b 替换深度 | 本轮只做反馈类（alert→toast、危险操作补确认）+ 写 49 角色；控件级（select/menu）推迟 | 本轮连控件一起换（smoke 大改，风险高） |
| D4 | URL 路由与状态 hash | `?view=` 只管视图白名单；`#s=` 继续管外观参数 | 合并为一个 URL schema（改动大，另一批） |
| D5 | 撤销范围 | 只覆盖外观 | 数据 / 导航也进栈 |
| D6 | 版本号 | shell 0.0.2 → **0.1.0**（M4 完成时）；kit 不动（若发现 kit 缺陷则出 patch） | — |

## 3. 风险与边界

- `shell.html` 单文件会从 ~212KB 涨到 ~520KB（monet-kit.js 306KB 内联）；Electron 本地无碍，Web 首屏变大——先内联，后续再拆。
- 87 条 smoke 与 DOM 结构强耦合：M4a/d/e/f 不动外观结构预期零语义变化；M4b 只在 alert/toast/确认处有新断言。
- 浮层在 shell 中沿用 kit 的静态回退 + 皮肤驱动（shell 的 13 目标求解保持自家 `apply()` 管线，M4a 只换纯函数实现，不换管线）。
- 不做：Electron 主进程、真实后端、控件级全量替换、`#s=` 迁移、跨标签同步（R10 留 M5）。
