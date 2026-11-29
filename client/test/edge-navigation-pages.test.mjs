import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const compiler = require('vue/compiler-sfc');
const postcss = require('postcss');
const cases = [
  ['calculator','Calculator','.calc-page'],['calendar','Calendar','.calendar-page'],['cluss','Cluss','.cluss-page'],
  ['community','Community','.community-page'],['countdown','Countdown','.countdown-page'],['integration','Integration','.integration-page'],
  ['market','Market','.market-page'],['music','Music','.music-page'],['profile','Profile','.profile-page'],['settings','Settings','.settings-page'],
  ['admin','Admin','.admin-page'],['timetable','Timetable','.timetable-page'],['wallet','Wallet','.wallet-page'],['weather','Weather','.weather-page'],
  ['resource','Resource','.resource-page'],['resource','CloudDrive','.cloud-drive'],['resource','CloudFilePicker','.cloud-file-picker']
];
const pages = new Map();
function parse(source, filename) {
  const parts = compiler.parse({ source, filename });
  const css = postcss.parse(parts.styles[0].content);
  const rule = selector => { const out = {}; css.walkRules(r => { if (r.parent.type === 'root' && r.selectors.includes(selector)) r.walkDecls(d => out[d.prop] = d.value); }); return out; };
  return { parts, css, rule };
}
for (const [folder,name,root] of cases) {
  const source = readFileSync(new URL('../../apps/'+folder+'/frontend/'+name+'.vue',import.meta.url),'utf8');
  const page = parse(source,name+'.vue');pages.set(name,page);
  test(name+' 提供悬浮定位宿主，内容不以导航高度重新计算整页',()=>{
    assert.ok(['relative','fixed','absolute'].includes(page.rule(root).position), '悬浮控件必须定位于自己的页面');
    assert.deepEqual(compiler.compileTemplate({source:page.parts.template.content,filename:name+'.vue'}).errors,[]);
    assert.deepEqual(compiler.compileStyle({source:page.parts.styles[0].content,filename:name+'.vue',id:'edge-'+name,scoped:true}).errors,[]);
  });
}
test('首行的正文/功能工具局部避让返回，而不是给所有正文再塞一条空栏',()=>{
  assert.equal(pages.get('Calculator').rule('.tab-bar')['margin-left'],'72px');
  assert.equal(pages.get('Calendar').rule('.calendar-toolbar')['padding-left'],'76px');
  assert.equal(pages.get('Timetable').rule('.timetable-toolbar')['padding-left'],'76px');
  assert.equal(pages.get('Profile').rule('.profile-body')['padding-top'],'0');
  assert.equal(pages.get('Resource').rule('.resource-body')['overflow-y'],'auto');
  assert.equal(pages.get('Resource').rule('.file-list-area')['overflow-y'],'visible');
  assert.equal(pages.get('Music').rule('.search-box').position,'relative','搜索玻璃不得逃逸为整条顶栏');
});
test('实际侧栏标题可局部flow，但绝不能重新占据整个视口顶边',()=>{
  for(const name of ['Settings','Admin']) assert.match(pages.get(name).parts.template.content,/:floating="false"/);
  // 音乐资料库铺到顶部：首行与返回球同排的是 44px 库切换器（library-switch），不再是文字标题
  assert.ok(!pages.get('Music').rule('.list-layout')['margin-top'] || pages.get('Music').rule('.list-layout')['margin-top']==='0');
  assert.match(pages.get('Music').parts.template.content, /class="library-switch"/);
});

test('市场右上角刷新为44px独立圆钮，不与搜索框重叠，源图标不抢链接蓝',()=>{
  const market=pages.get('Market');
  assert.equal(market.rule('.market-refresh-action').width,'44px');
  assert.equal(market.rule('.market-refresh-action').padding,'0');
  assert.equal(market.rule('.toolbar-row')['padding-right'],'44px','搜索框须为右上角刷新让位');
  assert.equal(market.rule('.market-nav-manage').color,'var(--text-primary)');
});

