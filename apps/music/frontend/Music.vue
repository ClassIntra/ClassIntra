<template>
  <div class="music-page">
    <div class="music-list-page" :class="{ 'library-open': libraryNavOpen }" :aria-hidden="playerVisible ? 'true' : null">
      <AppNavBar title="音乐" :show-back="true" />

      <div class="list-layout" :class="{ 'with-mini-player': currentSong }" @touchstart.passive="onLibraryEdgeTouchStart" @touchend.passive="onLibraryEdgeTouchEnd">
        <button v-if="libraryNavOpen" type="button" class="library-backdrop" aria-label="关闭曲库侧栏" @click="libraryNavOpen = false"></button>
        <div id="music-library-nav" class="list-sidebar scrollbar-thin" :class="{ 'no-ncm': !ncmAvailable }" aria-label="音乐资料库" @keydown.esc="libraryNavOpen = false">
          <div class="sidebar-nav">
            <!-- 顶部不再放文字占位：库切换器直接与浮动返回球同排，占满 44px 导航带 -->
            <!-- 库切换器：插件已安装时显示，网易云为主库 -->
            <div v-if="ncmAvailable" class="library-switch" :data-active="librarySource">
              <span class="library-switch-thumb" aria-hidden="true"></span>
              <button class="library-switch-btn" title="网易云音乐" aria-label="网易云音乐" :aria-pressed="(librarySource === 'ncm') ? 'true' : 'false'" :class="{ active: librarySource === 'ncm' }" @click="switchLibrary('ncm')">
                <i class="fa-solid fa-cloud"></i>
                <span>网易</span>
              </button>
              <button class="library-switch-btn" title="本地音乐" aria-label="本地音乐" :aria-pressed="(librarySource === 'local') ? 'true' : 'false'" :class="{ active: librarySource === 'local' }" @click="switchLibrary('local')">
                <i class="fa-solid fa-hard-drive"></i>
                <span>本地</span>
              </button>
            </div>

            <!-- 本地音乐页面 -->
            <template v-if="!ncmAvailable || librarySource === 'local'">
              <button type="button" class="sidebar-item" :class="{ active: activeTab === 'all' }" @click="activeTab = 'all'; libraryNavOpen = false">
                <i class="fa-solid fa-music"></i>
                <span>全部歌曲</span>
              </button>
              <button type="button" class="sidebar-item" :class="{ active: activeTab === 'recent' }" @click="activeTab = 'recent'; libraryNavOpen = false">
                <i class="fa-solid fa-clock-rotate-left"></i>
                <span>最近播放</span>
              </button>
              <button type="button" class="sidebar-item" :class="{ active: activeTab === 'favorites' }" @click="activeTab = 'favorites'; libraryNavOpen = false">
                <i class="fa-solid fa-heart"></i>
                <span>我的收藏</span>
              </button>
              <div class="sidebar-divider"></div>
              <div class="sidebar-label">歌单</div>
              <button type="button"
                v-for="pl in playlists"
                :key="pl.id"
                class="sidebar-item"
                :class="{ active: typeof activeTab === 'number' && activeTab === pl.id }"
                @click="openPlaylistDetail(pl); libraryNavOpen = false"
              >
                <i class="fa-solid fa-list"></i>
                <span class="sidebar-item-name">{{ pl.name }}</span>
              </button>
              <div v-if="playlists.length === 0" class="sidebar-empty">暂无歌单</div>
              <div v-if="!isLoggedIn" class="sidebar-divider"></div>
              <button type="button" v-if="!isLoggedIn" class="sidebar-item" @click="goLogin(); libraryNavOpen = false">
                <i class="fa-solid fa-right-to-bracket"></i>
                <span>登录后云端同步</span>
              </button>
            </template>

            <!-- 网易云音乐页面 -->
            <template v-else>
              <div class="sidebar-label">在线音乐</div>
              <button type="button" class="sidebar-item" :class="{ active: activeTab === 'ncm-daily' }" @click="openNcmTab('ncm-daily'); libraryNavOpen = false">
                <i class="fa-solid fa-calendar-day"></i>
                <span>每日推荐</span>
                <i v-if="!ncmLoggedIn" class="fa-solid fa-lock sidebar-item-lock" title="需登录网易云"></i>
              </button>
              <button type="button" class="sidebar-item" :class="{ active: activeTab === 'ncm-top' }" @click="openNcmTab('ncm-top'); libraryNavOpen = false">
                <i class="fa-solid fa-fire"></i>
                <span>热歌排行榜</span>
              </button>
              <button type="button" class="sidebar-item" :class="{ active: activeTab === 'ncm-fav' }" @click="openNcmTab('ncm-fav'); libraryNavOpen = false">
                <i class="fa-solid fa-heart"></i>
                <span>网易云收藏</span>
              </button>
              <div class="sidebar-divider"></div>
              <div class="sidebar-label">{{ ncmLoggedIn ? '网易云歌单' : '推荐歌单' }}</div>
              <button type="button"
                v-for="pl in ncmPlaylists"
                :key="'ncm-pl-' + pl.id"
                class="sidebar-item"
                :class="{ active: activeTab === 'ncm-pl-' + pl.id }"
                @click="openNcmTab('ncm-pl-' + pl.id); libraryNavOpen = false"
              >
                <i class="fa-solid fa-cloud"></i>
                <span class="sidebar-item-name">{{ pl.name }}</span>
              </button>
              <button type="button" v-if="!ncmLoggedIn" class="sidebar-item" @click="startQrLogin(); libraryNavOpen = false">
                <i class="fa-solid fa-qrcode"></i>
                <span>扫码登录网易云</span>
              </button>
              <div v-if="!ncmLoggedIn" class="ncm-guest-tip">未登录也可搜索、播放、看热歌榜与推荐歌单；收藏先存在本机，登录后自动同步云端</div>
              <!-- 账号入口：只打开账号面板，绝不直接退登。
                   2026-10-22 修复：此前这里绑的是 @click="ncmLogout"，用户点自己的昵称
                   想看看账号信息，直接被踢下线（无确认、无退路）。 -->
              <button type="button" v-if="ncmLoggedIn" class="sidebar-item" @click="openNcmAccount(); libraryNavOpen = false" title="查看账号信息" aria-label="查看账号信息">
                <i class="fa-solid fa-circle-user"></i>
                <span class="sidebar-item-name">{{ ncmProfile && ncmProfile.nickname ? ncmProfile.nickname : '已登录' }}</span>
              </button>
            </template>
          </div>
          <button v-if="!ncmAvailable || librarySource === 'local'" class="sidebar-create-btn" @click="showCreatePlaylist = true; libraryNavOpen = false">
            <i class="fa-solid fa-plus"></i>
            <span>新建歌单</span>
          </button>
        </div>

        <div class="list-content scrollbar-thin" ref="listBody">
          <div class="list-search">
            <div class="search-box" role="search" v-optical-glass>
              <i class="fa-solid fa-magnifying-glass"></i>
              <input
                v-model="searchQuery"
                aria-label="搜索歌曲、歌手或歌单"
                :placeholder="isNcmTab ? '搜索网易云音乐，回车搜索' : '搜索歌曲或艺术家'"
                @keyup.enter="onSearchEnter"
                @input="onNcmInput"
                @focus="onNcmFocus"
                @blur="onNcmBlur"
              />
              <button v-if="searchQuery" type="button" class="search-clear" aria-label="清除搜索" @click="searchQuery = ''">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div v-if="isNcmTab && ncmSuggestShow && ncmSuggest.length" class="ncm-suggest scrollbar-thin">
              <button type="button" v-for="(sg, i) in ncmSuggest" :key="i" class="ncm-suggest-item" @mousedown.prevent @click="pickNcmSuggest(sg)">
                <i class="fa-solid fa-magnifying-glass"></i>
                <span class="ncm-suggest-name">{{ sg.name }}</span>
                <span v-if="sg.meta" class="ncm-suggest-meta">{{ sg.meta }}</span>
              </button>
            </div>
            <!-- 最近搜索：网易云 tab 空输入框时显示（localStorage 持久化，点击直接搜索） -->
            <div v-if="isNcmTab && !searchQuery && searchHistory.length && !ncmSuggestShow" class="ncm-history">
              <div class="ncm-history-head">
                <span>最近搜索</span>
                <button class="ncm-history-clear" @click="clearSearchHistory"><i class="fa-solid fa-xmark"></i><span>清除</span></button>
              </div>
              <div class="ncm-history-chips">
                <button v-for="(h, i) in searchHistory" :key="i" class="ncm-history-chip" @mousedown.prevent @click="pickSearchHistory(h)">{{ h }}</button>
              </div>
            </div>
            <!-- 搜索分类切换：单曲 / 歌手 / 歌单（网易云 tab 专属） -->
            <div v-if="isNcmTab && (searchQuery.trim() || ncmLastKeyword)" class="ncm-search-tabs">
              <button
                v-for="cat in ncmSearchCats"
                :key="cat.type"
                class="ncm-search-tab"
                :aria-pressed="(ncmSearchType === cat.type) ? 'true' : 'false'" :class="{ active: ncmSearchType === cat.type }"
                @click="setNcmSearchType(cat.type)"
              >{{ cat.label }}</button>
            </div>
          </div>

          <!-- 封面摘要控制在一行内容高度；只使用接口和当前曲目的真实素材。 -->
          <section class="collection-header" aria-labelledby="music-collection-title">
            <div class="collection-cover" aria-hidden="true">
              <!-- 兜底始终位于图片下方，只有 load 成功的图片才显示。 -->
              <div class="collection-cover-fallback">
                <i :class="collectionPresentation.icon"></i>
                <span>{{ collectionPresentation.title }}</span>
              </div>
              <div v-if="collectionArtwork.length" class="collection-cover-images" :class="{ 'cover-mosaic': collectionArtwork.length > 1 }">
                <img v-for="cover in collectionArtwork" :key="cover" class="collection-cover-image" :class="{ 'is-loaded': loadedCollectionCovers.indexOf(cover) !== -1 }" :src="cover" alt="" decoding="async" @load="onCollectionCoverLoad(cover)" @error="onCollectionCoverError(cover)" />
              </div>
            </div>
            <div class="collection-info">
              <div class="collection-kind">{{ collectionPresentation.kind }}</div>
              <h2 id="music-collection-title" class="collection-title">{{ collectionPresentation.title }}</h2>
              <div class="collection-meta">
                <span v-if="collectionPresentation.author" class="collection-author">{{ collectionPresentation.author }}</span>
                <span>{{ isNcmTab ? ncmCountLabel : filteredSongs.length + ' 首歌曲' }}</span>
              </div>
              <p v-if="collectionPresentation.description" class="collection-description">{{ collectionPresentation.description }}</p>
            </div>
            <div v-if="!ncmEntityMode" class="collection-actions">
              <button class="playlist-action-btn collection-play" :disabled="!filteredSongs.length || songsLoading || (isNcmTab && ncmLoading)" @click="playCollection">
                <i class="fa-solid fa-play"></i>
                <span>播放全部</span>
              </button>
              <template v-if="typeof activeTab === 'number' && currentPlaylist">
                <button class="collection-secondary" @click="editPlaylist(activeTab)" title="编辑歌单"><i class="fa-solid fa-pen"></i><span>编辑</span></button>
                <button v-if="isLoggedIn" class="collection-secondary" @click="sharePlaylist(activeTab)" title="分享歌单"><i class="fa-solid fa-share-nodes"></i><span>分享</span></button>
                <button class="collection-secondary playlist-action-btn-danger" @click="deletePlaylist(activeTab)" title="删除歌单"><i class="fa-solid fa-trash"></i><span>删除</span></button>
              </template>
            </div>
          </section>

          <div v-if="!ncmEntityMode && filteredSongs.length" class="track-toolbar">
            <span class="track-toolbar-title">{{ activeTab === 'ncm-top' ? '榜单歌曲' : '歌曲' }}</span>
            <span v-if="!isNcmTab" class="track-toolbar-hint">{{ searchQuery ? '搜索结果' : '标题 / 艺术家' }}</span>
            <select v-if="isNcmTab" class="ncm-quality-select" :value="ncmQuality" @change="onNcmQualityChange" title="网易云音质，下一首生效" aria-label="网易云音质，下一首生效">
                <option value="">音质：跟随服务器</option>
                <option value="standard">标准音质</option>
                <option value="higher">较高音质</option>
                <option value="exhigh">极高音质</option>
                <option value="lossless">无损音质</option>
            </select>
          </div>

          <div v-if="songsLoading || (isNcmTab && ncmLoading)" class="list-loading">
            <div class="loading-spinner"></div>
            <span>加载中...</span>
          </div>

          <!-- 搜索结果-歌手列表（点击进入歌手 tab） -->
          <div v-else-if="isNcmTab && ncmSearchType === 100" class="ncm-entity-list">
            <div
              v-for="ar in ncmSearchResults"
              :key="'ncm-ar-' + ar.id"
              class="ncm-entity-row"
              role="button"
              tabindex="0"
              @keydown.enter="openNcmTab('ncm-ar-' + ar.id)"
              @keydown.space.prevent="openNcmTab('ncm-ar-' + ar.id)"
              @click="openNcmTab('ncm-ar-' + ar.id)"
            >
              <div class="ncm-entity-avatar">
                <img v-if="ar.coverUrl" :src="listCover(ar.coverUrl)" loading="lazy" decoding="async" @error="$event.target.style.display = 'none'" />
                <i v-else class="fa-solid fa-user"></i>
              </div>
              <div class="ncm-entity-info">
                <div class="ncm-entity-name">{{ ar.name }}</div>
                <div class="ncm-entity-meta">{{ ar.alias ? ar.alias + ' · ' : '' }}{{ ar.count }} 首歌曲</div>
              </div>
              <i class="fa-solid fa-chevron-right ncm-entity-arrow"></i>
            </div>
          </div>

          <!-- 搜索结果-歌单列表（点击进入歌单 tab） -->
          <div v-else-if="isNcmTab && ncmSearchType === 1000" class="ncm-entity-list">
            <div
              v-for="pl in ncmSearchResults"
              :key="'ncm-pl-' + pl.id"
              class="ncm-entity-row"
              role="button"
              tabindex="0"
              @keydown.enter="openNcmTab('ncm-pl-' + pl.id)"
              @keydown.space.prevent="openNcmTab('ncm-pl-' + pl.id)"
              @click="openNcmTab('ncm-pl-' + pl.id)"
            >
              <div class="ncm-entity-cover">
                <img v-if="pl.coverUrl" :src="listCover(pl.coverUrl)" loading="lazy" decoding="async" @error="$event.target.style.display = 'none'" />
                <i v-else class="fa-solid fa-record-vinyl"></i>
              </div>
              <div class="ncm-entity-info">
                <div class="ncm-entity-name">{{ pl.name }}</div>
                <div class="ncm-entity-meta">{{ pl.count }} 首 · {{ pl.creator || '网易云歌单' }}</div>
              </div>
              <i class="fa-solid fa-chevron-right ncm-entity-arrow"></i>
            </div>
          </div>

          <div v-else class="song-list">
            <div
              v-for="(song, songIndex) in filteredSongs"
              :key="song.id"
              class="song-row"
              role="group"
              tabindex="0"
              :aria-label="'播放 ' + song.title + '，' + song.artist"
              @keydown.enter.self="playSong(song)"
              @keydown.space.self.prevent="playSong(song)"
              :class="{ active: currentSong && currentSong.id === song.id }"
              @click="playSong(song)"
              @contextmenu.prevent="onSongContextMenu(song)"
            >
              <span class="song-row-number" :class="{ 'top-ranked': activeTab === 'ncm-top' && songIndex < 3 }" aria-hidden="true">{{ songIndex + 1 }}</span>
              <div class="song-row-cover">
                <!-- 慢网络时保持兜底可见，成功加载后仅揭开当前图片。 -->
                <div class="cover-fallback-sm" :style="coverFallbackStyle(song)">
                  <i class="fa-solid fa-music"></i>
                </div>
                <img v-if="song.coverUrl" :key="song.coverUrl" :src="listCover(song.coverUrl)" loading="lazy" decoding="async" @load="$event.target.classList.add('is-loaded')" @error="onCoverError(song)" />
                <div v-if="currentSong && currentSong.id === song.id && isPlaying" class="cover-playing-sm">
                  <div class="eq-bar"></div>
                  <div class="eq-bar"></div>
                  <div class="eq-bar"></div>
                </div>
              </div>
              <div class="song-row-info">
                <div class="song-row-title">{{ song.title }}</div>
                <div class="song-row-artist">{{ song.artist }}</div>
              </div>
              <span v-if="song.format" class="song-row-format" :class="{ 'song-row-vip': song.format === 'VIP' }">{{ song.format }}</span>
              <button class="song-row-fav" @click.stop="toggleFavorite(song)" :title="song.isFavorite ? '取消收藏' : '收藏'" :aria-label="song.isFavorite ? '取消收藏' : '收藏'">
                <i
                  v-if="song.source === 'netease'"
                  :key="song.isFavorite ? 'fav-on' : 'fav-off'"
                  :class="[song.isFavorite ? 'fa-solid fa-heart' : 'fa-regular fa-heart', { 'fav-pop': song.isFavorite }]"
                  :style="song.isFavorite ? 'color: var(--danger-color)' : ''"
                ></i>
                <i
                  v-else
                  :key="song.isFavorite ? 'fav-on' : 'fav-off'"
                  :class="[song.isFavorite ? 'fa-solid fa-star' : 'fa-regular fa-star', { 'fav-pop': song.isFavorite }]"
                  :style="song.isFavorite ? 'color: var(--primary-color)' : ''"
                ></i>
              </button>
              <button v-if="song.source !== 'netease'" class="song-row-more" @click.stop="openAddToPlaylist(song)" title="添加到歌单" aria-label="添加到歌单">
                <i class="fa-solid fa-ellipsis"></i>
              </button>
              <button
                v-if="typeof activeTab === 'number'"
                class="song-row-remove"
                @click.stop="removeFromPlaylist(activeTab, song.id)"
                title="从歌单移除"
               aria-label="从歌单移除">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
          </div>

          <div v-if="isNcmTab && ncmHasMore" class="ncm-load-more">
            <button class="playlist-action-btn" :disabled="ncmLoadingMore" @click="loadNcmMore">
              <i :class="ncmLoadingMore ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-chevron-down'"></i>
              <span>{{ ncmLoadingMore ? '加载中...' : '加载更多' }}</span>
            </button>
          </div>

          <!-- 搜索失败态（风控/网络错误）：优先于普通空态，提供重试入口 -->
          <div v-if="isNcmTab && ncmSearchError && !ncmLoading" class="list-empty">
            <i class="fa-solid fa-circle-exclamation"></i>
            <p>{{ ncmSearchError }}</p>
            <!-- 匿名请求最易被网易云设备验证拦截（-462），未登录时给登录引导 -->
            <button v-if="!ncmLoggedIn" class="playlist-action-btn" @click="startQrLogin">
              <i class="fa-solid fa-qrcode"></i>
              <span>扫码登录网易云（降低拦截）</span>
            </button>
            <button class="playlist-action-btn" @click="onSearchEnter">
              <i class="fa-solid fa-rotate-right"></i>
              <span>重试</span>
            </button>
          </div>

          <div v-if="!songsLoading && !(isNcmTab && ncmLoading) && filteredSongs.length === 0 && !ncmSearchError && !(isNcmTab && ncmSearchType !== 1)" class="list-empty">
            <template v-if="isNcmTab && !ncmLoggedIn && !searchQuery && (activeTab === 'ncm-fav' || activeTab === 'ncm-daily')">
              <i class="fa-solid fa-cloud"></i>
              <p>登录网易云，开启每日推荐与海量在线曲库</p>
              <button class="playlist-action-btn" @click="startQrLogin">
                <i class="fa-solid fa-right-to-bracket"></i>
                <span>扫码 / 手机号登录</span>
              </button>
            </template>
            <template v-else>
              <i class="fa-solid fa-music"></i>
              <p>{{ searchQuery ? '未找到匹配的歌曲' : (activeTab === 'favorites' ? '暂无收藏' : (typeof activeTab === 'number' ? '歌单为空' : (isNcmTab ? '暂无内容' : '暂无歌曲'))) }}</p>
            </template>
          </div>

          <!-- 搜索实体结果空态（歌手/歌单分类下无结果） -->
          <div v-if="isNcmTab && ncmSearchType !== 1 && !ncmLoading && ncmSearchResults.length === 0 && ncmLastKeyword && !ncmSearchError" class="list-empty">
            <i class="fa-solid fa-magnifying-glass"></i>
            <p>未找到匹配的{{ ncmSearchType === 100 ? '歌手' : '歌单' }}，换个关键词试试</p>
          </div>
        </div>
      </div>

      <transition name="mini-slide">
        <div v-if="currentSong && !showPlayer" class="mini-player" role="group" aria-label="正在播放" @click="openPlayer">
          <div class="mini-cover" :class="{ 'mini-cover-spin': isPlaying }">
            <img v-if="currentSong.coverUrl" :src="currentSong.coverUrl" @error="onCoverError(currentSong)" />
            <div v-else class="mini-cover-fallback">
              <i class="fa-solid fa-music"></i>
            </div>
          </div>
          <button ref="playerLauncher" type="button" class="mini-info" aria-label="打开正在播放" @click.stop="openPlayer">
            <div class="mini-title">{{ currentSong.title }}</div>
            <div class="mini-artist">{{ currentSong.artist }}</div>
          </button>
          <!-- 进度由歌词引擎直写 DOM（syncPlaybackUi），不走响应式避免 10Hz 全组件重渲染 -->
          <div class="mini-progress" ref="miniProgressFill"></div>
          <button type="button" class="mini-btn mini-btn-main" :aria-label="isPlaying ? '暂停' : '播放'" @click.stop="togglePlay">
            <i :class="isPlaying ? 'fa-solid fa-pause' : 'fa-solid fa-play'"></i>
          </button>
          <button type="button" class="mini-btn" aria-label="下一首" @click.stop="nextSong">
            <i class="fa-solid fa-forward-step"></i>
          </button>
        </div>
      </transition>
    </div>

    <transition name="player-slide">
      <div v-if="playerVisible" ref="playerDialog" class="player-page" role="dialog" aria-modal="true" aria-label="正在播放" tabindex="-1" :class="['effect-' + effectMode, { playing: isPlaying }]" @keydown.esc="onPlayerEscape">
        <div class="player-bg" aria-hidden="true">
          <div class="player-bg-image" :style="bgImageStyle"></div>
          <div class="player-bg-image player-bg-image-next" :style="bgImageNextStyle"></div>
          <!-- 氛围只采样真实封面，选中的动态效果仅作用于装饰背景。 -->
          <div class="player-bg-blob player-bg-blob-a" :style="bgBlobStyleA"></div>
          <div class="player-bg-blob player-bg-blob-b" :style="bgBlobStyleB"></div>
          <div class="player-bg-glow"></div>
          <div class="player-bg-noise"></div>
          <div class="player-bg-overlay"></div>
        </div>

        <div class="player-header" @click="sleepMenuShow = false">
          <button v-optical-glass type="button" aria-label="收起播放器" class="player-back-btn player-dark-glass" @click="closePlayer">
            <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
          </button>
          <div class="player-header-center">
            <span class="player-header-label">正在播放<span v-if="queuePosLabel"> · {{ queuePosLabel }}</span></span>
            <span class="player-header-song">{{ currentSong.title }} — {{ currentSong.artist }}</span>
          </div>
          <div v-optical-glass class="player-header-tools player-dark-glass" role="group" aria-label="定时与播放效果">
            <button
              type="button" ref="sleepTrigger" class="player-effect-btn player-sleep-btn"
              :aria-label="sleepTimerEnd ? '睡眠定时，剩余 ' + sleepTimerLabel : '睡眠定时'" aria-controls="music-sleep-menu" :aria-expanded="sleepMenuShow ? 'true' : 'false'"
              :class="{ on: sleepTimerEnd > 0 }"
              @click.stop="sleepMenuShow = !sleepMenuShow"
              :title="sleepTimerEnd ? '睡眠定时：' + sleepTimerLabel : '睡眠定时'"
            >
              <i class="fa-solid fa-moon" aria-hidden="true"></i>
              <span class="effect-label">{{ sleepTimerLabel }}</span>
            </button>
            <button type="button" class="player-effect-btn" @click="toggleEffectMode" :title="effectModeLabel" :aria-label="effectModeLabel">
              <i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>
              <span class="effect-label">{{ effectModeLabel }}</span>
            </button>
          </div>
        </div>

        <div v-if="sleepMenuShow" v-optical-glass id="music-sleep-menu" class="sleep-menu player-dark-glass" role="group" aria-label="睡眠定时选项">
          <button type="button" class="sleep-menu-item" @click="setSleepTimer(15)">15 分钟后暂停</button>
          <button type="button" class="sleep-menu-item" @click="setSleepTimer(30)">30 分钟后暂停</button>
          <button type="button" class="sleep-menu-item" @click="setSleepTimer(60)">60 分钟后暂停</button>
          <button type="button" class="sleep-menu-item" @click="setSleepTimer(90)">90 分钟后暂停</button>
          <button v-if="sleepTimerEnd > 0" type="button" class="sleep-menu-item sleep-menu-cancel" @click="cancelSleepTimer">取消定时</button>
        </div>

        <div ref="playerContent" class="player-content" :class="{ 'has-reading-panel': playerPanelOpen }">
          <div v-show="!playerPanelOpen" class="player-artwork">
              <div class="album-art-wrap">
                <div class="album-shadow" :style="albumShadowStyle"></div>
                <div class="album-art-box">
                  <div class="album-art-fallback" :style="placeholderStyle" aria-hidden="true">
                    <i class="fa-solid fa-music"></i>
                  </div>
                  <img v-if="currentSong.coverUrl" :key="currentSong.coverUrl" :src="currentSong.coverUrl" class="album-art" :alt="currentSong.title + ' 封面'" decoding="async" @load="$event.target.classList.add('is-loaded')" @error="onCoverError(currentSong)" />
                </div>
              </div>
          </div>
          <div class="player-left">
            <div class="album-section">
              <div class="song-meta">
                <div class="song-meta-title-row">
                  <h2 class="song-meta-title" :title="currentSong.title">{{ currentSong.title }}</h2>
                  <button class="song-meta-fav" @click.stop="toggleFavorite(currentSong)" :title="currentSong.isFavorite ? '取消收藏' : '收藏'" :aria-label="currentSong.isFavorite ? '取消收藏' : '收藏'">
                    <i
                      v-if="currentSong.source === 'netease'"
                      :class="currentSong.isFavorite ? 'fa-solid fa-heart' : 'fa-regular fa-heart'"
                      :style="currentSong.isFavorite ? 'color: var(--danger-color)' : ''"
                    ></i>
                    <i v-else :class="currentSong.isFavorite ? 'fa-solid fa-star' : 'fa-regular fa-star'" :style="currentSong.isFavorite ? 'color: var(--primary-color)' : ''"></i>
                  </button>
                </div>
                <p class="song-meta-artist">
                  <template v-if="currentArtists.length">
                    <span
                      v-for="(a, ai) in currentArtists"
                      :key="a.id"
                      class="song-meta-artist-name song-meta-artist-link"
                      role="button"
                      tabindex="0"
                      @keydown.enter.stop="openArtistPage(a)"
                      @keydown.space.stop.prevent="openArtistPage(a)"
                      @click.stop="openArtistPage(a)"
                    >{{ a.name }}<span v-if="ai < currentArtists.length - 1" class="song-meta-artist-sep"> / </span></span>
                  </template>
                  <span v-else class="song-meta-artist-name">{{ currentSong.artist }}</span>
                </p>
              </div>
            </div>

            <div class="progress-section">
              <div
                class="progress-track-wrap"
                role="slider"
                tabindex="0"
                aria-label="播放进度"
                aria-valuemin="0"
                aria-valuenow="0"
                :aria-disabled="duration > 0 ? 'false' : 'true'"
                :aria-valuemax="Math.round(duration || 0)"
                @keydown="onProgressKeyDown"
                :class="{ dragging: isDragging }"
                @mousedown="onProgressMouseDown"
                @touchstart.prevent="onProgressTouchStart"
                ref="progressBar"
              >
                <div class="progress-track"></div>
                <div class="progress-buffered" :style="bufferedStyle"></div>
                <!-- 进度条 / 时间文本由引擎直写 DOM（syncPlaybackUi），脱离响应式时钟 -->
                <div class="progress-fill" ref="progressFill"></div>
                <div class="progress-thumb" ref="progressThumb"></div>
              </div>
              <div class="time-row">
                <span ref="timeNow">0:00</span>
                <span ref="timeRemaining">-{{ formattedDuration }}</span>
              </div>
            </div>

            <div class="controls-section" role="group" aria-label="播放控制">
              <button type="button" class="ctrl" @click="prevSong" title="上一首" aria-label="上一首">
                <svg class="transport-symbol" viewBox="0 0 32 32" fill="currentColor" stroke="none" aria-hidden="true" focusable="false"><path d="M16 6.5v19L2.5 16zM30 6.5v19L16.5 16z" /></svg>
              </button>
              <button type="button" class="ctrl ctrl-main" @click="togglePlay" :title="isPlaying ? '暂停' : '播放'" :aria-label="isPlaying ? '暂停' : '播放'">
                <svg class="transport-symbol" viewBox="0 0 32 32" fill="currentColor" stroke="none" aria-hidden="true" focusable="false">
                  <g v-if="isPlaying"><rect x="7" y="5" width="6" height="22" rx="1.5" /><rect x="19" y="5" width="6" height="22" rx="1.5" /></g>
                  <path v-else d="M8 5.2c0-1.1 1.2-1.7 2.1-1.2l18 10.8c.9.5.9 1.9 0 2.4L10.1 28c-.9.5-2.1-.1-2.1-1.2z" />
                </svg>
              </button>
              <button type="button" class="ctrl" @click="nextSong" title="下一首" aria-label="下一首">
                <svg class="transport-symbol" viewBox="0 0 32 32" fill="currentColor" stroke="none" aria-hidden="true" focusable="false"><path d="M2 6.5v19L15.5 16zM16 6.5v19L29.5 16z" /></svg>
              </button>
            </div>

            <div class="bottom-row">
              <div class="vol-wrap">
                <button class="vol-btn" @click="toggleMute" :title="isMuted ? '取消静音' : '静音'" :aria-label="isMuted ? '取消静音' : '静音'">
                  <i :class="volumeIcon"></i>
                </button>
                <div
                  class="vol-track-wrap"
                  role="slider"
                  tabindex="0"
                  aria-label="音量"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  :aria-valuenow="Math.round(volumePercent)"
                  @keydown="onVolumeKeyDown"
                  @mousedown="onVolumeMouseDown"
                  @touchstart.prevent="onVolumeTouchStart"
                  ref="volumeBar"
                >
                  <div class="vol-track"></div>
                  <div class="vol-fill" :style="{ width: volumePercent + '%' }"></div>
                  <div class="vol-thumb" :style="{ left: volumePercent + '%' }"></div>
                </div>
                <span class="vol-value" aria-hidden="true">{{ Math.round(volumePercent) }}%</span>
              </div>
            </div>
            <div class="player-tools" role="group" aria-label="播放内容与选项">
              <button type="button" class="player-view-btn" data-panel="lyrics" aria-label="歌词" title="歌词" aria-controls="music-player-reader" :aria-pressed="playerPanelOpen && playerTab === 'lyrics' ? 'true' : 'false'" @click="togglePlayerPanel('lyrics')">
                <i class="fa-solid fa-align-left" aria-hidden="true"></i><span>歌词</span>
              </button>
              <button type="button" class="player-view-btn" data-panel="queue" :aria-label="'播放队列，' + playQueue.length + '首'" title="播放队列" aria-controls="music-player-reader" :aria-pressed="playerPanelOpen && playerTab === 'queue' ? 'true' : 'false'" @click="togglePlayerPanel('queue')">
                <i class="fa-solid fa-list-ul" aria-hidden="true"></i><span>队列</span>
              </button>
              <button type="button" class="player-view-btn" data-panel="options" aria-label="更多播放选项" title="更多播放选项" aria-controls="music-player-reader" :aria-pressed="playerPanelOpen && playerTab === 'options' ? 'true' : 'false'" @click="togglePlayerPanel('options')">
                <i class="fa-solid fa-ellipsis" aria-hidden="true"></i><span>更多</span>
              </button>
            </div>
          </div>

          <div v-show="playerPanelOpen" ref="playerReader" id="music-player-reader" class="player-right" role="region" :aria-label="playerPanelTitle">
            <div class="player-reader-header">
              <span class="player-reader-title">{{ playerPanelTitle }}</span>
              <button type="button" class="player-reader-close" aria-label="返回封面" @click="closePlayerPanel"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
            </div>
            <div v-show="playerTab === 'lyrics' && hasLyrics" class="lyrics-container">
              <div v-show="isLyricScrubbing" class="lyrics-scrub-tip">{{ fmt(lyricScrubTime) }} / {{ formattedDuration }}</div>
              <div
                class="lyrics-scroll scrollbar-thin"
                :class="{ 'lyrics-scrubbing': isLyricScrubbing }"
                ref="lyricsBody"
                @mousedown="onLyricDragStart"
                @touchstart="onLyricDragStart"
                @wheel="onLyricsUserScroll"
              >
                <div class="lyrics-pad-top"></div>
                <button
                  v-for="(line, index) in (lyrics && lyrics.lines) || []"
                  :key="index"
                  type="button"
                  class="lyric-line"
                  :aria-label="'跳转到 ' + fmt(line.time) + '，' + line.text"
                  :class="[lyricLineClass(index), 'lyrics-' + lyricsMode]"
                  @click="seekToLine(line)"
                >
                  <template v-if="lyricsMode === 'drop'">
                    <span class="lyric-words lyric-words-drop">
                      <span
                        v-for="(ch, ci) in line._chars"
                        :key="ci"
                        class="lyric-char"
                        :class="{ 'lyric-char-space': ch === ' ' }"
                        :style="{ '--i': ci }"
                      >{{ ch === ' ' ? '\u00A0' : ch }}</span>
                    </span>
                    <span v-if="line.translation" class="lyric-trans lyric-trans-drop" :class="{ 'trans-dropped': index === currentLyricIndex }">{{ line.translation }}</span>
                  </template>
                  <template v-else-if="line.words && line.words.length > 0">
                    <span class="lyric-words">
                      <!-- 逐字点亮由歌词引擎直接写 DOM（--wp-pct），不经过 Vue 响应式，长歌词也不卡 -->
                      <span
                        v-for="(word, wi) in line.words"
                        :key="wi"
                        class="lyric-word"
                      >{{ word.text }}</span>
                    </span>
                  </template>
                  <template v-else>
                    <span class="lyric-text">{{ line.text }}</span>
                  </template>
                  <span v-if="line.translation && lyricsMode !== 'drop'" class="lyric-trans">{{ line.translation }}</span>
                </button>
                <div class="lyrics-pad-bottom"></div>
              </div>
            </div>
            <div v-if="playerTab === 'lyrics' && !hasLyrics" class="no-lyrics-hint">
              <i class="fa-solid fa-music"></i>
              <span>这首歌没有歌词，跟着旋律哼吧</span>
            </div>

            <div v-if="playerTab === 'options'" class="player-options-panel scrollbar-thin">
              <div class="player-options-meta">
                <div v-if="currentSong.album" class="song-meta-sub">
                  <span class="song-meta-album">{{ currentSong.album }}</span>
                </div>
                <div v-if="currentSong.format === 'VIP' || ncmLevelLabel" class="song-meta-details">
                  <span v-if="currentSong.format === 'VIP'" class="song-meta-badge song-meta-badge-vip">VIP</span>
                  <span v-if="ncmLevelLabel" class="song-meta-badge song-meta-badge-level">{{ ncmLevelLabel }}</span>
                </div>
                <span v-if="currentSong.source === 'netease'" class="song-meta-source"><i class="fa-solid fa-cloud" aria-hidden="true"></i><span>网易云音乐</span></span>
              </div>
              <button v-if="currentSong.source !== 'netease'" type="button" class="player-option-row" @click="openAddToPlaylist(currentSong)"><i class="fa-solid fa-plus" aria-hidden="true"></i><span>添加到歌单</span></button>
              <button v-if="showPlayerTabs" type="button" class="player-option-row" @click="openPlayerTab('comments')"><i class="fa-regular fa-comment-dots" aria-hidden="true"></i><span>查看歌曲评论</span></button>
              <button v-if="currentArtists.length" type="button" class="player-option-row" @click="openArtistPage(currentArtists[0])"><i class="fa-solid fa-user" aria-hidden="true"></i><span>查看歌手</span></button>
              <div v-if="currentSong.source === 'netease'" class="player-quality-row">
                <label for="music-player-quality">音质</label>
                <select id="music-player-quality" class="player-quality-select" :value="ncmQuality" @change="onNcmQualityChange" aria-label="网易云音质，下一首生效">
                  <option value="">跟随服务器</option>
                  <option value="standard">标准音质</option>
                  <option value="higher">较高音质</option>
                  <option value="exhigh">极高音质</option>
                  <option value="lossless">无损音质</option>
                </select>
              </div>
              <div v-if="hasLyrics" class="player-lyrics-options">
                <span class="player-option-label">歌词显示</span>
                <div class="lyrics-mode-bar">
                  <div class="lyrics-mode-capsule">
                    <button type="button" class="lyrics-mode-btn" :aria-pressed="(lyricsMode === 'scroll') ? 'true' : 'false'" :class="{ active: lyricsMode === 'scroll' }" @click="setLyricsMode('scroll')">滚动</button>
                    <button type="button" class="lyrics-mode-btn" :aria-pressed="(lyricsMode === 'drop') ? 'true' : 'false'" :class="{ active: lyricsMode === 'drop' }" @click="setLyricsMode('drop')">逐字</button>
                  </div>
                </div>
              </div>
            </div>

            <!-- 播放队列面板（本地 / 在线歌曲通用，不依赖网易云插件） -->
            <div v-if="playerTab === 'queue'" class="player-queue-panel scrollbar-thin">
              <div class="player-queue-head">
                <span class="player-queue-title">当前播放（{{ playQueue.length }} 首）</span>
                <button v-if="playQueue.length" class="player-queue-clear" @click="clearPlayQueue">
                  <i class="fa-solid fa-trash-can"></i><span>清空</span>
                </button>
              </div>
              <div class="player-queue-modes" role="group" aria-label="队列播放模式">
                <button type="button" class="player-mode-btn" :aria-pressed="playMode === 'shuffle' ? 'true' : 'false'" aria-label="随机播放" @click="toggleShuffle"><i class="fa-solid fa-shuffle" aria-hidden="true"></i><span>随机</span></button>
                <button type="button" class="player-mode-btn" :aria-pressed="playMode === 'repeat-one' || playMode === 'repeat-all' ? 'true' : 'false'" :aria-label="repeatModeLabel" @click="toggleRepeat"><i class="fa-solid fa-repeat" aria-hidden="true"></i><span>{{ repeatModeLabel }}</span></button>
              </div>
              <div v-if="!playQueue.length" class="list-empty-mini">
                <i class="fa-solid fa-list-ul"></i>
                <span>播放队列为空，播放列表或歌单后可在此管理</span>
              </div>
              <div
                v-for="(s, qi) in playQueue"
                :key="s.id"
                class="player-queue-item"
                role="group"
                tabindex="0"
                :aria-label="'播放 ' + s.title"
                @keydown.enter.self="playSong(s)"
                @keydown.space.self.prevent="playSong(s)"
                :class="{ active: currentSong && currentSong.id === s.id }"
                @click="playSong(s)"
              >
                <span class="player-queue-idx">
                  <i v-if="currentSong && currentSong.id === s.id && isPlaying" class="fa-solid fa-volume-high"></i>
                  <template v-else>{{ qi + 1 }}</template>
                </span>
                <div class="player-queue-info">
                  <span class="player-queue-song">{{ s.title }}</span>
                  <span class="player-queue-artist">{{ s.artist }}</span>
                </div>
                <span v-if="s.format === 'VIP'" class="player-queue-vip">VIP</span>
                <button class="player-queue-remove" title="从队列移除" @click.stop="removeFromQueue(qi)" aria-label="从队列移除">
                  <i class="fa-solid fa-xmark"></i>
                </button>
              </div>
            </div>

            <!-- 评论面板 -->
            <div v-if="showPlayerTabs && playerTab === 'comments'" class="ncm-comments-panel scrollbar-thin">
              <div v-if="!ncmComments.loaded && ncmComments.loading" class="list-empty-mini">
                <i class="fa-solid fa-spinner fa-spin"></i><span>评论加载中...</span>
              </div>
              <template v-else-if="ncmComments.loaded">
                <div v-if="ncmComments.hot.length" class="ncm-comments-head">精彩评论</div>
                <div v-for="c in ncmComments.hot" :key="'hot-' + c.id" class="ncm-comment-item">
                  <div class="ncm-comment-avatar">
                    <i class="fa-solid fa-user"></i>
                    <img v-if="c.avatarUrl" :src="c.avatarUrl" loading="lazy" @error="$event.target.style.display = 'none'" />
                  </div>
                  <div class="ncm-comment-body">
                    <div class="ncm-comment-top">
                      <span class="ncm-comment-user">{{ c.user }}</span>
                      <span class="ncm-comment-time">{{ fmtCommentTime(c.time) }}</span>
                    </div>
                    <div class="ncm-comment-content">{{ c.content }}</div>
                    <div v-if="c.likedCount > 0" class="ncm-comment-likes">
                      <i class="fa-regular fa-thumbs-up"></i><span>{{ c.likedCount }}</span>
                    </div>
                  </div>
                </div>
                <div class="ncm-comments-head">最新评论<span v-if="ncmComments.total" class="ncm-comments-total">（{{ ncmComments.total }}）</span></div>
                <div v-for="c in ncmComments.list" :key="c.id" class="ncm-comment-item">
                  <div class="ncm-comment-avatar">
                    <i class="fa-solid fa-user"></i>
                    <img v-if="c.avatarUrl" :src="c.avatarUrl" loading="lazy" @error="$event.target.style.display = 'none'" />
                  </div>
                  <div class="ncm-comment-body">
                    <div class="ncm-comment-top">
                      <span class="ncm-comment-user">{{ c.user }}</span>
                      <span class="ncm-comment-time">{{ fmtCommentTime(c.time) }}</span>
                    </div>
                    <div class="ncm-comment-content">{{ c.content }}</div>
                    <div v-if="c.likedCount > 0" class="ncm-comment-likes">
                      <i class="fa-regular fa-thumbs-up"></i><span>{{ c.likedCount }}</span>
                    </div>
                  </div>
                </div>
                <button v-if="ncmComments.hasMore" class="ncm-load-more" :disabled="ncmComments.loading" @click="loadNcmComments(ncmComments.songId, false)">
                  <i v-if="ncmComments.loading" class="fa-solid fa-spinner fa-spin"></i>
                  <span>{{ ncmComments.loading ? '加载中...' : '加载更多' }}</span>
                </button>
                <div v-if="!ncmComments.hot.length && !ncmComments.list.length" class="list-empty-mini">
                  <i class="fa-regular fa-comment"></i><span>还没有评论，来抢沙发</span>
                </div>
              </template>
              <div v-else-if="!ncmComments.loading" class="list-empty-mini">
                <i class="fa-solid fa-circle-exclamation"></i><span>评论加载失败，请稍后重试</span>
              </div>
            </div>

            <!-- 歌手面板 -->
            <div v-if="showPlayerTabs && playerTab === 'artist'" class="ncm-artist-panel scrollbar-thin">
              <div v-if="ncmArtist.loading && !ncmArtist.loaded" class="list-empty-mini">
                <i class="fa-solid fa-spinner fa-spin"></i><span>歌手信息加载中...</span>
              </div>
              <template v-else-if="ncmArtist.info">
                <div class="ncm-artist-head">
                  <div class="ncm-artist-avatar">
                    <i class="fa-solid fa-user"></i>
                    <img v-if="ncmArtist.info.avatarUrl" :src="ncmArtist.info.avatarUrl" @error="$event.target.style.display = 'none'" />
                  </div>
                  <div class="ncm-artist-headinfo">
                    <div class="ncm-artist-name">{{ ncmArtist.info.name }}</div>
                    <div v-if="ncmArtist.info.alias" class="ncm-artist-alias">{{ ncmArtist.info.alias }}</div>
                    <div class="ncm-artist-stats">
                      <span>单曲 {{ ncmArtist.info.musicSize }}</span>
                      <span>专辑 {{ ncmArtist.info.albumSize }}</span>
                      <span>MV {{ ncmArtist.info.mvSize }}</span>
                    </div>
                  </div>
                </div>
                <div
                  v-if="ncmArtist.desc"
                  class="ncm-artist-desc"
                  :class="{ expanded: ncmArtist.descExpanded }"
                  @click="ncmArtist.descExpanded = !ncmArtist.descExpanded"
                >{{ ncmArtist.desc }}</div>
                <div v-for="(it, ii) in ncmArtist.intro" :key="'intro-' + ii" class="ncm-artist-intro-item">
                  <div class="ncm-artist-intro-title">{{ it.title }}</div>
                  <div class="ncm-artist-intro-text">{{ it.text }}</div>
                </div>
                <div class="ncm-artist-songs-head">热门歌曲</div>
                <div v-for="(s, si) in ncmArtist.songs" :key="s.id" class="ncm-artist-song" role="button" tabindex="0" @keydown.enter="playSong(s)" @keydown.space.prevent="playSong(s)" @click="playSong(s)">
                  <span class="ncm-artist-song-idx">{{ si + 1 }}</span>
                  <div class="ncm-artist-song-cover">
                    <i class="fa-solid fa-music"></i>
                    <img v-if="s.coverUrl" :src="s.coverUrl" loading="lazy" @error="$event.target.style.display = 'none'" />
                  </div>
                  <div class="ncm-artist-song-info">
                    <span class="ncm-artist-song-title">{{ s.title }}</span>
                    <span class="ncm-artist-song-album">{{ s.album || '未知专辑' }}</span>
                  </div>
                  <span v-if="s.format === 'VIP'" class="ncm-artist-song-vip">VIP</span>
                </div>
              </template>
              <div v-else-if="!ncmArtist.loading" class="list-empty-mini">
                <i class="fa-solid fa-circle-exclamation"></i><span>歌手信息加载失败，请稍后重试</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </transition>

    <!-- Modal: Create / Edit Playlist -->
    <div v-if="showCreatePlaylist" class="modal-overlay" @keydown.esc="closePlaylistModal" @click.self="closePlaylistModal">
      <div class="modal-box" role="dialog" aria-modal="true" aria-label="编辑或新建歌单">
        <div class="modal-title">{{ editingPlaylistId !== null ? '编辑歌单' : '新建歌单' }}</div>
        <input class="modal-input" aria-label="歌单名称" v-model="newPlaylistName" placeholder="歌单名称" maxlength="30" @keyup.enter="createPlaylist" />
        <input class="modal-input" aria-label="歌单描述（可选）" v-model="newPlaylistDesc" placeholder="描述（可选）" maxlength="60" />
        <div class="modal-actions">
          <button class="modal-btn" @click="closePlaylistModal">取消</button>
          <button class="modal-btn modal-btn-primary" @click="createPlaylist" :disabled="!newPlaylistName.trim()">{{ editingPlaylistId !== null ? '保存' : '创建' }}</button>
        </div>
      </div>
    </div>

    <!-- Modal: Add to Playlist -->
    <div v-if="showAddToPlaylist" class="modal-overlay" @keydown.esc="showAddToPlaylist = false" @click.self="showAddToPlaylist = false">
      <div ref="playlistDialog" class="modal-box" role="dialog" aria-modal="true" aria-label="添加到歌单" tabindex="-1">
        <div class="modal-title">添加到歌单</div>
        <div class="modal-playlist-list">
          <button type="button"
            v-for="pl in playlists"
            :key="pl.id"
            class="modal-playlist-item"
            @click="addToPlaylist(pl.id)"
          >
            <i class="fa-solid fa-list"></i>
            <span>{{ pl.name }}</span>
          </button>
          <div v-if="playlists.length === 0" class="modal-empty">暂无歌单，请先创建歌单</div>
        </div>
        <div class="modal-actions">
          <button class="modal-btn" @click="showAddToPlaylist = false">取消</button>
        </div>
      </div>
    </div>

    <!-- Modal: Share -->
    <div v-if="showShareDialog" class="modal-overlay" @keydown.esc="showShareDialog = false" @click.self="showShareDialog = false">
      <div class="modal-box" role="dialog" aria-modal="true" aria-label="分享歌单">
        <div class="modal-title">分享歌单</div>
        <div class="modal-share-name">{{ currentPlaylist ? currentPlaylist.name : '' }}</div>
        <div class="modal-share-actions">
          <button class="modal-btn modal-btn-accent" @click="shareToChat">
            <i class="fa-solid fa-comment"></i><span>分享到聊天</span>
          </button>
          <button class="modal-btn modal-btn-accent" @click="shareToCommunity">
            <i class="fa-solid fa-newspaper"></i><span>分享到论坛</span>
          </button>
        </div>
        <div class="modal-actions">
          <button class="modal-btn" @click="showShareDialog = false">关闭</button>
        </div>
      </div>
    </div>

    <!-- Modal: 网易云登录（扫码 / 手机密码 / 手机验证码） -->
    <div v-if="showNcmLogin" class="modal-overlay" @keydown.esc="closeNcmLogin" @click.self="closeNcmLogin">
      <div class="modal-box ncm-login-box" role="dialog" aria-modal="true" aria-label="网易云音乐登录">
        <div class="modal-title">网易云音乐登录</div>
        <div class="ncm-login-tabs">
          <button :class="{ active: ncmLoginMode === 'qr' }" @click="switchNcmLoginMode('qr')"><i class="fa-solid fa-qrcode"></i><span>扫码</span></button>
          <button :class="{ active: ncmLoginMode === 'password' }" @click="switchNcmLoginMode('password')"><i class="fa-solid fa-lock"></i><span>密码登录</span></button>
          <button :class="{ active: ncmLoginMode === 'captcha' }" @click="switchNcmLoginMode('captcha')"><i class="fa-solid fa-comment-sms"></i><span>验证码</span></button>
        </div>

        <div v-if="ncmLoginMode === 'qr'" class="ncm-qr-wrap">
          <div v-if="ncmQrLoading" class="ncm-qr-tip">正在生成二维码...</div>
          <template v-else-if="ncmQr && !ncmQrExpired">
            <div class="ncm-qr-box">
              <div v-for="(row, ri) in ncmQr.rows" :key="ri" class="ncm-qr-row">
                <span v-for="(cell, ci) in row" :key="ci" class="ncm-qr-cell" :class="{ 'ncm-qr-cell-dark': cell === 1 }"></span>
              </div>
            </div>
            <div class="ncm-qr-tip">使用网易云音乐 App 内的「扫一扫」登录（微信 / 系统相机扫会打开网页，无法完成登录）</div>
            <div class="ncm-qr-status" :class="{ 'ncm-qr-status-ok': ncmQrScanned || ncmLoggedIn }">{{ ncmQrStatusText }}</div>
            <div v-if="ncmLoginError" class="ncm-qr-error">{{ ncmLoginError }}</div>
          </template>
          <template v-else>
            <div class="ncm-qr-tip">二维码已过期，请重新生成</div>
            <div v-if="ncmLoginError" class="ncm-qr-error">{{ ncmLoginError }}</div>
            <button class="modal-btn modal-btn-primary" @click="startQrLogin">刷新二维码</button>
          </template>
        </div>

        <div v-else class="ncm-login-form">
          <div class="ncm-login-row">
            <select v-model="ncmLoginForm.countrycode" class="ncm-login-cc" title="国家 / 地区码">
              <option value="86">+86</option>
              <option value="852">+852</option>
              <option value="853">+853</option>
              <option value="886">+886</option>
              <option value="65">+65</option>
              <option value="60">+60</option>
              <option value="1">+1</option>
              <option value="44">+44</option>
              <option value="81">+81</option>
              <option value="82">+82</option>
            </select>
            <input v-model="ncmLoginForm.phone" class="ncm-login-input" aria-label="网易云手机号" type="tel" placeholder="网易云手机号" maxlength="20" />
          </div>
          <div v-if="ncmLoginMode === 'password'" class="ncm-login-row">
            <input v-model="ncmLoginForm.password" class="ncm-login-input" aria-label="网易云密码" type="password" placeholder="网易云密码" autocomplete="off" @keyup.enter="submitNcmLogin" />
          </div>
          <div v-else class="ncm-login-row">
            <input v-model="ncmLoginForm.captcha" class="ncm-login-input" aria-label="短信验证码" type="text" inputmode="numeric" placeholder="短信验证码" maxlength="6" @keyup.enter="submitNcmLogin" />
            <button class="ncm-captcha-btn" :disabled="ncmCaptchaCountdown > 0 || !ncmLoginForm.phone.trim()" @click="sendNcmCaptcha">
              {{ ncmCaptchaCountdown > 0 ? ncmCaptchaCountdown + 's 后重发' : '发送验证码' }}
            </button>
          </div>
          <p v-if="ncmLoginMode === 'captcha'" class="ncm-login-hint ncm-login-hint-warn">校园网环境下发短信常失败（网易云要求人机验证）。推荐用「扫码」登录；或在自己手机的网易云 App / music.163.com 网页上获取验证码，再把短信里的验证码填到这里登录。</p>
          <button class="modal-btn modal-btn-primary ncm-login-submit" :disabled="ncmLoginLoading" @click="submitNcmLogin">
            {{ ncmLoginLoading ? '登录中...' : '登录' }}
          </button>
          <p v-if="ncmLoginMode === 'password'" class="ncm-login-hint ncm-login-hint-warn">网易云已对密码登录增加人机校验，可能被拒绝；建议改用「扫码」登录</p>
          <p class="ncm-login-hint">账号信息仅保存在本服务器，访问设备无需直连网易云</p>
        </div>

        <div class="modal-actions">
          <button class="modal-btn" @click="closeNcmLogin">关闭</button>
        </div>
      </div>
    </div>

    <!-- Modal: 网易云账号信息（退出登录必须在这里显式点两次，防止误触） -->
    <div v-if="showNcmAccount" class="modal-overlay" @keydown.esc="closeNcmAccount" @click.self="closeNcmAccount">
      <div class="modal-box ncm-account-box" role="dialog" aria-modal="true" aria-label="网易云账号">
        <div class="modal-title">网易云账号</div>
        <div class="ncm-account-head">
          <img v-if="ncmAvatarUrl" class="ncm-account-avatar" :src="ncmAvatarUrl" alt="头像" />
          <div v-else class="ncm-account-avatar ncm-account-avatar--ph"><i class="fa-solid fa-user"></i></div>
          <div class="ncm-account-meta">
            <div class="ncm-account-name">{{ ncmProfile && ncmProfile.nickname ? ncmProfile.nickname : '已登录' }}</div>
            <div v-if="ncmProfile && (ncmProfile.userId || ncmProfile.id)" class="ncm-account-uid">UID {{ ncmProfile.userId || ncmProfile.id }}</div>
            <div class="ncm-account-tag"><i class="fa-solid fa-circle-check"></i> 登录态保存在本服务器，任何设备都免登录</div>
          </div>
        </div>
        <p class="ncm-account-hint">收藏先存在本机，退出登录不会丢；重新登录后自动同步云端。</p>
        <div class="modal-actions">
          <button class="modal-btn" @click="closeNcmAccount">关闭</button>
          <button
            class="modal-btn ncm-account-logout"
            :class="{ 'ncm-account-logout--armed': ncmLogoutArmed }"
            :disabled="ncmLogoutLoading"
            @click="onNcmLogoutClick"
          >
            {{ ncmLogoutLoading ? '退出中...' : (ncmLogoutArmed ? '再点一次确认退出' : '退出登录') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import lrcParser from '@/utils/lrc-parser';
import AppNavBar from '@/components/AppNavBar.vue';
import api from '@/utils/api';
import audioManager from '@/utils/audio-manager';
import { bindControlledDialog, releaseControlledDialogs } from '@/utils/dialog-focus';
import { withToken } from '@/utils/media-auth';

var EFFECT_MODES = ['full', 'glow', 'blur', 'none'];
var EFFECT_LABELS = { full: '全效果', glow: '流光', blur: '模糊', none: '无效果' };

function hashStr(s) {
  var h = 0;
  for (var i = 0; i < s.length; i++) { h = s.charCodeAt(i) + ((h << 5) - h); h = h & h; }
  return Math.abs(h);
}
function hue(s) { return hashStr(s) % 360; }

export default {
  name: 'Music',
  components: {
    AppNavBar: AppNavBar
  },
  data: function() {
    return {
      songsLoading: true,
      libraryNavOpen: false,
      searchQuery: '',
      effectMode: 'full',
      lyricsMode: 'scroll',
      isLyricScrubbing: false, // 正在拖动歌词调进度
      lyricScrubTime: 0, // 拖动时映射出的目标时间（时间气泡显示）
      prevVolume: 0.8,
      isDragging: false,
      // 当前歌词行索引：改为数据属性，由引擎仅在「真正跨行」时赋值。
      // 之前是依赖 currentTime 的 computed，会让 10Hz 时钟提交触发整个组件重渲染
      currentLyricIndex: -1,
      isVolDragging: false,
      shuffleHistory: [],
      shufflePool: [],
      playlists: [],
      activeTab: 'all',
      isLoggedIn: true, // 登录态：本地歌单/收藏走服务端；游客走 localStorage（本机保存）
      editingPlaylistId: null, // 非空 = 编辑歌单模式（复用新建歌单弹窗）
      librarySource: 'local', // 当前库页面：'ncm' = 网易云（主库）/ 'local' = 本地音乐
      playerTab: 'lyrics', // 阅读层内容：lyrics / queue / options / comments / artist
      playerPanelOpen: false, // 默认展示封面，阅读层由用户显式展开
      recentSongs: [], // 最近播放（localStorage 持久化，最多 100 条，插件无关）
      sleepMenuShow: false, // 睡眠定时菜单
      sleepTimerEnd: 0, // 睡眠定时结束时间戳（0 = 未设置）
      nowTick: 0, // 每秒心跳（驱动睡眠定时倒计时显示与到点检查）
      ncmComments: { songId: null, total: 0, hot: [], list: [], hasMore: false, offset: 0, loading: false, loaded: false },
      ncmArtist: { artistId: null, info: null, desc: '', intro: [], songs: [], loading: false, loaded: false, descExpanded: false },
      ncmAvailable: false, // 网易云插件是否安装（启动时探测 /status）
      showCreatePlaylist: false,
      newPlaylistName: '',
      newPlaylistDesc: '',
      showAddToPlaylist: false,
      addToPlaylistSongId: null,
      showShareDialog: false,
      playlistDetailSongs: [],
      // 网易云音乐插件状态
      ncmLoggedIn: false,
      ncmProfile: null,
      ncmSongs: [],
      ncmPlaylists: [],
      ncmCollectionMeta: null,
      failedCollectionCover: '',
      failedCollectionCovers: [],
      loadedCollectionCovers: [],
      ncmToplistId: 3778678, // 云音乐热歌榜
      ncmLoading: false,
      showNcmLogin: false,
      // 账号面板：点击侧边栏昵称只打开它，退出登录要在这里显式点两次
      showNcmAccount: false,
      ncmLogoutArmed: false,
      ncmLogoutLoading: false,
      _ncmArmTimer: null,
      ncmQr: null,
      ncmQrLoading: false,
      ncmQrExpired: false,
      ncmQrScanned: false, // 已扫码待确认（802）
      _ncmQrTimer: null,
      ncmLoginMode: 'qr', // 登录方式：qr=扫码 / password=手机密码 / captcha=手机验证码
      ncmLoginForm: { phone: '', countrycode: '86', password: '', captcha: '' },
      ncmLoginLoading: false,
      ncmLoginError: '', // 登录弹窗内的错误文案（轮询失败 / 验证码失败等），替代「静默转圈」
      ncmCaptchaCountdown: 0,
      _ncmCaptchaTimer: null,
      ncmSuggest: [], // 搜索联想下拉
      ncmSuggestShow: false,
      searchHistory: (function () { try { return JSON.parse(localStorage.getItem('ncm-search-history') || '[]'); } catch (e) { return []; } })(), // 最近搜索（最多 10 条）
      _ncmSuggestTimer: null,
      ncmSearchType: 1, // 搜索分类：1 单曲 / 100 歌手 / 1000 歌单
      ncmSearchCats: [
        { type: 1, label: '单曲' },
        { type: 100, label: '歌手' },
        { type: 1000, label: '歌单' }
      ],
      ncmSearchResults: [], // 歌手/歌单分类搜索结果
      ncmSearchOffset: 0, // 搜索翻页游标
      ncmHasMore: false,
      ncmLoadingMore: false, // 搜索追加翻页加载中（按钮内联态，避免列表抖动）
      ncmLastKeyword: '',
      ncmSearchError: '', // 搜索失败态文案（风控/网络错误），非空时空态区显示重试按钮
      // 注意：Vue 2 不代理 data 中 _ 开头的属性（非响应式），背景 crossfade 开关必须用响应式命名，
      // 否则 opacity 翻转要等 currentTime tick 才重算，背景会出现闪烁（_bgCrossfadeTimer 保持 _ 前缀，仅过程用）
      bgCrossfadeActive: false
    };
  },
  computed: {
    isDark: function() {
      return this.$store.state.settings.theme === 'dark';
    },
    // 账号头像：走插件图片中转（校园网直连 p*.music.126.net 常常不通）
    ncmAvatarUrl: function() {
      var p = this.ncmProfile || {};
      var raw = p.avatarUrl || p.avatar || '';
      if (!raw) return '';
      return '/api/netease-music/image?u=' + encodeURIComponent(raw);
    },
    theme: function() {
      return this.$store.state.settings.theme;
    },
    songs: function() { return this.$store.state.music.songs; },
    currentSong: function() { return this.$store.state.music.currentSong; },
    isPlaying: function() { return this.$store.state.music.isPlaying; },
    currentTime: function() { return this.$store.state.music.currentTime; },
    duration: function() { return this.$store.state.music.duration; },
    volume: function() { return this.$store.state.music.volume; },
    isMuted: function() { return this.$store.state.music.isMuted; },
    playMode: function() { return this.$store.state.music.playMode; },
    showPlayer: function() { return this.$store.state.music.showPlayer; },
    playerVisible: function() { return !!(this.showPlayer && this.currentSong); },
    lyrics: function() { return this.$store.state.music.lyrics; },
    // 网易云歌曲播放页显示 歌词/评论/歌手 三面板切换
    showPlayerTabs: function() {
      return !!(this.currentSong && this.currentSong.source === 'netease');
    },
    // 当前歌曲的歌手列表（网易云歌曲才有 id 可跳转）
    currentArtists: function() {
      return (this.currentSong && this.currentSong.artists) || [];
    },
    // 睡眠定时按钮文案：未设置显示「定时」，已设置显示剩余倒计时
    sleepTimerLabel: function() {
      if (!this.sleepTimerEnd) return '定时';
      var remain = this.sleepTimerEnd - this.nowTick;
      if (remain <= 0) return '定时';
      var m = Math.floor(remain / 60000);
      var s = Math.floor((remain % 60000) / 1000);
      return m + ':' + (s < 10 ? '0' : '') + s;
    },
    // 当前歌曲在播放队列中的位置（如 3/25），无队列时为空
    queuePosLabel: function() {
      var q = this.playQueue;
      if (!q.length || !this.currentSong) return '';
      var idx = -1;
      for (var i = 0; i < q.length; i++) {
        if (q[i].id === this.currentSong.id) { idx = i; break; }
      }
      return idx >= 0 ? (idx + 1) + '/' + q.length : '';
    },
    playerPanelTitle: function() {
      var titles = { lyrics: '歌词', queue: '播放队列', options: '更多选项', comments: '歌曲评论', artist: '歌手资料' };
      return titles[this.playerTab] || '歌词';
    },
    playQueue: function() { return this.$store.state.music.playQueue; },
    bufferedEnd: function() { return this.$store.state.music.bufferedEnd; },
    currentPlaylist: function() {
      if (typeof this.activeTab !== 'number') return null;
      var id = this.activeTab;
      return this.playlists.find(function(p) { return p.id === id; }) || null;
    },
    isNcmTab: function() {
      return typeof this.activeTab === 'string' && this.activeTab.indexOf('ncm-') === 0;
    },
    ncmTabTitle: function() {
      var t = this.activeTab;
      if (t === 'ncm-daily') return '每日推荐';
      if (t === 'ncm-top') return '热歌排行榜';
      if (t === 'ncm-fav') return '网易云收藏';
      if (t && t.indexOf('ncm-pl-') === 0) {
        var id = parseInt(t.substring(7), 10);
        var pl = this.ncmPlaylists.find(function(p) { return p.id === id; });
        if (pl) return pl.name;
      }
      if (t && t.indexOf('ncm-ar-') === 0) {
        var ar = this.ncmSearchResults.find(function(a) { return 'ncm-ar-' + a.id === t; });
        if (ar) return ar.name;
      }
      return '网易云音乐';
    },
    // 搜索实体模式（歌手/歌单分类）：隐藏播放全部与音质选择
    ncmEntityMode: function() {
      return this.isNcmTab && this.ncmSearchType !== 1;
    },
    // 网易云计数标签：单曲「N 首」/ 歌手「N 位」/ 歌单「N 个」
    ncmCountLabel: function() {
      if (this.ncmEntityMode) {
        return this.ncmSearchType === 100
          ? this.ncmSearchResults.length + ' 位歌手'
          : this.ncmSearchResults.length + ' 个歌单';
      }
      return this.ncmSongs.length + ' 首';
    },
    ncmQrStatusText: function() {
      // 由轮询结果驱动：等待扫码 → 已扫码待确认 → 登录成功（随后关闭弹窗）
      if (this.ncmLoggedIn) return '登录成功';
      if (this.ncmQrScanned) return '已扫码，请在手机上确认';
      return '等待扫码中...';
    },
    ncmPlayError: function() {
      return this.$store.state.music.ncmPlayError;
    },
    ncmQuality: function() {
      return this.$store.state.music.ncmQuality;
    },
    ncmLevel: function() {
      return this.$store.state.music.ncmLevel;
    },
    ncmLevelLabel: function() {
      // 换流返回的实际音质 → 中文标签（仅网易云歌曲显示）
      var map = { standard: '标准', higher: '较高', exhigh: '极高', lossless: '无损', hires: 'Hi-Res', jyeffect: '高清环绕', sky: '沉浸环绕' };
      if (!this.ncmLevel) return '';
      return map[this.ncmLevel] || this.ncmLevel;
    },
    ncmHeaderCover: function() {
      // 网易云头封面（歌单 tab 显示歌单封面，歌手 tab 显示歌手头像）
      var t = this.activeTab;
      if (typeof t === 'string' && t.indexOf('ncm-pl-') === 0) {
        var id = parseInt(t.substring(7), 10);
        var pl = this.ncmPlaylists.find(function(p) { return p.id === id; });
        return (pl && pl.coverUrl) || '';
      }
      if (typeof t === 'string' && t.indexOf('ncm-ar-') === 0) {
        var ar = this.ncmSearchResults.find(function(a) { return 'ncm-ar-' + a.id === t; });
        return (ar && ar.coverUrl) || '';
      }
      return '';
    },
    // 内容摘要只使用当前歌单元数据，不拿其他歌单或曲目冒充排行榜封面。
    collectionPresentation: function() {
      var tab = this.activeTab;
      if (!this.isNcmTab) {
        var local = this.currentPlaylist;
        return {
          title: local ? local.name : (tab === 'favorites' ? '我的收藏' : (tab === 'recent' ? '最近播放' : '全部歌曲')),
          kind: local ? '本地歌单' : '资料库',
          author: '',
          description: local ? (local.description || '') : '',
          coverUrl: local ? (local.coverUrl || '') : '',
          icon: tab === 'favorites' ? 'fa-solid fa-heart' : 'fa-solid fa-music'
        };
      }
      if (this.ncmLastKeyword && this.searchQuery.trim() === this.ncmLastKeyword) {
        return { title: this.ncmLastKeyword, kind: '搜索结果', author: '', description: '', coverUrl: '', icon: 'fa-solid fa-magnifying-glass' };
      }
      var id = tab === 'ncm-top' ? this.ncmToplistId : parseInt(tab.substring(7), 10);
      var item = this.ncmPlaylists.concat(this.ncmSearchResults).find(function(p) { return p.id === id; }) || {};
      var meta = this.ncmCollectionMeta && this.ncmCollectionMeta.id === id ? this.ncmCollectionMeta : {};
      return {
        title: meta.name || item.name || this.ncmTabTitle,
        kind: tab === 'ncm-top' ? '排行榜' : (tab.indexOf('ncm-ar-') === 0 ? '歌手' : (tab === 'ncm-daily' ? '每日推荐' : (tab === 'ncm-fav' ? '在线收藏' : '网易云歌单'))),
        author: meta.creator || item.creator || '',
        description: meta.description || item.description || '',
        coverUrl: meta.coverUrl || item.coverUrl || this.ncmHeaderCover,
        icon: tab === 'ncm-top' ? 'fa-solid fa-chart-line' : (tab === 'ncm-fav' ? 'fa-solid fa-heart' : 'fa-solid fa-music')
      };
    },
    // 本地封面组合来自完整的当前分组，输入搜索词时不会跳成其他分组的封面。
    collectionCovers: function() {
      if (this.isNcmTab) return [];
      var tab = this.activeTab;
      var ids = this.playlistDetailSongs;
      var list = tab === 'recent' ? this.recentSongs : this.songs;
      var covers = [];
      var failed = this.failedCollectionCovers;
      list.forEach(function(song) {
        if (typeof tab === 'number' && ids.indexOf(song.id) === -1) return;
        if (tab === 'favorites' && !song.isFavorite) return;
        if (covers.length < 4 && song.coverUrl && failed.indexOf(song.coverUrl) === -1 && covers.indexOf(song.coverUrl) === -1) covers.push(song.coverUrl);
      });
      return covers;
    },
    collectionArtwork: function() {
      var cover = this.collectionPresentation.coverUrl;
      if (cover && cover !== this.failedCollectionCover) return [cover];
      return this.isNcmTab ? [] : this.collectionCovers;
    },
    filteredSongs: function() {
      var q = this.searchQuery.toLowerCase().trim();
      var vm = this;
      var list;
      if (vm.activeTab === 'all') {
        list = vm.songs;
      } else if (vm.activeTab === 'recent') {
        list = vm.recentSongs;
      } else if (vm.activeTab === 'favorites') {
        list = vm.songs.filter(function(s) { return s.isFavorite; });
      } else if (typeof vm.activeTab === 'number') {
        var detailIds = vm.playlistDetailSongs;
        list = vm.songs.filter(function(s) { return detailIds.indexOf(s.id) !== -1; });
      } else if (vm.isNcmTab) {
        // 网易云 tab 的搜索框直接触发服务器搜索，列表不再本地二次过滤
        //（本地过滤会把服务器结果按关键词误杀，如英文别名 / 拼音搜索）
        return vm.ncmSongs;
      } else {
        list = vm.songs;
      }
      if (!q) return list;
      return list.filter(function(s) {
        return s.title.toLowerCase().indexOf(q) !== -1 || s.artist.toLowerCase().indexOf(q) !== -1;
      });
    },
    bufferedStyle: function() {
      if (this.duration <= 0 || this.bufferedEnd <= 0) return { transform: 'scaleX(0)' };
      return { transform: 'scaleX(' + Math.min(1, this.bufferedEnd / this.duration) + ')' };
    },
    volumePercent: function() { return this.isMuted ? 0 : this.volume * 100; },
    formattedDuration: function() { return this.fmt(this.duration); },
    hasLyrics: function() {
      return this.currentSong && this.currentSong.hasLyrics && this.lyrics && this.lyrics.lines.length > 0;
    },
    // 封面当 CSS 背景图用时（模糊底图/流光）没有 error 事件，跨站 iframe 下
    // 401 会静默丢图，只能在构造样式时直接带凭据。
    authedCoverUrl: function() {
      return withToken((this.currentSong && this.currentSong.coverUrl) || '');
    },
    bgImageStyle: function() {
      if (this.effectMode === 'none') return { opacity: 0 };
      if (this.currentSong && this.currentSong.coverUrl) {
        return { backgroundImage: "url('" + this.authedCoverUrl + "')", opacity: this.bgCrossfadeActive ? 0 : 1 };
      }
      var h = this.currentSong ? hue(this.currentSong.title) : 220;
      return { background: 'linear-gradient(135deg, hsl(' + h + ',40%,15%), hsl(' + ((h + 60) % 360) + ',30%,10%))', opacity: this.bgCrossfadeActive ? 0 : 1 };
    },
    bgImageNextStyle: function() {
      if (this.effectMode === 'none') return { opacity: 0 };
      if (!this.bgCrossfadeActive) return { opacity: 0 };
      if (this.currentSong && this.currentSong.coverUrl) {
        return { backgroundImage: "url('" + this.authedCoverUrl + "')", opacity: 1 };
      }
      var h = this.currentSong ? hue(this.currentSong.title) : 220;
      return { background: 'linear-gradient(135deg, hsl(' + h + ',40%,15%), hsl(' + ((h + 60) % 360) + ',30%,10%))', opacity: 1 };
    },
    // 流光仍受原效果开关控制，颜色来自当前歌曲的真实封面。
    bgBlobStyleA: function() {
      return { backgroundImage: this.albumShadowStyle.backgroundImage || 'none', opacity: this.effectMode === 'full' || this.effectMode === 'glow' ? 0.3 : 0 };
    },
    bgBlobStyleB: function() {
      return { backgroundImage: this.albumShadowStyle.backgroundImage || 'none', opacity: this.effectMode === 'glow' ? 0.2 : 0 };
    },
    albumShadowStyle: function() {
      if (this.currentSong && this.currentSong.coverUrl) {
        return { backgroundImage: "url('" + this.authedCoverUrl + "')" };
      }
      return {};
    },
    placeholderStyle: function() {
      var h = this.currentSong ? hue(this.currentSong.title) : 220;
      var l = this.isDark ? 25 : 78;
      return { background: 'linear-gradient(135deg, hsl(' + h + ',50%,' + l + '%), hsl(' + ((h + 60) % 360) + ',40%,' + (l - 5) + '%))' };
    },
    effectModeLabel: function() { return EFFECT_LABELS[this.effectMode] || '全效果'; },
    repeatModeLabel: function() {
      if (this.playMode === 'repeat-one') return '单曲循环';
      if (this.playMode === 'repeat-all') return '列表循环';
      return '顺序播放';
    },
    volumeIcon: function() {
      if (this.isMuted || this.volume === 0) return 'fa-solid fa-volume-xmark';
      if (this.volume < 0.3) return 'fa-solid fa-volume-off';
      if (this.volume < 0.7) return 'fa-solid fa-volume-low';
      return 'fa-solid fa-volume-high';
    }
  },
  watch: {
    playerVisible: function(visible) {
      this.syncPlayerFocus(visible);
    },
    // 歌单面板位于播放器上方，使用同一焦点模块，避免父层接管它的 Escape。
    showAddToPlaylist: function(visible) {
      bindControlledDialog(this, 'player-playlist', visible, 'playlistDialog', function() { this.showAddToPlaylist = false; });
    },
    // 行切换（引擎仅在真正跨行时赋值）：滚动 + 重新捕获词节点
    currentLyricIndex: function(n, o) {
      if (n !== o && n >= 0) {
        this.scrollLyric(n);
        // 行切换：重新捕获当前行的词节点并立即刷新逐字状态
        this.captureActiveWords();
      }
    },
    // 歌词整体替换（切歌 / 翻译合并完成）后重置逐字引擎缓存并立即对齐行索引
    lyrics: function() {
      this.syncLyricLine();
      this.captureActiveWords();
    },
    // 滚动 / 逐字模式切换后 DOM 重建，重新捕获
    lyricsMode: function() {
      this.captureActiveWords();
    },
    // 暂停状态下拖拽/点击跳转：引擎停转，这里一次性刷新全部时钟 UI
    currentTime: function() {
      if (!this.isPlaying) {
        this.syncPlaybackUi();
        this.syncLyricLine();
        this.updateWordProgress();
      }
    },
    // 播放页开关：打开时对齐一次状态；关闭时只丢弃词节点缓存，
    // 引擎继续运行（列表页迷你进度条仍需要时钟驱动）
    showPlayer: function(open) {
      if (open) {
        this.captureActiveWords();
        this.syncPlaybackUi();
        this.syncLyricLine();
        this.updateWordProgress();
        if (this.isPlaying) this.startLyricEngine();
      } else {
        this._wordLine = null;
        this._wordEls = null;
        this._wordIdx = -1;
      }
    },
    // 引擎随播放启停：播放期间它同时是迷你条 / 播放页共用的时钟源
    isPlaying: function(playing) {
      if (playing) {
        this.startLyricEngine();
      } else {
        this.stopLyricEngine();
        // 暂停瞬间刷一次最终状态
        this.syncPlaybackUi();
        this.syncLyricLine();
        this.updateWordProgress();
      }
    },
    // 音量 / 播放模式偏好持久化（刷新后保持）
    volume: function(v) {
      try { localStorage.setItem('music.volume', String(v)); } catch (e) { /* 隐私模式下不可用 */ }
    },
    playMode: function(m) {
      try { localStorage.setItem('music.playMode', String(m)); } catch (e) { /* 隐私模式下不可用 */ }
    },
    // 切换列表页后回到顶部，避免残留上一页滚动位置
    activeTab: function() {
      var vm = this;
      vm.$nextTick(function() {
        if (vm.$refs.listBody) vm.$refs.listBody.scrollTop = 0;
      });
    },
    ncmPlayError: function(n) {
      // 网易云换流失败：toast 提示后立即清空，避免重复弹出
      if (!n) return;
      // 未登录网易云：VIP / 会员音质歌曲需要登录后（含会员）才能解锁，附加引导
      var msg = (!this.ncmLoggedIn && this.currentSong && this.currentSong.source === 'netease')
        ? n + '，登录网易云后可解锁更多歌曲'
        : n;
      this.showNcmMsg(msg, { type: 'error' });
      this.$store.commit('music/SET_PLAY_ERROR', null);
    },
    currentSong: function(newSong, oldSong) {
      if (newSong && (!oldSong || newSong.id !== oldSong.id)) {
        this.fetchLyrics(newSong);
        this.triggerBgCrossfade();
        // 切歌后停留在评论面板时自动加载新歌评论；歌手面板复位到歌词
        if (this.playerPanelOpen && this.playerTab === 'comments') {
          this.openNcmComments();
        } else if (this.playerTab === 'artist') {
          this.playerTab = 'lyrics';
        }
      }
    },
    effectMode: function() {
      this.triggerBgCrossfade();
    }
  },
  mounted: function() {
    if (this.playerVisible) this.syncPlayerFocus(true);
    audioManager.init(this.$store);
    this._mountedAt = Date.now(); // 用于「插件安装时自动以网易云为主库」的时间窗判断
    // 游客模式：无 token 时本机歌单/收藏存 localStorage，网易云板块不可用
    this.isLoggedIn = !!localStorage.getItem('token');
    this._guestFav = [];
    // 恢复最近播放记录（localStorage，插件无关）
    try {
      var recent = JSON.parse(localStorage.getItem('music.recent-played') || '[]');
      if (Array.isArray(recent)) this.recentSongs = recent;
    } catch (e) {}
    // 每秒心跳：驱动睡眠定时倒计时显示与到点自动暂停
    this._sleepTick = setInterval(function() {
      var vm = this;
      vm.nowTick = Date.now();
      if (vm.sleepTimerEnd && vm.nowTick >= vm.sleepTimerEnd) {
        vm.sleepTimerEnd = 0;
        audioManager.pause();
        vm.showNcmMsg('睡眠定时时间到，已暂停播放', { type: 'info' });
      }
    }.bind(this), 1000);
    this.restoreAudioPrefs();
    this.fetchSongs();
    if (this.isLoggedIn) {
      this.fetchPlaylists();
      this.fetchNcmStatus();
    } else {
      this.loadGuestData();
    }
    if (this.currentSong && !this.lyrics) {
      this.fetchLyrics(this.currentSong);
    }
    var playlistId = this.$route.query.playlist;
    if (playlistId) {
      var pl = { id: parseInt(playlistId, 10) };
      this.openPlaylistDetail(pl);
      this.$router.replace({ query: {} }).catch(function() {});
    }
    this._keyHandler = function(e) {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.target.closest && e.target.closest('button,a,select,[contenteditable="true"],[role="slider"]')) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (e.code === 'Space') { e.preventDefault(); this.togglePlay(); }
      else if (e.code === 'ArrowRight') { e.preventDefault(); this.nextSong(); }
      else if (e.code === 'ArrowLeft') { e.preventDefault(); this.prevSong(); }
      else if (e.code === 'Escape') {
        if (this.showPlayer) this.closePlayer();
      }
    }.bind(this);
    document.addEventListener('keydown', this._keyHandler);
  },
  beforeDestroy: function() {
    releaseControlledDialogs(this);
    this._playerFocusOrigin = null;
    if (this._keyHandler) document.removeEventListener('keydown', this._keyHandler);
    if (this._sleepTick) { clearInterval(this._sleepTick); this._sleepTick = null; }
    this.stopLyricEngine();
    if (this._lyricDragCleanup) this._lyricDragCleanup();
    if (this._bgCrossfadeTimer) { clearTimeout(this._bgCrossfadeTimer); this._bgCrossfadeTimer = null; }
    if (this._ncmSuggestTimer) { clearTimeout(this._ncmSuggestTimer); this._ncmSuggestTimer = null; }
    if (this._ncmCaptchaTimer) { clearInterval(this._ncmCaptchaTimer); this._ncmCaptchaTimer = null; }
    this.stopQrPolling();
  },
  methods: {
    // 窄屏曲库侧栏改为左边缘右滑呼出，不再在导航带放图标占用搜索框宽度。
    onLibraryEdgeTouchStart: function(event) {
      if ((typeof window !== 'undefined' && window.innerWidth > 700) || this.libraryNavOpen) {
        this._libraryEdgeStart = null;
        return;
      }
      var touch = event.changedTouches && event.changedTouches[0];
      this._libraryEdgeStart = touch ? { x: touch.clientX, y: touch.clientY } : null;
    },
    onLibraryEdgeTouchEnd: function(event) {
      var start = this._libraryEdgeStart;
      this._libraryEdgeStart = null;
      if (!start || this.libraryNavOpen) return;
      var touch = event.changedTouches && event.changedTouches[0];
      if (!touch) return;
      if (start.x <= 28 && touch.clientX - start.x > 48 && Math.abs(touch.clientY - start.y) < 80) this.libraryNavOpen = true;
    },
    syncPlayerFocus: function(visible) {
      if (visible) {
        // 切歌仍然属于同一次播放层，不能重复绑定和把焦点抢回层根。
        if (this._ciDialogBindings && this._ciDialogBindings.player) return;
        if (!this._playerFocusOrigin && typeof document !== 'undefined') this._playerFocusOrigin = document.activeElement;
        bindControlledDialog(this, 'player', true, 'playerDialog', this.onPlayerEscape);
        return;
      }
      var hadFocus = this._playerFocusOrigin || (this._ciDialogBindings && this._ciDialogBindings.player);
      bindControlledDialog(this, 'player', false, 'playerDialog', this.onPlayerEscape);
      if (hadFocus) this.$nextTick(this.restorePlayerFocus);
    },
    restorePlayerFocus: function() {
      if (this.playerVisible || this._isDestroyed || this._isBeingDestroyed) return;
      var origin = this._playerFocusOrigin;
      this._playerFocusOrigin = null;
      var connected = origin && document.documentElement.contains(origin);
      var visible = connected && (origin.getClientRects ? origin.getClientRects().length > 0 : origin.offsetParent !== null);
      // 迷你条打开后被 v-if 摘除，收起时必须聚焦新创建的按钮。
      var target = visible ? origin : this.$refs.playerLauncher;
      if (target && typeof target.focus === 'function') target.focus();
    },
    togglePlayerPanel: function(tab) {
      if (this.playerPanelOpen && this.playerTab === tab) this.closePlayerPanel();
      else this.openPlayerTab(tab);
    },
    closePlayerPanel: function() {
      var tab = this.playerTab;
      this.playerPanelOpen = false;
      this.$nextTick(function() {
        var root = this.$el;
        var trigger = root && (root.querySelector('.player-view-btn[data-panel="' + tab + '"]') || root.querySelector('.player-view-btn[data-panel="options"]'));
        if (trigger) trigger.focus();
      });
    },
    focusPlayerReader: function() {
      // 手机控制区可能已经滚到页面下部，展开后先展示阅读内容。
      if (this.$refs.playerContent) this.$refs.playerContent.scrollTop = 0;
      var reader = this.$refs.playerReader;
      var tab = reader && reader.querySelector('.player-reader-close');
      if (tab) tab.focus();
    },
    onPlayerEscape: function(event) {
      if (event) {
        event.preventDefault();
        event.stopPropagation();
      }
      if (this.sleepMenuShow) {
        this.sleepMenuShow = false;
        if (this.$refs.sleepTrigger) this.$refs.sleepTrigger.focus();
      } else if (this.playerPanelOpen) this.closePlayerPanel();
      else this.closePlayer();
    },
    onCollectionCoverLoad: function(cover) {
      // URL 作为加载状态的键，迟到事件不会提前揭开其他封面。
      if (this.collectionArtwork.indexOf(cover) === -1 || this.loadedCollectionCovers.indexOf(cover) !== -1) return;
      this.loadedCollectionCovers.push(cover);
    },
    onCollectionCoverError: function(cover) {
      this.loadedCollectionCovers = this.loadedCollectionCovers.filter(function(url) { return url !== cover; });
      if (cover === this.collectionPresentation.coverUrl) this.failedCollectionCover = cover;
      else if (this.collectionCovers.indexOf(cover) !== -1 && this.failedCollectionCovers.indexOf(cover) === -1) this.failedCollectionCovers.push(cover);
    },
    playCollection: function() {
      if (!this.filteredSongs.length) return;
      if (this.isNcmTab) this.playNcmAll();
      else if (typeof this.activeTab === 'number') this.playPlaylist(this.activeTab);
      else this.playSong(this.filteredSongs[0]);
    },
    // 复用歌曲请求附带的真实歌单信息，切页后迟到的封面不能覆盖新页面。
    rememberNcmCollection: function(body, id) {
      if (this.activeTab !== 'ncm-pl-' + id && !(id === this.ncmToplistId && this.activeTab === 'ncm-top')) return;
      var playlist = body.playlist;
      if (!playlist) return;
      var previous = this.ncmCollectionMeta && this.ncmCollectionMeta.id === id ? this.ncmCollectionMeta : {};
      this.ncmCollectionMeta = {
        id: id,
        name: playlist.name || previous.name || '',
        coverUrl: playlist.coverImgUrl ? '/api/netease-music/image?u=' + encodeURIComponent(playlist.coverImgUrl) : (previous.coverUrl || ''),
        creator: (playlist.creator && playlist.creator.nickname) || previous.creator || '',
        description: playlist.description || previous.description || ''
      };
    },
    // 键盘调节仍调用原音频管理器，不引入新的播放时钟。
    onProgressKeyDown: function(event) {
      var target = audioManager.getAudio().currentTime || 0;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') target -= 5;
      else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') target += 5;
      else if (event.key === 'Home') target = 0;
      else if (event.key === 'End') target = this.duration;
      else return;
      event.preventDefault();
      if (this.duration > 0) audioManager.seek(Math.max(0, Math.min(this.duration, target)));
    },
    onVolumeKeyDown: function(event) {
      var target = this.isMuted ? 0 : this.volume;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') target -= 0.05;
      else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') target += 0.05;
      else if (event.key === 'Home') target = 0;
      else if (event.key === 'End') target = 1;
      else return;
      event.preventDefault();
      audioManager.setVolume(Math.max(0, Math.min(1, target)));
      if (this.isMuted && target > 0) {
        if (audioManager.getAudio().muted) audioManager.toggleMute();
        else this.$store.commit('music/SET_MUTED', false);
      }
    },
    goDesktop: function() {
      this.$router.push('/');
    },
    // 游客 → 登录页（登录后回来，歌单与收藏自动切到云端）
    goLogin: function() {
      this.$router.push('/login');
    },
    setLyricsMode: function(mode) {
      this.lyricsMode = mode;
    },
    coverFallbackStyle: function(song) {
      var h = hue(song.title);
      var l = this.isDark ? 30 : 82;
      return { background: 'linear-gradient(135deg, hsl(' + h + ',45%,' + l + '%), hsl(' + ((h + 50) % 360) + ',35%,' + (l - 6) + '%))' };
    },
    // 封面加载失败（图片中转断网等）：清空地址让占位渐变兜底
    onCoverError: function(song) {
      if (song && song.coverUrl) song.coverUrl = '';
    },
    // 列表封面（52px 槽位）不需要 480px 原图：多出来的像素只会拖慢解码/光栅，
    // 正是滚动时掉帧的大头。给上游 CDN 补一个 param=WxH，代理不认也会原样返回，不会裂图。
    // 播放页/详情页仍用原图，避免大图变糊。
    listCover: function(url) {
      if (!url) return url;
      var idx = url.indexOf('u=');
      if (idx === -1) return url;
      var prefix = url.slice(0, idx + 2);
      var raw;
      try { raw = decodeURIComponent(url.slice(idx + 2)); } catch (e) { return url; }
      if (raw.indexOf('param=') !== -1) return url;
      var sep = raw.indexOf('?') !== -1 ? '&' : '?';
      return prefix + encodeURIComponent(raw + sep + 'param=160y160');
    },
    lyricLineClass: function(index) {
      var d = Math.abs(index - this.currentLyricIndex);
      if (d === 0) return 'lyric-active';
      if (d === 1) return 'lyric-near';
      if (d <= 2) return 'lyric-far';
      return 'lyric-distant';
    },
    fetchSongs: function() {
      var vm = this;
      vm.songsLoading = true;
      api.get('/music/list').then(function(res) {
        if (res.data.code === 200) {
          var songs = res.data.data.songs || [];
          // 游客：用本机收藏标记覆盖服务端的默认未收藏
          if (!vm.isLoggedIn && vm._guestFav.length > 0) {
            for (var i = 0; i < songs.length; i++) {
              if (vm._guestFav.indexOf(songs[i].id) !== -1) songs[i].isFavorite = true;
            }
          }
          vm.$store.commit('music/SET_SONGS', songs);
        }
      }).catch(function() {}).finally(function() {
        vm.songsLoading = false;
        vm.fetchPlaylists();
      });
    },
    fetchLyrics: function(song) {
      this.$store.dispatch('music/fetchLyrics', song);
    },
    playSong: function(song) {
      if (this.currentSong && this.currentSong.id === song.id) {
        this.openPlayer();
        this.togglePlay();
        return;
      }
      // 网易云歌曲：通过 store action 处理票据换流；本地歌曲直接走 audioManager
      if (song.source === 'netease') {
        // 队列对齐当前网易云列表，保证自动连播/切歌在在线列表内进行
        if (this.isNcmTab && this.ncmSongs.length > 0) {
          this.$store.commit('music/SET_PLAY_QUEUE', this.ncmSongs.slice());
        } else if (!this.playQueue.some(function(s) { return s.id === song.id; })) {
          this.$store.commit('music/SET_PLAY_QUEUE', [song]);
        }
        this.$store.dispatch('music/play', song);
        this.recordRecent(song);
        this.openPlayer();
        return;
      }
      // 从在线队列切回本地歌曲时清空在线队列，避免连播错源
      if (this.playQueue.length > 0 && this.playQueue[0] && this.playQueue[0].source === 'netease') {
        this.$store.commit('music/SET_PLAY_QUEUE', []);
      }
      audioManager.playSong(song);
      this.fetchLyrics(song);
      this.recordRecent(song);
      this.openPlayer();
    },
    // 记录最近播放：去重置顶，最多 100 条，localStorage 持久化（不依赖网易云插件）
    recordRecent: function(song) {
      if (!song || !song.id) return;
      var list = this.recentSongs.filter(function(s) { return s.id !== song.id; });
      list.unshift(song);
      if (list.length > 100) list = list.slice(0, 100);
      this.recentSongs = list;
      try { localStorage.setItem('music.recent-played', JSON.stringify(list)); } catch (e) {}
    },
    // ===== 播放队列管理（播放页队列面板） =====
    removeFromQueue: function(idx) {
      var q = this.playQueue.slice();
      q.splice(idx, 1);
      this.$store.commit('music/SET_PLAY_QUEUE', q);
    },
    clearPlayQueue: function() {
      this.$store.commit('music/SET_PLAY_QUEUE', []);
      this.showNcmMsg('已清空播放队列', { type: 'info' });
    },
    // ===== 睡眠定时：到点自动暂停播放 =====
    setSleepTimer: function(minutes) {
      this.sleepTimerEnd = Date.now() + minutes * 60 * 1000;
      this.sleepMenuShow = false;
      this.showNcmMsg('将在 ' + minutes + ' 分钟后暂停播放', { type: 'info' });
    },
    cancelSleepTimer: function() {
      this.sleepTimerEnd = 0;
      this.sleepMenuShow = false;
      this.showNcmMsg('已取消睡眠定时', { type: 'info' });
    },
    openPlayer: function(event) {
      if (!this.showPlayer) {
        this.playerPanelOpen = false;
        if (typeof document !== 'undefined') {
          var origin = (event && event.currentTarget) || document.activeElement;
          var launcher = this.$refs.playerLauncher;
          if (origin && launcher && origin.contains && origin.contains(launcher)) origin = launcher;
          var dialog = this.$refs.playerDialog;
          if (origin && (!dialog || !dialog.contains(origin))) this._playerFocusOrigin = origin;
        }
      }
      this.$store.commit('music/SET_SHOW_PLAYER', true);
    },
    togglePlay: function() {
      audioManager.toggle();
    },
    closePlayer: function() {
      this.playerPanelOpen = false;
      this.sleepMenuShow = false;
      this.playerTab = 'lyrics';
      this.ncmArtist.descExpanded = false;
      this.$store.commit('music/SET_SHOW_PLAYER', false);
    },
    nextSong: function() {
      // 当前是在线歌曲：在在线队列内切歌
      if (this.currentSong && this.currentSong.source === 'netease') {
        this.ncmSkip(1);
        return;
      }
      var list = this.playQueue.length > 0 ? this.playQueue : this.songs;
      if (list.length === 0) return;
      var vm = this;
      var idx = vm.currentSong ? list.findIndex(function(s) { return s.id === vm.currentSong.id; }) : -1;
      if (vm.playMode === 'shuffle') {
        var allIdx = vm.songs.findIndex(function(s) { return s.id === vm.currentSong.id; });
        var ni = vm.shuffleNext(allIdx);
        vm.playSong(vm.songs[ni]);
      } else if (vm.playMode === 'repeat-all') {
        vm.playSong(list[(idx + 1) % list.length]);
      } else {
        if (idx < list.length - 1) {
          vm.playSong(list[idx + 1]);
        }
      }
    },
    prevSong: function() {
      // 当前是在线歌曲：在在线队列内切歌
      if (this.currentSong && this.currentSong.source === 'netease') {
        if (this.currentTime > 3) { audioManager.seek(0); return; }
        this.ncmSkip(-1);
        return;
      }
      var list = this.playQueue.length > 0 ? this.playQueue : this.songs;
      if (list.length === 0) return;
      if (this.currentTime > 3) { audioManager.seek(0); return; }
      var vm = this;
      var idx = vm.currentSong ? list.findIndex(function(s) { return s.id === vm.currentSong.id; }) : 0;
      if (vm.playMode === 'shuffle') {
        var allIdx = vm.songs.findIndex(function(s) { return s.id === vm.currentSong.id; });
        var ni = vm.shufflePrev(allIdx);
        vm.playSong(vm.songs[ni]);
      } else {
        vm.playSong(list[idx <= 0 ? list.length - 1 : idx - 1]);
      }
    },
    shuffleNext: function(currentIdx) {
      if (this.songs.length <= 1) return 0;
      if (this.shufflePool.length === 0) {
        this.shufflePool = [];
        for (var i = 0; i < this.songs.length; i++) {
          if (i !== currentIdx) this.shufflePool.push(i);
        }
        for (var j = this.shufflePool.length - 1; j > 0; j--) {
          var k = Math.floor(Math.random() * (j + 1));
          var tmp = this.shufflePool[j];
          this.shufflePool[j] = this.shufflePool[k];
          this.shufflePool[k] = tmp;
        }
      }
      var next = this.shufflePool.shift();
      this.shuffleHistory.push(currentIdx);
      if (this.shuffleHistory.length > 50) this.shuffleHistory.shift();
      return next;
    },
    shufflePrev: function(currentIdx) {
      if (this.shuffleHistory.length > 0) {
        this.shufflePool.unshift(currentIdx);
        return this.shuffleHistory.pop();
      }
      return currentIdx <= 0 ? this.songs.length - 1 : currentIdx - 1;
    },
    onProgressClick: function(e) {
      if (!this.duration || !this.$refs.progressBar) return;
      var rect = this.$refs.progressBar.getBoundingClientRect();
      audioManager.seek(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * this.duration);
    },
    onProgressMouseDown: function(e) {
      if (!this.duration) return;
      this.isDragging = true;
      this.onProgressClick(e);
      var vm = this;
      var onMove = function(ev) {
        if (!vm.$refs.progressBar) return;
        var rect = vm.$refs.progressBar.getBoundingClientRect();
        audioManager.seek(Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width)) * vm.duration);
      };
      var onUp = function() {
        vm.isDragging = false;
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    onProgressTouchStart: function(e) {
      if (!this.duration) return;
      this.isDragging = true;
      var vm = this;
      var touch = e.touches[0];
      var rect = this.$refs.progressBar.getBoundingClientRect();
      audioManager.seek(Math.max(0, Math.min(1, (touch.clientX - rect.left) / rect.width)) * this.duration);
      var onMove = function(ev) {
        ev.preventDefault();
        if (!vm.$refs.progressBar) return;
        var t = ev.touches[0];
        var r = vm.$refs.progressBar.getBoundingClientRect();
        audioManager.seek(Math.max(0, Math.min(1, (t.clientX - r.left) / r.width)) * vm.duration);
      };
      var onEnd = function() {
        vm.isDragging = false;
        document.removeEventListener('touchmove', onMove, { passive: false });
        document.removeEventListener('touchend', onEnd);
        document.removeEventListener('touchcancel', onEnd);
      };
      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('touchend', onEnd);
      document.addEventListener('touchcancel', onEnd);
    },
    onVolumeClick: function(e) {
      if (!this.$refs.volumeBar) return;
      var rect = this.$refs.volumeBar.getBoundingClientRect();
      var vol = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      audioManager.setVolume(vol);
      this.$store.commit('music/SET_MUTED', false);
    },
    onVolumeMouseDown: function(e) {
      this.isVolDragging = true;
      this.onVolumeClick(e);
      var vm = this;
      var onMove = function(ev) {
        if (!vm.$refs.volumeBar) return;
        var rect = vm.$refs.volumeBar.getBoundingClientRect();
        var vol = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        audioManager.setVolume(vol);
        vm.$store.commit('music/SET_MUTED', false);
      };
      var onUp = function() {
        vm.isVolDragging = false;
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    onVolumeTouchStart: function(e) {
      this.isVolDragging = true;
      var vm = this;
      var touch = e.touches[0];
      var rect = this.$refs.volumeBar.getBoundingClientRect();
      var vol = Math.max(0, Math.min(1, (touch.clientX - rect.left) / rect.width));
      audioManager.setVolume(vol);
      this.$store.commit('music/SET_MUTED', false);
      var onMove = function(ev) {
        ev.preventDefault();
        if (!vm.$refs.volumeBar) return;
        var t = ev.touches[0];
        var r = vm.$refs.volumeBar.getBoundingClientRect();
        var v = Math.max(0, Math.min(1, (t.clientX - r.left) / r.width));
        audioManager.setVolume(v);
        vm.$store.commit('music/SET_MUTED', false);
      };
      var onEnd = function() {
        vm.isVolDragging = false;
        document.removeEventListener('touchmove', onMove, { passive: false });
        document.removeEventListener('touchend', onEnd);
        document.removeEventListener('touchcancel', onEnd);
      };
      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('touchend', onEnd);
      document.addEventListener('touchcancel', onEnd);
    },
    toggleMute: function() {
      if (this.isMuted) {
        this.$store.commit('music/SET_MUTED', false);
        audioManager.setVolume(this.prevVolume || 0.5);
      } else {
        this.prevVolume = this.volume;
        this.$store.commit('music/SET_MUTED', true);
        audioManager.setVolume(0);
      }
    },
    toggleShuffle: function() {
      if (this.playMode === 'shuffle') {
        this.$store.commit('music/SET_PLAY_MODE', 'sequence');
        this.shuffleHistory = [];
        this.shufflePool = [];
      } else {
        this.$store.commit('music/SET_PLAY_MODE', 'shuffle');
      }
    },
    toggleRepeat: function() {
      var m = ['sequence', 'repeat-all', 'repeat-one'];
      this.$store.commit('music/SET_PLAY_MODE', m[(m.indexOf(this.playMode) + 1) % m.length]);
    },
    toggleEffectMode: function() {
      this.effectMode = EFFECT_MODES[(EFFECT_MODES.indexOf(this.effectMode) + 1) % EFFECT_MODES.length];
    },
    triggerBgCrossfade: function() {
      var vm = this;
      if (vm._bgCrossfadeTimer) { clearTimeout(vm._bgCrossfadeTimer); }
      vm.bgCrossfadeActive = true;
      vm.$nextTick(function() {
        vm._bgCrossfadeTimer = setTimeout(function() {
          vm.bgCrossfadeActive = false;
        }, 800);
      });
    },
    seekToLine: function(line) { if (line && line.time !== undefined) audioManager.seek(line.time); },
    // 用户手动滚动歌词后 4s 内不自动回拉，避免「抢滚动条」
    onLyricsUserScroll: function() {
      this._lyricUserScrollAt = Date.now();
    },

    /* ========== 拖动歌词调进度 ========== */
    // 交互约定：在歌词区按住并纵向拖动 = 拖动播放进度。
    // 手势期间歌词列表跟着手指走（视觉上就是「拖歌词」），同时把视口中心那一行的
    // 时间戳（按行间像素插值）映射成播放位置；位移不足阈值的轻点仍走「点行跳转」。
    // 关键实现点：容器设 touch-action: pan-x 屏蔽浏览器纵向平移，由脚本接管 scrollTop
    // —— 否则「浏览器滚动」与「手动写 scrollTop」叠加，列表会跳两下且进度对不上。
    onLyricDragStart: function(e) {
      var vm = this;
      if (!vm.hasLyrics || !vm.duration) return;
      var body = vm.$refs.lyricsBody;
      if (!body) return;
      var y = vm._lyricPointerY(e);
      if (y === null) return;
      // 桌面上按住拖动会选中文字，阻止默认行为（触摸端不能阻止，否则点行跳转失效）
      if (e.type === 'mousedown' && e.cancelable) e.preventDefault();
      vm._lyricUserScrollAt = Date.now(); // 手势期间禁止自动回拉
      vm._lyricDrag = { startY: y, startTop: body.scrollTop, scrubbing: false, topsBase: null, baseScrollTop: 0 };
      var move = function(ev) { vm._onLyricDragMove(ev); };
      var end = function() { vm._onLyricDragEnd(); };
      if (vm._lyricDragCleanup) vm._lyricDragCleanup();
      vm._lyricDragCleanup = function() {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', end);
        document.removeEventListener('touchmove', move, { passive: false });
        document.removeEventListener('touchend', end);
        document.removeEventListener('touchcancel', end);
        vm._lyricDragCleanup = null;
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', end);
      document.addEventListener('touchmove', move, { passive: false });
      document.addEventListener('touchend', end);
      document.addEventListener('touchcancel', end);
    },
    _lyricPointerY: function(e) {
      if (!e) return null;
      if (e.touches && e.touches.length) return e.touches[0].clientY;
      if (e.changedTouches && e.changedTouches.length) return e.changedTouches[0].clientY;
      if (e.clientY !== undefined && e.clientY !== null) return e.clientY;
      return null;
    },
    _onLyricDragMove: function(e) {
      var vm = this;
      var d = vm._lyricDrag;
      if (!d) return;
      var y = vm._lyricPointerY(e);
      if (y === null) return;
      var dy = y - d.startY;
      if (!d.scrubbing) {
        // 未超过阈值：视作轻点 / 抖动，交给 click 的「点行跳转」
        if (Math.abs(dy) < 10) return;
        d.scrubbing = true;
        vm.isLyricScrubbing = true;
        vm._lyricScrubSeekAt = 0;
      }
      if (e.cancelable) e.preventDefault();
      var body = vm.$refs.lyricsBody;
      if (!body) return;
      // 拖动期间必须关掉平滑滚动，否则 scroll-behavior: smooth 会让列表追不上手指
      body.style.scrollBehavior = 'auto';
      body.scrollTop = Math.max(0, d.startTop + dy);
      vm._lyricUserScrollAt = Date.now();
      vm._seekByLyricCenter();
    },
    _onLyricDragEnd: function() {
      var vm = this;
      var d = vm._lyricDrag;
      vm._lyricDrag = null;
      if (vm._lyricDragCleanup) vm._lyricDragCleanup();
      var body = vm.$refs.lyricsBody;
      if (body) body.style.scrollBehavior = '';
      if (d && d.scrubbing) {
        vm.isLyricScrubbing = false;
        // 松手后立刻允许自动居中到新位置，视觉上「跟到拖到的地方」
        vm._lyricUserScrollAt = 0;
        if (vm.lyricScrubTime) audioManager.seek(vm.lyricScrubTime);
      }
    },
    // 按视口中心所在的歌词行换算目标时间并 seek
    _seekByLyricCenter: function() {
      var vm = this;
      var d = vm._lyricDrag;
      var body = vm.$refs.lyricsBody;
      var lines = vm.lyrics && vm.lyrics.lines;
      if (!d || !body || !lines || !lines.length) return;
      var br = body.getBoundingClientRect();
      var centerY = br.top + br.height / 2;

      // 行位置只在进入拖动时测量一次：拖动期间布局不变，之后用 scrollTop 增量换算，
      // 避免每次 move 都做几十上百次 getBoundingClientRect（低端平板会明显卡）
      if (!d.topsBase) {
        d.baseScrollTop = body.scrollTop;
        d.topsBase = [];
        for (var i = 0; i < lines.length; i++) {
          var el = body.children[i + 1]; // +1 跳过顶部占位
          d.topsBase.push(el ? el.getBoundingClientRect().top : (i ? d.topsBase[i - 1] : 0));
        }
      }
      var y = centerY + (body.scrollTop - d.baseScrollTop);
      var tops = d.topsBase;
      var idx = -1;
      for (var k = 0; k < tops.length; k++) {
        if (tops[k] <= y) idx = k; else break;
      }
      var t = 0;
      if (idx >= 0) {
        var t0 = lines[idx].time;
        var t1 = (idx + 1 < lines.length) ? lines[idx + 1].time : t0 + 3;
        var y0 = tops[idx];
        var y1 = (idx + 1 < tops.length) ? tops[idx + 1] : y0 + 1;
        var ratio = y1 > y0 ? Math.max(0, Math.min(1, (y - y0) / (y1 - y0))) : 0;
        t = t0 + (t1 - t0) * ratio;
      }
      if (vm.duration > 0) t = Math.max(0, Math.min(vm.duration - 0.05, t));
      vm.lyricScrubTime = t;
      // 节流：seek 会触发 timeupdate / 重新缓冲，高频调用在低端平板上会卡顿
      var now = Date.now();
      if (now - (vm._lyricScrubSeekAt || 0) < 90) return;
      vm._lyricScrubSeekAt = now;
      audioManager.seek(t);
    },
    /* ========== 播放时钟 + 歌词逐字引擎（直接 DOM 写入，脱离 Vue 响应式） ========== */
    startLyricEngine: function() {
      if (this._lyricRaf) return;
      var vm = this;
      var frame = 0;
      var loop = function() {
        vm._lyricRaf = requestAnimationFrame(loop);
        // 时钟 UI（进度条/时间文本/迷你条）每帧直写 DOM——绝不触发 Vue 重渲染
        vm.syncPlaybackUi();
        // 逐字渐变推进 30fps 足够（60fps 与 30fps 人眼无感），文字层 paint 次数减半
        if ((frame++ & 1) === 0) {
          vm.syncLyricLine();
          vm.updateWordProgress();
        }
      };
      vm._lyricRaf = requestAnimationFrame(loop);
    },
    stopLyricEngine: function() {
      if (this._lyricRaf) {
        cancelAnimationFrame(this._lyricRaf);
        this._lyricRaf = null;
      }
    },
    // 时钟 UI 直写：进度条 fill/thumb、时间文本、迷你条。
    // 时钟从 Vuex(10Hz 触发全组件重渲染) 移到此处（rAF 只碰这几个节点）
    syncPlaybackUi: function() {
      var a = audioManager.getAudio();
      var t = a.currentTime || 0;
      var d = this.duration > 0 ? this.duration : (a.duration || 0);
      var pct = d > 0 ? Math.min(100, (t / d) * 100) : 0;
      if (pct !== this._lastPct) {
        this._lastPct = pct;
        var fill = this.$refs.progressFill;
        if (fill) fill.style.transform = 'scaleX(' + (pct / 100) + ')';
        var thumb = this.$refs.progressThumb;
        if (thumb) thumb.style.left = pct + '%';
        var mini = this.$refs.miniProgressFill;
        if (mini) mini.style.transform = 'scaleX(' + (pct / 100) + ')';
      }
      var timeNow = this.$refs.timeNow;
      if (timeNow) {
        var text = this.fmt(t);
        if (timeNow.textContent !== text) {
          timeNow.textContent = text;
          if (this.$refs.progressBar) this.$refs.progressBar.setAttribute('aria-valuenow', String(Math.round(t)));
        }
      }
      // 剩余时间与已播时间共用真实音频时钟，不增加响应式计时器。
      var timeRemaining = this.$refs.timeRemaining;
      if (timeRemaining) {
        var remaining = '-' + this.fmt(Math.max(0, d - t));
        if (timeRemaining.textContent !== remaining) timeRemaining.textContent = remaining;
      }
    },
    // 行索引同步：仅真正跨行时写响应式数据（触发滚动 + 词节点重捕获）
    syncLyricLine: function() {
      var lines = this.lyrics && this.lyrics.lines;
      if (!lines || !lines.length) return;
      var idx = lrcParser.findCurrentLine(lines, audioManager.getAudio().currentTime);
      if (idx !== this.currentLyricIndex) this.currentLyricIndex = idx;
    },
    // 捕获当前激活行的词节点：仅在行切换 / 歌词替换时执行一次
    captureActiveWords: function() {
      var vm = this;
      vm._wordLine = null;
      vm._wordEls = null;
      vm._wordIdx = -1;
      if (!vm.hasLyrics || vm.lyricsMode !== 'scroll') return;
      var idx = vm.currentLyricIndex;
      if (idx < 0) return;
      var line = vm.lyrics.lines[idx];
      if (!line || !line.words || !line.words.length) return;
      vm.$nextTick(function() {
        var body = vm.$refs.lyricsBody;
        if (!body) return;
        var el = body.children[idx + 1]; // +1 跳过顶部占位
        if (!el) return;
        vm._wordLine = line;
        vm._wordEls = el.querySelectorAll('.lyric-word');
        vm._wordIdx = -1;
        vm.updateWordProgress();
      });
    },
    // 逐字进度：读 audio.currentTime 直接写当前行词节点的 --wp-pct，
    // 不触碰 Vue 响应式 —— 歌词列表只在行切换时重渲染，长歌词也保持流畅
    updateWordProgress: function() {
      var words = this._wordLine && this._wordLine.words;
      var els = this._wordEls;
      if (!words || !els || !els.length) return;
      var t = audioManager.getAudio().currentTime;
      var idx = this._wordIdx;
      while (idx + 1 < words.length && t >= words[idx + 1].startTime) idx++;
      while (idx >= 0 && t < words[idx].startTime) idx--;
      if (idx !== this._wordIdx) {
        // 词边界跨越（含拖动回退）：一次性校正所有词的点亮状态
        for (var i = 0; i < words.length; i++) {
          var el = els[i];
          if (!el) continue;
          if (i < idx) {
            el.classList.add('word-lit');
            if (el._wp !== 100) { el._wp = 100; el.style.setProperty('--wp-pct', '100%'); }
          } else if (i > idx) {
            el.classList.remove('word-lit');
            if (el._wp !== -1) { el._wp = -1; el.style.removeProperty('--wp-pct'); }
          }
        }
        this._wordIdx = idx;
      }
      if (idx < 0) return;
      var w = words[idx];
      var el = els[idx];
      if (!el) return;
      var p = w.endTime > w.startTime ? (t - w.startTime) / (w.endTime - w.startTime) : 1;
      p = Math.min(1, Math.max(0, p));
      el.classList.add('word-lit');
      // 量化 2% 步进 + 跳过重复值：渐变重绘次数减半，视觉无感
      var pct = Math.round(p * 50) * 2;
      if (el._wp !== pct) {
        el._wp = pct;
        el.style.setProperty('--wp-pct', pct + '%');
      }
    },
    scrollLyric: function(index) {
      var vm = this;
      vm.$nextTick(function() {
        if (vm._lyricUserScrollAt && Date.now() - vm._lyricUserScrollAt < 4000) return;
        var lyricsBody = vm.$refs.lyricsBody;
        if (!lyricsBody) return;
        var el = lyricsBody.children[index + 1];
        if (!el) return;
        var br = lyricsBody.getBoundingClientRect();
        var er = el.getBoundingClientRect();
        var target = lyricsBody.scrollTop + (er.top - br.top) - br.height / 2 + er.height / 2;
        lyricsBody.scrollTo({ top: target, behavior: 'smooth' });
      });
    },
    fmt: function(s) {
      if (!s || isNaN(s)) return '0:00';
      var m = Math.floor(s / 60);
      var sec = Math.floor(s % 60);
      return m + ':' + (sec < 10 ? '0' : '') + sec;
    },

    /* ========== Playlist & Favorite Methods ========== */
    toggleFavorite: function(song) {
      var vm = this;
      // 网易云歌曲：调用插件收藏接口（在线同步网易云红心，离线写本地镜像）
      if (song.source === 'netease') {
        api.post('/netease-music/like', {
          id: song.ncmId,
          like: !song.isFavorite,
          song: { id: song.ncmId, title: song.title, artist: song.artist, cover: song.coverUrl }
        }).then(function(res) {
          if (res.data && res.data.code === 200) {
            song.isFavorite = res.data.like;
            // 网易云未登录：红心保存在本机镜像，登录后可同步云端
            if (res.data.online === false) {
              vm.showNcmMsg(res.data.like ? '已收藏（本机保存，登录网易云后同步云端）' : '已取消收藏', { type: 'info' });
            }
          }
        }).catch(function() {
          vm.showNcmMsg('收藏操作失败', { type: 'error' });
        });
        return;
      }
      // 游客：本地歌曲收藏保存在本机
      if (!vm.isLoggedIn) {
        var gIdx = vm._guestFav.indexOf(song.id);
        if (gIdx === -1) {
          vm._guestFav.push(song.id);
          song.isFavorite = true;
        } else {
          vm._guestFav.splice(gIdx, 1);
          song.isFavorite = false;
        }
        vm.saveGuestData();
        return;
      }
      api.post('/music/favorite', { songId: song.id }).then(function(res) {
        if (res.data.code === 200) {
          song.isFavorite = res.data.data.isFavorite;
        }
      }).catch(function() {});
    },
    onSongContextMenu: function(song) {
      // 在线歌曲不支持加入本地歌单
      if (song.source === 'netease') return;
      this.openAddToPlaylist(song);
    },
    /* ========== 游客本机数据（localStorage） ========== */
    loadGuestData: function() {
      try { this.playlists = JSON.parse(localStorage.getItem('music_guest_playlists') || '[]') || []; } catch (e) { this.playlists = []; }
      try { this._guestFav = JSON.parse(localStorage.getItem('music_guest_favorites') || '[]') || []; } catch (e) { this._guestFav = []; }
      // 补挂收藏标记（songs 可能已加载完成）
      if (this._guestFav.length > 0 && this.songs.length > 0) {
        for (var i = 0; i < this.songs.length; i++) {
          if (this._guestFav.indexOf(this.songs[i].id) !== -1) this.songs[i].isFavorite = true;
        }
      }
    },
    saveGuestData: function() {
      try {
        localStorage.setItem('music_guest_playlists', JSON.stringify(this.playlists));
        localStorage.setItem('music_guest_favorites', JSON.stringify(this._guestFav));
      } catch (e) {}
    },
    findPlaylist: function(id) {
      return this.playlists.find(function(p) { return p.id === id; }) || null;
    },
    fetchPlaylists: function() {
      var vm = this;
      if (!vm.isLoggedIn) { vm.loadGuestData(); return; }
      api.get('/music/playlists').then(function(res) {
        if (res.data.code === 200) {
          vm.playlists = res.data.data.playlists || [];
        }
      }).catch(function() {});
    },
    createPlaylist: function() {
      var vm = this;
      if (!vm.newPlaylistName.trim()) return;
      // 编辑模式：保存名称与描述
      if (vm.editingPlaylistId !== null) {
        vm.updatePlaylistMeta(vm.editingPlaylistId, vm.newPlaylistName.trim(), vm.newPlaylistDesc.trim());
        return;
      }
      // 游客：歌单保存在本机
      if (!vm.isLoggedIn) {
        vm.playlists.unshift({
          id: Date.now(),
          name: vm.newPlaylistName.trim(),
          description: vm.newPlaylistDesc.trim(),
          songIds: []
        });
        vm.saveGuestData();
        vm.closePlaylistModal();
        return;
      }
      api.post('/music/playlist/create', {
        name: vm.newPlaylistName.trim(),
        description: vm.newPlaylistDesc.trim()
      }).then(function(res) {
        if (res.data.code === 200) {
          vm.closePlaylistModal();
          vm.fetchPlaylists();
        }
      }).catch(function() {});
    },
    // 打开编辑歌单弹窗（复用新建弹窗）
    editPlaylist: function(id) {
      var pl = this.findPlaylist(id);
      if (!pl) return;
      this.editingPlaylistId = id;
      this.newPlaylistName = pl.name;
      this.newPlaylistDesc = pl.description || '';
      this.showCreatePlaylist = true;
    },
    updatePlaylistMeta: function(id, name, desc) {
      var vm = this;
      var pl = vm.findPlaylist(id);
      if (!pl) return;
      // 游客：直接改本机歌单
      if (!vm.isLoggedIn) {
        pl.name = name;
        pl.description = desc;
        vm.saveGuestData();
        vm.closePlaylistModal();
        vm.showNcmMsg('歌单已更新', { type: 'success' });
        return;
      }
      api.post('/music/playlist/update', { playlistId: id, name: name, description: desc }).then(function(res) {
        if (res.data.code === 200) {
          vm.closePlaylistModal();
          vm.fetchPlaylists();
          vm.showNcmMsg('歌单已更新', { type: 'success' });
        }
      }).catch(function() {});
    },
    // 关闭新建/编辑歌单弹窗并复位表单
    closePlaylistModal: function() {
      this.showCreatePlaylist = false;
      this.editingPlaylistId = null;
      this.newPlaylistName = '';
      this.newPlaylistDesc = '';
    },
    deletePlaylist: function(id) {
      var vm = this;
      // 游客：删除本机歌单
      if (!vm.isLoggedIn) {
        vm.playlists = vm.playlists.filter(function(p) { return p.id !== id; });
        vm.saveGuestData();
        if (vm.activeTab === id) vm.activeTab = 'all';
        return;
      }
      api.post('/music/playlist/delete', { playlistId: id }).then(function(res) {
        if (res.data.code === 200) {
          if (vm.activeTab === id) vm.activeTab = 'all';
          vm.fetchPlaylists();
        }
      }).catch(function() {});
    },
    addToPlaylist: function(playlistId) {
      var vm = this;
      var songId = vm.addToPlaylistSongId;
      // 游客：添加到本机歌单
      if (!vm.isLoggedIn) {
        var pl = vm.findPlaylist(playlistId);
        if (pl && songId && pl.songIds.indexOf(songId) === -1) {
          pl.songIds.push(songId);
          vm.saveGuestData();
          vm.showNcmMsg('已添加到「' + pl.name + '」', { type: 'success' });
        }
        vm.showAddToPlaylist = false;
        vm.addToPlaylistSongId = null;
        if (typeof vm.activeTab === 'number' && vm.activeTab === playlistId) {
          vm.openPlaylistDetail(vm.currentPlaylist);
        }
        return;
      }
      api.post('/music/playlist/add-song', {
        playlistId: playlistId,
        songId: songId
      }).then(function(res) {
        if (res.data.code === 200) {
          vm.showAddToPlaylist = false;
          vm.addToPlaylistSongId = null;
          if (typeof vm.activeTab === 'number' && vm.activeTab === playlistId) {
            vm.openPlaylistDetail(vm.currentPlaylist);
          }
        }
      }).catch(function() {});
    },
    removeFromPlaylist: function(playlistId, songId) {
      var vm = this;
      // 游客：从本机歌单移除
      if (!vm.isLoggedIn) {
        var pl = vm.findPlaylist(playlistId);
        if (pl) {
          pl.songIds = pl.songIds.filter(function(id) { return id !== songId; });
          vm.saveGuestData();
        }
        vm.playlistDetailSongs = vm.playlistDetailSongs.filter(function(id) { return id !== songId; });
        return;
      }
      api.post('/music/playlist/remove-song', {
        playlistId: playlistId,
        songId: songId
      }).then(function(res) {
        if (res.data.code === 200) {
          vm.playlistDetailSongs = vm.playlistDetailSongs.filter(function(id) { return id !== songId; });
        }
      }).catch(function() {});
    },
    openAddToPlaylist: function(song) {
      this.showAddToPlaylist = true;
      this.addToPlaylistSongId = song.id;
    },
    sharePlaylist: function(playlistId) {
      var vm = this;
      var pl = vm.currentPlaylist;
      if (!pl) {
        vm.showNcmMsg('请先选择一个歌单', { type: 'warning' });
        return;
      }
      // 分享到聊天/论坛需要登录身份
      if (!vm.isLoggedIn) {
        vm.showNcmMsg('登录后可分享歌单到聊天和论坛', { type: 'warning' });
        return;
      }
      vm.showShareDialog = true;
    },
    openPlaylistDetail: function(playlist) {
      var vm = this;
      vm.activeTab = playlist.id;
      // 游客：优先读本机歌单；本地库中不存在的 id（他人分享链接）走公开接口
      if (!vm.isLoggedIn) {
        var pl = vm.findPlaylist(playlist.id);
        if (pl) {
          vm.playlistDetailSongs = pl.songIds.slice();
        } else {
          api.get('/music/playlist/' + playlist.id + '/public').then(function(res) {
            vm.playlistDetailSongs = (res.data && res.data.data && res.data.data.songIds) || [];
          }).catch(function() {
            vm.playlistDetailSongs = [];
          });
        }
        return;
      }
      api.get('/music/playlist/detail', { params: { playlistId: playlist.id } }).then(function(res) {
        if (res.data.code === 200) {
          vm.playlistDetailSongs = res.data.data.songIds || [];
        } else {
          vm.playlistDetailSongs = [];
        }
      }).catch(function() {
        vm.playlistDetailSongs = [];
      });
    },
    playPlaylist: function(playlistId) {
      var vm = this;
      // 游客：直接用本机歌单的曲目顺序播放
      if (!vm.isLoggedIn) {
        var pl = vm.findPlaylist(playlistId);
        if (pl && pl.songIds.length > 0) {
          vm.playlistDetailSongs = pl.songIds.slice();
          var playlistSongs = vm.songs.filter(function(s) { return pl.songIds.indexOf(s.id) !== -1; });
          if (playlistSongs.length > 0) {
            vm.$store.commit('music/SET_PLAY_QUEUE', playlistSongs.slice());
            vm.playSong(playlistSongs[0]);
          }
        }
        return;
      }
      api.get('/music/playlist/detail', { params: { playlistId: playlistId } }).then(function(res) {
        if (res.data.code === 200) {
          var songIds = res.data.data.songIds || [];
          if (songIds.length > 0) {
            vm.playlistDetailSongs = songIds;
            var playlistSongs = vm.songs.filter(function(s) { return songIds.indexOf(s.id) !== -1; });
            if (playlistSongs.length > 0) {
              vm.$store.commit('music/SET_PLAY_QUEUE', playlistSongs.slice());
              vm.playSong(playlistSongs[0]);
            }
          }
        }
      }).catch(function() {});
    },
    shareToChat: function() {
      var vm = this;
      var pl = vm.currentPlaylist;
      if (!pl) {
        vm.showNcmMsg('请先选择一个歌单', { type: 'warning' });
        return;
      }
      var forwardData = {
        playlistId: pl.id,
        playlistName: pl.name,
        songCount: vm.playlistDetailSongs.length
      };
      vm.$router.push('/chat?forward=' + encodeURIComponent(JSON.stringify(forwardData)) + '&forwardType=music_playlist');
      vm.showShareDialog = false;
    },
    shareToCommunity: function() {
      var vm = this;
      var pl = vm.currentPlaylist;
      if (!pl) {
        vm.showNcmMsg('请先选择一个歌单', { type: 'warning' });
        return;
      }
      var postData = {
        playlistId: pl.id,
        playlistName: pl.name,
        songCount: vm.playlistDetailSongs.length,
        description: pl.description || ''
      };
      vm.$router.push('/community?sharePlaylist=' + encodeURIComponent(JSON.stringify(postData)));
      vm.showShareDialog = false;
    },

    /* ========== 网易云音乐 ========== */
    ncmSkip: function(dir) {
      var vm = this;
      var list = vm.playQueue.length > 0 ? vm.playQueue : vm.ncmSongs;
      if (!list.length || !vm.currentSong) return;
      var idx = -1;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === vm.currentSong.id) { idx = i; break; }
      }
      if (vm.playMode === 'shuffle') {
        var r = idx;
        if (list.length > 1) {
          while (r === idx) r = Math.floor(Math.random() * list.length);
        }
        vm.playSong(list[r]);
        return;
      }
      var ni = idx + dir;
      if (ni < 0) ni = list.length - 1;
      if (ni >= list.length) ni = 0;
      vm.playSong(list[ni]);
    },
    normalizeNcmSong: function(s) {
      var artists = s.ar || s.artists || [];
      var names = [];
      for (var i = 0; i < artists.length; i++) {
        if (artists[i] && artists[i].name) names.push(artists[i].name);
      }
      var album = s.al || s.album || {};
      var pic = album.picUrl || s.picUrl || '';
      var artistList = [];
      for (var k = 0; k < artists.length; k++) {
        if (artists[k] && artists[k].id && artists[k].name) {
          artistList.push({ id: artists[k].id, name: artists[k].name });
        }
      }
      return {
        id: 'ncm-' + s.id,
        ncmId: s.id,
        source: 'netease',
        title: s.name || ('歌曲 ' + s.id),
        artist: names.join(' / ') || '未知歌手',
        // 歌手对象数组（带 id），播放页可点击跳转歌手主页
        artists: artistList,
        album: album.name || '',
        coverUrl: pic ? ('/api/netease-music/image?u=' + encodeURIComponent(pic)) : '',
        hasLyrics: true,
        lyricsUrl: '',
        isFavorite: false,
        // fee: 1 = VIP 曲目
        format: s.fee === 1 ? 'VIP' : '',
        fee: s.fee
      };
    },
    fetchNcmStatus: function() {
      var vm = this;
      api.get('/netease-music/status').then(function(res) {
        var d = res.data || {};
        vm.ncmAvailable = true; // 插件已安装
        vm.ncmLoggedIn = !!d.loggedIn;
        vm.ncmProfile = d.profile || null;
        // 插件安装时以网易云为主库：启动 10 秒内用户未主动切换过页面则自动进入网易云页
        if (!vm._libSwitched && vm.activeTab === 'all' && Date.now() - (vm._mountedAt || 0) < 10000) {
          vm.switchLibrary('ncm');
        }
        if (vm.ncmLoggedIn) {
          vm.loadNcmPlaylists();
        } else {
          // 网易云未登录：加载官方推荐歌单（可浏览可播放，登录后切换为个人歌单）
          vm.loadNcmDiscoverPlaylists();
        }
      }).catch(function() {
        vm.ncmAvailable = false; // 插件未安装：仅显示本地库
      });
    },
    // 网易云未登录时：拉取官方推荐歌单填充侧栏（/personalized 为公开接口，无需登录）
    loadNcmDiscoverPlaylists: function() {
      var vm = this;
      api.get('/netease-music/personalized', { params: { limit: 12 } }).then(function(res) {
        var body = res.data || {};
        var list = (body.result || []).map(function(p) {
          return {
            id: p.id,
            name: p.name || '推荐歌单',
            creator: (p.creator && p.creator.nickname) || '',
            coverUrl: p.picUrl ? ('/api/netease-music/image?u=' + encodeURIComponent(p.picUrl)) : ''
          };
        });
        vm.ncmPlaylists = list;
      }).catch(function() {});
    },
    // ===== 播放页右栏面板：歌词 / 评论 / 歌手 =====
    openPlayerTab: function(tab) {
      this.playerPanelOpen = true;
      this.$nextTick(this.focusPlayerReader);
      if (tab === 'comments') { this.openNcmComments(); return; }
      this.playerTab = tab;
      if (tab === 'lyrics') {
        // 隐藏的歌词区没有可测量高度，重新显示后对齐当前行和逐字进度。
        this.$nextTick(function() {
          this.scrollLyric(this.currentLyricIndex);
          this.captureActiveWords();
          this.updateWordProgress();
        });
      }
    },
    // 打开当前歌曲的评论面板（同歌已加载则直接展示）
    openNcmComments: function() {
      this.playerPanelOpen = true;
      this.playerTab = 'comments';
      var songId = this.currentSong && this.currentSong.ncmId;
      if (!songId) return;
      if (this.ncmComments.songId === songId && this.ncmComments.loaded) return;
      this.loadNcmComments(songId, true);
    },
    // 拉取歌曲评论（reset=true 首次加载，否则追加下一页）
    loadNcmComments: function(songId, reset) {
      var vm = this;
      var st = this.ncmComments;
      if (st.loading) return;
      var offset = reset ? 0 : st.offset;
      st.loading = true;
      if (reset) {
        st.songId = songId;
        st.total = 0;
        st.hot = [];
        st.list = [];
        st.hasMore = false;
        st.offset = 0;
        st.loaded = false;
      }
      api.get('/netease-music/comment/music', { params: { id: songId, limit: 20, offset: offset } }).then(function(res) {
        var body = res.data || {};
        if (body.code !== 200) throw new Error(body.message || '评论加载失败');
        var hot = (body.hotComments || []).map(vm.normalizeNcmComment);
        var list = (body.comments || []).map(vm.normalizeNcmComment);
        if (reset) {
          st.hot = hot;
          st.list = list;
        } else {
          st.list = st.list.concat(list);
        }
        st.total = body.total || 0;
        st.hasMore = !!body.more;
        st.offset = offset + list.length;
        st.loaded = true;
      }).catch(function(err) {
        vm.showNcmMsg((err && err.message) || '评论加载失败', { type: 'error' });
      }).then(function() {
        st.loading = false;
      });
    },
    // 评论数据归一化（头像必须经服务器中转）
    normalizeNcmComment: function(c) {
      var avatar = (c.user && (c.user.avatarUrl || '')) || '';
      return {
        id: c.commentId,
        user: (c.user && c.user.nickname) || '匿名用户',
        avatarUrl: avatar ? ('/api/netease-music/image?u=' + encodeURIComponent(avatar)) : '',
        content: c.content || '',
        time: c.time || 0,
        likedCount: c.likedCount || 0
      };
    },
    // 评论时间格式化：刚刚 / N分钟前 / N小时前 / N天前 / M月D日 / Y年M月D日
    fmtCommentTime: function(ts) {
      if (!ts) return '';
      var d = new Date(ts);
      var now = new Date();
      var diff = now.getTime() - ts;
      if (diff < 60 * 1000) return '刚刚';
      if (diff < 3600 * 1000) return Math.floor(diff / 60000) + '分钟前';
      if (diff < 24 * 3600 * 1000) return Math.floor(diff / 3600000) + '小时前';
      if (diff < 7 * 24 * 3600 * 1000) return Math.floor(diff / 86400000) + '天前';
      var sameYear = d.getFullYear() === now.getFullYear();
      if (sameYear) return (d.getMonth() + 1) + '月' + d.getDate() + '日';
      return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
    },
    // 播放页点击歌手名 → 歌手面板（同歌手已加载则直接展示）
    openArtistPage: function(artist) {
      if (!artist || !artist.id) return;
      this.playerPanelOpen = true;
      this.playerTab = 'artist';
      this.$nextTick(this.focusPlayerReader);
      this.ncmArtist.descExpanded = false;
      if (this.ncmArtist.artistId === artist.id && this.ncmArtist.loaded) return;
      this.fetchNcmArtist(artist.id);
    },
    // 拉取歌手主页（信息 + 热门50首）与详细简介（并行请求）
    fetchNcmArtist: function(artistId) {
      var vm = this;
      var st = this.ncmArtist;
      st.loading = true;
      st.artistId = artistId;
      st.info = null;
      st.desc = '';
      st.intro = [];
      st.songs = [];
      st.loaded = false;
      var homeReq = api.get('/netease-music/artist/home', { params: { id: artistId } }).then(function(res) {
        var body = res.data || {};
        if (body.code !== 200) throw new Error('歌手信息加载失败');
        var a = body.artist || {};
        var avatar = a.img1v1Url || a.picUrl || '';
        st.info = {
          id: a.id || artistId,
          name: a.name || '未知歌手',
          alias: (a.alias || []).join(' / '),
          avatarUrl: avatar ? ('/api/netease-music/image?u=' + encodeURIComponent(avatar)) : '',
          musicSize: a.musicSize || 0,
          albumSize: a.albumSize || 0,
          mvSize: a.mvSize || 0
        };
        st.songs = (body.hotSongs || []).map(vm.normalizeNcmSong);
      });
      var descReq = api.get('/netease-music/artist/desc', { params: { id: artistId } }).then(function(res) {
        var body = res.data || {};
        if (body.code !== 200) return;
        st.desc = body.briefDesc || '';
        st.intro = (body.introduction || []).map(function(it) {
          return { title: it.ti || '', text: it.txt || '' };
        }).filter(function(it) { return it.text; });
      });
      Promise.all([homeReq, descReq.catch(function() {})]).catch(function() {}).then(function() {
        st.loading = false;
        st.loaded = !!st.info;
      });
    },
    // 从 localStorage 恢复音量 / 播放模式偏好（默认 sequence / 0.8）
    restoreAudioPrefs: function() {
      var v = this.loadPref('music.volume', '0.8');
      var pv = parseFloat(v);
      if (!isNaN(pv)) {
        pv = Math.max(0, Math.min(1, pv));
        this.$store.commit('music/SET_VOLUME', pv);
        try { audioManager.setVolume(pv); } catch (e) {}
      }
      var m = this.loadPref('music.playMode', 'sequence');
      if (m === 'shuffle' || m === 'repeat-one' || m === 'sequence') {
        this.$store.commit('music/SET_PLAY_MODE', m);
      }
    },
    // localStorage 包装（隐私模式等异常吞掉）
    loadPref: function(key, def) {
      try {
        var v = localStorage.getItem(key);
        return v === null || v === undefined ? def : v;
      } catch (e) { return def; }
    },
    // 库切换：网易云与本地音乐分属两个页面，插件安装时网易云为主库
    switchLibrary: function(source) {
      if (source === this.librarySource) return;
      this._libSwitched = true;
      this.librarySource = source;
      this.searchQuery = '';
      this.closeNcmSuggest();
      if (source === 'ncm') {
        // 网易云未登录：每日推荐不可用，默认进热歌排行榜（无需登录）
        this.openNcmTab(this.ncmLoggedIn ? 'ncm-daily' : 'ncm-top');
      } else {
        this.activeTab = 'all';
      }
    },
    loadNcmPlaylists: function() {
      var vm = this;
      api.get('/netease-music/user/playlist').then(function(res) {
        var body = res.data || {};
        vm.ncmPlaylists = (body.playlist || []).map(function(p) {
          return {
            id: p.id,
            name: p.name,
            creator: (p.creator && p.creator.nickname) || '',
            // 保留封面，经插件图片中转，供歌单头展示
            coverUrl: p.coverImgUrl ? ('/api/netease-music/image?u=' + encodeURIComponent(p.coverImgUrl)) : ''
          };
        });
      }).catch(function() {});
    },
    openNcmTab: function(tab) {
      if (this.activeTab === tab && this.ncmSongs.length > 0 && !this.searchQuery.trim() && !this.ncmLastKeyword) return;
      var id = tab === 'ncm-top' ? this.ncmToplistId : parseInt(tab.substring(7), 10);
      var selected = this.ncmPlaylists.concat(this.ncmSearchResults).find(function(p) { return p.id === id; });
      // 搜索结果随后会清理，先保留选中歌单的作者与封面。
      this.ncmCollectionMeta = selected ? Object.assign({}, selected) : null;
      this.failedCollectionCover = '';
      this.activeTab = tab;
      this.searchQuery = '';
      this.ncmLastKeyword = '';
      this.ncmHasMore = false;
      this.ncmSearchError = '';
      this.ncmSearchType = 1;
      // 歌手 tab 保留搜索结果（标题/头像从中取），其余 tab 清空实体结果
      if (tab.indexOf('ncm-ar-') !== 0) this.ncmSearchResults = [];
      if (tab === 'ncm-daily') this.loadNcmDaily();
      else if (tab === 'ncm-top') this.loadNcmToplist();
      else if (tab === 'ncm-fav') this.loadNcmFavorites();
      else if (tab.indexOf('ncm-pl-') === 0) this.loadNcmPlaylistTracks(parseInt(tab.substring(7), 10));
      else if (tab.indexOf('ncm-ar-') === 0) this.loadNcmArtistTab(parseInt(tab.substring(7), 10));
    },
    // 歌手 tab：加载歌手热门 50 首进列表（复用 artist/home 接口）
    loadNcmArtistTab: function(id) {
      var vm = this;
      vm.ncmLoading = true;
      api.get('/netease-music/artist/home', { params: { id: id } }).then(function(res) {
        var body = res.data || {};
        if (body.code !== 200) throw new Error('code ' + body.code);
        vm.setNcmSongs(body.hotSongs || []);
        vm.ncmLoading = false;
      }).catch(function() {
        vm.ncmSongs = [];
        vm.ncmLoading = false;
        vm.showNcmMsg('歌手歌曲加载失败，请稍后重试', { type: 'error' });
      });
    },
    setNcmSongs: function(rawList) {
      var vm = this;
      var list = [];
      for (var i = 0; i < rawList.length; i++) {
        if (rawList[i] && rawList[i].id) list.push(vm.normalizeNcmSong(rawList[i]));
      }
      vm.ncmSongs = list;
      vm.fillNcmFavoriteState();
    },
    fillNcmFavoriteState: function() {
      var vm = this;
      var ids = vm.ncmSongs.map(function(s) { return s.ncmId; });
      var CHUNK = 200; // 分块批量查询，避免 URL 过长
      for (var i = 0; i < ids.length; i += CHUNK) {
        (function(chunk) {
          api.get('/netease-music/like/check', { params: { ids: chunk.join(',') } }).then(function(res) {
            var info = (res.data && res.data.checkInfo) || [];
            var map = {};
            for (var j = 0; j < info.length; j++) map[info[j].id] = info[j].liked;
            for (var k = 0; k < vm.ncmSongs.length; k++) {
              if (map[vm.ncmSongs[k].ncmId] !== undefined) vm.ncmSongs[k].isFavorite = !!map[vm.ncmSongs[k].ncmId];
            }
          }).catch(function() {});
        })(ids.slice(i, i + CHUNK));
      }
    },
    loadNcmDaily: function() {
      var vm = this;
      // 每日推荐是网易云个性化接口，未登录必然失败：直接提示并转热歌榜
      if (!vm.ncmLoggedIn) {
        vm.activeTab = 'ncm-top'; // 标题与内容保持一致（回退后不再显示「每日推荐」）
        vm.showNcmMsg('每日推荐需要登录网易云，已为你展示热歌排行榜', { type: 'info' });
        vm.loadNcmToplist();
        return;
      }
      vm.ncmLoading = true;
      api.get('/netease-music/recommend/songs').then(function(res) {
        var body = res.data || {};
        var songs = (body.data && body.data.dailySongs) || [];
        if (body.code === 200 && songs.length) {
          vm.setNcmSongs(songs);
          vm.ncmLoading = false;
        } else {
          // 未登录或无推荐：回退热歌榜并提示
          vm.showNcmMsg('未登录网易云，已为你展示热歌榜', { type: 'info' });
          vm.loadNcmToplist();
        }
      }).catch(function() {
        vm.showNcmMsg('未登录网易云，已为你展示热歌榜', { type: 'info' });
        vm.loadNcmToplist();
      });
    },
    loadNcmToplist: function() {
      var vm = this;
      vm.ncmLoading = true;
      api.get('/netease-music/playlist/track/all', { params: { id: vm.ncmToplistId, limit: 100 } }).then(function(res) {
        var body = res.data || {};
        vm.rememberNcmCollection(body, vm.ncmToplistId);
        vm.setNcmSongs(body.songs || (body.playlist && body.playlist.tracks) || []);
        vm.ncmLoading = false;
      }).catch(function() {
        vm.ncmSongs = [];
        vm.ncmLoading = false;
        vm.showNcmMsg('热歌榜加载失败，请检查网络后重试', { type: 'error' });
      });
    },
    // 网易云收藏：接口在后端已支持未登录（返回本机收藏镜像），前端不再拦截
    loadNcmFavorites: function() {
      var vm = this;
      vm.ncmLoading = true;
      api.get('/netease-music/like/list').then(function(res) {
        var body = res.data || {};
        var ids = (body.ids || []).slice(0, 500);
        if (!ids.length) {
          vm.ncmSongs = [];
          vm.ncmLoading = false;
          // 未登录且本机也没收藏过：给出可操作的提示（而不是一片空白）
          if (!vm.ncmLoggedIn) {
            vm.showNcmMsg('本机还没有收藏。未登录时点击歌曲的 ♡ 会保存在本机，登录后自动同步云端', { type: 'info' });
          }
          return;
        }
        return api.get('/netease-music/song/detail', { params: { ids: ids.join(',') } }).then(function(res2) {
          var d = res2.data || {};
          vm.setNcmSongs(d.songs || []);
          vm.ncmLoading = false;
          if (body.offline) {
            vm.showNcmMsg('当前显示的是本机收藏（登录网易云后可同步云端收藏）', { type: 'info' });
          }
        });
      }).catch(function() {
        vm.ncmSongs = [];
        vm.ncmLoading = false;
        vm.showNcmMsg('网易云收藏加载失败，请稍后重试', { type: 'error' });
      });
    },
    loadNcmPlaylistTracks: function(id) {
      var vm = this;
      vm.ncmLoading = true;
      api.get('/netease-music/playlist/track/all', { params: { id: id, limit: 200 } }).then(function(res) {
        var body = res.data || {};
        vm.rememberNcmCollection(body, id);
        vm.setNcmSongs(body.songs || (body.playlist && body.playlist.tracks) || []);
        vm.ncmLoading = false;
      }).catch(function() {
        vm.ncmSongs = [];
        vm.ncmLoading = false;
        vm.showNcmMsg('歌单加载失败，请稍后重试', { type: 'error' });
      });
    },
    // 最近搜索：记录 / 清除 / 点击回填
    recordSearchHistory: function(kw) {
      if (!kw) return;
      var list = this.searchHistory.filter(function(k) { return k !== kw; });
      list.unshift(kw);
      this.searchHistory = list.slice(0, 10);
      try { localStorage.setItem('ncm-search-history', JSON.stringify(this.searchHistory)); } catch (e) {}
    },
    clearSearchHistory: function() {
      this.searchHistory = [];
      try { localStorage.removeItem('ncm-search-history'); } catch (e) {}
    },
    pickSearchHistory: function(kw) {
      this.searchQuery = kw;
      this.onSearchEnter();
    },
    onSearchEnter: function() {
      if (!this.isNcmTab) return;
      var kw = this.searchQuery.trim();
      this.closeNcmSuggest();
      if (!kw) return;
      var vm = this;
      var type = this.ncmSearchType;
      vm.ncmLoading = true;
      vm.ncmLastKeyword = kw;
      vm.ncmSearchOffset = 0;
      vm.ncmSearchError = '';
      api.get('/netease-music/search', { params: { keywords: kw, type: type, limit: 50 } }).then(function(res) {
        var body = res.data || {};
        if (body.code !== 200) {
          // 网易云风控（-462 等）：所有搜索通道均被限制
          vm.ncmSongs = [];
          vm.ncmSearchResults = [];
          vm.ncmHasMore = false;
          vm.ncmLoading = false;
          vm.ncmSearchError = '搜索受限（网易云风控），请稍后重试' + (vm.ncmLoggedIn ? '' : '；登录网易云账号可显著降低拦截');
          vm.showNcmMsg('搜索受限（网易云风控），请稍后重试' + (vm.ncmLoggedIn ? '' : '；登录网易云可降低拦截'), { type: 'error' });
          return;
        }
        var result = body.result || {};
        if (type === 100) {
          // 歌手结果：id / name / alias / 头像 / 单曲数
          vm.ncmSongs = [];
          vm.ncmSearchResults = (result.artists || []).map(function(a) {
            return {
              id: a.id,
              name: a.name,
              alias: (a.alias || []).join(' / '),
              coverUrl: (a.picUrl || a.img1v1Url || '') ? ('/api/netease-music/image?u=' + encodeURIComponent(a.picUrl || a.img1v1Url)) : '',
              count: a.musicSize || 0
            };
          });
          vm.ncmHasMore = vm.ncmSearchResults.length > 0 && vm.ncmSearchResults.length < (result.artistCount || 0);
        } else if (type === 1000) {
          // 歌单结果：id / name / 封面 / 曲目数 / 创建者
          vm.ncmSongs = [];
          vm.ncmSearchResults = (result.playlists || []).map(function(p) {
            return {
              id: p.id,
              name: p.name,
              coverUrl: p.coverImgUrl ? ('/api/netease-music/image?u=' + encodeURIComponent(p.coverImgUrl)) : '',
              count: p.trackCount || 0,
              creator: (p.creator && p.creator.nickname) || ''
            };
          });
          vm.ncmHasMore = vm.ncmSearchResults.length > 0 && vm.ncmSearchResults.length < (result.playlistCount || 0);
        } else {
          // 单曲结果
          vm.ncmSearchResults = [];
          var songs = result.songs || [];
          vm.setNcmSongs(songs);
          vm.ncmHasMore = songs.length > 0 && songs.length < (result.songCount || 0);
        }
        vm.recordSearchHistory(kw); // 搜索成功后记入最近搜索
        vm.ncmSearchOffset = type === 1 ? (result.songs || []).length : vm.ncmSearchResults.length;
        vm.ncmLoading = false;
      }).catch(function(err) {
        // 后端 503（风控）/ 网络错误：空态区显示明确文案与重试入口
        var msg = (err && err.response && err.response.data && err.response.data.message) || '搜索失败，请检查网络后重试';
        vm.ncmSongs = [];
        vm.ncmSearchResults = [];
        vm.ncmHasMore = false;
        vm.ncmLoading = false;
        vm.ncmSearchError = msg;
        vm.showNcmMsg(msg, { type: 'error' });
      });
    },
    // 切换搜索分类（单曲/歌手/歌单）：已有关键词时立即按新分类重新搜索
    setNcmSearchType: function(type) {
      if (this.ncmSearchType === type) return;
      this.ncmSearchType = type;
      if (!this.searchQuery.trim() && this.ncmLastKeyword) this.searchQuery = this.ncmLastKeyword;
      if (this.searchQuery.trim()) this.onSearchEnter();
    },
    // 搜索结果追加翻页（单曲追加歌曲列表，歌手/歌单追加实体列表，均按 id 去重）
    loadNcmMore: function() {
      if (!this.ncmHasMore || this.ncmLoadingMore || !this.ncmLastKeyword) return;
      var vm = this;
      var type = this.ncmSearchType;
      vm.ncmLoadingMore = true;
      api.get('/netease-music/search', { params: { keywords: vm.ncmLastKeyword, type: type, limit: 50, offset: vm.ncmSearchOffset } }).then(function(res) {
        var body = res.data || {};
        var result = body.result || {};
        if (body.code === 200 && type === 100) {
          var added = 0;
          (result.artists || []).forEach(function(a) {
            if (!a.id) return;
            var dup = vm.ncmSearchResults.some(function(x) { return x.id === a.id; });
            if (dup) return;
            vm.ncmSearchResults.push({
              id: a.id,
              name: a.name,
              alias: (a.alias || []).join(' / '),
              coverUrl: (a.picUrl || a.img1v1Url || '') ? ('/api/netease-music/image?u=' + encodeURIComponent(a.picUrl || a.img1v1Url)) : '',
              count: a.musicSize || 0
            });
            added++;
          });
          vm.ncmSearchOffset += (result.artists || []).length;
          vm.ncmHasMore = added > 0 && vm.ncmSearchOffset < (result.artistCount || 0);
        } else if (body.code === 200 && type === 1000) {
          var addedPl = 0;
          (result.playlists || []).forEach(function(p) {
            if (!p.id) return;
            var dup = vm.ncmSearchResults.some(function(x) { return x.id === p.id; });
            if (dup) return;
            vm.ncmSearchResults.push({
              id: p.id,
              name: p.name,
              coverUrl: p.coverImgUrl ? ('/api/netease-music/image?u=' + encodeURIComponent(p.coverImgUrl)) : '',
              count: p.trackCount || 0,
              creator: (p.creator && p.creator.nickname) || ''
            });
            addedPl++;
          });
          vm.ncmSearchOffset += (result.playlists || []).length;
          vm.ncmHasMore = addedPl > 0 && vm.ncmSearchOffset < (result.playlistCount || 0);
        } else if (body.code === 200) {
          var songs = result.songs || [];
          for (var i = 0; i < songs.length; i++) {
            if (!songs[i] || !songs[i].id) continue;
            var nid = 'ncm-' + songs[i].id;
            var dupSong = vm.ncmSongs.some(function(s) { return s.id === nid; });
            if (!dupSong) vm.ncmSongs.push(vm.normalizeNcmSong(songs[i]));
          }
          vm.ncmSearchOffset += songs.length;
          vm.ncmHasMore = songs.length > 0 && vm.ncmSearchOffset < (result.songCount || 0);
          vm.fillNcmFavoriteState();
        }
        vm.ncmLoadingMore = false;
      }).catch(function(err) {
        // 追加翻页失败：列表保留已加载内容，仅提示（重试即再次点「加载更多」）
        var msg = (err && err.response && err.response.data && err.response.data.message) || '加载更多失败，请稍后重试';
        vm.ncmLoadingMore = false;
        vm.showNcmMsg(msg, { type: 'error' });
      });
    },
    /* --- 搜索联想（仅网易云 tab，400ms 防抖，关键词列表形态） --- */
    onNcmInput: function() {
      var vm = this;
      if (vm._ncmSuggestTimer) { clearTimeout(vm._ncmSuggestTimer); vm._ncmSuggestTimer = null; }
      var kw = vm.searchQuery.trim();
      if (!vm.isNcmTab || !kw) { vm.closeNcmSuggest(); return; }
      vm._ncmSuggestTimer = setTimeout(function() {
        vm._ncmSuggestTimer = null;
        api.get('/netease-music/search/suggest', { params: { keywords: kw } }).then(function(res) {
          var body = res.data || {};
          var allMatch = (body.result && body.result.allMatch) || [];
          var items = [];
          for (var i = 0; i < allMatch.length && items.length < 8; i++) {
            if (allMatch[i] && allMatch[i].keyword) items.push({ name: allMatch[i].keyword, meta: '' });
          }
          vm.ncmSuggest = items;
          vm.ncmSuggestShow = items.length > 0;
        }).catch(function() { vm.closeNcmSuggest(); });
      }, 400);
    },
    onNcmFocus: function() {
      if (this.isNcmTab && this.ncmSuggest.length) this.ncmSuggestShow = true;
    },
    onNcmBlur: function() {
      // 延迟关闭，避免与下拉点击冲突（mousedown.prevent 已兜底）
      var vm = this;
      setTimeout(function() { vm.ncmSuggestShow = false; }, 200);
    },
    pickNcmSuggest: function(sg) {
      this.searchQuery = sg.name;
      this.closeNcmSuggest();
      this.onSearchEnter();
    },
    closeNcmSuggest: function() {
      this.ncmSuggestShow = false;
    },
    // 音质切换：写入 store，下一次换流请求生效
    onNcmQualityChange: function(e) {
      var val = e.target.value || '';
      this.$store.commit('music/SET_NCM_QUALITY', val);
      var label = val === '' ? '跟随服务器' : e.target.options[e.target.selectedIndex].text;
      this.showNcmMsg('音质已切换为「' + label + '」，下一首生效', { type: 'info' });
    },
    playNcmAll: function() {
      if (this.ncmSongs.length === 0) return;
      this.playSong(this.ncmSongs[0]);
    },
    // 统一消息提示：走全局 Vuex toast（App.vue 渲染），type: info/success/error/warning
    showNcmMsg: function(message, opts) {
      var t = (opts && typeof opts === 'object') ? (opts.type || 'info') : (opts || 'info');
      this.$store.commit('toast/SHOW_TOAST', { message: message || '', type: t });
    },
    // 登录弹窗内切换登录方式；切回扫码时若二维码缺失/过期则重新生成
    switchNcmLoginMode: function(m) {
      this.ncmLoginMode = m;
      this.ncmLoginError = '';
      if (m === 'qr' && (!this.ncmQr || this.ncmQrExpired)) this.startQrLogin();
    },
    // 发送短信验证码（60s 倒计时）
    sendNcmCaptcha: function() {
      var vm = this;
      var phone = vm.ncmLoginForm.phone.trim();
      if (!phone) {
        vm.showNcmMsg('请先输入手机号', { type: 'info' });
        return;
      }
      if (vm.ncmCaptchaCountdown > 0) return;
      vm.ncmLoginError = '';
      api.post('/netease-music/login/captcha/send', { phone: phone, countrycode: vm.ncmLoginForm.countrycode }).then(function() {
        vm.ncmLoginError = '';
        vm.showNcmMsg('验证码请求已提交，若 1 分钟未收到请改用扫码登录', { type: 'success' });
        vm.ncmCaptchaCountdown = 60;
        if (vm._ncmCaptchaTimer) { clearInterval(vm._ncmCaptchaTimer); vm._ncmCaptchaTimer = null; }
        vm._ncmCaptchaTimer = setInterval(function() {
          vm.ncmCaptchaCountdown--;
          if (vm.ncmCaptchaCountdown <= 0 && vm._ncmCaptchaTimer) {
            clearInterval(vm._ncmCaptchaTimer);
            vm._ncmCaptchaTimer = null;
          }
        }, 1000);
      }).catch(function(err) {
        // 服务端已给出中文原因（如「发送验证码间隔过短」），优先透传
        var msg = (err && err.response && err.response.data && err.response.data.message) || '验证码发送失败，请稍后重试';
        vm.ncmLoginError = msg;
        vm.showNcmMsg(msg, { type: 'error' });
      });
    },
    // 手机号登录（密码 / 验证码由当前 tab 决定）
    submitNcmLogin: function() {
      var vm = this;
      var f = vm.ncmLoginForm;
      if (vm.ncmLoginLoading) return;
      if (!f.phone.trim()) {
        vm.showNcmMsg('请先输入手机号', { type: 'info' });
        return;
      }
      var payload = { phone: f.phone.trim(), countrycode: f.countrycode };
      if (vm.ncmLoginMode === 'captcha') {
        if (!f.captcha.trim()) {
          vm.showNcmMsg('请输入短信验证码', { type: 'info' });
          return;
        }
        payload.captcha = f.captcha.trim();
      } else {
        if (!f.password) {
          vm.showNcmMsg('请输入密码', { type: 'info' });
          return;
        }
        payload.password = f.password;
      }
      vm.ncmLoginLoading = true;
      vm.ncmLoginError = '';
      api.post('/netease-music/login/cellphone', payload).then(function(res) {
        vm.ncmLoginLoading = false;
        var d = res.data || {};
        if (d.code === 200) {
          vm.ncmLoginError = '';
          vm.ncmLoggedIn = true;
          vm.ncmProfile = d.profile || vm.ncmProfile;
          vm.closeNcmLogin();
          vm.ncmLoginForm.password = '';
          vm.ncmLoginForm.captcha = '';
          vm.loadNcmPlaylists();
          // 登录成功回到网易云主库并刷新每日推荐
          if (vm.librarySource === 'ncm') vm.openNcmTab('ncm-daily');
          else vm.switchLibrary('ncm');
          vm.showNcmMsg('网易云音乐登录成功', { type: 'success' });
        } else {
          vm.ncmLoginError = d.message || '登录失败，请检查账号信息';
          vm.showNcmMsg(d.message || '登录失败，请检查账号信息', { type: 'error' });
        }
      }).catch(function(err) {
        vm.ncmLoginLoading = false;
        var msg = (err && err.response && err.response.data && err.response.data.message) || '登录失败，请检查账号信息';
        vm.ncmLoginError = msg;
        vm.showNcmMsg(msg, { type: 'error' });
      });
    },
    startQrLogin: function() {
      var vm = this;
      vm.showNcmLogin = true;
      vm.ncmQrExpired = false;
      vm.ncmQrScanned = false;
      vm.ncmQr = null;
      vm.ncmQrLoading = true;
      vm.ncmLoginError = '';
      vm.stopQrPolling();
      api.post('/netease-music/login/qr/create').then(function(res) {
        var d = res.data || {};
        if (d.code === 200 && d.rows && d.unikey) {
          vm.ncmQr = d;
          vm.ncmQrLoading = false;
          vm.startQrPolling(d.unikey);
        } else {
          vm.ncmQrLoading = false;
          vm.ncmQrExpired = true;
          vm.ncmLoginError = (d && d.message) || '二维码生成失败，请重试';
        }
      }).catch(function(err) {
        vm.ncmQrLoading = false;
        vm.ncmQrExpired = true;
        var msg = (err && err.response && err.response.data && err.response.data.message) || '二维码生成失败，请检查网络后重试';
        vm.ncmLoginError = msg;
      });
    },
    // 轮询扫码状态：连续失败 3 次即停止并告知原因。
    // 此前 catch 里空实现，登录接口挂了的情况下前端会每 2.5s 静默重试、一直转圈，
    // 用户完全不知道发生了什么（「什么方法都登不上去」的观感来源之一）。
    startQrPolling: function(key) {
      var vm = this;
      vm.stopQrPolling();
      vm._ncmQrFails = 0;
      var tick = function() {
        api.get('/netease-music/login/qr/check', { params: { key: key } }).then(function(res) {
          vm._ncmQrFails = 0;
          var code = res.data && res.data.code;
          if (code === 803) {
            vm.stopQrPolling();
            vm.ncmLoggedIn = true;
            vm.ncmProfile = (res.data && res.data.profile) || vm.ncmProfile;
            vm.showNcmLogin = false;
            vm.loadNcmPlaylists();
            vm.openNcmTab('ncm-daily');
            vm.showNcmMsg('网易云音乐登录成功', { type: 'success' });
          } else if (code === 800) {
            vm.stopQrPolling();
            vm.ncmQrExpired = true;
          } else if (code === 802) {
            vm.ncmQrScanned = true; // 已扫码待确认，绿色提示
          }
          // 801 等待扫码：继续轮询
        }).catch(function(err) {
          vm._ncmQrFails = (vm._ncmQrFails || 0) + 1;
          if (vm._ncmQrFails >= 3) {
            vm.stopQrPolling();
            var msg = (err && err.response && err.response.data && err.response.data.message) || '登录服务暂时不可用，请稍后重试';
            vm.ncmLoginError = msg;
            vm.ncmQrExpired = true;
            vm.showNcmMsg(msg, { type: 'error' });
          }
        });
      };
      tick(); // 立即查一次，避免首屏 2.5s 空窗
      vm._ncmQrTimer = setInterval(tick, 2500);
    },
    stopQrPolling: function() {
      if (this._ncmQrTimer) { clearInterval(this._ncmQrTimer); this._ncmQrTimer = null; }
    },
    closeNcmLogin: function() {
      this.showNcmLogin = false;
      this.stopQrPolling();
    },
    // ── 账号面板 ──
    openNcmAccount: function() {
      this.ncmLogoutArmed = false;
      this.showNcmAccount = true;
    },
    closeNcmAccount: function() {
      this.showNcmAccount = false;
      this.ncmLogoutArmed = false;
      if (this._ncmArmTimer) { clearTimeout(this._ncmArmTimer); this._ncmArmTimer = null; }
    },
    // 退出登录两段式：第一次点只是「上膛」，4 秒内再点一次才真的退出。
    // 账号是人最容易顺手点的地方，单点直退太容易误伤。
    onNcmLogoutClick: function() {
      var vm = this;
      if (vm.ncmLogoutLoading) return;
      if (!vm.ncmLogoutArmed) {
        vm.ncmLogoutArmed = true;
        if (vm._ncmArmTimer) clearTimeout(vm._ncmArmTimer);
        vm._ncmArmTimer = setTimeout(function() {
          vm.ncmLogoutArmed = false;
          vm._ncmArmTimer = null;
        }, 4000);
        return;
      }
      if (vm._ncmArmTimer) { clearTimeout(vm._ncmArmTimer); vm._ncmArmTimer = null; }
      vm.ncmLogoutArmed = false;
      vm.ncmLogout();
    },
    ncmLogout: function() {
      var vm = this;
      if (vm.ncmLogoutLoading) return;
      vm.ncmLogoutLoading = true;
      api.post('/netease-music/logout').then(function() {
        vm.ncmLoggedIn = false;
        vm.ncmProfile = null;
        vm.ncmPlaylists = [];
        vm.showNcmAccount = false;
        vm.showNcmLogin = false;
        if (vm.isNcmTab) vm.activeTab = 'all';
        vm.showNcmMsg('已退出网易云登录', { type: 'info' });
      }).catch(function(err) {
        // 此前 catch 是空实现 —— 退登失败时界面毫无反应，用户只能反复点
        var msg = (err && err.response && err.response.data && err.response.data.message) || '退出登录失败，请稍后重试';
        vm.showNcmMsg(msg, { type: 'error' });
      }).finally(function() {
        vm.ncmLogoutLoading = false;
      });
    }
  }
};
</script>

<style scoped>
.music-page {
  height: 100%;
  overflow: hidden;
  position: relative;
  background: var(--bg-color);
  min-height: 0;
  color: var(--text-primary);
  font-size: 15px;
  line-height: 24px;
  letter-spacing: 0;
}

.music-list-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
  z-index: 1;
}
/* 标题与「资源仓库」同规格：26px / 700 / 32 行高，起点与返回键右侧留白一致 */
.music-list-page >>> .anb-title { font-size: 26px; line-height: 32px; font-weight: 700; margin-left: 8px; }

/* ========== List Layout: Sidebar + Content ========== */
.library-backdrop { display: none; position: absolute; top: 0; right: 0; bottom: 0; left: 0; z-index: 8; border: 0; background: rgba(8, 15, 28, 0.3); }
.music-page button:focus, .music-page select:focus, .music-page [tabindex='0']:focus { outline: 2px solid var(--ci-link-text); outline-offset: -2px; }
.music-page input:focus { outline: 2px solid var(--ci-link-text); outline-offset: -2px; }
.list-layout {
  flex: 1;
  display: flex;
  min-height: 0;
  overflow: hidden;
  position: relative;
  margin: 0 16px 16px;
  border: 1px solid var(--ci-divider);
  border-radius: var(--ci-radius-panel, 28px);
  background: var(--card-bg);
}

/* mini-player 显示时整体避让底部播放栏：侧边栏「新建歌单」按钮与列表尾部不再被遮
   （浮动栏包含底部间距，原生状态栏不另占空间） */
.list-layout.with-mini-player {
  padding-bottom: 80px;
}

.list-sidebar {
  width: 224px;
  min-width: 224px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--ci-sidebar-bg);
  border-right: 1px solid var(--ci-divider);
  overflow: hidden; /* 滚动收敛到 sidebar-nav，新建歌单按钮常驻底部 */
  -webkit-app-region: no-drag;
}

