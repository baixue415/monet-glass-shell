# UI 隐式不变量 · 硬编码 · 组件分类 · 联动审计

> 对象：`monet-glass-shell` v0.0.2（工作区未提交状态）｜日期：2026-12-19｜性质：**只读审计**，未改任何源码
> 方法：静态扫描（CSS 变量/颜色/圆角/魔法数/配置重复） + 运行时探针（无头 Chrome，真实 `shell.html`） + 穷举扫描（UI 层 96 场景、求解器 1920 例） + 既有 87 项 smoke / 5279 项 verify
> 证据：`EVIDENCE/20261219-T6-audit-test.json`、`20261219-T6-audit-mini-test.json`、`20261219-T6-audit-extra-test.json`、`20261219-T6-count-test.json`、`20261219-T6-shot-*.png`
> 新登记问题：`ISSUES.md` **Q18–Q35**（全部 open，待拍板是否修）

---

## 0. 结论速览

1. **核心数值层比外围可信**：`slotAlpha / solveGlass / solveBare / apply` 在**合法输入域**内全部通过形式化性质检查——54 条隐式不变量里 25 条成立（代数证明或穷举实证）、10 条「合法域成立但越界失效」、18 条存在**可复现反例**、1 条属于未证假设。
   - 成立部分：端点归零、抬升步进/不越界、ok 标记诚实、`results↔DOM` 一致、`body.light/opaque/bare` 派生、裸文字计数、XSS 转义、种子规则变化重取色、持久化往返（合法路径）。
2. **风险集中在四处，不在公式**：
   - **信任边界**：URL 参数、localStorage、`.pack`、`setData` 四条入口都缺少逐字段校验 → `?wall=nope` 直接启动崩溃；`?a=abc` 让 12 项显示「13.44:1 · 未达标」的自相矛盾状态；`?blur=abc` 让采样退化成常量暗色、对比度虚高到 12.8:1（Q26/Q27/Q28）。
   - **控件↔状态表示不完备**：`seedMode` 有 3 态但分段控件只有 2 段；点候选色卡后候选**立刻重新量化**导致被选卡马上失去高亮；预设高亮漏掉 `shadow`；导入包可把枚举/量程写成任何值使控件 0 高亮（Q20/Q21/Q22/Q26）。
   - **控件有效性**：`shadow` 滑杆**完全没有视觉效果**（`--shadow` 在 CSS 中 0 处引用，0↔1↔2 切换 389 个元素无一变化）；`radius` 只影响 24/388 个元素（`--r-lg` 未引用），与「圆角系数」语义不符（Q18/Q19）。
   - **联动/生命周期**：命令框过滤把卡片 `display:none` 后，若发生 resize，隐藏卡片会被永久踢出 `results/AA` 且清除过滤不补算；切视图保留过滤文本却不套用到新卡片（Q23）。设置页遮罩不隔离背景（19 个背景可聚焦、Ctrl+K 把焦点抢到被遮挡的命令框）（Q24）。层顺序可拖到 `base` 压过 `user`，让「我的覆盖」静默失效（Q25）。
3. **硬编码分布**：算法常量/布局几何/图标资产属于「可接受硬编码」但部分未命名；**主题状态色、圆角、阴影三个维度存在失真硬编码**（`.aafoot` 浅色档 2.12:1、25 处字面圆角、死阴影 token）；配置表有多处重复副本（槽键 4 处、墙配色/名称 3 处），另有 4 个 `[data-app]` 选择器、`#wallpaper/#scrim`、`.ph`、6 个未用变量等死资产（Q29/Q32）。
4. **组件分类**：现有 UI 可归为 **5 个主类**（Surface 表面 / Navigation 导航 / Input 控件 / Display 指示 / Feedback 浮层）+ 1 个复合角色（可交互内容项）；当前实例 = 45 个按钮 + 13 个输入（1 text / 9 range / 1 checkbox / 2 file）+ 3 个指针专用行 + 3 个可拖拽行 + 展示节点。**足以覆盖当前桌面壳的静态配置型交互**；要当通用 Electron 模板，还需补 3 个蓝图（Toast/Dialog、Command 面板、Empty/Error 态）并把键盘路径补齐。
5. **测试层的一个结构性矛盾**：`test/smoke.js` 有 8 处演示文案硬编码 + 12 处 `13` 计数断言——换掉 `demo-data.js` 测试即红，「可替换数据层」目前只对运行时成立，对回归套件不成立（Q31）。
6. **文档↔实现 4 处不一致**（Q33）：对比度不变量没写条件（auto 关 / bare 失败）；「实测」其实是均值采样模型值（未建模 `saturate(1.08)`）；「图标必须绝对指令」被 `list/chart/sliders/doc` 使用相对 `h/l` 且渲染正常反驳；README 包字段表漏 `manualSeed`。

---

## 1. 记号与判据

- 状态 Σ = `(LAYERS, LAYER_ORDER, S, DATA, DOM, Store)`；用户动作 u；转移 σ' = τ(σ,u)。
- `resolveLayers()` → `R`；`syncSnapshot()` 写 `S = f(R)`。
- `slotAlpha(a,o) = clamp(a + o·4a(1−a), 0, 1)`；`mix(G,B,α) = αG + (1−α)B`；`CR(F,C)` = WCAG 相对亮度比。
- 判定词：
  - **成立**：给代数证明 / 结构归纳 / 代码走查或穷举扫描，无反例；
  - **条件成立**：在写明的前提（合法域/正常手势）下成立，越界或缺口时失效；
  - **反例**：给出可复现输入与观测（对应 Q 编号）；
  - **未证**：无法从代码/本次实验推出，属于假设。

---

## 2. 隐式不变量总表（54 条）

### A. 状态与持久化（14）

