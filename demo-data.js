/* ============================================================
   Monet Glass Shell · 演示数据层（可替换）
   ------------------------------------------------------------
   界面上所有「业务假内容」都集中在这里：产品名、用户、导航、视图、最近打开。
   换成真实数据只有两种做法：
     1) 直接改这个文件；或
     2) 运行时调用 window.__glass.setData({ ...同名字段 }) 整体替换。
   约定：
     - 只声明结构与文字（id / 标题 / 图标名 / 列表），不写颜色与样式；
       颜色一律由当前皮肤包 + 求解器算出（不变量 5）。
     - 视图用一套 canonical id：抽屉、标签栏、最近打开都指向同一个 id，
       高亮只认 id；label 只是显示文案。
   ============================================================ */
window.MGS_DATA = {
  product: 'Monet Glass',
  user: { name: '林', avatar: '林' },
  cmdPlaceholder: '搜索模块、项目，或输入命令',

  nav: {
    rail: [
      { id: '概览', icon: 'grid', title: '概览' },
      { id: '文档', icon: 'doc', title: '文档' },
      { id: '数据', icon: 'bars', title: '数据看板' },
      { id: '素材', icon: 'image', title: '素材库' },
      { id: '自动化', icon: 'bolt', title: '自动化' }
    ],
    tabs: [
      { id: '概览', label: '概览' },
      { id: '数据', label: '数据看板' },
      { id: '素材', label: '素材库' }
    ]
  },

  views: {
    '概览': {
      greet: '下午好', meta: '周二 · 11 月 17 日',
      mods: [
        ['概览面板', 'grid'], ['数据看板', 'bars'], ['素材库', 'image'], ['任务流', 'list'],
        ['客户档案', 'user'], ['报表中心', 'chart'], ['自动化', 'bolt'], ['系统设置', 'sliders']
      ]
    },
    '文档': {
      greet: '文档', meta: '4 个位置',
      mods: [['最近编辑', 'list'], ['共享给我', 'user'], ['草稿', 'doc'], ['归档', 'grid']]
    },
    '数据': {
      greet: '数据看板', meta: '4 个视图',
      mods: [['留存率', 'bars'], ['转化漏斗', 'chart'], ['渠道对比', 'grid'], ['实时指标', 'bolt']]
    },
    '素材': {
      greet: '素材库', meta: '4 个分类',
      mods: [['全部素材', 'image'], ['最近上传', 'list'], ['图片', 'image'], ['模板', 'grid']]
    },
    '自动化': {
      greet: '自动化', meta: '3 个状态',
      mods: [['运行中', 'bolt'], ['已暂停', 'list'], ['运行日志', 'chart']]
    }
  },

  // 最近打开：view 指向上面的 canonical id，点击后进入该视图并显示 title 作为标题
  recent: [
    { title: 'Q4 增长看板', time: '12 分钟前', view: '数据' },
    { title: '客户分层模型', time: '昨天', view: '文档' },
    { title: '素材库 · 秋季 campaign', time: '3 天前', view: '素材' }
  ]
};
