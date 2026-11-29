// client/src/utils/ts-h264-player.js
// 云游戏视频通道前端播放器（M3）：MPEG-TS → H.264 → WebCodecs → canvas。
//
// 数据流（与 plugins/web-proxy/backend/video-channel.js 的约定对应）：
//   WS 二进制消息首字节 0x03 → 后面是 ci-capture/ffmpeg 输出的 MPEG-TS 字节
//   → TsDemuxer 解 PAT/PMT 找视频 PID、重组 PES
//   → NalParser 按 Annex B 起始码切出完整 NAL
//   → 首个 SPS/PPS 组 avcC 配置 VideoDecoder（optimizeForLatency）
//   → 切片 NAL 转 4 字节长度前缀喂 EncodedVideoChunk
//   → 解码回调里把 VideoFrame 画上 canvas 并立刻 close
//
// 为什么不用 mux.js / MSE：
//   · MSE 有固有缓冲（append → 缓冲区 → 播放时钟），云游戏要的是「解一帧上一帧」；
//   · WebCodecs 的 VideoDecoder 是帧级 API，配合 optimizeForLatency 延迟最低；
//   · TS 解复用只有两百来行，自己写反而每个环节都能加观测点、出问题能定位。
//
// 解码积压策略：VideoDecoder 不会反压，设备解不动时队列会无限增长（延迟越滚越大）。
// 这里按 decodeQueueSize 看门狗：超过阈值就 reset 丢掉积压，等下一个关键帧重新同步
// （GOP 60 = 最多 1 秒恢复窗口），宁可短暂冻结也不累积延迟。
//
// 代码风格遵循 ClassIntra 约定：var / function / 单引号 / 2 空格缩进。

var TS_PACKET = 188;

// ---- TS 解复用：188 字节包 → PAT/PMT → 视频 PID → PES 重组 ----

function TsDemuxer() {
  this.pmtPid = -1;
  this.videoPid = -1;
  this.pesChunks = null;
  // 上次 push 末尾不足 188 字节的残包：WS 消息边界不保证对齐 TS 包，
  // 必须留到下一次 push 拼接，否则每条消息都会丢最多 187 字节，码流直接被打穿
  this.carry = null;
  // onPes(pts|null, payload)：pts 为 33 位 90kHz 时钟值（PES 头里没有就给 null）
  this.onPes = null;
}

TsDemuxer.prototype.push = function (u8) {
  var data = u8;
  if (this.carry && this.carry.length) {
    var merged = new Uint8Array(this.carry.length + u8.length);
    merged.set(this.carry);
    merged.set(u8, this.carry.length);
    data = merged;
  }
  this.carry = null;
  var off = 0;
  var n = data.length;
  while (off + TS_PACKET <= n) {
    if (data[off] !== 0x47) { off++; continue; } // 丢字节后重新找同步（正常不会发生）
    var b1 = data[off + 1];
    var b2 = data[off + 2];
    var b3 = data[off + 3];
    var pusi = (b1 & 0x40) !== 0;
    var pid = ((b1 & 0x1F) << 8) | b2;
    var afc = (b3 >> 4) & 0x3;
    var p = off + 4;
    if (afc === 0) { off += TS_PACKET; continue; }
    if (afc & 2) {
      // 自适应字段：跳过它，载荷在后面
      var afl = data[p];
      p += 1 + afl;
      if (p >= off + TS_PACKET) { off += TS_PACKET; continue; }
    }
    if (afc & 1) {
      if (pid === 0x0000) this._pat(pusi, data, p);
      else if (pid === this.pmtPid) this._pmt(pusi, data, p);
      else if (pid === this.videoPid) this._pes(pusi, data, p, off + TS_PACKET);
    }
    off += TS_PACKET;
  }
  if (off < n) this.carry = data.subarray(off);
};

