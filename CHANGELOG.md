# 变更记录

格式：每个版本记录**做了什么**和**为什么这么定**。
后者比前者重要——踩过的坑不写下来，下一个人会再踩一遍。

---

# 变更记录

格式：每个版本记录**做了什么**和**为什么这么定**。
后者比前者重要——踩过的坑不写下来，下一个人会再踩一遍。

---

## v0.6.0 · 2026-12-27 · M6：离线状态条 + 全局结果页（R4 壳层缺口三件清其二，R14 精简版）

**做了什么**
- **网络状态条**：真实 `offline` / `online` 事件驱动（Electron 与浏览器都触发）——离线时 Kit `.m-alert[banner]` warning 横幅自动出现（标题/描述走 i18n），恢复自动收起并出 success toast；`applyNetState(forceOffline)` 信任事件结论。
- **全局结果页**（全屏 overlay + Kit `.m-error` 标准件）：三种系统态——**离线 / 403 无权限 / 500 出错**，各自独立文案（i18n）；动作「重试」（关回主界面，演示无真实请求）与「返回主界面」，Esc 可关；宿主网络层可直接 `__glass.result.show('403')`。
- **命令面板三条演示命令**：「演示结果页 · 离线 / 403 无权限 / 500 出错」（D17 模拟标准入口模式——结果页本身是标准件组合，无第二份逻辑）。
- vendor 同步 kit 0.6.0（monet-kit.js：M6 八件行为 + 25 图标；kit.css：八件样式 + 密度/动效令牌）。
- i18n 字典 +30 键（zh/en：网络条 4 + 结果页 6 + 动作 2 + 命令 3 + ……）。
- `npm run check`：verify **5,279** ✓、smoke 192 → **200** ✓（+8：offline/online 事件、结果页三态、重试/Esc/返回关闭）。

**为什么这么定（D24）**
- 离线状态条用**真事件**而不做模拟开关：Electron/浏览器语义一致、零假状态；结果页用**演示命令**而非真实网络错误源——模板的教学标本定位，宿主接自己的网络层时把 `__glass.result.show(kind)` 挂上去即可。
- 结果页全屏 overlay 而非路由视图：不占 `?view=` 白名单（M4c 语义不变），Esc/返回语义与浮层族一致。

**验收**：`npm run check` 全绿（verify 5,279 / smoke 200）；`node test/electron.js` 16/16 ✓ 不受影响。

---
## v0.5.0 · 2026-12-27 · Electron 套壳与实测（清偿「实测类」欠账）

**做了什么**
- **正式 Electron 套壳**：`electron/main.js` + `app://mgs` 特权协议（`standard+secure+supportFetchAPI`，`protocol.handle` 映射项目根）——`location.protocol` 走真 localStorage 路径（`shouldUseHash()` false），双窗同源 → **BroadcastChannel 直接可用**；`file://` 双击兜底模式保留。
- **多窗**：`--windows=N`、Ctrl+Shift+N（可见模式注册）、`--show`（自动化默认 `show:false` 不干扰桌面）、`--user-data-dir=`（测试隔离 userData）。
- **依赖布局**：Electron 运行时装在 `electron/deps/`（非祖先目录）——npm 的 electron 包 shim 在祖先链上会**遮蔽内置 electron 模块**（`require('electron')` 拿到 exe 路径字符串、主进程崩），装到非祖先目录即走内置注入；`electron/` 应用目录只留 main.js + package.json。
- **`test/electron.js` 自动化实测（16 条断言，零第三方依赖）**：spawn electron `--remote-debugging-port` → `/json/list` 找窗口 target → 每窗一条 CDP 连接——app:// 加载 / 真 localStorage / 真实跨窗 BroadcastChannel 同步（A 改 → B 真窗横幅 → 采用对齐 rev → 防乒乓）/ 密度偏好跨窗跟随 / 动效三态 / 导入预检往返（CDP 塞文件）/ Ctrl+Z / **窗口重载恢复 + 应用重启存档仍在**（优雅退出 flush localStorage——硬 kill 会丢最近写入，实测踩坑）。
- spawn 时清 `ELECTRON_RUN_AS_NODE`（宿主应用注入会让 electron.exe 退化为纯 Node——实测踩坑）。
- `npm run check`：verify **5,279** ✓、smoke **192** ✓ 无回归；`node test/electron.js` **16/16** ✓；`shell.html` 636 KB。

**为什么这么定（D23）**
- `app://` 而非 file://：套壳模板的核心卖点就是「真持久化 + 跨窗同步」，file:// 两样都没有；hash 兜底仍保留为「双击即开」场景。
- deps 与 app 分目录：单目录会让 npm shim 遮蔽内置模块（Electron 官方 quick-start 不踩是因为它的 app 与 deps 同级布局由 electron.exe 特判——实测本布局必须分离）。
- 实测断言只承诺「行为」不承诺「性能」：Electron 下求解性能与 Chrome 一致（同一内核），不另设基准。

**验收**：`node test/electron.js` 16/16 ✓（真实双窗 + 持久化 + 导入预检 + 键盘）；`npm run check` 全绿。手动：`npm run electron -- --windows=2 --show`。

---
## v0.4.0 · 2026-12-27 · R12-PREFS：界面密度 + 减少动效（Q42 第二半，R12 全部收口）

**做了什么**（依赖 kit 0.5.0 密度令牌正规化，vendor/kit.css 已同步）
- **设置面板两个偏好 segment**（shead-act，与语言 segment 并列）：「界面密度」紧凑 / 标准 / 宽松（`data-density=compact|normal|spacious`）、「减少动效」跟随系统 / 减少动画 / 完整动画（`data-motion=system|reduce|full`）；i18n 字典 +16 键（zh/en），切换出 toast。
- **密度生效链**：`html[data-density]` → kit 0.5.0 令牌层（Kit 组件间距/控件高随档缩放）+ shell app.css override 块（设置面板 sbody/shead/cols/col-left/section h3/sl/pack/pcard 主区块，紧凑/宽松两档 ~16 条）；**44px 热区与字号阶不缩**。
- **减少动效生效链**：`html[data-motion]` → kit 动效三态（reduce 强制停过渡/动画；full 可豁免 OS 减少）。
- **存档 v2 新增 `density` / `motion` 字段**：sanitizeState 枚举校验（非法丢弃回默认）→ applySanitizedState（boot/adopt 不落盘）→ syncControls 保持 `<html>` 属性与 segment 高亮；UI 切换走 saveState + rev 广播——**跨标签横幅采用即跟随偏好**（与外观/语言同语义）；`__glass.prefs = { set, get }` 钩子。
- `prefers-contrast: more` shell 侧消费：outline-variant 强化到 outline + `--line` 分明暗模式强化。
- `npm run check`：verify **5,279** ✓、smoke 184 → **192** ✓（+8：密度三档 data-density/--m-density/控件高缩放/44px 不缩/toast、存档持久化刷新恢复、动效三态 reduce 停过渡/full 恢复、非法值回退不炸、跨标签采用跟随偏好）。

