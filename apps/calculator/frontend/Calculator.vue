<template>
  <div class="calc-page">
    <AppNavBar title="计算器" />
    <nav class="tab-bar" aria-label="计算器功能">
          <button
            v-for="t in tabs"
            :key="t.value"
            class="tab-btn"
            :class="{ active: activeTab === t.value }"
            :aria-pressed="activeTab === t.value ? 'true' : 'false'"
            :aria-label="t.label"
            @click="switchTab(t.value)"
          >
            <i :class="t.icon"></i><span class="tab-label">{{ t.label }}</span>
          </button>
    </nav>

    <div class="tab-content">
      <CalcTab
        v-show="activeTab === 'calc'"
        :angle-mode="angleMode"
        :sci-mode="sciMode"
        :active="activeTab === 'calc'"
        @set-angle="setAngleMode"
        @set-sci="setSciMode"
      />
      <PlotTab
        v-show="activeTab === 'plot'"
        :angle-mode="angleMode"
        @set-angle="setAngleMode"
      />
      <ConvertTab v-show="activeTab === 'convert'" />
      <ToolsTab v-show="activeTab === 'tools'" />
    </div>
  </div>
</template>

<script>
import AppNavBar from '@/components/AppNavBar.vue';
import CalcTab from './components/CalcTab.vue';
import PlotTab from './components/PlotTab.vue';
import ConvertTab from './components/ConvertTab.vue';
import ToolsTab from './components/ToolsTab.vue';

var TABS = [
  { value: 'calc', label: '计算', icon: 'fa-solid fa-calculator' },
  { value: 'plot', label: '绘图', icon: 'fa-solid fa-chart-line' },
  { value: 'convert', label: '换算', icon: 'fa-solid fa-right-left' },
  { value: 'tools', label: '工具', icon: 'fa-solid fa-toolbox' }
];

var TAB_KEY = 'classintra_calc_tab';
var ANGLE_KEY = 'classintra_calc_angle';
var SCI_KEY = 'classintra_calc_keypad_mode';

export default {
  name: 'Calculator',
  components: {
    AppNavBar: AppNavBar,
    CalcTab: CalcTab,
    PlotTab: PlotTab,
    ConvertTab: ConvertTab,
    ToolsTab: ToolsTab
  },
  data: function() {
    return {
      tabs: TABS,
      activeTab: 'calc',
      angleMode: 'DEG',
      sciMode: true
    };
  },
  mounted: function() {
    // 恢复上次的页签 / 角度模式 / 键盘模式
    try {
      var tab = localStorage.getItem(TAB_KEY);
      for (var i = 0; i < TABS.length; i++) {
        if (TABS[i].value === tab) { this.activeTab = tab; break; }
      }
      var angle = localStorage.getItem(ANGLE_KEY);
      if (angle === 'DEG' || angle === 'RAD') this.angleMode = angle;
      var sci = localStorage.getItem(SCI_KEY);
      if (sci === '0') this.sciMode = false;
      else if (sci === '1') this.sciMode = true;
    } catch (e) {}
  },
  methods: {
    switchTab: function(tab) {
      this.activeTab = tab;
      try { localStorage.setItem(TAB_KEY, tab); } catch (e) {}
    },
    setAngleMode: function(mode) {
      if (mode !== 'DEG' && mode !== 'RAD') return;
      this.angleMode = mode;
      try { localStorage.setItem(ANGLE_KEY, mode); } catch (e) {}
    },
    setSciMode: function(on) {
      this.sciMode = !!on;
      try { localStorage.setItem(SCI_KEY, on ? '1' : '0'); } catch (e) {}
    }
  }
};
</script>

<style scoped>
.calc-page {
  position: relative; width: 100%; height: 100%; display: flex; flex-direction: column; overflow: hidden; background: var(--bg-primary, var(--bg-color)); color: var(--text-primary); letter-spacing: 0; }
/* 功能分段独立于浮动导航，窄屏仍保留完整文字与触控面积。 */
.tab-bar { display: flex; flex-shrink: 0; align-self: center; margin: 0 16px 8px; padding: 4px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control, 999px); background: var(--ci-sidebar-bg); max-width: calc(100% - 32px); box-sizing: border-box; }
.tab-btn { display: inline-flex; align-items: center; justify-content: center; min-width: 76px; min-height: 44px; padding: 8px 18px; border: 0; border-radius: var(--ci-radius-control, 999px); background: transparent; color: var(--ci-secondary-text); font: inherit; font-size: 15px; font-weight: 600; white-space: nowrap; cursor: pointer; transition: transform .16s ease, opacity .16s ease; }
.tab-btn + .tab-btn { margin-left: 4px; }
.tab-btn i { margin-right: 8px; font-size: 15px; }
.tab-btn.active { background: var(--card-bg); color: var(--ci-link-text); box-shadow: 0 2px 6px rgba(25, 35, 50, .08); }
.tab-btn:active { transform: scale(.97); }
.tab-btn:focus { outline: 2px solid var(--ci-link-text); outline-offset: -2px; }
.tab-content { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.tab-content > * { flex: 1; min-height: 0; }
@media (max-width: 480px) {
  .tab-bar { margin-right: 12px; margin-left: 12px; max-width: calc(100% - 24px); width: calc(100% - 24px); }
  .tab-btn { flex: 1; min-width: 0; padding: 8px 10px; }
  .tab-btn i { margin-right: 5px; font-size: 13px; }
}
@media (max-height: 420px) { .tab-bar { margin-bottom: 4px; } }
@media (prefers-reduced-motion: reduce) { .tab-btn { transition: none; } .tab-btn:active { transform: none; } }

/* 真正悬浮：功能切换与返回共享首行，不再在正文上方空出一条导航带。 */
.tab-bar { align-self: flex-start; margin-top: 4px; margin-left: 72px; margin-right: 16px; max-width: calc(100% - 88px); }

</style>
