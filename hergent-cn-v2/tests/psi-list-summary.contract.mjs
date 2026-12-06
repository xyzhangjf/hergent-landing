/* ㊿·d　进销存三列表「底部合计」必须来自服务端（v992 / P0-1）
   ────────────────────────────────────────────────────────────────────────
   修的是什么：采购 / 销售 / 调拨三个列表页里，**采购页的合计走服务端 summary**
   （对全部匹配行求和），而**销售页与调拨页是前端对当前页那 10~50 行求和**，
   标题还写着「本页合计」。

   为什么这是缺陷而不是"设计如此"：三个页面并排放在同一个侧栏分组里、合计行长得
   一模一样、都叫「总计/本页合计」，老板拿它对账时**分不出哪个数是全量**。10 条/页
   时销售合计只等于首屏那 10 张单的金额，差几十倍且零提示 —— 这是本板块唯一
   「现有功能在骗人」的地方，其余都只是功能缺失。

   本契约钉住四件事：
     ① 前端三页的合计格都要读 `summary`，不许再出现客户端对 `rows` 求和；
     ② 半成品必须被拦：`本页合计` 这个标签、`pageTotals` 这个计算属性都不许回来；
     ③ 后端三处端点都要返回 `summary` 键（含退单视图），且复用各自既有 WHERE 构造；
     ④ 销售员行级隔离要透传到合计（`operator_id` 不传 ⇒ 合计比他自己的单量还大）。

   🔴 静态判据一律**剥注释**（块注释 / 行注释 / HTML 注释三种都要剥）：
      本轮源码注释里逐字写着「原先标『本页合计』」这类说明，不剥会自撞假红。
   🔴 必须显式注册进 tests/run-all.mjs（runner 不自动扫描 *.contract.mjs）。
*/

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BE = path.resolve(ROOT, '..', '.workbuddy', 'remote-erp')

const read = (p) => fs.readFileSync(p, 'utf8')
const readIf = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')

/* 剥注释 —— **按语言分开，不能一套正则走天下**。
   🔴 Vue / JS：块注释 `/* *\/`、HTML 注释、行首 `//`。
   🔴 Python：只剥行首 `#`。**绝不能对 .py 套块注释正则** —— 后端源码里有
      `/api/funds/*` 这类通配路径（字符串里的 `/*`），块注释正则会从那里一路吃到
      下一个 `*\/`，把中间的 36 万字符（含本契约要检查的三个函数）整段"剥"掉，
      断言于是报「函数不存在」的**假红**。这条是实测踩到的，不是理论风险。 */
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

const salePath = path.join(ROOT, 'src/pages/inventory/InvSaleList.vue')
const transPath = path.join(ROOT, 'src/pages/inventory/InvTransferList.vue')
const purchPath = path.join(ROOT, 'src/pages/inventory/InvPurchaseList.vue')

const saleRaw = read(salePath)
const transRaw = read(transPath)
const sale = stripJs(saleRaw)
const trans = stripJs(transRaw)
const purch = stripJs(read(purchPath))

console.log('\n── A. 销售列表：合计来自服务端 ──')

ok(/const summary = ref\(\{\}\)/.test(sale), 'A1 有 `summary` 响应式容器')
ok(/summary\.value = d\.summary \|\| \{\}/.test(sale), 'A2 加载后写入 `d.summary`（两个视图分支）')
ok((sale.match(/summary\.value = d\.summary/g) || []).length >= 2,
   'A3 订单视图与退单视图**都**写 summary（两处）')
ok(/footAmount/.test(sale), 'A4 合计格经 `footAmount` 计算属性取值')
ok(/order_amount/.test(sale) && /return_amount/.test(sale),
   'A5 键名按视图分叉：order_amount / return_amount 各在其位')

/* 🔴 反例判据：`pageTotals` 是「对当前页 rows 求和」的旧实现。它会**静默跑通**
   （求和永远有结果、界面永远有数字），所以只能靠断言在源码层面拦住。 */
ok(!/pageTotals/.test(sale), 'A6 旧客户端求和 `pageTotals` 已彻底移除（不是留着不用）')
ok(!/本页合计/.test(sale), 'A7 标签不再出现「本页合计」')

