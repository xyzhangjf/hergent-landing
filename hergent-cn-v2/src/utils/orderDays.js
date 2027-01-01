/* 「下单日」节奏的**唯一实现** —— 字段 `products.order_days`
   （= 该单品**哪天该下单**；与 `arrival_lead_days`「下单后几天到货」是两个正交维度）。

   由来（用户原话）：「已经能给每个商品配到货周期，但下单的时候还是得自己算今天该下哪些单品」。
   到货周期只回答「几天到」，回答不了「哪天该下」——本文件补的就是后者。

   🔴 为什么不是「给每个品配一个具体日期（10月31号）」：绝对日期第二天就失效，
      每天都要重配一遍。所以配的是**周期规则**，判「今天命中」由本文件算。

   存储格式（紧凑串，空串 = 未设置 = 按「每天」处理，不让用户一上来被筛空）：
     'd'                     每天
     'w:1,3,5'               每周几（1=周一 … 7=周日）
     'p:odd' / 'p:even'      隔天·单号组 / 隔天·双号组（**锚点隔天轮换**，见下）
     'm:3,7,11,15,19,23,27'  每月几号
     多段用 '|' 连接 = **任一命中即算**（如 'w:2|p:even'）
   🔴 后端只做**结构校验**（`db/queries/products.py::normalize_order_rule`），
      语义判定与文案只在这里 —— 两处各写一份判定 = 「后端说是、前端说不是」的静默漂移。

   消费面：「本期预报」主表的「下单日」列、工具栏「今日下单」筛选、
          「批量操作 → 批量设置下单日」弹窗（含从品名识别）。 */

/** 1 = 周一 … 7 = 周日（JS 的 getDay() 里 0 = 周日，这里统一换成 ISO 口径）。 */
export function isoWeekday (d) {
  const w = (d instanceof Date ? d : new Date(d)).getDay()
  return w === 0 ? 7 : w
}

/* ==================== 隔天轮换（v1046 口径修复） ====================

   旧口径：`p:odd` / `p:even` 按**自然月日号奇偶**判（1/3/5… 单号）。
     跨月就撞车：12/31（31 号，奇数）与 1/1（1 号，奇数）同属单号组 ⇒
     同一批单号品被**连着两天**命中（12/31 已下单，1/1 又提示该下）。
   新口径：以 `2026-12-31`（属**单号组**）为锚点，**连续隔天轮换** ——
     与锚点的整天数差为偶数 → 单号组（`p:odd`），奇数 → 双号组（`p:even`）。
       · 12/31 单号组 → 1/1 双号组 → 1/2 单号组 … 跨月不断档、同品不连号；
       · 2026 年 12 月整月与旧口径**逐日一致**（12/1 距 12/31 为 −30，偶数 → 单号组）；
       · 存储串仍是 `p:odd` / `p:even`（零数据迁移，历史配置与后端校验都不动）。 */

/** 锚点日：属「单号组」；与它差**偶数**天 = 单号组，**奇数**天 = 双号组。 */
export const ORDER_ANCHOR = '2026-12-31'

const ANCHOR_Y = 2026
const ANCHOR_M = 12
const ANCHOR_D = 31
const DAY_MS = 86400000
/** 锚点日的 UTC 零点毫秒数（整天数差的基准）。 */
const ANCHOR_STAMP = Date.UTC(ANCHOR_Y, ANCHOR_M - 1, ANCHOR_D)

/**
 * 日期 → 「按**字面**年月日」的 UTC 零点毫秒数。
 * 🔴 字符串**不能**走 `new Date('YYYY-MM-DD')`（按 UTC 解析）再取本地 `getDate()` ——
 *    东八区以西/以东的偏移会把日子挪一天，判定就整体错位。
 *    所以字符串一律拆字面年月日；`Date` 对象用**本地** getFullYear()/getMonth()/getDate()。
 * @param {Date|string} date
 * @returns {number} UTC 零点毫秒数；不可解析 → NaN
 */
