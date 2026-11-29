<template>
  <div class="resource-page">
    <AppNavBar title="资源仓库">
      <!-- 搜索框直接占据导航带，位于云盘等操作按钮左侧，不再单开一行 -->
      <template slot="center-extra">
        <div class="resource-search">
          <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
          <input ref="searchInput" v-model="searchQuery" type="search" placeholder="搜索文件或文件夹" aria-label="搜索文件或文件夹" @keyup.enter="doSearch" />
        </div>
      </template>
      <template slot="actions">
        <button class="nav-action-btn" @click="$router.push('/cloud')" title="我的云盘" aria-label="我的云盘">
          <i class="fa-solid fa-cloud"></i>
        </button>
        <button class="nav-action-btn" @click="showHistory = !showHistory" :aria-expanded="showHistory ? 'true' : 'false'" title="历史记录" aria-label="历史记录">
          <i class="fa-solid fa-clock-rotate-left"></i>
        </button>
        <button v-if="isAdmin" class="nav-action-btn" @click="showCreateFolder = true" title="新建文件夹" aria-label="新建文件夹">
          <i class="fa-solid fa-folder-plus"></i>
        </button>
      </template>
    </AppNavBar>

    <div class="resource-body">
      <div class="breadcrumb-bar" ref="breadcrumbBar">
        <button class="breadcrumb-crumb" @click="navigateTo('')" aria-label="返回资源根目录">
          <i class="fa-solid fa-house"></i>
        </button>
        <span v-for="(crumb, idx) in breadcrumbs" :key="'crumb-' + idx" class="breadcrumb-group">
          <span class="breadcrumb-sep"><i class="fa-solid fa-chevron-right"></i></span>
          <button
            class="breadcrumb-crumb"
            :class="{ active: idx === breadcrumbs.length - 1 }"
            @click="navigateTo(crumb.path)"
          >{{ crumb.name }}</button>
        </span>
      </div>
      <div v-if="loading" class="loading-area">
        <div class="loading-spinner"></div>
        <span>加载中...</span>
      </div>

      <div v-else-if="error" class="error-area">
        <div class="error-icon"><i class="fa-solid fa-triangle-exclamation"></i></div>
        <p>{{ error }}</p>
        <button class="btn-primary" @click="loadFiles(currentPath)">重试</button>
      </div>

      <div v-else-if="searchResults !== null" class="file-list-area scrollbar-thin">
        <div class="search-header">
          <span>搜索结果：{{ searchResults.length }} 项</span>
          <button class="btn-text" @click="closeSearch">返回目录</button>
        </div>
        <div v-if="searchResults.length === 0" class="empty-state">
          <div class="empty-state-icon"><i class="fa-solid fa-magnifying-glass"></i></div>
          <span class="empty-state-text">未找到匹配项</span>
        </div>
        <div v-else class="file-grid file-grid-search">
          <div
            v-for="(item, idx) in searchResults"
            :key="'sr-' + idx"
            class="file-item"
            role="button"
            tabindex="0"
            @keydown.enter.self.prevent="handleItemClick(item)"
            @keydown.space.self.prevent="handleItemClick(item)"
            @click="handleItemClick(item)"
          >
            <div class="file-icon" :class="item.fileType">
              <i :class="getIconClass(item)"></i>
            </div>
            <div class="file-info">
              <div class="file-name" :title="item.name">
                <span v-if="item.is_dir" class="folder-badge">文件夹</span>
                {{ item.name }}
              </div>
              <div class="file-meta">
                <span v-if="item.path" class="file-path">{{ item.path }}</span>
                <span v-else>{{ item.sizeFormatted }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div v-else class="file-list-area scrollbar-thin">
        <div v-if="files.length === 0" class="empty-state">
          <div class="empty-state-icon"><i class="fa-solid fa-folder-open"></i></div>
          <span class="empty-state-text">这里还空着，上传点什么吧</span>
        </div>
        <div v-else class="file-grid">
          <transition-group name="res-list" tag="div" class="file-grid-inner">
            <div
              v-for="(item, idx) in files"
              :key="item.name + '-' + idx"
              class="file-item"
              role="button"
              tabindex="0"
              @keydown.enter.self.prevent="handleItemClick(item)"
              @keydown.space.self.prevent="handleItemClick(item)"
              @click="handleItemClick(item)"
            >
              <div class="file-icon" :class="item.fileType">
                <i :class="getIconClass(item)"></i>
              </div>
              <div class="file-info">
                <div class="file-name" :title="item.name">{{ item.name }}</div>
                <div class="file-meta">
                  <span class="file-type-label" :class="item.fileType">{{ getTypeLabel(item) }}</span>
                  <span class="file-size">{{ item.sizeFormatted }}</span>
                  <span class="file-date">{{ formatDate(item.modified) }}</span>
                </div>
              </div>
              <div class="file-actions" @click.stop>
                <button v-if="!item.is_dir" class="action-icon-btn" @click="downloadFile(item)" title="下载" aria-label="下载">
                  <i class="fa-solid fa-download"></i>
                </button>
              </div>
            </div>
          </transition-group>
        </div>
      </div>
    </div>

    <transition name="slide-right">
      <div v-if="showHistory" class="history-panel" role="region" aria-label="访问历史">
        <div class="history-header">
          <h3><i class="fa-solid fa-clock-rotate-left"></i> 访问历史</h3>
          <button class="action-icon-btn" @click="showHistory = false" aria-label="关闭访问历史"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div v-if="historyList.length === 0" class="empty-state" style="padding: 30px 10px;">
          <span class="empty-state-text">暂无历史记录</span>
        </div>
        <div v-else class="history-list scrollbar-thin">
          <div
            v-for="(h, idx) in historyList"
            :key="idx"
            class="history-item"
            role="button"
            tabindex="0"
            @keydown.enter.prevent="navigateTo(h.path)"
            @keydown.space.prevent="navigateTo(h.path)"
            @click="navigateTo(h.path)"
          >
            <div class="history-icon"><i class="fa-solid fa-folder"></i></div>
            <div class="history-info">
              <div class="history-name">{{ h.name || '根目录' }}</div>
              <div class="history-path">{{ h.path || '/' }}</div>
            </div>
            <div class="history-count">{{ h.count }}次</div>
          </div>
        </div>
        <div class="history-footer">
          <button class="btn-secondary" style="width:100%" @click="clearHistory">清除历史</button>
        </div>
      </div>
    </transition>

    <transition name="preview-slide">
      <div v-if="previewVisible && previewType !== 'html'" ref="previewDialog" class="preview-overlay" :class="{ 'is-media': previewType === 'image' || previewType === 'video' || previewType === 'audio' }" role="dialog" aria-modal="true" tabindex="-1" :aria-label="previewItem ? previewItem.name : '资源预览'" @keydown="onPreviewKeydown">
        <header class="preview-toolbar">
          <span class="preview-title" :title="previewItem ? previewItem.name : ''">{{ previewItem ? previewItem.name : '' }}</span>
          <div v-optical-glass="{ variant: 'clear' }" class="preview-tools" role="group" aria-label="文件预览操作">
            <button type="button" class="viewer-button" @click="downloadFile(previewItem, previewFilePath)" title="下载" aria-label="下载"><i class="fa-solid fa-download" aria-hidden="true"></i></button>
            <button type="button" class="viewer-button" @click="closePreview" title="关闭" aria-label="关闭预览"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
          </div>
        </header>
        <div class="preview-stage" :class="{ 'has-image-tools': previewType === 'image' }" ref="previewBody">
          <div v-if="previewError" class="preview-state" role="alert">
            <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i><p>{{ previewError }}</p>
            <button type="button" class="viewer-retry" aria-label="重试预览" @click="retryPreview">重试</button>
          </div>
          <div v-if="previewLoading || (previewMediaLoading && !previewError)" class="preview-state preview-loading-state" role="status"><div class="loading-spinner"></div><p>加载预览…</p></div>
          <!-- 播放容器常驻，错误及等待提示不会销毁 video.js 的重试链路。 -->
          <div v-if="previewType === 'video'" ref="videoContainer" class="video-js-container"></div>
          <div v-else-if="previewType === 'image'" class="preview-image-wrap" @wheel.prevent="onImageWheel" :class="{ 'media-hidden': !!previewError }">
            <img :key="previewUrl" ref="previewImage" :src="previewUrl" :alt="previewItem ? previewItem.name : '文件预览'" class="preview-img" :class="{ 'is-quarter-turned': imageRotation % 180 !== 0 }" :style="imageTransformStyle" @load="onPreviewReady" @error="onPreviewError" @mousedown.prevent="startImageDrag" draggable="false" />
          </div>
          <div v-else-if="previewType === 'audio'" class="preview-audio-wrap">
            <div class="audio-visual"><i class="fa-solid fa-music" aria-hidden="true"></i></div>
            <p class="audio-info">{{ previewItem ? previewItem.name : '' }}</p>
            <audio :key="previewUrl" ref="previewAudio" :src="previewUrl" controls class="preview-audio" preload="metadata" @loadeddata="onPreviewReady" @canplay="onPreviewReady" @playing="onPreviewReady" @error="onPreviewError"></audio>
          </div>
          <div v-else-if="!previewLoading && !previewError && (previewType === 'markdown' || previewType === 'text')" class="preview-reading">
            <article v-if="previewType === 'markdown'" class="preview-markdown" v-html="previewMarkdownHtml"></article>
            <div v-else class="preview-text"><pre>{{ previewTextContent }}</pre></div>
          </div>
          <div v-else-if="!previewLoading && !previewError" class="preview-state preview-unsupported">
            <i class="fa-solid fa-file-circle-question" aria-hidden="true"></i><p>此文件类型暂不支持预览</p>
            <button type="button" class="viewer-retry" @click="downloadFile(previewItem, previewFilePath)">下载文件</button>
          </div>
        </div>
        <div v-if="previewType === 'image'" class="preview-image-toolbar">
          <div v-optical-glass="{ variant: 'clear' }" class="preview-tools" role="group" aria-label="图片操作">
            <button type="button" class="viewer-button" @click="zoomOut" :disabled="imageScale <= .25" title="缩小" aria-label="缩小"><i class="fa-solid fa-magnifying-glass-minus" aria-hidden="true"></i></button>
            <span class="preview-scale" aria-live="polite">{{ Math.round(imageScale * 100) }}%</span>
            <button type="button" class="viewer-button" @click="zoomIn" :disabled="imageScale >= 5" title="放大" aria-label="放大"><i class="fa-solid fa-magnifying-glass-plus" aria-hidden="true"></i></button>
            <span class="viewer-divider" aria-hidden="true"></span>
            <button type="button" class="viewer-button" @click="rotateImage" title="旋转" aria-label="旋转"><i class="fa-solid fa-rotate-right" aria-hidden="true"></i></button>
            <button type="button" class="viewer-button" @click="resetImageTransform" title="复位" aria-label="复位"><i class="fa-solid fa-expand" aria-hidden="true"></i></button>
          </div>
        </div>
      </div>
    </transition>

    <transition name="modal-fade">
      <div v-if="showCreateFolder" class="modal-overlay" @click.self="showCreateFolder = false">
        <div ref="folderDialog" class="modal-card" role="dialog" aria-modal="true" tabindex="-1" aria-label="新建文件夹">
          <h3 class="modal-title">新建文件夹</h3>
          <input v-model="newFolderName" type="text" aria-label="文件夹名称" placeholder="文件夹名称" class="modal-input" @keyup.enter="createFolder" />
          <div class="modal-actions">
            <button class="btn-secondary" @click="showCreateFolder = false">取消</button>
            <button class="btn-primary" @click="createFolder">创建</button>
          </div>
        </div>
      </div>
    </transition>
  </div>
</template>

<script>
import AppNavBar from '@/components/AppNavBar.vue';
import { bindControlledDialog, releaseControlledDialogs } from '@/utils/dialog-focus';
import api from '@/utils/api';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import LatexRenderer from '@/utils/latex-renderer';
import 'katex/dist/katex.min.css';
// video.js 与插件改为按需加载（见下方 _loadVideoJs）：只是浏览文件/图片列表时
// 不该下载这 ~900KB。CSS 保留静态（体积很小，且播放器骨架需要它）。
import 'video.js/dist/video-js.css';
import 'videojs-mobile-ui/dist/videojs-mobile-ui.css';

var _videojsLib = null;
var _videojsLoading = null;

// 动态装载 video.js + 移动端 UI + VHS，返回 videojs 构造函数。
// 失败不缓存结果，允许下次点击重试。
function _loadVideoJs() {
  if (_videojsLib) return Promise.resolve(_videojsLib);
  if (_videojsLoading) return _videojsLoading;
  _videojsLoading = Promise.all([
    import('video.js'),
    import('videojs-mobile-ui'),
    import('@videojs/http-streaming')
  ]).then(function(mods) {
    return (mods[0] && mods[0].default) || mods[0];
  }).catch(function(e) {
    _videojsLoading = null;
    throw e;
  });
  return _videojsLoading;
}

var HISTORY_KEY = 'resource_visit_history';

function loadHistory() {
  try {
    var raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveHistory(list) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch (e) {}
}

export default {
  name: 'Resource',
  components: { AppNavBar: AppNavBar },
  data: function() {
    return {
      currentPath: '',
      files: [],
      breadcrumbs: [],
      loading: false,
      error: '',
      searchQuery: '',
      searchType: '',
      searchResults: null,
      previewVisible: false,
      previewItem: null,
      previewFilePath: '',
      previewType: '',
      previewUrl: '',
      previewTextContent: '',
      previewHtmlContent: '',
      previewMarkdownHtml: '',
      previewLoading: false,
      previewError: '',
      previewMediaLoading: false,
      previewFullscreen: false,
      imageScale: 1,
      imageRotation: 0,
      imageOffsetX: 0,
      imageOffsetY: 0,
      isDragging: false,
      dragStartX: 0,
      dragStartY: 0,
      dragOffsetX: 0,
      dragOffsetY: 0,
      showCreateFolder: false,
      newFolderName: '',
      showHistory: false,
      historyList: loadHistory(),
      _videoPlayer: null,
      _mkvFallbackUrl: null
    };
  },
  computed: {
    isAdmin: function() {
      var user = this.$store.state.auth.user;
      if (!user) return false;
      return user.is_admin === 1;
    },
    imageTransformStyle: function() {
      return {
        transform: 'translate(' + this.imageOffsetX + 'px, ' + this.imageOffsetY + 'px) scale(' + this.imageScale + ') rotate(' + this.imageRotation + 'deg)',
        cursor: this.isDragging ? 'grabbing' : 'grab',
        transition: this.isDragging ? 'none' : 'transform var(--duration-normal) var(--ease-standard)'
      };
    }
  },
  watch: {
    showCreateFolder: function(value) { bindControlledDialog(this, 'folder', value, 'folderDialog', function() { this.showCreateFolder = false; }); },
    previewVisible: function(value) { bindControlledDialog(this, 'preview', value, 'previewDialog', this.closePreview); }
  },
  mounted: function() {
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', this.updateImageFrame, { passive: true });
    this.loadFiles('');
    // 空闲预取播放器（~900KB）：放在首屏文件列表之后，不抢带宽；
    // 用户点开视频时通常已就绪，不会看到「正在准备播放器」。
    this._videojsPrefetch = setTimeout(function() {
      _loadVideoJs().catch(function() {});
    }, 1500);
  },
  beforeDestroy: function() {
    if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('resize', this.updateImageFrame);
    this._previewRequest = (this._previewRequest || 0) + 1;
    releaseControlledDialogs(this);
    if (this._videojsPrefetch) {
      clearTimeout(this._videojsPrefetch);
      this._videojsPrefetch = null;
    }
    if (this._dragMoveHandler) {
      document.removeEventListener('mousemove', this._dragMoveHandler);
      this._dragMoveHandler = null;
    }
    if (this._dragUpHandler) {
      document.removeEventListener('mouseup', this._dragUpHandler);
      this._dragUpHandler = null;
    }
    this._disposeVideoPlayer();
    this.releasePreviewAudio();
  },
  methods: {
    loadFiles: function(dirPath) {
      var self = this;
      self.loading = true;
      self.error = '';
      self.searchResults = null;
      self.currentPath = dirPath;
      api.get('/resources', { params: { path: dirPath } })
        .then(function(response) {
          var data = response.data.data;
          self.files = data.files || [];
          self.breadcrumbs = data.breadcrumbs || [];
          self.loading = false;
          self.recordVisit(dirPath);
          // 深路径时地址栏自动滚到末尾，保证当前层可见
          self.$nextTick(function() {
            var bar = self.$refs.breadcrumbBar;
            if (bar) bar.scrollLeft = bar.scrollWidth;
          });
        })
        .catch(function(err) {
          self.error = (err.response && err.response.data && err.response.data.message) || '加载失败';
          self.loading = false;
        });
    },
    navigateTo: function(dirPath) {
      this.searchResults = null;
      this.showHistory = false;
      this.loadFiles(dirPath);
    },
    handleItemClick: function(item) {
      if (item.is_dir) {
        var newPath = item.path || (this.currentPath ? this.currentPath + '/' + item.name : item.name);
        this.navigateTo(newPath);
      } else {
        var filePath = item.path || (this.currentPath ? this.currentPath + '/' + item.name : item.name);
        this.previewResource(item, filePath);
      }
    },
    getIconClass: function(item) {
      if (item.is_dir) return 'fa-solid fa-folder';
      var map = {
        video: 'fa-solid fa-film', image: 'fa-solid fa-image', audio: 'fa-solid fa-file-audio',
        document: 'fa-solid fa-file-pdf', text: 'fa-solid fa-file-code', archive: 'fa-solid fa-file-zipper',
        other: 'fa-solid fa-file'
      };
      return map[item.fileType] || 'fa-solid fa-file';
    },
    getTypeLabel: function(item) {
      if (item.is_dir) return '文件夹';
      var map = {
        video: '视频', image: '图片', audio: '音频',
        document: '文档', text: '文本', archive: '压缩包', other: '文件'
      };
      return map[item.fileType] || '文件';
    },
    formatDate: function(isoStr) {
      if (!isoStr) return '';
      var d = new Date(isoStr);
      var m = (d.getMonth() + 1).toString().padStart(2, '0');
      var day = d.getDate().toString().padStart(2, '0');
      var h = d.getHours().toString().padStart(2, '0');
      var min = d.getMinutes().toString().padStart(2, '0');
      return m + '-' + day + ' ' + h + ':' + min;
    },
    closeSearch: function() {
      this.searchQuery = '';
      this.searchType = '';
      this.searchResults = null;
    },
    doSearch: function() {
      var self = this;
      if (!self.searchQuery.trim()) return;
      self.loading = true;
      api.get('/resources/search', { params: { q: self.searchQuery, type: self.searchType, path: self.currentPath } })
        .then(function(response) {
          self.searchResults = response.data.data.results || [];
          self.loading = false;
        })
        .catch(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '搜索失败', type: 'error' });
          self.loading = false;
        });
    },
    previewResource: function(item, filePath) {
      var self = this;
      self._disposeVideoPlayer();
      self.releasePreviewAudio();
      self.stopImageDrag();
      var request = self._previewRequest = (self._previewRequest || 0) + 1;
      function current() { return self.previewVisible && !self._isDestroyed && self._previewRequest === request; }
      if (!filePath) {
        filePath = self.currentPath ? self.currentPath + '/' + item.name : item.name;
      }
      self.previewItem = item;
      self.previewFilePath = filePath;
      self.previewVisible = true;
      self.previewLoading = true;
      self.previewError = '';
      self.previewMediaLoading = false;
      self.imageScale = 1;
      self.imageRotation = 0;
      self.imageOffsetX = 0;
      self.imageOffsetY = 0;
      self.previewMarkdownHtml = '';
      var ext = (item.extension || '').toLowerCase();
      self.previewType = item.fileType;
      if (ext === 'html' || ext === 'htm') {
        self.previewType = 'html';
        // HTML文件直接在当前页面跳转，不使用iframe
        var htmlUrl = '/api/resources/html-proxy?path=' + encodeURIComponent(filePath) + '&_t=' + Date.now() + (self.$store.state.auth.token ? '&token=' + encodeURIComponent(self.$store.state.auth.token) : '');
        window.location.href = htmlUrl;
        return;
      }
      if (ext === 'md' || ext === 'markdown') {
        self.previewType = 'markdown';
        api.get('/resources/preview', { params: { path: filePath } })
          .then(function(response) {
            if (!current()) return;
            var content = response.data.data.content || '';
            // 与社区同款管线：提取数学/LaTeX 占位符 → marked → 净化 → 占位符还原为 KaTeX
            var result = LatexRenderer.processContent(content, marked);
            result.html = DOMPurify.sanitize(result.html);
            self.previewType = 'markdown';
            self.previewMarkdownHtml = LatexRenderer.renderFinalHtml(result.html, result.placeholders);
            self.previewLoading = false;
          })
          .catch(function() {
            if (!current()) return;
            self.previewError = '文档加载失败，请重试';
            self.previewLoading = false;
          });
        return;
      }
      var previewableTypes = ['image', 'video', 'audio', 'text'];
      if (previewableTypes.indexOf(item.fileType) === -1) {
        self.previewType = 'unsupported';
        self.previewLoading = false;
        return;
      }
      if (item.fileType === 'text') {
        api.get('/resources/preview', { params: { path: filePath } })
          .then(function(response) {
            if (!current()) return;
            self.previewType = 'text';
            self.previewTextContent = response.data.data.content || '';
            self.previewLoading = false;
          })
          .catch(function() {
            if (!current()) return;
            self.previewError = '文档加载失败，请重试';
            self.previewLoading = false;
          });
      } else {
        self.previewType = item.fileType;
        self.previewUrl = '/api/resources/preview?path=' + encodeURIComponent(filePath) + '&_t=' + Date.now() + (self.$store.state.auth.token ? '&token=' + encodeURIComponent(self.$store.state.auth.token) : '');
        self.previewLoading = false;
        self.previewMediaLoading = true;
        if (item.fileType === 'video') {
          self.$nextTick(function() { if (current()) self._initVideoPlayer(); });
        }
      }
    },
    openPreview: function(item) {
      this.previewResource(item, null);
    },
    closePreview: function() {
      this._previewRequest = (this._previewRequest || 0) + 1;
      this.previewVisible = false;
      this._disposeVideoPlayer();
      this.releasePreviewAudio();
      this.stopImageDrag();
      this.previewItem = null;
      this.previewFilePath = '';
      this.previewType = '';
      this.previewUrl = '';
      this.previewTextContent = '';
      this.previewHtmlContent = '';
      this.previewMarkdownHtml = '';
      this.previewFullscreen = false;
      this.previewLoading = false;
      this.previewMediaLoading = false;
      this.previewError = '';
    },
    retryPreview: function() { if (this.previewItem) this.previewResource(this.previewItem, this.previewFilePath); },
    onPreviewReady: function() { if (this.previewVisible) { this.previewMediaLoading = false; this.previewError = ''; if (this.previewType === 'image') this.updateImageFrame(); } },
    onPreviewError: function() { if (this.previewVisible) { this.previewMediaLoading = false; this.previewError = '文件加载失败，请重试'; } },
    releasePreviewAudio: function() {
      var audio = this.$refs.previewAudio;
      if (audio) { try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch (e) {} }
    },
    stopImageDrag: function() {
      this.isDragging = false;
      if (this._dragMoveHandler) document.removeEventListener('mousemove', this._dragMoveHandler);
      if (this._dragUpHandler) document.removeEventListener('mouseup', this._dragUpHandler);
      this._dragMoveHandler = null; this._dragUpHandler = null;
    },
    onPreviewKeydown: function(event) {
      if (event.defaultPrevented || this.previewType !== 'image' || /^(INPUT|TEXTAREA|VIDEO|AUDIO|SELECT)$/.test((event.target || {}).tagName)) return;
      if (event.key === '+' || event.key === '=') { event.preventDefault(); this.zoomIn(); }
      else if (event.key === '-') { event.preventDefault(); this.zoomOut(); }
      else if (event.key === '0') { event.preventDefault(); this.resetImageTransform(); }
      else if (event.key === 'r' || event.key === 'R') { event.preventDefault(); this.rotateImage(); }
    },
    zoomIn: function() { this.imageScale = Math.min(this.imageScale + 0.25, 5); },
    zoomOut: function() { this.imageScale = Math.max(this.imageScale - 0.25, 0.25); },
    updateImageFrame: function() {
      var stage = this.$refs.previewBody;
      if (!stage) return;
      stage.style.setProperty('--preview-frame-width', Math.max(1, stage.clientWidth - 32) + 'px');
      stage.style.setProperty('--preview-frame-height', Math.max(1, stage.clientHeight) + 'px');
    },
    rotateImage: function() { this.updateImageFrame(); this.imageRotation = (this.imageRotation + 90) % 360; },
    resetImageTransform: function() { this.imageScale = 1; this.imageRotation = 0; this.imageOffsetX = 0; this.imageOffsetY = 0; },
    onImageWheel: function(e) {
      if (e.deltaY < 0) { this.imageScale = Math.min(this.imageScale + 0.1, 5); }
      else { this.imageScale = Math.max(this.imageScale - 0.1, 0.25); }
    },
    startImageDrag: function(e) {
      this.stopImageDrag();
      this.isDragging = true;
      this.dragStartX = e.clientX - this.imageOffsetX;
      this.dragStartY = e.clientY - this.imageOffsetY;
      var self = this;
      var onMove = function(ev) { self.imageOffsetX = ev.clientX - self.dragStartX; self.imageOffsetY = ev.clientY - self.dragStartY; };
      var onUp = function() { self.isDragging = false; document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); self._dragMoveHandler = null; self._dragUpHandler = null; };
      this._dragMoveHandler = onMove;
      this._dragUpHandler = onUp;
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    downloadFile: function(item, filePath) {
      if (!item || item.is_dir) return;
      var self = this;
      if (!filePath) {
        filePath = self.currentPath ? self.currentPath + '/' + item.name : item.name;
      }
      var downloadUrl = '/api/resources/download?path=' + encodeURIComponent(filePath) + (self.$store.state.auth.token ? '&token=' + encodeURIComponent(self.$store.state.auth.token) : '');
      self.$store.commit('toast/SHOW_TOAST', { message: '正在下载...', type: 'info' });
      fetch(downloadUrl, { credentials: 'include' })
        .then(function(response) { if (!response.ok) throw new Error('下载失败'); return response.blob(); })
        .then(function(blob) {
          var url = window.URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url; a.download = item.name;
          document.body.appendChild(a); a.click(); document.body.removeChild(a);
          window.URL.revokeObjectURL(url);
          self.$store.commit('toast/SHOW_TOAST', { message: '下载完成', type: 'success' });
        })
        .catch(function() {
          // Fallback for WebView where blob download may fail: navigate directly
          window.location.href = downloadUrl;
          self.$store.commit('toast/SHOW_TOAST', { message: '正在下载...', type: 'info' });
        });
    },
    createFolder: function() {
      var self = this;
      if (!self.newFolderName.trim()) return;
      api.post('/resources/create-folder', { parent_path: self.currentPath, folder_name: self.newFolderName.trim() })
        .then(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '创建成功', type: 'success' });
          self.showCreateFolder = false;
          self.newFolderName = '';
          self.loadFiles(self.currentPath);
        })
        .catch(function(err) {
          self.$store.commit('toast/SHOW_TOAST', { message: (err.response && err.response.data && err.response.data.message) || '创建失败', type: 'error' });
        });
    },
    recordVisit: function(dirPath) {
      var list = loadHistory();
      var name = dirPath ? dirPath.split('/').pop() : '根目录';
      if (dirPath === 'videos' || dirPath === 'music' || dirPath.startsWith('videos/') || dirPath.startsWith('music/')) {
        return;
      }
      var found = false;
      for (var i = 0; i < list.length; i++) {
        if (list[i].path === dirPath) {
          list[i].count = (list[i].count || 0) + 1;
          list[i].lastVisit = Date.now();
          list.splice(0, 0, list.splice(i, 1)[0]);
          found = true;
          break;
        }
      }
      if (!found) { list.unshift({ path: dirPath, name: name, count: 1, lastVisit: Date.now() }); }
      if (list.length > 50) list = list.slice(0, 50);
      saveHistory(list);
      this.historyList = list;
    },
    clearHistory: function() { localStorage.removeItem(HISTORY_KEY); this.historyList = []; },
    _initVideoPlayer: function() {
      var self = this;
      if (!self.previewVisible || self.previewType !== 'video' || self._isDestroyed) return;
      var request = self._previewRequest;
      self._disposeVideoPlayer();
      var container = self.$refs.videoContainer;
      if (!container) return;
      // 库未就绪：先加载再重入（下面的初始化逻辑完全不变）。
      // 进应用 1.5s 后已空闲预取过，正常点击视频时这里是命中缓存、同步通过。
      if (!_videojsLib) {
        _loadVideoJs().then(function(lib) {
          _videojsLib = lib;
          if (!self._isDestroyed && self.previewVisible && self.previewType === 'video' && self._previewRequest === request) self._initVideoPlayer();
        }).catch(function(e) {
          if (!self.previewVisible || self._previewRequest !== request) return;
          self.onPreviewError();
          console.error('[Video] 播放器加载失败', e);
          self.$store.commit('toast/SHOW_TOAST', { message: '播放器加载失败，请检查网络后重试', type: 'error' });
        });
        return;
      }
      try {
        var videojs = _videojsLib;
        container.innerHTML = '';

        var videoEl = document.createElement('video');
        videoEl.className = 'video-js vjs-default-skin vjs-big-play-centered';
        videoEl.setAttribute('playsinline', '');
        videoEl.setAttribute('webkit-playsinline', '');
        videoEl.setAttribute('x5-playsinline', '');
        videoEl.setAttribute('x5-video-player-type', 'h5');
        videoEl.setAttribute('preload', 'metadata');
        container.appendChild(videoEl);

        // MKV → 需预转码为 MP4（运行 Resources/视频批量转码MKV.bat）
        // 其他格式 → 直链播放
        var extFromItem = (self.previewItem && self.previewItem.extension || '').toLowerCase();
        var extFromPath = (self.previewFilePath || '').toLowerCase();
        var isMkv = extFromItem === 'mkv' || extFromPath.endsWith('.mkv');
        var videoSrc, videoType;

        if (isMkv) {
          // 尝试同名 MP4，如果存在则播放
          var mp4Path = self.previewFilePath.replace(/\.mkv$/i, '.mp4');
          videoSrc = '/api/resources/preview?path=' + encodeURIComponent(mp4Path) + '&_t=' + Date.now();
          videoType = 'video/mp4';
          // 同时提供原始流媒体转码作为回退（需 server 端 ffmpeg + 硬件加速）
          self._mkvFallbackUrl = '/api/resources/stream?path=' + encodeURIComponent(self.previewFilePath) + '&_t=' + Date.now();
        } else {
          videoSrc = self.previewUrl;
          videoType = self._getVideoMimeType(self.previewItem);
          self._mkvFallbackUrl = null;
        }

        var player = self._videoPlayer = videojs(videoEl, {
          controls: true,
          autoplay: false,
          preload: 'metadata',
          fill: true,
          fluid: false,
          touchUi: true,
          playbackRates: [0.5, 1, 1.25, 1.5, 2],
          // VHS 配置：处理流式视频的超时和重试
          html5: {
            vhs: {
              // 允许足够长的时间等待 ffmpeg 生成数据
              segmentRequestTimeout: 30000,
              bandwidthVariance: 1.2,
              useBandwidthFromLocalStorage: false
            },
            // 原生 HLS 回退（Safari）
            nativeAudioTracks: false,
            nativeVideoTracks: false
          },
          controlBar: {
            children: [
              'playToggle',
              'volumePanel',
              'currentTimeDisplay',
              'timeDivider',
              'durationDisplay',
              'progressControl',
              'playbackRateMenuButton'
            ]
          },
          sources: [{ src: videoSrc, type: videoType }],
          userActions: { hotkeys: true }
        });
        // 移动端手势支持
        self._videoPlayer.mobileUi({
          fullscreen: {
            enterOnRotate: false,
            exitOnRotate: false,
            lockOnRotate: false,
            swipeToFullscreen: false,
            swipeFromFullscreen: false
          },
          touchControls: {
            seekSeconds: 10,
            tapTimeout: 300,
            disableOnEnd: false
          }
        });
        // MKV 文件：尝试同名 MP4 → 失败则回退到实时转码
        var mkvRetryCount = 0;
        self._videoPlayer.on('loadeddata', function() { if (self._videoPlayer === player) self.onPreviewReady(); });
        self._videoPlayer.on('canplay', function() { if (self._videoPlayer === player) self.onPreviewReady(); });
        self._videoPlayer.on('error', function() {
          if (!self.previewVisible || self._videoPlayer !== player) return;
          var error = self._videoPlayer.error();
          // MKV 同名 MP4 不存在 → 自动回退到实时转码
          if (isMkv && self._mkvFallbackUrl && mkvRetryCount === 0 && error && error.code === 4) {
            mkvRetryCount++;
            console.log('[MKV] MP4 not found, trying stream fallback...');
            self._videoPlayer.src({ src: self._mkvFallbackUrl, type: 'video/mp4' });
            var play = self._videoPlayer.play();
            if (play && play.catch) play.catch(function() {});
            return;
          }
          self.onPreviewError();
          if (error && error.code === 2) {
            self.$store.commit('toast/SHOW_TOAST', {
              message: '网络错误：请检查服务器连接', type: 'error'
            });
          } else if (error && error.code === 4) {
            self.$store.commit('toast/SHOW_TOAST', {
              message: isMkv ? '此 MKV 未转码且实时转码失败。请在服务器运行"视频批量转码MKV.bat"转为 MP4 后播放。' : '视频格式不支持或文件已损坏',
              type: 'error'
            });
          } else {
            self.$store.commit('toast/SHOW_TOAST', {
              message: isMkv ? 'MKV 播放失败，请先转为 MP4' : '视频加载失败',
              type: 'error'
            });
          }
          console.error('[Video Error]', error);
        });
      } catch (error) {
        // 初始化或插件异常也留在可重试的预览中，不让页面抛出未处理错误。
        self._disposeVideoPlayer();
        self.onPreviewError();
      }
    },
    _disposeVideoPlayer: function() {
      if (this._videoPlayer) {
        try { this._videoPlayer.dispose(); } catch (e) {}
        this._videoPlayer = null;
      }
      // 清理容器中的残留 DOM 元素
      var container = this.$refs.videoContainer;
      if (container) {
        container.innerHTML = '';
      }
    },
    _getVideoMimeType: function(item) {
      if (!item) return 'video/mp4';
      var ext = (item.extension || '').toLowerCase();
      var map = {
        mp4: 'video/mp4', webm: 'video/webm', ogg: 'video/ogg', ogv: 'video/ogg',
        m3u8: 'application/x-mpegURL', mov: 'video/mp4', mkv: 'video/x-matroska',
        avi: 'video/mp4', flv: 'video/x-flv', ts: 'video/mp2t'
      };
      return map[ext] || 'video/mp4';
    }
  }
};
</script>

