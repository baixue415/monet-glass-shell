/* Electron 实测（R12 欠账清偿）：真实双窗 BroadcastChannel 同步 + app:// 持久化 + 偏好 + 导入预检。
   用法：node test/electron.js（需 electron/deps 已安装：npm --prefix electron/deps install）
   流程：spawn electron --remote-debugging-port → /json/list 找 app://mgs 窗口 target →
   每个 window 一条 CDP 连接（零第三方依赖，复用 test/cdp.js 的 CDP 类）。
   注意：spawn 前清掉 ELECTRON_RUN_AS_NODE（宿主应用注入会让 electron.exe 退化为纯 Node）。 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CDP, sleep } = require('./cdp');

const ROOT = path.resolve(__dirname, '..');
const APP_DIR = path.join(ROOT, 'electron');
const BIN = path.join(APP_DIR, 'deps', 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9953 + Math.floor(Math.random() * 30);

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, detail = '') {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; failures.push(name + (detail ? ' → ' + detail : '')); console.log('  ✗ ' + name + (detail ? '  → ' + detail : '')); }
}
const tmpFiles = [];
const cleanEnv = Object.assign({}, process.env);
delete cleanEnv.ELECTRON_RUN_AS_NODE;   // 宿主注入：不清掉则 electron.exe 退化为纯 Node（实测踩坑）

async function listPages(port) {
  const r = await fetch(`http://127.0.0.1:${port}/json/list`);
  const arr = await r.json();
  return arr.filter(t => t.type === 'page' && t.url.indexOf('app://mgs') === 0);
}

async function connectPage(port, wantIdx) {
  let targets = [];
  for (let i = 0; i < 100; i++) {
    try { targets = await listPages(port); if (targets.length > wantIdx) break; } catch (e) { /* 还没起来 */ }
    await sleep(150);
  }
  if (targets.length <= wantIdx) throw new Error('窗口 target 不足: ' + targets.length);
  targets.sort((a, b) => (a.id < b.id ? -1 : 1));
  const cdp = new CDP(targets[wantIdx].webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await waitReady(cdp);
  return cdp;
}

async function waitBanner(cdp, timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const shown = await cdp.eval(`!document.getElementById('syncBanner').hidden`).catch(() => false);
    if (shown) return true;
    await sleep(120);
  }
  return false;
}

async function waitReady(cdp) {
  for (let i = 0; i < 80; i++) {
    const ready = await cdp.eval(`!!(window.__glass && __glass.state.results.length >= 1)`).catch(() => false);
    if (ready) return;
    await sleep(120);
  }
  throw new Error('shell 未就绪');
}

/* 优雅退出：关窗 → window-all-closed → app.quit() → Chromium flush localStorage（硬 kill 会丢最近写入） */
async function gracefulExit(cdpA, cdpB, child) {
  try { await cdpA.eval(`window.close()`); } catch (e) {}
  try { if (cdpB) await cdpB.eval(`window.close()`); } catch (e) {}
  await new Promise(res => {
    const t = setTimeout(res, 6000);
    child.on('exit', () => { clearTimeout(t); res(); });
  });
  await sleep(800);
}

