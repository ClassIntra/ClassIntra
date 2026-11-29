/**
 * 农历/节日/节气辅助模块
 * 封装 lunar-javascript，提供统一的日期信息查询接口
 */
// lunar-javascript 是单文件 UMD（约 302KB，无法 tree-shaking），只为显示
// 「农历初八」不值得压在每个打开日历/计算器的用户身上。
// 改为按需加载：首次调用时返回降级值（公历节日仍可用）+ 后台加载，
// 就绪后派发 ci-lunar-ready，调用方重渲染即可把农历补上。
var Lunar = null;
var _lunarLoading = null;
var _lunarReady = false;

function ensureLunar() {
  if (Lunar) return Promise.resolve(Lunar);
  if (_lunarLoading) return _lunarLoading;
  _lunarLoading = import('lunar-javascript').then(function(mod) {
    Lunar = (mod && mod.default) || mod;
    _lunarReady = true;
    try { window.dispatchEvent(new CustomEvent('ci-lunar-ready')); } catch (e) {}
    return Lunar;
  }).catch(function(e) {
    _lunarLoading = null;
    throw e;
  });
  return _lunarLoading;
}

function isLunarReady() { return _lunarReady; }

// 每次调用若库未就绪，顺手把加载触发掉（不阻塞当前渲染）
function _triggerLunarLoad() {
  if (!Lunar) ensureLunar().catch(function() {});
}

// 公历固定节日（月-日 → 名称）
var SOLAR_FESTIVALS = {
  '01-01': '元旦',
  '02-14': '情人节',
  '03-08': '妇女节',
  '03-12': '植树节',
  '04-01': '愚人节',
  '05-01': '劳动节',
  '05-04': '青年节',
  '06-01': '儿童节',
  '07-01': '建党节',
  '08-01': '建军节',
  '09-10': '教师节',
  '10-01': '国庆节',
  '11-11': '光棍节',
  '12-25': '圣诞节'
};

/**
 * 获取农历信息
 * @param {Date} date
 * @returns {Object} { lunarMonthName, lunarDayName, yearGanZhi, zodiac, lunarMonth, lunarDay }
 */
function getLunarDate(date) {
  if (!Lunar) { _triggerLunarLoad(); return null; }
  try {
    var solar = Lunar.Solar.fromDate(date);
    var lunar = solar.getLunar();
    return {
      lunarMonth: lunar.getMonth(),
      lunarDay: lunar.getDay(),
      lunarMonthName: lunar.getMonthInChinese(),
      lunarDayName: lunar.getDayInChinese(),
      yearGanZhi: lunar.getYearInGanZhi(),
      zodiac: lunar.getYearShengXiao()
    };
  } catch (e) {
    return null;
  }
}

/**
 * 获取农历节日
 * @param {Date} date
 * @returns {Array<string>} 节日名称数组
 */
function getLunarFestivals(date) {
  if (!Lunar) { _triggerLunarLoad(); return []; }
  try {
    var solar = Lunar.Solar.fromDate(date);
    var lunar = solar.getLunar();
    var festivals = lunar.getFestivals();
    return festivals || [];
  } catch (e) {
    return [];
  }
}

/**
 * 获取公历节日
 * @param {Date} date
 * @returns {Array<string>} 节日名称数组
 */
function getSolarFestivals(date) {
  var result = [];
  var key = (date.getMonth() + 1 < 10 ? '0' : '') + (date.getMonth() + 1) + '-' + (date.getDate() < 10 ? '0' : '') + date.getDate();
  if (SOLAR_FESTIVALS[key]) {
    result.push(SOLAR_FESTIVALS[key]);
  }
  // 库未就绪：先只返回静态公历节日（这部分不依赖 lunar-javascript）
  if (!Lunar) { _triggerLunarLoad(); return result; }
  // 也从 lunar-javascript 获取
  try {
    var solar = Lunar.Solar.fromDate(date);
    var festivals = solar.getFestivals();
    if (festivals && festivals.length > 0) {
      for (var i = 0; i < festivals.length; i++) {
        if (result.indexOf(festivals[i]) === -1) result.push(festivals[i]);
      }
    }
  } catch (e) {}
  return result;
}

/**
 * 获取节气（如有）
 * @param {Date} date
 * @returns {string} 节气名，无则返回空字符串
 */
function getSolarTerm(date) {
  if (!Lunar) { _triggerLunarLoad(); return ''; }
  try {
    var solar = Lunar.Solar.fromDate(date);
    var lunar = solar.getLunar();
    var jieQi = lunar.getJieQi();
    // getJieQi 当天不是节气时返回空字符串
    return jieQi || '';
  } catch (e) {
    return '';
  }
}

/**
 * 获取日期的完整信息（农历 + 节日 + 节气）
 * @param {Date} date
 * @returns {Object} { lunar, lunarFestivals, solarFestivals, solarTerm }
 */
function getDateInfo(date) {
  return {
    lunar: getLunarDate(date),
    lunarFestivals: getLunarFestivals(date),
    solarFestivals: getSolarFestivals(date),
    solarTerm: getSolarTerm(date)
  };
}

export { getLunarDate, getLunarFestivals, getSolarFestivals, getSolarTerm, getDateInfo, ensureLunar, isLunarReady };
export default { getLunarDate, getLunarFestivals, getSolarFestivals, getSolarTerm, getDateInfo, ensureLunar, isLunarReady };
