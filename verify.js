/* 离线验证：壁纸像素 → seed → 色板 → 求解器不变量（不开浏览器、零外部依赖）
   常量与 slotAlpha 直接从 app.js 源码抽取，源码改了这里会跟着走，不会两处定义漂移。
   失败（任一断言不成立）退出码为 1。 */
const fs = require('fs');
const path = require('path');
const appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');

function grab(re, what) {
  const m = appSrc.match(re);
  if (!m) {
    console.error('✗ verify.js 无法从 app.js 抽取「' + what + '」——app.js 结构变了，请同步更新 verify.js');
    process.exit(1);
  }
  return m;
}
const numList = s => s.split(',').map(x => Number(x.trim())).filter(x => isFinite(x));

// ---------- 从 app.js 抽取的常量 / 实现 ----------
const TARGET_CR = Number(grab(/const TARGET_CR = ([\d.]+);/, 'TARGET_CR')[1]);
const TONES = numList(grab(/const TONES = \[([^\]]+)\];/, 'TONES')[1]);
const LIGHT_TONES = numList(grab(/const LIGHT_TONES = \[([^\]]+)\];/, 'LIGHT_TONES')[1]);
const bareSrc = grab(/const cands = bt > 50 \? \[([^\]]+)\] : \[([^\]]+)\];/, 'solveBare 候选集');
const BARE_ON_DARK = numList(bareSrc[2]);   // 暗背景 → 浅字
const BARE_ON_LIGHT = numList(bareSrc[1]);  // 亮背景 → 深字
const clampDef = grab(/const clamp = \(v, a, b\) => [^\n]+/, 'clamp')[0];
const slotAlphaSrc = grab(/function slotAlpha\(userA, off\) \{[\s\S]*?\n\}/, 'slotAlpha')[0];
const slotAlpha = new Function(clampDef + '\n' + slotAlphaSrc + '\nreturn slotAlpha;')();

// ---------- MCU ----------
const M = new Function(
  fs.readFileSync(path.join(__dirname, 'mcu.iife.js'), 'utf8') + '\nreturn MCU;'
)();

const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const lum = c => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const toRgb = n => ({ r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 });
const mix = (G, B, a) => ({ r: G.r * a + B.r * (1 - a), g: G.g * a + B.g * (1 - a), b: G.b * a + B.b * (1 - a) });

let failed = 0, passed = 0;
function check(cond, msg) {
  if (cond) { passed++; return true; }
  failed++;
  console.error('  ✗ ' + msg);
  return false;
}

// ---------- 1) 模拟「暖橙日落」壁纸 → seed → 色板 ----------
const px = [];
for (let y = 0; y < 90; y++) {
  for (let x = 0; x < 160; x++) {
    const t = y / 89;
    const r = Math.round(13 + (224 - 13) * t);
    const g = Math.round(13 + (154 - 13) * t);
    const b = Math.round(26 + (94 - 26) * t);
    px.push((0xff000000 | (r << 16) | (g << 8) | b) >>> 0);
  }
}
const q = M.QuantizerCelebi.quantize(px, 128);
const scored = M.Score.score(q);
const seed = scored[0];
console.log('候选数', scored.length, '| seed', M.hexFromArgb(seed));
const hct = M.Hct.fromInt(seed);
console.log('HCT  H=%s  C=%s  T=%s', hct.hue.toFixed(0), hct.chroma.toFixed(0), hct.tone.toFixed(0));

const cp = M.CorePalette.of(seed);
// 与 app.js buildPal 一致：neutral 板钳制彩度 ≤ 4
const nTone = t => M.Hct.from(hct.hue, Math.min(hct.chroma, 4), t).toInt();
console.log('n1 tones:', [10, 15, 20, 25, 90, 95].map(t => t + '→' + M.hexFromArgb(nTone(t))).join('  '));
console.log('a1 tones:', [20, 30, 80, 90].map(t => t + '→' + M.hexFromArgb(cp.a1.tone(t))).join('  '));

