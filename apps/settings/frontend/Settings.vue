<template>
  <div class="settings-page">
    <div class="settings-body">
      <div class="settings-sidebar">
        <AppNavBar class="settings-nav-bar" title="设置" :floating="false" />
        <div class="settings-nav-search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input v-model="navSearch" type="search" placeholder="搜索设置" aria-label="搜索设置分类" /></div>
        <nav class="sidebar-nav" aria-label="设置分类">
          <button
            v-for="nav in visibleNavItems"
            :key="nav.key"
            class="nav-item"
            :class="{ active: activeNav === nav.key }"
            type="button"
            :aria-pressed="activeNav === nav.key ? 'true' : 'false'"
            aria-controls="settings-content"
            @click="activeNav = nav.key"
          >
            <span class="nav-icon-tile" :class="'nav-icon-' + nav.key" aria-hidden="true">
              <i :class="nav.icon" class="nav-icon"></i>
            </span>
            <span class="nav-label">{{ nav.label }}</span>
          </button>
        </nav>
      </div>
      <main id="settings-content" class="settings-content scrollbar-thin" aria-labelledby="settings-section-title">
        <h2 id="settings-section-title" class="section-title">{{ activeNavLabel }}</h2>
        <transition name="section-fade" mode="out-in">
          <!-- 个人信息 -->
          <div v-if="activeNav === 'profile'" key="profile" class="settings-section">
            <div class="form-card">
              <div class="form-row">
                <label class="form-label" for="settings-net-name">网名</label>
                <input id="settings-net-name" v-model="profileForm.net_name" class="form-input" autocomplete="nickname" />
              </div>
              <div class="form-row">
                <label class="form-label" for="settings-real-name">真实姓名</label>
                <input id="settings-real-name" :value="user.real_name" class="form-input" disabled />
              </div>
              <div class="form-row">
                <label class="form-label" for="settings-user-id">用户ID</label>
                <input id="settings-user-id" :value="user.user_id" class="form-input" disabled />
              </div>
              <div class="form-row">
                <label class="form-label" for="settings-gender">性别</label>
                <input id="settings-gender" :value="genderText" class="form-input" disabled />
              </div>
              <div class="form-row">
                <label class="form-label" for="settings-created-at">注册时间</label>
                <input id="settings-created-at" :value="formatDate(user.created_at)" class="form-input" disabled />
              </div>
              <div class="form-actions">
                <button class="btn-primary" @click="saveProfile" :disabled="saving || profileLoading">
                  <i class="fa-solid fa-check btn-icon"></i>保存
                </button>
              </div>
            </div>

            <!-- 个性化资料已迁到个人主页：设置页只留身份基础信息 -->
            <div class="moved-card">
              <div class="moved-card-main">
                <i class="fa-solid fa-circle-info moved-card-icon"></i>
                <div class="moved-card-text">
                  <strong>头像、封面、签名、联系方式、隐私设置</strong>
                  <p>这些属于「个人主页长什么样」，已经搬到主页里编辑，改完立刻能看到效果。</p>
                </div>
              </div>
              <button class="moved-card-btn" @click="goMyProfile">
                <i class="fa-solid fa-id-badge"></i> 去我的主页编辑
              </button>
            </div>
          </div>

          <!-- 账户安全 -->
          <div v-else-if="activeNav === 'security'" key="security" class="settings-section">
            <div class="form-card">
              <div class="form-row">
                <label class="form-label" for="settings-current-password">当前密码</label>
                <input id="settings-current-password" v-model="securityForm.current_password" type="password" class="form-input" autocomplete="current-password" placeholder="输入当前密码" />
              </div>
              <div class="form-row">
                <label class="form-label" for="settings-new-password">新密码</label>
                <input id="settings-new-password" v-model="securityForm.new_password" type="password" class="form-input" autocomplete="new-password" placeholder="输入新密码（至少6位）" />
              </div>
              <div class="form-row">
                <label class="form-label" for="settings-confirm-password">确认新密码</label>
                <input id="settings-confirm-password" v-model="securityForm.confirm_password" type="password" class="form-input" autocomplete="new-password" placeholder="再次输入新密码" />
              </div>
              <div class="form-hint" v-if="securityForm.new_password && securityForm.new_password.length < 6">
                <i class="fa-solid fa-circle-exclamation hint-icon"></i>新密码至少需要6位字符
              </div>
              <div class="form-hint hint-error" v-if="securityForm.confirm_password && securityForm.new_password !== securityForm.confirm_password">
                <i class="fa-solid fa-circle-exclamation hint-icon"></i>两次输入的密码不一致
              </div>
              <div class="form-actions">
                <button class="btn-primary" @click="changePassword" :disabled="saving">
                  <i class="fa-solid fa-key btn-icon"></i>修改密码
                </button>
              </div>
            </div>
          </div>

          <!-- 通知设置 -->
          <div v-else-if="activeNav === 'notifications'" key="notifications" class="settings-section">
            <div class="form-card">
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-comment-dots form-row-icon"></i>聊天消息通知
                </label>
                <label class="switch">
                  <input type="checkbox" role="switch" aria-label="聊天消息通知" v-model="notifications.chat" @change="saveNotifications" />
                  <span class="switch-slider"></span>
                </label>
              </div>
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-users form-row-icon"></i>社区帖子通知
                </label>
                <label class="switch">
                  <input type="checkbox" role="switch" aria-label="社区帖子通知" v-model="notifications.community" @change="saveNotifications" />
                  <span class="switch-slider"></span>
                </label>
              </div>
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-bullhorn form-row-icon"></i>广播通知
                </label>
                <label class="switch">
                  <input type="checkbox" role="switch" aria-label="广播通知" v-model="notifications.broadcast" @change="saveNotifications" />
                  <span class="switch-slider"></span>
                </label>
              </div>
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-gear form-row-icon"></i>系统通知
                </label>
                <label class="switch">
                  <input type="checkbox" role="switch" aria-label="系统通知" v-model="notifications.system" @change="saveNotifications" />
                  <span class="switch-slider"></span>
                </label>
              </div>
            </div>
          </div>

          <!-- 等级 -->
          <div v-else-if="activeNav === 'level'" key="level" class="settings-section">
            <div class="form-card">
              <div class="level-card">
                <div class="level-card-icon">
                  <img :src="'/resources/public/level/Lv' + levelInfo.level + '.svg'" class="level-icon-lg" :alt="'等级 ' + levelInfo.level" />
                </div>
                <div class="level-card-info">
                  <div class="level-card-title">Lv.{{ levelInfo.level }}</div>
                  <div class="level-card-exp">{{ levelInfo.exp }} / {{ levelInfo.next_level_exp || 9900 }} EXP</div>
                  <div class="level-progress-bar">
                    <div class="level-progress-fill" :style="{ width: (levelInfo.exp_progress && levelInfo.exp_progress.percentage !== undefined ? levelInfo.exp_progress.percentage : 0) + '%' }"></div>
                  </div>
                </div>
              </div>
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-calendar-check form-row-icon"></i>每日签到
                </label>
                <div class="daily-login-group">
                  <span v-if="levelInfo.login_streak > 0" class="streak-badge">连续 {{ levelInfo.login_streak }} 天</span>
                  <button class="btn-outline" :disabled="dailyLoginClaimed || dailyLoginLoading" @click="claimDailyLogin">
                    {{ dailyLoginClaimed ? '已签到' : '签到' }}
                  </button>
                </div>
              </div>
              <div v-if="levelInfo.login_streak > 0" class="streak-info">
                <span>连续签到 {{ levelInfo.login_streak }} 天</span>
                <span v-if="levelInfo.streak_bonus > 0" class="streak-bonus-text">+{{ levelInfo.streak_bonus }} 额外经验</span>
                <span v-else class="streak-next-text">再坚持 {{ getNextStreakMilestone(levelInfo.login_streak) - levelInfo.login_streak }} 天可获额外奖励</span>
              </div>
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-bolt form-row-icon"></i>今日经验
                </label>
                <div class="daily-exp-info">
                  <span class="daily-exp-value">{{ levelInfo.daily_exp_earned }} / {{ levelInfo.daily_exp_cap }}</span>
                  <div class="daily-exp-bar">
                    <div class="daily-exp-fill" :style="{ width: Math.min(100, (levelInfo.daily_exp_earned / levelInfo.daily_exp_cap) * 100) + '%' }"></div>
                  </div>
                </div>
              </div>
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-users form-row-icon"></i>在社区显示等级
                </label>
                <label class="switch">
                  <input type="checkbox" role="switch" aria-label="在社区显示等级" :checked="levelInfo.show_level_community" @change="toggleLevelCommunity" />
                  <span class="switch-slider"></span>
                </label>
              </div>
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-comment-dots form-row-icon"></i>在聊天显示等级
                </label>
                <label class="switch">
                  <input type="checkbox" role="switch" aria-label="在聊天显示等级" :checked="levelInfo.show_level_chat" @change="toggleLevelChat" />
                  <span class="switch-slider"></span>
                </label>
              </div>
            </div>
            <div class="form-card exp-rules-card">
              <h3 class="sub-title">经验获取方式</h3>
              <div class="exp-rules-grid">
                <div class="exp-rule-item"><i class="fa-solid fa-calendar-check"></i><span class="exp-rule-name">每日签到</span><span class="exp-rule-value">+20</span></div>
                <div class="exp-rule-item"><i class="fa-solid fa-fire"></i><span class="exp-rule-name">连续签到</span><span class="exp-rule-value">+5~30</span></div>
                <div class="exp-rule-item"><i class="fa-solid fa-comment"></i><span class="exp-rule-name">发消息</span><span class="exp-rule-value">+1/条</span></div>
                <div class="exp-rule-item"><i class="fa-solid fa-pen-to-square"></i><span class="exp-rule-name">发帖</span><span class="exp-rule-value">+5/帖</span></div>
                <div class="exp-rule-item"><i class="fa-solid fa-heart"></i><span class="exp-rule-name">获赞</span><span class="exp-rule-value">+2/次</span></div>
                <div class="exp-rule-item"><i class="fa-solid fa-reply"></i><span class="exp-rule-name">评论</span><span class="exp-rule-value">+3/条</span></div>
                <div class="exp-rule-item"><i class="fa-solid fa-share"></i><span class="exp-rule-name">转发</span><span class="exp-rule-value">+3/次</span></div>
              </div>
              <div class="exp-rules-note">每日经验上限 {{ levelInfo.daily_exp_cap || 100 }}，连续99天满经验可达满级</div>
            </div>
          </div>

          <!-- 个性化 -->
          <div v-else-if="activeNav === 'customize'" key="customize" class="settings-section">
            <div class="form-card">
              <div class="form-row theme-row">
                <label class="form-label">主题</label>
                <div class="toggle-group theme-options" role="group" aria-label="主题">
                  <button
                    v-for="t in themeChoices"
                    :key="t.id"
                    class="toggle-btn"
                    :class="{ active: theme === t.id }"
                    :aria-pressed="theme === t.id ? 'true' : 'false'"
                    @click="setTheme(t.id)"
                  >{{ t.name }}</button>
                </div>
              </div>
              <!-- 只映射原有五档状态；预览不修改用户壁纸，也不另存透明度。 -->
              <div class="glass-setting">
                <div class="glass-setting-header">
                  <label class="form-label" for="settings-glass-range">玻璃透明度</label>
                  <output class="glass-setting-value" for="settings-glass-range">{{ glassPreviewRestriction ? '偏好：' : '' }}{{ glassChoices[glassTransparencyIndex].name }}</output>
                </div>
                <div class="settings-glass-preview" :style="glassPreviewStyle" role="img" aria-label="当前壁纸上的玻璃导航栏材质预览">
                  <video v-if="glassPreviewVideoSrc && !glassPreviewVideoFailed" ref="glassPreviewVideo" class="glass-preview-video" :src="glassPreviewVideoSrc" :poster="glassPreviewPoster || undefined" muted autoplay loop playsinline preload="auto" aria-hidden="true" @loadeddata="onGlassPreviewVideoReady" @error="glassPreviewVideoFailed = true"></video>
                  <div class="settings-glass-pill ios27-liquid-glass-me">
                    <LiquidGlassLens :source="glassPreviewSource" :poster="glassPreviewPoster" backdrop=".settings-glass-preview" :disabled="glassPreviewStatic || glassTransparency === 'fully-tinted'" @status="glassPreviewMode = $event" />
                    <span class="glass-preview-symbol" aria-hidden="true"><i class="fa-solid fa-sliders"></i></span>
                    <span class="glass-preview-text">材质预览<span>{{ glassPreviewRestriction ? '当前已降低透明度' : (glassPreviewStatic ? '背景穿透 · 静态磨砂' : '背景穿透 · 边缘折射') }}</span></span>
                    <i class="fa-solid fa-chevron-right glass-preview-arrow" aria-hidden="true"></i>
                  </div>
                </div>
                <div class="glass-range-control">
                  <input
                    id="settings-glass-range"
                    class="glass-range"
                    type="range"
                    min="0"
                    max="4"
                    step="1"
                    :value="glassTransparencyIndex"
                    :style="{ '--settings-glass-progress': (glassTransparencyIndex * 25) + '%' }"
                    :aria-valuetext="glassChoices[glassTransparencyIndex].name + '，第 ' + (glassTransparencyIndex + 1) + ' 档，共 5 档'"
                    aria-describedby="settings-glass-hint"
                    @input="onGlassTransparencyInput"
                  />
                  <div class="glass-range-labels" aria-hidden="true"><span>不透明</span><span>最清透</span></div>
                </div>
                <p id="settings-glass-hint" class="glass-setting-hint">{{ glassSettingHint }}</p>
              </div>
            </div>
            <div class="form-card wallpaper-card">
              <div class="form-row">
                <label class="form-label">壁纸</label>
              </div>
              <!-- 内置壁纸来自本地预设，不依赖接口，任何情况下都能显示 -->
              <template>
                <div class="wp-tabs" role="group" aria-label="壁纸类型">
                  <button type="button" class="wp-tab" :class="{ active: wpTab === 'builtin' }" :aria-pressed="wpTab === 'builtin' ? 'true' : 'false'" @click="wpTab = 'builtin'">
                    <i class="fa-solid fa-palette"></i> 内置
                  </button>
                  <button v-if="staticWallpapers.length > 0" type="button" class="wp-tab" :class="{ active: wpTab === 'static' }" :aria-pressed="wpTab === 'static' ? 'true' : 'false'" @click="wpTab = 'static'">
                    <i class="fa-solid fa-image"></i> 静态 <span class="wp-tab-count">{{ staticWallpapers.length }}</span>
                  </button>
                  <button v-if="videoWallpapers.length > 0" type="button" class="wp-tab" :class="{ active: wpTab === 'video' }" :aria-pressed="wpTab === 'video' ? 'true' : 'false'" @click="wpTab = 'video'">
                    <i class="fa-solid fa-film"></i> 动态 <span class="wp-tab-count">{{ videoWallpapers.length }}</span>
                  </button>
                </div>
                <div class="wp-list">
                  <div v-if="wpTab === 'builtin'" class="wp-grid">
                    <button
                      v-for="item in builtinWallpapers"
                      :key="item.id"
                      class="wp-card"
                      type="button"
                      :aria-label="'使用' + item.name + '壁纸'"
                      :aria-pressed="wallpaper === item.id ? 'true' : 'false'"
                      :class="{ active: wallpaper === item.id }"
                      @click="setWallpaper(item.id)"
                    >
                      <span class="wp-card-preview" :style="builtinPreviewStyle(item)"></span>
                      <span class="wp-card-label">
                        <span class="wp-card-name">{{ item.name }}</span>
                        <i v-if="wallpaper === item.id" class="fa-solid fa-circle-check wp-card-check"></i>
                      </span>
                    </button>
                  </div>
                  <div v-if="wpTab === 'static'">
                  <div v-if="wallpaperLoading" class="wp-loading"><i class="fa-solid fa-spinner fa-spin"></i> 加载中...</div>
                  <div v-else class="wp-grid">
                    <button
                      v-for="wp in staticWallpapers"
                      :key="wp.filename"
                      class="wp-card"
                      type="button"
                      :aria-label="'使用' + wp.name + '壁纸'"
                      :aria-pressed="wallpaper === wp.url ? 'true' : 'false'"
                      :class="{ active: wallpaper === wp.url }"
                      @click="setWallpaper(wp.url)"
                    >
                      <span class="wp-card-preview" :style="{ backgroundImage: 'url(' + wp.url + ')', backgroundSize: 'cover', backgroundPosition: 'center' }"></span>
                      <span class="wp-card-label">
                        <span class="wp-card-name">{{ wp.name }}</span>
                        <i v-if="wallpaper === wp.url" class="fa-solid fa-circle-check wp-card-check"></i>
                      </span>
                    </button>
                  </div>
                  </div>
                  <div v-if="wpTab === 'video'">
                  <div v-if="wallpaperLoading" class="wp-loading"><i class="fa-solid fa-spinner fa-spin"></i> 加载中...</div>
                  <div v-else class="wp-grid">
                    <button
                      v-for="vw in videoWallpapers"
                      :key="vw.filename"
                      class="wp-card"
                      type="button"
                      :aria-label="'使用' + vw.name + '动态壁纸'"
                      :aria-pressed="wallpaper === vw.filename ? 'true' : 'false'"
                      :class="{ active: wallpaper === vw.filename }"
                      :data-vw="vw.filename"
                      @click="setWallpaper(vw.filename)"
                    >
                      <span class="wp-card-preview wp-card-preview-video">
                        <!-- 懒加载：只有进入视口的卡片才挂 src 去取元数据。
                             此前对 14 个视频一次性 preload="metadata"，单文件最大 ~180MB，
                             进入动态壁纸页会瞬间卡住（主线程被解码/网络占满）。 -->
                        <video v-if="videoThumbLoaded[vw.filename]" class="wp-video-thumb" :src="vw.url" muted preload="metadata"></video>
                        <span class="wp-video-badge"><i class="fa-solid fa-play" aria-hidden="true"></i></span>
                      </span>
                      <span class="wp-card-label">
                        <span class="wp-card-name">{{ vw.name }}</span>
                        <i v-if="wallpaper === vw.filename" class="fa-solid fa-circle-check wp-card-check"></i>
                      </span>
                    </button>
                  </div>
                  </div>
                  <div v-if="staticWallpapers.length === 0 && videoWallpapers.length === 0 && wpTab !== 'builtin'" class="wp-empty">
                    <i class="fa-solid fa-folder-open wp-empty-icon"></i>
                    <span>暂无自定义壁纸</span>
                    <span class="wp-empty-hint">把图片或视频放进服务器 Resources/public/wallpaper/，下次打开就能看到</span>
                  </div>
                </div>
              </template>
            </div>
            <div class="form-card experimental-card">
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-flask form-row-icon"></i>实验性功能
                </label>
              </div>
              <p class="experimental-note">以下功能默认关闭，可能存在性能或视觉一致性风险。动画开关即时生效；红包与主页皮肤需重新进入对应应用。</p>
              <div class="experimental-list">
                <div v-for="f in experimentalFeatures" :key="f.id" class="experimental-row">
                  <div class="experimental-info">
                    <span class="experimental-name">{{ f.name }}</span>
                    <span class="experimental-desc">{{ f.description }}</span>
                  </div>
                  <button
                    type="button"
                    class="toggle-btn"
                    :class="{ active: f.enabled }"
                    :aria-pressed="f.enabled ? 'true' : 'false'"
                    :disabled="f.managedByDeployer"
                    @click="toggleExperimental(f.id, !f.enabled)"
                  >{{ f.managedByDeployer ? '部署方管理' : (f.enabled ? '已开启' : '关闭') }}</button>
                </div>
              </div>
            </div>
            <div class="form-card">
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-table-cells-large form-row-icon"></i>桌面布局
                </label>
                <div class="toggle-group" role="group" aria-label="桌面布局">
                  <button
                    class="toggle-btn"
                    :class="{ active: desktopLayout === 'grid' }"
                    :aria-pressed="desktopLayout === 'grid' ? 'true' : 'false'"
                    @click="setDesktopLayout('grid')"
                  ><i class="fa-solid fa-table-cells"></i> 桌面图标</button>
                  <button
                    class="toggle-btn"
                    :class="{ active: desktopLayout === 'dock' }"
                    :aria-pressed="desktopLayout === 'dock' ? 'true' : 'false'"
                    @click="setDesktopLayout('dock')"
                  ><i class="fa-solid fa-grip-lines"></i> 仅 Dock</button>
                </div>
              </div>
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-rotate-left form-row-icon"></i>重置桌面布局
                </label>
                <button class="reset-desktop-btn" @click="resetDesktopLayout">
                  <i class="fa-solid fa-arrow-rotate-left"></i> 恢复默认
                </button>
              </div>
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-id-card form-row-icon"></i>在社区显示真实姓名
                </label>
                <label class="switch">
                  <input type="checkbox" role="switch" aria-label="在社区显示真实姓名" v-model="privacyCustomize.showRealName" @change="savePrivacyCustomize" />
                  <span class="switch-slider"></span>
                </label>
              </div>
            </div>
          </div>

          <!-- 数据管理 -->
          <div v-else-if="activeNav === 'data'" key="data" class="settings-section">
            <div class="form-card">
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-arrows-rotate form-row-icon"></i>刷新页面
                </label>
                <button class="btn-outline" @click="refreshPage">刷新</button>
              </div>
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-broom form-row-icon"></i>清除缓存
                </label>
                <button class="btn-outline" @click="clearCache">清除</button>
              </div>
              <div class="form-row">
                <label class="form-label">
                  <i class="fa-solid fa-right-from-bracket form-row-icon"></i>退出登录
                </label>
                <button class="btn-danger-outline" @click="logout">退出</button>
              </div>
              <div class="data-info">
                <p class="data-info-text"><i class="fa-solid fa-circle-info data-info-icon"></i>刷新页面将重新加载以获取最新内容，不会清除本地数据；清除缓存会删除本地临时数据和浏览器缓存并刷新页面。两者均不影响您的账户信息。</p>
              </div>
            </div>
          </div>

          <!-- 关于系统 -->
          <div v-else-if="activeNav === 'about'" key="about" class="settings-section">
            <div class="form-card">
              <div class="about-logo">
                <img class="about-logo-icon" :src="brandMark" alt="ClassIntra 标识" />
                <div class="about-logo-text">ClassIntra</div>
              </div>
              <div class="about-item">
                <span class="about-label">系统名称</span>
                <span class="about-value">ClassIntra 智慧校园平台</span>
              </div>
              <div class="about-item">
                <span class="about-label">版本</span>
                <span class="about-value">{{ versionInfo.version }}</span>
              </div>
              <div class="about-item">
                <span class="about-label">前端框架</span>
                <span class="about-value">Vue 2.7 + Vite</span>
              </div>
              <div v-if="versionInfo.changelog" class="about-changelog">
                <div class="about-changelog-title">更新介绍</div>
                <div class="about-changelog-list">
                  <div v-for="(line, idx) in versionInfo.changelogLines" :key="idx" class="about-changelog-line">{{ line }}</div>
                </div>
              </div>
              <div class="about-item">
                <span class="about-label">开发者</span>
                <span class="about-value">Nevino</span>
              </div>
              <div v-if="isOfficer && officerTitle" class="about-item">
                <span class="about-label">我的头衔</span>
                <span class="about-value" style="color:var(--primary-color)">{{ officerTitle }}</span>
              </div>
              <div class="about-footer">
                <button class="btn-outline check-update-btn" @click="checkForUpdate" :disabled="updateChecking">
                  <i class="fa-solid fa-rotate" :class="{ 'fa-spin': updateChecking }"></i>
                  {{ updateChecking ? '检查中...' : '检查更新' }}
                </button>
                <p class="about-copyright">Nevino. All rights reserved.</p>
              </div>
            </div>
          </div>

          <!-- 系统管理已独立为「管控中心」应用，不再在设置中展示入口 -->
        </transition>
      </main>
    </div>


    <ModalDialog ref="modalDialog" />
  </div>
