<template>
  <div class="chat-page">
    <AppNavBar title="聊天">
      <template slot="actions">
        <button class="nav-action-btn" @click="showCreateGroup = true" title="创建群组">
          <i class="fa-solid fa-users"></i>
        </button>
      </template>
    </AppNavBar>
    <div class="chat-body">
      <!-- 竖屏/窄屏：会话列表抽屉的遮罩，点击关闭 -->
      <div v-if="sidebarOpen" class="sidebar-overlay" @click="sidebarOpen = false"></div>
      <!-- Sidebar -->
      <div class="chat-sidebar" :class="{ 'sidebar-open': sidebarOpen }">
        <div class="sidebar-tabs" role="tablist">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            class="sidebar-tab"
            :class="{ active: isTabActive(tab.key) }"
            role="tab"
            :aria-selected="isTabActive(tab.key) ? 'true' : 'false'"
            @click="switchTab(tab.key)"
          >{{ tab.label }}</button>
        </div>
        <div class="sidebar-list scrollbar-thin">
          <transition name="fade-slide" mode="out-in">
            <!-- Public Room -->
            <div v-if="activeTab === 'public'" key="public">
              <div class="chat-item" :class="{ active: currentChat === 'public' }" @click="selectChat('public')">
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
              <div
                v-for="group in classGroups"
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
            <!-- Private Chats -->
            <div v-else-if="activeTab === 'private'" key="private">
              <div class="sidebar-search-bar">
                <div class="search-input-wrap">
                  <i class="fa-solid fa-magnifying-glass search-input-icon"></i>
                  <input v-model="contactSearch" class="search-input" placeholder="搜索联系人..." aria-label="搜索联系人" />
                  <button v-if="contactSearch" class="search-clear" @click="contactSearch = ''"><i class="fa-solid fa-xmark"></i></button>
                </div>
              </div>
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
              <div class="sidebar-action" @click="showCreateGroup = true">
                <span>+ 创建群组</span>
              </div>
              <div
                v-for="group in sortedNonClassGroups"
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
        <div class="chat-header">
          <!-- 竖屏/窄屏：展开或收起会话列表抽屉（宽屏下隐藏） -->
          <button
            class="header-action-btn sidebar-toggle"
            :title="sidebarOpen ? '收起会话列表' : '展开会话列表'"
            @click.stop="sidebarOpen = !sidebarOpen"
          >
            <i class="fa-solid fa-bars"></i>
          </button>
          <div class="chat-title">
            <span>{{ chatTitle }}</span>
            <span v-if="typingUsers.length > 0" class="typing-indicator">{{ typingDisplayText }}</span>
          </div>
          <div class="chat-header-actions">
            <button class="header-action-btn" @click="toggleSearch">
              <i class="fa-solid fa-magnifying-glass"></i>
            </button>
            <button class="header-action-btn" @click="openSettings">
              <i class="fa-solid fa-gear"></i>
            </button>
          </div>
        </div>
        <div v-if="showSearch" class="chat-search-bar">
          <div class="search-input-wrap">
            <i class="fa-solid fa-magnifying-glass search-input-icon"></i>
            <input
              v-model="searchText"
              class="search-input"
              placeholder="搜索消息..."
              ref="searchInput"
              @keydown.enter.exact.prevent="gotoNextMatch"
              @keydown.enter.shift.prevent="gotoPrevMatch"
            />
            <button v-if="searchText" class="search-clear" @click="searchText = ''">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
          <!-- 搜索导航（对齐 QQ：显示第几条/共几条，Enter 下一条、Shift+Enter 上一条） -->
          <div v-if="searchText" class="search-nav">
            <span class="search-nav-count">{{ searchMatchTotal > 0 ? (searchMatchIndex + 1) : 0 }}/{{ searchMatchTotal }}</span>
            <button class="search-nav-btn" :disabled="searchMatchTotal === 0" @click="gotoPrevMatch" title="上一条 (Shift+Enter)">
              <i class="fa-solid fa-chevron-up"></i>
            </button>
            <button class="search-nav-btn" :disabled="searchMatchTotal === 0" @click="gotoNextMatch" title="下一条 (Enter)">
              <i class="fa-solid fa-chevron-down"></i>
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
        <div v-else class="chat-messages scrollbar-thin" ref="messageContainer" role="log" aria-live="polite" @scroll="onMessageScroll">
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
        </div>
        <!-- 新消息悬浮提示 / 回到底部（对齐 QQ：翻看历史时新消息不打扰，但给出计数与一键回底） -->
        <transition name="fade-quick">
          <button
            v-if="showScrollToBottom"
            class="scroll-to-bottom-btn"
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
        <div class="chat-input-area">
          <div v-if="replyingTo" class="reply-preview-bar">
            <div class="reply-preview-content">
              <i class="fa-solid fa-reply reply-preview-icon"></i>
              <span class="reply-preview-text">回复 @{{ replyingTo.user_name }}: {{ replyingTo.content_preview }}</span>
            </div>
            <button class="reply-preview-cancel" @click="cancelReply"><i class="fa-solid fa-xmark"></i></button>
          </div>
          <div class="input-wrapper">
            <button class="emoji-toggle" @click="showEmoji = !showEmoji; showPlusMenu = false"><i class="fa-regular fa-face-smile"></i></button>
            <EmojiPicker :visible="showEmoji" @select="insertEmoji" />
            <div class="plus-wrap">
              <button class="plus-toggle" :class="{ active: showPlusMenu }" @click.stop="togglePlusMenu" title="更多">
                <i class="fa-solid fa-plus"></i>
              </button>
              <div v-if="showPlusMenu" class="plus-overlay" @click="showPlusMenu = false"></div>
              <transition name="fade-quick">
                <div v-if="showPlusMenu" class="plus-menu">
                  <button class="plus-item" @click="openMoneyForm('transfer')">
                    <span class="plus-ico"><i class="fa-solid fa-money-bill-transfer"></i></span>
                    <span>转账</span>
                  </button>
                  <button class="plus-item" @click="openMoneyForm('packet')">
                    <span class="plus-ico red"><i class="fa-solid fa-envelope-open-text"></i></span>
                    <span>红包</span>
                  </button>
                  <button class="plus-item" @click="showPlusMenu = false; showCloudPicker = true">
                    <span class="plus-ico"><i class="fa-solid fa-cloud"></i></span>
                    <span>云盘</span>
                  </button>
                  <!-- 聊天是全班最常待的地方：把领津贴放进主动线，不必专程去钱包 -->
                  <button class="plus-item" @click="claimDailyInChat">
                    <span class="plus-ico gold"><i class="fa-solid fa-coins"></i></span>
                    <span>领津贴</span>
                  </button>
                </div>
              </transition>
            </div>
            <button class="newline-btn" type="button" title="插入换行" aria-label="插入换行" @click="insertNewlineAtCaret">
              <i class="fa-solid fa-arrow-turn-down"></i>
            </button>
            <textarea
              v-model="inputText"
              class="chat-input"
              :placeholder="replyingTo ? '回复消息…' : '输入消息…'"
              rows="1"
              @keydown.enter.exact="onEnterKey"
              @focus="showEmoji = false"
              @input="onInputChange"
            ></textarea>
            <button class="send-btn" @click="sendMessage" :disabled="!inputText.trim()">发送</button>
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
          <span class="pay-currency">¥</span>
          <input v-model="pay.amount" type="number" inputmode="decimal" class="pay-amount-input" placeholder="0.00" />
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

    <PayPage :visible="pay.view === 'packet'" title="发红包" subtitle="塞钱进红包" @close="closePay">
      <div class="pay-form">
        <!-- 当前红包封：买了皮肤要让人知道「我的红包长这样」，换封一键到装扮页 -->
        <div class="pk-skin-tip" @click="goDressTab">
          <span class="pk-skin-swatch" :style="myPacketSkinStyle"></span>
          <span class="pk-skin-name">{{ myPacketSkinName }}</span>
          <span class="pk-skin-change">换封<i class="fa-solid fa-chevron-right"></i></span>
        </div>
        <div class="pay-amount pay-amount--packet">
          <span class="pay-currency">¥</span>
          <input v-model="pay.amount" type="number" inputmode="decimal" class="pay-amount-input" placeholder="0.00" />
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
        :amount="'¥ ' + (pay.amount || '0') + ' 学元'"
        :subtitle="pay.kind === 'packet' ? ('共 ' + (pay.count || 1) + ' 个') : '转账'"
        :error="pay.pinError"
        :disabled="pay.busy"
        :pool.sync="pay.pool"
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
        <button v-if="pay.result && pay.result.packetId" class="pay-secondary" @click="openPacketDetail(pay.result.packetId)">查看谁领了</button>
        <button v-if="pay.result && pay.result.again === 'transfer'" class="pay-secondary" @click="againTransferChat">再转一笔</button>
        <button class="pay-primary party-done" :class="{ 'pay-primary--packet': !(pay.result && pay.result.party) }" @click="closePay">完成</button>
      </div>
    </PayPage>

    <PayPage :visible="pay.view === 'open'" title="" light @close="closePay">
      <!-- 学元红包：绒面纸红 + 品牌金印。封上一枚「学」字圆章，
           按钮是同一枚印的放大——按下去，金币从印里爆出来。 -->
      <div class="open-pk" :style="openSkinVars">
        <div class="open-pk-aura"></div>
        <div class="open-pk-pack" :class="{ 'open-pk-pack--phrase': pay.open && pay.open.kind === 'phrase' }">
          <div class="pack-flap"></div>
          <div class="pack-seal"><span>{{ packSealChar }}</span></div>
          <div class="pack-greet">{{ pay.open ? (pay.open.note || '恭喜发财') : '' }}</div>
          <div class="pack-from">{{ pay.open ? ((pay.open.sender_name || '同学') + ' 的' + (pay.open.kind === 'designated' ? '专属红包' : (pay.open.kind === 'phrase' ? '口令红包' : '红包'))) : '' }}</div>
        </div>
        <button class="open-pk-btn" :disabled="pay.busy" @click="claimOpenPacket">
          <span class="open-pk-btn-face">{{ pay.busy ? '…' : '拆' }}</span>
        </button>
        <div v-if="pay.open && pay.open.kind === 'phrase'" class="open-pk-phrase">
          <input v-model.trim="pay.openPhrase" maxlength="12" placeholder="输入口令" @keyup.enter="claimOpenPacket" />
        </div>
        <div v-if="pay.open && pay.open.kind === 'phrase'" class="open-pk-phrase-tip">口令就是封上那句，原样输入</div>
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
          <button class="ctx-item" @click="handleContextAction('copy')">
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
            <input v-model="createGroupSearch" class="form-input member-search-input" placeholder="搜索联系人姓名或 ID..." />
            <div class="member-select-list scrollbar-thin">
              <label v-for="contact in filteredCreateGroupContacts" :key="contact.user_id" class="member-select-item">
                <input type="checkbox" :value="contact.user_id" v-model="newGroupMembers" />
                <UserAvatar :user-id="contact.user_id" :name="contact.net_name || contact.real_name || contact.user_id" :size="28" class="member-select-avatar" />
                <span class="member-select-name">{{ contact.net_name || contact.real_name || contact.user_id }}</span>
              </label>
              <div v-if="contacts.length === 0" class="empty-hint">暂无联系人</div>
              <div v-else-if="filteredCreateGroupContacts.length === 0" class="empty-hint">没有匹配的联系人</div>
            </div>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="closeCreateGroup">取消</button>
            <button class="btn-confirm" @click="createGroup" :disabled="!newGroupName.trim() || newGroupMembers.length === 0">创建</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Group Settings Panel -->
    <transition name="slide-right">
      <div v-if="showGroupSettings" class="settings-panel">
        <div class="settings-header">
          <h3 v-if="!editingGroupName" class="settings-title" :class="{ 'editable-title': isGroupOwnerOfCurrent && !(currentGroup && currentGroup.is_class_group) }" @click="startEditGroupName">
            {{ currentGroup ? currentGroup.group_name : '' }}
            <i v-if="isGroupOwnerOfCurrent && !(currentGroup && currentGroup.is_class_group)" class="fa-solid fa-pen title-edit-icon"></i>
          </h3>
          <div v-else class="group-name-edit-wrap">
            <input v-model="editingGroupNameText" class="group-name-edit-input" maxlength="30" @keyup.enter="saveGroupName" @keyup.escape="editingGroupName = false" ref="groupNameInput" />
            <button class="btn-confirm-sm" @click="saveGroupName">保存</button>
            <button class="btn-cancel-sm" @click="editingGroupName = false">取消</button>
          </div>
          <button class="settings-close" @click="closeGroupSettings"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="settings-body scrollbar-thin">
          <!-- Members -->
          <div class="settings-section">
            <div class="settings-section-title">群成员 ({{ currentGroupMembers.length }})</div>
            <div class="member-list">
              <div v-for="member in currentGroupMembers" :key="member.user_id" class="member-item">
                <div class="member-avatar-wrap">
                  <UserAvatar :user-id="member.user_id" :name="member.net_name || member.real_name" :size="36" />
                  <div v-if="isUserOnline(member.user_id)" class="member-online-dot"></div>
                </div>
                <span class="member-name">{{ member.net_name || member.real_name || member.user_id }}</span>
                <span v-if="currentGroup && member.user_id === currentGroup.creator_id" class="member-role role-owner">群主</span>
                <span v-else-if="getSenderRole(member.user_id) === 'admin'" class="member-role role-admin">管理员</span>
                <span v-else class="member-role role-member">成员</span>
                <i v-if="currentGroup && member.user_id === currentGroup.creator_id" class="fa-solid fa-crown member-crown"></i>
                <button
                  v-if="isGroupOwnerOfCurrent && currentGroup && member.user_id !== currentGroup.creator_id"
                  class="member-kick-btn"
                  @click="kickMember(member)"
                  title="移出群聊"
                ><i class="fa-solid fa-xmark"></i></button>
              </div>
            </div>
            <button v-if="!(currentGroup && currentGroup.is_class_group)" class="settings-action-btn" @click="openInviteModal"><i class="fa-solid fa-user-plus"></i> 邀请入群</button>
          </div>
          <!-- Announcement -->
          <div class="settings-section">
            <div class="settings-section-title">群公告</div>
            <div v-if="!showAnnouncementEditor" class="announcement-display">
              <div v-if="currentGroup && currentGroup.announcement" class="announcement-content">
                {{ currentGroup.announcement }}
              </div>
              <div v-else class="announcement-empty"><i class="fa-solid fa-bullhorn announcement-empty-icon"></i><span>暂无公告</span></div>
              <button v-if="isGroupOwnerOfCurrent" class="settings-action-btn" @click="editAnnouncement"><i class="fa-solid fa-pen"></i> 编辑</button>
            </div>
            <div v-else class="announcement-editor">
              <textarea v-model="announcementText" class="announcement-textarea" placeholder="输入群公告..." rows="4"></textarea>
              <div class="announcement-editor-actions">
                <button class="btn-cancel-sm" @click="showAnnouncementEditor = false">取消</button>
                <button class="btn-confirm-sm" @click="saveAnnouncement">保存</button>
              </div>
            </div>
          </div>
          <!-- DND -->
          <div class="settings-section">
            <div class="settings-row">
              <span class="settings-row-label">消息免打扰</span>
              <label class="toggle-switch">
                <input type="checkbox" :checked="isCurrentDnd" @change="toggleDnd(currentChat, $event.target.checked)" />
                <span class="toggle-slider"></span>
              </label>
            </div>
          </div>
          <!-- Pin -->
          <div class="settings-section">
            <div class="settings-row">
              <span class="settings-row-label">置顶聊天</span>
              <label class="toggle-switch">
                <input type="checkbox" :checked="isCurrentPinned" @change="togglePin(currentChat)" />
                <span class="toggle-slider"></span>
              </label>
            </div>
          </div>
          <!-- Owner actions -->
          <div v-if="isGroupOwnerOfCurrent && !(currentGroup && currentGroup.is_class_group)" class="settings-section">
            <button class="settings-action-btn" @click="openTransferModal"><i class="fa-solid fa-right-left"></i> 转让群聊</button>
            <button class="settings-danger-btn" @click="dissolveGroup"><i class="fa-solid fa-trash"></i> 解散群聊</button>
          </div>
          <!-- Member actions -->
          <div v-else-if="!(currentGroup && currentGroup.is_class_group)" class="settings-section">
            <button class="settings-danger-btn" @click="leaveGroup"><i class="fa-solid fa-right-from-bracket"></i> 退出群聊</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Private Chat Settings Panel -->
    <transition name="slide-right">
      <div v-if="showPrivateSettings" class="settings-panel settings-panel-sm">
        <div class="settings-header">
          <h3 class="settings-title">聊天设置</h3>
          <button class="settings-close" @click="showPrivateSettings = false"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="settings-body">
          <div class="settings-section">
            <div class="settings-user-card" v-if="currentPrivateContact">
              <UserAvatar :user-id="currentChat" :name="getContactDisplayName(currentPrivateContact)" :size="56" class="settings-user-avatar" />
              <div class="settings-user-info">
                <div class="settings-user-name">
                  {{ getContactDisplayName(currentPrivateContact) }}
                  <span v-if="isRemoteUser(currentChat)" class="cc-badge">CC</span>
                </div>
                <div class="settings-user-status" :class="{ online: isUserOnline(currentChat) }">
                  {{ isUserOnline(currentChat) ? (isRemoteUser(currentChat) ? '跨班在线' : '在线') : '离线' }}
                </div>
                <div v-if="friendRemarks[currentChat]" class="settings-user-realname">{{ currentPrivateContact.net_name || currentPrivateContact.real_name }}</div>
              </div>
            </div>
            <div class="settings-row">
              <span class="settings-row-label">好友备注</span>
              <input
                class="form-input settings-remark-input"
                v-model="editingRemark"
                @change="saveCurrentRemark"
                placeholder="添加备注..."
              />
            </div>
            <div class="settings-row">
              <span class="settings-row-label">消息免打扰</span>
              <label class="toggle-switch">
                <input type="checkbox" :checked="isCurrentDnd" @change="toggleDnd(currentChat, $event.target.checked)" />
                <span class="toggle-slider"></span>
              </label>
            </div>
            <div class="settings-row">
              <span class="settings-row-label">置顶聊天</span>
              <label class="toggle-switch">
                <input type="checkbox" :checked="isPinnedChat(currentChat)" @change="togglePin(currentChat, $event.target.checked)" />
                <span class="toggle-slider"></span>
              </label>
            </div>
          </div>
          <div class="settings-section">
            <button class="settings-danger-btn" @click="clearPrivateChatHistory">
              <i class="fa-solid fa-eraser"></i> 清除聊天记录
            </button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Public Chat Settings Panel -->
    <transition name="slide-right">
      <div v-if="showPublicSettings" class="settings-panel settings-panel-sm">
        <div class="settings-header">
          <h3 class="settings-title">公共聊天室设置</h3>
          <button class="settings-close" @click="showPublicSettings = false"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="settings-body">
          <div class="settings-section">
            <div class="settings-row">
              <span class="settings-row-label">消息免打扰</span>
              <label class="toggle-switch">
                <input type="checkbox" :checked="isCurrentDnd" @change="toggleDnd('public', $event.target.checked)" />
                <span class="toggle-slider"></span>
              </label>
            </div>
            <div class="settings-row">
              <span class="settings-row-label">置顶聊天</span>
              <label class="toggle-switch">
                <input type="checkbox" :checked="isPinnedChat('public')" @change="togglePin('public', $event.target.checked)" />
                <span class="toggle-slider"></span>
              </label>
            </div>
          </div>
        </div>
      </div>
    </transition>

    <!-- Invite Modal -->
    <transition name="modal-fade">
      <div v-if="showInviteModal" class="modal-overlay" @click.self="showInviteModal = false">
        <div class="modal-card">
          <h3 class="modal-title">邀请入群</h3>
          <input v-model="inviteSearch" class="form-input member-search-input" placeholder="搜索联系人姓名或 ID..." />
          <div class="member-select-list scrollbar-thin" style="max-height: 300px;">
            <label v-for="contact in filteredInviteContacts" :key="contact.user_id" class="member-select-item">
              <input type="checkbox" :value="contact.user_id" v-model="inviteUserIds" />
              <UserAvatar :user-id="contact.user_id" :name="contact.net_name || contact.real_name || contact.user_id" :size="28" class="member-select-avatar" />
              <span class="member-select-name">{{ contact.net_name || contact.real_name || contact.user_id }}</span>
            </label>
            <div v-if="availableInviteContacts.length === 0" class="empty-hint">没有可邀请的联系人</div>
            <div v-else-if="filteredInviteContacts.length === 0" class="empty-hint">没有匹配的联系人</div>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="showInviteModal = false">取消</button>
            <button class="btn-confirm" @click="inviteSelectedUsers" :disabled="inviteUserIds.length === 0">邀请</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Transfer Modal -->
    <transition name="modal-fade">
      <div v-if="showTransferModal" class="modal-overlay" @click.self="showTransferModal = false">
        <div class="modal-card">
          <h3 class="modal-title">转让群聊</h3>
          <p class="modal-desc">选择新的群主：</p>
          <div class="member-select-list scrollbar-thin" style="max-height: 300px;">
            <div
              v-for="member in transferableMembers"
              :key="member.user_id"
              class="member-select-item member-select-item-clickable"
              @click="confirmTransfer(member.user_id)"
            >
              <UserAvatar :user-id="member.user_id" :name="member.net_name || member.real_name" :size="28" class="member-select-avatar" />
              <span class="member-select-name">{{ member.net_name || member.real_name || member.user_id }}</span>
            </div>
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
        <div class="modal-card">
          <h3 class="modal-title">{{ confirmDialog.title }}</h3>
          <p class="modal-desc">{{ confirmDialog.message }}</p>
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
// 时间戳归一化比较：created_at 有 SQLite/ISO 两种格式并存，裸 localeCompare 同日内必错序
import { cmpTimeDesc } from '@/utils/time-compare';
import EmojiPicker from '@/components/EmojiPicker.vue';
import AppNavBar from '@/components/AppNavBar.vue';
import CloudImagePicker from '@/components/CloudImagePicker.vue';
import ImagePreview from '@/components/ImagePreview.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import helpers from '@/utils/helpers';
import wsManager from '@/utils/websocket';
import { autoConnect } from '@/utils/websocket';
import api from '@/utils/api';
import { hashColor } from '@/utils/ios-palette';
import richTextRenderer from '@/utils/rich-text-renderer';
import cloudPickerReceiver from '@/mixins/cloud-picker-receiver';
import * as ChatX from './chat-experience.js';
var detectMediaType = richTextRenderer.detectMediaType;

