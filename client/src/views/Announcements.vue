<template>
  <div class="announcements-page">
    <AppNavBar title="公告" :managed-back="true" @back="goBack">
      <template slot="actions">
        <button type="button" class="ann-refresh" :disabled="loading" :aria-label="loading ? '正在刷新公告' : '刷新公告'" @click="loadAnnouncements">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5"></path><path d="M19.4 7A8 8 0 1 0 20 16"></path></svg>
        </button>
      </template>
    </AppNavBar>

    <main class="ann-list scrollbar-thin" ref="listEl" :aria-busy="loading ? 'true' : 'false'" aria-label="公告列表">
    <div class="ann-toolbar">
        <span class="ann-readbar-text" role="status">{{ announcements.length }} 条<template v-if="unreadCount"> · {{ unreadCount }} 条未读</template></span>
      <div class="segmented-control" role="group" aria-label="公告筛选">
        <div class="segment-indicator" :style="indicatorStyle" aria-hidden="true"></div>
        <button v-for="(tab, idx) in tabs" :key="tab.key" type="button" class="segment-btn" :class="{ active: activeFilter === tab.key }" :aria-pressed="activeFilter === tab.key" @click="activeFilter = tab.key; activeIndex = idx" ref="segmentBtns">
          {{ tab.label }}
        </button>
      </div>
      <button v-if="unreadCount > 0" type="button" class="ann-readall-btn" @click="markAllRead">全部已读</button>
      <span v-else-if="announcements.length" class="ann-read-state">全部已读</span>
    </div>
      <div class="ann-list-inner">
        <p v-if="loading && !announcements.length" class="ann-loading" role="status">正在加载公告</p>
        <div v-else-if="loadError" class="ann-load-error" role="alert">
          <p>{{ loadError }}</p>
          <button type="button" class="ann-retry" @click="loadAnnouncements">重新加载</button>
        </div>
        <div v-else-if="filteredAnnouncements.length === 0" class="ann-empty">
          <h2>{{ announcements.length ? '此分类暂无内容' : '暂无公告' }}</h2>
          <p>{{ announcements.length ? '可以切换分类查看其他公告。' : '发布的公告与作业会在这里展示。' }}</p>
        </div>

        <!-- 正文是连续阅读面，活动与全文各用原生按钮，避免整篇文章成为交互容器。 -->
        <article v-for="item in filteredAnnouncements" :key="item.id" class="ann-card" :class="{ pinned: item.pinned, unread: !isRead(item.id) }">
          <header class="ann-card-header">
            <div class="ann-card-meta">
              <span v-if="!isRead(item.id)" class="ann-dot" aria-label="未读"></span>
              <span v-if="item.pinned" class="ann-meta-pin">置顶</span>
              <span>{{ item.type === 'homework' ? '作业' : item.type === 'activity' ? '活动' : '公告' }}</span>
              <span v-if="item.type !== 'activity' && qp(item)">活动</span>
              <span v-if="item.audience === 'users'">定向</span>
              <span v-if="deadlineInfo(item)" class="ann-deadline" :class="deadlineInfo(item).cls">{{ deadlineInfo(item).text }}</span>
              <span class="ann-card-author">{{ item.author_name || '管理员' }}</span>
            </div>
            <time class="ann-card-time" :datetime="item.created_at">{{ formatTime(item.created_at) }}</time>
          </header>
          <div class="ann-card-layout" :class="{ 'ann-card-layout--activity': qpCount(item) === 1 }">
            <div class="ann-card-copy">
              <h2 class="ann-card-title">
                <button type="button" class="ann-title-open" :aria-label="item.type === 'activity' && !item.content ? '进入活动：' + item.title : '查看公告全文：' + item.title" @click="titleAction(item)">{{ item.title }}</button>
              </h2>
              <p v-if="item.content" class="ann-card-content">{{ item.content }}</p>
            </div>
            <button v-if="qpCount(item) === 1" type="button" class="ann-card-cover" :aria-label="'进入活动：' + (qp(item).title || item.title)" @click="openDetail(item)">
              <img v-if="qp(item).banner" class="ann-cover-img" :src="qp(item).banner" :alt="(qp(item).title || item.title) + ' 活动封面'" loading="lazy" />
              <!-- 预览依旧隔离脚本与同源权限，不改变实际活动 URL。 -->
              <iframe v-else class="ann-cover-frame" :src="qp(item).url" :title="(qp(item).title || item.title) + ' 活动预览'" :style="coverFrameStyle(qp(item))" sandbox="allow-scripts" scrolling="no" loading="lazy" tabindex="-1" frameborder="0"></iframe>
            </button>
          </div>
          <!-- 一公告多活动：纵向堆叠，每张封面即入口，角标点题 -->
          <div v-if="qpCount(item) > 1" class="ann-qp-stack">
            <button v-for="p in qpList(item)" :key="p.name" type="button" class="ann-card-cover ann-qp-cover" :aria-label="'进入活动：' + (p.title || p.name)" @click="openQuickpage(p)">
              <img v-if="p.banner" class="ann-cover-img" :src="p.banner" :alt="(p.title || p.name) + ' 活动封面'" loading="lazy" />
              <iframe v-else class="ann-cover-frame" :src="p.url" :title="(p.title || p.name) + ' 活动预览'" :style="coverFrameStyle(p)" sandbox="allow-scripts" scrolling="no" loading="lazy" tabindex="-1" frameborder="0"></iframe>
              <span class="ann-qp-chip">{{ p.title || p.name }}</span>
            </button>
          </div>
          <footer class="ann-card-footer">
            <button v-if="qp(item)" type="button" class="ann-activity-open" @click="openDetail(item)">进入活动页 <span aria-hidden="true">›</span></button>
            <!-- 纯卡片活动（无正文）没有「全文」可读，不摆空按钮 -->
            <button v-if="qp(item) && item.content" type="button" class="ann-card-fulltext" :aria-label="'查看公告全文：' + item.title" @click="openDetailText(item)">阅读公告全文</button>
            <button v-else-if="!qp(item)" type="button" class="ann-card-open" :aria-label="'查看公告全文：' + item.title" @click="openDetailText(item)">阅读全文 <span aria-hidden="true">›</span></button>
          </footer>
        </article>
      </div>
    </main>
  </div>
