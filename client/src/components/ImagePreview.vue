<template>
  <transition name="media-preview">
    <div v-if="visible" ref="previewDialog" class="image-preview-overlay" role="dialog" aria-modal="true" :aria-label="currentName" tabindex="-1" :class="{ 'preview-dragging': swiping || isDragging || isPinching }" @click="onOverlayClick" @contextmenu.prevent>
      <!-- 顶栏只留操作按钮：文件名/「图片预览」等字样与「第几个」计数已删。
           图片：点本体切换整组 chrome（顶栏＋底部工具组＋翻页键）。
           视频：首帧停住等用户点播放；触摸单击唤出大播放键、双击左右 seek，
           播放中控件自动淡出时顶栏一起让位。 -->
      <header class="preview-toolbar" :class="{ 'chrome-hidden': chromeHidden }" @click.stop>
        <div v-optical-glass="{ variant: 'clear' }" class="preview-tools" role="group" aria-label="预览操作">
          <button v-if="showSave" type="button" class="preview-control" title="转存到云盘" aria-label="转存到云盘" @click="saveToCloud"><i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i></button>
          <button v-if="showDownload" type="button" class="preview-control" title="下载" aria-label="下载" @click="downloadMedia"><i class="fa-solid fa-download" aria-hidden="true"></i></button>
          <button type="button" class="preview-control" title="关闭" aria-label="关闭预览" @click="$emit('close')"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </div>
      </header>

      <div v-if="currentType === 'image'" class="image-preview-content" @click.stop="toggleChrome">
        <div ref="imageStage" class="preview-image-wrap" :style="swipeStyle" @touchstart="onTouchStart" @touchmove="onTouchMove" @touchend="onTouchEnd" @touchcancel="onTouchEnd" @wheel="onWheel" @dblclick="toggleZoom()">
          <img :key="currentUrl + '_' + imageRetryKey" ref="imageEl" :src="resolvedImageUrl" class="preview-image" :alt="currentName" :class="{ 'is-loading': imageLoading || imageFailed, 'is-quarter-turned': rotation % 180 !== 0 }" :style="{ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ') rotate(' + rotation + 'deg)', transition: (isPinching || isDragging) ? 'none' : 'transform var(--duration-normal) var(--ease-decelerate)' }" @load="onImageLoad" @error="onImageError" draggable="false" />
          <div v-if="imageLoading && !imageFailed" class="preview-loading" role="status"><div class="preview-spinner"></div><span>图片加载中…</span></div>
          <div v-if="imageFailed" class="preview-image-failed" role="alert"><i class="fa-regular fa-image" aria-hidden="true"></i><span>图片加载失败</span><button type="button" aria-label="重试图片" @click.stop="retryImage">重试</button></div>
        </div>
      </div>

      <!-- 视频交给 video.js（与资源仓库同一套皮肤）：控制条、点击暂停、进度拖拽
           都由播放器自己管。旧实现盖了一层 .preview-video-catcher 来切顶栏，
           结果把播放器的点击全吞掉 —— 平板上点视频既暂停不了也唤不出控制条。 -->
      <div v-else-if="currentType === 'video'" class="media-preview-content video-preview-wrap" @click.stop>
        <div ref="videoContainer" class="preview-video-stage"></div>
        <div v-if="videoLoading && !videoFailed" class="preview-loading" role="status"><div class="preview-spinner"></div><span>视频加载中…</span></div>
        <div v-if="videoFailed" class="preview-image-failed" role="alert"><i class="fa-solid fa-film" aria-hidden="true"></i><span>视频加载失败</span><button type="button" aria-label="重试视频" @click.stop="retryVideo">重试</button></div>
      </div>

      <div v-else-if="currentType === 'audio'" class="media-preview-content audio-preview-wrap" @click.stop>
        <div class="audio-preview-card">
          <div class="audio-preview-icon"><i class="fa-solid fa-music" aria-hidden="true"></i></div>
          <p class="audio-preview-name">{{ currentName }}</p>
          <audio :key="currentUrl + '_' + audioRetryKey" ref="audioPlayer" class="preview-audio-player" controls autoplay preload="metadata" :src="authedUrl" @loadeddata="audioLoading = false" @canplay="audioLoading = false" @waiting="audioLoading = true" @playing="audioLoading = false" @error="onAudioError"></audio>
          <p v-if="audioLoading && !audioFailed" class="audio-status" role="status">音频加载中…</p>
          <div v-if="audioFailed" class="preview-image-failed audio-failed" role="alert"><span>音频加载失败</span><button type="button" aria-label="重试音频" @click.stop="retryAudio">重试</button></div>
        </div>
      </div>

      <!-- 左右切换与底部工具组一起进入沉浸态：点图片后顶栏、底栏、翻页键
           应当整组隐去，只留画面。 -->
      <template v-if="canSwitch">
        <button class="preview-nav preview-nav--prev" :class="{ 'chrome-hidden': chromeHidden }" type="button" aria-label="上一个" @click.stop="prev"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
        <button class="preview-nav preview-nav--next" :class="{ 'chrome-hidden': chromeHidden }" type="button" aria-label="下一个" @click.stop="next"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
      </template>
      <div v-if="currentType === 'image'" class="preview-image-toolbar" :class="{ 'chrome-hidden': chromeHidden }" @click.stop>
        <div v-optical-glass="{ variant: 'clear' }" class="preview-tools" role="group" aria-label="图片操作">
          <button type="button" class="preview-control" aria-label="缩小" title="缩小" :disabled="scale <= 1" @click="zoomOut"><i class="fa-solid fa-magnifying-glass-minus" aria-hidden="true"></i></button>
          <span class="preview-scale" aria-live="polite">{{ Math.round(scale * 100) }}%</span>
          <button type="button" class="preview-control" aria-label="放大" title="放大" :disabled="scale >= 8" @click="zoomIn"><i class="fa-solid fa-magnifying-glass-plus" aria-hidden="true"></i></button>
          <span class="preview-tool-divider" aria-hidden="true"></span>
          <button type="button" class="preview-control" aria-label="旋转" title="旋转" @click="rotateImage"><i class="fa-solid fa-rotate-right" aria-hidden="true"></i></button>
          <button type="button" class="preview-control" aria-label="复位" title="复位" @click="resetTransform"><i class="fa-solid fa-expand" aria-hidden="true"></i></button>
        </div>
      </div>
    </div>
  </transition>
</template>

<script>
import api from '@/utils/api';
import { bindControlledDialog, releaseControlledDialogs } from '@/utils/dialog-focus';
import { withToken } from '@/utils/media-auth';

var VIDEO_EXT_MAP = {
  '.mp4': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm',
  '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo', '.3gp': 'video/3gpp'
};
var AUDIO_EXT_MAP = {
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.opus': 'audio/opus'
};

function getMimeType(url, map) {
  var lower = (url || '').toLowerCase();
  for (var key in map) {
    if (lower.indexOf(key) > -1) return map[key];
  }
  return null;
}

