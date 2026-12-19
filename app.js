/* ============================================================
   Monet Glass Shell · 原型
   壁纸 → seed → HCT 色板 → 分区采样 → 合成色 → 对比度求解
   ============================================================ */
(() => {
'use strict';
const M = window.MCU;
if (!M) { document.body.innerHTML = '<pre style="padding:40px;color:#f66">MCU 未加载</pre>'; return; }

/* ---------------- 基础色彩工具 ---------------- */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const lum = c => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const argbToRgb = n => ({ r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 });
const rgbToArgb = c => (0xff000000 | (c.r << 16) | (c.g << 8) | c.b) >>> 0;
const toHex = c => '#' + [c.r, c.g, c.b].map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
const hexToRgb = h => { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(x => x + x).join('');
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) }; };
const mix = (G, B, a) => ({ r: G.r * a + B.r * (1 - a), g: G.g * a + B.g * (1 - a), b: G.b * a + B.b * (1 - a) });
const rgba = (c, a) => `rgba(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)},${(+a).toFixed(3)})`;
// 任何来自外部（导入的包、用户输入、后端数据）的字符串进 innerHTML 前都要过这里
const esc = s => String(s).replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

/* ---------------- 状态 ---------------- */
const S = {
  wall: 'sunset',
  img: null,
  auto: true,
  debug: false,
  comparing: false,
  seedMode: 'ring',
  view: '概览',
  page: '外观',
  manualSeed: 0,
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
// 对比度目标（WCAG AA 正文）。改这里会同时影响求解与文案
const TARGET_CR = 4.5;
// 偏移在 0/1 端点自动归零：拉到 100% 就是完全不透明，拉到 0% 就是全透
function slotAlpha(userA, off) {
  const k = 4 * userA * (1 - userA);   // 中段最强，两端归零
  return clamp(userA + (off || 0) * k, 0, 1);
}

const TONES = [15, 12, 18, 22, 26, 30, 34, 38, 42, 10, 46, 52, 58, 64, 70, 78];
const LIGHT_TONES = [96, 94, 92, 90, 88, 86, 84, 80, 98, 76, 72, 68, 62];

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

/* ---------------- 本地持久化 ---------------- */
const LS_KEY = 'mgs.state.v1';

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
      v: 1,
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
      view: S.view || '概览'
    };
    if (shouldUseHash()) {
      stateToHash(data);   // 文件协议或存储不可用：写进 URL，刷新不丢
    } else {
      localStorage.setItem(LS_KEY, JSON.stringify(data));
    }
  } catch (e) {
    try { stateToHash({ v: 1, params: LAYERS.user.params || {}, slots: {}, mode: null, seedMode: null, manualSeed: 0, wall: S.wall, view: S.view }); } catch (e2) {}
  }
}

function loadState() {
  try {
    let d = stateFromHash();          // URL 里带着状态时优先（分享链接/降级模式）
    if (!d) {
      const raw = storageOK() ? localStorage.getItem(LS_KEY) : null;
      if (!raw) return;
      d = JSON.parse(raw);
    }
    if (!d || d.v !== 1) return;
    if (d.params && typeof d.params === 'object') LAYERS.user.params = d.params;
    if (d.slots && typeof d.slots === 'object') LAYERS.user.slots = d.slots;
    if (d.mode) LAYERS.user.mode = d.mode;
    if (d.seedMode) LAYERS.user.seedMode = d.seedMode;
    if (d.manualSeed) LAYERS.user.manualSeed = d.manualSeed;
    if (Array.isArray(d.custom)) {
      d.custom.forEach(pk => {
        if (!pk || !pk.id) return;
        LAYERS[pk.id] = Object.assign({}, pk, { builtin: false });
      });
    }
    if (Array.isArray(d.order)) {
      const valid = d.order.filter(id => LAYERS[id]);
      LAYER_ORDER.forEach(id => { if (valid.indexOf(id) < 0) valid.push(id); });
      LAYER_ORDER = valid;
    }
    if (d.enabled && d.enabled.app === false) LAYERS.app.enabled = false;
    if (typeof d.auto === 'boolean') S.auto = d.auto;
    if (d.wall) S.wall = d.wall;
    if (d.view) S.view = d.view;
  } catch (e) { /* ignore */ }
}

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
  if (ring) out.push({ seed: ring, tag: '整体', role: 'ring' });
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

