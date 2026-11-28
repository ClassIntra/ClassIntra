<template>
  <div v-if="mode === 'compact'" class="island-body">
    <div class="music-compact-content">
      <div class="music-compact-cover">
        <img v-if="song && song.coverUrl" :src="song.coverUrl" alt="" />
        <div v-else class="music-compact-cover-placeholder"><i class="fa-solid fa-music"></i></div>
      </div>
      <div class="music-compact-title" v-if="song">
        <span class="music-compact-title-text">{{ song.title }}</span>
      </div>
      <div class="music-compact-state" aria-hidden="true">
      <div v-if="isPlaying" class="music-compact-wave">
        <span v-for="i in 3" :key="i" class="wave-bar" :class="{ 'wave-playing': isPlaying }" :style="{ animationDelay: ((i - 1) * 0.15) + 's' }"></span>
      </div>
      <div class="music-compact-indicator" v-else>
        <i class="fa-solid fa-pause" aria-hidden="true"></i>
      </div>
      </div>
    </div>
  </div>

  <div v-else class="island-body">
    <div class="panel-head">
      <span class="panel-title">正在播放</span>
      <button type="button" class="panel-close" aria-label="收起音乐" @click.stop="$emit('cancel')">
        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
      </button>
    </div>
    <div class="music-expanded-top">
      <button type="button" class="music-expanded-cover" aria-label="打开音乐" @click.stop="$emit('go-to-music')">
        <img v-if="song && song.coverUrl" :src="song.coverUrl" alt="" />
        <div v-else class="music-expanded-cover-placeholder"><i class="fa-solid fa-music"></i></div>
      </button>
      <div class="music-expanded-info">
        <div class="music-expanded-title-row">
          <button type="button" class="music-expanded-title" :title="song ? song.title : ''" @click.stop="$emit('go-to-music')">{{ song ? song.title : '' }}</button>
          <button type="button" class="music-expanded-mode" :aria-label="playModeLabel + '，切换播放模式'" :title="playModeLabel" @click.stop="$emit('toggle-play-mode')">
            <i :class="playModeIcon" aria-hidden="true"></i>
          </button>
        </div>
        <div class="music-expanded-artist">{{ song ? song.artist : '' }}</div>
        <transition name="lyric-fade" mode="out-in">
          <div v-if="currentLyric" class="music-expanded-lyric" key="current">{{ currentLyric }}</div>
          <div v-else-if="nextLyric" class="music-expanded-lyric lyric-next" key="next">{{ nextLyric }}</div>
        </transition>
      </div>
    </div>
    <div class="music-expanded-bottom">
      <span class="music-time-label">{{ formattedTime }}</span>
      <div class="music-expanded-progress" role="slider" tabindex="0" aria-label="音乐播放进度" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="progressPercent" :aria-valuetext="formattedTime + ' / ' + formattedDuration" @click.stop="$emit('seek', $event)" @keydown="onProgressKeydown">
        <div class="music-progress-track">
          <div class="music-progress-fill" :style="{ transform: 'scaleX(' + (progressPercent / 100) + ')' }"></div>
          <div class="music-progress-dot" :style="{ left: progressPercent + '%' }"></div>
        </div>
      </div>
      <span class="music-time-label">{{ formattedDuration }}</span>
    </div>
    <div class="music-expanded-controls">
      <button type="button" class="music-ctrl-btn" aria-label="上一首" @click.stop="$emit('prev')"><i class="fa-solid fa-backward-step" aria-hidden="true"></i></button>
      <button type="button" class="music-ctrl-btn music-ctrl-play" :aria-label="isPlaying ? '暂停' : '播放'" @click.stop="$emit('toggle')"><i :class="isPlaying ? 'fa-solid fa-pause' : 'fa-solid fa-play'" aria-hidden="true"></i></button>
      <button type="button" class="music-ctrl-btn" aria-label="下一首" @click.stop="$emit('next')"><i class="fa-solid fa-forward-step" aria-hidden="true"></i></button>
    </div>
  </div>
</template>

<script>
export default {
  name: 'IslandMusicPanel',
  props: {
    mode: { type: String, default: 'compact' }, // 'compact' | 'expanded'
    song: { type: Object, default: null },
    isPlaying: { type: Boolean, default: false },
    currentLyric: { type: String, default: '' },
    nextLyric: { type: String, default: '' },
    progressPercent: { type: Number, default: 0 },
    formattedTime: { type: String, default: '0:00' },
    formattedDuration: { type: String, default: '0:00' },
    playModeIcon: { type: String, default: 'fa-solid fa-arrow-right-long' },
    playMode: { type: String, default: 'sequence' }
  },
  computed: {
    playModeLabel: function() {
      if (this.playMode === 'shuffle') return '随机播放';
      if (this.playMode === 'repeat-all') return '列表循环';
      if (this.playMode === 'repeat-one') return '单曲循环';
      return '顺序播放';
    }
  },
  methods: {
    onProgressKeydown: function(e) {
      var value = this.progressPercent;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') value += 5;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') value -= 5;
      else if (e.key === 'Home') value = 0;
      else if (e.key === 'End') value = 100;
      else return;
      e.preventDefault();
      e.stopPropagation();
      this.$emit('seek-percent', Math.max(0, Math.min(100, value)));
    }
  }
};
</script>

