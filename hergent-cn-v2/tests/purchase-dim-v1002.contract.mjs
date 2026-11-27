/* 采购汇总表真机验收回修（v1002）
   ────────────────────────────────────────────────────────────────
   2026-11-25 用真实登录态打开生产页面逐项目视，发现三处**只有真机才看得见**的问题
   （静态契约与渲染探针全部绿，因为它们是「格式」和「跟随」层面的问题）：

     ① **计数被当成金额格式化**：涉及采购单显示 `662.00`、商品明细行 `9,996.00`、
        折小单位数量 `4,081,199.00`。经销商看单数/件数带两位小数是没有意义的噪声。
     ② **KPI 第 4 张卡不跟着「数量按」切换**：表格表头已变成「数量(原单位)」，
        KPI 仍然写「折最小单位数量」+ 折小单位值 + 「另有 160 行未计入」，
        同屏自相矛盾（原单位口径下那 160 行是计入的）。
     ③ **页面状态进不了地址栏**：刷新 / 从侧栏再进来，维度、展开组合、数量口径全丢。
        舟谱同类报表是可分享、可刷新的，经销商常把报表链接发给同事。

   A. 计数与数量用「最少 0 位、最多 2 位」，金额仍固定 2 位；
   B. KPI 第 4 张卡随「数量按」切换，两个分支互斥；
   C. URL 同步三项且带白名单校验（脏参数不生效、不写默认值、不污染后退历史）；
   D. 合计仍只读服务端 summary，前端不重算。

   🔴 否定断言前剥注释（否则本文件/源码里的说明文字会假红，v999 F3 踩过）。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJ = path.resolve(ROOT, '..')
const FE = path.resolve(ROOT, 'src', 'pages', 'reports', 'PurchaseSummary.vue')
const BE = path.resolve(PROJ, '.workbuddy', 'remote-erp', 'routers', 'reports.py')
const read = (p) => fs.readFileSync(p, 'utf8')
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const stripHtmlComment = (s) => s.replace(/<!--[\s\S]*?-->/g, '')
const stripPy = (s) => s.replace(/"""[\s\S]*?"""/g, '').replace(/^\s*#.*$/gm, '')

let pass = 0, fail = 0
function ok (c, n, m) { if (c) { pass++; console.log('  ✓ ' + n) } else { fail++; console.log('  ✗ ' + n + (m ? ' — ' + m : '')) } }
function section (t) { console.log('\n' + t) }

const raw = read(FE)
const fe = stripJs(stripHtmlComment(raw))

/* ── A 数字格式 ──────────────────────────────────────────── */
section('A 数字格式：计数/数量不带固定两位小数，金额仍两位')
ok(/function fmtQty/.test(fe), 'A1 新增数量/计数格式函数 fmtQty')
ok(/minimumFractionDigits:\s*0/.test(fe) && /maximumFractionDigits:\s*2/.test(fe),
  'A2 fmtQty 最少 0 位、最多 2 位（662 不显示成 662.00，真有小数的仍如实显示）')
ok(/function fmtNum/.test(fe) && /minimumFractionDigits:\s*2/.test(fe),
  'A3 金额格式 fmtNum 仍固定两位小数')
ok(/value:\s*fmtQty\(dimSum\.value\.order_count\)/.test(fe), 'A4 涉及采购单用 fmtQty')
ok(/value:\s*fmtQty\(dimSum\.value\.item_lines\)/.test(fe), 'A5 商品明细行用 fmtQty')
ok(/value:\s*'¥'\s*\+\s*fmtNum\(dimSum\.value\.item_amount\)/.test(fe), 'A6 成交金额仍用 fmtNum（金额不能省小数）')
/* 模板里 ref 自动解包，脚注写的是 dimSum.qty_unconverted_qty（没有 .value） */
ok(/fmtQty\(dimSum\.(value\.)?qty_unconverted_qty\)/.test(fe), 'A7 不可换算件数用 fmtQty（不是金额）')
ok(!/fmtNum\([^)]*qty_/.test(fe), 'A8 没有把数量交给金额格式化（fmtNum 只用于金额）')

/* ── B KPI 跟随数量口径 ──────────────────────────────────── */
section('B KPI 第 4 张卡随「数量按」切换')
ok(/const kpis = computed\(\(\) => \{/.test(fe), 'B1 kpis 改为函数式 computed（可分支）')
ok(/qtyMode\.value === 'base'[\s\S]{0,200}label:\s*'折最小单位数量'/.test(fe),
  'B2 小单位分支：折最小单位数量 + qty_base')
ok(/label:\s*'原单位数量合计'/.test(fe) && /fmtQty\(dimSum\.value\.qty_native\)/.test(fe),
  'B3 原单位分支：原单位数量合计 + qty_native')
ok(/不同单位不能相加/.test(fe), 'B4 原单位分支说明为什么不能相加（业务理由，不是运维口吻）')
const kpiBlock = (fe.match(/const kpis = computed[\s\S]*?\n\}\)/) || [''])[0]
ok(!/label:\s*'折最小单位数量'/.test(kpiBlock.replace(/qtyMode\.value === 'base'[\s\S]*$/, '')),
  'B5 「折最小单位数量」只在 base 分支出现，不再无条件显示')

