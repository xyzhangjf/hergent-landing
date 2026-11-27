/* 逾期应收卡片：单条脏数据不得连坐整块（v998 / E）
   ────────────────────────────────────────────────────────────────────────
   起点是一个**生产实证**（只读核验，2026-11-25）：

     `routers/today.py` 与 `hermes_core.py` 各有一份逾期应收逻辑，都写成了
       days = (datetime.now() - datetime.strptime(r.get("due_date", today), "%Y-%m-%d")).days

   `dict.get()` 的默认值**只在键不存在时**生效。库里存空串 `''` 时返回空串，
   `strptime('')` 抛 ValueError；而外层是包住**整个 for 循环**的大 try/except
   ⇒ 排在前面的一条脏数据就让整块逾期卡片消失，界面上零提示（静默失效）。

   实测：tenant_10 有 4 条 `due_date=''` 且 id 最大排最前 ⇒ 改前逾期卡 **0 张**，
   修复后 **3 张**（跳过 4 条并留痕）。tenant_1 的 181 条恰好都有日期，
   所以巡检最初判「两边都坏」是错的 —— 那边只是运气好，不是没 bug。

   本契约钉住的不可回退点：
     A. 逾期判定只有一份实现（`overdue_ar`），空值一律「未知」而非「今天」；
     B. 两处调用都走它，且**跳过条数必须留痕**（静默吞掉＝把数据问题藏起来）；
     C. `today.py` 客户评分的逾期累加同口径（改前把「未知」当「已逾期」）；
     D. `hermes_core` 的 `check_overdue` / `check_receivables` 不再裸索引键；
     E. `seed_demo_into_tenant10.py` 的 products 换算必须带 `unit`/`order_unit`，
        且守卫幂等 + 逐列对照沙箱（防止重建时把 v995 修好的脏值再种回去）。

   🔴 剥注释后做否定断言：改动说明都写成 `#` 行注释，注释里必然引用旧写法，
      不剥就会自我命中（假红）。docstring 内的说明不写具体旧代码，避免同样问题。
   🔴 切片按「def 名 → 下一个顶层 def」取，不用正则跨全文捞。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BE = path.resolve(ROOT, '..', '.workbuddy', 'remote-erp')
const TOOLS = path.resolve(ROOT, '..', '.workbuddy', 'tools')
const read = (p) => fs.readFileSync(p, 'utf8')

const stripPy = (s) => s.replace(/^\s*#.*$/gm, '')

let pass = 0
let fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) } else { fail++; console.log('  ❌ ' + msg) }
}

/** 取某个顶层 def 的函数体（到下一个顶层 def 为止） */
const funcOf = (src, name) => {
  const s = src.indexOf('def ' + name)
  if (s < 0) return ''
  const rest = src.slice(s + 5)
  const m = rest.match(/\ndef /)
  return m ? rest.slice(0, m.index) : rest
}

const overdueMod = read(path.join(BE, 'overdue_ar.py'))
const overdueRaw = stripPy(overdueMod)

const todaySrc = read(path.join(BE, 'routers', 'today.py'))
const todayRaw = stripPy(todaySrc)

const hermesSrc = read(path.join(BE, 'hermes_core.py'))
const hermesRaw = stripPy(hermesSrc)

const seedSrc = read(path.join(TOOLS, 'seed_demo_into_tenant10.py'))
const seedRaw = stripPy(seedSrc)

console.log('\n── A. overdue_ar 是逾期判定的唯一实现 ──')

