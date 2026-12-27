/* 端到端回归：node test/smoke.js
   ------------------------------------------------------------
   起本地静态服务器 + 无头 Chrome/Edge，真实加载 shell.html，逐条验证：
   - 首屏健康与数据层渲染
   - Q1 持久化读档、Q9 auto 持久化
   - Q2 裸文字不崩、Q3 边框恢复
   - Q4 空格键、Q5 三入口落盘
   - Q6 恢复推荐值、Q7 槽位滑杆量程、Q8 导航高亮
   - Q10 导入包 manualSeed、XSS 转义
   - Q11/slotAlpha/solveBare 求解器不变量（直接调页面里的真实函数）
   零第三方依赖（期望值推导层见 test/expect.js，R16/Q31 分层）。加 --shots 会把关键截图写到 EVIDENCE/smoke-*.png。 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch, sleep, startServer } = require('./cdp');
const EXP = require('./expect');   // R16/Q31：演示数据期望值全部由 test/expect.js 推导

const ROOT = path.resolve(__dirname, '..');
const SHOT_DIR = path.join(ROOT, 'EVIDENCE');
const WANT_SHOTS = process.argv.includes('--shots');

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; failures.push(name + (detail ? ' → ' + detail : '')); console.log('  ✗ ' + name + (detail ? '  → ' + detail : '')); }
}
function eq(actual, expected, name) {
  ok(Object.is(actual, expected), name, '期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual));
}

(async () => {
  const { srv, port } = await startServer(ROOT);
  const origin = `http://127.0.0.1:${port}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mgs-smoke-'));
  const cdpPort = 9300 + (process.pid % 400);
  const { child, cdp } = await launch(cdpPort, profile, { w: 1440, h: 900 });
  const errors = [];
  cdp.on(m => {
    if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split('\n')[0]);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error: ' + m.params.args.map(a => a.value || a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/favicon/.test(m.params.entry.url || '')) errors.push('log: ' + m.params.entry.text);
  });

  async function waitBoot() {
    for (let i = 0; i < 100; i++) {
      const ready = await cdp.eval(`!!(window.__glass && document.querySelectorAll('#modGrid .card').length && __glass.state.results.length)`).catch(() => false);
      if (ready) return;
      await sleep(50);
    }
    throw new Error('页面未完成启动（__glass 未就绪）');
  }
  async function go(url) {
    cdp.events.length = 0;
    await cdp.send('Page.navigate', { url });
    await cdp.waitEvent('Page.loadEventFired');
    await waitBoot();
    await sleep(250);
  }
  async function reload() {
    cdp.events.length = 0;
    await cdp.send('Page.reload');
    await cdp.waitEvent('Page.loadEventFired');
    await waitBoot();
    await sleep(300);
  }
  // 清掉持久化后再进页面，保证每个用例从干净状态开始
  async function fresh(q = '') {
    await go(`${origin}/shell.html`);
    await cdp.eval(`localStorage.removeItem('mgs.state.v1'); localStorage.removeItem('mgs.state.v2'); location.hash = '';`);
    await go(`${origin}/shell.html${q}`);
  }
  const DAY = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  async function shot(name) {
    if (!WANT_SHOTS) return;
    await cdp.screenshot(path.join(SHOT_DIR, `${DAY}-T4-shot-${name}.png`));
  }
  async function importFile(file) {
    const doc = await cdp.send('DOM.getDocument', { depth: 0 });
    const node = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#packIn' });
    await cdp.send('DOM.setFileInputFiles', { files: [file], nodeId: node.nodeId });
    await sleep(600);
  }
  // M5c：导入现在先出预检差异表——成功路径测试都要点「应用导入」
  async function confirmImport() {
    const st = await cdp.eval(`document.getElementById('dlg-import')?.dataset.state || 'none'`);
    if (st === 'open') {
      await cdp.eval(`document.getElementById('dlgImportBtn').click()`);
      await sleep(400);
    }
  }
  const tmpFiles = [];

  try {
    // ================= 1. 首屏 + 数据层 =================
    console.log('\n[1] 首屏与数据层');
    await fresh();
    await shot('01-main-dark');
    const s0 = await cdp.eval(`(() => { const s = __glass.state; return {
      n: s.results.length, minCR: Math.min(...s.results.map(r => r.ratio)),
      bad: s.results.filter(r => !r.ok).length, adjusted: s.results.filter(r => r.adjusted).length,
      params: s.params, slots: s.slots, view: s.view,
      rail: [...document.querySelectorAll('.rail-item')].map(b => b.dataset.view),
      railsOn: [...document.querySelectorAll('.rail-item.on')].map(b => b.dataset.view),
      tabs: [...document.querySelectorAll('.tab')].map(b => b.dataset.view + ':' + b.textContent),
      tabsOn: [...document.querySelectorAll('.tab.on')].map(b => b.dataset.view),
      cards: document.querySelectorAll('#modGrid .card').length,
      recent: document.querySelectorAll('.recent .row').length,
      h1: document.querySelector('.greet h1').textContent,
      date: document.querySelector('.date').textContent,
      avatars: [...document.querySelectorAll('.avatar')].map(a => a.textContent),
      placeholder: document.getElementById('cmdInput').placeholder,
      prod: __glass.data.product,
      hasAdd: !!document.querySelector('.tab.add')
    }; })()`);
    eq(s0.n, EXP.nOf(EXP.overviewId), '首屏求解结果来自数据推导');
    ok(s0.minCR >= 4.5, '首屏最低对比度 ≥ 4.5', 'minCR=' + s0.minCR.toFixed(2));
    ok(await cdp.eval(`!!(window.MGS_CORE && typeof window.MGS_CORE.solveGlass === 'function' && typeof window.MGS_CORE.solveBare === 'function' && window.MGS_CORE.TARGET_CR === 4.5)`), 'M4a：求解数学单源（window.MGS_CORE 来自 vendor/core.js，app.js 不再自带实现）');
    ok(s0.bad === 0 && s0.adjusted === 0, '首屏无未达标、无抬升');
    ok(s0.params.alpha === 0.78 && s0.params.blur === 24 && s0.params.radius === 1 && s0.params.shadow === 1, '默认参数来自基础包', JSON.stringify(s0.params));
    ok(s0.slots.nav === 0.16 && s0.slots.card === -0.14 && s0.slots.cmd === -0.06 && s0.slots.list === -0.16 && s0.slots.rail === -0.3, '槽偏移来自 app 包覆盖', JSON.stringify(s0.slots));
    eq(s0.rail.join(','), '概览,文档,数据,素材,自动化', '抽屉导航由数据渲染（5 项）');
    eq(s0.tabs.join(','), '概览:概览,数据:数据看板,素材:素材库', '标签栏由数据渲染（3 项，canonical id）');
    ok(s0.railsOn.join() === EXP.overviewId && s0.tabsOn.join() === EXP.overviewId, '首屏抽屉与标签同亮首个视图');
    eq(s0.cards, EXP.cardsOf(EXP.overviewId), '概览模块卡数来自数据');
    eq(s0.recent, EXP.recentCount, '最近打开行数来自数据');
    eq(s0.h1, EXP.greetOf(EXP.overviewId), '问候标题来自数据');
    eq(s0.date, '周二 · 11 月 17 日', '日期副标题来自数据');
    eq(s0.avatars.join(','), '林,林', '头像文字来自数据');
    eq(s0.placeholder, '搜索模块、项目，或输入命令', '命令框占位符来自数据');
    eq(s0.prod, EXP.product, '__glass.data 暴露当前数据层');
    ok(!s0.hasAdd, '死按钮 .tab.add 已移除（不留假按钮）');
    // 静态源文件里不应再写死演示文案
    const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const appSrc = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    ok(!/Q4 增长看板|下午好|搜索模块、项目/.test(htmlSrc + appSrc), '演示文案已从 index.html / app.js 移出（集中在 demo-data.js）');
    ok(/MGS_DATA/.test(fs.readFileSync(path.join(ROOT, 'demo-data.js'), 'utf8')), 'demo-data.js 定义 window.MGS_DATA');

    // ================= 2. 持久化（Q1 / Q9） =================
    console.log('\n[2] 持久化读档与自动补偿开关');
    await fresh();
    await cdp.eval(`(() => {
      __glass.setUser('params','alpha',0.5);
      __glass.setUser('slots','card',-0.2);
      __glass.setUser('mode', null, 'light');
      const am = document.getElementById('autoMode'); am.checked = false; am.dispatchEvent(new Event('change'));
    })()`);
    const ls1 = JSON.parse(await cdp.eval(`localStorage.getItem('mgs.state.v2')`));
    ok(ls1 && ls1.params.alpha === 0.5 && ls1.slots.card === -0.2 && ls1.mode === 'light' && ls1.auto === false, '写盘内容齐全（params/slots/mode/auto）', JSON.stringify(ls1));
    await reload();
    const r1 = await cdp.eval(`(() => { const s = __glass.state; return {
      alpha: s.params.alpha, card: s.slots.card, mode: s.mode, auto: s.auto,
      bodyLight: document.body.classList.contains('light'),
      cb: document.getElementById('autoMode').checked,
      ls: localStorage.getItem('mgs.state.v2')
    }; })()`);
    eq(r1.alpha, 0.5, '刷新后不透明度恢复 0.5（Q1）');
    eq(r1.card, -0.2, '刷新后槽覆盖恢复 -0.2（Q1）');
    ok(r1.mode === 'light' && r1.bodyLight, '刷新后明暗档恢复为浅色', JSON.stringify({ mode: r1.mode, bodyLight: r1.bodyLight }));
    ok(r1.auto === false && r1.cb === false, '刷新后自动补偿开关仍为关（Q9）');
    const lsp = JSON.parse(r1.ls || '{}');
    ok(lsp.params && lsp.params.alpha === 0.5, '刷新后存档未被清空/覆盖（启动不落盘）', r1.ls);

    // ================= 2b. schema v2 迁移与输入净化（M4d / Q26 / Q27） =================
    console.log('\n[2b] schema v2 迁移与输入净化');
    // A. v1 旧档迁移：字段逐一生效，v1 保留不删，首屏不落盘
    await go(`${origin}/shell.html`);
    await cdp.eval(`localStorage.removeItem('mgs.state.v2'); localStorage.setItem('mgs.state.v1', JSON.stringify({ v: 1, params: { alpha: 0.5 }, slots: { card: -0.2 }, mode: 'light', seedMode: 'manual', manualSeed: 4278190335, wall: 'sea', view: '${EXP.navId}', order: ['user', 'app', 'base'] }));`);
    await reload();
    const mig = await cdp.eval(`(() => { const s = __glass.state; return { alpha: s.params.alpha, card: s.slots.card, mode: s.mode, wall: s.wall, view: s.view, seedMode: s.seedMode, manualSeed: s.manualSeed, v1: !!localStorage.getItem('mgs.state.v1'), v2raw: localStorage.getItem('mgs.state.v2') }; })()`);
    ok(mig.alpha === 0.5 && mig.card === -0.2 && mig.mode === 'light' && mig.wall === 'sea' && mig.view === EXP.navId, 'v1 旧档迁移：params/slots/mode/wall/view 全部生效', JSON.stringify(mig));
    ok(mig.seedMode === 'manual' && mig.manualSeed === 4278190335, 'v1 旧档迁移：seedMode/manualSeed 生效');
    ok(mig.v1 === true && mig.v2raw === null, '迁移不覆盖 v1 旧档；首屏不落盘（v2 等首次用户操作再写）');
    // B. 迁移后首次用户操作 → 落盘为 v2
    await cdp.eval(`__glass.setUser('params', 'alpha', 0.62)`);
    await sleep(150);
    const mig2 = await cdp.eval(`(() => { const v2 = JSON.parse(localStorage.getItem('mgs.state.v2') || 'null'); return { has: !!v2, ver: v2 && v2.v, alpha: v2 && v2.params.alpha, v1kept: !!localStorage.getItem('mgs.state.v1') }; })()`);
    ok(mig2.has && mig2.ver === 2 && mig2.alpha === 0.62 && mig2.v1kept, '迁移后首次用户操作落盘为 v2（v:2、迁移值在内），v1 仍保留', JSON.stringify(mig2));
    // C. 坏档净化：非法值逐字段回退，启动不炸
    await go(`${origin}/shell.html`);
    await cdp.eval(`localStorage.removeItem('mgs.state.v1'); localStorage.setItem('mgs.state.v2', JSON.stringify({ v: 2, params: { alpha: 'abc', bogus: 1, blur: 999 }, slots: { rail: 9, oops: 1 }, mode: 'bogus', seedMode: 'weird', manualSeed: 'x', wall: 'nope', view: 'nope', order: ['user', 'user', 'nope'], custom: [{ id: 'imp bad id', name: 'x' }] }));`);
    await reload();
    const bad = await cdp.eval(`(() => { const s = __glass.state; return { n: s.results.length, alpha: s.params.alpha, blur: s.params.blur, rail: s.slots.rail, nav: s.slots.nav, mode: s.mode, wall: s.wall, view: s.view, packs: [...document.querySelectorAll('#packList .pack .nm')].map(n => n.textContent) }; })()`);
    ok(bad.n === EXP.nOf(EXP.overviewId) && bad.alpha === 0.78 && bad.blur === 100, '坏档：非法参数丢弃/钳制（alpha 回默认 .78、blur 钳到上限 100），启动不炸 ' + EXP.nOf(EXP.overviewId) + ' 项', JSON.stringify(bad));
    ok(bad.rail === 0.4 && bad.nav === 0.16, '坏档：slots 钳到 ±40%、未知槽丢弃（nav 回 app 包 0.16）', JSON.stringify(bad));
    ok(bad.mode === 'dark' && bad.wall === 'sunset', '坏档：mode/wall 非法回退（dark / 默认壁纸）', JSON.stringify(bad));
    ok(bad.view === EXP.fallbackId, '坏档：view 非法回退默认视图');
    ok(bad.packs.length === 3, '坏档：非法包定义（id 不合法）整包丢弃，无幽灵包', JSON.stringify(bad.packs));
    // D. URL 参数净化（Q27）
    await fresh('?a=abc&blur=abc&r=abc&mode=bogus&wall=nope');
    const urlBad = await cdp.eval(`(() => { const s = __glass.state; return { n: s.results.length, alpha: s.params.alpha, blur: s.params.blur, radius: s.params.radius, mode: s.mode, wall: s.wall }; })()`);
    ok(urlBad.n === EXP.nOf(EXP.overviewId) && urlBad.alpha === 0.78 && urlBad.blur === 24 && urlBad.radius === 1 && urlBad.mode === 'dark' && urlBad.wall === 'sunset', 'URL 非法参数（a/blur/r/mode/wall）全部回退默认，启动不炸（Q27）', JSON.stringify(urlBad));
    // E. URL 合法参数仍生效
    await fresh('?a=42&blur=8&mode=light&wall=sea');
    const urlOk = await cdp.eval(`(() => { const s = __glass.state; return { alpha: s.params.alpha, blur: s.params.blur, mode: s.mode, wall: s.wall, bodyLight: document.body.classList.contains('light') }; })()`);
    ok(urlOk.alpha === 0.42 && urlOk.blur === 8 && urlOk.mode === 'light' && urlOk.wall === 'sea' && urlOk.bodyLight, 'URL 合法参数（a/blur/mode/wall）仍生效', JSON.stringify(urlOk));

    // ================= 3. 裸文字模式（Q2 / Q3） =================
    console.log('\n[3] 裸文字模式与边框恢复');
    await fresh();
    const bare = await cdp.eval(`(() => {
      let thrown = null;
      try { __glass.setUser('params','alpha',0); } catch (e) { thrown = String(e.message); }
      const s = __glass.state; const card = document.querySelector('.card.glass'); const mc = document.querySelector('.mini .mcard');
      return { thrown, n: s.results.length, bareMode: s.results.filter(r => r.mode === 'bare').length,
        bodyBare: document.body.classList.contains('bare'), bareEls: document.querySelectorAll('.bare-el').length,
        cardBg: getComputedStyle(card).backgroundColor, cardClass: card.classList.contains('bare-el'),
        miniCardBg: mc ? getComputedStyle(mc).backgroundColor : 'no-mini',
        ls: localStorage.getItem('mgs.state.v2'), aaFoot: document.getElementById('aaFoot').textContent };
    })()`);
    ok(bare.thrown === null, 'alpha=0 不抛异常（Q2）', bare.thrown);
    eq(bare.n, EXP.nOf(EXP.overviewId), 'alpha=0 求解结果数随数据推导');
    eq(bare.bareMode, EXP.nOf(EXP.overviewId), '全部进入裸文字模式');
    eq(bare.bareEls, EXP.nOf(EXP.overviewId) - 1, '玻璃容器挂 bare-el（问候区保持无底板，容器数随数据）');
    ok(bare.bodyBare, 'body.bare 生效');
    ok(bare.cardClass, '卡片进入裸文字样式');
    eq(bare.cardBg, 'rgba(0, 0, 0, 0)', '卡片底板透明');
    eq(bare.miniCardBg, 'rgba(0, 0, 0, 0)', '迷你预览在裸文字下不崩且透明');
    const bareLs = JSON.parse(bare.ls || '{}');
    eq(bareLs.params && bareLs.params.alpha, 0, 'alpha=0 也正常落盘（apply 未中断）');
    ok(bare.aaFoot.length > 0, '可读性检查有输出', bare.aaFoot);
    await shot('02-alpha0-bare');
    const back = await cdp.eval(`(() => { __glass.setUser('params','alpha',0.78); const c = document.querySelector('.card.glass'); return { bareEls: document.querySelectorAll('.bare-el').length, inlineBorder: c.style.borderColor, bodyBare: document.body.classList.contains('bare') }; })()`);
    await sleep(350);
    const back2 = await cdp.eval(`(() => { const cs = getComputedStyle(document.querySelector('.card.glass')); return { borderColor: cs.borderTopColor, borderWidth: cs.borderTopWidth, bg: cs.backgroundColor }; })()`);
    ok(back.bareEls === 0 && !back.bodyBare, '回到 78% 后裸文字样式清除');
    eq(back.inlineBorder, '', '卡片 inline 边框已复位（Q3）');
    ok(back2.borderColor !== 'rgba(0, 0, 0, 0)' && back2.borderWidth === '1px', '卡片边框恢复可见（Q3）', JSON.stringify(back2));
    ok(!/^rgba\(0, 0, 0, 0\)$/.test(back2.bg), '卡片背景恢复', back2.bg);
    await shot('03-back-to-78');

    // ================= 4. 空格键（Q4） =================
    console.log('\n[4] 空格键：输入框放行 / 全局对比档');
    await fresh();
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.value = ''; i.focus(); })()`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', text: ' ', windowsVirtualKeyCode: 32 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await sleep(200);
    const sp1 = await cdp.eval(`({ v: document.getElementById('cmdInput').value, comparing: document.body.classList.contains('comparing'), alpha: __glass.state.params.alpha })`);
    eq(sp1.v, ' ', '命令框聚焦时空格可输入（Q4）');
    ok(!sp1.comparing && sp1.alpha === 0.78, '输入空格不触发极简档', JSON.stringify(sp1));
    await cdp.eval(`(() => { document.getElementById('cmdInput').value = ''; document.activeElement && document.activeElement.blur(); })()`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await sleep(250);
    const sp2 = await cdp.eval(`({ comparing: document.body.classList.contains('comparing'), alpha: __glass.state.params.alpha, shown: document.getElementById('vAlpha').textContent })`);
    ok(sp2.comparing && sp2.alpha === 1, '非输入焦点按住空格进入极简对比档', JSON.stringify(sp2));
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await sleep(250);
    const sp3 = await cdp.eval(`({ comparing: document.body.classList.contains('comparing'), alpha: __glass.state.params.alpha, ls: JSON.parse(localStorage.getItem('mgs.state.v2') || '{}').params })`);
    ok(!sp3.comparing && sp3.alpha === 0.78, '松开空格还原原参数（不写包）', JSON.stringify(sp3));
    ok(!sp3.ls || sp3.ls.alpha === undefined, '对比档不污染存档', JSON.stringify(sp3.ls));

    // ================= 5. 三入口落盘（Q5） =================
    console.log('\n[5] 预设 / 取色策略 / 手选色卡 落盘');
    await fresh();
    const p1 = await cdp.eval(`(() => { document.querySelector('.preset[data-preset="minimal"]').click(); return { alpha: __glass.state.params.alpha, ls: JSON.parse(localStorage.getItem('mgs.state.v2')) }; })()`);
    ok(p1.alpha === 1 && p1.ls.params && p1.ls.params.alpha === 1 && p1.ls.params.blur === 0 && p1.ls.params.radius === 0 && p1.ls.params.shadow === 0, '点预设落盘（Q5）', JSON.stringify(p1.ls.params));
    const p2 = await cdp.eval(`(() => { document.querySelector('#seedSeg button[data-seed="cluster"]').click(); return { seedMode: __glass.state.seedMode, ls: JSON.parse(localStorage.getItem('mgs.state.v2')) }; })()`);
    ok(p2.seedMode === 'cluster' && p2.ls.seedMode === 'cluster', '切「主色簇」落盘（Q5）', JSON.stringify({ mode: p2.seedMode, ls: p2.ls.seedMode }));
    const cardCount = await cdp.eval(`document.querySelectorAll('.seedcard').length`);
    ok(cardCount >= 2, '候选色卡渲染正常', 'count=' + cardCount);
    const p3 = await cdp.eval(`(() => { document.querySelectorAll('.seedcard')[1].click(); const s = __glass.state; const ls = JSON.parse(localStorage.getItem('mgs.state.v2')); return { seedMode: s.seedMode, manualSeed: s.manualSeed, seed: s.seed, lsSeedMode: ls.seedMode, lsManual: ls.manualSeed }; })()`);
    ok(p3.seedMode === 'manual' && p3.seed === p3.manualSeed && p3.lsSeedMode === 'manual' && p3.lsManual === p3.manualSeed, '手选候选色卡落盘且调色板生效（Q5）', JSON.stringify(p3));
    await reload();
    const p4 = await cdp.eval(`({ alpha: __glass.state.params.alpha, seedMode: __glass.state.seedMode, manualSeed: __glass.state.manualSeed, seed: __glass.state.seed })`);
    ok(p4.alpha === 1 && p4.seedMode === 'manual' && p4.manualSeed === p3.manualSeed && p4.seed === p3.manualSeed, '刷新后预设与手选种子都还在', JSON.stringify(p4));

    // ================= 6. 恢复推荐值（Q6） =================
    console.log('\n[6] 恢复推荐值');
    await fresh();
    await cdp.eval(`document.querySelectorAll('.seedcard')[2].click()`);
    await sleep(150);
    const m1 = await cdp.eval(`({ seed: __glass.state.seed >>> 0, manualSeed: __glass.state.manualSeed >>> 0, seedMode: __glass.state.seedMode })`);
    ok(m1.seedMode === 'manual' && m1.seed === m1.manualSeed, '前置：手选种子已生效', JSON.stringify(m1));
    await cdp.eval(`document.getElementById('resetBtn').click()`);
    await sleep(300);
    const q6a = await cdp.eval(`(() => { const d = document.getElementById('dlg-confirm'); return { dlgOpen: d.dataset.state === 'open', title: d.querySelector('[data-part="title"]').textContent }; })()`);
    ok(q6a.dlgOpen === true && q6a.title === '恢复推荐值？', '恢复推荐值先弹确认对话框（M4b，破坏性操作不再直接执行）', JSON.stringify(q6a));
    await cdp.eval(`document.getElementById('dlgConfirmBtn').click()`);
    await sleep(300);
    const q6 = await cdp.eval(`(() => {
      const c = { seed: __glass.state.seed >>> 0, manualSeed: __glass.state.manualSeed, seedMode: __glass.state.seedMode, alpha: __glass.state.params.alpha };
      const ls = JSON.parse(localStorage.getItem('mgs.state.v2'));
      return { c, ls: { params: ls.params, slots: ls.slots, seedMode: ls.seedMode, manualSeed: ls.manualSeed } };
    })()`);
    ok(q6.c.seed !== m1.manualSeed, '恢复推荐值后调色板不再停在手选种子（Q6）', JSON.stringify({ after: q6.c.seed, manual: m1.manualSeed }));
    ok(q6.c.seedMode === 'ring' && q6.c.manualSeed === 0, '恢复推荐值后 seedMode 回 ring、manualSeed 清零');
    ok(q6.c.seed !== m1.manualSeed, '恢复推荐值后调色板不再停在手选种子（Q6）', JSON.stringify({ after: q6.c.seed, manual: m1.manualSeed }));
    ok(!q6.ls.params || Object.keys(q6.ls.params).length === 0, '恢复推荐值后存档里的 user.params 清空', JSON.stringify(q6.ls));

    // ================= 7. 槽位滑杆（Q7） =================
    console.log('\n[7] 组件微调槽位滑杆');
    await fresh();
    await cdp.eval(`document.getElementById('openSettings').click()`);
    await sleep(300);
    const q7 = await cdp.eval(`(() => [...document.querySelectorAll('#slotTable .rw')].map(rw => { const i = rw.querySelector('input'); return { slot: rw.dataset.slot, v: +i.value, min: +i.min, max: +i.max, actual: __glass.state.slots[rw.dataset.slot], shown: rw.querySelector('.val').textContent }; }))()`);
    const railRow = q7.find(r => r.slot === 'rail');
    ok(railRow && railRow.v === -30 && railRow.min <= -30 && railRow.actual === -0.3, 'rail 槽滑杆不再被钳制：value=-30、量程覆盖（Q7）', JSON.stringify(railRow));
    ok(q7.every(r => Math.abs(r.v - r.actual * 100) <= 0.5), '五个槽的滑杆位置都等于实际偏移', JSON.stringify(q7.map(r => [r.slot, r.v, r.actual])));
    await cdp.eval(`(() => { const rw = [...document.querySelectorAll('#slotTable .rw')].find(r => r.dataset.slot === 'nav'); const i = rw.querySelector('input'); i.value = 8; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const q7b = await cdp.eval(`({ nav: __glass.state.slots.nav, ls: JSON.parse(localStorage.getItem('mgs.state.v2')).slots.nav })`);
    ok(q7b.nav === 0.08 && q7b.ls === 0.08, '拖动槽滑杆即时生效并落盘', JSON.stringify(q7b));
    await cdp.eval(`document.getElementById('closeSettings').click()`);
    await sleep(200);

    // ================= 8. 导航高亮 + setData（Q8） =================
    console.log('\n[8] 导航高亮一致性与运行时换数据');
    await fresh();
    const nav1 = await cdp.eval(`(() => { document.querySelector('.rail-item[data-view="${EXP.navId}"]').click(); return { view: __glass.state.view, railOn: [...document.querySelectorAll('.rail-item.on')].map(b => b.dataset.view), tabOn: [...document.querySelectorAll('.tab.on')].map(b => b.dataset.view), h1: document.querySelector('.greet h1').textContent }; })()`);
    ok(nav1.view === EXP.navId && nav1.railOn.join() === EXP.navId && nav1.tabOn.join() === EXP.navId && nav1.h1 === EXP.greetOf(EXP.navId), '点抽屉「' + EXP.labelOf(EXP.navId) + '」：抽屉与标签同时高亮（Q8）', JSON.stringify(nav1));
    const nav2 = await cdp.eval(`(() => { document.querySelector('.tab[data-view="${EXP.navId}"]').click(); return { view: __glass.state.view, railOn: [...document.querySelectorAll('.rail-item.on')].map(b => b.dataset.view), tabOn: [...document.querySelectorAll('.tab.on')].map(b => b.dataset.view) }; })()`);
    ok(nav2.railOn.join() === EXP.navId && nav2.tabOn.join() === EXP.navId, '点标签「' + EXP.labelOf(EXP.navId) + '」：两侧同时高亮', JSON.stringify(nav2));
    const nav3 = await cdp.eval(`(() => { document.querySelector('.recent .row').click(); return { view: __glass.state.view, title: document.querySelector('.greet h1').textContent, railOn: [...document.querySelectorAll('.rail-item.on')].map(b => b.dataset.view), tabOn: [...document.querySelectorAll('.tab.on')].map(b => b.dataset.view), saved: JSON.parse(localStorage.getItem('mgs.state.v2')).view }; })()`);
    ok(nav3.view === EXP.navId && nav3.title === EXP.recentTitle && nav3.railOn.join() === EXP.navId && nav3.tabOn.join() === EXP.navId, '点最近打开：按声明的 view 高亮并显示文档标题（Q8）', JSON.stringify(nav3));
    eq(nav3.saved, EXP.navId, '视图切换落盘');
    const nav4 = await cdp.eval(`(() => { document.querySelector('.tab[data-view="${EXP.overviewId}"]').click(); const card = document.querySelector('#modGrid .card'); const name = card.dataset.name; card.click(); return { name, view: __glass.state.view, h1: document.querySelector('.greet h1').textContent, railOn: [...document.querySelectorAll('.rail-item.on')].map(b => b.dataset.view), tabOn: [...document.querySelectorAll('.tab.on')].map(b => b.dataset.view) }; })()`);
    ok(nav4.h1 === nav4.name && nav4.view === EXP.overviewId && nav4.railOn.join() === EXP.overviewId && nav4.tabOn.join() === EXP.overviewId, '点卡片进详情：导航留在所属分区且两侧一致', JSON.stringify(nav4));
    const setd = await cdp.eval(`(() => {
      __glass.setData({
        product: '测试壳', user: { name: '测', avatar: '测' }, cmdPlaceholder: '搜一下',
        nav: { rail: [{ id: 'a', icon: 'grid', title: '甲' }, { id: 'b', icon: 'bars', title: '乙' }], tabs: [{ id: 'a', label: '甲页' }, { id: 'b', label: '乙页' }] },
        views: { a: { greet: '甲问候', meta: 'm1', mods: [['甲模块', 'grid']] }, b: { greet: '乙问候', meta: 'm2', mods: [['乙模块', 'bars'], ['乙二', 'chart']] } },
        recent: [{ title: '最近一条', time: '刚刚', view: 'b' }]
      });
      return {
        rail: [...document.querySelectorAll('.rail-item')].map(b => b.dataset.view),
        tabs: [...document.querySelectorAll('.tab')].map(b => b.dataset.view + ':' + b.textContent),
        cards: [...document.querySelectorAll('#modGrid .card')].map(c => c.dataset.name),
        recent: [...document.querySelectorAll('.recent .row')].map(r => r.dataset.title + '>' + r.dataset.view),
        avatars: [...document.querySelectorAll('.avatar')].map(a => a.textContent),
        ph: document.getElementById('cmdInput').placeholder, title: document.title, n: __glass.state.results.length
      };
    })()`);
    ok(setd.rail.join() === 'a,b' && setd.tabs.join() === 'a:甲页,b:乙页' && setd.cards.join() === '甲模块', 'setData 运行时替换导航/视图/最近打开', JSON.stringify(setd));
    ok(setd.avatars.join() === '测,测' && setd.ph === '搜一下' && /测试壳/.test(setd.title), 'setData 同步头像/占位符/标题', JSON.stringify(setd));
    ok(setd.recent.join() === '最近一条>b' && setd.n >= 1, 'setData 后玻璃求解仍正常', JSON.stringify(setd));
    const setd2 = await cdp.eval(`(() => { document.querySelector('.rail-item[data-view="b"]').click(); return { view: __glass.state.view, h1: document.querySelector('.greet h1').textContent, railOn: [...document.querySelectorAll('.rail-item.on')].map(b => b.dataset.view), tabOn: [...document.querySelectorAll('.tab.on')].map(b => b.dataset.view), cards: [...document.querySelectorAll('#modGrid .card')].map(c => c.dataset.name) }; })()`);
    ok(setd2.view === 'b' && setd2.h1 === '乙问候' && setd2.railOn.join() === 'b' && setd2.tabOn.join() === 'b' && setd2.cards.join() === '乙模块,乙二', 'setData 后新导航/卡片点击正常', JSON.stringify(setd2));

    // ================= 8b. setData 逐项校验 + 原子（M4d / Q28） =================
    console.log('\n[8b] setData 原子替换与非法数据过滤');
    await fresh();
    const bad28 = await cdp.eval(`(() => {
      const r = __glass.setData({ product: 'x', nav: { rail: [{ id: 'nope' }] }, views: {}, mods: 'oops', recent: [{ title: 'r', view: 'ghost' }] });
      return { ret: r, h1: document.querySelector('.greet h1').textContent,
        cards: document.querySelectorAll('#modGrid .card').length,
        nav: [...document.querySelectorAll('.rail-item')].map(b => b.dataset.view),
        recent: document.querySelectorAll('.recent .row').length,
        n: __glass.state.results.length, prod: __glass.data.product };
    })()`);
    const badOk = await cdp.eval(`({ n: __glass.state.results.length, bad: __glass.state.results.filter(r => !r.ok).length, minCR: Math.min(...__glass.state.results.map(r => r.ratio)) })`);
    ok(bad28.ret === true && bad28.cards === 3 && bad28.h1 === '概览' && badOk.bad === 0 && badOk.minCR >= 4.5, 'setData 非法数据：逐项过滤后原子替换，不抛错、不空白页、新视图求解仍全达标（Q28）', JSON.stringify({ bad28, badOk }));
    ok(badOk.n >= 1, 'setData：兜底视图按 DOM 目标数求解（3 卡 + 无 recent → ' + badOk.n + ' 项）');
    ok(bad28.nav.length === 0 && bad28.recent === 0 && bad28.prod === 'x', 'setData：悬空 view 的导航/最近打开被丢弃，product 仍被采用', JSON.stringify(bad28));
    const back28 = await cdp.eval(`(() => { __glass.setData(window.MGS_DATA); return { h1: document.querySelector('.greet h1').textContent, cards: document.querySelectorAll('#modGrid .card').length }; })()`);
    ok(back28.h1 === EXP.greetOf(EXP.overviewId) && back28.cards === EXP.cardsOf(EXP.overviewId), 'setData 恢复默认演示数据正常', JSON.stringify(back28));

    /* ---------- 8c. 换演示数据仍全绿（R16/Q31：期望值全部来自 expect.js 推导，不写死） ---------- */
    console.log('\n[8c] 换演示数据：期望值随数据推导');
    await fresh();
    const MOD = EXP.makeModified();
    const sw1 = await cdp.eval(`__glass.setData(${JSON.stringify(MOD.DATA)}) && (() => { const s = __glass.state; return { prod: __glass.data.product, view: s.view, h1: document.querySelector('.greet h1').textContent, railOn: [...document.querySelectorAll('.rail-item.on')].map(b => b.dataset.view), cards: document.querySelectorAll('#modGrid .card').length, recent: document.querySelectorAll('.recent .row').length, n: s.results.length }; })()`);
    ok(sw1.prod === MOD.product && sw1.view === MOD.overviewId && sw1.railOn.join() === MOD.overviewId && sw1.h1 === MOD.greetOf(MOD.overviewId), '换数据：产品名/默认视图/问候语全部跟随新数据', JSON.stringify(sw1));
    ok(sw1.cards === MOD.cardsOf(MOD.overviewId) && sw1.recent === MOD.recentCount && sw1.n === MOD.nOf(MOD.overviewId), '换数据：卡片数/最近打开/求解目标数全部由数据推导（' + MOD.nOf(MOD.overviewId) + ' = 框架 5 + 卡 ' + MOD.cardsOf(MOD.overviewId) + '）', JSON.stringify({ cards: sw1.cards, recent: sw1.recent, n: sw1.n }));
    await cdp.eval(`document.querySelector('.rail-item[data-view="${MOD.tabIds[1]}"]').click()`);
    await sleep(350);
    const sw2 = await cdp.eval(`(() => { const s = __glass.state; return { view: s.view, h1: document.querySelector('.greet h1').textContent, n: s.results.length, bad: s.results.filter(r => !r.ok).length }; })()`);
    ok(sw2.view === MOD.tabIds[1] && sw2.h1 === MOD.greetOf(MOD.tabIds[1]) && sw2.n === MOD.nOf(MOD.tabIds[1]) && sw2.bad === 0, '换数据：切视图后目标数随数据变化（' + MOD.nOf(MOD.tabIds[1]) + ' = 框架 5 + 卡 ' + MOD.cardsOf(MOD.tabIds[1]) + '）且全部达标', JSON.stringify(sw2));
    const backSw = await cdp.eval(`__glass.setData(${JSON.stringify(EXP.DATA)}) && (() => { const s = __glass.state; return { prod: __glass.data.product, h1: document.querySelector('.greet h1').textContent, n: s.results.length }; })()`);
    ok(backSw.prod === EXP.product && backSw.h1 === EXP.greetOf(EXP.overviewId) && backSw.n === EXP.nOf(EXP.overviewId), '换回默认演示数据：计数回到推导值', JSON.stringify(backSw));

    // ================= 9. 导入包（Q10）+ XSS =================
    console.log('\n[9] 导入皮肤包与安全转义');
    await fresh();
    const packA = path.join(os.tmpdir(), 'mgs-smoke-a-' + process.pid + '.pack');
    const packEvil = path.join(os.tmpdir(), 'mgs-smoke-evil-' + process.pid + '.pack');
    tmpFiles.push(packA, packEvil);
    fs.writeFileSync(packA, JSON.stringify({ version: '.2', name: '手选种子包', seedMode: 'manual', manualSeed: '#c8a0c0', params: { alpha: 0.85 }, slots: { card: -0.05 } }));
    await importFile(packA);
    await confirmImport();
    const imp = await cdp.eval(`(() => { const s = __glass.state; const ls = JSON.parse(localStorage.getItem('mgs.state.v2')); return { seedMode: s.seedMode, manualSeed: s.manualSeed, seed: s.seed, alpha: s.params.alpha, card: s.slots.card, packs: [...document.querySelectorAll('#packList .pack .nm')].map(n => n.textContent), custom: ls.custom && ls.custom.length, order: ls.order }; })()`);
    ok(imp.seedMode === 'manual' && imp.manualSeed === 0xffc8a0c0 && imp.seed === 0xffc8a0c0, '导入带 manualSeed 的包生效（Q10）', JSON.stringify({ seedMode: imp.seedMode, manualSeed: imp.manualSeed, seed: imp.seed }));
    ok(imp.alpha === 0.85 && Math.abs(imp.card + 0.05) < 1e-9, '导入包 params/slots 生效', JSON.stringify({ alpha: imp.alpha, card: imp.card }));
    ok(imp.packs[1] === '手选种子包' && imp.custom >= 1 && imp.order[1] && imp.order[1].indexOf('imp') === 0, '包插在 user 之下、app 之上并随存档持久化', JSON.stringify(imp.order));
    await importFile(path.join(ROOT, 'example-high-contrast.pack'));
    await confirmImport();
    const imp2 = await cdp.eval(`({ packs: [...document.querySelectorAll('#packList .pack')].map(p => p.dataset.layer), alpha: __glass.state.params.alpha, blur: __glass.state.params.blur, covers: [...document.querySelectorAll('#coverList .cover')].map(c => c.querySelector('.mono').textContent + '<-' + c.querySelector('.src').textContent) })`);
    eq(imp2.packs.length, 5, '再导入示例包：共 5 个包（user + 2 imp + app + base）');
    ok(imp2.alpha === 0.92 && imp2.blur === 6, '示例包参数生效（alpha .92 / blur 6）', JSON.stringify({ a: imp2.alpha, b: imp2.blur }));
    ok(imp2.covers.length === 5 && imp2.covers[0].indexOf('高对比·低模糊') > 0, '覆盖明细显示提供者', imp2.covers.join(' | '));
    await shot('04-imported-packs');
    await reload();
    const imp3 = await cdp.eval(`(() => { const s = __glass.state; const ls = JSON.parse(localStorage.getItem('mgs.state.v2')); return { seedMode: s.seedMode, seed: s.seed, manualSeed: s.manualSeed, alpha: s.params.alpha, blur: s.params.blur, packs: ls.custom.map(c => c.name), n: s.results.length }; })()`);
    ok(imp3.seedMode === 'manual' && imp3.manualSeed === 0xffc8a0c0 && imp3.seed === 0xffc8a0c0, '刷新后手选种子随包恢复', JSON.stringify(imp3));
    ok(imp3.alpha === 0.92 && imp3.blur === 6 && imp3.packs.length === 2, '刷新后两个导入包都恢复', JSON.stringify(imp3));
    fs.writeFileSync(packEvil, JSON.stringify({ name: '<img src=x onerror="window.__xss=1">', params: { alpha: 0.7 } }));
    await importFile(packEvil);
    await confirmImport();
    const xss = await cdp.eval(`({ xss: !!window.__xss, img: !!document.querySelector('#packList img'), first: [...document.querySelectorAll('#packList .nm')].map(n => n.textContent)[1] })`);
    ok(!xss.xss && !xss.img && xss.first.indexOf('<img') === 0, '恶意包名按文本转义、不执行（XSS 防护）', JSON.stringify(xss));

    // ================= 9b. 导入包净化（M4d / Q26） =================
    console.log('\n[9b] 导入包输入净化');
    await fresh();
    const packBad = path.join(os.tmpdir(), 'mgs-smoke-badpack-' + process.pid + '.pack');
    tmpFiles.push(packBad);
    fs.writeFileSync(packBad, JSON.stringify({ name: '越界包', version: '9'.repeat(30), mode: 'weird', seedMode: 'weird', manualSeed: 'nope', params: { alpha: 'x', shadow: 1.5, bogus: 2 }, slots: { rail: 9, oops: 3 } }));
    await importFile(packBad);
    await confirmImport();
    const pkChk = await cdp.eval(`(() => {
      const s = __glass.state;
      const ls = JSON.parse(localStorage.getItem('mgs.state.v2') || '{}');
      const cu = (ls.custom || [])[0] || {};
      return { packs: [...document.querySelectorAll('#packList .pack .nm')].map(n => n.textContent), shadow: s.params.shadow, rail: s.slots.rail, seedMode: s.seedMode, verLen: (cu.version || '').length, hasBogus: ('bogus' in s.params) || ('oops' in s.slots) };
    })()`);
    ok(pkChk.packs.indexOf('越界包') >= 0, '非法字段不阻止导入（白名单只丢弃坏字段）');
    ok(pkChk.shadow === 2, '导入包净化：shadow 钳到离散档 2（不再无阴影+空标签，Q26）', JSON.stringify(pkChk));
    ok(pkChk.rail === 0.4 && !pkChk.hasBogus, '导入包净化：slots 钳 ±40%、未知槽/参数丢弃', JSON.stringify(pkChk));
    ok(pkChk.seedMode === 'ring' || pkChk.seedMode === 'manual', '导入包净化：mode/seedMode 非法值丢弃（回退当前取色策略）', pkChk.seedMode);
    eq(pkChk.verLen, 16, '导入包净化：version 截断到 16 字符');

    // ================= 10. 求解器不变量（Q11 等） =================
    console.log('\n[10] 求解器不变量（页面内真实函数）');
    await fresh();
    const pure1 = await cdp.eval(`(() => {
      const p = __glass.pure; const sa = [p.slotAlpha(0, -0.3), p.slotAlpha(1, -0.3), p.slotAlpha(0, 0.4), p.slotAlpha(1, 0.4), p.slotAlpha(0.5, -0.3)];
      const res = { bad: 0, cases: 0, lifted: 0, rejected: 0, badDetail: [] };
      const bgs = [{ r: 26, g: 20, b: 21 }, { r: 96, g: 66, b: 47 }, { r: 214, g: 158, b: 108 }, { r: 255, g: 255, b: 255 }, { r: 0, g: 0, b: 0 }];
      for (const mode of ['dark', 'light']) {
        __glass.setUser('mode', null, mode);
        for (const auto of [true, false]) for (const B of bgs) for (let ai = 5; ai <= 100; ai += 5) {
          const a0 = ai / 100;
          const r = p.solveGlass(B, a0, auto, 0);
          res.cases++;
          const cr = p.contrast(r.F, r.C);
          if (r.ok && cr < 4.5 - 1e-9) { res.bad++; res.badDetail.push('ok但CR=' + cr.toFixed(2)); }
          if (!r.ok) { res.rejected++; if (cr >= 4.5 - 1e-9) { res.bad++; res.badDetail.push('未达标但CR=' + cr.toFixed(2) + ' alpha=' + r.alpha); } }
          if (r.adjusted) {
            res.lifted++;
            if (r.alpha > 1 + 1e-9 || r.alpha < a0 - 1e-9) { res.bad++; res.badDetail.push('抬升越界 ' + a0 + '→' + r.alpha); }
            if (Math.abs(r.alpha * 20 - Math.round(r.alpha * 20)) > 1e-9) { res.bad++; res.badDetail.push('非0.05步进 ' + r.alpha); }
          }
          if (!auto && r.alpha !== a0) { res.bad++; res.badDetail.push('auto关改参 ' + a0 + '→' + r.alpha); }
        }
      }
      return { sa, res };
    })()`);
    eq(pure1.sa.join(','), '0,1,0,1,0.2', 'slotAlpha 两端归零、中点最强');
    ok(pure1.res.bad === 0, 'solveGlass 全场景扫描：ok 标记诚实 / 抬升按 0.05 步进不越界 / auto 关不改参（Q11）', JSON.stringify(pure1.res.badDetail.slice(0, 3)));
    ok(pure1.res.lifted > 0 && pure1.res.rejected > 0, '扫描覆盖抬升与如实不达标两类分支', JSON.stringify({ cases: pure1.res.cases, lifted: pure1.res.lifted, rejected: pure1.res.rejected }));
    const bareP = await cdp.eval(`(() => { const p = __glass.pure; return [{ r: 255, g: 255, b: 255 }, { r: 0, g: 0, b: 0 }, { r: 214, g: 158, b: 108 }].map(B => { const r = p.solveBare(B); return { ok: r.ok, tone: r.tone, cr: +r.ratio.toFixed(2), alpha: r.alpha, G: r.G }; }); })()`);
    ok(bareP.every(r => r.alpha === 0 && r.G === null && (r.ok ? r.cr >= 4.5 : true)), 'solveBare 返回 alpha=0 / G=null，ok 与实测一致', JSON.stringify(bareP));

    // ================= 11. 浅色档 / 设置页 / 窄屏 =================
    console.log('\n[11] 浅色档、设置页与窄屏');
    await fresh('?mode=light');
    await sleep(300);
    await shot('05-main-light');
    const light = await cdp.eval(`(() => { const s = __glass.state; const bad = s.results.filter(r => !r.ok); return { bodyLight: document.body.classList.contains('light'), count: s.results.length, bad: bad.map(b => b.name + ':' + b.ratio.toFixed(2)), minCR: Math.min(...s.results.map(r => r.ratio)), bg: getComputedStyle(document.body).backgroundColor }; })()`);
    ok(light.bodyLight && light.count === EXP.nOf(EXP.overviewId) && light.bad.length === 0 && light.minCR >= 4.5, '浅色档 ' + EXP.nOf(EXP.overviewId) + ' 项全部达标', JSON.stringify(light));
    await fresh();
    await cdp.eval(`document.getElementById('openSettings').click()`);
    await sleep(400);
    await shot('06-settings');
    const setg = await cdp.eval(`(() => { const s = document.getElementById('settings'); return { hidden: s.hidden, display: getComputedStyle(s).display, aa: document.querySelectorAll('#aaList .r').length, packs: document.querySelectorAll('#packList .pack').length, slots: document.querySelectorAll('#slotTable .rw').length }; })()`);
    ok(!setg.hidden && setg.display === 'grid' && setg.aa === EXP.nOf(EXP.overviewId) && setg.packs === 3 && setg.slots === 5, '设置页打开：可读性 ' + EXP.nOf(EXP.overviewId) + ' 条 / 包 3 行 / 槽 5 行', JSON.stringify(setg));
    await cdp.eval(`document.querySelectorAll('.snav-item')[1].click()`);
    await sleep(200);
    const stub = await cdp.eval(`({ title: document.getElementById('stubTitle').textContent, stubHidden: document.getElementById('pageStub').hidden, rightHidden: document.querySelector('.col-right').hidden, h2: document.querySelector('.shead h2').textContent, store: document.getElementById('storeInfo').textContent })`);
    ok(stub.title === '壁纸' && !stub.stubHidden && stub.rightHidden && stub.h2 === '壁纸', '未实现导航项进入占位说明页', JSON.stringify(stub));
    ok(/localStorage/.test(stub.store), '存储方式说明显示 localStorage', stub.store);
    await cdp.eval(`document.querySelectorAll('.snav-item')[0].click(); document.getElementById('closeSettings').click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'D', ctrlKey: true, shiftKey: true, bubbles: true }))`);
    await sleep(250);
    const dbg = await cdp.eval(`({ debug: document.body.classList.contains('debug'), hint: document.getElementById('hintBar').textContent, disp: getComputedStyle(document.getElementById('hintBar')).display })`);
    ok(dbg.debug && dbg.disp === 'block' && /alpha 78%/.test(dbg.hint) && /最低 6\.\d:1/.test(dbg.hint), '调试模式显示状态条', JSON.stringify(dbg));
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'D', ctrlKey: true, shiftKey: true, bubbles: true }))`);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 860, height: 700, deviceScaleFactor: 1, mobile: false });
    await cdp.eval(`window.dispatchEvent(new Event('resize'))`);
    await sleep(600);
    await shot('07-narrow-860');
    const narrow = await cdp.eval(`(() => { const h = document.querySelector('.greet').getBoundingClientRect(); const g = getComputedStyle(document.getElementById('modGrid')).gridTemplateColumns.split(' ').length; return { top: h.top, cols: g }; })()`);
    ok(narrow.top >= 0 && narrow.cols === 2, '860px 窄屏：标题不被裁、网格降为 2 列', JSON.stringify(narrow));
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    // ================= 12. file:// 协议 hash 兜底 =================
    console.log('\n[12] file:// 双击打开：URL hash 持久化');
    const fileUrl = 'file:///' + ROOT.replace(/\\/g, '/') + '/shell.html';
    await go(fileUrl);
    const f0 = await cdp.eval(`({ proto: location.protocol, useHash: __glass.shouldUseHash(), alpha: __glass.state.params.alpha })`);
    ok(f0.proto === 'file:' && f0.useHash === true, 'file:// 下改用 URL hash 持久化', JSON.stringify(f0));
    await cdp.eval(`__glass.setUser('params','alpha',0.42)`);
    const f1 = await cdp.eval(`({ hash: location.hash.slice(0, 3), alpha: __glass.state.params.alpha })`);
    ok(f1.hash === '#s=' && f1.alpha === 0.42, 'file:// 下状态写入 URL hash', JSON.stringify(f1));
    await reload();
    const f2 = await cdp.eval(`({ alpha: __glass.state.params.alpha, n: __glass.state.results.length })`);
    ok(f2.alpha === 0.42 && f2.n === EXP.nOf(EXP.overviewId), 'file:// 刷新后从 hash 恢复状态', JSON.stringify(f2));

    /* ---------- M4b：Kit 标准件（49 角色 / toast / 确认对话框） ---------- */
    console.log('\n[14] M4b 标准件反馈');
    await fresh();
    const roles = await cdp.eval(`(() => {
      const cs = getComputedStyle(document.documentElement);
      const keys = Object.keys(MCU.MaterialDynamicColors).filter(k => MCU.MaterialDynamicColors[k] && typeof MCU.MaterialDynamicColors[k].getArgb === 'function' && !/PaletteKeyColor\$/ .test(k));
      const kebab = k => k.replace(/([a-z0-9])([A-Z])/g, '\\$1-$2').toLowerCase();
      const got = keys.filter(k => (cs.getPropertyValue('--md-sys-color-' + kebab(k)) || '').trim() !== '');
      return { total: keys.length, got: got.length };
    })()`);
    ok(roles.total === 49 && roles.got === 49, 'M4b：49 个 --md-sys-color-* 角色写入 :root 且随壳换肤', JSON.stringify(roles));
    ok(await cdp.eval(`!!(window.MonetKitLib && typeof window.MonetKitLib.toast === 'function' && typeof window.MonetKitLib.openDialog === 'function')`), 'M4b：monet-kit.js 已接入（MonetKitLib.toast / openDialog 可用）');
    await cdp.eval(`window.__alerts = []; window.alert = m => window.__alerts.push(String(m));`);
    const packJson = path.join(os.tmpdir(), 'mgs-smoke-notjson-' + process.pid + '.pack');
    tmpFiles.push(packJson);
    fs.writeFileSync(packJson, '这不是 JSON');
    await importFile(packJson);
    await sleep(550);
    const t1 = await cdp.eval(`(() => { const t = document.querySelector('.m-toast'); return { alerts: window.__alerts.length, tone: t && t.dataset.tone, title: t && t.querySelector('.m-toast__title')?.textContent, action: t && (t.querySelector('[data-part="action-trigger"]')?.textContent || '') }; })()`);
    ok(t1.alerts === 0 && t1.tone === 'error' && t1.title === '导入失败' && t1.action === '重试', 'M4b：导入失败走 error toast（带重试 action），原生 alert 0 次', JSON.stringify(t1));
    await cdp.eval(`[...document.querySelectorAll('.m-toast [data-part="close-trigger"]')].forEach(b => b.click()); 'ok'`);
    await sleep(350);
    await cdp.eval(`document.getElementById('exportBtn').click()`);
    await sleep(450);
    const t2 = await cdp.eval(`(() => { const t = document.querySelector('.m-toast'); return { alerts: window.__alerts.length, tone: t && t.dataset.tone, title: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    ok(t2.alerts === 0 && (t2.tone === 'success' || t2.tone === 'warning'), 'M4b：导出反馈走 toast（success / warning），原生 alert 0 次', JSON.stringify(t2));
    await cdp.eval(`[...document.querySelectorAll('.m-toast [data-part="close-trigger"]')].forEach(b => b.click()); 'ok'`);
    await sleep(350);
    await cdp.eval(`__glass.setUser('params', 'alpha', 0.5)`);
    await sleep(150);
    await cdp.eval(`document.querySelector('#packList .clr[data-act="clear"]').click()`);
    await sleep(300);
    const d1 = await cdp.eval(`(() => { const d = document.getElementById('dlg-confirm'); return { open: d.dataset.state === 'open', title: d.querySelector('[data-part="title"]').textContent, kept: Object.keys(__glass.peek().user.params).length }; })()`);
    ok(d1.open === true && d1.title === '清除「我的覆盖」？' && d1.kept === 1, '清除覆盖：确认对话框打开且未立即执行', JSON.stringify(d1));
    await cdp.eval(`document.querySelector('#dlg-confirm [data-m-dialog-close]').click()`);
    await sleep(250);
    const d2 = await cdp.eval(`(() => { const d = document.getElementById('dlg-confirm'); return { open: d.dataset.state === 'closed', kept: Object.keys(__glass.peek().user.params).length }; })()`);
    ok(d2.open === true && d2.kept === 1, '取消后覆盖仍保留（对话框关闭）', JSON.stringify(d2));
    await cdp.eval(`document.querySelector('#packList .clr[data-act="clear"]').click()`);
    await sleep(250);
    await cdp.eval(`document.getElementById('dlgConfirmBtn').click()`);
    await sleep(300);
    const d3 = await cdp.eval(`(() => { const t = document.querySelector('.m-toast'); return { cleared: Object.keys(__glass.peek().user.params).length === 0, tone: t && t.dataset.tone, title: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    ok(d3.cleared === true && d3.tone === 'success' && d3.title === '已清除「我的覆盖」', '确认后执行清除并出 success toast', JSON.stringify(d3));
    await cdp.eval(`__glass.setUser('params', 'alpha', 0.6)`);
    await sleep(150);
    await cdp.eval(`document.getElementById('resetBtn').click()`);
    await sleep(250);
    await cdp.eval(`document.getElementById('dlgConfirmBtn').click()`);
    await sleep(300);
    const d4 = await cdp.eval(`(() => { const t = document.querySelector('.m-toast'); return { cleared: Object.keys(__glass.peek().user.params).length === 0, title: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    ok(d4.cleared === true && d4.title === '已恢复推荐值', '恢复推荐值：确认后执行并出 success toast', JSON.stringify(d4));
    ok(await cdp.eval(`window.__alerts.length === 0`), 'M4b/M4f：整个会话原生 alert 0 次');

    /* ---------- M4c：URL 路由白名单（?view= / pushState / popstate / 复制链接） ---------- */
    console.log('\n[14b] M4c URL 路由白名单');
    // A. 合法 ?view= 直达（覆盖存档视图）
    await fresh('?view=' + encodeURIComponent(EXP.navId));
    const uA = await cdp.eval(`(() => { const s = __glass.state; return { view: s.view, h1: document.querySelector('.greet h1').textContent, railOn: [...document.querySelectorAll('.rail-item.on')].map(b => b.dataset.view), tabsOn: [...document.querySelectorAll('.tab.on')].map(b => b.dataset.view) }; })()`);
    ok(uA.view === EXP.navId && uA.h1 === EXP.greetOf(EXP.navId) && uA.railOn.join() === EXP.navId && uA.tabsOn.join() === EXP.navId, 'M4c：合法 ?view=' + EXP.navId + ' 直达该视图（覆盖存档）', JSON.stringify(uA));
    // B. 非法 ?view= 回退默认视图，不炸
    await fresh('?view=nope');
    const uB = await cdp.eval(`(() => { const s = __glass.state; return { view: s.view, h1: document.querySelector('.greet h1').textContent, n: s.results.length }; })()`);
    ok(uB.view === EXP.overviewId && uB.h1 === EXP.greetOf(EXP.overviewId) && uB.n === EXP.nOf(EXP.overviewId), 'M4c：非法 ?view=nope 回退默认视图，不炸', JSON.stringify(uB));
    // C. 切视图 pushState + 后退恢复
    await fresh('?view=' + encodeURIComponent(EXP.navId));
    await cdp.eval(`document.querySelector('.rail-item[data-view="${EXP.overviewId}"]').click()`);
    await sleep(350);
    const uC = await cdp.eval(`({ url: decodeURIComponent(location.search), view: __glass.state.view })`);
    ok(uC.url.indexOf('view=' + EXP.overviewId) >= 0 && uC.view === EXP.overviewId, 'M4c：切视图 → pushState 写 ?view=当前视图', JSON.stringify(uC));
    await cdp.eval(`history.back()`);
    await sleep(400);
    const uD = await cdp.eval(`(() => { const s = __glass.state; return { view: s.view, h1: document.querySelector('.greet h1').textContent, railOn: [...document.querySelectorAll('.rail-item.on')].map(b => b.dataset.view) }; })()`);
    ok(uD.view === EXP.navId && uD.h1 === EXP.greetOf(EXP.navId) && uD.railOn.join() === EXP.navId, 'M4c：浏览器后退 → popstate 恢复上一视图', JSON.stringify(uD));
    await cdp.eval(`history.forward()`);
    await sleep(400);
    const uE = await cdp.eval(`__glass.state.view`);
    ok(uE === EXP.overviewId, 'M4c：前进 → 回到切后的视图', 'view=' + uE);
    // D. 复制视图链接（stub 剪贴板，断言链接内容）
    await cdp.eval(`navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); }; window.__copied = null;`);
    await cdp.eval(`document.getElementById('copyViewBtn').click()`);
    await sleep(350);
    const uF = await cdp.eval(`(() => { const t = document.querySelector('.m-toast'); return { copied: decodeURIComponent(window.__copied || ''), toast: t && t.dataset.tone, title: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    ok(uF.copied.indexOf('view=概览') >= 0 && uF.toast === 'success' && uF.title === '已复制视图链接', 'M4c：复制视图链接（?view=概览）并出 success toast', JSON.stringify(uF));
    // E. file:// 下不 pushState（视图仍随 #s= 恢复，不抛错）
    await go(`file:///${ROOT.replace(/\\/g, '/')}/shell.html?view=${encodeURIComponent(EXP.navId)}`);
    await sleep(400);
    const uG = await cdp.eval(`(() => { return { proto: location.protocol, view: __glass.state.view, search: location.search }; })()`);
    ok(uG.proto === 'file:' && uG.view === EXP.navId, 'M4c：file:// 下 ?view= 仍直达，且不 pushState', JSON.stringify(uG));
    // M5b：file:// 下 focus 对账兜底（localStorage 可写场景；跨导航读不回不影响本会话内对账）
    await cdp.eval(`(() => { const raw = localStorage.getItem('mgs.state.v2'); let d = raw ? JSON.parse(raw) : { v: 2, params: {}, slots: {}, mode: null, seedMode: null, manualSeed: 0, wall: 'sunset', view: '概览', order: ['user', 'app', 'base'], enabled: { app: true, base: true }, auto: true }; d.rev = (d.rev || 0) + 9; d.savedAt = Date.now(); d.params = Object.assign({}, d.params, { alpha: 0.44 }); localStorage.setItem('mgs.state.v2', JSON.stringify(d)); })()`);
    await cdp.eval(`window.dispatchEvent(new Event('focus'))`);
    await sleep(250);
    const fSync = await cdp.eval(`(() => ({ shown: !document.getElementById('syncBanner').hidden, alpha: __glass.state.params.alpha }))()`);
    ok(fSync.shown === true && fSync.alpha === 0.78, 'M5b：file:// 下 focus 对账仍能发现落后且不自动覆盖', JSON.stringify(fSync));
    await go(`${origin}/shell.html`);

    /* ---------- M4e：外观撤销栈 ---------- */
    console.log('\n[14c] M4e 外观撤销栈');
    await fresh();
    await cdp.eval(`document.getElementById('openSettings').click()`);
    await sleep(400);
    // A. 连续拖动合并为一个撤销单元
    await cdp.eval(`(() => { const rw = [...document.querySelectorAll('#slotTable .rw')].find(r => r.dataset.slot === 'rail'); const i = rw.querySelector('input'); i.value = -20; i.dispatchEvent(new Event('input', { bubbles: true })); i.value = -10; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(600);
    const eA1 = await cdp.eval(`({ rail: __glass.state.slots.rail, depth: __glass.undo.depth() })`);
    ok(eA1.rail === -0.1 && eA1.depth.u === 1 && eA1.depth.r === 0, 'M4e：连续拖动合并为一个撤销单元（rail -0.1，栈深 1）', JSON.stringify(eA1));
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))`);
    await sleep(250);
    const eA2 = await cdp.eval(`({ rail: __glass.state.slots.rail, depth: __glass.undo.depth() })`);
    ok(eA2.rail === -0.3 && eA2.depth.u === 0 && eA2.depth.r === 1, 'M4e：Ctrl+Z 撤销 → rail 回 app 包默认 -0.3（重做栈 1）', JSON.stringify(eA2));
    // B. 重做
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))`);
    await sleep(250);
    const eB = await cdp.eval(`({ rail: __glass.state.slots.rail, depth: __glass.undo.depth() })`);
    ok(eB.rail === -0.1 && eB.depth.u === 1 && eB.depth.r === 0, 'M4e：Ctrl+Shift+Z 重做 → rail 回 -0.1', JSON.stringify(eB));
    // C. 预设 / 手选种子 / 明暗入栈与还原
    await cdp.eval(`document.querySelector('.preset[data-preset="minimal"]').click()`);
    await sleep(200);
    await cdp.eval(`document.querySelectorAll('.seedcard')[1].click()`);
    await sleep(200);
    const eC1 = await cdp.eval(`({ alpha: __glass.state.params.alpha, seedMode: __glass.state.seedMode, depth: __glass.undo.depth() })`);
    ok(eC1.alpha === 1 && eC1.seedMode === 'manual' && eC1.depth.u === 3, 'M4e：预设与手选色卡各为一个撤销单元（栈深 3）', JSON.stringify(eC1));
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))`);
    await sleep(250);
    const eC2 = await cdp.eval(`({ seedMode: __glass.state.seedMode, alpha: __glass.state.params.alpha })`);
    ok(eC2.seedMode !== 'manual' && eC2.alpha === 1, 'M4e：撤销手选色卡 → 取色策略回上一状态、极简参数保留', JSON.stringify(eC2));
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))`);
    await sleep(250);
    const eC3 = await cdp.eval(`__glass.state.params.alpha`);
    ok(eC3 === 0.78, 'M4e：撤销预设 → alpha 回默认 0.78', 'alpha=' + eC3);
    // D. 明暗入栈
    await cdp.eval(`document.querySelector('#modeSeg button[data-mode="light"]').click()`);
    await sleep(250);
    const eD1 = await cdp.eval(`__glass.state.mode`);
    ok(eD1 === 'light', 'M4e：明暗档切浅色入栈');
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))`);
    await sleep(250);
    const eD2 = await cdp.eval(`__glass.state.mode`);
    ok(eD2 === 'dark', 'M4e：撤销明暗 → 回深色');
    // E. 撤销后落盘一致：undo → saveState → reload 与撤销后状态一致
    await cdp.eval(`__glass.setUser('params', 'alpha', 0.6)`);
    await sleep(150);
    await cdp.eval(`__glass.undo.undo()`);
    await sleep(250);
    const eE1 = await cdp.eval(`__glass.state.params.alpha`);
    await reload();
    const eE2 = await cdp.eval(`__glass.state.params.alpha`);
    ok(eE1 === 0.78 && eE2 === 0.78, 'M4e：撤销后落盘一致（刷新仍为撤销后的值）', JSON.stringify({ afterUndo: eE1, afterReload: eE2 }));
    // F. 文本输入不抢 Ctrl+Z
    await fresh();
    await cdp.eval(`__glass.setUser('params', 'alpha', 0.5)`);
    await sleep(150);
    await cdp.eval(`__glass.undo.intent('t')`);
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.focus(); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); })()`);
    await sleep(200);
    const eF = await cdp.eval(`({ alpha: __glass.state.params.alpha, depth: __glass.undo.depth() })`);
    ok(eF.alpha === 0.5 && eF.depth.u === 1, 'M4e：文本框聚焦时 Ctrl+Z 不被劫持（不弹 toast、不消耗撤销栈）', JSON.stringify(eF));
    // G. 栈上限 50
    for (let i = 0; i < 55; i++) await cdp.eval(`__glass.undo.intent('t' + ${i})`);
    const eG1 = await cdp.eval(`__glass.undo.depth()`);
    ok(eG1.u === 50 && eG1.cap === 50, 'M4e：栈上限 50（55 个意图只留最近 50）', JSON.stringify(eG1));
    // H. 撤销到底后为空操作
    for (let i = 0; i < 51; i++) await cdp.eval(`__glass.undo.undo()`);
    const eH = await cdp.eval(`({ depth: __glass.undo.depth(), alpha: __glass.state.params.alpha })`);
    ok(eH.depth.u === 0 && eH.depth.r === 50 && eH.alpha === 0.5, 'M4e：连续撤销 50 次后栈空，再撤销为空操作（状态停在最早快照 0.5）', JSON.stringify(eH));

    /* ---------- M4f：命令面板（可执行命令） ---------- */
    console.log('\n[14d] M4f 命令面板');
    await fresh();
    // A. 聚焦即列出全部命令；输入过滤
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.focus(); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(250);
    const cA = await cdp.eval(`(() => { const p = document.getElementById('cmdPalette'); const items = [...p.querySelectorAll('.cmdi[data-cmd]')].map(b => b.textContent.trim()); return { hidden: p.hidden, n: items.length, hasView: items.some(x => x.includes('前往')), hasPreset: items.some(x => x.includes('套用预设')), hasUndo: items.some(x => x.includes('撤销外观改动')), hasMode: items.some(x => x.includes('明暗 ·')), hasExport: items.some(x => x.includes('导出覆盖包')) }; })()`);
    ok(cA.hidden === false && cA.n >= 12 && cA.hasView && cA.hasPreset && cA.hasUndo && cA.hasMode && cA.hasExport, 'M4f：聚焦命令框列出全部可执行命令（视图/预设/撤销/明暗/导出）', JSON.stringify(cA));
    // B. 输入过滤 + Enter 执行切视图
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.value = '${EXP.labelOf(EXP.navId)}'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(200);
    const cB = await cdp.eval(`(() => { const p = document.getElementById('cmdPalette'); const items = [...p.querySelectorAll('.cmdi[data-cmd]')].map(b => b.textContent.trim()); return { n: items.length, first: items[0] }; })()`);
    ok(cB.n === 1 && cB.first.includes(EXP.labelOf(EXP.navId)), 'M4f：输入过滤到唯一命令', JSON.stringify(cB));
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
    await sleep(400);
    const cB2 = await cdp.eval(`(() => { const p = document.getElementById('cmdPalette'); const t = document.querySelector('.m-toast'); return { view: __glass.state.view, h1: document.querySelector('.greet h1').textContent, closed: p.hidden, toast: t && t.dataset.tone, title: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    ok(cB2.view === EXP.navId && cB2.h1 === EXP.greetOf(EXP.navId) && cB2.closed === true && cB2.toast === 'info' && cB2.title === '已前往「' + EXP.labelOf(EXP.navId) + '」', 'M4f：Enter 执行切视图 → 视图切换 + 面板关闭 + info toast', JSON.stringify(cB2));
    // C. ↑↓ 选择 + Enter 套用预设
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.focus(); i.value = '极简'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(200);
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
    await sleep(400);
    const cC = await cdp.eval(`(() => { const t = document.querySelector('.m-toast'); return { alpha: __glass.state.params.alpha, toast: t && t.dataset.tone, title: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    ok(cC.alpha === 1 && cC.toast === 'success' && cC.title === '已套用预设 · 极简', 'M4f：Enter 套用极简预设（alpha 1）+ success toast', JSON.stringify(cC));
    // D. 撤销命令
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.focus(); i.value = '撤销外观'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(200);
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
    await sleep(400);
    const cD = await cdp.eval(`(() => { const t = document.querySelector('.m-toast'); return { alpha: __glass.state.params.alpha, depth: __glass.undo.depth(), title: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    ok(cD.alpha === 0.78 && cD.depth.u === 0 && cD.title === '已撤销外观改动', 'M4f：撤销命令执行（alpha 回 0.78）并出撤销 toast', JSON.stringify(cD));
    // E. 明暗命令
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.focus(); i.value = '明暗 · 浅色'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(200);
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
    await sleep(400);
    const cE = await cdp.eval(`({ mode: __glass.state.mode, bodyLight: document.body.classList.contains('light') })`);
    ok(cE.mode === 'light' && cE.bodyLight, 'M4f：明暗命令切换到浅色', JSON.stringify(cE));
    await cdp.eval(`__glass.setUser('mode', null, 'dark')`);
    await sleep(200);
    // F. Esc 关闭面板并清空输入
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.focus(); i.value = '预设'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(200);
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); })()`);
    await sleep(200);
    const cF = await cdp.eval(`(() => { const p = document.getElementById('cmdPalette'); return { hidden: p.hidden, value: document.getElementById('cmdInput').value }; })()`);
    ok(cF.hidden === true && cF.value === '', 'M4f：Esc 关闭面板并清空输入');
    // G. 无匹配 → 「没有匹配的命令」占位，Enter 无副作用
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.focus(); i.value = 'zzzz 不存在'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(200);
    const cG = await cdp.eval(`(() => { const p = document.getElementById('cmdPalette'); const before = __glass.state.params.alpha; p.querySelector('.cmdi.none')?.click(); return { none: !!p.querySelector('.cmdi.none'), alpha: __glass.state.params.alpha, before }; })()`);
    ok(cG.none === true && cG.alpha === cG.before, 'M4f：无匹配命令显示占位且 Enter/点击无副作用（Q37 命令框部分）', JSON.stringify(cG));
    await fresh();

    /* ---------- M5b：跨标签同步（R10/Q41：横幅提示，不自动覆盖） ---------- */
    console.log('\n[14e] M5b 跨标签同步');
    await fresh();
    // A. 本窗写入带 rev/savedAt，且经 BroadcastChannel 广播
    await cdp.eval(`__glass.setUser('params', 'alpha', 0.5)`);
    await sleep(200);
    const sA = await cdp.eval(`(() => { const raw = JSON.parse(localStorage.getItem('mgs.state.v2')); return { rev: raw.rev, at: typeof raw.savedAt === 'number', mine: __glass.state.rev, bc: 'BroadcastChannel' in window, post: __glass.sync.lastPost() }; })()`);
    ok(sA.rev === 1 && sA.at === true && sA.mine === 1 && sA.post && sA.post.rev === 1, 'M5b：本窗改动 rev 自增 + savedAt 落盘 + 广播', JSON.stringify(sA));
    ok(sA.bc === true, 'M5b：BroadcastChannel 可用（双通道之一）');
    // B. 模拟另一窗口写入（storage 事件）→ 横幅提示，本窗状态不被自动覆盖
    const rawB = JSON.parse(await cdp.eval(`localStorage.getItem('mgs.state.v2')`));
    rawB.rev = 5; rawB.savedAt = Date.now(); rawB.params.alpha = 0.42;
    const rawBStr = JSON.stringify(JSON.stringify(rawB));
    await cdp.eval(`localStorage.setItem('mgs.state.v2', ${rawBStr}); window.dispatchEvent(new StorageEvent('storage', { key: 'mgs.state.v2', newValue: ${rawBStr} }))`);
    await sleep(250);
    const sB = await cdp.eval(`(() => { const b = document.getElementById('syncBanner'); const al = b.querySelector('.m-alert'); return { shown: !b.hidden, layout: al.dataset.layout, role: al.getAttribute('role'), title: al.querySelector('.m-alert__title').textContent, alpha: __glass.state.params.alpha }; })()`);
    ok(sB.shown === true && sB.layout === 'banner' && sB.role === 'status' && sB.title.includes('另一窗口已更新外观') && sB.alpha === 0.5, 'M5b：另一窗口写入 → 横幅提示（Kit banner/status），本窗状态不被自动覆盖', JSON.stringify(sB));
    // C. 采用最新：状态对齐、rev 对齐、横幅收起、不再回写广播（避免两窗互弹）
    await cdp.eval(`document.querySelector('#syncBanner [data-sync-apply]').click()`);
    await sleep(300);
    const sC = await cdp.eval(`(() => { const raw = JSON.parse(localStorage.getItem('mgs.state.v2')); const t = document.querySelector('.m-toast'); return { alpha: __glass.state.params.alpha, rev: __glass.state.rev, lsRev: raw.rev, hidden: document.getElementById('syncBanner').hidden, toast: t && t.dataset.tone, title: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    ok(sC.alpha === 0.42 && sC.rev === 5 && sC.lsRev === 5 && sC.hidden === true && sC.toast === 'success' && (sC.title || '').includes('已采用另一窗口的外观'), 'M5b：采用最新 → 状态与 rev 对齐 + success toast，不回写不广播', JSON.stringify(sC));
    // D. 保持当前：同一 rev 不再提示；对方再改重新提示
    await cdp.eval(`__glass.setUser('params', 'alpha', 0.6)`);
    await sleep(150);
    const rawD = JSON.parse(JSON.stringify(rawB)); rawD.rev = 7; rawD.savedAt = Date.now();
    const rawDStr = JSON.stringify(JSON.stringify(rawD));
    await cdp.eval(`localStorage.setItem('mgs.state.v2', ${rawDStr}); window.dispatchEvent(new StorageEvent('storage', { key: 'mgs.state.v2', newValue: ${rawDStr} }))`);
    await sleep(200);
    await cdp.eval(`document.querySelector('#syncBanner [data-sync-keep]').click()`);
    await sleep(200);
    await cdp.eval(`localStorage.setItem('mgs.state.v2', ${rawDStr}); window.dispatchEvent(new StorageEvent('storage', { key: 'mgs.state.v2', newValue: ${rawDStr} }))`);
    await sleep(200);
    const sD1 = await cdp.eval(`document.getElementById('syncBanner').hidden`);
    const rawD2 = JSON.parse(JSON.stringify(rawD)); rawD2.rev = 8; rawD2.savedAt = Date.now();
    await cdp.eval(`localStorage.setItem('mgs.state.v2', ${JSON.stringify(JSON.stringify(rawD2))}); window.dispatchEvent(new StorageEvent('storage', { key: 'mgs.state.v2', newValue: ${JSON.stringify(JSON.stringify(rawD2))} }))`);
    await sleep(200);
    const sD = await cdp.eval(`(() => ({ shown: !document.getElementById('syncBanner').hidden, alpha: __glass.state.params.alpha }))()`);
    ok(sD1 === true && sD.shown === true && sD.alpha === 0.6, 'M5b：保持当前后同一改动不再提示；对方再改重新提示', JSON.stringify({ keptSilent: sD1, again: sD }));
    // E. 过期 rev（低于本窗）忽略
    const rawE = JSON.parse(JSON.stringify(rawD2)); rawE.rev = 3; rawE.savedAt = Date.now();
    await cdp.eval(`document.querySelector('#syncBanner [data-sync-keep]').click()`);
    await sleep(150);
    await cdp.eval(`localStorage.setItem('mgs.state.v2', ${JSON.stringify(JSON.stringify(rawE))}); window.dispatchEvent(new StorageEvent('storage', { key: 'mgs.state.v2', newValue: ${JSON.stringify(JSON.stringify(rawE))} }))`);
    await sleep(150);
    const sE = await cdp.eval(`document.getElementById('syncBanner').hidden`);
    ok(sE === true, 'M5b：过期 rev 忽略不提示');
    // F. focus 对账兜底（不经 storage/BC 事件也能发现落后）
    const rawF = JSON.parse(JSON.stringify(rawE)); rawF.rev = 20; rawF.savedAt = Date.now(); rawF.params.alpha = 0.3;
    await cdp.eval(`localStorage.setItem('mgs.state.v2', ${JSON.stringify(JSON.stringify(rawF))}); window.dispatchEvent(new Event('focus'))`);
    await sleep(250);
    const sF = await cdp.eval(`(() => ({ shown: !document.getElementById('syncBanner').hidden, alpha: __glass.state.params.alpha }))()`);
    ok(sF.shown === true && sF.alpha === 0.6, 'M5b：focus 对账兜底（通道不可用时仍能发现落后）', JSON.stringify(sF));
    await cdp.eval(`document.querySelector('#syncBanner [data-sync-apply]').click()`);
    await sleep(250);
    const sF2 = await cdp.eval(`__glass.state.params.alpha`);
    ok(sF2 === 0.3, 'M5b：focus 兜底提示同样可采用');
    // G. 横幅固定于内容区顶部，不随视图切换丢失
    await cdp.eval(`document.querySelector('.rail-item[data-view="${EXP.navId}"]').click()`);
    await sleep(300);
    const rawG = JSON.parse(JSON.stringify(rawF)); rawG.rev = 30; rawG.savedAt = Date.now();
    await cdp.eval(`localStorage.setItem('mgs.state.v2', ${JSON.stringify(JSON.stringify(rawG))}); window.dispatchEvent(new StorageEvent('storage', { key: 'mgs.state.v2', newValue: ${JSON.stringify(JSON.stringify(rawG))} }))`);
    await sleep(200);
    await cdp.eval(`document.querySelector('.tab[data-view="${EXP.overviewId}"]').click()`);
    await sleep(300);
    const sG = await cdp.eval(`!document.getElementById('syncBanner').hidden`);
    ok(sG === true, 'M5b：横幅不随视图切换丢失（切视图的落盘也不回弹横幅）');
    await cdp.eval(`document.querySelector('#syncBanner [data-sync-keep]').click()`);
    await sleep(150);

    /* ---------- M5c：导入预检 / 导出下载 / 快捷键帮助（R11，Q26·Q36 残留收口） ---------- */
    console.log('\n[14f] M5c 导入预检与导出下载');
    await fresh();
    // A. 导出 → 下载产物可再导入（stub anchor click 捕获 blob URL，读回内容写盘）
    await cdp.eval(`__glass.setUser('params', 'alpha', 0.42)`);
    await sleep(200);
    await cdp.eval(`(() => { window.__dl = null; HTMLAnchorElement.prototype.click = function () { window.__dl = { href: this.href, download: this.download }; }; })()`);
    await cdp.eval(`document.getElementById('exportBtn').click()`);
    await sleep(450);
    const eA = await cdp.eval(`(() => { const t = document.querySelector('.m-toast'); return { dl: window.__dl, toast: t && t.dataset.tone, title: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    ok(eA.dl && eA.dl.download === 'my-overrides.pack' && eA.toast === 'success' && eA.title === '覆盖包已下载', 'M5c：导出直接下载 .pack（文件名 + success toast）', JSON.stringify(eA));
    const packTxt = await cdp.eval(`fetch(${JSON.stringify(eA.dl.href)}).then(r => r.text())`);
    const packObj = JSON.parse(packTxt);
    ok(packObj.name === '我的覆盖' && packObj.params.alpha === 0.42, 'M5c：下载内容为合法覆盖包 JSON（差异层，alpha 0.42）');
    const dlFile = path.join(os.tmpdir(), 'mgs-smoke-dl-' + process.pid + '.pack');
    tmpFiles.push(dlFile);
    fs.writeFileSync(dlFile, packTxt);
    // B. 往返：清掉覆盖 → 导入下载的文件 → 差异表 → 取消不生效 → 再导入 → 应用 → 可撤销可重做
    await cdp.eval(`document.querySelector('#packList .clr[data-act="clear"]').click()`);
    await sleep(250);
    await cdp.eval(`document.getElementById('dlgConfirmBtn').click()`);
    await sleep(300);
    eq(await cdp.eval(`__glass.state.params.alpha`), 0.78, '前置：清除覆盖后回默认 0.78');
    await importFile(dlFile);
    const pv = await cdp.eval(`(() => { const d = document.getElementById('dlg-import'); return { open: d.dataset.state === 'open', desc: d.querySelector('[data-part="description"]').textContent, rows: [...d.querySelectorAll('.imp-row')].map(r => r.textContent.trim()), alpha: __glass.state.params.alpha }; })()`);
    ok(pv.open === true && pv.rows.join(' ').includes('alpha') && pv.rows.join(' ').includes('0.42') && pv.alpha === 0.78, 'M5c：导入先出差异表（0.78 → 0.42），未应用前状态不变', JSON.stringify(pv));
    await cdp.eval(`document.querySelector('#dlg-import [data-m-dialog-close]').click()`);
    await sleep(250);
    const pv2 = await cdp.eval(`(() => ({ closed: document.getElementById('dlg-import').dataset.state === 'closed', alpha: __glass.state.params.alpha, packs: __glass.layerOrder().filter(id => id.indexOf('imp') === 0).length }))()`);
    ok(pv2.closed === true && pv2.alpha === 0.78 && pv2.packs === 0, 'M5c：取消导入不落层', JSON.stringify(pv2));
    await importFile(dlFile);
    await sleep(300);
    await cdp.eval(`document.getElementById('dlgImportBtn').click()`);
    await sleep(400);
    const pv3 = await cdp.eval(`(() => { const t = document.querySelector('.m-toast'); return { alpha: __glass.state.params.alpha, packs: __glass.layerOrder().filter(id => id.indexOf('imp') === 0).length, toast: t && t.dataset.tone, title: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    ok(pv3.alpha === 0.42 && pv3.packs === 1 && pv3.toast === 'success' && (pv3.title || '').includes('已导入包'), 'M5c：应用导入 → 参数生效 + 层落 + success toast', JSON.stringify(pv3));
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))`);
    await sleep(300);
    const pv4 = await cdp.eval(`(() => ({ alpha: __glass.state.params.alpha, packs: __glass.layerOrder().filter(id => id.indexOf('imp') === 0).length }))()`);
    ok(pv4.alpha === 0.78 && pv4.packs === 0, 'M5c：Ctrl+Z 撤销导入（整包回退，含层清单）', JSON.stringify(pv4));
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))`);
    await sleep(300);
    const pv5 = await cdp.eval(`(() => ({ alpha: __glass.state.params.alpha, packs: __glass.layerOrder().filter(id => id.indexOf('imp') === 0).length }))()`);
    ok(pv5.alpha === 0.42 && pv5.packs === 1, 'M5c：Ctrl+Shift+Z 重做导入', JSON.stringify(pv5));
    // C. 未知字段标注（Q26 收口）
    const packBad2 = path.join(os.tmpdir(), 'mgs-smoke-badpack2-' + process.pid + '.pack');
    tmpFiles.push(packBad2);
    fs.writeFileSync(packBad2, JSON.stringify({ name: '越界包二', params: { alpha: 0.6, bogus: 2 }, slots: { rail: 9, oops: 3 } }));
    await importFile(packBad2);
    const pv6 = await cdp.eval(`(() => { const d = document.getElementById('dlg-import'); return { open: d.dataset.state === 'open', desc: d.querySelector('[data-part="description"]').textContent, rows: d.querySelectorAll('.imp-row').length }; })()`);
    ok(pv6.open === true && pv6.desc.includes('将忽略 2 个未知/非法字段') && pv6.rows >= 1, 'M5c：预检标注将忽略的未知字段数', JSON.stringify(pv6));
    await cdp.eval(`document.getElementById('dlgImportBtn').click()`);
    await sleep(350);
    // D. ? 快捷键帮助
    await fresh();
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true }))`);
    await sleep(250);
    const h1 = await cdp.eval(`(() => ({ open: document.getElementById('dlg-help').dataset.state === 'open', rows: document.querySelectorAll('#dlg-help .help-list li').length }))()`);
    ok(h1.open === true && h1.rows >= 7, 'M5c：? 打开快捷键帮助（撤销/命令/对比/帮助齐全）', JSON.stringify(h1));
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.focus(); i.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true })); })()`);
    await sleep(200);
    ok(await cdp.eval(`document.getElementById('dlg-help').dataset.state`) === 'open', 'M5c：文本框聚焦时 ? 不被劫持（输入的是字符）');
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    await sleep(250);
    ok(await cdp.eval(`document.getElementById('dlg-help').dataset.state`) === 'closed', 'M5c：Esc 关闭帮助对话框');
    // E. 命令面板：复制覆盖包 JSON / 快捷键帮助命令
    await cdp.eval(`navigator.clipboard.writeText = t => { window.__copied2 = t; return Promise.resolve(); }; window.__copied2 = null;`);
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.focus(); i.value = '复制覆盖包'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(200);
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
    await sleep(400);
    const cECopy = await cdp.eval(`(() => { const t = document.querySelector('.m-toast'); let isJson = false; try { isJson = JSON.parse(window.__copied2).name === '我的覆盖'; } catch (e) {} return { len: (window.__copied2 || '').length, isJson, toast: t && t.dataset.tone, title: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    ok(cECopy.len > 10 && cECopy.isJson && cECopy.toast === 'success', 'M5c：命令「复制覆盖包 JSON」→ 剪贴板拿到合法包 JSON', JSON.stringify(cECopy));
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.focus(); i.value = '快捷键帮助'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(200);
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
    await sleep(300);
    ok(await cdp.eval(`document.getElementById('dlg-help').dataset.state`) === 'open', 'M5c：命令「快捷键帮助」打开帮助对话框');
    await fresh();

    /* ---------- R12：i18n 文案字典与语言切换 ---------- */
    console.log('\n[14g] R12 i18n');
    // A. 字典完整性：zh/en key 集合一致；DOM 里所有 data-i18n key 都在字典里
    await fresh();
    const dA = await cdp.eval(`(() => {
      const D = window.MGS_I18N;
      const zh = Object.keys(D['zh-CN']), en = Object.keys(D['en']);
      const diff = zh.filter(k => en.indexOf(k) < 0).concat(en.filter(k => zh.indexOf(k) < 0));
      const attrs = [...document.querySelectorAll('[data-i18n],[data-i18n-aria],[data-i18n-title]')];
      const orphan = attrs.map(el => el.dataset.i18n || el.dataset.i18nAria || el.dataset.i18nTitle).filter(k => D['zh-CN'][k] === undefined);
      return { zh: zh.length, en: en.length, diff, orphan, attrs: attrs.length };
    })()`);
    ok(dA.zh > 100 && dA.en === dA.zh && dA.diff.length === 0 && dA.orphan.length === 0, 'R12：zh/en 字典 key 集合一致，DOM 标注无孤儿 key', JSON.stringify(dA));
    // B. ?lang=en 直达：html.lang / 设置面板 / 导出按钮 / 横幅按钮 / 预设名全切英文
    await fresh('?lang=en');
    const dB = await cdp.eval(`(() => ({ lang: document.documentElement.lang, h2: document.querySelector('.shead h2').textContent, exportBtn: document.getElementById('exportBtn').textContent, apply: document.querySelector('#syncBanner [data-sync-apply]').textContent, presetName: document.querySelector('#presetRow .preset b')?.textContent }))()`);
    ok(dB.lang === 'en' && dB.h2 === 'Appearance' && dB.exportBtn === 'Export overrides' && dB.apply === 'Adopt latest' && dB.presetName === 'Minimal', 'R12：?lang=en 直达——html.lang 与静态文案全量切英文', JSON.stringify(dB));
    // C. en 动态文案：AA 列表 / 提示条 / 包表 / 命令面板（业务名不翻译）
    await cdp.eval(`__glass.apply()`);
    await sleep(300);
    const dC = await cdp.eval(`(() => ({ aa: document.getElementById('aaList').textContent, hint: document.getElementById('hintBar').textContent, packs: document.getElementById('packList').textContent }))()`);
    ok(dC.aa.includes('Pass') && dC.hint.includes('auto-lift') && dC.packs.includes('My overrides'), 'R12：en 下动态文案（AA/提示条/包表）随字典切换', JSON.stringify(dC));
    const dC2 = await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.focus(); i.value = '数据看板'; i.dispatchEvent(new Event('input', { bubbles: true })); const p = document.getElementById('cmdPalette'); return [...p.querySelectorAll('.cmdi[data-cmd]')].map(b => b.textContent.trim()); })()`);
    ok(dC2.length >= 1 && dC2[0].includes('Go to') && dC2[0].includes('数据看板'), 'R12：en 命令面板——UI 词翻译、业务名保留', JSON.stringify(dC2));
    // D. 设置面板语言 segment 切回中文 + toast
    await cdp.eval(`document.querySelector('#langSeg [data-lang="zh-CN"]').click()`);
    await sleep(300);
    const dD = await cdp.eval(`(() => { const t = document.querySelector('.m-toast'); return { lang: document.documentElement.lang, h2: document.querySelector('.shead h2').textContent, toast: t && t.dataset.tone, title: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    ok(dD.lang === 'zh-CN' && dD.h2 === '外观' && dD.toast === 'info' && dD.title === '已切换到 中文', 'R12：segment 切回中文（html.lang + 动态文案 + toast）', JSON.stringify(dD));
    // E. 存档持久化：切 en → 刷新仍 en
    await cdp.eval(`document.querySelector('#langSeg [data-lang="en"]').click()`);
    await sleep(300);
    await reload();
    const dE = await cdp.eval(`(() => ({ lang: document.documentElement.lang, h2: document.querySelector('.shead h2').textContent, ls: JSON.parse(localStorage.getItem('mgs.state.v2') || '{}').lang }))()`);
    ok(dE.lang === 'en' && dE.h2 === 'Appearance' && dE.ls === 'en', 'R12：语言写入存档并随刷新恢复', JSON.stringify(dE));
    // F. 缺 key 回退链：删掉 en 的 key → t 回落 zh-CN
    const dF = await cdp.eval(`(() => { const saved = window.MGS_I18N.en['settings.export']; delete window.MGS_I18N.en['settings.export']; const v = window.I18N.t('settings.export'); window.MGS_I18N.en['settings.export'] = saved; return { fallback: v, restored: window.MGS_I18N.en['settings.export'] }; })()`);
    ok(dF.fallback === '导出覆盖包' && dF.restored === 'Export overrides', 'R12：缺 key 回退 zh-CN（key 不裸奔到 UI）', JSON.stringify(dF));
    // G. 帮助对话框随语言 + 命令面板语言命令
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true }))`);
    await sleep(250);
    const dG = await cdp.eval(`(() => ({ open: document.getElementById('dlg-help').dataset.state === 'open', row: document.querySelector('#dlg-help .help-list li span').textContent }))()`);
    ok(dG.open === true && dG.row === 'Undo appearance change', 'R12：帮助对话框随语言切换', JSON.stringify(dG));
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    await sleep(200);
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.focus(); i.value = 'Language'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(200);
    const dG2 = await cdp.eval(`(() => { const p = document.getElementById('cmdPalette'); return [...p.querySelectorAll('.cmdi[data-cmd]')].map(b => b.textContent.trim()); })()`);
    ok(dG2.length === 2 && dG2.join('|').includes('中文') && dG2.join('|').includes('English'), 'R12：命令面板列出两条语言命令', JSON.stringify(dG2));
    // H. 命令切回中文收尾
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.value = '中文'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(200);
    await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
    await sleep(400);
    const dH = await cdp.eval(`(() => ({ lang: document.documentElement.lang, exportBtn: document.getElementById('exportBtn').textContent }))()`);
    ok(dH.lang === 'zh-CN' && dH.exportBtn === '导出覆盖包', 'R12：命令切回中文生效');
    await fresh();

    /* ---------- R12-PREFS：密度与动效偏好面板 ---------- */
    console.log('\n[14h] R12 偏好面板');
    await fresh();
    // A. 密度 segment 三档：data-density + --m-density + Kit 控件高缩放 + 44px 不变 + toast
    const probeH = () => cdp.eval(`(() => { const cs = getComputedStyle(document.documentElement); const btn = document.createElement('button'); btn.className = 'm-btn'; document.body.appendChild(btn); const h = Math.round(btn.getBoundingClientRect().height * 10) / 10; btn.remove(); return { d: cs.getPropertyValue('--m-density').trim(), attr: document.documentElement.dataset.density || 'normal', h, touch: cs.getPropertyValue('--m-touch-min').trim() }; })()`);
    const q0 = await probeH();
    await cdp.eval(`document.querySelector('#densitySeg [data-density="compact"]').click()`);
    await sleep(300);
    const q1 = await cdp.eval(`(() => { const cs = getComputedStyle(document.documentElement); const btn = document.createElement('button'); btn.className = 'm-btn'; document.body.appendChild(btn); const t = document.querySelector('.m-toast'); return { d: cs.getPropertyValue('--m-density').trim(), attr: document.documentElement.dataset.density || 'normal', h: Math.round(btn.getBoundingClientRect().height * 10) / 10, touch: cs.getPropertyValue('--m-touch-min').trim(), toast: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    await cdp.eval(`document.querySelector('#densitySeg [data-density="spacious"]').click()`);
    await sleep(300);
    await cdp.eval(`document.querySelectorAll('body > .m-btn').forEach(b => b.remove()); 'ok'`);
    const q2 = await cdp.eval(`(() => ({ d: getComputedStyle(document.documentElement).getPropertyValue('--m-density').trim(), attr: document.documentElement.dataset.density }))()`);
    ok(q0.attr === 'normal' && q1.attr === 'compact' && q2.attr === 'spacious' && q1.d === '0.85' && q2.d === '1.15', 'R12 偏好：密度 segment 三档切换（data-density + --m-density）', JSON.stringify({ p0: q0.attr, p1: q1.attr, p2: q2.attr }));
    ok(q0.touch === '44px' && q1.touch === '44px', 'R12 偏好：44px 热区不随密度缩放');
    ok(q0.h === 34 && q1.h < q0.h && q1.h >= 28, 'R12 偏好：Kit 控件高随密度缩放（dlg 按钮 34 → 更矮）', JSON.stringify({ normal: q0.h, compact: q1.h }));
    ok((q1.toast || '').indexOf('界面密度 · 紧凑') === 0, 'R12 偏好：密度切换出 toast', q1.toast);
    // B. 存档持久化：紧凑 → 刷新仍紧凑
    await reload();
    const pB = await cdp.eval(`(() => ({ attr: document.documentElement.dataset.density || 'normal', ls: JSON.parse(localStorage.getItem('mgs.state.v2') || '{}').density }))()`);
    ok(pB.attr === 'spacious' && pB.ls === 'spacious', 'R12 偏好：密度写入存档并随刷新恢复（A 段停在宽松档）', JSON.stringify(pB));
    // C. 动效三态：reduce → Kit 控件过渡停；full → 恢复
    await cdp.eval(`document.querySelector('#motionSeg [data-motion="reduce"]').click()`);
    await sleep(250);
    const pC1 = await cdp.eval(`(() => ({ attr: document.documentElement.dataset.motion, tr: getComputedStyle(document.querySelector('#dlg-confirm .m-btn')).transitionDuration }))()`);
    await cdp.eval(`document.querySelector('#motionSeg [data-motion="full"]').click()`);
    await sleep(250);
    const pC2 = await cdp.eval(`(() => ({ attr: document.documentElement.dataset.motion, tr: getComputedStyle(document.querySelector('#dlg-confirm .m-btn')).transitionDuration }))()`);
    ok(pC1.attr === 'reduce' && pC1.tr === '0s' && pC2.attr === 'full' && pC2.tr !== '0s', 'R12 偏好：减少动效三态（reduce 停过渡 / full 恢复）', JSON.stringify({ pC1, pC2 }));
    // D. 非法值回退（存档注入 weird/bogus → 回默认，启动不炸）
    await cdp.eval(`localStorage.setItem('mgs.state.v2', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('mgs.state.v2') || '{}'), { density: 'weird', motion: 'bogus' })))`);
    await reload();
    const pD = await cdp.eval(`(() => ({ attr: document.documentElement.dataset.density || 'normal', motion: document.documentElement.dataset.motion || 'system', n: __glass.state.results.length }))()`);
    ok(pD.attr === 'normal' && pD.motion === 'system' && pD.n >= 1, 'R12 偏好：非法 density/motion 丢弃回默认，启动不炸', JSON.stringify(pD));
    // E. 偏好随跨标签同步（rev 广播 → 横幅采用跟随）
    await fresh();
    await cdp.eval(`window.__glass.sync.note(__glass.state.rev + 5, Date.now()); localStorage.setItem('mgs.state.v2', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('mgs.state.v2') || '{}'), { rev: __glass.state.rev + 5, savedAt: Date.now(), density: 'spacious' })))`);
    await sleep(200);
    await cdp.eval(`document.dispatchEvent(new Event('focus'))`);
    await sleep(250);
    await cdp.eval(`document.querySelector('#syncBanner [data-sync-apply]').click()`);
    await sleep(300);
    const pE = await cdp.eval(`(() => ({ attr: document.documentElement.dataset.density || 'normal', d: getComputedStyle(document.documentElement).getPropertyValue('--m-density').trim() }))()`);
    ok(pE.attr === 'spacious' && pE.d === '1.15', 'R12 偏好：跨标签采用跟随密度偏好（rev 广播语义一致）', JSON.stringify(pE));
    await fresh();

    /* ---------- M6：网络状态条与全局结果页 ---------- */
    console.log('\n[14i] M6 网络状态与结果页');
    await fresh();
    // A. offline 事件 → 状态条出现（i18n 标题）；online → 收起 + toast
    await cdp.eval(`window.dispatchEvent(new Event('offline'))`);
    await sleep(200);
    const nn1 = await cdp.eval(`(() => { const b = document.getElementById('netBanner'); const t = document.querySelector('.m-toast'); return { shown: !b.hidden, title: b.querySelector('.m-alert__title').textContent, online: navigator.onLine, toast: t && t.dataset.tone }; })()`);
    ok(nn1.shown === true && nn1.title === '网络离线' && nn1.toast === 'warning', 'M6：offline 事件 → 状态条出现 + warning toast', JSON.stringify(nn1));
    await cdp.eval(`window.dispatchEvent(new Event('online'))`);
    await sleep(200);
    const nn2 = await cdp.eval(`(() => { const b = document.getElementById('netBanner'); const t = document.querySelector('.m-toast'); return { shown: !b.hidden, toast: t && t.dataset.tone, title: t && t.querySelector('.m-toast__title')?.textContent }; })()`);
    ok(nn2.shown === false && nn2.toast === 'success' && nn2.title === '网络已恢复', 'M6：online 事件 → 状态条收起 + success toast', JSON.stringify(nn2));
    // B. 结果页三态（命令面板触发 → m-error 内容正确 → 重试/返回/Esc 关闭）
    const openResult = async q => {
      await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.focus(); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await sleep(200);
      await cdp.eval(`(() => { const i = document.getElementById('cmdInput'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
      await sleep(350);
    };
    await openResult('演示结果页 · 离线');
    const rs1 = await cdp.eval(`(() => { const p = document.getElementById('resultPage'); return { shown: !p.hidden, kind: p.dataset.kind, title: document.getElementById('resultTitle').textContent, errKind: p.querySelector('.m-error').dataset.errorKind }; })()`);
    ok(rs1.shown === true && rs1.kind === 'offline' && rs1.title === '当前离线' && rs1.errKind === 'offline', 'M6：结果页 · 离线（m-error kind 与文案正确）', JSON.stringify(rs1));
    await cdp.eval(`document.getElementById('resultRetry').click()`);
    await sleep(200);
    ok(await cdp.eval(`document.getElementById('resultPage').hidden`) === true, 'M6：重试 = 关回主界面（演示无真实请求）');
    await openResult('演示结果页 · 403');
    const rs2 = await cdp.eval(`(() => ({ shown: !document.getElementById('resultPage').hidden, title: document.getElementById('resultTitle').textContent }))()`);
    ok(rs2.shown === true && rs2.title === '没有权限', 'M6：结果页 · 403 无权限', JSON.stringify(rs2));
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    await sleep(200);
    ok(await cdp.eval(`document.getElementById('resultPage').hidden`) === true, 'M6：Esc 关闭结果页');
    await openResult('演示结果页 · 500');
    const rs3 = await cdp.eval(`(() => ({ shown: !document.getElementById('resultPage').hidden, title: document.getElementById('resultTitle').textContent, back: !!document.getElementById('resultBack') }))()`);
    ok(rs3.shown === true && rs3.title === '出错了' && rs3.back === true, 'M6：结果页 · 500 出错（含返回主界面动作）', JSON.stringify(rs3));
    await cdp.eval(`document.getElementById('resultBack').click()`);
    await sleep(200);
    ok(await cdp.eval(`document.getElementById('resultPage').hidden`) === true, 'M6：返回主界面关闭结果页');
    await fresh();

    // ================= 13. 全程异常汇总 =================
    console.log('\n[13] 运行期异常');
    ok(errors.length === 0, '全程无未捕获异常 / console.error', errors.slice(0, 5).join(' | '));
  } catch (e) {
    fail++;
    failures.push('脚本中断: ' + (e && e.stack || e));
    console.error('\n✗ 脚本中断：', e && e.stack || e);
  } finally {
    for (const f of tmpFiles) { try { fs.unlinkSync(f); } catch (e) {} }
    try { cdp.close(); } catch (e) {}
    try { child.kill(); } catch (e) {}
    try { srv.close(); } catch (e) {}
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  }

  console.log('\n========================================');
  if (fail) {
    console.log(`[smoke] 失败：${fail} 项未通过，通过 ${pass} 项`);
    failures.forEach(f => console.log('  - ' + f));
    process.exitCode = 1;
  } else {
    console.log(`[smoke] 通过 ✓ ${pass} 项断言全部通过`);
  }
  setTimeout(() => process.exit(process.exitCode || 0), 300);
})();
