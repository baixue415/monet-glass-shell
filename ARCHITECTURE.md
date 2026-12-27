# 架构说明

> 给「要改这个项目的人」看的。想了解怎么对接宿主，看 `README.md`。

---

## 一、一句话结构

**一个单向数据流 + 三种状态 + 一份可替换数据 + 一条渲染管线。**

```
用户操作 ──▶ setUser() ──▶ LAYERS.user ──┐
                                          ├─▶ resolveLayers() ──▶ S（运行时快照）──▶ apply() ──▶ DOM
包定义 ──▶ LAYERS[id] ────────────────────┘
顺序表 ──▶ LAYER_ORDER ───────────────────┘
demo-data.js ──▶ window.MGS_DATA ──▶ DATA ──▶ renderNav / renderView / renderRecent ──▶ DOM（只产出结构，不碰颜色）
```

**禁止反向**：`apply()` 只读 `S`，从不写回。DOM 上的数值永远来自 `S`，不是从 DOM 里读的。
**演示数据层不参与求解**：`DATA` 只决定「有哪些导航、视图、卡片、最近打开」，颜色/材质全部由当前包与求解器给出。

---

## 二、三种状态，别混

| 名字 | 是什么 | 谁能改 | 生命周期 |
|---|---|---|---|
| `LAYERS` | 包定义（base / app / user / 导入的） | `setUser`、`importPack`、`clearUser` | 持久化 |
| `LAYER_ORDER` | 覆盖优先级（数组，上高下低） | 拖拽、导入 | 持久化 |
| `S` | **派生快照**，每帧重算 | 只由 `resolveLayers()` 写 | 内存，随时可弃 |

关键约束：

- `S.params` / `S.slots` / `S.mode` 是**副本**，改它们不会影响包，下一帧就被覆盖。
- 要改设置，唯一入口是 `setUser(section, key, val)`（或预设/色卡/滑杆等入口 → 它们内部写 `LAYERS.user` 后调 `syncAll()`/`setUser()`）。
- `saveState()` 存的是 `LAYERS` 和 `LAYER_ORDER`（外加 `auto / wall / view`），**不存 `S`**。
- `syncSnapshot()` 把三层解析写进 `S`；`syncAll()` 在其后**检查取色规则是否变化**（`seedMode` / `manualSeed`），变了才 `buildPal(extractSeed())`，再刷新控件并 `apply()`。
- **启动顺序**：`loadState()` → URL 参数覆盖 → 渲染骨架（`renderNav` / `buildModules`）→ `syncSnapshot()` → `drawWallpaper()` → `buildPal(extractSeed())` → `syncControls()` → `apply()`。首屏**不** `saveState()`；落盘只发生在用户操作入口（`setUser` / `setWall` / `setData` / 预设 / 色卡 / 取色策略 / 导航点击 / 导入 / 主题切换 / 清空覆盖）。`renderView()` 不落盘——它启动时也会被调用。
- 第四份输入是 `DATA`（`window.MGS_DATA`，由 `demo-data.js` 提供；`normalizeData` 兜底）：演示内容全在这里，`setData()` 可运行时整体替换。

---

## 三、模块地图

`app.js` 按职责分段，从上到下：

