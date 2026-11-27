/* 销售汇总表：笔单价 + 片区/渠道对照基准（v1005）
   ─────────────────────────────────────────────────────────────
   背景：舟谱「客户销售分析」有 13 列，后 4 列是**对照基准**（片区成单率 / 片区笔单价 /
   渠道成单率 / 渠道笔单价）—— 拿客户自己的数去比他所在片区、渠道的平均值。这是这张表
   最有价值的结构，我方此前完全没有。

   本轮只做**笔单价对照**，成单率不做（理由在下面 C4）。开工前用生产库把口径钉死：

     ① 片区 7 档 + 未分配 38 家（有交易客户 426 家）；渠道 19 档，但碎片化严重
        —— 零售 1 家、母婴 1 家、水果店 2 家。「该档均值」在 1~2 家时**等于客户自己**，
        摆出来等于告诉他「你和自己一样」，是误导 ⇒ 必须 `客户数 >= 3` 才给基准。
     ② 未分配片区 38 家客户、¥925,357.68（占 10.5%）。把互不相干的客户搅成一锅，
        均值没有业务含义 ⇒ 不给基准，显示「—」。
     ③ 加权口径：片区笔单价 = 该档净额合计 ÷ 该档单数合计。
        🔴 这个值**恰好等于把维度切到「片区」时那一行的笔单价** ⇒ 两处可互相验算。
        真库实测 7 档全部逐位一致（仅「未分配片区」按设计为 None）。
     ④ 有 3 个客户净额为负（退货多于销售），笔单价为负。这是真实业务，**如实显示**、
        脚注说明，不抹成 0 也不藏。
     ⑤ 归属必须按 `customer_id` 关联，不能按客户名 —— 好友多个「张记超市」会串行。

   A. 笔单价：全维度通用、后端算、净额÷单数、单数 0 给 None；
   B. 对照基准：同批数据（复用同一个 base + params）、按 customer_id 归属、三条不给规则；
   C. 子行不给对照（客户×商品的笔单价去比片区整体是错位比较）；
   D. 前端：列按维度条件出现、KPI 加平均笔单价、脚注说清三条规则；
   E. 文案守卫：不出现数据库表名与实现层措辞。

   🔴 否定断言前先剥注释与 docstring，否则说明文字会假红（v999 F3 踩过）。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJ = path.resolve(ROOT, '..')
const BE = path.resolve(PROJ, '.workbuddy', 'remote-erp', 'routers', 'reports.py')
const FE = path.resolve(ROOT, 'src', 'pages', 'reports', 'SalesDimSummary.vue')

const read = (p) => fs.readFileSync(p, 'utf8')
const stripPy = (s) => s.replace(/^\s*#.*$/gm, '')
const stripJs = (s) => s.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
const stripPyDoc = (s) => s.replace(/"""[\s\S]*?"""/g, '')
const stripHtmlComment = (s) => s.replace(/<!--[\s\S]*?-->/g, '')

let pass = 0, fail = 0
function ok (c, n, m) { if (c) { pass++; console.log('  ✓ ' + n) } else { fail++; console.log('  ✗ ' + n + (m ? ' — ' + m : '')) } }
function section (t) { console.log('\n' + t) }

const be = stripPyDoc(stripPy(read(BE)))
const fe = stripJs(stripHtmlComment(read(FE)))

function pyFunc (src, name) {
  const start = src.indexOf('def ' + name + '(')
  if (start < 0) return ''
  const rest = src.slice(start)
  const m = rest.match(/\ndef [a-zA-Z_]/)
  return m ? rest.slice(0, m.index) : rest
}
const fn = pyFunc(be, 'sales_dim_summary')

/* ── A. 笔单价 ─────────────────────────────────────────────────────────── */
section('A. 笔单价：全维度通用、后端算、单数 0 给 None')
ok(fn.length > 2000, 'A1 取到 sales_dim_summary 函数体', `长度 ${fn.length}`)
ok(/r\["avg_price"\]\s*=\s*round\(float\(r\.get\("amount_net"\) or 0\) \/ n, 2\) if n > 0 else None/.test(fn),
  'A2 行内笔单价 = 净销售额 ÷ 单数，单数 0 给 None（不塞 0 假装免费）')