.sidebar-nav {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
}

/* 插件未安装时切换器不渲染，侧栏首项自行避让浮动返回键（与切换器版本首项同高） */
.list-sidebar.no-ncm .sidebar-nav { padding-top: 68px; }

/* 库切换器（iPadOS 分段控件风格）：网易云为主库 / 本地音乐 */
.library-switch {
  position: relative;
  display: flex;
  align-items: stretch;
  box-sizing: border-box;
  /* 与返回键同高同排：44px 一体化分段控件，内部滑块做位移动画 */
  height: 44px;
  margin: 0 0 12px 39px;
  padding: 2px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--ci-glass-border);
  background: rgba(120, 120, 128, 0.16);
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.08);
  -webkit-backdrop-filter: blur(var(--ci-glass-blur));
  backdrop-filter: blur(var(--ci-glass-blur));
}
.library-switch-thumb {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 2px;
  width: calc(50% - 2px);
  border-radius: var(--radius-pill);
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18), 0 0 0 0.5px rgba(0, 0, 0, 0.04);
  transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
  pointer-events: none;
}
.library-switch[data-active="local"] .library-switch-thumb {
  transform: translateX(100%);
}
.library-switch > * + * {
  margin-left: 2px;
}

.library-switch-btn {
  position: relative;
  z-index: 1;
  flex: 1 1 0;
  min-width: 0;
  box-sizing: border-box;
  height: 40px;
  min-height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 6px;
  border: 0;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--ci-secondary-text);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  -webkit-user-select: none;
  user-select: none;
  transition: color var(--duration-fast) var(--ease-standard);
}

