// v0.0.4 对齐缺口探针（只读）
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = 'C:/Users/x2891/WorkBuddy/2026-11-17-13-27-25/monet-glass-shell';
const { launch, sleep, startServer } = require(path.join(ROOT, 'test/cdp.js'));
(async () => {
  const { srv, port } = await startServer(ROOT);
  const origin = `http://127.0.0.1:${port}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mgs-gap-'));
  const { child, cdp } = await launch(9385, profile, { w: 1440, h: 900 });
  const ev = x => cdp.eval(x);
  const errors = [];
  cdp.on(m => { if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value || a.description).join(' ')); if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
  const nav = async (u) => { cdp.events.length = 0; await cdp.send('Page.navigate', { url: u }); await cdp.waitEvent('Page.loadEventFired', 8000); await sleep(1400); };
  const fresh = async () => { await nav(`${origin}/shell.html`); await ev(`localStorage.removeItem('mgs.state.v1'); history.replaceState(null,'',location.pathname)`); await nav(`${origin}/shell.html`); };
  const out = {};
  const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'app.css'), 'utf8');

  // 1) 过滤无结果：空态缺失
  await fresh();
  out.filterEmpty = await ev(`(() => {
    const i = document.getElementById('cmdInput'); i.value = 'zzz不存在'; i.dispatchEvent(new Event('input', { bubbles: true }));
    const cards = [...document.querySelectorAll('#modGrid .card')];
    const grid = document.getElementById('modGrid');
    const txt = document.querySelector('.main').innerText;
    return { visibleCards: cards.filter(c => c.style.display !== 'none').length, gridHeight: Math.round(grid.getBoundingClientRect().height),
      hasNoResultCopy: /无结果|没有找到|未找到|没有匹配/.test(txt), clearCta: !!document.querySelector('.main .empty, .main [data-act="clear-filter"]'),
      results: __glass.state.results.length, mainTextSample: txt.slice(0, 80) };
  })()`);

  // 2) 保存失败是否静默
  await fresh();
  out.saveFailure = await ev(`(() => {
    const origSet = Storage.prototype.setItem, origRep = history.replaceState;
    let alerts = 0; const oldAlert = window.alert; window.alert = () => { alerts++; };
    Storage.prototype.setItem = function(){ throw new DOMException('QuotaExceededError'); };
    history.replaceState = function(){ throw new Error('SecurityError'); };
    let thrown = null;
    try { __glass.setUser('params','alpha',0.42); } catch (e) { thrown = String(e.message); }
    const s = __glass.state;
    const hintTxt = document.getElementById('hintBar').textContent;
    const res = { thrown, stateAlpha: s.params.alpha, label: document.getElementById('vAlpha').textContent, alerts, hint: hintTxt,
      anyErrorUi: /失败|未保存|保存失败|错误/.test(document.body.innerText),
      hasToastNode: !!document.querySelector('.toast, [role=status], [aria-live]') };
    Storage.prototype.setItem = origSet; history.replaceState = origRep; window.alert = oldAlert;
    return res;
  })()`);

  // 3) 触控热区 / ARIA
  await fresh();
  await ev(`document.getElementById('openSettings').click()`); await sleep(300);
  out.a11y = await ev(`(() => {
    const all = [...document.querySelectorAll('button, input, label.wbtn.upload, .recent .row, .pack[data-layer]')];
    const visible = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const vis = all.filter(visible);
    const small = vis.filter(el => { const r = el.getBoundingClientRect(); return Math.min(r.width, r.height) < 44; });
    const smallBy = {};
    small.forEach(el => { const k = (el.className || el.tagName).toString().split(' ')[0] || el.tagName; smallBy[k] = (smallBy[k] || 0) + 1; });
    const ranges = [...document.querySelectorAll('input[type=range]')];
    const labels = [...document.querySelectorAll('label')];
    return {
      interactiveVisible: vis.length, under44: small.length, smallBy,
      rangeTotal: ranges.length, rangeWithLabelOrAria: ranges.filter(r => r.labels && r.labels.length || r.getAttribute('aria-label') || r.getAttribute('aria-labelledby')).length,
      ariaLiveCount: document.querySelectorAll('[aria-live]').length, roleCount: document.querySelectorAll('[role]').length,
      iconBtnsWithoutAriaLabel: [...document.querySelectorAll('button')].filter(b => !b.textContent.trim() && !b.getAttribute('aria-label') && !b.getAttribute('aria-labelledby')).map(b => b.className + '|title=' + (b.title || '')),
      labelCount: labels.length, htmlLang: document.documentElement.lang,
      settingsRole: document.getElementById('settings').getAttribute('role'), settingsAriaModal: document.getElementById('settings').getAttribute('aria-modal')
    };
  })()`);
  // esc / close restore focus?
  out.focusRestore = await ev(`(async () => {
    const open = document.getElementById('openSettings'); open.focus(); open.click();
    await new Promise(r => setTimeout(r, 200));
    const inside = !!document.activeElement && document.getElementById('settings').contains(document.activeElement);
    document.getElementById('closeSettings').click();
    await new Promise(r => setTimeout(r, 100));
    return { focusMovedInsideOnOpen: inside, activeAfterClose: document.activeElement && (document.activeElement.id || document.activeElement.className) };
  })()`);

  // 4) 反馈手段统计 / 无确认无撤销 / 原生 alert
  out.feedbackStatic = {
    alertCalls: (src.match(/alert\(/g) || []).length, confirmCalls: (src.match(/confirm\(/g) || []).length,
    toastOrLive: (src.match(/toast|aria-live|role="status"/gi) || []).length,
    undoOrHistory: (src.match(/undo|redo/gi) || []).length,
    storageListeners: (src.match(/addEventListener\(['"]storage['"]|BroadcastChannel/g) || []).length,
    copyStringsChinese: (src.match(/[\u4e00-\u9fff]/g) || []).length,
    reducedMotion: (css.match(/prefers-reduced-motion/g) || []).length,
    stateBlockOrEmpty: (css.match(/\.empty|state-block|skeleton/gi) || []).length
  };

  // 5) 视图状态可分享：URL 是否随 view 变化 / 历史回退
  await fresh();
  out.shareView = await ev(`(async () => {
    const before = location.href;
    document.querySelector('.tab[data-view="数据"]').click();
    await new Promise(r => setTimeout(r, 250));
    const afterClick = { href: location.href, view: __glass.state.view };
    // 模拟"复制链接开新窗口": 仅靠 URL 打开（已存 localStorage，所以改用清 storage 后打开同 URL 看 view 是否保留）
    localStorage.setItem('__probe_view', __glass.state.view);
    return { before, afterClick, urlChanged: location.href !== before, lsHasView: JSON.parse(localStorage.getItem('mgs.state.v1')).view };
  })()`);
  // file:// hash 大小（整个状态进 URL）
  await fresh();
  await ev(`__glass.setUser('params','alpha',0.42)`);
  out.lsPayloadSize = await ev(`localStorage.getItem('mgs.state.v1').length`);
  // 用模拟：将一份导入包（含长描述）放入 custom 后 saveState 会写进 hash；只算长度
  out.hashEstimate = await ev(`(() => { const ls = JSON.parse(localStorage.getItem('mgs.state.v1')); ls.custom = [{ id: 'imp1', name: '演示包', params: { alpha: 0.9, blur: 8 }, slots: { rail: -0.2, nav: 0.05, card: -0.03, list: -0.08 } }]; ls.order = ['user', 'imp1', 'app', 'base']; return encodeURIComponent(JSON.stringify(ls)).length; })()`);

  // 6) 撤销/重置/清除：是否可逆、是否确认
  await fresh();
  await ev(`document.getElementById('openSettings').click()`); await sleep(300);
  await ev(`document.querySelector('.preset[data-preset="minimal"]').click()`); await sleep(200);
  out.destructive = await ev(`(() => {
    let alerts = 0, confirms = 0; const oa = window.alert, oc = window.confirm; window.alert = () => { alerts++; }; window.confirm = () => { confirms++; return true; };
    const before = __glass.state.params.alpha;
    document.getElementById('resetBtn').click();
    const afterReset = __glass.state.params.alpha;
    window.alert = oa; window.confirm = oc;
    return { before, afterReset, alerts, confirms, undoAffordance: !!document.querySelector('[data-undo], .toast') };
  })()`);

  console.log(JSON.stringify(out, null, 1));
  try { cdp.close(); child.kill(); srv.close(); fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
