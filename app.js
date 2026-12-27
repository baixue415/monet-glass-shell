/* ============================================================
   Monet Glass Shell · 原型
   壁纸 → seed → HCT 色板 → 分区采样 → 合成色 → 对比度求解
   ============================================================ */
(() => {
'use strict';
const M = window.MCU;
if (!M) { document.body.innerHTML = '<pre style="padding:40px;color:#f66">' + I18N.t('err.mcu') + '</pre>'; return; }

/* ---------------- 基础色彩工具（M4a：单源来自 vendor/core.js，本地不再实现） ---------------- */
const CORE = window.MGS_CORE;
if (!CORE) { document.body.innerHTML = '<pre style="padding:40px;color:#f66">' + I18N.t('err.core') + '</pre>'; return; }
const { clamp, lin, lum, contrast, argbToRgb, rgbToArgb, toHex, hexToRgb, mix, rgba,
  TARGET_CR, slotAlpha, TONES, LIGHT_TONES, coverRect, sampleFromData } = CORE;
// 任何来自外部（导入的包、用户输入、后端数据）的字符串进 innerHTML 前都要过这里
const esc = s => String(s).replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

/* ---------------- M4b：Kit 标准件接入（vendor/monet-kit.js + 49 角色 + 确认对话框） ---------------- */
// start(document) 在 boot() 里调用——这里脚本解析时 #dlg-confirm 还没被解析，过早绑定会漏掉对话框

const ROLE_KEYS = Object.keys(M.MaterialDynamicColors).filter(k => {
  const v = M.MaterialDynamicColors[k];
  return v && typeof v.getArgb === 'function' && !/PaletteKeyColor$/.test(k);
});
const kebabRole = k => k.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

// 与 monet-ui-kit theme.apply 同源：SchemeTonalSpot(seed, dark, 0) → MaterialDynamicColors → :root
// 供 vendor/monet-kit.js 的 toast / 对话框 / 提示跟随壳的种子与明暗换肤
function writeRoles(light) {
  if (!S.hct) return;
  const scheme = new M.SchemeTonalSpot(S.hct, !light, 0);
  const root = document.documentElement.style;
  for (const key of ROLE_KEYS) {
    root.setProperty('--md-sys-color-' + kebabRole(key), M.hexFromArgb(M.MaterialDynamicColors[key].getArgb(scheme)));
  }
  document.documentElement.style.colorScheme = light ? 'light' : 'dark';
}

// 原生 alert 的替代（M4b / Q36）：成功 / 失败反馈一律走 Kit toast
function toast(msg) {
  if (!window.MonetKitLib) return;
  window.MonetKitLib.toast(msg);
}

// 破坏性操作的通用确认对话框（Kit 标准件；文案动态填写，m-confirm 后执行）
let pendingConfirm = null;
function confirmAction(opts) {
  const dlg = document.getElementById('dlg-confirm');
  if (!dlg || !window.MonetKitLib) { opts.onConfirm(); return; }   // 兜底：无 Kit 时直接执行，不阻塞功能
  dlg.querySelector('[data-part="title"]').textContent = opts.title || I18N.t('dlg.confirm.title');
  dlg.querySelector('[data-part="description"]').textContent = opts.desc || '';
  const btn = dlg.querySelector('#dlgConfirmBtn');
  btn.textContent = opts.confirmText || I18N.t('dlg.confirm.ok');
  btn.dataset.variant = opts.danger === false ? 'filled' : 'danger';
  pendingConfirm = opts.onConfirm;
  window.MonetKitLib.openDialog('dlg-confirm');
}

/* ---------------- 状态 ---------------- */
const S = {
  wall: 'sunset',
  img: null,
  auto: true,
  debug: false,
  comparing: false,
  seedMode: 'ring',
  view: '概览',
  page: 'appearance',
  manualSeed: 0,
  rev: 0,          // M5b：存档版本号，跨标签据此判断谁更新
  savedAt: null,   // M5b：最近一次写入时间戳（横幅显示 HH:mm）
  density: 'normal',   // R12：界面密度档（compact/normal/spacious）
  motion: 'system',    // R12：动效偏好（system/reduce/full）
  candidates: [],
  lastQ: null,
  mode: 'dark',
  activeMode: 'dark',
  wallTone: 40,
  params: { alpha: .78, blur: 24, radius: 1, shadow: 1 },
  // 槽 = 相对全局的偏移量（不是乘数），在 0 和 1 两端自动收敛
  slots: { nav: .12, card: -.10, cmd: -.04, list: -.12, rail: -.28 },
  seed: 0, hct: null, pal: null,
  bg: null, sampleData: null, SW: 200, SH: 125,
  results: []
};

/* ---------------- 皮肤包三层 ----------------
   base 内置 → app 软件包 → user 我的覆盖（最上层只改声明过的槽） */
const LAYERS = {
  base: {
    name: '基础 · 深色', version: 'v1.2', builtin: true, enabled: true,
    mode: 'dark',
    seedMode: 'ring',
    params: { alpha: .78, blur: 24, radius: 1, shadow: 1 },
    slots: { nav: .12, card: -.10, cmd: -.04, list: -.12, rail: -.28 }
  },
  app: {
    // 软件包只调材质关系，不动全局参数——这样"均衡"预设仍然对得上
    name: '玻璃增强', version: 'v0.4', enabled: true,
    slots: { nav: .16, card: -.14, cmd: -.06, list: -.16, rail: -.30 }
  },
  user: { name: '我的覆盖', params: {}, slots: {}, mode: null }
};

// 覆盖顺序：数组从上到下，上面的优先级高。拖拽只改这个数组，不动对象结构。
let LAYER_ORDER = ['user', 'app', 'base'];

function layerById(id) { return LAYERS[id]; }

// 某个槽最终由哪一层提供
function slotOwner(key) {
  for (const id of LAYER_ORDER) {
    const L = LAYERS[id];
    if (!L || L.enabled === false) continue;
    if (L.slots && Object.prototype.hasOwnProperty.call(L.slots, key)) return L;
  }
  return null;
}

function resolveLayers() {
  const out = { params: {}, slots: {}, mode: null, seedMode: 'ring', manualSeed: 0 };
  for (let i = LAYER_ORDER.length - 1; i >= 0; i--) {
    const L = LAYERS[LAYER_ORDER[i]];
    if (!L || L.enabled === false) continue;
    if (L.params) Object.assign(out.params, L.params);
    if (L.slots) Object.assign(out.slots, L.slots);
    if (L.mode) out.mode = L.mode;
    if (L.seedMode) out.seedMode = L.seedMode;
    if (L.manualSeed) out.manualSeed = L.manualSeed;
  }
  return out;
}

function userCount() {
  return Object.keys(LAYERS.user.params).length
    + Object.keys(LAYERS.user.slots).length
    + (LAYERS.user.mode ? 1 : 0)
    + ((LAYERS.user.seedMode || LAYERS.user.manualSeed) ? 1 : 0);   // 取色策略与手选种子算一项
}

// 把三层包解析成运行时快照 S（派生值，不落盘）
function syncSnapshot() {
  const R = resolveLayers();
  S.params = Object.assign({}, R.params);
  S.slots = Object.assign({}, R.slots);
  S.mode = R.mode || 'dark';
  S.seedMode = R.seedMode || 'ring';
  S.manualSeed = R.manualSeed || 0;
  return R;
}

// 取色规则变了就必须重取色（如恢复默认/清掉手选种子/导入带种子的包）
function seedRuleChanged(prevMode, prevManual) {
  return S.seedMode !== prevMode || (S.manualSeed || 0) !== (prevManual || 0);
}

// 解析后的快照：S.params / S.slots / S.mode 都是派生值
function syncAll(skipControls) {
  const pm = S.seedMode, pn = S.manualSeed;
  syncSnapshot();
  if (seedRuleChanged(pm, pn)) buildPal(extractSeed());
  if (!skipControls) syncControls();
  apply();
}

function setUser(section, key, val) {
  if (section === 'mode') LAYERS.user.mode = val;
  else if (section === 'seedMode') LAYERS.user.seedMode = val;
  else LAYERS.user[section][key] = val;
  const pm = S.seedMode, pn = S.manualSeed;
  syncSnapshot();
  if (seedRuleChanged(pm, pn)) buildPal(extractSeed());
  updateLabels();
  apply();
  saveState();
}

function clearUser() {
  intentUndo('clear');   // M4e：清除覆盖也入撤销栈（Ctrl+Z 可恢复）
  LAYERS.user.params = {};
  LAYERS.user.slots = {};
  LAYERS.user.mode = null;
  LAYERS.user.seedMode = undefined;
  LAYERS.user.manualSeed = 0;
  syncAll();          // 先回到包默认值（含 seedMode/manualSeed），规则变了会按新规则重取色
  saveState();
}

const WALLS = {
  sunset: { stops: [[0, '#0d0d1a'], [.42, '#291c21'], [.74, '#8a4e32'], [1, '#e09a5e']],
            glow: 'rgba(255,186,120,.55)', gx: 0.62, gy: 0.78, gr: 0.55 },
  sea:    { stops: [[0, '#0b1a21'], [.5, '#2e6b72'], [1, '#a8cbd6']],
            glow: 'rgba(150,220,235,.42)', gx: 0.34, gy: 0.62, gr: 0.5 },
  violet: { stops: [[0, '#160f22'], [.5, '#4a2e5c'], [1, '#c88ba8']],
            glow: 'rgba(226,160,200,.45)', gx: 0.7, gy: 0.55, gr: 0.5 }
};
const PRESETS = {
  minimal:   { name: '极简', params: { alpha: 1, blur: 0, radius: 0, shadow: 0 }, label: '100% · 0px · 0×' },
  clear:     { name: '清透', params: { alpha: .92, blur: 14, radius: .8, shadow: 0 }, label: '92% · 14px · 0.8×' },
  balanced:  { name: '均衡', params: { alpha: .78, blur: 24, radius: 1, shadow: 1 }, label: '78% · 24px · 1×' },
  immersive: { name: '沉浸', params: { alpha: .62, blur: 48, radius: 1.4, shadow: 1 }, label: '62% · 48px · 1.4×' }
};
const SHADOWS = ['none', '0 8px 24px rgba(0,0,0,.20)', '0 16px 40px rgba(0,0,0,.32)'];
// 圆角基准：CSS :root 里只是首帧兜底，实际由这里驱动
const RADIUS_BASE = { sm: 8, md: 12, lg: 20 };
// TARGET_CR / slotAlpha / TONES / LIGHT_TONES / coverRect 已单源到 vendor/core.js（M4a），在顶部解构

/* ---------------- 壁纸 ---------------- */
function ensureBg() {
  let c = document.getElementById('wpcanvas');
  if (!c) { c = document.createElement('canvas'); c.id = 'wpcanvas'; document.body.prepend(c); }
  return c;
}
function drawWallpaper() {
  const c = ensureBg();
  const W = 1600, H = 1000;
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (S.img) {
    const ir = S.img.width / S.img.height, cr2 = W / H;
    let dw = W, dh = H, dx = 0, dy = 0;
    if (ir > cr2) { dw = H * ir; dx = (W - dw) / 2; } else { dh = W / ir; dy = (H - dh) / 2; }
    g.drawImage(S.img, dx, dy, dw, dh);
  } else {
    const d = WALLS[S.wall];
    const lg = g.createLinearGradient(0, 0, 0, H);
    d.stops.forEach(([p, col]) => lg.addColorStop(p, col));
    g.fillStyle = lg; g.fillRect(0, 0, W, H);
    const cx = d.gx * W, cy = d.gy * H, rr = d.gr * Math.max(W, H);
    const rg = g.createRadialGradient(cx, cy, 0, cx, cy, rr);
    rg.addColorStop(0, d.glow); rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.fillRect(0, 0, W, H);
  }
  S.bg = c;
}

// 只看画面中央 50%：那里才是界面主体真正压着的地方
function avgWallTone() {
  const t = document.createElement('canvas');
  t.width = 32; t.height = 20;
  const tg = t.getContext('2d');
  const w = S.bg.width, h = S.bg.height;
  tg.drawImage(S.bg, w * .25, h * .25, w * .5, h * .5, 0, 0, 32, 20);
  const d = tg.getImageData(0, 0, 32, 20).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  return M.Hct.fromInt(rgbToArgb({ r: r / n, g: g / n, b: b / n })).tone;
}

// 明暗只跟系统或用户，不跟壁纸 —— 壁纸只管色相与基调内的深浅
function resolveMode() {
  if (S.mode === 'light' || S.mode === 'dark') return S.mode;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
    ? 'light' : 'dark';
}

/* ---------------- 取色 ---------------- */
// 采样精度直接影响结果：64×40 会把小面积的粉色平均掉，
// 实测同一张图在 64/128/240 三档会分别选出紫灰、粉白、深蓝紫。
const SEED_SAMPLE_W = 160, SEED_SAMPLE_H = 90, SEED_COLORS = 128;

/* ---------------- 输入净化（M4d：URL 参数 / 存档 / 导入包共用一份白名单校验，Q26–Q28） ---------------- */
const USER_MODES = ['dark', 'light', 'system'];
const SLOT_KEYS = ['nav', 'card', 'cmd', 'list', 'rail'];

const sanitizeMode = v => (USER_MODES.includes(v) ? v : null);
const sanitizeSeedMode = v => (v === 'ring' || v === 'manual' ? v : null);
const sanitizeWall = v => (typeof v === 'string' && WALLS[v]) ? v : null;
const sanitizeManualSeed = v => {
  const n = parseSeed(v);
  return n > 0 ? n >>> 0 : 0;
};
// 槽偏移：只认五个已知槽，量程钳制到滑杆的 ±40%（Q26：rail:9 会让滑杆与实际 900% 失配）
const sanitizeSlots = s => {
  const out = {};
  SLOT_KEYS.forEach(k => {
    const v = Number(s ? s[k] : NaN);
    if (isFinite(v)) out[k] = clamp(v, -0.4, 0.4);
  });
  return out;
};

// 包定义白名单：未知字段丢弃、数值钳制、枚举校验、版本截断（导入与存档共用）
function sanitizePackDef(pk) {
  if (!pk || typeof pk !== 'object') return null;
  const id = (typeof pk.id === 'string' && /^[a-z0-9_-]{1,32}$/i.test(pk.id)) ? pk.id : null;
  if (!id) return null;
  const out = {
    id,
    name: (typeof pk.name === 'string' && pk.name) ? pk.name.slice(0, 40) : id,
    version: (typeof pk.version === 'string' && pk.version) ? pk.version.slice(0, 16) : 'v?',
    builtin: false,
    enabled: pk.enabled !== false,
  };
  const m = sanitizeMode(pk.mode); if (m) out.mode = m;
  const sm = sanitizeSeedMode(pk.seedMode); if (sm) out.seedMode = sm;
  const ms = sanitizeManualSeed(pk.manualSeed); if (ms) out.manualSeed = ms;
  const p = normalizeParams(pk.params); if (Object.keys(p).length) out.params = p;
  const sl = sanitizeSlots(pk.slots); if (Object.keys(sl).length) out.slots = sl;
  return out;
}

// 存档 / URL hash 状态白名单（v1 与 v2 同构，逐字段净化；整包非法时返回 null → 回默认）
function sanitizeState(d) {
  if (!d || typeof d !== 'object') return null;
  const out = { params: normalizeParams(d.params), slots: sanitizeSlots(d.slots) };
  out.mode = sanitizeMode(d.mode);
  out.seedMode = sanitizeSeedMode(d.seedMode);
  out.manualSeed = sanitizeManualSeed(d.manualSeed);
  if (Array.isArray(d.custom)) out.custom = d.custom.map(sanitizePackDef).filter(Boolean);
  if (Array.isArray(d.order)) out.order = d.order.filter(x => typeof x === 'string' && x).slice(0, 16);
  if (d.enabled && typeof d.enabled === 'object' && typeof d.enabled.app === 'boolean') out.enabled = { app: d.enabled.app };
  if (typeof d.auto === 'boolean') out.auto = d.auto;
  out.wall = sanitizeWall(d.wall);
  if (typeof d.view === 'string' && d.view && viewFor(d.view).id) out.view = d.view;
  // M5b：跨标签同步的版本号与时间戳（旧档没有 → rev 0；非法值丢弃）
  out.rev = Number.isFinite(+d.rev) ? Math.max(0, Math.floor(+d.rev)) : 0;
  if (Number.isFinite(+d.savedAt)) out.savedAt = +d.savedAt;
  // R12：语言偏好（枚举校验——字典里有的语言才放行）
  if (typeof d.lang === 'string' && I18N.languages().indexOf(d.lang) >= 0) out.lang = d.lang;
  // R12-PREFS：密度与动效偏好（枚举校验）
  if (['compact', 'normal', 'spacious'].indexOf(d.density) >= 0) out.density = d.density;
  if (['system', 'reduce', 'full'].indexOf(d.motion) >= 0) out.motion = d.motion;
  return out;
}

/* ---------------- 本地持久化（M4d：schema v2 + v1 迁移） ---------------- */
const SCHEMA_V = 2;
const LS_KEY = 'mgs.state.v2';        // 写入只走 v2
const LS_KEY_V1 = 'mgs.state.v1';     // v1 旧档：只在读取时迁移，不删除（可回滚）

// localStorage 在 file:// 或某些隐私设置下可能被拦；探测一次并缓存结果
let STORE_OK = null;
function storageOK() {
  if (STORE_OK !== null) return STORE_OK;
  try {
    const k = '__mgs_probe__';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    STORE_OK = true;
  } catch (e) { STORE_OK = false; }
  return STORE_OK;
}

// file:// 下 localStorage 虽然能写，但每次导航都被当成新文档、读不回来。
// 所以按协议判断：文件打开时直接用 URL hash 这条更可靠的路。
function shouldUseHash() {
  return location.protocol === 'file:' || !storageOK();
}

// 降级方案：把状态塞进 URL hash，刷新后仍能恢复（同一条链接）
function stateToHash(data) {
  try {
    const s = encodeURIComponent(JSON.stringify(data));
    history.replaceState(null, '', location.pathname + location.search + '#s=' + s);
    return true;
  } catch (e) { return false; }
}

function stateFromHash() {
  try {
    const m = location.hash.match(/[#&]s=([^&]+)/);
    if (!m) return null;
    return JSON.parse(decodeURIComponent(m[1]));
  } catch (e) { return null; }
}

function saveState() {
  try {
    const u = LAYERS.user;
    const data = {
      v: SCHEMA_V,
      params: u.params || {},
      slots: u.slots || {},
      mode: u.mode || null,
      seedMode: u.seedMode || null,
      manualSeed: u.manualSeed || 0,
      order: LAYER_ORDER.slice(),
      custom: LAYER_ORDER.filter(id => id.indexOf('imp') === 0).map(id => Object.assign({ id }, LAYERS[id])),
      enabled: { app: LAYERS.app.enabled !== false, base: true },
      auto: S.auto,
      wall: S.img ? null : S.wall,
      view: S.view || '概览',
      lang: I18N.lang(),
      density: S.density,
      motion: S.motion
    };
    // M5b：每次写入自增版本号——跨标签按 rev 判断谁更新；savedAt 供横幅显示 HH:mm
    S.rev = (S.rev || 0) + 1;
    data.rev = S.rev;
    data.savedAt = Date.now();
    S.savedAt = data.savedAt;
    if (shouldUseHash()) {
      stateToHash(data);   // 文件协议或存储不可用：写进 URL，刷新不丢
    } else {
      localStorage.setItem(LS_KEY, JSON.stringify(data));
      syncBroadcast(data.rev, data.savedAt);   // 通知其它窗口
    }
  } catch (e) {
    try { stateToHash({ v: SCHEMA_V, params: LAYERS.user.params || {}, slots: {}, mode: null, seedMode: null, manualSeed: 0, wall: S.wall, view: S.view }); } catch (e2) {}
  }
}

function loadState() {
  try {
    // 读取顺序：URL hash（分享/降级模式优先）→ v2 存档 → v1 旧档（迁移）
    let d = stateFromHash();
    if (!d) {
      const raw = storageOK() ? localStorage.getItem(LS_KEY) : null;
      if (raw) { try { d = JSON.parse(raw); } catch (e) { d = null; } }
    }
    if (!d && storageOK()) {
      const raw = localStorage.getItem(LS_KEY_V1);
      if (raw) { try { d = JSON.parse(raw); } catch (e) { d = null; } }
    }
    const st = sanitizeState(d);        // 白名单净化；整包非法 → null → 回默认（Q26/Q27）
    if (!st) return;
    applySanitizedState(st);
  } catch (e) { /* ignore */ }
}

// M4d 抽出：净化后的状态对象 → 运行时（loadState 与 M5b 的 adoptRemoteState 共用一套字段语义）
function applySanitizedState(st) {
  LAYERS.user.params = st.params;
  LAYERS.user.slots = st.slots;
  if (st.mode) LAYERS.user.mode = st.mode;
  if (st.seedMode) LAYERS.user.seedMode = st.seedMode;
  if (st.manualSeed) LAYERS.user.manualSeed = st.manualSeed;
  if (st.custom) st.custom.forEach(pk => { LAYERS[pk.id] = Object.assign({}, pk); });
  if (st.order) {
    const valid = st.order.filter(id => LAYERS[id]);
    LAYER_ORDER.forEach(id => { if (valid.indexOf(id) < 0) valid.push(id); });
    LAYER_ORDER = valid.filter((id, i) => valid.indexOf(id) === i);   // 去重（Q25 的重复行子问题）
  }
  if (st.enabled && st.enabled.app === false) LAYERS.app.enabled = false;
  if (typeof st.auto === 'boolean') S.auto = st.auto;
  if (st.wall) S.wall = st.wall;
  if (st.view) S.view = st.view;
  if (st.rev) S.rev = st.rev;          // M5b：以存档里的版本号为准
  if (st.savedAt) S.savedAt = st.savedAt;
  if (st.lang) S.lang = st.lang;   // R12：存档语言（boot 时由 I18N.init 统一应用）
  if (st.density) S.density = st.density;   // R12-PREFS
  if (st.motion) S.motion = st.motion;
}

/* ---------------- M5b：跨标签同步（R10 / Q41） ----------------
   通道：BroadcastChannel('mgs.sync') + storage 事件（双通道，互为冗余）+ focus/可见性时按 rev 对账兜底。
   策略：收到他人变更只出横幅提示（另一窗口已更新外观 · 采用最新 / 保持当前），不自动覆盖、
   不做字段级合并——外观是单值状态，合并没有意义（M5-PLAN D2）。
   file:// 下 localStorage 跨导航读不回来、BroadcastChannel 行为依浏览器而定：focus 对账保证
   「存储可写」的场景始终能发现落后；存储不可用时三条路都静默（横幅本来就是提示性质）。 */
let syncBC = null;
try { syncBC = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('mgs.sync') : null; } catch (e) { syncBC = null; }
const SYNC_LAST = { rev: -1, ignored: -1, post: null };
let syncBannerEl = null;

function fmtClock(ts) {
  const d = new Date(ts);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function syncBroadcast(rev, at) {
  SYNC_LAST.post = { rev, at };
  try { if (syncBC) syncBC.postMessage({ type: 'mgs-state', rev, at }); } catch (e) { /* 通道坏掉不影响本窗 */ }
}

function syncBannerEl_() {
  if (!syncBannerEl) syncBannerEl = document.getElementById('syncBanner');
  return syncBannerEl;
}

function showSyncBanner(rev, at) {
  const el = syncBannerEl_();
  if (!el) return;
  const title = el.querySelector('.m-alert__title');
  if (title) title.textContent = I18N.t('banner.titleAt', { time: fmtClock(at || Date.now()) });
  el.hidden = false;
  el.__pendingRev = rev;
}

function hideSyncBanner() {
  const el = syncBannerEl_();
  if (el) el.hidden = true;
}

function noteRemoteState(rev, at) {
  rev = Math.floor(+rev || 0);
  if (!(rev > S.rev) || rev <= SYNC_LAST.ignored || rev === SYNC_LAST.rev) return;   // 过期 / 已保持 / 已提示
  SYNC_LAST.rev = rev;
  showSyncBanner(rev, at);
}

function readStoredStateRaw() {
  if (!storageOK()) return null;
  try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { return null; }
}

// 采用最新：从 localStorage 读回并净化应用。不落盘（存储里已是同一份）、不再广播——
// 否则 A 窗会立刻收到「B 更新了」的横幅，两窗互弹（避免乒乓）。
function adoptRemoteState(rev) {
  const st = sanitizeState(readStoredStateRaw());
  if (!st) return false;
  applySanitizedState(st);
  S.rev = Math.max(st.rev || 0, Math.floor(+rev || 0));
  syncAll();                           // 重建运行时快照（S.params/slots）并重求解
  hideSyncBanner();
  toast({
    title: I18N.t('toast.adopted') + (S.savedAt ? I18N.t('time.wrap', { time: fmtClock(S.savedAt) }) : ''),
    description: I18N.t('toast.adopted.desc'),
    tone: 'success'
  });
  return true;
}

// 保持当前：忽略这个 rev（对方再改一次会重新提示）
function keepRemoteState() {
  const el = syncBannerEl_();
  if (el && el.__pendingRev) SYNC_LAST.ignored = el.__pendingRev;
  hideSyncBanner();
  toast({ title: I18N.t('toast.kept.title'), description: I18N.t('toast.kept.desc'), tone: 'info' });
}

// 监听与横幅按钮绑定（DOM 就绪后由 boot 调用）
function bindSync() {
  if (syncBC) {
    syncBC.onmessage = ev => {
      const d = ev.data || {};
      if (d.type === 'mgs-state') noteRemoteState(d.rev, d.at);
    };
  }
  window.addEventListener('storage', ev => {
    if (ev.key !== LS_KEY || !ev.newValue) return;
    try { const d = JSON.parse(ev.newValue); noteRemoteState(d.rev, d.savedAt); } catch (e) { /* 别人的数据坏了自己扛 */ }
  });
  // focus / 回到本标签时对账兜底：BC 与 storage 都没收到（或 file://）也能发现落后
  const check = () => { const d = readStoredStateRaw(); if (d) noteRemoteState(d.rev, d.savedAt); };
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  const el = syncBannerEl_();
  if (el) {
    el.addEventListener('click', ev => {
      if (ev.target.closest('[data-sync-apply]')) { ev.preventDefault(); adoptRemoteState(el.__pendingRev); }
      else if (ev.target.closest('[data-sync-keep]')) { ev.preventDefault(); keepRemoteState(); }
    });
    el.addEventListener('m-dismiss', () => keepRemoteState());   // 点 X 关闭 = 保持当前
  }
}

/* ---------------- R12：语言切换（设置面板 segment 与命令面板共用） ---------------- */
function setLangUI(lang) {
  const prev = I18N.lang();
  if (!I18N.setLang(lang)) return;
  if (lang !== prev) toast({ title: I18N.t('toast.langChanged', { lang: I18N.t('lang.name.' + lang) }), tone: 'info' });
}

function syncLangSeg() {
  document.querySelectorAll('#langSeg button').forEach(b =>
    b.classList.toggle('on', b.dataset.lang === I18N.lang()));
}

/* ---------------- M6：网络状态条 + 全局结果页（R14 精简 / R4 壳层缺口） ----------------
   离线 = 真实 offline/online 事件驱动（Electron/浏览器都触发）；横幅自动显隐。
   全局结果页（offline / 403 / 500）是模板教学标本：showResult(kind) + 重试/返回都关回主界面，
   供宿主在自己的网络层调用（__glass.result.show('403')）。 */
function applyNetState(forceOffline) {
  const el = document.getElementById('netBanner');
  if (!el) return;
  // forceOffline：offline/online 事件显式给的结论（合成测试也能驱动）；缺省读 navigator.onLine
  const offline = typeof forceOffline === 'boolean' ? forceOffline : !navigator.onLine;
  el.hidden = !offline;
}

function showResult(kind) {
  const page = document.getElementById('resultPage');
  if (!page) return;
  const k = ['offline', '403', '500'].indexOf(kind) >= 0 ? kind : '500';
  page.dataset.kind = k;
  page.querySelector('.m-error').dataset.errorKind = k;
  document.getElementById('resultTitle').textContent = I18N.t('result.' + k + '.title');
  document.getElementById('resultDesc').textContent = I18N.t('result.' + k + '.desc');
  page.hidden = false;
}

function closeResult() {
  const page = document.getElementById('resultPage');
  if (page) page.hidden = true;
}

function bindNet() {
  window.addEventListener('offline', () => {
    applyNetState(true);
    toast({ title: I18N.t('net.offline.title'), description: I18N.t('net.offline.desc'), tone: 'warning' });
  });
  window.addEventListener('online', () => {
    applyNetState(false);
    toast({ title: I18N.t('net.online.title'), description: I18N.t('net.online.desc'), tone: 'success' });
  });
  const rp = document.getElementById('resultPage');
  if (rp) {
    rp.addEventListener('click', e => {
      if (e.target.closest('#resultBack') || e.target.closest('[data-m-retry]')) closeResult();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !rp.hidden) closeResult();
    });
  }
}
/* ---------------- R12-PREFS：密度与动效偏好（设置面板 segment 共用） ---------------- */
function applyPrefs() {
  const root = document.documentElement;
  if (S.density === 'normal') delete root.dataset.density; else root.dataset.density = S.density;
  if (S.motion === 'system') delete root.dataset.motion; else root.dataset.motion = S.motion;
}

function setPrefsUI(kind, val) {
  const allowed = kind === 'density' ? ['compact', 'normal', 'spacious'] : ['system', 'reduce', 'full'];
  if (allowed.indexOf(val) < 0 || S[kind] === val) return;
  S[kind] = val;
  applyPrefs();
  saveState();
  toast({ title: I18N.t(kind === 'density' ? 'toast.density' : 'toast.motion', { mode: I18N.t('prefs.' + kind + '.' + val) }), tone: 'info' });
}

function syncPrefsSeg() {
  document.querySelectorAll('#densitySeg button').forEach(b =>
    b.classList.toggle('on', b.dataset.density === S.density));
  document.querySelectorAll('#motionSeg button').forEach(b =>
    b.classList.toggle('on', b.dataset.motion === S.motion));
}

/* 语言切换的动态 UI 重渲染（静态部分由 I18N.hydrateStatic 负责；boot 期间动态渲染稍后按当前语言进行） */
I18N.onChange = (lang, opts) => {
  if (!S.booted) return;
  syncAll();
  buildPresets();
  buildWalls();
  renderView(S.view, { fromPop: true });
  syncLangSeg();
  document.title = I18N.t('doc.title', { name: DATA.product });
  if (opts && opts.persist !== false) saveState();
};

function extractSeed() {
  const t = document.createElement('canvas');
  t.width = SEED_SAMPLE_W; t.height = SEED_SAMPLE_H;
  const tg = t.getContext('2d');
  tg.drawImage(S.bg, 0, 0, SEED_SAMPLE_W, SEED_SAMPLE_H);
  const d = tg.getImageData(0, 0, SEED_SAMPLE_W, SEED_SAMPLE_H).data;
  const px = [];
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    px.push(rgbToArgb({ r: d[i], g: d[i + 1], b: d[i + 2] }));
  }
  try {
    const q = M.QuantizerCelebi.quantize(px, SEED_COLORS);
    S.lastQ = q;
    S.candidates = pickCandidates(q);     // 无论哪种模式都要有候选可选
    const scored = M.Score.score(q);
    if (S.seedMode === 'manual' && S.manualSeed) return S.manualSeed;
    if (scored && scored.length) {
      if (S.seedMode === 'cluster') return scored[0];   // 主色簇：Material 原味
      const ring = ringSeed(q);                          // 整体色调：更贴近人眼印象
      if (M.Hct.fromInt(ring).chroma >= 8) return ring;
      return scored[0];
    }
  } catch (e) { console.warn('quantize failed', e); }
  return rgbToArgb({ r: 201, g: 123, b: 74 });
}

// 给用户挑的几套方案：整体色调 + Score 里彼此差异够大的几个簇
function pickCandidates(q) {
  const out = [];
  const ring = ringSeed(q);
  if (ring) out.push({ seed: ring, tag: I18N.t('seed.tag.ring'), role: 'ring' });
  const scored = M.Score.score(q);
  scored.forEach((n, i) => {
    if (out.length >= 4) return;
    const h = M.Hct.fromInt(n);
    // 第一个 Score 结果无条件收进（它就是「主色簇」档的答案）
    if (i > 0) {
      const distinct = out.every(o => {
        const oh = M.Hct.fromInt(o.seed);
        let dh = Math.abs(oh.hue - h.hue); dh = Math.min(dh, 360 - dh);
        return dh > 28 || Math.abs(oh.tone - h.tone) > 28;
      });
      if (!distinct) return;
    }
    out.push({ seed: n, tag: 'H' + h.hue.toFixed(0), role: i === 0 ? 'cluster' : null });
  });

  // 纯色/渐变壁纸的簇很少，可能只够 2 张。
  // 用主色相左右旋转生成「同色系变体」，总比空两格让用户点不了强。
  if (out.length < 4) {
    const base = out[0].seed;
    const bh = M.Hct.fromInt(base);
    [24, -24, 48].forEach(d => {
      if (out.length >= 4) return;
      const nh = ((bh.hue + d) % 360 + 360) % 360;
      out.push({
        seed: M.Hct.from(nh, bh.chroma, bh.tone).toInt(),
        tag: (d > 0 ? '+' : '') + d + '°',
        role: null
      });
    });
  }
  return out;
}

// Material 的 Score 偏爱「中等明度 + 中等彩度 + 有面积」的单个簇。
// 但动漫/插画类壁纸的粉色往往只存在于两处：近乎无彩的高光（C<8）、
// 偏紫的阴影（H300±）。Score 会挑中阴影——于是就变成一片紫。
//
// 这里改用「整图色调」：色相做环形加权平均，权重 = chroma² × 面积。
// 平方能压住大面积近灰背景，又不至于被几个像素的高饱和色带偏。
function ringSeed(q) {
  let sx = 0, sy = 0, wsum = 0, csum = 0, tsum = 0;
  for (const [argb, count] of q) {
    const h = M.Hct.fromInt(argb);
    const w = Math.pow(Math.max(h.chroma, 0.5), 2) * count;
    const rad = h.hue * Math.PI / 180;
    sx += Math.cos(rad) * w;
    sy += Math.sin(rad) * w;
    wsum += w; csum += h.chroma * w; tsum += h.tone * w;
  }
  if (!wsum) return 0;
  const hue = (Math.atan2(sy, sx) * 180 / Math.PI + 360) % 360;
  return M.Hct.from(hue, csum / wsum, tsum / wsum).toInt();
}

function buildPal(seed) {
  S.seed = seed;
  S.hct = M.Hct.fromInt(seed);
  const cp = M.CorePalette.of(seed);

  // Material 的 neutral 彩度很低（约 4）。CorePalette 给的 n1 会跟着 seed 变艳，
  // 导致正文在冷色主题下仍带暖橙味 —— 这里把中性板钳制为低彩度。
  const nHue = S.hct.hue;
  const nC = Math.min(S.hct.chroma, 4);
  let nTone;
  try {
    nTone = t => M.Hct.from(nHue, nC, t).toInt();
    if (typeof nTone(50) !== 'number') throw new Error('bad');
  } catch (e) {
    nTone = t => cp.n1.tone(t);
  }

  // 次要文字用 neutralVariant：比正文多一点主题色（Material 的 onSurfaceVariant）
  const nvC = Math.min(S.hct.chroma, 12);
  let nvTone;
  try {
    nvTone = t => M.Hct.from(nHue, nvC, t).toInt();
    if (typeof nvTone(50) !== 'number') throw new Error('bad');
  } catch (e) {
    nvTone = t => cp.n2.tone(t);
  }

  S.pal = { cp, a1: cp.a1, a2: cp.a2, a3: cp.a3, n1: { tone: nTone }, nv: { tone: nvTone }, n2: cp.n2, error: cp.error };
}

/* ---------------- 采样 ---------------- */
const samp = document.createElement('canvas');
const sctx = samp.getContext('2d', { willReadFrequently: true });

/* coverRect 单源到 vendor/core.js（顶部解构），rebuildSample 直接消费 */

function rebuildSample() {
  samp.width = S.SW; samp.height = S.SH;
  const k = S.SW / Math.max(1, window.innerWidth);
  sctx.clearRect(0, 0, S.SW, S.SH);
  sctx.filter = S.params.blur > 0 ? `blur(${(S.params.blur * k).toFixed(2)}px)` : 'none';
  const r = coverRect(S.bg.width, S.bg.height, S.SW, S.SH);
  sctx.drawImage(S.bg, r.sx, r.sy, r.sw, r.sh, 0, 0, S.SW, S.SH);
  sctx.filter = 'none';
  S.sampleData = sctx.getImageData(0, 0, S.SW, S.SH).data;
}

function sampleRect(rect) {
  /* M4a：采样数学单源到 vendor/core.js 的 sampleFromData（与原实现逐字等价） */
  return CORE.sampleFromData(S.sampleData, S.SW, S.SH, window.innerWidth, window.innerHeight, rect, S.params.blur);
}

/* ---------------- 求解（M4a：数学单源到 vendor/core.js，这里只提供壳的上下文） ---------------- */
// 中性板 tone → rgb（与 monet-ui-kit 的 neutral 注入一致）；toneOf 走真实 HCT（与原实现一致）
const nToneRgb = t => argbToRgb(S.pal.n1.tone(t));
const toneOf = rgb => M.Hct.fromInt(rgbToArgb(rgb)).tone;

function solveBare(B) {
  return CORE.solveBare(B, { neutral: nToneRgb, toneOf });
}

function solveGlass(B, baseAlpha, auto, toneOff) {
  return CORE.solveGlass(B, {
    baseAlpha, auto, toneOff,
    light: S.activeMode === 'light',
    neutral: nToneRgb,
    toneOf,
  });
}

/* ---------------- 目标收集 ---------------- */
function collect() {
  const out = [];
  const rail = document.querySelector('.rail');
  if (rail) out.push({ el: rail, name: I18N.t('solve.rail'), off: S.slots.rail, toff: -6 });
  const tb = document.querySelector('.tabbar');
  if (tb) out.push({ el: tb, name: I18N.t('solve.nav'), off: S.slots.nav, toff: -4 });
  document.querySelectorAll('.card').forEach((el, i) => {
    out.push({ el, name: I18N.t('solve.card', { name: el.dataset.name || i + 1 }), off: S.slots.card, toff: 0 });
  });
  document.querySelectorAll('[data-solve]').forEach(el => {
    const isList = el.classList.contains('recent');
    out.push({ el, name: I18N.t('solve.' + el.dataset.solve), off: isList ? S.slots.list : S.slots.cmd, toff: isList ? 3 : -2 });
  });
  return out;
}

/* ---------------- 应用 ---------------- */
function apply() {
  if (!S.pal) return;
  rebuildSample();

  S.activeMode = resolveMode();
  const light = S.activeMode === 'light';
  writeRoles(light);   // M4b：49 个 --md-sys-color-* 跟随种子与明暗（供 Kit 标准件消费）
  const n1 = S.pal.n1, a1 = S.pal.a1;

  const root = document.documentElement.style;
  root.setProperty('--blur', S.params.blur + 'px');
  root.setProperty('--r-sm', (RADIUS_BASE.sm * S.params.radius).toFixed(1) + 'px');
  root.setProperty('--r-md', (RADIUS_BASE.md * S.params.radius).toFixed(1) + 'px');
  root.setProperty('--r-lg', (RADIUS_BASE.lg * S.params.radius).toFixed(1) + 'px');
  root.setProperty('--shadow', SHADOWS[S.params.shadow] || 'none');

  if (light) {
    root.setProperty('--bg', toHex(argbToRgb(n1.tone(99))));
    root.setProperty('--fg', toHex(argbToRgb(n1.tone(12))));
    root.setProperty('--fg2', toHex(argbToRgb(S.pal.nv.tone(35))));
    root.setProperty('--fg3', toHex(argbToRgb(S.pal.nv.tone(46))));
    root.setProperty('--primary', toHex(argbToRgb(a1.tone(40))));
    root.setProperty('--on-primary', toHex(argbToRgb(a1.tone(100))));
    root.setProperty('--pc', toHex(argbToRgb(a1.tone(88))));
    root.setProperty('--on-pc', toHex(argbToRgb(a1.tone(15))));
    root.setProperty('--line', `rgba(0,0,0,${(0.06 + 0.05 * (1 - S.params.alpha)).toFixed(3)})`);
    root.setProperty('--scrim', 'rgba(255,255,255,.10)');
    root.setProperty('--ok', '#0F7A5A');
    root.setProperty('--warn', '#A96300');
    root.setProperty('--bad', '#B3261E');
  } else {
    root.setProperty('--bg', toHex(argbToRgb(n1.tone(8))));
    root.setProperty('--fg', toHex(argbToRgb(n1.tone(95))));
    root.setProperty('--fg2', toHex(argbToRgb(S.pal.nv.tone(82))));
    root.setProperty('--fg3', toHex(argbToRgb(S.pal.nv.tone(60))));
    root.setProperty('--primary', toHex(argbToRgb(a1.tone(80))));
    root.setProperty('--on-primary', toHex(argbToRgb(a1.tone(20))));
    root.setProperty('--pc', toHex(argbToRgb(a1.tone(30))));
    root.setProperty('--on-pc', toHex(argbToRgb(a1.tone(90))));
    root.setProperty('--line', `rgba(255,255,255,${(0.06 + 0.06 * (1 - S.params.alpha)).toFixed(3)})`);
    root.setProperty('--scrim', 'rgba(0,0,0,.12)');
    root.setProperty('--ok', '#5DCAA5');
    root.setProperty('--warn', '#EF9F27');
    root.setProperty('--bad', '#E86A5C');
  }

  document.body.classList.toggle('light', light);
  document.body.classList.toggle('debug', S.debug);
  document.body.classList.toggle('opaque', S.params.alpha >= 0.995);
  document.body.classList.toggle('bare', S.params.blur < 1 || S.params.alpha < .02);

  S.results = [];
  for (const t of collect()) {
    const rect = t.el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    const B = sampleRect(rect);
    const res = solveGlass(B, slotAlpha(S.params.alpha, t.off), S.auto, t.toff);
    if (res.mode === 'bare') {
      t.el.style.background = 'transparent';
      t.el.style.borderColor = 'transparent';
      t.el.classList.add('bare-el');
    } else {
      t.el.style.background = rgba(res.G, res.alpha);
      t.el.style.borderColor = '';   // 清掉裸文字分支写的 transparent，让 CSS 的 var(--line) 重新生效
      t.el.classList.remove('bare-el');
    }
    t.el.style.color = toHex(res.F);
    t.el.style.setProperty('--fg', toHex(res.F));
    S.results.push({ name: t.name, ...res, B });
  }
  // 问候区没有底板，属于裸文字，必须按背景明暗单独选色
  const greet = document.querySelector('.greet');
  if (greet) {
    const gr = greet.getBoundingClientRect();
    if (gr.width > 2) {
      const gb = sampleRect(gr);
      const gres = solveBare(gb);
      greet.style.color = toHex(gres.F);
      greet.style.setProperty('--fg', toHex(gres.F));
      S.results.push({ name: I18N.t('solve.greet'), ...gres, B: gb });
    }
  }

  renderAA();
  renderPalette();
  renderHint();
  renderMini();
  renderPacks();
  renderSeedGrid();
}

/* ---------------- 渲染：检查 / 色板 / 提示 ---------------- */
function renderAA() {
  const box = document.getElementById('aaList');
  if (!box) return;
  const bad = S.results.filter(r => !r.ok);
  const adj = S.results.filter(r => r.adjusted);
  const bare = S.results.filter(r => r.mode === 'bare');
  const min = S.results.reduce((m, r) => Math.min(m, r.ratio), 99);
  box.innerHTML = S.results.map(r => {
    const cls = !r.ok ? 'bad' : (r.adjusted ? 'warn' : 'ok');
    const txt = !r.ok ? I18N.t('aa.fails') : (r.adjusted ? I18N.t('aa.lifted') : (r.mode === 'bare' ? I18N.t('aa.bare') : I18N.t('aa.pass')));
    return `<div class="r"><span>${r.name}</span><b class="${cls}">${r.ratio.toFixed(2)}:1 · ${txt}</b></div>`;
  }).join('');
  const foot = document.getElementById('aaFoot');
  if (foot) {
    foot.className = 'aafoot' + (bad.length === 0 && adj.length === 0 ? ' good' : '');
    if (bad.length) {
      foot.textContent = S.auto
        ? I18N.t('aa.foot.badAuto', { n: bad.length })
        : I18N.t('aa.foot.badManual', { n: bad.length });
    } else if (bare.length) {
      foot.textContent = I18N.t('aa.foot.bare', { n: bare.length, v: min.toFixed(2) });
    } else {
      foot.textContent = I18N.t('aa.foot.ok', { v: min.toFixed(2), n: adj.length });
    }
  }
}

function renderPalette() {
  const row = document.getElementById('palRow');
  if (row) {
    const lt = S.activeMode === 'light';
    const list = [
      S.pal.a1.tone(lt ? 40 : 80), S.pal.a2.tone(lt ? 40 : 80), S.pal.a3.tone(lt ? 40 : 80),
      S.pal.n1.tone(lt ? 88 : 22), S.pal.n1.tone(lt ? 96 : 10)
    ];
    row.innerHTML = list.map(n => `<div style="background:${toHex(argbToRgb(n))}"></div>`).join('');
  }
  const sw = document.getElementById('seedSw');
  if (sw) sw.style.background = toHex(argbToRgb(S.seed));
  const hx = document.getElementById('seedHex');
  if (hx) hx.textContent = toHex(argbToRgb(S.seed)).toUpperCase();
  const hc = document.getElementById('seedHct');
  if (hc) hc.textContent = `${S.hct.hue.toFixed(0)}° / ${S.hct.chroma.toFixed(0)} / ${S.hct.tone.toFixed(0)}`;
}

function renderHint() {
  const el = document.getElementById('hintBar');
  if (!el) return;
  const adj = S.results.filter(r => r.adjusted);
  const fail = S.results.filter(r => !r.ok).length;
  const bare = S.results.filter(r => r.mode === 'bare').length;
  const userA = Math.round(S.params.alpha * 100);
  const maxA = S.results.length ? Math.round(Math.max(...S.results.map(r => r.alpha)) * 100) : userA;
  const aStr = adj.length && maxA > userA ? `${userA}% → ${maxA}%` : `${userA}%`;
  const minCR = S.results.length ? Math.min(...S.results.map(r => r.ratio)) : 0;
  const toneName = S.activeMode === 'light' ? I18N.t('mode.light') : I18N.t('mode.dark');
  el.textContent = I18N.t('hint.prefix', { tone: toneName, a: aStr, blur: S.params.blur, r: S.params.radius.toFixed(1) })
    + (bare ? I18N.t('hint.bare', { n: bare }) : '')
    + (S.auto
        ? I18N.t('hint.auto', { n: adj.length, v: minCR.toFixed(1) })
        : I18N.t('hint.autoOff', { v: minCR.toFixed(1), fail: fail ? I18N.t('hint.fails', { n: fail }) : '' }));
}

function renderMini() {
  const mini = document.getElementById('mini');
  if (!mini) return;
  if (!S.miniUrl) S.miniUrl = S.bg.toDataURL('image/jpeg', .6);
  mini.style.backgroundImage = `url(${S.miniUrl})`;
  if (!mini.dataset.built) {
    mini.dataset.built = '1';
    mini.innerHTML = '<div class="mnav"></div>' +
      '<div class="mcard" style="left:14px;top:24px;width:120px;height:48px"></div>' +
      '<div class="mcard" style="left:146px;top:24px;width:120px;height:48px"></div>' +
      '<div class="mcard" style="left:14px;top:80px;width:252px;height:74px;opacity:.8"></div>';
  }
  const navRes = S.results.find(r => r.name.indexOf('标签栏') === 0);
  const navEl = mini.querySelector('.mnav');
  // 裸文字模式下 G 为 null（没有底板色）：迷你预览按透明画，不能把 null 传给 rgba()
  if (navEl && navRes) navEl.style.background = navRes.G ? rgba(navRes.G, navRes.alpha) : 'transparent';
  const cards = mini.querySelectorAll('.mcard');
  const first = S.results.find(r => r.name.indexOf('模块') === 0);
  const hasPanel = !!(first && first.G);
  const bgc = hasPanel ? rgba(first.G, first.alpha)
    : getComputedStyle(document.documentElement).getPropertyValue('--card');
  cards.forEach(c => {
    c.style.background = hasPanel ? bgc : 'transparent';
    c.style.borderColor = hasPanel ? '' : 'transparent';
  });
}

/* ---------------- 滑杆 / 预设 ---------------- */
function paintRange(input) {
  const min = +input.min, max = +input.max, v = +input.value;
  input.style.setProperty('--p', ((v - min) / (max - min) * 100).toFixed(1) + '%');
}

// 分段控件的滑块：按当前选中项的位置平移
function syncSeg(id) {
  const seg = document.getElementById(id);
  if (!seg) return;
  const btns = [...seg.querySelectorAll('button')];
  const ind = seg.querySelector('.ind');
  const i = btns.findIndex(b => b.classList.contains('on'));
  seg.style.setProperty('--n', btns.length);
  if (ind) ind.style.transform = 'translateX(' + Math.max(0, i) * 100 + '%)';
}

function updateLabels() {
  const am = document.getElementById('autoMode');
  if (am) am.checked = S.auto;
  document.querySelectorAll('#modeSeg button').forEach(b =>
    b.classList.toggle('on', b.dataset.mode === S.mode));
  document.querySelectorAll('#seedSeg button').forEach(b =>
    b.classList.toggle('on', b.dataset.seed === S.seedMode));
  document.getElementById('vAlpha').textContent = Math.round(S.params.alpha * 100) + '%';
  document.getElementById('vBlur').textContent = S.params.blur + ' px';
  document.getElementById('vRadius').textContent = S.params.radius.toFixed(1) + '×';
  document.getElementById('vShadow').textContent = [I18N.t('shadow.0'), I18N.t('shadow.1'), I18N.t('shadow.2')][S.params.shadow];
  document.querySelectorAll('.preset').forEach(p => {
    const pr = PRESETS[p.dataset.preset];
    p.classList.toggle('on', Math.abs(pr.params.alpha - S.params.alpha) < .005
      && pr.params.blur === S.params.blur
      && Math.abs(pr.params.radius - S.params.radius) < .01);
  });
  syncSlotTable();
  renderPacks();
  syncSeg('modeSeg');
  syncSeg('seedSeg');
}

function syncControls() {
  applyPrefs();      // R12-PREFS：密度/动效档位保持落在 <html> 上（含 adopt / 语言切换路径）
  syncPrefsSeg();
  document.querySelectorAll('.sl').forEach(sl => {
    const k = sl.dataset.k;
    const input = sl.querySelector('input');
    if (!input) return;
    if (k === 'alpha') { input.value = Math.round(S.params.alpha * 100); }
    if (k === 'blur') { input.value = S.params.blur; }
    if (k === 'radius') { input.value = Math.round(S.params.radius * 100); }
    if (k === 'shadow') { input.value = S.params.shadow; }
    paintRange(input);
  });
  updateLabels();
}

function syncSlotTable() {
  document.querySelectorAll('#slotTable .rw').forEach(rw => {
    const k = rw.dataset.slot;
    if (!k) return;
    const inp = rw.querySelector('input');
    const val = rw.querySelector('.val');
    const base = slotAlpha(S.params.alpha, S.slots[k]);
    if (val) val.textContent = Math.round(base * 100) + '%';
    if (inp) {
      inp.value = Math.round(S.slots[k] * 100);
      paintRange(inp);
    }
  });
}

function bindUI() {
  document.querySelectorAll('.sl').forEach(sl => {
    const k = sl.dataset.k;
    const input = sl.querySelector('input');
    input.addEventListener('input', () => {
      const v = +input.value;
      paintRange(input);
      intentUndo('params:' + k);   // M4e：连续拖动合并为一个撤销单元
      if (k === 'alpha') setUser('params', 'alpha', v / 100);
      if (k === 'blur') setUser('params', 'blur', v);
      if (k === 'radius') setUser('params', 'radius', v / 100);
      if (k === 'shadow') setUser('params', 'shadow', v);
    });
  });

  document.getElementById('presetRow').addEventListener('click', e => {
    const b = e.target.closest('.preset');
    if (!b) return;
    intentUndo('preset');   // M4e
    Object.assign(LAYERS.user.params, PRESETS[b.dataset.preset].params);
    syncAll();
    saveState();
  });

  const am = document.getElementById('autoMode');
  if (am) am.addEventListener('change', () => { S.auto = am.checked; apply(); saveState(); });

  const sg = document.getElementById('seedGrid');
  if (sg) sg.addEventListener('click', e => {
    const b = e.target.closest('.seedcard');
    if (!b) return;
    intentUndo('seed');   // M4e：手选色卡入撤销栈
    LAYERS.user.seedMode = 'manual';
    LAYERS.user.manualSeed = +b.dataset.seed;
    syncAll();        // 取色规则变了 → syncAll 自动重取色 + 刷新控件
    saveState();
  });

  const ss = document.getElementById('seedSeg');
  if (ss) ss.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    intentUndo('seedRule');   // M4e：取色策略入撤销栈
    LAYERS.user.seedMode = b.dataset.seed;
    LAYERS.user.manualSeed = 0;
    syncAll();
    saveState();
  });

  document.querySelectorAll('.snav-item').forEach(b => {
    b.addEventListener('click', () => gotoPage(b.dataset.page));
  });

  // R12：设置面板「语言 · 中文 / English」
  const ls = document.getElementById('langSeg');
  if (ls) ls.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    setLangUI(b.dataset.lang);
  });

  // R12-PREFS：密度与动效 segment
  document.querySelectorAll('#densitySeg button').forEach(b =>
    b.addEventListener('click', () => setPrefsUI('density', b.dataset.density)));
  document.querySelectorAll('#motionSeg button').forEach(b =>
    b.addEventListener('click', () => setPrefsUI('motion', b.dataset.motion)));

  const ms = document.getElementById('modeSeg');
  if (ms) ms.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    intentUndo('mode');   // M4e：明暗档入撤销栈
    setUser('mode', null, b.dataset.mode);
  });

  document.getElementById('slotTable').addEventListener('input', e => {
    const rw = e.target.closest('.rw');
    if (!rw || !e.target.matches('input')) return;
    paintRange(e.target);
    intentUndo('slots:' + rw.dataset.slot);   // M4e：连续拖动合并为一个撤销单元
    setUser('slots', rw.dataset.slot, +e.target.value / 100);
  });

  document.getElementById('openSettings').addEventListener('click', openSettings);
  document.getElementById('closeSettings').addEventListener('click', closeSettings);
  document.getElementById('resetBtn').addEventListener('click', () => {
    /* M4b（Q36）：破坏性操作补确认对话框，不再直接执行 */
    confirmAction({
      title: I18N.t('confirm.reset.title'),
      desc: I18N.t('confirm.reset.desc', { layer: I18N.t('pack.user.name') }),
      confirmText: I18N.t('confirm.reset.ok'),
      onConfirm: () => {
        clearUser();
        toast({ title: I18N.t('toast.reset.title'), description: I18N.t('toast.reset.desc', { layer: I18N.t('pack.user.name') }), tone: 'success' });
      },
    });
  });
  document.getElementById('exportBtn').addEventListener('click', exportPack);

  document.addEventListener('keyup', e => {
    if (e.code === 'Space' && S.comparing) {
      S.comparing = false;
      document.body.classList.remove('comparing');
      syncAll();
    }
  });

  // M4b：确认对话框的「确认」事件（Kit data-m-dialog-confirm 关闭并冒泡 m-confirm）
  const dlgConfirm = document.getElementById('dlg-confirm');
  dlgConfirm?.addEventListener('m-confirm', () => {
    const fn = pendingConfirm;
    pendingConfirm = null;
    if (fn) fn();
  });
  // M5c：导入预检对话框「应用导入」（取消/关闭不动文件）
  document.getElementById('dlg-import')?.addEventListener('m-confirm', () => applyImportedPack());

  // M4e：Ctrl+Z 撤销 / Ctrl+Shift+Z（或 Ctrl+Y）重做；文本输入里交给原生撤销
  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = (e.key || '').toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    const ae = document.activeElement;
    const tag = ae && ae.tagName;
    const typing = ae && ((tag === 'INPUT' && ae.type !== 'range') || tag === 'TEXTAREA' || tag === 'SELECT' || ae.isContentEditable);
    if (typing) return;                        // 文本框里的 Ctrl+Z 不抢（原生撤销）
    e.preventDefault();
    if (k === 'y' || (k === 'z' && e.shiftKey)) redoUser();
    else undoUser();
  });

  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === ',') { e.preventDefault(); openSettings(); }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      const i = document.getElementById('cmdInput');
      if (i) i.focus();
    }
    // M5c：? 打开快捷键帮助（输入态不劫持——文本框里的 ? 是字符）
    if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const ae = document.activeElement;
      const tag = ae && ae.tagName;
      const typing = ae && ((tag === 'INPUT' && ae.type !== 'range') || tag === 'TEXTAREA' || tag === 'SELECT' || ae.isContentEditable);
      if (!typing) { e.preventDefault(); window.MonetKitLib?.openDialog('dlg-help'); }
    }
    if (e.key === 'Escape' && !document.getElementById('settings').hidden) closeSettings();
    // 按住空格：临时套用极简档，松开还原（不动任何包）
    if (e.code === 'Space' && !e.repeat && !S.comparing
        && document.getElementById('settings').hidden) {
      const ae = document.activeElement;
      const tag = ae && ae.tagName;
      // 输入控件里的空格是输入字符，不能抢（否则命令框打不出空格）
      const typing = ae && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ae.isContentEditable);
      if (!typing) {
        if (ae && tag === 'BUTTON') ae.blur();
        e.preventDefault();
        S.comparing = true;
        document.body.classList.add('comparing');
        Object.assign(S.params, PRESETS.minimal.params);
        apply();
        return;
      }
    }
    if (e.shiftKey && (e.ctrlKey || e.metaKey) && (e.key === 'D' || e.key === 'd')) {
      e.preventDefault();
      S.debug = !S.debug;
      document.body.classList.toggle('debug', S.debug);
    }
  });

  // 导航 / 卡片 / 最近打开都由数据渲染，用事件委托统一接管（重渲染后不用重绑）
  const railTop = document.querySelector('.rail-top');
  if (railTop) railTop.addEventListener('click', e => {
    const b = e.target.closest('.rail-item');
    if (!b) return;
    renderView(b.dataset.view);
    saveState();
  });
  const tabNav = document.getElementById('tabNav');
  if (tabNav) tabNav.addEventListener('click', e => {
    const b = e.target.closest('.tab');
    if (!b) return;
    renderView(b.dataset.view);
    saveState();
  });
  document.getElementById('modGrid').addEventListener('click', e => {
    const c = e.target.closest('.card');
    if (c) { renderView(c.dataset.name, { keepNav: true }); saveState(); }
  });
  const recentBox = document.querySelector('.recent');
  if (recentBox) recentBox.addEventListener('click', e => {
    const r = e.target.closest('.row');
    if (!r) return;
    renderView(r.dataset.view || r.dataset.title, { title: r.dataset.title });
    saveState();
  });
  const focusCmd = () => { const i = document.getElementById('cmdInput'); if (i) i.focus(); };
  const toolSearch = document.getElementById('toolSearch') || document.querySelector('.tool');
  if (toolSearch) toolSearch.addEventListener('click', focusCmd);
  const ci = document.getElementById('cmdInput');
  if (ci) {
    const cmdPal = bindCmdPalette(ci);   // M4f：命令面板（可执行命令 + ↑↓/Enter/Esc）
    ci.addEventListener('input', () => {
      const q = ci.value.trim().toLowerCase();
      document.querySelectorAll('#modGrid .card').forEach(c => {
        c.style.display = !q || c.dataset.name.toLowerCase().includes(q) ? '' : 'none';
      });
    });
    ci.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        ci.value = '';
        document.querySelectorAll('#modGrid .card').forEach(c => { c.style.display = ''; });
        cmdPal.close();
        ci.blur();
      }
    });
  }

  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(apply, 120); });

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => { if (S.mode === 'system') apply(); };
    mq.addEventListener ? mq.addEventListener('change', onChange) : mq.addListener(onChange);
  }
}