function dayStamp (date) {
  if (date instanceof Date) {
    const t = date.getTime()
    if (!isFinite(t)) return NaN
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  }
  const s = String(date == null ? '' : date).trim()
  const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (!m) {
    const d = new Date(s)
    if (!isFinite(d.getTime())) return NaN
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  }
  const y = Number(m[1])
  const mo = Number(m[2])
  const dd = Number(m[3])
  if (!(mo >= 1 && mo <= 12 && dd >= 1 && dd <= 31)) return NaN
  return Date.UTC(y, mo - 1, dd)
}

/**
 * 某日期落在哪个**隔天组**：与锚点 `2026-12-31` 的整天数差为偶数 → `'odd'`（单号组），
 * 奇数 → `'even'`（双号组）；日期不可解析 → `''`（不命中任何一组，与旧口径 NaN 一律不命中一致）。
 * @param {Date|string} date
 * @returns {'odd'|'even'|''}
 */
export function orderDayGroup (date) {
  const stamp = dayStamp(date)
  if (!isFinite(stamp)) return ''
  const diffDays = Math.round((stamp - ANCHOR_STAMP) / DAY_MS)
  return Math.abs(diffDays) % 2 === 0 ? 'odd' : 'even'
}

const WD_CN = { 1: '一', 2: '二', 3: '三', 4: '四', 5: '五', 6: '六', 7: '日' }

/** 把 'w:1,3,5' 的号码段拆成整数数组（保序去重）；非法 → null。 */
function nums (tail, lo, hi) {
  const out = []
  String(tail || '').split(',').forEach(x => {
    const s = String(x).trim()
    if (!/^\d+$/.test(s)) return
    const n = Number(s)
    if (n < lo || n > hi) return
    if (out.indexOf(n) < 0) out.push(n)
  })
  return out.length ? out.sort((a, b) => a - b) : null
}

/**
 * 解析规则串 → 子句数组。认不出返回 []（调用方按「未设置／每天」兜底）。
 * 子句：`{ k:'d' }` / `{ k:'w', v:[1,3] }` / `{ k:'p', v:'odd'|'even' }` / `{ k:'m', v:[3,7] }`
 */
export function parseOrderRule (rule) {
  const s = String(rule == null ? '' : rule).trim()
  if (!s) return []
  const out = []
  s.split('|').forEach(seg => {
    const t = seg.trim()
    if (!t) return
    if (t === 'd') { out.push({ k: 'd' }); return }
    const i = t.indexOf(':')
    if (i < 0) return
    const head = t.slice(0, i).trim().toLowerCase()
    const tail = t.slice(i + 1).trim().toLowerCase()
    if (head === 'w') {
      const v = nums(tail, 1, 7)
      if (v) out.push({ k: 'w', v })
    } else if (head === 'm') {
      const v = nums(tail, 1, 31)
      if (v) out.push({ k: 'm', v })
    } else if (head === 'p' && (tail === 'odd' || tail === 'even')) {
      out.push({ k: 'p', v: tail })
    }
  })
  return out
}

/** 是否「未设置或每天」—— 这类品在「今日下单」里**恒命中**（不让用户一上来被筛空）。 */
export function isOrderEvery (rule) {
  const p = parseOrderRule(rule)
  if (!p.length) return true
  return p.some(c => c.k === 'd')
}

/**
 * 某一天是否命中该规则。
 * 🔴 空串 / 认不出 → true（未设置 = 每天都能下）。这是**刻意的产品口径**：
 *    生产上 187 个品里有 154 个品名无线索、到货周期也多为空，若未设置就判"不下"，
 *    用户点「今日下单」会看到空白表 = 以为数据丢了（v672「177」那次的同一个雷）。
 */
