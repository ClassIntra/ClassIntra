<template>
  <div class="browser-page" :class="{ 'browser-fullscreen': isFullscreen }">
    <!-- 顶栏独立成行：导航、地址与工具占用自己的高度，网页从顶栏下方开始。
         参考 Safari：chrome 不压在网页上，站点自己的吸顶导航不会被按钮遮住。
         窄屏仍两行排列，所有工具可横向访问。 -->
    <div v-if="!isFullscreen" class="browser-toolbar" :class="{ 'browser-toolbar--no-address': hideAddressBar }" role="toolbar" aria-label="浏览器工具栏">
      <div v-floating-controls class="browser-navigation">
      <button class="icon-btn browser-btn" @click="goBack" title="返回" aria-label="返回">
        <i class="fa-solid fa-chevron-left"></i>
      </button>
      <!-- 网页代理开关（手动）：默认直连，点一下才让站点经代理转发加速。
           不再自动代理——是否多绕一层由使用者自己决定，局域网 / 内网地址也可手动开启 -->
      <button
        v-if="proxyAvailable && !compatMode"
        class="icon-btn browser-btn browser-proxy-btn"
        :class="{ active: proxyEnabled }"
        @click="toggleProxy"
        :title="proxyEnabled ? '网页代理已开启（点击改为直连）' : '网页代理未开启（点击开启加速）'"
        :aria-label="proxyEnabled ? '关闭网页代理' : '开启网页代理'"
        :aria-pressed="proxyEnabled ? 'true' : 'false'"
      >
        <i class="fa-solid fa-bolt"></i>
      </button>
      <!-- 兼容模式标识：由服务器端真实浏览器渲染后以画面流回传 -->
      <span
        v-if="compatMode"
        class="browser-proxy-chip browser-compat-chip"
        title="兼容模式：页面由服务器端真实浏览器渲染，可绕过部分站点的脚本挑战"
      >
        <i class="fa-solid fa-shield-halved"></i>
        <span>兼容</span>
      </span>
      </div>
      <div v-if="!hideAddressBar" v-optical-glass class="browser-address">
      <div class="browser-url-wrap">
        <i class="fa-solid fa-globe browser-url-icon"></i>
        <input
          ref="urlInput"
          aria-label="网址或搜索关键词"
          v-model="urlText"
          class="browser-url-input"
          placeholder="输入网址或搜索..."
          @keydown.enter="navigateTo(urlText)"
        />
        <button v-if="urlText" class="browser-url-clear" @click="urlText = ''" aria-label="清除">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
      <button v-if="!hideAddressBar" class="capsule-btn browser-go-btn" @click="onCompatGo" :disabled="!urlText.trim()" :title="compatReloadMode ? '刷新' : '转到'" :aria-label="compatReloadMode ? '刷新网页' : '转到网址'">
        <i :class="compatReloadMode ? 'fa-solid fa-rotate-right' : 'fa-solid fa-arrow-right'"></i>
      </button>
      </div>
      <div v-floating-controls class="browser-tools" role="group" aria-label="网页工具">
      <div class="browser-tools-scroll">
      <button v-if="!hideAddressBar" class="icon-btn browser-btn browser-bookmark-btn" :class="{ bookmarked: isBookmarked }" @click="toggleBookmark" title="收藏" aria-label="收藏">
        <i :class="isBookmarked ? 'fa-solid fa-star' : 'fa-regular fa-star'"></i>
      </button>
      <button v-if="currentUrl" class="icon-btn browser-btn browser-share-btn" :class="{ active: showShareCapsule }" @click="toggleShareCapsule" title="分享" aria-label="分享">
        <i class="fa-solid fa-share-nodes"></i>
      </button>
      <!-- 兼容模式入口：仅当服务端具备无头渲染能力时出现。
           用于少数被脚本挑战 / WAF 拦截、普通改写无法正常打开的站点 -->
      <button v-if="compatCapable" class="icon-btn browser-btn browser-compat-btn" :class="{ active: compatMode }" @click="toggleCompat" :title="compatMode ? '退出兼容模式' : '兼容模式（真实浏览器渲染，适合被拦截的站点）'" :aria-label="compatMode ? '退出兼容模式' : '兼容模式'">
        <i class="fa-solid fa-shield-halved"></i>
      </button>
      <!-- 兼容模式声音开关：默认关闭。开启后服务端采集页面声音（含 CDN 音源）经通道回传，
           有声音时按钮会轻微脉动，便于确认「确实在出声」 -->
      <button v-if="compatMode" class="icon-btn browser-btn browser-audio-btn" :class="{ active: compatAudio, pulsing: compatAudioActive }" :disabled="!compatAudioSupported" @click="toggleCompatAudio" :title="compatAudioSupported ? (compatAudio ? '关闭声音' : '开启声音') : '当前页面无法采集声音'" :aria-label="compatAudio ? '关闭声音' : '开启声音'" :aria-pressed="compatAudio ? 'true' : 'false'">
        <i :class="compatAudio ? 'fa-solid fa-volume-high' : 'fa-solid fa-volume-xmark'"></i>
      </button>
      <!-- 云游戏：帧率优先，自适应分辨率与码率，开启时自动全屏 -->
      <button v-if="compatMode" class="icon-btn browser-btn browser-game-btn" :class="{ active: compatGame }" :disabled="compatGameBusy" @click="toggleCompatGame" :title="compatGame ? '退出云游戏模式' : '云游戏模式（优先 60fps，自动全屏）'" :aria-label="compatGame ? '退出云游戏模式' : '云游戏模式'" :aria-pressed="compatGame ? 'true' : 'false'">
        <i class="fa-solid fa-gauge-high"></i>
      </button>
      <button class="icon-btn browser-btn" @click="toggleFullscreen" :title="isFullscreen ? '退出全屏' : '全屏'" :aria-label="isFullscreen ? '退出全屏' : '全屏'">
        <i :class="isFullscreen ? 'fa-solid fa-compress' : 'fa-solid fa-expand'"></i>
      </button>
      <!-- 性能面板开关：显示帧率 / 延迟 / 编码解码耗时，纯诊断，不参与渲染逻辑 -->
      <button v-if="compatMode" class="icon-btn browser-btn browser-stats-btn" :class="{ active: showCompatStats }" @click="showCompatStats = !showCompatStats" :title="showCompatStats ? '隐藏性能信息' : '性能信息'" :aria-label="showCompatStats ? '隐藏性能信息' : '性能信息'" :aria-pressed="showCompatStats ? 'true' : 'false'">
        <i class="fa-solid fa-chart-simple"></i>
      </button>
      </div>
    </div>

      <!-- 分享面板：锚定在顶栏下方，展开时也不再压住网页正文 -->
      <transition name="capsule-slide">
        <div v-if="showShareCapsule && currentUrl" class="share-capsule" @click.self="showShareCapsule = false">
          <div class="capsule-inner">
            <div class="capsule-url" :title="currentUrl">{{ currentUrl }}</div>
            <div class="capsule-actions">
              <button class="capsule-btn capsule-to-chat" @click="shareToChat">
                <i class="fa-solid fa-comment-dots"></i>
                <span>分享到聊天</span>
              </button>
              <button class="capsule-btn capsule-to-community" @click="shareToCommunity">
                <i class="fa-solid fa-users"></i>
                <span>分享到社区</span>
              </button>
            </div>
          </div>
        </div>
      </transition>
    </div>

    <!-- 主内容区 -->
    <div v-if="currentUrl" ref="browserContent" class="browser-content">
      <!-- 快页硬性入口：所有活动页都由宿主兜一个「返回公告」，页面自身没有导航也能退出 -->
      <button v-if="isQuickpageView" type="button" class="quickpage-back" @click="backToAnnouncements" title="返回公告" aria-label="返回公告">
        <i class="fa-solid fa-chevron-left" aria-hidden="true"></i>
      </button>
      <!-- 兼容模式：服务器端无头浏览器渲染的画面流（canvas 承载，输入回灌） -->
      <canvas
        v-if="compatMode"
        ref="compatCanvas"
        class="browser-iframe browser-compat-canvas"
        tabindex="0"
        @mousemove="onCompatMouseMove"
        @mousedown="onCompatMouseDown"
        @mouseup="onCompatMouseUp"
        @wheel.prevent="onCompatWheel"
        @keydown="onCompatKeyDown"
        @keyup="onCompatKeyUp"
        @touchstart.prevent="onCompatTouchStart"
        @touchmove.prevent="onCompatTouchMove"
        @touchend.prevent="onCompatTouchEnd"
        @touchcancel.prevent="onCompatTouchCancel"
      ></canvas>
      <!-- 全屏时的退出入口：顶栏在全屏下整条隐藏，游戏里必须有一个摸得到的出口。
           尺寸压到 36px、半透明，尽量不挡游戏 HUD -->
      <button
        v-if="compatMode && isFullscreen"
        type="button"
        class="browser-compat-fullscreen-exit"
        title="退出全屏"
        aria-label="退出全屏"
        @click="toggleFullscreen"
      >
        <i class="fa-solid fa-compress" aria-hidden="true"></i>
      </button>
      <!-- 性能面板：帧率 / 估算延迟 / 各段耗时。pointer-events:none，完全不挡页面与游戏操作 -->
      <div
        v-if="compatMode && showCompatStats"
        class="browser-compat-stats"
        :class="'tone-' + compatLatencyTone"
      >
        <div class="stats-row stats-main">
          <span class="stats-fps">{{ compatStats.fps.toFixed(0) }}fps</span>
          <span class="stats-dim">{{ compatStats.width }}×{{ compatStats.height }}</span>
        </div>
        <div class="stats-row stats-latency">延迟 ≈ {{ compatLatency }}ms</div>
        <div class="stats-row stats-detail">
          网络 {{ Math.round((compatRtt || 0) / 2) }} · 编码 {{ compatStats.encodeMs.toFixed(0) }} · 解码 {{ compatStats.decodeMs.toFixed(0) }} · 响应 {{ compatStats.inputMs.toFixed(0) }}
        </div>
      </div>
      <!-- 正在浏览：iframe -->
      <iframe
        v-if="!compatMode"
        ref="browserFrame"
        :src="frameSrc || currentUrl"
        class="browser-iframe"
        title="网页内容"
        sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-modals allow-popups-to-escape-sandbox"
        allow="clipboard-read; clipboard-write"
        @load="onIframeLoad"
      ></iframe>
      <!-- 兼容模式异常提示：只影响兼容模式，可直接退出回到普通浏览 -->
      <div v-if="compatMode && compatError" class="browser-compat-error">
        <i class="fa-solid fa-triangle-exclamation"></i>
        <span>{{ compatError }}</span>
        <button class="capsule-btn browser-compat-exit" @click="exitCompat">退出兼容模式</button>
      </div>
      <!-- 云游戏画质切换回执：点完按钮立刻显示实际编码尺寸 / 帧率，
           避免「点了没反应」的错觉（服务端无响应时也会明确提示） -->
      <div v-if="compatMode && compatGameTip" class="browser-compat-error browser-game-tip">
        <i class="fa-solid fa-gauge-high"></i>
        <span>{{ compatGameTip }}</span>
      </div>
      <!-- 移动端文字输入：画面流无法唤起系统键盘，用悬浮按钮 + 输入条代劳。
           云游戏模式下隐藏这个按钮：它压在手势区 / 技能键上，误触代价太高 -->
      <template v-if="compatMode && compatTouch && !compatGame">
        <button
          v-if="!compatKeyboardOpen"
          class="browser-compat-kbd-btn"
          title="输入文字"
          aria-label="输入文字"
          @click="toggleCompatKeyboard"
        >
          <i class="fa-solid fa-keyboard"></i>
        </button>
        <div v-else class="browser-compat-inputbar">
          <input
            ref="compatTextInput"
            v-model="compatText"
            class="browser-compat-text"
            type="text"
            placeholder="输入后发送到网页…"
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            @input="onCompatTextInput"
            @keydown="onCompatTextKeydown"
            @compositionstart="onCompatCompositionStart"
            @compositionend="onCompatCompositionEnd"
          />
          <button class="browser-compat-kbd-send" title="发送" aria-label="发送" @click="onCompatTextSend">
            <i class="fa-solid fa-arrow-up"></i>
          </button>
          <button class="browser-compat-kbd-close" title="收起" aria-label="收起键盘" @click="toggleCompatKeyboard">
            <i class="fa-solid fa-keyboard"></i>
          </button>
        </div>
      </template>
      <!-- 加载指示器：外网站点走代理转发，首次加载需要与目标站点建连，
          期间 iframe 为空白，这里给出进度反馈，避免被误认为「白屏卡死」 -->
      <div v-if="iframeLoading" class="browser-loading">
        <div class="browser-loading-spinner"></div>
        <div class="browser-loading-text">{{ iframeSlow ? '外网站点加载较慢，正在与目标站点建立连接…' : '正在加载…' }}</div>
        <!-- 显示目标站点与已等待秒数：让「慢」可被感知为「仍在进行」，而非卡死 -->
        <div v-if="currentHost" class="browser-loading-host">
          {{ currentHost }}<span v-if="iframeSlow"> · 已等待 {{ loadSeconds }}s</span>
        </div>
      </div>
    </div>
    <div v-else class="browser-home">
      <!-- 首页设置区 -->
      <div class="browser-homepage-bar">
        <div class="homepage-left">
          <i class="fa-solid fa-house"></i>
          <span v-if="homepage" class="homepage-url">{{ homepage }}</span>
          <span v-else class="homepage-hint">未设置首页</span>
        </div>
        <div class="homepage-actions">
          <button v-if="homepage" class="icon-btn icon-btn--sm homepage-btn" @click="navigateTo(homepage)" title="打开首页" aria-label="打开首页">
            <i class="fa-solid fa-play"></i>
          </button>
          <button class="icon-btn icon-btn--sm homepage-btn" @click="showHomepageInput = !showHomepageInput" :title="homepage ? '修改首页' : '设置首页'" :aria-label="homepage ? '修改首页' : '设置首页'">
            <i class="fa-solid fa-pen"></i>
          </button>
          <button v-if="homepage" class="icon-btn icon-btn--sm icon-btn--danger homepage-btn" @click="clearHomepage" title="清除首页" aria-label="清除首页">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
      </div>
      <div v-if="showHomepageInput" class="homepage-input-row">
        <input
          ref="homepageInput"
          v-model="homepageDraft"
          class="ios-input homepage-input"
          placeholder="输入首页网址，如 https://baidu.com"
          @keydown.enter="saveHomepage"
          @keydown.escape="showHomepageInput = false"
        />
        <button class="capsule-btn homepage-save-btn" @click="saveHomepage">保存</button>
      </div>

      <!-- 首页：历史 + 书签（iPadOS Segmented Control 风格） -->
      <div class="browser-tabs">
        <div class="segmented-control browser-segmented">
          <button class="segmented-control-item" :class="{ active: activeTab === 'history' }" @click="activeTab = 'history'">
            <i class="fa-solid fa-clock"></i>
            <span>历史</span>
          </button>
          <button class="segmented-control-item" :class="{ active: activeTab === 'bookmarks' }" @click="activeTab = 'bookmarks'">
            <i class="fa-solid fa-star"></i>
            <span>书签</span>
          </button>
        </div>
      </div>
      <div class="browser-list">
        <!-- 历史记录列表 -->
        <div v-if="activeTab === 'history'" class="browser-list-content">
          <div v-if="history.length === 0" class="browser-empty">
            <i class="fa-solid fa-clock"></i>
            <span>暂无浏览记录</span>
          </div>
          <div
            v-for="(item, idx) in history"
            :key="'h-' + idx"
            class="browser-list-item pressable" role="button" tabindex="0" @keydown.enter.self="navigateTo(item.url)" @keydown.space.self.prevent="navigateTo(item.url)"
            @click="navigateTo(item.url)"
          >
            <div class="browser-item-icon">
              <i class="fa-solid fa-globe"></i>
            </div>
            <div class="browser-item-info">
              <div class="browser-item-title">{{ item.title || item.url }}</div>
              <div class="browser-item-url">{{ item.url }}</div>
            </div>
            <button class="browser-item-del icon-btn icon-btn--sm icon-btn--danger" @click.stop="removeHistory(idx)" title="删除" aria-label="删除">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
          <button v-if="history.length > 0" class="browser-clear-btn capsule-btn" @click="clearHistory">清空历史记录</button>
        </div>
        <!-- 书签列表 -->
        <div v-if="activeTab === 'bookmarks'" class="browser-list-content">
          <div v-if="bookmarks.length === 0" class="browser-empty">
            <i class="fa-regular fa-star"></i>
            <span>暂无书签，浏览网页时点击地址栏的星标即可收藏</span>
          </div>
          <div
            v-for="(item, idx) in bookmarks"
            :key="'b-' + idx"
            class="browser-list-item pressable" role="button" tabindex="0" @keydown.enter.self="navigateTo(item.url)" @keydown.space.self.prevent="navigateTo(item.url)"
            @click="navigateTo(item.url)"
          >
            <div class="browser-item-icon browser-item-icon--star">
              <i class="fa-solid fa-star"></i>
            </div>
            <div class="browser-item-info">
              <div class="browser-item-title">{{ item.title || item.url }}</div>
              <div class="browser-item-url">{{ item.url }}</div>
            </div>
            <button class="browser-item-del icon-btn icon-btn--sm icon-btn--danger" @click.stop="removeBookmark(idx)" title="取消收藏" aria-label="取消收藏">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import islandNotify from '@/utils/island-notify';
import api from '@/utils/api';
import { mountBridge, unmountBridge, ACTIONS_CHILD_TO_PARENT, CAMPUSBILI_BRIDGE_AVAILABLE } from '@/integrations/campusbili-bridge-client';
import {
  mountBridge as mountWebProxyBridge,
  unmountBridge as unmountWebProxyBridge,
  ACTIONS_CHILD_TO_PARENT as WEB_PROXY_ACTIONS,
  WEB_PROXY_BRIDGE_AVAILABLE
} from '@/integrations/web-proxy-client';
// 云游戏视频通道（H.264 + WebCodecs）：服务端 video-channel.js 的 TS 字节流在这里解码上屏
import { H264TsPlayer, isVideoDecoderSupported } from '@/utils/ts-h264-player';

// 旧版本把历史/收藏/主页存在全局键上，同一台设备切换账号后会互相看到记录。
// 现改为按账号命名空间存储；旧数据在首次读取时迁移给当前登录账号后删除旧键。
var LEGACY_HISTORY_KEY = 'browser_history';
var LEGACY_BOOKMARKS_KEY = 'browser_bookmarks';
var LEGACY_HOMEPAGE_KEY = 'browser_homepage';
var MAX_HISTORY = 100;