ok(/def parse_due_date\s*\(/.test(overdueRaw), 'A1 提供 parse_due_date')
ok(/def split_overdue\s*\(/.test(overdueRaw), 'A2 提供 split_overdue')
ok(/def unpaid_only\s*\(/.test(overdueRaw), 'A3 提供 unpaid_only')
ok(/def outstanding_amount\s*\(/.test(overdueRaw), 'A4 提供 outstanding_amount')
ok(/def as_date\s*\(/.test(overdueRaw), 'A5 提供 as_date')

/* 空串/纯空格必须解析成 None —— 绝不能「兜底成今天」（那会把未知当刚到期）。 */
const parseFn = funcOf(overdueRaw, 'parse_due_date')
ok(/if not text:\s*\n\s*return None/.test(parseFn),
   'A6 parse_due_date 对空串返回 None，不兜底成今天')
ok(/except \(ValueError, TypeError\):\s*\n\s*return None/.test(parseFn),
   'A7 parse_due_date 解析失败返回 None，不抛异常')

/* 单条脏数据必须 continue，不能 raise / 不能把整个循环包在裸 try 里。 */
const splitFn = funcOf(overdueRaw, 'split_overdue')
ok(/skipped \+= 1/.test(splitFn) && /continue/.test(splitFn),
   'A8 split_overdue 对脏行走「计数 + continue」而不是抛异常')
ok(/days <= 0/.test(splitFn),
   'A9 今天到期/未到期不算逾期（沿用改前 < today 口径）')

/* 排序不能只按天数：tenant_1 实测「纯按天数」会让首页三张卡全是几百块的老账，
   真正的大额一条都看不到。必须「账龄分档 → 金额降序 → 天数」。 */
ok(/sort\(key=_overdue_rank\)/.test(splitFn), 'A10 split_overdue 用 _overdue_rank 排序')
const rankFn = funcOf(overdueRaw, '_overdue_rank')
ok(/bucket = 0 if days > 90 else \(1 if days >= 30 else 2\)/.test(rankFn),
   'A11 账龄分三档：>90 / 30~90 / <30')
ok(/-outstanding_amount\(row\)/.test(rankFn),
   'A12 同档内按未收金额降序（大额先催）')

console.log('\n── B. routers/today.py 接上唯一实现 ──')

ok(/^import overdue_ar$/m.test(todayRaw), 'B1 import overdue_ar')

const cardsFn = funcOf(todayRaw, '_get_today_cards')
ok(/overdue_ar\.split_overdue\s*\(/.test(cardsFn),
   'B2 逾期卡片走 overdue_ar.split_overdue')
ok(/overdue_ar\.unpaid_only\s*\(/.test(cardsFn),
   'B3 未付筛选走 overdue_ar.unpaid_only')
ok(/for r, _due, days in overdue_list\[:3\]:/.test(cardsFn),
   'B4 循环直接消费 (row, due, days) 三元组，days 不再现场算')

/* 核心回归：逾期判定不许再现场 strptime 解析 due_date —— 一旦回来就是
   「一条空值炸整块」。⚠️ 不能笼统断言「整段不含 strptime」：同一函数里
   「流失风险」段还有一处 `strptime(odate, ...)`，那是订单日期的，且已由
   `if not cname or not odate: continue` + 单条 try 保护，与 due_date 无关。 */
ok(!/strptime\s*\([^)]*due_date/.test(cardsFn),
   'B5 逾期判定不再现场 strptime 解析 due_date（空值不再抛异常）')
ok(!/get\(\s*"due_date"\s*,\s*"9999"\s*\)/.test(todayRaw),
   'B6 全文件不再有 due_date 的 "9999" 哨兵比较（空串会被判成逾期）')

/* 跳过必须留痕：静默吞掉＝把数据问题藏起来。 */
ok(/_date_unknown/.test(cardsFn) && /logging\.getLogger\("hergent"\)\.warning/.test(cardsFn),
   'B7 跳过条数走 warning 留痕，不静默')

/* 客户评分的逾期累加必须同口径，否则同屏两套说法。 */
const scoreFn = funcOf(todayRaw, '_score_customers')
ok(/overdue_ar\.parse_due_date\s*\(/.test(scoreFn),
   'B8 _score_customers 的逾期判定走 parse_due_date（未知不算逾期）')
ok(!/get\(\s*"due_date"\s*,\s*"9999"\s*\)/.test(scoreFn),
   'B9 _score_customers 不再用空串可命中的字符串比较')

console.log('\n── C. hermes_core.py 接上唯一实现 ──')

ok(/^import overdue_ar/m.test(hermesRaw), 'C1 import overdue_ar')

const briefFn = funcOf(hermesRaw, '_generate_daily_briefing')
ok(/overdue_ar\.split_overdue\s*\(/.test(briefFn),
   'C2 每日简报的逾期卡片走 split_overdue')
ok(!/strptime\s*\(/.test(briefFn),
   'C3 每日简报段不含 strptime')

/* check_overdue / check_receivables 改前是 r["status"] 裸索引，缺键即 KeyError。 */
const toolFn = funcOf(hermesRaw, 'execute_tool')
ok(/overdue_ar\.unpaid_only\s*\(/.test(toolFn),
   'C4 工具层未付筛选走 overdue_ar.unpaid_only')
ok(/unknown_due_date/.test(toolFn),
   'C5 check_overdue 把「到期日未知」条数一并返回，不静默')
ok(!/\br\["status"\]/.test(toolFn),
   'C6 工具层不再裸索引 r["status"]（缺键会 KeyError 炸整个工具调用）')
ok(/"overdue_count": len\(overdue_ar\.split_overdue/.test(toolFn),
   'C7 客户资料里的逾期单数走 split_overdue（未知到期日不算逾期）')

console.log('\n── D. seed_demo_into_tenant10.py 防复发 ──')

/* 历史事故：只同步了 medium/large 的 ratio，漏了基础单位 ⇒ 「1箱=12箱」少算 12 倍。 */
const p2 = seedRaw.match(/\("products",\s*2,([\s\S]*?)\),\s*\n\s*\("products",\s*6,/)
const p6 = seedRaw.match(/\("products",\s*6,([\s\S]*?)\),\s*\n\]/)
ok(!!p2 && /"unit":\s*"盒"/.test(p2[1]), 'D1 products 2 的目标值含 unit="盒"')
ok(!!p2 && /"order_unit":\s*"盒"/.test(p2[1]), 'D2 products 2 的目标值含 order_unit="盒"')
ok(!!p6 && /"unit":\s*"瓶"/.test(p6[1]), 'D3 products 6 的目标值含 unit="瓶"')
ok(!!p6 && /"order_unit":\s*"瓶"/.test(p6[1]), 'D4 products 6 的目标值含 order_unit="瓶"')

/* 守卫必须幂等：v995 补丁已经把 unit 改成「盒」，只认旧值会让重跑中止。 */
ok(/got != v and got != tgt/.test(seedRaw),
   'D5 字段守卫幂等（仍是旧值 或 已是目标值 都放行）')
ok(/sbx\."%s"/.test(seedRaw) && /沙箱对不上/.test(seedSrc),
   'D6 目标值逐列对照沙箱，漂移即中止')
ok(/_ABSENT\s*=\s*object\(\)/.test(seedRaw),
   'D7 用哨兵区分「无该列」与「新值是 None」')

console.log(`\n结果：v998 契约 ${pass} 通过 / ${fail} 失败`)
if (fail) {
  console.log('\n失败项需要在交付前修掉。')
  process.exit(1)
}
console.log('全部通过。')
