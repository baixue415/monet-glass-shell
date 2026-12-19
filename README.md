# Monet Glass Shell · 接入文档

一套「壁纸驱动 + 可分层换肤」的界面外壳。输入一张壁纸和一组材质参数，输出一整套可直接消费的颜色与材质令牌。

原型是单文件 HTML（`shell.html`），但架构不绑定框架——规则与计算都在 `app.js` 里，替换渲染层不影响上层逻辑。

> **文档分工**
> - 本文（`README.md`）：怎么对接、pack 怎么写、宿主需要提供什么
> - `ARCHITECTURE.md`：内部结构、数据流、状态模型、技术债
> - `CONTRIBUTING.md`：改动流程、约定、自检清单、禁区
> - `CHANGELOG.md`：每个版本改了什么、为什么这么定

---

## 1. 文件构成

| 文件 | 作用 |
|---|---|
| `shell.html` | 单文件成品，内联了 CSS / 演示数据 / JS / MCU，双击即开 |
| `index.html` / `app.css` / `app.js` | 骨架 / 样式 / 状态与算法（改这里） |
| `demo-data.js` | **可替换演示数据层**（`window.MGS_DATA`）：产品名、用户、导航、视图、最近打开；换真实数据只改这一处 |
| `build.js` | `node build.js` → 重新生成 `shell.html`（缺占位/残留外链会直接报错退出） |
| `mcu.iife.js` | Google `@material/material-color-utilities` 0.4.0 的打包产物 |
| `verify.js` | 离线验证取色、`slotAlpha` 端点、`solveGlass` / `solveBare` 不变量（不开浏览器，失败退出码 1） |
| `test/cdp.js` / `test/smoke.js` | 端到端回归：无头 Chrome 真实打开 `shell.html` 跑 87 项断言（零第三方依赖） |
| `package.json` | 只有脚本别名：`npm run build / verify / test / check`（无依赖树，不需要 `npm install`） |
| `start.bat` | 起本地服务器并打开（http 下 localStorage 才可靠） |

---

## 2. 核心链路

```
壁纸
 └─ 采样 160×90 → Celebi 量化(128 簇)
      ├─ 整图色调 ringSeed()      ← 默认
      ├─ 主色簇 Score()[0]        ← 备选
      └─ 用户手选（四张候选里点）
           ↓ seed
      CorePalette → 6 组色板 × 13 阶（primary/secondary/tertiary/neutral/neutralVariant/error）
           ↓
  每个控件按自己的矩形采样背景 B（采样画布带 blur）
           ↓
  合成色 S = α·G + (1-α)·B          ← 必须按合成后的实际颜色算对比度
           ↓
  遍历 tone 求解 CR ≥ 4.5，不行则抬 α（步进 0.05，上限 1）
           ↓
  写入 inline style，同时回传实测 CR 给「可读性检查」
```

**不变量**：`contrast(onSurface, S) ≥ 4.5`。任何自动修正都要在 UI 上显式标记（`已抬升`），不允许静默改参数。

---

## 3. 可调项

### 3.1 全局参数

| 参数 | 范围 | 说明 |
|---|---|---|
| `alpha` | 0 – 1 | 0 时进入「裸文字模式」：无底板，只换前景色 |
| `blur` | 0 – 100 px | 同时作用于 `backdrop-filter` 与采样窗口 |
| `radius` | 0 – 2 × | 基准 sm 8 / md 12 / lg 20，乘以系数 |
| `shadow` | 0 – 2 | 0 无 / 1 柔 / 2 悬浮，仅浮层使用 |
| `mode` | dark / light / system | **明暗只跟系统和用户，不跟壁纸** |
| `seedMode` | ring / cluster / manual | 取色策略 |

### 3.2 材质槽

| 槽 | 含义 | alpha 偏移 | tone 偏移 |
|---|---|---|---|
| `surface.rail` | 左侧抽屉 | −0.28 | −6 |
| `surface.nav` | 顶部标签栏 | +0.12 | −4 |
| `surface.card` | 卡片 / 模块 | −0.10 | 0 |
| `control.input` | 命令框 | −0.04 | −2 |
| `surface.list` | 列表面板 | −0.12 | +3 |

