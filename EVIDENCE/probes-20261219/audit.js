// 隐式不变量 / 硬编码 / 交互联动 审计探针（只读，不改项目）
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = 'C:/Users/x2891/WorkBuddy/2026-11-17-13-27-25/monet-glass-shell';
const { launch, sleep, startServer } = require(path.join(ROOT, 'test/cdp.js'));

const OUT = {};
const SHOT = path.join(__dirname, 'audit-shots');
fs.mkdirSync(SHOT, { recursive: true });

(async () => {
  const { srv, port } = await startServer(ROOT);
  const origin = `http://127.0.0.1:${port}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mgs-audit-'));
  const { child, cdp } = await launch(9310 + (process.pid % 300), profile, { w: 1440, h: 900 });
  const errors = [];
  cdp.on(m => {
    if (m.method === 'Runtime.exceptionThrown') errors.push({ k: 'EXC', t: (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split('\n')[0] });
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push({ k: 'CONSOLE', t: m.params.args.map(a => a.value || a.description).join(' ') });
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/favicon/.test(m.params.entry.url || '')) errors.push({ k: 'LOG', t: m.params.entry.text });
  });
  const ev = async x => cdp.eval(x);

  async function nav(url, readyMs = 1600) {
    cdp.events.length = 0;
    try { await cdp.send('Page.navigate', { url }); await cdp.waitEvent('Page.loadEventFired', 8000); } catch (e) { return false; }
    await sleep(150);
    for (let t = 0; t < readyMs; t += 60) {
      const r = await ev(`!!(window.__glass && document.querySelectorAll('#modGrid .card').length && __glass.state.results.length)`).catch(() => false);
      if (r) { await sleep(200); return true; }
      await sleep(60);
    }
    return false;
  }
  async function reloadSoft() {
    cdp.events.length = 0;
    await cdp.send('Page.reload');
    try { await cdp.waitEvent('Page.loadEventFired', 8000); } catch (e) {}
    await sleep(1200);
    return await ev(`!!(window.__glass && __glass.state && __glass.state.results && __glass.state.results.length)`).catch(() => false);
  }
  async function fresh(q = '') {
    errors.length = 0;
    await nav(`${origin}/shell.html`);
    await ev(`localStorage.removeItem('mgs.state.v1'); try { history.replaceState(null, '', location.pathname); } catch(e) {}`).catch(() => {});
    const ok = await nav(`${origin}/shell.html${q}`);
    return ok;
  }
  async function shot(name) { await cdp.screenshot(path.join(SHOT, name + '.png')); }
  async function importFile(file) {
    const doc = await cdp.send('DOM.getDocument', { depth: 0 });
    const node = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#packIn' });
    await cdp.send('DOM.setFileInputFiles', { files: [file], nodeId: node.nodeId });
    await sleep(600);
  }
  const tmpFiles = [];

  // ---------- A. URL 参数校验 ----------
  OUT.A_url = {};
  for (const q of ['?wall=nope', '?a=abc', '?blur=abc', '?r=abc', '?mode=bogus', '?shadow=5', '?auto=abc', '?a=150', '?a=-5']) {
    await fresh();
    errors.length = 0;
    const ready = await nav(`${origin}/shell.html${q}`);
    const info = await ev(`(() => { try {
      const s = __glass.state;
      return { params: s.params, mode: s.mode, n: s.results ? s.results.length : null, bad: s.results ? s.results.filter(r=>!r.ok).length : null,
        alphaShown: (document.getElementById('vAlpha')||{}).textContent, blurShown: (document.getElementById('vBlur')||{}).textContent,
        shadowShown: (document.getElementById('vShadow')||{}).textContent,
        body: document.body.className, cards: document.querySelectorAll('#modGrid .card').length,
        hint: (document.getElementById('hintBar')||{}).textContent };
    } catch (e) { return { evalErr: String(e.message) }; } })()`).catch(e => ({ evalFail: String(e.message) }));
    OUT.A_url[q] = { ready, errors: errors.splice(0).map(e => e.t), info };
    await shot('A' + q.replace(/[^a-z0-9]/gi, '_'));
  }

  // ---------- B. 浮层阴影滑杆是否有效 ----------
  await fresh();
  OUT.B_shadow = await ev(`(() => {
    const snap = () => [...document.querySelectorAll('*')].map(el => getComputedStyle(el).boxShadow);
    __glass.setUser('params','shadow',0); const s0 = snap(); const v0 = document.getElementById('vShadow').textContent;
    __glass.setUser('params','shadow',2); const s2 = snap(); const v2 = document.getElementById('vShadow').textContent;
    __glass.setUser('params','shadow',1); const s1 = snap(); const v1 = document.getElementById('vShadow').textContent;
    const diff = (a,b) => a.filter((x,i)=>x!==b[i]).length;
    return { labels: [v0,v1,v2], rootShadow: getComputedStyle(document.documentElement).getPropertyValue('--shadow').trim(),
      changed_0_to_2: diff(s0,s2), changed_0_to_1: diff(s0,s1), total: s0.length,
      sampleShadows: [...new Set(s2)].slice(0,5) };
  })()`);

  // ---------- C. 圆角滑杆覆盖范围 ----------
  await fresh();
  OUT.C_radius = await ev(`(() => {
    const els = [...document.querySelectorAll('*')];
    const snapR = () => els.map(el => getComputedStyle(el).borderTopLeftRadius);
    __glass.setUser('params','radius',0); const r0 = snapR();
    __glass.setUser('params','radius',2); const r2 = snapR();
    const changed = [], unchangedKey = [];
    els.forEach((el,i)=>{ if(r0[i]!==r2[i]) changed.push(el.className||el.tagName); });
    const watch = ['.card','.cmd','.recent','.tab','.rail-item','.btn','.preset','.slot','.slots .rw','.pcard','.mini','.mcard','.seedcard','.wbtn','.snav-item','.pack','.seedcard .bars','.avatar','.brand'];
    const watchRes = {};
    for(const sel of watch){ const el=document.querySelector(sel); if(!el) continue; const changedEl = els.indexOf(el)>=0 && r0[els.indexOf(el)]!==r2[els.indexOf(el)]; watchRes[sel] = { changed: changedEl, r0: getComputedStyle && null }; }
    for(const sel of watch){ const el=document.querySelector(sel); if(!el) continue; const i=els.indexOf(el); watchRes[sel]={ changed:r0[i]!==r2[i], r0:r0[i], r1:null, r2:r2[i] }; }
    __glass.setUser('params','radius',1);
    for(const sel of watch){ const el=document.querySelector(sel); if(!el) continue; const i=els.indexOf(el); watchRes[sel].r1=getComputedStyle(el).borderTopLeftRadius; }
    return { totalEls: els.length, changedCount: changed.length, changedList: [...new Set(changed)].slice(0,30), watchRes, rLg: getComputedStyle(document.documentElement).getPropertyValue('--r-lg') };
  })()`);

  // ---------- D. 手选种子后的分段控件 / 换壁纸后的联动 ----------
  await fresh();
  await ev(`document.getElementById('openSettings').click()`);
  await sleep(350);
  const d1 = await ev(`(() => { document.querySelectorAll('.seedcard')[1].click(); return 1; })()`);
  await sleep(300);
  await ev(`document.querySelector('.sbody').scrollTop = 99999`);
  await sleep(200);
  OUT.D_manualSeg = await ev(`(() => {
    const seg = document.getElementById('seedSeg'); const ind = seg.querySelector('.ind');
    const sb = seg.getBoundingClientRect(), ib = ind.getBoundingClientRect();
    return { seedMode: __glass.state.seedMode, manualSeed: __glass.state.manualSeed,
      btnsOn: [...seg.querySelectorAll('button')].map(b => b.dataset.seed + ':' + b.classList.contains('on')),
      indTransform: ind.style.transform, indLeftRel: Math.round(ib.left - sb.left), indW: Math.round(ib.width), segW: Math.round(sb.width),
      seedGridOn: [...document.querySelectorAll('.seedcard')].map(c => c.classList.contains('on')),
      seedHex: document.getElementById('seedHex').textContent };
  })()`);
  await shot('D1-manual-seed-seg');
  const d2 = await ev(`(() => { document.querySelector('.wbtn[data-wall="sea"]').click(); return 1; })()`);
  await sleep(350);
  OUT.D_afterWall = await ev(`(() => {
    const seg = document.getElementById('seedSeg'); const ind = seg.querySelector('.ind');
    return { seedMode: __glass.state.seedMode, manualSeed: __glass.state.manualSeed,
      btnsOn: [...seg.querySelectorAll('button')].map(b => b.dataset.seed + ':' + b.classList.contains('on')),
      indTransform: ind.style.transform, seedGridOn: [...document.querySelectorAll('.seedcard')].map(c => c.classList.contains('on')),
      seedHex: document.getElementById('seedHex').textContent };
  })()`);
  await shot('D2-after-wall-manual-reset');

  // ---------- E. 预设高亮是否忽略 shadow ----------
  await fresh();
  await ev(`document.getElementById('openSettings').click()`);
  await sleep(300);
  OUT.E_preset = await ev(`(() => {
    document.querySelector('.preset[data-preset="minimal"]').click();
    __glass.setUser('params','shadow',2);
    const res = {};
    res.afterMinimalShadow2 = {
      presetOn: [...document.querySelectorAll('.preset.on')].map(p => p.dataset.preset),
      vShadow: document.getElementById('vShadow').textContent,
      params: __glass.state.params,
      cssShadowVar: getComputedStyle(document.documentElement).getPropertyValue('--shadow').trim()
    };
    return res;
  })()`);
  await ev(`document.querySelector('.preset[data-preset="balanced"]').click()`);
  await sleep(150);
  await ev(`__glass.setUser('params','shadow',0)`);
  OUT.E_preset.afterBalancedShadow0 = await ev(`({ presetOn: [...document.querySelectorAll('.preset.on')].map(p => p.dataset.preset), vShadow: document.getElementById('vShadow').textContent, params: __glass.state.params })`);

  // ---------- F. 命令框过滤 × resize / 切视图 ----------
  await fresh();
  OUT.F_filter = {};
  OUT.F_filter.before = await ev(`({ results: __glass.state.results.length, aaRows: document.querySelectorAll('#aaList .r').length })`);
  await ev(`(() => { const i = document.getElementById('cmdInput'); i.value = '数据'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  OUT.F_filter.afterFilter = await ev(`({ visibleCards: [...document.querySelectorAll('#modGrid .card')].filter(c => c.style.display !== 'none').length, results: __glass.state.results.length, aaRows: document.querySelectorAll('#aaList .r').length })`);
  await ev(`window.dispatchEvent(new Event('resize'))`);
  await sleep(400);
  OUT.F_filter.afterFilterResize = await ev(`({ results: __glass.state.results.length, aaRows: document.querySelectorAll('#aaList .r').length, names: __glass.state.results.map(r => r.name) })`);
  await ev(`(() => { const i = document.getElementById('cmdInput'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  OUT.F_filter.afterClear = await ev(`({ visibleCards: [...document.querySelectorAll('#modGrid .card')].filter(c => c.style.display !== 'none').length, results: __glass.state.results.length, aaRows: document.querySelectorAll('#aaList .r').length })`);
  await ev(`document.querySelector('.tab[data-view="数据"]').click()`);
  await sleep(200);
  await ev(`(() => { const i = document.getElementById('cmdInput'); i.value = '数据'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const fvis1 = await ev(`[...document.querySelectorAll('#modGrid .card')].filter(c => c.style.display !== 'none').length`);
  await ev(`document.querySelector('.tab[data-view="素材"]').click()`);
  await sleep(200);
  OUT.F_filter.afterViewSwitch = await ev(`({ inputValue: document.getElementById('cmdInput').value, visibleCards: [...document.querySelectorAll('#modGrid .card')].filter(c => c.style.display !== 'none').length, totalCards: document.querySelectorAll('#modGrid .card').length, cardNames: [...document.querySelectorAll('#modGrid .card')].map(c=>c.dataset.name), hadFilteredBefore: ${fvis1} })`);

  // ---------- G. 设置页打开时 Ctrl+K / 键盘可达 ----------
  await fresh();
  await ev(`document.getElementById('openSettings').click()`);
  await sleep(350);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', modifiers: 2, windowsVirtualKeyCode: 75 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', modifiers: 2, windowsVirtualKeyCode: 75 });
  await sleep(200);
  OUT.G_keys = await ev(`(() => {
    const ae = document.activeElement;
    const settings = document.getElementById('settings');
    const focusables = sel => [...document.querySelectorAll(sel)].filter(el => {
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.disabled && el.tabIndex >= 0;
    });
    const shellFocus = focusables('button, input, select, textarea, a[href], [tabindex]').filter(el => !settings.contains(el) && el.id !== 'settings');
    return { activeId: ae && ae.id, activeTag: ae && ae.tagName, settingsHidden: settings.hidden,
      backgroundFocusableCount: shellFocus.length, backgroundFocusableIds: shellFocus.slice(0, 8).map(e => e.id || e.className),
      recentRowTabIndex: document.querySelector('.recent .row').tabIndex, recentRowRole: document.querySelector('.recent .row').getAttribute('role'),
      uploadLabelTabIndex: document.querySelector('.wbtn.upload') ? document.querySelector('.wbtn.upload').tabIndex : null,
      uploadInputHidden: document.getElementById('fileIn') ? document.getElementById('fileIn').hidden : null };
  })()`);

  // ---------- H. 层顺序拖拽后可逆/破坏 user 顶层 ----------
  await fresh();
  await ev(`__glass.setUser('params','alpha',0.5)`);
  const h1 = await ev(`({ alpha: __glass.state.params.alpha, userCount: Object.keys(__glass.peek().user.params).length })`);
  await ev(`__glass.reorder('base', 0)`);
  await sleep(250);
  OUT.H_reorder = await ev(`(() => ({
    before: ${JSON.stringify(h1)},
    order: __glass.layerOrder(), alpha: __glass.state.params.alpha,
    userStillHasAlpha: __glass.peek().user.params.alpha,
    covers: [...document.querySelectorAll('#coverList .cover')].map(c => c.querySelector('.mono').textContent + '<-' + c.querySelector('.src').textContent),
    packs: [...document.querySelectorAll('#packList .pack')].map(p => p.dataset.layer + ':' + (p.classList.contains('on') ? 'on' : 'dim'))
  }))()`);

  // ---------- I. 导入非法枚举/越界包 ----------
  await fresh();
  const badPack = path.join(os.tmpdir(), 'mgs-audit-bad-' + process.pid + '.pack');
  tmpFiles.push(badPack);
  fs.writeFileSync(badPack, JSON.stringify({
    version: '.2', name: '坏包', mode: 'weird', seedMode: 'weird',
    params: { alpha: 0.7, shadow: 1.5, blur: 'abc', radius: -3, unknownParam: 9 },
    slots: { rail: 9, card: -0.2, bogus: 5 }
  }));
  await importFile(badPack);
  await ev(`document.getElementById('openSettings').click()`);
  await sleep(350);
  OUT.I_badPack = await ev(`(() => {
    const s = __glass.state;
    const seg = id => { const el = document.getElementById(id); const ind = el.querySelector('.ind'); return { btnsOn: [...el.querySelectorAll('button')].map(b => (b.dataset.mode || b.dataset.seed) + ':' + b.classList.contains('on')), indTransform: ind ? ind.style.transform : null }; };
    const railRow = [...document.querySelectorAll('#slotTable .rw')].find(r => r.dataset.slot === 'rail');
    const railInp = railRow.querySelector('input');
    return { state: { mode: s.mode, seedMode: s.seedMode, params: s.params, slots: s.slots },
      vShadow: document.getElementById('vShadow').textContent,
      rootShadow: getComputedStyle(document.documentElement).getPropertyValue('--shadow').trim(),
      modeSeg: seg('modeSeg'), seedSeg: seg('seedSeg'),
      railSlider: { value: railInp.value, min: railInp.min, actual: s.slots.rail, shown: railRow.querySelector('.val').textContent },
      bodyClass: document.body.className,
      packs: [...document.querySelectorAll('#packList .pack')].map(p => p.querySelector('.nm').textContent) };
  })()`);
  await shot('I-bad-pack-settings');
  await ev(`document.getElementById('closeSettings').click()`);
  await sleep(150);
  await shot('I-bad-pack-main');

  // ---------- J. 污染存档：启动是否崩溃 ----------
  await fresh();
  OUT.J_storage = {};
  // J1: wall 非法
  await ev(`localStorage.setItem('mgs.state.v1', JSON.stringify({ v: 1, params: {}, slots: {}, mode: null, seedMode: null, manualSeed: 0, order: ['user','app','base'], custom: [], enabled: { app: true, base: true }, auto: true, wall: 'nope', view: '概览' }))`);
  errors.length = 0;
  const j1ready = await reloadSoft();
  OUT.J_storage.badWall = { ready: j1ready, errors: errors.splice(0).map(e => e.t), body: await ev(`document.body.className`).catch(() => null), cards: await ev(`document.querySelectorAll('#modGrid .card').length`).catch(() => null), title: await ev(`document.title`).catch(() => null) };
  // J2: 数值类型错误 + 重复 order + 未知 view + 非法 mode/seedMode
  await fresh();
  await ev(`localStorage.setItem('mgs.state.v1', JSON.stringify({ v: 1, params: { alpha: 'abc', blur: 'x', shadow: 1.5 }, slots: { rail: 9, bogus: 3 }, mode: 'weird', seedMode: 'weird', manualSeed: 0, order: ['user','user','app','base','ghost'], custom: [{ id: 'impZ', name: '越界包', slots: { card: 9 }, params: { alpha: 'oops' } }], enabled: { app: true, base: true }, auto: true, wall: 'sunset', view: '不存在的视图' }))`);
  errors.length = 0;
  const j2ready = await reloadSoft();
  OUT.J_storage.poisoned = { ready: j2ready, errors: errors.splice(0).map(e => e.t), info: await ev(`(() => { try { const s = __glass.state; return { params: s.params, slots: s.slots, mode: s.mode, seedMode: s.seedMode, view: s.view, n: s.results.length, bad: s.results.filter(r=>!r.ok).length, body: document.body.className, hint: document.getElementById('hintBar').textContent, packs: [...document.querySelectorAll('#packList .pack')].map(p=>p.dataset.layer), dupOrder: __glass.layerOrder() }; } catch(e) { return { e: String(e.message) }; } })()`).catch(e => ({ evalFail: String(e.message) })) };
  await shot('J2-poisoned-storage');

  // ---------- K. 数据层非法形态 ----------
  await fresh();
  OUT.K_data = {};
  OUT.K_data.missingView = await ev(`(() => { try {
    __glass.setData({ product: 'X', nav: { rail: [{ id: 'x', icon: 'grid', title: 'X' }], tabs: [] }, views: {}, recent: [] });
    document.querySelector('.rail-item[data-view="x"]').click();
    return { h1: document.querySelector('.greet h1').textContent, date: document.querySelector('.date').textContent, cards: document.querySelectorAll('#modGrid .card').length, view: __glass.state.view, results: __glass.state.results.length };
  } catch (e) { return { thrown: String(e.message) }; } })()`);
  await fresh();
  OUT.K_data.badMods = await ev(`(() => { try {
    __glass.setData({ product: 'X', nav: { rail: [], tabs: [] }, views: { a: { greet: 'A', meta: 'm', mods: 'oops' } }, recent: [] });
    return { ok: true };
  } catch (e) { return { thrown: String(e.message), stack: String(e.stack).split('\\n').slice(0,2) }; } })()`);
  await fresh();
  OUT.K_data.emptyModsMini = await ev(`(() => { try {
    __glass.setData({ product: 'X', nav: { rail: [{ id: 'a', icon: 'grid', title: 'A' }], tabs: [] }, views: { a: { greet: 'A', meta: 'm', mods: [] } }, recent: [] });
    const mc = document.querySelector('.mini .mcard');
    return { miniCardBg: mc ? getComputedStyle(mc).backgroundColor : null, miniCardBorder: mc ? getComputedStyle(mc).borderTopColor : null, results: __glass.state.results.map(r=>r.name), recentDisplay: getComputedStyle(document.querySelector('.recent')).display };
  } catch (e) { return { thrown: String(e.message) }; } })()`);

  // ---------- L. 浅色档 aafoot 颜色 ----------
  await fresh('?mode=light');
  await ev(`document.getElementById('openSettings').click()`);
  await sleep(350);
  OUT.L_aafoot = await ev(`(() => {
    const f = document.getElementById('aaFoot'); const cs = getComputedStyle(f);
    const root = getComputedStyle(document.documentElement);
    const hex2rgb = h => { h = h.trim().replace('#',''); h = h.length===3 ? h.split('').map(c=>c+c).join('') : h; return { r: parseInt(h.slice(0,2),16), g: parseInt(h.slice(2,4),16), b: parseInt(h.slice(4,6),16) }; };
    const lum = c => { const l = v => { v/=255; return v<=0.04045? v/12.92 : Math.pow((v+0.055)/1.055,2.4); }; return 0.2126*l(c.r)+0.7152*l(c.g)+0.0722*l(c.b); };
    const cr = (a,b) => { const x=lum(a), y=lum(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
    const m = cs.color.match(/\\d+/g).map(Number);
    const warn = hex2rgb(root.getPropertyValue('--warn'));
    const bg = hex2rgb(root.getPropertyValue('--bg'));
    return { footColor: cs.color, footBg: cs.backgroundColor, warnVar: root.getPropertyValue('--warn').trim(), bgVar: root.getPropertyValue('--bg').trim(),
      contrastFootOnBg: +cr({r:m[0],g:m[1],b:m[2]}, bg).toFixed(2), contrastWarnOnBg: +cr(warn, bg).toFixed(2), footClass: f.className, text: f.textContent.slice(0,50) };
  })()`);
  await ev(`document.querySelector('.sbody').scrollTop = 99999`);
  await sleep(150);
  await shot('L-light-aafoot');

  // ---------- M. 状态扫描：DOM 与 S 的一致性（端点/混合档） ----------
  await fresh();
  OUT.M_sweep = await ev(`(() => {
    const fails = []; let n = 0;
    const modes = ['dark','light']; const alphas = [0,0.01,0.02,0.03,0.05,0.2,0.5,0.78,0.95,0.99,0.995,1];
    for (const mode of modes) {
      __glass.setUser('mode', null, mode);
      for (const a of alphas) for (const blur of [0, 24]) for (const auto of [true,false]) {
        __glass.setUser('params','alpha',a);
        __glass.setUser('params','blur',blur);
        if (__glass.state.auto !== auto) { const am=document.getElementById('autoMode'); am.checked=auto; am.dispatchEvent(new Event('change')); }
        n++;
        const s = __glass.state; const tag = mode+' a='+a+' blur='+blur+' auto='+auto;
        if (s.params.alpha !== a || s.params.blur !== blur) fails.push(tag+' params mismatch');
        const opaque = document.body.classList.contains('opaque'); if (opaque !== (a >= 0.995)) fails.push(tag+' opaque class');
        const bare = document.body.classList.contains('bare'); if (bare !== (blur < 1 || a < 0.02)) fails.push(tag+' bare class');
        const light = document.body.classList.contains('light'); if (light !== (mode === 'light')) fails.push(tag+' light class');
        const bareEls = document.querySelectorAll('.bare-el').length;
        const bareRes = s.results.filter(r => r.mode === 'bare').length;
        if (bareEls !== bareRes) fails.push(tag+' bareEls '+bareEls+' vs '+bareRes);
        for (const r of s.results) {
          if (r.mode === 'bare') { if (r.G !== null || r.alpha !== 0) fails.push(tag+' bare result G/alpha'); continue; }
          if (r.ok && r.ratio < 4.5 - 1e-9) fails.push(tag+' ok but ratio '+r.ratio);
          if (r.adjusted && (r.alpha > 1 + 1e-9 || Math.abs(r.alpha*20 - Math.round(r.alpha*20)) > 1e-9)) fails.push(tag+' lift alpha '+r.alpha);
        }
        // 至少存在某种模式的“混合档” (bare + glass) 情况记录下来
      }
    }
    // 混合档探测：alpha≈0.04 时 rail/list/card 的槽 alpha 是否 <0.02
    __glass.setUser('mode', null, 'dark'); __glass.setUser('params','blur',24); __glass.setUser('params','alpha',0.04);
    const mix = __glass.state.results.map(r => r.name.split(' ')[0] + ':' + r.mode + (r.adjusted?'/adj':''));
    return { cases: n, fails: fails.slice(0, 20), failCount: fails.length, mixAt004: mix, aaFootAt004: document.getElementById('aaFoot').textContent, hintAt004: document.getElementById('hintBar').textContent };
  })()`).catch(e => ({ err: String(e.message) }));

  // ---------- N. 上传壁纸与 wall 持久化 ----------
  await fresh();
  // 选 sea 墙 → 上传图 → 刷新，看壁纸回到哪
  await ev(`document.querySelector('.wbtn[data-wall="sea"]') && document.getElementById('openSettings').click()`);
  await sleep(250);
  await ev(`document.querySelector('.wbtn[data-wall="sea"]').click()`);
  await sleep(250);
  const n1 = await ev(`({ wall: __glass.peek() && JSON.parse(localStorage.getItem('mgs.state.v1')).wall })`);
  // 用 1x1 png dataURL 构造 File 传给 input
  await ev(`(() => {
    const c = document.createElement('canvas'); c.width = 4; c.height = 4; const g = c.getContext('2d'); g.fillStyle = '#33aa77'; g.fillRect(0,0,4,4);
    const b64 = c.toDataURL('image/png').split(',')[1]; const bin = atob(b64); const arr = new Uint8Array(bin.length); for (let i=0;i<bin.length;i++) arr[i]=bin.charCodeAt(i);
    const f = new File([arr], 't.png', { type: 'image/png' });
    const dt = new DataTransfer(); dt.items.add(f);
    const inp = document.getElementById('fileIn'); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(700);
  OUT.N_wall = await ev(`({ hasImg: !!__glass.state.wall, lsWall: JSON.parse(localStorage.getItem('mgs.state.v1')).wall, wbtnOn: [...document.querySelectorAll('.wbtn.on')].map(b=>b.dataset.wall) })`);
  // reload 用 DOM 无法直接重读图片，这里只看 localStorage.wall 为 null 时恢复逻辑
  await reloadSoft();
  OUT.N_wall.afterReload = await ev(`({ img: !!__glass.state.img, wallKey: __glass.state.wall, wbtnOn: [...document.querySelectorAll('.wbtn.on')].map(b=>b.dataset.wall), seedHex: (__glass.state.seed>>>0).toString(16) })`).catch(e => ({ e: String(e.message) }));

  // ---------- O. 测试套件对 demo 数据的硬编码 ----------
  const smokeSrc = fs.readFileSync(path.join(ROOT, 'test/smoke.js'), 'utf8');
  const demoHits = ['Monet Glass','下午好','周二 · 11 月 17 日','Q4 增长看板','概览,文档,数据,素材,自动化','数据:数据看板','搜索模块、项目，或输入命令','林,林'].filter(s => smokeSrc.includes(s));
  OUT.O_smokeCoupling = { demoStringsInSmoke: demoHits, count: demoHits.length, eq13Count: (smokeSrc.match(/13/g)||[]).length };

  // ---------- P. 死 CSS / 重复配置源 ----------
  const cssSrc = fs.readFileSync(path.join(ROOT, 'app.css'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  OUT.P_cfg = {
    dataAppSelectors: (cssSrc.match(/\[data-app\]/g) || []).length,
    hasWallpaperId: htmlSrc.includes('id="wallpaper"'),
    hasScrimId: htmlSrc.includes('id="scrim"'),
    hasCmdPh: /class="ph"/.test(htmlSrc),
    unusedVars: ['--drawer','--btn','--on-primary','--r-lg','--shadow','--accent-soft'].filter(v => !cssSrc.includes('var(' + v)),
    slotKeysInAppJs: ['SLOT_ROWS','surface.rail','surface.card','control.input','surface.list'].map(s => [s, appSrc.split(s).length - 1]),
    wallsColors: { WALLS: (appSrc.match(/stops:/g) || []).length, WG: (appSrc.match(/linear-gradient/g) || []).length }
  };

  console.log(JSON.stringify(OUT, null, 2));
  for (const f of tmpFiles) { try { fs.unlinkSync(f); } catch (e) {} }
  try { cdp.close(); child.kill(); srv.close(); } catch (e) {}
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