function coverRect(iw, ih, dw, dh) {
  const ir = iw / ih, dr = dw / dh;
  if (ir > dr) { const sw = ih * dr; return { sx: (iw - sw) / 2, sy: 0, sw, sh: ih }; }
  const sh = iw / dr; return { sx: 0, sy: (ih - sh) / 2, sw: iw, sh };
}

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
  const sx = S.SW / Math.max(1, window.innerWidth);
  const sy = S.SH / Math.max(1, window.innerHeight);
  const pad = S.params.blur;
  const x0 = clamp((rect.left - pad) * sx, 0, S.SW - 1);
  const x1 = clamp((rect.right + pad) * sx, 1, S.SW);
  const y0 = clamp((rect.top - pad) * sy, 0, S.SH - 1);
  const y1 = clamp((rect.bottom + pad) * sy, 1, S.SH);
  const d = S.sampleData;
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
    for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
      const i = (y * S.SW + x) * 4;
      r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
    }
  }
  if (!n) return { r: 22, g: 18, b: 15 };
  return { r: r / n, g: g / n, b: b / n };
}

/* ---------------- 求解 ---------------- */
// 零不透明度：没有底板，只有裸文字压在壁纸上，只能换前景色
function solveBare(B) {
  const bt = M.Hct.fromInt(rgbToArgb(B)).tone;
  const cands = bt > 50 ? [20, 10, 30, 15, 40, 50] : [95, 90, 99, 100, 80, 70];
  let best = null;
  for (const t of cands) {
    const F = argbToRgb(S.pal.n1.tone(t));
    const ratio = contrast(F, B);
    const r = { F, G: null, C: B, alpha: 0, tone: t, ratio, ok: ratio >= TARGET_CR, mode: 'bare', adjusted: false };
    if (r.ok) return r;
    if (!best || ratio > best.ratio) best = r;
  }
  return best;
}

function solveGlass(B, baseAlpha, auto, toneOff) {
  if (baseAlpha < 0.02) return solveBare(B);

  const light = S.activeMode === 'light';
  const a0 = clamp(baseAlpha, 0, 1);
  const bt = M.Hct.fromInt(rgbToArgb(B)).tone;

  // 深色档：玻璃落在暗区，暗背景处略亮（浮起）、亮背景处明显更暗（压住）
  // 浅色档：玻璃落在亮区，暗背景处更白、亮背景处略灰（下沉一点）
  const F = argbToRgb(S.pal.n1.tone(light ? 15 : 95));
  // 分区取色的强度随不透明度衰减：全透时光看背景，不透明时趋同于统一基色
  const wBg = 1 - a0 * 0.8;   // 不透明度越高，分区取色权重越低（趋同统一基色）
  const wantBg = light ? clamp(Math.round(bt) + 8, 86, 98) : clamp(Math.round(bt) + 8, 14, 34);
  const wantFlat = light ? 92 : 24;
  // 层级靠 tone 差表达（Monet 的淡化/深化），浅色档方向取反：
  // 深色档导航更暗=更沉，浅色档导航更白=更实
  const tOff = light ? -(toneOff || 0) : (toneOff || 0);
  const want = clamp(Math.round(wantFlat + (wantBg - wantFlat) * wBg) + tOff,
    light ? 78 : 6, light ? 99 : 46);
  const pool = light ? LIGHT_TONES : TONES;
  const order = pool.slice().sort((x, y) => Math.abs(x - want) - Math.abs(y - want));
  const pushTone = light ? 96 : 15;

  for (const t of order) {
    const G = argbToRgb(S.pal.n1.tone(t));
    const C = mix(G, B, a0);
    const ratio = contrast(F, C);
    if (ratio >= TARGET_CR) return { F, G, C, alpha: a0, tone: t, ratio, ok: true, adjusted: false, want, mode: 'glass' };
  }

  // 用户给的不透明度不够 → 自动模式才允许抬
  // 以 0.05 为步长抬到 1.0（整数步进，避免浮点累加漏掉 1.0 这一档）
  if (auto) {
    const Gp = argbToRgb(S.pal.n1.tone(pushTone));
    for (let step = Math.floor(a0 * 20 + 1e-9) + 1; step <= 20; step++) {
      const a = step / 20;
      const C = mix(Gp, B, a);
      const ratio = contrast(F, C);
      if (ratio >= TARGET_CR) return { F, G: Gp, C, alpha: a, tone: pushTone, ratio, ok: true, adjusted: true, req: a0, want, mode: 'glass' };
    }
    const C = mix(Gp, B, 1);
    return { F, G: Gp, C, alpha: 1, tone: pushTone, ratio: contrast(F, C), ok: false, adjusted: true, req: a0, want, mode: 'glass' };
  }

  // 自动模式关闭：保持用户设定，如实标记不达标
  const t0 = order[0];
  const G0 = argbToRgb(S.pal.n1.tone(t0));
  const C0 = mix(G0, B, a0);
  return { F, G: G0, C: C0, alpha: a0, tone: t0, ratio: contrast(F, C0), ok: false, adjusted: false, want, mode: 'glass' };
}