规则：

- **偏移不是乘数**。实际值 = `clamp(α + off × 4α(1−α), 0, 1)`，两端自动归零——拉到 100% 就是完全不透明，拉到 0% 就是全透。
- **浅色档 tone 偏移取反**：深色档「更实」= 更暗，浅色档「更实」= 更白。
- **层级不靠 alpha 也成立**：tone 差独立存在，所以 100% 不透明时四层仍可分。

### 3.3 分区取色的强度

```
want = wantFlat + (wantBg − wantFlat) × (1 − α × 0.8)
```

α 越高，背景权重越低。不透明时趋同于统一基色（避免深浅拼贴），越透越跟背景走。

---

## 4. 皮肤包（pack）

三层叠加，**上覆盖下，缺省即继承**：

```
我的覆盖（用户实时调整）  →  导入的包  →  软件包  →  基础包
```

### 4.1 格式

```json
{
  "version": ".2",
  "name": "高对比试试",
  "extends": "glass.v0.4",
  "slotBasis": "offset",
  "mode": null,
  "seedMode": "ring",
  "manualSeed": null,
  "params": { "alpha": 0.9, "blur": 8 },
  "slots": { "card": -0.02 },
  "seed": { "rule": "from-wallpaper" }
}
```

| 字段 | 说明 |
|---|---|
| `extends` | 声明基于哪个包，仅作说明用途（实际合并看列表顺序） |
| `slotBasis` | 固定 `offset`。数值是相对偏移，不是绝对不透明度 |
| `params` | 只写要覆盖的项，没写的继承下一层 |
| `slots` | 同上，只写要覆盖的槽 |
| `mode` | `dark` / `light` / `system`，`null` 表示不覆盖 |
| `seed` | 存**规则**不存取色结果（`from-wallpaper`），换壁纸仍然生效 |

### 4.2 边界（重要）

pack **只能改材质，不能改布局**：

- 可改：颜色相关、alpha、blur、radius、shadow、明暗、取色策略
- 不可改：元素位置、顺序、显隐、间距

这是框架能长期维护的前提。包作者改不动可用性，只会改变观感。

### 4.3 不完整的包

允许只声明一个字段。例如只改一个槽：

```json
{ "name": "只调抽屉", "slots": { "rail": -0.15 } }
```

导入后它会插在「我的覆盖」下面，其余全部继承。

---

## 5. 接一个新软件要改哪里

| 层 | 改什么 | 在哪 |
|---|---|---|
| 品牌 | logo、产品名、字体 | `.brand` 的 SVG / `--font-ui` / `demo-data.js` 的 `product` |
| **演示数据** | 产品名、用户、导航、视图、最近打开 | **`demo-data.js`（或运行时 `__glass.setData({...})`）** |
| 基础包 | 默认参数、五个槽的偏移、明暗规则 | `LAYERS.base` |
| 软件包 | 如果这个软件需要不同的层级感 | `LAYERS.app`，或发布成 `.pack` |
| 布局槽 | 标签栏 / 侧栏 / 主区 / 浮层 | `index.html` 的 `.shell` 网格 |
| 业务模块 | **只声明结构，不写颜色** | `demo-data.js` 的 `views[id].mods` + `.card` 生成逻辑 |

### 5.1 数据层契约（contact）

`demo-data.js` 只放**结构与文字**，键名固定：

```js
window.MGS_DATA = {
  product: 'Monet Glass', user: { name: '林', avatar: '林' }, cmdPlaceholder: '…',
  nav: { rail: [{ id, icon, title }], tabs: [{ id, label }] },   // id 为 canonical view id
  views: { '概览': { greet: '下午好', meta: '周二 · 11 月 17 日', mods: [['卡片名','iconKey']] } },
  recent: [{ title: '…', time: '…', view: '数据' }]             // view 指向 nav 的 id
};
```