| ID | 形式化陈述 | 判定 | 依据 / 反例 |
|---|---|---|---|
| A1 | ∀x∈{params,slots,mode,seedMode,manualSeed}：`S.x = resolveLayers().x`；`S` 无独立字段 | 成立 | 所有写入经 `setUser/syncAll/syncSnapshot`；唯一受控例外：按住空格临时写 `S.params` 快照（不落盘） |
| A2 | 合并结果每个键 = `LAYER_ORDER` 中**最靠前**且声明该键的启用层 | 成立 | 逆序 `Object.assign` 归纳（低优先先写、高优先后写覆盖） |
| A3 | `LAYER_ORDER` 是 `LAYERS` 的无重复全排列，且 `user` 顶 / `base` 底 | 条件成立 | UI 拖拽/导入保持唯一；**反例**：可把 `base` 拖到 `user` 之上（Q25）；读档重复 `user`/孤儿自定义层（Q25） |
| A4 | ∀o：`slotAlpha(0,o)=0 ∧ slotAlpha(1,o)=1 ∧ 值∈[0,1]` | 成立 | 代数：`4a(1−a)` 在 a∈{0,1} 为 0 + clamp；`verify.js` 与 `test/smoke.js` 穷举 |
| A5 | params/slots/mode/seedMode 始终落在合法定义域 | 条件成立 | 全部 UI 控件成立；**反例**：导入包 `shadow:1.5/slot:9/mode:'weird'`（Q26）、URL/存档字符串（Q27） |
| A6 | `boot` 期间 `saveState` 调用次数 = 0 | 成立 | 启动顺序：`loadState` → URL → 渲染 → 快照 → 取色 → `apply`；smoke §2 实证刷新不回写空档 |
| A7 | `saveState(σ) → reload → loadState` 得等价 σ' | 条件成立 | 合法操作全过（smoke §2/§5/§9）；**反例**：上传壁纸 `wall:null`，重载回落默认 `sunset`（Q30）；非法存档不保证（Q27） |
| A8 | `(seedMode, manualSeed)` 变化 ⇒ 先 `buildPal(extractSeed())` 再 `apply()` | 成立 | `seedRuleChanged()` + syncAll/setUser/setWall；smoke §6 |
| A9 | 点选候选色卡 c ⇒ `c.seed` 保留在候选集且该卡保持 `.on` | 反例 | Q20：`extractSeed` 每次重跑量化，候选 seed 漂移（`…888786`→`…714614`），afterClick `.on` 全 false |
| A10 | 每个用户可变操作在返回前调用 `saveState` | 成立 | 逐入口核对 17 处（滑杆/预设/色卡/取色段/模式/槽/壁纸/导入/启停/拖拽/清空/导航/卡片/最近打开/auto/setData） |
| A11 | 按住空格：只改 `S.params` 快照且不落盘；松开任意空格恢复 | 条件成立 | 正常路径 smoke §4 ✓；**风险**：丢 keyup（失焦/切窗）无 `blur/visibilitychange` 复位，状态卡在 comparing+minimal（Q34，已构造无 keyup 场景） |
| A12 | `L.enabled===false` ⇒ `resolveLayers/slotOwner` 跳过、包行 dim、可重新启用 | 成立 | 代码走查：三处均判 `enabled===false` |
| A13 | `clearUser()` 清空 user 4 字段、回落到包默认、规则变化即重取色、落盘 | 成立 | smoke §6（seedMode 回 ring、手动种子失效、user.params 清空） |
| A14 | 导入包插在 `ORDER[1]`（user 下、app 上），随存档往返 | 成立 | smoke §9；`custom` 持久化 + loadState 恢复 |

### B. 求解器与对比度（10）

| ID | 形式化陈述 | 判定 | 依据 / 反例 |
|---|---|---|---|
| B1 | 玻璃合成色 `C=mix(G,B,α)`，`ratio=CR(F,C)`，F 取暗 95 阶/亮 15 阶 | 成立 | 代码走查 + verify 重算 `ratio` 与 `contrast(F,C)` 一致 |
| B2 | `ok ⇒ ratio ≥ 4.5`；`¬ok ⇒ ratio < 4.5`（同一 `F..C`） | 条件成立 | 合法域：verify 1920 例 + UI 层 96 场景 0 违反；**反例**：`?a=abc` 下 `ratio=13.44, ok=false`（Q27） |
| B3 | `adjusted ⇒ α∈[a0,1] ∧ α` 为 0.05 整数倍；兜底 α=1 | 成立 | 整数步进 `step/20, step≤20`；verify `ok:false` 兜底仅当全档不达标 |
| B4 | `auto=false ⇒ 返回 α=a0`，仅当 a0 档 tone 搜索通过才 `ok` | 成立 | 穷举扫描（96× 与 1920） |
| B5 | `baseAlpha<0.02 ⇒ α=0, G=null, mode='bare'`；`ok ⇔ ratio≥4.5`；全候选不达标时返回最接近者 | 成立 | `verify.js` 裸文字最优性检查 + smoke `solveBare` 扫描 |
| B6 | 返回对象字段齐全且为有限数：`F/G/C/alpha/tone/ratio/ok/adjusted/mode` | 条件成立 | 合法域 ✓；**反例**：NaN 域下 `alpha:NaN`、`ok` 与 `ratio` 矛盾（Q27） |
| B7 | `want∈[6,46]`（暗）或 `[78,99]`（亮）；tone 只取自对应池；`F` 明度固定 95/15 | 成立 | 代码走查 + 兜底 clamp |
| B8 | `adjusted` 在 UI 可见（AA 标「已抬升」/「未达标」/hint 计数/脚注计数） | 条件成立 | 正常 ✓；混合档下 bare 失败被脚注写成「即使抬到 100% 仍不达标」文案错位（Q35，仍可见） |
| B9 | 报告的 CR = 最终渲染像素实测对比度 | 未证 | 报告值是「采样均值 B + 模糊近似」的**模型值**：未建模 `saturate(1.08)`、设备色域、子像素；文档「实测」措辞过强（Q33） |
| B10 | 阈值 4.5 单点定义，求解与验证同源 | 成立 | `app.js` 定义 `TARGET_CR`；`verify.js` 从源码正则抽取，不重复写死 |

### C. 渲染 / DOM / 控件（16）

