// 前端核心：市场 SDK —— UI 预制片段
// ============================================================
// 定位（详见 docs/ecosystem-design.md §1.5、§4.2）：
//   组件（component）是系统内部资产，不对外分发。第三方应用无法 import Vue SFC，
//   因此本模块把 iOS 组件的视觉规范以「原生 DOM 片段」的形式暴露给第三方。
//
//   每个片段返回 { root, update, destroy }：
//     root    —— 可直接 appendChild 的根元素
//     update  —— 局部更新内容（避免重建）
//     destroy —— 解绑事件、清理引用
//
// 视觉一致性保证：片段使用的类名与 client/src/components/ios/*.vue 的 <style> 一致，
//   并通过读取 CSS 变量（--ci-* / 旧别名）获得主题跟随。
//
// 编码约定：全文件使用 var / function / 单引号 / 2 空格缩进（Chrome 80 兼容基线，
//   第三方不过构建，必须避免 const/let/箭头函数/模板字符串）

var _seq = 0;

function _nextId(prefix) {
  _seq++;
  return 'ci-' + prefix + '-' + _seq;
}

function _el(tag, className, attrs) {
  var node = document.createElement(tag);
  if (className) node.className = className;
  if (attrs) {
    Object.keys(attrs).forEach(function(k) {
      if (attrs[k] === null || attrs[k] === undefined) return;
      if (k === 'text') {
        node.textContent = attrs[k];
      } else if (k === 'html') {
        node.innerHTML = attrs[k];
      } else if (k.indexOf('data-') === 0 || k.indexOf('aria-') === 0) {
        node.setAttribute(k, attrs[k]);
      } else {
        node.setAttribute(k, attrs[k]);
      }
    });
  }
  return node;
}

// 收集销毁函数
function _makeFragment(root, cleanups) {
  return {
    root: root,
    update: function(fn) {
      if (typeof fn === 'function') fn(root);
    },
    destroy: function() {
      (cleanups || []).forEach(function(fn) {
        try { fn(); } catch (e) {}
      });
      if (root && root.parentNode) {
        root.parentNode.removeChild(root);
      }
    }
  };
}

// ============================================================
// 片段实现
// ============================================================

// 按钮：options = { label, variant: 'filled'|'tinted'|'plain'|'destructive', size:'sm'|'md'|'lg', icon, onClick, disabled }
function button(options) {
  var opts = options || {};
  var variant = opts.variant || 'filled';
  var size = opts.size || 'md';
  var btn = _el('button', 'ios-btn ios-btn-' + variant + ' ios-btn-' + size, {
    type: 'button'
  });
  btn.textContent = opts.label || '';
  if (opts.disabled) btn.disabled = true;

  var cleanups = [];
  if (typeof opts.onClick === 'function') {
    var handler = function(e) { opts.onClick(e); };
    btn.addEventListener('click', handler);
    cleanups.push(function() { btn.removeEventListener('click', handler); });
  }

  return _makeFragment(btn, cleanups);
}

// 卡片：options = { title, subtitle, padded: true, content: Node|string }
function card(options) {
  var opts = options || {};
  var wrap = _el('div', 'ios-card' + (opts.padded === false ? '' : ' ios-card-padded'));
  var titleEl = null, subEl = null, bodyEl = null;

  if (opts.title) {
    titleEl = _el('div', 'ios-card-title', { text: opts.title });
    wrap.appendChild(titleEl);
  }
  if (opts.subtitle) {
    subEl = _el('div', 'ios-card-subtitle', { text: opts.subtitle });
    wrap.appendChild(subEl);
  }

  bodyEl = _el('div', 'ios-card-body');
  if (opts.content) {
    if (typeof opts.content === 'string') {
      bodyEl.textContent = opts.content;
    } else if (opts.content.nodeType === 1 || opts.content.nodeName) {
      // 判断是否为 DOM 节点：优先 nodeType，其次 nodeName（增强兼容）
      bodyEl.appendChild(opts.content);
    }
  }
  wrap.appendChild(bodyEl);

  return _makeFragment(wrap, [], { title: titleEl, subtitle: subEl, body: bodyEl });
}

// 列表：options = { items: [{ title, subtitle, value, icon, onClick, chevron }] }
function list(options) {
  var opts = options || {};
  var items = opts.items || [];
  var wrap = _el('div', 'ios-list');
  var cleanups = [];

  items.forEach(function(item) {
    var row = _el('div', 'ios-list-item' + (item.onClick ? ' ios-list-item-tappable' : ''));

    var main = _el('div', 'ios-list-item-main');
    if (item.icon) {
      var ic = _el('i', item.icon + ' ios-list-item-icon');
      main.appendChild(ic);
    }
    var textWrap = _el('div', 'ios-list-item-text');
    textWrap.appendChild(_el('div', 'ios-list-item-title', { text: item.title || '' }));
    if (item.subtitle) {
      textWrap.appendChild(_el('div', 'ios-list-item-subtitle', { text: item.subtitle }));
    }
    main.appendChild(textWrap);
    row.appendChild(main);

    var right = _el('div', 'ios-list-item-right');
    if (item.value !== undefined && item.value !== null) {
      right.appendChild(_el('span', 'ios-list-item-value', { text: String(item.value) }));
    }
    if (item.chevron !== false) {
      right.appendChild(_el('i', 'fa-solid fa-chevron-right ios-list-item-chevron'));
    }
    row.appendChild(right);

    if (typeof item.onClick === 'function') {
      var h = (function(fn) {
        return function(e) { fn(e); };
      })(item.onClick);
      row.addEventListener('click', h);
      cleanups.push(function() { row.removeEventListener('click', h); });
    }

    wrap.appendChild(row);
  });

  return _makeFragment(wrap, cleanups);
}

