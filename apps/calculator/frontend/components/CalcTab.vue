<template>
  <div class="calc-tab">
    <div class="calc-container">
      <div class="calc-main">
        <!-- 显示卡 -->
        <div class="calc-display" :class="{ 'display-error': isError }">
          <div class="display-mode-row">
            <button class="mode-badge" :class="{ active: angleMode === 'DEG' }" :aria-pressed="angleMode === 'DEG' ? 'true' : 'false'" @click="setAngle('DEG')">DEG</button>
            <button class="mode-badge" :class="{ active: angleMode === 'RAD' }" :aria-pressed="angleMode === 'RAD' ? 'true' : 'false'" @click="setAngle('RAD')">RAD</button>
            <button class="mode-badge" :class="{ active: sciMode }" :aria-pressed="sciMode ? 'true' : 'false'" @click="$emit('set-sci', !sciMode)">科学</button>
            <button class="display-history-btn" @click="showHistory = !showHistory" aria-label="历史记录" :aria-expanded="showHistory ? 'true' : 'false'" title="历史记录">
              <i class="fa-solid fa-clock-rotate-left"></i>
            </button>
          </div>
          <div class="display-expr" ref="exprEl" v-if="displayExpr">{{ displayExpr }}</div>
          <div class="display-result" :class="resultSizeClass" aria-live="polite" aria-atomic="true">
            {{ displayResultText }}
          </div>
          <div class="display-memory-row">
            <span v-if="memory !== 0" class="memory-indicator" :title="'记忆值 ' + memory">M</span>
            <div class="memory-chips">
              <button class="memory-chip" :class="{ 'chip-dim': memory === 0 }" @click="memoryClear" title="清除记忆">MC</button>
              <button class="memory-chip" :class="{ 'chip-dim': memory === 0 }" @click="memoryRecall" title="读出记忆">MR</button>
              <button class="memory-chip" @click="memoryAdd" title="加到记忆">M+</button>
              <button class="memory-chip" @click="memorySubtract" title="从记忆减去">M−</button>
            </div>
          </div>
        </div>

        <!-- 键盘：科学盘（可关）+ 基础盘 -->
        <div class="calc-keypad" :class="{ 'sci-on': sciMode }">
          <div v-if="sciMode" class="keypad-section keypad-scientific">
            <button
              v-for="btn in currentScientificKeys"
              :key="'s-' + btn.label + (btn.secondaryLabel || '')"
              class="calc-key"
              :class="['key-' + btn.type, { 'key-active': btn.active }]"
              @click="onKey(btn)"
              :aria-label="btn.label"
            >
              <span class="key-label">{{ btn.label }}</span>
            </button>
          </div>
          <div class="keypad-section keypad-basic">
            <button
              v-for="btn in currentBasicKeys"
              :key="'b-' + btn.label"
              class="calc-key"
              :class="['key-' + btn.type]"
              @click="onKey(btn)"
              :aria-label="btn.label"
            >
              <span class="key-label">{{ btn.label }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- 历史浮层（带遮罩，不挤压按键区） -->
      <transition name="history-fade">
        <div v-if="showHistory" class="history-mask" @click.self="showHistory = false">
          <aside class="calc-history" ref="historyDialog" role="dialog" aria-modal="true" aria-label="计算历史" @keydown.esc.stop="showHistory = false" @keydown.tab="trapHistoryFocus">
            <div class="history-header">
              <h3>历史记录</h3>
              <div class="history-actions">
                <button class="history-action" @click="clearHistory" aria-label="清空历史">
                  <i class="fa-solid fa-trash"></i>
                </button>
                <button class="history-action" ref="historyClose" @click="showHistory = false" aria-label="关闭历史">
                  <i class="fa-solid fa-xmark"></i>
                </button>
              </div>
            </div>
            <div class="history-list scrollbar-thin">
              <div v-if="history.length === 0" class="history-empty">
                <i class="fa-solid fa-calculator"></i>
                <p>还没算过，按几下试试？</p>
              </div>
              <div v-for="(item, idx) in history" :key="idx" class="history-item">
                <div class="hi-top">
                  <span class="hi-time">{{ formatTime(item.time) }}</span>
                  <button class="hi-del" @click="deleteHistory(idx)" aria-label="删除该条">
                    <i class="fa-solid fa-xmark"></i>
                  </button>
                </div>
                <button class="history-expr" @click="recallExpr(item)" title="点击回填表达式">{{ item.expr }}</button>
                <button class="history-result" @click="recallResult(item)" title="点击回填结果">= {{ groupThousands(item.result) }}</button>
              </div>
            </div>
            <div class="history-tip">点表达式回填算式 · 点结果回填数值</div>
          </aside>
        </div>
      </transition>
    </div>
  </div>
</template>

<script>
import { evaluate, formatResult } from '../calc-parser.js';
import { groupThousands } from '../calc-tools.js';

// ===== 按键定义 =====
// 基础盘：4列×5行，iOS 风格（运算符右列，数字大键）
var BASIC_KEYS = [
  { label: 'AC', type: 'clear-danger', action: 'allClear' },
  { label: '⌫', type: 'clear', action: 'backspace' },
  { label: '%', type: 'function', action: 'insert', value: '÷100' },
  { label: '÷', type: 'operator', action: 'insert', value: '÷' },

  { label: '7', type: 'digit', action: 'insert', value: '7' },
  { label: '8', type: 'digit', action: 'insert', value: '8' },
  { label: '9', type: 'digit', action: 'insert', value: '9' },
  { label: '×', type: 'operator', action: 'insert', value: '×' },

  { label: '4', type: 'digit', action: 'insert', value: '4' },
  { label: '5', type: 'digit', action: 'insert', value: '5' },
  { label: '6', type: 'digit', action: 'insert', value: '6' },
  { label: '−', type: 'operator', action: 'insert', value: '−' },

  { label: '1', type: 'digit', action: 'insert', value: '1' },
  { label: '2', type: 'digit', action: 'insert', value: '2' },
  { label: '3', type: 'digit', action: 'insert', value: '3' },
  { label: '+', type: 'operator', action: 'insert', value: '+' },

  { label: '±', type: 'function', action: 'negate' },
  { label: '0', type: 'digit', action: 'insert', value: '0' },
  { label: '.', type: 'digit', action: 'insert', value: '.' },
  { label: '=', type: 'operator', action: 'equals' }
];

// 科学盘：4列×5行，仅科学模式显示；secondaryXxx 为 2nd 模式的替代键
var SCIENTIFIC_KEYS = [
  // 行1: 模式与括号
  { label: '2nd', type: 'mode', action: 'toggle2nd' },
  { label: '(', type: 'function', action: 'insert', value: '(' },
  { label: ')', type: 'function', action: 'insert', value: ')' },
  { label: 'Ans', type: 'function', action: 'insert', value: 'ans', secondaryLabel: 'EXP', secondaryValue: '×10^' },
  // 行2: 幂与根
  { label: 'x²', type: 'function', action: 'insert', value: '^2', secondaryLabel: 'x³', secondaryValue: '^3' },
  { label: 'xʸ', type: 'function', action: 'insert', value: '^', secondaryLabel: 'ⁿ√', secondaryValue: 'root(' },
  { label: '√', type: 'function', action: 'insert', value: '√(', secondaryLabel: '10ˣ', secondaryValue: '10^(' },
  { label: '∛', type: 'function', action: 'insert', value: '∛(', secondaryLabel: 'eˣ', secondaryValue: 'exp(' },
  // 行3: 三角（2nd → 反三角）
  { label: 'sin', type: 'function', action: 'insert', value: 'sin(', secondaryLabel: 'sin⁻¹', secondaryValue: 'asin(' },
  { label: 'cos', type: 'function', action: 'insert', value: 'cos(', secondaryLabel: 'cos⁻¹', secondaryValue: 'acos(' },
  { label: 'tan', type: 'function', action: 'insert', value: 'tan(', secondaryLabel: 'tan⁻¹', secondaryValue: 'atan(' },
  { label: 'π', type: 'function', action: 'insert', value: 'π', secondaryLabel: 'φ', secondaryValue: 'φ' },
  // 行4: 对数指数（2nd → 双曲）
  { label: 'ln', type: 'function', action: 'insert', value: 'ln(', secondaryLabel: 'sinh', secondaryValue: 'sinh(' },
  { label: 'log', type: 'function', action: 'insert', value: 'log(', secondaryLabel: 'cosh', secondaryValue: 'cosh(' },
  { label: 'e', type: 'function', action: 'insert', value: 'e', secondaryLabel: 'tanh', secondaryValue: 'tanh(' },
  { label: 'n!', type: 'function', action: 'insert', value: '!', secondaryLabel: 'log₂', secondaryValue: 'log2(' },
  // 行5: 倒数/取整/排列组合
  { label: '1/x', type: 'function', action: 'insert', value: '^(-1)', secondaryLabel: '|x|', secondaryValue: 'abs(' },
  { label: 'mod', type: 'function', action: 'insert', value: 'mod(', secondaryLabel: '⌊x⌋', secondaryValue: 'floor(' },
  { label: 'P', type: 'function', action: 'insert', value: 'P(', secondaryLabel: 'C', secondaryValue: 'C(' },
  { label: ',', type: 'function', action: 'insert', value: ',', secondaryLabel: '⌈x⌉', secondaryValue: 'ceil(' }
];

// 退格时整块删除的函数名（与 calc-parser 支持的函数对齐）
var MULTI_CHAR_TOKENS = [
  'asinh(', 'acosh(', 'atanh(', 'asin(', 'acos(', 'atan(',
  'sinh(', 'cosh(', 'tanh(', 'sin(', 'cos(', 'tan(',
  'ln(', 'log(', 'log2(', 'log10(', 'logn(', 'logb(',
  'sqrt(', 'cbrt(', 'exp(', 'inv(', 'abs(', 'floor(', 'ceil(',
  'mod(', 'P(', 'C(', 'root(', 'pow(', 'gcd(', 'lcm(',
  'max(', 'min(', 'hypot(', 'atan2(', 'randint(',
  'fact(', 'trunc(', 'sign(', 'round(', 'deg(', 'rad(',
  '10^(', '^(-1)', '÷100', '×10^', '(-'
];

var HISTORY_KEY = 'classintra_calc_history';
var MAX_HISTORY = 50;

export default {
  name: 'CalcTab',
  props: {
    angleMode: { type: String, default: 'DEG' },
    sciMode: { type: Boolean, default: true },
    // 页签是否处于激活态（非激活时忽略全局键盘事件）
    active: { type: Boolean, default: true }
  },
  data: function() {
    return {
      expr: '',
      result: '0',
      lastResult: 0,
      isError: false,
      secondMode: false,
      memory: 0,
      showHistory: false,
      history: [],
      scientificKeys: SCIENTIFIC_KEYS,
      basicKeys: BASIC_KEYS,
      justCalculated: false
    };
  },
  computed: {
    displayExpr: function() {
      return this.expr;
    },
    displayResult: function() {
      return this.result;
    },
    // 结果显示：千分位分组（仅显示层）
    displayResultText: function() {
      return this.result === '0' ? '0' : groupThousands(this.result);
    },
    // 结果字号自适应：位数越多字号越小，避免长结果溢出
    resultSizeClass: function() {
      var len = this.result.length;
      if (!this.displayExpr) {
        if (len <= 9) return 'result-large';
        if (len <= 13) return 'result-medium';
        return 'result-small';
      }
      if (len <= 11) return 'result-small';
      return 'result-xs';
    },
    currentScientificKeys: function() {
      var self = this;
      return this.scientificKeys.map(function(btn) {
        return self._applyDynamic(btn);
      });
    },
    currentBasicKeys: function() {
      return this.basicKeys;
    }
  },
  watch: {
    showHistory: function(open) {
      var self = this;
      if (open) {
        self._historyReturnFocus = document.activeElement;
        self.$nextTick(function() {
          if (self.showHistory && self.$refs.historyClose) self.$refs.historyClose.focus();
        });
      } else {
        self.$nextTick(function() {
          var previous = self._historyReturnFocus;
          if (previous && previous.isConnected && previous.focus) previous.focus();
          self._historyReturnFocus = null;
        });
      }
    },
    expr: function() {
      this.previewResult();
      this._scrollExprToEnd();
    },
    angleMode: function() {
      this.previewResult();
    }
  },
  mounted: function() {
    var self = this;
    self.loadHistory();
    self._keyHandler = function(e) { self.onKeyboard(e); };
    window.addEventListener('keydown', self._keyHandler);
  },
  beforeDestroy: function() {
    if (this._keyHandler) {
      window.removeEventListener('keydown', this._keyHandler);
    }
  },
  methods: {
    // Tab 在当前弹窗内循环，关闭后回到原操作入口。
    trapHistoryFocus: function(e) {
      var dialog = this.$refs.historyDialog;
      if (!dialog) return;
      var nodes = dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]');
      var controls = Array.prototype.filter.call(nodes, function(node) { return node.offsetWidth || node.offsetHeight; });
      if (!controls.length) return;
      var first = controls[0];
      var last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    groupThousands: groupThousands,
    formatTime: function(ts) {
      if (!ts) return '';
      var d = new Date(ts);
      var h = d.getHours();
      var m = d.getMinutes();
      return (h < 10 ? '0' + h : h) + ':' + (m < 10 ? '0' + m : m);
    },
    setAngle: function(mode) {
      if (this.angleMode !== mode) {
        this.$emit('set-angle', mode);
      }
    },
    _applyDynamic: function(btn) {
      var newBtn = Object.assign({}, btn);
      if (this.secondMode && btn.secondaryLabel) {
        newBtn.label = btn.secondaryLabel;
      }
      if (btn.action === 'toggle2nd') {
        newBtn.active = this.secondMode;
      }
      return newBtn;
    },
    _scrollExprToEnd: function() {
      var self = this;
      this.$nextTick(function() {
        var el = self.$refs.exprEl;
        if (el) el.scrollLeft = el.scrollWidth;
      });
    },
    // ===== 按键处理 =====
    onKey: function(btn) {
      var action = btn.action;
      var value = (this.secondMode && btn.secondaryValue !== undefined) ? btn.secondaryValue : btn.value;
      switch (action) {
        case 'insert': this.insert(value); break;
        case 'equals': this.calculate(); break;
        case 'backspace': this.backspace(); break;
        case 'allClear': this.allClear(); break;
        case 'toggle2nd': this.secondMode = !this.secondMode; break;
        case 'negate': this.negate(); break;
      }
    },
    insert: function(value) {
      if (this.isError) {
        this.expr = '';
        this.isError = false;
        this.justCalculated = false;
      } else if (this.justCalculated) {
        if (this.isOperatorStart(value)) {
          this.expr = String(this.lastResult);
        } else {
          this.expr = '';
        }
        this.justCalculated = false;
      }
      this.expr += value;
    },
    isOperatorStart: function(value) {
      return ['+', '−', '-', '×', '*', '÷', '/', '^', '%'].indexOf(value) !== -1;
    },
    backspace: function() {
      if (this.justCalculated || this.isError) {
        this.allClear();
        return;
      }
      var deleted = false;
      for (var i = 0; i < MULTI_CHAR_TOKENS.length; i++) {
        var token = MULTI_CHAR_TOKENS[i];
        if (this.expr.endsWith(token)) {
          this.expr = this.expr.slice(0, this.expr.length - token.length);
          deleted = true;
          break;
        }
      }
      if (!deleted) {
        this.expr = this.expr.slice(0, -1);
      }
    },
    allClear: function() {
      this.expr = '';
      this.result = '0';
      this.lastResult = 0;
      this.isError = false;
      this.justCalculated = false;
    },
    negate: function() {
      if (this.justCalculated) {
        this.lastResult = -this.lastResult;
        this.expr = String(this.lastResult);
        this.result = formatResult(this.lastResult);
        this.justCalculated = false;
        return;
      }
      this.insert('(-');
    },
    // ===== 计算 =====
    previewResult: function() {
      if (!this.expr || this.isError) {
        if (!this.justCalculated) {
          this.result = '0';
        }
        return;
      }
      try {
        var val = evaluate(this.expr, {
          mode: this.angleMode,
          variables: { ans: this.lastResult }
        });
        this.result = formatResult(val);
      } catch (e) {
        this.result = '...';
      }
    },
    calculate: function() {
      if (!this.expr) return;
      try {
        var val = evaluate(this.expr, {
          mode: this.angleMode,
          variables: { ans: this.lastResult }
        });
        var formatted = formatResult(val);
        this.addHistory(this.expr, formatted);
        this.lastResult = val;
        this.result = formatted;
        this.expr = '';
        this.isError = false;
        this.justCalculated = true;
      } catch (e) {
        this.result = '错误';
        this.isError = true;
        this.justCalculated = false;
      }
    },
    // ===== 记忆 =====
    memoryClear: function() {
      this.memory = 0;
    },
    memoryRecall: function() {
      this.insert(formatResult(this.memory));
    },
    memoryAdd: function() {
      var val = this.getCurrentValue();
      if (val !== null) this.memory += val;
    },
    memorySubtract: function() {
      var val = this.getCurrentValue();
      if (val !== null) this.memory -= val;
    },
    getCurrentValue: function() {
      if (this.justCalculated) return this.lastResult;
      if (!this.expr) return null;
      try {
        return evaluate(this.expr, {
          mode: this.angleMode,
          variables: { ans: this.lastResult }
        });
      } catch (e) {
        return null;
      }
    },
    // ===== 历史记录 =====
    loadHistory: function() {
      try {
        var stored = localStorage.getItem(HISTORY_KEY);
        if (stored) {
          this.history = JSON.parse(stored) || [];
        }
      } catch (e) {
        this.history = [];
      }
    },
    saveHistory: function() {
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(this.history));
      } catch (e) {}
    },
    addHistory: function(expr, result) {
      this.history.unshift({ expr: expr, result: result, time: Date.now() });
      if (this.history.length > MAX_HISTORY) {
        this.history = this.history.slice(0, MAX_HISTORY);
      }
      this.saveHistory();
    },
    deleteHistory: function(idx) {
      this.history.splice(idx, 1);
      this.saveHistory();
    },
    clearHistory: function() {
      this.history = [];
      this.saveHistory();
    },
    recallExpr: function(item) {
      this.expr = item.expr;
      this.justCalculated = false;
      this.isError = false;
      this.showHistory = false;
    },
    recallResult: function(item) {
      var num = Number(item.result);
      if (!isFinite(num)) {
        this.$store.commit('toast/SHOW_TOAST', { message: '该结果无法回填', type: 'info' });
        return;
      }
      // 负数结果用括号包裹，避免 5--3 这类歧义
      var value = (num < 0) ? '(' + item.result + ')' : item.result;
      if (this.justCalculated || this.isError) {
        this.expr = '';
        this.justCalculated = false;
        this.isError = false;
      }
      this.expr += value;
      this.showHistory = false;
    },
    // ===== 键盘支持 =====
    onKeyboard: function(e) {
      if (!this.active || this.showHistory || e.defaultPrevented) return;
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) return;
      // 计算盘 Enter 始终求值，防止再次输入焦点数字；模式/导航按钮仍按原生语义激活。
      if (tag === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) {
        if (e.key === ' ' || !e.target.closest('.calc-key:not(.key-mode)')) return;
      }
      var key = e.key;
      if (key >= '0' && key <= '9') { e.preventDefault(); this.insert(key); return; }
      if (key === '.') { e.preventDefault(); this.insert('.'); return; }
      if (key === '+') { e.preventDefault(); this.insert('+'); return; }
      if (key === '-') { e.preventDefault(); this.insert('−'); return; }
      if (key === '*') { e.preventDefault(); this.insert('×'); return; }
      if (key === '/') { e.preventDefault(); this.insert('÷'); return; }
      if (key === '^') { e.preventDefault(); this.insert('^'); return; }
      if (key === '%') { e.preventDefault(); this.insert('÷100'); return; }
      if (key === '(' || key === ')') { e.preventDefault(); this.insert(key); return; }
      if (key === '!') { e.preventDefault(); this.insert('!'); return; }
      if (key === ',') { e.preventDefault(); this.insert(','); return; }
      if (key === 'Enter' || key === '=') { e.preventDefault(); this.calculate(); return; }
      if (key === 'Backspace') { e.preventDefault(); this.backspace(); return; }
      if (key === 'Escape') { e.preventDefault(); this.allClear(); return; }
      if (key === 'p' || key === 'P') {
        if (e.ctrlKey || e.altKey) { e.preventDefault(); this.insert('π'); }
      }
      if (key === 'e' || key === 'E') {
        if (e.ctrlKey) { e.preventDefault(); this.insert('e'); }
      }
    }
  }
};
</script>