</template>

<script>
import api from '@/utils/api';
import updateChecker from '@/utils/update-checker';
import AppNavBar from '@/components/AppNavBar.vue';
import ModalDialog from '@/components/ModalDialog.vue';
import LiquidGlassLens from '@/components/LiquidGlassLens.vue';
import { opticalGlassStatic } from '@/utils/optical-glass';
import { isVideoWallpaper, resolveStaticWallpaper, readVideoWallpaperPoster, WALLPAPER_PRESETS, wallpaperThumb } from '@/utils/wallpaper-bg';
import experimental from '@/core/experimental-features';
import { APP_REGISTRY } from '@/store/modules/desktop.js';
import { getThemeEngine } from '@/core/theme-engine';

// 品牌标（关于系统页，浅底用彩色版）。运行时字符串，避免打包器把绝对路径解析成模块路径。
var BRAND_MARK = '/resources/public/brand/logo-mark.png';

export default {
  name: 'Settings',
  components: {
    AppNavBar: AppNavBar,
    ModalDialog: ModalDialog,
    LiquidGlassLens: LiquidGlassLens
  },
  data: function() {
    return {
      brandMark: BRAND_MARK,
      activeNav: 'profile',
      glassPreviewMode: '',
      glassPreviewRestriction: '',
      glassPreviewVideoFailed: false,
      glassPreviewReduceMotion: false,
      saving: false,
      staticWallpapers: [],
      videoWallpapers: [],
      // 动态壁纸缩略图懒加载：filename -> true 表示已进入视口、可挂 src
      videoThumbLoaded: {},
      wallpaperLoading: false,
      wpTab: 'builtin',
      // 与 WALLPAPER_MAP 同源：原创程序化自然场景，不引入任何第三方版权素材
      builtinWallpapers: WALLPAPER_PRESETS,
      // 实验性功能（默认全部关闭），订阅模块变化以保持界面同步
      experimentalFeatures: experimental.list(),
      autoWallpaper: false,
      autoWallpaperTimer: null,
      // 设置页只剩身份基础信息；自定义资料在个人主页的编辑面板里
      profileForm: {
        net_name: ''
      },
      profileLoading: false,
      navSearch: '',
      securityForm: {
        current_password: '',
        new_password: '',
        confirm_password: ''
      },
      navItems: [
        { key: 'profile', icon: 'fa-solid fa-user-pen', label: '基本信息' },
        { key: 'security', icon: 'fa-solid fa-shield-halved', label: '账户安全' },
        { key: 'notifications', icon: 'fa-solid fa-bell', label: '通知设置' },
        { key: 'level', icon: 'fa-solid fa-star', label: '等级' },
        { key: 'customize', icon: 'fa-solid fa-palette', label: '个性化' },
        { key: 'data', icon: 'fa-solid fa-database', label: '数据管理' },
        { key: 'about', icon: 'fa-solid fa-circle-info', label: '关于系统' }
      ],
      versionInfo: {
        version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0',
        changelog: '',
        changelogLines: []
      },
      levelInfo: {
        level: 0,
        exp: 0,
        show_level_community: false,
        show_level_chat: false,
        exp_progress: { current: 0, needed: 100, percentage: 0 },
        next_level_exp: 100,
        level_thresholds: [],
        daily_exp_earned: 0,
        daily_exp_cap: 100,
        login_streak: 0,
        max_login_streak: 0,
        streak_bonus: 0
      },
      dailyLoginClaimed: false,
      dailyLoginLoading: false,
      updateChecking: false,
      privacyCustomize: {
        showRealName: true  // 默认在社区显示真实姓名
      }
    };
  },
  computed: {
    user: function() {
      return this.$store.state.auth.user || {};
    },
    // 全部可选主题（内置 + 扩展 + 市场主题）：与桌面长按设置面板同一数据源，
    // 修复此前本页硬编码只有浅色/深色两个按钮、与桌面入口范围不一致的问题
    themeChoices: function() {
      try {
        return getThemeEngine().listThemes().map(function(t) {
          return { id: t.id, name: t.name };
        });
      } catch (e) {
        return [{ id: 'light', name: '浅色' }, { id: 'dark', name: '深色' }];
      }
    },
    isAdmin: function() {
      return this.$store.getters['auth/isAdmin'];
    },
    isOfficer: function() {
      return this.$store.getters['auth/isOfficer'];
    },
    officerTitle: function() {
      var user = this.$store.state.auth.user;
      return user && user.officer_title ? user.officer_title : '';
    },
    visibleNavItems: function() {
      var q = (this.navSearch || '').trim().toLowerCase();
      if (!q) return this.navItems;
      return this.navItems.filter(function(n) { return n.label.toLowerCase().indexOf(q) !== -1; });
    },
    activeNavLabel: function() {
      for (var i = 0; i < this.visibleNavItems.length; i++) {
        if (this.visibleNavItems[i].key === this.activeNav) return this.visibleNavItems[i].label;
      }
      return '设置';
    },
    theme: function() {
      return this.$store.state.settings.theme;
    },
    // iOS 27 五档预设（materials.json transparency.presets）
    glassChoices: function() {
      return [
        { id: 'fully-tinted', name: '不透明' },
        { id: 'tinted', name: '偏实' },
        { id: 'default', name: '默认' },
        { id: 'clear', name: '清透' },
        { id: 'ultra-clear', name: '最透' }
      ];
    },
    glassTransparency: function() {
      return this.$store.state.settings.glassTransparency;
    },
    // 静态材质模式（全站无 backdrop-filter）下，预览不该再演折射——所见即所得。
    glassPreviewStatic: function() {
      return opticalGlassStatic;
    },
    glassSettingHint: function() {
      if (this.glassPreviewStatic) return '全站同一套静态材质：静止、滚动、滑页的观感完全一致。';
      return '拖动滑块调整着色浓度，静止与滑动使用同一套材质。';
    },
    // 滑块只负责五档编号映射；真实状态仍由原设置模块持有。
    glassTransparencyIndex: function() {
      for (var i = 0; i < this.glassChoices.length; i++) {
        if (this.glassChoices[i].id === this.glassTransparency) return i;
      }
      return 2;
    },
    glassPreviewSource: function() {
      return this.wallpaper || 'default';
    },
    glassPreviewPoster: function() {
      return isVideoWallpaper(this.wallpaper) ? readVideoWallpaperPoster(this.wallpaper) : '';
    },
    glassPreviewVideoSrc: function() {
      if (!isVideoWallpaper(this.wallpaper)) return '';
      return /^(?:\/|https?:\/\/)/i.test(this.wallpaper) ? this.wallpaper : '/resources/public/wallpaper/' + this.wallpaper;
    },
    glassPreviewStyle: function() {
      return resolveStaticWallpaper(this.glassPreviewPoster || (isVideoWallpaper(this.wallpaper) ? 'default' : this.wallpaper));
    },
    glassPreviewHint: function() {
      if (this.glassTransparency === 'fully-tinted') return '已选择不透明材质，背景穿透和折射已关闭。';
      if (this.glassPreviewRestriction === 'performance') return '当前性能档已使用不透明材质，滑块保留你的透明度偏好；不是清透效果。';
      if (this.glassPreviewRestriction === 'accessibility') return '系统已要求降低透明度，当前使用不透明材质。';
      if (this.glassPreviewVideoFailed) return '动态预览暂不可用，使用静态背景；桌面壁纸保持不变。';
      // 静态材质模式：没有折射可演，预览只展示着色浓度——所见即所得。
      if (this.glassPreviewStatic) return isVideoWallpaper(this.wallpaper) ? '直接预览当前动态壁纸，材质为静态磨砂；不会改动壁纸。' : '在当前壁纸上预览静态磨砂材质，不叠加折射。';
      if (isVideoWallpaper(this.wallpaper)) return '直接预览当前动态壁纸。玻璃只折射背景，文字保持清晰；不会改动壁纸。';
      return '在当前壁纸上预览真实穿透与折射，透明度调整沿用原设置保存。';
    },
    wallpaper: function() {
      return this.$store.state.settings.wallpaper;
    },
    desktopLayout: function() {
      return this.$store.getters['settings/desktopLayout'];
    },
    notifications: function() {
      return this.$store.state.settings.notifications;
    },
    genderText: function() {
      var gender = this.user.gender;
      if (gender === 'M' || gender === 'male' || gender === '男') return '男';
      if (gender === 'F' || gender === 'female' || gender === '女') return '女';
      return gender || '未设置';
    }
  },
  mounted: function() {
    this.initGlassPreviewEnvironment();
    this.profileForm.net_name = this.user.net_name || '';
    this.loadProfile();
    this.loadAllWallpapers();
    this.autoWallpaper = localStorage.getItem('autoWallpaper') === 'true';
    if (this.autoWallpaper) {
      this.startAutoWallpaper();
    }
    this.fetchVersionInfo();
    this.loadLevelInfo();
    var self = this;
    this._experimentalUnsub = experimental.subscribe(function(list) {
      self.experimentalFeatures = list;
    });
  },
  watch: {
    wallpaper: function() { this.glassPreviewVideoFailed = false; },
    activeNav: function(value) {
      if (value === 'customize') this.$nextTick(this.syncGlassPreviewEnvironment);
      else this.releaseGlassPreviewVideo();
    },
    // 切到「动态」页签后才按视口懒加载缩略图（避免一进设置页就拉全部视频元数据）
    wpTab: function(val) {
      if (val === 'video') this.observeVideoThumbs();
    },
    videoWallpapers: function() {
      if (this.wpTab === 'video') this.observeVideoThumbs();
    }
  },
  beforeDestroy: function() {
    if (this._experimentalUnsub) this._experimentalUnsub();
    this.releaseGlassPreviewVideo();
    if (this._glassPreviewObserver) this._glassPreviewObserver.disconnect();
    if (this._glassPreviewMedia && this._glassPreviewMedia.removeListener) this._glassPreviewMedia.removeListener(this.syncGlassPreviewEnvironment);
    if (this._glassPreviewMotion && this._glassPreviewMotion.removeListener) this._glassPreviewMotion.removeListener(this.syncGlassPreviewEnvironment);
    if (this.autoWallpaperTimer) {
      clearInterval(this.autoWallpaperTimer);
    }
    if (this._wpObserver) {
      this._wpObserver.disconnect();
      this._wpObserver = null;
    }
  },
  methods: {
    releaseGlassPreviewVideo: function() {
      var video = this.$refs.glassPreviewVideo;
      if (!video) return;
      video.pause();
      video.removeAttribute('src');
      video.load();
    },
    initGlassPreviewEnvironment: function() {
      this._glassPreviewMedia = window.matchMedia('(prefers-reduced-transparency: reduce)');
      this._glassPreviewMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (this._glassPreviewMedia.addListener) this._glassPreviewMedia.addListener(this.syncGlassPreviewEnvironment);
      if (this._glassPreviewMotion.addListener) this._glassPreviewMotion.addListener(this.syncGlassPreviewEnvironment);
      this._glassPreviewObserver = new MutationObserver(this.syncGlassPreviewEnvironment);
      this._glassPreviewObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-perf', 'data-glass', 'data-no-motion'] });
      this.syncGlassPreviewEnvironment();
    },
    syncGlassPreviewEnvironment: function() {
      var root = document.documentElement;
      this.glassPreviewRestriction = this._glassPreviewMedia && this._glassPreviewMedia.matches ? 'accessibility' : (root.getAttribute('data-perf') === 'low' || root.getAttribute('data-glass') === 'flat' ? 'performance' : '');
      this.glassPreviewReduceMotion = root.getAttribute('data-no-motion') === 'true' || !!(this._glassPreviewMotion && this._glassPreviewMotion.matches);
      var video = this.$refs.glassPreviewVideo;
      if (video) {
        if (this.glassPreviewReduceMotion) video.pause();
        else if (video.paused) { var play = video.play(); if (play && play.catch) play.catch(function() {}); }
      }
    },
    onGlassPreviewVideoReady: function() { this.syncGlassPreviewEnvironment(); },
    // 动态壁纸缩略图懒加载：只给进入视口的卡片挂 video src
    observeVideoThumbs: function() {
      var self = this;
      self.$nextTick(function() {
        if (typeof IntersectionObserver === 'undefined') {
          // 无 IntersectionObserver 的老内核：退化为全部加载
          var all = {};
          for (var i = 0; i < self.videoWallpapers.length; i++) all[self.videoWallpapers[i].filename] = true;
          self.videoThumbLoaded = all;
          return;
        }
        if (self._wpObserver) { self._wpObserver.disconnect(); self._wpObserver = null; }
        var cards = self.$el.querySelectorAll('.wp-card[data-vw]');
        if (!cards.length) return;
        self._wpObserver = new IntersectionObserver(function(entries) {
          for (var k = 0; k < entries.length; k++) {
            var en = entries[k];
            if (!en.isIntersecting) continue;
            var fn = en.target.getAttribute('data-vw');
            if (fn && !self.videoThumbLoaded[fn]) {
              self.$set(self.videoThumbLoaded, fn, true);
            }
            self._wpObserver.unobserve(en.target);
          }
        }, { root: null, rootMargin: '200px 0px' });
        for (var c = 0; c < cards.length; c++) self._wpObserver.observe(cards[c]);
      });
    },
    goMyProfile: function() {
      var uid = this.user && this.user.user_id;
      if (!uid) {
        this.$store.commit('toast/SHOW_TOAST', { message: '登录信息未就绪，请稍后再试', type: 'error' });
        return;
      }
      this.$router.push('/profile/' + uid);
    },
    saveProfile: function() {
      var self = this;
      var name = (self.profileForm.net_name || '').trim();
      if (!name) {
        self.$store.commit('toast/SHOW_TOAST', { message: '网名不能为空', type: 'error' });
        return;
      }
      self.saving = true;
      // 设置页现在只管身份基础信息，就只有网名需要落库；
      // 其余资料由个人主页的「编辑资料」面板维护（client/src/components/ProfileEditor.vue）
      api.patch('/user/profile', { net_name: name })
        .then(function() {
          var updated = Object.assign({}, self.user, { net_name: name });
          self.$store.commit('auth/SET_USER', updated);
          self.$store.commit('toast/SHOW_TOAST', { message: '已保存', type: 'success' });
        })
        .catch(function(err) {
          var resp = err.response && err.response.data;
          self.$store.commit('toast/SHOW_TOAST', { message: (resp && resp.message) || '保存失败', type: 'error' });
        })
        .finally(function() {
          self.saving = false;
        });
    },
    loadProfile: function() {
      var self = this;
      self.profileLoading = true;
      // 只取「在社区显示真实姓名」这一个还留在设置页的隐私开关；
      // 其余资料交给个人主页的编辑面板自己拉，两边不重复请求
      api.get('/community/profile')
        .then(function(response) {
          var data = response.data && response.data.data;
          if (data) {
            var privacy = data.privacy_settings || {};
            self.privacyCustomize.showRealName = !privacy.hide_real_name;
          }
        })
        .catch(function() {
          // silently ignore, use defaults
        })
        .finally(function() {
          self.profileLoading = false;
        });
    },
    changePassword: function() {
      var self = this;
      if (!self.securityForm.current_password) {
        self.$store.commit('toast/SHOW_TOAST', { message: '请输入当前密码', type: 'error' });
        return;
      }
      if (!self.securityForm.new_password) {
        self.$store.commit('toast/SHOW_TOAST', { message: '请输入新密码', type: 'error' });
        return;
      }
      if (self.securityForm.new_password.length < 6) {
        self.$store.commit('toast/SHOW_TOAST', { message: '新密码至少6位', type: 'error' });
        return;
      }
      if (self.securityForm.new_password !== self.securityForm.confirm_password) {
        self.$store.commit('toast/SHOW_TOAST', { message: '两次密码不一致', type: 'error' });
        return;
      }
      self.saving = true;
      api.post('/user/change-password', {
        current_password: self.securityForm.current_password,
        new_password: self.securityForm.new_password,
        confirm_password: self.securityForm.confirm_password
      })
        .then(function() {
          self.securityForm = { current_password: '', new_password: '', confirm_password: '' };
          self.$store.commit('toast/SHOW_TOAST', { message: '密码修改成功', type: 'success' });
        })
        .catch(function(err) {
          var resp = err.response && err.response.data;
          var msg = (resp && resp.message) || '修改失败';
          self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
        })
        .finally(function() {
          self.saving = false;
        });
    },
    setTheme: function(theme) {
      this.$store.commit('settings/SET_THEME', theme);
      var name = theme;
      try {
        var t = getThemeEngine().getTheme(theme);
        if (t && t.name) name = t.name;
      } catch (e) {}
      this.$store.commit('toast/SHOW_TOAST', { message: '主题已切换为' + name, type: 'success' });
      api.post('/user/settings', { theme: theme }).catch(function() {});
    },
    setGlassTransparency: function(val) {
      this.$store.dispatch('settings/setGlassTransparency', val);
      var name = '';
      for (var i = 0; i < this.glassChoices.length; i++) {
        if (this.glassChoices[i].id === val) name = this.glassChoices[i].name;
      }
      this.$store.commit('toast/SHOW_TOAST', { message: '玻璃透明度已切换为' + name, type: 'success' });
    },
    onGlassTransparencyInput: function(event) {
      var index = Number(event.target.value);
      if (!isFinite(index)) return;
      index = Math.max(0, Math.min(4, Math.round(index)));
      var choice = this.glassChoices[index];
      if (choice.id !== this.glassTransparency) this.setGlassTransparency(choice.id);
    },
    toggleExperimental: function(id, on) {
      experimental.setEnabled(id, on);
      var item = null;
      for (var i = 0; i < this.experimentalFeatures.length; i++) {
        if (this.experimentalFeatures[i].id === id) item = this.experimentalFeatures[i];
      }
      this.$store.commit('toast/SHOW_TOAST', {
        message: (item ? item.name : '功能') + (on ? ' 已开启' : ' 已关闭'),
        type: 'success'
      });
    },
    // 内置壁纸预览统一走缩略图：原先把路径塞进 background 简写，浏览器判为无效值，
    // 十张预览其实是空白；改用 backgroundImage + /thumbs/*.webp 后既能正常显示，
    // 又把设置页首屏的壁纸流量从约 8MB 降到约 160KB（桌面仍用全尺寸原图）。
    builtinPreviewStyle: function(item) {
      var thumb = wallpaperThumb(item.gradient);
      if (thumb) {
        return { backgroundImage: 'url(' + thumb + ')', backgroundSize: 'cover', backgroundPosition: 'center' };
      }
      return { background: item.gradient };
    },
    setWallpaper: function(wallpaper) {
      this.$store.commit('settings/SET_WALLPAPER', wallpaper);
      this.$store.commit('toast/SHOW_TOAST', { message: '壁纸已更换', type: 'success' });
      var self = this;
      api.post('/user/settings', { wallpaper: wallpaper }).catch(function() {});
    },
    setDesktopLayout: function(layout) {
      this.$store.commit('settings/SET_DESKTOP_LAYOUT', layout);
      this.$store.commit('toast/SHOW_TOAST', { message: '桌面布局已切换', type: 'success' });
    },
    // 重置桌面布局：通过 $modal 二次确认后调用 desktop store 重置
    resetDesktopLayout: function() {
      var self = this;
      if (self.$modal && self.$modal.confirm) {
        self.$modal.confirm({
          title: '重置桌面布局',
          message: '将清除所有图标位置、文件夹和分页，恢复默认布局。确定继续吗？',
          confirmText: '重置',
          cancelText: '取消'
        }).then(function(result) {
          // 取消时不执行（confirm 的取消走 resolve(false)，不会进 catch）
          if (!result) return;
          self._performResetDesktop();
        }).catch(function() {});
      } else {
        // 降级：无 $modal 时直接重置
        self._performResetDesktop();
      }
    },
    _performResetDesktop: function() {
      var self = this;
      // 获取已启用应用列表（与 Desktop.vue loadEnabledApps 逻辑一致）
      api.get('/system/app-control').then(function(response) {
        var data = response.data.data || {};
        var enabledApps = data.enabled_apps || [];
        self.$store.dispatch('desktop/resetLayout', enabledApps);
        self.$store.commit('toast/SHOW_TOAST', { message: '桌面布局已重置', type: 'success' });
      }).catch(function() {
        // 降级：用 APP_REGISTRY 全部应用名
        var allApps = APP_REGISTRY.map(function(app) { return app.name; });
        self.$store.dispatch('desktop/resetLayout', allApps);
        self.$store.commit('toast/SHOW_TOAST', { message: '桌面布局已重置', type: 'success' });
      });
    },
    loadAllWallpapers: function() {
      var self = this;
      self.wallpaperLoading = true;
      api.get('/assets/wallpapers').then(function(response) {
        var data = response.data.data || {};
        self.staticWallpapers = data.wallpapers || [];
        self.videoWallpapers = data.videos || [];
      }).catch(function() {}).finally(function() {
        self.wallpaperLoading = false;
      });
    },
    toggleAutoWallpaper: function() {
      localStorage.setItem('autoWallpaper', this.autoWallpaper ? 'true' : 'false');
      if (this.autoWallpaper) {
        this.startAutoWallpaper();
      } else {
        if (this.autoWallpaperTimer) {
          clearInterval(this.autoWallpaperTimer);
          this.autoWallpaperTimer = null;
        }
      }
    },
    startAutoWallpaper: function() {
      var self = this;
      // 旧预设 id 仍可供已保存的设置继续工作；自动轮播只在当前可选的内置壁纸里挑。
      var allWallpapers = WALLPAPER_PRESETS.map(function(item) { return item.id; });
      for (var i = 0; i < self.staticWallpapers.length; i++) {
        allWallpapers.push(self.staticWallpapers[i].url);
      }
      for (var j = 0; j < self.videoWallpapers.length; j++) {
        allWallpapers.push(self.videoWallpapers[j].filename);
      }
      if (allWallpapers.length <= 1) return;
      self.autoWallpaperTimer = setInterval(function() {
        var current = self.$store.state.settings.wallpaper;
        var idx = allWallpapers.indexOf(current);
        var nextIdx = (idx + 1) % allWallpapers.length;
        self.$store.commit('settings/SET_WALLPAPER', allWallpapers[nextIdx]);
      }, 30000);
    },
    savePrivacyCustomize: function() {
      var self = this;
      api.put('/community/profile', {
        privacy_settings: {
          hide_real_name: !self.privacyCustomize.showRealName
        }
      }).then(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '隐私设置已保存', type: 'success' });
        // 重新拉取 profile，刷新 community 模块的 privacy_settings（影响"我的"页 real_name 显示）
        self.$store.dispatch('community/fetchProfile');
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '保存失败，请重试', type: 'error' });
        // 回滚开关状态
        self.privacyCustomize.showRealName = !self.privacyCustomize.showRealName;
      });
    },
    saveNotifications: function() {
      var self = this;
      self.$store.commit('settings/SET_NOTIFICATIONS', self.notifications);
      api.post('/user/settings', { notifications: self.notifications }).then(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '通知设置已保存', type: 'success' });
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '通知设置保存失败，请重试', type: 'error' });
      });
    },
    // Data management methods
    // 刷新页面：仅重新加载以获取最新网页内容，不清除任何本地数据（区别于清除缓存）
    refreshPage: function() {
      window.location.reload();
    },
    clearCache: function() {
      var self = this;
      self.$modal.confirm({
        title: '清除缓存',
        message: '将清除所有本地缓存数据并刷新页面，不会影响您的账户信息。确定继续？',
        confirmText: '确定清除',
        cancelText: '取消'
      }).then(function(result) {
        if (!result) return;

        var keepKeys = ['token', 'user', 'theme', 'wallpaper', 'autoWallpaper', 'glassTransparency'];
        var allKeys = Object.keys(localStorage);
        for (var i = 0; i < allKeys.length; i++) {
          if (keepKeys.indexOf(allKeys[i]) === -1) {
            localStorage.removeItem(allKeys[i]);
          }
        }

        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.getRegistrations().then(function(registrations) {
            return Promise.all(registrations.map(function(reg) {
              return reg.unregister();
            }));
          }).then(function() {
            if ('caches' in window) {
              return caches.keys().then(function(names) {
                return Promise.all(names.map(function(name) {
                  return caches.delete(name);
                }));
              });
            }
            return Promise.resolve();
          }).then(function() {
            window.location.reload(true);
          }).catch(function() {
            window.location.reload(true);
          });
        } else {
          if ('caches' in window) {
            caches.keys().then(function(names) {
              for (var j = 0; j < names.length; j++) {
                caches.delete(names[j]);
              }
            }).catch(function() {});
          }
          window.location.reload(true);
        }
      }).catch(function() {});
    },
    logout: function() {
      var self = this;
      self.$modal.confirm({
        title: '切换账号 / 退出登录',
        message: '退出当前账号后可在登录页输入其他账号（含跨班账号）登录，是否继续？',
        confirmText: '退出',
        cancelText: '取消'
      }).then(function(result) {
        if (result) {
          self.$store.dispatch('auth/logout').then(function() {
            self.$router.push({ name: 'Login' });
          }).catch(function() {
            self.$router.push({ name: 'Login' });
          });
        }
      }).catch(function() {});
    },
    fetchVersionInfo: function() {
      var self = this;
      api.get('/system/version')
        .then(function(response) {
          var data = response.data && response.data.data;
          if (data) {
            self.versionInfo.version = data.version || self.versionInfo.version;
            self.versionInfo.changelog = data.changelog || '';
            self.versionInfo.changelogLines = self.parseChangelog(data.changelog);
          }
        })
        .catch(function() {
          // 使用构建时注入的 __APP_VERSION__ 作为回退
        });
    },
    parseChangelog: function(text) {
      if (!text) return [];
      // changelog 是多行文本，按行分割
      var lines = text.split('\n');
      var result = [];
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (line) result.push(line);
      }
      return result;
    },
    // 手动检查更新
    checkForUpdate: function() {
      var self = this;
      if (self.updateChecking) return;
      self.updateChecking = true;
      updateChecker.checkForUpdate().then(function(result) {
        self.updateChecking = false;
        if (result && result.needsUpdate) {
          self.$store.commit('toast/SHOW_TOAST', {
            message: '发现新版本 ' + result.serverVersion + '，请刷新页面获取更新',
            type: 'info'
          });
          // 刷新 changelog 显示
          self.fetchVersionInfo();
        } else {
          self.$store.commit('toast/SHOW_TOAST', {
            message: '已是最新版本 ' + self.versionInfo.version,
            type: 'success'
          });
        }
      }).catch(function() {
        self.updateChecking = false;
        self.$store.commit('toast/SHOW_TOAST', { message: '检查更新失败，请稍后重试', type: 'error' });
      });
    },
    formatDate: function(dateStr) {
      if (!dateStr) return '';
      var date = new Date(dateStr);
      var y = date.getFullYear();
      var m = (date.getMonth() + 1).toString().padStart(2, '0');
      var d = date.getDate().toString().padStart(2, '0');
      return y + '-' + m + '-' + d;
    },
    loadLevelInfo: function() {
      var self = this;
      api.get('/level/info').then(function(response) {
        var data = response.data && response.data.data;
        if (data) {
          self.levelInfo = {
            level: data.level || 0,
            exp: data.exp || 0,
            show_level_community: !!data.show_level_community,
            show_level_chat: !!data.show_level_chat,
            exp_progress: data.exp_progress || { current: 0, needed: 100, percentage: 0 },
            next_level_exp: data.next_level_exp || 100,
            level_thresholds: data.level_thresholds || [],
            daily_exp_earned: data.daily_exp_earned || 0,
            daily_exp_cap: data.daily_exp_cap || 100,
            login_streak: data.login_streak || 0,
            max_login_streak: data.max_login_streak || 0,
            streak_bonus: data.streak_bonus || 0
          };
          self.dailyLoginClaimed = !!data.daily_login_claimed;
        }
      }).catch(function() {
      });
    },
    toggleLevelCommunity: function() {
      var self = this;
      var show = self.levelInfo.show_level_community;
      api.post('/level/settings/community', { show: !show }).then(function() {
        self.levelInfo.show_level_community = !show;
        self.$store.commit('toast/SHOW_TOAST', { message: self.levelInfo.show_level_community ? '已在社区显示等级' : '已隐藏社区等级', type: 'success' });
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '设置失败', type: 'error' });
      });
    },
    toggleLevelChat: function() {
      var self = this;
      var show = self.levelInfo.show_level_chat;
      api.post('/level/settings/chat', { show: !show }).then(function() {
        self.levelInfo.show_level_chat = !show;
        self.$store.commit('toast/SHOW_TOAST', { message: self.levelInfo.show_level_chat ? '已在聊天显示等级' : '已隐藏聊天等级', type: 'success' });
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '设置失败', type: 'error' });
      });
    },
    claimDailyLogin: function() {
      var self = this;
      if (self.dailyLoginLoading) return;
      self.dailyLoginLoading = true;
      api.post('/level/daily-login').then(function(response) {
        var data = response.data;
        if (data && data.message === 'already_claimed') {
          self.dailyLoginClaimed = true;
          self.$store.commit('toast/SHOW_TOAST', { message: '今日已签到', type: 'info' });
        } else {
          var expData = data && data.data;
          self.dailyLoginClaimed = true;
          var msg = '签到成功！获得 ' + (expData && expData.exp_gained ? expData.exp_gained : 0) + ' 经验';
          if (expData && expData.login_streak > 1) {
            msg += '（连续' + expData.login_streak + '天）';
          }
          self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'success' });
          self.loadLevelInfo();
        }
      }).catch(function(err) {
        var resp = err.response && err.response.data;
        var msg = (resp && resp.message) || '签到失败';
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      }).finally(function() {
        self.dailyLoginLoading = false;
      });
    },
    getNextStreakMilestone: function(currentStreak) {
      var milestones = [3, 7, 14, 30, 60, 99];
      for (var i = 0; i < milestones.length; i++) {
        if (currentStreak < milestones[i]) return milestones[i];
      }
      return 99;
    },
  }
};
</script>

