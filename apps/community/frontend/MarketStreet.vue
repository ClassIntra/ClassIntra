<template>
  <div class="market-street">
    <!-- 商品是首屏主角；摆摊、订单和刷新只占一行工具区。 -->
    <header class="ms-gate">
      <div class="ms-gate-inner">
        <h2 class="ms-title">在售好物</h2>
        <p v-if="!loading && !loadError" class="ms-subtitle">{{ official.length + peerStalls.length }} 件在售 · {{ peerStalls.length }} 件来自同学摊位</p>
      </div>
      <div class="ms-tools">
        <button class="ms-text-btn" type="button" @click="$refs.orders && $refs.orders.scrollIntoView({ block: 'start' })">我的订单</button>
        <button class="ms-btn primary" type="button" @click="focusStand"><i class="fa-solid fa-plus" aria-hidden="true"></i> 摆摊</button>
        <button class="ms-refresh" type="button" @click="load" :disabled="loading" aria-label="刷新集市" title="刷新集市"><i class="fa-solid fa-rotate-right"></i></button>
      </div>
    </header>

    <!-- 错误态：拉不到 ≠ 没有 -->
    <div v-if="loadError" class="ms-state error" role="alert">
      <div class="ms-state-icon">🌧</div>
      <div class="ms-state-title">集市没开成门</div>
      <div class="ms-state-sub">{{ loadError }}</div>
      <button class="ms-btn primary" type="button" @click="load">再敲一次门</button>
    </div>
    <div v-else-if="loading" class="ms-state" role="status" aria-busy="true">
      <div class="ms-state-icon">🎐</div>
      <div class="ms-state-title">正在开市…</div>
    </div>

    <div v-else class="ms-body">
      <!-- ══════════ 官铺 ══════════ -->
      <section class="ms-block">
        <div class="ms-head">
          <div class="ms-head-txt">
            <h3>官方兑换</h3>
            <p>班管上架，使用充值学元兑换</p>
          </div>
          <span class="ms-count">{{ official.length }}</span>
        </div>
        <div v-if="!official.length" class="ms-none">
          <span class="ms-none-mark">今日无货</span>
          <span class="ms-none-tip">官铺由班管上架，通常在有活动或兑换品时开张</span>
        </div>
        <div v-else class="ms-grid">
          <button
            v-for="g in official" :key="'o' + g.id"
            class="ms-stall official" type="button" @click="openBuy(g)"
          >
            <span v-if="g.cover" class="ms-cover">{{ g.cover }}</span>
            <span v-else class="ms-cover ms-cover-placeholder"><i class="fa-solid fa-store" aria-hidden="true"></i></span>
            <span class="ms-stall-body">
              <span class="ms-stall-name">{{ g.name }}</span>
              <span v-if="g.description" class="ms-desc">{{ g.description }}</span>
              <span class="ms-stall-meta">
                <span class="ms-tag">{{ kindLabel(g.kind) }}</span>
                <span class="ms-stock">{{ stockLabel(g) }}</span>
              </span>
            </span>
            <span class="ms-price-tag"><b>{{ money(g.price_cent) }}</b><i>学元</i></span>
          </button>
        </div>
      </section>

      <!-- ══════════ 同学摊位 ══════════ -->
      <section class="ms-block">
        <div class="ms-head">
          <div class="ms-head-txt">
            <h3>同学摊位</h3>
            <p>发现同学的手作、闲置与服务</p>
          </div>
          <span class="ms-count">{{ peerStalls.length }}</span>
        </div>
        <button v-if="!peerStalls.length" class="ms-vacant" type="button" @click="focusStand">
          <span class="ms-vacant-mark"><i class="fa-solid fa-store" aria-hidden="true"></i> 摊位开放中</span>
          <span class="ms-vacant-tip">这条街还空着<br>你来开第一摊</span>
          <span class="ms-vacant-cta">去摆摊 ↓</span>
        </button>
        <div v-else class="ms-grid">
          <button
            v-for="g in peerStalls" :key="'p' + g.id"
            class="ms-stall peer" type="button" @click="openBuy(g)"
          >
            <span v-if="g.cover" class="ms-cover">{{ g.cover }}</span>
            <span v-else class="ms-cover ms-cover-placeholder"><i class="fa-solid fa-store" aria-hidden="true"></i></span>
            <span class="ms-stall-body">
              <span class="ms-stall-name">{{ g.name }}</span>
              <span v-if="g.description" class="ms-desc">{{ g.description }}</span>
              <span class="ms-stall-meta">
                <span class="ms-tag">{{ kindLabel(g.kind) }}</span>
                <span class="ms-stock">{{ stockLabel(g) }}</span>
                <span class="ms-seller">
                  <i class="ms-dot" :style="{ background: avatarBg(stallName(g)) }">{{ firstChar(stallName(g)) }}</i>
                  {{ stallName(g) }}
                </span>
              </span>
            </span>
            <span class="ms-price-tag"><b>{{ money(g.price_cent) }}</b><i>学元</i></span>
          </button>
        </div>
      </section>

      <!-- ══════════ 我的摊位 ══════════ -->
      <section class="ms-block ms-management-block">
        <div class="ms-head">
          <div class="ms-head-txt">
            <h3>我的摊位</h3>
            <p>发布商品，管理在售和交付</p>
          </div>
        </div>

        <div class="ms-stand" ref="stand">
          <label class="ms-input-label" for="community-goods-name">商品名称</label>
          <input
            v-model.trim="form.name" id="community-goods-name" class="ms-name-input" type="text"
            maxlength="20" placeholder="摊上卖什么？例如：手绘贴纸" aria-label="商品名称"
            @keyup.enter="createSale"
          />
          <label class="ms-input-label" for="community-goods-description">商品说明 <span>可选</span></label>
          <input
            v-model.trim="form.description" id="community-goods-description" class="ms-name-input ms-desc-input" type="text"
            maxlength="80" placeholder="一句话说明：颜色、尺寸、取货方式（可选）" aria-label="商品说明（可选）"
          />
          <div class="ms-stand-row">
            <label class="ms-field cover">
              <input v-model.trim="form.cover" type="text" maxlength="2" placeholder="封面表情" aria-label="封面表情（可选）" />
            </label>
            <label class="ms-field stock">
              <input v-model="form.stock" type="number" min="0" step="1" placeholder="库存（空=不限量）" aria-label="库存，留空不限量" />
              <em>件</em>
            </label>
          </div>
          <div class="ms-stand-row">
            <label class="ms-field price">
              <i>售价</i>
              <input v-model="form.price" type="number" inputmode="decimal" min="0" step="0.01" placeholder="售价" aria-label="售价（学元）" />
              <em>学元</em>
            </label>
            <label class="ms-field select">
              <select v-model="form.kind" aria-label="商品类型">
                <option value="digital">数字商品</option>
                <option value="physical">实物</option>
                <option value="service">服务</option>
              </select>
            </label>
            <button
              class="ms-btn primary grow-btn" type="button"
              :disabled="form.busy || !form.name || !(Number(form.price) > 0)"
              @click="createSale"
            >{{ form.busy ? '摆摊中…' : '开张摆上' }}</button>
          </div>
          <p class="ms-stand-tip">可设库存（留空=不限量）；同学付款后钱先托管，交付/确认收货后才进你钱包。</p>
        </div>

        <div v-if="myGoods.length" class="ms-paper">
          <div class="ms-paper-head">我摆着的<em>{{ myGoods.length }}</em></div>
          <div v-for="g in myGoods" :key="'m' + g.id" class="ms-line ms-goods-line">
            <span class="ms-line-name">{{ g.name }}</span>
            <span class="ms-line-price">{{ money(g.price_cent) }}</span>
            <span class="ms-chip" :class="g.status === 'on_shelf' ? 'on' : 'off'">
              {{ g.status === 'on_shelf' ? '在售' : '已收摊' }}
            </span>
            <button v-if="g.status === 'on_shelf'" class="ms-mini-btn" type="button" @click="offShelf(g)">收摊</button>
          </div>
        </div>

        <div v-if="sales.length" class="ms-paper">
          <div class="ms-paper-head">同学下的单<em>{{ sales.length }}</em></div>
          <div v-for="o in sales" :key="'s' + o.id" class="ms-line ms-order-line">
            <div class="ms-order-heading">
            <span class="ms-line-name">{{ o.goods_name || ('订单 #' + o.id) }}</span>
            <span class="ms-line-qty">× {{ o.qty || 1 }}</span>
            </div>
            <div class="ms-order-meta">
            <span class="ms-line-price">{{ money(o.face_cent) }} <small>学元</small></span>
            <span class="ms-chip" :class="statusClass(o.status)">{{ statusLabel(o.status) }}</span>
            </div>
            <p v-if="o.note" class="ms-line-note">{{ o.note }}</p>
            <div class="ms-order-actions">
            <button v-if="o.status === 'paid'" class="ms-mini-btn hot" type="button" @click="sellerAct(o, 'fulfill')">已交付</button>
            <button v-else-if="o.status === 'fulfilled'" class="ms-mini-btn hot" type="button" @click="sellerAct(o, 'settle')">收钱</button>
            <button v-else-if="o.status === 'refunding'" class="ms-mini-btn" type="button" @click="sellerAct(o, 'refund')">同意退款</button>
            </div>
          </div>
        </div>
      </section>

      <!-- ══════════ 我的买单 ══════════ -->
      <section class="ms-block" ref="orders">
        <div class="ms-head">
          <div class="ms-head-txt">
            <h3>我的买单</h3>
            <p>查看购买记录，确认收货或申请退款</p>
          </div>
          <span v-if="myOrders.length" class="ms-count">{{ myOrders.length }}</span>
        </div>
        <div v-if="!myOrders.length" class="ms-none slim">
          <span class="ms-none-tip">还没买过东西，逛逛上面的摊吧</span>
        </div>
        <div v-else class="ms-paper flat">
          <div v-for="o in myOrders" :key="'b' + o.id" class="ms-line ms-order-line">
            <div class="ms-order-heading">
            <span class="ms-line-name">{{ o.goods_name || ('订单 #' + o.id) }}</span>
            <span class="ms-line-qty">× {{ o.qty || 1 }}</span>
            </div>
            <div class="ms-order-meta">
            <span class="ms-line-price">{{ money(o.face_cent) }} <small>学元</small></span>
            <span class="ms-chip" :class="statusClass(o.status)">{{ statusLabel(o.status) }}</span>
            </div>
            <p v-if="o.note" class="ms-line-note">{{ o.note }}</p>
            <div class="ms-order-actions">
            <button
              v-if="o.status === 'fulfilled'"
              class="ms-mini-btn hot" type="button" @click="buyerConfirm(o)"
            >确认收货</button>
            <button
              v-if="o.status === 'paid' || o.status === 'fulfilled'"
              class="ms-mini-btn" type="button" @click="askRefund(o)"
            >申请退款</button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- ══════════ 柜台：报价与结账 ══════════ -->
    <div v-if="quote" class="ms-counter-mask" @click.self="closeBuy">
      <div class="modal-box ms-counter" role="dialog" aria-modal="true" aria-label="集市结账">
        <div class="ms-counter-head">
          <h3>确认订单</h3>
          <button class="ms-x" type="button" @click="closeBuy" aria-label="关闭结账"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </div>
        <div class="ms-counter-body">
        <div class="ms-counter-name">{{ quote.name }}</div>
        <p v-if="quote.description" class="ms-counter-desc">{{ quote.description }}</p>
        <div class="ms-counter-row">
          <span>单价</span>
          <b>{{ money(quote.unit_price_cent) }} <i>学元</i> × {{ quote.qty }}</b>
        </div>
        <div class="ms-counter-row">
          <span>库存</span>
          <b :class="quote.stock_qty === 0 ? 'no' : ''">{{ quote.stock_qty < 0 ? '不限量' : ('剩 ' + quote.stock_qty + ' 件') }}</b>
        </div>
        <div class="ms-counter-row">
          <span>数量</span>
          <span class="ms-qty">
            <button type="button" class="ms-qty-btn" :disabled="busy || quote.qty <= 1" @click="changeQty(-1)" aria-label="减少数量">−</button>
            <b>{{ quote.qty }}</b>
            <button type="button" class="ms-qty-btn" :disabled="busy || (quote.stock_qty >= 0 && quote.qty >= quote.stock_qty)" @click="changeQty(1)" aria-label="增加数量">+</button>
          </span>
        </div>
        <label class="ms-input-label" for="community-buy-note">给卖家留言 <span>可选</span></label>
        <input
          v-model.trim="buyNote" id="community-buy-note" class="ms-note-input" type="text" maxlength="80"
          placeholder="给卖家留言：取货地点/时间（可选）" aria-label="给卖家留言（可选）"
        />
        <div class="ms-counter-row">
          <span>我的充值学元</span>
          <b :class="quote.enough ? '' : 'no'">{{ money(quote.balance_cash_cent) }}</b>
        </div>
        <p class="ms-counter-tip">只能用自己充值的学元买东西；赠送学元、炒股赚的买不了，但可以转账、发红包。</p>
        <p v-if="!quote.enough" class="ms-counter-tip no">还差 {{ money(quote.short_cent) }} 学元，找班管充值后再来。</p>
        </div>
        <div class="ms-counter-footer">
        <div class="ms-counter-row ms-counter-total">
          <span>合计</span>
          <b>{{ money(quote.face_cent) }} <i>学元</i></b>
        </div>
        <div class="ms-counter-actions">
          <button class="ms-btn" type="button" @click="closeBuy">再看看</button>
          <button class="ms-btn primary" type="button" :disabled="busy || !quote.enough || quote.stock_qty === 0" @click="confirmBuy">
            {{ busy ? '结账中…' : (quote.stock_qty === 0 ? '已售罄' : (quote.enough ? '付钱拿下' : '余额不足')) }}
          </button>
        </div>
        </div>
      </div>
    </div>

    <transition name="ms-fade">
      <div v-if="toastText" class="ms-toast" role="status">{{ toastText }}</div>
    </transition>
  </div>
