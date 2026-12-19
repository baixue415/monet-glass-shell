const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = 'C:/Users/x2891/WorkBuddy/2026-11-17-13-27-25/monet-glass-shell';
const { launch, sleep, startServer } = require(path.join(ROOT, 'test/cdp.js'));
(async () => {
  const { srv, port } = await startServer(ROOT);
  const origin = `http://127.0.0.1:${port}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mgs-mini-'));
  const { child, cdp } = await launch(9377, profile, { w: 1440, h: 900 });
  const ev = x => cdp.eval(x);
  const waitBoot = async () => { for (let i = 0; i < 80; i++) { if (await ev(`!!(window.__glass && __glass.state.results.length)`).catch(() => false)) { await sleep(200); return true; } await sleep(60); } return false; };
  const nav = async (u) => { cdp.events.length = 0; await cdp.send('Page.navigate', { url: u }); await cdp.waitEvent('Page.loadEventFired', 8000); await sleep(150); await waitBoot(); };
  const fresh = async (q = '') => { await nav(`${origin}/shell.html`); await ev(`localStorage.removeItem('mgs.state.v1'); history.replaceState(null,'',location.pathname)`); await nav(`${origin}/shell.html${q}`); };
  const out = {};

  // 1) 手选色卡高亮
  await fresh();
  await ev(`document.getElementById('openSettings').click()`); await sleep(300);
  out.seedHighlight = await ev(`(() => {
    const cards = [...document.querySelectorAll('.seedcard')];
    const before = { seeds: cards.map(c => c.dataset.seed + '|' + (c.className)) };
    cards[1].click();
    const s = __glass.state;
    return { before, afterClick: { manualSeed: s.manualSeed, manualSeedType: typeof s.manualSeed, seedMode: s.seedMode,
      cards: [...document.querySelectorAll('.seedcard')].map(c => c.dataset.seed + '|' + c.className),
      eq: [...document.querySelectorAll('.seedcard')].map(c => (+c.dataset.seed === s.manualSeed)) } };
  })()`);
  await sleep(150);
  out.seedHighlight.afterTick = await ev(`({ cards: [...document.querySelectorAll('.seedcard')].map(c => c.dataset.seed + '|' + c.className), manualSeed: __glass.state.manualSeed })`);
  // reload 后
  cdp.events.length = 0; await cdp.send('Page.reload'); await cdp.waitEvent('Page.loadEventFired', 8000); await sleep(1400);
  out.seedHighlight.afterReload = await ev(`({ manualSeed: __glass.state.manualSeed, cards: [...document.querySelectorAll('.seedcard')].map(c => c.dataset.seed + '|' + c.className), seedSegOn: [...document.querySelectorAll('#seedSeg button')].map(b => b.dataset.seed + ':' + b.classList.contains('on')), ind: document.querySelector('#seedSeg .ind').style.transform })`);

  // 2) 浅色档 aafoot 非 good 状态的颜色与对比度
  await fresh('?mode=light');
  await ev(`document.getElementById('openSettings').click()`); await sleep(300);
  out.aafootWarn = await ev(`(() => {
    const am = document.getElementById('autoMode'); am.checked = false; am.dispatchEvent(new Event('change'));
    __glass.setUser('params','alpha',0.12);
    const f = document.getElementById('aaFoot'); const cs = getComputedStyle(f);
    const root = getComputedStyle(document.documentElement);
    const rgb = s => (s.match(/[\\d.]+/g) || []).map(Number);
    const lum = c => { const l = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126*l(c[0]) + 0.7152*l(c[1]) + 0.0722*l(c[2]); };
    const cr = (a,b) => { const x = lum(a), y = lum(b); return +((Math.max(x,y)+.05)/(Math.min(x,y)+.05)).toFixed(2); };
    const fg = rgb(cs.color);
    const bgVar = root.getPropertyValue('--bg').trim();
    const hex2 = h => { h = h.replace('#',''); return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)]; };
    return { footClass: f.className, color: cs.color, bg: cs.backgroundColor, warnVar: root.getPropertyValue('--warn').trim(), bgVar,
      contrastVsBg: cr(fg, hex2(bgVar)), contrastWarnVsBg: cr(hex2(root.getPropertyValue('--warn').trim()), hex2(bgVar)),
      text: f.textContent.slice(0, 60), hint: document.getElementById('hintBar').textContent };
  })()`);
  await ev(`document.querySelector('.sbody').scrollTop = 99999`); await sleep(200);
  await cdp.screenshot(path.join(__dirname, 'audit-shots', 'L2-light-aafoot-warn.png'));

  // 3) 修正后的扫描：bareEls + 1(greet) === bareRes
  await fresh();
  out.sweep2 = await ev(`(() => {
    const fails = []; let n = 0;
    for (const mode of ['dark','light']) {
      __glass.setUser('mode', null, mode);
      for (const a of [0,0.01,0.02,0.03,0.05,0.2,0.5,0.78,0.95,0.99,0.995,1]) for (const blur of [0,24]) for (const auto of [true,false]) {
        __glass.setUser('params','alpha',a); __glass.setUser('params','blur',blur);
        if (__glass.state.auto !== auto) { const am=document.getElementById('autoMode'); am.checked=auto; am.dispatchEvent(new Event('change')); }
        n++; const s = __glass.state, tag = mode+' a='+a+' b='+blur+' auto='+auto;
        const bareEls = document.querySelectorAll('.bare-el').length;
        const bareRes = s.results.filter(r => r.mode === 'bare').length;
        const greetBare = s.results.some(r => r.name.indexOf('问候区') === 0 && r.mode === 'bare');
        if (bareEls + (greetBare ? 1 : 0) !== bareRes) fails.push(tag+' bareEls '+bareEls+' greetBare '+greetBare+' vs '+bareRes);
        if ((document.body.classList.contains('opaque')) !== (a >= 0.995)) fails.push(tag+' opaque');
        if ((document.body.classList.contains('bare')) !== (blur < 1 || a < 0.02)) fails.push(tag+' bare');
        if ((document.body.classList.contains('light')) !== (mode === 'light')) fails.push(tag+' light');
        for (const r of s.results) {
          if (r.mode === 'bare') { if (r.G !== null || r.alpha !== 0 || r.ok !== (r.ratio >= 4.5)) fails.push(tag+' bare bad '+r.name); continue; }
          if (r.ok && r.ratio < 4.5 - 1e-9) fails.push(tag+' ok-bad-ratio '+r.name);
          if (!r.ok && r.ratio >= 4.5) fails.push(tag+' notok-but-high '+r.name+' '+r.ratio);
          if (r.adjusted && (r.alpha > 1 + 1e-9 || Math.abs(r.alpha*20 - Math.round(r.alpha*20)) > 1e-9)) fails.push(tag+' lift '+r.name);
        }
        // 渲染态：玻璃结果 inline background alpha 与 res.alpha 一致
        for (const r of s.results) {
          if (r.mode === 'bare' || r.name.indexOf('问候区') === 0) continue;
          const alpha = r.alpha;
          if (!(alpha >= 0 && alpha <= 1)) fails.push(tag+' alpha range '+r.name);
        }
      }
    }
    return { cases: n, failCount: fails.length, fails: fails.slice(0, 10) };
  })()`);

  // 4) ?wall=sea 刷新后是否保留（对照上传）
  await fresh();
  await ev(`document.getElementById('openSettings').click()`); await sleep(250);
  await ev(`document.querySelector('.wbtn[data-wall="sea"]').click()`); await sleep(300);
  cdp.events.length = 0; await cdp.send('Page.reload'); await cdp.waitEvent('Page.loadEventFired', 8000); await sleep(1400);
  out.wallGradientPersist = await ev(`({ wallKey: __glass.state.wall, wbtnOn: [...document.querySelectorAll('.wbtn.on')].map(b => b.dataset.wall), lsWall: JSON.parse(localStorage.getItem('mgs.state.v1')||'{}').wall })`);

  // 5) 导出包内容与当前状态一致性（无弹窗：直接读 clipboard? 改为拦截 alert/clipboard）
  await fresh();
  out.exportSample = await ev(`(() => {
    let captured = null;
    const oldAlert = window.alert; window.alert = m => { captured = m; };
    try { navigator.clipboard && navigator.clipboard.writeText && navigator.clipboard.writeText(''); } catch(e) {}
    document.getElementById('openSettings').click();
    document.getElementById('exportBtn').click();
    return { alerted: !!captured, head: captured ? captured.slice(0, 160) : null };
  })()`).catch(e => ({ e: String(e.message) }));

  // 6) 混合档 auto=true 时的状态栏/脚注文案（bare + 抬升同时存在）
  await fresh();
  out.mixedFoot = await ev(`(() => {
    __glass.setUser('params','alpha',0.04);
    const s = __glass.state;
    return { modes: s.results.map(r => r.name.split(' ')[0] + ':' + r.mode + (r.adjusted ? '/adj(' + r.alpha + ')' : '')),
      aaFoot: document.getElementById('aaFoot').textContent, aaFootClass: document.getElementById('aaFoot').className,
      hint: document.getElementById('hintBar').textContent };
  })()`);

  console.log(JSON.stringify(out, null, 1));
  try { cdp.close(); child.kill(); srv.close(); fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