</template>

<script>
import api from '@/utils/api';
import readState from '@/utils/read-state';
import AppNavBar from '@/components/AppNavBar.vue';

export default {
  name: 'Announcements',
  components: { AppNavBar: AppNavBar },
  data: function() {
    return {
      announcements: [],
      loading: false,
      loadError: '',
      // 快页注册表（Resources/quickpages/index.json）：公告通过 name 引用页面实体
      quickpages: [],
      // 展示缓存依赖真实时钟，活动开始或结束后不必等待其他页面状态变化。
      quickpageNow: Date.now(),
      activeFilter: 'all',
      activeIndex: 0,
      // 触发重算用的版本号：readState 是 localStorage，不是响应式的，
      // 标记已读后必须手动递增让 isRead/unreadCount 重新求值。
      readVersion: 0,
      // 已读回执上报去重：同一公告本会话只上报一次（服务端 PK 也幂等，双保险）
      reportedReads: {},
    };
  },
  computed: {
    // 「活动」栏按需出现：有单发活动的公告才显示第四个 tab（segment 宽度随动）
    tabs: function() {
      var base = [
        { key: 'all', label: '全部' },
        { key: 'notice', label: '公告' },
        { key: 'homework', label: '作业' }
      ];
      for (var i = 0; i < this.announcements.length; i++) {
        if (this.announcements[i] && this.announcements[i].type === 'activity') {
          base.push({ key: 'activity', label: '活动' });
          break;
        }
      }
      return base;
    },
    filteredAnnouncements: function() {
      var self = this;
      if (self.activeFilter === 'all') return self.announcements;
      return self.announcements.filter(function(a) { return a.type === self.activeFilter; });
    },
    // 依赖 readVersion 以建立响应式依赖（见 data 中说明）
    unreadCount: function() {
      this.readVersion;
      return readState.countUnread('announcement', this.announcements, 'id');
    },
    indicatorStyle: function() {
      // 滑动指示器：宽度随 tab 数量走，位移按自身宽度一步一档；
      // activeIndex 钳制防 tab 收缩（如刷新后活动清空）时指示器滑出界
      var n = Math.max(this.tabs.length, 1);
      var idx = Math.min(this.activeIndex, n - 1);
      return {
        width: 'calc(' + (100 / n) + '% - 2px)',
        transform: 'translateX(' + (idx * 100) + '%)'
      };
    },
    // 公告 id → 当前有效的快页实体数组（支持一公告多活动）。公告与注册表
    // 都是异步到达，放 computed 让两边任一更新（含 quickpageNow 走针）都自动重算
    quickpageMap: function() {
      var map = {};
      var self = this;
      var now = this.quickpageNow;
      for (var i = 0; i < self.announcements.length; i++) {
        var a = self.announcements[i];
        if (!a) continue;
        var names = self.annQpNames(a);
        var pages = [];
        for (var j = 0; j < names.length; j++) {
          var p = self.resolveQuickpage(names[j], now);
          if (p) pages.push(p);
        }
        if (pages.length) map[a.id] = pages;
      }
      return map;
    }
  },
  mounted: function() {
    this.loadAnnouncements();
    this.loadQuickpages();
    var self = this;
    this._quickpageClockTick = function() {
      if (!document.hidden && !self._isDestroyed) self.quickpageNow = Date.now();
    };
    this._quickpageClock = setInterval(this._quickpageClockTick, 1000);
    document.addEventListener('visibilitychange', this._quickpageClockTick);
    // 公告实时变更：管理员编辑/撤回公告后，正停在本页的旧收件人也要立刻收敛
    // （否则被移出名单的人会一直看着一份已被撤回的公告，直到自己手动刷新）。
    this._announceRealtimeHandler = function() { self.loadAnnouncements(); };
    window.addEventListener('classintra:announcements-changed', this._announceRealtimeHandler);
  },
  beforeDestroy: function() {
    if (this._quickpageClock) clearInterval(this._quickpageClock);
    if (this._quickpageClockTick) document.removeEventListener('visibilitychange', this._quickpageClockTick);
    if (this._announceRealtimeHandler) window.removeEventListener('classintra:announcements-changed', this._announceRealtimeHandler);
  },
  methods: {
    // 公告是顶层页：返回语义 = 回桌面（模态模型），与 AppShell 保持一致。
    // 不能用 go(-1)：从快页「返回公告」进来时，上一条历史正是那个快页 Browser，
    // go(-1) 会把用户弹回活动页，形成「出现 → 退回快页」的死循环退不出去。
    goBack: function() {
      this.$router.push({ name: 'Desktop' }).catch(function() {});
    },
    // ── 快页（活动页）注册表 ──
    // 清单来自服务端动态发现（班管在资源管控放文件即出现），走 /api 通道；
    // 公告只存 name 引用，横幅/URL/时间窗全部展示时实时查——页面改期改图不用动公告。
    loadQuickpages: function() {
      var self = this;
      api.get('/resources/quickpages').then(function(response) {
        var data = (response.data && response.data.data) || {};
        self.quickpages = Array.isArray(data.pages) ? data.pages : [];
      }).catch(function() {
        self.quickpages = [];
      });
    },
    // 公告的快页引用名单：quickpages JSON 数组优先，回落旧单名列（兼容 v48 存量）
    annQpNames: function(item) {
      if (!item) return [];
      if (item.quickpages) {
        try {
          var arr = JSON.parse(item.quickpages);
          if (Array.isArray(arr) && arr.length) return arr;
        } catch (e) {}
      }
      return item.quickpage ? [item.quickpage] : [];
    },
    qpList: function(item) {
      return (item && this.quickpageMap[item.id]) || [];
    },
    qpCount: function(item) {
      return this.qpList(item).length;
    },
    // 取公告关联的、当前有效的快页：过期/未开始/角色不符 → null，
    // 卡片自动退化为普通公告（时间窗过期 = 入口自动消失）
    resolveQuickpage: function(name, now) {
      if (!name) return null;
      // 展示可传响应式时刻；点击不传时始终读此刻，不能信任上一帧的缓存。
      if (typeof now !== 'number') now = Date.now();
      for (var i = 0; i < this.quickpages.length; i++) {
        var p = this.quickpages[i];
        if (!p || p.name !== name) continue;
        if (p.start && new Date(p.start).getTime() > now) continue;
        if (p.end && new Date(p.end).getTime() < now) continue;
        if (p.roles && p.roles.length) {
          var user = (this.$store.state.auth && this.$store.state.auth.user) || {};
          var myRole = user.role || (user.is_admin ? 'admin' : 'student');
          if (p.roles.indexOf(myRole) === -1) continue;
        }
        return p;
      }
      return null;
    },
    qp: function(item) {
      return this.qpList(item)[0] || null;
    },
    // 封面 iframe 的微缩变换：按注册表 cover_scale（默认 0.7）把页面顶部
    // 缩进固定高度的预览窗。iframe 按原宽渲染（保住移动端布局），再整体缩小
    coverFrameStyle: function(p) {
      if (!p) return null;
      var s = parseFloat(p.cover_scale) || 0.7;
      if (s > 1) s = 1;
      return {
        width: (100 / s) + '%',
        height: (190 / s) + 'px',
        transform: 'scale(' + s + ')',
        transformOrigin: 'top left'
      };
    },
    openQuickpage: function(qp) {
      qp = qp && this.resolveQuickpage(qp.name);
      if (!qp || !qp.url) return;
      // 系统内置浏览器全屏壳：无工具栏、自带返回手势（游戏活动页式入口）。
      // from 标记来源：快页壳据此决定「返回公告」是回退（go(-1)）还是新压一条公告。
      this.$router.push({
        name: 'Browser',
        query: { url: qp.url, fullscreen: '1', noaddr: '1', from: 'announcements' }
      }).catch(function() {});
    },
    loadAnnouncements: function() {
      var self = this;
      self.loading = true;
      self.loadError = '';
      api.get('/assets/announcements').then(function(response) {
        self.loading = false;
        self.announcements = response.data.data || [];
        self.syncActiveFilter();
        // 关键修复：本页此前只读已读状态、从不写入。
        // 用户点进公告中心把内容看完，localStorage 里一条记录都没有，
        // 回到桌面浮窗/超能岛依然判定为「未读」—— 这就是「明明看了还提示」。
        // 现在改为：进入本页即把当前拉取到的公告全部标记为已读
        // （用户已经在公告列表里看到标题与正文摘要，视为已读是合理语义）。
        self.markVisibleAsRead();
      }).catch(function() {
        self.loading = false;
        self.loadError = '暂时无法加载公告，请重试。';
      });
    },
    syncActiveFilter: function() {
      var tabs = this.tabs;
      var index = -1;
      for (var i = 0; i < tabs.length; i++) {
        if (tabs[i].key === this.activeFilter) { index = i; break; }
      }
      // 动态活动分类消失时，筛选值和指示器一起回到全部。
      if (index === -1) { this.activeFilter = 'all'; index = 0; }
      this.activeIndex = index;
    },
    markVisibleAsRead: function() {
      var ids = [];
      for (var i = 0; i < this.announcements.length; i++) {
        if (this.announcements[i] && this.announcements[i].id !== undefined) {
          ids.push(this.announcements[i].id);
        }
      }
      var added = readState.markManyRead('announcement', ids);
      if (added > 0) this.readVersion++;
      // 同步通知其他页面（桌面浮窗/超能岛在别的组件实例里读同一份 storage）
      this.$store.commit('island/READ_STATE_CHANGED');
    },
    markAllRead: function() {
      this.markVisibleAsRead();
    },
    // 点击卡片查看完整公告：列表里的正文是 3 行截断的摘要，
    // 这里把完整正文放进可滚动的弹窗，避免用户「只看到半条公告」。
    // 标题的点击归宿：有正文 → 全文弹窗；纯卡片活动（无正文）→ 直接进活动页
    titleAction: function(item) {
      if (item && item.type === 'activity' && !item.content) {
        this.openDetail(item);
        return;
      }
      this.openDetailText(item);
    },
    openDetail: function(item) {
      if (!item) return;
      // 快页公告：封面就是页面本身，点击即进（游戏活动页原生手感，不加确认步）。
      // 完整正文走 footer 的「全文」，见 openDetailText
      var qp = this.resolveQuickpage(item.quickpage);
      if (qp) {
        this.reportRead(item);
        this.openQuickpage(qp);
        return;
      }
      this.openDetailText(item);
    },
    // 已读回执上报（2026-11-24）：打开全文/进入活动 = 真正读过。
    // 服务端 PK(announcement_id, user_id) 幂等；客户端再挡一层避免重复请求。
    reportRead: function(item) {
      if (!item || !item.id || this.reportedReads[item.id]) return;
      this.reportedReads[item.id] = true;
      api.post('/assets/announcements/' + item.id + '/read').catch(function() {});
    },
    openDetailText: function(item) {
      if (!item) return;
      this.reportRead(item);
      var meta = item.author_name || '管理员';
      if (item.created_at) {
        var d = new Date(item.created_at);
        if (!isNaN(d.getTime())) {
          meta += ' · ' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
        }
      }
      this.$modal.alert({
        title: item.title || '公告',
        // 用 message（纯文本）而非 html：正文按原文渲染，无需转义，也不解析 Markdown。
        message: (item.content || '') + '\n\n—— ' + meta,
        wide: true,
        confirmText: '知道了'
      });
    },
    isRead: function(id) {
      this.readVersion;
      return readState.isRead('announcement', id);
    },
    // 截止时间徽标：引用 quickpageNow 建立秒级依赖（走针驱动倒计时刷新）。
    // <2h 红色紧急、<24h 橙色提醒、过期灰色「已截止」保留可查。
    deadlineInfo: function(item) {
      if (!item || !item.deadline) return null;
      this.quickpageNow;
      var t = new Date(item.deadline);
      if (isNaN(t.getTime())) return null;
      var now = Date.now();
      var p = function(x) { return (x < 10 ? '0' : '') + x; };
      var base = p(t.getMonth() + 1) + '-' + p(t.getDate()) + ' ' + p(t.getHours()) + ':' + p(t.getMinutes());
      if (now > t.getTime()) return { text: '已截止 ' + base, cls: 'ann-dl-past' };
      var left = t.getTime() - now;
      if (left < 2 * 3600000) return { text: '距截止 ' + Math.max(1, Math.round(left / 60000)) + ' 分钟', cls: 'ann-dl-urgent' };
      if (left < 24 * 3600000) return { text: '距截止 ' + Math.round(left / 3600000) + ' 小时', cls: 'ann-dl-soon' };
      return { text: '截止 ' + base, cls: 'ann-dl-normal' };
    },
    formatTime: function(dateStr) {
      if (!dateStr) return '';
      var d = new Date(dateStr);
      var now = new Date();
      var diff = now - d;
      if (diff < 60000) return '刚刚';
      if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
      if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
      if (diff < 604800000) return Math.floor(diff / 86400000) + ' 天前';
      var month = d.getMonth() + 1;
      var day = d.getDate();
      return month + '月' + day + '日';
    }
  }
};
</script>

