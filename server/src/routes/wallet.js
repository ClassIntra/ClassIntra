// 学元钱包（系统应用 apps/wallet 的 HTTP 接口）
// ============================================================
// 这是「学元」的平台级门面：账户、津贴、流水、转账、红包、榜单。
// 学元本身是基础设施（services/xueyuan.js），本文件只做面向钱包页面的聚合。
//
// 为什么不做成 market-app：
//   学元是全平台货币，钱包不该跟着某个应用一起装/卸。
//   证券应用里的钱包面板仍然保留（那里交易时顺手看一眼），但它与本应用读同一套账，
//   不存在两个余额。
//
// 接口：
//   GET  /api/wallet                账户 + 今日津贴状态 + 本周/本月收支 + 最近流水
//   GET  /api/wallet/ledger         流水分页（可按方向筛选）
//   POST /api/wallet/daily          领当日助学津贴（幂等）
//   GET  /api/wallet/search?q=      找同学（转账用，按学号/昵称/姓名）
//   POST /api/wallet/transfer       转账
//   GET  /api/wallet/packets        红包列表（可领 / 我发的 / 我领过的）
//   GET  /api/wallet/packet/:id/claims 领取记录（发送者 / 已领取者可见）
//   POST /api/wallet/packet         发红包
//   POST /api/wallet/packet/:id/claim  领红包
//   POST /api/wallet/collect        发起群收款（AA）
//   GET  /api/wallet/collect/list   我发起 / 我参与的收款单
//   GET  /api/wallet/collect/:id    收款单详情
//   POST /api/wallet/collect/:id/pay    付我那一份（支付密码 + 当日额度）
//   POST /api/wallet/collect/:id/close  结束收款单
//   信用/贷款已移到学元证券：/api/wallet/loan* 一律 410 指路
//   GET  /api/wallet/leaderboard    学元榜
//
// 编码约定：var / function

var express = require('express');
var router = express.Router();
var auth = require('../middleware/auth');
var xy = require('../services/xueyuan');
var yuanbao = require('../services/yuanbao');
var collect = require('../services/collect');
var payPin = require('../services/pay-pin');
var payCode = require('../services/pay-code');
var crossPay = require('../services/cross-pay');
var packetCross = require('../services/packet-cross');
var peers = require('../services/peers');
var db = require('../utils/db');
var ledger = require('../ledger/ledger');
var loan = require('../ledger/loan');
var constants = require('../utils/constants');
var payGuard = require('../services/pay-guard');
var walletNotify = require('../services/wallet-notify');
var cosmetic = require('../services/cosmetic');
var transferOrder = require('../services/transfer-order');
var crossPay = require('../services/cross-pay');
var investLedger = require('../ledger/invest');

var DAILY_CENT = xy.LIMITS.DAILY_CENT;
var DAILY_BONUS_CENT = xy.LIMITS.DAILY_BONUS_CENT;
var DAILY_BONUS_FROM_DAY = xy.LIMITS.DAILY_BONUS_FROM_DAY;
var OFFSET = 8 * 3600 * 1000;   // 全平台按东八区记账

// 内部痕迹绝不进学生眼睛：字段名（amount_cent / x_cent）、JS 异常
// （is not a function / Cannot read）、SQL 报错（no such column）对用户既看不懂
// 又像系统崩了。命中就换成可读文案，原文只进服务端日志。
// 注意 percent/accent/recent 这类正常英文单词不命中（cent 前必须是非字母）。
var INTERNAL_TRACE = /(?:^|[^A-Za-z])_?cent(?:[^A-Za-z]|$)|is not a function|is not defined|\bundefined\b|SQLITE|[Nn]o such (column|table)|Cannot read propert|\bTypeError\b|ReferenceError|\[object Object\]/;

function hasInternalTrace(msg) {
  return !!msg && INTERNAL_TRACE.test(msg);
}

function friendlyMsg(msg) {
  if (!msg) return '操作没成功，请稍后重试';
  if (hasInternalTrace(msg)) return '操作没成功，请稍后再试（已记录）';
  return msg;
}

// 业务错误 400 / 未预期 500，前端据此区分「余额不足」与「服务器挂了」
function fail(res, err) {
  var raw = err && err.message ? err.message : '';
  var msg = friendlyMsg(raw);
  var known = !hasInternalTrace(raw) && /余额不足|可用学元不足|学元不足|超过上限|单笔|不能超过|非法|不存在|已被冻结|至少|不能为空|尚未开通|已关闭|未知的业务类型|不平衡|重复出现|不能给自己|必须|请填写|请选择|一次最多|无法|不能|已领|过期|不够|红包|学号|支付密码|输错|锁定|未设置|额度|收款|地址|请输入|红包码|口令|跨班|班级|连通|离线|格式|不对|不是给你的|发给你的|还没选|至少选|贷款|借款|还款|逾期|应还|核销|额度池|分期|暂停|产品|期数/.test(raw);
  if (!known) console.error('[wallet] 未预期错误:', raw || err);
  var body = { code: known ? 400 : 500, message: known ? raw : msg };
  // 支付密码/额度这类「可恢复的业务拒绝」要带结构化信息：
  // 前端据此弹「去设置密码」/「还剩几次」/「今日额度用完」，而不是一句干巴巴的错。
  if (err && err.pay_pin) body.data = { pay_pin: err.pay_pin };
  else if (err && err.quota) body.data = { quota: true };
  return res.status(known ? 400 : 500).json(body);
}

function startOfDay(ts) {
  var d = new Date(ts + OFFSET);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - OFFSET;
}

function startOfWeek(ts) {
  var d = new Date(ts + OFFSET);
  var day = d.getUTCDay();               // 0 = 周日
  var back = day === 0 ? 6 : day - 1;    // 周一为一周开始
  return startOfDay(ts) - back * 86400000;
}

function startOfMonth(ts) {
  var d = new Date(ts + OFFSET);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - OFFSET;
}

// 某段时间内的收入/支出（分）
// 账本已切到 xy_ledger_*：分录挂在账户 id 上，先解析账户再按 id 查。
function flowBetween(userId, from, to) {
  var acc = ledger.findAccount('user', String(userId));
  if (!acc) return { in_cent: 0, out_cent: 0, n: 0 };
  return db.prepare([
    'SELECT',
    '  COALESCE(SUM(CASE WHEN direction > 0 THEN amount_cent ELSE 0 END), 0) AS in_cent,',
    '  COALESCE(SUM(CASE WHEN direction < 0 THEN amount_cent ELSE 0 END), 0) AS out_cent,',
    '  COUNT(*) AS n',
    'FROM xy_ledger_entries WHERE account_id = ? AND created_at >= ? AND created_at < ?'
  ].join('\n')).get(acc.id, new Date(from).toISOString(), new Date(to).toISOString());
}