// PAT（PID 0）：program_number → PMT PID
TsDemuxer.prototype._pat = function (pusi, u8, p) {
  if (!pusi || this.pmtPid >= 0) return;
  p += u8[p] + 1; // pointer_field
  if (p + 8 > u8.length || u8[p] !== 0x00) return;
  var secLen = ((u8[p + 1] & 0x0F) << 8) | u8[p + 2];
  var q = p + 8;                       // 3 字节头 + tsid(2) + version(1) + sec(1) + last(1)
  var secEnd = p + 3 + secLen - 4;     // 去掉 CRC32
  while (q + 4 <= secEnd) {
    var prog = (u8[q] << 8) | u8[q + 1];
    var pid = ((u8[q + 2] & 0x1F) << 8) | u8[q + 3];
    if (prog !== 0) { this.pmtPid = pid; return; }
    q += 4;
  }
};

// PMT：stream_type 0x1B（H.264）→ 视频 PID
TsDemuxer.prototype._pmt = function (pusi, u8, p) {
  if (!pusi || this.videoPid >= 0) return;
  p += u8[p] + 1; // pointer_field
  if (p + 12 > u8.length || u8[p] !== 0x02) return;
  var secLen = ((u8[p + 1] & 0x0F) << 8) | u8[p + 2];
  var q = p + 12;                      // 3 字节头 + prog(2) + ver(1) + sec(1) + last(1) + pcr(2) + infoLen(2)
  var secEnd = p + 3 + secLen - 4;
  while (q + 5 <= secEnd) {
    var st = u8[q];
    var epid = ((u8[q + 1] & 0x1F) << 8) | u8[q + 2];
    var eil = ((u8[q + 3] & 0x0F) << 8) | u8[q + 4];
    if (st === 0x1B) { this.videoPid = epid; return; }
    q += 5 + eil;
  }
};

// 视频 PID 载荷：PUSI 开新 PES，其余追加；下一个 PUSI 到来时上一条 PES 才算完整
// （ffmpeg 的 mpegts 对视频流写 PES_packet_length=0，只能靠边界切分）
TsDemuxer.prototype._pes = function (pusi, u8, p, end) {
  if (pusi) {
    this._flushPes();
    this.pesChunks = [];
  }
  if (!this.pesChunks) return; // 半截 PES（刚连上时）：丢弃，等下一条完整 PES
  this.pesChunks.push(u8.subarray(p, end));
};

TsDemuxer.prototype._flushPes = function () {
  var chunks = this.pesChunks;
  this.pesChunks = null;
  if (!chunks || !this.onPes) return;
  var total = 0;
  for (var i = 0; i < chunks.length; i++) total += chunks[i].length;
  if (total < 9) return;
  var data = new Uint8Array(total);
  var off = 0;
  for (var j = 0; j < chunks.length; j++) {
    data.set(chunks[j], off);
    off += chunks[j].length;
  }
  if (data[0] !== 0 || data[1] !== 0 || data[2] !== 1) return; // 起始码前缀
  var pesLen = (data[4] << 8) | data[5];
  var flags = data[7];
  var hdrLen = data[8];
  var pts = null;
  if ((flags & 0x80) && hdrLen >= 5 && data.length >= 14) {
    // 5 字节里塞 33 位 PTS（90kHz）
    pts = (((data[9] >> 1) & 0x07) * 0x40000000) +
      (data[10] * 0x400000) +
      (((data[11] >> 1) & 0x7F) * 0x8000) +
      (data[12] * 0x80) +
      ((data[13] >> 1) & 0x7F);
  }
  var start = 9 + hdrLen;
  var endPos = pesLen > 0 ? Math.min(data.length, 6 + pesLen) : data.length;
  if (start >= endPos) return;
  this.onPes(pts, data.subarray(start, endPos));
};

// ---- Annex B NAL 切分：跨 PES 边界维护字节流，按 00 00 01 起始码切完整 NAL ----
//
// pts 归属（改动前先读，M3 实测踩过）：drain 只切「完整 NAL」，最后一个起始码后的
// 数据永远留到下一轮 —— 也就是说切出的第一个 NAL 属于上一轮的数据。
// 如果直接用「本轮 push 的 pts」标注所有切出的 NAL，残留 NAL 会被错标成下一帧的
// 时间戳，下游按 pts 切帧时会把完整一帧切成两半（半个 key 帧喂解码器直接报错）。
// 因此这里用段表（marks）记录「每段数据从缓冲哪里开始」，切 NAL 时按位置查回真实 pts。

