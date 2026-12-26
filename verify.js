/* 离线验证：壁纸像素 → seed → 色板 → 求解器不变量（不开浏览器、零外部依赖）
   M4a 起：求解数学单源到 vendor/core.js（monet-ui-kit core 的脚本化副本）——
   本文件直接加载同一份实现来测，不再用源码正则镜像 solveGlass / solveBare（消灭镜像漂移）。
   仅 solveBare 的「候选集清单」仍从 core 源码抽取（用于诚实性检查的参照）。
   失败（任一断言不成立）退出码为 1。 */
const fs = require('fs');
const path = require('path');

const CORE = new Function(
  fs.readFileSync(path.join(__dirname, 'vendor/core.js'), 'utf8') + '\nreturn MGS_CORE;'
)();
const { TARGET_CR, slotAlpha, TONES, LIGHT_TONES, solveGlass, solveBare, rgbToArgb, contrast, mix } = CORE;

// 裸文字候选集（诚实性检查的参照；实现在 core.solveBare 内）
const coreSrc = fs.readFileSync(path.join(__dirname, 'vendor/core.js'), 'utf8');
const bareSrc = coreSrc.match(/const cands = bt > 50 \? \[([^\]]+)\] : \[([^\]]+)\];/);
if (!bareSrc) {
  console.error('✗ verify.js 无法从 vendor/core.js 抽取「solveBare 候选集」——core.js 结构变了，请同步更新 verify.js');
  process.exit(1);
}
const numList = s => s.split(',').map(x => Number(x.trim())).filter(x => isFinite(x));
const BARE_ON_DARK = numList(bareSrc[2]);   // 暗背景 → 浅字
const BARE_ON_LIGHT = numList(bareSrc[1]);  // 亮背景 → 深字

// ---------- MCU ----------
const M = new Function(
  fs.readFileSync(path.join(__dirname, 'mcu.iife.js'), 'utf8') + '\nreturn MCU;'
)();

// lin / lum / contrast / mix 单源来自 vendor/core.js（M4a，顶部已解构）；这里只补 ARGB → rgb
const toRgb = n => ({ r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 });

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

// ---------- 3) 玻璃求解：直接测单源实现（vendor/core.js 的 solveGlass） ----------
const toneOfRgb = rgb => M.Hct.fromInt(rgbToArgb(rgb)).tone;
const neutralTone = t => toRgb(nTone(t));
const solveGlassRef = (B, a0, auto, light) => solveGlass(B, {
  baseAlpha: a0, auto, light, toneOff: 0, neutral: neutralTone, toneOf: toneOfRgb,
});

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
        const res = solveGlassRef(B, a0, auto, light);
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
  const r = solveGlassRef(B, 0.78 * 0.86, true, false);   // 78% 基础 × card 槽(−0.14)
  console.log('  %s  B=%s → tone %d · alpha %s · CR %s %s',
    name.padEnd(6), JSON.stringify(B), r.tone, r.alpha.toFixed(2),
    contrast(r.F, r.C).toFixed(2), r.adjusted ? '(抬升自 0.67)' : '');
}

// ---------- 4) 裸文字求解：直接测单源实现（vendor/core.js 的 solveBare，Q2/Q3 所在分支） ----------
const solveBareRef = B => solveBare(B, { neutral: neutralTone, toneOf: toneOfRgb });
for (const [name, B] of bgs) {
  const r = solveBareRef(B);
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