.library-switch-btn span { display: inline; white-space: nowrap; }

.library-switch-btn i { font-size: 15px; margin-right: 5px; }
.library-switch-btn:active { opacity: 0.7; }

.library-switch-btn.active {
  color: var(--text-primary);
}

[data-theme='dark'] .library-switch-thumb {
  background: rgba(255, 255, 255, 0.18);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.32);
}
[data-theme='dark'] .library-switch-btn.active {
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
}

.library-switch-btn:not(.active):hover { color: var(--text-primary); }

.sidebar-item {
  display: flex;
  align-items: center;
  padding: 10px 12px;
  min-height: 48px;
  border-radius: var(--ci-radius-row, 12px);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard);
  color: var(--ci-secondary-text);
  font-size: 15px;
  font-weight: var(--font-weight-medium);
  -webkit-user-select: none;  user-select: none;  width: 100%;  box-sizing: border-box;  border: 0;  background: transparent;  text-align: left;  line-height: 24px;  margin-bottom: 4px;
}

.sidebar-item > * + * {
  margin-left: 10px;
}

.sidebar-item i {
  font-size: 15px;
  width: 18px;
  text-align: center;
  flex-shrink: 0;
}

.sidebar-item-name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sidebar-item:hover {
  background: var(--primary-lighter);
  color: var(--text-primary);
}