function todayKey() {
  return xy.todayKey(Date.now());
}

function dailyState(userId) {
  var today = todayKey();
  var ref = 'daily:' + userId + ':' + today;
  var hit = !!ledger.findTxByRef(ref);
  // 连签天数记在交易的 payload.streak 上（旧表叫 meta_json）
  // ⚠️ 用范围而不是 LIKE：LIKE 前缀用不上 BINARY 索引，会全表扫描
  //    xy_ledger_transactions（实测 62k 行 362µs 且随行数线性增长）。范围写法 30µs。
  var last = db.prepare([
    'SELECT payload FROM xy_ledger_transactions',
    'WHERE ref >= ? AND ref < ? ORDER BY id DESC LIMIT 1'
  ].join(' ')).get('daily:' + userId + ':', 'daily:' + userId + ';');
  var streak = 0;
  if (last) {
    try { streak = JSON.parse(last.payload || '{}').streak || 0; } catch (e) { streak = 0; }
  }
  var nextDay = streak + 1;
  return {
    claimed: hit,
    streak: streak,
    amount: hit ? 0 : (nextDay >= DAILY_BONUS_FROM_DAY ? xy.fromCent(DAILY_BONUS_CENT) : xy.fromCent(DAILY_CENT)),
    base: xy.fromCent(DAILY_CENT),
    bonus: xy.fromCent(DAILY_BONUS_CENT),
    bonus_from: DAILY_BONUS_FROM_DAY,
    next_day: nextDay
  };
}

// 学元来源（钱包页的说明清单；数字与实现保持一致）
function sourceList() {
  var rate = xy.yuanRate();
  return [
    { icon: 'wallet', name: '线下充值', amount: '1 元 = ' + rate + ' 学元', note: '找班管交现金，录入后到账；可转账、红包、投资、提现' },
    { icon: 'gift', name: '开户赠金', amount: xy.fromCent(xy.LIMITS.WELCOME_CENT) + ' 学元', note: '首次开通学元账户自动到账，属赠送学元，可支付但不可提现' },
    { icon: 'practice', name: '投资练习金', amount: '9000 学元', note: '第一次进入「学元证券」自动发放，可投资 / 支付，但不可提现' },
    { icon: 'daily', name: '每日助学津贴', amount: xy.fromCent(xy.LIMITS.DAILY_CENT) + ' 学元（连签第 7 天起 ' + xy.fromCent(xy.LIMITS.DAILY_BONUS_CENT) + '）', note: '每天在钱包点一次，断签重新计' },
    { icon: 'medal', name: '交易成就', amount: '20–200 学元', note: '在学元证券解锁成就时发放' },
    { icon: 'trophy', name: '跨班对决奖励', amount: '100 学元', note: '每周五胜方班级的活跃同学' },
    { icon: 'teacher', name: '班管发放', amount: '不定', note: '老师奖励，属赠送学元，可支付但不可提现' },
    { icon: 'swap', name: '同学转账 / 红包', amount: '不定', note: '两种学元都能转，不产生新学元' }
  ];
}

// ---------------- 跨班入账（对端班级调用，无登录态） ----------------
// 认证靠 HMAC(RELAY_SECRET)+时间戳，而不是 JWT：对端服务器没有本班用户身份。
// 收款人只认 payload 里的收款码 token（本班签发），绝不信任请求体自报的学号。
router.post('/cross/pay', function (req, res) {
  try {
    var r = crossPay.receive(req.body || {});
    res.status(r.code === 200 ? 200 : r.code).json({ code: r.code, message: r.message, data: r.data });
  } catch (e) {
    res.status(500).json({ code: 500, message: '跨班入账失败：' + e.message });
  }
});

// ---------------- 跨班红包 / 收款号解析（对端班级调用，无登录态） ----------------
// 与 /cross/pay 一样：认证靠 HMAC(RELAY_SECRET)+时间戳，不依赖 JWT。
router.post('/cross/packet/probe', function (req, res) {
  try {
    var r = packetCross.receiveProbe(req.body || {});
    res.status(r.code === 200 ? 200 : r.code).json({ code: r.code, message: r.message, data: r.data });
  } catch (e) {
    res.status(500).json({ code: 500, message: '探测失败：' + e.message });
  }
});

router.post('/cross/packet/claim', function (req, res) {
  try {
    var r = packetCross.receiveClaim(req.body || {});
    // 外班同学领了本班红包：发送方在本班，这里就是唯一能通知到 TA 的地方。
    // 领取人昵称来自对端信封的 claimer_name（领取方自己填的），
    // 比在本班镜像表里瞎猜准得多；确实没有时才显示「外班同学」。
    if (r.code === 200 && r.data && !r.data.duplicate) {
      var claimer = String((req.body || {}).claimer || '');
      var claimerName = String((req.body || {}).claimer_name || '').trim();
      if (!claimerName || /^\d{4,12}$/.test(claimerName)) {
        claimerName = '';
        var localName = walletNotify.userNameOf(claimer);
        if (localName && localName !== claimer && !/^\d{4,12}$/.test(localName)) claimerName = localName;
      }
      if (!claimerName) claimerName = '外班同学 ' + claimer.slice(-4);
      walletNotify.packetClaimed(r.data.sender, {
        id: r.data.packet_id, note: r.data.note
      }, r.data.amount_cent, claimer, claimerName);
    }
    res.status(r.code === 200 ? 200 : r.code).json({ code: r.code, message: r.message, data: r.data });
  } catch (e) {
    res.status(500).json({ code: 500, message: '跨班领取失败：' + e.message });
  }
});

// 跨班红包领取记录（对端班级调用，无登录态）：谁领了、各领多少。
// 权限由 packetCross.receiveClaims 内部控制（只有发送者/已领取人可看）。
router.post('/cross/packet/claims', function (req, res) {
  try {
    var r = packetCross.receiveClaims(req.body || {});
    res.status(r.code === 200 ? 200 : r.code).json({ code: r.code, message: r.message, data: r.data });
  } catch (e) {
    res.status(500).json({ code: 500, message: '跨班领取记录查询失败：' + e.message });
  }
});