| ID | 形式化陈述 | 判定 | 依据 / 反例 |
|---|---|---|---|
| C1 | 只有 `apply()` 写求解目标的 `background/color/borderColor` | 成立 | 其余 render* 只写预览/色样内部元素；apply 之后无二次改色 |
| C2 | bare↔glass 互切时 `background/borderColor/class` 两侧都复位 | 成立 | smoke §3（回 78% 后 inline border ''，计算边框 1px） |
| C3 | `S.results` = 当次 `apply()` 时可见目标集合；过滤/隐藏不改变已渲染结果 | 条件成立 | 过滤隐藏不触发 apply（暂时一致）；**反例**：过滤态 resize 后集合缩为 6，清除过滤不回补（Q23） |
| C4 | 玻璃目标 inline `background` = `rgba(G,α)`，`color` = `F`，与 `S.results` 对应项一致 | 成立 | smoke 断言 + apply 代码单点 |
| C5 | `|.bare-el| = |{r∈results: r.mode='bare'}| − 1{问候区为 bare}` | 成立 | 96 场景扫描 0 失败（含混合档 α=0.04：11 bare 控件 + 2 glass + 问候区） |
| C6 | AA 行数 = `|results|`；脚注文本与 bad/adjusted/bare 计数一致 | 条件成立 | 正常 ✓；**反例**：Q23 陈旧行数；Q35 混合档文案错位 |
| C7 | `body.light ⇔ activeMode=light`；`body.opaque ⇔ α≥0.995`；`body.bare ⇔ blur<1 ∨ α<0.02` | 成立 | 96 场景扫描 0 失败；注：`body.bare` 名过载（并非「有裸文字目标」） |
| C8 | 所有外部字符串进入 HTML 前经 `esc()`/`textContent`/属性赋值 | 成立 | smoke XSS（恶意包名转义不执行）；数据层 name 全部 esc；rail title 用属性写 |
| C9 | 抽屉/标签高亮 ⇔ `dataset.view` 等于当前 canonical view id | 条件成立 | 合法数据 smoke §8 ✓；**反例**：nav id 不在 `views` → 空白标题/0 卡（Q28） |
| C10 | 状态表示完备：每个状态分量至少且仅有 1 个控件表达 | 反例 | Q21（seedMode manual 无表示、ind 停第 1 段）、Q22（预设高亮忽略 shadow）、Q26（越界值/非法枚举 0 高亮） |
| C11 | 控件有效性：∀控件 ∃状态转移产生可见差异 | 反例 | Q18（shadow 无任何元素变化）、Q19（radius 仅 24/388 变化、`--r-lg` 死） |
| C12 | 指针可达 ⇒ 键盘等价可达 | 反例 | Q24：`.recent .row` 是 div（tabIndex −1、无 role）；上传 label 不可聚焦；拖拽排序仅鼠标 |
| C13 | 浮层打开 ⇒ 背景不可聚焦/不可交互 | 反例 | Q24：设置页打开时背景仍有 19 个可聚焦控件；Ctrl+K 聚焦被遮挡 `#cmdInput` |
| C14 | 演示文案只存在于 `demo-data.js` | 成立 | smoke §1 断言 `index.html/app.js` 不含演示文案 |
| C15 | 配置事实单一来源（一个事实一处定义） | 反例 | Q32：槽键 4 处、墙配色/名称 2+1 处、PAGES 与 snav 文本、SHADOWS 与 PARAM_LIMITS |
| C16 | 回归测试不依赖演示数据内容 | 反例 | Q31：`test/smoke.js` 硬编码 8 处文案 + 12 处 `13` |

### D. 数据层契约（5）

| ID | 形式化陈述 | 判定 | 依据 / 反例 |
|---|---|---|---|
| D1 | `normalizeData` 补齐顶层缺省（product/user/cmdPlaceholder/nav/views/recent） | 成立 | 代码走查：缺失字段均有默认值 |
| D2 | `views[id]` / `nav.*[]` / `recent[]` 每项字段类型合法（mods 为数组、greet/meta 为串） | 反例 | Q28：`mods:'oops'` → `(list||[]).map is not a function` 抛错 |
| D3 | 引用完整：`nav.rail/tabs.id`、`recent.view` ⊆ `views`，`icon` ∈ `ICONS`（未知回退 grid） | 反例 | Q28：缺 `views['x']` → h1/date 空串、0 卡、`view:'x'`；icon 回退 ✓ |
| D4 | `setData(d)` 原子：非法输入不留下半更新状态 | 反例 | Q28：先替换 `DATA`、渲染 nav，随后 `renderModules` 抛错 → 半更新且无回滚 |
| D5 | 未知图标键/缺省字段不崩 | 成立 | `ICONS[icon]||ICONS.grid`、`list||[]`、`rows?'':'none'`；空 mods 时迷你预览透明（低优先，见 Q28） |

### E. 输入信任边界（5）

| ID | 形式化陈述 | 判定 | 依据 / 反例 |
|---|---|---|---|
| E1 | URL 参数白名单解析：`wall∈WALLS`、数值 `∈Dom∪{非法→忽略}`、`mode∈{dark,light,system}` | 反例 | Q27：`?wall=nope` 启动 TypeError；`?a=abc`/`?blur=abc`/`?r=abc` 产生 NaN/字符串；`?mode=bogus` 被接受 |
| E2 | 存档读入前按 schema 净化（同 import 标准），order 去重、层存在性/引用闭合 | 反例 | Q27：存档 `wall:'nope'` 启动崩溃；`alpha:'abc'` 污染；重复 `user` 行 2 行；`order` 外的 `impZ` 变孤儿层 |
| E3 | 包字段枚举/量程/版本校验：mode/seedMode 枚举、shadow 整数、slots∈[−0.4,0.4]、version 兼容 | 反例 | Q26：`mode:'weird'`/`seedMode:'weird'` 控件全灭高亮；`shadow:1.5` → `SHADOWS[1.5]→'none'` 且标签空；`rail:9` → 滑杆 40 vs 实际 900%；`version` 不检查 |
| E4 | 参与算术/索引/样式的值先保证 `Number.isFinite` | 反例 | Q27：`?blur=abc` → `sampleRect` 循环 0 次退回常量暗色 → 报 12.8:1 假达标；`?r=abc` → CSS `NaNpx` |
| E5 | 导入/数据层/包名字符串全部转义 | 成立 | smoke §9 XSS；`esc` 覆盖 `renderPacks/renderCoverList/renderNav/renderRecent/renderModules` |