- **一套 canonical id**：抽屉 `数据`、标签 `数据看板`（label）、最近打开的 `view` 都指向同一个 `id`，高亮只认 id，不再需要单向别名表。
- `icon` / 第二个字段是图标名，可用键：`grid / bars / image / list / user / chart / bolt / sliders / doc`（未知键回退 `grid`）。
- 运行时可整体替换：`window.__glass.setData({...同名字段})` → 重渲染导航/视图/最近打开并重算玻璃。
- `views` 里没有的卡片名会进入兜底详情视图（标题=卡片名，卡片=概览/明细/设置三张），导航保持当前分区高亮。
- **模块作者不写颜色**——这条如果破了，换肤就失效了。

---

## 6. 宿主需要实现的接口

原型用浏览器 API 顶替了这些，打包成真实软件时由宿主提供：

| 能力 | 原型做法 | 宿主应替换为 |
|---|---|---|
| 壁纸来源 | 3 张程序化渐变 + 文件上传 | 系统壁纸 API / 本地图库 |
| 状态持久化 | localStorage（http）/ URL `#s=`（file）；启动 `loadState()` 读回 | 应用配置目录（JSON 文件） |
| 业务数据 | `demo-data.js` 静态表 / `__glass.setData()` | 真实数据源映射成 `MGS_DATA` 同名字段 |
| 图像采样 | Canvas `getImageData` | 各平台原生解码后转 RGBA |
| 窗口控制 | 无 | 标题栏、最小尺寸、多显示器 |

持久化格式就是 `saveState()` 的 JSON（`v: 1`），字段：`params / slots / mode / seedMode / manualSeed / order / custom / enabled / auto / wall / view`。
宿主接管时只需把 `loadState()` 改为从配置目录读、把 `saveState()` 写回配置目录；**首屏不要落盘**（会覆盖刚读回的状态）。
调试/自动化接口在 `window.__glass`：`setData` `setUser` `setWall` `state` `pure`（求解器纯函数）等。

---

## 7. 已知限制

- **`file://` 下 localStorage 不跨导航**。原型按协议降级为写入 URL `#s=...`，刷新由 `loadState()` 从 hash 读回（已自动化验证）；http 下走 localStorage。
- **单文件体积 199.6 KB**（其中 108 KB 是 MCU）。桌面端可忽略，Web 端建议按需加载。
- **标签页是演示态**：切换会换内容，但不是真正的多文档模型；活动视图只存 canonical id，文件标题不持久化。
- **导出包不含壁纸**，只含规则与（手选时的）种子。
- **没有内置图库**：需要时由宿主提供壁纸列表，或在 `WALLS` 里加渐变预设。
- **求解/渲染仍集中在 `app.js`**：纯函数未拆成独立 `core.js`（见 `DECISIONS.md` D5，延期项）。
- **存储 schema 无迁移器**：`v !== 1` 的存档会被直接忽略；演示数据层 `normalizeData()` 只兜底空字段，不做严格校验。
- **裸文字模式无更多手段**：极端亮背景下的裸文字（如「最近打开」实测 3.94:1）只能如实标「未达标」（Q14 待定）。

---

## 8. 想改算法时看这几处

| 想调什么 | 改哪个函数 |
|---|---|
| 取色来源 | `extractSeed()` / `ringSeed()` / `pickCandidates()` |
| 期望明度 | `solveGlass()` 里的 `want` 计算 |
| 对比度目标 | `TARGET_CR`（常量，一处改全生效） |
| 自动抬升策略 | `solveGlass()` 的 auto 分支 |
| 圆角基准 | `RADIUS_BASE` |
| 槽的默认偏移 | `LAYERS.base.slots` / `LAYERS.app.slots`（滑杆量程在 `buildSlotTable` 的 ±40%） |
| 改演示内容 | `demo-data.js`（**不要**在 `app.js` / `index.html` 写死业务文案） |

改完必须跑两件事：

```bash
node verify.js        # 离线：常量与 slotAlpha 直接从 app.js 源码抽取 + 求解不变量扫描；断言失败退出码 1
node test/smoke.js    # 端到端：无头 Chrome 真实打开 shell.html，87 项断言（加 --shots 顺带存截图）
```

`node test/smoke.js` 需要本机有 Chrome 或 Edge（找不到会明确报错；也可用环境变量 `CHROME_PATH` 指定）。
