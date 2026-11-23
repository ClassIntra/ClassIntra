<template>
  <div class="cloud-drive">
    <AppNavBar title="我的云盘">
      <template slot="actions">
        <button v-if="selectMode" class="nav-action-btn" @click="exitSelectMode">取消</button>
        <button v-else class="nav-action-btn" @click="enterSelectMode" title="批量管理" aria-label="批量管理">
          <i class="fa-solid fa-list-check"></i>
        </button>
        <button class="nav-action-btn" @click="triggerUpload" title="上传" aria-label="上传">
          <i class="fa-solid fa-cloud-arrow-up"></i>
        </button>
        <button class="nav-action-btn" @click="openClussImport" title="从 Cluss 导入" aria-label="从 Cluss 导入">
          <i class="fa-solid fa-cloud-arrow-down"></i>
        </button>
        <button v-if="isAdmin" class="nav-action-btn" :class="{ 'review-active': reviewMode }" @click="toggleReviewMode" title="上传审核" aria-label="上传审核">
          <i class="fa-solid fa-shield-halved"></i>
        </button>
      </template>
    </AppNavBar>

    <div class="cloud-content">
      <div class="cloud-heading">
        <div>
          <h2>{{ reviewMode ? '上传审核' : '我的文件' }}</h2>
          <p>{{ reviewMode ? '管理班级上传内容' : '文件、分组与跨设备上传' }}</p>
        </div>
        <span v-if="!loading" class="cloud-count">{{ reviewMode ? reviewFiles.length : files.length }} 项</span>
      </div>
      <!-- 上传码卡片（审核模式下隐藏） -->
      <div v-if="!reviewMode" class="upload-code-card">
        <div class="upload-code-header">
          <div class="upload-code-title">
            <i class="fa-solid fa-key"></i>
            <span>跨浏览器上传码</span>
          </div>
          <button class="code-refresh-btn" :disabled="codeRefreshing" @click="refreshUploadCode">
            <i class="fa-solid fa-rotate" :class="{ 'fa-spin': codeRefreshing }"></i>
            <span>刷新</span>
          </button>
        </div>
        <div class="upload-code-display">
          <span v-if="codeLoading" class="code-loading">加载中...</span>
          <span v-else class="code-value">{{ uploadCode }}</span>
        </div>
        <div class="upload-code-meta" v-if="uploadCodeCreatedAt">
          生成时间：{{ formatCodeTime(uploadCodeCreatedAt) }}
        </div>
        <div class="upload-code-tips">
          <i class="fa-solid fa-circle-info"></i>
          <div class="tips-content">
            <p>在其他设备/浏览器的登录页点击「快捷上传」，输入此上传码即可向您云盘上传文件。</p>
            <p class="tips-warn">上传码仅手动刷新才会变更，请妥善保管，避免被他人滥用。</p>
          </div>
        </div>
      </div>

      <!-- 分组标签栏（审核模式下隐藏） -->
      <div v-if="!reviewMode" class="folder-tabs" role="group" aria-label="云盘分组">
        <div class="folder-tabs-scroll">
          <button
            class="folder-tab"
            :class="{ active: currentFolder === '' }"
            @click="switchFolder('')"
          >全部</button>
          <button
            class="folder-tab"
            :class="{ active: currentFolder === '__root__' }"
            @click="switchFolder('__root__')"
          >未分组</button>
          <button
            v-for="folder in folders"
            :key="folder.id"
            class="folder-tab"
            :class="{ active: currentFolder === folder.name }"
            :title="folder.name"
            @click="switchFolder(folder.name)"
            @contextmenu.prevent="showFolderMenu($event, folder)"
           :aria-label="folder.name">
            <i v-if="folder.hide_from_all" class="fa-solid fa-eye-slash folder-hidden-icon" title="不在全部中显示"></i>
            {{ folder.name }}
            <span class="folder-count">{{ folder.file_count }}</span>
          </button>
        </div>
        <button class="folder-add-btn" @click="showCreateFolder = true" title="创建分组" aria-label="创建分组">
          <i class="fa-solid fa-plus"></i>
        </button>
      </div>

      <!-- 分组操作菜单 -->
      <div v-if="folderMenu.target" class="folder-context-menu" :style="folderMenu.style" @click.stop>
        <button @click="renameFolder(folderMenu.target)"><i class="fa-solid fa-pen"></i> 重命名</button>
        <button @click="toggleFolderHide(folderMenu.target)">
          <i :class="folderMenu.target.hide_from_all ? 'fa-solid fa-eye' : 'fa-solid fa-eye-slash'"></i>
          {{ folderMenu.target.hide_from_all ? '在全部中显示' : '不在全部里显示' }}
        </button>
        <button @click="shareFolder(folderMenu.target)"><i class="fa-solid fa-share-nodes"></i> 分享</button>
        <button class="danger" @click="deleteFolder(folderMenu.target)"><i class="fa-solid fa-trash"></i> 删除分组</button>
      </div>

      <div v-if="loading" class="loading-state">
        <div class="skeleton-pulse"></div>
      </div>

      <!-- 上传审核面板（班管） -->
      <div v-else-if="reviewMode" class="review-panel">
        <div class="review-toolbar">
          <button class="review-filter" :class="{ active: reviewFilter === 'all' }" @click="setReviewFilter('all')">全部</button>
          <button class="review-filter" :class="{ active: reviewFilter === 'hidden' }" @click="setReviewFilter('hidden')">已下架</button>
          <span class="review-count" v-if="!reviewLoading">共 {{ reviewFiles.length }} 条</span>
        </div>
        <div v-if="reviewLoading" class="loading-state">
          <div class="skeleton-pulse"></div>
        </div>
        <div v-else-if="reviewFiles.length === 0" class="empty-state">
          <i class="fa-solid fa-shield-halved"></i>
          <p>{{ reviewFilter === 'hidden' ? '没有已下架的文件' : '暂无上传记录' }}</p>
        </div>
        <div v-else class="review-list">
          <div v-for="f in reviewFiles" :key="f.hash" class="review-item" :class="{ moderated: f.status === 'hidden' }">
            <div class="review-thumb">
              <img v-if="getMediaType(f) === 'image'" :src="f.url + '?w=200'" loading="lazy" decoding="async" :alt="f.name" />
              <div v-else class="media-thumb" :class="getMediaType(f) + '-thumb'">
                <i :class="getMediaType(f) === 'video' ? 'fa-solid fa-play' : (getMediaType(f) === 'audio' ? 'fa-solid fa-music' : 'fa-solid fa-file')"></i>
              </div>
              <span v-if="f.status === 'hidden'" class="review-badge">已下架</span>
              <span v-else-if="f.deleted" class="review-badge deleted-badge">已删除</span>
            </div>
            <div class="review-info">
              <span class="review-name">{{ f.name }}</span>
              <span class="review-meta">{{ f.owner_name }} · {{ formatTime(f.created_at) }} · {{ formatSize(f.size) }}</span>
            </div>
            <div class="review-actions">
              <button v-if="f.status !== 'hidden'" class="review-btn danger" :disabled="f.deleted" @click="setFileStatus(f, 'hidden')">
                <i class="fa-solid fa-eye-slash"></i> 下架
              </button>
              <button v-else class="review-btn restore" @click="setFileStatus(f, 'ok')">
                <i class="fa-solid fa-rotate-left"></i> 恢复
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- 加载失败：必须与「空」区分开，否则用户会以为文件没了 -->
      <EmptyState
        v-else-if="loadError"
        variant="error"
        description="文件列表没拉下来。文件还在，点重试再取一次。"
        @action="loadFiles"
      />

      <div v-else-if="files.length === 0" class="empty-state">
        <i class="fa-solid fa-cloud"></i>
        <p>{{ currentFolder && currentFolder !== '__root__' ? '此分组为空' : '云盘为空' }}</p>
        <button class="upload-btn" @click="triggerUpload">上传文件</button>
      </div>

      <div v-else class="file-grid">
        <div
          v-for="file in files"
          :key="file.hash || file.name"
          class="file-card"
          :class="{ selected: isSelected(file) }"
          @click="onFileClick(file)"
          role="button"
          tabindex="0"
          :aria-label="file.display_name || file.name"
          :aria-pressed="selectMode ? (isSelected(file) ? 'true' : 'false') : null"
          @keydown.enter.self.prevent="onFileClick(file)"
          @keydown.space.self.prevent="onFileClick(file)"
        >
          <!-- 多选复选框 -->
          <div v-if="selectMode" class="file-check">
            <i :class="isSelected(file) ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'"></i>
          </div>
          <div class="file-preview">
            <img v-if="getMediaType(file) === 'image'" :src="file.url + '?w=300'" :alt="file.name" loading="lazy" decoding="async" />
            <div v-else-if="getMediaType(file) === 'video'" class="media-thumb video-thumb">
              <i class="fa-solid fa-play"></i>
              <span class="media-thumb-label">视频</span>
            </div>
            <div v-else-if="getMediaType(file) === 'audio'" class="media-thumb audio-thumb">
              <i class="fa-solid fa-music"></i>
              <span class="media-thumb-label">音频</span>
            </div>
            <div v-else class="media-thumb other-thumb">
              <i class="fa-solid fa-file"></i>
              <span class="media-thumb-label">文件</span>
            </div>
          </div>
          <div class="file-info">
            <span class="file-name" :title="file.display_name || file.name">{{ file.display_name || file.name }}</span>
            <span class="file-size">{{ formatSize(file.size) }}</span>
          </div>
          <button v-if="!selectMode" class="file-delete" :aria-label="'删除 ' + (file.display_name || file.name)" @click.stop="deleteFile(file)">
            <i class="fa-solid fa-trash"></i>
          </button>
        </div>
      </div>
    </div>

    <!-- 多选操作栏 -->
    <div v-if="selectMode && selectedHashes.length > 0" class="batch-bar">
      <span class="batch-count">已选 {{ selectedHashes.length }} 个</span>
      <div class="batch-actions">
        <button @click="openClussExport"><i class="fa-solid fa-cloud-arrow-up"></i> 导出到 Cluss</button>
        <button @click="showBatchMove = true"><i class="fa-solid fa-folder-plus"></i> 移到分组</button>
        <button @click="createGroupFromSelection" v-if="currentFolder !== '__root__' || !currentFolder"><i class="fa-solid fa-layer-group"></i> 创建分组</button>
        <button class="danger" @click="batchDelete"><i class="fa-solid fa-trash"></i> 删除</button>
      </div>
    </div>

    <!-- 创建分组弹窗 -->
    <div v-if="showCreateFolder" class="modal-overlay" @click.self="showCreateFolder = false">
      <div ref="folderDialog" class="modal-sheet" role="dialog" aria-modal="true" tabindex="-1" aria-label="创建分组">
        <h3>创建分组</h3>
        <input v-model="newFolderName" class="modal-input" placeholder="分组名称" maxlength="50" @keyup.enter="createFolder" />
        <div class="modal-actions">
          <button class="btn-cancel" @click="showCreateFolder = false">取消</button>
          <button class="btn-confirm" @click="createFolder" :disabled="!newFolderName.trim()">创建</button>
        </div>
      </div>
    </div>

    <!-- 批量移动到分组 -->
    <div v-if="showBatchMove" class="modal-overlay" @click.self="showBatchMove = false">
      <div ref="moveDialog" class="modal-sheet" role="dialog" aria-modal="true" tabindex="-1" aria-label="移动到分组">
        <h3>移动到分组</h3>
        <div class="modal-folder-list">
          <button class="modal-folder-option" @click="batchMove('')">
            <i class="fa-solid fa-folder-open"></i> 根目录（未分组）
          </button>
          <button
            v-for="folder in folders"
            :key="folder.id"
            class="modal-folder-option"
            @click="batchMove(folder.name)"
          >
            <i class="fa-solid fa-folder"></i> {{ folder.name }}
            <span class="folder-opt-count">{{ folder.file_count }}</span>
          </button>
        </div>
        <div class="modal-actions">
          <button class="btn-cancel" @click="showBatchMove = false">取消</button>
        </div>
      </div>
    </div>

    <!-- 分享弹窗 -->
    <div v-if="shareDialog.folder" class="modal-overlay" @click.self="shareDialog = {}">
      <div ref="shareDialog" class="modal-sheet" role="dialog" aria-modal="true" tabindex="-1" aria-label="分享分组">
        <h3>分享分组「{{ shareDialog.folder.name }}」</h3>
        <div v-if="shareDialog.loading" class="share-loading">生成分享码中...</div>
        <div v-else class="share-code-display">
          <span class="share-code">{{ shareDialog.code }}</span>
          <button class="share-copy-btn" @click="copyShareCode">{{ shareDialog.copied ? '已复制' : '复制' }}</button>
        </div>
        <p class="share-hint">其他用户输入此 8 位码即可一键导入分组中所有文件</p>
        <div class="modal-actions">
          <button class="btn-confirm" @click="refreshShareCode">刷新分享码</button>
          <button class="btn-cancel" @click="shareDialog = {}">关闭</button>
        </div>
      </div>
    </div>

    <!-- 导出到 Cluss：先本地预检（类型/大小），确认后逐个推送 -->
    <div v-if="clussModal === 'export'" class="modal-overlay" @click.self="closeClussModal">
      <div ref="clussDialog" class="modal-sheet cluss-sheet" role="dialog" aria-modal="true" tabindex="-1" aria-label="导出到 Cluss">
        <h3>导出到 Cluss</h3>
        <div v-if="clussBusy" class="cluss-loading"><i class="fa-solid fa-spinner fa-spin"></i> 正在导出...</div>
        <template v-else>
          <p class="cluss-hint">把选中的文件复制到本机 Cluss 云盘（同一账号自动免登）。Cluss 仅收图片与 txt/md/json/csv 文本，单个最大 10MB。</p>
          <div class="cluss-file-list">
            <div v-for="item in clussExportItems" :key="item.hash" class="cluss-file-row">
              <i :class="item.ok ? 'fa-solid fa-circle-check cluss-ok' : 'fa-solid fa-circle-exclamation cluss-warn'"></i>
              <span class="cluss-file-name">{{ item.name }}</span>
              <span v-if="!item.ok" class="cluss-reason">{{ item.reason }}</span>
            </div>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="closeClussModal">取消</button>
            <button class="btn-confirm" :disabled="clussExportOkCount === 0" @click="runClussExport">导出 {{ clussExportOkCount }} 个</button>
          </div>
        </template>
      </div>
    </div>

    <!-- 从 Cluss 导入：拉 Cluss 云盘列表勾选导入 -->
    <div v-if="clussModal === 'import'" class="modal-overlay" @click.self="closeClussModal">
      <div ref="clussDialog" class="modal-sheet cluss-sheet cluss-sheet--tall" role="dialog" aria-modal="true" tabindex="-1" aria-label="从 Cluss 导入">
        <h3>从 Cluss 导入</h3>
        <div v-if="clussLoading" class="cluss-loading"><i class="fa-solid fa-spinner fa-spin"></i> 正在读取 Cluss 云盘...</div>
        <div v-else-if="clussLoadError" class="cluss-empty">{{ clussLoadError }}</div>
        <div v-else-if="clussFiles.length === 0" class="cluss-empty">Cluss 云盘还没有文件</div>
        <template v-else>
          <p class="cluss-hint" v-if="clussQuota">Cluss 已用 {{ clussQuota.used_mb }}MB / {{ clussQuota.quota_mb }}MB · 勾选要复制到本盘的文件</p>
          <div class="cluss-file-list cluss-file-list--scroll">
            <label v-for="f in clussFiles" :key="f.hash" class="cluss-file-row cluss-check-row">
              <input type="checkbox" :value="f.hash" v-model="clussSelected" />
              <img v-if="f.kind === 'image'" class="cluss-thumb" :src="'/api/cloud/cluss/thumb/' + f.hash" alt="" loading="lazy" decoding="async" />
              <i v-else class="cluss-file-icon" :class="f.kind === 'text' ? 'fa-solid fa-file-lines' : 'fa-solid fa-file'"></i>
              <span class="cluss-file-name">{{ f.name }}</span>
              <span class="cluss-file-size">{{ formatSize(f.size) }}</span>
            </label>
          </div>
          <div v-if="clussImportResults.length" class="cluss-file-list cluss-results">
            <div v-for="r in clussImportResults" :key="r.hash" class="cluss-file-row">
              <i :class="r.ok ? 'fa-solid fa-circle-check cluss-ok' : 'fa-solid fa-circle-exclamation cluss-warn'"></i>
              <span class="cluss-file-name">{{ r.name }}</span>
              <span v-if="!r.ok" class="cluss-reason">{{ r.reason }}</span>
            </div>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="closeClussModal">关闭</button>
            <button class="btn-confirm" :disabled="clussSelected.length === 0 || clussBusy" @click="runClussImport">
              {{ clussBusy ? '导入中...' : '导入 ' + clussSelected.length + ' 个' }}
            </button>
          </div>
        </template>
      </div>
    </div>

    <!-- 失效资源入口条（检测到丢失文件时常驻，点击重新打开提醒弹窗） -->
    <div v-if="invalidFiles.length && !invalidDialog.show" class="invalid-banner" role="button" tabindex="0" @keydown.enter.prevent="reopenInvalidDialog" @keydown.space.prevent="reopenInvalidDialog" @click="reopenInvalidDialog">
      <i class="fa-solid fa-triangle-exclamation"></i>
      <span>{{ invalidFiles.length }} 个资源已失效（可能被 bot 删除）</span>
      <span class="invalid-banner-action">查看/清除</span>
    </div>

    <!-- 导入分组弹窗 -->
    <div class="import-section">
      <button class="import-btn" @click="showImport = true">
        <i class="fa-solid fa-download"></i> 导入分享分组
      </button>
    </div>
    <div v-if="showImport" class="modal-overlay" @click.self="showImport = false">
      <div ref="importDialog" class="modal-sheet" role="dialog" aria-modal="true" tabindex="-1" aria-label="导入分享分组">
        <h3>导入分享分组</h3>
        <input v-model="importCode" class="modal-input code-input" placeholder="输入 8 位分享码" maxlength="8" @input="importCode = importCode.toUpperCase()" />
        <div v-if="importPreview" class="import-preview">
          <div class="import-preview-header">
            <i class="fa-solid fa-folder"></i>
            <span>{{ importPreview.folder_name }}</span>
            <span class="import-owner">来自 {{ importPreview.owner_name }}</span>
          </div>
          <div class="import-preview-count">共 {{ importPreview.total_files }} 个文件</div>
          <div class="import-preview-files">
            <div v-for="f in importPreview.preview_files" :key="f.hash" class="import-preview-file">
              <i :class="getPreviewFileIcon(f.mime_type)"></i>
              <span>{{ f.name }}</span>
              <span class="import-file-size">{{ formatSize(f.size) }}</span>
            </div>
            <div v-if="importPreview.total_files > 20" class="import-more">...还有 {{ importPreview.total_files - 20 }} 个文件</div>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="showImport = false; importPreview = null">取消</button>
            <button class="btn-confirm" @click="doImport" :disabled="importing">
              {{ importing ? '导入中...' : '一键导入 ' + importPreview.total_files + ' 个文件' }}
            </button>
          </div>
        </div>
        <div v-else class="modal-actions">
          <button class="btn-cancel" @click="showImport = false">取消</button>
          <button class="btn-confirm" @click="previewImport" :disabled="importCode.length !== 8">查看</button>
        </div>
      </div>
    </div>

    <!-- 失效资源提醒弹窗（一次性：同一批失效资源只提醒一次） -->
    <div v-if="invalidDialog.show" class="modal-overlay" @click.self="dismissInvalidDialog">
      <div ref="invalidDialog" class="modal-sheet" role="dialog" aria-modal="true" tabindex="-1" aria-label="资源失效提醒">
        <h3>资源失效提醒</h3>
        <p class="invalid-dialog-desc">
          检测到 <b>{{ invalidDialog.files.length }}</b> 个云盘资源已被 bot 删除或已失效，无法打开。
          建议一键清除，避免失效条目一直留在云盘列表里。
        </p>
        <div class="invalid-dialog-files">
          <div v-for="f in invalidDialog.files.slice(0, 5)" :key="f.hash" class="invalid-dialog-file">
            <i class="fa-solid fa-triangle-exclamation"></i>
            <span class="invalid-file-name">{{ f.name }}</span>
            <span class="invalid-file-size">{{ formatSize(f.size) }}</span>
          </div>
          <div v-if="invalidDialog.files.length > 5" class="invalid-more">...还有 {{ invalidDialog.files.length - 5 }} 个失效资源</div>
        </div>
        <div class="modal-actions">
          <button class="btn-cancel" @click="dismissInvalidDialog">取消</button>
          <button class="btn-confirm" @click="clearInvalidResources" :disabled="invalidDialog.clearing">
            {{ invalidDialog.clearing ? '清除中...' : '一键清除失效资源' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 媒体预览 -->
    <ImagePreview
      :visible="!!previewFile_data"
      :image-url="previewFile_data ? previewFile_data.url : ''"
      :media-type="previewFile_data ? previewFile_data.type : 'image'"
      :file-name="previewFile_data ? previewFile_data.name : ''"
      :show-save="false"
      @close="closePreview"
    />

    <!-- Toast 提示 -->
    <div v-if="toastMsg" class="cloud-toast" role="status">{{ toastMsg }}</div>
  </div>
</template>

<script>
import AppNavBar from '@/components/AppNavBar.vue';
import ImagePreview from '@/components/ImagePreview.vue';
import { bindControlledDialog, releaseControlledDialogs } from '@/utils/dialog-focus';
import api from '@/utils/api';

var IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'];
var VIDEO_EXTS = ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.3gp'];
var AUDIO_EXTS = ['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.opus'];

function getMediaType(file) {
  if (!file) return 'other';
  if (file.mime_type) {
    if (file.mime_type.indexOf('image/') === 0) return 'image';
    if (file.mime_type.indexOf('video/') === 0) return 'video';
    if (file.mime_type.indexOf('audio/') === 0) return 'audio';
  }
  var name = file.name || file.display_name || '';
  var lower = name.toLowerCase();
  if (lower.indexOf('__audio') > -1) return 'audio';
  if (lower.indexOf('__video') > -1) return 'video';
  if (lower.indexOf('__image') > -1) return 'image';
  var ext = '';
  var idx = name.lastIndexOf('.');
  if (idx > -1) ext = name.substring(idx).toLowerCase();
  if (IMAGE_EXTS.indexOf(ext) > -1) return 'image';
  if (VIDEO_EXTS.indexOf(ext) > -1) return 'video';
  if (AUDIO_EXTS.indexOf(ext) > -1) return 'audio';
  return 'other';
}

export default {
  name: 'CloudDrive',
  components: { AppNavBar: AppNavBar, ImagePreview: ImagePreview },
  data: function() {
    return {
      files: [],
      folders: [],
      loading: true,
      // 加载失败必须与「真的为空」分开：
      // catch 里如果只把 loading 关掉，files 仍是 []，模板就会渲染成「云盘为空」——
      // 用户会以为自己的文件全没了，然后重复上传或去找管理员。
      loadError: false,
      previewFile_data: null,
      // 上传码
      uploadCode: '',
      uploadCodeCreatedAt: '',
      codeLoading: true,
      codeRefreshing: false,
      // 分组筛选
      currentFolder: '',
      // 多选
      selectMode: false,
      selectedHashes: [],
      // 弹窗
      showCreateFolder: false,
      newFolderName: '',
      showBatchMove: false,
      shareDialog: {},
      showImport: false,
      importCode: '',
      importPreview: null,
      importing: false,
      // Cluss 互通（云盘 ⇄ Cluss 导入导出）
      clussModal: '',        // '' | 'export' | 'import'
      clussLoading: false,
      clussBusy: false,
      clussLoadError: '',
      clussFiles: [],
      clussQuota: null,
      clussExportItems: [],  // [{hash,name,ok,reason}] 预检结果
      clussSelected: [],
      clussImportResults: [],
      // 分组菜单
      folderMenu: { target: null, style: {} },
      // Toast
      toastMsg: '',
      toastTimer: null,
      // 上传审核（班管）
      reviewMode: false,
      reviewFiles: [],
      reviewLoading: false,
      reviewFilter: 'all',
      // 失效资源（bot 删除/物理文件丢失）
      invalidFiles: [],
      invalidDialog: { show: false, files: [], clearing: false, signature: '' }
    };
  },
  computed: {
    isAdmin: function() {
      var u = this.$store && this.$store.state.auth ? this.$store.state.auth.user : null;
      if (!u) {
        try { u = JSON.parse(localStorage.getItem('user') || 'null'); } catch (e) { u = null; }
      }
      return !!(u && (u.is_admin === 1 || u.is_class_admin === true));
    },
    clussExportOkCount: function() {
      var n = 0;
      for (var i = 0; i < this.clussExportItems.length; i++) {
        if (this.clussExportItems[i].ok) n++;
      }
      return n;
    }
  },
  watch: {
    showCreateFolder: function(value) { bindControlledDialog(this, 'folder', value, 'folderDialog', function() { this.showCreateFolder = false; }); },
    showBatchMove: function(value) { bindControlledDialog(this, 'move', value, 'moveDialog', function() { this.showBatchMove = false; }); },
    'shareDialog.folder': function(value) { bindControlledDialog(this, 'share', !!value, 'shareDialog', function() { this.shareDialog = {}; }); },
    clussModal: function(value) { bindControlledDialog(this, 'cluss', !!value, 'clussDialog', this.closeClussModal); },
    showImport: function(value) { bindControlledDialog(this, 'import', value, 'importDialog', function() { this.showImport = false; this.importPreview = null; }); },
    'invalidDialog.show': function(value) { bindControlledDialog(this, 'invalid', value, 'invalidDialog', this.dismissInvalidDialog); },
  },
  beforeDestroy: function() { releaseControlledDialogs(this); },
  mounted: function() {
    this.loadFiles();
    this.loadFolders();
    this.loadUploadCode();
    this.checkInvalidResources();
  },
  methods: {
    showToast: function(msg) {
      var self = this;
      self.toastMsg = msg;
      clearTimeout(self.toastTimer);
      self.toastTimer = setTimeout(function() { self.toastMsg = ''; }, 2000);
    },

    // ====== Cluss 互通（云盘 ⇄ Cluss 导入导出）======
    closeClussModal: function() {
      this.clussModal = '';
      this.clussExportItems = [];
      this.clussFiles = [];
      this.clussQuota = null;
      this.clussSelected = [];
      this.clussImportResults = [];
      this.clussLoadError = '';
      this.clussBusy = false;
      this.clussLoading = false;
    },
    // 导出到 Cluss：先本地预检类型/大小，勾选项里不兼容的直接给出原因
    openClussExport: function() {
      var EXPORTABLE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'txt', 'md', 'json', 'csv'];
      var MAX_BYTES = 10 * 1024 * 1024;
      var byHash = {};
      for (var i = 0; i < this.files.length; i++) {
        if (this.files[i].hash) byHash[this.files[i].hash] = this.files[i];
      }
      var items = [];
      for (var j = 0; j < this.selectedHashes.length; j++) {
        var f = byHash[this.selectedHashes[j]];
        if (!f) continue;
        var ext = (f.name || '').split('.').pop().toLowerCase();
        var ok = EXPORTABLE_EXTS.indexOf(ext) !== -1 && f.size <= MAX_BYTES;
        items.push({
          hash: f.hash,
          name: f.name || f.hash,
          ok: ok,
          reason: ok ? '' : (f.size > MAX_BYTES ? '超过 Cluss 单文件 10MB 限制' : 'Cluss 仅支持图片与 txt/md/json/csv 文本')
        });
      }
      if (!items.length) {
        this.showToast('选中的文件不支持导出');
        return;
      }
      this.clussExportItems = items;
      this.clussModal = 'export';
    },
    runClussExport: function() {
      var self = this;
      var hashes = [];
      for (var i = 0; i < self.clussExportItems.length; i++) {
        if (self.clussExportItems[i].ok) hashes.push(self.clussExportItems[i].hash);
      }
      if (!hashes.length) return;
      self.clussBusy = true;
      api.post('/cloud/cluss/export', { hashes: hashes }).then(function(res) {
        self.clussBusy = false;
        var data = (res.data && res.data.data) || {};
        var results = data.results || [];
        // 把每个文件的结果并回预检列表：成功项打勾，失败项标原因
        for (var k = 0; k < results.length; k++) {
          for (var m = 0; m < self.clussExportItems.length; m++) {
            if (self.clussExportItems[m].hash === results[k].hash) {
              self.clussExportItems[m].ok = !!results[k].ok;
              self.clussExportItems[m].reason = results[k].ok ? '' : (results[k].reason || '导出失败');
            }
          }
        }
        if (data.ok_count === data.total) {
          self.showToast('已导出 ' + data.ok_count + ' 个文件到 Cluss');
          self.closeClussModal();
          self.exitSelectMode();
        } else {
          self.showToast('已导出 ' + (data.ok_count || 0) + '/' + data.total + ' 个，其余见原因');
        }
      }).catch(function(err) {
        self.clussBusy = false;
        self.showToast((err.response && err.response.data && err.response.data.message) || '导出失败');
      });
    },
    openClussImport: function() {
      var self = this;
      self.clussModal = 'import';
      self.clussLoading = true;
      self.clussLoadError = '';
      self.clussFiles = [];
      self.clussQuota = null;
      self.clussSelected = [];
      self.clussImportResults = [];
      api.get('/cloud/cluss/overview').then(function(res) {
        self.clussFiles = (res.data.data && res.data.data.files) || [];
        self.clussQuota = (res.data.data && res.data.data.quota) || null;
        self.clussLoading = false;
      }).catch(function(err) {
        self.clussLoading = false;
        self.clussLoadError = (err.response && err.response.data && err.response.data.message) || 'Cluss 没有启动或暂时不可达';
      });
    },
    runClussImport: function() {
      var self = this;
      if (!self.clussSelected.length || self.clussBusy) return;
      var byHash = {};
      for (var i = 0; i < self.clussFiles.length; i++) byHash[self.clussFiles[i].hash] = self.clussFiles[i];
      var items = [];
      for (var j = 0; j < self.clussSelected.length; j++) {
        items.push({ hash: self.clussSelected[j], name: (byHash[self.clussSelected[j]] && byHash[self.clussSelected[j]].name) || self.clussSelected[j] });
      }
      self.clussBusy = true;
      api.post('/cloud/cluss/import', { items: items }).then(function(res) {
        self.clussBusy = false;
        var data = (res.data && res.data.data) || {};
        self.clussImportResults = data.results || [];
        self.clussSelected = [];
        if (data.ok_count > 0) {
          self.loadFiles();
          self.showToast('已导入 ' + data.ok_count + '/' + data.total + ' 个文件');
        } else {
          self.showToast('导入失败，请查看原因');
        }
      }).catch(function(err) {
        self.clussBusy = false;
        self.showToast((err.response && err.response.data && err.response.data.message) || '导入失败');
      });
    },

    // ====== 失效资源检测（bot 删除/物理文件丢失）======
    // 一次性提醒：同一批失效资源只弹一次（localStorage 记签名），
    // 之后出现新的失效资源（签名变化）才再次提醒；取消后仍保留入口条，可随时手动打开。
    checkInvalidResources: function() {
      var self = this;
      api.get('/cloud/invalid').then(function(res) {
        var invalid = (res.data.data && res.data.data.invalid) || [];
        self.invalidFiles = invalid;
        if (!invalid.length) return;
        var sig = self.invalidSignature(invalid);
        var dismissed = '';
        try { dismissed = localStorage.getItem(self.invalidDismissKey()) || ''; } catch (e) {}
        if (dismissed === sig) return; // 这批已提醒过，不重复弹
        self.invalidDialog = { show: true, files: invalid, clearing: false, signature: sig };
      }).catch(function() { /* 检测失败静默，不打扰用户 */ });
    },
    invalidDismissKey: function() {
      var uid = '';
      try {
        var u = JSON.parse(localStorage.getItem('user') || 'null');
        if (u) uid = u.user_id || u.id || '';
      } catch (e) {}
      return 'cloud_invalid_dismissed_' + uid;
    },
    invalidSignature: function(files) {
      return files.map(function(f) { return f.hash; }).sort().join(',');
    },
    dismissInvalidDialog: function() {
      try { localStorage.setItem(this.invalidDismissKey(), this.invalidDialog.signature || ''); } catch (e) {}
      this.invalidDialog = { show: false, files: [], clearing: false, signature: '' };
    },
    reopenInvalidDialog: function() {
      this.invalidDialog = {
        show: true,
        files: this.invalidFiles,
        clearing: false,
        signature: this.invalidSignature(this.invalidFiles)
      };
    },
    clearInvalidResources: function() {
      var self = this;
      self.invalidDialog.clearing = true;
      api.post('/cloud/invalid/clear', {
        hashes: self.invalidDialog.files.map(function(f) { return f.hash; })
      }).then(function(res) {
        self.invalidDialog.clearing = false;
        if (res.data.code === 200) {
          self.showToast(res.data.message || '已清除失效资源');
          // 清除后失效集已空：写入空签名，避免同一批再次触发
          try { localStorage.setItem(self.invalidDismissKey(), self.invalidSignature([])); } catch (e) {}
          self.invalidDialog = { show: false, files: [], clearing: false, signature: '' };
          self.invalidFiles = [];
          self.loadFiles();
        } else {
          self.showToast(res.data.message || '清除失败');
        }
      }).catch(function() {
        self.invalidDialog.clearing = false;
        self.showToast('清除失败，请重试');
      });
    },

    // ====== 文件列表 ======
    loadFiles: function() {
      var self = this;
      self.loading = true;
      self.loadError = false;
      var params = {};
      if (self.currentFolder) params.folder = self.currentFolder;
      api.get('/cloud/files', { params: params }).then(function(res) {
        self.files = res.data.data.files || [];
        self.loading = false;
      }).catch(function() {
        self.loading = false;
        // ⚠️ 不要在这里把 files 清空后当「空态」处理 —— 见 data 里 loadError 的注释
        self.loadError = true;
      });
    },
    switchFolder: function(folder) {
      this.currentFolder = folder;
      this.exitSelectMode();
      this.closeFolderMenu();
      this.loadFiles();
    },

    // ====== 上传审核（班管） ======
    toggleReviewMode: function() {
      this.reviewMode = !this.reviewMode;
      this.exitSelectMode();
      if (this.reviewMode) {
        this.loadReviewFiles();
      } else {
        this.loadFiles();
      }
    },
    setReviewFilter: function(filter) {
      this.reviewFilter = filter;
      this.loadReviewFiles();
    },
    loadReviewFiles: function() {
      var self = this;
      self.reviewLoading = true;
      var params = { limit: 300, channel: 'external' };
      if (self.reviewFilter !== 'all') params.status = self.reviewFilter;
      api.get('/cloud/admin/uploads', { params: params }).then(function(res) {
        self.reviewFiles = (res.data.data && res.data.data.files) || [];
        self.reviewLoading = false;
      }).catch(function(err) {
        self.reviewLoading = false;
        self.reviewFiles = [];
        var msg = (err.response && err.response.data && err.response.data.message) || '加载失败';
        self.showToast(msg);
        if (err.response && err.response.status === 403) self.reviewMode = false;
      });
    },
    setFileStatus: function(file, status) {
      var self = this;
      var tip = status === 'hidden' ? '确定下架「' + file.name + '」？下架后所有人（包括上传者）都无法查看。' : '确定恢复「' + file.name + '」？';
      if (!confirm(tip)) return;
      api.patch('/cloud/admin/files/' + file.hash + '/status', { status: status }).then(function(res) {
        if (res.data.code === 200) {
          self.showToast(res.data.message || (status === 'hidden' ? '已下架' : '已恢复'));
          if (self.reviewFilter === 'hidden' && status === 'hidden') {
            self.reviewFiles = self.reviewFiles.filter(function(x) { return x.hash !== file.hash; });
          } else {
            file.status = status;
          }
        }
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '操作失败';
        self.showToast(msg);
      });
    },
    formatTime: function(s) {
      if (!s) return '';
      var d = new Date(s.indexOf('T') > -1 ? s : s.replace(' ', 'T') + 'Z');
      if (isNaN(d.getTime())) return s;
      function p(n) { return (n < 10 ? '0' : '') + n; }
      return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    },

    // ====== 分组管理 ======
    loadFolders: function() {
      var self = this;
      api.get('/cloud/folders').then(function(res) {
        self.folders = res.data.data.folders || [];
      }).catch(function() {});
    },
    createFolder: function() {
      var self = this;
      var name = self.newFolderName.trim();
      if (!name) return;
      api.post('/cloud/folders', { name: name }).then(function(res) {
        if (res.data.code === 200) {
          self.showToast('分组「' + name + '」已创建');
          self.showCreateFolder = false;
          self.newFolderName = '';
          self.loadFolders();
        }
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '创建失败';
        self.showToast(msg);
      });
    },
    renameFolder: function(folder) {
      var self = this;
      self.closeFolderMenu();
      self.$modal.prompt({
        title: '重命名分组',
        message: '请输入新的分组名称：',
        defaultValue: folder.name,
        placeholder: '分组名称'
      }).then(function(newName) {
        if (newName === null || newName === false) return;
        if (!newName || newName.trim() === '' || newName.trim() === folder.name) return;
        api.put('/cloud/folders/' + folder.id, { name: newName.trim() }).then(function(res) {
          if (res.data.code === 200) {
            self.showToast('已重命名为「' + newName.trim() + '」');
            self.loadFolders();
            self.loadFiles();
          }
        }).catch(function(err) {
          self.showToast((err.response && err.response.data && err.response.data.message) || '重命名失败');
        });
      }).catch(function() {});
    },
    deleteFolder: function(folder) {
      var self = this;
      self.closeFolderMenu();
      self.$modal.confirm({ message: '删除分组「' + folder.name + '」？文件将移回未分组，不会丢失。' }).then(function(result) {
        if (!result) return;
        api.delete('/cloud/folders/' + folder.id).then(function() {
          self.showToast('分组已删除，文件已移回未分组');
          if (self.currentFolder === folder.name) self.currentFolder = '';
          self.loadFolders();
          self.loadFiles();
        }).catch(function() {
          self.showToast('删除失败');
        });
      });
    },
    showCreateFromSelection: function() {
      var self = this;
      self.$modal.prompt({
        title: '新建分组',
        message: '请输入新分组名称：',
        defaultValue: '',
        placeholder: '分组名称'
      }).then(function(name) {
        if (name === null || name === false) return;
        if (!name || !name.trim()) return;
        api.post('/cloud/folders', { name: name.trim() }).then(function(res) {
          if (res.data.code === 200) {
            self.batchMove(name.trim());
            self.loadFolders();
          }
        }).catch(function(err) {
          self.showToast((err.response && err.response.data && err.response.data.message) || '创建失败');
        });
      }).catch(function() {});
    },

    // ====== 分组菜单 ======
    showFolderMenu: function(event, folder) {
      var self = this;
      self.folderMenu.target = folder;
      self.folderMenu.style = { left: event.clientX + 'px', top: event.clientY + 'px' };
      // 全局点击关闭
      setTimeout(function() {
        document.addEventListener('click', self.closeFolderMenu, { once: true });
      }, 0);
    },
    closeFolderMenu: function() {
      this.folderMenu = { target: null, style: {} };
    },

    toggleFolderHide: function(folder) {
      var self = this;
      api.patch('/cloud/folders/' + folder.id + '/toggle-hide').then(function(res) {
        var data = res.data && res.data.data;
        folder.hide_from_all = data ? data.hide_from_all : !folder.hide_from_all;
        self.closeFolderMenu();
        self.showToast(folder.hide_from_all ? '已不在全部中显示' : '已在全部中显示');
        // 刷新文件列表以应用过滤
        self.loadFiles();
      }).catch(function() {
        self.showToast('操作失败');
      });
    },

    // ====== 多选 ======
    enterSelectMode: function() {
      this.selectMode = true;
      this.selectedHashes = [];
    },
    exitSelectMode: function() {
      this.selectMode = false;
      this.selectedHashes = [];
    },
    isSelected: function(file) {
      return this.selectedHashes.indexOf(file.hash || file.name) !== -1;
    },
    toggleSelect: function(file) {
      var id = file.hash || file.name;
      var idx = this.selectedHashes.indexOf(id);
      if (idx === -1) {
        this.selectedHashes.push(id);
      } else {
        this.selectedHashes.splice(idx, 1);
      }
    },
    onFileClick: function(file) {
      if (this.selectMode) {
        this.toggleSelect(file);
      } else {
        this.previewFile(file);
      }
    },

    // ====== 批量操作 ======
    batchMove: function(targetFolder) {
      var self = this;
      self.showBatchMove = false;
      api.post('/cloud/files/batch-move', {
        hashes: self.selectedHashes,
        folder: targetFolder
      }).then(function(res) {
        if (res.data.code === 200) {
          self.showToast('已移动 ' + res.data.data.moved + ' 个文件');
          self.exitSelectMode();
          self.loadFiles();
          self.loadFolders();
        }
      }).catch(function(err) {
        self.showToast((err.response && err.response.data && err.response.data.message) || '移动失败');
      });
    },
    createGroupFromSelection: function() {
      this.showCreateFromSelection();
    },
    batchDelete: function() {
      var self = this;
      var ownerCount = 0;
      var items = self.selectedHashes.map(function(hash) {
        var file = self.files.find(function(f) { return (f.hash || f.name) === hash; });
        return { hash: hash, is_owner: file ? file.is_owner : false };
      });
      ownerCount = items.filter(function(i) { return i.is_owner; }).length;
      var msg = '确认删除选中的 ' + self.selectedHashes.length + ' 个文件？';
      if (ownerCount > 0) msg += '\n（其中 ' + ownerCount + ' 个为你上传的文件，删除后其他人也将无法访问）';

      self.$modal.confirm({ message: msg }).then(function(result) {
        if (!result) return;
        api.post('/cloud/files/batch-delete', { items: items }).then(function(res) {
          if (res.data.code === 200) {
            self.showToast('已删除 ' + res.data.data.deleted + ' 个文件');
            self.exitSelectMode();
            self.loadFiles();
            self.loadFolders();
          }
        }).catch(function() {
          self.showToast('删除失败');
        });
      });
    },

    // ====== 分享 ======
    shareFolder: function(folder) {
      var self = this;
      self.closeFolderMenu();
      self.shareDialog = { folder: folder, loading: true, code: '', copied: false };
      api.post('/cloud/folders/' + folder.id + '/share').then(function(res) {
        if (res.data.code === 200) {
          self.shareDialog.loading = false;
          self.shareDialog.code = res.data.data.share_code;
        }
      }).catch(function() {
        self.shareDialog = {};
        self.showToast('生成分享码失败');
      });
    },
    refreshShareCode: function() {
      var self = this;
      var folder = self.shareDialog.folder;
      self.shareDialog.loading = true;
      api.post('/cloud/folders/' + folder.id + '/share').then(function(res) {
        if (res.data.code === 200) {
          self.shareDialog.loading = false;
          self.shareDialog.code = res.data.data.share_code;
          self.shareDialog.copied = false;
        }
      }).catch(function() {
        self.showToast('刷新失败');
      });
    },
    copyShareCode: function() {
      var self = this;
      var code = self.shareDialog.code;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(code).then(function() {
          self.shareDialog.copied = true;
        }).catch(function() {});
      } else {
        // Fallback
        var input = document.createElement('input');
        input.value = code;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
        self.shareDialog.copied = true;
      }
    },

    // ====== 导入 ======
    previewImport: function() {
      var self = this;
      if (self.importCode.length !== 8) return;
      api.get('/cloud/folders/shared/' + self.importCode).then(function(res) {
        if (res.data.code === 200) {
          self.importPreview = res.data.data;
        }
      }).catch(function(err) {
        self.showToast((err.response && err.response.data && err.response.data.message) || '查询失败');
      });
    },
    doImport: function() {
      var self = this;
      self.importing = true;
      api.post('/cloud/folders/import/' + self.importCode).then(function(res) {
        if (res.data.code === 200) {
          self.showToast('导入成功！' + res.data.data.imported + ' 个文件已添加到分组「' + res.data.data.folder_name + '」');
          self.showImport = false;
          self.importCode = '';
          self.importPreview = null;
          self.importing = false;
          self.loadFolders();
          self.loadFiles();
        }
      }).catch(function(err) {
        self.importing = false;
        self.showToast((err.response && err.response.data && err.response.data.message) || '导入失败');
      });
    },
    getPreviewFileIcon: function(mimeType) {
      if (!mimeType) return 'fa-solid fa-file';
      if (mimeType.indexOf('image/') === 0) return 'fa-solid fa-image';
      if (mimeType.indexOf('video/') === 0) return 'fa-solid fa-video';
      if (mimeType.indexOf('audio/') === 0) return 'fa-solid fa-music';
      return 'fa-solid fa-file';
    },

    // ====== 上传码 ======
    loadUploadCode: function() {
      var self = this;
      self.codeLoading = true;
      api.get('/cloud/upload-code').then(function(res) {
        if (res.data.code === 200 && res.data.data) {
          self.uploadCode = res.data.data.code || '';
          self.uploadCodeCreatedAt = res.data.data.created_at || '';
        }
        self.codeLoading = false;
      }).catch(function() {
        self.codeLoading = false;
      });
    },
    refreshUploadCode: function() {
      var self = this;
      self.codeRefreshing = true;
      api.post('/cloud/upload-code').then(function(res) {
        if (res.data.code === 200 && res.data.data) {
          self.uploadCode = res.data.data.code || '';
          self.uploadCodeCreatedAt = res.data.data.created_at || '';
          self.$store.commit('toast/SHOW_TOAST', { message: '上传码已刷新', type: 'success' });
        }
        self.codeRefreshing = false;
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '刷新失败，请重试', type: 'error' });
        self.codeRefreshing = false;
      });
    },
    formatCodeTime: function(ts) {
      if (!ts) return '';
      var s = String(ts);
      if (s.indexOf('T') === -1) s = s.replace(' ', 'T');
      if (s.indexOf('Z') === -1 && s.indexOf('+') === -1) s = s + 'Z';
      var d = new Date(s);
      if (isNaN(d.getTime())) return '';
      var pad = function(n) { return n < 10 ? '0' + n : '' + n; };
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
        ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    },

    // ====== 文件操作 ======
    getMediaType: function(file) { return getMediaType(file); },
    triggerUpload: function() { this.$router.push('/cloud-upload'); },
    deleteFile: function(file) {
      var self = this;
      var confirmMsg = file.is_owner
        ? '作为文件上传者，删除后所有转存此文件的用户也会失去访问权。确认删除？'
        : '确认从云盘移除此文件？（仅取消你的收藏，不影响其他人）';
      self.$modal.confirm({ message: confirmMsg }).then(function(result) {
        if (!result) return;
        var deleteParam = file.hash || file.name;
        api.delete('/cloud/files/' + encodeURIComponent(deleteParam)).then(function(res) {
          if (res.data.code === 200) {
            self.files = self.files.filter(function(f) { return (f.hash || f.name) !== (file.hash || file.name); });
            self.$store.commit('toast/SHOW_TOAST', { message: res.data.owner_delete ? '文件已删除（所有引用已清除）' : '已移除', type: 'success' });
          }
        }).catch(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '操作失败', type: 'error' });
        });
      });
    },
    previewFile: function(file) {
      var type = getMediaType(file);
      if (type === 'other') {
        this.$store.commit('toast/SHOW_TOAST', { message: '暂不支持预览此文件类型', type: 'info' });
        return;
      }
      this.previewFile_data = { url: file.url, type: type, name: file.display_name || file.name };
    },
    closePreview: function() { this.previewFile_data = null; },
    formatSize: function(bytes) {
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
      return (bytes / 1024 / 1024).toFixed(1) + ' MB';
    }
  }
};
</script>