### F. 文档 ↔ 实现一致性（4）

| ID | 形式化陈述 | 判定 | 依据 / 反例 |
|---|---|---|---|
| F1 | 文档不变量带适用条件（auto 关 / bare 不可达 时不保证 ≥4.5，但必须可见） | 反例 | Q33：ARCHITECTURE 不变量 1 写成无条件；实际 auto 关如实标未达标、bare 3.94:1（Q14） |
| F2 | 「我的覆盖→导入→软件→基础」优先级与 UI 能力一致 | 反例 | Q25/Q33：拖拽可反转，`reorder('base',0)` 后生效 alpha=.78 而 user 仍存 `.5` |
| F3 | 「图标路径必须绝对指令」与实际实现一致 | 反例 | Q33：`ICONS.list/chart/sliders/doc` 用相对 `h/l` 且正常渲染（规则应为「语法合法的 path」，旧故障更可能是畸形 path） |
| F4 | 包字段表覆盖导出/导入实际字段（含 `manualSeed`） | 反例 | Q33：README 4.1 字段表未列 `manualSeed`，导出会写、导入已读 |

**统计**：成立 25｜条件成立 10｜反例 18｜未证 1（共 54）。

---

## 3. 新反例 / 缺陷清单（Q18–Q35，全部待拍板）

| Q | 严重度 | 反例/结论（实测） | 证据键 |
|---|---|---|---|
| Q18 | P1 | **阴影滑杆无效**：`--shadow` CSS 引用 0 次；0↔1↔2 切换 389 个元素 boxShadow 变化数 = 0（`S.params.shadow` 与 `--shadow` 变量本身在变） | audit · B_shadow |
| Q19 | P2 | **圆角系数只覆盖局部**：radius 0→2 仅 24/388 元素变化（`.cmd/.card/.ic/.recent/.row/.pcard`）；tab/rail-item/btn/preset/mini/wbtn/seedcard/pack 等 25 处圆角为字面量；`--r-lg` 0 引用 | audit · C_radius |
| Q20 | P1 | **候选色卡重算漂移**：点选卡片后 `extractSeed` 重跑量化，4 张候选 seed 全部漂移（如 4287188786→4287714614），`manualSeed` 不在新候选 → 被选卡立即失去 `.on`、刷新后也无高亮；palette 用旧种子 | audit-mini · seedHighlight |
| Q21 | P1 | **seedSeg 不能表示 manual**：`seedMode∈{ring,cluster,manual}` 但控件 2 段；manual 时 `btnsOn` 全 false、`.ind` translateX(0%) 停「整体色调」；手选→换壁纸重置为 ring 后也无 `.on`（setWall 未 updateLabels） | audit · D_manualSeg / D_afterWall |
| Q22 | P2 | **预设高亮忽略 shadow**：`minimal`+shadow=2 仍高亮 minimal；`balanced`+shadow=0 仍高亮 balanced（只比 alpha/blur/radius） | audit · E_preset |
| Q23 | P1 | **过滤 × 求解/视图脱节**：输入「数据」→1 卡可见但 results 仍 13；触发 resize 后 results/AA 变 6（7 张卡被剔除）；清空过滤后可见 8 卡但 results/AA 仍 6；在「数据」视图输入过滤再切「素材」→ 输入框仍「数据」但 4 张新卡全量显示 | audit · F_filter |
| Q24 | P1 | **键盘可达/遮罩隔离缺口**：设置页打开时背景 19 个可聚焦元素 Tab 可达；Ctrl+K 把焦点移到被遮挡 `#cmdInput`；`.recent .row` 为不可聚焦 div（tabIndex −1、无 role）；上传 label 不可聚焦；拖拽排序仅鼠标 | audit · G_keys |
| Q25 | P1 | **层顺序破坏契约**：`reorder('base',0)` 后 alpha 由 0.5 变 0.78（base 压过 user），user 仍存 alpha=0.5 且显示「改 1 项」，覆盖明细全是基础；存档 `order:['user','user','app','base','ghost']` 产生重复 user 两行，order 外的 `impZ` 成孤儿层被丢弃 | audit · H_reorder / J_storage.poisoned |
| Q26 | P1 | **导入包枚举/量程未校验**：`mode/seedMode:'weird'` → 两组分段 0 高亮、ind 停首段；`shadow:1.5` → `--shadow:none`、vShadow 空串；`rail:9` → 滑杆 40 vs 实际 9（900%）、`bogus:5`/`unknownParam:9` 写进 user 层；`version` 不检查 | audit · I_badPack |
| Q27 | **P0** | **URL/存档未净化**：`?wall=nope` 与存档 `wall:'nope'` → `drawWallpaper` TypeError 启动中断（无样式、无结果）；`?a=abc`/存档字符串 → `alpha=NaN`，12 项 `ratio=13.44 且 ok:false`（AA 显示「13.44:1 · 未达标」）、hint `alpha NaN%`；`?blur=abc` → 采样退化为常量暗色 → 报 12.8:1（真实 6.39），`blur xpx`；`?r=abc` → `radius NaN×`、CSS `NaNpx`；`?mode=bogus` 被接受且 0 高亮 | audit · A_url / J_storage |
| Q28 | P1 | **数据层无逐项校验/非原子**：nav id 缺 `views['x']` → h1/date 空串、0 卡、view='x' 空白页；`mods:'oops'` → `setData` 抛 `(list||[]).map is not a function`（此时 DATA/nav 已半更新）；`recent.view` 悬空不校验；`mods:[]` 时迷你预览占位卡全透明 | audit · K_data |
| Q29 | P1 | **浅色档 `.aafoot` 硬编码**：警告态 `color:#EF9F27` 固定（不跟 `--warn:#A96300`），对浅底 `#fffbff` 对比度 **2.12:1**（用 `--warn` 为 4.58:1）；bg `rgba(239,159,39,.12)` 同为字面量 | audit-mini · aafootWarn |
| Q30 | P2 | **上传壁纸不持久化且回落默认**：保存时 `wall:null`；先选渐变 `sea` → 上传图片 → 刷新回到 `sunset`（若只是选渐变则刷新保留 `sea`）；UI 无提示 | audit · N_wall / mini · wallGradientPersist |
| Q31 | P1 | **smoke 测试耦合演示数据**：8 处演示字符串（`Monet Glass`/`下午好`/`Q4 增长看板`…）+ 12 处 `13` 计数 → 宿主替换 `demo-data.js` 后回归套件大面积变红 | audit · O_smokeCoupling |
| Q32 | P2 | **重复配置源 + 死资产**：槽键定义在 `LAYERS.base/app`、`SLOT_ROWS`、`renderCoverList KEYS`、`collect toff`（+README）；墙配色在 `WALLS`+`WG`、名称在 `buildWalls`；`[data-app]` 4 个选择器无宿主元素；`#wallpaper/#scrim`、`.cmd .ph` 死 CSS；未引用变量 `--drawer/--btn/--on-primary/--r-lg/--accent-soft/--shadow`（`--nav` 仅首帧用） | audit · P_cfg；静态扫描 |
| Q33 | P2 | **文档↔实现 4 处不一致**：不变量 1 未带条件；「实测」为模型值（未建模 saturate）；「图标必须绝对指令」被 4 个相对指令且正常渲染的图标反驳；README 包字段表缺 `manualSeed` | 本报告 §2-F |
| Q34 | P2 | **比较态丢 keyup 不复位**：`keydown Space` 后不派发 keyup（模拟失焦）→ `body.comparing` 持续 true、`S.params.alpha=1`（极简档）而滑块标签仍 78%；打开设置后仍卡住（无 `blur/visibilitychange` 复位） | audit-extra · spaceLostKeyup |
| Q35 | P3 | **混合档脚注文案错位**：α=4% 时 11 个 bare + 2 个 glass，唯一失败是 bare「最近打开」3.94:1，脚注却写「1 个控件即使抬到 100% 仍不达标，已按最接近方案输出」（bare 无 alpha 可抬） | audit-mini · mixedFoot |

