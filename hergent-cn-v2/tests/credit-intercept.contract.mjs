/**
 * v857/T15² 信用超限拦截契约 — 锁「单一校验源 + 失败必须可见 + 不留脏数据」。
 *
 * 为什么需要它：这个能力在生产里躺了很久没生效 —— `check_hierarchy_credit()` 逻辑完整
 * 却**零调用**（死代码），而 `sale_order_create` 里另有一份内联实现；更糟的是端点
 * 无条件 `return {"success": True, **r}`，失败时前端仍提示「已保存」= **假成功**。
 * 这三件事都不会让构建报错、不会让页面报错，只能靠契约盯住。
 *
 * 断言分五组：
 *   A 单一事实源 —— 只允许一份额度校验实现，且 AR 口径是未结清白名单
 *   B 失败必须可见 —— 端点把 error 转非 2xx，AI 调用方不再把 error dict 当订单号
 *   C 失败不得污染关联数据 —— 报价单/项目里程碑不能「主单没建成、状态却推进了」
 *   D 所有下单入口统一 —— 不允许再出现裸 INSERT sale_orders
 *   E 零影响保证 —— 额度 0 必须直接放行（不查 AR），否则会误拦 700+ 家现网客户
 *
 * 数据来源：`.workbuddy/stage1{3,4}/*.prod.py`（部署快照）。⚠️ 生产改动后需重抽快照，
 * 否则本契约验的是旧代码（快照过期本身也是失败信号，见 G0）。
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
const P = {
  sales: resolve(ROOT, '.workbuddy/stage14/sales.prod.py'),
  salesApi: resolve(ROOT, '.workbuddy/stage14/sales_api.prod.py'),
  hermes: resolve(ROOT, '.workbuddy/stage14/hermes_core.prod.py'),
  dami: resolve(ROOT, '.workbuddy/stage14/dami.prod.py'),
  tradeFair: resolve(ROOT, '.workbuddy/stage14/trade_fair.prod.py'),
  erpDb: resolve(ROOT, '.workbuddy/stage13/erp_db.prod.py'),
}

let pass = 0
const fails = []
let QUIET = false
const ok = (cond, label, extra = '') => {
  if (cond) { pass++; if (!QUIET) console.log(`  ✅ ${label}`) }
  else { fails.push(label); if (!QUIET) console.log(`  ❌ ${label}${extra ? `  ← ${extra}` : ''}`) }
}

const src = {}
for (const [k, p] of Object.entries(P)) {
  if (!existsSync(p)) { console.log(`❌ 缺少快照 ${p}`); process.exit(1) }
  src[k] = readFileSync(p, 'utf8')
}

/** 去掉以 # 开头的整行注释，避免「注释里提到某写法」被误判为代码里真有 */
const codeOf = (s) => s.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')

function checkA(t) {
  const s = codeOf(t.sales)
  ok(s.includes('from erp_db import check_hierarchy_credit'), 'A1 建单走统一校验函数 check_hierarchy_credit')
  ok(!s.includes('赊账额度超限: 当前欠款'), 'A2 旧的第二份内联实现已删除（不允许多份口径）', '仍有旧实现')
  // 额度校验块里不得再自己查 contacts.credit_limit（那说明又抄了一份）
  const block = s.slice(s.indexOf('skip_credit_check and customer_id'), s.indexOf('_cols = ['))
  ok(!/SELECT name, credit_limit FROM contacts/.test(block), 'A3 额度校验块内不再自行查 credit_limit 表', '疑似又抄一份')

  // 只看信用校验函数体内 —— 文件里另有约 40 处 status!='paid' 属应收/应付余额统计，
  // 口径收敛是另一件事，不在本次信用拦截范围内（当前 AR 仅 unpaid 一种状态，暂等价）。
  const e = codeOf(t.erpDb)
  const iFn = e.indexOf('def check_hierarchy_credit')
  const fnBody = iFn >= 0 ? e.slice(iFn, e.indexOf('_safe_migrate("v25_rebate_tiers_json"', iFn)) : ''
  ok(iFn > 0 && fnBody.length > 0, 'A4 找到 check_hierarchy_credit 函数体')
  ok(!fnBody.includes("status!='paid'"), 'A4b 校验函数内不用 status!=paid（会把作废单算成欠款）', '仍有 status!=paid')
  ok((fnBody.match(/status IN \('unpaid','partial','overdue'\)/g) || []).length >= 2,
    'A5 本客户与集团汇总两处都用未结清白名单')
}