| 段 | 主要函数 | 职责 |
|---|---|---|
| 色彩工具 | `lin` `lum` `contrast` `mix` `esc` | 纯函数，无状态；除 `esc` 外单源 `vendor/core.js`（M4a，monet-ui-kit core 副本） |
| Kit 标准件 | `writeRoles` `toast` `confirmAction`（M4b） | 49 个 `--md-sys-color-*` 写 :root；反馈走 Kit toast、破坏性操作走确认对话框（`vendor/monet-kit.js` + tokens/kit.css） |
| 状态 | `S` `LAYERS` `LAYER_ORDER` | 见上 |
| 包合并 | `resolveLayers` `syncSnapshot` `syncAll` `setUser` `clearUser` `slotOwner` | 三层叠加、快照派生、写入与清空；取色规则变了自动重取色 |
| 持久化 | `saveState` `loadState` `stateToHash` `shouldUseHash` `sanitizeState` | localStorage `mgs.state.v2`（http）/ URL `#s=`（file 或存储不可用）；读取顺序 hash → v2 → v1 迁移；写回只发生在用户操作入口（首屏不落盘）；三入口共用 `sanitizeState/sanitizePackDef` 白名单净化（M4d） |
| 路由 | `pushView` `readViewFromURL` `bindViewRouting`（M4c） | `?view=` 白名单（canonical id）+ pushState/popstate；只管视图、与 `#s=` 并存；file:// 不 pushState；`?view=` 合法覆盖存档视图、非法忽略 |
| 撤销 | `intentUndo` `undoUser` `redoUser`（M4e） | 快照双栈（上限 50）：外观意图入栈（滑杆拖动 400ms 合并）、Ctrl+Z / Ctrl+Shift+Z、还原 = applyUserSnapshot（重取色 + apply + 落盘）；文本输入不劫持 |
| 跨标签同步 | `syncBroadcast` `noteRemoteState` `adoptRemoteState` `keepRemoteState` `bindSync`（M5b） | 存档带 `rev/savedAt`；BroadcastChannel + storage 事件 + focus/可见性 rev 对账三路；收到变更只出 `#syncBanner` 横幅（Kit .m-alert[banner]）：采用 = 读回净化应用不回写不广播（防乒乓）、保持 = 忽略该 rev 直到对方再改；不做字段级合并 |
| i18n | `i18n.js`（MGS_I18N 字典 / t / hydrateStatic / setLang / init）（R12） | zh-CN + en 全量字典（193+16 key × 2，key 集合一致由 smoke 断言）；静态 `data-i18n*` 水合 + 动态 `I18N.t()`；语言解析 `?lang=` > 存档 `lang` > 默认 zh-CN；`setLang` → `<html lang>` + onChange（重渲染 + 落盘广播）；业务文案在 demo-data（数据层），不进字典 |
| 偏好（密度/动效） | `applyPrefs` `setPrefsUI` `syncPrefsSeg`（R12-PREFS） | 存档 `density`（compact/normal/spacious）/ `motion`（system/reduce/full）→ `<html>` 属性 → kit 0.5.0 密度令牌 + 动效三态 + shell override 块；44px 热区与字号不缩；切换走 saveState/rev 广播（跨标签横幅采用跟随）；`__glass.prefs` |
| Electron 套壳 | `electron/main.js` + `test/electron.js`（v0.5.0） | `app://mgs` 特权协议 serve 项目根（真 localStorage + 同源 BroadcastChannel，file:// hash 兜底保留）；`--windows=N` / `--show` / `--user-data-dir=`；运行时装在 `electron/deps/`（非祖先目录，避免 npm shim 遮蔽内置模块）；自动化 spawn 清 `ELECTRON_RUN_AS_NODE`；实测 16 断言（docs/ELECTRON.md） |
| 网络 / 结果页 | `applyNetState` `showResult` `bindNet`（M6） | offline/online 事件 → `#netBanner`（Kit banner warning）自动显隐 + toast；`showResult(kind)`（offline/403/500）→ 全屏 `#resultPage`（Kit .m-error）+ 重试/返回/Esc；宿主网络层挂 `__glass.result.show(kind)`；命令面板三条演示命令 |
| 命令面板 | `commandList` `bindCmdPalette`（M4f） | 命令框聚焦 / 输入弹出 `#cmdPalette`：切视图 / 预设 / 撤销重做 / 明暗 / 设置 / 导出；执行 = 模拟点击既有标准入口（撤销栈 / 落盘单源）；↑↓ / Enter / Esc；命令清单按 `MGS_DATA` 动态生成 |
| 反馈 | `toast` `confirmAction`（M4b） | Kit toast（success/error/warning，导入失败带重试）；「恢复推荐值 / 清除覆盖」走确认对话框 |
| 壁纸 | `drawWallpaper` `setWall` | 生成/绘制到离屏 canvas |
| 取色 | `extractSeed` `ringSeed` `pickCandidates` | 量化 → seed → 候选 |
| 色板 | `buildPal` | CorePalette + 钳制中性板 |
| 采样 | `rebuildSample` `sampleRect` | 低分辨率采样画布 |
| 求解 | `solveGlass` `solveBare` | 遍历 tone 求对比度；自动抬升按 0.05 整数步进到 1.0；数学实现单源 `vendor/core.js`（M4a），此处只做壳上下文适配（中性板 / toneOf / 明暗） |
| 皮肤 | `writeRoles`（M4b） | `SchemeTonalSpot(S.hct, dark, 0) → MaterialDynamicColors` → 49 个 `--md-sys-color-*` 写 :root，随 apply() 换肤 |
| 收集/应用 | `collect` `apply` | 找到目标 → 算 → 写样式（玻璃/裸文字分支互切时都复位 borderColor） |
| 数据层 | `DATA` `normalizeData` `viewIdFor` `viewFor` `renderNav` `renderRecent` `setData` | `window.MGS_DATA` → 导航/最近打开/视图；canonical view id；运行时整体替换 |
| 渲染 | `renderAA` `renderPalette` `renderMini` `renderPacks` `renderSeedGrid` … | 设置页各区块（`renderMini` 对裸文字 `G=null` 透明处理） |
| 交互 | `bindUI` `bindPacks` | 事件绑定（导航/卡片/最近打开走委托，重渲染不用重绑；空格键放行输入控件） |
| 视图 | `renderView` `renderModules` `buildModules` | 主区内容切换 + 抽屉/标签两侧按同一个 id 同亮；不落盘 |
| 启动 | `boot` | 装配顺序：`loadState` → URL 参数 → 渲染骨架 → `syncSnapshot` → 取色 → 控件 → `apply` |
| 测试 | `verify.js` / `test/smoke.js` / `test/expect.js` / `test/cdp.js` | 离线不变量（直接加载 vendor/core.js 同一实现）+ 无头 Chrome 端到端 150 项断言；演示数据期望由 expect.js 从 demo-data.js 推导（R16/Q31 分层，宿主换数据回归不改测试） |