<style scoped>
.settings-page {
  position: relative;
  --text-secondary: var(--ci-secondary-text, #62646e);
  --settings-body-size: 15px;
  --settings-caption-size: 13px;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-color);
  color: var(--text-primary);
  font-size: var(--settings-body-size);
  line-height: 1.5;
  overflow: hidden;
}

.settings-page,
.settings-page * {
  box-sizing: border-box;
}

.settings-page button,
.settings-page input {
  font-family: inherit;
}

.settings-body {
  flex: 1;
  display: flex;
  min-width: 0;
  min-height: 0;
}

.settings-sidebar {
  --ios27-sidebar-rgb: 218, 230, 242;
  --ios27-sidebar-alpha: 0.92;
  --ios27-sidebar-blur: 80px;
  --ios27-sidebar-saturate: 0.85;
  /* 保留原有材质参数；与聊天侧栏共用 248px 宽度，面板贴边展开。
     注意：这里保留的只是颜色参数。80px 的 backdrop-filter 已删——侧栏背后是
     页面自己的不透明底色，糊纯色 0 像素作用（chat 侧栏实测），只剩每帧重采样。 */
  width: var(--ios27-sidebar-width, 248px);
  position: relative;
  margin: 0;
  border-radius: 0;
  border-right: 0.5px solid var(--ci-divider, var(--separator-color));
  background: var(--ci-sidebar-bg, rgba(var(--ios27-sidebar-rgb, 218, 230, 242), var(--ios27-sidebar-alpha, 0.92)));
  box-shadow:
    inset -0.5px 0 0 var(--ios27-glass-rim),
    inset 0 1px 0 rgba(255, 255, 255, 0.06);
  padding: 0;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  min-height: 0;
  overflow: hidden;
}