function gotoPage(pageId) {
  S.page = pageId;
  const isApp = pageId === 'appearance';
  document.querySelectorAll('.snav-item').forEach(b =>
    b.classList.toggle('on', b.dataset.page === pageId));
  document.querySelectorAll('.col-left > section').forEach(sec => { sec.hidden = !isApp; });
  const stub = document.getElementById('pageStub');
  const right = document.querySelector('.col-right');
  if (stub) stub.hidden = isApp;
  if (right) right.hidden = !isApp;
  const h2 = document.querySelector('.shead h2');
  const p = document.querySelector('.shead p');
  const act = document.querySelector('.shead-act');
  if (h2) h2.textContent = I18N.t('page.' + pageId);
  if (p) p.textContent = isApp ? I18N.t('page.appearance.desc') : I18N.t('page.stub.desc');
  if (act) act.style.display = isApp ? '' : 'none';
  if (!isApp && stub) {
    document.getElementById('stubTitle').textContent = I18N.t('page.' + pageId);
    document.getElementById('stubDesc').textContent = I18N.t('page.' + pageId + '.desc');
  }
  const si = document.getElementById('storeInfo');
  if (si) {
    const usingHash = shouldUseHash();
    si.textContent = I18N.t('store.info', {
      mode: usingHash ? I18N.t('store.mode.hash', { proto: location.protocol }) : I18N.t('store.mode.ls')
    });
  }
  const body = document.querySelector('.sbody');
  if (body) body.scrollTop = 0;
}

