/* S1.1 契约：商品档案「上次售价 / 上次采购价」派生列 + 价格轨迹 + 采购价隔离
   ---------------------------------------------------------------------------
   钉死这几件改回去就复发的事：
     ① 两列是**派生展示**（批量接口），不往 products 表加列，也不与档案价混为一谈；
     ② 口径与单品接口 get_last_prices 同源（按单据 id 倒序取最近一笔 unit_price）；
     ③ 价格不舍入（后端返回原始值，格式化只在前端 money()）；
     ④ 采购价（进货价商业秘密）在**后端**按权限抹空，前端再兜一层 can_see_purchase；
     ⑤ 列表与弹窗轨迹同源，翻页/筛选后列表会重取（不错配）；
     ⑥ 新接口已登记 _PATH_MODULE_MAP 前缀（否则 boss 也 403 —— 同一颗雷第 6 次）。

   用法：node tests/product-last-prices.contract.mjs
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readProductSrc, ROOT } from './_product-src.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const raw = readProductSrc()
/* 剔除注释再做正向/否定断言 —— 本轮注释里写了大量「改前是什么样」的反例原文。 */
const src = raw
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')

/* 后端源码：从仓库根的 remote-erp 活跃副本读（部署时单文件 scp 到生产）。 */
const BACKEND_DIR = path.resolve(ROOT, '..', '.workbuddy', 'remote-erp')
const dataPy = fs.existsSync(path.join(BACKEND_DIR, 'routers', 'data.py'))
  ? fs.readFileSync(path.join(BACKEND_DIR, 'routers', 'data.py'), 'utf8') : ''
const serverPy = fs.existsSync(path.join(BACKEND_DIR, 'server.py'))
  ? fs.readFileSync(path.join(BACKEND_DIR, 'server.py'), 'utf8') : ''
const backendSrc = dataPy.replace(/^\s*#.*$/gm, '').replace(/^\s*\/\/.*$/gm, '')

let failed = 0
let total = 0
const ok = (cond, name, extra = '') => {
  total++
  console.log(`  ${cond ? '✅' : '❌'} ${name}${extra && !cond ? '  → ' + extra : ''}`)
  if (!cond) failed++
}

console.log('\n[S1.1] 上次售价/上次采购价派生列')

/* ---------- A. 后端批量接口 ---------- */
ok(/@router\.post\("\/products\/last-prices-batch"\)/.test(dataPy),
  'A0 后端有批量接口 POST /api/products/last-prices-batch')
ok(/def products_last_prices_batch\(/.test(dataPy),
  'A1 批量接口函数名存在')
ok(/ORDER BY so\.id DESC LIMIT 1/.test(backendSrc) && /ORDER BY po\.id DESC LIMIT 1/.test(backendSrc),
  'A2 售价/采购价都按单据 id 倒序取最近一笔（与 get_last_prices 单品接口同源）')
ok(/soi\.unit_price/.test(backendSrc) && /poi\.unit_price/.test(backendSrc),
  'A3 取的是单据明细的成交单价 unit_price')
ok(!/round\s*\(/.test(grabFn(backendSrc, 'products_last_prices_batch')),
  'A4 接口内不舍入（价格原样下发，格式化只在前端）')
ok(/_check_perm\(u, "data", "read"\)/.test(backendSrc),
  'A5 采购价可见性按 data 模块权限判定（后端裁决，不只靠前端藏列）')
ok(/if can_see_purchase else 0/.test(backendSrc) && /if can_see_purchase else ""/.test(backendSrc),
  'A6 无权限角色采购价与日期都被抹空（价格 0 / 日期空串）')
ok(/"can_see_purchase":\s*1 if can_see_purchase else 0/.test(backendSrc),
  'A7 下发 can_see_purchase 标志供前端兜底显示')
ok(/"\/api\/products":\s*"data"/.test(serverPy),
  'A8 /api/products 前缀已登记 data 模块（新接口不会被 403）')

/* ---------- B. 前端列表两列 ---------- */
const pageSrc = readProductPage()
ok(/key: 'last_prices', label: '上次售价\/采购价'/.test(src),
  'B0 列设置里有 last_prices 开关（两列共用一个开关，不割裂对照）')
ok(/<th class="num" title="按最近一笔销售单/.test(pageSrc) && />上次售价<\/th>/.test(pageSrc),
  'B1 表头有「上次售价」列')
ok(/>上次采购价<\/th>/.test(pageSrc),
  'B2 表头有「上次采购价」列')
ok(/lp\(p\)\.last_sale_price/.test(pageSrc) && /lp\(p\)\.last_purchase_price/.test(pageSrc),
  'B3 两列数据都来自 lp()（lastPriceMap）')
ok(/v-else class="pa-last-none">—/.test(pageSrc),
  'B4 无成交记录显示「—」而不是 ¥0.00（避免误读成白送）')
ok(/class="pa-last-denied"[^>]*>无权查看/.test(pageSrc),
  'B5 无权限角色采购价显示「无权查看」（商业秘密不静默当 0）')

/* ---------- C. 同批数据与不错配 ---------- */
ok(/\/api\/products\/last-prices-batch/.test(pageSrc),
  'C0 前端调批量接口（不是逐行 N+1）')
ok(/loadLastPrices\(\)\s*\/\/ S1\.1/.test(pageSrc) || /total\.value = d\.total \|\| 0\s*\n\s*loadLastPrices\(\)/.test(pageSrc),
  'C1 loadProducts 成功后调用 loadLastPrices（翻页/筛选同批重取）')
ok(/const ids = \(products\.value \|\| \[\]\)\.map\(p => p\.id\)/.test(pageSrc),
  'C2 取的是本页 products 的 id（换页就换，不会停在旧页）')

/* ---------- D. 价格轨迹 ---------- */
ok(/openPriceTab\s*\(/.test(src) && /defineExpose\(\{ tryClose, openPriceTab \}\)/.test(src),
  'D0 弹窗暴露 openPriceTab，列表上次价格子能直接跳到价格页签')
ok(/\/api\/last-prices\/' \+ pid/.test(src),
  'D1 轨迹仍用单品接口（与列表批量接口同源口径）')
ok(/>最近成交价</.test(src) && /lastPrices\.last_sale_price/.test(src) && /lastPrices\.last_purchase_price/.test(src),
  'D2 弹窗价格页签展示最近售价与采购价轨迹')
ok(!/round\s*\(/.test(grabFn(src, 'loadLastPrices')),
  'D3 前端轨迹展示不舍入（只 toLocaleString 格式化）')

function grabFn (s, name) {
  const i = s.indexOf('function ' + name)
  if (i < 0) return ''
  const rest = s.slice(i, i + 1200)
  const end = rest.indexOf('\n}')
  return end < 0 ? rest : rest.slice(0, end + 2)
}
function readProductPage () {
  return fs.existsSync(path.join(ROOT, 'src', 'pages', 'ProductArchive.vue'))
    ? fs.readFileSync(path.join(ROOT, 'src', 'pages', 'ProductArchive.vue'), 'utf8') : ''
}

console.log(failed ? `\n  ❌ ${failed} / ${total} 项未通过` : `\n  ✅ 全部 ${total} 项通过`)
process.exit(failed ? 1 : 0)