console.log('\n── B. 调拨列表：合计来自服务端 ──')

ok(/const summary = ref\(\{\}\)/.test(trans), 'B1 有 `summary` 响应式容器')
ok(/summary\.value = d\.summary \|\| \{\}/.test(trans), 'B2 加载后写入 `d.summary`')
ok(/footQty/.test(trans), 'B3 数量合计经 `footQty` 取值')
ok(!/pageTotals/.test(trans), 'B4 旧客户端求和 `pageTotals` 已彻底移除')
ok(!/本页合计/.test(trans), 'B5 标签不再出现「本页合计」')

console.log('\n── C. 采购列表：不许回退 ──')

ok(/summary\.value = d\.summary/.test(purch), 'C1 采购页仍读服务端 summary')
ok(/summary\.return_amount/.test(purch) && /summary\.order_amount/.test(purch),
   'C2 采购退货视图读 return_amount、订单视图读 order_amount（两套键不混用）')

console.log('\n── D. 后端：三处端点都要返回 summary ──')

const salesQ = readIf(path.join(BE, 'db/queries/sales.py'))
const erpDb = readIf(path.join(BE, 'erp_db.py'))
const psi = readIf(path.join(BE, 'routers/psi.py'))
const hasBE = !!salesQ && !!erpDb && !!psi
if (!hasBE) console.log('  ⏭ SKIP 后端工作区不在本机（.workbuddy/remote-erp 缺失）')