<style scoped>
/* 内容清晰、工具轻盈；导航高度由 AppNavBar 自身提供。 */
.resource-page { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--bg-color); color: var(--text-primary); position: relative; font-size: 15px; line-height: 24px; letter-spacing: 0; }
button, input, select { font: inherit; }
button { min-width: 44px; min-height: 44px; cursor: pointer; border: 0; }
.resource-page button:focus, .resource-page input:focus, .resource-page select:focus, .file-item:focus, .history-item:focus { outline: 2px solid var(--ci-link-text); outline-offset: 2px; }
.resource-page button:disabled { opacity: .5; cursor: default; }
.resource-body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; padding: 4px 20px 16px; }
.resource-heading { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; padding: 0 4px 12px; }
.resource-heading h2 { margin: 0; font-size: 26px; line-height: 32px; font-weight: 700; }
.resource-heading p { margin: 2px 0 0; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.resource-count { margin-left: 16px; padding: 4px 12px; border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--ci-secondary-text); font-size: 13px; white-space: nowrap; }
.search-input::placeholder { color: var(--ci-secondary-text); opacity: 1; }
.breadcrumb-bar { display: flex; align-items: center; flex-shrink: 0; min-height: 52px; padding: 4px 8px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group) var(--ci-radius-group) 0 0; background: var(--card-bg); overflow-x: auto; white-space: nowrap; scrollbar-width: none; }
.breadcrumb-bar::-webkit-scrollbar { display: none; }
.breadcrumb-group { display: flex; align-items: center; flex-shrink: 0; }
.breadcrumb-crumb { display: flex; align-items: center; max-width: 240px; padding: 8px 12px; border-radius: var(--ci-radius-row); background: transparent; color: var(--ci-secondary-text); overflow: hidden; text-overflow: ellipsis; }
.breadcrumb-crumb:hover, .breadcrumb-crumb.active { background: var(--primary-light); color: var(--ci-link-text); }
.breadcrumb-crumb.active { font-weight: 600; }
.breadcrumb-sep { padding: 0 2px; color: var(--ci-secondary-text); font-size: 11px; }
.loading-area, .error-area, .empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 148px; padding: 24px; text-align: center; color: var(--ci-secondary-text); }
.loading-area > * + *, .error-area > * + *, .empty-state > * + * { margin-top: 12px; }
.error-area p { margin: 12px 0; overflow-wrap: anywhere; }
.error-icon, .empty-state-icon { font-size: 32px; color: var(--ci-link-text); }
.empty-state-text { font-size: 15px; line-height: 24px; color: var(--ci-secondary-text); }
.search-header { display: flex; justify-content: space-between; align-items: center; padding: 0 8px 8px; font-size: 13px; color: var(--ci-secondary-text); }
.btn-text { padding: 8px 12px; border-radius: var(--ci-radius-control); background: var(--primary-light); color: var(--ci-link-text); }
.file-list-area { flex: 1; min-height: 0; overflow-y: auto; padding: 12px; border: 1px solid var(--ci-divider); border-top: 0; border-radius: 0 0 var(--ci-radius-group) var(--ci-radius-group); background: var(--card-bg); -webkit-overflow-scrolling: touch; }
.file-grid { width: 100%; }
.file-grid-inner, .file-grid-search { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-gap: 8px; }
.file-item { display: flex; align-items: center; min-width: 0; min-height: 76px; padding: 10px 12px; border-radius: var(--ci-radius-row); border: 1px solid var(--ci-divider); background: var(--card-bg); cursor: pointer; transition: transform .18s ease, opacity .18s ease; }
.file-item:hover, .file-item:focus-within { background: var(--primary-lighter); }
.file-item:active { transform: scale(.99); }
.file-icon { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; margin-right: 12px; border-radius: var(--ci-radius-row); background: var(--primary-light); color: var(--ci-link-text); font-size: 20px; flex-shrink: 0; }
.file-icon.folder, .file-icon.archive { background: rgba(var(--warning-rgb), .12); color: var(--warning-color); }
.file-icon.video, .file-icon.document { background: rgba(var(--danger-rgb), .10); color: var(--danger-color); }
.file-icon.image { background: rgba(var(--success-rgb), .12); color: var(--success-color); }
.file-icon.audio { background: rgba(var(--accent-ai-rgb), .12); color: var(--accent-ai); }
.file-info { flex: 1; min-width: 0; }
.file-name { display: block; color: var(--text-primary); font-size: 15px; line-height: 24px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.folder-badge { display: inline-block; margin-right: 4px; padding: 0 5px; border-radius: var(--radius-xs); background: var(--primary-light); color: var(--ci-link-text); font-size: 11px; font-weight: 500; }
.file-meta { display: flex; align-items: center; min-width: 0; margin-top: 2px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.file-meta > * + * { margin-left: 8px; }
.file-type-label { flex-shrink: 0; font-size: 12px; color: var(--ci-secondary-text); }
.file-date, .file-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.file-size { flex-shrink: 0; }
.file-actions { display: flex; flex-shrink: 0; margin-left: 8px; }
.action-icon-btn, .nav-action-btn { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-link-text); font-size: 16px; }
.action-icon-btn:hover, .nav-action-btn:hover { background: var(--primary-light); }
/* Quick Look：深色媒体舞台与稳定阅读面分开，只有独立工具组接光学材质。 */
.preview-overlay { --ci-glass-fill: var(--ci-panel-fill); position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 10002; display: flex; flex-direction: column; min-height: 0; overflow: hidden; background: var(--bg-color); color: var(--text-primary); }
.preview-overlay.is-media { --text-primary: #fff; --ci-secondary-text: #c7c7cc; --bg-secondary: #1c1c1e; --ci-glass-fill: rgba(28, 28, 30, var(--ci-panel-tint, .6)); --ci-panel-fill: rgba(28, 28, 30, var(--ci-panel-tint, .6)); --ci-glass-border: rgba(255, 255, 255, .22); --ci-glass-shadow: 0 3px 16px rgba(0, 0, 0, .22), inset 0 .5px 0 rgba(255, 255, 255, .24), inset 0 -.5px 0 rgba(255, 255, 255, .06); background: #000; color: #fff; }
.preview-toolbar { display: flex; align-items: center; flex-shrink: 0; min-height: 64px; padding: 8px 16px; box-sizing: border-box; }
.preview-title { flex: 1; min-width: 0; margin-right: 16px; overflow: hidden; color: inherit; font-size: 15px; line-height: 24px; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
.preview-tools { display: flex; align-items: center; flex-shrink: 0; padding: 2px; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-glass-fill); color: var(--text-primary); }
.viewer-button { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--ci-radius-control); background: transparent; color: inherit; font-size: 18px; }
.preview-overlay .viewer-button:focus, .preview-overlay .viewer-retry:focus { outline: 2px solid currentColor; outline-offset: -2px; }
.viewer-button:hover { background: rgba(118, 118, 128, .16); }
.preview-scale { min-width: 48px; font-size: 13px; font-variant-numeric: tabular-nums; text-align: center; }
.viewer-divider { width: 1px; height: 20px; margin: 0 6px; background: var(--ci-divider); }
.is-media .viewer-divider { background: rgba(255, 255, 255, .22); }
.preview-stage { position: relative; display: flex; align-items: stretch; justify-content: center; flex: 1; min-height: 0; min-width: 0; overflow: hidden; }
.preview-stage.has-image-tools { margin-bottom: 76px; }
.preview-image-wrap { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; min-width: 0; overflow: hidden; -webkit-user-select: none; user-select: none; }
.preview-img { display: block; max-width: calc(100% - 32px); max-height: 100%; object-fit: contain; }
.preview-img.is-quarter-turned { max-width: var(--preview-frame-height); max-height: var(--preview-frame-width); }
.media-hidden { visibility: hidden; }
.preview-image-toolbar { position: absolute; bottom: calc(16px + env(safe-area-inset-bottom, 0px)); left: 50%; z-index: 4; transform: translateX(-50%); }
.video-js-container { width: 100%; height: 100%; min-height: 0; background: #000; }
/* video.js 皮肤：与宿主预览层（client/src/components/ImagePreview.vue）同一套令牌与几何。
   - 材质：--ci-glass-fill 着色 + --ci-glass-border 描边 + --ci-glass-shadow 内高光；
   - 全站静态材质，禁止 backdrop-filter（平板上每帧重采样会掉帧）；
   - 几何：48px 胶囊、内距 2px、控件 44px，等同宿主的一枚悬浮工具组。
   market 应用里 --ci-glass-* 由 .preview-overlay.is-media 就地锁成暗色档，
   这里不再猜宿主主题。 */
.video-js-container >>> .video-js { width: 100%; height: 100%; background: #000; color: #fff; }
.video-js-container >>> .vjs-tech { object-fit: contain; }
/* 错误统一走宿主的 .preview-state 中文卡片；video.js 自带的英文错误浮层要关掉 */
.video-js-container >>> .vjs-error-display { display: none; }
.video-js-container >>> .vjs-control-bar { left: calc(16px + env(safe-area-inset-left, 0px)); right: calc(16px + env(safe-area-inset-right, 0px)); bottom: calc(12px + env(safe-area-inset-bottom, 0px)); width: auto; height: 48px; min-height: 48px; padding: 2px; box-sizing: border-box; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-glass-fill); box-shadow: var(--ci-glass-shadow); color: #fff; font-size: 11px; }
.video-js-container >>> .vjs-control { min-width: 44px; min-height: 44px; color: #fff; border-radius: var(--ci-radius-control); }
.video-js-container >>> .vjs-control:hover { background: rgba(255, 255, 255, .12); }
.video-js-container >>> .vjs-menu-item { min-height: 44px; }
.video-js-container >>> .vjs-control:focus, .video-js-container >>> [tabindex]:focus { outline: 2px solid #fff; outline-offset: -2px; }
/* 图标：VideoJS 字体在 em 框里只占六成，且 play 比 volume 小一圈；
   换站内统一的 FontAwesome 字形，18px 与图片底栏一致 */
.video-js-container >>> .vjs-icon-placeholder::before { font-size: 24px; line-height: 44px; }
.video-js-container >>> .vjs-play-control .vjs-icon-placeholder::before { font-family: 'Font Awesome 6 Free'; font-weight: 900; font-size: 18px; content: '\f04b'; }
.video-js-container >>> .vjs-play-control.vjs-playing .vjs-icon-placeholder::before { content: '\f04c'; }
.video-js-container >>> .vjs-play-control.vjs-ended .vjs-icon-placeholder::before { content: '\f01e'; }
.video-js-container >>> .vjs-volume-panel .vjs-icon-placeholder::before { font-family: 'Font Awesome 6 Free'; font-weight: 900; font-size: 18px; content: '\f028'; }
.video-js-container >>> .vjs-vol-0 .vjs-icon-placeholder::before { content: '\f6a9'; }
.video-js-container >>> .vjs-time-control { display: flex; align-items: center; min-width: 0; padding: 0 6px; color: #fff; font-size: 12px; line-height: 44px; font-variant-numeric: tabular-nums; }
.video-js-container >>> .vjs-time-divider { min-width: 0; padding: 0; line-height: 44px; }
/* 进度/音量：4px 细条 + 胶囊端点；缓冲色用白 18%，不用 video.js 的蓝灰 */
.video-js-container >>> .vjs-progress-control { min-width: 72px; padding: 0 8px; }
.video-js-container >>> .vjs-progress-holder { height: 4px; border-radius: var(--radius-pill); background: rgba(255, 255, 255, .24); }
.video-js-container >>> .vjs-load-progress,
.video-js-container >>> .vjs-load-progress div { border-radius: var(--radius-pill); background: rgba(255, 255, 255, .18); }
.video-js-container >>> .vjs-play-progress { border-radius: var(--radius-pill); background: #fff; }
/* 进度圆点用 CSS 画圆：\f111 在 12px 下是竖椭圆 */
.video-js-container >>> .vjs-play-progress::before { content: ''; top: 50%; right: -6px; width: 12px; height: 12px; margin-top: -6px; border-radius: 50%; background: #fff; font-size: 0; }
/* 音量：常显一条与进度条同规格的 4px 滑条（含白色圆点）。
   video.js 默认把滑条收成 1px + opacity 0，hover 时再把面板从 4em 撑到 10em；
   这里固定面板宽度 = 静音键 44px + 滑条 72px，悬停不再改变控制栏布局。 */
.video-js-container >>> .vjs-volume-panel.vjs-volume-panel-horizontal { width: 116px; transition: none; }
.video-js-container >>> .vjs-volume-panel.vjs-volume-panel-horizontal .vjs-volume-control.vjs-volume-horizontal { display: flex; align-items: center; justify-content: center; width: 72px; height: 44px; margin: 0; padding: 0 8px; box-sizing: border-box; visibility: visible; opacity: 1; position: relative; transition: none; }
.video-js-container >>> .vjs-volume-bar.vjs-slider-horizontal { width: 100%; height: 4px; margin: 0; border-radius: var(--radius-pill); background: rgba(255, 255, 255, .24); }
.video-js-container >>> .vjs-volume-level { height: 4px; border-radius: var(--radius-pill); background: #fff; }
.video-js-container >>> .vjs-volume-level::before { content: ''; top: 50%; right: -6px; width: 12px; height: 12px; margin-top: -6px; border-radius: 50%; background: #fff; font-size: 0; }
.video-js-container >>> .vjs-playback-rate { min-width: 44px; }
.video-js-container >>> .vjs-playback-rate .vjs-playback-rate-value { line-height: 44px; font-size: 12px; font-variant-numeric: tabular-nums; }
.video-js-container >>> .vjs-big-play-button { top: 50%; left: 50%; width: 56px; height: 56px; margin: 0; border: .5px solid var(--ci-glass-border); border-radius: 50%; background: var(--ci-glass-fill); box-shadow: var(--ci-glass-shadow); transform: translate(-50%, -50%); line-height: 54px; }
.video-js-container >>> .vjs-big-play-button .vjs-icon-placeholder::before { font-family: 'Font Awesome 6 Free'; font-weight: 900; font-size: 22px; line-height: 54px; content: '\f04b'; }
/* 倍速菜单：同一张玻璃，右对齐浮在控制条上方 8px，选中态半透明白。
   video.js 默认的 margin-bottom + 菜单内容 bottom 偏移会把弹层顶到 38px 开外，
   15em 的 max-height 还会把 0.5x 裁掉 —— 一并清零/放开，与宿主预览同一套几何。 */
.video-js-container >>> .vjs-menu { right: 0; left: auto; bottom: calc(100% + 8px); width: 92px; margin-bottom: 0; }
.video-js-container >>> .vjs-menu-content { bottom: 0; max-height: none; overflow: hidden; width: 100%; min-width: 0; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-group); background: var(--ci-glass-fill); box-shadow: var(--ci-glass-shadow); }
/* 与宿主预览层同源：焦点态不写背景（全站焦点铁律），靠基础规则压住
   video.js 默认的蓝灰焦点底色；hover / selected 用更高特异性各自覆盖。 */
.video-js-container >>> .vjs-menu-item { display: flex; align-items: center; justify-content: center; min-height: 40px; padding: 0 14px; background: transparent; color: #fff; font-size: 13px; line-height: 40px; text-transform: none; }
.video-js-container >>> .vjs-menu-item:hover { background: rgba(255, 255, 255, .12); }
.video-js-container >>> .vjs-menu-item.vjs-selected { background: rgba(255, 255, 255, .18); color: #fff; font-weight: 600; }
/* 与宿主光学表面同一套降级：去掉着色层，直接实色 */
[data-perf='low'] .video-js-container >>> .vjs-control-bar,
[data-glass='flat'] .video-js-container >>> .vjs-control-bar,
[data-glass-transparency='fully-tinted'] .video-js-container >>> .vjs-control-bar { background: var(--bg-secondary); }
/* 窄屏：收起音量面板，把宽度让给进度条 */
@media (max-width: 700px) {
  .video-js-container >>> .vjs-volume-panel { display: none; }
  .video-js-container >>> .vjs-time-control { padding: 0 4px; font-size: 11px; }
  .video-js-container >>> .vjs-playback-rate { min-width: 36px; }
  .video-js-container >>> .vjs-control-bar { left: calc(12px + env(safe-area-inset-left, 0px)); right: calc(12px + env(safe-area-inset-right, 0px)); }
}
.preview-audio-wrap { display: flex; align-items: center; justify-content: center; flex-direction: column; align-self: center; width: 500px; max-width: calc(100% - 48px); padding: 24px 0; color: #fff; }
.audio-visual { margin-bottom: 24px; color: #c7c7cc; font-size: 56px; line-height: 64px; }
.audio-info { margin: 0 0 24px; color: #fff; font-size: 20px; line-height: 28px; font-weight: 600; text-align: center; overflow-wrap: anywhere; }
.preview-audio { width: 100%; min-height: 44px; }
.preview-state { position: absolute; top: 50%; left: 50%; z-index: 3; display: flex; align-items: center; flex-direction: column; width: calc(100% - 48px); max-width: 480px; padding: 24px; border-radius: var(--ci-radius-group); background: var(--card-bg); color: var(--text-primary); transform: translate(-50%, -50%); text-align: center; box-sizing: border-box; }
.is-media .preview-state { background: #000; color: #fff; }
.preview-state > i { margin-bottom: 12px; font-size: 36px; }
.preview-state p { margin: 12px 0; font-size: 15px; line-height: 24px; overflow-wrap: anywhere; }
.preview-loading-state { pointer-events: none; }
.preview-loading-state .loading-spinner { width: 28px; height: 28px; border: 2px solid var(--ci-divider); border-top-color: currentColor; border-radius: 50%; }
.viewer-retry { min-width: 44px; min-height: 44px; margin-top: 8px; padding: 8px 20px; border: 0; border-radius: var(--ci-radius-control); background: rgba(118, 118, 128, .16); color: inherit; }
.preview-reading { width: 100%; height: 100%; overflow-y: auto; background: var(--card-bg); color: var(--text-primary); }
.preview-markdown, .preview-text { width: 100%; max-width: 900px; margin: 0 auto; padding: 32px 40px 64px; color: var(--text-primary); font-size: 16px; line-height: 28px; overflow-wrap: anywhere; box-sizing: border-box; }
.preview-text pre { margin: 0; font-family: 'SF Mono', 'Consolas', monospace; font-size: 15px; line-height: 26px; white-space: pre-wrap; word-break: break-word; }
.preview-markdown >>> h1 { margin: 0 0 24px; font-size: 30px; line-height: 40px; }
.preview-markdown >>> h2 { margin: 32px 0 16px; font-size: 24px; line-height: 32px; }
.preview-markdown >>> h3 { margin: 24px 0 12px; font-size: 20px; line-height: 28px; }
.preview-markdown >>> p { margin: 12px 0; }
.preview-markdown >>> ul, .preview-markdown >>> ol { padding-left: 24px; }
.preview-markdown >>> li { margin: 6px 0; }
.preview-markdown >>> code { padding: 2px 6px; border-radius: var(--ci-radius-row); background: var(--bg-color); font-family: 'SF Mono', 'Consolas', monospace; font-size: 14px; }
.preview-markdown >>> pre { padding: 16px; overflow-x: auto; border-radius: var(--ci-radius-row); background: var(--bg-color); }
.preview-markdown >>> pre code { display: block; padding: 0; white-space: pre; word-break: normal; }
.preview-markdown >>> blockquote { margin: 20px 0; padding: 4px 20px; border-left: 3px solid var(--ci-divider); color: var(--ci-secondary-text); }
.preview-markdown >>> table { display: block; max-width: 100%; overflow-x: auto; border-collapse: collapse; }
.preview-markdown >>> th, .preview-markdown >>> td { padding: 10px 12px; border: .5px solid var(--ci-divider); text-align: left; }
.preview-markdown >>> img { display: block; max-width: 100%; height: auto; margin: 20px 0; border-radius: var(--ci-radius-row); }
.preview-markdown >>> a { color: var(--ci-link-text); text-decoration: underline; }
.preview-markdown >>> hr { margin: 32px 0; border: 0; border-top: .5px solid var(--ci-divider); }
.preview-markdown >>> .katex { font-size: 1.1em; }
.preview-markdown >>> .katex-display-wrapper, .preview-markdown >>> .katex-display, .preview-markdown >>> .katex-html { max-width: 100%; overflow-x: auto; overflow-y: hidden; }
.preview-markdown >>> .latex-error { color: var(--danger-color); }
.preview-slide-enter-active, .preview-slide-leave-active { transition: transform var(--duration-fast) var(--ease-standard); }
.preview-slide-enter, .preview-slide-leave-to { transform: translateY(12px); }
@media (max-width: 600px) { .preview-toolbar { padding: 8px 12px; } .preview-title { margin-right: 8px; } .preview-markdown, .preview-text { padding: 24px 20px 40px; } }
@media (max-height: 450px) { .preview-toolbar { min-height: 56px; padding-top: 4px; padding-bottom: 4px; } .preview-stage.has-image-tools { margin-bottom: 60px; } .preview-image-toolbar { bottom: 8px; } .audio-visual { display: none; } .audio-info { margin-bottom: 12px; } }
@media (prefers-reduced-motion: reduce) { .preview-slide-enter-active, .preview-slide-leave-active { transition: none; } }
.history-panel { position: absolute; top: 68px; right: 16px; bottom: 16px; width: 304px; max-width: calc(100% - 32px); background: var(--card-bg); border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-panel); z-index: 900; display: flex; flex-direction: column; box-shadow: var(--ci-glass-shadow); overflow: hidden; }
.history-header { display: flex; align-items: center; justify-content: space-between; padding: 8px 12px 8px 20px; border-bottom: 1px solid var(--ci-divider); }
.history-header h3 { display: flex; align-items: center; font-size: 17px; font-weight: 600; margin: 0; }
.history-header h3 i { margin-right: 8px; color: var(--ci-link-text); }
.history-list { flex: 1; min-height: 0; overflow-y: auto; padding: 8px; }
.history-item { display: flex; align-items: center; min-height: 60px; padding: 8px; border-radius: var(--ci-radius-row); cursor: pointer; }
.history-item:hover { background: var(--primary-light); }
.history-icon { width: 36px; height: 36px; margin-right: 10px; border-radius: var(--ci-radius-row); background: var(--primary-light); color: var(--ci-link-text); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.history-info { flex: 1; min-width: 0; }
.history-name, .history-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.history-name { color: var(--text-primary); font-size: 15px; }
.history-path, .history-count { font-size: 13px; color: var(--ci-secondary-text); }
.history-count { margin-left: 8px; flex-shrink: 0; }
.history-footer { padding: 12px; border-top: 1px solid var(--ci-divider); }
.modal-overlay { position: fixed; top: 0; right: 0; bottom: 0; left: 0; background: rgba(0, 0, 0, .4); z-index: 1001; display: flex; align-items: center; justify-content: center; padding: 16px; }
.modal-card { width: 380px; max-width: 100%; max-height: calc(100% - 16px); overflow-y: auto; padding: 24px; background: var(--card-bg); border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-panel); box-shadow: var(--ci-glass-shadow); }
.modal-title { margin: 0 0 16px; font-size: 22px; line-height: 28px; }
.modal-input { width: 100%; min-height: 48px; padding: 10px 14px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--bg-color); color: var(--text-primary); }
.modal-actions { display: flex; justify-content: flex-end; margin-top: 20px; }
.modal-actions > * + * { margin-left: 8px; }
.btn-primary, .btn-secondary { min-height: 44px; padding: 8px 20px; border-radius: var(--ci-radius-control); font-size: 15px; font-weight: 600; }
.btn-primary { background: var(--ci-action-fill); color: #fff; }
.btn-secondary { background: var(--primary-light); color: var(--ci-link-text); }
.slide-right-enter-active, .slide-right-leave-active, .res-list-enter-active, .res-list-leave-active, .modal-fade-enter-active, .modal-fade-leave-active { transition: transform .22s ease, opacity .22s ease; }
.slide-right-enter, .slide-right-leave-to { opacity: 0; transform: translateX(20px); }
.res-list-enter, .res-list-leave-to, .modal-fade-enter, .modal-fade-leave-to { opacity: 0; }
@media (max-width: 600px) {
  .resource-body { padding: 0 12px 12px; }
  .resource-heading h2 { font-size: 24px; }
  .file-grid-inner, .file-grid-search { grid-template-columns: minmax(0, 1fr); }
  .file-item { padding: 10px; }
  .file-meta > * + * { margin-left: 6px; }
  .file-date { display: none; }
}
@media (max-height: 450px) { .resource-heading { padding-bottom: 8px; } .resource-heading p { display: none; } .resource-heading h2 { font-size: 22px; line-height: 28px; } .history-panel { bottom: 8px; } .loading-area, .empty-state, .error-area { min-height: 112px; padding: 16px; } }
@media (prefers-reduced-motion: reduce) { .file-item, .slide-right-enter-active, .slide-right-leave-active, .res-list-enter-active, .res-list-leave-active, .modal-fade-enter-active, .modal-fade-leave-active { transition: none; } .loading-spinner { animation: none; } }

/* 标题、路径与文件在同一滚动面，旧导航区域现在可以真正显示文件内容。 */
/* 顶部让出悬浮导航带（返回键 + 导航搜索），内容滚动时才从玻璃下穿过 */
.resource-body { display: block; overflow-y: auto; -webkit-overflow-scrolling: touch; padding: calc(60px + env(safe-area-inset-top, 0px)) 20px 16px calc(20px + env(safe-area-inset-left, 0px)); }
/* 搜索框长在导航带里：与返回键同排、在云盘等操作按钮左侧 */
.resource-search { display: flex; align-items: center; box-sizing: border-box; flex: 1 1 auto; width: 100%; min-width: 0; height: 44px; margin-right: 8px; padding: 0 12px; border: 1px solid var(--ci-glass-border); border-radius: var(--radius-pill); background: var(--ci-glass-fill); pointer-events: auto; }
.resource-search > i { flex-shrink: 0; color: var(--ci-secondary-text); font-size: 15px; }
.resource-search input { flex: 1; width: 0; min-width: 0; height: 42px; margin-left: 10px; padding: 0; border: 0; background: transparent; color: var(--text-primary); font: inherit; font-size: 14px; }
.resource-search input::placeholder { color: var(--ci-secondary-text); opacity: 1; }
.resource-search input::-webkit-search-cancel-button { display: none; }
.file-list-area { flex: none; overflow-y: visible; }
@media (max-width: 700px) { .resource-search { max-width: none; margin-right: 4px; } }

</style>