function openSettings() {
  document.getElementById('settings').hidden = false;
  requestAnimationFrame(() => { apply(); });
}
function closeSettings() {
  document.getElementById('settings').hidden = true;
  requestAnimationFrame(() => { apply(); });
}

function exportPack(mode) {
  // 导出的是「差异层」，不是解析后的全量值——这样它才能叠在别人的包上面
  const pack = {
    version: '.2',
    name: I18N.t('pack.user.name'),
    extends: LAYERS.app.enabled ? 'glass.v0.4' : 'base.v1.2',
    slotBasis: 'offset',              // 偏移量，不是绝对不透明度；两端自动收敛
    mode: LAYERS.user.mode || null,
    params: Object.keys(LAYERS.user.params).length ? LAYERS.user.params : null,
    slots: Object.keys(LAYERS.user.slots).length ? LAYERS.user.slots : null,
    seedMode: S.seedMode,               // ring / cluster / manual
    manualSeed: S.seedMode === 'manual' ? '#' + S.manualSeed.toString(16).slice(-6) : null,
    seed: { rule: 'from-wallpaper' },   // 存规则，不存取色结果
    variant: 'tonal-spot',
    _note: '未出现的字段表示「不覆盖，继承下一层」'
  };
  const txt = JSON.stringify(pack, null, 2);
  // M5c（R11）：默认直接下载 .pack 文件（可靠产物，可再导入/分享）；剪贴板保留为 copy 模式与下载失败兜底
  if (mode === 'copy') {
    navigator.clipboard?.writeText(txt).then(
      () => toast({ title: I18N.t('toast.copyPack.title'), description: I18N.t('toast.copyPack.desc'), tone: 'success' }),
      () => toast({ title: I18N.t('toast.clipUnavailable'), description: I18N.t('toast.clipDenied.desc'), tone: 'warning' })
    );
    return;
  }
  try {
    const blob = new Blob([txt], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'my-overrides.pack';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e2) { /* 释放失败不影响 */ } }, 2000);
    toast({ title: I18N.t('toast.downloaded.title'), description: I18N.t('toast.downloaded.desc'), tone: 'success' });
  } catch (e) {
    navigator.clipboard?.writeText(txt).then(
      () => toast({ title: I18N.t('toast.downloadFail.title'), description: I18N.t('toast.downloadFail.desc'), tone: 'warning' }),
      () => toast({ title: I18N.t('toast.exportFail.title'), description: I18N.t('toast.exportFail.desc', { msg: e && e.message || e }), tone: 'error' })
    );
  }
}

