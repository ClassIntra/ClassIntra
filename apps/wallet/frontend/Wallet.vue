<template>
  <div class="wallet-page">
    <AppNavBar title="学元钱包">
      <template slot="actions">
        <button class="nav-btn" title="刷新" aria-label="刷新钱包" :disabled="loading" @click="reloadAll">
          <i class="fa-solid fa-rotate" :class="{ spinning: loading }"></i>
        </button>
      </template>
    </AppNavBar>

    <div ref="walletScroll" class="wallet-scroll">
      <div class="wallet-inner">
        <section class="wallet-overview" aria-label="资产总览">
        <!-- 余额卡：充值学元与赠送学元分开记账 -->
        <div class="bal-card">
          <div class="bal-glow"></div>
          <div class="bal-head">
            <span class="bal-label">学元总余额</span>
            <span class="bal-seal">学</span>
          </div>
          <div class="bal-amount">{{ money(account.balance) }}</div>
          <div class="bal-cny">{{ yuanOf(account.balance) }}</div>

          <div class="bp-row">
            <div class="bp-item">
              <span class="bp-name"><i class="fa-solid fa-wallet"></i> 充值学元</span>
              <span class="bp-num">{{ money(account.cash) }}<em class="bp-cny">{{ yuanOf(account.cash) }}</em></span>
              <span class="bp-sub">
                可用 {{ money(account.available_cash) }}
                <em v-if="account.frozen_cash"> · 冻结 {{ money(account.frozen_cash) }}</em>
              </span>
            </div>
            <div class="bp-item">
              <span class="bp-name"><i class="fa-solid fa-gift"></i> 赠送学元</span>
              <span class="bp-num">{{ money(account.grant) }}<em class="bp-cny">{{ yuanOf(account.grant) }}</em></span>
              <span class="bp-sub">
                可用 {{ money(account.available_grant) }}
                <em v-if="account.frozen_grant"> · 冻结 {{ money(account.frozen_grant) }}</em>
              </span>
              <span class="bp-tag">不可提现</span>
            </div>
          </div>

          <button class="bal-withdraw" @click="switchTab('withdraw')">
            <span>可提现 <b>{{ money(withdrawable) }}</b> 学元 <em class="bw-cny">{{ yuanOf(withdrawable) }}</em></span>
            <span class="bw-link">去提现<i class="fa-solid fa-chevron-right"></i></span>
          </button>

          <div class="bal-foot">
            <button class="daily-btn" :class="{ done: daily.claimed }" :disabled="daily.claimed || claiming" @click="claimDaily">
              <i :class="daily.claimed ? 'fa-solid fa-check' : 'fa-solid fa-calendar-day'"></i>
              <span v-if="claiming">领取中…</span>
              <span v-else-if="daily.claimed">今日已领 · 连签 {{ daily.streak }} 天</span>
              <span v-else>领今日津贴 +{{ money(daily.amount) }}</span>
            </button>
          </div>
        </div>

        <!-- 快捷操作 -->
        <div class="quick-row">
          <button class="quick" @click="openTransfer">
            <span class="q-ico blue"><SystemSymbol name="right-left" :size="22" /></span>
            <span class="q-txt">转账</span>
            <span v-if="transfers.counts.incoming" class="q-badge">{{ transfers.counts.incoming }}</span>
          </button>
          <button class="quick" @click="openPacket">
            <span class="q-ico red"><SystemSymbol name="envelope-open-text" :size="22" /></span>
            <span class="q-txt">发红包</span>
          </button>
          <button class="quick" @click="switchTab('withdraw')">
            <span class="q-ico purple"><SystemSymbol name="arrow-up-right" :size="22" /></span>
            <span class="q-txt">提现</span>
          </button>
          <button class="quick" @click="openRecharge">
            <span class="q-ico teal"><SystemSymbol name="plus-circle" :size="22" /></span>
            <span class="q-txt">充值</span>
          </button>
        </div>

        <button type="button" class="pay-set-row" @click="openPinSet">
          <span class="psr-ico"><i class="fa-solid fa-shield-halved"></i></span>
          <span class="psr-main">
            <span class="psr-title">支付密码</span>
            <span class="psr-sub">{{ payPinSet.set ? '已设置 · 修改或重设' : '转账或发红包前请先设置' }}</span>
          </span>
          <span class="psr-act"><i class="fa-solid fa-chevron-right"></i></span>
        </button>
        </section>

        <section class="wallet-workspace" aria-label="账本与服务">
        <!-- 分段 -->
        <div class="seg">
          <button
            v-for="t in tabs"
            :key="t.key"
            class="seg-btn"
            :class="{ active: tab === t.key }"
            :aria-pressed="tab === t.key"
            @click="switchTab(t.key)"
          >{{ t.label }}<span v-if="t.key === 'transfer' && transfers.counts.incoming" class="seg-dot" aria-label="有待收转账"></span></button>
        </div>

        <!-- ============ 明细 ============ -->
        <div v-if="tab === 'ledger'" class="panel">
          <div class="filters">
            <button
              v-for="f in filters"
              :key="f.key"
              class="filter"
              :class="{ active: direction === f.key }"
              @click="setDirection(f.key)"
             :aria-pressed="direction === f.key">{{ f.label }}</button>
            <span class="filter-sum">
              本月 <b class="sum-in">+{{ money(month.in) }}</b> / <b class="sum-out">-{{ money(month.out) }}</b> · {{ month.count }} 笔
            </span>
          </div>
          <!-- 类型筛选：找「我的红包流水」不用一条条翻 —— 点一下只见红包 -->
          <div class="kind-bar">
            <button
              v-for="k in kindFilters"
              :key="k.key"
              class="kind-chip"
              :class="{ active: ledgerKind === k.key }"
              @click="setLedgerKind(k.key)"
             :aria-pressed="ledgerKind === k.key">{{ k.label }}</button>
            <!-- 支付宝/微信都支持账单导出：给自己对账用，沿用当前筛选条件 -->
            <button type="button" class="kind-chip export-chip" :disabled="exporting || !rows.length" :title="'导出当前筛选的流水（已加载 ' + rows.length + ' 条）'" @click="exportLedger">
              <i class="fa-solid fa-file-arrow-down" aria-hidden="true"></i>{{ exporting ? '导出中…' : '导出流水' }}
            </button>
          </div>

          <div v-if="ledgerLoading && !rows.length" class="hint">加载中…</div>
          <div v-else-if="!rows.length" class="empty">
            <i class="fa-solid fa-receipt"></i>
            <p>还没有学元流水</p>
            <p class="empty-sub">先领今天的津贴，再给同学发个红包，这里就会开始记账</p>
            <!-- 空态不能只是「没有」：给三个能立刻点的下一步 -->
            <div style="margin-top:14px; display:flex; flex-wrap:wrap; justify-content:center; align-items:center;">
              <button v-if="!daily.claimed" class="daily-btn" style="margin:4px;" @click="claimDaily">
                领今日津贴 +{{ money(daily.amount) }}
              </button>
              <button class="table-btn sm" style="margin:4px;" @click="openPacket">给同学发红包</button>
              <button class="table-btn sm" style="margin:4px;" @click="switchTab('rank')">看看学元榜</button>
            </div>
          </div>
          <div v-else class="ledger">
            <div v-for="row in rows" :key="row.id" class="ledger-row">
              <span class="lr-ico" :class="row.delta_cent > 0 ? 'in' : 'out'">
                <i :class="kindIcon(row.kind)"></i>
              </span>
              <span class="lr-main">
                <span class="lr-title">{{ row.memo || row.kind_label }}</span>
                <span class="lr-sub">
                  <em v-if="row.pool_label" class="lr-pool" :class="row.pool">{{ row.pool_label }}</em>
                  {{ row.kind_label }} · {{ fmtTime(row.created_at) }}
                </span>
              </span>
              <span class="lr-right">
                <span class="lr-amount" :class="row.delta_cent > 0 ? 'in' : 'out'">{{ (row.delta_cent > 0 ? '+' : '') + money(row.delta) }}</span>
                <span class="lr-bal">余 {{ money(row.balance_after) }}</span>
              </span>
            </div>
            <button v-if="nextBeforeId" class="more-btn" :disabled="ledgerLoading" @click="loadMore">
              {{ ledgerLoading ? '加载中…' : '加载更多' }}
            </button>
          </div>
        </div>

        <!-- ============ 转账（待收款）============ -->
        <div v-else-if="tab === 'transfer'" class="panel">
          <div class="tr-hero">
            <div class="tr-hero-glow" aria-hidden="true"></div>
            <div class="tr-hero-main">
              <span class="tr-hero-kicker">待我收款</span>
              <span class="tr-hero-num">{{ money(transfers.counts.incoming_amount) }}<em>学元</em></span>
              <span class="tr-hero-sub">
                {{ transfers.counts.incoming
                  ? (transfers.counts.incoming + ' 笔转账等你确认，确认后才到账')
                  : '有人转给你时，这里会出现「收款」按钮' }}
              </span>
            </div>
            <button class="tr-hero-btn" type="button" @click="openTransfer">
              <i class="fa-solid fa-paper-plane"></i> 发起转账
            </button>
          </div>

          <div v-if="transfers.incoming.length" class="tr-group">
            <div class="tr-group-title">待我收款 <em>{{ transfers.incoming.length }}</em></div>
            <div v-for="t in transfers.incoming" :key="'tri' + t.id" class="tr-card tr-card--in">
              <span class="tr-ava">{{ initialOf(t.from_name) }}</span>
              <span class="tr-main">
                <span class="tr-name">{{ t.from_name }} <em>转给你</em></span>
                <span class="tr-note">{{ t.memo || '同学转账' }} · {{ transferPoolText(t) }} · {{ transferExpireText(t) }}</span>
              </span>
              <span class="tr-right">
                <span class="tr-amt in">+{{ money(t.amount) }}</span>
                <button class="tr-claim" type="button" @click="askClaimTransfer(t)">收款</button>
              </span>
            </div>
          </div>

          <div class="tr-group">
            <div class="tr-group-title">我发出的</div>
            <div v-if="transfersError" class="empty small">
              <i class="fa-solid fa-triangle-exclamation"></i>
              <p>转账记录加载失败，请点右上角刷新</p>
            </div>
            <div v-else-if="!transfers.outgoing.length" class="empty small">
              <i class="fa-solid fa-paper-plane"></i>
              <p>还没转过账</p>
              <p class="empty-sub">转出去的钱先冻结，对方确认后才到对方账上</p>
            </div>
            <div v-for="t in transfers.outgoing" :key="'tro' + t.id" class="tr-card">
              <span class="tr-ava out">{{ initialOf(t.to_name) }}</span>
              <span class="tr-main">
                <span class="tr-name">给 {{ t.to_name }}
                  <em class="tr-state" :class="t.status">{{ transferStateText(t) }}</em>
                </span>
                <span class="tr-note">
                  {{ t.memo || '同学转账' }} · {{ transferPoolText(t) }}
                  <template v-if="t.status === 'pending'"> · {{ transferExpireText(t) }}</template>
                  <template v-else-if="t.status === 'claimed'"> · 对方已收下</template>
                </span>
              </span>
              <span class="tr-right">
                <span class="tr-amt" :class="{ 'is-pending': t.status === 'pending' }">-{{ money(t.amount) }}</span>
                <button v-if="t.status === 'pending'" class="tr-cancel" type="button" @click="cancelTransfer(t)">撤回</button>
              </span>
            </div>
          </div>

          <p class="tr-tip">
            转账发出后钱先冻结在自己名下，对方点「收款」才真正到账；24 小时没人收，学元自动退回。
            跨班转账仍为实时到账（对班不在线时无法等待确认）。
          </p>
        </div>

        <!-- ============ 红包 ============ -->
        <div v-else-if="tab === 'packets'" class="panel">
          <div class="pkt-actions">
            <button class="pkt-send" @click="openPacket">
              <i class="fa-solid fa-envelope-open-text"></i> 发一个红包
            </button>
            <button class="pkt-code-btn" @click="openClaimCode">
              <i class="fa-solid fa-keyboard"></i> 红包码 / 口令
            </button>
          </div>
          <div class="pkt-tip">
            本班红包在下面直接拆；跨班红包会得到一个 6 位红包码，凭码领取。聊天里的红包点气泡也能领。24 小时没领完，剩余自动退回。
          </div>

          <div v-if="packets.available.length" class="pkt-avail">
            <div class="pkt-avail-head">
              <span>可领红包</span>
              <em>{{ packets.available.length }}</em>
            </div>
            <div v-for="p in packets.available" :key="'a' + p.id" class="pkt-card avail">
              <span class="pkt-face gold pkt-face-seal">学</span>
              <span class="pkt-main">
                <span class="pkt-title">{{ p.sender_name }} 的红包 · {{ money(p.total) }} 学元</span>
                <span class="pkt-sub">
                  {{ p.note || '恭喜发财' }} · 还剩 {{ p.remaining_count }} 个 · {{ packetStateShort(p) }}
                  <em v-if="p.kind === 'designated'" class="pkt-tag">给你的</em>
                </span>
              </span>
              <button class="pkt-claim" type="button" :disabled="claimingPacketId === p.id" @click="claimPacket(p)">
                {{ claimingPacketId === p.id ? '…' : (p.kind === 'phrase' ? '输口令' : '拆') }}
              </button>
            </div>
          </div>

          <div v-if="packets.mineCross && packets.mineCross.length" class="pkt-codes">
            <div class="pkt-codes-head">我的跨班红包码</div>
            <div v-for="p in packets.mineCross" :key="'x' + p.id" class="pkt-code-row">
              <span class="pcr-code">{{ p.code }}</span>
              <span class="pcr-main">{{ p.note || '红包' }} · {{ money(p.total) }} 元 / {{ p.count }} 个</span>
              <span class="pcr-left">{{ p.remaining_count > 0 ? ('还剩 ' + p.remaining_count) : '已领完' }}</span>
              <button class="pcr-copy" @click="copyPacketCode(p.code)">{{ copiedCode === p.code ? '已复制' : '复制' }}</button>
            </div>
          </div>

          <div class="sec-title">我发出的</div>
          <div v-if="!packets.mine.length" class="empty small">
            <i class="fa-solid fa-paper-plane"></i>
            <p>还没发过红包</p>
          </div>
          <div v-else class="pkt-list">
            <div v-for="p in packets.mine" :key="'m' + p.id" class="pkt-card mine" @click="openPktDetail(p)" role="button" tabindex="0" :aria-label="(p.note || '红包') + '领取记录'" @keydown.enter="openPktDetail(p)" @keydown.space.prevent="openPktDetail(p)">
              <span class="pkt-face gold pkt-face-seal">学</span>
              <span class="pkt-main">
                <span class="pkt-title">{{ p.note || '红包' }} · {{ money(p.total) }} 学元</span>
                <span class="pkt-sub">{{ p.claimed_count }}/{{ p.count }} 已领 · {{ packetStateText(p) }}</span>
              </span>
              <span class="pkt-state" :class="p.status">{{ packetStateShort(p) }}</span>
              <i class="fa-solid fa-chevron-right pkt-more"></i>
            </div>
          </div>

          <div class="sec-title">我领到的</div>
          <div v-if="!packets.claimed.length" class="empty small">
            <i class="fa-solid fa-hand-holding-heart"></i>
            <p>还没抢到过红包</p>
          </div>
          <div v-else class="pkt-list">
            <div v-for="c in packets.claimed" :key="'c' + c.id + c.created_at" class="pkt-card claimed">
              <span class="pkt-face"><i class="fa-solid fa-check"></i></span>
              <span class="pkt-main">
                <span class="pkt-title">{{ c.sender_name }} 的红包</span>
                <span class="pkt-sub">{{ c.note || '恭喜发财' }} · {{ fmtTime(c.created_at) }}</span>
              </span>
              <span class="pkt-amount in">+{{ money(c.amount) }}</span>
            </div>
          </div>
        </div>

        <!-- ============ 收款 / 群收款 ============ -->
        <div v-else-if="tab === 'collect'" class="panel">
          <div class="ct-head">
            <div>
              <div class="sec-title">收款</div>
              <div class="ct-desc">向同学收一份钱，或在群里按总额均摊 —— 付了才算</div>
            </div>
            <button class="ct-btn" @click="openCollectForm">发起收款</button>
          </div>

          <div v-if="collectTodo.length" class="ct-group">
            <div class="ct-group-title">待我付款</div>
            <div v-for="c in collectTodo" :key="'todo' + c.id" class="ct-item">
              <div class="ct-main">
                <div class="ct-name">{{ c.title }}</div>
                <div class="ct-sub">{{ c.creator }} 发起 · {{ c.mode === 'split' ? '群收款 · 你这份' : '每人' }} {{ money(c.my_amount) }} 学元</div>
              </div>
              <button class="ct-btn" @click="startPayCollect(c)">付 {{ money(c.my_amount) }}</button>
            </div>
          </div>

          <div v-if="collects.created.length" class="ct-group">
            <div class="ct-group-title">我发起的</div>
            <div v-for="c in collects.created" :key="'mine' + c.id" class="ct-item">
              <div class="ct-main">
                <div class="ct-name">
                  {{ c.title }}
                  <em class="ct-tag">{{ c.mode === 'split' ? '群收款' : '收款' }}</em>
                  <em class="ct-tag" :class="c.status === 'closed' ? 'off' : (c.expired ? 'warn' : 'on')">
                    {{ c.status === 'closed' ? '已结束' : (c.expired ? '已过期' : '进行中') }}
                  </em>
                </div>
                <div class="ct-sub">
                  {{ c.paid_count }}/{{ c.member_count }} 人已付 · 收 {{ money(c.paid) }} / {{ money(c.total) }} 学元
                </div>
              </div>
              <button v-if="c.status === 'open'" class="ct-btn ghost" @click="endCollect(c)">结束</button>
            </div>
          </div>

          <div v-if="!collectTodo.length && !collects.created.length" class="empty small">
            <i :class="collectError ? 'fa-solid fa-triangle-exclamation' : 'fa-solid fa-users'"></i>
            <p>{{ collectError ? '收款列表加载失败，请重新打开钱包页' : '还没有收款单' }}</p>
          </div>
        </div>

        <!-- ============ 提现 ============ -->
        <div v-else-if="tab === 'withdraw'" class="panel">
          <div class="wd-hero">
            <span class="wd-hero-label">可提现学元</span>
            <span class="wd-hero-num">{{ money(withdrawable) }}</span>
            <span class="wd-hero-tip">只有线下向班管充值的学元能提现；赠送学元和投资收益都不能提现，防止把系统赠金套成现金。</span>
          </div>

          <div class="wd-form">
            <div class="pay-row">
              <span>提现金额</span>
              <input :value="withdraw.amount" type="text" inputmode="decimal" maxlength="12" class="amount-input"
                :placeholder="'最低 ' + limitText(limits.withdraw_min)" aria-label="提现金额（学元）" @input="onMoneyInput(withdraw, 'amount', $event)" />
            </div>
            <div class="pay-row">
              <span>备注</span>
              <input v-model="withdraw.memo" maxlength="30" placeholder="选填，给班管看" aria-label="提现备注（选填）" />
            </div>
            <div class="wd-hint">
              1 元 = {{ money(yuanRate) }} 学元 · 单笔 {{ limitText(limits.withdraw_min) }}–{{ limitText(limits.withdraw) }} 学元。
              提交后学元先冻结，班管审批通过并当面给你现金后才真正扣除。
            </div>
            <button class="pay-primary" :disabled="withdraw.busy || !canWithdraw" @click="submitWithdraw">
              {{ withdraw.busy ? '提交中…' : '申请提现' }}
            </button>
          </div>

          <div class="sec-title">我的提现记录</div>
          <div v-if="!withdrawals.length" class="empty small">
            <i class="fa-solid fa-money-bill-wave"></i>
            <p>还没有提现记录</p>
          </div>
          <div v-else class="wd-list">
            <div v-for="w in withdrawals" :key="w.id" class="wd-row">
              <span class="wd-ico" :class="w.status">
                <i :class="w.status === 'pending' ? 'fa-solid fa-hourglass-half' : (w.status === 'paid' ? 'fa-solid fa-check' : 'fa-solid fa-rotate-left')"></i>
              </span>
              <span class="wd-main">
                <span class="wd-title">{{ money(w.amount) }} 学元<em class="wd-status" :class="w.status">{{ withdrawStatusText(w.status) }}</em></span>
                <span class="wd-sub">{{ fmtTime(w.created_at) }}<template v-if="w.review_memo"> · {{ w.review_memo }}</template></span>
              </span>
              <button v-if="w.status === 'pending'" class="wd-cancel" :disabled="withdraw.busy" @click="cancelWithdraw(w)">撤销</button>
            </div>
          </div>
        </div>

        <!-- ============ 排行 ============ -->
        <div v-else-if="tab === 'rank'" class="panel">
          <div class="rank-head">
            <span>班级学元榜</span>
            <span class="rank-mine" v-if="rankMe">我的名次 <b>#{{ rankMe.rank }}</b> · {{ money(rankMe.balance) }}</span>
          </div>
          <div v-if="!rank.length" class="hint">加载中…</div>
          <div v-else class="rank-list">
            <div v-for="r in rank" :key="r.user_id" class="rank-row" :class="{ me: r.is_me }">
              <span class="rank-no" :class="'top' + r.rank">{{ r.rank }}</span>
              <span class="rank-name">{{ r.net_name || r.real_name || r.user_id }}<em v-if="r.is_me">我</em></span>
              <span class="rank-bal">{{ money(r.balance) }}</span>
            </div>
          </div>
          <p class="rank-tip">榜单只统计余额，不含冻结。钱多不代表会投资 —— 证券里的收益率榜更值得看。</p>
        </div>

        <!-- ============ 集市（小铺已搬去社区，这里只留指路牌） ============ -->
        <div v-else-if="tab === 'shop'" class="panel">
          <div class="shop-moved">
            <div class="sm-lamps" aria-hidden="true"><i class="fa-solid fa-store"></i></div>
            <h3>小铺搬到社区集市啦</h3>
            <p class="sm-desc">官铺、同学摊位、我的摊位，都可以在社区集市中找到。</p>
            <button class="sm-go" type="button" @click="goMarket">去社区集市 →</button>
            <p class="sm-note">还是只能用自己充值的学元买东西；赠送学元可以转账、发红包。</p>
          </div>
        </div>

        <!-- ============ 个性化装扮（红包皮肤 / 主页皮肤） ============ -->
        <div v-else-if="tab === 'dress'" class="panel">
          <div v-if="dressLoading" class="hint">加载中…</div>
          <template v-else>
            <div class="dress-sec">
              <div class="dress-sec-head">
                <span class="dress-sec-title">红包皮肤</span>
                <span class="dress-sec-sub">装备后，你发出的红包就是这枚封</span>
              </div>
              <div class="dress-grid">
                <div
                  v-for="it in dressItems.packet_skin"
                  :key="it.code"
                  class="dress-card"
                  :class="{ equipped: it.equipped }"
                >
                  <span class="dress-preview" :style="dressPacketPreview(it.code)">
                    <em class="dress-preview-seal">学</em>
                  </span>
                  <span class="dress-name">{{ it.name }}</span>
                  <span class="dress-desc">{{ it.desc }}</span>
                  <button
                    v-if="it.equipped"
                    class="dress-btn dress-btn--on"
                    @click="dressEquip('packet_skin', '')"
                  >使用中 · 卸下</button>
                  <button
                    v-else-if="it.owned"
                    class="dress-btn"
                    @click="dressEquip('packet_skin', it.code)"
                  >装备</button>
                  <button
                    v-else
                    class="dress-btn dress-btn--buy"
                    @click="dressBuyAsk('packet_skin', it)"
                  >{{ it.price_cent > 0 ? (money(it.price_cent) + ' 学元') : '免费领取' }}</button>
                </div>
              </div>
            </div>

            <div class="dress-sec">
              <div class="dress-sec-head">
                <span class="dress-sec-title">主页皮肤</span>
                <span class="dress-sec-sub">看你的人，主页就是这颜色</span>
              </div>
              <div class="dress-grid">
                <div
                  v-for="it in dressItems.profile_skin"
                  :key="it.code"
                  class="dress-card"
                  :class="{ equipped: it.equipped }"
                >
                  <span class="dress-preview" :style="dressProfilePreview(it.code)"></span>
                  <span class="dress-name">{{ it.name }}</span>
                  <span class="dress-desc">{{ it.desc }}</span>
                  <button
                    v-if="it.equipped"
                    class="dress-btn dress-btn--on"
                    @click="dressEquip('profile_skin', '')"
                  >使用中 · 卸下</button>
                  <button
                    v-else-if="it.owned"
                    class="dress-btn"
                    @click="dressEquip('profile_skin', it.code)"
                  >装备</button>
                  <button
                    v-else
                    class="dress-btn dress-btn--buy"
                    @click="dressBuyAsk('profile_skin', it)"
                  >{{ it.price_cent > 0 ? (money(it.price_cent) + ' 学元') : '免费领取' }}</button>
                </div>
              </div>
            </div>
            <div class="dress-note">购买走学元账本（充值学元），需要支付密码；皮肤一穿上，收红包的同学立刻能看到。</div>
          </template>
        </div>

        <!-- ============ 投资进出（赠金 ⇄ 练习金） ============ -->
        <div v-else-if="tab === 'invest'" class="panel">
          <div class="inv-head">
            <span class="inv-ico"><i class="fa-solid fa-chart-line"></i></span>
            <div>
              <div class="inv-title">投资进出</div>
              <div class="inv-sub">赠送学元可以转进「学元证券」当本金；炒股赚的也能撤回来发红包、送同学。</div>
            </div>
          </div>

          <div class="inv-grid">
            <div class="inv-cell">
              <span>赠送学元 · 可转出</span>
              <b>{{ money(account.available_grant) }}</b>
              <em>不可提现</em>
            </div>
            <div class="inv-cell">
              <span>练习金 · 证券里</span>
              <b>{{ money(account.practice) }}</b>
              <em>可用 {{ money(account.available_practice) }}，挂单冻结的部分不能撤</em>
            </div>
          </div>

          <div class="inv-form">
            <input :value="investAmount" class="inv-input" type="text" inputmode="decimal" maxlength="12" placeholder="金额（学元）"
            aria-label="金额（学元）" @input="onInvestAmountInput" />
            <button class="inv-go primary" :disabled="investBusy" @click="submitInvest('in')">
              {{ investBusy ? '处理中…' : '转入投资' }}
            </button>
            <button class="inv-go" :disabled="investBusy" @click="submitInvest('out')">撤出到钱包</button>
          </div>
          <p v-if="investErr" class="inv-err">{{ investErr }}</p>
          <p class="inv-tip">
            1:1 不收手续费，钱始终在你自己名下。<b>充值的真钱不参与</b>：进不了股市，股市里也变不出现金。
            撤出的钱仍是赠金：可以转账、发红包、送同学，但买不了小铺的东西，也不能提现。
          </p>
          <div class="credit-moved" @click="goStockCredit" role="button" tabindex="0" @keydown.enter="goStockCredit" @keydown.space.prevent="goStockCredit">
            <i class="fa-solid fa-hand-holding-dollar"></i>
            <span class="cm-main">
              <b>信用 / 借款</b>
              <em>已搬到「学元证券」的信用页：信用分、周转贷、分期贷、投资贷</em>
            </span>
            <span class="cm-go">去学元证券 →</span>
          </div>
        </div>

        <!-- 学元来源 -->
        <div class="sources">
          <div class="bal-week">本周 <b class="in">+{{ money(week.in) }}</b> / <b class="out">-{{ money(week.out) }}</b></div>
          <div class="src-head">
            <span>学元从哪来</span>
            <span class="src-note">赠送学元不可提现 · 充值请找班管</span>
          </div>
          <div class="src-grid">
            <div v-for="s in sources" :key="s.name" class="src-item">
              <span class="src-ico"><i :class="srcIcon(s.icon)"></i></span>
              <span class="src-main">
                <span class="src-name">{{ s.name }}<em>{{ s.amount }}</em></span>
                <span class="src-desc">{{ s.note }}</span>
              </span>
            </div>
          </div>
        </div>
        </section>
      </div>
    </div>

    <!-- 转账：沿用系统支付页与原有支付流程。 -->
    <PayPage
      :visible="transfer.open"
      :title="transfer.step === 'pin' ? '转账' : '转账给同学'"
      @close="closeTransfer"
    >
      <div v-if="transfer.step === 'form'" class="pay-form pay-form--tr">
        <div class="pay-hero">
          <div class="pay-hero-head">
            <span class="pay-hero-label">转账金额</span>
            <span class="pay-hero-note">{{ transfer.cross ? '跨班实时到账' : '对方确认后才到账' }}</span>
          </div>
          <div class="pay-amount">
            <span class="pay-currency">学</span>
            <input :value="transfer.amount" type="text" inputmode="decimal" maxlength="12" class="pay-amount-input"
              placeholder="0.00" aria-label="转账金额（学元）" @input="onTransferAmountInput" />
          </div>
          <div class="quick-row">
            <button v-for="q in quickAmounts" :key="q" class="quick-chip" :class="{ active: Number(transfer.amount) === q }"
              @click="transfer.amount = String(q)" :aria-pressed="Number(transfer.amount) === q">{{ q }}</button>
          </div>
        </div>

        <div class="pay-block">
          <div class="pay-block-head">
            <span>转给谁</span>
            <em v-if="!transfer.peerName">按名字或学号找，也可以直接点</em>
          </div>
          <div v-if="transfer.peerName" class="peer-picked peer-picked--card">
            <span class="pp-ava">{{ initialOf(transfer.peerName) }}</span>
            <span class="pp-main">
              <b>{{ transfer.peerName }}</b>
              <em class="pp-id">学号 {{ transfer.to }}</em>
            </span>
            <span v-if="transfer.cross" class="cp-cross">跨班</span>
            <button class="pp-change" @click="clearPeer">重选</button>
          </div>
          <template v-else>
            <div class="pay-row">
              <span>收款人</span>
              <input v-model.trim="peopleQ" type="text" placeholder="输入名字筛选，或直接点下面" @input="onSearchPeer" aria-label="筛选同学名字或学号" />
            </div>
            <div v-if="recentPeers.length" class="recent-peers">
              <span class="rp-label">最近</span>
              <button v-for="p in recentPeers" :key="'r' + p.name" class="rp-chip" @click="pickRecent(p)">{{ p.name }}</button>
            </div>
            <div class="people-list">
              <button v-for="p in filteredPeople" :key="p.user_id" class="people-item" @click="pickPeer(p)">
                <span class="pi-ava">{{ initialOf(p.name) }}</span>
                <span class="pi-name">{{ p.name }}</span>
                <span class="pi-id">{{ p.user_id }}</span>
                <span v-if="p.class_admin" class="cp-admin">班管</span>
                <span v-if="p.remote" class="cp-cross">跨班</span>
              </button>
              <div v-if="!filteredPeople.length" class="people-empty">{{ peopleError ? '同学名单加载失败，请重新打开钱包重试' : '没有匹配的同学（外班同学要两个班连通后才会出现）' }}</div>
            </div>
          </template>
        </div>

        <div class="pay-block">
          <div class="pay-block-head">
            <span>转账说明</span>
            <em>选填，对方能看到</em>
          </div>
          <input v-model="transfer.memo" class="memo-input" maxlength="30" placeholder="写一句，比如「还你的班费」" aria-label="转账说明（选填）" />
          <div class="memo-chips">
            <button v-for="m in memoPresets" :key="m" type="button" class="memo-chip"
              :class="{ active: transfer.memo === m }" @click="pickMemo(m)">{{ m }}</button>
          </div>
        </div>

        <!-- 转账小票：选完人、填完钱才出现，付款前最后核对一眼 -->
        <div v-if="transfer.peerName && Number(transfer.amount) > 0" class="tr-preview">
          <span class="trp-ava">{{ initialOf(transfer.peerName) }}</span>
          <span class="trp-main">
            <b>转给 {{ transfer.peerName }}</b>
            <em>{{ transfer.memo || '同学转账' }}</em>
          </span>
          <span class="trp-amt">{{ money(transfer.amount) }}<em>学元</em></span>
        </div>

        <div class="pay-hint">
          可用学元 {{ money(account.available) }}（充值 {{ money(account.available_cash) }} + 赠送 {{ money(account.available_grant) }}） · 单笔最多 {{ limitText(limits.transfer) }} 学元 · 今日还可转出 {{ limitText(limits.daily_left) }} 学元。
          <br />下一步可以在支付页选择用哪种学元（默认赠送学元）。
        </div>
        <div class="tr-submit">
          <button class="pay-primary" :disabled="transfer.busy" @click="transferNext">下一步</button>
        </div>
      </div>
      <PayPinPad
        v-else
        :title="'转给 ' + (transfer.peerName || transfer.to || '同学')"
        :amount="(transfer.amount || '0') + ' 学元'"
        :subtitle="transfer.cross ? '转账 · 跨班实时到账' : '转账 · 对方确认后到账'"
        :error="transfer.pinError"
        :disabled="transfer.busy"
        :pool.sync="transfer.pool"
        :cash-available="Number(account.available_cash)"
        :grant-available="Number(account.available_grant)"
        show-pool
        @submit="submitTransfer"
        @cancel="closeTransfer"
        @forgot="forgotPin"
      />
    </PayPage>

    <!-- ============ 收款确认（对方转来的钱，点了才入账）============ -->
    <PayPage :visible="claimTx.open" title="收款" :subtitle="claimTx.item ? (claimTx.item.from_name + ' 转给你') : ''" @close="claimTx.open = false">
      <div v-if="claimTx.item" class="claim-tr">
        <div class="ctr-ava">{{ initialOf(claimTx.item.from_name) }}</div>
        <div class="ctr-title">{{ claimTx.item.from_name }} 转给你</div>
        <div class="ctr-amount">+{{ money(claimTx.item.amount) }}<em>学元</em></div>
        <div v-if="claimTx.item.memo" class="ctr-memo">“{{ claimTx.item.memo }}”</div>
        <div class="ctr-meta">
          {{ transferPoolText(claimTx.item) }} · {{ transferExpireText(claimTx.item) }}
        </div>
        <div class="ctr-hint">收款不需要支付密码；钱会直接进你的学元余额。</div>
        <p v-if="claimTx.error" class="ctr-err">{{ claimTx.error }}</p>
        <button class="pay-primary" :disabled="claimTx.busy" @click="submitClaimTransfer">
          {{ claimTx.busy ? '收款中…' : '确认收款' }}
        </button>
        <button class="pin-mode-link" @click="claimTx.open = false">稍后再说</button>
      </div>
    </PayPage>

    <!-- ============ 发红包（全屏）============ -->
    <PayPage
      :visible="packet.open"
      :title="packet.step === 'pin' ? '发红包' : '塞钱进红包'"
      @close="closePacket"
    >
      <div v-if="packet.step === 'form'" class="pay-form pay-form--packet">
        <!-- 红包预览：金额、祝福语、范围实时反映在封面上，塞钱前后都能看到「我要发出去的是什么」 -->
        <div class="pk-preview">
          <div class="pkp-flap" aria-hidden="true"></div>
          <div class="pkp-seal">学</div>
          <div class="pkp-main">
            <div class="pkp-note">{{ packet.note || (packet.kind === 'phrase' ? '口令红包' : '恭喜发财') }}</div>
            <div class="pkp-amt">{{ packet.total ? money(packet.total) : '0.00' }}<em>学元</em></div>
            <div class="pkp-sub">
              {{ packet.kind === 'designated'
                ? ('发给 ' + packet.targets.length + ' 位同学 · 每人一份')
                : ('共 ' + (packet.count || 1) + ' 个 · ' + (packet.scope === 'cross' ? '跨班' : '本班')) }}
            </div>
          </div>
        </div>

        <div class="pay-amount pay-amount--packet">
          <span class="pay-currency">学</span>
          <input :value="packet.total" type="text" inputmode="decimal" maxlength="12" class="pay-amount-input"
            placeholder="0.00" aria-label="红包总金额（学元）" @input="onMoneyInput(packet, 'total', $event)" />
        </div>
        <div class="pay-row">
          <span>玩法</span>
          <div class="scope-seg">
            <button :class="{ active: packet.kind === 'normal' }" @click="packet.kind = 'normal'" :aria-pressed="packet.kind === 'normal'">拼手气</button>
            <button :class="{ active: packet.kind === 'designated' }" @click="packet.kind = 'designated'" :aria-pressed="packet.kind === 'designated'">指定</button>
            <button :class="{ active: packet.kind === 'phrase' }" @click="packet.kind = 'phrase'" :aria-pressed="packet.kind === 'phrase'">口令</button>
          </div>
        </div>
        <div class="pay-row" v-if="packet.kind !== 'designated'">
          <span>发给谁</span>
          <div class="scope-seg">
            <button :class="{ active: packet.scope === 'local' }" @click="packet.scope = 'local'" :aria-pressed="packet.scope === 'local'">本班</button>
            <button :class="{ active: packet.scope === 'cross' }" @click="packet.scope = 'cross'" :aria-pressed="packet.scope === 'cross'">跨班</button>
          </div>
        </div>

        <div v-if="packet.kind === 'designated'" class="pkt-pick">
          <div class="pp-head">
            <span>选同学（{{ packet.targets.length }} 人，每人约 {{ perTarget }} 学元）</span>
          </div>
          <div class="pay-row" style="border-bottom:none;padding-bottom:6px">
            <span>筛选</span>
            <input v-model.trim="peopleQ" type="text" placeholder="名字 / 学号" aria-label="筛选同学名字或学号" />
          </div>
          <div class="people-list pick">
            <button v-for="p in filteredPeople" :key="'pk' + p.user_id" class="people-item"
              :class="{ picked: packet.targets.indexOf(p.user_id) >= 0 }" @click="toggleTarget(p)">
              <span class="pi-name">{{ p.name }}</span>
              <span class="pi-id">{{ p.user_id }}</span>
              <span v-if="p.class_admin" class="cp-admin">班管</span>
              <span v-if="p.remote" class="cp-cross">跨班</span>
              <i class="pi-check fa-solid fa-check"></i>
            </button>
            <div v-if="!filteredPeople.length" class="people-empty">{{ peopleError ? '同学名单加载失败，请重新打开钱包重试' : '没有匹配的同学' }}</div>
          </div>
        </div>

        <div class="pay-row" v-if="packet.kind !== 'designated'">
          <span>个数</span>
          <input v-model="packet.count" type="tel" placeholder="1–20" aria-label="红包个数" />
        </div>
        <div class="pay-row">
          <span>{{ packet.kind === 'phrase' ? '口令' : '祝福语' }}</span>
          <input v-model="packet.note" :maxlength="packet.kind === 'phrase' ? 12 : 20"
            :placeholder="packet.kind === 'phrase' ? '领红包要输这句口令' : '恭喜发财'" aria-label="祝福语或口令" />
        </div>
        <div class="pay-hint">
          <template v-if="packet.kind === 'designated'">
            只有选中的同学能领，每人分到 {{ perTarget }} 学元；含外班同学会自动生成红包码。24 小时没领完自动退回。
          </template>
          <template v-else-if="packet.kind === 'phrase'">
            同学领红包时必须<b>原样输入口令</b>；发到聊天里，让大家照着输。24 小时没领完自动退回。
          </template>
          <template v-else>
            发出去先冻结，同学领到才真正扣款；{{ limits.packet_count || '—' }} 个封顶，今日还可转出 {{ limitText(limits.daily_left) }} 学元。
            <template v-if="packet.scope === 'cross'"><br />跨班红包会生成 6 位红包码，同学在「红包 → 输入红包码」里领取。</template>
            24 小时没领完自动退回。<br />
          </template>
          下一步可以在支付页选择用哪种学元（默认赠送学元，可切换充值学元）。
        </div>
        <button class="pay-primary pay-primary--packet" :disabled="packet.busy || !packetReady" @click="packetNext">塞钱进红包</button>
      </div>
      <PayPinPad
        v-else
        :title="'塞钱进红包'"
        :amount="(packet.total || '0') + ' 学元'"
        :subtitle="packet.kind === 'designated'
          ? ('发给 ' + packet.targets.length + ' 位同学')
          : ('共 ' + (packet.count || 1) + ' 个红包')"
        :error="packet.pinError"
        :disabled="packet.busy"
        :pool.sync="packet.pool"
        :cash-available="Number(account.available_cash)"
        :grant-available="Number(account.available_grant)"
        show-pool
        @submit="submitPacket"
        @cancel="closePacket"
        @forgot="forgotPin"
      />
    </PayPage>

    <!-- ============ 发起收款 / 群收款 ============ -->
    <PayPage :visible="collectForm.open" title="发起收款" subtitle="每人付一份，付了才算" @close="closeCollectForm">
      <div class="pay-form">
        <div class="pay-row">
          <span>方式</span>
          <div class="scope-seg">
            <button :class="{ active: collectForm.mode === 'fixed' }" :aria-pressed="collectForm.mode === 'fixed'"
              @click="collectForm.mode = 'fixed'">每人固定</button>
            <button :class="{ active: collectForm.mode === 'split' }" :aria-pressed="collectForm.mode === 'split'"
              @click="collectForm.mode = 'split'">群收款均摊</button>
          </div>
        </div>
        <div class="pay-row">
          <span>事由</span>
          <input v-model.trim="collectForm.title" maxlength="40" placeholder="如：运动会买水" aria-label="收款事由" />
        </div>
        <div class="pay-row">
          <span>{{ collectForm.mode === 'split' ? '总额' : '每人' }}</span>
          <input :value="collectForm.mode === 'split' ? collectForm.total : collectForm.per" type="text"
            inputmode="decimal" maxlength="12"
            :placeholder="collectForm.mode === 'split' ? '收款总额（学元）' : '每人金额（学元）'"
            :aria-label="collectForm.mode === 'split' ? '收款总额（学元）' : '每人金额（学元）'" @input="onCollectAmountInput" />
        </div>
        <div class="pay-row" style="border-bottom:none">
          <span>筛选</span>
          <input v-model.trim="peopleQ" type="text" placeholder="名字 / 学号" aria-label="筛选同学名字或学号" />
        </div>
        <div class="people-list pick">
          <button v-for="p in filteredPeople" :key="'ct' + p.user_id" class="people-item"
            :class="{ picked: collectForm.members.indexOf(p.user_id) >= 0 }" @click="toggleCollectMember(p)">
            <span class="pi-name">{{ p.name }}</span>
            <span class="pi-id">{{ p.user_id }}</span>
            <i class="pi-check fa-solid fa-check"></i>
          </button>
          <div v-if="!filteredPeople.length" class="people-empty">{{ peopleError ? '同学名单加载失败，请重新打开钱包重试' : '没有匹配的同学' }}</div>
        </div>
        <div class="pay-hint">
          {{ collectForm.mode === 'split'
            ? ('共 ' + collectForm.members.length + ' 人，总额 ' + money(collectFormTotal) + ' 学元 · 每人约 ' + money(collectPerTarget) + ' 学元（余数由最后一位承担）')
            : ('已选 ' + collectForm.members.length + ' 人，合计 ' + money(collectFormTotal) + ' 学元') }}。
          每人付款时要用支付密码；你自己不用付这一份。
        </div>
        <button class="pay-primary" :disabled="!canCreateCollect" @click="submitCollectForm">
          {{ collectForm.busy ? '创建中…' : '发出收款单' }}
        </button>
      </div>
    </PayPage>

    <!-- ============ 收款付款 ============ -->
    <PayPage :visible="collectPay.open" :title="collectPay.step === 'pin' ? '收款付款' : '确认付款'" @close="closePayCollect">
      <div v-if="collectPay.step === 'form'" class="pay-form">
        <div class="ct-summary" v-if="collectPay.item">
          <div class="ct-summary-title">{{ collectPay.item.title }}</div>
          <div class="ct-summary-sub">
            {{ collectPay.item.creator }} 发起 · {{ collectPay.item.paid_count }}/{{ collectPay.item.member_count }} 人已付
            · {{ collectPay.item.mode === 'split' ? '群收款均摊' : '每人固定' }}
          </div>
        </div>
        <div class="pay-amount">
          <span class="pay-currency">学</span>
          <span class="ct-amount">{{ money(collectPay.item ? collectPay.item.my_amount : 0) }}</span>
        </div>
        <div class="pay-hint">付款后不能撤销；这笔钱会直接进发起人的学元余额。</div>
        <button class="pay-primary" :disabled="!collectPay.item" @click="collectPay.step = 'pin'">去付款</button>
      </div>
      <PayPinPad
        v-else
        :title="'收款付款'"
        :amount="money(collectPay.item ? collectPay.item.my_amount : 0) + ' 学元'"
        :subtitle="collectPay.item ? collectPay.item.title : ''"
        :error="collectPay.error"
        :disabled="collectPay.busy"
        :pool.sync="collectPay.pool"
        :cash-available="Number(account.available_cash)"
        :grant-available="Number(account.available_grant)"
        show-pool
        @submit="submitPayCollect"
        @cancel="closePayCollect"
        @forgot="forgotPin"
      />
    </PayPage>

    <!-- ============ 输入红包码 / 口令领取 ============ -->
    <PayPage :visible="claimCode.open" :title="claimCode.mode === 'phrase' ? '输口令领红包' : '输入红包码'" subtitle="跨班红包也能领" @close="claimCode.open = false">
      <div class="pay-form">
        <div v-if="claimCode.info" class="claim-preview">
          <div class="cp-face"><i class="fa-solid fa-envelope-open-text"></i></div>
          <div class="cp-main">
            <div class="cp-title">{{ claimCode.info.sender_name }} 的{{ kindText(claimCode.info.kind) }}</div>
            <div class="cp-sub">
              {{ claimCode.info.note || '恭喜发财' }} · 还剩 {{ claimCode.info.remaining_count }}/{{ claimCode.info.count }} 个
              <span v-if="claimCode.info.cross" class="cp-cross">跨班</span>
            </div>
          </div>
        </div>

        <div class="claim-input" :class="{ 'claim-input--phrase': claimCode.mode === 'phrase' }">
          <input
            v-model.trim="claimCode.input"
            :maxlength="claimCode.mode === 'phrase' ? 12 : 12"
            class="claim-code-input"
            :class="{ 'phrase': claimCode.mode === 'phrase' }"
            :placeholder="claimCode.mode === 'phrase' ? '输入口令' : '6 位红包码'"
            @input="claimCode.error = ''" aria-label="红包码或口令"
          />
        </div>

        <div class="pay-hint" :style="claimCode.error ? 'color:#E4574F' : ''">
          {{ claimCode.error || (claimCode.info
            ? (claimCode.mode === 'phrase' ? '口令对了才能拆，试试看' : '确认是这个红包，再点下面的按钮')
            : (claimCode.mode === 'phrase' ? '发红包的人写了句口令，原样输入就能领' : '字母 O/0、I/1 不会出现在红包码里')) }}
        </div>

        <button v-if="!claimCode.info" class="pay-primary" :disabled="claimCode.busy" @click="lookupCode">
          {{ claimCode.busy ? '查找中…' : '查找红包' }}
        </button>
        <button v-else class="pay-primary" :disabled="claimCode.busy" @click="submitClaimCode">
          {{ claimCode.busy ? '领取中…' : '领取红包' }}
        </button>
        <button v-if="claimCode.info" class="pin-mode-link" @click="resetClaim">换一个红包</button>
      </div>
    </PayPage>

    <!-- ============ 购买装扮确认（支付密码） ============ -->
    <PayPage :visible="dress.pin.open" title="购买装扮" :subtitle="dress.pin.item ? dress.pin.item.name : ''" @close="dress.pin.open = false">
      <div class="dress-buy">
        <PayPinPad
          :title="dress.pin.item ? ('「' + dress.pin.item.name + '」') : ''"
          :amount="dressPinAmount"
          subtitle="数字商品，购买后不可退"
          :error="dress.pin.error"
          :disabled="dress.pin.busy"
          can-cancel
          @submit="submitDressPin"
          @cancel="dress.pin.open = false"
        />
      </div>
    </PayPage>

    <!-- ============ 红包领取记录（点开我发出的红包） ============ -->
    <PayPage :visible="pktDetail.open" title="红包领取记录" @close="closePktDetail">
      <div class="pk-detail">
        <div v-if="pktDetail.info" class="pk-detail-head">
          <div class="pk-detail-note">{{ pktDetail.info.note || '恭喜发财' }}</div>
          <div class="pk-detail-sub">
            {{ pktDetail.info.sender_name }} 发出 · {{ pktDetail.info.claimed_count }}/{{ pktDetail.info.count }} 个已领
          </div>
          <div class="pk-detail-total">共 {{ money(pktDetail.info.total) }} 学元</div>
        </div>
        <div v-if="pktDetail.loading" class="pk-detail-empty">加载中…</div>
        <div v-else-if="!pktDetail.info || !pktDetail.info.claims.length" class="pk-detail-empty">还没有人领取，等同学来拆</div>
        <div v-else class="pk-detail-list">
          <div v-for="c in pktDetail.info.claims" :key="c.user_id" class="pk-detail-row" :class="{ 'pk-best-row': isBestClaim(c) }">
            <span class="pk-detail-avatar">{{ (c.name || '?').slice(0, 1) }}</span>
            <span class="pk-detail-name">{{ c.name }}<em v-if="c.remote">外班</em><em v-if="isBestClaim(c)" class="pk-best"><i class="fa-solid fa-crown"></i>手气最佳</em></span>
            <span class="pk-detail-right">
              <span class="pk-detail-amount">+{{ money(c.amount) }}</span>
              <span class="pk-detail-time">{{ fmtTime(c.created_at) }}</span>
            </span>
          </div>
        </div>
        <div v-if="pktDetail.info && pktDetail.info.remaining > 0" class="pk-detail-foot">
          还剩 {{ money(pktDetail.info.remaining) }} 学元，24 小时没人领完自动退回
        </div>
      </div>
    </PayPage>

    <!-- ============ 设置支付密码 ============ -->
    <PayPage :visible="pinSet.open" :title="pinSet.title" @close="pinSet.open = false">
      <div class="pay-form">
        <div class="pay-hint" style="margin-top:0">{{ pinSet.tip }}</div>
        <div class="pay-row" v-if="pinSet.mode === 'change'">
          <span>旧密码</span>
          <input v-model="pinSet.oldPin" type="password" inputmode="numeric" maxlength="6" placeholder="当前支付密码" aria-label="当前支付密码" />
        </div>
        <div class="pay-row">
          <span>{{ pinSet.mode === 'change' ? '新密码' : '支付密码' }}</span>
          <input v-model="pinSet.pin" type="password" inputmode="numeric" maxlength="6" placeholder="6 位数字" aria-label="六位数字支付密码" />
        </div>
        <div class="pay-row" v-if="pinSet.mode !== 'change'">
          <span>登录密码</span>
          <input v-model="pinSet.password" type="password" maxlength="64" placeholder="验证身份" aria-label="登录密码" />
        </div>
        <div class="pay-hint" :style="pinSet.error ? 'color:#E4574F' : ''">
          {{ pinSet.error || '支付密码只用于花钱（转账/红包），和登录密码分开。连错 5 次锁 15 分钟。' }}
        </div>
        <button class="pay-primary" :disabled="pinSet.busy" @click="submitPinSet">
          {{ pinSet.busy ? '处理中…' : (pinSet.mode === 'change' ? '确认修改' : '确认设置') }}
        </button>
        <button v-if="pinSet.mode !== 'change'" class="pin-mode-link" @click="switchPinMode('change')">已经设过？修改密码</button>
        <button v-if="pinSet.mode === 'change'" class="pin-mode-link" @click="switchPinMode('reset')">忘记旧密码？用登录密码重设</button>
        <button v-if="pinSet.mode === 'reset'" class="pin-mode-link" @click="switchPinMode('change')">返回修改密码</button>
      </div>
    </PayPage>

    <!-- ============ 结果 ============ -->
    <PayPage :visible="result.open" :title="result.title || '结果'" @close="result.open = false">
      <div class="pay-result">
        <div class="pay-result-icon"><i class="fa-solid fa-check"></i></div>
        <div v-if="result.amount" class="pay-result-amount">+{{ money(result.amount) }}</div>
        <div class="pay-result-text">{{ result.text }}</div>
        <div v-if="result.code" class="result-code">
          <span class="rc-label">红包码</span>
          <span class="rc-num">{{ result.code }}</span>
          <button class="rc-copy" @click="copyResultCode">{{ result.copied ? '已复制' : '复制' }}</button>
        </div>
        <button v-if="result.again === 'transfer'" class="pay-secondary" @click="againTransfer">再转一笔</button>
        <button class="pay-primary" @click="result.open = false">完成</button>
      </div>
    </PayPage>

    <!-- ============ 充值说明 ============ -->
    <PayPage :visible="recharge.open" title="充值学元" :subtitle="meshMaster ? ('线下找 ' + meshMaster + ' 班班管，现金换学元') : '线下找班管，现金换学元'" @close="recharge.open = false">
      <div class="pay-form">
        <div class="rc-rate">
          <span class="rc-rate-label">当前汇率</span>
          <span class="rc-rate-num">1 元 = {{ money(yuanRate) }} 学元</span>
        </div>
        <div class="rc-steps">
          <div class="rc-step"><em>1</em><span>线下把现金交给{{ meshMaster ? meshMaster + ' 班班管' : '班管' }}，说明要充多少。</span></div>
          <div class="rc-step"><em>2</em><span>{{ meshMaster ? meshMaster + ' 班班管在管控中心录入（组网统一收费），学元直接到账你的钱包。' : '班管在管控中心「学元」页录入，学元立即到账。' }}</span></div>
          <div class="rc-step"><em>3</em><span>充值学元可转账、发红包、跨班、投资，也可申请提现。</span></div>
        </div>
        <div class="rc-split">
          <div class="rc-split-item cash"><i class="fa-solid fa-wallet"></i><b>充值学元</b><span>转账 / 红包 / 跨班 / 投资 / 买东西 / 提现</span></div>
          <div class="rc-split-item grant"><i class="fa-solid fa-gift"></i><b>赠送学元</b><span>可转账 / 红包 / 跨班 / 投资，不能买东西、不可提现</span></div>
        </div>
        <div class="pay-hint">
          单次充值上限 {{ limitText(limits.recharge) }} 学元，本学期还能充 {{ limitText(limits.recharge_left) }} 学元。
          学期配额是为了防止一次充太多把班级物价打乱；充值记录可查，班管乱录会被审计对账发现。
        </div>
        <button class="pay-primary" @click="recharge.open = false">知道了</button>
      </div>
    </PayPage>

  </div>
