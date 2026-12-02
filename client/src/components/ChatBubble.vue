<template>
  <div class="chat-bubble-wrapper" :data-msg-id="msgKey">
    <div v-if="showUnreadDivider" class="unread-divider">
      <div class="unread-divider-line"></div>
      <span class="unread-divider-text">{{ unreadCount }} 条未读消息</span>
      <div class="unread-divider-line"></div>
    </div>
    <div v-if="showDateSeparator" class="date-separator">
      <div class="date-separator-line"></div>
      <span class="date-separator-text">{{ dateLabel }}</span>
      <div class="date-separator-line"></div>
    </div>
    <div
      v-if="message.type === 'system'"
      class="system-message"
    >{{ message.content }}</div>
    <div
      v-else
      class="chat-bubble"
      :class="{ 'own-bubble': isOwn, 'recalled-bubble': message.recalled === 1, 'msg-grouped': groupedWithPrev && message.recalled !== 1 }"
      @contextmenu.prevent="onContextMenu"
      @touchstart="onTouchStart"
      @touchend="onTouchEnd"
      @touchmove="onTouchMove"
    >
      <!-- QQ 式布局：头像贴在气泡外侧（对方在左、自己在右），点头像进个人主页。
           同组连发时头像不重复渲染，但保留占位让气泡列对齐。 -->
      <div class="bubble-avatar" :class="{ 'bubble-avatar--placeholder': groupedWithPrev }" @click.stop="onAvatarClick">
        <UserAvatar
          v-if="!groupedWithPrev"
          :user-id="senderId"
          :name="senderName"
          :size="38"
        />
      </div>
      <div class="bubble-main">
      <div v-if="!isOwn && message.recalled !== 1" class="bubble-sender">{{ message.sender_name }}<span v-if="senderRole === 'admin'" class="admin-badge-inline">管理</span><img v-if="showLevel && senderLevel >= 0" :src="'/resources/public/level/Lv' + senderLevel + '.svg'" :alt="'等级 ' + senderLevel" class="level-icon-chat" /></div>
      <div v-if="message.recalled === 1" class="bubble-recalled">{{ recallText }}</div>
      <div v-else-if="message.type === 'community_forward'" class="bubble-content bubble-forward" @click="onForwardClick">
        <div class="forward-label"><i class="fa-solid fa-share-from-square"></i> 社区帖子 · {{ forwardTypeLabel }}</div>
        <div class="forward-card">
          <div v-if="forwardData.title || forwardData.dish_name" class="forward-title">{{ forwardData.title || forwardData.dish_name }}</div>
          <div v-if="forwardData.canteen" class="forward-meta"><i class="fa-solid fa-utensils"></i> {{ forwardData.canteen }}{{ forwardData.window ? ' · ' + forwardData.window : '' }}</div>
          <div v-if="forwardData.location" class="forward-meta"><i class="fa-solid fa-location-dot"></i> {{ forwardData.location }}</div>
          <div class="forward-preview">{{ forwardPreviewText }}</div>
        </div>
        <div class="forward-action">点击查看详情 <i class="fa-solid fa-chevron-right"></i></div>
      </div>
      <div v-else-if="message.type === 'music_playlist'" class="bubble-content bubble-forward bubble-music" @click="onMusicPlaylistClick">
        <div class="forward-label"><i class="fa-solid fa-music"></i> 音乐歌单</div>
        <div class="forward-card forward-card-music">
          <div class="forward-music-icon"><i class="fa-solid fa-list"></i></div>
          <div class="forward-music-info">
            <div class="forward-title">{{ playlistData.playlistName || '歌单' }}</div>
            <div class="forward-meta"><i class="fa-solid fa-music"></i> {{ playlistData.songCount || 0 }} 首歌曲</div>
            <div v-if="playlistData.description" class="forward-preview">{{ playlistData.description.substring(0, 60) }}</div>
          </div>
        </div>
        <div class="forward-action">点击打开歌单 <i class="fa-solid fa-chevron-right"></i></div>
      </div>
      <!-- AI 转发卡片（ai-chat 已下线，存量卡片仅作历史内容展示，不再跳转） -->
      <div v-else-if="message.type === 'ai_forward'" class="bubble-content bubble-forward bubble-ai">
        <div class="forward-label"><i class="fa-solid fa-robot"></i> AI对话内容</div>
        <div class="forward-card forward-card-ai">
          <div class="forward-title">{{ aiForwardRoleLabel }}</div>
          <div class="forward-preview">{{ aiForwardPreviewText }}</div>
        </div>
      </div>
      <div v-else-if="message.type === 'ai_batch'" class="bubble-content bubble-forward bubble-ai">
        <div class="forward-label"><i class="fa-solid fa-robot"></i> AI对话记录（{{ aiBatchCount }}条）</div>
        <div class="forward-card forward-card-ai">
          <div class="forward-title">对话记录</div>
          <div class="forward-preview">{{ aiBatchPreview }}</div>
        </div>
      </div>
      <!-- 通用应用卡片：第三方应用发 app_card，旧棋类邀请消息也由同一处渲染 -->
      <div
        v-else-if="appCardView"
        class="bubble-content bubble-forward bubble-app-card"
        :class="{ 'bubble-app-card--disabled': !appCardView.clickable }"
        @click="onAppCardClick"
      >
        <div class="forward-label">
          <img v-if="appCardView.icon" class="app-card-label-icon" :src="appCardView.icon" alt="" decoding="async" />
          <i v-else class="fa-solid fa-puzzle-piece"></i>
          {{ appCardView.label }}<span v-if="appCardView.badge" class="app-card-badge">{{ appCardView.badge }}</span>
        </div>
        <div class="forward-card forward-card-app">
          <div class="app-card-tile" :style="appCardView.color ? { background: appCardView.color } : null">
            <img v-if="appCardView.icon" :src="appCardView.icon" alt="" decoding="async" />
            <span v-else class="app-card-tile-text">{{ appCardView.fallbackChar }}</span>
          </div>
          <div class="forward-music-info">
            <div class="forward-title">{{ appCardView.title }}</div>
            <div v-if="appCardView.subtitle" class="forward-meta"><i class="fa-solid fa-circle-info"></i> {{ appCardView.subtitle }}</div>
          </div>
        </div>
        <div class="forward-action">{{ appCardView.actionLabel }} <i class="fa-solid fa-chevron-right"></i></div>
      </div>
      <!-- 学元转账 / 红包卡片：在聊天页内打开全屏支付页，不跳应用。
           红包卡是一枚迷你红包封：封口弧 + 金印压缝，和拆红包页同一构图。
           用文本前缀而不是新 msg_type，是为了不碰 WS 协议与历史消息兼容 ——
           旧客户端收到也只会当成一行普通文本。 -->
      <div
        v-else-if="payCard"
        class="bubble-content pay-card"
        :class="['pay-card--' + payCard.kind, { 'pay-card--own': isOwn }]"
        :style="payCard.kind === 'packet' ? packetSkinStyle(payCard.data.skin) : null"
        @click="onPayCardClick"
      >
        <div v-if="payCard.kind === 'packet'" class="pcp-seal" aria-hidden="true">学</div>
        <div class="pay-card-top">
          <span class="pay-card-ico" :class="'pay-card-ico--' + payCard.kind">
            <i :class="payCard.kind === 'packet' ? 'fa-solid fa-envelope-open-text' : (payCard.kind === 'collect' ? 'fa-solid fa-users' : 'fa-solid fa-money-bill-transfer')"></i>
          </span>
          <span class="pay-card-head">
            <span class="pay-card-kicker">{{ payCardKicker }}</span>
            <span class="pay-card-title">{{ payCardTitle }}</span>
          </span>
        </div>
        <div class="pay-card-bottom">
          <span class="pay-card-sub">{{ payCardSub }}</span>
          <span class="pay-card-act">{{ payCardAction }}</span>
        </div>
      </div>
      <div v-else class="bubble-content" :class="{ 'bubble-media': isMediaOnly && message.recalled !== 1, 'is-collapsed': isCollapsed }">
        <div v-if="message.reply_to" class="reply-quote" @click="onReplyQuoteClick">
          <div class="reply-quote-name">{{ message.reply_to.user_name }}</div>
          <div class="reply-quote-preview">{{ message.reply_to.content_preview }}</div>
        </div>
        <span v-if="plainText !== null" class="bubble-plain">{{ plainText }}</span>
        <span v-else v-html="renderedContent" @click="onContentClick"></span>
      </div>
      <!-- 长文本折叠：一段作业讨论能占满整屏，先收起来，想看再展开 -->
      <button
        v-if="isCollapsible"
        class="bubble-expand-btn"
        type="button"
        @click.stop="expanded = !expanded"
      >{{ expanded ? '收起' : '展开全文' }}</button>
      <div v-if="message.reactions && hasReactions" class="bubble-reactions">
        <span
          v-for="reaction in reactionList"
          :key="reaction.emoji"
          class="reaction-badge"
          :class="{ 'reaction-own': reaction.hasOwn }"
          @click="onReactionClick(reaction.emoji)"
        >{{ reaction.emoji }} {{ reaction.count }}</span>
      </div>
      <div class="bubble-time-row">
        <span v-if="showTimestamp" class="bubble-time">{{ timeLabel }}</span>
        <span v-if="isOwn && status === 'sending'" class="status-icon status-sending">
          <i class="fa-solid fa-spinner fa-spin"></i>
        </span>
        <span v-else-if="isOwn && status === 'queued'" class="status-icon status-queued">
          <i class="fa-solid fa-clock"></i><span class="status-queued-text">排队中</span>
        </span>
        <span v-else-if="isOwn && status === 'sent'" class="status-icon status-sent">
          <i class="fa-solid fa-check"></i>
        </span>
        <button
          v-else-if="isOwn && status === 'failed'"
          class="status-icon status-failed status-retry"
          :title="'发送失败，点击重试'"
          @click="onRetryClick"
        >
          <i class="fa-solid fa-exclamation"></i>
          <span class="status-retry-text">重试</span>
        </button>
        <span v-if="isOwn && isPrivate && message.recalled !== 1" class="read-receipt">
          <span v-if="isRead" class="read-receipt-read">&#10003;&#10003;</span>
          <span v-else class="read-receipt-unread">&#10003;</span>
        </span>
      </div>
      </div>
    </div>
  </div>