/* AppNavBar 仍负责真实返回行为，只在本页重排其标题和返回控件。 */
.settings-nav-search { position: absolute; z-index: 21; top: calc(12px + env(safe-area-inset-top, 0px)); left: calc(68px + env(safe-area-inset-left, 0px)); right: 12px; display: flex; align-items: center; box-sizing: border-box; height: 44px; padding: 0 12px; border: 1px solid var(--ci-glass-border); border-radius: var(--radius-pill); background: var(--ci-glass-fill); -webkit-backdrop-filter: blur(var(--ci-glass-blur)); backdrop-filter: blur(var(--ci-glass-blur)); }
.settings-nav-search i { margin-right: 8px; color: var(--ci-secondary-text); font-size: 15px; }
.settings-nav-search input { flex: 1; width: 0; min-width: 0; height: 42px; padding: 0; border: 0; background: transparent; color: var(--text-primary); font: inherit; font-size: 15px; }
.settings-nav-search input::placeholder { color: var(--ci-secondary-text); opacity: 1; }
.settings-nav-search input::-webkit-search-cancel-button { display: none; }
.settings-nav-bar {
  display: flex;
  align-items: center;
  min-height: 64px;
  padding: calc(10px + env(safe-area-inset-top, 0px)) 16px 10px calc(16px + env(safe-area-inset-left, 0px));
}

