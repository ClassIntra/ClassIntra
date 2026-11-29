<template>
  <div class="island-body">
    <!-- Compact 模式：精简显示视频标题和播放状态 -->
    <div v-if="mode === 'compact'" class="compact-content">
      <span class="compact-icon" :class="{ 'compact-icon-pulse': isPlaying }">
        <i :class="isPlaying ? 'fa-solid fa-play' : 'fa-solid fa-pause'" aria-hidden="true"></i>
      </span>
      <span class="compact-text">{{ displayTitle }}</span>
    </div>

    <!-- Expanded 模式：展开视频控制面板 -->
    <div v-else class="video-expanded">
      <div class="panel-head">
        <span class="panel-title">正在播放</span>
        <button type="button" class="panel-close" @click.stop="$emit('cancel')" aria-label="收起视频">
          <i class="fa-solid fa-xmark" aria-hidden="true"></i>
        </button>
      </div>
      <div class="video-info">
        <div class="video-thumb" :style="thumbStyle">
          <i v-if="!videoData.pic" class="fa-solid fa-video video-thumb-placeholder"></i>
          <div class="video-thumb-overlay">
            <button type="button" class="video-play-btn" :aria-label="isPlaying ? '暂停' : '播放'" @click.stop="$emit('toggle-play')">
              <i :class="isPlaying ? 'fa-solid fa-pause' : 'fa-solid fa-play'" aria-hidden="true"></i>
            </button>
          </div>
        </div>
        <div class="video-meta">
          <div class="video-title" :title="videoData.title">{{ videoData.title || 'CampusBili 视频' }}</div>
          <div v-if="videoData.owner" class="video-owner">
            <i class="fa-solid fa-user"></i>
            <span>{{ videoData.owner }}</span>
          </div>
        </div>
      </div>
      <!-- 进度条 -->
      <div class="video-progress" role="slider" tabindex="0" aria-label="视频播放进度" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="progressPercent" :aria-valuetext="formattedTime + ' / ' + formattedDuration" @click.stop="onSeek" @keydown="onSeekKeydown">
        <div class="video-progress-bar" :style="{ transform: 'scaleX(' + (progressPercent / 100) + ')' }"></div>
      </div>
      <div class="video-time">
        <span>{{ formattedTime }}</span>
        <span>{{ formattedDuration }}</span>
      </div>
    </div>
  </div>
</template>

<script>
export default {
  name: 'IslandVideoPanel',
  props: {
    mode: { type: String, default: 'compact' },
    videoData: { type: Object, default: function() { return {}; } }
  },
  computed: {
    isPlaying: function() {
      return !!(this.videoData && this.videoData.isPlaying);
    },
    displayTitle: function() {
      var title = (this.videoData && this.videoData.title) || '';
      if (title.length > 20) return title.substring(0, 20) + '...';
      return title || 'CampusBili 视频';
    },
    thumbStyle: function() {
      var pic = this.videoData && this.videoData.pic;
      if (!pic) return {};
      return {
        backgroundImage: 'url(' + pic + ')',
        backgroundSize: 'cover',
        backgroundPosition: 'center'
      };
    },
    progressPercent: function() {
      var d = (this.videoData && this.videoData.duration) || 0;
      var t = (this.videoData && this.videoData.currentTime) || 0;
      return d > 0 ? Math.min(100, (t / d) * 100) : 0;
    },
    formattedTime: function() {
      var t = (this.videoData && this.videoData.currentTime) || 0;
      return this._formatTime(t);
    },
    formattedDuration: function() {
      var d = (this.videoData && this.videoData.duration) || 0;
      return this._formatTime(d);
    }
  },
  methods: {
    _formatTime: function(s) {
      var m = Math.floor(s / 60);
      var sec = Math.floor(s % 60);
      return m + ':' + (sec < 10 ? '0' : '') + sec;
    },
    onSeek: function(e) {
      var rect = e.currentTarget.getBoundingClientRect();
      var ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      var d = (this.videoData && this.videoData.duration) || 0;
      if (d > 0) {
        this.$emit('seek', ratio * d);
      }
    },
    onSeekKeydown: function(e) {
      var value = this.progressPercent;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') value += 5;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') value -= 5;
      else if (e.key === 'Home') value = 0;
      else if (e.key === 'End') value = 100;
      else return;
      e.preventDefault();
      e.stopPropagation();
      var duration = (this.videoData && this.videoData.duration) || 0;
      if (duration > 0) this.$emit('seek', Math.max(0, Math.min(100, value)) / 100 * duration);
    }
  }
};
</script>