// 凭短收款号找到对端的完整收款码（付款方班级调用）
router.post('/cross/pay-code', function (req, res) {
  try {
    var r = packetCross.receivePayCode(req.body || {});
    res.status(r.code === 200 ? 200 : r.code).json({ code: r.code, message: r.message, data: r.data });
  } catch (e) {
    res.status(500).json({ code: 500, message: '收款号解析失败：' + e.message });
  }
});

// 按学号问「这个人是不是本班真用户」——转账选人的跨班路由依据
router.post('/cross/whois', function (req, res) {
  try {
    var r = packetCross.receiveWhois(req.body || {});
    res.status(r.code === 200 ? 200 : r.code).json({ code: r.code, message: r.message, data: r.data });
  } catch (e) {
    res.status(500).json({ code: 500, message: 'whois 失败：' + e.message });
  }
});

router.use(auth.requireAuth);

// 懒开户：第一次打开钱包就应有账户与开户赠金。
// viewAccount 只读不建户，所以必须在入口显式 ensureAccount —— 否则新用户
// 看到的余额是 0，还会以为钱丢了。失败不影响读接口（服务层会再兜底）。
router.use(function (req, res, next) {
  try { xy.ensureAccount(String(req.user.user_id)); } catch (e) { /* 交给各接口报错 */ }
  // 客户端访问用的地址，就是外班能访问到我们的地址 —— 记下来，跨班请求要回填
  try {
    if (!peers.localBaseHint()) peers.learnLocalBase(req.protocol + '://' + req.get('host'));
  } catch (e) { /* 忽略 */ }
  next();
});

// ---------------- 支付密码 ----------------
router.get('/pay-pin', function (req, res) {
  try {
    res.json({ code: 200, message: 'ok', data: payPin.state(String(req.user.user_id)) });
  } catch (err) {
    fail(res, err);
  }
});

// 首次设置（要登录密码）—— 防止别人拿到没锁屏的平板直接设一个支付密码
router.post('/pay-pin', function (req, res) {
  try {
    var b = req.body || {};
    var r = payPin.setup(String(req.user.user_id), b.pin, b.password);
    res.json({ code: 200, message: '支付密码已设置', data: r });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/pay-pin/change', function (req, res) {
  try {
    var b = req.body || {};
    var r = payPin.change(String(req.user.user_id), b.old_pin, b.new_pin);
    res.json({ code: 200, message: '支付密码已修改', data: r });
  } catch (err) {
    fail(res, err);
  }
});

// 忘记密码：登录密码验证通过即可重设（校园场景没有短信）
router.post('/pay-pin/reset', function (req, res) {
  try {
    var b = req.body || {};
    var r = payPin.reset(String(req.user.user_id), b.password, b.new_pin);
    res.json({ code: 200, message: '支付密码已重设', data: r });
  } catch (err) {
    fail(res, err);
  }
});

// ---------------- 收款码 ----------------
// base 由前端传 location.origin：跨班对端拿到的是「客户端实际能访问的地址」，
// 而不是服务器自己猜的内网 IP。
router.get('/pay-code', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    var base = req.query.base || (req.protocol + '://' + req.get('host'));
    peers.learnLocalBase(base);
    var d = payCode.issue(uid, base);
    d.local_base = peers.localBaseHint();
    res.json({ code: 200, message: 'ok', data: d });
  } catch (err) {
    fail(res, err);
  }
});

// 收款号查询：平板没有摄像头，扫码不现实。收款码页展示 8 位「收款号」，
// 付款方在转账页输入这 8 位，这里按 token 前缀反查，等价于「扫了对方的码」。
router.get('/pay-code/find', function (req, res) {
  var short = String(req.query.short || '').trim().toLowerCase();
  if (!/^[a-f0-9]{6,40}$/.test(short)) return fail(res, new Error('收款号格式不对'));

  // 先查本班
  var row = db.prepare([
    'SELECT * FROM xy_pay_code WHERE token LIKE ? AND expires_at > ?',
    'ORDER BY created_at DESC LIMIT 1'
  ].join(' ')).get(short + '%', Date.now());
  if (row) {
    var u = db.prepare('SELECT net_name, real_name FROM users WHERE user_id = ?').get(row.user_id);
    var full = payCode.issue(row.user_id, row.base_url);
    return res.json({
      code: 200,
      message: 'ok',
      data: {
        user_id: row.user_id,
        name: (u && (u.net_name || u.real_name)) || row.user_id,
        short: row.token.slice(0, 8),
        base_url: row.base_url,
        server_id: peers.serverId(),
        code: full.code,
        cross: false
      }
    });
  }

  // 本班没有 → 问登记表里的其他班。平板没有摄像头，这是「扫外班码」的唯一办法。
  var list = peers.list();
  if (!list.length) {
    return fail(res, new Error('收款号不存在；如果是外班同学，需要先把两个班连通'));
  }
  var pending = list.length;
  var answered = false;
  function giveUp(msg) {
    if (answered) return;
    answered = true;
    fail(res, new Error(msg));
  }
  function done() {
    pending--;
    if (pending === 0) giveUp('收款号不存在，或对方班级当前离线');
  }
  list.forEach(function (pr) {
    var body = {
      ts: Date.now(), kind: 'paycode', ref: '', code: short, claimer: '',
      from_server: peers.serverId(), from_base: peers.localBaseHint() || ''
    };
    body.sig = packetCross.sign(body);
    crossPay.postJson(pr.base_url, '/api/wallet/cross/pay-code', body).then(function (r) {
      if (answered) return;
      if (r.status === 200 && r.body && r.body.code === 200 && r.body.data) {
        answered = true;
        var d = r.body.data;
        peers.upsert(d.server_id, pr.base_url, '', 'paycode');
        return res.json({
          code: 200,
          message: 'ok',
          data: {
            user_id: d.user_id,
            name: d.name || d.user_id,
            short: d.short,
            base_url: pr.base_url,
            server_id: d.server_id,
            code: d.code,
            cross: true
          }
        });
      }
      done();
    }).catch(function () { done(); });
  });
});