// ---- video.js 懒加载 ----
// 预览层视频改用 video.js（与资源仓库同一套皮肤），但播放器本身近 1MB，
// 只在真的打开视频时才下载 —— 连翻一百张图也不该为播放器付这份带宽。
// CSS 一起动态引入，主包不为「可能播放视频」永久多背 40KB。
// mobile-ui 与资源仓库同源：移动端单击唤出大播放键、双击左右 seek 10s。
var _videojsLib = null;
var _videojsLoading = null;

function _loadVideoJs() {
  if (_videojsLib) return Promise.resolve(_videojsLib);
  if (_videojsLoading) return _videojsLoading;
  _videojsLoading = Promise.all([
    import('video.js'),
    import('videojs-mobile-ui'),
    import('video.js/dist/video-js.css'),
    import('videojs-mobile-ui/dist/videojs-mobile-ui.css')
  ]).then(function(mods) {
    var lib = (mods[0] && mods[0].default) || mods[0];
    // 拿不到构造函数宁可降级原生播放器，也不要留个空白舞台
    if (!lib || typeof lib !== 'function') throw new Error('video.js unavailable');
    _videojsLib = lib;
    return lib;
  }).catch(function(err) {
    _videojsLoading = null;   // 失败不缓存，下次重试还能再拉一次
    throw err;
  });
  return _videojsLoading;
}

