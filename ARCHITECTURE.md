# 架构说明

> 给「要改这个项目的人」看的。想了解怎么对接宿主，看 `README.md`。

---

## 一、一句话结构

**一个单向数据流 + 三种状态 + 一条渲染管线。**

```
用户操作 ──▶ setUser() ──▶ LAYERS.user ──┐
                                          ├─▶ resolveLayers() ──▶ S（运行时快照）──▶ apply() ──▶ DOM
包定义 ──▶ LAYERS[id] ────────────────────┘
顺序表 ──▶ LAYER_ORDER ───────────────────┘
```

**禁止反向**：`apply()` 只读 `S`，从不写回。DOM 上的数值永远来自 `S`，不是从 DOM 里读的。

---

## 二、三种状态，别混

| 名字 | 是什么 | 谁能改 | 生命周期 |
|---|---|---|---|
| `LAYERS` | 包定义（base / app / user / 导入的） | `setUser`、`importPack`、`clearUser` | 持久化 |
| `LAYER_ORDER` | 覆盖优先级（数组，上高下低） | 拖拽、导入 | 持久化 |
| `S` | **派生快照**，每帧重算 | 只由 `resolveLayers()` 写 | 内存，随时可弃 |

关键约束：

- `S.params` / `S.slots` / `S.mode` 是**副本**，改它们不会影响包，下一帧就被覆盖。
- 要改设置，唯一入口是 `setUser(section, key, val)`。
- `saveState()` 存的是 `LAYERS` 和 `LAYER_ORDER`，**不存 `S`**。

---

## 三、模块地图

`app.js` 按职责分段，从上到下：

| 段 | 主要函数 | 职责 |
|---|---|---|
| 色彩工具 | `lin` `lum` `contrast` `mix` `esc` | 纯函数，无状态 |
| 状态 | `S` `LAYERS` `LAYER_ORDER` | 见上 |
| 包合并 | `resolveLayers` `slotOwner` `setUser` `clearUser` | 三层叠加与写入 |
| 壁纸 | `drawWallpaper` `setWall` | 生成/绘制到离屏 canvas |
| 取色 | `extractSeed` `ringSeed` `pickCandidates` | 量化 → seed → 候选 |
| 色板 | `buildPal` | CorePalette + 钳制中性板 |
| 采样 | `rebuildSample` `sampleRect` | 低分辨率采样画布 |
| 求解 | `solveGlass` `solveBare` | 遍历 tone 求对比度 |
| 收集/应用 | `collect` `apply` | 找到目标 → 算 → 写样式 |
| 渲染 | `renderAA` `renderPacks` `renderSeedGrid` … | 设置页各区块 |
| 交互 | `bindUI` `bindPacks` | 事件绑定（全部事件委托） |
| 视图 | `VIEWS` `renderView` | 主区内容切换 |
| 启动 | `boot` | 装配顺序 |

**依赖方向**：工具 ← 状态 ← 逻辑 ← 渲染 ← 交互 ← boot。上层可以调用下层，反向不允许。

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
| `apply()` 87 行 | 557 | 改一处易伤另一处 | 拆出 `writeVars()` / `solveTargets()` |
| `bindUI()` 152 行 | 800 | 新增控件容易漏绑 | 按区块拆成 `bindEditor` / `bindViewer` |
| UI 层零测试 | — | 回归靠肉眼 | 先给 `resolveLayers` / `slotAlpha` 补单测 |
| `file://` 持久化不可靠 | 220 | 双击打开刷新丢失 | 宿主接管，或固定用 `start.bat` |
| 单文件 195 KB | shell.html | Web 端首屏 | 按需拆分包 |
| 视图内容是演示态 | 1045 | 切标签只换卡片 | 接入真实数据源 |
| 无版本控制 | — | 无法回滚/协作 | `git init` + 首次提交 |

---

## 七、性能特征

- **每次 `apply()` 会重画采样画布并逐控件 `getImageData`**。11 个控件 ≈ 1–3 ms，拖滑杆时每帧一次，可接受。
- **`renderMini()` 的 `toDataURL` 有缓存**（`S.miniUrl`），换壁纸才失效——这是最容易踩的性能坑，别去掉缓存。
- **`backdrop-filter` 是最大开销**：`alpha ≥ 0.995` 或 `blur < 1` 时会自动关闭。
- 采样画布固定 200×125，与窗口尺寸无关；改大会线性增加求解耗时。

---

## 八、想扩展时的落点

| 需求 | 改这里 | 别碰 |
|---|---|---|
| 加一个材质槽 | `LAYERS.base.slots` + `SLOT_ROWS` + `collect()` | `solveGlass` |
| 加一个视图 | `VIEWS` 表 | `renderView` 本体 |
| 加一个包参数 | `PRESETS` / `LAYERS` + `apply` 的变量段 | 求解逻辑 |
| 换取色算法 | `extractSeed` 内部 | 返回类型（必须是 ARGB 数字） |
| 改阈值 | `TARGET_CR` 常量 | 各处的字面量 4.5 |