// 扫本班收款码付款（token 属于本班，直接内部转账；跨班走 /cross/send）
router.post('/pay-code/pay', function (req, res) {
  var uid = String(req.user.user_id);
  var b = req.body || {};
  var info;
  try {
    info = payCode.decode(b.code);
  } catch (err) {
    return fail(res, err);
  }
  var amountCent = xy.toCent(b.amount);
  if (!(amountCent > 0)) return fail(res, new Error('金额至少 0.01 学元'));
  if (String(info.user_id) === uid) return fail(res, new Error('不能给自己转账'));

  // 本班码：直接内部转账；外班码（token 不在本班库）：走两阶段跨班
  var localRow = null;
  try { localRow = payCode.verify(info.token, info.user_id); } catch (e) { localRow = null; }

  if (!localRow) {
    try {
      payGuard.guardPay(uid, b.pin, amountCent);
    } catch (err) {
      return fail(res, err);
    }
    var meRow = db.prepare('SELECT net_name, real_name FROM users WHERE user_id = ?').get(uid);
    return crossPay.pay({
      userId: uid,
      to: info.user_id,
      token: info.token,
      base: info.base_url,
      fromBase: peers.localBaseHint(),
      amountCent: amountCent,
      memo: String(b.memo || '扫码付款').slice(0, 40),
      pool: b.pool,
      fromName: (meRow && (meRow.net_name || meRow.real_name)) || uid
    }).then(function (tx) {
      res.json({
        code: 200,
        message: tx.status === 'paid' ? '付款成功，对方班级已入账'
          : (tx.status === 'pending' ? '对方班级暂时没有响应，稍后自动重试' : ('付款未完成：' + (tx.error || ''))),
        data: {
          cross: true,
          to: info.user_id,
          to_name: info.name || info.user_id,
          amount: xy.fromCent(amountCent),
          status: tx.status,
          tx: tx,
          account: xy.viewAccount(uid)
        }
      });
    }).catch(function (err) { fail(res, err); });
  }

  var row = localRow;
  try {
    payGuard.guardPay(uid, b.pin, amountCent);

    var peer = db.prepare('SELECT net_name, real_name FROM users WHERE user_id = ?').get(String(row.user_id));
    var r = xy.transfer({
      from: uid,
      to: String(row.user_id),
      amountCent: amountCent,
      ref: 'qr:' + uid + ':' + String(b.request_id || Date.now()),
      app: 'wallet',
      pool: b.pool,
      memo: String(b.memo || '扫码付款').slice(0, 40)
    });
    payCode.touch(info.token);

    res.json({
      code: 200,
      message: r && r.duplicate ? '这笔付款已经处理过了' : '付款成功',
      data: {
        duplicate: !!(r && r.duplicate),
        to: row.user_id,
        to_name: (peer && (peer.net_name || peer.real_name)) || info.name || row.user_id,
        amount: xy.fromCent(amountCent),
        account: xy.viewAccount(uid)
      }
    });
  } catch (err) {
    fail(res, err);
  }
});

// ---------------- 跨班支付 ----------------
// 发起方向对端班级入账；本班先冻结，成功后结算，失败退回。
router.post('/cross/send', function (req, res) {
  var b = req.body || {};
  var uid = String(req.user.user_id);
  try {
    payCode.decode(b.code);
    var amountCent = xy.toCent(b.amount);
    if (!(amountCent > 0)) throw new Error('金额至少 0.01 学元');
    payGuard.guardPay(uid, b.pin, amountCent);
  } catch (err) {
    return fail(res, err);
  }

  var info = payCode.decode(b.code);
  var me = db.prepare('SELECT net_name, real_name FROM users WHERE user_id = ?').get(uid);

  crossPay.pay({
    userId: uid,
    to: info.user_id,
    token: info.token,
    base: info.base_url,
    fromBase: peers.localBaseHint(),
    amountCent: xy.toCent(b.amount),
    memo: String(b.memo || '').slice(0, 40),
    pool: b.pool,
    fromName: (me && (me.net_name || me.real_name)) || uid
  }).then(function (tx) {
    res.json({
      code: 200,
      message: tx.status === 'paid' ? '已转出，对方班级已入账'
        : (tx.status === 'pending' ? '对方班级暂时没有响应，稍后自动重试' : '转账未完成：' + (tx.error || '')),
      data: { tx: tx, account: xy.viewAccount(uid) }
    });
  }).catch(function (err) {
    fail(res, err);
  });
});

router.get('/cross/tx', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    res.json({ code: 200, message: 'ok', data: { list: crossPay.list(uid, req.query.limit) } });
  } catch (err) {
    fail(res, err);
  }
});

// ---------------- 概览 ----------------
router.get('/', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    var account = xy.viewAccount(uid);   // getAccount 内部会懒开户 + 赠金
    var now = Date.now();

    try { yuanbao.sweepExpired(); } catch (e) { /* 懒清理失败不影响读 */ }

    var week = flowBetween(uid, startOfWeek(now), now + 1);
    var month = flowBetween(uid, startOfMonth(now), now + 1);
    var recent = xy.history(uid, { limit: 5 });
    var packets = yuanbao.list(uid);
    // 待收款角标：钱包首屏一个数字就能告诉学生「有人给你转钱了」
    var transfers = { incoming: 0, incoming_amount: 0, outgoing: 0, outgoing_amount: 0 };
    try { transfers = transferOrder.counts(uid); } catch (e) { /* 老库未迁移也不影响首屏 */ }

    res.json({
      code: 200,
      message: 'ok',
      data: {
        account: account,
        daily: dailyState(uid),
        week: { in: xy.fromCent(week.in_cent), out: xy.fromCent(week.out_cent), count: week.n },
        month: { in: xy.fromCent(month.in_cent), out: xy.fromCent(month.out_cent), count: month.n },
        recent: recent.list,
        packets: {
          available: packets.available.length,
          mine_open: packets.mine.filter(function (p) { return p.status === 'open'; }).length
        },
        transfers: transfers,
        pay_pin: payPin.state(uid),
        sources: sourceList(),
        // 可提现额度：只有「累计线下充值 - 累计已提现」以内的充值学元能提，
        // 防止「赠金投资赚钱 → 卖出 → 提现」把系统赠金套成现金。
        withdrawable: xy.fromCent(xy.withdrawableCent(uid)),
        yuan_rate: xy.yuanRate(),
        limits: {
          transfer: xy.fromCent(xy.LIMITS.MAX_TRANSFER_CENT),
          recharge: xy.fromCent(xy.LIMITS.MAX_RECHARGE_CENT),
          // 学期剩余额度：让「为什么充不进去」在学生点之前就看得见
          recharge_quota: xy.fromCent(xy.LIMITS.RECHARGE_QUOTA_CENT),
          recharge_left: xy.fromCent(Math.max(0,
            xy.LIMITS.RECHARGE_QUOTA_CENT - xy.rechargedInSemesterCent(uid))),
          withdraw: xy.fromCent(xy.LIMITS.MAX_WITHDRAW_CENT),
          withdraw_min: xy.fromCent(xy.LIMITS.MIN_WITHDRAW_CENT),
          // 投资进出单笔上限：让钱包页在填之前就告诉学生，而不是提交后才报错
          invest: xy.fromCent(investLedger.MAX_MOVE_CENT),
          packet_total: xy.fromCent(yuanbao.MAX_TOTAL_CENT),
          packet_count: yuanbao.MAX_COUNT,
          cross: xy.fromCent(crossPay.MAX_CROSS_CENT),
          daily_out: xy.fromCent(payGuard.MAX_DAILY_OUT_CENT),
          daily_left: xy.fromCent(Math.max(0, payGuard.MAX_DAILY_OUT_CENT - payGuard.dailyOutCent(uid)))
        }
      }
    });
  } catch (err) {
    fail(res, err);
  }
});