export default {
  name: 'ImagePreview',
  props: {
    visible: { type: Boolean, default: false },
    imageUrl: { type: String, default: '' },
    mediaType: { type: String, default: 'image' },
    fileName: { type: String, default: '' },
    showDownload: { type: Boolean, default: true },
    showSave: { type: Boolean, default: true },
    // 同一次浏览里的全部媒体（聊天里连着发的图/视频）。
    // 不传就退化成单张，行为与旧版完全一致（社区页仍走单张）。
    mediaList: { type: Array, default: null }
  },
  data: function() {
    return {
      scale: 1, x: 0, y: 0, rotation: 0,
      isPinching: false, isDragging: false,
      pinchStartDist: 0, pinchStartScale: 1,
      dragStartX: 0, dragStartY: 0,
      lastTapTime: 0,
      imageFailed: false,
      imageRetryKey: 0,
      imageLoading: true,
      videoLoading: true,
      videoFailed: false,
      videoRetryKey: 0,
      audioLoading: true, audioFailed: false, audioRetryKey: 0,
      index: 0,
      // 滑动切图 / 下滑关闭
      swiping: false,
      swipeAxis: '',
      swipeStartX: 0,
      swipeStartY: 0,
      swipeX: 0,
      swipeY: 0,
      swipeAnim: false,
      suppressClick: false,
      // 沉浸模式：点图片/视频本体切换顶栏显隐
      chromeHidden: false
    };
  },
  computed: {
    items: function() {
      if (this.mediaList && this.mediaList.length) {
        var out = [];
        for (var i = 0; i < this.mediaList.length; i++) {
          var it = this.mediaList[i];
          if (!it) continue;
          var url = typeof it === 'string' ? it : it.url;
          if (!url) continue;
          out.push({ url: url, type: (typeof it === 'string' ? 'image' : (it.type || 'image')), name: typeof it === 'string' ? '' : (it.name || it.display_name || '') });
        }
        if (out.length) return out;
      }
      return this.imageUrl ? [{ url: this.imageUrl, type: this.mediaType }] : [];
    },
    canSwitch: function() {
      return this.items.length > 1;
    },
    current: function() {
      if (!this.items.length) return { url: this.imageUrl, type: this.mediaType };
      var i = Math.max(0, Math.min(this.index, this.items.length - 1));
      return this.items[i];
    },
    currentUrl: function() {
      return this.current.url;
    },
    // 预览层的媒体也要自带凭据：全屏预览的 img/video/audio 挂在文档里，
    // 失败时 media-auth 的捕获层兜底其实能救 —— 但会先闪一下「加载失败」的
    // 错误态再恢复，体验不完整。这里在源头就带上 token，首帧直接成功。
    // （blob:/data:/外站资源 withToken 原样返回）
    authedUrl: function() {
      return withToken(this.currentUrl);
    },
    currentType: function() {
      return this.current.type || 'image';
    },
    currentName: function() {
      return this.current.name || this.fileName || (this.currentType === 'video' ? '视频' : (this.currentType === 'audio' ? '音频' : '图片'));
    },
    // 重试时换 src 才会真正重新发起请求（原实现只有 @load，失败是白屏）
    resolvedImageUrl: function() {
      var url = this.authedUrl;
      if (!url) return '';
      if (!this.imageRetryKey || /^(data:|blob:)/.test(url)) return url;
      var sep = url.indexOf('?') >= 0 ? '&' : '?';
      return url + sep + '_retry=' + this.imageRetryKey;
    },
    swipeStyle: function() {
      if (!this.swipeX && !this.swipeY) {
        return { transition: this.swipeAnim ? 'transform var(--duration-fast) var(--ease-standard)' : 'none' };
      }
      return {
        transform: 'translate(' + this.swipeX + 'px,' + this.swipeY + 'px)',
        transition: 'none'
      };
    },
    // 拿不到扩展名时返回 null：让 video.js 只带 src、由浏览器嗅探真实容器格式
    videoSourceType: function() { return getMimeType(this.currentUrl, VIDEO_EXT_MAP); },
    audioSourceType: function() { return getMimeType(this.currentUrl, AUDIO_EXT_MAP) || 'audio/mpeg'; }
  },
  watch: {
    visible: function(val) {
      bindControlledDialog(this, 'preview', val, 'previewDialog', function() { this.$emit('close'); });
      if (val) {
        this.resetView();
        this.syncIndexFromUrl();
        this.bindKeys();
        this.chromeHidden = false;
        this.$nextTick(this.mountVideo);
      } else {
        this.pausePlayers();
        this.unbindKeys();
      }
    },
    imageUrl: function() {
      if (!this.visible) return;
      this.syncIndexFromUrl();
      this.resetView();
      this.$nextTick(this.mountVideo);
    },
    currentUrl: function() {
      this.pausePlayers();
      this.resetView();
      this.preloadNeighbours();
      // 切到下一张/下一个视频时恢复顶栏，避免沉浸状态被带过去
      this.chromeHidden = false;
      this.$nextTick(this.mountVideo);
    },
    currentType: function() {
      this.pausePlayers();
      this.resetView();
      this.chromeHidden = false;
      this.$nextTick(this.mountVideo);
    }
  },
  mounted: function() {
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', this.updateImageFrame, { passive: true });
    if (this.visible) {
      this.resetView();
      this.syncIndexFromUrl();
      this.bindKeys();
      bindControlledDialog(this, 'preview', true, 'previewDialog', function() { this.$emit('close'); });
      this.$nextTick(this.mountVideo);
    }
  },
  beforeDestroy: function() {
    if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('resize', this.updateImageFrame);
    this.pausePlayers();
    this.cancelChromeToggle();
    this.unbindKeys();
    releaseControlledDialogs(this);
    if (this._swipeTimer) clearTimeout(this._swipeTimer);
    if (this._suppressTimer) clearTimeout(this._suppressTimer);
  },
  methods: {
    resetView: function() {
      this.resetTransform();
      this.isPinching = false; this.isDragging = false;
      this.lastTapTime = 0;
      this.imageFailed = false; this.imageRetryKey = 0;
      this.imageLoading = true;
      this.videoLoading = true; this.videoFailed = false; this.videoRetryKey = 0;
      this.audioLoading = true; this.audioFailed = false; this.audioRetryKey = 0;
      this.suppressClick = false;
      this.cancelChromeToggle();
      if (this._suppressTimer) { clearTimeout(this._suppressTimer); this._suppressTimer = null; }
      this.swipeX = 0; this.swipeY = 0; this.swipeAxis = ''; this.swiping = false; this.swipeAnim = false;
    },
    syncIndexFromUrl: function() {
      var url = this.imageUrl;
      if (!url) { this.index = 0; return; }
      for (var i = 0; i < this.items.length; i++) {
        if (this.items[i].url === url) { this.index = i; return; }
      }
      this.index = 0;
    },
    pausePlayers: function() {
      // 视频（含 video.js 实例）先整体拆掉，再兜底清理可能存在的原生元素
      this.disposeVideoPlayer();
      var refs = [this.$refs.videoPlayer, this.$refs.audioPlayer];
      for (var i = 0; i < refs.length; i++) {
        var player = refs[i];
        if (!player) continue;
        try { player.pause(); player.removeAttribute('src'); player.load(); } catch (e) {}
      }
    },
    // ---- 视频播放 ----
    // 每次打开 / 切换 / 关闭都整体重建播放器：video.js 会把 <video> 包进自己的
    // DOM，复用同实例换 src 更容易踩到缓冲残留（上一段音轨、旧进度）。
    disposeVideoPlayer: function() {
      // 递增请求号，作废还在异步装载库的那次初始化 —— 关掉再打开不会双开
      this._videoRequest = (this._videoRequest || 0) + 1;
      this._videoSourceKey = '';
      if (this._videoPlayer) {
        try { this._videoPlayer.dispose(); } catch (e) {}
        this._videoPlayer = null;
      }
      var container = this.$refs.videoContainer;
      if (container) container.innerHTML = '';
    },
    isVideoRequestLive: function(request) {
      return !this._isDestroyed && this.visible && this.currentType === 'video' && this._videoRequest === request;
    },
    mountVideo: function() {
      var self = this;
      if (self._isDestroyed || !self.visible || self.currentType !== 'video') return;
      var container = self.$refs.videoContainer;
      if (!container) return;
      var url = self.authedUrl;
      if (!url) return;
      // 同一次渲染里 imageUrl/currentUrl/currentType 会连着触发，已经在播
      // 同一个地址就别推倒重来
      if (self._videoPlayer && self._videoSourceKey === url) return;

      self.disposeVideoPlayer();
      var request = self._videoRequest;
      self._videoSourceKey = url;
      self.videoLoading = true;

      _loadVideoJs().then(function(lib) {
        if (!self.isVideoRequestLive(request)) return;
        if (!lib) { self.buildNativeVideo(request, url); return; }
        self.buildVideoJs(lib, request, url);
      }).catch(function() {
        // 库拉不到（弱网 / 旧缓存）不能让预览停在黑屏：降级原生 <video>
        if (!self.isVideoRequestLive(request)) return;
        self.buildNativeVideo(request, url);
      });
    },
    buildVideoJs: function(lib, request, url) {
      var container = this.$refs.videoContainer;
      if (!container) return;
      container.innerHTML = '';

      var videoEl = document.createElement('video');
      videoEl.className = 'video-js vjs-default-skin vjs-big-play-centered';
      videoEl.setAttribute('playsinline', '');
      videoEl.setAttribute('webkit-playsinline', '');
      videoEl.setAttribute('preload', 'auto');
      container.appendChild(videoEl);

      var source = { src: url };
      // 云盘直链可能不带扩展名：这时不猜 type，交给浏览器按内容嗅探，
      // 猜成 mp4 会让真正的 webm 直接被 source 选择器跳过。
      if (this.videoSourceType) source.type = this.videoSourceType;

      var player;
      try {
        player = lib(videoEl, {
          controls: true,
          // 视频不自动播放：打开预览只加载首帧，等用户按中央播放键
          autoplay: false,
          preload: 'auto',
          fill: true,
          fluid: false,
          // 播放/暂停自己接 tap + click：video.js 内置 click 行为在移动端
          // 还会叠一个 tap→userActive 的切换，两边同时生效会互相抵消
          // ——「点一下松开，什么都没变」正是这么来的。
          userActions: { click: false, doubleClick: false },
          playbackRates: [0.5, 1, 1.25, 1.5, 2],
          html5: { vhs: { segmentRequestTimeout: 30000, bandwidthVariance: 1.2 } },
          controlBar: {
            children: ['playToggle', 'volumePanel', 'currentTimeDisplay', 'timeDivider', 'durationDisplay', 'progressControl', 'playbackRateMenuButton']
          },
          sources: [source]
        });
      } catch (e) {
        container.innerHTML = '';
        this.buildNativeVideo(request, url);
        return;
      }

      this._videoPlayer = player;
      // 移动手势与资源仓库完全一致：单击唤出中央大播放键、双击左右 seek 10s。
      // 全屏手势全部关闭 —— 预览层本身已是全屏舞台，再叠一层 video.js 全屏
      // 会把关闭按钮顶到系统全屏里，用户出不来。
      if (typeof player.mobileUi === 'function') {
        try {
          player.mobileUi({
            fullscreen: {
              enterOnRotate: false, exitOnRotate: false, lockOnRotate: false,
              swipeToFullscreen: false, swipeFromFullscreen: false
            },
            touchControls: { seekSeconds: 10, tapTimeout: 300, disableOnEnd: false }
          });
        } catch (e) {}
      }
      this.bindPlayerEvents(player, request);
    },
    bindPlayerEvents: function(player, request) {
      var self = this;
      var live = function() { return self._videoPlayer === player && self.isVideoRequestLive(request); };
      var ready = function() {
        if (!live()) return;
        self.videoLoading = false;
        self.videoFailed = false;
      };
      player.on('loadedmetadata', ready);
      player.on('loadeddata', ready);
      player.on('canplay', ready);
      player.on('playing', ready);
      // 播放器骨架就绪就收起加载遮罩：此刻中央已经出现播放键，
      // 再叠一个转圈会变成「播放键上顶着转圈」。真正等数据时 waiting 会再亮起。
      player.ready(function() { if (live()) self.videoLoading = false; });
      player.on('waiting', function() { if (live() && !self.videoFailed) self.videoLoading = true; });
      player.on('error', function() {
        if (!live()) return;
        self.videoLoading = false;
        self.videoFailed = true;
        self.chromeHidden = false;
      });
      // 顶栏跟着播放器自己的 chrome 走：点画面唤出控制条时顶栏一起出现，
      // 播放中控件自动淡出时顶栏一起让位；暂停/播完则常显。
      // 旧实现只在 play 时藏、pause 时露，播放中点画面控件会出来，
      // 顶栏却永远回不来 —— 这正是「只出现控件栏、不见工具栏」的原因。
      player.on('useractive', function() { if (live()) self.chromeHidden = false; });
      player.on('userinactive', function() {
        if (!live()) return;
        // 暂停时 video.js 也会进入 inactive，但控制条本身常显，顶栏不能跟着走
        if (!player.paused()) self.chromeHidden = true;
      });
      player.on('pause', function() { if (live()) self.chromeHidden = false; });
      player.on('ended', function() { if (live()) self.chromeHidden = false; });

      var lastToggleAt = 0;
      var inBar = function(e) {
        var target = e && e.target;
        if (!target || !target.closest) return false;
        // 移动端中央播放键属于 mobile-ui 的 TouchOverlay，自带点击行为，
        // 宿主不能再 toggle 一次（会播放后立刻暂停）
        return !!target.closest('.vjs-touch-overlay .vjs-play-control, .vjs-control-bar, .vjs-menu, .vjs-big-play-button, .vjs-modal-dialog, .vjs-loading-spinner');
      };
      var toggle = function() {
        if (!live() || self.videoFailed) return;
        var now = Date.now();
        // 一次触摸可能先派发 tap、再派发合成的 click，两个都 toggle
        // 等于没按 —— 350ms 内只认第一次。
        if (now - lastToggleAt < 350) return;
        lastToggleAt = now;
        if (player.paused() || player.ended()) {
          var resume = player.play();
          if (resume && resume.catch) resume.catch(function() {});
        } else {
          player.pause();
          // tap 自带的 userActive 切换会把刚暂停时的控制条藏起来，
          // 这里明确压回来：暂停就该看得见进度和播放键。
          player.userActive(true);
        }
      };
      // 触摸手势交给 mobile-ui 的 TouchOverlay（它在 touchend 里 preventDefault，
      // 合成 click 不会到达这里）；这一段只管桌面鼠标：点画面播放/暂停，
      // 点控制条 / 菜单 / 大播放键不抢它们的活。
      var el = player.el();
      el.addEventListener('click', function(e) {
        if (inBar(e)) return;
        toggle();
      });
      // 只负责「唤出 chrome」：被动监听、不拦手势，避免和 mobile-ui 抢触摸判定。
      // 同时上报一次用户活动，让 control bar 与顶栏共用同一个自动淡出计时，
      // 不会出现「控制条已藏、顶栏还挂着」的半截状态。
      var wake = function() {
        if (!live()) return;
        self.chromeHidden = false;
        player.reportUserActivity();
      };
      el.addEventListener('touchstart', wake, { passive: true });
      el.addEventListener('mousedown', wake);
    },
    buildNativeVideo: function(request, url) {
      var self = this;
      var container = this.$refs.videoContainer;
      if (!container) return;
      container.innerHTML = '';
      var el = document.createElement('video');
      el.className = 'preview-video-native';
      el.controls = true;
      // 与 video.js 分支一致：不自动播放，等用户点浏览器原生的播放键
      el.autoplay = false;
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', '');
      el.setAttribute('preload', 'auto');
      el.src = url;
      container.appendChild(el);

      var live = function() { return self.isVideoRequestLive(request) && container.contains(el); };
      var ready = function() {
        if (!live()) return;
        self.videoLoading = false;
        self.videoFailed = false;
      };
      el.addEventListener('loadedmetadata', ready);
      el.addEventListener('loadeddata', ready);
      el.addEventListener('canplay', ready);
      el.addEventListener('playing', ready);
      el.addEventListener('waiting', function() { if (live() && !self.videoFailed) self.videoLoading = true; });
      el.addEventListener('error', function() {
        if (!live()) return;
        self.videoLoading = false;
        self.videoFailed = true;
        self.chromeHidden = false;
      });
      el.addEventListener('play', function() { if (live()) self.chromeHidden = false; });
      el.addEventListener('pause', function() { if (live()) self.chromeHidden = false; });
      el.addEventListener('ended', function() { if (live()) self.chromeHidden = false; });
    },
    // ---- 键盘：Esc 关闭、左右切换（桌面端）----
    bindKeys: function() {
      if (this._keysBound) return;
      this._keysBound = true;
      var self = this;
      this._onKey = function(e) {
        if (!self.visible || e.defaultPrevented) return;
        var target = e.target;
        // 原生媒体控件保留音量、进度和播放快捷键，Escape 交给受控弹层处理。
        if (target && /^(VIDEO|AUDIO|INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
        if (e.key === 'ArrowLeft' || e.keyCode === 37) {
          if (self.canSwitch) { e.preventDefault(); self.prev(); }
        } else if (e.key === 'ArrowRight' || e.keyCode === 39) {
          if (self.canSwitch) { e.preventDefault(); self.next(); }
        } else if (self.currentType === 'image') {
          if (e.key === '+' || e.key === '=') { e.preventDefault(); self.zoomIn(); }
          else if (e.key === '-') { e.preventDefault(); self.zoomOut(); }
          else if (e.key === '0') { e.preventDefault(); self.resetTransform(); }
        }
      };
      document.addEventListener('keydown', this._onKey);
    },
    unbindKeys: function() {
      if (!this._keysBound) return;
      this._keysBound = false;
      document.removeEventListener('keydown', this._onKey);
    },
    // ---- 切换 ----
    prev: function() {
      if (!this.canSwitch) return;
      this.pausePlayers();
      this.index = (this.index - 1 + this.items.length) % this.items.length;
    },
    next: function() {
      if (!this.canSwitch) return;
      this.pausePlayers();
      this.index = (this.index + 1) % this.items.length;
    },
    // 提前把相邻的图片下好，切过去就不用等
    preloadNeighbours: function() {
      if (!this.canSwitch) return;
      var i = this.index;
      var list = [this.items[(i + 1) % this.items.length], this.items[(i - 1 + this.items.length) % this.items.length]];
      for (var k = 0; k < list.length; k++) {
        if (list[k] && list[k].type === 'image' && list[k].url) {
          try { var im = new Image(); im.src = withToken(list[k].url); } catch (e) {}
        }
      }
    },
    // ---- 加载 / 失败 ----
    onImageError: function(e) {
      if (e && this.$refs.imageEl && e.target !== this.$refs.imageEl) return;
      this.imageFailed = true;
      this.imageLoading = false;
    },
    retryImage: function() {
      this.imageFailed = false;
      this.imageLoading = true;
      this.imageRetryKey += 1;
    },
    onVideoError: function() {
      this.videoLoading = false;
      this.videoFailed = true;
    },
    retryVideo: function() {
      this.videoFailed = false;
      this.videoLoading = true;
      // 换 key 标记一次重试；播放器整体重建，重新发起请求
      this.videoRetryKey += 1;
      this.disposeVideoPlayer();
      var self = this;
      this.$nextTick(function() {
        if (!self.visible || self.currentType !== 'video') return;
        self.mountVideo();
      });
    },
    onAudioError: function() { this.audioLoading = false; this.audioFailed = true; },
    retryAudio: function() {
      this.audioFailed = false; this.audioLoading = true; this.audioRetryKey++;
    },
    onImageLoad: function(e) {
      if (e && this.$refs.imageEl && e.target !== this.$refs.imageEl) return;
      this.imageLoading = false;
      this.imageFailed = false;
      this.updateImageFrame();
      // 初次完整展示图片，竖图不再自动放大到裁掉上下文。
    },
    zoomIn: function() { this.scale = Math.min(8, this.scale + .25); this.clampPan(); },
    zoomOut: function() { this.scale = Math.max(1, this.scale - .25); this.clampPan(); },
    updateImageFrame: function() {
      var stage = this.$refs.imageStage;
      if (!stage) return;
      stage.style.setProperty('--preview-frame-width', Math.max(1, stage.clientWidth - 32) + 'px');
      stage.style.setProperty('--preview-frame-height', Math.max(1, stage.clientHeight) + 'px');
      this.clampPan();
    },
    rotateImage: function() {
      this.updateImageFrame();
      this.rotation = (this.rotation + 90) % 360;
      var self = this;
      this.$nextTick(function() { if (!self._isDestroyed) self.clampPan(); });
    },
    resetTransform: function() { this.scale = 1; this.rotation = 0; this.x = 0; this.y = 0; },
    // 双击 = 1x ↔ 3x。触摸端和桌面端走同一个入口，并且只认一次：
    // 以前触摸层先把 scale 设成 3，紧接着浏览器合成的 dblclick 又把它设回 1，
    // 两个处理互相抵消 —— 这就是「双击回不到 100%」的真正原因。
    toggleZoom: function(fromTouch) {
      var now = Date.now();
      if (!fromTouch && now - (this._lastTouchDoubleTap || 0) < 600) return;
      this.cancelChromeToggle();
      if (fromTouch) this._lastTouchDoubleTap = now;
      if (this.scale > 1) { this.resetTransform(); }
      else { this.scale = 3; this.clampPan(); }
      if (fromTouch) this.suppressForTouch();
    },
    downloadMedia: function() {
      if (typeof this.currentUrl !== 'string') return;
      var url = this.currentUrl.trim();
      // 预览来源可能来自帖子内容；下载入口不能将不可执行的图片src变成脚本导航。
      if (/[\u0000-\u001f\u007f]/.test(url) || !(/^(?:https?:\/\/|blob:https?:\/\/|\/(?!\/))/i.test(url) || /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(url))) return;
      var link = document.createElement('a');
      // 下载 <a> 跨站 iframe 里同样不带 SameSite cookie，云端文件必须带 token
      link.href = withToken(url); link.download = this.currentName;
      link.target = '_blank'; link.rel = 'noopener noreferrer';
      document.body.appendChild(link); link.click(); document.body.removeChild(link);
    },
    onOverlayClick: function() {
      if (this.suppressClick) return;
      if (this.currentType !== 'image') { this.$emit('close'); return; }
      if (this.scale === 1) { this.$emit('close'); }
      else { this.scale = 1; this.x = 0; this.y = 0; }
    },
    // 点图片/视频本体切换工具栏显隐（沉浸模式）；滑动切图后浏览器合成的
    // 那次 click 不能当作点击，否则刚切完页顶栏就自己弹回来。
    // 单击要等一拍：双击的前半程也是 click，立刻切会让工具栏闪一下。
    toggleChrome: function() {
      if (this.suppressClick) return;
      var self = this;
      this.cancelChromeToggle();
      this._chromeTimer = setTimeout(function() {
        self._chromeTimer = null;
        self.chromeHidden = !self.chromeHidden;
      }, 220);
    },
    cancelChromeToggle: function() {
      if (this._chromeTimer) {
        clearTimeout(this._chromeTimer);
        this._chromeTimer = null;
      }
    },
    // 触摸双击已经由 touch 层认定，浏览器随后补发的 click / dblclick 不能再算一次
    suppressForTouch: function() {
      var self = this;
      this.suppressClick = true;
      if (this._suppressTimer) clearTimeout(this._suppressTimer);
      this._suppressTimer = setTimeout(function() {
        self.suppressClick = false;
        self._suppressTimer = null;
      }, 420);
    },
    getTouchDist: function(touches) {
      var dx = touches[0].clientX - touches[1].clientX;
      var dy = touches[0].clientY - touches[1].clientY;
      return Math.sqrt(dx * dx + dy * dy);
    },
    onTouchStart: function(e) {
      if (e.touches.length === 2) {
        this.isPinching = true; this.isDragging = false; this.swiping = false;
        this.pinchStartDist = this.getTouchDist(e.touches);
        this.pinchStartScale = this.scale;
        return;
      }
      if (e.touches.length !== 1) return;
      var now = Date.now();
      // 双击放大 / 还原：统一交给 toggleZoom，并吞掉浏览器随后补发的
      // click / dblclick（否则工具栏会被顺带切一次，缩放也会被反着改回去）
      if (now - this.lastTapTime < 280) {
        if (e.cancelable) e.preventDefault();
        this.toggleZoom(true);
        this.lastTapTime = 0;
        this.swiping = false;
        this.isDragging = false;
        return;
      }
      this.lastTapTime = now;
      if (this.scale > 1) {
        // 放大状态下单指 = 平移
        this.isDragging = true;
        this.dragStartX = e.touches[0].clientX - this.x;
        this.dragStartY = e.touches[0].clientY - this.y;
        return;
      }
      // 原尺寸下单指 = 左右切换 / 下滑关闭
      this.swiping = true;
      this.swipeAxis = '';
      this.swipeStartX = e.touches[0].clientX;
      this.swipeStartY = e.touches[0].clientY;
      this.swipeAnim = false;
    },
    onTouchMove: function(e) {
      if (this.isPinching && e.touches.length === 2) {
        e.preventDefault();
        var dist = this.getTouchDist(e.touches);
        var newScale = this.pinchStartScale * (dist / this.pinchStartDist);
        this.scale = Math.max(1, Math.min(8, newScale));
        if (this.scale === 1) { this.x = 0; this.y = 0; }
        return;
      }
      if (this.isDragging && e.touches.length === 1) {
        e.preventDefault();
        this.x = e.touches[0].clientX - this.dragStartX;
        this.y = e.touches[0].clientY - this.dragStartY;
        this.clampPan();
        return;
      }
      if (this.swiping && e.touches.length === 1) {
        var t = e.touches[0];
        var dx = t.clientX - this.swipeStartX;
        var dy = t.clientY - this.swipeStartY;
        if (!this.swipeAxis) {
          if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) this.swipeAxis = 'x';
          else if (dy > 8 && Math.abs(dy) > Math.abs(dx)) this.swipeAxis = 'y';
          else return;
        }
        e.preventDefault();
        if (this.swipeAxis === 'x') {
          // 只有确实还有上一张/下一张时，才允许拖出画面
          if (!this.canSwitch) return;
          this.swipeX = dx;
          this.swipeY = 0;
        } else {
          this.swipeX = 0;
          this.swipeY = Math.max(0, dy);
        }
      }
    },
    onTouchEnd: function(e) {
      if (e.touches.length < 2) this.isPinching = false;
      if (e.touches.length === 0) this.isDragging = false;

      if (this.swiping) {
        var dx = this.swipeX;
        var dy = this.swipeY;
        this.swiping = false;
        this.swipeAnim = true;
        if (this.swipeAxis === 'x' && Math.abs(dx) > 70 && this.canSwitch) {
          if (dx < 0) this.next(); else this.prev();
          this.suppressForTouch();
        } else if (this.swipeAxis === 'y' && dy > 110) {
          this.$emit('close');
          return;
        } else if (this.swipeAxis === 'x' || this.swipeAxis === 'y') {
          this.suppressForTouch();
        }
        this.swipeX = 0;
        this.swipeY = 0;
        this.swipeAxis = '';
        var self = this;
        this._swipeTimer = setTimeout(function() {
          self.swipeAnim = false;
        }, 320);
      }
    },
    // 放大后拖动不许把图片拖出屏幕：按图片实际显示尺寸算最大偏移
    clampPan: function() {
      var img = this.$refs.imageEl;
      if (!img) return;
      var rotated = this.rotation % 180 !== 0;
      var dispW = (rotated ? img.clientHeight : img.clientWidth) * this.scale;
      var dispH = (rotated ? img.clientWidth : img.clientHeight) * this.scale;
      var stage = this.$refs.imageStage;
      var maxX = Math.max(0, (dispW - (stage ? stage.clientWidth : window.innerWidth)) / 2);
      var maxY = Math.max(0, (dispH - (stage ? stage.clientHeight : window.innerHeight)) / 2);
      if (this.x > maxX) this.x = maxX;
      if (this.x < -maxX) this.x = -maxX;
      if (this.y > maxY) this.y = maxY;
      if (this.y < -maxY) this.y = -maxY;
    },
    onWheel: function(e) {
      e.preventDefault();
      var delta = e.deltaY > 0 ? -0.15 : 0.15;
      var newScale = this.scale + delta;
      this.scale = Math.max(1, Math.min(8, newScale));
      if (this.scale === 1) { this.x = 0; this.y = 0; }
      else this.clampPan();
    },
    saveToCloud: function() {
      var self = this;
      var url = this.currentUrl;
      if (!url) return;
      api.post('/cloud/save-from-url', { url: url }).then(function(res) {
        if (res.data.code === 200) {
          self.$store.commit('toast/SHOW_TOAST', { message: '文件已转存到云盘', type: 'success' });
        } else {
          self.$store.commit('toast/SHOW_TOAST', { message: res.data.message || '转存失败', type: 'error' });
        }
      }).catch(function(err) {
        console.error('转存文件失败:', err);
        self.$store.commit('toast/SHOW_TOAST', { message: '转存失败，请重试', type: 'error' });
      });
    }
  }
};
</script>

<style scoped>
/* 媒体独立使用深色舞台，不能继承浅色页面的图标和玻璃填色。
   预览层是纯黑场，玻璃令牌在这里**锁死暗色档**：不锁的话亮色主题会把
   46% 白边、白底着色和内高光一起带进来，控件像贴在黑面上的纸片。 */
.image-preview-overlay { --text-primary: #fff; --ci-secondary-text: #c7c7cc; --bg-secondary: #1c1c1e; --ci-glass-fill: rgba(28, 28, 30, var(--ci-panel-tint, .6)); --ci-panel-fill: rgba(28, 28, 30, var(--ci-panel-tint, .6)); --ci-glass-border: rgba(255, 255, 255, .22); --ci-glass-shadow: 0 3px 16px rgba(0, 0, 0, .22), inset 0 .5px 0 rgba(255, 255, 255, .24), inset 0 -.5px 0 rgba(255, 255, 255, .06); position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 10002; display: flex; flex-direction: column; overflow: hidden; background: #000; color: #fff; font-size: 15px; line-height: 24px; }
.image-preview-overlay button { min-width: 44px; min-height: 44px; font: inherit; cursor: pointer; box-sizing: border-box; }
.image-preview-overlay button:focus { outline: 2px solid #fff; outline-offset: -2px; }
.image-preview-overlay button:disabled { opacity: .4; cursor: default; }
/* 顶栏悬浮玻璃层：媒体铺满全屏、图片从后面透出来（iOS 相册语义）。
     不再铺渐变底（用户要求纯黑场无渐变遮罩），按钮组自带光学玻璃，够读。
     点媒体可整栏隐去（chrome-hidden），再点一下恢复。 */
  .preview-toolbar { position: absolute; top: 0; right: 0; left: 0; z-index: 4; display: flex; align-items: center; justify-content: flex-end; flex-shrink: 0; min-height: 64px; padding: calc(8px + env(safe-area-inset-top, 0px)) 16px 8px; box-sizing: border-box; background: none; -webkit-backdrop-filter: none; backdrop-filter: none; transition: opacity var(--duration-normal, .25s) var(--ease-standard, ease); }
  .preview-toolbar.chrome-hidden { opacity: 0; pointer-events: none; }
  /* 沉浸态整组隐去：顶栏、底部工具组、左右翻页键必须一起走，
     只留顶栏会让「点一下干净看」变成半截效果。 */
  .preview-image-toolbar.chrome-hidden,
  .preview-nav.chrome-hidden { opacity: 0; pointer-events: none; }
.preview-tools { display: flex; align-items: center; flex-shrink: 0; padding: 2px; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-glass-fill); color: #fff; }
.preview-control { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--ci-radius-control); background: transparent; color: #fff; }
.preview-control:hover { background: rgba(255, 255, 255, .12); }
.preview-control i { font-size: 18px; }
.preview-scale { min-width: 48px; color: #fff; font-size: 13px; text-align: center; font-variant-numeric: tabular-nums; }
.preview-tool-divider { width: 1px; height: 20px; margin: 0 6px; background: rgba(255, 255, 255, .22); }
.image-preview-content, .media-preview-content { position: relative; display: flex; align-items: center; justify-content: center; flex: 1; min-height: 0; min-width: 0; overflow: hidden; }
.image-preview-content { touch-action: none; }
.preview-image-wrap { position: relative; display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; -webkit-user-select: none; user-select: none; }
.preview-image { display: block; max-width: calc(100% - 32px); max-height: 100%; object-fit: contain; transform-origin: center center; pointer-events: none; -webkit-user-select: none; user-select: none; }
.preview-image.is-quarter-turned { max-width: var(--preview-frame-height); max-height: var(--preview-frame-width); }
.preview-image.is-loading { opacity: 0; }
.preview-image-toolbar { position: absolute; bottom: calc(16px + env(safe-area-inset-bottom, 0px)); left: 50%; z-index: 4; transform: translateX(-50%); transition: opacity var(--duration-normal, .25s) var(--ease-standard, ease); }
.preview-loading { position: absolute; top: 50%; left: 50%; z-index: 2; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -50%); color: #c7c7cc; font-size: 13px; line-height: 20px; pointer-events: none; }
.preview-loading span { margin-top: 12px; }
.preview-spinner { width: 28px; height: 28px; border: 2px solid rgba(255, 255, 255, .22); border-top-color: #fff; border-radius: 50%; animation: preview-spin .8s linear infinite; }
.preview-image-failed { position: absolute; top: 50%; left: 50%; z-index: 3; display: flex; flex-direction: column; align-items: center; width: calc(100% - 32px); max-width: 400px; padding: 20px; border-radius: var(--ci-radius-group); background: #000; color: #fff; transform: translate(-50%, -50%); text-align: center; box-sizing: border-box; }
.preview-image-failed > i { margin-bottom: 16px; color: #c7c7cc; font-size: 36px; }
.preview-image-failed button { min-height: 44px; margin-top: 16px; padding: 8px 20px; border: 0; border-radius: var(--ci-radius-control); background: #2c2c2e; color: #fff; }
/* 视频舞台：video.js 自己铺满，加载/失败/顶栏都是它的兄弟层。
   不允许再盖任何透明点击层 —— 上一层就把播放器的点击吃掉了。 */
.preview-video-stage { position: absolute; top: 0; right: 0; bottom: 0; left: 0; background: #000; }
.preview-video-native { display: block; width: 100%; height: 100%; object-fit: contain; background: #000; }
/* video.js 皮肤：跟站内光学玻璃**同一套令牌与几何**，不是自成一派的深灰条。
   - 材质：--ci-glass-fill 着色 + --ci-glass-border 描边 + --ci-glass-shadow 内高光，
     和顶栏 .preview-tools、左右翻页键完全同构；
   - 全站静态材质，禁用 backdrop-filter（平板上 blur 每帧重采样直接掉帧，
     2026-11-24 清干净背景滤镜时立的规矩，这里不能开例外）；
   - 几何：48px 胶囊、内距 2px、控件 44px，等同一枚悬浮工具组。
   video-js.css 随播放器懒加载，运行时注入的 <link> 排在主包样式之后 ——
   所有覆盖都必须带 .image-preview-overlay 垫高特异性，否则会被
   .video-js .vjs-control-bar 这类同权规则反压回去。 */
.preview-video-stage >>> .video-js { width: 100%; height: 100%; background: #000; color: #fff; }
.image-preview-overlay .preview-video-stage >>> .vjs-tech { object-fit: contain; }
/* 加载与错误都走宿主自己的遮罩（.preview-loading / .preview-image-failed）：
   video.js 自带的转圈会和宿主转圈叠成两个，自带的英文错误浮层会飘在
   中文失败卡片上方，一律在预览舞台里关掉。 */
.image-preview-overlay .preview-video-stage >>> .vjs-loading-spinner { display: none; }
.image-preview-overlay .preview-video-stage >>> .vjs-error-display { display: none; }
.image-preview-overlay .preview-video-stage >>> .vjs-control-bar { left: calc(16px + env(safe-area-inset-left, 0px)); right: calc(16px + env(safe-area-inset-right, 0px)); bottom: calc(12px + env(safe-area-inset-bottom, 0px)); width: auto; height: 48px; min-height: 48px; padding: 2px; box-sizing: border-box; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-glass-fill); box-shadow: var(--ci-glass-shadow); color: #fff; font-size: 11px; }
.image-preview-overlay .preview-video-stage >>> .vjs-control { min-width: 44px; min-height: 44px; color: #fff; border-radius: var(--ci-radius-control); }
.image-preview-overlay .preview-video-stage >>> .vjs-control:hover { background: rgba(255, 255, 255, .12); }
.image-preview-overlay .preview-video-stage >>> .vjs-menu-item { min-height: 44px; }
.image-preview-overlay .preview-video-stage >>> .vjs-control:focus, .image-preview-overlay .preview-video-stage >>> [tabindex]:focus { outline: 2px solid #fff; outline-offset: -2px; }
/* 图标对齐站内控件：VideoJS 字体字形在 em 框里只占六成，19px 字号只有
   11px 观感，必须给到 24px 才和 FontAwesome 的 18px 图标一样大 */
.image-preview-overlay .preview-video-stage >>> .vjs-icon-placeholder::before { font-size: 24px; line-height: 44px; }
/* 三个主力图标换成站内统一的 FontAwesome 字形：VideoJS 字体里 play 比 volume
   小一圈，混在 44px 按钮里一高一矮很跳；换成 FA 后与图片底栏同一套图标语言。 */
.image-preview-overlay .preview-video-stage >>> .vjs-play-control .vjs-icon-placeholder::before { font-family: 'Font Awesome 6 Free'; font-weight: 900; font-size: 18px; content: '\f04b'; }
.image-preview-overlay .preview-video-stage >>> .vjs-play-control.vjs-playing .vjs-icon-placeholder::before { content: '\f04c'; }
.image-preview-overlay .preview-video-stage >>> .vjs-play-control.vjs-ended .vjs-icon-placeholder::before { content: '\f01e'; }
.image-preview-overlay .preview-video-stage >>> .vjs-volume-panel .vjs-icon-placeholder::before { font-family: 'Font Awesome 6 Free'; font-weight: 900; font-size: 18px; content: '\f028'; }
.image-preview-overlay .preview-video-stage >>> .vjs-vol-0 .vjs-icon-placeholder::before { content: '\f6a9'; }
.image-preview-overlay .preview-video-stage >>> .vjs-time-control { display: flex; align-items: center; min-width: 0; padding: 0 6px; color: #fff; font-size: 12px; line-height: 44px; font-variant-numeric: tabular-nums; }
.image-preview-overlay .preview-video-stage >>> .vjs-time-divider { min-width: 0; padding: 0; line-height: 44px; }
/* 进度条：4px 细条 + 胶囊端点，两端留 8px 呼吸；缓冲用白 18%，
   不用 video.js 默认的蓝灰（站内不拿彩色表示非强调状态） */
.image-preview-overlay .preview-video-stage >>> .vjs-progress-control { min-width: 72px; padding: 0 8px; }
.image-preview-overlay .preview-video-stage >>> .vjs-progress-holder { height: 4px; border-radius: var(--radius-pill); background: rgba(255, 255, 255, .24); }
.image-preview-overlay .preview-video-stage >>> .vjs-load-progress,
.image-preview-overlay .preview-video-stage >>> .vjs-load-progress div { border-radius: var(--radius-pill); background: rgba(255, 255, 255, .18); }
.image-preview-overlay .preview-video-stage >>> .vjs-play-progress { border-radius: var(--radius-pill); background: #fff; }
/* 进度圆点用 CSS 画圆：VideoJS 的 \f111 字形在 12px 下渲染成竖椭圆，像颗药丸 */
.image-preview-overlay .preview-video-stage >>> .vjs-play-progress::before { content: ''; top: 50%; right: -6px; width: 12px; height: 12px; margin-top: -6px; border-radius: 50%; background: #fff; font-size: 0; }
/* 音量：常显一条与进度条同规格的 4px 滑条（含白色圆点）。
   video.js 默认把滑条收成 1px + opacity 0，hover 时再把面板从 4em 撑到 10em；
   旧样式只给面板 88px，滑条实际 72px 溢出面板、悬停还会把整条控制栏挤动。
   这里把面板宽度固定成「44px 静音键 + 72px 滑条」，取消宽度过渡。 */
.image-preview-overlay .preview-video-stage >>> .vjs-volume-panel.vjs-volume-panel-horizontal { width: 116px; transition: none; }
.image-preview-overlay .preview-video-stage >>> .vjs-volume-panel.vjs-volume-panel-horizontal .vjs-volume-control.vjs-volume-horizontal { display: flex; align-items: center; justify-content: center; width: 72px; height: 44px; margin: 0; padding: 0 8px; box-sizing: border-box; visibility: visible; opacity: 1; position: relative; transition: none; }
.image-preview-overlay .preview-video-stage >>> .vjs-volume-bar.vjs-slider-horizontal { width: 100%; height: 4px; margin: 0; border-radius: var(--radius-pill); background: rgba(255, 255, 255, .24); }
.image-preview-overlay .preview-video-stage >>> .vjs-volume-level { height: 4px; border-radius: var(--radius-pill); background: #fff; }
.image-preview-overlay .preview-video-stage >>> .vjs-volume-level::before { content: ''; top: 50%; right: -6px; width: 12px; height: 12px; margin-top: -6px; border-radius: 50%; background: #fff; font-size: 0; }
.image-preview-overlay .preview-video-stage >>> .vjs-playback-rate { min-width: 44px; }
.image-preview-overlay .preview-video-stage >>> .vjs-playback-rate .vjs-playback-rate-value { line-height: 44px; font-size: 12px; font-variant-numeric: tabular-nums; }
/* 中央大播放键：同一枚玻璃球，不另起一套底色语言 */
.image-preview-overlay .preview-video-stage >>> .vjs-big-play-button { top: 50%; left: 50%; width: 56px; height: 56px; margin: 0; border: 1px solid var(--ci-glass-border); border-radius: 50%; background: var(--ci-glass-fill); box-shadow: var(--ci-glass-shadow); transform: translate(-50%, -50%); line-height: 54px; }
.image-preview-overlay .preview-video-stage >>> .vjs-big-play-button .vjs-icon-placeholder::before { font-family: 'Font Awesome 6 Free'; font-weight: 900; font-size: 22px; line-height: 54px; content: '\f04b'; }
/* 倍速菜单：和工具组同一张玻璃；选中态不铺白底（video.js 默认白底黑字，
   在黑场里像一块补丁），改用站内的半透明白选中。
   菜单右对齐到倍速键、浮在控制条上方 8px，不压住进度条。
   video.js 默认给 .vjs-menu 留了 1.5em 的 margin-bottom、给菜单内容留了
   1.5em 的 bottom 偏移，两段叠加会把菜单顶到 38px 开外（看起来像「漂移」），
   必须一起清零；15em 的 max-height 只够 4 行，会把 0.5x 裁掉，也要放开。 */
.image-preview-overlay .preview-video-stage >>> .vjs-menu { right: 0; left: auto; bottom: calc(100% + 8px); width: 92px; margin-bottom: 0; }
.image-preview-overlay .preview-video-stage >>> .vjs-menu-content { bottom: 0; max-height: none; overflow: hidden; width: 100%; min-width: 0; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-group); background: var(--ci-glass-fill); box-shadow: var(--ci-glass-shadow); }
/* 全站铁律：焦点态不靠底色提示，所以这里不用伪类选择器写样式。
   改为让基础规则自带 transparent 且特异性压过 video.js 自带的蓝灰焦点底色，
   hover / selected 各自用更高特异性覆盖。 */
.image-preview-overlay .preview-video-stage >>> .vjs-menu-item { display: flex; align-items: center; justify-content: center; min-height: 40px; padding: 0 14px; background: transparent; color: #fff; font-size: 13px; line-height: 40px; text-transform: none; transition: background-color var(--duration-fast, .15s) var(--ease-standard, ease); }
.image-preview-overlay .preview-video-stage >>> .vjs-menu-item:hover { background: rgba(255, 255, 255, .12); }
.image-preview-overlay .preview-video-stage >>> .vjs-menu-item.vjs-selected { background: rgba(255, 255, 255, .18); color: #fff; font-weight: 600; }
/* 与站内光学表面同一套降级：去掉着色层，直接实色 */
[data-perf='low'] .image-preview-overlay .preview-video-stage >>> .vjs-control-bar,
[data-glass='flat'] .image-preview-overlay .preview-video-stage >>> .vjs-control-bar,
[data-glass-transparency='fully-tinted'] .image-preview-overlay .preview-video-stage >>> .vjs-control-bar { background: var(--bg-secondary); }
.audio-preview-card { width: 500px; max-width: calc(100% - 48px); color: #fff; text-align: center; }
.audio-preview-icon { margin-bottom: 24px; color: #c7c7cc; font-size: 56px; line-height: 64px; }
.audio-preview-name { margin: 0 0 24px; font-size: 20px; line-height: 28px; font-weight: 600; overflow-wrap: anywhere; }
.preview-audio-player { width: 100%; min-height: 44px; }
.audio-status { color: #c7c7cc; font-size: 13px; }
.audio-failed { position: static; width: 100%; margin-top: 16px; transform: none; }
.preview-nav { position: absolute; top: 50%; z-index: 3; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-glass-fill); color: #fff; box-shadow: var(--ci-glass-shadow); transform: translateY(-50%); transition: opacity var(--duration-normal, .25s) var(--ease-standard, ease); }
.preview-nav--prev { left: 12px; }
.preview-nav--next { right: 12px; }
.preview-dragging { cursor: grabbing; }
.media-preview-enter-active, .media-preview-leave-active { transition: transform var(--duration-fast) var(--ease-standard); }
.media-preview-enter, .media-preview-leave-to { transform: translateY(12px); }
@keyframes preview-spin { to { transform: rotate(360deg); } }
/* 窄屏：控制条只留播放 / 时间 / 进度 / 倍速，音量交给系统键 ——
   否则 375px 宽的手机上进度条会被挤成一条线 */
@media (max-width: 700px) {
  .image-preview-overlay .preview-video-stage >>> .vjs-volume-panel { display: none; }
  .image-preview-overlay .preview-video-stage >>> .vjs-time-control { padding: 0 4px; font-size: 11px; }
  .image-preview-overlay .preview-video-stage >>> .vjs-playback-rate { min-width: 36px; }
  .image-preview-overlay .preview-video-stage >>> .vjs-control-bar { left: calc(12px + env(safe-area-inset-left, 0px)); right: calc(12px + env(safe-area-inset-right, 0px)); }
}
@media (max-width: 480px) { .preview-toolbar { padding: calc(8px + env(safe-area-inset-top, 0px)) 12px 8px; } .preview-nav--prev { left: 8px; } .preview-nav--next { right: 8px; } }
@media (max-height: 420px) { .preview-toolbar { min-height: 56px; padding-top: 4px; padding-bottom: 4px; } .image-preview-content { margin-bottom: 60px; } .preview-image-toolbar { bottom: 8px; } .audio-preview-icon { display: none; } .audio-preview-name { margin-bottom: 12px; } }
@media (prefers-reduced-motion: reduce) { .image-preview-overlay *, .media-preview-enter-active, .media-preview-leave-active { animation: none; transition: none; } }
</style>
