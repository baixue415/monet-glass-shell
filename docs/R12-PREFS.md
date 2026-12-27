# R12 第二半计划：界面密度 + 减少动效（S2-7 尾巴落地）

> 状态：**✅ 已完成（2026-12-27，kit `254ae65` 0.5.0 · shell 0.4.0）**——kit `npm run check` 全绿（smoke 106 ✓）、shell 全绿（smoke 192 ✓）。勘测订正：§0 称 `--m-h-*`「9 处消费 0 处定义」为勘测工具误报——实际已有定义（28/34/40px），密度工作将其 calc 化（标准档 = 1 → 渲染零变化）。
> 依据：R12-I18N.md §4（R12 另一半）· PLAN backlog R12（语言/密度/无障碍偏好补全，语言已 done）· v0.0.4 §6.2 / S2-7（字号阶/间距/密度/动效令牌——**密度阶是最后一块**）· Q42 残留（密度/无障碍偏好）。

## 0. 勘测（2026-12-27 实测）

| 项 | 现状 |
|---|---|
| kit 间距令牌 | `--m-space-0-5…8` 共 **12 档**，kit.css 消费 58 处、page.css 100 处——**calc 化后 kit 全家件与图鉴页自动响应** |
| kit 控件高 | `--m-h-sm/md/lg` 被 **9 处消费但 0 处定义**（潜在 bug：按钮高度一直靠 padding/line-height 兜底）——本轮顺带补定义 |
| kit 动效 | `prefers-reduced-motion` 已有 no-preference / reduce 两块；`prefers-contrast` 未消费 |
| shell 自己的 UI | `app.css` 78 处间距声明（硬编码 px）——shell 本地密度用**显式 override 块**（紧凑/宽松两档覆盖设置面板主区块），不做全量 calc 化 |
| 触控不变量 | `--m-touch-min: 44px` 在 coarse 块强制覆盖控件高——**密度永不缩它**（无障碍不变量） |

## 1. 方案

**kit 0.5.0（密度令牌正规化 = S2-7 尾巴）**
- `--m-density`：1（默认）/ 0.85（`html[data-density="compact"]`）/ 1.15（`html[data-density="spacious"]`）；`--m-space-*` 12 档全部 `calc(Npx * var(--m-density))`；**补定义** `--m-h-sm/md/lg`（calc 化，coarse 下仍 44px 固定）；**字号阶不动**（可读性优先）。
- 动效偏好支持：reduce 块选择器加 `html:not([data-motion="full"])` 前缀（OS 要求减少时，显式选「完整动画」可豁免）；新增 `html[data-motion="reduce"]` 无条件强制块（OS 未要求也可手动减少）。
- `prefers-contrast: more` 消费：outline/边框强化一档（无 UI 开关）。
- audit `tokens-scale` 扩展：密度档位三档存在 + `--m-h-*` 定义齐全 + space 令牌 calc 化校验；smoke +6（三档 data-density 下 toast 实测高度变化、44px 不随密度缩、data-motion=reduce/full 生效、prefers-contrast 规则存在）。

**shell 0.4.0（偏好面板）**
- vendor 同步 kit.css（0.5.0）；`app.css` 密度 override 块（紧凑/宽松两档 × ~12 个设置面板主区块：sbody/section/sl 行/pack 行/slot 表/col 间距）+ `prefers-contrast` 强化。
- 设置面板 shead-act 增两个 segment：**「界面密度」紧凑 / 标准 / 宽松**（`data-density`）与 **「减少动效」跟随系统 / 减少动画 / 完整动画**（`data-motion`）；i18n 字典同步（zh/en ~14 条）。
- 存档 v2 新增 `density` / `motion` 字段：sanitize 枚举校验 → `applySanitizedState`（boot persist:false、adopt 不落盘）→ UI 切换走 saveState + rev 广播（跨标签横幅 + 采用跟随，与语言同语义）；`html[data-density]` / `html[data-motion]` 即时生效；`__glass.prefs` 钩子。
- smoke +12（密度三档下设置面板实测间距变化、44px 不缩、motion 三态生效、存档持久化刷新恢复、`?` 帮助/命令面板新命令、非法值回退）。

## 2. 决策（默认已填，改哪条直接圈）

| # | 决定 | 默认 | 备选 / 影响 |
|---|---|---|---|
| D1 | 密度缩放对象 | **间距 + 控件高度**；字号阶不动；`--m-touch-min` 44px 永不缩 | 连字号一起缩——可读性风险，反对 |
| D2 | 正规化位置 | **kit 令牌层**（kit 0.5.0，S2-7 尾巴）→ shell 全量继承；shell 自有区块用显式 override 块 | shell 本地另起一套密度系统——两套并存，反对 |
| D3 | 档位 | 3 档：紧凑 0.85 / 标准 1 / 宽松 1.15（`data-density=compact|normal|spacious`） | 2 档（省一个档位）或 4 档（滑杆化——过度设计） |
| D4 | 减少动效 | 三态 `data-motion=system|reduce|full`，默认跟随系统；`prefers-contrast` 仅系统消费（无手动开关） | 二态开关（丢「OS 要求下豁免」能力） |
| D5 | 版本 | kit 0.4.0 → **0.5.0**（密度令牌系统）；shell 0.3.0 → **0.4.0** | 全塞 shell 0.3.1（kit 令牌正规化被埋没，反对） |

## 3. 顺序与验收

kit 令牌 → kit audit/smoke（kit `npm run check` 全绿，预期 smoke 99 → ~105）→ vendor 同步 → shell 偏好 UI/存档 → shell smoke（预期 184 → ~196）→ 两仓文档（kit CHANGELOG/PROGRESS/README；shell CHANGELOG/ARCHITECTURE/DECISIONS D22/PLAN/R12-I18N）→ 两仓各自提交推送。

**风险**：①`--m-h-*` 补定义会让按钮从 auto 高变为固定高——渲染可能有 1px 级变化，kit 截图重生成比对；②calc 化的间距出现小数 px——亚像素渲染各浏览器略有差异，可接受；③app.css override 块只覆盖主区块，长尾间距不随密度变（如实写进边界）。

## 4. 不在本轮

字号阶密度化（可读性）、Canvas/文档族密度、高对比手动开关、kit 组件 API 密度参数（令牌驱动足够）。
