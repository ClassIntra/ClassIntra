<template>
  <div class="community-page">
    <AppNavBar title="社区" />
    <div class="community-body">
      <nav class="community-sidebar" aria-label="社区导航">
        <!-- 导航带放主操作：发帖（不再用“浏览”这类说明文字占位） -->
        <button type="button" class="community-quick" @click="openCreatePost"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i><span>发帖</span></button>
        <div class="sidebar-menu">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            class="sidebar-menu-item"
            :class="{ active: activeTab === tab.key }"
            :aria-current="activeTab === tab.key ? 'page' : null"
            @click="switchTab(tab.key)"
           :aria-pressed="activeTab === tab.key">
            <i :class="tab.icon"></i>
            <span>{{ tab.label }}</span>
          </button>
        </div>
      </nav>

      <div class="community-content">
        <!-- 班级集市：独立组件，社区本体不再膨胀 -->
        <div v-if="activeTab === 'market'" class="content-panel market-panel">
          <MarketStreet />
        </div>

        <!-- 论坛 -->
        <div v-if="activeTab === 'forum'" class="content-panel forum-panel">
          <div class="content-header forum-toolbar" role="toolbar" aria-label="论坛工具">
            <div class="header-actions">
              <div v-optical-glass class="search-box">
                <i class="fa-solid fa-magnifying-glass"></i>
                <input
                  class="search-input"
                  v-model="searchKeyword"
                  placeholder="搜索帖子..." aria-label="搜索帖子"
                  @keyup.enter="doSearch"
                  @input="onSearchInput"
                />
                <button v-if="searchKeyword" class="search-clear" @click="clearSearch" aria-label="清除搜索">
                  <i class="fa-solid fa-xmark"></i>
                </button>
              </div>
              <div v-optical-glass class="forum-sort">
              <select class="sort-select" :value="sortMode" @change="changeSort($event.target.value)" aria-label="帖子排序">
                <option value="latest">最新发布</option>
                <option value="hot">最热帖子</option>
                <option value="featured">精选帖子</option>
              </select>
              </div>
              <div v-floating-controls class="view-switch" role="group" aria-label="帖子视图">
                <button class="view-switch-btn" :class="{ active: forumView === 'waterfall' }" :aria-pressed="forumView === 'waterfall' ? 'true' : 'false'" @click="setForumView('waterfall')" title="瀑布流视图" aria-label="切换到瀑布流视图"><i class="fa-solid fa-table-cells-large"></i></button>
                <button class="view-switch-btn" :class="{ active: forumView === 'list' }" :aria-pressed="forumView === 'list' ? 'true' : 'false'" @click="setForumView('list')" title="列表视图" aria-label="切换到列表视图"><i class="fa-solid fa-list"></i></button>
              </div>
            </div>
          </div>
          <!-- 标签过滤 -->
          <div v-if="tagList && tagList.length > 0" class="tag-filter-bar">
            <button
              class="tag-filter-chip"
              :class="{ active: !selectedTag }"
              @click="selectTag('')"
             :aria-pressed="!selectedTag">全部</button>
            <button
              v-for="tag in tagList || []"
              :key="tag"
              class="tag-filter-chip"
              :class="{ active: selectedTag === tag }"
              @click="selectTag(tag)"
             :aria-pressed="selectedTag === tag">{{ tag }}</button>
          </div>
          <!-- 下拉刷新指示器 -->
          <div class="pull-refresh-indicator" :style="{ opacity: Math.min(pullRefreshY / 60, 1) }">
            <i :class="isRefreshing ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-arrow-down'"></i>
            <span>{{ isRefreshing ? '刷新中...' : '下拉刷新' }}</span>
          </div>
          <div
            class="content-list scrollbar-thin"
            :style="pullRefreshStyle"
            @scroll="onPostsScroll"
            @touchstart="onPullStart"
            @touchmove="onPullMove"
            @touchend="onPullEnd"
          >
            <!-- 骨架屏加载 -->
            <div v-if="loading && displayPosts.length === 0" class="skeleton-list" role="status" aria-label="加载帖子中" aria-busy="true">
              <div v-for="i in 5" :key="'sk'+i" class="skeleton-item">
                <div class="skeleton-avatar"></div>
                <div class="skeleton-lines">
                  <div class="skeleton-line" style="width:40%"></div>
                  <div class="skeleton-line" style="width:80%"></div>
                  <div class="skeleton-line" style="width:60%"></div>
                </div>
              </div>
            </div>
            <div class="waterfall-grid" :class="forumView === 'list' ? 'view-list' : 'view-waterfall'"><div class="waterfall-col" v-for="(colArr, wi) in waterfallColumns" :key="'wc' + wi">
            <div
              v-for="(post, pi) in colArr"
              :key="post.id"
              class="list-item post-item feed-post"
              :class="{ active: currentPostId === post.id, 'has-cover': !!postCover(post) }"
              role="button" tabindex="0" :aria-label="post.title || getPostPreview(post.content) || '查看帖子'"
              @keydown.enter.self="selectPost(post)" @keydown.space.self.prevent="selectPost(post)"
              @click="selectPost(post)"
            >
              <!-- 只展示帖子自己的图片；纯文字直接阅读，不生成伪封面。 -->
              <div class="post-cover-frame" v-if="postCover(post)">
              <img
                class="post-cover post-cover-loading"
                :src="postCover(post)"
                :loading="pi === 0 ? 'eager' : 'lazy'"
                decoding="async"
                :data-seed="post.id || post.user_id"
                alt=""
                @load="$event.target.parentElement.classList.remove('cover-unavailable')"
                @error="$event.target.parentElement.classList.add('cover-unavailable')"
              />
                <span class="cover-unavailable-label"><i class="fa-regular fa-image" aria-hidden="true"></i> 图片暂不可用</span>
              </div>
              <div class="post-info">
                <div class="post-byline">
                  <UserAvatar
                    :userId="post.user_id"
                    :name="post.is_anonymous ? '' : (post.net_name || '')"
                    :isAnonymous="!!post.is_anonymous"
                    :size="44"
                    @click.stop="!post.is_anonymous && showUserProfile(post.user_id)"
                  />
                  <div class="post-identity">
                <div class="post-meta">
                  <span class="post-author">{{ post.is_anonymous && canViewAnonymous ? post.admin_net_name : (post.is_anonymous ? '匿名用户' : (post.net_name || '未知用户')) }}</span>
                  <span v-if="!post.is_anonymous && userLevels[post.user_id] && userLevels[post.user_id].role === 'admin'" class="admin-badge-sm">管理</span>
                  <span v-if="post.is_anonymous && canViewAnonymous && post.admin_net_name" class="admin-anonymous-badge">匿名</span>
                  <span v-if="post.relayed_from" class="cc-badge">CC</span>
                  <img v-if="!post.is_anonymous && userLevels[post.user_id] && userLevels[post.user_id].show_level_community" :src="'/resources/public/level/Lv' + userLevels[post.user_id].level + '.svg'" class="level-icon level-icon-sm" />
                  <span v-if="post.type === 'food'" class="post-type-badge food">美食</span>
              <span v-if="post.type === 'hot'" class="post-type-badge hot">热事</span>
              <span v-if="post.type === 'poll'" class="post-type-badge poll">投票</span>
              <span v-if="post.type === 'survey'" class="post-type-badge survey">问卷</span>
                </div>
                    <span class="post-time">{{ formatTime(post.created_at) }}</span>
                  </div>
                </div>
                <h3 v-if="post.title" class="post-title">{{ post.title }}</h3>
                <span v-if="post.featured" class="featured-badge"><i class="fa-solid fa-star"></i> 精选</span>
                <div v-if="post.type === 'poll'" class="post-poll">
                  <div v-for="(opt, idx) in getPollOptions(post)" :key="idx" class="poll-option" :class="{ voted: hasVoted(post), selected: getUserVote(post) && getUserVote(post).indexOf(idx) > -1, 'multi-selected': !hasVoted(post) && isPollMultiple(post) && getPollSelections(post).indexOf(idx) > -1, 'single-selected': !hasVoted(post) && !isPollMultiple(post) && pollSingleSelections[String(post.id)] === idx }" @click.stop="votePoll(post, idx)" role="button" :tabindex="hasVoted(post) ? -1 : 0" :aria-disabled="hasVoted(post)" @keydown.enter.stop.prevent="votePoll(post, idx)" @keydown.space.stop.prevent="votePoll(post, idx)">
                    <div class="poll-option-bar" :class="{ 'bar-leading': hasVoted(post) && getPollPercent(post, idx) === Math.max.apply(null, getPollOptions(post).map(function(_, i) { return getPollPercent(post, i); })) && getPollPercent(post, idx) > 0 }" :style="{ width: (hasVoted(post) ? getPollPercent(post, idx) : 0) + '%' }"></div>
                    <span class="poll-option-check" v-if="!hasVoted(post) && isPollMultiple(post)"><i :class="getPollSelections(post).indexOf(idx) > -1 ? 'fa-solid fa-square-check' : 'fa-regular fa-square'"></i></span>
                    <span class="poll-option-check" v-if="!hasVoted(post) && !isPollMultiple(post)"><i :class="pollSingleSelections[String(post.id)] === idx ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'"></i></span>
                    <span class="poll-option-text">{{ opt }}</span>
                    <span v-if="hasVoted(post)" class="poll-option-pct">{{ getPollPercent(post, idx) }}%<small class="poll-option-count">({{ getPollVoteCount(post, idx) }}票)</small></span>
                  </div>
                  <div class="poll-meta">
                    <span>{{ getPollTotal(post) }} 人参与投票</span>
                    <span v-if="isPollMultiple(post) && !hasVoted(post)" class="poll-multi-hint">（可多选，最多{{ getPollMaxChoices(post) }}项）</span>
                    <button v-if="isPostOwner(post) && getPollTotal(post) > 0" class="poll-view-results-btn" @click.stop="viewResults(post)"><i class="fa-solid fa-chart-bar"></i> 查看结果</button>
                  </div>
                  <button v-if="isPollMultiple(post) && !hasVoted(post) && getPollSelections(post).length > 0" class="btn-primary poll-submit-btn" @click.stop="submitPollVote(post)">确认投票</button>
                  <button v-if="!isPollMultiple(post) && !hasVoted(post) && pollSingleSelections[String(post.id)] !== undefined && pollSingleSelections[String(post.id)] !== null" class="btn-primary poll-submit-btn" @click.stop="submitSinglePollVote(post)">确认投票</button>
                </div>
                <div v-else-if="post.type === 'survey'" class="post-survey">
                  <div v-for="(q, qIdx) in getSurveyQuestions(post)" :key="qIdx" class="survey-q-preview">
                    <div class="survey-q-title">{{ qIdx + 1 }}. {{ q.question }} <span class="survey-q-type-tag">{{ q.type === 'text' ? '文本' : (q.type === 'single' ? '单选' : '多选') }}</span></div>
                    <div v-if="q.type === 'text'" class="survey-q-text-area">
                      <div v-if="hasVoted(post)" class="survey-voted-text">{{ getUserSurveyAnswer(post, qIdx) || '未回答' }}</div>
                      <textarea v-else class="survey-text-input" placeholder="输入你的回答..." @input="updateSurveyText(post, qIdx, $event.target.value)" rows="2" aria-label="输入你的回答..."></textarea>
                    </div>
                    <div v-else class="survey-q-options-interactive">
                      <div v-for="(opt, oIdx) in (q.options || [])" :key="oIdx" class="survey-opt-item" :class="{ selected: hasVoted(post) ? (Array.isArray(getUserSurveyAnswer(post, qIdx)) ? getUserSurveyAnswer(post, qIdx).indexOf(oIdx) > -1 : getUserSurveyAnswer(post, qIdx) === oIdx) : isSurveyOptionSelected(post, qIdx, oIdx) }" @click.stop="!hasVoted(post) && selectSurveyOption(post, qIdx, oIdx)" role="button" :tabindex="hasVoted(post) ? -1 : 0" :aria-disabled="hasVoted(post)" @keydown.enter.stop.prevent="!hasVoted(post) && selectSurveyOption(post, qIdx, oIdx)" @keydown.space.stop.prevent="!hasVoted(post) && selectSurveyOption(post, qIdx, oIdx)">
                        <span class="survey-opt-check">
                          <i v-if="q.type === 'multiple'" :class="isSurveyOptionSelected(post, qIdx, oIdx) || (hasVoted(post) && Array.isArray(getUserSurveyAnswer(post, qIdx)) && getUserSurveyAnswer(post, qIdx).indexOf(oIdx) > -1) ? 'fa-solid fa-square-check' : 'fa-regular fa-square'"></i>
                          <i v-else :class="isSurveyOptionSelected(post, qIdx, oIdx) || (hasVoted(post) && getUserSurveyAnswer(post, qIdx) === oIdx) ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'"></i>
                        </span>
                        <span class="survey-opt-text">{{ opt }}</span>
                      </div>
                    </div>
                  </div>
                  <div class="poll-meta">
                    <span>{{ getSurveyTotal(post) }} 人参与</span>
                    <button v-if="isPostOwner(post) && getSurveyTotal(post) > 0" class="poll-view-results-btn" @click.stop="viewResults(post)"><i class="fa-solid fa-clipboard-list"></i> 查看结果</button>
                  </div>
                  <button v-if="!hasVoted(post)" class="btn-primary poll-submit-btn" @click.stop="submitSurveyVote(post)">提交问卷</button>
                </div>
                <div v-else class="post-preview">{{ getPostPreview(post.content) }}</div>
                <div v-if="getPlaylistShare(post)" class="playlist-share-card" @click.stop="openPlaylistFromPost(post)">
                  <div class="playlist-share-icon"><i class="fa-solid fa-music"></i></div>
                  <div class="playlist-share-info">
                    <div class="playlist-share-name">{{ getPlaylistShare(post).playlist_name || '歌单' }}</div>
                    <div class="playlist-share-meta">{{ getPlaylistShare(post).song_count || 0 }} 首歌曲</div>
                  </div>
                  <i class="fa-solid fa-chevron-right playlist-share-arrow"></i>
                </div>
                <div class="post-tags" v-if="post.tags && post.tags.length > 0">
                  <button v-for="tag in post.tags" :key="tag" class="tag-badge" @click.stop="selectTag(tag)" type="button">{{ tag }}</button>
                </div>
                <div class="post-stats">
                  <span class="stat-item" :class="{ liked: post.liked }">
                    <i :class="post.liked ? 'fa-solid fa-heart' : 'fa-regular fa-heart'"></i> {{ post.like_count || 0 }}
                  </span>
                  <span class="stat-item"><i class="fa-regular fa-comment"></i> {{ post.comment_count || 0 }}</span>
                  <button class="stat-item stat-share" @click.stop="forwardToChat(post)" title="转发到聊天" aria-label="转发到聊天">
                    <i class="fa-solid fa-share"></i>{{ post.share_count || 0 }}
                  </button>
                </div>
              </div>
            </div>
            </div></div>
            <div v-if="displayPosts.length === 0 && !loading" class="empty-state">
              <div class="empty-illustration">
                <i :class="sortMode === 'featured' ? 'fa-regular fa-star' : 'fa-regular fa-comments'"></i>
              </div>
              <p class="empty-title">{{ sortMode === 'featured' ? '暂无精选帖子' : (searchKeyword ? '没有找到相关帖子' : '暂无帖子') }}</p>
              <p class="empty-desc">{{ sortMode === 'featured' ? '优质帖子将被管理员设为精选' : (searchKeyword ? '试试其他关键词吧' : '快来发第一条帖子吧') }}</p>
              <button v-if="sortMode !== 'featured' && !searchKeyword" class="btn-primary" @click="openCreatePost">
                <i class="fa-solid fa-pen-to-square"></i> 发第一条帖子
              </button>
            </div>
            <div v-if="loading && displayPosts.length > 0" class="skeleton-list" aria-busy="true" aria-label="加载中">
              <div v-for="i in 2" :key="'sk-more' + i" class="skeleton-item">
                <div class="skeleton-avatar"></div>
                <div class="skeleton-lines">
                  <div class="skeleton-line" style="width:40%"></div>
                  <div class="skeleton-line" style="width:80%"></div>
                  <div class="skeleton-line" style="width:60%"></div>
                </div>
              </div>
            </div>
            <div v-if="postsLoadingMore" class="loading-more-indicator">
              <div class="spinner-small"></div>
            </div>
            <div v-if="!postsHasMore && (posts && posts.length > 0)" class="no-more-posts">没有更多帖子了</div>
          </div>
        </div>

        <!-- 美食榜 -->
        <div v-if="activeTab === 'food'" class="content-panel">
          <div class="content-header">
            <h2 class="content-title"><i class="fa-solid fa-utensils" style="color:var(--accent-community);margin-right:8px"></i>美食榜</h2>
            <button class="btn-primary btn-create" @click="showCreateFood = true">
              <i class="fa-solid fa-plus"></i> 推荐
            </button>
          </div>
          <div class="content-list scrollbar-thin">
            <div
              v-for="(item, index) in foodRanking"
              :key="item.id"
              class="list-item ranking-item" role="button" tabindex="0" @keydown.enter.self="selectRankingPost(item)" @keydown.space.self.prevent="selectRankingPost(item)"
              @click="selectRankingPost(item)"
            >
              <div class="ranking-number" :class="'rank-' + (index + 1)">{{ index + 1 }}</div>
              <div class="ranking-info">
                <div class="ranking-title">{{ item.dish_name }}</div>
                <div class="ranking-sub">
                  <span v-if="item.canteen"><i class="fa-solid fa-store"></i> {{ item.canteen }}</span>
                  <span v-if="item.window"> · {{ item.window }}</span>
                </div>
                <div class="ranking-author" v-if="!item.is_anonymous || canViewAnonymous">
                  <i class="fa-regular fa-user"></i> {{ item.is_anonymous && canViewAnonymous ? (item.admin_net_name || '未知用户') : (item.net_name || '未知用户') }}
                  <span v-if="item.is_anonymous && canViewAnonymous && item.admin_net_name" class="admin-anonymous-badge">匿名</span>
                </div>
              </div>
              <div class="ranking-actions">
                <button class="btn-like" :class="{ liked: item.liked }" @click.stop="likeRanking('food', item)">
                  <i :class="item.liked ? 'fa-solid fa-heart' : 'fa-regular fa-heart'"></i>
                  <span class="like-count">{{ item.like_count || 0 }}</span>
                </button>
                <button class="btn-forward-sm" @click.stop="forwardToChat(item)" title="转发" aria-label="转发">
                  <i class="fa-solid fa-share"></i>
                </button>
              </div>
            </div>
            <div v-if="foodLoading" class="skeleton-list" aria-busy="true" aria-label="加载中">
              <div v-for="i in 4" :key="'sk-food' + i" class="skeleton-item">
                <div class="skeleton-rank"></div>
                <div class="skeleton-lines">
                  <div class="skeleton-line" style="width:55%"></div>
                  <div class="skeleton-line" style="width:35%"></div>
                </div>
              </div>
            </div>
            <div v-else-if="foodRanking.length === 0" class="empty-state">
              <div class="empty-illustration">
                <i class="fa-solid fa-bowl-food"></i>
              </div>
              <p class="empty-title">暂无美食推荐</p>
              <p class="empty-desc">快来推荐第一道菜吧</p>
              <button class="btn-primary" @click="showCreateFood = true">
                <i class="fa-solid fa-plus"></i> 推荐美食
              </button>
            </div>
          </div>
        </div>

        <!-- 热事榜 -->
        <div v-if="activeTab === 'hot'" class="content-panel">
          <div class="content-header">
            <h2 class="content-title"><i class="fa-solid fa-fire" style="color:var(--danger-color);margin-right:8px"></i>热事榜</h2>
            <button class="btn-primary btn-create" @click="showCreateHot = true">
              <i class="fa-solid fa-plus"></i> 爆料
            </button>
          </div>
          <div class="content-list scrollbar-thin">
            <div
              v-for="(item, index) in hotRanking"
              :key="item.id"
              class="list-item ranking-item hot-item" role="button" tabindex="0" @keydown.enter.self="selectRankingPost(item)" @keydown.space.self.prevent="selectRankingPost(item)"
              @click="selectRankingPost(item)"
            >
              <div class="ranking-number" :class="'rank-' + (index + 1)">{{ index + 1 }}</div>
              <div class="ranking-info">
                <div class="ranking-title">{{ item.title }}</div>
                <div class="ranking-sub">{{ (item.detail || '').substring(0, 50) }}</div>
                <div class="ranking-meta">
                  <span v-if="item.location" class="ranking-location"><i class="fa-solid fa-location-dot"></i> {{ item.location }}</span>
                  <span v-if="!item.is_anonymous || canViewAnonymous" class="ranking-author"><i class="fa-regular fa-user"></i> {{ item.is_anonymous && canViewAnonymous ? (item.admin_net_name || '未知用户') : (item.net_name || '未知用户') }}<span v-if="item.is_anonymous && canViewAnonymous && item.admin_net_name" class="admin-anonymous-badge">匿名</span></span>
                </div>
              </div>
              <div class="ranking-actions">
                <button class="btn-like" :class="{ liked: item.liked }" @click.stop="likeRanking('hot', item)">
                  <i :class="item.liked ? 'fa-solid fa-heart' : 'fa-regular fa-heart'"></i>
                  <span class="like-count">{{ item.like_count || 0 }}</span>
                </button>
                <button class="btn-forward-sm" @click.stop="forwardToChat(item)" title="转发" aria-label="转发">
                  <i class="fa-solid fa-share"></i>
                </button>
              </div>
            </div>
            <div v-if="hotLoading" class="skeleton-list" aria-busy="true" aria-label="加载中">
              <div v-for="i in 4" :key="'sk-hot' + i" class="skeleton-item">
                <div class="skeleton-rank"></div>
                <div class="skeleton-lines">
                  <div class="skeleton-line" style="width:55%"></div>
                  <div class="skeleton-line" style="width:35%"></div>
                </div>
              </div>
            </div>
            <div v-else-if="hotRanking.length === 0" class="empty-state">
              <div class="empty-illustration">
                <i class="fa-solid fa-fire-flame-curved"></i>
              </div>
              <p class="empty-title">暂无热事爆料</p>
              <p class="empty-desc">快来爆料第一条热事吧</p>
              <button class="btn-primary" @click="showCreateHot = true">
                <i class="fa-solid fa-plus"></i> 爆料热事
              </button>
            </div>
          </div>
        </div>

        <!-- 我的 -->
        <div v-if="activeTab === 'mine'" class="content-panel mine-panel ci-skin-scope">
          <div class="content-header">
            <h2 class="content-title">个人中心</h2>
          </div>
          <div class="mine-body scrollbar-thin">

            <!-- ══ 名片：封面 + 头像 + 身份 + 统计 ══
                 与 /profile/:id 用同一套令牌（--pf-*）与同一张默认封面渐变，
                 所以「我的」页和自己主页看起来是同一个人的两扇门，不是两套设计。 -->
            <section class="mine-hero" v-if="overviewLoaded">
              <div class="mine-cover">
                <img
                  v-if="myCover.has_cover && !myCoverFailed"
                  :src="myCover.url"
                  class="mine-cover-img"
                  :class="{ 'is-loaded': myCoverLoaded }"
                  alt=""
                  draggable="false"
                  decoding="async"
                  @load="onMineCoverLoad"
                  @error="onMineCoverError"
                />
                <!-- 没设封面 / 加载中 / 加载失败：都垫一层确定性渐变，
                     弱网下不再是一块纯色干等 -->
                <div v-if="!myCover.has_cover || myCoverFailed || !myCoverLoaded" class="mine-cover-fallback" :style="{ backgroundImage: myCoverGradient }"></div>
                <span class="mine-cover-glow"></span>
                <button class="mine-cover-edit" title="更换封面" aria-label="更换封面" @click="goEditProfile">
                  <i class="fa-solid fa-camera"></i>
                </button>
              </div>

              <div class="mine-hero-body">
                <div class="mine-avatar" title="进入我的主页" @click="goMyProfile">
                  <UserAvatar :user-id="myUserId" :name="myName" :size="84" :avatar="myAvatar" />
                </div>

                <div class="mine-hero-top">
                  <div class="mine-identity">
                    <div class="mine-name-row">
                      <span class="mine-name">{{ myName || '未登录' }}</span>
                      <img v-if="myLevelIconUrl" :src="myLevelIconUrl" class="mine-level" alt="" />
                      <span v-if="isAdminUser" class="mine-badge">管理</span>
                      <span v-if="myOfficerTitle" class="mine-badge mine-badge--officer">{{ myOfficerTitle }}</span>
                    </div>
                    <div class="mine-sub">
                      {{ myUserId }}<template v-if="myShowRealName && currentUser && currentUser.real_name"> · {{ currentUser.real_name }}</template>
                    </div>
                    <div class="mine-signature" :class="{ 'mine-signature--empty': !(profile && profile.signature) }">
                      {{ (profile && profile.signature) || '还没有签名，去编辑资料写一句吧' }}
                    </div>
                  </div>
                  <div class="mine-actions">
                    <button class="mine-btn" @click="goMyProfile">
                      <i class="fa-regular fa-address-card"></i><span>我的主页</span>
                    </button>
                    <button class="mine-btn mine-btn--primary" @click="goEditProfile">
                      <i class="fa-solid fa-pen"></i><span>编辑资料</span>
                    </button>
                  </div>
                </div>

                <div class="mine-stats">
                  <div class="mine-stat">
                    <span class="mine-stat-v">{{ myStats.post_count || 0 }}</span>
                    <span class="mine-stat-l">帖子</span>
                  </div>
                  <div class="mine-stat">
                    <span class="mine-stat-v">{{ myStats.like_count || 0 }}</span>
                    <span class="mine-stat-l">获赞</span>
                  </div>
                  <button class="mine-stat mine-stat--link" @click="openFollowSheet('following')">
                    <span class="mine-stat-v">{{ myFollow.following_count || 0 }}</span>
                    <span class="mine-stat-l">关注<i class="fa-solid fa-chevron-right mine-stat-arrow"></i></span>
                  </button>
                  <button class="mine-stat mine-stat--link" @click="openFollowSheet('followers')">
                    <span class="mine-stat-v">{{ myFollow.followers || 0 }}</span>
                    <span class="mine-stat-l">粉丝<i class="fa-solid fa-chevron-right mine-stat-arrow"></i></span>
                  </button>
                </div>
              </div>
            </section>

            <!-- 骨架：形状与真实名片一致，避免"先看到 0 再跳到真值" -->
            <section class="mine-hero mine-hero--sk" v-else-if="overviewLoading">
              <div class="mine-cover mine-sk-block"></div>
              <div class="mine-hero-body">
                <div class="mine-avatar mine-avatar--sk"></div>
                <div class="mine-sk-line" style="width: 132px; height: 16px; margin-top: 4px;"></div>
                <div class="mine-sk-line" style="width: 76px; height: 11px; margin-top: 8px;"></div>
                <div class="mine-sk-line" style="width: 58%; height: 12px; margin-top: 10px;"></div>
                <div class="mine-stats mine-sk-stats">
                  <span v-for="i in 4" :key="'sks' + i" class="mine-sk-stat"></span>
                </div>
              </div>
            </section>

            <!-- 真的拉不到（不是"没有数据"）：给重试，不显示一排 0 -->
            <section class="mine-hero mine-hero--error" v-else>
              <i class="fa-solid fa-cloud-arrow-down"></i>
              <span>资料没加载出来</span>
              <button class="mine-btn" @click="fetchMineOverview"><i class="fa-solid fa-rotate-right"></i><span>重试</span></button>
            </section>

            <!-- ══ 两栏：我的帖子 / 收藏 ══ -->
            <div class="mine-columns">
              <section class="mine-column">
                <div class="mine-section-head">
                  <h3 class="section-title">我的帖子 <span v-if="myPosts.length || myPostsTotal" class="mine-count">{{ myPostsTotal }}</span></h3>
                  <div class="mine-filters">
                    <button
                      v-for="f in myPostFilters"
                      :key="f.key"
                      class="mine-filter"
                      :class="{ active: myPostType === f.key }"
                      @click="setMyPostType(f.key)"
                     :aria-pressed="myPostType === f.key">{{ f.label }}</button>
                  </div>
                </div>

                <div class="my-posts-section">
                  <div v-if="myPostsLoading && myPosts.length === 0" class="mine-loading">
                    <i class="fa-solid fa-spinner fa-spin"></i><span>加载中...</span>
                  </div>
                  <div
                    v-for="post in myPosts"
                    :key="post.id"
                    class="list-item post-item my-post-item" role="button" tabindex="0" @keydown.enter.self="selectPost(post)" @keydown.space.self.prevent="selectPost(post)"
                    @click="selectPost(post)"
                  >
                    <div class="post-info">
                      <div class="post-meta">
                        <span v-if="post.type === 'food'" class="post-type-badge food">美食</span>
                        <span v-if="post.type === 'hot'" class="post-type-badge hot">热事</span>
                        <span v-if="post.type === 'poll'" class="post-type-badge poll">投票</span>
                        <span v-if="post.type === 'survey'" class="post-type-badge survey">问卷</span>
                        <span v-if="post.anonymous" class="post-type-badge anon">匿名</span>
                      </div>
                      <div v-if="post.title" class="post-title">{{ post.title }}</div>
                      <div class="post-preview">{{ getPostPreview(post.content) }}</div>
                      <div class="post-stats">
                        <span class="stat-item"><i class="fa-regular fa-heart"></i> {{ post.like_count || 0 }}</span>
                        <span class="stat-item"><i class="fa-regular fa-comment"></i> {{ post.comment_count || 0 }}</span>
                        <span class="post-time">{{ formatTime(post.created_at) }}</span>
                      </div>
                    </div>
                    <button class="btn-delete" @click.stop="confirmDeletePost(post.id)" aria-label="删除帖子">
                      <i class="fa-solid fa-trash-can"></i>
                    </button>
                  </div>
                  <div v-if="!myPostsLoading && myPosts.length === 0" class="empty-state-sm">
                    <i class="fa-regular fa-face-meh"></i>
                    <span>{{ myPostType === 'all' ? '还没有发过帖子' : '这个分类下还没有帖子' }}</span>
                  </div>
                  <button v-if="myPostHasMore" class="mine-load-more" :disabled="myPostsLoading" @click="loadMoreMyPosts">
                    {{ myPostsLoading ? '加载中...' : '加载更多' }}
                  </button>
                </div>
              </section>

              <section class="mine-column">
                <div class="mine-section-head">
                  <h3 class="section-title"><i class="fa-solid fa-bookmark mine-section-icon"></i>收藏</h3>
                </div>
                <div class="bookmarks-section">
                  <div
                    v-for="post in bookmarks"
                    :key="post.id"
                    class="list-item post-item"
                    :class="{ active: currentPostId === post.id }"
                    @click="selectPost(post)"
                  >
                    <UserAvatar
                      :userId="post.user_id"
                      :name="post.is_anonymous ? '' : (post.net_name || '')"
                      :isAnonymous="!!post.is_anonymous"
                      :size="44"
                      @click.stop="!post.is_anonymous && showUserProfile(post.user_id)"
                    />
                    <div class="post-info">
                      <div class="post-meta">
                        <span class="post-author">{{ post.is_anonymous && canViewAnonymous ? post.admin_net_name : (post.is_anonymous ? '匿名用户' : (post.net_name || '未知用户')) }}</span>
                        <span v-if="!post.is_anonymous && userLevels[post.user_id] && userLevels[post.user_id].role === 'admin'" class="admin-badge-sm">管理</span>
                        <span v-if="post.is_anonymous && canViewAnonymous && post.admin_net_name" class="admin-anonymous-badge">匿名</span>
                        <span v-if="post.relayed_from" class="cc-badge">CC</span>
                        <img v-if="!post.is_anonymous && userLevels[post.user_id] && userLevels[post.user_id].show_level_community" :src="'/resources/public/level/Lv' + userLevels[post.user_id].level + '.svg'" class="level-icon level-icon-sm" />
                        <span v-if="post.type === 'food'" class="post-type-badge food">美食</span>
                        <span v-if="post.type === 'hot'" class="post-type-badge hot">热事</span>
                        <span v-if="post.type === 'poll'" class="post-type-badge poll">投票</span>
                        <span v-if="post.type === 'survey'" class="post-type-badge survey">问卷</span>
                        <span class="post-time">{{ formatTime(post.created_at) }}</span>
                      </div>
                      <div v-if="post.title" class="post-title">{{ post.title }}</div>
                      <span v-if="post.featured" class="featured-badge"><i class="fa-solid fa-star"></i> 精选</span>
                      <div class="post-preview">{{ getPostPreview(post.content) }}</div>
                      <div class="post-tags" v-if="post.tags && post.tags.length > 0">
                        <button v-for="tag in post.tags" :key="tag" class="tag-badge" @click.stop="selectTag(tag)" type="button">{{ tag }}</button>
                      </div>
                      <div class="post-stats">
                        <span class="stat-item" :class="{ liked: post.liked }">
                          <i :class="post.liked ? 'fa-solid fa-heart' : 'fa-regular fa-heart'"></i> {{ post.like_count || 0 }}
                        </span>
                        <span class="stat-item"><i class="fa-regular fa-comment"></i> {{ post.comment_count || 0 }}</span>
                        <span v-if="post.share_count" class="stat-item"><i class="fa-solid fa-share"></i> {{ post.share_count }}</span>
                      </div>
                    </div>
                  </div>
                  <!-- 拉取中不能显示「还没有收藏」：那是假空态，会让人以为收藏丢了 -->
                  <div v-if="bookmarksLoading && bookmarks.length === 0" class="mine-loading">
                    <i class="fa-solid fa-spinner fa-spin"></i><span>加载中...</span>
                  </div>
                  <div v-else-if="bookmarks.length === 0" class="empty-state-sm">
                    <i class="fa-regular fa-bookmark"></i>
                    <span>还没有收藏，看到好帖点一下书签</span>
                  </div>
                </div>
              </section>
            </div>
          </div>

          <FollowListSheet
            v-if="showFollowSheet"
            :user-id="myUserId"
            :direction="followDirection"
            @close="showFollowSheet = false"
            @changed="reloadMyFollow"
          />
        </div>
      </div>
    </div>

    <!-- 全屏帖子详情 -->
    <transition name="detail-slide">
      <div v-if="showFullDetail && currentPost" class="full-detail-overlay">
        <div class="full-detail-header">
          <button v-optical-glass type="button" class="full-detail-back" aria-label="返回帖子列表" @click="closeFullDetail">
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="M10 3 5 8l5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
          </button>
          <h2 class="full-detail-header-title">帖子详情</h2>
          <div v-floating-controls class="full-detail-tools" role="group" aria-label="帖子操作">
          <button class="detail-comments-link" :aria-label="'查看评论，' + comments.length + ' 条'" @click="scrollToComments">
            <i class="fa-regular fa-comment" aria-hidden="true"></i><span>{{ comments.length }}</span>
          </button>
          <button
            v-if="canManageFeatured"
            class="btn-featured-toggle"
            :class="{ featured: currentPost.featured }"
            @click="toggleFeatured(currentPost)"
            :title="currentPost.featured ? '取消精选' : '设为精选'"
          >
            <i :class="currentPost.featured ? 'fa-solid fa-star' : 'fa-regular fa-star'"></i>
          </button>
          <button
            v-if="isPostOwner(currentPost)"
            class="btn-delete-detail"
            @click="confirmDeletePost(currentPost.id)"
            title="删除帖子"
           aria-label="删除帖子">
            <i class="fa-solid fa-trash-can"></i>
          </button>
          </div>
        </div>
        <div class="full-detail-layout">
          <article class="full-detail-article scrollbar-thin">
          <div class="full-detail-author">
            <UserAvatar
              :userId="currentPost.user_id"
              :name="currentPost.is_anonymous ? '' : (currentPost.net_name || '')"
              :isAnonymous="!!currentPost.is_anonymous"
              :size="48"
              @click="!currentPost.is_anonymous && showUserProfile(currentPost.user_id)"
            />
            <div class="full-detail-author-info">
              <span class="full-detail-author-name">{{ currentPost.is_anonymous && canViewAnonymous ? currentPost.admin_net_name : (currentPost.is_anonymous ? '匿名用户' : (currentPost.net_name || '未知用户')) }}</span>
              <span v-if="!currentPost.is_anonymous && userLevels[currentPost.user_id] && userLevels[currentPost.user_id].role === 'admin'" class="admin-badge-sm">管理</span>
              <span v-if="currentPost.is_anonymous && canViewAnonymous && currentPost.admin_net_name" class="admin-anonymous-badge">匿名</span>
              <span v-if="currentPost.relayed_from" class="cc-badge">CC</span>
              <img v-if="!currentPost.is_anonymous && userLevels[currentPost.user_id] && userLevels[currentPost.user_id].show_level_community" :src="'/resources/public/level/Lv' + userLevels[currentPost.user_id].level + '.svg'" class="level-icon level-icon-sm" style="vertical-align: middle;" />
              <span class="full-detail-author-time">{{ formatTime(currentPost.created_at) }}</span>
            </div>
          </div>
          <h1 v-if="currentPost.title" class="full-detail-title">{{ currentPost.title }}</h1>
          <div v-if="currentPost.type === 'food'" class="detail-type-banner food">
            <i class="fa-solid fa-utensils"></i> 美食推荐
          </div>
          <div v-if="currentPost.type === 'hot'" class="detail-type-banner hot">
            <i class="fa-solid fa-fire"></i> 热事爆料
          </div>
          <div v-if="currentPost.type === 'poll'" class="detail-type-banner poll">
            <i class="fa-solid fa-square-poll-vertical"></i> 投票
          </div>
          <div v-if="currentPost.type === 'survey'" class="detail-type-banner survey">
            <i class="fa-solid fa-clipboard-list"></i> 问卷
          </div>
          <div v-if="currentPost.type === 'poll'" class="detail-poll">
            <div v-for="(opt, idx) in getPollOptions(currentPost)" :key="idx" class="poll-option" :class="{ voted: hasVoted(currentPost), selected: getUserVote(currentPost) && getUserVote(currentPost).indexOf(idx) > -1, 'multi-selected': !hasVoted(currentPost) && isPollMultiple(currentPost) && getPollSelections(currentPost).indexOf(idx) > -1, 'single-selected': !hasVoted(currentPost) && !isPollMultiple(currentPost) && pollSingleSelections[String(currentPost.id)] === idx }" @click="votePoll(currentPost, idx)">
              <div class="poll-option-bar" :class="{ 'bar-leading': hasVoted(currentPost) && getPollPercent(currentPost, idx) === Math.max.apply(null, getPollOptions(currentPost).map(function(_, i) { return getPollPercent(currentPost, i); })) && getPollPercent(currentPost, idx) > 0 }" :style="{ width: (hasVoted(currentPost) ? getPollPercent(currentPost, idx) : 0) + '%' }"></div>
              <span class="poll-option-check" v-if="!hasVoted(currentPost) && isPollMultiple(currentPost)"><i :class="getPollSelections(currentPost).indexOf(idx) > -1 ? 'fa-solid fa-square-check' : 'fa-regular fa-square'"></i></span>
              <span class="poll-option-check" v-if="!hasVoted(currentPost) && !isPollMultiple(currentPost)"><i :class="pollSingleSelections[String(currentPost.id)] === idx ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'"></i></span>
              <span class="poll-option-text">{{ opt }}</span>
              <span v-if="hasVoted(currentPost)" class="poll-option-pct">{{ getPollPercent(currentPost, idx) }}%<small class="poll-option-count">({{ getPollVoteCount(currentPost, idx) }}票)</small></span>
            </div>
            <div class="poll-meta">
              <span>{{ getPollTotal(currentPost) }} 人参与投票</span>
              <span v-if="isPollMultiple(currentPost) && !hasVoted(currentPost)" class="poll-multi-hint">（可多选，最多{{ getPollMaxChoices(currentPost) }}项）</span>
              <button v-if="isPostOwner(currentPost) && getPollTotal(currentPost) > 0" class="poll-view-results-btn" @click="viewResults(currentPost)"><i class="fa-solid fa-chart-bar"></i> 查看结果</button>
            </div>
            <button v-if="isPollMultiple(currentPost) && !hasVoted(currentPost) && getPollSelections(currentPost).length > 0" class="btn-primary poll-submit-btn" @click="submitPollVote(currentPost)">确认投票</button>
            <button v-if="!isPollMultiple(currentPost) && !hasVoted(currentPost) && pollSingleSelections[String(currentPost.id)] !== undefined && pollSingleSelections[String(currentPost.id)] !== null" class="btn-primary poll-submit-btn" @click="submitSinglePollVote(currentPost)">确认投票</button>
          </div>
          <div v-if="currentPost.type === 'survey'" class="detail-survey">
            <div v-for="(q, qIdx) in getSurveyQuestions(currentPost)" :key="qIdx" class="survey-q-preview">
              <div class="survey-q-title">{{ qIdx + 1 }}. {{ q.question }} <span class="survey-q-type-tag">{{ q.type === 'text' ? '文本' : (q.type === 'single' ? '单选' : '多选') }}</span></div>
              <div v-if="q.type === 'text'" class="survey-q-text-area">
                <div v-if="hasVoted(currentPost)" class="survey-voted-text">{{ getUserSurveyAnswer(currentPost, qIdx) || '未回答' }}</div>
                <textarea v-else class="survey-text-input" placeholder="输入你的回答..." @input="updateSurveyText(currentPost, qIdx, $event.target.value)" rows="2" aria-label="输入你的回答..."></textarea>
              </div>
              <div v-else class="survey-q-options-interactive">
                <div v-for="(opt, oIdx) in (q.options || [])" :key="oIdx" class="survey-opt-item" :class="{ selected: hasVoted(currentPost) ? (Array.isArray(getUserSurveyAnswer(currentPost, qIdx)) ? getUserSurveyAnswer(currentPost, qIdx).indexOf(oIdx) > -1 : getUserSurveyAnswer(currentPost, qIdx) === oIdx) : isSurveyOptionSelected(currentPost, qIdx, oIdx) }" @click="!hasVoted(currentPost) && selectSurveyOption(currentPost, qIdx, oIdx)">
                  <span class="survey-opt-check">
                    <i v-if="q.type === 'multiple'" :class="isSurveyOptionSelected(currentPost, qIdx, oIdx) || (hasVoted(currentPost) && Array.isArray(getUserSurveyAnswer(currentPost, qIdx)) && getUserSurveyAnswer(currentPost, qIdx).indexOf(oIdx) > -1) ? 'fa-solid fa-square-check' : 'fa-regular fa-square'"></i>
                    <i v-else :class="isSurveyOptionSelected(currentPost, qIdx, oIdx) || (hasVoted(currentPost) && getUserSurveyAnswer(currentPost, qIdx) === oIdx) ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'"></i>
                  </span>
                  <span class="survey-opt-text">{{ opt }}</span>
                </div>
              </div>
            </div>
            <div class="poll-meta">
              <span>{{ getSurveyTotal(currentPost) }} 人参与</span>
              <button v-if="isPostOwner(currentPost) && getSurveyTotal(currentPost) > 0" class="poll-view-results-btn" @click="viewResults(currentPost)"><i class="fa-solid fa-clipboard-list"></i> 查看结果</button>
            </div>
            <button v-if="!hasVoted(currentPost)" class="btn-primary poll-submit-btn" @click="submitSurveyVote(currentPost)">提交问卷</button>
          </div>
          <div v-if="currentPost.type !== 'poll' && currentPost.type !== 'survey'" class="full-detail-content markdown-body" v-html="renderMarkdown(currentPost.content, currentPost.user_id)" @click="onMarkdownClick" @touchstart="onMarkdownTouchStart" @touchmove="onMarkdownTouchMove" @touchend="onMarkdownTouchEnd"></div>
          <div v-if="getPlaylistShare(currentPost)" class="playlist-share-card" @click="openPlaylistFromPost(currentPost)">
            <div class="playlist-share-icon"><i class="fa-solid fa-music"></i></div>
            <div class="playlist-share-info">
              <div class="playlist-share-name">{{ getPlaylistShare(currentPost).playlist_name || '歌单' }}</div>
              <div class="playlist-share-meta">{{ getPlaylistShare(currentPost).song_count || 0 }} 首歌曲</div>
            </div>
            <i class="fa-solid fa-chevron-right playlist-share-arrow"></i>
          </div>
          <div class="detail-tags" v-if="currentPost.tags && currentPost.tags.length > 0">
            <button v-for="tag in currentPost.tags" :key="tag" class="tag-badge" @click="selectTag(tag)">{{ tag }}</button>
          </div>
          <div class="full-detail-actions">
            <button
              class="btn-like-lg"
              :class="{ liked: currentPost.liked }"
              @click="likePost(currentPost)"
            >
              <i :class="currentPost.liked ? 'fa-solid fa-heart' : 'fa-regular fa-heart'"></i>
              <span>{{ currentPost.like_count || 0 }}</span>
            </button>
            <button
              class="btn-bookmark-lg"
              :class="{ bookmarked: currentPost.bookmarked }"
              @click="toggleBookmark(currentPost)"
              title="收藏"
             aria-label="收藏">
              <i :class="currentPost.bookmarked ? 'fa-solid fa-bookmark' : 'fa-regular fa-bookmark'"></i>
              <span>{{ currentPost.bookmarked ? '已收藏' : '收藏' }}</span>
            </button>
            <button class="btn-forward" @click="forwardToChat(currentPost)">
              <i class="fa-solid fa-share"></i>
              <span>转发 {{ currentPost.share_count ? '(' + currentPost.share_count + ')' : '' }}</span>
            </button>
          </div>
          </article>
          <section ref="postComments" class="detail-discussion" aria-label="帖子评论">
          <div class="comments-section scrollbar-thin">
            <h3 class="section-title">评论 ({{ comments.length }})</h3>
            <div
              v-for="comment in commentTree"
              :key="comment.id"
              class="comment-item"
            >
              <UserAvatar
                :userId="comment.user_id"
                :name="comment.net_name || ''"
                :size="44"
                @click="showUserProfile(comment.user_id)"
              />
              <div class="comment-body">
                <div class="comment-meta">
                  <span class="comment-author">{{ comment.net_name || '未知用户' }}</span>
                  <span v-if="isRemoteUser(comment.user_id)" class="cc-badge">CC</span>
                  <span class="comment-time">{{ formatTime(comment.created_at) }}</span>
                </div>
                <div class="comment-text markdown-body" v-html="renderMarkdown(comment.content, comment.user_id)" @click="onMarkdownClick" @touchstart="onMarkdownTouchStart" @touchmove="onMarkdownTouchMove" @touchend="onMarkdownTouchEnd"></div>
                <div class="comment-actions">
                  <button class="comment-action-btn" @click="likeComment(comment)" :aria-label="comment.liked ? '取消赞评论' : '赞评论'" :aria-pressed="!!comment.liked">
                    <i :class="comment.liked ? 'fa-solid fa-heart' : 'fa-regular fa-heart'"></i>
                    <span v-if="comment.like_count">{{ comment.like_count }}</span>
                  </button>
                  <button class="comment-action-btn" @click="replyToComment(comment)">
                    <i class="fa-solid fa-reply"></i> 回复
                  </button>
                  <button v-if="canDeleteComment(comment)" class="comment-action-btn comment-delete-btn" @click="confirmDeleteComment(comment)">
                    <i class="fa-solid fa-trash-can"></i> 删除
                  </button>
                </div>
                <div v-if="comment.replies && comment.replies.length > 0" class="comment-replies">
                  <div
                    v-for="reply in comment.replies"
                    :key="reply.id"
                    class="comment-item comment-reply"
                  >
                    <UserAvatar
                      :userId="reply.user_id"
                      :name="reply.net_name || ''"
                      :size="44"
                      @click="showUserProfile(reply.user_id)"
                    />
                    <div class="comment-body">
                      <div class="comment-meta">
                        <span class="comment-author">{{ reply.net_name || '未知用户' }}</span>
                        <span v-if="isRemoteUser(reply.user_id)" class="cc-badge">CC</span>
                        <span v-if="reply.parent_author" class="reply-to">@{{ reply.parent_author }}</span>
                        <span class="comment-time">{{ formatTime(reply.created_at) }}</span>
                      </div>
                      <div class="comment-text markdown-body" v-html="renderMarkdown(reply.content, reply.user_id)" @click="onMarkdownClick" @touchstart="onMarkdownTouchStart" @touchmove="onMarkdownTouchMove" @touchend="onMarkdownTouchEnd"></div>
                      <div class="comment-actions">
                        <button class="comment-action-btn" @click="likeComment(reply)" :aria-label="reply.liked ? '取消赞回复' : '赞回复'" :aria-pressed="!!reply.liked">
                          <i :class="reply.liked ? 'fa-solid fa-heart' : 'fa-regular fa-heart'"></i>
                          <span v-if="reply.like_count">{{ reply.like_count }}</span>
                        </button>
                        <button class="comment-action-btn" @click="replyToComment(reply)">
                          <i class="fa-solid fa-reply"></i> 回复
                        </button>
                        <button v-if="canDeleteComment(reply)" class="comment-action-btn comment-delete-btn" @click="confirmDeleteComment(reply)">
                          <i class="fa-solid fa-trash-can"></i> 删除
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div v-if="comments.length === 0" class="empty-hint">暂无评论，来说点什么吧</div>
          </div>
          </section>
        </div>
        <div v-if="showFullDetail && currentPost" v-optical-glass class="full-detail-comment-bar">
          <div v-if="replyToUser" class="reply-indicator">
            <span>回复 @{{ replyToUser }}</span>
            <button class="reply-clear" @click="clearReplyTo" aria-label="取消回复"><i class="fa-solid fa-xmark"></i></button>
          </div>
          <div v-if="commentEmojiOpen" class="emoji-picker comment-emoji-picker">
            <button
              v-for="emoji in emojiList"
              :key="emoji"
              class="emoji-btn"
              @click="insertCommentEmoji(emoji)"
            >{{ emoji }}</button>
          </div>
          <div class="full-detail-input-wrap">
            <button class="comment-tool-btn" @click="commentEmojiOpen = !commentEmojiOpen" title="表情" aria-label="表情">
              <i class="fa-regular fa-face-smile"></i>
            </button>
            <button class="comment-tool-btn" @click="commentCloudTarget = 'comment'; showCloudPicker = true" title="插入云盘图片" aria-label="插入云盘图片">
              <i class="fa-solid fa-cloud"></i>
            </button>
            <input
              class="detail-comment-input"
              v-model="commentText"
              :placeholder="replyToUser ? '回复 @' + replyToUser + '...' : '写评论...'"
              @keyup.enter="submitComment" :aria-label="replyToUser ? '回复 @' + replyToUser + '...' : '写评论...'"
            />
            <button class="btn-send" aria-label="发送评论" @click="submitComment" :disabled="!commentText.trim()">
              <i class="fa-solid fa-paper-plane"></i>
            </button>
          </div>
        </div>
      </div>
    </transition>
    <!-- 投票/问卷结果弹窗 -->
    <div v-if="showResultsPanel" class="modal-overlay" @click.self="closeResults">
      <div ref="resultsDialog" class="modal-box results-modal" role="dialog" aria-modal="true" aria-label="投票与问卷结果" tabindex="-1">
        <div class="results-modal-header">
          <h3><i :class="resultsData && resultsData.type === 'poll' ? 'fa-solid fa-chart-bar' : 'fa-solid fa-clipboard-list'" :style="resultsData && resultsData.type === 'poll' ? 'color: var(--primary-color)' : 'color: var(--accent-ai)'"></i> {{ resultsData && resultsData.type === 'poll' ? '投票结果' : '问卷结果' }}</h3>
          <button class="modal-close" aria-label="关闭" @click="closeResults"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="results-modal-body" v-if="resultsLoading">
          <div class="results-loading"><i class="fa-solid fa-spinner fa-spin"></i> 加载中...</div>
        </div>
        <div class="results-modal-body" v-else-if="resultsData">
          <div v-if="resultsData.type === 'poll'" class="results-poll">
            <div class="results-summary">
              <span class="results-total"><i class="fa-solid fa-users"></i> {{ resultsData.total_votes }} 人参与</span>
              <span v-if="resultsData.allow_multiple" class="results-multi-badge">多选</span>
              <span v-if="resultsData.has_voted" class="results-voted-badge"><i class="fa-solid fa-check-circle"></i> 已投票</span>
            </div>
            <div v-for="(item, idx) in resultsData.results" :key="idx" class="results-poll-item" :class="{ 'results-leading': item.percent === Math.max.apply(null, resultsData.results.map(function(r) { return r.percent; })) && item.percent > 0, 'results-my-vote': resultsData.user_vote && (Array.isArray(resultsData.user_vote) ? resultsData.user_vote.indexOf(item.index) > -1 : resultsData.user_vote === item.index) }">
              <div class="results-poll-bar-wrap">
                <div class="results-poll-bar" :style="{ width: item.percent + '%' }"></div>
              </div>
              <div class="results-poll-info">
                <span class="results-poll-text">{{ item.text }} <span v-if="item.percent === Math.max.apply(null, resultsData.results.map(function(r) { return r.percent; })) && item.percent > 0" class="results-leading-badge"><i class="fa-solid fa-crown"></i></span></span>
                <span class="results-poll-stats">{{ item.percent }}% · {{ item.count }}票</span>
              </div>
            </div>
          </div>
          <div v-if="resultsData.type === 'survey'" class="results-survey">
            <div class="results-summary">
              <span class="results-total"><i class="fa-solid fa-users"></i> {{ resultsData.total_votes }} 人参与</span>
              <span v-if="resultsData.has_voted" class="results-voted-badge"><i class="fa-solid fa-check-circle"></i> 已填写</span>
            </div>
            <div v-for="(q, qIdx) in resultsData.questions" :key="qIdx" class="results-survey-q">
              <div class="results-survey-q-title">{{ qIdx + 1 }}. {{ q.question }}</div>
              <div class="results-survey-q-meta">{{ q.answer_count }} 人回答 · {{ q.type === 'text' ? '文本' : (q.type === 'single' ? '单选' : '多选') }}</div>
              <div v-if="q.type !== 'text'" class="results-survey-options">
                <div v-for="(opt, oIdx) in q.options" :key="oIdx" class="results-survey-opt">
                  <div class="results-survey-opt-bar-wrap">
                    <div class="results-survey-opt-bar" :style="{ width: (q.answer_count > 0 ? Math.round((q.option_counts[oIdx] || 0) / q.answer_count * 100) : 0) + '%' }"></div>
                  </div>
                  <div class="results-survey-opt-info">
                    <span class="results-survey-opt-text">{{ opt }}</span>
                    <span class="results-survey-opt-stats">{{ q.answer_count > 0 ? Math.round((q.option_counts[oIdx] || 0) / q.answer_count * 100) : 0 }}% · {{ q.option_counts[oIdx] || 0 }}票</span>
                  </div>
                </div>
              </div>
              <div v-else class="results-survey-text-answers">
                <div class="results-survey-text-count"><i class="fa-solid fa-pen"></i> {{ q.text_answers_count }} 条文本回答</div>
                <div v-if="q.text_answers && q.text_answers.length" class="results-survey-text-list">
                  <div v-for="(ans, aIdx) in q.text_answers" :key="aIdx" class="results-survey-text-item">
                    <span class="results-survey-text-user">{{ ans.user }}</span>
                    <span class="results-survey-text-content">{{ ans.text }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 发帖弹窗 -->
    <div v-if="showPostModal" class="modal-overlay" @click.self="showPostModal = false">
      <div ref="postDialog" class="modal-box post-modal" role="dialog" aria-modal="true" :aria-label="showPostPreview ? '预览帖子' : '发布帖子'" tabindex="-1">
        <div class="modal-header">
          <h3>{{ showPostPreview ? '预览帖子' : '发布帖子' }}</h3>
          <button class="modal-close" aria-label="关闭" @click="showPostModal = false"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="modal-body composer-body" v-if="!showPostPreview">
          <div class="compose-editor">
          <div class="form-group">
            <label class="form-label">帖子类型</label>
            <div class="type-selector">
              <button
                class="type-btn"
                :class="{ active: newPost.type === 'forum' }"
                @click="newPost.type = 'forum'"
               :aria-pressed="newPost.type === 'forum'"><i class="fa-solid fa-comments"></i> 图文</button>
              <button
                class="type-btn"
                :class="{ active: newPost.type === 'food' }"
                @click="newPost.type = 'food'"
               :aria-pressed="newPost.type === 'food'"><i class="fa-solid fa-utensils"></i> 美食</button>
              <button
                class="type-btn"
                :class="{ active: newPost.type === 'hot' }"
                @click="newPost.type = 'hot'"
               :aria-pressed="newPost.type === 'hot'"><i class="fa-solid fa-fire"></i> 热事</button>
              <button
                class="type-btn"
                :class="{ active: newPost.type === 'poll' }"
                @click="newPost.type = 'poll'"
               :aria-pressed="newPost.type === 'poll'"><i class="fa-solid fa-square-poll-vertical"></i> 投票</button>
              <button
                class="type-btn"
                :class="{ active: newPost.type === 'survey' }"
                @click="newPost.type = 'survey'"
               :aria-pressed="newPost.type === 'survey'"><i class="fa-solid fa-clipboard-list"></i> 问卷</button>
            </div>
          </div>
          <div v-if="newPost.type === 'forum'" class="form-group">
            <label class="form-label">标题</label>
            <input class="form-input" v-model="newPost.title" placeholder="输入帖子标题（可选）" aria-label="输入帖子标题（可选）" />
          </div>
          <div v-if="newPost.type === 'food'" class="form-group">
            <label class="form-label">菜名 <span class="required">*</span></label>
            <input class="form-input" v-model="newPost.foodForm.dish_name" placeholder="输入菜名" aria-label="输入菜名" />
          </div>
          <div v-if="newPost.type === 'food'" class="form-group">
            <label class="form-label">食堂 <span class="required">*</span></label>
            <select class="form-select" v-model="newPost.foodForm.canteen" aria-label="食堂">
              <option value="">请选择食堂</option>
              <option v-for="canteen in canteens" :key="canteen" :value="canteen">{{ canteen }}</option>
            </select>
          </div>
          <div v-if="newPost.type === 'food'" class="form-group">
            <label class="form-label">窗口</label>
            <input class="form-input" v-model="newPost.foodForm.window" placeholder="例如：2楼1/2号窗口" aria-label="例如：2楼1/2号窗口" />
          </div>
          <div v-if="newPost.type === 'hot'" class="form-group">
            <label class="form-label">标题 <span class="required">*</span></label>
            <input class="form-input" v-model="newPost.hotForm.title" placeholder="输入标题" aria-label="输入标题" />
          </div>
          <div v-if="newPost.type === 'hot'" class="form-group">
            <label class="form-label">地点</label>
            <input class="form-input" v-model="newPost.hotForm.location" placeholder="事发地点" aria-label="事发地点" />
          </div>
          <div v-if="newPost.type === 'poll'" class="form-group">
            <label class="form-label">投票标题 <span class="required">*</span></label>
            <input class="form-input" v-model="newPost.pollForm.title" placeholder="输入投票标题" aria-label="输入投票标题" />
          </div>
          <div v-if="newPost.type === 'poll'" class="form-group">
            <label class="form-label">投票选项 <span class="required">*</span></label>
            <div v-for="(opt, idx) in newPost.pollForm.options" :key="idx" class="poll-option-row">
              <input class="form-input" v-model="newPost.pollForm.options[idx]" :placeholder="'选项 ' + (idx + 1)" :aria-label="'选项 ' + (idx + 1)" />
              <button v-if="newPost.pollForm.options.length > 2" class="poll-remove-btn" :aria-label="'删除选项 ' + (idx + 1)" @click="newPost.pollForm.options.splice(idx, 1)"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <button v-if="newPost.pollForm.options.length < 10" class="btn-text" @click="newPost.pollForm.options.push('')"><i class="fa-solid fa-plus"></i> 添加选项</button>
            <div class="poll-settings">
              <label class="checkbox-label"><input type="checkbox" v-model="newPost.pollForm.allowMultiple" /> 允许多选</label>
              <div v-if="newPost.pollForm.allowMultiple" class="form-inline">
                <label>最多选</label>
                <input type="number" class="form-input sm" v-model.number="newPost.pollForm.maxChoices" min="1" :max="newPost.pollForm.options.length" />
                <label>项</label>
              </div>
            </div>
          </div>
          <div v-if="newPost.type === 'survey'" class="form-group">
            <label class="form-label">问卷标题 <span class="required">*</span></label>
            <input class="form-input" v-model="newPost.surveyForm.title" placeholder="输入问卷标题" aria-label="输入问卷标题" />
          </div>
          <div v-if="newPost.type === 'survey'" class="form-group">
            <label class="form-label">问题列表</label>
            <div v-for="(q, qIdx) in newPost.surveyForm.questions" :key="qIdx" class="survey-question-card">
              <div class="survey-q-header">
                <span class="survey-q-num">Q{{ qIdx + 1 }}</span>
                <select class="form-select sm" v-model="q.type" style="width:auto" aria-label="问题类型">
                  <option value="text">文本</option>
                  <option value="single">单选</option>
                  <option value="multiple">多选</option>
                </select>
                <button v-if="newPost.surveyForm.questions.length > 1" class="poll-remove-btn" :aria-label="'删除问题 ' + (qIdx + 1)" @click="newPost.surveyForm.questions.splice(qIdx, 1)"><i class="fa-solid fa-xmark"></i></button>
              </div>
              <input class="form-input" v-model="q.question" placeholder="输入问题" aria-label="输入问题" />
              <div v-if="q.type === 'single' || q.type === 'multiple'" class="survey-options">
                <div v-for="(opt, oIdx) in q.options" :key="oIdx" class="poll-option-row">
                  <input class="form-input" v-model="q.options[oIdx]" :placeholder="'选项 ' + (oIdx + 1)" :aria-label="'选项 ' + (oIdx + 1)" />
                  <button v-if="q.options.length > 2" class="poll-remove-btn" :aria-label="'删除选项 ' + (oIdx + 1)" @click="q.options.splice(oIdx, 1)"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <button v-if="q.options.length < 10" class="btn-text" @click="q.options.push('')"><i class="fa-solid fa-plus"></i> 添加选项</button>
              </div>
            </div>
            <button v-if="newPost.surveyForm.questions.length < 20" class="btn-text" @click="newPost.surveyForm.questions.push({ question: '', type: 'text', options: [] })"><i class="fa-solid fa-plus"></i> 添加问题</button>
          </div>
          <div v-if="newPost.type !== 'poll' && newPost.type !== 'survey'" class="form-group">
            <label class="form-label">{{ newPost.type === 'hot' ? '详情' : '内容' }} <span class="required">*</span></label>
            <div class="textarea-toolbar">
              <button class="toolbar-btn" :class="{ active: showEmojiPicker }" @click="toggleEmojiPicker" title="表情" aria-label="表情" :aria-pressed="showEmojiPicker">
                <i class="fa-regular fa-face-smile"></i>
              </button>
              <button class="toolbar-btn toolbar-btn-cover" @click="commentCloudTarget = 'post'; showCloudPicker = true" title="从云盘选封面（选定的第一张图将作为封面）" aria-label="从云盘选封面（选定的第一张图将作为封面）">
                <i class="fa-solid fa-image"></i><span>封面</span>
              </button>
              <div class="char-counter" :class="{ over: isContentOverLimit }">{{ contentCharCount }}/{{ maxContentLength }}</div>
            </div>
            <div v-if="showEmojiPicker" class="emoji-picker">
              <button
                v-for="emoji in emojiList"
                :key="emoji"
                class="emoji-btn"
                @click="insertEmoji(emoji)"
              >{{ emoji }}</button>
            </div>
            <textarea class="modal-textarea" v-model="newPost.content" :placeholder="newPost.type === 'hot' ? '描述详情...' : '分享你的想法...'" rows="6" :aria-label="newPost.type === 'hot' ? '描述详情...' : '分享你的想法...'"></textarea>
          </div>
          </div>
          <aside class="compose-options" aria-label="发布设置">
          <h4 class="compose-options-title">发布设置</h4>
          <div class="form-group">
            <label class="form-label">标签</label>
            <div class="tag-input-wrap">
              <div class="tag-input-tags">
                <span v-for="tag in newPost.tags" :key="tag" class="tag-badge removable">
                  {{ tag }}
                  <button class="tag-remove-btn" @click="removeTag(tag)" :aria-label="'移除标签 ' + tag"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                </span>
              </div>
              <input
                class="tag-input"
                v-model="tagInput"
                placeholder="输入标签后按回车"
                @keyup.enter="addTag" aria-label="输入标签后按回车"
              />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">可见分组</label>
            <div class="group-checkboxes">
              <label v-for="group in groups" :key="group.id" class="checkbox-label">
                <input type="checkbox" :value="group.id" v-model="newPost.groupIds" />
                <span>{{ group.name }}</span>
              </label>
              <div v-if="groups.length === 0" class="empty-hint">暂无分组</div>
            </div>
          </div>
          <div class="form-group">
            <label class="checkbox-label">
              <input type="checkbox" v-model="newPost.isAnonymous" />
              <span>匿名发布</span>
            </label>
          </div>
          </aside>
        </div>
        <!-- 预览区域 -->
        <div class="modal-body" v-if="showPostPreview">
          <div class="preview-card">
            <div class="preview-header">
              <UserAvatar
                :userId="currentUser ? currentUser.user_id : ''"
                :name="newPost.isAnonymous ? '' : (currentUser ? (currentUser.net_name || '') : '')"
                :isAnonymous="newPost.isAnonymous"
                :size="44"
              />
              <div class="preview-author-info">
                <div class="preview-author">{{ newPost.isAnonymous ? '匿名用户' : (currentUser ? (currentUser.net_name || '未知用户') : '未知用户') }}</div>
                <div class="preview-type">{{ newPost.type === 'food' ? '美食推荐' : newPost.type === 'hot' ? '热事爆料' : '论坛帖子' }}</div>
              </div>
            </div>
            <div v-if="previewTitle" class="preview-title">{{ previewTitle }}</div>
            <div class="preview-content">{{ newPost.content }}</div>
            <div v-if="newPost.tags.length > 0" class="preview-tags">
              <span v-for="tag in newPost.tags" :key="tag" class="tag-badge">{{ tag }}</span>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn-secondary" @click="showPostModal = false">取消</button>
          <button class="btn-secondary" @click="togglePreview">
            <i :class="showPostPreview ? 'fa-solid fa-pen' : 'fa-solid fa-eye'"></i>
            {{ showPostPreview ? '编辑' : '预览' }}
          </button>
          <button class="btn-primary" @click="submitPost" :disabled="!canSubmitPost || isContentOverLimit">发布</button>
        </div>
      </div>
    </div>

    <!-- 美食推荐弹窗 -->
    <div v-if="showCreateFood" class="modal-overlay" @click.self="showCreateFood = false">
      <div ref="foodDialog" class="modal-box recommendation-modal" role="dialog" aria-modal="true" aria-label="推荐美食" tabindex="-1">
        <div class="modal-header">
          <h3><i class="fa-solid fa-utensils" style="color:var(--accent-community);margin-right:8px"></i>推荐美食</h3>
          <button class="modal-close" aria-label="关闭" @click="showCreateFood = false"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="modal-body">
          <div class="form-group">
            <label class="form-label">菜名 <span class="required">*</span></label>
            <input class="form-input" v-model="foodForm.dish_name" placeholder="输入菜名" aria-label="输入菜名" />
          </div>
          <div class="form-group">
            <label class="form-label">食堂 <span class="required">*</span></label>
            <select class="form-select" v-model="foodForm.canteen" aria-label="食堂">
              <option value="">请选择食堂</option>
              <option v-for="canteen in canteens" :key="canteen" :value="canteen">{{ canteen }}</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">窗口</label>
            <input class="form-input" v-model="foodForm.window" placeholder="例如：2楼1/2号窗口" aria-label="例如：2楼1/2号窗口" />
          </div>
          <div class="form-group">
            <label class="form-label">推荐理由</label>
            <textarea class="modal-textarea" v-model="foodForm.reason" placeholder="为什么推荐..." rows="3" aria-label="为什么推荐..."></textarea>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn-secondary" @click="showCreateFood = false">取消</button>
          <button class="btn-primary" @click="submitFood" :disabled="!foodForm.dish_name.trim() || !foodForm.canteen">提交</button>
        </div>
      </div>
    </div>

    <!-- 热事爆料弹窗 -->
    <div v-if="showCreateHot" class="modal-overlay" @click.self="showCreateHot = false">
      <div ref="hotDialog" class="modal-box recommendation-modal" role="dialog" aria-modal="true" aria-label="爆料热事" tabindex="-1">
        <div class="modal-header">
          <h3><i class="fa-solid fa-fire" style="color:#FF3B30;margin-right:8px"></i>爆料热事</h3>
          <button class="modal-close" aria-label="关闭" @click="showCreateHot = false"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="modal-body">
          <div class="form-group">
            <label class="form-label">标题 <span class="required">*</span></label>
            <input class="form-input" v-model="hotForm.title" placeholder="输入标题" aria-label="输入标题" />
          </div>
          <div class="form-group">
            <label class="form-label">详情 <span class="required">*</span></label>
            <textarea class="modal-textarea" v-model="hotForm.detail" placeholder="描述详情..." rows="4" aria-label="描述详情..."></textarea>
          </div>
          <div class="form-group">
            <label class="form-label">地点</label>
            <input class="form-input" v-model="hotForm.location" placeholder="事发地点" aria-label="事发地点" />
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn-secondary" @click="showCreateHot = false">取消</button>
          <button class="btn-primary" @click="submitHot" :disabled="!hotForm.title.trim() || !hotForm.detail.trim()">提交</button>
        </div>
      </div>
    </div>

    <!-- 自定义确认弹窗 -->
    <div v-if="showConfirm" class="modal-overlay" @click.self="cancelConfirm">
      <div ref="confirmDialog" class="modal-box confirm-box" role="alertdialog" aria-modal="true" :aria-label="confirmData.title" tabindex="-1">
        <div class="confirm-icon"><i class="fa-solid fa-triangle-exclamation"></i></div>
        <h3 class="confirm-title">{{ confirmData.title }}</h3>
        <p class="confirm-message">{{ confirmData.message }}</p>
        <div class="confirm-actions">
          <button class="btn-secondary" @click="cancelConfirm">取消</button>
          <button class="btn-danger" @click="executeConfirm">确认</button>
        </div>
      </div>
    </div>

    <!-- Cloud Image Picker -->
    <CloudImagePicker
      v-if="showCloudPicker"
      @select="onCloudImageSelect"
      @close="showCloudPicker = false"
    />

    <!-- Image Preview -->
    <ImagePreview :visible="showImagePreview" :image-url="imagePreviewUrl" :media-type="mediaPreviewType" @close="closeImagePreview" />

    <!-- 媒体长按菜单（图片/视频/音频通用） -->
    <transition name="fade-quick">
      <div v-if="showImageMenu" class="image-menu-overlay" @click="closeImageMenu">
        <div class="image-menu-popup" :style="{ top: imageMenuPos.y + 'px', left: imageMenuPos.x + 'px' }" @click.stop>
          <button class="ctx-item" @click="previewImageFromMenu">
            <i class="fa-solid" :class="menuMediaIcon"></i> {{ menuMediaLabel }}
          </button>
          <button v-if="canSaveMenuMedia" class="ctx-item" @click="saveMenuImageToCloud">
            <i class="fa-solid fa-cloud-arrow-up"></i> 转存到云盘
          </button>
        </div>
      </div>
    </transition>
  </div>
</template>

<script>
import AppNavBar from '@/components/AppNavBar.vue';
import MarketStreet from './MarketStreet.vue';   // 班级集市：独立文件，别塞进这个 4600 行的大宅子
import UserAvatar from '@/components/UserAvatar.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import CloudImagePicker from '@/components/CloudImagePicker.vue';
import ImagePreview from '@/components/ImagePreview.vue';
import FollowListSheet from '@/components/FollowListSheet.vue';
import { coverGradient } from '@/utils/profile-cover';
import { bindControlledDialog, releaseControlledDialogs } from '@/utils/dialog-focus';
import api from '@/utils/api';
import wsManager from '@/utils/websocket';
import cloudPickerReceiver from '@/mixins/cloud-picker-receiver';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
// 代码高亮：原来是 `import hljs from 'highlight.js'`（全量）—— 几百种语言语法
// 全部打进 Community chunk（实测 1083KB）。改用 core + 只注册常用语言，
// API 完全一致（getLanguage / highlight / highlightAuto 都在 core 里）；
// 未注册的语言 highlightAuto 会降级为纯文本，代码仍然可读。
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import xmlLang from 'highlight.js/lib/languages/xml';
import cssLang from 'highlight.js/lib/languages/css';
import jsonLang from 'highlight.js/lib/languages/json';
import pythonLang from 'highlight.js/lib/languages/python';
import javaLang from 'highlight.js/lib/languages/java';
import cppLang from 'highlight.js/lib/languages/cpp';
import cLang from 'highlight.js/lib/languages/c';
import csharpLang from 'highlight.js/lib/languages/csharp';
import bashLang from 'highlight.js/lib/languages/bash';
import sqlLang from 'highlight.js/lib/languages/sql';
import markdownLang from 'highlight.js/lib/languages/markdown';
import yamlLang from 'highlight.js/lib/languages/yaml';
import goLang from 'highlight.js/lib/languages/go';
import rustLang from 'highlight.js/lib/languages/rust';
import phpLang from 'highlight.js/lib/languages/php';
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('xml', xmlLang);          // 同时提供 html/vue 等别名
hljs.registerLanguage('css', cssLang);
hljs.registerLanguage('json', jsonLang);
hljs.registerLanguage('python', pythonLang);
hljs.registerLanguage('java', javaLang);
hljs.registerLanguage('cpp', cppLang);
hljs.registerLanguage('c', cLang);
hljs.registerLanguage('csharp', csharpLang);
hljs.registerLanguage('bash', bashLang);
hljs.registerLanguage('sql', sqlLang);
hljs.registerLanguage('markdown', markdownLang);
hljs.registerLanguage('yaml', yamlLang);
hljs.registerLanguage('go', goLang);
hljs.registerLanguage('rust', rustLang);
hljs.registerLanguage('php', phpLang);
// katex 的 JS 由 utils/latex-renderer 按需动态加载（大多数帖子没有公式）；
// 这里只保留样式表（小、可缓存），公式水合后需要它。
import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github-dark.min.css';
import LatexRenderer from '@/utils/latex-renderer';
import { getMediaTypeByName } from '@/utils/media-recorder.js';
import { markdownToPreview } from '@/utils/chat-content-clean';
import { escapeHtml } from '@shared/html';
import {
  appCardFromForward,
  decodeAppCardMarker,
  buildAppCardAction,
  isAppCardExpired,
  encodeAppCardToken,
  replaceAppCardMarkers
} from '@/utils/app-card';
import { resolveAppCardMeta } from '@/core/app-card-meta';
import { filterRenderable } from '@/utils/emoji-support';

var customRenderer = new marked.Renderer();
customRenderer.code = function(code, lang) {
  var language = lang || '';
  var highlighted;
  if (language && hljs.getLanguage(language)) {
    try {
      highlighted = hljs.highlight(code, { language: language }).value;
    } catch (e) {
      highlighted = hljs.highlightAuto(code).value;
    }
  } else {
    highlighted = hljs.highlightAuto(code).value;
  }
  var lines = highlighted.split('\n');
  var lineNumbersHtml = '';
  var codeLinesHtml = '';
  for (var i = 0; i < lines.length; i++) {
    lineNumbersHtml += '<span class="code-line-number">' + (i + 1) + '</span>';
    codeLinesHtml += '<span class="code-line">' + lines[i] + '</span>';
  }
  var langLabel = language ? '<span class="code-lang-label">' + language + '</span>' : '';
  return '<pre class="code-block-wrapper">' + langLabel + '<div class="code-block-inner"><div class="code-line-numbers">' + lineNumbersHtml + '</div><code class="hljs code-block-content">' + codeLinesHtml + '</code></div></pre>';
};
customRenderer.table = function(header, body) {
  return '<div class="table-wrapper"><table class="md-table"><thead>' + header + '</thead><tbody>' + body + '</tbody></table></div>';
};
customRenderer.tablerow = function(content) {
  return '<tr>' + content + '</tr>';
};
customRenderer.tablecell = function(content, flags) {
  var tag = flags.header ? 'th' : 'td';
  var align = flags.align ? ' style="text-align:' + flags.align + '"' : '';
  return '<' + tag + align + '>' + content + '</' + tag + '>';
};
// 上传文件名形如 1791602389302.png / uuid.jpeg / gen_xxx.png：
// 它们不能当图片的替代文字，加载中或失败时会把文件名露给读者
function readableImageAlt(text) {
  var alt = String(text || '').trim();
  if (!alt) return '图片';
  if (/^[\w.\-]{6,}\.(?:png|jpe?g|webp|gif|bmp)$/i.test(alt)) return '图片';
  return alt;
}
// 自定义图片渲染：添加 class 和 data 属性以支持点击预览/长按转存
customRenderer.image = function(href, title, text) {
  var url = href || '';
  var alt = readableImageAlt(text);
  var safeUrl = url.replace(/"/g, '&quot;');
  var safeAlt = alt.replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return '<img class="md-media" data-media-url="' + safeUrl + '" data-media-type="image" src="' + safeUrl + '" alt="' + safeAlt + '" loading="lazy" decoding="async" />';
};
// 链接渲染器：检测视频/音频链接并嵌入播放器
var origLinkRenderer = customRenderer.link;
customRenderer.link = function(href, title, text) {
  var url = href || '';
  var safeUrl = url.replace(/"/g, '&quot;');
  var lower = url.toLowerCase();
  var mediaType = null;
  // 检测视频/音频扩展名或标记
  if (lower.indexOf('__video') > -1 || lower.indexOf('.mp4') > -1 || lower.indexOf('.mov') > -1 ||
      lower.indexOf('.webm') > -1 || lower.indexOf('.mkv') > -1 || lower.indexOf('.avi') > -1 || lower.indexOf('.3gp') > -1) {
    mediaType = 'video';
  } else if (lower.indexOf('__audio') > -1 || lower.indexOf('.mp3') > -1 || lower.indexOf('.m4a') > -1 ||
             lower.indexOf('.aac') > -1 || lower.indexOf('.wav') > -1 || lower.indexOf('.ogg') > -1 || lower.indexOf('.opus') > -1) {
    mediaType = 'audio';
  }
  if (mediaType === 'video') {
    return '<div class="md-media-wrapper md-video-wrapper md-media" data-media-url="' + safeUrl + '" data-media-type="video">' +
      '<video class="md-video" data-media-url="' + safeUrl + '" data-media-type="video" src="' + safeUrl + '" preload="metadata" playsinline webkit-playsinline muted></video>' +
      '<div class="md-video-play"><i class="fa-solid fa-play"></i></div>' +
      '<div class="md-media-hint">点击全屏播放</div>' +
      '</div>';
  }
  if (mediaType === 'audio') {
    return '<div class="md-media-wrapper md-audio-wrapper">' +
      '<audio class="md-audio md-media" data-media-url="' + safeUrl + '" data-media-type="audio" src="' + safeUrl + '" preload="metadata" controls></audio>' +
      '</div>';
  }
  // 普通链接：使用默认渲染
  if (origLinkRenderer) return origLinkRenderer.call(this, href, title, text);
  return '<a href="' + safeUrl + '" target="_blank" rel="noopener">' + (text || safeUrl) + '</a>';
};

marked.setOptions({
  renderer: customRenderer,
  breaks: true,
  gfm: true,
  headerIds: false,
  mangle: false
});


// 「我的」首屏聚合缓存（模块级，切 tab / 重进页面都还在）
// 目的：① 再进「我的」先渲染上次的数据，不出现「0 帖子 / 0 关注」闪一下；
//       ② 10s 内连续切换 tab 不重复请求（弱网下少几次往返）。
// 之后再进来走「先渲染缓存 + 后台静默刷新」，改了封面/资料最多晚一次刷新就能看到。
var _mineOverviewCache = { at: 0, user_id: '', data: null };
var MINE_OVERVIEW_TTL = 10 * 1000;
// 列表（我的帖子 / 收藏）最近一次拉取时间：与名片同一套 TTL，避免快速切 tab 反复请求
var _mineListsAt = 0;

export default {
  name: 'Community',
  mixins: [cloudPickerReceiver],
  components: { AppNavBar: AppNavBar, UserAvatar: UserAvatar, ConfirmDialog: ConfirmDialog, CloudImagePicker: CloudImagePicker, ImagePreview: ImagePreview, FollowListSheet: FollowListSheet, MarketStreet: MarketStreet },
  data: function() {
    return {
      tabs: [
        { key: 'forum', label: '论坛', icon: 'fa-solid fa-comments' },
        { key: 'market', label: '集市', icon: 'fa-solid fa-store' },
        { key: 'food', label: '美食榜', icon: 'fa-solid fa-utensils' },
        { key: 'hot', label: '热事榜', icon: 'fa-solid fa-fire' },
        { key: 'mine', label: '我的', icon: 'fa-solid fa-user' }
      ],
      activeTab: 'forum',
      currentPostId: null,
      showFullDetail: false,
      commentText: '',
      replyToUser: '',
      loading: false,
      foodLoading: false,
      hotLoading: false,
      featuredLoading: false,
      featuredPosts: [],
      searchKeyword: '',
      isSearching: false,
      showPostModal: false,
      showPostPreview: false,
      showEmojiPicker: false,
      showCloudPicker: false,
      commentCloudTarget: 'post', // 云盘选择目标：'post'(发帖) / 'comment'(评论)
      // 评论工具栏
      commentEmojiOpen: false,
      // 图片预览
      showImagePreview: false,
      imagePreviewUrl: '',
      mediaPreviewType: 'image',
      // 图片长按菜单
      showImageMenu: false,
      imageMenuPos: { x: 0, y: 0 },
      imageMenuUrl: '',
      imageMenuType: 'image',
      mdLongPressTimer: null,
      mdLongPressTriggered: false,
      newPost: { content: '', title: '', groupIds: [], isAnonymous: false, type: 'forum', tags: [], foodForm: { dish_name: '', canteen: '', window: '' }, hotForm: { title: '', location: '' }, pollForm: { title: '', options: ['', ''], allowMultiple: false, maxChoices: 1 }, surveyForm: { title: '', questions: [{ question: '', type: 'text', options: [] }] } },
      showCreateFood: false,
      foodForm: { dish_name: '', canteen: '', window: '', reason: '' },
      showCreateHot: false,
      hotForm: { title: '', detail: '', location: '' },
      myStats: {},
      // 「我的」页名片（与 /profile/:id 同源：封面走 /api/user/cover，关注数走 /api/user/follow）
      myCover: { has_cover: false, hash: '', url: '' },
      myCoverFailed: false,
      // 封面图片是否已加载完成：加载中先垫 deterministic 渐变兜底，完成再淡入
      myCoverLoaded: false,
      // 头像数据随首屏聚合一起到，直接喂给 UserAvatar（不再单独打 avatar/batch）
      myAvatar: null,
      myFollow: { followers: 0, following_count: 0 },
      myLevelInfo: null,
      // 首屏聚合的加载态：有缓存时不显示骨架（避免"数据闪回 0 再跳"）
      overviewLoaded: false,
      overviewLoading: false,
      // 我的帖子筛选：/my/posts 是**精确类型**匹配（forum 不含 poll/survey），
      // 所以这里给的是真实类型，不做主页那套"论坛=forum+poll+survey"的合并
      myPostType: 'all',
      myPostPage: 1,
      myPostsLoading: false,
      bookmarksLoading: false,
      showFollowSheet: false,
      followDirection: 'followers',
      showConfirm: false,
      confirmData: { title: '', message: '', action: null },
      sortMode: 'latest',
      // 论坛视图：默认双列图文流，记忆用户的瀑布流 / 列表选择
      forumView: (function() { try { return localStorage.getItem('classintra_community_forum_view') === 'list' ? 'list' : 'waterfall'; } catch (e) { return 'waterfall'; } })(),
      // 视口尺寸变化计数：waterfallColumns 依赖非响应式的 window.innerWidth，靠它触发重算
      viewportTick: 0,
      postsPage: 1,
      postsHasMore: true,
      postsLoadingMore: false,
      selectedTag: '',
      tagInput: '',
      bookmarkPosts: [],
      userLevels: {},
      pullRefreshY: 0,
      isPulling: false,
      isRefreshing: false,
      pullStartY: 0,
      maxContentLength: 0,
      pollMultiSelections: {},
      pollSingleSelections: {},
      surveyAnswers: {},
      showResultsPanel: false,
      resultsPostId: null,
      resultsData: null,
      resultsLoading: false,
      emojiList: filterRenderable([
        '😀','😂','🤣','😊','😍','🥰','😘','😜','🤔','😏',
        '😢','😭','😤','🤯','😱','🥳','😴','🤗','🤩','😎',
        '👍','👎','👏','🙌','🤝','💪','✌️','🤞','👋','🫶',
        '❤️','🧡','💛','💚','💙','💜','🖤','💔','💯','🔥',
        '⭐','🌟','✨','🎉','🎊','🏆','🎯','💡','📌','🔔'
      ]),
    };
  },
  computed: {
    currentUser: function() {
      return this.$store.state.auth.user;
    },
    // ── 「我的」名片 ──────────────────────────────────────────────
    myUserId: function() {
      return (this.currentUser && this.currentUser.user_id) || '';
    },
    myName: function() {
      return (this.currentUser && this.currentUser.net_name) || '';
    },
    isAdminUser: function() {
      return !!this.$store.getters['auth/isAdmin'];
    },
    myOfficerTitle: function() {
      var info = this.myLevelInfo || {};
      // 职务名来自 level/batch-levels（与主页徽章同源），别从 auth.user 猜
      return info.officer_title || '';
    },
    myLevelIconUrl: function() {
      var info = this.myLevelInfo;
      if (!info || !info.show_level_community || info.level === undefined || info.level === null) return '';
      return '/resources/public/level/Lv' + info.level + '.svg';
    },
    myCoverGradient: function() {
      return coverGradient(this.myUserId);
    },
    myShowRealName: function() {
      var p = this.profile || {};
      // overview 的 profile 是**隐私过滤后**的形状：hide_real_name 平铺成布尔，
      // 不再下发 privacy_settings 对象本体（给别人看时不能泄漏哪些字段被设了私密）
      return !!(this.currentUser && this.currentUser.real_name) && !p.hide_real_name;
    },
    myPostFilters: function() {
      return [
        { key: 'all', label: '全部' },
        { key: 'forum', label: '论坛' },
        { key: 'food', label: '美食' },
        { key: 'hot', label: '热事' },
        { key: 'poll', label: '投票' },
        { key: 'survey', label: '问卷' }
      ];
    },
    myPostHasMore: function() {
      return this.myPosts.length < this.myPostsTotal;
    },
    // 超能岛浏览器是否启用（per-user browser_enabled，Admin → 用户列表 → 编辑用户）
    // 禁用时社区中的链接以纯文本显示，不可点击
    browserEnabled: function() {
      var user = this.$store && this.$store.state && this.$store.state.auth && this.$store.state.auth.user;
      return !!(user && user.info && user.info.browser_enabled);
    },
    // 食堂列表：部署方在 setup 页配置（服务端 /community/config 下发），不在代码里写死
    canteens: function() {
      return this.$store.state.community.canteens;
    },
    // 当前长按菜单的图片是否可转存到云盘（仅本站图片）
    canSaveMenuMedia: function() {
      var url = this.imageMenuUrl || '';
      return url.indexOf('/api/cloud/files/') === 0 || url.indexOf('/resources/') === 0 || url.indexOf('/api/photos/') === 0;
    },
    menuMediaLabel: function() {
      var t = this.imageMenuType;
      if (t === 'video') return '查看视频';
      if (t === 'audio') return '查看音频';
      return '查看图片';
    },
    menuMediaIcon: function() {
      var t = this.imageMenuType;
      if (t === 'video') return 'fa-video';
      if (t === 'audio') return 'fa-music';
      return 'fa-image';
    },
    canViewAnonymous: function() {
      var user = this.$store.state.auth.user;
      if (!user) return false;
      if (user.is_admin === 1) return true;
      if (user.role === 'officer') {
        var perms = [];
        if (typeof user.officer_permissions === 'string') {
          try { perms = JSON.parse(user.officer_permissions); } catch (e) { return false; }
        } else if (Array.isArray(user.officer_permissions)) {
          perms = user.officer_permissions;
        }
        return perms.indexOf('manage_community') !== -1;
      }
      return false;
    },
    posts: function() { return this.$store.state.community.posts; },
    comments: function() { return this.$store.state.community.comments; },
    foodRanking: function() { return this.$store.state.community.foodRanking; },
    hotRanking: function() { return this.$store.state.community.hotRanking; },
    myPosts: function() { return this.$store.state.community.myPosts; },
    myPostsTotal: function() { return this.$store.state.community.myPostsTotal; },
    groups: function() { return this.$store.state.community.groups; },
    currentPost: function() { return this.$store.state.community.currentPost; },
    profile: function() { return this.$store.state.community.profile; },
    tagList: function() { return this.$store.state.community.tagList; },
    canManageFeatured: function() {
      var user = this.currentUser;
      if (!user) return false;
      if (user.is_admin === 1) return true;
      if (user.role === 'officer') {
        var perms = [];
        if (typeof user.officer_permissions === 'string') {
          try { perms = JSON.parse(user.officer_permissions); } catch (e) { return false; }
        } else if (Array.isArray(user.officer_permissions)) {
          perms = user.officer_permissions;
        }
        return perms.indexOf('manage_community') !== -1;
      }
      return false;
    },
    bookmarks: function() { return this.$store.state.community.bookmarks; },
    bookmarkTotal: function() { return this.$store.state.community.bookmarksTotal; },
    canSubmitPost: function() {
      if (this.newPost.type === 'poll') {
        return this.newPost.pollForm.title.trim() && this.newPost.pollForm.options.filter(function(o) { return o.trim(); }).length >= 2;
      }
      if (this.newPost.type === 'survey') {
        return this.newPost.surveyForm.title.trim() && this.newPost.surveyForm.questions.filter(function(q) { return q.question.trim(); }).length >= 1;
      }
      if (!this.newPost.content.trim()) return false;
      if (this.newPost.type === 'food' && (!this.newPost.foodForm.dish_name.trim() || !this.newPost.foodForm.canteen)) return false;
      if (this.newPost.type === 'hot' && !this.newPost.hotForm.title.trim()) return false;
      return true;
    },
    // 两列为图文与交互内容留足宽度；小屏和列表视图使用单列，不改动帖子数据。
    waterfallColumns: function() {
      void this.viewportTick;
      if (this.forumView === 'list') return [this.displayPosts.slice()];
      var n = typeof window !== 'undefined' && window.innerWidth >= 760 ? 2 : 1;
      var cols = [];
      for (var i = 0; i < n; i++) cols.push([]);
      for (var j = 0; j < this.displayPosts.length; j++) {
        cols[j % n].push(this.displayPosts[j]);
      }
      return cols;
    },
    displayPosts: function() {
      var list;
      if (this.sortMode === 'featured') {
        list = this.featuredPosts;
      } else if (this.isSearching) {
        list = this.$store.state.community.searchResults;
      } else {
        list = this.posts;
      }
      if (this.selectedTag) {
        var tag = this.selectedTag;
        return list.filter(function(post) {
          return post.tags && post.tags.indexOf(tag) !== -1;
        });
      }
      return list;
    },
    commentTree: function() {
      var comments = this.comments.map(function(c) { return Object.assign({}, c, { replies: [] }); });
      var map = {};
      var roots = [];
      var i, comment, parentId;
      for (i = 0; i < comments.length; i++) {
        comment = comments[i];
        map[comment.id] = comment;
      }
      for (i = 0; i < comments.length; i++) {
        comment = comments[i];
        parentId = comment.parent_id;
        if (parentId && map[parentId]) {
          comment.parent_author = map[parentId].net_name || '用户';
          map[parentId].replies.push(comment);
        } else {
          roots.push(comment);
        }
      }
      return roots;
    },
    contentCharCount: function() {
      return (this.newPost.content || '').length;
    },
    isContentOverLimit: function() {
      return this.maxContentLength > 0 && this.contentCharCount > this.maxContentLength;
    },
    previewTitle: function() {
      if (this.newPost.type === 'food') return this.newPost.foodForm.dish_name;
      if (this.newPost.type === 'hot') return this.newPost.hotForm.title;
      if (this.newPost.type === 'forum' && this.newPost.title) return this.newPost.title;
      return '';
    },
    pullRefreshStyle: function() {
      if (this.pullRefreshY > 0) {
        return { transform: 'translateY(' + Math.min(this.pullRefreshY, 80) + 'px)', transition: this.isPulling ? 'none' : 'transform var(--duration-slow) var(--ease-standard)' };
      }
      return { transform: 'translateY(0)', transition: 'transform var(--duration-slow) var(--ease-standard)' };
    }
  },
  watch: {
    // 焦点绑定随各自业务开关释放，Escape 只执行取消路径。
    showResultsPanel: function(active) {
      bindControlledDialog(this, 'showResultsPanel', active, 'resultsDialog', this.closeResults);
    },
    showPostModal: function(active) {
      bindControlledDialog(this, 'showPostModal', active, 'postDialog', function() { this.showPostModal = false; });
    },
    showCreateFood: function(active) {
      bindControlledDialog(this, 'showCreateFood', active, 'foodDialog', function() { this.showCreateFood = false; });
    },
    showCreateHot: function(active) {
      bindControlledDialog(this, 'showCreateHot', active, 'hotDialog', function() { this.showCreateHot = false; });
    },
    showConfirm: function(active) {
      bindControlledDialog(this, 'showConfirm', active, 'confirmDialog', this.cancelConfirm);
    },
    activeTab: function(val) {
      // 书签/帖子都由 loadMyData 统一处理（含 10s 去抖），这里不要再单独拉一次
      if (val === 'mine') { this.loadMyData(); }
      else if (val === 'food') { this.foodLoading = true; this.$store.dispatch('community/fetchFoodRanking').finally(function() { this.foodLoading = false; }.bind(this)); }
      else if (val === 'hot') { this.hotLoading = true; this.$store.dispatch('community/fetchHotRanking').finally(function() { this.hotLoading = false; }.bind(this)); }
    }
  },
  created: function() {
    var self = this;
    self.initData();
    // 钱包等入口可以 /community?tab=market 直接把学生送到集市
    if (self.$route.query.tab === 'market') { self.activeTab = 'market'; }
    window.addEventListener('resize', self.onViewportResize);
    // 拉取部署方可配置项（食堂列表）；失败静默回落内置默认值
    self.$store.dispatch('community/fetchConfig');
    self.setupWSListeners();
    var postId = self.$route.query.post;
    if (postId) {
      self.$nextTick(function() {
        self.openPost(parseInt(postId, 10));
        self.$router.replace({ query: {} }).catch(function() {});
      });
    }
    var sharePlaylist = self.$route.query.sharePlaylist;
    if (sharePlaylist) {
      try {
        var plData = JSON.parse(decodeURIComponent(sharePlaylist));
        self.$nextTick(function() {
          self.showPlaylistSharePost(plData);
          self.$router.replace({ query: {} }).catch(function() {});
        });
      } catch (e) {}
    }
    // 浏览器分享胶囊预填：从超能岛浏览器分享视频到社区，打开发帖弹窗并预填富文本内容
    // 支持 title/pic/owner query 时生成带标题、封面、作者的视频卡片 markdown
    var shareLink = self.$route.query.shareLink;
    var prefillText = self.$route.query.prefill;
    if (prefillText) {
      try {
        self.newPost.content = decodeURIComponent(prefillText);
        self.showPostModal = true;
        self.showPostPreview = false;
        self.$router.replace({ query: {} }).catch(function() {});
      } catch (e) {}
    }
    if (shareLink) {
      try {
        var linkUrl = decodeURIComponent(shareLink);
        var shareTitle = self.$route.query.title ? decodeURIComponent(self.$route.query.title) : '';
        var sharePic = self.$route.query.pic ? decodeURIComponent(self.$route.query.pic) : '';
        var shareOwner = self.$route.query.owner ? decodeURIComponent(self.$route.query.owner) : '';
        self.$nextTick(function() {
          self.openCreatePost();
          // 组装富文本帖子内容
          var parts = [];
          if (sharePic) {
            parts.push('![](' + sharePic + ')');
            parts.push('');
          }
          if (shareTitle) {
            parts.push('## ' + shareTitle);
            parts.push('');
          }
          parts.push(linkUrl);
          if (shareOwner) {
            parts.push('');
            parts.push('UP主：' + shareOwner);
          }
          self.newPost.content = parts.join('\n');
          if (shareTitle) self.newPost.title = shareTitle;
          self.$router.replace({ query: {} }).catch(function() {});
        });
      } catch (e) {}
    }
  },
  beforeDestroy: function() {
    releaseControlledDialogs(this);
    window.removeEventListener('resize', this.onViewportResize);
    this.cleanupWSListeners();
  },
  methods: {
    // === 图片预览与长按菜单 ===
    // 判断指定作者是否为班管/班干（基于 userLevels 缓存）
    // 班管/班干发的帖子，其超链接所有人都可以直接打开
    isAuthorClassAdmin: function(authorUserId) {
      if (!authorUserId) return false;
      var info = this.userLevels[authorUserId];
      if (!info) return false;
      return info.role === 'admin' || info.role === 'officer';
    },
    onMarkdownClick: function(e) {
      var target = e.target;
      // 跳过音频原生控件点击（音频保留 controls）
      if (target.tagName === 'AUDIO') return;
      // 通用应用卡片：按 app 名解析路由，payload 里的 action 必须落在该应用路由下
      var appCardEl = target.closest ? target.closest('[data-ci-card]') : null;
      if (appCardEl) {
        e.preventDefault();
        e.stopPropagation();
        var card = decodeAppCardMarker(appCardEl.getAttribute('data-ci-card'));
        if (!card) return;
        if (isAppCardExpired(card, Date.now())) {
          this.$store.commit('toast/SHOW_TOAST', { message: '卡片已过期', type: 'info' });
          return;
        }
        var meta = resolveAppCardMeta(card.app);
        if (!meta.installed) {
          this.$store.commit('toast/SHOW_TOAST', { message: '应用未安装或已停用', type: 'error' });
          return;
        }
        var action = buildAppCardAction(card, meta.route);
        if (!action) {
          this.$store.commit('toast/SHOW_TOAST', { message: '卡片暂不可用', type: 'error' });
          return;
        }
        var pushed = this.$router.push(action);
        if (pushed && typeof pushed.catch === 'function') pushed.catch(function() {});
        return;
      }
      // 链接点击：拦截并跳转到超能岛浏览器
      // 规则：浏览者有 browser_enabled 可打开任意链接；
      //       否则，仅当链接所在内容作者为班管/班干时可打开（隐藏地址栏）
      var linkEl = target.closest ? target.closest('a') : null;
      if (linkEl && linkEl.tagName === 'A') {
        var authorAdmin = linkEl.getAttribute('data-author-admin') === '1';
        var viewerCanOpen = this.browserEnabled || authorAdmin;
        if (!viewerCanOpen) {
          // 无权限：阻止默认行为并提示
          e.preventDefault();
          e.stopPropagation();
          this.$store.commit('toast/SHOW_TOAST', { message: '你没有权限打开链接', type: 'error' });
          return;
        }
        var href = linkEl.getAttribute('href') || '';
        // 仅拦截外部链接（http/https），内部路由不动
        if (/^https?:\/\//i.test(href)) {
          e.preventDefault();
          e.stopPropagation();
          var url = '/browser?url=' + encodeURIComponent(href) + '&fullscreen=1';
          // 作者班管但浏览者无浏览器权限时，隐藏地址栏
          if (!this.browserEnabled && authorAdmin) url += '&noaddr=1';
          this.$router.push(url);
        }
        return;
      }
      // 向上查找最近的 md-media 元素（支持视频包裹器和图片）
      var mediaEl = target.closest ? target.closest('.md-media') : null;
      if (!mediaEl && target.classList && target.classList.contains('md-media')) {
        mediaEl = target;
      }
      if (mediaEl) {
        if (this.mdLongPressTriggered) {
          this.mdLongPressTriggered = false;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        var url = mediaEl.getAttribute('data-media-url') || mediaEl.getAttribute('data-preview-url') || mediaEl.src;
        var type = mediaEl.getAttribute('data-media-type') || 'image';
        this.previewMedia({ url: url, type: type });
      }
    },
    onMarkdownTouchStart: function(e) {
      var self = this;
      var touch = e.touches[0];
      var target = document.elementFromPoint(touch.clientX, touch.clientY);
      // 检测是否触摸在媒体元素上（图片/视频/音频）
      var mediaEl = null;
      while (target && target !== e.currentTarget) {
        if (target.classList && target.classList.contains('md-media')) {
          mediaEl = target;
          break;
        }
        target = target.parentNode;
      }
      if (!mediaEl) return;
      var url = mediaEl.getAttribute('data-media-url') || mediaEl.getAttribute('data-preview-url') || mediaEl.src;
      var mediaType = mediaEl.getAttribute('data-media-type') || 'image';
      if (self.mdLongPressTimer) {
        clearTimeout(self.mdLongPressTimer);
        self.mdLongPressTimer = null;
      }
      self.mdLongPressTriggered = false;
      self.mdLongPressTimer = setTimeout(function() {
        // 长按：显示媒体菜单
        self.mdLongPressTriggered = true;
        var x = touch.clientX;
        var y = touch.clientY;
        var menuWidth = 160;
        var menuHeight = 120;
        if (x + menuWidth > window.innerWidth) x = window.innerWidth - menuWidth - 8;
        if (y + menuHeight > window.innerHeight) y = window.innerHeight - menuHeight - 8;
        self.imageMenuUrl = url;
        self.imageMenuType = mediaType;
        self.imageMenuPos = { x: x, y: y };
        self.showImageMenu = true;
      }, 600);
    },
    onMarkdownTouchMove: function() {
      // 手指移动即取消长按（避免滚动/拖动误触发菜单）
      if (this.mdLongPressTimer) {
        clearTimeout(this.mdLongPressTimer);
        this.mdLongPressTimer = null;
      }
    },
    onMarkdownTouchEnd: function() {
      // 手指抬起：若长按未触发则清除定时器，让 click 正常进入预览
      if (this.mdLongPressTimer) {
        clearTimeout(this.mdLongPressTimer);
        this.mdLongPressTimer = null;
      }
    },
    // ===== 帖子封面（单图右置卡片模式） =====
    postCover: function(post) {
      var c = String(post.content || '');
      var m = c.match(/\[cloud-img:([a-f0-9]{64}(?:\.\w+)?)\]/);
      if (m) return '/api/cloud/files/' + m[1] + '?w=720';
      var m2 = c.match(/!\[[^\]]*\]\(([^)\s]+\.(?:png|jpe?g|webp|gif)[^)\s]*)\)/i);
      if (m2) return m2[1];
      var m3 = c.match(/(https?:\/\/[^\s"'<>]+\.(?:png|jpe?g|webp|gif))/i);
      return m3 ? m3[1] : '';
    },
    // 分帧追加一页帖子。每帧只插 2 条（原来 4 条）：一张卡片带正文/图片，
    // 4 条在同帧里 patch 完在弱机上就是 100ms+ 的长任务，正好抵在手指滑动的那一下。
    // 仍用 rAF（而不是空闲回调）：滚动中空闲窗口可能等到 200ms 才来，内容会一段段冒出来。
    _appendPostsChunked: function(posts) {
      var self = this;
      if (!posts || !posts.length) { self.postsLoadingMore = false; return; }
      var i = 0;
      var CHUNK = 2;
      var step = function() {
        var chunk = posts.slice(i, i + CHUNK);
        i += CHUNK;
        self.$store.commit('community/APPEND_POSTS', chunk);
        if (i < posts.length) requestAnimationFrame(step);
        else self.postsLoadingMore = false;
      };
      requestAnimationFrame(step);
    },
    previewMedia: function(media) {
      if (typeof media === 'string') {
        this.imagePreviewUrl = media;
        this.mediaPreviewType = 'image';
      } else {
        this.imagePreviewUrl = media.url;
        this.mediaPreviewType = media.type || 'image';
      }
      this.showImagePreview = true;
    },
    previewImage: function(url) {
      this.previewMedia({ url: url, type: 'image' });
    },
    closeImagePreview: function() {
      this.showImagePreview = false;
      this.imagePreviewUrl = '';
    },
    previewImageFromMenu: function() {
      var url = this.imageMenuUrl;
      this.closeImageMenu();
      this.previewImage(url);
    },
    closeImageMenu: function() {
      this.showImageMenu = false;
      this.imageMenuUrl = '';
    },
    saveMenuImageToCloud: function() {
      var self = this;
      var url = self.imageMenuUrl;
      if (!url) return;
      var typeLabel = self.imageMenuType === 'video' ? '视频' : (self.imageMenuType === 'audio' ? '音频' : '图片');
      self.closeImageMenu();
      api.post('/cloud/save-from-url', { url: url }).then(function(res) {
        if (res.data.code === 200) {
          self.$store.commit('toast/SHOW_TOAST', { message: typeLabel + '已转存到云盘', type: 'success' });
        } else {
          self.$store.commit('toast/SHOW_TOAST', { message: res.data.message || '转存失败', type: 'error' });
        }
      }).catch(function(err) {
        console.error('转存' + typeLabel + '失败:', err);
        self.$store.commit('toast/SHOW_TOAST', { message: '转存失败，请重试', type: 'error' });
      });
    },
    setupWSListeners: function() {
      var self = this;
      self._wsCommunityHandler = function(data) {
        if (!data || !data.action) return;
        if (data.action === 'create_post' && data.post) {
          if (self.activeTab === 'forum') {
            self.initData();
          } else if (self.activeTab === 'food') {
            self.$store.dispatch('community/fetchFoodRanking');
          } else if (self.activeTab === 'hot') {
            self.$store.dispatch('community/fetchHotRanking');
          }
        } else if (data.action === 'create_comment' && data.comment) {
          if (self.currentPost && self.currentPost.id === data.comment.post_id) {
            self.$store.dispatch('community/fetchComments', data.comment.post_id);
            self.$set(self, 'currentPost', Object.assign({}, self.currentPost, { comment_count: (self.currentPost.comment_count || 0) + 1 }));
          }
        } else if (data.action === 'create_like' && data.like) {
          if (data.like.target_type === 'post' && self.currentPost) {
            if (String(self.currentPost.id) === String(data.like.target_id)) {
              self.$set(self, 'currentPost', Object.assign({}, self.currentPost, { like_count: (self.currentPost.like_count || 0) + 1 }));
            }
          } else if (data.like.target_type === 'comment') {
            var comments = self.$store.state.community.comments;
            for (var i = 0; i < comments.length; i++) {
              if (String(comments[i].id) === String(data.like.target_id)) {
                self.$set(comments, i, Object.assign({}, comments[i], { like_count: (comments[i].like_count || 0) + 1 }));
                break;
              }
            }
          }
        } else if (data.action === 'delete_post' && data.post_id) {
          if (self.currentPost && self.currentPost.id === data.post_id) {
            self.$store.commit('community/SET_CURRENT_POST', null);
            self.currentPostId = null;
            self.showFullDetail = false;
          }
          self.initData();
        } else if (data.action === 'delete_like' && data.like) {
          if (data.like.target_type === 'post' && self.currentPost) {
            if (String(self.currentPost.id) === String(data.like.target_id)) {
              self.$set(self, 'currentPost', Object.assign({}, self.currentPost, { like_count: Math.max(0, (self.currentPost.like_count || 0) - 1) }));
            }
          }
        }
      };
      wsManager.on('community_event', self._wsCommunityHandler);
    },
    cleanupWSListeners: function() {
      if (this._wsCommunityHandler) {
        wsManager.off('community_event', this._wsCommunityHandler);
      }
    },
    loadUserLevels: function(posts) {
      var self = this;
      if (!posts || posts.length === 0) return;
      var userIds = [];
      for (var i = 0; i < posts.length; i++) {
        var uid = posts[i].user_id;
        if (uid && !posts[i].is_anonymous && userIds.indexOf(uid) === -1 && !self.userLevels[uid]) {
          userIds.push(uid);
        }
      }
      if (userIds.length === 0) return;
      api.get('/level/batch-levels', { params: { user_ids: userIds.join(',') } }).then(function(response) {
        var data = response.data && response.data.data;
        if (data) {
          for (var j = 0; j < userIds.length; j++) {
            var id = userIds[j];
            if (data[id] !== undefined) {
              self.$set(self.userLevels, id, {
                level: data[id].level || 0,
                show_level_community: !!data[id].show_level_community,
                role: data[id].role || '',
                officer_title: data[id].officer_title || ''
              });
            }
          }
        }
      }).catch(function() {
      });
    },
    initData: function() {
      var self = this;
      self.postsPage = 1;
      self.loading = true;
      self.$store.dispatch('community/fetchPosts', { page: 1, sort: self.sortMode }).then(function() {
        self.loading = false;
        self.postsHasMore = self.posts.length >= 10;
        self.loadUserLevels(self.posts);
      });
      self.$store.dispatch('community/fetchGroups');
    },
    changeSort: function(mode) {
      this.sortMode = mode;
      this.postsPage = 1;
      var self = this;
      if (mode === 'featured') {
        if (self.featuredPosts.length === 0) {
          self.loading = true;
          self.loadFeaturedPosts();
        }
      } else {
        this.loading = true;
        this.$store.dispatch('community/fetchPosts', { page: 1, sort: mode }).then(function() {
          self.loading = false;
          self.postsHasMore = self.posts.length >= 10;
            self.loadUserLevels(self.posts);
        });
      }
    },
    setForumView: function(mode) {
      if (mode !== 'waterfall' && mode !== 'list') return;
      this.forumView = mode;
      try { localStorage.setItem('classintra_community_forum_view', mode); } catch (e) {}
    },
    onViewportResize: function() {
      this.viewportTick++;
    },
    onPostsScroll: function(event) {
      // 2026-11-02 性能：滚动事件每帧可达数次，原实现每次都读 scrollTop/scrollHeight
      // （图片刚解码时布局脏 → 每次读都强制 reflow，6x 降频下 self time 855ms/3s）。
      // 改为 rAF 合帧：一帧最多读一次，触底判定逻辑不变。
      var self = this;
      this._postsScrollTarget = event.target;
      this._scrollActive = true;
      if (this._scrollIdleTimer) clearTimeout(this._scrollIdleTimer);
      this._scrollIdleTimer = setTimeout(function() {
        self._scrollIdleTimer = null;
        self._scrollActive = false;
      }, 250);
      if (this._postsScrollRaf) return;
      this._postsScrollRaf = requestAnimationFrame(function() {
        self._postsScrollRaf = 0;
        var container = self._postsScrollTarget;
        if (!container) return;
        if (container.scrollTop + container.clientHeight >= container.scrollHeight - 100) {
          if (!self.postsLoadingMore && self.postsHasMore) {
            self.loadMorePosts();
          }
        }
      });
    },
    loadMorePosts: function() {
      var self = this;
      if (self.postsLoadingMore || !self.postsHasMore) return;
      self.postsPage++;
      self.postsLoadingMore = true;
      self.$store.dispatch('community/fetchPostsPage', { page: self.postsPage, sort: self.sortMode, raw: true }).then(function(result) {
        self.postsHasMore = !!(result && result.has_more);
        // 分帧插入：一次 4 条，避免「插入 10 张卡片」在弱设备上合成一个长任务
        self._appendPostsChunked((result && result.posts) || []);
      }).catch(function() {
        self.postsLoadingMore = false;
        self.postsHasMore = false;
      });
    },
    likeComment: function(comment) {
      var self = this;
      var wasLiked = !!comment.liked;
      var data = { target_type: 'comment', target_id: comment.id };
      if (wasLiked) { data.liked = true; }
      this.$store.dispatch('community/toggleLike', data).then(function() {
        self.$set(comment, 'liked', !wasLiked);
        self.$set(comment, 'like_count', (comment.like_count || 0) + (wasLiked ? -1 : 1));
      }).catch(function(err) {
        var msg = '操作失败';
        if (err.response && err.response.data && err.response.data.message) { msg = err.response.data.message; }
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    replyToComment: function(comment) {
      this.replyToUser = comment.net_name || '用户';
      this.commentText = '@' + this.replyToUser + ' ';
      this.$nextTick(function() {
        var el = document.querySelector('.detail-comment-input');
        if (!el) el = document.querySelector('.comment-input');
        if (el) el.focus();
      });
    },
    clearReplyTo: function() {
      this.replyToUser = '';
      if (this.commentText.indexOf('@') === 0) {
        var spaceIdx = this.commentText.indexOf(' ');
        if (spaceIdx !== -1) {
          this.commentText = this.commentText.substring(spaceIdx + 1);
        }
      }
    },
    loadMyData: function() {
      var self = this;
      var uid = self.myUserId;

      // ① 名片：有缓存先渲染（不闪 0），再决定要不要后台刷新
      var hit = (_mineOverviewCache.data && _mineOverviewCache.user_id === uid)
        ? _mineOverviewCache.data
        : null;
      if (hit) {
        self.applyMineOverview(hit);
        self.overviewLoaded = true;
      }
      self.overviewLoading = !hit;
      var fresh = hit && (Date.now() - _mineOverviewCache.at < MINE_OVERVIEW_TTL);
      if (!fresh) self.fetchMineOverview();

      // ② 列表：store 里已有数据会直接显示，这里只是后台刷新
      //    10s 内连续切换 tab 就跳过 —— 快速来回点不产生任何请求（发帖/删帖后会显式重置）
      var listsFresh = Date.now() - _mineListsAt < MINE_OVERVIEW_TTL;
      if (listsFresh) return;
      self.myPostPage = 1;
      self.myPostsLoading = true;
      self.bookmarksLoading = true;
      // type 传 'all' 时后端 isValidType 判否 → 等价于不加类型条件，不用前端特判
      self.$store.dispatch('community/fetchMyPosts', { page: 1, type: self.myPostType })
        .finally(function() { self.myPostsLoading = false; });
      self.$store.dispatch('community/fetchBookmarks', { page: 1 })
        .finally(function() { self.bookmarksLoading = false; });
      _mineListsAt = Date.now();
    },
    // 首屏聚合：profile / stats / follow / cover / level 一次往返拿全
    fetchMineOverview: function() {
      var self = this;
      if (!self.myUserId) return;
      self.overviewLoading = !self.overviewLoaded;
      return api.get('/community/mine/overview').then(function(res) {
        var d = (res.data && res.data.data) || {};
        _mineOverviewCache = { at: Date.now(), user_id: self.myUserId, data: d };
        self.applyMineOverview(d);
        self.overviewLoaded = true;
      }).catch(function() {
        // 失败时保留已渲染的缓存；真的什么都没有才回到占位态（不谎报 0）
        if (!_mineOverviewCache.data) self.overviewLoaded = false;
      }).finally(function() {
        self.overviewLoading = false;
      });
    },
    applyMineOverview: function(d) {
      if (!d) return;
      if (d.profile) this.$store.commit('community/SET_PROFILE', d.profile);
      this.myStats = d.stats || {};
      this.myFollow = d.follow || { followers: 0, following_count: 0 };
      // 同图静默刷新（SWR）不能重置 loaded：src 不变、浏览器不会再派发 load，
      // 重置了就永远停在渐变兜底上（与 Profile 封面的 syncCoverNatural 同型坑）
      var coverHashChanged = String((d.cover || {}).hash || '') !== String(this.myCover.hash || '');
      this.myCover = d.cover || { has_cover: false, hash: '', url: '' };
      this.myCoverFailed = false;
      this._mineCoverRetry = 0;
      if (coverHashChanged) this.myCoverLoaded = false;
      this.myAvatar = d.avatar || null;
      this.myLevelInfo = d.level || null;
    },
    onMineCoverLoad: function() {
      this.myCoverLoaded = true;
    },
    // 封面加载失败最多重试 2 次（与 /profile/:id 的封面策略对齐）：
    // 云盘图经 relay 偶发抖动，一次失败就永久显示兜底会让用户以为"封面丢了"
    onMineCoverError: function() {
      var self = this;
      self._mineCoverRetry = (self._mineCoverRetry || 0) + 1;
      if (self._mineCoverRetry <= 2 && self.myCover.has_cover && self.myCover.url) {
        setTimeout(function() {
          if (!self.myCover.has_cover) return;
          var base = String(self.myCover.url).split('&r=')[0];
          self.myCover = Object.assign({}, self.myCover, {
            url: base + (base.indexOf('?') > -1 ? '&' : '?') + 'r=' + self._mineCoverRetry
          });
        }, 500 * self._mineCoverRetry);
        return;
      }
      self.myCoverFailed = true;
    },
    invalidateMineOverview: function() {
      _mineOverviewCache = { at: 0, user_id: '', data: null };
    },
    reloadMyFollow: function() {
      var self = this;
      // 关注/取关后计数变了：既更新界面，也让缓存失效（下次进入重新聚合）
      this.invalidateMineOverview();
      api.get('/user/follow/' + self.myUserId).then(function(res) {
        var d = (res.data && res.data.data) || {};
        self.myFollow = { followers: d.followers || 0, following_count: d.following_count || 0 };
      }).catch(function() {});
    },
    setMyPostType: function(key) {
      if (this.myPostType === key) return;
      var self = this;
      this.myPostType = key;
      this.myPostPage = 1;
      this.myPostsLoading = true;
      this.$store.dispatch('community/fetchMyPosts', { page: 1, type: key }).finally(function() {
        self.myPostsLoading = false;
      });
    },
    loadMoreMyPosts: function() {
      if (this.myPostsLoading || !this.myPostHasMore) return;
      var self = this;
      this.myPostPage += 1;
      this.myPostsLoading = true;
      this.$store.dispatch('community/fetchMyPosts', {
        page: this.myPostPage,
        type: this.myPostType,
        append: true
      }).catch(function() {
        // 失败把页码退回去，否则下一次点击会跳过这一页
        self.myPostPage -= 1;
      }).finally(function() {
        self.myPostsLoading = false;
      });
    },
    goMyProfile: function() {
      if (!this.myUserId) return;
      this.$router.push('/profile/' + this.myUserId);
    },
    goEditProfile: function() {
      if (!this.myUserId) return;
      // 编辑面板只保留 /profile 里那一份实例（带 edit=1 直接进编辑态），
      // 避免社区再挂一个 ProfileEditor —— 两份编辑器必然漂移
      this.$router.push('/profile/' + this.myUserId + '?edit=1');
    },
    openFollowSheet: function(direction) {
      this.followDirection = direction === 'following' ? 'following' : 'followers';
      this.showFollowSheet = true;
    },
    switchTab: function(key) { this.activeTab = key; },
    loadFeaturedPosts: function() {
      var self = this;
      self.featuredLoading = true;
      api.get('/community/posts', { params: { type: 'forum', featured: '1', limit: 50 } }).then(function(response) {
        var data = response.data.data || {};
        var posts = data.posts || [];
        self.featuredPosts = posts;
        self.loadUserLevels(self.featuredPosts);
      }).catch(function() {
        self.featuredPosts = [];
      }).finally(function() {
        self.featuredLoading = false;
      });
    },
    toggleFeatured: function(post) {
      var self = this;
      var newFeatured = post.featured ? 0 : 1;
      api.patch('/community/posts/' + post.id + '/featured', { featured: newFeatured }).then(function(response) {
        if (response.data.code === 200) {
          self.$set(post, 'featured', newFeatured);
          self.$store.commit('toast/SHOW_TOAST', { message: newFeatured ? '已设为精选' : '已取消精选', type: 'success' });
          // 更新论坛列表中对应帖子的精选状态
          for (var i = 0; i < self.posts.length; i++) {
            if (self.posts[i].id === post.id) {
              self.$set(self.posts[i], 'featured', newFeatured);
              break;
            }
          }
          if (self.sortMode === 'featured') {
            self.loadFeaturedPosts();
          }
        }
      }).catch(function(err) {
        var msg = '操作失败';
        if (err.response && err.response.data && err.response.data.message) { msg = err.response.data.message; }
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    scrollToComments: function() {
      var target = this.$refs.postComments;
      if (!target) return;
      var reduce = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    },
    selectPost: function(post) {
      this.currentPostId = post.id;
      this.$store.commit('community/SET_CURRENT_POST', post);
      this.$store.commit('community/SET_COMMENTS', []);
      this.$store.dispatch('community/fetchComments', post.id);
      this.showFullDetail = true;
      this.replyToUser = '';
    },
    openPost: function(postId) {
      var self = this;
      if (!postId) return;
      var found = null;
      var posts = self.$store.state.community.posts || [];
      for (var i = 0; i < posts.length; i++) {
        if (posts[i].id === postId) { found = posts[i]; break; }
      }
      if (!found) {
        var food = self.$store.state.community.foodRanking || [];
        for (var j = 0; j < food.length; j++) {
          if (food[j].id === postId) { found = food[j]; break; }
        }
      }
      if (!found) {
        var hot = self.$store.state.community.hotRanking || [];
        for (var k = 0; k < hot.length; k++) {
          if (hot[k].id === postId) { found = hot[k]; break; }
        }
      }
      if (found) {
        self.selectPost(found);
      } else {
        api.get('/community/posts/' + postId).then(function(response) {
          var post = response.data.data;
          if (post) {
            post.is_anonymous = post.anonymous;
            try { post.tags = JSON.parse(post.tags || '[]'); } catch (e) { post.tags = []; }
            self.selectPost(post);
          } else {
            self.$store.commit('toast/SHOW_TOAST', { message: '帖子不存在或已被删除', type: 'error' });
          }
        }).catch(function(err) {
          self.$store.commit('toast/SHOW_TOAST', { message: '帖子不存在或已被删除', type: 'error' });
        });
      }
    },
    selectRankingPost: function(item) {
      var post = Object.assign({}, item, { type: item.type || (item.dish_name ? 'food' : 'hot') });
      this.currentPostId = post.id;
      this.$store.commit('community/SET_CURRENT_POST', post);
      this.$store.commit('community/SET_COMMENTS', []);
      this.$store.dispatch('community/fetchComments', post.id);
      this.showFullDetail = true;
      this.replyToUser = '';
    },
    closeFullDetail: function() {
      this.showFullDetail = false;
      this.replyToUser = '';
    },
    isRemoteUser: function(userId) {
      // 检查是否是其他班（联动了/中继了）的用户
      // 1. 如果 post 有 relayed_from，且 user 是 post 的作者
      if (this.currentPost && this.currentPost.relayed_from && String(this.currentPost.user_id) === String(userId)) {
        return true;
      }
      // 2. 检查远程在线用户列表（来自 chat store 的 WebSocket 推送）
      var remoteUsers = this.$store.state.chat && this.$store.state.chat.remoteOnlineUsers;
      if (remoteUsers && remoteUsers.length) {
        for (var i = 0; i < remoteUsers.length; i++) {
          if (String(remoteUsers[i].user_id) === String(userId)) {
            return true;
          }
        }
      }
      return false;
    },
    isPostOwner: function(post) {
      var user = this.currentUser;
      if (!user) return false;
      if (String(post.user_id) === String(user.user_id)) return true;
      if (this.$store.getters['auth/isAdmin']) return true;
      if (this.$store.getters['auth/canManage']('manage_community')) return true;
      return false;
    },
    formatTime: function(time) {
      if (!time) return '';
      var str = String(time);
      if (str.indexOf('T') === -1) { str = str.replace(' ', 'T'); }
      if (str.indexOf('Z') === -1 && str.indexOf('+') === -1) { str = str + 'Z'; }
      var date = new Date(str);
      if (isNaN(date.getTime())) return '';
      var now = new Date();
      var diff = now - date;
      if (diff < 0) diff = 0;
      if (diff < 60000) return '刚刚';
      if (diff < 3600000) return Math.floor(diff / 60000) + '分钟前';
      if (diff < 86400000) return Math.floor(diff / 3600000) + '小时前';
      if (diff < 604800000) return Math.floor(diff / 86400000) + '天前';
      var m = date.getMonth() + 1;
      var d = date.getDate();
      return m + '月' + d + '日';
    },
    doSearch: function() {
      var self = this;
      var keyword = self.searchKeyword.trim();
      if (!keyword) { self.isSearching = false; return; }
      self.isSearching = true;
      self.loading = true;
      self.$store.dispatch('community/searchPosts', { q: keyword, page: 1 }).then(function() {
        self.loading = false;
      });
    },
    onSearchInput: function() {
      if (!this.searchKeyword.trim()) { this.isSearching = false; }
    },
    clearSearch: function() {
      this.searchKeyword = '';
      this.isSearching = false;
    },
    openCreatePost: function() {
      this.newPost = { content: '', title: '', groupIds: [], isAnonymous: false, type: 'forum', tags: [], foodForm: { dish_name: '', canteen: '', window: '' }, hotForm: { title: '', location: '' }, pollForm: { title: '', options: ['', ''], allowMultiple: false, maxChoices: 1 }, surveyForm: { title: '', questions: [{ question: '', type: 'text', options: [] }] } };
      this.tagInput = '';
      this.showPostModal = true;
      this.showPostPreview = false;
      this.showEmojiPicker = false;
    },
    insertEmoji: function(emoji) {
      this.newPost.content = this.newPost.content + emoji;
    },
    onCloudImageSelect: function(file) {
      // 按类型分支插入：图片用 ![]()，音视频用 []()（customRenderer.link 渲染播放器）
      var type = file.mime_type
        ? (file.mime_type.indexOf('image/') === 0 ? 'image' : file.mime_type.indexOf('video/') === 0 ? 'video' : file.mime_type.indexOf('audio/') === 0 ? 'audio' : 'other')
        : getMediaTypeByName(file.name);
      if (type === 'other') type = getMediaTypeByName(file.name);
      // URL 附加扩展名，便于渲染器识别媒体类型
      var baseUrl = file.url || ('/api/cloud/files/' + encodeURIComponent(file.hash || file.name));
      var displayName = file.display_name || file.name;
      var ext = '';
      var dotIdx = displayName.lastIndexOf('.');
      if (dotIdx > -1) ext = displayName.substring(dotIdx);
      var url = baseUrl.indexOf('.') === -1 ? baseUrl + ext : baseUrl;
      // 图片附加缩放参数，加快加载
      if (type === 'image' && url.indexOf('?w=') === -1) url += '?w=800';
      var md = type === 'image' ? '![' + displayName + '](' + url + ')' : '[' + displayName + '](' + url + ')';
      if (this.commentCloudTarget === 'comment') {
        this.commentText += md;
      } else {
        // 帖子里插入的云盘图前置：第一张图即封面（信息流封面取帖子首图）
        this.newPost.content = md + (this.newPost.content ? String.fromCharCode(10, 10) + this.newPost.content : '');
      }
      this.showCloudPicker = false;
      this.commentCloudTarget = 'post'; // 重置目标
    },
    // 评论插入表情
    insertCommentEmoji: function(emoji) {
      this.commentText += emoji;
    },
    toggleEmojiPicker: function() {
      this.showEmojiPicker = !this.showEmojiPicker;
    },
    togglePreview: function() {
      this.showPostPreview = !this.showPostPreview;
    },
    addTag: function() {
      var tag = (this.tagInput || '').trim();
      if (!tag) return;
      if (this.newPost.tags.indexOf(tag) !== -1) {
        this.$store.commit('toast/SHOW_TOAST', { message: '标签已存在', type: 'error' });
        return;
      }
      if (this.newPost.tags.length >= 5) {
        this.$store.commit('toast/SHOW_TOAST', { message: '最多5个标签', type: 'error' });
        return;
      }
      this.newPost.tags.push(tag);
      this.tagInput = '';
    },
    removeTag: function(tag) {
      var idx = this.newPost.tags.indexOf(tag);
      if (idx !== -1) {
        this.newPost.tags.splice(idx, 1);
      }
    },
    selectTag: function(tag) {
      if (this.selectedTag === tag) {
        this.selectedTag = '';
      } else {
        this.selectedTag = tag;
      }
      if (this.activeTab !== 'forum') {
        this.activeTab = 'forum';
      }
    },
    toggleBookmark: function(post) {
      var self = this;
      this.$store.dispatch('community/toggleBookmark', post.id).then(function() {
        var msg = post.bookmarked ? '已取消收藏' : '收藏成功';
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'success' });
      }).catch(function(err) {
        var msg = '操作失败';
        if (err.response && err.response.data && err.response.data.message) { msg = err.response.data.message; }
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    submitPost: function() {
      if (this.newPost.type !== 'poll' && this.newPost.type !== 'survey' && !this.newPost.content.trim()) return;
      var data = {
        content: this.newPost.content,
        visible_groups: this.newPost.groupIds,
        hidden_groups: [],
        is_anonymous: this.newPost.isAnonymous ? 1 : 0,
        type: this.newPost.type,
        tags: this.newPost.tags
      };
      if (this.newPost.type === 'food') {
        data.title = this.newPost.foodForm.dish_name;
        data.extra = {
          canteen: this.newPost.foodForm.canteen,
          window: this.newPost.foodForm.window
        };
      } else if (this.newPost.type === 'hot') {
        data.title = this.newPost.hotForm.title;
        data.extra = {
          location: this.newPost.hotForm.location
        };
      } else if (this.newPost.type === 'forum') {
        if (this.newPost.title && this.newPost.title.trim()) {
          data.title = this.newPost.title.trim();
        }
        if (this.newPostExtra) {
          data.extra = this.newPostExtra;
        }
      } else if (this.newPost.type === 'poll') {
        data.title = this.newPost.pollForm.title;
        data.content = this.newPost.pollForm.title;
        data.extra = {
          poll_options: this.newPost.pollForm.options.filter(function(o) { return o.trim(); }),
          allow_multiple: this.newPost.pollForm.allowMultiple,
          max_choices: this.newPost.pollForm.allowMultiple ? this.newPost.pollForm.maxChoices : 1,
          votes: {},
          total_votes: 0,
          option_counts: {}
        };
      } else if (this.newPost.type === 'survey') {
        data.title = this.newPost.surveyForm.title;
        data.content = this.newPost.surveyForm.title;
        data.extra = {
          questions: this.newPost.surveyForm.questions.filter(function(q) { return q.question.trim(); }).map(function(q) {
            return { question: q.question, type: q.type, options: (q.type === 'single' || q.type === 'multiple') ? q.options.filter(function(o) { return o.trim(); }) : [] };
          }),
          votes: {},
          total_votes: 0
        };
      }
      var self = this;
      this.$store.dispatch('community/createPost', data).then(function() {
        self.showPostModal = false;
        self.newPostExtra = null;
        self.$store.commit('toast/SHOW_TOAST', { message: '发布成功', type: 'success' });
        // 新帖要立刻出现在「我的」列表里，同样绕过 10s 去抖
        _mineListsAt = 0;
        self.initData();
      }).catch(function(err) {
        var msg = '发布失败';
        if (err.response && err.response.data && err.response.data.message) { msg = err.response.data.message; }
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    getPollOptions: function(post) {
      try { var extra = typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {}); return extra.poll_options || []; } catch (e) { return []; }
    },
    hasVoted: function(post) {
      try { var extra = typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {}); var userId = this.currentUser ? this.currentUser.user_id : ''; return !!(extra.votes && extra.votes[userId]); } catch (e) { return false; }
    },
    getUserVote: function(post) {
      try { var extra = typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {}); var userId = this.currentUser ? this.currentUser.user_id : ''; return extra.votes && extra.votes[userId] ? extra.votes[userId] : null; } catch (e) { return null; }
    },
    getPollTotal: function(post) {
      try { var extra = typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {}); return extra.total_votes || 0; } catch (e) { return 0; }
    },
    getPollPercent: function(post, idx) {
      try {
        var extra = typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {});
        var total = extra.total_votes || 0;
        if (total === 0) return 0;
        var counts = extra.option_counts || {};
        var count = counts[idx] || 0;
        return Math.round(count / total * 100);
      } catch (e) { return 0; }
    },
    isPollMultiple: function(post) {
      try { var extra = typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {}); return !!extra.allow_multiple; } catch (e) { return false; }
    },
    getPollMaxChoices: function(post) {
      try { var extra = typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {}); return extra.max_choices || 1; } catch (e) { return 1; }
    },
    getPollSelections: function(post) {
      var key = String(post.id);
      if (!this.pollMultiSelections[key]) {
        this.$set(this.pollMultiSelections, key, []);
      }
      return this.pollMultiSelections[key];
    },
    togglePollOption: function(post, idx) {
      if (this.hasVoted(post)) return;
      var key = String(post.id);
      if (!this.pollMultiSelections[key]) {
        this.$set(this.pollMultiSelections, key, []);
      }
      var selections = this.pollMultiSelections[key];
      var pos = selections.indexOf(idx);
      if (pos > -1) {
        selections.splice(pos, 1);
      } else {
        var maxChoices = this.getPollMaxChoices(post);
        if (selections.length < maxChoices) {
          selections.push(idx);
        }
      }
    },
    submitPollVote: function(post) {
      if (this.hasVoted(post)) return;
      var key = String(post.id);
      var selections = this.pollMultiSelections[key] || [];
      if (selections.length === 0) {
        this.$store.commit('toast/SHOW_TOAST', { message: '请选择投票选项', type: 'error' });
        return;
      }
      var self = this;
      var payload = selections.length === 1 ? { option_index: selections[0] } : { option_indices: selections };
      api.post('/community/posts/' + post.id + '/vote', payload).then(function(response) {
        if (response.data.code === 200) {
          self.$set(post, 'extra_json', JSON.stringify(Object.assign({}, typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {}), { votes: response.data.data.votes, total_votes: response.data.data.total_votes, option_counts: response.data.data.option_counts })));
          self.$delete(self.pollMultiSelections, key);
        }
      }).catch(function(err) {
        var msg = '投票失败';
        if (err.response && err.response.data && err.response.data.message) msg = err.response.data.message;
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    votePoll: function(post, idx) {
      if (this.hasVoted(post)) return;
      if (this.isPollMultiple(post)) {
        this.togglePollOption(post, idx);
        return;
      }
      var key = String(post.id);
      this.$set(this.pollSingleSelections, key, idx);
    },
    submitSinglePollVote: function(post) {
      if (this.hasVoted(post)) return;
      var key = String(post.id);
      var idx = this.pollSingleSelections[key];
      if (idx === undefined || idx === null) {
        this.$store.commit('toast/SHOW_TOAST', { message: '请选择投票选项', type: 'error' });
        return;
      }
      var self = this;
      api.post('/community/posts/' + post.id + '/vote', { option_index: idx }).then(function(response) {
        if (response.data.code === 200) {
          self.$set(post, 'extra_json', JSON.stringify(Object.assign({}, typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {}), { votes: response.data.data.votes, total_votes: response.data.data.total_votes, option_counts: response.data.data.option_counts })));
          self.$delete(self.pollSingleSelections, key);
        }
      }).catch(function(err) {
        var msg = '投票失败';
        if (err.response && err.response.data && err.response.data.message) msg = err.response.data.message;
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    getSurveyQuestions: function(post) {
      try { var extra = typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {}); return extra.questions || []; } catch (e) { return []; }
    },
    getSurveyTotal: function(post) {
      try { var extra = typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {}); return extra.total_votes || 0; } catch (e) { return 0; }
    },
    initSurveyAnswers: function(post) {
      var key = String(post.id);
      if (this.surveyAnswers[key]) return;
      var questions = this.getSurveyQuestions(post);
      var answers = [];
      for (var i = 0; i < questions.length; i++) {
        if (questions[i].type === 'text') {
          answers.push('');
        } else {
          answers.push(questions[i].type === 'multiple' ? [] : null);
        }
      }
      this.$set(this.surveyAnswers, key, answers);
    },
    selectSurveyOption: function(post, qIdx, oIdx) {
      var key = String(post.id);
      if (!this.surveyAnswers[key]) this.initSurveyAnswers(post);
      var answers = this.surveyAnswers[key];
      var q = this.getSurveyQuestions(post)[qIdx];
      if (q.type === 'single') {
        this.$set(answers, qIdx, oIdx);
      } else if (q.type === 'multiple') {
        var current = answers[qIdx] || [];
        var idx = current.indexOf(oIdx);
        if (idx > -1) {
          current.splice(idx, 1);
        } else {
          current.push(oIdx);
        }
        this.$set(answers, qIdx, current.slice());
      }
      this.$set(this.surveyAnswers, key, answers);
    },
    updateSurveyText: function(post, qIdx, text) {
      var key = String(post.id);
      if (!this.surveyAnswers[key]) this.initSurveyAnswers(post);
      var answers = this.surveyAnswers[key];
      this.$set(answers, qIdx, text);
      this.$set(this.surveyAnswers, key, answers);
    },
    submitSurveyVote: function(post) {
      var key = String(post.id);
      var answers = this.surveyAnswers[key];
      if (!answers) {
        this.$store.commit('toast/SHOW_TOAST', { message: '请先回答问卷', type: 'error' });
        return;
      }
      var questions = this.getSurveyQuestions(post);
      var valid = true;
      for (var i = 0; i < questions.length; i++) {
        var q = questions[i];
        var a = answers[i];
        if (q.type === 'text') {
          if (!a || !a.trim()) { valid = false; break; }
        } else if (q.type === 'single') {
          if (a === null || a === undefined) { valid = false; break; }
        } else if (q.type === 'multiple') {
          if (!a || a.length === 0) { valid = false; break; }
        }
      }
      if (!valid) {
        this.$store.commit('toast/SHOW_TOAST', { message: '请回答所有问题', type: 'error' });
        return;
      }
      var self = this;
      api.post('/community/posts/' + post.id + '/vote', { answers: answers }).then(function(response) {
        if (response.data.code === 200) {
          var extra = typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {});
          extra.votes = extra.votes || {};
          extra.votes[self.currentUser.user_id] = answers;
          extra.total_votes = response.data.data.total_votes;
          self.$set(post, 'extra_json', JSON.stringify(extra));
          self.$delete(self.surveyAnswers, key);
          self.$store.commit('toast/SHOW_TOAST', { message: '提交成功', type: 'success' });
        }
      }).catch(function(err) {
        var msg = '提交失败';
        if (err.response && err.response.data && err.response.data.message) msg = err.response.data.message;
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    isSurveyOptionSelected: function(post, qIdx, oIdx) {
      var key = String(post.id);
      var answers = this.surveyAnswers[key];
      if (!answers) return false;
      var a = answers[qIdx];
      if (a === null || a === undefined) return false;
      if (Array.isArray(a)) return a.indexOf(oIdx) > -1;
      return a === oIdx;
    },
    getUserSurveyAnswer: function(post, qIdx) {
      try {
        var extra = typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {});
        var userId = this.currentUser ? this.currentUser.user_id : '';
        var votes = extra.votes || {};
        var userAnswers = votes[userId];
        if (!userAnswers) return null;
        return userAnswers[qIdx];
      } catch (e) { return null; }
    },
    getPollVoteCount: function(post, idx) {
      try {
        var extra = typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {});
        var counts = extra.option_counts || {};
        return counts[idx] || 0;
      } catch (e) { return 0; }
    },
    viewResults: function(post) {
      var self = this;
      self.resultsPostId = post.id;
      self.resultsData = null;
      self.showResultsPanel = true;
      self.resultsLoading = true;
      api.get('/community/posts/' + post.id + '/results').then(function(response) {
        if (response.data.code === 200) {
          self.resultsData = response.data.data;
        }
      }).catch(function(err) {
        var msg = '获取结果失败';
        if (err.response && err.response.data && err.response.data.message) msg = err.response.data.message;
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
        self.showResultsPanel = false;
      }).finally(function() {
        self.resultsLoading = false;
      });
    },
    closeResults: function() {
      this.showResultsPanel = false;
      this.resultsPostId = null;
      this.resultsData = null;
    },
    likePost: function(post) {
      var self = this;
      var wasLiked = !!post.liked;
      var data = { target_type: 'post', target_id: post.id };
      if (wasLiked) { data.liked = true; }
      this.$store.dispatch('community/toggleLike', data).then(function() {
        self.$set(post, 'liked', !wasLiked);
        self.$set(post, 'like_count', (post.like_count || 0) + (wasLiked ? -1 : 1));
      }).catch(function(err) {
        var msg = '操作失败';
        if (err.response && err.response.data && err.response.data.message) { msg = err.response.data.message; }
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    forwardToChat: function(post) {
      var self = this;
      var forwardData = {
        postId: post.id,
        postType: post.type || 'forum',
        title: post.title || post.dish_name || '',
        content: (post.content || post.reason || post.detail || '').substring(0, 100),
        dish_name: post.dish_name || '',
        canteen: post.canteen || '',
        window: post.window || '',
        location: post.location || '',
        reason: post.reason || '',
        detail: post.detail || ''
      };
      this.$store.dispatch('community/incrementShareCount', post.id).then(function() {
        post.share_count = (post.share_count || 0) + 1;
      }).catch(function() {
      });
      this.$router.push('/chat?forward=' + encodeURIComponent(JSON.stringify(forwardData)));
    },
    showPlaylistSharePost: function(plData) {
      var self = this;
      self.newPost.type = 'forum';
      self.newPost.title = '🎵 分享歌单：' + (plData.playlistName || '歌单');
      self.newPost.content = '分享了一个音乐歌单「' + (plData.playlistName || '歌单') + '」，共 ' + (plData.songCount || 0) + ' 首歌曲。' + (plData.description ? '\n\n' + plData.description : '');
      self.newPostExtra = { playlist_id: plData.playlistId, playlist_name: plData.playlistName, song_count: plData.songCount };
      self.showPostModal = true;
    },
    getPlaylistShare: function(post) {
      try {
        var extra = typeof post.extra_json === 'string' ? JSON.parse(post.extra_json) : (post.extra_json || {});
        if (extra.playlist_id) return extra;
        return null;
      } catch (e) { return null; }
    },
    openPlaylistFromPost: function(post) {
      var pl = this.getPlaylistShare(post);
      if (pl && pl.playlist_id) {
        this.$router.push('/music?playlist=' + pl.playlist_id);
      }
    },
    submitComment: function() {
      if (!this.commentText.trim() || !this.currentPost) return;
      var self = this;
      var postId = this.currentPost.id;
      var content = this.commentText.trim();
      this.$store.dispatch('community/addComment', {
        postId: postId,
        content: content
      }).then(function() {
        self.commentText = '';
        self.replyToUser = '';
        self.$store.dispatch('community/fetchComments', postId);
        if (self.currentPost) {
          self.$set(self, 'currentPost', Object.assign({}, self.currentPost, { comment_count: (self.currentPost.comment_count || 0) + 1 }));
        }
      }).catch(function(err) {
        var msg = '评论失败';
        if (err.response && err.response.data && err.response.data.message) { msg = err.response.data.message; }
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    likeRanking: function(type, item) {
      var self = this;
      var wasLiked = !!item.liked;
      var data = { target_type: 'post', target_id: item.id };
      if (wasLiked) { data.liked = true; }
      this.$store.dispatch('community/toggleLike', data).then(function() {
        self.$set(item, 'liked', !wasLiked);
        self.$set(item, 'like_count', (item.like_count || 0) + (wasLiked ? -1 : 1));
      }).catch(function(err) {
        var msg = '操作失败';
        if (err.response && err.response.data && err.response.data.message) { msg = err.response.data.message; }
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    submitFood: function() {
      if (!this.foodForm.dish_name.trim()) return;
      var self = this;
      this.$store.dispatch('community/createFood', this.foodForm).then(function() {
        self.showCreateFood = false;
        self.foodForm = { dish_name: '', canteen: '', window: '', reason: '' };
        self.$store.dispatch('community/fetchFoodRanking');
        self.$store.commit('toast/SHOW_TOAST', { message: '推荐成功', type: 'success' });
      }).catch(function(err) {
        var msg = '推荐失败';
        if (err.response && err.response.data && err.response.data.message) { msg = err.response.data.message; }
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    submitHot: function() {
      if (!this.hotForm.title.trim()) return;
      var self = this;
      this.$store.dispatch('community/createHot', this.hotForm).then(function() {
        self.showCreateHot = false;
        self.hotForm = { title: '', detail: '', location: '' };
        self.$store.dispatch('community/fetchHotRanking');
        self.$store.commit('toast/SHOW_TOAST', { message: '爆料成功', type: 'success' });
      }).catch(function(err) {
        var msg = '爆料失败';
        if (err.response && err.response.data && err.response.data.message) { msg = err.response.data.message; }
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    confirmDeletePost: function(postId) {
      var self = this;
      this.confirmData = {
        title: '删除帖子',
        message: '确定要删除这篇帖子吗？删除后不可恢复。',
        action: function() {
          self.$store.dispatch('community/deletePost', postId).then(function() {
            if (self.currentPost && self.currentPost.id === postId) {
              self.$store.commit('community/SET_CURRENT_POST', null);
              self.currentPostId = null;
            }
            self.$store.commit('toast/SHOW_TOAST', { message: '已删除', type: 'success' });
            // 删了帖子必须让「我的」列表立刻重拉，不能被 10s 去抖挡住
            _mineListsAt = 0;
            self.loadMyData();
          }).catch(function() {
            self.$store.commit('toast/SHOW_TOAST', { message: '删除失败', type: 'error' });
          });
        }
      };
      this.showConfirm = true;
    },
    executeConfirm: function() {
      if (this.confirmData.action) { this.confirmData.action(); }
      this.showConfirm = false;
    },
    cancelConfirm: function() { this.showConfirm = false; },
    // 个人资料统一走 /profile/:userId 页面（原来这里的浮窗已废弃）：
    // 聊天、社区、评论入口都能进同一张主页，不用各自维护一套卡片。
    showUserProfile: function(userId) {
      if (!userId) return;
      this.$router.push('/profile/' + userId);
    },
    onPullStart: function(e) {
      var contentList = this.$el.querySelector('.content-list');
      if (!contentList || contentList.scrollTop > 0) return;
      if (e.touches && e.touches.length > 0) {
        this.pullStartY = e.touches[0].clientY;
        this.isPulling = true;
      }
    },
    onPullMove: function(e) {
      if (!this.isPulling || this.isRefreshing) return;
      if (e.touches && e.touches.length > 0) {
        var diff = e.touches[0].clientY - this.pullStartY;
        if (diff > 0) {
          this.pullRefreshY = diff * 0.4;
          e.preventDefault();
        }
      }
    },
    onPullEnd: function() {
      if (!this.isPulling) return;
      this.isPulling = false;
      if (this.pullRefreshY > 60 && !this.isRefreshing) {
        this.isRefreshing = true;
        var self = this;
        this.initData();
        setTimeout(function() {
          self.isRefreshing = false;
          self.pullRefreshY = 0;
        }, 800);
      } else {
        this.pullRefreshY = 0;
      }
    },
    // 通用应用卡片（第三方应用的 [ci-card] 与旧棋类邀请标记共用同一张卡片）。
    // 样式内联自包含（marked 保留 inline HTML，不受 scoped 影响）；
    // 图标/名称/路由按 app 名查已装清单，payload 文字只做纯文本转义。
    renderAppCardPostHtml: function(card, subtitleOverride) {
      if (!card) return '';
      var meta = resolveAppCardMeta(card.app);
      var label = meta.label || card.app;
      var token = encodeAppCardToken(card);
      if (!token) return '';
      var color = meta.color || 'var(--primary-color)';
      var icon = meta.icon
        ? '<img src="' + escapeHtml(meta.icon) + '" alt="" style="display:block;width:100%;height:100%;object-fit:cover;">'
        : '<span style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;background:' + color + ';color:#fff;font-size:20px;font-weight:700;">' + escapeHtml(label.charAt(0) || '?') + '</span>';
      var subtitle = subtitleOverride || card.subtitle || '';
      var expired = isAppCardExpired(card, Date.now());
      var actionText = expired ? '已过期' : (meta.installed ? (card.actionLabel || '点击查看') : '应用未安装');
      return '<div class="ci-app-post-card" data-ci-card="' + token + '" style="display:flex;align-items:center;margin:10px 0;padding:12px 14px;border-radius:var(--radius-lg);border:1px solid var(--separator-color);background:var(--card-bg);' + (expired ? 'opacity:0.65;' : 'cursor:pointer;') + '">' +
        '<span style="display:block;width:44px;height:44px;border-radius:10px;overflow:hidden;flex-shrink:0;margin-right:12px;box-shadow:0 1px 3px rgba(0,0,0,0.18);">' + icon + '</span>' +
        '<span style="flex:1;min-width:0;">' +
          '<span style="display:block;font-size:12px;font-weight:600;color:' + color + ';letter-spacing:0.3px;">' + escapeHtml(label + (card.badge ? ' · ' + card.badge : '')) + '</span>' +
          '<span style="display:block;font-size:16px;font-weight:700;color:var(--text-primary);">' + escapeHtml(card.title) + '</span>' +
          (subtitle ? '<span style="display:block;font-size:12px;color:var(--text-secondary);">' + escapeHtml(subtitle) + '</span>' : '') +
        '</span>' +
        '<span style="font-size:12px;color:var(--text-secondary);flex-shrink:0;margin-left:8px;">' + escapeHtml(actionText) + ' <i class="fa-solid fa-chevron-right"></i></span>' +
      '</div>';
    },
    renderMarkdown: function(content, authorUserId) {
      if (!content) return '';
      var self = this;
      // 通用应用卡片标记 [ci-card:token] → 可点击卡片
      content = replaceAppCardMarkers(String(content), function(card) {
        return self.renderAppCardPostHtml(card);
      });
      // 旧棋类邀请标记 [gomoku:房间码] / [chess:房间码] / [weiqi:房间码] → 同一张通用卡片
      var legacyCardHtml = function(type, code) {
        var parsed = appCardFromForward(type, { roomCode: code });
        return parsed ? self.renderAppCardPostHtml(parsed.card, '点击加入对局（满员自动观战）') : '';
      };
      content = String(content)
        .replace(/\[gomoku:([0-9A-Za-z]{3,8})\]/g, function(m, code) { return legacyCardHtml('gomoku_invite', code) || m; })
        .replace(/\[chess:([0-9A-Za-z]{3,8})\]/g, function(m, code) { return legacyCardHtml('chess_invite', code) || m; })
        .replace(/\[weiqi:([0-9A-Za-z]{3,8})\]/g, function(m, code) { return legacyCardHtml('weiqi_invite', code) || m; });
      var result = LatexRenderer.processContent(content, marked);
      result.html = DOMPurify.sanitize(result.html);
      var html = LatexRenderer.renderFinalHtml(result.html, result.placeholders);
      // 规则：浏览者有 browser_enabled 可点击任意链接；
      //       作者为班管/班干时，所有人可点击（浏览者无 browser_enabled 时隐藏地址栏）；
      //       否则将 <a> 替换为纯文本，点击时提示"你没有权限"
      var authorIsAdmin = this.isAuthorClassAdmin(authorUserId);
      var viewerCanOpen = this.browserEnabled || authorIsAdmin;
      if (!viewerCanOpen) {
        // 无权限：将 <a> 转为 span（onMarkdownClick 兜底会提示"你没有权限"）
        html = html.replace(/<a\b[^>]*>([^<]*)<\/a>/gi, '<span class="msg-link-text msg-link-no-perm" title="你没有权限打开链接">$1</span>');
      } else if (!this.browserEnabled && authorIsAdmin) {
        // 作者班管但浏览者无浏览器权限：标记 data-author-admin，onMarkdownClick 据此隐藏地址栏
        html = html.replace(/<a\b([^>]*)>/gi, '<a$1 data-author-admin="1">');
      }
      return html;
    },
    // 生成纯文本预览，用于列表页性能优化
    getPostPreview: function(content) {
      if (!content) return '';
      // 应用卡片标记 → 类型 + 标题；LaTeX 块先移除，媒体/链接交给统一预览处理
      // （Markdown 图片帖的 alt 是上传文件名，预览里不能把它露出来）
      var previewCard = function(card) { return '[' + (card.badge || '应用卡片') + '] ' + card.title; };
      var text = replaceAppCardMarkers(String(content), previewCard);
      text = text
        .replace(/\[gomoku:([0-9A-Za-z]{3,8})\]/g, function(m, code) {
          var parsed = appCardFromForward('gomoku_invite', { roomCode: code });
          return parsed ? previewCard(parsed.card) : '[五子棋对局邀请]';
        })
        .replace(/\[chess:([0-9A-Za-z]{3,8})\]/g, function(m, code) {
          var parsed = appCardFromForward('chess_invite', { roomCode: code });
          return parsed ? previewCard(parsed.card) : '[象棋对局邀请]';
        })
        .replace(/\[weiqi:([0-9A-Za-z]{3,8})\]/g, function(m, code) {
          var parsed = appCardFromForward('weiqi_invite', { roomCode: code });
          return parsed ? previewCard(parsed.card) : '[围棋对局邀请]';
        })
        .replace(/\$\$[\s\S]*?\$\$/g, '') // 移除块级 LaTeX
        .replace(/\$[\s\S]*?\$/g, '') // 移除行内 LaTeX
        .replace(/\\[\s\S]*?\\[\s\S]*?/g, ''); // 移除 LaTeX 环境
      return markdownToPreview(text, 100);
    },
    canDeleteComment: function(comment) {
      var user = this.currentUser;
      if (!user) return false;
      if (String(comment.user_id) === String(user.user_id)) return true;
      if (user.is_admin === 1) return true;
      if (user.role === 'officer') {
        var perms = [];
        if (typeof user.officer_permissions === 'string') {
          try { perms = JSON.parse(user.officer_permissions); } catch (e) { return false; }
        } else if (Array.isArray(user.officer_permissions)) {
          perms = user.officer_permissions;
        }
        return perms.indexOf('manage_community') !== -1;
      }
      return false;
    },
    confirmDeleteComment: function(comment) {
      var self = this;
      this.confirmData = {
        title: '删除评论',
        message: '确定要删除这条评论吗？删除后不可恢复。',
        action: function() {
          api.delete('/community/comments/' + comment.id).then(function() {
            self.$store.commit('toast/SHOW_TOAST', { message: '评论已删除', type: 'success' });
            if (self.currentPost) {
              self.$store.dispatch('community/fetchComments', self.currentPost.id);
              self.$set(self, 'currentPost', Object.assign({}, self.currentPost, { comment_count: Math.max(0, (self.currentPost.comment_count || 0) - 1) }));
            }
          }).catch(function(err) {
            var msg = '删除失败';
            if (err.response && err.response.data && err.response.data.message) { msg = err.response.data.message; }
            self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
          });
        }
      };
      this.showConfirm = true;
    }
  }
};
</script>

<style scoped>
/* iPad 浏览侧栏、阅读内容与操作层各有明确位置。内容面不叠玻璃。 */
.community-page {
  position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; background: var(--bg-color); color: var(--text-primary); font-size: 15px; line-height: 24px; letter-spacing: 0; }
.community-page button, .community-page input, .community-page textarea, .community-page select { font: inherit; box-sizing: border-box; }
.community-page button { cursor: pointer; min-height: 44px; }
.community-page button:disabled { cursor: default; opacity: .45; }
.community-page button:focus, .community-page [tabindex='0']:focus, .community-page input:focus, .community-page textarea:focus, .community-page select:focus { outline: 2px solid var(--primary-color); outline-offset: -2px; }
.community-page input::placeholder, .community-page textarea::placeholder { color: var(--ci-secondary-text); opacity: 1; }
.community-body { display: flex; flex: 1; min-height: 0; overflow: hidden; }
.community-sidebar { display: flex; flex-direction: column; flex-shrink: 0; width: 220px; padding: 12px 12px 16px; background: var(--ci-sidebar-bg); border-right: .5px solid var(--ci-divider); box-sizing: border-box; }
.community-quick { display: inline-flex; align-items: center; justify-content: center; gap: 6px; align-self: flex-start; box-sizing: border-box; height: 44px; margin: 0 0 12px 56px; padding: 0 15px; border: 1px solid var(--ci-glass-border); border-radius: 999px; background: var(--ci-glass-fill); color: var(--text-primary); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; -webkit-backdrop-filter: blur(var(--ci-glass-blur)); backdrop-filter: blur(var(--ci-glass-blur)); }
.community-quick i { font-size: 15px; }
.community-quick:active { transform: scale(.97); }
.sidebar-menu { display: flex; flex: 1; min-height: 0; flex-direction: column; }
.sidebar-menu-item { display: flex; align-items: center; width: 100%; min-height: 48px; margin: 2px 0; padding: 10px 14px; border: 0; border-radius: var(--ci-radius-row); background: transparent; color: var(--text-primary); text-align: left; font-size: 16px; }
.sidebar-menu-item i { width: 22px; margin-right: 12px; color: var(--ci-link-text); text-align: center; font-size: 20px; }
.sidebar-menu-item:last-child { margin-top: auto; }
.sidebar-menu-item:hover { background: var(--bg-color); }
.sidebar-menu-item.active { background: var(--ci-sidebar-selected); font-weight: 600; }
.community-content { display: flex; flex: 1; min-width: 0; min-height: 0; flex-direction: column; overflow: hidden; }
.content-panel { position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; }
.market-panel { overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch; overscroll-behavior-y: contain; }
.content-header { display: flex; flex-shrink: 0; align-items: center; justify-content: space-between; min-height: 76px; padding: 16px 24px; box-sizing: border-box; }
.content-title { margin: 0; color: var(--text-primary); font-size: 24px; line-height: 32px; font-weight: 700; }
.forum-toolbar { position: absolute; top: 12px; right: 24px; left: 24px; z-index: 20; min-height: 48px; padding: 0; background: transparent; border: 0; -webkit-backdrop-filter: none; backdrop-filter: none; }
.forum-panel .content-list { padding-top: 84px; }
.forum-panel .tag-filter-bar { margin-top: 76px; }
.forum-panel .tag-filter-bar ~ .content-list { padding-top: 20px; }
.forum-sort { flex-shrink: 0; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); }
.header-actions { display: flex; align-items: center; flex: 1; min-width: 0; }
.header-actions > * + * { margin-left: 10px; }
.search-box { display: flex; align-items: center; flex: 1; min-width: 100px; height: 48px; padding-left: 16px; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-glass-fill); color: var(--ci-secondary-text); }
.search-box > i { flex-shrink: 0; font-size: 18px; }
.search-input { flex: 1; width: 100%; min-width: 0; height: 44px; padding: 0 8px; border: 0; background: transparent; color: var(--text-primary); }
.search-clear { width: 44px; flex-shrink: 0; padding: 0; border: 0; background: transparent; color: var(--ci-secondary-text); }
.sort-select { flex-shrink: 0; max-width: 116px; height: 44px; padding: 0 8px; border: 0; border-radius: var(--ci-radius-row); background: transparent; color: var(--ci-link-text); }
.view-switch { display: flex; flex-shrink: 0; padding: 2px; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-glass-fill); }
.view-switch-btn { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--ci-radius-control); color: var(--ci-secondary-text); background: transparent; font-size: 18px; }
.view-switch-btn.active { color: var(--ci-link-text); background: var(--card-bg); box-shadow: var(--shadow-sm); }
.content-list { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 20px 24px 32px; overscroll-behavior-y: contain; -webkit-overflow-scrolling: touch; }
.tag-filter-bar { display: flex; align-items: center; flex-shrink: 0; overflow-x: auto; padding: 4px 24px 0; }
.tag-filter-bar::-webkit-scrollbar { height: 0; }
.tag-filter-chip { position: relative; flex-shrink: 0; min-height: 44px; padding: 8px 12px; border: 0; background: transparent; color: var(--ci-secondary-text); white-space: nowrap; }
.tag-filter-chip.active { color: var(--ci-link-text); font-weight: 600; }
.tag-filter-chip.active::after { position: absolute; right: 12px; bottom: 0; left: 12px; height: 2px; border-radius: var(--ci-radius-control); background: currentColor; content: ''; }
/* 两种视图独立排版。图像保留自然比例，文帖让文字自己说话。 */
.waterfall-grid { display: flex; align-items: flex-start; max-width: 1100px; margin: 0 auto; }
.waterfall-col { flex: 1; min-width: 0; }
.waterfall-col + .waterfall-col { margin-left: 20px; }
.list-item { display: flex; align-items: center; min-width: 0; padding: 20px; margin-bottom: 12px; border: 0; border-radius: var(--ci-radius-group); background: var(--card-bg); cursor: pointer; }
.list-item > :not(:last-child) { margin-right: 12px; }
.list-item.active { box-shadow: inset 0 0 0 2px var(--ci-link-text); }
.feed-post { display: flex; flex-direction: column; align-items: stretch; padding: 0; margin-bottom: 20px; overflow: hidden; }
.feed-post > :not(:last-child) { margin-right: 0; }
.feed-post:hover { box-shadow: var(--ci-content-shadow); }
.post-cover-frame { position: relative; min-width: 0; overflow: hidden; background: var(--bg-color); }
.post-cover { display: block; width: 100%; height: auto; max-height: 320px; object-fit: cover; }
.cover-unavailable-label { display: none; align-items: center; justify-content: center; min-height: 88px; padding: 16px; color: var(--ci-secondary-text); font-size: 13px; }
.cover-unavailable-label i { margin-right: 8px; }
.cover-unavailable .post-cover { display: none; }
.cover-unavailable .cover-unavailable-label { display: flex; }
.post-info { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.feed-post .post-info { padding: 20px 20px 12px; }
.post-byline { display: flex; align-items: center; margin-bottom: 16px; }
.post-byline > :first-child { flex-shrink: 0; margin-right: 10px; }
.post-identity { flex: 1; min-width: 0; }
.post-meta { display: flex; align-items: center; flex-wrap: wrap; margin-bottom: 2px; line-height: 20px; }
.post-meta > * { margin-right: 6px; }
.post-author { color: var(--text-primary); font-size: 15px; font-weight: 600; }
.post-time { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.post-title { margin: 0 0 10px; font-size: 20px; line-height: 28px; font-weight: 700; color: var(--text-primary); overflow-wrap: anywhere; }
.post-preview { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 6; overflow: hidden; font-size: 16px; line-height: 26px; white-space: pre-wrap; color: var(--text-primary); }
.post-type-badge, .admin-badge-sm, .admin-anonymous-badge, .cc-badge { padding: 0; background: transparent; color: var(--ci-secondary-text); font-size: 13px; font-weight: 400; }
.level-icon { vertical-align: middle; }
.level-icon-sm { height: 16px; width: auto; }
.featured-badge { display: inline-flex; align-items: center; margin-bottom: 8px; color: var(--ci-link-text); font-size: 13px; }
.featured-badge i { margin-right: 5px; }
.post-tags, .detail-tags, .preview-tags { display: flex; flex-wrap: wrap; align-items: center; margin-top: 8px; }
.tag-badge { display: inline-flex; align-items: center; min-height: 44px; max-width: 100%; padding: 4px 8px 4px 0; margin-right: 8px; border: 0; background: transparent; color: var(--ci-link-text); font-size: 13px; line-height: 20px; text-align: left; overflow-wrap: anywhere; }
.tag-badge::before { content: '#'; margin-right: 2px; }
.tag-badge:hover { text-decoration: underline; }
.post-stats { display: flex; align-items: center; flex-wrap: wrap; min-height: 44px; margin-top: 8px; color: var(--ci-secondary-text); font-size: 13px; }
.post-stats > * + * { margin-left: 18px; }
.stat-item { display: inline-flex; align-items: center; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.stat-item i { margin-right: 6px; font-size: 16px; }
.stat-item.liked { color: var(--danger-color); }
.stat-share { min-width: 44px; min-height: 44px; padding: 4px 0; border: 0; background: transparent; }
.view-list .feed-post { flex-direction: row-reverse; align-items: flex-start; margin-bottom: 0; border-radius: 0; border-bottom: .5px solid var(--ci-divider); }
.view-list .feed-post:first-child { border-radius: var(--ci-radius-group) var(--ci-radius-group) 0 0; }
.view-list .feed-post:last-child { border-bottom: 0; border-radius: 0 0 var(--ci-radius-group) var(--ci-radius-group); }
.view-list .feed-post:only-child { border-radius: var(--ci-radius-group); }
.view-list .feed-post .post-info { padding: 24px; }
.view-list .post-cover-frame { flex: 0 0 144px; width: 144px; margin: 24px 24px 24px 0; border-radius: var(--ci-radius-row); }
.view-list .post-cover { max-height: 180px; }
.view-list .post-preview { -webkit-line-clamp: 3; }
.view-list .post-byline { margin-bottom: 12px; }
/* 投票、问卷和榜单共享清晰的内容层级。 */
.post-poll, .post-survey, .detail-poll, .detail-survey { margin: 12px 0 20px; }
.poll-option, .survey-opt-item { position: relative; display: flex; align-items: center; min-height: 48px; margin-bottom: 8px; padding: 10px 12px; overflow: hidden; border: .5px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--bg-color); cursor: pointer; box-sizing: border-box; }
.poll-option:hover:not(.voted), .survey-opt-item:hover { border-color: var(--ci-link-text); }
.poll-option.selected, .poll-option.multi-selected, .poll-option.single-selected, .survey-opt-item.selected { border-color: var(--ci-link-text); background: var(--ci-sidebar-selected); }
.poll-option.voted { cursor: default; }
.poll-option-bar { position: absolute; top: 0; bottom: 0; left: 0; background: var(--ci-sidebar-selected); pointer-events: none; }
.poll-option-check, .survey-opt-check { position: relative; flex-shrink: 0; margin-right: 8px; color: var(--ci-link-text); }
.poll-option-text, .survey-opt-text { position: relative; flex: 1; min-width: 0; color: var(--text-primary); font-size: 15px; line-height: 24px; overflow-wrap: anywhere; }
.poll-option-pct { position: relative; max-width: 40%; margin-left: 8px; color: var(--ci-link-text); font-size: 13px; text-align: right; }
.poll-option-count { display: block; color: var(--ci-secondary-text); font-size: 13px; }
.poll-meta { display: flex; align-items: center; flex-wrap: wrap; margin-top: 12px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.poll-meta > * { margin-right: 8px; }
.poll-view-results-btn, .btn-text { min-height: 44px; padding: 8px 0; border: 0; background: transparent; color: var(--ci-link-text); font-size: 15px; }
.poll-submit-btn { width: 100%; margin-top: 12px; }
.survey-q-preview { margin-bottom: 20px; }
.survey-q-title { margin-bottom: 10px; color: var(--text-primary); font-size: 16px; font-weight: 600; line-height: 24px; overflow-wrap: anywhere; }
.survey-q-type-tag { margin-left: 6px; color: var(--ci-secondary-text); font-size: 13px; font-weight: 400; }
.survey-text-input, .survey-voted-text { width: 100%; min-height: 64px; padding: 12px; border: .5px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--bg-color); color: var(--text-primary); font-size: 15px; line-height: 24px; box-sizing: border-box; resize: vertical; }
.survey-voted-text { border: 0; }
.ranking-item { margin: 0; padding: 24px 12px; border-radius: 0; border-bottom: .5px solid var(--ci-divider); background: transparent; }
.ranking-number { flex: 0 0 40px; font-size: 28px; line-height: 36px; font-weight: 700; color: var(--ci-secondary-text); text-align: center; font-variant-numeric: tabular-nums; }
.rank-1 { color: var(--ci-link-text); }
.ranking-info { flex: 1; min-width: 0; }
.ranking-title { margin-bottom: 6px; font-size: 20px; line-height: 28px; font-weight: 600; overflow-wrap: anywhere; }
.ranking-sub { color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; overflow-wrap: anywhere; }
.ranking-meta { display: flex; flex-wrap: wrap; margin-top: 6px; }
.ranking-meta > * { margin-right: 12px; }
.ranking-author, .ranking-location { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.ranking-actions { display: flex; align-items: center; flex-shrink: 0; margin-left: 12px; }
.btn-like, .btn-forward-sm { display: inline-flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; padding: 8px; border: 0; border-radius: var(--ci-radius-row); background: transparent; color: var(--ci-secondary-text); }
.btn-like i { margin-right: 6px; }
.btn-like.liked { color: var(--danger-color); }
.like-count { font-size: 13px; }
.btn-primary, .btn-secondary, .btn-danger { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 10px 18px; border: 0; border-radius: var(--ci-radius-control); font-size: 15px; line-height: 24px; font-weight: 600; }
.btn-primary { color: #fff; background: var(--ci-action-fill); }
.btn-secondary { color: var(--ci-link-text); background: transparent; }
.btn-danger { color: #fff; background: var(--danger-color); }
.btn-primary > :not(:last-child), .btn-secondary > :not(:last-child) { margin-right: 6px; }
.btn-delete-detail, .btn-featured-toggle { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--ci-radius-row); background: transparent; color: var(--ci-secondary-text); }
.btn-delete-detail { color: var(--danger-color); }
.btn-featured-toggle.featured { color: var(--ci-link-text); }
/* 详情是一篇连续文档：阅读之后是讨论，不为空评论常驻分走三分之一屏幕。 */
.full-detail-overlay { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: var(--z-overlay, 10000); display: flex; flex-direction: column; min-height: 0; background: var(--bg-color); }
.full-detail-header { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; min-height: 54px; padding: 5px 24px; border-bottom: 0; background: transparent; -webkit-backdrop-filter: none; backdrop-filter: none; }
.full-detail-back { position: relative; display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 44px; height: 44px; min-height: 44px; padding: 0; border: 0; border-radius: var(--ci-radius-control); background: transparent; color: var(--text-primary); }
.full-detail-header-title { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); }
.full-detail-tools { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; min-width: 0; }
.full-detail-tools > button + button { margin-left: 8px; }
.detail-comments-link { display: inline-flex; align-items: center; min-height: 44px; padding: 8px 12px; border: 0; border-radius: var(--ci-radius-control); color: var(--text-primary); background: transparent; font-size: 14px; }
.detail-comments-link i { margin-right: 6px; }
.full-detail-layout { display: block; flex: 1; min-height: 0; width: 100%; max-width: 824px; margin: 0 auto; padding: 28px 32px 32px; overflow-y: auto; -webkit-overflow-scrolling: touch; box-sizing: border-box; }
.full-detail-article { min-width: 0; min-height: 0; padding: 0; overflow-y: visible; border-radius: 0; background: transparent; }
.full-detail-author { display: flex; align-items: center; margin-bottom: 20px; }
.full-detail-author > :first-child { flex-shrink: 0; margin-right: 12px; }
.full-detail-author-info { display: flex; flex: 1; min-width: 0; align-items: center; flex-wrap: wrap; }
.full-detail-author-info > * { margin-right: 6px; }
.full-detail-author-name { font-size: 16px; font-weight: 600; }
.full-detail-author-time { flex-basis: 100%; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.full-detail-title { margin: 0 0 24px; font-size: 30px; line-height: 40px; letter-spacing: -.6px; font-weight: 700; overflow-wrap: anywhere; }
.detail-type-banner { display: flex; align-items: center; margin-bottom: 20px; color: var(--ci-secondary-text); font-size: 13px; }
.detail-type-banner i { margin-right: 8px; color: var(--ci-link-text); }
.full-detail-content { margin-bottom: 24px; color: var(--text-primary); font-size: 16px; line-height: 28px; word-break: break-word; }
.full-detail-content >>> img { display: block; width: auto; max-width: 100%; max-height: 420px; height: auto; margin: 16px auto; object-fit: contain; border-radius: var(--ci-radius-row); }
.full-detail-actions { display: flex; flex-wrap: wrap; align-items: center; margin-top: 16px; padding: 12px 0; border-top: .5px solid var(--ci-divider); }
.btn-like-lg, .btn-bookmark-lg, .btn-forward { display: inline-flex; align-items: center; min-height: 44px; padding: 8px 12px; margin-right: 4px; border: 0; border-radius: var(--ci-radius-row); background: transparent; color: var(--ci-secondary-text); font-size: 15px; }
.btn-like-lg i, .btn-bookmark-lg i, .btn-forward i { margin-right: 6px; }
.btn-like-lg.liked { color: var(--danger-color); }
.btn-bookmark-lg.bookmarked { color: var(--ci-link-text); }
.detail-discussion { min-width: 0; min-height: 0; margin-top: 16px; border-radius: 0; background: transparent; }
.comments-section { min-height: 0; padding: 24px 0 0; border-top: .5px solid var(--ci-divider); overflow-y: visible; }
.section-title { margin: 0 0 16px; padding: 0; color: var(--text-primary); font-size: 17px; line-height: 24px; font-weight: 600; }
.comment-item { display: flex; padding: 16px 0; border-bottom: .5px solid var(--ci-divider); }
.comment-item > :first-child { flex-shrink: 0; margin-right: 10px; }
.comment-body { flex: 1; min-width: 0; }
.comment-meta { display: flex; align-items: center; flex-wrap: wrap; margin-bottom: 6px; }
.comment-meta > * { margin-right: 6px; }
.comment-author { color: var(--text-primary); font-size: 15px; font-weight: 600; }
.comment-time { color: var(--ci-secondary-text); font-size: 13px; }
.reply-to { color: var(--ci-link-text); font-size: 13px; }
.comment-text { overflow-wrap: anywhere; }
.comment-actions { display: flex; flex-wrap: wrap; margin-top: 4px; }
.comment-action-btn { display: inline-flex; align-items: center; min-width: 44px; min-height: 44px; padding: 8px 6px; border: 0; background: transparent; color: var(--ci-secondary-text); font-size: 13px; }
.comment-action-btn i { margin-right: 4px; }
.comment-action-btn .fa-solid.fa-heart { color: var(--danger-color); }
.comment-delete-btn:hover { color: var(--danger-color); }
.comment-replies { margin-top: 8px; padding-left: 10px; border-left: .5px solid var(--ci-divider); }
.comment-reply { flex-direction: row; padding: 12px 0; border: 0; }
.comment-reply > :first-child { margin-bottom: 0; }
.full-detail-comment-bar { position: relative; flex-shrink: 0; width: calc(100% - 32px); max-width: 760px; margin: 0 auto 12px; padding: 6px; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-panel); background: var(--ci-panel-fill); box-shadow: var(--ci-glass-shadow); -webkit-backdrop-filter: blur(var(--ci-panel-blur)); backdrop-filter: blur(var(--ci-panel-blur)); box-sizing: border-box; }
.full-detail-input-wrap { display: flex; flex-wrap: nowrap; align-items: center; }
.detail-comment-input { flex: 1; min-width: 0; width: 0; height: 44px; margin-bottom: 0; padding: 10px 12px; border: 0; border-radius: var(--ci-radius-row); background: transparent; color: var(--text-primary); }
.comment-tool-btn, .reply-clear { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--ci-radius-row); background: transparent; color: var(--ci-secondary-text); font-size: 18px; }
.btn-send { display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; margin-left: auto; padding: 0; border: 0; border-radius: var(--ci-radius-control); background: var(--ci-action-fill); color: #fff; }
.reply-indicator { display: flex; align-items: center; justify-content: space-between; color: var(--ci-link-text); font-size: 13px; }
/* 复杂弹层接入 modal-box，Regular 的扩散由共享样式负责。 */
.modal-overlay { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: var(--z-modal, 10001); display: flex; align-items: center; justify-content: center; padding: 20px; background: var(--overlay-bg, rgba(0, 0, 0, .32)); box-sizing: border-box; }
.modal-box { display: flex; flex-direction: column; width: 100%; max-width: 560px; max-height: 100%; min-width: 0; overflow: hidden; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-panel); background: var(--ci-panel-fill); box-shadow: var(--ci-glass-shadow); }
.post-modal { max-width: 800px; }
.modal-header, .results-modal-header { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; padding: 12px 20px; border-bottom: .5px solid var(--ci-divider); }
.modal-header h3, .results-modal-header h3 { margin: 0; color: var(--text-primary); font-size: 17px; line-height: 24px; font-weight: 600; }
.modal-close { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-secondary-text); }
.modal-body, .results-modal-body { flex: 1; min-height: 0; overflow-y: auto; padding: 24px; }
.composer-body { display: grid; grid-template-columns: minmax(0, 1fr) 208px; padding: 0; }
.compose-editor { min-width: 0; padding: 24px; }
.compose-options { min-width: 0; padding: 24px 20px; border-left: .5px solid var(--ci-divider); }
.compose-options-title { margin: 0 0 20px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; font-weight: 600; }
.compose-options .group-checkboxes { flex-direction: column; }
.modal-footer { display: flex; align-items: center; justify-content: flex-end; flex-shrink: 0; padding: 12px 20px; border-top: .5px solid var(--ci-divider); }
.modal-footer > :first-child { margin-right: auto; }
.modal-footer > * + * { margin-left: 8px; }
.form-group { min-width: 0; margin-bottom: 24px; }
.form-group:last-child { margin-bottom: 0; }
.form-label { display: block; margin-bottom: 8px; color: var(--text-primary); font-size: 15px; font-weight: 600; }
.required { color: var(--danger-color); }
.form-input, .form-select, .tag-input { width: 100%; min-width: 0; height: 44px; padding: 8px 12px; border: .5px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--bg-color); color: var(--text-primary); font-size: 15px; }
.modal-textarea { width: 100%; min-height: 168px; padding: 14px; border: .5px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--bg-color); color: var(--text-primary); font-size: 16px; line-height: 26px; resize: vertical; }
.form-input.sm { width: 64px; text-align: center; }
.form-inline, .poll-settings { display: flex; align-items: center; flex-wrap: wrap; }
.poll-settings { margin-top: 12px; }
.form-inline > *, .poll-settings > * { margin-right: 8px; }
.type-selector { display: flex; padding: 3px; border-radius: var(--ci-radius-row); background: var(--ci-sidebar-selected); }
.type-btn { display: flex; flex: 1; align-items: center; justify-content: center; min-width: 0; min-height: 44px; padding: 8px 4px; border: 0; border-radius: var(--ci-radius-row); background: transparent; color: var(--ci-secondary-text); font-size: 15px; }
.type-btn i { margin-right: 5px; }
.type-btn.active { background: var(--card-bg); color: var(--ci-link-text); font-weight: 600; }
.poll-option-row { display: flex; align-items: center; margin-bottom: 8px; }
.poll-option-row .form-input { flex: 1; min-width: 0; }
.poll-remove-btn { flex-shrink: 0; width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--ci-radius-row); background: transparent; color: var(--ci-secondary-text); }
.poll-remove-btn:hover { color: var(--danger-color); }
.checkbox-label { display: flex; align-items: center; min-height: 44px; color: var(--text-primary); font-size: 15px; cursor: pointer; }
.checkbox-label input { width: 18px; height: 18px; margin-right: 8px; accent-color: var(--ci-action-fill); }
.group-checkboxes { display: flex; flex-wrap: wrap; }
.group-checkboxes > * { margin-right: 12px; }
.tag-input-wrap { min-width: 0; }
.tag-input-tags { display: flex; flex-wrap: wrap; }
.tag-badge.removable { margin-right: 4px; padding-right: 0; text-decoration: none; }
.tag-remove-btn { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 44px; height: 44px; padding: 0; border: 0; background: transparent; color: var(--ci-secondary-text); }
.survey-question-card { padding: 0 0 20px; margin-bottom: 20px; border-bottom: .5px solid var(--ci-divider); }
.survey-q-header { display: flex; align-items: center; margin-bottom: 12px; }
.survey-q-num { flex: 1; color: var(--ci-secondary-text); font-size: 13px; font-weight: 600; }
.survey-options { margin-top: 12px; padding-left: 12px; border-left: .5px solid var(--ci-divider); }
.textarea-toolbar { display: flex; align-items: center; margin-bottom: 8px; }
.toolbar-btn { display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--ci-radius-row); background: transparent; color: var(--ci-secondary-text); font-size: 18px; }
.toolbar-btn.active { color: var(--ci-link-text); background: var(--ci-sidebar-selected); }
.toolbar-btn-cover { width: auto; padding: 8px; color: var(--ci-link-text); font-size: 15px; }
.toolbar-btn-cover i { margin-right: 6px; }
.char-counter { margin-left: auto; color: var(--ci-secondary-text); font-size: 13px; }
.char-counter.over { color: var(--danger-color); }
.emoji-picker { display: flex; flex-wrap: wrap; max-height: 180px; margin-bottom: 12px; padding: 8px; overflow-y: auto; border-radius: var(--ci-radius-row); background: var(--bg-color); }
.emoji-btn { display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--ci-radius-row); background: transparent; font-size: 22px; }
.comment-emoji-picker { max-height: 144px; }
.recommendation-modal { max-width: 520px; }
.recommendation-modal .modal-textarea { min-height: 104px; }
.preview-card { padding: 0; }
.preview-header { display: flex; align-items: center; margin-bottom: 24px; }
.preview-header > :first-child { margin-right: 12px; }
.preview-author { font-size: 16px; font-weight: 600; }
.preview-type { color: var(--ci-secondary-text); font-size: 13px; }
.preview-title { margin-bottom: 16px; font-size: 26px; line-height: 34px; font-weight: 700; }
.preview-content { font-size: 16px; line-height: 28px; white-space: pre-wrap; overflow-wrap: anywhere; }
.results-modal { max-width: 640px; }
.results-summary { display: flex; align-items: center; flex-wrap: wrap; margin-bottom: 24px; color: var(--ci-secondary-text); font-size: 13px; }
.results-summary > * { margin-right: 12px; }
.results-total { color: var(--text-primary); font-size: 17px; font-weight: 600; }
.results-poll-item, .results-survey-opt { position: relative; padding: 12px 0 18px; margin-bottom: 12px; overflow: hidden; }
.results-poll-bar-wrap, .results-survey-opt-bar-wrap { position: absolute; right: 0; bottom: 0; left: 0; height: 4px; border-radius: var(--ci-radius-control); background: var(--ci-sidebar-selected); overflow: hidden; }
.results-poll-bar, .results-survey-opt-bar { height: 100%; border-radius: var(--ci-radius-control); background: var(--ci-action-fill); }
.results-poll-info, .results-survey-opt-info { display: flex; justify-content: space-between; align-items: baseline; }
.results-poll-text, .results-survey-opt-text { flex: 1; min-width: 0; margin-right: 12px; font-size: 16px; overflow-wrap: anywhere; }
.results-poll-stats, .results-survey-opt-stats { color: var(--ci-secondary-text); font-size: 13px; font-variant-numeric: tabular-nums; }
.results-leading-badge { color: var(--ci-link-text); }
.results-survey-q { margin-bottom: 32px; }
.results-survey-q-title { font-size: 17px; font-weight: 600; overflow-wrap: anywhere; }
.results-survey-q-meta, .results-survey-text-count { margin: 4px 0 16px; color: var(--ci-secondary-text); font-size: 13px; }
.results-survey-text-item { padding: 12px 0; border-bottom: .5px solid var(--ci-divider); }
.results-survey-text-user { display: block; color: var(--ci-secondary-text); font-size: 13px; }
.results-survey-text-content { font-size: 15px; white-space: pre-wrap; overflow-wrap: anywhere; }
.results-loading { padding: 24px 0; color: var(--ci-secondary-text); text-align: center; }
.confirm-box { max-width: 360px; padding: 24px; overflow-y: auto; text-align: center; }
.confirm-icon { margin-bottom: 16px; color: var(--ci-secondary-text); font-size: 32px; }
.confirm-title { margin: 0 0 8px; color: var(--text-primary); font-size: 17px; font-weight: 600; }
.confirm-message { margin: 0 0 20px; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; }
.confirm-actions { display: flex; justify-content: center; }
.confirm-actions > * + * { margin-left: 8px; }
.empty-state, .empty-state-sm { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 48px 24px; text-align: center; color: var(--ci-secondary-text); }
.empty-illustration { margin-bottom: 20px; font-size: 36px; color: var(--ci-secondary-text); }
.empty-title { margin: 0 0 8px; color: var(--text-primary); font-size: 20px; line-height: 28px; font-weight: 600; }
.empty-desc { margin: 0 0 24px; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; }
.empty-hint { padding: 24px 0; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; text-align: center; }
.scrollbar-thin::-webkit-scrollbar { width: 4px; }
.scrollbar-thin::-webkit-scrollbar-thumb { border-radius: var(--ci-radius-control); background: var(--ci-divider); }
.skeleton-list { padding: 4px 0; }
.skeleton-item { display: flex; align-items: center; padding: 20px; margin-bottom: 12px; border-radius: var(--ci-radius-group); background: var(--card-bg); }
.skeleton-avatar, .skeleton-rank { width: 44px; height: 44px; margin-right: 12px; flex-shrink: 0; border-radius: var(--ci-radius-control); background: var(--ci-sidebar-selected); }
.skeleton-lines { flex: 1; }
.skeleton-line { height: 12px; margin: 8px 0; border-radius: var(--ci-radius-row); background: var(--ci-sidebar-selected); }
@keyframes skeletonShimmer { from { opacity: .55; } to { opacity: 1; } }
.pull-refresh-indicator { position: absolute; top: 76px; right: 0; left: 0; z-index: 1; display: flex; align-items: center; justify-content: center; padding: 8px; color: var(--ci-secondary-text); font-size: 13px; pointer-events: none; }
.pull-refresh-indicator i { margin-right: 8px; }
.loading-more-indicator { display: flex; justify-content: center; padding: 24px; }
.spinner-small { width: 24px; height: 24px; border: 2px solid var(--ci-divider); border-top-color: var(--ci-link-text); border-radius: 50%; animation: spin .8s linear infinite; }
.no-more-posts { padding: 20px; color: var(--ci-secondary-text); font-size: 13px; text-align: center; }
.playlist-share-card { display: flex; align-items: center; margin-top: 16px; padding: 12px; border-radius: var(--ci-radius-row); background: var(--bg-color); cursor: pointer; }
.playlist-share-icon { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; margin-right: 12px; color: var(--ci-link-text); font-size: 22px; }
.playlist-share-info { flex: 1; min-width: 0; }
.playlist-share-name { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.playlist-share-meta, .playlist-share-arrow { color: var(--ci-secondary-text); font-size: 13px; }
.image-menu-overlay { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 10003; }
.image-menu-popup { position: absolute; min-width: 168px; padding: 6px; overflow: hidden; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-group); background: var(--ci-panel-fill); box-shadow: var(--ci-glass-shadow); -webkit-backdrop-filter: blur(var(--ci-panel-blur)); backdrop-filter: blur(var(--ci-panel-blur)); }
.ctx-item { display: flex; align-items: center; width: 100%; min-height: 44px; padding: 12px; border: 0; border-radius: var(--ci-radius-row); background: transparent; color: var(--text-primary); text-align: left; }
.ctx-item i { margin-right: 12px; color: var(--ci-link-text); }
.detail-slide-enter-active, .detail-slide-leave-active { transition: transform var(--duration-slow) var(--ease-decelerate); }
.detail-slide-enter, .detail-slide-leave-to { transform: translateX(100%); }
/* ══ 名片：封面 + 头像 + 身份 + 统计 ══
   令牌全部走 global.scss 的 --pf-*（与 /profile/:id 同源），
   装扮系统覆盖 --ci-profile-* 时这里自动跟随，不需要改社区。 */
.mine-hero {
  border: 0.5px solid var(--pf-hairline);
  background: var(--pf-card-bg);
  overflow: hidden;
  margin: 4px 20px 16px;
  border-radius: var(--ci-radius-panel);
}
/* 骨架 / 失败占位：尺寸与真实名片一致，加载完成不跳版 */
.mine-hero--sk .mine-hero-body { padding: 50px 16px 12px; }
.mine-sk-block, .mine-sk-line, .mine-sk-stat {
  background: linear-gradient(90deg, var(--bg-color) 25%, var(--ci-divider) 50%, var(--bg-color) 75%);
  background-size: 200% 100%;
  animation: skeletonShimmer 1.5s infinite;
}
.mine-avatar--sk {
  position: absolute; left: 16px; top: -42px; z-index: 4;
  width: 90px; height: 90px; border-radius: 50%;
  background: linear-gradient(90deg, var(--bg-color) 25%, var(--ci-divider) 50%, var(--bg-color) 75%);
  background-size: 200% 100%;
  animation: skeletonShimmer 1.5s infinite;
  box-shadow: 0 0 0 1px var(--pf-hairline);
}
.mine-sk-line { border-radius: var(--ci-radius-row); }
.mine-sk-stats { border-top: 0.5px solid var(--pf-hairline); }
.mine-sk-stat { flex: 1; height: 42px; margin: 8px; border-radius: var(--ci-radius-row); opacity: 0.75; }
.mine-hero--error {
  display: flex; align-items: center; justify-content: center;
  padding: 26px 16px; color: var(--ci-secondary-text); font-size: 13px;
}
.mine-hero--error > :not(:last-child) { margin-right: 10px; }
.mine-hero--error i { font-size: 18px; opacity: 0.6; }

/* 封面高度保持紧凑；独立层级保证骑跨封面的头像完整可见。 */
.mine-cover { position: relative; z-index: 0; overflow: hidden; background: var(--pf-surface); height: 140px; }
/* 加载分层：渐变兜底(z0) < 封面图(z1) < 柔光(z2) < 编辑按钮(z3)。
   图片淡入完成前兜底一直垫在底下 —— 弱网下不再是一块纯色干等 */
.mine-cover-img { position: relative; z-index: 1; display: block; width: 100%; height: 100%; object-fit: cover; object-position: center 35%; opacity: 0; transition: transform .18s ease, opacity .18s ease; pointer-events: none; }
.mine-cover-img.is-loaded { opacity: 1; }
.mine-cover-fallback { position: absolute; z-index: 0; top: 0; right: 0; bottom: 0; left: 0; background-size: cover; background-position: center; }
.mine-cover-glow { position: absolute; z-index: 2; top: 0; right: 0; bottom: 0; left: 0; background: radial-gradient(120% 90% at 18% 0%, rgba(255, 255, 255, 0.22), transparent 62%); pointer-events: none; }
.mine-cover-edit {
  position: absolute; z-index: 3; right: 10px; top: 10px; border-radius: 50%;
  border: 0.5px solid rgba(255, 255, 255, 0.35);
  color: #fff; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  transition: transform .18s ease, opacity .18s ease;
  width: 44px;
  height: 44px;
  background: rgba(0, 0, 0, .64);
  font-size: 16px;
}
.mine-cover-edit:hover { background: rgba(0, 0, 0, 0.5); }

.mine-hero-body { position: relative; padding: 50px 16px 0; }
/* 头像骑跨封面下沿：用负 top 定位而不是负 margin，文案块就不会被顶歪。
   z-index: 4 压过封面子树最高层（编辑按钮 z3）——少了它，封面图会盖住
   头像骑跨封面的那半截（封面内部 z1/z2/z3 曾直接漏到祖先堆叠上下文）。 */
.mine-avatar {
  position: absolute; left: 16px; top: -42px; z-index: 4;
  width: 90px; height: 90px; padding: 3px; border-radius: 50%;
  background: var(--pf-card-bg);
  box-shadow: 0 0 0 1px var(--pf-hairline), 0 4px 14px -6px rgba(0, 0, 0, 0.3);
  cursor: pointer;
  transition: transform .18s ease, opacity .18s ease;
}
.mine-avatar:active { transform: scale(0.97); }

.mine-hero-top { display: flex; align-items: flex-start; flex-wrap: wrap; }

.mine-hero-top > :not(:last-child) { margin-right: 12px; }
.mine-identity { flex: 1; min-width: 0; }
.mine-name-row { display: flex; align-items: center; flex-wrap: wrap; }
.mine-name-row > :not(:last-child) { margin-right: 6px; }
.mine-name { font-weight: 700; color: var(--text-primary); font-size: 24px; line-height: 32px; overflow-wrap: anywhere; }
.mine-level { height: 16px; }
.mine-badge {
  padding: 1px 7px; border-radius: var(--ci-radius-row);
  font-size: 13px; font-weight: 500;
  color: var(--danger-color); background: rgba(var(--danger-rgb), 0.12);
  flex-shrink: 0;
}
.mine-badge--officer { color: var(--pf-accent); background: rgba(var(--primary-rgb), 0.12); }
.mine-sub { margin-top: 2px; color: var(--ci-secondary-text); font-variant-numeric: tabular-nums; font-size: 13px; }
.mine-signature {
  margin-top: 6px; color: var(--ci-secondary-text);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 15px; line-height: 24px;
}
.mine-signature--empty { color: var(--ci-secondary-text); font-style: normal; }

.mine-actions { display: flex; flex-shrink: 0; padding-top: 2px; flex-wrap: wrap; }

.mine-actions > :not(:last-child) { margin-right: 8px; }
.mine-btn { padding: 0 13px;
  display: inline-flex; align-items: center;
  border: 0.5px solid var(--pf-hairline);
  background: transparent; color: var(--text-primary); cursor: pointer;
  transition: transform .18s ease, opacity .18s ease;
  height: 44px;
  font-size: 15px;
  border-radius: var(--ci-radius-control);
}
.mine-btn > :not(:last-child) { margin-right: 6px; }
.mine-btn:hover { background: var(--pf-surface); }
.mine-btn--primary { background: var(--pf-accent); border-color: var(--pf-accent); color: #fff; }
.mine-btn--primary:hover { background: var(--pf-accent); filter: brightness(1.06); }

.mine-stats { display: flex; margin: 14px -16px 0; border-top: 0.5px solid var(--pf-hairline); }
.mine-stat {
  flex: 1; min-width: 0; padding: 10px 4px;
  display: flex; flex-direction: column; align-items: center;
  border: none; background: transparent; min-height: 64px; box-sizing: border-box;
}
.mine-stat > :not(:last-child) { margin-bottom: 2px; }
.mine-stat + .mine-stat { border-left: 0.5px solid var(--pf-hairline); }
.mine-stat--link { cursor: pointer; transition: transform .18s ease, opacity .18s ease; }
.mine-stat--link:hover { background: var(--pf-surface); }
.mine-stat-v { font-weight: 700; color: var(--text-primary); font-variant-numeric: tabular-nums; font-size: 22px; line-height: 28px; }
.mine-stat-l { color: var(--ci-secondary-text); display: inline-flex; align-items: center; font-size: 13px; line-height: 20px; }
.mine-stat-arrow { margin-left: 3px; font-size: 13px; opacity: 0.65; }

.mine-panel { display: flex; flex-direction: column; height: 100%; min-height: 0; }
/* 我的页：只用「一个」纵向滚动容器。
   原来 .mine-body 滚动 + .mine-column 各自 overflow-y:auto 形成嵌套滚动，
   而 global.scss 的全局 `* { overscroll-behavior-y: contain }` 会掐断
   「内层列 → 外层页」的链式滚动，表现为整页划不动（滑边缘却能动）。
   这里取消内层滚动、并显式把本层改回 auto 让手势可向父级传递。 */
.mine-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior-y: auto; -webkit-overflow-scrolling: touch; }
.mine-columns { display: flex; align-items: flex-start; padding: 0 20px 24px; }
.mine-columns > :not(:last-child) { margin-right: 14px; }
.mine-column {
  flex: 1; min-width: 0; overflow: visible;
  background: var(--pf-card-bg);
  border: 0.5px solid var(--pf-hairline);
  border-radius: var(--ci-radius-group);
}
.mine-section-head { padding: 12px 14px 10px; border-bottom: 0.5px solid var(--pf-hairline); }
/* 社区全局 .section-title 自带下边框与下留白，放进卡片头里要收掉 */
.mine-section-head .section-title { margin: 0; padding: 0; border-bottom: none; }
.mine-section-icon { color: var(--accent-community); margin-right: 6px; }
.mine-count { margin-left: 4px; font-weight: 400; color: var(--ci-secondary-text); font-variant-numeric: tabular-nums; }
.mine-filters { display: flex; flex-wrap: wrap; margin-top: 10px; }
.mine-filters > :not(:last-child) { margin-right: 6px; }
.mine-filter { padding: 0 12px;
  border-radius: var(--ci-radius-control);
  border: 0.5px solid var(--pf-hairline); background: transparent;
  color: var(--ci-secondary-text); cursor: pointer;
  transition: transform .18s ease, opacity .18s ease;
  height: 44px;
  font-size: 13px;
}
.mine-filter:hover { background: var(--pf-surface); }
.mine-filter.active { background: var(--pf-accent); border-color: var(--pf-accent); color: #fff; }

/* 窄屏：两列改为上下堆叠，沿用同一个页面滚动容器 */
@media (max-width: 900px) {
  .mine-columns { flex-direction: column; }
  .mine-column { flex: none; width: 100%; }
}

.empty-state-sm { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 32px 16px; color: var(--ci-secondary-text); font-size: 15px; }

.empty-state-sm > :not(:last-child) { margin-bottom: 6px; }
.empty-state-sm i { font-size: 24px; opacity: 0.35; margin-bottom: 4px; }

.my-posts-section, .bookmarks-section { padding: 10px 8px 12px; }
/* 列表项不再自带卡片边框：外层 .mine-column 已经是卡片，双层描边会显脏 */
.my-posts-section .list-item.post-item,
.bookmarks-section .list-item.post-item {
  margin: 0 0 2px;
  padding: 10px 8px;
  border: none;
  border-radius: var(--ci-radius-row);
  background: transparent;
  box-shadow: none;
}
.my-posts-section .list-item.post-item:hover,
.bookmarks-section .list-item.post-item:hover { background: var(--pf-surface); }
/* 帖子卡片自带的「统计分隔线」在窄栏里偏重，收一收 */
.my-posts-section .post-stats,
.bookmarks-section .post-stats {
  margin-top: 6px;
  padding-top: 6px;
  border-top-color: var(--pf-hairline);
}
.my-posts-section .post-stats > :not(:last-child), .bookmarks-section .post-stats > :not(:last-child) { margin-right: 14px; }
.mine-loading { display: flex; align-items: center; justify-content: center; padding: 28px 12px; color: var(--ci-secondary-text); font-size: 13px; }
.mine-loading > :not(:last-child) { margin-right: 8px; }
.mine-load-more {
  display: block; width: calc(100% - 16px); margin: 6px auto 2px;
  border-radius: var(--ci-radius-control);
  border: 0.5px solid var(--pf-hairline); background: transparent;
  color: var(--ci-secondary-text); cursor: pointer;
  transition: transform .18s ease, opacity .18s ease;
  height: 44px;
  font-size: 15px;
}
.mine-load-more:hover { background: var(--pf-surface); }
.mine-load-more:disabled { opacity: 0.5; cursor: default; }
.my-post-item { cursor: pointer; }
.btn-delete { border-radius: var(--ci-radius-row); border: none; background: transparent; color: var(--danger-color); display: flex; align-items: center; justify-content: center; cursor: pointer; font-size: 15px; transition: transform .18s ease, opacity .18s ease; flex-shrink: 0; width: 44px; height: 44px; }
.btn-delete:hover { background: rgba(var(--danger-rgb),0.08); }


.comment-text.markdown-body { word-break: break-word; font-size: 15px; line-height: 24px; }
.comment-text.markdown-body >>> p { margin: 4px 0; }
.comment-text.markdown-body >>> code:not(.hljs) { font-size: 13px; padding: 1px 4px; }
.comment-text.markdown-body >>> pre.code-block-wrapper { font-size: 13px; margin: 6px 0; }
.comment-text.markdown-body >>> blockquote { margin: 4px 0; padding-left: 8px; }

.markdown-body >>> pre.code-block-wrapper {
  background: #1e1e1e;
  color: #d4d4d4;
  border-radius: var(--ci-radius-row);
  overflow: hidden;
  margin: 8px 0;
  font-size: 15px;
  position: relative;
}
.markdown-body >>> .code-lang-label {
  display: block;
  padding: 6px 14px;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.5);
  text-transform: uppercase;
  letter-spacing: 0;
  background: rgba(255, 255, 255, 0.05);
  border-bottom: 0.5px solid rgba(255, 255, 255, 0.08);
  -webkit-user-select: none;
  user-select: none;
}
.markdown-body >>> .code-block-inner {
  display: flex;
  overflow-x: auto;
  padding: 0;
}
.markdown-body >>> .code-line-numbers {
  display: flex;
  flex-direction: column;
  padding: 14px 0;
  min-width: 40px;
  text-align: right;
  -webkit-user-select: none;
  user-select: none;
  background: rgba(255, 255, 255, 0.03);
  border-right: 1px solid rgba(255, 255, 255, 0.08);
  flex-shrink: 0;
}
.markdown-body >>> .code-line-number {
  display: block;
  padding: 0 10px;
  font-size: 13px;
  line-height: 1.6;
  color: rgba(255, 255, 255, 0.3);
  font-family: 'Menlo', 'Consolas', monospace;
}
.markdown-body >>> .code-block-content {
  flex: 1;
  padding: 14px;
  min-width: 0;
}
.markdown-body >>> .code-block-content .code-line {
  display: block;
  line-height: 1.6;
  white-space: pre;
}
.markdown-body >>> code {
  font-family: 'Menlo', 'Consolas', monospace;
  font-size: 15px;
}
.markdown-body >>> p {
  margin: 8px 0;
}
.markdown-body >>> ul,
.markdown-body >>> ol {
  padding-left: 20px;
  margin: 8px 0;
}
.markdown-body >>> blockquote {
  border-left: 3px solid var(--primary-color);
  padding-left: 12px;
  margin: 8px 0;
  color: var(--ci-secondary-text);
}
.markdown-body >>> .table-wrapper {
  overflow-x: auto;
  margin: 8px 0;
  border-radius: var(--ci-radius-row);
  border: 1px solid var(--ci-divider);
}
.markdown-body >>> table.md-table {
  border-collapse: collapse;
  width: 100%;
  font-size: 15px;
}
.markdown-body >>> table.md-table th {
  background: var(--bg-color);
  font-weight: 600;
  color: var(--text-primary);
  padding: 10px 14px;
  text-align: left;
  border: 1px solid var(--ci-divider);
}
.markdown-body >>> table.md-table td {
  padding: 8px 14px;
  text-align: left;
  border: 1px solid var(--ci-divider);
  color: var(--text-primary);
}
.markdown-body >>> table.md-table tr:hover td {
  background: rgba(0, 122, 255, 0.03);
}
.markdown-body >>> .katex {
  font-size: 1.1em;
}
.markdown-body >>> .katex-display-wrapper {
  overflow-x: auto;
  overflow-y: hidden;
  padding: 8px 0;
  text-align: center;
}
.markdown-body >>> .katex-display {
  overflow-x: auto;
  overflow-y: hidden;
  padding: 8px 0;
  margin: 4px 0;
}
.markdown-body >>> .katex-html {
  max-width: 100%;
  overflow-x: auto;
}

/* LaTeX 文档样式 */
.markdown-body >>> .latex-document {
  line-height: 1.6;
  padding: 16px;
  border-radius: var(--ci-radius-row);
  border: 1px solid var(--ci-divider);
  margin: 8px 0;
}
.markdown-body >>> .latex-tt {
  font-family: 'Menlo', 'Consolas', 'Courier New', monospace;
  background: rgba(127, 127, 127, 0.1);
  padding: 1px 4px;
  border-radius: var(--ci-radius-row);
}
.markdown-body >>> .latex-pagebreak {
  border: none;
  border-top: 1px dashed var(--ci-divider);
  margin: 16px 0;
}
.markdown-body >>> .latex-block-wrapper {
  margin: 8px 0;
}
.markdown-body >>> .latex-colorbox {
  display: inline-block;
  padding: 2px 6px;
  border-radius: var(--ci-radius-row);
  line-height: 1.5;
}
.markdown-body >>> .latex-fbox {
  display: inline-block;
  border: 1px solid currentColor;
  padding: 4px 8px;
}
.markdown-body >>> .latex-parbox {
  display: block;
}
.markdown-body >>> .latex-list {
  padding-left: 2em;
  margin: 4px 0;
}
.markdown-body >>> .latex-list li {
  margin: 2px 0;
}
.markdown-body >>> .latex-quote {
  margin: 8px 0;
  padding: 8px 16px;
  border-left: 3px solid var(--ci-divider);
  font-style: italic;
  opacity: 0.9;
}
.markdown-body >>> .latex-verbatim {
  background: rgba(127, 127, 127, 0.08);
  padding: 8px 12px;
  border-radius: var(--ci-radius-row);
  font-family: 'Menlo', 'Consolas', monospace;
  font-size: 15px;
  white-space: pre-wrap;
}
.markdown-body >>> .latex-abstract {
  margin: 8px 0;
  padding: 8px 12px;
  font-size: 0.95em;
  opacity: 0.85;
}
.markdown-body >>> .latex-verse {
  margin: 8px 0;
  padding-left: 2em;
  white-space: pre-line;
}
/* LaTeX 字体大小 */
.markdown-body >>> .latex-tiny        { font-size: 0.5em; }
.markdown-body >>> .latex-footnotesize { font-size: 0.7em; }
.markdown-body >>> .latex-small       { font-size: 0.85em; }
.markdown-body >>> .latex-normalsize  { font-size: 1em; }
.markdown-body >>> .latex-large       { font-size: 1.2em; }
.markdown-body >>> .latex-Large       { font-size: 1.44em; }
.markdown-body >>> .latex-LARGE       { font-size: 1.73em; }
.markdown-body >>> .latex-huge        { font-size: 2.07em; }
.markdown-body >>> .latex-Huge        { font-size: 2.5em; }

.markdown-body >>> .latex-error {
  color: var(--danger-color, #FF3B30);
  background: rgba(var(--danger-rgb, 255, 59, 48), 0.1);
  padding: 2px 6px;
  border-radius: var(--ci-radius-row);
  font-size: 15px;
  font-family: 'Menlo', 'Consolas', monospace;
}
.markdown-body >>> h1 {
  font-size: 1.6em;
  font-weight: 700;
  margin: 16px 0 8px;
  padding-bottom: 6px;
  border-bottom: 0.5px solid var(--ci-divider);
}
.markdown-body >>> h2 {
  font-size: 1.4em;
  font-weight: 600;
  margin: 14px 0 6px;
  padding-bottom: 4px;
  border-bottom: 0.5px solid var(--ci-divider);
}
.markdown-body >>> h3 {
  font-size: 1.2em;
  font-weight: 600;
  margin: 12px 0 4px;
}
.markdown-body >>> h4 {
  font-size: 1.05em;
  font-weight: 600;
  margin: 10px 0 4px;
}
.markdown-body >>> h5,
.markdown-body >>> h6 {
  font-size: 1em;
  font-weight: 600;
  margin: 8px 0 4px;
  color: var(--ci-secondary-text);
}
.markdown-body >>> strong {
  font-weight: 700;
  color: var(--text-primary);
}
.markdown-body >>> em {
  font-style: italic;
}
.markdown-body >>> del {
  text-decoration: line-through;
  color: var(--ci-secondary-text);
}
.markdown-body >>> hr {
  border: none;
  border-top: 0.5px solid var(--ci-divider);
  margin: 16px 0;
}
.markdown-body >>> a {
  color: var(--ci-link-text);
  text-decoration: none;
}
.markdown-body >>> a:hover {
  text-decoration: underline;
}
/* 无超能岛浏览器权限时的链接纯文本样式（保持可读，但不可点击） */
.markdown-body >>> .msg-link-text {
  color: var(--text-primary);
  opacity: 0.85;
  word-break: break-all;
}
/* 无权限打开链接时，给纯文本加删除线提示 */
.markdown-body >>> .msg-link-no-perm {
  text-decoration: line-through;
  opacity: 0.6;
  cursor: not-allowed;
}
.markdown-body >>> img {
  max-width: 100%;
  border-radius: var(--ci-radius-row);
  margin: 8px 0;
}
.markdown-body >>> code:not(.hljs) {
  background: rgba(0, 122, 255, 0.08);
  color: var(--ci-link-text);
  padding: 2px 6px;
  border-radius: var(--ci-radius-row);
  font-family: 'Menlo', 'Consolas', monospace;
  font-size: 0.9em;
}
.markdown-body >>> input[type="checkbox"] {
  margin-right: 6px;
}
.markdown-body >>> .task-list-item {
  list-style: none;
  margin-left: -20px;
}

/* 论坛媒体元素：可点击预览/长按转存 */
.markdown-body >>> .md-media {
  max-width: 100%;
  max-height: 400px;
  border-radius: var(--ci-radius-row);
  cursor: pointer;
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  transition: transform .18s ease, opacity .18s ease;
}
.markdown-body >>> .md-media:active {
  opacity: 0.85;
}

/* 详情媒体按阅读宽度居中；不沿用评论缩略图的左对齐与高度上限。 */
.full-detail-content.markdown-body >>> img { display: block; max-width: 100%; max-height: 340px; width: auto; height: auto; margin: 16px auto; object-fit: contain; }
/* 视频包裹器 */
.markdown-body >>> .md-video-wrapper {
  position: relative;
  display: inline-block;
  max-width: 720px;
  width: 100%;
  margin: 8px 0;
  border-radius: var(--ci-radius-row);
  overflow: hidden;
  background: #000;
}
.markdown-body >>> .md-video {
  display: block;
  width: 100%;
  max-height: 400px;
  border-radius: var(--ci-radius-row);
  background: #000;
}
/* 视频播放按钮覆盖层 */
.markdown-body >>> .md-video-play {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  z-index: 1;
}
.markdown-body >>> .md-video-play i {
  color: #fff;
  font-size: 18px;
  margin-left: 2px;
}
/* 音频 */
.markdown-body >>> .md-audio-wrapper {
  max-width: 360px;
  margin: 6px 0;
}
.markdown-body >>> .md-audio {
  width: 100%;
  height: 48px;
  border-radius: var(--ci-radius-row);
}
.markdown-body >>> .md-media-hint {
  font-size: 13px;
  color: var(--ci-secondary-text);
  margin-top: 4px;
  text-align: center;
}


@media (max-width: 759px) {
  .community-body { flex-direction: column; }
  .community-sidebar { width: 100%; padding: 4px 12px; border-right: 0; border-bottom: .5px solid var(--ci-divider); overflow-x: auto; }
  .sidebar-caption { display: none; }
  .sidebar-menu { flex-direction: row; min-height: 48px; }
  .sidebar-menu-item { flex-shrink: 0; width: auto; margin: 0 4px 0 0; padding: 8px 12px; white-space: nowrap; font-size: 15px; }
  .sidebar-menu-item:last-child { margin-top: 0; }
  .sidebar-menu-item i { width: 20px; margin-right: 8px; }
  .content-header { padding: 12px 16px; min-height: 68px; }
  .forum-toolbar { top: 12px; right: 16px; left: 16px; padding: 0; min-height: 0; }
  .forum-panel .content-list { padding-top: 132px; }
  .header-actions { flex-wrap: wrap; }
  .header-actions > * + * { margin-left: 8px; }
  .header-actions .search-box { flex: 1 0 100%; margin: 0 0 8px; }
  .sort-select { margin-left: 0; margin-right: auto; }
  .forum-sort { margin-left: 0; margin-right: auto; }
  .forum-panel .tag-filter-bar { margin-top: 124px; }
  .content-list { padding: 16px; }
  .tag-filter-bar { padding: 0 16px; }
  .feed-post .post-info { padding: 20px 16px 12px; }
  .view-list .feed-post .post-info { padding: 20px 16px; }
  .view-list .post-cover-frame { flex-basis: 100px; width: 100px; margin: 20px 16px 20px 0; }
  .ranking-item { padding: 20px 0; }
  .ranking-actions { flex-direction: column; margin-left: 4px; }
  .ranking-title { font-size: 18px; line-height: 26px; }
  .mine-hero { margin: 4px 16px 16px; }
  .mine-columns { padding: 0 16px 24px; }
  .mine-hero-top { flex-direction: column; }
  .mine-actions { margin-top: 12px; }
  .full-detail-header { padding: 8px 16px; }
  .full-detail-layout { padding: 20px; }
  .full-detail-article { padding: 0; overflow: visible; }
  .full-detail-title { font-size: 26px; line-height: 36px; }
  .detail-discussion { margin-top: 16px; overflow: visible; }
  .comments-section { padding: 20px 0 0; overflow: visible; }
  .comment-reply { flex-direction: row; }
  .full-detail-comment-bar { position: relative; }
  .detail-comment-input { order: 0; flex: 1; width: auto; margin-bottom: 0; }
  .btn-send { margin-left: 8px; }
  .modal-overlay { padding: 12px; }
  .modal-body, .results-modal-body { padding: 20px; }
  .composer-body { display: block; padding: 0; }
  .compose-editor { padding: 20px; }
  .compose-options { padding: 20px; border-left: 0; border-top: .5px solid var(--ci-divider); }
  .compose-options .group-checkboxes { flex-direction: row; }
  .modal-header, .results-modal-header { padding: 8px 16px; }
  .modal-footer { padding: 12px 16px; }
  .type-btn { flex-direction: column; font-size: 13px; }
  .type-btn i { margin: 0 0 4px; }
}
@media (max-width: 460px) {
  .sidebar-menu-item { padding: 8px 10px; }
  .sidebar-menu-item i { margin-right: 6px; }
  .view-list .post-cover-frame { flex-basis: 80px; width: 80px; margin-right: 12px; }
  .view-list .has-cover .post-byline { margin-right: -92px; }
  .view-list .has-cover .post-cover-frame { margin-top: 80px; }
  .post-stats > * + * { margin-left: 14px; }
  .full-detail-article { padding: 0; }
  .results-poll-info, .results-survey-opt-info { flex-direction: column; }
  .results-poll-stats, .results-survey-opt-stats { margin-top: 4px; }
}
@media (max-height: 450px) {
  .community-sidebar { padding-top: 8px; padding-bottom: 8px; }
  .sidebar-caption { display: none; }
  .content-header { min-height: 56px; padding-top: 6px; padding-bottom: 6px; }
  .forum-toolbar { min-height: 0; padding-top: 0; padding-bottom: 0; top: 8px; }
  .full-detail-header { min-height: 52px; padding-top: 4px; padding-bottom: 4px; }
  .full-detail-layout { padding-top: 8px; padding-bottom: 8px; }
  .modal-overlay { padding: 8px; }
  .modal-header, .results-modal-header, .modal-footer { padding-top: 4px; padding-bottom: 4px; }
}
@media (prefers-reduced-motion: reduce) {
  .community-page *, .community-page *::before, .community-page *::after { animation: none; transition: none; scroll-behavior: auto; }
}
@media (prefers-reduced-transparency: reduce) {
  .forum-toolbar, .full-detail-header, .image-menu-popup { background: var(--card-bg); -webkit-backdrop-filter: none; backdrop-filter: none; }
}

/* 主内容到顶；仅侧栏首行与返回避让，不能给整页加一条空白。 */
.community-sidebar { padding-top: 4px; }
.sidebar-caption { min-height: 48px; display: flex; align-items: center; padding-left: 60px; box-sizing: border-box; }
@media (max-width: 759px) { .community-sidebar { padding-left: 72px; } .sidebar-caption { display: none; }
  /* 窄屏侧栏已整体右移避让返回键，发帖胶囊回落到同一左边界 */
  .community-quick { margin: calc(8px + env(safe-area-inset-top, 0px)) 0 8px 0; } }


/* 玻璃只围绕输入或单个操作，不能由未定位的背景层连成整条。 */
.search-box, .forum-sort, .view-switch, .compose-btn { position: relative; }
.view-switch { padding: 0; border: 0; background: transparent; box-shadow: none; }
.view-switch .view-switch-btn + .view-switch-btn { margin-left: 6px; }
</style>