**为什么这么定（D22）**
- 密度正规化放 kit 令牌层（kit 0.5.0，`--m-density` 乘数沿用 `--m-radius` 先例）：Kit 组件与壳一体响应，不做第二套密度系统；标准档 = 1 → 渲染零变化。
- 密度不缩字号、不缩 44px 热区：可读性与触达是无障碍不变量。
- 动效三态而非开关：`full` 让「OS 要求减少」的场景仍可豁免（演示/截图）；`prefers-contrast` 无手动开关（系统偏好已是正确来源）。

**验收**：`npm run check` 全绿（verify 5,279 / smoke 192）；`shell.html` 636 KB。勘测订正：计划稿称 `--m-h-*`「0 定义」为勘测工具误报——实际已有定义（28/34/40px），密度工作将其 calc 化，标准档零视觉变化。

---
## v0.3.0 · 2026-12-27 · R12：i18n 文案字典与语言切换（Q42 第一半）

**做了什么**
- 新增 `i18n.js`（壳自己的文案字典与切换 API，`build.js` 内联；不进 `vendor/`——vendor 只放 kit 单源副本）：
  - `MGS_I18N` 字典 **zh-CN / en 两套全量（193 key × 2）**；`t(key, params)` `{name}` 占位；缺 key 回退链 当前语言 → en → zh-CN → key 本身。
  - 静态水合：`data-i18n`（textContent）/ `data-i18n-aria`（aria-label）/ `data-i18n-title`（title）——index.html **64 处标注**。
  - 语言解析：`?lang=` URL 参数 > 存档 `lang` 字段 > **默认 zh-CN**（中文是产品默认，英文是显式选择；不读 navigator.language，避免环境差异）。`sanitizeState` 枚举放行 `lang`。
  - `setLang(lang)`：`<html lang>` 同步 → 静态重水合 → 对比浮标（CSS `content` 走 `--compare-tip` 变量）→ `onChange` 回调（app：syncAll + buildPresets/buildWalls + renderView(fromPop) + langSeg 同步 + document.title；`persist !== false` 时落盘存档并随 rev 广播到其他标签）。
- 动态文案 **159 处** `I18N.t()` 化：toast / 确认对话框 / 命令面板 label / AA 与提示条 / 包表 / 壁纸名 / 预设名 / 求解目标名 / 导入预检 / 撤销重做——zh 值逐字保留原文（既有断言零改动通过）。
- 语言切换入口三个：**设置面板「语言 · 中文 / English」segment**（shead-act）+ **命令面板两条「语言」命令** + `?lang=` URL 参数。
- 设置页导航从「按 zh 文本查找」改为 `data-page` 标识符（语言切换不再破坏页面路由）；`PAGE_STUBS` 文案表退役进字典。
- `npm run check`：verify **5,279** ✓、smoke 174 → **184** ✓（+10：zh/en key 集合一致、DOM 标注无孤儿 key（首跑就逮住漏掉的 dlg.help 两键）、`?lang=en` 直达、en 动态文案（AA/提示/包表/命令面板——业务名保留）、segment 切回中文 + toast、存档持久化 + 刷新恢复、缺 key 回退、帮助表随语言、语言命令）。

**为什么这么定（D21）**
- **业务文案不进字典**（D3）：`demo-data.js` 就是数据层（M5a 已证明可整体替换），UI 字典管 UI 词——两套系统会打架。
- **不读 navigator.language**（改自计划原稿「存档 > URL > 浏览器语言」）：无头测试环境 locale 不可控、且中文模板的英文是显式选择——URL > 存档 > 默认 zh-CN 三级足够，且与 M4c 的「URL 覆盖存档」约定一致。
- **静态标注用 data-i18n 而非 selector 映射**：自文档、可被 smoke 扫孤儿 key（首跑即抓出 2 个漏标）。
- **语言切换走 saveState/rev 广播**：与其他窗口同步语义一致（对方出横幅、采用即跟随语言）；boot/adopt 路径 persist:false 不落盘、不广播。

**验收**：`npm run check` 全绿（verify 5,279 / smoke 184）；`shell.html` 628 KB。宿主加第三语言 = 往 `MGS_I18N` 加一个同结构字典（key 集合与 zh-CN 一致即可，smoke 会校验）。

---

## v0.2.0 · 2026-12-26 · M5c：导入预检 / 导出下载 / 快捷键帮助 —— M5 收口

**做了什么（R11，Q26 / Q36 残留全部关闭）**
- **导入预检差异表**：导入 `.pack` 不再直接生效——先弹 `#dlg-import`（Kit dialog 标准件），逐字段对比**净化后**的包与当前覆盖（`alpha 0.78 → 0.42`），被「我的覆盖」遮蔽的字段如实标注「导入后不生效」，desc 标注「将忽略 N 个未知/非法字段」；「取消 / 关闭 / Esc」不动文件，「应用导入」才落层。
- **导入可撤销**：`applyImportedPack` 先 `intentUndo('import')`；撤销快照从「user 五字段」**扩展到「user + order + customs（导入层清单）」**——Ctrl+Z 整包回退（层一起移除），Ctrl+Shift+Z 重做。还原层清单时只补还存在的层（已撤销的导入不能回魂——首版这里漏了存在性校验，smoke 抓出）。
- **导出可靠下载**：`exportPack()` 默认 `Blob + a[download]` 下载 `my-overrides.pack`（API 异常时回退剪贴板并 warning）；「复制覆盖包 JSON」降级为命令面板命令（`exportPack('copy')`，包构建仍单源）。
- **快捷键帮助 `?`**：非输入态按 `?` 打开 `#dlg-help`（Kit dialog）：Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y / Ctrl+K / Ctrl+, / Space 对比 / Esc / ?；文本框聚焦时 `?` 是字符、不劫持；命令面板新增「快捷键帮助」命令。
- `npm run check`：verify **5,279** ✓、smoke 160 → **174** ✓（+14：下载产物 + 内容校验、往返 导入→差异表→取消不落层→应用→撤销整包回退→重做、未知字段标注、`?` 三态、命令面板两条新命令）；既有 4 处成功导入测试补「应用导入」确认步骤。