function checkB(t) {
  const a = codeOf(t.salesApi)
  const iRaise = a.indexOf("raise HTTPException(400, r['error'])")
  const iReturn = a.indexOf('return {"success": True, **r}')
  ok(iRaise > 0, 'B1 建单端点把业务 error 转成 400', '仍是假成功 success:true')
  ok(iRaise > 0 && iReturn > 0 && iRaise < iReturn, 'B2 400 抛在成功返回之前（顺序错了等于没抛）')

  const h = codeOf(t.hermes)
  ok(/if _so\.get\("error"\)/.test(h), 'B3 Hermes AI 开单先判 error 再取 order_id')
  ok(!/oid = db\.sale_order_create\(/.test(h), 'B4 不再把整个返回 dict 当订单号', '仍有裸赋值')

  const d = codeOf(t.dami)
  ok(/if result\.get\('error'\)/.test(d), 'B5 大秘开单失败直接返回真原因')
}

function checkC(t) {
  const s = codeOf(t.sales)
  const iErr = s.indexOf("if r.get('error'):", s.indexOf('def quotation_convert_to_order'))
  const iConv = s.indexOf("UPDATE quotations SET status='converted'", s.indexOf('def quotation_convert_to_order'))
  ok(iErr > 0 && iConv > 0 && iErr < iConv, 'C1 报价转单：失败时不得把报价单标 converted')

  const e = codeOf(t.erpDb)
  const iErr2 = e.indexOf('if so.get("error"):')
  const iInv = e.indexOf("UPDATE proj_milestones SET status='invoiced'")
  ok(iErr2 > 0 && iInv > 0 && iErr2 < iInv, 'C2 项目里程碑：失败时不得打 invoiced/invoice_id=0')
}

function checkD(t) {
  const tf = codeOf(t.tradeFair)
  ok(!/INSERT INTO sale_orders/.test(tf), 'D1 订货会不再裸 INSERT sale_orders', '仍绕过 canonical')
  ok(tf.includes('sale_order_create('), 'D2 订货会改走 canonical 建单')
}

function checkE(t) {
  const e = codeOf(t.erpDb)
  ok(/if credit_limit > 0:/.test(e), 'E1 仅额度>0 才做欠款校验（额度 0 = 不限制）')
  const iLim = e.indexOf("credit_limit = cust.get('credit_limit', 0) or 0")
  const iAr = e.indexOf('SELECT COALESCE(SUM(amount-paid_amount),0) FROM receivables', iLim)
  ok(iLim > 0 && iAr > iLim && e.slice(iLim, iAr).includes('if credit_limit > 0'),
    'E2 查 AR 之前先判额度（额度 0 连查询都不发生 ⇒ 700+ 家客户零影响）')
}

const ALL = { A: checkA, B: checkB, C: checkC, D: checkD, E: checkE }

console.log('══ v857 信用超限拦截契约 ══')
for (const [k, fn] of Object.entries(ALL)) {
  try { fn(src) } catch (e) { fails.push(`${k} 组异常`); console.log(`  ❌ ${k} 组异常：${e.message}`) }
}

// ── 坏样本自证：判据必须真的会判红（防止「改了代码契约却仍绿」） ──
console.log('\n── 坏样本自证 ──')
const bads = [
  ['把端点改回无条件 success', 'B', (s) => ({ ...s, salesApi: s.salesApi.replace("raise HTTPException(400, r['error'])", 'pass') })],
  ['额度校验退回内联实现', 'A', (s) => ({ ...s, sales: s.sales.replace('from erp_db import check_hierarchy_credit', 'pass').replace("if not _ok:\n                return {'error': _why}", '') })],
  ['报价单失败仍标 converted', 'C', (s) => ({ ...s, sales: s.sales.replace("        if r.get('error'):\n            return r\n", '') })],
  ['AR 口径退回 status!=paid', 'A', (s) => ({ ...s, erpDb: s.erpDb.replace(/status IN \('unpaid','partial','overdue'\)/g, "status!='paid'") })],
  ['订货会改回裸 INSERT', 'D', (s) => ({ ...s, tradeFair: s.tradeFair + '\nconn.execute("INSERT INTO sale_orders (customer_id) VALUES (1)")\n' })],
]
for (const [label, grp, mutate] of bads) {
  const m = mutate(src)
  const changed = JSON.stringify(m) !== JSON.stringify(src)
  ok(changed, `坏样本确实改动了源码：${label}`)
  if (!changed) continue
  // 在隔离的作用域里跑判据：不能污染主计数器（否则最后汇总会把坏样本的「预期红」算成主失败）
  const saveP = pass
  const saveF = fails.splice(0, fails.length)
  QUIET = true
  let red = false
  try { ALL[grp](m); red = fails.length > 0 } catch { red = true }
  QUIET = false
  pass = saveP
  fails.length = 0
  fails.push(...saveF)
  ok(red, `  └ 判据判红：${label}`, '判据假绿！')
}

console.log(`\n══ 结果：${pass} 通过 / ${fails.length} 失败 ══`)
if (fails.length) { fails.forEach((f) => console.log(`   - ${f}`)); process.exit(1) }