// ---------------- 流水 ----------------
router.get('/ledger', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    var limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    var beforeId = parseInt(req.query.beforeId, 10) || 0;
    var dir = String(req.query.direction || '');
    var kind = String(req.query.kind || '');

    // 流水统一走 service 层：它已经把新账本的 (account, asset, direction)
    // 翻译回旧的 delta/pool 形状，这里不再自己拼 SQL —— 双份口径迟早会分叉。
    var got = xy.history(uid, { limit: limit, beforeId: beforeId });
    var list = got.list;

    if (dir === 'in') {
      list = list.filter(function (r) { return r.delta_cent > 0; });
    } else if (dir === 'out') {
      list = list.filter(function (r) { return r.delta_cent < 0; });
    }

    // 类型筛选（学生找「我的红包流水」是高频动作）：红包的领取/发出在账本里
    // 都记为 transfer + memo 以「红包 · 」开头，按这个口径单独归组。
    if (kind === 'redpacket') {
      list = list.filter(function (r) { return (r.memo || '').indexOf('红包') === 0; });
    } else if (kind === 'transfer') {
      list = list.filter(function (r) {
        // 待收款转账在发出时只有冻结分录（kind=hold），不看 memo 就会被「转账」筛选漏掉；
        // 收款后发送方没有新分录，所以这笔钱在整个生命周期里都靠这条规则露头。
        if (r.kind === 'hold' && (r.memo || '').indexOf('转账给') === 0) return true;
        return r.kind === 'transfer' && (r.memo || '').indexOf('红包') !== 0;
      });
    } else if (kind === 'daily') {
      list = list.filter(function (r) { return r.kind === 'daily' || r.kind === 'welcome'; });
    }

    res.json({
      code: 200,
      message: 'ok',
      data: {
        list: list,
        next_before_id: got.next_before_id
      }
    });
  } catch (err) {
    fail(res, err);
  }
});

// ---------------- 津贴 ----------------
router.post('/daily', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    var r = xy.claimDaily(uid);
    var loanRepay = null;
    if (!r.duplicate && r.amount_cent > 0) {
      // 自动还款失败不能连坐「今天领不到津贴」：吞掉异常，还款另有独立入口
      try {
        loanRepay = loan.autoRepayFromDaily(
          uid, r.amount_cent, 'daily:' + uid + ':' + r.date + ':loan');
      } catch (e) {
        loanRepay = null;
      }
    }
    res.json({
      code: 200,
      message: r.duplicate ? '今天已经领过了' : '津贴已到账',
      data: {
        duplicate: !!r.duplicate,
        amount: r.amount,
        streak: r.streak,
        account: loanRepay ? xy.viewAccount(uid) : r.account,
        daily: dailyState(uid),
        loan_repay: loanRepay ? {
          amount: loanRepay.amount,
          loan_id: loanRepay.loan && loanRepay.loan.id,
          remaining: loanRepay.loan && loanRepay.loan.remaining,
          closed: !!(loanRepay.loan && loanRepay.loan.status === 'repaid')
        } : null
      }
    });
  } catch (err) {
    fail(res, err);
  }
});

// ---------------- 找同学 ----------------
router.get('/search', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    var q = String(req.query.q || '').trim();
    if (!q) return res.json({ code: 200, message: 'ok', data: { list: [] } });
    var like = '%' + q + '%';
    var rows = db.prepare([
      'SELECT user_id, net_name, real_name, password_hash FROM users',
      // 只有「停用」才排除。历史脏值（admin_promoted 等）不该让一个正常同学搜不到，
      // 见 migrations/031。
      "WHERE IFNULL(status, '') <> 'disabled' AND user_id <> ? AND (user_id LIKE ? OR net_name LIKE ? OR real_name LIKE ?)",
      'ORDER BY user_id LIMIT 8'
    ].join('\n')).all(uid, like, like, like);

    res.json({
      code: 200,
      message: 'ok',
      data: {
        list: rows.map(function (r) {
          // password_hash 为空 = 跨班镜像用户（钱要走跨班通道，不能直接进账）
          return {
            user_id: r.user_id,
            name: r.net_name || r.real_name || r.user_id,
            remote: !r.password_hash,
            class_admin: constants.isClassAdmin(r.user_id)
          };
        })
      }
    });
  } catch (err) {
    fail(res, err);
  }
});