function NalParser(onNal) {
  this.buf = new Uint8Array(0);
  this.marks = [];   // { offset: 本段数据在 buf 中的起点, pts }，按 offset 递增
  // onNal(nalType, data, pts)：data 不含起始码；pts 为该 NAL 所属 PES 的时间戳
  this.onNal = onNal;
}

NalParser.prototype.push = function (data, pts) {
  var prevLen = this.buf.length;
  var merged = new Uint8Array(prevLen + data.length);
  merged.set(this.buf);
  merged.set(data, prevLen);
  this.buf = merged;
  this.marks.push({ offset: prevLen, pts: pts });
  this._drain();
};

// 数据位置 → 所属段的 pts
NalParser.prototype._ptsAt = function (pos) {
  var best = null;
  for (var i = 0; i < this.marks.length; i++) {
    if (this.marks[i].offset <= pos) best = this.marks[i];
    else break;
  }
  return best ? best.pts : null;
};

NalParser.prototype._drain = function () {
  var b = this.buf;
  var n = b.length;
  // 找出所有起始码位置；最后一个起始码之后的 NAL 还不完整，留在缓冲里
  var starts = [];
  for (var i = 0; i + 2 < n; i++) {
    if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 1) starts.push(i);
  }
  if (starts.length < 2) return;
  var keepFrom = starts[starts.length - 1];
  for (var k = 0; k < starts.length - 1; k++) {
    var s = starts[k];
    var e = starts[k + 1];
    // NAL 数据 = 起始码后到下一个起始码前；末尾的 0x00 属于下一个起始码（4 字节形式），剥掉
    var end = e;
    while (end > s + 3 && b[end - 1] === 0) end--;
    var data = b.subarray(s + 3, end);
    if (data.length > 0 && this.onNal) this.onNal(data[0] & 0x1F, data, this._ptsAt(s + 3));
  }
  this.buf = b.subarray(keepFrom);
  // 段表整体左移消费量；负 offset 的段收敛为一个 offset=0 的段
  //（缓冲开头残留的数据属于「最后被消费的段」，其 pts 必须保留，下轮 drain 要用）
  var shifted = [];
  var lastNeg = null;
  for (var m = 0; m < this.marks.length; m++) {
    var off = this.marks[m].offset - keepFrom;
    if (off < 0) lastNeg = { offset: 0, pts: this.marks[m].pts };
    else shifted.push({ offset: off, pts: this.marks[m].pts });
  }
  this.marks = lastNeg ? [lastNeg].concat(shifted) : shifted;
};

// 强制切出缓冲里的残留 NAL（PES 边界调用）。
// drain 只切「看到下一个起始码」的完整 NAL，最后一个 NAL 永远留在缓冲里等下一批数据——
// 那正好是整整一帧的延迟（16.7ms）。而 ffmpeg mpegts 是「一帧一个 PES」
// （实测 143 PES = 143 AU 一一对应；单帧要超过 64KB 即 30Mbps 码率才会拆 PES，不可能触发），
// PES 数据到齐时缓冲里的残留必然是完整 NAL，可以立即切出。
NalParser.prototype.flushPending = function () {
  var b = this.buf;
  if (!b.length) return;
  var s = -1;
  for (var i = b.length - 3; i >= 0; i--) {
    if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 1) { s = i; break; }
  }
  var pts = s >= 0 ? this._ptsAt(s + 3) : this._ptsAt(0);
  this.buf = new Uint8Array(0);
  this.marks = [];
  if (s < 0) return; // 缓冲里连起始码都没有（异常数据）：直接丢弃
  var end = b.length;
  while (end > s + 3 && b[end - 1] === 0) end--;
  var data = b.subarray(s + 3, end);
  if (data.length > 0 && this.onNal) this.onNal(data[0] & 0x1F, data, pts);
};

// ---- 播放器：NAL → EncodedVideoChunk → VideoDecoder → canvas ----

function hex2(v) {
  var s = (v & 0xFF).toString(16);
  return s.length < 2 ? '0' + s : s;
}

