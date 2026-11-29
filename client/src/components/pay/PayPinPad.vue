<template>
  <div class="pin-pad">
    <!-- 上方信息区可滚动：矮屏（平板横屏 / 浏览器带地址栏）时先保证数字键盘完整可见，
         金额、提示与资产池在选择时才需要回看。1980 年代的分页纸教会我们：
         关键操作永远要留在同一屏内。 -->
    <div class="pin-top">
      <div class="pin-head">
        <div class="pin-title">{{ title }}</div>
        <div v-if="subtitle" class="pin-sub">{{ subtitle }}</div>
        <!-- 大金额确认行：付钱前最后看一眼的数字，值得一个大的。
             数字与单位分离排版，纯色不加渐变 —— 字排印本身就是设计。 -->
        <div v-if="amountParts" class="pin-amount">
          {{ amountParts.num }}<span class="pin-amount-unit">{{ amountParts.unit }}</span>
        </div>
        <div class="pin-dots" role="status" aria-live="polite" :aria-label="'已输入 ' + pin.length + ' 位，共 6 位'">
          <span v-for="i in 6" :key="i" class="pin-dot" :class="{ filled: pin.length >= i }" aria-hidden="true"></span>
        </div>
        <div class="pin-msg" :class="{ error: !!error }">{{ error || hint }}</div>
      </div>

      <!-- 统一资产池选择（2026-11-07）：转账/发红包等所有支付场景在支付页选池，
           表单页不再各放一份 —— 一处 UI 处处生效。父级用 :pool.sync 接住。
           默认赠送学元（2026-11-27 负责人指定）：学生的赠金先花，真金留作提现。
           两个池必须明选，「自动混转」已按负责人要求移除。 -->
      <div v-if="showPool" class="pin-pool">
        <div class="pool-label">
          <span>用哪种学元</span>
          <em class="pool-badge">默认赠送学元</em>
        </div>
        <div class="pool-seg">
          <button type="button" class="pool-opt" :class="{ active: poolValue === 'grant' }" :aria-pressed="poolValue === 'grant'" @click="pickPool('grant')">
            <b>赠送学元</b><em>{{ grantText }}</em>
          </button>
          <button type="button" class="pool-opt" :class="{ active: poolValue === 'cash' }" :aria-pressed="poolValue === 'cash'" @click="pickPool('cash')">
            <b>充值学元</b><em>{{ cashText }}</em>
          </button>
        </div>
        <div class="pool-note">{{ poolNote }}</div>
      </div>
    </div>

    <div class="pin-keys">
      <button
        v-for="k in keys"
        :key="k.v"
        class="pin-key"
        :class="{ 'pin-key--fn': k.fn, 'pin-key--blank': k.blank }"
        :disabled="disabled || k.blank"
        :aria-label="k.fn ? '删除一位' : k.label"
        @click="press(k.v)"
      >{{ k.label }}</button>
    </div>

    <div class="pin-foot">
      <button class="pin-link" @click="$emit('forgot')">忘记支付密码？</button>
      <button v-if="canCancel" class="pin-link" @click="cancel">取消</button>
    </div>
  </div>
</template>

