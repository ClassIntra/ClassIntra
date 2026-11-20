// 应用卡片展示信息：app 名 → 名称 / 图标 / 主题色 / 路由
// 市场应用以已装清单（含开发预览）为准；官方应用回落到构建期 manifest。
// 卡片渲染不信任 payload 里的图标或跳转目标，一律按 app 名重新解析。

import { loadManifests } from '@/core/manifest-loader';
import { marketRegistry } from '@/core/market-registry';

var cache = {};
var officialByName = null;

function normalizeRoute(route) {
  var value = typeof route === 'string' ? route.trim() : '';
  if (value.length > 1 && value.charAt(value.length - 1) === '/') value = value.slice(0, -1);
  return value;
}

// 主题色来自 manifest，只接受 hex；渲染层会把它写进 style，不能在字符串上放行
function safeColor(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(value) ? value : '';
}

function cloneMeta(meta) {
  return {
    name: meta.name,
    label: meta.label,
    icon: meta.icon,
    color: meta.color,
    route: meta.route,
    installed: meta.installed,
    source: meta.source
  };
}

function loadOfficialApps() {
  if (officialByName) return officialByName;
  officialByName = {};
  var manifests = loadManifests() || [];
  for (var i = 0; i < manifests.length; i++) {
    var m = manifests[i];
    if (!m || !m.name) continue;
    var icon = m.icon || '';
    if (icon.indexOf('./') === 0) icon = '/apps-static/' + m.name + '/' + icon.replace(/^\.\//, '');
    officialByName[m.name] = {
      name: m.name,
      label: m.label || m.name,
      icon: icon,
      color: safeColor(m.color),
      route: normalizeRoute(m.frontend && m.frontend.route),
      installed: true,
      source: 'official'
    };
  }
  return officialByName;
}

function resolveAppCardMeta(appName) {
  var name = String(appName || '');
  if (!name) return { name: '', label: '', icon: '', color: '', route: '', installed: false, source: '' };
  if (cache[name]) return cloneMeta(cache[name]);

  var installed = marketRegistry.getInstalledApps() || [];
  for (var i = 0; i < installed.length; i++) {
    var app = installed[i];
    if (app && app.name === name) {
      cache[name] = {
        name: name,
        label: app.label || name,
        icon: app.icon || '',
        color: safeColor(app.color),
        route: normalizeRoute(app.route),
        installed: true,
        source: 'market'
      };
      return cloneMeta(cache[name]);
    }
  }

  var official = loadOfficialApps()[name];
  if (official) {
    cache[name] = official;
    return cloneMeta(official);
  }

  cache[name] = { name: name, label: name, icon: '', color: '', route: '', installed: false, source: '' };
  return cloneMeta(cache[name]);
}

function clearAppCardMetaCache() {
  cache = {};
  officialByName = null;
}

marketRegistry.onChange(clearAppCardMetaCache);

export { resolveAppCardMeta, clearAppCardMetaCache };