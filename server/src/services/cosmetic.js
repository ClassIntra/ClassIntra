// 学元装扮（个性化）服务
// ============================================================
// 定位：个性化资源的目录、购买、装备三件事。为「付费个性化」留的口子：
//   - 目录（CATALOG）现在是代码内置清单，将来要运营化时整体搬进数据库，接口形状不变；
//   - 购买走真账本：user → seller('cosmetic') 平台账户，payGuard 把关，可审计；
//   - 装备态存 users.info_json.cosmetic —— GET /profile 经 buildUserInfo 天然透传，
//     看谁的主页就显示谁的装扮，不需要任何 join。
//
// code 契约：
//   - profile_skin 的 code 与 client/src/core/profile-skin.js 的 PRESETS.id 对齐
//     （渲染引擎在前端，服务端只管「有没有、花多少钱」）；
//   - packet_skin 的 code 与 client/src/utils/packet-skins.js 对齐（红包封渲染令牌）。
//   - classic/default 是各自的免费默认，不存在于 equipped 时由前端回退。
//
// 编码约定：var / function

var db = require('../utils/db');
var ledger = require('../ledger/ledger');
var payGuard = require('./pay-guard');

var SELLER_OWNER = 'cosmetic';   // 平台装扮商店的收款账户：ledger kind='seller' owner='cosmetic'

// 内置目录。price_cent 单位是分（学元），30000 = 300 学元。
// 免费项（price_cent: 0）购买接口直接发放，用于「默认人人有、丢了可领回」。
var CATALOG = [
  // —— 红包皮肤 ——
  { kind: 'packet_skin', code: 'classic',  name: '经典红', desc: '人人可用的经典红金红包封', price_cent: 0 },
  { kind: 'packet_skin', code: 'sakura',   name: '樱粉',   desc: '落樱时节的红包封',       price_cent: 30000 },
  { kind: 'packet_skin', code: 'forest',   name: '森林',   desc: '深绿洒金的红包封',       price_cent: 30000 },
  { kind: 'packet_skin', code: 'midnight', name: '墨夜',   desc: '深蓝鎏金的红包封',       price_cent: 50000 },
  // —— 资料页皮肤（code 对齐 profile-skin.js PRESETS）——
  { kind: 'profile_skin', code: 'default', name: '默认',   desc: '跟随当前主题',           price_cent: 0 },
  { kind: 'profile_skin', code: 'aurora',  name: '极光',   desc: '紫电青霜的主页',         price_cent: 30000 },
  { kind: 'profile_skin', code: 'sakura',  name: '樱粉',   desc: '主页樱色的春天',         price_cent: 30000 },
  { kind: 'profile_skin', code: 'mint',    name: '薄荷',   desc: '清清爽爽的绿',           price_cent: 30000 },
  { kind: 'profile_skin', code: 'sunset',  name: '落日',   desc: '暖橙色的晚霞',           price_cent: 30000 }
];

function ensureSchema() {
  db.exec([
    'CREATE TABLE IF NOT EXISTS xy_cosmetic_owned (',
    '  id INTEGER PRIMARY KEY AUTOINCREMENT,',
    '  user_id TEXT NOT NULL,',
    '  kind TEXT NOT NULL,',
    '  code TEXT NOT NULL,',
    '  source TEXT NOT NULL DEFAULT \'buy\',',
    '  price_cent INTEGER NOT NULL DEFAULT 0,',
    '  created_at INTEGER NOT NULL,',
    '  UNIQUE(user_id, kind, code)',
    ')'
  ].join('\n'));
}

var _ensured = false;
function ensure() {
  if (_ensured) return;
  ensureSchema();
  _ensured = true;
}

function catalogItem(kind, code) {
  for (var i = 0; i < CATALOG.length; i++) {
    if (CATALOG[i].kind === kind && CATALOG[i].code === code) return CATALOG[i];
  }
  return null;
}

// ---- info_json 装备态 ----
function readInfo(userId) {
  var r = db.prepare('SELECT info_json FROM users WHERE user_id = ?').get(String(userId));
  if (!r || !r.info_json) return {};
  try { return JSON.parse(r.info_json) || {}; } catch (e) { return {}; }
}

function writeInfo(userId, info) {
  db.prepare("UPDATE users SET info_json = ?, updated_at = datetime('now') WHERE user_id = ?")
    .run(JSON.stringify(info || {}), String(userId));
}

// 读某类装备（未装备 / 装的是默认项时返回 ''，前端回退到各自默认皮肤）
function equippedSkin(userId, kind) {
  var info = readInfo(userId);
  var c = info.cosmetic || {};
  var code = String(c[kind] || '');
  // 默认项不入装备态：classic/default 本来就是回退值
  return (code === 'classic' || code === 'default') ? '' : code;
}

