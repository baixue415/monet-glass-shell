# 决策记录

| ID | 决策 | 理由 | 受影响下游 |
|----|------|------|-----------|
| D1 | 启动顺序固定为 `loadState()` → URL 参数覆盖 → 渲染骨架 → `syncSnapshot()` → 取色 → 控件 → `apply()`；首屏不落盘、`renderView()` 不落盘，落盘只在交互入口 | Q1 的双重根因就是读档缺席 + 启动时 `renderView` 落盘覆盖存档；把「读」放最前、「写」只放用户动作上，才能让 http 与 file:// 两条路径都自洽 | `boot`、`renderView`、全部交互入口、`saveState/loadState` |
| D2 | 视图改用 canonical view id：抽屉项、标签项、最近打开都指向同一个 `id`，`label/title` 只负责显示；高亮只认 id；导航/卡片/最近打开改事件委托 | 原单向别名表（`RAIL_ALIAS`）必然漏方向，改名就断；id 统一后 Q8 从根上消失，且重渲染导航不需要重绑事件 | `demo-data.js`、`renderNav`、`renderView`、`bindUI` |
| D3 | 演示内容放 `demo-data.js` 的 `window.MGS_DATA`，`app.js` 只做 `normalizeData()` 兜底 + 渲染；运行时用 `__glass.setData()` 整体替换 | 用户选定「抽成可替换数据层」：换真实数据只改一处，同时保证 `app.js` 不写死演示文案（smoke 有断言）。不选模块打包，是为了保持零构建链直接可 `loadFile` | 全部渲染、`setData`、宿主接数据方式 |
| D4 | 槽滑杆量程 ±18% → ±40%；导入包参数按 `PARAM_LIMITS` 钳制、非数值丢弃 | 默认 rail −28/−30 超出原量程被钳制且拖动跳变（Q7）；包可能来自不受信文件，数值不钳制会静默把求解器算坏 | `buildSlotTable`、`syncSlotTable`、`importPack/normalizeParams` |
| D5 | 本轮不拆 `core.js`：保持单 `app.js`，测试分两层——`verify.js` 离线从源码抽常量/`slotAlpha` + 镜像求解，`test/smoke.js` 在真实页面扫 `__glass.pure` | 拆分收益真实但会扩大本轮改动面（可能会碰求解顺序与不变量），当前用「抽常量 + 真实页面断言」已覆盖盲区；触发条件写入 ISSUES Q17，满足时再做 | 测试结构、后续核心复用 |
| D6 | 移除标签栏 `+`（`.tab.add`）死按钮及其 CSS | 项目禁区明写「不留假按钮：点了没反应比没有更糟」；本轮补齐回归测试后该按钮会被断言存在，留着等于把违规固化 | `index.html`、`app.css`、列表渲染 |
| D7 | `solveGlass` 抬升循环改整数步进 `step/20`（step ≤ 20），兜底固定 `alpha:1, ok:false` | 原来的 `.99` 起点 + 浮点累加到不了 1.0，会出现「实际达标却标未达标」；整数步进保证抬升值一定是 0.05 的倍数且包含 1.0，`verify.js` 可断言 | `solveGlass`、`renderAA` 文案、verify/smoke 断言 |
| D8 | 卡片进兜底详情页时 `keepNav` 保持当前分区高亮；最近打开按声明的 `view` 进规范视图并用 `title` 作标题 | 详情属于某分区下的子页，取消高亮会像“迷路了”；最近打开是具体文档，标题应是文档名 | `renderView`、`modGrid`/`.recent` 点击处理、演示数据 `recent[].view` |
| D9 | 阶段二（隐式不变量/硬编码/组件分类/联动审计）只读：产出 `docs/UI-AUDIT.md` 并把 Q18–Q35 登记为 open，不在本轮顺手改码 | 用户要求「先拆解分析逻辑」；先钉审计口径与反例证据，修复可按优先级独立验收，避免边审边改导致基线漂移 | 下一阶段修复批次（P0→P1→P2）；`ISSUES.md` Q18–Q35；`docs/UI-AUDIT.md` |
| D10 | 把 v0.0.4《前端交互动作-数据类型-组件映射》定位为「验收坐标 + 需求库」而非全量施工承诺：产出 `docs/REQ-ALIGNMENT-v0.0.4.md`（14 标准打分、S1–S4 取舍、两轴组件分类、R1–R16 候选分层 A/B/C），登记 Q36–Q42；PLAN 暂不写入新承诺，等用户选 A/B/C 层 | 该文档面向强交互编辑器/通用前端模板全套（14 数据谱系、6 横切轴、10 阶段清单），我校是外观/皮肤偏好与 App Shell 模板，按文档自身原则「完整性≠全实现，须 N/A+理由」；先对齐取舍再排期，避免范围膨胀与返工 | `ISSUES Q36–Q42`、`docs/REQ-ALIGNMENT-v0.0.4.md`、下一阶段 PLAN |
| D11 | 用户拍板：v0.0.4 原文与配套 P0 目录复制进 `docs/refs/`（只读快照，记来源/日期/sha256）；R1–R16 写入 `PLAN.md` 候选 backlog（状态 `backlog`、不转 todo、不排期）；先只归档，源码不动 | 用户要「可能要注意的与添加的需求」但暂不开工；原文入仓保证离线可查且不依赖另一工作区路径，同时用 README 声明只读避免版本分叉；候选 backlog 不构成承诺，符合协议「范围变化需确认」 | `docs/refs/`、`PLAN.md` 候选 backlog、`docs/REQ-ALIGNMENT-v0.0.4.md` |
| D12 | 求解数学单源到 `vendor/core.js`（monet-ui-kit v0.4.0 core 的脚本化副本，IIFE 挂 `window.MGS_CORE`）；app.js 只留壳上下文适配（中性板 / HCT toneOf / 明暗），verify.js 直接加载同一实现；选「复制 + 同步规则」而非跨仓读取或 npm 依赖 | 落地 D5 / Q17：两仓同源求解并存必然漂移；kit 侧有 51 万+ 不变量与像素对账，算法改动先在 kit 验证再同步本仓副本；保持零依赖与离线构建，shell.html 仅 +8KB | `app.js`（工具与求解改解构 + 适配）、`verify.js`（加载真实实现）、`build.js`（内联 vendor/core.js）、`test/smoke.js`（+1 断言） |