---

## 4. 硬编码审计

### 4.1 判定准则

| 类型 | 是否该硬编码 | 要求 |
|---|---|---|
| 算法常数（阈值、档位、步长、采样尺寸） | 可，但必须**命名常量 + 单一来源** | 不得散落魔法数；验证脚本取同源 |
| 布局几何（栅格、栏宽、卡片高、断点） | 可（且是「包不能改布局」契约的一部分） | 冻结为模板几何；若要主题化需 layout token |
| 设计令牌（圆角/阴影/边框/语义色/状态色） | **不可**散落字面量 | 必须由 token 派生；控件参数声明的维度必须真被消费 |
| 媒体叠加豁免色（图片上的白字/白边、暗色提示条） | 可，需**白名单注释** | 不得影响主题切换 |
| 演示/业务内容 | 不可 | 数据层（已做 `demo-data.js`） |
| 配置表（槽/墙/预设/页面） | 可，但**单一来源** | 不得多处副本手工同步 |
| UI 文案 | 可暂留，建议收口 copy 表 | 模板/i18n 需要 |

### 4.2 硬编码清单与判定

| 项 | 位置 | 现状 | 判定 |
|---|---|---|---|
| 求解常量 `TARGET_CR / TONES / LIGHT_TONES / RADIUS_BASE / SHADOWS` | app.js 顶部 | 命名常量 ✓ | 保留；`SHADOWS` 需接入消费方（Q18） |
| 内联魔法数 `0.02 / 0.995 / 0.05 / 0.8 / +8 / clamp 14..34..86..98 / 6..46 / 78..99 / wantFlat 24..92 / 色度 4,12,8 / 采样 160×90×128 / 200×125` | solveGlass/apply/buildPal 等 | 大多未命名 | 集中成 `ALGO` 配置并注释来源；否则改公式易漏改（`verify` 已能兜底部分） |
| 布局几何 rail 64 / tabbar 44 / max 620,660,760 / card 96 / gap / 断点 1120,860 / settings 220+1fr 352 | app.css | 字面量 | 保留为模板几何（包不可改布局）；若未来要密度主题则 token 化 |
| 圆角 | app.css | 仅 `--r-sm/--r-md` 2 个 token 被 6 条规则用；其余 25 处字面量（3/4/5/6/7/8/9/10/12px、50%）；`--r-lg` 0 引用 | **不合理分裂**：radius 参数实际只影响 24/388 元素 → 统一为 token 倍数，或把滑杆语义改名为「表面圆角」并注明（Q19） |
| 阴影 | app.css / app.js | `SHADOWS[3]` + `--shadow` 变量存在但 CSS 0 引用 | **死控件**：接入 `.pcard/.mini/.popover` 或删除滑杆（Q18） |
| 状态色 `.aafoot` | app.css:349,351 | `#EF9F27` + `rgba(239,159,39,.12)` 字面量 | **应 token 化**：浅色档 2.12:1 低于 AA，且与 `--warn` 双轨（Q29） |
| 白/黑透明字面量 | app.css 26 处 `rgba(...)` | 多数配了 `body.light` 反向覆盖（成对维护） | 逐步改 `color-mix(in srgb, var(--fg) N%, transparent)` 单轨；当前功能可用但漂移风险高 |
| 媒体豁免色 | `.wbtn` 白字/白边/文字阴影、`.hint` 黑底白字、滑块 thumb `#fff` | 有意保留（离屏/叠加层） | 保留，写入白名单注释（CHANGELOG v1.7 已声明） |
| `:root` 默认暖橙主题 | app.css:2-25 | 首帧兜底；非暖色壁纸首帧会闪一下暖色 | 低风险；建议改中性占位或尽早 `apply` |
| 壁纸渐变 `WALLS` / 缩略 `WG` / 名称表 | app.js | 颜色两处重复、键名三处 | 合并为 `WALLS` 单一表（Q32） |
| 槽键/标签 | app.js LAYERS.base/app、SLOT_ROWS、renderCoverList KEYS、collect toff、README | 4 处 JS + 文档 | 单一 `SLOTS` 表派生（Q32） |
| `PAGES` 文案键 vs snav HTML 文本 | app.js / index.html | 靠 `textContent.trim()` 对齐 | 给 snav 加 `data-page` id（Q32） |
| 演示数据 | demo-data.js | 已集中 ✓；app.js 残留 fallback mods / PAGES / 提示文案 | 业务内容已干净；UI 文案可收口 copy 表 |
| 测试硬编码 | test/smoke.js | 8 处演示字符串 + 12 处 `13` | 拆「框架不变量（数据无关）」+「demo 快照」两层（Q31） |
| 死 CSS / 死 token | app.css | `[data-app]`×4、`#wallpaper/#scrim`、`.cmd .ph`、`--drawer/--btn/--on-primary/--r-lg/--accent-soft`；`body.light .rail/.tabbar` 被 inline 覆盖 | 删除，减少假不变量（Q32） |
| 图标 SVG 路径 | app.js ICONS | 数据资产 | 保留硬编码；文档规则改为「语法合法 + viewBox 16 + currentColor」（Q33） |

