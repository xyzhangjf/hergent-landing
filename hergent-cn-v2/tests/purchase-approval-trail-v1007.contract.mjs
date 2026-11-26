/* 采购单审批留痕（v1007 / 阶段 0-1）
   ────────────────────────────────────────────────────────────────────────
   背景：`approval_history` 建好了但**全库 0 行** —— 采购审核走的是
   `db/queries/purchases.py::purchase_order_approve`，它只写 `audit_time`/`auditor_id`，
   从来没调过 `erp_db.doc_approve`。界面因此只能显示「什么时候审的」，
   显示不出「谁批的、批的时候说了什么」，反审核之后更是**连谁批过都查不到**。

   本契约钉住：
     ① 写：审核 / 反审核都落 `approval_history`，且与主写入同一事务；
     ② 只记真事：重复点审核（幂等无变化）**不许**再写一条，否则日志看着像批了两回；
     ③ 读：日志视图**优先**读留痕，有留痕时不再合成旧的「审核」行（避免同一事出现两次）；
     ④ 诚实：拿不到姓名就写空串，**绝不**拿 id 冒充姓名；老单无留痕仍走旧口径、不回填；
     ⑤ 端点：批量审核把**当前登录人的显示名**传下去，三个 op 各按各的签名调用。

   🔴 剥注释按语言分开（py 只剥 #，避免注释里写的反例被当成代码）。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BE = path.resolve(ROOT, '..', '.workbuddy', 'remote-erp')
const read = (p) => fs.readFileSync(p, 'utf8')
const stripPy = (s) => s.replace(/^\s*#.*$/gm, '')

let pass = 0
let fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) } else { fail++; console.log('  ❌ ' + msg) }
}

const pur = stripPy(read(path.join(BE, 'db/queries/purchases.py')))
const psi = stripPy(read(path.join(BE, 'routers/psi.py')))

const slice = (src, head, len = 6000) => {
  const i = src.indexOf(head)
  if (i < 0) return ''
  const j = src.indexOf('\ndef ', i + head.length)
  return src.slice(i, j > 0 ? Math.min(j, i + len) : i + len)
}
const trailFn = slice(pur, 'def _po_approval_trail')
const approveFn = slice(pur, 'def purchase_order_approve')
const unapproveFn = slice(pur, 'def purchase_order_unapprove')
const logsFn = slice(pur, 'def purchase_order_logs', 12000)
const batchFn = slice(psi, '@router.post("/purchase-orders/batch")', 9000)

console.log('\n── A. 写：留痕助手存在且与主写入同事务 ──')
ok(trailFn.length > 0, 'A1 `_po_approval_trail` 存在（唯一写入口，不在两处各拼一条 INSERT）')
ok(/INSERT INTO approval_history/.test(trailFn), 'A2 助手真的往 approval_history 插行')
ok(/ref_type,ref_id,workflow_id,step_order/.test(trailFn)
  && /approver_name,action,comment/.test(trailFn),
  'A3 列名与生产表结构逐列对应（ref_type/ref_id/workflow_id/step_order/approver_name/action/comment）')
ok(!/INSERT INTO approval_history/.test(approveFn) && !/INSERT INTO approval_history/.test(unapproveFn),
  'A4 两个业务函数都不自己拼 INSERT（留痕只有一条实现）')
ok(/approver_name=approver_name/.test(approveFn) && /_po_approval_trail\(db, oid, 'approve'/.test(approveFn),
  'A5 审核走助手，action=approve')
ok(/_po_approval_trail\(db, oid, 'unapprove'/.test(unapproveFn), 'A6 反审核也留痕，action=unapprove')
ok(approveFn.indexOf('_po_approval_trail') < approveFn.indexOf('db.commit()'),
  'A7 审核：留痕在 commit 之前（同一事务，不会出现"审核成功但没留痕"）')
ok(unapproveFn.indexOf('_po_approval_trail') < unapproveFn.indexOf('db.commit()'),
  'A8 反审核：留痕在 commit 之前（同上）')
ok(!/db\.commit\(\)/.test(trailFn), 'A9 助手自己不 commit（事务归调用方，避免半截提交）')

console.log('\n── B. 只记真事：幂等重审不产生第二条审核记录 ──')
ok(/_did = /.test(approveFn) && /if _did:/.test(approveFn),
  'B1 审核留痕挂在「本次确实改了东西」上（_did 判定后才写）')
ok(/COALESCE\(audit_time,''\) AS _at/.test(approveFn),
  'B2 _did 的依据读的是真列 audit_time（不是猜状态）')
ok(/approval_logged/.test(approveFn) && /approval_logged/.test(unapproveFn),
  'B3 两个函数都如实回报 approval_logged（写失败不假装成功）')

console.log('\n── C. 读：日志视图优先留痕，且不重复 ──')
ok(/FROM approval_history WHERE ref_type='purchase_order'/.test(logsFn),
  'C1 日志视图按 ref_type=purchase_order 读留痕（与 batch_trace 同一套 ref_type）')
ok(/if _ah:/.test(logsFn) && /else:/.test(logsFn),
  'C2 「有留痕 / 无留痕」两条路互斥（同一张单只用一条，不会同一事出两行）')
ok(/"approve": "审核通过", "unapprove": "反审核"/.test(logsFn),
  'C3 动作→中文事件名有映射（界面文案不出现英文 action）')
ok(/_ev = \{[^}]*\}\.get\(_act, "审批"\)/.test(logsFn),
  'C4 未知 action 也如实显示成「审批」，不丢行也不改名')
ok(/step_order\) or 0/.test(logsFn) || /_so = int/.test(logsFn),
  'C5 节点号只在 >0 时显示（v1007 写的是 0＝单步直批，不能显示成「第 0 关」）')
ok(/approval_history 读取失败/.test(logsFn), 'C6 留痕表读不到时留 warning（不静默、也不让日志 500）')

console.log('\n── D. 诚实：不拿 id 冒充姓名，不编历史 ──')
ok(/_po_get\(od, "audit_time", ""\), "审核"/.test(logsFn),
  'D1 老单（无留痕）仍按 audit_time 出「审核」行，不回填、不猜人名')
ok(!/approver_name=str\(u\.get\("id"\)/.test(psi) && !/approver_name=str\(u\.get\('id'\)/.test(psi),
  'D2 端点不会把用户 id 塞进 approver_name 冒充姓名')
ok(/_who = str\(u\.get\("display_name"\) or u\.get\("username"\) or ""\)/.test(batchFn),
  'D3 批量端点按 display_name → username 取姓名（取不到空串，界面显示 —）')

console.log('\n── E. 端点：三个 op 各按各的签名调用 ──')
ok(/if op == "approve":/.test(batchFn) && /elif op == "unapprove":/.test(batchFn) && /else:\s+# cancel/.test(batchFn),
  'E1 approve / unapprove / cancel 分开调用（cancel 没有留痕参数，共用 kwargs 会 TypeError）')
ok(/approver_name=_who, comment=_cmt/.test(batchFn),
  'E2 审核与反审核都把姓名 + 意见传给数据层')
ok(/"approval_logged": bool\(rr\.get\("approval_logged"\)\)/.test(batchFn),
  'E3 逐单回报里带 approval_logged（用户能看出哪张没留上痕）')

console.log(`\n${fail === 0 ? '✅ PASS' : '❌ FAIL'}  通过 ${pass} / ${pass + fail}\n`)
process.exit(fail === 0 ? 0 : 1)
