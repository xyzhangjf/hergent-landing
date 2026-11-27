/* v887 静态护栏：商品「进价」的单位口径 + 价格矩阵能不能存
   ------------------------------------------------------------
   起因（2026-11-14 生产报障，两条独立的真实缺陷叠在一起）：
   ① 商品「蒙牛红枣酸牛奶1000g*10桶（福宝下单）」unit=桶 / large_unit=件 / large_ratio=10。
      「补进价」面板的表头写着「单位」，格子里取的是 `r.unit` ⇒ 显示**桶**；
      而该字段 `products.factory_price` 存的是**元/件**。用户按桶填 9.9 ⇒ 库里 9.9、预报「单价(进价/箱)」9.9/箱，
      整表金额少算 10 倍（同年同款 `id=1475` 的 factory_price=99 可作对照）。
   ② 编辑弹窗「价格」页签里的「价格矩阵」是**独立明细表**（PUT /products/{id}/unit-prices），
      不在 `EDIT_FIELDS` 里 ⇒ 改它 `dirtyCount` 不变 ⇒ 底部「保存」一直是灰的、点不动；
      `saveEdit` 也只看 `dirtyCount`，命中 `!Object.keys(body).length` 就回一句「没有改动」。
      用户「输入价格后不能保存 / 补的价没进档案」= 这条链路（生产 `product_unit_prices` 至今 0 行）。

   本护栏钉死「改回去就会复发」的那几个点。判别力自证：
     HG_SRC_ROOT=/tmp/v887-old-src node tests/product-price-caliber.guard.mjs  ⇒ 应当多项 FAIL / exit 1
   用法：node tests/product-price-caliber.guard.mjs
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readProductSrc } from './_product-src.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = process.env.HG_SRC_ROOT || path.resolve(HERE, '..')
/* v979：本组横跨三处 —— 列表「进价」列（页面）、「进价」输入框与价格矩阵、批量补进价面板。
   拆分后它们分居页面 / ProductEditModal / ProductPriceMatrix / （补价面板仍在页面）
   ⇒ 必须读商品域拼接源码，否则其中一半断言会读空字符串后「空判据恒真」。 */
const raw = readProductSrc()

/* 注释里写了大量「改前是什么样」的反例原文（含 `{{ r.unit }}`、`!dirtyCount` 等），
   不剔掉注释会一片假阳性。剔的顺序：HTML 注释 → 块注释 → 行注释。 */
const src = raw
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')

let failed = 0
let total = 0
const ok = (cond, name, extra = '') => {
  total++
  console.log(`  ${cond ? '✅' : '❌'} ${name}${extra && !cond ? '  → ' + extra : ''}`)
  if (!cond) failed++
}
const has = re => re.test(src)
const grab = (re, i = 1) => { const m = src.match(re); return m ? (m[i] ?? m[0]) : '' }

console.log('\n[v887] 进价单位口径 + 价格矩阵落库')

/* ---------- A. 补进价面板：单位与量纲必须一致 ---------- */
const fpTable = grab(/<table class="tbl pa-fp-tbl">[\s\S]*?<\/table>/)
ok(!!fpTable, 'A0 找到「补进价」面板表格')

ok(/<th>结算单位<\/th>/.test(fpTable),
  'A1 表头是「结算单位」（不再是含糊的「单位」）')