(async () => {
  const udd = fs.mkdtempSync(path.join(os.tmpdir(), 'mgs-electron-'));
  const child = spawn(BIN, [APP_DIR, '--remote-debugging-port=' + PORT, '--windows=2', '--user-data-dir=' + udd], { stdio: 'ignore', cwd: APP_DIR, env: cleanEnv });
  let A = null, B = null;
  try {
    console.log('[e1] app:// 协议与双窗启动');
    A = await connectPage(PORT, 0);
    B = await connectPage(PORT, 1);
    const boot = await A.eval(`(() => ({ proto: location.protocol, origin: location.origin, storage: (() => { try { localStorage.setItem('__p', '1'); localStorage.removeItem('__p'); return true; } catch (e) { return false; } })(), hash: location.hash.indexOf('#s=') === 0, results: __glass.state.results.length, title: document.title, cards: document.querySelectorAll('#modGrid .card').length }))()`);
    ok(boot.proto === 'app:' && boot.origin === 'app://mgs', 'e1：app://mgs 协议加载（Electron 套壳就绪）', JSON.stringify(boot));
    ok(boot.storage === true && boot.hash === false, 'e1：真 localStorage 可用（不走 hash 降级）', JSON.stringify(boot));
    ok(boot.results >= 1 && boot.cards >= 1 && (boot.title || '').indexOf('Monet Glass') === 0, 'e1：求解与渲染就绪（13 目标 + 标题来自数据）', JSON.stringify(boot));
    const bootB = await B.eval(`(() => ({ proto: location.protocol, results: __glass.state.results.length }))()`);
    ok(bootB.proto === 'app:' && bootB.results >= 1, 'e1：第二窗口同源加载', JSON.stringify(bootB));

    console.log('\n[e2] 真实跨窗同步（BroadcastChannel，非合成事件）');
    await A.eval(`__glass.setUser('params', 'alpha', 0.42)`);
    const bannerShown = await waitBanner(B);
    const b1 = await B.eval(`(() => ({ title: document.querySelector('#syncBanner .m-alert__title').textContent, alpha: __glass.state.params.alpha, rev: __glass.state.rev }))()`);
    ok(bannerShown === true && b1.title.indexOf('另一窗口已更新外观') === 0 && b1.alpha === 0.78, 'e2：A 改 → B 真窗出横幅（BroadcastChannel）且状态不自动覆盖', JSON.stringify({ bannerShown, b1 }));
    ok(b1.rev === 0, 'e2：收播不改本窗 rev（采用才对齐）');
    await B.eval(`document.querySelector('#syncBanner [data-sync-apply]').click()`);
    await sleep(400);
    const a1 = await A.eval(`(() => ({ alpha: __glass.state.params.alpha, banner: !document.getElementById('syncBanner').hidden }))()`);
    const bAdopt = await B.eval(`(() => ({ alpha: __glass.state.params.alpha, rev: __glass.state.rev }))()`);
    ok(bAdopt.alpha === 0.42 && bAdopt.rev === 1, 'e2：B 采用后状态与 rev 对齐', JSON.stringify(bAdopt));
    ok(a1.banner === false, 'e2：A 无反向横幅（不回写防乒乓）');
    ok(a1.alpha === 0.42, 'e2：A 保持自己的改动', a1.alpha);

    console.log('\n[e3] 偏好跨窗跟随（密度）');
    await A.eval(`__glass.prefs.set('density', 'spacious')`);
    const b3 = await waitBanner(B);
    await B.eval(`document.querySelector('#syncBanner [data-sync-apply]').click()`);
    await sleep(300);
    const d3 = await B.eval(`(() => ({ attr: document.documentElement.dataset.density, d: getComputedStyle(document.documentElement).getPropertyValue('--m-density').trim() }))()`);
    ok(b3 === true && d3.attr === 'spacious' && d3.d === '1.15', 'e3：密度偏好随广播到 B 并采用', JSON.stringify(d3));

    console.log('\n[e4] 动效 / 清覆盖 / 导入预检 / 撤销在 Electron');
    await B.eval(`__glass.prefs.set('motion', 'reduce')`);
    await sleep(300);
    const m1 = await B.eval(`document.documentElement.dataset.motion`);
    ok(m1 === 'reduce', 'e4：动效三态在 Electron 生效', m1);
    await A.eval(`__glass.clearUser()`);   // 清掉 e2 的 alpha 覆盖（导入不被遮蔽）
    await sleep(300);
    const packFile = path.join(os.tmpdir(), 'mgs-el-pack-' + process.pid + '.pack');
    tmpFiles.push(packFile);
    fs.writeFileSync(packFile, JSON.stringify({ name: 'Electron 实测包', params: { alpha: 0.6, bogus: 1 } }));
    const doc = await A.send('DOM.getDocument', { depth: 0 });
    const node = await A.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#packIn' });
    await A.send('DOM.setFileInputFiles', { files: [packFile], nodeId: node.nodeId });
    await sleep(700);
    const imp = await A.eval(`(() => { const d = document.getElementById('dlg-import'); return { open: d.dataset.state === 'open', desc: d.querySelector('[data-part="description"]').textContent }; })()`);
    ok(imp.open === true && imp.desc.indexOf('Electron 实测包') === 0, 'e4：导入预检差异表在 Electron 打开', JSON.stringify(imp));
    await A.eval(`document.getElementById('dlgImportBtn').click()`);
    await sleep(400);
    const imp2 = await A.eval(`__glass.state.params.alpha`);
    ok(imp2 === 0.6, 'e4：应用导入生效（alpha 0.6）', imp2);
    await A.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))`);
    await sleep(300);
    const afterUndo = await A.eval(`__glass.state.params.alpha`);
    ok(afterUndo === 0.78, 'e4：Ctrl+Z 撤销导入（整包回退 + 键盘生效）', afterUndo);

    console.log('\n[e5] 持久化：窗口重载 + 应用重启');
    const alphaBefore = await A.eval(`__glass.state.params.alpha`);
    await A.eval(`location.reload()`);
    await waitReady(A);
    const persisted = await A.eval(`__glass.state.params.alpha`);
    ok(alphaBefore === persisted, 'e5：窗口重载后 localStorage 状态恢复', JSON.stringify({ before: alphaBefore, after: persisted }));
    await gracefulExit(A, B, child);   // 两个窗都关 → window-all-closed → app.quit() → localStorage 落盘
    A.close(); B.close();
    const child2 = spawn(BIN, [APP_DIR, '--remote-debugging-port=' + PORT, '--windows=1', '--user-data-dir=' + udd], { stdio: 'ignore', cwd: APP_DIR, env: cleanEnv });
    const A2 = await connectPage(PORT, 0);
    const afterRestart = await A2.eval(`__glass.state.params.alpha`);
    ok(afterRestart === alphaBefore, 'e5：应用重启后存档仍在（app:// userData 持久化）', afterRestart);
    A2.close();
    child2.kill();
    await sleep(600);

    console.log('\n----');
    console.log(`Electron 实测：${pass} 通过 / ${fail} 失败`);
    if (failures.length) console.log('  - ' + failures.join('\n  - '));
  } catch (e) {
    console.error('FATAL ' + (e && e.stack || e));
    fail++;
  } finally {
    try { if (A) A.close(); } catch (e) {}
    try { if (B) B.close(); } catch (e) {}
    try { child.kill(); } catch (e) {}
    tmpFiles.forEach(f => { try { fs.unlinkSync(f); } catch (e) {} });
    try { fs.rmSync(udd, { recursive: true, force: true }); } catch (e) {}
    process.exit(fail ? 1 : 0);
  }
})();