<style scoped>
/* 缩略态保留封面和播放波形，文字对黑色本体保持稳定对比。 */
.music-compact-content { display: grid; grid-template-columns: 30px minmax(0, 1fr) 30px; grid-column-gap: 8px; align-items: center; width: 100%; overflow: hidden; height: 44px; }
.music-compact-cover { width: 30px; height: 30px; border-radius: 50%; overflow: hidden; flex-shrink: 0; background: var(--island-black-control, #121214); }
.music-compact-cover img,
.music-expanded-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.music-compact-cover-placeholder,
.music-expanded-cover-placeholder { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; color: var(--island-black-secondary, #b8b8bf); }
.music-compact-title { min-width: 0; overflow: hidden; }
.music-compact-title-text { display: block; font-size: 13px; font-weight: 500; line-height: 20px; text-align: center; color: var(--island-black-text, #f5f5f7); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.music-compact-state { display: flex; align-items: center; justify-content: center; width: 30px; height: 30px; }
.music-compact-wave { display: flex; align-items: center; height: 18px; flex-shrink: 0; }
.music-compact-indicator { display: flex; align-items: center; justify-content: center; font-size: 11px; color: var(--island-black-secondary, #b8b8bf); }
.wave-bar { width: 2px; height: 13px; border-radius: var(--island-black-pill, 9999px); background: var(--island-black-secondary, #b8b8bf); transform: scaleY(0.23); transform-origin: center; }
.wave-bar + .wave-bar { margin-left: 3px; }
.wave-bar.wave-playing { animation: waveAnim 0.8s var(--ease-standard) infinite alternate; }
@keyframes waveAnim {
  0% { transform: scaleY(0.23); }
  30% { transform: scaleY(0.77); }
  60% { transform: scaleY(0.38); }
  100% { transform: scaleY(1); }
}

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
.music-expanded-top { display: flex; align-items: center; padding: 0 4px; }
.music-expanded-cover {
  width: 56px;
  height: 56px;
  min-width: 44px;
  min-height: 44px;
  margin-right: 12px;
  padding: 0;
  border: none;
  border-radius: var(--radius-md);
  overflow: hidden;
  flex-shrink: 0;
  background: var(--island-black-control, #121214);
  cursor: pointer;
}
.music-expanded-info { flex: 1; min-width: 0; }
.music-expanded-title-row { display: flex; align-items: center; }
.music-expanded-title {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  padding: 0;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--island-black-text, #f5f5f7);
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
}
.music-expanded-mode {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  min-width: 44px;
  min-height: 44px;
  margin-left: 4px;
  padding: 0;
  border: none;
  border-radius: var(--island-black-pill, 9999px);
  background: transparent;
  color: var(--island-black-secondary, #b8b8bf);
  font-size: 16px;
  cursor: pointer;
}
.music-expanded-artist { font-size: 12px; line-height: 18px; color: var(--island-black-secondary, #b8b8bf); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.music-expanded-lyric { margin-top: 4px; font-size: 12px; line-height: 18px; color: var(--island-black-secondary, #b8b8bf); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lyric-next { color: var(--island-black-muted, #98989f); }
.lyric-fade-enter-active,
.lyric-fade-leave-active { transition: opacity var(--duration-fast) var(--ease-standard); }
.lyric-fade-enter,
.lyric-fade-leave-to { opacity: 0; }
.music-expanded-bottom { display: flex; align-items: center; margin-top: 4px; }
.music-time-label { min-width: 32px; flex-shrink: 0; font-size: 11px; line-height: 18px; color: var(--island-black-secondary, #b8b8bf); font-variant-numeric: tabular-nums; }
.music-time-label:last-child { text-align: right; }
.music-expanded-progress { display: flex; align-items: center; flex: 1; min-width: 0; min-height: 44px; margin: 0 8px; border-radius: var(--radius-sm); cursor: pointer; }
.music-progress-track { width: 100%; height: 4px; position: relative; border-radius: var(--island-black-pill, 9999px); background: var(--island-black-line, #303034); }
.music-progress-fill { width: 100%; height: 100%; border-radius: inherit; background: var(--island-black-text, #f5f5f7); transform: scaleX(0); transform-origin: left center; transition: transform var(--duration-fast) var(--ease-standard); }
.music-progress-dot { position: absolute; top: 50%; width: 8px; height: 8px; border-radius: 50%; background: var(--island-black-text, #f5f5f7); transform: translate(-50%, -50%); }
.music-expanded-controls { display: flex; align-items: center; justify-content: center; }
.music-ctrl-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border: none;
  border-radius: var(--island-black-pill, 9999px);
  background: transparent;
  color: var(--island-black-text, #f5f5f7);
  font-size: 18px;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard);
}
.music-ctrl-btn + .music-ctrl-btn { margin-left: 16px; }
.music-ctrl-play { background: var(--island-black-hover, #202023); }
.music-ctrl-btn:hover,
.music-expanded-mode:hover,
.music-expanded-title:hover,
.panel-close:hover { background: var(--island-black-hover, #202023); }
.music-ctrl-btn:active,
.music-expanded-mode:active,
.panel-close:active { background: var(--island-black-pressed, #2a2a2e); }
.music-expanded-cover:focus,
.music-expanded-title:focus,
.music-expanded-mode:focus,
.music-expanded-progress:focus,
.music-ctrl-btn:focus,
.panel-close:focus { outline: 2px solid var(--island-black-text, #f5f5f7); outline-offset: -3px; }
@media (prefers-reduced-motion: reduce) {
  .wave-bar.wave-playing { animation: none !important; }
  .music-progress-fill { transition: none !important; }
}
</style>