// 当前账号的存储前缀；未登录时统一落到 guest 命名空间
function browserScope() {
  var user = null;
  try { user = JSON.parse(localStorage.getItem('user') || 'null'); } catch (e) { user = null; }
  var uid = user && (user.user_id || user.id);
  return uid ? 'browser:' + uid + ':' : 'browser:guest:';
}

function scopedKey(name) {
  return browserScope() + name;
}

// 旧版全局数据迁移：仅当当前账号还没有对应数据时接管，随后删除旧键，避免继续共享
function migrateLegacyData() {
  var pairs = [
    { legacy: LEGACY_HISTORY_KEY, name: 'history' },
    { legacy: LEGACY_BOOKMARKS_KEY, name: 'bookmarks' }
  ];
  for (var i = 0; i < pairs.length; i++) {
    try {
      var target = scopedKey(pairs[i].name);
      if (localStorage.getItem(target) !== null) continue;
      var raw = localStorage.getItem(pairs[i].legacy);
      if (raw === null) continue;
      localStorage.setItem(target, raw);
      localStorage.removeItem(pairs[i].legacy);
    } catch (e) {}
  }
  try {
    var hpTarget = scopedKey('homepage');
    var hpLegacy = localStorage.getItem(LEGACY_HOMEPAGE_KEY);
    if (localStorage.getItem(hpTarget) === null && hpLegacy !== null) {
      localStorage.setItem(hpTarget, hpLegacy);
      localStorage.removeItem(LEGACY_HOMEPAGE_KEY);
    }
  } catch (e) {}
}

// 读取网页代理状态（由 index.html 预取写入 window.__WEB_PROXY__）
// 插件未安装 / 未就绪 → 返回 null，浏览行为保持不变（直连）
function getWebProxyInfo() {
  var info = (typeof window !== 'undefined' && window.__WEB_PROXY__) || null;
  if (!info || !info.ready || !info.enabled || !info.base) return null;
  return info;
}