export function orderRuleHit (rule, date) {
  const parts = parseOrderRule(rule)
  if (!parts.length) return true
  const d = date instanceof Date ? date : new Date(date)
  const wd = isoWeekday(d)
  const dom = d.getDate()
  const grp = orderDayGroup(date)   // v1046：'odd' | 'even' | ''（锚点隔天，不再是日号奇偶）
  return parts.some(c => {
    if (c.k === 'd') return true
    if (c.k === 'w') return c.v.indexOf(wd) >= 0
    if (c.k === 'p') return c.v === 'odd' ? grp === 'odd' : grp === 'even'
    if (c.k === 'm') return c.v.indexOf(dom) >= 0
    return false
  })
}

/** 列表文案（列里显示用，尽量短）：'每天' / '隔天·单号组' / '隔天·双号组' / '周一三五' / '每月3·7·11' / '未设置'。 */
export function orderRuleText (rule) {
  const parts = parseOrderRule(rule)
  if (!parts.length) return '未设置'
  const out = []
  parts.forEach(c => {
    if (c.k === 'd') out.push('每天')
    else if (c.k === 'w') out.push('周' + c.v.map(n => WD_CN[n]).join(''))
    else if (c.k === 'p') out.push(c.v === 'odd' ? '隔天·单号组' : '隔天·双号组')
    else if (c.k === 'm') {
      const v = c.v
      out.push('每月' + (v.length > 4 ? v.slice(0, 4).join('·') + '…' : v.join('·')))
    }
  })
  return out.join(' 或 ') || '未设置'
}

/** 完整文案（弹窗/提示用，把「号」补全，避免「每月3」被读成 3 号还是 3 个）。 */
export function orderRuleFull (rule) {
  const parts = parseOrderRule(rule)
  if (!parts.length) return '未设置（按每天算）'
  return parts.map(c => {
    if (c.k === 'd') return '每天'
    if (c.k === 'w') return '周' + c.v.map(n => WD_CN[n]).join('、')
    if (c.k === 'p') return c.v === 'odd' ? '隔天·单号组（12/31、1/2、1/4…）' : '隔天·双号组（1/1、1/3、1/5…）'
    if (c.k === 'm') return '每月 ' + c.v.join('、') + ' 号'
    return ''
  }).filter(Boolean).join('，或')
}

/** 今天是几号/周几（按钮 title 用，让用户知道「今日」的判定基准）。 */
export function todayLabel (date) {
  const d = date instanceof Date ? date : new Date(date)
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + WD_CN[isoWeekday(d)]
}

/* ============================ 从品名识别节奏 ============================
   生产实测（2026-10-31，本期 187 行）：33 个品的**名字里本来就写着节奏**——
     「每日鲜酪蓝莓+3发货(单号下单）」    17 个「单号/双号下单」
     「友芝友汉口老酸奶桂花+4到货（3.7.11.15.19.23.27）」  15 个括号日期清单
     「每日鲜语…（固定每周二，四，五，日下单）」            1 个周几
   一次性把这些翻成规则，用户只校对，比逐个手点快得多（批量弹窗里的「从品名识别」）。

   🔴 刻意**保守**：认不出就返回 null（宁可不填，不乱填）。规则一旦填错，
      「今日下单」会把该下的品筛掉 —— 比不填危险得多。 */

const CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7, 七: 7 }

