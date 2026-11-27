/* 调拨单详情（v996 / P2）
   ────────────────────────────────────────────────────────────────────────
   对标舟谱调拨详情（v995 重采的 5 张真样板）。本契约钉住：
     ① 后端单张详情端点存在、纯 SELECT 不写库、查真表 transfer_orders；
     ② 详情投影带双仓名 / 经办人名 / 审核人名 + 明细混合单位派生；
     ③ **金额诚实**：调拨建单不记价 ⇒ 0 一律返回 null（页面显示 —，不是 ¥0.00）；
     ④ 相邻单据（上一条/下一条）派生存在；
     ⑤ 前端路由是 `transfer/detail/:id`（**不得**是 `transfer/:id`，同级有 `transfer/new`）；
     ⑥ 审批链解析只有一份实现（两页共用），列表页不再自带 JSON.parse 副本；
     ⑦ 状态词表补齐 `pending_approval`（表 CHECK 约束里本来就有，词表曾漏）；
     ⑧ 销售员行级隔离：详情按 operator_id 比对，不只是列表过滤。

   🔴 剥注释按语言分开（py 只剥 #，js 剥块注释/HTML 注释/行注释）。
   🔴 本契约不拆文件（铁律：拆文件后 `!/X/` 否定断言会因文本搬走而恒真）。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BE = path.resolve(ROOT, '..', '.workbuddy', 'remote-erp')
const read = (p) => fs.readFileSync(p, 'utf8')

const stripJs = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/^\s*\/\/.*$/gm, '')
const stripPy = (s) => s.replace(/^\s*#.*$/gm, '')

let pass = 0
let fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) } else { fail++; console.log('  ❌ ' + msg) }
}

const erpdb = stripPy(read(path.join(BE, 'erp_db.py')))
const psi = stripPy(read(path.join(BE, 'routers/psi.py')))
const vue = stripJs(read(path.join(ROOT, 'src/pages/inventory/InvTransferDetail.vue')))
const listVue = stripJs(read(path.join(ROOT, 'src/pages/inventory/InvTransferList.vue')))
const apprJs = stripJs(read(path.join(ROOT, 'src/pages/inventory/transferApproval.js')))
const routerJs = stripJs(read(path.join(ROOT, 'src/router/index.js')))
const apiJs = stripJs(read(path.join(ROOT, 'src/api/psi.js')))
const labelsJs = stripJs(read(path.join(ROOT, 'src/constants/psiLabels.js')))

console.log('\n── A. 后端：单张调拨单详情只读端点 ──')
ok(/def transfer_order_detail\(tid\)/.test(erpdb), 'A1 transfer_order_detail 派生函数存在')
ok(/@router\.get\("\/transfer-orders\/\{tid\}"\)/.test(psi), 'A2 GET /transfer-orders/{tid} 端点存在')
const fnStart = erpdb.indexOf('def transfer_order_detail')
const fnEnd = erpdb.indexOf('\ndef ', fnStart + 5)
const fn = erpdb.slice(fnStart, fnEnd > 0 ? fnEnd : undefined)
ok(fn.length > 500, 'A3 函数体取到（切片未越界）')
ok(!/INSERT INTO|CREATE TABLE|ALTER TABLE|UPDATE |DELETE FROM/.test(fn), 'A4 详情函数纯 SELECT，不建表不写库')
ok(/FROM transfer_orders to_/.test(fn), 'A5 查真表 transfer_orders（不是 sale_orders 的 order_type=transfer）')
ok(/FROM transfer_order_items ti/.test(fn), 'A6 明细查 transfer_order_items')

console.log('\n── B. 详情投影：双仓名 / 人员名 / 明细换算派生 ──')
ok(/w1\.name AS from_wh_name/.test(fn) && /w2\.name AS to_wh_name/.test(fn),
  'B1 双仓名 LEFT JOIN 一次带出（不 N+1）')
ok(/_user_name\(o\.get\("operator_id"\)\)/.test(fn) && /_user_name\(o\.get\("auditor_id"\)\)/.test(fn),
  'B2 经办人/审核人 id → 人名（解析不到退回 用户 #id，不编姓名）')
ok(/with tenant_scope\(None\):/.test(fn),
  'B2a 人员名解析切到**主库**（users 在 erp.db；在租户库上查会被 except 吞成空串）')
ok(/SELECT COALESCE\(display_name, username, ''\) FROM users/.test(fn),
  'B2b 人员显示名取 users.display_name（写成 name 会静默失效 ⇒ 永远只显示 用户 #id）')
ok(/COALESCE\(NULLIF\(TRIM\(COALESCE\(ti\.product_name,''\)\),''\), p\.name, ''\) AS product_name/.test(fn),
  'B3 商品名回退链：明细快照 → 档案名（改名后详情仍与单据一致）')
ok(/p\.barcode/.test(fn), 'B4 条码取自商品档案')
ok(/_it\["conv_text"\] = _conv_text\(_pd\)/.test(fn), 'B5 混合单位换算文案 conv_text（与销售/退货详情同源）')
ok(/_it\["unit_options"\] = _unit_options\(_pd\)/.test(fn), 'B6 单位下拉档位同源派生')
ok(/_it\["base_qty"\] = \(_qty_to_base\([\s\S]{0,120}if _it\.get\("conv_text"\) else None\)/.test(fn),
  'B7 无换算规则时 base_qty 给 None（不用回退原数量冒充已折算）')

console.log('\n── C. 金额诚实（调拨不记价 ⇒ null，不是 0）──')
ok(/_it\["unit_price"\] = \(_up if _up > 0 else None\)/.test(fn), 'C1 行单价 0 ⇒ None')
ok(/_it\["amount"\] = \(_amt if _amt > 0 else None\)/.test(fn), 'C2 行金额 0 ⇒ None')
ok(/"amount": \(round\(sum\(_amts\), 2\) if _amts else None\)/.test(fn), 'C3 合计金额无值 ⇒ None')
ok(/"base_qty": \(sum\(_bqs\) if _bqs and len\(_bqs\) == len\(items\) else None\)/.test(fn),
  'C4 有任一行没换算 ⇒ 小单位合计 None（不给假精确）')

console.log('\n── D. 相邻单据（上一条/下一条）──')
ok(/prev_id/.test(fn) && /next_id/.test(fn) && /has_prev/.test(fn) && /has_next/.test(fn),
  'D1 返回 prev/next id 与有无标志')
ok(/position/.test(fn) && /"total"/.test(fn), 'D2 返回位置读数（第 N / 共 M 张）')

console.log('\n── E. 行级隔离（列表藏 + 详情不许露）──')
ok(/u\.get\("role"\) == "sales"/.test(psi) && /无权查看他人创建的调拨单/.test(psi),
  'E1 详情端点对 sales 比对 operator_id，403 而非放行')

console.log('\n── F. 前端：独立路由 + 列表跳转 ──')
ok(/'transfer\/detail\/:id'/.test(routerJs) && /InvTransferDetail/.test(routerJs),
  'F1 详情路由 transfer/detail/:id 已注册')
ok(!/'transfer\/:id',?\s*component/.test(routerJs),
  'F2 没有写成 transfer/:id（否则 transfer/new 会被当 id=new 吃掉）')
ok(/\/inventory\/transfer\/detail\/' \+ r\.id/.test(listVue) && /function goDetail/.test(listVue),
  'F3 列表单号可点进详情')
ok(/goDetail\(r\)/.test(listVue), 'F4 单号点击绑定了 goDetail')
ok(/getTransfer: \(tid\) => api\(`\/api\/psi\/transfer-orders\/\$\{tid\}`\)/.test(apiJs),
  'F5 前端 API getTransfer 存在')

console.log('\n── G. 审批链唯一实现 + 状态词表补齐 ──')
ok(/export function parseChain/.test(apprJs) && /export function canAct/.test(apprJs)
  && /export function progressText/.test(apprJs), 'G1 共享审批模块导出 parseChain/canAct/progressText')
ok(/from '\.\/transferApproval\.js'/.test(vue) && /from '\.\/transferApproval\.js'/.test(listVue),
  'G2 详情页与列表页都引用同一份实现')
ok(!/JSON\.parse\(r\.approval_chain/.test(listVue),
  'G3 列表页不再自带审批链 JSON.parse 副本（两套实现已合并）')
ok(/pending_approval:\s*\{ text: '待审批'/.test(labelsJs),
  'G4 TRANSFER_STATUS 补 pending_approval（否则待审批显示「未知」）')

console.log('\n── H. 数据诚实 + 响应式 ──')
ok(/const tid = computed\(\(\) => Number\(route\.params\.id\)\)/.test(vue) && /watch\(tid/.test(vue),
  'H1 tid 响应式 + watch 重载（相邻单据换 params 不读死常量）')
ok(/it\.conv_text \|\| '—'/.test(vue), 'H2 无换算规则明细显示 —（不编混合量）')
ok(/it\.amount === null \|\| it\.amount === undefined \? '—'/.test(vue),
  'H3 行金额 null 显示 —（不渲染假 ¥0.00）')
ok(/totals\.amount === null \|\| totals\.amount === undefined \? '—'/.test(vue),
  'H4 合计金额 null 显示 —')
ok(/it\.base_qty === null \|\| it\.base_qty === undefined \? '—'/.test(vue),
  'H5 折小单位量 null 显示 —')
ok(/personText\(o\.operator_name, o\.operator_id\)/.test(vue), 'H6 经办人解析不到显示「用户 #id」而不是空白')

console.log('\n── I. 建单端点透传 unit（真实记账缺陷回归钉）──')
ok(/"unit": str\(it\.get\("unit"\) or ""\)\.strip\(\)/.test(psi),
  'I1 建单端点把 unit 透传给 transfer_order_create')
ok(/function buildBody/.test(stripJs(read(path.join(ROOT, 'src/pages/inventory/new/TransferDocForm.vue'))))
  && /unit: r\.unit \|\| ''/.test(stripJs(read(path.join(ROOT, 'src/pages/inventory/new/TransferDocForm.vue')))),
  'I2 前端建单页确实提交 unit（两端对上才算修完）')

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