.settings-nav-bar >>> .anb-spacer {
  display: none;
}

.settings-nav-bar >>> .anb-back {
  top: 12px;
  left: 16px;
  width: 44px;
  min-width: 44px;
  height: 44px;
  min-height: 44px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0.5px solid var(--ci-divider, var(--separator-color));
  background: var(--card-bg);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
}

.settings-nav-bar >>> .anb-title-pill {
  position: static;
  height: auto;
  max-width: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  transform: none;
  background: transparent;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  box-shadow: none;
}


.sidebar-nav {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 0 12px 20px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.nav-item + .nav-item {
  margin-top: 4px;
}

.nav-item {
  display: flex;
  align-items: center;
  padding: 8px 12px;
  min-height: 48px;
  border: 0;
  border-radius: var(--ci-radius-row);
  background: transparent;
  font-size: 15px;
  line-height: 22px;
  color: var(--text-primary);
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
  text-align: left;
  width: 100%;
  flex-shrink: 0;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.nav-item:hover {
  background: var(--bg-color);
}

.nav-item:active {
  background: var(--border-color);
}

.nav-item.active {
  background: var(--ci-sidebar-selected, var(--primary-light));
  color: var(--ci-link-text, #0057b8);
  font-weight: 600;
}

.nav-icon-tile {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin-right: 12px;
  border-radius: var(--radius-sm);
  color: #fff;
  background: var(--ci-action-fill);
  box-shadow: inset 0 0.5px 0 rgba(255, 255, 255, 0.28);
  flex-shrink: 0;
}

.nav-icon-security { background: var(--success-color, #248a3d); }
.nav-icon-notifications { background: var(--danger-color, #ff3b30); }
.nav-icon-level { background: var(--warning-color, #ff9500); }
.nav-icon-customize { background: #6854ce; }
.nav-icon-data { background: #248d97; }
.nav-icon-about { background: #727987; }

.nav-icon {
  font-size: 14px;
  text-align: center;
  color: inherit;
}

.nav-label {
  min-width: 0;
  overflow-wrap: break-word;
}

.settings-content {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 28px 24px 40px;
  padding-bottom: calc(40px + env(safe-area-inset-bottom, 0px));
  -webkit-overflow-scrolling: touch;
  scroll-padding-top: 24px;
}

.settings-section {
  max-width: 720px;
  min-width: 0;
  overflow-wrap: break-word;
}

/* 设置总标题只在侧栏出现；内容标题与当前分类一致。 */
.section-title {
  font-size: 24px;
  line-height: 30px;
  font-weight: 700;
  letter-spacing: -0.4px;
  color: var(--text-primary);
  margin: 0 0 20px;
  min-width: 0;
}

.section-title-icon {
  font-size: 13px;
  color: var(--text-secondary);
}

/* 内容分组使用实底，导航玻璃和正文保持清楚的材质层次。 */
.form-card {
  background: var(--card-bg);
  border: none;
  border-radius: var(--ci-radius-group, 20px);
  padding: 0;
  margin: 0 0 20px;
  min-width: 0;
  box-shadow: none;
  overflow: hidden;
}

/* 迁移说明保持可读，长文和操作可自然换行。 */
.moved-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  margin: 0 0 20px;
  padding: 20px;
  border: none;
  border-radius: var(--ci-radius-group, 20px);
  background: var(--primary-lighter);
}

.moved-card-main {
  display: flex;
  align-items: flex-start;
  flex: 1;
  min-width: 0;
  flex-basis: 280px;
  margin: 0 16px 12px 0;
}

.moved-card-icon {
  color: var(--primary-color);
  font-size: 15px;
  margin: 3px 10px 0 0;
  flex-shrink: 0;
}

.moved-card-text strong {
  display: block;
  font-size: 15px;
  line-height: 22px;
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  margin-bottom: 3px;
}

.moved-card-text p {
  margin: 0;
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.55;
}

.moved-card-btn {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  min-height: 44px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--radius-md);
  background: var(--ci-action-fill);
  color: #fff;
  font-size: 15px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  transition: opacity var(--duration-fast) var(--ease-standard);
}
.moved-card-btn:active { opacity: 0.85; }

.moved-card-btn i {
  margin-right: 6px;
}

.moved-card-text {
  min-width: 0;
}

.form-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 64px;
  padding: 10px 20px;
  position: relative;
  /* 按压高亮（iOS grouped list 语义）：按下立即着色、抬起快速褪去 */
  transition: background-color var(--duration-fast) var(--ease-standard);
  -webkit-tap-highlight-color: transparent;
}

.form-row:active {
  background-color: var(--primary-lighter);
}

/* 分隔线从文字起始位置缩进（iOS grouped list 的关键细节：
   通栏线是「表格」，缩进线才是「列表」）。用伪元素而非 border，
   这样末行不用单独清线、hover 背景也不会盖住线。 */
.form-row + .form-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 20px;
  right: 20px;
  height: 0.5px;
  background: var(--ci-divider, var(--separator-color));
  pointer-events: none;
}

.form-label {
  font-size: 15px;
  line-height: 22px;
  color: var(--text-primary);
  font-weight: var(--font-weight-regular);
  display: flex;
  align-items: center;
  margin-right: 20px;
  min-width: 0;
  flex-shrink: 1;
  overflow-wrap: break-word;
}

.form-row-icon {
  font-size: 15px;
  color: var(--text-secondary);
  width: 18px;
  margin-right: 8px;
  flex-shrink: 0;
  text-align: center;
}

.form-row-icon-danger {
  color: var(--danger-color);
}

/* 可编辑值有完整的 44px 触控面；只读值保留安静的右对齐排版。 */
.form-input {
  flex: 1;
  min-width: 0;
  max-width: none;
  min-height: 44px;
  height: auto;
  padding: 10px 12px;
  border: 1px solid var(--ci-divider, var(--separator-color));
  border-radius: var(--ci-radius-row);
  font-size: 16px;
  line-height: 22px;
  color: var(--text-primary);
  background: var(--bg-color);
  text-align: right;
  transition: border-color var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard);
}

.form-input:focus { color: var(--text-primary); }

/* disabled 值：iOS 里是灰色「只读值」，浏览器默认会给它更低的不透明度 + 灰底 */
.form-input:disabled {
  background: transparent;
  border-color: transparent;
  color: var(--text-secondary);
  -webkit-text-fill-color: var(--text-secondary);
  opacity: 1;
  cursor: default;
}

.form-input::placeholder {
  color: var(--text-tertiary);
  text-align: right;
  -webkit-text-fill-color: var(--text-tertiary);
}

.form-hint {
  font-size: 13px;
  line-height: 20px;
  color: var(--text-secondary);
  padding: 8px 20px;
  display: flex;
  align-items: center;
}

.form-hint i {
  margin-right: 6px;
  flex-shrink: 0;
}

.form-hint.hint-error {
  color: var(--danger-color);
}

.hint-icon {
  font-size: 13px;
}

/* 保存动作：作为分组卡片的最后一行（整行主色文字），而不是卡片外挂的胶囊按钮。
   iPadOS 的分组列表里，「动作行」就是列表的一部分。 */
.form-actions {
  margin: 0;
  display: flex;
  border-top: 0.5px solid var(--ci-divider, var(--separator-color));
}

.form-actions .btn-primary {
  flex: 1;
  min-height: 52px;
  height: auto;
  padding: 12px 20px;
  border-radius: 0;
  background: transparent;
  color: var(--primary-color);
  font-size: 15px;
  font-weight: var(--font-weight-semibold);
  box-shadow: none;
  display: flex;
  align-items: center;
  justify-content: center;
}

.form-actions .btn-primary .btn-icon {
  margin-right: 6px;
}

.form-actions .btn-primary:active {
  background: var(--primary-lighter);
}

.form-actions .btn-primary:disabled {
  color: var(--text-tertiary);
  background: transparent;
}

.btn-icon {
  font-size: 15px;
}

.btn-outline {
  padding: 8px 18px;
  min-height: 44px;
  border: 0.5px solid var(--ci-divider, var(--separator-color));
  border-radius: var(--radius-sm);
  font-size: 15px;
  color: var(--text-primary);
  background: transparent;
  cursor: pointer;
  transition: background-color var(--duration-normal) var(--ease-standard), border-color var(--duration-normal) var(--ease-standard), color var(--duration-normal) var(--ease-standard), transform var(--duration-normal) var(--ease-standard), opacity var(--duration-normal) var(--ease-standard), box-shadow var(--duration-normal) var(--ease-standard);
}

.btn-outline:hover {
  border-color: var(--primary-color);
  color: var(--primary-color);
  background: rgba(var(--primary-rgb), 0.05);
}

.btn-outline:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.btn-danger-outline {
  padding: 8px 18px;
  min-height: 44px;
  border: 0.5px solid rgba(var(--danger-rgb), 0.3);
  border-radius: var(--radius-md);
  font-size: 15px;
  color: var(--danger-color);
  background: transparent;
  cursor: pointer;
  transition: background-color var(--duration-normal) var(--ease-standard), border-color var(--duration-normal) var(--ease-standard), color var(--duration-normal) var(--ease-standard), transform var(--duration-normal) var(--ease-standard), opacity var(--duration-normal) var(--ease-standard), box-shadow var(--duration-normal) var(--ease-standard);
}

.btn-danger-outline:hover {
  background: rgba(var(--danger-rgb), 0.06);
  border-color: var(--danger-color);
}

.btn-danger-outline:active {
  transform: scale(0.94);
  opacity: 0.7;
}

/* Toggle Group - iOS Segmented Control */
.toggle-group {
  display: flex;
  flex-wrap: wrap;
  min-width: 0;
  max-width: 100%;
  border-radius: var(--ci-radius-row);
  background: rgba(118, 118, 128, 0.12);
  padding: 2px;
  border: none;
}

.toggle-btn {
  padding: 10px 14px;
  min-width: 44px;
  min-height: 44px;
  font-size: 15px;
  line-height: 22px;
  color: var(--text-primary);
  background: transparent;
  border: none;
  border-radius: var(--ci-radius-row);
  transition: background-color var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard), box-shadow var(--duration-fast) var(--ease-standard);
  flex: 1;
  overflow-wrap: break-word;
  cursor: pointer;
}

/* 扩展主题数量和名称都不固定，换行后仍可完整选择。 */
.theme-row {
  align-items: flex-start;
}

.theme-row > .form-label {
  padding-top: 13px;
  flex-shrink: 0;
}

.theme-options {
  flex: 1;
  justify-content: flex-end;
}

.theme-options .toggle-btn {
  flex: 1 1 auto;
  min-width: 88px;
  max-width: 100%;
}

.toggle-btn:active {
  transform: scale(0.94);
  opacity: 0.85; /* 与全局按钮按压口径一致（0.7 会闪） */
}

.toggle-btn.active {
  background: var(--card-bg);
  color: var(--text-primary);
  font-weight: var(--font-weight-medium);
  box-shadow: var(--shadow-sm);
}

/* 实验性功能：默认关闭，视觉上刻意低调，不与常规设置争夺注意力 */
.experimental-card .form-row {
  margin-bottom: 6px;
}
.experimental-note {
  margin: 0 0 12px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-secondary);
}
.experimental-list {
  display: flex;
  flex-direction: column;
}
.experimental-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 52px;
  padding: 8px 0;
  border-top: 1px solid var(--separator-color);
}
.experimental-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.experimental-name {
  font-size: 14px;
  color: var(--text-primary);
}
.experimental-desc {
  font-size: 12px;
  line-height: 1.4;
  color: var(--text-secondary);
}
.experimental-row .toggle-btn {
  flex: none;
  min-width: 88px;
}
.experimental-row .toggle-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

/* 重置桌面布局按钮（iOS 风格，与 toggle-btn 视觉一致） */
.reset-desktop-btn {
  min-width: 44px;
  min-height: 44px;
  padding: 6px 16px;
  border-radius: var(--radius-xs);
  background: rgba(120,120,128,0.16);
  border: none;
  color: var(--text-primary);
  font-size: 15px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  transition: transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
  -webkit-tap-highlight-color: transparent;
}
.reset-desktop-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

/* 预览和折射使用同一背景坐标，画布只位于胶囊的背景层。 */
.glass-setting {
  padding: 20px;
  border-top: 0.5px solid var(--ci-divider, var(--separator-color));
}

.glass-setting-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-width: 0;
  margin-bottom: 14px;
}

.glass-setting-value {
  flex-shrink: 0;
  padding: 4px 10px;
  border-radius: calc(var(--radius-sm) + 1px);
  background: var(--primary-lighter);
  color: var(--ci-link-text, #0057b8);
  font-size: 13px;
  line-height: 20px;
  font-weight: 600;
}

.settings-glass-preview {
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 152px;
  padding: 24px 16px;
  border-radius: var(--radius-lg);
  overflow: hidden;
  background-color: var(--ci-action-fill);
}
.glass-preview-video { position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }

.settings-glass-pill {
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  width: 310px;
  max-width: 100%;
  min-width: 0;
  min-height: 72px;
  padding: 14px 20px;
  border-radius: var(--ci-radius-control);
  overflow: hidden;
  color: var(--text-primary);
}

.glass-preview-symbol {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  margin-right: 12px;
  flex-shrink: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  font-size: 16px;
}

.glass-preview-text {
  flex: 1;
  min-width: 0;
  font-size: 16px;
  line-height: 22px;
  font-weight: 600;
  overflow-wrap: break-word;
}

.glass-preview-text > span {
  display: block;
  margin-top: 2px;
  font-size: 13px;
  line-height: 18px;
  font-weight: 400;
}

.glass-preview-arrow {
  margin-left: 12px;
  flex-shrink: 0;
  font-size: 13px;
}

.glass-range-control {
  margin-top: 8px;
}

.glass-range {
  display: block;
  width: 100%;
  min-width: 44px;
  height: 44px;
  margin: 0;
  padding: 0;
  background: transparent;
  -webkit-appearance: none;
  appearance: none;
  cursor: pointer;
}

.glass-range::-webkit-slider-runnable-track {
  height: 6px;
  border: 0;
  border-radius: calc(var(--radius-xs) - 1px);
  background: linear-gradient(to right, var(--primary-color) 0%, var(--primary-color) var(--settings-glass-progress), var(--border-color) var(--settings-glass-progress), var(--border-color) 100%);
}

.glass-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 28px;
  height: 28px;
  margin-top: -11px;
  border: 0.5px solid var(--ci-divider, var(--separator-color));
  border-radius: 50%;
  background: var(--card-bg);
  box-shadow: 0 2px 7px rgba(0, 0, 0, 0.18);
  transition: box-shadow var(--duration-fast) var(--ease-standard);
}

.glass-range:active::-webkit-slider-thumb {
  box-shadow: 0 0 0 5px var(--primary-lighter), 0 2px 7px rgba(0, 0, 0, 0.18);
}

.glass-range::-moz-range-track {
  height: 6px;
  border: 0;
  border-radius: calc(var(--radius-xs) - 1px);
  background: var(--border-color);
}

.glass-range::-moz-range-progress {
  height: 6px;
  border-radius: calc(var(--radius-xs) - 1px);
  background: var(--ci-action-fill);
}

.glass-range::-moz-range-thumb {
  width: 28px;
  height: 28px;
  border: 0.5px solid var(--ci-divider, var(--separator-color));
  border-radius: 50%;
  background: var(--card-bg);
  box-shadow: 0 2px 7px rgba(0, 0, 0, 0.18);
}

.glass-range-labels {
  display: flex;
  justify-content: space-between;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 20px;
}

.glass-setting-hint {
  margin: 12px 0 0;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 20px;
  overflow-wrap: break-word;
}

/* Wallpaper Picker */
.wallpaper-card {
  padding-bottom: 16px;
}

.wp-loading {
  text-align: center;
  padding: 20px;
  color: var(--text-secondary);
  font-size: 13px;
}

.wp-tabs {
  display: flex;
  background: rgba(118, 118, 128, 0.12);
  border-radius: var(--radius-sm);
  padding: 2px;
  margin: 0 20px 12px;
  border: none;
}

.wp-tab {
  flex: 1;
  text-align: center;
  padding: 9px 10px;
  min-height: 44px;
  min-width: 0;
  border-radius: var(--radius-xs);
  font-size: 15px;
  font-weight: var(--font-weight-regular);
  color: var(--text-secondary);
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard), box-shadow var(--duration-fast) var(--ease-standard);
  display: flex;
  align-items: center;
  justify-content: center;
  -webkit-user-select: none;
  user-select: none;
  background: transparent;
  border: none;
}

.wp-tab:hover {
  color: var(--text-primary);
}

.wp-tab:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.wp-tab.active {
  background: var(--card-bg);
  color: var(--text-primary);
  font-weight: var(--font-weight-medium);
  box-shadow: var(--shadow-sm);
}

.wp-tab i {
  margin-right: 5px;
  font-size: 13px;
}

.wp-tab-count {
  margin-left: 5px;
  font-size: 13px;
  background: rgba(var(--primary-rgb), 0.12);
  color: var(--ci-link-text, #0057b8);
  padding: 0 5px;
  border-radius: var(--radius-sm);
  line-height: 16px;
  min-width: 16px;
}

.wp-tab.active .wp-tab-count {
  background: rgba(255, 255, 255, 0.3);
}

.wp-list {
  max-height: 320px;
  margin: 0 16px;
  overflow-y: auto;
  overflow-x: hidden;
  border-radius: var(--radius-md);
  border: 0.5px solid var(--ci-divider, var(--separator-color));
  background: var(--bg-color);
  -webkit-overflow-scrolling: touch;
}

.wp-list::-webkit-scrollbar {
  width: 5px;
}

.wp-list::-webkit-scrollbar-track {
  background: transparent;
}

.wp-list::-webkit-scrollbar-thumb {
  background: var(--border-color);
  border-radius: var(--radius-xs);
}

.wp-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-gap: 10px;
  padding: 10px;
}

.wp-card {
  display: block;
  width: 100%;
  min-width: 0;
  padding: 0;
  border-radius: var(--ci-radius-row);
  text-align: left;
  overflow: hidden;
  cursor: pointer;
  border: 2px solid transparent;
  transition: border-color var(--duration-fast) var(--ease-standard), box-shadow var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
  background: var(--card-bg);
}

.wp-card:hover {
  border-color: var(--border-color);
  box-shadow: var(--shadow-sm);
}

.wp-card:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.wp-card.active {
  border-color: var(--primary-color);
  box-shadow: 0 0 0 1px var(--primary-color), 0 2px 12px rgba(var(--primary-rgb), 0.25);
}

.wp-card-preview {
  display: block;
  width: 100%;
  height: 0;
  padding-bottom: 56.25%;
  position: relative;
  object-fit: cover;
  background-size: cover;
  background-position: center;
}

.wp-card-preview-video {
  background: linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%);
  display: flex;
  align-items: center;
  justify-content: center;
}

.wp-video-thumb {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0.5;
}

.wp-video-badge {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1;
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
}

.wp-video-badge i {
  color: rgba(255, 255, 255, 0.9);
  font-size: 13px;
  margin-left: 1px;
}

.wp-card-label {
  padding: 6px 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 44px;
}

.wp-card-name {
  font-size: 13px;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
}

.wp-card-check {
  color: var(--primary-color);
  font-size: 13px;
  flex-shrink: 0;
  margin-left: 4px;
}

.wp-empty {
  text-align: center;
  padding: 32px 16px;
  color: var(--text-secondary);
  font-size: 13px;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.wp-empty > span + span {
  margin-top: 6px;
}

.wp-empty-icon {
  font-size: var(--font-size-title1);
  color: var(--border-color);
  margin-bottom: 4px;
}

.wp-empty-hint {
  font-size: 13px;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}

@media (max-width: 600px) {
  .wp-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .wp-list {
    max-height: 300px;
  }
}

@media (min-width: 1200px) {
  .wp-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .wp-list {
    max-height: 420px;
  }
}

/* Switch */
.switch {
  position: relative;
  display: inline-block;
  width: 56px;
  height: 44px;
  flex-shrink: 0;
}

.switch input {
  position: absolute;
  top: 0;
  left: 0;
  opacity: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  z-index: 1;
  cursor: pointer;
}

.switch-slider {
  position: absolute;
  cursor: pointer;
  top: 6px;
  left: 3px;
  width: 51px;
  height: 31px;
  background: rgba(120, 120, 128, 0.16);
  border-radius: var(--radius-pill);
  transition: background var(--duration-normal) var(--ease-standard);
}

.switch-slider::before {
  content: '';
  position: absolute;
  height: 27px;
  width: 27px;
  left: 2px;
  bottom: 2px;
  background: #FFFFFF;
  border-radius: 50%;
  transition: transform var(--duration-normal) var(--ease-standard);
  box-shadow: var(--shadow-md);
}

.switch input:checked + .switch-slider {
  background: var(--success-color);
}

.switch input:focus + .switch-slider {
  outline: 2px solid var(--ios27-focus-ring-color, var(--primary-color));
  outline-offset: 3px;
}

.switch input:checked + .switch-slider::before {
  transform: translateX(20px);
}

/* Data Management */
.data-info {
  margin: 12px 20px 20px;
  padding: 12px 16px;
  background: var(--bg-color);
  border-radius: var(--radius-md);
  border: 0.5px solid var(--ci-divider, var(--separator-color));
}

.data-info-text {
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.6;
  margin: 0;
  display: flex;
  align-items: flex-start;
}

.data-info-icon {
  font-size: 13px;
  color: var(--primary-color);
  margin-top: 2px;
  margin-right: 8px;
  flex-shrink: 0;
}

/* About */
.about-logo {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 20px 0 24px;
  margin-bottom: 8px;
}

/* 关于页品牌标：浅色卡片上用彩色版标识（logo-mark.png，透明底横向构图 ≈1.25:1）。
   注意：透明底不能再用 border-radius + box-shadow —— 那会沿图片矩形边缘画出阴影；
   改用 filter: drop-shadow，阴影贴合标识轮廓。 */
.about-logo-icon {
  width: 104px;
  height: 83px;
  object-fit: contain;
  margin-bottom: 12px;
  filter: drop-shadow(0 4px 14px rgba(var(--primary-rgb), 0.25));
}

.about-logo-text {
  font-size: var(--font-size-headline);
  font-weight: var(--font-weight-bold);
  color: var(--text-primary);
}

.about-item {
  display: flex;
  justify-content: space-between;
  padding: 16px 20px;
  min-height: 56px;
  align-items: center;
  border-bottom: 0.5px solid var(--ci-divider, var(--separator-color));
}

.about-item:last-of-type {
  border-bottom: none;
}

.about-label {
  font-size: 15px;
  color: var(--text-secondary);
  flex-shrink: 0;
  margin-right: 20px;
}

.about-value {
  font-size: 15px;
  color: var(--text-primary);
  font-weight: var(--font-weight-medium);
  min-width: 0;
  text-align: right;
  overflow-wrap: break-word;
  word-break: break-word;
}

/* 更新日志 */
.about-changelog {
  padding: 16px 20px;
  border-bottom: 0.5px solid var(--ci-divider, var(--separator-color));
}

.about-changelog-title {
  font-size: 15px;
  color: var(--text-secondary);
  font-weight: var(--font-weight-medium);
  margin-bottom: 10px;
}

.about-changelog-list {
  max-height: 160px;
  overflow-y: auto;
}

.about-changelog-line {
  font-size: 13px;
  color: var(--text-primary);
  padding: 4px 0;
  line-height: 1.6;
  overflow-wrap: break-word;
  word-break: break-word;
}

.about-changelog-line::before {
  content: '';
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ci-action-fill);
  margin-right: 8px;
  vertical-align: middle;
  flex-shrink: 0;
}

.about-footer {
  margin-top: 0;
  text-align: center;
  padding: 20px;
  border-top: 0.5px solid var(--ci-divider, var(--separator-color));
}

.check-update-btn {
  margin-bottom: 12px;
}

.about-copyright {
  font-size: 13px;
  color: var(--text-secondary);
  margin: 0;
}

/* Section transition */
/* 等级卡片 */
.level-card {
  display: flex;
  align-items: center;
  padding: 16px;
  background: linear-gradient(135deg, rgba(var(--primary-rgb), 0.06), rgba(var(--primary-rgb), 0.02));
  border-radius: var(--radius-lg);
  margin: 20px 20px 8px;
}

.level-card-icon {
  flex-shrink: 0;
  margin-right: 20px;
}

.level-icon-lg {
  height: 48px;
  width: auto;
}

.level-card-info {
  flex: 1;
  min-width: 0;
}

.level-card-title {
  font-size: var(--font-size-headline);
  font-weight: var(--font-weight-bold);
  color: var(--text-primary);
  margin-bottom: 4px;
}

.level-card-exp {
  font-size: 13px;
  color: var(--text-secondary);
  margin-bottom: 8px;
}

.level-progress-bar {
  width: 100%;
  height: 8px;
  background: var(--border-color);
  border-radius: var(--radius-pill);
  overflow: hidden;
}

.level-progress-fill {
  height: 100%;
  background: linear-gradient(90deg, var(--primary-color), var(--primary-color));
  border-radius: var(--radius-pill);
  /* 规范例外：进度条填充/滚动条，宽度即语义；scaleX 会拉伸圆角胶囊（§5.5.2 形状形变豁免） */
  transition: width var(--duration-slow) var(--ease-standard);
}

/* Form divider */
.form-divider {
  height: 0.5px;
  background: var(--ci-divider, var(--separator-color));
  margin: 8px 0;
}

/* Form input group with privacy toggle */
.form-input-group {
  display: flex;
  align-items: center;
  flex: 1;
  max-width: 360px;
}
.form-input-group > * + * {
  margin-left: 8px;
}

.form-input-group .form-input {
  flex: 1;
  max-width: none;
}

.privacy-toggle {
  width: 44px;
  height: 44px;
  border-radius: var(--radius-md);
  border: 0.5px solid var(--ci-divider, var(--separator-color));
  background: var(--bg-color);
  color: var(--text-secondary);
  font-size: 15px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard), box-shadow var(--duration-fast) var(--ease-standard);
  flex-shrink: 0;
}