</template>

<script>
import api from '@/utils/api';
import wsManager from '@/utils/websocket';
import AppNavBar from '@/components/AppNavBar.vue';
import SystemSymbol from '@/components/SystemSymbol.vue';
import PayPage from '@/components/pay/PayPage.vue';
import PayPinPad from '@/components/pay/PayPinPad.vue';
import { packetSkinStyle } from '@/utils/packet-skins';
import { readAmountInput, checkAmountInput } from '@shared/amount-input';

var KIND_ICON = {
  welcome: 'fa-solid fa-gift',
  daily: 'fa-solid fa-calendar-day',
  admin_grant: 'fa-solid fa-chalkboard-user',
  admin_deduct: 'fa-solid fa-scissors',
  transfer: 'fa-solid fa-right-left',
  hold: 'fa-solid fa-lock',
  trade: 'fa-solid fa-chart-line',
  fee: 'fa-solid fa-receipt',
  reward: 'fa-solid fa-medal',
  refund: 'fa-solid fa-rotate-left',
  loan_out: 'fa-solid fa-hand-holding-dollar',
  loan_repay: 'fa-solid fa-circle-check',
  adjust: 'fa-solid fa-sliders'
};

var SRC_ICON = {
  wallet: 'fa-solid fa-wallet',
  gift: 'fa-solid fa-gift',
  practice: 'fa-solid fa-chart-line',
  daily: 'fa-solid fa-calendar-day',
  medal: 'fa-solid fa-medal',
  trophy: 'fa-solid fa-trophy',
  teacher: 'fa-solid fa-chalkboard-user',
  swap: 'fa-solid fa-right-left'
};