/** 品名 → `{ rule, label, why }`；认不出 → null。 */
export function guessOrderRuleFromName (name) {
  const n = String(name || '')
  if (!n) return null

  /* ① 单号 / 双号（最直白，优先）。v1046：label 用新词「隔天·单号组 / 隔天·双号组」，
        `why` 仍照抄品名原话（品名里写的确实是「单号下单」）。 */
  if (/双号下单|双号发货|逢双/.test(n)) {
    return { rule: 'p:even', label: '隔天·双号组', why: '品名写了「双号下单」' }
  }
  if (/单号下单|单号发货|逢单/.test(n)) {
    return { rule: 'p:odd', label: '隔天·单号组', why: '品名写了「单号下单」' }
  }

  /* ② 括号里的日期清单：全角/半角括号，分隔符 . ． , ，、 都认；要求 ≥3 个且都在 1~31
        （单个数字多半是规格，不认） */
  const m = n.match(/[（(]\s*(\d{1,2}(?:\s*[.．,，、]\s*\d{1,2}){2,})\s*[）)]/)
  if (m) {
    const v = []
    String(m[1]).split(/[.．,，、]/).forEach(x => {
      const k = Number(String(x).trim())
      if (k >= 1 && k <= 31 && v.indexOf(k) < 0) v.push(k)
    })
    if (v.length >= 3) {
      v.sort((a, b) => a - b)
      return { rule: 'm:' + v.join(','), label: '每月 ' + v.length + ' 个日期', why: '品名括号里是一串日期' }
    }
  }

  /* ③ 每周几：`每周二，四，五，日` / `每周一三五` / `周1,3,5`
        🔴 只在出现「每周 / 周X下单」时认，避免「周一配送」这类无关字样 */
  if (/每?周/.test(n) && /下单|报单|订货/.test(n)) {
    const seg = n.match(/每周([一二三四五六日天0-9，,、\s]+)/)
    if (seg) {
      const v = []
      const raw = String(seg[1])
      raw.replace(/[一二三四五六日天]/g, ch => {
        const k = CN_NUM[ch]
        if (k && v.indexOf(k) < 0) v.push(k)
        return ch
      })
      raw.replace(/\d/g, dd => {
        const k = Number(dd)
        if (k >= 1 && k <= 7 && v.indexOf(k) < 0) v.push(k)
        return dd
      })
      if (v.length) {
        v.sort((a, b) => a - b)
        return { rule: 'w:' + v.join(','), label: '周' + v.map(x => WD_CN[x]).join(''), why: '品名写了「每周…下单」' }
      }
    }
  }

  /* ④ 「每天 / 天天」 */
  if (/每天|天天|每日[^鲜]/.test(n)) return { rule: 'd', label: '每天', why: '品名写了「每天」' }

  return null
}

/* ============================ 文本 → 规则（粘贴 / 网格手输） ============================

   由来（用户 2026-11-13）：「到货周期 / 永辉编码 / 下单日 / 单价（进价/箱）这些列的数据
   是不能批量粘贴的」—— 这几列当年一律设成只读（`edit:'ro'`），因为网格保存路径里没有它们，
   摆输入框就是「假旋钮」。放开成可写之后，**必须**把人话翻成存储用的紧凑串：
   `products.order_days` 只认 `d` / `w:1,3` / `p:odd` / `m:3,7`，后端 `normalize_order_rule`
   认不出就整列不写（静默丢数据）——「粘了没生效且不报错」正是要治的病。

   🔴 认不出返回 `null`，**不是** ''：
      '' 的语义是「未设置 = 按每天算」，是**合法值**；null 表示「这段我不懂」。
      调用方必须跳过并报数 —— 把不懂的写成"未设置"等于静默清空用户配置。

   🔴 与 `guessOrderRuleFromName` 的分工（别合并）：
      那个是从**长品名里捞线索**（'每日鲜酪蓝莓+3发货(单号下单)'），必须保守；
      本函数要求**整串都能解释**（用户明确粘的就是这一列的值），可以认得更宽，
      但同样不接受"含认不出片段"的串 —— 宁可报错让用户自己改。 */

const CN_WD = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7, 七: 7 }