// avcC（AVCDecoderConfigurationRecord）：WebCodecs 配 avc1 时必须给 description，
// 否则就要喂 Annex B（codec 带 avc3 前缀）。这里选 avcC：SPS/PPS 只发一次的流也能配。
function buildAvcC(sps, pps) {
  var out = new Uint8Array(11 + sps.length + pps.length);
  var o = 0;
  out[o++] = 1;            // configurationVersion
  out[o++] = sps[1];       // AVCProfileIndication
  out[o++] = sps[2];       // profile_compatibility
  out[o++] = sps[3];       // AVCLevelIndication
  out[o++] = 0xFF;         // 111111 + lengthSizeMinusOne=3（4 字节长度前缀）
  out[o++] = 0xE1;         // 111 + numSPS=1
  out[o++] = (sps.length >> 8) & 0xFF;
  out[o++] = sps.length & 0xFF;
  out.set(sps, o); o += sps.length;
  out[o++] = 1;            // numPPS=1
  out[o++] = (pps.length >> 8) & 0xFF;
  out[o++] = pps.length & 0xFF;
  out.set(pps, o);
  return out;
}

// 4 字节大端长度前缀（avcC 约定的 NAL 封装）
function lenPrefix(nal) {
  var out = new Uint8Array(4 + nal.length);
  out[0] = (nal.length >> 24) & 0xFF;
  out[1] = (nal.length >> 16) & 0xFF;
  out[2] = (nal.length >> 8) & 0xFF;
  out[3] = nal.length & 0xFF;
  out.set(nal, 4);
  return out;
}

function H264TsPlayer(canvas, opts) {
  this.canvas = canvas || null;
  this.opts = opts || {};
  this.ctx = null;
  this.decoder = null;
  this.config = null;
  this.configured = false;
  this.sps = null;
  this.pps = null;
  // 刚接入时从关键帧开始喂：中途加入的残缺 GOP 解出来是花屏
  this.waitKeyframe = true;
  // 参数集是否需要随下一个关键帧补发（首次配置 / reset 后为 true）
  this.needParams = true;
  // 正在攒的访问单元（一帧的多个 slice NAL）
  this.au = null;
  this.firstPts = -1;
  this.lastTs = -1;
  this.arrivals = [];      // 每个 chunk 的到达时刻，解码输出时配对算 decodeMs
  this.frames = 0;
  this.keyframes = 0;
  this.decodeMs = 0;       // 到达 → 上屏 的 EWMA（含解码排队）
  this.closed = false;
  var self = this;
  this.demuxer = new TsDemuxer();
  this.nals = new NalParser(function (type, data, pts) { self._onNal(type, data, pts); });
  // PES 边界就是帧边界（ffmpeg mpegts 一帧一个 PES，m3 实测 143 PES = 143 AU 一一对应）：
  // 新 PES 到达时立刻 flush 上一帧去解码，而不是等下一帧的第一个 NAL 触发 pts 变化。
  // 不 flush 的话每帧平白多等 16.7ms（整整一帧），云游戏里这是最大的单一延迟源。
  // 同一帧被拆成多个 PES（超大帧）时 pts 相同，此时不切，继续攒。
  this.lastPesPts = null;
  this.demuxer.onPes = function (pts, payload) {
    var sameFrame = pts !== null && self.lastPesPts !== null && pts === self.lastPesPts;
    self.lastPesPts = pts;
    self.nals.push(payload, pts);
    if (!sameFrame) {
      // 这一帧的数据已经到齐（ffmpeg mpegts 一帧一个 PES）：立刻切出残留 NAL 并解码，
      // 不等下一帧的第一个 AUD 到来——那是整整一帧（16.7ms）的无谓延迟。
      // 万一某帧被拆成多个 PES（单帧 > 64KB，需 30Mbps 以上才会发生），
      // 这里会提前切出半个 NAL；GOP 现在 0.5 秒，最多 0.5 秒就自行恢复。
      self.nals.flushPending();
      self._flushAu();
    }
  };
}

// 当前浏览器是否具备解码条件（连接时据此决定要不要向服务端要视频通道）
function isVideoDecoderSupported() {
  try {
    return typeof window !== 'undefined' &&
      typeof window.VideoDecoder === 'function' &&
      typeof window.EncodedVideoChunk === 'function';
  } catch (e) {
    return false;
  }
}