test('导航带搜索框与返回键同高，插件关闭时音乐侧栏首项不压返回键',()=>{
  assert.equal(pages.get('Resource').rule('.resource-search').height,'44px','资源库搜索框须与其他应用导航搜索框同为 44px');
  assert.equal(pages.get('Resource').rule('.resource-search input').height,'42px');
  assert.equal(pages.get('Music').rule('.list-sidebar.no-ncm .sidebar-nav')['padding-top'],'68px');
  assert.match(pages.get('Music').parts.template.content,/:class="\{ 'no-ncm': !ncmAvailable \}"/);
});

test('音乐导航不显示首数与列表图标，搜索框收回预留的右侧空间',()=>{
  const music=pages.get('Music');
  assert.doesNotMatch(music.parts.template.content,/music-nav-count|library-nav-toggle/,'顶部不得再显示数量与列表图标');
  assert.doesNotMatch(music.parts.styles[0].content,/\.list-search\s*\{[^}]*padding-right:\s*144px/,'搜索框右侧不应为数量标签留白');
  assert.match(music.parts.template.content,/onLibraryEdgeTouchStart/,'窄屏曲库改由左边缘手势呼出');
});

test('天气的独立操作钮沿用返回钮的深色材质，而非残留亮白圆片',()=>{
  const weather=pages.get('Weather');
  assert.equal(weather.rule('#app .weather-page ::v-deep .anb-actions-float .ci-floating-control').color,'#fff');
  assert.equal(weather.rule('#app .weather-page ::v-deep .anb-actions-float .ci-floating-control > .ci-optical-backdrop').background,'rgba(4, 18, 36, 0.4)');
  assert.doesNotMatch(weather.parts.styles[0].content,/\.anb-actions-float > \.ci-optical-backdrop/);
});

test('钱包右上刷新不能覆盖服务分段或余额标记',()=>{
  const css=pages.get('Wallet').css;let wide=false,narrow=false;
  css.walkAtRules('media',media=>{
    media.walkRules(rule=>{
      if(media.params==='(min-width: 801px)'&&rule.selector==='.wallet-workspace > .seg')wide=rule.nodes.some(d=>d.prop==='margin-right'&&d.value==='56px');
      if(media.params==='(max-width: 800px)'&&rule.selector==='.bal-head')narrow=rule.nodes.some(d=>d.prop==='padding-right'&&d.value==='52px');
    });
  });
  assert.ok(wide,'横屏分段需避开刷新');assert.ok(narrow,'窄屏余额卡标记需避开刷新');
});

test('市场窄屏首个分区按钮的完整触控区避开返回，不只让文字避让',()=>{
  let found=false;
  pages.get('Market').css.walkAtRules('media',media=>{
    if(media.params!=='(max-width: 700px)')return;
    media.walkRules(rule=>{if(rule.selector==='.market-tabs')found=found||rule.nodes.some(d=>d.prop==='margin-left'&&d.value==='60px');});
  });
  assert.ok(found);
});

test('管理用户表保留表格单元格，操作布局放入内层，窄屏字段有名称',()=>{
  const admin=pages.get('Admin'),template=admin.parts.template.content;
  const users=template.slice(template.indexOf('<!-- User Table -->'),template.indexOf('<!-- Load More Button -->'));
  for(const label of ['用户ID','网名','真实姓名','角色','状态','操作'])assert.ok(users.includes('data-label="'+label+'"'),label+'缺少卡片字段名');
  assert.match(users,/class="users-actions"/);
  assert.match(users,/colspan="7"/);
  assert.match(users,/:aria-label="'选择用户 '/);
  assert.equal(admin.rule('.users-table .action-cell').display,'table-cell');
  assert.equal(admin.rule('.users-table')['table-layout'],'fixed');
  assert.equal(admin.rule('.users-table .table-btn')['white-space'],'nowrap');
  assert.equal(admin.rule('.users-actions').display,'grid');
  assert.equal(admin.rule('.users-actions').gap,'6px');
  let localCheckbox=false;
  admin.css.walkAtRules('media',media=>{
    if(media.params!=='(max-width: 768px)')return;
    media.walkRules(rule=>{
      if(rule.selector==='.users-table .col-checkbox')localCheckbox=rule.nodes.some(d=>d.prop==='position'&&d.value==='static');
    });
  });
  assert.ok(localCheckbox,'卡片复选框不能绝对定位到页面右上角');
});
