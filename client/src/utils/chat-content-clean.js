/**
 * 聊天内容净化
 *
 * 两个场景会让「路径 / 文件名 / 内部日志」直接漏到界面上：
 *   1. AstrBot 插件（如图像生成）把任务状态日志当成回复文本发进聊天；
 *   2. 卡片、会话列表的预览直接截取原文，Markdown 媒体语法原样露出。
 * 这里只做「文本 → 更像人话的文本」，不碰媒体渲染和跳转。
 */

// 整行任务日志：[ImageGenerationTask] task_id=..., status=...
var NOISE_LINE_RE = /^[ \t]*\[ImageGenerationTask\][^\n]*$/gm;
// 行内追加的任务头：<ImageGenerationTask> task_id=...（到行尾）
var NOISE_INLINE_RE = /<ImageGenerationTask\b[^\n]*$/gm;
// delivered_paths=["D:\\...\\gen_x.png"] 数组
var DELIVERED_PATHS_RE = /delivered_paths=\[[^\]]*\]/g;
// 英文脚手架：These images delivered to user. / were not yet sent to the user.
var EN_SCAFFOLD_RE = /(?:These images|This image)\b[^.;\n]*[.;]?/gi;
// relay 落地失败时的占位：（image 资源加载失败）
var RELAY_FAIL_RE = /（(?:image|video|record|file) 资源加载失败）/g;
// Windows 绝对路径：D:\... 或 C:/...
var WIN_PATH_RE = /[A-Za-z]:[\\/][^\s"'<>，。；、）)]+/g;

// 纯元数据行：整行只由 key=value[,;] 组成（消息被拆段时会只剩这些）
var META_LINE_RE = /^(?:[ \t]*(?:task_id|status|result_count|delivered|error)=[^\s,;]*[ \t]*[,;]?[ \t]*)+$/;

/**
 * 清理机器人消息里的插件内部日志与裸路径。
 * 对普通文本不是零风险（例如正常讨论 status=xxx），所以调用方
 * 必须只在「确认是机器人发送者」时使用。
 */
function cleanBotNoise(raw) {
  var text = String(raw || '');
  if (!text) return '';
  var hadNoise = false;
  function cut(re) {
    var before = text;
    text = text.replace(re, '');
    if (text !== before) hadNoise = true;
  }

  cut(NOISE_LINE_RE);
  cut(NOISE_INLINE_RE);
  cut(DELIVERED_PATHS_RE);
  cut(EN_SCAFFOLD_RE);
  cut(RELAY_FAIL_RE);

  var lines = text.split('\n');
  var kept = [];
  for (var i = 0; i < lines.length; i++) {
    if (META_LINE_RE.test(lines[i])) { hadNoise = true; continue; }
    kept.push(lines[i]);
  }
  text = kept.join('\n');

  cut(WIN_PATH_RE);

  // 清理后剩下「AI: 正文」的形态：插件把模型回复包在日志里，正文才是要给人看的
  if (hadNoise) {
    text = text.replace(/^[ \t]*[.,;、]+[ \t]*/gm, '');
    text = text.replace(/^[ \t]*AI[:：][ \t]*/m, '');
  }

  text = text
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/^[.,;、。]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[\s,;.、]+/, '')
    .replace(/[\s,;、]+$/, '');
  // 整条只剩标点的（残留逗号/句点）同样视为空
  if (!/[\u4e00-\u9fa5A-Za-z0-9]/.test(text)) return '';
  return text;
}

/** 清理后什么都不剩 → 整条消息都是内部日志，应当隐藏 */
function isBotNoiseOnly(raw) {
  var original = String(raw || '').trim();
  if (!original) return false;
  return cleanBotNoise(original) === '';
}

// ========== 预览文本 ==========

var IMG_EXT_RE = /\.(?:png|jpe?g|webp|gif|bmp)(?:[?#]|$)/i;
var VID_EXT_RE = /\.(?:mp4|mov|webm|mkv|avi|3gp)(?:[?#]|$)/i;
var AUD_EXT_RE = /\.(?:mp3|m4a|aac|wav|ogg|opus)(?:[?#]|$)/i;

function mediaKindOfUrl(url) {
  var u = String(url || '');
  if (IMG_EXT_RE.test(u)) return '图片';
  if (VID_EXT_RE.test(u)) return '视频';
  if (AUD_EXT_RE.test(u)) return '音频';
  return '文件';
}

/**
 * Markdown / 媒体 URL → 简短预览。
 * 媒体语法替换成 [图片]/[视频]/[音频] 占位，不保留 alt（那通常是文件名）。
 */
function markdownToPreview(raw, maxLen) {
  var text = String(raw || '');
  if (!text) return '';
  var limit = maxLen > 0 ? maxLen : 60;

  text = text.replace(/\[cloud-img:[a-f0-9]{64}(?:\.\w+)?\]/g, '[图片] ');
  text = text.replace(/\[cloud-video:[a-f0-9]{64}(?:\.\w+)?\]/g, '[视频] ');
  text = text.replace(/\[cloud-audio:[a-f0-9]{64}(?:\.\w+)?\]/g, '[音频] ');
  text = text.replace(/\[cloud-file:[a-f0-9]{64}(?:\.\w+)?\]/g, '[文件] ');
  // ![alt](url)：alt 常是文件名，丢弃
  text = text.replace(/!\[[^\]]*\]\(\s*([^)\s]+)[^)]*\)/g, function(m, url) {
    return '[' + mediaKindOfUrl(url) + '] ';
  });
  // [文字](url)：媒体链接同样只留占位，普通链接保留文字
  text = text.replace(/\[([^\]]*)\]\(\s*([^)\s]+)[^)]*\)/g, function(m, label, url) {
    if (IMG_EXT_RE.test(url) || VID_EXT_RE.test(url) || AUD_EXT_RE.test(url)) {
      return '[' + mediaKindOfUrl(url) + '] ';
    }
    return label || '';
  });
  // 裸媒体路径 / URL
  text = text.replace(/(?:https?:\/\/|\/)[^\s"'<>]+/g, function(url) {
    if (IMG_EXT_RE.test(url) || VID_EXT_RE.test(url) || AUD_EXT_RE.test(url)) {
      return '[' + mediaKindOfUrl(url) + '] ';
    }
    return url;
  });

  text = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[★*#>~\-\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > limit ? text.substring(0, limit) + '...' : text;
}

export {
  cleanBotNoise,
  isBotNoiseOnly,
  markdownToPreview,
  mediaKindOfUrl
};

export default {
  cleanBotNoise: cleanBotNoise,
  isBotNoiseOnly: isBotNoiseOnly,
  markdownToPreview: markdownToPreview,
  mediaKindOfUrl: mediaKindOfUrl
};