// ---------------- 转账 ----------------
// 选人列表：全班（含跨班镜像用户，标 remote）。转账 / 指定红包共用这一个接口。
router.get('/people', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    var q = String(req.query.q || '').trim();
    var limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 60, 1), 120);
    var params = [uid];
    var cond = '';
    if (q) {
      cond = ' AND (user_id LIKE ? OR net_name LIKE ? OR real_name LIKE ?)';
      var like = '%' + q + '%';
      params.push(like, like, like);
    }
    var stmt = db.prepare([
      'SELECT user_id, net_name, real_name, password_hash FROM users',
      // 同上：只排除停用账号，别把历史脏值状态的同学藏起来
      "WHERE IFNULL(status, '') <> 'disabled' AND user_id <> ?" + cond,
      'ORDER BY (password_hash IS NULL OR password_hash = \'\') ASC, user_id LIMIT ?'
    ].join('\n'));
    var rows = stmt.all.apply(stmt, params.concat([limit]));

    res.json({
      code: 200,
      message: 'ok',
      data: {
        list: rows.map(function (r) {
          return {
            user_id: r.user_id,
            name: r.net_name || r.real_name || r.user_id,
            remote: !r.password_hash,
            class_admin: constants.isClassAdmin(r.user_id)
          };
        })
      }
    });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/transfer', function (req, res) {
  var body0 = req.body || {};
  var toUser = String(body0.to || '').trim();

  // 金额只在这里解析一次：格式（正数 / 最多两位小数 / 安全整数）先过闸，
  // 再去谈额度与余额。否则天文数字会先撞「今日额度不足」，
  // 用户看到的是一句与真正原因无关的话。
  var amountCent;
  try {
    amountCent = xy.requireAmountCent({ amount: body0.amount }, '转账金额');
  } catch (err) {
    return fail(res, err);
  }

  // 单笔上限先于支付密码与日额度：填了 60 万学元的人该听到「单笔最多」，
  // 而不是「今天额度不够」——后者会让人以为明天再来就能转出去。
  var isCross = !!(toUser && !packetCross.isLocalUser(toUser));
  var maxCent = isCross ? crossPay.MAX_CROSS_CENT : xy.LIMITS.MAX_TRANSFER_CENT;
  if (maxCent > 0 && amountCent > maxCent) {
    return fail(res, new Error((isCross ? '跨班单笔不能' : '单笔转账不能') + '超过 ' + xy.fromCent(maxCent) + ' 学元'));
  }

  // 停用账号先拦掉：它不满足 isLocalUser，会被当成「外班镜像用户」去走跨班通道，
  // 最后报「没找到这位同学所在的班级」——对用户来说等于没说。
  if (toUser) {
    var localPeer = db.prepare('SELECT status FROM users WHERE user_id = ?').get(toUser);
    if (localPeer && localPeer.status === 'disabled') {
      return fail(res, new Error('这个学号已被停用，暂时收不了钱'));
    }
  }

  // 外班同学（镜像用户）：钱必须走「本班回收 → 对班入账」的跨班通道，
  // 绝不能直接 transfer 进镜像账户（那个人永远不会在本班登录，钱就锁死了）。
  if (isCross) {
    try {
      payGuard.guardPay(String(req.user.user_id), body0.pin, amountCent);
    } catch (err) {
      return fail(res, err);
    }
    // 跨班收款单：request_id 带 collect:<单号>:<付款人>，随签名 payload 传到收款班自动核销
    var crossLink = /^(collect:\d+:[A-Za-z0-9_.@:-]{1,64})$/.exec(String(body0.request_id || ''));
    return packetCross.payByUser({
      userId: String(req.user.user_id),
      to: toUser,
      amountCent: amountCent,
      memo: String(body0.memo || '').slice(0, 40),
      link: crossLink ? crossLink[1] : '',
      pool: body0.pool
    }).then(function (tx) {
      res.json({
        code: 200,
        message: tx.status === 'paid' ? '已转出，对方班级已入账'
          : (tx.status === 'pending' ? '对方班级暂时没有响应，稍后自动重试' : ('转账未完成：' + (tx.error || ''))),
        data: {
          cross: true,
          to: toUser,
          to_name: '',
          amount: xy.fromCent(amountCent),
          status: tx.status,
          tx: tx,
          account: xy.viewAccount(String(req.user.user_id))
        }
      });
    }).catch(function (err) { fail(res, err); });
  }

  try {
    var body = req.body || {};
    var uid = String(req.user.user_id);
    var to = String(body.to || '').trim();
    var memo = String(body.memo || body.note || '').slice(0, 60);

    if (!/^\d{4,12}$/.test(to)) throw new Error('学号格式不对');
    if (!(amountCent > 0)) throw new Error('金额至少 0.01 学元');

    // 支付密码 + 当日额度（微信式：先验证再动钱）
    payGuard.guardPay(uid, body.pin, amountCent);

    var requestId = String(body.request_id || '').slice(0, 60);
    var ref = requestId ? ('wallet-transfer:' + uid + ':' + requestId) : undefined;

    // 2026-11-27：本班转账改为「待收款」—— 冻结后等对方点确认，24 小时未收自动退回。
    // 资金仍在 escrow:hold:<付款人>，对方收款前不会出现在任何人余额里。
    var r = transferOrder.create({
      from: uid,
      to: to,
      amountCent: amountCent,
      pool: body.pool || 'grant',   // 默认赠送学元（负责人指定：学生的赠金优先花掉）
      memo: memo,
      ref: ref
    });

    var order = r.order || {};
    res.json({
      code: 200,
      message: r.duplicate ? '这笔转账已经发出过了，等对方收款'
        : '转账已发出，等对方点收款',
      data: {
        pending: true,
        duplicate: !!r.duplicate,
        id: order.id,
        status: order.status,
        to: order.to,
        to_name: order.to_name,
        amount: order.amount,
        memo: order.memo,
        expire_at: order.expire_at,
        expire_in: order.expire_in,
        // 拆池信息保留：前端要显示「送出的是充值还是赠送学元」
        split: { cash: order.cash, grant: order.grant },
        account: xy.viewAccount(uid)
      }
    });
  } catch (err) {
    fail(res, err);
  }
});

// ---------------- 待收款转账（本班） ----------------
// 列表：待我收款 / 我发出的（含已收、已退），钱包页与聊天气泡共用。
router.get('/transfer/list', function (req, res) {
  try {
    res.json({ code: 200, message: 'ok', data: transferOrder.list(String(req.user.user_id)) });
  } catch (err) {
    fail(res, err);
  }
});

// 单笔详情：聊天气泡点开时按 id 拉最新状态（消息文本是不可变的，状态要现查）
router.get('/transfer/:id', function (req, res) {
  try {
    var row = transferOrder.get(parseInt(req.params.id, 10), String(req.user.user_id));
    res.json({ code: 200, message: 'ok', data: transferOrder.view(row, String(req.user.user_id)) });
  } catch (err) {
    fail(res, err);
  }
});