**为什么这么定（D20）**
- 预检对比**净化后**的值（D4 既定）：把将被丢弃的非法字段也展示出来只会误导。
- 撤销快照扩展到层清单而非「导入前删层」：导入只是把层写进 LAYERS/LAYER_ORDER——快照本来就该覆盖全部可变外观状态；旧快照无这两个字段 → 还原时保持现状，向后兼容。
- 导出默认下载（D5 既定）：文件是可靠产物（可再导入、可分享、不依赖剪贴板权限）；剪贴板降级为命令 + 失败兜底。

**验收**：`npm run check` 全绿（verify 5,279 / smoke 174）；`shell.html` 604 KB。

## M5 收口（2026-12-26）

M5 三片全部完成：**M5a 测试分层**（expect.js 推导层，Q31 answered）· **M5b 跨标签同步**（rev + 双通道 + 恢复横幅，Q41 answered）· **M5c 导入预检/导出下载/快捷键帮助**（Q26/Q36 残留关闭）。shell 版本 0.1.0 → **0.2.0**。至此 v0.0.4 对齐 backlog 的 A 级与 B 级需求（R1–R11、R13–R16）全部落地或有明确 N/A 理由（R12 i18n 自用中文不做、R14 完整故障注入面板暂缓——kit 图鉴已有最小版）。

---

## 2026-12-26 · M5b：跨标签同步（R10 / Q41）——横幅提示，不自动覆盖

**做了什么**
- 存档版本号：`saveState()` 每次写入自增 `rev` 并记 `savedAt`；`sanitizeState` 白名单放行两字段（旧档 / v1 迁移无 `rev` → 0）。`__glass.state` 暴露 `rev / savedAt`。
- 双通道 + 兜底：`BroadcastChannel('mgs.sync')` + `storage` 事件互为冗余；**窗口 focus / 回到可见时按 rev 对账**——两条事件通道都失效（或 file://）也能发现落后。
- 恢复横幅（Kit `.m-alert[banner]` 标准件，固定于内容区顶部 `#syncBanner`，不随视图重渲染）：「另一窗口已更新外观（HH:mm）· **采用最新** / **保持当前**」。
  - **采用** = 从 localStorage 读回 → `sanitizeState` → `applySanitizedState`（与 loadState 共用同一套字段语义）→ `syncAll` 重求解；**不回写、不广播**——存储里已是同一份，回写会让对方窗再弹横幅（乒乓）。`S.rev` 对齐远端值。
  - **保持** = 记住该 rev（`SYNC_LAST.ignored`），同一改动不再提示；对方**再改一次**（更高 rev）重新提示。点 X 关闭等同保持。
- 过期防护：`rev ≤ S.rev`（本窗更新）或已提示 / 已保持的 rev 直接忽略。
- `__glass.sync` 钩子：`pending / lastRemoteRev / lastPost / note / adopt / keep`（测试与宿主驱动）。

**为什么这么定（D19）**
- **横幅提示而非自动覆盖**（M5-PLAN D2 / 基线 G2/G3「提示刷新或合并」）：自动覆盖会丢掉本窗口未落盘的操作；外观是单值状态，字段级合并没有意义。
- **采用不回写**：A 改 → B 提示；若 B 采用时再 saveState，A 会立刻收到「B 更新了」——两个窗口互相弹横幅。采用只是「读回同一份存储」，天然落盘。
- **rev 对账兜底**：file:// 下 localStorage 跨导航读不回、BroadcastChannel 行为依浏览器而定；focus 对账在「存储可写」的场景始终可用（smoke 已验证 file:// 路径）。真实双标签 e2e 依赖浏览器多 target，留手动验证；smoke 用「先写 localStorage 再派发 storage 事件」的真实序列覆盖处理逻辑。

**验收**：`npm run check` 全绿 —— verify **5,279** ✓、smoke 150 → **160** ✓（+10：rev/savedAt 落盘与广播、storage 事件 → 横幅且不自动覆盖、采用后状态与 rev 对齐且不回写、保持后同 rev 静默 / 更高 rev 再提示、过期 rev 忽略、focus 对账兜底 + 采用、横幅不随视图切换丢失、file:// 对账）。

---

## 2026-12-26 · M5a：测试分层（R16 / Q31）——期望值推导层

**做了什么**
- 新增 `test/expect.js`：Node 侧加载 `demo-data.js`，推导出全套期望值——产品名、rail/tabs 视图集与 label、每视图卡片数、问候语、最近打开行数/标题、**求解目标数公式**（框架常量 5 = 侧栏 + 标签栏 + 命令框 + 最近打开 + 问候区，加当前视图卡片数）。
- `smoke.js` 里 **35 处**演示数据期望（7+5 处计数、全部硬编码文案）改为 `EXP.*` 推导；测试自造数据（[8]/[8b] 的 a/b 数据、导入包）保持字面量——那是测试作者的数据，不是被测依赖。
- 新增 **[8c] 换演示数据**用例（+4）：`setData` 传入修改副本（2 视图 / 3+1 卡），产品名 / 默认视图 / 问候 / 卡片数 / 目标数全部随数据推导，切视图后仍全达标，最后还原默认。
- `npm run check`：verify **5,279** ✓、smoke 146 → **150** ✓。

**为什么这么定（D18）**
- 分层的关键是**期望值来源**，不是文件拆分：Q31 的痛点是「宿主替换 demo-data.js 后回归大面积变红」——只要期望值从数据推导，单文件 smoke 照样数据无关。
- 求解目标数公式 `5 + 卡片数` 作为**框架不变量**写进 expect.js 注释：collect() 的容器目标（侧栏/标签栏/命令框/最近打开）+ 问候区裸文字，由 index.html 结构决定，与数据无关。