**依赖方向**：工具 ← 状态 ← 逻辑 ← 渲染 ← 交互 ← boot。上层可以调用下层，反向不允许。求解数学（色彩工具 / solveGlass / solveBare / slotAlpha）自 M4a 起单源 `vendor/core.js`（monet-ui-kit core 副本），app.js 与 verify.js 都消费同一份。

---

## 四、`apply()` 的七个阶段

它是整条管线的出口，也是唯一允许碰 DOM 样式的地方：

1. **解析包** → `S.params / S.slots / S.mode / S.seedMode`
2. **写 CSS 变量** → `--bg` `--fg` `--fg2` `--fg3` `--primary` `--line` `--r-*` `--scrim`（按 dark/light 分支）
3. **重采样** → `rebuildSample()`（blur 变了才需要，目前每次都做）
4. **逐目标求解** → `collect()` 拿矩形 → `sampleRect` → `solveGlass` → 写 inline style
5. **问候区特判** → 它没有底板，走 `solveBare`
6. **刷新 UI** → 可读性列表 / 色板 / 状态条 / mini 预览 / 包列表 / 候选卡
7. **写 body 类** → `light` / `opaque` / `bare` / `debug`

改渲染相关的功能，先想清楚该塞进第几个阶段；不要在第 4 步之后再去改颜色。

---

## 五、五条不变量

违反任意一条，整套东西就失效：

1. **`contrast(onSurface, 合成色) ≥ TARGET_CR`**。合成色是 `α·G + (1−α)·B`，必须按合成后算，不能按 G 算。
2. **自动修正必须可见**。抬了 alpha 就要标「已抬升」，禁止静默改用户参数。
3. **槽偏移在两端归零**。`clamp(α + off·4α(1−α), 0, 1)`——这样 100% 就是全不透明，滑块才老实。
4. **明暗只跟系统/用户**。壁纸只能影响"基调内的深浅"，不能翻转基调。
5. **模块不写颜色**。业务模块只声明 id / 标题 / 图标，颜色全部来自包。

---

## 六、已知技术债（按优先级）

| 问题 | 位置 | 影响 | 建议 |
|---|---|---|---|
| `apply()` 89 行 | app.js | 改一处易伤另一处 | 拆出 `writeVars()` / `solveTargets()` |
| `bindUI()` 161 行 | app.js | 新增控件容易漏绑 | 按区块拆成 `bindEditor` / `bindViewer` |
| ~~纯函数与状态求解混在 `app.js`~~ | app.js / vendor/core.js | 已解决（2026-12-26，M4a）：求解数学单源到 `vendor/core.js`（monet-ui-kit core 副本），`verify.js` 直接加载同一实现 | 已完成：见 DECISIONS D12 |
| ~~存储 schema 无迁移器~~ | `loadState` | v1 旧档自动迁移到 v2（不删旧键、可回滚）；URL/pack/存档共用白名单净化 | 已完成（2026-12-26，M4d）：见 DECISIONS D13 |
| 单文件 199.6 KB | shell.html | Web 端首屏 | 按需拆分包 |
| 视图内容是演示态 | `demo-data.js` | 只演示结构，无真实数据源 | 宿主用 `__glass.setData()` 接真实数据 |
| 裸文字极端场景低于 4.5 | `solveBare` | 「最近打开」3.94:1 | Q14 待定：如实标记 or 加 scrim 兜底 |
| 拖拽排序无自动化 | `bindPacks` | 依赖手工验证 | CDP 的 `Input.dispatchDragEvent` 可补 |

