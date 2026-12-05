/* ㊿·n　单据中心：只读混合流水 + 服务端净额（v993 / P1-D1）
   ────────────────────────────────────────────────────────────────────────
   对标舟谱「综合管理 › 单据中心」：全类型单据混排、退货记负数、合计是净额。

   本契约钉住六件事：
     ① 后端用 CTE UNION 五类单据，**不建表、不写库**（get_db 的 finally 是 rollback）；
     ② 退货金额取负、调拨无金额列返回 null（不编数）；
     ③ 列表 / 计数 / 净额共用同一条 WHERE（否则总计与筛选对不上）；
     ④ 前端 tfoot 只读 summary.net_amount，绝不对当前页 rows 求和（v992 铁律）；
     ⑤ 页面**只读**：无创建、无批量，符合舟谱单据中心定位；
     ⑥ 新路由落在 /inventory 下继承权限，/api/psi 前缀已登记 ⇒ 不新增权限映射键。

   🔴 剥注释按语言分开：对 .py 套块注释正则会从 `/api/funds/*` 这类字符串
      一路吃 36 万字符，造成「函数不存在」的假红（v992 实测踩过）。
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

const docPy = stripPy(read(path.join(BE, 'db/queries/documents.py')))
const psi = stripPy(read(path.join(BE, 'routers/psi.py')))
const server = stripPy(read(path.join(BE, 'server.py')))
const docVue = stripJs(read(path.join(ROOT, 'src/pages/inventory/InvDocuments.vue')))
/* v1020（A-3）：金额格式化上提到 `constants/psiLabels.js::fmtAmount`（全站唯一实现），
   本页只剩调用 ⇒ C5/C6 的断言对象改为「共享实现 + 本页确实用它」，否则契约会因为
   "代码搬了家"而假红（这正是 R-8「探针全绿但覆盖面被高估」的反面：红也要红在真问题上）。 */
const labelsJs = stripJs(read(path.join(ROOT, 'src/constants/psiLabels.js')))
const apiJs = stripJs(read(path.join(ROOT, 'src/api/psi.js')))
const router = stripJs(read(path.join(ROOT, 'src/router/index.js')))
const shell = stripJs(read(path.join(ROOT, 'src/components/Shell.vue')))