/* ---------------- 主界面模块 ---------------- */
const ICONS = {
  grid: '<rect x="2.4" y="2.4" width="4.6" height="4.6" rx="1.2" stroke="currentColor" stroke-width="1.25"/><rect x="9" y="2.4" width="4.6" height="4.6" rx="1.2" stroke="currentColor" stroke-width="1.25"/><rect x="2.4" y="9" width="4.6" height="4.6" rx="1.2" stroke="currentColor" stroke-width="1.25"/><rect x="9" y="9" width="4.6" height="4.6" rx="1.2" stroke="currentColor" stroke-width="1.25"/>',
  bars: '<path d="M3.5 13V8.6M8 13V3.6M12.5 13V6.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  image: '<rect x="2.4" y="3.4" width="11.2" height="9.2" rx="1.6" stroke="currentColor" stroke-width="1.25"/><circle cx="6" cy="6.8" r=".9" fill="currentColor"/><path d="M3.6 11.6l3.2-3 2.2 2 1.8-1.6 2 1.8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>',
  list: '<path d="M3.4 4.6h9.2M3.4 8h9.2M3.4 11.4h5.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  user: '<circle cx="8" cy="5.8" r="2.2" stroke="currentColor" stroke-width="1.25"/><path d="M3.8 12.8c0-2.3 1.9-3.6 4.2-3.6s4.2 1.3 4.2 3.6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>',
  chart: '<path d="M2.8 12.4l3.6-3.8 2.4 2 3.8-4.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M9.8 6.2h2.8v2.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  bolt: '<path d="M8.9 2.4L4.4 8.9h3.1l-1 4.7 4.5-6.6H7.8l1.1-4.6z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>',
  doc: '<path d="M3.6 2.6h5.2l3.6 3.6v7.2H3.6V2.6z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M8.6 2.8v3.6h3.6" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>',
  // 原来是「圆 + 八条辐条」，读起来像太阳；改成滑杆，语义就是偏好设置
  sliders: '<path d="M2.6 5.2h1.8M7.6 5.2h5.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="6" cy="5.2" r="1.7" stroke="currentColor" stroke-width="1.3"/><path d="M2.6 10.8h5.4M11.6 10.8h1.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="10" cy="10.8" r="1.7" stroke="currentColor" stroke-width="1.3"/>'
};
/* ---------------- 演示数据层（可替换） ----------------
   所有业务假内容集中在 demo-data.js 的 window.MGS_DATA；
   换真实数据：改那个文件，或运行时 __glass.setData({...})。
   本文件只负责渲染与结构，不写死任何演示文案。 */