<style scoped>
.cloud-drive { display: flex; flex-direction: column; position: relative; width: 100%; height: 100%; min-height: 0; overflow: hidden; background: var(--bg-color); color: var(--text-primary); font-size: 15px; line-height: 24px; letter-spacing: 0; }
button, input, select { font: inherit; }
button { min-width: 44px; min-height: 44px; border: none; cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
button:focus, input:focus, select:focus, .file-card:focus { outline: 2px solid var(--ci-link-text); outline-offset: 2px; }
.nav-action-btn { display: flex; align-items: center; justify-content: center; min-width: 44px; height: 44px; padding: 0 10px; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-link-text); }
.nav-action-btn:hover, .nav-action-btn.review-active { background: var(--primary-light); }
.cloud-content { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 20px 16px; -webkit-overflow-scrolling: touch; }
.cloud-heading { display: flex; align-items: center; justify-content: space-between; padding: 0 4px 12px; }
.cloud-heading h2 { margin: 0; font-size: 26px; line-height: 32px; }
.cloud-heading p { margin: 2px 0 0; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.cloud-count { margin-left: 12px; padding: 4px 12px; border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--ci-secondary-text); font-size: 13px; white-space: nowrap; }
/* 上传码与说明并列，保留时间与安全提示，避免挤掉首屏文件。 */
.upload-code-card { display: grid; grid-template-columns: 224px minmax(0, 1fr); grid-column-gap: 24px; margin-bottom: 12px; padding: 12px 16px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group); background: var(--card-bg); }
.upload-code-header { display: flex; align-items: center; justify-content: space-between; grid-column: 1; grid-row: 1; min-height: 44px; }
.upload-code-title { display: flex; align-items: center; color: var(--text-primary); font-size: 15px; font-weight: 600; }
.upload-code-title i { margin-right: 8px; color: var(--ci-link-text); }
.code-refresh-btn { display: flex; align-items: center; justify-content: center; padding: 4px 10px; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-link-text); font-size: 13px; }
.code-refresh-btn i { margin-right: 6px; }
.upload-code-display { grid-column: 1; grid-row: 2; padding: 0 0 2px; }
.code-loading { color: var(--ci-secondary-text); font-size: 13px; }
.code-value { color: var(--ci-link-text); font-family: 'SF Mono', 'Menlo', 'Consolas', monospace; font-size: 28px; line-height: 36px; font-weight: 600; letter-spacing: 3px; }
.upload-code-meta { grid-column: 1; grid-row: 3; font-size: 12px; line-height: 20px; color: var(--ci-secondary-text); }
.upload-code-tips { display: flex; align-items: flex-start; align-self: center; grid-column: 2; grid-row: 1 / 4; min-width: 0; padding-left: 20px; border-left: 1px solid var(--ci-divider); color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.upload-code-tips > i { margin: 3px 8px 0 0; color: var(--ci-link-text); flex-shrink: 0; }
.tips-content { min-width: 0; }
.tips-content p { margin: 0; }
.tips-content p + p { margin-top: 6px; }
.tips-warn { color: var(--ci-secondary-text); }
.folder-tabs { display: flex; align-items: center; min-height: 56px; margin-bottom: 12px; padding: 4px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-glass-fill); box-shadow: var(--ci-glass-shadow); -webkit-backdrop-filter: blur(var(--ci-glass-blur)); backdrop-filter: blur(var(--ci-glass-blur)); }
.folder-tabs-scroll { display: flex; flex: 1; min-width: 0; overflow-x: auto; scrollbar-width: none; }
.folder-tabs-scroll::-webkit-scrollbar { display: none; }
.folder-tab { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; max-width: 240px; padding: 8px 16px; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-secondary-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.folder-tab + .folder-tab { margin-left: 4px; }
.folder-tab.active { background: var(--card-bg); color: var(--ci-link-text); box-shadow: 0 1px 4px rgba(0, 0, 0, .08); font-weight: 600; }
.folder-hidden-icon { margin-right: 6px; font-size: 12px; }
.folder-count { margin-left: 8px; color: inherit; font-size: 12px; font-variant-numeric: tabular-nums; }
.folder-add-btn { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; margin-left: 4px; flex-shrink: 0; padding: 0; border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--ci-link-text); }
.folder-context-menu { position: fixed; z-index: 9998; min-width: 192px; max-width: calc(100vw - 24px); max-height: calc(100vh - 24px); overflow-y: auto; padding: 6px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-group); background: var(--card-bg); box-shadow: var(--ci-glass-shadow); }
.folder-context-menu button { display: block; width: 100%; padding: 10px 12px; border-radius: var(--ci-radius-row); background: transparent; color: var(--text-primary); font-size: 15px; text-align: left; }
.folder-context-menu button:hover { background: var(--primary-light); }
.folder-context-menu button.danger { color: var(--danger-color); }
.folder-context-menu button i { width: 22px; margin-right: 6px; }
.loading-state, .empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 160px; padding: 24px; color: var(--ci-secondary-text); text-align: center; }
.empty-state { border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group); background: var(--card-bg); }
.empty-state > i { font-size: 32px; color: var(--ci-link-text); }
.empty-state p { margin: 12px 0; }
.skeleton-pulse { width: 36px; height: 36px; border-radius: var(--ci-radius-row); background: var(--primary-light); animation: pulse 1.4s ease infinite; }
.upload-btn { padding: 8px 24px; border-radius: var(--ci-radius-control); background: var(--ci-action-fill); color: #fff; font-weight: 600; }
.file-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(152px, 1fr)); grid-gap: 12px; }
.file-card { position: relative; min-width: 0; border: 2px solid transparent; border-radius: var(--ci-radius-group); background: var(--card-bg); overflow: hidden; cursor: pointer; box-shadow: 0 1px 3px rgba(0, 0, 0, .05); transition: transform .18s ease; }
.file-card:active { transform: scale(.98); }
.file-card.selected { border-color: var(--ci-link-text); }
.file-check { position: absolute; top: 8px; left: 8px; z-index: 2; display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--ci-link-text); font-size: 24px; pointer-events: none; }
.file-preview { position: relative; width: 100%; height: 112px; background: var(--bg-color); overflow: hidden; }
.file-preview img { width: 100%; height: 100%; object-fit: cover; }
.media-thumb { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; height: 100%; background: var(--primary-lighter); color: var(--ci-link-text); }
.audio-thumb { background: rgba(var(--accent-ai-rgb), .1); color: var(--accent-ai); }
.other-thumb { background: var(--ci-sidebar-bg); color: var(--ci-secondary-text); }
.media-thumb i { font-size: 28px; }
.media-thumb-label { margin-top: 8px; font-size: 13px; line-height: 20px; }
.file-info { padding: 10px 12px 12px; }
.file-name { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; line-height: 24px; font-weight: 600; color: var(--text-primary); }
.file-size { display: block; margin-top: 2px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.file-delete { position: absolute; top: 8px; right: 8px; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--ci-secondary-text); }
.file-delete:hover { color: var(--danger-color); }
.batch-bar { position: relative; z-index: 100; display: flex; flex-shrink: 0; margin: 0 20px 8px; align-items: center; justify-content: space-between; padding: 8px 12px 8px 16px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-group); background: var(--ci-glass-fill); color: var(--text-primary); box-shadow: var(--ci-glass-shadow); -webkit-backdrop-filter: blur(var(--ci-glass-blur)); backdrop-filter: blur(var(--ci-glass-blur)); }
.batch-count { flex-shrink: 0; margin-right: 12px; font-size: 15px; font-weight: 600; }
.batch-actions { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; margin: -4px; }
.batch-actions button { margin: 4px; padding: 8px 14px; border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--ci-link-text); font-size: 14px; white-space: nowrap; }
.batch-actions button i { margin-right: 4px; }
.batch-actions button.danger { color: var(--danger-color); }
.modal-overlay { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 9999; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(0, 0, 0, .42); }
.modal-sheet { width: 100%; max-width: 500px; max-height: calc(100% - 16px); padding: 24px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-panel); background: var(--card-bg); color: var(--text-primary); box-shadow: var(--ci-glass-shadow); overflow-y: auto; }
.modal-sheet h3 { margin: 0 0 16px; font-size: 22px; line-height: 28px; overflow-wrap: anywhere; }
.modal-input { width: 100%; min-height: 48px; padding: 10px 14px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--bg-color); color: var(--text-primary); }
.code-input { font-family: 'SF Mono', 'Consolas', monospace; text-align: center; text-transform: uppercase; }
.modal-actions { display: flex; justify-content: flex-end; flex-shrink: 0; margin-top: 20px; }
.modal-actions > * + * { margin-left: 8px; }
.modal-actions button { padding: 8px 18px; border-radius: var(--ci-radius-control); font-weight: 600; }
.btn-cancel { background: var(--bg-color); color: var(--ci-link-text); }
.btn-confirm { background: var(--ci-action-fill); color: #fff; }
.modal-folder-list { max-height: 42vh; overflow-y: auto; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); }
.modal-folder-option { display: flex; align-items: center; width: 100%; min-height: 52px; padding: 10px 14px; background: transparent; color: var(--text-primary); text-align: left; overflow-wrap: anywhere; }
.modal-folder-option + .modal-folder-option { border-top: 1px solid var(--ci-divider); }
.modal-folder-option:hover { background: var(--primary-light); }
.modal-folder-option i { margin-right: 10px; color: var(--ci-link-text); }
.folder-opt-count { margin-left: auto; padding-left: 8px; color: var(--ci-secondary-text); font-size: 13px; }
.share-loading, .cluss-loading, .cluss-empty { padding: 24px 0; text-align: center; color: var(--ci-secondary-text); }
.share-code-display { display: flex; align-items: center; justify-content: space-between; padding: 12px; border-radius: var(--ci-radius-row); background: var(--bg-color); }
.share-code { min-width: 0; color: var(--ci-link-text); font-family: 'SF Mono', 'Consolas', monospace; font-size: 24px; line-height: 32px; font-weight: 600; overflow-wrap: anywhere; }
.share-copy-btn { flex-shrink: 0; margin-left: 8px; padding: 8px 16px; border-radius: var(--ci-radius-control); background: var(--ci-action-fill); color: #fff; }
.share-hint, .cluss-hint, .invalid-dialog-desc { margin: 12px 0 0; font-size: 13px; line-height: 22px; color: var(--ci-secondary-text); }
.import-section { flex-shrink: 0; padding: 8px 20px 16px; }
.import-btn { width: 100%; min-height: 44px; padding: 8px 16px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--ci-link-text); font-size: 15px; font-weight: 600; }
.import-btn i { margin-right: 6px; }
.invalid-banner { display: flex; align-items: center; flex-shrink: 0; min-height: 44px; margin: 0 20px 8px; padding: 10px 12px; border: 1px solid var(--warning-color); border-radius: var(--ci-radius-row); background: var(--card-bg); color: var(--text-primary); font-size: 13px; line-height: 20px; cursor: pointer; }
.invalid-banner > i { margin-right: 8px; color: var(--warning-color); }
.invalid-banner-action { flex-shrink: 0; margin-left: auto; padding-left: 8px; color: var(--ci-link-text); }
.invalid-dialog-desc { margin: 0 0 12px; font-size: 15px; line-height: 24px; }
.invalid-dialog-desc b { color: var(--text-primary); }
.invalid-dialog-files, .import-preview-files { max-height: 30vh; overflow-y: auto; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); }
.invalid-dialog-file, .import-preview-file { display: flex; align-items: center; min-height: 44px; padding: 10px 12px; font-size: 13px; line-height: 20px; }
.invalid-dialog-file + .invalid-dialog-file, .import-preview-file + .import-preview-file { border-top: 1px solid var(--ci-divider); }
.invalid-dialog-file > i, .import-preview-file > i { margin-right: 8px; flex-shrink: 0; color: var(--ci-link-text); }
.invalid-file-name, .import-preview-file > span:first-of-type { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.invalid-file-size, .import-file-size { flex-shrink: 0; margin-left: 8px; color: var(--ci-secondary-text); font-size: 12px; }
.invalid-more, .import-more { padding: 10px 12px; color: var(--ci-secondary-text); font-size: 13px; }
.import-preview { margin-top: 12px; }
.import-preview-header { display: flex; align-items: center; flex-wrap: wrap; padding: 12px; border-radius: var(--ci-radius-row); background: var(--bg-color); font-size: 15px; overflow-wrap: anywhere; }
.import-preview-header > i { margin-right: 8px; color: var(--ci-link-text); }
.import-owner { margin-left: auto; padding-left: 8px; font-size: 13px; color: var(--ci-secondary-text); }
.import-preview-count { margin: 10px 0; color: var(--ci-secondary-text); font-size: 13px; }

.cloud-toast { position: fixed; bottom: 100px; left: 50%; z-index: 10002; max-width: calc(100% - 32px); padding: 12px 20px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--text-primary); font-size: 15px; line-height: 24px; text-align: center; box-shadow: var(--ci-glass-shadow); transform: translateX(-50%); animation: toast-in .2s ease; }
.review-toolbar { display: flex; align-items: center; margin-bottom: 12px; }
.review-filter { min-height: 44px; padding: 8px 16px; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-secondary-text); }
.review-filter + .review-filter { margin-left: 4px; }
.review-filter.active { background: var(--ci-sidebar-selected); color: var(--ci-link-text); font-weight: 600; }
.review-count { margin-left: auto; color: var(--ci-secondary-text); font-size: 13px; }
.review-list { display: flex; flex-direction: column; }
.review-item { display: flex; align-items: center; padding: 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group); background: var(--card-bg); }
.review-item + .review-item { margin-top: 10px; }
.review-item.moderated { border-color: var(--danger-color); }
.review-thumb { position: relative; width: 64px; height: 64px; margin-right: 12px; border-radius: var(--ci-radius-row); background: var(--bg-color); overflow: hidden; flex-shrink: 0; }
.review-thumb img { width: 100%; height: 100%; object-fit: cover; }
.review-thumb .media-thumb i { font-size: 24px; }
.review-badge { position: absolute; right: 0; bottom: 0; left: 0; padding: 1px 0; background: var(--danger-color); color: #fff; font-size: 11px; line-height: 18px; text-align: center; }
.deleted-badge { background: var(--ci-secondary-text); color: var(--card-bg); }
.review-info { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.review-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; font-weight: 600; }
.review-meta { margin-top: 4px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); overflow-wrap: anywhere; }
.review-actions { flex-shrink: 0; margin-left: 12px; }
.review-btn { display: inline-flex; align-items: center; justify-content: center; padding: 8px 14px; border-radius: var(--ci-radius-control); background: var(--primary-light); color: var(--ci-link-text); font-size: 14px; }
.review-btn i { margin-right: 6px; }
.review-btn.danger { background: rgba(var(--danger-rgb), .1); color: var(--danger-color); }
.cluss-sheet { display: flex; flex-direction: column; }
.cluss-hint { margin: 0 0 12px; }
.cluss-file-list { display: flex; flex-direction: column; min-height: 0; overflow-y: auto; }
.cluss-file-list--scroll { max-height: 320px; }
.cluss-results { margin-top: 12px; border-top: 1px solid var(--ci-divider); }
.cluss-file-row { display: flex; align-items: center; flex-shrink: 0; min-height: 48px; padding: 8px 4px; font-size: 13px; line-height: 20px; }
.cluss-file-row + .cluss-file-row { border-top: 1px solid var(--ci-divider); }
.cluss-file-row > i:first-child { margin-right: 8px; }
.cluss-check-row { cursor: pointer; }
.cluss-check-row:hover { background: var(--primary-lighter); }
.cluss-check-row input { width: 20px; height: 20px; margin: 0 10px 0 0; flex-shrink: 0; }
.cluss-ok { color: var(--success-color); }
.cluss-warn { color: var(--danger-color); }
.cluss-thumb, .cluss-file-icon { width: 36px; height: 36px; margin-right: 8px; border-radius: 8px; background: var(--bg-color); object-fit: cover; flex-shrink: 0; }
.cluss-file-icon { display: flex; align-items: center; justify-content: center; font-size: 20px; color: var(--ci-link-text); }
.cluss-file-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cluss-file-size { margin-left: 8px; flex-shrink: 0; color: var(--ci-secondary-text); }
.cluss-reason { max-width: 48%; margin-left: 8px; color: var(--ci-secondary-text); overflow-wrap: anywhere; }
@keyframes pulse { 0%, 100% { opacity: .5; } 50% { opacity: 1; } }
@keyframes toast-in { from { opacity: 0; transform: translateX(-50%) translateY(8px); } to { opacity: 1; transform: translateX(-50%) translateY(0); } }
@media (max-width: 600px) { .cloud-content { padding: 0 12px 12px; } .cloud-heading h2 { font-size: 24px; } .upload-code-card { grid-template-columns: minmax(0, 1fr); padding: 10px 14px; } .upload-code-tips { grid-column: 1; grid-row: 4; margin-top: 10px; padding: 10px 0 0; border-left: 0; border-top: 1px solid var(--ci-divider); } .file-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-gap: 10px; } .batch-bar { margin-right: 12px; margin-left: 12px; flex-direction: column; align-items: stretch; padding: 12px; } .batch-count { margin: 0 0 8px; } .batch-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); justify-content: stretch; } .batch-actions button { padding: 8px; font-size: 13px; } .modal-sheet { padding: 20px; } .modal-actions button { padding: 8px 16px; } .share-code { font-size: 22px; } .import-section { padding-right: 12px; padding-left: 12px; } .invalid-banner { margin-right: 12px; margin-left: 12px; flex-wrap: wrap; } .review-item { flex-wrap: wrap; } .review-thumb { width: 52px; height: 52px; } .review-actions { margin-left: 8px; } .review-btn { padding: 8px 10px; } }
@media (max-height: 450px) and (min-width: 601px) { .cloud-heading { padding-bottom: 8px; } .cloud-heading h2 { font-size: 22px; line-height: 28px; } .cloud-heading p { display: none; } .upload-code-card { grid-template-columns: 208px 160px minmax(0, 1fr); grid-column-gap: 16px; padding: 8px 12px; margin-bottom: 8px; } .upload-code-header { grid-row: 1 / 3; } .upload-code-display { grid-column: 2; grid-row: 1; } .upload-code-meta { grid-column: 2; grid-row: 2; font-size: 11px; } .upload-code-tips { grid-column: 3; grid-row: 1 / 3; padding-left: 12px; font-size: 12px; line-height: 18px; } .code-value { font-size: 24px; line-height: 28px; } .folder-tabs { min-height: 52px; margin-bottom: 8px; padding: 2px; } .file-preview { height: 88px; } .empty-state, .loading-state { min-height: 100px; padding: 16px; } }
@media (prefers-reduced-motion: reduce) { .file-card { transition: none; } .skeleton-pulse, .cloud-toast { animation: none; } }
@media (prefers-reduced-transparency: reduce) { .folder-tabs, .batch-bar { background: var(--card-bg); -webkit-backdrop-filter: none; backdrop-filter: none; } }
[data-glass='flat'] .folder-tabs, [data-glass='flat'] .batch-bar, [data-perf='low'] .folder-tabs, [data-perf='low'] .batch-bar, [data-glass-transparency='fully-tinted'] .folder-tabs, [data-glass-transparency='fully-tinted'] .batch-bar { background: var(--card-bg); -webkit-backdrop-filter: none; backdrop-filter: none; }

/* 云盘阅读面到顶，首屏标题避让工具，滚动后文件可从控件间显示。 */
.cloud-heading { min-height: 56px; padding-top: 4px; padding-left: 56px; padding-right: 232px; box-sizing: border-box; }
@media (max-width: 700px) { .cloud-heading { padding-top: 64px; padding-left: 4px; padding-right: 4px; } }

</style>