H264TsPlayer.prototype.push = function (u8) {
  if (!this.closed) this.demuxer.push(u8);
};

H264TsPlayer.prototype._configure = function () {
  if (this.configured || this.closed || !this.sps || !this.pps) return;
  if (typeof VideoDecoder === 'undefined' || typeof EncodedVideoChunk === 'undefined') {
    this._fail('当前浏览器不支持 WebCodecs');
    return;
  }
  var codec = 'avc1.' + hex2(this.sps[1]) + hex2(this.sps[2]) + hex2(this.sps[3]);
  var desc = buildAvcC(this.sps, this.pps);
  var self = this;
  try {
    this.decoder = new VideoDecoder({
      output: function (frame) { self._onFrame(frame); },
      error: function (e) { self._fail((e && e.message) || '解码器错误'); }
    });
    this.decoder.configure({
      codec: codec,
      description: desc,
      optimizeForLatency: true
    });
    this.config = { codec: codec, description: desc };
    this.configured = true;
  } catch (e) {
    this._fail((e && e.message) || '解码器配置失败');
  }
};

// WebCodecs 的 EncodedVideoChunk 是「一个编码帧 = 一个访问单元（AU）」，
// 而 x264 用切片多线程（ultrafast 默认开）时一帧会被切成 8–9 个 slice NAL。
// 把每个 slice 当成一帧喂进去，解码器会认为每片都是完整画面 → 解不出帧。
// 因此这里把 slice NAL 归组，凑满一帧才 decode。帧边界由三处共同触发：
//   ① AUD NAL（ffmpeg mpegts 每帧写一个）
//   ② PES 边界（onPes 里 pts 变化时 flush，见构造函数）
//   ③ PTS 变化兜底（没有 AUD 的流）
H264TsPlayer.prototype._onNal = function (type, data, pts) {
  if (this.closed) return;
  if (type === 7) { this.sps = new Uint8Array(data); this._configure(); return; }
  if (type === 8) { this.pps = new Uint8Array(data); this._configure(); return; }
  // AUD：ffmpeg 每帧写一个，是最可靠的帧边界
  if (type === 9) { this._flushAu(); this.au = null; return; }
  if (type !== 1 && type !== 5) return; // SEI 等对解码无用
  var isKey = type === 5;
  var au = this.au;
  if (au && au.pts !== null && pts !== null && pts !== au.pts) {
    // 换了 PTS 就是下一帧（没有 AUD 的流也能正确切分）
    this._flushAu();
    au = null;
  }
  if (!au) {
    au = this.au = { parts: [], isKey: false, pts: pts };
  }
  au.parts.push(data);
  if (isKey) au.isKey = true;
};

// 把攒好的一帧编码进 chunk
H264TsPlayer.prototype._flushAu = function () {
  var au = this.au;
  if (!au || !au.parts.length) return;
  var self = this;
  var isKey = au.isKey;
  if (this.waitKeyframe) {
    if (!isKey) { au.parts = []; return; } // 等关键帧：丢掉残缺 GOP
    this.waitKeyframe = false;
  }
  if (!this.configured) { au.parts = []; return; }
  var parts = [];
  // avcC 模式下 SPS/PPS 已在 description 里，不重复插入；
  // 只有首次 / reset 重新配置后才随下一个关键帧补一次
  if (isKey && this.needParams && this.sps && this.pps) {
    parts.push(lenPrefix(this.sps));
    parts.push(lenPrefix(this.pps));
    this.needParams = false;
  }
  for (var i = 0; i < au.parts.length; i++) parts.push(lenPrefix(au.parts[i]));
  au.parts = [];
  var total = 0;
  for (var j = 0; j < parts.length; j++) total += parts[j].length;
  var chunkData = new Uint8Array(total);
  var off = 0;
  for (var k = 0; k < parts.length; k++) {
    chunkData.set(parts[k], off);
    off += parts[k].length;
  }
  try {
    this.decoder.decode(new EncodedVideoChunk({
      type: isKey ? 'key' : 'delta',
      timestamp: this._nextTs(au.pts),
      data: chunkData
    }));
    if (isKey) this.keyframes++;
    this.arrivals.push(performance.now());
  } catch (e) {
    this._fail((e && e.message) || '解码器拒绝数据');
    return;
  }
  // 积压看门狗：24 帧 ≈ 0.4 秒。超过说明设备解不动，丢积压等关键帧重新同步，
  // 否则延迟会越滚越大（云游戏里「延迟大」比「掉帧」更难忍受）
  if (this.decoder.decodeQueueSize > 24) this._resync();
};