let DATA = normalizeData(window.MGS_DATA || {});

function normalizeData(d) {
  /* M4d（Q28）：逐项校验、纯构建（不改传入对象）——非法 nav/视图/最近打开逐条过滤，
     任何非法输入都不会抛错，setData 也因此可以原子替换整份数据。 */
  d = (d && typeof d === 'object') ? d : {};
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const navItem = it => {
    if (!it || typeof it !== 'object' || typeof it.id !== 'string' || !it.id.trim()) return null;
    const id = it.id.trim();
    return { id, label: str(it.label || it.title || id, 24), title: str(it.title || it.label || id, 40), icon: (typeof it.icon === 'string' && it.icon) ? it.icon : 'grid' };
  };
  const views = {};
  if (d.views && typeof d.views === 'object') {
    Object.keys(d.views).forEach(id => {
      const v = d.views[id];
      if (!v || typeof v !== 'object') return;
      views[id] = {
        greet: str(v.greet, 40),
        meta: str(v.meta, 60),
        mods: Array.isArray(v.mods) ? v.mods.filter(m => Array.isArray(m) && m.length >= 1 && typeof m[0] === 'string').slice(0, 24) : [],
      };
    });
  }
  const railSrc = (d.nav && Array.isArray(d.nav.rail)) ? d.nav.rail : [];
  const tabSrc = (d.nav && Array.isArray(d.nav.tabs)) ? d.nav.tabs : [];
  const nav = {
    rail: railSrc.map(navItem).filter(Boolean).filter(it => views[it.id]),
    tabs: tabSrc.map(navItem).filter(Boolean).filter(it => views[it.id]),
  };
  const recent = (Array.isArray(d.recent) ? d.recent : [])
    .filter(r => r && typeof r === 'object' && typeof r.title === 'string' && r.title && (!r.view || views[r.view]))
    .slice(0, 12)
    .map(r => ({ title: str(r.title, 60), time: str(r.time, 40), view: r.view || null }));
  return {
    product: str(d.product, 40) || 'Monet Glass',
    user: (d.user && typeof d.user === 'object') ? d.user : {},
    cmdPlaceholder: str(d.cmdPlaceholder, 24) || '搜索',
    nav, views, recent,
  };
}