---

## 5. UI 组件分类学与交互覆盖

### 5.1 五个主类（+1 复合）

| 主类 | 职责（输入/输出） | 当前组件 | 实例数（默认主界面+设置） |
|---|---|---|---|
| **S 表面/容器** Surface | 只承载与分隔，不接收输入（除滚动） | `.shell`(rail/tabbar/main)、`.glass` 面板、`.card`、`.cmd`、`.recent`、`.settings/.snav/.sbody/.pcard/.stub`、`.mini` | 3 区域 + 10 glass + 3 pcard + 6 section + 1 stub + 1 mini |
| **N 导航** Navigation | 切换位置/视图 | `.rail-item`(5)、`.tab`(3)、`.snav-item`(6)、`.snav-back`(1) | 15 |
| **I 输入控件** Input/Control | 产生状态变更 | 文本输入 1、滑杆 9(4 全局+5 槽)、开关 1、分段 2 组(5 项)、选择卡 11(预设 4+色卡 4+壁纸 3)、按钮 6(导出/重置/导入 + 包内清除/启停)、图标按钮 2(设置入口/搜索)、文件输入 2(隐藏)、拖拽排序行(3+) | 45 个 button + 13 个 input + 3 个仅指针行 |
| **D 展示指示** Display/Indicator | 只输出信息 | 标题/日期/卡片名/行文本、数值读数(滑杆值/槽值/种子 Hex/HCT)、`kbd`、色样(5+16+16 bars)、AA 列表 13 行+脚注、状态条 hint、标签/圆点/头像(2)、迷你预览 | 文本节点 + 13 AA 行 + 5 色板 + 3 头像等 |
| **F 反馈浮层** Feedback/Overlay | 中断/提示/焦点 | 设置全屏浮层、占位页 stub、对比态角标、`:focus-visible` 环、hover/active/选中态、拖拽线、原生 `alert()` | 2 浮层 + 5 种状态反馈 |
| （复合）**内容项** Content item | Surface×Navigation：既是展示也是入口 | `.card`(8)、`.recent .row`(3)、`.pack` 行(3) | 14 |

**答案**：当前产品用 **5 个主类** 足够覆盖；不需要第 6 主类，把「卡片/列表行/包行」定义为 **Surface+Action 复合蓝图** 即可，避免与 N 导航混淆。

### 5.2 蓝图目录（19 型）

Button(primary/default/inline-action)、IconButton、TextInput、RangeSlider、Switch、SegmentedControl、ChoiceCard(Preset/Seed/Wall)、FilePicker(button/label)、DragListRow、NavItem(rail/tab/sidebar)、BackButton、GlassSurface、ContentCard、ListRow、StatusList+Footnote、StatusBar、ColorSwatch/Palette、MiniPreview、OverlayPage、Placeholder(Stub)。★ 缺口蓝图（做通用 Electron 模板时再补）：**Toast/InlineAlert**（替代阻塞式 `alert`）、**Dialog/Modal**、**CommandPalette**（当前命令框只过滤不执行）、**Empty/Loading/Error 态**、**Tooltip/Popover**（现仅原生 title）。

### 5.3 输入机制 × 控件覆盖矩阵

| 输入机制 | 已有控件/路径 | 覆盖 | 缺口/反例 |
|---|---|---|---|
| 指针点击 | 全部 button/卡片/分段/开关/标签 | ✓ | — |
| 指针拖拽 | 9 个 range、包行 DnD | ✓/△ | DnD 不可键盘替代；触屏未验证 |
| 滚轮/滚动 | `.main`、`.sbody` overflow auto | ✓ | — |
| 键盘文本 | `#cmdInput`（空格已放行） | ✓ | 过滤态生命周期错（Q23） |
| 键盘激活 | 原生 button（Enter/Space） | ✓ | `.recent .row`、上传 label、拖拽行 ✗（Q24） |
| 快捷键 | Ctrl/Cmd+K、Ctrl/Cmd+`,`、Esc、Ctrl/Cmd+Shift+D、按住 Space | ✓/△ | 遮罩打开时 Ctrl+K 抢焦点；Space 丢 keyup 卡住（Q24/Q34） |
| 焦点管理 | `:focus-visible` 环 | △ | 无焦点陷阱/背景 inert（Q24） |
| 文件选择 | 2 个隐藏 file input（包/壁纸） | ✓/△ | 只能鼠标触发 label/button，无键盘直入 |
| 系统事件 | `prefers-color-scheme`、`resize` | ✓/△ | resize 触发过滤态结果集合缩水（Q23） |
| 剪贴板输出 | 导出包 `clipboard.writeText` + alert 回显 | ✓ | 无下载文件路径 |
| 持久化输出 | localStorage / `#s=` | ✓ | 上传壁纸丢失、非法输入不净化（Q30/Q27） |
| 宿主数据入口 | `__glass.setData()` | ✓/△ | 无校验、非原子（Q28） |