/* ---------------- 目标收集 ---------------- */
function collect() {
  const out = [];
  const rail = document.querySelector('.rail');
  if (rail) out.push({ el: rail, name: '侧栏 · surface.rail', off: S.slots.rail, toff: -6 });
  const tb = document.querySelector('.tabbar');
  if (tb) out.push({ el: tb, name: '标签栏 · surface.nav', off: S.slots.nav, toff: -4 });
  document.querySelectorAll('.card').forEach((el, i) => {
    out.push({ el, name: '模块 ' + (el.dataset.name || i + 1), off: S.slots.card, toff: 0 });
  });
  document.querySelectorAll('[data-solve]').forEach(el => {
    const isList = el.classList.contains('recent');
    out.push({ el, name: el.dataset.solve, off: isList ? S.slots.list : S.slots.cmd, toff: isList ? 3 : -2 });
  });
  return out;
}

/* ---------------- 应用 ---------------- */
function apply() {
  if (!S.pal) return;
  rebuildSample();

  S.activeMode = resolveMode();
  const light = S.activeMode === 'light';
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
      S.results.push({ name: '问候区 · 裸文字', ...gres, B: gb });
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
    const txt = !r.ok ? '未达标' : (r.adjusted ? '已抬升' : (r.mode === 'bare' ? '裸文字' : '通过'));
    return `<div class="r"><span>${r.name}</span><b class="${cls}">${r.ratio.toFixed(2)}:1 · ${txt}</b></div>`;
  }).join('');
  const foot = document.getElementById('aaFoot');
  if (foot) {
    foot.className = 'aafoot' + (bad.length === 0 && adj.length === 0 ? ' good' : '');
    if (bad.length) {
      foot.textContent = S.auto
        ? `${bad.length} 个控件即使抬到 100% 仍不达标，已按最接近方案输出。`
        : `${bad.length} 个控件不达标。已关闭自动补偿，保持你设定的不透明度。`;
    } else if (bare.length) {
      foot.textContent = `${bare.length} 个控件为裸文字模式（无底板），仅靠前景色达标 · 最低 ${min.toFixed(2)}:1`;
    } else {
      foot.textContent = `最低 ${min.toFixed(2)}:1 · 自动抬升 ${adj.length} 个 · 全部通过 AA`;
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
  const toneName = S.activeMode === 'light' ? '浅色' : '深色';
  el.textContent = `${toneName}  ·  alpha ${aStr}  ·  blur ${S.params.blur}px  ·  radius ${S.params.radius.toFixed(1)}×`
    + (bare ? `  ·  裸文字 ${bare} 个` : '')
    + (S.auto
        ? `  ·  自动补偿 ${adj.length} 个  ·  最低 ${minCR.toFixed(1)}:1`
        : `  ·  自动补偿关（最低 ${minCR.toFixed(1)}:1${fail ? ' · ' + fail + ' 处不达标' : ''}）`);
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
  document.getElementById('vShadow').textContent = ['无', '柔', '悬浮'][S.params.shadow];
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
      if (k === 'alpha') setUser('params', 'alpha', v / 100);
      if (k === 'blur') setUser('params', 'blur', v);
      if (k === 'radius') setUser('params', 'radius', v / 100);
      if (k === 'shadow') setUser('params', 'shadow', v);
    });
  });

  document.getElementById('presetRow').addEventListener('click', e => {
    const b = e.target.closest('.preset');
    if (!b) return;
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
    LAYERS.user.seedMode = 'manual';
    LAYERS.user.manualSeed = +b.dataset.seed;
    syncAll();        // 取色规则变了 → syncAll 自动重取色 + 刷新控件
    saveState();
  });

  const ss = document.getElementById('seedSeg');
  if (ss) ss.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    LAYERS.user.seedMode = b.dataset.seed;
    LAYERS.user.manualSeed = 0;
    syncAll();
    saveState();
  });

  document.querySelectorAll('.snav-item').forEach(b => {
    b.addEventListener('click', () => gotoPage(b.textContent.trim()));
  });

  const ms = document.getElementById('modeSeg');
  if (ms) ms.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    setUser('mode', null, b.dataset.mode);
  });

  document.getElementById('slotTable').addEventListener('input', e => {
    const rw = e.target.closest('.rw');
    if (!rw || !e.target.matches('input')) return;
    paintRange(e.target);
    setUser('slots', rw.dataset.slot, +e.target.value / 100);
  });

  document.getElementById('openSettings').addEventListener('click', openSettings);
  document.getElementById('closeSettings').addEventListener('click', closeSettings);
  document.getElementById('resetBtn').addEventListener('click', () => {
    clearUser();
  });
  document.getElementById('exportBtn').addEventListener('click', exportPack);

  document.addEventListener('keyup', e => {
    if (e.code === 'Space' && S.comparing) {
      S.comparing = false;
      document.body.classList.remove('comparing');
      syncAll();
    }
  });

  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === ',') { e.preventDefault(); openSettings(); }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      const i = document.getElementById('cmdInput');
      if (i) i.focus();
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
    ci.addEventListener('input', () => {
      const q = ci.value.trim().toLowerCase();
      document.querySelectorAll('#modGrid .card').forEach(c => {
        c.style.display = !q || c.dataset.name.toLowerCase().includes(q) ? '' : 'none';
      });
    });
    ci.addEventListener('keydown', e => {
      if (e.key === 'Escape') { ci.value = ''; ci.dispatchEvent(new Event('input')); ci.blur(); }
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

const PAGES = {
  '壁纸': '管理本地壁纸库、最近使用与渐变预设；接入文件系统与缩略图缓存。现在的三张渐变 + 上传是这个页面的雏形。',
  '主题色': '手动指定种子色、锁定色相、单独导出 CSS 变量。当前「当前种子」里的四张候选卡就是这个页面的雏形。',
  '组件微调': '按槽逐个调整材质并做对比度预检。外观页里那五行已经能做基础覆盖，这里会展开成完整的槽位表。',
  '皮肤包': '启用/排序/导入 .pack 文件，查看每个槽最终由哪个包提供。外观页里那三行是简化版。',
  '高级与导入导出': '导出覆盖包、整包重置、调试开关、schema 版本迁移。'
};

function gotoPage(name) {
  S.page = name;
  const isApp = name === '外观';
  document.querySelectorAll('.snav-item').forEach(b =>
    b.classList.toggle('on', b.textContent.trim() === name));
  document.querySelectorAll('.col-left > section').forEach(sec => { sec.hidden = !isApp; });
  const stub = document.getElementById('pageStub');
  const right = document.querySelector('.col-right');
  if (stub) stub.hidden = isApp;
  if (right) right.hidden = !isApp;
  const h2 = document.querySelector('.shead h2');
  const p = document.querySelector('.shead p');
  const act = document.querySelector('.shead-act');
  if (h2) h2.textContent = name;
  if (p) p.textContent = isApp
    ? '调参即时生效。所有改动会存为一个本地覆盖包，可随时导出或回滚。'
    : '这一页还没有实现，下面是它计划承担的内容。';
  if (act) act.style.display = isApp ? '' : 'none';
  if (!isApp && stub) {
    document.getElementById('stubTitle').textContent = name;
    document.getElementById('stubDesc').textContent = PAGES[name] || '—';
  }
  const si = document.getElementById('storeInfo');
  if (si) {
    const ok = storageOK();
    const usingHash = shouldUseHash();
    si.textContent = '存储方式：' + (usingHash
        ? '地址栏（当前是 ' + location.protocol + '，浏览器不会为本地文件保留 localStorage，所以状态写进了 URL 的 # 后面）'
        : 'localStorage（设置会保存在本机）')
      + ' · 刷新后' + (usingHash ? '不丢' : '不丢') + '，换链接或换浏览器会丢。';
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

function exportPack() {
  // 导出的是「差异层」，不是解析后的全量值——这样它才能叠在别人的包上面
  const pack = {
    version: '.2',
    name: '我的覆盖',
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
  navigator.clipboard?.writeText(txt).then(
    () => alert('覆盖包已复制到剪贴板：\n\n' + txt),
    () => alert(txt)
  );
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
  d = (d && typeof d === 'object') ? d : {};
  const nav = d.nav || {};
  return {
    product: d.product || 'Monet Glass',
    user: d.user || {},
    cmdPlaceholder: d.cmdPlaceholder || '搜索',
    nav: {
      rail: Array.isArray(nav.rail) ? nav.rail : [],
      tabs: Array.isArray(nav.tabs) ? nav.tabs : []
    },
    views: (d.views && typeof d.views === 'object') ? d.views : {},
    recent: Array.isArray(d.recent) ? d.recent : []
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
  document.title = D.product + ' · 原型';
  renderRecent();
}

function renderRecent() {
  const box = document.querySelector('.recent');
  if (!box) return;
  const rows = DATA.recent.filter(r => r && r.title).map(r =>
    `<div class="row" data-view="${esc(r.view || '')}" data-title="${esc(r.title)}">` +
      `<span class="rt">${esc(r.title)}</span><span class="rm">${esc(r.time || '')}</span></div>`).join('');
  box.innerHTML = '<div class="label">最近打开</div>' + rows;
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
function setData(d) {
  DATA = normalizeData(d);
  renderNav();
  renderView(viewIdFor(S.view) || firstViewId() || '概览');
  apply();
  saveState();
}

const SLOT_ROWS = [
  ['rail', 'surface.rail'], ['nav', 'surface.nav'], ['card', 'surface.card'],
  ['cmd', 'control.input'], ['list', 'surface.list']
];
function buildSlotTable() {
  const box = document.getElementById('slotTable');
  box.innerHTML = `<div class="hd"><span>材质槽</span><span>偏移</span><span style="text-align:right">实际</span></div>` +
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
    const meta = isUser
      ? (uc ? '改 ' + uc + ' 项' : '未使用')
      : (L.version || '') + ' · ' + (L.builtin ? '内置' : (L.enabled === false ? '停用' : '启用'));
    const action = isUser
      ? (uc ? '<button class="clr" data-act="clear">清除</button>' : '')
      : (L.builtin ? '' : '<button class="clr" data-act="toggle">' + (L.enabled === false ? '启用' : '停用') + '</button>');
    return `<div class="pack ${on ? 'on' : 'dim'}" data-layer="${id}" draggable="true" title="拖动调整优先级">
      <i class="dot"></i><span class="nm">${esc(L.name)}</span>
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
    const raw = p[k];
    let v = (raw && typeof raw === 'object' && 'value' in raw) ? raw.value : raw;
    if (typeof v !== 'number' && typeof v !== 'string') return;
    v = Number(v);
    if (!isFinite(v)) return;
    if (PARAM_LIMITS[k]) v = clamp(v, PARAM_LIMITS[k][0], PARAM_LIMITS[k][1]);
    out[k] = v;
  });
  return out;
}

function normalizeSlots(s) {
  const out = {};
  Object.keys(s || {}).forEach(k => {
    const v = Number(s[k]);
    if (isFinite(v)) out[k] = v;
  });
  return out;
}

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
  r.onload = () => {
    let d;
    try { d = JSON.parse(r.result); } catch (e) { alert('不是合法 JSON：' + e.message); return; }
    if (!d || typeof d !== 'object') { alert('文件内容不是一个包定义。'); return; }
    if (!d.params && !d.slots && !d.mode && !d.seedMode) {
      alert('这个包没有声明任何内容（params / slots / mode 都为空）。');
      return;
    }
    const id = 'imp' + Date.now();
    LAYERS[id] = {
      name: d.name || '导入的包',
      version: d.version || 'v?',
      builtin: false,
      enabled: true,
      mode: d.mode || null,
      seedMode: d.seedMode || null,
      manualSeed: d.seedMode === 'manual' ? parseSeed(d.manualSeed) : 0,
      params: normalizeParams(d.params),
      slots: normalizeSlots(d.slots)
    };
    LAYER_ORDER.splice(1, 0, id);   // 插在「我的覆盖」下面，排在软件包上面
    syncAll();
    saveState();
  };
  r.readAsText(file);
}

function bindPacks() {
  const box = document.getElementById('packList');
  if (!box) return;
  box.addEventListener('click', e => {
    if (e.target.closest('[data-act="clear"]')) { clearUser(); return; }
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
       <b>${p.name}</b><i>${p.label}</i>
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
  row.innerHTML = Object.entries({ sunset: '暖橙日落', sea: '雾海蓝绿', violet: '紫罗兰' })
      .map(([k, n]) => `<button class="wbtn${k === S.wall ? ' on' : ''}" data-wall="${k}"
        style="background-image:${WG[k]}"><span>${n}</span></button>`).join('') +
    `<label class="wbtn upload" for="fileIn">上传本地图片</label>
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
      img.onerror = () => alert('这张图片无法读取，换一张试试。');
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

  loadState();                       // ① 先读回上次保存的状态（URL hash 优先，其次 localStorage）
  if (q.has('a')) LAYERS.user.params.alpha = clamp(+q.get('a') / 100, 0, 1);
  if (q.has('blur')) LAYERS.user.params.blur = clamp(+q.get('blur'), 0, 100);
  if (q.has('r')) LAYERS.user.params.radius = clamp(+q.get('r') / 100, 0, 2);
  if (q.has('auto')) S.auto = q.get('auto') !== '0';
  if (q.has('wall')) S.wall = q.get('wall');
  if (q.has('debug')) S.debug = q.get('debug') !== '0';
  if (q.get('compare') === '1') S.comparing = true;
  if (q.has('mode')) LAYERS.user.mode = q.get('mode') === 'auto' ? 'system' : q.get('mode');

  buildPresets();
  buildSlotTable();
  buildWalls();
  renderNav();                       // 导航由数据渲染，必须在 renderView 与 bindUI 之前
  buildModules();
  bindPacks();
  bindUI();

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
  get data() { return JSON.parse(JSON.stringify(DATA)); },
  get state() {
    return {
      seed: S.seed, hct: S.hct, pal: S.pal, results: S.results,
      params: S.params, slots: S.slots, view: S.view, auto: S.auto,
      mode: S.mode, seedMode: S.seedMode, manualSeed: S.manualSeed
    };
  }
};

document.addEventListener('DOMContentLoaded', boot);
if (document.readyState !== 'loading') boot();

})();
