# Monet Glass Shell · debug 与模板基座

## 目标
把 `monet-glass-shell` 原型从「能演示」修到「可信赖的基座」：修掉基线体检发现的真实缺陷，把假内容收进可替换的数据层，补上可重复运行的回归测试，并同步文档。供后续作为 Electron 套壳前端的 UI 模板/风格化基座直接复用。

## 约束
- 不可妥协的：`ARCHITECTURE.md` 五条不变量（合成色算 CR ≥ 4.5 / 自动修正必须可见 / 槽偏移两端归零 / 明暗只跟系统与用户 / 模块不写颜色）
- 保持原生 HTML/CSS/JS 零第三方依赖：不加框架、不加 npm 依赖树（测试仅用 Node 内置模块 + 本机 Chrome）
- 只改源文件（`index.html` / `app.css` / `app.js` / `demo-data.js` 等），每次改完必须 `node build.js` 重建 `shell.html`
- 视觉风格、布局、交互手感不重做；演示内容改为数据驱动但外观不变
- 所有证据进 `EVIDENCE/`，完成必须附证据

## 非目标
- 不做 Electron 主进程/打包脚本/系统壁纸接口
- 不接真实后端、不接本地文件系统持久化（仍用 localStorage / URL hash，接口留给宿主）
- 不把核心算法拆成独立模块/不做组件框架化（`core.js` 拆分记入 DECISIONS D5 作为下一阶段候选）
- 不处理 Q14（裸文字 3.94:1 是否加兜底，待用户判定，保持 open）

## 任务分解
| ID | 任务 | 验收标准（可检验） | 状态 | 证据 |
|----|------|------------------|------|------|
| T1 | 修 P0：启动读档且不覆盖存档（Q1）；裸文字模式崩溃（Q2） | ① 改参 `setUser('params','alpha',0.5)` → 刷新 → alpha 仍 0.5 且 localStorage 未被清空；② alpha=0 无异常抛出，`results.length===13`，12 个裸文字 + 1 个问候区；③ 刷新后 `slots`/`mode`/`seedMode` 仍恢复 | done | EVIDENCE/20261219-T4-smoke-test.txt §2 §3 |
| T2 | 修 P1 与边界：Q3 边框残留、Q4 空格被吞、Q5 三入口落盘、Q6 clearUser 后种子复位、Q7 rail 滑杆量程、Q8 导航高亮一致、Q9 auto 持久化、Q10 导入 manualSeed、Q11 抬升边界 | 逐条断言：① 0→78% 后卡片 inline borderColor 为空、计算边框非透明；② 命令框聚焦按空格得到 `' '` 且不触发 comparing；焦点不在输入框时按住空格仍进 comparing、松开还原；③ 预设/色卡/取色策略点击后 localStorage 变化且刷新保持；④ 手选后 `clearUser()` → `seedMode==='ring'` 且 seed≠手选种子；⑤ rail 滑杆 `input.value==='-30'`、`min<=-30`；⑥ 点 rail「数据」与 tab「数据看板」双方同时高亮；点最近打开行按声明的 view 高亮；⑦ auto 关闭后刷新仍为关；⑧ 导入带 `manualSeed` 的包后 seed 为包内种子；⑨ a0≥0.95 抬升循环可达 alpha=1.0 且不误标 ok:false | done | EVIDENCE/20261219-T4-smoke-test.txt §2–§10；截图 20261219-T4-shot-02/03 |
| T3 | 抽离可替换演示数据层（Q15、Q16 死按钮） | ① 新增 `demo-data.js`（`window.MGS_DATA`）：产品名/用户/导航/视图/最近打开全部集中于此，`index.html`/`app.js` 不再写死演示文案；② 导航由数据渲染，canonical view id 一套，无单向别名映射；③ `window.__glass.setData(d)` 可在运行时替换数据并重渲染；④ `.tab.add` 死按钮移除（遵循「不留假按钮」）；⑤ 13 项 solve 结果仍齐全、外观与 01 基线截图一致 | done | EVIDENCE/20261219-T4-smoke-test.txt §1 §8 §11；截图 20261219-T4-shot-01/06 |
| T4 | 回归与构建：`test/smoke.js`（无头 Chrome CDP，零依赖）；强化 `verify.js`（Q13）；`build.js` 替换安全（Q12） | ① `node test/smoke.js` 一条命令跑完输出 PASS/FAIL，退出码 0，覆盖 T1–T3 全部断言；② `node verify.js` 覆盖 slotAlpha 端点、solveBare、solveGlass，常量取自 `app.js` 源码，失败退出码非 0；③ `build.js` 用函数替换且缺 marker 报错，重建后 `shell.html` 含 `demo-data.js` 内容 | done | EVIDENCE/20261219-T4-build-cmd.txt、20261219-T4-verify-cmd.txt、20261219-T4-smoke-test.txt |
| T5 | 文档与证据收尾 | ① README/ARCHITECTURE/CONTRIBUTING/CHANGELOG 与新结构一致；② ISSUES 中 T1–T4 对应条目 answered/deferred 并写结论；③ DECISIONS 记录非显然取舍；④ `python protocol_check.py monet-glass-shell` 通过；⑤ EVIDENCE 存 smoke 输出、verify 输出、构建输出、修复后截图 | done | EVIDENCE/20261219-T5-protocol-check.txt、20261219-T4-*.txt、20261219-T4-shot-*.png |