function pad2(n) { return n < 10 ? '0' + n : String(n); }

function toNum(v) {
  var n = Number(v);
  return isFinite(n) ? n : 0;
}

export default {
  name: 'Wallet',
  components: { AppNavBar: AppNavBar, PayPage: PayPage, PayPinPad: PayPinPad, SystemSymbol: SystemSymbol },

  data: function () {
    return {
      loading: false,
      tab: 'ledger',
      tabs: [
        { key: 'ledger', label: '明细' },
        { key: 'transfer', label: '转账' },
        { key: 'packets', label: '红包' },
        { key: 'collect', label: '收款' },
        { key: 'withdraw', label: '提现' },
        { key: 'rank', label: '学元榜' },
        { key: 'invest', label: '投资' },
        { key: 'shop', label: '集市' },
        { key: 'dress', label: '装扮' }
      ],
      filters: [
        { key: '', label: '全部' },
        { key: 'in', label: '收入' },
        { key: 'out', label: '支出' }
      ],
      // 类型筛选 chips：与方向筛选正交，点一下只见这类流水
      kindFilters: [
        { key: 'redpacket', label: '红包' },
        { key: 'transfer', label: '转账' },
        { key: 'daily', label: '津贴' }
      ],
      direction: '',
      // 明细类型筛选：'' = 全部；redpacket / transfer / daily（后端按 kind+memo 口径筛）
      ledgerKind: '',

      // 小铺：商品 / 我的订单 / 试算结果
      // 我的小铺（C2C）：我上架的商品 + 我卖出的订单
      myShop: { goods: [], sales: [], form: { name: '', price: '', kind: 'digital', busy: false } },
      shopGoods: [],
      shopOrders: [],
      shopLoading: false,
      shopBusy: false,
      shopQuote: null,

      // 投资进出：钱包（系统应用）直接调 /api/xueyuan/invest
      investAmount: '',
      investBusy: false,
      investErr: '',


      account: {
        balance: 0,
        available: 0,
        frozen: 0,
        cash: 0,
        grant: 0,
        available_cash: 0,
        available_grant: 0,
        frozen_cash: 0,
        frozen_grant: 0
      },
      withdrawable: 0,
      yuanRate: 1000,
      // 组网角色：从班学员的充值说明要指向主班班管（钱由主班统一收）
      mesh: { role: '', master_class: '' },
      daily: { claimed: true, amount: 0, streak: 0, base: 1000, bonus: 2000, bonus_from: 7, next_day: 1 },
      week: { in: 0, out: 0, count: 0 },
      month: { in: 0, out: 0, count: 0 },
      sources: [],
      // 限额唯一真相源是 /wallet（与 /xueyuan/config 同源）。首屏不再硬编码一份
      // 假数字：以前后端改了限额、接口又拉不到时，学生会看到过期的上限。
      // 未加载时模板走 limitText 显示「—」，加载失败由 loadOverview 弹错误。
      limits: {},

      withdrawals: [],
      withdraw: { amount: '', memo: '', busy: false },
      recharge: { open: false },

      // AA 收款：列表 + 新建表单 + 付款弹层三份状态分开存，
      // 免得「付款到一半去关掉列表」时把彼此的状态冲掉。
      collects: { created: [], joined: [] },
      collectError: false,   // 拉不到 ≠ 没有
      collectForm: { open: false, title: '', mode: 'fixed', per: '', total: '', members: [], busy: false },
      collectPay: { open: false, item: null, step: 'form', error: '', busy: false, pool: 'grant' },

      // 待收款转账（2026-11-27）：不再即时到账，收款人点确认才入账
      transfers: {
        incoming: [],
        outgoing: [],
        counts: { incoming: 0, incoming_amount: 0, outgoing: 0, outgoing_amount: 0 }
      },
      transfersError: false,
      // 收款确认页：字段少，单独一份状态，不和转账表单互相污染
      claimTx: { open: false, item: null, busy: false, error: '' },
      memoPresets: ['还款', '班费', '买水', '请你的', '谢谢啦'],

      claiming: false,

      rows: [],
      ledgerLoading: false,
      nextBeforeId: 0,
      exporting: false,

      packets: { available: [], mine: [], claimed: [], mineCross: [] },
      copiedCode: '',
      claimingPacketId: 0,
      quickAmounts: [5, 10, 20, 50],
      recentPeers: [],
      people: [],
      peopleQ: '',
      peopleLoaded: false,
      peopleError: false,    // 名单加载失败要显示错误态，不能渲染空名单
      claimCode: { open: false, mode: 'code', input: '', info: null, busy: false, error: '' },
      // 我发出的红包 → 领取记录弹层（对齐微信：谁领了、手气最佳是谁）
      pktDetail: { open: false, id: 0, loading: false, info: null },
      // 个性化装扮：目录/持有/装备 + 购买密码弹窗
      dress: {
        loading: false,
        items: [],
        equipped: {},
        pin: { open: false, item: null, error: '', busy: false }
      },

      rank: [],
      rankMe: null,

      transfer: { open: false, step: 'form', to: '', peerName: '', amount: '', memo: '', busy: false, pinError: '', cross: false, pool: 'grant' },
      peerHits: [],
      searchTimer: null,

      packet: { open: false, step: 'form', total: '', count: '5', note: '', scope: 'local', kind: 'normal', targets: [], busy: false, pinError: '', pool: 'grant' },

      result: { open: false, title: '', amount: 0, text: '', code: '', copied: false },

      payPinSet: { set: false },
      pinSet: { open: false, mode: 'set', title: '设置支付密码', tip: '', pin: '', password: '', oldPin: '', busy: false, error: '' }
    };
  },

  computed: {
    // 装扮目录按类目分组（模板两个分区直接取）
    dressItems: function () {
      var items = this.dress.items || [];
      return {
        packet_skin: items.filter(function (it) { return it.kind === 'packet_skin'; }),
        profile_skin: items.filter(function (it) { return it.kind === 'profile_skin'; })
      };
    },
    // 购买确认弹窗的大金额行
    dressPinAmount: function () {
      var it = this.dress.pin.item;
      return it ? (this.money(it.price_cent) + ' 学元') : '';
    },
    // 本班是否为组网从班（充值由主班班管统一收取）。
    // 返回主班班号字符串，未组网时为空串。
    meshMaster: function () {
      return (this.mesh && this.mesh.role === 'member' && this.mesh.master_class) ? this.mesh.master_class : '';
    },
    // 待我付款：还没付、单子还开着、也没过期
    collectTodo: function () {
      var list = this.collects.joined || [];
      return list.filter(function (c) {
        return c.my_status === 'pending' && c.status === 'open' && !c.expired;
      });
    },
    collectFormTotal: function () {
      var f = this.collectForm;
      var n = (f.members || []).length;
      if (f.mode === 'split') return toNum(f.total);
      var per = toNum(f.per);
      return isFinite(per) && per > 0 ? per * n : 0;
    },
    // 均摊预览：让大家在发出前就知道每人要付多少
    collectPerTarget: function () {
      var f = this.collectForm;
      var n = (f.members || []).length;
      if (!n) return 0;
      if (f.mode !== 'split') return toNum(f.per) || 0;
      return Math.floor(toNum(f.total) / n * 100) / 100;
    },
    canCreateCollect: function () {
      var f = this.collectForm;
      var n = (f.members || []).length;
      var perLimit = Number(this.limits && this.limits.transfer) || 0;
      var chk = f.mode === 'split'
        ? checkAmountInput(f.total, perLimit * n)
        : checkAmountInput(f.per, perLimit);
      return !f.busy &&
        !!String(f.title || '').trim() &&
        n > 0 &&
        chk.ok;
    },

    filteredPeople: function () {
      var q = String(this.peopleQ || '').trim().toLowerCase();
      var list = this.people || [];
      if (!q) return list;
      return list.filter(function (p) {
        return p.name.toLowerCase().indexOf(q) >= 0 || String(p.user_id).indexOf(q) >= 0;
      });
    },
    perTarget: function () {
      var n = this.packet.targets.length;
      var total = toNum(this.packet.total);
      if (!(n > 0) || !(total > 0)) return 0;
      return Math.floor(total / n * 100) / 100;
    },
    packetReady: function () {
      if (this.packet.kind === 'designated') return this.packet.targets.length > 0;
      return true;
    },
    canWithdraw: function () {
      var chk = checkAmountInput(this.withdraw.amount);
      if (!chk.ok) return false;
      var a = chk.value;
      if (a < toNum(this.limits.withdraw_min)) return false;
      if (a > toNum(this.limits.withdraw)) return false;
      return a <= toNum(this.withdrawable) + 1e-9;
    },
    balanceText: function () {
      return this.money(this.account.balance);
    },
    myName: function () {
      try {
        var u = this.$store.state.auth.user || {};
        return u.net_name || u.real_name || u.user_id || '';
      } catch (e) { return ''; }
    }
  },

  created: function () {
    this.reloadAll();
    this.loadMeshInfo();
    this.loadTransfers();
    // 通知跳转的落点：/wallet?tab=packets&packet=ID —— toast「看记录」点进来
    // 直接落到红包 tab 并打开那份红包的领取记录，不用再自己翻。
    try {
      var q = this.$route.query || {};
      var tab = String(q.tab || '');
      if (tab && this.tabs.some(function (t) { return t.key === tab; })) {
        this.tab = tab;
      }
      if (q.packet) {
        var pid = parseInt(q.packet, 10);
        if (pid > 0) {
          var self = this;
          setTimeout(function () { self.openPktDetail({ id: pid }); }, 600);
        }
      }
      // 有人转账 → 通知直接落到「收款」确认页
      if (q.claim) {
        var cid = parseInt(q.claim, 10);
        if (cid > 0) {
          this._pendingClaim = cid;
          var vm = this;
          setTimeout(function () {
            var hit = (vm.transfers.incoming || []).filter(function (t) { return t.id === cid; })[0];
            if (hit) { vm.askClaimTransfer(hit); vm._pendingClaim = 0; }
          }, 700);
        }
      }
      // 直链进装扮 tab 时也拉目录（switchTab 才拉的话 URL 直达会空白）
      if (this.tab === 'dress') this.loadDress();
    } catch (e) { /* 路由参数异常按无参处理 */ }
    // 钱包开着时收到学元事件（转账到账 / 红包退回 / 红包被领）就刷新余额与流水，
    // 让「通知」落到数字上。toast 由全局（App.vue）负责，这里只管数据。
    // WS 管理器与主壳同窗共用；事件不在时静默（比如预览环境没连 WS）。
    var self = this;
    try {
      this._xyUnsubs = [
        wsManager.subscribe('xy.received', function () { self.loadOverview(); self.loadLedger(true); }),
        wsManager.subscribe('xy.packet.refund', function () { self.loadOverview(); }),
        wsManager.subscribe('xy.packet.claimed', function () { self.loadPackets(); }),
        // 待收款：有人转来 / 被收走 / 超时退回，三种都要让列表与余额立刻变
        wsManager.subscribe('xy.transfer.incoming', function () { self.loadTransfers(); self.loadOverview(); }),
        wsManager.subscribe('xy.transfer.claimed', function () { self.loadTransfers(); self.loadOverview(); self.loadLedger(true); }),
        wsManager.subscribe('xy.transfer.returned', function () { self.loadTransfers(); self.loadOverview(); self.loadLedger(true); })
      ];
    } catch (e) { /* 无 WS 环境（如单测）不打扰 */ }
  },

  watch: {
    // 已经停在钱包页时，toast 里的 /wallet?tab=transfer&claim=N 不会重建组件，
    // 只会换 query —— 必须在这里接住，否则「去收款」点了像没反应。
    '$route.query': function (q) {
      if (!q) return;
      var tab = String(q.tab || '');
      if (tab && this.tabs.some(function (t) { return t.key === tab; })) this.tab = tab;
      var cid = parseInt(q.claim, 10);
      if (cid > 0) {
        this._pendingClaim = cid;
        this.loadTransfers();
      }
    }
  },

  beforeDestroy: function () {
    if (this._xyUnsubs) {
      for (var i = 0; i < this._xyUnsubs.length; i++) this._xyUnsubs[i]();
      this._xyUnsubs = null;
    }
  },

  methods: {
    money: function (n) {
      var v = toNum(n);
      var neg = v < 0;
      var s = Math.abs(v).toFixed(2);
      var parts = s.split('.');
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return (neg ? '-' : '') + parts.join('.');
    },
    // 限额专用：没拉到就明确显示「—」，绝不显示 0.00 或上一版的假上限
    limitText: function (v) {
      return (v === undefined || v === null || v === '') ? '—' : this.money(v);
    },

    // 学元 → 人民币参考值，只用于「≈¥」角标。
    // 账本一律记学元、绝不用它参与任何计算；这里纯粹是帮学生建立
    // 「200 学元到底值多少」的直觉 —— 1:1000 的面额很容易被误读成 200 元。
    yuanOf: function (n) {
      var v = toNum(n) || 0;
      var rate = toNum(this.yuanRate) || 1000;
      var yuan = v / rate;
      var abs = Math.abs(yuan);
      var txt = abs >= 1 ? abs.toFixed(2) : abs.toFixed(3).replace(/0$/, '');
      return (yuan < 0 ? '-¥' : '≈¥') + txt;
    },

    fmtTime: function (ts) {
      if (!ts) return '';
      var d = new Date(ts);
      var now = new Date();
      var sameDay = d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      var hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
      if (sameDay) return '今天 ' + hm;
      return (d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + hm;
    },

    kindIcon: function (kind) {
      return KIND_ICON[kind] || 'fa-solid fa-circle-dot';
    },

    // 我发出的红包点开看领取记录。跨班红包的 id 在本班（发送方记账在本班），也能查。
    openPktDetail: function (p) {
      var self = this;
      if (!p || !p.id) return;
      self.pktDetail = { open: true, id: p.id, loading: true, info: null };
      api.get('/wallet/packet/' + p.id + '/claims').then(function (res) {
        var d = (res.data && res.data.data) || null;
        self.pktDetail = { open: true, id: p.id, loading: false, info: d };
      }).catch(function (err) {
        self.pktDetail = { open: true, id: p.id, loading: false, info: null };
        self.toast(self.errMsg(err, '领取记录加载失败'), 'error');
      });
    },

    closePktDetail: function () {
      this.pktDetail = { open: false, id: 0, loading: false, info: null };
    },

    // 再转一笔：同学间常连着转（小组拼钱、还账）。保留收款人、清空金额，
    // 直接回到表单 —— 比每次重选人快一步。
    againTransfer: function () {
      var t = this.transfer;
      this.result = { open: false, title: '', amount: 0, text: '', code: '', copied: false };
      this.transfer = {
        open: true, step: 'form',
        to: t.to, peerName: t.peerName, cross: !!t.cross,
        amount: '', memo: '', busy: false, pinError: '', pool: 'grant'
      };
    },

    // ---- 个性化装扮 ----
    dressPacketPreview: function (code) {
      return packetSkinStyle(code);
    },
    // 主页皮肤预览色（accent 近似色，code 对齐 profile-skin.js PRESETS）
    dressProfilePreview: function (code) {
      var m = { default: '#8E8E93', aurora: '#7C4DFF', sakura: '#E05587', mint: '#43A78A', sunset: '#E8823C' };
      return { background: 'linear-gradient(160deg, ' + (m[code] || m.default) + ', rgba(0,0,0,0.25))' };
    },
    loadDress: function () {
      var self = this;
      self.dress.loading = true;
      return api.get('/wallet/cosmetics').then(function (res) {
        var d = (res.data && res.data.data) || {};
        self.dress.items = d.items || [];
        self.dress.equipped = d.equipped || {};
      }).catch(function (err) {
        self.toast(self.errMsg(err, '装扮加载失败'), 'error');
      }).then(function () {
        self.dress.loading = false;
      });
    },
    dressEquip: function (kind, code) {
      var self = this;
      return api.post('/wallet/cosmetics/equip', { kind: kind, code: code }).then(function (res) {
        if ((res.data || {}).code === 200) {
          self.toast(res.data.message || '装扮已上身', 'success');
          self.loadDress();
        } else {
          self.toast((res.data && res.data.message) || '操作失败', 'error');
        }
      }).catch(function (err) {
        self.toast(self.errMsg(err, '操作失败'), 'error');
      });
    },
    // 购买入口：免费项直接入手，付费项弹支付密码
    dressBuyAsk: function (kind, it) {
      var self = this;
      if (!(it.price_cent > 0)) {
        api.post('/wallet/cosmetics/buy', { kind: kind, code: it.code, pin: '' }).then(function (res) {
          if ((res.data || {}).code === 200) {
            self.toast('已入手「' + it.name + '」', 'success');
            self.loadDress();
          } else {
            self.toast((res.data && res.data.message) || '领取失败', 'error');
          }
        }).catch(function (err) {
          self.toast(self.errMsg(err, '领取失败'), 'error');
        });
        return;
      }
      self.dress.pin = { open: true, item: { kind: kind, code: it.code, name: it.name, price_cent: it.price_cent }, error: '', busy: false };
    },
    submitDressPin: function (pin) {
      var self = this;
      var p = self.dress.pin;
      if (!p.item || p.busy) return;
      self.dress.pin.busy = true;
      api.post('/wallet/cosmetics/buy', { kind: p.item.kind, code: p.item.code, pin: pin }).then(function (res) {
        var body = (res.data || {});
        if (body.code === 200) {
          self.dress.pin = { open: false, item: null, error: '', busy: false };
          self.toast('已入手「' + p.item.name + '」，马上上身', 'success');
          // 买完自动装备：买了不穿等于没买
          self.dressEquip(p.item.kind, p.item.code);
        } else {
          var e = new Error(body.message || '购买失败');
          if (body.data && body.data.pay_pin) e.payPin = body.data.pay_pin;
          throw e;
        }
      }).catch(function (err) {
        self.dress.pin.busy = false;
        self.dress.pin.error = err.message || '购买失败';
        self.toast(self.dress.pin.error, 'error');
      });
    },

    // 手气最佳：拼手气/口令红包领完后金额最大的人戴皇冠（并列都算）。
    // 指定红包人人等额没有「最佳」；没领完也不揭晓，跟微信一样等领完。
    isBestClaim: function (c) {
      var d = this.pktDetail.info;
      if (!d || !d.claims || d.claims.length < 2) return false;
      if ((d.kind || 'normal') === 'designated') return false;
      if (Number(d.remaining_count || 0) > 0) return false;
      var top = 0;
      for (var i = 0; i < d.claims.length; i++) {
        top = Math.max(top, Number(d.claims[i].amount || 0));
      }
      return Number(c.amount) >= top && top > 0;
    },

    srcIcon: function (key) {
      return SRC_ICON[key] || 'fa-solid fa-coins';
    },

    toast: function (msg, type) {
      try {
        this.$store.commit('toast/SHOW_TOAST', { message: msg, type: type || 'info' });
      } catch (e) {
        // 兜底：store 不可用时至少不静默
        if (type === 'error') console.warn('[wallet]', msg);
      }
    },

    reloadAll: function () {
      var self = this;
      self.loading = true;
      self.loadOverview();
      self.loadLedger(true);
      self.loadPackets();
      self.loadCollects();
      self.loadTransfers();
      if (self.tab === 'rank') self.loadRank();
      setTimeout(function () { self.loading = false; }, 600);
    },

    // 组网角色（轻量只读接口）：从班学员的充值说明要指向主班班管
    loadMeshInfo: function () {
      var self = this;
      api.get('/xueyuan/config').then(function (res) {
        var mesh = ((res.data && res.data.data) || {}).mesh || {};
        self.mesh = { role: mesh.role || '', master_class: mesh.master_class || '' };
      }).catch(function () { /* 读不到按未组网处理 */ });
    },

    loadOverview: function () {
      var self = this;
      return api.get('/wallet').then(function (res) {
        var d = (res.data && res.data.data) || {};
        self.account = d.account || self.account;
        if (d.daily) self.daily = d.daily;
        if (d.week) self.week = d.week;
        if (d.month) self.month = d.month;
        if (d.sources) self.sources = d.sources;
        if (d.pay_pin) self.payPinSet = d.pay_pin;
        if (d.limits) self.limits = d.limits;
        if (d.withdrawable !== undefined) self.withdrawable = d.withdrawable;
        if (d.yuan_rate) self.yuanRate = d.yuan_rate;
      }).catch(function (err) {
        self.toast(self.errMsg(err, '钱包数据加载失败'), 'error');
      });
    },

    loadLedger: function (reset) {
      var self = this;
      if (self.ledgerLoading) return;
      self.ledgerLoading = true;
      var params = { limit: 20, direction: self.direction };
      if (self.ledgerKind) params.kind = self.ledgerKind;
      if (!reset && self.nextBeforeId) params.beforeId = self.nextBeforeId;
      api.get('/wallet/ledger', { params: params }).then(function (res) {
        var d = (res.data && res.data.data) || {};
        var list = d.list || [];
        self.rows = reset ? list : self.rows.concat(list);
        self.nextBeforeId = d.next_before_id || 0;
      }).catch(function (err) {
        self.toast(self.errMsg(err, '流水加载失败'), 'error');
      }).then(function () {
        self.ledgerLoading = false;
      });
    },

    // 导出当前筛选条件下的全部流水（分页拉完），CSV 带 BOM，Excel 直接打开不乱码。
    // 仅本机生成文件，不上传任何数据；时间按本机时区展示，与界面一致。
    exportLedger: function () {
      var self = this;
      if (self.exporting) return;
      self.exporting = true;
      var params = { limit: 100, direction: self.direction };
      if (self.ledgerKind) params.kind = self.ledgerKind;
      var all = [];
      var pages = 0;
      function fetchPage(beforeId) {
        if (beforeId) params.beforeId = beforeId;
        else delete params.beforeId;
        api.get('/wallet/ledger', { params: params }).then(function (res) {
          var d = (res.data && res.data.data) || {};
          all = all.concat(d.list || []);
          var next = d.next_before_id || 0;
          if (next && ++pages < 50) { fetchPage(next); return; }
          var esc = function (v) {
            var s = v === null || v === undefined ? '' : String(v);
            return '"' + s.replace(/"/g, '""') + '"';
          };
          var lines = ['时间,类型,说明,收支(学元),资产池,变动后余额(学元),交易号'];
          all.forEach(function (r) {
            var t = new Date(r.created_at);
            var stamp = isNaN(t.getTime()) ? String(r.created_at || '') : t.toLocaleString('zh-CN', { hour12: false });
            lines.push([
              esc(stamp), esc(r.kind_label || r.kind), esc(r.memo || ''),
              esc((r.delta > 0 ? '+' : '') + r.delta), esc(r.pool_label || r.pool || ''),
              esc(r.balance_after), esc(r.tx_id || '')
            ].join(','));
          });
          var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url;
          a.download = 'ClassIntra-学元流水-' + new Date().toISOString().slice(0, 10) + '.csv';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          self.toast('已导出 ' + all.length + ' 条流水', 'success');
        }).catch(function (err) {
          self.toast(self.errMsg(err, '导出失败'), 'error');
        }).then(function () {
          self.exporting = false;
        });
      }
      fetchPage(0);
    },

    // 类型筛选：再点同一个 = 取消，回到全部
    setLedgerKind: function (key) {
      if (this.ledgerKind === key) key = '';
      if (this.ledgerKind === key) return;
      this.ledgerKind = key;
      this.rows = [];
      this.nextBeforeId = 0;
      this.loadLedger(true);
    },

    loadMore: function () {
      this.loadLedger(false);
    },

    setDirection: function (key) {
      if (this.direction === key) return;
      this.direction = key;
      this.rows = [];
      this.nextBeforeId = 0;
      this.loadLedger(true);
    },

    switchTab: function (key) {
      this.tab = key;
      // 固定资产栏可在长账本任意位置切换服务，切换后必须让表单重新可见。
      var self = this;
      this.$nextTick(function() {
        if (self.$refs.walletScroll) self.$refs.walletScroll.scrollTop = 0;
      });
      if (key === 'packets') this.loadPackets();
      if (key === 'transfer') this.loadTransfers();
      if (key === 'collect') this.loadCollects();
      if (key === 'withdraw') this.loadWithdrawals();
      if (key === 'rank' && !this.rank.length) this.loadRank();
      // 集市已搬去社区，这个 tab 只剩指路牌，不再拉商品数据
      if (key === 'invest') { this.investErr = ''; this.loadOverview(); }
      if (key === 'dress' && !this.dress.items.length) this.loadDress();
    },

    // ======== 投资进出 ========
    // 只搬自己名下的 GRANT ⇄ PRACTICE，不经过支付密码（无第三方收款方），
    // 也不会碰 CASH。服务端 src/ledger/invest.js 是唯一实现。
    submitInvest: function (dir) {
      var self = this;
      var chk = checkAmountInput(this.investAmount, Number(this.limits && this.limits.invest) || 50000);
      if (!chk.ok) { this.investErr = chk.error; return; }
      var v = chk.value;
      this.investBusy = true;
      this.investErr = '';
      return api.post('/xueyuan/invest', { direction: dir, amount: v }).then(function () {
        self.investAmount = '';
        self.toast(dir === 'in' ? '已转入投资' : '已撤出到钱包', 'success');
        return self.loadOverview();
      }).catch(function (e) {
        self.investErr = self.errMsg(e, '操作失败，请稍后再试');
      }).then(function () {
        self.investBusy = false;
      });
    },

    // 信用/贷款已迁到学元证券；钱包只做指路。
    goStockCredit: function () {
      var self = this;
      var to = '/stock?tab=credit';
      var me = (self.$store && self.$store.state.auth && self.$store.state.auth.user) || {};
      // 管理员不受应用管控限制（与路由守卫口径一致），直接放行
      var isAdmin = me.is_admin === 1 || me.is_admin === true ||
        me.is_class_admin === true || me.role === 'officer';
      if (isAdmin) return self._gotoStock(to);
      // 先查启用态：应用被禁用时路由守卫只会静默弹回桌面，学生会觉得「点了没反应」
      api.get('/market/installed').then(function (res) {
        var list = (res.data && res.data.data) || [];
        var app = null;
        for (var i = 0; i < list.length; i++) {
          if (list[i].name === 'stock') { app = list[i]; break; }
        }
        if (app && app.enabled !== false) return self._gotoStock(to);
        self.toast('学元证券当前未启用，请到应用市场开启后再使用', 'info');
      }).catch(function () {
        // 拉不到 ≠ 没有：检查失败时仍尝试跳转，交给路由守卫给出确定结果
        self._gotoStock(to);
      });
    },
    _gotoStock: function (to) {
      if (this.$router) {
        this.$router.push(to).catch(function () { window.location.href = to; });
      } else {
        window.location.href = to;
      }
    },

    // ======== 小铺 ========
    // 账本内部一律「学元分」（1 元 = 1000），钱包页展示的是「学元」（÷100），
    // 这个换算只做一次，别在模板里到处写 /100。
    goMarket: function () {
      var to = '/community?tab=market';
      if (this.$router) {
        this.$router.push(to).catch(function () { window.location.href = to; });
      } else {
        window.location.href = to;
      }
    },

    unitsOf: function (cent) { return toNum(cent) / 100; },

    goodsKindLabel: function (k) {
      if (k === 'physical') return '实物';
      if (k === 'service') return '服务';
      return '数字';
    },

    orderStatusLabel: function (s) {
      var map = {
        created: '待支付', paid: '已支付', fulfilled: '待收货',
        done: '已完成', closed: '已关闭', refunding: '退款中',
        refunded: '已退款', disputed: '争议中'
      };
      return map[s] || s;
    },

    canAskRefund: function (o) {
      return o.status === 'paid' || o.status === 'fulfilled';
    },

    loadShop: function () {
      var self = this;
      self.shopLoading = true;
      var me = (self.$store && self.$store.state.auth && self.$store.state.auth.user) ? self.$store.state.auth.user.user_id : '';
      return Promise.all([
        api.get('/xy/goods', { params: { limit: 30 } }),
        api.get('/xy/orders', { params: { limit: 10 } }),
        // C2C 市集：我的商品 + 我卖出的（拉不到按空处理，不影响主区块）
        me ? api.get('/xy/goods', { params: { seller: me, limit: 50 } }).catch(function () { return null; }) : Promise.resolve(null),
        me ? api.get('/xy/orders', { params: { seller: me, status: 'paid,fulfilled,refunding', limit: 30 } }).catch(function () { return null; }) : Promise.resolve(null)
      ]).then(function (rs) {
        self.shopGoods = ((rs[0].data && rs[0].data.data) || []).filter(function (g) {
          return g.status === 'on_shelf';
        });
        self.shopOrders = (rs[1].data && rs[1].data.data) || [];
        var mine = (rs[2] && rs[2].data && rs[2].data.data) || [];
        self.myShop.goods = Array.isArray(mine) ? mine : (mine.list || []);
        var sales = (rs[3] && rs[3].data && rs[3].data.data) || [];
        self.myShop.sales = Array.isArray(sales) ? sales : (sales.list || []);
        self.shopLoading = false;
      }).catch(function (err) {
        self.shopLoading = false;
        // 拉不到 ≠ 没有：必须显示错误态，不能渲染成「小铺是空的」
        self.shopGoods = [];
        self.shopOrders = [];
        self.myShop.goods = [];
        self.myShop.sales = [];
        self.toast(self.errMsg(err, '小铺加载失败'), 'error');
      });
    },

    // ======== 我的小铺（C2C 卖家侧） ========
    // 上架：服务端强制卖家=本人（/xy/market/goods），价格上限与违禁内容由班管在管理端治理
    createSale: function () {
      var self = this;
      var f = self.myShop.form;
      var price = Math.round(Number(f.price));
      if (!f.name || !(price > 0)) return self.toast('商品名和售价必填', 'error');
      f.busy = true;
      api.post('/xy/market/goods', { name: f.name, price_cent: Math.round(price * 100), kind: f.kind }).then(function () {
        self.toast('已上架，等同学来买', 'success');
        self.myShop.form = { name: '', price: '', kind: f.kind, busy: false };
        self.loadShop();
      }).catch(function (err) {
        self.toast(self.errMsg(err, '上架失败'), 'error');
        f.busy = false;
      });
    },
    offShelfMine: function (g) {
      var self = this;
      api.post('/xy/goods/' + g.id + '/status', { status: 'off_shelf' }).then(function () {
        self.toast('已下架', 'success');
        self.loadShop();
      }).catch(function (err) {
        self.toast(self.errMsg(err, '下架失败'), 'error');
      });
    },
    // 卖家订单动作：paid→标记已交付；fulfilled→结算收款（钱进本人钱包）；
    // refunding→同意退款（托管原路退回买家）。状态机在服务端，重复点会被拒。
    sellerAct: function (o, act) {
      var self = this;
      var rid = 'me:' + act + ':' + o.id + ':' + Date.now();
      var p;
      if (act === 'fulfill') p = api.post('/xy/orders/' + o.id + '/fulfill', { ref: rid });
      else if (act === 'settle') p = api.post('/xy/orders/' + o.id + '/settle', { ref: rid });
      else p = api.post('/xy/orders/' + o.id + '/refund', { ref: rid, reason: '卖家同意退款' });
      p.then(function (res) {
        var msg = (res.data && res.data.message) || '已处理';
        self.toast(act === 'refund' ? '已同意退款' : msg, 'success');
        self.loadShop();
      }).catch(function (err) {
        self.toast(self.errMsg(err, '操作失败'), 'error');
      });
    },

    // 先问服务端「这单要多少充值学元、够不够」：制度在服务端，前端不能自己算。
    openBuy: function (g) {
      var self = this;
      return api.get('/xy/orders/quote', { params: { goods_id: g.id, qty: 1 } })
        .then(function (res) {
          self.shopQuote = (res.data && res.data.data) || null;
        })
        .catch(function (err) {
          self.toast(self.errMsg(err, '无法下单'), 'error');
        });
    },

    closeBuy: function () { this.shopQuote = null; },

    confirmBuy: function () {
      var self = this;
      if (!self.shopQuote || self.shopBusy) return;
      self.shopBusy = true;
      var rid = 'shop:' + Date.now() + ':' + Math.random().toString(36).slice(2, 8);

      api.post('/xy/orders', {
        goods_id: self.shopQuote.goods_id, qty: 1, ref: rid + ':create'
      }).then(function (res) {
        var order = (res.data && res.data.data) || {};
        if (!order.id) throw new Error('下单失败');
        return api.post('/xy/orders/' + order.id + '/pay', { ref: rid + ':pay' });
      }).then(function () {
        self.shopBusy = false;
        self.shopQuote = null;
        self.toast('兑换成功', 'success');
        self.loadShop();
        self.loadOverview();
      }).catch(function (err) {
        self.shopBusy = false;
        self.toast(self.errMsg(err, '兑换失败'), 'error');
      });
    },

    askRefund: function (o) {
      var self = this;
      var ref = 'refund-req:' + o.id + ':' + Date.now();
      api.post('/xy/orders/' + o.id + '/refund-request', { ref: ref }).then(function () {
        self.toast('已申请退款，等班管确认', 'success');
        self.loadShop();
      }).catch(function (err) {
        self.toast(self.errMsg(err, '申请退款失败'), 'error');
      });
    },

    loadPackets: function () {
      var self = this;
      return api.get('/wallet/packets').then(function (res) {
        var d = (res.data && res.data.data) || {};
        var mine = d.mine || [];
        self.packets = {
          available: d.available || [],
          mine: mine,
          claimed: d.claimed || [],
          mineCross: mine.filter(function (x) { return x.scope === 'cross' && x.code; })
        };
      }).catch(function (err) {
        self.toast(self.errMsg(err, '红包加载失败'), 'error');
      });
    },

    loadRank: function () {
      var self = this;
      api.get('/wallet/leaderboard', { params: { limit: 20 } }).then(function (res) {
        var d = (res.data && res.data.data) || {};
        self.rank = d.list || [];
        self.rankMe = d.me || null;
      }).catch(function (err) {
        self.toast(self.errMsg(err, '榜单加载失败'), 'error');
      });
    },

    // 红包页直接拆本班红包：以前这里只提示「去聊天里点」，钱包发出的红包没人拆得到。
    // 口令红包要输口令，交给已有的 claimCode 页（同一套领取接口）。
    claimPacket: function (p) {
      var self = this;
      if (!p || !p.id || self.claimingPacketId) return;
      if (p.kind === 'phrase') {
        self.claimCode = { open: true, mode: 'phrase', input: '', info: p, busy: false, error: '' };
        return;
      }
      self.claimingPacketId = p.id;
      api.post('/wallet/packet/' + p.id + '/claim').then(function (res) {
        var body = res.data || {};
        if (body.code !== 200) throw new Error(body.message || '领取失败');
        var d = body.data || {};
        if (d.account) self.account = d.account;
        self.result = {
          open: true,
          title: d.duplicate ? '已经领过了' : '红包到账',
          amount: d.amount || 0,
          text: d.duplicate ? '这个红包之前已经领过了' : ('拆到 ' + p.sender_name + ' 的红包 · 已存入学元余额')
        };
        self.loadOverview();
        self.loadPackets();
        self.loadLedger(true);
      }).catch(function (err) {
        self.toast(self.errMsg(err, '领取失败'), 'error');
        self.loadPackets();
      }).then(function () {
        self.claimingPacketId = 0;
      });
    },

    // ---- 待收款转账 ----
    loadTransfers: function () {
      var self = this;
      return api.get('/wallet/transfer/list').then(function (res) {
        var d = (res.data && res.data.data) || {};
        self.transfers = {
          incoming: d.incoming || [],
          outgoing: d.outgoing || [],
          counts: d.counts || { incoming: 0, incoming_amount: 0, outgoing: 0, outgoing_amount: 0 }
        };
        self.transfersError = false;
        // 通知带 ?claim=ID 进来：数据回来后补开收款页（网络慢于 700ms 也不会漏）
        if (self._pendingClaim) {
          var hit = (self.transfers.incoming || []).filter(function (t) { return t.id === self._pendingClaim; })[0];
          if (hit) {
            self._pendingClaim = 0;
            self.askClaimTransfer(hit);
          }
        }
      }).catch(function (err) {
        // 拉不到 ≠ 没有：保留旧数据并标错误，别让学生以为钱消失了
        self.transfersError = true;
        self.toast(self.errMsg(err, '转账列表加载失败'), 'error');
      });
    },

    initialOf: function (name) {
      var s = String(name || '').trim();
      return s ? s.slice(0, 1) : '?';
    },

    transferExpireText: function (t) {
      var ms = Math.max(0, Number(t && t.expire_in) || 0);
      if (!ms) return '已过期';
      var h = Math.floor(ms / 3600000);
      if (h >= 1) return '还剩 ' + h + ' 小时';
      var m = Math.floor(ms / 60000);
      if (m >= 1) return '还剩 ' + m + ' 分钟';
      return '马上过期';
    },

    transferStateText: function (t) {
      var s = (t && t.status) || '';
      if (s === 'claimed') return '已收款';
      if (s === 'returned') return '超时退回';
      if (s === 'cancelled') return '已撤回';
      return '待收款';
    },

    transferPoolText: function (t) {
      if (!t) return '';
      if (t.pool === 'grant') return '赠送学元';
      if (t.pool === 'cash') return '充值学元';
      return '充值 + 赠送';
    },

    askClaimTransfer: function (t) {
      if (!t || !t.id) return;
      this.claimTx = { open: true, item: t, busy: false, error: '' };
    },

    submitClaimTransfer: function () {
      var self = this;
      var t = self.claimTx.item;
      if (!t || !t.id || self.claimTx.busy) return;
      self.claimTx.busy = true;
      self.claimTx.error = '';
      api.post('/wallet/transfer/' + t.id + '/claim').then(function (res) {
        var body = res.data || {};
        if (body.code !== 200) throw new Error(body.message || '收款失败');
        var d = body.data || {};
        if (d.account) self.account = d.account;
        self.claimTx.open = false;
        self.result = {
          open: true,
          title: d.duplicate ? '已经收过了' : '收款成功',
          amount: d.amount || t.amount,
          text: (d.duplicate ? '这笔转账之前已经收过了，' : '') +
            '已存入学元余额 · ' + self.transferPoolText(t) + (t.memo ? ' · ' + t.memo : '')
        };
        self.loadOverview();
        self.loadLedger(true);
        self.loadTransfers();
      }).catch(function (err) {
        self.claimTx.busy = false;
        self.claimTx.error = self.errMsg(err, '收款失败');
        self.toast(self.claimTx.error, 'error');
        self.loadTransfers();
      });
    },

    cancelTransfer: function (t) {
      var self = this;
      if (!t || !t.id) return;
      if (!window.confirm('撤回这笔给 ' + (t.to_name || t.to) + ' 的转账？学元会立刻退回你的可用余额。')) return;
      api.post('/wallet/transfer/' + t.id + '/cancel').then(function (res) {
        var body = res.data || {};
        if (body.code !== 200) throw new Error(body.message || '撤回失败');
        var d = body.data || {};
        if (d.account) self.account = d.account;
        self.toast('已撤回，学元退回可用余额', 'success');
        self.loadOverview();
        self.loadLedger(true);
        self.loadTransfers();
      }).catch(function (err) {
        self.toast(self.errMsg(err, '撤回失败'), 'error');
        self.loadTransfers();
      });
    },

    pickMemo: function (text) {
      this.transfer = Object.assign({}, this.transfer, { memo: text });
    },

    openRecharge: function () {
      this.recharge.open = true;
    },

    loadWithdrawals: function () {
      var self = this;
      return api.get('/xueyuan/withdraw/list').then(function (res) {
        var d = (res.data && res.data.data) || {};
        self.withdrawals = d.list || [];
        if (d.withdrawable !== undefined) self.withdrawable = d.withdrawable;
      }).catch(function (err) {
        self.toast(self.errMsg(err, '提现记录加载失败'), 'error');
      });
    },

    submitWithdraw: function () {
      var self = this;
      if (self.withdraw.busy || !self.canWithdraw) return;
      var amount = checkAmountInput(self.withdraw.amount).value;
      self.withdraw.busy = true;
      api.post('/xueyuan/withdraw/request', {
        amount: amount,
        memo: self.withdraw.memo,
        requestId: 'wd' + Date.now() + '-' + Math.floor(Math.random() * 100000)
      }).then(function (res) {
        var body = res.data || {};
        if (body.code !== 200) throw { message: body.message };
        var d = body.data || {};
        if (d.account) self.account = d.account;
        self.withdraw.amount = '';
        self.withdraw.memo = '';
        self.toast(body.message || '提现申请已提交', 'success');
        self.loadWithdrawals();
        self.loadOverview();
      }).catch(function (err) {
        self.toast(self.errMsg(err, '提现申请失败'), 'error');
      }).then(function () {
        self.withdraw.busy = false;
      });
    },

    cancelWithdraw: function (w) {
      var self = this;
      if (self.withdraw.busy) return;
      self.withdraw.busy = true;
      api.post('/xueyuan/withdraw/cancel/' + w.id).then(function (res) {
        var body = res.data || {};
        if (body.code !== 200) throw { message: body.message };
        var d = body.data || {};
        if (d.account) self.account = d.account;
        self.toast('已撤销，学元退回可用', 'success');
        self.loadWithdrawals();
        self.loadOverview();
      }).catch(function (err) {
        self.toast(self.errMsg(err, '撤销失败'), 'error');
      }).then(function () {
        self.withdraw.busy = false;
      });
    },

    withdrawStatusText: function (s) {
      if (s === 'pending') return '待审批';
      if (s === 'paid') return '已提现';
      if (s === 'rejected') return '已驳回';
      if (s === 'cancelled') return '已撤销';
      return s || '';
    },

    claimDaily: function () {
      var self = this;
      if (self.daily.claimed || self.claiming) return;
      self.claiming = true;
      api.post('/wallet/daily').then(function (res) {
        var body = res.data || {};
        var d = body.data || {};
        if (body.code !== 200) throw { message: body.message };
        if (d.duplicate) {
          self.toast('今天已经领过了', 'info');
        } else {
          var rep = d.loan_repay;
          var streakText = '连签 ' + (d.streak || 1) + ' 天' + (d.streak >= self.daily.bonus_from ? '，今天拿的是加倍津贴' : '，第 ' + self.daily.bonus_from + ' 天起翻倍');
          if (rep && rep.amount > 0) {
            self.toast('津贴 +' + self.money(d.amount) + ' 学元 · 自动还贷 ' + self.money(rep.amount) + ' 学元', 'success');
            self.result = {
              open: true,
              amount: d.amount,
              text: streakText + '；已按约定自动还贷 ' + self.money(rep.amount) + ' 学元' +
                (rep.closed ? '，该笔贷款已结清' : '，剩余 ' + self.money(rep.remaining) + ' 学元')
            };
          } else {
            self.toast('津贴 +' + self.money(d.amount) + ' 学元，已到账', 'success');
            self.result = { open: true, amount: d.amount, text: streakText };
          }
        }
        if (d.account) self.account = d.account;
        if (d.daily) self.daily = d.daily;
        self.loadLedger(true);
        self.loadOverview();
      }).catch(function (err) {
        self.toast(self.errMsg(err, '领取失败'), 'error');
      }).then(function () {
        self.claiming = false;
      });
    },

    packetStateShort: function (p) {
      if (p.status === 'done') return '已领完';
      if (p.status === 'expired') return '已过期';
      var left = Math.max(0, Math.round((p.expire_at - Date.now()) / 3600000));
      return left > 0 ? left + ' 小时' : '即将过期';
    },

    packetStateText: function (p) {
      if (p.status === 'done') return '全部领完';
      if (p.status === 'expired') return '未领完部分已退回';
      return '还剩 ' + p.remaining_count + ' 个，' + this.money(p.remaining) + ' 待领';
    },

    onSearchPeer: function () {
      // 选人模式下只做本地过滤（filteredPeople computed）
    },
    pickPeer: function (p) {
      this.transfer = Object.assign({}, this.transfer, {
        to: p.user_id,
        peerName: p.name || '',
        cross: !!p.remote
      });
      this.peopleQ = '';
    },
    pickRecent: function (p) {
      var self = this;
      var hit = null;
      for (var i = 0; i < (self.people || []).length; i++) {
        if (self.people[i].name === p.name) { hit = self.people[i]; break; }
      }
      if (hit) {
        self.pickPeer(hit);
        return;
      }
      // 名单里已经没有这个人（转班/停用）：退化成搜索，不让他选中一个空学号
      self.peopleQ = p.name;
      self.toast('在下面找到「' + p.name + '」点一下选中', 'info');
    },
    // 最近转账对象：从真实流水里提取，不额外维护一张表
    loadRecentPeers: function () {
      var self = this;
      api.get('/wallet/ledger', { params: { direction: 'out', limit: 30 } }).then(function (res) {
        var list = ((res.data && res.data.data) || {}).list || [];
        var byName = {};
        (self.people || []).forEach(function (p) { byName[p.name] = p; });
        var seen = {};
        var out = [];
        list.forEach(function (r) {
          // 待收款转账在流水里是 hold（转账给 X（待收款）），也要算「最近转过的人」
          if (r.kind !== 'transfer' && !(r.kind === 'hold' && /^转账给/.test(r.memo || ''))) return;
          var name = String(r.memo || '')
            .replace(/^转账给\s*/, '')
            .replace(/^转给\s*/, '')
            .replace(/^跨班转出\s*·\s*/, '')
            .replace(/（待收款）\s*$/, '')
            .trim();
          var person = byName[name];
          if (!person || seen[name] || out.length >= 3) return;
          seen[name] = 1;
          out.push({ user_id: person.user_id, name: name, remote: !!person.remote });
        });
        self.recentPeers = out;
      }).catch(function () { /* 没有最近联系人也正常 */ });
    },

    // ---- 转账：两步（填单 → 支付密码）----
    openTransfer: function () {
      this.transfer = { open: true, step: 'form', to: '', peerName: '', amount: '', memo: '', busy: false, pinError: '', cross: false, pool: 'grant' };
      this.peopleQ = '';
      this.peerHits = [];
      // 先有名单再解析「最近转账」：流水里只有名字，没有学号，
      // 必须在名单里反查学号，否则点最近联系人会选中一个空 ID。
      var self = this;
      this.loadPeople().then(function () { self.loadRecentPeers(); });
    },
    clearPeer: function () {
      this.transfer = Object.assign({}, this.transfer, { to: '', peerName: '', cross: false });
    },
    // 全班名单（含跨班镜像同学，remote 标记），一次拉取本地过滤
    loadPeople: function () {
      var self = this;
      if (self.peopleLoaded) return Promise.resolve(self.people);
      return api.get('/wallet/people', { params: { limit: 120 } }).then(function (res) {
        var d = (res.data && res.data.data) || {};
        self.people = d.list || [];
        self.peopleLoaded = true;
        self.peopleError = false;
        return self.people;
      }).catch(function (err) {
        // 旧版直接清空名单 → 学生以为「班里没有同学」。保留旧数据、标记错误、允许重试
        self.peopleError = true;
        self.toast(self.errMsg(err, '同学名单加载失败'), 'error');
        return self.people || [];
      });
    },
    toggleTarget: function (p) {
      var arr = this.packet.targets.slice();
      var i = arr.indexOf(p.user_id);
      if (i >= 0) arr.splice(i, 1); else arr.push(p.user_id);
      this.packet = Object.assign({}, this.packet, { targets: arr });
    },
    closeTransfer: function () {
      this.transfer.open = false;
      this.transfer.busy = false;
    },
    // 所有学元金额输入的统一入口（提现 / 投资 / 红包 / AA / 转账共用一套规则）。
    // 非法字符、超长整数、第三位小数一律整次回退：宁可让用户重填，也不能悄悄改数字。
    onMoneyInput: function (target, key, e) {
      var el = e && e.target;
      var self = this;
      var r = readAmountInput(el ? el.value : '');
      if (r.invalid || r.over) {
        if (el) el.value = String(target[key] == null ? '' : target[key]);
        var nowTs = Date.now();
        if (!self._moneyInputWarnAt || nowTs - self._moneyInputWarnAt > 1500) {
          self._moneyInputWarnAt = nowTs;
          self.toast(r.invalid ? '金额只能填数字，最多两位小数' : '金额最多 7 位整数、2 位小数', 'error');
        }
        return;
      }
      if (el && el.value !== r.text) el.value = r.text;
      target[key] = r.text;
    },
    onInvestAmountInput: function (e) { this.onMoneyInput(this, 'investAmount', e); },
    // 转账金额输入：只接受数字 + 最多两位小数。
    // 超限（例如粘贴 +67677891131366785024.00）必须整体回退并提示，
    // 绝不能静默截断成另一个金额 —— 那等于替用户改了汇款数目。
    onTransferAmountInput: function (e) {
      var el = e && e.target;
      var self = this;
      var r = readAmountInput(el ? el.value : '');
      if (r.invalid || r.over) {
        if (el) el.value = self.transfer.amount || '';
        var nowTs = Date.now();
        if (!self._amountWarnAt || nowTs - self._amountWarnAt > 1500) {
          self._amountWarnAt = nowTs;
          self.toast(r.invalid ? '金额只能填数字，最多两位小数' : '金额最多 7 位整数、2 位小数', 'error');
        }
        return;
      }
      if (el && el.value !== r.text) el.value = r.text;
      self.transfer = Object.assign({}, self.transfer, { amount: r.text });
    },
    transferNext: function () {
      var self = this;
      var f = self.transfer;
      // 跨班有单独的、更紧的单笔上限（后端 crossPay.MAX_CROSS_CENT）
      var maxTransfer = Number(self.limits && (f.cross ? self.limits.cross : self.limits.transfer));
      // 限额没加载就不放行（拉不到 ≠ 没有）：宁可让用户等一秒，也不能拿本地默认值放款
      if (!(maxTransfer > 0)) return self.toast('限额信息还没加载好，请稍后再试', 'error');
      var chk = checkAmountInput(f.amount, maxTransfer);
      if (!chk.ok) return self.toast(chk.error, 'error');
      var amount = chk.value;
      if (amount > Number(self.account.available || 0)) return self.toast('可用学元不够（冻结部分不可用）', 'error');

      var to = String(f.to || '').trim();
      if (!to || !f.peerName) return self.toast('先选一位收款的同学', 'error');
      // 没设支付密码：直接带去设置页，别等输完 6 位再报错
      if (!self.payPinSet.set) {
        self.openPinSet();
        self.toast('先设置支付密码，再回来转账', 'info');
        return;
      }
      self.transfer = Object.assign({}, f, { step: 'pin', pinError: '' });
    },
    // ======== AA 收款 ========
    loadCollects: function () {
      var self = this;
      return api.get('/wallet/collect/list').then(function (res) {
        var d = (res.data && res.data.data) || {};
        self.collects = { created: d.created || [], joined: d.joined || [] };
        self.collectError = false;
      }).catch(function (err) {
        // 拉不到 ≠ 没有：保留已有数据并显示错误态，绝不渲染「还没有 AA 收款」
        self.collectError = true;
        self.toast(self.errMsg(err, '收款列表加载失败'), 'error');
      });
    },
    onCollectAmountInput: function (e) {
      this.onMoneyInput(this.collectForm, this.collectForm.mode === 'split' ? 'total' : 'per', e);
    },
    openCollectForm: function () {
      this.collectForm = { open: true, title: '', mode: 'fixed', per: '', total: '', members: [], busy: false };
      this.peopleQ = '';
      if (!this.people.length) this.loadPeople();
    },
    closeCollectForm: function () {
      this.collectForm.open = false;
    },
    toggleCollectMember: function (p) {
      var list = this.collectForm.members;
      var i = list.indexOf(p.user_id);
      if (i >= 0) list.splice(i, 1);
      else list.push(p.user_id);
    },
    submitCollectForm: function () {
      var self = this;
      if (!self.canCreateCollect) return;
      var f = self.collectForm;
      var n = f.members.length;
      var perLimit = Number(self.limits && self.limits.transfer) || 0;
      var payload = {
        title: String(f.title || '').trim(),
        mode: f.mode,
        members: f.members,
        requestId: 'ct' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      };
      if (f.mode === 'split') {
        payload.total = checkAmountInput(f.total, perLimit * n).value;
      } else {
        payload.per = checkAmountInput(f.per, perLimit).value;
      }
      self.collectForm.busy = true;
      api.post('/wallet/collect', payload).then(function (res) {
        var body = res.data || {};
        if (body.code !== 200) throw new Error(body.message || '收款单发出失败');
        var d = body.data || {};
        self.toast((d.mode === 'split' ? '群收款已发出，共 ' : '收款单已发出，共 ') + (d.member_count || 0) + ' 人', 'success');
        self.collectForm.busy = false;
        self.collectForm.open = false;
        self.switchTab('collect');
        self.loadCollects();
      }).catch(function (err) {
        self.toast(self.errMsg(err, '收款单发出失败'), 'error');
        self.collectForm.busy = false;
      });
    },
    startPayCollect: function (c) {
      this.collectPay = { open: true, item: c, step: 'form', error: '', busy: false, pool: 'grant' };
    },
    closePayCollect: function () {
      this.collectPay.open = false;
    },
    submitPayCollect: function (pin) {
      var self = this;
      var item = self.collectPay.item;
      if (!item || self.collectPay.busy) return;
      self.collectPay.busy = true;
      self.collectPay.error = '';
      api.post('/wallet/collect/' + item.id + '/pay', { pin: pin, pool: self.collectPay.pool || 'grant' }).then(function (res) {
        var body = res.data || {};
        if (body.code !== 200) {
          var e = new Error(body.message || '付款失败');
          e.payPin = body.data && body.data.pay_pin;
          throw e;
        }
        var d = body.data || {};
        if (d.account) self.account = d.account;
        // 均摊单最后一位的金额与 per 不同，回执要用「我这一份」
        self.toast('已付 ' + self.money(d.my_amount != null ? d.my_amount : item.my_amount) + ' 学元', 'success');
        self.collectPay.open = false;
        self.collectPay.busy = false;
        self.loadCollects();
        self.loadLedger(true);
      }).catch(function (err) {
        var body = (err.response && err.response.data) || {};
        self.collectPay.error = body.message || '付款失败';
        self.collectPay.busy = false;
      });
    },
    endCollect: function (c) {
      var self = this;
      if (!window.confirm('结束后不再接受付款，已经付过的不退。确定结束「' + c.title + '」？')) return;
      api.post('/wallet/collect/' + c.id + '/close').then(function (res) {
        var body = res.data || {};
        if (body.code !== 200) throw new Error(body.message || '结束失败');
        self.toast('已结束收款', 'success');
        self.loadCollects();
      }).catch(function (err) {
        self.toast(self.errMsg(err, '结束失败'), 'error');
      });
    },

    submitTransfer: function (pin) {
      var self = this;
      var f = self.transfer;
      if (f.busy) return;
      // 输密码后仍然复核一次：金额只能是「数字 + 两位小数」，且不超过单笔上限
      var chk = checkAmountInput(f.amount, Number(self.limits && (f.cross ? self.limits.cross : self.limits.transfer)) || 0);
      if (!chk.ok) {
        self.transfer = Object.assign({}, f, { pinError: chk.error });
        return;
      }
      var amount = chk.value;
      self.transfer = Object.assign({}, f, { busy: true, pinError: '' });
      api.post('/wallet/transfer', {
        to: f.to,
        amount: amount,
        memo: f.memo,
        pin: pin,
        pool: f.pool || 'grant',
        request_id: 'w' + Date.now() + '-' + Math.floor(Math.random() * 10000)
      }).then(function (res) {
        var body = res.data || {};
        if (body.code !== 200) {
          var e = new Error(body.message || '转账失败');
          e.payPin = body.data && body.data.pay_pin;
          throw e;
        }
        var d = body.data || {};
        if (d.account) self.account = d.account;
        self.transfer.open = false;
        var pendingCross = d.cross === true && d.status === 'pending';
        var splitTxt = '';
        if (d.split && Number(d.split.cash) > 0 && Number(d.split.grant) > 0) {
          splitTxt = '（充值 ' + d.split.cash + ' + 赠送 ' + d.split.grant + ' 学元）';
        } else if (d.split && Number(d.split.grant) > 0) {
          splitTxt = '（赠送学元）';
        }
        var title = '转账已发出';
        var text;
        if (pendingCross) {
          title = '转账处理中';
          text = '已转给 ' + (f.peerName || d.to_name || d.to) + ' ' + self.money(d.amount) + ' 学元' +
            splitTxt + (f.memo ? '（' + f.memo + '）' : '') +
            ' · 对方班级暂时没响应，稍后自动重试';
        } else if (d.cross) {
          title = '转账成功';
          text = '已转给 ' + (f.peerName || d.to_name || d.to) + ' ' + self.money(d.amount) + ' 学元' +
            splitTxt + (f.memo ? '（' + f.memo + '）' : '') + ' · 跨班转账实时到账';
        } else {
          text = '已把 ' + self.money(d.amount) + ' 学元转给 ' + (f.peerName || d.to_name || d.to) + splitTxt +
            (f.memo ? '，备注「' + f.memo + '」' : '') +
            '。钱已冻结，对方点「收款」后才真正到账；24 小时没领会自动退回。';
        }
        self.result = {
          open: true,
          title: title,
          amount: 0,
          text: text,
          code: '',
          copied: false,
          again: 'transfer'
        };
        self.loadLedger(true);
        self.loadOverview();
        self.loadTransfers();
        if (self.tab === 'transfer') self.loadTransfers();
      }).catch(function (err) {
        var pp = err && err.payPin;
        var msg = self.errMsg(err, '转账失败');
        if (pp && pp.need_setup) msg = '还没设置支付密码，请先到「支付密码」里设置';
        else if (pp && pp.locked) msg = '连续输错已锁定，请 15 分钟后再试';
        else if (pp && typeof pp.remaining === 'number') msg = msg + '（还剩 ' + pp.remaining + ' 次）';
        self.transfer = Object.assign({}, self.transfer, { busy: false, pinError: msg });
      });
    },

    // ---- 红包：两步 ----
    openPacket: function () {
      this.packet = { open: true, step: 'form', total: '', count: '5', note: '', scope: 'local', kind: 'normal', targets: [], busy: false, pinError: '', pool: 'grant' };
      this.peopleQ = '';
      this.loadPeople();
    },
    closePacket: function () {
      this.packet.open = false;
      this.packet.busy = false;
    },
    packetNext: function () {
      var self = this;
      var f = self.packet;
      var maxPacket = Number(self.limits && (f.scope === 'cross' ? self.limits.cross : self.limits.packet_total));
      if (!(maxPacket > 0)) return self.toast('限额信息还没加载好，请稍后再试', 'error');
      var chk = checkAmountInput(f.total, maxPacket);
      if (!chk.ok) return self.toast(chk.error, 'error');
      var total = chk.value;
      f = Object.assign({}, f, { total: chk.text });
      var count = parseInt(f.count, 10);
      if (f.kind === 'designated') {
        if (!f.targets.length) return self.toast('先选要发给哪些同学', 'error');
        if (self.perTarget <= 0) return self.toast('金额不够分，每人至少 0.01 学元', 'error');
      } else {
        if (!(count >= 1 && count <= self.limits.packet_count)) {
          return self.toast('红包个数要在 1–' + self.limits.packet_count + ' 之间', 'error');
        }
        if (f.kind === 'phrase' && !String(f.note || '').trim()) {
          return self.toast('写一句口令，领红包的时候要输的', 'error');
        }
      }
      if (total > self.account.available) return self.toast('可用学元不够（冻结部分不可用）', 'error');
      if (!self.payPinSet.set) {
        self.openPinSet();
        self.toast('先设置支付密码，再回来发红包', 'info');
        return;
      }
      self.packet = Object.assign({}, f, { step: 'pin', pinError: '' });
    },
    submitPacket: function (pin) {
      var self = this;
      var f = self.packet;
      if (f.busy) return;
      var maxPacket = Number(self.limits && (f.scope === 'cross' ? self.limits.cross : self.limits.packet_total));
      var chk = checkAmountInput(f.total, maxPacket);
      if (!chk.ok) {
        self.packet = Object.assign({}, f, { pinError: chk.error });
        return;
      }
      var total = chk.value;
      var count = parseInt(f.count, 10);
      self.packet = Object.assign({}, f, { busy: true, pinError: '' });
      api.post('/wallet/packet', {
        total: total, count: count, note: f.note, pin: pin, scope: f.scope || 'local',
        kind: f.kind || 'normal', targets: f.kind === 'designated' ? f.targets : [], pool: f.pool || 'grant'
      }).then(function (res) {
        var body = res.data || {};
        if (body.code !== 200) {
          var e = new Error(body.message || '发红包失败');
          e.payPin = body.data && body.data.pay_pin;
          throw e;
        }
        var d = body.data || {};
        self.packet.open = false;
        var isCross = (d.scope === 'cross');
        var kind = d.kind || 'normal';
        var title = '红包已发出';
        var text;
        if (kind === 'designated') {
          title = '专属红包已发出';
          text = '已冻结 ' + self.money(d.total) + ' 学元，' + (d.count || count) +
            ' 位同学各领一份；只有被选中的同学能领，24 小时没领完自动退回';
        } else if (kind === 'phrase') {
          title = '口令红包已发出';
          text = '已冻结 ' + self.money(d.total) + ' 学元。领的时候要输入口令「' + (d.passphrase || f.note) + '」，发到聊天里让大家照着输；24 小时没领完自动退回';
        } else if (isCross) {
          text = '已冻结 ' + self.money(d.total) + ' 学元，' + (d.count || count) +
            ' 个。把下面的红包码发给外班同学，他们在「红包 → 红包码 / 口令」里领取；24 小时没领完自动退回';
        } else {
          text = '已冻结 ' + self.money(d.total) + ' 学元，' + (d.count || count) + ' 个；同学在红包页领取，24 小时没领完自动退回';
        }
        self.result = {
          open: true,
          title: title,
          amount: 0,
          text: text,
          code: (isCross && d.code) ? d.code : '',
          copied: false
        };
        self.loadOverview();
        self.loadPackets();
        self.loadLedger(true);
        self.switchTab('packets');
      }).catch(function (err) {
        var pp = err && err.payPin;
        var msg = self.errMsg(err, '发红包失败');
        if (pp && pp.need_setup) msg = '还没设置支付密码，请先到「支付密码」里设置';
        else if (pp && pp.locked) msg = '连续输错已锁定，请 15 分钟后再试';
        else if (pp && typeof pp.remaining === 'number') msg = msg + '（还剩 ' + pp.remaining + ' 次）';
        self.packet = Object.assign({}, self.packet, { busy: false, pinError: msg });
      });
    },

    // ---- 支付密码 ----
    openPinSet: function () {
      var isSet = !!this.payPinSet.set;
      this.pinSet = {
        open: true,
        mode: isSet ? 'change' : 'set',
        title: isSet ? '修改支付密码' : '设置支付密码',
        tip: isSet ? '修改前需要验证当前支付密码' : '第一次使用要先设置 6 位支付密码',
        pin: '', password: '', oldPin: '', busy: false, error: ''
      };
    },
    switchPinMode: function (mode) {
      this.pinSet = Object.assign({}, this.pinSet, {
        mode: mode,
        title: mode === 'reset' ? '重设支付密码' : (mode === 'change' ? '修改支付密码' : '设置支付密码'),
        tip: mode === 'reset' ? '用登录密码证明是你本人，然后设一个新的支付密码' : '修改前需要验证当前支付密码',
        error: '', pin: '', password: '', oldPin: ''
      });
    },
    submitPinSet: function () {
      var self = this;
      var f = self.pinSet;
      if (f.busy) return;
      if (!/^\d{6}$/.test(String(f.pin || ''))) {
        self.pinSet = Object.assign({}, f, { error: '支付密码必须是 6 位数字' });
        return;
      }
      var url, payload;
      if (f.mode === 'change') {
        if (!/^\d{6}$/.test(String(f.oldPin || ''))) {
          self.pinSet = Object.assign({}, f, { error: '请输入 6 位旧支付密码' });
          return;
        }
        url = '/wallet/pay-pin/change';
        payload = { old_pin: f.oldPin, new_pin: f.pin };
      } else if (f.mode === 'reset') {
        url = '/wallet/pay-pin/reset';
        payload = { password: f.password, new_pin: f.pin };
      } else {
        url = '/wallet/pay-pin';
        payload = { pin: f.pin, password: f.password };
      }
      self.pinSet = Object.assign({}, f, { busy: true, error: '' });
      api.post(url, payload).then(function (res) {
        var body = res.data || {};
        if (body.code !== 200) throw new Error(body.message || '设置失败');
        self.payPinSet = { set: true };
        self.pinSet = Object.assign({}, self.pinSet, { busy: false, open: false });
        self.result = { open: true, title: '支付密码', amount: 0, text: '支付密码已就绪，现在可以转账和发红包了' };
      }).catch(function (err) {
        self.pinSet = Object.assign({}, self.pinSet, {
          busy: false,
          error: self.errMsg(err, '设置失败')
        });
      });
    },

    // ---- 红包码（跨班）----
    packetCodeText: function (code) {
      return '学元红包码 ' + code + '，在「学元钱包 → 红包 → 输入红包码」里领取';
    },
    copyPacketCode: function (code) {
      var self = this;
      if (!code) return;
      self.copyText(self.packetCodeText(code)).then(function () {
        self.copiedCode = code;
        self.toast('红包码已复制：' + code, 'success');
        setTimeout(function () { if (self.copiedCode === code) self.copiedCode = ''; }, 3000);
      });
    },
    copyResultCode: function () {
      var self = this;
      if (!self.result.code) return;
      self.copyText(self.packetCodeText(self.result.code)).then(function () {
        self.result = Object.assign({}, self.result, { copied: true });
        self.toast('红包码已复制', 'success');
      });
    },
    // 通用复制（平板浏览器可能没有 clipboard API）
    copyText: function (text) {
      return new Promise(function (resolve) {
        function fallback() {
          try {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.left = '-9999px';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            resolve(true);
          } catch (e) { resolve(false); }
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () { resolve(true); }).catch(fallback);
        } else { fallback(); }
      });
    },

    // ---- 凭红包码 / 口令领取（本班/跨班同一个入口）----
    openClaimCode: function () {
      this.claimCode = { open: true, mode: 'code', input: '', info: null, busy: false, error: '' };
    },
    resetClaim: function () {
      this.claimCode = Object.assign({}, this.claimCode, { info: null, input: '', error: '' });
    },
    lookupCode: function () {
      var self = this;
      var input = String(self.claimCode.input || '').trim();
      if (!input) return self.claimCode = Object.assign({}, self.claimCode, { error: '先输入红包码或口令' });
      var isCode = /^[A-Z0-9]{4,12}$/.test(input.toUpperCase()) && !/[\u4e00-\u9fa5]/.test(input);
      self.claimCode = Object.assign({}, self.claimCode, { busy: true, error: '' });
      var params = isCode ? { code: input.toUpperCase() } : { phrase: input };
      api.get('/wallet/packet/info', { params: params }).then(function (res) {
        var body = res.data || {};
        if (body.code !== 200) throw new Error(body.message || '没找到这个红包');
        var d = body.data || {};
        if (d.mine) throw new Error('这是你自己发的红包');
        self.claimCode = Object.assign({}, self.claimCode, { busy: false, info: d });
      }).catch(function (err) {
        self.claimCode = Object.assign({}, self.claimCode, {
          busy: false,
          error: self.errMsg(err, '没找到这个红包，检查一下红包码或口令')
        });
      });
    },
    submitClaimCode: function () {
      var self = this;
      if (self.claimCode.busy) return;
      var info = self.claimCode.info || {};
      var input = String(self.claimCode.input || '').trim();
      self.claimCode = Object.assign({}, self.claimCode, { busy: true, error: '' });
      var req;
      if (self.claimCode.mode === 'phrase') {
        // 列表点进来的口令红包（本班）：原接口带 phrase
        req = api.post('/wallet/packet/' + info.id + '/claim', { phrase: input });
      } else if (info.id && !info.cross) {
        req = api.post('/wallet/packet/' + info.id + '/claim', { phrase: info.kind === 'phrase' ? input : undefined });
      } else {
        // 跨班：红包码 / 口令 / pid 都走同一个入口。
        // 三种定位方式只挑一个，不能同时发：服务按 packetId → code → phrase 取第一个，
        // 口令红包若同时带 code，领取时会被当成普通码，服务端拿码去比对口令必然失败。
        var isPhrase = info.kind === 'phrase';
        req = api.post('/wallet/packet/claim-code', {
          code: (!isPhrase && info.code) ? info.code : undefined,
          phrase: isPhrase ? input : (info.code ? undefined : input),
          packet_id: (!isPhrase && !info.code && info.cross && info.id) ? info.id : undefined,
          base: info.base_url || '',
          server_id: info.server_id || ''
        });
      }
      req.then(function (res) {
        var body = res.data || {};
        if (body.code !== 200) throw new Error(body.message || '领取失败');
        var d = body.data || {};
        if (d.account) self.account = d.account;
        // pending：网络抖动导致对端暂时没响应。服务端幂等（同 ref 同金额），
        // 这里自动补领两次，不再让学生干等后台循环（旧版 60s 一次，红包早被抢完）。
        if (d.pending) {
          self.claimCode = Object.assign({}, self.claimCode, {
            busy: true,
            error: '网络有点抖，正在补领…'
          });
          self.retryPendingClaim(info, input, 2);
          return;
        }
        self.claimCode.open = false;
        self.result = {
          open: true,
          title: '红包到账',
          amount: d.amount || 0,
          text: d.duplicate ? '这个红包你已经领过了' : '已存入学元余额',
          code: '',
          copied: false
        };
        self.loadOverview();
        self.loadPackets();
        self.loadLedger(true);
        if (self.tab === 'packets') self.switchTab('packets');
      }).catch(function (err) {
        self.claimCode = Object.assign({}, self.claimCode, {
          busy: false,
          error: self.errMsg(err, '领取失败')
        });
      });
    },
    // 补领：把同样的请求再发一遍（服务端幂等）。拿到非 pending 结果就走正常收尾。
    retryPendingClaim: function (info, input, attemptsLeft) {
      var self = this;
      if (attemptsLeft <= 0) {
        self.claimCode = Object.assign({}, self.claimCode, {
          busy: false,
          error: '红包正在后台分配，稍后自动到账（不用重复点）'
        });
        return;
      }
      setTimeout(function () {
        var isPhrase = info.kind === 'phrase';
        var req;
        if (info.cross) {
          req = api.post('/wallet/packet/claim-code', {
            code: (!isPhrase && info.code) ? info.code : undefined,
            phrase: isPhrase ? input : (info.code ? undefined : input),
            packet_id: (!isPhrase && !info.code && info.cross && info.id) ? info.id : undefined,
            base: info.base_url || '',
            server_id: info.server_id || ''
          });
        } else if (info.code) {
          req = api.post('/wallet/packet/claim-code', { code: info.code, base: info.base_url || '' });
        } else {
          req = api.post('/wallet/packet/' + info.id + '/claim', { phrase: info.kind === 'phrase' ? input : undefined });
        }
        req.then(function (res) {
          var body = res.data || {};
          if (body.code !== 200) throw new Error(body.message || '领取失败');
          var d = body.data || {};
          if (d.pending) return self.retryPendingClaim(info, input, attemptsLeft - 1);
          if (d.account) self.account = d.account;
          self.claimCode = Object.assign({}, self.claimCode, { busy: false, open: false });
          self.result = {
            open: true,
            title: '红包到账',
            amount: d.amount || 0,
            text: d.duplicate ? '这个红包你已经领过了' : '已存入学元余额',
            code: '',
            copied: false
          };
          self.loadOverview();
          self.loadPackets();
          self.loadLedger(true);
          if (self.tab === 'packets') self.switchTab('packets');
        }).catch(function (err) {
          self.claimCode = Object.assign({}, self.claimCode, {
            busy: false,
            error: self.errMsg(err, '领取失败')
          });
        });
      }, attemptsLeft > 1 ? 1200 : 2000);
    },
    kindText: function (kind) {
      if (kind === 'designated') return '专属红包';
      if (kind === 'phrase') return '口令红包';
      return '红包';
    },

    forgotPin: function () {
      // 在密码键盘上忘密码 / 没设置：直接带到设置页
      this.openPinSet();
    },

    errMsg: function (err, fallback) {
      if (err && err.__offline) return '网络不可用，请检查连接';
      // 业务文案优先：后端返回的「未设置支付密码 / 可用学元不足…」才是用户要看的。
      // 之前先取 err.message，而 axios 对 4xx 永远给一句
      // "Request failed with status code 400"，把真正的原因挡在了后面。
      var body = (err && err.business) || (err && err.response && err.response.data);
      if (body && body.message) return body.message;
      if (err && err.message) return err.message;
      return fallback;
    }
  }
};
</script>

<style scoped>
.wallet-page {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg-color);
  color: var(--text-primary);
  min-height: 0;
  overflow: hidden;
  font-size: 15px;
  line-height: 24px;
  letter-spacing: 0;
  --wallet-income: #b9342b;
  --wallet-outgoing: #207048;
  --wallet-warning: #8c5b0a;
}