<style scoped>
.calc-tab, .calc-tab * { box-sizing: border-box; }
.calc-tab { width: 100%; height: 100%; display: flex; flex-direction: column; color: var(--text-primary); background: var(--bg-primary, var(--bg-color)); letter-spacing: 0; }
.calc-tab button { min-height: 44px; font-family: inherit; cursor: pointer; transition: transform .16s ease, opacity .16s ease; }
.calc-tab button:focus { outline: 2px solid var(--ci-link-text); outline-offset: -2px; }
.calc-tab button:disabled { opacity: .5; cursor: default; }
.calc-container { flex: 1; min-height: 0; display: flex; overflow: hidden; position: relative; }
/* 按键有独立最小高度，键盘缩短时滚动整个工作区，不压缩科学盘。 */
.calc-main { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: 8px 20px 16px; overflow-y: auto; -webkit-overflow-scrolling: touch; }
.calc-display { display: grid; grid-template-columns: minmax(0, 1fr) auto; flex-shrink: 0; padding: 10px 16px 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group, 20px); background: var(--card-bg); box-shadow: 0 3px 12px rgba(25, 35, 50, .04); }
.calc-display.display-error { border-color: var(--danger-color); }
.display-mode-row { grid-column: 1 / -1; display: flex; align-items: center; margin-bottom: 4px; }
.mode-badge { min-width: 52px; padding: 8px 12px; border: 0; border-radius: var(--ci-radius-control, 999px); background: transparent; color: var(--ci-secondary-text); font-size: 13px; font-weight: 600; }
.mode-badge + .mode-badge { margin-left: 4px; }
.mode-badge.active { background: var(--ci-sidebar-selected); color: var(--ci-link-text); }
.display-history-btn { margin-left: auto; width: 44px; border: 0; border-radius: 50%; background: var(--ci-sidebar-bg); color: var(--ci-link-text); font-size: 17px; }
.display-expr { grid-column: 1; grid-row: 2; min-width: 0; min-height: 24px; overflow-x: auto; white-space: nowrap; text-align: right; color: var(--ci-secondary-text); font: 15px/24px 'SF Mono', 'Menlo', 'Consolas', monospace; scrollbar-width: none; }
.display-expr::-webkit-scrollbar { display: none; }
.display-result { grid-column: 1; grid-row: 3; min-width: 0; text-align: right; overflow-wrap: anywhere; word-break: break-all; font-family: 'SF Mono', 'Menlo', 'Consolas', monospace; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.2; }
.display-result.result-large { font-size: 40px; }
.display-result.result-medium { font-size: 34px; }
.display-result.result-small { font-size: 28px; }
.display-result.result-xs { font-size: 22px; }
.display-error .display-result { color: var(--danger-color); }
.display-memory-row { grid-column: 2; grid-row: 2 / 4; display: flex; align-items: center; align-self: end; margin-left: 20px; }
.memory-indicator { color: var(--ci-link-text); font-size: 13px; font-weight: 700; margin-right: 8px; }
.memory-chips { display: flex; }
.memory-chip { min-width: 44px; padding: 8px; border: 0; border-radius: var(--ci-radius-row, 12px); background: var(--ci-sidebar-bg); color: var(--ci-link-text); font-size: 13px; font-weight: 600; }
.memory-chip + .memory-chip { margin-left: 4px; }
.memory-chip.chip-dim { color: var(--ci-secondary-text); }
.calc-keypad { flex: 1 0 auto; display: flex; min-height: 252px; margin-top: 12px; }
.keypad-section { flex: 1; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-template-rows: repeat(5, minmax(44px, 1fr)); grid-gap: 8px; min-width: 0; min-height: 252px; }
.keypad-scientific { margin-right: 12px; }
.calc-key { min-width: 0; min-height: 44px; padding: 4px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row, 12px); display: flex; align-items: center; justify-content: center; background: var(--card-bg); color: var(--text-primary); font-size: 22px; font-weight: 600; -webkit-tap-highlight-color: transparent; user-select: none; box-shadow: 0 1px 2px rgba(25, 35, 50, .04); }
.calc-key:active { transform: scale(.96); }
.key-function { background: var(--ci-sidebar-bg); font-size: 16px; font-weight: 500; }
.key-operator { background: var(--ci-action-fill); color: #fff; font-size: 24px; border-color: transparent; }
.key-clear { background: var(--ci-sidebar-selected); font-size: 18px; }
.key-clear-danger { color: var(--danger-color); background: rgba(var(--danger-rgb), .1); font-size: 18px; }
.key-mode { background: var(--ci-sidebar-bg); color: var(--ci-link-text); font-size: 15px; }
.key-mode.key-active { color: #fff; background: var(--ci-action-fill); }
/* 历史为实色浮层，避免玻璃叠加，回填按钮可通过键盘操作。 */
.history-mask { position: absolute; top: 0; right: 0; bottom: 0; left: 0; z-index: 20; display: flex; justify-content: flex-end; background: rgba(0, 0, 0, .28); }
.calc-history { width: 340px; max-width: 100%; display: flex; flex-direction: column; min-height: 0; background: var(--card-bg); border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-panel, 28px) 0 0 var(--ci-radius-panel, 28px); box-shadow: -8px 0 32px rgba(0, 0, 0, .12); }
.history-header { flex-shrink: 0; padding: 8px 12px 8px 18px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--ci-divider); }
.history-header h3 { margin: 0; font-size: 18px; font-weight: 600; }
.history-actions { display: flex; }
.history-action, .hi-del { width: 44px; border: 0; border-radius: 50%; background: transparent; color: var(--ci-secondary-text); font-size: 15px; }
.history-list { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px; }
.history-empty { padding: 32px 16px; text-align: center; color: var(--ci-secondary-text); }
.history-empty i { display: block; margin-bottom: 12px; font-size: 32px; color: var(--ci-link-text); }
.history-empty p { margin: 0; font-size: 15px; line-height: 24px; }
.history-item { padding: 4px 8px 8px; border-bottom: 1px solid var(--ci-divider); }
.hi-top { display: flex; align-items: center; justify-content: space-between; }
.hi-time { font-size: 13px; color: var(--ci-secondary-text); }
.history-expr, .history-result { display: block; width: 100%; text-align: left; padding: 10px 6px; border: 0; border-radius: var(--ci-radius-row, 12px); background: transparent; word-break: break-all; font: 15px/24px 'SF Mono', 'Menlo', monospace; color: var(--ci-secondary-text); }
.history-result { font-size: 18px; font-weight: 600; color: var(--ci-link-text); }
.history-expr:hover, .history-result:hover, .history-action:hover, .hi-del:hover { background: var(--ci-sidebar-bg); }
.history-tip { flex-shrink: 0; padding: 10px 14px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); text-align: center; border-top: 1px solid var(--ci-divider); }
.history-fade-enter-active, .history-fade-leave-active { transition: opacity .18s ease; }
.history-fade-enter, .history-fade-leave-to { opacity: 0; }
@media (max-width: 699px) {
  .calc-main { padding: 8px 12px 16px; }
  .calc-keypad { flex-direction: column; flex-grow: 0; }
  .keypad-scientific { margin: 0 0 12px; }
  .display-memory-row { grid-column: 1 / -1; grid-row: 4; justify-content: flex-end; margin: 8px 0 0; }
  .display-result.result-large { font-size: 34px; }
  .display-result.result-medium { font-size: 29px; }
  .display-result.result-small { font-size: 25px; }
  .display-result.result-xs { font-size: 20px; }
  .calc-history { border-radius: var(--ci-radius-group, 20px) 0 0 var(--ci-radius-group, 20px); }
}
@media (prefers-reduced-motion: reduce) {
  .calc-tab button, .history-fade-enter-active, .history-fade-leave-active { transition: none; }
  .calc-tab button:active { transform: none; }
}
</style>