ok(/for r in rows:\s*\n\s*n = int\(r\.get\("order_count"\) or 0\)/.test(fn),
  'A3 笔单价在主行循环里算 ⇒ 8 个维度都有，不是只给客户')
ok(/"avg_price": \(round\(float\(s1\[7\] or 0\) \/ int\(s1\[0\]\), 2\) if int\(s1\[0\] or 0\) > 0 else None\)/.test(fn),
  'A4 summary 也有整体笔单价（全量，不受 limit 影响）')
ok(!/avg_price.*limit/i.test(fn), 'A5 笔单价不受 limit 影响（A4 用的是全量聚合 s1）')

/* ── B. 对照基准 ───────────────────────────────────────────────────────── */
section('B. 对照基准：同批数据 / 按 id 归属 / 三条不给规则')
ok(/if d == "customer" and rows:/.test(fn), 'B1 对照基准只在客户维度算（其它维度自己就是片区/渠道）')
ok(/for bk in \("region", "channel"\):/.test(fn), 'B2 片区与渠道两套基准都算')
ok(/\+ base \+ " GROUP BY k", params/.test(fn.replace(/\n\s*/g, ' ')) || /\+ base \+ " GROUP BY k", params\n/.test(fn),
  'B3 基准查询复用同一个 base + params ⇒ 与主表同批数据（铁律：新视图必须同批）')
ok(/COUNT\(DISTINCT o\.customer_id\) AS cc/.test(fn), 'B4 用「该档有交易客户数」当样本量，不是拍脑袋阈值')
ok(/cc < 3/.test(fn), 'B5 该档客户 < 3 家不给基准（1~2 家时均值等于他自己）')
ok(/unassigned = name in \("未分配片区", "未标渠道"\)/.test(fn), 'B6 未分配片区/未标渠道不给基准（一锅粥没有业务含义）')
ok(/oc <= 0 or cc < 3 or unassigned/.test(fn), 'B7 三条不给基准的条件合并成一处置空')
ok(/MAX\(o\.customer_id\) AS _cid/.test(fn), 'B8 主查询按 customer_id 带出归属键（不按客户名匹配，重名会串行）')
ok(/cid_sel = ", MAX\(o\.customer_id\) AS _cid " if d == "customer" else ""/.test(fn),
  'B9 只有客户维度才拼 _cid（其它维度不夹带内部字段）')
/* 🔴 尾空格专项：cid_sel 后面直接拼 base（"FROM sale_orders ..."），
   少了这个空格就成 `AS _cidFROM sale_orders` ⇒ 真机 syntax error。
   py_compile 查不出、另写 SQL 的预演脚本也查不出（v1005 已踩过一次）。 */