.nav-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  width: 44px;
  height: 44px;
  border-radius: var(--ci-radius-control);
  color: var(--ci-link-text);
}
.nav-btn:hover { background: rgba(var(--primary-rgb, 0, 122, 255), 0.08); }
.spinning { animation: spin 0.9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

.wallet-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}
.wallet-inner {
  margin: 0 auto;
  box-sizing: border-box;
  max-width: 1040px;
  padding: 16px 20px 32px;
}

/* 余额：总额、资产来源、可提现口径分层呈现。 */
.bal-card {
  position: relative;
  overflow: hidden;
  padding: 20px;
  border-radius: var(--ci-radius-panel);
  color: var(--text-primary);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  box-shadow: 0 3px 12px rgba(20, 28, 48, .06);
}
/* 只留一层极淡的顶光，让卡有一点弧面 */
.bal-glow {
  position: absolute;
  top: -80px;
  left: 20%;
  width: 240px;
  height: 200px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 240, 200, 0.06), rgba(255, 240, 200, 0) 70%);
  display: none;
}
.bal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  position: relative;
}
.bal-label { font-size: 15px; line-height: 24px; color: var(--ci-secondary-text); letter-spacing: 0; }
/* 金印：整张卡唯一的金饰，26px，小而精 */
.bal-seal {
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  width: 32px;
  height: 32px;
  border-radius: var(--ci-radius-row);
  color: var(--ci-link-text);
  background: var(--ci-sidebar-selected);
  box-shadow: none;
  font-size: 16px;
}
.bal-amount {
  position: relative;
  margin: 8px 0 2px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  font-size: 40px;
  line-height: 48px;
  letter-spacing: 0;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}
