// 快页注册表：动态发现 Resources/quickpages/ 下的页面文件夹。
//
// 约定（2026-11-23 起，班管零配置自助发布）：
//   一个子文件夹 = 一个页面。文件夹里含 index.html（或任一 .html）即可被
//   公告发布端选择，无需改任何配置文件。
//
// 元数据三层合并（右层优先）：
//   默认（title=文件夹名、roles=[]、无时间窗）
//   ← 旧 index.json 里同名条目（兼容 v48 时代的存量配置）
//   ← 文件夹内 page.json（title/start/end/roles/cover_scale/banner）
//
// banner 自动发现：banner.svg/png/jpg/jpeg/webp 按序取第一个；
// 元数据里显式给 banner 字段则覆盖（给空串可关掉图片改用 iframe 微缩预览）。
//
// 入口文件：优先 index.html；没有则取文件夹内字典序第一个 .html/.htm。
// 名字含非 ASCII（中文文件夹名）时 URL 段做 encodeURIComponent。

var fs = require('fs');
var path = require('path');
var config = require('../config');

var BANNER_CANDIDATES = ['banner.svg', 'banner.png', 'banner.jpg', 'banner.jpeg', 'banner.webp'];
var HTML_RE = /\.html?$/i;

function urlSeg(name) {
  return encodeURIComponent(name);
}

// 组装单个页面：默认（name）← legacy（旧 index.json 条目）← folder 内 page.json。
// name/url 以磁盘为准：name 恒等传入值，url 缺失时回退 opts.url。
function buildPage(opts) {
  var page = { name: opts.name, title: opts.name, url: opts.url, roles: [] };
  if (opts.banner) page.banner = opts.banner;
  var legacy = opts.legacy;
  if (legacy) {
    for (var key in legacy) page[key] = legacy[key];
  }
  if (opts.dir) {
    try {
      var rawPage = fs.readFileSync(path.join(opts.dir, 'page.json'), 'utf8');
      var meta = JSON.parse(rawPage);
      if (meta && typeof meta === 'object') {
        for (var key2 in meta) page[key2] = meta[key2];
      }
    } catch (e4) {}
  }
  page.name = opts.name;
  if (!page.url) page.url = opts.url;
  return page;
}

function loadQuickpageRegistry() {
  var dir = path.join(config.resourcesDir, 'quickpages');
  var pages = [];
  var entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return pages;
  }

  // 旧 index.json 兼容层：读一次，按 name 匹配（覆盖散文件与文件夹的元数据）
  var legacyByName = {};
  try {
    var rawIdx = fs.readFileSync(path.join(dir, 'index.json'), 'utf8');
    var idx = JSON.parse(rawIdx);
    if (Array.isArray(idx && idx.pages)) {
      for (var li = 0; li < idx.pages.length; li++) {
        var lp = idx.pages[li];
        if (lp && lp.name) legacyByName[lp.name] = lp;
      }
    }
  } catch (e2) {}

  var taken = {};

  for (var i = 0; i < entries.length; i++) {
    var ent = entries[i];
    if (ent.name.indexOf('.') === 0) continue;
    // 根级散 HTML 文件也是页面（放个文件就能发）：name = 去 .html 的文件名。
    // 与文件夹同名的以文件夹优先（先扫文件夹，此处按已用名跳过）。
    if (ent.isFile() && HTML_RE.test(ent.name)) {
      var fileName = ent.name.replace(/\.html?$/i, '');
      if (taken[fileName]) continue;
      pages.push(buildPage({
        name: fileName,
        url: '/resources/quickpages/' + urlSeg(ent.name),
        legacy: legacyByName[fileName]
      }));
      taken[fileName] = true;
      continue;
    }
    if (!ent.isDirectory()) continue;
    var name = ent.name;
    var full = path.join(dir, name);
    var url = '';
    var banner = '';
    try {
      var files = fs.readdirSync(full);
      if (files.indexOf('index.html') !== -1) {
        url = '/resources/quickpages/' + urlSeg(name) + '/index.html';
      } else {
        for (var k = 0; k < files.length; k++) {
          if (HTML_RE.test(files[k])) {
            url = '/resources/quickpages/' + urlSeg(name) + '/' + urlSeg(files[k]);
            break;
          }
        }
      }
      if (!url) continue; // 没有 HTML 的文件夹不是页面
      for (var b = 0; b < BANNER_CANDIDATES.length; b++) {
        if (files.indexOf(BANNER_CANDIDATES[b]) !== -1) {
          banner = '/resources/quickpages/' + urlSeg(name) + '/' + BANNER_CANDIDATES[b];
          break;
        }
      }
    } catch (e3) {
      continue;
    }

    pages.push(buildPage({ name: name, url: url, banner: banner, dir: full, legacy: legacyByName[name] }));
    taken[name] = true;
  }
  return pages;
}

function quickpageExists(name) {
  var pages = loadQuickpageRegistry();
  for (var i = 0; i < pages.length; i++) {
    if (pages[i] && pages[i].name === name) return true;
  }
  return false;
}

function quickpageRegistryTitle(name) {
  var pages = loadQuickpageRegistry();
  for (var i = 0; i < pages.length; i++) {
    if (pages[i] && pages[i].name === name) return pages[i].title || name;
  }
  return name;
}

module.exports = {
  loadQuickpageRegistry: loadQuickpageRegistry,
  quickpageExists: quickpageExists,
  quickpageRegistryTitle: quickpageRegistryTitle
};
