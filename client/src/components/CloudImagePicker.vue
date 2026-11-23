<template>
  <div class="cloud-picker-overlay" @click.self="$emit('close')">
    <div class="cloud-picker-sheet" role="dialog" aria-modal="true" aria-label="选择云盘文件">
      <div class="picker-header">
        <span>{{ mediaType === 'image' ? '选择云盘图片' : '选择云盘文件' }}</span>
        <div class="picker-header-actions">
          <button v-if="mediaType === 'all'" class="picker-fullscreen-btn" aria-label="全屏浏览云盘" @click="openFullscreen" title="全屏浏览">
            <i class="fa-solid fa-expand"></i>
          </button>
          <button class="picker-close" aria-label="关闭云盘选择器" @click="$emit('close')"><i class="fa-solid fa-xmark"></i></button>
        </div>
      </div>
      <div class="picker-search">
        <i class="fa-solid fa-magnifying-glass picker-search-icon"></i>
        <input v-model="searchQuery" class="picker-search-input" aria-label="搜索云盘文件" placeholder="搜索文件..." />
      </div>
      <div v-if="mediaType === 'all'" class="picker-tabs">
        <button class="picker-tab" :class="{ active: mediaFilter === 'all' }" @click="mediaFilter = 'all'">全部</button>
        <button class="picker-tab" :class="{ active: mediaFilter === 'image' }" @click="mediaFilter = 'image'"><i class="fa-solid fa-image"></i> 图片</button>
        <button class="picker-tab" :class="{ active: mediaFilter === 'video' }" @click="mediaFilter = 'video'"><i class="fa-solid fa-video"></i> 视频</button>
        <button class="picker-tab" :class="{ active: mediaFilter === 'audio' }" @click="mediaFilter = 'audio'"><i class="fa-solid fa-music"></i> 音频</button>
      </div>
      <div v-if="folders.length > 0" class="picker-folder-tabs">
        <button class="picker-folder-tab" :class="{ active: folderFilter === 'all' }" @click="folderFilter = 'all'">全部分组</button>
        <button class="picker-folder-tab" :class="{ active: folderFilter === '__root__' }" @click="folderFilter = '__root__'">未分组</button>
        <button
          v-for="f in folders"
          :key="f.id"
          class="picker-folder-tab"
          :class="{ active: folderFilter === f.name }"
          @click="folderFilter = f.name"
        >{{ f.name }}</button>
      </div>
      <div class="picker-content">
        <div v-if="loading" class="picker-loading">
          <i class="fa-solid fa-spinner fa-spin"></i>
          <span>加载中...</span>
        </div>
        <div v-else-if="filteredFiles.length === 0" class="picker-empty">
          <i class="fa-solid fa-cloud"></i>
          <span v-if="searchQuery">没有匹配的文件</span>
          <span v-else-if="mediaType === 'image'">云盘里还没有图片<br />先去「云盘」上传一张，再回来选择</span>
          <span v-else>云盘无文件</span>
        </div>
        <div v-else class="picker-grid">
          <div
            v-for="file in filteredFiles"
            :key="file.hash || file.name"
            class="picker-item" role="button" tabindex="0" :aria-label="file.display_name || file.name"
            @keydown.enter="selectFile(file)" @keydown.space.prevent="selectFile(file)"
            @click="selectFile(file)"
          >
            <img v-if="getFileType(file) === 'image'" :src="file.url + '?w=300'" :alt="file.name" loading="lazy" class="picker-img" />
            <span v-if="currentHash && file.hash === currentHash" class="picker-current">当前</span>
            <div v-else-if="getFileType(file) === 'video'" class="picker-icon-card">
              <span class="picker-icon-card-inner"><i class="fa-solid fa-video"></i></span>
            </div>
            <div v-else-if="getFileType(file) === 'audio'" class="picker-icon-card picker-audio-card">
              <span class="picker-icon-card-inner"><i class="fa-solid fa-music"></i></span>
            </div>
            <div class="picker-name">{{ file.display_name || file.name }}</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import api from '@/utils/api';

