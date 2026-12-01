<template>
  <div class="admin-page">
    <aside class="admin-sidebar" aria-label="管控中心导航">
    <AppNavBar title="管控中心" class="admin-nav" :floating="false" />
    <div class="admin-nav-search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input v-model="tabSearch" type="search" placeholder="搜索功能" aria-label="搜索管理功能" /></div>
    <!-- Tab Navigation -->
    <nav class="admin-tabs" aria-label="管理分类">
      <button
        v-for="tab in filteredTabs"
        :key="tab.key"
        class="admin-tab"
        :class="{ active: activeTab === tab.key }"
        :aria-current="activeTab === tab.key ? 'page' : null"
        @click="switchTab(tab.key)"
      >
        <span class="admin-tab-icon" :class="'admin-tab-icon-' + tab.key" aria-hidden="true"><i :class="tab.icon"></i></span>
        <span class="admin-tab-label">{{ tab.label }}</span>
      </button>
    </nav>
    </aside>
    <!-- Content Area with Transition -->
    <div class="admin-content scrollbar-thin">
      <transition name="tab-fade" mode="out-in">

        <!-- ========== 用户管理 ========== -->
        <div v-if="activeTab === 'users'" key="users" class="admin-section">
          <div class="section-toolbar">
            <div class="toolbar-left">
              <input
                v-model="userSearch"
                class="search-input"
                aria-label="搜索用户"
                placeholder="搜索用户..."
                @input="onUserSearchInput"
              />
              <select v-model="userRoleFilter" class="filter-select" aria-label="用户角色" @change="applyUserFilters">
                <option value="">全部角色</option>
                <option value="admin">管理员</option>
                <option value="officer">班干</option>
                <option value="user">普通用户</option>
              </select>
              <select v-model="userStatusFilter" class="filter-select" aria-label="用户状态" @change="applyUserFilters">
                <option value="">全部状态</option>
                <option value="active">正常</option>
                <option value="disabled">已禁用</option>
              </select>
              <select v-model="userClassFilter" class="filter-select" aria-label="所属班级" @change="loadUsers">
                <option value="">全部班级</option>
                <option v-for="cls in availableClasses" :key="cls.id" :value="cls.id">{{ cls.name }}</option>
              </select>
            </div>
            <div class="toolbar-right">
              <button
                v-if="isAdmin"
                class="action-btn danger-btn"
                @click="resetAllLevels"
              >重置所有人等级</button>
              <button
                v-if="selectedUsers.length > 0"
                class="action-btn"
                @click="batchBanUsers"
              >批量封禁 ({{ selectedUsers.length }})</button>
              <button
                v-if="selectedUsers.length > 0"
                class="action-btn"
                @click="batchUnbanUsers"
              >批量解禁 ({{ selectedUsers.length }})</button>
              <button
                v-if="selectedUsers.length > 0 && isAdmin"
                class="action-btn danger-btn"
                @click="batchDeleteUsers"
              >批量删除 ({{ selectedUsers.length }})</button>
              <span v-if="selectedUsers.length > 0 && isClassAdmin" class="btn-group">
                <button class="action-btn btn-group-label" disabled>超能岛浏览器</button>
                <button class="action-btn" @click="batchToggleBrowser(true)">开</button>
                <button class="action-btn" @click="batchToggleBrowser(false)">关</button>
              </span>
              <button
                v-if="selectedUsers.length > 0"
                class="action-btn"
                @click="copySelectedUserInfo"
              >复制信息 ({{ selectedUsers.length }})</button>
              <button class="action-btn" @click="toggleSelectAll">
                {{ isAllSelected ? '取消全选' : '全选' }}
              </button>
            </div>
          </div>

          <!-- Loading State -->
          <div v-if="usersLoading" class="loading-container">
            <div class="spinner"></div>
            <p>加载用户列表中...</p>
          </div>

          <!-- Empty State -->
          <div v-else-if="filteredUsers.length === 0 && !usersLoading" class="empty-state">
            <div class="empty-icon"><i class="fa-solid fa-users"></i></div>
            <p class="empty-text">{{ userSearch || userRoleFilter || userStatusFilter ? '未找到匹配结果' : '暂无用户' }}</p>
          </div>

          <!-- User Table -->
          <div v-else class="data-table-wrapper users-table-wrapper">
            <table class="data-table users-table">
              <colgroup>
                <col class="users-col-check" />
                <col class="users-col-id" />
                <col />
                <col class="users-col-real" />
                <col class="users-col-role" />
                <col class="users-col-status" />
                <col class="users-col-actions" />
              </colgroup>
              <thead>
                <tr>
                  <th class="col-checkbox"><label class="users-select"><input type="checkbox" aria-label="选择全部用户" :checked="isAllSelected" @change="toggleSelectAll" /></label></th>
                  <th>用户ID</th>
                  <th>网名</th>
                  <th>真实姓名</th>
                  <th>角色</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(user, index) in displayedUsers"
                  :key="user.user_id"
                  :class="{ 'expanded-row': expandedUserId === user.user_id, 'row-even': index % 2 === 0 }"
                  @click="toggleUserDetail(user)"
                >
                  <td class="col-checkbox" data-label="选择用户" @click.stop>
                    <label class="users-select"><input type="checkbox" :aria-label="'选择用户 ' + user.net_name" :value="user.user_id" v-model="selectedUsers" :disabled="user.is_class_admin" /></label>
                  </td>
                  <td data-label="用户ID"><span class="users-value">{{ user.user_id }}</span></td>
                  <td data-label="网名"><span class="users-value">
                    <strong>{{ user.net_name }}</strong>
                    <span v-if="user.is_admin" class="role-badge admin-badge">班管</span>
                  </span></td>
                  <td data-label="真实姓名"><span class="users-value">{{ user.real_name || '-' }}</span></td>
                  <td data-label="角色"><span class="users-value">
                    <span v-if="user.is_admin" class="role-badge admin-badge">班管</span>

                    <span v-else class="role-badge user-badge">用户</span>
                  </span></td>
                  <td data-label="状态"><span class="users-value">
                    <span class="status-badge" :class="user.status === 'disabled' ? 'disabled' : 'active'">
                      {{ user.status === 'disabled' ? '已禁用' : '正常' }}
                    </span>
                  </span></td>
                  <td class="action-cell" data-label="操作" @click.stop>
                    <div class="users-actions">
                    <template v-if="!user.is_class_admin">
                      <button v-if="isAdmin" class="table-btn sm edit" @click="editUserDetail(user)">编辑</button>
                      <button v-if="isAdmin" class="table-btn sm" @click="resetUserPassword(user)">重置密码</button>
                      <button class="table-btn sm" :class="user.status === 'disabled' ? 'enable' : 'disable'" @click="toggleUser(user)">
                        {{ user.status === 'disabled' ? '解禁' : '封禁' }}
                      </button>
                      <button v-if="isAdmin" class="table-btn sm danger" @click="deleteUser(user)">删除</button>
                    </template>
                    <template v-else>
                      <span class="protected-hint"><i class="fa-solid fa-shield-halved"></i> 班管</span>
                      <!-- 班管行原本无任何操作入口：班管自己忘记密码同样需要找回，故保留重置密码 -->
                      <button v-if="isAdmin" class="table-btn sm" @click="resetUserPassword(user)">重置密码</button>
                    </template>
                    </div>
                  </td>
                </tr>
                <!-- User Detail Expanded Row -->
                <tr v-if="expandedUserId && expandedUserDetail && expandedUserId === expandedUserDetail.user_id" class="detail-row">
                  <td colspan="7">
                    <div class="user-detail-panel">
                      <div class="detail-grid">
                        <div class="detail-item">
                          <span class="detail-label">性别</span>
                          <span class="detail-value">{{ expandedUserDetail.gender || '未设置' }}</span>
                        </div>
                        <div class="detail-item">
                          <span class="detail-label">角色</span>
                          <span class="detail-value">
                            <span v-if="expandedUserDetail.is_admin" class="role-badge admin-badge">班管</span>
                            <span v-else>普通用户</span>
                          </span>
                        </div>
                        <div v-if="expandedUserDetail.role === 'officer' && expandedUserDetail.officer_permissions" class="detail-item">
                          <span class="detail-label">班干权限</span>
                          <span class="detail-value">
                            <span v-for="perm in parseOfficerPermissions(expandedUserDetail.officer_permissions)" :key="perm" class="perm-tag">{{ perm }}</span>
                            <span v-if="parseOfficerPermissions(expandedUserDetail.officer_permissions).length === 0">无</span>
                          </span>
                        </div>
                        <div v-if="expandedUserDetail.status === 'disabled'" class="detail-item">
                          <span class="detail-label">封禁原因</span>
                          <span class="detail-value ban-reason-text">{{ expandedUserDetail.ban_reason || '未说明' }}</span>
                        </div>
                        <div v-if="expandedUserDetail.status === 'disabled' && expandedUserDetail.ban_expires_at" class="detail-item">
                          <span class="detail-label">解封时间</span>
                          <span class="detail-value">{{ formatDate(expandedUserDetail.ban_expires_at) }}</span>
                        </div>
                        <div class="detail-item">
                          <span class="detail-label">注册时间</span>
                          <span class="detail-value">{{ formatDate(expandedUserDetail.created_at) }}</span>
                        </div>
                        <div class="detail-item">
                          <span class="detail-label">最后登录</span>
                          <span class="detail-value">{{ formatDate(expandedUserDetail.last_login) || '从未登录' }}</span>
                        </div>
                        <div class="detail-item">
                          <span class="detail-label">所属分组</span>
                          <span class="detail-value">{{ expandedUserDetail.groups ? expandedUserDetail.groups.join(', ') : '无' }}</span>
                        </div>
                      </div>
                      <div class="detail-actions-row">
                        <button v-if="isAdmin && (!expandedUserDetail.is_class_admin || expandedUserDetail.user_id === currentUser.user_id)" class="table-btn sm edit-detail-btn" @click.stop="editUserDetail(expandedUserDetail)">编辑信息</button>
                        <button v-if="isAdmin && expandedUserDetail.role !== 'officer' && !expandedUserDetail.is_admin && !expandedUserDetail.is_class_admin" class="table-btn sm" @click.stop="setAsOfficer(expandedUserDetail)">设为班干</button>
                        <button v-if="isAdmin && expandedUserDetail.role === 'officer' && !expandedUserDetail.is_admin && !expandedUserDetail.is_class_admin" class="table-btn sm" @click.stop="removeOfficer(expandedUserDetail)">撤销班干</button>
                      </div>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
            <!-- Load More Button -->
            <div v-if="filteredUsers.length > userPageSize" class="load-more-wrap">
              <button class="load-more-btn" @click="loadMoreUsers">
                {{ displayedUsers.length >= filteredUsers.length ? '已显示全部' : '加载更多 (' + displayedUsers.length + '/' + filteredUsers.length + ')' }}
              </button>
            </div>
          </div>
        </div>

        <!-- ========== 学元管理 ========== -->
        <div v-if="activeTab === 'xueyuan'" key="xueyuan" class="admin-section">
          <div v-if="!xyMeshLocked" class="section-toolbar">
            <div class="toolbar-left">
              <h3 class="sub-title">学元发行与对账</h3>
              <span class="xy-rate">1 元 = {{ xySummary ? xySummary.yuan_rate : 1000 }} 学元</span>
              <!-- 组网视角切换：主班班管在本班与从班之间切换，数据与操作实时作用于对端 -->
              <span v-if="xyMeshInfo.role === 'master' && xyMeshInfo.peers.length" class="xy-view-chips">
                <button class="view-chip" :class="{ active: xyView === 'local' }" @click="switchXyView('local')">本班</button>
                <button v-for="p in xyMeshInfo.peers" :key="p.class" class="view-chip" :class="{ active: xyView === p.class }" @click="switchXyView(p.class)">{{ p.class }} 班</button>
              </span>
            </div>
            <div class="toolbar-right">
              <button class="action-btn" :disabled="xyLoading" @click="loadXueyuan">
                <i class="fa-solid fa-rotate" :class="{ spinning: xyLoading }"></i> 刷新
              </button>
            </div>
          </div>

          <!-- 一个入口看清六套自检：独立组件，拉不到时显示错误态而不是伪装正常 -->
          <XueyuanOverview v-if="!xyMeshLocked" />

          <!-- 从班视角提示条 -->
          <div v-if="xyViewPeer" class="mesh-banner">
            <i class="fa-solid fa-tower-broadcast"></i>
            正在通过组网管理 <b>{{ xyView }} 班</b> 的学元：下方数据实时来自该班服务器，充值 / 撤回 / 提现审批会直接在该班账本上执行。
            这些学员不会出现在「用户管理」里 —— 学元管理与用户管理是两本册子。
          </div>

          <div v-if="!xyMeshLocked && xyLoading && !xySummary" class="loading-container">
            <div class="spinner"></div>
            <p>正在读取学元账本...</p>
          </div>

          <template v-else-if="!xyMeshLocked">
            <div class="stats-grid" style="margin-bottom:16px">
              <div class="stat-card">
                <div class="stat-icon"><i class="fa-solid fa-wallet"></i></div>
                <div class="stat-info">
                  <div class="stat-value">{{ xyMoney(xySummary && xySummary.cash) }}</div>
                  <div class="stat-label">充值学元（可提现）</div>
                </div>
              </div>
              <div class="stat-card">
                <div class="stat-icon"><i class="fa-solid fa-gift"></i></div>
                <div class="stat-info">
                  <div class="stat-value">{{ xyMoney(xySummary && xySummary.grant) }}</div>
                  <div class="stat-label">赠送学元（可转账/红包，不可购物）</div>
                </div>
              </div>
              <div class="stat-card">
                <div class="stat-icon"><i class="fa-solid fa-circle-plus"></i></div>
                <div class="stat-info">
                  <div class="stat-value">{{ xyMoney(xySummary && xySummary.recharged_today) }}</div>
                  <div class="stat-label">今日充值</div>
                </div>
              </div>
              <div class="stat-card">
                <div class="stat-icon"><i class="fa-solid fa-money-bill-wave"></i></div>
                <div class="stat-info">
                  <div class="stat-value">{{ (xySummary && xySummary.pending_withdraw_count) || 0 }}</div>
                  <div class="stat-label">待审批提现（{{ xyMoney(xySummary && xySummary.pending_withdraw_cent / 100) }} 学元）</div>
                </div>
              </div>
              <div class="stat-card">
                <div class="stat-icon"><i class="fa-solid fa-dice"></i></div>
                <div class="stat-info">
                  <div class="stat-value">{{ xyMoney(xySummary && xySummary.practice) }}</div>
                  <div class="stat-label">练习金总量（封闭，不可花/不可提）</div>
                </div>
              </div>
              <div class="stat-card">
                <div class="stat-icon"><i class="fa-solid fa-seedling"></i></div>
                <div class="stat-info">
                  <div class="stat-value">{{ xyMoney(xySummary && xySummary.gift_issued_total) }}</div>
                  <div class="stat-label">累计赠金发行（不含充值）</div>
                </div>
              </div>
            </div>

            <!-- 币值健康度：印钞速度 / 回笼率 / 兑付敞口，只读建议 -->
            <div v-if="xyHealth" class="xy-health" :class="'lv-' + xyHealth.level">
              <div class="xy-health-head">
                <i class="fa-solid fa-heart-pulse"></i>
                <b>币值健康度</b>
                <span class="xy-health-badge">{{ healthLevelText(xyHealth.level) }}</span>
                <span class="xy-health-win">近 {{ xyHealth.window_days }} 天 · {{ xyHealth.accounts }} 个账户</span>
              </div>
              <div class="xy-health-metrics">
                <span>人均日铸币 <b>{{ xyHealth.mint_per_student_day_yuan }}</b> 元</span>
                <span>回笼率 <b>{{ pct(xyHealth.sink_ratio) }}</b></span>
                <span>赠送学元占比 <b>{{ pct(xyHealth.grant_share) }}</b></span>
                <span>货币深度 <b>{{ xyHealth.depth_days }}</b> 天</span>
                <span>可提现敞口 <b>{{ xyMoney(xyHealth.withdrawable) }}</b> 学元</span>
                <span class="xy-health-practice" title="练习金只能在证券里买卖，不能转账、发红包、买东西、提现 —— 它印多少都不会让消费市场的钱变毛">
                  练习金 <b>{{ xyMoney(xyHealth.practice) }}</b> 学元（封闭）
                </span>
              </div>
              <ul v-if="xyHealth.warnings && xyHealth.warnings.length" class="xy-health-warn">
                <li v-for="w in xyHealth.warnings" :key="w.code" :class="w.level">{{ w.text }}</li>
              </ul>
              <p v-else class="xy-health-ok">发行速度、回笼与兑付敞口都在安全区间。</p>
            </div>

            <!-- 学元账本（xy_ledger_*）：全平台唯一的记账真源，只读健康度 -->
            <div v-if="xyLedger" class="xy-ledger" :class="xyLedger.ok ? 'ok' : 'bad'">
              <div class="xy-ledger-head">
                <i class="fa-solid fa-book"></i>
                <b>学元账本健康度</b>
                <span class="xy-ledger-badge">{{ xyLedger.ok ? '不变量全绿' : (xyLedger.issues.length + ' 项异常') }}</span>
                <span class="xy-ledger-note">钱包 / 红包 / 收款 / 证券均已切到此账本</span>
              </div>
              <div class="xy-ledger-metrics">
                <span>账面现金 <b>{{ ledgerYuan(xyLedger.metrics.cash_on_book_cent) }}</b> 元</span>
                <span>可兑付敞口 <b>{{ ledgerYuan(xyLedger.metrics.cash_liability_cent) }}</b> 元</span>
                <span>真金台账 <b>{{ ledgerYuan(xyLedger.metrics.cashbook_liability_cent) }}</b> 元</span>
                <span>兑付覆盖率 <b>{{ ledgerPct(xyLedger.metrics.reserve_coverage) }}</b></span>
                <span>平台已实现毛利 <b>{{ ledgerYuan(xyLedger.metrics.gross_cent) }}</b> 元</span>
                <span v-if="xyLedger.loans && xyLedger.loans.ready">
                  学元贷款未还 <b>{{ loanMoney(xyLedger.loans.principal_outstanding) }}</b> 学元 · 逾期 <b>{{ xyLedger.loans.overdue }}</b> 笔
                </span>
              </div>
              <ul v-if="xyLedger.issues && xyLedger.issues.length" class="xy-ledger-issues">
                <li v-for="(it, idx) in xyLedger.issues" :key="idx">[{{ it.code }}] {{ it.detail }}</li>
              </ul>
              <p v-else class="xy-ledger-ok">按资产分组守恒、账面现金与真金台账、托管与未结订单三方对平。</p>
              <p class="xy-ledger-notice">
                2026-11-07 完成切换：可兑付余额已按真实充值校准，超出真金支撑的部分转为「只能花」的赠送学元，每人总资产不变。
                旧账本三张表（xy_account / xy_tx / xy_entry）已停止写入。
              </p>
            </div>

            <!-- 学元贷款：未还/逾期列表 + 坏账核销 -->
            <div v-if="xyLedger && xyLedger.loans && xyLedger.loans.ready" class="xy-loans">
              <div class="xy-loans-head">
                <i class="fa-solid fa-hand-holding-dollar"></i>
                <b>学元贷款</b>
                <span class="xy-loans-badge" :class="{ bad: xyLedger.loans.overdue > 0 }">
                  未还 {{ loanMoney(xyLedger.loans.principal_outstanding) }} 学元 · 逾期 {{ xyLedger.loans.overdue }} 笔
                </span>
                <span class="xy-loans-note">
                  额度池 {{ loanMoney(xyLedger.loans.pool_used) }} / {{ loanMoney(xyLedger.loans.pool_cap) }} 学元
                  · 逾期本金 {{ loanMoney(xyLedger.loans.overdue_principal) }}
                  · 7 天内到期 {{ loanMoney(xyLedger.loans.due_7d_principal) }}
                  · 按时 {{ xyLedger.loans.on_time_repaid }} · 逾期还清 {{ xyLedger.loans.late_repaid }}
                  · 核销 {{ xyLedger.loans.written_off }}
                  · 信用 A{{ (xyLedger.loans.tiers || {}).A || 0 }} B{{ (xyLedger.loans.tiers || {}).B || 0 }} C{{ (xyLedger.loans.tiers || {}).C || 0 }} S{{ (xyLedger.loans.tiers || {}).S || 0 }}
                </span>
                <button class="xy-loans-refresh" :disabled="xyLoanBusy" @click="loadLoanAdmin">刷新</button>
              </div>
              <div v-if="xyLoanError && !xyLoanList.length" class="xy-loans-error">
                贷款列表加载失败，请稍后重试。不要把「拉不到」当成「没有未还贷款」。
              </div>
              <div v-else-if="xyLoanList.length" class="xy-loans-list">
                <template v-for="l in xyLoanList">
                  <div :key="l.id" class="xy-loan-row">
                    <span class="xyl-user">{{ l.user_name || l.user_id }}</span>
                    <span class="xyl-credit">{{ l.tier }} · {{ l.score }}</span>
                    <span class="xyl-amt">{{ l.product_name }} · 借 {{ loanMoney(l.principal) }} · 待还 {{ loanMoney(l.remaining) }}</span>
                    <span class="xyl-due" :class="{ bad: l.overdue }">
                      {{ l.overdue ? ('逾期 ' + l.overdue_days + ' 天') : ('下期 ' + formatDate(l.next_due_at || l.due_at)) }}
                    </span>
                    <span class="xyl-state">{{ l.in_grace ? '宽限期' : (l.overdue ? '逾期' : '还款中') }}</span>
                    <span class="xyl-auto" v-if="l.auto_repay" :class="{ forced: l.auto_repay_forced }"
                      :title="l.auto_repay_forced ? '津贴预支：强制用每日津贴自动还' : '学生已开启每日津贴自动还款'">津贴自动还</span>
                    <span class="xyl-actions">
                      <button class="xyl-btn ghost" :disabled="xyLoanBusy" @click="openCredit(l)">信用</button>
                      <button class="xyl-btn ghost" :disabled="xyLoanBusy" @click="adminExtend(l)">延期</button>
                      <button class="xyl-btn" :disabled="xyLoanBusy" @click="writeOffLoan(l)">核销</button>
                    </span>
                  </div>
                  <div v-if="xyCredit.open && xyCredit.userId === l.user_id" :key="'c' + l.id" class="xy-credit-panel">
                    <div v-if="xyCredit.loading" class="hint">加载中…</div>
                    <div v-else-if="xyCredit.error" class="xy-loans-error">{{ xyCredit.error }}</div>
                    <template v-else-if="xyCredit.data">
                      <div class="xy-credit-head">
                        <b>{{ xyCredit.data.user_name }}</b>
                        <span>{{ xyCredit.data.profile.tier }} · {{ xyCredit.data.profile.tier_name }} · {{ xyCredit.data.profile.score }} 分</span>
                        <span>额度 {{ loanMoney(xyCredit.data.limit) }} · 已用 {{ loanMoney(xyCredit.data.used) }}</span>
                        <span>按时 {{ xyCredit.data.on_time_count }} · 逾期 {{ xyCredit.data.late_count }}</span>
                        <span v-if="xyCredit.data.profile.blacklisted" class="bad">暂停至 {{ (xyCredit.data.profile.blacklist_until || '').slice(0, 10) }}</span>
                      </div>
                      <div class="xy-credit-actions">
                        <button :disabled="xyLoanBusy" @click="adminLimit(xyCredit.data.user_id)">限额</button>
                        <button :disabled="xyLoanBusy" @click="adminScore(xyCredit.data.user_id)">调分</button>
                        <button v-if="!xyCredit.data.profile.blacklisted" :disabled="xyLoanBusy" @click="adminBlacklist(xyCredit.data.user_id)">暂停借款</button>
                        <button v-else :disabled="xyLoanBusy" @click="adminUnblacklist(xyCredit.data.user_id)">解除暂停</button>
                      </div>
                      <div class="xy-credit-events">
                        <div v-for="(e, i) in xyCredit.data.events" :key="i" class="xy-credit-event">
                          <span>{{ e.reason }}</span>
                          <b>{{ e.delta > 0 ? '+' : '' }}{{ e.delta }}</b>
                          <em>{{ e.score_after }}</em>
                        </div>
                      </div>
                      <div v-if="xyCredit.data.audits && xyCredit.data.audits.length" class="xy-credit-audits">
                        <div v-for="(a, i) in xyCredit.data.audits" :key="i" class="xy-credit-audit">
                          {{ a.action }} · {{ a.operator }} · {{ a.reason || '无备注' }} · {{ formatDate(a.created_at) }}
                        </div>
                      </div>
                    </template>
                  </div>
                </template>
              </div>
              <p v-else class="xy-loans-empty">当前没有未还贷款。</p>
            </div>

            <!-- 小铺：商品上架 + 订单处理（结算/退款） -->
            <div class="xy-shop">
              <div class="xy-shop-head">
                <i class="fa-solid fa-store"></i>
                <b>班级小铺</b>
                <span class="xy-shop-badge">{{ xyOrders.length }} 笔待处理</span>
                <span class="xy-shop-note">结算=把钱付给卖家 · 退款=原路退回买家</span>
              </div>

              <div v-if="xyOrders.length" class="xy-order-list">
                <div v-for="o in xyOrders" :key="o.id" class="xy-order">
                  <span class="xo-name">{{ o.goods_name || ('订单 #' + o.id) }}</span>
                  <span class="xo-meta">{{ o.buyer_id }} · {{ ledgerYuan(o.face_cent) }} 元 × {{ o.qty || 1 }} · {{ orderStatusText(o.status) }}</span>
                  <span class="xo-actions">
                    <button class="xo-btn" :disabled="orderBusy" @click="settleOrder(o)">结算</button>
                    <button class="xo-btn danger" :disabled="orderBusy" @click="refundOrder(o)">退款</button>
                  </span>
                </div>
              </div>
              <p v-else class="xy-shop-empty">没有待处理的订单。学生兑换后，这里会出现「待结算」。</p>

              <div class="xy-goods-row" v-if="xyGoods.length">
                <span v-for="g in xyGoods" :key="g.id" class="xy-goods-chip">
                  {{ g.name }} · {{ ledgerYuan(g.price_cent) }} 元
                  · {{ Number(g.stock_qty) < 0 ? '不限量' : ('库存 ' + g.stock_qty) }}
                  <em @click="offShelf(g)">下架</em>
                </span>
              </div>

              <div class="xy-goods-form">
                <input v-model="newGoods.name" class="xg-input xg-name" placeholder="商品名" />
                <input v-model="newGoods.price" class="xg-input" placeholder="售价(元)" />
                <input v-model="newGoods.cost" class="xg-input" placeholder="成本(元)" />
                <input v-model="newGoods.stock" class="xg-input" placeholder="库存(空=不限)" />
                <select v-model="newGoods.kind" class="xg-input">
                  <option value="digital">数字</option>
                  <option value="physical">实物</option>
                  <option value="service">服务</option>
                </select>
                <button class="xg-add" :disabled="goodsBusy" @click="createGoods">上架</button>
              </div>
              <p class="xy-shop-tip">
                成本填真实进价（数字品一般是 0），只用于算毛利和成本台账。
                <b>定价用充值学元</b>：赠送学元可转账、发红包、跨班、投资，但买不了东西、也不可提现
                —— 商品订单只能用充值学元支付。所以单个商品定价别超过学生的充值余额。
              </p>
            </div>

            <div class="xy-audit" :class="xyAudit && xyAudit.ok ? 'ok' : 'bad'">
              <i :class="xyAudit && xyAudit.ok ? 'fa-solid fa-circle-check' : 'fa-solid fa-triangle-exclamation'"></i>
              <span class="xy-audit-main">
                <template v-if="xyAudit && xyAudit.ok">
                  对账通过：{{ xyAudit.accounts }} 个账户、{{ xyAudit.transactions }} 笔交易全部平账，资金池自洽。
                </template>
                <template v-else-if="xyAudit">
                  发现 {{ xyAudit.issues.length }} 项异常，请立即人工核查：
                  <em v-for="(it, idx) in xyAudit.issues" :key="idx">{{ it.detail }}</em>
                </template>
                <template v-else>尚未对账</template>
              </span>
              <button class="table-btn sm" @click="runXyAudit">重新对账</button>
            </div>

            <!-- 组网从班学员账号（学元视角）：镜像账号不会出现，点击可填入充值框 -->
            <div v-if="xyViewPeer" class="xy-card">
              <div class="xy-card-head">
                <h4><i class="fa-solid fa-users-rectangle"></i> {{ xyView }} 班学员账号</h4>
                <p>只显示该班真实学员（能登录的账号）。点「填入充值」把学号加入下方充值名单。</p>
              </div>
              <div v-if="!xyPeerStudents.length" class="xy-empty">该班还没有学员账户</div>
              <div v-else class="data-table-wrapper">
                <table class="data-table">
                  <thead><tr><th>学号</th><th>网名</th><th>姓名</th><th>充值学元</th><th>赠送学元</th><th>状态</th><th></th></tr></thead>
                  <tbody>
                    <tr v-for="s in xyPeerStudents" :key="s.user_id" :class="{ 'mesh-row-disabled': s.status === 'disabled' }">
                      <td>{{ s.user_id }}</td>
                      <td>{{ s.net_name }}</td>
                      <td>{{ s.real_name || '-' }}</td>
                      <td>{{ xyMoney(s.cash / 100) }}</td>
                      <td>{{ xyMoney(s.grant / 100) }}</td>
                      <td>{{ s.status === 'disabled' ? '停用' : '正常' }}</td>
                      <td><button class="table-btn sm" @click="pickPeerStudent(s.user_id)">填入充值</button></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <!-- 线下充值 -->
            <div class="xy-card">
              <div class="xy-card-head">
                <h4><i class="fa-solid fa-cash-register"></i> 线下充值</h4>
                <p>先当面收现金，再录系统。充值学元可买东西、转账、红包、跨班、投资，也可申请提现；赠送学元可转账、红包、跨班、投资，但买不了东西、不可提现。</p>
              </div>
              <div class="xy-form">
                <button class="table-btn sm xy-pick-btn" :disabled="xyRecharge.busy" @click="openXyPicker">
                  <i class="fa-solid fa-user-plus"></i> 选择学员
                </button>
                <input v-model="xyRecharge.userInput" class="search-input xy-input-wide" placeholder="也可手输学号（空格/逗号分隔），或点左侧选择" />
                <input v-model="xyRecharge.yuan" type="number" min="0" step="0.01" class="search-input xy-input-sm" placeholder="每人金额（元）" />
                <input v-model="xyRecharge.memo" class="search-input" maxlength="80" placeholder="备注，如：9 月班费充值" />
                <button class="btn-primary" :disabled="xyRecharge.busy || !xyRecharge.yuan || (!xyRecharge.userInput && !xyRecharge.selected.length)" @click="submitXyRecharge">
                  {{ xyRecharge.busy ? '录入中…' : '确认充值' }}
                </button>
              </div>
              <div v-if="xyRecharge.selected.length" class="xy-picked">
                <span v-for="id in xyRecharge.selected" :key="id" class="xy-pick-chip" :title="'点击移除 ' + id" @click="removeXyPick(id)">{{ id }} <i class="fa-solid fa-xmark"></i></span>
                <span class="xy-picked-count">已选 {{ xyRecharge.selected.length }} 人</span>
              </div>
              <p class="xy-foot-tip">
                按 1 元 = {{ xySummary ? xySummary.yuan_rate : 1000 }} 学元换算。单人单笔上限
                {{ xySummary && xySummary.limits ? xySummary.limits.max_recharge : '—' }} 学元，
                每学期累计上限
                {{ xySummary && xySummary.limits ? xySummary.limits.recharge_quota : '—' }} 学元
                —— 拆成多笔也会被拦。重复提交会按请求号去重，不会重复入账。
              </p>

              <!-- 选人弹层：本班拉用户管理同源数据；从班视角用 mesh 已拉的学员列表 -->
              <transition name="modal-fade">
                <div v-if="xyPicker.open" class="modal-overlay" @click.self="closeXyPicker">
                  <div class="modal-card xy-picker-card" @click.stop>
                    <h3 class="modal-title">选择要充值的学员（最多 50 人）</h3>
                    <input v-model="xyPicker.search" class="search-input xy-picker-search" :placeholder="xyViewPeer ? ('搜索 ' + xyView + ' 班学员（学号/网名/姓名）') : '搜索学员（学号/网名/姓名）'" />
                    <div class="xy-picker-list">
                      <div v-if="xyPicker.loading" class="xy-empty">正在加载学员列表…</div>
                      <div v-else-if="!filteredXyPicker.length" class="xy-empty">没有匹配的学员</div>
                      <div v-else class="xy-picker-rows">
                        <div v-for="u in filteredXyPicker" :key="u.user_id" class="xy-picker-row"
                          :class="{ picked: xyRecharge.selected.indexOf(u.user_id) > -1, disabled: u.status === 'disabled' }"
                          @click="toggleXyPick(u)">
                          <span class="xp-id">{{ u.user_id }}</span>
                          <span class="xp-name">{{ u.net_name }}<em v-if="u.real_name">{{ u.real_name }}</em></span>
                          <span v-if="u.status === 'disabled'" class="xp-tag">停用</span>
                          <i v-if="xyRecharge.selected.indexOf(u.user_id) > -1" class="fa-solid fa-circle-check"></i>
                        </div>
                      </div>
                    </div>
                    <div class="xy-picker-foot">
                      <span>已选 {{ xyRecharge.selected.length }} / 50 人</span>
                      <button class="btn-primary" @click="closeXyPicker">完成</button>
                    </div>
                  </div>
                </div>
              </transition>
            </div>

            <!-- 退款 -->
            <div class="xy-card">
              <div class="xy-card-head">
                <h4><i class="fa-solid fa-rotate-left"></i> 退款</h4>
                <p>活动取消、商品退换、收费录错时用。退款只动账面，现金由你线下交给学生；原因会写进他的流水，方便以后对账。</p>
              </div>
              <div class="xy-form">
                <input v-model="xyRefund.userId" class="search-input xy-input-sm" placeholder="退给谁（学号）" maxlength="32" />
                <input v-model="xyRefund.from" class="search-input xy-input-sm" placeholder="从谁退（学号）" maxlength="32" />
                <input v-model="xyRefund.yuan" type="number" min="0" step="0.01" class="search-input xy-input-sm" placeholder="金额（元）" />
                <select v-model="xyRefund.pool" class="search-input xy-input-sm">
                  <option value="cash">退回充值学元</option>
                  <option value="grant">退回赠送学元</option>
                </select>
                <input v-model="xyRefund.reason" class="search-input" maxlength="60" placeholder="退款原因，会写进学生流水" />
                <button class="btn-primary" :disabled="xyRefund.busy || !xyRefund.userId || !xyRefund.yuan || !xyRefund.reason" @click="submitXyRefund">
                  {{ xyRefund.busy ? '退款中…' : '确认退款' }}
                </button>
              </div>
              <p class="xy-foot-tip">
                必须从真实账户退：谁收的钱谁退，系统不垫付 —— 所以退款不会凭空增加流通量。
                线下现金要退用「撤回充值」，想奖励学生用「教师发放」。
              </p>
            </div>

            <!-- 提现审批 -->
            <div class="xy-card">
              <div class="xy-card-head">
                <h4><i class="fa-solid fa-money-bill-wave"></i> 提现审批
                  <span v-if="xyPending.length" class="xy-count">{{ xyPending.length }}</span>
                </h4>
                <p>请先当面交付现金，再点「通过」；通过后系统扣除冻结的充值学元。驳回则原路退回。</p>
              </div>
              <div v-if="!xyPending.length" class="xy-empty">暂无待审批的提现申请</div>
              <div v-else class="xy-list">
                <div v-for="w in xyPending" :key="w.id" class="xy-row">
                  <span class="xy-row-main">
                    <b>{{ w.user_id }} · {{ xyMoney(w.amount) }} 学元</b>
                    <span>{{ w.memo || '无备注' }} · {{ formatDate(w.created_at) }}</span>
                  </span>
                  <button class="table-btn sm enable" :disabled="xyReviewBusyId === w.id" @click="reviewXyWithdraw(w, true)">通过</button>
                  <button class="table-btn sm danger" :disabled="xyReviewBusyId === w.id" @click="reviewXyWithdraw(w, false)">驳回</button>
                </div>
              </div>
            </div>

            <!-- 台账 -->
            <div class="xy-card">
              <div class="xy-card-head">
                <h4><i class="fa-solid fa-receipt"></i> 最近充值记录</h4>
                <p>每笔充值都有独立请求号，可用于和线下现金对账。</p>
              </div>
              <div v-if="!xyRecharges.length" class="xy-empty">还没有充值记录</div>
              <div v-else class="data-table-wrapper">
                <table class="data-table">
                  <thead><tr><th>时间</th><th>用户</th><th>人民币</th><th>学元</th><th>操作人</th><th>备注</th><th>状态</th></tr></thead>
                  <tbody>
                    <tr v-for="r in xyRecharges" :key="r.id" :class="{ 'xy-revoked-row': r.revoked }">
                      <td>{{ formatDate(r.created_at) }}</td>
                      <td>{{ r.user_id }}</td>
                      <td>¥{{ xyMoney(r.yuan) }}</td>
                      <td>{{ xyMoney(r.amount) }}</td>
                      <td>{{ r.operator || '-' }}</td>
                      <td>{{ r.memo || '-' }}</td>
                      <td>
                        <span v-if="r.revoked" class="xy-revoked-tag" :title="r.revoke_reason || ''">已撤回</span>
                        <div v-else-if="xyRevoke.id === r.id" class="xy-revoke-box">
                          <button class="table-btn sm danger" :disabled="xyRevoke.busy" @click="submitRevoke(r)">
                            {{ xyRevoke.busy ? '撤回中…' : '确认撤回' }}
                          </button>
                          <button class="table-btn sm" :disabled="xyRevoke.busy" @click="cancelRevoke">取消</button>
                        </div>
                        <button v-else class="table-btn sm" @click="startRevoke(r)">撤回</button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div class="xy-card">
              <div class="xy-card-head">
                <h4><i class="fa-solid fa-clock-rotate-left"></i> 提现记录</h4>
              </div>
              <div v-if="!xyWithdrawals.length" class="xy-empty">还没有提现记录</div>
              <div v-else class="data-table-wrapper">
                <table class="data-table">
                  <thead><tr><th>时间</th><th>用户</th><th>学元</th><th>状态</th><th>审批人</th><th>备注</th></tr></thead>
                  <tbody>
                    <tr v-for="w in xyWithdrawals" :key="w.id">
                      <td>{{ formatDate(w.created_at) }}</td>
                      <td>{{ w.user_id }}</td>
                      <td>{{ xyMoney(w.amount) }}</td>
                      <td><span class="xy-status" :class="w.status">{{ xyWithdrawStatus(w.status) }}</span></td>
                      <td>{{ w.reviewer || '-' }}</td>
                      <td>{{ w.review_memo || w.memo || '-' }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </template>

          <!-- 组网学元配置：班管可自助（member 自锁后的唯一自救通道）。
               999999 是开发账号不日常使用，所以配置权给到班管而非收紧到系统管理员。 -->
          <div v-if="isAdmin" class="xy-card">
            <div class="xy-card-head">
              <h4><i class="fa-solid fa-network-wired"></i> 组网学元配置</h4>
              <p>主班班管可在自家管控中心同时管理组网内各班的充值与学元；从班班管的学元管理会被隐藏并封锁（其余班级管理不受影响）。命令通道与跨班支付共用 RELAY_SECRET 验签，配置即时生效、无需重启。</p>
            </div>
              <div v-if="meshConfigError" class="xy-error">
                组网配置加载失败：{{ meshConfigError }}
                <button class="table-btn sm" @click="loadMeshConfig">重试</button>
              </div>
              <div class="xy-form">
                <select v-model="meshForm.role" class="search-input xy-input-sm" @change="changeMeshRole">
                  <option value="">不参与组网</option>
                  <option value="master">学元主班（统管组网）</option>
                  <option value="member">学元从班（移交主班）</option>
                </select>
                <button class="btn-primary" :disabled="meshForm.busy" @click="saveMeshConfig">
                  {{ meshForm.busy ? '保存中…' : '保存配置' }}
                </button>
                <span v-if="!meshForm.secretReady" class="mesh-warn">未配置 RELAY_SECRET，组网命令将无法验签</span>
              </div>
              <div v-if="meshForm.role === 'master'" class="mesh-peers">
                <div v-for="(p, idx) in meshForm.peers" :key="idx" class="xy-form mesh-peer-row">
                  <input v-model="p.class" class="search-input xy-input-sm" maxlength="2" placeholder="从班班号（两位）" />
                  <input v-model="p.base" class="search-input xy-input-wide" placeholder="从班服务器基址，如 http://192.168.1.20:9001" />
                  <button class="table-btn sm" :disabled="meshForm.busy || !p.base" @click="testMeshPeer(p)">测试</button>
                  <button class="table-btn sm danger" :disabled="meshForm.busy" @click="meshForm.peers.splice(idx, 1)">移除</button>
                  <span class="mesh-test-msg" :class="{ ok: p._ok === true, bad: p._ok === false }">{{ p._msg }}</span>
                </div>
                <button class="table-btn sm" :disabled="meshForm.busy" @click="meshForm.peers.push({ class: '', base: '', _msg: '', _ok: null })">
                  <i class="fa-solid fa-plus"></i> 添加从班
                </button>
              </div>
              <div v-else-if="meshForm.role === 'member'" class="mesh-peers">
                <div class="xy-form mesh-peer-row">
                  <input v-model="meshPeerClass" class="search-input xy-input-sm" maxlength="2" placeholder="主班班号（两位）" />
                  <input v-model="meshPeerBase" class="search-input xy-input-wide" placeholder="主班服务器基址，如 http://192.168.1.10:9001" />
                  <button class="table-btn sm" :disabled="meshForm.busy || !meshPeerBase" @click="testMeshPeer(meshForm.peers[0])">测试</button>
                  <span class="mesh-test-msg" :class="{ ok: meshForm.peers[0] && meshForm.peers[0]._ok === true, bad: meshForm.peers[0] && meshForm.peers[0]._ok === false }">{{ meshForm.peers[0] ? meshForm.peers[0]._msg : '' }}</span>
                </div>
              </div>
              <!-- 组网命令审计：主班对本班的每一笔操作都可追溯（排障/对账） -->
              <div v-if="meshForm.role" class="mesh-log">
                <div class="mesh-log-head">
                  <b>组网命令审计（最近 {{ meshLogs.length }} 条）</b>
                  <button class="table-btn sm" @click="loadMeshLog">刷新</button>
                </div>
                <div v-if="meshLogError" class="xy-error">
                  审计日志加载失败：{{ meshLogError }}
                  <button class="table-btn sm" @click="loadMeshLog">重试</button>
                </div>
                <div v-else-if="!meshLogs.length" class="xy-empty">还没有组网命令记录</div>
                <table v-else class="data-table">
                  <thead><tr><th>时间</th><th>命令</th><th>状态</th><th>操作者</th><th>备注</th></tr></thead>
                  <tbody>
                    <tr v-for="l in meshLogs" :key="l.ref" :class="{ 'mesh-row-disabled': l.status !== 'ok' }">
                      <td>{{ formatDate(l.created_at) }}</td>
                      <td>{{ meshCommandLabel(l.command) }}</td>
                      <td>{{ l.status === 'ok' ? '成功' : '失败' }}</td>
                      <td>{{ l.operator || '-' }}</td>
                      <td class="mesh-log-err">{{ l.status === 'ok' ? l.ref : (l.error || l.ref) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
        </div>

        <!-- ========== 广播管理 ========== -->
        <div v-if="activeTab === 'permissions'" key="permissions" class="admin-section">
          <div class="perm-header">
            <h3 class="sub-title">班干管理</h3>
            <button v-if="isAdmin" class="btn-primary" @click="openAddOfficerModal">
              <i class="fa-solid fa-plus"></i> 添加班干
            </button>
          </div>
          <p class="perm-desc">班干是协助管理员管理班级的特殊角色，可分配特定管理权限。</p>

          <div v-if="officers.length > 0" class="stats-grid" style="margin-bottom:20px">
            <div class="stat-card">
              <div class="stat-icon"><i class="fa-solid fa-user-shield"></i></div>
              <div class="stat-info">
                <div class="stat-value">{{ officers.length }}</div>
                <div class="stat-label">班干数量</div>
              </div>
            </div>
            <div class="stat-card">
              <div class="stat-icon"><i class="fa-solid fa-key"></i></div>
              <div class="stat-info">
                <div class="stat-value">{{ totalActivePermissions }}</div>
                <div class="stat-label">已分配权限</div>
              </div>
            </div>
            <div class="stat-card">
              <div class="stat-icon"><i class="fa-solid fa-shield-halved"></i></div>
              <div class="stat-info">
                <div class="stat-value">{{ permissionOptions.length }}</div>
                <div class="stat-label">可用权限</div>
              </div>
            </div>
          </div>

          <div v-if="officers.length === 0" class="perm-empty">
            <i class="fa-solid fa-user-shield"></i>
            <p>还没有班干，设置后这里会列出来</p>
          </div>

          <div v-else class="officer-list">
            <div v-for="officer in officers" :key="officer.user_id" class="officer-card">
              <div class="officer-info">
                <div class="officer-avatar">
                  <i class="fa-solid fa-user-tie"></i>
                </div>
                <div class="officer-detail">
                  <div class="officer-name">{{ officer.net_name }}<span v-if="officer.officer_title" class="officer-title-badge">{{ officer.officer_title }}</span></div>
                  <div class="officer-id">{{ officer.real_name }} ({{ officer.user_id }})</div>
                  <div class="officer-perm-count">{{ (officer.officer_permissions || []).length }} 项权限</div>
                </div>
              </div>
              <div class="officer-perms">
                <div v-if="editingOfficerId === officer.user_id" class="officer-title-edit">
                  <input class="form-input" v-model="editingOfficerTitle" placeholder="头衔，如：班长、英语课代表" style="margin-bottom:8px" />
                </div>
                <span
                  v-for="perm in permissionOptions"
                  :key="perm.key"
                  class="perm-tag"
                  :class="{
                    active: editingOfficerId === officer.user_id
                      ? editingPermissions.indexOf(perm.key) > -1
                      : (officer.officer_permissions || []).indexOf(perm.key) > -1,
                    editing: editingOfficerId === officer.user_id
                  }"
                  @click="editingOfficerId === officer.user_id && togglePermission(perm.key, 'edit')"
                >
                  <i :class="perm.icon"></i> {{ perm.label }}
                </span>
              </div>
              <div class="officer-actions">
                <template v-if="editingOfficerId === officer.user_id">
                  <button class="table-btn sm" @click="savePermissions">保存</button>
                  <button class="table-btn sm" @click="cancelEditPermissions">取消</button>
                </template>
                <template v-else>
                  <button class="table-btn sm" @click="startEditPermissions(officer)">编辑权限</button>
                  <button v-if="isAdmin" class="table-btn sm danger" @click="removeOfficer(officer.user_id)">移除</button>
                </template>
              </div>
            </div>
          </div>

          <!-- Add Officer Modal -->
          <transition name="modal-fade">
            <div v-if="showAddOfficerModal" class="modal-overlay" @click.self="showAddOfficerModal = false">
              <div class="modal-card" @click.stop>
                <h3 class="modal-title">添加班干</h3>
                <div class="form-group">
                  <label class="form-label">选择用户</label>
                  <select v-model="addOfficerUserId" class="form-input">
                    <option value="">-- 请选择 --</option>
                    <option v-for="u in availableUsers" :key="u.user_id" :value="u.user_id">
                      {{ u.real_name }} ({{ u.user_id }}) - {{ u.net_name }}
                    </option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">头衔</label>
                  <input class="form-input" v-model="addOfficerTitle" placeholder="例如：班长、英语课代表" />
                </div>
                <div class="form-group">
                  <label class="form-label">分配权限</label>
                  <div class="perm-select-grid">
                    <span
                      v-for="perm in permissionOptions"
                      :key="perm.key"
                      class="perm-tag selectable"
                      :class="{ active: addOfficerPermissions.indexOf(perm.key) > -1 }"
                      @click="togglePermission(perm.key, 'add')"
                    >
                      <i :class="perm.icon"></i> {{ perm.label }}
                    </span>
                  </div>
                </div>
                <div class="modal-actions">
                  <button class="btn-cancel" @click="showAddOfficerModal = false">取消</button>
                  <button class="btn-confirm" @click="confirmAddOfficer">确定</button>
                </div>
              </div>
            </div>
          </transition>
        </div>

        <div v-if="activeTab === 'announcements'" key="announcements" class="admin-section">
          <div class="ann-admin-cols">
          <div class="ann-admin-form">
            <h3 class="sub-title">发布 公告 / 作业 / 活动</h3>
            <div class="form-group">
              <label class="form-label">类型</label>
              <select v-model="newAnnType" class="form-input">
                <option value="notice">公告</option>
                <option value="homework">作业</option>
                <option value="activity">活动</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">发送范围</label>
              <div class="qp-pick-list">
                <button type="button" class="qp-pick-chip" :class="{ selected: newAnnAudience === 'all' }" @click="setNewAnnAudience('all')">
                  <i class="fa-solid fa-users" aria-hidden="true"></i> 全班
                </button>
                <button type="button" class="qp-pick-chip" :class="{ selected: newAnnAudience === 'users' }" @click="setNewAnnAudience('users')">
                  <i class="fa-solid fa-user-check" aria-hidden="true"></i> 指定人员
                </button>
              </div>
              <div v-if="newAnnAudience === 'users'" class="ann-audience-pick">
                <!-- 跨班选人：按班级过滤，默认全部班级；班干账号接口只返回本班，选项自然只有一个 -->
                <div v-if="audienceClasses.length > 1" class="ann-audience-classes">
                  <button type="button" class="qp-pick-chip" :class="{ selected: audienceClassFilter === 'all' }" @click="audienceClassFilter = 'all'">全部班级</button>
                  <button v-for="c in audienceClasses" :key="c.id" type="button" class="qp-pick-chip" :class="{ selected: audienceClassFilter === c.id }" @click="audienceClassFilter = c.id">{{ c.label }} · {{ c.count }}</button>
                </div>
                <input v-model="audienceSearch" class="search-input-sm" placeholder="搜索网名 / 真实姓名 / 学号..." />
                <div v-if="filteredAudienceUsers.length" class="ann-audience-list">
                  <button v-for="u in filteredAudienceUsers" :key="u.user_id" type="button" class="qp-pick-chip" :class="{ selected: newAnnAudienceIds.indexOf(u.user_id) !== -1 }" @click="toggleNewAnnAudienceUser(u.user_id)">
                    <span v-if="audienceClassFilter === 'all'" class="ann-audience-class">{{ u.class_label }}</span>{{ u.name }}<span v-if="u.real_name && u.real_name !== u.name" class="ann-audience-real">{{ u.real_name }}</span>
                  </button>
                </div>
                <p v-else class="ann-field-hint">没有匹配的同学</p>
                <p class="ann-field-hint">已选 {{ newAnnAudienceIds.length }} 人{{ audienceUsers.length ? ' / 共 ' + audienceUsers.length + ' 人' : '' }}</p>
                <p class="ann-field-hint">外班同学需要同时勾选下方「跨班」，否则只在本班保存名单、对端收不到</p>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">标题</label>
              <input v-model="newAnnTitle" class="form-input" maxlength="60" :placeholder="newAnnType === 'activity' ? '留空则自动使用活动页标题' : '输入标题...'" />
              <p class="ann-field-hint" v-if="newAnnType !== 'activity'">{{ newAnnTitle.length }}/60</p>
            </div>
            <div class="form-group">
              <label class="form-label">内容</label>
              <textarea v-model="newAnnContent" class="form-input" rows="4" maxlength="1000" :placeholder="newAnnType === 'activity' ? '选填：留空则只发活动卡片' : '输入内容...'"></textarea>
              <p class="ann-field-hint" v-if="newAnnType === 'activity'">单发活动：可以只有卡片没有正文，卡片封面就是页面真实内容</p>
              <p class="ann-field-hint" v-else>{{ newAnnContent.length }}/1000 · 学生列表截 4 行，全文在详情弹窗</p>
            </div>
            <div class="form-group">
              <label class="form-label">截止时间（可选）</label>
              <div class="qp-pick-list">
                <input type="datetime-local" v-model="newAnnDeadline" class="ann-deadline-input" aria-label="截止时间" />
                <button type="button" class="qp-pick-chip" @click="setNewAnnDeadlinePreset(20, 0)">今晚 20:00</button>
                <button type="button" class="qp-pick-chip" @click="setNewAnnDeadlinePreset(20, 1)">明晚 20:00</button>
                <button type="button" class="qp-pick-chip" @click="setNewAnnDeadlinePreset(20, 7)">一周后</button>
                <button type="button" class="qp-pick-chip" v-if="newAnnDeadline" @click="newAnnDeadline = ''">清除</button>
              </div>
              <p class="ann-field-hint">截止后学生卡片显示「已截止」，公告保留可查</p>
            </div>
            <div class="form-group">
              <label class="form-label">定时发布（可选）</label>
              <div class="qp-pick-list">
                <input type="datetime-local" v-model="newAnnPublishAt" class="ann-deadline-input" aria-label="定时发布时间" />
                <button type="button" class="qp-pick-chip" @click="setNewAnnPublishPreset(8, 1)">明早 08:00</button>
                <button type="button" class="qp-pick-chip" v-if="newAnnPublishAt" @click="newAnnPublishAt = ''">清除</button>
              </div>
              <p class="ann-field-hint">填未来时间 = 到点自动上线（学生到点才可见）；留空 = 立即发布。定时+跨班的同步结果看服务端日志</p>
            </div>
            <div class="form-group">
              <label class="form-label">活动页{{ newAnnType === 'activity' ? '（必选，可多选）' : '（可选，可多选）' }}</label>
              <div v-if="quickpageOptions.length" class="qp-pick-list">
                <button v-for="p in quickpageOptions" :key="p.name" type="button" class="qp-pick-chip" :class="{ selected: newAnnQuickpages.indexOf(p.name) !== -1 }" @click="toggleNewQp(p.name)">
                  <i class="fa-regular" :class="newAnnQuickpages.indexOf(p.name) !== -1 ? 'fa-square-check' : 'fa-square'" aria-hidden="true"></i>
                  {{ p.title }} · {{ quickpageStatus(p) }}
                </button>
              </div>
              <p v-else class="ann-field-hint">还没有活动页：在「资源管控」进入 quickpages 文件夹，新建子文件夹并上传 index.html，即可出现在这里</p>
              <p class="ann-field-hint">把含 index.html 的文件夹放进 Resources/quickpages/ 即会出现在上方列表（零配置）；要配时间窗/标题，在文件夹内放 page.json（title/start/end）。活动页打开时宿主会自动加「返回公告」按钮，页面本身不需要实现返回。</p>
            </div>
            <div class="form-group">
              <label class="form-label">跨班</label>
              <div class="qp-pick-list">
                <button type="button" class="qp-pick-chip" :class="{ selected: newAnnCross }" @click="newAnnCross = !newAnnCross">
                  <i class="fa-solid fa-tower-broadcast" aria-hidden="true"></i> 同步到对端班级
                </button>
              </div>
              <p class="ann-field-hint">勾选后公告会按所选名单同步到已登记的对端班（对端只显示本班真实账号里的名单成员；全班发送则对端全班可见）；失败会在发布提示里逐班报告</p>
            </div>
            <button class="btn-primary" @click="createAnnouncement" :disabled="!canPublishAnn">{{ newAnnType === 'activity' ? '发布活动' : '发布' }}</button>
          </div>

          <div class="ann-admin-side">
          <h3 class="sub-title">已发布公告</h3>
          <div v-if="adminAnnouncements.length === 0" class="perm-empty">
            <p>还没有公告，发布后全班都会看到</p>
          </div>
          <div v-else class="ann-admin-list">
            <div v-for="item in adminAnnouncements" :key="item.id" class="ann-admin-item" :class="{ pinned: item.pinned }">
              <div class="ann-admin-item-header">
                <div class="ann-admin-item-badges">
                  <span v-if="item.pinned" class="ann-badge pin-badge"><i class="fa-solid fa-thumbtack"></i> 置顶</span>
                  <span class="ann-badge" :class="item.type === 'homework' ? 'hw-badge' : item.type === 'activity' ? 'qp-badge-live' : 'notice-badge'">
                    {{ typeLabel(item) }}
                  </span>
                  <span v-if="item.status === 'scheduled'" class="ann-badge notice-badge">
                    <i class="fa-solid fa-clock" aria-hidden="true"></i> 定时 {{ (item.publish_at || '').replace('T', ' ') }}
                  </span>
                  <span v-if="item.audience === 'users'" class="ann-badge qp-badge-ended">
                    <i class="fa-solid fa-user-check" aria-hidden="true"></i> 定向 {{ audienceCount(item) }} 人
                  </span>
                  <span v-if="item.deadline" class="ann-badge" :class="deadlineBadgeCls(item)">{{ deadlineLabel(item) }}</span>
                  <span v-if="item.quickpage" class="ann-badge" :class="quickpageBadgeCls(item)">
                    <i class="fa-solid fa-bolt" aria-hidden="true"></i> {{ quickpageLabel(item) }}
                  </span>
                </div>
                <span class="ann-admin-item-time">{{ item.created_at }}</span>
              </div>
              <div class="ann-admin-item-title">{{ item.title }}</div>
              <div class="ann-admin-item-content">{{ item.content }}</div>
              <div class="ann-admin-item-footer">
                <span class="ann-admin-item-author">{{ item.author_name }}</span>
                <div class="ann-admin-item-actions">
                  <button class="table-btn sm" v-if="item.status !== 'scheduled'" @click="openReadsModal(item)">
                    已读 {{ item.read_count || 0 }}/{{ readTotal(item) }}
                  </button>
                  <button class="table-btn sm" @click="reuseAnnouncement(item)">再发</button>
                  <button class="table-btn sm" @click="startEditAnnouncement(item)">编辑</button>
                  <button class="table-btn sm" @click="togglePinAnnouncement(item.id, item.pinned)">
                    {{ item.pinned ? '取消置顶' : '置顶' }}
                  </button>
                  <button class="table-btn sm danger" @click="deleteAnnouncement(item.id)">删除</button>
                </div>
              </div>
            </div>
          </div>
          </div>
          </div>
        </div>

        <div v-if="activeTab === 'broadcast'" key="broadcast" class="admin-section">
          <div class="broadcast-form">
            <h3 class="sub-title">发送广播</h3>
            <textarea v-model="broadcastContent" class="broadcast-input" placeholder="输入广播内容..." rows="3"></textarea>
            <button class="btn-primary" @click="sendBroadcast" :disabled="!broadcastContent.trim()">发送广播</button>
            <button v-if="isClassAdmin" class="btn-primary btn-danger" @click="showClearChat" style="margin-left: 12px;">
              <i class="fa-solid fa-trash-can"></i> 清除聊天记录
            </button>
          </div>
        </div>

        <!-- ========== 大字广播 ========== -->
        <div v-if="activeTab === 'big_text'" key="big_text" class="admin-section">
          <!-- 左：表单；右：粘性预览 + 发送。改样式时预览始终在视野里 -->
          <div class="bt-layout">
          <div class="broadcast-form bt-form-col">
            <h3 class="sub-title">发送大字</h3>
            <p class="perm-desc">
              大字会全屏覆盖设备界面，到时长自动消失（用户也可轻触关闭）。
              离线设备上线后会自动补显示一次。
            </p>

            <textarea
              v-model="bigTextForm.content"
              class="broadcast-input"
              placeholder="输入要全屏显示的内容…要分条播放就换行"
              rows="3"
              maxlength="400"
              @keydown.ctrl.enter.prevent="onBigTextHotkey"
              @keydown.meta.enter.prevent="onBigTextHotkey"
            ></textarea>
            <div class="bt-char-count">
              {{ bigTextForm.content.length }} / 400
              <span v-if="bigTextLines.length > 1">· 共 {{ bigTextLines.length }} 行</span>
              <span v-if="bigTextForm.displayMode === 'carousel' && bigTextLines.length > 1">
                → 会切成 {{ bigTextLines.length }} 条，每 {{ bigTextForm.switchInterval }} 秒切一条
              </span>
            </div>

            <!-- 显示时长 -->
            <div class="bt-field">
              <label class="bt-label">显示时长</label>
              <div class="bt-chip-row">
                <button
                  v-for="d in bigTextDurations"
                  :key="d"
                  class="bt-chip"
                  :class="{ active: bigTextForm.duration === d }"
                  @click="bigTextForm.duration = d"
                >{{ d }} 秒</button>
                <span class="bt-unit" style="margin-left: 4px;">自定义</span>
                <input
                  type="number"
                  class="bt-number"
                  min="3"
                  max="600"
                  v-model.number="bigTextForm.duration"
                  aria-label="自定义显示时长（秒）"
                >
                <span class="bt-unit">秒</span>
              </div>
            </div>

            <!-- 禁止关闭时长 -->
            <div class="bt-field">
              <label class="bt-label">禁止关闭 <span class="bt-hint">这段时间内学生轻触无法关闭</span></label>
              <div class="bt-chip-row">
                <button
                  v-for="s in bigTextLockOptions"
                  :key="s"
                  class="bt-chip"
                  :class="{ active: isBigTextLockActive(s) }"
                  @click="bigTextForm.lockSeconds = Math.min(s, bigTextForm.duration)"
                >{{ s === 999 ? '全程' : s + ' 秒' }}</button>
                <input
                  type="number"
                  class="bt-number"
                  min="0"
                  :max="bigTextForm.duration"
                  v-model.number="bigTextForm.lockSeconds"
                  aria-label="禁止关闭时长（秒）"
                >
                <span class="bt-unit">秒</span>
              </div>
              <p class="bt-hint-line">
                {{ bigTextLockLabel }}。
                <span v-if="bigTextForm.lockSeconds > bigTextForm.duration" class="bt-warn">
                  已超过显示时长，会按 {{ bigTextForm.duration }}s 生效。
                </span>
              </p>
            </div>

            <!-- 展示方式 -->
            <div class="bt-field">
              <label class="bt-label">展示方式</label>
              <div class="bt-chip-row">
                <button class="bt-chip" :class="{ active: bigTextForm.displayMode === 'static' }" @click="bigTextForm.displayMode = 'static'">静态整段</button>
                <button class="bt-chip" :class="{ active: bigTextForm.displayMode === 'carousel' }" @click="bigTextForm.displayMode = 'carousel'">多行轮播</button>
                <button class="bt-chip" :class="{ active: bigTextForm.displayMode === 'scroll' }" @click="bigTextForm.displayMode = 'scroll'">横向走马灯</button>
              </div>
              <p class="bt-hint-line">
                <template v-if="bigTextForm.displayMode === 'static'">换行原样保留，适合一段完整通知。</template>
                <template v-else-if="bigTextForm.displayMode === 'carousel'">
                  每个换行算一条，按设定间隔自动切换。
                  <span v-if="bigTextLines.length <= 1" class="bt-warn">当前只有 1 行，会按静态显示。</span>
                  <span v-else-if="bigTextCarouselGap" class="bt-warn">
                    时长 {{ bigTextForm.duration }}s 约只能看完前 {{ bigTextCarouselGap.shown }}/{{ bigTextCarouselGap.total }} 条
                    <button type="button" class="bt-link-btn" @click="fixBigTextCarouselDuration">补到 {{ bigTextCarouselGap.need }}s</button>
                  </span>
                </template>
                <template v-else>
                  单行横向循环滚动，适合放不下的长句。
                  <span v-if="bigTextLines.length > 1" class="bt-warn">
                    当前 {{ bigTextLines.length }} 行会合并成一条长句（用全角空格连接）一起滚动，换行不保留。
                  </span>
                </template>
              </p>
            </div>

            <div class="bt-field" v-if="bigTextForm.displayMode === 'carousel'">
              <label class="bt-label">切换间隔</label>
              <div class="bt-chip-row">
                <input type="number" class="bt-number" min="2" max="60" v-model.number="bigTextForm.switchInterval">
                <span class="bt-unit">秒 / 条</span>
              </div>
            </div>

            <div class="bt-field" v-if="bigTextForm.displayMode === 'scroll'">
              <label class="bt-label">滚动方向</label>
              <div class="bt-chip-row">
                <button class="bt-chip" :class="{ active: bigTextForm.scrollDirection === 'left' }" @click="bigTextForm.scrollDirection = 'left'">从右往左</button>
                <button class="bt-chip" :class="{ active: bigTextForm.scrollDirection === 'right' }" @click="bigTextForm.scrollDirection = 'right'">从左往右</button>
              </div>
            </div>

            <div class="bt-field" v-if="bigTextForm.displayMode === 'scroll'">
              <label class="bt-label">滚动速度</label>
              <div class="bt-chip-row">
                <input type="number" class="bt-number" min="20" max="200" step="10" v-model.number="bigTextForm.scrollSpeed">
                <span class="bt-unit">像素 / 秒</span>
              </div>
              <p class="bt-hint-line">
                <template v-if="bigTextScrollSeconds <= 0">
                  <span class="bt-warn">这段文字放得下，设备端不会滚动（居中静态显示）。</span>
                </template>
                <template v-else>
                  滚完一轮约 {{ bigTextScrollSeconds }}s。
                  <span v-if="bigTextScrollGap" class="bt-warn">
                    只显示 {{ bigTextForm.duration }}s 的话看不到后半段 ——
                    <button type="button" class="bt-link-btn" @click="fixBigTextScrollDuration">补到 {{ bigTextScrollGap.need }}s</button>
                    <button v-if="bigTextScrollGap.speedOk" type="button" class="bt-link-btn" @click="fixBigTextScrollSpeed">或提速到 {{ bigTextScrollGap.speed }} px/s</button>
                  </span>
                </template>
              </p>
            </div>

            <!-- 副内容与署名 -->
            <div class="bt-field">
              <label class="bt-label">副内容 <span class="bt-hint">显示在主文下方，可留空</span></label>
              <input class="bt-search" v-model="bigTextForm.subContent" maxlength="120" placeholder="例如：请各组长 22:00 前确认人数">
            </div>

            <div class="bt-field">
              <label class="bt-label">署名</label>
              <label class="bt-switch">
                <input type="checkbox" v-model="bigTextForm.showSender">
                <span>显示发送人</span>
              </label>
            </div>

            <!-- 目标人群 -->
            <div class="bt-field">
              <label class="bt-label">显示给谁 <span class="bt-hint" v-if="bigTextScopeLabel">「全班」= {{ bigTextScopeLabel }}</span></label>
              <div class="bt-chip-row">
                <button class="bt-chip" :class="{ active: bigTextForm.targetType === 'class' }" @click="bigTextForm.targetType = 'class'">全班</button>
                <button class="bt-chip" :class="{ active: bigTextForm.targetType === 'users' }" @click="switchBigTextTargetUsers">指定成员</button>
              </div>
              <template v-if="bigTextForm.targetType === 'users'">
                <div class="bt-chip-row">
                  <input
                    v-model="bigTextUserSearch"
                    class="bt-search"
                    placeholder="搜索学号 / 昵称…"
                    aria-label="搜索成员"
                  >
                  <!-- 全选只作用于当前筛选结果，搜索后能快速选一个组 -->
                  <button class="bt-chip" @click="selectAllBigTextUsers">全选{{ bigTextUserSearch ? '筛选结果' : '全部' }}</button>
                  <button class="bt-chip" @click="clearBigTextUsers">清空</button>
                </div>
                <div class="bt-user-list">
                  <label v-for="u in filteredBigTextUsers" :key="u.user_id" class="bt-user-item">
                    <input type="checkbox" :value="u.user_id" v-model="bigTextForm.targetIds">
                    <span class="bt-user-name">{{ u.net_name || u.real_name || u.user_id }}</span>
                    <span class="bt-user-id">{{ u.user_id }}</span>
                  </label>
                  <div v-if="filteredBigTextUsers.length === 0" class="bt-empty">没有匹配的成员</div>
                </div>
                <div class="bt-selected-count">
                  已选 {{ bigTextForm.targetIds.length }} 人
                  <span v-if="bigTextForm.targetIds.length === 0" class="bt-warn">· 至少选 1 人才能发送</span>
                </div>
              </template>
            </div>

            <!-- 外观 -->
            <div class="bt-field">
              <label class="bt-label">背景颜色</label>
              <div class="bt-chip-row">
                <button
                  v-for="c in bigTextBgPresets"
                  :key="c.value"
                  class="bt-swatch"
                  :class="{ active: bigTextForm.bgColor === c.value }"
                  :style="{ background: c.value }"
                  :title="c.label"
                  @click="bigTextForm.bgColor = c.value"
                ></button>
                <input type="color" class="bt-color" v-model="bigTextForm.bgColor" aria-label="自定义背景颜色">
                <code class="bt-hex">{{ bigTextForm.bgColor }}</code>
              </div>
            </div>

            <div class="bt-field">
              <label class="bt-label">字体颜色</label>
              <div class="bt-chip-row">
                <button
                  v-for="c in bigTextFontPresets"
                  :key="c.value"
                  class="bt-swatch"
                  :class="{ active: bigTextForm.fontColor === c.value }"
                  :style="{ background: c.value }"
                  :title="c.label"
                  @click="bigTextForm.fontColor = c.value"
                ></button>
                <input type="color" class="bt-color" v-model="bigTextForm.fontColor" aria-label="自定义字体颜色">
                <code class="bt-hex">{{ bigTextForm.fontColor }}</code>
              </div>
            </div>

            <!-- 视觉特效 -->
            <div class="bt-field">
              <label class="bt-label">视觉特效</label>
              <div class="bt-chip-row">
                <button
                  v-for="e in bigTextEffects"
                  :key="e.value"
                  class="bt-chip"
                  :class="{ active: bigTextForm.effect === e.value }"
                  @click="bigTextForm.effect = e.value"
                >{{ e.label }}</button>
              </div>
              <div class="bt-chip-row" v-if="bigTextForm.effect === 'gradient_text' || bigTextForm.effect === 'gradient_bg'">
                <span class="bt-hint">渐变起止</span>
                <input type="color" class="bt-color" v-model="bigTextForm.gradientFrom" aria-label="渐变起始色">
                <input type="color" class="bt-color" v-model="bigTextForm.gradientTo" aria-label="渐变结束色">
                <code class="bt-hex">{{ bigTextForm.gradientFrom }} → {{ bigTextForm.gradientTo }}</code>
              </div>
            </div>

            <div class="bt-row">
              <div class="bt-field bt-field-flex">
                <label class="bt-label">字体</label>
                <select v-model="bigTextForm.fontFamily" class="bt-select">
                  <option v-for="f in bigTextFonts" :key="f.value" :value="f.value">{{ f.label }}</option>
                </select>
              </div>
              <div class="bt-field bt-field-flex">
                <label class="bt-label">字重</label>
                <select v-model="bigTextForm.fontWeight" class="bt-select">
                  <option value="400">常规</option>
                  <option value="500">中等</option>
                  <option value="600">半粗</option>
                  <option value="700">加粗</option>
                  <option value="900">特粗</option>
                </select>
              </div>
              <div class="bt-field bt-field-flex">
                <label class="bt-label">对齐</label>
                <select v-model="bigTextForm.textAlign" class="bt-select">
                  <option value="center">居中</option>
                  <option value="left">左对齐</option>
                  <option value="right">右对齐</option>
                </select>
              </div>
            </div>

            <div class="bt-field">
              <label class="bt-label">字号 <span class="bt-hint">{{ bigTextForm.fontSize }}px（按设备屏幕宽度自适应缩放）</span></label>
              <input type="range" min="24" max="400" step="4" v-model.number="bigTextForm.fontSize" class="bt-range">
            </div>

            <!-- 策略：把整套外观存下来复用 -->
            <div class="bt-field bt-presets">
              <label class="bt-label">策略 <span class="bt-hint">保存整套外观，下次一键套用</span></label>
              <div class="bt-chip-row">
                <input class="bt-search bt-preset-name" v-model="bigTextPresetName" maxlength="40" placeholder="策略名称，如「紧急停电」">
                <button class="btn-secondary" @click="saveBigTextPreset">保存策略</button>
              </div>
              <div v-if="bigTextPresets.length" class="bt-preset-list">
                <div v-for="p in bigTextPresets" :key="p.id" class="bt-preset-item">
                  <button class="bt-preset-apply" @click="applyBigTextPreset(p)">{{ p.name }}</button>
                  <button class="bt-preset-del" @click="deleteBigTextPreset(p)" title="删除策略">×</button>
                </div>
              </div>
              <div v-else class="bt-hint-line">还没有保存过策略</div>
            </div>
          </div>

          <!-- 右栏：预览 + 发送，sticky 跟随，改左侧任何样式都能立刻看到 -->
          <aside class="bt-side-col">
            <div class="broadcast-form bt-preview-card">
              <div class="bt-preview-head">
                <h3 class="sub-title" style="margin: 0;">预览</h3>
                <button class="bt-preview-btn" @click="toggleBigTextPreviewPlay">
                  {{ bigTextPreviewPlaying ? '❚❚ 暂停' : '▶ 试播' }}
                </button>
              </div>
              <p class="bt-hint-line" style="margin: 6px 0 10px;">与真机等比 · 4:3（1043×787）</p>
              <div
                ref="btPreviewFrame"
                class="bt-preview-frame"
                :style="{ paddingBottom: bigTextPreviewAspect + '%' }"
              >
                <BigTextStage
                  class="bt-preview-stage"
                  :config="bigTextPreviewConfig"
                  :stage-width="bigTextPreviewW"
                  :stage-height="bigTextPreviewH"
                  :playing="bigTextPreviewPlaying"
                  @scroll-metrics="onBigTextScrollMetrics"
                />
                <span v-if="!bigTextForm.content.trim()" class="bt-preview-placeholder">在左侧输入内容</span>
              </div>

              <div class="bt-actions">
                <button class="btn-primary bt-send-btn" @click="requestSendBigText" :disabled="!canSendBigText || bigTextSending">
                  {{ bigTextSending ? '发送中…' : '发送大字' }}
                </button>
                <button class="btn-secondary" @click="resetBigTextForm">重置</button>
              </div>
              <p class="bt-kbd-hint" style="margin: 8px 0 0; text-align: center;">
                发给 {{ bigTextTargetLabel }} · {{ bigTextForm.duration }} 秒 · Ctrl + Enter 快速发送
              </p>
            </div>
          </aside>
          </div>

          <!-- 历史记录 -->
          <div class="broadcast-form">
            <h3 class="sub-title">发送记录</h3>
            <div v-if="bigTextHistory.length === 0" class="bt-empty">暂无发送记录</div>
            <div v-for="item in bigTextHistory" :key="item.id" class="bt-history-item">
              <div class="bt-history-main">
                <div class="bt-history-content" :style="{ background: item.bg_color, color: item.font_color }">
                  {{ item.content }}
                </div>
                <div class="bt-history-meta">
                  {{ item.created_by_name || item.created_by }} · {{ item.duration }}秒 ·
                  {{ item.target_type === 'class' ? '全班' : (item.target_ids || []).length + ' 人' }} ·
                  {{ item.created_at }}
                  <span v-if="item.recalled_at" class="bt-recalled">已撤回</span>
                </div>
              </div>
              <div class="bt-history-actions">
                <!-- 重发＝把这条的内容和外观回填到表单，不直接推给设备，避免误扰 -->
                <button class="btn-secondary bt-reuse-btn" @click="reuseBigText(item)" title="把内容和外观填回上方表单">重发</button>
                <button
                  v-if="!item.recalled_at"
                  class="btn-secondary bt-recall-btn"
                  :disabled="bigTextRecalling[item.id]"
                  @click="recallBigText(item.id)"
                >{{ bigTextRecalling[item.id] ? '撤回中…' : '撤回' }}</button>
              </div>
            </div>
          </div>
        </div>

        <!-- ========== 服务器状态 ========== -->
        <div v-if="activeTab === 'server'" key="server" class="admin-section">
          <div v-if="statsLoading && !serverStats" class="loading-container">
            <div class="spinner"></div>
            <p>加载服务器状态...</p>
          </div>
          <template v-else>
            <div class="stats-overview">
              <div class="stat-card">
                <div class="stat-icon"><i class="fa-solid fa-users"></i></div>
                <div class="stat-info">
                  <span class="stat-value">{{ serverStats.total_users || 0 }}</span>
                  <span class="stat-label">总用户数</span>
                </div>
              </div>
              <div class="stat-card">
                <div class="stat-icon"><i class="fa-solid fa-user-check"></i></div>
                <div class="stat-info">
                  <span class="stat-value">{{ serverStats.online_users || 0 }}</span>
                  <span class="stat-label">在线用户</span>
                </div>
              </div>
              <div class="stat-card">
                <div class="stat-icon"><i class="fa-solid fa-hard-drive"></i></div>
                <div class="stat-info">
                  <span class="stat-value">{{ serverStats.storage_used || '0 MB' }}</span>
                  <span class="stat-label">存储用量</span>
                </div>
              </div>
              <div class="stat-card">
                <div class="stat-icon"><i class="fa-solid fa-clock-rotate-left"></i></div>
                <div class="stat-info">
                  <span class="stat-value">{{ serverStats.last_user_login || '-' }}</span>
                  <span class="stat-label">最近登录</span>
                </div>
              </div>
            </div>

            <div class="monitor-grid">
              <div class="monitor-card">
                <div class="monitor-label">CPU 使用率</div>
                <div class="progress-bar">
                  <div class="progress-fill" :style="{ width: serverStats.cpu + '%' }" :class="getBarClass(serverStats.cpu)"></div>
                </div>
                <div class="monitor-value">{{ serverStats.cpu }}%</div>
              </div>
              <div class="monitor-card">
                <div class="monitor-label">内存使用率</div>
                <div class="progress-bar">
                  <div class="progress-fill" :style="{ width: serverStats.memory + '%' }" :class="getBarClass(serverStats.memory)"></div>
                </div>
                <div class="monitor-value">{{ serverStats.memory }}%</div>
              </div>
              <div class="monitor-card">
                <div class="monitor-label">磁盘使用率</div>
                <div class="progress-bar">
                  <div class="progress-fill" :style="{ width: serverStats.disk + '%' }" :class="getBarClass(serverStats.disk)"></div>
                </div>
                <div class="monitor-value">{{ serverStats.disk }}%</div>
              </div>
            </div>

            <div class="monitor-info">
              <div class="info-item">
                <span class="info-label">系统运行时间</span>
                <span class="info-value">{{ serverStats.uptime || '-' }}</span>
              </div>
              <div class="info-item">
                <span class="info-label">系统版本</span>
                <span class="info-value">{{ serverStats.version || '1.0.0' }}</span>
              </div>
              <div class="info-item">
                <span class="info-label">分组数量</span>
                <span class="info-value">{{ serverStats.group_count || 0 }}</span>
              </div>
            </div>

            <template v-if="isAdmin">
            <div class="section-divider"></div>

            <div class="section-toolbar">
              <div class="toolbar-left">
                <h3 style="margin:0;font-size:16px;"><i class="fa-solid fa-microchip" style="margin-right:6px;"></i>PM2 进程管理</h3>
              </div>
              <div class="toolbar-right">
                <button class="action-btn" @click="pm2Action('start')" :disabled="pm2ActionLoading || (pm2Process && pm2Process.status === 'online')">
                  <i class="fa-solid fa-play"></i> Start
                </button>
                <button class="action-btn" @click="pm2Action('restart')" :disabled="pm2ActionLoading || !pm2Process || pm2Process.status !== 'online'" style="background:var(--warning-color);color:var(--card-bg);">
                  <i class="fa-solid fa-rotate-right"></i> Restart
                </button>
                <button class="action-btn danger-btn" @click="pm2Action('stop')" :disabled="pm2ActionLoading || !pm2Process || pm2Process.status !== 'online'">
                  <i class="fa-solid fa-stop"></i> Stop
                </button>
                <button class="action-btn" @click="pm2Action('flush-logs')" :disabled="pm2ActionLoading">
                  <i class="fa-solid fa-eraser"></i> Flush Logs
                </button>
                <button class="action-btn" @click="loadPM2Status">
                  <i class="fa-solid fa-refresh"></i>
                </button>
              </div>
            </div>

            <div v-if="pm2Loading && !pm2Status" class="loading-container" style="padding:20px;">
              <div class="spinner"></div>
              <p>连接 PM2...</p>
            </div>
            <template v-else-if="pm2Status && pm2Process">
              <div class="pm2-process-card">
                <div class="pm2-header">
                  <div class="pm2-status-badge" :class="pm2Process.status">{{ pm2Process.status.toUpperCase() }}</div>
                  <span class="pm2-name">{{ pm2Process.name }}</span>
                  <span class="pm2-mode">{{ pm2Process.mode }}</span>
                  <span class="pm2-pid">PID: {{ pm2Process.pid || '-' }}</span>
                </div>
                <div class="pm2-metrics">
                  <div class="pm2-metric">
                    <span class="pm2-metric-label">进程 CPU</span>
                    <div class="progress-bar" style="flex:1;">
                      <div class="progress-fill" :style="{ width: Math.min(pm2Process.cpu, 100) + '%' }" :class="getBarClass(pm2Process.cpu)"></div>
                    </div>
                    <span class="pm2-metric-value">{{ pm2Process.cpu }}%</span>
                  </div>
                  <div class="pm2-metric">
                    <span class="pm2-metric-label">进程内存</span>
                    <div class="progress-bar" style="flex:1;">
                      <div class="progress-fill" :style="{ width: pm2MemPercent + '%' }" :class="getBarClass(pm2MemPercent)"></div>
                    </div>
                    <span class="pm2-metric-value">{{ formatBytes(pm2Process.memory) }}</span>
                  </div>
                </div>
                <div class="pm2-details">
                  <div class="info-item"><span class="info-label">重启次数</span><span class="info-value">{{ pm2Process.restarts }}</span></div>
                  <div class="info-item"><span class="info-label">进程运行时间</span><span class="info-value">{{ formatPM2Uptime(pm2Process.uptime) }}</span></div>
                  <div class="info-item"><span class="info-label">内存限制</span><span class="info-value">{{ pm2Process.memory_limit || '1G' }}</span></div>
                  <div class="info-item"><span class="info-label">Node 版本</span><span class="info-value">{{ pm2Process.node_version || '-' }}</span></div>
                </div>
              </div>
            </template>
            <div v-else-if="!pm2Status" class="empty-state" style="padding:16px;">
              <div class="empty-icon"><i class="fa-solid fa-server"></i></div>
              <p class="empty-text">无法连接 PM2</p>
              <button class="action-btn" @click="loadPM2Status" style="margin-top:8px;">重试</button>
            </div>

            <div class="pm2-logs-section">
              <div class="section-toolbar" style="margin-top:16px;">
                <div class="toolbar-left">
                  <button class="action-btn" :class="{ 'active': pm2LogsTab === 'out' }" @click="pm2LogsTab = 'out'; loadPM2Logs()">输出日志</button>
                  <button class="action-btn" :class="{ 'active': pm2LogsTab === 'error' }" @click="pm2LogsTab = 'error'; loadPM2Logs()">错误日志</button>
                </div>
                <div class="toolbar-right">
                  <button class="action-btn" @click="loadPM2Logs"><i class="fa-solid fa-refresh"></i></button>
                </div>
              </div>
              <div class="pm2-log-viewer scrollbar-thin">
                <div v-if="pm2LogsLoading" class="loading-container" style="padding:20px;"><div class="spinner"></div></div>
                <template v-else-if="pm2Logs">
                  <div v-for="(line, i) in (pm2LogsTab === 'out' ? pm2Logs.out : pm2Logs.error)" :key="i" class="pm2-log-line" :class="{ 'pm2-log-error': pm2LogsTab === 'error' }">{{ line }}</div>
                  <div v-if="(pm2LogsTab === 'out' ? pm2Logs.out : pm2Logs.error).length === 0" class="empty-state" style="padding:20px;">
                    <p class="empty-text">暂无日志</p>
                  </div>
                </template>
              </div>
            </div>
            <p class="auto-refresh-hint">系统状态每5秒刷新<template v-if="isAdmin"> · PM2状态每10秒刷新</template></p>
            </template>
          </template>
        </div>

        <!-- ========== 联动状态 ========== -->
        <div v-if="activeTab === 'relay'" key="relay" class="admin-section">
          <div v-if="relayLoading" class="loading-container">
            <i class="fa-solid fa-spinner fa-spin"></i> 加载中...
          </div>
          <div v-else-if="relayStatus" class="relay-status-panel">
            <!-- 服务器模式切换 -->
            <div class="relay-info-card" style="grid-column: 1 / -1;">
              <div class="relay-info-label">服务器模式</div>
              <div class="relay-info-value" style="display:flex;align-items:center;gap:12px;">
                <button
                  :class="['mode-btn', serverMode === 'single' ? 'mode-btn-active' : '']"
                  @click="switchServerMode('single')"
                  :disabled="serverModeLoading">
                  <i class="fa-solid fa-server"></i> 单服务器
                </button>
                <button
                  :class="['mode-btn', serverMode === 'multi' ? 'mode-btn-active' : '']"
                  @click="switchServerMode('multi')"
                  :disabled="serverModeLoading">
                  <i class="fa-solid fa-link"></i> 多服务器联动
                </button>
                <span v-if="serverModeLoading" style="font-size:12px;color:rgba(255,255,255,0.5);">切换中...</span>
              </div>
              <div style="margin-top:8px;font-size:12px;color:rgba(255,255,255,0.4);">
                单服务器模式：仅本班使用，不连接其他服务器<br>
                多服务器模式：支持与其他班级联动（最多2个班级）
              </div>
            </div>
            <div class="relay-info-card">
              <div class="relay-info-label">本服务器 ID</div>
              <div class="relay-info-value">{{ relayStatus.server_id || '未配置' }}</div>
            </div>
            <div class="relay-info-card">
              <div class="relay-info-label">对端服务器连接</div>
              <div class="relay-info-value">
                <div v-if="relayStatus.connected_peers && relayStatus.connected_peers.length > 0" class="peer-list">
                  <div v-for="peer in relayStatus.connected_peers" :key="peer.server_id" class="peer-item">
                    <span class="peer-name">{{ peer.server_id }}</span>
                    <span :class="peer.state === 1 ? 'status-active' : 'status-inactive'">{{ peer.state === 1 ? '已连接' : peer.state === 0 ? '连接中' : '已断开' }}</span>
                  </div>
                </div>
                <div v-else-if="relayStatus.configured_peers && relayStatus.configured_peers.length > 0" class="peer-list">
                  <div v-for="addr in relayStatus.configured_peers" :key="addr" class="peer-item">
                    <span class="peer-name">{{ addr }}</span>
                    <span class="status-inactive">未连接</span>
                  </div>
                </div>
                <span v-else class="text-muted">未配置</span>
              </div>
            </div>
            <div class="relay-info-card">
              <div class="relay-info-label">远程在线用户数</div>
              <div class="relay-info-value">{{ relayStatus.remote_online_count }}</div>
            </div>
            <div class="relay-info-card">
              <div class="relay-info-label">联动状态</div>
              <div class="relay-info-value">
                <span v-if="relayStatus.connected_peers && relayStatus.connected_peers.length > 0 && relayStatus.connected_peers.some(function(p) { return p.state === 1 })" class="status-active">已连接</span>
                <span v-else-if="relayStatus.configured_peers && relayStatus.configured_peers.length > 0" class="status-pending">等待连接</span>
                <span v-else class="text-muted">未启用</span>
              </div>
            </div>
            <div v-if="relayStatus.sync_status" class="relay-sync-section">
              <h3 class="sub-title">数据同步状态</h3>
              <div class="relay-info-card">
                <div class="relay-info-label">上次同步时间</div>
                <div class="relay-info-value">{{ relayStatus.sync_status.last_sync_time ? formatDate(relayStatus.sync_status.last_sync_time) : '尚未同步' }}</div>
              </div>
              <div v-if="relayStatus.sync_status.last_sync_result" class="relay-info-card sync-result-card">
                <div class="relay-info-label">上次同步结果</div>
                <div class="sync-result-grid">
                  <div v-if="relayStatus.sync_status.last_sync_result.chat > 0" class="sync-item"><i class="fa-solid fa-comment"></i> 聊天 {{ relayStatus.sync_status.last_sync_result.chat }}</div>
                  <div v-if="relayStatus.sync_status.last_sync_result.pm > 0" class="sync-item"><i class="fa-solid fa-envelope"></i> 私聊 {{ relayStatus.sync_status.last_sync_result.pm }}</div>
                  <div v-if="relayStatus.sync_status.last_sync_result.gm > 0" class="sync-item"><i class="fa-solid fa-users"></i> 群聊 {{ relayStatus.sync_status.last_sync_result.gm }}</div>
                  <div v-if="relayStatus.sync_status.last_sync_result.posts > 0" class="sync-item"><i class="fa-solid fa-newspaper"></i> 帖子 {{ relayStatus.sync_status.last_sync_result.posts }}</div>
                  <div v-if="relayStatus.sync_status.last_sync_result.comments > 0" class="sync-item"><i class="fa-solid fa-reply"></i> 评论 {{ relayStatus.sync_status.last_sync_result.comments }}</div>
                  <div v-if="relayStatus.sync_status.last_sync_result.likes > 0" class="sync-item"><i class="fa-solid fa-heart"></i> 点赞 {{ relayStatus.sync_status.last_sync_result.likes }}</div>
                  <div v-if="relayStatus.sync_status.last_sync_result.reactions > 0" class="sync-item"><i class="fa-solid fa-face-smile"></i> 表情 {{ relayStatus.sync_status.last_sync_result.reactions }}</div>
                  <div v-if="relayStatus.sync_status.last_sync_result.bookmarks > 0" class="sync-item"><i class="fa-solid fa-bookmark"></i> 收藏 {{ relayStatus.sync_status.last_sync_result.bookmarks }}</div>
                  <div v-if="relayStatus.sync_status.last_sync_result.exp_logs > 0" class="sync-item"><i class="fa-solid fa-bolt"></i> 经验 {{ relayStatus.sync_status.last_sync_result.exp_logs }}</div>
                  <div v-if="relayStatus.sync_status.last_sync_result.broadcasts > 0" class="sync-item"><i class="fa-solid fa-bullhorn"></i> 广播 {{ relayStatus.sync_status.last_sync_result.broadcasts }}</div>
                  <div v-if="relayStatus.sync_status.last_sync_result.users > 0" class="sync-item"><i class="fa-solid fa-user"></i> 用户 {{ relayStatus.sync_status.last_sync_result.users }}</div>
                  <div v-if="relayStatus.sync_status.last_sync_result.groups > 0" class="sync-item"><i class="fa-solid fa-people-group"></i> 群组 {{ relayStatus.sync_status.last_sync_result.groups }}</div>
                  <div v-if="relayStatus.sync_status.last_sync_result.user_experience > 0" class="sync-item"><i class="fa-solid fa-star"></i> 经验数据 {{ relayStatus.sync_status.last_sync_result.user_experience }}</div>
                  <div v-if="relayStatus.sync_status.last_sync_result.user_settings > 0" class="sync-item"><i class="fa-solid fa-gear"></i> 用户设置 {{ relayStatus.sync_status.last_sync_result.user_settings }}</div>
                </div>
                <div v-if="isSyncEmpty(relayStatus.sync_status.last_sync_result)" class="text-muted" style="margin-top:8px;font-size:13px;">数据已是最新</div>
              </div>
              <div v-if="relayStatus.sync_status.sync_state" class="relay-info-card">
                <div class="relay-info-label">本地数据水位</div>
                <div class="sync-state-grid">
                  <span>聊天: {{ relayStatus.sync_status.sync_state.last_chat_id || 0 }}</span>
                  <span>私聊: {{ relayStatus.sync_status.sync_state.last_pm_id || 0 }}</span>
                  <span>群聊: {{ relayStatus.sync_status.sync_state.last_gm_id || 0 }}</span>
                  <span>帖子: {{ relayStatus.sync_status.sync_state.last_post_id || 0 }}</span>
                  <span>评论: {{ relayStatus.sync_status.sync_state.last_comment_id || 0 }}</span>
                  <span>表情: {{ relayStatus.sync_status.sync_state.last_reaction_id || 0 }}</span>
                  <span>收藏: {{ relayStatus.sync_status.sync_state.last_bookmark_id || 0 }}</span>
                  <span>经验: {{ relayStatus.sync_status.sync_state.last_exp_log_id || 0 }}</span>
                  <span>用户: {{ relayStatus.sync_status.sync_state.user_count || 0 }}</span>
                  <span>群组: {{ relayStatus.sync_status.sync_state.last_group_watermark || 0 }}</span>
                </div>
              </div>
            </div>
            <div class="relay-actions">
              <button class="relay-action-btn" @click="triggerSync" :disabled="relayStatus && relayStatus.connected_peers && relayStatus.connected_peers.length === 0">
                <i class="fa-solid fa-arrows-rotate"></i> 触发同步
              </button>
              <button v-if="relayStatus && relayStatus.relay_enabled !== false && relayStatus.connected_peers && relayStatus.connected_peers.length > 0"
                class="relay-action-btn relay-action-disconnect" @click="disconnectRelay">
                <i class="fa-solid fa-link-slash"></i> 断开连接
              </button>
              <button v-if="serverMode === 'multi' && relayStatus && relayStatus.connected_peers && relayStatus.connected_peers.length === 0"
                class="relay-action-btn relay-action-connect" @click="connectRelay">
                <i class="fa-solid fa-plug"></i> 手动连接
              </button>
              <button class="relay-action-btn" @click="checkConsistency">
                <i class="fa-solid fa-stethoscope"></i> 一致性检查
              </button>
            </div>
          </div>
          <div v-else class="empty-state">
            <p>无法获取联动状态</p>
          </div>

          <!-- Syncthing 同步状态 -->
          <div v-if="syncthingStatus" class="relay-status-panel" style="margin-top: 20px;">
            <h3 class="sub-title"><i class="fa-solid fa-arrows-rotate"></i> Syncthing 代码同步</h3>
            <div v-if="syncthingStatus.error" class="relay-info-card">
              <div class="relay-info-value status-inactive">{{ syncthingStatus.error }}</div>
            </div>
            <div v-else-if="!syncthingStatus.configured" class="relay-info-card">
              <div class="relay-info-value text-muted">{{ syncthingStatus.message || '未配置' }}</div>
            </div>
            <template v-else>
              <div class="relay-info-card">
                <div class="relay-info-label">版本</div>
                <div class="relay-info-value">{{ syncthingStatus.version || '未知' }}</div>
              </div>
              <div class="relay-info-card">
                <div class="relay-info-label">运行时间</div>
                <div class="relay-info-value">{{ formatUptime(syncthingStatus.uptime) }}</div>
              </div>
              <div v-if="syncthingStatus.folders && syncthingStatus.folders.length > 0" class="relay-info-card">
                <div class="relay-info-label">同步文件夹</div>
                <div class="relay-info-value">
                  <div v-for="folder in syncthingStatus.folders" :key="folder.id" class="peer-item" style="flex-direction: column; align-items: flex-start; gap: 4px;">
                    <div style="display:flex;align-items:center;gap:8px;">
                      <span class="peer-name">{{ folder.label || folder.id }}</span>
                      <span :class="folder.state === 'idle' ? 'status-active' : folder.state === 'syncing' ? 'status-pending' : 'status-inactive'">{{ folder.state === 'idle' ? '空闲' : folder.state === 'syncing' ? '同步中' : folder.state === 'scanning' ? '扫描中' : folder.state }}</span>
                    </div>
                    <div style="font-size:12px;color:rgba(255,255,255,0.5);">{{ folder.path }} · {{ folder.globalFiles }} 文件</div>
                    <div v-if="folder.needFiles > 0" style="font-size:12px;color:var(--warning-color);">待同步: {{ folder.needFiles }} 文件</div>
                  </div>
                </div>
              </div>
              <div v-if="syncthingStatus.errors && syncthingStatus.errors.length > 0" class="relay-info-card">
                <div class="relay-info-label">错误</div>
                <div class="relay-info-value status-inactive">{{ syncthingStatus.errors.join(', ') }}</div>
              </div>
            </template>
          </div>

          <!-- Tailscale 网络状态 -->
          <div v-if="tailscaleStatus" class="relay-status-panel" style="margin-top: 20px;">
            <h3 class="sub-title"><i class="fa-solid fa-network-wired"></i> Tailscale 虚拟组网</h3>
            <div v-if="tailscaleStatus.error" class="relay-info-card">
              <div class="relay-info-value status-inactive">{{ tailscaleStatus.error }}</div>
            </div>
            <div v-else-if="!tailscaleStatus.enabled" class="relay-info-card">
              <div class="relay-info-value text-muted">{{ tailscaleStatus.message || '未启用' }}</div>
            </div>
            <template v-else>
              <div class="relay-info-card">
                <div class="relay-info-label">本机信息</div>
                <div class="relay-info-value">
                  <div v-if="tailscaleStatus.self" style="display:flex;flex-direction:column;gap:4px;">
                    <span>{{ tailscaleStatus.self.hostname || '未知' }}</span>
                    <span v-if="tailscaleStatus.self.tailscaleIPs && tailscaleStatus.self.tailscaleIPs.length > 0" style="font-size:13px;color:rgba(255,255,255,0.6);">{{ tailscaleStatus.self.tailscaleIPs.join(', ') }}</span>
                    <span :class="tailscaleStatus.self.online ? 'status-active' : 'status-inactive'">{{ tailscaleStatus.self.online ? '在线' : '离线' }}</span>
                  </div>
                  <span v-else class="text-muted">无法获取</span>
                </div>
              </div>
              <div v-if="tailscaleStatus.relay_ip" class="relay-info-card">
                <div class="relay-info-label">Relay 对端 IP</div>
                <div class="relay-info-value">{{ tailscaleStatus.relay_ip }}</div>
              </div>
              <div v-if="tailscaleStatus.peers && tailscaleStatus.peers.length > 0" class="relay-info-card">
                <div class="relay-info-label">网络节点</div>
                <div class="relay-info-value">
                  <div v-for="peer in tailscaleStatus.peers" :key="peer.dnsName" class="peer-item">
                    <span class="peer-name">{{ peer.hostname }}</span>
                    <span v-if="peer.tailscaleIPs && peer.tailscaleIPs.length > 0" style="font-size:12px;color:rgba(255,255,255,0.5);margin-right:8px;">{{ peer.tailscaleIPs[0] }}</span>
                    <span :class="peer.online ? 'status-active' : 'status-inactive'">{{ peer.online ? '在线' : '离线' }}</span>
                  </div>
                </div>
              </div>
            </template>
          </div>
        </div>

        <!-- ========== 操作日志 ========== -->
        <div v-if="activeTab === 'logs'" key="logs" class="admin-section">
          <div v-if="logsLoading" class="loading-container">
            <div class="spinner"></div>
            <p>加载日志中...</p>
          </div>
          <div v-else-if="adminLogs.length === 0" class="empty-state">
            <div class="empty-icon"><i class="fa-solid fa-scroll"></i></div>
            <p class="empty-text">暂无操作日志</p>
          </div>
          <div v-else class="logs-list">
            <div v-for="log in mergedAdminLogs" :key="log.id" class="log-item" :class="{ 'log-merged': log.merged }">
              <div class="log-header">
                <span class="log-action" :class="getLogActionClass(log.action)">
                  {{ getLogActionLabel(log.action) }}
                  <span v-if="log.count > 1" class="log-count">&times;{{ log.count }}</span>
                </span>
                <span class="log-time">
                  <template v-if="log.count > 1">{{ formatDate(log.earliestTime) }} ~ {{ formatDate(log.latestTime) }}</template>
                  <template v-else>{{ formatDate(log.created_at) }}</template>
                </span>
              </div>
              <div class="log-body">
                <span class="log-admin">管理员: {{ log.admin_id }}</span>
                <span v-if="log.target" class="log-target">对象: {{ log.target }}</span>
                <span v-if="log.detail" class="log-detail">{{ log.detail }}</span>
              </div>
            </div>
            <div v-if="logsTotal > logsLimit" class="load-more-wrap">
              <button class="load-more-btn" @click="loadMoreLogs">
                {{ adminLogs.length >= logsTotal ? '已显示全部' : '加载更多 (' + adminLogs.length + '/' + logsTotal + ')' }}
              </button>
            </div>
          </div>
        </div>

        <!-- ========== 资源管理 ========== -->
        <div v-if="activeTab === 'resources'" key="resources" class="admin-section">
          <div class="section-toolbar resource-toolbar">
            <div class="breadcrumb">
              <span v-for="(crumb, idx) in resourceBreadcrumbs" :key="idx">
                <a v-if="idx < resourceBreadcrumbs.length - 1" href="javascript:void(0)" @click="navigateResource(crumb.path || '/')">{{ crumb.name }}</a>
                <span v-else>{{ crumb.name }}</span>
                <span v-if="idx < resourceBreadcrumbs.length - 1"> / </span>
              </span>
            </div>
            <div class="resource-stats-bar">
              <span class="res-stat">{{ resourceItems.length }} 个文件</span>
              <span class="res-stat">总计 {{ totalResourceSize }}</span>
            </div>
          </div>
          <div class="section-toolbar toolbar-actions-row">
            <input
              v-model="resourceSearch"
              class="search-input-sm"
              placeholder="搜索文件..."
              @input="onResourceSearchInput"
            />
            <select v-model="resourceTypeFilter" class="filter-select-sm">
              <option value="">全部类型</option>
              <option value="image">图片</option>
              <option value="document">文档</option>
              <option value="html">网页</option>
              <option value="video">视频</option>
              <option value="audio">音频</option>
            </select>
            <select v-model="resourceSortBy" class="filter-select-sm">
              <option value="name_asc">名称 ↑</option>
              <option value="name_desc">名称 ↓</option>
              <option value="size_desc">大小 ↓</option>
              <option value="size_asc">大小 ↑</option>
              <option value="date_desc">日期 ↓</option>
              <option value="date_asc">日期 ↑</option>
            </select>
            <button class="action-btn" @click="showCreateFolder = true">新建文件夹</button>
            <button class="action-btn" @click="pickResourceUpload" title="上传到 quickpages 页面文件夹">上传文件</button>
            <input ref="resourceUploadInput" type="file" multiple accept=".html,.htm,.css,.js,.mjs,.json,.png,.jpg,.jpeg,.svg,.webp,.gif,.ico,.woff,.woff2,.ttf,.mp3,.mp4,.ogg,.wav,.txt,.md" style="display:none" @change="onResourceUploadPicked" />
            <button class="action-btn" @click="goResourceBack" :disabled="resourcePath === '/'">返回上级</button>
            <label class="toggle-switch-sm">
              <input type="checkbox" v-model="videoFolderVisible" @change="toggleVideoFolderVisible" />
              <span class="toggle-slider-sm"></span>
              <span class="toggle-label-sm">视频文件夹</span>
            </label>
            <label class="toggle-switch-sm">
              <input type="checkbox" v-model="musicFolderVisible" @change="toggleMusicFolderVisible" />
              <span class="toggle-slider-sm"></span>
              <span class="toggle-label-sm">音乐文件夹</span>
            </label>
          </div>

          <!-- Loading State -->
          <div v-if="resourcesLoading" class="loading-container">
            <div class="spinner"></div>
            <p>加载资源列表中...</p>
          </div>

          <!-- Search Results -->
          <div v-else-if="resourceSearchMode && resourceSearchResults.length > 0" class="resource-list">
            <div v-for="item in resourceSearchResults" :key="item.path" class="resource-row">
              <span class="res-icon"><i :class="getResourceIcon(item)" class="res-fa-icon"></i></span>
              <span class="res-name" @click="item.is_dir && navigateResource(item.path)">{{ item.name }}</span>
              <span class="res-path">{{ item.path }}</span>
              <span class="res-size">{{ item.is_dir ? '--' : formatSize(item.size) }}</span>
              <span class="res-actions">
                <button class="table-btn sm" @click="navigateResource(item.path)">打开</button>
              </span>
            </div>
          </div>

          <!-- Normal Resource List -->
          <div v-else class="resource-list">
            <div v-if="filteredResourceItems.length === 0" class="empty-state">
              <div class="empty-icon"><i class="fa-solid fa-folder-open"></i></div>
              <p class="empty-text">{{ resourceTypeFilter || resourceSearch ? '未找到匹配结果' : '此目录为空' }}</p>
            </div>
            <div v-for="item in filteredResourceItems" :key="item.name" class="resource-row">
              <span class="res-icon"><i :class="getResourceIcon(item)" class="res-fa-icon"></i></span>
              <span class="res-name" @click="item.is_dir ? navigateResource(buildResourcePath(item.name)) : null">{{ item.name }}</span>
              <span class="res-size">{{ item.is_dir ? '--' : formatSize(item.size) }}</span>
              <span class="res-date">{{ formatDate(item.modified) }}</span>
              <span class="res-actions">
                <button class="table-btn sm" @click="renameResource(item)">重命名</button>
                <button class="table-btn sm" @click="moveResource(item)">移动</button>
                <button class="table-btn sm" @click="copyResource(item)">复制</button>
                <button class="table-btn sm danger" @click="deleteResource(item)">删除</button>
              </span>
            </div>
          </div>
        </div>

        <!-- ========== 天气提醒设置 ========== -->
        <div v-if="activeTab === 'weather'" key="weather" class="admin-section">
          <div class="section-toolbar">
            <div class="toolbar-left">
              <h3 class="sub-title"><i class="fa-solid fa-cloud-sun-rain" style="margin-right:6px"></i>天气提醒设置</h3>
            </div>
            <div class="toolbar-right">
              <button class="admin-btn primary" @click="checkWeatherNow"><i class="fa-solid fa-magnifying-glass"></i> 立即检查天气</button>
            </div>
          </div>
          <p class="perm-desc">设置定时获取天气信息的时间，如有降雨或预警则自动在超能岛上显示提醒。</p>

          <div class="weather-schedule-section">
            <div class="schedule-add-row">
              <input v-model="newScheduleTime" type="time" class="form-input" style="width:140px" />
              <button class="admin-btn primary" @click="addWeatherSchedule"><i class="fa-solid fa-plus"></i> 添加时间</button>
            </div>
            <div v-if="weatherSchedules.length === 0" class="admin-empty">暂无提醒时间，请添加</div>
            <table v-else class="admin-table">
              <thead>
                <tr>
                  <th>提醒时间</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="s in weatherSchedules" :key="s.id">
                  <td><strong>{{ s.schedule_time }}</strong></td>
                  <td>
                    <label class="toggle-switch" @click.stop>
                      <input type="checkbox" :checked="s.enabled" @change="toggleWeatherSchedule(s)">
                      <span class="toggle-slider"></span>
                    </label>
                  </td>
                  <td>
                    <button class="admin-btn sm danger" @click="deleteWeatherSchedule(s.id)">删除</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-if="weatherCheckResult" class="weather-check-result">
            <div class="card-label" style="margin-bottom:8px">天气检查结果</div>
            <div class="check-result-grid">
              <div class="check-item" :class="{ 'has-alert': weatherCheckResult.has_rain }">
                <span class="check-label">降雨</span>
                <span class="check-value">{{ weatherCheckResult.has_rain ? weatherCheckResult.rain_text : '无降雨' }}</span>
              </div>
              <div class="check-item" :class="{ 'has-alert': weatherCheckResult.has_warning }">
                <span class="check-label">预警</span>
                <span class="check-value">
                  <template v-if="weatherCheckResult.has_warning">
                    <span v-for="(w, i) in weatherCheckResult.warnings" :key="i" class="warning-tag">{{ w.title || w.typeName }}</span>
                  </template>
                  <template v-else>无预警</template>
                </span>
              </div>
            </div>
            <div v-if="weatherCheckResult.has_rain || weatherCheckResult.has_warning" style="margin-top:10px">
              <button class="admin-btn primary" @click="broadcastWeatherAlert"><i class="fa-solid fa-bullhorn"></i> 手动广播提醒</button>
            </div>
          </div>
        </div>

        <!-- 应用管控 -->
        <div v-if="activeTab === 'app_control'" key="app_control" class="admin-section">
          <div class="section-toolbar">
            <div class="toolbar-left">
              <h3 class="sub-title"><i class="fa-solid fa-toggle-on" style="margin-right:6px"></i>应用管控</h3>
            </div>
            <div class="toolbar-right">
              <button class="admin-btn" @click="loadAppControl"><i class="fa-solid fa-rotate-right"></i> 刷新</button>
            </div>
          </div>
          <p class="perm-desc">控制每个桌面应用的启用与禁用。禁用的应用不会在用户桌面显示，用户也无法通过路由直接访问。</p>

          <div v-if="appControlLoading" class="admin-empty">加载中...</div>
          <template v-else>
            <h4 class="control-group-title"><i class="fa-solid fa-lock" style="margin-right:6px"></i>系统功能</h4>
            <p class="perm-desc">开启后，用户连续快速点击屏幕 5 次即可锁屏；锁屏后连续点击屏幕右上角 10 次解锁。关闭后锁屏手势不再生效。</p>
            <div class="app-control-grid">
              <div class="app-control-card" :class="{ disabled: !lockScreenEnabled }">
                <div class="app-control-icon" style="background-color:var(--accent-resource)">
                  <i class="fa-solid fa-lock"></i>
                </div>
                <div class="app-control-info">
                  <div class="app-control-name">锁屏</div>
                  <div class="app-control-status">
                    <span v-if="lockScreenEnabled" class="status-enabled">已开启</span>
                    <span v-else class="status-disabled">已关闭</span>
                  </div>
                </div>
                <label class="toggle-switch" @click.stop>
                  <input type="checkbox" :checked="lockScreenEnabled" @change="toggleLockScreen">
                  <span class="toggle-slider"></span>
                </label>
              </div>
            </div>

            <h4 class="control-group-title" style="margin-top:24px"><i class="fa-solid fa-flask" style="margin-right:6px"></i>实验性功能</h4>
            <p class="perm-desc">这些功能可能影响流畅度或视觉一致性，默认全部关闭。开启后对全班所有用户生效，在线用户无需刷新即可同步。</p>
            <div v-if="experimentalLoading" class="admin-empty">加载中...</div>
            <div v-else class="app-control-grid">
              <div
                v-for="f in experimentalFeatures"
                :key="f.id"
                class="app-control-card"
                :class="{ disabled: !f.enabled }"
              >
                <div class="app-control-icon" style="background-color:var(--accent-weather)">
                  <i class="fa-solid fa-flask"></i>
                </div>
                <div class="app-control-info">
                  <div class="app-control-name">{{ f.name }}</div>
                  <div class="app-control-status">
                    <span v-if="f.enabled" class="status-enabled">已开启</span>
                    <span v-else class="status-disabled">已关闭</span>
                  </div>
                  <div class="perm-desc" style="margin-top:4px">{{ f.description }}</div>
                </div>
                <label class="toggle-switch" @click.stop>
                  <input type="checkbox" :checked="f.enabled" @change="toggleExperimentalFeature(f)">
                  <span class="toggle-slider"></span>
                </label>
              </div>
            </div>

            <h4 class="control-group-title" style="margin-top:24px">应用列表</h4>
            <div v-if="appControlApps.length === 0" class="admin-empty">暂无应用数据</div>
            <div v-else class="app-control-grid">
              <div
                v-for="app in appControlApps"
                :key="app.name"
                class="app-control-card"
                :class="{ disabled: !app.enabled }"
              >
                <!-- 图标优先用 manifest 里的真实应用图标（与桌面一致）；只有拿不到图片时才退回 FA -->
                <div
                  class="app-control-icon"
                  :class="{ 'app-control-icon--image': !!app.iconUrl }"
                  :style="app.iconUrl ? null : { backgroundColor: app.color }"
                >
                  <img v-if="app.iconUrl" :src="app.iconUrl" :alt="app.label" loading="lazy" draggable="false" />
                  <i v-else :class="app.icon"></i>
                </div>
                <div class="app-control-info">
                  <div class="app-control-name">{{ app.label }}</div>
                  <div class="app-control-status">
                    <span v-if="app.enabled" class="status-enabled">已启用</span>
                    <span v-else class="status-disabled">已禁用</span>
                    <span v-if="app.protected" class="status-locked">（不可禁用）</span>
                  </div>
                </div>
                <label class="toggle-switch" @click.stop>
                  <input type="checkbox" :checked="app.enabled" :disabled="app.protected" @change="toggleAppControl(app)">
                  <span class="toggle-slider"></span>
                </label>
              </div>
            </div>
          </template>
        </div>

        <!-- AI 模型管理 / AI 用量 面板已随 ai-chat 应用下线移除 -->

      </transition>
    </div>

    <!-- Create Folder Modal -->
    <transition name="modal-fade">
      <div v-if="showCreateFolder" class="modal-overlay" @click.self="closeCreateFolderModal">
        <div class="modal-card" @click.stop>
          <h3 class="modal-title">新建文件夹</h3>
          <input v-model="newFolderName" class="form-input" placeholder="文件夹名称" @keyup.enter="createFolder" />
          <div class="modal-actions">
            <button class="btn-cancel" @click="closeCreateFolderModal">取消</button>
            <button class="btn-confirm" @click="createFolder">创建</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Rename Modal -->
    <transition name="modal-fade">
      <div v-if="showRenameModal" class="modal-overlay" @click.self="showRenameModal = false">
        <div class="modal-card" @click.stop>
          <h3 class="modal-title">重命名</h3>
          <input v-model="renameValue" class="form-input" @keyup.enter="confirmRename" />
          <div class="modal-actions">
            <button class="btn-cancel" @click="showRenameModal = false">取消</button>
            <button class="btn-confirm" @click="confirmRename">确定</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- 临时密码弹窗（重置密码后展示，供管理员转告学生） -->
    <transition name="modal-fade">
      <div v-if="showTempPassword" class="modal-overlay" @click.self="showTempPassword = false">
        <div class="modal-card" @click.stop>
          <h3 class="modal-title">密码已重置</h3>
          <p class="temp-pwd-hint">{{ tempPasswordInfo.name }}（{{ tempPasswordInfo.userId }}）的新密码：</p>
          <div class="temp-pwd-box">
            <code class="temp-pwd-code">{{ tempPasswordInfo.password }}</code>
            <button class="btn-copy-pwd" @click="copyTempPassword">复制</button>
          </div>
          <p class="temp-pwd-hint sm">请把新密码告知该同学，并提醒其用「姓名 / 学号 / 网名 + 新密码」登录。</p>
          <div class="modal-actions">
            <button class="btn-confirm" @click="showTempPassword = false">知道了</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Move Modal -->
    <transition name="modal-fade">
      <div v-if="showMoveModal" class="modal-overlay" @click.self="showMoveModal = false">
        <div class="modal-card" @click.stop>
          <h3 class="modal-title">移动到</h3>
          <div class="move-source-info">
            <span class="move-source-label">移动:</span>
            <span class="move-source-name">{{ moveItem ? moveItem.name : '' }}</span>
          </div>
          <div class="move-browser">
            <div class="move-browser-header">
              <button class="move-browser-back" @click="moveBrowserGoBack" :disabled="moveBrowserPath === '/'">
                <i class="fa-solid fa-arrow-left"></i>
              </button>
              <span class="move-browser-path">{{ moveBrowserPath }}</span>
            </div>
            <div class="move-browser-list scrollbar-thin">
              <div class="move-browser-item" @click="moveBrowserGoRoot">
                <i class="fa-solid fa-house"></i>
                <span>根目录</span>
              </div>
              <div class="move-browser-item" :class="{ active: moveTargetPath === moveBrowserPath }" @click="moveTargetPath = moveBrowserPath">
                <i class="fa-solid fa-folder-open"></i>
                <span>.（当前目录）</span>
              </div>
              <div v-for="folder in moveBrowserFolders" :key="folder.name" class="move-browser-item" @click="moveBrowserNavigate(folder.name)">
                <i class="fa-solid fa-folder"></i>
                <span>{{ folder.name }}</span>
              </div>
              <div v-if="moveBrowserFolders.length === 0" class="move-browser-empty">无子文件夹</div>
            </div>
          </div>
          <div class="move-target-row">
            <span class="move-target-label">目标:</span>
            <input v-model="moveTargetPath" class="form-input" placeholder="目标路径" />
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="showMoveModal = false">取消</button>
            <button class="btn-confirm" @click="confirmMove">确定</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Copy Modal -->
    <transition name="modal-fade">
      <div v-if="showCopyModal" class="modal-overlay" @click.self="showCopyModal = false">
        <div class="modal-card" @click.stop>
          <h3 class="modal-title">复制到</h3>
          <input v-model="copyTargetPath" class="form-input" placeholder="目标路径" />
          <div class="modal-actions">
            <button class="btn-cancel" @click="showCopyModal = false">取消</button>
            <button class="btn-confirm" @click="confirmCopy">确定</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Confirm Dialog -->
    <transition name="modal-fade">
      <div v-if="confirmDialog" class="modal-overlay" @click.self="cancelConfirmDialog">
        <div class="modal-card modal-small" @click.stop>
          <h3 class="modal-title">{{ confirmDialog.title }}</h3>
          <p class="modal-desc">{{ confirmDialog.message }}</p>
          <div class="modal-actions">
            <button class="btn-cancel" @click="cancelConfirmDialog">取消</button>
            <!-- danger 缺省视为 true（历史调用都是删除类）；confirmText 可定制按钮文案 -->
            <button class="btn-confirm" :class="confirmDialog.danger === false ? '' : 'btn-confirm-danger'" @click="onConfirmDialog">{{ confirmDialog.confirmText || '确认' }}</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Edit Announcement Modal -->
    <transition name="modal-fade">
      <div v-if="showEditAnnouncementModal" class="modal-overlay" @click.self="showEditAnnouncementModal = false">
        <div class="modal-card" @click.stop>
          <h3 class="modal-title">编辑公告</h3>
          <div class="form-group">
            <label class="form-label">类型</label>
            <select v-model="editAnnType" class="form-input">
              <option value="notice">公告</option>
              <option value="homework">作业</option>
              <option value="activity">活动</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">标题</label>
            <input v-model="editAnnTitle" class="form-input" maxlength="60" :placeholder="editAnnType === 'activity' ? '留空则自动使用活动页标题' : '输入标题...'" />
            <p class="ann-field-hint" v-if="editAnnType !== 'activity'">{{ editAnnTitle.length }}/60</p>
          </div>
          <div class="form-group">
            <label class="form-label">内容</label>
            <textarea v-model="editAnnContent" class="form-input" rows="4" maxlength="1000" :placeholder="editAnnType === 'activity' ? '选填：留空则只发活动卡片' : '输入内容...'"></textarea>
            <p class="ann-field-hint" v-if="editAnnType === 'activity'">单发活动：正文选填</p>
            <p class="ann-field-hint" v-else>{{ editAnnContent.length }}/1000</p>
          </div>
          <div class="form-group">
            <label class="form-label">发送范围</label>
            <div class="qp-pick-list">
              <button type="button" class="qp-pick-chip" :class="{ selected: editAnnAudience === 'all' }" @click="setEditAnnAudience('all')">
                <i class="fa-solid fa-users" aria-hidden="true"></i> 全班
              </button>
              <button type="button" class="qp-pick-chip" :class="{ selected: editAnnAudience === 'users' }" @click="setEditAnnAudience('users')">
                <i class="fa-solid fa-user-check" aria-hidden="true"></i> 指定人员
              </button>
            </div>
            <div v-if="editAnnAudience === 'users'" class="ann-audience-pick">
              <input v-model="audienceSearch" class="search-input-sm" placeholder="搜索网名 / 真实姓名 / 学号..." />
              <div v-if="filteredAudienceUsers.length" class="ann-audience-list">
                <button v-for="u in filteredAudienceUsers" :key="u.user_id" type="button" class="qp-pick-chip" :class="{ selected: editAnnAudienceIds.indexOf(u.user_id) !== -1 }" @click="toggleEditAnnAudienceUser(u.user_id)">
                  <span class="ann-audience-class">{{ u.class_label }}</span>{{ u.name }}<span v-if="u.real_name && u.real_name !== u.name" class="ann-audience-real">{{ u.real_name }}</span>
                </button>
              </div>
              <p v-else class="ann-field-hint">没有匹配的同学</p>
              <p class="ann-field-hint">已选 {{ editAnnAudienceIds.length }} 人</p>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">截止时间（可选）</label>
            <div class="qp-pick-list">
              <input type="datetime-local" v-model="editAnnDeadline" class="ann-deadline-input" aria-label="截止时间" />
              <button type="button" class="qp-pick-chip" @click="setEditAnnDeadlinePreset(20, 0)">今晚 20:00</button>
              <button type="button" class="qp-pick-chip" v-if="editAnnDeadline" @click="editAnnDeadline = ''">清除</button>
            </div>
          </div>
          <div class="form-group" v-if="editAnnStatus === 'scheduled'">
            <label class="form-label">定时发布</label>
            <div class="qp-pick-list">
              <input type="datetime-local" v-model="editAnnPublishAt" class="ann-deadline-input" aria-label="定时发布时间" />
              <button type="button" class="qp-pick-chip" @click="editAnnPublishAt = ''">立即发布</button>
            </div>
            <p class="ann-field-hint">改时间 = 重排；点「立即发布」马上上线</p>
          </div>
          <div class="form-group">
            <label class="form-label">活动页{{ editAnnType === 'activity' ? '（必选，可多选）' : '（可选，可多选）' }}</label>
            <div v-if="quickpageOptions.length" class="qp-pick-list">
              <button v-for="p in quickpageOptions" :key="p.name" type="button" class="qp-pick-chip" :class="{ selected: editAnnQuickpages.indexOf(p.name) !== -1 }" @click="toggleEditQp(p.name)">
                <i class="fa-regular" :class="editAnnQuickpages.indexOf(p.name) !== -1 ? 'fa-square-check' : 'fa-square'" aria-hidden="true"></i>
                {{ p.title }} · {{ quickpageStatus(p) }}
              </button>
            </div>
            <p v-else class="ann-field-hint">还没有活动页</p>
          </div>
          <div class="form-group">
            <label class="form-label">跨班</label>
            <div class="qp-pick-list">
              <button type="button" class="qp-pick-chip" :class="{ selected: editAnnCross }" @click="editAnnCross = !editAnnCross">
                <i class="fa-solid fa-tower-broadcast" aria-hidden="true"></i> 同步到对端班级
              </button>
            </div>
            <p class="ann-field-hint">勾选后按名单同步到对端班（对端只显示本班真实账号里的名单成员）；取消勾选会从对端撤下</p>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="showEditAnnouncementModal = false">取消</button>
            <button class="btn-confirm" @click="saveEditAnnouncement" :disabled="!canSaveEditAnn">保存</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Announcement Reads Modal（已读名单，2026-11-24） -->
    <transition name="modal-fade">
      <div v-if="showReadsModal" class="modal-overlay" @click.self="showReadsModal = null">
        <div class="modal-card" @click.stop>
          <h3 class="modal-title">已读名单 · {{ showReadsModal.title }}</h3>
          <p class="modal-desc">已读 {{ showReadsModal.data.read_count }} / {{ showReadsModal.data.total }} 人</p>
          <div class="reads-cols">
            <div class="reads-col">
              <p class="sub-title" style="margin-top:0">已读</p>
              <p v-if="!showReadsModal.data.readers.length" class="ann-field-hint">还没有人读过</p>
              <div class="qp-pick-list">
                <span v-for="r in showReadsModal.data.readers" :key="r.user_id" class="qp-pick-chip selected">{{ r.name }}</span>
              </div>
            </div>
            <div class="reads-col">
              <p class="sub-title" style="margin-top:0">未读</p>
              <p v-if="!showReadsModal.data.unread.length" class="ann-field-hint">全部已读 ✓</p>
              <div class="qp-pick-list">
                <span v-for="u in showReadsModal.data.unread" :key="u.user_id" class="qp-pick-chip">{{ u.name }}</span>
              </div>
            </div>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="showReadsModal = null">关闭</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Edit User Detail Modal -->
    <transition name="modal-fade">
      <div v-if="showEditUserModal" class="modal-overlay" @click.self="showEditUserModal = false">
        <div class="modal-card modal-lg" @click.stop>
          <h3 class="modal-title">编辑用户信息</h3>
          <div class="edit-form">
            <div class="form-group">
              <label class="form-label">网名</label>
              <input v-model="editForm.net_name" class="form-input" />
            </div>
            <div class="form-group">
              <label class="form-label">真实姓名</label>
              <input v-model="editForm.real_name" class="form-input" disabled />
            </div>
            <div class="form-group">
              <label class="form-label">性别</label>
              <select v-model="editForm.gender" class="form-input">
                <option value="">未设置</option>
                <option value="男">男</option>
                <option value="女">女</option>
              </select>
            </div>
            <div v-if="isClassAdmin" class="form-group">
              <label class="form-label">管理员权限</label>
              <select v-model="editForm.is_admin" class="form-input">
                <option :value="false">普通用户</option>
                <option :value="true">管理员</option>
              </select>
            </div>
            <div v-if="isClassAdmin" class="form-group">
              <label class="form-label">超能岛浏览器</label>
              <select v-model="editForm.browser_enabled" class="form-input">
                <option :value="false">禁用</option>
                <option :value="true">启用</option>
              </select>
            </div>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="showEditUserModal = false">取消</button>
            <button class="btn-confirm" @click="saveUserDetail">保存</button>
          </div>
        </div>
      </div>
    </transition>

    <transition name="modal-fade">
      <div v-if="showClearChatModal" class="modal-overlay" @click.self="showClearChatModal = false">
        <div class="modal-card" @click.stop>
          <h3 class="modal-title">清除聊天记录</h3>
          <div class="form-group">
            <label class="form-label">选择聊天室</label>
            <select v-model="clearChatRoom" class="form-input">
              <option value="public">公共聊天室</option>
              <optgroup v-if="groupList.length > 0" label="班级群">
                <option v-for="g in groupList" :key="g.id" :value="String(g.id)">{{ g.name }}</option>
              </optgroup>
            </select>
          </div>
          <p class="modal-desc" style="color: var(--danger-color);">此操作将永久删除选中聊天室的所有消息，不可撤销！</p>
          <div class="modal-actions">
            <button class="btn-cancel" @click="showClearChatModal = false">取消</button>
            <button class="btn-confirm btn-confirm-danger" @click="confirmClearChat" :disabled="clearChatLoading">
              {{ clearChatLoading ? '清除中...' : '确认清除' }}
            </button>
          </div>
        </div>
      </div>
    </transition>

    <!-- 大字发送确认：大字会全屏盖住设备，误发代价高，发前必须二次确认 -->
    <transition name="modal-fade">
      <div v-if="showBigTextConfirm" class="modal-overlay" @click.self="showBigTextConfirm = false">
        <div class="modal-card" @click.stop>
          <h3 class="modal-title">确认发送大字</h3>
          <div class="bt-confirm-preview">
            {{ bigTextForm.content }}
          </div>
          <ul class="bt-confirm-list">
            <li>发送给：<strong>{{ bigTextTargetLabel }}</strong></li>
            <li>显示时长：<strong>{{ bigTextForm.duration }} 秒</strong>（{{ bigTextLockLabel }}）</li>
            <li>展示方式：<strong>{{ bigTextModeLabel }}</strong></li>
            <li v-if="bigTextForm.subContent">副内容：{{ bigTextForm.subContent }}</li>
          </ul>
          <p v-if="bigTextCarouselGap" class="bt-confirm-warn">
            ⚠ 显示时长不足以播完所有条目：约只能看完前 {{ bigTextCarouselGap.shown }}/{{ bigTextCarouselGap.total }} 条。
          </p>
          <p class="modal-desc">对方设备会被立刻全屏覆盖，请确认内容无误。</p>
          <div class="modal-actions">
            <button class="btn-cancel" @click="showBigTextConfirm = false">再改改</button>
            <button class="btn-confirm" @click="sendBigText" :disabled="bigTextSending">
              {{ bigTextSending ? '发送中…' : '确认发送' }}
            </button>
          </div>
        </div>
      </div>
    </transition>

    <transition name="modal-fade">
      <div v-if="showBanModal" class="modal-overlay" @click.self="showBanModal = false">
        <div class="modal-card" @click.stop>
          <h3 class="modal-title">禁用用户 "{{ banForm.userName }}"</h3>
          <div class="form-group">
            <label class="form-label">封禁时长</label>
            <select v-model="banForm.duration" class="form-input">
              <option v-for="d in banDurations" :key="d.value" :value="d.value">{{ d.label }}</option>
            </select>
          </div>
          <p class="modal-desc">
            <template v-if="banForm.duration > 0">{{ banFormExpireLabel }} 后自动解封，设备到点自动恢复，无需手动操作。</template>
            <template v-else>永久封禁：不会自动解封，需要管理员手动「解禁」。</template>
          </p>
          <div class="form-group">
            <label class="form-label">封禁原因</label>
            <textarea v-model="banForm.reason" class="form-input form-textarea" placeholder="请输入封禁原因..." rows="3"></textarea>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="showBanModal = false">取消</button>
            <button class="btn-confirm btn-confirm-danger" @click="confirmBan">确认封禁</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- 批量封禁：与单个封禁同一套时长/原因，避免「批量=永久+无原因」的哑巴操作 -->
    <transition name="modal-fade">
      <div v-if="showBatchBanModal" class="modal-overlay" @click.self="showBatchBanModal = false">
        <div class="modal-card" @click.stop>
          <h3 class="modal-title">批量封禁（{{ selectedUsers.length }} 人）</h3>
          <div class="form-group">
            <label class="form-label">封禁时长</label>
            <select v-model="batchBanForm.duration" class="form-input">
              <option v-for="d in banDurations" :key="d.value" :value="d.value">{{ d.label }}</option>
            </select>
          </div>
          <p class="modal-desc">
            <template v-if="batchBanForm.duration > 0">{{ batchBanExpireLabel }} 后自动解封，设备到点自动恢复。</template>
            <template v-else>永久封禁：不会自动解封，需要管理员手动「解禁」。</template>
          </p>
          <div class="form-group">
            <label class="form-label">封禁原因</label>
            <textarea v-model="batchBanForm.reason" class="form-input form-textarea" placeholder="请输入封禁原因..." rows="3"></textarea>
          </div>
          <div class="modal-actions">
            <button class="btn-cancel" @click="showBatchBanModal = false">取消</button>
            <button class="btn-confirm btn-confirm-danger" @click="confirmBatchBan" :disabled="batchBanSending">
              {{ batchBanSending ? '处理中…' : '确认封禁' }}
            </button>
          </div>
        </div>
      </div>
    </transition>
  </div>
</template>

<script>
import api from '@/utils/api';
import AppNavBar from '@/components/AppNavBar.vue';
// 预览用设备端同一个渲染组件，保证「所见即所得」
import BigTextStage from '@/components/BigTextStage.vue';
// 学元状态总览独立成文件：Admin.vue 已经很大，不再往里堆卡片
import XueyuanOverview from './XueyuanOverview.vue';

/**
 * 字体 key → CSS font-family。
 * ⚠️ 必须与服务端 `server/src/routes/big-text.js` 的 FONT_FAMILIES 保持一致，
 *    否则预览里的「字体」和设备上实际渲染的会不一样。改一处记得改两处。
 */
var BIG_TEXT_FONT_CSS = {
  '': '',
  system: "system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif",
  sans: "'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif",
  serif: "'Songti SC', 'SimSun', 'Noto Serif CJK SC', serif",
  kai: "'Kaiti SC', 'KaiTi', 'STKaiti', serif",
  hei: "'Heiti SC', 'SimHei', 'Microsoft YaHei', sans-serif",
  mono: "'Courier New', Consolas, monospace",
  rounded: "'PingFang SC', 'Yuanti SC', 'Microsoft YaHei', sans-serif"
};

export default {
  name: 'Admin',
  components: {
    AppNavBar: AppNavBar,
    BigTextStage: BigTextStage,
    XueyuanOverview: XueyuanOverview
  },
  data: function() {
    return {
      activeTab: '',
      tabSearch: '',
      showTempPassword: false,
      tempPasswordInfo: {},
      tabs: [
  { key: 'users', icon: 'fa-solid fa-users', label: '用户管理' },
  { key: 'xueyuan', icon: 'fa-solid fa-coins', label: '学元管理' },
  { key: 'permissions', icon: 'fa-solid fa-user-shield', label: '权限管理' },
  { key: 'announcements', icon: 'fa-solid fa-bullhorn', label: '公告管理' },
  { key: 'broadcast', icon: 'fa-solid fa-tower-broadcast', label: '广播管理' },
  { key: 'big_text', icon: 'fa-solid fa-font', label: '大字广播' },
  { key: 'server', icon: 'fa-solid fa-server', label: '服务器状态' },
  { key: 'relay', icon: 'fa-solid fa-diagram-project', label: '联动状态' },
  { key: 'resources', icon: 'fa-solid fa-folder-open', label: '资源管理' },
  { key: 'weather', icon: 'fa-solid fa-cloud-sun', label: '天气提醒' },
  { key: 'app_control', icon: 'fa-solid fa-cubes', label: '应用管控' },
  { key: 'logs', icon: 'fa-solid fa-clock-rotate-left', label: '操作日志' }
],
      loadedTabs: {
        users: false,
        xueyuan: false,
        permissions: false,
        announcements: false,
        broadcast: false,
        big_text: false,
        server: false,
        relay: false,
        resources: false,
        weather: false,
        app_control: false,
        logs: false
      },
      // Users
      users: [],
      allUsersFetched: [],
      usersTotal: 0,
      userSearch: '',
      userClassFilter: '',
      usersLoading: false,
      userRoleFilter: '',
      userStatusFilter: '',
      selectedUsers: [],
      expandedUserId: null,
      expandedUserDetail: null,
      userPageSize: 50,
      userDisplayCount: 50,
      userSearchTimer: null,
      // 学元管理
      xyLoading: false,
      xySummary: null,
      xyHealth: null,
      xyLedger: null,
      // 学元贷款：未还/逾期列表 + 核销
      xyLoanList: [],
      xyLoanError: false,
      xyLoanBusy: false,
      xyCredit: { open: false, userId: '', loading: false, error: '', data: null },
      // 小铺：待处理订单 / 在架商品 / 上架表单
      xyOrders: [],
      xyGoods: [],
      newGoods: { name: '', price: '', cost: '', stock: '', kind: 'digital' },
      goodsBusy: false,
      orderBusy: false,
      xyAudit: null,
      xyPending: [],
      xyWithdrawals: [],
      xyRecharges: [],
      xyRevoke: { id: 0, reason: '', busy: false },
      xyRefund: { userId: '', from: '', yuan: '', pool: 'cash', reason: '', busy: false },
      xyRecharge: { userInput: '', yuan: '', memo: '', busy: false, selected: [] },
      xyPicker: { open: false, search: '', loading: false, list: [] },
      xyReviewBusyId: null,
      // 组网学元（xy-mesh）：主班视角切换 / 从班学员 / 配置表单
      xyMeshInfo: { role: '', peers: [], loaded: false },
      xyView: 'local',
      xyPeerStudents: [],
      meshForm: { role: '', peers: [], busy: false, secretReady: true },
      meshLogs: [],
      meshConfigError: '',  // 拉不到 ≠ 没有：配置/日志失败必须显示错误态
      meshLogError: '',
      // Broadcast
      broadcastContent: '',
      broadcastPriority: 'normal',
      // 大字广播
      bigTextForm: {
        content: '',
        subContent: '',
        showSender: true,
        displayMode: 'static',
        switchInterval: 5,
        scrollSpeed: 60,
        scrollDirection: 'left',
        lockSeconds: 5,
        effect: 'none',
        gradientFrom: '#FFD166',
        gradientTo: '#EF476F',
        duration: 10,
        bgColor: '#101828',
        fontColor: '#ffffff',
        fontFamily: '',
        fontSize: 140,
        fontWeight: '700',
        textAlign: 'center',
        targetType: 'class',
        targetIds: []
      },
      bigTextDurations: [5, 10, 30, 60],
      bigTextEffects: [
        { value: 'none', label: '无' },
        { value: 'gradient_text', label: '渐变大字' },
        { value: 'gradient_bg', label: '渐变背景' },
        { value: 'rainbow', label: '炫彩流动' },
        { value: 'neon', label: '霓虹发光' }
      ],
      bigTextPresetName: '',
      bigTextPresets: [],
      bigTextBgPresets: [
        { value: '#101828', label: '深墨蓝' },
        { value: '#000000', label: '纯黑' },
        { value: '#b91c1c', label: '警示红' },
        { value: '#c2410c', label: '橙色' },
        { value: '#15803d', label: '绿色' },
        { value: '#1d4ed8', label: '蓝色' },
        { value: '#ffffff', label: '白色' }
      ],
      bigTextFontPresets: [
        { value: '#ffffff', label: '白色' },
        { value: '#000000', label: '黑色' },
        { value: '#fde047', label: '明黄' },
        { value: '#fca5a5', label: '浅红' },
        { value: '#86efac', label: '浅绿' }
      ],
      // 预览：用设备端同一个 BigTextStage 渲染，尺寸按预览框实测宽度传下去
      bigTextPreviewPlaying: true,
      bigTextPreviewW: 620,
      bigTextPreviewH: 465,
      // 校园平板实测视口 1043×787（4:3），预览按同一比例才谈得上「等比」
      bigTextPreviewAspect: 75,
      // 走马灯实测指标：由预览里的 BigTextStage 通过 scroll-metrics 上报。
      // ⚠️ 必须用它而不是自己估算 —— 另写一套公式就会和设备上看到的对不上。
      // seconds <= 0 表示内容放得下，设备端实际不会滚动。
      bigTextScrollSeconds: 0,
      bigTextScrollWidth: 0,
      bigTextScrollDistance: 0,
      // 禁止关闭时长快捷档：999 是「全程」的哨兵值，点击时按当前显示时长夹住
      bigTextLockOptions: [0, 5, 15, 999],
      showBigTextConfirm: false,
      bigTextFonts: [
        { value: '', label: '系统默认' },
        { value: 'system', label: '系统界面体' },
        { value: 'sans', label: '黑体（无衬线）' },
        { value: 'serif', label: '宋体（衬线）' },
        { value: 'kai', label: '楷体' },
        { value: 'hei', label: '粗黑体' },
        { value: 'rounded', label: '圆体' },
        { value: 'mono', label: '等宽体' }
      ],
      bigTextUserSearch: '',
      bigTextHistory: [],
      bigTextSending: false,
      relayStatus: null,
      relayLoading: false,
      relayRefreshTimer: null,
      syncTriggering: false,
      serverMode: 'single',
      serverModeLoading: false,
      // PM2
      pm2Status: null,
      pm2Loading: false,
      pm2Logs: null,
      pm2LogsLoading: false,
      pm2LogsTab: 'out',
      pm2Timer: null,
      pm2ActionLoading: false,
      syncthingStatus: null,
      tailscaleStatus: null,
      clearChatLoading: false,
      showClearChatModal: false,
      clearChatRoom: 'public',
      groupList: [],
      showBanModal: false,
      banForm: {
        userId: null,
        userName: '',
        duration: 0,
        reason: ''
      },
      // 批量封禁：与单个封禁共用时长选项，确认前可改
      showBatchBanModal: false,
      batchBanForm: {
        duration: 0,
        reason: ''
      },
      batchBanSending: false,
      // 大字撤回防重复点击（按广播 id）
      bigTextRecalling: {},
      banDurations: [
        { label: '永久封禁', value: 0 },
        { label: '10分钟', value: 10 },
        { label: '30分钟', value: 30 },
        { label: '1小时', value: 60 },
        { label: '6小时', value: 360 },
        { label: '12小时', value: 720 },
        { label: '1天', value: 1440 },
        { label: '3天', value: 4320 },
        { label: '7天', value: 10080 },
        { label: '30天', value: 43200 }
      ],
      adminLogs: [],
      logsLoading: false,
      logsPage: 1,
      logsTotal: 0,
      logsLimit: 20,
      // Permissions
      officers: [],
      availableUsers: [],
      showAddOfficerModal: false,
      addOfficerUserId: '',
      addOfficerPermissions: [],
      addOfficerTitle: '',
      editingOfficerId: null,
      editingPermissions: [],
      editingOfficerTitle: '',
      permissionOptions: [
        { key: 'manage_broadcast', label: '广播管理', icon: 'fa-solid fa-bullhorn' },
        { key: 'manage_resources', label: '资源管理', icon: 'fa-solid fa-folder' },
        { key: 'view_logs', label: '查看日志', icon: 'fa-solid fa-file-lines' },
        { key: 'manage_chat', label: '聊天管理', icon: 'fa-solid fa-comments' },
        { key: 'manage_community', label: '社区管理', icon: 'fa-solid fa-people-group' },
        { key: 'manage_users', label: '用户封禁', icon: 'fa-solid fa-user-slash' },
        { key: 'manage_announcements', label: '公告管理', icon: 'fa-solid fa-bullhorn' },
        { key: 'manage_app_control', label: '应用管控', icon: 'fa-solid fa-toggle-on' },
        { key: 'manage_big_text', label: '大字广播', icon: 'fa-solid fa-font' }
      ],
      // Announcements
      adminAnnouncements: [],
      newAnnTitle: '',
      newAnnContent: '',
      newAnnType: 'notice',
      // 快页（活动页）注册表缓存：服务端动态发现 quickpages 文件夹；公告存 name 数组
      quickpageOptions: [],
      newAnnQuickpages: [],
      // 受众与截止（2026-11-24）：all=全班 / users=定向选人；deadline 本地时间串
      newAnnAudience: 'all',
      newAnnAudienceIds: [],
      newAnnDeadline: '',
      newAnnCross: false,
      newAnnPublishAt: '',
      audienceUsers: [],
      audienceClasses: [],
      audienceClassFilter: 'all',
      audienceSearch: '',
      // 已读回执（2026-11-24）：read_count 走列表 SQL，名单走「已读名单」弹窗
      totalUsers: 0,
      showReadsModal: null,
      showEditAnnouncementModal: false,
      editAnnId: null,
      editAnnTitle: '',
      editAnnContent: '',
      editAnnType: 'notice',
      editAnnQuickpages: [],
      editAnnAudience: 'all',
      editAnnAudienceIds: [],
      editAnnDeadline: '',
      editAnnStatus: 'published',
      editAnnPublishAt: '',
      editAnnCross: false,
      // Monitor
      serverStats: { cpu: 0, memory: 0, disk: 0, online_users: 0, uptime: '-', version: '1.0.0', total_users: 0, storage_used: '0 MB', last_user_login: '-', group_count: 0, _loaded: false },
      monitorTimer: null,
      statsLoading: false,
      // Resources
      resourcePath: '/',
      resourceItems: [],
      resourcesLoading: false,
      resourceSearch: '',
      resourceSearchMode: false,
      resourceSearchResults: [],
      resourceTypeFilter: '',
      resourceSortBy: 'name_asc',
      videoFolderVisible: true,
      musicFolderVisible: true,
      resourceSearchTimer: null,
      showCreateFolder: false,
      newFolderName: '',
      showRenameModal: false,
      renameValue: '',
      renameItem: null,
      showMoveModal: false,
      moveTargetPath: '',
      moveItem: null,
      moveBrowserPath: '/',
      moveBrowserFolders: [],
      showCopyModal: false,
      copyTargetPath: '',
      copyItem: null,
      confirmDialog: null,
      // Edit User Modal
      showEditUserModal: false,
      editForm: {
        id: null,
        user_id: '',
        net_name: '',
        real_name: '',
        gender: '',
        is_admin: false,
        browser_enabled: false,
        userInfo: {}
      },
      // Weather Alert
      weatherSchedules: [],
      newScheduleTime: '',
      weatherCheckResult: null,
      // App Control
      appControlApps: [],
      appControlLoading: false,
      lockScreenEnabled: true,
      // 实验性功能（系统级开关，默认全部关闭）
      experimentalFeatures: [],
      experimentalLoading: false
    };
  },
  computed: {
    isClassAdmin: function() {
      var user = this.$store.state.auth.user;
      return user && user.is_class_admin;
    },
    isAdmin: function() {
      var user = this.$store.state.auth.user;
      return user && (user.is_class_admin || user.is_admin);
    },
    // 系统管理员（999999）：组网配置只有他能改；从班封锁对他豁免（排障用）
    isSystemAdmin: function() {
      return String((this.currentUser && this.currentUser.user_id) || '') === '999999';
    },
    // 学元 tab 是否处于「从班视角」
    xyViewPeer: function() {
      return this.xyView !== 'local';
    },
    // 从班封锁：学元管理区块整体隐藏（配置卡保留 —— 班管自救通道）
    xyMeshLocked: function() {
      return this.xyMeshInfo.role === 'member' && !this.isSystemAdmin;
    },
    // 充值选人弹层的搜索过滤（学号/网名/姓名）
    filteredXyPicker: function() {
      var kw = String(this.xyPicker.search || '').toLowerCase().trim();
      var list = this.xyPicker.list || [];
      if (!kw) return list;
      return list.filter(function(u) {
        return (u.user_id && String(u.user_id).indexOf(kw) > -1) ||
          (u.net_name && String(u.net_name).toLowerCase().indexOf(kw) > -1) ||
          (u.real_name && String(u.real_name).toLowerCase().indexOf(kw) > -1);
      });
    },
    // member 配置行的 computed 代理（peers[0] 的 class / base 字段）
    meshPeerClass: {
      get: function() { var p = this.meshForm.peers[0]; return p ? p.class : ''; },
      set: function(v) { if (this.meshForm.peers[0]) this.meshForm.peers[0].class = v; }
    },
    meshPeerBase: {
      get: function() { var p = this.meshForm.peers[0]; return p ? p.base : ''; },
      set: function(v) { if (this.meshForm.peers[0]) this.meshForm.peers[0].base = v; }
    },
    availableClasses: function() {
      // 从用户列表中提取班级号
      var classMap = {};
      this.allUsersFetched.forEach(function(u) {
        if (u.user_id && u.user_id.length === 6) {
          var cc = u.user_id.substring(2, 4);
          if (cc !== '00') classMap[cc] = cc + '班';
        }
      });
      return Object.keys(classMap).sort().map(function(cc) {
        return { id: cc, name: classMap[cc] };
      });
    },
    currentUser: function() {
      return this.$store.state.auth.user || {};
    },
    pm2Process: function() {
      if (!this.pm2Status || !this.pm2Status.processes) return null;
      var list = this.pm2Status.processes;
      for (var i = 0; i < list.length; i++) {
        if (list[i].name === 'classintra-server') return list[i];
      }
      return list.length > 0 ? list[0] : null;
    },
    pm2MemPercent: function() {
      if (!this.pm2Process) return 0;
      var limit = 1024 * 1024 * 1024;
      if (this.pm2Process.memory_limit) {
        var ml = String(this.pm2Process.memory_limit);
        var m = ml.match(/(\d+)/);
        if (m) {
          var val = parseInt(m[1]);
          if (ml.indexOf('G') !== -1) limit = val * 1024 * 1024 * 1024;
          else if (ml.indexOf('M') !== -1) limit = val * 1024 * 1024;
          else if (ml.indexOf('K') !== -1) limit = val * 1024;
          else limit = val;
        }
      }
      return Math.round((this.pm2Process.memory / limit) * 100);
    },
    totalActivePermissions: function() {
      var total = 0;
      for (var i = 0; i < this.officers.length; i++) {
        var perms = this.officers[i].officer_permissions;
        if (Array.isArray(perms)) total += perms.length;
      }
      return total;
    },
    visibleTabs: function() {
      var self = this;
      if (self.isAdmin) {
        // 从班（member）班管仍保留学元 tab 入口 —— 里面只显示「组网学元配置」卡，
        // 是改回角色的自救通道；学元管理区块本身由后端封锁 + 前端隐藏（xyMeshLocked）
        return self.tabs;
      }
      return self.tabs.filter(function(tab) {
        if (tab.key === 'users') return self.$store.getters['auth/canManage']('manage_users');
        if (tab.key === 'permissions') return false;
        if (tab.key === 'announcements') return self.$store.getters['auth/canManage']('manage_announcements') || self.$store.getters['auth/canManage']('manage_broadcast');
        if (tab.key === 'broadcast') return self.$store.getters['auth/canManage']('manage_broadcast');
        if (tab.key === 'big_text') return self.$store.getters['auth/canManage']('manage_big_text');
        if (tab.key === 'server') return self.$store.getters['auth/canManage']('view_logs');
        if (tab.key === 'relay') return false;
        if (tab.key === 'resources') return self.$store.getters['auth/canManage']('manage_resources');
        if (tab.key === 'weather') return self.isAdmin;
        if (tab.key === 'app_control') return self.isAdmin || self.$store.getters['auth/canManage']('manage_app_control');
        if (tab.key === 'logs') return self.$store.getters['auth/canManage']('view_logs');
        return false;
      });
    },
    filteredTabs: function() {
      var q = (this.tabSearch || '').trim().toLowerCase();
      if (!q) return this.visibleTabs;
      return this.visibleTabs.filter(function(t) { return (t.label || '').toLowerCase().indexOf(q) !== -1; });
    },
    // ===== 大字广播 =====
    canSendBigText: function() {
      var f = this.bigTextForm;
      if (!f.content || !f.content.trim()) return false;
      if (f.targetType === 'users' && f.targetIds.length === 0) return false;
      return true;
    },
    filteredBigTextUsers: function() {
      var self = this;
      var pool = self.allUsersFetched.length > 0 ? self.allUsersFetched : self.users;
      var kw = String(self.bigTextUserSearch || '').toLowerCase().trim();
      if (!kw) return pool;
      return pool.filter(function(u) {
        return (u.user_id && String(u.user_id).toLowerCase().indexOf(kw) > -1) ||
               (u.net_name && String(u.net_name).toLowerCase().indexOf(kw) > -1) ||
               (u.real_name && String(u.real_name).toLowerCase().indexOf(kw) > -1);
      });
    },
    // 内容按换行切成「条」：轮播的每一帧、走马灯的拼接源，与设备端 BigTextStage 同规则
    bigTextLines: function() {
      var raw = String(this.bigTextForm.content || '');
      var parts = raw.split(/\r?\n/);
      var out = [];
      for (var i = 0; i < parts.length; i++) {
        var s = parts[i].replace(/^\s+|\s+$/g, '');
        if (s) out.push(s);
      }
      return out.length ? out : [raw];
    },

    /**
     * 预览配置 —— 字段名必须和下发 payload 一致，直接喂给 BigTextStage。
     * 这样预览走的就是设备端同一套渲染逻辑（轮播/走马灯/特效/副内容/署名全都有）。
     */
    bigTextPreviewConfig: function() {
      var f = this.bigTextForm;
      var me = this.currentUser || {};
      return {
        content: f.content,
        sub_content: f.subContent,
        show_sender: !!f.showSender,
        // 设备端署名取发送人在库里的 net_name，预览用当前登录管理员的同名展示
        sender_name: me.net_name || me.real_name || me.user_id || '发送人',
        display_mode: f.displayMode,
        switch_interval: f.switchInterval,
        scroll_speed: f.scrollSpeed,
        scroll_direction: f.scrollDirection,
        lock_seconds: f.lockSeconds,
        effect: f.effect,
        bg_color: f.bgColor,
        bg_gradient: { from: f.gradientFrom, to: f.gradientTo, angle: 135 },
        font_color: f.fontColor,
        text_gradient: { from: f.gradientFrom, to: f.gradientTo, angle: 90 },
        font_family_css: BIG_TEXT_FONT_CSS[f.fontFamily] || '',
        font_size: f.fontSize,
        font_weight: f.fontWeight,
        text_align: f.textAlign
      };
    },

    bigTextTargetLabel: function() {
      var f = this.bigTextForm;
      if (f.targetType === 'class') return '全班';
      return '指定 ' + f.targetIds.length + ' 人';
    },

    // 「全班」到底是哪个班：学号形如 YYCCxx，第 3-4 位是班级
    bigTextScopeLabel: function() {
      var me = this.currentUser || {};
      var uid = String(me.user_id || '');
      if (/^\d{6,}$/.test(uid)) {
        var cls = uid.substring(2, 4);
        if (/^\d{2}$/.test(cls)) return cls + ' 班';
      }
      return '';
    },

    bigTextModeLabel: function() {
      var f = this.bigTextForm;
      var n = this.bigTextLines.length;
      if (f.displayMode === 'carousel') {
        // 设备端单行会退化成静态，这里如实说，别让管理员以为在轮播
        if (n <= 1) return '静态（只有 1 行，轮播无意义）';
        return '多行轮播（每 ' + f.switchInterval + ' 秒一条，共 ' + n + ' 条）';
      }
      if (f.displayMode === 'scroll') return '横向走马灯（' + f.scrollSpeed + ' px/s）';
      return '静态整段';
    },

    /**
     * 禁止关闭时长的确认文案。
     * 锁全程必须说得直白 —— 班管如果不知道学生点不掉，就会误以为功能坏了。
     */
    bigTextLockLabel: function() {
      var s = parseInt(this.bigTextForm.lockSeconds, 10);
      if (isNaN(s)) s = 5;
      s = Math.max(0, s);
      var d = parseInt(this.bigTextForm.duration, 10) || 0;
      if (s <= 0) return '学生可随时轻触关闭';
      if (d > 0 && s >= d) return '全程无法关闭（到点自动收起）';
      return '前 ' + s + ' 秒无法关闭';
    },

    /**
     * 轮播「时长不够看完」检测：duration < 条数 × 间隔时，后面的条学生根本看不到。
     * 返回 { need, shown, total } 供警告文案与「一键补时长」使用；不缺口返回 null。
     */
    bigTextCarouselGap: function() {
      var f = this.bigTextForm;
      if (f.displayMode !== 'carousel') return null;
      var total = this.bigTextLines.length;
      if (total <= 1) return null;
      var interval = Math.max(2, parseInt(f.switchInterval, 10) || 5);
      var need = total * interval;
      var duration = parseInt(f.duration, 10) || 0;
      if (duration >= need) return null;
      return { need: need, shown: Math.max(1, Math.floor(duration / interval)), total: total };
    },

    /**
     * 走马灯「显示时长不够滚完一轮」检测。
     *
     * 大字驻留 10s 而滚完一轮要 50s 时，学生只看得到开头一小段 —— 这种哑火
     * 在编辑页完全看不出来，管理端却是最该知道的地方，所以在这里量化出来。
     *
     * 距离与秒数都取自舞台上报的实测值（不在这里重算），保证和设备上一致。
     * speedOk=false 表示即使拉到最快 200px/s 也滚不完，只能加时长。
     */
    bigTextScrollGap: function() {
      var f = this.bigTextForm;
      if (f.displayMode !== 'scroll') return null;
      var seconds = this.bigTextScrollSeconds || 0;
      if (seconds <= 0) return null;              // 压根不滚，交给另一条提示说明
      var duration = parseInt(f.duration, 10) || 0;
      if (duration >= seconds) return null;
      var distance = this.bigTextScrollDistance || 0;
      var speed = distance > 0 ? Math.ceil(distance / Math.max(1, duration)) : 0;
      return {
        need: seconds,
        speed: Math.max(20, Math.min(200, speed)),
        speedOk: speed > 0 && speed >= 20 && speed <= 200
      };
    },

    // 封禁到期时间（分钟 → 本地时间字符串），时长=0 表示永久不返回
    banFormExpireLabel: function() {
      var d = parseInt(this.banForm.duration, 10) || 0;
      if (d <= 0) return '';
      var t = new Date(Date.now() + d * 60000);
      var pad = function(x) { return (x < 10 ? '0' : '') + x; };
      return (t.getMonth() + 1) + '月' + t.getDate() + '日 ' + pad(t.getHours()) + ':' + pad(t.getMinutes());
    },
    batchBanExpireLabel: function() {
      var d = parseInt(this.batchBanForm.duration, 10) || 0;
      if (d <= 0) return '';
      var t = new Date(Date.now() + d * 60000);
      var pad = function(x) { return (x < 10 ? '0' : '') + x; };
      return (t.getMonth() + 1) + '月' + t.getDate() + '日 ' + pad(t.getHours()) + ':' + pad(t.getMinutes());
    },
    filteredUsers: function() {
      var self = this;
      var list = self.allUsersFetched.length > 0 ? self.allUsersFetched : self.users;
      var result = list;

      // Apply search filter
      var search = self.userSearch.toLowerCase();
      if (search) {
        result = result.filter(function(u) {
          return (u.user_id && u.user_id.toLowerCase().indexOf(search) > -1) ||
                 (u.net_name && u.net_name.toLowerCase().indexOf(search) > -1) ||
                 (u.real_name && u.real_name.toLowerCase().indexOf(search) > -1);
        });
      }

      // Apply role filter
      if (self.userRoleFilter) {
        result = result.filter(function(u) {
          if (self.userRoleFilter === 'admin') return u.is_admin;
          if (self.userRoleFilter === 'officer') return u.role === 'officer' && !u.is_admin;
          if (self.userRoleFilter === 'user') return !u.is_admin && u.role !== 'officer';
          return true;
        });
      }

      // Apply status filter
      if (self.userStatusFilter) {
        result = result.filter(function(u) {
          return u.status === self.userStatusFilter;
        });
      }

      return result;
    },
    displayedUsers: function() {
      return this.filteredUsers.slice(0, this.userDisplayCount);
    },
    isAllSelected: function() {
      var self = this;
      if (self.filteredUsers.length === 0) return false;
      return self.selectedUsers.length === self.filteredUsers.length;
    },
    resourceBreadcrumbs: function() {
      var parts = this.resourcePath.split('/').filter(function(p) { return p; });
      var crumbs = [{ name: '根目录', path: '/' }];
      var path = '';
      for (var i = 0; i < parts.length; i++) {
        path += '/' + parts[i];
        crumbs.push({ name: parts[i], path: path });
      }
      return crumbs;
    },
    filteredResourceItems: function() {
      var self = this;
      var items = self.resourceItems.slice();

      // Type filter
      if (self.resourceTypeFilter) {
        items = items.filter(function(item) {
          if (item.is_dir) return false;
          return item.fileType === self.resourceTypeFilter;
        });
      }

      // Sort
      items.sort(function(a, b) {
        switch (self.resourceSortBy) {
          case 'name_asc':
            return (a.name || '').localeCompare(b.name || '');
          case 'name_desc':
            return (b.name || '').localeCompare(a.name || '');
          case 'size_desc':
            return (b.size || 0) - (a.size || 0);
          case 'size_asc':
            return (a.size || 0) - (b.size || 0);
          case 'date_desc':
            return new Date(b.modified || 0) - new Date(a.modified || 0);
          case 'date_asc':
            return new Date(a.modified || 0) - new Date(b.modified || 0);
          default:
            return 0;
        }
      });

      return items;
    },
    totalResourceSize: function() {
      var total = 0;
      for (var i = 0; i < this.resourceItems.length; i++) {
        var item = this.resourceItems[i];
        if (!item.is_dir && item.size) {
          total += item.size;
        }
      }
      return this.formatSize(total);
    },
    mergedAdminLogs: function() {
      var logs = this.adminLogs;
      if (!logs || logs.length === 0) return [];
      var result = [];
      var i = 0;
      while (i < logs.length) {
        var current = logs[i];
        var merged = {
          id: current.id,
          action: current.action,
          admin_id: current.admin_id,
          target: current.target || '',
          detail: current.detail || '',
          created_at: current.created_at,
          earliestTime: current.created_at,
          latestTime: current.created_at,
          count: 1,
          merged: false,
          targets: current.target ? [current.target] : [],
          details: current.detail ? [current.detail] : []
        };
        var j = i + 1;
        while (j < logs.length && logs[j].action === current.action && logs[j].admin_id === current.admin_id) {
          var next = logs[j];
          merged.count++;
          merged.merged = true;
          merged.latestTime = next.created_at;
          if (next.target && merged.targets.indexOf(next.target) === -1) {
            merged.targets.push(next.target);
          }
          if (next.detail && merged.details.indexOf(next.detail) === -1) {
            merged.details.push(next.detail);
          }
          j++;
        }
        if (merged.count > 1) {
          merged.target = merged.targets.join(', ');
          merged.detail = merged.details.join(', ');
        }
        result.push(merged);
        i = j;
      }
      return result;
    },
    // 受众选人的过滤结果必须放 computed：放 methods 时模板读到的是函数对象，
    // `filteredAudienceUsers.length` = 函数形参个数 0，列表永远不渲染。
    filteredAudienceUsers: function() {
      var self = this;
      var q = (self.audienceSearch || '').trim().toLowerCase();
      var cls = self.audienceClassFilter || 'all';
      // 姓名/网名/真实姓名/学号都能搜（老师记的是真名，同学互称网名）
      return self.audienceUsers.filter(function(u) {
        if (cls !== 'all' && u.class_id !== cls) return false;
        if (!q) return true;
        return (u.name || '').toLowerCase().indexOf(q) !== -1 ||
          (u.real_name || '').toLowerCase().indexOf(q) !== -1 ||
          String(u.user_id).indexOf(q) !== -1;
      });
    }
  },
  watch: {
    activeTab: function(newVal, oldVal) {
      this.loadTabData(newVal);
      if (newVal === 'relay') {
        this.loadRelayStatus();
        this.startRelayRefreshTimer();
      } else {
        this.stopRelayRefreshTimer();
      }
      // 大字面板是 v-if 渲染的，切过来的当下才拿得到预览框，需要重新测量
      if (newVal === 'big_text') {
        this.measureBigTextPreview();
      }
    }
  },
  mounted: function() {
    this.loadServerStats();
    // 组网角色先于 tab 数据加载：从班班管进来时要把误选中的学元 tab 切走
    this.loadXyMeshInfo();
    if (!this.activeTab && this.visibleTabs.length > 0) {
      this.activeTab = this.visibleTabs[0].key;
    }
    if (this.activeTab) {
      this.loadTabData(this.activeTab);
    }
    this.startMonitorTimer();
    this.startPM2Timer();
    // 预览框宽度随窗口变化，重新测量才能保持与设备等比
    this._onResizeBigText = this.measureBigTextPreview;
    window.addEventListener('resize', this._onResizeBigText);
    this.measureBigTextPreview();
  },
  beforeDestroy: function() {
    if (this.monitorTimer) {
      clearInterval(this.monitorTimer);
    }
    if (this.pm2Timer) {
      clearInterval(this.pm2Timer);
    }
    this.stopRelayRefreshTimer();
    if (this.userSearchTimer) {
      clearTimeout(this.userSearchTimer);
    }
    if (this.resourceSearchTimer) {
      clearTimeout(this.resourceSearchTimer);
    }
    if (this.communitySearchTimer) {
      clearTimeout(this.communitySearchTimer);
    }
    if (this._onResizeBigText) {
      window.removeEventListener('resize', this._onResizeBigText);
      this._onResizeBigText = null;
    }
    if (this._previewRO) {
      this._previewRO.disconnect();
      this._previewRO = null;
    }
  },
  methods: {
    // ======== Tab Management ========
    switchTab: function(tabKey) {
      this.activeTab = tabKey;
    },
    refreshCurrentTab: function() {
      if (!this.activeTab) return;
      this.loadTabData(this.activeTab);
      this.loadServerStats();
    },
    loadTabData: function(tabKey) {
      // 权限管理标签页每次切换都重新加载，确保权限数据最新
      if (tabKey !== 'permissions' && this.loadedTabs[tabKey]) return;
      this.loadedTabs[tabKey] = true;

      switch (tabKey) {
        case 'users':
          this.loadUsers();
          break;
        case 'xueyuan':
          this.loadXueyuan();
          break;
        case 'permissions':
          this.loadOfficers();
          break;
        case 'announcements':
          this.loadAdminAnnouncements();
          break;
        case 'broadcast':
          break;
        case 'big_text':
          this.loadBigTextHistory();
          this.loadBigTextPresets();
          // 指定成员模式需要完整名单，按需拉取一次
          if (this.allUsersFetched.length === 0) this.loadUsers();
          break;
        case 'server':
          this.loadServerStats();
          break;
        case 'relay':
          this.loadRelayStatus();
          break;
        case 'resources':
          this.loadResources();
          break;
        case 'weather':
          this.loadWeatherSchedules();
          break;
        case 'app_control':
          this.loadAppControl();
          break;
        case 'logs':
          this.loadAdminLogs();
          break;
      }
    },

    // ======== 学元管理 ========
    // 唯一单位链（server/src/ledger/units.js）：1 元 = yuan_rate 学元 × 100 账本单位。
    // 旧代码把「1 元 = 1000」当成单位换算，结果管理端金额显示放大 100 倍、
    // 上架标价缩小 100 倍。ledgerYuan / yuanToLedger 必须互逆且同源。
    unitsPerYuan: function() {
      var rate = (this.xySummary && Number(this.xySummary.yuan_rate)) || 1000;
      return rate * 100;
    },
    ledgerYuan: function(v) {
      var n = Number(v);
      if (!isFinite(n)) return '0.00';
      return (n / this.unitsPerYuan()).toFixed(2);
    },
    // 贷款/额度池在接口里已经是「学元」，这里只做千分位与两位小数。
    loanMoney: function(v) {
      var n = Number(v);
      if (!isFinite(n)) return '0.00';
      var s = n.toFixed(2);
      var parts = s.split('.');
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return parts.join('.');
    },
    ledgerPct: function(v) {
      if (v == null || !isFinite(Number(v))) return '—';
      return (Math.round(Number(v) * 1000) / 10).toFixed(1) + '%';
    },

    // ======== 小铺 ========
    orderStatusText: function(s) {
      var map = {
        created: '待支付', paid: '待发货', fulfilled: '待结算',
        done: '已完成', closed: '已关闭', refunding: '退款中',
        refunded: '已退款', disputed: '争议中'
      };
      return map[s] || s;
    },

    // 红线「拉不到 ≠ 没有」：失败时保留上一次结果并明确报错，
    // 绝不把网络错误渲染成「班里没有商品 / 没有订单」的空态。
    pickShopData: function(r) {
      if (!r || !r.data) return null;
      var d = r.data;
      if (d.code !== undefined && d.code !== 200) return null;
      if (d.data === undefined || d.data === null) return null;
      return d.data;
    },
    applyShopData: function(rs, label) {
      var a = this.pickShopData(rs[0]);
      var b = this.pickShopData(rs[1]);
      if (a) this.xyOrders = a;
      if (b) this.xyGoods = b;
      if (!a || !b) {
        this.$toast && this.$toast.error(label + '数据拉取失败，已保留上次结果，可点刷新重试');
      }
    },
    loadShopAdmin: function() {
      // 从班视角：小铺（交易体系）同样经 mesh 管理——商品/订单数据与操作
      // 都作用在对端账本上，形状与本地同构所以复用同一份展示模板
      if (this.xyView !== 'local') return this.loadShopPeer();
      var self = this;
      return Promise.all([
        api.get('/xy/orders', { params: { status: 'paid,fulfilled,disputed', limit: 30 } }).catch(function() { return null; }),
        api.get('/xy/goods', { params: { status: 'on_shelf', limit: 50 } }).catch(function() { return null; })
      ]).then(function(rs) { self.applyShopData(rs, '本班市集'); });
    },
    loadShopPeer: function() {
      var self = this;
      return Promise.all([
        self.meshCommand('orders_list', { status: 'paid,fulfilled,disputed', limit: 30 }).catch(function() { return null; }),
        self.meshCommand('goods_list', { status: 'on_shelf', limit: 50 }).catch(function() { return null; })
      ]).then(function(rs) { self.applyShopData(rs, '对班市集'); });
    },

    // 元 → 账本单位（学元分）。与 ledgerYuan 互逆，共用同一条单位链。
    yuanToLedger: function(v) {
      var n = Number(v);
      if (!isFinite(n) || n < 0) return NaN;
      return Math.round(n * this.unitsPerYuan());
    },

    createGoods: function() {
      var self = this;
      var g = self.newGoods;
      var price = self.yuanToLedger(g.price);
      var cost = self.yuanToLedger(g.cost || 0);
      if (!g.name || !isFinite(price) || price <= 0) {
        self.$toast && self.$toast.error('商品名和售价必填');
        return;
      }
      self.goodsBusy = true;
      var stock = String(g.stock || '').trim() === '' ? -1 : Math.max(0, Math.floor(Number(g.stock)));
      var req = self.xyView === 'local'
        ? api.post('/xy/goods', {
            name: g.name, price_cent: price, cost_cent: isFinite(cost) ? cost : 0,
            kind: g.kind, stock_qty: stock
          })
        : self.meshCommand('goods_create', {
            name: g.name, price_cent: price, cost_cent: isFinite(cost) ? cost : 0,
            kind: g.kind, stock_qty: stock
          });
      req.then(function() {
        self.$toast && self.$toast.success('已上架');
        self.newGoods = { name: '', price: '', cost: '', stock: '', kind: 'digital' };
        self.loadShopAdmin();
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '上架失败';
        self.$toast && self.$toast.error(msg);
      }).then(function() { self.goodsBusy = false; });
    },

    offShelf: function(g) {
      var self = this;
      var req = self.xyView === 'local'
        ? api.post('/xy/goods/' + g.id + '/status', { status: 'off_shelf' })
        : self.meshCommand('goods_status', { id: g.id, status: 'off_shelf' });
      req.then(function() {
        self.$toast && self.$toast.success('已下架');
        self.loadShopAdmin();
      }).catch(function() { self.$toast && self.$toast.error('下架失败'); });
    },

    // ======== 学元贷款 ========
    // 列表与健康度分开拉：贷款接口失败不能把整个学元页拖挂；
    // 失败时保留旧列表并显式标错误，绝不当成「没有未还贷款」。
    loadLoanAdmin: function() {
      var self = this;
      return api.get('/xy/admin/loans', { params: { status: 'active', limit: 50 } }).then(function(res) {
        var d = (res.data && res.data.data) || {};
        self.xyLoanList = d.list || [];
        self.xyLoanError = false;
        if (d.stats && self.xyLedger) self.xyLedger.loans = d.stats;
      }).catch(function() {
        self.xyLoanError = true;
      });
    },

    writeOffLoan: function(l) {
      var self = this;
      if (self.xyLoanBusy) return;
      var reason = window.prompt(
        '核销这笔 ' + l.principal + ' 学元贷款？\n未还本金将记为班级坏账，学生核销后 ' +
        ((self.xyLedger && self.xyLedger.loans && self.xyLedger.loans.write_off_cooldown_days) || 7) +
        ' 天内不能再次借款。\n核销原因（可留空）：', '');
      if (reason === null) return;
      self.xyLoanBusy = true;
      api.post('/xy/admin/loan/' + l.id + '/write-off', { reason: reason }).then(function() {
        self.$toast && self.$toast.success('已核销');
        self.loadLoanAdmin();
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '核销失败';
        self.$toast && self.$toast.error(msg);
      }).then(function() {
        self.xyLoanBusy = false;
      });
    },

    // ======== 信用档案与班管控制 ========
    openCredit: function(l) {
      var self = this;
      if (this.xyCredit.open && this.xyCredit.userId === l.user_id) {
        this.xyCredit.open = false;
        return;
      }
      this.xyCredit = { open: true, userId: l.user_id, loading: true, error: '', data: null };
      this.loadCredit(l.user_id);
    },

    loadCredit: function(userId) {
      var self = this;
      return api.get('/xy/admin/credit/' + userId).then(function(res) {
        if (self.xyCredit.userId !== userId) return;
        self.xyCredit.data = (res.data && res.data.data) || null;
        self.xyCredit.error = '';
      }).catch(function() {
        if (self.xyCredit.userId !== userId) return;
        self.xyCredit.error = '信用档案加载失败，请重试';
      }).then(function() {
        if (self.xyCredit.userId === userId) self.xyCredit.loading = false;
      });
    },

    creditPost: function(userId, path, body, msg) {
      var self = this;
      if (self.xyLoanBusy) return;
      self.xyLoanBusy = true;
      return api.post(path, body).then(function() {
        self.$toast && self.$toast.success(msg);
        self.loadLoanAdmin();
        if (self.xyCredit.open) self.loadCredit(userId);
      }).catch(function(err) {
        var m = (err.response && err.response.data && err.response.data.message) || '操作失败';
        self.$toast && self.$toast.error(m);
      }).then(function() {
        self.xyLoanBusy = false;
      });
    },

    adminExtend: function(l) {
      var days = window.prompt('延期天数（1–90 天）\n只把未还账单整体往后推，不改变已发生的逾期记录。', '7');
      if (days === null) return;
      this.creditPost(l.user_id, '/xy/admin/loan/' + l.id + '/extend',
        { days: Number(days), reason: '班管延期' }, '已延期');
    },

    adminLimit: function(userId) {
      var amount = window.prompt('专属额度（学元，0 = 恢复按规则计算）', '1000');
      if (amount === null) return;
      this.creditPost(userId, '/xy/admin/credit/' + userId + '/limit',
        { amount: Number(amount), reason: '班管调整限额' }, '已调整限额');
    },

    adminScore: function(userId) {
      var delta = window.prompt('调分幅度（-200 到 200）', '20');
      if (delta === null) return;
      var reason = window.prompt('调分原因', '班管调分');
      if (reason === null) return;
      this.creditPost(userId, '/xy/admin/credit/' + userId + '/score',
        { delta: Number(delta), reason: reason }, '已调整信用分');
    },

    adminBlacklist: function(userId) {
      var days = window.prompt('暂停借款天数（1–365）', '7');
      if (days === null) return;
      var reason = window.prompt('暂停原因', '班管暂停借款');
      if (reason === null) return;
      var until = new Date(Date.now() + Math.max(1, Number(days) || 7) * 86400000).toISOString();
      this.creditPost(userId, '/xy/admin/credit/' + userId + '/blacklist',
        { until: until, reason: reason }, '已暂停借款');
    },

    adminUnblacklist: function(userId) {
      this.creditPost(userId, '/xy/admin/credit/' + userId + '/blacklist',
        { until: null, reason: '班管解除' }, '已解除借款限制');
    },

    settleOrder: function(o) {
      var self = this;
      if (self.orderBusy) return;
      self.orderBusy = true;
      var rid = 'admin:settle:' + o.id + ':' + Date.now();
      var chain = Promise.resolve();
      // 结算要求「已履约」；还没标发货的，先补一步（虚拟商品没有物流，等于确认交付）
      if (o.status === 'paid') {
        chain = self.xyView === 'local'
          ? api.post('/xy/orders/' + o.id + '/fulfill', { ref: rid + ':fulfill' })
          : self.meshCommand('order_fulfill', { id: o.id, ref: rid + ':fulfill' });
      }
      chain.then(function() {
        return self.xyView === 'local'
          ? api.post('/xy/orders/' + o.id + '/settle', { ref: rid })
          : self.meshCommand('order_settle', { id: o.id, ref: rid });
      }).then(function() {
        self.$toast && self.$toast.success('已结算');
        self.loadShopAdmin();
        self.loadXueyuan();
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '结算失败';
        self.$toast && self.$toast.error(msg);
      }).then(function() { self.orderBusy = false; });
    },

    refundOrder: function(o) {
      var self = this;
      if (self.orderBusy) return;
      self.orderBusy = true;
      var req = self.xyView === 'local'
        ? api.post('/xy/orders/' + o.id + '/refund', {
            ref: 'admin:refund:' + o.id + ':' + Date.now(),
            reason: '班管退款'
          })
        : self.meshCommand('order_refund', {
            id: o.id,
            ref: 'admin:refund:' + o.id + ':' + Date.now(),
            reason: '组网班管退款'
          });
      req.then(function() {
        self.$toast && self.$toast.success('已退款，钱回到买家');
        self.loadShopAdmin();
        self.loadXueyuan();
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '退款失败';
        self.$toast && self.$toast.error(msg);
      }).then(function() { self.orderBusy = false; });
    },
    xyMoney: function(v) {
      var n = Number(v);
      if (!isFinite(n)) return '0.00';
      return n.toFixed(2);
    },
    healthLevelText: function(lv) {
      if (lv === 'risk') return '需要处理';
      if (lv === 'watch') return '需要关注';
      return '正常';
    },
    pct: function(v) {
      return Math.round((Number(v) || 0) * 100) + '%';
    },
    xyWithdrawStatus: function(s) {
      if (s === 'pending') return '待审批';
      if (s === 'paid') return '已提现';
      if (s === 'rejected') return '已驳回';
      if (s === 'cancelled') return '已撤销';
      return s || '-';
    },
    loadXueyuan: function() {
      var self = this;
      // 从班视角：全部数据经本班后端代理从对端拉取，本地接口一个都不碰
      if (self.xyView !== 'local') return self.loadXueyuanPeer();
      self.xyLoading = true;
      Promise.all([
        api.get('/xueyuan/admin/overview', { params: { recentLimit: 10 } }),
        api.get('/xueyuan/admin/withdrawals', { params: { limit: 30 } }),
        api.get('/xueyuan/admin/recharges', { params: { limit: 30 } }),
        // 健康度失败不能让整页挂掉：它是「建议」，不是「账本」
        api.get('/xueyuan/admin/health', { params: { days: 30 } }).catch(function() { return null; }),
        // 新账本健康度是独立只读视图，未建表 / 未就绪时静默缺席
        api.get('/xy/admin/health').catch(function() { return null; })
      ]).then(function(results) {
        var overview = (results[0].data && results[0].data.data) || {};
        var wd = (results[1].data && results[1].data.data) || {};
        var rc = (results[2].data && results[2].data.data) || {};
        var hl = results[3] && results[3].data && results[3].data.data;
        self.xySummary = overview.summary || null;
        self.xyAudit = overview.audit || null;
        self.xyPending = wd.pending || [];
        self.xyWithdrawals = wd.list || [];
        self.xyRecharges = rc.list || [];
        self.xyHealth = hl || null;
        var lg = results[4] && results[4].data && results[4].data.data;
        self.xyLedger = lg || null;
        self.loadLoanAdmin();
        self.loadShopAdmin();
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '学元数据加载失败';
        self.$toast && self.$toast.error(msg);
      }).then(function() {
        self.xyLoading = false;
      });
    },
    // 从班视角加载：响应形状与本地 admin 路由同构（服务端代理保证），
    // 所以复用同一批展示字段；小铺是本班本地业务，从班视角不加载。
    loadXueyuanPeer: function() {
      var self = this;
      self.xyLoading = true;
      Promise.all([
        self.meshCommand('overview', { recentLimit: 10 }),
        self.meshCommand('withdrawals', { limit: 30 }),
        self.meshCommand('recharges', { limit: 30 }),
        self.meshCommand('students', {}),
        self.meshCommand('health', { days: 30 }).catch(function() { return null; })
      ]).then(function(results) {
        function d(i) { return (results[i] && results[i].data && results[i].data.data) || {}; }
        self.xySummary = d(0).summary || null;
        self.xyAudit = d(0).audit || null;
        self.xyPending = d(1).pending || [];
        self.xyWithdrawals = d(1).list || [];
        self.xyRecharges = d(2).list || [];
        self.xyPeerStudents = d(3).list || [];
        self.xyHealth = d(4) || null;
        self.xyLedger = null;   // 账本不变量视图只描述本班账本，从班视角留空
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '从班学元数据加载失败';
        self.$toast && self.$toast.error(msg);
      }).then(function() {
        self.xyLoading = false;
      });
    },
    runXyAudit: function() {
      var self = this;
      var req = self.xyView === 'local'
        ? api.get('/xueyuan/admin/audit')
        : self.meshCommand('overview', {});
      req.then(function(res) {
        var d = (res.data && res.data.data) || {};
        self.xyAudit = d.audit || d;
        var issues = (self.xyAudit && self.xyAudit.issues) || [];
        self.$toast && self.$toast.success(d.ok === undefined || d.ok ? '对账通过，账本无异常' : ('发现 ' + issues.length + ' 项异常'));
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '对账失败';
        self.$toast && self.$toast.error(msg);
      });
    },
    // 撤回充值：不用 window.prompt / confirm（部分校园浏览器会静默拦截，
    // 表现为"点了没反应"），改成行内两个按钮，一次点击就能完成。
    // 不强制填原因：撤回本身已在流水里留痕（谁、何时、哪一笔），
    // 原因只是附加信息，不该成为阻断操作的门槛。
    startRevoke: function(r) {
      this.xyRevoke = { id: r.id, reason: '', busy: false };
    },
    cancelRevoke: function() {
      this.xyRevoke = { id: 0, reason: '', busy: false };
    },
    submitRevoke: function(r) {
      var self = this;
      if (self.xyRevoke.busy) return;
      self.xyRevoke.busy = true;
      var req = self.xyView === 'local'
        ? api.post('/xueyuan/admin/recharge/' + r.id + '/revoke', { reason: self.xyRevoke.reason })
        : self.meshCommand('recharge_revoke', { rechargeId: r.id, reason: self.xyRevoke.reason });
      req.then(function(res) {
        var d = (res.data && res.data.data) || {};
        self.$toast && self.$toast.success(d.duplicate ? '这笔充值此前已撤回' : '已撤回，学元已冲销');
        self.xyRevoke = { id: 0, reason: '', busy: false };
        self.loadXueyuan();
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '撤回失败';
        self.$toast && self.$toast.error(msg);
        self.xyRevoke.busy = false;
      });
    },
    submitXyRefund: function() {
      var self = this;
      if (self.xyRefund.busy) return;
      var uid = String(self.xyRefund.userId || '').trim();
      if (!uid) return self.$toast && self.$toast.error('请填写学号');
      var from = String(self.xyRefund.from || '').trim();
      if (!from) return self.$toast && self.$toast.error('请填写退款方学号（谁收的钱谁退）');
      if (from === uid) return self.$toast && self.$toast.error('退款方不能是收款人自己');
      var yuan = Number(self.xyRefund.yuan);
      if (!(yuan > 0)) return self.$toast && self.$toast.error('退款金额必须大于 0');
      if (!String(self.xyRefund.reason || '').trim()) {
        return self.$toast && self.$toast.error('请填写退款原因');
      }
      var poolText = self.xyRefund.pool === 'grant' ? '赠送学元' : '充值学元';
      self.$modal.confirm({
        title: '确认退款',
        message: '将从 ' + from + ' 的余额扣出 ¥' + self.xyMoney(yuan) + '（' + poolText +
          '），退给 ' + uid + '。确认现金已经当面交付、对方账上确实有这笔钱。',
        confirmText: '确认退款',
        cancelText: '取消'
      }).then(function(ok) {
        if (!ok) return;
        self.xyRefund.busy = true;
        var req = self.xyView === 'local'
          ? api.post('/xueyuan/admin/refund', {
              userId: uid,
              from: from,
              yuan: yuan,
              pool: self.xyRefund.pool,
              reason: self.xyRefund.reason
            })
          : self.meshCommand('refund', {
              userId: uid,
              from: from,
              yuan: yuan,
              pool: self.xyRefund.pool,
              reason: self.xyRefund.reason
            });
        req.then(function(res) {
          var msg = (res.data && res.data.message) || '退款成功';
          self.$toast && self.$toast.success(msg);
          self.xyRefund = { userId: '', from: '', yuan: '', pool: 'cash', reason: '', busy: false };
          self.loadXueyuan();
        }).catch(function(err) {
          var m = (err.response && err.response.data && err.response.data.message) || '退款失败';
          self.$toast && self.$toast.error(m);
          self.xyRefund.busy = false;
        });
      }).catch(function() {});
    },
    submitXyRecharge: function() {
      var self = this;
      if (self.xyRecharge.busy) return;
      // 选人的与手输的合并去重：选人为主，手输兜底（老习惯不改也能用）
      var picked = (self.xyRecharge.selected || []).slice();
      var manual = String(self.xyRecharge.userInput || '').split(/[\s,，;；]+/).filter(function(s) { return !!s; });
      var ids = picked.concat(manual).filter(function(v, i, a) { return a.indexOf(v) === i; });
      if (!ids.length) return self.$toast && self.$toast.error('请先选择学员，或手输要充值的用户ID');
      var yuan = Number(self.xyRecharge.yuan);
      if (!(yuan > 0)) return self.$toast && self.$toast.error('每人金额必须大于 0 元');
      self.xyRecharge.busy = true;
      // 本班直连本地路由；从班视角走 mesh 代理（服务端注入操作者并签名转发，
      // 响应形状与本地一致：{ done, skipped, request_id }）
      var req = self.xyView === 'local'
        ? api.post('/xueyuan/admin/recharge', {
            userIds: ids,
            yuan: yuan,
            memo: self.xyRecharge.memo,
            requestId: 'rc' + Date.now() + '-' + Math.floor(Math.random() * 100000)
          })
        : self.meshCommand('recharge', {
            userIds: ids,
            yuan: yuan,
            memo: self.xyRecharge.memo,
            requestId: 'rc' + Date.now() + '-' + Math.floor(Math.random() * 100000)
          });
      req.then(function(res) {
        var body = res.data || {};
        var d = body.data || {};
        if (body.code !== 200) throw { message: body.message };
        var skipped = d.skipped || [];
        self.$toast && self.$toast.success(body.message || '充值完成');
        if (skipped.length) {
          self.$toast && self.$toast.error('跳过：' + skipped.map(function(s) { return s.user_id + '(' + s.reason + ')'; }).join('，'));
        }
        self.xyRecharge.userInput = '';
        self.xyRecharge.yuan = '';
        self.xyRecharge.memo = '';
        self.xyRecharge.selected = [];
        self.loadXueyuan();
      }).catch(function(err) {
        var msg = (err && err.message) || (err.response && err.response.data && err.response.data.message) || '充值失败';
        self.$toast && self.$toast.error(msg);
      }).then(function() {
        self.xyRecharge.busy = false;
      });
    },
    reviewXyWithdraw: function(w, approve) {
      var self = this;
      if (self.xyReviewBusyId) return;
      if (!approve && !window.confirm('驳回后学元会退回同学可用余额，确定驳回？')) return;
      if (approve && !window.confirm('确认已经当面把现金交给 ' + w.user_id + '？通过后将扣除其冻结学元。')) return;
      self.xyReviewBusyId = w.id;
      var req = self.xyView === 'local'
        ? api.post('/xueyuan/admin/withdrawals/' + w.id + '/review', { approve: approve })
        : self.meshCommand('withdraw_review', { id: w.id, approve: approve });
      req.then(function(res) {
        var body = res.data || {};
        if (body.code !== 200) throw { message: body.message };
        self.$toast && self.$toast.success(body.message || '已处理');
        self.loadXueyuan();
      }).catch(function(err) {
        var msg = (err && err.message) || (err.response && err.response.data && err.response.data.message) || '审批失败';
        self.$toast && self.$toast.error(msg);
      }).then(function() {
        self.xyReviewBusyId = null;
      });
    },

    // ======== 组网学元（xy-mesh） ========
    // 读本实例的组网角色（/api/xueyuan/config 顺带透出，登录即可读）
    loadXyMeshInfo: function() {
      var self = this;
      api.get('/xueyuan/config').then(function(res) {
        var mesh = ((res.data && res.data.data) || {}).mesh || {};
        self.xyMeshInfo = { role: mesh.role || '', peers: [], loaded: true };
        if (mesh.role === 'member' && self.activeTab === 'xueyuan' && !self.isSystemAdmin) {
          // 从班班管：学元管理区块已锁，但留在 tab 里看组网配置卡（自救通道）
          self.$toast && self.$toast.info && self.$toast.info('本班学元管理已移交组网主班，可在下方修改组网配置');
        }
        if (self.isAdmin) self.loadMeshConfig();
      }).catch(function() {
        self.xyMeshInfo = { role: '', peers: [], loaded: true };
      });
    },
    switchXyView: function(v) {
      if (this.xyView === v) return;
      this.xyView = v;
      this.loadXueyuan();
    },
    // 主班 → 从班的统一出口：服务端注入操作者后 HMAC 签名转发
    meshCommand: function(command, payload) {
      return api.post('/xueyuan/admin/mesh/command', { peerClass: this.xyView, command: command, payload: payload });
    },
    pickPeerStudent: function(uid) {
      var cur = String(this.xyRecharge.userInput || '').trim();
      this.xyRecharge.userInput = cur ? (cur + ',' + uid) : uid;
    },
    // ======== 充值选人 ========
    // 本班与用户管理同源（/admin/users）；从班视角直接复用 mesh 已拉的学员列表，
    // 不再单独发请求。停用账号不可选（服务端也会拒，双保险）。
    openXyPicker: function() {
      var self = this;
      self.xyPicker.open = true;
      if (self.xyViewPeer) {
        if (self.xyPeerStudents.length) {
          // 从班视角：复用 mesh 已拉的学员列表，零请求
          self.xyPicker.list = self.xyPeerStudents;
        } else {
          // 刚切完视角、列表还在路上：主动拉一次，别让弹层空着让人误会「没有学员」
          self.xyPicker.loading = true;
          self.meshCommand('students', {}).then(function(res) {
            var d = (res && res.data && res.data.data) || {};
            self.xyPeerStudents = d.list || [];
            self.xyPicker.list = self.xyPeerStudents;
          }).catch(function(err) {
            var msg = (err.response && err.response.data && err.response.data.message) || '从班学员列表加载失败';
            self.$toast && self.$toast.error(msg);
          }).then(function() {
            self.xyPicker.loading = false;
          });
        }
        return;
      }
      if (self.xyPicker.list.length) return;
      self.xyPicker.loading = true;
      api.get('/admin/users', { params: { limit: 9999 } }).then(function(res) {
        var data = (res.data && res.data.data) || {};
        var users = data.users || (Array.isArray(data) ? data : []);
        self.xyPicker.list = users;
      }).catch(function() {
        self.$toast && self.$toast.error('学员列表加载失败，请刷新重试');
      }).then(function() {
        self.xyPicker.loading = false;
      });
    },
    closeXyPicker: function() {
      this.xyPicker.open = false;
      this.xyPicker.search = '';
    },
    toggleXyPick: function(u) {
      if (!u || u.status === 'disabled') return;
      var i = this.xyRecharge.selected.indexOf(u.user_id);
      if (i > -1) {
        this.xyRecharge.selected.splice(i, 1);
      } else if (this.xyRecharge.selected.length >= 50) {
        this.$toast && this.$toast.error('一次最多为 50 人充值');
      } else {
        this.xyRecharge.selected.push(u.user_id);
      }
    },
    removeXyPick: function(id) {
      var i = this.xyRecharge.selected.indexOf(id);
      if (i > -1) this.xyRecharge.selected.splice(i, 1);
    },
    // 组网配置（系统管理员）：读取当前库里的配置到表单
    loadMeshConfig: function() {
      var self = this;
      api.get('/xueyuan/admin/mesh-config').then(function(res) {
        var d = (res.data && res.data.data) || {};
        self.meshForm.role = d.role || '';
        self.meshForm.secretReady = !!d.secret_ready;
        self.meshForm.peers = (d.peers || []).map(function(p) {
          return { class: p.class, base: p.base, _msg: '', _ok: null };
        });
        if (self.meshForm.role === 'member' && !self.meshForm.peers.length) {
          self.meshForm.peers = [{ class: '', base: '', _msg: '', _ok: null }];
        }
        self.meshConfigError = '';
        self.loadMeshLog();
      }).catch(function(err) {
        self.meshConfigError = (err && err.message) || '配置加载失败';
        self.$toast && self.$toast.error('组网配置加载失败，请重试');
      });
    },
    // 组网命令审计（系统管理员）：命令名翻译成人话，方便对账排障
    loadMeshLog: function() {
      var self = this;
      api.get('/xueyuan/admin/mesh/log', { params: { limit: 20 } }).then(function(res) {
        self.meshLogs = ((res.data && res.data.data) || {}).list || [];
        self.meshLogError = '';
      }).catch(function(err) {
        // 拉不到 ≠ 没有：保留旧数据并显示错误态，绝不把「加载失败」伪装成「无记录」
        self.meshLogError = (err && err.message) || '审计日志加载失败';
      });
    },
    meshCommandLabel: function(cmd) {
      var map = {
        ping: '连通测试',
        students: '读取学员',
        overview: '读取概览',
        health: '读取健康度',
        recharges: '读取充值记录',
        withdrawals: '读取提现列表',
        recharge: '充值',
        recharge_revoke: '撤回充值',
        withdraw_review: '提现审批',
        grant: '教师发放',
        deduct: '教师扣减',
        refund: '退款'
      };
      return map[cmd] || cmd;
    },
    changeMeshRole: function() {
      if (this.meshForm.role === 'member' && !this.meshForm.peers.length) {
        this.meshForm.peers = [{ class: '', base: '', _msg: '', _ok: null }];
      }
    },
    saveMeshConfig: function() {
      var self = this;
      if (self.meshForm.busy) return;
      var peers;
      if (self.meshForm.role === 'member') {
        var p0 = self.meshForm.peers[0] || {};
        peers = [{ class: p0.class || '', base: p0.base || '' }];
      } else if (self.meshForm.role === 'master') {
        peers = self.meshForm.peers.map(function(p) { return { class: p.class, base: p.base }; });
      } else {
        peers = [];
      }
      self.meshForm.busy = true;
      api.post('/xueyuan/admin/mesh-config', { role: self.meshForm.role, peers: peers }).then(function(res) {
        var d = (res.data && res.data.data) || {};
        self.meshForm.peers = (d.peers || []).map(function(p) {
          return { class: p.class, base: p.base, _msg: '', _ok: null };
        });
        self.$toast && self.$toast.success((res.data && res.data.message) || '组网配置已保存');
        self.loadXyMeshInfo();
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '保存失败';
        self.$toast && self.$toast.error(msg);
      }).then(function() {
        self.meshForm.busy = false;
      });
    },
    testMeshPeer: function(p) {
      if (!p || !p.base) return;
      var self = this;
      p._msg = '测试中…';
      p._ok = null;
      api.post('/xueyuan/admin/mesh-config/test', { base: p.base }).then(function() {
        p._ok = true;
        p._msg = '连通，签名校验通过';
      }).catch(function(err) {
        p._ok = false;
        p._msg = (err.response && err.response.data && err.response.data.message) || '对端不可达';
      });
    },

    // ======== Debounce Helper ========
    debounce: function(fn, delay) {
      var timer = null;
      return function() {
        var context = this;
        var args = arguments;
        if (timer) clearTimeout(timer);
        timer = setTimeout(function() {
          fn.apply(context, args);
        }, delay);
      };
    },

    // ======== Users ========
    loadUsers: function() {
      var self = this;
      // 静默刷新：已有数据时不切 loading（v-if 切换会销毁重建整个表格，
      // admin-content 的 scrollTop 归零 —— 用户滚动到一半被刷新就「弹回顶部/滑不动」）
      var keepScroll = !!(self.users && self.users.length > 0);
      if (!keepScroll) self.usersLoading = true;
      var contentEl = self.$el && self.$el.querySelector ? self.$el.querySelector('.admin-content') : null;
      var savedTop = keepScroll && contentEl ? contentEl.scrollTop : 0;
      var params = { limit: 9999 };
      if (self.userClassFilter) params.class = self.userClassFilter;
      api.get('/admin/users', { params: params }).then(function(response) {
        var data = response.data.data || {};
        var users = data.users || (Array.isArray(data) ? data : []);
        var total = data.total || users.length;
        self.users = users;
        self.allUsersFetched = users;
        self.usersTotal = total;
        self.selectedUsers = [];
        self.userDisplayCount = self.userPageSize;
        self.usersLoading = false;
        // 静默刷新后原位恢复滚动（DOM 以 user_id 为 key 复用，仅需补偿高度变化）
        if (keepScroll && contentEl) {
          self.$nextTick(function() {
            if (contentEl) contentEl.scrollTop = Math.min(savedTop, Math.max(0, contentEl.scrollHeight - contentEl.clientHeight));
          });
        }
      }).catch(function(err) {
        console.error('加载用户列表失败:', err);
        self.$store.commit('toast/SHOW_TOAST', { message: '加载用户列表失败', type: 'error' });
      }).finally(function() {
        self.usersLoading = false;
      });
    },
    onUserSearchInput: function() {
      var self = this;
      if (self.userSearchTimer) clearTimeout(self.userSearchTimer);
      self.userSearchTimer = setTimeout(function() {
        // Reset display count when search changes
        self.userDisplayCount = self.userPageSize;
      }, 300);
    },
    applyUserFilters: function() {
      this.userDisplayCount = this.userPageSize;
    },
    toggleSelectAll: function() {
      if (this.isAllSelected) {
        this.selectedUsers = [];
      } else {
        var ids = [];
        for (var i = 0; i < this.filteredUsers.length; i++) {
          ids.push(this.filteredUsers[i].user_id);
        }
        this.selectedUsers = ids;
      }
    },
    copySelectedUserInfo: function() {
      var self = this;
      if (self.selectedUsers.length === 0) {
        self.$store.commit('toast/SHOW_TOAST', { message: '请先选择用户', type: 'warning' });
        return;
      }
      // 从列表中查找已选用户的数据
      var selectedSet = {};
      for (var i = 0; i < self.selectedUsers.length; i++) {
        selectedSet[self.selectedUsers[i]] = true;
      }
      var lines = [];
      for (var j = 0; j < self.filteredUsers.length; j++) {
        var u = self.filteredUsers[j];
        if (selectedSet[u.user_id]) {
          lines.push(u.user_id + '\t' + u.real_name + '\t' + u.net_name);
        }
      }
      if (lines.length === 0) {
        self.$store.commit('toast/SHOW_TOAST', { message: '未找到已选用户数据', type: 'error' });
        return;
      }
      var text = lines.join('\n');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '已复制 ' + lines.length + ' 条用户信息到剪贴板', type: 'success' });
        }).catch(function() {
          self.fallbackCopy(text, lines.length);
        });
      } else {
        self.fallbackCopy(text, lines.length);
      }
    },
    fallbackCopy: function(text, count) {
      var textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        this.$store.commit('toast/SHOW_TOAST', { message: '已复制 ' + count + ' 条用户信息到剪贴板', type: 'success' });
      } catch (e) {
        this.$store.commit('toast/SHOW_TOAST', { message: '复制失败，请重试', type: 'error' });
      }
      document.body.removeChild(textarea);
    },
    loadMoreUsers: function() {
      this.userDisplayCount += this.userPageSize;
    },
    toggleUser: function(user) {
      var self = this;
      if (user.status === 'disabled') {
        self.confirmDialog = {
          title: '启用用户',
          message: '确定要启用用户 "' + user.net_name + '" 吗？',
          onConfirm: function() {
            api.patch('/admin/users/' + user.id + '/status', { status: 'active' }).then(function() {
              user.status = 'active';
              user.ban_expires_at = null;
              user.ban_reason = null;
              self.$store.commit('toast/SHOW_TOAST', { message: '用户已启用', type: 'success' });
            }).catch(function(err) {
              console.error('启用用户失败:', err);
              self.$store.commit('toast/SHOW_TOAST', { message: '启用用户失败', type: 'error' });
            });
          }
        };
      } else {
        self.banForm = {
          userId: user.id,
          userName: user.net_name,
          duration: 0,
          reason: ''
        };
        self.showBanModal = true;
      }
    },
    confirmBan: function() {
      var self = this;
      api.patch('/admin/users/' + self.banForm.userId + '/status', {
        status: 'disabled',
        duration: self.banForm.duration,
        reason: self.banForm.reason.trim()
      }).then(function() {
        var user = self.users.find(function(u) { return u.id === self.banForm.userId; });
        if (user) {
          user.status = 'disabled';
          user.ban_reason = self.banForm.reason.trim();
        }
        var allUser = self.allUsersFetched.find(function(u) { return u.id === self.banForm.userId; });
        if (allUser) {
          allUser.status = 'disabled';
          allUser.ban_reason = self.banForm.reason.trim();
        }
        self.showBanModal = false;
        self.$store.commit('toast/SHOW_TOAST', { message: '用户已禁用', type: 'success' });
      }).catch(function(err) {
        console.error('禁用用户失败:', err);
        self.$store.commit('toast/SHOW_TOAST', { message: '禁用用户失败', type: 'error' });
      });
    },
    deleteUser: function(user) {
      var self = this;
      self.confirmDialog = {
        title: '删除用户',
        message: '确定删除用户 "' + user.net_name + '"？此操作不可撤销。',
        onConfirm: function() {
          api.delete('/admin/users/' + user.id).then(function() {
            var idx = self.users.findIndex(function(u) { return u.id === user.id; });
            if (idx > -1) self.users.splice(idx, 1);
            var allIdx = self.allUsersFetched.findIndex(function(u) { return u.id === user.id; });
            if (allIdx > -1) self.allUsersFetched.splice(allIdx, 1);
            // Remove from selection
            var selIdx = self.selectedUsers.indexOf(user.user_id);
            if (selIdx > -1) self.selectedUsers.splice(selIdx, 1);
            self.$store.commit('toast/SHOW_TOAST', { message: '用户已删除', type: 'success' });
          }).catch(function(err) {
            console.error('删除用户失败:', err);
            self.$store.commit('toast/SHOW_TOAST', { message: '删除用户失败', type: 'error' });
          });
        }
      };
    },
    batchDeleteUsers: function() {
      var self = this;
      var count = self.selectedUsers.length;
      self.confirmDialog = {
        title: '批量删除用户',
        message: '确定删除选中的 ' + count + ' 个用户？此操作不可撤销。',
        onConfirm: function() {
          var promises = [];
          for (var i = 0; i < self.selectedUsers.length; i++) {
            var userId = self.selectedUsers[i];
            var user = self.users.find(function(u) { return u.user_id === userId; });
            if (user && user.id) {
              promises.push(api.delete('/admin/users/' + user.id));
            }
          }
          Promise.all(promises).then(function() {
            self.$store.commit('toast/SHOW_TOAST', { message: '成功删除 ' + count + ' 个用户', type: 'success' });
            self.selectedUsers = [];
            self.loadUsers();
          }).catch(function(err) {
            console.error('批量删除失败:', err);
            self.$store.commit('toast/SHOW_TOAST', { message: '批量删除部分失败，请重试', type: 'error' });
          });
        }
      };
    },
    batchBanUsers: function() {
      var self = this;
      if (self.selectedUsers.length === 0) {
        self.$store.commit('toast/SHOW_TOAST', { message: '请先勾选要封禁的用户', type: 'warning' });
        return;
      }
      // 弹窗选时长与原因，和单个封禁同一套口径（原来直接永久封禁且原因写死）
      self.batchBanForm = { duration: 0, reason: '' };
      self.showBatchBanModal = true;
    },
    confirmBatchBan: function() {
      var self = this;
      if (self.batchBanSending) return;
      var duration = parseInt(self.batchBanForm.duration, 10) || 0;
      var reason = (self.batchBanForm.reason || '').trim() || '管理员批量封禁';
      var promises = [];
      for (var i = 0; i < self.selectedUsers.length; i++) {
        var userId = self.selectedUsers[i];
        var user = self.users.find(function(u) { return u.user_id === userId; });
        if (user && user.id && user.status !== 'disabled') {
          promises.push(api.patch('/admin/users/' + user.id + '/status', {
            status: 'disabled',
            reason: reason,
            duration: duration
          }));
        }
      }
      if (promises.length === 0) {
        self.$store.commit('toast/SHOW_TOAST', { message: '选中的用户均已被封禁', type: 'warning' });
        self.showBatchBanModal = false;
        return;
      }
      self.batchBanSending = true;
      Promise.all(promises).then(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '成功封禁 ' + promises.length + ' 个用户', type: 'success' });
        self.selectedUsers = [];
        self.showBatchBanModal = false;
        self.loadUsers();
      }).catch(function(err) {
        console.error('批量封禁失败:', err);
        self.$store.commit('toast/SHOW_TOAST', { message: '批量封禁部分失败，请重试', type: 'error' });
      }).then(function() {
        self.batchBanSending = false;
      });
    },
    batchUnbanUsers: function() {
      var self = this;
      var count = self.selectedUsers.length;
      self.confirmDialog = {
        title: '批量解禁用户',
        message: '确定解禁选中的 ' + count + ' 个用户？',
        onConfirm: function() {
          var promises = [];
          for (var i = 0; i < self.selectedUsers.length; i++) {
            var userId = self.selectedUsers[i];
            var user = self.users.find(function(u) { return u.user_id === userId; });
            if (user && user.id && user.status === 'disabled') {
              promises.push(api.patch('/admin/users/' + user.id + '/status', {
                status: 'active'
              }));
            }
          }
          if (promises.length === 0) {
            self.$store.commit('toast/SHOW_TOAST', { message: '选中的用户均未被封禁', type: 'warning' });
            return;
          }
          Promise.all(promises).then(function() {
            self.$store.commit('toast/SHOW_TOAST', { message: '成功解禁 ' + promises.length + ' 个用户', type: 'success' });
            self.selectedUsers = [];
            self.loadUsers();
          }).catch(function(err) {
            console.error('批量解禁失败:', err);
            self.$store.commit('toast/SHOW_TOAST', { message: '批量解禁部分失败，请重试', type: 'error' });
          });
        }
      };
    },
    toggleUserDetail: function(user) {
      if (this.expandedUserId === user.user_id) {
        this.expandedUserId = null;
        this.expandedUserDetail = null;
      } else {
        this.expandedUserId = user.user_id;
        this.expandedUserDetail = user;
      }
    },
    loadOfficers: function() {
      var self = this;
      api.get('/admin/officers').then(function(response) {
        self.officers = response.data.data || [];
      }).catch(function() {
        self.officers = [];
      });
      api.get('/admin/available-officers').then(function(response) {
        self.availableUsers = response.data.data || [];
      }).catch(function() {
        self.availableUsers = [];
      });
    },
    openAddOfficerModal: function() {
      this.addOfficerUserId = '';
      this.addOfficerPermissions = [];
      this.addOfficerTitle = '';
      this.showAddOfficerModal = true;
    },
    confirmAddOfficer: function() {
      var self = this;
      if (!self.addOfficerUserId) {
        self.$store.commit('toast/SHOW_TOAST', { message: '请选择用户', type: 'warning' });
        return;
      }
      api.post('/admin/officers', {
        user_id: self.addOfficerUserId,
        permissions: self.addOfficerPermissions,
        title: self.addOfficerTitle
      }).then(function() {
        self.showAddOfficerModal = false;
        self.$store.commit('toast/SHOW_TOAST', { message: '班干添加成功', type: 'success' });
        self.loadOfficers();
      }).catch(function(err) {
        var msg = '添加失败';
        if (err.response && err.response.data && err.response.data.message) msg = err.response.data.message;
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    removeOfficer: function(userOrId) {
      var self = this;
      var userId = typeof userOrId === 'string' ? userOrId : userOrId.user_id;
      var userObj = typeof userOrId === 'object' ? userOrId : null;
      var confirmFn = function() {
        api.delete('/admin/officers/' + userId).then(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '班干已移除', type: 'success' });
          self.loadOfficers();
          // 同步更新展开详情和用户列表中的状态
          if (self.expandedUserDetail && self.expandedUserDetail.user_id === userId) {
            self.$set(self.expandedUserDetail, 'role', 'user');
            self.$set(self.expandedUserDetail, 'officer_title', '');
            self.$set(self.expandedUserDetail, 'officer_permissions', '');
          }
          if (userObj) {
            userObj.role = 'user';
            userObj.officer_title = '';
            userObj.officer_permissions = '';
          }
          // 同步用户列表
          for (var i = 0; i < self.users.length; i++) {
            if (self.users[i].user_id === userId) {
              self.$set(self.users[i], 'role', 'user');
              self.$set(self.users[i], 'officer_title', '');
              break;
            }
          }
        }).catch(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '移除失败', type: 'error' });
        });
      };
      if (userObj) {
        // 从用户详情直接操作时不需要确认对话框
        confirmFn();
      } else {
        self.confirmDialog = {
          title: '移除班干',
          message: '确定移除该班干？其权限将被清除。',
          onConfirm: confirmFn
        };
      }
    },
    startEditPermissions: function(officer) {
      this.editingOfficerId = officer.user_id;
      this.editingPermissions = (officer.officer_permissions || []).slice();
      this.editingOfficerTitle = officer.officer_title || '';
    },
    savePermissions: function() {
      var self = this;
      api.patch('/admin/officers/' + self.editingOfficerId + '/permissions', {
        permissions: self.editingPermissions,
        title: self.editingOfficerTitle
      }).then(function() {
        self.editingOfficerId = null;
        self.editingOfficerTitle = '';
        self.$store.commit('toast/SHOW_TOAST', { message: '权限更新成功', type: 'success' });
        self.loadOfficers();
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '权限更新失败', type: 'error' });
      });
    },
    cancelEditPermissions: function() {
      this.editingOfficerId = null;
      this.editingPermissions = [];
      this.editingOfficerTitle = '';
    },
    // ── 活动页引用的状态与徽标 ──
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
    toggleNewQp: function(name) {
      var idx = this.newAnnQuickpages.indexOf(name);
      if (idx === -1) this.newAnnQuickpages.push(name);
      else this.newAnnQuickpages.splice(idx, 1);
    },
    toggleEditQp: function(name) {
      var idx = this.editAnnQuickpages.indexOf(name);
      if (idx === -1) this.editAnnQuickpages.push(name);
      else this.editAnnQuickpages.splice(idx, 1);
    },
    quickpageStatus: function(p) {
      if (!p) return '';
      var now = Date.now();
      if (p.end && new Date(p.end).getTime() < now) return '已结束';
      if (p.start && new Date(p.start).getTime() > now) return '未开始';
      if (!p.start && !p.end) return '长期';
      return '进行中';
    },
    quickpageByName: function(name) {
      for (var i = 0; i < this.quickpageOptions.length; i++) {
        if (this.quickpageOptions[i].name === name) return this.quickpageOptions[i];
      }
      return null;
    },
    quickpageLabel: function(item) {
      var names = this.annQpNames(item);
      if (!names.length) return '';
      var p = this.quickpageByName(names[0]);
      // 注册表里已删掉的页面：公告还在，入口实体没了
      if (!p) return '活动页缺失';
      var label = (p.title || p.name) + ' · ' + this.quickpageStatus(p);
      if (names.length > 1) label += ' 等' + names.length + '个';
      return label;
    },
    quickpageBadgeCls: function(item) {
      var names = this.annQpNames(item);
      var p = names.length ? this.quickpageByName(names[0]) : null;
      if (!p) return 'qp-badge-missing';
      return this.quickpageStatus(p) === '已结束' ? 'qp-badge-ended' : 'qp-badge-live';
    },
    typeLabel: function(item) {
      if (item.type === 'homework') return '作业';
      if (item.type === 'activity') return '活动';
      return '公告';
    },
    // 活动类（单发活动）：只需选至少一个页面，标题/正文都可空（服务端会兜底页面标题）
    canPublishAnn: function() {
      if (this.newAnnType === 'activity') return this.newAnnQuickpages.length > 0;
      return !!(this.newAnnTitle.trim() && this.newAnnContent.trim());
    },
    canSaveEditAnn: function() {
      if (this.editAnnType === 'activity') return this.editAnnQuickpages.length > 0;
      return !!(this.editAnnTitle.trim() && this.editAnnContent.trim());
    },
    // ── 受众选人（2026-11-24）──
    setNewAnnAudience: function(v) {
      this.newAnnAudience = v;
      if (v === 'users' && !this.audienceUsers.length) this.loadAudienceUsers();
    },
    setEditAnnAudience: function(v) {
      this.editAnnAudience = v;
      if (v === 'users' && !this.audienceUsers.length) this.loadAudienceUsers();
    },
    loadAudienceUsers: function() {
      var self = this;
      // 专用只读名单：含跨班（scope=all），只返回 user_id/姓名/班级，
      // 不再依赖 /admin/users 的管理分页（默认 20 条，且返回体是 { users, total }）。
      api.get('/admin/announcements/audience-users', { params: { scope: 'all' } }).then(function(response) {
        var payload = (response.data && response.data.data) || {};
        var rows = payload.users || [];
        self.audienceUsers = rows.map(function(u) {
          return {
            user_id: String(u.user_id),
            name: u.name || String(u.user_id),
            real_name: u.real_name || '',
            class_id: u.class_id || String(u.user_id).substring(2, 4),
            class_label: u.class_label || (String(u.user_id).substring(2, 4) + ' 班')
          };
        });
        self.audienceClasses = payload.classes || [];
        if (self.audienceClassFilter !== 'all' &&
            !self.audienceClasses.some(function(c) { return c.id === self.audienceClassFilter; })) {
          self.audienceClassFilter = 'all';
        }
      }).catch(function() {
        self.audienceUsers = [];
        self.audienceClasses = [];
      });
    },
    toggleNewAnnAudienceUser: function(uid) {
      var idx = this.newAnnAudienceIds.indexOf(uid);
      if (idx === -1) this.newAnnAudienceIds.push(uid);
      else this.newAnnAudienceIds.splice(idx, 1);
    },
    toggleEditAnnAudienceUser: function(uid) {
      var idx = this.editAnnAudienceIds.indexOf(uid);
      if (idx === -1) this.editAnnAudienceIds.push(uid);
      else this.editAnnAudienceIds.splice(idx, 1);
    },
    // ── 截止时间便捷预设 ──
    toLocalInput: function(d) {
      var p = function(x) { return (x < 10 ? '0' : '') + x; };
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
    },
    setNewAnnDeadlinePreset: function(hour, dayOffset) {
      var d = new Date();
      d.setDate(d.getDate() + (dayOffset || 0));
      d.setHours(hour, 0, 0, 0);
      this.newAnnDeadline = this.toLocalInput(d);
    },
    setEditAnnDeadlinePreset: function(hour, dayOffset) {
      var d = new Date();
      d.setDate(d.getDate() + (dayOffset || 0));
      d.setHours(hour, 0, 0, 0);
      this.editAnnDeadline = this.toLocalInput(d);
    },
    setNewAnnPublishPreset: function(hour, dayOffset) {
      var d = new Date();
      d.setDate(d.getDate() + (dayOffset || 0));
      d.setHours(hour, 0, 0, 0);
      this.newAnnPublishAt = this.toLocalInput(d);
    },
    // ── 列表徽标：定向人数 / 截止状态 ──
    audienceCount: function(item) {
      try {
        var a = JSON.parse(item.audience_ids || '[]');
        return Array.isArray(a) ? a.length : 0;
      } catch (e) { return 0; }
    },
    annAudienceIdsOf: function(item) {
      try {
        var a = JSON.parse(item.audience_ids || '[]');
        return Array.isArray(a) ? a : [];
      } catch (e) { return []; }
    },
    readTotal: function(item) {
      // 定向公告的分母是名单人数；全班公告的分母是账号总数（近似值，含镜像/机器人账号）
      return item.audience === 'users' ? this.audienceCount(item) : this.totalUsers;
    },
    deadlineLabel: function(item) {
      if (!item.deadline) return '';
      var t = new Date(item.deadline);
      if (isNaN(t.getTime())) return '';
      var p = function(x) { return (x < 10 ? '0' : '') + x; };
      var base = p(t.getMonth() + 1) + '-' + p(t.getDate()) + ' ' + p(t.getHours()) + ':' + p(t.getMinutes());
      return Date.now() > t.getTime() ? '已截止 ' + base : '截止 ' + base;
    },
    deadlineBadgeCls: function(item) {
      if (!item.deadline) return '';
      var t = new Date(item.deadline).getTime();
      if (isNaN(t)) return '';
      return Date.now() > t ? 'qp-badge-missing' : 'qp-badge-live';
    },
    loadAdminAnnouncements: function() {
      var self = this;
      api.get('/admin/announcements').then(function(response) {
        self.adminAnnouncements = (response.data.data || []).map(function(a) {
          // 服务端 read_count 是 COUNT 子查询返回数字；audience_ids 是 JSON 串
          a.read_count = a.read_count || 0;
          return a;
        });
        var meta = (response.data && response.data.meta) || {};
        self.totalUsers = meta.total_users || 0;
      }).catch(function() {
        self.adminAnnouncements = [];
      });
      // 快页注册表：服务端动态发现 quickpages 文件夹（班管放文件即出现）。
      // 不过滤时间窗——允许提前发公告预热未开始的页面
      api.get('/resources/quickpages').then(function(response) {
        var data = (response.data && response.data.data) || {};
        self.quickpageOptions = Array.isArray(data.pages) ? data.pages : [];
      }).catch(function() {
        self.quickpageOptions = [];
      });
    },
    createAnnouncement: function() {
      var self = this;
      if (self.newAnnType === 'activity' && !self.newAnnQuickpages.length) {
        self.$store.commit('toast/SHOW_TOAST', { message: '活动类公告需要至少选择一个活动页', type: 'warning' });
        return;
      }
      if (self.newAnnAudience === 'users' && !self.newAnnAudienceIds.length) {
        self.$store.commit('toast/SHOW_TOAST', { message: '指定人员发送至少选择一位同学', type: 'warning' });
        return;
      }
      if (self.newAnnType !== 'activity' && (!self.newAnnTitle.trim() || !self.newAnnContent.trim())) {
        self.$store.commit('toast/SHOW_TOAST', { message: '标题和内容不能为空', type: 'warning' });
        return;
      }
      // 发布是实时推送的高可见动作，加一道确认；受众/活动/截止/跨班都在确认里点名
      var qp = self.quickpageByName(self.newAnnQuickpages[0]);
      var isActivity = self.newAnnType === 'activity';
      var n = self.newAnnQuickpages.length;
      var msg = '发布后将实时推送给' + (self.newAnnAudience === 'users' ? '选定的 ' + self.newAnnAudienceIds.length + ' 位同学' : '全班');
      if (n === 1 && qp) msg += '，并展示「' + (qp.title || qp.name) + '」活动卡片';
      else if (n > 1) msg += '，并展示「' + ((qp && qp.title) || self.newAnnQuickpages[0]) + '」等 ' + n + ' 个活动卡片';
      if (self.newAnnDeadline) msg += '，截止 ' + self.newAnnDeadline.replace('T', ' ');
      var isScheduled = !!self.newAnnPublishAt;
      if (isScheduled) msg += '，到 ' + self.newAnnPublishAt.replace('T', ' ') + ' 自动发布';
      if (self.newAnnCross) msg += '，并同步到对端班级';
      msg += '。确认发布？';
      self.confirmDialog = {
        title: isActivity ? '发布活动' : '发布公告',
        message: msg,
        confirmText: isScheduled ? '定时发布' : (isActivity ? '发布活动' : '发布'),
        danger: false,
        onConfirm: function() {
          api.post('/admin/announcements', {
            title: self.newAnnTitle.trim(),
            content: self.newAnnContent.trim(),
            type: self.newAnnType,
            quickpages: self.newAnnQuickpages.slice(),
            audience: self.newAnnAudience,
            audience_ids: self.newAnnAudienceIds.slice(),
            deadline: self.newAnnDeadline,
            publish_at: self.newAnnPublishAt,
            cross_class: self.newAnnCross === true
          }).then(function(response) {
            var msg2 = (response.data && response.data.message) || '公告发布成功';
            self.$store.commit('toast/SHOW_TOAST', { message: msg2, type: 'success' });
            self.newAnnTitle = '';
            self.newAnnContent = '';
            self.newAnnType = 'notice';
            self.newAnnQuickpages = [];
            self.newAnnAudience = 'all';
            self.newAnnAudienceIds = [];
            self.newAnnDeadline = '';
            self.newAnnPublishAt = '';
            self.newAnnCross = false;
            self.loadAdminAnnouncements();
          }).catch(function() {
            self.$store.commit('toast/SHOW_TOAST', { message: '发布失败', type: 'error' });
          });
        }
      };
    },
    togglePinAnnouncement: function(id, pinned) {
      var self = this;
      api.patch('/admin/announcements/' + id + '/pin', { pinned: !pinned }).then(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: pinned ? '已取消置顶' : '已置顶', type: 'success' });
        self.loadAdminAnnouncements();
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '操作失败', type: 'error' });
      });
    },
    deleteAnnouncement: function(id) {
      var self = this;
      self.confirmDialog = {
        title: '删除公告',
        message: '确定删除此公告？',
        onConfirm: function() {
          api.delete('/admin/announcements/' + id).then(function() {
            self.$store.commit('toast/SHOW_TOAST', { message: '公告已删除', type: 'success' });
            self.loadAdminAnnouncements();
          }).catch(function() {
            self.$store.commit('toast/SHOW_TOAST', { message: '删除失败', type: 'error' });
          });
        }
      };
    },
    startEditAnnouncement: function(item) {
      this.editAnnId = item.id;
      this.editAnnTitle = item.title;
      this.editAnnContent = item.content;
      this.editAnnType = item.type || 'notice';
      this.editAnnQuickpages = this.annQpNames(item);
      this.editAnnAudience = item.audience === 'users' ? 'users' : 'all';
      this.editAnnAudienceIds = this.annAudienceIdsOf(item);
      this.editAnnDeadline = item.deadline || '';
      this.editAnnStatus = item.status || 'published';
      this.editAnnPublishAt = item.publish_at || '';
      this.editAnnCross = !!item.cross_class;
      if (this.editAnnAudience === 'users' && !this.audienceUsers.length) this.loadAudienceUsers();
      this.showEditAnnouncementModal = true;
    },
    // 一键再发布（2026-11-24）：复制旧公告全部内容到发布表单；
    // 截止/定时/跨班不带走（每次发布重新意图），置顶不带走。
    reuseAnnouncement: function(item) {
      this.newAnnTitle = item.title;
      this.newAnnContent = item.content || '';
      this.newAnnType = item.type || 'notice';
      this.newAnnQuickpages = this.annQpNames(item);
      this.newAnnAudience = item.audience === 'users' ? 'users' : 'all';
      this.newAnnAudienceIds = this.annAudienceIdsOf(item);
      this.newAnnDeadline = '';
      this.newAnnPublishAt = '';
      this.newAnnCross = false;
      if (this.newAnnAudience === 'users' && !this.audienceUsers.length) this.loadAudienceUsers();
      this.$store.commit('toast/SHOW_TOAST', { message: '已复制到发布表单，改改就能再发', type: 'success' });
    },
    // 已读名单弹窗（2026-11-24）
    openReadsModal: function(item) {
      var self = this;
      api.get('/admin/announcements/' + item.id + '/reads').then(function(response) {
        self.showReadsModal = {
          title: item.title,
          data: (response.data && response.data.data) || { total: 0, read_count: 0, readers: [], unread: [] }
        };
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '读取已读名单失败', type: 'error' });
      });
    },
    saveEditAnnouncement: function() {
      var self = this;
      if (self.editAnnType === 'activity' && !self.editAnnQuickpages.length) {
        self.$store.commit('toast/SHOW_TOAST', { message: '活动类公告需要至少选择一个活动页', type: 'warning' });
        return;
      }
      if (self.editAnnAudience === 'users' && !self.editAnnAudienceIds.length) {
        self.$store.commit('toast/SHOW_TOAST', { message: '指定人员发送至少选择一位同学', type: 'warning' });
        return;
      }
      if (self.editAnnType !== 'activity' && (!self.editAnnTitle.trim() || !self.editAnnContent.trim())) {
        self.$store.commit('toast/SHOW_TOAST', { message: '标题和内容不能为空', type: 'warning' });
        return;
      }
      api.put('/admin/announcements/' + self.editAnnId, {
        title: self.editAnnTitle.trim(),
        content: self.editAnnContent.trim(),
        type: self.editAnnType,
        quickpages: self.editAnnQuickpages.slice(),
        audience: self.editAnnAudience,
        audience_ids: self.editAnnAudienceIds.slice(),
        deadline: self.editAnnDeadline,
        cross_class: !!self.editAnnCross,
        publish_at: self.editAnnStatus === 'scheduled' ? self.editAnnPublishAt : undefined
      }).then(function() {
        self.showEditAnnouncementModal = false;
        self.$store.commit('toast/SHOW_TOAST', { message: '公告已更新', type: 'success' });
        self.loadAdminAnnouncements();
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '更新失败', type: 'error' });
      });
    },
    togglePermission: function(permKey, targetArray) {
      var self = this;
      var arr = targetArray === 'edit' ? self.editingPermissions : self.addOfficerPermissions;
      var idx = arr.indexOf(permKey);
      if (idx > -1) {
        arr.splice(idx, 1);
      } else {
        arr.push(permKey);
      }
    },
    editUserDetail: function(user) {
      this.editForm = {
        id: user.id,
        user_id: user.user_id,
        net_name: user.net_name || '',
        real_name: user.real_name || '',
        gender: user.gender || '',
        is_admin: user.is_admin ? true : false,
        browser_enabled: !!(user.info && user.info.browser_enabled),
        userInfo: user.info || {}
      };
      this.showEditUserModal = true;
    },
    saveUserDetail: function() {
      var self = this;
      // Basic validation
      if (!self.editForm.net_name.trim()) {
        self.$store.commit('toast/SHOW_TOAST', { message: '网名不能为空', type: 'warning' });
        return;
      }
      var payload = {
        net_name: self.editForm.net_name.trim(),
        real_name: self.editForm.real_name.trim(),
        gender: self.editForm.gender,
        info: Object.assign({}, self.editForm.userInfo || {}, { browser_enabled: self.editForm.browser_enabled })
      };
      if (self.isClassAdmin) {
        payload.is_admin = self.editForm.is_admin;
      }
      api.patch('/admin/users/' + self.editForm.id, payload).then(function() {
        var user = self.users.find(function(u) { return u.user_id === self.editForm.user_id; });
        if (user) {
          user.net_name = self.editForm.net_name;
          user.real_name = self.editForm.real_name;
          user.gender = self.editForm.gender;
          user.is_admin = self.editForm.is_admin;
        }
        var allUser = self.allUsersFetched.find(function(u) { return u.user_id === self.editForm.user_id; });
        if (allUser) {
          allUser.net_name = self.editForm.net_name;
          allUser.real_name = self.editForm.real_name;
          allUser.gender = self.editForm.gender;
          allUser.is_admin = self.editForm.is_admin;
        }
        self.showEditUserModal = false;
        self.$store.commit('toast/SHOW_TOAST', { message: '用户信息已更新', type: 'success' });
      }).catch(function(err) {
        console.error('保存用户信息失败:', err);
        self.$store.commit('toast/SHOW_TOAST', { message: '保存用户信息失败', type: 'error' });
      });
    },

    parseOfficerPermissions: function(permsStr) {
      var permLabels = {
        manage_broadcast: '广播管理',
        manage_resources: '资源管理',
        view_logs: '查看日志',
        manage_chat: '聊天管理',
        manage_community: '社区管理',
        manage_users: '用户封禁',
        manage_announcements: '公告管理',
        manage_app_control: '应用管控',
        manage_big_text: '大字广播'
      };
      try {
        var perms = JSON.parse(permsStr || '[]');
        return perms.map(function(p) { return permLabels[p] || p; });
      } catch (e) { return []; }
    },

    setAsOfficer: function(user) {
      var self = this;
      if (!self.isAdmin) return;
      api.post('/admin/officers', {
        user_id: user.user_id,
        title: '班干',
        permissions: []
      }).then(function(response) {
        if (response.data.code === 200) {
          self.$store.commit('toast/SHOW_TOAST', { message: '已设为班干', type: 'success' });
          user.role = 'officer';
          user.officer_title = '班干';
          user.officer_permissions = '[]';
          if (self.expandedUserDetail && self.expandedUserDetail.user_id === user.user_id) {
            self.$set(self.expandedUserDetail, 'role', 'officer');
            self.$set(self.expandedUserDetail, 'officer_title', '班干');
          }
        }
      }).catch(function(err) {
        self.$store.commit('toast/SHOW_TOAST', { message: '设置班干失败', type: 'error' });
      });
    },

    // ======== Broadcast ========
    sendBroadcast: function() {
      var self = this;
      if (!self.broadcastContent.trim()) return;
      api.post('/admin/broadcasts', { content: self.broadcastContent.trim(), priority: self.broadcastPriority }).then(function() {
        self.broadcastContent = '';
        self.$store.commit('toast/SHOW_TOAST', { message: '广播发送成功', type: 'success' });
      }).catch(function(err) {
        console.error('广播发送失败:', err);
        self.$store.commit('toast/SHOW_TOAST', { message: '广播发送失败', type: 'error' });
      });
    },

    // ======== 大字广播 ========
    switchBigTextTargetUsers: function() {
      this.bigTextForm.targetType = 'users';
      if (this.allUsersFetched.length === 0) this.loadUsers();
    },

    selectAllBigTextUsers: function() {
      var ids = [];
      var seen = {};
      this.filteredBigTextUsers.forEach(function(u) {
        if (u.user_id && !seen[u.user_id]) { seen[u.user_id] = 1; ids.push(u.user_id); }
      });
      this.bigTextForm.targetIds = ids;
    },

    clearBigTextUsers: function() {
      this.bigTextForm.targetIds = [];
    },

    // 大字会全屏盖住设备，发错代价高 —— 先弹确认，看清发给谁、发什么
    requestSendBigText: function() {
      if (!this.canSendBigText) return;
      this.showBigTextConfirm = true;
    },

    /**
     * Ctrl/⌘+Enter：确认框开着 = 确认发送；没开 = 弹确认。
     * 两条路径都过二次确认，避免快捷键绕过确认直接推送到学生设备。
     */
    onBigTextHotkey: function() {
      if (this.showBigTextConfirm) {
        this.sendBigText();
      } else {
        this.requestSendBigText();
      }
    },

    // 轮播时长不够看完所有条时，一键把时长补到 条数 × 间隔
    fixBigTextCarouselDuration: function() {
      var gap = this.bigTextCarouselGap;
      if (!gap) return;
      this.bigTextForm.duration = Math.min(600, gap.need);
    },

    /**
     * 接收预览舞台实测上报的走马灯指标。
     * 只在预览组件里挂监听，设备端不会触发 —— 管理端的告警完全建立在真实测量上。
     */
    onBigTextScrollMetrics: function(m) {
      if (!m) return;
      this.bigTextScrollSeconds = m.seconds || 0;
      this.bigTextScrollWidth = m.textWidth1080 || 0;
      this.bigTextScrollDistance = m.distance1080 || 0;
    },

    // 一键补时长：把驻留时间拉到刚好够滚完一轮
    fixBigTextScrollDuration: function() {
      var gap = this.bigTextScrollGap;
      if (!gap) return;
      this.bigTextForm.duration = Math.min(600, gap.need);
    },

    /**
     * 「全程」档是否被选中：哨兵值 999 会被夹成 duration，所以不能按相等判断。
     *
     * ⚠️ 必须放 methods 而不是 computed —— 它要接参数。computed 会被 Vue 当
     *    getter 直接执行（入参 undefined），模板里再 `isBigTextLockActive(s)`
     *    就会报「is not a function」，整个大字面板被 ErrorBoundary 吞掉。
     */
    isBigTextLockActive: function(s) {
      var f = this.bigTextForm;
      if (s === 999) return f.lockSeconds >= f.duration;
      return f.lockSeconds === s && s <= f.duration;
    },

    // 一键提速：让它在现有时长内滚完一轮（速度上限 200px/s，拉不满就只能加时长）
    fixBigTextScrollSpeed: function() {
      var gap = this.bigTextScrollGap;
      if (!gap || !gap.speedOk) return;
      this.bigTextForm.scrollSpeed = gap.speed;
    },

    // 预览播放/暂停：轮播与走马灯只在播放时动，方便核对节奏
    toggleBigTextPreviewPlay: function() {
      this.bigTextPreviewPlaying = !this.bigTextPreviewPlaying;
    },

    /**
     * 实测预览框宽度。
     * 设备端字号基准是 1080 宽，预览框可能只有 600 多像素，必须把实测宽度
     * 传给 BigTextStage 才能等比 —— 这也是「预览与实际不一致」的根因之一。
     *
     * ⚠️ 大字面板是 `v-if` 渲染的，切到该 tab 的瞬间 ref 还没挂上，
     *    单次 $nextTick 拿不到元素就会一直停在初始值（表现为预览字号偏小）。
     *    所以这里带重试，并挂 ResizeObserver 兜住侧栏折叠、窗口缩放等变化。
     */
    measureBigTextPreview: function() {
      var self = this;
      var tries = 0;
      var attempt = function() {
        var el = self.$refs.btPreviewFrame;
        if (el) {
          self.applyPreviewWidth(el);
          // tab 切走再切回会重建 DOM，观察目标变了要重新挂
          if (self._previewRO && self._previewROEl !== el) {
            self._previewRO.disconnect();
            self._previewRO = null;
          }
          if (!self._previewRO && typeof ResizeObserver !== 'undefined') {
            self._previewROEl = el;
            self._previewRO = new ResizeObserver(function() { self.applyPreviewWidth(el); });
            self._previewRO.observe(el);
          }
          return;
        }
        if (tries++ < 12) setTimeout(attempt, 120);
      };
      this.$nextTick(attempt);
    },

    applyPreviewWidth: function(el) {
      if (!el) return;
      var w = el.getBoundingClientRect().width || 0;
      if (w > 0) {
        this.bigTextPreviewW = Math.round(w);
        // 4:3 —— 与校园平板 1043×787 的实际视口同比
        this.bigTextPreviewH = Math.round(w * 3 / 4);
      }
    },

    /**
     * 重发＝把历史记录的内容与外观回填到表单，**不直接推给设备**。
     * 目标人群故意保留当前选择：历史那条可能是全班，直接发出去容易误扰。
     */
    reuseBigText: function(item) {
      if (!item) return;
      var f = this.bigTextForm;
      f.content = item.content || '';
      f.subContent = item.sub_content || '';
      f.showSender = item.show_sender === undefined ? true : !!item.show_sender;
      f.displayMode = item.display_mode || 'static';
      f.switchInterval = item.switch_interval || 5;
      f.scrollSpeed = item.scroll_speed || 60;
      f.scrollDirection = item.scroll_direction === 'right' ? 'right' : 'left';
      f.lockSeconds = item.lock_seconds === undefined ? 5 : Math.max(0, parseInt(item.lock_seconds, 10) || 0);
      f.effect = item.effect || 'none';
      f.duration = item.duration || 10;
      f.bgColor = item.bg_color || '#101828';
      f.fontColor = item.font_color || '#ffffff';
      f.fontFamily = item.font_family || '';
      f.fontSize = item.font_size || 140;
      f.fontWeight = String(item.font_weight || '700');
      f.textAlign = item.text_align || 'center';
      var g = (f.effect === 'gradient_bg' ? item.bg_gradient : item.text_gradient) ||
              item.text_gradient || item.bg_gradient || null;
      if (g) {
        f.gradientFrom = g.from || f.gradientFrom;
        f.gradientTo = g.to || f.gradientTo;
      }
      this.$store.commit('toast/SHOW_TOAST', { message: '已回填，确认后点「发送大字」', type: 'success' });
      this.measureBigTextPreview();
    },

    sendBigText: function() {
      var self = this;
      if (!self.canSendBigText) return;
      var f = self.bigTextForm;
      var payload = {
        content: f.content.trim(),
        sub_content: f.subContent || '',
        show_sender: !!f.showSender,
        display_mode: f.displayMode,
        switch_interval: f.switchInterval,
        scroll_speed: f.scrollSpeed,
        scroll_direction: f.scrollDirection,
        lock_seconds: f.lockSeconds,
        effect: f.effect,
        duration: f.duration,
        bg_color: f.bgColor,
        font_color: f.fontColor,
        font_family: f.fontFamily,
        font_size: f.fontSize,
        font_weight: f.fontWeight,
        text_align: f.textAlign,
        target_type: f.targetType,
        target_ids: f.targetType === 'users' ? f.targetIds : []
      };
      // 渐变只按当前特效下发，避免把无关参数带到设备上
      if (f.effect === 'gradient_text') {
        payload.text_gradient = { from: f.gradientFrom, to: f.gradientTo, angle: 90 };
      } else if (f.effect === 'gradient_bg') {
        payload.bg_gradient = { from: f.gradientFrom, to: f.gradientTo, angle: 135 };
      }
      self.bigTextSending = true;
      api.post('/admin/big-text', payload).then(function(res) {
        var data = (res && res.data && res.data.data) || {};
        self.showBigTextConfirm = false;
        self.$store.commit('toast/SHOW_TOAST', {
          message: '大字已发送（在线 ' + (data.online || 0) + ' 台，待补发 ' + (data.queued || 0) + ' 台）',
          type: 'success'
        });
        // 只清内容，保留样式配置——连续发送同风格大字时不必重调
        self.bigTextForm.content = '';
        self.loadBigTextHistory();
      }).catch(function(err) {
        console.error('大字发送失败:', err);
        var msg = (err && err.response && err.response.data && err.response.data.message) || '大字发送失败';
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      }).then(function() {
        self.bigTextSending = false;
      });
    },

    loadBigTextHistory: function() {
      var self = this;
      api.get('/admin/big-text').then(function(res) {
        var data = (res && res.data && res.data.data) || {};
        self.bigTextHistory = data.list || [];
      }).catch(function(err) {
        console.error('大字记录加载失败:', err);
      });
    },

    loadBigTextPresets: function() {
      var self = this;
      api.get('/admin/big-text/presets').then(function(res) {
        var data = (res && res.data && res.data.data) || {};
        self.bigTextPresets = data.list || [];
      }).catch(function(err) {
        console.error('大字策略加载失败:', err);
        // ⚠️ 这里原来只写 console：接口 403/500 时界面上只剩一句「还没有保存过策略」，
        //    管理员看到的就是「策略功能无效」，而真实原因（缺 manage_big_text 权限 /
        //    服务异常）没有任何人能看到。失败必须发声，否则等于功能不存在。
        var code = err && err.response && err.response.status;
        var msg = (err && err.response && err.response.data && err.response.data.message) || '';
        self.$store.commit('toast/SHOW_TOAST', {
          message: code === 403
            ? ('策略不可用：' + (msg || '当前账号缺少大字广播权限'))
            : ('策略加载失败：' + (msg || '服务异常')),
          type: 'error'
        });
      });
    },

    // 当前表单 → 服务端接受的样式 spec（内容与目标不入策略）
    buildBigTextStylePayload: function() {
      var f = this.bigTextForm;
      return {
        duration: f.duration,
        display_mode: f.displayMode,
        switch_interval: f.switchInterval,
        scroll_speed: f.scrollSpeed,
        scroll_direction: f.scrollDirection,
        lock_seconds: f.lockSeconds,
        effect: f.effect,
        bg_color: f.bgColor,
        font_color: f.fontColor,
        font_family: f.fontFamily,
        font_size: f.fontSize,
        font_weight: f.fontWeight,
        text_align: f.textAlign,
        sub_content: f.subContent || '',
        show_sender: !!f.showSender,
        // 两条渐变都存：应用策略时无论当前特效是哪种，颜色都能原样还原
        text_gradient: { from: f.gradientFrom, to: f.gradientTo, angle: 90 },
        bg_gradient: { from: f.gradientFrom, to: f.gradientTo, angle: 135 }
      };
    },

    saveBigTextPreset: function() {
      var self = this;
      var name = (self.bigTextPresetName || '').trim();
      if (!name) {
        self.$store.commit('toast/SHOW_TOAST', { message: '请先填写策略名称', type: 'error' });
        return;
      }
      api.post('/admin/big-text/presets', { name: name, payload: self.buildBigTextStylePayload() }).then(function(res) {
        var d = (res && res.data && res.data.data) || {};
        self.$store.commit('toast/SHOW_TOAST', {
          message: d.updated ? ('策略「' + name + '」已更新') : ('策略「' + name + '」已保存'),
          type: 'success'
        });
        self.bigTextPresetName = '';
        self.loadBigTextPresets();
      }).catch(function(err) {
        var msg = (err && err.response && err.response.data && err.response.data.message) || '策略保存失败';
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },

    applyBigTextPreset: function(p) {
      var style = (p && p.payload) || {};
      var grad = style.text_gradient || style.bg_gradient || {};
      var f = this.bigTextForm;
      f.displayMode = style.display_mode || 'static';
      f.switchInterval = style.switch_interval || 5;
      f.scrollSpeed = style.scroll_speed || 60;
      f.scrollDirection = style.scroll_direction === 'right' ? 'right' : 'left';
      f.lockSeconds = style.lock_seconds === undefined ? 5 : Math.max(0, parseInt(style.lock_seconds, 10) || 0);
      f.effect = style.effect || 'none';
      f.duration = style.duration || 10;
      f.bgColor = style.bg_color || '#101828';
      f.fontColor = style.font_color || '#ffffff';
      f.fontFamily = style.font_family || '';
      f.fontSize = style.font_size || 140;
      f.fontWeight = style.font_weight || '700';
      f.textAlign = style.text_align || 'center';
      f.subContent = style.sub_content || '';
      f.showSender = style.show_sender === undefined ? true : !!style.show_sender;
      f.gradientFrom = grad.from || f.gradientFrom;
      f.gradientTo = grad.to || f.gradientTo;
      this.$store.commit('toast/SHOW_TOAST', { message: '已套用策略「' + p.name + '」', type: 'info' });
    },

    deleteBigTextPreset: function(p) {
      var self = this;
      api.delete('/admin/big-text/presets/' + p.id).then(function() {
        self.loadBigTextPresets();
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '删除失败', type: 'error' });
      });
    },

    recallBigText: function(id) {
      var self = this;
      if (self.bigTextRecalling[id]) return;   // 防重复点击
      self.$set(self.bigTextRecalling, id, true);
      api.post('/admin/big-text/' + id + '/recall').then(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '已撤回', type: 'success' });
        self.loadBigTextHistory();
      }).catch(function(err) {
        console.error('大字撤回失败:', err);
        self.$store.commit('toast/SHOW_TOAST', { message: '撤回失败', type: 'error' });
      }).then(function() {
        self.$set(self.bigTextRecalling, id, false);
      });
    },

    resetBigTextForm: function() {
      this.bigTextForm = {
        content: '',
        subContent: '',
        showSender: true,
        displayMode: 'static',
        switchInterval: 5,
        scrollSpeed: 60,
        scrollDirection: 'left',
        lockSeconds: 5,
        effect: 'none',
        gradientFrom: '#FFD166',
        gradientTo: '#EF476F',
        duration: 10,
        bgColor: '#101828',
        fontColor: '#ffffff',
        fontFamily: '',
        fontSize: 140,
        fontWeight: '700',
        textAlign: 'center',
        targetType: 'class',
        targetIds: []
      };
      this.bigTextUserSearch = '';
    },

    // ======== Monitor ========
    loadServerStats: function() {
      var self = this;
      if (!self.serverStats._loaded) {
        self.statsLoading = true;
      }
      api.get('/admin/server-stats').then(function(response) {
        var data = response.data.data || {};
        var stats = {
          cpu: (data.cpu && data.cpu.usage) || 0,
          memory: (data.memory && data.memory.usagePercent) || 0,
          disk: (data.disk && data.disk.usagePercent) || 0,
          online_users: (data.connections && data.connections.websocket) || 0,
          total_users: data.total_users || 0,
          storage_used: data.storage_used || '0 MB',
          last_user_login: data.last_user_login || '-',
          group_count: data.group_count || 0,
          uptime: self.formatUptime(data.uptime),
          version: data.version || '1.0.0',
          _loaded: true
        };
        self.serverStats = stats;
      }).catch(function(err) {
        console.error('加载服务器状态失败:', err);
      }).finally(function() {
        self.statsLoading = false;
      });
    },
    startMonitorTimer: function() {
      var self = this;
      self.monitorTimer = setInterval(function() {
        self.loadServerStats();
      }, 5000);
    },
    loadPM2Status: function() {
      var self = this;
      self.pm2Loading = true;
      api.get('/admin/pm2/status').then(function(response) {
        self.pm2Status = response.data.data || null;
      }).catch(function(err) {
        console.error('PM2 status failed:', err);
        self.pm2Status = null;
      }).finally(function() {
        self.pm2Loading = false;
      });
    },
    startPM2Timer: function() {
      var self = this;
      self.pm2Timer = setInterval(function() {
        if (self.activeTab === 'server') self.loadPM2Status();
      }, 10000);
    },
    pm2Action: function(action) {
      var self = this;
      self.pm2ActionLoading = true;
      api.post('/admin/pm2/' + action).then(function(response) {
        self.$toast && self.$toast.success(response.data.message || action + ' OK');
        setTimeout(function() { self.loadPM2Status(); }, 2000);
      }).catch(function(err) {
        self.$toast && self.$toast.error((err.response && err.response.data && err.response.data.message) || action + ' failed');
      }).finally(function() {
        self.pm2ActionLoading = false;
      });
    },
    loadPM2Logs: function() {
      var self = this;
      self.pm2LogsLoading = true;
      api.get('/admin/pm2/logs?lines=200').then(function(response) {
        self.pm2Logs = response.data.data || null;
      }).catch(function(err) {
        console.error('PM2 logs failed:', err);
      }).finally(function() {
        self.pm2LogsLoading = false;
      });
    },
    formatBytes: function(bytes) {
      if (!bytes || bytes === 0) return '0 B';
      var units = ['B', 'KB', 'MB', 'GB'];
      var i = 0;
      var val = bytes;
      while (val >= 1024 && i < units.length - 1) { val /= 1024; i++; }
      return val.toFixed(i > 0 ? 1 : 0) + ' ' + units[i];
    },
    formatPM2Uptime: function(ts) {
      if (!ts) return '-';
      var diff = Date.now() - ts;
      var secs = Math.floor(diff / 1000);
      var days = Math.floor(secs / 86400);
      var hours = Math.floor((secs % 86400) / 3600);
      var mins = Math.floor((secs % 3600) / 60);
      var parts = [];
      if (days > 0) parts.push(days + 'd');
      if (hours > 0) parts.push(hours + 'h');
      parts.push(mins + 'm');
      return parts.join(' ');
    },
    loadRelayStatus: function() {
      var self = this;
      self.relayLoading = true;
      api.get('/admin/relay-status').then(function(response) {
        self.relayStatus = response.data.data || null;
        if (response.data.data && response.data.data.mode) {
          self.serverMode = response.data.data.mode;
        }
      }).catch(function() {
        self.relayStatus = null;
      }).finally(function() {
        self.relayLoading = false;
      });
      self.loadSyncthingStatus();
      self.loadTailscaleStatus();
    },
    loadSyncthingStatus: function() {
      var self = this;
      api.get('/admin/syncthing-status').then(function(response) {
        self.syncthingStatus = response.data.data || null;
      }).catch(function() {
        self.syncthingStatus = null;
      });
    },
    loadTailscaleStatus: function() {
      var self = this;
      api.get('/admin/tailscale-status').then(function(response) {
        self.tailscaleStatus = response.data.data || null;
      }).catch(function() {
        self.tailscaleStatus = null;
      });
    },
    startRelayRefreshTimer: function() {
      var self = this;
      self.relayRefreshTimer = setInterval(function() {
        self.loadRelayStatus();
      }, 15000);
    },
    stopRelayRefreshTimer: function() {
      if (this.relayRefreshTimer) {
        clearInterval(this.relayRefreshTimer);
        this.relayRefreshTimer = null;
      }
    },
    switchServerMode: function(mode) {
      var self = this;
      if (self.serverMode === mode || self.serverModeLoading) return;
      self.serverModeLoading = true;
      api.post('/admin/server-mode', { mode: mode }).then(function(res) {
        self.serverMode = mode;
        self.$store.commit('toast/SHOW_TOAST', { message: res.data.message || '模式切换成功', type: 'success' });
        self.loadRelayStatus();
      }).catch(function(err) {
        self.$store.commit('toast/SHOW_TOAST', { message: '切换模式失败：' + (err.response && err.response.data && err.response.data.message || '未知错误'), type: 'error' });
      }).finally(function() {
        self.serverModeLoading = false;
      });
    },
    disconnectRelay: function() {
      var self = this;
      api.post('/admin/relay-disconnect').then(function(res) {
        self.$store.commit('toast/SHOW_TOAST', { message: res.data.message || '已断开', type: 'success' });
        self.loadRelayStatus();
      }).catch(function(err) {
        self.$store.commit('toast/SHOW_TOAST', { message: '断开失败：' + (err.response && err.response.data && err.response.data.message || '未知错误'), type: 'error' });
      });
    },
    connectRelay: function() {
      var self = this;
      api.post('/admin/relay-connect').then(function(res) {
        self.$store.commit('toast/SHOW_TOAST', { message: res.data.message || '正在连接...', type: 'success' });
        setTimeout(function() { self.loadRelayStatus(); }, 2000);
      }).catch(function(err) {
        self.$store.commit('toast/SHOW_TOAST', { message: '连接失败：' + (err.response && err.response.data && err.response.data.message || '未知错误'), type: 'error' });
      });
    },
    triggerSync: function() {
      var self = this;
      self.syncTriggering = true;
      api.post('/admin/trigger-sync').then(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '同步请求已发送', type: 'success' });
        setTimeout(function() { self.loadRelayStatus(); }, 3000);
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '同步请求失败', type: 'error' });
      }).finally(function() {
        self.syncTriggering = false;
      });
    },
    checkConsistency: function() {
      var self = this;
      api.get('/admin/consistency-check').then(function(response) {
        var data = response.data.data;
        var lines = [];
        lines.push('用户: ' + data.user_count);
        lines.push('帖子: ' + data.post_count);
        lines.push('评论: ' + data.comment_count);
        lines.push('聊天: ' + data.chat_count);
        lines.push('群组: ' + data.group_count);
        lines.push('墓碑: ' + data.tombstone_count);
        self.$store.commit('toast/SHOW_TOAST', { message: '一致性检查完成，请查看控制台', type: 'success' });
        console.log('[Consistency Check]', data);
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '一致性检查失败', type: 'error' });
      });
    },
    isSyncEmpty: function(result) {
      if (!result) return true;
      return result.chat === 0 && result.pm === 0 && result.gm === 0 &&
        result.posts === 0 && result.comments === 0 && result.likes === 0 &&
        result.reactions === 0 && result.bookmarks === 0 && result.exp_logs === 0 &&
        result.broadcasts === 0 && result.users === 0 && result.groups === 0;
    },
    getBarClass: function(value) {
      if (value >= 90) return 'critical';
      if (value >= 70) return 'warning';
      return 'normal';
    },

    // ======== Resources ========
    loadResources: function() {
      var self = this;
      self.resourcesLoading = true;
      self.resourceSearchMode = false;
      api.get('/resources', { params: { path: self.resourcePath === '/' ? '' : self.resourcePath } }).then(function(response) {
        var data = response.data.data || {};
        self.resourceItems = data.files || [];
      }).catch(function(err) {
        console.error('加载资源列表失败:', err);
        self.$store.commit('toast/SHOW_TOAST', { message: '加载资源列表失败', type: 'error' });
      }).finally(function() {
        self.resourcesLoading = false;
      });
      api.get('/admin/resource-settings').then(function(response) {
        var data = response.data.data || {};
        self.videoFolderVisible = data.video_visible !== false;
        self.musicFolderVisible = data.music_visible !== false;
      }).catch(function() {});
    },
    toggleVideoFolderVisible: function() {
      var self = this;
      api.post('/admin/resource-settings', { video_visible: self.videoFolderVisible }).then(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: self.videoFolderVisible ? '视频文件夹已设为可见' : '视频文件夹已设为隐藏', type: 'success' });
      }).catch(function() {
        self.videoFolderVisible = !self.videoFolderVisible;
        self.$store.commit('toast/SHOW_TOAST', { message: '设置保存失败', type: 'error' });
      });
    },
    toggleMusicFolderVisible: function() {
      var self = this;
      api.post('/admin/resource-settings', { music_visible: self.musicFolderVisible }).then(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: self.musicFolderVisible ? '音乐文件夹已设为可见' : '音乐文件夹已设为隐藏', type: 'success' });
      }).catch(function() {
        self.musicFolderVisible = !self.musicFolderVisible;
        self.$store.commit('toast/SHOW_TOAST', { message: '设置保存失败', type: 'error' });
      });
    },
    onResourceSearchInput: function() {
      var self = this;
      if (self.resourceSearchTimer) clearTimeout(self.resourceSearchTimer);
      self.resourceSearchTimer = setTimeout(function() {
        if (self.resourceSearch.trim()) {
          self.searchResources();
        } else {
          self.resourceSearchMode = false;
        }
      }, 300);
    },
    searchResources: function() {
      var self = this;
      if (!self.resourceSearch.trim()) {
        self.resourceSearchMode = false;
        return;
      }
      self.resourcesLoading = true;
      api.get('/resources/search', { params: { q: self.resourceSearch.trim() } }).then(function(response) {
        var data = response.data.data || {};
        self.resourceSearchResults = data.results || [];
        self.resourceSearchMode = true;
      }).catch(function(err) {
        console.error('搜索失败:', err);
        self.$store.commit('toast/SHOW_TOAST', { message: '搜索失败', type: 'error' });
      }).finally(function() {
        self.resourcesLoading = false;
      });
    },
    // 资源路径归一化：内部统一用「无前导斜杠」的相对路径，'' / '/' 都表示根目录。
    // 历史坑：面包屑计算属性生成的是 '/videos'（带前导斜杠），点一次面包屑就把
    // resourcePath 污染成 '/videos'，随后重命名/移动拼出 '/videos/a.mp4'，
    // 后端 path.resolve 会把它当成磁盘绝对路径 → 403「禁止访问」。
    normalizeResourcePath: function(p) {
      return String(p === undefined || p === null ? '' : p)
        .replace(/\\/g, '/')
        .replace(/^\/+/, '')
        .replace(/\/+$/, '');
    },
    buildResourcePath: function(name) {
      var base = this.normalizeResourcePath(this.resourcePath);
      return (base ? base + '/' : '') + name;
    },
    navigateResource: function(path) {
      var normalized = this.normalizeResourcePath(path);
      this.resourcePath = normalized || '/';
      this.resourceSearchMode = false;
      this.resourceSearch = '';
      this.resourceTypeFilter = '';
      this.loadResources();
    },
    goResourceBack: function() {
      var current = this.normalizeResourcePath(this.resourcePath);
      if (!current) return;
      var parts = current.split('/');
      parts.pop();
      this.resourcePath = parts.join('/') || '/';
      this.loadResources();
    },
    getResourceIcon: function(item) {
      if (item.is_dir) return 'fa-solid fa-folder';
      var typeMap = {
        video: 'fa-solid fa-film',
        image: 'fa-solid fa-image',
        audio: 'fa-solid fa-music',
        document: 'fa-solid fa-file-pdf',
        html: 'fa-solid fa-file-code',
        text: 'fa-solid fa-file-code',
        archive: 'fa-solid fa-file-zipper'
      };
      return typeMap[item.fileType] || 'fa-solid fa-file';
    },
    downloadResource: function(item) {
      var filePath = this.buildResourcePath(item.name);
      var tokenParam = this.$store.state.auth.token ? '&token=' + encodeURIComponent(this.$store.state.auth.token) : '';
      window.location.href = '/api/resources/download?path=' + encodeURIComponent(filePath) + tokenParam;
    },
    closeCreateFolderModal: function() {
      this.showCreateFolder = false;
      this.newFolderName = '';
    },
    // ── 快页自助上传（2026-11-23）：只放行 quickpages/ 子文件夹，服务端同样限制 ──
    pickResourceUpload: function() {
      if (this.resourcePath.indexOf('/quickpages/') !== 0) {
        this.$store.commit('toast/SHOW_TOAST', { message: '请先进入 quickpages 下的页面文件夹再上传', type: 'warning' });
        return;
      }
      this.$refs.resourceUploadInput.click();
    },
    onResourceUploadPicked: function(ev) {
      var self = this;
      var files = ev.target.files;
      if (!files || !files.length) return;
      var fd = new FormData();
      for (var i = 0; i < files.length; i++) fd.append('files', files[i]);
      fd.append('path', self.resourcePath);
      api.post('/resources/upload', fd).then(function(response) {
        var data = (response.data && response.data.data) || {};
        var msg = response.data.message || '上传成功';
        if (data.skipped && data.skipped.length) msg += '：' + data.skipped.join('；');
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'success' });
        self.loadResources();
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '上传失败', type: 'error' });
      });
      ev.target.value = '';
    },
    createFolder: function() {
      var self = this;
      if (!self.newFolderName.trim()) {
        self.$store.commit('toast/SHOW_TOAST', { message: '请输入文件夹名称', type: 'warning' });
        return;
      }
      api.post('/resources/create-folder', {
        parent_path: self.resourcePath === '/' ? '' : self.resourcePath,
        folder_name: self.newFolderName.trim()
      }).then(function() {
        self.closeCreateFolderModal();
        self.loadResources();
        self.$store.commit('toast/SHOW_TOAST', { message: '文件夹创建成功', type: 'success' });
      }).catch(function(err) {
        console.error('创建文件夹失败:', err);
        self.$store.commit('toast/SHOW_TOAST', { message: '创建文件夹失败', type: 'error' });
      });
    },
    renameResource: function(item) {
      this.renameItem = item;
      this.renameValue = item.name;
      this.showRenameModal = true;
    },
    confirmRename: function() {
      var self = this;
      if (!self.renameValue.trim() || !self.renameItem) {
        self.$store.commit('toast/SHOW_TOAST', { message: '请输入新名称', type: 'warning' });
        return;
      }
      var oldPath = self.buildResourcePath(self.renameItem.name);
      api.patch('/resources/rename', {
        old_path: oldPath,
        new_name: self.renameValue.trim()
      }).then(function() {
        self.showRenameModal = false;
        self.loadResources();
        self.$store.commit('toast/SHOW_TOAST', { message: '重命名成功', type: 'success' });
      }).catch(function(err) {
        console.error('重命名失败:', err);
        // 透出后端的具体原因（占位/非法字符/同名…），否则用户只能看到「重命名失败」
        var msg = (err.response && err.response.data && err.response.data.message) || '重命名失败';
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    moveResource: function(item) {
      this.moveItem = item;
      // 默认目标 = 当前所在目录（归一化后再加前导斜杠，给弹窗内浏览用）
      var here = this.normalizeResourcePath(this.resourcePath);
      this.moveBrowserPath = here ? '/' + here : '/';
      this.moveTargetPath = this.moveBrowserPath;
      this.moveBrowserFolders = [];
      this.showMoveModal = true;
      this.loadMoveBrowserFolders(this.moveBrowserPath);
    },
    loadMoveBrowserFolders: function(dirPath) {
      var self = this;
      var rel = self.normalizeResourcePath(dirPath);
      api.get('/resources', { params: { path: rel } }).then(function(response) {
        var data = response.data.data || {};
        var files = data.files || [];
        self.moveBrowserFolders = files.filter(function(f) { return f.is_dir; });
      }).catch(function() {
        self.moveBrowserFolders = [];
      });
    },
    moveBrowserNavigate: function(folderName) {
      var self = this;
      var current = self.normalizeResourcePath(self.moveBrowserPath);
      var newPath = current ? '/' + current + '/' + folderName : '/' + folderName;
      self.moveBrowserPath = newPath;
      self.moveTargetPath = newPath;
      self.loadMoveBrowserFolders(newPath);
    },
    moveBrowserGoRoot: function() {
      this.moveBrowserPath = '/';
      this.moveTargetPath = '/';   // '/' 即 Resources 根目录
      this.loadMoveBrowserFolders('/');
    },
    moveBrowserGoBack: function() {
      var self = this;
      var current = self.normalizeResourcePath(self.moveBrowserPath);
      if (!current) return;
      var parts = current.split('/');
      parts.pop();
      var parentPath = parts.length ? '/' + parts.join('/') : '/';
      self.moveBrowserPath = parentPath;
      self.moveTargetPath = parentPath;
      self.loadMoveBrowserFolders(parentPath);
    },
    confirmMove: function() {
      var self = this;
      if (!self.moveItem) return;
      // 目标路径留空 = 根目录（后端接受 target_dir: ''）
      var rawTarget = String(self.moveTargetPath === undefined || self.moveTargetPath === null ? '' : self.moveTargetPath).trim();
      var targetDir = self.normalizeResourcePath(rawTarget);
      var sourcePath = self.buildResourcePath(self.moveItem.name);
      if (sourcePath === targetDir) {
        self.$store.commit('toast/SHOW_TOAST', { message: '源路径和目标路径相同', type: 'warning' });
        return;
      }
      api.post('/resources/move', {
        source_paths: [sourcePath],
        target_dir: targetDir
      }).then(function() {
        self.showMoveModal = false;
        self.loadResources();
        self.$store.commit('toast/SHOW_TOAST', { message: '移动成功', type: 'success' });
      }).catch(function(err) {
        var msg = '移动失败';
        if (err.response && err.response.data && err.response.data.message) {
          msg = err.response.data.message;
        }
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    copyResource: function(item) {
      this.copyItem = item;
      var here = this.normalizeResourcePath(this.resourcePath);
      this.copyTargetPath = here ? '/' + here : '/';
      this.showCopyModal = true;
    },
    confirmCopy: function() {
      var self = this;
      if (!self.copyItem) return;
      var targetDir = self.normalizeResourcePath(self.copyTargetPath);
      var sourcePath = self.buildResourcePath(self.copyItem.name);
      api.post('/resources/copy', {
        source_paths: [sourcePath],
        target_dir: targetDir
      }).then(function() {
        self.showCopyModal = false;
        self.loadResources();
        self.$store.commit('toast/SHOW_TOAST', { message: '复制成功', type: 'success' });
      }).catch(function(err) {
        console.error('复制失败:', err);
        var msg = (err.response && err.response.data && err.response.data.message) || '复制失败';
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    deleteResource: function(item) {
      var self = this;
      if (self.normalizeResourcePath(self.resourcePath) === '' && item.is_dir) {
        self.$store.commit('toast/SHOW_TOAST', { message: '禁止删除一级文件夹', type: 'error' });
        return;
      }
      self.confirmDialog = {
        title: '删除资源',
        message: '确定删除 "' + item.name + '"？此操作不可撤销。',
        onConfirm: function() {
          var filePath = self.buildResourcePath(item.name);
          api.delete('/resources/file', {
            data: { path: filePath }
          }).then(function() {
            self.loadResources();
            self.$store.commit('toast/SHOW_TOAST', { message: '删除成功', type: 'success' });
          }).catch(function(err) {
            console.error('删除失败:', err);
            self.$store.commit('toast/SHOW_TOAST', { message: '删除失败', type: 'error' });
          });
        }
      };
    },

    // ======== Utility Methods ========
    formatDate: function(dateStr) {
      if (!dateStr) return '';
      var str = String(dateStr);
      if (str.indexOf('T') === -1) { str = str.replace(' ', 'T'); }
      if (str.indexOf('Z') === -1 && str.indexOf('+') === -1) { str = str + 'Z'; }
      var date = new Date(str);
      if (isNaN(date.getTime())) return '';
      var y = date.getFullYear();
      var m = (date.getMonth() + 1).toString().padStart(2, '0');
      var d = date.getDate().toString().padStart(2, '0');
      var h = date.getHours().toString().padStart(2, '0');
      var min = date.getMinutes().toString().padStart(2, '0');
      return y + '-' + m + '-' + d + ' ' + h + ':' + min;
    },
    formatUptime: function(seconds) {
      if (!seconds || seconds <= 0) return '-';
      var days = Math.floor(seconds / 86400);
      var hours = Math.floor((seconds % 86400) / 3600);
      var mins = Math.floor((seconds % 3600) / 60);
      var parts = [];
      if (days > 0) parts.push(days + '天');
      if (hours > 0) parts.push(hours + '小时');
      if (mins > 0) parts.push(mins + '分钟');
      return parts.join(' ') || '刚刚';
    },
    formatSize: function(size) {
      if (!size || size === 0) return '0 B';
      var units = ['B', 'KB', 'MB', 'GB'];
      var unitIdx = 0;
      var sz = size;
      while (sz >= 1024 && unitIdx < units.length - 1) {
        sz /= 1024;
        unitIdx++;
      }
      return Math.round(sz * 10) / 10 + ' ' + units[unitIdx];
    },
    onConfirmDialog: function() {
      if (this.confirmDialog && this.confirmDialog.onConfirm) {
        this.confirmDialog.onConfirm();
      }
      this.confirmDialog = null;
    },
    cancelConfirmDialog: function() {
      this.confirmDialog = null;
    },
    resetAllLevels: function() {
      var self = this;
      self.$modal.confirm({
        title: '危险操作',
        message: '确定要重置所有用户的等级吗？此操作不可撤销！',
        confirmText: '确认重置',
        cancelText: '取消'
      }).then(function(result) {
        if (result) {
          api.post('/level/admin/reset-all').then(function() {
            self.$store.commit('toast/SHOW_TOAST', { message: '所有用户等级已重置', type: 'success' });
          }).catch(function(err) {
            console.error('重置等级失败:', err);
            self.$store.commit('toast/SHOW_TOAST', { message: '重置等级失败', type: 'error' });
          });
        }
      }).catch(function() {});
    },
    loadGroupList: function() {
      var self = this;
      api.get('/admin/groups').then(function(response) {
        self.groupList = response.data.data || [];
      }).catch(function() {
        self.groupList = [];
      });
    },
    showClearChat: function() {
      this.clearChatRoom = 'public';
      this.showClearChatModal = true;
      this.loadGroupList();
    },
    confirmClearChat: function() {
      var self = this;
      self.clearChatLoading = true;
      api.post('/admin/clear-chat', { room: self.clearChatRoom }).then(function(response) {
        self.$store.commit('toast/SHOW_TOAST', { message: response.data.message, type: 'success' });
        self.showClearChatModal = false;
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '清除聊天记录失败';
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      }).finally(function() {
        self.clearChatLoading = false;
      });
    },
    loadAdminLogs: function() {
      var self = this;
      self.logsLoading = true;
      api.get('/admin/logs', { params: { page: self.logsPage, limit: self.logsLimit } }).then(function(response) {
        var data = response.data.data;
        if (self.logsPage === 1) {
          self.adminLogs = data.logs;
        } else {
          self.adminLogs = self.adminLogs.concat(data.logs);
        }
        self.logsTotal = data.total;
        self.logsLoading = false;
      }).catch(function() {
        self.logsLoading = false;
      });
    },
    loadMoreLogs: function() {
      this.logsPage++;
      this.loadAdminLogs();
    },
    getLogActionLabel: function(action) {
      var labels = {
        disable_user: '封禁用户',
        enable_user: '解禁用户',
        edit_user: '编辑用户',
        delete_user: '删除用户',
        send_broadcast: '发送广播',
        clear_public_chat: '清除公共聊天',
        clear_group_chat: '清除群组聊天',
        reset_levels: '重置等级',
        set_officer: '设为班干',
        remove_officer: '移除班干',
        update_officer_perms: '更新班干权限'
      };
      return labels[action] || action;
    },
    getLogActionClass: function(action) {
      if (action.indexOf('disable') >= 0 || action.indexOf('delete') >= 0 || action.indexOf('clear') >= 0) return 'log-danger';
      if (action.indexOf('enable') >= 0 || action.indexOf('edit') >= 0) return 'log-warning';
      return 'log-info';
    },
    // 重置用户密码（管理员）：后端生成临时密码并展示给管理员
    resetUserPassword: function(user) {
      var self = this;
      if (!user || !user.id) return;
      self.$modal.confirm({
        title: '重置密码',
        message: '确定重置「' + (user.real_name || user.net_name || user.user_id) + '」的密码？将生成一个临时密码。'
      }).then(function(ok) {
        if (!ok) return;
        api.post('/admin/users/' + user.id + '/reset-password', {}).then(function(res) {
          var d = (res.data && res.data.data) || {};
          self.tempPasswordInfo = {
            name: d.real_name || user.real_name || user.net_name,
            userId: d.user_id || user.user_id,
            password: d.temp_password || ''
          };
          self.showTempPassword = true;
        }).catch(function(err) {
          self.$store.commit('toast/SHOW_TOAST', {
            message: (err.response && err.response.data && err.response.data.message) || '重置失败',
            type: 'error'
          });
        });
      }).catch(function() {});
    },
    // 复制临时密码到剪贴板
    copyTempPassword: function() {
      var self = this;
      var txt = self.tempPasswordInfo.password || '';
      if (!txt) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '已复制新密码', type: 'success' });
        }).catch(function() {
          self.$store.commit('toast/SHOW_TOAST', { message: '复制失败，请手动记录', type: 'warning' });
        });
      } else {
        self.$store.commit('toast/SHOW_TOAST', { message: '当前浏览器不支持自动复制，请手动记录', type: 'warning' });
      }
    },
    batchToggleBrowser: function(enabled) {
      var self = this;
      if (self.selectedUsers.length === 0) {
        self.$store.commit('toast/SHOW_TOAST', { message: '请先选择用户', type: 'warning' });
        return;
      }
      api.post('/admin/ai-settings/batch-browser', { user_ids: self.selectedUsers, enabled: enabled }).then(function() {
        for (var i = 0; i < self.users.length; i++) {
          if (self.selectedUsers.indexOf(self.users[i].user_id) !== -1) {
            if (!self.users[i].info) self.$set(self.users[i], 'info', {});
            self.$set(self.users[i].info, 'browser_enabled', enabled);
          }
        }
        for (var j = 0; j < self.allUsersFetched.length; j++) {
          if (self.selectedUsers.indexOf(self.allUsersFetched[j].user_id) !== -1) {
            if (!self.allUsersFetched[j].info) self.$set(self.allUsersFetched[j], 'info', {});
            self.$set(self.allUsersFetched[j].info, 'browser_enabled', enabled);
          }
        }
        self.selectedUsers = [];
        self.$store.commit('toast/SHOW_TOAST', { message: (enabled ? '开启' : '关闭') + '超能岛浏览器成功', type: 'success' });
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '批量操作失败', type: 'error' });
      });
    },
    // ======== Weather Alert ========
    loadWeatherSchedules: function() {
      var self = this;
      api.get('/admin/weather-alert/settings').then(function(res) {
        self.weatherSchedules = res.data.data.schedules || [];
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '加载天气设置失败', type: 'error' });
      });
    },
    addWeatherSchedule: function() {
      var self = this;
      if (!self.newScheduleTime) {
        self.$store.commit('toast/SHOW_TOAST', { message: '请选择时间', type: 'warning' });
        return;
      }
      api.post('/admin/weather-alert/settings', { schedule_time: self.newScheduleTime }).then(function(res) {
        self.weatherSchedules.push(res.data.data);
        self.newScheduleTime = '';
        self.$store.commit('toast/SHOW_TOAST', { message: '添加成功', type: 'success' });
      }).catch(function(err) {
        self.$store.commit('toast/SHOW_TOAST', { message: (err.response && err.response.data && err.response.data.message) || '添加失败', type: 'error' });
      });
    },
    deleteWeatherSchedule: function(id) {
      var self = this;
      api.delete('/admin/weather-alert/settings/' + id).then(function() {
        self.weatherSchedules = self.weatherSchedules.filter(function(s) { return s.id !== id; });
        self.$store.commit('toast/SHOW_TOAST', { message: '已删除', type: 'success' });
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '删除失败', type: 'error' });
      });
    },
    toggleWeatherSchedule: function(schedule) {
      var self = this;
      var enabled = !schedule.enabled;
      api.patch('/admin/weather-alert/settings/' + schedule.id, { enabled: enabled }).then(function() {
        self.$set(schedule, 'enabled', enabled);
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '操作失败', type: 'error' });
      });
    },
    checkWeatherNow: function() {
      var self = this;
      self.weatherCheckResult = null;
      api.get('/admin/weather-alert/check').then(function(res) {
        self.weatherCheckResult = res.data.data;
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '天气检查失败', type: 'error' });
      });
    },
    broadcastWeatherAlert: function() {
      var self = this;
      if (!self.weatherCheckResult) return;
      var data = self.weatherCheckResult;
      var alertType = 'both';
      if (data.has_rain && !data.has_warning) alertType = 'rain';
      else if (!data.has_rain && data.has_warning) alertType = 'warning';
      api.post('/admin/weather-alert/broadcast', {
        alert_type: alertType,
        rain_text: data.rain_text || '',
        warnings: data.warnings || []
      }).then(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '天气提醒已广播', type: 'success' });
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '广播失败', type: 'error' });
      });
    },

    // ======== App Control ========
    loadAppControl: function() {
      var self = this;
      self.appControlLoading = true;
      api.get('/admin/app-control').then(function(res) {
        self.appControlApps = res.data.data.apps || [];
      }).catch(function() {
        self.$store.commit('toast/SHOW_TOAST', { message: '加载应用管控状态失败', type: 'error' });
      }).finally(function() {
        self.appControlLoading = false;
      });
      self.loadLockScreen();
      self.loadExperimentalFeatures();
    },
    loadExperimentalFeatures: function() {
      var self = this;
      self.experimentalLoading = true;
      api.get('/admin/experimental-features').then(function(res) {
        var features = (res.data && res.data.data && res.data.data.features) || {};
        self.experimentalFeatures = [
          { id: 'appOpen', name: '应用打开动画', description: '从桌面图标展开进入应用（真机可能掉帧）', enabled: !!features.appOpen },
          { id: 'appClose', name: '应用关闭动画', description: '返回桌面时收缩回图标位置', enabled: !!features.appClose },
          { id: 'appSwitch', name: '应用切换动画', description: '应用之间前进/后退的侧滑过渡', enabled: !!features.appSwitch },
          { id: 'packetSkin', name: '红包皮肤', description: '自定义红包封面，聊天与钱包装扮页', enabled: !!features.packetSkin },
          { id: 'profileSkin', name: '个人资料皮肤', description: '自定义个人主页配色与形状', enabled: !!features.profileSkin }
        ];
      }).catch(function() {
        // 加载失败时按全部关闭处理，不打扰管理员
        self.experimentalFeatures = [];
      }).finally(function() {
        self.experimentalLoading = false;
      });
    },
    toggleExperimentalFeature: function(item) {
      var self = this;
      var payload = {};
      self.experimentalFeatures.forEach(function(f) { payload[f.id] = !!f.enabled; });
      payload[item.id] = !item.enabled;
      api.put('/admin/experimental-features', { features: payload }).then(function() {
        item.enabled = !item.enabled;
        self.$store.commit('toast/SHOW_TOAST', {
          message: item.name + (item.enabled ? ' 已开启' : ' 已关闭'),
          type: 'success'
        });
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '操作失败';
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    loadLockScreen: function() {
      var self = this;
      api.get('/admin/lock-screen').then(function(res) {
        self.lockScreenEnabled = res.data.data.enabled !== false;
      }).catch(function() {
        // 加载失败时保持默认开启，不打扰管理员
      });
    },
    toggleLockScreen: function() {
      var self = this;
      var newEnabled = !self.lockScreenEnabled;
      api.put('/admin/lock-screen', { enabled: newEnabled }).then(function() {
        self.lockScreenEnabled = newEnabled;
        self.$store.commit('toast/SHOW_TOAST', {
          message: newEnabled ? '锁屏功能已开启' : '锁屏功能已关闭',
          type: 'success'
        });
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '操作失败';
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    },
    toggleAppControl: function(app) {
      var self = this;
      // 受保护应用不允许禁用（后端也会校验）：settings / 管控中心 admin
      if (app.protected && app.enabled) {
        self.$store.commit('toast/SHOW_TOAST', { message: app.label + '不允许禁用', type: 'warning' });
        return;
      }
      var newEnabled = !app.enabled;
      api.put('/admin/app-control/' + app.name, { enabled: newEnabled }).then(function() {
        app.enabled = newEnabled;
        // 清除路由守卫的应用管控缓存，确保下次路由跳转获取最新状态
        if (self.$router && self.$router.clearAppControlCache) {
          self.$router.clearAppControlCache();
        }
        self.$store.commit('toast/SHOW_TOAST', {
          message: newEnabled ? (app.label + ' 已启用') : (app.label + ' 已禁用'),
          type: 'success'
        });
      }).catch(function(err) {
        var msg = (err.response && err.response.data && err.response.data.message) || '操作失败';
        self.$store.commit('toast/SHOW_TOAST', { message: msg, type: 'error' });
      });
    }
  }
};
</script>

<style scoped>
/* ====== Base Layout ====== */
.admin-page {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  min-width: 0;
  min-height: 0;
  --text-secondary: var(--ci-secondary-text);
  font-size: 15px;
  line-height: 1.5;
  background: var(--bg-color);
}

.admin-sidebar {
  position: relative;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  min-height: 0;
  /* 与聊天、设置侧栏共用同一宽度令牌（248px）。管理页 12 个 tab 最长 5 个字，
     248px 足够；再宽只会挤压内容区——1000px 窗口下 320px 侧栏只剩 680px，
     用户表格的操作列会被迫折行。 */
  width: var(--ios27-sidebar-width, 248px);
  background: var(--ci-sidebar-bg);
  border-right: 1px solid var(--ci-divider);
}
/* 搜索框与 44px 返回球同排（顶部 12px）：248 − 68 − 12 = 168px，
   输入区仍有约 120px，「搜索功能」不会被截断（与设置页同一套几何）。 */
.admin-nav { min-height: 64px; padding: calc(12px + env(safe-area-inset-top, 0px)) 12px 4px calc(16px + env(safe-area-inset-left, 0px)); }
.admin-nav-search { position: absolute; z-index: 21; top: calc(12px + env(safe-area-inset-top, 0px)); left: calc(68px + env(safe-area-inset-left, 0px)); right: 12px; display: flex; align-items: center; box-sizing: border-box; height: var(--ios27-sidebar-search-height, 44px); padding: 0 12px; border: 1px solid var(--ci-glass-border); border-radius: var(--radius-pill); background: var(--ci-glass-fill); -webkit-backdrop-filter: blur(var(--ci-glass-blur)); backdrop-filter: blur(var(--ci-glass-blur)); }
.admin-nav-search i { margin-right: 8px; color: var(--ci-secondary-text); font-size: 15px; }
.admin-nav-search input { flex: 1; width: 0; min-width: 0; height: 42px; padding: 0; border: 0; background: transparent; color: var(--text-primary); font: inherit; font-size: 15px; }
.admin-nav-search input::placeholder { color: var(--ci-secondary-text); opacity: 1; }
.admin-nav-search input::-webkit-search-cancel-button { display: none; }
.admin-nav >>> .anb-spacer { display: none; }
.admin-nav >>> .anb-back { position: absolute; top: 12px; left: 16px; width: 44px; height: 44px; min-width: 44px; min-height: 44px; padding: 0; }
.admin-nav >>> .anb-title-pill {
  position: static; transform: none; max-width: none; height: 44px;
  padding: 0; border: 0; background: transparent; box-shadow: none;
  -webkit-backdrop-filter: none; backdrop-filter: none;
}
/* 与其他应用统一：导航标题 = AppNavBar 规格（body 字号 / 600），不再大字 */
.admin-nav >>> .anb-title { font-size: 26px; line-height: 32px; font-weight: 700; }

/* ====== Tabs ====== */
.admin-tabs {
  display: flex;
  gap: 0;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  padding: 0 12px 20px;
  background: transparent;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
}

.admin-tabs::-webkit-scrollbar {
  display: none;
}

.admin-tab {
  padding: 8px 12px;
  margin-bottom: 4px;
  min-height: 48px;
  font-size: 15px;
  color: var(--text-primary);
  border: 0;
  border-radius: var(--ci-radius-row);
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard);
  white-space: nowrap;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
}

.admin-tab.active {
  color: var(--ci-link-text);
  background: var(--ci-sidebar-selected);
  font-weight: 600;
}

/* 与设置页侧栏同一套图标语言：28px 圆角瓦片、白色图标、按功能分配色相 */
.admin-tab-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin-right: 12px;
  border-radius: var(--radius-sm);
  background: var(--ci-action-fill);
  box-shadow: inset 0 0.5px 0 rgba(255, 255, 255, 0.28);
  color: #fff;
  font-size: 13px;
  flex-shrink: 0;
}

.admin-tab-icon-xueyuan { background: #f0a020; }
.admin-tab-icon-permissions { background: #248a3d; }
.admin-tab-icon-announcements { background: #ff3b30; }
.admin-tab-icon-broadcast { background: #6854ce; }
.admin-tab-icon-big_text { background: #c2456f; }
.admin-tab-icon-server { background: #5b6474; }
.admin-tab-icon-relay { background: #248d97; }
.admin-tab-icon-resources { background: #0b7fab; }
.admin-tab-icon-weather { background: #6b7fd7; }
.admin-tab-icon-app_control { background: #16a085; }
.admin-tab-icon-logs { background: #8e7cc3; }

/* 窄容器下标签省略而不是撑破胶囊 */
.admin-tab-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 与聊天/设置侧栏同一套反馈：悬停铺一层浅填充，按下加深；选中行保持胶囊色不被覆盖 */
.admin-tab:hover:not(.active) {
  background: var(--ios27-fill-quaternary, rgba(116, 116, 128, 0.08));
}

.admin-tab:active {
  background: var(--ios27-fill-tertiary, rgba(118, 118, 128, 0.12));
}

/* ====== Content Area ====== */
.admin-content {
  flex: 1;
  overflow-y: auto;
  min-width: 0;
  padding: 24px;
  min-height: 0;
  /* 触摸滚动：本容器只负责纵向手势，横向手势留给表格 wrapper。
     注意：真正「吞掉」纵向手势的不是 touch-action，而是 global.scss 里
     全局 * { overscroll-behavior-y: contain } —— 见 .data-table-wrapper 处说明。 */
  touch-action: pan-y;
  -webkit-overflow-scrolling: touch;
}

.admin-section {
  max-width: 1100px;
  margin: 0 auto;
}

/* AI 用量：给仪表盘小组件一个确定高度（组件内部 height:100%） */
.ai-usage-wrap {
  height: 440px;
  max-width: 640px;
}
.ai-usage-wrap--wallet {
  height: 420px;
  margin-top: 16px;
}

/* AI 模型标签页内的分区标题（模型列表 / 价格规则） */
.ai-panel-divider {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 28px 0 14px;
  padding-top: 18px;
  border-top: 1px solid var(--separator-color);
  font-size: var(--font-size-body);
  font-weight: 600;
  color: var(--text-primary);
}

/* ====== Section Toolbar ====== */
.section-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
  flex-wrap: wrap;
  gap: 12px;
}

.toolbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.toolbar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.toolbar-actions-row {
  justify-content: flex-start;
}

/* 内容区工具栏与顶部导航搜索框共用同一套玻璃材质，避免实心块显得过重。 */
.search-input {
  width: 224px;
  max-width: 100%;
  height: 44px;
  box-sizing: border-box;
  padding: 0 14px;
  border: 1px solid var(--ci-glass-border, var(--border-color));
  border-radius: var(--radius-pill);
  font-size: 15px;
  color: var(--text-primary);
  background: var(--ci-glass-fill, var(--card-bg));
  box-shadow: var(--ci-glass-shadow, none);
  -webkit-backdrop-filter: blur(var(--ci-glass-blur, 18px));
  backdrop-filter: blur(var(--ci-glass-blur, 18px));
  transition: border-color var(--duration-fast) var(--ease-standard);
}

.search-input:focus { outline: none; }

.filter-select {
  height: 44px;
  box-sizing: border-box;
  padding: 0 30px 0 12px;
  border: 1px solid var(--ci-glass-border, var(--border-color));
  border-radius: var(--radius-md);
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  background-color: var(--ci-glass-fill, var(--card-bg));
  box-shadow: var(--ci-glass-shadow, none);
  -webkit-backdrop-filter: blur(var(--ci-glass-blur, 18px));
  backdrop-filter: blur(var(--ci-glass-blur, 18px));
  -webkit-appearance: none;
  appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%23999' d='M6 8L1 3h10z'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 10px center;
  cursor: pointer;
}

.filter-select:focus { outline: none; }

.filter-select-sm {
  height: 44px;
  box-sizing: border-box;
  padding: 0 28px 0 10px;
  border: 1px solid var(--ci-glass-border, var(--border-color));
  border-radius: var(--radius-sm);
  font-size: var(--font-size-caption);
  color: var(--text-primary);
  background-color: var(--ci-glass-fill, var(--card-bg));
  box-shadow: var(--ci-glass-shadow, none);
  -webkit-backdrop-filter: blur(var(--ci-glass-blur, 18px));
  backdrop-filter: blur(var(--ci-glass-blur, 18px));
  -webkit-appearance: none;
  appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%23999' d='M6 8L1 3h10z'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 8px center;
  cursor: pointer;
}

/* ====== Data Table (iOS Inset Grouped) ====== */
.data-table-wrapper {
  overflow-x: auto;
  /* overflow-x:auto 使本元素成为「滚动容器」；纵向没有可滚动范围时，
     触摸手势必须向父级 .admin-content 做链式滚动（scroll chaining）。
     而 global.scss 的 * { overscroll-behavior-y: contain } 会掐断这条链 →
     手指落在表格上完全滑不动，落在内容区留白（32px 内边距，命中 .admin-content）
     上却能正常滑。这正是「列表划不动、滑边缘可以」的根因。
     实测（Chrome 153 触摸模拟，768×1024）：contain 时中间 0px / 边缘 +741px；
     本行改为 auto 后中间 +733px。 */
  overscroll-behavior-y: auto;
  touch-action: pan-x pan-y;
  border-radius: var(--ci-radius-group);
  background: var(--card-bg);
  border: 0.5px solid var(--separator-color);
  box-shadow: var(--shadow-sm);
}

.data-table {
  width: 100%;
  border-collapse: collapse;
}

.data-table th {
  padding: 12px 16px;
  text-align: left;
  font-size: 13px;
  font-weight: var(--font-weight-semibold);
  color: var(--text-secondary);
  background: var(--bg-color);
  border-bottom: 0.5px solid var(--separator-color);
  position: sticky;
  top: 0;
  z-index: 1;
}

.data-table td {
  padding: 12px 16px;
  font-size: 14px;
  color: var(--text-primary);
  border-bottom: 0.5px solid var(--separator-color);
  vertical-align: middle;
}

.data-table tr:last-child td {
  border-bottom: none;
}

/* Zebra striping */
.data-table tbody tr.row-even {
  background: var(--bg-color);
}

/* Hover effect */
.data-table tbody tr:not(.detail-row):hover {
  background: rgba(var(--primary-rgb), 0.04);
  cursor: pointer;
}

.data-table tbody tr.expanded-row {
  background: rgba(var(--primary-rgb), 0.06);
}

.col-checkbox {
  width: 40px;
  text-align: center;
}

.col-checkbox input[type="checkbox"] {
  width: 16px;
  height: 16px;
  cursor: pointer;
  accent-color: var(--primary-color);
}

/* Status & Role Badges */
.status-badge {
  display: inline-block;
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  font-size: var(--font-size-caption);
  font-weight: 500;
}

.status-badge.active {
  background: rgba(var(--success-rgb), 0.1);
  color: var(--success-color);
}

.status-badge.disabled {
  background: rgba(var(--danger-rgb), 0.1);
  color: var(--danger-color);
}

.role-badge {
  display: inline-block;
  padding: 3px 10px;
  border-radius: var(--radius-sm);
  font-size: var(--font-size-caption);
  font-weight: 500;
}

.gender-badge {
  display: inline-block;
  padding: 3px 10px;
  border-radius: var(--radius-sm);
  font-size: var(--font-size-caption);
  font-weight: 500;
}
.gender-badge.male {
  background: rgba(var(--primary-rgb), 0.1);
  color: var(--info-color);
}
.gender-badge.female {
  background: rgba(175, 82, 222, 0.1);
  color: var(--accent-ai);
}
.gender-badge.unknown {
  background: rgba(156, 163, 175, 0.1);
  color: var(--text-tertiary);
}
.role-badge.admin-badge {
  background: rgba(var(--warning-rgb), 0.12);
  color: var(--warning-color);
  border: 1px solid rgba(var(--warning-rgb), 0.2);
}
.role-badge.user-badge {
  background: rgba(156, 163, 175, 0.1);
  color: var(--text-tertiary);
  border: 1px solid rgba(156, 163, 175, 0.1);
}
.protected-hint {
  font-size: var(--font-size-caption);
  color: var(--warning-color);
  display: flex;
  align-items: center;
  gap: 4px;
}
.perm-tag {
  display: inline-block;
  padding: 2px 8px;
  border-radius: var(--radius-xs);
  font-size: var(--font-size-caption2);
  background: rgba(var(--primary-rgb), 0.08);
  color: var(--info-color);
  margin: 2px 4px 2px 0;
  border: 1px solid rgba(var(--primary-rgb), 0.12);
}
.detail-actions-row {
  display: flex;
  gap: 8px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 0.5px solid var(--separator-color);
}
.btn-danger {
  background: var(--danger-color) !important;
}
.btn-danger:hover:not(:disabled) {
  background: rgba(var(--danger-rgb), 0.85) !important;
}

.action-cell {
  display: flex;
  gap: 6px;
}

/* Keep the users table readable at the 960px tablet width without shrinking
   labels into vertical text. The cell remains part of the table formatting
   context; only its inner action group lays out buttons. */
.users-table {
  table-layout: fixed;
  min-width: 660px;
}
.users-col-check { width: 44px; }
.users-col-id { width: 100px; }
.users-col-real { width: 80px; }
.users-col-role { width: 64px; }
.users-col-status { width: 68px; }
.users-col-actions { width: 144px; }
.users-table th,
.users-table td { padding: 12px 10px; }
.users-table th { white-space: nowrap; }
.users-table .col-checkbox { padding: 0; }
.users-select {
  display: inline-flex;
  width: 44px;
  min-height: 44px;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.users-table .users-select input[type="checkbox"] {
  width: 20px;
  height: 20px;
  min-width: 20px;
  min-height: 20px;
  margin: 0;
}
.users-value {
  min-width: 0;
  overflow-wrap: break-word;
  word-break: break-word;
}
.users-table .action-cell { display: table-cell; }
.users-actions {
  display: grid;
  grid-template-columns: minmax(44px, 1fr) minmax(72px, 1fr);
  gap: 6px;
  align-items: center;
}
.users-table .table-btn { white-space: nowrap; }
.users-table .role-badge,
.users-table .status-badge { white-space: nowrap; padding: 4px 8px; }

.table-btn {
  padding: 5px 12px;
  min-height: 44px;
  border: none;
  border-radius: var(--radius-sm);
  font-size: var(--font-size-caption);
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  background: var(--bg-color);
  color: var(--text-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.table-btn.sm {
  padding: 4px 10px;
  min-height: 44px;
  font-size: var(--font-size-caption2);
}

.table-btn:hover {
  background: var(--border-color);
}

.table-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.table-btn.disable {
  background: rgba(var(--warning-rgb), 0.1);
  color: var(--warning-color);
}

.table-btn.enable {
  background: rgba(var(--success-rgb), 0.1);
  color: var(--success-color);
}

.table-btn.danger {
  background: rgba(var(--danger-rgb), 0.1);
  color: var(--danger-color);
}

.table-btn.danger:hover {
  background: rgba(var(--danger-rgb), 0.2);
}

.table-btn.edit {
  background: rgba(var(--primary-rgb), 0.1);
  color: var(--primary-color);
}

.table-btn.edit:hover {
  background: rgba(var(--primary-rgb), 0.2);
}

/* Detail Row */
.detail-row td {
  padding: 0 !important;
  border-bottom: none !important;
}

.user-detail-panel {
  padding: 16px 20px;
  background: rgba(var(--primary-rgb), 0.03);
  animation: slideDown 0.2s ease;
}

@keyframes slideDown {
  from { opacity: 0; transform: translateY(-8px); }
  to { opacity: 1; transform: translateY(0); }
}

.detail-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 12px;
  margin-bottom: 12px;
}

.detail-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.detail-label {
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}

.detail-value {
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--text-primary);
}

.edit-detail-btn {
  margin-top: 4px;
}

/* Load More */
.load-more-wrap {
  text-align: center;
  padding: 16px 0;
  border-top: 0.5px solid var(--separator-color);
}

.load-more-btn {
  padding: 8px 24px;
  min-height: 44px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  background: var(--card-bg);
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: border-color var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.load-more-btn:hover {
  border-color: var(--primary-color);
  color: var(--primary-color);
}

.load-more-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

/* ====== Loading State ====== */
.loading-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 20px;
  gap: 16px;
}

.spinner {
  width: 36px;
  height: 36px;
  border: 3px solid var(--border-color);
  border-top-color: var(--primary-color);
  border-radius: 50%;
  animation: spin 0.8s var(--ease-standard) infinite;
}

.loading-container p {
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  margin: 0;
}

/* ====== Empty State ====== */
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 20px;
  background: var(--card-bg);
  border-radius: var(--radius-lg);
}

.empty-icon {
  font-size: 48px;
  color: var(--border-color);
  margin-bottom: 12px;
}

.empty-text {
  color: var(--text-secondary);
  font-size: var(--font-size-body);
  margin: 0;
}

.td-truncate {
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.post-type-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: var(--radius-md);
  font-size: var(--font-size-caption);
  font-weight: 500;
}
.post-type-badge.forum { background: rgba(var(--primary-rgb), 0.15); color: var(--info-color); }
.post-type-badge.food { background: rgba(var(--warning-rgb), 0.15); color: var(--warning-color); }
.post-type-badge.hot { background: rgba(var(--danger-rgb), 0.15); color: var(--danger-color); }
.post-type-badge.poll { background: rgba(88, 86, 214, 0.15); color: var(--accent-resource); }
.post-type-badge.survey { background: rgba(var(--success-rgb), 0.15); color: var(--success-color); }

.load-more-container {
  display: flex;
  justify-content: center;
  padding: 16px 0;
}

.modal-card-lg {
  max-width: 720px;
  width: 90vw;
}

.chat-msg-list {
  max-height: 400px;
  overflow-y: auto;
  padding: 8px 0;
}

.chat-msg-item {
  padding: 8px 12px;
  border-bottom: 0.5px solid var(--separator-color);
}

.chat-msg-item:last-child {
  border-bottom: none;
}

.chat-msg-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.chat-msg-sender {
  font-weight: 600;
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}

.chat-msg-time {
  font-size: var(--font-size-caption2);
  color: var(--text-secondary);
}

.chat-msg-content {
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  word-break: break-word;
  line-height: 1.5;
}

.sub-section {
  margin-top: 20px;
}

.count-badge {
  display: inline-block;
  background: var(--ci-action-fill);
  color: var(--card-bg);
  font-size: var(--font-size-caption);
  padding: 1px 8px;
  border-radius: var(--radius-md);
  margin-left: 6px;
  font-weight: var(--font-weight-regular);
}

/* ====== Action Buttons ====== */
.action-btn {
  padding: 8px 16px;
  min-height: 44px;
  border: none;
  border-radius: var(--radius-pill);
  font-size: 14px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  background: var(--ci-action-fill);
  color: #fff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
  white-space: nowrap;
}

.action-btn:hover:not(:disabled) {
  background: var(--primary-hover);
}

.action-btn:active:not(:disabled) {
  transform: scale(0.97);
  opacity: 0.7;
}

.action-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.danger-btn {
  background: var(--danger-color) !important;
}

.danger-btn:hover {
  opacity: 0.9 !important;
}

/* 分组按钮：将标签 + 开/关组合为一个紧凑单元 */
.btn-group {
  display: inline-flex;
  align-items: center;
  gap: 0;
  border-radius: var(--radius-md);
  overflow: hidden;
  border: 1px solid var(--border-color);
}
.btn-group .action-btn {
  border-radius: 0;
  min-height: 38px;
  padding: 6px 12px;
  font-size: var(--font-size-xs);
  border-right: 1px solid var(--border-color);
}
.btn-group .action-btn:last-child {
  border-right: none;
}
.btn-group-label {
  background: var(--bg-color) !important;
  color: var(--text-secondary) !important;
  cursor: default !important;
  font-weight: var(--font-weight-medium) !important;
}
.btn-group-label:active {
  transform: none !important;
}

.relay-status-panel {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  padding: 16px;
}
.relay-info-card {
  background: var(--card-bg);
  border-radius: var(--radius-md);
  padding: 16px;
  border: 1px solid var(--border-color);
}
.relay-info-label {
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
  margin-bottom: 8px;
}
.relay-info-value {
  font-size: var(--font-size-callout);
  font-weight: 600;
  color: var(--text-primary);
  word-break: break-all;
}
.status-active {
  color: var(--success-color);
}
.text-muted {
  color: var(--text-secondary);
}
.relay-sync-section {
  margin-top: 16px;
}
.sync-result-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.sync-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  background: rgba(var(--success-rgb), 0.1);
  border-radius: var(--radius-sm);
  font-size: var(--font-size-sm);
  color: var(--success-color);
  font-weight: 500;
}
.sync-state-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 8px;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}
.relay-actions {
  margin-top: 20px;
  display: flex;
  gap: 12px;
}
.peer-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.peer-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  background: var(--bg-color);
  border-radius: var(--radius-sm);
  font-size: var(--font-size-sm);
}
.peer-name {
  font-weight: 500;
}
.status-pending {
  color: var(--warning-color);
  font-size: var(--font-size-caption);
}
.status-inactive {
  color: var(--danger-color);
  font-size: var(--font-size-caption);
}

/* ====== Broadcast ====== */
.broadcast-form {
  background: var(--card-bg);
  border-radius: var(--radius-lg);
  padding: 24px;
  margin-bottom: 24px;
}

.sub-title {
  font-size: var(--font-size-callout);
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 12px;
}

.perm-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.perm-desc {
  font-size: var(--font-size-sm);
  color: var(--text-tertiary);
  margin-bottom: 16px;
}

.perm-empty {
  text-align: center;
  padding: 40px 20px;
  color: var(--text-tertiary);
}

.perm-empty i {
  font-size: 32px;
  margin-bottom: 12px;
  display: block;
  opacity: 0.4;
}

.officer-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.officer-card {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  padding: 16px;
}

.officer-info {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.officer-avatar {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-md);
  background: var(--primary-lighter);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--primary-color);
  font-size: var(--font-size-callout);
}

.officer-name {
  font-weight: 600;
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  display: flex;
  align-items: center;
  gap: 6px;
}

.officer-title-badge {
  font-size: var(--font-size-caption2);
  font-weight: 500;
  padding: 1px 8px;
  border-radius: var(--radius-md);
  background: rgba(var(--primary-rgb), 0.15);
  color: var(--info-color);
  white-space: nowrap;
}

.officer-id {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.officer-perm-count {
  font-size: var(--font-size-caption2);
  color: var(--text-secondary);
  margin-top: 2px;
}

.officer-perms {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}

.perm-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  font-size: var(--font-size-caption);
  background: var(--bg-color);
  color: var(--text-tertiary);
  border: 1px solid var(--border-color);
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard);
}

.perm-tag.active {
  background: var(--primary-lighter);
  color: var(--primary-color);
  border-color: var(--primary-color);
}

.perm-tag.editing {
  cursor: pointer;
}

.perm-tag.editing:hover {
  box-shadow: var(--shadow-sm);
}

.perm-tag.selectable {
  cursor: pointer;
}

.perm-tag.selectable:hover {
  border-color: var(--primary-color);
}

.perm-select-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ann-admin-form {
  margin-bottom: 16px;
}

/* 公告管理双列：横屏平板（真实姿态）下表单左、已发布右，不用来回滚 */
.ann-admin-cols { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0; }
.ann-admin-side .sub-title { margin-top: 24px; }
@media (orientation: landscape) and (min-width: 1000px) {
  .ann-admin-cols { grid-template-columns: minmax(340px, 2fr) 3fr; gap: 28px; align-items: start; }
  .ann-admin-form { margin-bottom: 0; }
  .ann-admin-side .sub-title { margin-top: 0; }
}

.ann-admin-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ann-admin-item {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  padding: 14px;
}

.ann-admin-item.pinned {
  border-color: var(--primary-color);
}

.ann-admin-item-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}

.ann-admin-item-badges {
  display: flex;
  gap: 6px;
}

/* ── 公告徽标：Admin 里此前只有类名没有样式，一直是裸文本 ── */
.ann-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 9px;
  border-radius: var(--radius-sm);
  font-size: var(--font-size-caption);
  line-height: 18px;
  font-weight: 600;
  border: 1px solid var(--separator-color);
  color: var(--text-secondary);
  background: var(--bg-color);
}
.ann-badge.notice-badge {
  color: var(--primary-color);
  border-color: rgba(var(--primary-rgb), 0.35);
  background: rgba(var(--primary-rgb), 0.08);
}
.ann-badge.hw-badge {
  color: var(--warning-color);
  border-color: rgba(var(--warning-rgb), 0.35);
  background: rgba(var(--warning-rgb), 0.08);
}
.ann-badge.pin-badge {
  color: var(--danger-color);
  border-color: rgba(var(--danger-rgb), 0.35);
  background: rgba(var(--danger-rgb), 0.08);
}
/* 活动页引用徽标：进行中绿 / 已结束灰 / 注册表缺失红 */
.ann-badge.qp-badge-live {
  color: var(--success-color);
  border-color: rgba(var(--success-rgb), 0.35);
  background: rgba(var(--success-rgb), 0.08);
}
.ann-badge.qp-badge-ended {
  color: var(--text-tertiary);
  border-color: var(--separator-color);
  background: var(--bg-color);
}
.ann-badge.qp-badge-missing {
  color: var(--danger-color);
  border-color: rgba(var(--danger-rgb), 0.35);
  background: rgba(var(--danger-rgb), 0.08);
}

/* 表单字段下的浅灰说明与计数 */
.ann-field-hint {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  margin: 4px 0 0;
}

/* 活动页多选 chips：一公告可挂多个活动页 */
.qp-pick-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.qp-pick-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 4px 14px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background: var(--card-bg);
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  cursor: pointer;
  transition: transform var(--duration-fast) var(--ease-standard),
              border-color var(--duration-fast) var(--ease-standard),
              color var(--duration-fast) var(--ease-standard);
}
.qp-pick-chip:active { transform: scale(0.96); }
.qp-pick-chip.selected {
  color: var(--primary-color);
  border-color: rgba(var(--primary-rgb), 0.4);
  background: rgba(var(--primary-rgb), 0.08);
  font-weight: 600;
}

/* 选人器：搜索 + 可滚动名单（一个班约几十人） */
.ann-audience-pick { margin-top: 8px; }
.ann-audience-classes { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.ann-audience-class { margin-right: 6px; opacity: 0.72; font-variant-numeric: tabular-nums; }
.ann-audience-real { margin-left: 6px; opacity: 0.62; font-size: 0.92em; }
.ann-audience-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-height: 200px;
  overflow-y: auto;
  padding: 8px;
  margin-top: 8px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background: var(--bg-color);
}

/* 已读名单弹窗：已读 | 未读 两列 */
.reads-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.reads-col { min-width: 0; max-height: 300px; overflow-y: auto; }

/* 截止时间输入 */
.ann-deadline-input {
  min-height: 36px;
  padding: 4px 10px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background: var(--card-bg);
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-sm);
}

.ann-admin-item-time {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.ann-admin-item-title {
  font-weight: 600;
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  margin-bottom: 4px;
}

.ann-admin-item-content {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  white-space: pre-wrap;
  word-break: break-word;
  margin-bottom: 10px;
}

.ann-admin-item-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 8px;
  border-top: 0.5px solid var(--separator-color);
}

.ann-admin-item-author {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.ann-admin-item-actions {
  display: flex;
  gap: 6px;
}

.officer-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}

.broadcast-input {
  width: 100%;
  padding: 12px 14px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  background: var(--bg-color);
  resize: vertical;
  margin-bottom: 12px;
  font-family: inherit;
}

.broadcast-input:focus { outline: none; }

/* ====== 大字广播 ====== */
.bt-char-count {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  text-align: right;
  margin: -8px 0 12px;
}

.bt-field {
  margin-bottom: 16px;
}

.bt-row {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
}

.bt-field-flex {
  flex: 1;
  min-width: 140px;
}

.bt-label {
  display: block;
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 8px;
}

.bt-hint {
  font-weight: 400;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.bt-chip-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.bt-chip {
  padding: 6px 14px;
  min-height: 36px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background: var(--bg-color);
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  cursor: pointer;
  transition: color var(--duration-fast) var(--ease-standard), background-color var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard);
}

.bt-chip:hover {
  border-color: var(--primary-color);
}

.bt-chip.active {
  background: var(--ci-action-fill);
  border-color: var(--primary-color);
  color: #fff;
}

.bt-swatch {
  width: 36px;
  height: 36px;
  min-height: 36px;
  border-radius: var(--radius-md);
  border: 2px solid var(--border-color);
  cursor: pointer;
  padding: 0;
}

.bt-swatch.active {
  border-color: var(--primary-color);
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.35);
}

.bt-color {
  width: 44px;
  height: 36px;
  padding: 0;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background: var(--bg-color);
  cursor: pointer;
}

.bt-hex {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.bt-number,
.bt-select,
.bt-search {
  padding: 8px 12px;
  min-height: 36px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background: var(--bg-color);
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  font-family: inherit;
}

.bt-number {
  width: 90px;
}

.bt-search {
  width: 100%;
  margin-bottom: 10px;
}

/* 搜索框嵌在 chip 行里时让出空间给按钮，否则 width:100% 会把按钮挤出去 */
.bt-chip-row .bt-search {
  flex: 1;
  min-width: 0;
  width: auto;
  margin-bottom: 0;
}

.bt-range {
  width: 100%;
  accent-color: var(--primary-color);
}

.bt-user-list {
  max-height: 220px;
  overflow-y: auto;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  padding: 8px;
  background: var(--bg-color);
}

.bt-user-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}

.bt-user-item:hover {
  background: var(--hover-bg, rgba(128, 128, 128, 0.12));
}

.bt-user-id {
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}

.bt-selected-count {
  margin-top: 8px;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.bt-empty {
  padding: 16px;
  text-align: center;
  color: var(--text-tertiary);
  font-size: var(--font-size-sm);
}

/* 说明文字（展示方式下方的解释、无策略时的占位） */
.bt-hint-line {
  margin: 8px 0 0;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  line-height: 1.5;
}

/* 署名开关 */
.bt-switch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  user-select: none;
}

.bt-switch input[type="checkbox"] {
  width: 16px;
  height: 16px;
  accent-color: var(--primary-color);
  cursor: pointer;
}

/* 策略 */
.bt-presets {
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px dashed var(--border-color);
}

.bt-preset-name {
  flex: 1;
  min-width: 160px;
}

.bt-preset-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

.bt-preset-item {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--bg-secondary);
}

.bt-preset-apply {
  padding: 6px 10px;
  background: transparent;
  border: none;
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  cursor: pointer;
}

.bt-preset-apply:hover {
  background: var(--bg-hover);
}

.bt-preset-del {
  padding: 6px 9px;
  background: transparent;
  border: none;
  border-left: 1px solid var(--border-color);
  color: var(--text-tertiary);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}

.bt-preset-del:hover {
  color: var(--danger-color, #e5484d);
  background: var(--bg-hover);
}

/* ===== 预览：设备等比框（16:10），内部就是设备端的 BigTextStage ===== */
.bt-preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.bt-preview-btn {
  flex-shrink: 0;
  padding: 4px 12px;
  min-height: 30px;
  border: 1px solid var(--border-color);
  background: var(--card-bg);
  color: var(--text-secondary);
  border-radius: var(--radius-md);
  font-size: var(--font-size-caption);
  cursor: pointer;
}

.bt-preview-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

/* padding-bottom 撑出 16:10 比例：Chrome 80 还不支持 aspect-ratio */
.bt-preview-frame {
  position: relative;
  width: 100%;
  height: 0;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-color);
  overflow: hidden;
  background: #101828;
}

.bt-preview-stage {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
}

.bt-preview-placeholder {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-caption);
  color: rgba(255, 255, 255, 0.42);
  pointer-events: none;
}

/* ===== 发送确认 ===== */
.bt-confirm-preview {
  margin: 12px 0;
  padding: 14px 16px;
  border-radius: var(--radius-md);
  background: var(--bg-subtle, rgba(128, 128, 128, 0.08));
  font-size: var(--font-size-body);
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 140px;
  overflow: auto;
}

.bt-confirm-list {
  margin: 0 0 12px;
  padding-left: 18px;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  line-height: 1.9;
}

.bt-confirm-list strong {
  color: var(--text-primary);
}

.bt-kbd-hint {
  margin-left: 12px;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.bt-warn {
  color: var(--danger-color);
}

/* 时长不足提示里的行内修复按钮（补到 Ns） */
.bt-link-btn {
  margin-left: 4px;
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  color: var(--primary-color);
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.bt-link-btn:hover {
  opacity: 0.8;
}

/* 确认弹窗内的时长不足警告（琥珀色，与红线错误区分） */
.bt-confirm-warn {
  margin: 0 0 12px;
  padding: 8px 10px;
  font-size: var(--font-size-sm);
  color: var(--warning-color);
  background: rgba(var(--warning-rgb), 0.1);
  border: 1px solid rgba(var(--warning-rgb), 0.2);
  border-radius: calc(var(--radius-sm) - 2px);
  line-height: 1.6;
}

.bt-actions {
  margin-top: 16px;
  display: flex;
  align-items: center;
  gap: 10px;
}

.bt-actions .btn-primary {
  flex: 1;
}

.bt-actions .btn-secondary {
  flex: 0 0 auto;
}

/* ===== 大字面板两栏：左表单 / 右粘性预览 ===== */
.bt-layout {
  display: grid;
  /* 预览列按比例收缩，1080 宽的平板上仍能并排 */
  grid-template-columns: minmax(0, 1fr) clamp(300px, 36%, 440px);
  gap: 16px;
  align-items: start;
  margin-bottom: 16px;
}

.bt-form-col {
  min-width: 0;
}

/* 改左侧样式时预览始终留在视野里，这是「好用」的关键 */
.bt-side-col {
  position: sticky;
  top: 12px;
  min-width: 0;
}

.bt-preview-card {
  margin-bottom: 0;
}

/* 窄屏回退单栏：预览改成吸顶小卡，滚动表单时依然能看到 */
@media (max-width: 820px) {
  .bt-layout {
    grid-template-columns: 1fr;
  }
  .bt-side-col {
    position: sticky;
    top: 0;
    z-index: 3;
  }
  .bt-side-col .bt-preview-card {
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18);
  }
  .bt-side-col .bt-preview-frame {
    max-width: 340px;
    margin: 0 auto;
  }
}

.bt-history-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-bottom: 1px solid var(--border-color);
}

.bt-history-main {
  flex: 1;
  min-width: 0;
}

.bt-history-content {
  padding: 10px 14px;
  border-radius: var(--radius-md);
  font-size: var(--font-size-sm);
  word-break: break-word;
  white-space: pre-wrap;
}

.bt-history-meta {
  margin-top: 6px;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.bt-recalled {
  margin-left: 6px;
  color: var(--danger-color);
}

.bt-history-actions {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.bt-reuse-btn {
  min-height: 36px;
  padding: 6px 16px;
}

.bt-recall-btn {
  flex-shrink: 0;
  min-height: 36px;
  padding: 6px 16px;
}

.btn-primary {
  padding: 10px 24px;
  min-height: 44px;
  border: none;
  background: var(--ci-action-fill);
  color: var(--card-bg);
  border-radius: var(--radius-md);
  font-size: var(--font-size-body);
  font-weight: var(--font-weight-semibold);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.btn-primary:hover:not(:disabled) {
  background: var(--primary-hover);
}

.btn-primary:active:not(:disabled) {
  transform: scale(0.94);
  opacity: 0.7;
}

.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.broadcast-history {
  background: var(--card-bg);
  border-radius: var(--radius-lg);
  padding: 24px;
}

.broadcast-item {
  padding: 14px 0;
  border-bottom: 0.5px solid var(--separator-color);
}

.broadcast-item:last-child {
  border-bottom: none;
}

.bc-content {
  font-size: var(--font-size-body);
  color: var(--text-primary);
  margin-bottom: 4px;
  line-height: 1.5;
}

.bc-meta {
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}

/* ====== Stats Overview Cards (Monitor) ====== */
.stats-overview {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 16px;
  margin-bottom: 24px;
}

.stat-card {
  display: flex;
  align-items: center;
  gap: 14px;
  background: var(--card-bg);
  border-radius: var(--radius-lg);
  padding: 20px;
}

.stat-icon {
  width: 48px;
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  font-size: var(--font-size-headline);
  background: rgba(var(--primary-rgb), 0.1);
  color: var(--primary-color);
}

.stat-info {
  display: flex;
  flex-direction: column;
}

.stat-value {
  font-size: var(--font-size-headline);
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1.2;
}

.stat-label {
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}

/* Monitor Grid */
.monitor-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 20px;
  margin-bottom: 24px;
}

.monitor-card {
  background: var(--card-bg);
  border-radius: var(--radius-lg);
  padding: 24px;
}

.monitor-label {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  margin-bottom: 12px;
}

.progress-bar {
  height: 8px;
  background: var(--border-color);
  border-radius: var(--radius-xs);
  overflow: hidden;
  margin-bottom: 8px;
}

.progress-fill {
  height: 100%;
  border-radius: var(--radius-xs);
  /* 规范例外：进度条宽度即语义，面积 < 200px²（§5.5.2 形状形变豁免） */
  transition: width var(--duration-slow) var(--ease-standard);
}

.progress-fill.normal {
  background: var(--success-color);
}

.progress-fill.warning {
  background: var(--warning-color);
}

.progress-fill.critical {
  background: var(--danger-color);
}

.monitor-value {
  font-size: 24px;
  font-weight: 700;
  color: var(--text-primary);
}

.monitor-info {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
  background: var(--card-bg);
  border-radius: var(--radius-lg);
  padding: 24px;
}

.info-item {
  text-align: center;
}

.info-label {
  display: block;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  margin-bottom: 4px;
}

.info-value {
  font-size: var(--font-size-subheadline);
  font-weight: 600;
  color: var(--text-primary);
}

.auto-refresh-hint {
  text-align: center;
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
  margin-top: 16px;
}

/* ====== PM2 ====== */
.pm2-process-card {
  background: var(--card-bg);
  border-radius: var(--radius-md);
  padding: 20px;
  margin-bottom: 16px;
  border: 1px solid var(--border-color);
}
.pm2-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
}
.pm2-status-badge {
  padding: 4px 12px;
  border-radius: var(--radius-xl);
  font-size: var(--font-size-caption);
  font-weight: 700;
  letter-spacing: 0.5px;
}
.pm2-status-badge.online { background: rgba(var(--success-rgb), 0.15); color: var(--success-color); }
.pm2-status-badge.stopped { background: rgba(var(--danger-rgb), 0.15); color: var(--danger-color); }
.pm2-status-badge.stopping, .pm2-status-badge.errored { background: rgba(var(--warning-rgb), 0.15); color: var(--warning-color); }
.pm2-name { font-weight: 700; font-size: var(--font-size-callout); }
.pm2-mode { font-size: var(--font-size-caption); color: var(--text-secondary); background: var(--bg-color); padding: 2px 8px; border-radius: var(--radius-xs); }
.pm2-pid { font-size: var(--font-size-caption); color: var(--text-secondary); margin-left: auto; }
.pm2-metrics { display: flex; flex-direction: column; gap: 12px; margin-bottom: 16px; }
.pm2-metric { display: flex; align-items: center; gap: 12px; }
.pm2-metric-label { width: 60px; font-size: var(--font-size-sm); color: var(--text-secondary); flex-shrink: 0; }
.pm2-metric-value { width: 70px; text-align: right; font-size: var(--font-size-sm); font-weight: 600; flex-shrink: 0; }
.pm2-details { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 8px; }
.pm2-logs-section { margin-top: 8px; }
.pm2-log-viewer {
  background: rgba(0,0,0,0.35);
  border-radius: var(--radius-sm);
  padding: 12px;
  max-height: 400px;
  overflow-y: auto;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: var(--font-size-caption);
  line-height: 1.6;
}
.pm2-log-line {
  color: var(--text-secondary);
  white-space: pre-wrap;
  word-break: break-all;
  border-bottom: 0.5px solid rgba(255,255,255,0.04);
  padding: 2px 0;
}
.pm2-log-error { color: var(--danger-color); }
.action-btn.active { background: var(--ci-action-fill); color: var(--card-bg); }

/* ====== Resources ====== */
.resource-toolbar {
  flex-wrap: wrap;
}

.resource-stats-bar {
  display: flex;
  gap: 16px;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.res-stat {
  padding: 4px 10px;
  background: var(--bg-color);
  border-radius: var(--radius-sm);
}

.breadcrumb {
  font-size: var(--font-size-sm);
  word-break: break-all;
}

.breadcrumb a {
  color: var(--primary-color);
  cursor: pointer;
  transition: opacity var(--duration-fast) var(--ease-standard);
}

.breadcrumb a:hover {
  opacity: 0.7;
  text-decoration: underline;
}

/* 与同排的 .filter-select-sm、.action-btn 同一套 44px 几何与玻璃材质：
   之前是 36px 实色方块，既比同行控件矮一截（顶边差 4px），也低于触控标准。 */
.search-input-sm {
  width: 180px;
  height: 44px;
  box-sizing: border-box;
  padding: 0 12px;
  border: 1px solid var(--ci-glass-border, var(--border-color));
  border-radius: var(--radius-sm);
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  background: var(--ci-glass-fill, var(--card-bg));
  box-shadow: var(--ci-glass-shadow, none);
  transition: border-color var(--duration-normal) var(--ease-standard);
}

.search-input-sm:focus { outline: none; }

.resource-list {
  background: var(--card-bg);
  border-radius: var(--radius-lg);
  overflow: hidden;
}

.resource-row {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 20px;
  border-bottom: 0.5px solid var(--separator-color);
  font-size: var(--font-size-sm);
  transition: background var(--duration-fast) var(--ease-standard);
}

.resource-row:last-child {
  border-bottom: none;
}

.resource-row:hover {
  background: var(--bg-color);
}

.res-icon {
  width: 28px;
  text-align: center;
  flex-shrink: 0;
}

.res-fa-icon {
  font-size: var(--font-size-callout);
  color: var(--primary-color);
}

.fa-folder.res-fa-icon,
.res-fa-icon.fa-folder {
  color: var(--warning-color);
}

.res-name {
  flex: 1;
  color: var(--text-primary);
  cursor: pointer;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.res-name:hover {
  color: var(--primary-color);
}

.res-size {
  width: 80px;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  flex-shrink: 0;
}

.res-path {
  flex: 1;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.res-date {
  width: 140px;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  flex-shrink: 0;
}

.res-actions {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}

/* ====== Modals ====== */
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2000;
  padding: 20px;
}

.modal-card {
  width: 420px;
  max-width: 95vw;
  background: var(--card-bg);
  border-radius: var(--ci-radius-panel);
  max-height: calc(100vh - 40px);
  overflow-y: auto;
  padding: 24px;
  box-shadow: var(--shadow-xl);
  animation: modalIn var(--duration-normal) var(--ease-decelerate);
}

.modal-card.modal-small {
  width: 380px;
}

.modal-card.modal-lg {
  width: 520px;
}

@keyframes modalIn {
  from { opacity: 0; transform: scale(0.96) translateY(10px); }
  to { opacity: 1; transform: scale(1) translateY(0); }
}

.modal-title {
  font-size: var(--font-size-subheadline);
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 16px;
}

.move-source-info {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  padding: 8px 12px;
  background: var(--primary-lighter);
  border-radius: var(--radius-sm);
  font-size: var(--font-size-sm);
}

.move-source-label {
  color: var(--text-secondary);
  flex-shrink: 0;
}

.move-source-name {
  color: var(--text-primary);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.move-browser {
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  overflow: hidden;
  margin-bottom: 12px;
}

.move-browser-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: var(--bg-color);
  border-bottom: 0.5px solid var(--separator-color);
}

.move-browser-back {
  width: 44px;
  height: 44px;
  border-radius: var(--radius-sm);
  border: none;
  background: var(--card-bg);
  color: var(--text-secondary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-caption);
  transition: background var(--duration-fast) var(--ease-standard), color var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.move-browser-back:hover:not(:disabled) {
  background: var(--primary-light);
  color: var(--primary-color);
}

.move-browser-back:active:not(:disabled) {
  transform: scale(0.94);
  opacity: 0.7;
}

.move-browser-back:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.move-browser-path {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.move-browser-list {
  max-height: 200px;
  overflow-y: auto;
  padding: 4px;
}

.move-browser-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  transition: background var(--duration-fast) var(--ease-standard);
}

.move-browser-item:hover {
  background: var(--primary-lighter);
}

.move-browser-item.active {
  background: var(--primary-light);
  color: var(--primary-color);
  font-weight: 500;
}

.move-browser-item i {
  font-size: var(--font-size-sm);
  color: var(--warning-color);
  width: 18px;
  text-align: center;
}

.move-browser-item.active i {
  color: var(--primary-color);
}

.move-browser-empty {
  padding: 20px;
  text-align: center;
  font-size: var(--font-size-sm);
  color: var(--text-tertiary);
}

.modal-desc {
  font-size: var(--font-size-body);
  color: var(--text-secondary);
  line-height: 1.5;
  margin: 0 0 8px;
}

.btn-confirm-danger {
  background: var(--danger-color) !important;
}

.btn-confirm-danger:hover {
  opacity: 0.9;
}

.form-input {
  width: 100%;
  height: 44px;
  padding: 0 14px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  font-size: var(--font-size-body);
  color: var(--text-primary);
  background: var(--bg-color);
  transition: border-color var(--duration-fast) var(--ease-standard), box-shadow var(--duration-fast) var(--ease-standard);
  box-sizing: border-box;
}

.form-input:focus { outline: none; }

.form-input:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  background: var(--border-color);
}

.form-textarea {
  height: auto;
  padding: 10px 14px;
  resize: vertical;
  min-height: 80px;
  line-height: 1.5;
}
.ban-reason-text {
  color: var(--danger-color);
}

/* Edit Form */
.edit-form {
  margin-bottom: 8px;
}

.form-group {
  margin-bottom: 16px;
}

.form-label {
  display: block;
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--text-secondary);
  margin-bottom: 6px;
}

/* 临时密码展示（重置密码） */
.temp-pwd-hint {
  font-size: 13px;
  color: var(--text-secondary);
  margin: 0 0 10px;
  line-height: 1.6;
}

.temp-pwd-hint.sm {
  font-size: 12px;
  color: var(--text-tertiary);
  margin: 12px 0 0;
}

.temp-pwd-box {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm, 8px);
  background: rgba(var(--primary-rgb), 0.04);
}

.temp-pwd-code {
  flex: 1;
  font-family: var(--font-mono, monospace);
  font-size: 18px;
  letter-spacing: 1px;
  color: var(--text-primary);
  user-select: all;
  word-break: break-all;
}

.btn-copy-pwd {
  padding: 6px 14px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm, 8px);
  background: var(--bg-color);
  color: var(--text-secondary);
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color var(--duration-fast, 0.15s) var(--ease-standard, ease), color var(--duration-fast, 0.15s) var(--ease-standard, ease);
}

.btn-copy-pwd:hover {
  border-color: var(--primary-color);
  color: var(--primary-color);
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 20px;
}

.btn-cancel {
  padding: 10px 20px;
  min-height: 44px;
  border: none;
  border-radius: var(--radius-md);
  font-size: var(--font-size-body);
  font-weight: var(--font-weight-medium);
  color: var(--text-secondary);
  background: var(--bg-color);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.btn-cancel:hover {
  background: var(--border-color);
}

.btn-cancel:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.btn-confirm {
  padding: 10px 20px;
  min-height: 44px;
  border: none;
  border-radius: var(--radius-md);
  font-size: var(--font-size-body);
  font-weight: var(--font-weight-semibold);
  color: var(--card-bg);
  background: var(--ci-action-fill);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.btn-confirm:hover {
  background: var(--primary-hover);
}

.btn-confirm:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.logs-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.log-item {
  background: var(--bg-color);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  padding: 14px 18px;
}
.log-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.log-action {
  display: inline-block;
  padding: 3px 10px;
  border-radius: var(--radius-sm);
  font-size: var(--font-size-caption);
  font-weight: 600;
}
.log-action.log-danger {
  background: rgba(var(--danger-rgb), 0.12);
  color: var(--danger-color);
}
.log-action.log-warning {
  background: rgba(var(--warning-rgb), 0.12);
  color: var(--warning-color);
}
.log-action.log-info {
  background: rgba(var(--primary-rgb), 0.12);
  color: var(--info-color);
}
.log-time {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}
.log-body {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}
.log-admin {
  color: var(--text-primary);
  font-weight: 500;
}
.log-target {
  color: var(--text-secondary);
}
.log-detail {
  color: var(--text-tertiary);
  font-style: italic;
}
.log-merged {
  border-left: 3px solid rgba(139,92,246,0.5);
  background: rgba(139,92,246,0.04);
}
.log-count {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 7px;
  border-radius: var(--radius-md);
  background: rgba(88, 86, 214, 0.2);
  color: var(--accent-resource);
  font-size: var(--font-size-caption2);
  font-weight: var(--font-weight-bold);
  vertical-align: middle;
  line-height: 1.4;
}

/* ====== Transitions ====== */
/* 标签页切换走 mode="out-in"（先退场再入场，两段串行）。
   用 fast 档，否则 0.22 + 0.22 ≈ 0.44s 观感明显偏慢。 */
.tab-fade-enter-active,
.tab-fade-leave-active {
  transition: opacity var(--duration-fast) var(--ease-standard);
}

.tab-fade-enter,
.tab-fade-leave-to {
  opacity: 0;
}

/* ====== Responsive: Tablet (768px - 1024px) ====== */
@media (max-width: 1024px) {
  .stats-overview {
    grid-template-columns: repeat(2, 1fr);
  }

  .monitor-grid {
    grid-template-columns: repeat(2, 1fr);
  }

  .monitor-info {
    grid-template-columns: repeat(2, 1fr);
  }

  .detail-grid {
    grid-template-columns: repeat(2, 1fr);
  }

  .admin-content {
    padding: 20px 24px;
  }
}

/* ====== Responsive: Mobile (<768px) ====== */
@media (max-width: 768px) {
  .admin-page { flex-direction: column; }
  .admin-sidebar { width: 100%; flex-shrink: 0; border-right: 0; border-bottom: 1px solid var(--ci-divider); }
  .admin-nav { min-height: 68px; padding: 12px 16px 12px 72px; }
  /* 移动端侧栏是全宽，搜索框足以与返回球同一行，还原单行布局 */
  .admin-nav-search { top: 12px; left: 72px; right: 16px; }
  .admin-nav >>> .anb-back { top: 12px; }
  .admin-tabs {
    flex-direction: row;
    flex: none;
    max-height: 60px;
    padding: 0 12px 8px;
    overflow-x: auto;
    overflow-y: hidden;
  }

  .admin-tab {
    min-height: 44px;
    padding: 10px 14px;
    margin: 0 4px 0 0;
    font-size: 14px;
  }

  /* 横向 chip 带里瓦片收小，避免一屏只放得下两个分类 */
  .admin-tab-icon {
    width: 22px;
    height: 22px;
    margin-right: 8px;
    font-size: 11px;
  }

  .admin-content {
    padding: 16px 12px;
  }

  .section-toolbar {
    flex-direction: column;
    align-items: stretch;
  }

  .toolbar-left,
  .toolbar-right {
    width: 100%;
    justify-content: flex-start;
  }

  .search-input {
    width: 100%;
    box-sizing: border-box;
  }

  .filter-select,
  .filter-select-sm {
    flex: 1;
    min-width: 0;
  }

  /* Table becomes card layout on mobile */
  .data-table-wrapper {
    border-radius: var(--radius-md);
  }

  .data-table thead {
    display: none;
  }

  .data-table tbody tr {
    display: block;
    margin-bottom: 12px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md);
    padding: 12px;
    background: var(--card-bg);
  }

  .data-table tbody tr.row-even {
    background: var(--card-bg);
  }

  .data-table tbody tr:not(.detail-row):hover {
    background: var(--card-bg);
  }

  .data-table td {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 0;
    border-bottom: 0.5px solid rgba(128, 128, 128, 0.1);
    font-size: var(--font-size-sm);
  }

  .data-table td::before {
    content: attr(data-label);
    font-weight: 600;
    color: var(--text-secondary);
    font-size: var(--font-size-caption);
    margin-right: 12px;
    flex-shrink: 0;
  }

  .data-table tr:last-child td {
    border-bottom: none;
  }

  .data-table tr.detail-row td {
    padding: 0;
  }

  .col-checkbox {
    position: absolute;
    top: 12px;
    right: 12px;
  }

  .action-cell {
    justify-content: flex-end;
    margin-top: 8px;
    padding-top: 8px;
    border-top: 0.5px solid var(--separator-color);
  }

  .users-table { min-width: 0; }
  .users-table colgroup { display: none; }
  .users-table-wrapper {
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    overflow: visible;
  }
  .users-table tbody { display: block; }
  .users-table tbody tr {
    margin-bottom: 12px;
    padding: 8px 16px 16px;
    border: 0.5px solid var(--separator-color);
    border-radius: var(--ci-radius-group);
  }
  .users-table td {
    padding: 10px 0;
    align-items: flex-start;
  }
  .users-table td::before { padding-top: 2px; }
  .users-table .users-value {
    flex: 1;
    text-align: right;
    line-height: 1.5;
  }
  /* In normal flow, the checkbox and its 44px label belong to this card,
     never to the page's navigation corner. */
  .users-table .col-checkbox {
    position: static;
    display: flex;
    width: auto;
    padding: 0;
    align-items: center;
    text-align: left;
  }
  .users-table .col-checkbox::before { padding: 0; }
  .users-table .action-cell { display: flex; flex-wrap: wrap; }
  .users-table .action-cell::before { align-self: center; }
  .users-actions {
    flex: 1;
    grid-template-columns: repeat(2, minmax(72px, 1fr));
    min-width: 156px;
  }

  /* Stats cards stack on mobile */
  .stats-overview {
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }

  .stat-card {
    padding: 14px;
  }

  .stat-icon {
    width: 40px;
    height: 40px;
    font-size: var(--font-size-callout);
  }

  .stat-value {
    font-size: var(--font-size-callout);
  }

  .monitor-grid {
    grid-template-columns: 1fr;
  }

  .monitor-info {
    grid-template-columns: 1fr;
  }

  .detail-grid {
    grid-template-columns: 1fr;
  }

  /* Resource list mobile */
  .resource-row {
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 14px;
  }

  .res-path {
    display: none;
  }

  .res-date {
    width: auto;
  }

  .res-size {
    width: auto;
  }

  .toolbar-actions-row {
    flex-wrap: wrap;
  }

  .search-input-sm {
    width: 100%;
    box-sizing: border-box;
  }

  .resource-toolbar {
    flex-direction: column;
    align-items: stretch;
  }

  .breadcrumb {
    font-size: var(--font-size-sm);
  }

  .modal-card {
    width: 95vw;
    padding: 20px;
  }

  .modal-card.modal-lg {
    width: 95vw;
  }

  .broadcast-form,
  .broadcast-history {
    padding: 16px;
  }

  .empty-icon {
    font-size: 36px;
  }

  .empty-text {
    font-size: var(--font-size-sm);
  }
}

@media (max-width: 480px) {
  .stats-overview {
    grid-template-columns: 1fr;
  }

  .admin-tab {
    padding: 10px 12px;
    font-size: var(--font-size-sm);
  }
}

.toggle-switch {
  position: relative;
  display: inline-block;
  width: 51px;
  height: 31px;
  cursor: pointer;
  flex-shrink: 0;
}

.toggle-switch input {
  display: none;
}

.toggle-slider {
  position: absolute;
  top: 0; left: 0; right: 0; bottom: 0;
  background: rgba(120, 120, 128, 0.16);
  border-radius: var(--radius-pill);
  transition: background var(--duration-normal) var(--ease-standard);
}

.toggle-slider::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 27px;
  height: 27px;
  background: var(--card-bg);
  border-radius: 50%;
  box-shadow: var(--shadow-md);
  transition: transform var(--duration-normal) var(--ease-standard);
}

.toggle-switch input:checked + .toggle-slider {
  background: var(--success-color);
}

.toggle-switch input:checked + .toggle-slider::after {
  transform: translateX(20px);
}

.toggle-switch-sm {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  margin-left: 8px;
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}

.toggle-switch-sm input {
  display: none;
}

.toggle-slider-sm {
  position: relative;
  width: 51px;
  height: 31px;
  background: rgba(120, 120, 128, 0.16);
  border-radius: var(--radius-pill);
  transition: background var(--duration-normal) var(--ease-standard);
  flex-shrink: 0;
}

.toggle-slider-sm::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 27px;
  height: 27px;
  background: var(--card-bg);
  border-radius: 50%;
  box-shadow: var(--shadow-md);
  transition: transform var(--duration-normal) var(--ease-standard);
}

.toggle-switch-sm input:checked + .toggle-slider-sm {
  background: var(--success-color);
}

.toggle-switch-sm input:checked + .toggle-slider-sm::after {
  transform: translateX(20px);
}

.toggle-label-sm {
  white-space: nowrap;
}

.model-tag {
  display: inline-block;
  padding: 2px 8px;
  border-radius: var(--radius-xs);
  font-size: var(--font-size-caption2);
  font-weight: 600;
}

.model-tag.default {
  background: rgba(var(--primary-rgb), 0.1);
  color: var(--info-color);
}

.model-tag.deepseek {
  background: rgba(var(--success-rgb), 0.1);
  color: var(--success-color);
}

.section-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
  gap: 12px;
  flex-wrap: wrap;
}

.toolbar-left {
  display: flex;
  gap: 8px;
  align-items: center;
}

.toolbar-right {
  display: flex;
  gap: 8px;
  align-items: center;
}

.toolbar-input {
  padding: 6px 12px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  font-size: var(--font-size-sm);
  background: var(--card-bg);
  color: var(--text-primary);
  min-width: 200px;
}

.admin-btn {
  padding: 6px 14px;
  min-height: 44px;
  border-radius: var(--radius-sm);
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-medium);
  border: none;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}

.admin-btn.primary {
  background: var(--info-color);
  color: var(--card-bg);
}

.admin-btn.primary:hover {
  background: var(--primary-hover);
}

.admin-btn.danger {
  background: var(--danger-color);
  color: var(--card-bg);
}

.admin-btn.danger:hover {
  background: rgba(var(--danger-rgb), 0.85);
}

.admin-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.admin-btn.sm {
  padding: 3px 10px;
  min-height: 44px;
  font-size: var(--font-size-caption);
}

.admin-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 40px;
  color: var(--text-secondary);
}

.spinner-sm {
  width: 16px;
  height: 16px;
  border: 2px solid var(--border-color);
  border-top-color: var(--info-color);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

.admin-empty {
  text-align: center;
  padding: 40px;
  color: var(--text-secondary);
}

.weather-schedule-section {
  margin-top: 16px;
}

.schedule-add-row {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 16px;
}

.weather-check-result {
  margin-top: 20px;
  padding: 12px;
  background: var(--bg-color);
  border-radius: var(--radius-md);
  border: 1px solid var(--border-color);
}

.check-result-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.check-item {
  padding: 10px;
  border-radius: var(--radius-sm);
  background: var(--card-bg);
  border: 1px solid var(--border-color);
}

.check-item.has-alert {
  border-color: rgba(var(--danger-rgb), 0.3);
  background: rgba(var(--danger-rgb), 0.05);
}

.check-label {
  display: block;
  font-size: var(--font-size-caption2);
  color: var(--text-secondary);
  margin-bottom: 4px;
}

.check-value {
  font-size: var(--font-size-sm);
  font-weight: 500;
}

.warning-tag {
  display: inline-block;
  background: rgba(var(--danger-rgb), 0.1);
  color: var(--danger-color);
  padding: 2px 8px;
  border-radius: var(--radius-xs);
  font-size: var(--font-size-caption);
  margin: 2px 4px 2px 0;
}

.pagination-info {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}
.mode-btn {
  padding: 8px 16px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  background: var(--bg-color);
  color: var(--text-secondary);
  cursor: pointer;
  font-size: var(--font-size-sm);
  transition: background var(--duration-normal) var(--ease-standard), color var(--duration-normal) var(--ease-standard), border-color var(--duration-normal) var(--ease-standard);
  display: flex;
  align-items: center;
  gap: 6px;
}
.mode-btn:hover {
  background: var(--bg-color);
  color: var(--text-primary);
}
.mode-btn-active {
  background: rgba(var(--primary-rgb), 0.2);
  border-color: rgba(var(--primary-rgb), 0.5);
  color: var(--info-color);
}
.mode-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.relay-action-btn {
  padding: 8px 16px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  background: var(--bg-color);
  color: var(--text-secondary);
  cursor: pointer;
  font-size: var(--font-size-sm);
  transition: background var(--duration-normal) var(--ease-standard), color var(--duration-normal) var(--ease-standard), border-color var(--duration-normal) var(--ease-standard);
  display: flex;
  align-items: center;
  gap: 6px;
}
.relay-action-btn:hover {
  background: var(--bg-color);
}
.relay-action-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.relay-action-disconnect {
  border-color: rgba(var(--danger-rgb), 0.3);
  color: var(--danger-color);
}
.relay-action-disconnect:hover {
  background: rgba(var(--danger-rgb), 0.1);
}
.relay-action-connect {
  border-color: rgba(var(--success-rgb), 0.3);
  color: var(--success-color);
}
.relay-action-connect:hover {
  background: rgba(var(--success-rgb), 0.1);
}

/* ====== App Control ====== */
.control-group-title {
  font-size: var(--font-size-headline);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  margin: 16px 0 4px;
}
.app-control-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 16px;
}
.app-control-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  background: var(--bg-color);
  border: 0.5px solid var(--separator-color);
  border-radius: var(--radius-lg);
  min-width: 220px;
  flex: 1 1 220px;
  max-width: 320px;
  transition: background var(--duration-normal) var(--ease-standard);
}
.app-control-card:active {
  background: var(--border-color);
}
.app-control-card.disabled {
  opacity: 0.55;
}
.app-control-icon {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 18px;
  flex-shrink: 0;
}
/* 真实应用图标：图标本身自带 iOS 圆角与底色，容器不再叠加品牌色块 */
.app-control-icon--image {
  background-color: transparent;
}
.app-control-icon img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}
.app-control-info {
  flex: 1;
  min-width: 0;
}
.app-control-name {
  font-size: var(--font-size-body);
  font-weight: var(--font-weight-medium);
  color: var(--text-primary);
}
.app-control-status {
  font-size: var(--font-size-caption2);
  margin-top: 2px;
}
.status-enabled {
  color: var(--success-color);
}
.status-disabled {
  color: var(--danger-color);
}
.status-locked {
  color: var(--text-secondary);
  opacity: 0.6;
}

/* ======== 学元管理 ======== */
.xy-rate {
  margin-left: 10px;
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  background: rgba(208, 138, 23, 0.12);
  color: #D08A17;
  font-size: var(--font-size-caption2);
}
.xy-revoke-box {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.xy-revoke-input {
  width: 110px;
  min-width: 90px;
  height: 28px;
  padding: 0 8px;
  font-size: var(--font-size-caption1);
}
.xy-revoked-row td { opacity: 0.45; }
.xy-revoked-tag {
  display: inline-block;
  padding: 1px 7px;
  border-radius: calc(var(--radius-sm) - 1px);
  font-size: var(--font-size-caption2);
  background: rgba(228, 87, 79, 0.14);
  color: var(--danger-color);
}
.xy-health {
  margin-bottom: 16px;
  padding: 12px 14px;
  border-radius: var(--radius-md);
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  font-size: var(--font-size-caption1);
}
.xy-health.lv-risk { border-color: rgba(228, 87, 79, 0.35); }
.xy-health.lv-watch { border-color: rgba(208, 138, 23, 0.35); }
.xy-health-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 9px;
}
.xy-health-head > i { color: #D08A17; }
.xy-health-badge {
  padding: 1px 7px;
  border-radius: calc(var(--radius-sm) - 1px);
  font-size: var(--font-size-caption2);
  background: rgba(46, 158, 91, 0.14);
  color: var(--success-color);
}
.xy-health.lv-watch .xy-health-badge {
  background: rgba(208, 138, 23, 0.16);
  color: #D08A17;
}
.xy-health.lv-risk .xy-health-badge {
  background: rgba(228, 87, 79, 0.14);
  color: var(--danger-color);
}
.xy-health-win { margin-left: auto; opacity: 0.6; font-size: var(--font-size-caption2); }
.xy-health-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  opacity: 0.85;
  line-height: 1.7;
}
.xy-health-metrics b { font-variant-numeric: tabular-nums; }
/* 练习金是封闭池：显示出来但不参与物价判断，用淡色区分 */
.xy-health-practice { opacity: 0.72; cursor: help; }
.xy-health-practice b { font-weight: 600; }
.xy-health-warn { margin: 8px 0 0; padding-left: 18px; line-height: 1.7; }
.xy-health-warn li.risk { color: var(--danger-color); }
.xy-health-warn li.watch { color: #D08A17; }
.xy-health-ok { margin: 8px 0 0; opacity: 0.6; }
/* 新账本健康度：与旧账本分区，只读；未建表时整块不渲染 */
.xy-ledger {
  margin: 12px 0;
  padding: 12px 14px;
  border-radius: calc(var(--radius-md) - 2px);
  border: 1px solid rgba(127, 127, 127, 0.25);
  background: rgba(127, 127, 127, 0.06);
}
.xy-ledger-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.xy-ledger-head > i { color: #378ADD; }
.xy-ledger-badge {
  padding: 1px 7px;
  border-radius: calc(var(--radius-sm) - 1px);
  font-size: var(--font-size-caption2);
  background: rgba(46, 158, 91, 0.14);
  color: var(--success-color);
}
.xy-ledger.bad .xy-ledger-badge {
  background: rgba(228, 87, 79, 0.14);
  color: var(--danger-color);
}
.xy-ledger-note { margin-left: auto; opacity: 0.55; font-size: var(--font-size-caption2); }
.xy-ledger-metrics { display: flex; flex-wrap: wrap; gap: 6px 18px; opacity: 0.85; line-height: 1.7; }
.xy-ledger-metrics b { font-variant-numeric: tabular-nums; }
.xy-ledger-issues { margin: 8px 0 0; padding-left: 18px; line-height: 1.7; color: var(--danger-color); }
.xy-ledger-ok { margin: 8px 0 0; opacity: 0.6; }

/* ---------- 学元贷款 ---------- */
.xy-loans {
  margin: 12px 0;
  padding: 12px 14px;
  border-radius: var(--radius-md, 12px);
  border: 1px solid rgba(127, 127, 127, 0.25);
  background: rgba(127, 127, 127, 0.06);
}
.xy-loans-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.xy-loans-head > i { color: #D08A17; }
.xy-loans-badge {
  padding: 1px 7px;
  border-radius: var(--radius-sm, 8px);
  font-size: var(--font-size-caption2);
  background: rgba(208, 138, 23, 0.14);
  color: #D08A17;
}
.xy-loans-badge.bad { background: rgba(228, 87, 79, 0.14); color: var(--danger-color); }
.xy-loans-note { opacity: 0.6; font-size: var(--font-size-caption2); }
.xy-loans-refresh {
  margin-left: auto;
  padding: 2px 8px;
  border-radius: var(--radius-sm, 8px);
  font-size: var(--font-size-caption2);
  cursor: pointer;
}
.xy-loans-error { color: var(--danger-color); line-height: 1.6; }
.xy-loans-list { display: flex; flex-direction: column; }
.xy-loan-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
  padding: 6px 0;
  border-top: 1px solid rgba(127, 127, 127, 0.14);
  line-height: 1.5;
}
.xyl-user { min-width: 80px; font-weight: 600; }
.xyl-amt { font-variant-numeric: tabular-nums; }
.xyl-due { opacity: 0.7; }
.xyl-due.bad { color: var(--danger-color); opacity: 1; }
.xyl-state {
  padding: 0 6px;
  border-radius: var(--radius-xs, 4px);
  font-size: var(--font-size-caption2);
  background: rgba(127, 127, 127, 0.12);
}
.xyl-auto {
  padding: 0 6px;
  border-radius: var(--radius-xs, 4px);
  font-size: var(--font-size-caption2);
  color: #8a6d1f;
  background: rgba(224, 160, 32, 0.14);
}
.xyl-auto.forced { color: #8a3b1f; background: rgba(224, 96, 32, 0.16); }
.xyl-btn {
  margin-left: auto;
  padding: 2px 10px;
  border-radius: var(--radius-sm, 8px);
  cursor: pointer;
  border: 1px solid rgba(228, 87, 79, 0.35);
  color: var(--danger-color);
  background: rgba(228, 87, 79, 0.08);
}
.xyl-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.xyl-credit { font-size: 10px; opacity: 0.65; }
.xyl-actions { margin-left: auto; display: flex; gap: 6px; }
.xyl-actions .xyl-btn { margin-left: 0; }
.xyl-btn.ghost { border-color: rgba(127, 127, 127, 0.35); color: inherit; background: transparent; }
.xy-credit-panel {
  margin: 4px 0 10px;
  padding: 10px 12px;
  border-radius: var(--radius-md, 12px);
  border: 1px solid rgba(127, 127, 127, 0.18);
  background: rgba(127, 127, 127, 0.05);
}
.xy-credit-head { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px 14px; font-size: 11px; }
.xy-credit-head > b { font-size: 13px; }
.xy-credit-head .bad { color: var(--danger-color); }
.xy-credit-actions { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
.xy-credit-actions button {
  padding: 2px 10px;
  border-radius: var(--radius-sm, 8px);
  border: 1px solid rgba(127, 127, 127, 0.3);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 11px;
}
.xy-credit-events { margin-top: 6px; }
.xy-credit-event { display: flex; align-items: center; gap: 8px; padding: 3px 0; font-size: 10px; opacity: 0.75; }
.xy-credit-event > span { flex: 1; }
.xy-credit-event > b { min-width: 32px; text-align: right; font-variant-numeric: tabular-nums; }
.xy-credit-event > em { font-style: normal; opacity: 0.65; font-variant-numeric: tabular-nums; }
.xy-credit-audits { margin-top: 6px; font-size: 10px; opacity: 0.6; }
.xy-credit-audit { padding: 2px 0; line-height: 1.5; }
.xy-loans-empty { margin: 4px 0 0; opacity: 0.55; }

/* ---------- 小铺 ---------- */
.xy-shop {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: var(--radius-md);
  border: 1px solid rgba(120, 140, 170, 0.24);
  background: rgba(120, 140, 170, 0.05);
}
.xy-shop-head { display: flex; align-items: center; gap: 8px; }
.xy-shop-head > i { color: #378ADD; }
.xy-shop-badge {
  padding: 1px 8px;
  border-radius: var(--radius-sm);
  font-size: 11px;
  background: rgba(120, 140, 170, 0.16);
}
.xy-shop-note { margin-left: auto; font-size: 11px; opacity: 0.6; }
.xy-order-list { margin-top: 10px; border-radius: calc(var(--radius-md) - 2px); overflow: hidden; background: var(--card-bg, #fff); }
.xy-order {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  font-size: 12px;
}
.xy-order + .xy-order { border-top: 1px solid rgba(120, 140, 170, 0.16); }
.xo-name { flex: 1; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.xo-meta { opacity: 0.65; font-size: 11px; }
.xo-actions { display: flex; gap: 6px; }
.xo-btn {
  padding: 3px 10px;
  border-radius: calc(var(--radius-sm) - 1px);
  border: 1px solid rgba(120, 140, 170, 0.4);
  background: transparent;
  font-size: 11px;
  color: inherit;
}
.xo-btn.danger { color: #E4574F; border-color: rgba(228, 87, 79, 0.5); }
.xo-btn[disabled] { opacity: 0.5; }
.xy-shop-empty { margin: 10px 0 0; font-size: 12px; opacity: 0.6; }
.xy-goods-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.xy-goods-chip {
  padding: 3px 9px;
  border-radius: var(--radius-sm);
  font-size: 11px;
  background: rgba(120, 140, 170, 0.12);
}
.xy-goods-chip em { margin-left: 6px; font-style: normal; color: #E4574F; cursor: pointer; }
.xy-goods-form { display: flex; gap: 6px; margin-top: 10px; flex-wrap: wrap; }
.xg-input {
  padding: 5px 9px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(120, 140, 170, 0.35);
  background: transparent;
  color: inherit;
  font-size: 12px;
  width: 88px;
}
.xg-name { width: 140px; }
.xg-add {
  padding: 5px 14px;
  border-radius: var(--radius-sm);
  border: 0;
  background: #378ADD;
  color: #fff;
  font-size: 12px;
}
.xg-add[disabled] { opacity: 0.6; }
.xy-shop-tip { margin: 8px 0 0; font-size: 11px; line-height: 1.6; opacity: 0.6; }
.xy-ledger-notice {
  margin: 8px 0 0;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  line-height: 1.6;
  background: rgba(208, 138, 23, 0.12);
  color: #D08A17;
}
.xy-audit {
  display: flex;
  align-items: flex-start;
  margin-bottom: 16px;
  padding: 11px 14px;
  border-radius: var(--radius-md);
  font-size: var(--font-size-caption1);
  line-height: 1.6;
}
.xy-audit.ok {
  background: rgba(46, 158, 91, 0.1);
  border: 1px solid rgba(46, 158, 91, 0.22);
  color: var(--success-color);
}
.xy-audit.bad {
  background: rgba(228, 87, 79, 0.1);
  border: 1px solid rgba(228, 87, 79, 0.25);
  color: var(--danger-color);
}
.xy-audit > i { margin-right: 9px; line-height: 1.6; }
.xy-audit-main { flex: 1; min-width: 0; }
.xy-audit-main em {
  display: block;
  margin-top: 3px;
  font-style: normal;
  opacity: 0.9;
}
.xy-audit .table-btn { margin-left: 10px; flex: 0 0 auto; }
.xy-card {
  margin-bottom: 16px;
  padding: 14px 16px;
  border-radius: calc(var(--radius-lg) - 2px);
  background: var(--card-bg);
  border: 1px solid var(--border-color);
}
.xy-card-head h4 {
  margin: 0;
  font-size: var(--font-size-body);
  font-weight: var(--font-weight-medium);
  color: var(--text-primary);
}
.xy-card-head h4 i { margin-right: 6px; color: var(--primary-color); }
.xy-card-head p {
  margin: 4px 0 12px;
  font-size: var(--font-size-caption2);
  line-height: 1.6;
  color: var(--text-secondary);
}
.xy-count {
  display: inline-block;
  margin-left: 6px;
  padding: 0 6px;
  border-radius: var(--radius-sm);
  background: rgba(208, 138, 23, 0.16);
  color: #D08A17;
  font-size: 11px;
  line-height: 18px;
}
.xy-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
}
.xy-form .search-input { margin: 0 8px 8px 0; }
.xy-form .xy-input-wide { flex: 1 1 320px; min-width: 220px; }
.xy-form .xy-input-sm { flex: 0 0 130px; width: 130px; }
.xy-form .btn-primary { margin-bottom: 8px; }
.xy-foot-tip {
  margin: 0;
  font-size: var(--font-size-caption2);
  line-height: 1.6;
  color: var(--text-tertiary);
}
/* ===== 组网学元（xy-mesh） ===== */
/* Chrome 80 基线不支持 flex gap，用 margin 替代 */
.xy-view-chips { display: inline-flex; margin-left: 12px; }
.view-chip {
  padding: 3px 12px;
  margin-right: 6px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-color);
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--font-size-caption2);
  cursor: pointer;
}
.view-chip.active {
  background: var(--ci-action-fill);
  border-color: var(--primary-color);
  color: #fff;
}
.mesh-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
  padding: 10px 14px;
  border-radius: var(--radius-md);
  background: rgba(208, 138, 23, 0.12);
  border: 1px solid rgba(208, 138, 23, 0.35);
  color: #D08A17;
  font-size: var(--font-size-caption);
  line-height: 1.6;
}
.mesh-banner b { margin: 0 2px; }
.mesh-row-disabled { opacity: 0.55; }
.mesh-warn { color: #D08A17; font-size: var(--font-size-caption2); }
.mesh-peers { margin-top: 10px; }
.mesh-peer-row .xy-input-sm { flex: 0 0 190px; width: 190px; }
.mesh-test-msg { font-size: var(--font-size-caption2); color: var(--text-tertiary); }
.mesh-test-msg.ok { color: #3a9e52; }
.mesh-test-msg.bad { color: #c0504d; }
.mesh-log { margin-top: 14px; }
.mesh-log-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}
.mesh-log-err {
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--font-size-caption2);
  color: var(--text-tertiary);
}
/* ===== 充值选人 ===== */
.xy-pick-btn { margin: 0 8px 8px 0; }
.xy-picked {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  margin: 4px 0 8px;
}
.xy-pick-chip {
  padding: 2px 10px;
  margin: 0 6px 6px 0;
  border-radius: var(--radius-pill);
  background: rgba(255, 59, 48, 0.12);
  border: 1px solid rgba(255, 59, 48, 0.35);
  color: var(--text-primary);
  font-size: var(--font-size-caption2);
  cursor: pointer;
}
.xy-picked-count { font-size: var(--font-size-caption2); color: var(--text-tertiary); }
.xy-picker-card { width: min(520px, 92vw); display: flex; flex-direction: column; }
.xy-picker-search { margin-bottom: 10px; }
.xy-picker-list { max-height: 46vh; overflow-y: auto; border: 1px solid var(--border-color); border-radius: calc(var(--radius-md) - 2px); }
.xy-picker-row {
  display: flex;
  align-items: center;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-color);
  cursor: pointer;
  font-size: var(--font-size-caption);
}
.xy-picker-row:last-child { border-bottom: none; }
.xy-picker-row.picked { background: rgba(48, 209, 88, 0.12); }
.xy-picker-row.disabled { opacity: 0.45; cursor: not-allowed; }
.xp-id { width: 90px; flex: 0 0 auto; font-family: monospace; }
.xp-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.xp-name em { font-style: normal; margin-left: 8px; color: var(--text-tertiary); }
.xp-tag {
  margin-left: 8px;
  padding: 0 6px;
  border-radius: var(--radius-sm);
  background: rgba(255, 159, 10, 0.16);
  color: #d08a17;
  font-size: 11px;
  line-height: 18px;
}
.xy-picker-row .fa-circle-check { color: #30d158; margin-left: 8px; }
.xy-picker-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
  font-size: var(--font-size-caption2);
  color: var(--text-tertiary);
}
.xy-empty {
  padding: 18px 0;
  text-align: center;
  font-size: var(--font-size-caption1);
  color: var(--text-tertiary);
}
/* 拉不到 ≠ 没有：加载失败必须可见、可重试，不能伪装成空态 */
.xy-error {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 10px 12px; margin: 8px 0;
  border: 1px solid rgba(255, 159, 10, .4); border-radius: 8px;
  background: rgba(255, 159, 10, .08);
  font-size: var(--font-size-caption1); color: var(--text-primary);
}
.xy-list { display: flex; flex-direction: column; }
.xy-row {
  display: flex;
  align-items: center;
  padding: 10px 0;
}
.xy-row + .xy-row { border-top: 1px solid var(--border-color); }
.xy-row-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.xy-row-main b {
  font-size: var(--font-size-subheadline);
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.xy-row-main span {
  margin-top: 2px;
  font-size: var(--font-size-caption2);
  color: var(--text-tertiary);
}
.xy-row .table-btn { margin-left: 8px; }
.xy-status {
  padding: 1px 7px;
  border-radius: var(--radius-sm);
  font-size: 11px;
  line-height: 18px;
}
.xy-status.pending { color: #D08A17; background: rgba(208, 138, 23, 0.12); }
.xy-status.paid { color: var(--success-color); background: rgba(46, 158, 91, 0.12); }
.xy-status.rejected { color: var(--danger-color); background: rgba(228, 87, 79, 0.12); }
.xy-status.cancelled { color: var(--text-tertiary); background: rgba(127, 127, 127, 0.12); }

/* 本地侧栏标题不再形成贯穿主内容的顶栏。 */
.admin-nav >>> .anb-back { top: 12px; }

</style>