// ---------- 2) slotAlpha 端点不变量（直接测 app.js 的真实实现） ----------
for (const off of [-0.6, -0.3, -0.18, 0, 0.16, 0.4]) {
  check(slotAlpha(0, off) === 0, `slotAlpha(0, ${off}) 应为 0，实际 ${slotAlpha(0, off)}`);
  check(slotAlpha(1, off) === 1, `slotAlpha(1, ${off}) 应为 1，实际 ${slotAlpha(1, off)}`);
}
for (const a of [0, 0.25, 0.5, 0.75, 1]) {
  check(Math.abs(slotAlpha(a, 0) - a) < 1e-12, `slotAlpha(${a}, 0) 应等于 ${a}`);
}
check(slotAlpha(0.5, -0.3) === 0.2 && slotAlpha(0.5, 0.3) === 0.8, '中点最强且两端归零：slotAlpha(.5, ±.3) 应为 .2/.8');
console.log('slotAlpha 端点/中点 ✓  (TARGET_CR=%s, TONES=%d 档, LIGHT_TONES=%d 档)', TARGET_CR, TONES.length, LIGHT_TONES.length);

// ---------- 3) 玻璃求解镜像：遍历场景检查不变量 ----------
// 与 app.js solveGlass 同构：先按 tone 池找达标；auto 时以 0.05 整数步进抬到 1.0
function solveGlassLike(B, a0, auto, light) {
  const F = toRgb(nTone(light ? 15 : 95));
  const pool = light ? LIGHT_TONES : TONES;
  const pushTone = light ? 96 : 15;
  for (const t of pool) {
    const G = toRgb(nTone(t));
    const C = mix(G, B, a0);
    if (contrast(F, C) >= TARGET_CR) return { ok: true, adjusted: false, alpha: a0, tone: t, F, G, C };
  }
  if (auto) {
    const Gp = toRgb(nTone(pushTone));
    for (let step = Math.floor(a0 * 20 + 1e-9) + 1; step <= 20; step++) {
      const a = step / 20;
      const C = mix(Gp, B, a);
      if (contrast(F, C) >= TARGET_CR) return { ok: true, adjusted: true, alpha: a, tone: pushTone, F, G: Gp, C };
    }
    const C = mix(Gp, B, 1);
    return { ok: false, adjusted: true, alpha: 1, tone: pushTone, F, G: Gp, C };
  }
  const G0 = toRgb(nTone(pool[0]));
  const C0 = mix(G0, B, a0);
  return { ok: false, adjusted: false, alpha: a0, tone: pool[0], F, G: G0, C: C0 };
}

