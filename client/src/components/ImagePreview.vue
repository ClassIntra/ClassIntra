<template>
  <transition name="fade">
    <div
      v-if="visible"
      class="image-preview-overlay"
      :class="{ 'preview-dragging': swiping || isDragging || isPinching }"
      @click="onOverlayClick"
      @contextmenu.prevent
    >
      <!-- 图片：双指缩放 / 双击放大 / 单指平移 / 左右切换 / 下滑关闭 -->
      <div v-if="currentType === 'image'" class="image-preview-content" @click.stop>
        <div
          class="preview-image-wrap"
          :style="swipeStyle"
          @touchstart="onTouchStart"
          @touchmove="onTouchMove"
          @touchend="onTouchEnd"
          @touchcancel="onTouchEnd"
          @wheel="onWheel"
        >
          <img
            :key="currentUrl"
            ref="imageEl"
            :src="resolvedImageUrl"
            class="preview-image"
            :class="{ 'is-loading': imageLoading }"
            :style="{ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')', transition: (isPinching || isDragging) ? 'none' : 'transform var(--duration-normal) var(--ease-decelerate)' }"
            @load="onImageLoad"
            @error="onImageError"
            draggable="false"
          />
          <!-- 打开预览到图片解码完成之间不再是一片黑：给一个确定的加载指示 -->
          <div v-if="imageLoading && !imageFailed" class="preview-loading">
            <div class="preview-spinner"></div>
            <span>加载中…</span>
          </div>
          <div v-if="imageFailed" class="preview-image-failed">
            <i class="fa-regular fa-image"></i>
            <span>图片加载失败</span>
            <button type="button" @click.stop="retryImage">点一下重试</button>
          </div>
        </div>
      </div>

      <!-- 视频：原生 video 全屏播放（Chrome 80 兼容） -->
      <div v-else-if="currentType === 'video'" class="media-preview-content video-preview-wrap" @click.stop>
        <video
          :key="currentUrl + '_' + videoRetryKey"
          ref="videoPlayer"
          class="preview-video-player"
          controls
          autoplay
          playsinline
          webkit-playsinline
          preload="auto"
          :src="currentUrl"
          @loadeddata="videoLoading = false"
          @canplay="videoLoading = false"
          @waiting="videoLoading = true"
          @playing="videoLoading = false"
          @error="onVideoError"
        ></video>
        <div v-if="videoLoading && !videoFailed" class="preview-loading preview-loading--video">
          <div class="preview-spinner"></div>
          <span>视频加载中…</span>
        </div>
        <div v-if="videoFailed" class="preview-image-failed preview-video-failed">
          <i class="fa-solid fa-film"></i>
          <span>视频加载失败</span>
          <button type="button" @click.stop="retryVideo">点一下重试</button>
        </div>
      </div>

      <!-- 音频 -->
      <div v-else-if="currentType === 'audio'" class="media-preview-content audio-preview-wrap" @click.stop>
        <div class="audio-preview-card">
          <div class="audio-preview-icon"><i class="fa-solid fa-music"></i></div>
          <audio :key="currentUrl" ref="audioPlayer" class="preview-audio-player" controls autoplay :src="currentUrl"></audio>
        </div>
      </div>

      <!-- 多图/多媒体：左右切换 + 位置指示（按钮常驻，触摸也支持滑动） -->
      <template v-if="canSwitch">
        <button class="preview-nav preview-nav--prev" type="button" aria-label="上一个" @click.stop="prev">
          <i class="fa-solid fa-chevron-left"></i>
        </button>
        <button class="preview-nav preview-nav--next" type="button" aria-label="下一个" @click.stop="next">
          <i class="fa-solid fa-chevron-right"></i>
        </button>
        <div class="preview-counter">{{ index + 1 }} / {{ items.length }}</div>
      </template>

      <!-- 操作按钮 -->
      <button v-if="showSave" class="preview-action-btn preview-save-btn" type="button" title="转存到云盘" @click.stop="saveToCloud">
        <i class="fa-solid fa-cloud-arrow-up"></i>
      </button>
      <button class="preview-action-btn preview-close-btn" type="button" title="关闭" @click.stop="$emit('close')">
        <i class="fa-solid fa-xmark"></i>
      </button>

      <div class="preview-hint" v-if="currentType === 'image' && scale === 1">
        {{ canSwitch ? '左右滑动切换 · 下滑关闭 · 双击放大' : '双指缩放 · 双击放大 · 点击关闭' }}
      </div>
    </div>
  </transition>
</template>

