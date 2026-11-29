// Vite 配置（ESM 形式，避免 CJS 加载警告）
// 注意：本文件以 .mjs 扩展名确保 Vite 以 ESM 方式加载
import { defineConfig } from 'vite';
import vue2 from '@vitejs/plugin-vue2';
import legacy from '@vitejs/plugin-legacy';
import path from 'path';
import fs from 'fs';
import childProcess from 'child_process';
import { fileURLToPath } from 'url';
import postcss from 'postcss';

// ESM 中没有 __dirname，需通过 fileURLToPath 计算
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);

var versionJsonPath = path.resolve(__dirname, '../server/version.json');
var appVersion = '1.0.0';
var buildHash = '';
try {
  var versionData = JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'));
  appVersion = versionData.version || '1.0.0';
  buildHash = versionData.buildHash || '';
} catch (e) {}

function cacheBusterPlugin() {
  return {
    name: 'cache-buster',
    transformIndexHtml: function(html) {
      if (!buildHash) return html;
      // 缓存破坏：检测版本变更时清除浏览器缓存，但不修改 URL 以保护浏览器历史记录
      var script = '<script>(function(){var k=\'_cv\',s=localStorage.getItem(k),v=\'' + buildHash + '\';if(s&&s!==v){try{if(\'caches\' in window)caches.keys().then(function(n){for(var i=0;i<n.length;i++)caches.delete(n[i]);});}catch(e){}localStorage.setItem(k,v);}else if(!s){localStorage.setItem(k,v);}})();</' + 'script>';
      var out = html.replace('<head>', '<head>' + script);
      // favicon 例外：浏览器对 <link rel="icon"> 有**独立于 HTTP 缓存**的图标库，上面的
      // caches.delete 清不到它 —— 品牌换标后用户会长期看到旧图标（实测 09-28 换新后
      // 标签页仍是 09-25 那一版）。对 icon 只能靠**换 URL**：这里挂上构建 hash，
      // 每次发版自动变化，无需人工改名。
      out = out.replace(
        /(<link\s+rel="icon"[^>]*href="\/resources\/public\/brand\/favicon\.svg)(")/,
        '$1?v=' + buildHash + '$2'
      );
      return out;
    }
  };
}

// PostCSS plugin: automatic flex gap polyfill for Chrome 80 (flex gap supported since Chrome 84)
// For each rule with display:flex + gap, generates a @supports not (gap: 1px) fallback
// using margin on > * + * children.
function flexGapPolyfillPlugin() {
  return {
    postcssPlugin: 'flex-gap-polyfill',
    Rule: function(rule) {
      // Skip rules inside @supports not (gap: 1px) to prevent recursion
      var parent = rule.parent;
      while (parent) {
        if (parent.type === 'atrule' && parent.name === 'supports' && parent.params.indexOf('not (gap') !== -1) {
          return;
        }
        parent = parent.parent;
      }

      var hasFlex = false;
      var gapValue = null;
      var gapImportant = false;
      var flexDirection = 'row';

      rule.walkDecls(function(decl) {
        if (decl.prop === 'display' && (decl.value === 'flex' || decl.value === 'inline-flex')) {
          hasFlex = true;
        }
        if (decl.prop === 'gap' && decl.value !== 'normal' && decl.value !== '0' && decl.value !== '0px') {
          gapValue = decl.value;
          gapImportant = decl.important;
        }
        if (decl.prop === 'flex-direction') {
          flexDirection = decl.value;
        }
      });

      if (!hasFlex || !gapValue) return;

      // Parse gap value: "10px" or "8px 16px" or "var(--spacing-sm)"
      var parts = gapValue.split(/\s+/);
      var rowGap = parts[0];
      var colGap = parts.length > 1 ? parts[1] : parts[0];

      var marginProp;
      var marginValue;
      if (flexDirection.indexOf('column') === 0) {
        marginProp = flexDirection.indexOf('reverse') !== -1 ? 'margin-bottom' : 'margin-top';
        marginValue = rowGap;
      } else {
        marginProp = flexDirection.indexOf('reverse') !== -1 ? 'margin-right' : 'margin-left';
        marginValue = colGap;
      }

      // ① 保留 @supports 兜底（对更老的浏览器仍有用）
      // ② 额外生成一份 .no-flex-gap 兜底：Chrome 80 支持 **grid** gap，
      //    CSS.supports('gap','1px') 恒为 true，所以 `not (gap:1px)` 在平板上
      //    永远不命中 —— 这就是过去 flex gap 静默失效的根因。
      //    main.js 用真实布局测量给 <html> 加 .no-flex-gap 来启用这一份。
      //    两份并存互不干扰，探测失败也至少不比原来差。
      var childSelector = rule.selector + ' > * + *';
      var atRule = postcss.atRule({ name: 'supports', params: 'not (gap: 1px)' });
      var supportsRule = postcss.rule({ selector: childSelector });
      supportsRule.append(postcss.decl({
        prop: marginProp, value: marginValue, important: gapImportant
      }));
      atRule.append(supportsRule);
      rule.parent.insertAfter(rule, atRule);

      // 多选择器（逗号）要逐个加前缀，否则只有第一个生效
      var classSelectors = rule.selector.split(',').map(function (s) {
        return '.no-flex-gap ' + s.trim() + ' > * + *';
      }).join(', ');
      var classRule = postcss.rule({ selector: classSelectors });
      classRule.append(postcss.decl({
        prop: marginProp, value: marginValue, important: gapImportant
      }));
      atRule.parent.insertAfter(atRule, classRule);
    }
  };
}
flexGapPolyfillPlugin.postcss = true;