// 收款：不需要支付密码（收钱不是花钱），但只有收款人本人能点。
router.post('/transfer/:id/claim', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    var r = transferOrder.claim(uid, parseInt(req.params.id, 10));
    res.json({
      code: 200,
      message: r.duplicate ? '这笔转账你已经收过了'
        : ('已收款 ' + Number(r.amount || 0).toFixed(2) + ' 学元'),
      data: {
        duplicate: !!r.duplicate,
        amount: r.amount,
        order: r.order,
        account: xy.viewAccount(uid)
      }
    });
  } catch (err) {
    fail(res, err);
  }
});

// 撤回：只有付款人、只有还没被收走的单能撤，钱原路解冻退回。
router.post('/transfer/:id/cancel', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    var r = transferOrder.cancel(uid, parseInt(req.params.id, 10));
    res.json({
      code: 200,
      message: r.duplicate ? '这笔转账已经处理过了' : '已撤回，学元退回可用余额',
      data: { duplicate: !!r.duplicate, order: r.order, account: xy.viewAccount(uid) }
    });
  } catch (err) {
    fail(res, err);
  }
});

// ---------------- 红包 ----------------
router.get('/packets', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    try { yuanbao.sweepExpired(); } catch (e) { /* ignore */ }
    var data = yuanbao.list(uid);
    // 跨班领到的钱不在本班 xy_packet_claim 里，需要合并
    try {
      var remote = packetCross.list(uid, 10);
      if (remote.length) data.claimed = data.claimed.concat(remote);
      data.claimed.sort(function (a, b) { return (b.created_at || 0) - (a.created_at || 0); });
      data.claimed = data.claimed.slice(0, 15);
    } catch (e) { /* 跨班表没建好也不影响本班红包 */ }
    res.json({ code: 200, message: 'ok', data: data });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/packet', function (req, res) {
  try {
    var body = req.body || {};
    var uid = String(req.user.user_id);
    var totalCent = xy.requireAmountCent({ amount: body.total !== undefined ? body.total : body.amount }, '红包总金额');
    var count = parseInt(body.count, 10) || 0;
    var note = String(body.note || '').slice(0, 40);
    payGuard.guardPay(uid, body.pin, totalCent);

    var scope = body.scope === 'cross' ? 'cross' : 'local';
    var kind = ['normal', 'designated', 'phrase'].indexOf(body.kind) >= 0 ? body.kind : 'normal';
    var targets = Array.isArray(body.targets) ? body.targets : [];
    // 指定红包里只要有外班同学，就自动升为跨班（红包码 + 跨班通道都要）
    if (kind === 'designated') {
      for (var ti = 0; ti < targets.length; ti++) {
        if (!packetCross.isLocalUser(String(targets[ti]))) { scope = 'cross'; break; }
      }
    }
    var r = yuanbao.create(uid, totalCent, count, note, 'wallet', {
      scope: scope, kind: kind, passphrase: body.passphrase, targets: targets,
      pool: body.pool          // auto（默认充值优先赠送补）/ cash / grant
    });
    var msg = '红包已发出';
    if (kind === 'designated') msg = '专属红包已发出，只有选中的同学能领';
    else if (kind === 'phrase') msg = '口令红包已发出，领的时候要输入「' + (r.passphrase || note) + '」';
    else if (scope === 'cross') msg = '跨班红包已发出，把红包码发给同学';
    if (body.pool === 'grant') msg += '（赠送学元）';
    else if (body.pool === 'cash') msg += '（充值学元）';
    res.json({
      code: 200,
      message: msg,
      data: r,
      account: xy.viewAccount(uid)
    });
  } catch (err) {
    fail(res, err);
  }
});

// ---------------- 个性化装扮（红包皮肤 / 主页皮肤） ----------------
// GET  /cosmetics          目录 + 我的持有 + 我的装备（装扮页一次拉全）
// POST /cosmetics/buy     购买（支付密码 → 账本 user→seller('cosmetic')）
// POST /cosmetics/equip    装备 / 卸下（code 空 = 恢复默认）
router.get('/cosmetics', function (req, res) {
  try {
    res.json({ code: 200, message: 'ok', data: cosmetic.catalog(req.user.user_id) });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/cosmetics/buy', function (req, res) {
  try {
    var b = req.body || {};
    var r = cosmetic.buy(req.user.user_id, String(b.kind || ''), String(b.code || ''), b.pin);
    res.json({
      code: 200,
      message: '已入手「' + (r.price_cent > 0 ? '付费' : '免费') + '」装扮',
      data: r,
      account: xy.viewAccount(String(req.user.user_id))
    });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/cosmetics/equip', function (req, res) {
  try {
    var b = req.body || {};
    var r = cosmetic.equip(req.user.user_id, String(b.kind || ''), String(b.code || ''));
    res.json({ code: 200, message: r.equipped ? '装扮已上身' : '已恢复默认', data: r });
  } catch (err) {
    fail(res, err);
  }
});

// 凭 红包码 / 口令 / pid 领取（本班 / 外班都走这里）
router.post('/packet/claim-code', function (req, res) {
  var uid = String(req.user.user_id);
  var b = req.body || {};
  packetCross.claimRemote({
    userId: uid,
    code: b.code,
    phrase: b.phrase,
    packetId: b.packet_id,
    baseHint: b.base || '',
    serverId: b.server_id || ''
  }).then(function (r) {
    if (r && r.pending) {
      return res.json({
        code: 200,
        message: r.message || '红包正在自动到账',
        data: { pending: true, amount: 0 },
        account: xy.viewAccount(uid)
      });
    }
    res.json({
      code: 200,
      message: r.duplicate ? '这个红包你已经领过了' : ('抢到 ' + Number(r.amount || 0).toFixed(2) + ' 学元'),
      data: r,
      account: xy.viewAccount(uid)
    });
  }).catch(function (err) {
    fail(res, err);
  });
});

// 口令预览：领取前先看到「谁发的、还剩几个」
router.get('/packet/info', function (req, res) {
  var uid = String(req.user.user_id);
  var code = String(req.query.code || '').trim().toUpperCase();
  var phrase = String(req.query.phrase || '').trim();
  if (!code && !phrase) return fail(res, new Error('缺少红包码或口令'));

  // 查找逻辑统一放进 packet-cross，路由只负责取参。
  // 以前这里有一段「只有 code 就立即返回不存在」的短路，直接把
  // 跨班拼手气红包（恰好只有 6 位码、没有口令）挡在门外，学生永远领不到。
  packetCross.lookup(phrase || code, uid, req.query.base || '', req.query.server_id || '').then(function (p) {
    res.json({ code: 200, message: 'ok', data: p });
  }).catch(function (err) {
    fail(res, err);
  });
});

// 跨班红包领取记录（领取方查看「谁领了」）：红包 id 在对方班级，
// 本地 /packet/:id/claims 永远查不到，必须回源到签发班。
router.get('/packet/claims-cross', function (req, res) {
  var uid = String(req.user.user_id);
  packetCross.claimsRemote({
    userId: uid,
    code: req.query.code,
    phrase: req.query.phrase,
    packetId: req.query.packet_id ? parseInt(req.query.packet_id, 10) : 0,
    baseHint: req.query.base || '',
    serverId: req.query.server_id || ''
  }).then(function (d) {
    res.json({ code: 200, message: 'ok', data: d });
  }).catch(function (err) {
    fail(res, err);
  });
});

// 领取记录：谁领了、各领多少。聊天里点红包即可打开。
router.get('/packet/:id/claims', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    var id = parseInt(req.params.id, 10);
    if (!(id > 0)) throw new Error('红包不存在');
    res.json({ code: 200, message: 'ok', data: yuanbao.claims(id, uid) });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/packet/:id/claim', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    var id = parseInt(req.params.id, 10);
    if (!(id > 0)) throw new Error('红包不存在');
    var r = yuanbao.claim(id, uid, 'wallet', { phrase: (req.body || {}).phrase });
    // 发红包的人有权利知道钱被谁领走了（跨班领取在 /cross/packet/claim 里通知）
    if (!r.duplicate) {
      walletNotify.packetClaimed(r.sender, {
        id: id, note: r.note, remaining_count: r.remaining_count
      }, r.amount_cent, uid);
    }
    res.json({
      code: 200,
      message: r.duplicate ? '你已经领过这个红包' : ('抢到 ' + r.amount.toFixed(2) + ' 学元'),
      data: r,
      account: xy.viewAccount(uid)
    });
  } catch (err) {
    fail(res, err);
  }
});