<script>
// 6 位支付密码键盘
// ------------------------------------------------------------
// 为什么自绘键盘而不是 input：平板上系统键盘会遮住半个屏幕，
// 且数字键盘布局不固定；自绘的与微信一致，永远是 3×4，位置不会跳。
export default {
  name: 'PayPinPad',
  props: {
    title: { type: String, default: '请输入支付密码' },
    subtitle: { type: String, default: '' },
    hint: { type: String, default: '' },
    error: { type: String, default: '' },
    disabled: { type: Boolean, default: false },
    canCancel: { type: Boolean, default: true },
    // 资产池（可选）：showPool 为 true 时显示二选区（默认赠送学元），选中经 update:pool 回传
    pool: { type: String, default: 'grant' },
    showPool: { type: Boolean, default: false },
    // 两个池的可用额（学元，-1 = 不显示）：付钱前就能看见「这份够不够」，
    // 不必输完 6 位密码才被「赠送学元不足」打回。
    cashAvailable: { type: Number, default: -1 },
    grantAvailable: { type: Number, default: -1 },
    // 大金额确认行（可选）：「转给 XX」下面那行大的——付钱前最后看一眼的数字
    amount: { type: String, default: '' }
  },
  data: function () {
    return {
      poolValue: this.pool,
      pin: '',
      keys: [
        { v: '1', label: '1' }, { v: '2', label: '2' }, { v: '3', label: '3' },
        { v: '4', label: '4' }, { v: '5', label: '5' }, { v: '6', label: '6' },
        { v: '7', label: '7' }, { v: '8', label: '8' }, { v: '9', label: '9' },
        { v: '', label: '', blank: true }, { v: '0', label: '0' },
        { v: 'del', label: '⌫', fn: true }
      ]
    };
  },
  computed: {
    // 「1.5 学元」拆成数字与单位：数字 40px，单位小一号灰阶 —— 分离比糊在一起高级
    amountParts: function () {
      if (!this.amount) return null;
      var m = /^(.+?)\s*学元$/.exec(this.amount);
      return m ? { num: m[1], unit: '学元' } : { num: this.amount, unit: '' };
    },
    poolNote: function () {
      if (this.poolValue === 'grant') return '只动赠送学元——领到/收到的人拿到的也是赠送学元（不可提现）';
      return '只动充值学元——对方拿到的是可提现的真金';
    },
    // 余额数字保留两位；未传（-1）时退回原来的定性说明
    grantText: function () {
      if (this.grantAvailable < 0) return '不可提现 · 先花这份';
      return '可用 ' + this.fmt(this.grantAvailable) + ' · 不可提现';
    },
    cashText: function () {
      if (this.cashAvailable < 0) return '可提现真金';
      return '可用 ' + this.fmt(this.cashAvailable) + ' · 可提现';
    }
  },
  watch: {
    error: function (v) {
      // 密码错了：清空重来（微信也是这样，不会留着错误的一串）
      if (v) this.pin = '';
    },
    pool: function (v) { this.poolValue = v; }
  },
  methods: {
    fmt: function (n) {
      var v = Number(n);
      if (!isFinite(v)) return '0.00';
      return v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    },
    pickPool: function (v) {
      if (this.disabled) return;
      this.poolValue = v;
      this.$emit('update:pool', v);
    },
    press: function (v) {
      if (this.disabled || !v) return;
      if (v === 'del') {
        this.pin = this.pin.slice(0, -1);
        return;
      }
      if (this.pin.length >= 6) return;
      this.pin += v;
      if (this.pin.length === 6) {
        var p = this.pin;
        this.$emit('submit', p);
      }
    },
    clear: function () { this.pin = ''; },
    cancel: function () {
      this.pin = '';
      this.$emit('cancel');
    }
  }
};
</script>

<style scoped>
/* 布局铁律：键盘与脚注固定，上方信息区可滚动。
   以前整个 pin-pad 用 height:100% 硬撑，内容一高就把 3×4 键盘顶出屏幕，
   在 787px 的平板视口上最后一行键和「取消」直接看不见。 */
.pin-pad {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--bg-color);
}
.pin-top {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  display: flex;
  flex-direction: column;
}

.pin-head {
  flex: 0 0 auto;
  padding: 22px 24px 8px;
  text-align: center;
}
.pin-title {
  font-size: var(--font-size-headline, 16px);
  font-weight: 600;
  color: var(--text-primary);
}
.pin-sub {
  margin-top: 6px;
  font-size: var(--font-size-footnote);
  color: var(--text-secondary);
}
/* 大金额：纯色大字 + 单位缩小灰阶。渐变字是廉价感的重灾区，
   这里靠字重和字号站立 —— 付钱那一刻的视觉锚点不需要镀金 */
.pin-amount {
  margin-top: 8px;
  font-size: 38px;
  font-weight: 700;
  line-height: 1.12;
  letter-spacing: -0.5px;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.pin-amount-unit {
  margin-left: 7px;
  font-size: 14px;
  font-weight: 500;
  letter-spacing: 0;
  color: var(--text-tertiary);
}
.pin-dots {
  display: flex;
  justify-content: center;
  margin: 18px 0 8px;
}
.pin-dot {
  width: 36px;
  height: 42px;
  margin: 0 4px;
  border-radius: var(--radius-sm);
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  position: relative;
  transition: border-color var(--duration-fast) var(--ease-standard), box-shadow var(--duration-fast) var(--ease-standard);
}
/* 明确反馈已输入的位置，密码不以可读文本暴露。 */
.pin-dot.filled {
  border-color: var(--ci-link-text);
  box-shadow: 0 1px 4px rgba(0, 80, 160, .1);
}
.pin-dot.filled::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: 10px;
  height: 10px;
  margin: -5px 0 0 -5px;
  border-radius: 50%;
  background: var(--text-primary);
  /* 每敲一位弹一下：确认感来自反馈，不只是格子被填上 */
  animation: pin-pop var(--duration-fast) var(--ease-standard);
}
@keyframes pin-pop {
  0% { transform: scale(.92); opacity: 0; }
  100% { transform: scale(1); opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .pin-dot.filled::after { animation: none; }
}
.pin-msg {
  min-height: 18px;
  font-size: 13px;
  line-height: 18px;
  color: var(--ci-secondary-text);
}
.pin-msg.error { color: var(--ci-danger-text); }

/* 资产池选择区（可选） */
.pin-pool {
  flex: 0 0 auto;
  margin: 4px 16px 8px;
  padding: 10px 12px 11px;
  border-radius: var(--radius-md);
  background: var(--card-bg);
  border: 1px solid var(--ci-divider);
}
.pool-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
  margin-bottom: 8px;
}
.pool-badge {
  font-style: normal;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  font-size: 12px;
  color: var(--ci-warning-text);
  background: rgba(208, 138, 23, 0.14);
}
.pool-seg { display: flex; }
.pool-opt {
  flex: 1;
  margin: 0 4px;
  padding: 7px 2px;
  min-height: 52px;
  border-radius: var(--ci-radius-row);
  border: 1px solid var(--border-color);
  background: var(--bg-color);
  text-align: center;
  cursor: pointer;
}
.pool-opt:first-child { margin-left: 0; }
.pool-opt:last-child { margin-right: 0; }
.pool-opt b { display: block; font-size: 15px; font-weight: 600; color: var(--text-primary); }
.pool-opt em { display: block; margin-top: 2px; font-style: normal; font-size: 12px; color: var(--ci-secondary-text); }
.pool-opt.active { border-color: var(--ci-link-text); background: var(--ci-sidebar-selected); }
.pool-opt.active b { color: var(--ci-link-text); }
.pool-note {
  margin-top: 8px;
  font-size: 12px;
  line-height: 17px;
  color: var(--ci-secondary-text);
}