// 视图用一套 canonical id：抽屉、标签、最近打开都指向同一个 id，高亮只认 id
function viewIdFor(name) {
  if (DATA.views && Object.prototype.hasOwnProperty.call(DATA.views, name)) return name;
  const all = [...DATA.nav.tabs, ...DATA.nav.rail];
  for (const it of all) {
    if (it && (it.id === name || it.label === name || it.title === name)) return it.id || null;
  }
  return null;
}

function firstViewId() {
  const tab0 = DATA.nav.tabs.find(it => it && it.id);
  if (tab0) return tab0.id;
  const rail0 = DATA.nav.rail.find(it => it && it.id);
  if (rail0) return rail0.id;
  const keys = Object.keys(DATA.views);
  return keys[0] || '';
}

function viewFor(name) {
  const id = viewIdFor(name);
  if (id) return Object.assign({ id }, DATA.views[id]);
  // 兜底详情页：模块卡点进来的名字不在视图表里
  return {
    id: null, greet: name, meta: '模块',
    mods: [['概览', 'grid'], ['明细', 'list'], ['设置', 'sliders']]
  };
}

// 顶栏/侧栏/头像/最近打开全部由数据渲染（交互统一走事件委托，重渲染不用重绑）
function renderNav() {
  const D = DATA;
  const railBox = document.querySelector('.rail-top');
  if (railBox) {
    railBox.querySelectorAll('.rail-item').forEach(b => b.remove());
    D.nav.rail.forEach(it => {
      if (!it || !it.id) return;
      const b = document.createElement('button');
      b.className = 'rail-item';
      b.dataset.view = it.id;
      b.title = it.title || it.label || it.id;
      b.innerHTML = '<svg viewBox="0 0 16 16" fill="none">' + (ICONS[it.icon] || ICONS.grid) + '</svg>';
      railBox.appendChild(b);
    });
  }
  const tabNav = document.getElementById('tabNav');
  if (tabNav) {
    tabNav.innerHTML = D.nav.tabs.filter(it => it && it.id).map(it =>
      `<button class="tab" data-view="${esc(it.id)}">${esc(it.label || it.id)}</button>`).join('');
  }
  document.querySelectorAll('.avatar').forEach(a => { a.textContent = D.user.avatar || D.user.name || ''; });
  const ci = document.getElementById('cmdInput');
  if (ci) ci.placeholder = D.cmdPlaceholder;
  const brand = document.querySelector('.brand');
  if (brand) brand.title = D.product;
  document.title = I18N.t('doc.title', { name: D.product });
  renderRecent();
}

function renderRecent() {
  const box = document.querySelector('.recent');
  if (!box) return;
  const rows = DATA.recent.filter(r => r && r.title).map(r =>
    `<div class="row" data-view="${esc(r.view || '')}" data-title="${esc(r.title)}">` +
      `<span class="rt">${esc(r.title)}</span><span class="rm">${esc(r.time || '')}</span></div>`).join('');
  box.innerHTML = '<div class="label">' + I18N.t('recent.label') + '</div>' + rows;
  box.style.display = rows ? '' : 'none';
}

function renderModules(list) {
  const g = document.getElementById('modGrid');
  g.innerHTML = (list || []).map(([name, icon]) =>
    `<button class="card glass" data-name="${esc(name)}">
       <span class="ic"><svg viewBox="0 0 16 16" fill="none">${ICONS[icon] || ICONS.grid}</svg></span>
       <span class="nm">${esc(name)}</span>
     </button>`).join('');
}

// 切视图：标题、卡片、导航高亮一起走，切完重算玻璃
// opts.keepNav：兜底详情页保持当前导航高亮；opts.title：显示指定标题（如最近打开的文件名）
// 不在这里 saveState —— 启动也会调它；落盘由用户的操作入口负责，否则会覆盖刚读回的存档
function renderView(name, opts) {
  const v = viewFor(name);
  const navId = v.id || (opts && opts.keepNav ? S.view : null);
  if (v.id) S.view = v.id;
  if (v.id && !(opts && opts.fromPop)) pushView(v.id);   // M4c：canonical 视图切换进历史（兜底详情页不路由）
  const h1 = document.querySelector('.greet h1');
  const dt = document.querySelector('.date');
  if (h1) h1.textContent = (opts && opts.title) || v.greet;
  if (dt) dt.textContent = v.meta;
  renderModules(v.mods);
  document.querySelectorAll('.rail-item').forEach(b =>
    b.classList.toggle('on', !!navId && b.dataset.view === navId));
  document.querySelectorAll('.tab').forEach(b =>
    b.classList.toggle('on', !!navId && b.dataset.view === navId));
  apply();
}

function buildModules() {
  renderView(viewIdFor(S.view) || firstViewId() || S.view || '概览');
}

// 运行时整体替换数据层：重渲染导航/视图/最近打开后重算玻璃
// M4d（Q28）：normalizeData 纯构建、逐项校验——构建失败时保留原数据（原子替换，不半更新）
function setData(d) {
  let next;
  try { next = normalizeData(d); } catch (e) {
    console.warn('setData：数据不合法，已保留原数据。', e);
    return false;
  }
  DATA = next;
  renderNav();
  renderView(viewIdFor(S.view) || firstViewId() || '概览');
  apply();
  saveState();
  return true;
}

/* ---------------- URL 路由（M4c / R9 / Q40）：?view= 白名单 + pushState / popstate ----------------
   只管视图；外观参数仍走 #s= 与存档（两套互不迁移）。file:// 下不 pushState（视图随 #s= 存档恢复）。 */
function pushView(id) {
  if (!S.booted || location.protocol === 'file:') return;
  const cid = viewIdFor(id);
  if (!cid) return;                            // 白名单外不进历史（模块详情等兜底页不路由）
  try {
    const url = new URL(location.href);
    if (url.searchParams.get('view') === cid) return;   // 与当前地址相同不重复入栈
    url.searchParams.set('view', cid);
    history.pushState({ view: cid }, '', url);
  } catch (e) { /* 个别环境禁 pushState：静默，视图仍由存档恢复 */ }
}

function readViewFromURL() {
  try {
    const v = new URLSearchParams(location.search).get('view');
    return v ? viewIdFor(v) : null;            // 白名单外返回 null → 回存档/默认视图
  } catch (e) { return null; }
}

function bindViewRouting() {
  window.addEventListener('popstate', e => {
    const id = (e.state && e.state.view) || readViewFromURL() || '';
    if (viewIdFor(id)) renderView(id, { fromPop: true });
    else renderView(S.view, { fromPop: true });  // 回到无 ?view= 的入口：保持当前视图，不落盘不推历史
  });
  document.getElementById('copyViewBtn')?.addEventListener('click', () => {
    const cid = viewIdFor(S.view);
    if (!cid) { toast({ title: I18N.t('toast.viewNotShareable'), tone: 'warning' }); return; }
    const url = new URL(location.href);
    url.searchParams.set('view', cid);
    if (shouldUseHash()) url.search = url.search;   // file://：状态在 #s= 里，一并保留
    const link = url.toString();
    const done = () => toast({ title: I18N.t('toast.copiedView.title'), description: I18N.t('toast.copiedView.desc', { view: viewFor(cid).greet || cid }), tone: 'success' });
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link).then(done, () => toast({ title: I18N.t('toast.clipUnavailable'), description: I18N.t('toast.clipViewFail.desc', { link }), tone: 'warning' }));
    else toast({ title: I18N.t('toast.clipUnavailable'), description: I18N.t('toast.clipViewShow.desc', { link }), tone: 'warning' });
  });
}

/* ---------------- 外观撤销栈（M4e / R15 / Q36） ----------------
   撤销单元 = 一次外观意图：预设 / 参数滑杆（连续拖动 400ms 合并为一次）/ 槽偏移 / 色卡 /
   取色策略 / 明暗 / 清除覆盖。快照双栈模型：intentUndo(key) 在变更前压入「前」快照，
   undo / redo 互换双栈；数据与视图导航不进栈。 */
const UNDO_LIMIT = 50;
const undoStack = [];
const redoStack = [];
let mergeKey = null, mergeTimer = null;

function userSnapshot() {
  const u = LAYERS.user;
  return JSON.parse(JSON.stringify({
    params: u.params || {}, slots: u.slots || {},
    mode: u.mode || null, seedMode: u.seedMode || null, manualSeed: u.manualSeed || 0,
    // M5c：撤销单元扩展到包层清单——「撤销导入」要能整包移除（旧快照没有这两个字段 → 还原时保持现状）
    order: LAYER_ORDER.slice(),
    customs: LAYER_ORDER.filter(id => id.indexOf('imp') === 0).map(id => LAYERS[id]),
  }));
}

function applyUserSnapshot(s) {
  clearTimeout(mergeTimer); mergeKey = null; mergeTimer = null;
  LAYERS.user.params = Object.assign({}, s.params);
  LAYERS.user.slots = Object.assign({}, s.slots);
  LAYERS.user.mode = s.mode;
  LAYERS.user.seedMode = s.seedMode;
  LAYERS.user.manualSeed = s.manualSeed;
  // M5c：恢复导入层清单（导入可撤销；旧快照没有 order/customs → 不动层）
  if (Array.isArray(s.order) && Array.isArray(s.customs)) {
    const keep = {};
    s.customs.forEach(pk => { if (pk && pk.id) keep[pk.id] = pk; });
    Object.keys(LAYERS).forEach(id => { if (id.indexOf('imp') === 0 && !keep[id]) delete LAYERS[id]; });
    Object.keys(keep).forEach(id => { LAYERS[id] = Object.assign({ builtin: false, enabled: true }, keep[id]); });
    const valid = s.order.filter(id => LAYERS[id]);
    LAYER_ORDER.forEach(id => { if (LAYERS[id] && valid.indexOf(id) < 0) valid.push(id); });   // 只补还存在的层（已撤销的导入不能回魂）
    LAYER_ORDER = valid.filter((id, i) => valid.indexOf(id) === i);   // 去重
  }
  const pm = S.seedMode, pn = S.manualSeed;
  syncSnapshot();
  if (seedRuleChanged(pm, pn)) buildPal(extractSeed());   // 取色规则随快照变化时重取色
  updateLabels();
  apply();
  saveState();
}

// key 相同且间隔 <400ms 的意图（连续拖滑杆）合并为一个撤销单元
function intentUndo(key) {
  if (mergeKey !== key) {
    undoStack.push(userSnapshot());
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
    redoStack.length = 0;
  }
  mergeKey = key;
  clearTimeout(mergeTimer);
  mergeTimer = setTimeout(() => { mergeKey = null; mergeTimer = null; }, 400);
}

function undoUser() {
  if (!undoStack.length) { toast({ title: I18N.t('toast.noUndo'), tone: 'info' }); return; }
  clearTimeout(mergeTimer); mergeKey = null; mergeTimer = null;
  redoStack.push(userSnapshot());
  applyUserSnapshot(undoStack.pop());
  toast({ title: I18N.t('toast.undone'), description: I18N.t('toast.undone.desc'), tone: 'info', action: { label: I18N.t('action.redo'), onClick: () => redoUser() } });
}

/* ---------------- 命令面板（M4f / R13）：命令框升级为可执行命令 ----------------
   命令清单按 MGS_DATA 动态生成（切视图 / 预设 / 撤销重做 / 明暗 / 设置 / 导出）。
   执行方式是「点一下既有的标准入口」（rail 项 / 预设按钮 / modeSeg 等）——
   撤销栈、落盘、换肤与可访问性行为全部单源，不在面板里复制第二份逻辑。 */
function commandList() {
  const cmds = [];
  DATA.nav.rail.concat(DATA.nav.tabs).forEach(it => {
    if (!it || !it.id || !DATA.views[it.id]) return;
    const dupe = cmds.some(c => c.id === 'view:' + it.id);
    if (dupe) return;
    cmds.push({
      id: 'view:' + it.id, icon: it.icon || 'grid',
      label: I18N.t('cmd.goto', { name: it.label || it.id }),
      run: () => {
        document.querySelector('.rail-item[data-view="' + it.id + '"]')?.click();
        toast({ title: I18N.t('toast.goto', { name: it.label || it.id }), tone: 'info' });
      },
    });
  });
  Object.keys(PRESETS).forEach(k => {
    cmds.push({
      id: 'preset:' + k, icon: 'sliders',
      label: I18N.t('cmd.preset', { name: I18N.t('preset.' + k), label: PRESETS[k].label }),
      run: () => {
        document.querySelector('.preset[data-preset="' + k + '"]')?.click();
        toast({ title: I18N.t('toast.preset', { name: I18N.t('preset.' + k) }), description: I18N.t('toast.preset.desc'), tone: 'success' });
      },
    });
  });
  cmds.push({ id: 'undo', icon: 'refresh', label: I18N.t('cmd.undo'), run: () => undoUser() });
  cmds.push({ id: 'redo', icon: 'refresh', label: I18N.t('cmd.redo'), run: () => redoUser() });
  ['dark', 'light'].forEach(m => {
    cmds.push({
      id: 'mode:' + m, icon: m === 'dark' ? 'moon' : 'sun',
      label: I18N.t(m === 'dark' ? 'cmd.mode.dark' : 'cmd.mode.light'),
      run: () => {
        document.querySelector('#modeSeg button[data-mode="' + m + '"]')?.click();
        toast({ title: I18N.t('toast.mode', { mode: I18N.t(m === 'dark' ? 'mode.dark' : 'mode.light') }), tone: 'info' });
      },
    });
  });
  cmds.push({ id: 'settings', icon: 'sliders', label: I18N.t('cmd.settings'), run: () => openSettings() });
  cmds.push({ id: 'export', icon: 'doc', label: I18N.t('cmd.export'), run: () => exportPack() });
  cmds.push({ id: 'copy-pack', icon: 'doc', label: I18N.t('cmd.copyPack'), run: () => exportPack('copy') });
  cmds.push({ id: 'help', icon: 'list', label: I18N.t('cmd.help'), run: () => window.MonetKitLib?.openDialog('dlg-help') });
  ['zh-CN', 'en'].forEach(l => {
    cmds.push({ id: 'lang:' + l, icon: 'list', label: I18N.t('cmd.lang', { name: I18N.t('lang.name.' + l) }), run: () => setLangUI(l) });
  });
  [['offline', 'offline'], ['403', 'forbidden'], ['500', 'error']].forEach(pair => {
    cmds.push({ id: 'result:' + pair[0], icon: 'alert', label: I18N.t('cmd.result.' + pair[0]), run: () => showResult(pair[0]) });
  });
  return cmds;
}