.privacy-toggle:hover {
  border-color: var(--primary-color);
  color: var(--primary-color);
  background: rgba(var(--primary-rgb), 0.05);
}

.privacy-toggle:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.privacy-toggle.private {
  color: var(--danger-color);
  border-color: rgba(var(--danger-rgb), 0.3);
  background: rgba(var(--danger-rgb), 0.05);
}

.privacy-toggle.private:hover {
  border-color: var(--danger-color);
  background: rgba(var(--danger-rgb), 0.1);
}

.daily-exp-info {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  flex: 1;
  max-width: 200px;
}

.daily-exp-info > * + * {
  margin-top: 6px;
}

.daily-exp-value {
  font-size: 15px;
  color: var(--text-secondary);
  font-weight: var(--font-weight-medium);
}

.daily-exp-bar {
  width: 100%;
  height: 6px;
  background: var(--border-color);
  border-radius: var(--radius-pill);
  overflow: hidden;
}

.daily-exp-fill {
  height: 100%;
  background: linear-gradient(90deg, var(--warning-color), var(--danger-color));
  border-radius: var(--radius-pill);
  /* 规范例外：进度条填充/滚动条，宽度即语义；scaleX 会拉伸圆角胶囊（§5.5.2 形状形变豁免） */
  transition: width var(--duration-slow) var(--ease-standard);
}