export default {
  name: 'CloudImagePicker',
  props: {
    // 'all' = 全部类型（聊天/社区发图用）；'image' = 只选图片（头像/封面用），
    // 此时隐藏类型切换标签，避免"点了视频却没反应"的困惑
    mediaType: { type: String, default: 'all' },
    // 当前已选中的文件 hash：打「当前」角标并置顶，方便"重新裁选同一张"
    currentHash: { type: String, default: '' }
  },
  data: function() {
    return {
      files: [],
      folders: [],
      loading: true,
      searchQuery: '',
      mediaFilter: this.mediaType === 'image' ? 'image' : 'all',
      folderFilter: 'all'
    };
  },
  computed: {
    filteredFiles: function() {
      var self = this;
      var result = self.files;
      // 分组筛选
      if (self.folderFilter === '__root__') {
        result = result.filter(function(f) { return !f.folder; });
      } else if (self.folderFilter !== 'all') {
        result = result.filter(function(f) { return f.folder === self.folderFilter; });
      }
      // 类型筛选
      if (self.mediaFilter !== 'all') {
        result = result.filter(function(file) {
          return self.getFileType(file) === self.mediaFilter;
        });
      }
      // 搜索筛选
      if (self.searchQuery) {
        var query = self.searchQuery.toLowerCase();
        result = result.filter(function(file) {
          var searchName = (file.display_name || file.name || '').toLowerCase();
          return searchName.indexOf(query) > -1;
        });
      }
      // 当前已选中的图排最前：用户点「更换封面」想改裁切时，第一眼就能点回自己那张
      if (self.currentHash) {
        result = result.slice().sort(function(a, b) {
          var A = a.hash === self.currentHash ? 0 : 1;
          var B = b.hash === self.currentHash ? 0 : 1;
          return A - B;
        });
      }
      return result;
    }
  },
  watch: {
    folderFilter: function() {
      this.loadFiles();
    }
  },
  mounted: function() {
    this.loadFolders();
    this.loadFiles();
  },
  methods: {
    loadFolders: function() {
      var self = this;
      api.get('/cloud/folders').then(function(res) {
        var data = res.data && res.data.data;
        self.folders = (data && data.folders) || [];
      }).catch(function() {});
    },
    loadFiles: function() {
      var self = this;
      self.loading = true;
      var params = {};
      // 选择具体分组时，传 folder 参数让服务端绕过 hide_from_all 限制
      if (self.folderFilter !== 'all') {
        params.folder = self.folderFilter;
      }
      api.get('/cloud/files', { params: params }).then(function(res) {
        self.files = res.data.data.files || [];
        self.loading = false;
      }).catch(function(err) {
        console.error('加载云盘文件失败:', err);
        self.loading = false;
        self.$store.commit('toast/SHOW_TOAST', { message: '加载云盘文件失败', type: 'error' });
      });
    },
    getFileType: function(file) {
      // 优先使用服务端返回的 mime_type
      if (file && file.mime_type) {
        if (file.mime_type.indexOf('image/') === 0) return 'image';
        if (file.mime_type.indexOf('video/') === 0) return 'video';
        if (file.mime_type.indexOf('audio/') === 0) return 'audio';
      }
      // 回退到文件名解析
      var name = (file && (file.name || file.display_name)) || '';
      var lower = name.toLowerCase();
      var VID_EXTS = ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.3gp'];
      var AUD_EXTS = ['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.opus'];
      var IMG_EXTS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'];
      if (lower.indexOf('__audio') > -1) return 'audio';
      if (lower.indexOf('__video') > -1) return 'video';
      if (lower.indexOf('__image') > -1) return 'image';
      for (var v = 0; v < VID_EXTS.length; v++) { if (lower.indexOf(VID_EXTS[v]) > -1) return 'video'; }
      for (var a = 0; a < AUD_EXTS.length; a++) { if (lower.indexOf(AUD_EXTS[a]) > -1) return 'audio'; }
      for (var i = 0; i < IMG_EXTS.length; i++) { if (lower.indexOf(IMG_EXTS[i]) > -1) return 'image'; }
      return 'other';
    },
    openFullscreen: function() {
      // 保存父组件 UI 状态，返回时恢复（避免重新挂载后弹窗消失）。
      // 关键：/cloud-picker 是独立路由，而 App.vue 的 router-view 没有 keep-alive，
      // 跳转会把当前应用组件整个卸载，局部 data 全丢。所以这里必须把「回到哪一屏」
      // 全量快照下来——只存弹窗开关会导致返回后掉回默认列表页（帖子详情丢失）。
      var context = {};
      var parent = this.$parent;
      while (parent) {
        if (typeof parent.showPostModal !== 'undefined') context.showPostModal = parent.showPostModal;
        if (typeof parent.commentCloudTarget !== 'undefined') context.commentCloudTarget = parent.commentCloudTarget;
        // 详情页（帖子/会话等）：靠 showFullDetail + 帖子 id 在返回后重开
        if (typeof parent.showFullDetail !== 'undefined') context.showFullDetail = parent.showFullDetail;
        if (typeof parent.currentPostId !== 'undefined') context.currentPostId = parent.currentPostId;
        // 所在 tab 与草稿，避免返回后被打回默认页 / 丢掉已输入内容
        if (typeof parent.activeTab !== 'undefined') context.activeTab = parent.activeTab;
        if (typeof parent.commentText !== 'undefined') context.commentText = parent.commentText;
        if (typeof parent.replyToUser !== 'undefined') context.replyToUser = parent.replyToUser;
        if (parent.newPost && typeof parent.newPost === 'object') {
          try { context.newPost = JSON.parse(JSON.stringify(parent.newPost)); } catch (e) { /* 忽略不可序列化草稿 */ }
        }
        parent = parent.$parent;
      }
      try {
        sessionStorage.setItem('__cloudPickerContext', JSON.stringify(context));
      } catch (e) { /* 忽略写入失败 */ }
      this.$emit('close');
      this.$router.push('/cloud-picker');
    },
    selectFile: function(file) {
      this.$emit('select', file);
      this.$emit('close');
    }
  }
};
</script>