ok(!/\{\{\s*r\.unit\s*\|\|/.test(fpTable),
  'A2 单位格不再直接渲染小单位 `r.unit`（那正是「显示桶、存元/件」的源头）')
ok(/\{\{\s*packUnitText\(r\)\s*\}\}/.test(fpTable),
  'A3 单位格走 packUnitText(r)（大单位 + 换算比，如「件（1件=10桶）」）')

ok(/填入进价<span class="pa-fp-unit">元\/件<\/span>/.test(fpTable),
  'A4 「填入进价」表头显式标注 元/件')
ok(/参考：分销价<span class="pa-fp-unit">元\/件<\/span>/.test(fpTable),
  'A5 「参考：分销价」同样标 元/件（原值是小单位价，必须折算后才可比）')
ok(/\{\{\s*distPerCaseText\(r\)\s*\}\}/.test(fpTable),
  'A6 分销价按 ×large_ratio 折算成元/件再展示')
ok(/\{\{\s*fpConvText\(r\)\s*\}\}/.test(fpTable),
  'A7 填价后有实时回算（≈ 每桶多少钱），填错量纲会自己露馅')

/* ---------- B. 换算只认 large_ratio，不许在前端另造一份规则 ---------- */
ok(/function _packRatio\(p\)[\s\S]{0,160}Number\(p\?\.large_ratio\)/.test(src),
  'B1 换算比取自 large_ratio（与 utils/forecast/calc.js::perCase 同源）')
ok(!/function _packRatio\(p\)[\s\S]{0,200}(parseFloat\(.*spec|spec\)\s*\.match)/.test(src),
  'B2 不在本页重新解析规格串（第二份规则必然漂移）')

/* ---------- C. 编辑弹窗「进价」也要交代单位 ---------- */
ok(/厂家跟你结算的价（元\/\{\{\s*packUnit\(detailTarget\)\s*\}\}）/.test(src),
  'C1 弹窗进价提示写的是该商品的**实际大单位**，不再是硬编码「元/箱」')
ok(/\{\{\s*editFpConv\s*\}\}/.test(src) && /const editFpConv = computed\(/.test(src),
  'C2 弹窗进价框填完即回算「≈ 每桶多少钱」')
ok(/factory_price\) \|\| 0[\s\S]{0,200}\.toFixed\(2\)/.test(src),
  'C3 回算用的是 factory_price / large_ratio（不与 purchase_price 混量纲）')

/* ---------- D. 价格矩阵：不能存 = 不能算数 ---------- */
ok(/const priceBaseline = ref\(''\)/.test(src) && /const priceDirty = computed\(/.test(src),
  'D1 矩阵有独立基线 + priceDirty')
ok(/:disabled="saving \|\| !\(dirtyCount \|\| priceDirty\)"/.test(src),
  'D2 底部「保存」在只改矩阵时也会亮（原先是 `!dirtyCount` ⇒ 永远灰）')
ok(/v-if="dirtyCount \|\| priceDirty"/.test(src),
  'D3 底部「未保存」提示把矩阵改动算进去')
ok(/!priceDirty\.value\)\s*\{ toast\('没有改动'/.test(src),
  'D4 「没有改动」的早退不再只看 body（只改矩阵也能存）')
ok(/if \(priceWasDirty\) await saveUnitPrices\(true\)|priceWasDirty \? await saveUnitPrices\(true\)/.test(src),
  'D5 底部保存会把矩阵一起落库（saveUnitPrices(silent)）')
ok(/priceOk[\s\S]{0,220}toast\('商品字段已保存，但价格矩阵没存上/.test(src),
  'D6 矩阵失败要单独说明，不能报「都存上了」')
ok(/closeAfterSave = priceOk/.test(src) && /if \(closeAfterSave\) tryClose\(true, true\)/.test(src),
  'D7 矩阵没存上时不关窗（让人能重试）—— v979：关窗改成 finally 里的 closeAfterSave 置位，' +
  '写死 tryClose(true) 会让 saving 守卫把弹窗留住却不报错')
ok(/priceBaseline\.value = _priceSig\(\)\s*\/\/ 存成功才移基线|priceBaseline\.value = _priceSig\(\)\s*\n/.test(src),
  'D8 仅成功的写入才挪基线')
ok(/hasUnsaved = computed\([\s\S]{0,220}priceDirty\.value/.test(src),
  'D9 关窗二次确认也认矩阵改动')

/* ---------- E. 矩阵必须自述「不参与预报算钱」 ---------- */
ok(/class="pm-tip"/.test(src), 'E1 矩阵上方有口径说明')
ok(/不参与[\s\S]{0,80}单价\(进价\/箱\)/.test(src),
  'E2 说明里点明「不参与预报单价/本期需付款」')
ok(/只认上面的<b>「进价」/.test(src),
  'E3 并指明要算钱该填哪一个「进价」')

/* ---------- F. v888：列表「进价」列必须折算成元/件 ---------- */
const listTd = grab(/<td class="num pa-fp-cell">[\s\S]*?<\/td>/)
ok(!!listTd, 'F0 找到列表「进价」列单元格')

ok(/fpShow\(p\)\.from === 'purchase'/.test(listTd),
  'F1 回退分支的判据走 fpShow()（不再直接用 fpEff() 的值上屏）')
ok(!/money\(fpEff\(p\)\.v\)/.test(listTd),
  'F2 单元格里不再出现 money(fpEff(p).v)（那正是元/小单位原值直接上屏）')
ok(/≈\s*\{\{\s*money\(fpShow\(p\)\.v\)\s*\}\}/.test(listTd),
  'F3 折算值前置「≈」，与正式进价（直读字段）在视觉上分开')

const fpShowBody = grab(/function fpShow\(p\) \{[\s\S]*?\n\}/)
ok(!!fpShowBody, 'F4 存在 fpShow()')
ok(/_packRatio\(p\)/.test(fpShowBody) && /e\.v \* r/.test(fpShowBody),
  'F5 fpShow 对回退值 × large_ratio（复用 _packRatio，不另造换算规则）')
ok(/ratio: r > 1 \? r : 1/.test(fpShowBody) && /v: r > 1 \? e\.v \* r : e\.v/.test(fpShowBody),
  'F6 没有换算比时不做无意义乘法（原值本身就是元/件）')

const fpEffBody = grab(/function fpEff\(p\) \{[\s\S]*?\n\}/)
ok(!/_packRatio|large_ratio|\* r/.test(fpEffBody),
  'F7 fpEff() 保持「有没有价」原口径，未被折算污染（与后端 factory_price_sql 同规则）')

ok(/:title="fpFromTitle\(p\)"/.test(listTd),
  'F8 折算格有悬浮说明（原值 + 换算比，用户能自己核对乘得对不对）')
const fromTitle = grab(/function fpFromTitle\(p\) \{[\s\S]*?\n\}/)
ok(/money\(s\.raw\)/.test(fromTitle) && /s\.ratio/.test(fromTitle),
  'F9 说明里摊开「原值」与「换算比」，不只给一个结论数')

ok(/function fpEditPh\(p\)/.test(src) && /:placeholder="fpEditPh\(p\)"/.test(listTd),
  'F10 点开行内输入框时，占位写明「留空会用哪个数」（否则空框退出又变回数字像没存上）')

ok(/进价 ＝ 厂家跟你结算的价（元\/件/.test(src),
  'F11 表头 title 统一成「元/件」，不再写「元/箱」而与实际大单位打架')

console.log(failed ? `\n  ❌ ${failed} / ${total} 项未通过` : `\n  ✅ 全部 ${total} 项通过`)
process.exit(failed ? 1 : 0)