</template>

<script>
// 班级集市（社区里的新街）
// ------------------------------------------------------------
// 为什么独立成文件：社区 Community.vue 已有 4600+ 行，再塞一个集市会变成迷宫。
// 这里自包含：拉货 / 摆摊 / 结账 / 卖家收钱 / 退款，全走 /xy/* 现成接口，
// 与钱包小铺共用同一套账本，绝不开第二本账。
// Chrome 80 基线：var / function、不用 flex gap、不用 :is()、不用 aspect-ratio。
import api from '@/utils/api';

var CRIES = [
  '新鲜上架，走过路过别错过～',
  '同学自己摆的摊，逛一逛再走',
  '只能用自己充值的学元买哦',
  '买卖公平，货款直接进卖家钱包',
  '收摊下架随时来，钱一分不卡'
];

var STATUS = {
  created: '待支付', paid: '已支付', fulfilled: '待收货', done: '已完成',
  closed: '已关闭', refunding: '退款中', refunded: '已退款', disputed: '争议中'
};

export default {
  name: 'MarketStreet',
  data: function () {
    return {
      loading: true,
      loadError: '',
      goods: [], myGoods: [], myOrders: [], sales: [],
      form: {
        name: '', price: '', kind: 'digital',
        description: '', cover: '', stock: '', busy: false
      },
      quote: null, buyNote: '', busy: false, toastText: '', cryIndex: 0
    };
  },
  computed: {
    official: function () {
      return this.goods.filter(function (g) { return g.seller_kind !== 'user' && g.status === 'on_shelf'; });
    },
    peerStalls: function () {
      return this.goods.filter(function (g) { return g.seller_kind === 'user' && g.status === 'on_shelf'; });
    },
    cryText: function () {
      var g = this.peerStalls[0] || this.official[0];
      return g ? ('「' + g.name + '」刚摆上摊 · ' + CRIES[this.cryIndex]) : CRIES[this.cryIndex];
    }
  },
  mounted: function () {
    var self = this;
    self.load();
    self._cryTimer = setInterval(function () {
      self.cryIndex = (self.cryIndex + 1) % CRIES.length;
    }, 6000);
  },
  beforeDestroy: function () {
    if (this._cryTimer) clearInterval(this._cryTimer);
    if (this._toastTimer) clearTimeout(this._toastTimer);
  },
  methods: {
    money: function (cent) {
      var n = (Number(cent) || 0) / 100;
      return n % 1 === 0 ? String(n) : n.toFixed(2);
    },
    kindLabel: function (k) {
      if (k === 'physical') return '实物';
      if (k === 'service') return '服务';
      return '数字';
    },
    stockLabel: function (g) {
      var n = Number(g.stock_qty);
      if (!isFinite(n) || n < 0) return '不限量';
      if (n === 0) return '已售罄';
      return '剩 ' + n + ' 件';
    },
    statusLabel: function (s) { return STATUS[s] || s; },
    statusClass: function (s) {
      if (s === 'done') return 'done';
      if (s === 'refunding') return 'refund';
      if (s === 'paid' || s === 'fulfilled') return 'on';
      return 'off';
    },
    stallName: function (g) {
      if (g.seller_name) return String(g.seller_name);
      var id = String(g.seller_owner || '');
      return id.length > 4 ? '…' + id.slice(-4) : id;
    },
    firstChar: function (name) {
      var s = String(name || '?').replace(/^…/, '');
      return s ? s.charAt(0) : '?';
    },
    // 摊位小头像：按名字散列取色，每条街都不一样，不用记学号也认得出人
    avatarBg: function (name) {
      var s = String(name || '?');
      var h = 0;
      for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
      return 'hsl(' + h + ', 48%, 46%)';
    },
    toast: function (msg) {
      var self = this;
      self.toastText = msg;
      if (self._toastTimer) clearTimeout(self._toastTimer);
      self._toastTimer = setTimeout(function () { self.toastText = ''; }, 2600);
    },
    errMsg: function (e, fallback) {
      var b = e && e.response && e.response.data;
      return (b && b.message) || (e && e.message) || fallback;
    },
    me: function () {
      var s = this.$store && this.$store.state && this.$store.state.auth;
      return (s && s.user && s.user.user_id) ? String(s.user.user_id) : '';
    },
    load: function () {
      var self = this;
      var me = self.me();
      self.loading = true;
      self.loadError = '';
      return Promise.all([
        api.get('/xy/goods', { params: { limit: 100 } }),
        api.get('/xy/orders', { params: { limit: 20 } }),
        me ? api.get('/xy/goods', { params: { seller: me, limit: 50 } }).catch(function () { return null; }) : Promise.resolve(null),
        me ? api.get('/xy/orders', { params: { seller: me, status: 'paid,fulfilled,refunding', limit: 30 } }).catch(function () { return null; }) : Promise.resolve(null)
      ]).then(function (rs) {
        self.goods = self.dataOf(rs[0]);
        self.myOrders = self.dataOf(rs[1]);
        self.myGoods = self.dataOf(rs[2]);
        self.sales = self.dataOf(rs[3]);
        self.loading = false;
      }).catch(function (err) {
        self.loading = false;
        self.loadError = self.errMsg(err, '商品和订单没拉到');
        // 拉不到 ≠ 没有：保留已有数据，只显示错误条，绝不渲染「街上空空的」
        self.toast(self.loadError);
      });
    },
    dataOf: function (r) {
      if (!r) return [];
      var d = (r.data && r.data.data) || [];
      return Array.isArray(d) ? d : (d.list || []);
    },
    // ---- 买家 ----
    openBuy: function (g) {
      var self = this;
      self.buyNote = '';
      return self.fetchQuote(g.id, 1).then(function () {
        if (self.quote && self.quote.stock_qty === 0) self.toast('这件已经售罄了');
      });
    },
    fetchQuote: function (goodsId, qty) {
      var self = this;
      return api.get('/xy/orders/quote', { params: { goods_id: goodsId, qty: qty } })
        .then(function (res) { self.quote = (res.data && res.data.data) || null; })
        .catch(function (err) { self.toast(self.errMsg(err, '柜台没算成这笔账')); });
    },
    changeQty: function (delta) {
      var self = this;
      if (!self.quote) return;
      var next = Number(self.quote.qty) + delta;
      if (next < 1) next = 1;
      if (self.quote.stock_qty >= 0 && next > self.quote.stock_qty) next = self.quote.stock_qty;
      if (next < 1 || next === self.quote.qty) return;
      self.fetchQuote(self.quote.goods_id, next);
    },
    closeBuy: function () { this.quote = null; },
    // 空摊位的「去摆摊」：滚到登记台并把光标放进去，少点一次
    focusStand: function () {
      var el = this.$refs.stand;
      if (!el) return;
      if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var input = el.querySelector ? el.querySelector('.ms-name-input') : null;
      if (input && input.focus) setTimeout(function () { input.focus(); }, 220);
    },
    confirmBuy: function () {
      var self = this;
      if (!self.quote || self.busy) return;
      self.busy = true;
      var rid = 'market:' + Date.now() + ':' + Math.random().toString(36).slice(2, 8);
      api.post('/xy/orders', {
        goods_id: self.quote.goods_id,
        qty: self.quote.qty,
        note: self.buyNote,
        ref: rid + ':create'
      })
        .then(function (res) {
          var order = (res.data && res.data.data) || {};
          if (!order.id) throw new Error('下单失败');
          return api.post('/xy/orders/' + order.id + '/pay', { ref: rid + ':pay' });
        })
        .then(function () {
          self.busy = false; self.quote = null; self.buyNote = '';
          self.toast('拿下啦！记得去「我的买单」看一眼');
          self.load();
        })
        .catch(function (err) {
          self.busy = false;
          self.toast(self.errMsg(err, '结账失败'));
        });
    },
    askRefund: function (o) {
      var self = this;
      api.post('/xy/orders/' + o.id + '/refund-request', { ref: 'market:refund:' + o.id + ':' + Date.now() })
        .then(function () { self.toast('已申请退款，等班管确认'); self.load(); })
        .catch(function (err) { self.toast(self.errMsg(err, '申请退款失败')); });
    },
    buyerConfirm: function (o) {
      var self = this;
      api.post('/xy/orders/' + o.id + '/confirm', { ref: 'market:confirm:' + o.id + ':' + Date.now() })
        .then(function () { self.toast('已确认收货，货款已结算给卖家'); self.load(); })
        .catch(function (err) { self.toast(self.errMsg(err, '确认收货失败')); });
    },
    // ---- 卖家 ----
    createSale: function () {
      var self = this;
      var f = self.form;
      var price = Number(f.price);
      if (!f.name || !(price > 0)) return self.toast('商品名和售价都要填');
      if (f.busy) return;
      f.busy = true;
      // ⚠️ 输入框是「学元」，账本 price_cent 是 1/100 学元，必须 ×100。
      // 钱包旧版直接把学元数当分传，标价会缩小 100 倍（本组件修正）。
      api.post('/xy/market/goods', {
        name: f.name,
        description: f.description,
        cover: f.cover,
        price_cent: Math.round(price * 100),
        kind: f.kind,
        stock_qty: String(f.stock).trim() === '' ? -1 : Math.max(0, Math.floor(Number(f.stock)))
      }).then(function () {
        self.toast('开张啦，等同学来逛～');
        self.form = {
          name: '', price: '', kind: f.kind,
          description: '', cover: '', stock: '', busy: false
        };
        self.load();
      }).catch(function (err) {
        self.toast(self.errMsg(err, '摆摊失败'));
        f.busy = false;
      });
    },
    offShelf: function (g) {
      var self = this;
      api.post('/xy/goods/' + g.id + '/status', { status: 'off_shelf' })
        .then(function () { self.toast('已收摊'); self.load(); })
        .catch(function (err) { self.toast(self.errMsg(err, '收摊失败')); });
    },
    sellerAct: function (o, act) {
      var self = this;
      var rid = 'market:' + act + ':' + o.id + ':' + Date.now();
      var p;
      if (act === 'fulfill') p = api.post('/xy/orders/' + o.id + '/fulfill', { ref: rid });
      else if (act === 'settle') p = api.post('/xy/orders/' + o.id + '/settle', { ref: rid });
      else p = api.post('/xy/orders/' + o.id + '/refund', { ref: rid, reason: '卖家同意退款' });
      p.then(function () {
        self.toast(act === 'refund' ? '已同意退款' : (act === 'settle' ? '货款已进钱包' : '已标记交付'));
        self.load();
      }).catch(function (err) { self.toast(self.errMsg(err, '操作失败')); });
    }
  }
};
</script>