**验收证据（换数据实验）**
- 把 `demo-data.js` 真的替换成宿主数据（product 改「宿主壳」、概览 8 卡 → 7 卡、最近打开改名）并重建 shell.html：**150/150 全绿**，一行测试不改。
- 实验顺带暴露并修掉 5 处漏网的纯数字硬编码（早期 Q 段的 13/8/12 计数）——这正是 R16 想抓的问题。
- 还原默认数据：verify 5,279 ✓ + smoke 150 ✓。
- 注意：smoke 测的是构建产物 shell.html（demo-data 内联），改数据源后必须先 `node build.js`。

---

## 2026-12-26 · v0.1.0 · M4f：命令面板升级（命令框 → 可执行命令）—— M4 收口

**做了什么**
- `commandList()` 按 `MGS_DATA` 动态生成：**前往视图** ×N（rail + tabs 去重）、**套用预设** ×4、**撤销 / 重做**、**明暗 · 深色 / 浅色**、**打开外观与皮肤设置**、**导出覆盖包到剪贴板**。
- 命令框（`#cmdInput`）聚焦 / 输入即弹出下拉（`#cmdPalette`）：按输入过滤；**↑↓ 选择（循环）、Enter 执行、Esc 关闭并清空**；外点关闭；无匹配显示「没有匹配的命令」占位，Enter / 点击无副作用（Q37 命令框部分）。
- **执行方式 = 点一下既有的标准入口**（rail 项 / 预设按钮 / modeSeg / 撤销栈 / openSettings / exportPack）：撤销栈意图、落盘、换肤、可访问性全部单源，不在面板里复制第二份逻辑；执行后出 Kit toast（切视图 info / 预设 success / 撤销 info 带「重做」/ 明暗 info）。
- `app.css` 增 `.cmdpal / .cmdi`（跟随壳的 --bg/--fg/--line/--shadow 令牌）。
- **M4 收口**：按 DECISIONS D6，shell 版本 0.0.2 → **0.1.0**。M4 六切片全部完成（M4a 引擎单源 / M4d 持久化 v2 / M4b 标准件反馈 / M4c 视图路由 / M4e 撤销栈 / M4f 命令面板）。

**为什么这么定**
- 执行「模拟点击既有入口」而不是复制第二份 mutation 逻辑：预设 / 视图 / 明暗的意图、撤销栈挂钩、落盘都在入口处（M4e 已挂 `intentUndo`），面板复制一份就会双份意图 / 双份落盘。
- 命令清单动态生成而非硬编码：`MGS_DATA` 换了导航 / 视图，命令自动跟随（与路由白名单同一原则）。
- 保留模块卡过滤行为 + 新增命令层：过滤是既有能力（Q37 的空结果问题另由占位行兜住），不混在一个交互里。

**验收**：`npm run check` 全绿 —— verify **5,279** ✓、smoke **146** ✓（138+8：聚焦列命令 / 过滤 / Enter 执行切视图与预设 / 撤销命令 / 明暗 / Esc / 无匹配占位）。

---

## 2026-12-26 · M4e：外观撤销栈（Ctrl+Z / Ctrl+Shift+Z）

**做了什么**
- 快照双栈撤销：撤销单元 = 一次外观意图——预设 / 参数滑杆（**连续拖动 400ms 合并为一次**）/ 槽偏移（同样合并）/ 色卡 / 取色策略 / 明暗 / 清除覆盖；数据与视图导航不进栈。快照范围 = `LAYERS.user`（params / slots / mode / seedMode / manualSeed）。
- `intentUndo(key)` 在变更前压入「前」快照（key 相同且 <400ms 的意图合并）；`undo / redo` 双栈互换，上限 **50**；还原走 `applyUserSnapshot`（含 seedRuleChanged → 重取色 → apply → 落盘）。
- 键盘：`Ctrl+Z` 撤销、`Ctrl+Shift+Z` / `Ctrl+Y` 重做；**文本输入里不抢**（交给原生撤销，range 滑杆除外）；撤销 / 重做出 Kit toast（互为 action「重做 / 撤销」）。
- `clearUser` 入栈：清除覆盖 / 恢复推荐值现在**可撤销**（确认对话框文案同步改为「可用 Ctrl+Z 撤销」）。
- `__glass.undo` 暴露 `undo / redo / intent(key) / depth()`（宿主与测试钩子）。
- `test/smoke.js` 126 → **138**：拖动合并 / Ctrl+Z 与 Ctrl+Shift+Z / 预设与色卡与明暗入栈还原 / 撤销后落盘一致（刷新验证）/ 文本框不劫持 / 栈上限 50 / 撤销到底空操作。

**为什么这么定**
- 快照模型而不是命令反演：外观意图会级联（seedMode 变化触发重取色），反演命令需要为每个入口写逆函数；`LAYERS.user` 只有 5 个字段，快照便宜且天然原子。
- 合并按「key 相同 + 400ms」而不是计数：滑杆一次拖动触发几十个 input 事件，必须并成一次；不同滑杆 / 不同意图不合并。
- 「首屏不落盘」不变量保持：undo/redo 还原后走 `saveState()`，仍是用户操作入口。

**验收**：`npm run check` 全绿 —— verify **5,279** ✓、smoke **138** ✓（126+12）、`shell.html` 561.7 KB。

---

## 2026-12-26 · M4c：URL 路由白名单（?view= + pushState / popstate + 复制链接）

**做了什么**
- `boot()` 读取 `?view=`：经 `viewIdFor()` **白名单校验**（必须是 `MGS_DATA` 的 canonical view id），合法则覆盖存档视图直达；非法值忽略回默认（Q40 的 deep link / 分享缺口）。
- `renderView()` 里 canonical 视图切换时 `pushState({ view }, '?view=…')`（`pushView`）：与当前地址相同不重复入栈；模块详情等**兜底页不路由**（白名单外不进历史）。
- `popstate` → 按 `event.state.view` / URL `?view=` 恢复视图（`fromPop: true`：不落盘、不推历史）；后退 / 前进都能回到对应视图。
- 顶栏新增 **「复制视图链接」** 按钮（`#copyViewBtn`）：复制 `?view=<当前 canonical id>`（保留 `#s=`），成功 / 失败走 Kit toast。
- **与 `#s=` 并存**：路由只管视图；外观参数仍走存档 / hash，两套互不迁移。`file://` 下不 pushState（`?view=` 仍可直达，视图随存档 / hash 恢复）。
- `test/smoke.js` 119 → **126**：合法直达 / 非法回退 / pushState / 后退恢复 / 前进 / 复制链接内容与 toast / file:// 直达不抛错。

