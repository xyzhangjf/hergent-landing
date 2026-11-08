/**
 * v803（2026-11-07）：期次名称在小程序两页的展示判据。
 *
 * 背景：老板要求「期次名称直接体现什么时间报单、什么时间到货」，于是新建期次
 *   的名称改由结构化日期派生为「M月D日报单 · M月D日到货」（Web 端
 *   `src/utils/forecast/date.js::buildPeriodName`）。名称自身已把两个日期说全，
 *   填报页的「到货 YYYY-MM-DD」和「我的提交」里的两处裸日期就成了重复信息。
 *
 * 🔴 但**历史期次原名不动**（老板拍板）：历史名有的压根没写到货日，例如
 *   「9月7日报单 · 蒙牛+简爱」。一刀切删掉日期附注会让老期次丢信息 ⇒
 *   两页都必须按 `periodNameHasBothDates()` 判断是否保留兜底显示。
 * 🔴 后端尚未部署 / 期次被删 / period_id=0 的历史行 ⇒ `period_name` 缺键或空，
 *   此时同样必须回落到原来的日期显示，不能显示空白卡片。
 *
 * ⚠️ 本文件与 Web `date.js::periodNameHasBothDates` 是**跨工程同源实现**
 *   （小程序无法 import Web 源码），两者正则字面量必须逐字一致；
 *   `hergent-cn-v2/tests/period-name-dates.contract.mjs` 会断言这一点。
 */
const EMPTY_LITERALS = ['none', 'null', 'undefined', 'nan', '-', '--', '0000-00-00']

/** 归一：只判断「能不能当成一段名称显示」，不做格式化（格式化＝第二份口径）。 */
function normalizePeriodName(value) {
  if (typeof value !== 'string') return ''
  const s = value.trim()
  if (!s) return ''
  if (EMPTY_LITERALS.indexOf(s.toLowerCase()) >= 0) return ''
  return s
}

/**
 * 名称自己是否已经把「报单日 + 到货日」都说全了。
 * 判据保守：既要有「到货」二字，又要有 ≥2 个日期 token。
 *   「11月7日报单 · 11月11日到货」 ⇒ true（新格式）
 *   「9月20日报单9月25日到货」      ⇒ true（历史但完整）
 *   「9月7日报单 · 蒙牛+简爱」       ⇒ false（历史缺到货日）
 */
function periodNameHasBothDates(text) {
  const s = String(text || '')
  if (s.indexOf('到货') < 0) return false
  const hits = s.match(/\d{1,2}[-月.\/]\d{1,2}/g) || []
  return hits.length >= 2
}

module.exports = { normalizePeriodName, periodNameHasBothDates }