<style scoped>
/* 与论坛共用内容尺度：商品双列、订单宽行，结账使用共享 Regular。 */
.market-street { width: 100%; max-width: 1148px; margin: 0 auto; padding: 20px 24px 40px; color: var(--text-primary); font-size: 15px; line-height: 24px; box-sizing: border-box; }
.market-street button, .market-street input, .market-street select { font: inherit; box-sizing: border-box; }
.market-street button { cursor: pointer; min-height: 44px; }
.market-street button:disabled { opacity: .45; cursor: default; }
.market-street button:focus, .market-street input:focus, .market-street select:focus { outline: 2px solid var(--primary-color); outline-offset: -2px; }
.market-street input::placeholder { color: var(--ci-secondary-text); opacity: 1; }
.ms-gate { display: flex; align-items: center; justify-content: space-between; min-height: 64px; margin-bottom: 32px; }
.ms-gate-inner { flex: 1; min-width: 0; margin-right: 16px; }
.ms-title { margin: 0; font-size: 24px; line-height: 32px; font-weight: 700; }
.ms-subtitle { margin: 4px 0 0; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.ms-tools { display: flex; align-items: center; flex-shrink: 0; }
.ms-tools > * + * { margin-left: 8px; }
.ms-refresh, .ms-x { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--ci-radius-control); background: transparent; color: var(--ci-link-text); font-size: 18px; }
.ms-text-btn { min-height: 44px; padding: 8px; border: 0; background: transparent; color: var(--ci-link-text); font-size: 15px; }
.ms-state { padding: 64px 24px; text-align: center; }
.ms-state-icon { margin-bottom: 16px; font-size: 36px; line-height: 44px; }
.ms-state-title { margin-bottom: 8px; font-size: 20px; line-height: 28px; font-weight: 600; }
.ms-state-sub { margin-bottom: 24px; color: var(--ci-secondary-text); overflow-wrap: anywhere; }
.ms-state.error .ms-state-title { color: var(--ci-danger-text); }
.ms-block { margin-bottom: 36px; scroll-margin-top: 20px; }
.ms-head { display: flex; align-items: baseline; margin-bottom: 16px; }
.ms-head-txt { flex: 1; min-width: 0; }
.ms-head-txt h3 { margin: 0; font-size: 20px; line-height: 28px; font-weight: 700; }
.ms-head-txt p { margin: 4px 0 0; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.ms-count { margin-left: 16px; color: var(--ci-secondary-text); font-size: 15px; font-variant-numeric: tabular-nums; }
.ms-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-gap: 20px; }
.ms-stall { position: relative; display: grid; grid-template-columns: 64px minmax(0, 1fr); grid-template-rows: auto 1fr auto; min-width: 0; min-height: 228px; padding: 20px; border: 0; border-radius: var(--ci-radius-group); background: var(--card-bg); color: var(--text-primary); text-align: left; }
.ms-stall:hover { box-shadow: var(--ci-content-shadow); }
.ms-cover { grid-column: 1; grid-row: 1; display: flex; align-items: center; justify-content: center; width: 64px; height: 64px; margin-bottom: 20px; border-radius: var(--ci-radius-row); background: var(--bg-color); font-size: 36px; line-height: 44px; }
.ms-cover-placeholder { color: var(--ci-secondary-text); font-size: 28px; }
.ms-stall-body { grid-column: 1 / -1; grid-row: 2; display: flex; flex-direction: column; min-width: 0; }
.ms-stall-name { font-size: 20px; line-height: 28px; font-weight: 600; overflow-wrap: anywhere; }
.ms-desc { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; margin-top: 8px; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; overflow-wrap: anywhere; }
.ms-stall-meta { display: flex; align-items: center; flex-wrap: wrap; margin: 16px 0 4px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.ms-stall-meta > * { margin: 0 10px 6px 0; }
.ms-tag, .ms-stock { padding: 0; color: var(--ci-secondary-text); }
.ms-seller { display: inline-flex; flex-basis: 100%; align-items: center; min-width: 0; overflow-wrap: anywhere; }
.ms-dot { flex: 0 0 24px; height: 24px; margin-right: 8px; border-radius: 50%; color: #fff; font-size: 13px; line-height: 24px; text-align: center; font-style: normal; }
.ms-price-tag { grid-column: 1 / -1; grid-row: 3; display: flex; align-items: baseline; margin-top: 12px; }
.ms-price-tag b { color: var(--text-primary); font-size: 24px; line-height: 32px; font-weight: 700; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.ms-price-tag i { margin-left: 6px; color: var(--ci-secondary-text); font-size: 13px; font-style: normal; }
.ms-none { padding: 24px 0; border-top: .5px solid var(--ci-divider); }
.ms-none-mark { display: block; margin-bottom: 6px; font-weight: 600; }
.ms-none-tip { color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; }
.ms-none.slim { padding: 24px 0; }
.ms-vacant { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; width: 100%; padding: 24px; border: 0; border-radius: var(--ci-radius-group); background: var(--card-bg); color: var(--text-primary); text-align: left; }
.ms-vacant-mark { margin-right: 16px; color: var(--text-primary); font-size: 17px; font-weight: 600; }
.ms-vacant-mark i { margin-right: 8px; color: var(--ci-link-text); }
.ms-vacant-tip { flex: 1; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; }
.ms-vacant-tip br { display: none; }
.ms-vacant-cta { margin-left: 16px; color: var(--ci-link-text); }
.ms-management-block { padding-top: 28px; border-top: .5px solid var(--ci-divider); }
.ms-stand { padding: 24px; border: 0; border-radius: var(--ci-radius-group); background: var(--card-bg); }
.ms-input-label { display: block; margin-bottom: 8px; color: var(--text-primary); font-size: 15px; font-weight: 600; }
.ms-input-label span { margin-left: 4px; color: var(--ci-secondary-text); font-size: 13px; font-weight: 400; }
.ms-name-input, .ms-note-input { width: 100%; min-height: 44px; margin: 0 0 20px; padding: 10px 12px; border: .5px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--bg-color); color: var(--text-primary); }
.ms-stand-row { display: flex; align-items: center; flex-wrap: wrap; margin-right: -12px; }
.ms-field { display: flex; align-items: center; flex: 1 1 160px; min-width: 0; min-height: 44px; margin: 0 12px 16px 0; padding: 0 12px; border: .5px solid var(--ci-divider); border-radius: var(--ci-radius-row); background: var(--bg-color); }
.ms-field input, .ms-field select { flex: 1; width: 100%; min-width: 0; height: 44px; padding: 0; border: 0; background: transparent; color: var(--text-primary); }
.ms-field i, .ms-field em { flex-shrink: 0; margin: 0 4px; color: var(--ci-secondary-text); font-size: 13px; font-style: normal; }
.ms-stand-row .grow-btn { flex: 0 1 auto; margin: 0 12px 16px 0; }
.ms-stand-tip { margin: 0; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.ms-paper { margin-top: 20px; padding: 0 24px; border: 0; border-radius: var(--ci-radius-group); background: var(--card-bg); }
.ms-paper.flat { margin-top: 0; }
.ms-paper-head { display: flex; align-items: center; min-height: 60px; padding: 16px 0; border-bottom: .5px solid var(--ci-divider); font-size: 17px; font-weight: 600; box-sizing: border-box; }
.ms-paper-head em { margin-left: 8px; color: var(--ci-secondary-text); font-size: 13px; font-style: normal; font-weight: 400; }
.ms-line { padding: 20px 0; min-height: 64px; box-sizing: border-box; }
.ms-line + .ms-line { border-top: .5px solid var(--ci-divider); }
.ms-goods-line { display: flex; align-items: center; flex-wrap: wrap; }
.ms-line-name { flex: 1; min-width: 0; margin-right: 12px; font-size: 16px; line-height: 24px; font-weight: 600; overflow-wrap: anywhere; }
.ms-line-price { margin-right: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
.ms-line-price small { color: var(--ci-secondary-text); font-size: 13px; font-weight: 400; }
.ms-line-qty { color: var(--ci-secondary-text); font-size: 13px; white-space: nowrap; }
.ms-order-heading { display: flex; align-items: baseline; margin-bottom: 8px; }
.ms-order-meta { display: flex; align-items: center; flex-wrap: wrap; }
.ms-line-note { margin: 8px 0 0; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; white-space: pre-wrap; overflow-wrap: anywhere; }
.ms-order-actions { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
.ms-order-actions:empty { display: none; }
.ms-chip { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.ms-chip.on { color: var(--ci-link-text); }
.ms-chip.done { color: var(--ci-success-text); }
.ms-chip.refund { color: var(--ci-danger-text); }
.ms-mini-btn, .ms-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 10px 16px; border: 0; border-radius: var(--ci-radius-control); color: var(--ci-link-text); background: transparent; font-size: 15px; line-height: 24px; }
.ms-mini-btn { margin: 8px 0 0 8px; }
.ms-goods-line .ms-mini-btn { margin-top: 0; }
.ms-btn.primary, .ms-mini-btn.hot { color: #fff; background: var(--ci-action-fill); font-weight: 600; }
.ms-btn i { margin-right: 6px; }
.ms-counter-mask { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: var(--z-modal, 10001); display: flex; align-items: center; justify-content: center; padding: 20px; background: var(--overlay-bg, rgba(0, 0, 0, .32)); box-sizing: border-box; }
.ms-counter { display: flex; flex-direction: column; width: 100%; max-width: 480px; max-height: 100%; min-width: 0; overflow: hidden; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-panel); background: var(--ci-panel-fill); color: var(--text-primary); box-shadow: var(--ci-glass-shadow); }
.ms-counter-head { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; padding: 12px 20px; border-bottom: .5px solid var(--ci-divider); }
.ms-counter-head h3 { margin: 0; font-size: 17px; line-height: 24px; font-weight: 600; }
.ms-x { color: var(--ci-secondary-text); }
.ms-counter-body { flex: 1; min-height: 0; padding: 20px 24px; overflow-y: auto; }
.ms-counter-name { margin-bottom: 8px; font-size: 24px; line-height: 32px; font-weight: 700; overflow-wrap: anywhere; }
.ms-counter-desc { margin: 0 0 16px; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; overflow-wrap: anywhere; }
.ms-counter-row { display: flex; align-items: center; justify-content: space-between; min-height: 48px; padding: 10px 0; border-bottom: .5px solid var(--ci-divider); }
.ms-counter-row > span:first-child { margin-right: 16px; color: var(--ci-secondary-text); font-size: 15px; }
.ms-counter-row b { color: var(--text-primary); font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; text-align: right; overflow-wrap: anywhere; }
.ms-counter-row b i { color: var(--ci-secondary-text); font-size: 13px; font-style: normal; font-weight: 400; }
.ms-counter-row b.no, .ms-counter-tip.no { color: var(--ci-danger-text); }
.ms-counter-body .ms-input-label { margin-top: 20px; }
.ms-note-input { margin-bottom: 8px; }
.ms-counter-tip { margin: 16px 0 0; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.ms-counter-footer { flex-shrink: 0; padding: 12px 24px 20px; border-top: .5px solid var(--ci-divider); }
.ms-counter-total { padding: 0 0 16px; border: 0; }
.ms-counter-total b { font-size: 30px; line-height: 40px; }
.ms-counter-actions { display: flex; align-items: center; }
.ms-counter-actions .ms-btn { flex: 1; min-width: 0; }
.ms-counter-actions .ms-btn + .ms-btn { margin-left: 12px; }
.ms-qty { display: inline-flex; align-items: center; }
.ms-qty b { min-width: 44px; text-align: center; }
.ms-qty-btn { width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--ci-radius-control); background: var(--ci-sidebar-selected); color: var(--ci-link-text); font-size: 20px; }
.ms-toast { position: fixed; left: 50%; bottom: 24px; z-index: 11000; transform: translateX(-50%); max-width: calc(100% - 48px); padding: 12px 20px; border: .5px solid var(--ci-glass-border); border-radius: var(--ci-radius-control); background: var(--ci-panel-fill); color: var(--text-primary); box-shadow: var(--ci-glass-shadow); font-size: 15px; line-height: 24px; box-sizing: border-box; -webkit-backdrop-filter: blur(var(--ci-panel-blur)); backdrop-filter: blur(var(--ci-panel-blur)); }
.ms-fade-enter-active, .ms-fade-leave-active { transition: transform var(--duration-fast) var(--ease-standard); }
.ms-fade-enter, .ms-fade-leave-to { transform: translate(-50%, 8px); }
@media (max-width: 759px) {
  .market-street { padding: 16px 16px 32px; }
  .ms-gate { flex-wrap: wrap; margin-bottom: 28px; }
  .ms-gate-inner { flex-basis: 100%; margin: 0 0 12px; }
  .ms-tools { width: 100%; }
  .ms-tools .ms-refresh { margin-left: auto; }
  .ms-grid { grid-gap: 16px; }
  .ms-stall { padding: 20px 16px; }
  .ms-stand, .ms-paper { padding-left: 20px; padding-right: 20px; }
  .ms-counter-mask { padding: 12px; }
}
@media (max-width: 460px) {
  .ms-grid { grid-template-columns: minmax(0, 1fr); }
  .ms-stall { grid-template-columns: 64px minmax(0, 1fr); grid-template-rows: 1fr auto; min-height: 160px; }
  .ms-cover { margin: 0 16px 0 0; }
  .ms-stall-body { grid-column: 2; grid-row: 1; padding-left: 16px; }
  .ms-price-tag { grid-column: 2; grid-row: 2; padding-left: 16px; }
  .ms-vacant { align-items: flex-start; flex-direction: column; padding: 20px; }
  .ms-vacant-tip { margin-top: 8px; }
  .ms-vacant-cta { margin: 12px 0 0; }
  .ms-stand-row .grow-btn { flex-basis: 100%; }
  .ms-counter-body { padding: 16px 20px; }
  .ms-counter-footer { padding-left: 20px; padding-right: 20px; }
}
@media (max-height: 450px) {
  .ms-counter-mask { padding: 8px; }
  .ms-counter-head { padding-top: 4px; padding-bottom: 4px; }
  .ms-counter-footer { padding-top: 8px; padding-bottom: 8px; }
  .ms-counter-total { padding-bottom: 8px; }
}
@media (prefers-reduced-motion: reduce) { .market-street * { transition: none; scroll-behavior: auto; } }
@media (prefers-reduced-transparency: reduce) { .ms-toast { background: var(--card-bg); -webkit-backdrop-filter: none; backdrop-filter: none; } }
</style>
