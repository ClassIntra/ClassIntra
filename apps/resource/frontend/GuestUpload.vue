<template>
  <div class="guest-upload-page" :class="{ 'camera-active': mode === 'video' && mediaRecorderSupported && !videoBlob }">
    <!-- 顶部 -->
    <div class="guest-header">
      <button class="back-btn" @click="goBack" aria-label="返回">
        <i class="fa-solid fa-arrow-left"></i>
      </button>
      <h2>快捷上传</h2>
    </div>

    <!-- 上传码输入区（无码时显示） -->
    <div v-if="!uploadCode" class="code-input-section">
      <div class="code-input-card">
        <i class="fa-solid fa-key code-input-icon"></i>
        <h3>请输入上传码</h3>
        <p class="code-input-desc">输入云盘用户提供的 6 位上传码，无需登录即可上传文件</p>
        <input
          v-model="manualCode"
          type="text"
          class="code-input"
          aria-label="6 位上传码"
          :aria-invalid="manualError ? 'true' : 'false'"
          aria-describedby="guest-code-help"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          :class="{ 'input-error': manualError }"
          placeholder="6位上传码"
          maxlength="6"
          @input="onManualInput"
          @keyup.enter="!manualChecking && verifyManualCode()"
        />
        <transition name="error-fade">
          <div v-if="manualError" id="guest-code-help" class="code-error" role="alert">{{ manualError }}</div>
        </transition>
        <button class="code-confirm-btn" :disabled="manualCode.length !== 6 || manualChecking" @click="verifyManualCode">
          <span v-if="manualChecking" class="btn-loading"></span>
          <span v-else>验证</span>
        </button>
      </div>
    </div>

    <!-- 主内容（有码时显示） -->
    <div v-else class="upload-main">
      <!-- 上传码条 -->
      <div class="code-bar">
        <span class="code-bar-label">上传码：</span>
        <span class="code-bar-value">{{ uploadCode }}</span>
        <button class="code-bar-change" @click="changeCode">更换</button>
      </div>

      <!-- 模式切换 -->
      <div class="mode-tabs">
        <button class="mode-tab" :class="{ active: mode === 'file' }" :aria-pressed="mode === 'file' ? 'true' : 'false'" :disabled="uploading" @click="switchMode('file')">
          <i class="fa-solid fa-file-arrow-up"></i>
          <span>文件</span>
        </button>
        <button class="mode-tab" :class="{ active: mode === 'audio' }" :aria-pressed="mode === 'audio' ? 'true' : 'false'" :disabled="uploading" @click="switchMode('audio')">
          <i class="fa-solid fa-microphone"></i>
          <span>录音</span>
        </button>
        <button class="mode-tab" :class="{ active: mode === 'video' }" :aria-pressed="mode === 'video' ? 'true' : 'false'" :disabled="uploading" @click="switchMode('video')">
          <i class="fa-solid fa-video"></i>
          <span>录像</span>
        </button>
      </div>

      <!-- 文件上传模式 -->
      <div v-if="mode === 'file'" class="mode-content">
        <input ref="fileInput" type="file" accept="image/*,audio/*,video/*" multiple style="display:none" @change="onFileSelect" />
        <div v-if="selectedFiles.length === 0" class="empty-upload" role="button" tabindex="0" @keydown.enter.prevent="$refs.fileInput.click()" @keydown.space.prevent="$refs.fileInput.click()" @click="$refs.fileInput.click()">
          <i class="fa-solid fa-cloud-arrow-up"></i>
          <p>点击选择文件</p>
          <p class="empty-hint">支持图片/音频/视频</p>
        </div>
        <div v-else class="file-list">
          <div v-for="(f, i) in selectedFiles" :key="i" class="file-item">
            <div class="file-item-icon">
              <i :class="getFileIcon(f)"></i>
            </div>
            <div class="file-item-info">
              <span class="file-item-name">{{ f.name }}</span>
              <span class="file-item-size">{{ formatSize(f.size) }}</span>
            </div>
            <button class="file-item-remove" :disabled="uploading" :aria-label="'移除 ' + f.name" @click="removeFile(i)">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
          <div class="file-actions">
            <button class="action-btn-secondary" :disabled="uploading" @click="$refs.fileInput.click()">添加更多</button>
            <button class="action-btn-primary" :disabled="uploading" @click="uploadFiles">
              <span v-if="uploading" class="btn-loading-small"></span>
              <span v-else>上传 {{ selectedFiles.length }} 个文件</span>
            </button>
          </div>
        </div>
      </div>

      <!-- 录音模式 -->
      <div v-if="mode === 'audio'" class="mode-content">
        <div v-if="!mediaRecorderSupported" class="not-supported">
          <i class="fa-solid fa-triangle-exclamation"></i>
          <p>当前浏览器不支持录音功能</p>
        </div>
        <div v-else-if="!audioBlob" class="record-area">
          <div class="record-timer" :class="{ recording: audioRecording, paused: audioPaused }">
            {{ formatTime(recordSeconds) }}
          </div>
          <canvas ref="audioWaveform" class="audio-waveform" width="600" height="80"></canvas>
          <div class="record-pulse-wrap">
            <div class="record-pulse" :class="{ active: audioRecording && !audioPaused }"></div>
            <button class="record-btn" :class="{ recording: audioRecording }" :aria-label="audioRecording ? '结束录音' : '开始录音'" @click="toggleAudioRecord">
              <i :class="audioRecording ? 'fa-solid fa-stop' : 'fa-solid fa-microphone'"></i>
            </button>
          </div>
          <button v-if="audioRecording" class="pause-btn" @click="toggleAudioPause">
            <i :class="audioPaused ? 'fa-solid fa-play' : 'fa-solid fa-pause'"></i>
            <span>{{ audioPaused ? '继续' : '暂停' }}</span>
          </button>
          <p class="record-hint" v-if="!audioRecording">点击按钮开始录音</p>
          <p class="record-hint" v-else-if="audioPaused">已暂停，点击继续录音</p>
          <p class="record-hint" v-else>录音中...</p>
        </div>
        <div v-else class="record-preview">
          <div class="preview-label">
            <i class="fa-solid fa-music"></i>
            <span>录音完成</span>
          </div>
          <audio :src="audioUrl" controls class="preview-audio"></audio>
          <div class="preview-actions">
            <button class="action-btn-secondary" @click="resetAudio">重录</button>
            <button class="action-btn-primary" :disabled="uploading" @click="uploadAudio">
              <span v-if="uploading" class="btn-loading-small"></span>
              <span v-else>上传录音</span>
            </button>
          </div>
        </div>
      </div>

      <!-- 录像模式 - 全屏相机（未录制时） -->
      <div v-if="mode === 'video' && mediaRecorderSupported && !videoBlob" class="video-fullscreen">
        <video ref="videoPreview" autoplay muted playsinline></video>
        <!-- 顶部栏 -->
        <div class="vf-top-bar">
          <div v-if="videoRecording" class="vf-rec-badge">
            <span class="rec-dot"></span>
            <span>{{ formatTime(recordSeconds) }}</span>
          </div>
        </div>
        <!-- 中心提示 -->
        <div v-if="!videoRecording && cameraReady && !videoError" class="vf-hint">点击按钮开始录像</div>
        <div v-else-if="videoRecording && !videoPaused" class="vf-hint">录像中</div>
        <div v-else-if="videoPaused" class="vf-hint">已暂停</div>
        <!-- 错误覆盖 -->
        <div v-if="videoError" class="vf-error">
          <i class="fa-solid fa-video-slash"></i>
          <p>{{ videoError }}</p>
          <button class="vf-error-btn" @click="startCamera">重试</button>
        </div>
        <!-- 底部控制栏 -->
        <div class="vf-bottom-bar">
          <div class="vf-side-slot">
            <button v-if="!videoRecording && cameraReady" class="vf-side-btn" @click="switchCamera">
              <i class="fa-solid fa-camera-rotate"></i>
              <span>翻转</span>
            </button>
          </div>
          <button class="vf-record-btn" :class="{ recording: videoRecording }" :aria-label="videoRecording ? '结束录像' : '开始录像'" @click="toggleVideoRecord">
            <span class="vf-btn-inner"></span>
          </button>
          <div class="vf-side-slot">
            <button v-if="videoRecording" class="vf-side-btn" @click="toggleVideoPause">
              <i :class="videoPaused ? 'fa-solid fa-play' : 'fa-solid fa-pause'"></i>
              <span>{{ videoPaused ? '继续' : '暂停' }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- 录像模式 - 预览/不支持（在 mode-content 中） -->
      <div v-if="mode === 'video'" class="mode-content">
        <div v-if="!mediaRecorderSupported" class="not-supported">
          <i class="fa-solid fa-triangle-exclamation"></i>
          <p>当前浏览器不支持录像功能</p>
        </div>
        <div v-if="videoBlob" class="record-preview">
          <div class="preview-label">
            <i class="fa-solid fa-film"></i>
            <span>录像完成</span>
          </div>
          <video :src="videoUrl" controls class="preview-video"></video>
          <div class="preview-actions">
            <button class="action-btn-secondary" @click="resetVideo">重录</button>
            <button class="action-btn-primary" :disabled="uploading" @click="uploadVideo">
              <span v-if="uploading" class="btn-loading-small"></span>
              <span v-else>上传视频</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 上传进度 -->
    <div v-if="uploading" class="upload-overlay">
      <div class="upload-progress-box" role="status" aria-live="polite">
        <div v-if="uploadProgress > 0" class="upload-progress-bar">
          <div class="upload-progress-fill" :style="{ width: uploadProgress + '%' }"></div>
        </div>
        <div v-else class="upload-spinner"></div>
        <span>{{ uploadProgress > 0 ? '上传中 ' + uploadProgress + '%' : '正在上传...' }}</span>
      </div>
    </div>

    <!-- 成功提示 -->
    <transition name="toast-fade">
      <div v-if="toastMsg" class="toast-msg" :class="toastType" role="status">{{ toastMsg }}</div>
    </transition>
  </div>
</template>

<script>
import axios from 'axios';
import { isMediaRecorderSupported, pickMimeTypes, extFromMime, getMediaTypeByName, getMediaError, getAudioConstraints, getVideoAudioConstraints } from '@/utils/media-recorder.js';

export default {
  name: 'GuestUpload',
  data: function() {
    return {
      uploadCode: '',
      manualCode: '',
      manualError: '',
      manualChecking: false,
      mode: 'file',
      uploading: false,
      uploadProgress: 0,
      toastMsg: '',
      toastType: 'success',
      toastTimer: null,
      // 文件上传
      selectedFiles: [],
      // 录音
      audioRecording: false,
      audioPaused: false,
      audioBlob: null,
      audioUrl: '',
      audioRecorder: null,
      audioChunks: [],
      audioStream: null,
      audioAnalyser: null,
      audioContext: null,
      waveformRaf: null,
      // 录像
      videoRecording: false,
      videoPaused: false,
      videoBlob: null,
      videoUrl: '',
      videoRecorder: null,
      videoChunks: [],
      videoStream: null,
      cameraReady: false,
      facingMode: 'user',
      videoError: '',
      // 计时器
      recordSeconds: 0,
      recordTimer: null
    };
  },
  computed: {
    mediaRecorderSupported: function() {
      return isMediaRecorderSupported();
    }
  },
  mounted: function() {
    var code = this.$route.query.code;
    if (code) {
      this.uploadCode = String(code).toUpperCase();
    }
  },
  beforeDestroy: function() {
    this.cleanupAudio();
    this.cleanupVideo();
    if (this.recordTimer) {
      clearInterval(this.recordTimer);
      this.recordTimer = null;
    }
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
  },
  methods: {
    // ===== 通用 =====
    goBack: function() {
      this.cleanupAudio();
      this.cleanupVideo();
      if (window.history.length > 1) {
        this.$router.go(-1);
      } else {
        this.$router.push('/login');
      }
    },
    showToast: function(msg, type) {
      var self = this;
      self.toastMsg = msg;
      self.toastType = type || 'success';
      if (self.toastTimer) clearTimeout(self.toastTimer);
      self.toastTimer = setTimeout(function() {
        self.toastMsg = '';
      }, 2500);
    },
    formatTime: function(s) {
      var m = Math.floor(s / 60);
      var sec = s % 60;
      var pad = function(n) { return n < 10 ? '0' + n : '' + n; };
      return pad(m) + ':' + pad(sec);
    },
    formatSize: function(bytes) {
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
      return (bytes / 1024 / 1024).toFixed(1) + ' MB';
    },
    getFileIcon: function(f) {
      var type = getMediaTypeByName(f.name);
      if (type === 'image') return 'fa-solid fa-image';
      if (type === 'video') return 'fa-solid fa-film';
      if (type === 'audio') return 'fa-solid fa-music';
      return 'fa-solid fa-file';
    },

    // ===== 上传码输入 =====
    onManualInput: function() {
      this.manualCode = this.manualCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (this.manualError) this.manualError = '';
    },
    verifyManualCode: function() {
      var self = this;
      if (self.manualCode.length !== 6) {
        self.manualError = '请输入6位上传码';
        return;
      }
      self.manualChecking = true;
      self.manualError = '';
      axios.post('/api/cloud/verify-code', { code: self.manualCode }).then(function(res) {
        self.manualChecking = false;
        var data = res.data;
        if (data.code === 200 && data.data && data.data.valid) {
          self.uploadCode = self.manualCode;
        } else {
          self.manualError = (data.data && data.data.message) || '上传码无效';
        }
      }).catch(function() {
        self.manualChecking = false;
        self.manualError = '验证失败，请检查网络';
      });
    },
    changeCode: function() {
      // 清理录音录像资源，避免摄像头/麦克风泄漏（不重启摄像头，因为要切回输入码界面）
      this.cleanupAudio();
      this.cleanupVideo();
      if (this.audioUrl) URL.revokeObjectURL(this.audioUrl);
      if (this.videoUrl) URL.revokeObjectURL(this.videoUrl);
      this.audioBlob = null;
      this.audioUrl = '';
      this.audioChunks = [];
      this.videoBlob = null;
      this.videoUrl = '';
      this.videoChunks = [];
      this.recordSeconds = 0;
      this.stopTimer();
      // 重置为文件模式，避免重新输入码后摄像头状态混乱
      this.mode = 'file';
      this.uploadCode = '';
      this.manualCode = '';
      this.manualError = '';
    },

    // ===== 模式切换 =====
    switchMode: function(m) {
      if (this.mode === m) return;
      // 离开录音/录像模式时清理
      if (this.mode === 'audio') this.cleanupAudio();
      if (this.mode === 'video') this.cleanupVideo();
      this.mode = m;
      // 等待 DOM 渲染完成（videoPreview ref 才存在）再启动摄像头
      if (m === 'video' && !this.videoBlob) {
        var self = this;
        this.$nextTick(function() {
          self.startCamera();
        });
      }
    },

    // ===== 文件上传 =====
    onFileSelect: function(e) {
      var files = e.target.files;
      for (var i = 0; i < files.length; i++) {
        this.selectedFiles.push(files[i]);
      }
      e.target.value = '';
    },
    removeFile: function(idx) {
      this.selectedFiles.splice(idx, 1);
    },
    uploadFiles: function() {
      var self = this;
      if (self.selectedFiles.length === 0) return;
      self.uploading = true;
      var completed = 0;
      var failed = 0;
      var total = self.selectedFiles.length;

      function onDone() {
        completed++;
        if (completed >= total) {
          self.uploading = false;
          if (failed > 0) {
            self.showToast('上传完成，' + failed + ' 个失败', 'error');
          } else {
            self.showToast('全部上传成功', 'success');
            self.selectedFiles = [];
          }
        }
      }

      for (var i = 0; i < total; i++) {
        (function(file) {
          var fd = new FormData();
          // code/mediaType 必须在 file 之前，否则 multer 中 req.body 为空
          fd.append('code', self.uploadCode);
          fd.append('mediaType', getMediaTypeByName(file.name));
          fd.append('file', file);
          axios.post('/api/cloud/guest-upload', fd, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 120000
          }).then(function() {
            onDone();
          }).catch(function() {
            failed++;
            onDone();
          });
        })(self.selectedFiles[i]);
      }
    },

    // ===== 录音 =====
    toggleAudioRecord: function() {
      if (this.audioRecording) {
        this.stopAudioRecord();
      } else {
        this.startAudioRecord();
      }
    },
    startAudioRecord: function() {
      var self = this;
      if (!isMediaRecorderSupported()) {
        self.showToast('浏览器不支持录音', 'error');
        return;
      }
      if (!window.isSecureContext) {
        self.showToast('录音需要 HTTPS 安全环境', 'error');
        return;
      }
      navigator.mediaDevices.getUserMedia({ audio: getAudioConstraints(), video: false }).then(function(stream) {
        self.audioStream = stream;
        self.audioChunks = [];
        // 创建 AnalyserNode 用于波形可视化
        try {
          var AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            self.audioContext = new AudioCtx();
            var source = self.audioContext.createMediaStreamSource(stream);
            var analyser = self.audioContext.createAnalyser();
            analyser.fftSize = 128;
            analyser.smoothingTimeConstant = 0.7;
            source.connect(analyser);
            self.audioAnalyser = analyser;
          }
        } catch (e) {}
        var mime = pickMimeTypes('audio');
        var options = { audioBitsPerSecond: 256000 }; // 256kbps 高质量语音
        if (mime) options.mimeType = mime;
        var recorder = new MediaRecorder(stream, options);
        recorder.ondataavailable = function(e) {
          if (e.data && e.data.size > 0) {
            self.audioChunks.push(e.data);
          }
        };
        recorder.onstop = function() {
          var type = mime || 'audio/webm';
          self.audioBlob = new Blob(self.audioChunks, { type: type });
          self.audioUrl = URL.createObjectURL(self.audioBlob);
          self.cleanupAudioStream();
        };
        recorder.start(1000);
        self.audioRecorder = recorder;
        self.audioRecording = true;
        self.audioPaused = false;
        self.recordSeconds = 0;
        self.startTimer();
        self.$nextTick(function() {
          self.startWaveform();
        });
      }).catch(function(err) {
        self.showToast(getMediaError(err), 'error');
      });
    },
    stopAudioRecord: function() {
      this.stopWaveform();
      if (this.audioRecorder && this.audioRecorder.state !== 'inactive') {
        this.audioRecorder.stop();
      }
      this.audioRecording = false;
      this.audioPaused = false;
      this.stopTimer();
    },
    toggleAudioPause: function() {
      if (!this.audioRecorder) return;
      if (this.audioPaused) {
        this.audioRecorder.resume();
        this.audioPaused = false;
        this.startTimer();
        this.startWaveform();
      } else {
        this.audioRecorder.pause();
        this.audioPaused = true;
        this.stopTimer();
        this.stopWaveform();
      }
    },
    // 波形可视化绘制
    startWaveform: function() {
      var self = this;
      if (!self.audioAnalyser) return;
      var canvas = self.$refs.audioWaveform;
      if (!canvas) return;
      var ctx = canvas.getContext('2d');
      var bufferLength = self.audioAnalyser.frequencyBinCount;
      var dataArray = new Uint8Array(bufferLength);

      function draw() {
        if (!self.audioAnalyser || !self.audioRecording || self.audioPaused) {
          return;
        }
        self.waveformRaf = requestAnimationFrame(draw);
        self.audioAnalyser.getByteFrequencyData(dataArray);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        var barCount = Math.min(bufferLength, 48);
        var gap = 2;
        var barWidth = (canvas.width - gap * (barCount - 1)) / barCount;
        for (var i = 0; i < barCount; i++) {
          var value = dataArray[i];
          var barHeight = Math.max(2, (value / 255) * canvas.height);
          var x = i * (barWidth + gap);
          var y = (canvas.height - barHeight) / 2;
          var alpha = 0.4 + (value / 255) * 0.6;
          ctx.fillStyle = self.audioPaused ? 'rgba(255, 149, 0, ' + alpha + ')'
                                            : 'rgba(255, 59, 48, ' + alpha + ')';
          ctx.fillRect(x, y, barWidth, barHeight);
        }
      }
      draw();
    },
    stopWaveform: function() {
      if (this.waveformRaf) {
        cancelAnimationFrame(this.waveformRaf);
        this.waveformRaf = null;
      }
      // 清空画布
      var canvas = this.$refs.audioWaveform;
      if (canvas) {
        var ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    },
    resetAudio: function() {
      this.stopWaveform();
      if (this.audioUrl) URL.revokeObjectURL(this.audioUrl);
      this.audioBlob = null;
      this.audioUrl = '';
      this.audioChunks = [];
      this.recordSeconds = 0;
    },
    cleanupAudioStream: function() {
      if (this.audioStream) {
        var tracks = this.audioStream.getTracks();
        for (var i = 0; i < tracks.length; i++) {
          tracks[i].stop();
        }
        this.audioStream = null;
      }
    },
    cleanupAudio: function() {
      this.stopTimer();
      this.stopWaveform();
      if (this.audioRecorder && this.audioRecorder.state !== 'inactive') {
        try { this.audioRecorder.stop(); } catch (e) {}
      }
      this.cleanupAudioStream();
      if (this.audioContext) {
        try { this.audioContext.close(); } catch (e) {}
        this.audioContext = null;
      }
      this.audioAnalyser = null;
      this.audioRecording = false;
      this.audioPaused = false;
    },
    uploadAudio: function() {
      var self = this;
      if (!self.audioBlob) return;
      self.uploading = true;
      self.uploadProgress = 0;
      var ext = extFromMime(self.audioBlob.type, 'audio');
      var filename = 'recording_' + Date.now() + ext;
      var file = new File([self.audioBlob], filename, { type: self.audioBlob.type });
      var fd = new FormData();
      // code/mediaType 必须在 file 之前，否则 multer 中 req.body 为空
      fd.append('code', self.uploadCode);
      fd.append('mediaType', 'audio');
      fd.append('file', file);
      axios.post('/api/cloud/guest-upload', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120000,
        onUploadProgress: function(e) {
          if (e.lengthComputable) {
            self.uploadProgress = Math.round((e.loaded / e.total) * 100);
          }
        }
      }).then(function() {
        self.uploading = false;
        self.uploadProgress = 0;
        self.showToast('录音上传成功', 'success');
        self.resetAudio();
      }).catch(function(err) {
        self.uploading = false;
        self.uploadProgress = 0;
        var msg = (err.response && err.response.data && err.response.data.message) || '上传失败，请重试';
        self.showToast(msg, 'error');
      });
    },

    // ===== 录像 =====
    startCamera: function() {
      var self = this;
      self.videoError = '';
      self.cameraReady = false;
      if (!isMediaRecorderSupported()) {
        self.videoError = '浏览器不支持录像';
        return;
      }
      if (!window.isSecureContext) {
        self.videoError = '录像需要 HTTPS 安全环境';
        return;
      }
      var constraints = {
        video: { facingMode: self.facingMode, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } },
        audio: getVideoAudioConstraints()
      };
      navigator.mediaDevices.getUserMedia(constraints).then(function(stream) {
        self.videoStream = stream;
        var video = self.$refs.videoPreview;
        if (video) {
          video.srcObject = stream;
          video.play().catch(function() {});
        }
        self.cameraReady = true;
      }).catch(function(err) {
        self.videoError = self.getMediaError(err);
      });
    },
    switchCamera: function() {
      this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';
      // 停止当前流并重新启动
      this.cleanupVideoStream();
      this.cameraReady = false;
      this.startCamera();
    },
    toggleVideoRecord: function() {
      if (this.videoRecording) {
        this.stopVideoRecord();
      } else {
        this.startVideoRecord();
      }
    },
    startVideoRecord: function() {
      var self = this;
      if (!self.videoStream) {
        self.showToast('摄像头未就绪', 'error');
        return;
      }
      self.videoChunks = [];
      var mime = pickMimeTypes('video');
      var options = { videoBitsPerSecond: 8000000, audioBitsPerSecond: 256000 }; // 8Mbps 1080p60 画质 + 256kbps 音质
      if (mime) options.mimeType = mime;
      try {
        var recorder = new MediaRecorder(self.videoStream, options);
      } catch (e) {
        self.showToast('无法启动录像：' + e.message, 'error');
        return;
      }
      recorder.ondataavailable = function(e) {
        if (e.data && e.data.size > 0) {
          self.videoChunks.push(e.data);
        }
      };
      recorder.onstop = function() {
        var type = mime || 'video/webm';
        self.videoBlob = new Blob(self.videoChunks, { type: type });
        self.videoUrl = URL.createObjectURL(self.videoBlob);
        // 停止摄像头预览
        self.cleanupVideoStream();
        self.cameraReady = false;
      };
      recorder.start(1000);
      self.videoRecorder = recorder;
      self.videoRecording = true;
      self.videoPaused = false;
      self.recordSeconds = 0;
      self.startTimer();
    },
    stopVideoRecord: function() {
      if (this.videoRecorder && this.videoRecorder.state !== 'inactive') {
        this.videoRecorder.stop();
      }
      this.videoRecording = false;
      this.videoPaused = false;
      this.stopTimer();
    },
    toggleVideoPause: function() {
      if (!this.videoRecorder) return;
      if (this.videoPaused) {
        this.videoRecorder.resume();
        this.videoPaused = false;
        this.startTimer();
      } else {
        this.videoRecorder.pause();
        this.videoPaused = true;
        this.stopTimer();
      }
    },
    resetVideo: function() {
      if (this.videoUrl) URL.revokeObjectURL(this.videoUrl);
      this.videoBlob = null;
      this.videoUrl = '';
      this.videoChunks = [];
      this.recordSeconds = 0;
      // 等待 DOM 渲染回 video-area（videoPreview ref 恢复）再启动摄像头
      var self = this;
      this.$nextTick(function() {
        self.startCamera();
      });
    },
    cleanupVideoStream: function() {
      if (this.videoStream) {
        var tracks = this.videoStream.getTracks();
        for (var i = 0; i < tracks.length; i++) {
          tracks[i].stop();
        }
        this.videoStream = null;
      }
      var video = this.$refs.videoPreview;
      if (video) video.srcObject = null;
    },
    cleanupVideo: function() {
      this.stopTimer();
      if (this.videoRecorder && this.videoRecorder.state !== 'inactive') {
        try { this.videoRecorder.stop(); } catch (e) {}
      }
      this.cleanupVideoStream();
      this.videoRecording = false;
      this.videoPaused = false;
      this.cameraReady = false;
    },
    uploadVideo: function() {
      var self = this;
      if (!self.videoBlob) return;
      self.uploading = true;
      self.uploadProgress = 0;
      var ext = extFromMime(self.videoBlob.type, 'video');
      var filename = 'video_' + Date.now() + ext;
      var file = new File([self.videoBlob], filename, { type: self.videoBlob.type });
      var fd = new FormData();
      // code/mediaType 必须在 file 之前，否则 multer 中 req.body 为空
      fd.append('code', self.uploadCode);
      fd.append('mediaType', 'video');
      fd.append('file', file);
      axios.post('/api/cloud/guest-upload', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 300000,
        onUploadProgress: function(e) {
          if (e.lengthComputable) {
            self.uploadProgress = Math.round((e.loaded / e.total) * 100);
          }
        }
      }).then(function() {
        self.uploading = false;
        self.uploadProgress = 0;
        self.showToast('视频上传成功', 'success');
        self.resetVideo();
      }).catch(function(err) {
        self.uploading = false;
        self.uploadProgress = 0;
        var msg = (err.response && err.response.data && err.response.data.message) || '上传失败，请重试';
        self.showToast(msg, 'error');
      });
    },

    // ===== 计时器 =====
    startTimer: function() {
      var self = this;
      self.stopTimer();
      self.recordTimer = setInterval(function() {
        self.recordSeconds++;
      }, 1000);
    },
    stopTimer: function() {
      if (this.recordTimer) {
        clearInterval(this.recordTimer);
        this.recordTimer = null;
      }
    }
  }
};
</script>