**结论**：控件种类不是瓶颈；缺口在 ①键盘等价路径与焦点隔离；②过滤/遮罩/比较态的**生命周期闭合**；③信任边界校验。

### 5.4 状态 → 控件 表示覆盖

| 状态分量 | 域大小 | 控件 | 可表示 | 缺口 |
|---|---|---|---|---|
| `mode` | 3 | modeSeg 3 段 | ✓ 合法域 | 非法值 0 高亮（Q26/Q27） |
| `seedMode` | 3（ring/cluster/manual） | seedSeg 2 段 | ✗ | manual 无表示、ind 误指首段（Q21） |
| `manualSeed` | 候选集 | seedcard 4 张 | ✗ | 量化漂移使选中卡无 `.on`（Q20） |
| `params.alpha/blur/radius` | 连续/整数 | 3 滑杆 + 读数 | ✓ | 非法值 NaN 文本（Q27） |
| `params.shadow` | 0/1/2 | 滑杆 + 标签 | 显示 ✓ / 效果 ✗ | 无任何消费方（Q18） |
| `radius` 视觉 | 0–2× | 滑杆 | 部分 | 仅 24/388 元素变化（Q19） |
| `slots[5]` | −0.4..0.4 | 5 滑杆 | ✓ UI 域 | 导入越界时滑杆与实际不符（Q26） |
| `slots` 键未知 | 任意 | 无 | ✗ | 接受 `bogus` 写入并导出（Q26） |
| `auto` | 2 | switch | ✓ | — |
| `view` | 数据定义 | rail/tab/recent/卡片 | ✓ 合法数据 | 缺 view 空白页（Q28） |
| `page` | 6 | snav 6 项 | ✓ | 5 项为占位说明（明示，不算假按钮） |
| `LAYER_ORDER` | 排列 | 拖拽行 | ✓ | 可破坏 user 顶/base 底；读档重复/孤儿（Q25） |
| `preset` 匹配 | 4 档×4 参数 | `.preset.on` | ✗ | 只比 3 参数漏 shadow（Q22） |
| 过滤串 | 任意 | cmdInput | ✓ | 不随视图重建/清除不重算（Q23） |
| `comparing` | 2 | 按住 Space | ✓/△ | 丢 keyup 卡住（Q34） |

---

## 6. 交互联动矩阵（操作一个 UI，其它 UI 怎样）

| # | 操作 | 直接写入 | 应联动 | 实测结论 |
|---|---|---|---|---|
| 1 | 抽屉导航 / 标签 | `renderView(id)`→`S.view`、save | 标题、meta、卡片、抽屉+标签同亮、AA 重算 | ✓（smoke §8）；非法数据见 Q28 |
| 2 | 卡片 | `renderView(name,{keepNav})`、save | 标题=卡片名、导航留在分区、卡片变兜底三张、AA | ✓ |
| 3 | 最近打开行 | `renderView(view,{title})`、save | 对应视图高亮、标题=文档名、AA | ✓ |
| 4 | 命令框输入 / Esc / Ctrl+K | 过滤 DOM、清空、聚焦 | 卡片显隐；AA 应跟随？ | ✗ Q23（resize 丢结果、清空不补算、切视图滤镜残留）；✗ Q24（遮罩打开仍聚焦） |
| 5 | 预设卡 | `user.params` 4 项→syncAll+save | 4 滑杆、全部目标、AA、hint、mini、预设高亮 | ✓ 参数联动；✗ Q22（shadow≠预设仍高亮） |
| 6 | 全局滑杆 α | `params.alpha`→solveAll | 全部目标 α/tone、AA、hint、mini、body.opaque/bare、预设高亮 | ✓（96 扫描）；baer/manual 混合脚注文案见 Q35 |
| 7 | 全局滑杆 blur | `params.blur`→采样+`--blur` | 目标模糊、采样、body.bare（blur<1 关 backdrop）、AA、hint | ✓ |
| 8 | 圆角滑杆 | `params.radius`→`--r-sm/md/lg` | 应缩放所有圆角 | ✗ Q19 仅 24/388 变化 |
| 9 | 阴影滑杆 | `params.shadow`→`--shadow` | 浮层阴影应变化 | ✗ Q18 完全无效果 |
| 10 | 自动补偿开关 | `S.auto`→solve+save | AA 标记（已抬升/未达标）、脚注、hint、刷新保留 | ✓（smoke §2/§3）；混合档脚注 Q35 |
| 11 | 槽滑杆 5 个 | `user.slots[k]`→solve+save | 对应层 α、表内实际值、AA、覆盖明细？ | ✓ 求解/表/AA；覆盖明细仍显示包提供者（不随 user 覆盖变，语义正确） |
| 12 | 取色分段 ring/cluster | `user.seedMode`→重取色+save | 候选高亮（role）、色板、目标色、AA、mini、种子行 | ✓ 切段本身；manual 后无表示（Q21） |
| 13 | 手选候选色卡 | `user.seedMode=manual`+`manualSeed`→重取色+save | 被选卡 `.on`、其余卡取消、种子行、整屏重算 | ✗ Q20 候选立刻漂移，选中卡失去高亮；分段落回首段（Q21） |
| 14 | 换壁纸（渐变/上传） | `S.wall/S.img`、清 manual、重取色+save | 壁纸画布、按钮 `.on`、种子/候选、AA、mini | ✓ 渐变：按钮/种子/持久化 ✓；上传：不持久化且刷新回 `sunset`（Q30）；重置 manual 后 seedSeg 未刷新（Q21） |
| 15 | 贴/选上传图片 | 同上 | 同上 | 图片无法解码时 alert ✓；输入选择持久化缺口 Q30 |
| 16 | 恢复推荐值 | 清 user 层、syncAll（规则变更重取色）+save | 控件回默认、预设高亮、种子回 ring、包行「未使用」、覆盖明细回退 | ✓（smoke §6）；不清导入包/层序（设计：只清「我的覆盖」） |
| 17 | 清除（user 行） | 同 clearUser | 同上 | ✓ |
| 18 | 包启停 | `L.enabled`→syncAll+save | 合并值回退、槽表、覆盖明细、AA、目标色 | ✓ 代码/导入后链接一致（未单列断言） |
| 19 | 拖拽排序包 | `LAYER_ORDER`→syncAll+save | 优先级、覆盖明细、生效参数/槽、AA | ✓ 可重排并重算；✗ Q25 可破坏 user/base 契约 |
| 20 | 导入 .pack | 新层插 `ORDER[1]`→syncAll+save | 包列表、覆盖明细、参数/槽/种子/模式、AA、持久化 | ✓ 合法包（含 manualSeed、XSS）；✗ Q26 非法枚举/量程 |
| 21 | 导出覆盖包 | 读当前快照组 JSON→剪贴板+alert | 不改状态 | ✓（字段为差异层；文档字段表缺 manualSeed Q33） |
| 22 | 明暗三档分段 | `user.mode`→setUser+apply+save | `--bg/--fg/...` 变量、全部目标重算、AA、body.light、hint 基调、ind 滑动 | ✓ 合法域（smoke §11 & 96 扫描）；非法 mode Q26/Q27 |
| 23 | 外观模式「跟随系统」 | 同上 + `matchMedia` 监听 | OS 主题变化→apply（重算目标/变量/AA/body） | ✓ 代码：change 时 `if S.mode==='system' apply()` |
| 24 | 按住空格 | `S.params=minimal` 快照+`body.comparing` | 全屏切极简观感、角标提示、不写包；松开还原 | ✓ smoke §4；✗ Q34 丢 keyup 卡住 |
| 25 | Ctrl+Shift+D / ?debug=1 | `S.debug`→body.debug | 底部状态条显示/隐藏 | ✓（smoke §11） |
| 26 | 设置入口(T恤)/Ctrl+,/Esc/返回 | `#settings.hidden` + apply | 浮层显隐、背景重算 | ✓ 显隐；✗ Q24 背景仍可聚焦、Ctrl+K 抢焦点 |
| 27 | 设置左侧 5 个占位项 | `gotoPage(name)` | 隐藏左侧表单与右列，显示 stub 标题/说明/存储方式说明 | ✓（smoke §11） |
| 28 | 窗口 resize | 防抖 apply | 采样重建、全部目标重算 | ✓ 正常；✗ Q23 过滤隐藏卡被剔除 |
| 29 | 右列「当前种子」候选卡/色板预览 | renderSeedGrid/renderPalette | 随 seed/mode/手动选色即时重绘 | ✓；Q20 高亮失配 |

