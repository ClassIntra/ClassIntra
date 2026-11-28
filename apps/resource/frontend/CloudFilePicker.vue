<template>
  <div class="cloud-file-picker">
    <AppNavBar title="选择云盘文件">
      <template slot="actions">
        <button class="nav-action-btn" @click="toggleSelectMode" v-if="!selectMode" title="多选" aria-label="多选">
          <i class="fa-solid fa-list-check"></i>
        </button>
        <button class="nav-action-btn" @click="exitSelectMode" v-else>取消</button>
      </template>
    </AppNavBar>

    <!-- 搜索栏 -->
    <div class="picker-search-bar">
      <i class="fa-solid fa-magnifying-glass search-icon"></i>
      <input
        v-model="searchQuery"
        class="search-input"
        type="search"
        aria-label="搜索云盘文件"
        placeholder="搜索文件..."
        @input="onSearch"
      />
      <button v-if="searchQuery" class="search-clear" @click="searchQuery = ''" aria-label="清除搜索">
        <i class="fa-solid fa-xmark"></i>
      </button>
    </div>

    <!-- 类型筛选 + 分组筛选 -->
    <div class="picker-filter-row">
      <div class="filter-tabs">
        <button class="filter-tab" :class="{ active: mediaFilter === 'all' }" @click="mediaFilter = 'all'">全部</button>
        <button class="filter-tab" :class="{ active: mediaFilter === 'image' }" @click="mediaFilter = 'image'"><i class="fa-solid fa-image"></i> 图片</button>
        <button class="filter-tab" :class="{ active: mediaFilter === 'video' }" @click="mediaFilter = 'video'"><i class="fa-solid fa-video"></i> 视频</button>
        <button class="filter-tab" :class="{ active: mediaFilter === 'audio' }" @click="mediaFilter = 'audio'"><i class="fa-solid fa-music"></i> 音频</button>
      </div>
      <select v-model="folderFilter" class="folder-select" @change="loadFiles" aria-label="文件分组">
        <option value="">全部分组</option>
        <option value="__root__">未分组</option>
        <option v-for="f in folders" :key="f.id" :value="f.name">{{ f.name }} ({{ f.file_count }})</option>
      </select>
    </div>

    <!-- 选中计数条 -->
    <div v-if="selectMode && selectedHashes.length > 0" class="select-bar">
      <span>已选 {{ selectedHashes.length }} 个</span>
      <button class="select-confirm-btn" @click="confirmSelection">确认选择</button>
    </div>

    <!-- 文件网格 -->
    <div class="picker-body">
      <div v-if="loading" class="state-wrap">
        <i class="fa-solid fa-spinner fa-spin state-icon"></i>
        <span>加载中...</span>
      </div>
      <div v-else-if="filteredFiles.length === 0" class="state-wrap">
        <i class="fa-solid fa-cloud state-icon"></i>
        <span>{{ searchQuery ? '无匹配文件' : '云盘为空' }}</span>
      </div>
      <div v-else class="picker-grid">
        <div
          v-for="file in filteredFiles"
          :key="file.hash || file.name"
          class="picker-card"
          :class="{ selected: isSelected(file) }"
          role="button"
          tabindex="0"
          :aria-label="file.display_name || file.name"
          :aria-pressed="selectMode ? (isSelected(file) ? 'true' : 'false') : null"
          @keydown.enter.prevent="onFileClick(file)"
          @keydown.space.prevent="onFileClick(file)"
          @click="onFileClick(file)"
        >
          <div v-if="selectMode" class="card-check">
            <i :class="isSelected(file) ? 'fa-solid fa-circle-check checked' : 'fa-regular fa-circle'"></i>
          </div>
          <div class="card-preview">
            <img v-if="getFileType(file) === 'image'" :src="file.url + '?w=400'" :alt="file.name" loading="lazy" />
            <div v-else-if="getFileType(file) === 'video'" class="card-icon video-icon">
              <i class="fa-solid fa-play"></i>
            </div>
            <div v-else-if="getFileType(file) === 'audio'" class="card-icon audio-icon">
              <i class="fa-solid fa-music"></i>
            </div>
            <div v-else class="card-icon other-icon">
              <i class="fa-solid fa-file"></i>
            </div>
            <span v-if="getFileType(file) === 'video' || getFileType(file) === 'audio'" class="card-duration" v-text="getFileType(file) === 'video' ? '视频' : '音频'"></span>
          </div>
          <div class="card-info">
            <span class="card-name" :title="file.display_name || file.name">{{ file.display_name || file.name }}</span>
            <span class="card-size">{{ formatSize(file.size) }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import AppNavBar from '@/components/AppNavBar.vue';
import api from '@/utils/api';

export default {
  name: 'CloudFilePicker',
  components: { AppNavBar: AppNavBar },
  data: function() {
    return {
      files: [],
      folders: [],
      loading: true,
      searchQuery: '',
      mediaFilter: 'all',
      folderFilter: '',
      selectMode: false,
      selectedHashes: []
    };
  },
  computed: {
    filteredFiles: function() {
      var self = this;
      var result = self.files;
      if (self.mediaFilter !== 'all') {
        result = result.filter(function(file) {
          return self.getFileType(file) === self.mediaFilter;
        });
      }
      if (self.searchQuery) {
        var query = self.searchQuery.toLowerCase();
        result = result.filter(function(file) {
          var name = (file.display_name || file.name || '').toLowerCase();
          return name.indexOf(query) > -1;
        });
      }
      return result;
    }
  },
  mounted: function() {
    this.loadFiles();
    this.loadFolders();
    // 检查是否有上次的选择结果需要清理
    sessionStorage.removeItem('__cloudPickerFile');
  },
  methods: {
    loadFiles: function() {
      var self = this;
      self.loading = true;
      var params = {};
      if (self.folderFilter) params.folder = self.folderFilter;
      api.get('/cloud/files', { params: params }).then(function(res) {
        self.files = res.data.data.files || [];
        self.loading = false;
      }).catch(function() {
        self.loading = false;
      });
    },
    loadFolders: function() {
      var self = this;
      api.get('/cloud/folders').then(function(res) {
        self.folders = res.data.data.folders || [];
      }).catch(function() {});
    },
    getFileType: function(file) {
      if (file && file.mime_type) {
        if (file.mime_type.indexOf('image/') === 0) return 'image';
        if (file.mime_type.indexOf('video/') === 0) return 'video';
        if (file.mime_type.indexOf('audio/') === 0) return 'audio';
      }
      var name = (file && (file.name || file.display_name)) || '';
      var lower = name.toLowerCase();
      if (lower.indexOf('__audio') > -1) return 'audio';
      if (lower.indexOf('__video') > -1) return 'video';
      if (lower.indexOf('__image') > -1) return 'image';
      var VID_EXTS = ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.3gp'];
      var AUD_EXTS = ['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.opus'];
      var IMG_EXTS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'];
      for (var v = 0; v < VID_EXTS.length; v++) { if (lower.indexOf(VID_EXTS[v]) > -1) return 'video'; }
      for (var a = 0; a < AUD_EXTS.length; a++) { if (lower.indexOf(AUD_EXTS[a]) > -1) return 'audio'; }
      for (var i = 0; i < IMG_EXTS.length; i++) { if (lower.indexOf(IMG_EXTS[i]) > -1) return 'image'; }
      return 'other';
    },

    // 多选
    toggleSelectMode: function() { this.selectMode = true; this.selectedHashes = []; },
    exitSelectMode: function() { this.selectMode = false; this.selectedHashes = []; },
    isSelected: function(file) {
      return this.selectedHashes.indexOf(file.hash || file.name) !== -1;
    },
    onFileClick: function(file) {
      var self = this;
      if (self.selectMode) {
        var id = file.hash || file.name;
        var idx = self.selectedHashes.indexOf(id);
        if (idx === -1) {
          self.selectedHashes.push(id);
        } else {
          self.selectedHashes.splice(idx, 1);
        }
      } else {
        // 单选：直接返回
        self.emitAndGoBack(file);
      }
    },
    confirmSelection: function() {
      var self = this;
      if (self.selectedHashes.length === 0) return;
      // 多选：把全部选中文件传回去，不再只取第一个
      var files = self.selectedHashes.map(function(id) {
        return self.files.find(function(f) { return (f.hash || f.name) === id; });
      }).filter(Boolean).map(function(file) {
        return {
          hash: file.hash,
          name: file.display_name || file.name,
          display_name: file.display_name || file.name,
          url: file.url,
          size: file.size,
          mime_type: file.mime_type
        };
      });
      if (!files.length) return;
      try {
        sessionStorage.setItem('__cloudPickerFiles', JSON.stringify(files));
      } catch (e) { /* 忽略存储配额错误 */ }
      // 保留旧键的兼容值（第一个文件），供尚未更新的接收方使用
      this.emitAndGoBack(files[0]);
    },
    emitAndGoBack: function(file) {
      // 通过 sessionStorage 传递结果
      sessionStorage.setItem('__cloudPickerFile', JSON.stringify({
        hash: file.hash,
        name: file.display_name || file.name,
        display_name: file.display_name || file.name,
        url: file.url,
        size: file.size,
        mime_type: file.mime_type
      }));
      this.$router.go(-1);
    },
    onSearch: function() { /* 即时过滤，由 computed 处理 */ },
    formatSize: function(bytes) {
      if (!bytes) return '0 B';
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
      return (bytes / 1024 / 1024).toFixed(1) + ' MB';
    }
  }
};
</script>

<style scoped>
.cloud-file-picker {
  position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--bg-color); color: var(--text-primary); font-size: 15px; line-height: 24px; letter-spacing: 0; }