console.log('\n── A. 后端：CTE UNION，同一 WHERE 驱动三处 ──')
ok(/WITH unified AS \(/.test(docPy), 'A1 CTE `unified` 统一视图存在')
for (const [k, t] of [
  ['A2', 'sale_orders'], ['A3', 'return_orders'], ['A4', 'purchase_orders'],
  ['A5', 'purchase_returns'], ['A6', 'transfer_orders'],
]) ok(docPy.includes(t), `${k} UNION 含 ${t}`)
ok((docPy.match(/UNION ALL/g) || []).length >= 4, 'A7 五类单据至少四处 UNION ALL')
ok(/-COALESCE\(pr\.total_amount/.test(docPy) && /-COALESCE\(ro\.total_amount/.test(docPy),
   'A8 两类退货金额均取负（净额口径）')
ok(/NULL\s*,\s*tr\.status/.test(docPy), 'A9 调拨无金额列 ⇒ 返回 null，不编钱数')
ok(/date\(u\.doc_date\) >= \?/.test(docPy) && /date\(u\.doc_date\) <= \?/.test(docPy),
   'A10 时间筛选走 date(col)（按天边界不漏单）')
ok(/wsql = \(/.test(docPy), 'A11 单一 WHERE 构造 wsql')
ok((docPy.match(/\+ wsql/g) || []).length >= 2, 'A12 列表与聚合**共用同一条 WHERE**（同一口径）')
ok(/COALESCE\(SUM\(u\.amount\), 0\)/.test(docPy), 'A13 净额用 SUM 且 null 不炸')
ok(/net_amount/.test(docPy) && /"count": total/.test(docPy), 'A14 summary 含净额与全量单数')
ok(/u\.party_kind = 'customer'/.test(docPy) && /u\.party_kind = 'supplier'/.test(docPy),
   'A15 客户/供应商筛选按 party_kind 隔离（不会把供应商当客户）')
ok(!/\b(INSERT INTO|UPDATE\s+\w|DELETE FROM|CREATE TABLE|ALTER TABLE)\b/.test(docPy),
   'A16 纯只读：无 DDL / 写操作（get_db 会 rollback）')
ok(!/doc_id\s+AS\s+id/.test(docPy), 'A17 不伪造全局 id（跨表 id 不唯一，前端用 type+id）')

console.log('\n── B. 后端端点：参数显式声明、原样委派 ──')
ok(/@router\.get\("\/documents"\)/.test(psi), 'B1 GET /api/psi/documents 端点存在')
ok(/def psi_list_documents\(/.test(psi), 'B2 handler 存在')
const fn = psi.slice(psi.indexOf('def psi_list_documents('), psi.indexOf('def psi_list_documents(') + 2400)
for (const [k, p] of [
  ['B3', 'doc_type'], ['B4', 'date_from'], ['B5', 'date_to'],
  ['B6', 'customer_id'], ['B7', 'supplier_id'], ['B8', 'limit'], ['B9', 'offset'],
]) ok(new RegExp('\\b' + p + '\\s*:').test(fn), `${k} query 参数 \`${p}\` 显式声明（FastAPI 静默忽略未声明参数）`)
ok(/_db_document_center_list\(/.test(fn), 'B10 原样委派 db 层，不在 router 重算')
ok(/\["success"\]\s*=\s*True/.test(fn), 'B11 返回 success 标志')
ok(/["']\/api\/psi["']\s*:\s*["']inventory["']/.test(server),
   'B12 /api/psi 前缀已登记 inventory（新端点自动继承，无需新增键）')

console.log('\n── C. 前端：合计读服务端、只读页面 ──')
ok(/summary\.value = d\.summary \|\| \{\}/.test(docVue), 'C1 加载后写入 d.summary')
ok(/net_amount/.test(docVue) && /footNet/.test(docVue), 'C2 tfoot 经 footNet 读 net_amount')
ok(!/pageTotals/.test(docVue) && !/本页合计/.test(docVue), 'C3 旧「本页合计」求和彻底不存在')
ok(!/rows\.value\.reduce/.test(docVue) && !/rows\.value\.map\([\s\S]{0,60}?amount[\s\S]{0,60}?\+/.test(docVue),
   'C4 前端不对当前页 rows 求金额合计')
ok(/n === null \|\| n === undefined/.test(labelsJs) && /return '—'/.test(labelsJs)
   && /fmtAmount/.test(docVue),
   'C5 空金额（调拨）显示破折号，不显示 0 元（共享 fmtAmount + 本页调用）')
ok(/v < 0 \? '-¥' : '¥'/.test(labelsJs) && /fmtAmount\(r\.amount\)/.test(docVue),
   'C6 退货负数显示 -¥，前端不二次取负（共享实现 + 本页调用）')
ok(/STATUS_MAP/.test(docVue) && /textOf\(map, r\.status\)/.test(docVue),
   'C7 状态按 doc_type 选对应词表（各表枚举不同）')
ok(/关键词|近 7 天|last-7|last7/.test(docVue) === false,
   'C8 不放「近 7 天」默认档（生产单据止于 2026-10-28，默认近 7 天必空）')
ok(!/新建|新建单据|批量操作|批量审核/.test(docVue), 'C9 只读页面：无创建 / 无批量入口')
ok(/导出本页/.test(docVue), 'C10 导出按钮明示「本页」，不谎称全量')

console.log('\n── D. 接线：API / 路由 / 侧栏 ──')
ok(/listDocuments:\s*\(p = \{\}\)/.test(apiJs), 'D1 psiApi.listDocuments 存在')
ok(/\/api\/psi\/documents\$\{qs\(p\)\}/.test(apiJs), 'D2 API 用 qs 拼参（中文/特殊字符安全）')
ok(/path: 'documents'/.test(router) && /InvDocuments/.test(router), 'D3 /inventory/documents 路由已登记')
ok(/path: '\/inventory\/documents', name: '单据中心'/.test(shell), 'D4 侧栏「综合」列有单据中心入口')

console.log(`\nRESULT: ${fail === 0 ? 'PASSED' : 'FAILED'} (${pass} passed, ${fail} failed)`)
process.exit(fail === 0 ? 0 : 1)