> 已解决（2026-12-19）：UI 层零测试 → `test/smoke.js` 87 项断言；`file://` 持久化 → 启动读档 + hash 兜底已自动化验证；无版本控制 → git 已接入。
> 已解决（2026-12-26，M4a）：求解数学单源 `vendor/core.js`（monet-ui-kit core 副本），verify.js 直接引用同一实现；D5 / ISSUES Q17 落地。
> 已解决（2026-12-26，M4d）：存储 schema v2 + v1 迁移器 + 三入口共用净化；Q26 / Q27 / Q28 落地（见 DECISIONS D13）。
> 已解决（2026-12-26，M4c）：`?view=` 白名单路由 + pushState/popstate + 复制视图链接；Q40 落地（见 DECISIONS D15）。
> 已解决（2026-12-26，M4e）：外观撤销栈（快照双栈 + 拖动合并 + 键盘）；Q36 的「破坏性不可逆 / 无撤销」部分落地（见 DECISIONS D16）。
> 已解决（2026-12-26，M5b）：跨标签同步 + 恢复横幅（rev 对账 + BroadcastChannel/storage 双通道 + focus 兜底）；Q41 落地（见 DECISIONS D19）。
> 已解决（2026-12-26，M5c）：导入预检差异表（净化后对比 + 可撤销导入）/ 导出文件下载 / `?` 快捷键帮助；Q26、Q36 残留全部关闭（见 DECISIONS D20）。
> 已解决（2026-12-27，R12 第一半）：i18n 文案字典 + zh-CN/en 双语言包 + 三入口切换；Q42 的文案字典/html lang 部分关闭（见 DECISIONS D21；密度/无障碍偏好仍 open）。
> 已解决（2026-12-27，R12-PREFS）：密度/动效阶令牌落地（kit 0.5.0 `--m-density` 三档 + `data-motion` 三态 + prefers-contrast 消费；shell 0.4.0 偏好面板）——Q42 全部关闭（DECISIONS D22）。
> 已解决（2026-12-27，v0.5.0）：Electron 套壳（app:// 协议 + 多窗）与实测类欠账清偿——真实双窗 BroadcastChannel 同步、app:// localStorage 持久化（重载 + 重启）、导入预检/撤销/键盘均自动化断言（docs/ELECTRON.md）。
> 已解决（2026-12-26，M4b）：原生 alert 全部下岗（hook 断言 0 次），反馈走 Kit toast、破坏性操作走确认对话框；49 个 `--md-sys-color-*` 随 apply() 写 :root（见 DECISIONS D14）。

## 七、性能特征

- **每次 `apply()` 会重画采样画布并逐控件 `getImageData`**。13 个目标 ≈ 1–3 ms，拖滑杆时每帧一次，可接受。
- **`renderMini()` 的 `toDataURL` 有缓存**（`S.miniUrl`），换壁纸才失效——这是最容易踩的性能坑，别去掉缓存。
- **`backdrop-filter` 是最大开销**：`alpha ≥ 0.995` 或 `blur < 1` 时会自动关闭。
- 采样画布固定 200×125，与窗口尺寸无关；改大会线性增加求解耗时。
- 导航/卡片/最近打开改由数据渲染后仍只在启动、切视图、`setData` 时重建 DOM；`apply()` 仍是唯一写内联样式的地方。

## 八、想扩展时的落点

| 需求 | 改这里 | 别碰 |
|---|---|---|
| 加一个材质槽 | `LAYERS.base.slots` + `SLOT_ROWS` + `collect()`；滑杆量程在 `buildSlotTable`（±40%） | `solveGlass` |
| 加一个视图 | `demo-data.js` 的 `views` + `nav.rail` / `nav.tabs`（同 id） | `renderView` 本体 |
| 加一张卡片/模块 | `demo-data.js` 的 `views[id].mods`（`[名字, 图标名]`） | 卡片生成逻辑 |
| 换一整套演示数据 | `demo-data.js`，或运行时 `__glass.setData()` | `app.js` 里写死文案 |
| 加一个包参数 | `PRESETS` / `LAYERS` + `apply` 的变量段 + `PARAM_LIMITS`（导入钳制） | 求解逻辑 |
| 换取色算法 | `extractSeed` 内部 | 返回类型（必须是 ARGB 数字） |
| 改阈值 | `TARGET_CR` 常量 | 各处的字面量 4.5 |
| 加一个图标 | `ICONS`（16×16、`fill=none`、`stroke=currentColor`、**必须绝对指令**），再在数据里引用键名 | 相对路径 SVG 指令（会被静默丢弃） |
| 改默认槽偏移 | `LAYERS.base.slots` / `LAYERS.app.slots` | 超出滑杆 ±40% 量程 |