// ---------------- 榜单 ----------------
// ---------------- 收款 / 群收款（原 AA） ----------------
// 钱的走法是 N 笔同学转账（见 services/collect.js），不另造资金流，
// 所以支付密码、当日额度、幂等这些约束自动生效。
// 路径保留 /collect 是为了兼容旧客户端与既有消息卡片；界面文案统一叫「收款」。

router.get('/collect/list', function (req, res) {
  try {
    res.json({
      code: 200,
      message: 'ok',
      data: collect.list(String(req.user.user_id), {
        limit: req.query.limit,
        groupId: req.query.groupId
      })
    });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/collect', function (req, res) {
  try {
    var body = req.body || {};
    // 前端输入单位是「学元」；老客户端的 perYuan（人民币元）保留兼容。
    // 群收款均摊模式收的是「总额」，每人固定模式收的是「每人金额」。
    var mode = body.mode === 'split' ? 'split' : 'fixed';
    var perCent = null;
    var totalCent = null;
    if (mode === 'split') {
      totalCent = xy.requireAmountCent(
        body.total !== undefined && body.total !== null && body.total !== ''
          ? { amount: body.total }
          : { yuan: body.totalYuan }, '收款总额');
    } else {
      perCent = xy.requireAmountCent(
        body.per !== undefined && body.per !== null && body.per !== ''
          ? { amount: body.per }
          : { yuan: body.perYuan }, '每人金额');
    }
    var r = collect.create({
      creator: String(req.user.user_id),
      title: body.title,
      mode: mode,
      groupId: body.groupId,
      members: body.members,
      perCent: perCent,
      totalCent: totalCent,
      expiresHours: body.expiresHours,
      requestId: body.requestId
    });
    res.json({
      code: 200,
      message: r.duplicate ? '这张收款单已经建过' : '收款单已发出',
      data: r.collect
    });
  } catch (err) {
    fail(res, err);
  }
});

router.get('/collect/:id', function (req, res) {
  try {
    res.json({
      code: 200,
      message: 'ok',
      data: collect.detail(req.params.id, String(req.user.user_id))
    });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/collect/:id/pay', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    var body = req.body || {};
    // 先把单子读出来拿「我这一份」的金额（均摊模式每人可能不同），再走风控
    var d = collect.detail(req.params.id, uid);
    var myCent = d.my_amount_cent || d.per_cent;
    payGuard.guardPay(uid, body.pin, myCent);
    var r = collect.pay(req.params.id, uid, { pool: body.pool });
    res.json({
      code: 200,
      message: r.duplicate ? '你已经付过这一份了' : ('已付 ' + xy.fromCent(myCent) + ' 学元'),
      data: r.collect
    });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/collect/:id/close', function (req, res) {
  try {
    var r = collect.close(req.params.id, String(req.user.user_id), {
      force: !!(req.user.is_class_admin || req.user.is_admin === 1)
    });
    res.json({
      code: 200,
      message: r.duplicate ? '这张收款单已经结束' : '已结束收款',
      data: r.collect
    });
  } catch (err) {
    fail(res, err);
  }
});

// ---------------- 信用 / 贷款（已迁到学元证券） ----------------
// 贷款是投资/信用能力，学生端入口在「学元证券」的「信用」页；
// 班管的信用控制台在 ClassIntra 管理端。钱包不再提供第二个入口。
['/loan', '/loan/:id', '/loan/apply', '/loan/repay'].forEach(function (p) {
  router.all(p, function (req, res) {
    return res.status(410).json({
      code: 410,
      message: '信用/贷款已迁移到「学元证券」应用，请打开学元证券的「信用」页'
    });
  });
});

router.get('/leaderboard', function (req, res) {
  try {
    var uid = String(req.user.user_id);
    var limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
    var rows = xy.leaderboard({ limit: limit });
    var me = null;
    for (var i = 0; i < rows.length; i++) {
      rows[i].is_me = String(rows[i].user_id) === uid;
      if (rows[i].is_me) me = rows[i];
    }
    res.json({
      code: 200,
      message: 'ok',
      data: {
        list: rows,
        me: me,
        account: xy.viewAccount(uid)
      }
    });
  } catch (err) {
    fail(res, err);
  }
});

module.exports = router;
