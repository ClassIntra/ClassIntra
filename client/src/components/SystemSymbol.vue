<script>
import { systemSymbolDefinition } from '../utils/system-symbols.js';

function symbolSize(size) {
  if (typeof size === 'number') return isFinite(size) && size > 0 ? size : 20;
  if (typeof size === 'string') {
    var value = size.trim();
    if (/^(?:\d+(?:\.\d+)?|\.\d+)(?:px|em|rem|%|vh|vw|vmin|vmax|ch|ex)?$/.test(value) && parseFloat(value) > 0) return value;
  }
  return 20;
}

export default {
  name: 'SystemSymbol',
  inheritAttrs: false,
  props: {
    name: {
      type: String,
      default: 'info'
    },
    size: {
      type: [Number, String],
      default: 20
    }
  },
  render: function(createElement) {
    var definition = systemSymbolDefinition(this.name);
    var size = symbolSize(this.size);
    return createElement('svg', {
      class: 'system-symbol',
      attrs: {
        xmlns: 'http://www.w3.org/2000/svg',
        width: size,
        height: size,
        viewBox: definition.viewBox,
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': definition.strokeWidth,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
        focusable: 'false'
      }
    }, definition.paths.map(function(path, index) {
      return createElement('path', { key: index, attrs: { d: path } });
    }));
  }
};
</script>

<style scoped>
.system-symbol {
  display: inline-block;
  flex-shrink: 0;
  vertical-align: -0.125em;
}
</style>