// 命令面板下拉：动态构建一次，按 query 过滤；↑↓ 选择、Enter 执行、Esc / 外点关闭
function bindCmdPalette(ci) {
  const pal = document.createElement('div');
  pal.id = 'cmdPalette';
  pal.className = 'cmdpal';
  pal.hidden = true;
  document.body.appendChild(pal);
  let items = [], sel = 0;

  const close = () => { pal.hidden = true; sel = 0; };
  const render = q => {
    const ql = (q || '').toLowerCase();
    items = commandList().filter(c => !ql || c.label.toLowerCase().includes(ql));
    pal.innerHTML = items.length
      ? items.map((c, i) =>
          `<button type="button" class="cmdi${i === sel ? ' sel' : ''}" data-cmd="${esc(c.id)}">` +
          `<span class="ic"><svg viewBox="0 0 16 16" fill="none">${ICONS[c.icon] || ICONS.grid}</svg></span>` +
          `<span>${esc(c.label)}</span></button>`).join('')
      : '<div class="cmdi none">' + I18N.t('cmd.none') + '</div>';
    const r = ci.getBoundingClientRect();
    pal.style.left = Math.round(r.left) + 'px';
    pal.style.top = Math.round(r.bottom + 6) + 'px';
    pal.style.width = Math.max(300, Math.round(r.width)) + 'px';
    pal.hidden = false;
  };
  const runSel = () => {
    const c = items[sel];
    if (!c) return;
    close();
    ci.value = '';
    ci.dispatchEvent(new Event('input', { bubbles: true }));
    c.run();
    ci.blur();
  };

  ci.addEventListener('input', () => { sel = 0; render(ci.value.trim()); });
  ci.addEventListener('focus', () => { sel = 0; render(ci.value.trim()); });
  ci.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (pal.hidden || !items.length) return;
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
      render(ci.value.trim());
      pal.querySelector('.cmdi.sel')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runSel();
    } else if (e.key === 'Escape') {
      close();
    }
  });
  pal.addEventListener('click', e => {
    const b = e.target.closest('.cmdi[data-cmd]');
    if (!b) return;
    sel = items.findIndex(c => c.id === b.dataset.cmd);
    runSel();
  });
  document.addEventListener('click', e => {
    if (!pal.hidden && !e.target.closest('.cmd') && !e.target.closest('.cmdpal')) close();
  });
  return { close };
}

function redoUser() {
  if (!redoStack.length) { toast({ title: I18N.t('toast.noRedo'), tone: 'info' }); return; }
  clearTimeout(mergeTimer); mergeKey = null; mergeTimer = null;
  undoStack.push(userSnapshot());
  applyUserSnapshot(redoStack.pop());
  toast({ title: I18N.t('toast.redone'), description: I18N.t('toast.redone.desc'), tone: 'info', action: { label: I18N.t('action.undo'), onClick: () => undoUser() } });
}

const SLOT_ROWS = [
  ['rail', 'surface.rail'], ['nav', 'surface.nav'], ['card', 'surface.card'],
  ['cmd', 'control.input'], ['list', 'surface.list']
];
function buildSlotTable() {
  const box = document.getElementById('slotTable');
  box.innerHTML = `<div class="hd"><span>${I18N.t('packs.hd.slot')}</span><span>${I18N.t('packs.hd.offset')}</span><span style="text-align:right">${I18N.t('packs.hd.eff')}</span></div>` +
    SLOT_ROWS.map(([k, label]) =>
      `<div class="rw" data-slot="${k}">
         <span class="mono">${label}</span>
         <input type="range" min="-40" max="40" value="${Math.round(S.slots[k] * 100)}">
         <span class="val">—</span>
       </div>`).join('');
}

function renderSeedGrid() {
  const box = document.getElementById('seedGrid');
  if (!box) return;
  const list = S.candidates.slice(0, 4);
  box.innerHTML = list.map(c => {
    const cp = M.CorePalette.of(c.seed);
    const bars = [cp.a1.tone(80), cp.a2.tone(80), cp.a3.tone(80), cp.n1.tone(30)]
      .map(n => '<i style="background:' + toHex(argbToRgb(n)) + '"></i>').join('');
    const on = (S.seedMode === 'manual')
      ? (S.manualSeed === c.seed ? ' on' : '')
      : (c.role === S.seedMode ? ' on' : '');
    return '<button class="seedcard' + on + '" data-seed="' + c.seed + '">' +
      '<span class="bars">' + bars + '</span>' +
      '<span class="tag">' + c.tag + '</span></button>';
  }).join('');
}

function renderPacks() {
  const box = document.getElementById('packList');
  if (!box) return;
  const uc = userCount();
  box.innerHTML = LAYER_ORDER.map(id => {
    const L = LAYERS[id];
    if (!L) return '';
    const isUser = id === 'user';
    const on = isUser ? uc > 0 : L.enabled !== false;
    const nm = id === 'base' ? I18N.t('pack.base.name') : id === 'app' ? I18N.t('pack.app.name') : id === 'user' ? I18N.t('pack.user.name') : L.name;
    const meta = isUser
      ? (uc ? I18N.t('packs.changed', { n: uc }) : I18N.t('packs.unused'))
      : (L.version || '') + ' · ' + (L.builtin ? I18N.t('packs.builtin') : (L.enabled === false ? I18N.t('packs.off') : I18N.t('packs.on')));
    const action = isUser
      ? (uc ? '<button class="clr" data-act="clear">' + I18N.t('packs.clear') + '</button>' : '')
      : (L.builtin ? '' : '<button class="clr" data-act="toggle">' + (L.enabled === false ? I18N.t('packs.on') : I18N.t('packs.off')) + '</button>');
    return `<div class="pack ${on ? 'on' : 'dim'}" data-layer="${id}" draggable="true" title="${esc(I18N.t('packs.dragTitle'))}">
      <i class="dot"></i><span class="nm">${esc(nm)}</span>
      <span class="meta">${meta}</span>
      ${action}
    </div>`;
  }).join('');
  renderCoverList();
}

function renderCoverList() {
  const box = document.getElementById('coverList');
  if (!box) return;
  const KEYS = [['rail', 'surface.rail'], ['nav', 'surface.nav'], ['card', 'surface.card'],
                ['cmd', 'control.input'], ['list', 'surface.list']];
  box.innerHTML = KEYS.map(([k, label]) => {
    const owner = slotOwner(k);
    const v = owner ? owner.slots[k] : 0;
    return `<div class="cover">
      <span class="mono">${label}</span>
      <span class="src">${owner ? esc(owner.name) : '—'}</span>
      <span class="val">${v > 0 ? '+' : ''}${Math.round(v * 100)}%</span>
    </div>`;
  }).join('');
}

// 导入：宽容一点，兼容「直值」和「{rule,value}」两种写法；只收已知参数并钳制范围
const PARAM_LIMITS = { alpha: [0, 1], blur: [0, 100], radius: [0, 2], shadow: [0, 2] };
function normalizeParams(p) {
  const out = {};
  Object.keys(p || {}).forEach(k => {
    if (!PARAM_LIMITS[k]) return;   // 未知参数直接丢弃（M4d / Q26：不再写入 user）
    const raw = p[k];
    let v = (raw && typeof raw === 'object' && 'value' in raw) ? raw.value : raw;
    if (typeof v !== 'number' && typeof v !== 'string') return;
    v = Number(v);
    if (!isFinite(v)) return;
    if (PARAM_LIMITS[k]) v = clamp(v, PARAM_LIMITS[k][0], PARAM_LIMITS[k][1]);
    if (k === 'shadow') v = Math.round(v);   // 阴影只有 0/1/2 三个离散档（Q26：1.5 会打出无阴影+空标签）
    out[k] = v;
  });
  return out;
}

// normalizeSlots 已并入 sanitizeSlots（M4d：白名单槽键 + ±40% 钳制），原实现删除

// 种子在包里存成 '#rrggbb'（也兼容 ARGB 数字 / '#aarrggbb'）
function parseSeed(v) {
  if (typeof v === 'number' && isFinite(v)) return (v >>> 0);
  if (typeof v === 'string') {
    const h = v.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{8}$/.test(h)) return parseInt(h, 16) >>> 0;
    if (/^[0-9a-fA-F]{6}$/.test(h)) return rgbToArgb(hexToRgb('#' + h));
  }
  return 0;
}

function importPack(file) {
  const r = new FileReader();
  const retryImport = () => {
    const inp = document.getElementById('packIn');
    if (inp) { inp.value = ''; inp.click(); }
  };
  r.onload = () => {
    // M4b（Q36）：导入失败走 error toast（带「重试」action），不再用原生 alert
    let d;
    try { d = JSON.parse(r.result); } catch (e) {
      toast({ title: I18N.t('toast.importFailed'), description: I18N.t('toast.import.badJson', { msg: e.message }), tone: 'error', action: { label: I18N.t('action.retry'), onClick: retryImport } });
      return;
    }
    if (!d || typeof d !== 'object') {
      toast({ title: I18N.t('toast.importFailed'), description: I18N.t('toast.import.notObject'), tone: 'error', action: { label: I18N.t('action.retry'), onClick: retryImport } });
      return;
    }
    if (!d.params && !d.slots && !d.mode && !d.seedMode) {
      toast({ title: I18N.t('toast.importFailed'), description: I18N.t('toast.import.empty'), tone: 'error' });
      return;
    }
    const id = 'imp' + Date.now();
    /* M4d：包定义统一走 sanitizePackDef（mode/seedMode 白名单、slots 钳制 ±40%、
       未知参数/槽丢弃、manualSeed 经 parseSeed、version 截断——Q26） */
    const pk = sanitizePackDef(Object.assign({}, d, { id }));
    if (!pk) {
      toast({ title: I18N.t('toast.importFailed'), description: I18N.t('toast.import.noId'), tone: 'error' });
      return;
    }
    pk.builtin = false;
    pk.enabled = true;
    openImportPreview(pk, d);   // M5c：先出差异表，应用后才落层（导入可撤销）
  };
  r.readAsText(file);
}

/* ---------------- M5c：导入预检差异表（R11 / Q26·Q36 残留收口） ----------------
   导入 .pack 不再直接生效：先弹差异表（净化后的包 vs 当前覆盖），「应用」才落层并入撤销栈。
   对比的是**净化后**的值——把将被丢弃的非法字段也展示出来只会误导（M5-PLAN D4）。 */
let pendingImport = null;

function fmtVal(v) {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number') return String(Math.round(v * 1000) / 1000);
  return String(v);
}

// 包里会被 sanitize 丢弃的字段数（未知参数/槽、非法 mode/seedMode）
function importDroppedCount(raw, pk) {
  let n = 0;
  Object.keys(raw.params || {}).forEach(k => { if (!(k in (pk.params || {}))) n++; });
  Object.keys(raw.slots || {}).forEach(k => { if (!(k in (pk.slots || {}))) n++; });
  if (raw.mode !== undefined && raw.mode !== null && !pk.mode) n++;
  if (raw.seedMode !== undefined && raw.seedMode !== null && !pk.seedMode) n++;
  return n;
}

// 差异行：包插在「我的覆盖」之下——user 没覆盖的字段才生效；被遮蔽的字段如实标注
function importPreviewRows(pk) {
  const rows = [];
  const user = LAYERS.user;
  Object.keys(pk.params || {}).forEach(k => {
    if (user.params && user.params[k] !== undefined) {
      rows.push({ k, text: I18N.t('import.shadowed', { layer: I18N.t('pack.user.name'), cur: fmtVal(user.params[k]) }), shadow: true });
      return;
    }
    if (pk.params[k] !== S.params[k]) rows.push({ k, from: fmtVal(S.params[k]), to: fmtVal(pk.params[k]) });
  });
  Object.keys(pk.slots || {}).forEach(k => {
    if (user.slots && user.slots[k] !== undefined) {
      rows.push({ k: I18N.t('import.slotPrefix') + k, text: I18N.t('import.shadowed', { layer: I18N.t('pack.user.name'), cur: fmtVal(user.slots[k]) }), shadow: true });
      return;
    }
    if (pk.slots[k] !== S.slots[k]) rows.push({ k: I18N.t('import.slotPrefix') + k, from: fmtVal(S.slots[k]), to: fmtVal(pk.slots[k]) });
  });
  if (pk.mode) {
    if (user.mode) rows.push({ k: I18N.t('import.k.mode'), text: I18N.t('import.shadowed', { layer: I18N.t('pack.user.name'), cur: user.mode }), shadow: true });
    else if (pk.mode !== S.mode) rows.push({ k: I18N.t('import.k.mode'), from: S.mode, to: pk.mode });
  }
  if (pk.seedMode) {
    if (user.seedMode) rows.push({ k: I18N.t('import.k.seed'), text: I18N.t('import.shadowed', { layer: I18N.t('pack.user.name'), cur: user.seedMode }), shadow: true });
    else if (pk.seedMode !== S.seedMode || (pk.seedMode === 'manual' && pk.manualSeed !== S.manualSeed)) {
      rows.push({ k: I18N.t('import.k.seed'), from: S.seedMode === 'manual' ? 'manual ' + fmtVal(S.manualSeed) : S.seedMode,
                  to: pk.seedMode === 'manual' ? 'manual ' + fmtVal(pk.manualSeed) : pk.seedMode });
    }
  }
  return rows;
}

