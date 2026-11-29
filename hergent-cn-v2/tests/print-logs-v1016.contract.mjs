/* 打印记录 M3 契约（v1016，2026-11-29）
   ────────────────────────────────────────────────────────────────────────
   钉住「改了不报错、下次一定出事」的事：

   A. 后端日志数据层：list/summary 共用同一 WHERE（_where_clause）；
      时间筛用 date(printed_at)；request_id 幂等；服务端分页。
   B. 后端 GET /logs 返回 items + total + summary；doc_type 真实枚举来自
      _load_record_data（purchase_order / sale_order），不臆造。
   C. 前端 PrintLogList.vue：
      · 默认不限日期（不放近7天快捷档）—— 打印日志是新表，避免打开即空；
      · 筛选参数原样透传 printApi.logs（含 page/page_size）；
      · 汇总读服务端 summary，不前端手算当前页；
      · doc_type 下拉只有真实两值；分页用共享件 PsiPager；空态/错误态齐备。
   D. Print.vue 挂 PrintLogList，移除 M3 空态。
   E. printApi.logs 走已映射 /api/print/logs。

   🔴 静态判据剥注释；必须注册进 tests/run-all.mjs。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FE = ROOT
const BE = path.resolve(ROOT, '../../hergent-erp/server')
const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')
const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/^\s*\/\/.*$/gm, '')

let pass = 0, fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) } else { fail++; console.log('  ❌ ' + msg) }
}

console.log('打印记录 M3 契约（v1016）\n')

const pdb = strip(read(path.join(BE, 'print_db.py')))
const rt = strip(read(path.join(BE, 'routers/print_templates.py')))
const list = strip(read(path.join(FE, 'src/components/PrintLogList.vue')))
const printvue = strip(read(path.join(FE, 'src/pages/Print.vue')))
const api = strip(read(path.join(FE, 'src/api/print.js')))

// ── A 后端日志数据层 ─────────────────────────────────────────
ok(/def _where_clause\(/.test(pdb), 'A1 后端有统一 WHERE 构造 _where_clause')
ok(/date\(printed_at\)\s*>=\s*\?/.test(pdb) && /date\(printed_at\)\s*<=\s*\?/.test(pdb),
  'A2 日期筛选走 date(printed_at)，非裸字符串比较')
const whereCalls = (pdb.match(/_where_clause\(date_from/g) || []).length
ok(whereCalls >= 2, 'A3 log_list 与 log_summary 都调用同一 _where_clause（同批数据）')
ok(/uq_print_logs_req|request_id=\?/.test(pdb) && /duplicate|fetchone\(\)/.test(pdb),
  'A4 request_id 幂等（重复点击只记一条）')
ok(/def log_list\([^)]*page[^)]*page_size/.test(pdb) && /LIMIT \? OFFSET \?/.test(pdb),
  'A5 log_list 服务端分页 LIMIT/OFFSET')
ok(/get_db_tx\(\)/.test(pdb) && /finally/.test(pdb), 'A6 写走事务、读连接 finally 回滚')

// ── B 后端日志端点 ───────────────────────────────────────────
ok(/@router\.get\("\/logs"\)/.test(rt), 'B1 GET /logs 端点存在')
ok(/data\["summary"\]\s*=\s*print_db\.log_summary/.test(rt), 'B2 端点把 summary 一并返回（与 list 同参）')
ok(/print_logs_list\([\s\S]*?page_size:\s*int\s*=\s*50/.test(rt), 'B3 端点接收 page/page_size 参数')
// v1017 扩到 5 类（销售单/采购单/销售退货/采购退货/调拨），四类同族走 cfg 表分派。
// 断言改认「5 类都在渲染引擎里」，比原来的字面量 == 更贴近事实。
ok(/doc_type\s*==\s*"sale_order"/.test(rt)
  && /"purchase_order"\s*,\s*"purchase_return"\s*,\s*"sale_return"\s*,\s*"transfer"/.test(rt),
  'B4 后端渲染引擎 doc_type 真实枚举 = 销售单/采购单/销售退货/采购退货/调拨')

// ── C 前端记录页 ─────────────────────────────────────────────
ok(fs.existsSync(path.join(FE, 'src/components/PrintLogList.vue')), 'C0 记录页组件文件存在')
ok(/date_from:\s*''/.test(list) && /date_to:\s*''/.test(list), 'C1 默认不限日期（起止为空）')
ok(!/QuickRangeChips/.test(list) && !/近7天/.test(list), 'C2 不放近7天快捷档（避免打开即空误判）')
ok(/printApi\.logs\(params\)/.test(list), 'C3 筛选参数透传 printApi.logs')
ok(/page:\s*page\.value,\s*page_size:\s*limit\.value/.test(list), 'C4 分页参数 page/page_size 一起透传')
ok(/summary\.value\s*=\s*d\.summary/.test(list), 'C5 汇总读服务端 summary，不前端手算')
ok(!/reduce\(/.test(list) && !/\.slice\(0,\s*\d+\)\.reduce/.test(list), 'C6 无前端本地手算汇总')
const dtBlock = list.match(/const DOC_TYPES\s*=\s*\[([\s\S]*?)\]/)?.[1] || ''
// v1018：与后端渲染引擎的 5 类对齐（P1-3）。原来只给 2 类，退货/调拨的打印记录筛不出来。
const DT_REAL = ['', 'sale_order', 'purchase_order', 'sale_return', 'purchase_return', 'transfer']
ok(DT_REAL.slice(1).every(v => new RegExp(`'${v}'`).test(dtBlock)),
  'C7 doc_type 下拉给 5 类真实单据')
const dtValues = [...dtBlock.matchAll(/value:\s*'([^']*)'/g)].map(m => m[1])
ok(dtValues.length === DT_REAL.length && dtValues.every(v => DT_REAL.includes(v)),
  'C8 doc_type 下拉 = 全部 + 5 类，无臆造枚举')
const TYPE_MAP = list.match(/const TYPE_TEXT\s*=\s*\{([\s\S]*?)\}/)?.[1] || ''
ok(DT_REAL.slice(1).every(v => new RegExp(`${v}:`).test(TYPE_MAP)),
  'C8b 类型中文名映射覆盖 5 类（否则列里显示英文 key）')
ok(/<PsiPager/.test(list) && /@go="goPage"/.test(list) && /@size="onSize"/.test(list),
  'C9 分页用共享件 PsiPager 且接线 go/size')
ok(/<EmptyState/.test(list) && /hasFilter\s*\?/.test(list), 'C10 有筛选/无筛选空态文案区分')
ok(/class="state-error"/.test(list) && /重试/.test(list), 'C11 错误态带重试')
ok(/<Skeleton/.test(list), 'C12 加载骨架屏')
ok(/date\(/.test(list) === false || /type="date"/.test(list), 'C13 日期用原生 date 输入')
ok(/count/.test(list) && /copies/.test(list) && /份/.test(list) && /次/.test(list),
  'C14 汇总四项（次数/成功/失败/份数）带中文单位')

// ── D Print.vue 接线 ─────────────────────────────────────────
ok(/import PrintLogList/.test(printvue), 'D1 Print.vue 引入 PrintLogList')
ok(/<PrintLogList\s+v-else-if="tab === 'logs'"\s*\/>/.test(printvue), 'D2 logs 页签挂 PrintLogList')
ok(!/记录页正在接入/.test(printvue) && !/按批次开放/.test(printvue), 'D3 移除 M3 诚实空态文案')

// ── E API 封装 ───────────────────────────────────────────────
ok(/logs:\s*\(params\)\s*=>\s*api\(`\/api\/print\/logs/.test(api), 'E1 printApi.logs 走 /api/print/logs')
ok(/addLog:/.test(api), 'E2 printApi.addLog 存在（打印动作写日志）')

console.log(`\n打印记录 M3：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
