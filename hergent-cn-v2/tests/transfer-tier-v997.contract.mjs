/* 调拨列表分档口径 + 勾选浮条 + 建单快捷键（v997 / P2+P3）
   ────────────────────────────────────────────────────────────────────────
   起点是一个**生产实证**（不是推测）：`transfer_orders.product_name` 全为空串、
   `quantity` 全为 0 —— 单头这两列是 v107「一单一商品」时代的遗留字段，多行明细化
   之后没有任何写入路径。后果：调拨列表的「商品」「数量」两列对每一张单都是空的，
   合计行永远是 0。本契约钉住修复后的口径不可回退：

     ① 数量按舟谱口径**大/中/小分档**累加（不折小单位、不进位、不相加）；
     ② 单位为空的**历史单**单独落 `none` 档，绝不混进三档；
     ③ 合计与列表**共用同一段 JOIN**，且 `none_orders` 必须报出来；
     ④ 前端商品名走 `product_name_text`（单头空则明细首行），并标注「等 N 种」；
     ⑤ 数量列/合计/导出**同一套 colText 口径**（避免同屏两个说法）；
     ⑥ 假排序下架：`product_name` / `quantity` 不再提供排序入口；
     ⑦ 批量「追加备注」= 追加不覆盖、逐条 UPDATE、不动状态；
     ⑧ 勾选浮条只搬运既有动作，`pickBatch` 仍是唯一执行入口；
     ⑨ 建单快捷键是真快捷键且有三道闸门（防重复建单 / 防动已终态单）。

   🔴 剥注释按语言分开（py 只剥 #，js 另剥块注释/HTML 注释/行注释）。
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
const listVue = stripJs(read(path.join(ROOT, 'src/pages/inventory/InvTransferList.vue')))
/* v1021（A-1/A-4）：勾选浮条从本页上提到共享壳 `PsiListShell`。
   H1/H2 的断言对象改为「壳里有那条 UI」+「本页确实把 selected 传进去」——
   否则契约会因为"代码搬了家"恒红，而它原本防的是"浮条消失/报错条数"。 */
const shellVue = stripJs(read(path.join(ROOT, 'src/components/PsiListShell.vue')))
const formVue = stripJs(read(path.join(ROOT, 'src/pages/inventory/new/TransferDocForm.vue')))
const apiJs = stripJs(read(path.join(ROOT, 'src/api/psi.js')))

/** 按函数名切一段源码（下一个顶级 def 为界）。 */
const slicePy = (src, name) => {
  const s = src.indexOf('def ' + name)
  if (s < 0) return ''
  const e = src.indexOf('\ndef ', s + 5)
  return src.slice(s, e > 0 ? e : undefined)
}
const listFn = slicePy(erpdb, 'transfer_order_list')
const sumFn = slicePy(erpdb, 'transfer_order_summary')
const noteFn = slicePy(erpdb, 'transfer_order_append_note')

console.log('\n── A. 后端：大/中/小分档聚合 ──')
ok(/^_T_LARGE\s*=/m.test(erpdb), 'A1 大单位归档条件 _T_LARGE 存在')
ok(/_T_MED\s*=.*NOT.*_T_LARGE/s.test(erpdb), 'A2 中档排除大档（三档互斥，防同行重复计两档）')
ok(/_T_SMALL\s*=.*NOT.*_T_MED/s.test(erpdb), 'A3 小档排除中档（同上）')
ok(/_T_NONE\s*=.*NOT.*_T_SMALL/s.test(erpdb), 'A4 none 档排除三档（历史/脏单位单独归集）')
ok(/_TRANSFER_TIER_JOIN\s*=/.test(erpdb), 'A5 分档 JOIN 片段是模块级常量（列表与合计共用一份）')
/* ⚠️ 断言写法注意：`_TRANSFER_TIER_JOIN` 在源码里是**相邻字符串字面量拼接**，
   不是拼接后的整串 ⇒ 不能写 `LEFT JOIN \(\s*SELECT`，中间隔着 `"` 与换行缩进。 */