## 范围变更
- 2026-12-19 用户确认：范围＝「修真 bug + 回归脚本 + 文档」；技术形态＝保持原生 JS/CSS 零依赖；演示内容＝「抽成可替换数据层」。原草案已含 T3，无范围缩减；`core.js` 拆分明确移出本轮（见 ISSUES Q17 / DECISIONS D5）。

---

## 阶段二：隐式不变量 / 硬编码 / 组件分类 / 联动审计（只读，2026-12-19）

> 范围变更：新增只读审计阶段（不修改源码/产物）；新发现缺陷登记为 Q18–Q35（open），修复排期待用户拍板。

| ID | 任务 | 验收标准（可检验） | 状态 | 证据 |
|----|------|------------------|------|------|
| T6 | 枚举隐式不变量并形式化/穷举/找反例 | 54 条不变量逐条判定（成立 25 / 条件成立 10 / 反例 18 / 未证 1）；合法域内 96 场景扫描 0 失败；每条反例可复现 | done | docs/UI-AUDIT.md §2；EVIDENCE/20261219-T6-audit-test.json、-mini-test.json、-extra-test.json |
| T7 | 硬编码 UI 清单与必要性判定 | 列出 CSS/JS 全部硬编码（颜色/圆角/阴影/几何/配置/文案/测试）；给判定矩阵（保留 / 应 token 化 / 应数据化 / 删除）；发现 shadow 死控件与 radius 局部覆盖 | done | docs/UI-AUDIT.md §4；EVIDENCE/20261219-T6-count-test.json；audit-test B/C/P |
| T8 | 组件分类与交互联动矩阵 | 5 主类 + 复合内容项 + 19 蓝图；实例盘点（45 button / 13 input / 3 纯指针行 / 3 拖拽行）；输入机制×控件覆盖矩阵；状态→控件表示覆盖表；29 条操作联动逐行判定 | done | docs/UI-AUDIT.md §5–§6；EVIDENCE/20261219-T6-count-test.json |
| T9 | 协议收口 | Q18–Q35 登记（4 列格式）；DECISIONS D9；protocol_check 通过；证据归档并提供审计脚本 | done | EVIDENCE/20261219-T6-protocol-check.txt、EVIDENCE/probes-20261219/ |

---

## 候选 backlog：v0.0.4 需求对齐（R1–R16，**未排期 / 未转 todo**）

> 来源：`docs/REQ-ALIGNMENT-v0.0.4.md`（参考快照 `docs/refs/`）。用户 2026-12-19 决定「先只归档」：本节只登记，不构成承诺；选 A/B/C 层后再转正式任务并写验收证据。
> 优先级图例：A = 模板可信前必须做；B = 作为高功能密度 Electron 模板建议做；C/N/A = 扩展位或不适用（理由见对齐文档 §3–§4）。