.sidebar-item.active {
  background: var(--ci-sidebar-selected);
  color: var(--ci-link-text);
  font-weight: var(--font-weight-semibold);
}

/* 侧栏项右侧的「需登录」小锁标（如未登录网易云时的每日推荐） */
.sidebar-item-lock {
  margin-left: auto;
  font-size: 11px;
  width: auto;
  color: var(--ci-secondary-text);
  opacity: 1;
}

.sidebar-divider {
  height: 0.5px;
  background: var(--ci-divider);
  margin: 8px 14px;
}

.sidebar-label {
  font-size: 13px;
  font-weight: var(--font-weight-semibold);
  color: var(--ci-secondary-text);
  text-transform: uppercase;
  letter-spacing: 0;
  padding: 12px 12px 8px;
}

/* 网易云未登录引导提示（侧栏底部小字） */
.ncm-guest-tip {
  margin: 12px 0 4px;
  padding: 12px;
  font-size: 13px;
  line-height: 20px;
  color: var(--ci-secondary-text);
  background: var(--card-bg);
  border-radius: var(--ci-radius-row, 12px);
}

.sidebar-empty {
  font-size: 13px;
  color: var(--ci-secondary-text);
  padding: 8px 14px;
  text-align: center;
}

.sidebar-create-btn {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 8px 12px 12px;
  padding: 10px 16px;
  min-height: 44px;
  border-radius: var(--ci-radius-control, 999px);
  border: 0.5px solid var(--ci-divider);
  background: var(--card-bg);
  color: var(--ci-link-text);
  font-size: 15px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard);
}