.pin-keys {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  padding: 6px 8px 0;
  background: var(--card-bg);
  border-top: 1px solid var(--border-color);
}
.pin-key {
  width: calc(33.333% - 8px);
  height: 52px;
  margin: 4px;
  border-radius: var(--ci-radius-row);
  background: var(--bg-color);
  color: var(--text-primary);
  font-size: 22px;
  font-weight: 500;
  box-shadow: 0 1px 0 rgba(0, 0, 0, 0.05), inset 0 -1px 0 rgba(0, 0, 0, 0.03);
  transition: transform var(--duration-fast) var(--ease-standard);
}
.pin-key:active { background: var(--ci-sidebar-selected); transform: scale(0.97); }
.pin-key--fn { font-size: 18px; }
.pin-key--blank { background: transparent; }
.pin-key:disabled { opacity: 0.35; }

.pin-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 20px 12px;
  background: var(--card-bg);
}
.pin-link {
  min-height: 44px;
  font-size: 13px;
  color: var(--ci-link-text);
  padding: 6px 4px;
}

/* ---- 矮屏收敛（平板横屏 / 浏览器址栏占掉一截时）----
   目标：68px 导航 + 整个密码页 ≤ 视口高度，键盘最后一行与取消键永远在屏内。 */
@media (max-height: 700px) {
  .pin-head { padding: 12px 20px 4px; }
  .pin-amount { margin-top: 4px; font-size: 30px; }
  .pin-dots { margin: 12px 0 6px; }
  .pin-dot { width: 34px; height: 36px; }
  .pin-pool { margin: 2px 14px 6px; padding: 8px 10px 9px; }
  .pool-opt { min-height: 46px; padding: 5px 2px; }
  .pool-opt b { font-size: 14px; }
  .pool-note { margin-top: 6px; font-size: 12px; line-height: 16px; }
  .pin-key { height: 46px; font-size: 20px; }
  .pin-foot { padding: 2px 18px 8px; }
}
@media (max-height: 640px) {
  /* 600–640：池说明还在，但两个池压成单行标签，避免被键盘切成半张卡 */
  .pin-head { padding: 8px 18px 2px; }
  .pin-sub { margin-top: 2px; font-size: 12px; }
  .pin-amount { margin-top: 2px; font-size: 28px; }
  .pin-dots { margin: 9px 0 5px; }
  .pin-dot { width: 31px; height: 33px; }
  .pin-pool { margin: 2px 12px 4px; padding: 6px 8px 7px; }
  .pool-label { margin-bottom: 4px; }
  .pool-opt { min-height: 40px; padding: 4px 2px; }
  .pool-opt em { display: none; }
  .pool-note { margin-top: 4px; font-size: 11px; line-height: 15px; }
  .pin-key { height: 44px; }
  .pin-foot { padding: 0 18px 6px; }
}
@media (max-height: 560px) {
  .pin-head { padding: 6px 18px 2px; }
  .pin-title { font-size: 15px; }
  .pin-sub { margin-top: 2px; font-size: 12px; }
  .pin-amount { font-size: 26px; }
  .pin-dots { margin: 8px 0 4px; }
  .pin-dot { width: 30px; height: 32px; }
  .pin-pool { padding: 6px 8px; }
  .pool-label { margin-bottom: 5px; }
  .pool-opt { min-height: 42px; }
  .pool-note { display: none; }
  .pin-key { height: 42px; margin: 3px; font-size: 19px; }
  .pin-keys { padding: 4px 6px 0; }
  .pin-link { min-height: 38px; }
}
@media (prefers-reduced-motion: reduce) { .pin-key:active { transform: none; } }
</style>