/** 文本 → 规则串；`''` = 明确「未设置」；`null` = 认不出（调用方跳过并报数）。 */
export function orderRuleFromText (text) {
  const raw = String(text == null ? '' : text).trim()
  if (!raw) return ''
  if (/^(未设置|无|暂无|不限|清空|—|－|-|\/)$/.test(raw)) return ''
  /* ① 已经是紧凑串（老用户可能直接从别处拷 'w:1,3,5'）—— 认得出就原样收 */
  const compact = raw.replace(/\s+/g, '')
  if (/^d$/i.test(compact)) return 'd'
  if (/^[wmp]:[^|]+(?:\|[wmp]:[^|]+)*$/i.test(compact) && parseOrderRule(compact).length) {
    return compact.toLowerCase()
  }
  /* ② 尾缀对规则没有信息量：'每周一三五下单' / '单号报单'。
     🔴 尾缀里**不能**包含 `日`：'每日' 会被剥成 '每'、'每周六日' 会丢掉周日。 */
  const s = raw
    .replace(/[（(]\s*[）)]/g, '')
    .replace(/(下单|报单|订货|发货|到货|配送)$/g, '')
    .trim()
  if (!s) return null
  /* ③ 每天 —— 与其它片段并存时「每天」吃掉全部（orderRuleHit 里 d 恒真） */
  if (/(每天|天天|每日|日配)/.test(s)) return 'd'
  const parts = []
  /* ④ 单号 / 双号。v1046 起文案叫「隔天·单号组 / 隔天·双号组」—— 新词里仍含「单号」
        「双号」，所以这一条正则**同时认新旧两种写法**（旧词 单号/单日/逢单/奇数 也继续认）。
       🔴 新词里的 `·` 不会撞上 ① 的紧凑串分支（那条要求以 `w:` / `m:` / `p:` 开头）。 */
  if (/(单号|单日|逢单|奇数)/.test(s)) parts.push('p:odd')
  if (/(双号|双日|逢双|偶数)/.test(s)) parts.push('p:even')
  /* ⑤ 每周几。**全局**扫 '周X'，且允许逗号/顿号续写在同一个匹配里 ——
        '周一、周三、周五' 与 '每周二，四，五，日' 两种写法都能收全。
        （若只在第一个关键词后取字符类，'、周' 会把第二段截断，只剩第一个周几。） */
  const wd = []
  s.replace(/(?:每)?(?:周|星期|礼拜)\s*([一二三四五六日天\d]+(?:[\s、,，和]+[一二三四五六日天\d]+)*)/g, (all, g) => {
    String(g).replace(/[一二三四五六日天]/g, ch => {
      const k = CN_WD[ch]
      if (k && wd.indexOf(k) < 0) wd.push(k)
      return ch
    })
    String(g).replace(/\d/g, d => {
      const k = Number(d)
      if (k >= 1 && k <= 7 && wd.indexOf(k) < 0) wd.push(k)
      return d
    })
    return all
  })
  if (wd.length) parts.push('w:' + wd.sort((a, b) => a - b).join(','))
  /* ⑥ 每月几号。顺序有讲究：
        a. 显式「每月 3、7、11」先整段收（否则下面只认到紧挨「号」的那个 11）；
        b. 再收「N号」这种逐项写法；
        c. 最后才认**纯数字清单** —— 它最容易被误读成规格/数量，故要求整串都是数字。 */
  const md = []
  const addDay = n => { if (n >= 1 && n <= 31 && md.indexOf(n) < 0) md.push(n) }
  const monList = s.match(/(?:每月|每个月)\s*([\d\s.．,，、]+)/)
  if (monList) String(monList[1]).split(/[.．,，、\s]+/).forEach(x => { if (x) addDay(Number(x)) })
  s.replace(/(\d{1,2})\s*号/g, (all, d) => { addDay(Number(d)); return all })
  if (!md.length) {
    const plain = s.replace(/[.．,，、/\\\s]+/g, ',')
    if (/^\d{1,2}(?:,\d{1,2})*$/.test(plain)) plain.split(',').forEach(x => addDay(Number(x)))
  }
  if (md.length) parts.push('m:' + md.sort((a, b) => a - b).join(','))
  return parts.length ? parts.join('|') : null
}