// 判断某个绝对 URL 是否「可以」走网页代理。
// 是否真的走由使用者手动开关决定（见 toggleProxy）；这里只排除端口 9000–9999 的地址——
// 那是 ClassIntra 自研主服务段（CampusBili 9002 桥接、代理自身 9101 都在其中，绕代理会破坏联动 / 二次包装）。
// 其余地址（含局域网 / 本机）都不再强制直连——是否绕代理由使用者自己选。
function canProxyUrl(url) {
  var info = getWebProxyInfo();
  if (!info) return false;
  if (!/^https?:\/\//i.test(url || '')) return false;
  var parsed;
  try { parsed = new URL(url); } catch (e) { return false; }
  var port = parsed.port ? Number(parsed.port) : 0;
  if (port >= 9000 && port <= 9999) return false;
  return true;
}

// 把真实 URL 转成代理 URL：http://<host>:<port>/<scheme>/<host><path><search><hash>
function buildProxyUrl(url) {
  var info = getWebProxyInfo();
  if (!info) return url;
  var parsed;
  try { parsed = new URL(url); } catch (e) { return url; }
  var scheme = parsed.protocol === 'https:' ? 'https' : 'http';
  return info.base + '/' + scheme + '/' + parsed.host
    + (parsed.pathname || '/') + (parsed.search || '') + (parsed.hash || '');
}

function loadFromStorage(key) {
  try {
    var raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveToStorage(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (e) {}
}

// 服务端按账号保存浏览器数据（历史 / 收藏 / 首页）：同一账号在手机 / 平板 / 教室电脑
// 登录后看到同一份记录。localStorage 仍保留作为本地缓存，断网或插件未安装时不丢数据。
var SYNC_DEBOUNCE_MS = 1200;
var MAX_BOOKMARKS = 200;

// 当前登录账号 ID；未登录返回空串（此时只走本地存储，不参与同步）
function currentAccountId() {
  var user = null;
  try { user = JSON.parse(localStorage.getItem('user') || 'null'); } catch (e) { user = null; }
  return String((user && (user.user_id || user.id)) || '');
}

// 合并两组记录：按 url 去重。preferNewer=true 取较新的时间（历史），
// false 取较早的时间（收藏，保留最初收藏时间），结果按时间倒序截断。
function mergeBrowserEntries(local, remote, preferNewer, limit) {
  var map = {};
  var list = (Array.isArray(local) ? local : []).concat(Array.isArray(remote) ? remote : []);
  for (var i = 0; i < list.length; i++) {
    var e = list[i];
    if (!e || !e.url) continue;
    var item = { url: String(e.url), title: String(e.title || ''), time: Number(e.time) || 0 };
    var prev = map[item.url];
    if (!prev) { map[item.url] = item; continue; }
    if (preferNewer) {
      if (item.time > prev.time) map[item.url] = item;
    } else if (item.time && (!prev.time || item.time < prev.time)) {
      map[item.url] = item;
    }
  }
  var out = [];
  for (var k in map) {
    if (Object.prototype.hasOwnProperty.call(map, k)) out.push(map[k]);
  }
  out.sort(function(x, y) { return (y.time || 0) - (x.time || 0); });
  return out.slice(0, limit);
}

// 只保留某个时间点之后产生的记录：服务端在别的设备上被改过（可能删了条目）时，
// 用这个过滤本机旧数据，避免把别处已删除的记录又合并回来。本机断网期间新产生的
// 记录（时间更新）会被保留并补传，不会丢。
function entriesAfter(list, time) {
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var e = list[i];
    if (e && e.url && (Number(e.time) || 0) > time) out.push(e);
  }
  return out;
}

// 是否为触摸设备：决定兼容模式走触摸仿真（移动 UA + 窄视口）还是桌面鼠标键盘
// 以「主指针是否为粗略指针」为准，避免带触屏的笔记本被误判成手机布局
function isTouchDevice() {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true;
  return ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
}

export default {
  name: 'Browser',
  data: function() {
    return {
      currentUrl: '',
      // iframe 实际 src：外网站点可能为代理地址，内网/直连站点等于 currentUrl
      // currentUrl 始终保存原始 URL（供地址栏输入、历史、书签使用）
      frameSrc: '',
      urlText: '',
      activeTab: 'history',
      history: [],
      bookmarks: [],
      homepage: '',
      homepageDraft: '',
      showHomepageInput: false,
      isFullscreen: false,
      showShareCapsule: false,
      // 网页代理：改为手动开关（默认直连），按账号记忆偏好；
      // 是否多绕一层由使用者决定，局域网 / 内网地址也可手动开启
      proxyEnabled: false,
      // 当前 iframe 页面标题（同源时可读取，跨域时为空）
      pageTitle: '',
      // 页面加载指示器状态
      iframeLoading: false,
      iframeSlow: false,
      // 加载已等待秒数（慢速阶段展示，帮助用户判断「仍在进行」而非卡死）
      loadSeconds: 0,
      // 兼容模式：服务器端无头浏览器渲染（canvas 画面流 + 输入回灌）
      compatMode: false,
      compatError: '',
      // 兼容模式视口（CSS 像素）与触摸能力，由服务端 ready 消息下发
      compatViewW: 0,
      compatViewH: 0,
      // 画布可用尺寸（CSS 像素）：它同时就是服务端的排版视口宽度（云游戏也不改排版）
      compatBaseW: 0,
      compatBaseH: 0,
      // 帧的真实像素尺寸（云游戏为 2 倍）：仅用于画质提示，坐标换算一律以 compatViewW/H 为准
      compatFrameW: 0,
      compatFrameH: 0,
      compatTouch: false,
      // 兼容模式页面自身的历史状态：决定顶部返回是「页内后退」还是「退出浏览」
      compatCanBack: false,
      compatCanForward: false,
      // 移动端文字输入条：画面流无法唤起系统键盘，需要这个中转输入框
      compatKeyboardOpen: false,
      compatText: '',
      // 兼容模式声音：默认关闭，开启后服务端采集页面音频并经通道回传，前端用 Web Audio 直接播放
      compatAudio: false,
      // 是否真的在出流（收到音频分片后短暂置真，供按钮脉动反馈）
      compatAudioActive: false,
      // 服务端确认当前页面环境可用采集（false 时按钮禁用并给出提示）
      compatAudioSupported: true,
      // 云游戏画质：高分辨率 / 高码率 / 恒 60fps（按账号记忆偏好）
      compatGame: false,
      // 切换请求已发出、等待服务端回执时禁用按钮，避免连点
      compatGameBusy: false,
      // 画质切换的临时回执（实际编码尺寸 / 帧率 / 失败提示），几秒后自动消失
      compatGameTip: '',
      // 性能面板：默认关闭，纯诊断/观感用。数据全部来自服务端实测，不做本地猜测
      showCompatStats: false,
      compatStats: { fps: 0, encodeMs: 0, inputMs: 0, decodeMs: 0, width: 0, height: 0, scale: 0, quality: 0, level: 0 },
      // 视频通道（H.264）：true 表示画面当前由 WebCodecs 解码上屏，JPEG 帧流已被服务端停掉
      compatVideoMode: false,
      // 网络往返（EWMA，ms）：ping/pong 只用本机时钟计算
      compatRtt: 0,
      // 移动端边缘滑动手势状态（左边缘右滑返回）
      swipeState: null
    };
  },
  computed: {
    // 快页/活动页硬性规则：由宿主统一提供「返回公告」按钮。
    // 页面本身可能没有导航，不能依赖作者自觉，否则进入后无路可退。
    isQuickpageView: function() {
      var url = this.currentUrl || (this.$route && this.$route.query && this.$route.query.url) || '';
      return /\/resources\/quickpages\//i.test(url);
    },
    isBookmarked: function() {
      var self = this;
      if (!self.currentUrl) return false;
      return self.bookmarks.some(function(b) { return b.url === self.currentUrl; });
    },
    // 班管/班干无浏览器权限时隐藏地址栏（仅允许从社区链接进入浏览，不可自由输入网址）
    hideAddressBar: function() {
      if (this.$route && this.$route.query && this.$route.query.noaddr === '1') return true;
      // 无超能岛浏览器权限的账号：公告活动页仍要能打开（路由守卫对 quickpages 放行），
      // 但不能给地址栏——否则这个只读外壳又变回一个可自由输入的浏览器。
      var user = this.$store && this.$store.state && this.$store.state.auth && this.$store.state.auth.user;
      return !(user && user.info && user.info.browser_enabled);
    },
    // 服务端是否提供网页代理：插件就绪才显示手动开关按钮
    proxyAvailable: function() {
      return !!getWebProxyInfo();
    },
    // 兼容模式下地址栏地址未变化时，「转到」按钮转为「刷新」，避免额外占用工具栏
    compatReloadMode: function() {
      if (!this.compatMode) return false;
      var text = (this.urlText || '').trim();
      if (!text) return false;
      if (!/^https?:\/\//i.test(text)) text = 'https://' + text;
      return text === this.currentUrl;
    },
    // 当前页面主机名（加载提示用）
    currentHost: function() {
      var self = this;
      if (!self.currentUrl) return '';
      try { return new URL(self.currentUrl).host; } catch (e) { return ''; }
    },
    // 服务端是否具备兼容模式能力（无头浏览器可用）
    renderAvailable: function() {
      var info = getWebProxyInfo();
      return !!(info && info.render && info.render.available);
    },
    // 是否允许对当前页面启用兼容模式：仅要求 http(s) 与渲染能力。
    // 局域网 / 内网地址同样显示入口——渲染浏览器运行在服务器侧，通常就在同一内网
    compatCapable: function() {
      if (!this.renderAvailable || !this.currentUrl) return false;
      try {
        var u = new URL(this.currentUrl);
        return u.protocol === 'http:' || u.protocol === 'https:';
      } catch (e) {
        return false;
      }
    },
    // 估算「操作 → 看到新画面」的端到端延迟：
    //   输入响应（服务端）+ 截图编码（服务端）+ 单程网络（RTT/2）+ 客户端解码 + 一次合成（约 6ms）
    // 各部分都是实测值，不是拍脑袋的常数；RTT 未测到时按 0 处理。
    compatLatency: function() {
      var s = this.compatStats || {};
      var net = (this.compatRtt || 0) / 2;
      var total = (s.inputMs || 0) + (s.encodeMs || 0) + net + (s.decodeMs || 0) + 6;
      return Math.max(0, Math.round(total));
    },
    // 延迟分级：用于面板底色（绿 / 黄 / 红）
    compatLatencyTone: function() {
      var ms = this.compatLatency;
      if (ms <= 60) return 'good';
      if (ms <= 120) return 'fair';
      return 'poor';
    }
  },
  watch: {
    showHomepageInput: function(val) {
      if (val) {
        var self = this;
        self.homepageDraft = self.homepage;
        self.$nextTick(function() {
          if (self.$refs.homepageInput) self.$refs.homepageInput.focus();
        });
      }
    },
    // 同一页面内切换账号（登出再登录）时，立即切到新账号的数据，避免残留上一个账号的记录
    '$store.state.auth.user': function(nv, ov) {
      var a = (nv && (nv.user_id || nv.id)) || '';
      var b = (ov && (ov.user_id || ov.id)) || '';
      if (String(a) !== String(b)) {
        this.reloadBrowserData();
        // 换号后立刻拉取新账号在服务端的记录（同账号换设备登录时即为跨设备同步）
        this.syncBrowserData();
      }
    }
  },
  created: function() {
    var self = this;
    migrateLegacyData();
    self.history = loadFromStorage(scopedKey('history'));
    self.bookmarks = loadFromStorage(scopedKey('bookmarks'));
    self.homepage = localStorage.getItem(scopedKey('homepage')) || '';
    // 云游戏画质偏好按账号记忆：同一台设备切号不会互相影响
    try { self.compatGame = localStorage.getItem(scopedKey('compat-game')) === '1'; } catch (e) {}
    // 网页代理偏好按账号记忆：默认直连，需要时在工具栏手动开启
    try { self.proxyEnabled = localStorage.getItem(scopedKey('proxy-enabled')) === '1'; } catch (e) {}
    // 登录账号：先渲染本地缓存，再异步拉服务端数据合并（同一账号跨设备同步）
    self.syncBrowserData();
    var url = self.$route.query.url || '';
    if (url) {
      self.navigateTo(url);
      // 通过超链接（聊天/社区）打开时隐藏地址栏
      if (self.$route.query.fullscreen === '1') {
        self.isFullscreen = true;
      }
    } else if (self.homepage) {
      self.navigateTo(self.homepage);
    }
  },
  mounted: function() {
    var self = this;
    // 移动端边缘滑动手势（passive 不阻止 iframe 内部滚动）
    self._onSwipeStart = self.onSwipeStart.bind(self);
    self._onSwipeMove = self.onSwipeMove.bind(self);
    self._onSwipeEnd = self.onSwipeEnd.bind(self);
    document.addEventListener('touchstart', self._onSwipeStart, { passive: true });
    document.addEventListener('touchmove', self._onSwipeMove, { passive: true });
    document.addEventListener('touchend', self._onSwipeEnd, { passive: true });
    // 页面切后台 / 手机锁屏时暂停兼容模式的帧流与声音，回到前台再恢复
    self._onVisibilityChange = self.onCompatVisibility.bind(self);
    document.addEventListener('visibilitychange', self._onVisibilityChange);
    // 核心兜底：CampusBili 主动联动不要求安装桥接插件。
    // 未装插件时，「返回 ClassIntra」由这里直接接管；装了插件则交给桥接处理，避免重复导航。
    self._onCampusBiliCoreMessage = self.onCampusBiliCoreMessage.bind(self);
    window.addEventListener('message', self._onCampusBiliCoreMessage);
    // 从后台 / 其它标签页切回来时拉一次服务端数据：
    // 另一台设备刚加的收藏 / 历史 / 首页会立即出现在当前设备（5 秒节流，避免频繁请求）
    self._onWindowFocus = function() {
      var now = Date.now();
      if (now - (self._lastBrowserSync || 0) < 5000) return;
      self._lastBrowserSync = now;
      self.syncBrowserData();
    };
    window.addEventListener('focus', self._onWindowFocus);
    // 切走窗口时补发 keyup：否则回来后页面会以为按键还按着（游戏角色自己跑）
    self._onWindowBlur = function() {
      if (self.compatMode) self.releaseCompatKeys();
    };
    window.addEventListener('blur', self._onWindowBlur);
  },
  beforeDestroy: function() {
    // 清理加载指示器定时器
    clearTimeout(this._slowTimer);
    clearTimeout(this._loadTimer);
    clearInterval(this._tickTimer);
    // 关闭兼容模式渲染会话（否则服务端标签页会一直占用内存）
    this.disconnectCompat();
    // 心跳 / 探活定时器随组件一起释放
    this.stopCompatHeartbeat();
    clearTimeout(this._compatProbeTimer);
    this._compatProbeTimer = null;
    this._compatRectCache = null;
    this._compatCtx = null;
    // 释放音频上下文（suspend 只是暂停，close 后才真正释放音频线程资源）
    if (this._audioCtx) {
      try { this._audioCtx.close(); } catch (e) {}
      this._audioCtx = null;
      // 上下文关闭后主增益节点随之失效，必须清空引用，下次进入重新创建
      this._audioGain = null;
      this._audioSrcs = [];
    }
    // 卸载桥接实例，移除 message 监听
    unmountBridge();
    // 卸载网页代理桥接（若存在）
    if (this._webProxyBridge) {
      unmountWebProxyBridge(this._webProxyBridge);
      this._webProxyBridge = null;
    }
    if (this._onSwipeStart) {
      document.removeEventListener('touchstart', this._onSwipeStart);
      document.removeEventListener('touchmove', this._onSwipeMove);
      document.removeEventListener('touchend', this._onSwipeEnd);
      this._onSwipeStart = null;
      this._onSwipeMove = null;
      this._onSwipeEnd = null;
    }
    if (this._onVisibilityChange) {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
      this._onVisibilityChange = null;
    }
    if (this._onCampusBiliCoreMessage) {
      window.removeEventListener('message', this._onCampusBiliCoreMessage);
      this._onCampusBiliCoreMessage = null;
    }
    if (this._onWindowFocus) {
      window.removeEventListener('focus', this._onWindowFocus);
      this._onWindowFocus = null;
    }
    if (this._onWindowBlur) {
      window.removeEventListener('blur', this._onWindowBlur);
      this._onWindowBlur = null;
    }
    // 清理浏览器数据同步的待发送队列
    clearTimeout(this._browserDataTimer);
    this._browserDataTimer = null;
    this._browserDataPatch = null;
    // 取消尚未发出的输入合并帧
    if (this._mouseRaf) { cancelAnimationFrame(this._mouseRaf); this._mouseRaf = 0; }
    if (this._wheelRaf) { cancelAnimationFrame(this._wheelRaf); this._wheelRaf = 0; }
  },
  methods: {
    // 活动页统一出口：回公告中心，而不是回退到可能不存在的上一页。
    // 从公告进入（from=announcements）时用 go(-1) 复用栈里已有的那条公告，
    // 不要再 push —— 否则栈里出现两条公告，公告的返回（回桌面）之外，
    // 系统返回手势还会先撞上快页，看起来像「退出去又弹回来」。
    backToAnnouncements: function() {
      if (this.$route.query.from === 'announcements') {
        this.$router.go(-1);
        return;
      }
      this.$router.push('/announcements').catch(function() {});
    },
    // 开始加载：立刻显示指示器，5 秒后升级为慢速提示，60 秒兜底收起
    // （iframe 因网络层错误不触发 load 时，避免指示器永久转圈）
    startLoading: function() {
      var self = this;
      self.iframeLoading = true;
      self.iframeSlow = false;
      self.loadSeconds = 0;
      clearTimeout(self._slowTimer);
      clearTimeout(self._loadTimer);
      clearInterval(self._tickTimer);
      self._slowTimer = setTimeout(function() { self.iframeSlow = true; }, 5000);
      self._loadTimer = setTimeout(function() {
        self.iframeLoading = false;
        self.loadSeconds = 0;
      }, 60000);
      // 每秒累加等待时长（仅慢速阶段展示，成本极低）
      self._tickTimer = setInterval(function() {
        self.loadSeconds = self.loadSeconds + 1;
      }, 1000);
    },
    stopLoading: function() {
      clearTimeout(this._slowTimer);
      clearTimeout(this._loadTimer);
      clearInterval(this._tickTimer);
      this.iframeLoading = false;
      this.iframeSlow = false;
      this.loadSeconds = 0;
    },
    // 无插件时的核心兜底：CampusBili 主动发来的「返回 ClassIntra」信号。
    // 只接受当前 iframe 发出的消息（按 event.source 精确比对），防止页面内其它窗口伪造。
    // 插件存在时交给桥接实例处理，这里直接跳过，避免同一次点击触发两次导航。
    onCampusBiliCoreMessage: function(event) {
      if (CAMPUSBILI_BRIDGE_AVAILABLE) return;
      var frame = this.$refs.browserFrame;
      if (!frame || !frame.contentWindow || event.source !== frame.contentWindow) return;
      var data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.action !== 'classintra-back') return;
      this.$router.push({ name: 'Desktop' }).catch(function() {});
    },
    // ===== CampusBili 桥接：通过插件桥接模块统一收发消息 =====
    // iframe 加载完成时挂载桥接实例并注册订阅
    // 身份注入 + request-mute + 握手（HELLO/WELCOME/READY）+ PING 兜底均由桥接内部完成
    onIframeLoad: function() {
      var self = this;
      self.stopLoading();
      var frame = self.$refs.browserFrame;
      if (!frame || !frame.contentWindow) return;
      // 每次加载先卸载上一次的网页代理桥接，避免 message 监听器泄漏
      if (self._webProxyBridge) {
        unmountWebProxyBridge(self._webProxyBridge);
        self._webProxyBridge = null;
      }
      var user = self.$store && self.$store.state && self.$store.state.auth && self.$store.state.auth.user;
      // 同源时读取 iframe 页面标题（跨域会抛异常，退化为空）
      try {
        self.pageTitle = (frame.contentDocument && frame.contentDocument.title) || '';
      } catch (e) {
        self.pageTitle = '';
      }
      // 挂载桥接实例（v1.1 起握手流程驱动身份注入，无需手动调用）
      var bridge = mountBridge(frame, { user: user });
      // 订阅子端上报事件（替代旧 onAction 单回调）
      bridge.on(ACTIONS_CHILD_TO_PARENT.BACK, function() {
        self.$router.push({ name: 'Desktop' }).catch(function() {});
      });
      bridge.on(ACTIONS_CHILD_TO_PARENT.SHARE_REQUEST, function(payload) {
        if (payload) islandNotify.showShareCapsule(payload);
      });
      bridge.on(ACTIONS_CHILD_TO_PARENT.PAGE_INFO, function(payload) {
        if (payload && payload.title) self.pageTitle = payload.title;
      });
      // 用户体验：监听桥接错误，通过超能岛给用户友好反馈（避免静默失败）
      bridge.on('error', function(err) {
        var msg = (err && err.message) ? err.message : '未知错误';
        // 避免同源/跨域噪音：仅桥接协议相关错误上岛
        if (msg.indexOf('通道') !== -1 || msg.indexOf('握手') !== -1 || msg.indexOf('版本') !== -1) {
          islandNotify.notify({
            icon: 'fa-solid fa-triangle-exclamation',
            color: 'rgba(255, 159, 10, 0.25)',
            title: '联动异常',
            text: msg,
            type: 'system',
            category: 'bridge',
            priority: 'high'
          });
        }
        // 同时写入控制台，方便开发者排查
        console.warn('[campusbili-bridge] error:', msg, bridge.getDebugInfo ? bridge.getDebugInfo() : '');
      });
      bridge.on('ready', function() {
        // 握手成功：可在此触发 UI 反馈（当前保持静默，避免噪音）
      });

      // ===== 网页代理桥接：iframe 为代理页时，接收被代理页面真实地址 / 标题上报 =====
      // 仅当 frameSrc 与 currentUrl 不一致（说明已走代理）且插件桥接可用时挂载
      if (WEB_PROXY_BRIDGE_AVAILABLE && self.frameSrc && self.frameSrc !== self.currentUrl) {
        var proxyBridge = mountWebProxyBridge(frame, {
          allowedChannels: ['handshake', 'page-info', 'proxy-status', 'ping']
        });
        proxyBridge.on(WEB_PROXY_ACTIONS.PAGE_INFO, function(payload) {
          if (payload && payload.url) self.urlText = payload.url;
          if (payload && payload.title) self.pageTitle = payload.title;
        });
        self._webProxyBridge = proxyBridge;
      }
    },
    navigateTo: function(url) {
      var self = this;
      var raw = (url || '').trim();
      if (!raw) return;
      // 相对路径（活动页/快页）按当前站点 origin 解析，避免被补成 https:// 导致
      // ERR_NAME_NOT_RESOLVED（注册表里的 url 可能是 `resources/quickpages/x.html`
      // 这种不带前导斜杠的相对路径）。
      if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
        var firstSeg = raw.split('/')[0];
        var isRelativePath = raw.charAt(0) === '/' || raw.charAt(0) === '.' ||
          (raw.indexOf('/') !== -1 && firstSeg.indexOf('.') === -1);
        if (isRelativePath) {
          try {
            var base = window.location.origin + '/';
            raw = new URL(raw, base).href;
          } catch (e) {
            raw = window.location.origin + '/' + raw.replace(/^\.?\//, '');
          }
        }
      }
      // 自动补全 https://
      if (!/^https?:\/\//i.test(raw)) {
        raw = 'https://' + raw;
      }
       // 仅为 CampusBili 添加内嵌标记，避免污染其他第三方网站的 URL。
       try {
         var embeddedUrl = new URL(raw);
         var isCampusBili = /campusbili/i.test(embeddedUrl.hostname) || embeddedUrl.port === '9002';
         if (isCampusBili) {
           embeddedUrl.searchParams.set('classintra', '1');
           raw = embeddedUrl.toString();
         }
       } catch (e) {}
      // 兼容模式下的导航：复用同一条渲染会话跳转，保留页内历史，比重新建会话快
      if (self.compatMode) {
        var same = raw === self.currentUrl;
        self.currentUrl = raw;
        self.urlText = raw;
        if (!same) self.addHistory(raw);
        self.compatError = '';
        if (same) {
          self.reloadCompat();
        } else if (self._compatWs && self._compatWs.readyState === 1) {
          self._compatFrameShown = false;
          self.startLoading();
          self.sendCompatInput({ type: 'navigate', url: raw });
        } else {
          self.startLoading();
          self.$nextTick(function() {
            self.connectCompat(raw);
          });
        }
        return;
      }
      // 外网站点改走网页代理（插件就绪且使用者手动开启时）；内网 / CampusBili / 已是代理地址均直连
      var nextFrameSrc = (self.proxyEnabled && canProxyUrl(raw)) ? buildProxyUrl(raw) : raw;
      // 重复导航到同一地址时 iframe 不会重新加载（也就不会触发 load），此时不显示指示器
      if (nextFrameSrc !== self.frameSrc || raw !== self.currentUrl) {
        self.startLoading();
      }
      self.currentUrl = raw;
      self.frameSrc = nextFrameSrc;
      self.urlText = raw;
      // 快页/活动页是由公告进入的内嵌页面，不属于用户主动浏览，
      // 记进历史会让「超能岛 → 浏览器 → 历史记录」混入大量活动入口。
      var isQuickpage = /\/resources\/quickpages\//i.test(raw);
      if (!isQuickpage) self.addHistory(raw);
      // 聚焦输入框
      self.$nextTick(function() {
        if (self.$refs.urlInput) self.$refs.urlInput.blur();
      });
    },
    // ===== 兼容模式：服务器端无头浏览器渲染（WS 画面流 + 输入回灌）=====
    toggleCompat: function() {
      var self = this;
      if (self.compatMode) {
        self.exitCompat();
        return;
      }
      if (!self.currentUrl) return;
      self.compatMode = true;
      self.startLoading();
      self.$nextTick(function() {
        self.connectCompat(self.currentUrl);
      });
    },
    // 网页代理手动开关：默认直连，开启后当前页面与后续导航都改走代理；
    // 兼容模式本身不经代理改写，因此该按钮在兼容模式下隐藏
    toggleProxy: function() {
      var self = this;
      if (self.compatMode) return;
      self.proxyEnabled = !self.proxyEnabled;
      try { localStorage.setItem(scopedKey('proxy-enabled'), self.proxyEnabled ? '1' : '0'); } catch (e) {}
      var url = self.currentUrl;
      if (!url) return;
      var next = (self.proxyEnabled && canProxyUrl(url)) ? buildProxyUrl(url) : url;
      if (next === self.frameSrc) return;
      // 切换后立刻用新地址重载当前页，避免「点了按钮但画面没变」
      self.startLoading();
      self.frameSrc = next;
    },
    // 画质切换的临时回执：给出「确实变了」的可见反馈，几秒后自动收起
    flashCompatGameTip: function(text, ms) {
      var self = this;
      self.compatGameTip = text || '';
      clearTimeout(self._compatGameTipTimer);
      if (!text) return;
      self._compatGameTipTimer = setTimeout(function() {
        self._compatGameTipTimer = null;
        self.compatGameTip = '';
      }, ms || 2600);
    },
    // 云游戏画质开关：运行中切换，不重建会话（保留页面与滚动位置）
    toggleCompatGame: function() {
      var self = this;
      if (!self.compatMode || self.compatGameBusy) return;
      var next = !self.compatGame;
      self.compatGameBusy = true;
      self.compatGame = next;
      try { localStorage.setItem(scopedKey('compat-game'), next ? '1' : '0'); } catch (e) {}
      // 帧像素按 dpr 上限 2 给（服务端再按档位收敛），页面排版宽度保持不变
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      self.flashCompatGameTip(next ? '正在切换云游戏画质…' : '正在恢复普通画质…', 8000);
      // 运行中切换不重建通道：视频通道能力随 mode 消息一起告知服务端
      // （连接时是普通模式的话 wantsVideo=false，服务端不会主动开视频）
      self.sendCompatInput({
        type: 'mode',
        game: next,
        dpr: dpr,
        video: next && isVideoDecoderSupported() && self._compatVideoCapable !== false ? 1 : 0
      });
      // 打开云游戏时自动进全屏：顶栏占掉 60px（约 10% 可视高度），游戏里这块空间很值钱。
      // 退出全屏：右上角小按钮或从屏幕顶端下滑（画布上的手势已专门放行）。
      if (next && !self.isFullscreen) {
        self.isFullscreen = true;
        self.flashCompatGameTip('已进入全屏 · 右上角按钮或顶部下滑可退出', 3200);
      }
      // 回执迟迟不来时解除按钮禁用，避免一直卡在禁用态
      clearTimeout(self._compatGameTimer);
      self._compatGameTimer = setTimeout(function() {
        self._compatGameTimer = null;
        self.compatGameBusy = false;
        if (self.compatGameTip) {
          self.flashCompatGameTip('画质切换无响应：插件后端需重启后生效', 4000);
        }
      }, 3000);
    },
    exitCompat: function() {
      this.compatMode = false;
      // 先通知服务端停止采集，再断开通道
      this.stopCompatAudio();
      this.disconnectCompat();
      // 主动退出：会话不做续接，清掉 id 避免下次进入时误续上一个页面
      this._compatSessionId = '';
      this.stopLoading();
      // 退出兼容模式后回到普通 iframe：按当前代理开关重新计算 frameSrc
      var url = this.currentUrl;
      if (url) this.frameSrc = (this.proxyEnabled && canProxyUrl(url)) ? buildProxyUrl(url) : url;
    },
    // 地址栏按钮：兼容模式下地址未变即刷新，否则按新地址跳转
    onCompatGo: function() {
      if (this.compatMode && this.compatReloadMode) {
        this.reloadCompat();
        return;
      }
      this.navigateTo(this.urlText);
    },
    // 兼容模式刷新：保留会话与页内历史；通道已断开时重新建会话
    reloadCompat: function() {
      var self = this;
      if (!self._compatWs || self._compatWs.readyState !== 1) {
        self.startLoading();
        self.$nextTick(function() {
          self.connectCompat(self.currentUrl);
        });
        return;
      }
      self._compatFrameShown = false;
      self.startLoading();
      self.sendCompatInput({ type: 'reload' });
    },
    // 建立渲染通道；失败只影响兼容模式，不影响普通浏览。
    // options.resume = 服务端会话 id：断线重连时优先原地续接（保留页面与滚动位置），
    // 续接失败时服务端会按 url 新建会话，前端无感。
    connectCompat: function(url, options) {
      var self = this;
      var opts = options || {};
      var resume = opts.resume ? String(opts.resume) : '';
      var info = getWebProxyInfo();
      if (!info || !info.render || !info.render.available) {
        self.compatError = '服务端未启用兼容模式';
        self.stopLoading();
        return;
      }
      self.disconnectCompat();
      // disconnectCompat 会把通道标记为「主动关闭」，这里建立新通道后解除，
      // 否则后续真正的异常断开不会触发自动重连
      self._compatClosing = false;
      // 新通道给视频通道一次重试机会（上次连接若解码失败，换会话可能就正常了）
      self._compatVideoCapable = true;
      self.compatError = '';
      self._compatFrameShown = false;
      self.compatKeyboardOpen = false;
      self.compatText = '';
      // 续接时页面历史仍在服务端，清掉会闪一下返回按钮状态，这里按需保留
      if (!resume) {
        self.compatCanBack = false;
        self.compatCanForward = false;
      }
      // 新会话从「音频关闭」开始（ready 后会按用户偏好重新申请开启）
      self.compatAudioSupported = true;
      self.compatAudioActive = false;
      self._audioNext = 0;
      self._compatRectCache = null;
      self._compatCtx = null;
      // 视口按当前可用区域下发：移动端用窄视口 + 触摸仿真 + 移动 UA，
      // 否则服务端仍按 1280×800 桌面视口渲染，手机上只能看到缩小后的桌面版。
      var box = self.$refs.browserContent;
      var rect = box ? box.getBoundingClientRect() : null;
      var w = Math.round(rect && rect.width ? rect.width : window.innerWidth);
      var h = Math.round(rect && rect.height ? rect.height : window.innerHeight);
      // 云游戏的清晰度来自服务端 2 倍合成表面（帧像素翻倍），页面排版宽度保持不变；
      // dpr 只影响站点是否用 2 倍图，上限 2
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var touch = isTouchDevice();
      // 带上使用者身份：班管在应用市场的兼容模式管理浮窗里需要知道是谁在用
      var user = (self.$store && self.$store.state && self.$store.state.auth && self.$store.state.auth.user) || {};
      var uname = user.nickname || user.username || user.name || '';
      // 带上登录 token：服务端据此取真实 user_id 并校验「可使用者」白名单。
      // 渲染通道在独立端口，浏览器不会自动带 cookie，只能放在 query 里。
      var token = '';
      try { token = localStorage.getItem('token') || ''; } catch (e) {}
      var wsUrl = 'ws://' + location.hostname + ':' + info.port + '/__render__?url=' + encodeURIComponent(url)
        + '&w=' + w + '&h=' + h + '&dpr=' + dpr + '&touch=' + (touch ? '1' : '0')
        + '&uid=' + encodeURIComponent(user.user_id || user.id || '')
        + '&uname=' + encodeURIComponent(uname)
        + '&token=' + encodeURIComponent(token)
        + '&mode=' + (self.compatGame ? 'game' : 'normal')
        // 视频通道能力声明：只有云游戏 + 本机支持 WebCodecs 才向服务端要 H.264 串流。
        // 不声明时服务端一律走 JPEG（不会出现「服务端切了视频、前端解不了」的冻结画面）
        + (self.compatGame && isVideoDecoderSupported() && self._compatVideoCapable !== false ? '&video=1' : '')
        + (resume ? '&resume=' + encodeURIComponent(resume) : '');
      var ws;
      try {
        ws = new WebSocket(wsUrl);
      } catch (e) {
        self.compatError = e.message || '兼容模式连接失败';
        self.stopLoading();
        return;
      }
      self._compatWs = ws;
      self._compatLastMsgAt = Date.now();
      // 画面帧为二进制 JPEG：省掉 JSON.parse 与 base64 转换
      ws.binaryType = 'arraybuffer';
      ws.onmessage = function(ev) {
        // 任何一条消息都说明链路是活的：心跳超时判定以此为准
        self._compatLastMsgAt = Date.now();
        if (typeof ev.data !== 'string') {
          // 首字节分流（服务端 video-channel 约定）：
          //   0xFF = JPEG SOI → 原有 canvas 绘制
          //   0x03 = MPEG-TS 视频块 → 视频通道解码器（WebCodecs）
          //   其余（老服务器不带标记的裸 JPEG）→ 直接按 JPEG 绘制
          var u8 = null;
          try { u8 = new Uint8Array(ev.data); } catch (e) { u8 = null; }
          if (u8 && u8.length > 4 && u8[0] === 0x03) {
            // 视频块：去掉 1 字节标记后喂给解复用器
            if (self._compatVideo) self._compatVideo.push(u8.subarray(1));
            return;
          }
          // 视频通道接管期间忽略 JPEG：服务端停帧流有一小段生效延迟，
          // 这期间残留的 JPEG 会改写画布尺寸、与视频帧互相覆盖
          if (self.compatVideoMode) return;
          self.drawCompatFrame({ buffer: ev.data });
          return;
        }
        self.onCompatMessage(ev);
      };
      ws.onerror = function() {
        if (self._compatWs === ws) {
          self.compatError = '兼容模式连接失败';
          self.stopLoading();
        }
      };
      ws.onclose = function() {
        if (self._compatWs !== ws) return;
        self._compatWs = null;
        self._compatBusy = false;
        self._compatPending = null;
        self.stopCompatHeartbeat();
        self.stopLoading();
        // 非主动断开（网络抖动 / 切网 / 服务端回收）时自动重建会话，
        // 避免画面停在最后一帧、还要用户手动刷新。最多连续重试两次。
        if (self._compatClosing || !self.compatMode || !self.currentUrl) return;
        // 页面在后台时不重建：等服务端回收也无所谓，回到前台由可见性回调重新连接
        if (document.hidden) return;
        if (self._compatRetryTimer || self._compatRetry >= 2) return;
        self._compatRetry = (self._compatRetry || 0) + 1;
        var delay = self._compatRetry === 1 ? 600 : 2500;
        self._compatRetryTimer = setTimeout(function() {
          self._compatRetryTimer = null;
          if (!self.compatMode || !self.currentUrl || self._compatWs) return;
          self._compatFrameShown = false;
          self.startLoading();
          self.connectCompat(self.currentUrl, { resume: self._compatSessionId });
        }, delay);
      };
    },
    disconnectCompat: function() {
      var ws = this._compatWs;
      this._compatWs = null;
      this._compatBusy = false;
      this._compatPending = null;
      // 主动关闭：抑制 onclose 里的自动重连，并清掉待执行的重连定时器
      this._compatClosing = true;
      clearTimeout(this._compatRetryTimer);
      this._compatRetryTimer = null;
      this.stopCompatHeartbeat();
      clearTimeout(this._compatProbeTimer);
      this._compatProbeTimer = null;
      this.compatCanBack = false;
      this.compatCanForward = false;
      // 取消尚未发出的输入合并帧，避免断开后还往废弃通道发消息
      if (this._mouseRaf) { cancelAnimationFrame(this._mouseRaf); this._mouseRaf = 0; }
      if (this._wheelRaf) { cancelAnimationFrame(this._wheelRaf); this._wheelRaf = 0; }
      // 长按计时器与触摸状态一并清空：通道已废弃，继续发消息没有意义
      this.clearCompatLongPress();
      this._compatHoldPending = false;
      this._compatHoldFired = false;
      // 画质回执只对当次切换有意义，断开时一并清掉
      clearTimeout(this._compatGameTipTimer);
      this._compatGameTipTimer = null;
      this.compatGameTip = '';
      // 视频通道随会话一起释放：解码器持有 VideoFrame 与显存，不能等 GC
      this.stopCompatVideo();
      this._compatTouch = null;
      this._compatPinch = null;
      this._compatMulti = false;
      this._compatTouchCount = 0;
      this._compatTouchDown = false;
      this._compatBusyAt = 0;
      this._compatFsSwipe = null;
      // 通道关闭前补发 keyup：否则服务端页面会以为按键一直按着
      this.releaseCompatKeys();
      // 通道关闭后声音必然中断：停掉本地播放，但保留用户的开关偏好（重连时恢复）
      this.haltCompatAudio();
      this.teardownCompatResize();
      if (ws) {
        try { ws.close(); } catch (e) {}
      }
    },
    // ===== 视口自适应：容器尺寸变化（手机旋转 / 窗口缩放）时同步无头浏览器 =====
    setupCompatResize: function() {
      var self = this;
      self.teardownCompatResize();
      if (typeof ResizeObserver === 'undefined') return;
      var box = self.$refs.browserContent;
      if (!box) return;
      self._compatResizeObs = new ResizeObserver(function() {
        // 尺寸一变，坐标缓存立即作废（不等防抖结束），避免旋转后头几下手势坐标错位
        self._compatRectCache = null;
        clearTimeout(self._compatResizeTimer);
        // 旋转/拖拽会产生连续回调，防抖后再下发，避免频繁重开 screencast
        self._compatResizeTimer = setTimeout(function() {
          self.syncCompatSize();
        }, 260);
      });
      self._compatResizeObs.observe(box);
    },
    teardownCompatResize: function() {
      clearTimeout(this._compatResizeTimer);
      this._compatResizeTimer = null;
      if (this._compatResizeObs) {
        try { this._compatResizeObs.disconnect(); } catch (e) {}
        this._compatResizeObs = null;
      }
    },
    // 只在尺寸真正变化时下发，避免无意义的视口重设与帧流重启
    syncCompatSize: function() {
      var self = this;
      if (!self.compatMode) return;
      var box = self.$refs.browserContent;
      var rect = box ? box.getBoundingClientRect() : null;
      if (!rect || !rect.width || !rect.height) return;
      var w = Math.round(rect.width);
      var h = Math.round(rect.height);
      // 与服务端记录的「画布可用尺寸」比较：它同时就是排版视口，云游戏不会改变它
      var baseW = self.compatBaseW || self.compatViewW;
      var baseH = self.compatBaseH || self.compatViewH;
      if (Math.abs(w - baseW) < 2 && Math.abs(h - baseH) < 2) return;
      self.sendCompatInput({ type: 'resize', width: w, height: h });
    },
    // 页面可见性变化：隐藏时通知服务端停掉帧流与声音采集，回到前台再恢复。
    // 既省服务端 CPU / 带宽，也避免离开页面后还在出声。
    onCompatVisibility: function() {
      var self = this;
      if (!self.compatMode) return;
      var ws = self._compatWs;
      self._compatRectCache = null;
      if (!ws || ws.readyState > 1) {
        // 后台停留过久被服务端回收、或通道已断：回到前台立即重建会话，
        // 而不是把最后一帧冻在屏幕上等用户手动刷新
        if (!document.hidden && self.currentUrl && !self._compatRetryTimer) {
          self._compatFrameShown = false;
          self.startLoading();
          self.connectCompat(self.currentUrl, { resume: self._compatSessionId });
        }
        return;
      }
      // 握手进行中：等 ready 回调里按 document.hidden 统一处理
      if (ws.readyState !== 1) return;
      if (document.hidden) {
        self.sendCompatInput({ type: 'pause' });
        // 页面在后台时视频通道已停（服务端 pause 分支），本地解码器同步释放；
        // 回到前台服务端会重新发 video-start，这里重建
        self.stopCompatVideo();
        self.compatAudioActive = false;
        self._audioNext = 0;
        if (self._audioCtx) {
          try { self._audioCtx.suspend(); } catch (e) {}
        }
      } else {
        self.sendCompatInput({ type: 'resume' });
        if (self.compatAudio && self._audioCtx) {
          try { self._audioCtx.resume(); } catch (e) {}
          self._audioNext = 0;
        }
        // 回到前台先探活：后台期间定时器被节流，链路可能已经半开（切网 / NAT 超时）。
        // 2 秒内收不到任何消息就主动断开重连，避免「回来了但画面永远不动」。
        self.sendCompatInput({ type: 'ping', t: Date.now() });
        clearTimeout(self._compatProbeTimer);
        self._compatProbeTimer = setTimeout(function() {
          self._compatProbeTimer = null;
          if (document.hidden || !self.compatMode) return;
          // 只有确认过「服务端会心跳」时才敢按无响应判死：老服务端不回 ping，
          // 拿它当依据会导致每次切回前台都重连一次
          if (self._compatServerPingSeen &&
              Date.now() - (self._compatLastMsgAt || 0) > 1600) {
            try { if (self._compatWs) self._compatWs.close(); } catch (e) {}
          }
        }, 2000);
      }
    },
    onCompatMessage: function(ev) {
      var self = this;
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.type === 'ready') {
        // 服务端确认的视口尺寸（CSS 像素）与触摸能力：坐标换算与键盘按钮都依赖它
        self.compatViewW = Number(msg.width) || 0;
        self.compatViewH = Number(msg.height) || 0;
        self.compatBaseW = Number(msg.baseWidth) || self.compatViewW;
        self.compatBaseH = Number(msg.baseHeight) || self.compatViewH;
        self.compatFrameW = Number(msg.frameWidth) || self.compatViewW;
        self.compatFrameH = Number(msg.frameHeight) || self.compatViewH;
        self.compatTouch = !!msg.touch;
        // 记下会话 id：异常断开时带它重连，服务端可以原地续接（保留页面与滚动位置）
        if (msg.session) self._compatSessionId = String(msg.session);
        // 服务端回传的画质模式：重连后与本地偏好对齐（避免显示与实际不一致）
        if (typeof msg.game === 'boolean') self.compatGame = msg.game;
        if (msg.game && !self.isFullscreen) self.isFullscreen = true;
        self.compatGameBusy = false;
        // 通道就绪后再挂视口监听：此时容器尺寸才是最终可用区域
        self.setupCompatResize();
        // 通道恢复正常：重置自动重连计数，下次异常断开重新从第一次开始
        self._compatRetry = 0;
        // 心跳 + 解码耗时上报：服务端据此判断「这台设备解不动当前画质」并自动降档
        self.startCompatHeartbeat();
        // 会话重建（刷新 / 重连）后恢复用户的声音偏好
        if (self.compatAudio && self.compatAudioSupported) {
          self._audioNext = 0;
          self.sendCompatInput({ type: 'audio', enabled: true });
        }
        // 后台自动重建的会话要立刻暂停，避免屏幕没亮着却还在跑帧流
        if (document.hidden) self.sendCompatInput({ type: 'pause' });
        return;
      }
      if (msg.type === 'ping') {
        // 服务端保活：立刻回 pong，让它知道链路仍然是活的。
        // 同时记下「这个服务端会发心跳」——老版本服务端不发，前端就不能拿超时去重连，
        // 否则会变成每 40 秒刷新一次页面。
        self._compatServerPingSeen = true;
        self.sendCompatInput({ type: 'pong', t: msg.t || Date.now() });
        return;
      }
      if (msg.type === 'pong') {
        // 用本机发出的 t 算 RTT（只用客户端时钟，不受两端时钟偏差影响）；
        // 取 EWMA 平滑，避免偶发一次抖动让面板数字乱跳
        var sentAt = Number(msg.t) || 0;
        if (sentAt > 0) {
          var rtt = Date.now() - sentAt;
          if (rtt >= 0 && rtt < 10000) {
            self.compatRtt = self.compatRtt
              ? Math.round(self.compatRtt * 0.6 + rtt * 0.4)
              : rtt;
          }
        }
        return;
      }
      // 服务端性能数据：帧率 / 编码耗时 / 输入响应耗时 / 帧尺寸 / 当前档位
      if (msg.type === 'stats') {
        self.compatStats = {
          fps: Number(msg.fps) || 0,
          encodeMs: Number(msg.encodeMs) || 0,
          inputMs: Number(msg.inputMs) || 0,
          decodeMs: Number(msg.decodeMs) || 0,
          width: Number(msg.width) || 0,
          height: Number(msg.height) || 0,
          scale: Number(msg.scale) || 0,
          quality: Number(msg.quality) || 0,
          level: Number(msg.level) || 0
        };
        return;
      }
      // 画质档位自适应回执：仅用于诊断（画质会自己升降，不打扰用户）
      if (msg.type === 'quality') return;
      // 视频通道就绪：服务端已停掉 JPEG 帧流，后续画面全部来自 0x03 TS 块
      if (msg.type === 'video-start') {
        self.startCompatVideo(msg);
        return;
      }
      // 视频通道结束（服务端回落 JPEG / 暂停 / 关闭）：立刻释放解码器，等 JPEG 帧恢复
      if (msg.type === 'video-stop') {
        self.stopCompatVideo();
        return;
      }
      // 视频通道的编码侧统计（服务端每 2 秒一条）：只更新性能面板
      if (msg.type === 'video-stats') {
        self.onCompatVideoStats(msg);
        return;
      }
      // 页面加载失败（DNS 解析失败 / 连接被拒 / 证书错误）：服务端拿到 unreachableUrl 时下发，
      // 避免前端一直转圈到 60 秒兜底
      if (msg.type === 'load-error') {
        self.stopLoading();
        self.compatError = '页面加载失败：' + (msg.url || '目标站点不可达');
        return;
      }
      // 渲染进程崩溃：服务端已在原地重载页面，这里只提示并恢复加载态
      if (msg.type === 'crashed') {
        self.compatError = msg.message || '页面渲染进程已崩溃，正在自动恢复…';
        self._compatFrameShown = false;
        self.startLoading();
        return;
      }
      if (msg.type === 'history') {
        // 页面自身的导航历史：决定顶部返回是页内后退还是退出浏览
        self.compatCanBack = !!msg.canBack;
        self.compatCanForward = !!msg.canForward;
        if (msg.title) self.pageTitle = msg.title;
        return;
      }
      if (msg.type === 'title') {
        // 兼容模式页面标题（分享到聊天/社区时带上）
        if (msg.title) self.pageTitle = msg.title;
        return;
      }
      if (msg.type === 'resized') {
        // 服务端已按新视口重设画面，后续帧按新尺寸下发
        self.compatViewW = Number(msg.width) || self.compatViewW;
        self.compatViewH = Number(msg.height) || self.compatViewH;
        self.compatBaseW = Number(msg.baseWidth) || self.compatBaseW;
        self.compatBaseH = Number(msg.baseHeight) || self.compatBaseH;
        if (msg.frameWidth) self.compatFrameW = Number(msg.frameWidth) || self.compatFrameW;
        if (msg.frameHeight) self.compatFrameH = Number(msg.frameHeight) || self.compatFrameH;
        return;
      }
      if (msg.type === 'audio') {
        self.enqueueCompatAudio(msg.data, Number(msg.rate) || 24000);
        return;
      }
      if (msg.type === 'audio-state') {
        // 服务端回执：页面环境无法采集时把按钮复位并禁用
        if (msg.available === false) {
          self.compatAudioSupported = false;
          self.compatAudio = false;
          self.haltCompatAudio();
        } else {
          self.compatAudioSupported = true;
        }
        return;
      }
      if (msg.type === 'mode-state') {
        // 服务端已按新模式重设帧流：以回执为准更新开关、视口尺寸与坐标换算基准
        self.compatGame = !!msg.game;
        if (msg.width) self.compatViewW = Number(msg.width) || self.compatViewW;
        if (msg.height) self.compatViewH = Number(msg.height) || self.compatViewH;
        if (msg.baseWidth) self.compatBaseW = Number(msg.baseWidth) || self.compatBaseW;
        if (msg.baseHeight) self.compatBaseH = Number(msg.baseHeight) || self.compatBaseH;
        if (msg.frameWidth) self.compatFrameW = Number(msg.frameWidth) || self.compatFrameW;
        if (msg.frameHeight) self.compatFrameH = Number(msg.frameHeight) || self.compatFrameH;
        self.compatGameBusy = false;
        clearTimeout(self._compatGameTimer);
        self._compatGameTimer = null;
        var fw = self.compatFrameW || self.compatViewW;
        var fh = self.compatFrameH || self.compatViewH;
        self.flashCompatGameTip(msg.game
          ? '云游戏画质已开启 · 帧 ' + fw + '×' + fh + ' · 最高 60fps'
          : '已恢复普通画质 · 帧 ' + fw + '×' + fh);
        return;
      }
      if (msg.type === 'focus') {
        // 页面内输入框获得焦点：移动端没有系统键盘可唤起，自动展开输入条
        if (msg.input && self.compatTouch) {
          self.compatKeyboardOpen = true;
          self.$nextTick(function() {
            if (self.$refs.compatTextInput) self.$refs.compatTextInput.focus();
          });
        }
        return;
      }
      if (msg.type === 'longpress-state') {
        // 服务端回执：真的补出了右键菜单，后续 touchend 用 cancel 收尾，
        // 否则合成的点击会落在菜单上把它关掉；没补则恢复移动转发，手指仍是自由拖动。
        if (msg.fired) {
          self._compatHoldFired = true;
        } else {
          self._compatHoldPending = false;
        }
        return;
      }
      if (msg.type === 'frame') {
        // 视频通道接管期间不再接受 JPEG 帧（老协议 base64 帧同理）
        if (!this.compatVideoMode) this.drawCompatFrame(msg);
        return;
      }
      if (msg.type === 'loaded') {
        this.stopLoading();
        return;
      }
      if (msg.type === 'url') {
        // 无头浏览器内的跳转：同步到地址栏与历史（保持单一地址来源）
        if (msg.url && /^https?:\/\//i.test(msg.url)) {
          this.currentUrl = msg.url;
          this.urlText = msg.url;
          this.addHistory(msg.url);
        }
        return;
      }
      if (msg.type === 'error') {
        this.compatError = msg.message || '兼容模式异常';
        // 会话不可用时停止声音，避免按钮停留在「开启」状态却收不到数据
        this.compatAudio = false;
        this.haltCompatAudio();
        this.stopLoading();
        return;
      }
      if (msg.type === 'closed') {
        this.compatAudio = false;
        this.haltCompatAudio();
        this.stopLoading();
      }
    },
    // 逐帧绘制：同一时刻只解码一张图，避免高帧率下堆积造成卡顿。
    // 优先 Blob + createImageBitmap：JPEG 解码在浏览器解码线程完成，不阻塞主线程绘制；
    // 老内核不支持时回退到 Image + data URL。
    drawCompatFrame: function(msg) {
      var self = this;
      var canvas = self.$refs.compatCanvas;
      if (!canvas) return;
      if (!msg.buffer && !msg.data) return;
      if (self._compatBusy) {
        // 只保留最新一帧：解码跟不上时旧帧没有价值
        self._compatPending = msg;
        // 计数：客户端解不动时由 perf 上报给服务端，触发自动降档
        self._compatDroppedWindow = (self._compatDroppedWindow || 0) + 1;
        // 解码看门狗：个别内核上 createImageBitmap 可能迟迟不回调，
        // 忙标志一旦卡住，画面会永久停在上一帧（表现为「卡住、滑不动」）。
        if (Date.now() - (self._compatBusyAt || 0) > 1200) {
          self._compatBusy = false;
          self._compatBusyAt = 0;
          self.drawCompatFrame(msg);
        }
        return;
      }
      self._compatBusy = true;
      self._compatBusyAt = Date.now();
      // 解码 + 绘制的端到端耗时（含解码线程排队）：这是「设备能不能吃下当前画质」的唯一可信指标，
      // 服务端发送缓冲看不出来，只能由前端测量后上报
      var startedAt = (window.performance && performance.now) ? performance.now() : Date.now();
      // 画布尺寸按图片真实像素设置（含帧像素倍数），坐标换算另用 viewWidth/viewHeight
      var paint = function(source, cw, ch) {
        try {
          cw = cw || source.naturalWidth || source.videoWidth;
          ch = ch || source.naturalHeight || source.videoHeight;
          if (canvas.width !== cw) canvas.width = cw;
          if (canvas.height !== ch) canvas.height = ch;
          var ctx = self.compatCanvasContext(canvas);
          if (ctx) ctx.drawImage(source, 0, 0);
        } catch (e) {}
        // 收到首帧即视为「已经能看了」：收起加载遮罩，否则页面迟迟不触发 load
        // 时会一直盖在画布上，导致触摸和点击全部被遮罩吞掉。
        if (!self._compatFrameShown) {
          self._compatFrameShown = true;
          self.stopLoading();
        }
        var now = (window.performance && performance.now) ? performance.now() : Date.now();
        var cost = now - startedAt;
        if (cost >= 0 && cost < 3000) {
          self._compatDecodeEwma = self._compatDecodeEwma
            ? self._compatDecodeEwma * 0.6 + cost * 0.4
            : cost;
          self._compatDrawnWindow = (self._compatDrawnWindow || 0) + 1;
        }
      };
      var next = function() {
        self._compatBusy = false;
        self._compatBusyAt = 0;
        if (self._compatPending) {
          var pending = self._compatPending;
          self._compatPending = null;
          self.drawCompatFrame(pending);
        }
      };
      // 二进制帧直接包成 Blob；旧协议的 base64 帧走兜底转换
      var makeBlob = function() {
        if (typeof Blob === 'undefined') return null;
        if (msg.buffer) {
          try { return new Blob([msg.buffer], { type: 'image/jpeg' }); } catch (e) { return null; }
        }
        try {
          var bin = atob(msg.data);
          var bytes = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return new Blob([bytes], { type: 'image/jpeg' });
        } catch (e) { return null; }
      };
      if (!self._compatUseImg && window.createImageBitmap) {
        var blob = makeBlob();
        if (blob) {
          var options = { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
          var task;
          try {
            task = createImageBitmap(blob, options);
          } catch (e) {
            // 老内核不认第三个参数：退回两参数调用
            try { task = createImageBitmap(blob); } catch (e2) { task = null; }
          }
          if (task) {
            task.then(function(bmp) {
              paint(bmp, bmp.width, bmp.height);
              try { if (bmp.close) bmp.close(); } catch (e) {}
              next();
            }).catch(function() {
              // 个别内核的解码器不接受 Blob JPEG：回退并记住，后续直接走 Image
              self._compatUseImg = true;
              self._compatBusy = false;
              self._compatBusyAt = 0;
              self.drawCompatFrame(msg);
            });
            return;
          }
        }
      }
      var img = new Image();
      var url = '';
      var isObjectUrl = false;
      if (msg.buffer) {
        var fallbackBlob = makeBlob();
        if (fallbackBlob) {
          try {
            url = URL.createObjectURL(fallbackBlob);
            isObjectUrl = true;
          } catch (e) { url = ''; }
        }
      } else if (msg.data) {
        url = 'data:image/jpeg;base64,' + msg.data;
      }
      if (!url) {
        next();
        return;
      }
      img.onload = function() {
        paint(img);
        if (isObjectUrl) { try { URL.revokeObjectURL(url); } catch (e) {} }
        next();
      };
      img.onerror = function() {
        if (isObjectUrl) { try { URL.revokeObjectURL(url); } catch (e) {} }
        next();
      };
      img.src = url;
    },
    // 画布 2D 上下文只创建一次：
    //   · 每帧 getContext('2d') 是一次带参数解析的属性查找，高频绘制时纯属浪费
    //   · alpha:false 让合成器跳过透明通道混合；desynchronized 提示浏览器走低延迟呈现路径，
    //     触摸拖动时画面更跟手（不支持这两个选项的老内核会自动忽略 / 回退）
    compatCanvasContext: function(canvas) {
      if (this._compatCtx) return this._compatCtx;
      if (!canvas) return null;
      var ctx = null;
      try { ctx = canvas.getContext('2d', { alpha: false, desynchronized: true }); } catch (e) { ctx = null; }
      if (!ctx) {
        try { ctx = canvas.getContext('2d', { alpha: false }); } catch (e) { ctx = null; }
      }
      if (!ctx) {
        try { ctx = canvas.getContext('2d'); } catch (e) { ctx = null; }
      }
      this._compatCtx = ctx;
      return ctx;
    },
    // ===== 视频通道（H.264 + WebCodecs）=====
    // 服务端 video-start 后建立解码器；video-stop / 断开 / 解码失败时释放并回落 JPEG。
    startCompatVideo: function(msg) {
      var self = this;
      self.stopCompatVideo();
      var canvas = self.$refs.compatCanvas;
      if (!canvas) return;
      self._compatVideo = new H264TsPlayer(canvas, {
        onFrame: function() {
          // 首帧上屏即收起加载遮罩（与 JPEG 通道的 _compatFrameShown 同一语义），
          // 同时清掉首帧超时定时器：画面已经出来了，不需要兜底了
          if (!self._compatFrameShown) {
            self._compatFrameShown = true;
            self.stopLoading();
          }
          clearTimeout(self._compatVideoFirstFrameTimer);
          self._compatVideoFirstFrameTimer = null;
          // 视频解码耗时也计入 EWMA：服务端降档逻辑用它判断设备能力
          var st = self._compatVideo.stats();
          if (st.decodeMs > 0) {
            self._compatDecodeEwma = self._compatDecodeEwma
              ? self._compatDecodeEwma * 0.6 + st.decodeMs * 0.4
              : st.decodeMs;
          }
          self._compatDrawnWindow = (self._compatDrawnWindow || 0) + 1;
        },
        onError: function(message) {
          // 解码失败（内核不支持 / 参数集异常）：释放解码器并让服务端停掉视频通道，
          // 回到 JPEG。本会话内不再尝试视频（能力标记置否，重连也不再声明 video=1）
          self._compatVideoCapable = false;
          self.stopCompatVideo();
          self.sendCompatInput({ type: 'video-off' });
          self.flashCompatGameTip('视频通道已停止（' + (message || '解码失败') + '），已恢复普通画质');
        }
      });
      self.compatVideoMode = true;
      // 画布上已经有一帧画面（JPEG 通道在视频接管前一直在放）时不要盖加载遮罩：
      // 视频首帧通常 40–60ms 就到，遮罩盖上去再撤掉就是一次无意义的闪屏。
      // 只有「本来就没画面」时（例如冷启动直接走视频）才需要遮罩。
      var hadFrame = !!self._compatFrameShown;
      self._compatFrameShown = !!hadFrame;
      if (!hadFrame) self.startLoading();
      // 首帧超时兜底（改动前先读）：个别内核（尤其 Safari）的 VideoDecoder
      // 存在「配置成功但静默不出帧」的情况——不报错、也没有 onError。
      // 没有这层兜底时加载遮罩会一直盖在画布上，触摸全部被遮罩吃掉，
      // 用户看到的就是「画面卡住 + 触控失灵」。超时后按解码失败处理，回 JPEG。
      clearTimeout(self._compatVideoFirstFrameTimer);
      self._compatVideoFirstFrameTimer = setTimeout(function() {
        if (self.compatVideoMode && !self._compatFrameShown) {
          console.warn('[compat] 视频通道 2.5 秒无首帧，判定解码失败，回落 JPEG');
          self._compatVideoCapable = false;
          self.stopCompatVideo();
          self.sendCompatInput({ type: 'video-off' });
          self.flashCompatGameTip('本设备暂不支持视频串流，已恢复普通画质');
        }
      }, 2500);
      self.flashCompatGameTip('视频通道已开启 · H.264 ' +
        (msg.width || '?') + '×' + (msg.height || '?') + ' · 60fps');
    },
    stopCompatVideo: function() {
      var v = this._compatVideo;
      if (v) {
        try { v.stop(); } catch (e) {}
        this._compatVideo = null;
      }
      clearTimeout(this._compatVideoFirstFrameTimer);
      this._compatVideoFirstFrameTimer = null;
      // 解码器已清空，画布上残留最后一帧没关系：JPEG 帧恢复后会被覆盖
      this.compatVideoMode = false;
    },
    // 服务端编码侧统计：fps/frames/dropped 每 2 秒一条。
    // 视频模式下 JPEG 的 stats 消息不再产生，性能面板的数据由这里接管。
    onCompatVideoStats: function(msg) {
      this._compatVideoStatsAt = Date.now();
      this._compatVideoStats = {
        fps: Number(msg.fps) || 0,
        frames: Number(msg.frames) || 0,
        dropped: Number(msg.dropped) || 0
      };
      var decodeMs = 0;
      if (this._compatVideo) {
        var st = this._compatVideo.stats();
        decodeMs = st.decodeMs;
      }
      this.compatStats = Object.assign({}, this.compatStats, {
        fps: this._compatVideoStats.fps,
        width: this.compatFrameW || this.compatStats.width,
        height: this.compatFrameH || this.compatStats.height,
        decodeMs: decodeMs
      });
    },
    // 兼容模式心跳：
    //   · 每 2 秒发一次应用层 ping，既当保活也算网络 RTT（性能面板里的「网络」）
    //   · 每 3 秒上报一次解码耗时，供服务端按设备能力降档
    //   · 40 秒一条消息都没收到说明链路已半开（切网 / NAT 超时），主动断开触发重连
    startCompatHeartbeat: function() {
      var self = this;
      self.stopCompatHeartbeat();
      self._compatLastMsgAt = Date.now();
      self._compatLastPingAt = 0;
      self._compatPingTimer = setInterval(function() {
        var ws = self._compatWs;
        if (!self.compatMode || !ws || ws.readyState !== 1) return;
        var now = Date.now();
        if (self._compatServerPingSeen && !document.hidden &&
            now - (self._compatLastMsgAt || now) > 40000) {
          try { ws.close(); } catch (e) {}
          return;
        }
        if (now - (self._compatLastPingAt || 0) >= 2000) {
          self._compatLastPingAt = now;
          self.sendCompatInput({ type: 'ping', t: now });
        }
        self.reportCompatPerf();
      }, 1000);
    },
    stopCompatHeartbeat: function() {
      if (this._compatPingTimer) {
        clearInterval(this._compatPingTimer);
        this._compatPingTimer = null;
      }
    },
    reportCompatPerf: function() {
      var drawn = this._compatDrawnWindow || 0;
      var dropped = this._compatDroppedWindow || 0;
      this._compatDrawnWindow = 0;
      this._compatDroppedWindow = 0;
      // 没有出过帧（页面静止）时不上报解码耗时：陈旧值会让服务端误判为「设备解不动」
      if (!drawn && !dropped) return;
      var decodeMs = drawn ? Math.round((this._compatDecodeEwma || 0) * 10) / 10 : 0;
      this.sendCompatInput({ type: 'perf', decodeMs: decodeMs, dropped: dropped, drawn: drawn });
    },
    sendCompatInput: function(msg) {
      var ws = this._compatWs;
      if (!ws || ws.readyState !== 1) return;
      try { ws.send(JSON.stringify(msg)); } catch (e) {}
    },
    // ===== 兼容模式声音：服务端采集 PCM 分片，前端按块排期播放 =====
    toggleCompatAudio: function() {
      var self = this;
      if (!self.compatMode || !self.compatAudioSupported) return;
      if (self.compatAudio) {
        self.stopCompatAudio();
        return;
      }
      // 点击本身就是合法用户手势：此时创建 / 恢复 AudioContext，后续声音不会被自动播放策略拦截
      self.compatAudio = true;
      try {
        if (!self._audioCtx) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (AC) self._audioCtx = new AC();
        }
        // 主音量节点：静音时把增益压到 0。只靠 ctx.suspend() 在部分 WebView / iOS 内核上
        // 对已排期的 buffer 不立即生效，用户感受就是「点了静音还有声音」。
        if (self._audioCtx && !self._audioGain) {
          self._audioGain = self._audioCtx.createGain();
          self._audioGain.connect(self._audioCtx.destination);
        }
        if (self._audioGain) self._audioGain.gain.value = 1;
        if (self._audioCtx && self._audioCtx.state === 'suspended') self._audioCtx.resume();
      } catch (e) {}
      self._audioNext = 0;
      self.sendCompatInput({ type: 'audio', enabled: true });
    },
    stopCompatAudio: function() {
      this.compatAudio = false;
      this.haltCompatAudio();
      this.sendCompatInput({ type: 'audio', enabled: false });
    },
    // 只停播放（通道重建 / 退出时用），不改变用户的声音偏好
    haltCompatAudio: function() {
      var self = this;
      self.compatAudioActive = false;
      clearTimeout(self._audioPulseTimer);
      self._audioNext = 0;
      // 双保险：先把主增益压到 0，并逐个 stop() 已排期的音源。
      // 某些内核 suspend() 是异步的，已经排进音频线程的 buffer 还会响一小段，
      // 必须显式静音，否则「点了静音还能听到声音」。
      if (self._audioGain) {
        try { self._audioGain.gain.value = 0; } catch (e) {}
      }
      var srcs = self._audioSrcs || [];
      for (var i = 0; i < srcs.length; i++) {
        try { srcs[i].stop(); } catch (e) {}
      }
      self._audioSrcs = [];
      if (self._audioCtx) {
        try { self._audioCtx.suspend(); } catch (e) {}
      }
    },
    // PCM 分片（16 位小端单声道）→ AudioBuffer 排期播放；断档落后时直接对齐到当前时刻
    enqueueCompatAudio: function(b64, rate) {
      var self = this;
      if (!self.compatAudio || !b64 || !self._audioCtx) return;
      var ctx = self._audioCtx;
      if (ctx.state === 'suspended') {
        try { ctx.resume(); } catch (e) {}
      }
      var bin;
      try { bin = atob(b64); } catch (e) { return; }
      var n = bin.length >> 1;
      if (!n) return;
      var buf;
      try { buf = ctx.createBuffer(1, n, rate || 24000); } catch (e) { return; }
      var ch = buf.getChannelData(0);
      for (var i = 0; i < n; i++) {
        var v = (bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8)) << 16 >> 16;
        ch[i] = v / 32768;
      }
      var src = ctx.createBufferSource();
      src.buffer = buf;
      // 统一经主增益节点出声：静音时只需把增益压到 0，无需依赖内核 suspend() 的时效
      try { src.connect(self._audioGain || ctx.destination); } catch (e) { return; }
      var now = ctx.currentTime;
      // 缓冲区断档（页面静音 / 切后台 / 网络抖动）后重新对齐，避免声音越拖越晚
      if (!self._audioNext || self._audioNext < now - 0.1 || self._audioNext > now + 1.2) {
        self._audioNext = now + 0.04;
      }
      try { src.start(self._audioNext); } catch (e) { return; }
      // 记录在播音源：静音时逐个 stop()，保证已排期的声音立刻中断
      if (!self._audioSrcs) self._audioSrcs = [];
      self._audioSrcs.push(src);
      src.onended = function() {
        var k = self._audioSrcs ? self._audioSrcs.indexOf(src) : -1;
        if (k >= 0) self._audioSrcs.splice(k, 1);
      };
      self._audioNext += buf.duration;
      self.compatAudioActive = true;
      clearTimeout(self._audioPulseTimer);
      self._audioPulseTimer = setTimeout(function() { self.compatAudioActive = false; }, 600);
    },
    // 画布在视口内的位置与尺寸缓存：
    // getBoundingClientRect 会触发布局信息回读（强制 flush 样式），
    // 触摸滑动的每个 touchmove 都要调用一次的话，60–120Hz 下这段开销直接压在输入链路上。
    // 画布本身不可滚动、位置只随窗口 / 顶栏尺寸变化，因此缓存 400ms 并主动失效即可。
    compatRect: function() {
      var canvas = this.$refs.compatCanvas;
      if (!canvas) return null;
      var now = Date.now();
      var cached = this._compatRectCache;
      if (cached && now - cached.at < 400) return cached;
      var rect = canvas.getBoundingClientRect();
      var entry = {
        at: now,
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height
      };
      this._compatRectCache = entry;
      return entry;
    },
    // 把画布内的 CSS 坐标换算成无头浏览器的视口坐标（CSS 像素）
    // 画布以 object-fit: contain 居中缩放，两侧/上下可能有留白，需要按实际绘制区域换算。
    // 注意：canvas.width/height 是物理像素（含帧像素倍数），Input.* 需要 CSS 像素，
    // 所以必须用服务端下发的 viewWidth/viewHeight 换算，否则高 dpr 下坐标会偏移一倍。
    compatPointFromClient: function(clientX, clientY) {
      var rect = this.compatRect();
      if (!rect) return { x: 0, y: 0 };
      var vw = this.compatViewW || 1280;
      var vh = this.compatViewH || 800;
      var scale = Math.min(rect.width / vw, rect.height / vh);
      if (!scale || scale <= 0) return { x: 0, y: 0 };
      var offsetX = (rect.width - vw * scale) / 2;
      var offsetY = (rect.height - vh * scale) / 2;
      var x = (clientX - rect.left - offsetX) / scale;
      var y = (clientY - rect.top - offsetY) / scale;
      return {
        x: Math.round(Math.max(0, Math.min(vw - 1, x))),
        y: Math.round(Math.max(0, Math.min(vh - 1, y)))
      };
    },
    compatPoint: function(e) {
      return this.compatPointFromClient(e.clientX, e.clientY);
    },
    // 指针移动按帧合并：高频 mousemove（120Hz 触控板）不必逐条走 WS，只发最新位置
    onCompatMouseMove: function(e) {
      var self = this;
      self._mousePos = self.compatPoint(e);
      self._mouseButtons = e.buttons || 0;
      if (self._mouseRaf) return;
      self._mouseRaf = requestAnimationFrame(function() {
        self._mouseRaf = 0;
        var p = self._mousePos;
        if (!p || !self.compatMode) return;
        self.sendCompatInput({ type: 'mouse', event: 'mouseMoved', x: p.x, y: p.y, button: 'none', buttons: self._mouseButtons || 0 });
      });
    },
    onCompatMouseDown: function(e) {
      // 取消尚未发出的移动合并帧，避免按下用的是旧坐标
      if (this._mouseRaf) { cancelAnimationFrame(this._mouseRaf); this._mouseRaf = 0; }
      var p = this.compatPoint(e);
      var canvas = this.$refs.compatCanvas;
      if (canvas) canvas.focus();
      this.sendCompatInput({ type: 'mouse', event: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
    },
    onCompatMouseUp: function(e) {
      var p = this.compatPoint(e);
      this.sendCompatInput({ type: 'mouse', event: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 1 });
    },
    // 滚轮按帧合并增量：触控板一帧内可能来多个事件，合并后总位移不变、WS 消息量大幅下降
    onCompatWheel: function(e) {
      var self = this;
      self._wheelPos = self.compatPoint(e);
      self._wheelDx = (self._wheelDx || 0) + (e.deltaX || 0);
      self._wheelDy = (self._wheelDy || 0) + (e.deltaY || 0);
      if (self._wheelRaf) return;
      self._wheelRaf = requestAnimationFrame(function() {
        self._wheelRaf = 0;
        var p = self._wheelPos;
        var dx = self._wheelDx || 0;
        var dy = self._wheelDy || 0;
        self._wheelDx = 0;
        self._wheelDy = 0;
        if (!p || !self.compatMode || (!dx && !dy)) return;
        // 云游戏只提高帧像素、不改排版视口，滚轮增量（CSS 像素）无需换算
        self.sendCompatInput({ type: 'wheel', x: p.x, y: p.y, deltaX: dx, deltaY: dy });
      });
    },
    // ===== 触摸：1~2 指原样转发为 CDP 触摸序列，3 指及以上才转为浏览器原生缩放 =====
    // 把当前手指集合换算成 CDP 触摸点列表。
    // id 直接取 touch.identifier：同一根手指在整个按下期间保持不变。
    // 注意抬起时要用 touchend 的 changedTouches 指明「哪一根被抬起」——
    // CDP 的 touchEnd 语义是 touchPoints 即本次抬起的触点，传剩余点会抬错手指。
    compatTouchPoints: function(list) {
      var pts = [];
      if (!list) return pts;
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        var p = this.compatPointFromClient(t.clientX, t.clientY);
        // Chrome 的 touch.identifier 从 0 开始，而服务端会把 0 归一成 1，
        // 与第一根手指撞号导致多指被当成同一指，所以统一 +1 得到 1..N
        var id = (typeof t.identifier === 'number' ? t.identifier : i) + 1;
        pts.push({ x: p.x, y: p.y, id: id });
      }
      return pts;
    },
    // 开始一段多指序列前，把单指状态清干净（长按计时、采样都作废）
    startCompatMultiTouch: function() {
      this.clearCompatLongPress();
      // 长按状态必须一并复位：长按触发后第二根手指落下时，若还留着 _compatHoldPending，
      // 后续所有移动都会被吞掉（表现就是加了第二根手指后页面完全不动）
      this._compatHoldPending = false;
      this._compatHoldFired = false;
      this._compatTouch = null;
      this._compatMulti = true;
    },
    // 长按兜底：单指按住 600ms 且位移不超过原生 touch slop（8 px）才算长按。
    // 无头浏览器不一定把合成触摸识别成 GestureLongPress，页面就收不到 contextmenu；
    // 这里主动把长按上报给服务端，由服务端补一次右键（页面已自己响应过则不会重复发）。
    armCompatLongPress: function(p) {
      var self = this;
      self.clearCompatLongPress();
      self._compatHoldPending = false;
      self._compatHoldFired = false;
      // 云游戏模式不参与长按：那里长按就是按住开火 / 蓄力键，按住不动 600ms
      // 会先冻结一段移动转发，摇杆/视角就会出现「黏一下」的顿感（服务端也有同样兜底）
      if (self.compatGame) return;
      self._compatHoldTimer = setTimeout(function() {
        self._compatHoldTimer = null;
        if (!self._compatTouchDown || self._compatMulti || self._compatPinch) return;
        if (!self._compatTouch || self._compatTouch.id !== p.id) return;
        // 按住期间不再转发移动：否则菜单刚弹出就被后续 move 拖走
        self._compatHoldPending = true;
        self.sendCompatInput({ type: 'longpress', x: p.x, y: p.y });
        // 轻微触觉反馈，让「长按已生效」可被感知；不支持的设备静默跳过
        try {
          if (navigator.vibrate) navigator.vibrate(15);
        } catch (e) {}
      }, 600);
    },
    clearCompatLongPress: function() {
      if (this._compatHoldTimer) {
        clearTimeout(this._compatHoldTimer);
        this._compatHoldTimer = null;
      }
    },
    onCompatTouchStart: function(e) {
      var self = this;
      if (!e.touches || !e.touches.length) return;
      // 点画面就让画布拿到焦点：外接键盘（平板 + 蓝牙键盘）的按键事件才有地方落
      var canvasEl = self.$refs.compatCanvas;
      if (canvasEl && document.activeElement !== canvasEl) {
        try { canvasEl.focus(); } catch (err) {}
      }
      // 点画面即收起输入条，避免系统键盘一直占着半屏
      if (self.compatKeyboardOpen) self.compatKeyboardOpen = false;
      // 全屏时顶部下滑退出全屏：画布吃掉了全部触摸，文档级的边缘手势在画布上收不到，
      // 这里在画布上截住最顶部 26px 的单指下滑，不转发给页面（游戏里几乎不会在顶边操作）
      if (self.isFullscreen && !self._compatPinch && e.touches.length === 1) {
        var rect = self.compatRect();
        var first = e.touches[0];
        if (rect && first && (first.clientY - rect.top) <= 26) {
          // 这段手势完全由本机处理，不下发、也不计入触摸状态（避免抬手时误发 cancel）
          self._compatFsSwipe = { y0: first.clientY };
          return;
        }
      }
      self._compatTouchCount = e.touches.length;
      self._compatTouchDown = true;
      // 3 指及以上才是页面缩放。2 指以内必须原样转发：
      // 云游戏要「左手摇杆 + 右手按键」同时按住，此前把双指直接吞成捏合，
      // 页面从未收到第二根手指，表现就是「不支持多点触摸」。
      if (e.touches.length >= 3) {
        if (self._compatTouch || self._compatMulti) {
          self.startCompatMultiTouch();
          self.sendCompatInput({ type: 'touch', event: 'cancel', points: [] });
        }
        self.startCompatPinch(e);
        return;
      }
      var pts = self.compatTouchPoints(e.touches);
      if (pts.length === 1) {
        self._compatMulti = false;
        self._compatTouch = {
          id: pts[0].id,
          lastX: pts[0].x,
          lastY: pts[0].y,
          // 手势起点：长按判定只用「按下点 → 当前点」的位移，避免抖动累积误判
          originX: pts[0].x,
          originY: pts[0].y
        };
        self.armCompatLongPress(pts[0]);
      } else {
        // 第二根手指落下：单指采样 / 长按计时让位给多指直通
        self.startCompatMultiTouch();
      }
      self.sendCompatInput({ type: 'touch', event: 'start', points: pts });
    },
    // 触摸移动必须逐条转发：合并到 requestAnimationFrame 后，
    // 重载页面上帧回调迟迟不来，慢速小位移就发不出去，表现就是「手指在滑、页面不动」。
    onCompatTouchMove: function(e) {
      var self = this;
      // 顶部下滑退出全屏：这段手势没有下发给页面，只在本机判定
      if (self._compatFsSwipe) {
        var fsTouch = e.touches && e.touches[0];
        if (!fsTouch) return;
        if (fsTouch.clientY - self._compatFsSwipe.y0 > 60) {
          self._compatFsSwipe = null;
          self.isFullscreen = false;
        }
        return;
      }
      if (!e.touches || !e.touches.length) return;
      if (self._compatPinch) {
        if (e.touches.length >= 3) self.moveCompatPinch(e);
        return;
      }
      var pts = self.compatTouchPoints(e.touches);
      self._compatTouchCount = pts.length;
      // 多指：每帧上报全部点，任何一根移动都要带上其余点，否则服务端会漏合成其它手指
      if (pts.length > 1) {
        self.sendCompatInput({ type: 'touch', event: 'move', points: pts });
        return;
      }
      var p = pts[0];
      var st = self._compatTouch;
      // 状态丢失（例如另一根手指刚抬起）时按当前位置接续，别把这次滑动丢掉
      if (!st || st.id !== p.id) {
        st = { id: p.id, lastX: p.x, lastY: p.y, originX: p.x, originY: p.y };
        self._compatTouch = st;
      }
      // 位移超过原生 touch slop 就说明用户是在拖，不是在长按
      if (self._compatHoldTimer &&
          (Math.abs(p.x - st.originX) > 8 || Math.abs(p.y - st.originY) > 8)) {
        self.clearCompatLongPress();
      }
      // 长按已触发：先冻结移动，避免刚弹出的菜单被后续 move 直接拖走；
      // 但手指继续移动超过 24px 时说明用户其实想拖（原生也是长按后继续派发 move），
      // 此时解除冻结恢复转发，否则页面会一直「卡住」到抬手。
      if (self._compatHoldPending) {
        if (Math.abs(p.x - st.originX) <= 24 && Math.abs(p.y - st.originY) <= 24) return;
        self._compatHoldPending = false;
      }
      // 阈值只用来过滤原地抖动：宁可多转发，也不能吞掉慢速滑动
      if (Math.abs(p.x - st.lastX) < 1 && Math.abs(p.y - st.lastY) < 1) return;
      st.lastX = p.x;
      st.lastY = p.y;
      self.sendCompatInput({ type: 'touch', event: 'move', points: [{ x: p.x, y: p.y, id: st.id }] });
    },
    // 多指缩放：记录起始指距（取前两指），之后按增量下发原生 pinch 手势（浏览器级缩放，非页面手势）
    startCompatPinch: function(e) {
      var a = e.touches[0];
      var b = e.touches[1];
      var pa = this.compatPointFromClient(a.clientX, a.clientY);
      var pb = this.compatPointFromClient(b.clientX, b.clientY);
      var dist = Math.sqrt(Math.pow(pa.x - pb.x, 2) + Math.pow(pa.y - pb.y, 2)) || 1;
      this._compatPinch = { startDist: dist, lastScale: 1, lastAt: 0 };
    },
    moveCompatPinch: function(e) {
      var p = this._compatPinch;
      if (!p) return;
      var a = e.touches[0];
      var b = e.touches[1];
      var pa = this.compatPointFromClient(a.clientX, a.clientY);
      var pb = this.compatPointFromClient(b.clientX, b.clientY);
      var dist = Math.sqrt(Math.pow(pa.x - pb.x, 2) + Math.pow(pa.y - pb.y, 2)) || 1;
      var scale = dist / p.startDist;
      // 累计变化不足 2% 或距上次下发不足 50ms 就先攒着，避免小抖动打满输入队列
      if (Math.abs(scale / p.lastScale - 1) < 0.02) return;
      var now = Date.now();
      if (now - p.lastAt < 50) return;
      p.lastAt = now;
      var inc = scale / p.lastScale;
      p.lastScale = scale;
      this.sendCompatInput({
        type: 'pinch',
        x: Math.round((pa.x + pb.x) / 2),
        y: Math.round((pa.y + pb.y) / 2),
        scaleFactor: inc
      });
    },
    onCompatTouchEnd: function(e) {
      var self = this;
      // 顶部下滑手势：从未下发给页面，抬手不需要收尾
      if (self._compatFsSwipe) {
        self._compatFsSwipe = null;
        self._compatTouchCount = 0;
        self._compatTouchDown = false;
        return;
      }
      var left = e && e.touches ? e.touches.length : 0;
      // 缩放过程中：仍有三指以上就继续；降到两指以内则结束缩放，剩下的手指接着用
      if (self._compatPinch) {
        if (left >= 3) return;
        self._compatPinch = null;
        self.clearCompatLongPress();
        self._compatHoldPending = false;
        self._compatHoldFired = false;
        if (!left) {
          self._compatTouchCount = 0;
          self._compatTouchDown = false;
          return;
        }
        var rest = self.compatTouchPoints(e.touches);
        self._compatTouchCount = rest.length;
        self._compatMulti = rest.length > 1;
        self._compatTouch = rest.length === 1 ? {
          id: rest[0].id,
          lastX: rest[0].x,
          lastY: rest[0].y,
          originX: rest[0].x,
          originY: rest[0].y
        } : null;
        self.sendCompatInput({ type: 'touch', event: 'start', points: rest });
        return;
      }
      // 还有手指按着：只上报本次被抬起的那几根（取 changedTouches）。
      // 实测：CDP touchEnd 的 touchPoints 就是「要抬起的点」，传剩余点会抬错手指——
      // 按住摇杆再点攻击键时反而会松开摇杆，这正是「不能同时按攻击键和方向键」的原因。
      if (left > 0) {
        self.clearCompatLongPress();
        self._compatHoldPending = false;
        // 注意：这里不清 _compatHoldFired。长按菜单已弹出时，剩下的手指最后抬起
        // 仍要用 cancel 收尾，否则合成的 clicked 会把菜单点掉。
        var released = self.compatTouchPoints(e.changedTouches);
        var pts = self.compatTouchPoints(e.touches);
        self._compatTouchCount = pts.length;
        self._compatMulti = pts.length > 1;
        self._compatTouch = pts.length === 1 ? {
          id: pts[0].id,
          lastX: pts[0].x,
          lastY: pts[0].y,
          originX: pts[0].x,
          originY: pts[0].y
        } : null;
        // changedTouches 为空属于异常事件，宁可不下发也不能误抬全部手指
        if (released.length) {
          self.sendCompatInput({ type: 'touch', event: 'end', points: released });
        }
        return;
      }
      self.clearCompatLongPress();
      self._compatTouchCount = 0;
      self._compatTouchDown = false;
      var fired = self._compatHoldFired;
      self._compatHoldPending = false;
      self._compatHoldFired = false;
      self._compatTouch = null;
      self._compatMulti = false;
      // 不要在前端补「甩动惯性」：CDP 触摸序列在页面里会由浏览器自己算出惯性，
      // 前端再补一段 6 步补间就会叠加成「划一点却滑出去很远」的飘移感。
      // 长按已触发（服务端补了右键）时用 cancel 收尾，避免 touchend 再合成一次点击把菜单点掉。
      self.sendCompatInput({ type: 'touch', event: fired ? 'cancel' : 'end', points: [] });
    },
    onCompatTouchCancel: function() {
      this._compatFsSwipe = null;
      this.clearCompatLongPress();
      this._compatHoldPending = false;
      this._compatHoldFired = false;
      this._compatPinch = null;
      // 多指序列没有 _compatTouch，必须靠计数判断是否需要通知服务端取消，
      // 否则页面会以为手指还按着（摇杆卡死在推满状态）
      var active = this._compatTouchDown || this._compatTouchCount > 0;
      this._compatTouch = null;
      this._compatMulti = false;
      this._compatTouchCount = 0;
      this._compatTouchDown = false;
      if (!active) return;
      this.sendCompatInput({ type: 'touch', event: 'cancel', points: [] });
    },
    // ===== 移动端文字输入：把输入条里的内容插入无头浏览器的焦点元素 =====
    toggleCompatKeyboard: function() {
      var self = this;
      self.compatKeyboardOpen = !self.compatKeyboardOpen;
      if (self.compatKeyboardOpen) {
        self.$nextTick(function() {
          if (self.$refs.compatTextInput) self.$refs.compatTextInput.focus();
        });
      }
    },
    onCompatTextInput: function(e) {
      // 输入法组合期间不转发，等 compositionend 一次性发送最终文本
      if (this._compatComposing) return;
      var value = e && e.target ? e.target.value : this.compatText;
      this.flushCompatText(value);
    },
    onCompatCompositionStart: function() {
      this._compatComposing = true;
    },
    onCompatCompositionEnd: function(e) {
      this._compatComposing = false;
      var value = e && e.target ? e.target.value : this.compatText;
      this.flushCompatText(value);
    },
    flushCompatText: function(value) {
      var text = typeof value === 'string' ? value : this.compatText;
      if (!text) return;
      this.compatText = '';
      this.sendCompatInput({ type: 'text', text: text });
    },
    onCompatTextSend: function() {
      if (this.compatText) {
        var text = this.compatText;
        this.compatText = '';
        this.sendCompatInput({ type: 'text', text: text });
      }
      this.sendCompatInput({ type: 'key', key: 'Enter', event: 'down' });
    },
    onCompatTextKeydown: function(e) {
      if (this._compatComposing || e.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        this.onCompatTextSend();
        return;
      }
      // 输入框已空时的退格才转发给页面（有内容时由输入框自己删）
      if (e.key === 'Backspace' && !this.compatText) {
        e.preventDefault();
        this.sendCompatInput({ type: 'key', key: 'Backspace', event: 'down' });
      }
    },
    // 键盘事件里哪些键要转发给页面：功能键 + 单字符（字母 / 数字 / 空格 / 标点）。
    // 云游戏靠 WASD / 空格 / 数字键操作，只发 insertText 是没有 keydown 的，游戏收不到。
    compatForwardableKey: function(key) {
      if (!key) return false;
      if (key === 'Enter' || key === 'Backspace' || key === 'Tab' || key === 'Escape' ||
          key === 'Delete' || key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' ||
          key === 'ArrowRight' || key === 'Home' || key === 'End' || key === 'PageUp' || key === 'PageDown') {
        return true;
      }
      return key.length === 1;
    },
    // 修饰键位掩码（CDP 定义：Alt=1 / Ctrl=2 / Meta=4 / Shift=8）
    compatKeyModifiers: function(e) {
      return (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
    },
    // 键盘按下：功能键与可打印字符统一走 keydown，页面能同时收到 keydown 与字符输入
    onCompatKeyDown: function(e) {
      var key = e.key;
      if (!this.compatForwardableKey(key)) return;
      // 组合键交给浏览器自身处理（复制粘贴 / 开发者快捷键等），不转发以免与服务端状态错乱
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if (!this._compatKeysDown) this._compatKeysDown = {};
      // 按住不放时浏览器会持续发 keydown：只转发第一次，抬起时再发 keyup，
      // 否则游戏里每帧都会收到一次「按下」，移动会一顿一顿
      if (e.repeat || this._compatKeysDown[key]) return;
      this._compatKeysDown[key] = true;
      this.sendCompatInput({
        type: 'key',
        key: key,
        event: 'down',
        modifiers: this.compatKeyModifiers(e)
      });
    },
    // 键盘抬起：游戏靠它停下角色（只发 keydown 不写 keyup，角色会一直往前跑）
    onCompatKeyUp: function(e) {
      var key = e.key;
      if (!this.compatForwardableKey(key)) return;
      var down = this._compatKeysDown;
      if (!down || !down[key]) return;
      delete down[key];
      e.preventDefault();
      this.sendCompatInput({
        type: 'key',
        key: key,
        event: 'up',
        modifiers: this.compatKeyModifiers(e)
      });
    },
    // 通道断开 / 失焦时补发所有 keyup：否则页面会以为按键一直按着（角色自动跑、开火不停）
    releaseCompatKeys: function() {
      var down = this._compatKeysDown || {};
      for (var k in down) {
        if (Object.prototype.hasOwnProperty.call(down, k)) {
          this.sendCompatInput({ type: 'key', key: k, event: 'up', modifiers: 0 });
        }
      }
      this._compatKeysDown = {};
    },
    // 从服务端拉取当前账号的浏览器数据，与本地合并后写回（多设备同步的核心）。
    // 本地还有未上传改动时跳过本次拉取，避免刚加的历史被远端旧数据覆盖。
    syncBrowserData: function() {
      var self = this;
      if (self._browserDataPending) return;
      if (!currentAccountId()) return;
      api.get('/web-proxy/browser-data').then(function(response) {
        var data = response && response.data && response.data.data;
        if (!data) return;
        var localHistory = loadFromStorage(scopedKey('history'));
        var localBookmarks = loadFromStorage(scopedKey('bookmarks'));
        var localHomepage = localStorage.getItem(scopedKey('homepage')) || '';
        var remoteHistory = Array.isArray(data.history) ? data.history : [];
        var remoteBookmarks = Array.isArray(data.bookmarks) ? data.bookmarks : [];
        var serverAt = Number(data.updatedAt) || 0;
        var lastSeen = Number(localStorage.getItem(scopedKey('serverAt'))) || 0;
        // 服务端在别的设备上被改过（含删除）：以服务端为准，本机只保留那次改动之后
        // 新产生的记录。否则本机缓存的旧条目会把别处刚删掉的记录又带回来。
        var remoteChanged = lastSeen > 0 && serverAt > lastSeen;
        var history = mergeBrowserEntries(
          remoteChanged ? entriesAfter(localHistory, serverAt) : localHistory,
          remoteHistory, true, MAX_HISTORY);
        var bookmarks = mergeBrowserEntries(
          remoteChanged ? entriesAfter(localBookmarks, serverAt) : localBookmarks,
          remoteBookmarks, false, MAX_BOOKMARKS);
        // 首页：服务端改过就以服务端为准（含被清空），否则本地有值时兜底
        var homepage = remoteChanged ? (data.homepage || '') : (data.homepage || localHomepage);
        self.history = history;
        self.bookmarks = bookmarks;
        self.homepage = homepage;
        saveToStorage(scopedKey('history'), history);
        saveToStorage(scopedKey('bookmarks'), bookmarks);
        if (homepage) localStorage.setItem(scopedKey('homepage'), homepage);
        else if (remoteChanged) localStorage.removeItem(scopedKey('homepage'));
        localStorage.setItem(scopedKey('serverAt'), String(serverAt));
        // 本机有、服务端还没有的记录（首次接管 / 断网期间的浏览）补传上去，
        // 否则这些数据永远只留在本机，换设备看不到。
        var seed = {};
        if (history.length > remoteHistory.length) seed.history = history;
        if (bookmarks.length > remoteBookmarks.length) seed.bookmarks = bookmarks;
        if (homepage && homepage !== data.homepage) seed.homepage = homepage;
        if (seed.history || seed.bookmarks || seed.homepage) self.pushBrowserData(seed);
      }).catch(function() {
        // 插件未安装 / 未登录 / 断网：保持本地数据，不影响正常浏览
      });
    },
    // 本地变更后上传（防抖合并）：只提交本次变动的字段，服务端按 url 合并而不是整包覆盖
    pushBrowserData: function(patch) {
      var self = this;
      if (!currentAccountId() || !patch) return;
      var merged = {};
      for (var k in patch) {
        if (Object.prototype.hasOwnProperty.call(patch, k)) merged[k] = patch[k];
      }
      var prev = self._browserDataPatch || {};
      for (var p in prev) {
        if (Object.prototype.hasOwnProperty.call(prev, p) && !Object.prototype.hasOwnProperty.call(merged, p)) {
          merged[p] = prev[p];
        }
      }
      self._browserDataPatch = merged;
      self._browserDataPending = true;
      clearTimeout(self._browserDataTimer);
      self._browserDataTimer = setTimeout(function() {
        self._browserDataTimer = null;
        var body = self._browserDataPatch || {};
        self._browserDataPatch = null;
        api.post('/web-proxy/browser-data', body).then(function(response) {
          // 记下服务端本次的时间戳：下次拉取时用它判断「别处是否改过」，
          // 避免本机旧缓存把别处已删除的记录合并回来。
          var saved = response && response.data && response.data.data;
          if (saved && saved.updatedAt) {
            localStorage.setItem(scopedKey('serverAt'), String(saved.updatedAt));
          }
          self._browserDataPending = false;
        }).catch(function() {
          // 失败不重试轰炸：等下一次变更 / 回到前台再补传
          self._browserDataPending = false;
        });
      }, SYNC_DEBOUNCE_MS);
    },
    addHistory: function(url) {
      var self = this;
      // 去重：移除已存在的相同 URL
      self.history = self.history.filter(function(h) { return h.url !== url; });
      self.history.unshift({ url: url, title: '', time: Date.now() });
      if (self.history.length > MAX_HISTORY) self.history = self.history.slice(0, MAX_HISTORY);
      saveToStorage(scopedKey('history'), self.history);
      self.pushBrowserData({ history: self.history });
    },
    // 按当前账号重新载入历史 / 收藏 / 主页（账号切换时调用）
    reloadBrowserData: function() {
      migrateLegacyData();
      this.history = loadFromStorage(scopedKey('history'));
      this.bookmarks = loadFromStorage(scopedKey('bookmarks'));
      this.homepage = localStorage.getItem(scopedKey('homepage')) || '';
      // 代理偏好也按账号读取，避免切换账号后沿用上一个账号的代理开关
      try { this.proxyEnabled = localStorage.getItem(scopedKey('proxy-enabled')) === '1'; } catch (e) {}
    },
    removeHistory: function(idx) {
      this.history.splice(idx, 1);
      saveToStorage(scopedKey('history'), this.history);
      // replaceHistory：删除提交的是「删后的完整列表」，语义是以这份为准，
      // 否则服务端并集合并会把刚删掉的记录又合回来。
      this.pushBrowserData({ history: this.history, replaceHistory: true });
    },
    clearHistory: function() {
      this.history = [];
      saveToStorage(scopedKey('history'), []);
      this.pushBrowserData({ history: [], replaceHistory: true });
    },
    toggleBookmark: function() {
      var self = this;
      if (!self.currentUrl) return;
      var idx = -1;
      for (var i = 0; i < self.bookmarks.length; i++) {
        if (self.bookmarks[i].url === self.currentUrl) { idx = i; break; }
      }
      if (idx > -1) {
        self.bookmarks.splice(idx, 1);
        saveToStorage(scopedKey('bookmarks'), self.bookmarks);
        // 取消收藏同删除：以「删后的完整列表」为准，避免被并集合并复活
        self.pushBrowserData({ bookmarks: self.bookmarks, replaceBookmarks: true });
        return;
      }
      self.bookmarks.unshift({ url: self.currentUrl, title: '', time: Date.now() });
      saveToStorage(scopedKey('bookmarks'), self.bookmarks);
      // 新增收藏走并集：本机还没同步到的其他设备收藏不会被覆盖
      self.pushBrowserData({ bookmarks: self.bookmarks });
    },
    removeBookmark: function(idx) {
      this.bookmarks.splice(idx, 1);
      saveToStorage(scopedKey('bookmarks'), this.bookmarks);
      this.pushBrowserData({ bookmarks: this.bookmarks, replaceBookmarks: true });
    },
    stopBrowsing: function() {
      this.stopLoading();
      // 退出兼容模式：关闭渲染会话，释放服务端浏览器
      this.compatMode = false;
      this.disconnectCompat();
      this.currentUrl = '';
      this.frameSrc = '';
      this.activeTab = 'history';
    },
    goBack: function() {
      if (!this.currentUrl) {
        this.$router.push({ name: 'Desktop' }).catch(function() {});
        return;
      }
      // 兼容模式：页面自身还有历史时先页内后退，退到首站才退出浏览
      if (this.compatMode && this.compatCanBack) {
        this._compatFrameShown = false;
        this.startLoading();
        this.sendCompatInput({ type: 'back' });
        return;
      }
      this.stopBrowsing();
    },
    saveHomepage: function() {
      var self = this;
      var url = (self.homepageDraft || '').trim();
      if (!url) return;
      if (!/^https?:\/\//i.test(url)) {
        url = 'https://' + url;
      }
      self.homepage = url;
      localStorage.setItem(scopedKey('homepage'), url);
      self.pushBrowserData({ homepage: url });
      self.showHomepageInput = false;
    },
    clearHomepage: function() {
      this.homepage = '';
      this.homepageDraft = '';
      localStorage.removeItem(scopedKey('homepage'));
      this.pushBrowserData({ homepage: '' });
      this.showHomepageInput = false;
    },
    toggleFullscreen: function() {
      this.isFullscreen = !this.isFullscreen;
      // 全屏时顶栏隐藏，分享面板随顶栏一起收起，避免退出全屏后又突然展开
      if (this.isFullscreen) this.showShareCapsule = false;
    },
    // ===== 分享胶囊（需求9）：快捷分享当前链接到聊天/社区 =====
    toggleShareCapsule: function() {
      this.showShareCapsule = !this.showShareCapsule;
    },
    // 分享当前链接到聊天：跳转 Chat 页面并预填输入框（用户选择会话后直接发送）
    // 有 pageTitle 时传递 title query，Chat.vue 生成 markdown 链接格式
    shareToChat: function() {
      var url = this.currentUrl;
      var query = { prefill: encodeURIComponent(url) };
      if (this.pageTitle) query.title = encodeURIComponent(this.pageTitle);
      this.showShareCapsule = false;
      this.$router.push({ name: 'Chat', query: query }).catch(function() {});
    },
    // 分享当前链接到社区：跳转 Community 页面并预填帖子内容
    // 有 pageTitle 时传递 title query，Community.vue 生成带标题的富文本帖子
    shareToCommunity: function() {
      var url = this.currentUrl;
      var query = { shareLink: encodeURIComponent(url) };
      if (this.pageTitle) query.title = encodeURIComponent(this.pageTitle);
      this.showShareCapsule = false;
      this.$router.push({ name: 'Community', query: query }).catch(function() {});
    },
    // ===== 移动端边缘滑动手势（需求8）=====
    // 左边缘右滑触发返回；全屏时顶部下滑退出全屏
    // 仅在边缘 24px 内起始才捕获，避免干扰 iframe 内部正常滚动
    onSwipeStart: function(e) {
      if (!e.touches || !e.touches.length) return;
      // 兼容模式画布内的滑动属于网页自身滚动，不参与「边缘右滑返回」
      // （iframe 会拦下触摸事件，canvas 不会冒泡到这里，必须显式过滤）
      var target = e.target;
      if (target && target.classList && target.classList.contains('browser-compat-canvas')) return;
      var t = e.touches[0];
      var startX = t.clientX;
      var startY = t.clientY;
      var fromLeftEdge = startX <= 24;
      var fromTopEdge = this.isFullscreen && startY <= 24;
      if (!fromLeftEdge && !fromTopEdge) return;
      this.swipeState = {
        startX: startX,
        startY: startY,
        fromLeftEdge: fromLeftEdge,
        fromTopEdge: fromTopEdge,
        triggered: false
      };
    },
    onSwipeMove: function(e) {
      if (!this.swipeState || this.swipeState.triggered) return;
      if (!e.touches || !e.touches.length) return;
      var t = e.touches[0];
      var dx = t.clientX - this.swipeState.startX;
      var dy = t.clientY - this.swipeState.startY;
      // 左边缘右滑 > 60px 且横向位移为主 → 返回
      if (this.swipeState.fromLeftEdge && dx > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        this.swipeState.triggered = true;
        this.goBack();
      }
      // 全屏时顶部下滑 > 60px 且纵向为主 → 退出全屏
      if (this.swipeState.fromTopEdge && dy > 60 && Math.abs(dy) > Math.abs(dx) * 1.5) {
        this.swipeState.triggered = true;
        this.isFullscreen = false;
      }
    },
    onSwipeEnd: function() {
      this.swipeState = null;
    }
  }
};
</script>

<style scoped>
/* ========== 页面容器 ========== */
.browser-page {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-color);
  z-index: 9999;
  font-size: 16px;
  line-height: 24px;
  color: var(--text-primary);
}

/* 顶栏是流内元素：它占用自己的高度，网页内容从它下方开始，
   任何按钮都不会再压在网页上（对齐 Safari 的面板式布局）。 */
.browser-toolbar {
  position: relative;
  z-index: 10;
  pointer-events: none;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 10px;
  padding: 6px 12px;
  background: transparent;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  border-bottom: 0.5px solid var(--ci-divider);
  min-height: 60px;
}
.browser-navigation { pointer-events: none; }
.browser-address { pointer-events: auto; }
.browser-tools { pointer-events: none; }

/* 浏览器内 .browser-btn 复用全局 .icon-btn：仅在此处覆盖浏览器特定样式 */
.browser-btn {
  /* toolbar 内按钮密度更紧（toolbar 高度有限），用 --sm 尺寸 */
  width: 44px;
  height: 44px;
  font-size: 15px;
  min-width: 44px;
  min-height: 44px;
  flex-shrink: 0;
  border-radius: var(--ci-radius-control);
}
.browser-btn:active {
  transform: scale(0.94);  /* emil-design：图标按钮按压至 0.94-0.95 */
}

/* 代理状态提示：小胶囊，仅用主色文字 + 描边，随主题自动适配 */
.browser-proxy-chip {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  height: 44px;
  padding: 0 9px;
  border-radius: var(--ci-radius-control);
  border: 1px solid var(--border-color);
  font-size: 13px;
  line-height: 1;
  color: var(--primary-color);
  white-space: nowrap;
}
.browser-proxy-chip > * + * {
  margin-left: 4px;
}
.browser-proxy-chip i {
  font-size: 11px;
}
/* 兼容模式标识：用警示色区分「已切到服务端渲染」 */
.browser-compat-chip {
  color: var(--ci-warning-text);
  border-color: var(--ci-divider);
}
/* 兼容模式开关按钮 */
.browser-compat-btn.active {
  color: var(--warning-color);
}
/* 网页代理开关按钮：未开启用次级色，开启用主色（一眼看出是否正在走代理） */
.browser-proxy-btn {
  color: var(--text-tertiary);
}
.browser-proxy-btn.active {
  color: var(--primary-color);
}
/* 兼容模式声音按钮：开启为主色；有声音在播时轻微脉动，给「确实出声」的可见反馈 */
.browser-audio-btn {
  color: var(--text-tertiary);
}
.browser-audio-btn.active {
  color: var(--primary-color);
}
.browser-audio-btn.pulsing {
  animation: browser-audio-pulse 0.6s ease-out;
}
.browser-audio-btn:disabled {
  opacity: 0.4;
}
@keyframes browser-audio-pulse {
  0% { box-shadow: 0 0 0 0 rgba(var(--primary-rgb, 0, 122, 255), 0.32); }
  100% { box-shadow: 0 0 0 9px rgba(var(--primary-rgb, 0, 122, 255), 0); }
}
/* 窄屏下只保留闪电图标并压缩按钮密度：兼容模式会多出声音按钮，
   手机上地址栏可用宽度有限，不收紧间距会挤出可视区 */
@media (max-width: 560px) {
  .browser-toolbar { padding-left: 12px; padding-right: 12px; }
  .browser-btn { width: 44px; height: 44px; font-size: 14px; min-width: 44px; min-height: 44px; flex-shrink: 0; border-radius: var(--ci-radius-control); }
  .browser-proxy-chip { padding: 0 8px; }
  .browser-proxy-chip span { display: none; }
}

/* 转到按钮：胶囊形主色按钮（capsule-btn 已处理大部分样式，仅覆盖尺寸） */
.browser-go-btn {
  width: 44px;
  height: 44px;
  padding: 0;
  font-size: 13px;
  min-height: 44px;
  flex-shrink: 0;
  border-radius: var(--ci-radius-control);
  flex: 0 0 44px;
}

/* 收藏按钮 */
.browser-bookmark-btn {  /* 推到右侧 */
  color: var(--ci-secondary-text);
}
.browser-bookmark-btn.bookmarked {
  color: var(--warning-color);
}

/* 分享按钮 */
.browser-share-btn {
  color: var(--text-tertiary);
}
.browser-share-btn.active {
  color: var(--primary-color);
  background: var(--primary-light);
}

/* ========== 地址栏（capsule + focus 光晕） ========== */
.browser-url-wrap {
  flex: 1;
  display: flex;
  align-items: center;
  background: var(--card-bg);
  padding: 0 4px 0 14px;
  border-radius: var(--radius-pill);
  height: 46px;
  min-width: 0;
  border: 1px solid transparent;
  transition: border-color var(--duration-fast) var(--ease-standard),
              box-shadow var(--duration-fast) var(--ease-standard),
              background-color var(--duration-fast) var(--ease-standard);
  border-color: var(--ci-divider);
}
.browser-url-wrap > * + * {
  margin-left: 8px;
}


.browser-url-icon {
  color: var(--text-tertiary);
  font-size: 13px;
  flex-shrink: 0;
}
.browser-url-input {
  flex: 1;
  border: none;
  background: transparent;
  font-size: 16px;
  color: var(--text-primary);
  outline: none;
  min-width: 0;
  font-feature-settings: 'tnum';  /* URL 等宽数字观感 */
  height: 44px;
}
.browser-url-input::placeholder {
  color: var(--ci-secondary-text);
  font-size: 15px;
}
.browser-url-clear {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: transparent;
  color: var(--ci-secondary-text);
  font-size: 13px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  cursor: pointer;
  flex-shrink: 0;
  opacity: 1;
  transition: opacity var(--duration-fast) var(--ease-standard),
              transform var(--duration-fast) var(--ease-emphasized);
}
.browser-url-clear:hover {
  opacity: 0.8;
  transform: scale(1.05);
}
.browser-url-clear:active {
  transform: scale(0.9);
  transition-duration: 0.08s;
}

/* ========== 浏览区 (iframe) ========== */
.browser-content {
  position: relative;
  flex: 1;
  display: flex;
  overflow: hidden;
  min-height: 0;
}
/* 活动页统一返回入口：纯箭头小圆钮，贴在安全区左上角，不抢页面内容。
   尺寸按 44pt 触控最小面放宽到 40px，快页自身负责在左上角留出同等安全区。 */
.quickpage-back {
  position: absolute;
  z-index: 6;
  top: calc(12px + env(safe-area-inset-top, 0px));
  left: calc(12px + env(safe-area-inset-left, 0px));
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 50%;
  background: rgba(28, 28, 30, 0.62);
  color: #fff;
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  -webkit-backdrop-filter: blur(12px) saturate(160%);
  backdrop-filter: blur(12px) saturate(160%);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.22);
}
.quickpage-back i { font-size: 14px; }
.quickpage-back:active { transform: scale(0.96); background: rgba(28, 28, 30, 0.78); }
.quickpage-back:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
[data-no-motion="true"] .quickpage-back { transition: none; }
.browser-iframe {
  flex: 1;
  width: 100%;
  border: none;
  background: var(--card-bg);
  /* 性能优化：隔离 iframe 渲染层，减少外部重排对视频播放的影响（50 并发场景） */
  contain: strict;
  -webkit-transform: translateZ(0);
  transform: translateZ(0);
  will-change: transform;
}