// 徽标：options = { text, variant: 'default'|'success'|'warning'|'danger' }
function badge(options) {
  var opts = options || {};
  var el = _el('span', 'ios-badge ios-badge-' + (opts.variant || 'default'), {
    text: opts.text || ''
  });
  return _makeFragment(el, []);
}

// 分段控件：options = { segments: [{label, value}], value, onChange }
function segmented(options) {
  var opts = options || {};
  var segments = opts.segments || [];
  var current = opts.value;
  var wrap = _el('div', 'ios-segmented');
  var cleanups = [];
  var buttons = [];

  function select(value) {
    current = value;
    buttons.forEach(function(b) {
      if (b.getAttribute('data-value') === String(value)) {
        b.classList.add('is-active');
      } else {
        b.classList.remove('is-active');
      }
    });
    if (typeof opts.onChange === 'function') {
      opts.onChange(value);
    }
  }

  segments.forEach(function(seg) {
    var b = _el('button', 'ios-segmented-item', {
      type: 'button',
      text: seg.label || '',
      'data-value': String(seg.value)
    });
    var h = (function(val) {
      return function() { select(val); };
    })(seg.value);
    b.addEventListener('click', h);
    cleanups.push(function() { b.removeEventListener('click', h); });
    if (String(seg.value) === String(current)) b.classList.add('is-active');
    buttons.push(b);
    wrap.appendChild(b);
  });

  return _makeFragment(wrap, cleanups);
}

// 开关：options = { checked, label, onChange }
function toggle(options) {
  var opts = options || {};
  var checked = !!opts.checked;
  var wrap = _el('label', 'ios-switch-wrap');
  var input = _el('input', 'ios-switch-input', { type: 'checkbox' });
  input.checked = checked;
  var track = _el('span', 'ios-switch-track');
  var knob = _el('span', 'ios-switch-knob');
  track.appendChild(knob);

  var cleanups = [];
  if (typeof opts.onChange === 'function') {
    var h = function(e) {
      checked = input.checked;
      opts.onChange(checked, e);
    };
    input.addEventListener('change', h);
    cleanups.push(function() { input.removeEventListener('change', h); });
  }

  wrap.appendChild(input);
  wrap.appendChild(track);
  if (opts.label) {
    wrap.appendChild(_el('span', 'ios-switch-label', { text: opts.label }));
  }

  return _makeFragment(wrap, cleanups);
}

// 搜索栏：options = { placeholder, value, onInput, onSearch }
function searchBar(options) {
  var opts = options || {};
  var wrap = _el('div', 'ios-search-bar');
  wrap.appendChild(_el('i', 'fa-solid fa-magnifying-glass ios-search-bar-icon'));
  var input = _el('input', 'ios-search-bar-input', {
    type: 'search',
    placeholder: opts.placeholder || '搜索'
  });
  if (opts.value) input.value = opts.value;

  var cleanups = [];
  if (typeof opts.onInput === 'function') {
    var hi = function(e) { opts.onInput(input.value, e); };
    input.addEventListener('input', hi);
    cleanups.push(function() { input.removeEventListener('input', hi); });
  }
  if (typeof opts.onSearch === 'function') {
    var hs = function(e) { opts.onSearch(input.value, e); };
    var onKeydown = function(e) {
      if (e.key === 'Enter') hs(e);
    };
    input.addEventListener('keydown', onKeydown);
    cleanups.push(function() { input.removeEventListener('keydown', onKeydown); });
  }

  wrap.appendChild(input);
  return _makeFragment(wrap, cleanups);
}

// 空状态：options = { icon, title, description, actionLabel, onAction }
function emptyState(options) {
  var opts = options || {};
  var wrap = _el('div', 'ios-empty-state');
  if (opts.icon) {
    wrap.appendChild(_el('i', opts.icon + ' ios-empty-state-icon'));
  }
  if (opts.title) {
    wrap.appendChild(_el('div', 'ios-empty-state-title', { text: opts.title }));
  }
  if (opts.description) {
    wrap.appendChild(_el('div', 'ios-empty-state-desc', { text: opts.description }));
  }
  var cleanups = [];
  if (opts.actionLabel && typeof opts.onAction === 'function') {
    var b = button({ label: opts.actionLabel, variant: 'tinted', onClick: opts.onAction });
    wrap.appendChild(b.root);
    cleanups.push(b.destroy);
  }
  return _makeFragment(wrap, cleanups);
}

// 加载指示器：options = { text }
function spinner(options) {
  var opts = options || {};
  var wrap = _el('div', 'ios-spinner-wrap');
  wrap.appendChild(_el('div', 'ios-spinner'));
  if (opts.text) {
    wrap.appendChild(_el('div', 'ios-spinner-text', { text: opts.text }));
  }
  return _makeFragment(wrap, []);
}

// 提示条：options = { text, variant }
function toast(options) {
  var opts = options || {};
  var el = _el('div', 'ios-toast ios-toast-' + (opts.variant || 'default'), {
    text: opts.text || ''
  });
  return _makeFragment(el, []);
}

