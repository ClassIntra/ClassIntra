import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadAppCard() {
  const file = new URL('../src/utils/app-card.js', import.meta.url);
  const source = readFileSync(file, 'utf8').replace(/export\s*\{[\s\S]*?\};?\s*$/, '');
  const sandbox = vm.createContext({ btoa, atob, escape, unescape, Date, JSON });
  return new vm.Script('(function () {\n' + source + '\nreturn {' +
    'sanitizeAppCard, parseAppCardContent, appCardFromMessage, appCardFromForward,' +
    'legacyInviteCard, buildAppCardAction, isAppCardExpired, isInternalPath,' +
    'encodeAppCardMarker, decodeAppCardMarker, replaceAppCardMarkers, LIMITS: APP_CARD_LIMITS' +
    '};\n})', { filename: file.pathname }).runInContext(sandbox)();
}

const api = loadAppCard();

test('合法卡片：必填 app/title，可选字段按上限裁剪', () => {
  const card = api.sanitizeAppCard({
    app: 'gomoku',
    title: '  房间码 1234  ',
    subtitle: '林晞 邀请你加入对局',
    badge: '对局邀请',
    actionLabel: '加入对局',
    action: '/gomoku?roomCode=1234',
    params: { roomCode: '1234' }
  });
  assert.deepEqual(JSON.parse(JSON.stringify(card)), {
    app: 'gomoku',
    title: '房间码 1234',
    subtitle: '林晞 邀请你加入对局',
    badge: '对局邀请',
    actionLabel: '加入对局',
    action: '/gomoku?roomCode=1234',
    params: { roomCode: '1234' }
  });
  assert.equal(api.sanitizeAppCard({ app: 'Bad Name', title: 'x' }), null);
  assert.equal(api.sanitizeAppCard({ app: 'gomoku', title: '   ' }), null);
  assert.equal(api.sanitizeAppCard(null), null);
  assert.equal(api.sanitizeAppCard({ app: 'gomoku', title: 'x'.repeat(200) }).title.length, 80);
});

test('动作只允许站内路径；外部链接 / 协议 / 双斜杠一律丢弃', () => {
  for (const action of ['https://example.com', 'javascript:alert(1)', '//evil.example', '\\\\server', '/a\\b', '']) {
    assert.equal(api.isInternalPath(action), false, action);
    assert.equal(api.sanitizeAppCard({ app: 'gomoku', title: 'x', action }).action, undefined);
  }
  assert.equal(api.isInternalPath('/timetable?week=1#today'), true);
});

test('点击目标：显式 action 必须落在应用自己的路由下；否则用 route + params 拼', () => {
  const card = api.sanitizeAppCard({ app: 'gomoku', title: 'x', action: '/gomoku?roomCode=1', params: { roomCode: '1' } });
  assert.equal(api.buildAppCardAction(card, '/gomoku'), '/gomoku?roomCode=1');
  assert.equal(api.buildAppCardAction(card, '/chess'), '');
  assert.equal(api.buildAppCardAction(card, ''), '');

  const paramsOnly = api.sanitizeAppCard({ app: 'gomoku', title: 'x', params: { roomCode: '12 34', mode: 'watch' } });
  assert.equal(api.buildAppCardAction(paramsOnly, '/gomoku'), '/gomoku?roomCode=12%2034&mode=watch');
});

test('旧邀请消息仍可解析为通用卡片（历史记录兼容）', () => {
  const weiqi = api.legacyInviteCard('weiqi_invite', { roomCode: '5678', senderName: '林晞' });
  assert.equal(weiqi.card.app, 'weiqi');
  assert.equal(weiqi.card.title, '房间码 5678');
  assert.equal(weiqi.card.subtitle, '林晞 邀请你手谈一局');
  assert.equal(weiqi.card.actionLabel, '加入对局');
  assert.deepEqual(JSON.parse(JSON.stringify(weiqi.card.params)), { roomCode: '5678' });
  assert.equal(weiqi.fallbackLabel, '围棋');

  const chess = api.legacyInviteCard('chess_invite', { roomCode: '88' });
  assert.equal(chess.card.subtitle, '同学 邀请你加入对局');
  assert.equal(chess.fallbackLabel, '象棋');

  // 更早的消息只有 roomCode 没有 app/type
  const misc = api.legacyInviteCard('unknown', { roomCode: '12ab' });
  assert.equal(misc.card.app, 'gomoku');
  assert.equal(misc.card.title, '房间码 12AB');

  assert.equal(api.appCardFromMessage({
    type: 'gomoku_invite',
    content: JSON.stringify({ app: 'gomoku', roomCode: '1234', senderName: '林晞' })
  }).card.app, 'gomoku');
  assert.equal(api.appCardFromMessage({ type: 'gomoku_invite', content: 'not json' }).card.app, 'gomoku');
});

test('转发入口：app_card 走新契约，旧 forwardType 自动升级', () => {
  assert.equal(api.appCardFromForward('app_card', { app: 'chess', title: '残局挑战', params: { id: 9 } }).card.title, '残局挑战');
  assert.equal(api.appCardFromForward('weiqi_invite', { app: 'weiqi', roomCode: '4321' }).card.app, 'weiqi');
  assert.equal(api.appCardFromForward('community_forward', { postId: 1 }), null);
});

test('消息正文：非法 JSON / 超长 / 缺字段都返回 null，不崩渲染', () => {
  assert.equal(api.parseAppCardContent('{oops'), null);
  assert.equal(api.parseAppCardContent(JSON.stringify({ app: 'gomoku' })), null);
  assert.equal(api.parseAppCardContent(JSON.stringify({ app: 'gomoku', title: 'x', pad: 'a'.repeat(5000) })), null);
});

test('社区标记：base64url 往返保留中文，非法标记原样保留', () => {
  const card = api.sanitizeAppCard({ app: 'gomoku', title: '一起来下棋 · 房间 1234', subtitle: '林晞 邀请你', params: { roomCode: '1234' } });
  const marker = api.encodeAppCardMarker(card);
  assert.match(marker, /^\[ci-card:[A-Za-z0-9_-]+\]$/);
  assert.deepEqual(JSON.parse(JSON.stringify(api.decodeAppCardMarker(marker.slice(9, -1)))), JSON.parse(JSON.stringify(card)));

  const seen = [];
  const text = '正文\n\n' + marker + ' 尾巴';
  const replaced = api.replaceAppCardMarkers(text, (parsed) => { seen.push(parsed.title); return '[卡片]'; });
  assert.equal(replaced, '正文\n\n[卡片] 尾巴');
  assert.deepEqual(seen, ['一起来下棋 · 房间 1234']);
  assert.equal(api.replaceAppCardMarkers('[ci-card:!!!!]', () => 'x'), '[ci-card:!!!!]');
});

test('过期卡片仍展示但不可点击（由渲染层判断）', () => {
  const card = api.sanitizeAppCard({ app: 'gomoku', title: 'x', expiresAt: '2020-01-01T00:00:00.000Z' });
  assert.equal(api.isAppCardExpired(card, Date.parse('2026-01-01T00:00:00.000Z')), true);
  assert.equal(api.isAppCardExpired(card, Date.parse('2019-01-01T00:00:00.000Z')), false);
  assert.equal(api.isAppCardExpired(api.sanitizeAppCard({ app: 'gomoku', title: 'x' }), Date.now()), false);
});