.sidebar-create-btn > * + * {
  margin-left: 8px;
}

.sidebar-create-btn:hover {
  background: var(--primary-lighter);
  color: var(--ci-link-text);
  border-color: var(--primary-color);
}

.sidebar-create-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.sidebar-create-btn i {
  font-size: 13px;
}

/* 最近搜索（网易云 tab）：空输入框时显示历史关键词 chips */
.ncm-history { padding: 0 0 8px; }
.ncm-history-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  color: var(--ci-secondary-text);
  padding: 0 4px;
}
.ncm-history-clear {
  display: flex;
  align-items: center;
  border: none;
  background: none;
  color: var(--ci-secondary-text);
  font-size: 13px;
  padding: 2px 6px;
  border-radius: var(--ci-radius-row, 12px);
  cursor: pointer;
  transition: color var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard);
  min-height: 44px;
  min-width: 44px;
}
.ncm-history-clear > * + * {
  margin-left: 4px;
}
.ncm-history-clear:hover { color: var(--accent-music); background: rgba(224, 80, 110, 0.08); }
.ncm-history-clear:active { transform: scale(0.94); opacity: 0.7; }
.ncm-history-chips { display: flex; flex-wrap: wrap; }
.ncm-history-chips > * {
  margin-right: 6px;
  margin-bottom: 6px;
}
.ncm-history-chip {
  border: 0.5px solid var(--ci-divider);
  background: none;
  color: var(--ci-secondary-text);
  font-size: 15px;
  padding: 5px 12px;
  border-radius: var(--ci-radius-control, 999px);
  cursor: pointer;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard);
  min-height: 44px;
}
.ncm-history-chip:hover { background: var(--primary-lighter); color: var(--ci-link-text); border-color: var(--primary-color); }
.ncm-history-chip:active { transform: scale(0.94); opacity: 0.7; }

