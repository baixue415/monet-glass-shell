/* ============================================================
   Monet Glass Shell · Electron 套壳（R12 后实测基座）
   ------------------------------------------------------------
   - app://mgs 协议 serve 项目根（shell.html + vendor/ + i18n.js + …）：
     真 localStorage（跨窗口共享、跨启动持久）+ 同源 BroadcastChannel（跨窗同步）——
     file:// 的「localStorage 跨导航读不回」与 hash 降级在壳里不存在。
   - 窗口：默认 1 窗可见（手动 npm start）；--windows=N 开 N 窗；--show 强制可见。
     自动化（test/electron.js）带 --remote-debugging-port → 默认隐藏窗口。
   - 快捷键（仅可见模式注册）：Ctrl+Shift+N 开第二窗（手动实测跨窗同步）。
   - --user-data-dir=<dir>：隔离 userData（自动化用，避免污染 %APPDATA%）。
   ============================================================ */
const { app, BrowserWindow, protocol, net, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.md': 'text/markdown; charset=utf-8'
};

/* app:// 特权必须在 ready 前注册：standard + secure 让 localStorage / BroadcastChannel 按「正常源」工作 */
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

/* --user-data-dir= 隔离（自动化）；必须在 ready 前调用 app.setPath */
const uddArg = process.argv.find(a => a.startsWith('--user-data-dir='));
if (uddArg) app.setPath('userData', uddArg.split('=')[1]);

/* 演示级 UI 不需要 GPU：VM / 远程桌面下更稳 */
app.disableHardwareAcceleration();

let wins = [];

function createWindow(show) {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    show: !!show,
    backgroundColor: '#0d0d1a',
    title: 'Monet Glass Shell'
  });
  win.loadURL('app://mgs/shell.html');
  wins.push(win);
  win.on('closed', () => { wins = wins.filter(w => w !== win); });
  return win;
}

app.whenReady().then(() => {
  protocol.handle('app', (request) => {
    try {
      const u = new URL(request.url);
      if (u.host !== 'mgs') return new Response('unknown host', { status: 404 });
      const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      const file = path.join(ROOT, rel || 'shell.html');
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        return new Response('not found: ' + rel, { status: 404 });
      }
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      return new Response(fs.readFileSync(file), { headers: { 'Content-Type': type } });
    } catch (e) {
      return new Response('handler error: ' + (e && e.message), { status: 500 });
    }
  });

  const show = process.argv.includes('--show') ||
    !process.argv.some(a => a.startsWith('--remote-debugging-port'));
  const nArg = (process.argv.find(a => a.startsWith('--windows=')) || '').split('=')[1];
  const n = Math.max(1, Math.min(4, parseInt(nArg || '1', 10) || 1));
  for (let i = 0; i < n; i++) createWindow(show);

  if (show) {
    globalShortcut.register('CommandOrControl+Shift+N', () => createWindow(true));
  }

  app.on('second-instance', () => { const w = wins[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
});

app.on('window-all-closed', () => app.quit());