/* ≈¥ 参考角标：纯展示，不参与任何账目换算 */
.bal-cny {
  position: relative;
  margin-bottom: 12px;
  letter-spacing: 0;
  font-variant-numeric: tabular-nums;
  margin: 2px 0 12px;
  font-size: 13px;
  line-height: 20px;
  color: var(--ci-secondary-text);
}
.bp-cny {
  font-style: normal;
  font-weight: 500;
  font-size: 13px;
  opacity: 1;
  color: var(--ci-secondary-text);
  display: block;
  margin-left: 0;
}
.bw-cny {
  font-style: normal;
  font-weight: 500;
  font-size: 13px;
  opacity: 1;
  color: var(--ci-secondary-text);
}
/* ======== AA 收款 ======== */
.ct-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.ct-head > :not(:last-child) {
  margin-right: 12px;
}
.ct-desc { margin-top: 3px; font-size: 13px; line-height: 20px; opacity: 1; color: var(--ci-secondary-text); }
.ct-btn {
  flex: 0 0 auto;
  padding: 6px 14px;
  border: 0.5px solid var(--color-border-secondary, rgba(0, 0, 0, 0.2));
  background: transparent;
  cursor: pointer;
  min-height: 44px;
  font-size: 15px;
  border-color: var(--ci-divider);
  color: var(--ci-link-text);
  border-radius: var(--ci-radius-control);
}
.ct-btn:active { opacity: 0.7; }
.ct-btn.ghost {
  opacity: 1; }