.sidebar-import-btn {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0 12px 12px;
  padding: 10px 16px;
  min-height: 44px;
  border-radius: var(--ci-radius-row, 12px);
  border: 0.5px solid var(--ci-divider);
  background: none;
  color: var(--ci-secondary-text);
  font-size: 15px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard);
}

.sidebar-import-btn > * + * {
  margin-left: 8px;
}

.sidebar-import-btn:hover {
  background: var(--primary-lighter);
  color: var(--ci-link-text);
  border-color: var(--primary-color);
}

.sidebar-import-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.sidebar-import-btn i {
  font-size: 13px;
}

.modal-hint {
  margin: 0 0 12px;
  font-size: 15px;
  color: var(--ci-secondary-text);
  line-height: 1.5;
}

/* ========== List Content ========== */
.list-content {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 0 0 16px;
  contain: layout style;
  background: var(--card-bg);
}

.list-search {
  padding: 6px 20px 6px;
  position: sticky;
  top: 0;
  z-index: 3;
  background: var(--card-bg);
}

/* 搜索框超宽屏不无限拉伸 */
.list-search .search-box {
  max-width: none;
}

.search-box {
  position: relative;
  display: flex;
  align-items: center;
  background: var(--ci-glass-fill);
  border: 1px solid var(--ci-glass-border);
  box-sizing: border-box;
  border-radius: var(--ci-radius-control, 999px);
  padding: 0 4px 0 16px;
  min-height: 44px;
  height: 44px;
  box-shadow: var(--ci-glass-shadow);
  -webkit-backdrop-filter: blur(var(--ci-glass-blur));
  backdrop-filter: blur(var(--ci-glass-blur));
  transition: border-color var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard);
}

.search-box > * + * {
  margin-left: 10px;
}

/* 聚焦不再把搜索框描边换成链接蓝（全站无焦点框，见 client/src/styles/_no-focus-ring.scss） */

.search-box i { color: var(--ci-secondary-text); font-size: 15px; }

.search-box input {
  flex: 1;
  background: none;
  border: none;
  color: var(--text-primary);
  font-size: 15px;
  outline: none;
  min-width: 0;
  min-height: 44px;
  padding: 0;
  line-height: 24px;
}

.search-box input::placeholder { color: var(--ci-secondary-text); }

.search-clear {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: transparent;
  border: none;
  color: var(--ci-secondary-text);
  font-size: 13px;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
  flex-shrink: 0;
}

.search-clear:hover { background: var(--ci-secondary-text); color: var(--bg-color); }
.search-clear:active { transform: scale(0.94); opacity: 0.7; }

/* ========== Playlist Header ========== */
.library-heading { display: flex; align-items: baseline; justify-content: space-between; padding: 8px 24px 16px; }
.library-heading h2 { margin: 0; color: var(--text-primary); font-size: 24px; line-height: 32px; font-weight: 600; }
.library-heading span { margin-left: 12px; font-size: 13px; color: var(--ci-secondary-text); white-space: nowrap; }
.collection-header { box-sizing: border-box; display: grid; grid-template-columns: 112px minmax(0, 1fr); grid-column-gap: 22px; align-items: center; min-height: 136px; margin: 0 24px; padding: 6px 0 8px; border-bottom: 1px solid var(--ci-divider); }
.collection-cover { grid-column: 1; grid-row: 1 / 3; position: relative; display: flex; align-items: center; justify-content: center; width: 112px; height: 112px; overflow: hidden; border-radius: calc(var(--ci-radius-group) - 2px); background: var(--ci-sidebar-bg); box-shadow: 0 5px 18px rgba(25, 35, 50, .13); }
.collection-cover-images { position: absolute; top: 0; right: 0; bottom: 0; left: 0; display: flex; flex-wrap: wrap; align-content: flex-start; }
.collection-cover-image { display: block; width: 100%; height: 100%; object-fit: cover; opacity: 0; }
.collection-cover-image.is-loaded { opacity: 1; }
.collection-cover-images.cover-mosaic > img { width: 50%; height: 50%; }
.collection-cover-images.cover-mosaic > img:first-child:nth-last-child(2), .collection-cover-images.cover-mosaic > img:first-child:nth-last-child(2) ~ img { height: 100%; }
.collection-cover-images.cover-mosaic > img:first-child:nth-last-child(3) { width: 100%; }
.collection-cover-fallback { box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; height: 100%; padding: 8px; color: var(--ci-secondary-text); }
.collection-cover-fallback i { margin-bottom: 6px; font-size: 26px; }
.collection-cover-fallback span { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; max-width: 100%; overflow: hidden; word-break: break-word; text-align: center; font-size: 12px; line-height: 16px; }
.collection-kind { color: var(--ci-secondary-text); font-size: 12px; line-height: 16px; }
.collection-info { grid-column: 2; grid-row: 1; align-self: end; min-width: 0; }
.collection-title { overflow: hidden; margin: 2px 0 0; color: var(--text-primary); font-size: 24px; line-height: 28px; font-weight: 650; text-overflow: ellipsis; white-space: nowrap; letter-spacing: -.5px; }
.collection-meta { display: flex; flex-wrap: wrap; margin-top: 2px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.collection-meta > * + * { margin-left: 8px; }
.collection-meta > * + *::before { content: '·'; margin-right: 8px; }
.collection-author { color: var(--ci-link-text); }
.collection-description { max-width: 54ch; overflow: hidden; margin: 2px 0 0; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; text-overflow: ellipsis; white-space: nowrap; }
.collection-actions { grid-column: 2; grid-row: 2; align-self: start; display: flex; align-items: center; flex-wrap: wrap; min-width: 0; margin-top: 4px; }
.collection-actions > * + * { margin-left: 5px; }
.collection-actions .collection-play { min-height: 44px; padding: 7px 15px; border: 0; background: var(--ci-action-fill); color: #fff; }
.collection-actions .collection-play:hover { background: var(--ci-action-fill); color: #fff; filter: brightness(.94); }
.collection-play:disabled { opacity: .45; }
.collection-secondary { display: flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; padding: 6px 9px; border: 0; border-radius: var(--ci-radius-control, 999px); background: transparent; color: var(--ci-secondary-text); font-size: 13px; cursor: pointer; }
.collection-secondary > * + * { margin-left: 5px; }
.collection-secondary:hover { background: var(--ci-sidebar-selected); color: var(--ci-link-text); }
.track-toolbar { box-sizing: border-box; display: flex; align-items: center; min-height: 44px; margin: 2px 24px 0; padding: 0 4px; color: var(--ci-secondary-text); font-size: 12px; line-height: 18px; }
.track-toolbar-title { color: var(--text-primary); font-size: 14px; font-weight: 600; }
.track-toolbar-hint { margin-left: 10px; }
.track-toolbar .ncm-quality-select { margin-left: auto; }
.ncm-quality-select { margin-left: auto; }

.playlist-header > * + * {
  margin-top: 16px;
}

.playlist-header-info {
  flex: 1;
  min-width: 0;
}

.playlist-header-name {
  font-size: 24px;
  font-weight: var(--font-weight-bold);
  color: var(--text-primary);
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 32px;
}

.playlist-header-desc {
  font-size: 13px;
  color: var(--ci-secondary-text);
  margin: 4px 0 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.playlist-header-actions {
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  max-width: 100%;
  margin-top: 4px;
}

.playlist-header-actions > * {
  margin-right: 8px;
  margin-bottom: 8px;
}

.playlist-action-btn {
  display: flex;
  align-items: center;
  padding: 8px 14px;
  min-height: 44px;
  border-radius: var(--ci-radius-control, 999px);
  border: 0.5px solid var(--ci-divider);
  background: var(--ci-sidebar-bg);
  color: var(--ci-secondary-text);
  font-size: 14px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
}

.playlist-action-btn > * + * {
  margin-left: 5px;
}

.playlist-action-btn:disabled {
  opacity: 0.55;
  cursor: default;
  transform: none;
}

.playlist-action-btn:hover {
  background: var(--primary-lighter);
  color: var(--ci-link-text);
  border-color: var(--primary-color);
}

.playlist-action-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.playlist-action-btn i {
  font-size: 13px;
}

.playlist-action-btn-danger:hover {
  background: rgba(var(--danger-rgb), 0.08);
  color: var(--danger-color);
  border-color: var(--danger-color);
}

[data-theme='dark'] .playlist-action-btn-danger:hover {
  background: rgba(var(--danger-rgb), 0.15);
  color: var(--danger-color);
}

/* ========== Song List ========== */
.list-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 80px 20px;
  color: var(--ci-secondary-text);
  font-size: 15px;
}
.list-loading > * + * {
  margin-top: 16px;
}

.loading-spinner {
  width: 28px;
  height: 28px;
  border: 2px solid var(--border-color);
  border-top-color: var(--primary-color);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.song-list {
  padding: 0 20px 18px;
}

.song-row {
  display: flex;
  align-items: center;
  padding: 8px 8px;
  border-radius: var(--ci-radius-row, 12px);
  cursor: pointer;
  transition: background var(--duration-normal) var(--ease-standard);
  contain: layout style;
  min-height: 68px;
  box-sizing: border-box;
}

.song-row > * + * {
  margin-left: 10px;
}

.song-row + .song-row { border-top: 1px solid var(--ci-divider); border-radius: 0; }
.song-row:first-child { border-radius: var(--ci-radius-row, 12px) var(--ci-radius-row, 12px) 0 0; }
.song-row:last-child { border-radius: 0 0 var(--ci-radius-row, 12px) var(--ci-radius-row, 12px); }
.song-row-number { display: flex; align-items: center; justify-content: center; flex: 0 0 24px; min-width: 24px; color: var(--ci-secondary-text); font-size: 12px; font-variant-numeric: tabular-nums; }
.song-row-number.top-ranked { color: var(--ci-link-text); font-size: 14px; font-weight: 650; }

.song-row:hover {
  background: var(--primary-lighter);
}

.song-row:active {
  background: var(--primary-light);
}

.song-row.active {
  background: var(--ci-sidebar-selected);
}

.song-row-cover {
  position: relative;
  width: 52px;
  height: 52px;
  border-radius: var(--ci-radius-row, 12px);
  overflow: hidden;
  flex-shrink: 0;
  box-shadow: var(--shadow-sm);
}

.song-row-cover img {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  opacity: 0;
}

.song-row-cover img.is-loaded { opacity: 1; }

.cover-fallback-sm {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgba(255, 255, 255, 0.7);
  font-size: 22px;
}

.cover-playing-sm {
  position: absolute;
  top: 0; right: 0; bottom: 0; left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
  border-radius: inherit;
}

.cover-playing-sm > * + * {
  margin-left: 2px;
}

.song-row-info {
  flex: 1;
  min-width: 0;
}

.song-row-title {
  font-size: 16px;
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 24px;
}

.song-row.active .song-row-title {
  color: var(--ci-link-text);
}

.song-row-artist {
  font-size: 13px;
  color: var(--ci-secondary-text);
  margin-top: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 20px;
}

.song-row-format {
  font-size: 13px;
  font-weight: var(--font-weight-semibold);
  color: var(--ci-secondary-text);
  background: var(--primary-lighter);
  border-radius: var(--ci-radius-row, 12px);
  padding: 2px 6px;
  text-transform: uppercase;
  letter-spacing: 0;
  flex-shrink: 0;
}

.song-row-fav {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: var(--ci-radius-row, 12px);
  border: none;
  background: none;
  color: var(--ci-secondary-text);
  font-size: 15px;
  cursor: pointer;
  transition: color var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
  flex-shrink: 0;
}

.song-row-fav:hover {
  background: var(--primary-lighter);
  transform: scale(1.1);
}

.song-row-fav:active {
  transform: scale(0.94);
  opacity: 0.7;
}

/* 收藏成功的一次心跳：红心/星星轻弹一下，不靠弹窗打断听歌 */
.song-row-fav i.fav-pop {
  animation: fav-heart-pop var(--duration-normal, 240ms) var(--ease-spring, ease-out);
}
@keyframes fav-heart-pop {
  0% { transform: scale(.6); }
  55% { transform: scale(1.35); }
  100% { transform: scale(1); }
}
@media (prefers-reduced-motion: reduce) { .song-row-fav i.fav-pop { animation: none; } }

.song-row-more {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: var(--ci-radius-row, 12px);
  border: none;
  background: none;
  color: var(--ci-secondary-text);
  font-size: 15px;
  cursor: pointer;
  transition: color var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
  flex-shrink: 0;
}

.song-row-more:hover {
  background: var(--primary-lighter);
  color: var(--ci-link-text);
}

.song-row-more:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.song-row-remove {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: var(--ci-radius-row, 12px);
  border: none;
  background: none;
  color: var(--ci-secondary-text);
  font-size: 13px;
  cursor: pointer;
  transition: color var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
  flex-shrink: 0;
}

.song-row-remove:hover {
  background: rgba(var(--danger-rgb), 0.08);
  color: var(--danger-color);
}

.song-row-remove:active {
  transform: scale(0.94);
  opacity: 0.7;
}

[data-theme='dark'] .song-row-remove:hover {
  background: rgba(var(--danger-rgb), 0.15);
  color: var(--danger-color);
}

.eq-bar {
  width: 3px;
  height: 12px;
  background: var(--ci-action-fill);
  border-radius: var(--ci-radius-row, 12px);
  transform-origin: center bottom;
  /* 性能：用 transform 缩放代替 height 动画——height 每帧触发 reflow，scaleY 纯合成零重排 */
  animation: eq 0.6s ease-in-out infinite alternate;
}

.eq-bar:nth-child(1) { animation-delay: 0s; }
.eq-bar:nth-child(2) { animation-delay: 0.15s; }
.eq-bar:nth-child(3) { animation-delay: 0.3s; }

@keyframes eq {
  0% { transform: scaleY(0.25); }
  100% { transform: scaleY(1); }
}

.list-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 80px 20px;
  color: var(--ci-secondary-text);
}

.list-empty > * + * {
  margin-top: 12px;
}

.list-empty i { font-size: 40px; }
.list-empty p { font-size: 15px; margin: 0; }

/* ========== Mini Player ========== */
.mini-player {
  position: fixed;
  bottom: 12px;
  left: 16px;
  right: 16px;
  z-index: 50;
  display: flex;
  align-items: center;
  padding: 10px 14px;
  background: var(--ci-glass-fill);
  backdrop-filter: blur(var(--ci-glass-blur));
  -webkit-backdrop-filter: blur(var(--ci-glass-blur));
  cursor: pointer;
  overflow: hidden;
  border: 1px solid var(--ci-glass-border);
  border-radius: var(--ci-radius-dock, 34px);
  box-shadow: var(--ci-glass-shadow);
}
.mini-player > * + * {
  margin-left: 12px;
}

.mini-progress {
  margin-left: 0;
  position: absolute;
  top: auto;
  left: 0;
  height: 3px;
  width: 100%;
  background: linear-gradient(90deg, var(--primary-color), var(--primary-hover));
  transform-origin: 0 0;
  will-change: transform;
  pointer-events: none;
  bottom: 0;
}

.mini-cover {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  overflow: hidden;
  flex-shrink: 0;
  box-shadow: var(--shadow-sm);
  transition: border-radius var(--duration-slow) var(--ease-standard);
}

.mini-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }

.mini-cover-fallback {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ci-secondary-text);
  font-size: 16px;
  background: var(--primary-lighter);
}

.mini-cover-spin {
  animation: miniSpin 12s linear infinite;
}

@keyframes miniSpin {
  to { transform: rotate(360deg); }
}

.mini-info { flex: 1; min-width: 0; padding: 0; border: 0; background: transparent; text-align: left; color: inherit; cursor: pointer; min-height: 44px; }

.mini-title {
  font-size: 15px;
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mini-artist {
  font-size: 13px;
  color: var(--ci-secondary-text);
  margin-top: 1px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mini-btn-main { background: var(--ci-sidebar-selected); }

.mini-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  color: var(--text-primary);
  font-size: 16px;
  border: none;
  background: none;
  cursor: pointer;
  transition: color var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
  flex-shrink: 0;
}

.mini-btn:hover { color: var(--ci-link-text); background: var(--primary-light); }
.mini-btn:active { transform: scale(0.94); opacity: 0.7; }

.mini-slide-enter-active,
.mini-slide-leave-active {
  transition: transform var(--duration-slow) var(--ease-decelerate), opacity var(--duration-normal) var(--ease-standard);
}

.mini-slide-enter,
.mini-slide-leave-to {
  transform: translateY(100%);
  opacity: 0;
}

/* ========== Modal Dialogs ========== */
.modal-overlay {
  position: fixed;
  top: 0; right: 0; bottom: 0; left: 0;
  z-index: 300;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(8, 15, 28, 0.4);
  animation: modalFadeIn 0.2s ease;
  padding: 16px;
  box-sizing: border-box;
}

@keyframes modalFadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

.modal-box {
  background: var(--card-bg);
  border-radius: var(--ci-radius-dock, 34px);
  padding: 24px;
  width: 90%;
  max-width: 400px;
  box-shadow: 0 16px 56px rgba(8, 15, 28, 0.2);
  animation: modalSlideIn 0.25s cubic-bezier(0, 0, 0.2, 1);
  border: 1px solid var(--ci-divider);
  max-height: 100%;
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior: contain;
}

@keyframes modalSlideIn {
  from { transform: translateY(20px) scale(0.96); opacity: 0; }
  to { transform: translateY(0) scale(1); opacity: 1; }
}

.modal-title {
  font-size: 22px;
  font-weight: var(--font-weight-bold);
  color: var(--text-primary);
  margin: 0 0 16px;
  line-height: 28px;
}

.modal-input {
  display: block;
  width: 100%;
  padding: 10px 14px;
  margin-bottom: 12px;
  min-height: 44px;
  border-radius: var(--ci-radius-row, 12px);
  border: 0.5px solid var(--ci-divider);
  background: var(--primary-lighter);
  color: var(--text-primary);
  font-size: 15px;
  outline: none;
  transition: border-color var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard);
  box-sizing: border-box;
}



.modal-input::placeholder {
  color: var(--ci-secondary-text);
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 20px;
}

.modal-actions > * + * {
  margin-left: 10px;
}

.modal-btn {
  padding: 8px 20px;
  min-height: 44px;
  border-radius: var(--ci-radius-control, 999px);
  border: 0.5px solid var(--ci-divider);
  background: none;
  color: var(--ci-secondary-text);
  font-size: 15px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
}

.modal-btn:hover {
  background: var(--primary-lighter);
  color: var(--text-primary);
}

.modal-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.modal-btn-primary {
  background: var(--ci-action-fill);
  color: #fff;
  border-color: var(--primary-color);
}

.modal-btn-primary:hover {
  background: var(--primary-hover);
  color: #fff;
  border-color: var(--primary-hover);
}

.modal-btn-primary:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.modal-btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.modal-playlist-list {
  max-height: 260px;
  overflow-y: auto;
}

.modal-playlist-item {
  width: 100%;
  border: 0;
  background: transparent;
  text-align: left;
  display: flex;
  align-items: center;
  padding: 10px 14px;
  border-radius: var(--ci-radius-row, 12px);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard);
  color: var(--ci-secondary-text);
  font-size: 15px;
  min-height: 48px;
}