/* 兼容模式画布：等比缩放显示服务端渲染画面（留白居中，不拉伸变形） */
.browser-compat-canvas {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  object-fit: contain;
  object-position: center center;
  background: #fff;
  outline: none;
  cursor: default;
  /* 触摸事件全部由 JS 转发给服务端（含滚动），禁用浏览器默认手势避免双重滚动/缩放 */
  touch-action: none;
  /* 避免手机下拉刷新 / 长按弹出系统菜单抢占手势 */
  overscroll-behavior: contain;
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
}
/* 全屏兼容模式的退出按钮：半透明小圆角钮，浮在右上角，不拦截画布输入 */
.browser-compat-fullscreen-exit {
  position: absolute;
  top: calc(8px + env(safe-area-inset-top, 0px));
  right: calc(8px + env(safe-area-inset-right, 0px));
  z-index: 5;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: calc(var(--radius-md) - 2px);
  background: rgba(15, 17, 21, 0.42);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  color: rgba(255, 255, 255, 0.78);
  font-size: 13px;
  opacity: 0.72;
  transition: opacity 0.2s ease;
}
.browser-compat-fullscreen-exit:active {
  opacity: 1;
  transform: scale(0.94);
}
/* 性能面板：左上角极简玻璃片，等宽数字，颜色只表达「延迟等级」 */
.browser-compat-stats {
  position: absolute;
  top: calc(8px + env(safe-area-inset-top, 0px));
  left: calc(8px + env(safe-area-inset-left, 0px));
  z-index: 5;
  pointer-events: none;
  padding: 7px 10px;
  border-radius: calc(var(--radius-md) - 2px);
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(15, 17, 21, 0.52);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  color: rgba(255, 255, 255, 0.86);
  font: 11px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
  font-feature-settings: 'tnum';
  white-space: nowrap;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22);
}
.browser-compat-stats .stats-row + .stats-row {
  margin-top: 1px;
}
.browser-compat-stats .stats-main {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.browser-compat-stats .stats-fps {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.2px;
}
.browser-compat-stats .stats-dim,
.browser-compat-stats .stats-detail {
  color: rgba(255, 255, 255, 0.62);
}
.browser-compat-stats .stats-latency {
  font-weight: 600;
}
.browser-compat-stats.tone-good .stats-latency { color: #4ade80; }
.browser-compat-stats.tone-fair .stats-latency { color: #fbbf24; }
.browser-compat-stats.tone-poor .stats-latency { color: #f87171; }
/* 性能面板开关：关闭态用次级色，打开用主色 */
.browser-stats-btn {
  color: var(--text-tertiary);
}
.browser-stats-btn.active {
  color: var(--primary-color);
}
/* 兼容模式异常提示：底部悬浮条，避免整页被错误态占满 */
.browser-compat-error {
  position: absolute;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  max-width: calc(100% - 32px);
  padding: 10px 14px;
  border-radius: var(--ci-radius-group);
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);
  font-size: 13px;
  color: var(--text-secondary);
  z-index: 3;
}
.browser-compat-error > * + * {
  margin-left: 10px;
}
.browser-compat-error i {
  color: var(--warning-color);
}
/* 云游戏画质回执：非错误提示，用主色；不拦截触摸，避免挡住画面操作 */
.browser-game-tip {
  pointer-events: none;
  z-index: 4;
}
.browser-game-tip i {
  color: var(--primary-color);
}
.browser-compat-exit {
  flex-shrink: 0;
}
/* 移动端键盘按钮：画面流无法唤起系统键盘，点此展开中转输入条 */
.browser-compat-kbd-btn {
  position: absolute;
  right: 14px;
  bottom: calc(14px + env(safe-area-inset-bottom, 0px));
  z-index: 3;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--border-color);
  border-radius: 50%;
  background: var(--card-bg);
  color: var(--text-secondary);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.16);
  font-size: 16px;
}
.browser-compat-kbd-btn:active {
  transform: scale(0.94);
}
/* 移动端输入条：输入内容通过 CDP 插入页面焦点元素 */
.browser-compat-inputbar {
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: calc(10px + env(safe-area-inset-bottom, 0px));
  z-index: 4;
  display: flex;
  align-items: center;
  padding: 6px 6px 6px 12px;
  border: 1px solid var(--border-color);
  border-radius: calc(var(--radius-2xl) - 2px);
  background: var(--card-bg);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
}
.browser-compat-inputbar > * + * {
  margin-left: 8px;
}
.browser-compat-text {
  flex: 1;
  min-width: 0;
  height: 44px;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 16px;
}
.browser-compat-kbd-send,
.browser-compat-kbd-close {
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 50%;
  background: var(--primary-light);
  color: var(--primary-color);
  font-size: 13px;
}
.browser-compat-kbd-close {
  background: var(--bg-color);
  color: var(--text-tertiary);
}

/* ========== 加载指示器（覆盖在 iframe 之上，避免加载期白屏无反馈） ========== */
.browser-loading {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--card-bg);
  z-index: 3;
}
.browser-loading > * + * {
  margin-top: 14px;
}
.browser-loading-spinner {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 3px solid var(--border-color);
  border-top-color: var(--primary-color);
  animation: browser-loading-spin 0.8s linear infinite;
}
.browser-loading-text {
  max-width: 320px;
  font-size: 13px;
  line-height: 1.6;
  text-align: center;
  color: var(--text-secondary);
}
/* 目标站点 + 已等待秒数：弱化显示，提供「仍在进行」的确定性反馈 */
.browser-loading-host {
  max-width: 320px;
  font-size: 12px;
  line-height: 1.5;
  text-align: center;
  color: var(--text-tertiary);
  word-break: break-all;
}
@keyframes browser-loading-spin {
  to { transform: rotate(360deg); }
}
/* 减弱动效偏好下放慢旋转，避免眩晕 */
@media (prefers-reduced-motion: reduce) {
  .browser-loading-spinner { animation-duration: 2.4s; }
  .browser-audio-btn.pulsing { animation: none; }
}

