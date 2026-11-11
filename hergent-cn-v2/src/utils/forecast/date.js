export const ARR_WEEKDAY_CN = { 1: '一', 2: '二', 3: '三', 4: '四', 5: '五', 6: '六', 7: '日' }
export function parseArrivalWeekdays(raw) {
  if (!raw) return []
  const items = Array.isArray(raw) ? raw : String(raw).split(',').map(s => s.trim()).filter(Boolean)
  const out = []
  for (const it of items) {
    const v = parseInt(it, 10)
    if (!isNaN(v) && v >= 1 && v <= 7 && out.indexOf(v) === -1) out.push(v)
  }
  return out.sort((a, b) => a - b)
}
// 统计 [今天, endStr] 闭区间内命中到货星期的天数（JS getDay: 0=周日..6=周六 → 存值 1=周一..7=周日）
export function countWeekdayArrivalsInWindow(weekdays, endStr) {
  if (!weekdays.length || !endStr) return 0
  const set = new Set(weekdays)
  const end = new Date(endStr + 'T23:59:59')
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  let cnt = 0
  for (let d = new Date(now); d <= end; d.setDate(d.getDate() + 1)) {
    const jsDow = d.getDay()
    const stored = jsDow === 0 ? 7 : jsDow
    if (set.has(stored)) cnt++
  }
  return cnt
}

export function addDaysStr(iso, n) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''))
  if (!m) return String(iso || '')
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  d.setDate(d.getDate() + Number(n || 0))
  return fmtDate(d)
}

// 把期次名里的「M月D日」整体后移 n 天。名称里不带年份 ⇒ 只回写月日（跨年由 Date 自行滚动），
// 年份只用于解析基准，取源期次的下单开始年。
export function shiftPeriodNameDates(text, n, baseIso) {
  const s = String(text || '')
  if (!n) return s
  const _y = /^(\d{4})-/.exec(String(baseIso || ''))
  const baseYear = _y ? Number(_y[1]) : new Date().getFullYear()
  return s.replace(/(\d{1,2})月(\d{1,2})[日号]/g, (whole, mo, dd) => {
    const d = new Date(baseYear, Number(mo) - 1, Number(dd))
    if (isNaN(d.getTime())) return whole
    d.setDate(d.getDate() + n)
    return `${d.getMonth() + 1}月${d.getDate()}日`
  })
}

export function fmtDate(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function parsePeriodDates(text) {
  if (!text) return []
  const out = []
  const re = /((\d{4})[-/.年\s]*)?(\d{1,2})[-月.\/](\d{1,2})(?:日|号)?/g
  let m
  while ((m = re.exec(text)) !== null) {
    const year = m[2] ? parseInt(m[2], 10) : new Date().getFullYear()
    const month = parseInt(m[3], 10)
    const day = parseInt(m[4], 10)
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      out.push({ year, month, day })
    }
  }
  const dedup = []
  for (const d of out) {
    const last = dedup[dedup.length - 1]
    if (!last || last.year !== d.year || last.month !== d.month || last.day !== d.day) dedup.push(d)
  }
  return dedup
}

/* ------------------------------------------------------------------
   v803（2026-11-07）：期次名称从「人手敲」升级为「由结构化日期派生」。

   🔴 为什么必须改：期次名不是纯展示 —— 它一直被 `parsePeriodDates` 反解析成
      三个日期字段（`onPeriodNameInput` / `applyNameDatesNow`），复制期次又由
      `shiftPeriodNameDates` 按名称里的「M月D日」整体平移。名称与日期字段是
      **两个真相**，一旦对不上就是错期导出（舟谱模板按报单窗口取数）。
      ⇒ 新建期次时名称改由「下单截止（= 报单日）+ 预计到货」自动生成，
        人不再敲；日期是唯一真相。

   🔴 格式为什么是「11月7日报单 · 11月11日到货」：
      ① 沿用老板与文员已有的书写习惯（历史名如「9月20日报单9月25日到货」），
         不引入新认知；② 不含年份 ⇒ `shiftPeriodNameDates` 的
         `(\d{1,2})月(\d{1,2})[日号]` 正则照常命中，复制期次零改动；
      ③ 实测约 150px，装得下 `.sel-period` 的 208px 限宽（带年份会被截）。

   ⚠️ 「报单日」统一取 **order_end（下单截止）**：生产里手工期次是
      start=end=报单日，自动开表是 (D-1, D)，只有 order_end 两边一致。
   ------------------------------------------------------------------ */
export function buildPeriodName(orderEndIso, arrivalIso) {
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(orderEndIso || ''))
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(arrivalIso || ''))
  if (!a || !b) return ''
  return `${Number(a[2])}月${Number(a[3])}日报单 · ${Number(b[2])}月${Number(b[3])}日到货`
}

/* 名称自己是否已经把「报单日 + 到货日」都说全了。
   判据刻意保守：既要有「到货」二字，又要有 ≥2 个日期 token —— 历史名
   「9月7日报单 · 蒙牛+简爱」只有 1 个日期且不含「到货」⇒ false，
   这类老期次在小程序里必须继续显示裸日期兜底，不能一刀切删掉。
   🔴 小程序 utils/periodName.js 里有逐字同源的实现（跨工程无法 import），
      契约 period-name-dates.contract.mjs 断言两边正则字面量一致。 */
export function periodNameHasBothDates(text) {
  const s = String(text || '')
  if (s.indexOf('到货') < 0) return false
  const hits = s.match(/\d{1,2}[-月.\/]\d{1,2}/g) || []
  return hits.length >= 2
}