// PTS（90kHz）→ 微秒时间戳：减去首个 PTS 避免大数；缺失时按 60fps 递增
H264TsPlayer.prototype._nextTs = function (pts) {
  if (pts == null) {
    this.lastTs = this.lastTs < 0 ? 0 : this.lastTs + 16667;
    return this.lastTs;
  }
  var us = Math.round(pts * 1000000 / 90000);
  if (this.firstPts < 0) this.firstPts = us;
  var ts = us - this.firstPts;
  if (ts < 0) { this.firstPts = us; ts = this.lastTs + 1; } // 33 位回绕兜底
  if (ts <= this.lastTs) ts = this.lastTs + 1;              // 时间戳必须严格递增
  this.lastTs = ts;
  return ts;
};

H264TsPlayer.prototype._onFrame = function (frame) {
  var t0 = this.arrivals.length ? this.arrivals.shift() : 0;
  if (t0) {
    var cost = performance.now() - t0;
    if (cost >= 0 && cost < 5000) {
      this.decodeMs = this.decodeMs ? this.decodeMs * 0.7 + cost * 0.3 : cost;
    }
  }
  var canvas = this.canvas;
  if (canvas) {
    try {
      if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
        canvas.width = frame.displayWidth;
        canvas.height = frame.displayHeight;
      }
      if (!this.ctx) {
        try { this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true }); } catch (e) {}
        if (!this.ctx) this.ctx = canvas.getContext('2d');
      }
      if (this.ctx) this.ctx.drawImage(frame, 0, 0);
    } catch (e) {}
  }
  this.frames++;
  try { frame.close(); } catch (e) {} // VideoFrame 占显存，画完必须立刻还
  if (this.opts.onFrame) this.opts.onFrame(this);
};

// 丢积压重新同步：reset 后解码器回到未配置态，必须重新 configure
H264TsPlayer.prototype._resync = function () {
  this.waitKeyframe = true;
  this.needParams = true;
  this.arrivals = [];
  if (!this.decoder || !this.config) return;
  try { this.decoder.reset(); } catch (e) {}
  try { this.decoder.configure(this.config); } catch (e) {
    this._fail((e && e.message) || '解码器重配置失败');
  }
};

H264TsPlayer.prototype._fail = function (message) {
  if (this.closed) return;
  this.closed = true;
  this._teardownDecoder();
  if (this.opts.onError) this.opts.onError(message || '视频解码失败');
};

H264TsPlayer.prototype._teardownDecoder = function () {
  if (this.decoder) {
    try { this.decoder.reset(); } catch (e) {}
    try { this.decoder.close(); } catch (e) {}
    this.decoder = null;
  }
  this.configured = false;
  this.config = null;
  this.arrivals = [];
};

// 停止并释放：通道断开 / video-stop / 组件销毁时调用
H264TsPlayer.prototype.stop = function () {
  this.closed = true;
  this._teardownDecoder();
  this.buf = null;
  this.demuxer = null;
  this.nals = null;
  this.au = null; // 攒着的半帧直接丢：通道都没了，解出来也没处显示
  this.canvas = null;
  this.ctx = null;
};

H264TsPlayer.prototype.stats = function () {
  return {
    frames: this.frames,
    keyframes: this.keyframes,
    decodeMs: Math.round(this.decodeMs * 10) / 10,
    queueSize: this.decoder ? this.decoder.decodeQueueSize : 0,
    configured: this.configured,
    videoPid: this.demuxer ? this.demuxer.videoPid : -1
  };
};

export { TsDemuxer, NalParser, H264TsPlayer, isVideoDecoderSupported };
