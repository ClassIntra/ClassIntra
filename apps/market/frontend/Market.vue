<template>
  <div class="market-page">
    <AppNavBar title="应用市场">
      <!-- 刷新放在右上角工具区，与其他应用的刷新位置一致 -->
      <template slot="actions">
        <button type="button" class="nav-action-btn market-refresh-action" title="刷新目录" aria-label="刷新市场目录" :disabled="loading || actionLoading" @click="loadMarket"><i class="fa-solid fa-rotate" :class="{ spinning: loading }" aria-hidden="true"></i></button>
      </template>
    </AppNavBar>
    <div class="market-content scrollbar-thin">
      <aside class="market-sidebar">
        <!-- 市场源管理与下载源选择同住一个导航带胶囊 -->
        <div class="market-nav-tools">
          <button v-if="isManager" type="button" class="market-nav-manage" title="管理下载源" aria-label="管理市场下载源" @click="openSourcePanel"><i class="fa-solid fa-tower-broadcast" aria-hidden="true"></i></button>
          <select v-model="selectedSource" class="market-nav-source" :title="currentSourceLabel" aria-label="选择应用下载源">
            <option v-for="source in navSources" :key="source.id" :value="source.id">{{ source.label }}</option>
          </select>
        </div>
        <nav class="market-tabs" aria-label="市场分区">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            type="button"
            class="market-tab"
            :class="{ active: activeTab === tab.id }"
            :aria-pressed="activeTab === tab.id ? 'true' : 'false'"
            @click="activeTab = tab.id"
          >
            <i class="fa-solid" :class="tab.icon" aria-hidden="true"></i>
            <span>{{ tab.label }}</span>
            <span v-if="tab.count" class="tab-count">{{ tab.count }}</span>
          </button>
        </nav>
      </aside>
      <main class="market-main scrollbar-thin">
        <div class="market-toolbar">
          <div class="toolbar-row">
            <div class="market-search">
              <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
              <input ref="marketSearchInput" v-model="searchQuery" type="search" aria-label="搜索应用、插件或主题" placeholder="搜索应用、插件或主题" />
            </div>
          </div>
          <!-- 分类筛选：只在「应用」分区、且确实存在多个分组时出现 -->
          <div v-if="activeTab === 'apps' && appGroups.length > 1" class="group-chips" role="group" aria-label="应用分类">
            <button
              type="button"
              class="group-chip"
              :class="{ 'group-chip--active': activeGroup === 'all' }"
              @click="activeGroup = 'all'"
            >全部 <span class="group-count">{{ catalogApps.length }}</span></button>
            <button
              v-for="group in appGroups"
              :key="group.key"
              type="button"
              class="group-chip"
              :class="{ 'group-chip--active': activeGroup === group.key }"
              @click="activeGroup = group.key"
            >{{ group.label }} <span class="group-count">{{ group.count }}</span></button>
          </div>
        </div>

        <div v-if="error" class="market-error" role="alert">
          <i class="fa-solid fa-circle-exclamation"></i>
          <span>{{ error }}</span>
          <button type="button" @click="loadMarket">重试</button>
        </div>

        <div v-if="loading" class="market-loading" role="status" aria-live="polite">
          <div class="spinner"></div>
          <p>正在加载市场目录...</p>
          <small v-if="activeSource">当前尝试：{{ sourceLabel(activeSource) }}</small>
        </div>
        <div v-if="actionStatus" class="market-progress" role="status" aria-live="polite">
          <span class="mini-spinner"></span>
          <span>{{ actionStatus }}</span>
        </div>
        <div v-if="activeSource && !loading && activeSource !== selectedSource" class="market-source-status" role="status">
          <i class="fa-solid fa-cloud-check"></i>
          <span>当前下载源：{{ sourceLabel(activeSource) }}</span>
        </div>

        <template v-if="!loading">
          <!-- 搜索无结果：整页统一提示，避免各分区重复出现空状态 -->
          <div v-if="hasSearchQuery && activeTabMatchCount === 0" class="empty-state search-empty">
            <i class="fa-solid fa-magnifying-glass"></i>
            <p>未找到与「{{ searchQuery }}」匹配的应用或插件</p>
          </div>

          <section v-show="activeTab === 'apps' && showSection(filteredCatalog)" class="market-section" data-section="apps">
            <div class="section-heading">
              <div>
                <h2>可安装应用</h2>
                <span class="section-meta">
                  更新于 {{ catalogUpdatedAt }}
                  <span v-if="verifiedLabel" class="verify-badge" :class="{ ok: catalogVerified === true }">
                    <i class="fa-solid" :class="catalogVerified === true ? 'fa-shield-halved' : 'fa-shield'"></i> {{ verifiedLabel }}
                  </span>
                </span>
              </div>
              <span class="count-badge">{{ filteredCatalog.length }} 个应用</span>
            </div>
            <div v-if="filteredCatalog.length" class="app-grid">
              <article v-for="app in filteredCatalog" :key="app.name" class="app-card catalog-card">
                <div class="app-card-header">
                  <button type="button" class="app-open" :aria-label="'查看 ' + app.label + ' 的详情与权限'" @click="openAppDetail(app)">
                  <span class="app-icon" :style="{ background: iconLoaded[app.name] && !iconErrors[app.name] ? (app.color || 'transparent') : 'var(--ci-sidebar-selected)' }">
                    <span v-if="!app.icon || iconErrors[app.name] || !iconLoaded[app.name]" class="app-monogram" aria-hidden="true">{{ (app.label || app.name || '应').slice(0, 1) }}</span>
                    <img v-if="app.icon && !iconErrors[app.name]" :class="{ 'icon-pending': !iconLoaded[app.name] }" :src="app.icon" :alt="app.label" decoding="async" @load="onIconLoad(app)" @error="onIconError(app)" />
                  </span>
                  <span class="app-title">
                    <span class="app-name">{{ app.label }}</span>
                    <span>{{ app.author || 'ClassIntra 社区' }}</span>
                  </span>
                  </button>
                  <button type="button" class="app-action" :aria-label="(installedMap[app.name] ? '重新安装 ' : '安装 ') + app.label" :disabled="actionLoading === app.name" @click="installApp(app)">
                    <span v-if="actionLoading === app.name" class="mini-spinner"></span>
                    <span v-else>{{ installedMap[app.name] ? '重装' : '获取' }}</span>
                  </button>
                </div>
                <p class="app-description">{{ app.description || '暂无应用描述' }}</p>
                <div class="app-card-footer">
                  <span class="app-version">
                    v{{ app.version || '0.0.0' }}
                    <span v-if="installedMap[app.name]" class="installed-flag"><i class="fa-solid fa-circle-check"></i> 已安装</span>
                  </span>
                  <button type="button" class="catalog-detail" @click="openAppDetail(app)">详情与权限<i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
                </div>
              </article>
            </div>
            <div v-else class="empty-state"><i class="fa-solid fa-store-slash"></i><p>当前市场源暂无应用</p></div>
          </section>

          <section v-show="activeTab === 'apps' && showSection(filteredInstalledApps)" class="market-section installed-section">
            <div class="section-heading sub-heading">
              <h2>已安装应用</h2>
              <span class="installed-heading-actions">
                <button
                  v-if="Object.keys(appUpdateMap).length"
                  type="button"
                  class="secondary-action"
                  :disabled="updateAllLoading"
                  @click="updateAllApps"
                >
                  <span v-if="updateAllLoading" class="mini-spinner"></span>
                  <span v-else><i class="fa-solid fa-rotate"></i> 全部更新（{{ Object.keys(appUpdateMap).length }}）</span>
                </button>
                <span class="count-badge">{{ filteredInstalledApps.length }} 个应用</span>
              </span>
            </div>
            <div v-if="filteredInstalledApps.length" class="installed-list">
              <article v-for="app in filteredInstalledApps" :key="app.name" class="installed-card">
                <div class="app-icon small" :style="{ background: iconLoaded[app.name] && !iconErrors[app.name] ? (app.color || 'transparent') : 'var(--ci-sidebar-selected)' }">
                  <span v-if="!app.icon || iconErrors[app.name] || !iconLoaded[app.name]" class="app-monogram" aria-hidden="true">{{ (app.label || app.name || '应').slice(0, 1) }}</span>
                  <img v-if="app.icon && !iconErrors[app.name]" :class="{ 'icon-pending': !iconLoaded[app.name] }" :src="app.icon" :alt="app.label" decoding="async" @load="onIconLoad(app)" @error="onIconError(app)" />
                </div>
                <div class="installed-info">
                  <div class="installed-title-row">
                    <h3>{{ app.label }}</h3>
                    <span v-if="appUpdateMap[app.name]" class="status-badge updatable">
                      <i class="fa-solid fa-arrow-up"></i> 可更新 v{{ appUpdateMap[app.name] }}
                    </span>
                    <span v-if="app.configMissing && app.configMissing.length" class="status-badge pending-config">
                      <i class="fa-solid fa-triangle-exclamation"></i> 待配置
                    </span>
                    <span class="status-badge" :class="app.enabled === false ? 'disabled' : 'enabled'">
                      {{ app.enabled === false ? '已暂停' : '已启用' }}
                    </span>
                  </div>
                  <p>{{ app.description || '暂无应用描述' }}</p>
                  <span>当前版本 v{{ app.version || '0.0.0' }} · {{ app.author || 'ClassIntra 社区' }}</span>
                  <span v-if="healthMap[app.name]" class="health-line">
                    <i class="fa-solid fa-chart-simple"></i>
                    使用 {{ healthMap[app.name].usage.users }} 人 / {{ healthMap[app.name].usage.opens }} 次
                    <template v-if="healthMap[app.name].errors.total">
                      <i class="fa-solid fa-bug"></i>
                      错误 {{ healthMap[app.name].errors.total }}（24h {{ healthMap[app.name].errors.last24h }}）
                    </template>
                    <template v-else>
                      <i class="fa-solid fa-circle-check"></i> 无错误记录
                    </template>
                  </span>
                  <small v-if="app.enabled === false" class="status-hint">暂停后全班成员都无法使用</small>
                  <small v-else class="status-hint">对全班成员生效</small>
                </div>
                <div class="installed-actions">
                  <button v-if="app.hasConfig" type="button" class="secondary-action" @click="openConfig(app)">
                    <i class="fa-solid fa-sliders"></i> 配置
                  </button>
                  <button v-if="hasSensitive(app)" type="button" class="secondary-action" @click="openPermPanel(app)">
                    <i class="fa-solid fa-lock"></i> 权限
                  </button>
                  <button type="button" class="control-action" :class="app.enabled === false ? 'enable' : 'disable'" :disabled="actionLoading === app.name" @click="toggleApp(app)">
                    <span v-if="actionLoading === app.name" class="mini-spinner"></span>
                    <span v-else>{{ app.enabled === false ? '启用' : '暂停' }}</span>
                  </button>
                  <button type="button" class="secondary-action" :class="{ 'update-available': appUpdateMap[app.name] }" :disabled="actionLoading === app.name" @click="updateApp(app)">
                    <span v-if="actionLoading === app.name" class="mini-spinner"></span>
                    <span v-else><i class="fa-solid fa-arrow-up"></i> 更新</span>
                  </button>
                  <button type="button" class="danger-action" :disabled="actionLoading === app.name" @click="uninstallApp(app)">卸载</button>
                </div>
              </article>
              <!-- 应用配置面板（manifest.config 声明 → 安装时引导填写，值存数据库，保存后即时生效） -->
              <!-- 注意：面板在 v-for 外渲染，configEditing 归属判定用 configEditingIn，禁止引用 v-for 的 app 变量 -->
              <article v-if="configEditing && configEditingIn(installedApps)" :key="'cfg-' + configEditing" class="config-editor">
                <div v-if="configLoading" class="cfg-loading"><span class="mini-spinner"></span> 正在读取配置…</div>
                <template v-else>
                  <div class="cfg-head">
                    <h4><i class="fa-solid fa-sliders"></i> 配置「{{ configLabel }}」</h4>
                    <button type="button" class="cfg-close" @click="closeConfig" aria-label="关闭面板"><i class="fa-solid fa-xmark"></i></button>
                  </div>
                  <p v-if="configMissing.length" class="cfg-warning">
                    <i class="fa-solid fa-triangle-exclamation"></i> 有 {{ configMissing.length }} 项必填配置未完成，应用可能无法正常工作。
                  </p>
                  <div class="cfg-row" v-for="item in configSchema" :key="item.key">
                    <label :for="'cfg-' + item.key">
                      {{ item.label }}<span v-if="item.required" class="cfg-required">*</span>
                      <code class="cfg-key">{{ item.key }}</code>
                    </label>
                    <input v-if="item.type === 'boolean'" type="checkbox" class="cfg-checkbox" :id="'cfg-' + item.key" v-model="configValues[item.key]" />
                    <input v-else class="cfg-input" :id="'cfg-' + item.key"
                           :type="item.type === 'secret' ? 'password' : (item.type === 'number' ? 'number' : 'text')"
                           v-model="configValues[item.key]" :placeholder="configPlaceholder(item)" autocomplete="off" />
                    <small v-if="item.description" class="cfg-desc">{{ item.description }}</small>
                  </div>
                  <div class="cfg-foot">
                    <small class="cfg-hint">配置保存在服务器数据库中，保存后即时生效，无需重启。</small>
                    <button type="button" class="primary-action" :disabled="configSaving" @click="saveConfig">
                      <span v-if="configSaving" class="mini-spinner"></span>
                      <span v-else>保存配置</span>
                    </button>
                  </div>
                </template>
              </article>
            </div>
            <div v-else class="empty-state"><i class="fa-solid fa-box-open"></i><p>暂无已安装的第三方应用</p></div>
          </section>

          <section v-show="activeTab === 'plugins'" class="market-section plugins-section">
            <template v-if="showSection(filteredPlugins)">
              <div class="section-heading">
                <div>
                  <h2>可安装插件</h2>
                  <span class="section-meta">插件为服务端扩展，装好后可在下方随时启用或暂停</span>
                </div>
                <span class="count-badge">{{ filteredPlugins.length }} 个插件</span>
              </div>
              <div v-if="filteredPlugins.length" class="app-grid">
                <article v-for="plugin in filteredPlugins" :key="plugin.name" class="app-card">
                  <div class="app-card-header">
                    <div class="app-icon plugin-icon"><i class="fa-solid fa-plug"></i></div>
                    <div class="app-title">
                      <h3>{{ plugin.label }}</h3>
                      <span>{{ plugin.name }} · v{{ plugin.version || '0.0.0' }}</span>
                    </div>
                  </div>
                  <p class="app-description">{{ plugin.description || '暂无插件描述' }}</p>
                  <div class="app-card-footer">
                    <span class="app-author">
                      {{ plugin.author || 'ClassIntra 社区' }}
                      <span v-if="installedPluginMap[plugin.name]" class="installed-flag"><i class="fa-solid fa-circle-check"></i> 已安装</span>
                    </span>
                    <button type="button" class="app-action" :disabled="actionLoading === plugin.name" @click="installPlugin(plugin)">
                      <span v-if="actionLoading === plugin.name" class="mini-spinner"></span>
                      <span v-else>{{ installedPluginMap[plugin.name] ? '重新安装' : '安装' }}</span>
                    </button>
                  </div>
                </article>
              </div>
              <div v-else class="empty-state"><i class="fa-solid fa-plug"></i><p>当前市场源暂无插件</p></div>
            </template>

            <template v-if="showSection(filteredInstalledPlugins)">
              <div class="section-heading sub-heading">
                <h2>已安装插件</h2>
                <span class="count-badge">{{ filteredInstalledPlugins.length }} 个插件</span>
              </div>
            <div v-if="filteredInstalledPlugins.length" class="installed-list">
              <article v-for="plugin in filteredInstalledPlugins" :key="'ip-' + plugin.name" class="installed-card">
                <div class="app-icon small plugin-icon"><i class="fa-solid fa-plug"></i></div>
                <div class="installed-info">
                  <div class="installed-title-row">
                    <h3>{{ plugin.label }}</h3>
                    <span v-if="pluginUpdateMap[plugin.name]" class="status-badge updatable">
                      <i class="fa-solid fa-arrow-up"></i> 可更新 v{{ pluginUpdateMap[plugin.name] }}
                    </span>
                    <span v-if="plugin.configMissing && plugin.configMissing.length" class="status-badge pending-config">
                      <i class="fa-solid fa-triangle-exclamation"></i> 待配置
                    </span>
                    <span v-if="plugin.canDisable === false" class="status-badge always-on">常开</span>
                    <span v-else class="status-badge" :class="plugin.enabled === false ? 'disabled' : 'enabled'">
                      {{ plugin.enabled === false ? '已暂停' : '已启用' }}
                    </span>
                  </div>
                  <p>{{ plugin.description || '暂无插件描述' }}</p>
                  <span>当前版本 v{{ plugin.version || '0.0.0' }} · {{ plugin.author || 'ClassIntra 社区' }}</span>
                  <small v-if="plugin.canDisable === false" class="status-hint">该插件声明为常开，不可暂停</small>
                  <small v-else-if="plugin.enabled === false" class="status-hint">暂停后插件接口即时下线，无需重启</small>
                  <small v-else class="status-hint">插件接口对全班成员开放</small>
                </div>
                <div class="installed-actions">
                  <!-- 兼容模式使用管理：仅班管 / 管理员可见，只有插件启用时才有会话可管 -->
                  <button v-if="plugin.name === 'web-proxy' && plugin.enabled !== false && isManager" type="button" class="secondary-action" @click="openProxyPanel">
                    <i class="fa-solid fa-users-viewfinder"></i> 管理
                  </button>
                  <button v-if="plugin.hasConfig" type="button" class="secondary-action" @click="openConfig(plugin)">
                    <i class="fa-solid fa-sliders"></i> 配置
                  </button>
                  <button v-if="plugin.canDisable !== false" type="button" class="control-action" :class="plugin.enabled === false ? 'enable' : 'disable'" :disabled="actionLoading === plugin.name" @click="togglePlugin(plugin)">
                    <span v-if="actionLoading === plugin.name" class="mini-spinner"></span>
                    <span v-else>{{ plugin.enabled === false ? '启用' : '暂停' }}</span>
                  </button>
                  <button type="button" class="secondary-action" :class="{ 'update-available': pluginUpdateMap[plugin.name] }" :disabled="actionLoading === plugin.name" @click="updatePlugin(plugin)">
                    <span v-if="actionLoading === plugin.name" class="mini-spinner"></span>
                    <span v-else><i class="fa-solid fa-arrow-up"></i> 更新</span>
                  </button>
                  <button type="button" class="danger-action" :disabled="actionLoading === plugin.name" @click="uninstallPlugin(plugin)">卸载</button>
                </div>
              </article>
              <!-- 插件配置面板（与已安装应用共用 config* 状态） -->
              <article v-if="configEditing && configEditingIn(installedPlugins)" :key="'cfgp-' + configEditing" class="config-editor">
                <div v-if="configLoading" class="cfg-loading"><span class="mini-spinner"></span> 正在读取配置…</div>
                <template v-else>
                  <div class="cfg-head">
                    <h4><i class="fa-solid fa-sliders"></i> 配置「{{ configLabel }}」</h4>
                    <button type="button" class="cfg-close" @click="closeConfig" aria-label="关闭面板"><i class="fa-solid fa-xmark"></i></button>
                  </div>
                  <p v-if="configMissing.length" class="cfg-warning">
                    <i class="fa-solid fa-triangle-exclamation"></i> 有 {{ configMissing.length }} 项必填配置未完成，插件可能无法正常工作。
                  </p>
                  <div class="cfg-row" v-for="item in configSchema" :key="item.key">
                    <label :for="'cfg-' + item.key">
                      {{ item.label }}<span v-if="item.required" class="cfg-required">*</span>
                      <code class="cfg-key">{{ item.key }}</code>
                    </label>
                    <input v-if="item.type === 'boolean'" type="checkbox" class="cfg-checkbox" :id="'cfg-' + item.key" v-model="configValues[item.key]" />
                    <input v-else class="cfg-input" :id="'cfg-' + item.key"
                           :type="item.type === 'secret' ? 'password' : (item.type === 'number' ? 'number' : 'text')"
                           v-model="configValues[item.key]" :placeholder="configPlaceholder(item)" autocomplete="off" />
                    <small v-if="item.description" class="cfg-desc">{{ item.description }}</small>
                  </div>
                  <div class="cfg-foot">
                    <small class="cfg-hint">配置保存在服务器数据库中，保存后即时生效，无需重启。</small>
                    <button type="button" class="primary-action" :disabled="configSaving" @click="saveConfig">
                      <span v-if="configSaving" class="mini-spinner"></span>
                      <span v-else>保存配置</span>
                    </button>
                  </div>
                </template>
              </article>
            </div>
            <div v-else class="empty-state"><i class="fa-solid fa-plug-circle-xmark"></i><p>暂无已安装的插件</p></div>
            </template>
          </section>

          <!-- ===== 主题分区：市场分发的纯数据 JSON 主题包，安装后全班主题选择中立即可见 ===== -->
          <section v-show="activeTab === 'themes' && showSection(filteredThemes)" class="market-section">
            <div class="section-heading">
              <div>
                <h2>可安装主题</h2>
                <span class="section-meta">安装后出现在全班成员的主题选择里；纯数据包，无脚本执行</span>
              </div>
              <span class="count-badge">{{ filteredThemes.length }} 个主题</span>
            </div>
            <div v-if="filteredThemes.length" class="app-grid">
              <article v-for="theme in filteredThemes" :key="theme.name" class="app-card">
                <div class="app-card-header">
                  <div class="app-icon theme-icon" :style="{ background: theme.color || (theme.type === 'dark' ? '#1C1C1E' : '#E8E8ED') }">
                    <i class="fa-solid fa-palette"></i>
                  </div>
                  <div class="app-title">
                    <h3>{{ theme.label }}</h3>
                    <span>{{ theme.name }} · v{{ theme.version || '0.0.0' }}</span>
                  </div>
                </div>
                <p class="app-description">{{ theme.description || '暂无主题描述' }}</p>
                <div class="app-caps">
                  <span class="cap-chip">
                    <i class="fa-solid" :class="theme.type === 'dark' ? 'fa-moon' : 'fa-sun'"></i>{{ theme.type === 'dark' ? '深色' : '浅色' }}
                  </span>
                  <span v-if="themeInstalledMap[theme.name]" class="cap-chip cap-chip-notice"><i class="fa-solid fa-circle-check"></i> 已安装</span>
                </div>
                <div class="app-card-footer">
                  <span class="app-author">{{ theme.author || 'ClassIntra 社区' }}</span>
                  <button type="button" class="app-action" :disabled="actionLoading === theme.name" @click="installTheme(theme)">
                    <span v-if="actionLoading === theme.name" class="mini-spinner"></span>
                    <span v-else>{{ themeInstalledMap[theme.name] ? '重新安装' : '安装' }}</span>
                  </button>
                </div>
              </article>
            </div>
            <div v-else class="empty-state"><i class="fa-solid fa-palette"></i><p>当前市场源暂无主题</p></div>
          </section>

          <section v-show="activeTab === 'themes' && showSection(filteredInstalledThemes)" class="market-section installed-section">
            <div class="section-heading sub-heading">
              <h2>已安装主题</h2>
              <span class="count-badge">{{ filteredInstalledThemes.length }} 个主题</span>
            </div>
            <div v-if="filteredInstalledThemes.length" class="installed-list">
              <article v-for="theme in filteredInstalledThemes" :key="theme.id" class="installed-card">
                <div class="app-icon small theme-icon" :style="{ background: theme.type === 'dark' ? '#1C1C1E' : '#E8E8ED' }">
                  <i class="fa-solid fa-palette"></i>
                </div>
                <div class="installed-info">
                  <div class="installed-title-row">
                    <h3>{{ theme.name }}</h3>
                    <span class="status-badge theme-kind" :class="theme.type === 'dark' ? 'disabled' : 'enabled'">
                      {{ theme.type === 'dark' ? '深色' : '浅色' }}
                    </span>
                  </div>
                  <p>{{ theme.description || '暂无主题描述' }}</p>
                  <span>当前版本 v{{ theme.version || '0.0.0' }} · {{ theme.author || 'ClassIntra 社区' }}</span>
                  <small class="status-hint">全班成员的主题选择里可见</small>
                </div>
                <div class="installed-actions">
                  <button type="button" class="danger-action" :disabled="actionLoading === theme.id" @click="uninstallTheme(theme)">卸载</button>
                </div>
              </article>
            </div>
            <div v-else class="empty-state"><i class="fa-solid fa-palette"></i><p>暂无已安装的市场主题</p></div>
          </section>
        </template>
      </main>
    </div>

    <!-- 应用详情弹窗：截图 / 更新日志 / 完整描述 / 能力清单 -->
    <div v-if="detailApp" class="proxy-overlay" @click.self="closeAppDetail">
      <div ref="detailDialog" class="proxy-panel app-detail-panel" role="dialog" aria-modal="true" tabindex="-1" :aria-label="'应用详情 ' + (detailApp.label || detailApp.name)">
        <div class="proxy-head">
          <div class="proxy-head-text">
            <h3><i class="fa-solid fa-circle-info"></i> {{ detailApp.label || detailApp.name }}</h3>
            <p>v{{ detailApp.version || '0.0.0' }} · {{ detailApp.author || 'ClassIntra 社区' }}</p>
          </div>
          <button type="button" class="proxy-close" @click="closeAppDetail" aria-label="关闭面板"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="app-detail-body">
          <div v-if="detailScreenshots.length" class="detail-screens">
            <img v-for="(src, idx) in detailScreenshots" :key="idx" :src="src" :alt="'截图 ' + (idx + 1)" loading="lazy" decoding="async" />
          </div>
          <p class="detail-desc">{{ detailApp.description || '暂无应用描述' }}</p>
          <div v-if="detailApp.capabilities && detailApp.capabilities.length" class="detail-caps">
            <span v-for="cap in describeCaps(detailApp.capabilities)" :key="cap.name" class="cap-chip" :class="{ 'cap-chip-notice': cap.level === 'notice', 'cap-chip-sensitive': cap.level === 'sensitive' }" :title="cap.description">
              <i class="fa-solid" :class="cap.icon"></i>{{ cap.label }}
            </span>
          </div>
          <div v-if="detailApp.changelog && detailApp.changelog.length" class="detail-changelog">
            <h4><i class="fa-solid fa-list-check"></i> 更新日志</h4>
            <div v-for="(entry, idx) in detailApp.changelog" :key="idx" class="changelog-entry">
              <strong>v{{ entry.version }}</strong>
              <span v-if="entry.date" class="changelog-date">{{ entry.date }}</span>
              <p>{{ entry.notes }}</p>
            </div>
          </div>
        </div>
        <div class="app-detail-foot">
          <button type="button" class="app-action" :disabled="actionLoading === detailApp.name" @click="installApp(detailApp)">
            <span v-if="actionLoading === detailApp.name" class="mini-spinner"></span>
            <span v-else>{{ installedMap[detailApp.name] ? '重新安装' : '安装' }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- 运行时权限：谁授予了哪些敏感能力，可逐条或整应用撤销 -->
    <div v-if="permPanel.open" class="proxy-overlay" @click.self="closePermPanel">
      <div ref="permissionDialog" class="proxy-panel perm-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="应用权限管理">
        <div class="proxy-head">
          <div class="proxy-head-text">
            <h3><i class="fa-solid fa-lock"></i> 权限 · {{ permPanel.label }}</h3>
            <p>敏感能力首次使用时由使用者授权，班管可随时撤销</p>
          </div>
          <button type="button" class="proxy-close" @click="closePermPanel" aria-label="关闭面板"><i class="fa-solid fa-xmark"></i></button>
        </div>

        <div class="perm-body">
          <div v-if="permPanel.loading" class="cfg-loading"><span class="mini-spinner"></span> 正在读取授权…</div>
          <p v-else-if="permPanel.error" class="source-error">{{ permPanel.error }}</p>
          <template v-else>
            <div class="perm-summary">
              <span>已授予 {{ permPanel.total }} 条 · {{ permPanel.users.length }} 人</span>
              <button v-if="permPanel.total" type="button" class="danger-action" :disabled="permPanel.saving" @click="revokePermAll">
                <span v-if="permPanel.saving" class="mini-spinner"></span>
                <span v-else>全部撤销</span>
              </button>
            </div>
            <div v-if="!permPanel.users.length" class="perm-empty">
              <i class="fa-solid fa-shield-halved"></i>
              <p>还没有人授予敏感能力</p>
              <small>应用第一次使用相机 / 麦克风 / 通知时会向使用者弹窗</small>
            </div>
            <ul v-else class="perm-list">
              <li v-for="u in permPanel.users" :key="u.userId">
                <div class="perm-user">
                  <strong>{{ u.name }}</strong>
                  <small>{{ u.userId }} · {{ formatPermTime(u.lastAt) }}</small>
                </div>
                <div class="perm-caps">
                  <span v-for="c in u.capabilities" :key="c.capability" class="cap-chip">
                    {{ capLabel(c.capability) }}
                    <button type="button" class="perm-revoke" :disabled="permPanel.saving" :title="'撤销 ' + u.name + ' 的该项授权'" @click="revokePerm(u.userId, c.capability)" :aria-label="'撤销 ' + u.name + ' 的该项授权'">
                      <i class="fa-solid fa-xmark"></i>
                    </button>
                  </span>
                </div>
              </li>
            </ul>
          </template>
        </div>
      </div>
    </div>

    <!-- 市场源管理：添加第三方自建市场源（管理员） -->
    <div v-if="sourcePanelOpen" class="proxy-overlay" @click.self="closeSourcePanel">
      <div ref="sourceDialog" class="proxy-panel source-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="市场源管理">
        <div class="proxy-head">
          <div class="proxy-head-text">
            <h3><i class="fa-solid fa-tower-broadcast"></i> 市场源</h3>
            <p>内置官方源不可删除；自建源由你主动信任</p>
          </div>
          <button type="button" class="proxy-close" @click="closeSourcePanel" aria-label="关闭面板"><i class="fa-solid fa-xmark"></i></button>
        </div>

        <div class="source-body">
          <ul class="source-list">
            <li v-for="item in sources" :key="item.id">
              <div class="source-info">
                <strong>{{ item.label }}</strong>
                <code>{{ item.id }}</code>
                <small>{{ item.base }}</small>
              </div>
              <span class="source-tag" :class="{ 'source-tag--builtin': item.builtin }">{{ item.builtin ? '内置' : '自定义' }}</span>
              <button v-if="!item.builtin" type="button" class="source-del" :disabled="sourceSaving" @click="removeSource(item)">删除</button>
            </li>
          </ul>

          <div class="source-form">
            <h4>添加新源</h4>
            <label>
              <span>标识（kebab-case）</span>
              <input v-model="sourceDraft.id" type="text" placeholder="my-market" autocomplete="off" />
            </label>
            <label>
              <span>显示名</span>
              <input v-model="sourceDraft.label" type="text" placeholder="我的班级市场" autocomplete="off" />
            </label>
            <label>
              <span>index.json 所在目录（以 / 结尾）</span>
              <input v-model="sourceDraft.base" type="text" placeholder="https://example.com/market/main/" autocomplete="off" />
            </label>
            <p v-if="sourceError" class="source-error">{{ sourceError }}</p>
            <div class="source-actions">
              <button type="button" class="app-action" :disabled="sourceSaving" @click="saveSource">
                <span v-if="sourceSaving" class="mini-spinner"></span>
                <span v-else>添加</span>
              </button>
            </div>
            <p class="source-hint">
              服务端会代拉该地址的 <code>index.json</code> 与安装包，等同于你主动信任该来源；
              内网自建市场也可以填局域网地址。
            </p>
          </div>
        </div>
      </div>
    </div>

    <!-- 兼容模式使用管理浮窗：班管查看谁在用、可断开单个或全部会话 -->
    <div v-if="proxyPanelOpen" class="proxy-overlay" @click.self="closeProxyPanel">
      <div ref="proxyDialog" class="proxy-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="兼容模式使用管理">
        <div class="proxy-head">
          <div class="proxy-head-text">
            <h3><i class="fa-solid fa-users-viewfinder"></i> 兼容模式使用管理</h3>
            <p>查看谁正在使用兼容模式浏览，并可随时断开会话</p>
          </div>
          <button type="button" class="proxy-close" @click="closeProxyPanel" aria-label="关闭面板"><i class="fa-solid fa-xmark"></i></button>
        </div>

        <div class="proxy-meta">
          <span class="proxy-meta-item" :class="{ ok: proxyInfo.running }">
            <i class="fa-solid fa-signal"></i> 代理{{ proxyInfo.running ? '运行中' : '未运行' }}
          </span>
          <span class="proxy-meta-item">
            <i class="fa-solid fa-users"></i> 会话 {{ proxySessions.length }} / {{ proxyInfo.maxSessions || 0 }}
          </span>
          <span class="proxy-meta-item" :class="{ ok: proxyInfo.available }">
            <i class="fa-solid fa-desktop"></i> {{ proxyInfo.available ? '兼容浏览器可用' : '兼容浏览器不可用' }}
          </span>
          <span v-if="proxyVideoInfo" class="proxy-meta-item" :class="{ ok: proxyVideoInfo.enabled }" :title="'视频通道（H.264 云游戏串流）' + (proxyVideoInfo.enabled ? '已启用' : '未启用')">
            <i class="fa-solid fa-film"></i> 视频通道 {{ proxyVideoInfo.enabled ? (proxyVideoInfo.active || 0) + '/' + (proxyVideoInfo.limit || 0) : '未启用' }}
          </span>
        </div>

        <div v-if="proxyError" class="proxy-error">
          <i class="fa-solid fa-triangle-exclamation"></i> {{ proxyError }}
        </div>

        <!-- 可使用者：全班可用 / 仅指定成员（管理员与班管始终可用） -->
        <div class="proxy-access">
          <div class="proxy-access-head">
            <strong><i class="fa-solid fa-user-shield"></i> 可使用者</strong>
            <small>{{ proxyAccessDraft.mode === 'allowlist' ? '仅选中的成员可使用兼容模式' : '全班成员都能使用兼容模式' }}</small>
          </div>
          <div class="proxy-access-modes">
            <button
              type="button"
              class="proxy-mode-btn"
              :class="{ active: proxyAccessDraft.mode === 'all' }"
              @click="setProxyAccessMode('all')"
            >全部成员</button>
            <button
              type="button"
              class="proxy-mode-btn"
              :class="{ active: proxyAccessDraft.mode === 'allowlist' }"
              @click="setProxyAccessMode('allowlist')"
            >仅指定成员</button>
          </div>
          <div v-if="proxyAccessDraft.mode === 'allowlist'" class="proxy-access-body">
            <div class="proxy-user-search">
              <i class="fa-solid fa-magnifying-glass"></i>
              <input
                v-model="proxyUserQuery"
                type="text"
                placeholder="搜索成员昵称 / 姓名 / 学号"
                @input="onProxyUserQuery"
              />
              <span v-if="proxyUserSearching" class="mini-spinner"></span>
            </div>
            <div v-if="proxyUserResults.length" class="proxy-user-results">
              <button
                v-for="user in proxyUserResults"
                :key="user.id"
                type="button"
                class="proxy-user-result"
                :disabled="isProxyUserPicked(user.id)"
                @click="addProxyUser(user)"
              >
                <span class="proxy-user-name">{{ user.name || user.id }}</span>
                <small>{{ user.id }}</small>
                <i class="fa-solid" :class="isProxyUserPicked(user.id) ? 'fa-check' : 'fa-plus'"></i>
              </button>
            </div>
            <div class="proxy-picked">
              <span v-for="user in proxyAccessDraft.users" :key="user.id" class="proxy-picked-chip">
                {{ user.name || user.id }}
                <button type="button" @click="removeProxyUser(user.id)" aria-label="移除"><i class="fa-solid fa-xmark"></i></button>
              </span>
              <small v-if="!proxyAccessDraft.users.length" class="proxy-picked-empty">
                尚未选择成员；管理员与班管始终可用
              </small>
            </div>
          </div>
          <div class="proxy-access-foot">
            <small>保存后立即生效，已在使用的成员不受影响。</small>
            <button
              type="button"
              class="secondary-action"
              :disabled="!proxyAccessDirty || proxyAccessSaving"
              @click="saveProxyAccess"
            >
              <span v-if="proxyAccessSaving" class="mini-spinner"></span>
              <span v-else>保存</span>
            </button>
          </div>
        </div>

        <!-- 云游戏视频通道灰度：决定谁能走 H.264 串流（与「可使用者」相互独立） -->
        <div class="proxy-access proxy-video-access">
          <div class="proxy-access-head">
            <strong><i class="fa-solid fa-film"></i> 云游戏视频通道</strong>
            <small>{{ proxyVideoAccessDraft.enabled ? (proxyVideoAccessDraft.mode === 'allowlist' ? '仅选中的成员走 H.264 串流，其余仍用 JPEG' : '全班成员都能使用 H.264 串流') : '已关闭，全部使用 JPEG。开启后新的兼容会话走 H.264' }}</small>
          </div>
          <!-- 总开关：关闭时下面整块禁用，避免误以为关了还能用 -->
          <label class="proxy-video-switch">
            <input type="checkbox" v-model="proxyVideoAccessDraft.enabled" @change="proxyVideoAccessDirty = true" />
            <span class="proxy-video-switch-track"><span class="proxy-video-switch-dot"></span></span>
            <span class="proxy-video-switch-label">{{ proxyVideoAccessDraft.enabled ? '已启用' : '已关闭' }}</span>
          </label>
          <div class="proxy-access-modes" :class="{ disabled: !proxyVideoAccessDraft.enabled }">
            <button
              type="button"
              class="proxy-mode-btn"
              :class="{ active: proxyVideoAccessDraft.mode === 'all' }"
              :disabled="!proxyVideoAccessDraft.enabled"
              @click="setProxyVideoAccessMode('all')"
            >全部成员</button>
            <button
              type="button"
              class="proxy-mode-btn"
              :class="{ active: proxyVideoAccessDraft.mode === 'allowlist' }"
              :disabled="!proxyVideoAccessDraft.enabled"
              @click="setProxyVideoAccessMode('allowlist')"
            >仅指定成员</button>
          </div>
          <div v-if="proxyVideoAccessDraft.enabled && proxyVideoAccessDraft.mode === 'allowlist'" class="proxy-access-body">
            <div class="proxy-user-search">
              <i class="fa-solid fa-magnifying-glass"></i>
              <input
                v-model="proxyVideoUserQuery"
                type="text"
                placeholder="搜索成员昵称 / 姓名 / 学号"
                @input="onProxyVideoUserQuery"
              />
              <span v-if="proxyVideoUserSearching" class="mini-spinner"></span>
            </div>
            <div v-if="proxyVideoUserResults.length" class="proxy-user-results">
              <button
                v-for="user in proxyVideoUserResults"
                :key="user.id"
                type="button"
                class="proxy-user-result"
                :disabled="isProxyVideoUserPicked(user.id)"
                @click="addProxyVideoUser(user)"
              >
                <span class="proxy-user-name">{{ user.name || user.id }}</span>
                <small>{{ user.id }}</small>
                <i class="fa-solid" :class="isProxyVideoUserPicked(user.id) ? 'fa-check' : 'fa-plus'"></i>
              </button>
            </div>
            <div class="proxy-picked">
              <span v-for="user in proxyVideoAccessDraft.users" :key="user.id" class="proxy-picked-chip">
                {{ user.name || user.id }}
                <button type="button" @click="removeProxyVideoUser(user.id)" aria-label="移除"><i class="fa-solid fa-xmark"></i></button>
              </span>
              <small v-if="!proxyVideoAccessDraft.users.length" class="proxy-picked-empty">
                尚未选择成员；管理员与班管始终可用
              </small>
            </div>
          </div>
          <div class="proxy-access-foot">
            <small>需服务端开启视频总开关后生效；保存后立即生效，正在串流的会话不受影响。</small>
            <button
              type="button"
              class="secondary-action"
              :disabled="!proxyVideoAccessDirty || proxyVideoSaving"
              @click="saveProxyVideoAccess"
            >
              <span v-if="proxyVideoSaving" class="mini-spinner"></span>
              <span v-else>保存</span>
            </button>
          </div>
        </div>

        <div v-if="proxyLoading && !proxySessions.length" class="proxy-empty">
          <span class="mini-spinner"></span> 正在读取使用情况…
        </div>
        <div v-else-if="!proxySessions.length" class="proxy-empty">
          <i class="fa-solid fa-mug-hot"></i>
          <p>当前没有人在使用兼容模式</p>
          <small>普通浏览不占用兼容会话，只有成员点「兼容模式」打开站点时才会出现在这里</small>
        </div>
        <div v-else class="proxy-sessions">
          <article v-for="sess in proxySessions" :key="sess.id" class="proxy-session">
            <div class="proxy-session-main">
              <div class="proxy-session-user">
                <i class="fa-solid fa-user"></i>
                <strong>{{ sess.user && sess.user.name ? sess.user.name : '未知用户' }}</strong>
                <span class="proxy-duration">{{ formatDuration(sess.duration) }}</span>
                <!-- 画面通道：h264 = 云游戏视频串流；jpeg = 兜底逐帧 -->
                <span class="proxy-chip" :class="sess.channel === 'h264' ? 'video' : ''">
                  <i class="fa-solid" :class="sess.channel === 'h264' ? 'fa-film' : 'fa-image'"></i>
                  {{ sess.channel === 'h264' ? 'H.264' : 'JPEG' }}
                </span>
                <span v-if="sess.audioEnabled" class="proxy-chip audio"><i class="fa-solid fa-volume-high"></i> 声音开</span>
                <span v-else class="proxy-chip"><i class="fa-solid fa-volume-xmark"></i> 声音关</span>
              </div>
              <div class="proxy-session-url" :title="sess.url">{{ sess.url }}</div>
            </div>
            <button type="button" class="danger-action" :disabled="proxyClosing === sess.id" @click="closeProxySession(sess)">
              <span v-if="proxyClosing === sess.id" class="mini-spinner"></span>
              <span v-else>断开</span>
            </button>
          </article>
        </div>

        <div class="proxy-foot">
          <small>断开后对应成员需重新打开兼容模式；会话无操作 3 分钟会自动回收。</small>
          <button type="button" class="danger-action" :disabled="proxyClosing === 'all' || !proxySessions.length" @click="closeAllProxySessions">
            <span v-if="proxyClosing === 'all'" class="mini-spinner"></span>
            <span v-else>全部断开</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import AppNavBar from '@/components/AppNavBar.vue';
import { bindControlledDialog, releaseControlledDialogs } from '@/utils/dialog-focus';
import api from '@/utils/api';
import router from '@/router';
import { marketRegistry } from '@/core/market-registry';
import { describeCapabilities, countNotices } from '@shared/capability-catalog';

// 敏感能力的中文名（与服务端 routes/app-permissions.js 的 SENSITIVE 列表保持一致）
var SENSITIVE_CAP_LABELS = {
  'device.camera': '相机',
  'device.microphone': '麦克风',
  'system.notification': '通知',
  'system.clipboard.read': '剪贴板读取'
};
import { escapeHtml } from '@shared/html';

// 应用分组的中文名（index.json 里用 group 字段声明，未知值回退「其他」）
var GROUP_LABELS = { game: '游戏', study: '学习', tool: '工具', life: '生活', other: '其他' };

export default {
  name: 'Market',
  components: { AppNavBar: AppNavBar },
  data: function() {
    return {
      sources: [],
      selectedSource: (function() {
        try { return localStorage.getItem('ci:market-source') || 'gitee'; } catch (e) { return 'gitee'; }
      })(),
      catalogApps: [],
      installedApps: [],
      installedError: false,
      searchQuery: '',
      catalogPlugins: [],
      installedPlugins: [],
      catalogThemes: [],
      installedThemes: [],
      // 目录验签状态：true / 'unsigned' / 'local'
      catalogVerified: 'unsigned',
      // 应用详情弹窗（目录条目：截图/更新日志/完整描述/能力清单）
      detailApp: null,
      // 「全部更新」进行中标记
      updateAllLoading: false,
      catalogUpdatedAt: '',
      activeSource: '',
      loading: true,
      // 当前分区标签：'apps'（应用）| 'plugins'（服务端插件）
      activeTab: 'apps',
      actionLoading: '',
      // 应用/插件配置面板状态（manifest.config 声明）
      configEditing: '',
      configLabel: '',
      configLoading: false,
      configSaving: false,
      configSchema: [],
      configValues: {},
      configConfigured: {},
      configMissing: [],
      // 图标加载失败记录（key: 应用名）→ 回落为占位图标
      iconErrors: {},
      iconLoaded: {},
      actionStatus: '',
      error: '',
      // 兼容模式使用管理浮窗（web-proxy）
      proxyPanelOpen: false,
      proxyLoading: false,
      proxySessions: [],
      proxyInfo: {},
      proxyError: '',
      proxyClosing: '',
      proxyTimer: null,
      // 可使用者设置：服务端已保存值（proxyAccess）与编辑草稿（proxyAccessDraft）
      proxyAccess: { mode: 'all', users: [] },
      proxyAccessDraft: { mode: 'all', users: [] },
      proxyAccessDirty: false,
      proxyAccessSaving: false,
      proxyUserQuery: '',
      proxyUserResults: [],
      proxyUserSearching: false,
      proxyUserTimer: null,
      // 云游戏视频通道（H.264）状态与灰度名单：与「可使用者」相互独立的第二道闸
      proxyVideoInfo: null,
      proxyVideoAccess: { enabled: false, mode: 'all', users: [] },
      proxyVideoAccessDraft: { enabled: false, mode: 'all', users: [] },
      proxyVideoAccessDirty: false,
      proxyVideoSaving: false,
      proxyVideoUserQuery: '',
      proxyVideoUserResults: [],
      proxyVideoUserSearching: false,
      proxyVideoUserTimer: null,
      // 市场源管理（第三方自建源）
      sourcePanelOpen: false,
      sourceSaving: false,
      sourceError: '',
      sourceDraft: { id: '', label: '', base: '' },
      // 应用健康度（安装指标/使用/错误）：仅管理员可见
      healthMap: {},
      // 运行时权限面板（谁授予了哪些敏感能力）
      permPanel: { open: false, app: '', label: '', loading: false, saving: false, error: '', users: [], total: 0 },
      // 分类筛选（应用分区）
      activeGroup: 'all'
    };
  },
  computed: {
    // 导航带只有 136px：源名去掉括号说明，只保留能区分源的最短标识
    navSources: function() {
      return (this.sources || []).map(function (source) {
        var label = String(source.label || '');
        var short = label.replace(/\s*[（(][^）)]*[）)]\s*$/, '').trim();
        // Gitee/GitHub 前缀相同，用括号里的站点名区分才看得懂
        var inside = /[（(]([^）)]+)[）)]\s*$/.exec(label);
        if (inside && /^(gitee|github|gitlab)$/i.test(inside[1].trim())) short = inside[1].trim();
        return { id: source.id, label: short || label || source.id, full: label };
      });
    },
    currentSourceLabel: function() {
      var id = this.selectedSource;
      var hit = this.navSources.filter(function (item) { return item.id === id; })[0];
      return hit ? hit.full : '';
    },
    // 分区标签（应用 / 插件）：count 显示在徽标中
    tabs: function() {
      return [
        { id: 'apps', label: '应用', icon: 'fa-puzzle-piece', count: this.catalogApps.length + this.installedApps.length },
        { id: 'themes', label: '主题', icon: 'fa-palette', count: this.catalogThemes.length + this.installedThemes.length },
        { id: 'plugins', label: '插件', icon: 'fa-plug', count: this.catalogPlugins.length + this.installedPlugins.length }
      ];
    },
    filteredCatalog: function() {
      var self = this;
      var list = this.filterList(this.catalogApps);
      if (self.activeGroup === 'all') return list;
      return list.filter(function (app) {
        return (app.group || 'other') === self.activeGroup;
      });
    },
    // 分组清单（带计数）：顺序按目录里首次出现的顺序，保证稳定
    appGroups: function() {
      var map = {};
      var order = [];
      var apps = this.catalogApps || [];
      for (var i = 0; i < apps.length; i++) {
        var key = apps[i].group || 'other';
        if (!map[key]) {
          map[key] = { key: key, label: GROUP_LABELS[key] || '其他', count: 0 };
          order.push(key);
        }
        map[key].count++;
      }
      return order.map(function (k) { return map[k]; });
    },
    filteredInstalledApps: function() {
      return this.filterList(this.installedApps);
    },
    filteredPlugins: function() {
      return this.filterList(this.catalogPlugins);
    },
    filteredInstalledPlugins: function() {
      return this.filterList(this.installedPlugins);
    },
    installedMap: function() {
      var result = {};
      this.installedApps.forEach(function(app) { result[app.name] = app; });
      return result;
    },
    installedPluginMap: function() {
      var result = {};
      this.installedPlugins.forEach(function(plugin) { result[plugin.name] = plugin; });
      return result;
    },
    // 是否存在搜索关键字（用于全局空状态与分组显隐）
    hasSearchQuery: function() {
      return !!String(this.searchQuery || '').trim();
    },
    // 当前分区在搜索命中的条目总数（用于判断整页是否无结果）
    activeTabMatchCount: function() {
      if (this.activeTab === 'plugins') return this.filteredPlugins.length + this.filteredInstalledPlugins.length;
      if (this.activeTab === 'themes') return this.filteredThemes.length + this.filteredInstalledThemes.length;
      return this.filteredCatalog.length + this.filteredInstalledApps.length;
    },
    // 目录验签徽章文案
    verifiedLabel: function() {
      if (this.catalogVerified === true) return '已验签';
      if (this.catalogVerified === 'local') return '本地源';
      if (this.catalogVerified === 'custom') return '自建源';
      return '未验签';
    },
    filteredThemes: function() {
      return this.filterList(this.catalogThemes);
    },
    filteredInstalledThemes: function() {
      return this.filterList(this.installedThemes);
    },
    themeInstalledMap: function() {
      var result = {};
      this.installedThemes.forEach(function(t) { result[t.id] = t; });
      return result;
    },
    // 详情弹窗：目录条目里的截图走服务器中转代理（同 catalog 图标策略）
    detailScreenshots: function() {
      var app = this.detailApp;
      if (!app || !Array.isArray(app.screenshots)) return [];
      var self = this;
      return app.screenshots.map(function(p) {
        return '/api/market/asset?source=' + encodeURIComponent(self.activeSource || self.selectedSource || 'gitee') +
          '&path=' + encodeURIComponent(p);
      });
    },
    // 已安装应用 → 目录中可更新版本（仅在目录版本更高时记录）
    appUpdateMap: function() {
      return this.buildUpdateMap(this.installedApps, this.catalogApps);
    },
    // 已安装插件 → 目录中可更新版本
    pluginUpdateMap: function() {
      return this.buildUpdateMap(this.installedPlugins, this.catalogPlugins);
    },
    // 班管 / 管理员：兼容模式使用管理入口只对他们展示
    isManager: function() {
      var user = (this.$store && this.$store.state && this.$store.state.auth && this.$store.state.auth.user) || {};
      return user.is_admin === 1 || user.is_admin === true
        || user.is_class_admin === 1 || user.is_class_admin === true
        || user.role === 'officer';
    }
  },
  watch: {
    detailApp: function(value) { bindControlledDialog(this, 'detail', !!value, 'detailDialog', this.closeAppDetail); },
    'permPanel.open': function(value) { bindControlledDialog(this, 'permission', value, 'permissionDialog', this.closePermPanel); },
    sourcePanelOpen: function(value) { bindControlledDialog(this, 'source', value, 'sourceDialog', this.closeSourcePanel); },
    proxyPanelOpen: function(value) { bindControlledDialog(this, 'proxy', value, 'proxyDialog', this.closeProxyPanel); },
    selectedSource: function() {
      // 切源立即重拉目录（不受页面加载态限制——目录请求可重入）；
      // 失败必须显式提示，否则"切了没反应"会被当成切换失灵
      this.loadCatalog().catch(this.handleCatalogError.bind(this));
      try { localStorage.setItem('ci:market-source', this.selectedSource); } catch (e) {}
    }
  },
  mounted: function() {
    this.loadMarket();
  },
  beforeDestroy: function() {
    releaseControlledDialogs(this);
    // 页面切走后停止轮询，避免对已卸载的组件继续写状态
    this.stopProxyPolling();
  },
  methods: {
    // 关键字过滤：按 label / name 匹配，空关键字返回原列表（应用与插件共用）
    filterList: function(list) {
      var q = String(this.searchQuery || '').trim().toLowerCase();
      if (!q) return list;
      return list.filter(function (item) {
        return (item.label || '').toLowerCase().indexOf(q) > -1 || (item.name || '').toLowerCase().indexOf(q) > -1;
      });
    },
    // 搜索时零命中的分组整体隐藏（无搜索关键字时始终显示）
    showSection: function(list) {
      return !this.hasSearchQuery || (Array.isArray(list) && list.length > 0);
    },
    // 语义化版本比较：返回 1（a>b）/ -1（a<b）/ 0（相等）；非法版本按 0 处理
    compareVersion: function(a, b) {
      var pa = String(a || '0').split('.');
      var pb = String(b || '0').split('.');
      var len = Math.max(pa.length, pb.length);
      for (var i = 0; i < len; i++) {
        var na = parseInt(pa[i], 10); if (isNaN(na)) na = 0;
        var nb = parseInt(pb[i], 10); if (isNaN(nb)) nb = 0;
        if (na > nb) return 1;
        if (na < nb) return -1;
      }
      return 0;
    },
    // 构建「可更新」映射：已安装项在目录中存在且目录版本更高时，记录 name → 目录版本
    buildUpdateMap: function(installedList, catalogList) {
      var self = this;
      var catalogMap = {};
      (catalogList || []).forEach(function(item) { catalogMap[item.name] = item; });
      var result = {};
      (installedList || []).forEach(function(item) {
        var latest = catalogMap[item.name];
        if (latest && latest.version && self.compareVersion(latest.version, item.version) > 0) {
          result[item.name] = latest.version;
        }
      });
      return result;
    },
    // 能力清单 → 展示元数据（模板里用，返回 [{name,label,icon,level,description}]）
    describeCaps: function(names) {
      return describeCapabilities(names);
    },
    focusMarketSearch: function() {
      var el = this.$refs.marketSearchInput;
      if (el) { el.focus(); el.scrollIntoView({ block: 'nearest' }); }
    },
    loadMarket: function() {
      var self = this;
      self.loading = true;
      self.error = '';
      Promise.all([self.loadSources(), self.loadInstalled(), self.loadCatalog(), self.loadInstalledPlugins(), self.loadInstalledThemes(), self.loadHealth()]).catch(function(error) {
        self.error = self.getErrorMessage(error, '市场数据加载失败');
      }).finally(function() {
        self.loading = false;
      });
    },
    loadSources: function() {
      var self = this;
      return api.get('/market/sources').then(function(response) {
        var data = response.data && response.data.data;
        self.sources = data && Array.isArray(data.sources) ? data.sources : [];
        if (self.sources.length && !self.sources.some(function(source) { return source.id === self.selectedSource; })) {
          self.selectedSource = self.sources[0].id;
        }
      });
    },
    // ===== 运行时权限（敏感能力授权） =====
    hasSensitive: function(app) {
      var caps = Array.isArray(app && app.capabilities) ? app.capabilities : [];
      for (var i = 0; i < caps.length; i++) {
        if (SENSITIVE_CAP_LABELS[caps[i]]) return true;
        // 父能力覆盖：声明 system.clipboard 的应用同样涉及「剪贴板读取」这项敏感权限
        // （与服务端 routes/app-permissions.js 的 PARENT_CAPABILITY 保持一致）
        if (caps[i] === 'system.clipboard') return true;
      }
      return false;
    },
    capLabel: function(capability) {
      return SENSITIVE_CAP_LABELS[capability] || capability;
    },
    formatPermTime: function(ts) {
      if (!ts) return '';
      var d = new Date(ts);
      return (d.getMonth() + 1) + '/' + d.getDate() + ' ' +
        ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    },
    openPermPanel: function(app) {
      this.permPanel = {
        open: true,
        app: app.name,
        label: app.label || app.name,
        loading: true,
        saving: false,
        error: '',
        users: [],
        total: 0
      };
      this.loadPerms(app.name);
    },
    closePermPanel: function() {
      this.permPanel = { open: false, app: '', label: '', loading: false, saving: false, error: '', users: [], total: 0 };
    },
    loadPerms: function(name) {
      var self = this;
      return api.get('/app-permissions/admin/' + encodeURIComponent(name)).then(function(response) {
        var data = (response.data && response.data.data) || {};
        self.permPanel = Object.assign({}, self.permPanel, {
          loading: false,
          error: '',
          users: Array.isArray(data.users) ? data.users : [],
          total: data.totalGrants || 0
        });
      }).catch(function(error) {
        self.permPanel = Object.assign({}, self.permPanel, {
          loading: false,
          error: (error && error.message) || '读取授权失败'
        });
      });
    },
    revokePerm: function(userId, capability) {
      var self = this;
      self.permPanel.saving = true;
      return api.post('/app-permissions/admin/revoke', {
        name: self.permPanel.app,
        userId: userId,
        capability: capability
      }).then(function() {
        self.permPanel.saving = false;
        self.$store.commit('toast/SHOW_TOAST', { message: '已撤销该项授权', type: 'success' });
        return self.loadPerms(self.permPanel.app);
      }).catch(function(error) {
        self.permPanel.saving = false;
        self.$store.commit('toast/SHOW_TOAST', { message: (error && error.message) || '撤销失败', type: 'error' });
      });
    },
    revokePermAll: function() {
      var self = this;
      self.permPanel.saving = true;
      return api.post('/app-permissions/admin/revoke', { name: self.permPanel.app }).then(function() {
        self.permPanel.saving = false;
        self.$store.commit('toast/SHOW_TOAST', { message: '已撤销全部授权', type: 'success' });
        return self.loadPerms(self.permPanel.app);
      }).catch(function(error) {
        self.permPanel.saving = false;
        self.$store.commit('toast/SHOW_TOAST', { message: (error && error.message) || '撤销失败', type: 'error' });
      });
    },

    // ===== 市场源管理（管理员） =====
    openSourcePanel: function() {
      this.sourceError = '';
      this.sourceDraft = { id: '', label: '', base: '' };
      this.sourcePanelOpen = true;
      this.loadSources().catch(function() {});
    },
    closeSourcePanel: function() {
      this.sourcePanelOpen = false;
      this.sourceError = '';
    },
    saveSource: function() {
      var self = this;
      var draft = self.sourceDraft || {};
      var id = String(draft.id || '').trim();
      var label = String(draft.label || '').trim();
      var base = String(draft.base || '').trim();
      if (!/^[a-z][a-z0-9-]{1,31}$/.test(id)) {
        self.sourceError = '标识需为 kebab-case（小写字母开头，2-32 位）';
        return;
      }
      if (!label) {
        self.sourceError = '显示名不能为空';
        return;
      }
      if (!/^https?:\/\/.+/i.test(base)) {
        self.sourceError = '地址需以 http:// 或 https:// 开头';
        return;
      }
      self.sourceSaving = true;
      self.sourceError = '';
      api.post('/market/sources', { id: id, label: label, base: base }).then(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '市场源已添加', type: 'success' });
        self.sourceDraft = { id: '', label: '', base: '' };
        return self.loadSources();
      }).catch(function(error) {
        self.sourceError = self.getErrorMessage(error, '添加市场源失败');
      }).finally(function() {
        self.sourceSaving = false;
      });
    },
    removeSource: function(item) {
      var self = this;
      if (!item || item.builtin) return;
      if (!window.confirm('删除市场源「' + (item.label || item.id) + '」？已安装的应用不受影响。')) return;
      self.sourceSaving = true;
      api.delete('/market/sources/' + encodeURIComponent(item.id)).then(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '市场源已删除', type: 'success' });
        if (self.selectedSource === item.id) self.selectedSource = 'gitee';
        return self.loadSources().then(function() { return self.loadCatalog(); });
      }).catch(function(error) {
        self.$store.commit('toast/SHOW_TOAST', { message: self.getErrorMessage(error, '删除失败'), type: 'error' });
      }).finally(function() {
        self.sourceSaving = false;
      });
    },
    // 目录加载失败的显式提示（含源名——切源失败与加载失败不再静默）
    handleCatalogError: function(error) {
      this.error = this.getErrorMessage(error, '市场目录加载失败') + '（源：' + (this.selectedSource || '?') + '）';
    },
    loadCatalog: function() {
      var self = this;
      return api.get('/market/catalog?source=' + encodeURIComponent(self.selectedSource || 'local')).then(function(response) {
        var data = response.data && response.data.data;
        var catalog = data && data.catalog;
        self.activeSource = data && data.source ? data.source : self.selectedSource;
        self.catalogApps = catalog && Array.isArray(catalog.apps) ? catalog.apps : [];
        self.catalogPlugins = catalog && Array.isArray(catalog.plugins) ? catalog.plugins : [];
        self.catalogThemes = catalog && Array.isArray(catalog.themes) ? catalog.themes : [];
        self.catalogVerified = data && data.verified !== undefined ? data.verified : 'unsigned';
        self.catalogUpdatedAt = catalog && catalog.updated_at ? self.formatDate(catalog.updated_at) : '';
      });
    },
    // ===== 应用健康度（管理员）=====
    // 端点需要管理员权限；普通成员看不到健康数据，静默跳过（不把 403 显示成错误）
    loadHealth: function() {
      var self = this;
      if (!self.isManager) return Promise.resolve();
      return api.get('/market/app-health').then(function(response) {
        var data = response.data && response.data.data;
        var map = {};
        var list = data && Array.isArray(data.apps) ? data.apps : [];
        list.forEach(function(item) { if (item && item.name) map[item.name] = item; });
        self.healthMap = map;
      }).catch(function() {
        self.healthMap = {};
      });
    },
    loadInstalled: function() {
      var self = this;
      return api.get('/market/installed').then(function(response) {
        var data = response.data && response.data.data;
        self.installedApps = data && Array.isArray(data.apps) ? data.apps : [];
        self.installedError = false;
      }).catch(function(error) {
        // 拉不到 ≠ 没安装应用：保留已有列表，明确报错，不把桌面已装应用显示成空白。
        self.installedError = true;
        self.$store.commit('toast/SHOW_TOAST', {
          message: self.getErrorMessage(error, '已安装应用列表加载失败'), type: 'error'
        });
        return self.installedApps || [];
      });
    },
    installApp: function(app) {
      var self = this;
      var caps = Array.isArray(app.capabilities) ? app.capabilities : [];

      // 无能力声明：保持原有一键安装流程，不额外打扰用户
      if (!caps.length) {
        self.runAction('/market/install', app, '安装成功');
        return;
      }

      // 有能力声明：先展示「这个应用会用到什么」，确认后再安装。
      // 走 $modal.confirm 的 html 能力（原生 DOM 字符串，非 Vue 组件）。
      self.$modal.confirm({
        title: '安装「' + (app.label || app.name) + '」',
        html: self.buildCapabilityHtml(app, caps),
        confirmText: '安装',
        cancelText: '取消'
      }).then(function(confirmed) {
        if (!confirmed || self.actionLoading) return;
        self.runAction('/market/install', app, '安装成功');
      });
    },
    // 渲染能力披露清单（返回 HTML 字符串，供 $modal 使用）
    buildCapabilityHtml: function(app, caps) {
      var items = describeCapabilities(caps);
      var rows = items.map(function(item) {
        var cls = item.level === 'notice' ? 'ci-cap-item ci-cap-notice' : 'ci-cap-item';
        var badge = item.known ? '' : '<span class="ci-cap-unknown">未登记</span>';
        return '<div class="' + cls + '">' +
                 '<i class="fa-solid ' + item.icon + '"></i>' +
                 '<div class="ci-cap-body">' +
                   '<strong>' + escapeHtml(item.label) + badge + '</strong>' +
                   '<span>' + escapeHtml(item.description) + '</span>' +
                 '</div>' +
               '</div>';
      }).join('');

      var noticeCount = countNotices(caps);
      var headNote = noticeCount > 0
        ? '<p class="ci-cap-head">此应用将使用以下能力，其中 <strong>' + noticeCount + '</strong> 项需要你留意：</p>'
        : '<p class="ci-cap-head">此应用将使用以下能力：</p>';

      var version = app.version ? 'v' + app.version : '';
      var author = app.author || 'ClassIntra 社区';
      var meta = '<p class="ci-cap-meta">' + escapeHtml(author) +
                 (version ? ' · ' + escapeHtml(version) : '') + '</p>';

      return '<div class="ci-cap-wrapper">' + headNote + meta +
             '<div class="ci-cap-list">' + rows + '</div>' +
             '<p class="ci-cap-foot">应用安装后即可对全班成员开放。你随时可以在已安装列表中卸载它。</p>' +
             '</div>';
    },
    updateApp: function(app) {
      this.runAction('/market/update', app, '更新成功');
    },
    // ===== 全部更新：把「可更新」的应用逐个更新（顺序执行，避免并发挤压服务器） =====
    updateAllApps: function() {
      var self = this;
      var names = Object.keys(this.appUpdateMap);
      if (!names.length || self.updateAllLoading) return;
      self.$modal.confirm({
        title: '全部更新',
        message: '将更新 ' + names.length + ' 个应用到最新版本（顺序执行，过程中请保持页面打开）。继续吗？',
        confirmText: '开始更新',
        cancelText: '取消'
      }).then(function(confirmed) {
        if (!confirmed) return;
        self.updateAllLoading = true;
        var done = 0;
        var failed = 0;
        function next() {
          var name = names[done];
          self.actionStatus = '正在更新 ' + name + '（' + (done + 1) + '/' + names.length + '）…';
          return api.post('/market/update', { name: name, source: self.selectedSource || 'gitee' })
            .then(function() {
              done += 1;
              if (done < names.length) return next();
            })
            .catch(function() {
              failed += 1;
              done += 1;
              if (done < names.length) return next();
            });
        }
        return next().finally(function() {
          self.updateAllLoading = false;
          self.actionStatus = '';
          return Promise.all([self.loadInstalled(), self.refreshMarketRuntime()]).then(function() {
            self.$store.commit('toast/SHOW_TOAST', {
              message: failed ? ('全部更新完成，' + failed + ' 个失败，详情见页面提示') : ('已更新 ' + names.length + ' 个应用'),
              type: failed ? 'error' : 'success'
            });
          });
        });
      }).catch(function() {});
    },
    // ===== 主题市场 =====
    loadInstalledThemes: function() {
      var self = this;
      return api.get('/market/themes-installed').then(function(response) {
        var data = response.data && response.data.data;
        self.installedThemes = data && Array.isArray(data.themes) ? data.themes : [];
      });
    },
    installTheme: function(theme) {
      var self = this;
      if (self.actionLoading) return;
      self.actionLoading = theme.name;
      self.error = '';
      self.actionStatus = '正在下载并校验主题…';
      api.post('/market/install-theme', { name: theme.name, source: self.selectedSource || 'gitee' }).then(function() {
        return self.loadInstalledThemes();
      }).then(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '主题安装成功，全班成员的主题选择里立即可见', type: 'success' });
      }).catch(function(error) {
        self.error = self.getErrorMessage(error, '主题安装失败');
      }).finally(function() {
        self.actionLoading = '';
        self.actionStatus = '';
      });
    },
    uninstallTheme: function(theme) {
      var self = this;
      var using = self.$store.state.settings.theme === theme.id;
      self.$modal.confirm({
        title: '卸载主题「' + (theme.name || theme.id) + '」',
        message: using ? '当前正在使用该主题，卸载后会回退到默认浅色主题。确定继续吗？' : '卸载后全班成员的主题选择中将不再出现该主题。确定继续吗？',
        confirmText: '卸载',
        cancelText: '取消'
      }).then(function(confirmed) {
        if (!confirmed || self.actionLoading) return;
        self.actionLoading = theme.id;
        self.error = '';
        api.post('/market/uninstall-theme', { name: theme.id }).then(function() {
          return self.loadInstalledThemes();
        }).then(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '主题已卸载', type: 'success' });
        });
      }).catch(function(error) {
        if (error) self.error = self.getErrorMessage(error, '主题卸载失败');
      }).finally(function() {
        self.actionLoading = '';
      });
    },
    // ===== 应用详情弹窗（截图 / 更新日志 / 完整描述 / 能力清单） =====
    openAppDetail: function(app) {
      this.detailApp = app;
    },
    closeAppDetail: function() {
      this.detailApp = null;
    },
    toggleApp: function(app) {
      var self = this;
      var enabled = app.enabled === false;
      var message = enabled ? '启用后全班成员都可以使用此应用。' : '暂停后全班成员都将无法使用此应用。';
      self.$modal.confirm({
        title: enabled ? '启用应用' : '暂停应用',
        message: message,
        confirmText: enabled ? '启用' : '暂停',
        cancelText: '取消'
      }).then(function(confirmed) {
        if (!confirmed || self.actionLoading) return;
        self.actionLoading = app.name;
        self.error = '';
        return api.put('/admin/app-control/' + encodeURIComponent(app.name), { enabled: enabled })
          .then(function() {
            app.enabled = enabled;
            self.$store.commit('toast/SHOW_TOAST', { message: enabled ? '应用已启用，全班已同步' : '应用已暂停，全班已同步', type: 'success' });
            return self.refreshMarketRuntime();
          });
      }).catch(function(error) {
        if (error) self.error = self.getErrorMessage(error, enabled ? '启用失败' : '暂停失败');
      }).finally(function() {
        self.actionLoading = '';
      });
    },
    // 启用/暂停服务端插件（走 /market/plugin-toggle，请求期闸门即时生效）
    togglePlugin: function(plugin) {
      var self = this;
      var enabled = plugin.enabled === false;
      self.$modal.confirm({
        title: enabled ? '启用插件' : '暂停插件',
        message: enabled ? '启用后插件后端接口立即恢复对外服务。' : '暂停后插件后端接口立即下线，无需重启服务器。',
        confirmText: enabled ? '启用' : '暂停',
        cancelText: '取消'
      }).then(function(confirmed) {
        if (!confirmed || self.actionLoading) return;
        self.actionLoading = plugin.name;
        self.error = '';
        return api.post('/market/plugin-toggle', { name: plugin.name, enabled: enabled })
          .then(function() {
            plugin.enabled = enabled;
            self.$store.commit('toast/SHOW_TOAST', { message: enabled ? '插件已启用' : '插件已暂停', type: 'success' });
            return self.loadInstalledPlugins();
          });
      }).catch(function(error) {
        if (error) self.error = self.getErrorMessage(error, enabled ? '启用失败' : '暂停失败');
      }).finally(function() {
        self.actionLoading = '';
      });
    },
    uninstallApp: function(app) {
      var self = this;
      self.$modal.confirm({ title: '卸载应用', message: '确定要卸载“' + app.label + '”吗？', confirmText: '卸载', cancelText: '取消' }).then(function(confirmed) {
        if (confirmed) self.runAction('/market/uninstall', app, '卸载成功');
      }).catch(function() {});
    },
    // ========== 服务端插件 ==========
    loadInstalledPlugins: function() {
      var self = this;
      // 旧版服务端无此端点时静默降级（插件目录为可选能力）
      return api.get('/market/plugins-installed').then(function(response) {
        var data = response.data && response.data.data;
        self.installedPlugins = data && Array.isArray(data) ? data : [];
      }).catch(function() {});
    },
    installPlugin: function(plugin) {
      var self = this;
      self.$modal.confirm({
        title: '安装插件「' + (plugin.label || plugin.name) + '」',
        message: '插件将以服务端扩展方式安装并热挂载后端接口。注意：市场分发的插件暂不支持前端页面，插件清单中的 frontend 声明不会生效——如需前端集成请在主仓内完成（详见 docs/ecosystem-design.md 的四类模块定位）。',
        confirmText: '安装',
        cancelText: '取消'
      }).then(function(confirmed) {
        if (confirmed) self.runPluginAction('/market/install-plugin', plugin, '插件安装成功');
      }).catch(function() {});
    },
    uninstallPlugin: function(plugin) {
      var self = this;
      self.$modal.confirm({ title: '卸载插件', message: '确定要卸载插件「' + plugin.label + '」吗？其后端接口将立即下线。', confirmText: '卸载', cancelText: '取消' }).then(function(confirmed) {
        if (confirmed) self.runPluginAction('/market/uninstall-plugin', plugin, '插件卸载成功');
      }).catch(function() {});
    },
    // 更新插件：向市场源重新拉取该插件最新版本并热替换后端路由
    updatePlugin: function(plugin) {
      this.runPluginAction('/market/install-plugin', plugin, '插件更新成功');
    },
    runPluginAction: function(endpoint, plugin, successMessage) {
      var self = this;
      if (self.actionLoading) return;
      self.actionLoading = plugin.name;
      self.actionStatus = '正在下载并校验插件…';
      self.error = '';
      api.post(endpoint, { name: plugin.name, source: self.selectedSource || 'gitee' }).then(function(response) {
        var result = response.data && response.data.data;
        var note = result && result.requiresRebuild ? '（含 frontend 声明：市场插件的前端暂不生效，需主仓集成）' : '';
        return Promise.all([self.loadInstalledPlugins(), self.loadCatalog()]).then(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: successMessage + note, type: 'success' });
          self.promptMissingConfig(result);
        });
      }).catch(function(error) {
        self.error = self.getErrorMessage(error, successMessage.replace('成功', '失败'));
      }).finally(function() {
        self.actionLoading = '';
        self.actionStatus = '';
      });
    },
    runAction: function(endpoint, app, successMessage) {
      var self = this;
      if (self.actionLoading) return;
      self.actionLoading = app.name;
      self.actionStatus = endpoint.indexOf('/update') !== -1 ? '正在检查更新并准备安装…' : '正在下载并校验应用…';
      self.error = '';
      api.post(endpoint, { name: app.name, source: self.selectedSource || 'gitee' }).then(function(response) {
        var result = response.data && response.data.data;
        var source = result && result.source ? self.sourceLabel(result.source) : '';
        return self.refreshMarketRuntime().then(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: source ? successMessage + '（使用' + source + '）' : successMessage, type: 'success' });
          self.promptMissingConfig(result);
        });
      }).catch(function(error) {
        self.error = self.getErrorMessage(error, successMessage.replace('成功', '失败'));
      }).finally(function() {
        self.actionLoading = '';
        self.actionStatus = '';
      });
    },
    refreshMarketRuntime: function() {
      var self = this;
      return marketRegistry.refresh().then(function(apps) {
        if (router.registerMarketApps) router.registerMarketApps(apps);
        if (self.$store && self.$store.dispatch) self.$store.dispatch('desktop/refreshAllWidgets');
        if (window.ClassIntraMarket) window.ClassIntraMarket.apps = window.ClassIntraMarket.apps || {};
        window.dispatchEvent(new CustomEvent('classintra-market-refresh', { detail: apps }));
        return Promise.all([self.loadInstalled(), self.loadCatalog()]);
      });
    },
    sourceLabel: function(sourceId) {
      var source = this.sources.find(function(item) { return item.id === sourceId; });
      return source ? source.label.replace('官方市场（', '').replace('）', '') : sourceId;
    },
    getErrorMessage: function(error, fallback) {
      var response = error && error.response && error.response.data;
      return response && response.message ? response.message : (error && error.message ? error.message : fallback);
    },
    formatDate: function(value) {
      var date = new Date(value);
      if (isNaN(date.getTime())) return value;
      return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
    },
    onIconLoad: function(app) {
      if (app && app.name) this.$set(this.iconLoaded, app.name, true);
    },
    onIconError: function(app) {
      // 加载失败不再静默隐藏（会留下空的色块），改回落为占位图标
      if (app && app.name) this.$set(this.iconErrors, app.name, true);
    },
    // ========== 应用/插件配置（manifest.config 声明） ==========
    // 安装/更新成功后：required 配置缺失时引导管理员立即配置
    promptMissingConfig: function(result) {
      var self = this;
      if (!result || !Array.isArray(result.configRequired) || !result.configRequired.length) return;
      var labels = result.configRequired.map(function(item) { return item.label; }).join('、');
      self.$modal.confirm({
        title: '应用需要配置',
        message: '「' + (result.label || result.name) + '」有 ' + result.configRequired.length + ' 项必填配置未完成：' + labels + '。现在去配置吗？',
        confirmText: '立即配置',
        cancelText: '稍后'
      }).then(function(confirmed) {
        if (confirmed) self.openConfig({ name: result.name, label: result.label });
      }).catch(function() {});
    },
    // 打开配置面板（再次点击同一项则收起）
    openConfig: function(item) {
      var self = this;
      if (!item || !item.name) return;
      if (self.configEditing === item.name) { self.closeConfig(); return; }
      self.configEditing = item.name;
      self.configLabel = item.label || item.name;
      self.configLoading = true;
      self.configSchema = [];
      self.configValues = {};
      self.configConfigured = {};
      self.configMissing = [];
      api.get('/market/app-config?name=' + encodeURIComponent(item.name)).then(function(response) {
        var data = response.data && response.data.data;
        if (!data) return;
        self.configSchema = Array.isArray(data.schema) ? data.schema : [];
        self.configConfigured = data.configured || {};
        self.configMissing = Array.isArray(data.missingRequired) ? data.missingRequired : [];
        var vals = {};
        self.configSchema.forEach(function(def) {
          var v = data.values && data.values[def.key];
          if (def.type === 'boolean') {
            vals[def.key] = v === true || v === 'true' || v === '1';
          } else {
            vals[def.key] = v !== undefined && v !== null ? v : '';
          }
        });
        self.configValues = vals;
      }).catch(function(error) {
        self.error = self.getErrorMessage(error, '读取配置失败');
        self.closeConfig();
      }).finally(function() {
        self.configLoading = false;
      });
    },
    closeConfig: function() {
      this.configEditing = '';
      this.configLabel = '';
      this.configSchema = [];
      this.configValues = {};
      this.configConfigured = {};
      this.configMissing = [];
    },
    // 配置面板当前编辑项是否属于给定列表（应用区/插件区各渲染一块面板，避免重复）
    configEditingIn: function(list) {
      if (!this.configEditing || !Array.isArray(list)) return false;
      return list.some(function(item) { return item.name === this.configEditing; }, this);
    },
    configPlaceholder: function(item) {
      if (item.type === 'secret') {
        return this.configConfigured[item.key] ? '已配置（留空保持不变）' : '未配置';
      }
      var current = this.configValues[item.key];
      if (current !== '' && current !== undefined && current !== null) return '';
      if (item.default !== undefined && String(item.default) !== '') return '默认: ' + item.default;
      return '未配置';
    },
    saveConfig: function() {
      var self = this;
      if (self.configSaving || !self.configEditing) return;
      var values = {};
      self.configSchema.forEach(function(def) {
        var val = self.configValues[def.key];
        if (def.type === 'boolean') {
          values[def.key] = val ? 'true' : 'false';
          return;
        }
        values[def.key] = val === undefined || val === null ? '' : String(val);
      });
      self.configSaving = true;
      api.post('/market/app-config', { name: self.configEditing, values: values }).then(function(response) {
        var data = response.data && response.data.data;
        var stillMissing = data && Array.isArray(data.missingRequired) ? data.missingRequired.length : 0;
        self.$store.commit('toast/SHOW_TOAST', {
          message: stillMissing > 0 ? '配置已保存，还有 ' + stillMissing + ' 项必填配置未完成' : '配置已保存，即时生效',
          type: stillMissing > 0 ? 'warning' : 'success'
        });
        self.closeConfig();
        return Promise.all([self.loadInstalled(), self.loadInstalledPlugins()]);
      }).catch(function(error) {
        self.error = self.getErrorMessage(error, '保存配置失败');
      }).finally(function() {
        self.configSaving = false;
      });
    },
    // ========== 兼容模式使用管理（web-proxy） ==========
    openProxyPanel: function() {
      var self = this;
      self.proxyPanelOpen = true;
      self.proxyError = '';
      self.proxyAccessDirty = false;
      self.proxyUserQuery = '';
      self.proxyUserResults = [];
      self.proxyVideoAccessDirty = false;
      self.proxyVideoUserQuery = '';
      self.proxyVideoUserResults = [];
      self.refreshProxySessions();
      self.stopProxyPolling();
      // 打开期间每 3 秒刷新：会话随时可能开始或结束
      self.proxyTimer = setInterval(function() {
        self.refreshProxySessions();
      }, 3000);
    },
    closeProxyPanel: function() {
      this.proxyPanelOpen = false;
      this.stopProxyPolling();
      this.proxySessions = [];
      this.proxyError = '';
      this.proxyClosing = '';
      this.proxyAccessDirty = false;
      this.proxyUserQuery = '';
      this.proxyUserResults = [];
      this.proxyVideoAccessDirty = false;
      this.proxyVideoUserQuery = '';
      this.proxyVideoUserResults = [];
      clearTimeout(this.proxyUserTimer);
      this.proxyUserTimer = null;
      clearTimeout(this.proxyVideoUserTimer);
      this.proxyVideoUserTimer = null;
    },
    stopProxyPolling: function() {
      if (this.proxyTimer) {
        clearInterval(this.proxyTimer);
        this.proxyTimer = null;
      }
    },
    refreshProxySessions: function() {
      var self = this;
      if (!self.proxyPanelOpen || self.proxyLoading) return;
      self.proxyLoading = true;
      api.get('/web-proxy/sessions').then(function(response) {
        var data = response.data && response.data.data;
        if (!data) return;
        self.proxyInfo = data;
        self.proxySessions = Array.isArray(data.sessions) ? data.sessions : [];
        // 视频通道运行状态（总开关 / 当前路数 / 上限）：没开总开关时面板显示「未启用」
        self.proxyVideoInfo = data.video || null;
        // 可使用者设置随会话列表一起下发；编辑中不覆盖用户未保存的改动
        if (data.access) {
          self.proxyAccess = data.access;
          if (!self.proxyAccessDirty) self.syncProxyAccessDraft();
        }
        // 视频通道灰度同理：编辑中不覆盖草稿
        if (data.videoAccess) {
          self.proxyVideoAccess = data.videoAccess;
          if (!self.proxyVideoAccessDirty) self.syncProxyVideoAccessDraft();
        }
        self.proxyError = '';
      }).catch(function(error) {
        var status = error && error.response && error.response.status;
        self.proxyError = (status === 401 || status === 403)
          ? '仅班管 / 管理员可查看兼容模式使用情况'
          : self.getErrorMessage(error, '读取使用情况失败');
      }).finally(function() {
        self.proxyLoading = false;
      });
    },
    closeProxySession: function(sess) {
      var self = this;
      if (!sess || self.proxyClosing) return;
      self.proxyClosing = sess.id;
      api.post('/web-proxy/sessions/' + encodeURIComponent(sess.id) + '/close', {}).then(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '已断开该成员的兼容模式会话', type: 'success' });
        self.refreshProxySessions();
      }).catch(function(error) {
        self.proxyError = self.getErrorMessage(error, '断开失败');
      }).finally(function() {
        self.proxyClosing = '';
      });
    },
    closeAllProxySessions: function() {
      var self = this;
      if (self.proxyClosing || !self.proxySessions.length) return;
      self.proxyClosing = 'all';
      api.post('/web-proxy/sessions/close-all', {}).then(function(response) {
        var closed = (response.data && response.data.data && response.data.data.closed) || 0;
        self.$store.commit('toast/SHOW_TOAST', { message: '已断开全部兼容模式会话（' + closed + ' 个）', type: 'success' });
        self.proxySessions = [];
        self.refreshProxySessions();
      }).catch(function(error) {
        self.proxyError = self.getErrorMessage(error, '断开失败');
      }).finally(function() {
        self.proxyClosing = '';
      });
    },
    // ===== 可使用者设置 =====
    syncProxyAccessDraft: function() {
      this.proxyAccessDraft = {
        mode: this.proxyAccess.mode === 'allowlist' ? 'allowlist' : 'all',
        users: (this.proxyAccess.users || []).map(function(user) {
          return { id: user.id, name: user.name || '' };
        })
      };
      this.proxyAccessDirty = false;
    },
    setProxyAccessMode: function(mode) {
      if (this.proxyAccessDraft.mode === mode) return;
      this.proxyAccessDraft.mode = mode === 'allowlist' ? 'allowlist' : 'all';
      this.proxyAccessDirty = true;
      if (this.proxyAccessDraft.mode === 'allowlist' && !this.proxyUserResults.length) {
        this.searchProxyUsers();
      }
    },
    onProxyUserQuery: function() {
      var self = this;
      clearTimeout(self.proxyUserTimer);
      self.proxyUserTimer = setTimeout(function() {
        self.proxyUserTimer = null;
        self.searchProxyUsers();
      }, 300);
    },
    searchProxyUsers: function() {
      var self = this;
      if (self.proxyUserSearching) return;
      self.proxyUserSearching = true;
      var q = (self.proxyUserQuery || '').trim();
      api.get('/web-proxy/users?q=' + encodeURIComponent(q)).then(function(response) {
        var data = response.data && response.data.data;
        self.proxyUserResults = data && Array.isArray(data.users) ? data.users : [];
      }).catch(function(error) {
        self.proxyError = self.getErrorMessage(error, '搜索成员失败');
      }).finally(function() {
        self.proxyUserSearching = false;
      });
    },
    isProxyUserPicked: function(id) {
      return this.proxyAccessDraft.users.some(function(user) { return user.id === id; });
    },
    addProxyUser: function(user) {
      if (!user || !user.id || this.isProxyUserPicked(user.id)) return;
      this.proxyAccessDraft.users.push({ id: user.id, name: user.name || '' });
      this.proxyAccessDirty = true;
    },
    removeProxyUser: function(id) {
      this.proxyAccessDraft.users = this.proxyAccessDraft.users.filter(function(user) {
        return user.id !== id;
      });
      this.proxyAccessDirty = true;
    },
    saveProxyAccess: function() {
      var self = this;
      if (self.proxyAccessSaving) return;
      self.proxyAccessSaving = true;
      api.post('/web-proxy/access', {
        mode: self.proxyAccessDraft.mode,
        users: self.proxyAccessDraft.users
      }).then(function(response) {
        var data = response.data && response.data.data;
        if (data) {
          self.proxyAccess = data;
          self.syncProxyAccessDraft();
        }
        self.$store.commit('toast/SHOW_TOAST', {
          message: data && data.mode === 'allowlist' ? '已保存：仅指定成员可使用兼容模式' : '已保存：全班成员可使用兼容模式',
          type: 'success'
        });
      }).catch(function(error) {
        self.proxyError = self.getErrorMessage(error, '保存可使用者设置失败');
      }).finally(function() {
        self.proxyAccessSaving = false;
      });
    },
    // ===== 云游戏视频通道灰度（与可使用者同构，独立草稿与搜索状态）=====
    syncProxyVideoAccessDraft: function() {
      this.proxyVideoAccessDraft = {
        enabled: !!this.proxyVideoAccess.enabled,
        mode: this.proxyVideoAccess.mode === 'allowlist' ? 'allowlist' : 'all',
        users: (this.proxyVideoAccess.users || []).map(function(user) {
          return { id: user.id, name: user.name || '' };
        })
      };
      this.proxyVideoAccessDirty = false;
    },
    setProxyVideoAccessMode: function(mode) {
      if (this.proxyVideoAccessDraft.mode === mode) return;
      this.proxyVideoAccessDraft.mode = mode === 'allowlist' ? 'allowlist' : 'all';
      this.proxyVideoAccessDirty = true;
      if (this.proxyVideoAccessDraft.mode === 'allowlist' && !this.proxyVideoUserResults.length) {
        this.searchProxyVideoUsers();
      }
    },
    onProxyVideoUserQuery: function() {
      var self = this;
      clearTimeout(self.proxyVideoUserTimer);
      self.proxyVideoUserTimer = setTimeout(function() {
        self.proxyVideoUserTimer = null;
        self.searchProxyVideoUsers();
      }, 300);
    },
    searchProxyVideoUsers: function() {
      var self = this;
      if (self.proxyVideoUserSearching) return;
      self.proxyVideoUserSearching = true;
      var q = (self.proxyVideoUserQuery || '').trim();
      api.get('/web-proxy/users?q=' + encodeURIComponent(q)).then(function(response) {
        var data = response.data && response.data.data;
        self.proxyVideoUserResults = data && Array.isArray(data.users) ? data.users : [];
      }).catch(function(error) {
        self.proxyError = self.getErrorMessage(error, '搜索成员失败');
      }).finally(function() {
        self.proxyVideoUserSearching = false;
      });
    },
    isProxyVideoUserPicked: function(id) {
      return this.proxyVideoAccessDraft.users.some(function(user) { return user.id === id; });
    },
    addProxyVideoUser: function(user) {
      if (!user || !user.id || this.isProxyVideoUserPicked(user.id)) return;
      this.proxyVideoAccessDraft.users.push({ id: user.id, name: user.name || '' });
      this.proxyVideoAccessDirty = true;
    },
    removeProxyVideoUser: function(id) {
      this.proxyVideoAccessDraft.users = this.proxyVideoAccessDraft.users.filter(function(user) {
        return user.id !== id;
      });
      this.proxyVideoAccessDirty = true;
    },
    saveProxyVideoAccess: function() {
      var self = this;
      if (self.proxyVideoSaving) return;
      self.proxyVideoSaving = true;
      api.post('/web-proxy/video-access', {
        enabled: !!self.proxyVideoAccessDraft.enabled,
        mode: self.proxyVideoAccessDraft.mode,
        users: self.proxyVideoAccessDraft.users
      }).then(function(response) {
        var data = response.data && response.data.data;
        if (data) {
          self.proxyVideoAccess = data;
          self.syncProxyVideoAccessDraft();
        }
        var msg;
        if (!data || !data.enabled) msg = '已关闭视频通道，全部使用 JPEG';
        else if (data.mode === 'allowlist') msg = '已保存：仅指定成员可使用 H.264 串流';
        else msg = '已保存：全班成员可使用 H.264 串流';
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'success' });
        // 开关影响浏览器启动形态（headful/headless），刷新一次会话列表让通道徽标同步
        self.refreshProxySessions();
      }).catch(function(error) {
        self.proxyError = self.getErrorMessage(error, '保存视频通道灰度失败');
      }).finally(function() {
        self.proxyVideoSaving = false;
      });
    },

    formatDuration: function(ms) {
      var total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
      var h = Math.floor(total / 3600);
      var m = Math.floor((total % 3600) / 60);
      var s = total % 60;
      function pad(n) { return n < 10 ? '0' + n : String(n); }
      if (h > 0) return h + ':' + pad(m) + ':' + pad(s);
      return pad(m) + ':' + pad(s);
    }
  }
};
</script>