<style scoped>
.compact-content { display: flex; align-items: center; min-width: 0; height: 44px; }
.compact-icon { display: flex; align-items: center; flex-shrink: 0; margin-right: 8px; font-size: 13px; color: var(--island-black-text, #f5f5f7); }
.compact-icon-pulse { animation: pulse-play 1.5s var(--ease-standard) infinite; }
@keyframes pulse-play {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.7; }
}
.compact-text { min-width: 0; font-size: 13px; line-height: 20px; color: var(--island-black-text, #f5f5f7); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.video-expanded { min-width: 0; }
.panel-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; padding-left: 12px; }
.panel-title { font-size: 13px; font-weight: 600; line-height: 20px; color: var(--island-black-secondary, #b8b8bf); }
.panel-close {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border: none;
  border-radius: var(--island-black-pill, 9999px);
  background: transparent;
  color: var(--island-black-secondary, #b8b8bf);
  font-size: 16px;
  cursor: pointer;
}
.video-info { display: flex; align-items: center; padding: 0 4px; }
.video-thumb { position: relative; display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 88px; height: 56px; margin-right: 12px; border-radius: var(--radius-md); background: var(--island-black-control, #121214); overflow: hidden; }
.video-thumb-placeholder { font-size: 20px; color: var(--island-black-secondary, #b8b8bf); }
.video-thumb-overlay { position: absolute; top: 0; right: 0; bottom: 0; left: 0; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.3); }
.video-play-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border: 1px solid var(--island-black-secondary, #b8b8bf);
  border-radius: var(--island-black-pill, 9999px);
  background: var(--island-black-bg, #000000);
  color: var(--island-black-text, #f5f5f7);
  font-size: 16px;
  cursor: pointer;
}
.video-meta { flex: 1; min-width: 0; }
.video-title { font-size: 14px; font-weight: 600; line-height: 20px; color: var(--island-black-text, #f5f5f7); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.video-owner { display: flex; align-items: center; margin-top: 4px; font-size: 12px; line-height: 18px; color: var(--island-black-secondary, #b8b8bf); }
.video-owner i { margin-right: 6px; flex-shrink: 0; }
.video-owner span { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* 四像素视觉轨道与四十四像素触控区分离，不缩小实际命中范围。 */
.video-progress { position: relative; min-height: 44px; margin-top: 4px; border-radius: var(--radius-sm); cursor: pointer; }
.video-progress::before { content: ''; position: absolute; top: 20px; left: 0; right: 0; height: 4px; border-radius: var(--island-black-pill, 9999px); background: var(--island-black-line, #303034); }
.video-progress-bar { position: absolute; top: 20px; left: 0; width: 100%; height: 4px; border-radius: var(--island-black-pill, 9999px); background: var(--island-black-text, #f5f5f7); transform: scaleX(0); transform-origin: left center; transition: transform var(--duration-fast) var(--ease-standard); }
.video-time { display: flex; justify-content: space-between; font-size: 11px; line-height: 18px; font-variant-numeric: tabular-nums; color: var(--island-black-secondary, #b8b8bf); }
.panel-close:hover,
.video-play-btn:hover { background: var(--island-black-hover, #202023); }
.panel-close:active,
.video-play-btn:active { background: var(--island-black-pressed, #2a2a2e); }
.panel-close:focus,
.video-play-btn:focus,
.video-progress:focus { outline: 2px solid var(--island-black-text, #f5f5f7); outline-offset: -3px; }
@media (prefers-reduced-motion: reduce) {
  .compact-icon-pulse { animation: none !important; }
  .video-progress-bar { transition: none !important; }
}
</style>