// 区块标题：options = { text }
function sectionTitle(options) {
  var opts = options || {};
  var el = _el('div', 'ios-section-title', { text: opts.text || '' });
  return _makeFragment(el, []);
}

// 工具栏：options = { items: [{ icon, label, onClick, active }] }
function toolbar(options) {
  var opts = options || {};
  var items = opts.items || [];
  var wrap = _el('div', 'ios-toolbar');
  var cleanups = [];

  items.forEach(function(item) {
    var b = _el('button', 'ios-toolbar-item' + (item.active ? ' is-active' : ''), { type: 'button' });
    if (item.icon) b.appendChild(_el('i', item.icon));
    if (item.label) b.appendChild(_el('span', 'ios-toolbar-label', { text: item.label }));
    if (typeof item.onClick === 'function') {
      var h = (function(fn) { return function(e) { fn(e); }; })(item.onClick);
      b.addEventListener('click', h);
      cleanups.push(function() { b.removeEventListener('click', h); });
    }
    wrap.appendChild(b);
  });

  return _makeFragment(wrap, cleanups);
}

// 文本输入：options = { label, value, placeholder, type: 'text'|'password'|'number'|'email'|'tel',
//   multiline, rows, maxLength, disabled, readonly, autofocus, onChange(value), onInput(value), onEnter(value) }
// 返回值比普通片段多一个 value() 读取方法；update 可改 value/placeholder/disabled。
function input(options) {
  var opts = options || {};
  var wrap = _el('div', 'ios-input-wrap');
  var cleanups = [];

  var field = null;
  if (opts.multiline) {
    field = document.createElement('textarea');
    field.className = 'ios-input ios-input-multiline';
    field.rows = opts.rows || 3;
  } else {
    field = _el('input', 'ios-input', { type: opts.type || 'text' });
  }
  if (opts.value !== undefined && opts.value !== null) field.value = String(opts.value);
  if (opts.placeholder) field.placeholder = String(opts.placeholder);
  if (opts.maxLength !== undefined && opts.maxLength !== null) field.maxLength = opts.maxLength;
  if (opts.disabled) field.disabled = true;
  if (opts.readonly) field.readOnly = true;

  function emitChange() { if (typeof opts.onChange === 'function') opts.onChange(field.value); }
  function emitInput() { if (typeof opts.onInput === 'function') opts.onInput(field.value); }
  var onInputH = function() { emitInput(); };
  var onChangeH = function() { emitChange(); };
  var onKeyH = function(e) {
    if (e && e.key === 'Enter' && !opts.multiline) {
      if (typeof opts.onEnter === 'function') opts.onEnter(field.value, e);
    }
  };
  field.addEventListener('input', onInputH);
  field.addEventListener('change', onChangeH);
  field.addEventListener('keydown', onKeyH);
  cleanups.push(function() {
    field.removeEventListener('input', onInputH);
    field.removeEventListener('change', onChangeH);
    field.removeEventListener('keydown', onKeyH);
  });

  if (opts.label) {
    wrap.appendChild(_el('label', 'ios-input-label', { text: opts.label }));
  }
  wrap.appendChild(field);
  if (opts.autofocus) {
    try { setTimeout(function() { field.focus(); }, 0); } catch (e) {}
  }

  var frag = _makeFragment(wrap, cleanups);
  frag.value = function() { return field.value; };
  frag.focus = function() { try { field.focus(); } catch (e) {} };
  // update(fn)：fn({ value, placeholder, disabled }) 局部刷新
  frag.update = function(fn) {
    if (typeof fn !== 'function') return;
    var next = fn({ value: field.value, placeholder: field.placeholder || '', disabled: !!field.disabled }) || {};
    if (next.value !== undefined) field.value = String(next.value);
    if (next.placeholder !== undefined) field.placeholder = String(next.placeholder);
    if (next.disabled !== undefined) field.disabled = !!next.disabled;
  };
  return frag;
}

// 进度条：options = { value: 0-100（缺省 / NaN 为不确定动画）, max, label, showValue, variant }
// update 可直接传 { value } 或调用 update(fn)。
function progress(options) {
  var opts = options || {};
  var wrap = _el('div', 'ios-progress-wrap');
  var cleanups = [];

  var track = _el('div', 'ios-progress-track');
  var bar = _el('div', 'ios-progress-bar' + (opts.variant === 'indeterminate' || isNaN(opts.value) ? ' is-indeterminate' : ''));
  track.appendChild(bar);
  wrap.appendChild(track);

  var caption = null;
  if (opts.label || opts.showValue) {
    caption = _el('div', 'ios-progress-caption');
    wrap.appendChild(caption);
  }

  function paint() {
    var v = Number(opts.value);
    if (isNaN(v)) {
      bar.className = 'ios-progress-bar is-indeterminate';
      if (caption) caption.textContent = opts.label || '';
      return;
    }
    var pct = Math.max(0, Math.min(100, v));
    bar.className = 'ios-progress-bar';
    bar.style.width = pct + '%';
    if (caption) {
      caption.textContent = (opts.label ? opts.label + ' ' : '') + (opts.showValue ? Math.round(pct) + '%' : '');
    }
  }
  paint();

  var frag = _makeFragment(wrap, cleanups);
  frag.update = function(fn) {
    if (typeof fn !== 'function') return;
    var next = fn({ value: opts.value, label: opts.label, showValue: opts.showValue }) || {};
    if (next.value !== undefined) opts.value = next.value;
    if (next.label !== undefined) opts.label = next.label;
    if (next.showValue !== undefined) opts.showValue = next.showValue;
    paint();
  };
  return frag;
}

