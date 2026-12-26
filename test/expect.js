/* R16 / Q31：期望值推导层（测试分层）
   ------------------------------------------------------------
   smoke.js 里所有关于「演示数据」的期望值都不许写死，必须从这里读：
   - 本文件在 Node 侧加载 demo-data.js，推导出产品名 / 视图集 / 问候语 /
     每视图卡片数 / 最近打开行数 / 求解目标数公式；
   - 宿主把 demo-data.js 换成真实数据后，回归断言自动跟随，不需要改 smoke；
   - 框架常量（与数据无关的部分）单独列出并注明来源。
   加载方式：new Function + 空沙箱 window（demo-data.js 只做 window.MGS_DATA = {...} 赋值）。 */
const fs = require('fs');
const path = require('path');

function load(file) {
  const sandbox = { window: {} };
  new Function('window', fs.readFileSync(file, 'utf8'))(sandbox.window);
  return sandbox.window.MGS_DATA;
}

/* 框架常量（与演示数据无关）：collect() 的容器目标 + 问候区裸文字——
   侧栏 1 + 标签栏 1 + 命令框[data-solve] 1 + 最近打开[data-solve] 1 + 问候区 1 = 5。
   注意：容器「存在且可见」才计入；这是 index.html 的结构常量，不是数据。 */
const BASE_TARGETS = 5;

/* 从一份数据推导全套期望值 */
function derive(d) {
  const railIds = (d.nav.rail || []).map(r => r.id);
  const tabIds = (d.nav.tabs || []).map(t => t.id);
  const overviewId = railIds[0];                                  // 首屏视图 = rail 第一项（app.js firstViewId）
  const viewOf = id => (d.views && d.views[id]) || {};
  const cardsOf = id => (Array.isArray(viewOf(id).mods) ? viewOf(id).mods.length : 0);
  const greetOf = id => viewOf(id).greet || '';
  const labelOf = id => {
    const t = (d.nav.tabs || []).find(x => x.id === id);
    if (t) return t.label;
    const r = (d.nav.rail || []).find(x => x.id === id);
    return r ? r.title : id;
  };
  const nOf = id => BASE_TARGETS + cardsOf(id);                   // 求解目标数公式（collect() + 问候区）
  const recent = Array.isArray(d.recent) ? d.recent : [];
  return {
    DATA: d,
    product: d.product,
    railIds,
    tabIds,
    overviewId,
    fallbackId: overviewId,                                       // 非法视图回退 = firstViewId() || '概览'（app.js）
    navId: recent.map(r => r.view).find(v => railIds.includes(v) && tabIds.includes(v)) || railIds[0],
    recentCount: recent.length,
    recentTitle: recent[0] ? recent[0].title : '',
    greetOf,
    cardsOf,
    labelOf,
    nOf
  };
}

/* 造一份「修改过的演示数据」副本：模拟宿主替换 demo-data.js。
   结构刻意与默认数据不同（2 个视图 / 3+1 卡 / 不同文案），期望值仍全部可推导。 */
function makeModified() {
  const d = JSON.parse(JSON.stringify(RAW));
  d.product = '改名壳';
  d.nav.rail = [
    { id: '甲', icon: 'grid', title: '甲页' },
    { id: '乙', icon: 'doc', title: '乙页' }
  ];
  d.nav.tabs = [
    { id: '甲', label: '甲面' },
    { id: '乙', label: '乙页' }
  ];
  d.views = {
    '甲': { greet: '甲面问候', meta: '3 个模块', mods: [['一', 'grid'], ['二', 'bars'], ['三', 'chart']] },
    '乙': { greet: '乙面问候', meta: '1 个模块', mods: [['四', 'list']] }
  };
  d.recent = [{ title: '甲报告', time: '刚刚', view: '甲' }];
  return derive(d);
}

const RAW = load(path.join(__dirname, '..', 'demo-data.js'));
const EXP = derive(RAW);
EXP.BASE_TARGETS = BASE_TARGETS;
EXP.makeModified = makeModified;

module.exports = EXP;