**为什么这么定**
- 路由白名单复用 `viewIdFor`（数据层的 canonical id 解析）而不是另写正则：`MGS_DATA` 换了视图，路由白名单自动跟随，不会出现「URL 允许但页面不存在」。
- 只路由视图、不迁外观参数：`#s=` 是整包状态（体量大、含自定义包定义），塞进每条历史记录会让后退/前进变成外观重置；视图是轻量、可分享的坐标（对应 v0.0.4「只把适合分享的状态编码进 URL」）。
- `S.booted` 门槛：首屏 `buildModules` 的 renderView 不推历史，避免「打开页面就多一条历史记录」。

**验收**：`npm run check` 全绿 —— verify **5,279** ✓、smoke **126** ✓（119+7）、`shell.html` 561.7 KB。

---

## 2026-12-26 · M4b：标准件反馈替换·第一批（49 角色 + Kit toast / 确认对话框）

**做了什么**
- `apply()` 第 2 阶段新增 **`writeRoles()`**：`SchemeTonalSpot(S.hct, dark, 0) → MaterialDynamicColors` 把 **49 个 `--md-sys-color-*`** 写进 `:root`（与 monet-ui-kit theme.apply 同源），随种子 / 明暗 / 壁纸换肤实时刷新；`colorScheme` 同步。
- vendor 引入 kit 的 `monet-kit.js`（纯净库，无图鉴）+ `tokens.css` + `kit.css`（`build.js` 内联，+346KB）；`boot()` 里 `MonetKitLib.start(document)` 绑定标准件。
- **4 处原生 alert 全部下岗**：导出复制 → success toast（剪贴板拒绝 → warning）；导入失败（非 JSON / 非包定义 / 缺内容 / 缺 id）→ error toast，前两类带「重试」action（重置 input 后重开文件选择）；壁纸读取失败 → error toast。
- **破坏性操作补确认对话框**（Kit `[data-m-dialog]` 标准件 + `confirmAction()` 动态文案）：「恢复推荐值」「清除我的覆盖」先弹确认（danger 按钮），取消不执行、确认后执行并出 success toast。
- `test/smoke.js` 108 → **119**：49 角色写入、MonetKitLib 可用、hook `window.alert` 全程 0 次、error/success toast、确认对话框打开 / 取消保留 / 确认执行、恢复推荐值两步化。

**为什么这么定**
- 只写 49 角色、不调 kit `createTheme()`：壳已有自己的三层包引擎与 `apply()` 管线，两套主题运行时并存会打架；角色由壳的 seed / mode 驱动，Kit 标准件只消费变量。
- alert → toast 不换 UI 结构：87 条旧断言与 DOM 强耦合，本切片只动反馈出口，控件级替换（select / menu）留给后半程。
- start() 必须在 boot()（DOM 就绪）里调：脚本解析期调用会漏绑尚未解析的 `#dlg-confirm`（首个探针里对话框 state 一直为 null 的根因）。

**验收**：`npm run check` 全绿 —— verify **5,279** ✓、smoke **119** ✓（108+11）、`shell.html` 559.1 KB（+kit 346KB）。

---

## 2026-12-26 · M4d：持久化 schema v2 / 迁移器 / 三入口共用净化（Q26–Q28）

**做了什么**
- 存档升级 **schema v2**：`LS_KEY` → `mgs.state.v2`；`loadState` 读取顺序 = URL hash → v2 存档 → **v1 旧档迁移**；迁移不覆盖/不删除 v1（可回滚），首次用户操作后状态自然落盘为 v2（保持「首屏不落盘」不变量）。
- 新增统一净化层（`sanitizeState / sanitizePackDef / sanitizeSlots / sanitizeMode / sanitizeSeedMode / sanitizeWall / sanitizeManualSeed`）：URL `#s=`、localStorage 存档、`.pack` 导入三入口共用；字段白名单 + 枚举校验 + 钳制——未知参数/槽丢弃（`normalizeParams` 只认 `PARAM_LIMITS`）、slots 钳 ±40%、`shadow` 钳到 0/1/2 离散档、mode/seedMode/wall/view 逐项校验、`order` 去重截断。
- `normalizeData` 重写为**逐项校验 + 纯构建**：nav 项必须有 id 且指向存在的视图（悬空导航/最近打开逐条过滤）、mods 非数组不抛错、`setData` 变为原子替换（构建失败保留原数据并返回 false）——Q28。
- `importPack` 改走 `sanitizePackDef`（mode/seedMode 白名单、version 截断 16 字符、manualSeed 经 `parseSeed`）；`normalizeSlots` 并入 `sanitizeSlots` 后删除。
- `boot` 的 URL 参数（`?a/blur/r/wall/mode`）逐一净化：`?a=abc` 不再产生 NaN、`?wall=nope` 不再启动中断、`?mode=bogus` 回退跟随系统——Q27。
- `__glass.state` 增加 `wall` 字段（只读，供测试与宿主脚本核对壁纸选择）。
- `test/smoke.js` +20 断言（88 → **108**）：v1 迁移生效且 v1 保留 / 首次操作落盘 v2 / 坏档逐字段回退 / URL 非法回退与合法生效 / 导入越界包净化 / setData 原子与悬空数据过滤。

**为什么这么定**
- 迁移策略选「v1 只读迁移、不删除旧键」：迁移失败可回滚，旧版本程序仍能读 v1；写回时机遵守「首屏不落盘」不变量（写 v2 发生在首次真实用户操作）。
- 净化收敛到一个模块而不是三处各写各的：Q26/Q27 的根因就是入口之间校验不一致。
- `shadow` 在 normalizeParams 里取整而不是改 PARAM_LIMITS：它本质是 `SHADOWS[0..2]` 的离散索引，连续量程是历史误设。

**验收**：`npm run check` 全绿 —— verify **5,279** ✓、smoke **108** ✓、`shell.html` 208.3 KB。

---

## 2026-12-26 · M4a：求解数学单源到 vendor/core.js（monet-ui-kit core）