// 骨架屏：加载占位（对标 iOS redacted / shimmer）。options = { lines, avatar, title, height }
function skeleton(options) {
  var opts = options || {};
  var lines = Math.max(1, opts.lines || 3);
  var wrap = _el('div', 'ios-skeleton');
  if (opts.avatar) {
    wrap.appendChild(_el('div', 'ios-skeleton-block ios-skeleton-avatar'));
  }
  if (opts.title) {
    wrap.appendChild(_el('div', 'ios-skeleton-block ios-skeleton-title'));
  }
  for (var i = 0; i < lines; i++) {
    var line = _el('div', 'ios-skeleton-block ios-skeleton-line');
    line.style.width = (78 - (i % 3) * 14) + '%';
    wrap.appendChild(line);
  }
  return _makeFragment(wrap, []);
}

// 头像：options = { name（取首字）, src, size（px 默认 40）, shape: 'circle'|'rounded'|'square', badge }
// 无 src 或图片加载失败时回退为首字色块；首字颜色按名字稳定取色。
function avatar(options) {
  var opts = options || {};
  var size = opts.size || 40;
  var shape = opts.shape || 'circle';
  var root = document.createElement('span');
  root.className = 'ios-avatar ios-avatar-' + shape;
  root.style.width = size + 'px';
  root.style.height = size + 'px';
  root.style.fontSize = Math.max(12, Math.round(size * 0.4)) + 'px';
  root.setAttribute('role', 'img');

  function initialOf(name) {
    var s = String(name || '').trim();
    if (!s) return '?';
    // 按 unicode 码位取首字（兼容 emoji / 代理对）
    var first = null;
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      if (code >= 0xD800 && code <= 0xDBFF && i + 1 < s.length) {
        first = s.slice(i, i + 2); i++;
      } else {
        first = s.charAt(i);
      }
      if (first) break;
    }
    return first || '?';
  }

  var PALETTE = ['#0A84FF', '#34C759', '#FF9500', '#FF3B30', '#AF52DE', '#FF2D55', '#5AC8FA', '#FFCC00'];
  function colorOf(name) {
    var s = String(name || '');
    var sum = 0;
    for (var i = 0; i < s.length; i++) sum = (sum * 31 + s.charCodeAt(i)) % 997;
    return PALETTE[sum % PALETTE.length];
  }

  var initials = initialOf(opts.name);
  root.textContent = initials;
  root.style.background = colorOf(opts.name);
  root.style.color = '#fff';

  if (opts.src) {
    var img = document.createElement('img');
    img.alt = opts.name || 'avatar';
    img.className = 'ios-avatar-img';
    img.src = opts.src;
    img.style.width = '100%';
    img.style.height = '100%';
    var onLoad = function() {
      root.textContent = '';
      root.style.background = 'transparent';
      img.style.display = 'block';
    };
    var onError = function() {
      img.style.display = 'none';
      root.textContent = initials;
      root.style.background = colorOf(opts.name);
    };
    img.addEventListener('load', onLoad);
    img.addEventListener('error', onError);
    img.style.display = 'none';
    root.appendChild(img);
    var frag = {
      root: root,
      update: function(fn) { if (typeof fn === 'function') fn(root); },
      destroy: function() {
        img.removeEventListener('load', onLoad);
        img.removeEventListener('error', onError);
        if (root.parentNode) root.parentNode.removeChild(root);
      }
    };
    return frag;
  }

  if (opts.badge) {
    var badge = _el('span', 'ios-avatar-badge', { text: String(opts.badge) });
    root.appendChild(badge);
  }
  return _makeFragment(root, []);
}

// 通知横幅：options = { title, message, icon, variant: 'default'|'info'|'success'|'warning'|'danger',
//   actionLabel, onAction }
function banner(options) {
  var opts = options || {};
  var root = _el('div', 'ios-banner ios-banner-' + (opts.variant || 'default'));
  var cleanups = [];

  if (opts.icon) {
    root.appendChild(_el('i', opts.icon + ' ios-banner-icon'));
  }
  var textBox = _el('div', 'ios-banner-text');
  if (opts.title) {
    textBox.appendChild(_el('div', 'ios-banner-title', { text: opts.title }));
  }
  if (opts.message) {
    textBox.appendChild(_el('div', 'ios-banner-message', { text: opts.message }));
  }
  root.appendChild(textBox);

  if (opts.actionLabel && typeof opts.onAction === 'function') {
    var btn = _el('button', 'ios-banner-action', { type: 'button', text: opts.actionLabel });
    var h = function(e) { opts.onAction(e); };
    btn.addEventListener('click', h);
    cleanups.push(function() { btn.removeEventListener('click', h); });
    root.appendChild(btn);
  }

  var frag = _makeFragment(root, cleanups);
  frag.update = function(fn) { if (typeof fn === 'function') fn(root); };
  return frag;
}

// ============================================================
// 样式注入：把片段的样式以 <style> 注入到 document.head（只注入一次）
// 说明：片段样式使用 --ci-* / 旧别名变量，因此自动跟随主题。
//       第三方无需引入任何 CSS 文件。
// ============================================================
var _styleInjected = false;

