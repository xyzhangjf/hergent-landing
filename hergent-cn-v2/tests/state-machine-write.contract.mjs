#!/usr/bin/env node
/**
 * v859 / T5-a 状态跃迁收口 + 退单接入待我审核 —— 契约
 *
 * 🔴 本契约锁五条病根（每条都是**生产实测**出来的，不是想象）：
 *   1) **管道没接通**：`set_doc_status` 一度在生产**零调用**（全仓 grep 只在自身注释里出现），
 *      `doc_versions` 表在 tenant_1.db 与 erp.db 都**不存在** ⇒ 阶段 1「状态时间线」等于没上。
 *      判据：写 status 的地方必须走 set_doc_status，且调用点数不少于阈值。
 *   2) **静态守卫假绿**：早期守卫只认 `UPDATE 表名`，遇到 f-string 拼表名
 *      （`UPDATE {DOC_TABLES[doc_type]}`）就静默跳过 ⇒ 审批引擎 3 处写入完全没被看见。
 *      判据：动态表名必须被显式报出（用坏样本自证）。
 *   3) **动态守卫假绿**：`SET %s … WHERE status='draft'`（按字段改草稿）曾被误判成一次
 *      状态跃迁。判据：只在 SET 子句里找 `status=`，WHERE 里的不算。
 *   4) **退单死角**：退单没有详情页，「待我审核」里只显示「退单暂未在列表页接入」
 *      ⇒ 老板看得到单、点不动。判据：退单必须能行内通过/驳回，且驳回理由必填。
 *   5) **盲审**：待审清单原先只有单号与节点，没有金额/客户/事由 ⇒ 退单通过与否全凭记忆。
 *      判据：pending 返回 amount/party_name/reason/doc_date，前端真的渲染。
 *
 * 用法：node tests/state-machine-write.contract.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const PROJ = path.resolve(ROOT, '..')
const PROD = path.join(PROJ, '.workbuddy/stage15/prod')
const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')

const ERP     = path.join(PROD, 'erp_db.py')
const SERVER  = path.join(PROD, 'server.py')
const SALES   = path.join(PROD, 'db/queries/sales.py')
const PURCH   = path.join(PROD, 'db/queries/purchases.py')
const APPR    = path.join(PROD, 'db/queries/approvals.py')
const DOCST   = path.join(PROD, 'db/queries/doc_state.py')
const VUE     = path.join(ROOT, 'src/pages/inventory/InvApprovalCenter.vue')
const GUARD   = path.join(PROJ, '.workbuddy/tools/state-write-guard.py')

let pass = 0
const fails = []
const ok = (c, label, extra) => {
  if (c) { pass++; console.log('  ✅ ' + label) }
  else { fails.push(label); console.log('  ❌ ' + label + (extra ? `  ← ${extra}` : '')) }
}
/** 去注释后再判：注释里写「原来用 UPDATE」不能被当成真的在用。 */
const strip = (s) => s.split('\n').filter(l => !/^\s*#/.test(l)).join('\n')

console.log('\n[A] 状态写入收口（管道真的接通了）')
const erp = strip(read(ERP)), srv = strip(read(SERVER))
const sales = strip(read(SALES)), pur = strip(read(PURCH)), appr = strip(read(APPR))

ok(read(DOCST).includes('def set_doc_status'), 'doc_state 仍有 set_doc_status（唯一写入口）')
/** 统计 set_doc_status 的**调用**点数（排除 def 行与 docstring 提及）。
    erp_db.py 里为避免长行用了别名 `_set_st(db, …)`，两个名字都算。 */
const callSites = (src) => (src.match(/(?:\bset_doc_status|\b_set_st)\(\s*db\s*,/g) || []).length
const total = callSites(erp) + callSites(srv) + callSites(sales) + callSites(pur) + callSites(appr)
ok(total >= 14, `set_doc_status 调用点 ≥14（实测 ${total}）`, `实测 ${total}`)
ok(callSites(sales) >= 5, `sales.py 收口 ≥5 处（实测 ${callSites(sales)}）`)
ok(callSites(pur) >= 5, `purchases.py 收口 ≥5 处（实测 ${callSites(pur)}）`)
ok(callSites(appr) >= 3, `approvals.py 收口 ≥3 处（实测 ${callSites(appr)}）`)
ok(callSites(erp) >= 9, `erp_db.py 收口 ≥9 处（实测 ${callSites(erp)}）`)
ok(callSites(srv) >= 2, `server.py 收口 ≥2 处（实测 ${callSites(srv)}）`)
/* 留痕不能靠「另写一条 record_doc_version」补 —— 那是第二份真相源 */
ok(!/record_doc_version\(\s*db\s*,\s*'sale_order'/.test(sales),
   'sales.py 不自造 record_doc_version（留痕只由 set_doc_status 写）')

console.log('\n[B] 静态守卫（能抓裸写 / 不假绿）')
ok(fs.existsSync(GUARD), '守卫脚本存在')
const GUARD_SRC = read(GUARD)
ok(/dynamic/.test(GUARD_SRC) && /UPDATE\\s\+\\\{/.test(GUARD_SRC),
   '守卫识别「动态表名」写入（f-string 拼 {DOC_TABLES[...]}）')
ok(/set_clause/.test(GUARD_SRC), '守卫只在 SET 子句判 status=（WHERE 条件不算赋值）')
ok(!/exempt=True/.test(GUARD_SRC), '守卫不把豁免写成常量（豁免只看 doc-state-exempt 注释）')
/* 真跑一遍：严格模式下必须 0 债务 0 非法 */
let guardOut = '', guardCode = 0
try {
  guardOut = execFileSync('python3', [GUARD, '--strict'], { encoding: 'utf8' })
} catch (e) {
  guardCode = e.status || 1
  guardOut = (e.stdout || '') + (e.stderr || '')
}
ok(guardCode === 0, '守卫 --strict 通过（裸写债务 0 / 非法跃迁 0）',
   guardOut.split('\n').filter(l => l.includes('合计')).join(' '))
ok(/裸写债务 0/.test(guardOut), '守卫报告裸写债务 0', guardOut.split('\n').slice(-3).join(' '))
ok(/豁免 2/.test(guardOut), '豁免恰为 2 处（退货回写 + 新行直过账，均有理由）')
/* 坏样本自证：造一个裸写文件，守卫必须判红 */
const tmp = fs.mkdtempSync(path.join(PROJ, '.workbuddy/stage15/', 'bad-'))
try {
  fs.mkdirSync(path.join(tmp, 'db/queries'), { recursive: true })
  fs.copyFileSync(DOCST, path.join(tmp, 'db/queries/doc_state.py'))
  fs.writeFileSync(path.join(tmp, 'bad.py'),
    'def f(db, oid):\n' +
    '    db.execute("UPDATE sale_orders SET status=\'delivered\' WHERE id=?", (oid,))\n')
  let badCode = 0, badOut = ''
  try {
    badOut = execFileSync('python3', [GUARD, '--root', tmp, '--strict'], { encoding: 'utf8' })
  } catch (e) { badCode = e.status || 1; badOut = (e.stdout || '') }
  ok(badCode !== 0, '坏样本（裸写）被判红 —— 守卫不是恒绿', `rc=${badCode}`)
  ok(/sale_order/.test(badOut) && /delivered/.test(badOut), '坏样本报出了表与目标状态')
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log('\n[C] 待审清单不再盲审（后端字段）')
const apprSrc = read(APPR)
for (const f of ['amount', 'party_name', 'reason', 'doc_date']) {
  ok(new RegExp(`'${f}':`).test(apprSrc), `pending_for_user 返回 ${f}`)
}
ok(/supplier_id/.test(apprSrc) && /customer_id/.test(apprSrc) && /contact_id/.test(apprSrc),
   '四张表列名差异被按类型处理（supplier/customer/contact_id）')
ok(/from_warehouse_id/.test(apprSrc) && /to_warehouse_id/.test(apprSrc),
   '调拨单用「调出 → 调入」当主体（无金额、无客户）')
ok(!/total_amount.*total_amount.*transfer/.test(apprSrc), '没有硬把调拨单塞 total_amount')

console.log('\n[D] 退单死角已消除（前端）')
const vueRaw = read(VUE)
/* 判「界面上还显示」而不是「文件里还提到」：注释里写「原先显示『暂未接入』」是解释，不是死角。 */
const vue = vueRaw.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
ok(!/暂未在列表页接入/.test(vue), '界面不再显示「退单暂未在列表页接入」（注释除外）')
ok(/it\.doc_type === 'return'/.test(vue), '退单走独立分支（行内审批）')
ok(/rowApprove/.test(vue) && /rowReject/.test(vue), '行内 通过 / 驳回 两个动作都在')
ok(/approvalApi\.approve\('return'/.test(vue), "通过调用 approve('return', …)")
ok(/approvalApi\.reject\('return'/.test(vue), "驳回调用 reject('return', …)")
ok(/驳回必须填写理由/.test(vue), '驳回理由必填（空理由不许提交）')
ok(/await prompt\(/.test(vue), '驳回用全局 prompt 弹窗（不是原生 window.prompt）')
ok(/money\(it\.amount\)/.test(vue) && /party_name/.test(vue) && /it\.reason/.test(vue),
   '列表真的渲染 金额 / 往来单位 / 事由')
ok(/if \(!n\) return '—'/.test(vue), '金额 0 显示「—」（调拨无金额，不能写成 ¥0.00）')
ok(/await load\(\)/.test(vue), '审批后刷新清单（不靠本地改状态假装成功）')

console.log('\n[E] 审批引擎本身没被改坏')
ok(/set_doc_status\(db, _STATE_KEY\[doc_type\]/.test(apprSrc), '审批引擎按 _STATE_KEY 走单一源')
ok(/Submitted|submit_for_approval/.test(read(APPR)), '提交入口还在')
ok(/extra_set=\[\('approval_node=\?', \[0\]\)/.test(apprSrc) || /approval_node=\?', \[0\]/.test(apprSrc),
   '提交/驳回时 approval_node 归零仍被写入')
ok(/audit_time=CASE WHEN/.test(apprSrc), '审核时间幂等补齐逻辑保留（只在空时写）')

console.log(`\n结果：${pass} 通过 / ${fails.length} 失败`)
if (fails.length) { console.log('失败项：\n  - ' + fails.join('\n  - ')); process.exit(1) }
process.exit(0)
