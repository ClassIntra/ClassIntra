<template>
  <div class="fl-overlay" @click.self="$emit('close')">
    <div class="fl-sheet" role="dialog" aria-modal="true" :aria-label="direction === 'followers' ? '粉丝列表' : '关注列表'" @click.stop>
      <div class="fl-header">
        <span class="fl-title">{{ direction === 'followers' ? '粉丝' : '关注' }}</span>
        <span v-if="total" class="fl-count">{{ total }}</span>
        <button class="fl-close" aria-label="关闭关注列表" @click="$emit('close')" title="关闭"><i class="fa-solid fa-xmark"></i></button>
      </div>

      <div class="fl-body scrollbar-thin" ref="body" @scroll="onScroll">
        <div v-if="loading && users.length === 0" class="fl-state">
          <i class="fa-solid fa-spinner fa-spin"></i><span>加载中...</span>
        </div>
        <div v-else-if="error" class="fl-state">
          <i class="fa-solid fa-triangle-exclamation"></i>
          <span>{{ error }}</span>
          <button class="fl-retry" @click="reload">重试</button>
        </div>
        <div v-else-if="users.length === 0" class="fl-state">
          <i class="fa-regular fa-user"></i>
          <span>{{ direction === 'followers' ? '还没有粉丝' : '还没有关注任何人' }}</span>
        </div>
        <template v-else>
          <div
            v-for="u in users"
            :key="u.user_id"
            class="fl-row" role="link" tabindex="0"
            @keydown.enter.self="goProfile(u.user_id)"
            @click="goProfile(u.user_id)"
          >
            <UserAvatar
              :user-id="u.user_id"
              :name="u.net_name"
              :size="44"
              :avatar="{ has_avatar: u.has_avatar, hash: u.avatar_hash, crop: parseCrop(u.avatar_crop) }"
            />
            <div class="fl-info">
              <div class="fl-name">
                {{ u.net_name }}
                <span v-if="u.is_self" class="fl-self">我</span>
              </div>
              <div class="fl-sign">{{ u.signature || '这个人很懒，还没写签名' }}</div>
            </div>
            <button
              v-if="!u.is_self"
              class="fl-btn"
              :class="{ followed: u.is_following, busy: u._busy }"
              :disabled="u._busy"
              :aria-label="(u.is_following ? '取消关注 ' : '关注 ') + u.net_name"
              :aria-pressed="!!u.is_following"
              @click.stop="toggle(u)"
            >
              <i :class="u.is_following ? 'fa-solid fa-check' : 'fa-solid fa-plus'"></i>
              <span>{{ u.is_following ? '已关注' : '关注' }}</span>
            </button>
          </div>
          <div v-if="loadingMore" class="fl-more"><i class="fa-solid fa-spinner fa-spin"></i> 加载中...</div>
          <div v-else-if="!hasMore" class="fl-end">没有更多了</div>
        </template>
      </div>
    </div>
  </div>
</template>

<script>
import api from '@/utils/api';
import UserAvatar from '@/components/UserAvatar.vue';
import { normalizeCrop } from '@/utils/avatar-crop';

// 关注 / 粉丝列表（底部滑出，与全站选图/裁剪同一套弹层语言）
export default {
  name: 'FollowListSheet',
  components: { UserAvatar: UserAvatar },
  props: {
    userId: { type: [String, Number], required: true },
    // 'followers' | 'following'
    direction: { type: String, default: 'followers' }
  },
  data: function() {
    return {
      users: [],
      total: 0,
      page: 1,
      hasMore: false,
      loading: true,
      loadingMore: false,
      error: ''
    };
  },
  watch: {
    direction: function() { this.reload(); },
    userId: function() { this.reload(); }
  },
  mounted: function() {
    this.reload();
  },
  methods: {
    parseCrop: function(raw) {
      if (!raw) return { zoom: 1, ox: 0, oy: 0 };
      try { return normalizeCrop(JSON.parse(raw)); } catch (e) { return { zoom: 1, ox: 0, oy: 0 }; }
    },
    reload: function() {
      this.users = [];
      this.total = 0;
      this.page = 1;
      this.hasMore = false;
      this.error = '';
      this.fetch(true);
    },
    fetch: function(reset) {
      var self = this;
      if (self.loadingMore) return;
      if (reset) self.loading = true; else self.loadingMore = true;
      var endpoint = '/user/follow/' + self.userId + '/' + (self.direction === 'followers' ? 'followers' : 'following');
      api.get(endpoint, { params: { page: self.page } }).then(function(res) {
        var data = (res.data && res.data.data) || {};
        var list = (data.users || []).map(function(u) {
          u._busy = false;
          return u;
        });
        self.users = reset ? list : self.users.concat(list);
        self.total = data.total || 0;
        self.hasMore = !!data.has_more;
      }).catch(function(err) {
        var body = err.response && err.response.data;
        self.error = (body && body.message) || '加载失败，请稍后重试';
      }).then(function() {
        self.loading = false;
        self.loadingMore = false;
      });
    },
    onScroll: function(e) {
      var el = e.target;
      if (!this.hasMore || this.loadingMore) return;
      // 距底部不足 120px 就预取下一页
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) {
        this.page += 1;
        this.fetch(false);
      }
    },
    toggle: function(u) {
      var self = this;
      if (u._busy) return;
      u._busy = true;
      var was = u.is_following;
      var req = was
        ? api.delete('/user/follow/' + u.user_id)
        : api.post('/user/follow/' + u.user_id);
      req.then(function() {
        u.is_following = !was;
        self.$emit('changed', { user_id: u.user_id, following: !was });
      }).catch(function(err) {
        var body = err.response && err.response.data;
        self.$store.commit('toast/SHOW_TOAST', { message: (body && body.message) || '操作失败', type: 'error' });
      }).then(function() {
        u._busy = false;
      });
    },
    goProfile: function(uid) {
      this.$emit('close');
      this.$router.push('/profile/' + uid);
    }
  }
};
</script>