<style scoped>
.cloud-picker-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.4);
  z-index: 10002;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  box-sizing: border-box;
}

.cloud-picker-sheet {
  background: var(--card-bg);
  width: 100%;
  max-height: 100%;
  border-radius: var(--ci-radius-panel);
  display: flex;
  flex-direction: column;
  animation: slideUp 0.3s ease;
  max-width: 800px;
  min-height: 0;
  border: 1px solid var(--ci-divider);
  box-shadow: var(--ci-content-shadow);
  overflow: hidden;
  font-size: 16px;
  line-height: 24px;
  color: var(--text-primary);
}

@keyframes slideUp {
  from {
    transform: translateY(100%);
    opacity: 0;
  }
  to {
    transform: translateY(0);
    opacity: 1;
  }
}

.picker-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border-color);
  font-size: 22px;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 28px;
  flex-shrink: 0;
  border-color: var(--ci-divider);
}

.picker-header-actions {
  display: flex;
  align-items: center;
}

.picker-header-actions > * + * {
  margin-left: 12px;
}
.picker-fullscreen-btn {
  background: var(--ci-sidebar-bg);
  border: none;
  color: var(--ci-secondary-text);
  font-size: 16px;
  padding: 0;
  cursor: pointer;
  transition: color var(--duration-fast) var(--ease-standard);
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  border-radius: var(--ci-radius-control);
}
.picker-fullscreen-btn:hover { color: var(--primary-color); }
.picker-close {
  background: var(--ci-sidebar-bg);
  border: none;
  color: var(--ci-secondary-text);
  font-size: 16px;
  padding: 0;
  cursor: pointer;
  transition: color var(--duration-fast) var(--ease-standard);
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  border-radius: var(--ci-radius-control);
}
.picker-close:hover {
  color: var(--text-primary);
}

.picker-search {
  padding: 12px 16px;
  position: relative;
  flex-shrink: 0;
}

.picker-search-icon {
  position: absolute;
  left: 30px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--ci-secondary-text);
  font-size: 14px;
}

.picker-search-input {
  width: 100%;
  padding: 9px 12px 9px 38px;
  border: 1px solid var(--border-color);
  border-radius: var(--ci-radius-control);
  background: var(--bg-color);
  color: var(--text-primary);
  font-size: 16px;
  transition: border-color var(--duration-fast) var(--ease-standard);
  min-height: 44px;
  line-height: 24px;
  box-sizing: border-box;
  border-color: var(--ci-divider);
}

.picker-search-input:focus {
  outline: none;
  border-color: var(--primary-color);
}

/* 类型筛选标签 */
.picker-tabs {
  display: flex;
  padding: 4px 16px;
  border-bottom: 1px solid var(--border-color);
  flex-shrink: 0;
  border-color: var(--ci-divider);
  overflow-x: auto;
}
.picker-tabs > * + * {
  margin-left: 6px;
}
.picker-tab {
  padding: 8px 12px;
  border-radius: var(--radius-pill);
  font-size: 15px;
  color: var(--ci-secondary-text);
  background: var(--bg-color);
  border: none;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard);
  min-height: 44px;
  line-height: 24px;
  flex-shrink: 0;
}
.picker-tab.active {
  background: var(--ci-action-fill);
  color: #fff;
}
.picker-tab i { margin-right: 3px; }