function writeEquipped(userId, kind, code) {
  var info = readInfo(userId);
  info.cosmetic = info.cosmetic || {};
  if (code) info.cosmetic[kind] = code;
  else delete info.cosmetic[kind];
  writeInfo(userId, info);
}

// ---- 对外三件事 ----

// 目录 + 我的持有 + 我的装备（一次拉全，钱包「装扮」页一次渲染）
function catalog(userId) {
  ensure();
  var uid = String(userId);
  var ownedRows = db.prepare('SELECT kind, code FROM xy_cosmetic_owned WHERE user_id = ?').all(uid);
  var ownedMap = {};
  for (var i = 0; i < ownedRows.length; i++) ownedMap[ownedRows[i].kind + ':' + ownedRows[i].code] = true;

  var info = readInfo(uid);
  var equippedMap = (info && info.cosmetic) || {};

  var items = CATALOG.map(function (item) {
    return {
      kind: item.kind,
      code: item.code,
      name: item.name,
      desc: item.desc,
      price_cent: item.price_cent,
      owned: !!ownedMap[item.kind + ':' + item.code] || item.price_cent === 0,
      equipped: String(equippedMap[item.kind] || '') === item.code
    };
  });
  return {
    items: items,
    equipped: {
      packet_skin: String(equippedMap.packet_skin || ''),
      profile_skin: String(equippedMap.profile_skin || '')
    }
  };
}

// 购买：支付密码 → 账本（user → 装扮商店）→ 入库。已拥有直接拒绝。
function buy(userId, kind, code, pin) {
  ensure();
  var uid = String(userId);
  var item = catalogItem(kind, code);
  if (!item) throw new Error('没有这个装扮');
  if (item.price_cent === 0) {
    // 免费项不收钱，直接发（幂等）
    db.prepare('INSERT OR IGNORE INTO xy_cosmetic_owned (user_id, kind, code, source, price_cent, created_at) VALUES (?, ?, ?, \'free\', 0, ?)')
      .run(uid, item.kind, item.code, Date.now());
    return { owned: true, price_cent: 0 };
  }

  var has = db.prepare('SELECT 1 FROM xy_cosmetic_owned WHERE user_id = ? AND kind = ? AND code = ?')
    .get(uid, item.kind, item.code);
  if (has) throw new Error('你已经拥有这个装扮了');

  payGuard.guardPay(uid, pin, item.price_cent);

  var seller = ledger.accountOf('seller', SELLER_OWNER);
  var buyer = ledger.accountOf('user', uid);
  if (!buyer) throw new Error('先开通学元账户再来购买');

  // 幂等 ref：同一人对同一装扮重复请求只会扣一次钱。
  // 数字商品收 CASH（充值学元）；kind 用 order_pay —— 语义就是「在商店买东西」。
  var ref = 'cosmetic:' + item.kind + ':' + item.code + ':' + uid;
  ledger.post({
    ref: ref,
    kind: 'order_pay',
    initiator: uid,
    memo: '购买' + (item.kind === 'packet_skin' ? '红包皮肤' : '主页皮肤') + '「' + item.name + '」',
    entries: [
      { account_id: buyer.id, asset: 'CASH', direction: -1, amount_cent: item.price_cent },
      { account_id: seller.id, asset: 'CASH', direction: 1, amount_cent: item.price_cent }
    ]
  });

  db.prepare('INSERT OR IGNORE INTO xy_cosmetic_owned (user_id, kind, code, source, price_cent, created_at) VALUES (?, ?, ?, \'buy\', ?, ?)')
    .run(uid, item.kind, item.code, item.price_cent, Date.now());
  return { owned: true, price_cent: item.price_cent };
}

// 装备 / 卸下（code 传空 = 恢复默认）。免费默认项任何人可装备。
function equip(userId, kind, code) {
  ensure();
  var uid = String(userId);
  if (['packet_skin', 'profile_skin'].indexOf(kind) < 0) throw new Error('未知的装扮类型');
  code = String(code || '');
  if (!code) {
    writeEquipped(uid, kind, '');
    return { equipped: '' };
  }
  var item = catalogItem(kind, code);
  if (!item) throw new Error('没有这个装扮');
  if (item.price_cent > 0) {
    var has = db.prepare('SELECT 1 FROM xy_cosmetic_owned WHERE user_id = ? AND kind = ? AND code = ?')
      .get(uid, kind, code);
    if (!has) throw new Error('先购买才能装备');
  }
  writeEquipped(uid, kind, code);
  return { equipped: code };
}

module.exports = {
  catalog: catalog,
  buy: buy,
  equip: equip,
  equippedSkin: equippedSkin,
  catalogItem: catalogItem
};