/* ========== 首页 ========== */
.browser-home {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-height: 0;
}

/* Segmented Control 容器 */
.browser-tabs {
  display: flex;
  padding: 8px 20px;
  flex-shrink: 0;
}
.browser-segmented {
  width: 100%;
  justify-content: stretch;
  max-width: 720px;
  margin: 0 auto;
  background: var(--ci-sidebar-bg);
  border-radius: var(--ci-radius-row);
  padding: 3px;
}
.browser-segmented .segmented-control-item {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  border-radius: calc(var(--radius-md) - 2px);
  font-size: 15px;
}
.browser-segmented .segmented-control-item > * + * {
  margin-left: 6px;
}
.browser-segmented .segmented-control-item i {
  font-size: 13px;
}

/* ========== 列表区 ========== */
.browser-list {
  flex: 1;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  padding: 8px 20px 20px;
  min-height: 0;
}
.browser-list-content {
  padding: 4px 0;
  max-width: 720px;
  margin: 0 auto;
}

.browser-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 56px 24px;
  color: var(--ci-secondary-text);
  font-size: 15px;
  text-align: center;
}

.browser-empty > * + * {
  margin-top: 12px;
}
.browser-empty i {
  font-size: 40px;
  opacity: 0.35;
}

/* 列表项：iPadOS list 风格（毛玻璃卡片分组 + 0.5px 内分隔 + 圆角） */
.browser-list-item {
  display: flex;
  align-items: center;
  padding: 12px 16px;
  cursor: pointer;
  background: var(--card-bg);
  border-bottom: 0.5px solid var(--separator-color);
  border-color: var(--ci-divider);
  min-height: 68px;
}
.browser-list-item > * + * {
  margin-left: 12px;
}
.browser-list-item:first-child {
  border-radius: var(--ci-radius-group) var(--ci-radius-group) 0 0;
}
.browser-list-item:last-child {
  border-bottom: none;
  border-radius: 0 0 var(--ci-radius-group) var(--ci-radius-group);
}
.browser-list-item:only-child {
  border-radius: var(--ci-radius-group);
}
.browser-list-item:hover {
  background: var(--bg-color);
}
.browser-list-item:active {
  /* .pressable 已处理 scale(0.97)，此处仅强调背景 */
  background: var(--primary-lighter);
}