**做了什么**
- 新增 `vendor/core.js`：monet-ui-kit v0.4.0 `src/core.js` 的脚本化副本（ESM → IIFE，仅去 `export` 并挂 `window.MGS_CORE`，算法逐字未改）；`build.js` 内联进 shell.html（+8.0 KB）。
- `app.js` 删除本地求解实现（`clamp / lin / lum / contrast / argbToRgb / rgbToArgb / toHex / hexToRgb / mix / rgba / TARGET_CR / slotAlpha / TONES / LIGHT_TONES / coverRect / solveBare / solveGlass` 与 `sampleRect` 的采样循环），改为 `window.MGS_CORE` 解构 + 薄适配（`solveGlass(B, a, auto, off)` → `CORE.solveGlass(B, {…, light: S.activeMode, neutral: nToneRgb, toneOf})`）；壳特有的上下文（中性板 `S.pal.n1`、HCT `toneOf`、明暗）留在壳里。
- `verify.js` 改为直接加载同一份 `vendor/core.js` 测真实实现；不再源码正则镜像 `solveGlass / solveBare / slotAlpha`（仅 solveBare 候选集清单仍从 core 源码抽取作诚实性参照）。
- `test/smoke.js` +1 断言：`window.MGS_CORE` 存在且被页面使用（87 → 88 项）。

**为什么这么定**
- 落地 ARCHITECTURE 技术债 D5 / ISSUES Q17（触发条件「再次出现求解逻辑漂移」已成立：monet-ui-kit 与本仓各持一份同源求解）。
- 选「复制 + 同步规则」而非跨工作区读取或 npm 依赖：保持本仓零依赖、离线可构建；kit 侧有 51 万+ 不变量与像素对账，算法改动先在那边验证再同步本仓副本（见 DECISIONS D12）。
- 保留壳的 `apply()` 管线与槽上下文不换：M4a 只统一纯函数，管线与状态模型属于后续切片（见 docs/M4-PLAN.md）。

**验收**：`npm run check` 全绿 —— verify **5,279** ✓（断言数不变）、smoke **88** ✓（87+1）、`shell.html` 203.8 KB（+8.0 KB core）。

---

## 2026-12-19 · 需求对齐：v0.0.4 前端交互映射 × 本项目（分析）

- 新增 `docs/REQ-ALIGNMENT-v0.0.4.md`：14 条判断标准逐项打分、14 类数据适用性（本壳只承载 #1 标量 / #2 列表 / #10 极简文件 / #13 Schema 配置）、四层动作与六横切轴现状、S1–S4 取舍（采纳/最小采纳/N/A+理由）、角色 5 主类 × 组件族 6 类 × 数据 14 谱系三轴对照、候选需求 R1–R16 分层 A/B/C 与路线建议
- 新登记 Q36–Q42（全部 open）：反馈单一且破坏性无撤销（6 alert/0 confirm/0 Toast）、空载错状态缺失（过滤无结果空白无 CTA）、保存失败静默 + URL 整包进 hash、键盘/读屏/触控热区不达标（40/63 <44px、0 label、0 aria-live）、视图不可分享不可后退、多标签无同步、i18n/契约基座缺位
- 证据：`EVIDENCE/20261219-T7-gap-test.json`、`EVIDENCE/probes-20261219/gap.js`；未改动源码与 `shell.html`｜依据：D10、Q36–Q42
- 用户拍板「先只归档」：v0.0.4 原文 + 配套 P0 目录复制进 `docs/refs/`（只读，含来源/sha256）；R1–R16 写入 `PLAN.md` 候选 backlog（不转 todo/不排期）；DECISIONS D11｜依据：D11

---

## 2026-12-19 · 阶段二：隐式不变量 / 硬编码 / 组件分类 / 联动审计（只读）

- 新增 `docs/UI-AUDIT.md`：54 条隐式不变量（成立 25 / 条件 10 / 反例 18 / 未证 1）、硬编码判定矩阵、5 主类组件分类（19 蓝图 / 实例盘点）、29 行联动矩阵
- 新登记 Q18–Q35（全部 open，待拍板修复）：shadow 死控件、radius 局部覆盖、候选色卡重算漂移、seedSeg 缺 manual 态、预设高亮漏 shadow、过滤×resize 结果陈旧、遮罩无隔离、层序破坏契约、导入包枚举/量程未校验、URL/存档未净化（P0 启动崩溃/NaN 假对比度）、数据层非原子、浅色 aafoot 对比度 2.12:1、上传壁纸不持久化、smoke 耦合演示数据、配置重复/死资产、文档 4 处不一致、比较态丢 keyup、混合档脚注错位
- 证据：`EVIDENCE/20261219-T6-audit*-test.json`、`20261219-T6-count-test.json`、`20261219-T6-shot-*.png`、`probes-20261219/`；未改动源码与 `shell.html`｜依据：Q18–Q35 / T6–T9

---

## v0.0.2 · 2026-12-19 · debug 修复 + 端到端回归 + 可替换数据层

点开就坏、刷新就丢、裸文字崩、空格被吞的一轮修补；同时把演示内容收进数据层，并补上「一条命令能复跑」的回归。
（问题编号对应 `ISSUES.md`，证据在 `EVIDENCE/`，取舍见 `DECISIONS.md`。）

### Fixed（P0）
- **刷新不恢复 + 启动即清空存档**（Q1）：`loadState()` 定义后从未调用；且 `boot()` 经 `buildModules()→renderView()` 先跑了 `saveState()`，把空的 user 层写回存储。
  → `boot` 首步 `loadState()`，`renderView()` 不再落盘（落盘只在用户操作入口）；`S.auto` 一并入库（Q9）。
- **不透明度 0（裸文字）抛 TypeError 中断 `apply()`**（Q2）：`renderMini()` 对 `solveBare` 返回的 `G:null` 调 `rgba()`。
  → 裸文字时迷你预览与卡片按透明画；实测 13 项结果、12 个 `.bare-el`、0 异常。

