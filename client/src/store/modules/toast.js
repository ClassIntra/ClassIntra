var state = {
  show: false,
  message: '',
  type: 'info',
  // 可选跳转：{ route: '/wallet', label: '查看' } —— 有 link 的 toast 整条可点，
  // 点击路由跳转。通知闭环用：看到「转给你 5 学元」就能一步到钱包，不用自己找路。
  link: null,
  // 供 UI 画「剩余时间」进度条；seq 让连续 toast 的进度条重新起跑。
  duration: 3000,
  seq: 0
};

var _toastTimer = null;

var mutations = {
  SHOW_TOAST: function(state, payload) {
    if (_toastTimer) {
      clearTimeout(_toastTimer);
    }
    state.show = true;
    state.message = payload.message || '';
    state.type = payload.type || 'info';
    state.link = payload.link || null;
    var duration = payload.duration || 3000;
    state.duration = duration;
    state.seq = (state.seq || 0) + 1;
    _toastTimer = setTimeout(function() {
      state.show = false;
      state.message = '';
      state.link = null;
    }, duration);
  },
  HIDE_TOAST: function(state) {
    state.show = false;
    state.message = '';
    state.link = null;
    if (_toastTimer) {
      clearTimeout(_toastTimer);
      _toastTimer = null;
    }
  }
};

export default {
  namespaced: true,
  state: state,
  mutations: mutations
};