</template>

<script>
import RichTextRenderer from '@/utils/rich-text-renderer';
import { markdownToPreview } from '@/utils/chat-content-clean';
import { appCardFromMessage, buildAppCardAction, isAppCardExpired } from '@/utils/app-card';
import { resolveAppCardMeta } from '@/core/app-card-meta';
import AudioPlayerManager from '@/utils/audio-player-manager';
import UserAvatar from '@/components/UserAvatar.vue';
import { packetSkinStyle } from '@/utils/packet-skins';
import api from '@/utils/api';

export default {
  name: 'ChatBubble',
  components: { UserAvatar: UserAvatar },
  props: {
    message: {
      type: Object,
      required: true
    },
    // 与上一条消息同发送者同组（5 分钟内连发）：隐藏重复名字行、收紧间距与圆角
    groupedWithPrev: {
      type: Boolean,
      default: false
    },
    isOwn: {
      type: Boolean,
      default: false
    },
    // 机器人带 Markdown 的回复由上层预先渲染（先转义再插标签），
    // 为空时走原本的 renderRichText，媒体 / 链接 / 支付卡片行为一字不动。
    botHtml: {
      type: String,
      default: ''
    },
    // 每分钟的节拍：computed 缓存不会自己过期，「刚刚」需要它推动重算
    nowTick: {
      type: Number,
      default: 0
    },
    canRecall: {
      type: Boolean,
      default: false
    },
    status: {
      type: String,
      default: 'sent'
    },
    showDateSeparator: {
      type: Boolean,
      default: false
    },
    dateLabel: {
      type: String,
      default: ''
    },
    searchTerm: {
      type: String,
      default: ''
    },
    isPrivate: {
      type: Boolean,
      default: false
    },
    isRead: {
      type: Boolean,
      default: false
    },
    showTimestamp: {
      type: Boolean,
      default: true
    },
    showUnreadDivider: {
      type: Boolean,
      default: false
    },
    unreadCount: {
      type: Number,
      default: 0
    },
    senderLevel: {
      type: Number,
      default: -1
    },
    showLevel: {
      type: Boolean,
      default: false
    },
    senderRole: {
      type: String,
      default: ''
    },
    senderTitle: {
      type: String,
      default: ''
    },
    // 私聊对方的展示名兜底：历史消息（尤其跨班用户）可能不带 sender_name，
    // 空名字会让头像文字回落成 '?'，这里用会话联系人的名字顶上
    peerName: {
      type: String,
      default: ''
    }
  },
  data: function() {
    return {
      showContextMenu: false,
      expanded: false,
      longPressTimer: null,
      longPressFired: false,
      // 长按触发时刻，用于抑制随后的合成 click
      _longPressAt: 0,
      longPressMediaUrl: null,
      longPressMediaType: null,
      // 支付卡片的展示数据必须来自服务端回查；消息体只提供「去哪查」
      payCardTruth: null,
      payCardTried: false,
      audioManager: new AudioPlayerManager() // 语音条播放管理器
    };
  },
  computed: {
    // 长文本折叠：只对「纯文本且确实很长」的消息生效。
    // 带媒体、链接、卡片的消息各有各的呈现方式，折叠会破坏它们。
    isCollapsible: function() {
      var msg = this.message;
      if (!msg || msg.recalled === 1) return false;
      if (msg.type !== 'text') return false;
      var c = String(msg.content || '');
      if (c.length < 420) return false;
      if (c.indexOf('[cloud-') !== -1 || c.indexOf('![') !== -1 || c.indexOf('http') !== -1) return false;
      return true;
    },
    isCollapsed: function() {
      return this.isCollapsible && !this.expanded;
    },
    // 富文本解析（正则 + 链接 / 媒体识别）不便宜，旧实现写成 method，
    // 每次重渲染每条气泡都要重跑一遍。computed 会按内容缓存。
    renderedContent: function() {
      return this.renderContent(this.message.content);
    },
    /**
     * 纯文本快路径：这条消息不含任何需要 RichTextRenderer 改写的内容时，
     * 直接走文本插值，完全跳过 v-html 的 HTML 解析。
     *
     * 为什么值得：打开一个 50 条的私聊会一次性建 50 个 v-html 节点，每个都要
     * 进一遍 HTML 解析器（实测 4x CPU 节流下，打开会话 512ms 里 (program) 占
     * 497ms，v-html 的解析与随之而来的布局是其中的大头）。文本插值走的是
     * createTextNode，没有解析器介入；而私聊里绝大多数消息就是一句话。
     *
     * 判定从严 —— 只要内容里出现任何「渲染器可能会改写」的字符，一律交回原路：
     *   带 < & > 要转义、带 @ 要提及高亮、带 [cloud-xx] 是媒体标签、
     *   带 http 或 /api/ /resources/ 要变链接或媒体、带 %% 是占位符残留。
     * 返回 null 表示「不要走快路径」（模板用 !== null 判断）。
     */
    plainText: function() {
      var msg = this.message;
      if (!msg || msg.recalled === 1) return null;
      if (msg.type && msg.type !== 'text') return null;
      if (this.botHtml) return null;
      if (this.searchTerm) return null;
      var c = String(msg.content || '');
      if (!c) return null;
      if (c.indexOf('<') !== -1 || c.indexOf('&') !== -1 || c.indexOf('>') !== -1) return null;
      if (c.indexOf('@') !== -1) return null;
      if (c.indexOf('[') !== -1) return null;
      if (c.indexOf('http') !== -1) return null;
      if (c.indexOf('/api/') !== -1 || c.indexOf('/resources/') !== -1) return null;
      if (c.indexOf('%%') !== -1) return null;
      return c;
    },
    timeLabel: function() {
      // 显式读 nowTick：父组件每分钟推一次，缓存的「刚刚」才会变成「1 分钟前」
      var tick = this.nowTick;
      void tick;
      return this.formatTime(this.message.created_at);
    },
    // QQ 式撤回后缀：自己的撤回用一句轻轻的玩笑化解尴尬，对方的保持中性。
    // 按 id 取固定一句，避免重渲染时文案跳变。
    recallText: function() {
      if (this.message.recalled !== 1) return '';
      if (!this.isOwn) return '该消息已撤回';
      var lines = [
        '你撤回了一条消息，就当没发生过',
        '你撤回了一条消息（悄悄改个错别字吧）',
        '消息已撤回，重新说一遍？'
      ];
      var id = String(this.message.id || this.message.message_id || '');
      var hash = 0;
      for (var i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
      return lines[hash % lines.length];
    },
    // 消息定位用的稳定标识：搜索结果跳转 / 引用跳转按它查 DOM。
    // 渲染窗口化之后，不能再靠「第几条 = 第几个 .chat-bubble-wrapper」对索引。
    msgKey: function() {
      return this.message ? (this.message.id || this.message.message_id || '') : '';
    },
    // 卡片文本是用户可伪造的普通消息，金额/收款人/人数一律以服务端回查为准。
    // payCardTruth 为空时只显示中性文案，绝不把消息体里的数字当真。
    payCardTruthText: function() {
      var t = this.payCardTruth;
      if (!t) return '';
      return t.packet || t;
    },
    // 学元转账/红包卡片（内容前缀约定，见模板注释）
    payCard: function() {
      var c = String(this.message.content || '');
      if (c.indexOf('[[pay:') !== 0) return null;
      var m = /^\[\[pay:(transfer|packet|collect)\]\]([\s\S]*)$/.exec(c);
      if (!m) return null;
      var d = {};
      try { d = JSON.parse(m[2]); } catch (e) { return null; }
      if (!d || typeof d !== 'object') return null;
      return { kind: m[1], data: d };
    },
    payCardKicker: function() {
      var c = this.payCard;
      if (!c) return '';
      var t = this.payCardTruth;
      if (c.kind === 'packet') return (t && t.cross) ? '跨班红包' : '学元红包';
      if (c.kind === 'collect') {
        if (t && t.group_id === 'public') return '班群收款';
        return (t && t.mode === 'split') ? '群收款' : '收款';
      }
      return this.isOwn ? '我发出的转账' : '学元转账';
    },
    payCardTitle: function() {
      var c = this.payCard;
      if (!c) return '';
      var t = this.payCardTruth;
      // 只有服务端回查成功才展示真实金额；否则绝不读消息体里的 amount
      if (c.kind === 'transfer') return t ? Number(t.amount || 0).toFixed(2) + ' 学元' : '学元转账';
      if (c.kind === 'packet') return (t && t.note) || '学元红包';
      if (c.kind === 'collect') return (t && t.title) || '收款单';
      return '';
    },
    payCardSub: function() {
      var c = this.payCard;
      if (!c) return '';
      var t = this.payCardTruth;
      if (!t) {
        return c.kind === 'packet' ? '金额以点开后为准 · 点开领取' : '点开查看（以服务端记录为准）';
      }
      if (c.kind === 'collect') {
        var n = Number(t.member_count || (t.members || []).length) || 0;
        var face = t.mode === 'split'
          ? ('总额 ' + Number(t.total || 0).toFixed(2) + ' 学元 · ' + n + ' 人')
          : ('每人 ' + Number(t.per || 0).toFixed(2) + ' 学元 · ' + n + ' 人');
        return (this.isOwn ? '等你收齐' : '点开付款') + ' · ' + face;
      }
      if (c.kind === 'packet') {
        var p = this.payCardTruthText || {};
        var total = p.total != null ? Number(p.total) : (Number(p.total_cent || 0) / 100);
        return '共 ' + (Number(p.count || 1) || 1) + ' 个 · ' + total.toFixed(2) + ' 学元' +
          (this.isOwn ? ' · 等同学来领' : ' · 点开领取');
      }
      var who = this.isOwn ? ('给 ' + (t.to_name || '同学')) : (t.from_name ? ('来自 ' + t.from_name) : '给你的转账');
      var pending = !this.isOwn && t.status === 'pending';
      return who + (pending ? ' · 点开确认收款' : '') + (t.memo ? ' · ' + t.memo : '');
    },
    payCardAction: function() {
      var c = this.payCard;
      if (!c) return '';
      var t = this.payCardTruth;
      if (c.kind === 'packet') return this.isOwn ? '已发出' : '领取';
      if (c.kind === 'collect') return this.isOwn ? '进度' : '付款';
      // 老卡片（无 id）是即时到账时代的历史消息，别再给「收款」的错误暗示
      return this.isOwn ? '查看' : ((t && t.status === 'pending') ? '收款' : '查看');
    },
    // 发送者身份：气泡头像与个人主页共用。群消息用 sender_id，私聊/自己的用 user_id
    senderId: function() {
      return this.message.sender_id || this.message.user_id || '';
    },
    senderName: function() {
      if (this.message.sender_name) return this.message.sender_name;
      // 私聊里消息缺 sender_name（历史接口旧数据 / 跨班用户本机无资料）：
      // 对方的气泡用会话联系人名字兜底，避免头像回落成问号
      if (this.isPrivate && !this.isOwn && this.peerName) return this.peerName;
      return '';
    },
    // 纯媒体消息（除媒体标记外无正文）：气泡去衬底，媒体贴边无框呈现
    isMediaOnly: function() {
      var c = String(this.message.content || '');
      var stripped = c
        .replace(/\[cloud-(img|video|audio):[a-f0-9]{64}(?:\.\w+)?\]/g, '')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/(?:https?:\/\/|\/)[^\s"'<>]+\.(?:png|jpe?g|webp|gif|mp4|webm|mov)(?:\?[^\s]*)?/gi, '');
      return stripped.replace(/\s/g, '') === '';
    },
    forwardData: function() {
      if (this.message.type !== 'community_forward' && this.message.type !== 'music_playlist') return {};
      try {
        return JSON.parse(this.message.content);
      } catch (e) {
        return {};
      }
    },
    playlistData: function() {
      if (this.message.type !== 'music_playlist') return {};
      try {
        return JSON.parse(this.message.content);
      } catch (e) {
        return {};
      }
    },
    aiForwardData: function() {
      if (this.message.type !== 'ai_forward') return {};
      try {
        return JSON.parse(this.message.content);
      } catch (e) {
        return {};
      }
    },
    aiForwardRoleLabel: function() {
      return this.aiForwardData.role === 'user' ? '用户提问' : 'AI 回答';
    },
    aiForwardPreviewText: function() {
      var text = this.aiForwardData.content || '';
      if (!text) return '';
      // 去除 Markdown 标记符号，生成纯文本预览
      var plain = text.replace(/[#*`>\-\[\]()!]/g, '').replace(/\n+/g, ' ').trim();
      return plain.length > 50 ? plain.substring(0, 50) + '...' : plain;
    },
    aiBatchData: function() {
      if (this.message.type !== 'ai_batch') return {};
      try {
        return JSON.parse(this.message.content);
      } catch (e) {
        return {};
      }
    },
    // 通用应用卡片：app_card 新消息 + 旧棋类邀请消息统一解析。
    // 展示名/图标/路由一律按 app 名查已装清单，payload 里的文字只当纯文本渲染。
    appCardView: function() {
      var parsed = appCardFromMessage(this.message);
      if (!parsed) return null;
      var card = parsed.card;
      var meta = resolveAppCardMeta(card.app);
      var route = meta.route || '';
      var now = this.nowTick || Date.now();
      var expired = isAppCardExpired(card, now);
      var action = buildAppCardAction(card, route);
      var label = meta.label || parsed.fallbackLabel || card.app;
      var actionLabel = card.actionLabel || '点击查看';
      if (expired) actionLabel = '已过期';
      else if (!meta.installed) actionLabel = '应用未安装';
      else if (!action) actionLabel = '暂不可用';
      return {
        label: label,
        badge: card.badge || '',
        icon: meta.icon || '',
        color: meta.color || '',
        title: card.title,
        subtitle: card.subtitle || '',
        fallbackChar: label.charAt(0) || '?',
        action: action,
        actionLabel: actionLabel,
        clickable: !!action && !expired
      };
    },
    aiBatchCount: function() {
      return (this.aiBatchData.messages || []).length;
    },
    aiBatchPreview: function() {
      var msgs = this.aiBatchData.messages || [];
      if (msgs.length === 0) return '';
      var first = msgs[0];
      var text = (first.content || '').replace(/[#*`>\-\[\]()!]/g, '').replace(/\n+/g, ' ').trim();
      return text.length > 50 ? text.substring(0, 50) + '...' : text;
    },
    forwardTypeLabel: function() {
      var t = this.forwardData.postType;
      if (t === 'food') return '美食推荐';
      if (t === 'hot') return '热事爆料';
      return '论坛帖子';
    },
    forwardPreviewText: function() {
      var text = this.forwardData.content || this.forwardData.reason || this.forwardData.detail || '';
      if (!text) return '';
      // 媒体贴的原文是 ![文件名](/api/cloud/files/…)：预览只显示 [图片]，不露文件名和 URL
      return markdownToPreview(text, 60);
    },
    hasReactions: function() {
      var reactions = this.message.reactions;
      if (!reactions) return false;
      var keys = Object.keys(reactions);
      for (var i = 0; i < keys.length; i++) {
        if (reactions[keys[i]] && reactions[keys[i]].count > 0) {
          return true;
        }
      }
      return false;
    },
    reactionList: function() {
      var self = this;
      var reactions = self.message.reactions;
      if (!reactions) return [];
      var result = [];
      var keys = Object.keys(reactions);
      for (var i = 0; i < keys.length; i++) {
        var emoji = keys[i];
        var data = reactions[emoji];
        if (data && data.count > 0) {
          result.push({
            emoji: emoji,
            count: data.count,
            hasOwn: !!(data.users && data.users.indexOf(self.currentUserId) > -1)
          });
        }
      }
      return result;
    },
    currentUserId: function() {
      var user = this.$store && this.$store.state && this.$store.state.auth && this.$store.state.auth.user;
      return user ? user.user_id : '';
    },
    // 超能岛浏览器是否启用（per-user browser_enabled，Admin → 用户列表 → 编辑用户）
    // 禁用时聊天中的链接以纯文本显示，不可点击
    browserEnabled: function() {
      var user = this.$store && this.$store.state && this.$store.state.auth && this.$store.state.auth.user;
      return !!(user && user.info && user.info.browser_enabled);
    }
  },
  watch: {
    'message.content': function() {
      this.loadPayCardTruth();
      // 内容变化时 v-html 会换掉节点，媒体事件需要重新挂
      this._syncMediaInit();
    }
  },
  mounted: function() {
    this.loadPayCardTruth();
    // 这里原来挂了一个 document click 监听，只为把 showContextMenu 置 false ——
    // 但这个状态从来没有被置为 true，模板也没读它。500 条消息 = 500 个全局监听，
    // 每次点击都要挨个跑一遍。右键菜单由父组件的 openContextMenu 统一管理，直接删掉。
    this._syncMediaInit();
  },
  updated: function() {
    // v-html 重新渲染后，初始化新增的语音条 / 视频时长角标
    this._syncMediaInit();
  },
  beforeDestroy: function() {
    if (this.longPressTimer) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
    this.audioManager.cleanup();
  },
  methods: {
    packetSkinStyle: packetSkinStyle,
    /**
     * 媒体后处理（语音条事件 / 视频时长角标 / 视频失效态 / 图片宽高比）统一入口。
     *
     * 旧实现把四件事无条件挂在 updated 里：每个气泡每次更新都跑 4 次
     * querySelectorAll。渲染窗口 80 个气泡、每分钟推一次钟，就是每分钟 320 次
     * 全量 DOM 扫描（窗口放大到几百条时是上千次），而其中绝大多数气泡里
     * 压根没有媒体节点 —— 扫完数组还是空的。
     *
     * 富文本渲染器（utils/rich-text-renderer.js）给每个媒体元素都加了 msg-media
     * 标记，直接看已经算好的 renderedContent 里有没有它即可：没有就一次 DOM
     * 查询都不发，纯文本气泡的更新成本降到零。
     */
    _syncMediaInit: function() {
      var html = this.renderedContent;
      if (!html || html.indexOf('msg-media') === -1) return;
      var self = this;
      this.$nextTick(function() {
        if (!self.$el || self._isDestroyed) return;
        self.audioManager.initBars(self.$el);
        self.initVideoDurations(self.$el);
        self.initVideoErrorStates(self.$el);
        self.initImageRatios(self.$el);
      });
    },
    // 只按卡片里的 id / code 回查服务端；查不到就一律显示中性文案。
    // 伪造 [[pay:transfer]]{"amount":1000000} 改不了这里显示的数字。
    loadPayCardTruth: function() {
      var c = this.payCard;
      var self = this;
      self.payCardTruth = null;
      self.payCardTried = false;
      if (!c || !c.data) { self.payCardTried = true; return; }
      var url = '';
      if (c.kind === 'transfer' || c.kind === 'collect') {
        var id = Number(c.data.id);
        if (!(id > 0)) { self.payCardTried = true; return; }
        url = c.kind === 'transfer' ? ('/wallet/transfer/' + id) : ('/wallet/collect/' + id);
      } else if (c.kind === 'packet') {
        var code = String(c.data.code || '').trim().toUpperCase();
        var phrase = String(c.data.note || '').trim();
        if (!code && !phrase) { self.payCardTried = true; return; }
        url = '/wallet/packet/info?' + (code ? 'code=' : 'phrase=') +
          encodeURIComponent(code || phrase);
        if (c.data.base) {
          url += '&base=' + encodeURIComponent(c.data.base) +
            '&server_id=' + encodeURIComponent(c.data.server_id || '');
        }
      }
      if (!url) { self.payCardTried = true; return; }
      api.get(url).then(function(res) {
        var body = (res && res.data) || {};
        if (body.code === 200) self.payCardTruth = body.data || null;
      }).catch(function() { /* 查不到 = 不显示任何来自消息体的金额 */ })
        .then(function() { self.payCardTried = true; });
    },
    // 视频消息右下角补一个时长角标：3 秒还是 3 分钟，一眼能看出来。
    // 内容是 v-html 生成的，只能在这里手动等 loadedmetadata。
    initVideoDurations: function(rootEl) {
      if (!rootEl || !rootEl.querySelectorAll) return;
      // 注意用 :not([data-dur-init]) 而不是 [data-dur-init="0"]：
      // v-html 生成的 video 一开始根本没有这个属性，等值选择器会全都漏掉。
      var vids = rootEl.querySelectorAll('video.msg-video:not([data-dur-init])');
      for (var i = 0; i < vids.length; i++) {
        this._watchVideoDuration(vids[i]);
      }
    },
    // 视频源失效（bot 旧视频被清理 404 / 跨班字节未同步）时，原生的黑块 + 播放键
    // 会一直挂着假装能播。这里给包裹器换成明确的失效卡片；点按仍会走全屏预览，
    // 那里有独立的「重试」，跨机回源补到字节后还能救回来。
    initVideoErrorStates: function(rootEl) {
      if (!rootEl || !rootEl.querySelectorAll) return;
      var vids = rootEl.querySelectorAll('video.msg-video:not([data-err-init])');
      for (var i = 0; i < vids.length; i++) {
        this._watchVideoError(vids[i]);
      }
    },
    _watchVideoError: function(v) {
      if (!v || v.getAttribute('data-err-init') === '1') return;
      v.setAttribute('data-err-init', '1');
      var self = this;
      if (v.error) { self._markVideoDead(v); return; }
      v.addEventListener('error', function() { self._markVideoDead(v); });
    },
    _markVideoDead: function(v) {
      var wrap = v.parentNode;
      if (!wrap || !wrap.classList || wrap.classList.contains('msg-video-dead')) return;
      wrap.classList.add('msg-video-dead');
      var overlay = wrap.querySelector('.msg-media-play');
      if (overlay) overlay.parentNode.removeChild(overlay);
      var badge = wrap.querySelector('.msg-video-duration');
      if (badge && badge.parentNode) badge.parentNode.removeChild(badge);
      var dead = document.createElement('div');
      dead.className = 'msg-video-dead-body';
      dead.innerHTML =
        '<i class="fa-solid fa-film" aria-hidden="true"></i>' +
        '<span class="msg-video-dead-title">视频无法加载</span>' +
        '<span class="msg-video-dead-hint">文件可能已被清理 · 点按重试</span>';
      wrap.appendChild(dead);
    },
    // 长截图（聊天记录拼接、作业长图）在聊天里只会显示成一条几十像素的缝，
    // 看图的人得点开才知道内容。给它固定成卡片尺寸、从顶部裁切，点开再看原图。
    initImageRatios: function(rootEl) {
      if (!rootEl || !rootEl.querySelectorAll) return;
      var imgs = rootEl.querySelectorAll('img.msg-image:not([data-ratio-init])');
      for (var i = 0; i < imgs.length; i++) {
        (function(im) {
          im.setAttribute('data-ratio-init', '1');
          var apply = function() {
            var w = im.naturalWidth;
            var h = im.naturalHeight;
            if (!w || !h) return;
            if (h / w > 3) im.setAttribute('data-tall', '1');
          };
          if (im.complete) apply();
          else im.addEventListener('load', apply);
        })(imgs[i]);
      }
    },
    _watchVideoDuration: function(v) {
      if (!v || v.getAttribute('data-dur-init') === '1') return;
      v.setAttribute('data-dur-init', '1');
      var wrap = v.parentNode;
      var self = this;
      var paint = function() {
        var d = v.duration;
        if (!isFinite(d) || d <= 0) return;
        var total = Math.round(d);
        var m = Math.floor(total / 60);
        var s = total % 60;
        var label = m + ':' + (s < 10 ? '0' + s : s);
        var el = wrap.querySelector('.msg-video-duration');
        if (!el) {
          el = document.createElement('span');
          el.className = 'msg-video-duration';
          wrap.appendChild(el);
        }
        el.textContent = label;
      };
      if (v.readyState >= 1) paint();
      else v.addEventListener('loadedmetadata', paint);
    },
    onPayCardClick: function() {
      if (!this.payCard) return;
      this.$emit('pay-card', {
        kind: this.payCard.kind,
        data: this.payCard.data,
        own: this.isOwn,
        senderName: this.message.sender_name || this.peerName || ''
      });
    },
    onAvatarClick: function() {
      if (!this.senderId) return;
      this.$emit('open-profile', this.senderId);
    },
    onContentClick: function(e) {
      // 长按弹出菜单后的合成 click 不应触发媒体预览 / 链接跳转
      if (this._suppressClickAfterLongPress()) return;
      var target = e.target;
      // 语音条点击 → 切换播放（不触发全屏预览）
      var voiceBar = target.closest && target.closest('.msg-voice-bar');
      if (voiceBar) {
        e.preventDefault();
        e.stopPropagation();
        var voiceUrl = voiceBar.getAttribute('data-media-url');
        if (voiceUrl) {
          this.audioManager.togglePlay(voiceUrl, voiceBar);
        }
        return;
      }
      // 视频/图片媒体点击 → 全屏预览（向上查找 msg-media 包裹器）
      var mediaEl = target.closest ? target.closest('.msg-media') : null;
      if (!mediaEl && target.classList && target.classList.contains('msg-media')) {
        mediaEl = target;
      }
      if (mediaEl && !mediaEl.classList.contains('msg-voice-bar')) {
        e.preventDefault();
        e.stopPropagation();
        var mediaUrl = mediaEl.getAttribute('data-media-url');
        var mediaType = mediaEl.getAttribute('data-media-type') || 'image';
        if (mediaUrl) {
          this.$emit('preview-media', { url: mediaUrl, type: mediaType });
        }
        return;
      }
      // 处理链接点击
      if (target.tagName === 'A' && target.getAttribute('data-external') === 'true') {
        e.preventDefault();
        var href = target.getAttribute('href');
        if (href) {
          this.$router.push('/browser?url=' + encodeURIComponent(href) + '&fullscreen=1');
        }
        return;
      }
    },
    onForwardClick: function() {
      if (this._suppressClickAfterLongPress()) return;
      if (this.forwardData.postId) {
        this.$router.push('/community?post=' + this.forwardData.postId);
      }
    },
    onMusicPlaylistClick: function() {
      if (this._suppressClickAfterLongPress()) return;
      var data = this.playlistData;
      if (data.playlistId) {
        this.$router.push('/music?playlist=' + data.playlistId);
      }
    },
    // 通用应用卡片：目标已由 app-card 契约校验为站内路径且属于该应用自己的路由
    onAppCardClick: function() {
      if (this._suppressClickAfterLongPress()) return;
      var view = this.appCardView;
      if (!view || !view.clickable) return;
      var pushed = this.$router.push(view.action);
      if (pushed && typeof pushed.catch === 'function') pushed.catch(function() {});
    },
    // 长按弹出菜单后的合成 click 需要被抑制，否则会误触底层跳转/预览。
    // touchend 上的 preventDefault 不足以阻止合成 click，故改用时间窗判定。
    _suppressClickAfterLongPress: function() {
      if (!this.longPressFired) return false;
      var now = Date.now();
      if (now - (this._longPressAt || 0) < 500) return true;
      this.longPressFired = false;
      return false;
    },
    formatTime: function(timestamp) {
      if (!timestamp) return '';
      var timeStr = String(timestamp);
      if (timeStr.indexOf('T') === -1) { timeStr = timeStr.replace(' ', 'T'); }
      if (timeStr.indexOf('Z') === -1 && timeStr.indexOf('+') === -1) { timeStr = timeStr + 'Z'; }
      var date = new Date(timeStr);
      if (isNaN(date.getTime())) return '';
      var now = new Date();
      var diff = now.getTime() - date.getTime();
      if (diff < 0) diff = 0;
      var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      var yesterday = new Date(today.getTime() - 86400000);
      var dateDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      var hours = date.getHours().toString().padStart(2, '0');
      var minutes = date.getMinutes().toString().padStart(2, '0');
      var timeDisplay = hours + ':' + minutes;

      if (diff < 60000) return '刚刚';
      if (diff < 3600000) return Math.floor(diff / 60000) + '分钟前';
      if (dateDay.getTime() === today.getTime()) return timeDisplay;
      if (dateDay.getTime() === yesterday.getTime()) return '昨天 ' + timeDisplay;
      var month = (date.getMonth() + 1).toString().padStart(2, '0');
      var day = date.getDate().toString().padStart(2, '0');
      return month + '/' + day + ' ' + timeDisplay;
    },
    highlightContent: function(content) {
      if (!this.searchTerm || !content) return content;
      var htmlEscaped = RichTextRenderer.escapeHtml(content);
      return RichTextRenderer.applyHighlight(htmlEscaped, this.searchTerm);
    },
    renderContent: function(content) {
      if (this.botHtml && this.message.recalled !== 1) return this.botHtml;
      return RichTextRenderer.renderRichText(content, {
        highlightTerm: this.searchTerm,
        // 无超能岛浏览器权限时，链接显示为纯文本
        linksAsText: !this.browserEnabled,
        // 群聊里 @ 的人名要像微信/QQ 一样醒目，不能混在正文里
        mentions: true
      });
    },    onContextMenu: function(e) {
      if (this.message.recalled === 1) return;
      this.$emit('context-menu', this.message, e);
    },
    onTouchStart: function(e) {
      var self = this;
      self.longPressFired = false;
      self.longPressMediaUrl = null;
      self.longPressMediaType = null;

      // 检测触摸点是否在媒体元素上（图片/视频/音频/照片徽章）
      var touch = e.touches[0];
      var target = document.elementFromPoint(touch.clientX, touch.clientY);

      self.longPressMediaUrl = null;
      self.longPressMediaType = null;
      while (target && target !== self.$el) {
        if (target.classList && target.classList.contains('photo-badge')) {
          self.longPressMediaUrl = target.getAttribute('data-media-url') || target.getAttribute('data-image-url');
          self.longPressMediaType = 'image';
          break;
        }
        if (target.classList && target.classList.contains('msg-media')) {
          self.longPressMediaUrl = target.getAttribute('data-media-url');
          self.longPressMediaType = target.getAttribute('data-media-type') || 'image';
          break;
        }
        target = target.parentNode;
      }

      self.longPressTimer = setTimeout(function() {
        self.longPressFired = true;
        self._longPressAt = Date.now();
        // 长按统一触发 context-menu，附带媒体 URL（如有）
        self.$emit('context-menu', self.message, {
          clientX: touch.clientX,
          clientY: touch.clientY,
          preventDefault: function() {},
          imageUrl: self.longPressMediaUrl,
          mediaType: self.longPressMediaType
        });
      }, 600);
    },
    onTouchEnd: function(e) {
      if (this.longPressTimer) {
        clearTimeout(this.longPressTimer);
        this.longPressTimer = null;
      }
      // 长按已弹出菜单：吞掉本次抬手产生的 click，
      // 否则会同时触发底层点击（如打开转发卡片 / 打开媒体预览）
      if (this.longPressFired) {
        if (e && e.cancelable) e.preventDefault();
        // 复位要晚于浏览器派发 click 的时机，故延后一帧
        var self = this;
        setTimeout(function() { self.longPressFired = false; }, 50);
      }
    },
    onTouchMove: function() {
      if (this.longPressTimer) {
        clearTimeout(this.longPressTimer);
        this.longPressTimer = null;
      }
    },
    closeContextMenu: function() {
      this.showContextMenu = false;
    },
    onReplyQuoteClick: function() {
      var replyTo = this.message.reply_to;
      if (replyTo && replyTo.message_id) {
        this.$emit('scroll-to', replyTo.message_id);
      }
    },
    onReactionClick: function(emoji) {
      this.$emit('toggle-reaction', this.message, emoji);
    },
    // 发送失败时点击状态图标 → 交给上层重试（重发同一条消息）
    onRetryClick: function() {
      this.$emit('retry', this.message);
    }
  }
};
</script>

<style scoped>
.chat-bubble-wrapper {
  display: flex;
  flex-direction: column;
  width: 100%;
}

.date-separator {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 16px 0 12px;
  padding: 0 8px;
}

.date-separator-line {
  flex: 1;
  height: 1px;
  background: var(--border-color);
}

.date-separator-text {
  font-size: 12px;
  color: var(--text-tertiary);
  white-space: nowrap;
  flex-shrink: 0;
}

.system-message {
  text-align: center;
  font-size: 13px;
  font-style: italic;
  color: var(--text-tertiary);
  padding: 8px 0;
  margin: 4px 0;
}

/* QQ NT 版式：所有气泡统一 ~14px 垂直间距，不因同组缩紧（QQ 的疏朗感来源）；
   同组只省略重复昵称行，间距与普通消息一致 */
/* QQ 式消息行：整行 100% 宽，内部 = 头像 + 气泡列。
   max-width 从 .chat-bubble 移到 .bubble-main —— 否则 44px 头像会把气泡挤窄，
   而且 own-bubble 靠右时头像会被顶出屏幕。 */
.chat-bubble {
  width: 100%;
  margin-top: 14px;
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: 8px;
  position: relative;
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}

.chat-bubble.msg-grouped {
  margin-top: 14px;
}

/* 自己的消息：头像在右（row-reverse），气泡列内容右对齐 */
.chat-bubble.own-bubble {
  flex-direction: row-reverse;
}

/* 暗色：对方气泡用 iOS dark 提亮档（#2C2C2E），与纯黑背景拉开层次。
   排除 pay-card：红包/转账卡有自己的固定色 —— 这条规则曾把它们压成灰，
   导致红包卡自上线以来在聊天里从没红过。 */
[data-theme="dark"] .chat-bubble:not(.own-bubble) .bubble-main .bubble-content:not(.pay-card) {
  background: var(--fill-primary);
}

.bubble-avatar {
  flex-shrink: 0;
  width: 38px;
  margin-top: 2px;   /* 与 sender 行/气泡首行视觉对齐 */
}

/* 同组连发：不重复画头像，但占位保留，气泡列才不会左右跳 */
.bubble-avatar--placeholder {
  width: 38px;
  height: 38px;
}

.bubble-main {
  max-width: 65%;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.chat-bubble.own-bubble .bubble-main {
  align-items: flex-end;
}

.chat-bubble:not(.own-bubble) .bubble-main {
  align-items: flex-start;
}

.bubble-sender {
  font-size: 12px;
  color: var(--text-secondary);
  margin-bottom: 4px;
  padding-left: 4px;
}

.level-icon-chat {
  height: 14px;
  width: auto;
  vertical-align: middle;
  margin-left: 4px;
}

.admin-badge-inline {
  display: inline-block;
  background: linear-gradient(135deg, #ef4444, #dc2626);
  color: #fff;
  font-size: 10px;
  padding: 0 5px;
  border-radius: var(--radius-sm);
  margin-left: 4px;
  vertical-align: middle;
  font-weight: 600;
  line-height: 16px;
}

.bubble-content {
  padding: 10px 14px;
  border-radius: var(--radius-lg);
  font-size: 15px;
  line-height: 1.5;
  word-break: break-word;
}

/* @提及：v-html 插入的节点不带 scoped 属性，必须 ::v-deep 才能着色。
   蓝底自己发的气泡里改用浅底+深色字，保证两种底色下都看得清。 */
.bubble-content ::v-deep .chat-mention {
  color: var(--ci-link-text, #0088ff);
  background: rgba(0, 136, 255, .12);
  border-radius: var(--radius-xs);
  padding: 0 3px;
  font-weight: 600;
}
.own-bubble .bubble-content ::v-deep .chat-mention {
  color: #fff;
  background: rgba(255, 255, 255, .24);
}

/* 气泡底色规则一律排除 pay-card：红包/转账卡有固定品牌色，
   不随气泡（蓝底/白底）与主题走 —— 排除前它们一直被这两条规则压成灰/蓝 */
.own-bubble .bubble-content:not(.pay-card) {
  /* iMessage 发出泡:iOS 27 蓝(库令牌)+ 白字 */
  background: var(--color-blue);
  color: #ffffff;
  border-radius: calc(var(--radius-lg) + 2px);
  border-bottom-right-radius: 6px;
}

.chat-bubble:not(.own-bubble) .bubble-content:not(.pay-card) {
  /* iMessage 收到泡:系统填充档(库令牌)+ label 字色 */
  background: var(--fill-secondary);
  color: var(--label-primary);
  border-radius: calc(var(--radius-lg) + 2px);
  border-bottom-left-radius: 6px;
}

/* 长文本折叠：一段作业讨论能占满整屏。收到 260px，底部渐隐 + 展开按钮。 */
.bubble-content.is-collapsed {
  max-height: 260px;
  overflow: hidden;
  position: relative;
}
.bubble-content.is-collapsed::after {
  content: '';
  position: absolute;
  left: 0; right: 0; bottom: 0;
  height: 56px;
  pointer-events: none;
  background: linear-gradient(to bottom, rgba(255, 255, 255, 0), var(--card-bg));
}
[data-theme="dark"] .bubble-content.is-collapsed::after {
  background: linear-gradient(to bottom, rgba(44, 44, 46, 0), #2C2C2E);
}
.own-bubble .bubble-content.is-collapsed::after {
  background: linear-gradient(to bottom, rgba(0, 122, 255, 0), var(--primary-color));
}
.bubble-expand-btn {
  margin-top: 2px;
  padding: 2px;
  border: none;
  background: none;
  color: var(--primary-color);
  font-size: 12px;
  cursor: pointer;
  align-self: flex-start;
  -webkit-tap-highlight-color: transparent;
}
.own-bubble .bubble-expand-btn { align-self: flex-end; }

.bubble-forward {
  cursor: pointer;
  min-width: 200px;
  max-width: 300px;
  padding: 10px 14px;
}
.bubble-forward:hover {
  opacity: 0.9;
}

.forward-label {
  font-size: 12px;
  color: var(--text-secondary);
  margin-bottom: 8px;
  display: flex;
  align-items: center;
  gap: 4px;
}

.forward-card {
  border-left: 3px solid var(--primary-color);
  padding: 6px 10px;
  margin-bottom: 8px;
  background: rgba(0, 0, 0, 0.03);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
}
/* 深色模式下对方气泡(深灰底)用半透明白，避免与气泡融为一片 */
[data-theme="dark"] .forward-card {
  background: rgba(255, 255, 255, 0.06);
}

.own-bubble .forward-card {
  background: rgba(255, 255, 255, 0.1);
  border-left-color: rgba(255, 255, 255, 0.6);
}

.forward-title {
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 4px;
  color: var(--text-primary);
}

.forward-meta {
  font-size: 12px;
  color: var(--text-secondary);
  margin-bottom: 3px;
}

.forward-meta i {
  margin-right: 4px;
  font-size: 11px;
}

.forward-preview {
  font-size: 13px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  line-height: 1.4;
}

.forward-action {
  font-size: 12px;
  color: var(--primary-color);
  display: flex;
  align-items: center;
  gap: 4px;
}

.own-bubble .forward-label {
  color: rgba(255, 255, 255, 0.7);
}

.own-bubble .forward-title {
  color: #fff;
}

.own-bubble .forward-meta {
  color: rgba(255, 255, 255, 0.7);
}

.own-bubble .forward-preview {
  color: rgba(255, 255, 255, 0.6);
}

.own-bubble .forward-action {
  color: rgba(255, 255, 255, 0.8);
}

.forward-card-music {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.forward-music-icon {
  width: 44px;
  height: 44px;
  border-radius: var(--radius-md);
  background: linear-gradient(135deg, var(--primary-color), var(--accent-ai));
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 18px;
  flex-shrink: 0;
}

.forward-music-info {
  flex: 1;
  min-width: 0;
}

.bubble-music .forward-label {
  color: var(--accent-ai);
}

.own-bubble .bubble-music .forward-label {
  color: rgba(255, 255, 255, 0.7);
}

.forward-music-icon i {
  display: block;
}

/* 通用应用卡片（第三方应用共用，不按应用写样式） */
.forward-card-app {
  display: flex;
  align-items: center;
}

.app-card-tile {
  display: block;
  width: 44px;
  height: 44px;
  border-radius: var(--radius-md);
  overflow: hidden;
  flex-shrink: 0;
  margin-right: 12px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
  background: var(--fill-secondary);
}

.app-card-tile img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.app-card-tile-text {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: #fff;
  font-size: 20px;
  font-weight: 700;
}

.app-card-label-icon {
  display: inline-block;
  width: 14px;
  height: 14px;
  border-radius: var(--radius-xs);
  object-fit: cover;
  vertical-align: -2px;
  margin-right: 4px;
}

.app-card-badge {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: 600;
  line-height: 1.5;
  background: var(--fill-secondary);
  color: var(--text-secondary);
  vertical-align: 1px;
}

.bubble-app-card .forward-label {
  color: var(--primary-color);
}

.own-bubble .bubble-app-card .forward-label {
  color: rgba(255, 255, 255, 0.7);
}

.bubble-app-card--disabled {
  cursor: default;
}

.bubble-app-card--disabled .forward-action {
  opacity: 0.55;
}

/* AI forward card（ai-chat 已下线：存量卡片仅展示，不可点击） */
.bubble-ai { cursor: default; }
.bubble-ai .forward-label {
  color: var(--accent-ai, #007aff);
}

.own-bubble .bubble-ai .forward-label {
  color: rgba(255, 255, 255, 0.7);
}

.forward-card-ai {
  border-left-color: var(--accent-ai, #007aff);
}

.own-bubble .forward-card-ai {
  border-left-color: rgba(255, 255, 255, 0.6);
}

/* Reply quote */
.reply-quote {
  background: rgba(0, 0, 0, 0.06);
  border-left: 3px solid var(--primary-color);
  border-radius: var(--radius-sm);
  padding: 6px 10px;
  margin-bottom: 6px;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard);
}
/* 深色模式下对方气泡引用块用半透明白 */
[data-theme="dark"] .reply-quote {
  background: rgba(255, 255, 255, 0.08);
}

.own-bubble .reply-quote {
  background: rgba(255, 255, 255, 0.15);
  border-left-color: rgba(255, 255, 255, 0.6);
}

.reply-quote:hover {
  background: rgba(0, 0, 0, 0.1);
}
[data-theme="dark"] .reply-quote:hover {
  background: rgba(255, 255, 255, 0.14);
}

.own-bubble .reply-quote:hover {
  background: rgba(255, 255, 255, 0.22);
}

.reply-quote-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--primary-color);
  margin-bottom: 2px;
}

.own-bubble .reply-quote-name {
  color: rgba(255, 255, 255, 0.9);
}

.reply-quote-preview {
  font-size: 12px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 220px;
}

.own-bubble .reply-quote-preview {
  color: rgba(255, 255, 255, 0.7);
}

/* Reactions */
.bubble-reactions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
  padding: 0 4px;
}

.reaction-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 8px;
  border-radius: var(--radius-md);
  font-size: 13px;
  background: var(--bg-color);
  border: 1px solid var(--border-color);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard);
  -webkit-user-select: none;
  user-select: none;
}

.reaction-badge:hover {
  background: var(--border-color);
}

.reaction-badge.reaction-own {
  background: var(--primary-light);
  border-color: var(--primary-color);
}

.bubble-time-row {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
  padding: 0 4px;
}

.bubble-time {
  font-size: 11px;
  color: var(--text-secondary);
}

.status-icon {
  font-size: 11px;
  display: inline-flex;
  align-items: center;
}

.status-sending {
  color: var(--text-tertiary);
}

.status-sent {
  color: var(--primary-color);
}

.status-failed {
  color: var(--danger-color);
}

/* 失败态可点击重试 */
.status-retry {
  background: none;
  border: none;
  padding: 0 2px;
  margin: 0;
  cursor: pointer;
  gap: 3px;
  font-family: inherit;
  line-height: 1;
  border-radius: var(--radius-xs);
  transition: opacity var(--duration-fast) var(--ease-standard);
}

.status-retry:hover {
  opacity: 0.75;
}

.status-retry-text {
  font-size: 11px;
  text-decoration: underline;
}

/* Read receipt */
.read-receipt {
  font-size: 11px;
  margin-left: 2px;
}

.read-receipt-read {
  color: var(--primary-color);
  font-weight: 600;
}

.read-receipt-unread {
  color: var(--text-tertiary);
}

.chat-bubble >>> .search-highlight {
  background: rgba(255, 213, 0, 0.4);
  color: inherit;
  padding: 0 1px;
  border-radius: var(--radius-pill);
}

.chat-bubble >>> .msg-link {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  word-break: break-all;
}

.own-bubble >>> .msg-link {
  color: #fff;
}

/* 无超能岛浏览器权限时的链接纯文本样式（保持可读，但无下划线/不可点击） */
.chat-bubble >>> .msg-link-text {
  color: inherit;
  word-break: break-all;
  opacity: 0.85;
}

/* Message image — 固定尺寸防止图片加载时布局重排导致滚动卡顿 */
.chat-bubble >>> .msg-image {
  /* 按图片原始宽高比显示，不再强制 1:1 裁切；
     未加载时给 240x180 占位（懒加载图 width:auto 会塌成 0） */
  width: auto;
  height: auto;
  max-width: 240px;
  max-height: 320px;
  min-height: 60px;
  background: linear-gradient(100deg, rgba(120,120,128,0.1) 30%, rgba(120,120,128,0.2) 50%, rgba(120,120,128,0.1) 70%);
  background-size: 200% 100%;
  animation: msg-img-shimmer 1.4s ease-in-out 2;
  border-radius: var(--radius-md);
  margin: 4px 0;
  display: block;
  cursor: pointer;
  will-change: transform;
}

.own-bubble >>> .msg-image {
  background: rgba(255, 255, 255, 0.1);
}

.chat-bubble:not(.own-bubble) >>> .msg-image {
  background: var(--bg-color);
}

/* Unread divider */
.unread-divider {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 12px 0;
  padding: 0 8px;
}

.unread-divider-line {
  flex: 1;
  height: 1px;
  background: var(--danger-color);
  opacity: 0.4;
}

.unread-divider-text {
  font-size: 12px;
  color: var(--danger-color);
  white-space: nowrap;
  flex-shrink: 0;
  font-weight: 500;
}

.bubble-recalled {
  padding: 10px 14px;
  border-radius: var(--radius-lg);
  font-size: 14px;
  font-style: italic;
  color: var(--text-tertiary);
  background: var(--bg-color);
}

.recalled-bubble.own-bubble .bubble-recalled {
  border-bottom-right-radius: 6px;
}

.recalled-bubble:not(.own-bubble) .bubble-recalled {
  border-bottom-left-radius: 6px;
}

.bubble-context-menu {
  position: absolute;
  bottom: 100%;
  right: 0;
  background: var(--card-bg);
  border-radius: var(--radius-sm);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
  border: 1px solid var(--border-color);
  padding: 4px 0;
  z-index: 100;
  margin-bottom: 4px;
  min-width: 80px;
}

.context-menu-item {
  display: block;
  width: 100%;
  padding: 8px 16px;
  font-size: 14px;
  color: var(--danger-color);
  text-align: center;
  border-radius: var(--radius-sm);
  transition: background var(--duration-fast) var(--ease-standard);
}

.context-menu-item:hover {
  background: var(--bg-color);
}

.msg-image {
  display: block;
  max-width: 100%;
  max-height: 240px;
  border-radius: var(--radius-md);
  cursor: pointer;
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  transition: opacity var(--duration-fast) var(--ease-standard);
}

.msg-image:active {
  opacity: 0.85;
}

/* 视频/音频内联播放器 */
.chat-bubble >>> .msg-media-wrapper {
  position: relative;
  display: inline-block;
  max-width: 100%;
  cursor: pointer;
}

.chat-bubble >>> .msg-video-wrapper {
  width: 280px;
  max-width: 100%;
  border-radius: var(--radius-md);
  overflow: hidden;
  /* 首帧还没解出来时不要是一块死黑，给一点层次 */
  background: linear-gradient(135deg, #2b2b30, #16161a);
}

.chat-bubble >>> .msg-video {
  display: block;
  width: 100%;
  height: auto;
  max-height: 320px;
  /* 竖屏视频用 cover 会把上下裁掉，聊天里根本看不出拍的是什么 */
  object-fit: contain;
  background: #000;
  border-radius: var(--radius-md);
  -webkit-touch-callout: none;
  -webkit-tap-highlight-color: transparent;
}

.chat-bubble >>> .msg-media-play {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.chat-bubble >>> .msg-media-play i {
  color: #fff;
  font-size: 14px;
  margin-left: 2px;
}

/* 视频时长角标：右下角，压在画面上 */
.chat-bubble >>> .msg-video-duration {
  position: absolute;
  right: 8px;
  bottom: 8px;
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 11px;
  line-height: 16px;
  pointer-events: none;
  font-variant-numeric: tabular-nums;
}

/* 视频失效态：源 404 后不再展示死黑视频块，换成明确的失效卡片。
   点按仍触发全屏预览的重试路径（跨机回源补到字节即可恢复）。 */
.chat-bubble >>> .msg-video-wrapper.msg-video-dead {
  width: 280px;
  max-width: 100%;
  height: 132px;
  background: linear-gradient(135deg, #33333a, #1c1c22);
  display: flex;
  align-items: center;
  justify-content: center;
}

.chat-bubble >>> .msg-video-wrapper.msg-video-dead .msg-video {
  display: none;
}

.chat-bubble >>> .msg-video-dead-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  pointer-events: none;
  padding: 0 16px;
  text-align: center;
}

.chat-bubble >>> .msg-video-dead-body i {
  color: rgba(255, 255, 255, 0.55);
  font-size: 22px;
  /* Chrome 80 基线不支持 flex gap，用 margin 拉开行距 */
  margin-bottom: 6px;
}

.chat-bubble >>> .msg-video-dead-title {
  color: #fff;
  font-size: 13px;
  line-height: 18px;
}

.chat-bubble >>> .msg-video-dead-hint {
  color: rgba(255, 255, 255, 0.5);
  font-size: 11px;
  line-height: 15px;
}

/* 语音条 UI（微信式） */
.chat-bubble >>> .msg-voice-bar {
  display: flex;
  align-items: center;
  min-width: 160px;
  max-width: 240px;
  height: 40px;
  padding: 0 12px;
  border-radius: var(--radius-xl);
  background: var(--bg-elevated, #f5f5f7);
  cursor: pointer;
  -webkit-touch-callout: none;
  -webkit-tap-highlight-color: transparent;
  user-select: none;
  -webkit-user-select: none;
}

/* 自己消息的语音条 */
.chat-bubble.own-bubble >>> .msg-voice-bar {
  background: rgba(255, 255, 255, 0.25);
}

.chat-bubble >>> .voice-play-btn {
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--primary-color, #007aff);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 10px;
}

.own-bubble >>> .voice-play-btn {
  background: rgba(255, 255, 255, 0.9);
}

.own-bubble >>> .voice-play-btn i {
  color: var(--primary-color, #007aff);
}

.chat-bubble >>> .voice-play-btn i {
  color: #fff;
  font-size: 11px;
  margin-left: 1px;
}

.chat-bubble >>> .voice-wave {
  flex: 1;
  position: relative;
  height: 24px;
  display: flex;
  align-items: center;
  overflow: hidden;
}

.chat-bubble >>> .voice-wave-bars {
  display: flex;
  align-items: center;
  gap: 2px;
  width: 100%;
  height: 100%;
}

.chat-bubble >>> .voice-wave-bars span {
  flex: 1;
  height: 4px;
  min-width: 2px;
  max-width: 6px;
  border-radius: var(--radius-pill);
  background: var(--text-secondary, rgba(0, 0, 0, 0.3));
  transition: background var(--duration-fast) var(--ease-standard);
}

.own-bubble >>> .voice-wave-bars span {
  background: rgba(255, 255, 255, 0.4);
}

.chat-bubble >>> .voice-wave-bars span.active {
  background: var(--primary-color, #007aff);
}

.own-bubble >>> .voice-wave-bars span.active {
  background: #fff;
}

.chat-bubble >>> .voice-progress {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  width: 0%;
  background: transparent;
  pointer-events: none;
}

.chat-bubble >>> .voice-duration {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--text-secondary, rgba(0, 0, 0, 0.5));
  margin-left: 8px;
  min-width: 28px;
  text-align: right;
}

.own-bubble >>> .voice-duration {
  color: rgba(255, 255, 255, 0.8);
}

.chat-bubble >>> .msg-media {
  cursor: pointer;
}

/* 普通附件卡片（zip/docx/xlsx…）：不是图片，不能按图片渲染，
   否则请求 404 会被渲染成「文件已删除」。点击直接下载。 */
.chat-bubble >>> .msg-file-card {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  padding: 10px 14px;
  margin: 2px 0;
  border-radius: var(--radius-lg);
  background: var(--bg-secondary, rgba(0, 0, 0, 0.06));
  color: inherit;
  text-decoration: none;
  cursor: pointer;
}

.chat-bubble >>> .msg-file-card i {
  font-size: 15px;
  opacity: 0.75;
}

.chat-bubble >>> .msg-file-ext {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.chat-bubble >>> .msg-file-hint {
  font-size: 12px;
  opacity: 0.6;
}

.own-bubble >>> .msg-file-card {
  background: rgba(255, 255, 255, 0.18);
}

/* 纯媒体气泡：去衬底与内边距，媒体即气泡（Telegram 式无框呈现） */
.chat-bubble .bubble-content.bubble-media {
  padding: 0;
  background: transparent;
  box-shadow: none;
}

.chat-bubble .bubble-content.bubble-media .msg-image,
.chat-bubble .bubble-content.bubble-media .msg-media-wrapper {
  margin: 0;
  border-radius: var(--radius-lg);
}

.own-bubble .bubble-content.bubble-media {
  background: transparent;
}


/* 混排消息里的图片：负边距贴满气泡宽度，消除「相框」感 */
.chat-bubble .bubble-content .msg-image {
  margin-left: -14px;
  margin-right: -14px;
  max-width: calc(100% + 28px);
  border-radius: 0;
}
.chat-bubble .bubble-content .msg-image:first-child {
  margin-top: -10px;
  border-top-left-radius: var(--radius-lg);
  border-top-right-radius: var(--radius-lg);
}


/* 长截图：固定卡片尺寸，从顶部开始显示；完整内容点开预览看 */
.chat-bubble >>> img.msg-image[data-tall="1"] {
  width: 240px;
  height: 320px;
  object-fit: cover;
  object-position: top center;
  max-width: 100%;
}

.msg-image.img-loaded {
  opacity: 1;
  animation: none;
  background: none;
}

@keyframes msg-img-shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}


/* ===== 学元转账 / 红包卡片（聊天内） ===== */
.pay-card {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 218px;
  min-width: 208px;
  padding: 10px 12px 9px;
  border-radius: var(--radius-md);
  overflow: hidden;
  cursor: pointer;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.08);
  transition: transform 0.16s ease, box-shadow 0.16s ease;
}
.pay-card:active { transform: scale(0.985); }
.pay-card--transfer {
  background: linear-gradient(168deg, #FFF7E8 0%, #FAE3BE 100%);
  border: 1px solid rgba(224, 139, 30, 0.3);
  color: #7A4312;
}
/* 转账卡的票据压顶线：一张回执的第一眼 */
.pay-card--transfer::before {
  content: '';
  position: absolute;
  top: 0;
  left: 12px;
  right: 12px;
  height: 2px;
  border-radius: 0 0 3px 3px;
  background: linear-gradient(90deg, rgba(200, 115, 26, 0.12), rgba(200, 115, 26, 0.55), rgba(200, 115, 26, 0.12));
}
/* 红包卡：消息流里的卡要安静 —— 近乎单色的红 + 微弱纵向明度变化，
   装饰只剩右上角一枚小金印。华丽留给点开之后的拆红包页。
   颜色走 --pk-* 皮肤变量（packet-skins.js 注入）：皮肤换色，金印恒「学」。 */
.pay-card--packet {
  background: linear-gradient(180deg, var(--pk-c1, #E15043) 0%, var(--pk-c2, #C43A2E) 100%);
  border: 1px solid rgba(90, 10, 6, 0.35);
  color: #fff;
}
.pay-card--own.pay-card--packet { opacity: 0.94; }
/* 收款 / 群收款卡：青绿票据，和转账（橙）、红包（红）一眼分开 */
.pay-card--collect {
  background: linear-gradient(168deg, #EDF7F5 0%, #CBE9E3 100%);
  border: 1px solid rgba(24, 132, 116, 0.28);
  color: #155F55;
}
.pay-card--collect .pay-card-title { color: #0E6459; font-size: 16px; }
.pay-card--collect .pay-card-bottom { border-top-color: rgba(24, 132, 116, 0.16); }
/* 右上角一枚小金印：唯一的品牌件，22px */
.pcp-seal {
  position: absolute;
  top: 8px;
  right: 9px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 700;
  color: #6B3508;
  background: radial-gradient(circle at 34% 28%, #FFF2C8 0%, #FFD876 42%, #F0B23E 100%);
  box-shadow: inset 0 0 0 1px rgba(166, 106, 14, 0.4);
  z-index: 2;
  pointer-events: none;
}
.pay-card-top {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
}
.pay-card-ico {
  flex: 0 0 34px;
  width: 34px;
  height: 34px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 9px;
  border-radius: calc(var(--radius-md) - 2px);
  font-size: 14px;
}
.pay-card-ico--transfer { background: rgba(200, 115, 26, 0.16); color: #B4620F; }
.pay-card-ico--packet { background: rgba(255, 255, 255, 0.24); color: #FFF3D6; }
.pay-card-ico--collect { background: rgba(24, 132, 116, 0.14); color: #0E7164; }
.pay-card-head {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.pay-card-kicker {
  font-size: 9px;
  letter-spacing: 0.4px;
  opacity: 0.7;
}
.pay-card-title {
  margin-top: 1px;
  font-size: 16px;
  font-weight: 700;
  line-height: 1.25;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}
.pay-card--transfer .pay-card-title { color: #8A4A0B; font-size: 18px; }
.pay-card-bottom {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  margin-top: 8px;
  padding-top: 7px;
  border-top: 1px solid rgba(120, 70, 10, 0.12);
}
.pay-card--packet .pay-card-bottom { border-top-color: rgba(255, 255, 255, 0.2); }
.pay-card-sub {
  flex: 1;
  min-width: 0;
  font-size: 10px;
  opacity: 0.82;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.pay-card-act {
  flex: 0 0 auto;
  margin-left: 8px;
  padding: 3px 9px;
  border-radius: calc(var(--radius-md) - 2px);
  font-size: 10px;
  font-weight: 600;
}
.pay-card--transfer .pay-card-act {
  background: rgba(200, 115, 26, 0.14);
  color: #A85A0B;
}
.pay-card--packet .pay-card-act {
  background: rgba(255, 255, 255, 0.24);
  color: #FFF3D6;
}
.pay-card--collect .pay-card-act {
  background: rgba(24, 132, 116, 0.14);
  color: #0E6459;
}
/* 上一条还在飞时的排队态：不吞消息，也不假装已发送 */
.status-queued { color: var(--text-secondary, #8a8f98); font-size: 11px; }
.status-queued-text { margin-left: 3px; }
/* 机器人回复的轻量 Markdown：代码块 / 行内代码 / 列表 */
.inline-code {
  padding: 1px 5px; border-radius: var(--radius-xs); font-size: .92em;
  background: rgba(127,127,127,.16);
}
.bot-code-block {
  display: block; margin: 6px 0; padding: 9px 11px; max-width: 100%;
  overflow-x: auto; white-space: pre-wrap; word-break: break-word;
  border-radius: var(--radius-sm); background: rgba(127,127,127,.12); font-size: 12px;
}
.bot-list-item { display: inline-block; }
</style>
