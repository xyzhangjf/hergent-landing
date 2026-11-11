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

/**
 * v835（2026-11-09）：填报页把「门店 + 期次」并到同一行 ⇒ 期次名必须压短。
 * 老板拍板的写法：`11/11报单 · 11/13到货`（把「月/日」换成「/」，语义一个不少）。
 *
 * 🔴 只压**显示**：`period.display` 仍是完整名（picker 弹层里要能看清全称），
 *   后端数据、picker 的 range-key 一律不动。
 * 🔴 老期次名里没写到货日的（如「9月7日报单 · 蒙牛+简爱」），用 `arrival_date`
 *   补一段「M/D到货」—— 这原本是右侧那条「到货 YYYY-MM-DD」兜底提示要说的
 *   同一件事；并进名字之后就不再单列，否则一行放不下、信息还重复。
 * 🔴 **两个日期必须排在名字最前面**，品牌名之类的"其它文字"一律挪到最后：
 *   这一行会按 CSS 截断（max-width 约 13 个字），排在后面的会被省略号吃掉。
 *   品牌名丢了还有「本期可报品牌」横幅兜着，**到货日丢了没有任何地方补** ——
 *   而它正是决定"报多少"的依据。所以宁可截掉品牌名，也不能截掉日期。
 * ⚠️ 两处日期都取不到（名称是纯文字，如「特殊加单期」）就原样回（仅做月/日缩写）；
 *   宁可长，不许空。
 */
function shortPeriodName(name, arrivalDate) {
  const s = normalizePeriodName(name)
  if (!s) return ''
  const RE_ORDER = /(\d{1,2})月(\d{1,2})日\s*报单/
  const RE_ARRIVE = /(\d{1,2})月(\d{1,2})日\s*到货/
  const mo = s.match(RE_ORDER)
  const ma = s.match(RE_ARRIVE)
  const parts = []
  let rest = s
  if (mo) { parts.push(mo[1] + '/' + mo[2] + '报单'); rest = rest.replace(mo[0], '') }
  if (ma) { parts.push(ma[1] + '/' + ma[2] + '到货'); rest = rest.replace(ma[0], '') }
  // 一个日期都没认出来 ⇒ 不是「M月D日报单」这种结构化名称，只做月/日缩写
  if (!parts.length) return s.replace(/(\d{1,2})月(\d{1,2})日/g, '$1/$2')
  if (!ma) {
    // 名称只说报单日：到货日从 arrival_date 补（去前导零，与「9/7」的写法对齐）
    const m = String(arrivalDate || '').match(/(\d{1,2})[-/](\d{1,2})\s*$/)
    if (m) parts.push((+m[1]) + '/' + (+m[2]) + '到货')
  }
  const extra = rest.replace(/^[\s·]+|[\s·]+$/g, '')
  if (extra) parts.push(extra)
  return parts.join(' · ')
}

module.exports = { normalizePeriodName, periodNameHasBothDates, shortPeriodName }