function ensureStyles() {
  if (_styleInjected || typeof document === 'undefined') return;
  if (document.getElementById('ci-sdk-ui-styles')) {
    _styleInjected = true;
    return;
  }
  var css = [
    /* 按钮 */
    '.ios-btn{border:0;min-height:44px;cursor:pointer;font-family:var(--font-family);font-weight:var(--font-weight-semibold);border-radius:var(--radius-pill);transition:opacity var(--duration-fast) var(--ease-standard),transform var(--duration-fast) var(--ease-standard);-webkit-tap-highlight-color:transparent}',
    '.ios-btn:active:not(:disabled){opacity:.8;transform:scale(.97)}',
    '.ios-btn:disabled{opacity:.4;cursor:not-allowed}',
    '.ios-btn-sm{padding:8px 14px;font-size:var(--font-size-footnote)}',
    '.ios-btn-md{padding:10px 16px;font-size:var(--font-size-body)}',
    '.ios-btn-lg{padding:14px 22px;font-size:var(--font-size-headline)}',
    '.ios-btn-filled{background:var(--primary-color);color:#fff}',
    '.ios-btn-tinted{background:rgba(120,120,128,0.12);color:var(--primary-color)}',
    '.ios-btn-plain{background:transparent;color:var(--primary-color)}',
    '.ios-btn-destructive{background:transparent;color:#ff3b30}',
    /* 卡片 */
    '.ios-card{background:var(--card-bg,rgba(120,120,128,0.12));border-radius:var(--ci-radius-group,var(--radius-xl));overflow:hidden}',
    '.ios-card-padded{padding:var(--spacing-md)}',
    '.ios-card-title{font-size:var(--font-size-headline);font-weight:var(--font-weight-semibold);color:var(--text-primary)}',
    '.ios-card-subtitle{font-size:var(--font-size-footnote);color:var(--text-secondary);margin-top:2px}',
    '.ios-card-body{margin-top:var(--spacing-sm);color:var(--text-primary);font-size:var(--font-size-body)}',
    /* 列表 */
    '.ios-list{background:var(--card-bg,rgba(120,120,128,0.12));border-radius:var(--ci-radius-group,var(--radius-xl));overflow:hidden}',
    '.ios-list-item{display:flex;align-items:center;justify-content:space-between;padding:12px var(--spacing-md);border-bottom:.5px solid var(--separator-color);min-height:44px}',
    '.ios-list-item:last-child{border-bottom:0}',
    '.ios-list-item-tappable{cursor:pointer}',
    '.ios-list-item-tappable:active{background:var(--hover-bg,rgba(0,0,0,.04))}',
    '.ios-list-item-main{display:flex;align-items:center;min-width:0;flex:1}',
    '.ios-list-item-icon{margin-right:10px;color:var(--primary-color);font-size:16px;width:20px;text-align:center}',
    '.ios-list-item-text{min-width:0;flex:1}',
    '.ios-list-item-title{font-size:var(--font-size-body);color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.ios-list-item-subtitle{font-size:var(--font-size-footnote);color:var(--text-secondary);margin-top:2px}',
    '.ios-list-item-right{display:flex;align-items:center;flex-shrink:0}',
    '.ios-list-item-right>*+*{margin-left:6px}',
    '.ios-list-item-value{font-size:var(--font-size-body);color:var(--text-secondary)}',
    '.ios-list-item-chevron{font-size:12px;color:var(--text-tertiary,#c7c7cc)}',
    /* 徽标 */
    '.ios-badge{display:inline-block;padding:2px 8px;border-radius:var(--radius-pill,9999px);font-size:var(--font-size-caption1);font-weight:var(--font-weight-medium)}',
    '.ios-badge-default{background:rgba(120,120,128,0.12);color:var(--text-secondary)}',
    '.ios-badge-success{background:rgba(52,199,89,.15);color:#34c759}',
    '.ios-badge-warning{background:rgba(255,149,0,.15);color:#ff9500}',
    '.ios-badge-danger{background:rgba(255,59,48,.15);color:#ff3b30}',
    /* 分段控件 */
    '.ios-segmented{display:inline-flex;background:rgba(120,120,128,0.12);border-radius:var(--radius-sm);padding:2px}',
    '.ios-segmented-item{border:0;min-height:44px;background:transparent;padding:8px 14px;font-size:var(--font-size-footnote);font-family:var(--font-family);color:var(--text-primary);cursor:pointer;border-radius:calc(var(--radius-sm) - 2px);transition:background var(--duration-fast) var(--ease-standard)}',
    '.ios-segmented-item.is-active{background:var(--card-bg,#fff);font-weight:var(--font-weight-semibold);box-shadow:0 1px 3px rgba(0,0,0,.1)}',
    /* 开关 */
    '.ios-switch-wrap{display:inline-flex;align-items:center;cursor:pointer}',
    '.ios-switch-wrap>*+*{margin-left:8px}',
    '.ios-switch-input{position:absolute;opacity:0;width:0;height:0}',
    '.ios-switch-track{position:relative;display:inline-block;width:51px;height:31px;background:var(--separator-color);border-radius:var(--radius-pill,9999px);transition:background var(--duration-normal) var(--ease-standard)}',
    '.ios-switch-knob{position:absolute;top:2px;left:2px;width:27px;height:27px;background:#fff;border-radius:50%;box-shadow:0 1px 3px rgba(0,0,0,.2);transition:transform var(--duration-normal) var(--ease-standard)}',
    '.ios-switch-input:checked+.ios-switch-track{background:#34c759}',
    '.ios-switch-input:checked+.ios-switch-track .ios-switch-knob{transform:translateX(20px)}',
    '.ios-switch-label{font-size:var(--font-size-body);color:var(--text-primary)}',
    /* 搜索栏 */
    '.ios-search-bar{display:flex;align-items:center;background:var(--input-bg,rgba(120,120,128,0.12));border-radius:var(--radius-sm);padding:8px 12px}',
    '.ios-search-bar>*+*{margin-left:8px}',
    '.ios-search-bar-icon{color:var(--text-tertiary,#c7c7cc);font-size:14px}',
    '.ios-search-bar-input{flex:1;border:0;background:transparent;outline:none;font-size:var(--font-size-body);font-family:var(--font-family);color:var(--text-primary)}',
    /* 空状态 */
    '.ios-empty-state{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:40px 20px;text-align:center}',
    '.ios-empty-state-icon{font-size:40px;color:var(--text-tertiary,#c7c7cc);margin-bottom:12px}',
    '.ios-empty-state-title{font-size:var(--font-size-headline);font-weight:var(--font-weight-semibold);color:var(--text-primary);margin-bottom:6px}',
    '.ios-empty-state-desc{font-size:var(--font-size-footnote);color:var(--text-secondary);margin-bottom:16px;max-width:280px}',
    /* 加载：循环动画用 linear（§5.5.1 第 9 项豁免）——匀速旋转才自然，缓动会「一冲一停」 */
    '.ios-spinner-wrap{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px}',
    '.ios-spinner-wrap>*+*{margin-top:10px}',
    '.ios-spinner{width:28px;height:28px;border:3px solid var(--separator-color);border-top-color:var(--primary-color);border-radius:50%;animation:ci-sdk-spin .8s linear infinite}',
    '.ios-spinner-text{font-size:var(--font-size-footnote);color:var(--text-secondary)}',
    '@keyframes ci-sdk-spin{to{transform:rotate(360deg)}}',
    /* 提示条 */
    '.ios-toast{display:inline-block;padding:8px 14px;border-radius:var(--radius-sm);font-size:var(--font-size-footnote);background:rgba(120,120,128,0.12);color:var(--text-primary)}',
    '.ios-toast-success{background:rgba(52,199,89,.15);color:#34c759}',
    '.ios-toast-warning{background:rgba(255,149,0,.15);color:#ff9500}',
    '.ios-toast-danger{background:rgba(255,59,48,.15);color:#ff3b30}',
    /* 区块标题 */
    '.ios-section-title{font-size:var(--font-size-footnote);font-weight:var(--font-weight-medium);color:var(--text-secondary);text-transform:uppercase;letter-spacing:.4px;padding:0 var(--spacing-xs);margin-bottom:6px}',
    /* 工具栏 */
    '.ios-toolbar{display:flex;align-items:center;padding:6px;background:var(--nav-bg);border-top:.5px solid var(--separator-color)}',
    '.ios-toolbar>*+*{margin-left:4px}',
    '.ios-toolbar-item{flex:1;display:flex;flex-direction:column;align-items:center;border:0;background:transparent;padding:6px;cursor:pointer;color:var(--text-secondary);font-family:var(--font-family);font-size:var(--font-size-caption2)}',
    '.ios-toolbar-item>*+*{margin-top:2px}',
    '.ios-toolbar-item.is-active{color:var(--primary-color)}',
    /* 输入框 */
    '.ios-input-wrap{display:flex;flex-direction:column}',
    '.ios-input-wrap>*+*{margin-top:6px}',
    '.ios-input-label{font-size:var(--font-size-footnote);color:var(--text-secondary)}',
    '.ios-input{box-sizing:border-box;width:100%;padding:10px 12px;border:0;border-radius:var(--radius-sm);background:var(--input-bg,rgba(120,120,128,0.12));color:var(--text-primary);font-size:var(--font-size-body);font-family:var(--font-family);outline:none;-webkit-appearance:none}',
    '.ios-input:focus{box-shadow:0 0 0 2px var(--primary-color)}',
    '.ios-input:disabled{opacity:.5}',
    '.ios-input-multiline{resize:vertical;min-height:64px;line-height:1.5}',
    /* 进度条 */
    '.ios-progress-wrap{display:flex;flex-direction:column}',
    '.ios-progress-wrap>*+*{margin-top:6px}',
    '.ios-progress-track{width:100%;height:6px;border-radius:var(--radius-pill,9999px);background:var(--separator-color);overflow:hidden;position:relative}',
    '.ios-progress-bar{height:100%;width:0;border-radius:inherit;background:var(--primary-color);transition:width var(--duration-normal) var(--ease-standard)}',
    '.ios-progress-bar.is-indeterminate{width:36%;animation:ci-sdk-progress 1.2s ease-in-out infinite}',
    '.ios-progress-caption{font-size:var(--font-size-caption1);color:var(--text-secondary)}',
    '@keyframes ci-sdk-progress{0%{transform:translateX(-100%)}100%{transform:translateX(380%)}}',
    /* 骨架屏 */
    '.ios-skeleton{display:flex;flex-direction:column;padding:4px 0}',
    '.ios-skeleton>*+*{margin-top:10px}',
    '.ios-skeleton-block{background:linear-gradient(90deg,var(--separator-color) 25%,rgba(120,120,128,.08) 37%,var(--separator-color) 63%);background-size:400% 100%;border-radius:var(--radius-sm);animation:ci-sdk-shimmer 1.4s ease infinite}',
    '.ios-skeleton-avatar{width:44px;height:44px;border-radius:50%}',
    '.ios-skeleton-title{width:45%;height:16px}',
    '.ios-skeleton-line{height:12px}',
    '@keyframes ci-sdk-shimmer{0%{background-position:100% 0}100%{background-position:0 0}}',
    /* 头像 */
    '.ios-avatar{position:relative;display:inline-flex;align-items:center;justify-content:center;overflow:hidden;font-weight:var(--font-weight-semibold);background:rgba(120,120,128,0.12);color:#fff;flex-shrink:0;user-select:none}',
    '.ios-avatar-circle{border-radius:50%}',
    '.ios-avatar-rounded{border-radius:12px}',
    '.ios-avatar-square{border-radius:3px}',
    '.ios-avatar-img{object-fit:cover;border-radius:inherit;display:block}',
    '.ios-avatar-badge{position:absolute;right:-4px;bottom:-4px;min-width:16px;height:16px;padding:0 4px;border-radius:var(--radius-pill,9999px);background:#ff3b30;color:#fff;font-size:10px;line-height:16px;text-align:center;box-sizing:border-box}',
    /* 通知横幅 */
    '.ios-banner{display:flex;align-items:flex-start;padding:12px 14px;border-radius:var(--radius-md,12px);background:var(--card-bg,rgba(120,120,128,0.12));color:var(--text-primary);font-size:var(--font-size-footnote);line-height:1.45}',
    '.ios-banner>*+*{margin-left:10px}',
    '.ios-banner-icon{font-size:16px;margin-top:1px;flex-shrink:0}',
    '.ios-banner-text{flex:1;min-width:0}',
    '.ios-banner-title{font-weight:var(--font-weight-semibold)}',
    '.ios-banner-message{color:var(--text-secondary)}',
    '.ios-banner-action{border:0;background:transparent;color:var(--primary-color);font-size:var(--font-size-footnote);font-weight:var(--font-weight-semibold);font-family:var(--font-family);cursor:pointer;padding:0;margin-left:auto;flex-shrink:0;white-space:nowrap}',
    '.ios-banner-info{background:rgba(10,132,255,.12)}',
    '.ios-banner-info .ios-banner-icon{color:#0a84ff}',
    '.ios-banner-success{background:rgba(52,199,89,.15)}',
    '.ios-banner-success .ios-banner-icon{color:#34c759}',
    '.ios-banner-warning{background:rgba(255,149,0,.15)}',
    '.ios-banner-warning .ios-banner-icon{color:#ff9500}',
    '.ios-banner-danger{background:rgba(255,59,48,.15)}',
    '.ios-banner-danger .ios-banner-icon{color:#ff3b30}'
  ].join('');

  var style = document.createElement('style');
  style.id = 'ci-sdk-ui-styles';
  style.appendChild(document.createTextNode(css));
  document.head.appendChild(style);
  _styleInjected = true;
}

