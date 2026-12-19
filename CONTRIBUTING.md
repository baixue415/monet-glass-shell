# 协作开发规约

> 这个项目小，规约只定两件事：**别破坏不变量**、**改动可被验证**。
> 其余（风格、命名）给统一做法，不强制到标点。

---

## 一、环境与命令

```bash
# 依赖：Node（构建 / 离线验证 / 端到端回归）+ 本机 Chrome 或 Edge（回归用）+ Python（start.bat 预览，可选）
node build.js          # 源文件 → shell.html（必须每次改完都跑；缺占位或残留外链会报错退出）
node verify.js         # 离线：常量/slotAlpha 从 app.js 源码抽取，扫描 solveGlass / solveBare 不变量；失败退出码 1
node test/smoke.js     # 端到端：无头 Chrome 真实打开 shell.html，87 项断言；--shots 顺带把截图写进 EVIDENCE/
start.bat              # 起 http 服务并打开（持久化在 http 下才可靠）
# 或者用 package.json 的别名：npm run build / verify / test / check
```

**没有依赖树**，不需要 `npm install`。`build.js` / `verify.js` / `test/*.js` 只用 Node 内置模块；`test/smoke.js` 找不到浏览器会明确报错，可用环境变量 `CHROME_PATH` 指定。

---

## 二、改动流程（五步，不可跳）

```
1. 改源文件        只动 index.html / app.css / demo-data.js / app.js
2. node build.js   生成 shell.html（漏了这步，别人打开看到的是旧版）
3. node verify.js  离线不变量
4. node test/smoke.js  端到端回归（需要 Chrome/Edge）
5. 记录            在 CHANGELOG 追加一行、更新 ISSUES 状态；声称完成前把证据存进 EVIDENCE/
```

**`shell.html` 是产物，不要手改**。它每次构建都会被覆盖，改了也会丢。

---

## 三、代码约定

### 3.1 文件职责

| 文件 | 只放这些 |
|---|---|
| `index.html` | 骨架、图标 SVG（品牌/设置入口/搜索按钮）、无样式内容。**导航、卡片、最近打开、头像、占位符由数据渲染，不写死** |
| `app.css` | 样式、变量默认值。**颜色一律走变量**，不写死 |
| `demo-data.js` | **演示数据**（`window.MGS_DATA`）：产品名/用户/导航/视图/最近打开，只声明结构与文字 |
| `app.js` | 状态、算法、渲染、绑定。按现有分段注释组织 |
| `build.js` | 只用函数替换内联五个源文件，并校验占位存在、无外链残留 |
| `verify.js` | 离线验证（源码抽常量 + 不变量扫描），失败退出码 1 |
| `test/cdp.js` `test/smoke.js` | 无头浏览器端到端回归，不改项目源文件（`--shots` 只写截图到 EVIDENCE/） |

### 3.2 命名

- 常量：`SCREAMING_SNAKE`（`TARGET_CR`、`RADIUS_BASE`）
- 状态：`S.xxx`（运行时）、`LAYERS` / `LAYER_ORDER`（持久层）
- DOM id：小驼峰（`packList`、`coverList`）；class：中划线（`pack-foot`）
- 函数：动词开头（`resolveLayers` / `renderPacks` / `setUser` / `solveGlass`）

**命名要能回答"它改什么"**。`handleClick` 这种不算。

### 3.3 分段注释

`app.js` 用 `/* ---------------- 分段名 ---------------- */` 组织，新增代码放进对应段，不要开新段除非真是新职责。

### 3.4 颜色

- CSS 里禁止出现十六进制颜色（`:root` 的默认值除外）
- 需要"跟主题走的半透明"，用 `color-mix(in srgb, var(--fg) N%, transparent)`
- 需要"跟档位走"，用 `--fg` / `--fg2` / `--fg3` / `--line`，不要在 `body.light` 里逐条覆盖

---

## 四、六类常见任务怎么做

