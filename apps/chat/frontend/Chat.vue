<template>
  <div class="chat-page">
    <!-- iOS 27 浮层控件范式:无导航栏容器,按钮独立悬浮于内容上方,
         绝对定位 + 安全区边距(左上角 32/28 起)。创建群组入口在「群组」tab。 -->
    <button v-optical-glass class="ios27-btn ios27-liquid-glass-sm ios27-float ios27-float-tl chat-back-float" @click="goBackFromFloat" title="返回上一页" aria-label="返回">
      <!-- 与 AppNavBar 的 anb-back 保持同一枚 chevron（同一 16px 描边图标），
           不再用 SystemSymbol 的箭头，避免聊天页返回键和其他应用长得不一样 -->
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="M10 3 5 8l5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <div class="chat-body">
      <!-- 竖屏/窄屏：会话列表抽屉的遮罩，点击关闭 -->
      <div v-if="sidebarOpen" class="sidebar-overlay" @click="sidebarOpen = false"></div>
      <!-- Sidebar -->
      <div class="chat-sidebar" :class="{ 'sidebar-open': sidebarOpen }">
        <!-- 应用标题已按需求移除；返回键自带安全区，标签只留给辅助技术 -->
        <div class="sidebar-tabs ios27-segmented" role="tablist">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            class="ios27-segmented-item text-subheadline"
            :class="{ 'is-active': isTabActive(tab.key) }"
            role="tab"
            :aria-selected="isTabActive(tab.key) ? 'true' : 'false'"
            @click="switchTab(tab.key)"
          >{{ tab.label }}</button>
        </div>
        <!-- iOS 27 侧栏搜索场(spec §3.5:44pt pill,置于行区顶部,三 tab 共用) -->
        <div class="sidebar-search ios27-searchbar">
          <div class="ios27-searchbar-field">
            <span class="ios27-searchbar-icon"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.5"/><line x1="10.8" y1="10.8" x2="14" y2="14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></span>
            <input v-model="contactSearch" class="ios27-searchbar-input text-body" placeholder="搜索" aria-label="搜索会话与联系人" />
            <button v-if="contactSearch" class="search-clear" aria-label="清除搜索" @click="contactSearch = ''"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
          </div>
        </div>
        <div class="sidebar-list scrollbar-thin">
          <transition name="fade-slide" mode="out-in">
            <!-- Public Room -->
            <div v-if="activeTab === 'public'" key="public">
              <div v-if="!contactSearch || '公共聊天室'.indexOf(contactSearch) !== -1" class="chat-item" :class="{ active: currentChat === 'public' }" @click="selectChat('public')">
                <div class="chat-item-icon"><i class="fa-solid fa-globe"></i></div>
                <div class="chat-item-info">
                  <div class="chat-item-name">公共聊天室</div>
                  <div class="chat-item-preview">{{ publicPreview }}</div>
                </div>
                <div class="chat-item-meta">
                  <div v-if="publicLastTime" class="chat-item-time">{{ publicLastTime }}</div>
                  <div v-if="unread['public']" class="chat-item-badge">{{ unread['public'] }}</div>
                </div>
              </div>
              <div v-if="filteredClassGroups.length > 0" class="sidebar-section-header">班级群</div>
              <div
                v-for="group in filteredClassGroups"
                :key="group.group_id"
                class="chat-item"
                :class="{ active: currentChat === group.group_id }"
                @click="selectChat(group.group_id)"
              >
                <div class="chat-item-avatar-wrap">
                  <!-- 群头像永远没有图片版，lookup=false 免掉一次批量查询（颜色仍由 id 哈希保证稳定） -->
                  <UserAvatar :user-id="group.group_id" :name="group.group_name" :size="44" :lookup="false" />
                </div>
                <div class="chat-item-info">
                  <div class="chat-item-name">
                    {{ group.group_name }}
                    <span class="class-group-badge">班级</span>
                    <i v-if="isDndChat(group.group_id)" class="fa-solid fa-moon dnd-icon"></i>
                    <i v-if="isPinnedChat(group.group_id)" class="fa-solid fa-thumbtack pin-icon"></i>
                  </div>
                  <div class="chat-item-preview">{{ getGroupPreview(group.group_id) }}</div>
                </div>
                <div class="chat-item-meta">
                  <div v-if="getGroupLastTime(group.group_id)" class="chat-item-time">{{ getGroupLastTime(group.group_id) }}</div>
                  <div v-if="unread[group.group_id]" class="chat-item-badge">{{ unread[group.group_id] }}</div>
                </div>
              </div>
            </div>
            <!-- Private Chats(搜索场已上移至侧栏顶部,三 tab 共用) -->
            <div v-else-if="activeTab === 'private'" key="private">
              <div
                v-for="contact in filteredContacts"
                :key="contact.user_id"
                class="chat-item"
                :class="{ active: currentChat === contact.user_id }"
                @click="selectChat(contact.user_id)"
              >
                <div class="chat-item-avatar-wrap">
                  <!-- 收敛到统一头像组件：有图片头像就显示，没有就回落「首字符 + 哈希色」 -->
                  <UserAvatar :user-id="contact.user_id" :name="getContactDisplayName(contact)" :size="44" />
                  <div v-if="isUserOnline(contact.user_id)" class="chat-item-online-dot"></div>
                </div>
                <div class="chat-item-info">
                  <div class="chat-item-name">{{ getContactDisplayName(contact) }}<span v-if="isRemoteUser(contact.user_id)" class="cc-badge">CC</span></div>
                  <div class="chat-item-preview">{{ getPrivatePreview(contact.user_id) }}</div>
                </div>
                <div class="chat-item-meta">
                  <div v-if="getContactLastTime(contact.user_id)" class="chat-item-time">{{ getContactLastTime(contact.user_id) }}</div>
                  <div v-if="unread[contact.user_id]" class="chat-item-badge">{{ unread[contact.user_id] }}</div>
                </div>
              </div>
              <div v-if="contactsLoadError" class="empty-hint chat-sidebar-error">
                <i class="fa-solid fa-triangle-exclamation"></i> 联系人没加载出来
                <button type="button" @click="retryContacts">重试</button>
              </div>
              <div v-else-if="filteredContacts.length === 0 && contactSearch" class="empty-hint">未找到匹配的联系人</div>
            </div>
            <!-- Group Chats -->
            <div v-else-if="activeTab === 'group'" key="group">
              <div v-if="!contactSearch" class="sidebar-action" @click="showCreateGroup = true">
                <span>+ 创建群组</span>
              </div>
              <div
                v-for="group in filteredNonClassGroups"
                :key="group.group_id"
                class="chat-item"
                :class="{ active: currentChat === group.group_id }"
                @click="selectChat(group.group_id)"
              >
                <div class="chat-item-avatar-wrap">
                  <!-- 群头像永远没有图片版，lookup=false 免掉一次批量查询（颜色仍由 id 哈希保证稳定） -->
                  <UserAvatar :user-id="group.group_id" :name="group.group_name" :size="44" :lookup="false" />
                </div>
                <div class="chat-item-info">
                  <div class="chat-item-name">
                    {{ group.group_name }}
                    <i v-if="isGroupOwner(group)" class="fa-solid fa-crown group-crown"></i>
                    <i v-if="isDndChat(group.group_id)" class="fa-solid fa-moon dnd-icon"></i>
                    <i v-if="isPinnedChat(group.group_id)" class="fa-solid fa-thumbtack pin-icon"></i>
                  </div>
                  <div class="chat-item-preview">{{ getGroupPreview(group.group_id) }}</div>
                </div>
                <div class="chat-item-meta">
                  <div v-if="getGroupLastTime(group.group_id)" class="chat-item-time">{{ getGroupLastTime(group.group_id) }}</div>
                  <div v-if="unread[group.group_id]" class="chat-item-badge">{{ unread[group.group_id] }}</div>
                </div>
              </div>
            </div>
          </transition>
        </div>
      </div>
      <!-- Main Chat Area -->
      <div class="chat-main">
        <!-- 会话标题保留上下文；搜索与设置只绘制一组玻璃，不堆独立药丸。 -->
        <button
          class="ios27-btn ios27-liquid-glass-sm ios27-float sidebar-toggle chat-drawer-float"
          :title="sidebarOpen ? '收起会话列表' : '展开会话列表'"
          :aria-label="sidebarOpen ? '收起会话列表' : '展开会话列表'"
          @click.stop="sidebarOpen = !sidebarOpen"
        >
          <SystemSymbol name="menu" :size="20" />
        </button>
        <div class="chat-title-float ios27-liquid-glass-me">
          <span>{{ chatTitle }}</span>
          <span v-if="typingUsers.length > 0" class="typing-indicator">{{ typingDisplayText }}</span>
        </div>
        <div v-optical-glass class="chat-tools-float" role="group" aria-label="会话工具">
        <button ref="searchToggle" class="chat-tool-button" @click="toggleSearch" title="搜索消息" aria-label="搜索消息" :aria-expanded="showSearch ? 'true' : 'false'">
          <SystemSymbol name="search" :size="20" />
        </button>
        <button class="chat-tool-button" @click="openSettings" title="聊天设置" aria-label="聊天设置" aria-haspopup="dialog" :aria-expanded="showGroupSettings || showPrivateSettings || showPublicSettings ? 'true' : 'false'">
          <SystemSymbol name="gear" :size="20" />
          <span v-if="hasAnyUnreadAnnouncement" class="settings-unread-dot" aria-hidden="true"></span>
        </button>
        </div>
        <div v-if="showSearch" v-optical-glass="{ variant: 'regular' }" class="chat-search-bar" role="search" @keydown.esc.stop.prevent="closeSearch">
          <div class="search-input-wrap">
            <SystemSymbol name="search" :size="20" class="search-input-icon" />
            <input
              v-model="searchText"
              class="search-input"
              placeholder="搜索消息"
              aria-label="搜索此会话消息"
              ref="searchInput"
              @keydown.enter.exact.prevent="gotoNextMatch"
              @keydown.enter.shift.prevent="gotoPrevMatch"
            />
            <button v-if="searchText" type="button" class="search-clear" @click="clearMessageSearch" aria-label="清除消息搜索">
              <SystemSymbol name="close" :size="20" />
            </button>
          </div>
          <!-- 搜索导航（对齐 QQ：显示第几条/共几条，Enter 下一条、Shift+Enter 上一条） -->
          <div v-if="searchText" class="search-nav">
            <span class="search-nav-count" aria-live="polite">{{ searchMatchTotal > 0 ? (searchMatchIndex + 1) : 0 }} / {{ searchMatchTotal }}</span>
            <button type="button" class="search-nav-btn" :disabled="searchMatchTotal === 0" @click="gotoPrevMatch" title="上一条 (Shift+Enter)" aria-label="上一条匹配消息">
              <SystemSymbol name="chevron-up" :size="20" />
            </button>
            <button type="button" class="search-nav-btn" :disabled="searchMatchTotal === 0" @click="gotoNextMatch" title="下一条 (Enter)" aria-label="下一条匹配消息">
              <SystemSymbol name="chevron-down" :size="20" />
            </button>
          </div>
          <button class="search-close-btn" @click="closeSearch">取消</button>
        </div>
        <div v-if="viewState.kind === 'loading'" class="chat-connecting">
          <div class="loading-spinner-sm"></div>
          <span>正在连接聊天服务器...</span>
        </div>
        <div v-else-if="viewState.kind === 'error'" class="chat-empty">
          <i class="fa-solid fa-triangle-exclamation chat-empty-icon"></i>
          <div class="chat-empty-text">{{ viewState.text }}</div>
          <div class="chat-empty-hint">{{ viewState.hint }}</div>
          <button class="chat-retry-btn" type="button" @click="retryLoadCurrentChat">重新加载</button>
        </div>
        <div v-else-if="viewState.kind === 'empty'" class="chat-empty">
          <i class="fa-regular fa-comments chat-empty-icon"></i>
          <div class="chat-empty-text">{{ viewState.text }}</div>
        </div>
        <div v-else class="chat-messages scrollbar-thin" ref="messageContainer" role="log" aria-live="polite" aria-label="消息记录" tabindex="0" @scroll="onMessageScroll">
          <div v-if="wsConnecting || wsDegraded" class="chat-reconnecting-bar">
            <div class="loading-spinner-sm"></div>
            <span>{{ wsConnecting ? '重新连接中...' : '网络不稳定，正在用备用通道收消息' }}</span>
          </div>
          <div v-if="chatLoadingMore || groupLoadingMore[currentChat] || privateLoadingMore[currentChat]" class="loading-more-indicator">
            <div class="spinner-small"></div>
          </div>
          <div v-if="!hasMoreMessages && hiddenOlderCount === 0 && currentMessages.length > 0" class="no-more-indicator">没有更早的消息了</div>
          <div v-if="searchText && filteredMessages.length === 0" class="chat-empty">
            <i class="fa-solid fa-magnifying-glass chat-empty-icon"></i>
            <div class="chat-empty-text">未找到匹配的消息</div>
          </div>
          <div v-if="hiddenOlderCount > 0" class="load-older-hint" @click="growRenderWindow(0)">
            <i class="fa-solid fa-angles-up"></i>
            <span>{{ olderHintText }}</span>
          </div>
          <!-- 不再用 transition-group：消息列表没有定义 enter/move 过渡，
               它反而会让每次追加都遍历全部子节点算位置，500 条时直接卡住主线程。
               现在只渲染视口附近的一段（renderRows），DOM 规模恒定。 -->
          <div class="msg-list">
            <ChatBubble
              v-for="row in renderRows"
              :key="row.key"
              :message="row.msg"
              :isOwn="row.isOwn"
              :botHtml="row.botHtml"
              :canRecall="row.canRecall"
              :status="row.status"
              :showDateSeparator="row.showDateSeparator"
              :groupedWithPrev="row.groupedWithPrev"
              :dateLabel="row.dateLabel"
              :searchTerm="searchText"
              :isPrivate="isPrivateChat"
              :peerName="isPrivateChat ? getContactDisplayName(currentPrivateContact) : ''"
              :isRead="row.isRead"
              :showTimestamp="row.showTimestamp"
              :showUnreadDivider="row.showUnreadDivider"
              :unreadCount="unreadCountOnEnter"
              :senderLevel="row.senderLevel"
              :showLevel="row.showLevel"
              :senderRole="row.senderRole"
              :senderTitle="row.senderTitle"
              :nowTick="nowTick"
              @recall="recallMessage"
              @retry="retryMessage"
              @context-menu="openContextMenu"
              @preview-media="previewMedia"
              @toggle-reaction="toggleReaction"
              @scroll-to="scrollToMessage"
              @open-profile="openUserProfile"
              @pay-card="onPayCard"
            />
          </div>
          <!-- 机器人不发 user_typing：本地给一个会自己熄灭的等待气泡，发完不再盯着死寂 -->
          <div v-if="botTyping" class="bot-typing-row">
            <div class="bot-typing-bubble"><span></span><span></span><span></span></div>
            <span class="bot-typing-label">{{ botName }} 正在回复…</span>
          </div>
          <!-- 翻历史时窗口下方还有没渲染的更新消息：给一条明确的回底入口。
               窗口化之后底部会被裁掉，没有这句用户会以为「消息没了」。 -->
          <div v-if="hiddenNewerCount > 0" class="load-older-hint load-newer-hint" @click="scrollToBottomAndClear">
            <span>下方还有 {{ hiddenNewerCount }} 条更新的消息</span>
            <i class="fa-solid fa-angles-down"></i>
          </div>
        </div>
        <!-- 新消息悬浮提示 / 回到底部（对齐 QQ：翻看历史时新消息不打扰，但给出计数与一键回底） -->
        <transition name="fade-quick">
          <button
            v-if="showScrollToBottom"
            class="ios27-liquid-glass-sm scroll-to-bottom-btn"
            :class="{ 'has-new': pendingNewCount > 0 }"
            @click="scrollToBottomAndClear"
          >
            <template v-if="pendingNewCount > 0">
              <span class="scroll-btn-badge">{{ pendingNewCount > 99 ? '99+' : pendingNewCount }}</span>
              <span class="scroll-btn-text">新消息</span>
              <i class="fa-solid fa-arrow-down"></i>
            </template>
            <template v-else>
              <i class="fa-solid fa-arrow-down"></i>
            </template>
          </button>
        </transition>
        <div class="chat-input-area" :class="{ 'chat-input-area--popover': showEmoji || showPlusMenu }">
          <div v-if="replyingTo" class="reply-preview-bar">
            <div class="reply-preview-content">
              <i class="fa-solid fa-reply reply-preview-icon"></i>
              <span class="reply-preview-text">回复 @{{ replyingTo.user_name }}: {{ replyingTo.content_preview }}</span>
            </div>
            <button class="reply-preview-cancel" @click="cancelReply"><i class="fa-solid fa-xmark"></i></button>
          </div>
          <div class="input-wrapper">
            <div v-if="showEmoji || showPlusMenu" class="composer-popover-dismiss" @click="showEmoji = false; showPlusMenu = false"></div>
            <div class="plus-wrap">
              <button type="button" v-optical-glass class="composer-tool plus-toggle" :class="{ active: showPlusMenu }" @click.stop="togglePlusMenu" title="更多" aria-label="更多操作" aria-haspopup="dialog" :aria-expanded="showPlusMenu ? 'true' : 'false'">
                <SystemSymbol name="plus" :size="22" />
              </button>
              <transition name="composer-popover">
                <div v-if="showPlusMenu" v-optical-glass="{ variant: 'regular' }" class="plus-menu" role="dialog" aria-modal="true" aria-label="更多操作" ref="composerPlus" tabindex="-1">
                  <button type="button" class="plus-item" @click="openMoneyForm('transfer')">
                    <span class="plus-ico"><SystemSymbol name="right-left" :size="24" /></span>
                    <span>转账</span>
                  </button>
                  <button type="button" class="plus-item" @click="openMoneyForm('packet')">
                    <span class="plus-ico"><SystemSymbol name="mail" :size="24" /></span>
                    <span>红包</span>
                  </button>
                  <button type="button" class="plus-item" @click="openMoneyForm('collect')">
                    <span class="plus-ico"><SystemSymbol name="people" :size="24" /></span>
                    <span>收款</span>
                  </button>
                  <button type="button" class="plus-item" @click="showPlusMenu = false; showCloudPicker = true">
                    <span class="plus-ico"><SystemSymbol name="cloud" :size="24" /></span>
                    <span>云盘</span>
                  </button>
                </div>
              </transition>
            </div>
            <div class="composer-field" ref="composerField">
            <div v-optical-glass="{ variant: 'regular' }" class="chat-input-surface" aria-hidden="true"></div>
            <textarea
              v-model="inputText"
              ref="composerInput"
              class="chat-input"
              aria-label="输入消息"
              :placeholder="replyingTo ? '回复消息…' : '输入消息…'"
              rows="1"
              @focus="showEmoji = false"
              @input="onInputChange"
              @keydown.down.prevent="moveMentionSelection(1)"
              @keydown.up.prevent="moveMentionSelection(-1)"
              @keydown.enter.exact="onMentionEnter"
              @keydown.esc.stop.prevent="showMentionPicker = false"
            ></textarea>
            <!-- 微信/QQ 式：@ 候选贴在输入框上方，不遮挡正文、不用模态遮罩 -->
            <transition name="composer-popover">
              <div v-if="showMentionPicker" ref="mentionDialog" class="mention-popover" role="listbox" aria-label="@成员" @click.stop>
                <div class="mention-popover-head">
                  <input
                    ref="mentionSearchInput"
                    v-model="mentionSearch"
                    class="mention-search"
                    placeholder="搜索成员：真实姓名 / 学号 / 昵称"
                    aria-label="搜索要提及的成员"
                    @keydown.down.prevent="moveMentionSelection(1)"
                    @keydown.up.prevent="moveMentionSelection(-1)"
                    @keydown.enter.prevent="pickMentionAtActive"
                    @keydown.esc.stop.prevent="showMentionPicker = false"
                  />
                </div>
                <div ref="mentionList" class="mention-list scrollbar-thin">
                  <button
                    v-for="(opt, index) in mentionOptions"
                    :key="opt.id"
                    type="button"
                    role="option"
                    :aria-selected="index === mentionActiveIndex ? 'true' : 'false'"
                    class="member-select-item member-select-item-clickable"
                    :class="{ 'is-active': index === mentionActiveIndex }"
                    @mouseenter="mentionActiveIndex = index"
                    @click="insertMention(opt.id)"
                  >
                    <span v-if="opt.all" class="mention-all-avatar">全</span>
                    <UserAvatar v-else :user-id="opt.id" :name="opt.name" :size="28" class="member-select-avatar" />
                    <span class="member-select-text">
                      <span class="member-select-name">{{ opt.name }}</span>
                      <span class="member-select-meta">{{ opt.meta }}</span>
                    </span>
                  </button>
                  <div v-if="mentionOptions.length === 0" class="empty-hint">没有匹配的成员</div>
                </div>
              </div>
            </transition>
            <button v-if="isGroupChat(currentChat) || currentChat === 'public'" type="button" class="composer-tool mention-toggle" aria-label="@成员" title="@成员" @click="openMentionPicker"><span class="mention-glyph">@</span></button>
            <button type="button" class="composer-tool emoji-toggle" aria-label="选择表情" aria-haspopup="dialog" :aria-expanded="showEmoji ? 'true' : 'false'" @click="toggleEmoji"><SystemSymbol name="face-smile" :size="22" /></button>
            <EmojiPicker ref="emojiPicker" :visible="showEmoji" :anchor="emojiAnchor" @select="insertEmoji" @close="showEmoji = false" />
            <button type="button" class="send-btn" :class="{ 'send-btn--pulse': sendPulse }" aria-label="发送消息" title="发送消息" @click="sendMessage" :disabled="!inputText.trim()"><span class="send-glyph"><SystemSymbol name="arrow-up" :size="22" /></span></button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ===== 学元支付（全屏，微信式）=====
         用户明确要求：转账/红包在聊天页内完成，不跳应用、不用小浮窗。
         这里用 PayPage 整屏接管，密码用自绘键盘（平板系统键盘会遮半屏）。 -->
    <PayPage :visible="pay.view === 'transfer'" title="转账" subtitle="转给同学学元" @close="closePay">
      <div class="pay-form">
        <div class="pay-amount">
          <span class="pay-currency">学</span>
          <input :value="pay.amount" type="text" inputmode="decimal" maxlength="12" class="pay-amount-input"
            placeholder="0.00" @input="onPayAmountInput" />
        </div>
        <div v-if="pay.toName" class="peer-picked">
          <i class="fa-solid fa-circle-check"></i>
          <b>{{ pay.toName }}</b>
          <em class="pp-id">{{ pay.to }}</em>
          <span v-if="pay.cross" class="cp-cross">跨班</span>
          <button class="pp-change" @click="clearChatPeer">重选</button>
        </div>
        <div v-else class="pay-row">
          <span>收款人</span>
          <input v-model.trim="pay.peopleQ" type="text" placeholder="输入名字筛选，或直接点下面" />
        </div>
        <div v-if="!pay.toName" class="people-list">
          <button v-for="p in chatFilteredPeople" :key="p.user_id" class="people-item" @click="pickChatPeer(p)">
            <span class="pi-name">{{ p.name }}</span>
            <span class="pi-id">{{ p.user_id }}</span>
            <span v-if="p.remote" class="cp-cross">跨班</span>
          </button>
          <div v-if="!chatFilteredPeople.length" class="people-empty">没有匹配的同学</div>
        </div>
        <div class="pay-row">
          <span>备注</span>
          <input v-model="pay.note" maxlength="30" placeholder="选填，对方能看到" />
        </div>
        <div class="pay-hint">可用 {{ payAvailable }} 学元 · 单笔最多 {{ payLimit }} 学元</div>
        <button class="pay-primary" :disabled="pay.busy" @click="payNext">下一步</button>
      </div>
    </PayPage>

    <!-- ===== 转账收款 / 详情（2026-11-27：转账不再即时到账） ===== -->
    <PayPage :visible="pay.view === 'claim'" title="收款" :subtitle="pay.tx ? (pay.tx.from_name + ' 转给你') : ''" @close="closePay">
      <div class="claim-tr">
        <div v-if="pay.txLoading" class="pay-hint" style="text-align:center">加载中…</div>
        <template v-else-if="pay.tx">
          <div class="ctr-ava">{{ (pay.tx.from_name || '?').slice(0, 1) }}</div>
          <div class="ctr-title">{{ pay.tx.from_name }} 转给你</div>
          <div class="ctr-amount">+{{ Number(pay.tx.amount || 0).toFixed(2) }}<em>学元</em></div>
          <div v-if="pay.tx.memo" class="ctr-memo">“{{ pay.tx.memo }}”</div>
          <div class="ctr-meta">{{ txPoolText(pay.tx) }} · {{ pay.tx.status === 'pending' ? txExpireText(pay.tx) : txStateText(pay.tx) }}</div>
          <div v-if="pay.tx.status !== 'pending'" class="ctr-state">{{ txStateText(pay.tx) }}</div>
          <div class="ctr-hint">收款不需要支付密码；钱会直接进你的学元余额。</div>
          <p v-if="pay.txError" class="ctr-err">{{ pay.txError }}</p>
          <button v-if="pay.tx.status === 'pending'" class="pay-primary" :disabled="pay.busy" @click="claimChatTransfer">
            {{ pay.busy ? '收款中…' : '确认收款' }}
          </button>
          <button class="pin-mode-link" @click="closePay">稍后再说</button>
        </template>
        <template v-else>
          <div class="ctr-title">这笔转账暂时打不开</div>
          <p v-if="pay.txError" class="ctr-err">{{ pay.txError }}</p>
          <button class="pay-primary" @click="closePay">知道了</button>
        </template>
      </div>
    </PayPage>

    <PayPage :visible="pay.view === 'txstate'" title="转账详情" @close="closePay">
      <div class="claim-tr">
        <div v-if="pay.txLoading" class="pay-hint" style="text-align:center">加载中…</div>
        <template v-else-if="pay.tx">
          <div class="ctr-ava ctr-ava--out">{{ (pay.tx.to_name || '?').slice(0, 1) }}</div>
          <div class="ctr-title">转给 {{ pay.tx.to_name }}</div>
          <div class="ctr-amount">{{ Number(pay.tx.amount || 0).toFixed(2) }}<em>学元</em></div>
          <div v-if="pay.tx.memo" class="ctr-memo">“{{ pay.tx.memo }}”</div>
          <div class="ctr-meta">
            {{ txPoolText(pay.tx) }} · {{ pay.tx.status === 'pending' ? txExpireText(pay.tx) : txStateText(pay.tx) }}
          </div>
          <div class="ctr-state" :class="pay.tx.status">{{ txStateText(pay.tx) }}</div>
          <p v-if="pay.txError" class="ctr-err">{{ pay.txError }}</p>
          <button v-if="pay.tx.status === 'pending'" class="pay-secondary" :disabled="pay.busy" @click="cancelChatTransfer">
            {{ pay.busy ? '处理中…' : '撤回转账' }}
          </button>
          <button class="pay-primary" @click="closePay">完成</button>
        </template>
        <template v-else>
          <div class="ctr-title">这笔转账暂时打不开</div>
          <p v-if="pay.txError" class="ctr-err">{{ pay.txError }}</p>
          <button class="pay-primary" @click="closePay">知道了</button>
        </template>
      </div>
    </PayPage>

    <PayPage :visible="pay.view === 'packet'" title="发红包" subtitle="塞钱进红包" @close="closePay">
      <div class="pay-form">
        <!-- 当前红包封：买了皮肤要让人知道「我的红包长这样」，换封一键到装扮页 -->
        <div v-if="expPacketSkin" class="pk-skin-tip" @click="goDressTab">
          <span class="pk-skin-swatch" :style="myPacketSkinStyle"></span>
          <span class="pk-skin-name">{{ myPacketSkinName }}</span>
          <span class="pk-skin-change">换封<i class="fa-solid fa-chevron-right"></i></span>
        </div>
        <div class="pay-amount pay-amount--packet">
          <span class="pay-currency">学</span>
          <input :value="pay.amount" type="text" inputmode="decimal" maxlength="12" class="pay-amount-input"
            placeholder="0.00" @input="onPayAmountInput" />
        </div>
        <div class="pay-row">
          <span>发给谁</span>
          <div class="scope-seg">
            <button :class="{ active: pay.scope !== 'cross' }" @click="pay.scope = 'local'">本班</button>
            <button :class="{ active: pay.scope === 'cross' }" @click="pay.scope = 'cross'">跨班</button>
          </div>
        </div>
        <div class="pay-row">
          <span>玩法</span>
          <div class="scope-seg">
            <button :class="{ active: !pay.pkt || pay.pkt === 'normal' }" @click="pay.pkt = 'normal'">拼手气</button>
            <button :class="{ active: pay.pkt === 'designated' }" @click="pay.pkt = 'designated'">指定</button>
            <button :class="{ active: pay.pkt === 'phrase' }" @click="pay.pkt = 'phrase'">口令</button>
          </div>
        </div>
        <div class="pay-row" v-if="pay.pkt !== 'designated'">
          <span>发给谁</span>
          <div class="scope-seg">
            <button :class="{ active: pay.scope !== 'cross' }" @click="pay.scope = 'local'">本班</button>
            <button :class="{ active: pay.scope === 'cross' }" @click="pay.scope = 'cross'">跨班</button>
          </div>
        </div>

        <div v-if="pay.pkt === 'designated'" class="pkt-pick">
          <div class="pp-head">选同学（{{ pay.targets.length }} 人）</div>
          <div class="pay-row" style="border-bottom:none;padding-bottom:6px">
            <span>筛选</span>
            <input v-model.trim="pay.peopleQ" type="text" placeholder="名字 / 学号" />
          </div>
          <div class="people-list pick">
            <button v-for="p in chatFilteredPeople" :key="'pk' + p.user_id" class="people-item"
              :class="{ picked: pay.targets.indexOf(p.user_id) >= 0 }" @click="toggleChatTarget(p)">
              <span class="pi-name">{{ p.name }}</span>
              <span class="pi-id">{{ p.user_id }}</span>
              <span v-if="p.remote" class="cp-cross">跨班</span>
              <i class="pi-check fa-solid fa-check"></i>
            </button>
            <div v-if="!chatFilteredPeople.length" class="people-empty">没有匹配的同学</div>
          </div>
        </div>

        <div class="pay-row" v-if="pay.pkt !== 'designated'">
          <span>个数</span>
          <input v-model="pay.count" type="tel" placeholder="1–20" />
        </div>
        <div class="pay-row">
          <span>{{ pay.pkt === 'phrase' ? '口令' : '祝福语' }}</span>
          <input v-model="pay.note" :maxlength="pay.pkt === 'phrase' ? 12 : 20"
            :placeholder="pay.pkt === 'phrase' ? '领红包要输这句口令' : '恭喜发财'" />
        </div>
        <div class="pay-hint">
          发出去先冻结，同学领到才真正扣款；24 小时没领完自动退回。
          <template v-if="pay.pkt === 'designated'"><br />只有选中的同学能领，含外班同学会自动生成红包码。</template>
          <template v-else-if="pay.pkt === 'phrase'"><br />领的时候必须<b>原样输入口令</b>，发到聊天里让大家照着输。</template>
          <template v-else-if="pay.scope === 'cross'"><br /><b>跨班红包</b>卡片里会带 6 位红包码，外班同学点开即可领取。</template>
        </div>
        <button class="pay-primary pay-primary--packet" :disabled="pay.busy" @click="payNext">塞钱进红包</button>
      </div>
    </PayPage>

    <PayPage
      :visible="pay.view === 'pin'"
      :title="pay.kind === 'packet' ? '发红包' : '转账'"
      subtitle="验证支付密码"
      @close="closePay"
    >
      <PayPinPad
        :title="pay.kind === 'packet' ? '塞钱进红包' : ('转给 ' + (pay.toName || pay.to || '同学'))"
        :amount="(pay.amount || '0') + ' 学元'"
        :subtitle="pay.kind === 'packet' ? ('共 ' + (pay.count || 1) + ' 个') : '转账'"
        :error="pay.pinError"
        :disabled="pay.busy"
        :pool.sync="pay.pool"
        :cash-available="payAvailCash"
        :grant-available="payAvailGrant"
        show-pool
        @submit="submitPin"
        @cancel="closePay"
        @forgot="forgotPin"
      />
    </PayPage>

    <PayPage :visible="pay.view === 'setup'" title="设置支付密码" subtitle="设置好就能转账 / 发红包" @close="closePay">
      <div class="pay-form">
        <div class="pay-row">
          <span>支付密码</span>
          <input v-model="pay.setupPin" type="password" inputmode="numeric" maxlength="6" placeholder="6 位数字" />
        </div>
        <div class="pay-row">
          <span>登录密码</span>
          <input v-model="pay.setupPassword" type="password" maxlength="64" placeholder="验证是你本人" />
        </div>
        <div class="pay-hint" :style="pay.pinError ? 'color:#E4574F' : ''">
          {{ pay.pinError || '支付密码只用于花钱，和登录密码分开；连错 5 次锁 15 分钟。' }}
        </div>
        <button class="pay-primary" :disabled="pay.busy" @click="submitSetup">
          {{ pay.busy ? '处理中…' : '确认设置' }}
        </button>
        <button class="pin-mode-link" @click="forgotPin">已经设过？用登录密码重设</button>
      </div>
    </PayPage>

    <PayPage :visible="pay.view === 'result'" :title="(pay.result && pay.result.title) || '结果'" @close="closePay">
      <!-- party：抢到了红包。顶部是翻开的红包封（金印盖朝天），金币从封里撒出来，
           金额从 0 滚到面额——「拆」的余韵留在这里收尾。 -->
      <div class="pay-result" :class="{ 'pay-result--party': pay.result && pay.result.party }">
        <template v-if="pay.result && pay.result.party">
          <div class="party-pack" aria-hidden="true" :style="partySkinVars">
            <div class="party-pack-lid"></div>
            <div class="party-pack-pocket"><span class="party-pack-seal">学</span></div>
          </div>
          <div class="gold-rain" aria-hidden="true">
            <span v-for="n in 8" :key="'gc' + n" class="gold-coin" :class="'gold-coin--' + n"></span>
          </div>
          <div class="pay-result-amount party-amount">{{ partyAmount }}</div>
          <div class="pay-result-text">{{ pay.result && pay.result.text }}</div>
        </template>
        <template v-else>
          <div class="pay-result-icon" :class="{ fail: pay.result && !pay.result.ok }">
            <i :class="pay.result && pay.result.ok ? 'fa-solid fa-check' : 'fa-solid fa-xmark'"></i>
          </div>
          <div v-if="pay.result && pay.result.amount" class="pay-result-amount">{{ pay.result.amount }}</div>
          <div class="pay-result-text">{{ pay.result && pay.result.text }}</div>
        </template>
        <button v-if="pay.result && (pay.result.packetId || pay.result.crossClaims)" class="pay-secondary" @click="openResultPacketDetail">查看谁领了</button>
        <button v-if="pay.result && pay.result.again === 'transfer'" class="pay-secondary" @click="againTransferChat">再转一笔</button>
        <button class="pay-primary party-done" :class="{ 'pay-primary--packet': !(pay.result && pay.result.party) }" @click="closePay">完成</button>
      </div>
    </PayPage>

    <PayPage :visible="pay.view === 'open'" title="" light @close="closePay">
      <!-- 学元红包：绒面纸红 + 品牌金印。封上一枚「学」字圆章，
           按钮是同一枚印的放大——按下去，金币从印里爆出来。 -->
      <div class="open-pk" :class="{ 'open-pk--busy': pay.busy }" :style="openSkinVars">
        <div class="open-pk-aura"></div>
        <div class="open-pk-pack" :class="{ 'open-pk-pack--phrase': pay.open && pay.open.kind === 'phrase' }">
          <div class="pack-flap"></div>
          <div class="pack-seal"><span>{{ packSealChar }}</span></div>
          <div class="pack-greet">{{ pay.open ? (pay.open.note || '恭喜发财') : '' }}</div>
          <div class="pack-from">{{ pay.open ? ((pay.open.sender_name || '同学') + ' 的' + (pay.open.kind === 'designated' ? '专属红包' : (pay.open.kind === 'phrase' ? '口令红包' : '红包'))) : '' }}</div>
        </div>
        <!-- 拆开中：点击瞬间就开始（不等网络结果），红包封抖动 + 金光脉冲。
             跨班直领一次 RTT ~300ms，动画还在播结果就到了 —— 学生感知就是「立马领」。 -->
        <div v-if="pay.busy" class="open-pk-opening" aria-live="polite">
          <div class="open-pk-opening-ring"></div>
          <div class="open-pk-opening-text">{{ pay.openStatus || '拆开中…' }}</div>
        </div>
        <button v-else class="open-pk-btn" @click="claimOpenPacket">
          <span class="open-pk-btn-face">拆</span>
        </button>
        <div v-if="pay.open && pay.open.kind === 'phrase'" class="open-pk-phrase">
          <input v-model.trim="pay.openPhrase" maxlength="12" placeholder="输入口令" @keyup.enter="claimOpenPacket" />
        </div>
        <div v-if="pay.open && pay.open.kind === 'phrase'" class="open-pk-phrase-tip">口令就是封上那句，原样输入</div>
      </div>
    </PayPage>

    <!-- ===== 收款 / 群收款（聊天内发起） ===== -->
    <PayPage :visible="pay.view === 'collect'" title="发起收款" subtitle="每人付一份，付了才算" @close="closePay">
      <div class="pay-form">
        <div class="pay-row">
          <span>方式</span>
          <div class="scope-seg">
            <button :class="{ active: pay.collectMode === 'fixed' }" :aria-pressed="pay.collectMode === 'fixed'"
              @click="pay.collectMode = 'fixed'">每人固定</button>
            <button :class="{ active: pay.collectMode === 'split' }" :aria-pressed="pay.collectMode === 'split'"
              @click="pay.collectMode = 'split'">群收款均摊</button>
          </div>
        </div>
        <div class="pay-row">
          <span>事由</span>
          <input v-model.trim="pay.collectTitle" maxlength="40" placeholder="如：运动会买水" aria-label="收款事由" />
        </div>
        <div class="pay-row">
          <span>{{ pay.collectMode === 'split' ? '总额' : '每人' }}</span>
          <input :value="pay.collectMode === 'split' ? pay.collectTotal : pay.collectAmount" type="text"
            inputmode="decimal" maxlength="12"
            :placeholder="pay.collectMode === 'split' ? '收款总额（学元）' : '每人金额（学元）'"
            :aria-label="pay.collectMode === 'split' ? '收款总额（学元）' : '每人金额（学元）'" @input="onChatCollectAmountInput" />
        </div>
        <div v-if="pay.collectMembers.length > 1" class="pay-row" style="border-bottom:none">
          <span>付款人</span>
          <button class="pay-secondary" @click="pay.collectPickOpen = !pay.collectPickOpen">
            {{ pay.collectMembers.length }} 人 · {{ pay.collectPickOpen ? '收起' : '调整' }}
          </button>
        </div>
        <div v-if="pay.collectPickOpen && chatCollectCandidates.length" class="people-list pick">
          <button v-for="p in chatCollectCandidates" :key="'cc' + p.user_id" class="people-item"
            :class="{ picked: pay.collectMembers.indexOf(p.user_id) >= 0 }" @click="toggleChatCollectMember(p.user_id)">
            <span class="pi-name">{{ p.name }}</span>
            <span class="pi-id">{{ p.user_id }}</span>
            <em v-if="p.remote" class="cp-cross">外班</em>
            <i class="pi-check fa-solid fa-check"></i>
          </button>
        </div>
        <div class="pay-hint">
          {{ !pay.collectMembers.length
            ? '还没选到付款人，请重试或改成每人固定'
            : (pay.collectMode === 'split'
              ? ((currentChat === 'public' ? '班群' : '群内') + ' ' + pay.collectMembers.length + ' 人 · 每人约 ' + fmtMoney(Number(pay.collectTotal || 0) / pay.collectMembers.length) + ' 学元（余数由最后一位承担）')
              : ('收款对象：' + (pay.collectNames || '同学'))) }}
          · 每人最多 {{ payLimit }} 学元
        </div>
        <button class="pay-primary" :disabled="pay.busy || !chatCollectReady" @click="submitCollectRequest">
          {{ pay.busy ? '发出中…' : '发出收款单' }}
        </button>
      </div>
    </PayPage>

    <!-- ===== 收款单详情：进度 / 成员 / 付款 ===== -->
    <PayPage :visible="pay.view === 'collectDetail'" :title="pay.collectStep === 'pin' ? '付款' : (pay.collectDetail && pay.collectDetail.is_creator ? '收款进度' : '收款单')"
      subtitle="学元收款" @close="closePay">
      <div v-if="pay.collectStep === 'pin'">
        <PayPinPad
          :title="'支付 ' + fmtMoney(pay.collectDetail ? pay.collectDetail.my_amount : 0) + ' 学元'"
          :amount="fmtMoney(pay.collectDetail ? pay.collectDetail.my_amount : 0) + ' 学元'"
          :subtitle="pay.collectDetail ? pay.collectDetail.title : ''"
          :error="pay.pinError"
          :disabled="pay.busy"
          :pool.sync="pay.pool"
          :cash-available="Number(payAvailCash)"
          :grant-available="Number(payAvailGrant)"
          show-pool
          @submit="submitCollectPay"
          @cancel="pay.collectStep = 'detail'"
          @forgot="forgotPin"
        />
      </div>
      <div v-else-if="pay.collectDetail" class="pay-form">
        <div class="ct-summary">
          <div class="ct-summary-title">{{ pay.collectDetail.title }}</div>
          <div class="ct-summary-sub">
            {{ pay.collectDetail.creator }} 发起 · {{ pay.collectDetail.mode === 'split' ? '群收款均摊' : '每人固定' }} ·
            {{ pay.collectDetail.paid_count }}/{{ pay.collectDetail.member_count }} 人已付
          </div>
        </div>
        <div class="pay-amount">
          <span class="pay-currency">学</span>
          <span class="ct-amount">{{ fmtMoney(pay.collectDetail.is_creator ? pay.collectDetail.total : (pay.collectDetail.my_amount || pay.collectDetail.per)) }}</span>
          <span class="pay-unit">学元</span>
        </div>
        <div v-if="pay.collectLoading" class="pk-detail-empty">加载中…</div>
        <div v-else class="pk-detail-list">
          <div v-for="m in pay.collectDetail.members" :key="m.user_id" class="pk-detail-row collect-detail-row">
            <span class="pk-detail-name">{{ m.net_name || m.user_id }}<em v-if="m.status === 'paid'">已付</em><em v-else class="pending-tag">待付</em></span>
            <span class="pk-detail-amount">{{ fmtMoney(m.amount) }}</span>
          </div>
        </div>
        <button v-if="pay.collectDetail.can_pay" class="pay-primary" @click="pay.collectStep = 'pin'">
          付 {{ fmtMoney(pay.collectDetail.my_amount) }} 学元
        </button>
        <button v-if="pay.collectDetail.is_creator && pay.collectDetail.status === 'open'" class="pay-secondary" @click="endCollectDetail">结束收款</button>
        <div v-if="pay.collectError" class="pay-hint">{{ pay.collectError }}</div>
      </div>
      <div v-else class="pay-form"><div class="pk-detail-empty">{{ pay.collectError || '收款单加载中…' }}</div></div>
    </PayPage>

    <!-- ===== 外班收款单：在自己班走跨班转账付款 ===== -->
    <PayPage :visible="pay.view === 'collectCross'" :title="pay.collectStep === 'pin' ? '跨班付款' : '外班收款单'"
      subtitle="通过跨班转账付款，到账后自动核销" @close="closePay">
      <div v-if="pay.collectStep === 'pin'">
        <PayPinPad
          :title="'付 ' + fmtMoney(pay.collectCross ? pay.collectCross.amount : 0) + ' 学元'"
          :amount="fmtMoney(pay.collectCross ? pay.collectCross.amount : 0) + ' 学元'"
          :subtitle="pay.collectCross ? pay.collectCross.title : ''"
          :error="pay.pinError"
          :disabled="pay.busy"
          :pool.sync="pay.pool"
          :cash-available="Number(payAvailCash)"
          :grant-available="Number(payAvailGrant)"
          show-pool
          @submit="submitCollectCrossPay"
          @cancel="pay.collectStep = 'detail'"
          @forgot="forgotPin"
        />
      </div>
      <div v-else-if="pay.collectCross" class="pay-form">
        <div class="ct-summary">
          <div class="ct-summary-title">{{ pay.collectCross.title }}</div>
          <div class="ct-summary-sub">{{ pay.collectCross.creator }} 发起 · 来自其他班</div>
        </div>
        <div class="pay-amount">
          <span class="pay-currency">学</span>
          <span class="ct-amount">{{ fmtMoney(pay.collectCross.amount) }}</span>
          <span class="pay-unit">学元</span>
        </div>
        <div class="pay-hint">在你所在的班扣款，跨班到账后对方的收款单会自动记为已付，不用再手动说一声。</div>
        <button class="pay-primary" @click="pay.collectStep = 'pin'">
          跨班付款 {{ fmtMoney(pay.collectCross.amount) }} 学元
        </button>
      </div>
    </PayPage>

    <PayPage :visible="pay.view === 'detail'" title="红包领取记录" @close="closePay">
      <div class="pk-detail">
        <div v-if="pay.detail" class="pk-detail-head">
          <div class="pk-detail-note">{{ pay.detail.note || '恭喜发财' }}</div>
          <div class="pk-detail-sub">
            {{ pay.detail.sender_name }} 发出 · {{ pay.detail.claimed_count }}/{{ pay.detail.count }} 个已领
          </div>
          <div class="pk-detail-total">共 {{ Number(pay.detail.total).toFixed(2) }} 学元</div>
        </div>
        <div v-if="pay.detailLoading" class="pk-detail-empty">加载中…</div>
        <div v-else-if="!pay.detail || !pay.detail.claims.length" class="pk-detail-empty">还没有人领取</div>
        <div v-else class="pk-detail-list">
          <div v-for="c in pay.detail.claims" :key="c.user_id" class="pk-detail-row" :class="{ 'pk-best-row': isBestClaim(c) }">
            <span class="pk-detail-avatar">{{ (c.name || '?').slice(0, 1) }}</span>
            <span class="pk-detail-name">{{ c.name }}<em v-if="c.remote">外班</em><em v-if="isBestClaim(c)" class="pk-best"><i class="fa-solid fa-crown"></i>手气最佳</em></span>
            <span class="pk-detail-amount">+{{ Number(c.amount).toFixed(2) }}</span>
          </div>
        </div>
        <div v-if="pay.detail && pay.detail.remaining > 0" class="pk-detail-foot">
          还剩 {{ Number(pay.detail.remaining).toFixed(2) }} 学元，过期后自动退回
        </div>
      </div>
    </PayPage>

    <!-- Context Menu -->
    <transition name="fade-quick">
      <div v-if="showContextMenu" class="context-menu-overlay" @click="closeContextMenu">
        <div
          class="context-menu-popup"
          :style="{ top: contextMenuPos.y + 'px', left: contextMenuPos.x + 'px' }"
          @click.stop
        >
          <!-- 表情回应此前只有「点已有徽章」一条路，没人能加第一个 → message_reactions 恒为 0 -->
          <div v-if="contextMenuTarget" class="ctx-reactions">
            <button v-for="e in reactionEmojis" :key="e" class="ctx-reaction" type="button"
              :aria-label="'回应 ' + e" @click="addReaction(e)">{{ e }}</button>
          </div>
          <button class="ctx-item" @click="handleContextAction('reply')">
            <i class="fa-solid fa-reply"></i> 回复
          </button>
          <button v-if="!isCardMessage(contextMenuTarget)" class="ctx-item" @click="handleContextAction('copy')">
            <i class="fa-regular fa-copy"></i> 复制
          </button>
          <button class="ctx-item" @click="handleContextAction('forward')">
            <i class="fa-solid fa-share"></i> 转发
          </button>
          <button v-if="contextMenuMediaUrl" class="ctx-item" @click="handleContextAction('saveMedia')">
            <i class="fa-solid fa-cloud-arrow-up"></i> 转存到云盘
          </button>
          <button v-if="contextMenuTarget && canRecallMessage(contextMenuTarget)" class="ctx-item ctx-item-danger" @click="handleContextAction('delete')">
            <i class="fa-solid fa-rotate-left"></i> 撤回
          </button>
        </div>
      </div>
    </transition>

    <!-- Image Preview -->
    <ImagePreview :visible="showImagePreview" :image-url="mediaPreviewUrl" :media-type="mediaPreviewType" :media-list="mediaPreviewList" @close="closeImagePreview" />

    <!-- Create Group Modal -->
    <transition name="modal-fade">
      <div v-if="showCreateGroup" class="modal-overlay" @click.self="showCreateGroup = false">
        <div class="modal-card">
          <h3 class="modal-title">创建群组</h3>
          <div class="form-group">
            <input v-model="newGroupName" class="form-input" placeholder="群组名称" />
          </div>
          <div class="form-group">
            <div class="member-select-label">选择成员 <span class="selected-count">({{ newGroupMembers.length }} 人)</span></div>
            <input v-model="createGroupSearch" @input="onUserSearchInput('createGroup')" class="form-input member-search-input" placeholder="搜索真实姓名 / 学号 / 昵称..." />
            <div class="member-select-list scrollbar-thin">
              <label v-for="user in createGroupCandidates" :key="user.user_id" class="member-select-item member-select-item-rich">
                <input type="checkbox" :value="user.user_id" v-model="newGroupMembers" />
                <UserAvatar :user-id="user.user_id" :name="user.net_name || user.real_name || user.user_id" :size="28" class="member-select-avatar" />
                <span class="member-select-text">
                  <span class="member-select-name">{{ user.net_name || user.real_name || user.user_id }}</span>
                  <span class="member-select-meta">{{ user.user_id }}<template v-if="user.class_label"> · {{ user.class_label }}</template></span>
                </span>
              </label>
              <div v-if="userSearchLoading.createGroup" class="empty-hint">正在搜索...</div>
              <div v-else-if="createGroupCandidates.length === 0" class="empty-hint">没有匹配的用户</div>
            </div>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="closeCreateGroup">取消</button>
            <button class="btn-confirm" @click="createGroup" :disabled="!newGroupName.trim() || newGroupMembers.length === 0">创建</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Conversation inspectors share one material and grouped system lists. -->
    <transition name="chat-inspector">
      <div v-if="showGroupSettings" class="settings-overlay" @click.self="closeGroupSettings">
      <div class="settings-panel" ref="groupSettingsDialog" role="dialog" aria-modal="true" aria-labelledby="group-settings-title" tabindex="-1">
        <div class="settings-header">
          <span class="settings-heading">聊天信息</span>
          <button class="settings-close" aria-label="关闭聊天信息" @click="closeGroupSettings"><SystemSymbol name="close" :size="20" /></button>
        </div>
        <div class="settings-body scrollbar-thin">
          <div class="settings-summary">
            <UserAvatar :user-id="currentChat" :name="currentGroup ? currentGroup.group_name : chatTitle" :lookup="false" :size="64" class="settings-summary-avatar" />
            <h2 id="group-settings-title" class="settings-title">{{ currentGroup ? currentGroup.group_name : chatTitle }}</h2>
            <p class="settings-summary-detail">{{ currentGroup && currentGroup.is_class_group ? '班级群' : '群聊' }} · {{ currentGroupMembers.length }} 位成员</p>
          </div>
          <section v-if="currentGroup && !(currentGroup.is_class_group)" class="settings-section" aria-labelledby="group-settings-profile">
            <h3 id="group-settings-profile" class="settings-section-title">群资料</h3>
            <div class="settings-list">
              <div v-if="editingDescription" class="announcement-editor">
                <textarea v-model="descriptionText" class="announcement-textarea" aria-label="群简介" placeholder="介绍一下这个群..." rows="3" maxlength="200"></textarea>
                <div class="announcement-editor-actions">
                  <button class="btn-cancel-sm" @click="editingDescription = false">取消</button>
                  <button class="btn-confirm-sm" @click="saveDescription">保存</button>
                </div>
              </div>
              <div v-else class="settings-row">
                <span class="settings-row-label">群简介</span>
                <span class="settings-row-value">{{ currentGroup.description || '未设置' }}</span>
                <button v-if="isGroupManagerOfCurrent" class="settings-mini-btn" @click="startEditDescription">编辑</button>
              </div>
              <div class="settings-row">
                <span class="settings-row-label">我的群昵称</span>
                <input v-model="groupNicknameText" class="form-input settings-remark-input" aria-label="我在本群的昵称" placeholder="设置群昵称" maxlength="20" @change="saveGroupNickname" />
              </div>
            </div>
          </section>
          <section v-if="isGroupManagerOfCurrent && !(currentGroup && currentGroup.is_class_group)" class="settings-section" aria-labelledby="group-settings-conversation">
            <h3 id="group-settings-conversation" class="settings-section-title">会话</h3>
            <div class="settings-list">
              <button v-if="!editingGroupName" class="settings-action-btn" ref="groupNameEditButton" aria-label="修改群名称" @click="startEditGroupName">
                <SystemSymbol name="people" :size="20" /><span class="settings-row-label">群名称</span><span class="settings-row-value">{{ currentGroup ? currentGroup.group_name : '' }}</span><SystemSymbol name="chevron-right" :size="16" class="settings-chevron" />
              </button>
              <div v-else class="group-name-edit-wrap">
                <input v-model="editingGroupNameText" class="group-name-edit-input" aria-label="群名称" maxlength="30" @keyup.enter="saveGroupName" ref="groupNameInput" />
                <div class="announcement-editor-actions">
                  <button class="btn-cancel-sm" @click="editingGroupName = false">取消</button>
                  <button class="btn-confirm-sm" @click="saveGroupName">保存</button>
                </div>
              </div>
              <div v-if="isGroupOwnerOfCurrent" class="settings-row">
                <span class="settings-row-label">入群方式</span>
                <select class="settings-select" aria-label="入群方式" :value="currentJoinPolicy" @change="saveJoinPolicy($event.target.value)">
                  <option value="auto">自动通过</option>
                  <option value="approval">需要群主审批</option>
                </select>
              </div>
              <div v-if="isGroupOwnerOfCurrent" class="settings-row">
                <SystemSymbol name="bell" :size="20" />
                <span class="settings-row-label">全员禁言</span>
                <label class="toggle-switch">
                  <input type="checkbox" aria-label="全员禁言" :checked="currentMuteAll" @change="saveMuteAll($event.target.checked)" />
                  <span class="toggle-slider"></span>
                </label>
              </div>
            </div>
          </section>
          <section class="settings-section" aria-labelledby="group-settings-preferences">
            <h3 id="group-settings-preferences" class="settings-section-title">偏好</h3>
            <div class="settings-list">
            <div class="settings-row">
              <SystemSymbol name="bell" :size="20" />
              <span class="settings-row-label">消息免打扰</span>
              <label class="toggle-switch">
                <input type="checkbox" aria-label="消息免打扰" :checked="isCurrentDnd" @change="toggleDnd(currentChat, $event.target.checked)" />
                <span class="toggle-slider"></span>
              </label>
            </div>
            <div class="settings-row">
              <SystemSymbol name="pin" :size="20" />
              <span class="settings-row-label">置顶聊天</span>
              <label class="toggle-switch">
                <input type="checkbox" aria-label="置顶聊天" :checked="isCurrentPinned" @change="togglePin(currentChat)" />
                <span class="toggle-slider"></span>
              </label>
            </div>
            </div>
          </section>
          <section class="settings-section" aria-labelledby="group-settings-members">
            <h3 id="group-settings-members" class="settings-section-title">成员 <span>{{ currentGroupMembers.length }}</span></h3>
            <div class="settings-list">
            <input v-if="currentGroupMembers.length > 5" v-model="memberSearch" class="form-input member-search-input" placeholder="搜索群成员：真实姓名 / 学号 / 昵称" aria-label="搜索群成员" />
            <div class="member-list" role="list" aria-label="群成员">
              <div v-for="member in visibleSettingsMembers" :key="member.user_id" class="member-item" role="listitem">
                <div class="member-avatar-wrap">
                  <UserAvatar :user-id="member.user_id" :name="member.net_name || member.real_name" :size="36" />
                  <div v-if="isUserOnline(member.user_id)" class="member-online-dot"></div>
                </div>
                <span class="member-text">
                  <span class="member-name">{{ displayMemberName(member) }}</span>
                  <span class="member-meta">{{ member.user_id }}<template v-if="member.real_name && member.net_name && member.net_name !== member.real_name"> · {{ member.net_name }}</template></span>
                </span>
                <span v-if="currentGroup && member.user_id === currentGroup.creator_id" class="member-role role-owner">群主</span>
                <span v-else-if="isGroupAdminMember(member)" class="member-role role-admin">管理员</span>
                <span v-else class="member-role role-member">成员</span>
                <button
                  v-if="isGroupOwnerOfCurrent && currentGroup && member.user_id !== currentGroup.creator_id"
                  class="settings-mini-btn"
                  @click="toggleGroupAdmin(member)"
                  :title="isGroupAdminMember(member) ? '撤销管理员' : '设为管理员'"
                >{{ isGroupAdminMember(member) ? '撤销' : '管理员' }}</button>
                <button
                  v-if="isGroupManagerOfCurrent && currentGroup && member.user_id !== currentGroup.creator_id"
                  class="member-kick-btn"
                  @click="kickMember(member)"
                  title="移出群聊"
                  :aria-label="'移出群聊：' + (member.net_name || member.real_name || member.user_id)"
                ><SystemSymbol name="minus" :size="20" /></button>
              </div>
              <div v-if="visibleSettingsMembers.length === 0" class="empty-hint">没有匹配的群成员</div>
            </div>
            <button v-if="currentGroupMembers.length > 4" class="settings-action-btn" :aria-expanded="settingsMembersExpanded ? 'true' : 'false'" @click="settingsMembersExpanded = !settingsMembersExpanded"><SystemSymbol name="people" :size="20" /><span class="settings-row-label">{{ settingsMembersExpanded ? '收起成员列表' : '查看全部 ' + currentGroupMembers.length + ' 位成员' }}</span><SystemSymbol :name="settingsMembersExpanded ? 'chevron-up' : 'chevron-down'" :size="16" class="settings-chevron" /></button>
            <button v-if="!(currentGroup && currentGroup.is_class_group)" class="settings-action-btn" @click="openInviteModal"><SystemSymbol name="plus" :size="20" /><span class="settings-row-label">邀请入群</span><SystemSymbol name="chevron-right" :size="16" class="settings-chevron" /></button>
            </div>
          </section>
          <section v-if="isGroupManagerOfCurrent && currentJoinPolicy === 'approval'" class="settings-section" aria-labelledby="group-settings-requests">
            <h3 id="group-settings-requests" class="settings-section-title">入群申请 <span v-if="joinRequests.length">{{ joinRequests.length }}</span></h3>
            <div class="settings-list">
              <div v-for="r in joinRequests" :key="r.id" class="join-request-item">
                <div class="join-request-info">
                  <span class="member-name">{{ r.user_name }}</span>
                  <span class="member-meta">{{ r.user_id }}<template v-if="r.invited_by"> · 由 {{ r.invited_by }} 邀请</template></span>
                </div>
                <div class="join-request-actions">
                  <button class="announcement-mini-btn" @click="handleJoinRequest(r, true)">同意</button>
                  <button class="announcement-mini-btn announcement-mini-danger" @click="handleJoinRequest(r, false)">拒绝</button>
                </div>
              </div>
              <div v-if="joinRequests.length === 0" class="announcement-empty">暂无待处理申请</div>
            </div>
          </section>
          <section class="settings-section" aria-labelledby="group-settings-announcement">
            <h3 id="group-settings-announcement" class="settings-section-title">群公告 <span v-if="currentAnnouncements.length">{{ currentAnnouncements.length }}</span></h3>
            <div class="settings-list">
            <!-- 回执是「本群公告」维度的一组状态，不是每条公告各自的数据，只在分区显示一次 -->
            <div v-if="currentAnnouncements.length && announcementReaders.total" class="announcement-readers-summary">全员已确认 {{ announcementReaders.acknowledged.length }}/{{ announcementReaders.total }} 人</div>
            <div v-if="announcementEditor.mode" class="announcement-editor">
              <textarea v-model="announcementEditor.text" class="announcement-textarea" ref="announcementInput" aria-label="群公告内容" placeholder="输入群公告内容..." rows="4" maxlength="1000"></textarea>
              <div class="announcement-editor-actions">
                <button class="btn-cancel-sm" @click="cancelAnnouncementEditor">取消</button>
                <button class="btn-confirm-sm" @click="saveAnnouncement" :disabled="!announcementEditor.text.trim()">保存</button>
              </div>
            </div>
            <template v-else>
              <div v-if="currentAnnouncements.length === 0" class="announcement-empty">暂无公告</div>
              <div v-for="ann in visibleAnnouncements" :key="ann.id" class="announcement-item">
                <div class="announcement-item-head">
                  <span class="announcement-author">{{ ann.author_name }}</span>
                  <span class="announcement-time">{{ formatAnnouncementTime(ann.created_at) }}{{ ann.updated_at ? ' · 已编辑' : '' }}</span>
                </div>
                <div class="announcement-item-content">{{ ann.content }}</div>
                <div v-if="isGroupManagerOfCurrent && !(currentGroup && currentGroup.is_class_group)" class="announcement-item-actions">
                  <button class="announcement-mini-btn" @click="editAnnouncement(ann)">编辑</button>
                  <button class="announcement-mini-btn announcement-mini-danger" @click="deleteAnnouncement(ann)">删除</button>
                </div>
              </div>
              <button v-if="currentAnnouncements.length > 3" class="settings-action-btn" @click="showAllAnnouncements = !showAllAnnouncements">
                <SystemSymbol :name="showAllAnnouncements ? 'chevron-up' : 'chevron-down'" :size="16" class="settings-chevron" />
                <span class="settings-row-label">{{ showAllAnnouncements ? '收起公告' : '查看全部 ' + currentAnnouncements.length + ' 条公告' }}</span>
              </button>
              <button v-if="isGroupManagerOfCurrent && !(currentGroup && currentGroup.is_class_group)" class="settings-action-btn" ref="announcementEditButton" @click="createAnnouncement">
                <SystemSymbol name="plus" :size="20" /><span class="settings-row-label">发布新公告</span><SystemSymbol name="chevron-right" :size="16" class="settings-chevron" />
              </button>
            </template>
            </div>
          </section>

          <section v-if="isGroupOwnerOfCurrent && !(currentGroup && currentGroup.is_class_group)" class="settings-section" aria-labelledby="group-settings-actions">
            <h3 id="group-settings-actions" class="settings-section-title">操作</h3>
            <div class="settings-list">
              <button class="settings-action-btn" @click="openTransferModal"><SystemSymbol name="arrow-up-right" :size="20" /><span class="settings-row-label">转让群聊</span><SystemSymbol name="chevron-right" :size="16" class="settings-chevron" /></button>
              <button class="settings-danger-btn" @click="dissolveGroup"><SystemSymbol name="trash" :size="20" /><span class="settings-row-label">解散群聊</span></button>
              <button class="settings-action-btn" @click="copyInviteLink"><SystemSymbol name="link" :size="20" /><span class="settings-row-label">复制邀请链接</span></button>
            </div>
          </section>
          <section v-else-if="!(currentGroup && currentGroup.is_class_group)" class="settings-section" aria-labelledby="group-settings-leave">
            <h3 id="group-settings-leave" class="settings-section-title">操作</h3>
            <div class="settings-list">
              <button class="settings-action-btn" @click="copyInviteLink"><SystemSymbol name="link" :size="20" /><span class="settings-row-label">复制邀请链接</span></button>
              <button class="settings-danger-btn" @click="leaveGroup"><SystemSymbol name="sign-out" :size="20" /><span class="settings-row-label">退出群聊</span></button>
            </div>
          </section>
        </div>
      </div>
      </div>
    </transition>

    <!-- Private Chat Settings Panel -->
    <transition name="chat-inspector">
      <div v-if="showPrivateSettings" class="settings-overlay" @click.self="showPrivateSettings = false">
      <div class="settings-panel" ref="privateSettingsDialog" role="dialog" aria-modal="true" aria-labelledby="private-settings-title" tabindex="-1">
        <div class="settings-header">
          <span class="settings-heading">聊天信息</span>
          <button class="settings-close" aria-label="关闭聊天信息" @click="showPrivateSettings = false"><SystemSymbol name="close" :size="20" /></button>
        </div>
        <div class="settings-body scrollbar-thin">
            <div class="settings-summary">
              <UserAvatar :user-id="currentChat" :name="currentPrivateContact ? getContactDisplayName(currentPrivateContact) : (chatTitle || currentChat)" :size="64" class="settings-summary-avatar" />
                <h2 id="private-settings-title" class="settings-title">{{ currentPrivateContact ? getContactDisplayName(currentPrivateContact) : (chatTitle || currentChat) }}</h2>
                <p class="settings-summary-detail" :class="{ online: isUserOnline(currentChat) }">
                  {{ isUserOnline(currentChat) ? (isRemoteUser(currentChat) ? '跨班在线' : '在线') : '离线' }}
                  <span v-if="isRemoteUser(currentChat)" class="settings-remote-label"> · 跨班联系人</span>
                </p>
                <p v-if="currentPrivateContact && friendRemarks[currentChat]" class="settings-summary-detail">{{ currentPrivateContact.net_name || currentPrivateContact.real_name }}</p>
            </div>
          <section class="settings-section" aria-labelledby="private-settings-contact">
            <h3 id="private-settings-contact" class="settings-section-title">联系人</h3>
            <div class="settings-list">
            <div class="settings-row">
              <SystemSymbol name="person" :size="20" />
              <span class="settings-row-label">好友备注</span>
              <input
                class="form-input settings-remark-input"
                v-model="editingRemark"
                aria-label="好友备注"
                @change="saveCurrentRemark"
                placeholder="添加备注..."
              />
            </div>
            </div>
          </section>
          <section class="settings-section" aria-labelledby="private-settings-preferences">
            <h3 id="private-settings-preferences" class="settings-section-title">偏好</h3>
            <div class="settings-list">
            <div class="settings-row">
              <SystemSymbol name="bell" :size="20" />
              <span class="settings-row-label">消息免打扰</span>
              <label class="toggle-switch">
                <input type="checkbox" aria-label="消息免打扰" :checked="isCurrentDnd" @change="toggleDnd(currentChat, $event.target.checked)" />
                <span class="toggle-slider"></span>
              </label>
            </div>
            <div class="settings-row">
              <SystemSymbol name="pin" :size="20" />
              <span class="settings-row-label">置顶聊天</span>
              <label class="toggle-switch">
                <input type="checkbox" aria-label="置顶聊天" :checked="isPinnedChat(currentChat)" @change="togglePin(currentChat, $event.target.checked)" />
                <span class="toggle-slider"></span>
              </label>
            </div>
            </div>
          </section>
          <section class="settings-section" aria-labelledby="private-settings-actions">
            <h3 id="private-settings-actions" class="settings-section-title">操作</h3>
            <div class="settings-list"><button class="settings-danger-btn" @click="clearPrivateChatHistory"><SystemSymbol name="trash" :size="20" /><span class="settings-row-label">清除聊天记录</span></button></div>
          </section>
        </div>
      </div>
      </div>
    </transition>

    <!-- Public Chat Settings Panel -->
    <transition name="chat-inspector">
      <div v-if="showPublicSettings" class="settings-overlay" @click.self="showPublicSettings = false">
      <div class="settings-panel" ref="publicSettingsDialog" role="dialog" aria-modal="true" aria-labelledby="public-settings-title" tabindex="-1">
        <div class="settings-header">
          <span class="settings-heading">聊天信息</span>
          <button class="settings-close" aria-label="关闭聊天信息" @click="showPublicSettings = false"><SystemSymbol name="close" :size="20" /></button>
        </div>
        <div class="settings-body scrollbar-thin">
          <div class="settings-summary">
            <div class="settings-summary-avatar settings-public-avatar" aria-hidden="true"><SystemSymbol name="people" :size="30" /></div>
            <h2 id="public-settings-title" class="settings-title">{{ chatTitle }}</h2>
            <p class="settings-summary-detail">公共会话</p>
          </div>
          <section class="settings-section" aria-labelledby="public-settings-preferences">
            <h3 id="public-settings-preferences" class="settings-section-title">偏好</h3>
            <div class="settings-list">
            <div class="settings-row">
              <SystemSymbol name="bell" :size="20" />
              <span class="settings-row-label">消息免打扰</span>
              <label class="toggle-switch">
                <input type="checkbox" aria-label="消息免打扰" :checked="isCurrentDnd" @change="toggleDnd('public', $event.target.checked)" />
                <span class="toggle-slider"></span>
              </label>
            </div>
            <div class="settings-row">
              <SystemSymbol name="pin" :size="20" />
              <span class="settings-row-label">置顶聊天</span>
              <label class="toggle-switch">
                <input type="checkbox" aria-label="置顶聊天" :checked="isPinnedChat('public')" @change="togglePin('public', $event.target.checked)" />
                <span class="toggle-slider"></span>
              </label>
            </div>
            </div>
          </section>
        </div>
      </div>
      </div>
    </transition>

    <!-- Invite Modal -->
    <transition name="modal-fade">
      <div v-if="showInviteModal" class="modal-overlay" @click.self="showInviteModal = false">
        <div class="modal-card" ref="inviteSettingsDialog" role="dialog" aria-modal="true" aria-label="邀请入群" tabindex="-1">
          <h3 class="modal-title">邀请入群</h3>
          <p class="modal-desc">可按真实姓名、学号或昵称搜索，不限已有联系人</p>
          <input v-model="inviteSearch" @input="onUserSearchInput('invite')" class="form-input member-search-input" aria-label="按姓名、学号或昵称搜索用户" placeholder="搜索真实姓名 / 学号 / 昵称..." />
          <div class="member-select-list scrollbar-thin" style="max-height: 300px;">
            <label v-for="user in inviteCandidates" :key="user.user_id" class="member-select-item member-select-item-rich">
              <input type="checkbox" :value="user.user_id" v-model="inviteUserIds" />
              <UserAvatar :user-id="user.user_id" :name="user.net_name || user.real_name || user.user_id" :size="28" class="member-select-avatar" />
              <span class="member-select-text">
                <span class="member-select-name">{{ user.net_name || user.real_name || user.user_id }}</span>
                <span class="member-select-meta">{{ user.user_id }}<template v-if="user.class_label"> · {{ user.class_label }}</template><template v-if="user.in_contacts"> · 好友</template></span>
              </span>
            </label>
            <div v-if="userSearchLoading.invite" class="empty-hint">正在搜索...</div>
            <div v-else-if="inviteCandidates.length === 0" class="empty-hint">没有匹配的用户</div>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="showInviteModal = false">取消</button>
            <button class="btn-secondary" @click="copyInviteLink"><i class="fa-solid fa-link"></i> 复制邀请链接</button>
            <button class="btn-confirm" @click="inviteSelectedUsers" :disabled="inviteUserIds.length === 0">邀请</button>
          </div>
        </div>
      </div>
    </transition>


    <!-- 通过邀请链接申请入群 -->
    <transition name="modal-fade">
      <div v-if="showJoinGroupPrompt" class="modal-overlay">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="加入群聊">
          <h3 class="modal-title">加入群聊</h3>
          <p class="modal-desc">{{ joinGroupPromptName }}</p>
          <div class="modal-actions">
            <button class="btn-cancel" @click="showJoinGroupPrompt = false">取消</button>
            <button class="btn-confirm" @click="confirmJoinGroup">申请加入</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Transfer Modal -->
    <transition name="modal-fade">
      <div v-if="showTransferModal" class="modal-overlay" @click.self="showTransferModal = false">
        <div class="modal-card" ref="transferSettingsDialog" role="dialog" aria-modal="true" aria-label="转让群聊" tabindex="-1">
          <h3 class="modal-title">转让群聊</h3>
          <p class="modal-desc">选择新的群主：</p>
          <div class="member-select-list scrollbar-thin" style="max-height: 300px;">
            <button
              v-for="member in transferableMembers"
              :key="member.user_id"
              class="member-select-item member-select-item-clickable"
              type="button"
              @click="confirmTransfer(member.user_id)"
            >
              <UserAvatar :user-id="member.user_id" :name="member.net_name || member.real_name" :size="28" class="member-select-avatar" />
              <span class="member-select-name">{{ member.net_name || member.real_name || member.user_id }}</span>
            </button>
            <div v-if="transferableMembers.length === 0" class="empty-hint">没有可转让的成员</div>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="showTransferModal = false">取消</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Confirm Dialog -->
    <transition name="modal-fade">
      <div v-if="confirmDialog" class="modal-overlay" @click.self="confirmDialog = null">
        <div class="modal-card" ref="confirmSettingsDialog" role="alertdialog" aria-modal="true" aria-labelledby="chat-confirm-title" aria-describedby="chat-confirm-message" tabindex="-1">
          <h3 id="chat-confirm-title" class="modal-title">{{ confirmDialog.title }}</h3>
          <p id="chat-confirm-message" class="modal-desc">{{ confirmDialog.message }}</p>
          <div class="modal-actions">
            <button class="btn-cancel" @click="confirmDialog = null">取消</button>
            <button class="btn-confirm btn-confirm-danger" @click="onConfirmDialog">确认</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Announcement Popup Modal -->
    <transition name="modal-fade">
      <div v-if="showAnnouncementPopup" class="modal-overlay">
        <div class="modal-card announcement-popup-modal">
          <h3 class="modal-title">
            <i class="fa-solid fa-bullhorn"></i> 群公告
          </h3>
          <p v-if="announcementPopupMeta" class="announcement-popup-meta">{{ announcementPopupMeta }}</p>
          <div class="announcement-popup-content scrollbar-thin">
            {{ announcementPopupContent }}
          </div>
          <div class="modal-actions">
            <button class="btn-confirm" @click="acknowledgeAnnouncement">我知道了</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Forward Share Modal -->
    <transition name="modal-fade">
      <div v-if="showForwardModal" class="modal-overlay" @click.self="showForwardModal = false">
        <div class="modal-card forward-modal-card">
          <h3 class="modal-title"><i class="fa-solid fa-share"></i> 分享到聊天</h3>
          <div class="forward-preview-card">
            <div class="forward-preview-type">{{ forwardModalTypeLabel }}</div>
            <div class="forward-preview-title">{{ forwardPreviewTitle }}</div>
            <div v-if="pendingForward && (pendingForward.canteen || pendingForward.location)" class="forward-preview-meta">
              <span v-if="pendingForward.canteen"><i class="fa-solid fa-utensils"></i> {{ pendingForward.canteen }}{{ pendingForward.window ? ' · ' + pendingForward.window : '' }}</span>
              <span v-if="pendingForward.location"><i class="fa-solid fa-location-dot"></i> {{ pendingForward.location }}</span>
            </div>
            <div v-if="pendingForward && pendingForward.songCount" class="forward-preview-meta">
              <span><i class="fa-solid fa-music"></i> {{ pendingForward.songCount }} 首歌曲</span>
            </div>
            <div class="forward-preview-content">{{ forwardPreviewContent }}</div>
          </div>
          <div class="forward-target-list scrollbar-thin">
            <div class="sidebar-search-bar" style="position: sticky; top: 0; z-index: 2; background: var(--bg-color, #fff); padding: 8px 10px 4px;">
              <div class="search-input-wrap">
                <i class="fa-solid fa-magnifying-glass search-input-icon"></i>
                <input v-model="forwardSearch" class="search-input" placeholder="搜索联系人、群聊名称或 ID..." aria-label="搜索转发目标" />
                <button v-if="forwardSearch" class="search-clear" @click="forwardSearch = ''"><i class="fa-solid fa-xmark"></i></button>
              </div>
            </div>
            <div class="forward-target-section">聊天</div>
            <div class="forward-target-item" @click="sendForwardTo('public')">
              <div class="forward-target-avatar" style="background: var(--primary-color);"><i class="fa-solid fa-globe"></i></div>
              <div class="forward-target-info">
                <div class="forward-target-name">公共聊天室</div>
                <div class="forward-target-desc">{{ onlineUsers.length }} 人在线</div>
              </div>
            </div>
            <div v-for="group in filteredForwardClassGroups" :key="'fcg-' + group.group_id" class="forward-target-item" @click="sendForwardTo(group.group_id)">
              <UserAvatar :user-id="group.group_id" :name="group.group_name" :size="36" :lookup="false" class="forward-target-avatar" />
              <div class="forward-target-info">
                <div class="forward-target-name">{{ group.group_name }}</div>
                <div class="forward-target-desc">{{ group.member_count || 0 }} 人</div>
              </div>
            </div>
            <div v-if="nonClassGroups.length > 0" class="forward-target-section">群聊</div>
            <div v-for="group in filteredForwardNonClassGroups" :key="'fg-' + group.group_id" class="forward-target-item" @click="sendForwardTo(group.group_id)">
              <UserAvatar :user-id="group.group_id" :name="group.group_name" :size="36" :lookup="false" class="forward-target-avatar" />
              <div class="forward-target-info">
                <div class="forward-target-name">{{ group.group_name }}</div>
                <div class="forward-target-desc">{{ group.member_count || 0 }} 人</div>
              </div>
            </div>
            <div v-if="contacts.length > 0" class="forward-target-section">私聊</div>
            <div v-for="contact in filteredForwardContacts" :key="'fc-' + contact.user_id" class="forward-target-item" @click="sendForwardTo(contact.user_id)">
              <UserAvatar :user-id="contact.user_id" :name="getContactDisplayName(contact)" :size="36" class="forward-target-avatar" />
              <div class="forward-target-info">
                <div class="forward-target-name">{{ getContactDisplayName(contact) }}</div>
                <div v-if="isUserOnline(contact.user_id)" class="forward-target-desc online-desc">在线</div>
              </div>
            </div>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="cancelForward">取消</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Forward Success Dialog -->
    <transition name="modal-fade">
      <div v-if="showForwardSuccess" class="modal-overlay">
        <div class="modal-card">
          <h3 class="modal-title"><i class="fa-solid fa-check-circle" style="color: #34C759;"></i> 分享成功</h3>
          <p class="modal-desc">帖子已成功分享到{{ forwardSuccessTarget }}</p>
          <div class="modal-actions">
            <button class="btn-cancel" @click="stayInChat">留在聊天</button>
            <button class="btn-confirm" @click="backToCommunity">返回社区</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Cloud Image Picker -->
    <CloudImagePicker
      v-if="showCloudPicker"
      @select="onCloudImageSelect"
      @close="showCloudPicker = false"
    />
  </div>
</template>

<script>
import ChatBubble from '@/components/ChatBubble.vue';
import PayPage from '@/components/pay/PayPage.vue';
import PayPinPad from '@/components/pay/PayPinPad.vue';
import { packetSkinStyle, packetSkin } from '@/utils/packet-skins';
import experimental from '@/core/experimental-features';
// 时间戳归一化比较：created_at 有 SQLite/ISO 两种格式并存，裸 localeCompare 同日内必错序
import { cmpTimeDesc } from '@/utils/time-compare';
import EmojiPicker from '@/components/EmojiPicker.vue';
// v3 起聊天页不再使用导航栏:返回/动作为独立浮层玻璃胶囊(iOS 27 范式)
import CloudImagePicker from '@/components/CloudImagePicker.vue';
import ImagePreview from '@/components/ImagePreview.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import SystemSymbol from '@/components/SystemSymbol.vue';
import { bindControlledDialog, releaseControlledDialogs } from '@/utils/dialog-focus';
import helpers from '@/utils/helpers';
import wsManager from '@/utils/websocket';
import { autoConnect } from '@/utils/websocket';
import api from '@/utils/api';
import { hashColor } from '@/utils/ios-palette';
import richTextRenderer from '@/utils/rich-text-renderer';
import { cleanBotNoise, isBotNoiseOnly } from '@/utils/chat-content-clean';
import { appCardFromForward, appCardFromMessage } from '@/utils/app-card';
import { resolveAppCardMeta } from '@/core/app-card-meta';
import { readAmountInput, checkAmountInput } from '@shared/amount-input';
import cloudPickerReceiver from '@/mixins/cloud-picker-receiver';
import * as ChatX from './chat-experience.js';
var detectMediaType = richTextRenderer.detectMediaType;

export default {
  name: 'Chat',
  mixins: [cloudPickerReceiver],
  components: {
    ChatBubble: ChatBubble,
    EmojiPicker: EmojiPicker,
    CloudImagePicker: CloudImagePicker,
    ImagePreview: ImagePreview,
    UserAvatar: UserAvatar,
    SystemSymbol: SystemSymbol,
    PayPage: PayPage,
    PayPinPad: PayPinPad
  },
  data: function() {
    return {
      activeTab: 'public',
      currentChat: 'public',
      // 竖屏/窄屏下会话列表以抽屉形式浮于主区之上，默认收起
      sidebarOpen: false,
      inputText: '',
      // 发送后的微小回弹：让用户确信「这一下真的发出去了」
      sendPulse: false,
      // 每个会话各存一份草稿：打了一半切去别的群，回来还在，也不会串台
      chatDrafts: {},
      // 聊天页开着不动时，「刚刚」也要变成「1 分钟前」，撤回按钮也要自己消失。
      // 用一分钟一次的节拍推动重算，不靠别的状态变化碰巧触发。
      nowTick: Date.now(),
      showEmoji: false,
      showPlusMenu: false,
      // 聊天内全屏支付（转账/红包/开红包/密码/结果）
      pay: {
        view: '', kind: 'transfer', to: '', toName: '', amount: '', count: '5', note: '', scope: 'local',
        busy: false, pinError: '', result: null, open: null, openPhrase: '',
        cross: false, people: [], peopleQ: '', targets: [], pkt: 'normal',
        pool: 'grant', setupPin: '', setupPassword: '',
        // 收款 / 群收款：fixed = 每人固定，split = 群内总额均摊
        collectMode: 'fixed', collectTitle: '', collectAmount: '', collectTotal: '',
        collectMembers: [], collectNames: '', collectDetail: null,
        collectStep: 'detail', collectLoading: false, collectError: '', collectPickOpen: false, collectCross: null
      },
      payAvailable: '0.00',
      payAvailCash: -1,
      payAvailGrant: -1,
      payLimit: '500000',
      payCrossLimit: '200000',
      // null = 还没查到；false 才确定「没设过支付密码」，据此直接进设置页
      payPinSet: null,
      // 拆红包结果页的滚动金额：从 0 滚到面额（rAF 驱动，reduced-motion 时直接落定值）
      partyAmount: '+0.00',
      // 我装备的红包封（'' = 经典红）。发红包表单的提示条用，
      // 惰性拉取缓存一份——发红包是高频动作，别每次都打接口。
      myPacketSkin: null,
      showCloudPicker: false,
      showCreateGroup: false,
      newGroupName: '',
      newGroupMembers: [],
      createGroupSearch: '',
      createGroupSearchResults: [],
      wsConnecting: true,
      sending: false,
      showGroupSettings: false,
      settingsMembersExpanded: false,
      showPrivateSettings: false,
      showPublicSettings: false,
      showInviteModal: false,
      inviteGroupId: '',
      contactSearch: '',
      friendRemarks: {},
      editingRemark: '',
      inviteUserIds: [],
      inviteSearch: '',
      inviteSearchResults: [],
      // 姓名/学号搜索：按用途分别缓存，输入防抖 250ms
      userSearchLoading: { createGroup: false, invite: false },
      userSearchTimer: {},
      memberSearch: '',
      // 完整群聊能力
      editingDescription: false,
      descriptionText: '',
      groupNicknameText: '',
      groupNicknames: {},
      joinRequests: [],
      announcementReaders: { total: 0, acknowledged: [], unacknowledged: [] },
      showMentionPicker: false,
      mentionSearch: '',
      mentionActiveIndex: 0,
      mentionTargetIds: [],
      mentionAll: false,
      showJoinGroupPrompt: false,
      joinGroupPromptId: '',
      joinGroupPromptName: '',
      showTransferModal: false,
      transferGroupId: '',
      // 多条群公告：mode 为 '' / 'create' / 'edit'
      announcementEditor: { mode: '', id: null, text: '' },
      showAllAnnouncements: false,
      announcementUnread: {},
      confirmDialog: null,
      tabs: [
        { key: 'public', label: '公共' },
        { key: 'private', label: '私聊' },
        { key: 'group', label: '群组' }
      ],
      showSearch: false,
      searchText: '',
      typingUsers: [],
      lastReadMessageId: null,
      typingTimer: null,
      lastTypingSent: 0,
      messageStatuses: {},
      unreadCountOnEnter: 0,
      showUnreadDivider: false,
      prevChatId: null,
      // 已读回执去重：记录上次上报的会话与消息点位（消息点位前移时才重发）
      _lastMarkReadChat: null,
      _lastMarkReadMsgId: null,
      // 回到底部 / 新消息提示（对齐 QQ 的浮动胶囊）
      showScrollToBottom: false,
      pendingNewCount: 0,
      // 红包来了：金光横幅（体验核心 —— 红包靠手速，别的消息可以慢，红包必须第一时间看见）
      // 普通消息只有一个轻提示音；实测红包首领耗时中位数 ~50s，慢的 8 分钟——
      // 学生在别的应用/页面根本不知道红包来了，切回来早被抢光。
      packetAlert: { show: false, text: '', chatId: '', timer: null },
      claimedPackets: {},   // packetId -> true（已领取的红包，卡片即时置灰，不用刷新）
      // 消息搜索导航：当前命中的序号（在 filteredMessages 中的索引）
      searchMatchIndex: 0,
      editingGroupName: false,
      editingGroupNameText: '',
      showAnnouncementPopup: false,
      announcementPopupContent: '',
      announcementPopupMeta: '',
      announcementPopupGroupId: '',
      pendingForward: null,
      pendingForwardType: 'community_forward',
      showForwardModal: false,
      showForwardSuccess: false,
      forwardSearch: '',
      forwardSuccessTarget: '',
      // Reply system
      replyingTo: null,
      // Context menu
      showContextMenu: false,
      contextMenuTarget: null,
      contextMenuPos: { x: 0, y: 0 },
      contextMenuMediaUrl: null,
      // Media preview (image/video/audio)
      showImagePreview: false,
      mediaPreviewUrl: null,
      mediaPreviewType: 'image',
      // 当前会话里所有可预览媒体：预览层据此支持左右切换（不用关掉再点下一张）
      mediaPreviewList: [],
      // Message reactions (mapping messageId -> reactions object)
      messageReactions: {},
      // Read receipts (mapping messageId -> boolean)
      readReceipts: {},
      // Level data for chat users
      chatUserLevels: {},
      chatHasMore: true,
      chatLoadingMore: false,
      // 会话首屏是否在拉取：切到没缓存的会话时，别先闪一句「暂无消息，开始聊天吧」
      chatSessionLoading: false,
      // 只渲染最近这么多个气泡。数据全在 store 里，往上滑会先把已加载但没渲染的
      // 历史放出来（每次 +60），放完才发接口 —— DOM 规模恒定，几千条也不卡。
      // 首屏渲染条数。屏幕实际只显示得下 8~12 条，80 条里一大半是白渲染。
      // Tracing 实测：打开私聊时首次全量布局涉及 691 个脏节点（80 条）→ 532 个（40 条），
      // 而这一次布局就是「打开会话顿一下」的主因（每条约 13.8 个节点）。
      // 取 25 条 —— 覆盖 2 屏多，继续上滑时由 renderWindowAnchor 平移补齐，
      // 数据早就全在 store 里，不产生额外网络请求，交互与原来没有差别。
      renderWindowSize: 25,
      // 渲染窗口的锚点（filteredMessages 的下标，窗口末端不含该条）。
      // -1 = 贴底跟随最新消息；>=0 = 固化在用户正在翻的那一段。
      // 为什么需要它：旧实现只用一个「从末尾往前数 N 条」的窗口，往上翻历史时
      // 只能靠 renderWindowSize += 50 把窗口越撑越大 —— 撑到 1500 条时单次重渲染
      // 要 3.5 秒（实测 4x CPU 节流，DOM 16507 个节点）。加上锚点之后，翻历史是
      // 「窗口整体平移」而不是「窗口变长」，DOM 规模恒定为 renderWindowSize。
      renderWindowAnchor: -1,
      privateHasMore: {},
      privateLoadingMore: {},
      groupHasMore: {},
      groupLoadingMore: {},
      // 加载失败必须可见：拉不到 ≠ 没有（聊天红线）
      chatLoadError: '',
      contactsLoadError: '',
      wsDegraded: false,
      // 与后端 VALID_REACTIONS 白名单逐字一致（apps/community/backend/routes.js:36）
      reactionEmojis: ['👍', '❤️', '😂', '😮', '😢', '😡'],
      // 机器人不会发 typing，本地给一个会自己熄灭的等待指示
      botTyping: false,
      // 上一条还在飞时的待发队列，替代「静默吞掉第二句」
      sendQueue: [],
      showClearChatConfirmDialog: false,
    };
  },
  computed: {
    // 红包皮肤为实验性功能（默认关闭）：关闭时隐藏「换封」入口
    expPacketSkin: function() { return experimental.isEnabled('packetSkin'); },
    visibleSettingsMembers: function() {
      var kw = (this.memberSearch || '').trim().toLowerCase();
      var list = this.currentGroupMembers;
      if (kw) {
        list = list.filter(function(m) {
          return [m.real_name, m.net_name, m.user_id].some(function(v) {
            return String(v || '').toLowerCase().indexOf(kw) !== -1;
          });
        });
        return list;
      }
      return this.settingsMembersExpanded ? list : list.slice(0, 4);
    },
    // One batched watcher releases nested dialogs before their parent inspector.
    settingsDialogState: function() {
      return [this.showGroupSettings, this.showPrivateSettings, this.showPublicSettings,
        this.showInviteModal, this.showTransferModal, !!this.confirmDialog].join(',');
    },
    // 我装备的红包封（发红包表单的提示条用）
    myPacketSkinName: function () {
      return packetSkin(this.myPacketSkin).name;
    },
    myPacketSkinStyle: function () {
      return packetSkinStyle(this.myPacketSkin);
    },
    // 红包皮肤令牌（--pk-*）：拆红包页按「被拆的这个红包」的皮肤渲染
    openSkinVars: function () {
      return packetSkinStyle(this.pay.open && this.pay.open.skin);
    },
    // 结果页红包封：用领取接口回传的皮肤
    partySkinVars: function () {
      return packetSkinStyle(this.pay.result && this.pay.result.skin);
    },
    // 封上金印的字：普通「学」、口令「令」、专属「专」——拆之前就知道这是什么局。
    // 必须是 computed：模板插值 {{ packSealChar }} 遇到 methods 会把函数本身渲染出来。
    packSealChar: function () {
      var k = this.pay.open && this.pay.open.kind;
      return k === 'phrase' ? '令' : (k === 'designated' ? '专' : '学');
    },
    // 消息区该显示什么：错误态优先于空态，杜绝「拉不到被渲染成没有」
    viewState: function() {
      return ChatX.emptyState({
        loading: (this.wsConnecting || this.chatSessionLoading) && this.currentMessages.length === 0,
        // 已有旧消息时保留列表，别把「加载失败」渲染成整屏空白
        error: this.currentMessages.length === 0 ? this.chatLoadError : '',
        rows: this.currentMessages,
        emptyText: ChatX.isBotChat(this.currentChat) ? '给林晞发第一条消息吧' : '暂无消息，开始聊天吧'
      });
    },
    pagingFlags: function() {
      return {
        chatHasMore: this.chatHasMore,
        chatLoadingMore: this.chatLoadingMore,
        privateHasMore: this.privateHasMore,
        privateLoadingMore: this.privateLoadingMore,
        groupHasMore: this.groupHasMore,
        groupLoadingMore: this.groupLoadingMore
      };
    },
    hasMoreMessages: function() {
      return ChatX.hasMoreFor(ChatX.chatKind(this.currentChat), this.currentChat, this.pagingFlags);
    },
    botName: function() {
      var c = this.currentPrivateContact;
      return (c && (c.net_name || c.real_name)) || '林晞';
    },
    chatFilteredPeople: function() {
      var q = String(this.pay.peopleQ || '').trim().toLowerCase();
      var list = this.pay.people || [];
      if (!q) return list;
      return list.filter(function(p) {
        return p.name.toLowerCase().indexOf(q) >= 0 || String(p.user_id).indexOf(q) >= 0;
      });
    },
    currentMessages: function() {
      var state = this.$store.state.chat;
      if (this.currentChat === 'public') {
        return state.messages;
      }
      if (this.isGroupChat(this.currentChat)) {
        return state.groupChats[this.currentChat] || [];
      }
      return state.privateChats[this.currentChat] || [];
    },
    onlineUsers: function() {
      return this.$store.state.chat.onlineUsers;
    },
    remoteOnlineUsers: function() {
      return this.$store.state.chat.remoteOnlineUsers;
    },
    contacts: function() {
      var local = this.$store.state.chat.contacts || [];
      var remote = this.remoteOnlineUsers || [];
      var merged = local.slice();
      // 没有跨班在线用户时直接返回（绝大多数场景走这条捷径，省掉建索引）
      if (!remote.length) return merged;
      // 旧实现在循环里 merged.find() 逐个线性比对：远程用户 n 个 × 本地联系人 m 个
      // = n×m 次比较。这个 computed 被 msgUserMetaMap → renderRows 依赖，而
      // remoteOnlineUsers 在公共聊天室几乎每次有人进出都会变 —— 一次上下线就等于
      // 整张消息列表重算 renderRows。改成先建 user_id 索引，查找降到 O(1)。
      var index = {};
      for (var k = 0; k < merged.length; k++) {
        var c0 = merged[k];
        if (c0 && c0.user_id) index[String(c0.user_id)] = c0;
      }
      for (var i = 0; i < remote.length; i++) {
        // 跳过无效的远程用户（缺少 user_id）
        if (!remote[i] || !remote[i].user_id) continue;
        var existing = index[String(remote[i].user_id)];
        if (!existing) {
          var created = {
            user_id: remote[i].user_id,
            net_name: remote[i].net_name || remote[i].user_id,
            real_name: remote[i].real_name || '',
            gender: remote[i].gender || '',
            remote: true
          };
          merged.push(created);
          index[String(remote[i].user_id)] = created;
        } else {
          if (remote[i].net_name) existing.net_name = remote[i].net_name;
          if (remote[i].real_name) existing.real_name = remote[i].real_name;
          existing.remote = true;
        }
      }
      return merged;
    },
    sortedContacts: function() {
      var self = this;
      var privateChats = self.$store.state.chat.privateChats;
      var contacts = self.contacts.slice();
      // 置顶此前只在群组/其它列表生效，私聊开了置顶毫无反应 —— 这里补上
      var pinned = self.$store.state.chat.pinnedChats || [];
      contacts.sort(function(a, b) {
        var pa = ChatX.pinnedRank(a.user_id, pinned);
        var pb = ChatX.pinnedRank(b.user_id, pinned);
        if (pa !== pb) return pb - pa;
        var aMsgs = privateChats[a.user_id];
        var bMsgs = privateChats[b.user_id];
        var aTime = '';
        var bTime = '';
        if (aMsgs && aMsgs.length > 0) {
          aTime = aMsgs[aMsgs.length - 1].created_at || '';
        } else {
          aTime = a.last_message_at || '';
        }
        if (bMsgs && bMsgs.length > 0) {
          bTime = bMsgs[bMsgs.length - 1].created_at || '';
        } else {
          bTime = b.last_message_at || '';
        }
        if (aTime && !bTime) return -1;
        if (!aTime && bTime) return 1;
        if (!aTime && !bTime) return (a.net_name || '').localeCompare(b.net_name || '');
        return cmpTimeDesc(aTime, bTime);
      });
      return contacts;
    },
    filteredContacts: function() {
      var self = this;
      if (!self.contactSearch) return self.sortedContacts;
      var term = self.contactSearch.toLowerCase();
      return self.sortedContacts.filter(function(c) {
        var displayName = self.getContactDisplayName(c).toLowerCase();
        var realName = (c.real_name || '').toLowerCase();
        var userId = (c.user_id || '').toLowerCase();
        return displayName.indexOf(term) > -1 || realName.indexOf(term) > -1 || userId.indexOf(term) > -1;
      });
    },
    // 侧栏搜索场(iOS 27 §3.5)对群聊的过滤:公共 tab 的班级群
    filteredClassGroups: function() {
      var self = this;
      var q = (self.contactSearch || '').toLowerCase();
      if (!q) return self.classGroups;
      return self.classGroups.filter(function(g) {
        return (g.group_name || '').toLowerCase().indexOf(q) > -1;
      });
    },
    // 侧栏搜索场:群组 tab 的非班级群
    filteredNonClassGroups: function() {
      var self = this;
      var q = (self.contactSearch || '').toLowerCase();
      if (!q) return self.sortedNonClassGroups;
      return self.sortedNonClassGroups.filter(function(g) {
        return (g.group_name || '').toLowerCase().indexOf(q) > -1;
      });
    },
    groups: function() {
      return this.$store.state.chat.groups;
    },
    unread: function() {
      return this.$store.state.chat.unread;
    },
    chatTitle: function() {
      if (this.currentChat === 'public') return '公共聊天室';
      var self = this;
      var contact = self.contacts.find(function(c) { return c.user_id === self.currentChat; });
      if (contact) return contact.net_name;
      var group = self.groups.find(function(g) { return g.group_id === self.currentChat; });
      if (group) return group.group_name;
      return '聊天';
    },
    publicPreview: function() {
      var msgs = this.$store.state.chat.messages;
      if (msgs.length === 0) return '暂无消息';
      var last = msgs[msgs.length - 1];
      // 已撤回消息不应继续展示原文
      if (last.recalled === 1) return (last.sender_name || '') + ': 消息已撤回';
      // 消息类型字段为 type（服务端输出统一用 type；msg_type 仅是发送时的入参名）
      var preview = this.formatPreviewContent(last.content, last.type);
      if (preview.length > 20) preview = preview.substring(0, 20);
      return (last.sender_name || '') + ': ' + preview;
    },
    publicLastTime: function() {
      var msgs = this.$store.state.chat.messages;
      if (msgs.length === 0) return '';
      var last = msgs[msgs.length - 1];
      return this.formatRelativeTime(last.created_at);
    },
    currentUser: function() {
      return this.$store.state.auth.user;
    },
    currentGroup: function() {
      var self = this;
      if (!this.isGroupChat(self.currentChat)) return null;
      var found = self.groups.find(function(g) { return g.group_id === self.currentChat; });
      return found || null;
    },
    isGroupOwnerOfCurrent: function() {
      var group = this.currentGroup;
      var user = this.currentUser;
      return group && user && group.creator_id === user.user_id;
    },
    isGroupManagerOfCurrent: function() {
      if (this.isGroupOwnerOfCurrent) return true;
      var group = this.currentGroup;
      var user = this.currentUser;
      if (!group || !user) return false;
      return (group.admins || []).some(function(a) { return a.user_id === user.user_id; });
    },
    currentJoinPolicy: function() {
      return this.currentGroup ? (this.currentGroup.join_policy || 'auto') : 'auto';
    },
    currentMuteAll: function() {
      return !!(this.currentGroup && this.currentGroup.mute_all);
    },
    // 群聊用群成员，公共聊天室用全班联系人；私聊不提供 @ 入口
    mentionMembers: function() {
      return this.currentChat === 'public' ? (this.contacts || []) : this.currentGroupMembers;
    },
    filteredMentionMembers: function() {
      var kw = (this.mentionSearch || '').trim().toLowerCase();
      var self = this;
      return this.mentionMembers.filter(function(m) {
        if (kw && ![m.real_name, m.net_name, m.user_id].some(function(v) {
          return String(v || '').toLowerCase().indexOf(kw) !== -1;
        })) return false;
        return m.user_id !== (self.currentUser ? self.currentUser.user_id : '');
      }).slice(0, 30);
    },
    // 选择器里的统一候选列表：@全体（仅群管）+ 过滤后的群成员。
    // 键盘上下键和鼠标悬停共用同一套索引，视觉与操作永远一致。
    mentionOptions: function() {
      var options = [];
      // 群聊与公共聊天室都提供 @全体；不做角色限制
      if (this.isGroupChat(this.currentChat) || this.currentChat === 'public') {
        options.push({ id: 'all', all: true, name: '全体成员', meta: '@全体成员' });
      }
      var members = this.filteredMentionMembers || [];
      for (var i = 0; i < members.length; i++) {
        options.push({
          id: members[i].user_id,
          name: this.displayMemberName(members[i]),
          meta: members[i].user_id
        });
      }
      return options;
    },
    // 多条群公告：来自 /api/chat/groups 的快照，旧版本数据回退到单条 announcement
    currentAnnouncements: function() {
      var group = this.currentGroup;
      if (!group) return [];
      if (Array.isArray(group.announcements) && group.announcements.length) return group.announcements;
      if (group.announcement) {
        return [{
          id: 0,
          content: group.announcement,
          author_name: group.creator_id || '',
          created_at: group.announcement_at || null,
          updated_at: null
        }];
      }
      return [];
    },
    visibleAnnouncements: function() {
      return this.showAllAnnouncements ? this.currentAnnouncements : this.currentAnnouncements.slice(0, 3);
    },
    hasAnyUnreadAnnouncement: function() {
      var unread = this.announcementUnread;
      for (var gid in unread) {
        if (Object.prototype.hasOwnProperty.call(unread, gid) && unread[gid]) return true;
      }
      return false;
    },
    currentGroupMembers: function() {
      if (!this.currentGroup) return [];
      var members = this.$store.state.chat.groupMembers[this.currentChat] || [];
      var self = this;
      return members.map(function(m) {
        if (typeof m === 'string') {
          var contact = self.contacts.find(function(c) { return c.user_id === m; });
          return contact || { user_id: m, net_name: m };
        }
        return m;
      });
    },
    // 公共聊天室 / 群聊里可调整付款人：本班真人和外班镜像都能收（外班走跨班转账）
    chatCollectCandidates: function() {
      var me = ((this.$store.state.auth || {}).user || {}).user_id || '';
      return (this.pay.people || []).filter(function(p) {
        return p && p.user_id && p.user_id !== me;
      }).slice(0, 60).map(function(p) {
        return { user_id: p.user_id, name: p.name || p.net_name || p.user_id, remote: !!p.remote };
      });
    },
    // 收款表单：金额格式 + 场景上限 + 收款对象齐备才允许发出
    chatCollectReady: function() {
      var f = this.pay;
      if (!String(f.collectTitle || '').trim() || !f.collectMembers || !f.collectMembers.length) return false;
      var limit = Number(this.payLimit) || 0;
      var chk = f.collectMode === 'split'
        ? checkAmountInput(f.collectTotal, limit * f.collectMembers.length)
        : checkAmountInput(f.collectAmount, limit);
      return chk.ok;
    },
    availableInviteContacts: function() {
      var self = this;
      if (!self.currentGroup) return [];
      var memberIds = self.currentGroupMembers.map(function(m) { return m.user_id; });
      return self.contacts.filter(function(c) {
        return memberIds.indexOf(c.user_id) === -1;
      });
    },
    // 创建群聊 / 邀请入群：本地联系人 + 服务端按真实姓名、学号、昵称检索的结果合并去重
    createGroupCandidates: function() {
      var kw = (this.createGroupSearch || '').trim().toLowerCase();
      var map = {};
      var i;
      for (i = 0; i < this.contacts.length; i++) {
        map[this.contacts[i].user_id] = Object.assign({}, this.contacts[i]);
      }
      if (kw) {
        for (i = 0; i < this.createGroupSearchResults.length; i++) {
          var found = this.createGroupSearchResults[i];
          if (!map[found.user_id]) map[found.user_id] = Object.assign({}, found);
        }
      }
      var ids = Object.keys(map);
      if (kw) {
        ids = ids.filter(function(id) {
          var u = map[id];
          return [u.real_name, u.net_name, u.user_id].some(function(v) {
            return String(v || '').toLowerCase().indexOf(kw) !== -1;
          });
        });
      }
      return ids.slice(0, 30).map(function(id) {
        var u = map[id];
        if (!u.class_label && /^\d{6}$/.test(u.user_id)) u.class_label = u.user_id.substring(2, 4) + '班';
        return u;
      });
    },
    inviteCandidates: function() {
      var self = this;
      var memberIds = self.currentGroupMembers.map(function(m) { return m.user_id; });
      var selfId = self.currentUser ? self.currentUser.user_id : '';
      var contactIds = self.contacts.map(function(c) { return c.user_id; });
      var map = {};
      var i;
      for (i = 0; i < self.contacts.length; i++) {
        var c = self.contacts[i];
        if (memberIds.indexOf(c.user_id) !== -1 || c.user_id === selfId) continue;
        map[c.user_id] = Object.assign({}, c, { in_contacts: true });
      }
      var kw = (self.inviteSearch || '').trim().toLowerCase();
      if (kw) {
        for (i = 0; i < self.inviteSearchResults.length; i++) {
          var u = self.inviteSearchResults[i];
          if (memberIds.indexOf(u.user_id) !== -1 || u.user_id === selfId) continue;
          if (!map[u.user_id]) {
            map[u.user_id] = Object.assign({}, u, { in_contacts: contactIds.indexOf(u.user_id) !== -1 });
          }
        }
      }
      var ids = Object.keys(map);
      if (kw) {
        ids = ids.filter(function(id) {
          var u = map[id];
          return [u.real_name, u.net_name, u.user_id].some(function(v) {
            return String(v || '').toLowerCase().indexOf(kw) !== -1;
          });
        });
      }
      return ids.slice(0, 30).map(function(id) {
        var u = map[id];
        if (!u.class_label && /^\d{6}$/.test(u.user_id)) u.class_label = u.user_id.substring(2, 4) + '班';
        return u;
      });
    },
    isCurrentDnd: function() {
      return this.$store.getters['chat/isDnd'](this.currentChat);
    },
    transferableMembers: function() {
      var self = this;
      var userId = self.currentUser ? self.currentUser.user_id : '';
      return self.currentGroupMembers.filter(function(m) {
        return m.user_id !== userId;
      });
    },
    filteredMessages: function() {
      var self = this;
      var msgs = self.currentMessages;
      // 机器人插件会把内部任务日志（如 [ImageGenerationTask] delivered_paths=[...]）
      // 当成消息发出来：整条都是日志的直接不渲染，避免空气泡和裸露路径。
      //
      // 性能：这条 computed 依赖 messages 的每一次变更（每来一条新消息就整表重算）。
      // 旧写法对每条消息都调一次 isBotChat(sender_id)（内部 3 次 indexOf），
      // 公共聊天室积到上万条时等于「每来一条消息，几万次字符串扫描」。
      // 这里按发送者做一次局部判定缓存 —— 会话里发言的人通常只有几十个，
      // 判定次数从 O(消息数) 降到 O(发言人数)。
      var botCache = {};
      var kept = [];
      for (var i = 0; i < msgs.length; i++) {
        var msg = msgs[i];
        if (msg.type && msg.type !== 'text') { kept.push(msg); continue; }
        var sid = msg.sender_id || msg.user_id || '';
        if (sid) {
          if (botCache[sid] === undefined) botCache[sid] = ChatX.isBotChat(sid);
          if (botCache[sid] && isBotNoiseOnly(msg.content)) continue;
        }
        kept.push(msg);
      }
      msgs = kept;
      if (self.searchText) {
        var term = self.searchText.toLowerCase();
        msgs = msgs.filter(function(msg) {
          if (msg.type === 'system') return false;
          if (msg.recalled) return false;
          return (msg.content || '').toLowerCase().indexOf(term) > -1;
        });
      }
      // 这里不再按设备档位砍历史（旧实现 low 只剩 100 条、medium 300 条，
      // 学生往上翻就「没有更早的消息了」）。渲染窗口由 renderWindowSize 控制，
      // 数据一条不丢，DOM 也不会无限长。
      return msgs;
    },
    // 渲染窗口终点（不含）。锚点为 -1 时跟随列表末尾，否则固化在锚点处。
    // 固化有两个作用：① 往上翻历史时新到的消息不会把用户正在看的内容挤出窗口；
    // ② 窗口只平移、不增长，DOM 规模恒定在 renderWindowSize 条。
    windowEnd: function() {
      var total = this.filteredMessages.length;
      if (this.renderWindowAnchor < 0) return total;
      return Math.min(total, this.renderWindowAnchor);
    },
    // 渲染窗口起点：以 windowEnd 为准往前取 renderWindowSize 条。搜索命中也走同一套窗口 ——
    // 搜「的」命中好几百条时若全量渲染，等于一夜回到优化前。
    windowStart: function() {
      return ChatX.renderWindow(this.windowEnd, this.renderWindowSize).start;
    },
    hiddenOlderCount: function() {
      return this.windowStart;
    },
    // 窗口下沿之外还有多少条没渲染（只有用户往上翻历史时才会 > 0）
    hiddenNewerCount: function() {
      return Math.max(0, this.filteredMessages.length - this.windowEnd);
    },
    olderHintText: function() {
      if (this.searchText) return '还有 ' + this.hiddenOlderCount + ' 条匹配消息，上滑查看';
      return '还有 ' + this.hiddenOlderCount + ' 条已加载消息，上滑查看';
    },
    // 联系人角色/头衔一次建成索引：旧实现每条消息都要 contacts.find() 两次，
    // 500 条 × 2 次线性查找 = 上万次比较，全发生在每次重渲染里。
    msgUserMetaMap: function() {
      var map = {};
      var contacts = this.contacts || [];
      for (var i = 0; i < contacts.length; i++) {
        var c = contacts[i];
        if (!c || !c.user_id) continue;
        map[String(c.user_id)] = {
          role: (c.role === 'admin' || c.is_admin === 1) ? 'admin' : (c.role === 'officer' ? 'officer' : ''),
          title: c.officer_title || ''
        };
      }
      var me = this.currentUser;
      if (me && me.user_id) {
        map[String(me.user_id)] = {
          role: me.is_admin === 1 ? 'admin' : (me.role === 'officer' ? 'officer' : ''),
          title: me.officer_title || ''
        };
      }
      return map;
    },
    // 每一行要用的派生字段一次性算好。
    // 旧模板对每条消息调 12 个方法、每条解析 6 个 Date、重复查 3 次等级表；
    // 600 条时每次重渲染要做 3000+ 次 Date 解析 —— 这是「消息一多就卡」的主因。
    renderRows: function() {
      var self = this;
      var all = self.filteredMessages;
      var start = self.windowStart;
      var end = self.windowEnd;
      var rows = [];
      if (!all.length || end <= start) return rows;

      var user = self.currentUser;
      var myId = user ? String(user.user_id) : '';
      var meta = self.msgUserMetaMap;
      var levels = self.chatUserLevels || {};
      var receipts = self.readReceipts || {};
      var statuses = self.messageStatuses || {};
      var dividerAt = self.unreadDividerIndex;
      var showDivider = self.showUnreadDivider;
      // 读一下节拍：让 canRecall 的 2 分钟窗口和日期标签跟着实时走
      var now = new Date(self.nowTick || Date.now());
      var todayKey = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
      var yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      var yestKey = yest.getFullYear() * 10000 + (yest.getMonth() + 1) * 100 + yest.getDate();

      var prevMsg = start > 0 ? all[start - 1] : null;
      var prevTs = prevMsg ? new Date(prevMsg.created_at).getTime() : NaN;
      var prevDay = prevMsg ? self._dayKeyOf(prevMsg.created_at) : NaN;

      for (var i = start; i < end; i++) {
        var msg = all[i];
        var mid = msg.id || msg.message_id;
        var sid = String(msg.sender_id || msg.user_id || '');
        var ts = new Date(msg.created_at).getTime();
        var day = self._dayKeyOf(msg.created_at);
        var isOwn = !!myId && sid === myId;

        var showDateSeparator = i === 0 || (isFinite(day) && isFinite(prevDay) && day !== prevDay);
        var grouped = false;
        if (i > 0 && prevMsg && !showDateSeparator && prevMsg.recalled !== 1 && msg.recalled !== 1) {
          var prevSid = String(prevMsg.sender_id || prevMsg.user_id || '');
          grouped = prevSid === sid && isFinite(ts) && isFinite(prevTs) && (ts - prevTs) <= 300000;
        }
        // 时间戳：首条 / 系统消息 / 换人 / 同人超过 1 分钟
        var showTimestamp = i === 0 || !prevMsg || msg.type === 'system' || prevMsg.type === 'system' ||
          String(prevMsg.sender_id || '') !== String(msg.sender_id || '') ||
          !isFinite(ts) || !isFinite(prevTs) || (ts - prevTs) >= 60000;

        var lv = levels[sid];
        var mm = meta[sid];
        var status = (msg.tempId && statuses[msg.tempId]) || statuses[mid] ||
          ((msg.tempId && !msg._serverId) ? 'sending' : 'sent');

        // 机器人消息先剔除插件内部日志（任务状态、delivered_paths、裸盘符路径），
        // 只把清理后的文本交给气泡渲染；原始数据不动
        var renderMsg = msg;
        var botText = msg.content;
        if ((!msg.type || msg.type === 'text') && ChatX.isBotChat(msg.sender_id)) {
          var cleaned = cleanBotNoise(msg.content);
          if (cleaned !== msg.content) {
            botText = cleaned;
            renderMsg = Object.assign({}, msg, { content: cleaned });
          }
        }

        rows.push({
          key: mid || ('idx_' + i),
          msg: renderMsg,
          isOwn: isOwn,
          botHtml: (!msg.recalled && ChatX.isBotChat(msg.sender_id) && ChatX.needsMarkdown(botText))
            ? ChatX.renderBotReply(botText) : '',
          canRecall: msg.recalled !== 1 && isOwn && isFinite(ts) && (now.getTime() - ts) < 120000,
          status: status,
          showDateSeparator: showDateSeparator,
          groupedWithPrev: grouped,
          dateLabel: showDateSeparator ? self._dateLabelOf(ts, todayKey, yestKey) : '',
          isRead: !!receipts[mid],
          showTimestamp: showTimestamp,
          showUnreadDivider: !!(showDivider && i === dividerAt),
          senderLevel: lv ? lv.level : -1,
          showLevel: !!(lv && lv.show_level_chat),
          senderRole: mm ? mm.role : '',
          senderTitle: mm ? mm.title : ''
        });

        prevMsg = msg;
        prevTs = ts;
        prevDay = day;
      }
      return rows;
    },
    isPrivateChat: function() {
      return this.currentChat !== 'public' && !this.isGroupChat(this.currentChat);
    },
    // 搜索命中总数（搜索结果即 filteredMessages 的内容）
    searchMatchTotal: function() {
      if (!this.searchText) return 0;
      return this.filteredMessages.length;
    },
    currentPrivateContact: function() {
      if (this.isGroupChat(this.currentChat) || this.currentChat === 'public') return null;
      return this.contacts.find(function(c) { return c.user_id === this.currentChat; }.bind(this));
    },
    sortedGroups: function() {
      var self = this;
      var groupChats = self.$store.state.chat.groupChats;
      var pinned = [];
      var unpinned = [];
      for (var i = 0; i < self.groups.length; i++) {
        if (self.$store.getters['chat/isPinned'](self.groups[i].group_id)) {
          pinned.push(self.groups[i]);
        } else {
          unpinned.push(self.groups[i]);
        }
      }
      pinned.sort(function(a, b) {
        var aMsgs = groupChats[a.group_id];
        var bMsgs = groupChats[b.group_id];
        var aTime = (aMsgs && aMsgs.length > 0) ? (aMsgs[aMsgs.length - 1].created_at || '') : (a.last_message_at || a.created_at || '');
        var bTime = (bMsgs && bMsgs.length > 0) ? (bMsgs[bMsgs.length - 1].created_at || '') : (b.last_message_at || b.created_at || '');
        return cmpTimeDesc(aTime, bTime);
      });
      unpinned.sort(function(a, b) {
        var aMsgs = groupChats[a.group_id];
        var bMsgs = groupChats[b.group_id];
        var aTime = (aMsgs && aMsgs.length > 0) ? (aMsgs[aMsgs.length - 1].created_at || '') : (a.last_message_at || a.created_at || '');
        var bTime = (bMsgs && bMsgs.length > 0) ? (bMsgs[bMsgs.length - 1].created_at || '') : (b.last_message_at || b.created_at || '');
        return cmpTimeDesc(aTime, bTime);
      });
      return pinned.concat(unpinned);
    },
    classGroups: function() {
      return this.groups.filter(function(g) {
        return g.is_class_group;
      });
    },
    nonClassGroups: function() {
      return this.groups.filter(function(g) {
        return !g.is_class_group;
      });
    },
    filteredForwardClassGroups: function() {
      var kw = (this.forwardSearch || '').trim().toLowerCase();
      if (!kw) return this.classGroups;
      return this.classGroups.filter(function(g) {
        return (g.group_name || '').toLowerCase().indexOf(kw) > -1 || String(g.group_id || '').toLowerCase().indexOf(kw) > -1;
      });
    },
    filteredForwardNonClassGroups: function() {
      var kw = (this.forwardSearch || '').trim().toLowerCase();
      if (!kw) return this.nonClassGroups;
      return this.nonClassGroups.filter(function(g) {
        return (g.group_name || '').toLowerCase().indexOf(kw) > -1 || String(g.group_id || '').toLowerCase().indexOf(kw) > -1;
      });
    },
    filteredForwardContacts: function() {
      var kw = (this.forwardSearch || '').trim().toLowerCase();
      if (!kw) return this.contacts;
      var self = this;
      return this.contacts.filter(function(c) {
        var name = String(self.getContactDisplayName(c) || '').toLowerCase();
        return name.indexOf(kw) > -1 || String(c.user_id || '').toLowerCase().indexOf(kw) > -1 || String(c.real_name || '').toLowerCase().indexOf(kw) > -1;
      });
    },
    sortedNonClassGroups: function() {
      var self = this;
      var groupChats = self.$store.state.chat.groupChats;
      var nonClass = self.groups.filter(function(g) {
        return !g.is_class_group;
      });
      var pinned = [];
      var unpinned = [];
      for (var i = 0; i < nonClass.length; i++) {
        if (self.$store.getters['chat/isPinned'](nonClass[i].group_id)) {
          pinned.push(nonClass[i]);
        } else {
          unpinned.push(nonClass[i]);
        }
      }
      pinned.sort(function(a, b) {
        var aMsgs = groupChats[a.group_id];
        var bMsgs = groupChats[b.group_id];
        var aTime = (aMsgs && aMsgs.length > 0) ? (aMsgs[aMsgs.length - 1].created_at || '') : (a.last_message_at || a.created_at || '');
        var bTime = (bMsgs && bMsgs.length > 0) ? (bMsgs[bMsgs.length - 1].created_at || '') : (b.last_message_at || b.created_at || '');
        return cmpTimeDesc(aTime, bTime);
      });
      unpinned.sort(function(a, b) {
        var aMsgs = groupChats[a.group_id];
        var bMsgs = groupChats[b.group_id];
        var aTime = (aMsgs && aMsgs.length > 0) ? (aMsgs[aMsgs.length - 1].created_at || '') : (a.last_message_at || a.created_at || '');
        var bTime = (bMsgs && bMsgs.length > 0) ? (bMsgs[bMsgs.length - 1].created_at || '') : (b.last_message_at || b.created_at || '');
        return cmpTimeDesc(aTime, bTime);
      });
      return pinned.concat(unpinned);
    },
    groupOnlineCount: function() {
      var self = this;
      if (!self.currentGroup) return 0;
      var members = self.$store.state.chat.groupMembers[self.currentChat] || [];
      var count = 0;
      for (var i = 0; i < members.length; i++) {
        var memberId = typeof members[i] === 'string' ? members[i] : members[i].user_id;
        if (self.isUserOnline(memberId)) {
          count++;
        }
      }
      return count;
    },
    isCurrentPinned: function() {
      return this.$store.getters['chat/isPinned'](this.currentChat);
    },
    // 通用应用卡片：第三方 app_card 与旧棋类邀请在这里归一化
    pendingAppCard: function() {
      if (!this.pendingForward) return null;
      var parsed = appCardFromForward(this.pendingForwardType, this.pendingForward);
      return parsed ? parsed.card : null;
    },
    forwardModalTypeLabel: function() {
      if (!this.pendingForward) return '帖子';
      var card = this.pendingAppCard;
      if (card) {
        var meta = resolveAppCardMeta(card.app);
        return (meta.label || card.app) + (card.badge ? ' · ' + card.badge : '');
      }
      if (this.pendingForwardType === 'music_playlist' || this.pendingForward.playlistId) return '音乐歌单';
      if (this.pendingForwardType === 'ai_batch') return 'AI对话记录';
      var t = this.pendingForward.postType;
      if (t === 'food') return '美食推荐';
      if (t === 'hot') return '热事爆料';
      return '论坛帖子';
    },
    forwardPreviewTitle: function() {
      if (!this.pendingForward) return '';
      var card = this.pendingAppCard;
      if (card) return card.title;
      if (this.pendingForward.playlistName) return this.pendingForward.playlistName;
      return this.pendingForward.title || this.pendingForward.dish_name || '帖子';
    },
    forwardPreviewContent: function() {
      if (!this.pendingForward) return '';
      var card = this.pendingAppCard;
      if (card) {
        if (card.subtitle) return card.subtitle;
        return card.actionLabel || '点击卡片查看详情';
      }
      if (this.pendingForward.description) return this.pendingForward.description.substring(0, 60);
      return (this.pendingForward.content || this.pendingForward.reason || this.pendingForward.detail || '').substring(0, 60);
    },
    typingDisplayText: function() {
      var users = this.typingUsers;
      if (users.length === 0) return '';
      var names = [];
      for (var i = 0; i < users.length; i++) {
        names.push(users[i].user_name);
      }
      if (names.length === 1) return names[0] + '正在输入...';
      if (names.length === 2) return names[0] + '、' + names[1] + '正在输入...';
      return names[0] + '等' + names.length + '人正在输入...';
    },
    unreadDividerIndex: function() {
      if (!this.showUnreadDivider || this.unreadCountOnEnter <= 0) return -1;
      var msgs = this.filteredMessages;
      var idx = msgs.length - this.unreadCountOnEnter;
      return idx < 0 ? 0 : idx;
    }
  },
  watch: {
    showPlusMenu: function(active) {
      bindControlledDialog(this, 'composerPlus', active, 'composerPlus', function() { this.showPlusMenu = false; });
    },
    settingsDialogState: function() {
      this.syncSettingsDialogFocus();
    },
    editingGroupName: function(active) {
      if (active || !this.showGroupSettings) return;
      this.$nextTick(function() {
        if (this.showGroupSettings && this.$refs.groupNameEditButton) this.$refs.groupNameEditButton.focus();
      });
    },
    'announcementEditor.mode': function(mode) {
      if (!this.showGroupSettings) return;
      this.$nextTick(function() {
        var target = mode ? this.$refs.announcementInput : this.$refs.announcementEditButton;
        if (this.showGroupSettings && target) target.focus();
      });
    },
    mentionSearch: function() {
      // 搜索词一变候选就重排，旧索引可能指向另一个人，必须归零。
      this.mentionActiveIndex = 0;
    },
    '$route.query.join': function(gid) {
      if (!gid || typeof gid !== 'string') return;
      var group = this.groups.find(function(g) { return g.group_id === gid; });
      this.joinGroupPromptId = gid;
      this.joinGroupPromptName = group ? group.group_name : '邀请你加入群聊';
      this.showJoinGroupPrompt = true;
    },
    '$route.query.chat': function(target) {
      // 同一路由组件会被复用，应用内 toast 点击也需要立即切到对应会话。
      if (typeof target !== 'string' || !target) return;
      this.selectChat(target);
      var query = Object.assign({}, this.$route.query);
      delete query.chat;
      this.$router.replace({ query: query }).catch(function() {});
    },
    searchText: function() {
      // 搜索词变化后命中集合会重建，索引必须归零，否则会指向越界位置
      this.searchMatchIndex = 0;
    },
    currentChat: function(newVal) {
      var self = this;
      self.typingUsers = [];
      self._clearAllTypingTimers();
      self._lastMarkReadChat = null;
      self._lastMarkReadMsgId = null;
      // 换会话要重置渲染窗口，否则上一个会话翻出来的几十条会把新会话顶出视口
      self.renderWindowSize = 25;
      self.renderWindowAnchor = -1;
      self._lastGrowAt = 0;
      // 切换会话即重置浮动提示，避免把上一个会话的待读计数带过来
      self.pendingNewCount = 0;
      self.showScrollToBottom = false;
      if (self.isPrivateChat) {
        self.$nextTick(function() {
          self.sendMarkRead();
        });
      }
    },
    currentMessages: function() {
      this.loadChatUserLevels();
      if (this.isPrivateChat && this.currentChat) {
        this.sendMarkRead();
      }
    },
    showPrivateSettings: function(val) {
      if (val) {
        // 打开设置面板时初始化备注编辑值
        this.editingRemark = this.friendRemarks[this.currentChat] || '';
      }
    },
  },
  mounted: function() {
    var self = this;
    self._botTyping = ChatX.createBotTyping();
    self._readTracker = ChatX.createReadTracker();
    // 回前台补报已读：生产库 61% 未读里，有一批是「看过了但回执丢了」
    self._onVisibilityChange = function() {
      if (document.hidden) return;
      self.sendMarkRead({ force: true });
    };
    document.addEventListener('visibilitychange', self._onVisibilityChange);
    window.addEventListener('focus', self._onVisibilityChange);
    var loadPromise = Promise.all([
      self.$store.dispatch('chat/loadMessages'),
      self.$store.dispatch('chat/loadContacts'),
      self.$store.dispatch('chat/loadGroups')
    ]).then(function() {
      // 首屏数据到了先落在最新一条：否则一进聊天室看到的是几十条之前的老消息，
      // 还得自己往下滑（WS 已连上时不会再有 history 回调来帮我们滚）。
      self.$nextTick(function() {
        self.scrollToBottom();
      });
      // 通过邀请链接进入：/chat?join=group_xxx
      var joinId = self.$route.query.join;
      if (joinId && typeof joinId === 'string') {
        var joinGroup = self.groups.find(function(g) { return g.group_id === joinId; });
        self.joinGroupPromptId = joinId;
        self.joinGroupPromptName = joinGroup ? joinGroup.group_name : '邀请你加入群聊';
        self.showJoinGroupPrompt = true;
      }
    }).catch(function() {
      self.chatLoadError = '聊天记录没加载出来，点下面的按钮重试';
      self.contactsLoadError = '联系人没加载出来';
    });
    self.loadFriendRemarks();
    self.connectWS();
    // 每分钟推一次钟：相对时间（刚刚/x 分钟前）和「2 分钟内可撤回」都靠它
    self._nowTimer = setInterval(function() {
      self.nowTick = Date.now();
    }, 60000);
    // 超能岛通知点击跳转：打开对应会话（公共聊天室/群聊/私聊）
    var targetChat = self.$route.query.chat;
    var forwardData = self.$route.query.forward;
    // 浏览器分享胶囊预填：从超能岛浏览器分享链接到聊天，预填输入框（用户选择会话后发送）
    // 支持 title query 时生成 markdown 链接格式，更友好
    var prefillText = self.$route.query.prefill;
    var composeText = self.$route.query.compose;
    if (composeText && !prefillText) prefillText = encodeURIComponent(composeText);
    if (prefillText) {
      try {
        var prefillUrl = decodeURIComponent(prefillText);
        var prefillTitle = self.$route.query.title;
        if (prefillTitle) {
          // 有标题时生成 markdown 链接：[标题](链接)
          self.inputText = '[' + decodeURIComponent(prefillTitle) + '](' + prefillUrl + ')';
        } else {
          self.inputText = prefillUrl;
        }
        self.$router.replace({ query: {} }).catch(function() {});
      } catch (e) {}
    }
    if (forwardData) {
      try {
        var fwd = JSON.parse(decodeURIComponent(forwardData));
        var forwardType = self.$route.query.forwardType || 'community_forward';
        self.$nextTick(function() {
          self.pendingForward = fwd;
          self.pendingForwardType = forwardType;
          self.showForwardModal = true;
        });
        self.$router.replace({ query: {} }).catch(function() {});
      } catch (e) {}
    } else if (targetChat) {
      // 通知跳转：等待数据加载完成后切换到对应会话
      loadPromise.then(function() {
        self.$nextTick(function() {
          self.selectChat(targetChat);
        });
      });
      self.$router.replace({ query: {} }).catch(function() {});
    }
    // 回到上次聊的人：934 个会话里，每次都从只有 47 条的公共频道重新找人太费劲。
    // 通知跳转 / 转发 / 预填优先，其次才恢复上次会话。
    if (!targetChat && !forwardData && !prefillText) {
      loadPromise.then(function() {
        var last = '';
        try { last = localStorage.getItem('ci:chat:last') || ''; } catch (e) {}
        if (!last || last === 'public') return;
        var known = self.contacts || [];
        var found = ChatX.isBotChat(last);
        for (var ci = 0; ci < known.length && !found; ci++) {
          if (String(known[ci].user_id) === String(last)) found = true;
        }
        if (!found) return;
        self.$nextTick(function() { self.selectChat(last); });
      });
    }
    document.addEventListener('click', self.onDocumentClick);
  },
  beforeDestroy: function() {
    releaseControlledDialogs(this);
    if (this._sendPulseTimer) { clearTimeout(this._sendPulseTimer); this._sendPulseTimer = null; }
    if (this.typingTimer) {
      clearTimeout(this.typingTimer);
    }
    if (this._levelDebounce) {
      clearTimeout(this._levelDebounce);
    }
    // 「刚刚 / x 分钟前」和「2 分钟内可撤回」都靠这个节拍刷新
    if (this._nowTimer) {
      clearInterval(this._nowTimer);
      this._nowTimer = null;
    }
    this._clearAllTypingTimers();
    if (this._botTypingTimer) clearTimeout(this._botTypingTimer);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    window.removeEventListener('focus', this._onVisibilityChange);
    document.removeEventListener('click', this.onDocumentClick);
    if (this._wsHandlers) {
      var handlerKeys = Object.keys(this._wsHandlers);
      for (var hki = 0; hki < handlerKeys.length; hki++) {
        wsManager.off(handlerKeys[hki], this._wsHandlers[handlerKeys[hki]]);
      }
      this._wsHandlers = {};
    }
  },
  methods: {
    syncSettingsDialogFocus: function() {
      var previous = this._settingsFocusStates || {};
      var dialogs = [
        ['showGroupSettings', 'groupSettingsDialog', function() {
          if (this.editingGroupName) this.editingGroupName = false;
          else if (this.announcementEditor.mode) this.announcementEditor.mode = '';
          else this.closeGroupSettings();
        }],
        ['showPrivateSettings', 'privateSettingsDialog', function() { this.showPrivateSettings = false; }],
        ['showPublicSettings', 'publicSettingsDialog', function() { this.showPublicSettings = false; }],
        ['showInviteModal', 'inviteSettingsDialog', function() { this.showInviteModal = false; }],
        ['showTransferModal', 'transferSettingsDialog', function() { this.showTransferModal = false; }],
        ['confirmDialog', 'confirmSettingsDialog', function() { this.confirmDialog = null; }]
      ];
      var i;
      for (i = dialogs.length - 1; i >= 0; i--) {
        if (previous[dialogs[i][0]] && !this[dialogs[i][0]]) {
          bindControlledDialog(this, dialogs[i][0], false, dialogs[i][1], dialogs[i][2]);
        }
      }
      var next = {};
      for (i = 0; i < dialogs.length; i++) {
        var dialog = dialogs[i];
        next[dialog[0]] = !!this[dialog[0]];
        if (next[dialog[0]] && !previous[dialog[0]]) {
          bindControlledDialog(this, dialog[0], true, dialog[1], dialog[2]);
        }
      }
      this._settingsFocusStates = next;
      this.$nextTick(function() {
        if (this._isDestroyed || this._isBeingDestroyed) return;
        // A live member update can remove the nested dialog's original button.
        for (var index = dialogs.length - 1; index >= 0; index--) {
          if (!this[dialogs[index][0]]) continue;
          var target = this.$refs[dialogs[index][1]];
          if (target && !target.contains(document.activeElement)) target.focus();
          return;
        }
      });
    },
    // 浮层返回胶囊:沿用原 AppNavBar 的返回语义(history 回退,无历史则回桌面)
    goBackFromFloat: function() {
      if (this.sidebarOpen) { this.sidebarOpen = false; return; }
      if (window.history.length > 1) {
        this.$router.go(-1);
      } else {
        this.$router.push({ name: 'Desktop' });
      }
    },
    // 格式化预览内容：云盘媒体 URL 替换为 [图片]/[视频]/[音频]
    formatPreviewContent: function(content, type, senderId) {
      if (!content) return '';
      // community_forward 已在各预览函数单独处理
      if (type === 'community_forward') return content;
      // 应用卡片：侧栏预览显示类型 + 标题，不暴露 JSON 原文
      if (type === 'app_card' || type === 'chess_invite' || type === 'gomoku_invite' || type === 'weiqi_invite') {
        var appCardParsed = appCardFromMessage({ type: type, content: content });
        if (appCardParsed) return '[' + (appCardParsed.card.badge || '应用卡片') + '] ' + appCardParsed.card.title;
      }
      if (typeof content !== 'string') content = String(content);
      // 机器人消息：预览里也不露出插件日志与裸盘符路径
      if (senderId && ChatX.isBotChat(senderId)) {
        var cleaned = cleanBotNoise(content);
        if (!cleaned) return '[消息]';
        content = cleaned;
      }
      var mediaType = detectMediaType(content);
      if (mediaType === 'image') return '[图片]';
      if (mediaType === 'video') return '[视频]';
      if (mediaType === 'audio') return '[音频]';
      return content;
    },
    // 安全获取字符串第一个"用户感知字符"（grapheme cluster）
    // 支持：代理对 emoji（😀）、ZWJ 序列（👨‍👩‍👧‍👦）、肤色修饰符（👋🏻）、国旗（🇨🇳）
    firstChar: function(str) {
      if (!str) return '?';
      if (typeof Intl !== 'undefined' && Intl.Segmenter) {
        try {
          var seg = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' });
          var first = seg.segment(str).containing(0);
          if (first && first.segment) return first.segment;
        } catch (e) { /* 降级 */ }
      }
      var chars = Array.from(str);
      return chars[0] || '?';
    },
    onDocumentClick: function(e) {
      if (this.showContextMenu) {
        this.closeContextMenu();
      }
      // 点击候选面板与 @ 按钮以外的地方关闭面板（不做全屏遮罩）
      if (this.showMentionPicker && e && e.target && e.target.closest &&
          !e.target.closest('.mention-popover') && !e.target.closest('.mention-toggle')) {
        this.showMentionPicker = false;
      }
    },
    connectWS: function() {
      var self = this;

      if (self._wsHandlers) {
        var handlerKeys = Object.keys(self._wsHandlers);
        for (var hki = 0; hki < handlerKeys.length; hki++) {
          wsManager.off(handlerKeys[hki], self._wsHandlers[handlerKeys[hki]]);
        }
      }
      self._wsHandlers = {};

      self._wsHandlers['connected'] = function(data) {
        self.wsConnecting = false;
        self.wsDegraded = false;
        self._processConnectedData(data);
        // 重连补偿：断线期间的消息不会补发，需主动刷新当前会话 + 会话列表摘要
        self._resyncAfterReconnect();
      };
      wsManager.on('connected', self._wsHandlers['connected']);

      self._wsHandlers['_wsOpen'] = function() {
      };
      wsManager.on('_wsOpen', self._wsHandlers['_wsOpen']);

      self._wsHandlers['_wsClose'] = function() {
        self.wsConnecting = true;
      };
      wsManager.on('_wsClose', self._wsHandlers['_wsClose']);

      self._wsHandlers['_wsTimeout'] = function() {
        self.wsConnecting = false;
        self.wsDegraded = true;
        if (self._readTracker) self._readTracker.invalidate();
        self.$store.commit('toast/SHOW_TOAST', { message: '连接超时，请检查网络', type: 'error' });
      };
      wsManager.on('_wsTimeout', self._wsHandlers['_wsTimeout']);

      self._wsHandlers['_wsError'] = function() {
        self.wsConnecting = false;
        self.wsDegraded = true;
        if (self._readTracker) self._readTracker.invalidate();
        self.$store.commit('toast/SHOW_TOAST', { message: '连接失败，请重试', type: 'error' });
      };
      wsManager.on('_wsError', self._wsHandlers['_wsError']);

      self._wsHandlers['message_sent'] = function(data) {
        if (data && data.success && data.message_id) {
          if (data.temp_id) {
            self.$store.commit('chat/UPDATE_MESSAGE_ID', { oldId: data.temp_id, newId: data.message_id });
          }
        }
      };
      wsManager.on('message_sent', self._wsHandlers['message_sent']);

      self._wsHandlers['new_message'] = function(data) {
        if (data.message) {
          var isOwn = data.message.sender_id === (self.currentUser ? self.currentUser.user_id : '');
          // 统一通过 ADD_MESSAGE 添加，ADD_MESSAGE 内部有完善的去重逻辑
          self.$store.commit('chat/ADD_MESSAGE', data.message);
          // historical：中继 catchup 兜底补回的历史消息（可能是数小时甚至一天前他班发的，
          // 含 AstrBot 在公共聊天室发的生图）——只入库可见，不弹通知、不计未读、不跳滚动。
          if (data.historical) return;
          if (self.currentChat !== 'public' && !isOwn) {
            var count = self.$store.state.chat.unread['public'] || 0;
            self.$store.commit('chat/SET_UNREAD', { chatId: 'public', count: count + 1 });
          }
          // 红包专属提醒优先于普通提示音（两者都响会糊，红包消息只响红包音）
          var packetAlerted = !isOwn && self.showPacketAlert(data.message, 'public');
          if (!isOwn && !packetAlerted) {
            self.playNotificationSound();
          }
          // 滚动走合批器：同一帧内多条消息只测量一次、只滚一次
          self._queueScrollFlush(isOwn);
        }
      };
      wsManager.on('new_message', self._wsHandlers['new_message']);

      self._wsHandlers['private_message'] = function(data) {
        if (data.message) {
          // 机器人回复到了 → 熄灭本地等待气泡（自己发的消息不会误停）
          self._stopBotTyping(data.from_user_id, data.message.sender_id);
          var chatId = data.from_user_id;
          var isPmOwn = data.message.sender_id === (self.currentUser ? self.currentUser.user_id : '') ||
                        data.message.from_user_id === (self.currentUser ? self.currentUser.user_id : '');
          if (isPmOwn) {
            var pmServerMsgId = data.message.id || data.message.message_id;
            if (pmServerMsgId) {
              var pmTempId = data.message.temp_id || data.temp_id;
              var pmMatched = false;
              if (pmTempId) {
                self.$store.commit('chat/REPLACE_TEMP_MESSAGE', { chatId: chatId, tempId: pmTempId, messageId: pmServerMsgId });
                pmMatched = true;
              }
              if (!pmMatched) {
                var pmMsgs = self.$store.state.chat.privateChats[chatId];
                if (pmMsgs) {
                  for (var pmi = pmMsgs.length - 1; pmi >= 0; pmi--) {
                    if (pmMsgs[pmi].sender_id === data.message.sender_id &&
                        pmMsgs[pmi].content === data.message.content && !pmMsgs[pmi]._serverId) {
                      self.$store.commit('chat/REPLACE_TEMP_MESSAGE', {
                        chatId: chatId,
                        tempId: pmMsgs[pmi].tempId || pmMsgs[pmi].id,
                        messageId: pmServerMsgId
                      });
                      pmMatched = true;
                      break;
                    }
                  }
                }
              }
              if (!pmMatched) {
                self.$store.commit('chat/ADD_MESSAGE', Object.assign({}, data.message, { chatId: chatId }));
              }
            }
          } else {
            self.$store.commit('chat/ADD_MESSAGE', Object.assign({}, data.message, { chatId: chatId }));
          }
          // !data.historical：catchup 兜底补回的历史消息不累加未读。
          // 这类消息可能是一天前的，实时路径已提醒过；再计未读会让用户
          // 「明明看过、重新进入却仍显示未读」。
          if (!isPmOwn && self.currentChat !== chatId && !data.historical) {
            var count = self.$store.state.chat.unread[chatId] || 0;
            self.$store.commit('chat/SET_UNREAD', { chatId: chatId, count: count + 1 });
          }
          // 同步私聊在侧栏的预览文案与排序时间（否则须刷新页面才更新）
          self.$store.commit('chat/UPDATE_CHAT_PREVIEW', {
            chatId: chatId,
            isGroup: false,
            content: data.message.content,
            msgType: data.message.msg_type || 'text',
            senderName: data.message.sender_name || '',
            senderId: data.message.sender_id || '',
            createdAt: data.message.created_at
          });
          if (!isPmOwn && !data.historical && !self.$store.getters['chat/isDnd'](chatId)) {
            self.playNotificationSound();
          }
          if (self.currentChat === chatId) {
            self.sendMarkRead();
          }
          // 仅当消息属于当前打开的会话时才滚动/计数，
          // 否则会给其他会话的消息错误地累加"新消息"提示。
          if (self.currentChat === chatId) self._queueScrollFlush(isPmOwn);
        }
      };
      wsManager.on('private_message', self._wsHandlers['private_message']);

      self._wsHandlers['private_message_sent'] = function(data) {
        if (data && data.success && data.message_id) {
          var targetUserId = data.target_user_id || self.currentChat;
          if (data.temp_id) {
            self.$store.commit('chat/REPLACE_TEMP_MESSAGE', {
              chatId: targetUserId,
              tempId: data.temp_id,
              messageId: data.message_id
            });
          }
        }
      };
      wsManager.on('private_message_sent', self._wsHandlers['private_message_sent']);

      self._wsHandlers['group_message_sent'] = function(data) {
        if (data && data.success && data.message_id) {
          var groupId = data.group_id;
          if (data.temp_id && groupId) {
            self.$store.commit('chat/UPDATE_GROUP_MESSAGE_ID', { groupId: groupId, oldId: data.temp_id, newId: data.message_id });
            self.$set(self.messageStatuses, data.message_id, 'sent');
            if (self.messageStatuses[data.temp_id] !== undefined) {
              self.$delete(self.messageStatuses, data.temp_id);
            }
          }
        }
      };
      wsManager.on('group_message_sent', self._wsHandlers['group_message_sent']);

      self._wsHandlers['group_message'] = function(data) {
        var groupId = data.group_id;
        var isOwn = data.message && data.message.sender_id === (self.currentUser ? self.currentUser.user_id : '');
        // 统一通过 ADD_GROUP_MESSAGE 添加，内部有完善的去重逻辑
        self.$store.commit('chat/ADD_GROUP_MESSAGE', { groupId: groupId, message: data.message });
        // 同私聊：catchup 补同步的历史群消息不计未读。
        if (self.currentChat !== groupId && !data.historical) {
          var count = self.$store.state.chat.unread[groupId] || 0;
          self.$store.commit('chat/SET_UNREAD', { chatId: groupId, count: count + 1 });
        }
        // 同步群聊在侧栏的预览文案与排序时间
        self.$store.commit('chat/UPDATE_CHAT_PREVIEW', {
          chatId: groupId,
          isGroup: true,
          content: data.message.content,
          msgType: data.message.msg_type || 'text',
          senderName: data.message.sender_name || '',
          senderId: data.message.sender_id || '',
          createdAt: data.message.created_at
        });
        if (!isOwn && !data.historical && !self.$store.getters['chat/isDnd'](groupId)) {
          self.playNotificationSound();
        }
        // 同私聊：只有当前会话的消息才滚动或计数
        if (self.currentChat === groupId) self._queueScrollFlush(isOwn);
      };
      wsManager.on('group_message', self._wsHandlers['group_message']);

      self._wsHandlers['group_created'] = function(data) {
        self.$store.dispatch('chat/loadGroups');
        if (data.group_id) {
          self.$store.commit('chat/ADD_GROUP', {
            group_id: data.group_id,
            group_name: data.group_name || '新群组',
            creator_id: '',
            member_count: 0,
            announcement: '',
            announcement_at: null,
            created_at: new Date().toISOString()
          });
        }
      };
      wsManager.on('group_created', self._wsHandlers['group_created']);

      self._wsHandlers['group_member_joined'] = function(data) {
        self.$store.dispatch('chat/loadGroups');
        if (self.currentChat === data.group_id) {
          self.$store.dispatch('chat/loadGroupMembers', data.group_id);
        }
        var userName = data.user_name || data.net_name || data.user_id || '用户';
        self.$store.commit('chat/ADD_SYSTEM_MESSAGE', {
          groupId: data.group_id,
          content: userName + ' 加入了群聊'
        });
      };
      wsManager.on('group_member_joined', self._wsHandlers['group_member_joined']);

      self._wsHandlers['group_member_left'] = function(data) {
        var groupId = data.group_id;
        var userId = data.user_id;
        var currentUserId = self.currentUser ? self.currentUser.user_id : '';
        var userName = data.user_name || data.net_name || userId || '用户';
        self.$store.commit('chat/ADD_SYSTEM_MESSAGE', {
          groupId: groupId,
          content: userName + ' 退出了群聊'
        });
        if (userId === currentUserId) {
          self.$store.commit('chat/REMOVE_GROUP', groupId);
          if (self.currentChat === groupId) {
            self.activeTab = 'public';
            self.currentChat = 'public';
            self.$store.commit('chat/SET_CURRENT_CHAT', 'public');
          }
          self.showGroupSettings = false;
        } else {
          if (self.currentChat === groupId) {
            self.$store.dispatch('chat/loadGroupMembers', groupId);
          }
          self.$store.dispatch('chat/loadGroups');
        }
      };
      wsManager.on('group_member_left', self._wsHandlers['group_member_left']);

      self._wsHandlers['group_dissolved'] = function(data) {
        self.$store.commit('chat/ADD_SYSTEM_MESSAGE', {
          groupId: data.group_id,
          content: '群聊已解散'
        });
        self.$store.commit('chat/REMOVE_GROUP', data.group_id);
        if (self.currentChat === data.group_id) {
          self.activeTab = 'public';
          self.currentChat = 'public';
          self.$store.commit('chat/SET_CURRENT_CHAT', 'public');
        }
        self.showGroupSettings = false;
      };
      wsManager.on('group_dissolved', self._wsHandlers['group_dissolved']);

      self._wsHandlers['group_transferred'] = function(data) {
        var newOwnerName = data.new_owner_name || data.net_name || data.new_owner_id || '新群主';
        self.$store.commit('chat/ADD_SYSTEM_MESSAGE', {
          groupId: data.group_id,
          content: '群主已转让给 ' + newOwnerName
        });
        self.$store.dispatch('chat/loadGroups');
        if (self.currentChat === data.group_id) {
          self.$store.dispatch('chat/loadGroupMembers', data.group_id);
        }
        self.$store.commit('chat/UPDATE_GROUP', {
          group_id: data.group_id,
          creator_id: data.new_owner_id
        });
      };
      wsManager.on('group_transferred', self._wsHandlers['group_transferred']);

      self._wsHandlers['group_announcement'] = function(data) {
        self.$store.commit('chat/UPDATE_GROUP', {
          group_id: data.group_id,
          announcement: data.announcement,
          announced_by: data.announced_by,
          announcement_at: data.announcement_at
        });
        self.$store.dispatch('chat/loadGroups').then(function() {
          self.checkAndShowAnnouncement(data.group_id);
        });
      };
      wsManager.on('group_announcement', self._wsHandlers['group_announcement']);

      // 多条群公告：服务端推全量快照，本地整组替换；新公告给未读提示和弹窗
      self._wsHandlers['group_announcements_changed'] = function(data) {
        var gid = data.group_id;
        if (!gid) return;
        var applySnapshot = function() {
          self.$store.commit('chat/SET_GROUP_ANNOUNCEMENTS', {
            groupId: gid, announcements: data.announcements || []
          });
          if (self.showGroupSettings && self.currentChat === gid) {
            self.$store.dispatch('chat/loadGroupAnnouncements', gid);
          }
          if (data.action === 'created') {
            var myId = self.currentUser ? self.currentUser.user_id : '';
            var settingsOpen = self.showGroupSettings && self.currentChat === gid;
            if (data.announced_by && data.announced_by !== myId && !settingsOpen) {
              self.$set(self.announcementUnread, gid, true);
              self.$store.commit('toast/SHOW_TOAST', { message: '群聊有新公告', type: 'info' });
            }
            if (self.currentChat === gid) self.checkAndShowAnnouncement(gid);
          }
        };
        var known = self.groups.some(function(g) { return g.group_id === gid; });
        if (known) applySnapshot();
        else self.$store.dispatch('chat/loadGroups').then(applySnapshot);
      };
      wsManager.on('group_announcements_changed', self._wsHandlers['group_announcements_changed']);

      // 群资料：管理员 / 入群方式 / 禁言 / 简介
      self._wsHandlers['group_profile_changed'] = function(data) {
        self.$store.commit('chat/SET_GROUP_PROFILE', { groupId: data.group_id, profile: data.profile });
        if (self.showGroupSettings && self.currentChat === data.group_id) self.loadGroupExtras(data.group_id);
      };
      wsManager.on('group_profile_changed', self._wsHandlers['group_profile_changed']);

      self._wsHandlers['group_join_requests_changed'] = function(data) {
        if (self.isGroupManagerOfCurrent && self.currentChat === data.group_id) {
          self.joinRequests = data.requests || [];
        }
      };
      wsManager.on('group_join_requests_changed', self._wsHandlers['group_join_requests_changed']);

      self._wsHandlers['group_invited'] = function(data) {
        self.joinGroupPromptId = data.group_id;
        self.joinGroupPromptName = data.group_name || '某群聊';
        self.showJoinGroupPrompt = true;
      };
      wsManager.on('group_invited', self._wsHandlers['group_invited']);

      self._wsHandlers['group_invite_sent'] = function(data) {
        self.$store.commit('toast/SHOW_TOAST', { message: data.message || '邀请已发送', type: 'success' });
      };
      wsManager.on('group_invite_sent', self._wsHandlers['group_invite_sent']);

      self._wsHandlers['group_join_request_sent'] = function(data) {
        self.$store.commit('toast/SHOW_TOAST', { message: '已发送入群申请，等待群主审批', type: 'success' });
      };
      wsManager.on('group_join_request_sent', self._wsHandlers['group_join_request_sent']);

      self._wsHandlers['group_join_request_handled'] = function(data) {
        if (data.approved) {
          self.$store.dispatch('chat/loadGroups');
          self.$store.commit('toast/SHOW_TOAST', { message: '已加入群聊：' + (data.group_name || ''), type: 'success' });
        } else if (data.pending) {
          self.$store.commit('toast/SHOW_TOAST', { message: '入群申请已提交，请等待审批', type: 'info' });
        } else {
          self.$store.commit('toast/SHOW_TOAST', { message: '入群申请未被通过', type: 'error' });
        }
      };
      wsManager.on('group_join_request_handled', self._wsHandlers['group_join_request_handled']);

      self._wsHandlers['group_mention'] = function(data) {
        self.$store.commit('toast/SHOW_TOAST', {
          message: (data.sender_name || '有人') + ' 在群聊中 @了你：' + (data.content_preview || ''), type: 'info'
        });
        if (self.currentChat !== data.group_id) {
          self.$store.commit('chat/SET_UNREAD', {
            chatId: data.group_id,
            count: (self.$store.state.chat.unread[data.group_id] || 0) + 1
          });
        }
      };
      wsManager.on('group_mention', self._wsHandlers['group_mention']);

      self._wsHandlers['group_member_kicked'] = function(data) {
        var groupId = data.group_id;
        var kickedUserId = data.user_id;
        var kickedByName = data.kicked_by || '群主';
        var kickedMember = self.contacts.find(function(c) { return c.user_id === kickedUserId; });
        var kickedName = kickedMember ? (kickedMember.net_name || kickedMember.real_name) : kickedUserId;
        self.$store.commit('chat/ADD_SYSTEM_MESSAGE', {
          groupId: groupId,
          content: kickedName + ' 被移出群聊'
        });
        var currentUserId = self.currentUser ? self.currentUser.user_id : '';
        if (kickedUserId === currentUserId) {
          self.$store.commit('chat/REMOVE_GROUP', groupId);
          if (self.currentChat === groupId) {
            self.activeTab = 'public';
            self.currentChat = 'public';
            self.$store.commit('chat/SET_CURRENT_CHAT', 'public');
          }
          self.showGroupSettings = false;
        } else {
          if (self.currentChat === groupId) {
            self.$store.dispatch('chat/loadGroupMembers', groupId);
          }
          self.$store.dispatch('chat/loadGroups');
        }
      };
      wsManager.on('group_member_kicked', self._wsHandlers['group_member_kicked']);

      self._wsHandlers['group_renamed'] = function(data) {
        self.$store.commit('chat/UPDATE_GROUP', {
          group_id: data.group_id,
          group_name: data.new_name
        });
      };
      wsManager.on('group_renamed', self._wsHandlers['group_renamed']);

      self._wsHandlers['message_recalled'] = function(data) {
        var chatType = data.message_type;
        var messageId = data.message_id;
        var chatId = '';

        if (chatType === 'public') {
          chatId = 'public';
        } else if (chatType === 'group') {
          chatId = data.group_id || '';
        } else if (chatType === 'private') {
          chatId = data.chat_id || '';
          if (!chatId) {
            var privateChats = self.$store.state.chat.privateChats;
            var keys = Object.keys(privateChats);
            for (var i = 0; i < keys.length; i++) {
              var msgs = privateChats[keys[i]];
              if (msgs) {
                for (var j = 0; j < msgs.length; j++) {
                  if (msgs[j].id === messageId || msgs[j].message_id === messageId) {
                    chatId = keys[i];
                    break;
                  }
                }
              }
              if (chatId) break;
            }
          }
        }

        if (chatId) {
          self.$store.commit('chat/RECALL_MESSAGE', {
            chatType: chatType,
            chatId: chatId,
            messageId: messageId
          });
        }
      };
      wsManager.on('message_recalled', self._wsHandlers['message_recalled']);

      self._wsHandlers['user_online'] = function(data) {
        if (data.user_info) {
          var users = self.$store.state.chat.onlineUsers.slice();
          var exists = users.some(function(u) { return u.user_id === data.user_info.user_id; });
          if (!exists) {
            users.push(data.user_info);
            self.$store.commit('chat/SET_ONLINE_USERS', users);
          }
        }
      };
      wsManager.on('user_online', self._wsHandlers['user_online']);

      self._wsHandlers['user_offline'] = function(data) {
        var users = self.$store.state.chat.onlineUsers.filter(function(u) {
          return u.user_id !== data.user_id;
        });
        self.$store.commit('chat/SET_ONLINE_USERS', users);
      };
      wsManager.on('user_offline', self._wsHandlers['user_offline']);

      self._wsHandlers['remote_user_online'] = function(data) {
        if (data.user_info) {
          self.$store.commit('chat/ADD_REMOTE_ONLINE_USER', data.user_info);
        }
      };
      wsManager.on('remote_user_online', self._wsHandlers['remote_user_online']);

      self._wsHandlers['remote_user_offline'] = function(data) {
        self.$store.commit('chat/REMOVE_REMOTE_ONLINE_USER', data.user_id);
      };
      wsManager.on('remote_user_offline', self._wsHandlers['remote_user_offline']);

      self._wsHandlers['remote_users_sync'] = function(data) {
        if (data.remote_users) {
          var ruArray = [];
          for (var ruid in data.remote_users) {
            ruArray.push(data.remote_users[ruid]);
          }
          self.$store.commit('chat/SET_REMOTE_ONLINE_USERS', ruArray);
        }
      };
      wsManager.on('remote_users_sync', self._wsHandlers['remote_users_sync']);

      self._wsHandlers['community_event'] = function(data) {
        if (data.action === 'create_post' && data.post) {
          self.$store.commit('chat/ADD_REMOTE_POST', data.post);
        }
      };
      wsManager.on('community_event', self._wsHandlers['community_event']);

      self._wsHandlers['user_typing'] = function(data) {
        var userId = data.from_user_id;
        var userName = data.from_user_name || data.sender_name || userId;
        var chatId = data.group_id || data.from_user_id;

        if (chatId !== self.currentChat && data.from_user_id !== self.currentChat) return;

        var existingIndex = -1;
        for (var i = 0; i < self.typingUsers.length; i++) {
          if (self.typingUsers[i].user_id === userId) {
            existingIndex = i;
            break;
          }
        }

        if (existingIndex === -1) {
          self.typingUsers.push({ user_id: userId, user_name: userName });
        } else {
          self.$set(self.typingUsers, existingIndex, { user_id: userId, user_name: userName });
        }

        if (!self._typingTimers) self._typingTimers = {};
        if (self._typingTimers[userId]) {
          clearTimeout(self._typingTimers[userId]);
        }

        self._typingTimers[userId] = setTimeout(function() {
          var idx = -1;
          for (var j = 0; j < self.typingUsers.length; j++) {
            if (self.typingUsers[j].user_id === userId) {
              idx = j;
              break;
            }
          }
          if (idx > -1) {
            self.typingUsers.splice(idx, 1);
          }
          delete self._typingTimers[userId];
        }, 3000);
      };
      wsManager.on('user_typing', self._wsHandlers['user_typing']);

      self._wsHandlers['message_read'] = function(data) {
        if (data && data.message_id) {
          self.$set(self.readReceipts, data.message_id, true);
        }
      };
      wsManager.on('message_read', self._wsHandlers['message_read']);

      // poll（HTTP 长轮询）模式下 send() 是 fire-and-forget，异步结果只能经事件回传。
      // send_failed：请求失败且离线队列已满 —— 必须明确置为失败，避免"显示成功实际没发出"。
      self._wsHandlers['send_failed'] = function(data) {
        var tid = data && data.temp_id;
        if (tid) {
          self.$set(self.messageStatuses, tid, 'failed');
        }
        self.$store.commit('toast/SHOW_TOAST', { message: '消息发送失败，请检查网络后重试', type: 'error' });
      };
      wsManager.on('send_failed', self._wsHandlers['send_failed']);

      // send_queued：请求失败但已入队待重试 —— 保持"发送中"，重连后由 *_message_sent 置为已发送。
      self._wsHandlers['send_queued'] = function(data) {
        var tid = data && data.temp_id;
        if (tid) {
          self.$set(self.messageStatuses, tid, 'sending');
        }
      };
      wsManager.on('send_queued', self._wsHandlers['send_queued']);

      autoConnect();

      if (wsManager.isReady()) {
        self.wsConnecting = false;
        var cached = wsManager.getLastConnectedData();
        if (cached) {
          self._processConnectedData(cached);
        }
      }
    },
    // 连接建立/重连后的补偿同步：拉取当前会话最新消息与联系人/群列表摘要，
    // 解决断线期间漏收消息、会话列表未读数不更新的问题。
    _resyncAfterReconnect: function() {
      var self = this;
      var chatId = self.currentChat;
      if (chatId && chatId !== 'public') {
        if (self.isGroupChat(chatId)) {
          self.$store.dispatch('chat/loadGroupMessages', chatId).then(function() {
            self.$nextTick(function() { self.scrollToBottomIfNear(); });
          }).catch(function() {});
        } else {
          self.$store.dispatch('chat/loadPrivateMessages', chatId).then(function() {
            self.chatLoadError = '';
            self.$nextTick(function() { self.scrollToBottomIfNear(); });
            // 重连后把断线期间丢掉的已读回执补上
            self.sendMarkRead({ force: true });
          }).catch(function() {
            self.chatLoadError = '重连后消息没同步上，点「重新加载」再试一次';
          });
        }
      }
      self.$store.dispatch('chat/loadContacts').catch(function() {});
      self.$store.dispatch('chat/loadGroups').catch(function() {});
    },
    _processConnectedData: function(data) {
      var self = this;
      var usersArray = [];
      if (data.users) {
        for (var uid in data.users) {
          usersArray.push(data.users[uid]);
        }
      }
      self.$store.commit('chat/SET_ONLINE_USERS', usersArray);
      var remoteUsersArray = [];
      if (data.remote_users) {
        for (var ruid in data.remote_users) {
          remoteUsersArray.push(data.remote_users[ruid]);
        }
      }
      self.$store.commit('chat/SET_REMOTE_ONLINE_USERS', remoteUsersArray);
      if (data.history && data.history.length > 0) {
        self.$store.commit('chat/SET_MESSAGES', data.history);
      }
      if (data.groups && data.groups.length > 0) {
        var existingGroups = self.$store.state.chat.groups;
        var normalizedGroups = data.groups.map(function(g) {
          var gid = g.group_id || g.id;
          var existing = existingGroups.find(function(eg) { return eg.group_id === gid; });
          return {
            group_id: gid,
            group_name: g.group_name || g.name,
            creator_id: g.creator_id,
            member_count: g.member_count || (g.members ? g.members.length : 0),
            announcement: g.announcement || '',
            announcement_at: g.announcement_at || null,
            announcements: g.announcements || [],
            announcement_count: (g.announcements || []).length,
            created_at: g.created_at,
            is_class_group: !!g.is_class_group,
            last_message: existing ? existing.last_message : undefined,
            last_message_type: existing ? existing.last_message_type : undefined,
            last_message_sender: existing ? existing.last_message_sender : undefined,
            last_message_sender_id: existing ? existing.last_message_sender_id : undefined,
            last_message_at: existing ? existing.last_message_at : undefined
          };
        });
        self.$store.commit('chat/SET_GROUPS', normalizedGroups);
      }
      self.$nextTick(function() {
        self.scrollToBottom();
      });
    },
    switchTab: function(tab) {
      this.activeTab = tab;
      if (tab === 'public' && this.isGroupChat(this.currentChat)) {
        var isClass = this.classGroups.some(function(g) { return g.group_id === this.currentChat; }.bind(this));
        if (isClass) return;
      }
      if (tab !== 'public' && this.currentChat === 'public') {
        // keep public selected, just switch tab view
      }
    },
    isGroupChat: function(chatId) {
      if (!chatId) return false;
      if (chatId === 'public') return false;
      if (chatId.indexOf('group_') === 0) return true;
      if (chatId.indexOf('class_') === 0) return true;
      return false;
    },
    // 点头像 → 统一个人主页（取代各处的资料浮窗）
    openUserProfile: function(userId) {
      if (!userId) return;
      this.$router.push('/profile/' + userId);
    },
    getAvatarColor: function(userId) {
      return helpers.getAvatarColor(userId);
    },
    getContactDisplayName: function(contact) {
      if (!contact) return '';
      var remark = this.friendRemarks[contact.user_id];
      if (remark) return remark;
      if (contact.net_name && contact.net_name !== contact.user_id) return contact.net_name;
      if (contact.real_name) return contact.real_name;
      // 兜底：跨班联系人本机没有用户资料，名称只能从中继消息体里取。
      // 无名称时直接显示 user_id 体验很差，这里从该会话消息中回溯对方昵称。
      var msgs = this.$store.state.chat.privateChats[contact.user_id];
      if (msgs && msgs.length > 0) {
        for (var i = msgs.length - 1; i >= 0; i--) {
          var m = msgs[i];
          if (m.sender_id === contact.user_id && m.sender_name) return m.sender_name;
        }
      }
      return contact.net_name || contact.real_name || contact.user_id || '?';
    },
    loadFriendRemarks: function() {
      try {
        var stored = localStorage.getItem('classintra_friend_remarks');
        if (stored) {
          this.friendRemarks = JSON.parse(stored);
        }
      } catch (e) {}
    },
    setFriendRemark: function(userId, remark) {
      if (remark && remark.trim()) {
        this.$set(this.friendRemarks, userId, remark.trim());
      } else {
        this.$delete(this.friendRemarks, userId);
      }
      try {
        localStorage.setItem('classintra_friend_remarks', JSON.stringify(this.friendRemarks));
      } catch (e) {}
    },
    saveCurrentRemark: function() {
      this.setFriendRemark(this.currentChat, this.editingRemark);
    },
    isTabActive: function(tabKey) {
      if (tabKey === 'public') {
        if (this.activeTab === 'public') return true;
        if (this.isGroupChat(this.currentChat)) {
          var isClass = this.classGroups.some(function(g) { return g.group_id === this.currentChat; }.bind(this));
          if (isClass) return true;
        }
        return false;
      }
      return this.activeTab === tabKey;
    },
    selectChat: function(chatId) {
      var self = this;
      self.showSearch = false;
      // 竖屏/窄屏：选中会话后自动收起抽屉，把空间让给消息区
      self.sidebarOpen = false;
      self.searchText = '';
      self.showUnreadDivider = false;
      self.cancelReply();
      if (self.isGroupChat(chatId)) {
        var isClass = self.classGroups.some(function(g) { return g.group_id === chatId; });
        if (isClass) {
          self.activeTab = 'public';
        }
      }
      var prevUnread = self.$store.state.chat.unread[chatId] || 0;
      if (prevUnread > 0) {
        self.unreadCountOnEnter = prevUnread;
        self.showUnreadDivider = true;
        // Calculate lastReadMessageId
        var chatMsgs;
        if (chatId === 'public') {
          chatMsgs = self.$store.state.chat.messages;
        } else if (self.isGroupChat(chatId)) {
          chatMsgs = self.$store.state.chat.groupChats[chatId] || [];
        } else {
          chatMsgs = self.$store.state.chat.privateChats[chatId] || [];
        }
        if (chatMsgs.length > prevUnread) {
          var lastReadMsg = chatMsgs[chatMsgs.length - prevUnread - 1];
          self.lastReadMessageId = lastReadMsg ? (lastReadMsg.id || lastReadMsg.message_id) : null;
        } else {
          self.lastReadMessageId = null;
        }
      } else {
        self.lastReadMessageId = null;
      }
      // 草稿跟着会话走：切走时存下、切回来还原。
      // 旧实现切换会话不清空输入框，打了一半的字会直接串到另一个会话。
      // 存的时候用 currentChat（prevChatId 在这个时机还是上一次的值，会存错会话）
      if (self.currentChat && self.inputText) {
        self.chatDrafts[self.currentChat] = self.inputText;
      }
      self.prevChatId = self.currentChat;
      self.currentChat = chatId;
      self.inputText = self.chatDrafts[chatId] || '';
      self.chatHasMore = true;
      self.chatLoadingMore = false;
      self.chatLoadError = '';
      self.chatSessionLoading = false;
      self.botTyping = false;
      // 回到该会话时重新允许往上翻（期间可能又产生了新历史）
      self.$delete(self.privateHasMore, chatId);
      self.$delete(self.privateLoadingMore, chatId);
      self.$store.commit('chat/SET_CURRENT_CHAT', chatId);
      self.$store.commit('chat/CLEAR_UNREAD', chatId);
      try { localStorage.setItem('ci:chat:last', String(chatId)); } catch (e) {}
      if (chatId === 'public') {
        // 公共聊天室的消息来自全局 store.messages，切换时不需要重新拉取，
        // 但必须显式滚到底部——否则会沿用上一条会话的 scrollTop，
        // 表现为"点了公共聊天室却停在中间/顶部"。
        // 用两级 nextTick：第一级等 Vue 渲染出切换后的消息列表，
        // 第二级等 transition-group 完成布局后再定 scrollTop。
        self.$nextTick(function() {
          self.scrollToBottom();
          self.$nextTick(function() {
            self.scrollToBottom();
          });
        });
      } else if (self.isGroupChat(chatId)) {
        if (!(self.$store.state.chat.groupChats[chatId] || []).length) self.chatSessionLoading = true;
        self.$store.dispatch('chat/loadGroupMessages', chatId).then(function() {
          self.chatSessionLoading = false;
          self.$nextTick(function() {
            self.scrollToBottom();
            self.checkAndShowAnnouncement(chatId);
          });
        }).catch(function() {
          self.chatSessionLoading = false;
        });
        return;
      } else {
        if (!(self.$store.state.chat.privateChats[chatId] || []).length) self.chatSessionLoading = true;
        self.$store.dispatch('chat/loadPrivateMessages', chatId).then(function() {
          self.chatSessionLoading = false;
          self.chatLoadError = '';
          self.$nextTick(function() {
            self.scrollToBottom();
          });
          self.sendMarkRead();
        }).catch(function() {
          self.chatSessionLoading = false;
          // 拉不到 ≠ 没有：旧实现静默落进「暂无消息」，且已读回执也跟着丢了
          self.chatLoadError = '这个会话的消息没加载出来';
          self.$store.commit('toast/SHOW_TOAST', { message: '消息加载失败，点「重新加载」再试一次', type: 'error' });
        });
      }
    },
    isOwnMessage: function(msg) {
      var user = this.currentUser;
      return user && (msg.sender_id === user.user_id || msg.user_id === user.user_id);
    },
    getSenderRole: function(userId) {
      if (!userId) return '';
      var user = this.currentUser;
      if (user && userId === user.user_id) {
        if (user.is_admin === 1) return 'admin';
        if (user.role === 'officer') return 'officer';
        return '';
      }
      var contact = this.contacts.find(function(c) { return c.user_id === userId; });
      if (contact) {
        if (contact.role === 'admin' || contact.is_admin === 1) return 'admin';
        if (contact.role === 'officer') return 'officer';
      }
      return '';
    },
    getSenderTitle: function(userId) {
      if (!userId) return '';
      var user = this.currentUser;
      if (user && userId === user.user_id) {
        return user.officer_title || '';
      }
      var contact = this.contacts.find(function(c) { return c.user_id === userId; });
      if (contact) return contact.officer_title || '';
      return '';
    },
    canRecallMessage: function(msg) {
      if (msg.recalled === 1) return false;
      if (!this.isOwnMessage(msg)) return false;
      var createdAt = new Date(msg.created_at).getTime();
      var now = Date.now();
      return (now - createdAt) < 2 * 60 * 1000;
    },
    recallMessage: function(msg) {
      var self = this;
      var messageType = 'public';
      var chatId = self.currentChat;
      var groupId = '';
      if (self.currentChat === 'public') {
        messageType = 'public';
        chatId = 'public';
      } else if (self.isGroupChat(self.currentChat)) {
        messageType = 'group';
        chatId = self.currentChat;
        groupId = self.currentChat;
      } else {
        messageType = 'private';
        chatId = self.currentChat;
      }
      self.$store
        .dispatch('chat/recallMessage', {
          messageType: messageType,
          messageId: msg.id || msg.message_id,
          chatId: chatId,
          groupId: groupId
        })
        .then(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '已撤回', type: 'success' });
        })
        .catch(function(err) {
          // 透传后端错误消息（如"消息已超过2分钟，无法撤回"），兜底显示通用失败
          var errMsg = (err && err.response && err.response.data && err.response.data.message) ||
                       (err && err.message) ||
                       '撤回失败';
          self.$store.commit('toast/SHOW_TOAST', { message: errMsg, type: 'error' });
        });
    },
    // 依据 wsManager.send() 的返回值统一落发送状态。
    //   'sent'    → 已写入传输通道（HTTP 模式下属"请求已发起"，最终结果由 send_failed/send_queued 事件回传）
    //   'queued'  → 通道未就绪已入队，显示"发送中"，重连后由 *_sent 事件推进
    //   'dropped' → 通道未就绪且队列已满，明确置为失败并提示
    _applySendResult: function(tempId, result) {
      if (result === 'dropped') {
        this.$set(this.messageStatuses, tempId, 'failed');
        this.$store.commit('toast/SHOW_TOAST', { message: '消息未发送：连接已断开且待发队列已满', type: 'error' });
        return false;
      }
      if (result === 'queued') {
        this.$set(this.messageStatuses, tempId, 'sending');
        return true;
      }
      this.$set(this.messageStatuses, tempId, 'sent');
      return true;
    },
    // ---- 加号菜单（转账 / 红包 / 云盘）----
    emojiAnchor: function() {
      return this.$refs.composerField;
    },
    toggleEmoji: function() {
      this.showEmoji = !this.showEmoji;
      if (this.showEmoji) this.showPlusMenu = false;
    },
    togglePlusMenu: function() {
      this.showPlusMenu = !this.showPlusMenu;
      if (this.showPlusMenu) this.showEmoji = false;
    },
    // 面额滚动：700ms ease-out 从 0 滚到 target，数字落定的瞬间钱才「到手里」。
    // reduced-motion 环境直接显示终值，不演。
    partyCountUp: function(target) {
      var self = this;
      var reduced = false;
      try { reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
      if (reduced || !(target > 0)) {
        self.partyAmount = '+' + Number(target || 0).toFixed(2);
        return;
      }
      if (self._partyRaf) { try { cancelAnimationFrame(self._partyRaf); } catch (e) {} self._partyRaf = null; }
      var t0 = null;
      var dur = 700;
      var step = function(ts) {
        if (t0 === null) t0 = ts;
        var p = Math.min(1, (ts - t0) / dur);
        var eased = 1 - Math.pow(1 - p, 3);
        self.partyAmount = '+' + (target * eased).toFixed(2);
        if (p < 1) self._partyRaf = requestAnimationFrame(step);
        else self._partyRaf = null;
      };
      self._partyRaf = requestAnimationFrame(step);
    },

    // 再转一笔（聊天内）：保留收款人重开转账表单 —— 小组拼钱、还账都是连着转的
    againTransferChat: function() {
      var prev = this.pay;
      var next = this.payReset();
      next.view = 'transfer';
      next.to = prev.to;
      next.toName = prev.toName;
      next.cross = !!prev.cross;
      next.people = prev.people || [];
      this.pay = next;
    },

    payReset: function() {
      return {
        view: '', kind: 'transfer', to: '', toName: '', amount: '', count: '5', note: '', scope: 'local',
        busy: false, pinError: '', result: null, open: null, openPhrase: '', detail: null, detailLoading: false,
        openStatus: '',
        tx: null, txLoading: false, txError: '',
        cross: false, people: this.pay && this.pay.people || [], peopleQ: '', targets: [], pkt: 'normal',
        pool: 'grant', setupPin: '', setupPassword: '',
        collectMode: 'fixed', collectTitle: '', collectAmount: '', collectTotal: '',
        collectMembers: [], collectNames: '', collectDetail: null,
        collectStep: 'detail', collectLoading: false, collectError: '', collectPickOpen: false, collectCross: null
      };
    },
    loadChatPeople: function() {
      var self = this;
      if (self.pay.people && self.pay.people.length) return Promise.resolve(self.pay.people);
      return api.get('/wallet/people', { params: { limit: 120 } }).then(function(res) {
        var d = (res && res.data && res.data.data) || {};
        var list = d.list || [];
        self.pay = Object.assign({}, self.pay, { people: list });
        return list;
      }).catch(function() { return []; });
    },
    pickChatPeer: function(p) {
      this.pay = Object.assign({}, this.pay, { to: p.user_id, toName: p.name || '', cross: !!p.remote });
    },
    clearChatPeer: function() {
      this.pay = Object.assign({}, this.pay, { to: '', toName: '', cross: false });
    },
    toggleChatTarget: function(p) {
      var arr = this.pay.targets.slice();
      var i = arr.indexOf(p.user_id);
      if (i >= 0) arr.splice(i, 1); else arr.push(p.user_id);
      this.pay = Object.assign({}, this.pay, { targets: arr });
    },
    // 拉我装备的红包封（缓存：拿到过一次就不再打接口）
    loadMyPacketSkin: function() {
      var self = this;
      if (self.myPacketSkin !== null) return;
      api.get('/wallet/cosmetics').then(function(res) {
        var d = (res.data && res.data.data) || {};
        self.myPacketSkin = String((d.equipped && d.equipped.packet_skin) || '');
      }).catch(function() { self.myPacketSkin = ''; });
    },

    // 「换封」：到钱包装扮页去挑（皮肤是钱包侧资产，装备/购买都在那里）
    goDressTab: function() {
      this.$router.push('/wallet?tab=dress').catch(function() {});
    },

    openMoneyForm: function(mode) {
      var self = this;
      self.loadChatPeople();
      if (mode === 'packet') self.loadMyPacketSkin();
      var m = /(\d{6})/.exec(String(this.currentChat || ''));
      var next = self.payReset();
      next.view = mode;
      next.kind = mode;
      next.to = m ? m[1] : '';
      self.pay = next;
      self.showPlusMenu = false;
      if (mode === 'collect') self.initChatCollect();
      // 拉一次可用余额（转账页要显示「可用 xx」，避免填完才发现不够）
      api.get('/wallet').then(function(res) {
        var d = (res.data && res.data.data) || {};
        if (d.account) {
          self.payAvailable = Number(d.account.available || 0).toFixed(2);
          self.payAvailCash = Number(d.account.available_cash || 0);
          self.payAvailGrant = Number(d.account.available_grant || 0);
        }
        if (d.pay_pin) self.payPinSet = !!d.pay_pin.set;
        if (d.limits) {
          self.payLimit = String(d.limits.transfer || 500000);
          self.payCrossLimit = String(d.limits.cross || d.limits.transfer || 200000);
          if (mode === 'packet') self.payLimit = String(d.limits.packet_total || 500000);
        }
      }).catch(function() { /* 拉不到就按默认值展示；真正提交仍由后端上限兜底 */ });
    },
    fmtMoney: function(n) {
      var v = Number(n);
      return (isFinite(v) ? v : 0).toFixed(2);
    },
    // 当前学号：auth.user 在深链直达聊天页时可能还没回填，
    // 收款/跨班付款必须拿到自己的 id（否则算不出「我这一份」），用 token 兜底。
    myUserId: function() {
      var u = this.currentUser || {};
      if (u.user_id) return String(u.user_id);
      try {
        var seg = String(localStorage.getItem('token') || '').split('.')[1] || '';
        var b64 = seg.replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4) b64 += '=';
        var payload = JSON.parse(atob(b64));
        return String(payload.user_id || '');
      } catch (e) { return ''; }
    },
    // 群聊默认群收款（群成员当付款人），私聊默认个人收款（只收对方一份）
    initChatCollect: function() {
      var self = this;
      var f = self.pay;
      var me = self.myUserId();
      if (self.currentGroup) {
        var ids = (self.currentGroupMembers || []).map(function(m) { return m.user_id; })
          .filter(function(id) { return id && id !== me; }).slice(0, 60);
        self.pay = Object.assign({}, f, {
          collectMode: 'split', collectTitle: '群收款', collectMembers: ids,
          collectNames: self.currentGroup.group_name || '群成员'
        });
        if (!ids.length) {
          self.$store.dispatch('chat/loadGroupMembers', self.currentChat).then(function() {
            var list = (self.currentGroupMembers || []).map(function(m) { return m.user_id; })
              .filter(function(id) { return id && id !== me; }).slice(0, 60);
            self.pay = Object.assign({}, self.pay, { collectMembers: list });
          }).catch(function() { /* 群成员拉不到时仍可手动改方式重试 */ });
        }
      } else if (self.currentChat === 'public') {
        // 公共聊天室 = 全班大群：默认向全班群收款（排除自己和跨班镜像），可再调整付款人
        self.pay = Object.assign({}, f, {
          collectMode: 'split', collectTitle: '班群收款', collectNames: '全班同学',
          collectPickOpen: false, collectMembers: []
        });
        var fillClass = function(list) {
          var ids = (list || []).filter(function(p) {
            return p && p.user_id && p.user_id !== me;
          }).slice(0, 60).map(function(p) { return p.user_id; });
          self.pay = Object.assign({}, self.pay, { collectMembers: ids });
        };
        fillClass(f.people || []);
        if (!(f.people || []).length) self.loadChatPeople().then(fillClass);
      } else {
        var to = f.to ? [f.to] : [];
        var peer = (self.contacts || []).filter(function(c) { return c.user_id === f.to; })[0];
        self.pay = Object.assign({}, f, {
          collectMode: 'fixed', collectTitle: '收款', collectMembers: to,
          collectNames: peer ? (peer.net_name || peer.real_name || f.to) : (f.to || '同学'),
          collectPickOpen: false
        });
      }
    },
    toggleChatCollectMember: function(uid) {
      var id = String(uid || '');
      if (!id) return;
      var arr = (this.pay.collectMembers || []).slice();
      var i = arr.indexOf(id);
      if (i >= 0) arr.splice(i, 1); else arr.push(id);
      this.pay = Object.assign({}, this.pay, { collectMembers: arr });
    },
    onChatCollectAmountInput: function(e) {
      var el = e && e.target;
      var r = readAmountInput(el ? el.value : '');
      var key = this.pay.collectMode === 'split' ? 'collectTotal' : 'collectAmount';
      var self = this;
      if (r.invalid || r.over) {
        if (el) el.value = String(self.pay[key] || '');
        self.$store.commit('toast/SHOW_TOAST', {
          message: r.invalid ? '金额只能填数字，最多两位小数' : '金额最多 7 位整数、2 位小数', type: 'error'
        });
        return;
      }
      if (el && el.value !== r.text) el.value = r.text;
      var patch = {}; patch[key] = r.text;
      self.pay = Object.assign({}, self.pay, patch);
    },
    submitCollectRequest: function() {
      var self = this;
      var f = self.pay;
      if (f.busy || !self.chatCollectReady) return;
      var limit = Number(self.payLimit) || 0;
      var chk = f.collectMode === 'split'
        ? checkAmountInput(f.collectTotal, limit * f.collectMembers.length)
        : checkAmountInput(f.collectAmount, limit);
      if (!chk.ok) {
        self.$store.commit('toast/SHOW_TOAST', { message: chk.error, type: 'error' });
        return;
      }
      self.pay = Object.assign({}, f, { busy: true });
      var groupId = '';
      if (f.collectMode === 'split' && (self.currentGroup || self.currentChat === 'public')) {
        groupId = self.currentChat;
      }
      var payload = {
        title: String(f.collectTitle || '').trim(),
        mode: f.collectMode,
        members: f.collectMembers,
        groupId: groupId,
        requestId: 'ct' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      };
      if (f.collectMode === 'split') payload.total = chk.value; else payload.per = chk.value;
      api.post('/wallet/collect', payload).then(function(res) {
        var body = (res && res.data) || {};
        if (body.code !== 200) throw new Error(body.message || '收款单发出失败');
        var d = body.data || {};
        // 和转账 / 红包同一套卡片协议，旧客户端只会看到一行说明文字
        // shares 让外班同学在**自己班**也能算出「我这一份」，无需直连发起班接口
        var shares = {};
        (d.members || []).forEach(function(m) { shares[m.user_id] = m.amount; });
        var text = '[[pay:collect]]' + JSON.stringify({
          id: d.id, title: d.title, mode: d.mode, total: d.total, per: d.per,
          count: d.member_count, group_id: d.group_id,
          creator: d.creator, shares: shares
        });
        self.sendMessage({ text: text });
        self.pay = Object.assign(self.payReset(), {
          view: 'result',
          result: {
            ok: true, title: '收款单已发出', amount: '',
            text: '已向 ' + (d.member_count || 0) + ' 位同学发出收款单，付了才算'
          }
        });
      }).catch(function(err) {
        self.$store.commit('toast/SHOW_TOAST', {
          message: (err && err.response && err.response.data && err.response.data.message) ||
            (err && err.message) || '收款单发出失败', type: 'error'
        });
        self.pay = Object.assign({}, self.pay, { busy: false });
      });
    },
    openCollectDetail: function(id, cardData) {
      var self = this;
      if (!(Number(id) > 0)) return;
      self.pay = Object.assign(self.payReset(), {
        view: 'collectDetail', collectStep: 'detail', collectLoading: true
      });
      api.get('/wallet/collect/' + Number(id)).then(function(res) {
        var body = (res && res.data) || {};
        if (body.code !== 200) throw new Error(body.message || '收款单加载失败');
        self.pay = Object.assign({}, self.pay, {
          collectLoading: false, collectDetail: body.data, collectError: ''
        });
      }).catch(function(err) {
        // 本班查不到 = 外班发的收款单：卡片自带「我这一份」，改走跨班转账付款
        var card = cardData || {};
        var me = self.myUserId();
        var mine = card.shares && typeof card.shares[me] === 'number' ? card.shares[me] : 0;
        if (card.creator && mine > 0) {
          self.pay = Object.assign(self.payReset(), {
            view: 'collectCross',
            collectCross: { id: Number(card.id) || 0, title: card.title || '收款单', creator: card.creator, amount: mine },
            pinError: ''
          });
          return;
        }
        self.pay = Object.assign({}, self.pay, {
          collectLoading: false, collectError: (err && err.message) || '收款单加载失败'
        });
      });
    },
    submitCollectCrossPay: function(pin) {
      var self = this;
      var c = self.pay.collectCross;
      if (!c || !c.creator || !(c.amount > 0) || self.pay.busy) return;
      self.pay = Object.assign({}, self.pay, { busy: true, pinError: '' });
      // 收款单号写进 request_id：收款班验签后据此自动核销，不用直连对方接口
      api.post('/wallet/transfer', {
        to: c.creator,
        amount: c.amount,
        pin: pin,
        pool: self.pay.pool || 'grant',
        request_id: 'collect:' + c.id + ':' + (self.myUserId()),
        via: 'collect-cross'
      }).then(function(res) {
        var body = (res && res.data) || {};
        if (body.code !== 200) {
          var e = new Error(body.message || '跨班付款失败');
          e.payPin = body.data && body.data.pay_pin;
          throw e;
        }
        var d = body.data || {};
        self.pay = Object.assign(self.payReset(), {
          view: 'result',
          result: {
            ok: true, title: '已跨班付款',
            amount: Number(c.amount).toFixed(2) + ' 学元',
            text: '已通过跨班转账付给 ' + (c.creator || '同学') + '；' +
              (d.status === 'paid' ? '对方班级已入账，收款单进度会自动更新。' : '对方班级稍后入账，收款单进度会自动更新。')
          }
        });
      }).catch(function(err) {
        var pp = err && err.payPin;
        var msg = (err && err.response && err.response.data && err.response.data.message) ||
          (err && err.payPin && err.payPin.error) || (err && err.message) || '跨班付款失败';
        if (pp && pp.need_setup) msg = '还没设置支付密码，请先设置';
        else if (pp && pp.locked) msg = '连续输错已锁定，请 15 分钟后再试';
        self.pay = Object.assign({}, self.pay, { busy: false, pinError: msg });
      });
    },
    submitCollectPay: function(pin) {
      var self = this;
      var d = self.pay.collectDetail;
      if (!d || !d.can_pay || self.pay.busy) return;
      self.pay = Object.assign({}, self.pay, { busy: true, pinError: '' });
      api.post('/wallet/collect/' + d.id + '/pay', {
        pin: pin, pool: self.pay.pool || 'grant'
      }).then(function(res) {
        var body = (res && res.data) || {};
        if (body.code !== 200) {
          var e = new Error(body.message || '付款失败');
          e.payPin = body.data && body.data.pay_pin;
          throw e;
        }
        var nd = body.data || {};
        self.pay = Object.assign({}, self.pay, { busy: false, collectStep: 'detail', collectDetail: nd });
        self.$store.commit('toast/SHOW_TOAST', {
          message: '已付 ' + self.fmtMoney(nd.my_amount || d.my_amount) + ' 学元', type: 'success'
        });
      }).catch(function(err) {
        var pp = err && err.payPin;
        var msg = (err && err.response && err.response.data && err.response.data.message) || (err && err.message) || '付款失败';
        if (pp && pp.need_setup) msg = '还没设置支付密码，请先设置';
        else if (pp && pp.locked) msg = '连续输错已锁定，请 15 分钟后再试';
        self.pay = Object.assign({}, self.pay, { busy: false, pinError: msg });
      });
    },
    endCollectDetail: function() {
      var self = this;
      var d = self.pay.collectDetail;
      if (!d || !d.is_creator || self.pay.busy) return;
      self.pay = Object.assign({}, self.pay, { busy: true });
      api.post('/wallet/collect/' + d.id + '/close').then(function(res) {
        var body = (res && res.data) || {};
        if (body.code !== 200) throw new Error(body.message || '结束失败');
        self.pay = Object.assign({}, self.pay, { busy: false, collectDetail: body.data });
        self.$store.commit('toast/SHOW_TOAST', { message: '已结束收款', type: 'success' });
      }).catch(function(err) {
        self.pay = Object.assign({}, self.pay, { busy: false });
        self.$store.commit('toast/SHOW_TOAST', { message: (err && err.message) || '结束失败', type: 'error' });
      });
    },
    // 金额输入：只留数字 + 最多两位小数；超限整体回退，绝不静默改数
    onPayAmountInput: function(e) {
      var el = e && e.target;
      var self = this;
      var r = readAmountInput(el ? el.value : '');
      if (r.invalid || r.over) {
        if (el) el.value = self.pay.amount || '';
        var nowTs = Date.now();
        if (!self._payAmountWarnAt || nowTs - self._payAmountWarnAt > 1500) {
          self._payAmountWarnAt = nowTs;
          self.$store.commit('toast/SHOW_TOAST', {
            message: r.invalid ? '金额只能填数字，最多两位小数' : '金额最多 7 位整数、2 位小数',
            type: 'error'
          });
        }
        return;
      }
      if (el && el.value !== r.text) el.value = r.text;
      this.pay = Object.assign({}, this.pay, { amount: r.text });
    },
    closePay: function() {
      this.pay = this.payReset();
    },
    payNext: function() {
      var self = this;
      var f = self.pay;
      var toast = function(message) {
        self.$store.commit('toast/SHOW_TOAST', { message: message, type: 'error' });
      };
      // 金额：格式先过（只允数字 + 两位小数），再按当前场景收口上限。
      // 之前只判断 >0，所以 +67677891131366785024.00 这种也能进到输密码那一步。
      var limit = f.kind === 'packet'
        ? Number(self.payLimit)
        : (f.cross ? Number(self.payCrossLimit) : Number(self.payLimit));
      var chk = checkAmountInput(f.amount, limit);
      if (!chk.ok) return toast(chk.error);
      f = Object.assign({}, f, { amount: chk.text });
      if (f.kind === 'transfer') {
        if (!f.toName) return toast('先选一位收款的同学');
      }
      if (f.kind === 'packet') {
        var sub = f.pkt || 'normal';
        if (sub === 'designated') {
          if (!f.targets.length) return toast('先选要发给哪些同学');
        } else {
          var c = parseInt(f.count, 10);
          if (!(c >= 1 && c <= 20)) return toast('红包个数要在 1–20 之间');
          if (sub === 'phrase' && !String(f.note || '').trim()) return toast('写一句口令，领红包的时候要输的');
        }
      }
      // 明确没设过支付密码：直接进设置页，别让他先输 6 位再被后端 400 打回
      if (self.payPinSet === false) {
        this.pay = Object.assign({}, f, { view: 'setup', pinError: '' });
        return;
      }
      this.pay = Object.assign({}, f, { view: 'pin', pinError: '' });
    },
    forgotPin: function() {
      // 忘记密码 / 没设置：聊天页内直接处理
      this.pay = Object.assign({}, this.pay, { view: 'setup', pinError: '', setupPin: '', setupPassword: '' });
    },
    submitPin: function(pin) {
      var self = this;
      var f = self.pay;
      if (f.busy) return;
      // 输密码时再复核一次金额：格式 + 当前场景上限（跨班/红包各有自己的口子）
      var limit = f.kind === 'packet'
        ? Number(self.payLimit)
        : (f.cross ? Number(self.payCrossLimit) : Number(self.payLimit));
      var chk = checkAmountInput(f.amount, limit);
      if (!chk.ok) {
        self.pay = Object.assign({}, f, { busy: false, pinError: chk.error });
        return;
      }
      var amount = chk.value;
      var isPacket = f.kind === 'packet';
      var count = parseInt(f.count, 10);
      self.pay = Object.assign({}, f, { busy: true, pinError: '' });

      var sub = f.pkt || 'normal';
      var url = isPacket ? '/wallet/packet' : '/wallet/transfer';
      var payload = isPacket
        ? {
            total: amount, count: count, note: f.note, pin: pin, scope: f.scope || 'local',
            kind: sub, targets: sub === 'designated' ? f.targets : [], pool: f.pool || 'grant'
          }
        : { to: f.to, amount: amount, memo: f.note, pin: pin, pool: f.pool || 'grant', request_id: 'chat' + Date.now(), via: 'chat' };

      api.post(url, payload).then(function(res) {
        var body = (res && res.data) || {};
        if (body.code !== 200) {
          var e = new Error(body.message || '支付失败');
          e.payPin = body.data && body.data.pay_pin;
          throw e;
        }
        var d = body.data || {};
        var text;
        if (isPacket) {
          text = '[[pay:packet]]' + JSON.stringify({
            id: d.id, total: d.total, count: d.count, note: f.note || '',
            kind: d.kind || sub,
            scope: d.scope || 'local',
            code: d.code || '',
            skin: d.skin || '',
            // 签发班级：跨班领取时凭它直连发送方班级（一次 RTT），
            // 不用再按卡片 origin 去盲探（那是发送方浏览器地址，别的班往往打不通）。
            server_id: d.server_id || '',
            base: (window.location && window.location.origin) || ''
          });
        } else {
          text = '[[pay:transfer]]' + JSON.stringify({
            // id 是「待收款单」编号：对方点卡片时凭它确认收款；状态要现查，
            // 因为消息文本一旦发出就不可变，已收/已退回只能靠接口反映。
            id: d.id || 0,
            amount: amount, to: f.to, to_name: d.to_name || f.to, note: f.note || ''
          });
        }
        self.sendMessage({ text: text });
        self.pay = Object.assign({}, self.pay, {
          busy: false,
          view: 'result',
          result: {
            ok: true,
            title: isPacket ? '红包已发出' : '转账已发出',
            amount: amount.toFixed(2) + ' 学元',
            // 发出的红包也能立刻查看谁领了（跨班红包同样能看本班发出的这份记录）
            packetId: isPacket ? (d.id || 0) : 0,
            text: isPacket
              ? ((d.kind === 'designated')
                  ? ('已冻结 ' + amount.toFixed(2) + ' 学元，只有选中的 ' + (d.count || count) + ' 位同学能领')
                  : (d.scope === 'cross'
                      ? ('已冻结 ' + amount.toFixed(2) + ' 学元。红包码 ' + (d.code || '') + '，外班同学在钱包「红包码 / 口令」里也能领')
                      : ('已冻结 ' + amount.toFixed(2) + ' 学元，同学在聊天里点红包就能领')))
              : (d.cross
                  ? ('已转给 ' + (f.toName || d.to_name || f.to) + '，跨班转账已实时到账')
                  : ('已冻结 ' + amount.toFixed(2) + ' 学元，等 ' + (f.toName || d.to_name || f.to) +
                      ' 在卡片上点「收款」后到账；24 小时没领会自动退回'))
          }
        });
      }).catch(function(err) {
        var pp = err && err.payPin;
        if (pp && pp.need_setup) {
          // 没设置支付密码：聊天页内直接设置（之前让用户跳钱包，找不到入口）
          self.payPinSet = false;
          self.pay = Object.assign({}, self.pay, { busy: false, view: 'setup', pinError: '' });
          return;
        }
        var msg = (err && err.message) || '支付失败';
        if (pp && pp.locked) msg = '连续输错已锁定，请 15 分钟后再试或用登录密码重设';
        else if (pp && typeof pp.remaining === 'number') msg = msg + '（还剩 ' + pp.remaining + ' 次）';
        self.pay = Object.assign({}, self.pay, { busy: false, pinError: msg });
      });
    },
    // 聊天页内设置支付密码（要登录密码验证身份）
    submitSetup: function() {
      var self = this;
      var f = self.pay;
      if (f.busy) return;
      if (!/^\d{6}$/.test(String(f.setupPin || ''))) {
        return self.pay = Object.assign({}, f, { pinError: '支付密码是 6 位数字' });
      }
      if (!String(f.setupPassword || '')) {
        return self.pay = Object.assign({}, f, { pinError: '输入登录密码验证身份' });
      }
      self.pay = Object.assign({}, f, { busy: true, pinError: '' });
      api.post('/wallet/pay-pin', { pin: f.setupPin, password: f.setupPassword }).then(function(res) {
        var body = (res && res.data) || {};
        if (body.code !== 200) throw new Error(body.message || '设置失败');
        self.payPinSet = true;
        self.pay = Object.assign({}, self.pay, {
          busy: false, view: 'pin', pinError: '', setupPin: '', setupPassword: ''
        });
        self.$store.commit('toast/SHOW_TOAST', { message: '支付密码已设置，继续操作即可', type: 'success' });
      }).catch(function(err) {
        self.pay = Object.assign({}, self.pay, {
          busy: false,
          pinError: (err && err.message) || '设置失败'
        });
      });
    },
    onPayCard: function(card) {
      var self = this;
      if (!card) return;
      // 收款单：点开看进度；付款人可直接付，发起人可结束
      if (card.kind === 'collect') {
        self.openCollectDetail((card.data || {}).id, card.data);
        return;
      }
      if (card.kind === 'transfer') {
        var d = card.data || {};
        // 新卡片带「待收款单」id：对方点开是收款确认，自己点开是状态/撤回。
        // 老卡片没有 id（即时到账时代），保持原来的「查看」信息页，不谎报可收。
        if (d.id) {
          self.pay = Object.assign(self.payReset(), {
            view: card.own ? 'txstate' : 'claim',
            txLoading: true,
            // 金额/收款人/备注一律先置空，等服务端回查覆盖：
            // 卡片文本是用户可编辑的普通消息，不能拿它当资金事实。
            tx: {
              id: Number(d.id),
              from_name: card.own ? '' : (card.senderName || '同学'),
              to_name: '',
              amount: 0,
              memo: '',
              status: 'pending'
            }
          });
          api.get('/wallet/transfer/' + d.id).then(function(res) {
            var body = (res && res.data) || {};
            if (body.code !== 200) throw new Error(body.message || '转账信息加载失败');
            self.pay = Object.assign({}, self.pay, { txLoading: false, tx: body.data, txError: '' });
          }).catch(function(err) {
            self.pay = Object.assign({}, self.pay, {
              txLoading: false,
              txError: (err && err.message) || '转账信息加载失败'
            });
          });
          return;
        }
        self.pay = Object.assign(self.payReset(), {
          view: 'result',
          result: {
            ok: true,
            title: '转账',
            // 旧卡片没有服务端记录可回查：绝不展示消息体里的金额，避免被伪造
            amount: '',
            text: '这笔转账在旧版已直接到账，金额与收款人以学元钱包明细为准'
          }
        });
        return;
      }
      // 红包：自己发的点开看领取记录，别人发的进开红包页
      var p = card.data || {};
      if (card.own) {
        return self.openPacketDetail(p.id);
      }
      self.pay = Object.assign(self.payReset(), {
        view: 'open',
        open: {
          id: p.id,
          code: p.code || '',
          base: p.base || '',
          server_id: p.server_id || '',
          scope: p.scope || 'local',
          kind: p.kind || 'normal',
          note: p.note || '',
          skin: p.skin || '',
          sender_name: card.senderName || '同学'
        }
      });
    },
    claimOpenPacket: function() {
      var self = this;
      var p = self.pay.open;
      if (!p || (!p.id && !p.code) || self.pay.busy) return;
      var phrase = String(self.pay.openPhrase || '').trim();
      if (p.kind === 'phrase' && !phrase) {
        return self.$store.commit('toast/SHOW_TOAST', { message: '先输入口令', type: 'error' });
      }
      // 点击瞬间就进入「拆」的动效（不等网络）。网络在动效背后并行，
      // 动效结束前结果一般已到（跨班直领一次 RTT ~300ms）。
      self.pay = Object.assign({}, self.pay, { busy: true, openStatus: '' });
      self._doPacketClaim(p, phrase, 2);
    },
    // 发一次领取请求。attemptsLeft>0 表示这是 pending 后的自动补领。
    _doPacketClaim: function(p, phrase, attemptsLeft) {
      var self = this;
      var req;
      if (p.code || p.base || p.server_id) {
        // 跨班红包（或带红包码）：统一走跨班入口。
        // server_id 必须带上：服务端凭它直连签发班，省掉对卡片 origin 的盲探（那是发送方浏览器地址，常打不通）。
        req = api.post('/wallet/packet/claim-code', {
          code: p.code || undefined,
          phrase: p.kind === 'phrase' ? phrase : undefined,
          packet_id: (!p.code && p.id) ? p.id : undefined,
          base: p.base || '',
          server_id: p.server_id || ''
        });
      } else {
        // 本班红包：拼手气/指定直接领；口令红包带口令
        req = api.post('/wallet/packet/' + p.id + '/claim', { phrase: phrase || undefined });
      }
      req.then(function(res) {
        var body = (res && res.data) || {};
        if (body.code !== 200) throw new Error(body.message || '领取失败');
        var d = body.data || {};
        // pending（对端暂时没响应）→ 前端自动补试：服务端幂等（同 ref 同金额），
        // 旧版只提示「正在自动重试」就完事，学生干等后台循环，红包早被抢完。
        // 补试时保持「开红包页 + 转圈」，文案改成「正在补领」，拿到结果直接进结果页 ——
        // 对学生来说只是多转两秒圈，没有「失败」感。
        if (d.pending) {
          if (attemptsLeft > 0) {
            self.pay = Object.assign({}, self.pay, {
              busy: true,
              openStatus: attemptsLeft > 1 ? '网络有点抖，正在补领…' : '最后再试一次…'
            });
            setTimeout(function() {
              if (!self.pay.busy || self.pay.view !== 'open') return;
              self._doPacketClaim(p, phrase, attemptsLeft - 1);
            }, attemptsLeft > 1 ? 1200 : 2000);
            return;
          }
          // 补试也没拿到：如实告知，别让用户反复点
          self.pay = Object.assign({}, self.pay, {
            busy: false,
            openStatus: '',
            view: 'result',
            open: null,
            result: {
              ok: true,
              title: '红包领取中',
              amount: '',
              text: '红包已在分配，班级之间网络恢复后会自动到账（不用重复点）',
              packetId: 0,
              crossClaims: null,
              party: false,
              skin: d.skin || ''
            }
          });
          return;
        }
        self._packetClaimDone(d, p);
      }).catch(function(err) {
        self.pay = Object.assign({}, self.pay, { busy: false, openStatus: '' });
        self.$store.commit('toast/SHOW_TOAST', {
          message: (err && err.message) || '领取失败',
          type: 'error'
        });
      });
    },
    _packetClaimDone: function(d, p) {
      var self = this;
      // 本班红包才有本地领取记录；跨班红包的 id 在对方班级，本地查不到。
      // 注意不能用 base 判断：发送时给本班红包也写了 base（页面 origin）。
      // 跨班领取记录也要能看：卡片带 code/server_id，查记录时回源对方班级。
      var localPid = ((p.scope || 'local') === 'local' && p.id) ? p.id : 0;
      var crossClaims = !localPid && (p.code || p.server_id)
        ? { code: p.code, server_id: p.server_id || '', packet_id: (!p.code && p.id) ? p.id : 0 }
        : null;
      // 真的抢到了（非重复领）才给金币雨；duplicate 也别庆祝
      var party = !d.duplicate && Number(d.amount || 0) > 0;
      if (localPid) self.claimedPackets = Object.assign({}, self.claimedPackets, { [localPid]: true });
      if (d.packet_id) self.claimedPackets = Object.assign({}, self.claimedPackets, { [d.packet_id]: true });
      self.partyAmount = '+0.00';
      self.pay = Object.assign({}, self.pay, {
        busy: false,
        openStatus: '',
        view: 'result',
        open: null,
        openPhrase: '',
        result: {
          ok: true,
          title: '红包',
          amount: '+' + Number(d.amount || 0).toFixed(2),
          text: d.duplicate ? '这个红包你已经领过了' : '已存入学元余额',
          packetId: localPid,
          crossClaims: crossClaims,
          party: party,
          skin: d.skin || ''
        }
      });
      if (party) self.partyCountUp(Number(d.amount || 0));
    },
    // 手气最佳：拼手气/口令红包领完之后，金额最大的人戴皇冠（并列都算）。
    // 指定红包人人等额，没有「最佳」；没领完也不揭晓，跟微信一样等领完。
    isBestClaim: function(c) {
      var d = this.pay.detail;
      if (!d || !d.claims || d.claims.length < 2) return false;
      var kind = d.kind || 'normal';
      if (kind === 'designated') return false;
      if (Number(d.remaining_count || 0) > 0) return false;
      var top = 0;
      for (var i = 0; i < d.claims.length; i++) {
        top = Math.max(top, Number(d.claims[i].amount || 0));
      }
      return Number(c.amount) >= top && top > 0;
    },
    // 收款：不需要支付密码；重复点由服务端幂等，不会重复入账
    claimChatTransfer: function() {
      var self = this;
      var t = self.pay.tx;
      if (!t || !t.id || self.pay.busy) return;
      self.pay = Object.assign({}, self.pay, { busy: true, txError: '' });
      api.post('/wallet/transfer/' + t.id + '/claim').then(function(res) {
        var body = (res && res.data) || {};
        if (body.code !== 200) throw new Error(body.message || '收款失败');
        var d = body.data || {};
        self.pay = Object.assign({}, self.pay, {
          busy: false,
          view: 'result',
          tx: null,
          result: {
            ok: true,
            title: d.duplicate ? '已经收过了' : '收款成功',
            amount: '+ ' + Number(d.amount || t.amount || 0).toFixed(2),
            text: (d.duplicate ? '这笔转账之前已经收过了 · ' : '已存入学元余额 · ') + (t.memo || '同学转账')
          }
        });
      }).catch(function(err) {
        self.pay = Object.assign({}, self.pay, { busy: false, txError: (err && err.message) || '收款失败' });
      });
    },

    // 付款人撤回：钱原路解冻
    cancelChatTransfer: function() {
      var self = this;
      var t = self.pay.tx;
      if (!t || !t.id || self.pay.busy) return;
      if (!window.confirm('撤回这笔转账？学元会立刻退回你的可用余额。')) return;
      self.pay = Object.assign({}, self.pay, { busy: true, txError: '' });
      api.post('/wallet/transfer/' + t.id + '/cancel').then(function(res) {
        var body = (res && res.data) || {};
        if (body.code !== 200) throw new Error(body.message || '撤回失败');
        self.pay = Object.assign({}, self.pay, {
          busy: false,
          tx: (body.data && body.data.order) || self.pay.tx
        });
        self.$store.commit('toast/SHOW_TOAST', { message: '已撤回，学元退回可用余额', type: 'success' });
      }).catch(function(err) {
        self.pay = Object.assign({}, self.pay, { busy: false, txError: (err && err.message) || '撤回失败' });
      });
    },

    // 卡片上的状态文案（现查接口，不看消息文本）
    txStateText: function(t) {
      if (!t) return '';
      if (t.status === 'claimed') return '已收款';
      if (t.status === 'returned') return '超时已退回';
      if (t.status === 'cancelled') return '已撤回';
      return '等待对方收款';
    },

    txExpireText: function(t) {
      var ms = Math.max(0, Number(t && t.expire_in) || 0);
      if (!ms) return '';
      var h = Math.floor(ms / 3600000);
      if (h >= 1) return h + ' 小时后自动退回';
      var m = Math.max(1, Math.floor(ms / 60000));
      return m + ' 分钟后自动退回';
    },

    txPoolText: function(t) {
      if (!t) return '';
      if (t.pool === 'grant') return '赠送学元';
      if (t.pool === 'cash') return '充值学元';
      return '充值 + 赠送学元';
    },

    openPacketDetail: function(id) {
      var self = this;
      if (!id) {
        return self.$store.commit('toast/SHOW_TOAST', { message: '这个红包没有本班领取记录', type: 'info' });
      }
      self.pay = Object.assign(self.payReset(), { view: 'detail', detailLoading: true });
      api.get('/wallet/packet/' + id + '/claims').then(function(res) {
        var body = (res && res.data) || {};
        if (body.code !== 200) throw new Error(body.message || '领取记录加载失败');
        self.pay = Object.assign({}, self.pay, { detailLoading: false, detail: body.data });
      }).catch(function(err) {
        self.pay = Object.assign({}, self.pay, { detailLoading: false });
        self.$store.commit('toast/SHOW_TOAST', {
          message: (err && err.message) || '领取记录加载失败',
          type: 'error'
        });
      });
    },
    // 结果页的「查看谁领了」：本班红包走本地接口；跨班红包（领取方视角，
    // 红包 id 在对方班级）凭卡片上的 code/server_id 回源签发班查询。
    openResultPacketDetail: function() {
      var self = this;
      var r = self.pay.result || {};
      if (r.packetId) return self.openPacketDetail(r.packetId);
      if (r.crossClaims) return self.openCrossPacketDetail(r.crossClaims);
      return self.$store.commit('toast/SHOW_TOAST', { message: '这个红包没有本班领取记录', type: 'info' });
    },
    openCrossPacketDetail: function(cross) {
      var self = this;
      if (!cross || (!cross.code && !cross.packet_id)) {
        return self.$store.commit('toast/SHOW_TOAST', { message: '这个红包没有本班领取记录', type: 'info' });
      }
      self.pay = Object.assign(self.payReset(), { view: 'detail', detailLoading: true });
      api.get('/wallet/packet/claims-cross', {
        params: {
          code: cross.code || undefined,
          packet_id: (!cross.code && cross.packet_id) ? cross.packet_id : undefined,
          server_id: cross.server_id || ''
        }
      }).then(function(res) {
        var body = (res && res.data) || {};
        if (body.code !== 200) throw new Error(body.message || '领取记录加载失败');
        self.pay = Object.assign({}, self.pay, { detailLoading: false, detail: body.data });
      }).catch(function(err) {
        self.pay = Object.assign({}, self.pay, { detailLoading: false });
        self.$store.commit('toast/SHOW_TOAST', {
          message: (err && err.message) || '领取记录加载失败',
          type: 'error'
        });
      });
    },

    sendMessage: function(options) {
      var self = this;
      var isForward = !!(options && options.forwardData);
      var fromOption = !!(options && options.text);
      var content = isForward ? JSON.stringify(options.forwardData) : (fromOption ? String(options.text) : self.inputText.trim());
      var msgType = isForward ? 'community_forward' : 'text';
      var decision = ChatX.sendDecision({ content: content, sending: self.sending });
      if (decision === 'drop') return;
      var user = self.currentUser;
      var msgId = Date.now().toString() + '_' + Math.random().toString(36).substr(2, 6);
      var msg = {
        id: msgId,
        tempId: msgId,
        type: msgType,
        content: content,
        sender_id: user ? user.user_id : '',
        sender_name: user ? user.net_name : '',
        chatId: self.currentChat,
        created_at: new Date().toISOString()
      };
      if (self.replyingTo) {
        msg.reply_to = {
          message_id: self.replyingTo.message_id,
          user_name: self.replyingTo.user_name,
          content_preview: self.replyingTo.content_preview
        };
      }
      if (self.isGroupChat(self.currentChat)) {
        if (self.mentionTargetIds.length) msg.mentions = self.mentionTargetIds.slice();
        if (self.mentionAll) msg.mention_all = true;
        self.mentionTargetIds = [];
        self.mentionAll = false;
      }
      // 入队即清空输入：连打第二句不再出现「按了发送没反应、字还留着」。
      // 失败气泡自带「重试」，不必靠输入框保留原文。
      if (!isForward && !fromOption) self.inputText = '';
      // 发出去了草稿就不该再留着（切回来会看到已经发过的内容）
      if (!isForward && !fromOption) delete self.chatDrafts[self.currentChat];
      if (self.replyingTo) self.replyingTo = null;
      self.$set(self.messageStatuses, msgId, decision === 'queue' ? 'queued' : 'sending');
      // 发送键轻轻弹一下，比「转圈」更轻，也不会打断输入节奏
      self.sendPulse = false;
      self.$nextTick(function() { self.sendPulse = true; });
      if (self._sendPulseTimer) clearTimeout(self._sendPulseTimer);
      self._sendPulseTimer = setTimeout(function() { self.sendPulse = false; }, 420);
      if (decision === 'queue') {
        // 排队消息也要立刻上屏，否则学生仍以为被吞了；
        // ADD_MESSAGE 按 tempId 去重，派发时再 commit 一次不会重复气泡。
        self.$store.commit('chat/ADD_MESSAGE', msg);
        self.sendQueue.push(msg);
        return;
      }
      self._deliverMessage(msg);
    },
    _deliverMessage: function(msg) {
      var self = this;
      var msgId = msg.tempId || msg.id;
      self.sending = true;
      self.$set(self.messageStatuses, msgId, 'sending');
      var sendAction;
      if (msg.chatId === 'public') {
        sendAction = 'chat/sendMessage';
      } else if (self.isGroupChat(msg.chatId)) {
        sendAction = 'chat/sendGroupMessage';
      } else {
        sendAction = 'chat/sendPrivateMessage';
      }
      self.$store
        .dispatch(sendAction, Object.assign({}, msg, { msg_type: msg.type }))
        .then(function(result) {
          var ok = self._applySendResult(msgId, result);
          if (!ok) return;
          self.showUnreadDivider = false;
          self.$nextTick(function() { self.scrollToBottom(); });
          self._startBotTyping(msg.chatId);
        })
        .catch(function() {
          self.$set(self.messageStatuses, msgId, 'failed');
          self.$store.commit('toast/SHOW_TOAST', { message: '消息发送失败，请重试', type: 'error' });
        })
        .finally(function() {
          self.sending = false;
          self._drainSendQueue();
        });
    },
    _drainSendQueue: function() {
      if (this.sending || !this.sendQueue.length) return;
      var next = this.sendQueue.shift();
      if (next) this._deliverMessage(next);
    },
    // 机器人不会发 user_typing：本地给一个会自己熄灭的等待气泡。
    // 生产库最热 8 个私聊会话里 6 个是 linxi_ai，这是学生最常走的路径。
    _startBotTyping: function(chatId) {
      var self = this;
      if (!self._botTyping || !ChatX.isBotChat(chatId)) return;
      self._botTyping.start(chatId);
      self.botTyping = true;
      if (self._botTypingTimer) clearTimeout(self._botTypingTimer);
      self._botTypingTimer = setTimeout(function() {
        self._botTypingTimer = null;
        if (self.currentChat === chatId) self.botTyping = self._botTyping.isActive(chatId);
      }, 21000);
    },
    _stopBotTyping: function(chatId, senderId) {
      var own = this.currentUser ? this.currentUser.user_id : '';
      if (!this._botTyping || !this._botTyping.onIncoming(chatId, senderId, own)) return;
      if (this._botTypingTimer) { clearTimeout(this._botTypingTimer); this._botTypingTimer = null; }
      if (this.currentChat === chatId) this.botTyping = false;
    },
    // 加载失败的可见出口：拉不到 ≠ 没有
    retryLoadCurrentChat: function() {
      var self = this;
      var chatId = self.currentChat;
      self.chatLoadError = '';
      var p;
      if (chatId === 'public') p = self.$store.dispatch('chat/loadMessages');
      else if (self.isGroupChat(chatId)) p = self.$store.dispatch('chat/loadGroupMessages', chatId);
      else p = self.$store.dispatch('chat/loadPrivateMessages', chatId);
      return p.then(function() {
        self.$nextTick(function() { self.scrollToBottom(); });
        self.sendMarkRead({ force: true });
      }).catch(function() {
        self.chatLoadError = '还是没加载出来，请检查网络后重试';
      });
    },
    retryContacts: function() {
      var self = this;
      self.contactsLoadError = '';
      return self.$store.dispatch('chat/loadContacts').catch(function() {
        self.contactsLoadError = '联系人没加载出来';
      });
    },
    // 只有「机器人 + 确实带 Markdown 标记」的消息才换渲染路径；
    // HTML 由内核先整体转义再插自生成标签，不给用户输入任何可乘之机。
    botHtmlFor: function(msg) {
      if (!msg || msg.recalled === 1) return '';
      if (!ChatX.isBotChat(msg.sender_id)) return '';
      if (!ChatX.needsMarkdown(msg.content)) return '';
      return ChatX.renderBotReply(msg.content);
    },
    addReaction: function(emoji) {
      var msg = this.contextMenuTarget;
      this.closeContextMenu();
      if (!msg) return;
      var id = msg.id || msg.message_id;
      // 本地乐观消息还没有数据库 id，后端 parseInt 会拒；等服务端确认再回应
      if (!/^\d+$/.test(String(id))) {
        this.$store.commit('toast/SHOW_TOAST', { message: '消息刚发出，稍等一下再回应', type: 'info' });
        return;
      }
      this.toggleReaction(msg, emoji);
    },
    // 重发失败消息：以原消息内容与类型重新走一次发送流程。
    // 只允许重试本会话内、未被服务端确认（无真实 id）且当前标记为 failed 的消息，
    // 避免重复发送已成功的消息。
    retryMessage: function(msg) {
      var self = this;
      if (!msg) return;
      var msgId = msg.id || msg.message_id;
      var status = self.messageStatuses[msg.tempId || msgId] || self.messageStatuses[msgId];
      if (status && status !== 'failed') return;
      var content = msg.content;
      if (!content) return;
      var msgType = msg.msg_type || msg.type || 'text';
      var chatId = msg.chatId || self.currentChat;

      // 置为发送中并复用现有发送逻辑（不修改输入框内容，避免干扰正在编辑的文本）
      self.$set(self.messageStatuses, msg.tempId || msgId, 'sending');
      var sendData;
      if (chatId === 'public') {
        sendData = { type: 'text', content: content, msg_type: msgType, temp_id: msg.tempId || msgId };
      } else if (self.isGroupChat(chatId)) {
        sendData = { type: 'group_message', group_id: chatId, content: content, msg_type: msgType, temp_id: msg.tempId || msgId };
      } else {
        sendData = { type: 'private_message', target_user_id: chatId, content: content, msg_type: msgType, temp_id: msg.tempId || msgId };
      }
      if (msg.reply_to) sendData.reply_to = msg.reply_to;
      var result = wsManager.send(sendData);
      self._applySendResult(msg.tempId || msgId, result);
    },
    insertEmoji: function(emoji) {
      this.inputText += emoji;
      this.showEmoji = false;
      this.$nextTick(function() {
        if (this.$refs.composerInput) this.$refs.composerInput.focus();
      });
    },
    onCloudImageSelect: function(file) {
      // 优先使用 mime_type 判断类型
      var mime = file.mime_type || '';
      var tag = 'cloud-img';
      if (mime.indexOf('video/') === 0) {
        tag = 'cloud-video';
      } else if (mime.indexOf('audio/') === 0) {
        tag = 'cloud-audio';
      } else if (mime && mime.indexOf('image/') !== 0) {
        // 既不是图片也不是音视频 → 普通附件（zip/docx/xlsx/pdf…）。
        // 旧实现一律落成 cloud-img，渲染时当图片请求 → 404 → 显示「文件已删除」。
        tag = 'cloud-file';
      } else {
        // 回退到文件名解析
        var lower = (file.name || '').toLowerCase();
        if (lower.indexOf('__video') > -1 || lower.indexOf('.mp4') > -1 || lower.indexOf('.mov') > -1 ||
            lower.indexOf('.webm') > -1 || lower.indexOf('.mkv') > -1 || lower.indexOf('.avi') > -1 || lower.indexOf('.3gp') > -1) {
          tag = 'cloud-video';
        } else if (lower.indexOf('__audio') > -1 || lower.indexOf('.mp3') > -1 || lower.indexOf('.m4a') > -1 ||
                   lower.indexOf('.aac') > -1 || lower.indexOf('.wav') > -1 || lower.indexOf('.ogg') > -1 || lower.indexOf('.opus') > -1) {
          tag = 'cloud-audio';
        } else if (mime === '' && /\.(zip|rar|7z|doc|docx|xls|xlsx|ppt|pptx|pdf|txt|apk)$/.test(lower)) {
          // mime 缺失时按常见文档后缀兜底，避免又退回 cloud-img 变成「已删除」
          tag = 'cloud-file';
        }
      }
      // 使用 hash+扩展名作为标识符（扩展名用于渲染时识别媒体类型）
      var hash = file.hash || file.name;
      var ext = '';
      var displayName = file.display_name || file.name || '';
      var dotIdx = displayName.lastIndexOf('.');
      if (dotIdx > -1) ext = displayName.substring(dotIdx);
      var identifier = hash + ext;
      this.inputText += '[' + tag + ':' + identifier + ']';
      this.showCloudPicker = false;
    },
    scrollToBottom: function() {
      var self = this;
      // 回到底部就意味着放弃「翻历史」视图：先解除锚定，窗口才会重新覆盖最新消息，
      // 否则 scrollHeight 变短、scrollTop 钳不住，看起来像滚不到底。
      self.renderWindowAnchor = -1;
      self.$nextTick(function() {
        var container = self.$refs.messageContainer;
        if (!container) return;
        container.scrollTop = container.scrollHeight;
        // 一屏都没填满的会话（刚建的群、只聊过两句的私聊）：
        // 顺手把更早的一页拉上来，别让学生对着一片空白以为消息丢了。
        if (container.scrollHeight <= container.clientHeight + 20 &&
            self.currentMessages.length > 0 && self.currentMessages.length < 30 &&
            self.hasMoreMessages) {
          self.loadOlderMessages();
        }
      });
    },
    // 点击「新消息/回到底部」：滚到底并清空待读计数
    scrollToBottomAndClear: function() {
      this.pendingNewCount = 0;
      this.showScrollToBottom = false;
      this.showUnreadDivider = false;
      this.scrollToBottom();
    },
    isNearBottom: function() {
      var container = this.$refs.messageContainer;
      if (!container) return true;
      var threshold = 150;
      var distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
      return distanceFromBottom <= threshold;
    },
    // 收到他人消息时的滚动策略（对齐 QQ）：
    //   已在底部 → 自动跟随滚动，不打扰；
    //   已上翻     → 不动视口，改为累计「新消息」计数，由浮动按钮一键回底。
    _handleIncomingScroll: function() {
      // 保留原语义（单条消息到达时判断是否贴底），但实现落到合批器上：
      // 刷屏时 N 条消息共用一次测量、一次滚动。
      this._queueScrollFlush(false);
    },
    /**
     * 消息到达滚动的合批器。
     *
     * 卡顿链路（改造前）：每条 WS 消息 → $nextTick → isNearBottom() 读
     * scrollHeight/scrollTop/clientHeight（三者都会强制同步重排）→ scrollToBottom
     * 再嵌一层 $nextTick → 再读两次 scrollHeight → 写 scrollTop。
     * 一条消息 = 2 次强制重排 + 2 层微任务。群聊刷屏 20 条/秒、或断线重连后补
     * 几十条历史时，主线程就被这些「读-写-读」的布局往返占满，表现就是整页卡住、
     * 输入框打字掉字。
     *
     * 现在所有到达路径都排进同一个 rAF：一帧内无论来多少条，只测量一次、只滚一次。
     * 自己发的消息仍然强制到底（_scrollFlushOwn），别人的消息沿用「贴底才跟随，
     * 否则只累加待读计数」的原规则。
     */
    _queueScrollFlush: function(isOwn) {
      var self = this;
      if (isOwn) self._scrollFlushOwn = true;
      self._scrollFlushCount = (self._scrollFlushCount || 0) + 1;
      if (self._scrollFlushPending) return;
      self._scrollFlushPending = true;
      var raf = (typeof window !== 'undefined' && window.requestAnimationFrame)
        ? window.requestAnimationFrame.bind(window)
        : function(fn) { return setTimeout(fn, 16); };
      raf(function() {
        self._scrollFlushPending = false;
        var count = self._scrollFlushCount || 0;
        var own = !!self._scrollFlushOwn;
        self._scrollFlushCount = 0;
        self._scrollFlushOwn = false;
        self.$nextTick(function() {
          var container = self.$refs.messageContainer;
          if (!container) return;
          var threshold = 150;
          var near = (container.scrollHeight - container.scrollTop - container.clientHeight) <= threshold;
          if (own || near) {
            self.pendingNewCount = 0;
            self.showScrollToBottom = false;
            container.scrollTop = container.scrollHeight;
            // 一屏都没填满的会话（刚建的群、只聊过两句的私聊）：
            // 顺手把更早的一页拉上来，别让学生对着一片空白以为消息丢了。
            if (container.scrollHeight <= container.clientHeight + 20 &&
                self.currentMessages.length > 0 && self.currentMessages.length < 30 &&
                self.hasMoreMessages) {
              self.loadOlderMessages();
            }
          } else {
            self.pendingNewCount = (self.pendingNewCount || 0) + count;
            self.showScrollToBottom = true;
          }
        });
      });
    },
    scrollToBottomIfNear: function() {
      var self = this;
      self.$nextTick(function() {
        var container = self.$refs.messageContainer;
        if (container) {
          var threshold = 150;
          if (container.scrollHeight - container.scrollTop - container.clientHeight < threshold) {
            container.scrollTop = container.scrollHeight;
          }
        }
      });
    },
    scrollToMessage: function(messageId) {
      var self = this;
      var container = self.$refs.messageContainer;
      if (!container) return;
      var msgs = self.filteredMessages;
      // 目标可能落在渲染窗口之外：先按 id 找到位置，必要时把窗口扩过去。
      // （旧实现靠「数组下标 = 第几个 DOM 节点」硬对，窗口化后必然错位）
      var idx = -1;
      for (var i = msgs.length - 1; i >= 0; i--) {
        var mid = msgs[i].id || msgs[i].message_id;
        if (String(mid) === String(messageId)) { idx = i; break; }
      }
      if (idx < 0) return;
      // 目标可能落在渲染窗口之外：把锚点平移到目标附近，窗口滑过去
      // （旧实现是 renderWindowSize 撑大，翻几次搜索就把 DOM 撑到几百条）
      if (idx < self.windowStart || idx >= self.windowEnd) {
        self.renderWindowAnchor = Math.min(msgs.length, idx + 11);
      }
      self.$nextTick(function() {
        var el = container.querySelector('[data-msg-id="' + messageId + '"]');
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        var bubble = el.querySelector('.chat-bubble');
        if (bubble) {
          bubble.style.transition = 'background 0.3s';
          bubble.style.boxShadow = '0 0 0 2px var(--primary-color)';
          setTimeout(function() {
            bubble.style.boxShadow = '';
          }, 1500);
        }
      });
    },
    getPrivatePreview: function(chatId) {
      var msgs = this.$store.state.chat.privateChats[chatId];
      if (msgs && msgs.length > 0) {
        var last = msgs[msgs.length - 1];
        if (last.recalled === 1) return '[消息已撤回]';
        var prefix = this.isOwnMessage(last) ? '你: ' : '';
        var content = last.content || '';
        // 消息类型字段为 type（服务端输出统一用 type；msg_type 仅是发送入参名）
        if (last.type === 'community_forward') {
          try { var fwd = JSON.parse(content); content = '[分享] ' + (fwd.title || fwd.dish_name || '帖子'); } catch (e) {}
        } else {
          content = this.formatPreviewContent(content, last.type, last.sender_id);
        }
        return prefix + content.substring(0, 20);
      }
      var contact = this.contacts.find(function(c) { return c.user_id === chatId; });
      if (contact && contact.last_message) {
        var userId = this.currentUser ? this.currentUser.user_id : '';
        var prefix = contact.last_message_sender_id === userId ? '你: ' : '';
        var content = contact.last_message || '';
        if (contact.last_message_type === 'community_forward') {
          try { var fwd = JSON.parse(content); content = '[分享] ' + (fwd.title || fwd.dish_name || '帖子'); } catch (e) {}
        } else {
          content = this.formatPreviewContent(content, contact.last_message_type, contact.last_message_sender_id);
        }
        return prefix + content.substring(0, 20);
      }
      return '暂无消息';
    },
    getGroupPreview: function(groupId) {
      var msgs = this.$store.state.chat.groupChats[groupId];
      if (msgs && msgs.length > 0) {
        var last = msgs[msgs.length - 1];
        // 消息类型字段为 type（服务端输出统一用 type；msg_type 仅是发送入参名）
        if (last.type === 'system') return last.content || '';
        if (last.recalled === 1) return '[消息已撤回]';
        var name = last.sender_name || '';
        var prefix = this.isOwnMessage(last) ? '你' : name;
        var content = last.content || '';
        if (last.type === 'community_forward') {
          try { var fwd = JSON.parse(content); content = '[分享] ' + (fwd.title || fwd.dish_name || '帖子'); } catch (e) {}
        } else {
          content = this.formatPreviewContent(content, last.type, last.sender_id);
        }
        return prefix + ': ' + content.substring(0, 15);
      }
      var group = this.groups.find(function(g) { return g.group_id === groupId; });
      if (group && group.last_message) {
        var userId = this.currentUser ? this.currentUser.user_id : '';
        var sender = group.last_message_sender || '';
        if (group.last_message_sender_id === userId) sender = '你';
        var content = group.last_message || '';
        if (group.last_message_type === 'community_forward') {
          try { var fwd = JSON.parse(content); content = '[分享] ' + (fwd.title || fwd.dish_name || '帖子'); } catch (e) {}
        } else {
          content = this.formatPreviewContent(content, group.last_message_type, group.last_message_sender_id);
        }
        return sender + ': ' + content.substring(0, 15);
      }
      return group ? (group.member_count || 0) + ' 人' : '';
    },
    formatRelativeTime: function(dateStr) {
      if (!dateStr) return '';
      var date = new Date(dateStr);
      if (isNaN(date.getTime())) return '';
      var now = new Date();
      var diff = now.getTime() - date.getTime();
      if (diff < 60000) return '刚刚';
      if (diff < 3600000) return Math.floor(diff / 60000) + '分钟前';
      var todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      var yesterdayStart = todayStart - 86400000;
      if (date.getTime() >= todayStart) return Math.floor(diff / 3600000) + '小时前';
      if (date.getTime() >= yesterdayStart) return '昨天';
      var month = (date.getMonth() + 1).toString().padStart(2, '0');
      var day = date.getDate().toString().padStart(2, '0');
      return month + '/' + day;
    },
    getContactLastTime: function(chatId) {
      var msgs = this.$store.state.chat.privateChats[chatId];
      if (msgs && msgs.length > 0) {
        var last = msgs[msgs.length - 1];
        return this.formatRelativeTime(last.created_at);
      }
      var contact = this.contacts.find(function(c) { return c.user_id === chatId; });
      if (contact && contact.last_message_at) {
        return this.formatRelativeTime(contact.last_message_at);
      }
      return '';
    },
    getGroupLastTime: function(groupId) {
      var msgs = this.$store.state.chat.groupChats[groupId];
      if (msgs && msgs.length > 0) {
        var last = msgs[msgs.length - 1];
        if (last.created_at) return this.formatRelativeTime(last.created_at);
      }
      var group = this.groups.find(function(g) { return g.group_id === groupId; });
      if (group && group.last_message_at) {
        return this.formatRelativeTime(group.last_message_at);
      }
      return '';
    },
    isGroupOwner: function(group) {
      var user = this.currentUser;
      return user && group && group.creator_id === user.user_id;
    },
    isUserOnline: function(userId) {
      var local = this.onlineUsers.some(function(u) { return u.user_id === userId; });
      if (local) return true;
      return this.remoteOnlineUsers.some(function(u) { return u.user_id === userId; });
    },
    isRemoteUser: function(userId) {
      // 优先检查联系人列表中的 remote 标记
      var contact = this.contacts.find(function(c) { return c.user_id === userId; });
      if (contact && contact.remote) return true;
      // 也检查远程在线用户列表
      return this.remoteOnlineUsers.some(function(u) { return u.user_id === userId; });
    },
    getGroupColor: function(groupId) {
      return hashColor(groupId);
    },
    isDndChat: function(chatId) {
      return this.$store.getters['chat/isDnd'](chatId);
    },
    isPinnedChat: function(chatId) {
      return this.$store.getters['chat/isPinned'](chatId);
    },
    openSettings: function() {
      if (this.currentChat === 'public') {
        this.showPublicSettings = true;
      } else if (this.isGroupChat(this.currentChat)) {
        this.openGroupSettings();
      } else {
        this.showPrivateSettings = true;
      }
    },
    // 群资料 / 入群申请 / 群昵称 / 公告回执：打开设置时一次性拉取
    loadGroupExtras: function(groupId) {
      var self = this;
      self.$store.dispatch('chat/loadGroupProfile', groupId);
      self.$store.dispatch('chat/loadGroupNicknames', groupId).then(function(data) {
        self.groupNicknames = data.members || {};
        if (groupId === self.currentChat) self.groupNicknameText = data.nickname || '';
      });
      self.$store.dispatch('chat/loadAnnouncementReaders', groupId).then(function(data) {
        self.announcementReaders = data || { total: 0, acknowledged: [], unacknowledged: [] };
      });
      if (self.isGroupManagerOfCurrent) {
        self.$store.dispatch('chat/loadJoinRequests', groupId).then(function(list) {
          self.joinRequests = list || [];
        });
      }
    },
    displayMemberName: function(member) {
      if (!member) return '';
      // 真实姓名只用于搜索匹配，界面仍显示昵称（用户明确要求不展示）
      var nick = this.groupNicknames[member.user_id];
      return nick || member.group_nickname || member.net_name || member.real_name || member.user_id;
    },
    isGroupAdminMember: function(member) {
      if (!member || !this.currentGroup) return false;
      if (member.is_admin) return true;
      return (this.currentGroup.admins || []).some(function(a) { return a.user_id === member.user_id; });
    },
    startEditDescription: function() {
      this.descriptionText = this.currentGroup ? (this.currentGroup.description || '') : '';
      this.editingDescription = true;
    },
    saveDescription: function() {
      var text = String(this.descriptionText || '').trim().substring(0, 200);
      this.$store.dispatch('chat/updateGroupDescription', { groupId: this.currentChat, description: text });
      this.editingDescription = false;
      this.$store.commit('toast/SHOW_TOAST', { message: '群简介已更新', type: 'success' });
    },
    saveGroupNickname: function() {
      var nick = String(this.groupNicknameText || '').trim().substring(0, 20);
      var self = this;
      self.$store.dispatch('chat/setGroupNickname', { groupId: this.currentChat, nickname: nick }).then(function() {
        var myId = self.currentUser ? self.currentUser.user_id : '';
        if (myId) self.$set(self.groupNicknames, myId, nick);
        self.$store.commit('toast/SHOW_TOAST', { message: '群昵称已保存', type: 'success' });
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '群昵称保存失败', type: 'error' });
      });
    },
    saveJoinPolicy: function(policy) {
      this.$store.dispatch('chat/setJoinPolicy', { groupId: this.currentChat, policy: policy });
      this.$store.commit('toast/SHOW_TOAST', {
        message: policy === 'approval' ? '已开启入群审批' : '已改为自动通过', type: 'success'
      });
    },
    saveMuteAll: function(enabled) {
      this.$store.dispatch('chat/setMuteAll', { groupId: this.currentChat, enabled: enabled });
      this.$store.commit('toast/SHOW_TOAST', { message: enabled ? '已开启全员禁言' : '已解除全员禁言', type: 'success' });
    },
    toggleGroupAdmin: function(member) {
      var self = this;
      var enabled = !self.isGroupAdminMember(member);
      self.$store.dispatch('chat/setGroupAdmin', {
        groupId: self.currentChat, userId: member.user_id, enabled: enabled
      });
      self.$store.commit('toast/SHOW_TOAST', {
        message: enabled ? '已设为管理员' : '已撤销管理员', type: 'success'
      });
    },
    handleJoinRequest: function(request, approve) {
      this.$store.dispatch('chat/handleJoinRequest', {
        groupId: this.currentChat, requestId: request.id, approve: approve
      });
    },
    copyInviteLink: function() {
      var gid = this.currentChat;
      if (!this.isGroupChat(gid)) return;
      var link = window.location.origin + window.location.pathname + '?join=' + encodeURIComponent(gid);
      var self = this;
      var input = document.createElement('textarea');
      input.value = link;
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(input);
      self.$store.commit('toast/SHOW_TOAST', { message: '邀请链接已复制', type: 'success' });
    },
    confirmJoinGroup: function() {
      var gid = this.joinGroupPromptId;
      this.showJoinGroupPrompt = false;
      if (!gid) return;
      this.$store.dispatch('chat/requestJoinGroup', gid);
      this.$router.push('/chat?chat=' + encodeURIComponent(gid));
    },
    openMentionPicker: function() {
      this.mentionSearch = '';
      this.mentionActiveIndex = 0;
      this.showMentionPicker = true;
      this.$nextTick(function() {
        var el = this.$refs.mentionSearchInput;
        if (el && el.focus) el.focus();
      }.bind(this));
    },
    moveMentionSelection: function(delta) {
      var total = this.mentionOptions.length;
      if (!total) return;
      this.mentionActiveIndex = (this.mentionActiveIndex + delta + total) % total;
      this.$nextTick(function() {
        var list = this.$refs.mentionList;
        var el = list && list.children[this.mentionActiveIndex];
        if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
      }.bind(this));
    },
    pickMentionAtActive: function() {
      var opt = this.mentionOptions[this.mentionActiveIndex];
      if (opt) this.insertMention(opt.id);
    },
    // 候选列表打开时 Enter 选人；否则保持原来的发送行为。
    // ⚠️ 必须把事件透传给 onEnterKey(e)：它要读 e.shiftKey 判断换行。
    // 旧写法漏传 e，任何一次回车都会抛 TypeError: Cannot read properties of
    // undefined (reading 'shiftKey')，输入框看着没反应、控制台一片红。
    onMentionEnter: function(e) {
      if (this.showMentionPicker) { this.pickMentionAtActive(); return; }
      this.onEnterKey(e);
    },
    insertMention: function(userId) {
      var self = this;
      var label = '@全体成员';
      if (userId === 'all') {
        self.mentionAll = true;
      } else {
        var m = self.mentionMembers.find(function(x) { return x.user_id === userId; });
        label = '@' + (m ? self.displayMemberName(m) : userId);
        if (self.mentionTargetIds.indexOf(userId) === -1) self.mentionTargetIds.push(userId);
      }
      var el = self.$refs.composerInput;
      var start = el ? el.selectionStart : self.inputText.length;
      var end = el ? el.selectionEnd : self.inputText.length;
      var before = self.inputText.substring(0, start);
      var after = self.inputText.substring(end);
      // 输入 @ 触发选择器的那个 @ 已经在文本里，插入姓名前要替换掉，否则会变成「@@张三」
      before = before.replace(/@\s*$/, '');
      if (before && !/\s$/.test(before)) before += ' ';
      self.inputText = before + label + ' ' + after;
      self.showMentionPicker = false;
      self.$nextTick(function() {
        if (el) {
          el.focus();
          var pos = (before + label + ' ').length;
          el.setSelectionRange(pos, pos);
        }
      });
    },
    openGroupSettings: function() {
      this.settingsMembersExpanded = false;
      this.memberSearch = '';
      this.showAllAnnouncements = false;
      this.showGroupSettings = true;
      this.$store.dispatch('chat/loadGroupMembers', this.currentChat);
      this.$store.dispatch('chat/loadGroupAnnouncements', this.currentChat);
      this.loadGroupExtras(this.currentChat);
      if (this.announcementUnread[this.currentChat]) {
        this.$set(this.announcementUnread, this.currentChat, false);
      }
    },
    closeGroupSettings: function() {
      this.showGroupSettings = false;
      this.announcementEditor.mode = '';
      this.editingGroupName = false;
    },
    openInviteModal: function() {
      this.inviteGroupId = this.currentChat;
      this.inviteUserIds = [];
      this.inviteSearch = '';
      this.inviteSearchResults = [];
      this.showInviteModal = true;
    },
    // 按真实姓名 / 学号 / 昵称搜索用户（建群与邀请共用，250ms 防抖）
    onUserSearchInput: function(scope) {
      var self = this;
      var key = scope === 'invite' ? 'inviteSearch' : 'createGroupSearch';
      if (self.userSearchTimer[scope]) {
        clearTimeout(self.userSearchTimer[scope]);
        self.userSearchTimer[scope] = null;
      }
      var kw = (self[key] || '').trim();
      if (!kw) {
        self.userSearchLoading[scope] = false;
        if (scope === 'invite') self.inviteSearchResults = [];
        else self.createGroupSearchResults = [];
        return;
      }
      self.userSearchLoading[scope] = true;
      self.userSearchTimer[scope] = setTimeout(function() {
        api.get('/chat/users/search', { params: { keyword: kw } }).then(function(response) {
          var users = (response.data && response.data.data && response.data.data.users) || [];
          if (scope === 'invite') self.inviteSearchResults = users;
          else self.createGroupSearchResults = users;
          self.userSearchLoading[scope] = false;
        }).catch(function() {
          self.userSearchLoading[scope] = false;
          self.$store.commit('toast/SHOW_TOAST', { message: '用户搜索失败，请稍后重试', type: 'error' });
        });
      }, 250);
    },
    inviteSelectedUsers: function() {
      var self = this;
      for (var i = 0; i < self.inviteUserIds.length; i++) {
        self.$store.dispatch('chat/inviteToGroup', {
          groupId: self.inviteGroupId,
          userId: self.inviteUserIds[i]
        });
      }
      self.showInviteModal = false;
      self.inviteUserIds = [];
      self.inviteSearch = '';
      self.$store.commit('toast/SHOW_TOAST', { message: '邀请已发送', type: 'success' });
    },
    openTransferModal: function() {
      this.transferGroupId = this.currentChat;
      this.showTransferModal = true;
    },
    confirmTransfer: function(userId) {
      var self = this;
      self.confirmDialog = {
        title: '转让群聊',
        message: '确定要将群聊转让给该成员吗？转让后你将成为普通成员。',
        onConfirm: function() {
          self.$store.dispatch('chat/leaveGroup', {
            groupId: self.transferGroupId,
            newOwnerId: userId
          });
          self.showTransferModal = false;
          self.showGroupSettings = false;
          self.$store.commit('toast/SHOW_TOAST', { message: '群聊已转让', type: 'success' });
        }
      };
    },
    dissolveGroup: function() {
      var self = this;
      var groupId = self.currentChat;
      self.confirmDialog = {
        title: '解散群聊',
        message: '确定要解散该群聊吗？此操作不可撤销。',
        onConfirm: function() {
          self.$store.dispatch('chat/dissolveGroup', groupId);
          self.showGroupSettings = false;
          self.activeTab = 'public';
          self.currentChat = 'public';
          self.$store.commit('chat/SET_CURRENT_CHAT', 'public');
        }
      };
    },
    leaveGroup: function() {
      var self = this;
      var groupId = self.currentChat;
      self.confirmDialog = {
        title: '退出群聊',
        message: '确定要退出该群聊吗？',
        onConfirm: function() {
          self.$store.dispatch('chat/leaveGroup', { groupId: groupId });
          self.showGroupSettings = false;
          self.activeTab = 'public';
          self.currentChat = 'public';
          self.$store.commit('chat/SET_CURRENT_CHAT', 'public');
        }
      };
    },
    onConfirmDialog: function() {
      if (this.confirmDialog && this.confirmDialog.onConfirm) {
        this.confirmDialog.onConfirm();
      }
      this.confirmDialog = null;
    },
    toggleDnd: function(chatId, enabled) {
      this.$store.commit('chat/TOGGLE_DND', { chatId: chatId, enabled: enabled });
    },
    togglePin: function(chatId) {
      this.$store.commit('chat/TOGGLE_PIN', chatId);
    },
    clearPrivateChatHistory: function() {
      var self = this;
      var contactName = self.getContactDisplayName(self.currentPrivateContact);
      self.confirmDialog = {
        title: '清除聊天记录',
        message: '确定要清除与 ' + contactName + ' 的所有聊天记录吗？此操作不可撤销。',
        onConfirm: function() {
          api.delete('/chat/messages/private/' + self.currentChat).then(function(response) {
            var data = response.data;
            var count = (data && data.message) ? (data.message.match(/\d+/) || ['0'])[0] : '';
            self.$store.commit('toast/SHOW_TOAST', { message: '聊天记录已清除' + (count ? '（共 ' + count + ' 条）' : ''), type: 'success' });
            // Clear local store
            self.$store.commit('chat/SET_PRIVATE_MESSAGES', { chatId: self.currentChat, messages: [] });
            self.showPrivateSettings = false;
          }).catch(function() {
            self.$store.commit('toast/SHOW_TOAST', { message: '清除失败，请重试', type: 'error' });
          });
        }
      };
    },
    kickMember: function(member) {
      var self = this;
      var memberName = member.net_name || member.real_name || member.user_id;
      self.confirmDialog = {
        title: '移出成员',
        message: '确定要将 ' + memberName + ' 移出群聊吗？',
        onConfirm: function() {
          self.$store.dispatch('chat/kickMember', {
            groupId: self.currentChat,
            targetUserId: member.user_id
          });
          self.$store.commit('toast/SHOW_TOAST', { message: '已移出成员', type: 'success' });
        }
      };
    },
    startEditGroupName: function() {
      if (!this.isGroupOwnerOfCurrent) return;
      if (this.currentGroup && this.currentGroup.is_class_group) return;
      this.editingGroupName = true;
      this.editingGroupNameText = this.currentGroup ? this.currentGroup.group_name : '';
      var self = this;
      self.$nextTick(function() {
        if (self.$refs.groupNameInput) {
          self.$refs.groupNameInput.focus();
        }
      });
    },
    saveGroupName: function() {
      var self = this;
      var newName = self.editingGroupNameText.trim();
      if (!newName) {
        self.$store.commit('toast/SHOW_TOAST', { message: '群名不能为空', type: 'error' });
        return;
      }
      if (newName.length > 30) {
        self.$store.commit('toast/SHOW_TOAST', { message: '群名不能超过30个字符', type: 'error' });
        return;
      }
      self.$store.dispatch('chat/renameGroup', {
        groupId: self.currentChat,
        newName: newName
      });
      self.editingGroupName = false;
      self.$store.commit('toast/SHOW_TOAST', { message: '群名已更新', type: 'success' });
    },
    formatAnnouncementTime: function(iso) {
      if (!iso) return '';
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      var pad = function(n) { return String(n).padStart(2, '0'); };
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
        ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    },
    createAnnouncement: function() {
      this.announcementEditor = { mode: 'create', id: null, text: '' };
    },
    editAnnouncement: function(ann) {
      this.announcementEditor = { mode: 'edit', id: ann.id, text: ann.content || '' };
    },
    cancelAnnouncementEditor: function() {
      this.announcementEditor = { mode: '', id: null, text: '' };
    },
    saveAnnouncement: function() {
      var self = this;
      var editor = self.announcementEditor;
      var text = String(editor.text || '').trim();
      if (!text) return;
      if (text.length > 1000) {
        self.$store.commit('toast/SHOW_TOAST', { message: '公告最多1000字', type: 'error' });
        return;
      }
      var groupId = self.currentChat;
      if (editor.mode === 'edit') {
        self.$store.dispatch('chat/updateGroupAnnouncement', {
          groupId: groupId, announcementId: editor.id, content: text
        });
      } else {
        self.$store.dispatch('chat/createGroupAnnouncement', { groupId: groupId, content: text });
      }
      self.announcementEditor = { mode: '', id: null, text: '' };
      self.$store.commit('toast/SHOW_TOAST', {
        message: editor.mode === 'edit' ? '公告已更新' : '公告已发布', type: 'success'
      });
    },
    deleteAnnouncement: function(ann) {
      var self = this;
      self.confirmDialog = {
        title: '删除公告',
        message: '确定要删除这条公告吗？删除后群成员将无法再看到。',
        onConfirm: function() {
          self.$store.dispatch('chat/deleteGroupAnnouncement', {
            groupId: self.currentChat, announcementId: ann.id
          });
          self.$store.commit('toast/SHOW_TOAST', { message: '公告已删除', type: 'success' });
        }
      };
    },
    checkAndShowAnnouncement: function(groupId) {
      var self = this;
      var group = self.groups.find(function(g) { return g.group_id === groupId; });
      if (!group) return;
      // 多条公告时只弹最新一条（与 QQ 一致），历史公告在聊天信息面板里回看
      var latest = (group.announcements && group.announcements[0]) || null;
      var content = latest ? latest.content : group.announcement;
      var latestAt = latest ? (latest.created_at || null) : group.announcement_at;
      if (!content || !latestAt) return;

      // 先检查 localStorage 本地缓存，避免频繁请求后端
      var storageKey = 'classintra_announcement_ack_' + groupId;
      var lastAck = localStorage.getItem(storageKey);
      var announcementAt = String(latestAt);
      var annTime = new Date(announcementAt).getTime();
      if (lastAck && !isNaN(annTime)) {
        var ackNum = Number(lastAck);
        if (!isNaN(ackNum) && annTime <= ackNum) return;
      }

      // 调用后端 API 获取确认状态
      api.get('/chat/groups/' + groupId + '/announcement-status').then(function(response) {
        var data = response.data && response.data.data;
        if (data && data.acknowledged_at) {
          var ackTime = new Date(data.acknowledged_at).getTime();
          var annTimeInner = new Date(announcementAt).getTime();
          // 更新本地缓存
          if (!isNaN(ackTime)) {
            localStorage.setItem(storageKey, String(ackTime));
          }
          // 如果已确认且确认时间 >= 公告时间，则不再弹窗
          if (!isNaN(ackTime) && !isNaN(annTimeInner) && annTimeInner <= ackTime) return;
        }
        // 未确认或确认时间早于公告时间，显示弹窗
        self.announcementPopupContent = content;
        self.announcementPopupMeta = latest ? ((latest.author_name || '') + ' · ' + self.formatAnnouncementTime(latest.created_at)) : '';
        self.announcementPopupGroupId = groupId;
        self.showAnnouncementPopup = true;
      }).catch(function() {
        // API 调用失败时，回退到 localStorage 逻辑
        if (lastAck) {
          var ackNum = Number(lastAck);
          if (!isNaN(ackNum) && !isNaN(annTime) && annTime <= ackNum) return;
          if (announcementAt === lastAck) return;
          var ackTime = new Date(lastAck).getTime();
          if (!isNaN(ackTime) && !isNaN(annTime) && annTime <= ackTime) return;
        }
        self.announcementPopupContent = content;
        self.announcementPopupMeta = latest ? ((latest.author_name || '') + ' · ' + self.formatAnnouncementTime(latest.created_at)) : '';
        self.announcementPopupGroupId = groupId;
        self.showAnnouncementPopup = true;
      });
    },
    acknowledgeAnnouncement: function() {
      var self = this;
      var groupId = self.announcementPopupGroupId;
      var group = self.groups.find(function(g) { return g.group_id === groupId; });

      // 先关闭弹窗，提升用户体验
      self.showAnnouncementPopup = false;
      self.announcementPopupContent = '';
      self.announcementPopupGroupId = '';

      if (!groupId) return;

      // 调用后端 API 保存确认状态
      api.post('/chat/groups/' + groupId + '/acknowledge-announcement').then(function(response) {
        // 同步更新 localStorage 本地缓存
        var storageKey = 'classintra_announcement_ack_' + groupId;
        var data = response.data && response.data.data;
        if (data && data.acknowledged_at) {
          var ackTime = new Date(data.acknowledged_at).getTime();
          if (!isNaN(ackTime)) {
            localStorage.setItem(storageKey, String(ackTime));
          }
        } else if (group && group.announcement_at) {
          var annTime = new Date(group.announcement_at).getTime();
          if (!isNaN(annTime)) {
            localStorage.setItem(storageKey, String(annTime));
          } else {
            localStorage.setItem(storageKey, String(group.announcement_at));
          }
        }
      }).catch(function() {
        // API 调用失败时，回退到 localStorage
        var storageKey = 'classintra_announcement_ack_' + groupId;
        if (group && group.announcement_at) {
          var annTime = new Date(group.announcement_at).getTime();
          if (!isNaN(annTime)) {
            localStorage.setItem(storageKey, String(annTime));
          } else {
            localStorage.setItem(storageKey, String(group.announcement_at));
          }
        }
      });
    },
    createGroup: function() {
      var self = this;
      if (!self.newGroupName.trim() || self.newGroupMembers.length === 0) return;
      self.$store
        .dispatch('chat/createGroup', { group_name: self.newGroupName.trim(), member_ids: self.newGroupMembers })
        .then(function(response) {
          self.showCreateGroup = false;
          self.newGroupName = '';
          self.newGroupMembers = [];
          self.createGroupSearch = '';
          self.$store.commit('toast/SHOW_TOAST', { message: '群组创建成功', type: 'success' });
          self.$store.dispatch('chat/loadGroups').then(function() {
            var data = response.data && response.data.data;
            if (data && data.group_id) {
              self.activeTab = 'group';
              self.selectChat(data.group_id);
            }
          });
        })
        .catch(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '群组创建失败', type: 'error' });
        });
    },
    closeCreateGroup: function() {
      this.showCreateGroup = false;
      this.newGroupName = '';
      this.newGroupMembers = [];
      this.createGroupSearch = '';
    },
    playNotificationSound: function() {
      try {
        if (!this._audioCtx) {
          this._audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
        var audioCtx = this._audioCtx;
        if (audioCtx.state === 'suspended') {
          audioCtx.resume();
        }
        var oscillator = audioCtx.createOscillator();
        var gainNode = audioCtx.createGain();
        oscillator.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(880, audioCtx.currentTime);
        oscillator.frequency.setValueAtTime(660, audioCtx.currentTime + 0.08);
        gainNode.gain.setValueAtTime(0.08, audioCtx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.2);
        oscillator.start(audioCtx.currentTime);
        oscillator.stop(audioCtx.currentTime + 0.2);
      } catch (e) {
        // ignore audio errors
      }
    },
    // 红包专属提示音：上行三连音（880→1175→1568）+ 短促重复，和普通消息的两声下滑
    // 截然不同。学生不用看屏幕就能分辨「这是红包」，这是抢红包最关键的一环。
    playPacketSound: function() {
      var self = this;
      try {
        if (!self._audioCtx) {
          self._audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
        var ctx = self._audioCtx;
        if (ctx.state === 'suspended') { ctx.resume(); }
        // 三段上行音 + 尾部双响，总共约 0.5s，明亮且不刺耳
        var notes = [
          { f: 880, t: 0, d: 0.10 },
          { f: 1174.7, t: 0.11, d: 0.10 },
          { f: 1568, t: 0.22, d: 0.14 },
          { f: 1568, t: 0.40, d: 0.10 }
        ];
        for (var i = 0; i < notes.length; i++) {
          var n = notes[i];
          var osc = ctx.createOscillator();
          var gain = ctx.createGain();
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.type = 'triangle';
          var start = ctx.currentTime + n.t;
          osc.frequency.setValueAtTime(n.f, start);
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.16, start + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + n.d);
          osc.start(start);
          osc.stop(start + n.d + 0.02);
        }
        // 手机振动（支持的设备）：口袋里也能感知
        if (navigator.vibrate) {
          try { navigator.vibrate([0, 60, 40, 60]); } catch (e2) {}
        }
      } catch (e) { /* ignore */ }
    },
    // 从消息内容判断是不是红包卡片（与 ChatBubble 的 payCard 解析保持同一约定）
    packetInfoOf: function(content) {
      var c = String(content || '');
      if (c.indexOf('[[pay:packet]]') !== 0) return null;
      try {
        var d = JSON.parse(c.slice('[[pay:packet]]'.length));
        return (d && typeof d === 'object') ? d : null;
      } catch (e) { return null; }
    },
    // 红包来了：金光横幅 + 专属音效。点横幅直接跳到那个会话。
    // 只对「别人发的、还没领过的」红包触发，自己发的不打扰。
    showPacketAlert: function(data, chatId) {
      var self = this;
      var p = self.packetInfoOf(data && data.content);
      if (!p) return false;
      var me = self.currentUser ? self.currentUser.user_id : '';
      if (String(data.sender_id || '') === String(me)) return false;
      if (self.claimedPackets[p.id]) return false;
      // 当前就在这个会话、且窗口在前台 → 有卡片高亮就够了，不必再叠横幅
      var sameChat = self.currentChat === chatId;
      var focused = (typeof document !== 'undefined') && !document.hidden;
      self.playPacketSound();
      if (sameChat && focused) return true;
      var who = data.sender_name || '同学';
      var what = p.kind === 'phrase' ? '口令红包' : (p.kind === 'designated' ? '专属红包' : (p.scope === 'cross' ? '跨班红包' : '红包'));
      self.packetAlert = {
        show: true,
        text: who + ' 发了一个' + what + '（' + (p.count || 1) + ' 个）',
        chatId: chatId,
        timer: null
      };
      if (self.packetAlert.timer) clearTimeout(self.packetAlert.timer);
      self.packetAlert.timer = setTimeout(function() {
        self.packetAlert = { show: false, text: '', chatId: '', timer: null };
      }, 6000);
      return true;
    },
    // 点横幅 → 跳到红包所在会话
    goToPacketAlert: function() {
      var self = this;
      var chatId = self.packetAlert.chatId;
      if (self.packetAlert.timer) clearTimeout(self.packetAlert.timer);
      self.packetAlert = { show: false, text: '', chatId: '', timer: null };
      if (!chatId) return;
      if (chatId === 'public') { self.selectChat('public'); return; }
      // 群 or 私聊：交给 selectChat 判断（它内部会处理两类）
      self.selectChat(chatId);
      self.$nextTick(function() { self.scrollToBottom(); });
    },
    dismissPacketAlert: function() {
      if (this.packetAlert.timer) clearTimeout(this.packetAlert.timer);
      this.packetAlert = { show: false, text: '', chatId: '', timer: null };
    },
    getMessageStatus: function(msg) {
      var msgId = msg.id || msg.message_id;
      // 临时消息：优先匹配本地发送状态（tempId 为状态键）
      if (msg.tempId && this.messageStatuses[msg.tempId]) {
        return this.messageStatuses[msg.tempId];
      }
      if (this.messageStatuses[msgId]) {
        return this.messageStatuses[msgId];
      }
      // 未在本地记录状态，但仍是临时消息 → 视为发送中（尚未收到服务端确认）
      if (msg.tempId && !msg._serverId) {
        return 'sending';
      }
      return 'sent';
    },
    shouldShowDateSeparator: function(index) {
      if (index === 0) return true;
      var msgs = this.filteredMessages;
      var prev = msgs[index - 1];
      var curr = msgs[index];
      if (!prev || !curr) return false;
      var prevDate = this.getMessageDate(prev);
      var currDate = this.getMessageDate(curr);
      return prevDate !== currDate;
    },
    getDateLabel: function(index) {
      var msgs = this.filteredMessages;
      var msg = msgs[index];
      if (!msg) return '';
      var date = new Date(msg.created_at);
      var now = new Date();
      var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      var yesterday = new Date(today.getTime() - 86400000);
      var dateDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      if (dateDay.getTime() === today.getTime()) return '今天';
      if (dateDay.getTime() === yesterday.getTime()) return '昨天';
      var month = (date.getMonth() + 1).toString().padStart(2, '0');
      var day = date.getDate().toString().padStart(2, '0');
      return month + '月' + day + '日';
    },
    getMessageDate: function(msg) {
      if (!msg || !msg.created_at) return '';
      var d = new Date(msg.created_at);
      return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    },
    // 日期比较键（纯数值，避免每条消息拼字符串再比较）
    _dayKeyOf: function(createdAt) {
      if (!createdAt) return NaN;
      var d = new Date(createdAt);
      if (isNaN(d.getTime())) return NaN;
      return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    },
    _dateLabelOf: function(ts, todayKey, yestKey) {
      if (!isFinite(ts)) return '';
      var d = new Date(ts);
      var key = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
      if (key === todayKey) return '今天';
      if (key === yestKey) return '昨天';
      var month = (d.getMonth() + 1).toString().padStart(2, '0');
      var day = d.getDate().toString().padStart(2, '0');
      return month + '月' + day + '日';
    },
    // 往上翻：先把「已加载但没渲染」的历史放出来，视觉位置保持不动。
    // 只有窗口已经覆盖全部已加载消息时，才值得去打扰服务器。
    /**
     * 把渲染窗口往「更早」方向平移 step 条 —— 注意是平移，不是加长。
     *
     * 旧实现是 renderWindowSize += 60：窗口只增不减，翻 20 次就有 1280 条气泡
     * 同时挂在 DOM 上。实测（4x CPU 节流，2000 条数据）：窗口 80 条重渲染 210ms、
     * 300 条 1.1s、800 条 2.4s、1500 条 3.6s —— 这就是「公共聊天室翻历史越翻越卡」
     * 的全部原因。改成平移锚点后窗口条数恒定，DOM 规模不再随翻页增长。
     *
     * 返回 false = 已加载的最早一条都已显示，调用方据此决定要不要发网络请求。
     */
    growRenderWindow: function(step) {
      var start = this.windowStart;
      if (start <= 0) return false;
      var add = step && step > 0 ? step : 15;
      // 连续上滑时别每帧都平移：两次平移之间至少间隔 90ms
      var now = Date.now();
      if (this._lastGrowAt && now - this._lastGrowAt < 90) return true;
      this._lastGrowAt = now;
      var move = Math.min(add, start);
      var container = this.$refs.messageContainer;
      var prevHeight = container ? container.scrollHeight : 0;
      var prevTop = container ? container.scrollTop : 0;
      // 先把「贴底」状态固化成当前末端，再整体往更早方向挪 move 条
      this.renderWindowAnchor = this.windowEnd - move;
      var self = this;
      this.$nextTick(function() {
        if (!container) return;
        // 顶部移出、底部移入，高度差补给 scrollTop，视线不跳。
        // 保底 100px：补偿后若贴着 0，滚动事件会立刻再次触发平移 —— 一次上滑
        // 就直接翻到「已加载的最早一条」，看起来像跳转而不是滚动。
        container.scrollTop = Math.max(100, ChatX.scrollAnchor(prevHeight, container.scrollHeight, prevTop));
      });
      return true;
    },
    // 连发消息分组：同一发送者 5 分钟内、无撤回、无日期分隔 → 归入同组
    isGroupedWithPrev: function(index) {
      var list = this.filteredMessages;
      if (index <= 0) return false;
      var prev = list[index - 1];
      var cur = list[index];
      if (!prev || !cur || prev.recalled === 1 || cur.recalled === 1) return false;
      if ((prev.sender_id || prev.user_id || '') !== (cur.sender_id || cur.user_id || '')) return false;
      if (this.shouldShowDateSeparator(index)) return false;
      var pt = new Date(prev.created_at).getTime();
      var ct = new Date(cur.created_at).getTime();
      if (isNaN(pt) || isNaN(ct)) return false;
      return (ct - pt) <= 5 * 60 * 1000;
    },
    shouldShowTimestamp: function(index) {
      var msgs = this.filteredMessages;
      if (index === 0) return true;
      var prev = msgs[index - 1];
      var curr = msgs[index];
      if (!prev || !curr) return true;
      // 系统消息两侧都要显示时间；消息类型字段统一为 type
      if (prev.type === 'system' || curr.type === 'system') return true;
      // Different sender always shows timestamp
      if (prev.sender_id !== curr.sender_id) return true;
      // Same sender: show if more than 1 minute apart
      var prevTime = new Date(prev.created_at).getTime();
      var currTime = new Date(curr.created_at).getTime();
      return (currTime - prevTime) >= 60000;
    },
    onMessageScroll: function() {
      // rAF 节流，避免高频滚动事件触发重排
      if (this._scrollRaf) return;
      var self = this;
      this._scrollRaf = requestAnimationFrame(function() {
        self._scrollRaf = null;
        var container = self.$refs.messageContainer;
        if (!container) return;
        var kind = ChatX.chatKind(self.currentChat);
        if (container.scrollTop <= 50) {
          // 先放已加载但没渲染的历史（零网络开销），放完了才去拉更早的
          if (!self.growRenderWindow(15) &&
              !ChatX.loadingFor(kind, self.currentChat, self.pagingFlags) &&
              ChatX.hasMoreFor(kind, self.currentChat, self.pagingFlags)) {
            self.loadOlderMessages();
          }
        }
        // 滚到底部（读完全部未读）后，未读分隔线应消失，否则会长期滞留在列表中
        var distToBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
        if (self.showUnreadDivider && distToBottom <= 50) {
          self.showUnreadDivider = false;
        }
        // 偏离底部一定距离才显示「回到底部」；回到附近则收起并清掉新消息计数
        var awayFromBottom = distToBottom > 200;
        if (awayFromBottom !== self.showScrollToBottom) {
          self.showScrollToBottom = awayFromBottom;
        }
        if (!awayFromBottom && self.pendingNewCount > 0) {
          self.pendingNewCount = 0;
        }
        // 已经回到最新消息：解除锚定，窗口自动回到「贴底最近 N 条」。
        // 只在贴底时解，视线本来就在底部，不会看到内容凭空消失。
        if (distToBottom <= 40 && self.renderWindowAnchor >= 0) {
          self.renderWindowAnchor = -1;
          var el = container;
          self.$nextTick(function() {
            el.scrollTop = el.scrollHeight;
          });
        }
      });
    },
    loadOlderMessages: function() {
      var self = this;
      var chatId = self.currentChat;
      if (self.chatLoadingMore) return;

      if (chatId === 'public') {
        var messages = self.$store.state.chat.messages;
        if (!messages || messages.length === 0) return;
        var oldestId = messages[0].id;
        if (!oldestId) return;
        self.chatLoadingMore = true;
        api.get('/chat/messages', { params: { before_id: oldestId, limit: 50 } }).then(function(response) {
          var olderMessages = response.data.data || [];
          var hasMore = response.data.has_more;
          self.chatHasMore = hasMore;
          if (olderMessages.length > 0) {
            var container = self.$refs.messageContainer;
            var prevScrollHeight = container ? container.scrollHeight : 0;
            // 不再靠加长窗口来容纳新历史（那会让 DOM 随翻页线性膨胀）。
            // prepend 后已有消息的下标整体后移，而窗口锚定的是下标 —— 保持不变
            // 就等于自动往「更早」平移了一页，起点被钳在 0 时还会把这批顶进视口。
            self.$store.commit('chat/PREPEND_MESSAGES', olderMessages);
            self.$nextTick(function() {
              if (container) {
                var newScrollHeight = container.scrollHeight;
                container.scrollTop = newScrollHeight - prevScrollHeight;
              }
            });
          }
          self.chatLoadingMore = false;
        }).catch(function() {
          self.chatLoadingMore = false;
        });
      } else if (self.isGroupChat(chatId)) {
        var groupMessages = self.$store.state.chat.groupChats[chatId] || [];
        if (groupMessages.length === 0) return;
        var oldestGroupMsgId = groupMessages[0].id;
        if (!oldestGroupMsgId) return;
        if (self.groupLoadingMore[chatId]) return;
        self.$set(self.groupLoadingMore, chatId, true);
        api.get('/chat/groups/' + chatId + '/messages', { params: { before_id: oldestGroupMsgId, limit: 50 } }).then(function(response) {
          var responseData = response.data.data || {};
          var olderMessages = responseData.messages || [];
          var hasMore = responseData.has_more;
          self.$set(self.groupHasMore, chatId, hasMore);
          if (olderMessages.length > 0) {
            var container = self.$refs.messageContainer;
            var prevScrollHeight = container ? container.scrollHeight : 0;
            // 同上：窗口平移取代窗口加长，DOM 规模恒定
            self.$store.commit('chat/PREPEND_GROUP_MESSAGES', { groupId: chatId, messages: olderMessages });
            self.$nextTick(function() {
              if (container) {
                var newScrollHeight = container.scrollHeight;
                container.scrollTop = newScrollHeight - prevScrollHeight;
              }
            });
          }
          self.$set(self.groupLoadingMore, chatId, false);
        }).catch(function() {
          self.$set(self.groupLoadingMore, chatId, false);
        });
      } else {
        // 私聊历史：后端 /chat/private/:userId 一直支持 before_id，
        // 前端却从没有这个分支 —— 4965 条的会话只能看最近 50 条，往上翻毫无反应。
        var pmList = self.$store.state.chat.privateChats[chatId] || [];
        if (pmList.length === 0) return;
        var req = ChatX.olderRequest({
          kind: 'private', chatId: chatId,
          oldestId: pmList[0].id || pmList[0].message_id, limit: 50
        });
        if (!req) { self.$set(self.privateHasMore, chatId, false); return; }
        if (ChatX.loadingFor('private', chatId, self.pagingFlags)) return;
        self.$set(self.privateLoadingMore, chatId, true);
        api.get(req.url, { params: req.params }).then(function(response) {
          var older = ChatX.pickOlderMessages(response.data, req.payload);
          self.$set(self.privateHasMore, chatId, !!(response.data && response.data.has_more));
          if (older.length > 0) {
            var container = self.$refs.messageContainer;
            var prevHeight = container ? container.scrollHeight : 0;
            var prevTop = container ? container.scrollTop : 0;
            // 同上：窗口平移取代窗口加长
            // SET_PRIVATE_MESSAGES 是合并语义：传入更早的一页即自动按时间归并去重
            self.$store.commit('chat/SET_PRIVATE_MESSAGES', { chatId: chatId, messages: older });
            self.$nextTick(function() {
              if (container) {
                container.scrollTop = ChatX.scrollAnchor(prevHeight, container.scrollHeight, prevTop);
              }
            });
          }
          self.$set(self.privateLoadingMore, chatId, false);
        }).catch(function() {
          self.$set(self.privateLoadingMore, chatId, false);
          self.$store.commit('toast/SHOW_TOAST', { message: '更早的消息没加载出来，再往上滑一次可重试', type: 'error' });
        });
      }
    },
    toggleSearch: function() {
      this.showSearch = !this.showSearch;
      if (this.showSearch) {
        var self = this;
        self.$nextTick(function() {
          if (self.$refs.searchInput) {
            self.$refs.searchInput.focus();
          }
        });
      } else {
        this.searchText = '';
      }
    },
    closeSearch: function() {
      this.showSearch = false;
      this.searchText = '';
      this.searchMatchIndex = 0;
      this.$nextTick(function() {
        if (this.$refs.searchToggle) this.$refs.searchToggle.focus();
      });
    },
    clearMessageSearch: function() {
      this.searchText = '';
      this.$nextTick(function() {
        if (this.$refs.searchInput) this.$refs.searchInput.focus();
      });
    },
    // 搜索结果导航（对齐 QQ：Enter 下一条 / Shift+Enter 上一条，循环）
    gotoNextMatch: function() {
      var total = this.searchMatchTotal;
      if (total === 0) return;
      this.searchMatchIndex = (this.searchMatchIndex + 1) % total;
      this._scrollToMatch();
    },
    gotoPrevMatch: function() {
      var total = this.searchMatchTotal;
      if (total === 0) return;
      this.searchMatchIndex = (this.searchMatchIndex - 1 + total) % total;
      this._scrollToMatch();
    },
    _scrollToMatch: function() {
      var self = this;
      // 命中集合是全量的，DOM 只渲染窗口内的一段 —— 不能再拿「第 N 个 .chat-bubble」
      // 去对第 N 个命中，否则搜索结果一多就跳到错的消息上。
      var msgs = self.filteredMessages;
      var msg = msgs[self.searchMatchIndex];
      if (!msg) return;
      var id = msg.id || msg.message_id;
      if (!id) return;
      self.scrollToMessage(id);
    },
    onInputChange: function(e) {
      this.autoResizeInput();
      // v-model 与 @input 都监听 input 事件，执行顺序不保证；必须直接读 DOM 最新值，
      // 否则 this.inputText 可能还是上一次的值，刚敲的 @ 读不到。
      var el = e && e.target ? e.target : this.$refs.composerInput;
      var text = el && typeof el.value === 'string' ? el.value : (this.inputText || '');
      // 小巧思：群聊里刚敲下 @ 就自动弹出选人面板，不用再去够工具栏按钮。
      // 只在光标紧跟 @ 且面板未开时触发，避免输入邮箱/普通文本时反复打扰。
      if ((this.isGroupChat(this.currentChat) || this.currentChat === 'public') && !this.showMentionPicker) {
        var caret = el && typeof el.selectionStart === 'number' ? el.selectionStart : text.length;
        if (caret > 0 && text.charAt(caret - 1) === '@') this.openMentionPicker();
      }
      // 用户手动删掉 @ 文本后不再通知被提及者
      if (text.indexOf('@') === -1) {
        this.mentionTargetIds = [];
        this.mentionAll = false;
      }
      if (!text.trim()) return;
      this.sendTyping();
    },
    sendTyping: function() {
      var self = this;
      if (self.currentChat === 'public') return;
      var now = Date.now();
      if (now - self.lastTypingSent < 3000) return;
      self.lastTypingSent = now;
      var payload = {
        type: 'typing',
        target_user_id: self.currentChat
      };
      if (self.isGroupChat(self.currentChat)) {
        payload.group_id = self.currentChat;
      }
      wsManager.send(payload);
    },
    _clearAllTypingTimers: function() {
      if (this._typingTimers) {
        var keys = Object.keys(this._typingTimers);
        for (var i = 0; i < keys.length; i++) {
          clearTimeout(this._typingTimers[keys[i]]);
        }
        this._typingTimers = {};
      }
    },
    sendForwardTo: function(chatId) {
      var self = this;
      if (!self.pendingForward) return;
      var forwardData = self.pendingForward;
      var isCommunityForward = !!forwardData.postId;
      var isMusicPlaylist = self.pendingForwardType === 'music_playlist' || !!forwardData.playlistId;
      var isAiForward = self.pendingForwardType === 'ai_forward';
      var isAiBatch = self.pendingForwardType === 'ai_batch';
      // 通用应用卡片：新 app_card 与旧棋类邀请都归一化后发送，不再按应用分叉
      var appCard = self.pendingAppCard;
      var msgType = isMusicPlaylist ? 'music_playlist' : (isCommunityForward ? 'community_forward' : (isAiForward ? 'ai_forward' : (isAiBatch ? 'ai_batch' : (appCard ? 'app_card' : 'text'))));
      var content;
      if (isCommunityForward) {
        content = JSON.stringify(forwardData);
      } else if (isMusicPlaylist) {
        content = JSON.stringify(forwardData);
      } else if (appCard) {
        content = JSON.stringify(appCard);
      } else if (isAiForward) {
        content = JSON.stringify({
          content: forwardData.content,
          role: forwardData.role || 'assistant'
        });
      } else if (isAiBatch) {
        content = JSON.stringify({
          messages: forwardData.messages,
          timestamp: forwardData.timestamp
        });
      } else {
        content = forwardData.content;
      }

      // Optimistic local add so sender sees the forwarded message immediately
      var user = self.currentUser;
      var tempId = Date.now().toString() + '_' + Math.random().toString(36).substr(2, 6);
      var optimisticMsg = {
        id: tempId,
        tempId: tempId,
        type: msgType,
        content: content,
        sender_id: user ? user.user_id : '',
        sender_name: user ? user.net_name : '',
        chatId: chatId,
        created_at: new Date().toISOString()
      };

      if (chatId === 'public') {
        self.$store.commit('chat/ADD_MESSAGE', optimisticMsg);
        var fwdR1 = wsManager.send({
          type: 'text',
          content: content,
          msg_type: msgType,
          temp_id: tempId
        });
        self._applySendResult(tempId, fwdR1);
      } else if (self.isGroupChat(chatId)) {
        self.$store.commit('chat/ADD_GROUP_MESSAGE', { groupId: chatId, message: optimisticMsg });
        var fwdR2 = wsManager.send({
          type: 'group_message',
          group_id: chatId,
          content: content,
          msg_type: msgType,
          temp_id: tempId
        });
        self._applySendResult(tempId, fwdR2);
      } else {
        self.$store.commit('chat/ADD_MESSAGE', optimisticMsg);
        var fwdR3 = wsManager.send({
          type: 'private_message',
          target_user_id: chatId,
          content: content,
          msg_type: msgType,
          temp_id: tempId
        });
        self._applySendResult(tempId, fwdR3);
      }

      // Increment share count for community forwards (fire-and-forget)
      if (isCommunityForward && forwardData.postId) {
        self.$store.dispatch('community/incrementShareCount', forwardData.postId).catch(function() {});
      }

      self.showForwardModal = false;
      self.pendingForward = null;
      self.pendingForwardType = 'community_forward';

      // AI 转发：用户已在聊天页，消息会立即出现，无需弹出成功对话框
      if (isAiForward) return;
      // AI 批量转发：同上，无需弹出成功对话框
      if (isAiBatch) return;

      var targetName = '公共聊天室';
      if (self.isGroupChat(chatId)) {
        var group = self.groups.find(function(g) { return g.group_id === chatId; });
        targetName = group ? group.group_name : '群聊';
      } else if (chatId !== 'public') {
        var contact = self.contacts.find(function(c) { return c.user_id === chatId; });
        targetName = contact ? contact.net_name : '私聊';
      }
      self.forwardSuccessTarget = targetName;
      self.showForwardSuccess = true;
    },
    cancelForward: function() {
      this.showForwardModal = false;
      this.pendingForward = null;
      this.pendingForwardType = 'community_forward';
      this.forwardSearch = '';
    },
    stayInChat: function() {
      this.showForwardSuccess = false;
    },
    backToCommunity: function() {
      this.showForwardSuccess = false;
      this.$router.push('/community');
    },
    onEnterKey: function(e) {
      // e 理论上总由 keydown 事件传入；这里仍做防御，避免任何调用点漏传时
      // 把一次普通回车变成控制台异常（2026-11-30 修）。
      if (e && e.shiftKey) return;
      if (e && e.preventDefault) e.preventDefault();
      this.sendMessage();
    },
    autoResizeInput: function() {
      var self = this;
      // 输入框自适应高度是「每敲一个键都要量一次内容高度」的活。
      // 旧实现放在 $nextTick 里同步做：先 height='auto'（样式失效）→ 读 scrollHeight
      // （强制同步重排）→ 写 height（再失效一次）。这一步抢在文字上屏之前，
      // 低端平板上打字会明显「黏手」。
      // 改成下一帧再量：本帧先把字画出来让用户看见，高度调整晚一帧不可感知；
      // 同一帧内连敲多个键也只量一次。
      if (self._resizeRaf) return;
      var raf = (typeof window !== 'undefined' && window.requestAnimationFrame)
        ? window.requestAnimationFrame.bind(window)
        : function(fn) { return setTimeout(fn, 16); };
      self._resizeRaf = raf(function() {
        self._resizeRaf = null;
        // 缓存元素引用：每次按键在近万行的组件里重新 querySelector 没必要；
        // 组件 DOM 若被重建（v-if 切换），isConnected 会告诉我们引用已失效。
        var el = self._inputEl;
        if (!el || el.isConnected === false) {
          el = self._inputEl = self.$el.querySelector('.chat-input');
        }
        if (!el) return;
        var prev = el.style.height;
        el.style.height = 'auto';
        var next = Math.min(el.scrollHeight, 120) + 'px';
        // 高度没变就别写回去：写入与原值相同的样式仍会让样式表失效
        el.style.height = (prev === next) ? prev : next;
        if (self.showEmoji && self.$refs.emojiPicker) self.$refs.emojiPicker.updatePosition();
      });
    },
    // Reply system
    startReply: function(message) {
      var contentPreview = (message.content || '').substring(0, 40);
      this.replyingTo = {
        message_id: message.id || message.message_id,
        user_name: message.sender_name || '',
        content_preview: contentPreview
      };
      // Focus the input
      var self = this;
      self.$nextTick(function() {
        var el = self.$el.querySelector('.chat-input');
        if (el) {
          el.focus();
        }
      });
    },
    cancelReply: function() {
      this.replyingTo = null;
    },
    // Context menu
    openContextMenu: function(msg, event) {
      var x = event.clientX;
      var y = event.clientY;
      // Adjust position to avoid overflow
      var menuWidth = 160;
      var menuHeight = 280;
      if (x + menuWidth > window.innerWidth) {
        x = window.innerWidth - menuWidth - 8;
      }
      if (y + menuHeight > window.innerHeight) {
        y = window.innerHeight - menuHeight - 8;
      }
      this.contextMenuTarget = msg;
      this.contextMenuPos = { x: x, y: y };
      this.contextMenuMediaUrl = event.imageUrl || null;
      this.showContextMenu = true;
    },
    closeContextMenu: function() {
      this.showContextMenu = false;
      this.contextMenuTarget = null;
      this.contextMenuMediaUrl = null;
    },
    // Media preview (image/video/audio)
    previewMedia: function(media) {
      var self = this;
      // 兼容旧的字符串格式和新的对象格式
      var url, type;
      if (typeof media === 'string') {
        url = media;
        type = 'image';
      } else {
        url = media && media.url;
        type = (media && media.type) || 'image';
      }
      if (!url) return;

      // 把当前会话里的图片/视频/语音收集起来，预览时可以左右翻，
      // 不用关掉再点下一张（连续发图是聊天里最常有的场景）。
      var list = [];
      var seen = {};
      var msgs = self.currentMessages || [];
      for (var i = 0; i < msgs.length; i++) {
        var found = self.extractPreviewableMedia(msgs[i]);
        for (var k = 0; k < found.length; k++) {
          var u = found[k].url;
          if (!u || seen[u]) continue;
          seen[u] = true;
          list.push(found[k]);
        }
      }
      if (!seen[url]) list.push({ url: url, type: type });

      self.mediaPreviewList = list;
      self.mediaPreviewUrl = url;
      self.mediaPreviewType = type;
      self.showImagePreview = true;
    },
    // 从一条消息的正文里抠出所有可预览媒体（云盘标签 / 直链 / markdown 图片）
    extractPreviewableMedia: function(msg) {
      var out = [];
      if (!msg || msg.recalled === 1) return out;
      var content = String(msg.content || '');
      if (!content) return out;
      var seen = {};
      var push = function(u, t) {
        if (!u || seen[u]) return;
        if (t !== 'image' && t !== 'video' && t !== 'audio') return;
        seen[u] = true;
        out.push({ url: u, type: t });
      };
      var m;
      var tagRe = /\[cloud-(img|video|audio):([a-f0-9]{64}(?:\.\w+)?)\]/g;
      while ((m = tagRe.exec(content)) !== null) {
        push('/api/cloud/files/' + m[2], m[1] === 'img' ? 'image' : (m[1] === 'video' ? 'video' : 'audio'));
      }
      var linkRe = /!\[[^\]]*\]\(([^)\s]+)\)|(\/api\/cloud\/files\/[^\s<>"\)]+|\/resources\/[^\s<>"\)]+|https?:\/\/[^\s<>"\)]+)/g;
      while ((m = linkRe.exec(content)) !== null) {
        var u = m[1] || m[2];
        if (!u) continue;
        push(u, richTextRenderer.detectMediaType(u));
      }
      return out;
    },
    closeImagePreview: function() {
      this.showImagePreview = false;
      this.mediaPreviewUrl = null;
      this.mediaPreviewType = 'image';
    },
    saveMediaToCloud: function(mediaUrl) {
      var self = this;
      if (!mediaUrl) return;

      api.post('/cloud/save-from-url', { url: mediaUrl }).then(function(res) {
        if (res.data.code === 200) {
          self.$store.commit('toast/SHOW_TOAST', { message: '文件已转存到云盘', type: 'success' });
        } else {
          self.$store.commit('toast/SHOW_TOAST', { message: res.data.message || '转存失败', type: 'error' });
        }
      }).catch(function(err) {
        console.error('转存文件失败:', err);
        self.$store.commit('toast/SHOW_TOAST', { message: '转存失败，请重试', type: 'error' });
      });
    },
    // 卡片类消息（红包/转账/收款、应用卡片、社区帖子、音乐歌单、AI转发）不可复制：
    // 卡片是结构化展示，复制出来只会是 [[pay:…]] / JSON 内部标记，对人无意义
    isCardMessage: function(msg) {
      if (!msg) return false;
      var t = msg.type;
      if (t === 'community_forward' || t === 'music_playlist' || t === 'ai_forward' || t === 'ai_batch' || t === 'app_card') return true;
      var c = String(msg.content || '');
      if (c.indexOf('[[pay:') === 0) return true;
      if (c.indexOf('[ci-card:') !== -1) return true;
      return !!appCardFromMessage(msg);
    },
    handleContextAction: function(action) {
      var self = this;
      var msg = self.contextMenuTarget;
      var imageUrl = self.contextMenuMediaUrl;

      if (action === 'saveMedia') {
        self.closeContextMenu();
        self.saveMediaToCloud(imageUrl);
        return;
      }

      self.closeContextMenu();

      if (!msg) return;

      if (action === 'reply') {
        self.startReply(msg);
      } else if (action === 'copy') {
        var content = msg.content || '';
        // 卡片类消息一律不可复制（菜单已隐藏，此处双保险）
        if (self.isCardMessage(msg)) {
          self.$store.commit('toast/SHOW_TOAST', { message: '卡片消息不支持复制', type: 'error' });
          return;
        }
        // 复制给人看的文本：云盘内部标记转成可读字样，
        // 否则同学复制出去是一条 [cloud-img:7f3a…] 的天书
        content = content
          .replace(/\[cloud-img:[^\]]*\]/g, '[图片]')
          .replace(/\[cloud-video:[^\]]*\]/g, '[视频]')
          .replace(/\[cloud-audio:[^\]]*\]/g, '[语音]')
          .replace(/\[cloud-file:[^\]]*\]/g, '[文件]');
        if (msg.type === 'community_forward') {
          try {
            var fwd = JSON.parse(msg.content);
            content = fwd.title || fwd.dish_name || msg.content;
          } catch (e) {
            // use raw content
          }
        }
        var appCardRef = appCardFromMessage(msg);
        if (appCardRef) {
          content = appCardRef.card.title + (appCardRef.card.subtitle ? ' · ' + appCardRef.card.subtitle : '');
        }
        if (navigator.clipboard && window.isSecureContext) {
          navigator.clipboard.writeText(content).then(function() {
            self.$store.commit('toast/SHOW_TOAST', { message: '已复制', type: 'success' });
          }).catch(function() {
            self.$store.commit('toast/SHOW_TOAST', { message: '复制失败', type: 'error' });
          });
        } else {
          // Fallback for older browsers
          var textarea = document.createElement('textarea');
          textarea.value = content;
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.select();
          try {
            document.execCommand('copy');
            self.$store.commit('toast/SHOW_TOAST', { message: '已复制', type: 'success' });
          } catch (e) {
            self.$store.commit('toast/SHOW_TOAST', { message: '复制失败', type: 'error' });
          }
          document.body.removeChild(textarea);
        }
      } else if (action === 'forward') {
        // Forward the message content
        var forwardContent = msg.content || '';
        var forwardType = 'text';
        var forwardCardRef = appCardFromMessage(msg);
        if (forwardCardRef) {
          self.pendingForward = forwardCardRef.card;
          self.pendingForwardType = 'app_card';
          self.showForwardModal = true;
          return;
        }
        if (msg.type === 'community_forward') {
          try {
            var fwdData = JSON.parse(msg.content);
            self.pendingForward = fwdData;
            self.showForwardModal = true;
            return;
          } catch (e) {
            // fall through to text forward
          }
        }
        // For text messages, create a simple forward
        self.pendingForward = { postType: 'text', content: forwardContent, title: msg.sender_name + '的消息' };
        self.showForwardModal = true;
      } else if (action === 'delete') {
        self.recallMessage(msg);
      }
    },
    // Reaction system
    getReactionMessageType: function() {
      if (this.currentChat === 'public') return 'public';
      if (this.isGroupChat(this.currentChat)) return 'group';
      return 'private';
    },
    toggleReaction: function(msg, emoji) {
      var self = this;
      var messageId = msg.id || msg.message_id;
      if (!messageId) return;

      // Check if current user already reacted with this emoji
      var existingReactions = msg.reactions || {};
      var existingEmoji = existingReactions[emoji];
      var hasOwn = false;
      var userId = self.currentUser ? self.currentUser.user_id : '';
      var messageType = self.getReactionMessageType();

      if (existingEmoji && existingEmoji.users && existingEmoji.users.indexOf(userId) > -1) {
        hasOwn = true;
      }

      if (hasOwn) {
        // Remove reaction
        api.delete('/community/reactions', {
          data: {
            message_id: messageId,
            message_type: messageType,
            emoji: emoji
          }
        }).then(function() {
          self.updateMessageReaction(messageId, emoji, -1, userId);
        }).catch(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '操作失败', type: 'error' });
        });
      } else {
        // Add reaction
        api.post('/community/reactions', {
          message_id: messageId,
          message_type: messageType,
          emoji: emoji
        }).then(function() {
          self.updateMessageReaction(messageId, emoji, 1, userId);
        }).catch(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '操作失败', type: 'error' });
        });
      }
    },
    updateMessageReaction: function(messageId, emoji, delta, userId) {
      var self = this;
      var msgs = self.currentMessages;
      for (var i = 0; i < msgs.length; i++) {
        var msgId = msgs[i].id || msgs[i].message_id;
        if (msgId === messageId) {
          if (!msgs[i].reactions) {
            self.$set(msgs[i], 'reactions', {});
          }
          if (!msgs[i].reactions[emoji]) {
            self.$set(msgs[i].reactions, emoji, { count: 0, users: [] });
          }
          var reaction = msgs[i].reactions[emoji];
          var newCount = reaction.count + delta;
          if (newCount <= 0) {
            self.$set(msgs[i].reactions, emoji, { count: 0, users: [] });
          } else {
            var newUsers = (reaction.users || []).slice();
            if (delta > 0) {
              if (newUsers.indexOf(userId) === -1) {
                newUsers.push(userId);
              }
            } else {
              var idx = newUsers.indexOf(userId);
              if (idx > -1) {
                newUsers.splice(idx, 1);
              }
            }
            self.$set(msgs[i].reactions, emoji, { count: newCount, users: newUsers });
          }
          break;
        }
      }
    },
    // Read receipts
    sendMarkRead: function(options) {
      var self = this;
      if (!self.isPrivateChat || !self._readTracker) return;
      var chatId = self.currentChat;
      var msgs = self.$store.state.chat.privateChats[chatId];
      if (!msgs || msgs.length === 0) return;

      // 找到对方最新一条可读消息，作为本次已读的回执点位
      var userId = self.currentUser ? self.currentUser.user_id : '';
      var lastOtherMsgId = null;
      for (var j = msgs.length - 1; j >= 0; j--) {
        var m = msgs[j];
        if (m.sender_id !== userId && m.recalled !== 1) {
          lastOtherMsgId = m.id || m.message_id;
          break;
        }
      }
      if (!lastOtherMsgId) return;
      // 回前台 / 重连 / 加载失败恢复时强制补报，绕过去重
      if (options && options.force) self._readTracker.invalidate(chatId);
      if (!self._readTracker.shouldSend(chatId, lastOtherMsgId)) return;

      var result = wsManager.send({
        type: 'mark_read',
        chat_id: chatId,
        message_id: lastOtherMsgId
      });
      // 'queued' 会在重连后补发、'dropped' 根本没进通道；两者都标记待补报。
      // 重复 mark_read 只是幂等 UPDATE，宁可多报一次也不让对方一直显示未读。
      if (result === 'queued' || result === 'dropped') {
        self._readTracker.invalidate(chatId);
        return;
      }
      self._readTracker.committed(chatId, lastOtherMsgId);
    },
    showClearChatConfirm: function() {
      this.showClearChatConfirmDialog = true;
    },
    confirmClearCurrentChat: function() {
      var self = this;
      var chatId = self.currentChat;
      if (chatId === 'public') {
        api.delete('/chat/messages/public').then(function(response) {
          self.$store.commit('chat/SET_MESSAGES', []);
          self.$store.commit('toast/SHOW_TOAST', { message: response.data.message, type: 'success' });
          self.showClearChatConfirmDialog = false;
        }).catch(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '清除失败', type: 'error' });
        });
      } else if (self.isGroupChat(chatId)) {
        api.delete('/chat/messages/group/' + chatId).then(function(response) {
          self.$store.commit('chat/SET_GROUP_MESSAGES', { groupId: chatId, messages: [] });
          self.$store.commit('toast/SHOW_TOAST', { message: response.data.message, type: 'success' });
          self.showClearChatConfirmDialog = false;
        }).catch(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '清除失败', type: 'error' });
        });
      } else {
        api.delete('/chat/messages/private/' + chatId).then(function(response) {
          self.$store.commit('chat/SET_PRIVATE_MESSAGES', { chatId: chatId, messages: [] });
          self.$store.commit('toast/SHOW_TOAST', { message: response.data.message, type: 'success' });
          self.showClearChatConfirmDialog = false;
        }).catch(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '清除失败', type: 'error' });
        });
      }
    },
    loadChatUserLevels: function() {
      var self = this;
      if (self._levelDebounce) {
        clearTimeout(self._levelDebounce);
      }
      self._levelDebounce = setTimeout(function() {
        var msgs = self.currentMessages;
        if (!msgs || msgs.length === 0) return;
        var userIds = [];
        for (var i = 0; i < msgs.length; i++) {
          var uid = msgs[i].sender_id || msgs[i].user_id;
          if (uid && userIds.indexOf(uid) === -1 && !self.chatUserLevels[uid]) {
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
                self.$set(self.chatUserLevels, id, { level: data[id].level || 0, show_level_chat: !!data[id].show_level_chat });
              }
            }
          }
        }).catch(function() {
          // silently ignore level fetch failure
        });
      }, 500);
    }
  }
};
</script>

<style scoped>
.chat-page {
  --text-secondary: var(--ci-secondary-text, #62646e);
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg-color);
  /* 浮层胶囊(返回)的定位参照 */
  position: relative;
}

.chat-body {
  flex: 1;
  display: flex;
  min-height: 0;
  /* 竖屏/窄屏下会话抽屉与遮罩以本容器为定位参照 */
  position: relative;
}

.nav-action-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  width: 44px;
  height: 44px;
  /* kit:bar 按钮一律胶囊 */
  border-radius: var(--ios27-radius-pill, 9999px);
  color: var(--primary-color);
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.nav-action-btn:hover {
  background: rgba(var(--primary-rgb), 0.08);
}

.nav-action-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

/* Sidebar —— iOS 27 侧栏(sidebars.md 实测):宽 320 / 侧距 10 / 行高 44;
   背景材质 blur 80 + saturate 85%,亮 #DAE6F2@92% / 暗 #1C1C1E@92%(--ios27-sidebar-*) */
.chat-sidebar {
  /* 侧栏实测值钉在元素级:vendored 库的 [data-theme] 块携带 materials.json 旧侧栏
     变量(0,0,0/0.8/40),div 祖先定义会按继承就近压过 :root —— 元素级必须再钉一次 */
  --ios27-sidebar-rgb: 218, 230, 242;
  --ios27-sidebar-alpha: 0.92;
  --ios27-sidebar-blur: 80px;
  --ios27-sidebar-saturate: 0.85;
  /* iPadOS 27 侧栏:内缩浮动圆角面板(玻璃材质 radius 34),不再贴边通顶 */
  width: var(--ios27-sidebar-width, 320px);
  margin: 0;
  border-radius: 0;
  border-right: 1px solid var(--ci-divider);
  background: var(--ci-sidebar-bg);
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  min-height: 0;
  overflow: hidden;
}

.chat-sidebar-title {
  /* 标题已移除；保留类名仅作占位，防止旧样式引用报错 */
  display: none;
}

/* 顶部过滤器:iOS 27 分段控件(上游 SegmentedControl.css)
   容器 fill-tertiary + 2px 内距 + r10;item min-height 28 + r8;选中白底加投影 */
.sidebar-tabs {
  /* 分段控件视觉全来自库类 ios27-segmented,此处只管位置 */
  order: 2;
  margin: 0 12px 10px;
  flex-shrink: 0;
}

.sidebar-tabs.ios27-segmented {
  display: flex;
}



.sidebar-list {
  order: 3;
  flex: 1;
  overflow-y: auto;
  padding: 0 var(--ios27-sidebar-inset, 10px) var(--ios27-sidebar-inset, 10px);
}

/* iOS 27 侧栏搜索场(spec §3.5):44pt 高、pill、fill #787880@16%、内距 11 */
.sidebar-search {
  order: 1;
  flex-shrink: 0;
  /* 与返回键同一行：左侧让出 68px 操作区，搜索直接占用原本的空白导航带 */
  padding: calc(12px + env(safe-area-inset-top, 0px)) 12px 10px calc(68px + env(safe-area-inset-left, 0px));
}



/* iOS 27 分区头(spec §3.6):Body 17/22 Regular、secondary、无大写、块高 54 */
.sidebar-section-header {
  padding: 13px 10px 7px;
  font-size: 13px;
  font-weight: 600;
  line-height: 22px;
  color: var(--ci-secondary-text, #62646e);
}

/* 侧栏行(sidebars.md §3.3):高 44 / 左距 10 右距 8 / Leading↔Trailing 8;
   选中 = 全宽 pill(--ios27-sidebar-selection,混合模式在 ::before,内容置上层);
   行内符号恒定蓝 tint(§5.3),选中不变粗(§4) */
.chat-item {
  display: flex;
  align-items: center;
  gap: var(--ios27-space-2, 8px);
  padding: 0 var(--ios27-space-2, 8px) 0 var(--ios27-sidebar-inset, 10px);
  min-height: var(--ios27-sidebar-row-height, 44px);
  border-radius: var(--ci-radius-row, 12px);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
  position: relative;
}

.chat-item::before {
  content: "";
  position: absolute;
  /* Chrome 80 基线不支持 inset 简写（Chrome 87+） */
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  border-radius: inherit;
  background: transparent;
  pointer-events: none;
  transition: background var(--duration-fast) var(--ease-standard);
}

.chat-item:hover::before {
  background: var(--ios27-fill-quaternary, rgba(116, 116, 128, 0.08));
}

.chat-item:active::before {
  background: var(--ios27-fill-tertiary, rgba(118, 118, 128, 0.12));
}

.chat-item.active::before {
  background: var(--ci-sidebar-selected);
  /* 暗色 0.28:kit 实测 #E0E0E0 全不透明在暗底上是白 pill 配白字(不可读) */
  opacity: 1;
}

.chat-item > * {
  position: relative;
  z-index: 1;
}

.chat-item-icon {
  /* §3.3 符号盒 34×44;§5.3 恒定 tint,不随选中态变化 */
  width: 34px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-body);
  color: var(--ios27-sidebar-symbol, #0088ff);
  flex-shrink: 0;
}

.chat-item-avatar {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--ci-action-fill);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-subheadline);
  font-weight: 600;
  color: #FFFFFF;
  flex-shrink: 0;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif;
}

.chat-item-avatar-wrap {
  position: relative;
  flex-shrink: 0;
}

.chat-item-online-dot {
  position: absolute;
  bottom: 1px;
  right: 1px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--success-color);
  border: 2px solid var(--card-bg);
}

.chat-item-info {
  flex: 1;
  min-width: 0;
}

.chat-item-name {
  font-size: 15px;
  /* §4:行标题 17/22 Regular,选中不加粗 */
  font-weight: 600;
  color: var(--ios27-label-primary, #000);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chat-item-preview {
  font-size: 13px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 2px;
}

.chat-item-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  flex-shrink: 0;
  margin-left: 4px;
}

.chat-item-time {
  /* 副标题档 13/18(kit 行 subtitle 实测) */
  font-size: var(--font-size-footnote);
  color: var(--ios27-label-tertiary, var(--text-tertiary));
  white-space: nowrap;
}

.chat-item-badge {
  min-width: 18px;
  height: 18px;
  background: var(--danger-color);
  color: #FFFFFF;
  border-radius: var(--radius-sm);
  font-size: var(--font-size-caption2);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 5px;
}

.sidebar-action {
  padding: 12px;
  min-height: 44px;
  text-align: center;
  color: var(--primary-color);
  font-size: var(--font-size-footnote);
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  border-radius: var(--radius-md);
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.sidebar-action:hover {
  background: rgba(var(--primary-rgb), 0.08);
}

.sidebar-action:active {
  background: var(--border-color);
}

.group-crown {
  font-size: var(--font-size-caption2);
  color: var(--warning-color);
  margin-left: 4px;
  vertical-align: middle;
}

.dnd-icon {
  font-size: var(--font-size-caption2);
  color: var(--text-tertiary);
  margin-left: 4px;
  vertical-align: middle;
}

.pin-icon {
  font-size: var(--font-size-caption2);
  color: var(--primary-color);
  margin-left: 4px;
  vertical-align: middle;
}

/* Main Chat Area */
.chat-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  /* 供「新消息/回到底部」浮动按钮定位 */
  position: relative;
}

/* 新消息提示 / 回到底部浮动胶囊（对齐 QQ） */
.scroll-to-bottom-btn {
  /* 玻璃材质来自库类 ios27-liquid-glass-sm，此处只管布局 */
  position: absolute;
  right: 20px;
  bottom: calc(88px + env(safe-area-inset-bottom, 0px));
  z-index: 6;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  color: var(--label-primary);
  font-size: var(--font-size-sm);
  font-family: inherit;
  cursor: pointer;
}

.scroll-to-bottom-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.16);
}

.scroll-to-bottom-btn.has-new {
  /* Prominent:kit 小玻璃白底 + 蓝 tint(color-burn) */
  background: rgba(255, 255, 255, 0.94);
  background-image: linear-gradient(rgba(0, 136, 255, 1), rgba(0, 136, 255, 1));
  background-blend-mode: color-burn;
  color: #fff;
}

.scroll-btn-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: var(--radius-sm);
  background: var(--danger-color, #ff3b30);
  color: #fff;
  font-size: 11px;
  line-height: 1;
}

.scroll-to-bottom-btn.has-new .scroll-btn-badge {
  background: rgba(255, 255, 255, 0.28);
}

/* v3:导航栏容器已拆除。标题改为独立玻璃 pill 浮层(控件即玻璃,无条) */
.chat-tools-float {
  position: absolute;
  top: var(--ci-chrome-top, 12px);
  right: 16px;
  display: flex;
  padding: 0 4px;
  height: 44px;
  border: .5px solid var(--ci-glass-border);
  border-radius: var(--ci-radius-control);
  background: var(--ci-glass-fill);
  -webkit-backdrop-filter: blur(var(--ci-glass-blur)) saturate(1.25);
  backdrop-filter: blur(var(--ci-glass-blur)) saturate(1.25);
  box-shadow: var(--ci-glass-shadow);
  z-index: 30;
}
.chat-tool-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: var(--ci-radius-control);
  background: transparent;
  color: var(--text-primary);
  cursor: pointer;
}
.chat-tool-button:active { opacity: .65; }

.chat-title-float {
  /* 布局 only;材质来自库类 ios27-liquid-glass-me,字号 = 库令牌 --text-body(17) */
  position: absolute;
  top: var(--ci-chrome-top, 12px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 25;
  height: 44px;
  max-width: calc(100% - 248px);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 18px;
  font-size: 16px;
  font-weight: var(--weight-semibold, 600);
  color: var(--label-primary);
  white-space: nowrap;
  overflow: hidden;
  pointer-events: none;
}

.chat-title-float > span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 竖屏抽屉开关:返回胶囊右侧相邻(仅窄屏显示,基类 display:none) */
.chat-drawer-float {
  top: var(--ci-chrome-top, 12px);
  left: 72px;
}

.chat-title {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: var(--font-size-subheadline);
  font-weight: 600;
  color: var(--text-primary);
  flex: 1;
  min-width: 0;
  overflow: hidden;
}

.chat-title > span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.online-count {
  font-size: var(--font-size-sm);
  font-weight: 400;
  color: var(--text-secondary);
}

.header-action-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  width: 44px;
  height: 44px;
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  font-size: var(--font-size-callout);
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.header-action-btn:hover {
  background: var(--bg-color);
  color: var(--primary-color);
}

.header-action-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.chat-header-btn {
  background: none;
  border: none;
  color: rgba(255,255,255,0.4);
  font-size: var(--font-size-sm);
  cursor: pointer;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  transition: background-color var(--duration-normal) var(--ease-standard), border-color var(--duration-normal) var(--ease-standard), color var(--duration-normal) var(--ease-standard), transform var(--duration-normal) var(--ease-standard), opacity var(--duration-normal) var(--ease-standard), box-shadow var(--duration-normal) var(--ease-standard);
}
.chat-header-btn:hover {
  color: rgba(255,255,255,0.8);
  background: rgba(255,255,255,0.08);
}

.chat-connecting {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  /* 顶部让出浮层工具栏 */
  padding-top: calc(var(--ios27-safearea-top, 24px) + var(--ios27-space-2, 8px) + 48px + var(--ios27-space-3, 12px));
}

.chat-reconnecting-bar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 6px 0;
  background: rgba(var(--warning-rgb), 0.12);
  color: var(--warning-color);
  font-size: var(--font-size-caption1);
  border-bottom: 0.5px solid var(--separator-color);
}

.chat-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--text-tertiary);
  /* 顶部让出浮层工具栏(仅 .chat-main 直接子级;消息区内嵌空态不受影响) */
  padding-top: calc(var(--ios27-safearea-top, 24px) + var(--ios27-space-2, 8px) + 48px + var(--ios27-space-3, 12px));
}

/* 消息区内部的空态(搜索无结果)居中即可,不吃浮层让位 */
.chat-messages .chat-empty {
  padding-top: 0;
}

.chat-empty-icon {
  font-size: 48px;
  opacity: 0.4;
}

.chat-empty-text {
  font-size: var(--font-size-body);
}

.loading-spinner-sm {
  width: 20px;
  height: 20px;
  border: 2px solid var(--border-color);
  border-top-color: var(--primary-color);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

.loading-more-indicator {
  display: flex;
  justify-content: center;
  padding: 8px;
}

.spinner-small {
  width: 20px;
  height: 20px;
  border: 2px solid rgba(255,255,255,0.1);
  border-top-color: var(--primary-color);
  border-radius: 50%;
  animation: spin 0.8s var(--ease-standard) infinite;
}

/* 触屏设备：消息流滚动条隐藏（触摸滚动天然可见位置），避免常驻灰条破坏沉浸感 */
@media (hover: none) {
  .chat-messages::-webkit-scrollbar { width: 0; height: 0; }
}

.chat-messages {
  flex: 1;
  overflow-y: auto;
  /* 顶部让出浮层控件排(安全区24+8+48胶囊)+呼吸位;消息从玻璃下滚过 */
  padding: 76px 22px 20px;
  display: flex;
  flex-direction: column;
  position: relative;
  /* 把绘制与布局的影响范围锁在这个容器内。
     消息列表本来就是 overflow:auto（自带裁剪），这条只是明确告诉浏览器
     「容器外的内容不需要跟着重绘/重排」。
     实测（私聊 50 条、可滚 7117px）：4x CPU 节流下滚动 36.3 → 43.2fps、
     p95 70 → 40ms；1x 下 58.0 → 58.1fps 无变化（说明不是测量噪声）。
     Chrome 52+ 支持，基线安全。 */
  contain: paint;
}

/* 渲染窗口容器：撑满宽度、不吃 flex 压缩，否则长列表会被裁掉一截 */
.msg-list {
  flex: 0 0 auto;
  width: 100%;
  display: flex;
  flex-direction: column;
}

/* 顶部「还有已加载消息」提示：点了就把更早的一段放出来，不用等网络 */
.load-older-hint {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 2px auto 6px;
  padding: 6px 14px;
  border-radius: var(--radius-pill);
  background: var(--card-bg);
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}

/* Chrome 80 的 flex 没有 gap：图标用 margin 撑开（项目兼容规则） */
.load-older-hint i {
  margin-right: 6px;
}

.load-older-hint:active {
  opacity: 0.75;
}

/* 底部「还有更新的消息」提示：图标在右，间距方向与顶部提示相反 */
.load-newer-hint {
  margin-top: 8px;
  margin-bottom: 2px;
}

.load-newer-hint i {
  margin-right: 0;
  margin-left: 6px;
}

/* 底板与弹层是兄弟层：祖先不模糊，避免第二次取样变成一块不透的磨砂。 */
.chat-input-area {
  position: relative;
  z-index: 5;
  flex-shrink: 0;
  margin: 0 16px calc(12px + env(safe-area-inset-bottom, 0px));
  padding: 0;
  border-radius: var(--ci-radius-panel, 28px);
  background: transparent;
  border: 0;
  box-shadow: none;
}
.chat-input-surface { position: absolute; top: 0; right: 0; bottom: 0; left: 0; border-radius: inherit; pointer-events: none; }
.chat-input-area--popover { z-index: 110; }
.chat-input-area .reply-preview-bar, .input-wrapper { position: relative; }
.composer-tool { display: flex; align-items: center; justify-content: center; width: 44px; min-width: 44px; min-height: 44px; border-radius: 50%; background: transparent; color: var(--text-secondary); }
.composer-tool:hover, .composer-tool[aria-expanded='true'] { background: var(--ci-control-fill, rgba(120, 120, 128, .12)); color: var(--text-primary); }
.composer-popover-dismiss { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 40; }
.composer-popover-enter-active, .composer-popover-leave-active { transition: transform var(--duration-fast) var(--ease-standard); transform-origin: bottom left; }
.composer-popover-enter, .composer-popover-leave-to { transform: translateY(8px) scale(.96); }

/* Reply preview bar */
.reply-preview-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  margin-bottom: 8px;
  background: var(--bg-color);
  border-radius: var(--radius-md);
  border-left: 3px solid var(--primary-color);
}

.reply-preview-content {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.reply-preview-icon {
  color: var(--primary-color);
  font-size: var(--font-size-sm);
  flex-shrink: 0;
}

.reply-preview-text {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.reply-preview-cancel {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  width: 44px;
  height: 44px;
  border-radius: var(--radius-md);
  color: var(--text-tertiary);
  font-size: var(--font-size-footnote);
  flex-shrink: 0;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.reply-preview-cancel:hover {
  background: var(--border-color);
  color: var(--text-primary);
}

.reply-preview-cancel:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.input-wrapper {
  display: flex;
  align-items: center;
  position: relative;
}
.composer-field { position: relative; display: flex; align-items: flex-end; flex: 1; min-width: 0; margin-left: 10px; border-radius: var(--radius-2xl); padding: 2px 4px 2px 0; }
.composer-field > .chat-input, .composer-field > .emoji-toggle, .composer-field > .send-btn { position: relative; flex-shrink: 0; }

/* @ 候选：贴输入框上方的小面板，不做全屏遮罩（微信/QQ 同款） */
.mention-popover {
  position: absolute;
  left: 0;
  bottom: calc(100% + 10px);
  width: min(360px, 88vw);
  padding: 8px;
  border: 0.5px solid var(--separator-color);
  border-radius: var(--radius-lg);
  background: var(--card-bg);
  box-shadow: var(--shadow-lg);
  z-index: 30;
}
.mention-popover-head { padding-bottom: 6px; }
.mention-search {
  width: 100%;
  min-height: 40px;
  padding: 6px 10px;
  border: 0.5px solid var(--separator-color);
  border-radius: var(--radius-sm);
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-size: 16px;
  font-family: inherit;
  box-sizing: border-box;
}
.mention-list { max-height: 240px; overflow-y: auto; }
.composer-popover-enter-active, .composer-popover-leave-active { transition: opacity var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard); }
.composer-popover-enter-from, .composer-popover-leave-to { opacity: 0; transform: translateY(6px); }
.plus-wrap { position: relative; display: flex; align-items: center; flex-shrink: 0; }
.plus-toggle .system-symbol { transition: transform var(--duration-fast) var(--ease-standard); }
.plus-toggle.active .system-symbol { transform: rotate(45deg); }
.plus-menu { position: absolute; bottom: 60px; left: 0; z-index: 41; display: flex; flex-direction: column; box-sizing: border-box; width: 248px; max-width: calc(100vw - 32px); max-height: calc(100vh - 112px); overflow-y: auto; padding: 10px; border-radius: var(--ci-radius-panel, 30px); }
.plus-item { display: flex; align-items: center; min-height: 56px; width: 100%; padding: 6px 12px; border-radius: var(--radius-xl); font-size: 17px; color: var(--text-primary); text-align: left; background: transparent; }
.plus-item:hover { background: var(--ci-control-fill, rgba(120, 120, 128, .12)); }
.plus-ico { display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; margin-right: 16px; flex-shrink: 0; color: currentColor; }
.plus-menu:focus { outline: none; }

/* 转账 / 红包弹窗 */
.money-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.35);
}

.money-modal {
  width: 320px;
  max-width: 88vw;
  background: var(--card-bg);
  border-radius: var(--radius-lg, 16px);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.25);
  overflow: hidden;
}

.money-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--separator-color);
  font-size: var(--font-size-headline, 15px);
  font-weight: 600;
  color: var(--text-primary);
}

.money-close {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
}

.money-close:hover {
  background: var(--bg-color);
}

.money-body {
  padding: 14px 16px 16px;
}

.money-row {
  display: flex;
  align-items: center;
  margin-bottom: 10px;
}

.money-row > span {
  flex: 0 0 64px;
  font-size: var(--font-size-subheadline);
  color: var(--text-secondary);
}

.money-row input {
  flex: 1 1 auto;
  min-width: 0;
  height: 36px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-color);
  background: var(--bg-color);
  color: var(--text-primary);
  font-size: var(--font-size-subheadline);
  outline: none;
}



.money-tip {
  margin: 4px 0 12px;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  line-height: 1.6;
}

.money-submit {
  width: 100%;
  height: 40px;
  border-radius: calc(var(--radius-md) - 2px);
  background: var(--primary-color);
  color: #fff;
  font-size: var(--font-size-subheadline);
  font-weight: 600;
}

.money-submit:disabled {
  opacity: 0.6;
}

.composer-field > .chat-input { flex-shrink: 1; flex: 1; min-width: 0; min-height: 44px; height: 44px; max-height: 120px; padding: 10px 8px 10px 16px; border: 0; border-radius: var(--radius-2xl); font-size: 16px; line-height: 24px; color: var(--text-primary); background: transparent; resize: none; font-family: inherit; box-sizing: border-box; outline: none; }

.send-btn { display: flex; align-items: center; justify-content: center; width: 44px; min-width: 44px; min-height: 44px; padding: 0; border-radius: 50%; background: transparent; }
.send-glyph { display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 50%; background: var(--ci-action-fill); color: var(--ci-action-text, #fff); transition: transform var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard); }
.send-btn:disabled { opacity: 1; cursor: default; }
.send-btn:disabled .send-glyph { color: var(--text-secondary); background: var(--ci-control-fill, rgba(120, 120, 128, .12)); }
.send-btn:not(:disabled):active .send-glyph { transform: scale(.9); }
/* 发送成功的一次轻弹：只动图标，不动输入框和布局，像把纸飞机轻轻推出去 */
.send-btn--pulse .send-glyph {
  animation: send-glyph-pop var(--duration-normal, 240ms) var(--ease-spring, ease-out);
}
@keyframes send-glyph-pop {
  0% { transform: scale(.86); opacity: .7; }
  55% { transform: scale(1.12); opacity: 1; }
  100% { transform: scale(1); opacity: 1; }
}
@media (prefers-reduced-motion: reduce) { .send-btn--pulse .send-glyph { animation: none; } }
[data-no-motion='true'] .composer-popover-enter-active, [data-no-motion='true'] .composer-popover-leave-active { transition: none; transform: none; }
@media (prefers-reduced-motion: reduce) { .composer-popover-enter-active, .composer-popover-leave-active, .send-glyph { transition: none; transform: none; } }

/* Context Menu */
.context-menu-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  z-index: 3000;
}

.context-menu-popup {
  position: fixed;
  background: var(--card-bg);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg);
  border: 1px solid var(--border-color);
  padding: 6px 0;
  min-width: 160px;
  z-index: 3001;
}

.ctx-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 10px 16px;
  font-size: var(--font-size-footnote);
  color: var(--text-primary);
  text-align: left;
  transition: background var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.ctx-item:hover {
  background: var(--bg-color);
}

.ctx-item:active {
  background: var(--border-color);
}

.ctx-item i {
  width: 16px;
  text-align: center;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.ctx-item-danger {
  color: var(--danger-color);
}

.ctx-item-danger i {
  color: var(--danger-color);
}

/* Reaction Picker */
.reaction-picker-popup {
  position: fixed;
  background: var(--card-bg);
  border-radius: var(--radius-pill);
  box-shadow: var(--shadow-lg);
  border: 1px solid var(--border-color);
  padding: 6px 8px;
  display: flex;
  gap: 4px;
  z-index: 3001;
}

.reaction-pick-btn {
  min-width: 44px;
  min-height: 44px;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-title2);
  border-radius: 50%;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.reaction-pick-btn:hover {
  background: var(--bg-color);
}

.reaction-pick-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

/* Modal */
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: rgba(0, 0, 0, 0.4);
  backdrop-filter: var(--glass-blur-overlay);
  -webkit-backdrop-filter: var(--glass-blur-overlay);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2000;
}

.modal-card {
  width: 400px;
  background: var(--card-bg);
  border-radius: var(--radius-md);
  padding: 28px;
  box-shadow: var(--shadow-xl);
}

.modal-title {
  font-size: var(--font-size-subheadline);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  margin-bottom: 20px;
}

.modal-desc {
  font-size: var(--font-size-footnote);
  color: var(--text-secondary);
  margin-bottom: 16px;
  line-height: 1.5;
}

.form-group {
  margin-bottom: 16px;
}

.form-input {
  width: 100%;
  min-height: 44px;
  height: 44px;
  padding: 0 14px;
  border: 0.5px solid var(--separator-color);
  border-radius: var(--radius-md);
  font-size: var(--font-size-body);
  color: var(--text-primary);
  background: var(--bg-color);
  transition: border-color var(--duration-normal) var(--ease-standard);
}



.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 20px;
}

.btn-cancel {
  min-height: 44px;
  padding: 10px 20px;
  border-radius: var(--radius-md);
  font-size: var(--font-size-body);
  color: var(--text-secondary);
  background: var(--bg-color);
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.btn-cancel:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.btn-confirm {
  min-height: 44px;
  padding: 10px 20px;
  border-radius: var(--radius-md);
  font-size: var(--font-size-body);
  font-weight: var(--font-weight-semibold);
  color: #FFFFFF;
  background: var(--ci-action-fill);
  transition: background var(--duration-normal) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.btn-confirm:hover {
  background: var(--primary-hover);
}

.btn-confirm:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.btn-confirm:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-confirm-danger {
  background: var(--danger-color);
}

.btn-confirm-danger:hover {
  background: var(--danger-color);
}

.btn-cancel-sm,
.btn-confirm-sm {
  min-height: 44px;
  padding: 8px 16px;
  border-radius: var(--radius-md);
  font-size: var(--font-size-footnote);
  transition: transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.btn-cancel-sm:active,
.btn-confirm-sm:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.btn-cancel-sm {
  color: var(--text-secondary);
  background: var(--bg-color);
}

.btn-confirm-sm {
  color: #FFFFFF;
  background: var(--ci-action-fill);
  font-weight: 600;
}

.btn-confirm-sm:hover {
  background: var(--primary-hover);
}

/* Member select */
.member-select-label {
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--text-primary);
  margin-bottom: 10px;
}

.member-search-input {
  width: 100%;
  margin-bottom: 10px;
}

.selected-count {
  color: var(--text-secondary);
  font-weight: 400;
}

.member-select-list {
  max-height: 240px;
  overflow-y: auto;
  border: 0.5px solid var(--separator-color);
  border-radius: var(--radius-md);
  padding: 8px;
}

.member-select-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  min-height: 44px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.member-select-item:hover,
.member-select-item.is-active {
  background: var(--bg-color);
}
/* 键盘高亮只加一圈内描边，不改尺寸/圆角，观感与鼠标悬停一致 */
.member-select-item.is-active {
  box-shadow: inset 0 0 0 1px var(--border-color);
}

.mention-hint {
  margin: 8px 2px 0;
  font-size: 12px;
  color: var(--text-tertiary, var(--text-secondary));
}

.member-select-item:active {
  background: var(--border-color);
}

.member-select-item input[type="checkbox"] {
  width: 16px;
  height: 16px;
  accent-color: var(--primary-color);
  flex-shrink: 0;
}

.member-select-item-clickable {
  cursor: pointer;
  width: 100%;
  text-align: left;
  font: inherit;
  color: inherit;
}

.member-select-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--ci-action-fill);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: #FFFFFF;
  flex-shrink: 0;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif;
}

.member-select-name {
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}

.empty-hint {
  text-align: center;
  padding: 24px 0;
  color: var(--text-tertiary);
  font-size: var(--font-size-sm);
}

/* Trailing inspector: only the shell uses the shared glass material. */
.settings-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1500;
  background: rgba(0, 0, 0, 0.12);
}

.settings-panel {
  position: absolute;
  top: 8px;
  right: 8px;
  bottom: 8px;
  width: 360px;
  max-width: calc(100% - 16px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: var(--text-primary);
  background: var(--ci-glass-fill);
  border: 0.5px solid var(--separator-color);
  border-radius: var(--radius-2xl);
  box-shadow: var(--ci-glass-shadow);
  backdrop-filter: blur(var(--ci-glass-blur));
  -webkit-backdrop-filter: blur(var(--ci-glass-blur));
}
.settings-panel:focus { outline: none; }

.settings-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px 8px 20px;
  border-bottom: 0.5px solid var(--separator-color);
  flex-shrink: 0;
}

.settings-heading {
  font-size: var(--font-size-body);
  font-weight: 600;
}

.settings-title {
  margin: 0;
  font-size: 22px;
  line-height: 1.3;
  font-weight: var(--font-weight-semibold);
  overflow-wrap: anywhere;
}

.settings-summary {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 16px 8px 24px;
  text-align: center;
}

.settings-summary-avatar {
  border-radius: 50%;
  overflow: hidden;
  flex-shrink: 0;
  margin-bottom: 12px;
}

.settings-public-avatar {
  width: 64px;
  height: 64px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--primary-color);
  background: var(--ci-control-fill, var(--bg-color));
}

.settings-summary-detail {
  margin: 5px 0 0;
  font-size: var(--font-size-footnote);
  line-height: 1.4;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}

.settings-summary-detail.online { color: var(--success-color); }

.settings-close {
  min-width: 44px;
  min-height: 44px;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: var(--text-secondary);
  background: transparent;
  transition: background var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.settings-close:hover { background: var(--ci-control-fill, var(--bg-color)); }
.settings-close:active { opacity: 0.7; }

.settings-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 8px 20px max(20px, env(safe-area-inset-bottom));
}

.settings-section { margin: 0 0 24px; }

.settings-section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 0;
  padding: 0 0 8px;
  font-size: var(--font-size-footnote);
  font-weight: 500;
  color: var(--text-secondary);
}

.settings-list {
  border-top: 0.5px solid var(--separator-color);
  border-bottom: 0.5px solid var(--separator-color);
}

.settings-list > * + *,
.member-item + .member-item { border-top: 0.5px solid var(--separator-color); }

.settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 52px;
  gap: 12px;
  padding: 4px 0;
}

.settings-row-label {
  flex: 1;
  min-width: 0;
  font-size: var(--font-size-body);
  color: inherit;
}

.settings-row-value {
  max-width: 48%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--font-size-footnote);
  color: var(--text-secondary);
}

.settings-chevron {
  margin-left: auto;
  flex-shrink: 0;
  color: var(--text-tertiary);
}

.settings-panel button:focus,
.settings-panel input:focus,
.settings-panel textarea:focus,
.member-select-item-clickable:focus {
  outline: 2px solid var(--primary-color);
  outline-offset: -2px;
}

.member-list { margin: 0; }

.member-item {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 52px;
  padding: 6px 0;
}

.member-avatar-wrap { position: relative; flex-shrink: 0; }

.member-online-dot {
  position: absolute;
  bottom: 0;
  right: 0;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--success-color);
  border: 2px solid var(--card-bg);
}

.member-name {
  flex: 1;
  min-width: 0;
  font-size: var(--font-size-body);
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.member-role {
  flex-shrink: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-secondary);
}

.member-kick-btn {
  min-width: 44px;
  min-height: 44px;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: var(--text-secondary);
  background: transparent;
}

.member-kick-btn:hover { color: var(--danger-color); }

.group-name-edit-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 0;
}

.group-name-edit-input,
.announcement-textarea {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 10px;
  border: 0.5px solid var(--separator-color);
  border-radius: var(--radius-sm);
  font: inherit;
  color: var(--text-primary);
  background: var(--bg-color);
}

.announcement-textarea { resize: vertical; line-height: 1.5; }
.announcement-display { background: transparent; }
.announcement-display .settings-action-btn { border-top: 0.5px solid var(--separator-color); }

.announcement-content {
  padding: 12px 0;
  font-size: var(--font-size-footnote);
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.announcement-empty {
  padding: 12px 0;
  font-size: var(--font-size-footnote);
  color: var(--text-secondary);
}

.announcement-editor { padding: 12px 0; }

.announcement-editor-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}

.settings-panel .btn-cancel-sm,
.settings-panel .btn-confirm-sm { min-height: 44px; }

.settings-remark-input {
  flex: 1;
  min-width: 0;
  max-width: 52%;
  min-height: 44px;
  padding: 4px 8px;
  text-align: right;
  font-size: var(--font-size-footnote);
  color: var(--text-primary);
  background: transparent;
  border: 0.5px solid transparent;
  border-radius: var(--radius-sm);
}

.sidebar-search-bar {
  padding: 8px 12px;
  border-bottom: 0.5px solid var(--separator-color);
}

/* Toggle switch - iOS standard 51x31 */
.toggle-switch {
  position: relative;
  display: inline-block;
  width: 51px;
  height: 31px;
  flex-shrink: 0;
}

.toggle-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle-slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(120, 120, 128, 0.16);
  border-radius: var(--radius-pill);
  transition: background var(--duration-normal) var(--ease-standard);
}

.toggle-slider:before {
  position: absolute;
  content: "";
  height: 27px;
  width: 27px;
  left: 2px;
  bottom: 2px;
  background-color: #FFFFFF;
  border-radius: 50%;
  transition: transform var(--duration-normal) var(--ease-standard);
  box-shadow: var(--shadow-md);
}

.toggle-switch input:checked + .toggle-slider {
  background: var(--success-color);
}

.toggle-switch input:checked + .toggle-slider:before {
  transform: translateX(20px);
}

/* Full-width list rows, never individual action cards. */
.settings-action-btn,
.settings-danger-btn {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 52px;
  margin: 0;
  padding: 10px 0;
  border-radius: 0;
  color: var(--text-primary);
  background: transparent;
  text-align: left;
  font-size: var(--font-size-footnote);
  transition: background var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.settings-danger-btn { color: var(--danger-color); }
.settings-action-btn:hover,
.settings-danger-btn:hover { background: var(--ci-control-fill, var(--bg-color)); }
.settings-action-btn:active,
.settings-danger-btn:active { opacity: 0.7; }

/* The transparent switch input keeps a real hit box for Tab and focusDialog. */
.settings-panel .toggle-switch { height: 44px; }

.settings-panel .toggle-switch input {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  z-index: 1;
  cursor: pointer;
}

.settings-panel .toggle-slider { top: 6px; bottom: 7px; }
.settings-panel .toggle-switch input:focus + .toggle-slider {
  outline: 2px solid var(--primary-color);
  outline-offset: 3px;
}

/* 保持祖先 opacity=1；否则浏览器建立新的 backdrop root，运动中反而透出未模糊文字。 */
.chat-inspector-enter-active { transition: background-color var(--duration-normal) var(--ease-decelerate); }
.chat-inspector-enter-active .settings-panel { transition: transform var(--duration-normal) var(--ease-decelerate); }
.chat-inspector-leave-active { transition: background-color var(--duration-fast) var(--ease-accelerate); pointer-events: none; }
.chat-inspector-leave-active .settings-panel { transition: transform var(--duration-fast) var(--ease-accelerate); pointer-events: none; }
.settings-overlay.chat-inspector-enter,
.settings-overlay.chat-inspector-leave-to { background-color: transparent; }
.chat-inspector-enter .settings-panel,
.chat-inspector-leave-to .settings-panel { transform: translateX(100%); }

@media (max-width: 600px) {
  .settings-panel {
    top: auto;
    right: 0;
    bottom: 0;
    left: 0;
    width: 100%;
    max-width: 100%;
    max-height: calc(100% - 16px);
    border-radius: var(--radius-2xl) var(--radius-2xl) 0 0;
  }

  .settings-overlay { background: rgba(0, 0, 0, 0.24); }
  .chat-inspector-enter .settings-panel,
  .chat-inspector-leave-to .settings-panel { transform: translateY(100%); }
}

@media (prefers-reduced-motion: reduce) {
  .chat-inspector-enter-active,
  .chat-inspector-leave-active,
  .chat-inspector-enter-active .settings-panel,
  .chat-inspector-leave-active .settings-panel { transition: none; }
}

/* Header actions */
.chat-header-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

/* Typing indicator */
.typing-indicator {
  font-size: var(--font-size-caption);
  font-weight: 400;
  color: var(--text-secondary);
  animation: typing-pulse 1.5s ease-in-out infinite;
}

@keyframes typing-pulse {
  0%, 100% { opacity: 0.6; }
  50% { opacity: 1; }
}

/* Search bar */
.chat-search-bar {
  position: absolute;
  top: 76px;
  left: 16px;
  right: 16px;
  z-index: 6;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  box-sizing: border-box;
  padding: 6px;
  border-radius: var(--ci-radius-panel);
}
.search-input-wrap { flex: 1 1 160px; min-width: 0; display: flex; align-items: center; padding-left: 12px; min-height: 44px; background: transparent; border: 0; border-radius: var(--radius-2xl); }
.search-input-icon { margin-right: 8px; color: var(--text-secondary); flex-shrink: 0; }
.search-input { flex: 1; min-width: 0; width: 100%; height: 44px; border: 0; background: transparent; font-size: 16px; color: var(--text-primary); outline: none; }

.search-nav { display: flex; align-items: center; flex-shrink: 0; margin-left: auto; }
.search-nav-count { min-width: 48px; padding: 0 4px; color: var(--text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; text-align: center; }
.search-nav-btn { display: flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; padding: 0; border-radius: 50%; background: transparent; color: var(--text-primary); }
.search-nav-btn:hover:not(:disabled), .search-clear:hover { background: var(--ci-control-fill, rgba(120, 120, 128, .12)); }
.search-nav-btn:disabled { opacity: .35; cursor: default; }
.search-clear { display: flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; padding: 0; border-radius: 50%; color: var(--text-secondary); flex-shrink: 0; }
.search-close-btn { min-width: 56px; min-height: 44px; padding: 0 12px; border-radius: var(--radius-2xl); color: var(--text-primary); font-size: 15px; background: transparent; flex-shrink: 0; }
.search-close-btn:hover { background: var(--ci-control-fill, rgba(120, 120, 128, .12)); }
@media (max-width: 440px) { .chat-search-bar { left: 12px; right: 12px; } .search-input-wrap { flex-basis: calc(100% - 64px); } .search-close-btn { order: 1; } .search-nav { order: 2; width: 100%; justify-content: flex-end; } }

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
  font-size: var(--font-size-caption);
  color: var(--danger-color);
  white-space: nowrap;
  flex-shrink: 0;
  font-weight: 500;
}

/* Announcement Popup Modal */
.announcement-popup-modal {
  max-width: 400px;
}

.announcement-popup-content {
  max-height: 200px;
  overflow-y: auto;
  font-size: var(--font-size-body);
  color: var(--text-primary);
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  background: var(--bg-color);
  border-radius: var(--radius-md);
  padding: 14px;
}

.forward-modal-card {
  max-width: 420px;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
}

.forward-preview-card {
  background: var(--bg-color);
  border-radius: var(--radius-md);
  padding: 12px 14px;
  margin-bottom: 14px;
  border-left: 3px solid var(--primary-color);
}

.forward-preview-type {
  font-size: var(--font-size-caption2);
  color: var(--primary-color);
  font-weight: 600;
  margin-bottom: 4px;
}

.forward-preview-title {
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 4px;
}

.forward-preview-content {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.forward-target-list {
  flex: 1;
  overflow-y: auto;
  max-height: 300px;
  margin: 0 -8px;
  padding: 0 8px;
}

.forward-target-section {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  font-weight: 600;
  padding: 8px 4px 4px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.forward-target-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 8px;
  min-height: 44px;
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.forward-target-item:hover {
  background: var(--bg-color);
}

.forward-target-item:active {
  background: var(--border-color);
}

.forward-target-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: #FFFFFF;
  background: var(--card-bg);
  flex-shrink: 0;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif;
}

.forward-target-info {
  flex: 1;
  min-width: 0;
}

.forward-target-name {
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  font-weight: 500;
}

.forward-target-desc {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.online-desc {
  color: var(--success-color);
}

.cc-badge {
  display: inline-block;
  font-size: var(--font-size-caption2);
  font-weight: 600;
  color: #FFFFFF;
  background: var(--ci-action-fill);
  border-radius: var(--radius-xs);
  padding: 1px 5px;
  margin-left: 6px;
  vertical-align: middle;
  line-height: 1.4;
}

.class-group-badge {
  display: inline-block;
  font-size: var(--font-size-caption2);
  font-weight: 600;
  color: #7c3900;
  background: #fff0d6;
  border-radius: var(--radius-xs);
  padding: 1px 5px;
  margin-left: 6px;
  vertical-align: middle;
  line-height: 1.4;
}

.remote-count {
  color: var(--primary-color);
}

/* Landscape tablet optimization —— 侧栏几何随 iOS 27 规格(320/行 44/pill),
   不再压缩;仅保留消息区/输入区的本地密度调整 */
@media (min-width: 1024px) and (orientation: landscape) {
  /* 宽屏侧栏常驻，当前会话在侧栏已高亮；中央标题胶囊与它重复且会压在消息上，隐去。
     窄屏侧栏变抽屉时才显示，保留上下文。 */
  .chat-title-float { display: none; }
  .chat-messages { padding: calc(var(--ios27-safearea-top, 24px) + var(--ios27-space-2, 8px) + 48px + var(--ios27-space-3, 12px)) 20px 16px; }
  .chat-input-area { padding: 0; }
}

/* ===== 竖屏 / 窄屏适配 =====
   竖屏下横向空间受限、纵向充裕：会话列表由固定侧栏改为覆盖式抽屉，
   主区占满整宽，避免 300px 侧栏挤压消息区。宽屏（横屏平板 / 桌面）行为不变。 */
.sidebar-overlay {
  display: none;
}

/* 抽屉开关按钮仅在竖屏 / 窄屏出现 */
.sidebar-toggle {
  display: none;
  margin-right: 4px;
}

@media (max-width: 768px), (orientation: portrait) and (max-width: 1024px) {
  .chat-sidebar {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 100;
    width: min(var(--ios27-sidebar-width, 320px), 84vw);
    transform: translateX(-110%);
    visibility: hidden;
    pointer-events: none;
    transition: transform var(--duration-normal) var(--ease-standard), box-shadow var(--duration-normal) var(--ease-standard), visibility 0s linear var(--duration-normal);
  }

  .chat-sidebar.sidebar-open {
    transform: translateX(0);
    visibility: visible;
    pointer-events: auto;
    transition-delay: 0s;
    box-shadow: var(--shadow-lg);
  }

  .chat-back-float {
    z-index: 105;
  }

  .sidebar-toggle {
    display: flex;
  }

  .sidebar-overlay {
    display: block;
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 99;
    background: rgba(0, 0, 0, 0.28);
  }

  .chat-main {
    width: 100%;
  }

  .chat-title-float {
    height: 44px;
    padding: 0 14px;
    max-width: calc(100% - 252px);
    min-width: 0;
  }

  .chat-messages {
    padding: 76px 16px 16px;
  }

  .chat-input-area { padding: 0; }
}

/* ===== 聊天内全屏支付（转账 / 红包 / 开红包） ===== */
.pay-form {
  max-width: 560px;
  margin: 0 auto;
  padding: 18px 22px 26px;
}
/* 当前红包封提示条：一行小字 + 一枚封色小样，「换封」去装扮页 */
.pk-skin-tip {
  display: flex;
  align-items: center;
  margin-bottom: 14px;
  padding: 8px 12px;
  border-radius: calc(var(--radius-md) - 2px);
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  cursor: pointer;
}
.pk-skin-tip:active { transform: scale(0.99); }
.pk-skin-swatch {
  width: 22px;
  height: 22px;
  border-radius: calc(var(--radius-sm) - 2px);
  margin-right: 9px;
  background: linear-gradient(180deg, var(--pk-c1, #E15043), var(--pk-c2, #C43A2E));
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08);
}
.pk-skin-name { font-size: 12px; color: var(--text-secondary); }
.pk-skin-change {
  margin-left: auto;
  display: flex;
  align-items: center;
  font-size: 12px;
  color: #C9922E;
}
.pk-skin-change i { margin-left: 3px; font-size: 9px; }
.pay-amount {
  display: flex;
  align-items: flex-end;
  padding: 16px 0 12px;
  border-bottom: 1px solid var(--border-color);
}
.pay-currency {
  margin-right: 8px;
  font-size: 26px;
  font-weight: 600;
  color: var(--text-primary);
}
/* 收款单详情：摘要与「学元」单位（聊天页原生卡片没有这套类） */
.ct-summary { padding: 10px 0 2px; }
.ct-summary-title { font-size: 20px; font-weight: 700; color: var(--text-primary); }
.ct-summary-sub { margin-top: 4px; font-size: 12px; color: var(--text-secondary); }
.pay-unit { margin-left: 6px; padding-bottom: 4px; font-size: 14px; color: var(--text-secondary); }
.pay-amount-input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  font-size: 40px;
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.pay-amount--packet .pay-currency,
.pay-amount--packet .pay-amount-input { color: #D93B32; }
.pay-row {
  display: flex;
  align-items: center;
  padding: 13px 0;
  border-bottom: 1px solid var(--border-color);
}
.pay-row > span {
  flex: 0 0 64px;
  font-size: var(--font-size-subheadline);
  color: var(--text-secondary);
}
.pay-row input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  font-size: var(--font-size-subheadline);
  color: var(--text-primary);
  text-align: right;
}
.pay-hint {
  margin: 14px 0 18px;
  font-size: 11px;
  line-height: 1.7;
  color: var(--text-tertiary);
}
.pay-primary {
  width: 100%;
  height: 46px;
  border-radius: var(--radius-md);
  background: #07C160;
  color: #fff;
  font-size: 16px;
  font-weight: 600;
}
.pay-primary:disabled { opacity: 0.6; }
.pay-primary--packet { background: #E4574F; }
.pay-secondary {
  width: 100%;
  height: 44px;
  margin-bottom: 10px;
  border-radius: var(--radius-md);
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  color: var(--text-primary);
  font-size: 15px;
}

/* 红包领取记录 */
.pk-detail {
  padding: 18px 20px 28px;
  min-height: 100%;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
}
.pk-detail-head {
  text-align: center;
  padding: 10px 0 18px;
  border-bottom: 1px solid var(--separator-color);
}
.pk-detail-note { font-size: 18px; font-weight: 600; color: var(--text-primary); }
.pk-detail-sub { margin-top: 6px; font-size: var(--font-size-footnote); color: var(--text-secondary); }
.pk-detail-total { margin-top: 4px; font-size: var(--font-size-footnote); color: #E4574F; }
.pk-detail-list { flex: 1; padding-top: 6px; }
.pk-detail-row {
  display: flex;
  align-items: center;
  padding: 12px 2px;
  border-bottom: 1px solid var(--separator-color);
}
.pk-detail-avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: #FBE4B8;
  color: #9A6A12;
  font-size: 15px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.pk-detail-name {
  flex: 1;
  min-width: 0;
  margin-left: 10px;
  font-size: 15px;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pk-detail-name em {
  margin-left: 6px;
  padding: 1px 5px;
  border-radius: var(--radius-xs);
  background: rgba(47, 124, 246, 0.12);
  color: #2F7CF6;
  font-size: 11px;
  font-style: normal;
}
/* 手气最佳：领完揭晓。金渐变 pill + 皇冠，最佳者的头像圈也换上金描边——
   拆红包页那枚金印的延伸：谁是「学」字印认定的赢家，一眼可见。 */
.pk-best {
  background: linear-gradient(165deg, #FFD876 0%, #F0B23E 60%, #D0961F 100%) !important;
  color: #6B3508 !important;
  font-weight: 600;
  padding: 1px 7px !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45), 0 1px 3px rgba(208, 150, 31, 0.3);
}
.pk-best i { margin-right: 3px; font-size: 10px; }
.pk-detail-row.pk-best-row .pk-detail-avatar {
  background: radial-gradient(circle at 34% 28%, #FFF2C8 0%, #FFD876 40%, #F0B23E 75%, #D0961F 100%);
  color: #6B3508;
  box-shadow: inset 0 0 0 1.5px rgba(166, 106, 14, 0.4);
}
.pk-detail-name em.pending-tag {
  background: rgba(120, 128, 140, 0.14);
  color: var(--text-tertiary, #8a8f98);
}
.pk-detail-amount { font-size: 15px; font-weight: 600; color: #E4574F; }
/* 收款单里的金额是「每人应付」而非红包收入，用中性色，避免误读成支出 */
.collect-detail-row .pk-detail-amount { color: var(--text-primary); }
.pk-detail-empty { padding: 46px 0; text-align: center; color: var(--text-tertiary); font-size: 14px; }
.pk-detail-foot { padding-top: 14px; text-align: center; color: var(--text-tertiary); font-size: 12px; }

.pay-result {
  padding: 52px 26px 26px;
  text-align: center;
}
.pay-result-icon {
  width: 64px;
  height: 64px;
  margin: 0 auto 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(7, 193, 96, 0.12);
  color: #07C160;
  font-size: 26px;
}
.pay-result-icon.fail {
  background: rgba(228, 87, 79, 0.12);
  color: #E4574F;
}
.pay-result-amount {
  font-size: 34px;
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.pay-result-text {
  margin: 10px 0 28px;
  font-size: var(--font-size-footnote);
  line-height: 1.7;
  color: var(--text-secondary);
}

/* ===== 学元红包 · 拆红包页 =====
   一套独立的红金视觉：绒面纸红（三层渐变 + 纸噪点 + 暗角），
   红包封是一张实体封，中央一枚「学」字金印——金印就是品牌，
   按下方的「拆」钮是同一枚印的放大。红里只允许金和墨褐，
   绿色（成功语义）在这里不出现。 */
.open-pk {
  --rg-hi: #E8564C;
  --rg-mid: #C93A2F;
  --rg-deep: #A2271F;
  --gold-hi: #FFF2C8;
  --gold: #FFD876;
  --gold-mid: #F0B23E;
  --gold-deep: #D0961F;
  --gold-line: #A66A0E;
  --ink: #7A3A0C;
  position: relative;
  min-height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 44px 24px;
  box-sizing: border-box;
  background:
    radial-gradient(120% 90% at 50% 0%, var(--pk-c1, #E8564C) 0%, var(--pk-c2, #C93A2F) 46%, var(--pk-deep, #A2271F) 100%);
  color: #fff;
  overflow: hidden;
}
/* 纸噪点：一层极淡的 feTurbulence，让红底有「绒面纸」的纤维感 */
.open-pk::before {
  content: '';
  position: absolute;
  top: 0; right: 0; bottom: 0; left: 0;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)' opacity='0.55'/%3E%3C/svg%3E");
  opacity: 0.05;
  pointer-events: none;
}
/* 暗角：四周往里收一点，光留在中央 */
.open-pk::after {
  content: '';
  position: absolute;
  top: 0; right: 0; bottom: 0; left: 0;
  background: radial-gradient(90% 70% at 50% 42%, rgba(0, 0, 0, 0) 55%, rgba(70, 10, 6, 0.32) 100%);
  pointer-events: none;
}

/* 红包封：实体封套。金线封口 + 中央金印 + 祝福语竖排。 */
.open-pk-pack {
  position: relative;
  z-index: 1;
  width: 216px;
  padding: 26px 20px 34px;
  border-radius: calc(var(--radius-lg) - 2px) calc(var(--radius-lg) - 2px) calc(var(--radius-md) - 2px) calc(var(--radius-md) - 2px);
  background: linear-gradient(168deg, var(--pk-c1, #DE4638) 0%, var(--pk-c2, #C93A2F) 58%, var(--pk-deep, #B83228) 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.16),
    inset 0 -10px 24px rgba(90, 12, 8, 0.28),
    0 18px 40px rgba(70, 8, 5, 0.38);
  text-align: center;
}
/* 封口盖：上 40% 是压深一号的红，底缘一道金线 —— 传统封的翻盖缝 */
.pack-flap {
  position: absolute;
  top: 0; left: 0; right: 0;
  height: 42%;
  border-radius: 14px 14px 46% 46% / 14px 14px 22% 22%;
  background: linear-gradient(180deg, var(--pk-c1, #E4544A) 0%, var(--pk-c2, #CE3E33) 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.18),
    0 2px 0 rgba(166, 106, 14, 0.55),
    0 5px 10px rgba(90, 12, 8, 0.2);
}
/* 金印：封的灵魂。「学」字圆章，压线双环 + 顶光。 */
.pack-seal {
  position: relative;
  z-index: 2;
  width: 54px;
  height: 54px;
  margin: 10px auto 0;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: radial-gradient(circle at 34% 28%, var(--gold-hi) 0%, var(--gold) 38%, var(--gold-mid) 70%, var(--gold-deep) 100%);
  box-shadow:
    inset 0 0 0 2px rgba(166, 106, 14, 0.4),
    inset 0 -3px 6px rgba(166, 106, 14, 0.3),
    0 3px 8px rgba(90, 20, 4, 0.3);
}
.pack-seal span {
  font-size: 24px;
  font-weight: 700;
  line-height: 1;
  color: var(--ink);
  text-shadow: 0 1px 0 rgba(255, 240, 190, 0.6);
}
.pack-greet {
  position: relative;
  z-index: 2;
  margin-top: 16px;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: 2px;
  color: var(--pk-ink, #FFEDCB);
  text-shadow: 0 1px 2px rgba(90, 12, 8, 0.4);
}
.pack-from {
  position: relative;
  z-index: 2;
  margin-top: 7px;
  font-size: 12px;
  color: var(--pk-ink, rgba(255, 237, 203, 0.72));
  opacity: 0.75;
  letter-spacing: 0.5px;
}

/* 「拆」钮：与金印同构的放大版，探出封底一截。
   呼吸光环用独立伪元素画（不挤按钮自己的 box-shadow）。 */
.open-pk-btn {
  position: relative;
  z-index: 3;
  width: 104px;
  height: 104px;
  margin-top: -22px;
  border-radius: 50%;
  background: radial-gradient(circle at 34% 28%, var(--gold-hi) 0%, var(--gold) 36%, var(--gold-mid) 68%, var(--gold-deep) 100%);
  box-shadow:
    inset 0 0 0 3px rgba(166, 106, 14, 0.35),
    inset 0 3px 8px rgba(255, 255, 255, 0.5),
    inset 0 -6px 12px rgba(166, 106, 14, 0.32),
    0 12px 30px rgba(70, 8, 5, 0.42);
  animation: open-pk-glow 2.6s ease-in-out infinite;
}
.open-pk-btn-face {
  display: block;
  font-size: 34px;
  font-weight: 800;
  color: var(--ink);
  text-shadow: 0 1px 0 rgba(255, 240, 190, 0.7);
  line-height: 104px;
}
/* 呼吸光环：一层柔光向外推，缓慢、克制 */
@keyframes open-pk-glow {
  0%, 100% { box-shadow:
    inset 0 0 0 3px rgba(166, 106, 14, 0.35),
    inset 0 3px 8px rgba(255, 255, 255, 0.5),
    inset 0 -6px 12px rgba(166, 106, 14, 0.32),
    0 12px 30px rgba(70, 8, 5, 0.42),
    0 0 0 0 rgba(255, 216, 118, 0.4); }
  55% { box-shadow:
    inset 0 0 0 3px rgba(166, 106, 14, 0.35),
    inset 0 3px 8px rgba(255, 255, 255, 0.5),
    inset 0 -6px 12px rgba(166, 106, 14, 0.32),
    0 12px 30px rgba(70, 8, 5, 0.42),
    0 0 0 22px rgba(255, 216, 118, 0); }
}
.open-pk-btn:active { animation-play-state: paused; transform: scale(0.96); }
.open-pk-btn:disabled { opacity: 0.8; animation: none; }

/* ===== 学元红包 · 拆开之后（结果页 party 态） =====
   顶部一枚翻开的红包封：盖朝天翻，露出内里的金衬里，
   金币与金屑从封口爆出。金额用印金渐变字 + 滚动到面额。
   只动 transform/opacity —— 平板 Chrome 80 上不掉帧。 */
.pay-result--party {
  position: relative;
  overflow: hidden;
  padding-top: 40px;
}
.party-pack {
  position: relative;
  z-index: 1;
  width: 158px;
  height: 118px;
  margin: 0 auto 6px;
  perspective: 400px;
}
/* 封袋：内里是金衬里——钱就是从这个口袋里出来的 */
.party-pack-pocket {
  position: absolute;
  left: 6px; right: 6px; bottom: 0;
  height: 86px;
  border-radius: calc(var(--radius-md) - 2px) calc(var(--radius-md) - 2px) calc(var(--radius-lg) - 2px) calc(var(--radius-lg) - 2px);
  background: linear-gradient(180deg, var(--pk-c2, #DE4638) 0%, var(--pk-deep, #B83228) 100%);
  box-shadow:
    inset 0 6px 12px rgba(60, 8, 4, 0.42),
    inset 0 -2px 0 rgba(255, 255, 255, 0.08),
    0 10px 26px rgba(0, 0, 0, 0.2);
}
.party-pack-pocket::after {
  content: '';
  position: absolute;
  left: 12px; right: 12px; top: 9px;
  height: 26px;
  border-radius: calc(var(--radius-sm) - 1px);
  background: linear-gradient(180deg, #FFEFC0 0%, #F0B23E 100%);
  box-shadow: inset 0 -2px 4px rgba(166, 106, 14, 0.35);
}
/* 盖：向后上方翘起（不是完全翻过去）——像刚被拆开的瞬间，
   封口金线朝天，金衬里从盖下露出来。金印留在封袋正面。 */
.party-pack-lid {
  position: absolute;
  left: 0; right: 0; top: 0;
  height: 70px;
  transform-origin: 50% 100%;
  border-radius: var(--radius-md) var(--radius-md) calc(var(--radius-sm) - 2px) calc(var(--radius-sm) - 2px);
  background: linear-gradient(180deg, var(--pk-c1, #E4544A) 0%, var(--pk-c2, #CE3E33) 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.18),
    0 6px 14px rgba(90, 12, 8, 0.34);
  animation: pack-lid-open 0.7s cubic-bezier(0.2, 0.9, 0.3, 1.1) 0.1s both;
}
.party-pack-lid::before {
  content: '';
  position: absolute;
  left: 0; right: 0; bottom: 0;
  height: 3px;
  border-radius: calc(var(--radius-xs) - 1px);
  background: linear-gradient(90deg, rgba(166, 106, 14, 0.2), rgba(255, 216, 118, 0.85), rgba(166, 106, 14, 0.2));
}
@keyframes pack-lid-open {
  from { transform: rotateX(14deg); opacity: 0.9; }
  to { transform: rotateX(-52deg); }
}
/* 金印：印在封袋正面下半 —— 「学」字印认了这笔账 */
.party-pack-seal {
  position: absolute;
  left: 50%;
  bottom: 12px;
  width: 42px;
  height: 42px;
  margin-left: -21px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: radial-gradient(circle at 34% 28%, #FFF2C8 0%, #FFD876 38%, #F0B23E 70%, #D0961F 100%);
  box-shadow:
    inset 0 0 0 2px rgba(166, 106, 14, 0.4),
    inset 0 -3px 6px rgba(166, 106, 14, 0.28),
    0 3px 8px rgba(60, 8, 4, 0.36);
  font-size: 19px;
  font-weight: 700;
  color: #7A3A0C;
  text-shadow: 0 1px 0 rgba(255, 240, 190, 0.6);
  z-index: 2;
}

/* 金币雨：铸币质感（高光弧 + 外圈压线 + 内环 + 「学」字铸文），
   从封口袋口爆出、抛物线散落，落点用逐枚变量错开。 */
.gold-rain {
  position: absolute;
  top: 74px;
  left: 50%;
  width: 0;
  height: 0;
  pointer-events: none;
  z-index: 2;
}
.gold-coin {
  position: absolute;
  left: -9px;
  top: -9px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: radial-gradient(circle at 32% 28%, #FFF6D8 0%, #FFD876 40%, #F0B23E 72%, #D0961F 100%);
  box-shadow:
    inset 0 0 0 2px rgba(166, 106, 14, 0.42),
    inset 0 -3px 5px rgba(166, 106, 14, 0.28),
    0 2px 5px rgba(0, 0, 0, 0.16);
  opacity: 0;
  animation: gold-burst 1.5s cubic-bezier(0.22, 0.68, 0.55, 1) forwards;
}
.gold-coin::before {
  content: '';
  position: absolute;
  top: 3px; left: 3px; right: 3px; bottom: 3px;
  border-radius: 50%;
  border: 1px solid rgba(166, 106, 14, 0.4);
  box-sizing: border-box;
}
/* 铸文：币面上的小「学」字 —— 学元的钱，一眼认得出 */
.gold-coin::after {
  content: '学';
  position: absolute;
  top: 0; left: 0; right: 0; bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 8px;
  font-weight: 700;
  color: rgba(146, 92, 8, 0.62);
}
@keyframes gold-burst {
  0% { opacity: 0; transform: translate3d(0, 10px, 0) rotateY(0deg) scale(0.4); }
  12% { opacity: 1; transform: translate3d(calc(var(--gx, 0px) * 0.35), -46px, 0) rotateY(160deg) scale(1); }
  30% { opacity: 1; }
  100% { opacity: 0; transform: translate3d(var(--gx, 0px), var(--gy, 150px), 0) rotateY(540deg) scale(1); }
}
/* 逐枚编排：8 枚小币、稀疏落点、稍慢的节奏 —— 少而轻，撒一把就够，
   堆满屏是给廉价感开门。6 枚飘落淡出 + 2 枚落定。 */
.gold-coin--1  { --gx: -92px;  --gy: 140px; width: 15px; height: 15px; animation-delay: 0.08s; animation-duration: 1.45s; }
.gold-coin--2  { --gx: -44px;  --gy: 190px; width: 17px; height: 17px; animation-delay: 0.2s;  animation-duration: 1.5s; }
.gold-coin--3  { --gx: 4px;    --gy: 150px; width: 14px; height: 14px; animation-delay: 0.02s; animation-duration: 1.4s; }
.gold-coin--4  { --gx: 52px;   --gy: 200px; width: 18px; height: 18px; animation-delay: 0.3s;  animation-duration: 1.55s; }
.gold-coin--5  { --gx: 104px;  --gy: 148px; width: 14px; height: 14px; animation-delay: 0.14s; animation-duration: 1.42s; }
.gold-coin--6  { --gx: 148px;  --gy: 208px; width: 16px; height: 16px; animation-delay: 0.42s; animation-duration: 1.5s; }
/* 落定组：两枚不淡出，散在封袋左右——钱是真的落在这里了（reduced-motion 也留这两枚） */
.gold-coin--7  { --gx: -76px;  --gy: 92px;  width: 18px; height: 18px; animation: gold-land 0.8s cubic-bezier(0.2, 0.9, 0.35, 1.15) 0.55s both; }
.gold-coin--8  { --gx: 88px;   --gy: 104px; width: 15px; height: 15px; animation: gold-land 0.8s cubic-bezier(0.2, 0.9, 0.35, 1.15) 0.7s both; }
@keyframes gold-land {
  0% { opacity: 0; transform: translate3d(0, -18px, 0) rotateY(80deg) scale(0.6); }
  60% { opacity: 1; transform: translate3d(var(--gx, 0px), calc(var(--gy, 90px) + 6px), 0) rotateY(-18deg) scale(1.06); }
  100% { opacity: 1; transform: translate3d(var(--gx, 0px), var(--gy, 90px), 0) rotateY(-30deg) rotateZ(-8deg) scale(1) scaleY(0.94); }
}

/* 金额：印金渐变字，随滚动从 0 涨到面额（JS 驱动 partyAmount） */
.pay-result--party .party-amount {
  font-size: 48px;
  font-weight: 700;
  letter-spacing: -0.5px;
  font-variant-numeric: tabular-nums;
  background: linear-gradient(180deg, #FFDF94 0%, #F0B23E 58%, #C9922E 100%);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  filter: drop-shadow(0 3px 6px rgba(166, 106, 14, 0.28));
  animation: party-amount-pop 0.55s cubic-bezier(0.2, 0.9, 0.3, 1.35) both;
  animation-delay: 0.12s;
}
.pay-result--party .pay-result-text {
  color: var(--text-secondary);
  animation: party-fade 0.5s ease-out both;
  animation-delay: 0.32s;
}
/* 完成钮：红包语境里用印金收尾，绿色（成功语义）不进这条线 */
.pay-primary.party-done {
  background: linear-gradient(165deg, #FFD876 0%, #F0B23E 55%, #D0961F 100%);
  color: #6B3508;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5), 0 6px 16px rgba(208, 150, 31, 0.32);
}
.pay-primary.party-done:active { transform: scale(0.985); }
@keyframes party-amount-pop {
  from { opacity: 0; transform: translateY(16px) scale(0.85); }
  to { opacity: 1; transform: none; }
}
@keyframes party-fade {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: none; }
}
/* 系统开了「减弱动态效果」就全部静止：仪式感不该打扰任何人。
   但落定的三枚金币保留静态散落 —— 不动效，也得让人看见「拆出了钱」。 */
@media (prefers-reduced-motion: reduce) {
  .open-pk-btn { animation: none; }
  .party-pack-lid { animation: none; transform: rotateX(-52deg); }
  .gold-coin { animation-duration: 0.01s; animation-delay: 0s; opacity: 0; }
  .gold-coin--7, .gold-coin--8 {
    animation: none; opacity: 1;
    transform: translate3d(var(--gx, 0px), var(--gy, 90px), 0) rotateY(-30deg) rotateZ(-8deg) scale(1) scaleY(0.94);
  }
  .pay-result--party .party-amount,
  .pay-result--party .pay-result-text { animation: none; }
}

/* 跨班 / 本班 切换（红包表单） */
.scope-seg {
  display: flex;
  margin-left: auto;
  padding: 2px;
  border-radius: calc(var(--radius-sm) + 1px);
  /* 中性灰底：以前是 rgba(255,255,255,.06)，浅色主题下整个分段控件隐形 */
  background: rgba(127, 127, 127, 0.14);
}
.scope-seg button {
  padding: 5px 14px;
  border-radius: calc(var(--radius-sm) - 1px);
  font-size: 12px;
  color: var(--text-secondary);
}
.scope-seg button.active {
  background: #E4574F;
  color: #fff;
  font-weight: 600;
}

/* 选人 / 口令红包（Chrome 80：不用 gap） */
.people-list {
  max-height: 208px;
  overflow-y: auto;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  margin: 8px 0 4px;
}
.people-item {
  display: flex;
  align-items: center;
  width: 100%;
  padding: 10px 12px;
  border-bottom: 1px solid var(--separator-color);
  text-align: left;
}
.people-item:last-child { border-bottom: none; }
.pi-name { font-size: var(--font-size-subheadline); color: var(--text-primary); margin-right: 8px; }
.pi-id {
  flex: 1;
  font-size: 11px;
  color: var(--text-tertiary);
  font-family: 'SF Mono', Menlo, Consolas, monospace;
}
.pi-check { color: #07C160; font-size: 13px; visibility: hidden; }
.people-item.picked { background: rgba(7, 193, 96, 0.1); }
.people-item.picked .pi-check { visibility: visible; }
.people-item.picked .pi-name { color: #07C160; }
.people-empty { padding: 16px 12px; font-size: 12px; color: var(--text-tertiary); text-align: center; }
.pp-id { margin: 0 8px; font-size: 11px; color: var(--text-tertiary); font-family: 'SF Mono', Menlo, Consolas, monospace; }
.pp-change {
  margin-left: auto;
  padding: 4px 10px;
  border-radius: calc(var(--radius-md) - 2px);
  background: rgba(127, 127, 127, 0.14);
  color: var(--text-secondary);
  font-size: 11px;
}
.pkt-pick { border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 10px 12px; margin-bottom: 10px; }
.pp-head { margin-bottom: 4px; font-size: 12px; color: var(--text-secondary); }
.peer-picked {
  display: flex;
  align-items: center;
  margin: 2px 0 6px;
  font-size: 12px;
  color: var(--text-secondary);
}
.peer-picked i { margin-right: 6px; color: #07C160; }
.peer-picked b { color: var(--text-primary); font-weight: 600; }
.cp-cross {
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: calc(var(--radius-xs) + 1px);
  background: rgba(228, 87, 79, 0.2);
  color: #FF8B80;
  font-size: 10px;
}
.pin-mode-link { width: 100%; margin-top: 12px; font-size: var(--font-size-caption); color: var(--primary-color); }

/* 口令红包：拆开页加输入框 */
/* 口令红包：输入框也是红金语言里的东西——金线描边，不用白玻璃 */
.open-pk-phrase { margin-top: 24px; width: 236px; }
.open-pk-phrase input {
  width: 100%;
  height: 44px;
  border-radius: var(--radius-md);
  border: 1px solid rgba(255, 216, 118, 0.5);
  background: rgba(90, 12, 8, 0.22);
  color: #FFEDCB;
  text-align: center;
  font-size: 16px;
  letter-spacing: 1px;
  outline: none;
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.18);
}

.open-pk-phrase input::placeholder { color: rgba(255, 237, 203, 0.55); }
.open-pk-phrase-tip { margin-top: 8px; font-size: 11px; color: rgba(255, 237, 203, 0.65); }
/* 拆开中：点击瞬间开始的等待动效（红包封轻抖 + 金光环 + 呼吸文字）。
   网络在动效背后并行 —— 直领一次 RTT ~300ms，动效还没播完结果就到了。 */
.open-pk--busy .open-pk-pack { animation: open-pk-shake 0.5s ease-in-out infinite; }
@keyframes open-pk-shake {
  0%, 100% { transform: rotate(0deg); }
  25% { transform: rotate(-2.5deg); }
  75% { transform: rotate(2.5deg); }
}
.open-pk-opening { margin-top: 14px; text-align: center; }
.open-pk-opening-ring {
  width: 34px; height: 34px; margin: 0 auto;
  border-radius: 50%;
  border: 2.5px solid rgba(255, 215, 130, 0.25);
  border-top-color: rgba(255, 215, 130, 0.95);
  animation: open-pk-spin 0.8s linear infinite;
}
@keyframes open-pk-spin { to { transform: rotate(360deg); } }
.open-pk-opening-text {
  margin-top: 8px; font-size: 12px; letter-spacing: .5px;
  color: rgba(255, 237, 203, 0.9);
  animation: open-pk-status-pulse 1.2s ease-in-out infinite;
}
/* 补领状态：网络抖动的自动重试反馈（金线小字，不打断红包视觉） */
.open-pk-status {
  margin-top: 12px; font-size: 12px;
  color: rgba(255, 237, 203, 0.9);
  letter-spacing: .5px;
  animation: open-pk-status-pulse 1.2s ease-in-out infinite;
}
@keyframes open-pk-status-pulse {
  0%, 100% { opacity: .55; }
  50% { opacity: 1; }
}

/* ===== 聊天体验 v2：可见的等待 / 错误出口 ===== */
/* 不使用 flex gap：基线 Chrome 80 不支持，间距一律用 margin。 */
.chat-empty-hint { margin-top: 8px; font-size: 12px; opacity: .72; }
.chat-retry-btn {
  margin-top: 14px; min-height: 44px; padding: 0 20px;
  border: none; border-radius: var(--radius-md); cursor: pointer;
  background: var(--primary-color, #4a7cf7); color: #fff; font-size: 14px;
}
.chat-retry-btn:active { transform: scale(.97); }
.no-more-indicator { text-align: center; padding: 10px 0 4px; font-size: 12px; opacity: .5; }
.chat-sidebar-error { color: #e5533d; }
.chat-sidebar-error button {
  margin-left: 8px; min-height: 32px; border: none; background: none;
  color: var(--primary-color, #4a7cf7); cursor: pointer;
}
.bot-typing-row { display: flex; align-items: center; padding: 6px 14px 14px; }
.bot-typing-bubble {
  display: inline-flex; align-items: center;
  background: var(--card-bg, #fff); border-radius: var(--radius-lg); padding: 10px 14px;
  box-shadow: 0 1px 4px rgba(0,0,0,.08);
}
.bot-typing-bubble span {
  width: 6px; height: 6px; margin-right: 5px; border-radius: 50%;
  background: var(--primary-color, #4a7cf7); opacity: .45;
  animation: bot-dot 1.2s infinite ease-in-out;
}
.bot-typing-bubble span:last-child { margin-right: 0; }
.bot-typing-bubble span:nth-child(2) { animation-delay: .18s; }
.bot-typing-bubble span:nth-child(3) { animation-delay: .36s; }
@keyframes bot-dot {
  0%, 60%, 100% { opacity: .3; transform: translateY(0); }
  30% { opacity: 1; transform: translateY(-3px); }
}
.bot-typing-label { margin-left: 10px; font-size: 12px; opacity: .6; }
.ctx-reactions {
  display: flex; align-items: center; justify-content: space-around;
  padding: 6px 4px 8px; border-bottom: 1px solid rgba(127,127,127,.18);
}
.ctx-reaction {
  min-width: 44px; min-height: 44px; border: none; background: transparent;
  font-size: 20px; line-height: 1; cursor: pointer; border-radius: calc(var(--radius-md) - 2px);
}
.ctx-reaction:active { background: rgba(127,127,127,.14); transform: scale(.92); }

/* ===== 转账收款 / 详情（2026-11-27） ===== */
.claim-tr { max-width: 440px; margin: 0 auto; padding: 28px 24px 32px; text-align: center; }
.ctr-ava {
  width: 64px;
  height: 64px;
  margin: 0 auto 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font-size: 25px;
  font-weight: 600;
  color: #fff;
  background: linear-gradient(150deg, #4A90F7, #2F6BE0);
  box-shadow: 0 8px 20px rgba(47, 107, 224, .26);
}
.ctr-ava--out { background: linear-gradient(150deg, #8E99A8, #5F6B7A); box-shadow: 0 8px 20px rgba(80, 92, 108, .22); }
.ctr-title { font-size: 15px; color: var(--ci-secondary-text); }
.ctr-amount {
  margin-top: 8px;
  font-size: 40px;
  line-height: 46px;
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.ctr-amount em { margin-left: 6px; font-style: normal; font-size: 14px; font-weight: 500; color: var(--ci-secondary-text); }
.ctr-memo {
  display: inline-block;
  max-width: 100%;
  margin-top: 12px;
  padding: 8px 14px;
  box-sizing: border-box;
  border-radius: var(--radius-md);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  color: var(--text-primary);
  font-size: 14px;
  overflow-wrap: anywhere;
}
.ctr-meta { margin-top: 10px; font-size: 12px; color: var(--ci-secondary-text); }
.ctr-state {
  display: inline-block;
  margin-top: 12px;
  padding: 3px 12px;
  border-radius: var(--radius-pill);
  font-size: 13px;
  color: var(--ci-secondary-text);
  background: rgba(127, 127, 127, .12);
}
.ctr-state.pending { color: var(--ci-warning-text); background: rgba(208, 138, 23, .16); }
.ctr-state.claimed { color: var(--ci-success-text); background: rgba(32, 112, 72, .12); }
.ctr-hint { margin: 18px 0 20px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.ctr-err { margin: 10px 0 14px; font-size: 13px; color: var(--ci-danger-text); }
.claim-tr .pay-primary { width: 100%; }

/* ===== 群聊：成员搜索 / 多条公告 / 邀请搜索（参考 QQ 的信息结构）===== */
.chat-tool-button { position: relative; }
.settings-unread-dot {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--danger-color);
  box-shadow: 0 0 0 2px var(--card-bg);
}

.member-select-item-rich { align-items: flex-start; }
.member-select-item-rich > input[type="checkbox"] { margin-top: 8px; }
.member-select-text { display: flex; flex-direction: column; min-width: 0; gap: 2px; }
.member-select-meta {
  font-size: var(--font-size-caption1, 12px);
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}
.member-text { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 2px; }
.member-meta {
  font-size: var(--font-size-caption1, 12px);
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}

.announcement-item { padding: 12px 0; }
.announcement-item + .announcement-item { border-top: 0.5px solid var(--separator-color); }
.announcement-item-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.announcement-author { font-size: var(--font-size-footnote); font-weight: 600; color: var(--text-primary); }
.announcement-time { flex-shrink: 0; font-size: 12px; color: var(--text-secondary); }
.announcement-item-content {
  margin-top: 6px;
  font-size: var(--font-size-footnote);
  line-height: 1.6;
  color: var(--text-primary);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.announcement-item-actions { display: flex; gap: 8px; margin-top: 8px; }
.announcement-mini-btn {
  min-height: 32px;
  padding: 0 12px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  color: var(--primary-color);
  background: var(--ci-control-fill, var(--bg-color));
}
.announcement-mini-danger { color: var(--danger-color); }
.announcement-popup-meta {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--text-secondary);
}

/* 完整群聊能力 */
.settings-mini-btn {
  flex-shrink: 0;
  min-height: 32px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  color: var(--primary-color);
  background: var(--ci-control-fill, var(--bg-color));
}
.settings-select {
  min-height: 36px;
  padding: 0 8px;
  border: 0.5px solid var(--separator-color);
  border-radius: var(--radius-sm);
  font: inherit;
  font-size: var(--font-size-footnote);
  color: var(--text-primary);
  background: var(--card-bg);
}
.btn-secondary {
  min-height: 44px;
  padding: 0 14px;
  border-radius: var(--radius-sm);
  font-size: 14px;
  color: var(--primary-color);
  background: var(--ci-control-fill, var(--bg-color));
}
.mention-toggle { font-size: 24px; font-weight: 600; line-height: 1; }
.mention-glyph { transform: translateY(-1px); }
.mention-all-avatar {
  width: 28px; height: 28px; flex-shrink: 0; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  font-size: 13px; color: var(--text-primary); background: var(--ci-control-fill, var(--bg-color));
}
.join-request-item {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 10px 0;
}
.join-request-item + .join-request-item { border-top: 0.5px solid var(--separator-color); }
.join-request-info { display: flex; flex-direction: column; min-width: 0; gap: 2px; }
.join-request-actions { display: flex; gap: 8px; flex-shrink: 0; }
.announcement-readers-summary {
  margin-bottom: 8px;
  font-size: 12px;
  color: var(--text-secondary);
}

/* 卡片消息不可选中/复制：划选、双击选中等路径都拿不到 [[pay:…]] / JSON 内部标记 */
.chat-page ::v-deep .bubble-forward,
.chat-page ::v-deep .pay-card,
.chat-page ::v-deep .bubble-app-card {
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}
</style>
