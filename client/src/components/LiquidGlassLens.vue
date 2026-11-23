<template>
  <span class="ci-glass-layer" aria-hidden="true">
    <canvas v-show="ready && !gpu" ref="canvas" class="ci-glass-lens" aria-hidden="true"></canvas>
    <canvas v-show="ready && gpu" ref="gpu" class="ci-glass-lens ci-glass-lens-gpu" aria-hidden="true"></canvas>
  </span>
</template>

<script>
import { lensBufferSize, lensSourceRect, lensCoordinate, paintGradient, glassAppearance } from '@/utils/liquid-glass';
import { resolveStaticWallpaper, isVideoWallpaper } from '@/utils/wallpaper-bg';
import { createGlassRenderer } from '@/utils/glass-webgl';

export default {
  name: 'LiquidGlassLens',
  props: {
    source: { type: String, default: 'default' },
    poster: { type: String, default: '' },
    backdrop: { type: String, default: '.desktop' },
    disabled: { type: Boolean, default: false }
  },
  data: function() { return { ready: false, gpu: false }; },
  watch: {
    source: function() { this.loadSource(); },
    poster: function() { this.loadSource(); },
    disabled: function() { this.schedule(); },
    '$store.state.settings.glassTransparency': function() { this.schedule(); },
    '$store.state.settings.theme': function() { this.schedule(); }
  },
  mounted: function() {
    var self = this;
    self._lensDisposed = false;
    self._lensFrame = 0;
    self._lensSequence = 0;
    self._lensDelay = 100;
    self._lensBuffer = document.createElement('canvas');
    self._lensContext = self._lensBuffer.getContext('2d');
    self._lensOutput = self.$refs.canvas.getContext('2d');
    self._lensDirty = true;
    self._gpuLost = function(event) {
      event.preventDefault();
      self.gpu = false;
      if (self._lensGpu) self._lensGpu.dispose();
      self._lensGpu = null;
      self._gpuUnavailable = true;
      self.schedule();
    };
    self.$refs.gpu.addEventListener('webglcontextlost', self._gpuLost);
    self._reducedTransparency = window.matchMedia('(prefers-reduced-transparency: reduce)');
    self._scheduleLens = function() { self.schedule(); };
    if (self._reducedTransparency.addListener) self._reducedTransparency.addListener(self._scheduleLens);
    window.addEventListener('resize', self._scheduleLens, { passive: true });
    document.addEventListener('visibilitychange', self._scheduleLens);
    if (typeof ResizeObserver !== 'undefined') {
      self._lensResize = new ResizeObserver(self._scheduleLens);
      self._lensResize.observe(self.$el.parentElement);
    }
    // DOM 标记发生变化时立即移除折射；滚动/拖拽期间不做重绘。
    self._lensObserver = new MutationObserver(self._scheduleLens);
    self._lensObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-perf', 'data-glass', 'data-scrolling', 'data-dragging', 'data-no-motion', 'data-glass-transparency', 'data-page-moving'] });
    self.loadSource();
    self.$nextTick(function() { self.observeVideo(); });
  },
  beforeDestroy: function() {
    this._lensDisposed = true;
    this._lensSequence++;
    if (this._lensFrame) cancelAnimationFrame(this._lensFrame);
    if (this._lensGpu) this._lensGpu.dispose();
    this.$refs.gpu.removeEventListener('webglcontextlost', this._gpuLost);
    if (this._lensVideoTimer) clearTimeout(this._lensVideoTimer);
    if (this._lensVideo) {
      this._lensVideo.removeEventListener('playing', this._scheduleLens);
      this._lensVideo.removeEventListener('loadeddata', this._scheduleLens);
      this._lensVideo.removeEventListener('seeked', this._scheduleLens);
    }
    if (this._lensResize) this._lensResize.disconnect();
    if (this._lensObserver) this._lensObserver.disconnect();
    if (this._reducedTransparency && this._reducedTransparency.removeListener) this._reducedTransparency.removeListener(this._scheduleLens);
    window.removeEventListener('resize', this._scheduleLens);
    document.removeEventListener('visibilitychange', this._scheduleLens);
    if (this._lensImage) { this._lensImage.onload = null; this._lensImage.onerror = null; }
    this._lensPixels = null;
    this._lensMap = this._lensData = this._lensBuffer = this._lensOutput = this._lensContext = null;
    if (this.$el.parentElement) this.$el.parentElement.removeAttribute('data-lens-ready');
  },
  methods: {
    isFlat: function() {
      var root = document.documentElement;
      return this.disabled || document.hidden || root.getAttribute('data-perf') === 'low' ||
        root.getAttribute('data-page-moving') === 'true' ||
        root.getAttribute('data-glass') === 'flat' ||
        this._reducedTransparency.matches || this.$store.state.settings.glassTransparency === 'fully-tinted';
    },
    loadSource: function() {
      var self = this;
      var sequence = ++self._lensSequence;
      self.ready = false;
      self._lensPixels = null;
      self._lensSource = null;
      self._lensFull = null;
      self._lensFailedVideo = null;
      if (isVideoWallpaper(self.source) && !self._lensGpu && !self._gpuUnavailable) {
        self._lensGpu = createGlassRenderer(self.$refs.gpu);
        self._gpuUnavailable = !self._lensGpu;
      }
      self.$nextTick(function() { self.observeVideo(); });
      if (self.$el.parentElement) self.$el.parentElement.removeAttribute('data-lens-ready');
      var style = resolveStaticWallpaper(isVideoWallpaper(self.source) ? (self.poster || 'default') : self.source);
      var match = /^url\((?:["']?)(.*?)(?:["']?)\)$/.exec(style.backgroundImage || '');
      if (!match) { self._lensGradient = style.background || ''; self.schedule(); return; }
      self._lensGradient = '';
      var image = new Image();
      self._lensImage = image;
      image.crossOrigin = 'anonymous';
      image.onload = function() {
        if (self._lensDisposed || sequence !== self._lensSequence) return;
        self._lensSource = image;
        self.schedule();
      };
      image.onerror = function() { if (!self._lensDisposed && sequence === self._lensSequence) self.hideLens(); };
      image.src = match[1];
    },
    announceLens: function(mode) {
      if (this._lensMode === mode) return;
      this._lensMode = mode;
      this.$emit('status', mode);
    },
    hideLens: function() {
      this.ready = false;
      this.announceLens(this.$store.state.settings.glassTransparency === 'fully-tinted' ? 'opaque' : 'fallback');
      if (this._lensVideoTimer) { clearTimeout(this._lensVideoTimer); this._lensVideoTimer = null; }
      if (this.$el.parentElement) this.$el.parentElement.removeAttribute('data-lens-ready');
    },
    observeVideo: function() {
      var backdrop = document.querySelector(this.backdrop);
      var video = backdrop && isVideoWallpaper(this.source) && backdrop.querySelector('video');
      if (video === this._lensVideo) return;
      if (this._lensVideo) {
        this._lensVideo.removeEventListener('playing', this._scheduleLens);
        this._lensVideo.removeEventListener('loadeddata', this._scheduleLens);
        this._lensVideo.removeEventListener('seeked', this._scheduleLens);
      }
      this._lensVideo = video || null;
      if (!video) return;
      video.addEventListener('playing', this._scheduleLens);
      video.addEventListener('loadeddata', this._scheduleLens);
      video.addEventListener('seeked', this._scheduleLens);
    },
    schedule: function(refresh) {
      var self = this;
      if (refresh !== false) self._lensDirty = true;
      if (self._lensDisposed || self._lensFrame) return;
      self._lensFrame = requestAnimationFrame(function() {
        self._lensFrame = 0;
        if (!self._lensDisposed) self.renderLens();
      });
    },
    renderLens: function() {
      if (this.isFlat()) { this.hideLens(); return; }
      // 手势进行时保留已完成的玻璃帧，只冻结采样，不把材质突然换成纯色。
      var root = document.documentElement;
      if (this.ready && (root.getAttribute('data-scrolling') === '1' || root.getAttribute('data-dragging') === '1')) return;
      var started = performance.now();
      var parent = this.$el.parentElement;
      var backdrop = document.querySelector(this.backdrop);
      if (!parent || !backdrop || !parent.offsetWidth || !backdrop.offsetWidth) { this.hideLens(); return; }
      // 只采样当前可见玻璃的像素；视频限频，后台/低端/滚动期间完全停止。
      var videoElement = isVideoWallpaper(this.source) && backdrop.querySelector('video');
      var video = videoElement && videoElement.readyState >= 2 ? videoElement : null;
      if (video && video === this._lensFailedVideo) { this.hideLens(); return; }
      var image = video || this._lensSource;
      if (!image && !this._lensGradient) { this.hideLens(); return; }
      var width = Math.max(1, Math.round(backdrop.clientWidth));
      var height = Math.max(1, Math.round(backdrop.clientHeight));
      var bounds = parent.getBoundingClientRect();
      var base = backdrop.getBoundingClientRect();
      var zoom = base.width / backdrop.offsetWidth;
      var offsetX = (bounds.left - base.left) / zoom + parent.clientLeft;
      var offsetY = (bounds.top - base.top) / zoom + parent.clientTop;
      if (this._lensDirty || !this._lensAppearance) {
        var appearanceClarity = parseFloat(getComputedStyle(parent).getPropertyValue('--ios27-glass-transparency'));
        if (!isFinite(appearanceClarity)) appearanceClarity = 0.5;
        var app = document.getElementById('app');
        this._lensAppearance = glassAppearance(appearanceClarity, app && app.getAttribute('data-theme') === 'dark');
        this._lensAppearance.dark = !!(app && app.getAttribute('data-theme') === 'dark');
        this._lensDirty = false;
      }
      if (video && this._lensGpu) {
        try {
          var gpuCanvas = this.$refs.gpu;
          var gpuSize = lensBufferSize(parent.clientWidth, parent.clientHeight, false);
          if (gpuCanvas.width !== gpuSize.width) gpuCanvas.width = gpuSize.width;
          if (gpuCanvas.height !== gpuSize.height) gpuCanvas.height = gpuSize.height;
          var crop = lensSourceRect(video.videoWidth, video.videoHeight, width, height, offsetX, offsetY, parent.clientWidth, parent.clientHeight);
          if (this._lensGpu.draw(video, crop, parent.clientWidth, parent.clientHeight, this._lensAppearance.clarity, this._lensAppearance.dark)) {
            this.gpu = this.ready = true;
            this.announceLens('webgl');
            if (parent.getAttribute('data-lens-ready') !== 'true') parent.setAttribute('data-lens-ready', 'true');
            this.scheduleVideo(video, started);
            return;
          }
          // GL 错误码不一定抛异常；draw=false 同样释放 GPU 并回退。
          this._lensGpu.dispose();
          this._lensGpu = null;
          this._gpuUnavailable = true;
        } catch (e) { this._lensGpu.dispose(); this._lensGpu = null; this._gpuUnavailable = true; }
      }
      this.gpu = false;
      var buffer = this._lensBuffer;
      var context = this._lensContext;
      if (!buffer || !context || !this._lensOutput) return;
      var size = lensBufferSize(parent.clientWidth, parent.clientHeight, !!video);
      var canvas = this.$refs.canvas;
      if (buffer.width !== size.width || buffer.height !== size.height) {
        buffer.width = canvas.width = size.width;
        buffer.height = canvas.height = size.height;
        this._lensData = this._lensOutput.createImageData(size.width, size.height);
      }
      if (!this._lensData) this._lensData = this._lensOutput.createImageData(size.width, size.height);
      try {
        context.clearRect(0, 0, size.width, size.height);
        if (this._lensGradient && !video) {
          var scale = Math.min(1, 960 / width);
          var full = this._lensFull;
          if (!full || full.width !== Math.round(width * scale) || full.height !== Math.round(height * scale)) {
            full = this._lensFull = document.createElement('canvas');
            full.width = Math.round(width * scale);
            full.height = Math.round(height * scale);
            paintGradient(full.getContext('2d'), this._lensGradient, full.width, full.height);
          }
          context.drawImage(full, offsetX * scale, offsetY * scale, parent.clientWidth * scale, parent.clientHeight * scale, 0, 0, buffer.width, buffer.height);
        }
        else {
          var imageWidth = image.videoWidth || image.naturalWidth;
          var imageHeight = image.videoHeight || image.naturalHeight;
          var geometry = lensSourceRect(imageWidth, imageHeight, width, height, offsetX, offsetY, parent.clientWidth, parent.clientHeight);
          if (!geometry) return;
          var scaleX = buffer.width / geometry.width;
          var scaleY = buffer.height / geometry.height;
          context.drawImage(image, -geometry.x * scaleX, -geometry.y * scaleY, imageWidth * scaleX, imageHeight * scaleY);
        }
        var pixels = context.getImageData(0, 0, buffer.width, buffer.height).data;
        // Dock 只绘制可见玻璃面积，不复制整个文档，更不会折射前景图标。
        var output = this._lensOutput;
        var data = this._lensData;
        var clarity = this._lensAppearance.clarity;
        var dark = this._lensAppearance.dark;
        var tint = this._lensAppearance.tint;
        var tintColor = this._lensAppearance.tintColor;
        var mapKey = canvas.width + ':' + canvas.height + ':' + clarity;
        if (this._lensMapKey !== mapKey) {
          this._lensMapKey = mapKey;
          this._lensMap = new Int32Array(canvas.width * canvas.height);
          for (var y = 0; y < canvas.height; y++) {
            for (var x = 0; x < canvas.width; x++) {
              var point = lensCoordinate(x, y, canvas.width, canvas.height, clarity, size.width / parent.clientWidth);
              var sx = Math.max(0, Math.min(buffer.width - 1, Math.round(point.x)));
              var sy = Math.max(0, Math.min(buffer.height - 1, Math.round(point.y)));
              this._lensMap[y * canvas.width + x] = (sy * buffer.width + sx) * 4;
            }
          }
        }
        for (var pixel = 0; pixel < this._lensMap.length; pixel++) {
          var from = this._lensMap[pixel];
          var to = pixel * 4;
          for (var channel = 0; channel < 3; channel++) data.data[to + channel] = pixels[from + channel] * (1 - tint) + tintColor * tint;
          data.data[to + 3] = 255;
        }
        output.putImageData(data, 0, 0);
        this.ready = true;
        this.announceLens('canvas');
        if (parent.getAttribute('data-lens-ready') !== 'true') parent.setAttribute('data-lens-ready', 'true');
        this.scheduleVideo(video, started);
      } catch (error) {
        // 跨域未开放 CORS 时保留 CSS 玻璃，不污染/截取跨域画面。
        if (video) this._lensFailedVideo = video;
        this._lensBuffer = document.createElement('canvas');
        this._lensContext = this._lensBuffer.getContext('2d');
        this.hideLens();
      }
    },
    scheduleVideo: function(video, started) {
      if (!video || video.paused || this._lensVideoTimer) return;
      var cost = performance.now() - started;
      var minimum = this.gpu ? 33 : 100;
      if (cost > 6) this._lensDelay = Math.min(250, this._lensDelay + 30);
      else if (cost < 3) this._lensDelay = Math.max(minimum, this._lensDelay - 15);
      var self = this;
      self._lensVideoTimer = setTimeout(function() { self._lensVideoTimer = null; self.schedule(false); }, self._lensDelay);
    }
  }
};
</script>

<style scoped>
.ci-glass-layer, .ci-glass-lens {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  border-radius: var(--radius-pill, 9999px);
  pointer-events: none;
  z-index: -1;
}
.ci-glass-layer { display: block; }
.ci-glass-lens { z-index: 0; }
</style>
