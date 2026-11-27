/* v999 五项改动源码契约：批量标记 / 待审核水印 / 复制单据 / 综合订单 / 账龄标注
   ────────────────────────────────────────────────────────────────────────
   钉住的不可回退点：
     A. transfer_orders.mark 的 DDL 主库 + 租户库**成对**存在（少一处 = 偏科 500）；
     B. 标记走白名单 + get_db_tx + 逐条 UPDATE，且**不碰状态/库存/金额**；
     C. 待审核水印四个详情页都挂（销售私有 + 另外三个用公共 .psi-stamp）；
     D. 复制单据只读业务字段、不带身份/状态/幂等键，且退单不响应；
     E. 综合订单只读派生、聚合键用 order_date、净额 = 销售 − 退货、合计读服务端；
     F. 账龄标注只加提示文案，绝不修改 due_date / 不重算账龄；
     G. 新侧栏入口已同步到硬编码计数契约。
   ⚠️ 剥 `#` / `//` 行注释后做否定断言 —— 改动说明必然引用旧写法，不剥会自我命中。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BE = path.resolve(ROOT, '..', '.workbuddy', 'remote-erp')
const read = (p) => fs.readFileSync(p, 'utf8')
const stripLineComments = (s) => s.split('\n').map(l => l.replace(/\s*#.*$/, '')).join('\n')
const funcSlice = (src, name) => {
  const s = src.indexOf('def ' + name)
  if (s < 0) return ''
  const e = src.indexOf('\ndef ', s + 5)
  return src.slice(s, e > 0 ? e : undefined)
}
const erpdb = stripLineComments(read(path.join(BE, 'erp_db.py')))
const psi = stripLineComments(read(path.join(BE, 'routers', 'psi.py')))
const composite = stripLineComments(read(path.join(BE, 'db', 'queries', 'composite.py')))
const overdue = stripLineComments(read(path.join(BE, 'overdue_ar.py')))
const today = stripLineComments(read(path.join(BE, 'routers', 'today.py')))
const hermes = stripLineComments(read(path.join(BE, 'hermes_core.py')))
const uiRoot = path.join(ROOT, 'src', 'pages', 'inventory')
const cmpVue = read(path.join(uiRoot, 'InvCompositeOrders.vue'))
const formVue = read(path.join(uiRoot, 'new', 'SaleDocForm.vue'))
const listVue = read(path.join(uiRoot, 'InvSaleList.vue'))
const shellVue = read(path.join(ROOT, 'src', 'components', 'Shell.vue'))
const psiListCss = read(path.join(ROOT, 'src', 'styles', 'psi-list.css'))

let pass = 0
let fail = 0
const ok = (cond, name) => {
  if (cond) { pass++; console.log('  ✅ ' + name) }
  else { fail++; console.log('  ❌ ' + name) }
}

/* ── A. DDL 成对 ────────────────────────────────────────────────── */
console.log('\nA. 标记字段 DDL（主库 + 租户库成对）')
ok(/_safe_migrate\(\s*["']v999_to_mark["']\s*,\s*["']ALTER TABLE transfer_orders ADD COLUMN mark TEXT DEFAULT ['"]{2}/.test(erpdb),
   'A1 主库 _safe_migrate v999_to_mark 加 mark 列')
ok(/\(\s*["']transfer_orders\.mark["']\s*,\s*["']ALTER TABLE transfer_orders ADD COLUMN mark TEXT DEFAULT ['"]{2}/.test(erpdb),
   'A2 租户库回填清单也有 transfer_orders.mark（当次启动生效）')
ok(/_TRANSFER_MARKS\s*=\s*\([^)]*加急[^)]*缺货[^)]*\)/.test(erpdb),
   'A3 后端标记白名单存在（任意文本存储被挡）')

/* ── B. 批量标记语义 ────────────────────────────────────────────── */
console.log('\nB. 批量标记：白名单 + 事务 + 不碰状态')
const markFn = funcSlice(erpdb, 'transfer_order_mark')
ok(/with get_db_tx\(\) as db:/.test(markFn), 'B1 标记写库走 get_db_tx（get_db 会 rollback 静默丢）')
ok(/UPDATE transfer_orders SET mark=\? WHERE id=\?/.test(markFn), 'B2 逐条 UPDATE（不做 UPDATE ... IN）')
ok(!/(status|quantity|note|total_amount)\s*=/.test(markFn), 'B3 只改 mark，不碰状态/数量/备注/金额')
ok(/not in _TRANSFER_MARKS/.test(markFn), 'B4 白名单校验（防任意文本/XSS）')
ok(/for raw in \(ids or \[\]\)/.test(markFn), 'B5 逐条遍历，回报 changed/missing')
ok(/"mark":\s*"加标记"/.test(psi) && /"unmark":\s*"删标记"/.test(psi), 'B6 批量端点登记 mark/unmark 两个 op')
ok(/db\.transfer_order_mark\(\[i\]/.test(psi), 'B7 批量端点分派到 mark（不落 complete 分支搬库存）')

/* ── C. 待审核水印 ──────────────────────────────────────────────── */
console.log('\nC. 待审核水印四页到位')
ok(/\.psi-stamp\s*\{/.test(psiListCss) && /@media print\s*\{\s*\.psi-stamp\s*\{\s*display:\s*none/.test(psiListCss),
   'C1 公共 .psi-stamp 样式在全局入口 chunk（打印时隐藏）')
const td = read(path.join(uiRoot, 'InvTransferDetail.vue'))
const rd = read(path.join(uiRoot, 'InvSaleReturnDetail.vue'))
const pd = read(path.join(uiRoot, 'InvPurchaseDetail.vue'))
const sd = read(path.join(uiRoot, 'InvSaleDetail.vue'))
ok(/o\.status === 'pending_approval'[\s\S]{0,80}psi-stamp/.test(td), 'C2 调拨详情待审核水印')
ok(/isDraft[\s\S]{0,80}psi-stamp/.test(rd), 'C3 退货详情草稿态水印（其待审核 = draft）')
ok(/apprPending[\s\S]{0,80}psi-stamp/.test(pd), 'C4 采购详情待审核水印（复用已有判据）')
ok(/isPendingAudit[\s\S]{0,80}isd-watermark/.test(sd), 'C5 销售详情原有水印未被破坏')

/* ── D. 复制单据 ────────────────────────────────────────────────── */
console.log('\nD. 销售单复制单据')
const copyFn = formVue.slice(formVue.indexOf('async function loadCopy'), formVue.indexOf('/** 按当前 URL'))
ok(/psiApi\.getSale\(id\)/.test(copyFn), 'D1 loadCopy 用销售详情只读端点')
ok(/copyId\.value/.test(copyFn.replace(copyFn, '')) || /const copyId = computed/.test(formVue), 'D2 copyId 是 computed（同实例 ?copy= 切换可重入）')
ok(/if \(cfg\.value\.isReturn\) return 0/.test(formVue), 'D3 退单类型不响应复制（两套 id 空间）')
ok(!/(idemKey\s*=|d\.order\?\.status|o\.status)/.test(copyFn), 'D4 不复制幂等键与状态（新单身份）')
ok(/applyProduct\(r\)/.test(copyFn) && /r\.unit_price/.test(copyFn), 'D5 明细带商品/单位/单价，走定价缓存')
ok(/watch\(\(\) => copyId\.value/.test(formVue), 'D6 监听 copyId 变化重入（防残留上一张单明细）')
ok(/copyLoadError/.test(formVue) && /复制原单失败/.test(formVue), 'D7 复制失败有明确错误态（不给可提交空表单）')
ok(/rowCopy/.test(listVue) && /query:\s*\{\s*copy:/.test(listVue), 'D8 销售列表有复制入口并带 ?copy=')
ok(/OP_W_ORDER = 88/.test(listVue), 'D9 操作列加宽以容纳两枚按钮')

/* ── E. 综合订单 ────────────────────────────────────────────────── */
console.log('\nE. 综合订单（只读派生）')
ok(!/(INSERT|UPDATE|DELETE|CREATE TABLE)/.test(composite), 'E1 纯只读，不建表不写库')
ok(/date\(order_date\)/.test(composite) && /delivery_date/.test(composite), 'E2 聚合键用 order_date，注释说明 delivery_date 全空')
ok(/COALESCE\(s\.sale_amount,0\) - COALESCE\(r\.return_amount,0\)/.test(composite), 'E3 净额 = 销售 − 退货')
ok(/\(\s*COALESCE\(status,''\)\s*\)?\s*<>\s*'cancelled'/.test(composite) || /<> 'cancelled'/.test(composite), 'E4 已取消不进聚合')
ok(/COUNT\(\*\) AS n/.test(composite) && /COALESCE\(SUM\(COALESCE\(s\.sale_amount,0\)\),0\)/.test(composite),
   'E5 summary 对全部筛选结果求和（不是本页）')
ok(/@router\.get\("\/composite-orders"\)/.test(psi) && /composite_order_list/.test(psi), 'E6 只读端点已注册')
ok(/listCompositeOrders/.test(read(path.join(ROOT, 'src', 'api', 'psi.js'))), 'E7 前端 API 封装存在')
ok(/composite-orders/.test(cmpVue) && /footNet/.test(cmpVue), 'E8 页面合计读服务端 summary')
ok(!/rows\.value\.reduce|\.reduce\(/.test(cmpVue), 'E9 前端不按本页 rows 求和')
ok(/path: 'composite-orders'/.test(read(path.join(ROOT, 'src', 'router', 'index.js'))), 'E10 路由已注册')
ok(/\/inventory\/composite-orders/.test(shellVue), 'E11 侧栏「综合」列入口已挂')

/* ── F. 账龄标注只提示不改数 ────────────────────────────────────── */
console.log('\nF. 账龄标注（不改原始数据）')
const dqFn = funcSlice(overdue, 'data_quality_hint')
ok(/_STALE_AR_DAYS\s*=\s*365/.test(overdue), 'F1 异常账龄阈值常量存在（365 天）')
ok(/n > _STALE_AR_DAYS/.test(dqFn) && /疑似导入遗漏/.test(dqFn), 'F2 超阈值返回「疑似导入遗漏」提示')
/* ⚠️ 先剥 docstring：里面写着「不修改 due_date」会被否定断言命中（假红）。 */
const dqBody = dqFn.replace(/"""[\s\S]*?"""/g, '')
ok(!/(due_date|UPDATE|INSERT)/.test(dqBody), 'F3 提示函数不碰 due_date、不写库')
ok(/overdue_ar\.data_quality_hint\(days\)/.test(today) && /body_parts\.append/.test(today), 'F4 今日卡片 body 带提示')
ok(/overdue_ar\.data_quality_hint\(days\)/.test(hermes) && /_dq3/.test(hermes), 'F5 AI 简报卡片 body 带提示')

/* ── G. 侧栏硬编码计数 ─────────────────────────────────────────── */
console.log('\nG. 侧栏契约同步')
const sidebarContract = read(path.join(ROOT, 'tests', 'sidebar-pop-dot-identity.contract.mjs'))
/* v1003（2026-11-26）：数据报表 › 业财报表 新增「销售汇总表」独立入口 ⇒ 182 → 183。
   本断言守的是「侧栏契约里的硬编码数必须跟着真实入口数走」。改动入口的人必须同步这里，
   否则 v999 会红 —— 这正是它存在的意义（防止有人加了入口却没维护基线）。 */
ok(/all\.length === 183/.test(sidebarContract), 'G1 侧栏入口硬编码数已同步 182→183')

console.log('\n══ RESULT: %d 通过 / %d 失败 ══', pass, fail)
process.exit(fail ? 1 : 0)