/* 分组标签 */
.picker-folder-tabs {
  display: flex;
  padding: 8px 16px;
  overflow-x: auto;
  white-space: nowrap;
  -webkit-overflow-scrolling: touch;
  flex-shrink: 0;
  min-height: 44px;
  align-items: center;
}
.picker-folder-tabs > * + * {
  margin-left: 4px;
}
/* 美化分组标签滚动条 */
.picker-folder-tabs::-webkit-scrollbar { height: 3px; }
.picker-folder-tabs::-webkit-scrollbar-thumb { background: var(--border-color); border-radius: var(--radius-pill); }
.picker-folder-tabs::-webkit-scrollbar-track { background: transparent; }
.picker-folder-tab {
  padding: 8px 12px;
  border-radius: var(--radius-pill);
  font-size: 13px;
  color: var(--ci-secondary-text);
  background: transparent;
  border: 1px solid var(--border-color);
  cursor: pointer;
  flex-shrink: 0;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard);
  min-height: 44px;
  line-height: 20px;
  border-color: var(--ci-divider);
}
.picker-folder-tab.active {
  background: var(--ci-action-fill);
  color: #fff;
  border-color: var(--primary-color);
}

/* 视频/音频图标卡片
   注：不用 aspect-ratio（Chrome 88+；本机目标内核含 Chrome 80），
   改用 padding-top 100% 撑出正方形，见 .picker-icon-card-inner */
.picker-icon-card {
  position: relative;
  width: 100%;
  padding-top: 0;
  border-radius: 0;
  background: var(--bg-color);
  height: 100px;
  flex-shrink: 0;
}
.picker-icon-card-inner {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28px;
  color: var(--text-secondary);
}
.picker-audio-card { background: linear-gradient(135deg, rgba(var(--primary-rgb),0.08), rgba(var(--primary-rgb),0.02)); }

.picker-content {
  flex: 1;
  overflow-y: auto;
  padding: 12px 16px 20px;
  min-height: 0;
}

.picker-loading,
.picker-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 20px;
  color: var(--ci-secondary-text);
  font-size: 15px;
  line-height: 24px;
  text-align: center;
}

.picker-loading > * + *,
.picker-empty > * + * {
  margin-top: 12px;
}

.picker-loading i,
.picker-empty i {
  font-size: 32px;
}

.picker-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-gap: 10px;
}

@media (min-width: 600px) {
  .picker-grid { grid-template-columns: repeat(5, 1fr); }
}
@media (min-width: 900px) {
  .picker-grid { grid-template-columns: repeat(6, 1fr); }
}

.picker-item {
  position: relative;   /* 「当前」角标的定位基准 */
  display: flex;
  flex-direction: column;
  border-radius: var(--ci-radius-row);
  background: var(--bg-color);
  overflow: hidden;
  cursor: pointer;
  transition: transform var(--duration-fast) var(--ease-standard), box-shadow var(--duration-fast) var(--ease-standard);
  min-width: 0;
  border: 1px solid var(--ci-divider);
}

.picker-item:hover {
  transform: none;
  box-shadow: var(--ci-content-shadow);
}

.picker-img {
  width: 100%;
  height: 100px;
  object-fit: cover;
  background: var(--border-color);
  flex-shrink: 0;
}

.picker-current {
  position: absolute;
  top: 6px;
  left: 6px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--ci-action-fill);
  color: #fff;
  font-size: 13px;
  font-weight: var(--font-weight-medium);
  pointer-events: none;
  line-height: 20px;
}

.picker-name {
  padding: 8px;
  font-size: 13px;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: center;
  line-height: 20px;
}

@media (min-width: 600px) { .picker-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); } }

@media (max-width: 480px) { .picker-header { font-size: 22px; padding-left: 16px; padding-right: 12px; } .picker-header-actions > * + * { margin-left: 4px; } }

@media (max-height: 420px) { .picker-header { padding-top: 8px; padding-bottom: 8px; } .picker-search { padding-top: 8px; padding-bottom: 8px; } .picker-tabs, .picker-folder-tabs { padding-top: 4px; padding-bottom: 4px; } }

[data-perf="low"] .cloud-picker-sheet, [data-no-motion="true"] .cloud-picker-sheet { animation: none; }

@media (prefers-reduced-motion: reduce) { .cloud-picker-sheet { animation: none; } }

.cloud-picker-sheet button:focus, .cloud-picker-sheet [role="button"]:focus, .cloud-picker-sheet input:focus, .cloud-picker-sheet textarea:focus, .cloud-picker-sheet a:focus { outline: 2px solid var(--ci-link-text, #0057b8); outline-offset: 2px; }

[data-perf="low"] .cloud-picker-sheet, [data-no-motion="true"] .cloud-picker-sheet { --duration-fast: 0s; --duration-normal: 0s; }

@media (prefers-reduced-motion: reduce) { .cloud-picker-sheet { --duration-fast: 0s; --duration-normal: 0s; }  }
</style>