| ID | 候选需求 | 层 | v0.0.4 依据 | 关联 Q | 状态 |
|----|----------|----|-------------|--------|------|
| R1 | 统一 schema / 校验 / 迁移：`MGS_DATA`、`.pack`、`STATE v1`、URL 参数共用 sanitize；非法值回退默认 | A | S1-6 / S2-4 / S3-3 | Q26–Q28, Q38 | backlog |
| R2 | 状态归属登记表 + 空值语义规范（0/false/""/null/未知区分） | A | §3.5 / §3.6 / S2-1 / S2-2 | Q27, Q28 | backlog |
| R3 | 稳定身份与选中保持：候选色卡只量化一次/缓存、点选后保持 `.on`、包/视图 id 稳定 | A | S2-3 | Q20 | backlog |
| R4 | 反馈套件：Toast(含 Undo)、行内错误、ConfirmDialog、保存四态（已保存于 HH:mm/失败可重试），替换原生 alert | A | §4.1/§4.2/§4.7 / A6 / E3 / E4 | Q36, Q38 | backlog |
| R5 | 状态块：Empty（筛选无结果=说明+清除 CTA）、Loading 骨架、Error+重试、禁用+原因、ErrorBoundary | A | §3.2/§3.4 / A2 / A4 / A5 | Q37 | backlog |
| R6 | 焦点/键盘/读屏：设置页焦点陷阱+inert+归还；行/上传/拖拽键盘等价；range label；aria-live 播报保存/AA/Toast | A | §5.1/§5.4 / H1/H2/H5/H7 | Q24, Q39 | backlog |
| R7 | 触控热区 ≥44px + 无 hover 降级（pointer:coarse 生效，不带坏桌面观感） | A–B | §5.4 / H3 | Q39 | backlog |
| R8 | 设计令牌补齐：radius/shadow 真消费；字号阶/间距/密度/z/动效；prefers-reduced-motion 降级 | A | §6.2 / S2-7 / H6 / J4 | Q18, Q19, Q32, Q33 | backlog |
| R9 | 视图 URL 路由 + 历史：`?view=` 白名单、pushState/popstate、复制视图链接 | B | §5.2 / G1 / G6 / 标准 9 | Q40 | backlog |
| R10 | 跨标签同步 + 恢复提示（storage/BroadcastChannel；已恢复横幅保留/丢弃） | B | §5.2 / G2 / G3 | Q41 | M5 排期（docs/M5-PLAN.md M5b） |
| R11 | 导入预检/差异预览、导出可靠文件下载与失败兜底、快捷键帮助 `?` | B | §4.3 / E8 / E9 / H2 | Q26, Q36 | M5 排期（docs/M5-PLAN.md M5c） |
| R12 | 文案字典（i18n-ready）+ 语言/密度/无障碍偏好补全 | B | §5.4 / H8 / J1 | Q42 | ✅ 全部完成（i18n shell 0.3.0；密度/减少动效 shell 0.4.0 + kit 0.5.0，docs/R12-PREFS.md） |
| R13 | 命令面板升级：命令框从过滤→可执行命令（切视图/预设/导出/设置），带反馈 | B–C | §1 L3 / §6.1 | — | backlog |
| R14 | 状态实验室 + 故障注入（开发页切空/载/错/无权限/部分成功；`?fault=storage/url/pack/data`） | B（可选） | S3-7 / S3-8 | Q31 | backlog |
| R15 | 外观调参撤销/重做（连续试探→随时反悔；预设/滑杆/槽/色卡入撤销栈，原子回滚） | B（可选，大） | §4.3 / §9 | Q36 | backlog |
| R16 | 测试分层：框架不变量（数据无关）vs demo 快照（读 `demo-data.js` 生成期望） | A | S3-9 / §6.4 | Q31 | ✅ done（2026-12-26 M5a：test/expect.js 推导层，换数据实验全绿） |

> 范围变更记录：2026-12-19 新增本节（仅候选登记，不改动 T1–T9 承诺与状态；不排期）；用户选择「先只归档 + 写候选 backlog + 复制原文到 docs/refs」。
---

## 阶段三：M4 并入 monet-ui-kit + 壳层四件（2026-12-26 启动）

> 计划与逐切片验收明细见 `docs/M4-PLAN.md`（切片 M4a–M4f、决策 D1–D6、风险与边界）；本表只登记已开工切片的状态。