.modal-playlist-item > * + * {
  margin-left: 10px;
}

.modal-playlist-item i {
  font-size: 15px;
  color: var(--ci-secondary-text);
}

.modal-playlist-item:hover {
  background: var(--primary-lighter);
  color: var(--ci-link-text);
}

.modal-playlist-item:hover i {
  color: var(--ci-link-text);
}

.modal-empty {
  text-align: center;
  color: var(--ci-secondary-text);
  font-size: 15px;
  padding: 24px 0;
}

.modal-share-name {
  font-size: 15px;
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  margin-bottom: 12px;
}

.modal-share-code {
  padding: 12px 16px;
  background: var(--primary-lighter);
  border: 0.5px solid var(--ci-divider);
  border-radius: var(--ci-radius-row, 12px);
  font-family: 'Courier New', Courier, monospace;
  font-size: 16px;
  font-weight: var(--font-weight-semibold);
  color: var(--ci-link-text);
  word-break: break-all;
  text-align: center;
  letter-spacing: 0;
  -webkit-user-select: all;
  user-select: all;
}

.modal-share-actions {
  display: flex;
  margin-top: 12px;
  flex-wrap: wrap;
}

.modal-share-actions > * {
  margin-right: 8px;
  margin-bottom: 8px;
}

.modal-share-actions .modal-btn {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.modal-share-actions .modal-btn > * + * {
  margin-left: 4px;
}

.modal-btn-accent {
  background: var(--primary-lighter);
  color: var(--ci-link-text);
  border: 0.5px solid var(--primary-color);
}

.modal-btn-accent:hover {
  background: var(--ci-action-fill);
  color: #fff;
}

/* ========== 正在播放：封面氛围、单一主控区与按需阅读层 ========== */
.player-page {
  /* 暗色光学仅属于沉浸播放器，不修改同级资料库的主题。 */
  --player-chrome-text: #f8f8fa;
  --player-chrome-secondary: #d2d2da;
  --player-chrome-solid: #242429;
  --player-chrome-fill: rgba(24, 24, 29, calc(0.88 - 0.08 * var(--ios27-glass-transparency, 0.5)));
  --player-chrome-line: rgba(255, 255, 255, 0.16);
  --player-chrome-shadow: 0 4px 16px rgba(0, 0, 0, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.16), inset 0 -1px 0 rgba(0, 0, 0, 0.25);
  position: fixed;
  top: 0; right: 0; bottom: 0; left: 0;
  z-index: 200;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #18181c;
  color: #f8f8fa;
}
.player-bg { position: absolute; top: 0; right: 0; bottom: 0; left: 0; overflow: hidden; pointer-events: none; transition: opacity 0.4s var(--ease-standard); }
.effect-none .player-bg { opacity: 0; }
.player-bg-image { position: absolute; top: -48px; right: -48px; bottom: -48px; left: -48px; background-size: cover; background-position: center; filter: blur(40px) saturate(120%) brightness(0.8); transform: scale(1.12); transition: opacity 0.6s var(--ease-standard); }
.player-page.playing.effect-full .player-bg-image { animation: bgBreathe 40s var(--ease-standard) infinite alternate; }
@keyframes bgBreathe {
  from { transform: scale(1.12); }
  to { transform: scale(1.2) translate3d(-1%, 1%, 0); }
}
.player-bg-image-next { transition-duration: 0.8s; }
.effect-glow .player-bg-image { filter: blur(32px) saturate(140%) brightness(0.8); }
.effect-blur .player-bg-image { filter: blur(48px) saturate(100%) brightness(0.8); }
.effect-none .player-bg-image { filter: none; opacity: 0; }
/* 流光使用同一真实封面，避免标题哈希生成的蓝紫装饰盖过唱片本身。 */
.player-bg-blob { position: absolute; top: -20%; right: -10%; width: 70%; height: 120%; background-size: cover; background-position: center; filter: blur(56px); transform: scale(1.1); }
.player-bg-blob-b { top: auto; right: auto; bottom: -30%; left: -20%; }
.player-page.playing.effect-glow .player-bg-blob { animation: coverGlow 32s var(--ease-standard) infinite alternate; }
@keyframes coverGlow {
  from { transform: translate3d(0, 0, 0) scale(1.1); }
  to { transform: translate3d(3%, 2%, 0) scale(1.16); }
}
.player-bg-glow,
.player-bg-noise { display: none; }
.player-bg-overlay { position: absolute; top: 0; right: 0; bottom: 0; left: 0; background: rgba(12, 12, 16, 0.72); }

/* 透明顶栏只负责排布，左按钮、右工具组和菜单各自采样一层背景。 */
.player-header {
  position: relative;
  z-index: 3;
  display: grid;
  grid-template-columns: minmax(44px, 1fr) minmax(0, 2fr) minmax(176px, 1fr);
  grid-column-gap: 12px;
  align-items: center;
  flex-shrink: 0;
  min-height: 48px;
  margin: 12px 20px;
  padding: 0;
  border: none;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  color: var(--player-chrome-text);
}
.player-dark-glass {
  --text-primary: var(--player-chrome-text);
  --ci-secondary-text: var(--player-chrome-secondary);
  --ci-link-text: var(--player-chrome-text);
  --ci-glass-fill: var(--player-chrome-fill);
  --ci-glass-border: var(--player-chrome-line);
  --ci-glass-shadow: var(--player-chrome-shadow);
  --ci-sidebar-selected: rgba(255, 255, 255, 0.12);
  --card-bg: var(--player-chrome-solid);
  --bg-secondary: var(--player-chrome-solid);
  color: var(--player-chrome-text);
}
/* 覆盖共享引擎的浅色外观，仍由原指令管理折射与性能降级。 */
#app .player-page .player-dark-glass { box-shadow: var(--player-chrome-shadow); }
.player-page ::v-deep .player-dark-glass > .ci-optical-backdrop { background: var(--player-chrome-fill); }
.player-back-btn,
.player-effect-btn { display: flex; align-items: center; justify-content: center; flex-shrink: 0; min-width: 44px; min-height: 44px; border: none; border-radius: var(--radius-2xl); background: transparent; color: var(--player-chrome-text); font-size: 15px; cursor: pointer; transition: background var(--duration-fast) var(--ease-standard); }
.player-back-btn { justify-self: start; position: relative; width: 44px; height: 44px; padding: 0; }
.player-effect-btn { width: 44px; padding: 0; }
.player-effect-btn > * + * { margin-left: 6px; }
.player-back-btn:hover,
.player-effect-btn:hover { background: var(--ci-sidebar-selected); }
.player-header-center { min-width: 0; overflow: hidden; text-align: center; }
.player-header-label { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 600; line-height: 18px; color: var(--player-chrome-text); }
.player-header-song { display: block; font-size: 12px; line-height: 18px; color: var(--player-chrome-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.player-header-tools { position: relative; justify-self: end; display: flex; align-items: center; width: max-content; padding: 2px; border-radius: var(--radius-2xl); }
.effect-label { display: none; font-size: 12px; font-weight: 500; }
.player-sleep-btn.on { background: var(--ci-sidebar-selected); }
.sleep-menu { position: absolute; top: 76px; right: 20px; z-index: 4; box-sizing: border-box; width: 244px; max-width: calc(100% - 24px); max-height: calc(100vh - 92px); overflow-y: auto; padding: 12px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-panel, 28px); background: var(--ci-glass-fill); box-shadow: var(--ci-glass-shadow); color: var(--player-chrome-text); }
.sleep-menu-item { display: block; box-sizing: border-box; width: 100%; min-height: 44px; padding: 8px 12px; border: none; border-radius: var(--radius-lg); background: transparent; color: var(--player-chrome-text); text-align: left; font-size: 14px; line-height: 20px; cursor: pointer; }
.sleep-menu-item + .sleep-menu-item { margin-top: 2px; }
.sleep-menu-item:hover { background: var(--ci-sidebar-selected); }
.sleep-menu-cancel { color: #ffb4ab; }
.player-header button:focus,
.sleep-menu button:focus { outline: 2px solid var(--player-chrome-text); outline-offset: -3px; }
[data-perf='low'] .player-page,
[data-glass='flat'] .player-page,
[data-glass-transparency='fully-tinted'] .player-page { --player-chrome-fill: var(--player-chrome-solid); }

.player-content {
  /* 内容与导航分别使用播放器局部令牌，资料库继续服从系统主题。 */
  --text-primary: #f8f8fa;
  --ci-secondary-text: #c1c1ca;
  --ci-link-text: #ffffff;
  --ci-action-fill: #f8f8fa;
  --ci-sidebar-selected: rgba(255, 255, 255, 0.12);
  --ci-sidebar-bg: rgba(255, 255, 255, 0.06);
  --ci-divider: rgba(255, 255, 255, 0.18);
  --primary-color: #f8f8fa;
  --primary-light: rgba(255, 255, 255, 0.12);
  --primary-lighter: rgba(255, 255, 255, 0.08);
  --np-track: rgba(255, 255, 255, 0.25);
  position: relative;
  z-index: 2;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 320px);
  grid-template-rows: minmax(0, 1fr);
  grid-column-gap: 64px;
  box-sizing: border-box;
  flex: 1;
  width: 100%;
  max-width: 1080px;
  min-height: 0;
  margin: 0 auto;
  padding: 20px 48px 32px;
  overflow: hidden;
  color: var(--text-primary);
}
.player-artwork { grid-column: 1; grid-row: 1; display: flex; align-items: center; justify-content: center; min-width: 0; min-height: 0; }
.player-left { grid-column: 2; grid-row: 1; display: flex; flex-direction: column; align-self: center; min-width: 0; min-height: 0; max-height: 100%; overflow-y: auto; overflow-x: hidden; padding: 4px; box-sizing: border-box; }
.player-left > * { flex-shrink: 0; }
.player-left > * + * { margin-top: 12px; }
.album-section { width: 100%; min-width: 0; }
.album-art-wrap { position: relative; width: 100%; max-width: 416px; }
.album-shadow { position: absolute; top: 12%; right: 8%; bottom: 4%; left: 8%; border-radius: var(--radius-lg); background-position: center; background-size: cover; filter: blur(24px); opacity: 0.25; transform: translateY(12px); }
.album-art-box { position: relative; width: 100%; overflow: hidden; border-radius: var(--radius-lg); box-shadow: 0 16px 36px rgba(0, 0, 0, 0.3), 0 0 0 1px rgba(255, 255, 255, 0.12); }
/* 用内在比例保留方形，不依赖 Chrome80 不支持的比例属性。 */
.album-art-box::before { content: ''; display: block; padding-top: 100%; }
.album-art,
.album-art-fallback { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
.album-art { object-fit: cover; display: block; opacity: 0; transition: opacity var(--duration-normal) var(--ease-standard); }
.album-art.is-loaded { opacity: 1; }
.album-art-fallback { display: flex; align-items: center; justify-content: center; color: rgba(255, 255, 255, 0.7); font-size: 56px; }
.song-meta { width: 100%; min-width: 0; text-align: left; }
.song-meta-title-row { display: flex; align-items: flex-start; min-width: 0; }
.song-meta-title { flex: 1; min-width: 0; margin: 0; color: var(--text-primary); font-size: 28px; font-weight: 700; line-height: 34px; letter-spacing: -0.4px; white-space: normal; overflow-wrap: break-word; word-break: break-word; }
.song-meta-fav { display: flex; align-items: center; justify-content: center; flex-shrink: 0; min-width: 44px; min-height: 44px; margin-left: 8px; padding: 0; border: none; border-radius: 50%; background: transparent; color: var(--text-primary); font-size: 20px; cursor: pointer; }
.song-meta-artist { display: flex; flex-wrap: wrap; align-items: center; min-width: 0; margin: 4px 0 0; font-size: 18px; font-weight: 400; line-height: 26px; color: var(--text-primary); }
.song-meta-artist > * + * { margin-left: 8px; }
.song-meta-artist-name { min-width: 0; white-space: normal; overflow-wrap: break-word; word-break: break-word; }
.song-meta-artist-link { display: inline-flex; align-items: center; min-width: 44px; min-height: 44px; border-radius: var(--radius-sm); cursor: pointer; }
.song-meta-artist-sep { margin-left: 4px; }
.song-meta-source { display: inline-flex; align-items: center; font-size: 11px; line-height: 18px; color: var(--ci-secondary-text); }
.song-meta-source > * + * { margin-left: 4px; }
.song-meta-details { display: flex; flex-wrap: wrap; margin-top: 6px; }
.song-meta-badge { display: inline-block; padding: 1px 6px; border: 1px solid var(--ci-divider); border-radius: var(--radius-xs); background: transparent; color: var(--ci-secondary-text); font-size: 10px; font-weight: 600; line-height: 16px; }
.song-meta-badge + .song-meta-badge { margin-left: 6px; }
.song-meta-sub { margin-top: 4px; }
.song-meta-album { font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); white-space: normal; overflow-wrap: break-word; }

.progress-section { width: 100%; }
.progress-track-wrap { position: relative; display: flex; align-items: center; min-height: 44px; border-radius: var(--radius-sm); cursor: pointer; -webkit-tap-highlight-color: transparent; }
.progress-track,
.progress-buffered,
.progress-fill { position: absolute; left: 0; height: 4px; border-radius: var(--radius-pill); }
.progress-track { right: 0; background: var(--np-track); }
.progress-buffered { width: 100%; background: rgba(255, 255, 255, 0.15); transform-origin: left center; }
.progress-fill { width: 100%; background: var(--text-primary); transform-origin: left center; }
.progress-thumb { position: absolute; width: 10px; height: 10px; border-radius: 50%; background: var(--text-primary); transform: translateX(-50%); pointer-events: none; }
.time-row { display: flex; justify-content: space-between; margin-top: -4px; color: var(--ci-secondary-text); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; }
/* 播放主体使用自包含实心几何，不经过全局线框图标替换。 */
.controls-section { display: flex; align-items: center; justify-content: space-between; box-sizing: border-box; width: 100%; padding: 0 12px; }
.ctrl { position: relative; display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 64px; height: 64px; min-width: 44px; min-height: 44px; padding: 0; border: none; border-radius: var(--radius-lg); background: transparent; color: var(--text-primary); cursor: pointer; transition: opacity var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard); }
.ctrl-main { width: 80px; height: 80px; background: transparent; }
.transport-symbol { display: block; width: 34px; height: 34px; fill: currentColor; stroke: none; }
.transport-symbol path,
.transport-symbol rect { fill: currentColor; stroke: none; }
.ctrl-main .transport-symbol { width: 56px; height: 56px; }
.bottom-row { width: 100%; }
.vol-wrap { display: flex; align-items: center; width: 100%; }
.vol-btn { display: flex; align-items: center; justify-content: center; flex-shrink: 0; min-width: 44px; min-height: 44px; padding: 0; border: none; border-radius: var(--radius-md); background: transparent; color: var(--ci-secondary-text); font-size: 16px; cursor: pointer; }
.vol-track-wrap { position: relative; display: flex; align-items: center; flex: 1; min-width: 0; min-height: 44px; margin-left: 8px; border-radius: var(--radius-sm); cursor: pointer; }
.vol-track,
.vol-fill { position: absolute; left: 0; height: 4px; border-radius: var(--radius-pill); }
.vol-track { right: 0; background: var(--np-track); }
.vol-fill { background: var(--text-primary); pointer-events: none; }
.vol-thumb { position: absolute; width: 8px; height: 8px; border-radius: 50%; background: var(--text-primary); transform: translateX(-50%); pointer-events: none; }
.vol-value { flex-shrink: 0; min-width: 38px; margin-left: 12px; text-align: right; color: var(--ci-secondary-text); font-size: 11px; font-variant-numeric: tabular-nums; }
.player-tools { display: flex; align-items: center; justify-content: space-around; width: 100%; }
.player-view-btn { display: flex; align-items: center; justify-content: center; flex: 0 0 44px; width: 44px; min-width: 44px; min-height: 44px; padding: 0; border: none; border-radius: var(--radius-md); background: transparent; color: var(--ci-secondary-text); cursor: pointer; }
.player-view-btn i { font-size: 20px; }
.player-view-btn span { display: none; }
.player-view-btn[aria-pressed='true'] { color: var(--text-primary); background: var(--ci-sidebar-selected); }
.player-quality-row { display: flex; align-items: center; justify-content: space-between; padding: 0 8px; font-size: 12px; color: var(--ci-secondary-text); }
.player-quality-select { min-width: 44px; min-height: 44px; max-width: 75%; margin-left: 12px; border: none; border-radius: var(--radius-md); padding: 6px 10px; background: transparent; color: var(--text-primary); font-size: 12px; }
.player-quality-select option { background: #202024; color: #f8f8fa; }
.ctrl:hover,
.song-meta-fav:hover,
.vol-btn:hover,
.player-view-btn:hover { background: var(--ci-sidebar-selected); }
.ctrl:active,
.player-view-btn:active { transform: scale(0.97); }
.player-content button:focus,
.player-content select:focus,
.player-content [tabindex='0']:focus { outline: 2px solid var(--text-primary); outline-offset: -2px; }

/* 歌词与队列占用同一个阅读位置，和封面互斥，控件留在原位。 */
.player-right { grid-column: 1; grid-row: 1; position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; background: transparent; }
.player-reader-header { display: flex; align-items: center; flex-shrink: 0; padding-bottom: 8px; }
.player-reader-title { flex: 1; min-width: 0; font-size: 13px; line-height: 20px; font-weight: 600; color: var(--ci-secondary-text); }
.player-reader-close { display: flex; align-items: center; justify-content: center; flex-shrink: 0; min-width: 44px; min-height: 44px; padding: 0; border: none; border-radius: 50%; background: transparent; color: var(--ci-secondary-text); font-size: 16px; cursor: pointer; }
.player-reader-close:hover { background: var(--ci-sidebar-selected); }
/* 更多与队列只承载现有功能，主视图不铺陈附加设置。 */
.player-options-panel { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 4px 20px; }
.player-options-meta { padding: 4px 8px 12px; }
.player-options-meta .song-meta-source { margin-top: 6px; }
.player-option-row { display: flex; align-items: center; width: 100%; min-width: 44px; min-height: 48px; padding: 8px; border: none; border-radius: var(--radius-md); background: transparent; color: var(--text-primary); font-size: 14px; line-height: 20px; text-align: left; cursor: pointer; }
.player-option-row i { width: 24px; margin-right: 12px; flex-shrink: 0; font-size: 17px; }
.player-option-row:hover { background: var(--ci-sidebar-selected); }
.player-lyrics-options { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; margin-top: 8px; padding: 0 8px; }
.player-option-label { font-size: 13px; color: var(--ci-secondary-text); }
.player-queue-modes { display: flex; flex-wrap: wrap; margin-bottom: 12px; }
.player-mode-btn { display: flex; align-items: center; min-width: 44px; min-height: 44px; padding: 0 12px; border: none; border-radius: var(--radius-md); background: transparent; color: var(--ci-secondary-text); font-size: 13px; cursor: pointer; }
.player-mode-btn + .player-mode-btn { margin-left: 8px; }
.player-mode-btn i { margin-right: 8px; }
.player-mode-btn[aria-pressed='true'] { color: var(--text-primary); background: var(--ci-sidebar-selected); }
.lyrics-container { position: relative; display: flex; flex-direction: column; flex: 1; min-height: 0; }
.lyrics-mode-bar { display: flex; justify-content: flex-start; flex-shrink: 0; padding-bottom: 8px; }
.lyrics-mode-capsule { display: flex; padding: 0; border-radius: var(--radius-md); background: transparent; }
.lyrics-mode-btn { min-width: 60px; min-height: 44px; padding: 0 12px; border: none; border-radius: var(--radius-md); background: transparent; color: var(--ci-secondary-text); font-size: 12px; cursor: pointer; }
.lyrics-mode-btn.active { color: var(--text-primary); background: var(--ci-sidebar-selected); }
.no-lyrics-hint { flex: 1; display: flex; align-items: center; justify-content: center; flex-direction: column; color: var(--ci-secondary-text); font-size: 15px; }
.no-lyrics-hint i { margin-bottom: 12px; font-size: 28px; }

/* 播放队列面板（本地 / 在线通用） */
.player-queue-panel {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 6px 24px 20px;
  -webkit-overflow-scrolling: touch;
}

.player-queue-panel > * {
  max-width: 640px;
  margin-left: auto;
  margin-right: auto;
}

.player-queue-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 0 10px;
}

.player-queue-title {
  font-size: 13px;
  font-weight: var(--font-weight-semibold);
  color: var(--ci-secondary-text);
}

.player-queue-clear {
  display: inline-flex;
  align-items: center;
  font-size: 13px;
  color: var(--ci-secondary-text);
  background: transparent;
  border: none;
  border-radius: var(--ci-radius-row, 12px);
  padding: 5px 10px;
  cursor: pointer;
  transition: color var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard);
  min-height: 44px;
}

.player-queue-clear > * + * {
  margin-left: 5px;
}

.player-queue-clear:hover {
  color: var(--danger-color);
  background: rgba(0, 0, 0, 0.04);
}

[data-theme='dark'] .player-queue-clear:hover {
  background: rgba(255, 255, 255, 0.06);
}

.player-queue-item {
  display: flex;
  align-items: center;
  padding: 8px 10px;
  border-radius: var(--ci-radius-row, 12px);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard);
  min-height: 60px;
}

.player-queue-item > * + * {
  margin-left: 12px;
}

.player-queue-item:hover {
  background: rgba(0, 0, 0, 0.03);
}

[data-theme='dark'] .player-queue-item:hover {
  background: rgba(255, 255, 255, 0.05);
}

.player-queue-item.active {
  background: var(--primary-light);
}

[data-theme='dark'] .player-queue-item.active {
  background: var(--primary-light);
}

.player-queue-idx {
  flex-shrink: 0;
  width: 24px;
  text-align: center;
  font-size: 13px;
  color: var(--ci-secondary-text);
}

.player-queue-item.active .player-queue-idx {
  color: var(--ci-link-text);
}

.player-queue-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.player-queue-info > * + * {
  margin-top: 2px;
}

.player-queue-song {
  font-size: 15px;
  color: var(--text-primary);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.player-queue-item.active .player-queue-song {
  color: var(--ci-link-text);
  font-weight: var(--font-weight-medium);
}

.player-queue-artist {
  font-size: 13px;
  color: var(--ci-secondary-text);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  line-height: 20px;
}

.player-queue-vip {
  flex-shrink: 0;
  padding: 1px 7px;
  border-radius: var(--ci-radius-row, 12px);
  font-size: 10px;
  font-weight: var(--font-weight-bold);
  color: #b8860b;
  background: rgba(255, 200, 60, 0.18);
  border: 0.5px solid rgba(255, 200, 60, 0.45);
}

[data-theme='dark'] .player-queue-vip {
  color: #ffd700;
  background: rgba(255, 215, 0, 0.12);
}

.player-queue-remove {
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: var(--ci-secondary-text);
  background: transparent;
  border: none;
  border-radius: 50%;
  cursor: pointer;
  opacity: 1;
  transition: opacity var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard);
}

.player-queue-item:hover .player-queue-remove {
  opacity: 1;
}

.player-queue-remove:hover {
  color: var(--danger-color);
  background: rgba(0, 0, 0, 0.05);
}

/* 触屏设备移除按钮常显（无 hover） */
@media (hover: none) {
  .player-queue-remove { opacity: 0.6; }
}

/* 面板空态（mini 版本：播放页空间有限） */
.list-empty-mini {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 56px 20px;
  color: var(--ci-secondary-text);
  font-size: 15px;
}
.list-empty-mini > * + * {
  margin-top: 10px;
}

.list-empty-mini i { font-size: 30px; opacity: 0.55; }

/* 评论面板 */
.ncm-comments-panel {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 10px 24px 20px;
  -webkit-overflow-scrolling: touch;
}

.ncm-comments-panel > * {
  max-width: 640px;
  margin-left: auto;
  margin-right: auto;
}

.ncm-comments-head {
  font-size: 13px;
  font-weight: var(--font-weight-semibold);
  color: var(--ci-secondary-text);
  padding: 14px 0 10px;
}

.ncm-comments-total {
  font-weight: var(--font-weight-regular);
  color: var(--ci-secondary-text);
}

.ncm-comment-item {
  display: flex;
  padding: 10px 0;
}

.ncm-comment-item > * + * {
  margin-left: 12px;
}

.ncm-comment-item + .ncm-comment-item {
  border-top: 0.5px solid var(--ci-divider);
}

.ncm-comment-avatar {
  position: relative;
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  overflow: hidden;
  background: var(--primary-lighter);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ci-secondary-text);
}

.ncm-comment-avatar i { font-size: 14px; }

.ncm-comment-avatar img {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.ncm-comment-body {
  flex: 1;
  min-width: 0;
}

.ncm-comment-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.ncm-comment-top > * + * {
  margin-left: 12px;
}

.ncm-comment-user {
  font-size: 13px;
  font-weight: var(--font-weight-medium);
  color: var(--ci-secondary-text);
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.ncm-comment-time {
  flex-shrink: 0;
  font-size: 13px;
  color: var(--ci-secondary-text);
}

.ncm-comment-content {
  font-size: 15px;
  color: var(--text-primary);
  line-height: 24px;
  margin-top: 4px;
  word-break: break-word;
}

.ncm-comment-likes {
  display: inline-flex;
  align-items: center;
  margin-top: 6px;
  font-size: 13px;
  color: var(--ci-secondary-text);
}

.ncm-comment-likes > * + * {
  margin-left: 5px;
}

.ncm-comments-panel .ncm-load-more {
  width: 100%;
  background: transparent;
  border: none;
  color: var(--ci-link-text);
  font-size: 13px;
  cursor: pointer;
  align-items: center;
  padding: 12px 0 4px;
  transition: opacity var(--duration-fast) var(--ease-standard);
  min-height: 44px;
  display: flex;
  justify-content: center;
}

.ncm-comments-panel .ncm-load-more > * + * {
  margin-left: 6px;
}

.ncm-comments-panel .ncm-load-more:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* 歌手面板 */
.ncm-artist-panel {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 14px 24px 20px;
  -webkit-overflow-scrolling: touch;
}

.ncm-artist-panel > * {
  max-width: 640px;
  margin-left: auto;
  margin-right: auto;
}

.ncm-artist-head {
  display: flex;
  align-items: center;
}

.ncm-artist-head > * + * {
  margin-left: 16px;
}

.ncm-artist-avatar {
  position: relative;
  flex-shrink: 0;
  width: 84px;
  height: 84px;
  border-radius: 50%;
  overflow: hidden;
  background: var(--primary-lighter);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ci-secondary-text);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.08);
}

.ncm-artist-avatar i { font-size: 28px; }