<style scoped>
/* 市场沿用系统侧栏与实体内容面；应用、插件和主题共享一套控件。 */
.market-page {
  position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; overflow: hidden; background: var(--bg-color); color: var(--text-primary); font-size: 15px; line-height: 24px; letter-spacing: 0; }
button, input, select { font: inherit; }
button { min-width: 44px; min-height: 44px; cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
button:focus, input:focus, select:focus { outline: 2px solid var(--ci-link-text); outline-offset: 2px; }
h1, h2, h3, h4, p { margin: 0; }
.market-content { display: flex; flex: 1; min-height: 0; overflow: hidden; }
.market-sidebar { flex: 0 0 216px; width: 216px; min-height: 0; padding: 12px; border-right: 1px solid var(--ci-divider); background: var(--ci-sidebar-bg); overflow-y: auto; }
.market-nav-tools { display: flex; align-items: center; box-sizing: border-box; height: 48px; margin: 0 0 12px 56px; padding: 2px; border: 1px solid var(--ci-glass-border); border-radius: var(--radius-pill); background: var(--ci-panel-fill); }
.market-nav-manage { display: flex; flex: 0 0 44px; align-items: center; justify-content: center; width: 44px; height: 44px; min-width: 44px; min-height: 44px; padding: 0; border: 0; border-radius: var(--radius-pill); background: transparent; color: var(--text-primary); font-size: 15px; }
.market-nav-manage:active { transform: scale(.94); }
.market-nav-source { flex: 1; min-width: 0; height: 44px; padding: 0 10px 0 8px; border: 0; border-radius: var(--radius-pill); background: transparent; color: var(--text-primary); font: inherit; font-weight: 600; cursor: pointer; appearance: none; -webkit-appearance: none; text-overflow: ellipsis; }
.market-nav-source option { background: var(--card-bg); color: var(--text-primary); font-weight: 400; }
.market-refresh-action { display: flex; align-items: center; justify-content: center; width: 44px; min-width: 44px; height: 44px; padding: 0; color: var(--text-primary); }
.market-refresh-action:disabled { opacity: .5; cursor: default; }
.market-refresh-action i.spinning { animation: market-spin 1s linear infinite; }
@keyframes market-spin { to { transform: rotate(360deg); } }
.sidebar-heading { padding: 8px 12px 20px; }
.sidebar-heading h1 { font-size: 26px; line-height: 32px; font-weight: 700; }
.sidebar-heading p { margin-top: 6px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.market-tabs { display: flex; flex-direction: column; }
.market-tab { display: flex; align-items: center; width: 100%; min-height: 52px; padding: 12px; border: none; border-radius: var(--ci-radius-row); background: transparent; color: var(--text-primary); font-size: 16px; line-height: 24px; text-align: left; }
.market-tab + .market-tab { margin-top: 6px; }
.market-tab > i { display: flex; align-items: center; justify-content: center; width: 28px; margin-right: 10px; color: var(--ci-link-text); font-size: 18px; }
.market-tab.active { background: var(--ci-sidebar-selected); color: var(--ci-link-text); font-weight: 600; }
.tab-count { margin-left: auto; padding: 0 8px; border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--ci-secondary-text); font-size: 12px; line-height: 22px; font-variant-numeric: tabular-nums; }
.market-tab.active .tab-count { color: var(--ci-link-text); }
.market-main { flex: 1; min-width: 0; min-height: 0; padding: 12px 24px 32px; overflow-y: auto; -webkit-overflow-scrolling: touch; }
.market-toolbar { display: flex; flex-direction: column; margin-bottom: 12px; }
.toolbar-row { display: flex; align-items: center; justify-content: space-between; min-width: 0; padding-right: 44px; }
.toolbar-lead { flex: 1 1 180px; min-width: 0; margin: 4px; }
.toolbar-lead h2 { color: var(--text-primary); font-size: 26px; line-height: 32px; font-weight: 700; }
.toolbar-lead p { margin-top: 4px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.source-chips { display: flex; min-width: 0; max-width: 300px; overflow-x: auto; scrollbar-width: none; }
.source-chips::-webkit-scrollbar, .group-chips::-webkit-scrollbar { display: none; }
.source-chip { flex-shrink: 0; min-height: 44px; padding: 8px 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; white-space: nowrap; }
.source-chip + .source-chip { margin-left: 6px; }
.source-chip--active { border-color: var(--ci-link-text); background: var(--primary-light); color: var(--ci-link-text); font-weight: 600; }
.refresh-btn, .app-action, .secondary-action, .danger-action, .primary-action, .control-action, .market-error button { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 8px 16px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--ci-link-text); font-size: 14px; line-height: 24px; font-weight: 600; white-space: nowrap; }
.refresh-btn { padding: 8px 12px; flex-shrink: 0; }
.refresh-btn > i { margin-right: 6px; }
/* 与其它应用导航搜索框统一为 44px 玻璃胶囊：半透明底 + 细边框 + 背景模糊 */
.market-search { display: flex; align-items: center; box-sizing: border-box; flex: 1; min-width: 0; height: 44px; padding: 0 12px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-panel-fill); box-shadow: var(--ci-glass-shadow); }
.market-tool i { margin: 0; }
.market-search > i { margin-right: 10px; color: var(--ci-secondary-text); font-size: 15px; }
.market-search input { flex: 1; width: 0; min-width: 0; height: 42px; padding: 0; border: none; background: transparent; color: var(--text-primary); font-size: 15px; line-height: 24px; outline: none; }
.market-search input::placeholder { color: var(--ci-secondary-text); opacity: 1; }
.group-chips { display: flex; align-items: center; margin-top: 10px; overflow-x: auto; scrollbar-width: none; }
.group-chip { display: flex; align-items: center; flex-shrink: 0; min-height: 44px; padding: 8px 14px; border: none; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-secondary-text); font-size: 14px; line-height: 24px; white-space: nowrap; }
.group-chip + .group-chip { margin-left: 4px; }
.group-chip--active { background: var(--ci-sidebar-selected); color: var(--ci-link-text); font-weight: 600; }
.group-count { margin-left: 6px; font-size: 12px; font-variant-numeric: tabular-nums; }
.market-error { display: flex; align-items: center; margin-bottom: 12px; padding: 8px 12px; border: 1px solid var(--danger-color); border-radius: var(--ci-radius-row); background: var(--card-bg); color: var(--text-primary); font-size: 14px; line-height: 24px; }
.market-error > i { margin-right: 8px; color: var(--danger-color); }
.market-error > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.market-error button { margin-left: 12px; color: var(--danger-color); }
.market-progress, .market-source-status { display: flex; align-items: center; min-height: 28px; margin-bottom: 12px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.market-progress { padding: 10px 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--card-bg); color: var(--text-primary); }
.market-progress > * + *, .market-source-status > * + * { margin-left: 8px; }
.market-source-status > i { color: var(--ci-link-text); }
.market-loading, .empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 160px; padding: 24px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group); background: var(--card-bg); color: var(--ci-secondary-text); text-align: center; }
.market-loading > * + *, .empty-state > * + * { margin-top: 12px; }
.market-loading small { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.empty-state > i { color: var(--ci-link-text); font-size: 30px; }
.empty-state p { overflow-wrap: anywhere; }
.empty-state.search-empty { margin: 12px 0 24px; }
.market-section { margin-bottom: 24px; }
.section-heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.section-heading > div { min-width: 0; }
.section-heading h2 { color: var(--text-primary); font-size: 20px; line-height: 28px; font-weight: 700; }
.section-heading.sub-heading { margin-top: 24px; }
.section-meta { display: block; margin-top: 4px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.count-badge { flex-shrink: 0; margin-left: 12px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; white-space: nowrap; }
.app-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); grid-gap: 16px; }
.app-card, .installed-card { min-width: 0; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group); background: var(--card-bg); box-shadow: 0 1px 3px rgba(0, 0, 0, .04); }
.app-card { display: flex; flex-direction: column; align-items: stretch; padding: 16px; }
.catalog-card { padding: 16px 18px 6px; border-color: transparent; box-shadow: var(--ci-content-shadow); }
.app-card-header { display: flex; align-items: center; min-width: 0; }
.app-open { display: flex; align-items: center; flex: 1; min-width: 0; padding: 0; border: none; border-radius: var(--ci-radius-row); background: transparent; text-align: left; }
.app-open:hover .app-name { color: var(--ci-link-text); }
.app-title .app-name { display: block; margin-top: 0; color: var(--text-primary); font-size: 17px; line-height: 24px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.app-monogram { color: var(--ci-link-text); font-size: 27px; line-height: 1; font-weight: 600; }
.catalog-card .app-icon { width: 56px; height: 56px; border-radius: calc(var(--ci-radius-row) + 2px); }
.catalog-card .app-action { flex: 0 0 auto; min-width: 60px; margin-left: 10px; padding: 6px 12px; font-size: 14px; font-weight: 600; }
.catalog-card .app-description { min-height: 44px; margin-top: 16px; font-size: 14px; line-height: 22px; }
.catalog-card .app-card-footer { flex-wrap: nowrap; padding-top: 4px; }
.app-version { min-width: 0; color: var(--ci-secondary-text); font-size: 12px; line-height: 20px; }
.catalog-detail { flex-shrink: 0; min-height: 44px; margin-left: 8px; padding: 8px 0 8px 8px; border: none; border-radius: var(--ci-radius-row); background: transparent; color: var(--ci-link-text); font-size: 13px; }
.catalog-detail i { margin-left: 5px; font-size: 11px; }
.app-icon { position: relative; display: flex; align-items: center; justify-content: center; width: 52px; height: 52px; margin-right: 12px; border-radius: var(--ci-radius-row); color: #fff; font-size: 23px; overflow: hidden; flex-shrink: 0; }
.app-icon.small { width: 44px; height: 44px; }
.app-icon img { position: absolute; left: 0; top: 0; width: 100%; height: 100%; object-fit: cover; }
.app-icon img.icon-pending { opacity: 0; }
.theme-icon > i { display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: var(--radius-sm); background: var(--card-bg); color: var(--ci-link-text); font-size: 20px; }
.plugin-icon { background: var(--ci-action-fill); }
.app-title { flex: 1; min-width: 0; }
.app-title h3 { color: var(--text-primary); font-size: 17px; line-height: 24px; font-weight: 600; overflow-wrap: anywhere; }
.app-title > span { display: block; margin-top: 2px; color: var(--ci-secondary-text); font-size: 12px; line-height: 20px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.app-description { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; min-height: 48px; margin-top: 12px; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; overflow: hidden; overflow-wrap: anywhere; }
.app-caps, .detail-caps { display: flex; flex-wrap: wrap; margin: 8px -3px 0; }
.cap-chip { display: inline-flex; align-items: center; max-width: 100%; margin: 3px; padding: 3px 8px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control); background: var(--bg-color); color: var(--ci-secondary-text); font-size: 12px; line-height: 20px; overflow-wrap: anywhere; }
.cap-chip > i { margin-right: 5px; }
.cap-chip-notice { color: var(--ci-link-text); background: var(--primary-light); border-color: transparent; }
.cap-chip-sensitive { color: var(--text-primary); border-color: var(--warning-color); background: var(--card-bg); }
.cap-chip-sensitive > i { color: var(--warning-color); }
.app-card-footer { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-top: auto; padding-top: 12px; }
.app-author { flex: 1 1 96px; min-width: 0; margin: 4px 8px 4px 0; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.installed-flag { display: inline-flex; align-items: center; margin-left: 6px; color: var(--ci-link-text); font-size: 12px; }
.installed-flag i { margin-right: 4px; font-size: 12px; }
.footer-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; margin-left: auto; }
.footer-actions > * + * { margin-left: 8px; }
.footer-actions .secondary-action { padding: 8px 12px; border-color: transparent; background: transparent; }
.app-action { border-color: transparent; background: var(--primary-light); color: var(--ci-link-text); }
.primary-action { border-color: transparent; background: var(--ci-action-fill); color: #fff; }
.installed-list { display: flex; flex-direction: column; }
.installed-list > * + * { margin-top: 10px; }
.installed-card { display: flex; align-items: flex-start; flex-wrap: wrap; padding: 16px; }
.installed-info { flex: 1; min-width: 0; }
.installed-title-row { display: flex; align-items: center; flex-wrap: wrap; margin: -3px; }
.installed-title-row > * { margin: 3px; }
.installed-title-row h3 { color: var(--text-primary); font-size: 17px; line-height: 24px; overflow-wrap: anywhere; }
.installed-info p { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; margin: 6px 0 4px; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; overflow: hidden; overflow-wrap: anywhere; }
.installed-info > span { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.status-badge { display: inline-flex; align-items: center; padding: 1px 7px; border-radius: var(--ci-radius-control); background: var(--bg-color); font-size: 12px; line-height: 20px; }
.status-badge i { margin-right: 4px; }
.status-badge.enabled, .status-badge.updatable { color: var(--ci-link-text); background: var(--primary-light); }
.status-badge.disabled, .status-badge.pending-config { color: var(--text-primary); border: 1px solid var(--danger-color); }
.status-badge.theme-kind { border: none; background: var(--bg-color); color: var(--ci-secondary-text); }
.status-badge.always-on { color: var(--ci-secondary-text); background: var(--bg-color); }
.status-hint { display: block; margin-top: 4px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.health-line { display: flex; align-items: center; flex-wrap: wrap; margin-top: 6px; }
.health-line i { margin-right: 5px; }
.health-line i + i { margin-left: 8px; }
.installed-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; width: 100%; margin: 8px -4px -4px; padding-top: 8px; border-top: 1px solid var(--ci-divider); }
.installed-actions > * { margin: 4px; }
.installed-heading-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; min-width: 0; margin-left: 12px; }
.installed-heading-actions .secondary-action { padding: 8px 12px; }
.control-action.enable { color: var(--ci-link-text); background: var(--primary-light); border-color: transparent; }
.control-action.disable, .danger-action { color: var(--danger-color); }
.secondary-action.update-available { background: var(--primary-light); border-color: transparent; }
.spinner, .mini-spinner { display: inline-block; flex-shrink: 0; border: 3px solid var(--ci-divider); border-top-color: var(--ci-link-text); border-radius: 50%; animation: spin .8s linear infinite; }
.spinner { width: 32px; height: 32px; }
.mini-spinner { width: 16px; height: 16px; border-width: 2px; vertical-align: -2px; }
.spinning { animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
/* 配置直接在安装列表中展开，字段与说明保留。 */
.config-editor { width: 100%; padding: 20px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group); background: var(--card-bg); }
.cfg-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.cfg-head h4 { min-width: 0; color: var(--text-primary); font-size: 17px; line-height: 24px; overflow-wrap: anywhere; }
.cfg-head h4 i { margin-right: 8px; color: var(--ci-link-text); }
.cfg-close, .proxy-close { display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 44px; height: 44px; margin-left: 12px; padding: 0; border: none; border-radius: var(--ci-radius-control); background: var(--bg-color); color: var(--ci-secondary-text); font-size: 16px; }
.cfg-warning { margin-bottom: 16px; padding: 10px 12px; border: 1px solid var(--warning-color); border-radius: var(--ci-radius-row); background: var(--bg-color); color: var(--text-primary); font-size: 13px; line-height: 20px; }
.cfg-warning i { margin-right: 6px; color: var(--warning-color); }
.cfg-row { display: flex; flex-direction: column; margin-top: 16px; }
.cfg-row label { display: flex; align-items: center; flex-wrap: wrap; min-height: 44px; margin-bottom: 6px; color: var(--text-primary); font-size: 15px; line-height: 24px; }
.cfg-required { margin-left: 4px; color: var(--danger-color); }
.cfg-key { max-width: 100%; margin-left: 8px; padding: 0 6px; border-radius: calc(var(--radius-xs) + 1px); background: var(--bg-color); color: var(--ci-secondary-text); font-family: 'SF Mono', 'Consolas', monospace; font-size: 12px; overflow-wrap: anywhere; }
.cfg-input, .source-form input { width: 100%; min-width: 0; min-height: 48px; padding: 10px 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--bg-color); color: var(--text-primary); font-size: 16px; line-height: 24px; }
.cfg-checkbox { width: 24px; height: 24px; margin: 4px 0; }
.cfg-desc, .cfg-hint { margin-top: 6px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.cfg-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--ci-divider); }
.cfg-foot .primary-action { margin-left: 16px; flex-shrink: 0; }
.cfg-loading { display: flex; align-items: center; padding: 16px 0; color: var(--ci-secondary-text); font-size: 15px; }
.cfg-loading .mini-spinner { margin-right: 8px; }
/* 所有管理浮层同一圆角、滚动边界与页脚，键盘缩短后仍可触达。 */
.proxy-overlay { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 900; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(0, 0, 0, .42); }
.proxy-panel { display: flex; flex-direction: column; width: 560px; max-width: 100%; max-height: calc(100% - 16px); padding: 20px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-panel); background: var(--card-bg); color: var(--text-primary); box-shadow: var(--ci-glass-shadow); overflow-y: auto; -webkit-overflow-scrolling: touch; }
.proxy-head { display: flex; align-items: flex-start; justify-content: space-between; flex-shrink: 0; padding-bottom: 16px; border-bottom: 1px solid var(--ci-divider); }
.proxy-head-text { flex: 1; min-width: 0; }
.proxy-head h3 { color: var(--text-primary); font-size: 22px; line-height: 28px; font-weight: 700; overflow-wrap: anywhere; }
.proxy-head h3 i { margin-right: 6px; color: var(--ci-link-text); font-size: 18px; }
.proxy-head p { margin-top: 6px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.proxy-meta { display: flex; flex-wrap: wrap; flex-shrink: 0; margin: 12px -4px; }
.proxy-meta-item, .proxy-chip { display: inline-flex; align-items: center; margin: 4px; padding: 3px 10px; border-radius: var(--ci-radius-control); background: var(--bg-color); color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.proxy-meta-item > i, .proxy-chip > i { margin-right: 5px; }
.proxy-meta-item.ok, .proxy-chip.audio, .proxy-chip.video { color: var(--ci-link-text); background: var(--primary-light); }
.proxy-error { flex-shrink: 0; margin-bottom: 12px; padding: 10px 12px; border: 1px solid var(--danger-color); border-radius: var(--ci-radius-row); background: var(--card-bg); color: var(--text-primary); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.proxy-error i { margin-right: 6px; color: var(--danger-color); }
.proxy-empty, .perm-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; flex-shrink: 0; min-height: 144px; padding: 20px 12px; color: var(--ci-secondary-text); text-align: center; }
.proxy-empty > i, .perm-empty > i { margin-bottom: 12px; color: var(--ci-link-text); font-size: 28px; }
.proxy-empty p, .perm-empty p { margin-bottom: 4px; color: var(--text-primary); font-size: 15px; line-height: 24px; }
.proxy-empty small, .perm-empty small { max-width: 400px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.proxy-sessions { min-height: 100px; max-height: 280px; overflow-y: auto; flex: 1 0 auto; }
.proxy-session { display: flex; align-items: center; padding: 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--bg-color); }
.proxy-session + .proxy-session { margin-top: 8px; }
.proxy-session-main { flex: 1; min-width: 0; margin-right: 12px; }
.proxy-session-user { display: flex; align-items: center; flex-wrap: wrap; color: var(--text-primary); font-size: 15px; line-height: 24px; }
.proxy-session-user > i { margin-right: 6px; color: var(--ci-link-text); }
.proxy-session-user strong { overflow-wrap: anywhere; }
.proxy-duration { margin-left: 8px; color: var(--ci-secondary-text); font-size: 12px; line-height: 20px; font-variant-numeric: tabular-nums; }
.proxy-chip { margin: 2px 0 2px 8px; padding: 1px 7px; font-size: 12px; }
.proxy-session-url { margin-top: 4px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.proxy-foot { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--ci-divider); }
.proxy-foot small { flex: 1; min-width: 0; margin-right: 16px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.proxy-access { flex-shrink: 0; margin-bottom: 16px; padding: 16px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group); background: var(--bg-color); }
.proxy-access-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; }
.proxy-access-head strong { color: var(--text-primary); font-size: 15px; line-height: 24px; }
.proxy-access-head strong i { margin-right: 6px; color: var(--ci-link-text); }
.proxy-access-head small { margin-top: 4px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.proxy-access-modes { display: inline-flex; max-width: 100%; margin-top: 12px; padding: 3px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control); background: var(--card-bg); }
.proxy-mode-btn { flex: 1; min-height: 44px; padding: 8px 14px; border: none; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-secondary-text); font-size: 14px; white-space: nowrap; }
.proxy-mode-btn.active { background: var(--ci-sidebar-selected); color: var(--ci-link-text); font-weight: 600; }
.proxy-access-modes.disabled { opacity: 0.45; }
/* 视频通道总开关：与下面的名单模式联动，关闭时整块置灰 */
.proxy-video-switch { display: inline-flex; align-items: center; gap: 10px; min-height: 44px; margin-top: 10px; cursor: pointer; user-select: none; }
.proxy-video-switch input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.proxy-video-switch-track { position: relative; display: inline-block; width: 46px; height: 28px; border-radius: 14px; background: var(--ci-divider); transition: background 0.18s ease; flex-shrink: 0; }
.proxy-video-switch-dot { position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,0.2); transition: transform 0.18s ease; }
.proxy-video-switch input:checked + .proxy-video-switch-track { background: var(--primary-color); }
.proxy-video-switch input:checked + .proxy-video-switch-track .proxy-video-switch-dot { transform: translateX(18px); }
.proxy-video-switch input:focus-visible + .proxy-video-switch-track { outline: 2px solid var(--primary-color); outline-offset: 2px; }
.proxy-video-switch-label { font-size: 14px; color: var(--ci-secondary-text); }
.proxy-access-body { margin-top: 12px; }
.proxy-user-search { display: flex; align-items: center; min-height: 48px; padding: 0 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--card-bg); }
.proxy-user-search > i { margin-right: 8px; color: var(--ci-secondary-text); }
.proxy-user-search input { flex: 1; width: 0; min-width: 0; min-height: 44px; padding: 8px 0; border: none; background: transparent; color: var(--text-primary); font-size: 15px; line-height: 24px; }
.proxy-user-results { max-height: 160px; margin-top: 8px; overflow-y: auto; }
.proxy-user-result { display: flex; align-items: center; width: 100%; min-height: 48px; padding: 8px 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--card-bg); color: var(--text-primary); font-size: 15px; text-align: left; }
.proxy-user-result + .proxy-user-result { margin-top: 6px; }
.proxy-user-result small { margin-left: 8px; color: var(--ci-secondary-text); font-size: 12px; }
.proxy-user-result i { margin-left: 8px; color: var(--ci-link-text); }
.proxy-user-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.proxy-picked { display: flex; flex-wrap: wrap; max-height: 112px; margin: 8px -3px 0; overflow-y: auto; }
.proxy-picked-chip { display: inline-flex; align-items: center; max-width: 100%; margin: 3px; padding: 0 0 0 12px; border-radius: var(--ci-radius-control); background: var(--primary-light); color: var(--ci-link-text); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.proxy-picked-chip button { width: 44px; height: 44px; margin-left: 4px; padding: 0; border: none; border-radius: var(--ci-radius-control); background: transparent; color: inherit; flex-shrink: 0; }
.proxy-picked-empty { padding: 6px 3px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.proxy-access-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 12px; }
.proxy-access-foot small { flex: 1; min-width: 0; margin-right: 12px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.source-panel { width: 640px; }
.source-body { flex: 1; min-height: 0; padding-top: 16px; overflow-y: auto; }
.source-list, .perm-list { margin: 0; padding: 0; list-style: none; }
.source-list li { display: flex; align-items: center; padding: 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--bg-color); }
.source-list li + li { margin-top: 8px; }
.source-info { flex: 1; min-width: 0; }
.source-info strong { display: block; color: var(--text-primary); font-size: 15px; line-height: 24px; overflow-wrap: anywhere; }
.source-info code, .source-info small { display: block; margin-top: 2px; color: var(--ci-secondary-text); font-size: 12px; line-height: 20px; overflow-wrap: anywhere; }
.source-tag { flex-shrink: 0; margin-left: 8px; padding: 1px 8px; border-radius: var(--ci-radius-control); background: var(--primary-light); color: var(--ci-link-text); font-size: 12px; line-height: 20px; }
.source-tag--builtin { background: var(--card-bg); color: var(--ci-secondary-text); }
.source-del { flex-shrink: 0; min-height: 44px; margin-left: 8px; padding: 8px 10px; border: none; border-radius: var(--ci-radius-control); background: transparent; color: var(--danger-color); font-size: 13px; }
.source-form { margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--ci-divider); }
.source-form h4 { margin-bottom: 12px; color: var(--text-primary); font-size: 17px; line-height: 24px; }
.source-form label { display: flex; flex-direction: column; margin-top: 12px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.source-form label > span { margin-bottom: 6px; }
.source-error { margin-top: 12px; color: var(--danger-color); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.source-hint { margin-top: 12px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.source-actions { display: flex; justify-content: flex-end; margin-top: 16px; }
.perm-panel { width: 540px; }
.perm-body { flex: 1; min-height: 0; padding-top: 16px; overflow-y: auto; }
.perm-summary { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; color: var(--ci-secondary-text); font-size: 13px; }
.perm-summary .danger-action { margin-left: 12px; }
.perm-list li { padding: 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); }
.perm-list li + li { margin-top: 8px; }
.perm-user { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; margin-bottom: 8px; }
.perm-user strong { color: var(--text-primary); font-size: 15px; overflow-wrap: anywhere; }
.perm-user small { margin-left: 8px; color: var(--ci-secondary-text); font-size: 12px; }
.perm-caps { display: flex; flex-wrap: wrap; margin: -3px; }
.perm-caps .cap-chip { padding: 0 0 0 10px; }
.perm-revoke { flex-shrink: 0; width: 44px; height: 44px; margin-left: 4px; padding: 0; border: none; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-secondary-text); }
.perm-revoke:hover { color: var(--danger-color); }
.verify-badge { display: inline-flex; align-items: center; margin-left: 6px; padding: 0 6px; border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--ci-secondary-text); font-size: 12px; line-height: 20px; }
.verify-badge i { margin-right: 4px; }
.verify-badge.ok { background: var(--primary-light); color: var(--ci-link-text); }
.app-detail-panel { width: 620px; overflow: hidden; }
.app-detail-body { flex: 1; min-height: 0; padding: 16px 0; overflow-y: auto; }
.app-detail-body > * + * { margin-top: 16px; }
.detail-screens { display: flex; max-width: 100%; padding-bottom: 8px; overflow-x: auto; }
.detail-screens img { flex-shrink: 0; height: 164px; max-width: 100%; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--bg-color); object-fit: contain; }
.detail-screens img + img { margin-left: 12px; }
.detail-desc { color: var(--text-primary); font-size: 16px; line-height: 24px; white-space: pre-wrap; overflow-wrap: anywhere; }
.detail-changelog h4 { margin-bottom: 8px; color: var(--text-primary); font-size: 17px; line-height: 24px; }
.detail-changelog h4 i { margin-right: 6px; color: var(--ci-link-text); }
.changelog-entry { padding: 12px 0; border-top: 1px solid var(--ci-divider); }
.changelog-entry strong { color: var(--text-primary); font-size: 15px; }
.changelog-date { margin-left: 8px; color: var(--ci-secondary-text); font-size: 13px; }
.changelog-entry p { margin-top: 4px; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; white-space: pre-wrap; overflow-wrap: anywhere; }
.app-detail-foot { display: flex; justify-content: flex-end; flex-shrink: 0; padding-top: 16px; border-top: 1px solid var(--ci-divider); }
.app-detail-foot .app-action { min-width: 104px; }
@media (max-width: 700px) {
  .market-content { flex-direction: column; }
  .market-sidebar { flex: 0 0 auto; width: 100%; padding: 0 12px 10px; border: 0; background: var(--bg-color); overflow: visible; }
  .sidebar-heading { display: none; }
  .market-tabs { flex-direction: row; padding: 4px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-glass-fill); box-shadow: var(--ci-glass-shadow); overflow-x: auto; }
  .market-tab { flex: 1; justify-content: center; width: auto; min-height: 44px; padding: 8px 12px; border-radius: var(--ci-radius-control); font-size: 15px; white-space: nowrap; }
  .market-tab + .market-tab { margin: 0 0 0 4px; }
  .market-tab > i { width: auto; margin-right: 6px; font-size: 15px; }
  .tab-count { margin-left: 6px; padding: 0 6px; }
  .market-main { padding: 4px 12px 20px; }
  .toolbar-lead { flex-basis: 100%; }
  .toolbar-lead h2 { font-size: 24px; line-height: 30px; }
  .toolbar-row { flex-wrap: wrap; }
  .market-nav-tools { margin-top: calc(12px + env(safe-area-inset-top, 0px)); }
  .market-search { flex: 1 1 auto; }
  .source-chips { flex: 1; max-width: none; }
  .app-grid { grid-template-columns: minmax(0, 1fr); }
  .section-heading { align-items: flex-start; }
  .section-heading h2 { font-size: 20px; }
  .installed-heading-actions { flex-direction: column; align-items: flex-end; }
  .installed-heading-actions .count-badge { margin-top: 4px; }
  .proxy-panel { padding: 16px; }
  .proxy-head h3 { font-size: 20px; line-height: 28px; }
  .proxy-close { margin-left: 8px; }
  .proxy-foot, .cfg-foot { align-items: stretch; flex-direction: column; }
  .proxy-foot small { margin: 0 0 12px; }
  .cfg-foot .primary-action { margin: 12px 0 0; }
  .config-editor, .proxy-access { padding: 14px; }
  .source-tag { margin-left: 6px; }
  .source-del { margin-left: 4px; padding: 8px; }
  .detail-screens img { height: 144px; }
}
@media (max-height: 450px) { .sidebar-heading { padding-top: 0; padding-bottom: 12px; } .sidebar-heading h1 { font-size: 22px; line-height: 28px; } .sidebar-heading p { display: none; } .market-main { padding-top: 4px; } .toolbar-lead h2 { font-size: 22px; line-height: 28px; } .toolbar-lead p { display: none; } .market-toolbar { margin-bottom: 8px; } .market-source-status { margin-bottom: 8px; } .group-chips { margin-top: 6px; } .proxy-panel { padding: 16px; } .proxy-head { padding-bottom: 12px; } .proxy-head h3 { font-size: 20px; } .detail-screens img { height: 112px; } .market-loading, .empty-state { min-height: 100px; padding: 16px; } }
@media (prefers-reduced-motion: reduce) { .spinner, .mini-spinner, .spinning { animation: none; } }
@media (prefers-reduced-transparency: reduce) { .market-tabs { background: var(--ci-sidebar-bg); } }

/* 主区与侧栏背景都到顶，侧栏标题只在返回按钮旁让位。 */
.sidebar-heading { min-height: 48px; padding-top: 4px; padding-bottom: 8px; padding-left: 60px; box-sizing: border-box; }
/* 窄屏隐藏标题行（侧栏横向排），此时首个 tab 直接缩进让出返回区 */
@media (max-width: 700px) { .market-sidebar { padding-top: 4px; } .market-tabs { margin-left: 60px; } }

</style>
