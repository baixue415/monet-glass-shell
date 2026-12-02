/* 离线验证：壁纸像素 → seed → 色板 → 分区求解（不依赖浏览器、不依赖外部项目） */
const fs = require('fs');
const path = require('path');

// 从同目录的 IIFE 产物里取出 MCU，避免引用外部绝对路径（换机器即失效）
const m = new Function(
  fs.readFileSync(path.join(__dirname, 'mcu.iife.js'), 'utf8') + '\nreturn MCU;'
)();

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const lum = c => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const toRgb = n => ({ r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 });
const mix = (G, B, a) => ({ r: G.r * a + B.r * (1 - a), g: G.g * a + B.g * (1 - a), b: G.b * a + B.b * (1 - a) });

// 1) 模拟一张「暖橙日落」壁纸的 64x40 采样
const px = [];
for (let y = 0; y < 40; y++) {
  for (let x = 0; x < 64; x++) {
    const t = y / 39;
    const r = Math.round(13 + (224 - 13) * t);
    const g = Math.round(13 + (154 - 13) * t);
    const b = Math.round(26 + (94 - 26) * t);
    px.push((0xff000000 | (r << 16) | (g << 8) | b) >>> 0);
  }
}
const q = m.QuantizerCelebi.quantize(px, 64);
const scored = m.Score.score(q);
const seed = scored[0];
console.log('候选数', scored.length, '| seed', m.hexFromArgb(seed));
const hct = m.Hct.fromInt(seed);
console.log('HCT  H=%s  C=%s  T=%s', hct.hue.toFixed(0), hct.chroma.toFixed(0), hct.tone.toFixed(0));

const cp = m.CorePalette.of(seed);
console.log('n1 tones:', [10, 15, 20, 25, 90, 95].map(t => t + '→' + m.hexFromArgb(cp.n1.tone(t))).join('  '));
console.log('a1 tones:', [20, 30, 80, 90].map(t => t + '→' + m.hexFromArgb(cp.a1.tone(t))).join('  '));

// 2) 求解：顶部暗区 与 底部亮区
const TONES = [15, 12, 18, 22, 26, 30, 34, 38, 42, 10, 46, 52, 58, 64, 70, 78];
function solve(B, baseAlpha) {
  const F = toRgb(cp.n1.tone(95));
  const a0 = clamp(baseAlpha, .30, .98);
  for (const t of TONES) {
    const G = toRgb(cp.n1.tone(t));
    const C = mix(G, B, a0);
    const ratio = contrast(F, C);
    if (ratio >= 4.5) return { alpha: a0, tone: t, ratio, ok: true, adj: false };
  }
  for (let a = Math.min(a0 + .05, .98); a <= .985; a += .05) {
    const G = toRgb(cp.n1.tone(15));
    const ratio = contrast(F, mix(G, B, a));
    if (ratio >= 4.5) return { alpha: a, tone: 15, ratio, ok: true, adj: true, req: a0 };
  }
  const G = toRgb(cp.n1.tone(15));
  return { alpha: .98, tone: 15, ratio: contrast(F, mix(G, B, .98)), ok: false, adj: true, req: a0 };
}

const cases = [
  ['顶部暗区', { r: 26, g: 20, b: 21 }],
  ['中部过渡', { r: 96, g: 66, b: 47 }],
  ['底部亮区', { r: 214, g: 158, b: 108 }],
];
for (const [name, B] of cases) {
  const r = solve(B, .78 * .88);
  console.log('%s  B=%s → tone %d · alpha %s · CR %s %s',
    name.padEnd(6), JSON.stringify(B), r.tone, r.alpha.toFixed(2), r.ratio.toFixed(2),
    r.adj ? '(抬升自 ' + r.req.toFixed(2) + ')' : '');
}

// 3) 极简档：alpha=1 时应当全部一档通过，无需抬升
const m2 = solve(cases[2][1], .999);
console.log('极简档底部亮区 alpha=1 → tone %d · CR %s · %s', m2.tone, m2.ratio.toFixed(2), m2.adj ? '有抬升' : '无抬升');