<script>
import api from '@/utils/api';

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
    showSave: { type: Boolean, default: true },
    // 同一次浏览里的全部媒体（聊天里连着发的图/视频）。
    // 不传就退化成单张，行为与旧版完全一致（社区页仍走单张）。
    mediaList: { type: Array, default: null }
  },
  data: function() {
    return {
      scale: 1, x: 0, y: 0,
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
      index: 0,
      // 滑动切图 / 下滑关闭
      swiping: false,
      swipeAxis: '',
      swipeStartX: 0,
      swipeStartY: 0,
      swipeX: 0,
      swipeY: 0,
      swipeAnim: false,
      suppressClick: false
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
          out.push({ url: url, type: (typeof it === 'string' ? 'image' : (it.type || 'image')) });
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
    currentType: function() {
      return this.current.type || 'image';
    },
    // 重试时换 src 才会真正重新发起请求（原实现只有 @load，失败是白屏）
    resolvedImageUrl: function() {
      var url = this.currentUrl;
      if (!url) return '';
      if (!this.imageRetryKey) return url;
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
      if (val) {
        this.resetView();
        this.syncIndexFromUrl();
        this.bindKeys();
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
      this.resetView();
      this.preloadNeighbours();
    }
  },
  mounted: function() {
    if (this.visible) this.bindKeys();
  },
  beforeDestroy: function() {
    this.pausePlayers();
    this.unbindKeys();
  },
  methods: {
    resetView: function() {
      this.scale = 1; this.x = 0; this.y = 0;
      this.isPinching = false; this.isDragging = false;
      this.lastTapTime = 0;
      this.imageFailed = false; this.imageRetryKey = 0;
      this.imageLoading = true;
      this.videoLoading = true; this.videoFailed = false; this.videoRetryKey = 0;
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
      if (this.$refs.videoPlayer) { try { this.$refs.videoPlayer.pause(); } catch (e) {} }
      if (this.$refs.audioPlayer) { try { this.$refs.audioPlayer.pause(); } catch (e) {} }
    },
    // ---- 键盘：Esc 关闭、左右切换（桌面端）----
    bindKeys: function() {
      if (this._keysBound) return;
      this._keysBound = true;
      var self = this;
      this._onKey = function(e) {
        if (!self.visible) return;
        if (e.key === 'Escape' || e.keyCode === 27) {
          e.preventDefault();
          self.$emit('close');
        } else if (e.key === 'ArrowLeft' || e.keyCode === 37) {
          if (self.canSwitch) { e.preventDefault(); self.prev(); }
        } else if (e.key === 'ArrowRight' || e.keyCode === 39) {
          if (self.canSwitch) { e.preventDefault(); self.next(); }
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
      this.index = (this.index - 1 + this.items.length) % this.items.length;
    },
    next: function() {
      if (!this.canSwitch) return;
      this.index = (this.index + 1) % this.items.length;
    },
    // 提前把相邻的图片下好，切过去就不用等
    preloadNeighbours: function() {
      if (!this.canSwitch) return;
      var i = this.index;
      var list = [this.items[(i + 1) % this.items.length], this.items[(i - 1 + this.items.length) % this.items.length]];
      for (var k = 0; k < list.length; k++) {
        if (list[k] && list[k].type === 'image' && list[k].url) {
          try { var im = new Image(); im.src = list[k].url; } catch (e) {}
        }
      }
    },
    // ---- 加载 / 失败 ----
    onImageError: function() {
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
      this.$nextTick(function() {
        var v = self.$refs.videoPlayer;
        if (v) { try { v.load(); v.play(); } catch (e) {} }
      });
    },
    onImageLoad: function(e) {
      this.imageLoading = false;
      var img = e.target; var nw = img.naturalWidth; var nh = img.naturalHeight;
      if (!nw || !nh) return;
      var screenW = window.innerWidth, screenH = window.innerHeight;
      var maxW = screenW * 0.95, maxH = screenH * 0.95;
      var imgRatio = nw / nh;
      var containW, containH;
      if (maxW / maxH > imgRatio) { containH = maxH; containW = maxH * imgRatio; }
      else { containW = maxW; containH = maxW / imgRatio; }
      if (containW < screenW * 0.6) {
        var targetScale = Math.max(1, Math.min(8, maxW / containW));
        this.scale = targetScale;
        var scaledH = containH * targetScale;
        if (scaledH > screenH) { this.y = (scaledH - screenH) / 2; }
      }
    },
    onOverlayClick: function() {
      if (this.suppressClick) return;
      if (this.currentType !== 'image') { this.$emit('close'); return; }
      if (this.scale === 1) { this.$emit('close'); }
      else { this.scale = 1; this.x = 0; this.y = 0; }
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
        setTimeout(function() {
          self.swipeAnim = false;
          self.suppressClick = false;
        }, 320);
      }
    },
    // 放大后拖动不许把图片拖出屏幕：按图片实际显示尺寸算最大偏移
    clampPan: function() {
      var img = this.$refs.imageEl;
      if (!img) return;
      var dispW = img.clientWidth * this.scale;
      var dispH = img.clientHeight * this.scale;
      var maxX = Math.max(0, (dispW - window.innerWidth) / 2);
      var maxY = Math.max(0, (dispH - window.innerHeight) / 2);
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
.image-preview-overlay {
  position: fixed; top: 0; left: 0; right: 0; bottom: 0;
  background: rgba(0, 0, 0, 0.92);
  display: flex; align-items: center; justify-content: center;
  z-index: 10002;
  touch-action: none;
}
.image-preview-overlay.preview-dragging { cursor: grabbing; }
.image-preview-content {
  position: relative; width: 100vw; height: 100vh;
  display: flex; align-items: center; justify-content: center;
  overflow: hidden;
}
.preview-image-wrap {
  position: relative;
  display: flex; align-items: center; justify-content: center;
  width: 100%; height: 100%;
  -webkit-user-select: none; user-select: none;
  -webkit-tap-highlight-color: transparent;
}
.preview-image {
  max-width: 95vw; max-height: 95vh;
  object-fit: contain; transform-origin: center center;
  pointer-events: none;
  -webkit-user-select: none; user-select: none;
  -webkit-tap-highlight-color: transparent;
  opacity: 1;
  transition: opacity var(--duration-fast) var(--ease-standard);
}
/* 解码完成前先隐身，避免「半张图」闪一下 */
.preview-image.is-loading { opacity: 0; }

/* 加载指示：图片/视频共用 */
.preview-loading {
  position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
  display: flex; flex-direction: column; align-items: center;
  color: rgba(255, 255, 255, 0.72); font-size: 13px;
  pointer-events: none;
}
.preview-loading span { margin-top: 10px; }
.preview-loading--video { z-index: 3; }
.preview-spinner {
  width: 28px; height: 28px; border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.22);
  border-top-color: rgba(255, 255, 255, 0.85);
  animation: preview-spin 0.8s linear infinite;
}
@keyframes preview-spin { to { transform: rotate(360deg); } }

.preview-hint {
  position: absolute; bottom: calc(24px + env(safe-area-inset-bottom, 0px)); left: 50%; transform: translateX(-50%);
  color: rgba(255,255,255,0.55); font-size: 12px;
  pointer-events: none; white-space: nowrap;
  -webkit-user-select: none; user-select: none;
}
.media-preview-content {
  width: 100vw; height: 100vh;
  display: flex; align-items: center; justify-content: center;
}
.video-preview-wrap { max-width: 100vw; max-height: 100vh; position: relative; }
.preview-video-player { width: 100%; height: 100%; object-fit: contain; background: #000; }
.audio-preview-wrap { width: 100%; display: flex; align-items: center; justify-content: center; }
.audio-preview-card { text-align: center; width: 300px; max-width: 90vw; }
.audio-preview-icon { font-size: 48px; color: rgba(255,255,255,0.6); margin-bottom: 20px; }
.preview-audio-player { width: 100% !important; }

/* 左右切换 */
.preview-nav {
  position: absolute; top: 50%; transform: translateY(-50%);
  width: 44px; height: 44px; border-radius: 50%;
  border: none; cursor: pointer;
  background: rgba(255, 255, 255, 0.16); color: #fff;
  display: flex; align-items: center; justify-content: center;
  font-size: 16px; z-index: 12;
  -webkit-tap-highlight-color: transparent;
  transition: background var(--duration-fast) var(--ease-standard);
}
.preview-nav:hover { background: rgba(255, 255, 255, 0.28); }
.preview-nav:active { background: rgba(255, 255, 255, 0.4); }
.preview-nav--prev { left: 14px; }
.preview-nav--next { right: 14px; }
.preview-counter {
  position: absolute; left: 50%; transform: translateX(-50%);
  top: 18px; z-index: 12;
  padding: 3px 10px; border-radius: var(--radius-pill);
  background: rgba(0, 0, 0, 0.45);
  color: rgba(255, 255, 255, 0.9); font-size: 12px;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.preview-action-btn {
  position: absolute; top: calc(16px + env(safe-area-inset-top, 0px)); width: 40px; height: 40px;
  border: none; border-radius: 50%; background: rgba(255,255,255,0.2); color: #fff;
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
  z-index: 14; -webkit-tap-highlight-color: transparent;
}
.preview-action-btn:active { background: rgba(255,255,255,0.35); transform: scale(0.94); }
.preview-close-btn { right: 16px; }
.preview-save-btn { right: 64px; }

/* 图片加载失败不再是一片白屏：给明确原因 + 一键重试 */
.preview-image-failed {
  position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
  display: flex; flex-direction: column; align-items: center;
  color: rgba(255,255,255,.85); font-size: 14px; text-align: center;
  pointer-events: auto; z-index: 3;
}
.preview-image-failed i { font-size: 40px; margin-bottom: 12px; opacity: .6; }
.preview-image-failed button {
  margin-top: 14px; min-height: 44px; padding: 0 18px;
  border: none; border-radius: 10px; cursor: pointer;
  background: rgba(255,255,255,.2); color: #fff; font-size: 14px;
}
</style>