.ncm-artist-avatar img {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.ncm-artist-headinfo {
  flex: 1;
  min-width: 0;
}

.ncm-artist-name {
  font-size: 22px;
  font-weight: var(--font-weight-bold);
  color: var(--text-primary);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.ncm-artist-alias {
  font-size: 13px;
  color: var(--ci-secondary-text);
  margin-top: 2px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.ncm-artist-stats {
  display: flex;
  margin-top: 8px;
  font-size: 13px;
  color: var(--ci-secondary-text);
  flex-wrap: wrap;
}

.ncm-artist-stats > * {
  margin-right: 14px;
  margin-bottom: 14px;
}

.ncm-artist-stats span {
  padding: 2px 10px;
  border-radius: var(--ci-radius-control, 999px);
  background: rgba(0, 0, 0, 0.04);
}

[data-theme='dark'] .ncm-artist-stats span {
  background: rgba(255, 255, 255, 0.07);
}

.ncm-artist-desc {
  font-size: 15px;
  color: var(--ci-secondary-text);
  line-height: 1.6;
  margin-top: 14px;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
  cursor: pointer;
}

.ncm-artist-desc.expanded {
  display: block;
  -webkit-line-clamp: unset;
}

.ncm-artist-intro-item {
  margin-top: 12px;
}

.ncm-artist-intro-title {
  font-size: 13px;
  font-weight: var(--font-weight-semibold);
  color: var(--ci-secondary-text);
  margin-bottom: 4px;
}

.ncm-artist-intro-text {
  font-size: 15px;
  color: var(--ci-secondary-text);
  line-height: 1.6;
  white-space: pre-line;
}

.ncm-artist-songs-head {
  font-size: 13px;
  font-weight: var(--font-weight-semibold);
  color: var(--ci-secondary-text);
  padding: 18px 0 6px;
}

.ncm-artist-song {
  display: flex;
  align-items: center;
  padding: 8px 0;
  cursor: pointer;
  border-radius: var(--ci-radius-row, 12px);
  transition: background var(--duration-fast) var(--ease-standard);
  min-height: 60px;
}

.ncm-artist-song > * + * {
  margin-left: 12px;
}

.ncm-artist-song:hover {
  background: rgba(0, 0, 0, 0.03);
}

[data-theme='dark'] .ncm-artist-song:hover {
  background: rgba(255, 255, 255, 0.05);
}

.ncm-artist-song-idx {
  flex-shrink: 0;
  width: 22px;
  text-align: center;
  font-size: 13px;
  color: var(--ci-secondary-text);
}

.ncm-artist-song-cover {
  position: relative;
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  border-radius: var(--ci-radius-row, 12px);
  overflow: hidden;
  background: var(--primary-lighter);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ci-secondary-text);
}

.ncm-artist-song-cover i { font-size: 13px; }

.ncm-artist-song-cover img {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.ncm-artist-song-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.ncm-artist-song-info > * + * {
  margin-top: 2px;
}

.ncm-artist-song-title {
  font-size: 15px;
  color: var(--text-primary);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.ncm-artist-song-album {
  font-size: 13px;
  color: var(--ci-secondary-text);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.ncm-artist-song-vip {
  flex-shrink: 0;
  padding: 1px 7px;
  border-radius: var(--ci-radius-row, 12px);
  font-size: 10px;
  font-weight: var(--font-weight-bold);
  color: #b8860b;
  background: rgba(255, 200, 60, 0.18);
  border: 0.5px solid rgba(255, 200, 60, 0.45);
}

[data-theme='dark'] .ncm-artist-song-vip {
  color: #ffd700;
  background: rgba(255, 215, 0, 0.12);
}

.lyrics-scroll {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  max-width: 620px;
  margin: 0 auto; /* 超宽屏歌词居中，避免长行拉伸 */
  padding: 0 24px;
  -webkit-mask-image: linear-gradient(to bottom, transparent 0%, black 10%, black 92%, transparent 100%);
  mask-image: linear-gradient(to bottom, transparent 0%, black 10%, black 92%, transparent 100%);
  scroll-behavior: smooth;
  -webkit-overflow-scrolling: touch;
  /* 纵向手势由我们自己接管（拖动歌词 = 调进度）：只放行横向平移，
     否则「浏览器纵向滚动」与「脚本写 scrollTop」叠加，列表会跳两下 */
  touch-action: pan-x;
  cursor: grab;
  min-height: 0;
  width: 100%;
  box-sizing: border-box;
  overscroll-behavior: contain;
}

.lyrics-scroll:active,
.lyrics-scroll.lyrics-scrubbing {
  cursor: grabbing;
}

/* 拖动调进度时的目标时间气泡 */
.lyrics-scrub-tip {
  position: absolute;
  top: 6px;
  left: 50%;
  transform: translateX(-50%);
  padding: 4px 12px;
  border-radius: var(--ci-radius-control, 999px);
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  z-index: 3;
}

[data-theme='dark'] .lyrics-scrub-tip {
  background: rgba(255, 255, 255, 0.16);
}

.lyrics-scroll::-webkit-scrollbar { display: none; }
.lyrics-scroll { scrollbar-width: none; }

.lyrics-pad-top { height: 40%; }
.lyrics-pad-bottom { height: 50%; }

.lyric-line {
  display: block;
  width: 100%;
  border: none;
  background: transparent;
  text-align: left;
  font: inherit;
  padding: 16px 0;
  overflow-wrap: break-word;
  word-break: break-word;
  cursor: pointer;
  transition: opacity 0.45s cubic-bezier(0.22, 1, 0.36, 1), transform 0.45s cubic-bezier(0.22, 1, 0.36, 1);
  opacity: 1;
  transform: translate3d(0, 4px, 0);
  transform-origin: left center;
  min-height: 44px;
  box-sizing: border-box;
  color: var(--ci-secondary-text);
}

.lyric-line.lyric-near {
  opacity: 1;
  transform: translate3d(0, 2px, 0);
}

.lyric-line.lyric-far {
  opacity: 1;
  transform: translate3d(0, 1px, 0);
}

.lyric-line.lyric-distant {
  opacity: 1;
  transform: translate3d(0, 4px, 0);
}

.lyric-line.lyric-active {
  opacity: 1;
  transform: translate3d(0, 0, 0);
  color: var(--text-primary);
}

.lyric-line:hover {
  opacity: 1;
  color: var(--text-primary);
}

.lyric-line.lyric-active:hover {
  opacity: 1;
}

.lyric-text {
  font-size: 32px;
  font-weight: var(--font-weight-bold);
  color: inherit;
  line-height: 1.35;
  letter-spacing: 0;
}

[data-theme='dark'] .lyric-text {
  color: inherit;
}

/* 激活行文字的柔光晕：text-shadow 可过渡，避免发光瞬间弹入弹出 */
.lyric-text {
  transition: text-shadow 0.45s cubic-bezier(0.22, 1, 0.36, 1);
}

.lyric-line.lyric-active .lyric-text {
  text-shadow: none;
}

[data-theme='light'] .lyric-line.lyric-active .lyric-text {
  color: inherit;
  text-shadow: none;
}

.lyric-words { display: inline; }

.lyric-word {
  font-size: 32px;
  font-weight: var(--font-weight-bold);
  color: var(--ci-secondary-text);
  line-height: 1.35;
  letter-spacing: 0;
}

[data-theme='dark'] .lyric-word {
  color: var(--ci-secondary-text);
}

[data-theme='light'] .lyric-word {
  color: var(--ci-secondary-text);
}

/* 激活行未唱词保持「待点亮」的暗态，与点亮词形成清晰的卡拉OK对比 */
/* 注意：letter-spacing 必须全态一致——激活时改变字距会引发整行回流跳动（首个字点亮瞬间「卡一下」的元凶之一） */
/* 激活行所有词一律预先走渐变裁剪渲染路径：未唱词 --wp-pct 缺省 0%，渐变暗段与暗态颜色完全一致（视觉零差异）。
   词点亮时引擎只写 --wp-pct 变量，不再逐词切换 plain→background-clip:text 渲染路径——
   路径切换发生在整行激活的那一帧（本就要重绘），首字点亮的瞬间只改变量不换渲染管线（低端平板首字掉帧根因） */
.lyric-line.lyric-active .lyric-word {
  color: var(--ci-secondary-text);
  background: linear-gradient(90deg, var(--text-primary) 0%, var(--text-primary) var(--wp-pct, 0%), var(--ci-secondary-text) var(--wp-pct, 0%));
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
}

[data-theme='dark'] .lyric-line.lyric-active .lyric-word {
  color: var(--ci-secondary-text);
  background: linear-gradient(90deg, #fff 0%, #fff var(--wp-pct, 0%), var(--ci-secondary-text) var(--wp-pct, 0%));
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
}

/* 点亮态渐变（word-lit 规则保留兜底语义：--wp-pct 缺省 100% = 全亮）。
   不加 color 过渡：激活/点亮瞬间 plain↔渐变路径切换本就不可过渡，过渡只带来
   每帧样式重算与重绘（0.2↔0.25 alpha 的色差人眼不可见，纯开销） */
.lyric-line.lyric-active .lyric-word.word-lit {
  background: linear-gradient(90deg, var(--text-primary) 0%, var(--text-primary) var(--wp-pct, 100%), var(--ci-secondary-text) var(--wp-pct, 100%));
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  color: var(--text-primary);
}

[data-theme='dark'] .lyric-line.lyric-active .lyric-word.word-lit {
  background: linear-gradient(90deg, #fff 0%, #fff var(--wp-pct, 100%), var(--ci-secondary-text) var(--wp-pct, 100%));
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
}

.lyric-line:not(.lyric-active) .lyric-word.word-lit {
  color: var(--ci-secondary-text);
}

[data-theme='dark'] .lyric-line:not(.lyric-active) .lyric-word.word-lit {
  color: var(--ci-secondary-text);
}

.lyric-trans {
  display: block;
  font-size: 13px;
  font-weight: var(--font-weight-regular);
  color: var(--ci-secondary-text);
  margin-top: 5px;
  line-height: 1.5;
  letter-spacing: 0;
  transition: opacity 0.35s cubic-bezier(0.22, 1, 0.36, 1),
              transform 0.35s cubic-bezier(0.22, 1, 0.36, 1);
  transform: translate3d(0, 2px, 0);
  opacity: 1;
}

[data-theme='light'] .lyric-trans {
  color: var(--ci-secondary-text);
  opacity: 1;
}

[data-theme='dark'] .lyric-trans {
  color: var(--ci-secondary-text);
  opacity: 1;
}

.lyric-line.lyric-active .lyric-trans {
  color: var(--ci-secondary-text);
  transform: translate3d(0, 0, 0);
  opacity: 1;
}

[data-theme='light'] .lyric-line.lyric-active .lyric-trans {
  color: var(--ci-secondary-text);
}

[data-theme='dark'] .lyric-line.lyric-active .lyric-trans {
  color: var(--ci-secondary-text);
}

.lyric-line.lyric-near .lyric-trans {
  opacity: 1;
}

.lyric-char {
  display: inline-block;
  font-size: 32px;
  font-weight: var(--font-weight-bold);
  color: var(--ci-secondary-text);
  line-height: 1.35;
  letter-spacing: 0;
  opacity: 1;
  transform: translate3d(0, 0, 0);
}

[data-theme='light'] .lyric-char {
  color: var(--ci-secondary-text);
  opacity: 1;
}

.lyric-char-space {
  width: 0.3em;
}

[data-theme='dark'] .lyric-char {
  color: var(--ci-secondary-text);
}

/* 行失活时字从点亮态回落到暗态必须有过渡，否则整行瞬间变暗=闪烁（每换一行闪一次）。
   动画期间 opacity 由 charIn 接管不受影响；过渡只作用于类切换瞬间 */
.lyric-char {
  transition: opacity var(--duration-slow) var(--ease-standard);
}

.lyric-line.lyrics-drop.lyric-active .lyric-char {
  color: var(--text-primary);
  opacity: 1;
  /* 不加 will-change：激活瞬间给 20+ 字同时建合成层会造成层风暴，
     卡在第一个字的入场帧；charIn 动画的 transform/opacity Chrome 会自动提升 */
  animation: charIn 0.5s cubic-bezier(0.22, 1, 0.36, 1) calc(var(--i, 0) * 60ms) both;
}

[data-theme='light'] .lyric-line.lyrics-drop.lyric-active .lyric-char {
  color: var(--text-primary);
}

[data-theme='dark'] .lyric-line.lyrics-drop.lyric-active .lyric-char {
  color: #fff;
}

.lyric-line.lyrics-drop.lyric-active .lyric-char-space {
  animation: none;
  opacity: 1;
  transform: none;
}

[data-theme='dark'] .lyric-line.lyrics-drop.lyric-active .lyric-char-space {
  animation: none;
  opacity: 1;
  transform: none;
}

@keyframes charIn {
  0% {
    opacity: 0;
    transform: translate3d(0, -10px, 0);
  }
  60% {
    opacity: 1;
    transform: translate3d(0, 2px, 0);
  }
  80% {
    transform: translate3d(0, -1px, 0);
  }
  100% {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

.lyric-line.lyrics-drop:not(.lyric-active) .lyric-char {
  opacity: 1;
  transform: translate3d(0, 0, 0);
  color: var(--ci-secondary-text);
  animation: none;
  will-change: auto;
}

[data-theme='light'] .lyric-line.lyrics-drop:not(.lyric-active) .lyric-char {
  color: var(--ci-secondary-text);
  opacity: 1;
}

[data-theme='dark'] .lyric-line.lyrics-drop:not(.lyric-active) .lyric-char {
  color: var(--ci-secondary-text);
}

.lyric-words-drop {
  display: block;
  line-height: 1.4;
}

.lyric-line.lyrics-drop.lyric-active .lyric-words-drop {
}

.lyric-trans-drop {
  display: block;
  opacity: 0;
  transform: translate3d(0, 8px, 0);
  transition: opacity 0.5s cubic-bezier(0.22, 1, 0.36, 1) 0.4s,
              transform 0.5s cubic-bezier(0.22, 1, 0.36, 1) 0.4s;
  margin-top: 5px;
  font-size: 13px;
  font-weight: var(--font-weight-regular);
  color: var(--ci-secondary-text);
  line-height: 1.5;
  letter-spacing: 0;
}

.lyric-trans-drop.trans-dropped {
  opacity: 1;
  transform: translate3d(0, 0, 0);
  color: var(--ci-secondary-text);
}

[data-theme='light'] .lyric-trans-drop.trans-dropped {
  color: var(--ci-secondary-text);
}

[data-theme='dark'] .lyric-trans-drop.trans-dropped {
  color: var(--ci-secondary-text);
}

.lyric-line.lyrics-drop {
  transition: opacity 0.25s ease-out, transform 0.25s ease-out;
  overflow: visible;
}

.lyric-line.lyrics-drop.lyric-active {
  opacity: 1;
}

.lyric-line.lyrics-drop.lyric-near {
  opacity: 1;
}

.lyric-line.lyrics-drop.lyric-far {
  opacity: 1;
}

.lyric-line.lyrics-drop.lyric-distant {
  opacity: 1;
}

.player-slide-enter-active {
  transition: opacity var(--duration-normal) var(--ease-standard), transform var(--duration-normal) var(--ease-decelerate);
}

.player-slide-leave-active {
  transition: opacity var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-accelerate);
}

.player-slide-enter,
.player-slide-leave-to {
  opacity: 0;
  transform: translateY(16px);
}

/* 平板、窄屏与键盘缩短共用同一套布局，内容按需滚动。 */
@media (min-width: 1200px) and (min-height: 740px) {
  .player-content { grid-template-columns: minmax(0, 1fr) minmax(0, 400px); grid-column-gap: 72px; padding-top: 40px; padding-bottom: 48px; }
  .album-art-wrap { max-width: 420px; }
}
@media (max-width: 700px) {
  .list-layout { margin: 0 12px 12px; }
  .list-sidebar { position: absolute; top: 0; bottom: 0; left: 0; z-index: 9; width: 224px; max-width: calc(100% - 44px); transform: translateX(-105%); visibility: hidden; transition: transform 0.22s ease-out; }
  .library-open .list-sidebar { transform: translateX(0); visibility: visible; }
  .library-backdrop { display: block; }
  .list-search { padding: 6px 12px; }
  .library-heading { padding: 8px 16px 12px; }
  .list-search .ncm-suggest { left: 12px; width: calc(100% - 24px); top: 56px; }
  .playlist-header { flex-direction: column; align-items: stretch; padding: 12px 16px; }
  .playlist-header-actions { margin-top: 12px; }
  .playlist-header > * + * { margin-left: 0; }
  .song-list { padding: 0 4px 12px; }
  .song-row { padding: 8px; }
  .song-row > * + * { margin-left: 4px; }
  .song-row-cover { width: 44px; height: 44px; margin-right: 4px; }
  .song-row-format { max-width: 38px; overflow: hidden; padding: 2px 4px; font-size: 10px; }
  .collection-header { grid-template-columns: 88px minmax(0, 1fr); grid-column-gap: 14px; align-items: center; min-height: 0; margin: 0 16px; padding: 8px 0 12px; }
  .collection-cover { grid-row: 1; width: 88px; height: 88px; border-radius: calc(var(--ci-radius-row) + 2px); }
  .collection-info { align-self: center; }
  .collection-title { font-size: 22px; line-height: 28px; }
  .collection-kind { font-size: 11px; line-height: 16px; }
  .collection-actions { grid-row: 2; grid-column: 1 / -1; margin: 10px 0 0; }
  .collection-actions > * + * { margin-left: 2px; }
  .collection-secondary { padding-right: 7px; padding-left: 7px; }
  .track-toolbar { margin-right: 16px; margin-left: 16px; }
  .song-row-number { flex-basis: 18px; min-width: 18px; font-size: 11px; }
  .mini-player { left: 12px; right: 12px; bottom: 10px; padding: 8px 10px; }
  .mini-player > * + * { margin-left: 8px; }
  .mini-cover { width: 40px; height: 40px; }
  .modal-overlay { padding: 12px; align-items: center; }
  .modal-box { padding: 20px; width: 100%; max-width: 400px; }
  .modal-actions { flex-wrap: wrap; }
  .modal-actions > * { margin-top: 4px; }
}
@media (max-width: 420px) {
  /* 小屏把行内操作放到下一行，保持触控尺寸与标题可读宽度。 */
  .song-row { display: grid; grid-template-columns: 18px 44px minmax(0, 1fr) 44px; grid-column-gap: 6px; grid-row-gap: 2px; }
  .song-row > * + * { margin-left: 0; }
  .song-row-number { grid-column: 1; grid-row: 1; }
  .song-row-cover { grid-column: 2; grid-row: 1; margin-right: 0; }
  .song-row-info { grid-column: 3; grid-row: 1; }
  .song-row-format { grid-column: 4; grid-row: 1; justify-self: end; }
  .song-row-fav { grid-column: 2; grid-row: 2; }
  .song-row-more { grid-column: 3; grid-row: 2; justify-self: end; }
  .song-row-remove { grid-column: 4; grid-row: 2; }
}
@media (max-width: 700px) {
  .player-header { grid-template-columns: 44px minmax(0, 1fr) 104px; grid-column-gap: 8px; margin: 8px 12px; padding: 0; }
  .player-effect-btn { width: 44px; padding: 0; }
  .player-effect-btn .effect-label { display: none; }
  .player-content { display: block; padding: 16px 24px 28px; overflow-y: auto; }
  .player-artwork { width: 100%; margin-bottom: 24px; }
  .album-art-wrap { max-width: 248px; }
  .player-left { max-height: none; width: 100%; overflow: visible; padding: 0; }
  .song-meta-title { font-size: 24px; line-height: 30px; }
  .song-meta-artist { font-size: 16px; }
  .player-right { height: 48vh; min-height: 280px; margin-bottom: 20px; }
  .has-reading-panel { display: flex; flex-direction: column; }
  .has-reading-panel .player-right { order: 0; flex: 0 0 auto; }
  .has-reading-panel .player-left { order: 1; flex: 0 0 auto; }
  .sleep-menu { top: 68px; right: 12px; max-height: calc(100vh - 84px); }
}
@media (max-height: 420px) and (min-width: 701px) {
  .player-header { margin-top: 6px; margin-bottom: 6px; }
  .player-content { padding: 8px 32px 16px; grid-template-columns: minmax(0, 1fr) minmax(0, 360px); grid-column-gap: 32px; }
  .player-left { align-self: stretch; overflow-y: auto; }
  .player-left > * + * { margin-top: 8px; }
  .album-art-wrap { max-width: 216px; }
  .song-meta-title { font-size: 22px; line-height: 28px; }
  .ctrl-main { width: 56px; height: 56px; }
  .sleep-menu { top: 64px; max-height: calc(100vh - 80px); }
  .list-loading, .list-empty { padding: 24px 16px; }
}
@media (min-height: 421px) and (max-height: 560px) and (min-width: 701px) {
  /* 为导航、内容留白和封面投影预留高度，方形边长随横屏可用高度缩小。 */
  .album-art-wrap { width: calc(100vh - 144px); max-width: 100%; }
}
@media (hover: none) and (pointer: coarse) {
  .music-page { -webkit-tap-highlight-color: transparent; }
  .song-row:active, .sidebar-item:active { background: var(--ci-sidebar-selected); }
}

/* ========== 网易云音乐 ========== */
.song-row-vip {
  color: #b8860b;
  background: rgba(212, 160, 23, 0.14);
  font-weight: var(--font-weight-bold);
}

[data-theme='dark'] .song-row-vip {
  color: #e6b84c;
  background: rgba(230, 184, 76, 0.14);
}

.ncm-qr-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 8px 0 4px;
}

.ncm-qr-wrap > * + * {
  margin-top: 12px;
}

.ncm-qr-box {
  display: inline-block;
  padding: 10px;
  background: #fff;
  border-radius: var(--ci-radius-row, 12px);
  box-shadow: var(--shadow-sm);
}

.ncm-qr-row {
  display: flex;
  height: 4px;
}

.ncm-qr-cell {
  width: 4px;
  height: 4px;
  background: transparent;
}

.ncm-qr-cell-dark {
  background: #111;
}

.ncm-qr-tip {
  font-size: 15px;
  color: var(--ci-secondary-text);
  text-align: center;
}

.ncm-qr-status {
  font-size: 13px;
  color: var(--ci-secondary-text);
}

.ncm-qr-status-ok { color: var(--success-color); font-weight: var(--font-weight-medium); }

/* 登录失败原因（轮询失败 / 验证码被拒等）：必须可见，否则用户只能对着二维码干等 */
.ncm-qr-error {
  margin-top: 6px;
  padding: 6px 10px;
  border-radius: var(--ci-radius-row, 12px);
  font-size: 13px;
  line-height: 1.5;
  text-align: center;
  color: var(--danger-color, #ff3b30);
  background: rgba(255, 59, 48, 0.1);
}

/* ========== 网易云账号面板 ========== */
.ncm-account-box { width: 380px; max-width: calc(100vw - 48px); }

.ncm-account-head {
  display: flex;
  align-items: center;
}

.ncm-account-head > * + * {
  margin-left: 14px;
}

.ncm-account-avatar {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  background: var(--primary-lighter);
}

.ncm-account-avatar--ph {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ci-secondary-text);
  font-size: 22px;
}

.ncm-account-meta { flex: 1; min-width: 0; }

.ncm-account-name {
  font-size: 16px;
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ncm-account-uid {
  margin-top: 2px;
  font-size: 13px;
  color: var(--ci-secondary-text);
  font-variant-numeric: tabular-nums;
}

.ncm-account-tag {
  margin-top: 6px;
  display: flex;
  align-items: center;
  font-size: 13px;
  color: var(--ci-secondary-text);
}

.ncm-account-tag > * + * {
  margin-left: 4px;
}

.ncm-account-tag i { color: var(--success-color); }

.ncm-account-hint {
  margin: 16px 0 0;
  font-size: 13px;
  color: var(--ci-secondary-text);
  line-height: 1.5;
}

/* 退出登录：默认低调危险色，第一次点后「上膛」变为实心红 + 换文案 */
.ncm-account-logout {
  color: var(--danger-color);
  border-color: rgba(255, 59, 48, 0.35);
}

.ncm-account-logout:hover {
  background: rgba(255, 59, 48, 0.1);
  color: var(--danger-color);
}

.ncm-account-logout--armed {
  background: var(--danger-color);
  border-color: var(--danger-color);
  color: #fff;
}

.ncm-account-logout--armed:hover {
  background: var(--danger-color);
  color: #fff;
}

.ncm-account-logout:disabled { opacity: 0.5; cursor: default; }

/* ========== 网易云登录弹窗（多方式） ========== */
.ncm-login-box { width: 380px; max-width: calc(100vw - 48px); }

.ncm-login-tabs {
  display: flex;
  padding: 3px;
  margin-bottom: 16px;
  border-radius: var(--ci-radius-control, 999px);
  background: var(--ci-sidebar-bg);
}

.ncm-login-tabs > * + * {
  margin-left: 3px;
}

.ncm-login-tabs button {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 4px 6px;
  border: none;
  border-radius: var(--ci-radius-control, 999px);
  background: transparent;
  color: var(--ci-secondary-text);
  font-size: 13px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard);
}

.ncm-login-tabs button > * + * {
  margin-left: 5px;
}

.ncm-login-tabs button i { font-size: 11px; }
.ncm-login-tabs button.active { background: var(--card-bg); color: var(--text-primary); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1); }
[data-theme='dark'] .ncm-login-tabs button.active { background: rgba(255, 255, 255, 0.12); }

.ncm-login-form {
  display: flex;
  flex-direction: column;
}

.ncm-login-form > * + * {
  margin-top: 10px;
}

.ncm-login-row {
  display: flex;
}

.ncm-login-row > * + * {
  margin-left: 8px;
}

.ncm-login-cc {
  width: 78px;
  min-height: 44px;
  padding: 6px 8px;
  border: 0.5px solid var(--ci-divider);
  border-radius: var(--ci-radius-row, 12px);
  background: var(--primary-lighter);
  color: var(--ci-secondary-text);
  font-size: 15px;
  outline: none;
  cursor: pointer;
}

.ncm-login-input {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  padding: 10px 14px;
  border: 0.5px solid var(--ci-divider);
  border-radius: var(--ci-radius-row, 12px);
  background: var(--primary-lighter);
  color: var(--text-primary);
  font-size: 15px;
  outline: none;
  transition: border-color var(--duration-fast) var(--ease-standard);
}


.ncm-login-input::placeholder { color: var(--ci-secondary-text); }

.ncm-captcha-btn {
  min-height: 44px;
  padding: 0 14px;
  white-space: nowrap;
  border: 0.5px solid var(--ci-divider);
  border-radius: var(--ci-radius-row, 12px);
  background: var(--primary-lighter);
  color: var(--ci-link-text);
  font-size: 13px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  transition: opacity var(--duration-fast) var(--ease-standard);
}

.ncm-captcha-btn:disabled { opacity: 0.5; cursor: default; }

.ncm-login-submit { width: 100%; justify-content: center; margin-top: 2px; }

.ncm-login-hint {
  margin: 0;
  text-align: center;
  font-size: 13px;
  color: var(--ci-secondary-text);
}

.ncm-login-hint-warn {
  margin-bottom: 6px;
  color: var(--warning-color, #ff9500);
}

/* ========== 网易云搜索联想下拉 ========== */
.ncm-suggest {
  position: absolute;
  left: 20px;
  top: 60px;
  /* 宽度与搜索框一致（search-box max-width 640px），避免下拉横跨全屏造成错位感 */
  width: calc(100% - 40px);
  z-index: 5;
  max-height: 220px;
  overflow-y: auto;
  background: var(--card-bg);
  border: 0.5px solid var(--ci-divider);
  border-radius: var(--ci-radius-group, 20px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}

.ncm-suggest-item {
  display: flex;
  align-items: center;
  padding: 10px 14px;
  cursor: pointer;
  font-size: 15px;
  color: var(--text-primary);
  transition: background var(--duration-fast) var(--ease-standard);
  width: 100%;
  min-height: 48px;
  text-align: left;
  border: 0;
  background: transparent;
}

.ncm-suggest-item > * + * {
  margin-left: 10px;
}

.ncm-suggest-item:hover,
.ncm-suggest-item:active { background: var(--primary-lighter); }
.ncm-suggest-item i { color: var(--ci-secondary-text); font-size: 13px; }

.ncm-suggest-name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ncm-suggest-meta {
  flex-shrink: 0;
  font-size: 13px;
  color: var(--ci-secondary-text);
  max-width: 40%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ========== 搜索分类切换（单曲/歌手/歌单） ========== */
.ncm-search-tabs {
  display: flex;
  padding: 8px 0 0;
}
.ncm-search-tabs > * + * {
  margin-left: 6px;
}

.ncm-search-tab {
  padding: 5px 14px;
  border-radius: var(--ci-radius-control, 999px);
  border: 1px solid var(--border-color);
  background: transparent;
  color: var(--ci-secondary-text);
  font-size: 14px;
  cursor: pointer;
  transition: color var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard), background-color var(--duration-fast) var(--ease-standard);
  min-height: 44px;
}

.ncm-search-tab:hover {
  color: var(--text-primary);
  border-color: var(--primary-color);
}

.ncm-search-tab.active {
  background: var(--ci-action-fill);
  border-color: var(--primary-color);
  color: #fff;
}

/* ========== 搜索实体列表（歌手/歌单结果行） ========== */
.ncm-entity-list {
  padding: 0 12px;
}

.ncm-entity-row {
  display: flex;
  align-items: center;
  padding: 10px 12px;
  border-radius: var(--ci-radius-row, 12px);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard);
  min-height: 68px;
}

.ncm-entity-row > * + * {
  margin-left: 14px;
}

.ncm-entity-row:hover {
  background: var(--primary-lighter);
}

.ncm-entity-avatar,
.ncm-entity-cover {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  flex-shrink: 0;
  overflow: hidden;
  background: var(--nav-bg);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ci-secondary-text);
}

/* 歌单结果用圆角方形封面 */
.ncm-entity-cover {
  border-radius: var(--ci-radius-row, 12px);
}

.ncm-entity-avatar img,
.ncm-entity-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.ncm-entity-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.ncm-entity-info > * + * {
  margin-top: 2px;
}

.ncm-entity-name {
  font-size: 15px;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ncm-entity-meta {
  font-size: 13px;
  color: var(--ci-secondary-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ncm-entity-arrow {
  flex-shrink: 0;
  color: var(--ci-secondary-text);
  font-size: 13px;
  opacity: 0;
  transition: opacity var(--duration-fast) var(--ease-standard);
}

.ncm-entity-row:hover .ncm-entity-arrow {
  opacity: 1;
}

/* 触屏设备：无 hover，实体行用按压态反馈，箭头常显 */
@media (hover: none) {
  .ncm-entity-row:active {
    background: var(--primary-lighter);
  }

  .ncm-entity-arrow {
    opacity: 1;
  }
}

/* ========== 网易云 tab 头（封面 + 音质） ========== */
.ncm-header-info {
  display: flex;
  align-items: center;
}
.ncm-header-info > * + * {
  margin-left: 12px;
}

.ncm-header-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.ncm-header-text > * + * {
  margin-top: 2px;
}

.ncm-header-sub {
  font-size: 13px;
  color: var(--ci-secondary-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ncm-header-info .playlist-header-name { min-width: 0; flex-shrink: 1; }

.ncm-header-cover {
  width: 52px;
  height: 52px;
  border-radius: var(--ci-radius-row, 12px);
  object-fit: cover;
  flex-shrink: 0;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
}

.ncm-quality-select {
  min-height: 44px;
  padding: 6px 10px;
  border-radius: var(--ci-radius-control, 999px);
  border: 0.5px solid var(--ci-divider);
  background: var(--primary-lighter);
  color: var(--ci-secondary-text);
  font-size: 13px;
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard);
  outline: none;
  max-width: 100%;
}

.ncm-quality-select:hover { border-color: var(--primary-color); color: var(--ci-link-text); }

/* ========== 网易云搜索加载更多 ========== */
.ncm-load-more {
  display: flex;
  justify-content: center;
  padding: 8px 24px 20px;
}

.cover-fallback-sm i { color: rgba(255, 255, 255, 0.6); font-size: 20px; }

@media (prefers-reduced-motion: reduce) {
  .music-page .player-bg-image,
  .music-page .player-bg-blob { animation: none !important; }
  .music-page .player-slide-enter,
  .music-page .player-slide-leave-to { transform: none; }
  .music-page *, .music-page *::before, .music-page *::after { animation: none; transition: none; scroll-behavior: auto; }
  .music-page .effect-glow .player-bg-glow { animation: none; }
  .music-page .lyric-line, .music-page .lyrics-scroll, .music-page .player-bg-image-next { transition: none; scroll-behavior: auto; }
  .lyric-line.lyrics-drop.lyric-active .lyric-char { animation: none; opacity: 1; transform: none; }
}

[data-perf='low'] .music-page .player-page .player-bg-image { animation: none; filter: none; opacity: 0.16; will-change: auto; }

[data-perf='low'] .music-page .player-bg-blob, [data-perf='low'] .music-page .album-shadow { display: none; }

[data-perf='low'] .music-page .player-bg-glow { animation: none; }

[data-perf='low'] .music-page .mini-player, [data-glass='flat'] .music-page .mini-player { background: var(--card-bg); backdrop-filter: none; -webkit-backdrop-filter: none; }

[data-perf='low'] .music-page .search-box, [data-glass='flat'] .music-page .search-box, [data-glass-transparency='fully-tinted'] .music-page .search-box { background: var(--card-bg); backdrop-filter: none; -webkit-backdrop-filter: none; }

@media (prefers-reduced-transparency: reduce) {
  .player-page { --player-chrome-fill: var(--player-chrome-solid); }
  .mini-player, .sleep-menu, .search-box { background: var(--card-bg); backdrop-filter: none; -webkit-backdrop-filter: none; }
}



/* 资料库画面铺到顶部，播放器页仍使用自己的独立沉浸工具。 */
.list-layout { margin-top: 0; }
.library-caption { min-height: 48px; margin: 0 0 8px; padding: 4px 8px 4px 52px; display: flex; align-items: center; box-sizing: border-box; font-size: 22px; line-height: 28px; font-weight: 600; }
/* 不再为顶部数量标签预留右侧空档，搜索框铺满内容区。 */
@media (max-width: 700px) { .list-search { padding-left: 60px; } }

</style>