.browser-item-icon {
  width: 36px;
  height: 36px;
  border-radius: var(--ci-radius-row);
  background: var(--bg-color);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  color: var(--text-tertiary);
  flex-shrink: 0;
}
.browser-item-icon--star {
  background: rgba(255, 149, 0, 0.12);
  color: var(--warning-color);
}

.browser-item-info {
  flex: 1;
  min-width: 0;
}
.browser-item-title {
  font-size: 16px;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: var(--font-weight-medium, 500);
  line-height: 24px;
}
.browser-item-url {
  font-size: 13px;
  color: var(--ci-secondary-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 2px;
  font-feature-settings: 'tnum';
  line-height: 20px;
}
.browser-item-del {
  /* 复用全局 .icon-btn.icon-btn--sm，此处仅覆盖大小 */
  width: 44px;
  height: 44px;
  font-size: 13px;
  margin-right: -4px;  /* 视觉对齐右侧 */
  min-width: 44px;
  flex-shrink: 0;
}

.browser-clear-btn {
  display: block;
  width: calc(100% - 24px);
  margin: 16px auto 8px;
  padding: 0 14px;
  height: 44px;
  background: transparent;
  color: var(--danger-color);
  border: 1px solid var(--border-color);
  font-size: 15px;
  font-weight: var(--font-weight-medium, 500);
  border-radius: var(--ci-radius-control);
}
.browser-clear-btn:hover {
  background: rgba(255, 59, 48, 0.06);
  border-color: var(--danger-color);
}

/* ========== 首页设置栏 ========== */
.browser-homepage-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--spacing-sm) var(--spacing-md);
  background: var(--bg-color);
  border-bottom: 0.5px solid var(--separator-color);
  flex-shrink: 0;
}
.homepage-left {
  display: flex;
  align-items: center;
  min-width: 0;
  flex: 1;
}
.homepage-left > * + * {
  margin-left: 8px;
}
.homepage-left i {
  color: var(--primary-color);
  font-size: 14px;
  flex-shrink: 0;
}
.homepage-url {
  font-size: 13px;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-feature-settings: 'tnum';
}
.homepage-hint {
  font-size: 13px;
  color: var(--text-tertiary);
}
.homepage-actions {
  display: flex;
  flex-shrink: 0;
  margin-left: 8px;
}
.homepage-actions > * + * {
  margin-left: 2px;
}
.homepage-btn {
  width: 44px;
  height: 44px;
  font-size: 12px;
  min-width: 44px;
}

