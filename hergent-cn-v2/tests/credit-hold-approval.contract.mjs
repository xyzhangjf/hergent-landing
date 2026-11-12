#!/usr/bin/env node
/**
 * v858 / T15² 超限**转审批** + 开单页额度快照契约
 *
 * 🔴 本契约锁四条历史病根（每条都真实踩过）：
 *   1) 「超限直接 400」回潮 —— 老板 2026-11-12 拍板改成转审批，若将来有人把
 *      `raise HTTPException(400, "超信用额度...")` 写回去，等于把老板的决定推翻。
 *   2) **假成功**：超限若返 success 但单没落库，或落成 `signed`（会签收生成应收）——
 *      管控当场作废。判据 = 超限单必须 `status='draft'` 且真的提交审批流。
 *   3) **分支从未执行**（v843 类）：`credit_hold` 写了但拿不到 —— 判据要求
 *      `submit_for_approval('sale'` 真的被调用，且标记真的回给前端。
 *   4) **口径分叉**：开单页显示「可用 ¥500」而保存却提示超限 —— 判据要求额度快照
 *      与超限判定用同一个 AR 白名单（`status IN ('unpaid','partial','overdue')`），
 *      且前端**不得**自己算已用。
 *
 * 用法：node tests/credit-hold-approval.contract.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const PROJ = path.resolve(ROOT, '..')

const SALES_API = path.join(PROJ, '.workbuddy/stage14/sales_api.prod.py')
const PSI_PY    = path.join(PROJ, '.workbuddy/stage14/psi.prod.py')
const ERP_DB    = path.join(PROJ, '.workbuddy/stage13/erp_db.prod.py')
const FORM_VUE  = path.join(ROOT, 'src/pages/inventory/new/SaleDocForm.vue')
const PSI_JS    = path.join(ROOT, 'src/api/psi.js')
const DOC_STATE = path.join(PROJ, '.workbuddy/stage14/doc_state.prod.py')

const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')

let pass = 0
const fails = []
const ok = (c, label, extra) => {
  if (c) { pass++; console.log('  ✅ ' + label) }
  else { fails.push(label); console.log('  ❌ ' + label + (extra ? `  ← ${extra}` : '')) }
}

/** 去掉整行注释后再判（注释里写「不再用 X」不能被当成真的用了 X）。 */
const stripComments = (s) => s.split('\n').filter(l => !/^\s*#/.test(l)).join('\n')

const FILES = {
  salesApi: read(SALES_API),
  psiPy: read(PSI_PY),
  erpDb: read(ERP_DB),
  form: read(FORM_VUE),
  psiJs: read(PSI_JS),
  docState: read(DOC_STATE),
}

function checkA(t) {
  const s = stripComments(t.salesApi)
  ok(!/raise HTTPException\(400,\s*f?["']超信用额度/.test(s),
    'A1 ★超限不再直接 400（改转审批，防老板决定被回潮）')
  ok(/credit_hold\s*=\s*''/.test(s), 'A2 有 credit_hold 标记变量')
  ok(/credit_hold\s*=\s*_why/.test(s), 'A3 判定超限时把原因存进 credit_hold')
  ok(/status=\('draft' if credit_hold else payload\.status\)/.test(s),
    'A4 ★超限单强制落 draft（防 signed ⇒ 签收生成应收）')
  ok(/skip_credit_check=\(bool\(credit_hold\) or/.test(s),
    'A5 已判定时透传 skip_credit_check（否则 db 层二次拦截，转审批走不到）')
  ok(/submit_for_approval\('sale'/.test(s), 'A6 ★建单后真的提交审批流')
  ok(/r\['credit_hold'\]\s*=\s*True/.test(s), 'A7 把 credit_hold 回给前端')
  ok(/r\['credit_reason'\]/.test(s), 'A8 把超限原因回给前端（提示要能说清多少钱超了）')
  ok(!/receivable_list\(contact_type='customer'\)/.test(s),
    'A9 不再全量拉客户应收做内存筛（口径统一走 check_hierarchy_credit）')
  ok(/from erp_db import check_hierarchy_credit/.test(s),
    'A10 判定复用既有函数（不另写第三份实现）')
}

function checkB(t) {
  const s = stripComments(t.erpDb)
  ok(/def credit_snapshot/.test(s), 'B1 erp_db 提供只读额度快照函数')
  const iSnap = s.indexOf('def credit_snapshot')
  const iEnd = s.indexOf('\ndef ', iSnap + 10)
  const body = s.slice(iSnap, iEnd > 0 ? iEnd : undefined)
  ok(/status IN \('unpaid','partial','overdue'\)/.test(body),
    'B2 ★快照的「已用」用未结清白名单（作废/红冲不算欠款）')
  ok(/available.*None/.test(body), 'B3 额度 0 ⇒ available=None（表示不限制，不是可用 0）')
  ok(/_collect_descendant_ids/.test(body), 'B4 共享额度走集团子树汇总（与判定同源）')

  const iChk = s.indexOf('def check_hierarchy_credit')
  /* 🔴 切片必须显式判断「下一个函数找不到」的情况：直接 slice(iChk, -1) 会一路切到文件末尾，
     把 credit_snapshot 里的白名单也算进来 ⇒ 判定口径改坏了也判绿（本次实测踩到）。 */
  ok(iChk >= 0 && iSnap > iChk, 'B0 两个函数都存在且顺序为 判定 → 快照')
  const cbody = s.slice(iChk, iSnap > iChk ? iSnap : s.length)
  ok(!/status\s*!=\s*'paid'/.test(cbody),
    "B5 ★判定函数不用 status!='paid'（作废/红冲单会被算成欠款 ⇒ 误拦）")
  /* 🔴 为什么要求「≥2 处」而不是「≥1 处」：函数里有本客户与集团共享两段 AR 查询，
     只改一处时另一处仍能满足「≥1」⇒ 判据会假绿（本次实测踩到）。 */
  ok((cbody.match(/status IN \('unpaid','partial','overdue'\)/g) || []).length >= 2,
    'B5b ★本客户与集团共享两处 AR 查询都用未结清白名单')
  ok(/credit_limit > 0/.test(cbody), 'B6 额度 0 直接放行（连查询都不发生）')
}

function checkC(t) {
  const s = stripComments(t.salesApi)
  ok(/@router\.get\("\/customers\/\{cid\}\/credit-status"\)/.test(s),
    'C1 额度快照端点已注册')
  ok(/from erp_db import credit_snapshot/.test(s), 'C2 端点复用 erp_db 快照（不重算）')
  const p = stripComments(t.psiPy)
  ok(/customer_credit_status as _legacy_credit_status/.test(p),
    'C3 psi 层 import 了委派目标（委派纪律）')
  ok(/def psi_customer_credit_status/.test(p), 'C4 开单页走的 /api/psi 也有该端点')
  ok(/_legacy_credit_status\(cid, request\)/.test(p), 'C5 psi 端点真的委派（不直连 db）')
}

function checkD(t) {
  const f = t.form
  ok(/psiApi\.customerCredit\(cid\)/.test(f), 'D1 前端调额度快照接口')
  ok(/const creditOver = computed/.test(f), 'D2 有「本单是否超可用」的判定用于提示')
  ok(/creditInfo\.available/.test(f), 'D3 展示用到后端返回的 available')
  ok(!/creditInfo\.value\.used\s*[-+]/.test(f),
    'D4 ★前端不自己算已用/可用（必须整体用后端数字，防口径分叉）')
  ok(/r\.credit_hold\b/.test(f), 'D5 ★保存后识别 credit_hold（超限不是「已保存」）')
  ok(/待审批/.test(f), 'D6 提示里说清「已转待审批」（否则老板不知道要他去放行）')
  ok(/cfg\.value\.isReturn/.test(f) && /if \(!cid \|\| cfg\.value\.isReturn\) return/.test(f),
    'D7 退单不显示额度（退货冲减应收，不占额度）')
  const j = t.psiJs
  ok(/customerCredit:\s*\(id\)\s*=>\s*api\(`\/api\/psi\/customers\/\$\{id\}\/credit-status`\)/.test(j),
    'D8 psi.js 的路径与方法名一致（拼错就是静默 404）')
}

/* E 组：状态机必须真的挡住「待审批 → 出库」。
   这是 2026-11-12 生产 E2E 抓出来的真漏洞：单被压成 pending_approval 后仍能直接
   发货（货出、库存扣、凭证生成、凭证 4 行），管控当场作废。改的是 doc_state 的
   跃迁表 —— 所有写入路径（deliver/ship/guard_sql/旧审核端点）都读它，改一处全覆盖。 */
function checkE(t) {
  const s = stripComments(t.docState)
  const i = s.indexOf("'sale_order': {")
  const j = s.indexOf("'transfer_order': {", i)
  ok(i >= 0 && j > i, 'E1 找到 sale_order 的状态机定义')
  const body = s.slice(i, j > i ? j : s.length)
  const pm = body.match(/'pending_approval':\s*\{([^}]*)\}/)
  ok(!!pm, 'E2 有 pending_approval 的跃迁定义')
  const targets = pm ? [...pm[1].matchAll(/'([a-z_]+)'/g)].map(m => m[1]) : []
  ok(!targets.includes('delivered'),
    'E3 ★待审批不能直接发货（生产实测过：否则超限管控形同虚设）', targets.join(','))
  ok(!targets.includes('picking'), 'E4 待审批也不能拣货（拣货即进入执行）', targets.join(','))
  ok(!targets.includes('confirmed'),
    'E5 不能经 confirmed 绕行（pending→confirmed→delivered）', targets.join(','))
  ok(targets.includes('approved') && targets.includes('cancelled'),
    'E6 正常出路保留（审批通过 / 作废），不把正常操作一起堵死', targets.join(','))
  ok(targets.includes('rejected') || targets.includes('draft'),
    'E7 驳回/退回草稿仍可用（老板要能退回去改）', targets.join(','))
}

const ALL = { A: checkA, B: checkB, C: checkC, D: checkD, E: checkE }

console.log('\n══ v858 超限转审批 · 契约（正向）══')
for (const k of ['A', 'B', 'C', 'D', 'E']) ALL[k](FILES)

// ── 坏样本自证：证明这些判据真的会判红 ─────────────────────────
console.log('\n══ 坏样本自证（判据不许假绿）══')
const bads = [
  ['A 把「超限直接 400」写回去', 'A',
    (t) => ({ ...t, salesApi: t.salesApi.replace("    credit_hold = ''\n",
      "    credit_hold = ''\n    raise HTTPException(400, f\"超信用额度（可用¥1，本次¥2）\")\n") })],
  ['A 超限单不再强制 draft（可能直接 signed）', 'A',
    (t) => ({ ...t, salesApi: t.salesApi.replace("status=('draft' if credit_hold else payload.status)",
      'status=payload.status') })],
  ['A 忘了提交审批流（单压成草稿没人知道）', 'A',
    (t) => ({ ...t, salesApi: t.salesApi.replace("submit_for_approval('sale'", "submit_for_approval('saleX'") })],
  ['B 快照与判定都改回 status!=paid（作废单算欠款）', 'B',
    (t) => ({ ...t, erpDb: t.erpDb.replace(/status IN \('unpaid','partial','overdue'\)/g, "status!='paid'") })],
  ['C psi 端点直连 db 不再委派', 'C',
    (t) => ({ ...t, psiPy: t.psiPy.replace('_legacy_credit_status(cid, request)', 'db_credit(cid)') })],
  ['D 前端不再识别 credit_hold（超限显示「已保存」）', 'D',
    (t) => ({ ...t, form: t.form.replace('r.credit_hold', 'r.credit_holdX') })],
  ['E 待审批又能直接发货（管控作废）', 'E',
    (t) => ({ ...t, docState: t.docState.replace(
      "'pending_approval': {'draft', 'approved', 'rejected', 'cancelled'}",
      "'pending_approval': {'draft', 'approved', 'confirmed', 'picking', 'delivered', 'rejected', 'cancelled'}") })],
]

for (const [label, grp, mutate] of bads) {
  const m = mutate(FILES)
  const changed = Object.keys(m).some(k => m[k] !== FILES[k])
  ok(changed, `坏样本确实改动了源码：${label}`)
  if (!changed) continue
  const before = pass, beforeFails = fails.length
  try { ALL[grp](m) } catch { /* 判红即可 */ }
  const red = fails.length > beforeFails
  pass = before
  fails.length = beforeFails
  ok(red, `  └ 判据判红：${label}`, '判据假绿！')
}

console.log(`\n══ v858 结果：${pass} 通过 / ${fails.length} 失败 ══`)
process.exit(fails.length ? 1 : 0)