### Fixed（P1）
- **从裸文字切回玻璃后卡片边框永久透明**（Q3）：bare 分支写了 inline `borderColor:transparent` 不复位 → 玻璃分支清空 inline，让 `var(--line)` 接管。
- **命令框打不出空格**（Q4）：全局空格监听（按住看极简档）没排除输入焦点 → INPUT/TEXTAREA/SELECT/contenteditable 放行；非输入焦点仍可按住对比。
- **手选色卡 / 点预设 / 切取色策略不落盘**（Q5）：三入口补 `saveState()`。
- **恢复推荐值后调色板停在旧手选种子**（Q6）：`clearUser()` 先 `buildPal` 后 `syncAll` 顺序反了 → 抽出 `syncSnapshot()` + `seedRuleChanged()`，`syncAll()` 发现 `seedMode/manualSeed` 变了才自动重取色；三处入口统一走 `syncAll()`。
- **组件微调 rail 槽滑杆被钳在 −18%**（Q7）：量程 ±18% 装不下默认 −28/−30% → 量程放宽到 ±40%。
- **导航高亮不一致**（Q8）：抽屉叫「数据」标签叫「数据看板」靠单向别名表；最近打开/卡片点开无映射 → 视图改 canonical id，抽屉/标签/最近打开都认 id，`renderView()` 两侧同亮（兜底详情页 `keepNav` 留在所属分区）；明细/最近打开由数据声明。
- **自动抬升循环永远到不了 1.0**（Q11）：`Math.min(a0+.05,.99)` 起、`1.001` 止的浮点累加 → 改整数步进 `step/20`（step ≤ 20），兜底不再出现「实际达标却标 ok:false」；文案改为「即使抬到 100%」。
- **导入包忽略 `manualSeed`**（Q10）：解析 `'#rrggbb'`/ARGB 数字，`resolveLayers` 认 `manualSeed`；params/slots 只收数值并钳制（`PARAM_LIMITS`）。
- **构建的 `$` 替换隐患**（Q12）：`build.js` 改为函数替换 + 校验占位存在，缺 marker 直接报错退出；新增 `demo-data.js` 内联。
- **`verify.js` 覆盖盲区与常量漂移**（Q13）：从 `app.js` 源码抽取 `TARGET_CR` / `TONES` / `LIGHT_TONES` / `slotAlpha` / solveBare 候选集，新增 1920 例 `solveGlass` 扫描 + 裸文字最优性检查；断言失败退出码 1。
- **移除死按钮 `.tab.add`**：原本点击无任何反应（违反禁区）→ 连同 CSS 一起删除（Q16，见 DECISIONS D6）。

### Added
- **`demo-data.js`（`window.MGS_DATA`）**：产品名 / 用户 / 导航 / 视图 / 最近打开全部集中此文件；`demo-data.js` 只声明结构与文字，不写颜色。`renderNav()` / `renderRecent()` 由数据渲染，事件统一委托；新增 `__glass.setData()` 运行时整体替换（Q15）。
- **`test/cdp.js` + `test/smoke.js`**：零第三方依赖（Node 内置 + 本机 Chrome/Edge，可用 `CHROME_PATH`），真实打开 `shell.html` 跑 87 项断言；`--shots` 存截图到 `EVIDENCE/`。
- `package.json`：只有 `build / verify / test / check` 脚本别名，无依赖树。
- `__glass.pure`：`slotAlpha / solveGlass / solveBare / contrast` 暴露给测试与宿主脚本。

### Changed
- `index.html` 去掉写死的抽屉项、标签、最近打开、头像文字与占位符（由 `renderNav()` 渲染）；HTML 结构、类名、样式不变。
- `boot()` 顺序：`loadState()` → URL 参数覆盖 → 渲染骨架 → `syncSnapshot()` → `drawWallpaper()` → `buildPal(extractSeed())` → `syncControls()` → `apply()`。
- `renderView()` 不再 `saveState()`；`bindUI` 中导航/卡片/最近打开改事件委托。
- `renderAA` 不达标文案从「99.5%」改为「100%」。

### 未做 / 待定
- Q14 裸文字极端亮背景实测 3.94:1 仍如实标未达标（是否加兜底等用户定）。
- 纯函数拆独立 `core.js` 延期（DECISIONS D5）；`apply()` 89 行 / `bindUI()` 161 行待拆；存储 schema 迁移器未做。

### 验证
- `node verify.js` → 通过 ✓ 5279 项断言（`EVIDENCE/20261219-T4-verify-cmd.txt`）
- `node test/smoke.js --shots` → 通过 ✓ 87 项断言（`EVIDENCE/20261219-T4-smoke-test.txt`）
- 修复后截图：`EVIDENCE/20261219-T4-shot-*.png`

---

## 2026-12-19 · debug 基线审查（共创协议接入）

- 12-19 接入协议文件 `ISSUES.md` / `EVIDENCE/`，登记 Q1–Q16（基线体检 + 代码审阅），未改任何源码与 `shell.html` ｜依据：Q1–Q16

---

## 0.0.1 · 2026-12-02 · 首个原型基线

首个可运行版本。壁纸驱动 + 可分层换肤的界面外壳，功能已完整闭环。

**能力**
取色（整体色调 / 主色簇 / 手选）· 6 组色板 × 13 阶 · 分区对比度求解 · 裸文字模式 ·
自动补偿 · 深色/浅色/跟随系统 · 五个材质槽 · 皮肤包三层继承 · 拖拽排序 ·
导入导出 `.pack` · 本地持久化 · 窄屏适配

**已知限制**
`file://` 下持久化不可靠（浏览器行为，宿主接管后消失）· UI 层无自动化测试 ·
`apply()` 87 行 / `bindUI()` 152 行待拆

**规模**
源码 2524 行 + 文档 678 行，单文件产物 195 KB

---

> 以下是原型内部的迭代记录（均在同一天内完成）。版本号只作阶段标记，不对应对外发布。

---

## v1.0.0 · 2026-12-02 · 文档化交付

### Added
- `ARCHITECTURE.md`：数据流、三种状态、`apply()` 七阶段、五条不变量、技术债清单
- `CONTRIBUTING.md`：改动流程、六类常见任务的做法、自检清单、禁区

### Fixed
- `verify.js` 原先 `require` 了另一个项目的绝对路径（`.../monet-glass/_build/mcu.cjs`），换机器即失效
  → 改为从同目录 `mcu.iife.js` 用 `new Function` 取出 `MCU`，零外部依赖
- 导入的包名直接插进 `innerHTML`（`${L.name}`），恶意 `.pack` 可注入标签
  → 新增 `esc()`，所有外部字符串进 DOM 前统一转义

---

## v0.9.0 · 2026-11-17 · 皮肤包与视图

### Added
- **视图系统**：`VIEWS` 表 + `renderView()`，标签/抽屉/卡片/最近打开都能切内容
- **命令框**：改为真 `<input>`，实时过滤卡片，`Ctrl/Cmd+K` 聚焦
- **皮肤包补完**：拖拽排序、覆盖明细（`slotOwner`）、导入 `.pack`、按层启停
- **候选配色**：四张色卡，每张是一整套色板的缩影；手动选择写入 user 层
- **本地持久化**：`localStorage`（http）/ URL `#s=`（file）
- 窄屏断点 1120 / 860