<style scoped>
.fl-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  background: rgba(0, 0, 0, 0.4);
  z-index: 10002;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  box-sizing: border-box;
}

.fl-sheet {
  width: 100%;
  max-width: 560px;
  max-height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--card-bg);
  border-radius: var(--ci-radius-panel);
  animation: flSlideUp var(--duration-normal) var(--ease-decelerate);
  overflow: hidden;
  border: 1px solid var(--ci-divider);
  font-size: 16px;
  line-height: 24px;
}

@keyframes flSlideUp {
  from { transform: translateY(24px); }
  to { transform: translateY(0); }
}

.fl-header {
  display: flex;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border-color);
  flex-shrink: 0;
  border-color: var(--ci-divider);
}

.fl-header > * + * {
  margin-left: 8px;
}

.fl-title {
  flex: 1;
  text-align: left;
  font-size: 22px;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 28px;
}

.fl-count {
  flex-shrink: 0;
  font-size: 13px;
  color: var(--ci-secondary-text);
  margin-right: 4px;
  line-height: 20px;
}

.fl-close {
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: var(--ci-radius-control);
  background: var(--ci-sidebar-bg);
  color: var(--ci-secondary-text);
  font-size: 15px;
  cursor: pointer;
}
.fl-close:hover { background: var(--primary-lighter); color: var(--text-primary); }

.fl-body {
  flex: 1;
  overflow-y: auto;
  min-height: 0;
  padding: 6px 0 12px;
}

.fl-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 44px 20px;
  color: var(--ci-secondary-text);
  font-size: 15px;
  text-align: center;
  line-height: 24px;
}

.fl-state > * + * {
  margin-top: 10px;
}
.fl-state i { font-size: 24px; }

.fl-retry {
  margin-top: 4px;
  min-height: 44px;
  padding: 0 16px;
  border: 0.5px solid var(--separator-color);
  border-radius: var(--ci-radius-control);
  background: transparent;
  color: var(--ci-link-text);
  font-size: 15px;
  cursor: pointer;
}

.fl-row {
  display: flex;
  align-items: center;
  padding: 12px 16px;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard);
  min-height: 68px;
}

.fl-row > * + * {
  margin-left: 12px;
}
.fl-row:hover { background: var(--primary-lighter); }

.fl-info { flex: 1; min-width: 0; }

.fl-name {
  display: flex;
  align-items: center;
  font-size: 16px;
  font-weight: var(--font-weight-medium);
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 24px;
}

.fl-name > * + * {
  margin-left: 6px;
}

.fl-self {
  padding: 0 5px;
  border-radius: var(--radius-xs, 4px);
  background: var(--primary-lighter);
  color: var(--ci-link-text);
  font-size: 13px;
  font-weight: var(--font-weight-regular, 400);
  line-height: 20px;
}

.fl-sign {
  margin-top: 2px;
  font-size: 13px;
  color: var(--ci-secondary-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 20px;
}

.fl-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 8px 12px;
  border: 0.5px solid var(--primary-color);
  border-radius: var(--radius-pill, 999px);
  background: var(--ci-action-fill);
  color: #fff;
  font-size: 15px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  transition: opacity var(--duration-fast) var(--ease-standard);
  line-height: 24px;
}

.fl-btn > * + * {
  margin-left: 5px;
}
.fl-btn.followed {
  background: transparent;
  border-color: var(--ci-divider);
  color: var(--ci-secondary-text);
}
.fl-btn.busy { opacity: 0.55; cursor: default; }

.fl-more, .fl-end {
  padding: 14px 20px 6px;
  text-align: center;
  font-size: 13px;
  color: var(--ci-secondary-text);
  line-height: 20px;
}

[data-perf="low"] .fl-sheet, [data-no-motion="true"] .fl-sheet { animation: none; }

@media (prefers-reduced-motion: reduce) { .fl-sheet { animation: none; } }

.fl-sheet button:focus, .fl-sheet [role="button"]:focus, .fl-sheet input:focus, .fl-sheet textarea:focus, .fl-sheet a:focus { outline: 2px solid var(--ci-link-text, #0057b8); outline-offset: 2px; }

[data-perf="low"] .fl-sheet, [data-no-motion="true"] .fl-sheet { --duration-fast: 0s; --duration-normal: 0s; }

@media (prefers-reduced-motion: reduce) { .fl-sheet { --duration-fast: 0s; --duration-normal: 0s; }  }
</style>