.homepage-input-row {
  display: flex;
  padding: 8px 16px;
  background: var(--bg-color);
  border-bottom: 0.5px solid var(--separator-color);
  flex-shrink: 0;
}

.homepage-input-row > * + * {
  margin-left: 8px;
}
.homepage-input {
  flex: 1;
  border-radius: var(--ci-radius-row);
  font-size: 16px;
  min-width: 0;
  min-height: 44px;
}
.homepage-save-btn {
  white-space: nowrap;
  height: 44px;
  padding: 0 16px;
  border-radius: var(--ci-radius-control);
}

/* ========== CSS 全屏模式 ========== */
.browser-fullscreen .browser-content {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 10000;
  background: #000;
}
.browser-fullscreen .browser-iframe {
  width: 100%;
  height: 100%;
}

/* ========== 分享面板（iPadOS Sheet 风格，锚定在顶栏下方） ========== */
.share-capsule {
  position: absolute;
  top: calc(100% + 6px);
  right: 8px;
  bottom: auto;
  width: 340px;
  max-width: calc(100vw - 24px);
  background: transparent;
  z-index: 30;
  max-height: calc(100vh - 140px);
  overflow-y: auto;
  /* 顶栏容器本身不接收指针，分享面板需要单独恢复 */
  pointer-events: auto;
}

