// 红包皮肤渲染令牌
// ============================================================
// code 契约与 server/src/services/cosmetic.js 的 CATALOG 对齐：
// 服务端管「有没有 / 花多少钱」，这里管「长什么样」。
// 金印恒为「学」—— 皮肤只换封底颜色，不换品牌印字（品牌纪律）。
// 未知的 code 一律回退 classic：老红包、跨班红包、未来的新皮肤都安全。

export var PACKET_SKINS = {
  classic:  { name: '经典红', card: ['#E15043', '#C43A2E'], deep: '#A2271F', ink: '#FFEDCB' },
  sakura:   { name: '樱粉',   card: ['#F48FB1', '#E05587'], deep: '#AD1457', ink: '#FFF0F5' },
  forest:   { name: '森林',   card: ['#66BB6A', '#2E7D32'], deep: '#1B5E20', ink: '#E8F5E9' },
  midnight: { name: '墨夜',   card: ['#4A5FC1', '#283593'], deep: '#0D1642', ink: '#E8EAF6' }
};

export function packetSkin(code) {
  return PACKET_SKINS[code] || PACKET_SKINS.classic;
}

// CSS 变量集：绑到容器 :style 上，内部的样式用 var(--pk-*) 取色。
// 没皮肤时变量缺省值就是经典红 —— 老红包零改动。
export function packetSkinStyle(code) {
  var s = packetSkin(code);
  return {
    '--pk-c1': s.card[0],
    '--pk-c2': s.card[1],
    '--pk-deep': s.deep,
    '--pk-ink': s.ink
  };
}

export default { PACKET_SKINS: PACKET_SKINS, packetSkin: packetSkin, packetSkinStyle: packetSkinStyle };