button, input, select { font: inherit; }
button { min-width: 44px; min-height: 44px; border: none; cursor: pointer; }
.cloud-file-picker button:focus, .cloud-file-picker input:focus, .cloud-file-picker select:focus, .picker-card:focus { outline: 2px solid var(--ci-link-text); outline-offset: 2px; }
.cloud-file-picker button:disabled { opacity: .5; cursor: default; }
.nav-action-btn { display: flex; align-items: center; justify-content: center; height: 44px; min-width: 44px; padding: 0 10px; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-link-text); }
.picker-search-bar { display: flex; align-items: center; flex-shrink: 0; min-height: 48px; margin: 4px 20px 12px; padding: 0 4px 0 16px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control); background: var(--card-bg); }
.search-icon { flex-shrink: 0; margin-right: 10px; color: var(--ci-secondary-text); }
.search-input { flex: 1; min-width: 0; width: 0; min-height: 44px; border: none; background: transparent; color: var(--text-primary); }
.search-input::placeholder { color: var(--ci-secondary-text); opacity: 1; }
.search-clear { width: 44px; height: 44px; padding: 0; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-secondary-text); }
.picker-filter-row { display: flex; align-items: center; flex-shrink: 0; padding: 0 20px 12px; }
.filter-tabs { display: flex; flex: 1; min-width: 0; overflow-x: auto; scrollbar-width: none; }
.filter-tabs::-webkit-scrollbar { display: none; }
.filter-tab { flex-shrink: 0; min-height: 44px; padding: 8px 14px; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-secondary-text); white-space: nowrap; }
.filter-tab + .filter-tab { margin-left: 4px; }
.filter-tab i { margin-right: 4px; }
.filter-tab.active { background: var(--ci-sidebar-selected); color: var(--ci-link-text); font-weight: 600; }
.folder-select { min-width: 120px; max-width: 200px; min-height: 44px; margin-left: 12px; padding: 8px 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--card-bg); color: var(--text-primary); }
.select-bar { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; margin: 0 20px 12px; padding: 6px 8px 6px 16px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-group); background: var(--ci-panel-fill); box-shadow: var(--ci-glass-shadow); }
.select-confirm-btn { padding: 8px 20px; border-radius: var(--ci-radius-control); background: var(--ci-action-fill); color: #fff; font-weight: 600; }
.picker-body { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 20px 20px; -webkit-overflow-scrolling: touch; }
.state-wrap { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 180px; padding: 24px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group); background: var(--card-bg); color: var(--ci-secondary-text); text-align: center; }
.state-icon { margin-bottom: 12px; font-size: 32px; color: var(--ci-link-text); }
.picker-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); grid-gap: 12px; }
.picker-card { position: relative; min-width: 0; border: 2px solid transparent; border-radius: var(--ci-radius-group); background: var(--card-bg); overflow: hidden; cursor: pointer; box-shadow: 0 1px 3px rgba(0, 0, 0, .04); transition: transform .18s ease; }
.picker-card.selected { border-color: var(--ci-link-text); }
.picker-card:active { transform: scale(.98); }
.card-check { position: absolute; top: 8px; left: 8px; z-index: 1; display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--ci-secondary-text); font-size: 23px; pointer-events: none; }
.card-check .checked { color: var(--ci-link-text); }
.card-preview { position: relative; height: 112px; background: var(--bg-color); overflow: hidden; }
.card-preview img { width: 100%; height: 100%; object-fit: cover; }
.card-icon { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; background: var(--primary-lighter); color: var(--ci-link-text); font-size: 32px; }
.audio-icon { color: var(--accent-ai); background: rgba(var(--accent-ai-rgb), .1); }
.other-icon { color: var(--ci-secondary-text); background: var(--ci-sidebar-bg); }
.card-duration { position: absolute; right: 8px; bottom: 8px; padding: 1px 8px; border-radius: var(--ci-radius-control); background: rgba(0, 0, 0, .7); color: #fff; font-size: 12px; line-height: 20px; }
.card-info { padding: 10px 12px 12px; }
.card-name { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-primary); font-size: 15px; font-weight: 600; }
.card-size { display: block; margin-top: 2px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
@media (max-width: 600px) { .picker-search-bar { margin: 0 12px 10px; } .picker-filter-row { flex-wrap: wrap; padding: 0 12px 10px; } .filter-tabs { flex-basis: 100%; } .folder-select { width: 100%; max-width: none; margin: 8px 0 0; } .select-bar { margin: 0 12px 10px; } .picker-body { padding: 4px 12px 12px; } .picker-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-gap: 10px; } }
@media (max-height: 450px) { .picker-search-bar { margin-top: 0; margin-bottom: 8px; } .picker-filter-row { padding-bottom: 8px; } .select-bar { margin-bottom: 8px; } .card-preview { height: 88px; } .state-wrap { min-height: 100px; padding: 16px; } }
@media (prefers-reduced-motion: reduce) { .picker-card { transition: none; } .state-icon { animation: none; } }
@media (prefers-reduced-transparency: reduce) { .select-bar { background: var(--card-bg); } }
[data-glass='flat'] .select-bar, [data-perf='low'] .select-bar, [data-glass-transparency='fully-tinted'] .select-bar { background: var(--card-bg); }

/* 搜索与返回/多选在同一条内容首行，不产生额外空顶栏。 */
.picker-search-bar { min-height: 44px; margin-top: 4px; margin-left: 76px; margin-right: 72px; }

</style>