if (hasBE) {
  const sq = stripPy(salesQ)
  const ed = stripPy(erpDb)
  const ps = stripPy(psi)

  ok(/['"]summary['"]\s*:\s*summary/.test(sq), 'D1 `sale_order_list` 返回键里有 summary')
  ok(/def sale_return_summary\(/.test(ed), 'D2 新增 `sale_return_summary`（退单视图合计）')
  ok(/def transfer_order_summary\(/.test(ed), 'D3 新增 `transfer_order_summary`（调拨合计）')
  ok(/"summary": summary/.test(ps), 'D4 psi.py 的退货端点返回 summary')
  ok((ps.match(/"summary": summary/g) || []).length >= 2, 'D5 psi.py 两处以上端点返回 summary')

  /* 🔴 合计必须复用列表那条 WHERE，不能自己另写一套筛选 —— 另写一套的典型后果是
     「列表筛了 3 张单、合计还是全量」，界面看不出异常、只在对账时炸。 */
  ok(/w, p = _sale_return_where\(/.test(ed) && /_sale_return_where[\s\S]{0,600}?SELECT COUNT\(\*\) n,[\s\S]{0,200}?SUM\(/.test(ed),
     'D6 `sale_return_summary` 复用 `_sale_return_where`')
  /* ⚠️ v997 更新：调拨合计口径从 `SUM(to_.quantity)` 改成**按大/中/小分档**求和
     （`SUM(COALESCE(tq.qty_large,0))`）—— 生产实证 `transfer_orders.quantity` 全为 0，
     旧口径的合计行永远是 0。本断言钉住的两件事不变：
       ① 复用 `_transfer_order_where`（不能自己另写一套筛选）；
       ② 合计真在求和（不是摆一个常量）。
     ⚠️ 只做**正向**断言：`transfer_order_summary` 的 docstring 里写着历史口径
        「SUM(to_.quantity)」，否定断言会被自己的说明文字命中（假红）。 */
  ok(/_transfer_order_where[\s\S]{0,600}?SELECT COUNT\(\*\) AS n,[\s\S]{0,300}?SUM\(COALESCE\(tq\.qty_large/.test(ed),
     'D7 `transfer_order_summary` 复用 `_transfer_order_where` + 分档求和')

  /* 🔴 销售员行级隔离（v526）：合计也必须带 operator_id，否则合计行比列表大
     ⇒ 等于把他的调拨量报给了全公司。 */
  ok(/db\.transfer_order_summary\([\s\S]{0,300}?operator_id=operator_id/.test(ps),
     'D8 调拨合计透传 `operator_id`（销售员隔离不破）')

  /* 销售侧 summary 在 db 层算，psi 只是委派 ⇒ 必须确认那个委派函数**原样透传**，
     不能在 router 层重新拼一个只含 orders/total 的 dict（那样 summary 会静默丢掉）。 */
  ok(/return\s+_legacy_list_sale\(/.test(ps), 'D9 `/sale-orders` 仍原样委派（summary 随 db 层透传）')
}

console.log('\n── E. 库存查询：表头合计与表尾同源（v1010 / P1-2）──')

/* 由来：v992 修采购/销售/调拨三页时**漏了库存查询页** —— 那一页直到 v1010 仍在
   `pageTotals` 里对当前页 50 行求和，标签写「本页合计」。库存 262 行时分 6 页，
   用户看到的是 1/6 的数字，界面长得和「全量合计」一模一样。
   本组同时钉两件事：① 库存页改读服务端 summary；② 新增的**表头小字**必须和表尾
   取同一个值（各算一次就会出现「表头 6 万 / 表尾 1 万」的自相矛盾）。 */
const stock = stripJs(read(path.join(ROOT, 'src/pages/inventory/InvStock.vue')))

ok(/const summary = ref\(/.test(stock), 'E1 库存页有 `summary` 响应式容器')
ok(/summary\.value = d\.summary \|\| null/.test(stock), 'E2 加载后写入 `d.summary`')
ok(!/pageTotals/.test(stock), 'E3 旧客户端求和 `pageTotals` 已彻底移除（不是留着不用）')
ok(!/本页合计/.test(stock), 'E4 标签不再出现「本页合计」')
/* v1022（A-2）：数量列的表头小字改走 `tierSumText`，**不再**以 `fmtQty(summary.qty)` 开头。
   🔴 原断言后面挂着 `|| /class="th-sum"/` 的兜底 —— 那条只要页面**任何位置**出现过
      `.th-sum` 就绿（连 CSS 注释里提一句都算），等于把「小字被删光但残留一处字符串」
      也判通过，是**假绿**。现在直接数「表头里的 `<em class="th-sum">` 有几处」（A-2 后应为 4）。 */
const thSumCount = (stock.match(/<em[^>]*class="th-sum"/g) || []).length
ok(thSumCount >= 4, 'E5 表头有 4 处合计小字（数量 / 已预留 / 可用 / 金额）')
/* v1022（A-2）：表尾**数量格**从「直接显示 summary.qty」改成「显示三档文案」
   （`tierSumText(summary.tiers, summary.qty)`）。形态变了，但本条要钉的**同源要求
   不变**：三格必须都读服务端 `summary`，不是各自对当前页求和 ⇒ 允许两种取值形态。 */
const ftCells = (stock.match(/summary \? (?:fmtQty\(summary\.|tierSumText\(summary\.)/g) || []).length
ok(ftCells >= 3,
   'E6 表尾数量/预留/可用三格都读 `summary`（不是各自求和）')
/* 🔴 三档必须由后端算：数量格的第一个参数只准是 `summary.tiers`。
   若有人图省事在读数据时自己按批次行拆档，这里会红（拆档口径必须与后端
   「先按商品-仓合并再拆」一致，前端拆会把散数虚高）。 */
ok(/summary \? tierSumText\(summary\.tiers, summary\.qty\)/.test(stock),
   'E6b 表尾数量格的三档文案取后端 `summary.tiers`（不在前端拆档）')
/* 🔴 A-2 的核心承诺是「表头小字与表尾合计是**同一个表达式**」——
   各写一份就会出现「表头 653 整34 中249 散 / 表尾 653 整16 散」这种自相矛盾，
   且两边谁错都看不出来。这里数**调用次数必须是 2**（表头一处 + 表尾一处）。 */
const tierCalls = (stock.match(/tierSumText\(summary\.tiers, summary\.qty\)/g) || []).length
ok(tierCalls === 2, 'E6c 表头与表尾调同一个函数（两处）')
/* 🔴 表头那处必须真的是三档文案，而不是又退回 `fmtQty(summary.qty)`（总量单值）。
   断言「`.th-sum` 的内容以 `tierSumText(` 开头」—— 只看有没有 `.th-sum` 抓不到这种回退。 */
ok(/<em[^>]*class="th-sum"[^>]*>\{\{\s*tierSumText\(/.test(stock),
   'E6d 数量列表头小字确实是三档文案（`tierSumText`）')
/* 🔴 表头与表尾必须是**同一个表达式**：表头出现 `summary.qty`、表尾出现 `summary.qty`
   ⇒ 两处必然同值。若有人图省事在表头另写 `rows.reduce(...)`，下面这条会红。 */
ok(/summary\.qty/.test(stock) && !/reduce\(/.test(stock),
   'E7 表头表尾同源：无 `reduce(` 之类的客户端二次求和')

if (hasBE) {
  const ps2 = stripPy(psi)
  ok(/"summary": summary/.test(ps2), 'E8 `/stock` 端点返回 summary')
  /* 合计必须复用列表那套 `where` / `params`（变量 `_w` = `' AND '.join(where)`），
     另写一套筛选的后果是「列表筛出 20 行、合计还是全量」，界面看不出、对账时才炸。 */
  ok(/_w = ' AND '\.join\(where\)[\s\S]{0,900}?FROM inventory inv JOIN products p ON p\.id = inv\.product_id[\s\S]{0,200}?WHERE \{_w\}/.test(ps2),
     'E9 库存合计复用列表的同一份 where（不另写筛选）')
  /* 🔴 reserved / available 是「商品-仓」级：同一商品-仓的多个批次行共用一份预留量，
     直接对行 SUM 会按批次数翻倍 ⇒ 必须 `SELECT DISTINCT` 去重后再求和。 */
  ok(/SELECT DISTINCT inv\.product_id AS pid, inv\.warehouse_id AS wid/.test(ps2),
     'E10 预留/可用按「商品-仓」去重后再合计（不按批次数翻倍）')
}

console.log('\n── F. 采购列表表头合计（v1010 / P1-2）──')
ok(/function thSum \(/.test(purch), 'F1 表头合计经 `thSum()` 取值')
ok(/const txt = ftMoney\(v\)/.test(purch),
   'F2 `thSum` 复用表尾同一个 `ftMoney`（同源同值，不另写求和）')
/* 🔴 「订单数量」列刻意不给合计：`order_qty` 是明细跨单位相加，再跨单合计误差放大。
   这条断言防的是「后人图整齐把 qty 塞进 TH_SUM_FIELDS」。 */
ok(!/TH_SUM_FIELDS\s*=\s*\{[^}]*qty/.test(purch),
   'F3 数量列不进表头合计（跨单位相加是假数）')

console.log('\n── G. 状态页签计数（v498 已落地，v1010 补自证）──')

/* 计划 1-1 的验收判据是「4 页页签数字之和 == 无状态筛选的总数」。
   这条能在代码层面自证，靠的是后端两件事同时成立：
     ① `counts['all'] = sum(counts.values())` —— 各档之和恒等于 all；
     ② `counts` 的那次查询**不带 status**，而列表 `total` 带 status
        ⇒ 「无 status 筛选」时两者是同一组 WHERE ⇒ all == total。
   只要这两条都在，页签之和 == 无筛总数 就是恒等式，不依赖某一天的数据。
   ⚠️ 前端另有一条纪律：缺档显示 `0` 而**不是隐藏**——隐藏空档会让用户以为
      系统没这个功能（舟谱同样显示「待审核(0)」）。 */
const sumAll = (readIf(path.join(BE, 'erp_db.py')) +
                readIf(path.join(BE, 'db/queries/sales.py')) +
                readIf(path.join(BE, 'db/queries/purchases.py')))
  .split('\n').filter(l => /counts\['all'\]\s*=\s*sum\(counts\.values\(\)\)/.test(l)).length

ok(/counts\.value = d\.counts/.test(purch), 'G1 采购列表读服务端 counts')
ok((sale.match(/counts\.value = d\.counts/g) || []).length >= 2,
   'G2 销售列表两个视图（订单 / 退货）都读 counts')
ok(/counts\.value = d\.counts/.test(trans), 'G3 调拨列表读服务端 counts')
ok(/counts\.value\[t\.value\] \|\| 0/.test(sale) || /counts\.value\[t\.value\] \|\| 0/.test(purch)
   || /counts\.value\[t\.value\] \|\| 0/.test(trans),
   'G4 缺档按 0 显示（不隐藏空档）')
if (hasBE) {
  ok(sumAll >= 5, `G5 五处 counts 函数都令 all = 各档之和（实测 ${sumAll} 处）`)
  ok(/_purchase_return_where\(db, '',[\s\S]{0,900}?counts\['all'\]/.test(stripPy(erpDb)),
     'G6 counts 查询**不带 status**（否则切页签时各档数字会漂移）')
}

console.log('\n── H. 标签栏身份 · 报表页 CSS 变量（v1010 阶段 1-4 复核连带修复）──')

/* H1–H3：`?dim=` / `?sub=` / `?qty=` 是页面**视图内**状态，不该算标签身份。
   真机实测（2026-11-26）：v1003 让维度进地址栏后，销售汇总表切 5 个维度
   ⇒ 标签栏出现 **5 个一模一样的「销售汇总表」**，标题无法区分，只能逐个关。
   与 `EPHEMERAL` 的区别必须保住：那些是"既不算身份也不存"；
   这三个是"不算身份、**但要存**"—— 点别的标签再点回来，还得是最后看的维度。 */
const tabsJs = stripJs(readIf(path.join(ROOT, 'src/composables/useTabs.js')))
ok(/const VIEW_PARAMS = \[[^\]]*'dim'[^\]]*'sub'[^\]]*'qty'/.test(tabsJs),
   'H1 视图内筛选参数单独成名单（dim / sub / qty，不与 EPHEMERAL 混成一份）')
ok(/export function tabKey[\s\S]{0,400}?VIEW_PARAMS\) delete q\[k\]/.test(tabsJs),
   'H2 `tabKey` 把视图参数剔除出身份（切维度不再新增标签）')
ok(/t\.query = query/.test(tabsJs),
   'H3 已存在的标签跟着更新 query（点回来是最后看的维度，不是第一次的）')

/* H4–H5：v1010 复核时发现 4 个报表页都引用 `--surface` / `--text` / `--text-2`，
   而这三个变量**全仓 0 定义** ⇒ 整条声明失效 ⇒ 维度胶囊未选中底色实际是**透明**
   （真机取色：修前 `rgba(0,0,0,0)`，修后 `rgb(255,255,255)`）。
   这类错名不报错、不白屏、只在特定底色上才露馅 —— 只能靠断言钉住。 */
const REPORT_FILES = ['PurchaseSummary.vue', 'SalesDimSummary.vue', 'PurchaseDetail.vue', 'SalesDetail.vue']
const reportSrc = REPORT_FILES.map((f) => read(path.join(ROOT, 'src/pages/reports', f)))
ok(!reportSrc.some((s) => /var\(--(surface|text|text-2)\)/.test(s)),
   'H4 报表页不再引用未定义的 --surface / --text / --text-2')

/* 通用版：页里 `var(--x)` 的 x 必须真有定义。比钉死三个名字更防下一次同类错名
   （本轮就是因为「照抄隔壁页的样式」把错名一起复制到了 4 个文件）。 */
const cssDefs = new Set()
for (const f of fs.readdirSync(path.join(ROOT, 'src/styles'))) {
  if (!f.endsWith('.css')) continue
  for (const m of read(path.join(ROOT, 'src/styles', f)).matchAll(/(--[a-z0-9-]+)\s*:/g)) cssDefs.add(m[1])
}
const missingVars = []
REPORT_FILES.forEach((f, i) => {
  for (const m of reportSrc[i].matchAll(/var\((--[a-z0-9-]+)/g)) {
    if (!cssDefs.has(m[1])) missingVars.push(f + ':' + m[1])
  }
})
ok(missingVars.length === 0,
   'H5 报表页引用的 CSS 变量都有定义（缺：' + (missingVars.join(', ') || '无') + '）')

console.log(`\nRESULT: ${fail === 0 ? 'PASSED' : 'FAILED'} (${pass} passed, ${fail} failed)`)
process.exit(fail === 0 ? 0 : 1)
