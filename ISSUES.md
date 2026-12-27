# 问题卡

> 状态仅五态：open / answered / deferred / merged / rejected。乱序回答是正常态。

| ID | 问题 | 状态 | 结论 / 处置理由 |
|----|------|------|----------------|
| Q1 | 刷新后状态不恢复，且启动时把已有存档覆盖成空（`loadState()` 从未被调用；`boot()` 里 `buildModules()→renderView()→saveState()` 先跑） | answered | `boot` 首步 `loadState()`；`renderView()` 不再落盘，落盘只在用户操作入口；实测 reload 后 alpha .5 / card -.2 / mode light 全恢复且存档未被覆盖（smoke §2） |
| Q2 | 不透明度=0（裸文字模式）时 `apply()` 抛 TypeError 中断：`renderMini()` 对 `solveBare()` 的 `G:null` 调 `rgba()` | answered | `renderMini` 对裸文字按透明画；实测 alpha=0 无异常、13 项结果、12 个 `.bare-el`、正常落盘（smoke §3） |
| Q3 | 从裸文字切回玻璃后卡片边框永久透明（bare 分支写 inline `borderColor=transparent` 未复位） | answered | 玻璃分支 `borderColor=''` 复位；实测回 78% 后 inline 为 ''、计算边框 1px 可见（smoke §3，截图 03） |
| Q4 | 命令框聚焦时按空格被全局快捷键吞掉（只排除了 BUTTON 焦点） | answered | 输入控件（INPUT/TEXTAREA/SELECT/contenteditable）放行空格；非输入焦点仍可按住空格看极简档、松开还原；实测通过（smoke §4） |
| Q5 | 手选色卡 / 点预设 / 切换取色策略三个入口不调 `saveState()`，不落盘 | answered | 三入口补 `saveState()`；实测点击后 localStorage 即变、刷新保留（smoke §5） |
| Q6 | `clearUser()` 后调色板停在旧 seed（先 `buildPal(extractSeed())` 后 `syncAll()`，此时 seedMode 还是 manual/cluster） | answered | 抽出 `syncSnapshot()` + `seedRuleChanged()`：`syncAll()/setUser()` 检测到 `seedMode/manualSeed` 变化就自动重取色；三入口统一走 `syncAll()`；实测清空后 seedMode=ring、不再等于手选种子（smoke §6） |
| Q7 | 组件微调 `surface.rail` 滑杆量程 [-18,18] 装不下默认 -28/-30%，显示被钳制，拖动跳变 | answered | 量程放宽到 ±40%；实测 rail 滑杆 value=-30、min=-40；五个槽位置与实际偏移一致（smoke §7） |
| Q8 | 导航高亮不一致：点抽屉「数据」标签「数据看板」不亮；点最近打开抽屉与标签都不亮 | answered | 视图改用 canonical id（抽屉/标签/最近打开同认 id，`label` 仅显示文案）；`renderView` 两侧同亮，兜底详情 `keepNav` 留在所属分区；实测四种点击路径两侧一致（smoke §8） |
| Q9 | 「自动补偿对比度」开关 `S.auto` 不持久化 | answered | `saveState/loadState` 增加 `auto`；实测关掉后刷新仍为关（smoke §2） |
| Q10 | 导入 `.pack` 忽略 `manualSeed`（导出包会写）；params/slots 未清洗 | answered | `parseSeed()` 支持 `#rrggbb`/ARGB 数字；`resolveLayers` 认 `manualSeed`；`PARAM_LIMITS` 钳制、非法值丢弃；实测导入带种子的包后 seed 生效且刷新恢复（smoke §9） |
| Q11 | `solveGlass` 自动抬升循环 `.99` 起 / `1.001` 止，浮点累加永远试不到 1.0，极端时「实际达标却标 ok:false」 | answered | 改整数步进 `step/20`（step ≤ 20）；`verify.js` 扫描 1920 例 + smoke 页面内真实函数扫描均无「ok 标记与实测不符」；文案改「即使抬到 100%」 |
| Q12 | `build.js` 用字符串做 `replace` 替换值，源码含 `$&`/`$'` 等会被误解析 | answered | `inject()` 用函数替换并校验占位存在，缺 marker 报错退出；当前产物与源逐字一致（build 回执见 EVIDENCE） |
| Q13 | `verify.js` 只测简化副本，不含 `solveBare`/`slotAlpha`，常量与 app.js 重复定义 | answered | 常量与 `slotAlpha` 从 `app.js` 源码抽取；新增 1920 例 `solveGlass` 扫描与 `solveBare` 最优性检查；失败退出码 1；实测 5279 项断言通过 |
| Q14 | 裸文字模式下「最近打开」实测最低 3.94:1（tone 10 仍 <4.5）——如实标「未达标」是否可接受，还是要给兜底（加深 scrim/强制底板）？ | open | 待用户判定（基线数据在 EVIDENCE/20261219-baseline-test2.json · S4；当前行为保持如实标记） |
| Q15 | 演示内容与视图不一致：卡片名不在视图表走兜底；抽屉 5 项 vs 标签 3 项只做单向映射 | answered | 全部演示内容集中 `demo-data.js`（`window.MGS_DATA`），`renderNav()/renderRecent()` 渲染；canonical id 统一；`setData()` 运行时替换；卡片兜底 `keepNav` 保持分区高亮（smoke §1/§8） |
| Q16 | 标签栏 `.tab.add`（+）是死按钮：点击无任何反应，违反 CONTRIBUTING 禁区「不留假按钮」 | answered | 移除按钮与对应 CSS（DECISIONS D6）；smoke 断言不存在 `.tab.add` |
| Q17 | 纯函数/求解仍耦合在 `app.js` 闭包里，`verify.js` 只能镜像算法（尽管常量已抽源码） | answered | 已解决（2026-12-26 M4a）：求解数学单源 `vendor/core.js`（monet-ui-kit core 副本），app.js 薄适配、verify.js 直接加载同一实现（DECISIONS D12） |
| Q18 | 浮层阴影滑杆无任何效果：`--shadow` 在 CSS 中 0 处引用；0↔1↔2 切换 389 个元素 boxShadow 变化数 = 0（Q11 后的假控件） | open | 反例：EVIDENCE/20261219-T6-audit-test.json · B_shadow（P1） |
| Q19 | 圆角系数只覆盖 24/388 元素（`.cmd/.card/.ic/.recent/.row/.pcard`）；其余 25 处圆角为字面量（3/4/5/6/7/8/9/10/12px、50%）；`--r-lg` 0 引用 | open | 反例：audit-test · C_radius；见 reports docs/UI-AUDIT.md §4（P2） |
| Q20 | 候选色卡重算漂移：点选卡片后 `extractSeed` 重跑量化，4 张候选 seed 全部偏移，`manualSeed` 不在新候选 → 被选卡立即且刷新后都无 `.on`；候选列表与所选种子不一致 | open | 反例：EVIDENCE/20261219-T6-audit-mini-test.json · seedHighlight（P1） |
| Q21 | `seedSeg` 只有 2 段无法表示 3 态 `seedMode`：manual 时两按钮全 off、`.ind` 停 translateX(0%)（看起来选了「整体色调」）；手选后换壁纸重置 ring 也无 `.on`（setWall 未 updateLabels） | open | 反例：audit-test · D_manualSeg / D_afterWall；audit-mini · seedHighlight.afterReload（P1） |
| Q22 | 预设高亮忽略 `shadow`：`minimal`+shadow=2 仍高亮 minimal；`balanced`+shadow=0 仍高亮 balanced（只比 alpha/blur/radius） | open | 反例：audit-test · E_preset（P2） |
| Q23 | 过滤与求解/视图脱节：输入过滤→1 卡可见但 results 仍 13；resize 后 results/AA 缩为 6（7 卡被剔除）；清空过滤可见 8 卡但 results/AA 仍 6；切视图保留过滤输入却不套用到新卡片 | open | 反例：audit-test · F_filter（P1） |
| Q24 | 键盘可达/遮罩隔离缺口：设置页打开时背景 19 个可聚焦元素 Tab 可达、Ctrl+K 把焦点移到被遮挡 `#cmdInput`；`.recent .row` 为不可聚焦 div；上传 label 不可聚焦；拖拽排序仅鼠标 | open | 反例：audit-test · G_keys（P1） |
| Q25 | 层顺序可破坏文档契约：`reorder('base',0)` 后生效 alpha=.78（base 压过 user）而 user 仍存 .5 且显示「改 1 项」；存档 `order:['user','user',...]` 产生重复行，order 外 `impZ` 成孤儿被丢 | open | 反例：audit-test · H_reorder / J_storage.poisoned（P1） |
| Q26 | 导入包枚举/量程未校验：`mode/seedMode:'weird'` → 分段 0 高亮；`shadow:1.5` → 无阴影+标签空串；`slots.rail:9` → 滑杆 40 vs 实际 900%；`bogus` 槽/未知参数写入 user；`version` 不检查 | answered | 已解决（2026-12-26 M4d）：`sanitizePackDef` 白名单 + 钳制（mode/seedMode/wall/view 枚举、slots ±40%、shadow 离散档、未知参数/槽丢弃、version 截断），导入与存档/URL 共用（DECISIONS D13） | · M5c 补充：导入预检差异表标注「将忽略 N 个未知/非法字段」（2026-12-26）
| Q27 | URL/存档输入未净化（P0）：`?wall=nope` 及存档 `wall:'nope'` → 启动 TypeError 中断；`?a=abc`/存档字符串 → alpha NaN，12 项 ratio=13.44 且 ok:false（AA 显示「13.44:1 · 未达标」）；`?blur=abc` → 采样退化常量暗色、报 12.8:1（真实 6.39）；`?r=abc` → CSS NaNpx；`?mode=bogus` 被接受 | answered | 已解决（2026-12-26 M4d）：URL 参数/存档/hash 走 `sanitizeState` 逐字段净化，非法值回退默认、不再 NaN/TypeError（DECISIONS D13） | 反例：audit-test · A_url / J_storage；audit-extra · alphaAbc / modeBogus（P0） |
| Q28 | 数据层无逐项校验且 setData 非原子：nav id 缺 views 映射 → h1/date 空串、0 卡、view=x 空白页；mods 非数组（字符串 oops）→ 抛 TypeError（list.map 不存在），DATA 与 nav 已半更新；recent.view 悬空不校验；空 mods 迷你卡全透明 | answered | 已解决（2026-12-26 M4d）：`normalizeData` 逐项校验 + 纯构建，`setData` 原子替换；悬空 nav/recent 过滤、mods 非数组不抛错（迷你卡透明子问题随渲染走，见 Q18/Q19）——「空 mods 视图」回归默认兜底视图（DECISIONS D13） | 反例：audit-test · K_data（P1） |
| Q29 | 浅色档 `.aafoot` 警告态硬编码 `#EF9F27`（不跟 `--warn:#A96300`）：对浅底 `#fffbff` 对比度 2.12:1（用 `--warn` 为 4.58:1）；背景 `rgba(239,159,39,.12)` 同为字面量 | open | 反例：audit-mini · aafootWarn；截图 20261219-T6-shot-L2-light-aafoot-warn.png（P1） |
| Q30 | 上传壁纸不持久化且回落默认：`saveState` 写 `wall:null`；选过渐变 `sea` → 上传图 → 刷新回 `sunset`；只选渐变则刷新保留 `sea`；UI 无提示 | open | 反例：audit-test · N_wall；audit-mini · wallGradientPersist（P2） |
| Q31 | `test/smoke.js` 硬编码演示数据：8 处文案（Monet Glass/下午好/Q4 增长看板…）+ 12 处 `13` 计数 → 宿主替换 `demo-data.js` 后回归套件大面积变红 | answered | 已解决（2026-12-26 M5a）：`test/expect.js` 推导层（Node 加载 demo-data.js 推导全部演示期望，含目标数公式 5+卡片数），smoke 35 处改推导 + [8c] 换数据用例；换数据实验（宿主壳/7卡）+ 重建 → 150 全绿（DECISIONS D18） |
| Q32 | 重复配置源 + 死资产：槽键 4 处（LAYERS/ SLOT_ROWS/ cover KEYS/ collect toff，+README）、墙配色 WALLS+WG、名称 buildWalls、PAGES vs snav 文本、SHADOWS 与 PARAM_LIMITS 各一份；`[data-app]` 4 选择器、`#wallpaper/#scrim`、`.cmd .ph`、死变量 `--drawer/--btn/--on-primary/--r-lg/--accent-soft`（+本次判定无用的 `--shadow`） | open | 反例：audit-test · P_cfg + 静态扫描（P2） |
| Q33 | 文档↔实现 4 处出入：不变量 1 未写条件（auto 关/bare 不可达）；「实测」为模型值（未建模 `saturate(1.08)`）；「图标必须绝对指令」被 `ICONS.list/chart/sliders/doc` 相对 `h/l` 正常渲染反驳；README 包字段表缺 `manualSeed` | open | 详见 docs/UI-AUDIT.md §2-F（P2） |
| Q34 | 按住空格丢 keyup（失焦/切窗）无 `blur/visibilitychange` 复位：`body.comparing` 持续 true、S.params 卡在极简档（alpha=1）而滑块仍显示 78%；再打开设置仍卡住 | open | 反例：EVIDENCE/20261219-T6-audit-extra-test.json · spaceLostKeyup（P2） |
| Q35 | 混合档（α=4%：11 bare + 2 glass）唯一失败为 bare「最近打开」3.94:1，脚注却写「1 个控件即使抬到 100% 仍不达标，已按最接近方案输出」（bare 无 alpha 可抬，文案错位） | open | 反例：audit-mini · mixedFoot（P3） |
| Q36 | 反馈手段单一 + 破坏性不可逆：原生 alert 6 处、confirm 0、Toast/Undo 0；「恢复推荐值」把 alpha 1→0.78 直接执行无确认无撤销；导入立即生效无预检/差异预览；导出仅剪贴板+alert | answered | 已解决（M4b + M4e）：alert→Kit toast、确认对话框、撤销栈（Ctrl+Z / 拖动合并 / clearUser 入栈）；残留：导入差异预检仍未做（留 M5，见 R11；DECISIONS D14 / D16） | v0.0.4 §4/§6.1/S1-2/S1-5；EVIDENCE/20261219-T7-gap-test.json · destructive / feedbackStatic（P1） · M5c 收口（2026-12-26）：导出可靠文件下载（a[download] + 剪贴板兜底）+ 复制 JSON 入命令面板 + 导入预检差异表（应用可撤销） |
| Q37 | 空/载/错状态缺失：命令过滤无匹配 → 可见卡 0、网格高 0、无「无结果」说明/无清除 CTA，但 results 仍 13；无骨架/加载/错误区块/ErrorBoundary；空 mods 视图空白（Q28）；上传失败仅 alert | open | v0.0.4 §3.2/§3.4/S3-7；T7-gap-test · filterEmpty（P1） |
| Q38 | 保存状态不可观测 + 静默失败 + URL 整包：patch setItem/replaceState 抛错后 setUser 仍显示 42%、无失败提示/无重试（0 提示）；无保存时间线/脏态；`stateToHash` 把整个状态含 custom 包定义塞进 URL（无白名单/长度上限，小包估 628 字符，file:// 实测 hashLen 383 起步） | open | v0.0.4 §3.5/§4.7/§5.5/S3-3；T7-gap-test · saveFailure / hashEstimate（P1） |
| Q39 | 键盘焦点/读屏/触控不达标：设置页打开焦点不进入层内且无 role/aria-modal/inert；63 个可见交互 40 个 <44px（tab 28 / rail-item 36 / btn 30 / switch 30×17）；9 个 range 0 个 label/aria；aria-live 0、role 0；引用 prefers-reduced-motion 0 次；图标按钮仅 title | open | v0.0.4 §5.1/§5.4/H1–H6；T7-gap-test · a11y / focusRestore（P1；键盘部分见 Q24） |
| Q40 | 视图状态不可分享/不可后退：点标签切到「数据」后 URL 不变（仅 localStorage 有 view，reload 可恢复但复制链接/新窗口带不过去）；无 popstate/路由/deep link，无浏览器前进后退 | answered | 已解决（2026-12-26 M4c）：`?view=` 白名单路由 + pushState/popstate + 复制视图链接按钮（DECISIONS D15） | v0.0.4 §5.2 G1/G6/判断标准 9；T7-gap-test · shareView（P2） |
| Q41 | 多标签无同步 + 无恢复提示：无 storage/BroadcastChannel 监听，双开同页后写覆盖前写无提示；无崩溃/刷新恢复横幅与「已恢复」告知 | answered | 已解决（2026-12-26 M5b）：存档 rev/savedAt + BroadcastChannel/storage 双通道 + focus rev 对账兜底；恢复横幅（Kit .m-alert[banner]）「采用最新 / 保持当前」——不自动覆盖、不字段级合并、采用不回写防乒乓；smoke +10（DECISIONS D19） |
| Q42 | i18n 与组件契约基座缺位：app.js 内 2436 个中文字符硬编码（无文案字典），html lang 固定 zh-CN；无组件 API/状态适用性/稳定测试 ID 契约；设计令牌缺字号/间距/密度/z/动效（仅颜色/部分圆角阴影，且 Q18/Q19/Q32/Q33） | answered | 已解决（2026-12-27 R12 第一半，DECISIONS D21）：i18n 文案字典（zh-CN/en 193 key × 2）+ 159 处动态文案 t() 化 + 64 处静态标注 + `?lang=`/设置面板/命令面板三入口切换 + `<html lang>` 随语言同步；密度/无障碍偏好与组件契约基座仍 open（R12 另一半 → M6） · 2026-12-27 R12-PREFS：密度/动效阶令牌落地（kit 0.5.0 `--m-density` 三档 + `data-motion` 三态 + prefers-contrast 消费；shell 0.4.0 偏好面板）——Q42 全部关闭（DECISIONS D21/D22） |
