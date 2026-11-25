<template>
  <transition name="media-preview">
    <div v-if="visible" ref="previewDialog" class="image-preview-overlay" role="dialog" aria-modal="true" :aria-label="currentName" tabindex="-1" :class="{ 'preview-dragging': swiping || isDragging || isPinching }" @click="onOverlayClick" @contextmenu.prevent>
      <!-- 顶栏只留操作按钮：文件名/「图片预览」等字样与「第几个」计数已删。
           点图片/视频本体可切换顶栏显隐（chrome-hidden），再看一眼就出来。 -->
      <header class="preview-toolbar" :class="{ 'chrome-hidden': chromeHidden }" @click.stop>
        <div v-optical-glass="{ variant: 'clear' }" class="preview-tools" role="group" aria-label="预览操作">
          <button v-if="showSave" type="button" class="preview-control" title="转存到云盘" aria-label="转存到云盘" @click="saveToCloud"><i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i></button>
          <button v-if="showDownload" type="button" class="preview-control" title="下载" aria-label="下载" @click="downloadMedia"><i class="fa-solid fa-download" aria-hidden="true"></i></button>
          <button type="button" class="preview-control" title="关闭" aria-label="关闭预览" @click="$emit('close')"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </div>
      </header>

      <div v-if="currentType === 'image'" class="image-preview-content" @click.stop="toggleChrome">
        <div ref="imageStage" class="preview-image-wrap" :style="swipeStyle" @touchstart="onTouchStart" @touchmove="onTouchMove" @touchend="onTouchEnd" @touchcancel="onTouchEnd" @wheel="onWheel" @dblclick="toggleZoom">
          <img :key="currentUrl + '_' + imageRetryKey" ref="imageEl" :src="resolvedImageUrl" class="preview-image" :alt="currentName" :class="{ 'is-loading': imageLoading || imageFailed, 'is-quarter-turned': rotation % 180 !== 0 }" :style="{ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ') rotate(' + rotation + 'deg)', transition: (isPinching || isDragging) ? 'none' : 'transform var(--duration-normal) var(--ease-decelerate)' }" @load="onImageLoad" @error="onImageError" draggable="false" />
          <div v-if="imageLoading && !imageFailed" class="preview-loading" role="status"><div class="preview-spinner"></div><span>图片加载中…</span></div>
          <div v-if="imageFailed" class="preview-image-failed" role="alert"><i class="fa-regular fa-image" aria-hidden="true"></i><span>图片加载失败</span><button type="button" aria-label="重试图片" @click.stop="retryImage">重试</button></div>
        </div>
      </div>

      <div v-else-if="currentType === 'video'" class="media-preview-content video-preview-wrap" @click.stop="toggleChrome">
        <video :key="currentUrl + '_' + videoRetryKey" ref="videoPlayer" class="preview-video-player" controls autoplay playsinline webkit-playsinline preload="auto" :src="authedUrl" @loadeddata="videoLoading = false" @canplay="videoLoading = false" @waiting="videoLoading = true" @playing="videoLoading = false" @error="onVideoError"></video>
        <!-- 原生播放器把落在 <video> 上的点击全部吞掉（点视频不派发可用的 click），
             所以盖一层透明点击层来切换顶栏，底部 72px 留给播放/进度条 -->
        <div class="preview-video-catcher" @click.stop="toggleChrome"></div>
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

      <template v-if="canSwitch">
        <button class="preview-nav preview-nav--prev" type="button" aria-label="上一个" @click.stop="prev"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
        <button class="preview-nav preview-nav--next" type="button" aria-label="下一个" @click.stop="next"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
      </template>
      <div v-if="currentType === 'image'" class="preview-image-toolbar" @click.stop>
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
    videoSourceType: function() { return getMimeType(this.currentUrl, VIDEO_EXT_MAP) || 'video/mp4'; },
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
      } else {
        this.pausePlayers();
        this.unbindKeys();
      }
    },
    imageUrl: function() {
      if (!this.visible) return;
      this.syncIndexFromUrl();
      this.resetView();
    },
    currentUrl: function() {
      this.pausePlayers();
      this.resetView();
      this.preloadNeighbours();
      // 切到下一张/下一个视频时恢复顶栏，避免沉浸状态被带过去
      this.chromeHidden = false;
    },
    currentType: function() { this.pausePlayers(); this.resetView(); this.chromeHidden = false; }
  },
  mounted: function() {
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', this.updateImageFrame, { passive: true });
    if (this.visible) {
      this.resetView();
      this.syncIndexFromUrl();
      this.bindKeys();
      bindControlledDialog(this, 'preview', true, 'previewDialog', function() { this.$emit('close'); });
    }
  },
  beforeDestroy: function() {
    if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('resize', this.updateImageFrame);
    this.pausePlayers();
    this.unbindKeys();
    releaseControlledDialogs(this);
    if (this._swipeTimer) clearTimeout(this._swipeTimer);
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
      var refs = [this.$refs.videoPlayer, this.$refs.audioPlayer];
      for (var i = 0; i < refs.length; i++) {
        var player = refs[i];
        if (!player) continue;
        try { player.pause(); player.removeAttribute('src'); player.load(); } catch (e) {}
      }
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
      // 换 key 强制重建 video 元素，重新发起请求
      this.videoRetryKey += 1;
      var self = this;
      var url = self.currentUrl;
      this.$nextTick(function() {
        if (!self.visible || self.currentType !== 'video' || self.currentUrl !== url) return;
        var v = self.$refs.videoPlayer;
        if (v) { try { v.load(); var play = v.play(); if (play && play.catch) play.catch(function() {}); } catch (e) {} }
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
    toggleZoom: function() { if (this.scale > 1) this.resetTransform(); else this.scale = 3; },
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
    // 点图片/视频本体切换顶栏显隐（沉浸模式）；滑动切图后浏览器合成的
    // 那次 click 不能当作点击，否则刚切完页顶栏就自己弹回来
    toggleChrome: function() {
      if (this.suppressClick) return;
      this.chromeHidden = !this.chromeHidden;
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
      // 双击放大 / 还原
      if (now - this.lastTapTime < 280) {
        if (this.scale > 1) { this.scale = 1; this.x = 0; this.y = 0; }
        else { this.scale = 3; }
        this.lastTapTime = 0;
        this.swiping = false;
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
          this.suppressClick = true;
        } else if (this.swipeAxis === 'y' && dy > 110) {
          this.$emit('close');
          return;
        } else if (this.swipeAxis === 'x' || this.swipeAxis === 'y') {
          this.suppressClick = true;
        }
        this.swipeX = 0;
        this.swipeY = 0;
        this.swipeAxis = '';
        var self = this;
        this._swipeTimer = setTimeout(function() {
          self.swipeAnim = false;
          self.suppressClick = false;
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
/* 媒体独立使用深色舞台，不能继承浅色页面的图标和玻璃填色。 */
.image-preview-overlay { --text-primary: #fff; --ci-secondary-text: #c7c7cc; --bg-secondary: #1c1c1e; --ci-glass-fill: rgba(28, 28, 30, var(--ci-panel-tint, .6)); position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 10002; display: flex; flex-direction: column; overflow: hidden; background: #000; color: #fff; font-size: 15px; line-height: 24px; }
.image-preview-overlay button { min-width: 44px; min-height: 44px; font: inherit; cursor: pointer; box-sizing: border-box; }
.image-preview-overlay button:focus { outline: 2px solid #fff; outline-offset: -2px; }
.image-preview-overlay button:disabled { opacity: .4; cursor: default; }
/* 顶栏悬浮玻璃层：媒体铺满全屏、图片从后面透出来（iOS 相册语义）。
     不再铺渐变底（用户要求纯黑场无渐变遮罩），按钮组自带光学玻璃，够读。
     点媒体可整栏隐去（chrome-hidden），再点一下恢复。 */
  .preview-toolbar { position: absolute; top: 0; right: 0; left: 0; z-index: 4; display: flex; align-items: center; justify-content: flex-end; flex-shrink: 0; min-height: 64px; padding: calc(8px + env(safe-area-inset-top, 0px)) 16px 8px; box-sizing: border-box; background: none; -webkit-backdrop-filter: none; backdrop-filter: none; transition: opacity var(--duration-normal, .25s) var(--ease-standard, ease); }
  .preview-toolbar.chrome-hidden { opacity: 0; pointer-events: none; }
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
.preview-image-toolbar { position: absolute; bottom: calc(16px + env(safe-area-inset-bottom, 0px)); left: 50%; z-index: 4; transform: translateX(-50%); }
.preview-loading { position: absolute; top: 50%; left: 50%; z-index: 2; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -50%); color: #c7c7cc; font-size: 13px; line-height: 20px; pointer-events: none; }
.preview-loading span { margin-top: 12px; }
.preview-spinner { width: 28px; height: 28px; border: 2px solid rgba(255, 255, 255, .22); border-top-color: #fff; border-radius: 50%; animation: preview-spin .8s linear infinite; }
.preview-image-failed { position: absolute; top: 50%; left: 50%; z-index: 3; display: flex; flex-direction: column; align-items: center; width: calc(100% - 32px); max-width: 400px; padding: 20px; border-radius: var(--ci-radius-group); background: #000; color: #fff; transform: translate(-50%, -50%); text-align: center; box-sizing: border-box; }
.preview-image-failed > i { margin-bottom: 16px; color: #c7c7cc; font-size: 36px; }
.preview-image-failed button { min-height: 44px; margin-top: 16px; padding: 8px 20px; border: 0; border-radius: var(--ci-radius-control); background: #2c2c2e; color: #fff; }
.preview-video-player { display: block; width: 100%; height: 100%; object-fit: contain; background: #000; }
/* 视频点击层：位于播放器之上、底部控制条（72px）之外，只负责切换顶栏；
   失败重试卡的 z-index 3 在它之上，重试按钮仍可点 */
.preview-video-catcher { position: absolute; top: 0; right: 0; bottom: 72px; left: 0; z-index: 2; }
.audio-preview-card { width: 500px; max-width: calc(100% - 48px); color: #fff; text-align: center; }
.audio-preview-icon { margin-bottom: 24px; color: #c7c7cc; font-size: 56px; line-height: 64px; }
.audio-preview-name { margin: 0 0 24px; font-size: 20px; line-height: 28px; font-weight: 600; overflow-wrap: anywhere; }
.preview-audio-player { width: 100%; min-height: 44px; }
.audio-status { color: #c7c7cc; font-size: 13px; }
.audio-failed { position: static; width: 100%; margin-top: 16px; transform: none; }
.preview-nav { position: absolute; top: 50%; z-index: 3; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--ci-radius-control); background: rgba(28, 28, 30, .85); color: #fff; transform: translateY(-50%); }
.preview-nav--prev { left: 12px; }
.preview-nav--next { right: 12px; }
.preview-dragging { cursor: grabbing; }
.media-preview-enter-active, .media-preview-leave-active { transition: transform var(--duration-fast) var(--ease-standard); }
.media-preview-enter, .media-preview-leave-to { transform: translateY(12px); }
@keyframes preview-spin { to { transform: rotate(360deg); } }
@media (max-width: 480px) { .preview-toolbar { padding: calc(8px + env(safe-area-inset-top, 0px)) 12px 8px; } .preview-nav--prev { left: 8px; } .preview-nav--next { right: 8px; } }
@media (max-height: 420px) { .preview-toolbar { min-height: 56px; padding-top: 4px; padding-bottom: 4px; } .image-preview-content { margin-bottom: 60px; } .preview-image-toolbar { bottom: 8px; } .audio-preview-icon { display: none; } .audio-preview-name { margin-bottom: 12px; } }
@media (prefers-reduced-motion: reduce) { .image-preview-overlay *, .media-preview-enter-active, .media-preview-leave-active { animation: none; transition: none; } }
</style>