function openImportPreview(pk, raw) {
  const dlg = document.getElementById('dlg-import');
  if (!dlg || !window.MonetKitLib) { applyImportedPack(pk); return; }   // 兜底：无 Kit 时直接导入，不阻塞功能
  const dropped = importDroppedCount(raw, pk);
  const rows = importPreviewRows(pk);
  dlg.querySelector('[data-part="description"]').textContent =
    (pk.name || I18N.t('import.pack.unnamed')) + (dropped ? I18N.t('import.dropped', { n: dropped }) : I18N.t('import.allValid'));
  dlg.querySelector('#dlgImportBody').innerHTML = rows.length
    ? rows.map(r => r.shadow
        ? '<div class="imp-row shadowed"><span class="imp-k">' + esc(r.k) + '</span><span class="imp-note">' + esc(r.text) + '</span></div>'
        : '<div class="imp-row"><span class="imp-k">' + esc(r.k) + '</span><span class="imp-c">' + esc(r.from) + '</span><span class="imp-arrow">→</span><span class="imp-n">' + esc(r.to) + '</span></div>').join('')
    : '<div class="imp-row"><span class="imp-note">' + I18N.t('import.noChange') + '</span></div>';
  pendingImport = pk;
  window.MonetKitLib.openDialog('dlg-import');
}

function applyImportedPack(pk) {
  pk = pk || pendingImport;
  if (!pk) return;
  pendingImport = null;
  intentUndo('import');                 // M5c：导入入撤销栈（Ctrl+Z 整包回退，含层清单）
  LAYERS[pk.id] = pk;
  LAYER_ORDER.splice(1, 0, pk.id);      // 插在「我的覆盖」下面，排在软件包上面
  syncAll();
  saveState();
  toast({ title: I18N.t('toast.imported.title', { name: pk.name || pk.id }), description: I18N.t('toast.imported.desc'), tone: 'success' });
}

function bindPacks() {
  const box = document.getElementById('packList');
  if (!box) return;
  box.addEventListener('click', e => {
    if (e.target.closest('[data-act="clear"]')) {
      /* M4b（Q36）：清除覆盖是破坏性操作，先确认再执行 */
      confirmAction({
        title: I18N.t('confirm.clear.title', { layer: I18N.t('pack.user.name') }),
        desc: I18N.t('confirm.clear.desc', { layer: I18N.t('pack.user.name') }),
        confirmText: I18N.t('confirm.clear.ok'),
        onConfirm: () => {
          clearUser();
          toast({ title: I18N.t('toast.clear.title', { layer: I18N.t('pack.user.name') }), description: I18N.t('toast.clear.desc'), tone: 'success' });
        },
      });
      return;
    }
    const t = e.target.closest('[data-act="toggle"]');
    if (t) {
      const row = t.closest('.pack[data-layer]');
      const L = row && LAYERS[row.dataset.layer];
      if (L && !L.builtin) { L.enabled = L.enabled === false; syncAll(); saveState(); }
    }
  });

  const impBtn = document.getElementById('packImport');
  const impIn = document.getElementById('packIn');
  if (impBtn && impIn) {
    impBtn.addEventListener('click', () => impIn.click());
    impIn.addEventListener('change', () => {
      const f = impIn.files && impIn.files[0];
      if (f) importPack(f);
      impIn.value = '';
    });
  }

  let dragId = null;
  box.addEventListener('dragstart', e => {
    const row = e.target.closest('.pack[data-layer]');
    if (!row) return;
    dragId = row.dataset.layer;
    row.classList.add('dragging');
    try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch (err) {}
  });
  box.addEventListener('dragend', () => {
    dragId = null;
    box.querySelectorAll('.pack').forEach(r => r.classList.remove('dragging', 'dragover'));
  });
  box.addEventListener('dragover', e => {
    e.preventDefault();
    const row = e.target.closest('.pack[data-layer]');
    box.querySelectorAll('.pack').forEach(r => r.classList.remove('dragover'));
    if (row && row.dataset.layer !== dragId) row.classList.add('dragover');
  });
  box.addEventListener('drop', e => {
    e.preventDefault();
    const row = e.target.closest('.pack[data-layer]');
    if (!row || !dragId || row.dataset.layer === dragId) return;
    const from = LAYER_ORDER.indexOf(dragId);
    const to = LAYER_ORDER.indexOf(row.dataset.layer);
    if (from < 0 || to < 0) return;
    LAYER_ORDER.splice(from, 1);
    LAYER_ORDER.splice(to, 0, dragId);
    dragId = null;
    syncAll();
    saveState();
  });
}

function buildPresets() {
  document.getElementById('presetRow').innerHTML = Object.entries(PRESETS).map(([k, p]) =>
    `<button class="preset" data-preset="${k}">
       <b>${I18N.t('preset.' + k)}</b><i>${p.label}</i>
     </button>`).join('');
}

/* ---------------- 壁纸切换 ---------------- */
const WG = {
  sunset: 'linear-gradient(180deg,#0d0d1a,#291c21 42%,#8a4e32 74%,#e09a5e)',
  sea: 'linear-gradient(180deg,#0b1a21,#2e6b72 50%,#a8cbd6)',
  violet: 'linear-gradient(180deg,#160f22,#4a2e5c 50%,#c88ba8)'
};

function setWall(key, img) {
  if (key) S.wall = key;
  S.img = img || null;
  S.miniUrl = null;

  // 换壁纸必须重置「手动选色」：那是上一张图里的某个簇，对新图没有意义。
  // 否则 extractSeed 会短路返回旧 seed，候选列表也不会重算。
  if (S.seedMode === 'manual' || LAYERS.user.manualSeed) {
    delete LAYERS.user.seedMode;
    LAYERS.user.manualSeed = 0;
    syncSnapshot();     // 立刻回到包默认规则（ring），再按新图取色
  }

  drawWallpaper();
  buildPal(extractSeed());
  document.querySelectorAll('.wbtn[data-wall]').forEach(b => {
    b.classList.toggle('on', b.dataset.wall === S.wall && !S.img);
  });
  apply();
  saveState();
}

function buildWalls() {
  const row = document.getElementById('wallRow');
  row.innerHTML = Object.entries({ sunset: I18N.t('wall.sunset'), sea: I18N.t('wall.sea'), violet: I18N.t('wall.violet') })
      .map(([k, n]) => `<button class="wbtn${k === S.wall ? ' on' : ''}" data-wall="${k}"
        style="background-image:${WG[k]}"><span>${n}</span></button>`).join('') +
    `<label class="wbtn upload" for="fileIn">${I18N.t('wall.upload')}</label>
     <input type="file" id="fileIn" accept="image/*" hidden>`;

  row.addEventListener('click', e => {
    const b = e.target.closest('.wbtn[data-wall]');
    if (b) setWall(b.dataset.wall, null);
  });

  const fi = document.getElementById('fileIn');
  fi.addEventListener('change', () => {
    const f = fi.files && fi.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => setWall(null, img);
      img.onerror = () => toast({ title: I18N.t('toast.wallError.title'), description: I18N.t('toast.wallError.desc'), tone: 'error' });
      img.src = reader.result;
    };
    reader.readAsDataURL(f);
  });
}

/* ---------------- 启动 ---------------- */
function boot() {
  // 分享/调试参数：?a=0&blur=0&r=100&auto=0&settings=1
  const mq = document.URL.match(/\?([^#]*)/);
  const q = new URLSearchParams(mq ? mq[1] : '');

  if (window.MonetKitLib) window.MonetKitLib.start(document);   // M4b：DOM 就绪后绑定 toast / 对话框等标准件

  loadState();                       // ① 先读回上次保存的状态（URL hash 优先，其次 localStorage）
  I18N.init(S.lang);                 // R12：语言解析（?lang= > 存档 lang > 默认 zh-CN），静态文案随之水合
  applyPrefs();                      // R12-PREFS：密度/动效档位落到 <html>（首屏渲染前生效）
  applyNetState();                   // M6：网络状态条首屏校准（离线启动也能看到横幅）
  const urlView = readViewFromURL(); // ?view= 白名单路由（M4c）：合法则覆盖存档视图，非法忽略
  if (urlView) S.view = urlView;
  bindViewRouting();                 // popstate 回退/前进 + 「复制视图链接」按钮
  // URL 参数同样走净化（M4d / Q27）：非法值丢弃回默认，不再产生 NaN / TypeError / 非法壁纸
  if (q.has('a')) { const v = Number(q.get('a')); if (isFinite(v)) LAYERS.user.params.alpha = clamp(v / 100, 0, 1); }
  if (q.has('blur')) { const v = Number(q.get('blur')); if (isFinite(v)) LAYERS.user.params.blur = clamp(v, 0, 100); }
  if (q.has('r')) { const v = Number(q.get('r')); if (isFinite(v)) LAYERS.user.params.radius = clamp(v / 100, 0, 2); }
  if (q.has('auto')) S.auto = q.get('auto') !== '0';
  if (q.has('wall')) { const w = sanitizeWall(q.get('wall')); if (w) S.wall = w; }
  if (q.has('debug')) S.debug = q.get('debug') !== '0';
  if (q.get('compare') === '1') S.comparing = true;
  if (q.has('mode')) { const m = q.get('mode') === 'auto' ? 'system' : sanitizeMode(q.get('mode')); if (m) LAYERS.user.mode = m; }

  buildPresets();
  buildSlotTable();
  buildWalls();
  renderNav();                       // 导航由数据渲染，必须在 renderView 与 bindUI 之前
  buildModules();
  S.booted = true;                   // 之后 renderView 的视图切换才进历史（M4c；首屏渲染不推历史）
  bindPacks();
  bindUI();
  bindSync();                        // M5b：storage/BC/focus 监听与横幅按钮（DOM 已就绪）
  bindNet();                         // M6：offline/online 监听 + 结果页交互

  syncSnapshot();                    // ② 再解析成运行时快照（含 seedMode/manualSeed），取色前必须就位
  drawWallpaper();
  buildPal(extractSeed());
  syncControls();

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (S.comparing) {
        document.body.classList.add('comparing');
        Object.assign(S.params, PRESETS.minimal.params);
      }
      apply();
      // 首屏不无条件落盘：会覆盖掉刚 loadState 读到的状态；URL 参数带来的改动等用户下一次真实操作再存
      if (document.URL.indexOf('settings') >= 0) { openSettings(); return; }
      // 首次进入时提示设置入口，仅一次
      const g = document.getElementById('openSettings');
      if (g && g.animate) g.animate([{ opacity: .35 }, { opacity: 1 }, { opacity: .35 }], { duration: 1600, iterations: 2 });
    });
  });
}

// 调试接口：便于外部脚本换壁纸、读状态、换数据层
window.__glass = {
  setWall, setData, apply, setUser, clearUser, renderView, gotoPage, saveState, loadState, syncAll, importPack,
  stateFromHash, shouldUseHash, layerOrder: () => LAYER_ORDER.slice(),
  resolveLayers: () => resolveLayers(),
  // 纯函数/求解器暴露给测试与宿主脚本（只读用途）
  pure: {
    slotAlpha: (a, off) => slotAlpha(a, off),
    solveGlass: (B, baseAlpha, auto, toneOff) => solveGlass(B, baseAlpha, auto, toneOff),
    solveBare: B => solveBare(B),
    contrast
  },
  peek: () => ({ user: JSON.parse(JSON.stringify(LAYERS.user)), order: LAYER_ORDER.slice(), ls: localStorage.getItem(LS_KEY) }),
  reorder: (id, to) => {
    const from = LAYER_ORDER.indexOf(id);
    if (from < 0) return;
    LAYER_ORDER.splice(from, 1);
    LAYER_ORDER.splice(Math.max(0, Math.min(to, LAYER_ORDER.length)), 0, id);
    syncAll(); saveState();
  },
  // M4e：外观撤销栈（undo/redo/depth；intent 供宿主与测试驱动）
  undo: {
    undo: undoUser,
    redo: redoUser,
    intent: k => intentUndo(k),
    depth: () => ({ u: undoStack.length, r: redoStack.length, cap: UNDO_LIMIT }),
  },
  // M5b：跨标签同步（测试/宿主钩子）
  sync: {
    pending: () => { const el = document.getElementById('syncBanner'); return !!el && !el.hidden; },
    lastRemoteRev: () => SYNC_LAST.rev,
    lastPost: () => SYNC_LAST.post,
    note: noteRemoteState,          // 直接走一遍「收到远端变更」的处理（测试模拟 BC 消息）
    adopt: () => adoptRemoteState(),
    keep: keepRemoteState,
  },
  // R12-PREFS：密度与动效偏好（测试/宿主钩子）
  prefs: {
    set: setPrefsUI,
    get: () => ({ density: S.density, motion: S.motion }),
  },
  // M6：全局结果页（宿主在自己的网络层调用 show('403') 等）
  result: { show: showResult, close: closeResult },
  get data() { return JSON.parse(JSON.stringify(DATA)); },
  get state() {
    return {
      seed: S.seed, hct: S.hct, pal: S.pal, results: S.results,
      params: S.params, slots: S.slots, view: S.view, auto: S.auto,
      mode: S.mode, seedMode: S.seedMode, manualSeed: S.manualSeed, wall: S.wall,
      rev: S.rev, savedAt: S.savedAt
    };
  }
};

document.addEventListener('DOMContentLoaded', boot);
if (document.readyState !== 'loading') boot();

})();