### Changed
- 覆盖顺序抽成 `LAYER_ORDER` 数组，拖拽只改数组不动 `LAYERS` 对象（省掉 30 处引用改造）
- 设置页 5 个未实现导航项改为占位说明页——**点了有反馈，但不假装有功能**

### Fixed
- 换壁纸不刷新取色：`extractSeed` 在 manual 模式下提前返回，跳过重新量化
  → `setWall` 清空 `manualSeed` 并回退到 ring
- `[hidden]` 在 `display:flex` 元素上失效 → 加 `[hidden]{display:none!important}`
- flex 居中导致 860px 下标题顶部被裁 → 改首尾 auto-margin
- 浅色档下「自动补偿」开关恒为灰色（`body.light .sw i` 与 `:checked` 同优先级且后置）

---

## v0.8.0 · 2026-11-17 · 取色与图标

### Added
- **整图色调 `ringSeed()`**：色相环形平均，权重 `chroma² × 面积`
- 取色策略开关：整体色调 / 主色簇
- 「外观」入口图标改为 **T 恤**（换衣服=换肤），系统设置改为滑杆

### Changed
- 采样从 64×40/64 簇提到 **160×90/128 簇**

### 说明（重要）
粉白插画壁纸曾取出一片紫。实测原因：该图 62% 是 `#EDE8EF`（C≈5，近无彩）被 Score 降权，
粉色只存在于 1% 的帽兜和 H301 的阴影里——**Score 选中的是"粉的阴影"**。

插画类壁纸的颜色高度两极化（高光近白、阴影偏冷），中间调很少，`Score` 的单簇取向必然偏。
`ringSeed` 用 `chroma²` 权重压住大面积近灰，同时不让几个像素的高饱和色带偏，结果才符合人眼印象。

同尺寸下 64/128/240 三档采样会分别选出紫灰、无彩、深蓝紫——**采样精度本身就会改变结论**。

---

## v0.7.0 · 2026-11-17 · 正交拆分（最重要的一个决定）

### Changed
- **明暗只跟系统和用户，不再跟壁纸**。三档：深色 / 浅色 / 跟随系统
- 层级从「只有 alpha」升级为 **alpha + tone 阶梯**（rail −6 / nav −4 / cmd −2 / card 0 / list +3，浅色档取反）

### 为什么
最初让壁纸亮度决定深浅，换张亮图整屏翻白，非常突兀。
去看了 Monet 的做法：**色相来自壁纸，明暗来自系统，两者正交**。这才是"换壁纸不会突然变白"的原因。

同理，层级如果只靠 alpha，拉到 100% 就全糊成一片；靠 tone 差则永远成立。

---

## v0.6.0 · 2026-11-17 · 端点与诚实

### Fixed
- **不透明度 100% 时仍半透明**：槽是乘数（card 0.88），100% × 0.88 = 88%
  → 改为 `clamp(α + off·4α(1−α), 0, 1)`，两端自动归零
- 100% 时仍按背景分区取色导致深浅拼贴
  → `want = wantFlat + (wantBg − wantFlat) × (1 − α × 0.8)`

### 说明
滑块端点是用户对系统的契约。100% 必须真的是 100%，否则用户会开始怀疑所有参数——包括本来诚实的模糊。

---

## v0.5.0 · 2026-11-17 · 深浅双档

### Added
- 浅色档：`F = tone 15`、`want = clamp(bt+8, 86, 98)`、`pool = LIGHT_TONES`
- 裸文字模式：`alpha < 0.02` 时无底板，只换前景色（浅背景深字 / 深背景浅字）
- 自动补偿对比度开关：开→抬 alpha 并标「已抬升」；关→保持用户值并标红「未达标」

### Fixed
- 问候区在浅色档下变成「深字压暗壁纸」→ 它没有底板，必须走 `solveBare` 单独选色
- 次要文字用固定灰在浅色档下糊掉 → 统一用 `--fg2` / `--fg3`，由 JS 分档给值

---

## v0.4.0 · 2026-11-17 · 皮肤包三层

### Added
- `LAYERS = { base, app, user }`，逐层 `Object.assign`，缺省即继承
- `S.params` / `S.slots` / `S.mode` 变为**派生快照**，所有写入走 `setUser()`
- 导出包改为导出**差异层**（只含改过的字段 + `extends`）

### 为什么
`app` 包只覆盖 5 个槽、不动 `params`。否则一进设置页四张预设卡一个都不高亮（78/24/1 对不上 28/1.1），
用户会困惑"我现在是哪个档"。预设是**动作**不是**状态**。

---

## v0.3.0 · 2026-11-17 · 色偏与审查

### Fixed
- 正文文字在任何主题下都偏暖橙：`CorePalette.of(seed)` 的 neutral 彩度跟着 seed 走（C≈18）
  → 用 `Hct.from(seedHue, min(chroma,4), tone)` 自建中性板
- 次要文字改用 neutralVariant（C≈12），比正文多一点主题色

### 说明
Material 的 `onSurface` 与 `onSurfaceVariant` 是两个彩度层级，不是"更暗的正文"。

---

## v0.2.0 · 2026-11-17 · 硬编码审计

### Fixed
- 18 处 `rgba(255,255,255,.04~.22)` 作背景/边框 → `color-mix(var(--fg) N%)`
  （浅色档下白边白底完全不可见，不是"不够明显"，是**功能失效**）
- 圆角基准 8/12/20 在 JS 与 CSS 两处重复 → `RADIUS_BASE`
- 对比度阈值 4.5 硬编码 4 处 → `TARGET_CR`
- 字体族散落 5 处 → `--font-ui` / `--font-mono` / `--fs-base`

---

## v0.1.0 · 2026-11-17 · 原型骨架

### Added
- 壁纸 → seed → `CorePalette` → 分区采样 → 合成 → 对比度求解 → 应用
- 4 个全局参数（alpha / blur / radius / shadow）+ 4 档预设
- 可读性检查（真实 CR 值）
- 设置页：壁纸 / 预设 / 材质 / 组件微调 / 可读性 / 当前种子

### 说明
第一版求解器用 `want = bt − 26`，结果所有卡片一样暗、分区取色等于没做。
改成 `want = clamp(bt + 8, 14, 34)`——暗处浮起、亮处压住，同屏内才有可读的深浅差。
