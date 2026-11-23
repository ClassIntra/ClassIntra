<template>
  <div class="tools-tab">
    <!-- 二级切换 -->
    <div class="tool-seg" role="group" aria-label="专业工具">
      <button
        v-for="t in toolDefs"
        :key="t.value"
        class="tool-seg-btn"
        :class="{ active: subTab === t.value }"
        :aria-pressed="subTab === t.value ? 'true' : 'false'"
        @click="subTab = t.value"
      >
        <i :class="t.icon"></i>{{ t.label }}
      </button>
    </div>

    <div class="tool-body scrollbar-thin">
      <!-- ============ 解方程 ============ -->
      <div v-if="subTab === 'solver'" class="tool-block">
        <div class="tool-mode-row">
          <button class="tool-mode-btn" :class="{ active: solverMode === 'quadratic' }" :aria-pressed="solverMode === 'quadratic' ? 'true' : 'false'" @click="solverMode = 'quadratic'">一元二次</button>
          <button class="tool-mode-btn" :class="{ active: solverMode === 'free' }" :aria-pressed="solverMode === 'free' ? 'true' : 'false'" @click="solverMode = 'free'">任意方程</button>
        </div>

        <!-- 结构化二次方程 -->
        <div v-if="solverMode === 'quadratic'" class="tool-card">
          <div class="solver-inputs">
            <div class="solver-field">
              <label>a</label>
              <input v-model="quad.a" aria-label="二次项系数 a" type="text" inputmode="text" spellcheck="false" placeholder="1" />
            </div>
            <div class="solver-field">
              <label>b</label>
              <input v-model="quad.b" aria-label="一次项系数 b" type="text" spellcheck="false" placeholder="-3" />
            </div>
            <div class="solver-field">
              <label>c</label>
              <input v-model="quad.c" aria-label="常数项 c" type="text" spellcheck="false" placeholder="2" />
            </div>
          </div>
          <div class="free-error" role="alert" v-if="quadResult.type === 'invalid'">请输入有效的系数或表达式</div>
          <div class="solver-equation" v-if="quadResult.type !== 'invalid'">
            {{ quadEquationText }}
          </div>
          <div class="solver-result" v-if="quadResult && quadResult.type !== 'invalid'">
            <!-- 一元一次 -->
            <template v-if="quadResult.type === 'linear'">
              <div class="sr-badge">一元一次方程</div>
              <div class="sr-line">x = <b>{{ fmt(quadResult.root) }}</b></div>
            </template>
            <template v-else-if="quadResult.type === 'identity'">
              <div class="sr-badge">恒等式</div>
              <div class="sr-line">0 = 0，任意 x 都成立</div>
            </template>
            <template v-else-if="quadResult.type === 'none'">
              <div class="sr-badge">无解</div>
              <div class="sr-line">a = b = 0 且 c ≠ 0</div>
            </template>
            <template v-else-if="quadResult.type === 'real2'">
              <div class="sr-badge ok">Δ = {{ fmt(quadResult.delta) }} &gt; 0 · 两个不等实根</div>
              <div class="sr-line">x₁ = <b>{{ fmt(quadResult.root1) }}</b></div>
              <div class="sr-line">x₂ = <b>{{ fmt(quadResult.root2) }}</b></div>
            </template>
            <template v-else-if="quadResult.type === 'real1'">
              <div class="sr-badge">Δ = 0 · 二重实根</div>
              <div class="sr-line">x₁ = x₂ = <b>{{ fmt(quadResult.root) }}</b></div>
            </template>
            <template v-else-if="quadResult.type === 'complex'">
              <div class="sr-badge warn">Δ = {{ fmt(quadResult.delta) }} &lt; 0 · 共轭虚根</div>
              <div class="sr-line">x = <b>{{ fmt(quadResult.re) }} ± {{ fmtAbs(quadResult.im) }}i</b></div>
            </template>
            <!-- 补充信息 -->
            <template v-if="quadResult.sum !== undefined">
              <div class="sr-divider"></div>
              <div class="sr-extra">
                <span>韦达定理：x₁+x₂ = {{ fmt(quadResult.sum) }}，x₁·x₂ = {{ fmt(quadResult.product) }}</span>
                <span>顶点：( {{ fmt(quadResult.vertex.x) }}，{{ fmt(quadResult.vertex.y) }} ) · 开口{{ quadResult.opensUp ? '向上' : '向下' }}</span>
              </div>
            </template>
          </div>
        </div>

        <!-- 任意方程数值解 -->
        <div v-else class="tool-card">
          <div class="free-solver-row">
            <input
              v-model="freeEquation" aria-label="待求解方程"
              class="free-input"
              placeholder="如 x^3-2x-5=0 或 sin(x)=0.5"
              spellcheck="false"
              @keyup.enter="solveFree"
            />
            <button class="tool-primary-btn" @click="solveFree">求解</button>
          </div>
          <div v-if="freeResult.error" class="free-error" role="alert">{{ freeResult.error }}</div>
          <div v-else-if="freeResult.roots.length" class="free-roots">
            <div class="sr-badge ok">找到 {{ freeResult.roots.length }} 个实根</div>
            <div class="free-root" v-for="(r, idx) in freeResult.roots" :key="idx">
              x<sub>{{ idx + 1 }}</sub> = <b>{{ fmt(r) }}</b>
            </div>
          </div>
          <div v-else-if="freeResult.done" class="free-none">未找到实根（可能只有虚根）</div>
          <div class="tool-hint">数值解：在 [-10⁶, 10⁶] 内扫描变号点并二分逼近，可能与理论根有微小误差</div>
        </div>
      </div>

      <!-- ============ 统计 ============ -->
      <div v-else-if="subTab === 'stats'" class="tool-block">
        <div class="tool-card">
          <textarea
            v-model="statsInput" aria-label="统计数据"
            class="stats-input"
            rows="3"
            placeholder="输入一组数据（空格/逗号/换行分隔）：&#10;85 90 78 92 88"
          ></textarea>
          <div v-if="statsData.invalid.length" class="stats-invalid">
            无法识别：{{ statsData.invalid.join('、') }}
          </div>
        </div>
        <div v-if="stats" class="tool-card stats-grid">
          <div class="stat-item"><span class="stat-label">个数 n</span><span class="stat-value">{{ stats.n }}</span></div>
          <div class="stat-item"><span class="stat-label">总和 Σ</span><span class="stat-value">{{ fmt(stats.sum) }}</span></div>
          <div class="stat-item highlight"><span class="stat-label">平均值</span><span class="stat-value">{{ fmt(stats.mean) }}</span></div>
          <div class="stat-item"><span class="stat-label">中位数</span><span class="stat-value">{{ fmt(stats.median) }}</span></div>
          <div class="stat-item"><span class="stat-label">众数</span><span class="stat-value">{{ stats.modes.length ? stats.modes.join('、') : '无' }}</span></div>
          <div class="stat-item"><span class="stat-label">最大值</span><span class="stat-value">{{ fmt(stats.max) }}</span></div>
          <div class="stat-item"><span class="stat-label">最小值</span><span class="stat-value">{{ fmt(stats.min) }}</span></div>
          <div class="stat-item"><span class="stat-label">极差</span><span class="stat-value">{{ fmt(stats.range) }}</span></div>
          <div class="stat-item"><span class="stat-label">方差 σ²（总体）</span><span class="stat-value">{{ fmt(stats.varianceP) }}</span></div>
          <div class="stat-item"><span class="stat-label">标准差 σ（总体）</span><span class="stat-value">{{ fmt(stats.stdP) }}</span></div>
          <div class="stat-item" v-if="stats.varianceS !== null"><span class="stat-label">方差 s²（样本）</span><span class="stat-value">{{ fmt(stats.varianceS) }}</span></div>
          <div class="stat-item" v-if="stats.stdS !== null"><span class="stat-label">标准差 s（样本）</span><span class="stat-value">{{ fmt(stats.stdS) }}</span></div>
        </div>
        <div v-else class="tool-empty"><i class="fa-solid fa-chart-simple"></i><p>输入数据后自动计算</p></div>
      </div>

      <!-- ============ 日期 ============ -->
      <div v-else-if="subTab === 'date'" class="tool-block">
        <!-- 两日期差 -->
        <div class="tool-card">
          <div class="tc-title"><i class="fa-solid fa-calendar-days"></i> 两日期相差</div>
          <div class="date-pair">
            <input type="date" v-model="dateA" aria-label="开始日期" class="date-input" />
            <span class="date-sep">→</span>
            <input type="date" v-model="dateB" aria-label="结束日期" class="date-input" />
          </div>
          <div v-if="dateDiffResult" class="date-result">
            <div class="sr-line">相差 <b>{{ dateDiffResult.days }}</b> 天（{{ dateDiffResult.weeks }} 周 + {{ dateDiffResult.remainDays }} 天）</div>
            <div class="sr-extra"><span>{{ dateA }} 是{{ weekdayName(dateA) }} · {{ dateB }} 是{{ weekdayName(dateB) }}</span></div>
          </div>
        </div>
        <!-- 日期推算 -->
        <div class="tool-card">
          <div class="tc-title"><i class="fa-solid fa-calendar-plus"></i> 日期推算</div>
          <div class="date-shift-row">
            <input type="date" v-model="dateS" aria-label="推算起始日期" class="date-input" />
            <select v-model="shiftUnit" aria-label="推算单位" class="shift-select">
              <option value="day">天</option>
              <option value="week">周</option>
              <option value="month">月</option>
            </select>
            <input type="number" v-model="shiftAmount" aria-label="推算数量" class="shift-num" />
          </div>
          <div class="tool-hint">负数表示往前推（如 -7 = 7 天前）</div>
          <div v-if="shiftResult" class="date-result">
            <div class="sr-line"><b>{{ shiftResult }}</b>（{{ weekdayName(shiftResult) }}）</div>
            <div v-if="shiftLunar" class="sr-extra"><span>{{ shiftLunar }}</span></div>
          </div>
        </div>
      </div>

      <!-- ============ 进制 ============ -->
      <div v-else class="tool-block">
        <div class="tool-card">
          <div class="tc-title"><i class="fa-solid fa-binary"></i> 进制转换</div>
          <div class="base-row" v-for="b in bases" :key="b.radix">
            <span class="base-label">{{ b.label }}<sub>{{ b.radix }}</sub></span>
            <input
              v-model="b.value"
              :aria-label="b.label + '数值'"
              class="base-input"
              :spellcheck="false"
              :placeholder="b.radix === 10 ? '如 255' : '如 ' + b.sample"
              @input="onBaseInput(b)"
            />
          </div>
          <div v-if="baseError" class="free-error">{{ baseError }}</div>
          <div class="tool-hint">支持小数与负数，输入任一进制，其余自动更新</div>
          <div v-if="binaryGrouped" class="binary-grouped">二进制分组：{{ binaryGrouped }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import { evaluate, formatResult } from '../calc-parser.js';
import {
  solveQuadratic,
  solveEquationFree,
  parseNumberList,
  computeStats,
  parseBaseString,
  toBaseString,
  groupBinary,
  dateDiff,
  shiftDate,
  weekdayName
} from '../calc-tools.js';
import { getDateInfo } from '@/utils/lunar-helper.js';

var TOOL_DEFS = [
  { value: 'solver', label: '解方程', icon: 'fa-solid fa-square-root-variable' },
  { value: 'stats', label: '统计', icon: 'fa-solid fa-chart-simple' },
  { value: 'date', label: '日期', icon: 'fa-solid fa-calendar-days' },
  { value: 'base', label: '进制', icon: 'fa-solid fa-shuffle' }
];

// 'YYYY-MM-DD' 默认值
function todayStr(offsetDays) {
  var d = new Date();
  if (offsetDays) d.setDate(d.getDate() + offsetDays);
  var y = d.getFullYear();
  var m = d.getMonth() + 1;
  var day = d.getDate();
  return y + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
}

export default {
  name: 'ToolsTab',
  data: function() {
    return {
      toolDefs: TOOL_DEFS,
      subTab: 'solver',
      // 解方程
      solverMode: 'quadratic',
      quad: { a: '1', b: '-3', c: '2' },
      freeEquation: '',
      freeResult: { roots: [], error: '', done: false },
      // 统计
      statsInput: '',
      // 日期
      dateA: todayStr(0),
      dateB: todayStr(30),
      dateS: todayStr(0),
      shiftUnit: 'day',
      shiftAmount: '7',
      // 进制
      bases: [
        { radix: 2, label: '二进制', value: '11111111', sample: '1011 0101' },
        { radix: 8, label: '八进制', value: '377', sample: '377' },
        { radix: 10, label: '十进制', value: '255', sample: '255' },
        { radix: 16, label: '十六进制', value: 'ff', sample: 'ff' }
      ],
      baseError: ''
    };
  },
  computed: {
    quadResult: function() {
      return solveQuadratic(this.quad.a, this.quad.b, this.quad.c);
    },
    quadEquationText: function() {
      var a = Number(this.parsedCoef(this.quad.a));
      var b = Number(this.parsedCoef(this.quad.b));
      var c = Number(this.parsedCoef(this.quad.c));
      if (isNaN(a) || isNaN(b) || isNaN(c)) return '';
      var parts = [];
      // ax²
      if (a !== 0) {
        parts.push(a === 1 ? 'x²' : (a === -1 ? '-x²' : fmtCoef(a) + 'x²'));
      }
      // bx
      if (b !== 0) {
        var bAbs = Math.abs(b);
        var bStr = (bAbs === 1) ? 'x' : fmtCoef(bAbs) + 'x';
        parts.push((b > 0 ? (parts.length ? '+ ' : '') : '- ') + bStr);
      }
      if (c !== 0 || parts.length === 0) {
        parts.push((c > 0 ? (parts.length ? '+ ' : '') : (parts.length ? '- ' : '')) + fmtCoef(Math.abs(c)));
      }
      return parts.join(' ') + ' = 0';
    },
    parsedCoef: function() {
      var self = this;
      return function(v) {
        if (v === '' || v === undefined) return 0;
        var n = Number(v);
        if (isFinite(n)) return n;
        try {
          return self._evalSafe(v);
        } catch (e) { return NaN; }
      };
    },
    statsData: function() {
      return parseNumberList(this.statsInput);
    },
    stats: function() {
      if (!this.statsData.values.length) return null;
      return computeStats(this.statsData.values);
    },
    dateDiffResult: function() {
      var r = dateDiff(this.dateA, this.dateB);
      return r || null;
    },
    shiftResult: function() {
      var r = shiftDate(this.dateS, this.shiftAmount, this.shiftUnit);
      return r || null;
    },
    shiftLunar: function() {
      if (!this.shiftResult) return '';
      var info = this._lunarInfo(this.shiftResult);
      if (!info) return '';
      return this._formatLunar(info);
    },
    binaryGrouped: function() {
      var b2 = this.bases[0];
      if (!b2.value) return '';
      return groupBinary(b2.value.replace(/\s+/g, ''));
    }
  },
  mounted: function() {
    var self = this;
    // 农历库（302KB）按需加载：日期工具先显示公历，库就绪后重渲染补农历
    self._onLunarReady = function() {
      self.$forceUpdate();
    };
    window.addEventListener('ci-lunar-ready', self._onLunarReady);
  },
  beforeDestroy: function() {
    if (this._onLunarReady) {
      window.removeEventListener('ci-lunar-ready', this._onLunarReady);
      this._onLunarReady = null;
    }
  },
  methods: {
    fmt: function(v) {
      if (typeof v !== 'number') return String(v);
      return formatResult(v);
    },
    fmtAbs: function(v) {
      if (typeof v !== 'number') return String(v);
      return formatResult(Math.abs(v));
    },
    _evalSafe: function(expr) {
      return evaluate(expr, { mode: 'RAD', variables: {} });
    },
    solveFree: function() {
      var r = solveEquationFree(this.freeEquation, { mode: 'RAD' });
      r.done = true;
      this.freeResult = r;
    },
    onBaseInput: function(item) {
      var clean = String(item.value || '').replace(/\s+/g, '');
      if (!clean) {
        this.baseError = '';
        return;
      }
      var res = parseBaseString(clean, item.radix);
      if (res.error) {
        this.baseError = item.label + '输入：' + res.error;
        return;
      }
      this.baseError = '';
      for (var i = 0; i < this.bases.length; i++) {
        var other = this.bases[i];
        if (other.radix === item.radix) continue;
        other.value = toBaseString(res.value, other.radix);
      }
    },
    _lunarInfo: function(dateStr) {
      var parts = dateStr.split('-');
      var d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      try { return getDateInfo(d); } catch (e) { return null; }
    },
    _formatLunar: function(info) {
      var parts = [];
      if (info.solarFestivals && info.solarFestivals.length) parts.push(info.solarFestivals[0]);
      if (info.lunarFestivals && info.lunarFestivals.length) parts.push(info.lunarFestivals[0]);
      if (info.solarTerm) parts.push(info.solarTerm);
      if (info.lunar) parts.push('农历' + info.lunar.lunarMonthName + '月' + info.lunar.lunarDayName);
      return parts.join(' · ');
    },
    weekdayName: weekdayName
  }
};

// 系数格式化：整数不带小数点，浮点去尾零
function fmtCoef(n) {
  if (Number.isInteger(n)) return String(n);
  return String(parseFloat(n.toPrecision(8)));
}
</script>

<style scoped>
.tools-tab, .tools-tab * { box-sizing: border-box; }
.tools-tab { width: 100%; height: 100%; display: flex; flex-direction: column; overflow: hidden; background: var(--bg-primary, var(--bg-color)); color: var(--text-primary); letter-spacing: 0; }
.tools-tab button { min-height: 44px; font-family: inherit; cursor: pointer; transition: transform .16s ease, opacity .16s ease; }
.tools-tab button:focus, .tools-tab input:focus, .tools-tab textarea:focus, .tools-tab select:focus { outline: 2px solid var(--ci-link-text); outline-offset: -2px; }
.tools-tab button:disabled { opacity: .5; cursor: default; }
.tool-seg { display: flex; flex-shrink: 0; padding: 4px 20px 12px; overflow-x: auto; }
.tool-seg-btn { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; padding: 8px 16px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control, 999px); background: var(--card-bg); color: var(--ci-secondary-text); font-size: 15px; font-weight: 500; white-space: nowrap; }
.tool-seg-btn + .tool-seg-btn { margin-left: 8px; }
.tool-seg-btn i { margin-right: 8px; font-size: 14px; }
.tool-seg-btn.active { color: var(--ci-link-text); background: var(--ci-sidebar-selected); border-color: transparent; font-weight: 600; }
.tool-body { flex: 1; min-height: 0; width: 100%; max-width: 820px; margin: 0 auto; overflow-y: auto; padding: 4px 20px 20px; -webkit-overflow-scrolling: touch; }
.tool-block { min-width: 0; }
/* 专业工具采用分组工作面：输入有边界、结果以分隔线区分，避免逐层套卡。 */
.tool-card { min-width: 0; padding: 16px 20px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group, 20px); background: var(--card-bg); }
.tool-card + .tool-card { margin-top: 12px; }
.tool-card > * + * { margin-top: 12px; }
.tc-title { display: flex; align-items: center; font-size: 17px; line-height: 24px; font-weight: 600; }
.tc-title i { color: var(--ci-link-text); margin-right: 8px; font-size: 16px; }
.tool-hint, .sr-extra, .binary-grouped { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; overflow-wrap: break-word; }
.tool-empty { text-align: center; padding: 28px 16px; color: var(--ci-secondary-text); }
.tool-empty i { display: block; margin-bottom: 10px; font-size: 32px; color: var(--ci-link-text); }
.tool-empty p { margin: 0; font-size: 15px; line-height: 24px; }
.tool-mode-row { display: flex; padding: 4px; margin-bottom: 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control, 999px); background: var(--ci-sidebar-bg); }
.tool-mode-btn { flex: 1; min-width: 0; padding: 8px 12px; border: 0; border-radius: var(--ci-radius-control, 999px); background: transparent; color: var(--ci-secondary-text); font-size: 15px; font-weight: 600; }
.tool-mode-btn + .tool-mode-btn { margin-left: 4px; }
.tool-mode-btn.active { color: var(--ci-link-text); background: var(--card-bg); box-shadow: 0 2px 6px rgba(25, 35, 50, .06); }
.solver-inputs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-gap: 12px; }
.solver-field { min-width: 0; }
.solver-field label { display: block; margin-bottom: 6px; font-size: 15px; line-height: 20px; color: var(--ci-secondary-text); font-weight: 600; }
.tools-tab input, .tools-tab select, .tools-tab textarea { min-width: 0; min-height: 44px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row, 12px); padding: 10px 12px; background: var(--bg-secondary, var(--bg-color)); color: var(--text-primary); font: 16px/24px 'SF Mono', 'Menlo', 'Consolas', monospace; }
.tools-tab input::placeholder, .tools-tab textarea::placeholder { color: var(--ci-secondary-text); opacity: 1; }
.solver-field input { width: 100%; }
.solver-equation { font: 17px/28px 'SF Mono', 'Menlo', monospace; font-weight: 600; text-align: center; overflow-wrap: break-word; }
.solver-result, .date-result { border-top: 1px solid var(--ci-divider); padding-top: 14px; }
.solver-result > * + *, .date-result > * + * { margin-top: 8px; }
.sr-badge { display: inline-block; border-radius: var(--ci-radius-control, 999px); padding: 4px 10px; font-size: 13px; line-height: 20px; font-weight: 600; background: var(--ci-sidebar-bg); color: var(--ci-secondary-text); }
.sr-badge.ok { color: var(--ci-link-text); background: var(--ci-sidebar-selected); }
.sr-badge.warn { color: var(--text-primary); background: rgba(var(--warning-rgb), .12); }
.sr-line, .free-root { font: 16px/28px 'SF Mono', 'Menlo', monospace; overflow-wrap: anywhere; word-break: break-word; }
.sr-line b, .free-root b { color: var(--ci-link-text); font-size: 20px; font-weight: 600; }
.sr-divider { height: 1px; background: var(--ci-divider); }
.sr-extra { display: flex; flex-direction: column; }
.sr-extra span + span { margin-top: 4px; }
.free-solver-row { display: flex; }
.free-input { flex: 1; width: 0; }
.tool-primary-btn { margin-left: 8px; flex-shrink: 0; padding: 8px 18px; border: 0; border-radius: var(--ci-radius-control, 999px); background: var(--ci-action-fill); color: #fff; font-size: 15px; font-weight: 600; }
.tool-primary-btn:active { transform: scale(.97); }
.free-error, .stats-invalid { font-size: 13px; line-height: 20px; color: var(--danger-color); overflow-wrap: break-word; }
.free-roots > * + * { margin-top: 8px; }
.free-none { color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; }
.stats-input { width: 100%; resize: vertical; }
/* 统计结果为平整数据网格，保留专业信息密度。 */
.tool-card.stats-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-gap: 0; padding: 0 12px; }
.stat-item { min-width: 0; margin: 0; padding: 12px 8px; border-bottom: 1px solid var(--ci-divider); display: flex; flex-direction: column; }
.stat-item.highlight { background: var(--ci-sidebar-bg); }
.stat-label { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.stat-value { margin-top: 4px; font: 19px/28px 'SF Mono', 'Menlo', monospace; font-weight: 600; word-break: break-all; }
.stat-item.highlight .stat-value { color: var(--ci-link-text); }
.date-pair { display: flex; align-items: center; }
.date-input { flex: 1; width: 0; }
.date-sep { margin: 0 12px; color: var(--ci-secondary-text); }
.date-shift-row { display: flex; align-items: center; }
.shift-select { width: 76px; margin-left: 8px; }
.shift-num { width: 100px; margin-left: 8px; }
.base-row { display: flex; align-items: center; }
.base-label { width: 88px; flex-shrink: 0; color: var(--ci-secondary-text); font-size: 15px; font-weight: 600; }
.base-label sub { margin-left: 3px; font-size: 12px; }
.base-input { flex: 1; width: 0; }
.binary-grouped { font-family: 'SF Mono', 'Menlo', monospace; word-break: break-all; }
@media (max-width: 600px) {
  .tool-seg { padding: 4px 12px 12px; }
  .tool-seg-btn { padding: 8px 12px; }
  .tool-body { padding: 4px 12px 16px; }
  .tool-card { padding: 14px; }
  .tool-card.stats-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 0 8px; }
  .solver-inputs { grid-gap: 8px; }
  .date-pair { flex-wrap: wrap; }
  .date-pair .date-input { flex-basis: 100%; width: 100%; }
  .date-sep { margin: 4px auto; transform: rotate(90deg); }
  .date-shift-row { flex-wrap: wrap; }
  .date-shift-row .date-input { flex-basis: 100%; width: 100%; margin-bottom: 8px; }
  .shift-select { flex: 1; margin-left: 0; }
  .shift-num { flex: 1; }
  .base-label { width: 80px; font-size: 14px; }
}
@media (prefers-reduced-motion: reduce) { .tools-tab button { transition: none; } .tool-primary-btn:active { transform: none; } }
</style>