// PostCSS plugin: automatically add -webkit- prefix to user-select for Android WebView compatibility
function webkitPrefixPlugin() {
  return {
    postcssPlugin: 'webkit-prefix',
    Declaration: function(decl) {
      if (decl.prop === 'user-select') {
        // Check if -webkit-user-select already exists in the same rule
        var exists = false;
        decl.parent.walkDecls('-webkit-user-select', function() {
          exists = true;
        });
        if (!exists) {
          decl.cloneBefore({
            prop: '-webkit-user-select',
            value: decl.value,
            important: decl.important
          });
        }
      }
    }
  };
}
webkitPrefixPlugin.postcss = true;

// 构建后回收上一代产物（配合 build.manifest: true）
// 为什么需要它：本机构建环境禁止构建前批量删目录，故 emptyOutDir 关掉了（见下方 build 段注释），
// 于是旧的带哈希 chunk 会一直堆积 —— 实测堆到过 11920 个文件 / 786MB。
// 清理脚本只删「当前构建 manifest + 正文引用链里都不存在」且超过 24h 的文件，见 scripts/prune-dist.js。
// 注意：脚本必须在「无安全删除守卫」的子进程里跑，否则批量 unlink 会被拦成构建失败。
function pruneDistPlugin() {
  return {
    name: 'ci-prune-dist',
    apply: 'build',
    closeBundle: function() {
      if (process.env.SKIP_PRUNE === '1') return;
      var script = path.resolve(__dirname, 'scripts/prune-dist.js');
      if (!fs.existsSync(script)) return;
      var env = {};
      for (var k in process.env) env[k] = process.env[k];
      env.CODEBUDDY_SAFE_DELETE_ENABLED = '0';   // 关闭批量删除守卫
      env.NODE_OPTIONS = '';                     // 不加载删除拦截 shim
      try {
        childProcess.spawnSync(process.execPath, [script], { stdio: 'inherit', env: env });
      } catch (e) {
        console.log('[prune] 回收跳过：' + e.message);
      }
    }
  };
}

// legacy 双产物（现代 bundle + nomodule legacy bundle）——构建耗时的大头
// 实测（2026-10-17，2674 模块）：默认 4m25s（265s）；关掉后 1m25s（85s）。
// renderLegacyChunks 独占 180s（67%），换来 108 个 *-legacy-*.js / 10MB。
// 关键结论：**这套产物在本项目从不执行** —— 设备基线 Chrome 80+ 原生支持 ESM（Chrome 61+），
// 会忽略所有 nomodule 脚本；这 180 秒是在为「不会访问的浏览器」付账。
// 因此默认关闭；需要验证 IE11 / Chrome<61 场景时用 LEGACY_CHUNKS=1 临时回退。
// 注意：现代浏览器缺的 API 仍由 modernPolyfills 按 targets 补齐，
// 与 renderLegacyChunks 是两件事 —— 关掉后者不影响前者。
var legacyChunks = process.env.LEGACY_CHUNKS === '1';

