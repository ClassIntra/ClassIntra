// 共享层：金额输入规范化 / 校验（钱包与聊天转账共用唯一一份）
// ============================================================
// 为什么需要它：
//   2026-11-27 生产反馈「转账金额可以随便填」，例如 +67677891131366785024.00。
//   输入框原先用 <input type="number">，浏览器允许 +、-、e、超长数字，
//   值也能一路带到「输支付密码」这一步（只在后端额度校验时才被打回）。
//
// 本模块只做两件事，前后端口径一致：
//   1) readAmountInput(raw)  逐字符清洗，并明确告诉调用方「是不是超限了」
//      —— 超限必须整体回退输入，绝不能静默截断成另一个金额；
//   2) parseAmountInput(raw) 提交前的严格校验（>0、最多两位小数、最多 7 位整数）。
//
// 学元整数部分最多 7 位是本模块的硬边界（9999999.99），业务上限（单笔 500 元等值）
// 由调用方传入 max 再收一次口 —— 上限会随配置变，格式边界不会。
//
// 编码约定：var / function（基线 Chrome 80）

var AMOUNT_INT_DIGITS = 7;      // 学元整数部分最多 7 位
var AMOUNT_DECIMALS = 2;        // 最多两位小数
var AMOUNT_TEXT_RE = /^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/;

function toHalfWidthDigits(s) {
  return String(s || '')
    .replace(/[\uFF10-\uFF19]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    })
    .replace(/[\u3002\uFF0E]/g, '.');
}

// 读一次输入：返回 { text, over, invalid, empty }
//   text    可直接回填输入框的规范化文本（只含数字和一个小数点）
//   over    true = 超出「7 位整数 / 2 位小数」，调用方必须回退并提示
//   invalid true = 出现了金额里不该有的字符（+ - e 字母、第二个小数点…），
//                 整次输入作废 —— 绝不能把 1e30 洗成 130、-5 洗成 5 这种另一个金额
//   empty   当前没有任何有效数字
function readAmountInput(raw) {
  var s = toHalfWidthDigits(raw);
  // 千分位逗号、空格是纯装饰，可以剔除；其余非数字字符一律判非法
  var body = s.replace(/[\s,]/g, '');
  var invalid = /[^\d.]/.test(body);
  var dots = (body.match(/\./g) || []).length;
  if (dots > 1) invalid = true;
  if (invalid) {
    return { text: '', over: false, invalid: true, empty: true, hadBadChar: true };
  }

  var parts = body.split('.');
  var hasDot = parts.length > 1;
  var intRaw = parts[0] || '';
  var decRaw = hasDot ? (parts[1] || '') : '';
  var intTrimmed = intRaw.replace(/^0+(?=\d)/, '');

  var over = intTrimmed.length > AMOUNT_INT_DIGITS || decRaw.length > AMOUNT_DECIMALS;
  var intPart = intTrimmed.slice(0, AMOUNT_INT_DIGITS);
  if (hasDot && intPart === '') intPart = '0';      // .5 → 0.5
  var decPart = decRaw.slice(0, AMOUNT_DECIMALS);
  var text = hasDot ? (intPart + '.' + decPart) : intPart;

  return {
    text: text,
    over: over,
    invalid: false,
    empty: text === '' || text === '.',
    hadBadChar: false
  };
}

// 清洗成可直接回填的文本（不做业务校验）
function sanitizeAmountInput(raw) {
  return readAmountInput(raw).text;
}

// 提交前严格校验：{ ok, value, error, empty, over_max }
function parseAmountInput(raw) {
  var r = readAmountInput(raw);
  if (r.invalid) {
    return { ok: false, value: 0, invalid: true, error: '金额格式不对：只能填数字，最多两位小数' };
  }
  if (r.over) {
    return { ok: false, value: 0, over: true, error: '金额最多 ' + AMOUNT_INT_DIGITS + ' 位整数、' + AMOUNT_DECIMALS + ' 位小数' };
  }
  var text = r.text.replace(/\.$/, '');        // 容忍输入到一半的 "12."
  if (!text) return { ok: false, value: 0, empty: true, error: '请填写金额' };
  if (!AMOUNT_TEXT_RE.test(text)) {
    return { ok: false, value: 0, error: '金额格式不对：只能填数字，最多两位小数' };
  }
  var n = Number(text);
  if (!isFinite(n)) return { ok: false, value: 0, error: '金额格式不对' };
  if (!(n > 0)) return { ok: false, value: 0, error: '金额要大于 0' };
  var cent = Math.round(n * 100);
  if (!isFinite(cent) || cent > 9007199254740991) {
    return { ok: false, value: 0, error: '金额太大' };
  }
  return { ok: true, value: n, cent: cent, text: text };
}

// 完整校验：格式 + 业务上限（max 传学元，未传就只校验格式）
function checkAmountInput(raw, max) {
  var r = parseAmountInput(raw);
  if (!r.ok) return r;
  var limit = Number(max);
  if (isFinite(limit) && limit > 0 && r.value > limit) {
    return { ok: false, value: r.value, over_max: true, error: '单笔最多 ' + limit + ' 学元' };
  }
  return r;
}

export {
  AMOUNT_INT_DIGITS,
  AMOUNT_DECIMALS,
  readAmountInput,
  sanitizeAmountInput,
  parseAmountInput,
  checkAmountInput
};