<style scoped>
.announcements-page { height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; position: relative; background: var(--bg-color); color: var(--text-primary); font-size: 16px; line-height: 26px; }
.ann-readbar-text { margin-left: 12px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); white-space: nowrap; font-variant-numeric: tabular-nums; }
.ann-toolbar { display: flex; align-items: center; justify-content: space-between; flex: 0 0 auto; width: 100%; max-width: 920px; box-sizing: border-box; padding: 8px 24px 16px; margin: 0 auto; }
.segmented-control { display: flex; position: relative; flex: 0 1 312px; min-width: 0; padding: 3px; border-radius: var(--radius-lg); background: var(--ci-sidebar-bg); }
.segment-indicator { position: absolute; top: 3px; bottom: 3px; left: 3px; width: calc(33.333333% - 2px); border-radius: var(--radius-md); background: var(--card-bg); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08); transition: transform var(--duration-fast) var(--ease-standard); }
.segment-btn { position: relative; z-index: 1; flex: 1; min-width: 0; min-height: 44px; padding: 8px 12px; border: 0; border-radius: var(--radius-md); color: var(--ci-secondary-text); background: transparent; font: inherit; font-size: 15px; font-weight: 500; cursor: pointer; transition: transform var(--duration-fast) var(--ease-standard); }
.segment-btn.active { color: var(--text-primary); }
.segment-btn:active { transform: scale(0.97); }
.ann-refresh { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; color: var(--text-primary); background: transparent; cursor: pointer; transition: transform var(--duration-fast) var(--ease-standard); }
.ann-refresh:active { transform: scale(0.94); }
.ann-refresh:disabled { opacity: 0.5; cursor: default; }
.ann-readall-btn, .ann-read-state { flex-shrink: 0; margin-left: 16px; font-size: 13px; line-height: 20px; }
.ann-read-state { color: var(--ci-secondary-text); }
.ann-readall-btn { min-height: 44px; padding: 8px 12px; border: 0; border-radius: var(--radius-pill); background: transparent; color: var(--text-primary); font-size: 15px; cursor: pointer; transition: transform var(--duration-fast) var(--ease-standard); }
.ann-readall-btn:active { transform: scale(0.97); }
.ann-list { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 0 24px 32px; -webkit-overflow-scrolling: touch; overscroll-behavior-y: contain; }
.ann-list-inner { width: 100%; max-width: 872px; margin: 0 auto; }
.ann-loading, .ann-empty, .ann-load-error { padding: 32px 0; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; }
.ann-empty h2 { margin: 0 0 8px; color: var(--text-primary); font-size: 20px; line-height: 28px; font-weight: 600; }
.ann-empty p, .ann-load-error p { margin: 0; }
.ann-load-error { border-bottom: 1px solid var(--ci-divider); }
.ann-card {
  background: transparent;
  border: 0;
  border-bottom: 1px solid var(--ci-divider);
  border-radius: 0;
  padding: 24px 0 20px;
  box-shadow: none;
  min-width: 0;
}
.ann-card:first-child { padding-top: 8px; }
.ann-card-header { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 4px; }
.ann-card-meta { display: flex; flex-wrap: wrap; min-width: 0; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.ann-card-meta > * + * { margin-left: 10px; }
.ann-card-author { overflow-wrap: break-word; }
/* 截止时间徽标：随剩余时间变色（normal 灰 / soon 橙 / urgent 红 / past 灰降透明） */
.ann-deadline { font-variant-numeric: tabular-nums; }
.ann-dl-normal { color: var(--ci-secondary-text); }
.ann-dl-soon { color: #FF9F0A; font-weight: 600; }
.ann-dl-urgent { color: #FA5151; font-weight: 600; }
.ann-dl-past { color: var(--ci-secondary-text); opacity: 0.7; }
.ann-meta-pin { color: var(--text-primary); font-weight: 600; }
.ann-dot { flex: 0 0 7px; height: 7px; align-self: center; border-radius: 50%; background: var(--ci-link-text); }
.ann-card-time { flex-shrink: 0; margin-left: 16px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; font-variant-numeric: tabular-nums; }
.ann-card-layout { min-width: 0; }
.ann-card-layout--activity { display: grid; grid-template-columns: minmax(0, 1fr) 220px; grid-column-gap: 24px; align-items: start; }
.ann-card-copy { min-width: 0; }
.ann-card-title { margin: 0 0 4px; font-size: 20px; line-height: 28px; font-weight: 600; }
.ann-title-open { display: block; min-height: 44px; max-width: 100%; padding: 4px 0; border: 0; background: transparent; color: var(--text-primary); font: inherit; text-align: left; white-space: normal; overflow-wrap: break-word; cursor: pointer; }
.ann-card-content { margin: 0; max-width: 48em; color: var(--text-primary); font-size: 16px; line-height: 26px; white-space: pre-wrap; overflow-wrap: break-word; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.ann-card-cover { position: relative; width: 100%; height: 144px; margin-top: 8px; padding: 0; overflow: hidden; border: 0; border-radius: var(--radius-lg); background: var(--card-bg); cursor: pointer; transition: transform var(--duration-fast) var(--ease-standard); }
.ann-card-cover:active { transform: scale(0.98); }
/* 一公告多活动：纵向堆叠，每张封面即入口，角标点题 */
.ann-qp-stack { display: grid; gap: 12px; margin-top: 12px; }
.ann-qp-cover { position: relative; height: 150px; margin-top: 0; }
.ann-qp-chip { position: absolute; left: 10px; bottom: 10px; max-width: calc(100% - 20px); padding: 4px 12px; border-radius: var(--radius-pill); background: rgba(28, 28, 30, 0.72); color: #fff; font-size: 13px; line-height: 18px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
.ann-cover-img { display: block; width: 100%; height: 100%; object-fit: contain; pointer-events: none; }
.ann-cover-frame { display: block; border: 0; pointer-events: none; background: var(--card-bg); }
.ann-card-footer { display: flex; align-items: center; flex-wrap: wrap; margin-top: 8px; }
.ann-card-footer > * + * { margin-left: 12px; }
.ann-card-open, .ann-card-fulltext, .ann-activity-open, .ann-retry { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 8px 0; box-sizing: border-box; border: 0; border-radius: var(--radius-pill); background: transparent; color: var(--text-primary); font: inherit; font-size: 15px; cursor: pointer; transition: transform var(--duration-fast) var(--ease-standard); }
.ann-card-open > span, .ann-activity-open > span { margin-left: 8px; }
.ann-activity-open { padding: 8px 18px; background: var(--ci-action-fill); color: var(--ci-action-text, #fff); font-weight: 500; }
.ann-retry { margin-top: 12px; padding: 8px 18px; background: var(--ci-action-fill); color: var(--ci-action-text, #fff); }
.ann-card-open:active, .ann-card-fulltext:active, .ann-activity-open:active, .ann-retry:active { transform: scale(0.97); }
.announcements-page button:focus { outline: 2px solid var(--ios27-focus-ring-color, var(--ci-link-text)); outline-offset: 2px; }
@supports selector(:focus-visible) { .announcements-page button:focus:not(:focus-visible) { outline: none; } }
@media (hover: hover) and (pointer: fine) { .ann-readall-btn:hover, .ann-card-open:hover, .ann-card-fulltext:hover { text-decoration: underline; } }
@media (max-width: 620px) {
  .ann-toolbar { padding: 8px 16px 12px; }
  .ann-list { padding: 0 20px 24px; }
  .ann-readall-btn, .ann-read-state { margin-left: 8px; }
  .ann-card-layout--activity { grid-template-columns: minmax(0, 1fr); }
  .ann-card-cover { margin-top: 12px; height: 190px; }
  .ann-card-header { align-items: flex-start; }
  .ann-card-time { margin-left: 8px; }
  .ann-card-title { font-size: 18px; line-height: 26px; }
}
@media (max-height: 420px) { .ann-toolbar { padding-top: 0; padding-bottom: 8px; } .ann-card { padding-top: 16px; } }

/* 横屏平板（真实姿态）：活动封面列加宽，多活动并排成墙 */
@media (orientation: landscape) and (min-width: 900px) {
  .ann-card-layout--activity { grid-template-columns: minmax(0, 1fr) 300px; }
  .ann-card-cover { height: 170px; }
  .ann-qp-stack { grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); }
  .ann-qp-cover { height: 170px; }
}
[data-perf="low"] .announcements-page, [data-no-motion="true"] .announcements-page { --duration-fast: 0s; --duration-normal: 0s; }
@media (prefers-reduced-motion: reduce) { .announcements-page { --duration-fast: 0s; --duration-normal: 0s; } }

.ann-toolbar { min-height: 56px; padding: 4px 52px 12px; flex-wrap: wrap; justify-content: flex-start; }
.ann-toolbar .ann-readbar-text { margin: 0 12px 0 0; }
.ann-toolbar .segmented-control { flex: 1 1 180px; min-width: 0; max-width: 310px; }
.ann-toolbar .ann-readall-btn, .ann-toolbar .ann-read-state { margin-left: auto; }
@media (max-width: 600px) { .ann-toolbar { padding-right: 56px; padding-left: 56px; } }
</style>