.daily-login-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  min-width: 0;
}

.daily-login-group > * + * {
  margin-left: 8px;
}

.streak-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  background: rgba(var(--warning-rgb), 0.12);
  border-radius: var(--radius-md);
  font-size: 13px;
  font-weight: var(--font-weight-semibold);
  color: var(--warning-color);
}

.streak-info {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  padding: 4px 20px;
  margin: 0 0 8px;
  font-size: 13px;
  color: var(--text-secondary);
}

.streak-info > span {
  margin-right: 8px;
}

.streak-bonus-text {
  color: var(--warning-color);
  font-weight: var(--font-weight-medium);
}

.streak-next-text {
  color: var(--text-tertiary);
}

.exp-rules-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  grid-gap: 8px;
}

.exp-rules-card {
  padding: 20px;
}

.sub-title {
  margin: 0 0 12px;
  font-size: 16px;
  line-height: 22px;
  font-weight: 600;
  color: var(--text-primary);
}

.exp-rule-item {
  display: flex;
  align-items: center;
  min-height: 44px;
  min-width: 0;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-secondary);
  font-size: 13px;
}

.exp-rule-item i {
  color: var(--text-secondary);
  width: 14px;
  margin-right: 8px;
  flex-shrink: 0;
  text-align: center;
  font-size: 13px;
}

