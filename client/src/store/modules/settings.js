import api from '@/utils/api';
import { getThemeEngine, getTheme } from '@/core/theme-engine';

var state = {
  theme: localStorage.getItem('theme') || 'light',
  // 新用户默认使用原创极光夜景；老用户已保存的选择原样保留。
  wallpaper: localStorage.getItem('wallpaper') || 'default',
  // aiChat 通知已随 ai-chat 应用下线移除；旧 localStorage 里残留的 aiChat 键会被忽略
  notifications: (function() { try { var saved = localStorage.getItem('notifications'); return saved ? JSON.parse(saved) : { chat: true, broadcast: true, community: true, system: true }; } catch(e) { return { chat: true, broadcast: true, community: true, system: true }; } })(),
  // 桌面布局模式：'grid'（iPad 桌面图标 + Dock）| 'dock'（仅 Dock）
  desktopLayout: localStorage.getItem('desktopLayout') || 'grid',
  // 桌面网格图标是否显示文字标签（dock 恒无标签；默认不显示——纯图形更干净，开关在桌面设置）
  showIconLabels: localStorage.getItem('showIconLabels') === 'true',
  // 桌面图标尺寸档位：'small' | 'standard' | 'large'（dock 尺寸独立不受影响）
  iconSize: (function() { var v = localStorage.getItem('iconSize'); return (v === 'small' || v === 'large') ? v : 'standard'; })(),
  // iOS 27 Liquid Glass 透明度档位（_ios27.scss 五档；default 档不写属性走 :root 0.5）
  glassTransparency: (function() {
    var v = localStorage.getItem('glassTransparency');
    return ['fully-tinted', 'tinted', 'default', 'clear', 'ultra-clear'].indexOf(v) !== -1 ? v : 'default';
  })()
};

// 启动即应用 iOS 27 透明度档位 —— state 直接从 localStorage 初始化（loadSettings 无人调用），
// 与主题的 :data-theme 绑定不同，该属性没有响应式绑定，必须在模块加载期写入 DOM
(function applyGlassTransparencyOnBoot() {
  try {
    var v = state.glassTransparency;
    if (v && v !== 'default') {
      document.documentElement.setAttribute('data-glass-transparency', v);
    } else {
      document.documentElement.removeAttribute('data-glass-transparency');
    }
  } catch (e) {}
})();

var getters = {
  theme: function(state) { return state.theme; },
  // 返回完整主题对象（含 type/icons 字段），供未来组件使用
  currentTheme: function(state) { return getTheme(state.theme); },
  wallpaper: function(state) { return state.wallpaper; },
  notifications: function(state) { return state.notifications; },
  desktopLayout: function(state) { return state.desktopLayout; },
  showIconLabels: function(state) { return state.showIconLabels; },
  iconSize: function(state) { return state.iconSize; },
  glassTransparency: function(state) { return state.glassTransparency; }
};

var mutations = {
  // 阶段 2 起：委托 ThemeEngine 处理 CSS 切换 + --ci-* 变量写入 + 通知订阅者
  // 旧机制（setAttribute）由 ThemeEngine 内部完成，保持向后兼容
  SET_THEME: function(state, theme) {
    state.theme = theme;
    localStorage.setItem('theme', theme);
    try {
      getThemeEngine().setTheme(theme);
    } catch (e) {
      // ThemeEngine 异常时回退到旧机制
      if (theme === 'light') {
        document.documentElement.removeAttribute('data-theme');
        if (document.body) document.body.removeAttribute('data-theme');
      } else {
        document.documentElement.setAttribute('data-theme', theme);
        if (document.body) document.body.setAttribute('data-theme', theme);
      }
    }
  },
  SET_WALLPAPER: function(state, wallpaper) {
    state.wallpaper = wallpaper;
    localStorage.setItem('wallpaper', wallpaper);
  },
  SET_NOTIFICATIONS: function(state, payload) {
    state.notifications = Object.assign({}, state.notifications, payload);
    try { localStorage.setItem('notifications', JSON.stringify(state.notifications)); } catch(e) {}
  },
  SET_DESKTOP_LAYOUT: function(state, layout) {
    state.desktopLayout = layout;
    localStorage.setItem('desktopLayout', layout);
  },
  SET_SHOW_ICON_LABELS: function(state, val) {
    state.showIconLabels = !!val;
    localStorage.setItem('showIconLabels', state.showIconLabels ? 'true' : 'false');
  },
  SET_ICON_SIZE: function(state, size) {
    state.iconSize = (size === 'small' || size === 'large') ? size : 'standard';
    localStorage.setItem('iconSize', state.iconSize);
  },
  SET_GLASS_TRANSPARENCY: function(state, val) {
    if (['fully-tinted', 'tinted', 'default', 'clear', 'ultra-clear'].indexOf(val) === -1) val = 'default';
    state.glassTransparency = val;
    localStorage.setItem('glassTransparency', val);
    try {
      var root = document.documentElement;
      if (val === 'default') root.removeAttribute('data-glass-transparency');
      else root.setAttribute('data-glass-transparency', val);
    } catch(e) {}
  }
};

var actions = {
  loadSettings: function(context) {
    var theme = localStorage.getItem('theme') || 'light';
    var wallpaper = localStorage.getItem('wallpaper') || 'default';
    var desktopLayout = localStorage.getItem('desktopLayout') || 'grid';
    context.commit('SET_THEME', theme);
    context.commit('SET_WALLPAPER', wallpaper);
    context.commit('SET_DESKTOP_LAYOUT', desktopLayout);
    context.commit('SET_SHOW_ICON_LABELS', localStorage.getItem('showIconLabels') === 'true');
    context.commit('SET_ICON_SIZE', localStorage.getItem('iconSize') || 'standard');
    context.commit('SET_GLASS_TRANSPARENCY', localStorage.getItem('glassTransparency') || 'default');
  },
  // iOS 27 透明度档位：提交 mutation（即时生效）+ 最佳努力持久化到服务端
  setGlassTransparency: function(context, val) {
    context.commit('SET_GLASS_TRANSPARENCY', val);
    api.post('/user/settings', { glass_transparency: val }).catch(function() {});
  },
  // 切换主题：提交 mutation（即时生效）+ 最佳努力持久化到服务端
  setTheme: function(context, theme) {
    context.commit('SET_THEME', theme);
    api.post('/user/settings', { theme: theme }).catch(function() {});
  },
  saveSettings: function(context) {
    // Settings are auto-saved via localStorage in mutations
  }
};

export default {
  namespaced: true,
  state: state,
  getters: getters,
  mutations: mutations,
  actions: actions
};