const bgs = [
  ['顶部暗区', { r: 26, g: 20, b: 21 }],
  ['中部过渡', { r: 96, g: 66, b: 47 }],
  ['底部亮区', { r: 214, g: 158, b: 108 }],
  ['纯白', { r: 255, g: 255, b: 255 }],
  ['纯黑', { r: 0, g: 0, b: 0 }]
];
let cases = 0, lifted = 0, rejected = 0;
for (const light of [false, true]) {
  for (const auto of [true, false]) {
    for (const [, B] of bgs) {
      for (let ai = 5; ai <= 100; ai += 1) {
        const a0 = ai / 100;
        const res = solveGlassLike(B, a0, auto, light);
        cases++;
        const cr = contrast(res.F, mix(res.G, B, res.alpha));
        const tag = `${light ? 'light' : 'dark'} auto=${auto} a0=${a0} B=${JSON.stringify(B)}`;
        // 不变量 1 的诚实性：标记 ok 必须真的达标；标记不达标必须真的 < TARGET_CR（防止「实际达标却标未达标」）
        if (res.ok) check(cr >= TARGET_CR - 1e-9, `ok:true 但实测 CR=${cr.toFixed(2)} < ${TARGET_CR} · ${tag}`);
        else { rejected++; check(cr < TARGET_CR - 1e-9, `ok:false 但实测 CR=${cr.toFixed(2)} 已达标 · ${tag}`); }
        check(Math.abs(cr - contrast(res.F, res.C)) < 1e-9, `ratio 与合成色不一致 · ${tag}`);
        // 不变量 2：抬升只能按 0.05 步进且不超过 1
        if (res.adjusted) {
          lifted++;
          check(res.alpha >= a0 - 1e-9 && res.alpha <= 1 + 1e-12, `抬升幅度越界 alpha=${res.alpha} < a0=${a0} · ${tag}`);
          check(Math.abs(res.alpha * 20 - Math.round(res.alpha * 20)) < 1e-9, `抬升不是 0.05 的整数倍 alpha=${res.alpha} · ${tag}`);
        }
        // 不变量：auto 关闭时不得擅自改用户 alpha
        if (!auto) check(res.alpha === a0, `auto 关闭却改了 alpha ${a0}→${res.alpha} · ${tag}`);
      }
    }
  }
}
console.log('玻璃求解扫描 %d 例：抬升 %d 例、如实不达标 %d 例', cases, lifted, rejected);
for (const [name, B] of bgs.slice(0, 3)) {
  const r = solveGlassLike(B, 0.78 * 0.86, true, false);   // 78% 基础 × card 槽(−0.14)
  console.log('  %s  B=%s → tone %d · alpha %s · CR %s %s',
    name.padEnd(6), JSON.stringify(B), r.tone, r.alpha.toFixed(2),
    contrast(r.F, r.C).toFixed(2), r.adjusted ? '(抬升自 0.67)' : '');
}

// ---------- 4) 裸文字求解镜像（Q2/Q3 所在分支） ----------
function solveBareLike(B) {
  const bt = M.Hct.fromInt((0xff000000 | (Math.round(B.r) << 16) | (Math.round(B.g) << 8) | Math.round(B.b)) >>> 0).tone;
  const cands = bt > 50 ? BARE_ON_LIGHT : BARE_ON_DARK;
  let best = null;
  for (const t of cands) {
    const F = toRgb(nTone(t));
    const ratio = contrast(F, B);
    const r = { F, alpha: 0, tone: t, ratio, ok: ratio >= TARGET_CR };
    if (r.ok) return r;
    if (!best || ratio > best.ratio) best = r;
  }
  return best;
}
for (const [name, B] of bgs) {
  const r = solveBareLike(B);
  cases++;
  // 裸文字只能换前景色：有候选能达标就必须返回达标结果；都不达标才退回最接近方案并如实 ok:false
  const bt = M.Hct.fromInt((0xff000000 | (B.r << 16) | (B.g << 8) | B.b) >>> 0).tone;
  const pool = bt > 50 ? BARE_ON_LIGHT : BARE_ON_DARK;
  const bestPossible = Math.max(...pool.map(t => contrast(toRgb(nTone(t)), B)));
  if (r.ok) check(r.ratio >= TARGET_CR, `裸文字标记达标但实测 ${r.ratio.toFixed(2)} < ${TARGET_CR}（${name}）`);
  else {
    check(bestPossible < TARGET_CR, `裸文字有候选可达标（${bestPossible.toFixed(2)}）却返回未达标（${name}）`);
    check(Math.abs(r.ratio - bestPossible) < 1e-9, `裸文字全不达标时应选最接近方案 ${name}：${r.ratio.toFixed(2)} vs ${bestPossible.toFixed(2)}`);
  }
  console.log('  裸文字 %s → tone %d · CR %s · %s', name.padEnd(6), r.tone, r.ratio.toFixed(2), r.ok ? '达标' : '未达标（无更多手段，如实标记）');
}

// ---------- 汇总 ----------
if (failed) {
  console.error('\n[verify] 失败：%d 项断言不通过（通过 %d 项）', failed, passed);
  process.exit(1);
}
console.log('\n[verify] 通过 ✓ %d 项断言', passed);