.exp-rule-name {
  flex: 1;
  min-width: 0;
  color: var(--text-secondary);
}

.exp-rule-value {
  margin-left: 6px;
  flex-shrink: 0;
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
}

.exp-rules-note {
  margin-top: 8px;
  font-size: 13px;
  color: var(--text-tertiary);
  text-align: center;
  line-height: 20px;
}

.avatar-color-picker {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
}

.avatar-color-picker > * + * {
  margin-left: 6px;
}

/* ========== 头像图片（云盘选取 + 缩放裁选） ========== */
.avatar-image-picker {
  display: flex;
  align-items: flex-start;
}
.avatar-image-picker > * + * {
  margin-left: 14px;
}

.avatar-image-side {
  flex: 1;
  min-width: 0;
}

.avatar-image-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
}

.avatar-image-actions > * + * {
  margin-left: 8px;
}

.avatar-image-btn {
  display: inline-flex;
  align-items: center;
  min-height: 34px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--radius-md, 10px);
  background: var(--ci-action-fill);
  color: #fff;
  font-size: 13px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  transition: opacity var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
}

.avatar-image-btn > * + * {
  margin-left: 6px;
}

.avatar-image-btn:active { transform: scale(0.96); opacity: 0.85; }

.avatar-image-btn--ghost {
  background: var(--primary-lighter);
  color: var(--danger-color);
}

.avatar-image-hint {
  margin: 8px 0 0;
  font-size: 13px;
  color: var(--text-tertiary);
  line-height: 1.6;
}

/* 「我的主页」入口：按钮 + 说明，与头像图片行保持同一套排版 */
.profile-entry {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

.color-swatch {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  cursor: pointer;
  border: 2px solid transparent;
  transition: border-color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
  flex-shrink: 0;
}

.color-swatch:hover {
  transform: scale(1.15);
}

.color-swatch:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.color-swatch.active {
  border-color: var(--text-primary);
  box-shadow: 0 0 0 2px var(--card-bg);
}

.custom-swatch {
  display: flex;
  align-items: center;
  justify-content: center;
  background: conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
  position: relative;
  overflow: hidden;
}

.custom-swatch i {
  font-size: 13px;
  color: #FFFFFF;
  text-shadow: 0 1px 2px rgba(0,0,0,0.5);
  position: relative;
  z-index: 1;
}

.color-input-hidden {
  position: absolute;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
  top: 0;
  left: 0;
}

.color-reset-btn {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 0.5px solid var(--ci-divider, var(--separator-color));
  background: var(--bg-secondary);
  color: var(--text-secondary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
  flex-shrink: 0;
}

.color-reset-btn:hover {
  background: var(--border-color);
}

.color-reset-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

@media (max-width: 768px) {
  .settings-body {
    flex-direction: column;
  }
  .settings-sidebar {
    width: 100%;
    border-right: none;
    border-bottom: 0.5px solid var(--ci-divider, var(--separator-color));
    padding: 0;
    overflow: visible;
    box-shadow: none;
    flex-shrink: 0;
  }
  .settings-nav-bar {
    min-height: 76px;
    padding-top: 16px;
    padding-bottom: 16px;
  }
  .settings-nav-bar >>> .anb-back {
    top: 16px;
  }
  .sidebar-nav {
    flex: none;
    flex-direction: row;
    overflow-x: auto;
    overflow-y: hidden;
    padding: 0 12px 12px;
    -webkit-overflow-scrolling: touch;
  }
  .nav-item {
    width: auto;
    padding: 8px 10px;
    font-size: 15px;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .nav-item + .nav-item {
    margin-top: 0;
    margin-left: 4px;
  }
  .nav-icon-tile {
    margin-right: 8px;
  }
  .nav-label {
    display: inline;
  }
  .settings-content {
    padding: 20px 16px;
  }
  .settings-section {
    max-width: 100%;
  }
  .form-card {
    padding: 0;
  }
  .wallpaper-card {
    padding-bottom: 16px;
  }
  .exp-rules-card {
    padding: 20px;
  }
  .form-row {
    flex-wrap: wrap;
  }
  .form-input {
    max-width: 100%;
  }
  .form-input-group {
    max-width: 100%;
  }
}

@media (max-width: 480px) {
  .settings-content {
    padding: 20px 16px 32px;
    padding-bottom: calc(32px + env(safe-area-inset-bottom, 0px));
  }
  .section-title {
    font-size: 22px;
    line-height: 28px;
    margin-bottom: 16px;
  }
  .form-row > .form-input {
    flex-basis: 100%;
    width: 100%;
    margin-top: 8px;
    text-align: left;
  }
  .form-input::placeholder {
    text-align: left;
  }
  .theme-options {
    flex-basis: 100%;
    margin-top: 8px;
  }
  .theme-row > .form-label {
    padding-top: 0;
  }
  .moved-card-main {
    margin-right: 0;
    flex-basis: 100%;
  }
  .exp-rules-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (min-width: 1025px) {
  .settings-section {
    max-width: 720px;
  }
}

/* ========== 生日确认弹窗 ========== */
.birthday-confirm-modal {
  max-width: 420px;
}

.birthday-confirm-info {
  background: var(--bg-color);
  border-radius: var(--radius-md);
  padding: 16px;
  margin-bottom: 12px;
}

.birthday-confirm-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
}

.birthday-confirm-label {
  font-size: 14px;
  color: var(--text-tertiary);
}

.birthday-confirm-value {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
}

.birthday-confirm-row--new .birthday-confirm-value {
  color: var(--primary-color);
}

.birthday-confirm-arrow {
  text-align: center;
  padding: 4px 0;
  color: var(--text-tertiary);
  font-size: 14px;
}

.birthday-confirm-warn {
  display: flex;
  align-items: flex-start;
  background: rgba(255, 193, 7, 0.1);
  border: 1px solid rgba(255, 193, 7, 0.3);
  border-radius: var(--radius-sm);
  padding: 10px 12px;
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.5;
}

.birthday-confirm-warn > * + * {
  margin-left: 8px;
}

.birthday-confirm-warn i {
  color: #ff9800;
  font-size: 15px;
  flex-shrink: 0;
  margin-top: 1px;
}

.form-hint--warn {
  color: #e67e22;
}

/* ========== 模态框通用样式（与 Notes.vue 一致） ========== */
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal-panel {
  background: var(--card-bg);
  border-radius: var(--radius-lg);
  width: 90%;
  max-width: 480px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.15);
  overflow: hidden;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 0.5px solid var(--ci-divider, var(--separator-color));
}

.modal-title {
  font-size: 17px;
  font-weight: 600;
  display: flex;
  align-items: center;
}

.modal-title > * + * {
  margin-left: 8px;
}

.modal-close {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: var(--bg-color);
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 14px;
}

.modal-body {
  padding: 20px;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  padding: 12px 20px;
  border-top: 0.5px solid var(--ci-divider, var(--separator-color));
}

.modal-footer > * + * {
  margin-left: 8px;
}

/* ========== 生日输入禁用态 ==========
   已并入上方 .form-input:disabled（透明底、灰色文字）。
   这里不再重复定义 background —— 上一版在这里写 var(--bg-color)，
   会把「右对齐的值文本」重新画成一块浅色输入框，破坏 grouped list 观感。 */

/* 切换只做轻量淡入，内容始终由独立滚动区承载。 */
.section-fade-enter-active,
.section-fade-leave-active {
    transition: opacity var(--duration-fast) var(--ease-standard);
}

.section-fade-enter,
.section-fade-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .settings-page *,
  .settings-page *::before,
  .settings-page *::after,
  .settings-nav-bar >>> .anb-back {
    animation: none;
    transition: none;
  }
  .nav-item:active,
  .toggle-btn:active,
  .wp-tab:active,
  .wp-card:active,
  .wp-card:hover,
  .btn-outline:active,
  .btn-danger-outline:active,
  .reset-desktop-btn:active,
  .settings-nav-bar >>> .anb-back:active {
    transform: none;
  }
}

@media (prefers-reduced-transparency: reduce) {
  .settings-sidebar {
    background: var(--sidebar-bg, var(--card-bg));
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
  .settings-glass-pill {
    background: var(--card-bg);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}


/* 仅侧栏的真实标题留在流内；右侧设置阅读区始终从y=0开始。 */
.settings-nav-bar { min-height: 64px; padding-top: 12px; padding-bottom: 8px; }
.settings-nav-bar >>> .anb-back { top: 12px; }

</style>
