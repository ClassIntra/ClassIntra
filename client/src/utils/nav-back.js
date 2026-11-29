// 返回导航的「历史栈」判定
// ============================================================
// 普通页面用 history.length > 1 决定 go(-1) 还是回桌面。但在被外部页面
// iframe 嵌入时，iframe 自己的 history 第一条通常是 about:blank —— go(-1)
// 会把用户送回白框而不是桌面。嵌入态统一走显式路由到 Desktop。

export function canUseHistory() {
  if (typeof window === 'undefined') return false;
  try {
    if (document.documentElement && document.documentElement.classList.contains('ci-embedded')) return false;
  } catch (e) { /* 文档未就绪时按非嵌入处理 */ }
  return window.history.length > 1;
}

export default { canUseHistory: canUseHistory };