<style scoped>
.guest-upload-page { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; background: var(--bg-color); color: var(--text-primary); font-size: 15px; line-height: 24px; letter-spacing: 0; }
button, input, select { font: inherit; }
button { min-width: 44px; min-height: 44px; border: none; cursor: pointer; transition: transform .18s ease, opacity .18s ease; }
.guest-upload-page button:active:not(:disabled) { transform: scale(.98); }
.guest-upload-page button:disabled { opacity: .5; cursor: default; }
.guest-upload-page button:focus, .guest-upload-page input:focus, .guest-upload-page select:focus, .empty-upload:focus { outline: 2px solid var(--ci-link-text); outline-offset: 2px; }

/* 上传工作面板：实体内容、胶囊工具条，两个入口共用相同几何。 */
.upload-header, .guest-header { position: relative; z-index: 101; display: flex; align-items: center; flex-shrink: 0; height: 68px; padding: 12px 16px; }
.upload-header h2, .guest-header h2 { position: absolute; left: 50%; top: 12px; transform: translateX(-50%); max-width: calc(100% - 144px); margin: 0; padding: 10px 20px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-glass-fill); box-shadow: var(--ci-glass-shadow); color: var(--text-primary); font-size: 17px; line-height: 24px; font-weight: 600; white-space: nowrap; -webkit-backdrop-filter: blur(var(--ci-glass-blur)); backdrop-filter: blur(var(--ci-glass-blur)); }
.back-btn { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-glass-fill); color: var(--ci-link-text); box-shadow: var(--ci-glass-shadow); -webkit-backdrop-filter: blur(var(--ci-glass-blur)); backdrop-filter: blur(var(--ci-glass-blur)); }
.mode-tabs { position: relative; z-index: 101; display: flex; align-self: center; flex-shrink: 0; width: calc(100% - 40px); max-width: 640px; min-height: 52px; margin: 4px auto 12px; padding: 4px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-glass-fill); box-shadow: var(--ci-glass-shadow); -webkit-backdrop-filter: blur(var(--ci-glass-blur)); backdrop-filter: blur(var(--ci-glass-blur)); }
.mode-tab { display: flex; align-items: center; justify-content: center; flex: 1; min-width: 0; min-height: 44px; padding: 8px 12px; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-secondary-text); }
.mode-tab + .mode-tab { margin-left: 4px; }
.mode-tab i { margin-right: 8px; font-size: 17px; }
.mode-tab.active { background: var(--card-bg); color: var(--ci-link-text); box-shadow: 0 1px 4px rgba(0, 0, 0, .08); font-weight: 600; }
.mode-content { display: flex; flex-direction: column; flex: 1; align-self: center; width: 100%; max-width: 760px; min-height: 0; padding: 4px 20px 20px; overflow-y: auto; -webkit-overflow-scrolling: touch; }
.upload-actions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-gap: 12px; width: 100%; margin: 0 auto; }
.upload-action-btn { display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 0; min-height: 160px; padding: 24px 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group); background: var(--card-bg); color: var(--text-primary); }
.upload-action-btn i { display: flex; align-items: center; justify-content: center; width: 52px; height: 52px; margin-bottom: 16px; border-radius: var(--ci-radius-row); background: var(--primary-light); color: var(--ci-link-text); font-size: 24px; }
.upload-action-btn span { font-size: 15px; line-height: 24px; font-weight: 600; }
.empty-upload { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 208px; padding: 24px; border: 1px dashed var(--ci-link-text); border-radius: var(--ci-radius-group); background: var(--card-bg); color: var(--text-primary); text-align: center; cursor: pointer; }
.empty-upload i { margin-bottom: 12px; color: var(--ci-link-text); font-size: 36px; }
.empty-upload p { margin: 0; font-size: 16px; line-height: 24px; }
.empty-upload .empty-hint { margin-top: 4px; font-size: 13px; color: var(--ci-secondary-text); }
.file-list { display: flex; flex-direction: column; flex-shrink: 0; padding: 4px 12px 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group); background: var(--card-bg); }
.file-item { display: flex; align-items: center; min-width: 0; min-height: 72px; padding: 10px 0; }
.file-item + .file-item { border-top: 1px solid var(--ci-divider); }
.file-item-icon { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; margin-right: 12px; border-radius: var(--ci-radius-row); background: var(--primary-light); color: var(--ci-link-text); font-size: 20px; flex-shrink: 0; }
.file-item-info { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.file-item-name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--text-primary); font-size: 15px; line-height: 24px; font-weight: 600; }
.file-item-size { margin-top: 2px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.file-item-remove { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; margin-left: 8px; padding: 0; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-secondary-text); flex-shrink: 0; }
.file-actions, .preview-actions { display: flex; flex-shrink: 0; margin-top: 12px; }
.file-actions > * + *, .preview-actions > * + * { margin-left: 12px; }
.action-btn-primary, .action-btn-secondary { display: flex; align-items: center; justify-content: center; flex: 1; min-width: 0; min-height: 48px; padding: 10px 16px; border-radius: var(--ci-radius-control); font-size: 15px; line-height: 24px; font-weight: 600; }
.action-btn-primary { border: 1px solid transparent; background: var(--ci-action-fill); color: #fff; }
.action-btn-secondary { border: 1px solid var(--ci-divider); background: var(--bg-color); color: var(--ci-link-text); }
.upload-loading, .upload-success { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: 1; min-height: 160px; padding: 24px; color: var(--ci-secondary-text); text-align: center; }
.upload-loading > * + *, .upload-success > * + * { margin-top: 12px; }
.upload-success i { color: var(--success-color); font-size: 44px; }
.upload-success p { margin: 12px 0; color: var(--text-primary); font-size: 17px; font-weight: 600; }
.upload-again { min-height: 44px; padding: 8px 24px; border-radius: var(--ci-radius-control); background: var(--ci-action-fill); color: #fff; }
.record-area { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: 1; min-height: 288px; padding: 20px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group); background: var(--card-bg); text-align: center; }
.record-area > * + * { margin-top: 12px; }
.record-timer { font-family: 'SF Mono', 'Menlo', 'Consolas', monospace; font-size: 40px; line-height: 48px; font-weight: 400; font-variant-numeric: tabular-nums; color: var(--text-primary); }
.record-timer.recording { color: var(--danger-color); }
.record-timer.paused { color: var(--ci-secondary-text); }
.audio-waveform { width: 100%; max-width: 360px; height: 48px; }
.record-pulse-wrap { position: relative; display: flex; align-items: center; justify-content: center; }
.record-pulse { position: absolute; width: 64px; height: 64px; border-radius: 50%; background: var(--danger-color); opacity: 0; pointer-events: none; }
.record-pulse.active { animation: pulse-ring 1.6s ease-out infinite; }
.record-btn { position: relative; display: flex; align-items: center; justify-content: center; width: 64px; height: 64px; border-radius: 50%; background: var(--danger-color); color: #fff; font-size: 26px; box-shadow: 0 3px 12px rgba(0, 0, 0, .12); }
.record-btn.recording { background: var(--danger-color); }
.pause-btn { display: flex; align-items: center; justify-content: center; min-height: 44px; padding: 8px 20px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control); background: var(--bg-color); color: var(--ci-link-text); }
.pause-btn i { margin-right: 8px; }
.record-hint { margin: 12px 0 0; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.record-preview { display: flex; flex-direction: column; flex-shrink: 0; padding: 20px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group); background: var(--card-bg); }
.preview-label { display: flex; align-items: center; margin-bottom: 16px; color: var(--text-primary); font-size: 17px; line-height: 24px; font-weight: 600; }
.preview-label i { margin-right: 8px; color: var(--success-color); }
.preview-audio { width: 100%; }
.preview-video { width: 100%; max-height: 36vh; border-radius: var(--ci-radius-row); background: #000; }
.not-supported { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 180px; padding: 24px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group); background: var(--card-bg); color: var(--ci-secondary-text); text-align: center; }
.not-supported i { font-size: 32px; color: var(--warning-color); }
.not-supported p { margin: 12px 0 0; }
/* 相机保持真实全屏预览，顶部模式切换仍然可触达。 */
.video-fullscreen { position: fixed; top: 68px; right: 0; bottom: 0; left: 0; z-index: 100; overflow: hidden; background: #000; }
.video-fullscreen video { width: 100%; height: 100%; object-fit: cover; }
.camera-active .folder-select-bar, .camera-active .code-bar { display: none; }
.camera-active .mode-content { visibility: hidden; }
.vf-top-bar { position: absolute; top: 72px; right: 0; left: 0; z-index: 2; display: flex; justify-content: center; padding: 8px 16px; pointer-events: none; }
.vf-rec-badge { display: flex; align-items: center; min-height: 32px; padding: 4px 12px; border-radius: var(--ci-radius-control); background: rgba(0, 0, 0, .75); color: #fff; font-family: 'SF Mono', 'Menlo', monospace; font-size: 15px; line-height: 24px; font-variant-numeric: tabular-nums; }
.rec-dot { width: 8px; height: 8px; margin-right: 8px; border-radius: 50%; background: var(--danger-color); animation: rec-blink 1s ease infinite; }
.vf-hint { position: absolute; top: 48%; left: 50%; z-index: 2; transform: translate(-50%, -50%); max-width: calc(100% - 32px); padding: 6px 12px; border-radius: var(--ci-radius-control); background: rgba(0, 0, 0, .65); color: #fff; font-size: 15px; line-height: 24px; text-align: center; pointer-events: none; }
.vf-error { position: absolute; top: 68px; right: 0; bottom: 0; left: 0; z-index: 3; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 20px; background: rgba(0, 0, 0, .9); color: #fff; text-align: center; overflow-y: auto; }
.vf-error > * + * { margin-top: 12px; }
.vf-error i { font-size: 32px; }
.vf-error p { margin: 12px 0; font-size: 15px; }
.vf-error-btn { min-height: 44px; padding: 8px 28px; border-radius: var(--ci-radius-control); background: var(--ci-action-fill); color: #fff; }
.vf-bottom-bar { position: absolute; right: 0; bottom: 0; left: 0; z-index: 2; display: flex; align-items: center; justify-content: center; padding: 12px 20px 16px; background: linear-gradient(to top, rgba(0, 0, 0, .65), transparent); }
.vf-side-slot { display: flex; justify-content: center; width: 100px; }
.vf-side-btn { display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 56px; min-height: 56px; padding: 4px 8px; border-radius: var(--ci-radius-row); background: rgba(0, 0, 0, .5); color: #fff; font-size: 13px; line-height: 20px; }
.vf-side-btn i { margin-bottom: 2px; font-size: 20px; }
.vf-record-btn { display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 64px; height: 64px; margin: 0 12px; padding: 5px; border: 3px solid #fff; border-radius: 50%; background: transparent; }
.vf-btn-inner { width: 100%; height: 100%; border-radius: 50%; background: #fff; transition: transform .2s ease; }
.vf-record-btn.recording { border-color: var(--danger-color); }
.vf-record-btn.recording .vf-btn-inner { border-radius: 8px; background: var(--danger-color); transform: scale(.48); }
.upload-overlay { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 10000; display: flex; align-items: center; justify-content: center; padding: 20px; background: rgba(0, 0, 0, .45); }
.upload-progress-box { display: flex; flex-direction: column; align-items: center; min-width: 240px; max-width: 100%; padding: 28px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-panel); background: var(--card-bg); color: var(--text-primary); box-shadow: var(--ci-glass-shadow); }
.upload-progress-box > * + * { margin-top: 16px; }
.upload-progress-bar { width: 220px; max-width: 100%; height: 4px; border-radius: var(--ci-radius-control); background: var(--ci-divider); overflow: hidden; }
.upload-progress-fill { height: 100%; border-radius: inherit; background: var(--ci-action-fill); }
.upload-spinner { width: 32px; height: 32px; border: 3px solid var(--ci-divider); border-top-color: var(--primary-color); border-radius: 50%; animation: spin .8s linear infinite; }
.btn-loading, .btn-loading-small { display: inline-block; width: 18px; height: 18px; border: 2px solid rgba(255, 255, 255, .4); border-top-color: #fff; border-radius: 50%; animation: spin .8s linear infinite; }
.toast-msg { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); z-index: 10001; max-width: calc(100% - 32px); padding: 12px 20px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--text-primary); font-size: 15px; line-height: 24px; text-align: center; box-shadow: var(--ci-glass-shadow); overflow-wrap: anywhere; }
.toast-msg.success { border-color: var(--success-color); }
.toast-msg.error { border-color: var(--danger-color); }
.toast-fade-enter-active, .toast-fade-leave-active, .error-fade-enter-active, .error-fade-leave-active { transition: opacity .2s ease, transform .2s ease; }
.toast-fade-enter, .toast-fade-leave-to { opacity: 0; transform: translateX(-50%) translateY(8px); }
.error-fade-enter, .error-fade-leave-to { opacity: 0; transform: translateY(-4px); }
@keyframes spin { to { transform: rotate(360deg); } }
@keyframes pulse-ring { 0% { transform: scale(.9); opacity: .25; } 100% { transform: scale(1.6); opacity: 0; } }
@keyframes rec-blink { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
@media (max-width: 600px) { .mode-tabs { width: calc(100% - 24px); margin-top: 0; margin-bottom: 10px; } .mode-content { padding: 4px 12px 16px; } .upload-actions { grid-template-columns: minmax(0, 1fr); grid-gap: 10px; } .upload-action-btn { flex-direction: row; justify-content: flex-start; min-height: 76px; padding: 12px 16px; } .upload-action-btn i { width: 44px; height: 44px; margin: 0 16px 0 0; font-size: 20px; } .file-actions > * + *, .preview-actions > * + * { margin-left: 8px; } .action-btn-primary, .action-btn-secondary { padding: 10px 12px; } .record-preview { padding: 16px; } }
@media (max-height: 450px) { .mode-tabs { margin-top: 0; margin-bottom: 8px; } .mode-content { padding-top: 0; padding-bottom: 12px; } .upload-action-btn { min-height: 112px; padding: 12px; } .upload-action-btn i { width: 40px; height: 40px; margin-bottom: 8px; font-size: 20px; } .record-area { min-height: 164px; flex-direction: row; flex-wrap: wrap; padding: 12px; } .record-area > * + * { margin-top: 0; margin-left: 16px; } .record-timer { font-size: 32px; line-height: 40px; } .audio-waveform { width: 180px; height: 44px; } .record-hint { flex-basis: 100%; margin: 8px 0 0; } .record-btn, .record-pulse, .vf-record-btn { width: 56px; height: 56px; } .empty-upload { min-height: 136px; padding: 16px; } .empty-upload i { margin-bottom: 8px; font-size: 28px; } .vf-hint { top: 44%; } .vf-top-bar { top: 58px; } .vf-bottom-bar { padding: 6px 20px 10px; } .not-supported { min-height: 120px; padding: 16px; } }
@media (prefers-reduced-motion: reduce) { button { transition: none; } .record-pulse.active, .rec-dot, .upload-spinner, .btn-loading, .btn-loading-small { animation: none; } .record-pulse.active { opacity: .2; transform: scale(1.2); } .vf-btn-inner, .toast-fade-enter-active, .toast-fade-leave-active, .error-fade-enter-active, .error-fade-leave-active { transition: none; } }
@media (prefers-reduced-transparency: reduce) { .mode-tabs, .back-btn, .upload-header h2, .guest-header h2 { background: var(--card-bg); -webkit-backdrop-filter: none; backdrop-filter: none; } }

.code-input-section { display: flex; align-items: center; justify-content: center; flex: 1; min-height: 0; padding: 16px 20px 24px; overflow-y: auto; }
.code-input-card { flex-shrink: 0; width: 100%; max-width: 400px; padding: 28px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-panel); background: var(--card-bg); text-align: center; box-shadow: 0 3px 16px rgba(0, 0, 0, .04); }
.code-input-icon { display: inline-flex; align-items: center; justify-content: center; width: 56px; height: 56px; margin-bottom: 16px; border-radius: var(--ci-radius-group); background: var(--primary-light); color: var(--ci-link-text); font-size: 24px; }
.code-input-card h3 { margin: 0 0 8px; font-size: 24px; line-height: 32px; }
.code-input-desc { margin: 0 0 20px; font-size: 15px; line-height: 24px; color: var(--ci-secondary-text); }
.code-input { width: 100%; min-height: 52px; padding: 10px 16px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--bg-color); color: var(--text-primary); font-size: 22px; line-height: 30px; text-align: center; text-transform: uppercase; font-family: 'SF Mono', 'Consolas', monospace; }
.code-input::placeholder { font-family: var(--font-family); font-size: 16px; color: var(--ci-secondary-text); opacity: 1; }
.code-input.input-error { border-color: var(--danger-color); }
.code-error { margin-top: 10px; padding: 8px 12px; border: 1px solid var(--danger-color); border-radius: var(--ci-radius-row); background: var(--card-bg); color: var(--text-primary); font-size: 13px; line-height: 20px; }
.code-confirm-btn { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 48px; margin-top: 16px; padding: 10px 20px; border-radius: var(--ci-radius-control); background: var(--ci-action-fill); color: #fff; font-weight: 600; }
.upload-main { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.code-bar { display: flex; align-items: center; flex-shrink: 0; align-self: center; width: calc(100% - 40px); max-width: 720px; min-height: 48px; margin: 4px auto 12px; padding: 2px 4px 2px 16px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--card-bg); }
.code-bar-label { color: var(--ci-secondary-text); font-size: 13px; }
.code-bar-value { flex: 1; margin: 0 8px; font-family: 'SF Mono', 'Consolas', monospace; font-size: 18px; line-height: 24px; font-weight: 600; color: var(--ci-link-text); }
.code-bar-change { min-height: 44px; padding: 8px 14px; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-link-text); }
@media (max-width: 600px) { .code-bar { width: calc(100% - 24px); margin-top: 0; } .code-input-section { padding: 8px 16px 20px; } .code-input-card { padding: 24px; } }
/* 键盘展开时卡片靠上且可滚动，验证按钮不会被居中裁切。 */
@media (max-height: 450px) { .code-input-section { align-items: flex-start; padding: 4px 16px 16px; } .code-input-card { max-width: 560px; padding: 16px 24px; } .code-input-icon { float: left; width: 44px; height: 44px; margin: 0 16px 8px 0; } .code-input-card h3 { text-align: left; font-size: 22px; line-height: 28px; } .code-input-desc { margin-bottom: 12px; text-align: left; font-size: 13px; line-height: 20px; } .code-input { min-height: 48px; } .code-confirm-btn { margin-top: 12px; } .code-bar { margin-bottom: 8px; } }
[data-glass='flat'] .mode-tabs, [data-glass='flat'] .back-btn, [data-glass='flat'] .guest-header h2, [data-perf='low'] .mode-tabs, [data-perf='low'] .back-btn, [data-perf='low'] .guest-header h2, [data-glass-transparency='fully-tinted'] .mode-tabs, [data-glass-transparency='fully-tinted'] .back-btn, [data-glass-transparency='fully-tinted'] .guest-header h2 { background: var(--card-bg); -webkit-backdrop-filter: none; backdrop-filter: none; }
</style>