// 顶部导航栏（对标 iOS UINavigationBar / Android TopAppBar）
// options = { title, subtitle, back: { label, onClick }, actions: [{ label, icon, onClick }] }
// 样式全部内联：不依赖注入的 CSS，任何主题下都能直接用。
function navbar(options) {
  var opts = options || {};
  var root = document.createElement('div');
  root.setAttribute('style', [
    'display:flex', 'align-items:center', 'gap:10px', 'padding:10px 14px', 'box-sizing:border-box',
    'background:var(--card-bg, #FFFFFF)', 'color:var(--text-primary, #111827)',
    'border-bottom:1px solid var(--hairline, rgba(120,120,128,0.18))',
    'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif',
    'min-height:48px'
  ].join(';'));

  var cleanups = [];

  function actionBtn(cfg) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = (cfg.icon ? cfg.icon + ' ' : '') + (cfg.label || '');
    b.setAttribute('style', [
      'border:none', 'background:transparent', 'cursor:pointer', 'font-family:inherit',
      'color:var(--primary-color, #0A84FF)', 'font-size:15px', 'padding:6px 4px'
    ].join(';'));
    if (typeof cfg.onClick === 'function') {
      var h = function (e) { cfg.onClick(e); };
      b.addEventListener('click', h);
      cleanups.push(function () { b.removeEventListener('click', h); });
    }
    return b;
  }

  if (opts.back) {
    var back = actionBtn({ label: opts.back.label || '返回', icon: '‹', onClick: opts.back.onClick });
    root.appendChild(back);
  }

  var titleWrap = document.createElement('div');
  titleWrap.setAttribute('style', 'flex:1;min-width:0;text-align:' + (opts.back ? 'left' : 'center') + ';');
  var titleEl = document.createElement('div');
  titleEl.setAttribute('style', 'font-size:16px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;');
  titleEl.textContent = opts.title || '';
  titleWrap.appendChild(titleEl);

  var subEl = null;
  if (opts.subtitle) {
    subEl = document.createElement('div');
    subEl.setAttribute('style', 'font-size:11px;opacity:0.6;margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;');
    subEl.textContent = opts.subtitle;
    titleWrap.appendChild(subEl);
  }
  root.appendChild(titleWrap);

  var actions = Array.isArray(opts.actions) ? opts.actions : [];
  for (var i = 0; i < actions.length; i++) {
    root.appendChild(actionBtn(actions[i] || {}));
  }

  var frag = _makeFragment(root, cleanups);
  // update 传 { title, subtitle } 即可刷新标题，不必重建整条导航
  frag.update = function (fn) {
    if (typeof fn !== 'function') return;
    var next = fn({ title: opts.title || '', subtitle: opts.subtitle || '' }) || {};
    if (next.title !== undefined) titleEl.textContent = String(next.title);
    if (next.subtitle !== undefined && subEl) subEl.textContent = String(next.subtitle);
  };
  return frag;
}