.ct-group { margin-bottom: 16px; }
.ct-group-title {
  margin-bottom: 8px;
  letter-spacing: 0;
  font-size: 13px;
  opacity: 1;
  color: var(--ci-secondary-text);
}
.ct-item {
  display: flex;
  align-items: center;
  margin-bottom: 8px;
  padding: 16px;
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  border-radius: var(--ci-radius-group);
}
.ct-item > :not(:last-child) {
  margin-right: 12px;
}
.ct-main { flex: 1; min-width: 0; }
.ct-name {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 16px;
  line-height: 24px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.ct-sub { margin-top: 3px; font-size: 13px; line-height: 20px; opacity: 1; color: var(--ci-secondary-text); }
.ct-tag {
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: var(--ci-radius-row);
  font-size: 13px;
  font-style: normal;
  font-weight: 400;
}
.ct-tag.on { background: rgba(46, 158, 91, 0.14); color: var(--wallet-outgoing); }
.ct-tag.warn { background: rgba(208, 138, 23, 0.16); color: var(--wallet-warning); }
.ct-tag.off { opacity: 1; color: var(--ci-secondary-text); background: var(--bg-color); }
.ct-summary {
  margin-bottom: 18px;
  padding: 14px;
  background: var(--bg-color);
  border-radius: var(--ci-radius-group);
}
.ct-summary-title { font-size: 15px; font-weight: 500; }
.ct-summary-sub { margin-top: 4px; opacity: 1; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.ct-amount {
  font-size: 34px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.bal-split {
  position: relative;
  display: flex;
  align-items: center;
  font-size: 13px;
  opacity: 0.92;
}
.bal-split b { font-weight: 600; }
.bal-split .dot {
  width: 3px;
  height: 3px;
  margin: 0 8px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.6);
}
.bal-foot {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  margin-top: 12px;
}
/* 津贴沿用真实领取与连签状态。 */
.daily-btn {
  display: flex;
  align-items: center;
  font-weight: 600;
  height: 44px;
  padding: 8px 16px;
  border-radius: var(--ci-radius-control);
  background: var(--ci-action-fill);
  color: #fff;
  font-size: 15px;
  box-shadow: none;
  border: 0;
}
.daily-btn i { margin-right: 6px; }
.daily-btn:active { transform: scale(0.97); }
.daily-btn.done {
  box-shadow: none;
  background: var(--ci-sidebar-selected);
  color: var(--text-primary);
  font-weight: 500;
}
.bal-week { font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.bal-week b { font-weight: 600; color: var(--text-primary); }
.bal-week .in {
  color: var(--wallet-income); }
.bal-week .out {
  color: var(--wallet-outgoing); }

/* 充值与赠送分栏，资金池口径保持不变。 */
.bp-row {
  position: relative;
  display: flex;
  margin-top: 16px;
}
.bp-item {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 12px 16px;
  border-radius: var(--ci-radius-group);
  background: var(--bg-color);
  border: 1px solid var(--ci-divider);
}
.bp-item + .bp-item {
  margin-left: 12px; }
.bp-name {
  display: flex;
  align-items: center;
  font-size: 13px;
  line-height: 20px;
  color: var(--ci-secondary-text);
}
.bp-name i { margin-right: 5px; }
.bp-num {
  margin-top: 3px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  font-size: 22px;
  line-height: 28px;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}
.bp-sub { font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
/* 「· 冻结 3.00」整体换行，不要拆成「冻结」+「3.00」两截 */
.bp-sub em { font-style: normal; white-space: nowrap; }
.bp-tag {
  align-self: flex-start;
  margin-top: 4px;
  padding: 1px 6px;
  font-size: 13px;
  line-height: 20px;
  color: var(--ci-secondary-text);
  background: var(--ci-sidebar-selected);
  border-radius: var(--ci-radius-control);
}
.bal-withdraw {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
  cursor: pointer;
  width: 100%;
  min-height: 48px;
  padding: 10px 0;
  border-radius: 0;
  background: transparent;
  border: 0;
  border-bottom: 1px solid var(--ci-divider);
  font-size: 15px;
  line-height: 24px;
  color: var(--text-primary);
  text-align: left;
  flex-wrap: wrap;
}
.bal-withdraw b { font-weight: 700; }
.bw-link { display: flex; align-items: center; font-size: 15px; color: var(--ci-link-text); white-space: nowrap; }
.bw-link i { margin-left: 3px; font-size: 13px; }
.bal-withdraw:active { opacity: 0.75; }

/* 流水资金池标签：pill 化，描边代替色块 —— 信息件要安静 */
.lr-pool {
  display: inline-block;
  margin-right: 4px;
  padding: 0 6px;
  border: 1px solid currentColor;
  font-style: normal;
  box-sizing: border-box;
  opacity: 1;
  font-size: 13px;
  line-height: 20px;
  border-radius: var(--ci-radius-control);
}
.lr-pool.cash { background: rgba(47, 124, 246, 0.07); color: var(--ci-link-text); }
.lr-pool.grant { background: rgba(208, 138, 23, 0.08); color: var(--wallet-warning); }

/* ---------- 快捷 ---------- */
.quick-row {
  display: flex;
  margin: 14px -6px 4px;
}
.quick {
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background: var(--card-bg);
  color: var(--text-primary);
  line-height: 1;
  height: 68px;
  margin: 0;
  border: 1px solid var(--ci-divider);
  border-radius: var(--ci-radius-group);
  font-size: 15px;
}
.quick:active { transform: scale(0.985); }
.q-ico {
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 5px;
  width: 30px;
  height: 30px;
  font-size: 17px;
  border-radius: var(--ci-radius-row);
}
.q-txt { font-size: 15px; line-height: 20px; color: var(--text-primary); }
/* 快捷操作与分段导航使用统一系统控件。 */
.q-ico.blue { color: var(--ci-link-text); background: var(--ci-sidebar-selected); }
.q-ico.red { color: var(--wallet-income); background: rgba(185, 52, 43, .1); }
.q-ico.gold { color: var(--wallet-warning); background: rgba(208, 138, 23, 0.14); }
.q-ico.purple { color: var(--ci-link-text); background: var(--ci-sidebar-selected); }
.q-ico.teal { color: var(--ci-link-text); background: var(--ci-sidebar-selected); }
.q-badge {
  position: absolute;
  top: 4px;
  right: 10px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: var(--ci-radius-row);
  background: #E4574F;
  color: #fff;
  font-size: 13px;
  line-height: 16px;
  text-align: center;
}

/* ---------- 分段 ---------- */
.seg {
  display: flex;
  margin: 16px 0;
  padding: 4px;
  border-radius: var(--ci-radius-control);
  background: var(--ci-sidebar-selected);
  overflow-x: auto;
  flex-shrink: 0;
}
.seg-btn {
  position: relative;
  flex: 1;
  color: var(--ci-secondary-text);
  height: 44px;
  min-width: 64px;
  flex-shrink: 0;
  border-radius: var(--ci-radius-control);
  font-size: 15px;
  white-space: nowrap;
  padding: 8px 12px;
}
.seg-btn.active {
  background: var(--card-bg);
  color: var(--text-primary);
  font-weight: 600;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
}

/* ---------- 明细 ---------- */
.panel { min-width: 0; min-height: 120px; }
.filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: 4px;
}
.filter {
  padding: 0 12px;
  margin-right: 8px;
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  color: var(--ci-secondary-text);
  height: 44px;
  font-size: 15px;
  border-radius: var(--ci-radius-control);
  margin-bottom: 8px;
}
.filter.active {
  border-color: transparent;
  background: rgba(var(--primary-rgb, 0, 122, 255), 0.12);
  color: var(--ci-link-text);
  font-weight: 600;
}
.filter-sum {
  margin-left: auto;
  color: var(--ci-secondary-text);
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  line-height: 20px;
  margin-bottom: 8px;
}
.filter-sum b { font-weight: 600; }
.sum-in {
  color: var(--wallet-income); }
.sum-out {
  color: var(--wallet-outgoing); }

/* ---------- 个性化装扮 ---------- */
.dress-sec { margin-bottom: 18px; }
.dress-sec-head {
  display: flex;
  align-items: baseline;
  padding: 2px 2px 10px;
  flex-wrap: wrap;
}
.dress-sec-title { font-weight: 700; color: var(--text-primary); font-size: 17px; line-height: 24px; }
.dress-sec-sub { margin-left: 10px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.dress-grid {
  display: flex;
  flex-wrap: wrap;
  /* Chrome 80：不用 gap */
}
.dress-card {
  width: calc(50% - 5px);
  margin: 0 10px 10px 0;
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  padding: 16px;
  border-radius: var(--ci-radius-group);
}
.dress-card:nth-child(2n) { margin-right: 0; }
.dress-card.equipped {
  border-color: var(--primary-color); }
/* 红包封预览：小封套 + 金印（与真实红包卡同构） */
.dress-preview {
  position: relative;
  height: 64px;
  border-radius: var(--ci-radius-row);
  margin-bottom: 8px;
  overflow: hidden;
  background:
    linear-gradient(180deg, var(--pk-c1, #E15043) 0%, var(--pk-c2, #C43A2E) 100%);
}
.dress-preview-seal {
  position: absolute;
  right: 8px;
  bottom: -6px;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-style: normal;
  font-weight: 700;
  color: #6B3508;
  background: radial-gradient(circle at 34% 28%, #FFF2C8 0%, #FFD876 42%, #F0B23E 100%);
  box-shadow: inset 0 0 0 1px rgba(166, 106, 14, 0.4);
}
.dress-name { font-weight: 700; color: var(--text-primary); font-size: 16px; line-height: 24px; }
.dress-desc {
  margin: 2px 0 8px;
  color: var(--ci-secondary-text);
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 13px;
  line-height: 20px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.dress-btn {
  background: var(--bg-color);
  border: 1px solid var(--ci-divider);
  color: var(--ci-secondary-text);
  height: 44px;
  font-size: 15px;
  border-radius: var(--ci-radius-control);
  margin-top: auto;
}
.dress-btn:active { transform: scale(0.97); }
.dress-btn--on {
  font-weight: 600;
  background: var(--ci-sidebar-selected);
  border-color: transparent;
  color: var(--ci-link-text);
}
.dress-btn--buy {
  border: none;
  font-weight: 600;
  background: var(--ci-action-fill);
  color: #fff;
}
.dress-note {
  margin-top: 4px;
  color: var(--ci-secondary-text);
  font-size: 13px;
  line-height: 20px;
}
.dress-buy { padding: 0; height: 100%; box-sizing: border-box; }

/* 类型筛选 chips：一排小 pill，选中只变色不换形状 —— 信息件要安静 */
.kind-bar {
  display: flex;
  align-items: center;
  margin: 8px 0 2px;
  flex-wrap: wrap;
}
.kind-chip {
  margin-right: 6px;
  padding: 3px 12px;
  border: 1px solid var(--ci-divider);
  background: transparent;
  color: var(--ci-secondary-text);
  min-height: 44px;
  font-size: 15px;
  border-radius: var(--ci-radius-control);
  margin-bottom: 8px;
}
.kind-chip.active {
  font-weight: 600;
  border-color: var(--primary-color);
  background: var(--ci-sidebar-selected);
  color: var(--ci-link-text);
}
.export-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-style: dashed;
}
.export-chip:disabled { opacity: .5; cursor: default; }
.ledger {
  background: var(--card-bg);
  overflow: hidden;
  border-radius: var(--ci-radius-group);
  border: 1px solid var(--ci-divider);
}
.ledger-row {
  display: flex;
  align-items: center;
  padding: 16px;
}
.ledger-row + .ledger-row { border-top: 1px solid var(--ci-divider); }
.lr-ico {
  flex: 0 0 32px;
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 10px;
  border-radius: var(--ci-radius-row);
  font-size: 13px;
}
.lr-ico.in { background: rgba(217, 83, 79, 0.1); color: var(--wallet-income); }
.lr-ico.out { background: rgba(46, 158, 91, 0.1); color: var(--wallet-outgoing); }
.lr-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.lr-title {
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 16px;
  line-height: 24px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.lr-sub {
  margin-top: 2px;
  color: var(--ci-secondary-text);
  font-size: 13px;
  line-height: 20px;
}
.lr-right {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  margin-left: 10px;
}
.lr-amount {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  font-size: 18px;
  line-height: 24px;
}
.lr-amount.in {
  color: var(--wallet-income); }
.lr-amount.out {
  color: var(--wallet-outgoing); }
.lr-bal {
  margin-top: 2px;
  color: var(--ci-secondary-text);
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  line-height: 20px;
}
.more-btn {
  width: 100%;
  height: 42px;
  border-top: 1px solid var(--ci-divider);
  color: var(--ci-link-text);
  background: transparent;
  min-height: 44px;
  font-size: 15px;
}
.hint { padding: 22px; text-align: center; color: var(--ci-secondary-text); font-size: 13px; }

.empty {
  text-align: center;
  color: var(--ci-secondary-text);
  padding: 32px 20px;
}
.empty i { font-size: 26px; opacity: 1; color: var(--ci-secondary-text); }
.empty p { margin: 8px 0 0; font-size: 15px; line-height: 24px; }
.empty-sub { font-size: 13px; opacity: 1; }
.empty.small { padding: 18px; }
.empty.small i { font-size: 20px; }

/* ---------- 红包 ---------- */
.pkt-actions {
  display: flex;
  align-items: center;
  margin-bottom: 12px;
  flex-wrap: wrap;
}
.pkt-send {
  height: 36px;
  padding: 0 16px;
  color: #fff;
  font-weight: 600;
  min-height: 44px;
  font-size: 15px;
  border-radius: var(--ci-radius-control);
  background: var(--ci-action-fill);
}
.pkt-send i { margin-right: 6px; }
.pkt-code-btn {
  height: 36px;
  margin-left: 10px;
  padding: 0 14px;
  background: transparent;
  border: 1px solid var(--ci-divider);
  color: var(--text-primary);
  min-height: 44px;
  font-size: 15px;
  border-radius: var(--ci-radius-control);
}
.pkt-code-btn i { margin-right: 6px; color: var(--ci-secondary-text); }
.pkt-tip {
  margin: 0 0 12px;
  color: var(--ci-secondary-text);
  font-size: 13px;
  line-height: 20px;
}
/* 我的跨班红包码 */
.pkt-codes {
  margin-bottom: 14px;
  padding: 10px 12px;
  background: rgba(228, 87, 79, 0.06);
  border: 1px solid rgba(228, 87, 79, 0.18);
  border-radius: var(--ci-radius-group);
}
.pkt-codes-head {
  margin-bottom: 8px;
  font-size: 13px;
  color: var(--ci-secondary-text);
}
.pkt-code-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  padding: 12px 16px;
}
.pkt-code-row + .pkt-code-row { border-top: 1px solid var(--ci-divider); }
.pcr-code {
  flex: 0 0 auto;
  margin-right: 10px;
  padding: 3px 8px;
  border-radius: var(--ci-radius-row);
  background: rgba(228, 87, 79, 0.14);
  color: var(--wallet-income);
  font-size: 13px;
  font-weight: 700;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  letter-spacing: 0;
}
.pcr-main {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--ci-secondary-text);
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 15px;
  line-height: 24px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.pcr-left { flex: 0 0 auto; margin: 0 8px; font-size: 13px; color: var(--ci-secondary-text); }
.pcr-copy {
  flex: 0 0 auto;
  padding: 4px 10px;
  background: rgba(228, 87, 79, 0.16);
  color: var(--wallet-income);
  min-height: 44px;
  font-size: 15px;
  border-radius: var(--ci-radius-control);
}
.sec-title {
  display: flex;
  align-items: center;
  font-weight: 600;
  color: var(--ci-secondary-text);
  font-size: 17px;
  line-height: 24px;
  margin: 20px 0 12px;
}
.sec-count {
  margin-left: 6px;
  padding: 0 6px;
  height: 16px;
  border-radius: var(--ci-radius-row);
  background: #E4574F;
  color: #fff;
  font-size: 13px;
  line-height: 16px;
}
.pkt-list { display: flex; flex-direction: column; }
/* 可领红包：钱包发出的本班红包终于有地方拆了 */
.pkt-avail { margin-bottom: 18px; }
.pkt-avail-head {
  display: flex;
  align-items: center;
  margin: 0 0 8px;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}
.pkt-avail-head em {
  margin-left: 6px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  font-style: normal;
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
  color: var(--wallet-income);
  background: rgba(185, 52, 43, .1);
}
.pkt-card.avail {
  border-color: rgba(185, 52, 43, .18);
  background: linear-gradient(180deg, rgba(185, 52, 43, .05), transparent 70%), var(--card-bg);
}
.pkt-card.avail .pkt-claim { height: 38px; padding: 0 16px; }
.pkt-tag {
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  font-style: normal;
  font-size: 12px;
  color: var(--ci-link-text);
  background: var(--ci-sidebar-selected);
}
.pkt-card {
  display: flex;
  align-items: center;
  margin-bottom: 8px;
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  padding: 16px;
  border-radius: var(--ci-radius-group);
}
.pkt-face {
  flex: 0 0 34px;
  width: 34px;
  height: 34px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 10px;
  border-radius: var(--ci-radius-row);
  background: rgba(228, 87, 79, 0.1);
  color: var(--wallet-income);
}
.pkt-face.gold { background: rgba(208, 138, 23, 0.12); color: var(--wallet-warning); }
/* 我发出的红包：头像位就是那枚「学」字金印 —— 和聊天红包卡、拆红包页同源 */
.pkt-face-seal {
  border-radius: 50%;
  font-size: 15px;
  font-weight: 700;
  color: #6B3508;
  background: radial-gradient(circle at 34% 28%, #FFF2C8 0%, #FFD876 40%, #F0B23E 72%, #D0961F 100%);
  box-shadow:
    inset 0 0 0 1.5px rgba(166, 106, 14, 0.4),
    inset 0 -2px 3px rgba(166, 106, 14, 0.22),
    0 2px 5px rgba(208, 150, 31, 0.28);
}
.pkt-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.pkt-title { color: var(--text-primary); font-size: 16px; line-height: 24px; overflow-wrap: anywhere; }
.pkt-sub { margin-top: 2px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.pkt-claim {
  height: 30px;
  padding: 0 14px;
  border-radius: var(--ci-radius-row);
  background: #E4574F;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
}
.pkt-state { font-size: 13px; color: var(--ci-secondary-text); }
.pkt-state.done {
  color: var(--wallet-outgoing); }
.pkt-state.expired { color: var(--ci-secondary-text); }
.pkt-amount { font-size: 15px; font-weight: 600; }
.pkt-amount.in {
  color: var(--wallet-income); }
/* 我发出的红包可点开看领取记录 */
.pkt-card.mine { cursor: pointer; min-height: 68px; box-sizing: border-box; }
.pkt-card.mine:active { background: var(--bg-color); }
.pkt-more { flex: 0 0 auto; margin-left: 6px; font-size: 13px; color: var(--ci-secondary-text); }

/* ---------- 红包领取记录（点开我发出的） ---------- */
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
  border-bottom: 1px solid var(--ci-divider);
}
.pk-detail-note { font-weight: 600; color: var(--text-primary); font-size: 22px; line-height: 28px; overflow-wrap: anywhere; }
.pk-detail-sub { margin-top: 6px; font-size: 13px; color: var(--ci-secondary-text); }
.pk-detail-total { margin-top: 4px; font-size: 13px; color: var(--wallet-income); }
.pk-detail-list { flex: 1; padding-top: 6px; }
.pk-detail-row {
  display: flex;
  align-items: center;
  padding: 12px 2px;
  border-bottom: 1px solid var(--ci-divider);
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
  border-radius: var(--ci-radius-row);
  font-size: 13px;
  font-style: normal;
}
.pk-detail-name em:not(.pk-best) {
  background: rgba(47, 124, 246, 0.12);
  color: var(--ci-link-text);
}
/* 手气最佳：领完揭晓。金渐变 pill + 皇冠，最佳者头像圈换金描边 */
.pk-best {
  background: linear-gradient(165deg, #FFD876 0%, #F0B23E 60%, #D0961F 100%);
  color: #6B3508;
  font-weight: 600;
  padding: 1px 7px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45), 0 1px 3px rgba(208, 150, 31, 0.3);
}
.pk-best i { margin-right: 3px; font-size: 13px; }
.pk-detail-row.pk-best-row .pk-detail-avatar {
  background: radial-gradient(circle at 34% 28%, #FFF2C8 0%, #FFD876 40%, #F0B23E 75%, #D0961F 100%);
  color: #6B3508;
  box-shadow: inset 0 0 0 1.5px rgba(166, 106, 14, 0.4);
}
.pk-detail-right {
  flex: 0 0 auto;
  margin-left: 8px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}
.pk-detail-amount { font-size: 15px; font-weight: 600; color: var(--wallet-income); }
.pk-detail-time { margin-top: 2px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.pk-detail-empty { padding: 46px 0; text-align: center; color: var(--ci-secondary-text); font-size: 14px; }
.pk-detail-foot { padding-top: 14px; text-align: center; color: var(--ci-secondary-text); font-size: 13px; }

/* ---------- 排行 ---------- */
.rank-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 10px;
  font-weight: 600;
  flex-wrap: wrap;
  font-size: 20px;
  line-height: 28px;
}
.rank-mine { font-weight: 400; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.rank-mine b { color: var(--ci-link-text); }
.rank-list {
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  overflow: hidden;
  border-radius: var(--ci-radius-group);
}
.rank-row {
  display: flex;
  align-items: center;
  padding: 14px 16px;
}
.rank-row + .rank-row { border-top: 1px solid var(--ci-divider); }
.rank-row.me { background: rgba(var(--primary-rgb, 0, 122, 255), 0.06); }
.rank-no {
  flex: 0 0 26px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ci-secondary-text);
  font-variant-numeric: tabular-nums;
}
.rank-no.top1 { color: var(--wallet-warning); }
.rank-no.top2 { color: #9AA4AE; }
.rank-no.top3 { color: var(--wallet-warning); }
.rank-name { flex: 1; font-size: 16px; min-width: 0; overflow-wrap: anywhere; }
.rank-name em {
  margin-left: 6px;
  padding: 1px 5px;
  border-radius: var(--ci-radius-row);
  background: rgba(var(--primary-rgb, 0, 122, 255), 0.12);
  color: var(--ci-link-text);
  font-size: 13px;
  font-style: normal;
}
.rank-bal { font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
.rank-tip {
  margin: 10px 2px 0;
  color: var(--ci-secondary-text);
  font-size: 13px;
  line-height: 20px;
}

/* ---------- 来源 ---------- */
.sources {
  margin-top: 18px;
  padding: 14px 16px;
  border-radius: var(--ci-radius-group);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
}
.src-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 10px;
  font-size: 13px;
  font-weight: 600;
}
.src-note { font-size: 13px; font-weight: 400; color: var(--ci-secondary-text); }
.src-grid { display: flex; flex-wrap: wrap; margin: 0 -6px; }
.src-item {
  display: flex;
  width: calc(50% - 12px);
  margin: 5px 6px;
  padding: 8px 10px;
  box-sizing: border-box;
  border-radius: var(--ci-radius-row);
  background: var(--bg-color);
}
.src-ico {
  flex: 0 0 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 8px;
  border-radius: var(--ci-radius-row);
  background: rgba(208, 138, 23, 0.12);
  color: var(--wallet-warning);
  font-size: 13px;
}
.src-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.src-name { font-size: 13px; color: var(--text-primary); }
.src-name em {
  margin-left: 6px;
  font-style: normal;
  color: var(--wallet-warning);
  font-weight: 600;
}
.src-desc { margin-top: 2px; font-size: 13px; color: var(--ci-secondary-text); line-height: 1.5; }

/* ---------- 弹窗 ---------- */
.mask {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.38);
  padding: 16px;
  box-sizing: border-box;
  z-index: var(--z-modal, 10001);
}
.modal {
  width: 360px;
  background: var(--card-bg);
  box-shadow: 0 22px 60px rgba(0, 0, 0, 0.28);
  overflow: hidden;
  max-height: 100%;
  overflow-y: auto;
  border-radius: var(--ci-radius-panel);
  max-width: 100%;
}
.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--ci-divider);
  font-weight: 600;
  font-size: 22px;
  line-height: 28px;
}
.modal-x {
  color: var(--ci-secondary-text);
  width: 44px;
  height: 44px;
  border-radius: var(--ci-radius-control);
}
.modal-x:hover { background: var(--bg-color); }
.modal-body { padding: 14px 16px 16px; }
.fld {
  display: flex;
  align-items: center;
  margin-bottom: 10px;
}
.fld > span {
  flex: 0 0 60px;
  font-size: 13px;
  color: var(--ci-secondary-text);
}
.fld input {
  flex: 1;
  min-width: 0;
  height: 38px;
  padding: 0 10px;
  box-sizing: border-box;
  border-radius: var(--ci-radius-row);
  border: 1px solid var(--ci-divider);
  background: var(--bg-color);
  color: var(--text-primary);
  font-size: 15px;
  outline: none;
}

.fld-tip {
  margin: 2px 0 12px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--ci-secondary-text);
}
.peer-hits {
  margin: -4px 0 10px 60px;
  border-radius: var(--ci-radius-row);
  border: 1px solid var(--ci-divider);
  overflow: hidden;
}
.peer-hit {
  display: flex;
  align-items: center;
  width: 100%;
  padding: 7px 10px;
  font-size: 13px;
  color: var(--text-primary);
  text-align: left;
  background: var(--bg-color);
}
.peer-hit + .peer-hit { border-top: 1px solid var(--ci-divider); }
.peer-hit em { margin-left: auto; font-style: normal; color: var(--ci-secondary-text); }
.submit {
  width: 100%;
  height: 42px;
  border-radius: var(--ci-radius-row);
  background: var(--ci-action-fill);
  color: #fff;
  font-size: 15px;
  font-weight: 600;
}
.submit:disabled { opacity: 0.6; }

.result {
  width: 300px;
  padding: 22px 20px 20px;
  text-align: center;
}
.result-face {
  width: 54px;
  height: 54px;
  margin: 0 auto 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(228, 87, 79, 0.1);
  color: var(--wallet-income);
  font-size: 22px;
}
.result-amount {
  font-size: 30px;
  font-weight: 700;
  color: var(--wallet-income);
  font-variant-numeric: tabular-nums;
}
.result-text {
  margin: 6px 0 16px;
  font-size: 13px;
  color: var(--ci-secondary-text);
}

/* ---------- 提现 ---------- */
.wd-hero {
  padding: 20px;
  border-radius: var(--ci-radius-group);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
}
.wd-hero-label { display: block; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; }
.wd-hero-num {
  display: block;
  margin: 4px 0 6px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  font-size: 34px;
  line-height: 42px;
  color: var(--text-primary);
}
.wd-hero-tip {
  display: block;
  color: var(--ci-secondary-text);
  font-size: 13px;
  line-height: 20px;
}
.wd-form {
  margin-top: 12px;
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  padding: 16px;
  border-radius: var(--ci-radius-group);
}
.wd-hint {
  margin: 10px 0 12px;
  color: var(--ci-secondary-text);
  font-size: 13px;
  line-height: 20px;
}
.wd-list {
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  overflow: hidden;
  border-radius: var(--ci-radius-group);
}
.wd-row {
  display: flex;
  align-items: center;
  padding: 11px 14px;
}
.wd-row + .wd-row { border-top: 1px solid var(--ci-divider); }
.wd-ico {
  flex: 0 0 30px;
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 10px;
  border-radius: var(--ci-radius-row);
  font-size: 13px;
}
.wd-ico.pending { color: var(--wallet-warning); background: rgba(208, 138, 23, 0.12); }
.wd-ico.paid { color: var(--wallet-outgoing); background: rgba(46, 158, 91, 0.12); }
.wd-ico.rejected { color: var(--wallet-income); background: rgba(228, 87, 79, 0.12); }
.wd-ico.cancelled { color: var(--ci-secondary-text); background: rgba(127, 127, 127, 0.12); }
.wd-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.wd-title {
  display: flex;
  align-items: center;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
  font-size: 16px;
  line-height: 24px;
  flex-wrap: wrap;
}
.wd-status {
  margin-left: 8px;
  padding: 1px 6px;
  border-radius: var(--ci-radius-row);
  font-style: normal;
  font-size: 13px;
  line-height: 14px;
}
.wd-status.pending { color: var(--wallet-warning); background: rgba(208, 138, 23, 0.12); }
.wd-status.paid { color: var(--wallet-outgoing); background: rgba(46, 158, 91, 0.12); }
.wd-status.rejected { color: var(--wallet-income); background: rgba(228, 87, 79, 0.12); }
.wd-status.cancelled { color: var(--ci-secondary-text); background: rgba(127, 127, 127, 0.12); }
.wd-sub {
  margin-top: 2px;
  color: var(--ci-secondary-text);
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 13px;
  line-height: 20px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.wd-cancel {
  flex: 0 0 auto;
  height: 26px;
  margin-left: 8px;
  padding: 0 10px;
  border: 1px solid var(--ci-divider);
  color: var(--ci-secondary-text);
  min-height: 44px;
  font-size: 15px;
  border-radius: var(--ci-radius-control);
}
.wd-cancel:active { opacity: 0.7; }

/* ---------- 充值说明 ---------- */
.rc-rate {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: linear-gradient(135deg, rgba(208, 138, 23, 0.18), rgba(242, 169, 59, 0.08));
  border: 1px solid rgba(208, 138, 23, 0.22);
  padding: 16px;
  border-radius: var(--ci-radius-group);
  flex-wrap: wrap;
}
.rc-rate-label { color: var(--ci-secondary-text); font-size: 13px; }
.rc-rate-num { font-weight: 700; font-size: 22px; color: var(--ci-link-text); }
.rc-steps { margin: 14px 0; }
.rc-step {
  display: flex;
  align-items: flex-start;
  padding: 7px 0;
  color: var(--ci-secondary-text);
  font-size: 15px;
  line-height: 24px;
}
.rc-step em {
  flex: 0 0 20px;
  width: 20px;
  height: 20px;
  margin-right: 9px;
  border-radius: 50%;
  background: rgba(var(--primary-rgb, 0, 122, 255), 0.12);
  color: var(--ci-link-text);
  font-style: normal;
  font-size: 13px;
  font-weight: 600;
  line-height: 20px;
  text-align: center;
}
.rc-split { display: flex; margin-bottom: 12px; }
.rc-split-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 10px 12px;
  line-height: 1.5;
  min-width: 0;
  border-radius: var(--ci-radius-group);
}
.rc-split-item + .rc-split-item { margin-left: 10px; }
.rc-split-item i { font-size: 13px; margin-bottom: 3px; }
.rc-split-item b {
  font-size: 15px; }
.rc-split-item span { margin-top: 2px; font-size: 13px; line-height: 20px; opacity: 1; }
.rc-split-item.cash { background: rgba(47, 124, 246, 0.1); color: var(--ci-link-text); }
.rc-split-item.grant { background: rgba(208, 138, 23, 0.12); color: var(--wallet-warning); }

/* ---------- 窄屏 ---------- */

/* ---------- 全屏支付页内容 ---------- */
.q-ico.green { color: var(--wallet-outgoing); background: rgba(31, 157, 85, 0.12); }

.pay-form {
  margin: 0 auto;
  max-width: 600px;
  padding: 20px 24px 28px;
  box-sizing: border-box;
}
.pay-amount {
  display: flex;
  border-bottom: 1px solid var(--ci-divider);
  padding: 12px 0;
  align-items: baseline;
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
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
  font-size: 36px;
  line-height: 44px;
}
.pay-amount--packet .pay-currency,
.pay-amount--packet .pay-amount-input { color: var(--wallet-income); }
.pay-row {
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--ci-divider);
  padding: 8px 0;
  min-height: 60px;
  box-sizing: border-box;
}
.pay-row > span {
  flex: 0 0 64px;
  color: var(--ci-secondary-text);
  font-size: 15px;
  line-height: 24px;
  flex-basis: 80px;
}
.pay-row input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  text-align: right;
  min-height: 44px;
  font-size: 16px;
  line-height: 24px;
  padding: 8px;
  box-sizing: border-box;
}
.pay-hint {
  color: var(--ci-secondary-text);
  font-size: 13px;
  line-height: 20px;
  margin: 16px 0 20px;
}
.pay-primary {
  width: 100%;
  color: #fff;
  font-weight: 600;
  height: 48px;
  border-radius: var(--ci-radius-control);
  background: var(--ci-action-fill);
  font-size: 16px;
}
.pay-primary:disabled { opacity: 0.6; }
.pay-primary--packet {
  background: var(--ci-action-fill); }

.pay-result { text-align: center; padding: 32px 24px; max-width: 600px; margin: 0 auto; }
.pay-result-icon {
  width: 64px;
  height: 64px;
  margin: 0 auto 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(7, 193, 96, 0.12);
  /* 暗色主题下 #207048 几乎看不见，成功色必须跟主题变量走 */
  color: var(--ci-success-text);
  font-size: 26px;
  /* 完成的确认感：图标从 0 弹到位，比一直摆在那更有「成了」的味道 */
  animation: result-pop 0.38s cubic-bezier(0.2, 0.9, 0.3, 1.35) both;
}
@keyframes result-pop {
  from { opacity: 0; transform: scale(0.5); }
  to { opacity: 1; transform: scale(1); }
}
@media (prefers-reduced-motion: reduce) {
  .pay-result-icon { animation: none; }
}
.pay-result-amount {
  font-size: 34px;
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.pay-result-text {
  margin: 10px 0 28px;
  color: var(--ci-secondary-text);
  font-size: 15px;
  line-height: 24px;
  overflow-wrap: anywhere;
}

/* ---------- 收付款 ---------- */
.code-wrap {
  max-width: 480px;
  margin: 0 auto;
  padding: 26px 22px;
  text-align: center;
}
.code-card {
  padding: 26px 20px 22px;
  border-radius: var(--ci-radius-group);
  background: linear-gradient(150deg, #FFF9EC 0%, #FFEFD2 100%);
  border: 1px solid rgba(208, 138, 23, 0.22);
  color: #8A5A10;
}
.code-face {
  width: 66px;
  height: 66px;
  margin: 0 auto 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--ci-radius-group);
  background: rgba(208, 138, 23, 0.14);
  color: var(--wallet-warning);
  font-size: 28px;
}
.code-name {
  font-size: 15px;
  font-weight: 600;
}
.code-num {
  margin: 14px 0 8px;
  font-size: 34px;
  font-weight: 700;
  letter-spacing: 0;
  font-variant-numeric: tabular-nums;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
}
.code-tip {
  font-size: 13px;
  opacity: 0.8;
}
.code-note {
  margin: 14px 0 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--ci-secondary-text);
}

.pay-set-row {
  display: flex;
  align-items: center;
  margin-top: 14px;
  padding: 13px 16px;
  border-radius: var(--ci-radius-row);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  cursor: pointer;
}
.psr-ico {
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 10px;
  border-radius: var(--ci-radius-row);
  background: rgba(31, 157, 85, 0.12);
  color: var(--wallet-outgoing);
  font-size: 13px;
}
.psr-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.psr-title { font-size: 15px; color: var(--text-primary); }
.psr-sub { margin-top: 2px; font-size: 13px; color: var(--ci-secondary-text); }
.psr-act { font-size: 13px; color: var(--ci-secondary-text); }
.psr-act i { margin-left: 4px; font-size: 13px; }
.pin-mode-link {
  width: 100%;
  margin-top: 12px;
  min-height: 44px;
  font-size: 15px;
  line-height: 24px;
  color: var(--ci-link-text);
}

/* ---------- 跨班红包 / 收付款增强（Chrome 80：不用 gap） ---------- */
.scope-seg {
  display: flex;
  margin-left: auto;
  /* 中性灰底：以前是 rgba(255,255,255,.06)，浅色主题下整个分段控件隐形 */
  flex-wrap: wrap;
  border-radius: var(--ci-radius-control);
  padding: 3px;
  background: var(--ci-sidebar-selected);
}
.scope-seg button {
  color: var(--ci-secondary-text);
  min-height: 44px;
  border-radius: var(--ci-radius-control);
  font-size: 15px;
  padding: 8px 12px;
}
.scope-seg button.active {
  font-weight: 600;
  background: var(--card-bg);
  color: var(--text-primary);
  box-shadow: 0 1px 4px rgba(20, 28, 48, .08);
}

.quick-row {
  display: flex;
  flex-wrap: wrap;
  margin: 10px -4px 4px;
}
.quick-chip {
  padding: 5px 14px;
  background: rgba(127, 127, 127, 0.14);
  border: 1px solid transparent;
  color: var(--ci-secondary-text);
  min-height: 44px;
  font-size: 15px;
  border-radius: var(--ci-radius-control);
  margin: 0 4px 8px;
}
.quick-chip.active {
  border-color: var(--primary-color);
  background: var(--ci-sidebar-selected);
  color: var(--ci-link-text);
}

.peer-picked {
  display: flex;
  align-items: center;
  margin: 2px 0 6px;
  color: var(--ci-secondary-text);
  flex-wrap: wrap;
  font-size: 15px;
  line-height: 24px;
}
.peer-picked i { margin-right: 6px; color: var(--wallet-outgoing); }
.peer-picked b { color: var(--text-primary); font-weight: 600; }

.recent-peers {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  margin: 4px 0 8px;
}
.rp-label { margin-right: 8px; font-size: 13px; color: var(--ci-secondary-text); }
.rp-chip {
  margin: 0 6px 6px 0;
  padding: 4px 12px;
  background: rgba(127, 127, 127, 0.14);
  color: var(--ci-secondary-text);
  min-height: 44px;
  font-size: 15px;
  border-radius: var(--ci-radius-control);
}

/* 结果页的红包码 */
.result-code {
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 4px 0 20px;
  padding: 12px 14px;
  border-radius: var(--ci-radius-row);
  background: rgba(228, 87, 79, 0.08);
  border: 1px solid rgba(228, 87, 79, 0.2);
  flex-wrap: wrap;
}
.rc-label { margin-right: 10px; font-size: 13px; color: var(--ci-secondary-text); }
.rc-num {
  font-size: 24px;
  font-weight: 700;
  letter-spacing: 0;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  color: var(--wallet-income);
  overflow-wrap: anywhere;
}
.rc-copy {
  margin-left: 12px;
  padding: 5px 12px;
  background: rgba(228, 87, 79, 0.16);
  min-height: 44px;
  color: var(--ci-link-text);
  font-size: 15px;
  border-radius: var(--ci-radius-control);
}

/* 输入红包码 */
.claim-input {
  padding: 18px 0 8px;
  border-bottom: 1px solid var(--ci-divider);
  text-align: center;
}
.claim-code-input {
  width: 100%;
  border: none;
  outline: none;
  background: transparent;
  text-align: center;
  font-weight: 700;
  letter-spacing: 0;
  text-transform: uppercase;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  min-height: 52px;
  font-size: 26px;
  color: var(--text-primary);
}
.claim-preview {
  display: flex;
  align-items: center;
  margin: 8px 0 4px;
  padding: 14px;
  border-radius: var(--ci-radius-row);
  background: linear-gradient(135deg, rgba(228, 87, 79, 0.16), rgba(217, 59, 50, 0.12));
  border: 1px solid rgba(228, 87, 79, 0.24);
}
.cp-face {
  width: 40px;
  height: 40px;
  margin-right: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(228, 87, 79, 0.22);
  color: #FFE7B0;
  font-size: 16px;
}
.cp-main { flex: 1; min-width: 0; }
.cp-title { font-weight: 600; color: var(--text-primary); font-size: 16px; line-height: 24px; }
.cp-sub { margin-top: 3px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.cp-cross {
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: var(--ci-radius-row);
  background: rgba(228, 87, 79, 0.2);
  color: var(--wallet-income);
  font-size: 13px;
}

.cp-admin {
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: var(--ci-radius-row);
  background: rgba(240, 181, 76, 0.2);
  color: #F0B54C;
  font-size: 13px;
}

/* 收付款页 */
.code-stats {
  display: flex;
  margin: 16px 0 4px;
}
.cs-item {
  flex: 1;
  padding: 12px 8px;
  margin: 0 5px;
  border-radius: var(--ci-radius-row);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  text-align: center;
}
.cs-num {
  display: block;
  font-size: 20px;
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.cs-label { display: block; margin-top: 3px; font-size: 13px; color: var(--ci-secondary-text); }

.code-actions { display: flex; margin: 14px -5px 0; }
.code-btn {
  flex: 1;
  height: 44px;
  margin: 0 5px;
  border-radius: var(--ci-radius-control);
  background: transparent;
  border: 1px solid var(--ci-divider);
  color: var(--text-primary);
  font-size: 14px;
}
.code-btn i { margin-right: 6px; color: var(--ci-secondary-text); }
.code-btn.primary { background: #07C160; color: #fff; border-color: transparent; }
.code-btn.primary i { color: #fff; }

.code-recent { margin-top: 18px; text-align: left; }
.cr-head { margin-bottom: 6px; font-size: 13px; color: var(--ci-secondary-text); }
.cr-row {
  display: flex;
  align-items: center;
  padding: 8px 0;
  border-bottom: 1px solid var(--ci-divider);
}
.cr-main {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  color: var(--ci-secondary-text);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.cr-time { margin: 0 10px; font-size: 13px; color: var(--ci-secondary-text); }
.cr-amt { font-size: 13px; font-weight: 600; color: var(--wallet-income); }

/* ---------- 选人 / 红包玩法 ---------- */
.people-list {
  overflow-y: auto;
  border: 1px solid var(--ci-divider);
  margin: 8px 0 4px;
  max-height: 240px;
  border-radius: var(--ci-radius-group);
}
.people-item {
  display: flex;
  align-items: center;
  width: 100%;
  border-bottom: 1px solid var(--ci-divider);
  text-align: left;
  min-height: 56px;
  padding: 10px 12px;
}
.people-item:last-child { border-bottom: none; }
.people-item:active { background: rgba(127, 127, 127, 0.1); }
.pi-name {
  color: var(--text-primary);
  margin-right: 8px;
  font-size: 16px;
  line-height: 24px;
  overflow-wrap: anywhere;
  white-space: normal;
}
.pi-id {
  flex: 1;
  color: var(--ci-secondary-text);
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 13px;
}
.pi-check { font-size: 13px; visibility: hidden; color: var(--ci-link-text); }
.people-item.picked {
  background: var(--ci-sidebar-selected); }
.people-item.picked .pi-check { visibility: visible; }
.people-item.picked .pi-name {
  color: var(--ci-link-text); }
.people-empty {
  padding: 16px 12px;
  font-size: 13px;
  color: var(--ci-secondary-text);
  text-align: center;
}
.pp-id {
  margin: 0 8px;
  font-size: 13px;
  color: var(--ci-secondary-text);
  font-family: 'SF Mono', Menlo, Consolas, monospace;
}
.pp-change {
  margin-left: auto;
  padding: 4px 10px;
  border-radius: var(--ci-radius-row);
  background: rgba(127, 127, 127, 0.14);
  min-height: 44px;
  font-size: 15px;
  color: var(--ci-link-text);
}
.pkt-pick {
  border: 1px solid var(--ci-divider);
  border-radius: var(--ci-radius-row);
  padding: 10px 12px;
  margin-bottom: 10px;
}
.pp-head { margin-bottom: 4px; font-size: 13px; color: var(--ci-secondary-text); }
.pkt-face.phrase { background: rgba(240, 173, 78, 0.16); color: #E0A23C; }
.pkt-face.designated { background: rgba(31, 157, 85, 0.16); color: var(--wallet-outgoing); }
.pkt-me-tag {
  font-style: normal;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: var(--ci-radius-row);
  background: rgba(7, 193, 96, 0.16);
  color: var(--wallet-outgoing);
  font-size: 13px;
}
.q-badge.warn { background: #E4574F; color: #fff; }
.claim-input--phrase .claim-code-input { letter-spacing: 0; font-size: 24px; }

/* ============ 小铺 ============ */
.shop-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 10px;
  font-size: 13px;
  font-weight: 600;
}
.shop-head > :not(:last-child) {
  margin-right: 10px;
}
.shop-note {
  font-size: 13px;
  font-weight: 400;
  color: var(--ci-secondary-text);
  text-align: right;
}
.shop-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  grid-gap: 10px;
}
.shop-card {
  position: relative;
  padding: 12px 14px 14px;
  border-radius: var(--ci-radius-row);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  display: flex;
  flex-direction: column;
}
.shop-card > :not(:last-child) {
  margin-bottom: 4px;
}
.sc-kind {
  align-self: flex-start;
  padding: 1px 7px;
  border-radius: var(--ci-radius-row);
  font-size: 13px;
  color: var(--ci-secondary-text);
  background: rgba(120, 140, 170, 0.14);
}
.sc-name { font-size: 13px; font-weight: 600; line-height: 1.35; }
.sc-price { font-size: 13px; color: var(--ci-secondary-text); }
.sc-price b { font-size: 16px; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.sc-buy {
  margin-top: 8px;
  padding: 6px 0;
  border: 0;
  border-radius: var(--ci-radius-row);
  font-size: 13px;
  font-weight: 600;
  color: #fff;
  background: var(--primary-color, #0A84FF);
}
.sc-buy:active { opacity: .8; }

.shop-quote {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: var(--ci-radius-row);
  background: var(--card-bg);
  border: 1px solid var(--primary-color, #0A84FF);
}
.sq-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.sq-x { color: var(--ci-secondary-text); padding: 0 4px; }
.sq-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 3px 0;
  font-size: 13px;
  color: var(--ci-secondary-text);
}
.sq-row b { color: var(--text-primary); font-variant-numeric: tabular-nums; }
.sq-row b.ok { color: var(--wallet-outgoing); }
.sq-row b.no { color: var(--wallet-income); }
.sq-tip { margin: 8px 0 0; font-size: 13px; line-height: 1.6; color: var(--ci-secondary-text); }
.sq-tip.no { color: var(--wallet-income); }
.sq-actions { display: flex; margin-top: 12px; }
.sq-actions > :not(:last-child) {
  margin-right: 10px;
}
.sq-cancel, .sq-ok {
  flex: 1;
  padding: 9px 0;
  border-radius: var(--ci-radius-row);
  font-size: 13px;
  font-weight: 600;
  border: 1px solid var(--ci-divider);
  background: transparent;
  color: var(--ci-secondary-text);
}
.sq-ok {
  border: 0;
  color: #fff;
  background: var(--primary-color, #0A84FF);
}
.sq-ok[disabled] { opacity: .6; }

.shop-sec {
  margin: 18px 0 8px;
  font-size: 13px;
  font-weight: 600;
}
.order-list {
  border-radius: var(--ci-radius-row);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  overflow: hidden;
}
.order-row {
  display: flex;
  align-items: center;
  padding: 10px 14px;
}
.order-row > :not(:last-child) {
  margin-right: 10px;
}
.order-row + .order-row { border-top: 1px solid var(--ci-divider); }
.or-main { flex: 1; min-width: 0; }
.or-name {
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.or-sub { margin-top: 2px; font-size: 13px; color: var(--ci-secondary-text); }
.or-right { text-align: right; }
.or-amt { font-size: 13px; font-variant-numeric: tabular-nums; }
.or-act {
  margin-top: 4px;
  padding: 3px 9px;
  border-radius: var(--ci-radius-row);
  font-size: 13px;
  color: var(--ci-link-text);
  border: 1px solid currentColor;
  background: transparent;
}

/* 投资进出：与余额卡同色系，弱化卡片避免盖过主余额 */
.inv-head { display: flex; align-items: center; margin-bottom: 14px; }
.inv-head > :not(:last-child) {
  margin-right: 12px;
}
.inv-ico {
  flex: 0 0 38px; height: 38px; display: flex; align-items: center; justify-content: center;
  border-radius: var(--ci-radius-row); font-size: 17px;
  color: var(--ci-link-text);
  background: rgba(10, 132, 255, 0.10);
}
.inv-title { font-size: 15px; font-weight: 600; }
.inv-sub { margin-top: 3px; font-size: 13px; line-height: 20px; opacity: 1; color: var(--ci-secondary-text); }
.inv-grid { display: flex; flex-wrap: wrap; margin-bottom: 14px; }
.inv-grid > :not(:last-child) {
  margin-right: 10px;
}
.inv-cell {
  flex: 1 1 150px; display: flex; flex-direction: column;
  padding: 12px 14px;
  border-radius: var(--ci-radius-group);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
}
.inv-cell > :not(:last-child) {
  margin-bottom: 5px;
}
.inv-cell > span { font-size: 13px; opacity: 1; color: var(--ci-secondary-text); }
.inv-cell > b { font-size: 20px; font-variant-numeric: tabular-nums; }
.inv-cell > em { font-style: normal; font-size: 13px; line-height: 20px; opacity: 1; color: var(--ci-secondary-text); }
.inv-form { display: flex; flex-wrap: wrap; }
.inv-form > :not(:last-child) {
  margin-right: 8px;
}
.inv-input {
  flex: 1 1 120px; min-width: 0; padding: 9px 12px;
  border: 1px solid rgba(120, 140, 170, 0.35);
  background: rgba(120, 140, 170, 0.06);
  color: inherit; font-variant-numeric: tabular-nums; min-height: 44px; font-size: 16px; border-radius: var(--ci-radius-row); box-sizing: border-box;
}
.inv-go {
  padding: 9px 14px; cursor: pointer;
  border: 1px solid rgba(120, 140, 170, 0.35); background: transparent; color: inherit; min-height: 44px; font-size: 15px; border-radius: var(--ci-radius-control);
}
.inv-go.primary {
  border-color: var(--primary-color, #0A84FF);
  color: var(--ci-link-text);
  background: rgba(10, 132, 255, 0.08);
}
.inv-go:disabled { opacity: 0.5; cursor: not-allowed; }
.inv-err { margin: 10px 0 0; font-size: 13px; color: var(--wallet-income); }
.inv-tip { margin: 12px 0 0; font-size: 13px; line-height: 20px; opacity: 1; color: var(--ci-secondary-text); }
.credit-moved {
  display: flex; align-items: center; margin-top: 12px; padding: 11px 12px;
  cursor: pointer;
  min-height: 64px;
  border-radius: var(--ci-radius-group);
  border: 1px solid var(--ci-divider);
  background: var(--card-bg);
}
.credit-moved > i { flex: 0 0 auto; margin-right: 10px; font-size: 18px; color: var(--ci-link-text); }
.cm-main { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.cm-main b {
  font-size: 16px;
  line-height: 24px; }
.cm-main em { margin-top: 3px; font-style: normal; font-size: 13px; line-height: 20px; opacity: 1; color: var(--ci-secondary-text); }
.cm-go { flex: 0 0 auto; margin-left: 8px; font-weight: 600; font-size: 15px; color: var(--ci-link-text); }

/* ============ 集市指路牌（小铺已搬去社区） ============ */
.shop-moved {
  margin: 12px 0; text-align: center;
  padding: 24px 20px;
  border-radius: var(--ci-radius-group);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  color: var(--text-primary);
}
.sm-lamps span { font-size: 24px; margin: 0 14px; }
.shop-moved h3 { margin: 10px 0 8px; font-size: 24px; line-height: 32px; letter-spacing: 0; }
.sm-desc { margin: 0 0 18px; font-size: 15px; line-height: 24px; color: var(--ci-secondary-text); opacity: 1; }
.sm-go {
  padding: 10px 26px; border-radius: var(--ci-radius-panel); cursor: pointer; font-weight: 600; min-height: 44px; background: var(--ci-action-fill); color: #fff; border: 0; font-size: 15px;
}
.sm-note { margin: 18px 0 0; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); opacity: 1; }

/* ============ 转账资产池（选择器已统一上支付页 PayPinPad） ============ */

/* ============ 我的小铺（C2C 市集） ============ */
.shop-sec em {
  margin-left: 8px;
  font-style: normal;
  font-size: 13px;
  opacity: 0.6;
}
.sc-seller {
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: var(--ci-radius-row);
  font-style: normal;
  font-size: 13px;
  background: rgba(90, 200, 250, 0.16);
  color: #5AC8FA;
}
.sc-seller.official {
  background: rgba(208, 138, 23, 0.16);
  color: var(--wallet-warning);
}
.shop-sell-form { display: flex; flex-wrap: wrap; margin-bottom: 10px; }
.shop-sell-form .inv-input { flex: 1 1 140px; min-width: 120px; margin: 0 8px 8px 0; }
.shop-sell-form .inv-input.sm { flex: 0 0 110px; width: 110px; }
.shop-sell-form .inv-go { margin-bottom: 8px; }
.my-goods { display: flex; flex-wrap: wrap; margin-bottom: 8px; }
.my-goods-chip {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  margin: 0 8px 8px 0;
  border-radius: var(--ci-radius-control);
  border: 1px solid var(--ci-divider);
  font-size: 13px;
}
.my-goods-chip em { margin-left: 6px; font-style: normal; opacity: 0.55; }
.my-goods-chip i { margin-left: 8px; cursor: pointer; opacity: 0.66; }
.hint.mini { font-size: 13px; margin: 0 0 10px; }
.or-act.warn {
  background: rgba(255, 159, 10, 0.16);
  color: #FFB340;
}
/* 资产展示与支付操作共用系统字号与触控尺寸，不改变账本口径。 */
.wallet-page button { min-width: 44px; min-height: 44px; font-family: inherit; cursor: pointer; box-sizing: border-box; transition: transform .18s ease, opacity .18s ease; }
.wallet-page button:disabled { opacity: .55; cursor: default; }
.wallet-page button:focus, .wallet-page [tabindex='0']:focus, .wallet-page input:focus { outline: 2px solid var(--primary-color); outline-offset: -2px; }
.wallet-page input { font-family: inherit; }
.wallet-page input::placeholder { color: var(--ci-secondary-text); opacity: 1; }
.wallet-overview > .quick-row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-gap: 4px; margin: 14px 0; padding: 4px; border-radius: var(--ci-radius-group); background: var(--card-bg); }
.bal-foot > * { margin-top: 4px; margin-bottom: 4px; }
.bal-week { margin-left: 12px; }
.bal-withdraw > span:first-child { margin-right: 12px; }
.lr-main { min-width: 0; }
.lr-right { margin-left: 12px; flex-shrink: 0; }
.lr-amount, .lr-bal { white-space: nowrap; }
.pkt-send, .pkt-code-btn { margin-bottom: 8px; }
.pay-secondary { display: block; width: 100%; min-height: 48px; margin: 12px 0; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control); background: var(--card-bg); color: var(--ci-link-text); font-size: 16px; }
.scope-seg { min-width: 0; }
.inv-grid { margin-right: -10px; }
.inv-grid > :not(:last-child) { margin-right: 10px; }
.inv-cell { margin-bottom: 10px; min-width: 0; }
.inv-form > * { margin-bottom: 8px; }
.sm-lamps { color: var(--ci-link-text); font-size: 28px; line-height: 36px; }
[data-theme='dark'] .wallet-page { --wallet-income: #ff9b91; --wallet-outgoing: #81d6aa; --wallet-warning: #f2c779; }
@media (min-width: 760px) {
  .wallet-inner { display: grid; grid-template-columns: minmax(280px, .9fr) minmax(0, 1.6fr); grid-gap: 28px; max-width: 1240px; padding: 12px 24px 32px; align-items: start; }
  .wallet-overview { position: sticky; top: 12px; }
  .bal-card { padding: 20px 20px 16px; }
  .bal-head { min-height: 24px; }
  .bal-seal { width: 26px; height: 26px; font-size: 14px; }
  .bal-amount { margin-top: 8px; font-size: 38px; line-height: 46px; letter-spacing: -1.2px; }
  .bal-cny { margin-bottom: 0; }
  .bp-row { margin-top: 14px; }
  .bp-item { padding: 0; border: none; border-radius: 0; background: transparent; box-shadow: none; }
  .bp-item + .bp-item { padding-left: 16px; border-left: 1px solid var(--ci-divider); }
  .bp-num { font-size: 21px; line-height: 28px; }
  .bal-withdraw { margin-top: 14px; font-size: 13px; }
  .bw-link { font-size: 13px; }
  .bal-foot { margin-top: 8px; }
}
.wallet-overview, .wallet-workspace { min-width: 0; }
.wallet-workspace > .seg { margin-top: 0; margin-bottom: 20px; }
.wallet-workspace .ledger-list { border-color: transparent; box-shadow: none; }
.wallet-overview .quick { height: 72px; background: transparent; border: none; border-radius: var(--ci-radius-row); }
.wallet-overview .quick:hover { background: var(--ci-sidebar-selected); }
.wallet-overview .q-ico { width: 28px; height: 28px; margin-bottom: 6px; background: transparent; font-size: 21px; }
.wallet-overview .q-txt { font-size: 13px; }
.wallet-overview .pay-set-row { width: 100%; margin-top: 0; text-align: left; }
.wallet-workspace .sources { margin-top: 28px; border: none; background: transparent; box-shadow: none; }
.wallet-workspace .bal-week { margin: 0 0 16px; }
@media (max-width: 620px) {
  .wallet-inner { padding: 12px 12px 24px; }
  .bal-card { padding: 16px; }
  .bal-amount { font-size: 36px; line-height: 44px; }
  .bp-item { padding: 12px; }
  .bp-num { font-size: 20px; }
  .bp-item + .bp-item { margin-left: 8px; }
  .wallet-overview > .quick-row { grid-gap: 4px; }
  .q-txt { font-size: 15px; }
  .bal-week { font-size: 13px; margin: 8px 0 0; width: 100%; }
  .filter-sum { flex-basis: 100%; margin-left: 0; }
  .seg { border-radius: var(--ci-radius-group); }
  .seg-btn { flex: 0 0 auto; }
  .pay-form { padding: 16px; }
  .pay-row > span { flex-basis: 64px; margin-right: 8px; }
  .pay-row input { padding: 8px 4px; }
  .pay-row .scope-seg { flex: 1; }
  .scope-seg button { flex: 1; padding: 8px 10px; }
  .pay-row > .scope-seg { margin-left: 0; }
  .ledger-row { padding: 14px 12px; }
  .lr-ico { width: 32px; height: 32px; margin-right: 10px; }
  .lr-amount { font-size: 16px; }
  .dress-sec-sub { margin: 4px 0 0; flex-basis: 100%; }
  .dress-card { padding: 12px; }
  .pkt-code-row { padding: 12px; }
  .pcr-main { flex-basis: calc(100% - 112px); }
  .rc-split { flex-direction: column; }
  .rc-split-item + .rc-split-item { margin: 10px 0 0; }
  .credit-moved { flex-wrap: wrap; }
  .cm-go { margin: 8px 0 0 auto; }
  .people-item { flex-wrap: wrap; }
  .pi-name { min-width: 80px; }
  .pi-id { overflow-wrap: anywhere; }
}
@media (max-height: 450px) {
  .wallet-inner { padding-top: 8px; }
  .wallet-overview { position: static; }
  .pay-form { padding-top: 12px; }
  .pay-amount { padding-top: 4px; padding-bottom: 8px; }
  .people-list { max-height: 150px; }
  .pay-result { padding-top: 20px; }
}
@media (prefers-reduced-motion: reduce) {
  .wallet-page *, .wallet-page *::before, .wallet-page *::after { animation: none; transition: none; scroll-behavior: auto; }
}

/* 资产画面到顶，仅卡片标题局部避让左侧返回。 */
.wallet-inner { padding-top: 0; }
.bal-head { min-height: 44px; padding-left: 52px; box-sizing: border-box; }
@media (min-width: 801px) { .wallet-workspace > .seg { margin-right: 56px; } }
@media (max-width: 800px) { .bal-head { padding-right: 52px; } }

/* ---------- 转账（待收款）· 2026-11-27 ---------- */
.seg-btn .seg-dot {
  position: absolute;
  top: 9px;
  right: 8px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #E4574F;
}

.tr-hero {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  padding: 20px;
  margin-bottom: 20px;
  border-radius: var(--ci-radius-group);
  border: 1px solid rgba(47, 124, 246, .18);
  background: linear-gradient(135deg, rgba(47, 124, 246, .14) 0%, rgba(47, 124, 246, .03) 62%, transparent 100%);
}
.tr-hero-glow {
  position: absolute;
  right: -40px;
  top: -60px;
  width: 180px;
  height: 180px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(47, 124, 246, .18), transparent 68%);
  pointer-events: none;
}
.tr-hero-main { flex: 1; min-width: 200px; display: flex; flex-direction: column; }
.tr-hero-kicker { font-size: 13px; color: var(--ci-secondary-text); }
.tr-hero-num {
  margin-top: 4px;
  font-size: 34px;
  line-height: 40px;
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.tr-hero-num em { margin-left: 6px; font-style: normal; font-size: 14px; font-weight: 500; color: var(--ci-secondary-text); }
.tr-hero-sub { margin-top: 4px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.tr-hero-btn {
  flex: 0 0 auto;
  margin-left: 12px;
  height: 44px;
  padding: 0 18px;
  border-radius: var(--ci-radius-control);
  background: var(--ci-action-fill);
  color: #fff;
  font-size: 15px;
  font-weight: 600;
}
.tr-hero-btn i { margin-right: 6px; }

.tr-group { margin-top: 18px; }
.tr-group-title {
  display: flex;
  align-items: center;
  margin: 0 0 8px;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}
.tr-group-title em {
  margin-left: 6px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  font-style: normal;
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
  color: var(--wallet-income);
  background: rgba(185, 52, 43, .1);
}
.tr-card {
  display: flex;
  align-items: center;
  padding: 14px;
  margin-bottom: 8px;
  border-radius: var(--ci-radius-group);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
}
.tr-card--in { border-color: rgba(185, 52, 43, .16); background: linear-gradient(180deg, rgba(185, 52, 43, .04), transparent 70%), var(--card-bg); }
.tr-ava {
  flex: 0 0 40px;
  width: 40px;
  height: 40px;
  margin-right: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font-size: 16px;
  font-weight: 600;
  color: var(--ci-link-text);
  background: var(--ci-sidebar-selected);
}
.tr-ava.out { color: var(--ci-secondary-text); background: rgba(127, 127, 127, .12); }
.tr-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.tr-name { font-size: 15px; line-height: 22px; color: var(--text-primary); }
.tr-name em { font-style: normal; font-size: 12px; color: var(--ci-secondary-text); }
.tr-note { margin-top: 2px; font-size: 13px; line-height: 19px; color: var(--ci-secondary-text); overflow-wrap: anywhere; }
.tr-right { flex: 0 0 auto; display: flex; flex-direction: column; align-items: flex-end; margin-left: 10px; }
.tr-amt { font-size: 17px; font-weight: 700; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.tr-amt.in { color: var(--wallet-income); }
.tr-amt.is-pending { color: var(--ci-secondary-text); }
.tr-claim {
  margin-top: 5px;
  height: 32px;
  padding: 0 14px;
  border-radius: var(--ci-radius-row);
  background: #E4574F;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
}
.tr-cancel {
  margin-top: 5px;
  height: 32px;
  padding: 0 12px;
  border-radius: var(--ci-radius-row);
  border: 1px solid var(--ci-divider);
  color: var(--ci-secondary-text);
  font-size: 13px;
}
.tr-state {
  margin-left: 6px;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  font-size: 12px;
  color: var(--ci-warning-text);
  background: rgba(208, 138, 23, .15);
}
.tr-state.claimed { color: var(--ci-success-text); background: rgba(32, 112, 72, .12); }
.tr-state.returned, .tr-state.cancelled { color: var(--ci-secondary-text); background: rgba(127, 127, 127, .12); }
.tr-tip { margin: 18px 0 0; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }

/* 转账表单：金额先立起来，人和说明分块，最后给小票 */
.pay-form--tr { padding-top: 16px; padding-bottom: 96px; }
/* 表单比一屏长时，主按钮固定在底部：选完人不用再翻到底找「下一步」。
   用 fixed 而不是 sticky —— sticky 不会把「本来就在视口下方」的元素拉上来。 */
.tr-submit {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 96;
  display: flex;
  justify-content: center;
  padding: 10px 24px 12px;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, var(--bg-color) 30%, var(--bg-color) 100%);
}
.tr-submit .pay-primary {
  width: 100%;
  max-width: 552px;
  box-shadow: 0 8px 22px rgba(0, 0, 0, .2);
}
.pay-hero {
  padding: 14px 16px 6px;
  margin-bottom: 6px;
  border-radius: var(--ci-radius-group);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
}
.pay-hero-head { display: flex; align-items: baseline; justify-content: space-between; }
.pay-hero-label { font-size: 13px; color: var(--ci-secondary-text); }
.pay-hero-note { font-size: 12px; color: var(--ci-secondary-text); }
.pay-hero .pay-amount { border-bottom: none; padding: 6px 0 0; }
.pay-hero .pay-amount-input { font-size: 38px; line-height: 46px; }
.pay-hero .quick-row { margin: 6px -4px 8px; }

.pay-block { margin-top: 18px; }
.pay-block-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  margin-bottom: 4px;
}
.pay-block-head span { font-size: 13px; color: var(--ci-secondary-text); }
.pay-block-head em { font-style: normal; font-size: 12px; color: var(--ci-tertiary-text, var(--ci-secondary-text)); opacity: .85; }

.peer-picked--card {
  padding: 12px 14px;
  margin: 0;
  border-radius: var(--ci-radius-group);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
}
.pp-ava {
  flex: 0 0 40px;
  width: 40px;
  height: 40px;
  margin-right: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font-size: 16px;
  font-weight: 600;
  color: #fff;
  background: linear-gradient(150deg, #4A90F7, #2F6BE0);
}
.pp-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.pp-main b { font-size: 16px; line-height: 22px; }
.pp-main .pp-id { margin-top: 1px; font-style: normal; font-size: 12px; color: var(--ci-secondary-text); }
.pp-change {
  margin-left: 8px;
  padding: 6px 10px;
  border-radius: var(--ci-radius-row);
  font-size: 13px;
  color: var(--ci-link-text);
  background: var(--ci-sidebar-selected);
}

.memo-input {
  width: 100%;
  min-height: 46px;
  padding: 9px 12px;
  box-sizing: border-box;
  border-radius: var(--ci-radius-row);
  border: 1px solid var(--ci-divider);
  background: var(--card-bg);
  color: var(--text-primary);
  font-size: 15px;
  outline: none;
}
.memo-input::placeholder { color: var(--ci-secondary-text); }
.memo-chips { display: flex; flex-wrap: wrap; margin: 8px -4px 0; }
.memo-chip {
  height: 34px;
  margin: 0 4px 6px;
  padding: 0 12px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--ci-divider);
  background: transparent;
  color: var(--ci-secondary-text);
  font-size: 13px;
}
.memo-chip.active { border-color: var(--ci-link-text); color: var(--ci-link-text); background: var(--ci-sidebar-selected); }

.tr-preview {
  display: flex;
  align-items: center;
  margin: 18px 0 0;
  padding: 12px 14px;
  border-radius: var(--ci-radius-group);
  border: 1px dashed rgba(47, 124, 246, .32);
  background: rgba(47, 124, 246, .06);
}
.trp-ava {
  flex: 0 0 36px;
  width: 36px;
  height: 36px;
  margin-right: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font-size: 15px;
  font-weight: 600;
  color: var(--ci-link-text);
  background: var(--card-bg);
}
.trp-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.trp-main b { font-size: 15px; color: var(--text-primary); }
.trp-main em { margin-top: 1px; font-style: normal; font-size: 12px; color: var(--ci-secondary-text); overflow-wrap: anywhere; }
.trp-amt { font-size: 22px; font-weight: 700; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.trp-amt em { margin-left: 3px; font-style: normal; font-size: 12px; font-weight: 500; color: var(--ci-secondary-text); }

.people-item .pi-ava {
  flex: 0 0 32px;
  width: 32px;
  height: 32px;
  margin-right: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font-size: 14px;
  font-weight: 600;
  color: var(--ci-secondary-text);
  background: rgba(127, 127, 127, .12);
}

/* 收款确认页 */
.claim-tr { max-width: 460px; margin: 0 auto; padding: 30px 24px 32px; text-align: center; }
.ctr-ava {
  width: 66px;
  height: 66px;
  margin: 0 auto 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font-size: 26px;
  font-weight: 600;
  color: #fff;
  background: linear-gradient(150deg, #4A90F7, #2F6BE0);
  box-shadow: 0 8px 20px rgba(47, 107, 224, .28);
}
.ctr-title { font-size: 15px; color: var(--ci-secondary-text); }
.ctr-amount {
  margin-top: 8px;
  font-size: 42px;
  line-height: 48px;
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.ctr-amount em { margin-left: 6px; font-style: normal; font-size: 14px; font-weight: 500; color: var(--ci-secondary-text); }
.ctr-memo {
  margin: 12px auto 0;
  padding: 8px 14px;
  max-width: 100%;
  box-sizing: border-box;
  display: inline-block;
  border-radius: var(--ci-radius-row);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
  color: var(--text-primary);
  font-size: 14px;
  overflow-wrap: anywhere;
}
.ctr-meta { margin-top: 10px; font-size: 12px; color: var(--ci-secondary-text); }
.ctr-hint { margin: 18px 0 22px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.ctr-err { margin: -6px 0 14px; font-size: 13px; color: var(--ci-danger-text); }

/* 红包预览封 */
.pk-preview {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  padding: 18px 18px 18px 88px;
  min-height: 108px;
  box-sizing: border-box;
  margin-bottom: 16px;
  border-radius: var(--ci-radius-group);
  background: linear-gradient(150deg, #C4382E 0%, #A8231B 58%, #8C1A14 100%);
  color: #FFF1D2;
  box-shadow: 0 8px 20px rgba(140, 26, 20, .22);
}
.pkp-flap {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 52%;
  background: rgba(0, 0, 0, .12);
  clip-path: polygon(0 0, 100% 0, 50% 100%);
  pointer-events: none;
}
.pkp-seal {
  position: absolute;
  left: 22px;
  top: 50%;
  width: 46px;
  height: 46px;
  margin-top: -23px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font-size: 19px;
  font-weight: 700;
  color: #6B3508;
  background: radial-gradient(circle at 34% 28%, #FFF2C8 0%, #FFD876 40%, #F0B23E 72%, #D0961F 100%);
  box-shadow: inset 0 0 0 1.5px rgba(166, 106, 14, .4), 0 3px 8px rgba(0, 0, 0, .22);
}
.pkp-main { position: relative; flex: 1; min-width: 0; }
.pkp-note { font-size: 15px; line-height: 22px; color: rgba(255, 241, 210, .9); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pkp-amt { margin-top: 2px; font-size: 30px; line-height: 38px; font-weight: 700; font-variant-numeric: tabular-nums; }
.pkp-amt em { margin-left: 5px; font-style: normal; font-size: 12px; font-weight: 500; color: rgba(255, 241, 210, .72); }
.pkp-sub { margin-top: 2px; font-size: 12px; color: rgba(255, 241, 210, .72); }

@media (max-width: 620px) {
  .tr-hero { padding: 16px; }
  .tr-hero-num { font-size: 30px; }
  .tr-hero-btn { margin: 12px 0 0; width: 100%; }
  .tr-hero-main { flex-basis: 100%; }
  .pay-hero .pay-amount-input { font-size: 32px; }
  .pkp-amt { font-size: 26px; }
  .tr-submit { padding-left: 16px; padding-right: 16px; }
}

</style>
