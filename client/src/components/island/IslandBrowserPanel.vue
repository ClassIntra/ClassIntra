<template>
  <div class="island-body">
    <div class="panel-head">
      <span class="panel-title">浏览器</span>
      <button type="button" class="panel-close" aria-label="收起浏览器" @click.stop="$emit('cancel')">
        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
      </button>
    </div>
    <div class="browser-row">
      <i class="fa-solid fa-globe browser-globe" aria-hidden="true"></i>
      <input
        ref="input"
        :value="url"
        class="browser-input"
        type="text"
        inputmode="url"
        aria-label="输入网址"
        placeholder="输入网址"
        autocomplete="off"
        autocapitalize="none"
        :spellcheck="false"
        @input="$emit('update:url', $event.target.value)"
        @keydown.enter.prevent="$emit('submit')"
        @keydown.escape.stop.prevent="$emit('cancel')"
      />
      <button type="button" class="browser-go" aria-label="前往网址" :disabled="!url.trim()" @click.stop="$emit('submit')">
        <i class="fa-solid fa-arrow-right" aria-hidden="true"></i>
      </button>
    </div>
    <button type="button" class="browser-home" @click.stop="$emit('open-home')">打开浏览器首页<i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
  </div>
</template>

<script>
export default {
  name: 'IslandBrowserPanel',
  props: {
    url: { type: String, default: '' }
  },
  methods: {
    focus: function() {
      if (this.$refs.input) this.$refs.input.focus({ preventScroll: true });
    }
  }
};
</script>

<style scoped>
.panel-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; padding-left: 12px; }
.panel-title { font-size: 13px; font-weight: 600; line-height: 20px; color: var(--island-black-secondary, #b8b8bf); }
.panel-close {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border: none;
  border-radius: var(--island-black-pill, 9999px);
  background: transparent;
  color: var(--island-black-secondary, #b8b8bf);
  font-size: 16px;
  cursor: pointer;
}
.browser-row {
  display: flex;
  align-items: center;
  min-height: 48px;
  padding: 4px 4px 4px 12px;
  border-radius: var(--island-black-inner-radius, 16px);
  background: var(--island-black-control, #121214);
  box-shadow: 0 0 0 1px var(--island-black-line, #303034) inset;
}
.browser-globe { flex-shrink: 0; margin-right: 10px; font-size: 17px; color: var(--island-black-secondary, #b8b8bf); }
.browser-input {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  font-size: 14px;
  line-height: 20px;
  color: var(--island-black-text, #f5f5f7);
  caret-color: var(--island-black-text, #f5f5f7);
  user-select: text;
  -webkit-user-select: text;
}
.browser-input::placeholder { color: var(--island-black-muted, #98989f); opacity: 1; }
.browser-go {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  min-width: 44px;
  min-height: 44px;
  margin-left: 8px;
  padding: 0;
  border: none;
  border-radius: var(--island-black-inner-radius, 16px);
  background: var(--island-black-hover, #202023);
  color: var(--island-black-text, #f5f5f7);
  font-size: 16px;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard);
}
.browser-go:hover:not(:disabled),
.panel-close:hover { background: var(--island-black-pressed, #2a2a2e); }
.browser-go:disabled { color: var(--island-black-muted, #98989f); background: transparent; cursor: default; }
.browser-row:focus-within { box-shadow: 0 0 0 1px var(--island-black-secondary, #b8b8bf) inset; }
.browser-input:focus,
.browser-go:focus,
.panel-close:focus { outline: 2px solid var(--island-black-text, #f5f5f7); outline-offset: -3px; }
/* 地址栏在黑色岛内独立呈现，覆盖共享输入框的蓝色聚焦阴影。 */
.browser-input:focus { outline: none; box-shadow: none; }
.browser-home { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 44px; margin-top: 8px; padding: 8px 12px; border: 0; border-radius: var(--island-black-inner-radius, 16px); color: var(--island-black-secondary, #c7c7cc); background: transparent; font: inherit; font-size: 13px; cursor: pointer; }
.browser-home:hover { background: var(--island-black-hover, #242426); color: #fff; }
.browser-home:focus { outline: 2px solid #f5f5f7; outline-offset: -3px; }
</style>