### 4.1 加一个材质槽

```
① LAYERS.base.slots 里加默认偏移
② SLOT_ROWS 里加一行（会进设置页的表）
③ collect() 里给对应元素加 toff（层级 tone 偏移）
④ 核对：100% 时该槽应变成完全不透明，0% 时应完全透明
```

不用改 `solveGlass`——它只认 `off` 和 `toff`。

### 4.2 加一个视图 / 换一整套数据

全部在 `demo-data.js` 里改，**不动 `app.js`**：

```js
// 1) views 里加一个 canonical id（抽屉、标签、最近打开都认这个 id）
'报表': { greet: '报表', meta: '3 个视图', mods: [['日报', 'bars'], ['周报', 'chart'], ['导出', 'bolt']] },
// 2) 想让它出现在抽屉 / 标签栏，就在 nav.rail / nav.tabs 里加同 id 的条目
{ id: '报表', icon: 'bars', title: '报表' }            // rail：title 是 tooltip
{ id: '报表', label: '报表' }                           // tabs：label 是显示文案
```

- 抽屉叫「数据」、标签叫「数据看板」？**同一个 `id: '数据'`**，各写各的 `title/label` 即可——两侧高亮只认 id，不再需要别名表。
- 最近打开条目 `{ title, time, view: '数据' }`：`view` 指向 id，点击后进入该视图并显示 `title` 作为标题。
- 视图表里没有的卡片名会走兜底详情页（概览/明细/设置），导航保持在当前分区高亮。
- 宿主接真实数据：`window.__glass.setData({...同名字段})` 整体替换并重渲染。

### 4.3 加一个图标

- `viewBox="0 0 16 16"`，`fill="none"`，`stroke="currentColor"`，线宽 1.3–1.5
- **路径必须用绝对指令**（`M / L / C`）。相对写法（`l2.8.9`）会导致整条 path 被浏览器**静默丢弃**——不报错、不显示，极难排查
- 15px 下只靠三样东西表意：轮廓、缺口、外扩。曲线和细节在这个尺寸是负收益
- 注册进 `ICONS`，数据里用键名引用；未知键回退 `grid

### 4.4 加一个预设

`PRESETS` 加一行即可，`buildPresets` 自动渲染。`label` 要与 `params` 对得上（人眼校验用）。

### 4.5 改取色

只改 `extractSeed` 的内部实现，**返回类型必须是 ARGB 数字**。改完立刻 `node verify.js` 看三档采样是否合理。

### 4.6 改求解策略

`solveGlass` 是核心，改之前先回答三个问题：

- 用户的 alpha 还诚实吗？（端点是否还归零）
- 自动修正还会被标记吗？（`adjusted` 字段，抬升只能 0.05 步进、≤ 1、auto 关不改参）
- 返回对象的字段齐吗？（`F / G / C / alpha / tone / ratio / ok / adjusted / mode`；裸文字 `G` 为 `null`）

少一个字段，`renderAA` / `apply` / `renderMini` 就会拿到 `undefined` 而不报错。
改完跑 `node verify.js`（扫描 1920 例 + 裸文字）和 `node test/smoke.js`（页面内真实 `solveGlass`/`solveBare`/`slotAlpha` 扫描）。

### 4.7 改默认值 / 量程

- 槽默认偏移在 `LAYERS.base.slots` / `LAYERS.app.slots`；滑杆量程在 `buildSlotTable`（±40%），改默认别超出量程（曾因 ±18 装不下 −30% 被钳制）。
- 全局参数范围：`alpha 0–1`、`blur 0–100`、`radius 0–2`、`shadow 0–2`；导入包会按 `PARAM_LIMITS` 钳制、非数值丢弃。

---

## 五、自检清单（每次改完过一遍）

- [ ] `node build.js` 跑过，`shell.html` 时间戳是最新的
- [ ] `node verify.js` 通过（退出码 0）
- [ ] `node test/smoke.js` 通过（退出码 0；它已覆盖：首屏 13 项达标、深浅两档、0%/100% 端点、空格键、导入包、XSS、窄屏 860、file:// hash、导航高亮、`setData`）
- [ ] 深色档、浅色档各看一遍眼（`?mode=dark` / `?mode=light`）
- [ ] 不透明度拉到 0 再拉回：裸文字不崩、卡片边框恢复（Q2/Q3 回归）
- [ ] 改过文案/导航/卡片：确认只动了 `demo-data.js`，没往 `app.js`/`index.html` 里写死演示内容
- [ ] 新增文字在浅色档下可读（用 `test/smoke.js` 的断言或取色脚本量，不靠眼睛）
- [ ] 如果动了渲染，`?debug=1` 状态条数值仍合理
- [ ] 证据存进 `EVIDENCE/`，CHANGELOG 补一行

---

## 六、禁区

| 禁止 | 原因 |
|---|---|
| 在 `apply()` 之后直接改元素颜色 | 下一帧被覆盖，表现为"闪一下" |
| 从 DOM 读回数值当作状态 | `S` 才是唯一真相，读 DOM 会造成双源 |
| 引入 `color: #xxxxxx` 字面量 | 换肤立刻失效 |
| 在业务模块里写内联样式 | 同上，模块只能声明结构 |
| 把用户 alpha 静默抬升而不标记 | 违反不变量 2，用户会失去信任 |
| 直接改 `shell.html` | 构建覆盖，改动丢失 |
| 用相对路径写图标 SVG | 静默失效（见 4.3） |
| 给"还没做"的功能留假按钮 | 点了没反应比没有更糟，要么做要么给占位说明 |
| 在 `app.js` / `index.html` 里写死演示文案 | 换数据要改多处；全放 `demo-data.js`（`test/smoke.js` 会断言） |
| 在首屏（`boot` / `renderView`）里 `saveState()` | 会覆盖 `loadState()` 刚读回的存档（Q1 的根因） |
| 在 `apply()` 之外改内联样式（含 borderColor） | 玻璃/裸文字两个分支必须互相复位；写样式只在 `apply()` |