/* ── C URL 同步 ─────────────────────────────────────────── */
section('C 维度 / 展开组合 / 数量口径进地址栏')
ok(/useRoute\(\)/.test(fe) && /useRouter\(\)/.test(fe), 'C1 读写路由')
ok(/const VALID_DIM = new Set\(DIMS\.map/.test(fe), 'C2 维度白名单（脏参数不生效）')
ok(/if \(VALID_DIM\.has\(d\)\) dim\.value = d/.test(fe), 'C3 只接受白名单维度')
ok(/s && s !== dim\.value && VALID_DIM\.has\(s\)/.test(fe), 'C4 子维度不能等于主维度（避免「供应商 + 供应商」）')
ok(/m === 'native' \|\| m === 'base'/.test(fe), 'C5 数量口径只认两个合法值')
ok(/router\.replace\(\{ query: q \}\)/.test(fe), 'C6 用 replace（不污染浏览器后退历史）')
ok(/if \(dim\.value !== 'supplier'\) q\.dim = dim\.value; else delete q\.dim/.test(fe),
  'C7 默认值不写进地址栏（保持链接干净）')
ok(/if \(qtyMode\.value !== 'base'\) q\.qty = qtyMode\.value; else delete q\.qty/.test(fe),
  'C8 默认小单位不写进地址栏')
ok(/onMounted\(\(\) => \{ initFromUrl\(\); load\(\) \}\)/.test(fe), 'C9 先还原 URL 再取数（不能先按默认值请求一次）')
ok(!/q\.date_from\s*=|q\.date_to\s*=/.test(fe), 'C10 只同步三项，日期筛选不双写（避免两处状态打架）')

/* ── D 合计口径不退化 ───────────────────────────────────── */
section('D 合计仍只读服务端 summary')
ok(!/reduce\([^)]*qty/.test(fe), 'D1 前端不累加数量')
ok(/if \(dd\.summary\) dimSum\.value = dd\.summary/.test(fe), 'D2 合计取后端 summary（全量，非当前页）')
ok(/qty: qtyMode\.value === 'base' \? r\.qty_base : r\.qty_native/.test(fe), 'D3 行值仍取后端两套已算好的数')

/* ── E 后端 summary 必须给原单位合计（真机暴露的漏字段）───── */
section('E 后端 summary 输出原单位数量合计')
const be = stripPy(read(BE))
const dimFn = (be.match(/def purchase_dim_summary[\s\S]*?\n    except /) || [''])[0]
ok(/"qty_native":\s*round\(float\(s1\[/.test(dimFn),
  'E1 summary 有 qty_native（缺它时前端切原单位 KPI 显示 0，而表格行有值）')
ok(/COALESCE\(SUM\(i\.quantity\),0\)\s*"\s*$|COALESCE\(SUM\(i\.quantity\),0\) "/.test(dimFn),
  'E2 s1 里真的 SUM 了 i.quantity（不是拿 qty_base 顶替）')
ok(/qty_native/.test(dimFn) && !/qty_native":\s*round\(float\(s1\[3\]/.test(dimFn),
  'E3 qty_native 取自己的列，不误用 qty_base 的下标')
ok(/qty_base":\s*round\(float\(s1\[3\]/.test(dimFn), 'E4 qty_base 下标未被新列挤错位')
ok(/qty_unconverted_lines":\s*int\(s1\[4\]/.test(dimFn) && /qty_unconverted_qty":\s*round\(float\(s1\[5\]/.test(dimFn),
  'E5 不可换算两个字段下标未被挤错位')

/* v1003 补：v1002 的「维度/组合/口径进地址栏」在真机上其实只对**首次打开**有效 ——
   同一路由只改 query 时 vue-router 复用组件、onMounted 不重跑，页面会停在旧状态。
   粘贴链接给同事（对方已在该页）或浏览器后退都会看到错的维度。 */
ok(/watch\(\(\) => route\.query/.test(fe), 'E6 监听 query 变化（同路由改参数也要重取，否则分享链接在后进无效）')
ok(/initFromUrl\(\)[\s\S]{0,160}load\(\)/.test(fe), 'E7 query 变化后重新初始化并取数')

console.log('\n══ RESULT: ' + pass + ' 通过 / ' + fail + ' 失败 ══')
process.exit(fail ? 1 : 0)