// 底部抽屉（对标 iOS sheet / Android BottomSheet）
// options = { title, message, content（节点或文本）, actions: [{ label, variant, onClick }], onClose }
// 返回 { root, open, close, destroy }：open/close 带过渡，点遮罩或「取消」都会关闭。
function sheet(options) {
  var opts = options || {};
  var cleanups = [];

  var mask = document.createElement('div');
  mask.setAttribute('style', [
    'position:fixed', 'top:0','right:0','bottom:0','left:0', 'z-index:60000', 'background:rgba(0,0,0,0.42)',
    'display:flex', 'align-items:flex-end', 'justify-content:center',
    'opacity:0', 'transition:opacity .18s ease'
  ].join(';'));

  var panel = document.createElement('div');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('style', [
    'width:100%', 'max-width:520px', 'box-sizing:border-box', 'padding:18px 16px 22px',
    'background:var(--card-bg, #FFFFFF)', 'color:var(--text-primary, #111827)',
    'border-radius:18px 18px 0 0', 'box-shadow:0 -12px 40px rgba(0,0,0,0.28)',
    'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif',
    'transform:translateY(100%)', 'transition:transform .22s cubic-bezier(.32,.72,0,1)'
  ].join(';'));

  if (opts.title) {
    var t = document.createElement('div');
    t.setAttribute('style', 'font-size:16px;font-weight:600;margin-bottom:6px;text-align:center;');
    t.textContent = opts.title;
    panel.appendChild(t);
  }
  if (opts.message) {
    var m = document.createElement('div');
    m.setAttribute('style', 'font-size:13px;line-height:1.5;opacity:0.72;margin-bottom:14px;text-align:center;');
    m.textContent = opts.message;
    panel.appendChild(m);
  }
  if (opts.content) {
    var box = document.createElement('div');
    box.setAttribute('style', 'margin-bottom:14px;');
    if (typeof opts.content === 'string') box.textContent = opts.content;
    else box.appendChild(opts.content);
    panel.appendChild(box);
  }

  function close() {
    if (!mask.parentNode) return;
    mask.style.opacity = '0';
    panel.style.transform = 'translateY(100%)';
    var timer = setTimeout(function () {
      try { if (mask.parentNode) mask.parentNode.removeChild(mask); } catch (e) {}
    }, 220);
    try {
      if (typeof opts.onClose === 'function') opts.onClose();
    } catch (e) {}
    cleanups.push(function () { clearTimeout(timer); });
  }

  var actions = Array.isArray(opts.actions) ? opts.actions : [];
  for (var i = 0; i < actions.length; i++) {
    (function (cfg) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = cfg.label || '';
      var destructive = cfg.variant === 'destructive';
      b.setAttribute('style', [
        'display:block', 'width:100%', 'padding:13px', 'margin-top:8px', 'border:none',
        'border-radius:12px', 'cursor:pointer', 'font-family:inherit', 'font-size:15px', 'font-weight:600',
        destructive
          ? 'background:rgba(255,59,48,0.12);color:rgb(255,59,48);'
          : (cfg.variant === 'plain'
            ? 'background:transparent;color:var(--text-primary,#111827);opacity:0.65;'
            : 'background:var(--primary-color, #0A84FF);color:#fff;')
      ].join(';'));
      var h = function () {
        var keep = true;
        try {
          if (typeof cfg.onClick === 'function') keep = cfg.onClick() !== false;
        } catch (e) {}
        if (keep) close();
      };
      b.addEventListener('click', h);
      cleanups.push(function () { b.removeEventListener('click', h); });
      panel.appendChild(b);
    })(actions[i] || {});
  }

  var maskClick = function (e) {
    if (e && e.target === mask) close();
  };
  mask.addEventListener('click', maskClick);
  cleanups.push(function () { mask.removeEventListener('click', maskClick); });

  mask.appendChild(panel);

  return {
    root: mask,
    open: function () {
      if (!mask.parentNode) document.body.appendChild(mask);
      // 两帧后再改样式，保证过渡真的播放（同帧改会被合并）
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          mask.style.opacity = '1';
          panel.style.transform = 'translateY(0)';
        });
      });
      return this;
    },
    close: close,
    destroy: function () {
      (cleanups || []).forEach(function (fn) { try { fn(); } catch (e) {} });
      try { if (mask.parentNode) mask.parentNode.removeChild(mask); } catch (e) {}
    }
  };
}

// 对外 API
var ui = {
  button: button,
  card: card,
  list: list,
  badge: badge,
  segmented: segmented,
  toggle: toggle,
  searchBar: searchBar,
  emptyState: emptyState,
  spinner: spinner,
  toast: toast,
  sectionTitle: sectionTitle,
  toolbar: toolbar,
  // 表单与反馈（1.8.0）
  input: input,
  progress: progress,
  skeleton: skeleton,
  avatar: avatar,
  banner: banner,
  // 顶部导航栏 + 底部抽屉（对标 UINavigationBar / BottomSheet）
  navbar: navbar,
  sheet: sheet,
  // 逃生舱：允许直接创建元素（高级用法）
  el: _el,
  ensureStyles: ensureStyles
};

export {
  ui,
  ensureStyles
};
