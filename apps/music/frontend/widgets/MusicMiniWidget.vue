<template>
  <div class="music-mini-widget">
    <!-- 空态：未在播放 -->
    <div v-if="!currentSong" class="mm-state" role="status">
      <i class="fa-solid fa-music" aria-hidden="true"></i>
      <span>打开音乐应用选首歌</span>
    </div>
    <!-- 播控 -->
    <div v-else class="mm-content" :class="{ 'mm-content--wide': isWide }">
      <img
        v-if="currentSong.coverUrl"
        class="mm-cover"
        :src="currentSong.coverUrl"
        :alt="currentSong.title"
        draggable="false"
      />
      <i v-else class="fa-solid fa-compact-disc mm-cover mm-cover--ph"></i>
      <div class="mm-info">
        <div class="mm-title">{{ currentSong.title }}</div>
        <div class="mm-artist">{{ currentSong.artist || '未知歌手' }}</div>
        <div class="mm-progress" role="progressbar" aria-label="播放进度" :aria-valuenow="Math.round(progressPercent)" aria-valuemin="0" aria-valuemax="100">
          <div class="mm-progress-fill" :style="{ transform: 'scaleX(' + progressPercent / 100 + ')' }"></div>
        </div>
      </div>
      <div class="mm-controls">
        <button type="button" class="mm-btn" aria-label="上一首" @click.stop="doPrev">
          <i class="fa-solid fa-backward-step"></i>
        </button>
        <button type="button" class="mm-btn mm-btn--main" :aria-label="isPlaying ? '暂停' : '播放'" :aria-pressed="isPlaying ? 'true' : 'false'" @click.stop="doToggle">
          <i class="fa-solid" :class="isPlaying ? 'fa-pause' : 'fa-play'"></i>
        </button>
        <button type="button" class="mm-btn" aria-label="下一首" @click.stop="doNext">
          <i class="fa-solid fa-forward-step"></i>
        </button>
      </div>
    </div>
  </div>
</template>

<script>
// 音乐播控小组件：直接读写全局播放态（audio-manager 单例持久于音乐应用生命周期之外）
export default {
  name: 'MusicMiniWidget',
  props: {
    config: {
      type: Object,
      default: function() { return {}; }
    },
    refreshKey: {
      type: Number,
      default: 0
    }
  },
  data: function() {
    return {
      isWide: false
    };
  },
  computed: {
    currentSong: function() {
      return this.$store.state.music.currentSong;
    },
    isPlaying: function() {
      return this.$store.state.music.isPlaying;
    },
    progressPercent: function() {
      return this.$store.getters['music/progressPercent'];
    }
  },
  mounted: function() {
    var self = this;
    if (typeof ResizeObserver !== 'undefined' && self.$el) {
      self._ro = new ResizeObserver(function(entries) {
        var w = entries && entries[0] ? entries[0].contentRect.width : 0;
        self.isWide = w >= 320;
      });
      self._ro.observe(self.$el);
    }
  },
  beforeDestroy: function() {
    if (this._ro) {
      this._ro.disconnect();
      this._ro = null;
    }
  },
  methods: {
    doToggle: function() {
      if (!this.currentSong) return;
      this.$store.dispatch('music/toggle');
    },
    doPrev: function() {
      if (!this.currentSong) return;
      this.$store.dispatch('music/prev');
    },
    doNext: function() {
      if (!this.currentSong) return;
      this.$store.dispatch('music/next');
    }
  }
};
</script>

<style scoped>
.music-mini-widget {
  height: 100%;
  box-sizing: border-box;
  border-radius: var(--ci-radius-group, 20px);
  overflow: hidden;
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  color: var(--text-primary);
  box-shadow: 0 3px 12px rgba(24, 32, 48, 0.06);
}

.mm-state {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 12px;
  box-sizing: border-box;
  color: var(--ci-secondary-text);
  font-size: 13px;
  line-height: 20px;
  text-align: center;
}
.mm-state i { font-size: 26px; color: var(--ci-link-text); margin-bottom: 8px; }

/* 紧凑组件分为信息行和播控行，44px 触控不挤压歌曲名。 */
.mm-content {
  height: 100%;
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr);
  grid-template-rows: minmax(48px, 1fr) 44px;
  align-items: center;
  padding: 10px 12px;
  box-sizing: border-box;
  overflow: hidden;
}
.mm-cover {
  width: 48px;
  height: 48px;
  border-radius: var(--ci-radius-row, 12px);
  object-fit: cover;
}
.mm-cover--ph {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  color: var(--ci-link-text);
  background: var(--ci-sidebar-selected);
}
.mm-info { min-width: 0; padding-left: 10px; }
.mm-title {
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mm-artist {
  margin-top: 2px;
  font-size: 13px;
  line-height: 18px;
  color: var(--ci-secondary-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mm-progress {
  height: 3px;
  margin-top: 7px;
  border-radius: var(--ci-radius-control, 999px);
  background: var(--ci-divider);
  overflow: hidden;
}
.mm-progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--ci-action-fill);
  transform-origin: left center;
  transition: transform 0.2s ease-out;
}
.mm-controls {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: center;
}
.mm-controls > * + * { margin-left: 8px; }
.mm-btn {
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  padding: 0;
  border-radius: var(--ci-radius-control, 999px);
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 16px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  -webkit-tap-highlight-color: transparent;
  transition: transform 0.18s ease-out, opacity 0.18s ease-out;
}
.mm-btn:active { transform: scale(0.94); background: var(--ci-sidebar-selected); }
.mm-btn:focus { outline: 2px solid var(--ci-link-text); outline-offset: -2px; }
.mm-btn--main { background: var(--ci-action-fill); color: #fff; }
.mm-btn--main:active { background: var(--ci-action-fill); opacity: 0.8; }

/* 加宽组件保持一行，封面和播控使用同一组系统尺寸。 */
.mm-content--wide {
  grid-template-columns: 56px minmax(0, 1fr) auto;
  grid-template-rows: 1fr;
}
.mm-content--wide .mm-cover { width: 56px; height: 56px; }
.mm-content--wide .mm-controls { grid-column: auto; margin-left: 8px; }
.mm-content--wide .mm-controls > * + * { margin-left: 0; }
@media (prefers-reduced-motion: reduce) {
  .mm-btn, .mm-progress-fill { transition: none; }
}
</style>