ok(/LEFT JOIN \(/.test(erpdb) && /SELECT ti\.transfer_id/.test(erpdb),
   'A6 是 LEFT JOIN 子查询（空明细单不会凭空消失）')
ok(/GROUP BY ti\.transfer_id/.test(erpdb), 'A7 按单聚合（不是逐行相关子查询）')
ok(/def _tier_pack\(/.test(erpdb), 'A8 _tier_pack 归一函数存在')
ok(/unit_kinds/.test(erpdb), 'A9 每档带 unit_kinds（判断该档单位名是否唯一）')

console.log('\n── B. 后端：列表投影 ──')
ok(listFn.length > 400, 'B1 transfer_order_list 切片取到')
ok(/_TRANSFER_TIER_JOIN/.test(listFn), 'B2 列表实际 JOIN 了分档子查询')
ok(/qty_tiers/.test(listFn), 'B3 列表返回 qty_tiers 结构化分档')
ok(/product_name_text/.test(listFn), 'B4 列表返回 product_name_text（单头空则明细首行）')
ok(/d\.get\("product_name"\) or ""\)\.strip\(\)/.test(listFn), 'B5 商品名回退链：先单头快照')
ok(/first_product_name/.test(listFn), 'B6 回退到明细首行名')
ok(/SELECT to_\.\*/.test(listFn), 'B7 保留 to_.* 原值（老调用方零影响，原值可查）')
ok(/COALESCE\(tq\.line_count,0\)/.test(listFn), 'B8 无明细单 coalesce 成 0 而非 null')

console.log('\n── C. 后端：合计口径 ──')
ok(sumFn.length > 300, 'C1 transfer_order_summary 切片取到')
ok(/_TRANSFER_TIER_JOIN/.test(sumFn), 'C2 合计与列表共用同一段 JOIN（口径不会漂移）')
/* ⚠️ 这里只能做**正向**断言：函数 docstring 里写着历史口径「v992 原口径 SUM(to_.quantity)」，
   否定断言 `!/SUM\(to_\.quantity\)/` 会被自己的说明文字命中（假红）。 */
ok(/COALESCE\(SUM\(COALESCE\(tq\.qty_large,0\)\),0\)/.test(sumFn),
   'C3 合计按 tq 分档求和（不再 SUM(to_.quantity)，该列生产全为 0）')
ok(/'large'|"large"/.test(sumFn) && /'medium'|"medium"/.test(sumFn) && /'small'|"small"/.test(sumFn),
   'C4 三档分开返回 tiers.large/medium/small')
ok(!/ql\s*\+\s*qm|qm\s*\+\s*qs|ql\s*\+\s*qs/.test(sumFn),
   'C5 三档绝不相加（2 大 + 402 中 = 404 无业务含义）')
ok(/none_orders/.test(sumFn), 'C6 none_orders 报出来（没算进合计的单据数）')
ok(/empty_orders/.test(sumFn), 'C7 empty_orders 报出来（一张明细都没有的空单）')

console.log('\n── D. 前端：列表展示 ──')
ok(/\{\s*key:\s*'quantity'[^}]*w:\s*1[0-9][0-9]/.test(listVue), 'D1 数量列宽 ≥ 100（分档文本不被截断）')
ok(/case 'quantity': return tierText\(r\.qty_tiers\)/.test(listVue), 'D2 colText(quantity) 走 tierText（导出同源）')
ok(/r\.product_name_text/.test(listVue), 'D3 商品列读 product_name_text')
ok(/等 ' \+ n \+ ' 种'/.test(listVue), 'D4 多行商品标注「等 N 种」')
ok(/function tierParts\s*\(/.test(listVue), 'D5 tierParts 存在（三档分别取）')
ok(/unit_kinds \|\| 0\) === 1/.test(listVue), 'D6 单位名唯一时才显示真实单位（否则退回 大/中/小）')
ok(/\{\{ footQtyText \|\| '—' \}\}/.test(listVue), 'D7 tfoot 走 footQtyText')
ok(/v-if="summaryNoneOrders"/.test(listVue), 'D8 有未计入单据时必须显示警示行')
ok(!/footQty\b(?!Text)/.test(listVue), 'D9 旧的裸数字 footQty 已清除')

console.log('\n── E. 前端：假排序下架 ──')
const sortBlock = listVue.slice(listVue.indexOf('const SORT_KEY'), listVue.indexOf('const SORTABLE'))
ok(sortBlock.length > 50, 'E1 SORT_KEY 块取到')
ok(!/product_name:\s*'product_name'/.test(sortBlock), 'E2 商品列不再可排序（该列生产全空 ⇒ 点了没反应）')
ok(!/quantity:\s*'quantity'/.test(sortBlock), 'E3 数量列不再可排序（跨单位比大小无定义）')
ok(/order_no:\s*'order_no'/.test(sortBlock), 'E4 其余列排序保留（不是把排序整个砍掉）')

console.log('\n── F. 后端：批量追加备注 ──')
ok(/def transfer_order_append_note\(/.test(erpdb), 'F1 追加备注函数存在')
ok(/get_db_tx\(\)/.test(noteFn), 'F2 写库走 get_db_tx（get_db 的 finally 是 rollback，会静默丢弃）')
ok(!/UPDATE\s+transfer_orders\s+SET\s+note[\s\S]*WHERE\s+id\s+IN/.test(noteFn),
   'F3 不做 UPDATE ... IN 批量覆盖（逐条走既有路径）')
ok(/\(old \+ "\\n" \+ line\) if old else line/.test(noteFn), 'F4 是追加（old + 换行 + 新行），不是覆盖')
ok(/_TRANSFER_NOTE_MAX/.test(noteFn), 'F5 有长度上限（否则反复追加会把详情页撑爆）')
ok(/return \{"error"/.test(noteFn), 'F6 失败返回 error 键（批量端点据此逐单回报）')

console.log('\n── G. 后端+前端：批量端点接线 ──')
ok(/"note": "追加备注"/.test(psi), 'G1 批量白名单登记 note op')
ok(/if op == "note":\s*\n\s*rr = db\.transfer_order_append_note/.test(psi),
   'G2 note 走 append_note，不误走 complete（误走会真移库存）')
ok(/if not _note_text:\s*\n\s*raise HTTPException\(400/.test(psi), 'G3 备注为空在循环前挡掉（不逐单报同一错）')
ok(/batchTransfers\(op, ids, extra\)/.test(listVue), 'G4 前端把 extra 透传给批量端点')
ok(/batchTransfers: \(op, ids, extra = \{\}\)/.test(apiJs), 'G5 API 层已支持第三参 extra')

console.log('\n── H. 前端：勾选浮条 ──')
ok(/v-if="selectionCount > 0" class="isl-selbar"/.test(shellVue)
   && /:selection-count="selected\.length"/.test(listVue), 'H1 有勾选才显示浮条（壳渲染 + 本页传数）')
ok(/已选择 <b>\{\{ selectionCount \}\}<\/b> 条记录/.test(shellVue), 'H2 浮条报出已选条数')
ok(/@selection-action="k => pickBatch\(actOf\(k\)\)"/.test(listVue)
   && /\$emit\('selection-action', a\.key\)/.test(shellVue),
   'H3 浮条动作都经 pickBatch（壳只发事件，不复制执行逻辑）')
ok(/function actOf\s*\(op\)/.test(listVue), 'H4 按 op 取动作定义（文案与菜单同源）')
ok(/function clearSel\s*\(\)/.test(listVue), 'H5 有显式「取消选择」出口')
ok(/a\.needText/.test(listVue), 'H6 需要入参的动作先弹输入框')

console.log('\n── I. 前端：建单快捷键与提交审核 ──')
ok(/async function saveAndSubmit\s*\(/.test(formVue), 'I1 saveAndSubmit 存在')
ok(/approvalApi\.submit\('transfer', draft\.value\.id\)/.test(formVue),
   'I2 提交审核走既有审批端点（不新写一套）')
ok(/submitted\.value = true/.test(formVue), 'I3 提交成功置 submitted')
ok(/const submitted = ref\(false\)/.test(formVue), 'I4 submitted 与 done 是两个状态（已过账 ≠ 已交审）')
ok(/if \(busy\.value \|\| done\.value \|\| submitted\.value \|\| draft\.value\) return/.test(formVue),
   'I5 快捷键三道闸门：busy / 终态 / 已有草稿（防重复建单）')
ok(/k === 's'/.test(formVue) && /e\.key === 'Enter'/.test(formVue), 'I6 Ctrl+S 与 Ctrl+Enter 都接了')
ok(/addEventListener\('keydown', onHotkey\)/.test(formVue) && /removeEventListener\('keydown', onHotkey\)/.test(formVue),
   'I7 挂载/卸载成对（否则路由切换后仍监听，会凭空触发保存）')
ok(/class="isn-kbd-hint"/.test(formVue), 'I8 底栏有快捷键提示（与采购建单页同款）')
ok(/await saveDraft\(true\)/.test(formVue), 'I9 组合动作走 silent（不弹两条互相矛盾的 toast）')
ok(!/query: \{ type: 'transfer', kind: 'order' \}/.test(formVue), 'I10 back() 不再硬拼过时 query')
ok(/const q = cfg\.value\.listQuery/.test(formVue), 'I11 back() 按配置决定是否带 query')

console.log('\n────────────────────────────────────────')
console.log(`通过 ${pass} / 失败 ${fail}`)
if (fail) { console.log('🔴 有断言失败'); process.exit(1) }
console.log('✅ 全部通过')