---

## 七、提交与版本

项目目前无 git。**第一步建议**：

```bash
git init
git add .
git commit -m "chore: 初始化 monet-glass-shell 原型"
```

### 7.1 分支

- `main`：可交付状态（`shell.html` 一定是构建过的）
- `feat/<主题>`：功能
- `fix/<主题>`：修复

小改动可以直接在 main 上做，改完立刻构建并提交。

### 7.2 提交信息

```
<类型>: <一句话说清改了什么>

体：为什么改、影响了哪些不变量、怎么验证的
```

类型：`feat` / `fix` / `refactor` / `style` / `docs` / `chore`

例：

```
fix: 换壁纸时手动选色未重置导致取色不刷新

extractSeed 在 manual 模式下提前返回，跳过了重新量化。
现在 setWall 会清空 manualSeed 并回退到 ring。

验证：手选第 2 张候选 → 上传新图 → seed 变为新图的 H343。
```

### 7.3 评审（哪怕是自评）

看三件事，不必逐行读：

1. **有没有碰不变量**（`ARCHITECTURE.md` 第五节）
2. **有没有新增字面量颜色 / 相对路径 SVG / 假按钮**
3. **`shell.html` 是否重新构建**

---

## 八、文档分工

| 文件 | 读者 | 什么时候改 |
|---|---|---|
| `README.md` | 要对接宿主的人 | 接口、pack 格式、可调项变了 |
| `ARCHITECTURE.md` | 要改代码的人 | 数据流、状态模型、模块边界变了 |
| `CONTRIBUTING.md` | 一起改的人 | 流程、约定变了 |
| `CHANGELOG.md` | 所有人 | 每次实质改动 |

**三者不重复**：README 讲"怎么用"，ARCHITECTURE 讲"为什么这样"，CONTRIBUTING 讲"怎么改"。