.capsule-inner {
  margin: 12px;
  padding: 16px;
  background: var(--card-bg);
  border-radius: var(--ci-radius-panel);
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.28), 0 4px 12px rgba(0, 0, 0, 0.12);
  animation: capsule-pop 0.32s var(--ease-spring);
  transform-origin: top right;
  border: 1px solid var(--ci-divider);
}

@keyframes capsule-pop {
  from {
    transform: translateY(-8px) scale(0.95);  /* emil-design: never from scale(0)，从 0.95 起步 */
  }
  to {
    transform: translateY(0) scale(1);
  }
}

.capsule-url {
  font-size: 13px;
  color: var(--ci-secondary-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 8px 12px;
  background: var(--bg-color);
  border-radius: var(--ci-radius-row);
  margin-bottom: 12px;
  font-family: -apple-system, BlinkMacSystemFont, sans-serif;
  font-feature-settings: 'tnum';
}

.capsule-actions {
  display: flex;
  flex-direction: column;
}

.capsule-actions > * + * {
  margin-top: 8px;
}

/* 分享胶囊内的动作按钮（覆盖全局 .capsule-btn 的主色，使用各自语义色） */
.capsule-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 10px 12px;
  height: auto;
  border-radius: var(--ci-radius-control);
  font-size: 15px;
  font-weight: var(--font-weight-medium, 500);
  color: #fff;
  box-shadow: none;
  min-height: 44px;
}
.capsule-btn > * + * {
  margin-left: 8px;
}
.capsule-btn:hover {
  transform: none;  /* 分享按钮是动作按钮，不需要 lift 效果 */
  box-shadow: none;
}
.capsule-btn:active {
  transform: scale(0.97);
  opacity: 0.85;
  transition-duration: 0.08s;
}
.capsule-btn i {
  font-size: 15px;
}

.capsule-to-chat {
  background: transparent;
  color: var(--text-primary);
}
.capsule-to-chat:hover {
  background: var(--primary-hover);
}
.capsule-to-community {
  background: transparent;
  color: var(--text-primary);
}
.capsule-to-community:hover {
  background: var(--success-color);
  opacity: 1;
}

/* 胶囊入场过渡（v-if 切换） */
.capsule-slide-enter-active,
.capsule-slide-leave-active {
  transition: opacity var(--duration-fast) var(--ease-decelerate);
}
.capsule-slide-enter,
.capsule-slide-leave-to {
  opacity: 0;
}

/* ========== Reduced motion 降级 ========== */
@media (prefers-reduced-motion: reduce) {
  .capsule-inner {
    animation-duration: 0.01ms !important;
  }
  .capsule-slide-enter-active,
  .capsule-slide-leave-active {
    transition-duration: 0.01ms !important;
  }
  .browser-url-clear:hover,
  .browser-url-clear:active,
  .browser-btn:active,
  .browser-list-item:active,
  .capsule-btn:active {
    transform: none !important;
  }
}

/* ========== 触摸设备 hover 降级（避免悬停残留） ========== */
@media (hover: none) {
  .browser-list-item:hover {
    background: var(--card-bg);
  }
  .browser-url-clear:hover {
    transform: none;
    opacity: 0.5;
  }
  .browser-clear-btn:hover {
    background: transparent;
    border-color: var(--border-color);
  }
  .capsule-to-chat:hover,
  .capsule-to-community:hover {
    transform: none;
  }
}
.browser-navigation, .browser-address, .browser-tools { position: relative; display: flex; align-items: center; min-width: 0; }
.browser-navigation { flex: 0 0 auto; padding: 2px; border-radius: var(--ci-radius-control); border: .5px solid var(--ci-glass-border); }
.browser-address { flex: 1 1 auto; max-width: none; margin-left: 12px; margin-right: 12px; padding: 2px 4px 2px 12px; border-radius: var(--ci-radius-control); border: .5px solid var(--ci-glass-border); }
.browser-tools { flex: 0 1 auto; padding: 2px; border-radius: var(--ci-radius-control); border: .5px solid var(--ci-glass-border); overflow-x: visible; }
.browser-tools-scroll { display: flex; align-items: center; min-width: 0; max-width: calc(100% + 32px); padding: 16px; margin: -16px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.browser-tools-scroll::-webkit-scrollbar { display: none; }
.browser-tools-scroll .browser-btn + .browser-btn { margin-left: 8px; }
.browser-navigation .browser-btn, .browser-tools .browser-btn { background: transparent; color: var(--text-primary); box-shadow: none; border: 0; }
/* 隐藏地址栏时（社区内嵌浏览）把工具组推到右侧，保持「返回在左、工具在右」。 */
.browser-toolbar--no-address .browser-tools { margin-left: auto; }
.browser-address .browser-url-wrap { min-width: 0; border: 0; background: transparent; box-shadow: none; }
.browser-address .browser-url-wrap:focus-within { border: 0; }
.browser-navigation > * + *, .browser-tools > * + * { margin-left: 8px; }
.browser-address > * + * { margin-left: 4px; }
@media (max-width: 700px) { .browser-toolbar { flex-wrap: wrap; row-gap: 8px; } .browser-address { order: -1; flex: 1 0 100%; margin-bottom: 0; } .browser-tools { flex: 0 1 auto; margin-left: auto; } .browser-list, .browser-tabs { padding-left: 12px; padding-right: 12px; } .browser-compat-error { flex-wrap: wrap; width: calc(100% - 24px); } }
.browser-page button:focus, .browser-page [role="button"]:focus, .browser-page input:focus, .browser-page textarea:focus, .browser-page a:focus { outline: 2px solid var(--ci-link-text, #0057b8); outline-offset: 2px; }
[data-perf="low"] .browser-page, [data-no-motion="true"] .browser-page { --duration-fast: 0s; --duration-normal: 0s; }
@media (prefers-reduced-motion: reduce) { .browser-page { --duration-fast: 0s; --duration-normal: 0s; } .browser-loading-spinner { animation: none; } .capsule-inner { animation: none; } }
.browser-toolbar .browser-go-btn { width: 44px; height: 44px; min-height: 44px; padding: 0; border-radius: var(--ci-radius-control); }
@media (min-width: 701px) { .browser-address { min-width: 240px; } .browser-tools { flex-shrink: 1; } }

/* 地址输入是功能性输入框；返回和网页操作各自悬浮，绝不串成长条。 */
.browser-navigation, .browser-tools { padding: 0; border: 0; border-radius: 0; background: transparent; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
.browser-tools .browser-btn, .browser-navigation .browser-btn { position: relative; }
/* 首页内容从顶栏下方开始，不再需要为悬浮顶栏预留内边距。 */
.browser-homepage-bar { margin: 0 12px; min-height: 44px; background: transparent; }
</style>