| ID | 任务 | 验收标准（可检验） | 状态 | 证据 |
|----|------|------------------|------|------|
| T10 | M4a 引擎统一：求解数学单源到 `vendor/core.js`（monet-ui-kit v0.4.0 core 副本），app.js 薄适配，verify.js 直接加载同一实现 | `npm run check` 全绿：verify **5,279** ✓（断言数不变）、smoke 87 → **88**（+ MGS_CORE 单源断言）；app.js 不再含 solveGlass/solveBare/slotAlpha 实现；ARCHITECTURE 技术债表核销 | done | CHANGELOG「2026-12-26 · M4a」条目；DECISIONS D12；ISSUES Q17 answered |
| T11 | M4d 持久化 schema/迁移（R1）：`mgs.state.v2` + v1→v2 迁移器 + sanitize（URL #s= 与 .pack 共用） | `npm run check` 全绿：verify 5,279 ✓、smoke 88 → **108**（+20：迁移 / 坏档回退 / URL 净化 / 导入净化 / setData 原子）；Q26–Q28 answered | done | CHANGELOG「2026-12-26 · M4d」条目；DECISIONS D13；ISSUES Q26/Q27/Q28 |
| T12 | M4b 标准件替换·第一批（R4）：写 49 个 `--md-sys-color-*` + vendor kit tokens/kit.css/monet-kit.js；4 处 alert → Kit toast；危险操作补确认 | `npm run check` 全绿：verify 5,279 ✓、smoke 108 → **119**（hook alert 0 次、toast 反馈、确认对话框三态）；Q36 反馈部分落地 | done | CHANGELOG「2026-12-26 · M4b」条目；DECISIONS D14 |
| T13 | M4c URL 路由白名单（R9）：`?view=` 白名单 + pushState/popstate + 复制视图链接 | `npm run check` 全绿：verify 5,279 ✓、smoke 119 → **126**（合法直达 / 非法回退 / 后退前进 / 复制链接 / file://）；Q40 answered | done | CHANGELOG「2026-12-26 · M4c」条目；DECISIONS D15；ISSUES Q40 |
| T14 | M4e 外观撤销栈（R15）：Ctrl+Z / Ctrl+Shift+Z，外观意图入栈、拖动合并、上限 50 | `npm run check` 全绿：verify 5,279 ✓、smoke 126 → **138**（合并 / 回滚 / 重做 / 上限 / 落盘一致 / 文本框不劫持）；Q36 撤销部分落地 | done | CHANGELOG「2026-12-26 · M4e」条目；DECISIONS D16；ISSUES Q36 |
| T15 | M4f 命令面板升级（R13）：可执行命令 + 键盘选择 + toast 反馈 | `npm run check` 全绿：verify 5,279 ✓、smoke 138 → **146**（列命令 / 过滤 / Enter 执行切视图 / 预设 / 撤销 / 明暗 / Esc / 无匹配占位） | done | CHANGELOG「v0.1.0 · M4f」条目；DECISIONS D17 |
| T16 | M4 收口：shell 版本 0.0.2 → **0.1.0**（D6）；M4 六切片（a–f）全部完成并推送 | `npm run check` 全绿（verify 5,279 / smoke 146）；M4-PLAN 六切片 ✅ | done | package.json 0.1.0；docs/M4-PLAN.md |

---

## 阶段四：M5 测试分层 + 跨标签同步 + 导入预检（2026-12-26 启动）

> 计划与决策见 `docs/M5-PLAN.md`（切片 M5a–M5c、决策 D1–D7、风险与边界）；本表只登记已开工切片的状态。

| ID | 任务 | 验收标准（可检验） | 状态 | 证据 |
|----|------|------------------|------|------|
| T17 | M5a 测试分层（R16）：`test/expect.js` 推导层 + smoke 期望值改推导 + 换演示数据用例 | `npm run check` 全绿：verify 5,279 ✓、smoke 146 → **150**；**换数据实验**：替换 demo-data.js（宿主壳/7卡）+ 重建 → 150 全绿、一行测试不改；Q31 answered | done | CHANGELOG「2026-12-26 · M5a」；DECISIONS D18；ISSUES Q31 |
| T18 | M5b 跨标签同步（R10）：rev/savedAt + BroadcastChannel/storage 双通道 + focus 对账 + 恢复横幅 | `npm run check` 全绿：verify 5,279 ✓、smoke 150 → **160**（+10：落盘广播 / 横幅不覆盖 / 采用对齐不回写 / 保持静默与再提示 / 过期忽略 / focus 兜底 / 横幅不随视图丢 / file:// 对账）；Q41 answered | done | CHANGELOG「2026-12-26 · M5b」；DECISIONS D19；ISSUES Q41 |
| T19 | M5c 导入预检 / 导出下载 / 快捷键帮助（R11）：Kit 差异表 + intentUndo('import') + a[download] + `?` 帮助 | `npm run check` 全绿：verify 5,279 ✓、smoke 160 → **174**（下载产物往返 / 差异表取消与应用 / 撤销整包回退 / 忽略标注 / `?` 三态 / 两条新命令）；Q26/Q36 残留关闭；shell 0.2.0 | done | CHANGELOG「v0.2.0 · M5c + M5 收口」；DECISIONS D20；ISSUES Q26/Q36 |

> **阶段四收口（2026-12-26）**：M5a/M5b/M5c 全部完成——backlog 的 A 级与 B 级需求全部落地或有明确 N/A 理由（R12 i18n N/A、R14 完整故障注入暂缓）。backlog R10/R11/R16 状态见上方候选表。 |
