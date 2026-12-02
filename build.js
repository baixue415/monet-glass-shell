/* 把 index.html + app.css + app.js + mcu.iife.js 打包成单文件 shell.html */
const fs = require('fs');
const path = require('path');
const dir = __dirname;

const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
const safe = js => js.replace(/<\/script/gi, '<\\/script');

let html = read('index.html');
const css = read('app.css');
const js = read('app.js');
const mcu = read('mcu.iife.js');

const before = html.length;
html = html.replace('<link rel="stylesheet" href="app.css">', '<style>\n' + css + '\n</style>');
html = html.replace('<script src="mcu.iife.js"></script>', '<script>\n' + safe(mcu) + '\n</script>');
html = html.replace('<script src="app.js"></script>', '<script>\n' + safe(js) + '\n</script>');

if (html.includes('href="app.css"') || html.includes('src="app.js"') || html.includes('src="mcu.iife.js"')) {
  console.error('✗ 内联失败：仍有外链引用');
  process.exit(1);
}

const out = path.join(dir, 'shell.html');
fs.writeFileSync(out, html);
console.log('✓ shell.html 生成：' + (html.length / 1024).toFixed(1) + ' KB（源 ' + (before / 1024).toFixed(1) + ' KB）');
console.log('  style 块: ' + (css.length / 1024).toFixed(1) + ' KB');
console.log('  app.js  : ' + (js.length / 1024).toFixed(1) + ' KB');
console.log('  MCU     : ' + (mcu.length / 1024).toFixed(1) + ' KB');
