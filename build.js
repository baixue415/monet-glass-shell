/* 把 index.html + app.css + demo-data.js + vendor/core.js + app.js + mcu.iife.js 打包成单文件 shell.html */
const fs = require('fs');
const path = require('path');
const dir = __dirname;

const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
// 用函数替换而不是字符串替换：源码里的 $& / $' / $` / $$ 不会被当成替换模式误解析
const safe = js => js.replace(/<\/script/gi, '<\\/script');
function inject(html, marker, payload, label) {
  if (!html.includes(marker)) {
    console.error('✗ 内联失败：index.html 里找不到 ' + label + ' 的占位 ' + marker);
    process.exit(1);
  }
  return html.replace(marker, () => payload);
}

let html = read('index.html');
const css = read('app.css');
const data = read('demo-data.js');
const js = read('app.js');
const mcu = read('mcu.iife.js');
const corejs = read('vendor/core.js');
const i18njs = read('i18n.js');
const kitjs = read('vendor/monet-kit.js');
const tokencss = read('vendor/tokens.css');
const kitcss = read('vendor/kit.css');

const before = html.length;
html = inject(html, '<link rel="stylesheet" href="vendor/tokens.css">', '<style>\n' + tokencss + '\n</style>', 'vendor/tokens.css');
html = inject(html, '<link rel="stylesheet" href="vendor/kit.css">', '<style>\n' + kitcss + '\n</style>', 'vendor/kit.css');
html = inject(html, '<link rel="stylesheet" href="app.css">', '<style>\n' + css + '\n</style>', 'app.css');
html = inject(html, '<script src="mcu.iife.js"></script>', '<script>\n' + safe(mcu) + '\n</script>', 'mcu.iife.js');
html = inject(html, '<script src="demo-data.js"></script>', '<script>\n' + safe(data) + '\n</script>', 'demo-data.js');
html = inject(html, '<script src="vendor/core.js"></script>', '<script>\n' + safe(corejs) + '\n</script>', 'vendor/core.js');
html = inject(html, '<script src="vendor/monet-kit.js"></script>', '<script>\n' + safe(kitjs) + '\n</script>', 'vendor/monet-kit.js');
html = inject(html, '<script src="i18n.js"></script>', '<script>\n' + safe(i18njs) + '\n</script>', 'i18n.js');
html = inject(html, '<script src="app.js"></script>', '<script>\n' + safe(js) + '\n</script>', 'app.js');

if (/href="app\.css"|src="app\.js"|src="i18n\.js"|src="mcu\.iife\.js"|src="demo-data\.js"|src="vendor\/core\.js"|src="vendor\/monet-kit\.js"|href="vendor\/(tokens|kit)\.css"/.test(html)) {
  console.error('✗ 内联失败：仍有外链引用');
  process.exit(1);
}

const out = path.join(dir, 'shell.html');
fs.writeFileSync(out, html);
console.log('✓ shell.html 生成：' + (html.length / 1024).toFixed(1) + ' KB（源 ' + (before / 1024).toFixed(1) + ' KB）');
console.log('  style    : ' + (css.length / 1024).toFixed(1) + ' KB');
console.log('  demo-data: ' + (data.length / 1024).toFixed(1) + ' KB');
console.log('  core     : ' + (corejs.length / 1024).toFixed(1) + ' KB');
console.log('  kit      : ' + ((kitjs.length + tokencss.length + kitcss.length) / 1024).toFixed(1) + ' KB（monet-kit.js + tokens/kit.css）');
console.log('  app.js   : ' + (js.length / 1024).toFixed(1) + ' KB');
console.log('  MCU      : ' + (mcu.length / 1024).toFixed(1) + ' KB');