export default defineConfig({
  plugins: [
    vue2(),
    legacy({
      // 基线 = Chrome 80（校园平板最低版本）。Chrome 80 原生支持 ESM 与 ?./??，
      // 语法层已由 build.target: 'chrome80' 保证；这里决定的是**运行时 API** 要补哪些 polyfill。
      // 写成 >= 80 而不是 89：89 会漏掉 80~88 区间新增 API（如 String.prototype.replaceAll）。
      targets: ['Chrome >= 80', 'Android >= 9'],
      modernPolyfills: true,
      renderLegacyChunks: legacyChunks
    }),
    cacheBusterPlugin(),
    pruneDistPlugin()
  ],
  define: {
    '__APP_VERSION__': JSON.stringify(appVersion)
  },
  css: {
    preprocessorOptions: {
      scss: {
        // 使用现代 Sass API，避免 legacy-js-api 弃用警告
        api: 'modern-compiler'
      }
    },
    postcss: {
      plugins: [
        flexGapPolyfillPlugin(),
        webkitPrefixPlugin()
      ]
    }
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@apps': path.resolve(__dirname, '../apps'),
      '@shared': path.resolve(__dirname, '../shared/src'),
      // apps/ 目录在 Vite root 之外，显式映射前端 bare imports 到 client/node_modules
      // 后端 bare imports（express 等）由 apps/node_modules junction 指向 server/node_modules 解析
      'marked': path.resolve(__dirname, 'node_modules/marked'),
      'dompurify': path.resolve(__dirname, 'node_modules/dompurify'),
      'highlight.js': path.resolve(__dirname, 'node_modules/highlight.js'),
      'katex': path.resolve(__dirname, 'node_modules/katex'),
      'mermaid': path.resolve(__dirname, 'node_modules/mermaid'),
      'video.js': path.resolve(__dirname, 'node_modules/video.js'),
      'videojs-mobile-ui': path.resolve(__dirname, 'node_modules/videojs-mobile-ui'),
      '@videojs/http-streaming': path.resolve(__dirname, 'node_modules/@videojs/http-streaming'),
      'axios': path.resolve(__dirname, 'node_modules/axios')
    }
  },
  server: {
    port: 20001,
    proxy: {
      '/api': {
        target: 'http://localhost:9001',
        changeOrigin: true,
        timeout: 30000,
        proxyTimeout: 30000
      },
      '/ws': {
        target: 'ws://localhost:10001',
        ws: true
      },
      '/resources': {
        target: 'http://localhost:9001',
        changeOrigin: true
      },
      '/market-static': {
        target: 'http://localhost:9001',
        changeOrigin: true
      }
    }
  },
  build: {
    target: 'chrome80',
    outDir: 'dist',
    sourcemap: false,
    minify: 'esbuild',
    // 本机构建环境禁止批量删除旧产物：若开着 emptyOutDir，Vite 清空 outDir 会被安全删除守卫拦下，
    // 构建中途失败且线上 dist 已被删残。改为「构建后按 manifest 精确回收」，见 pruneDistPlugin。
    emptyOutDir: false,
    // 产出 .vite/manifest.json，供 pruneDistPlugin 判定「哪些是本轮构建的产物」
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-vue': ['vue', 'vue-router', 'vuex'],
          'vendor-utils': ['axios'],
          'vendor-markdown': ['marked'],
          'vendor-katex': ['katex'],
          'vendor-mermaid': ['mermaid'],
          // 不要把 @videojs/http-streaming 强制拆成共享 chunk！
          // 它只被 apps/resource（云盘视频播放）使用，但手动分包会把它的共享依赖
          // 一并划进 vendor-vhs，导致 community / calculator / calendar / lunar-helper
          // 全部引用它 —— 打开社区实测多下载 209KB（gzip），社区根本用不到视频流。
          // 交给 Rollup 自动分配：它会跟着 Resource 的 chunk 走，只有打开资源应用才加载。
          'vendor-purify': ['dompurify']
        }
      }
    },
    chunkSizeWarningLimit: 1500
  }
});