ok(/AS _cid " if d == "customer"/.test(fn), 'B9b cid_sel 末尾保留空格（否则拼出 AS _cidFROM，真机才报错）')
ok(!fn.includes('AS _cid"'), 'B9c 源里不存在「AS _cid"」这种无尾空格的写法')
ok(/cmap\.get\(rr\.pop\("_cid", None\), \("", ""\)\)/.test(fn), 'B10 归属查表用的是 id，且取完即 pop 不泄漏给前端')
ok(/SELECT id, " \+ _SALES_DIMS\["region"\]\[0\] \+ " AS reg/.test(fn),
  'B11 归属映射复用维度表达式，不另写一套（口径不会漂）')
ok(/rr\["region_name"\]/.test(fn) && /rr\["channel_name"\]/.test(fn), 'B12 把归属名一起下发，前端可提示「你属于哪个片区」')
ok(/region_peer_customers/.test(fn) && /channel_peer_customers/.test(fn),
  'B13 样本量一并下发 ⇒ 显示「—」时前台能说清是因为样本太小')
ok(/_SALES_DIMS\[bk\]\[0\]/.test(fn), 'B14 基准分组表达式也复用维度定义（同一套 undefined 兜底）')

/* ── C. 子行与边界 ─────────────────────────────────────────────────────── */
section('C. 子行不给对照 / 不做成单率')
ok(/cr\.pop\("_cid", None\)/.test(fn), 'C1 子行清掉内部字段不泄漏')
ok(!/_attach_peer\(cr\)/.test(fn), 'C2 子行不挂对照基准（客户×商品的笔单价去比片区整体是错位比较）')
ok(/for cr in child_rows:[\s\S]{0,400}?cr\["avg_price"\]/.test(fn), 'C3 子行仍算自己的笔单价（只去掉对照，不丢指标）')
ok(!/成单率.*=.*round|def net_rate|deal_rate/.test(fn),
  'C4 不做成单率（我方只有拜访记录、没有「这次拜访成了哪一单」的对应关系，算出来对不上）')

/* ── D. 前端 ───────────────────────────────────────────────────────────── */
section('D. 前端：条件列 / KPI / 脚注')
ok(/\{ key: 'avg_price', label: '笔单价', fmt: 'rmb', cls: 'num' \}/.test(fe), 'D1 笔单价列存在，用 rmb 精确金额（不缩写万元）')
ok(/if \(isCustomer\.value\) \{\s*\n\s*cols\.push\(/.test(fe), 'D2 片区/渠道两列只在客户维度 push')
ok(/key: 'region_avg_price', label: '片区笔单价'/.test(fe) && /key: 'channel_avg_price', label: '渠道笔单价'/.test(fe),
  'D3 两个对照列都在（名字与舟谱一致，业务人一看就懂）')
ok(/const isCustomer = computed\(\(\) => dim\.value === 'customer'\)/.test(fe), 'D4 isCustomer 由当前维度派生')
ok(/label: '平均笔单价'/.test(fe), 'D5 KPI 加「平均笔单价」')
ok(/dimSum\.value\.avg_price == null \? '—' : '¥' \+ fmtNum\(dimSum\.value\.avg_price\)/.test(fe),
  'D6 笔单价为空时显示「—」，不显示 ¥0.00')
ok(fe.includes('笔单价') && fe.includes('净销售额 ÷ 单数'), 'D7 脚注说清笔单价怎么算')
ok(read(FE).includes('有交易的客户少于 3 家'), 'D8 脚注说清为什么有的格是「—」（样本太小）')
ok(fe.includes('未分配片区') && fe.includes('未标渠道'), 'D9 脚注说清未分配档也不给基准')
ok(fe.includes('成单率'), 'D10 脚注说清为什么没有成单率对照（而不是静默少一列）')
ok(/净额为负/.test(fe), 'D11 负笔单价有解释（退货多于销售，不是算错）')
ok(!/region_avg_price.*toFixed/.test(fe), 'D12 不在前端二次加工对照值（后端给什么显示什么）')
ok(/v-if="isCustomer"/.test(read(FE)), 'D13 脚注里的对照说明按维度条件显示')

/* ── E. 文案守卫 ───────────────────────────────────────────────────────── */
section('E. 界面文案不暴露实现细节')
const tpl = read(FE).replace(/<script[\s\S]*?<\/script>/g, '')
ok(!/sale_orders|sale_order_items|contacts|_SALES_DIMS|amount_net/.test(tpl),
  'E1 页面文案没有数据库表名/字段名')
ok(!/\d{2,} 行全为 0|全为 0 或全空/.test(tpl), 'E2 不用「N 行全为 0」这类实现层措辞')
ok(!/\bpp\b|QoQ|avg\b/.test(tpl), 'E3 不出现英文缩写（笔单价不用 avg 表达）')

console.log('\n──────────────────────────────')
const total = pass + fail
console.log((fail === 0 ? 'PASS' : 'FAIL') + '  ' + pass + '/' + total)
process.exit(fail === 0 ? 0 : 1)