export default {
  name: 'Chat',
  mixins: [cloudPickerReceiver],
  components: {
    ChatBubble: ChatBubble,
    EmojiPicker: EmojiPicker,
    AppNavBar: AppNavBar,
    CloudImagePicker: CloudImagePicker,
    ImagePreview: ImagePreview,
    UserAvatar: UserAvatar,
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
        pool: 'cash', setupPin: '', setupPassword: ''
      },
      payAvailable: '0.00',
      payLimit: '500',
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
      wsConnecting: true,
      sending: false,
      showGroupSettings: false,
      showPrivateSettings: false,
      showPublicSettings: false,
      showInviteModal: false,
      inviteGroupId: '',
      contactSearch: '',
      friendRemarks: {},
      editingRemark: '',
      inviteUserIds: [],
      inviteSearch: '',
      showTransferModal: false,
      transferGroupId: '',
      showAnnouncementEditor: false,
      announcementText: '',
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
      // 消息搜索导航：当前命中的序号（在 filteredMessages 中的索引）
      searchMatchIndex: 0,
      editingGroupName: false,
      editingGroupNameText: '',
      showAnnouncementPopup: false,
      announcementPopupContent: '',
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
      renderWindowSize: 80,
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
      var local = this.$store.state.chat.contacts;
      var remote = this.remoteOnlineUsers;
      var merged = local.slice();
      for (var i = 0; i < remote.length; i++) {
        // 跳过无效的远程用户（缺少 user_id）
        if (!remote[i] || !remote[i].user_id) continue;
        var existing = merged.find(function(c) { return c.user_id === remote[i].user_id; });
        if (!existing) {
          merged.push({
            user_id: remote[i].user_id,
            net_name: remote[i].net_name || remote[i].user_id,
            real_name: remote[i].real_name || '',
            gender: remote[i].gender || '',
            remote: true
          });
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
    availableInviteContacts: function() {
      var self = this;
      if (!self.currentGroup) return [];
      var memberIds = self.currentGroupMembers.map(function(m) { return m.user_id; });
      return self.contacts.filter(function(c) {
        return memberIds.indexOf(c.user_id) === -1;
      });
    },
    // 创建群聊：按搜索词过滤联系人
    filteredCreateGroupContacts: function() {
      var kw = (this.createGroupSearch || '').trim().toLowerCase();
      if (!kw) return this.contacts;
      return this.contacts.filter(function(c) {
        var name = (c.net_name || '').toLowerCase();
        var uid = (c.user_id || '').toString().toLowerCase();
        return name.indexOf(kw) !== -1 || uid.indexOf(kw) !== -1;
      });
    },
    // 邀请入群：按搜索词过滤可邀请联系人
    filteredInviteContacts: function() {
      var kw = (this.inviteSearch || '').trim().toLowerCase();
      if (!kw) return this.availableInviteContacts;
      return this.availableInviteContacts.filter(function(c) {
        var name = (c.net_name || '').toLowerCase();
        var uid = (c.user_id || '').toString().toLowerCase();
        return name.indexOf(kw) !== -1 || uid.indexOf(kw) !== -1;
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
    // 渲染窗口起点：只留最近 N 条。搜索命中也走同一套窗口 ——
    // 搜「的」命中好几百条时若全量渲染，等于一夜回到优化前。
    windowStart: function() {
      return ChatX.renderWindow(this.filteredMessages.length, this.renderWindowSize).start;
    },
    hiddenOlderCount: function() {
      return this.windowStart;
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
      var rows = [];
      if (!all.length) return rows;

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

      for (var i = start; i < all.length; i++) {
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

        rows.push({
          key: mid || ('idx_' + i),
          msg: msg,
          isOwn: isOwn,
          botHtml: (!msg.recalled && ChatX.isBotChat(msg.sender_id) && ChatX.needsMarkdown(msg.content))
            ? ChatX.renderBotReply(msg.content) : '',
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
    forwardModalTypeLabel: function() {
      if (!this.pendingForward) return '帖子';
      if (this.pendingForwardType === 'music_playlist' || this.pendingForward.playlistId) return '音乐歌单';
      if (this.pendingForwardType === 'ai_batch') return 'AI对话记录';
      var t = this.pendingForward.postType;
      if (t === 'food') return '美食推荐';
      if (t === 'hot') return '热事爆料';
      return '论坛帖子';
    },
    forwardPreviewTitle: function() {
      if (!this.pendingForward) return '';
      // 棋类邀请卡片：固定标题，房间码作为副内容展示。
      // 按应用区分标题：chess 的 cardData 带 app:'chess'（旧兜底「带 roomCode 即五子棋」
      // 会让象棋邀请显示成五子棋——2026-09-22 用户实测）
      if (this.pendingForwardType === 'chess_invite' || (this.pendingForward.roomCode && this.pendingForward.app === 'chess')) return '象棋对局邀请';
      if (this.pendingForwardType === 'gomoku_invite' || this.pendingForward.roomCode) return '五子棋对局邀请';
      if (this.pendingForward.playlistName) return this.pendingForward.playlistName;
      return this.pendingForward.title || this.pendingForward.dish_name || '帖子';
    },
    forwardPreviewContent: function() {
      if (!this.pendingForward) return '';
      if (this.pendingForwardType === 'chess_invite' || (this.pendingForward.roomCode && this.pendingForward.app === 'chess')) {
        return '房间码 ' + this.pendingForward.roomCode + ' · 点击卡片直接进入对局';
      }
      if (this.pendingForwardType === 'gomoku_invite' || this.pendingForward.roomCode) {
        return '房间码 ' + this.pendingForward.roomCode + ' · 点击卡片直接进入对局';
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
      self.renderWindowSize = 80;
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
    // 格式化预览内容：云盘媒体 URL 替换为 [图片]/[视频]/[音频]
    formatPreviewContent: function(content, type) {
      if (!content) return '';
      // community_forward 已在各预览函数单独处理
      if (type === 'community_forward') return content;
      // 棋类邀请卡片：侧栏预览显示固定文案，不暴露 JSON 原文
      if (type === 'chess_invite') return '[象棋对局邀请]';
      if (type === 'gomoku_invite') return '[五子棋对局邀请]';
      if (typeof content !== 'string') content = String(content);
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
    onDocumentClick: function() {
      if (this.showContextMenu) {
        this.closeContextMenu();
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
          if (!isOwn) {
            self.playNotificationSound();
          }
          self.$nextTick(function() {
            if (isOwn) {
              self.scrollToBottom();
            } else {
              self._handleIncomingScroll();
            }
          });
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
          self.$nextTick(function() {
            // 仅当消息属于当前打开的会话时才滚动/计数，
            // 否则会给其他会话的消息错误地累加"新消息"提示。
            if (self.currentChat === chatId) {
              if (isPmOwn) {
                self.scrollToBottom();
              } else {
                self._handleIncomingScroll();
              }
            }
          });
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
        self.$nextTick(function() {
          // 同私聊：只有当前会话的消息才滚动或计数
          if (self.currentChat === groupId) {
            if (isOwn) {
              self.scrollToBottom();
            } else {
              self._handleIncomingScroll();
            }
          }
        });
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
        cross: false, people: this.pay && this.pay.people || [], peopleQ: '', targets: [], pkt: 'normal',
        pool: 'cash', setupPin: '', setupPassword: ''
      };
    },
    loadChatPeople: function() {
      var self = this;
      if (self.pay.people && self.pay.people.length) return;
      api.get('/wallet/people', { params: { limit: 120 } }).then(function(res) {
        var d = (res && res.data && res.data.data) || {};
        self.pay = Object.assign({}, self.pay, { people: d.list || [] });
      }).catch(function() { /* 列表拉不到时用户仍可看默认 */ });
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
      // 拉一次可用余额（转账页要显示「可用 xx」，避免填完才发现不够）
      api.get('/wallet').then(function(res) {
        var d = (res.data && res.data.data) || {};
        if (d.account) self.payAvailable = Number(d.account.available || 0).toFixed(2);
        if (d.pay_pin) self.payPinSet = !!d.pay_pin.set;
        if (d.limits) {
          self.payLimit = String(d.limits.transfer || 500000);
          if (mode === 'packet') self.payLimit = String(d.limits.packet_total || 500000);
        }
      }).catch(function() { /* 拉不到就按默认值展示 */ });
    },
    closePay: function() {
      this.pay = this.payReset();
    },
    // 聊天「+」里的领津贴：全班最常待的地方直接给钩子，不必专程跑钱包。
    // 后端 daily 自带按天幂等（duplicate），双击不会重复入账。
    claimDailyInChat: function() {
      var self = this;
      self.showPlusMenu = false;
      return api.post('/wallet/daily').then(function(res) {
        var body = res.data || {};
        var d = body.data || {};
        if (body.code !== 200) throw { message: body.message || '领取失败' };
        self.pay = Object.assign({}, self.pay, {
          view: 'result',
          result: {
            ok: true,
            title: d.duplicate ? '今天已经领过啦' : '津贴已到账',
            amount: '+' + String(d.amount || 0) + ' 学元',
            text: d.duplicate
              ? '明天再来，连签越久津贴越多'
              : ('连签 ' + (d.streak || 1) + ' 天 · 攒着去给同学发个红包吧')
          }
        });
        try { window.dispatchEvent(new CustomEvent('ci:xueyuan-changed')); } catch (e) {}
      }).catch(function(err) {
        self.$store.commit('toast/SHOW_TOAST', {
          message: (err && err.message) || '领取失败，稍后再试',
          type: 'error'
        });
      });
    },
    payNext: function() {
      var self = this;
      var f = self.pay;
      var toast = function(message) {
        self.$store.commit('toast/SHOW_TOAST', { message: message, type: 'error' });
      };
      var amount = Number(f.amount);
      if (!(amount > 0)) return toast('金额要大于 0');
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
      var amount = Number(f.amount);
      var isPacket = f.kind === 'packet';
      var count = parseInt(f.count, 10);
      self.pay = Object.assign({}, f, { busy: true, pinError: '' });

      var sub = f.pkt || 'normal';
      var url = isPacket ? '/wallet/packet' : '/wallet/transfer';
      var payload = isPacket
        ? {
            total: amount, count: count, note: f.note, pin: pin, scope: f.scope || 'local',
            kind: sub, targets: sub === 'designated' ? f.targets : [], pool: f.pool || 'cash'
          }
        : { to: f.to, amount: amount, memo: f.note, pin: pin, pool: f.pool || 'cash', request_id: 'chat' + Date.now(), via: 'chat' };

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
            base: (window.location && window.location.origin) || ''
          });
        } else {
          text = '[[pay:transfer]]' + JSON.stringify({
            amount: amount, to: f.to, to_name: d.to_name || f.to, note: f.note || ''
          });
        }
        self.sendMessage({ text: text });
        self.pay = Object.assign({}, self.pay, {
          busy: false,
          view: 'result',
          result: {
            ok: true,
            title: isPacket ? '红包已发出' : '转账成功',
            amount: isPacket ? ('¥ ' + amount.toFixed(2)) : ('¥ ' + amount.toFixed(2)),
            // 发出的红包也能立刻查看谁领了（跨班红包同样能看本班发出的这份记录）
            packetId: isPacket ? (d.id || 0) : 0,
            text: isPacket
              ? ((d.kind === 'designated')
                  ? ('已冻结 ' + amount.toFixed(2) + ' 学元，只有选中的 ' + (d.count || count) + ' 位同学能领')
                  : (d.scope === 'cross'
                      ? ('已冻结 ' + amount.toFixed(2) + ' 学元。红包码 ' + (d.code || '') + '，外班同学在钱包「红包码 / 口令」里也能领')
                      : ('已冻结 ' + amount.toFixed(2) + ' 学元，同学在聊天里点红包就能领')))
              : ('已转给 ' + (f.toName || d.to_name || f.to) + '，对方会在聊天里看到转账卡片')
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
      if (card.kind === 'transfer') {
        var d = card.data || {};
        self.pay = Object.assign(self.payReset(), {
          view: 'result',
          result: {
            ok: true,
            title: '转账',
            amount: '¥ ' + Number(d.amount || 0).toFixed(2),
            text: (card.own ? ('转给 ' + (d.to_name || d.to || '同学')) : '收到的转账') +
              (d.note ? ' · ' + d.note : '')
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
      self.pay = Object.assign({}, self.pay, { busy: true });
      var req;
      if (p.code || p.base) {
        // 跨班红包（或带红包码）：统一走跨班入口
        req = api.post('/wallet/packet/claim-code', {
          code: p.code || undefined,
          phrase: p.kind === 'phrase' ? phrase : undefined,
          packet_id: (!p.code && p.id) ? p.id : undefined,
          base: p.base || ''
        });
      } else {
        // 本班红包：拼手气/指定直接领；口令红包带口令
        req = api.post('/wallet/packet/' + p.id + '/claim', { phrase: phrase || undefined });
      }
      req.then(function(res) {
        var body = (res && res.data) || {};
        if (body.code !== 200) throw new Error(body.message || '领取失败');
        var d = body.data || {};
        var pending = !!d.pending;
        // 本班红包才有本地领取记录；跨班红包的 id 在对方班级，本地查不到。
        // 注意不能用 base 判断：发送时给本班红包也写了 base（页面 origin）。
        var localPid = ((p.scope || 'local') === 'local' && p.id) ? p.id : 0;
        // 真的抢到了（非等待、非重复领）才给金币雨；duplicate 也别庆祝
        var party = !pending && !d.duplicate && Number(d.amount || 0) > 0;
        self.partyAmount = '+0.00';
        self.pay = Object.assign({}, self.pay, {
          busy: false,
          view: 'result',
          open: null,
          openPhrase: '',
          result: {
            ok: true,
            title: pending ? '红包领取中' : '红包',
            amount: pending ? '' : ('+' + Number(d.amount || 0).toFixed(2)),
            text: pending
              ? '红包已在分配，班级之间网络恢复后自动到账（不用重复点）'
              : (d.duplicate ? '这个红包你已经领过了' : '已存入学元余额'),
            packetId: localPid,
            party: party,
            skin: d.skin || ''
          }
        });
        if (party) self.partyCountUp(Number(d.amount || 0));
        // 转账成功：给「再转一笔」的快捷（保留收款人）
        if (!isPacket && !d.duplicate) {
          self.pay = Object.assign({}, self.pay, { result: Object.assign({}, self.pay.result, { again: 'transfer' }) });
        }
      }).catch(function(err) {
        self.pay = Object.assign({}, self.pay, { busy: false });
        self.$store.commit('toast/SHOW_TOAST', {
          message: (err && err.message) || '领取失败',
          type: 'error'
        });
      });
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
      // 入队即清空输入：连打第二句不再出现「按了发送没反应、字还留着」。
      // 失败气泡自带「重试」，不必靠输入框保留原文。
      if (!isForward && !fromOption) self.inputText = '';
      // 发出去了草稿就不该再留着（切回来会看到已经发过的内容）
      if (!isForward && !fromOption) delete self.chatDrafts[self.currentChat];
      if (self.replyingTo) self.replyingTo = null;
      self.$set(self.messageStatuses, msgId, decision === 'queue' ? 'queued' : 'sending');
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
    // Chrome 80 平板的软键盘没有 Shift+Enter，裸 Enter 会把半句话发出去。
    // 不改键位习惯，只给一个明确的换行按钮。
    insertNewlineAtCaret: function() {
      var self = this;
      var el = self.$el.querySelector('.chat-input');
      var start = el ? el.selectionStart : self.inputText.length;
      var end = el ? el.selectionEnd : start;
      var r = ChatX.insertNewline(self.inputText, start, end);
      self.inputText = r.text;
      self.$nextTick(function() {
        if (el) {
          el.focus();
          try { el.setSelectionRange(r.caret, r.caret); } catch (e) {}
        }
        self.autoResizeInput();
      });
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
      var self = this;
      var wasNearBottom = self.isNearBottom();
      if (wasNearBottom) {
        self.scrollToBottom();
      } else {
        self.pendingNewCount = (self.pendingNewCount || 0) + 1;
        self.showScrollToBottom = true;
      }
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
      if (idx < self.windowStart) {
        self.renderWindowSize = Math.min(msgs.length, msgs.length - idx + 10);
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
          content = this.formatPreviewContent(content, last.type);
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
          content = this.formatPreviewContent(content, contact.last_message_type);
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
          content = this.formatPreviewContent(content, last.type);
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
          content = this.formatPreviewContent(content, group.last_message_type);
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
    openGroupSettings: function() {
      this.showGroupSettings = true;
      this.$store.dispatch('chat/loadGroupMembers', this.currentChat);
    },
    closeGroupSettings: function() {
      this.showGroupSettings = false;
      this.showAnnouncementEditor = false;
    },
    openInviteModal: function() {
      this.inviteGroupId = this.currentChat;
      this.inviteUserIds = [];
      this.showInviteModal = true;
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
    editAnnouncement: function() {
      this.showAnnouncementEditor = true;
      this.announcementText = this.currentGroup ? (this.currentGroup.announcement || '') : '';
    },
    saveAnnouncement: function() {
      var self = this;
      var groupId = self.currentChat;
      self.$store.dispatch('chat/setAnnouncement', {
        groupId: groupId,
        announcement: self.announcementText
      });
      self.showAnnouncementEditor = false;
      self.$store.commit('toast/SHOW_TOAST', { message: '公告已更新', type: 'success' });
    },
    checkAndShowAnnouncement: function(groupId) {
      var self = this;
      var group = self.groups.find(function(g) { return g.group_id === groupId; });
      if (!group) return;
      if (!group.announcement) return;
      if (!group.announcement_at) return;

      // 先检查 localStorage 本地缓存，避免频繁请求后端
      var storageKey = 'classintra_announcement_ack_' + groupId;
      var lastAck = localStorage.getItem(storageKey);
      var announcementAt = String(group.announcement_at);
      var annTime = new Date(announcementAt).getTime();
      if (lastAck && !isNaN(annTime)) {
        var ackNum = Number(lastAck);
        if (!isNaN(ackNum) && annTime <= ackNum) return;
      }

      // 调用后端 API 获取确认状态
      api.get('/chat/groups/' + groupId + '/announcement-status').then(function(response) {
        var data = response.data && response.data.data;
        if (data && data.acknowledged && data.acknowledged_at) {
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
        self.announcementPopupContent = group.announcement;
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
        self.announcementPopupContent = group.announcement;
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
    growRenderWindow: function(step) {
      var total = this.filteredMessages.length;
      if (this.renderWindowSize >= total) return false;
      var add = step && step > 0 ? step : 60;
      // 首次点击提示条时直接补满到还有 1 屏缓冲，避免一次只挤 60 条
      var container = this.$refs.messageContainer;
      var prevHeight = container ? container.scrollHeight : 0;
      var prevTop = container ? container.scrollTop : 0;
      this.renderWindowSize = Math.min(total, this.renderWindowSize + add);
      var self = this;
      this.$nextTick(function() {
        if (!container) return;
        // 新增内容全部在顶部：把多出来的高度补给 scrollTop，视线不跳
        container.scrollTop = ChatX.scrollAnchor(prevHeight, container.scrollHeight, prevTop);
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
          if (!self.growRenderWindow(60) &&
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
        // 已经回到最新消息：把翻历史时撑大的渲染窗口收回去，DOM 不会越用越长。
        // 只在贴底时收，视线本来就在底部，不会看到内容凭空消失。
        if (distToBottom <= 40 && self.renderWindowSize > 120) {
          self.renderWindowSize = 80;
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
            // 窗口按「尾部 N 条」算：不把窗口一起扩大，新拉到的历史会立刻被挤出去
            self.renderWindowSize += olderMessages.length;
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
            self.renderWindowSize += olderMessages.length;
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
            self.renderWindowSize += older.length;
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
    onInputChange: function() {
      this.autoResizeInput();
      if (!this.inputText.trim()) return;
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
      // 棋类邀请卡片：forwardType 显式指定，或数据带 roomCode 字段（兼容缺省）。
      // chess 的 cardData 带 app:'chess'，必须先于五子棋兜底判断，否则被发成 gomoku_invite
      var isChessInvite = self.pendingForwardType === 'chess_invite' || (forwardData.roomCode && forwardData.app === 'chess');
      var isGomokuInvite = !isChessInvite && (self.pendingForwardType === 'gomoku_invite' || !!forwardData.roomCode);
      var msgType = isMusicPlaylist ? 'music_playlist' : (isCommunityForward ? 'community_forward' : (isAiForward ? 'ai_forward' : (isAiBatch ? 'ai_batch' : (isChessInvite ? 'chess_invite' : (isGomokuInvite ? 'gomoku_invite' : 'text')))));
      var content;
      if (isCommunityForward) {
        content = JSON.stringify(forwardData);
      } else if (isMusicPlaylist) {
        content = JSON.stringify(forwardData);
      } else if (isChessInvite) {
        content = JSON.stringify({
          app: 'chess',
          roomCode: forwardData.roomCode,
          senderName: forwardData.senderName || ''
        });
      } else if (isGomokuInvite) {
        content = JSON.stringify({
          app: 'gomoku',
          roomCode: forwardData.roomCode,
          size: forwardData.size || 15,
          senderName: forwardData.senderName || ''
        });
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
      if (e.shiftKey) return;
      e.preventDefault();
      this.sendMessage();
    },
    autoResizeInput: function() {
      var self = this;
      self.$nextTick(function() {
        var el = self.$el.querySelector('.chat-input');
        if (el) {
          el.style.height = 'auto';
          el.style.height = Math.min(el.scrollHeight, 120) + 'px';
        }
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
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg-color);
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
  border-radius: var(--radius-md);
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

/* Sidebar */
.chat-sidebar {
  width: 300px;
  background: var(--sidebar-bg);
  border-right: 0.5px solid var(--separator-color);
  backdrop-filter: var(--glass-blur-container);
  -webkit-backdrop-filter: var(--glass-blur-container);
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  min-height: 0;
  overflow: hidden;
}

.sidebar-tabs {
  display: flex;
  border-bottom: 0.5px solid var(--separator-color);
  padding: 0;
}

.sidebar-tab {
  flex: 1;
  padding: 14px 0;
  min-height: 44px;
  font-size: var(--font-size-footnote);
  font-weight: var(--font-weight-medium);
  color: var(--text-secondary);
  text-align: center;
  transition: color var(--duration-normal) var(--ease-standard), border-bottom-color var(--duration-normal) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
  border-bottom: 2px solid transparent;
}

.sidebar-tab.active {
  color: var(--primary-color);
  border-bottom-color: var(--primary-color);
}

.sidebar-tab:active {
  background: var(--border-color);
}

.sidebar-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
}

.chat-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  min-height: 44px;
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
  position: relative;
}

.chat-item:hover {
  background: var(--bg-color);
}

.chat-item:active {
  background: var(--border-color);
}

.chat-item.active {
  background: rgba(var(--primary-rgb), 0.08);
}

.chat-item-icon {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-md);
  background: var(--primary-light);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-callout);
  color: var(--primary-color);
  flex-shrink: 0;
}

.chat-item-avatar {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--primary-color);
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
  font-size: var(--font-size-body);
  font-weight: 500;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chat-item-preview {
  font-size: var(--font-size-sm);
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
  font-size: var(--font-size-caption2);
  color: var(--text-tertiary);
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
  position: absolute;
  right: 20px;
  /* 停在输入区上方，并避开 iOS 安全区 */
  bottom: calc(88px + env(safe-area-inset-bottom, 0px));
  z-index: 6;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border: 0.5px solid var(--separator-color);
  border-radius: var(--radius-pill);
  background: var(--card-bg);
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  font-family: inherit;
  cursor: pointer;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.12);
  transition: transform var(--duration-fast) var(--ease-standard), box-shadow var(--duration-fast) var(--ease-standard);
}

.scroll-to-bottom-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.16);
}

.scroll-to-bottom-btn.has-new {
  background: var(--primary-color);
  border-color: var(--primary-color);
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

.chat-header {
  padding: 16px 24px;
  border-bottom: 0.5px solid var(--separator-color);
  background: var(--card-bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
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
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  position: relative;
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

.chat-input-area {
  padding: 16px 24px;
  border-top: 0.5px solid var(--separator-color);
  background: var(--card-bg);
}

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
  gap: 8px;
  position: relative;
}

.emoji-toggle {
  font-size: var(--font-size-subheadline);
  min-width: 44px;
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px;
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.emoji-toggle:hover {
  background: var(--bg-color);
  color: var(--primary-color);
}

.emoji-toggle:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.cloud-toggle {
  font-size: var(--font-size-subheadline);
  min-width: 44px;
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px;
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.cloud-toggle:hover {
  background: var(--bg-color);
  color: var(--accent-ai);
}

.cloud-toggle:active {
  transform: scale(0.94);
  opacity: 0.7;
}

/* 加号菜单（转账 / 红包 / 云盘） */
.plus-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.plus-toggle {
  font-size: var(--font-size-subheadline);
  min-width: 44px;
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px;
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
}

.plus-toggle:hover,
.plus-toggle.active {
  background: var(--bg-color);
  color: var(--primary-color);
}

.plus-toggle i {
  transition: transform var(--duration-fast) var(--ease-standard);
}

.plus-toggle.active i {
  transform: rotate(45deg);
}

.plus-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 40;
}

.plus-menu {
  position: absolute;
  bottom: 56px;
  left: -6px;
  z-index: 41;
  display: flex;
  flex-direction: column;
  padding: 8px;
  min-width: 132px;
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg, 14px);
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.16);
}

.plus-item {
  display: flex;
  align-items: center;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  font-size: var(--font-size-subheadline);
  color: var(--text-primary);
  text-align: left;
}

.plus-item:hover {
  background: var(--bg-color);
}

.plus-ico {
  width: 26px;
  height: 26px;
  margin-right: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.04);
  color: var(--text-secondary);
}

.plus-ico.red {
  color: #E4574F;
  background: rgba(228, 87, 79, 0.1);
}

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
  border-radius: 8px;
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
  border-radius: 8px;
  border: 1px solid var(--border-color);
  background: var(--bg-color);
  color: var(--text-primary);
  font-size: var(--font-size-subheadline);
  outline: none;
}

.money-row input:focus {
  border-color: var(--primary-color);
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
  border-radius: 10px;
  background: var(--primary-color);
  color: #fff;
  font-size: var(--font-size-subheadline);
  font-weight: 600;
}

.money-submit:disabled {
  opacity: 0.6;
}

.chat-input {
  flex: 1;
  min-height: 44px;
  height: 44px;
  max-height: 120px;
  padding: 8px 14px;
  border: 0.5px solid var(--separator-color);
  border-radius: var(--radius-xl);
  font-size: var(--font-size-body);
  color: var(--text-primary);
  background: var(--bg-color);
  transition: border-color var(--duration-normal) var(--ease-standard);
  resize: none;
  font-family: inherit;
  line-height: 1.4;
  box-sizing: border-box;
  outline: none;
}

.chat-input:focus {
  border-color: var(--primary-color);
}

.send-btn {
  min-height: 44px;
  padding: 8px 20px;
  background: var(--primary-color);
  color: #FFFFFF;
  border-radius: var(--radius-pill);
  font-size: var(--font-size-footnote);
  font-weight: var(--font-weight-semibold);
  transition: background var(--duration-normal) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.send-btn:hover {
  background: var(--primary-hover);
}

.send-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.send-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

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

.form-input:focus {
  border-color: var(--primary-color);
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
  background: var(--primary-color);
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
  background: var(--primary-color);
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

.member-select-item:hover {
  background: var(--bg-color);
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
}

.member-select-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--primary-color);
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

/* Settings Panel */
.settings-panel {
  position: fixed;
  top: 0;
  right: 0;
  width: 360px;
  height: 100%;
  background: var(--card-bg);
  border-left: 0.5px solid var(--separator-color);
  z-index: 1500;
  display: flex;
  flex-direction: column;
  box-shadow: var(--shadow-lg);
}

.settings-panel-sm {
  width: 300px;
}

.settings-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 24px;
  border-bottom: 0.5px solid var(--separator-color);
  flex-shrink: 0;
}

.settings-title {
  font-size: var(--font-size-subheadline);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  margin: 0;
}

.settings-close {
  min-width: 44px;
  min-height: 44px;
  width: 44px;
  height: 44px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-callout);
  color: var(--text-secondary);
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.settings-close:hover {
  background: var(--bg-color);
  color: var(--text-primary);
}

.settings-close:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.settings-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px 24px;
}

.settings-section {
  margin-bottom: 24px;
}

.settings-section-title {
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--text-secondary);
  margin-bottom: 12px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

/* Member list in settings */
.member-list {
  margin-bottom: 12px;
}

.member-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
}

.member-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--primary-color);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-body);
  font-weight: 600;
  color: #FFFFFF;
  flex-shrink: 0;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif;
}

.member-avatar-wrap {
  position: relative;
  flex-shrink: 0;
}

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
  font-size: var(--font-size-body);
  color: var(--text-primary);
  flex: 1;
}

.member-crown {
  font-size: var(--font-size-caption);
  color: var(--warning-color);
}

.member-role {
  font-size: var(--font-size-caption2);
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  font-weight: 500;
  flex-shrink: 0;
}

.role-owner {
  background: rgba(var(--warning-rgb), 0.12);
  color: var(--warning-color);
}

.role-admin {
  background: rgba(var(--primary-rgb), 0.12);
  color: var(--info-color);
}



.role-member {
  background: var(--bg-color);
  color: var(--text-tertiary);
}

.member-kick-btn {
  min-width: 44px;
  min-height: 44px;
  width: 44px;
  height: 44px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-caption1);
  color: var(--text-tertiary);
  background: transparent;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
  flex-shrink: 0;
}

.member-kick-btn:hover {
  background: rgba(var(--danger-rgb), 0.1);
  color: var(--danger-color);
}

.member-kick-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.editable-title {
  cursor: pointer;
  transition: color var(--duration-fast) var(--ease-standard);
}

.editable-title:hover {
  color: var(--primary-color);
}

.title-edit-icon {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  margin-left: 6px;
  vertical-align: middle;
}

.editable-title:hover .title-edit-icon {
  color: var(--primary-color);
}

.group-name-edit-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
}

.group-name-edit-input {
  flex: 1;
  min-height: 44px;
  height: 44px;
  padding: 0 10px;
  border: 0.5px solid var(--primary-color);
  border-radius: var(--radius-md);
  font-size: var(--font-size-callout);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  background: var(--bg-color);
  min-width: 0;
  transition: border-color var(--duration-normal) var(--ease-standard);
}

.group-name-edit-input:focus {
  outline: none;
  border-color: var(--primary-color);
}

/* Announcement */
.announcement-display {
  background: var(--bg-color);
  border-radius: var(--radius-md);
  padding: 14px;
}

.announcement-content {
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}

.announcement-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 18px 0 6px;
  font-size: var(--font-size-sm);
  color: var(--text-tertiary);
}

.announcement-empty-icon {
  font-size: 22px;
  margin-bottom: 8px;
  opacity: 0.6;
}

.announcement-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.announcement-textarea {
  width: 100%;
  min-height: 44px;
  padding: 12px 14px;
  border: 0.5px solid var(--separator-color);
  border-radius: var(--radius-md);
  font-size: var(--font-size-footnote);
  color: var(--text-primary);
  background: var(--bg-color);
  resize: vertical;
  font-family: inherit;
  line-height: 1.5;
  transition: border-color var(--duration-normal) var(--ease-standard);
}

.announcement-textarea:focus {
  border-color: var(--primary-color);
}

.announcement-editor-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* Settings row */
.settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 0;
}

.settings-row-label {
  font-size: var(--font-size-body);
  color: var(--text-primary);
}

.settings-user-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-bottom: 0.5px solid var(--separator-color);
  margin-bottom: 8px;
}

.settings-user-avatar {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #FFFFFF;
  font-size: var(--font-size-headline);
  font-weight: 600;
  flex-shrink: 0;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif;
}

.settings-user-info {
  flex: 1;
  min-width: 0;
}

.settings-user-name {
  font-size: var(--font-size-callout);
  font-weight: 600;
  color: var(--text-primary);
}

.settings-user-realname {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  margin-top: 2px;
}

/* 私聊设置里的在线/离线状态（对齐 QQ 的资料卡状态行） */
.settings-user-status {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  margin-top: 2px;
}

.settings-user-status.online {
  color: var(--success-color, #34c759);
}

.settings-remark-input {
  flex: 1;
  max-width: 180px;
  min-height: 44px;
  padding: 4px 8px;
  font-size: var(--font-size-footnote);
  text-align: right;
  background: transparent;
  border: 0.5px solid transparent;
  border-radius: var(--radius-sm);
  transition: border-color var(--duration-normal) var(--ease-standard), background var(--duration-normal) var(--ease-standard);
}

.settings-remark-input:focus {
  border-color: var(--primary-color);
  background: var(--bg-color);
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

/* Settings action buttons */
.settings-action-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  padding: 10px 14px;
  border-radius: var(--radius-md);
  font-size: var(--font-size-footnote);
  color: var(--primary-color);
  background: var(--primary-light);
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
  margin-top: 8px;
}

.settings-action-btn:hover {
  background: rgba(var(--primary-rgb), 0.14);
}

.settings-action-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.settings-danger-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  padding: 10px 14px;
  border-radius: var(--radius-md);
  font-size: var(--font-size-footnote);
  color: var(--danger-color);
  background: rgba(var(--danger-rgb), 0.08);
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
  margin-top: 8px;
}

.settings-danger-btn:hover {
  background: rgba(var(--danger-rgb), 0.14);
}

.settings-danger-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

/* Transitions */
/* 侧栏抽屉：大位移场景，用 normal（0.22s）。此前用 slow(0.35s) 明显拖沓。
   曲线改用 decelerate（进场利落），离场走 accelerate。 */
.slide-right-enter-active {
  transition: transform var(--duration-normal) var(--ease-decelerate);
}

.slide-right-leave-active {
  transition: transform var(--duration-fast) var(--ease-accelerate);
}

.slide-right-enter,
.slide-right-leave-to {
  transform: translateX(100%);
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
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 24px;
  border-bottom: 0.5px solid var(--separator-color);
  background: var(--card-bg);
}

/* 搜索导航：命中计数 + 上下条切换（对齐 QQ） */
.search-nav {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.search-nav-count {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  min-width: 42px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.search-nav-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard);
}

.search-nav-btn:hover:not(:disabled) {
  background: var(--bg-color);
  color: var(--primary-color);
}

.search-nav-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.search-input-wrap {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--bg-color);
  border: 0.5px solid var(--separator-color);
  border-radius: var(--radius-pill);
  padding: 0 12px;
  min-height: 44px;
  height: 44px;
  transition: border-color var(--duration-normal) var(--ease-standard);
}

.search-input-wrap:focus-within {
  border-color: var(--primary-color);
}

.search-input-icon {
  font-size: var(--font-size-footnote);
  color: var(--text-tertiary);
  flex-shrink: 0;
}

.search-input {
  flex: 1;
  border: none;
  background: transparent;
  font-size: var(--font-size-body);
  color: var(--text-primary);
  outline: none;
  min-width: 0;
}

.search-clear {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  font-size: var(--font-size-caption1);
  color: var(--text-tertiary);
  flex-shrink: 0;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.search-clear:hover {
  background: var(--border-color);
}

.search-clear:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.search-close-btn {
  min-height: 44px;
  font-size: var(--font-size-footnote);
  color: var(--primary-color);
  padding: 6px 12px;
  flex-shrink: 0;
  transition: opacity var(--duration-fast) var(--ease-standard);
}

.search-close-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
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
  background: var(--primary-color);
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
  color: #FFFFFF;
  background: var(--accent-community);
  border-radius: var(--radius-xs);
  padding: 1px 5px;
  margin-left: 6px;
  vertical-align: middle;
  line-height: 1.4;
}

.remote-count {
  color: var(--primary-color);
}

/* Landscape tablet optimization */
@media (min-width: 1024px) and (orientation: landscape) {
  .chat-sidebar { width: 240px; }
  .sidebar-tab { padding: 10px 0; font-size: var(--font-size-sm); }
  .sidebar-list { padding: 6px; }
  .chat-item { padding: 8px; gap: 8px; border-radius: var(--radius-md); }
  .chat-item-icon { width: 36px; height: 36px; border-radius: var(--radius-md); font-size: var(--font-size-sm); }
  .chat-item-avatar { width: 36px; height: 36px; font-size: var(--font-size-callout); }
  .chat-item-name { font-size: var(--font-size-sm); }
  .chat-item-preview { font-size: var(--font-size-caption); }
  .chat-header { padding: 12px 20px; }
  .chat-title { font-size: var(--font-size-callout); gap: 8px; }
  .chat-messages { padding: 16px 20px; }
  .chat-input-area { padding: 12px 20px; }
  .settings-panel { width: 320px; }
  .settings-panel-sm { width: 260px; }
  .settings-header { padding: 14px 18px; }
  .settings-body { padding: 12px 18px; }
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
    width: min(300px, 84vw);
    transform: translateX(-100%);
    transition: transform var(--duration-normal) var(--ease-standard), box-shadow var(--duration-normal) var(--ease-standard);
  }

  .chat-sidebar.sidebar-open {
    transform: translateX(0);
    box-shadow: var(--shadow-lg);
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

  .chat-header {
    padding: 12px 16px;
    gap: 8px;
  }

  .chat-messages {
    padding: 14px 16px;
  }

  .chat-input-area {
    padding: 12px 16px;
  }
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
  border-radius: 10px;
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  cursor: pointer;
}
.pk-skin-tip:active { transform: scale(0.99); }
.pk-skin-swatch {
  width: 22px;
  height: 22px;
  border-radius: 6px;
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
  border-radius: 12px;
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
  border-radius: 12px;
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
  border-radius: 4px;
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
.pk-detail-amount { font-size: 15px; font-weight: 600; color: #E4574F; }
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
  border-radius: 14px 14px 10px 10px;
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
  border-radius: 10px 10px 14px 14px;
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
  border-radius: 7px;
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
  border-radius: 12px 12px 6px 6px;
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
  border-radius: 3px;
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
  border-radius: 9px;
  /* 中性灰底：以前是 rgba(255,255,255,.06)，浅色主题下整个分段控件隐形 */
  background: rgba(127, 127, 127, 0.14);
}
.scope-seg button {
  padding: 5px 14px;
  border-radius: 7px;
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
  border-radius: 12px;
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
  border-radius: 10px;
  background: rgba(127, 127, 127, 0.14);
  color: var(--text-secondary);
  font-size: 11px;
}
.pkt-pick { border: 1px solid var(--border-color); border-radius: 12px; padding: 10px 12px; margin-bottom: 10px; }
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
  border-radius: 5px;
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
  border-radius: 12px;
  border: 1px solid rgba(255, 216, 118, 0.5);
  background: rgba(90, 12, 8, 0.22);
  color: #FFEDCB;
  text-align: center;
  font-size: 16px;
  letter-spacing: 1px;
  outline: none;
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.18);
}
.open-pk-phrase input:focus { border-color: #FFD876; background: rgba(90, 12, 8, 0.3); }
.open-pk-phrase input::placeholder { color: rgba(255, 237, 203, 0.55); }
.open-pk-phrase-tip { margin-top: 8px; font-size: 11px; color: rgba(255, 237, 203, 0.65); }

/* ===== 聊天体验 v2：可见的等待 / 错误出口 / 平板换行 ===== */
/* 不使用 flex gap：基线 Chrome 80 不支持，间距一律用 margin。 */
.chat-empty-hint { margin-top: 8px; font-size: 12px; opacity: .72; }
.chat-retry-btn {
  margin-top: 14px; min-height: 44px; padding: 0 20px;
  border: none; border-radius: 12px; cursor: pointer;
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
  background: var(--card-bg, #fff); border-radius: 16px; padding: 10px 14px;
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
.newline-btn {
  flex: 0 0 auto; min-width: 44px; min-height: 44px;
  border: none; background: transparent; border-radius: 10px; cursor: pointer;
  color: var(--text-secondary, #8a8f98);
}
.newline-btn:active { background: rgba(127,127,127,.12); }
.ctx-reactions {
  display: flex; align-items: center; justify-content: space-around;
  padding: 6px 4px 8px; border-bottom: 1px solid rgba(127,127,127,.18);
}
.ctx-reaction {
  min-width: 44px; min-height: 44px; border: none; background: transparent;
  font-size: 20px; line-height: 1; cursor: pointer; border-radius: 10px;
}
.ctx-reaction:active { background: rgba(127,127,127,.14); transform: scale(.92); }
</style>