---

## 7. 建议下一步（待用户拍板，本轮未改码）

- **P0**：`sanitizeState`（URL + localStorage 共用）+ `boot` 容错（Q27）；同时统一 `PARAM_LIMITS / slot clamp / mode & seedMode 枚举` 到 `importPack`（Q26）与 `setData` 逐项校验+原子提交（Q28）。
- **P1**：
  1. 种子模型：候选只量化一次并缓存；`manualSeed` 在候选里定位（或保存 seed 快照），`seedSeg` 改 3 段/或 manual 时显示第三态并正确藏指；`setWall` 后补 `updateLabels`（Q20/Q21）。
  2. `shadow`：把 `--shadow` 接到 `.pcard/.mini/浮层`（或下线滑杆）；`radius`：统一走 `calc(var(--r-md) * k)` 或明确作用域（Q18/Q19）。
  3. 过滤生命周期：过滤变化后按需 `apply()` 并把隐藏目标从结果中**保留**（或在 AA 标注「已过滤」），切视图清空/重套过滤（Q23）。
  4. 遮罩 `inert`/焦点陷阱 + Ctrl+K 守卫；`.recent .row` 改 button 或 role=button+tabindex+键盘；上传用可见 button 触发；拖拽补上下移动按钮（Q24）。
  5. 层序约束（user 固定顶/base 固定底，或文档改口）+ 读档 order 去重/对齐（Q25）。
  6. `.aafoot` 改用 `var(--warn)/var(--ok)` + `color-mix` 背景（Q29）。
  7. `test/smoke.js` 拆 `test/framework-smoke.js`（数据无关）与 `test/demo-snapshot.js`（读 demo-data 生成期望）（Q31）。
- **P2**：预设高亮比 4 参数（Q22）；上传壁纸持久化策略/提示（Q30）；去重配置源 + 删死资产（Q32）；文档改口：不变量带条件、"模型值"措辞、图标规则、manualSeed 字段（Q33/Q25）；补 `blur/visibilitychange` 复位（Q34）；混合档脚注文案（Q35）；Q14（bare 3.94:1）仍 open。

---

## 8. 复现

```bash
# 静态扫描（零依赖）：见本报告 §4 数据来源（CSS 变量/颜色/圆角/魔法数扫描，命令已内联在执行记录）
# 运行时探针（需本机 Chrome/Edge；脚本已归档）：
node EVIDENCE/probes-20261219/audit.js   # 主探针：URL/阴影/圆角/种子/预设/过滤/层序/坏包/污染存档/数据层/对比度/扫描
node EVIDENCE/probes-20261219/mini.js     # 补充：种子高亮、浅色 aafoot、修正后的 96 场景扫描、壁纸持久化
node EVIDENCE/probes-20261219/extra.js    # 补充：丢 keyup、?mode=bogus、?a=abc 的 ratio/ok 矛盾
node EVIDENCE/probes-20261219/count.js    # 组件实例盘点
# 只用项目自带脚本复跑基线：
node build.js && node verify.js && node test/smoke.js
```

*注：探针脚本内的 `ROOT` 为归档时的本机绝对路径（一次性审计脚本，未接入 npm scripts）；结果是 `EVIDENCE/20261219-T6-*.json`。探针使用 1440×900 无头 Chrome；量化器对采样微差敏感，候选 seed 每次运行可能有 ±个位数漂移（Q20 的根因之一），不影响结论方向。*
