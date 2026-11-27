/**
 * 契约组 ㊿·h —— 商品档案「包装单位条码」可保存（v805，2026-11-07）
 * ==========================================================================
 * 老张实报：「我在给这个条码增加中单位条码时无法保存，保存按钮是灰色的」。
 *
 * 🔴 根因（不是数据库、不是后端，是前端一张清单漏了一格）：
 *   「包装单位」页签里 `medium_barcode` / `large_barcode` 两个输入框一直在，
 *   `db/queries/products.py` 的 product_create / product_update 白名单也一直认，
 *   但它们**没进前端 `EDIT_FIELDS`** —— 而这份清单同时驱动：
 *     ① `dirtyCount`（=0 ⇒ 编辑态「保存」按钮置灰）；
 *     ② `saveEdit` 的 diff 提交（不在清单 ⇒ 根本不进 PUT body）；
 *     ③ `saveAdd` 的全量提交（新增商品填这两个码同样静默丢弃）。
 *   与 v277「large_ratio 漏在后端白名单」同类：**界面看着能填，存不上，还不报错**。
 *
 * 生产只读实测（tenant_1.db）：medium_barcode 非空 78 条、large_barcode 41 条，
 * 最长 13 位、全部是纯数字 ⇒ 补同源格式闸不会误伤存量。
 *
 * 本组除了钉死这两个字段，更重要的是**加一条通用护栏**：
 *   模板里凡是 `v-model="editForm.X"` 的字段，必须在 EDIT_FIELDS 里
 *   （唯一例外 product_code：新增态单独提交，编辑态只读）。
 *   这样下次再加字段，漏登记会直接在测试里判红，而不是等老板来报。
 */
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'
import { readProductSrc } from './_product-src.mjs'

const HERE = path.dirname(url.fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
/* v979：三档条码框在「包装单位」页签（现位于 components/product/ProductEditModal.vue），
   而白名单在后端 db/queries/products.py ⇒ 本组本来就要跨文件对账，走拼接读取器。 */
const PROD = path.resolve(ROOT, '..', '.workbuddy/stage0/prod-src-latest')
const DATA_PY = path.join(PROD, 'routers/data.py')
const QUERIES_PY = path.join(PROD, 'db/queries/products.py')

let pass = 0
let fail = 0
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + label) } else {
    fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : ''))
  }
}
const read = (p) => fs.readFileSync(p, 'utf8')
const stripComments = (s) => s
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:\w])\/\/[^\n]*/g, '$1')

const vueRaw = readProductSrc()
const vue = stripComments(vueRaw)
const py = read(DATA_PY)
const qpy = read(QUERIES_PY)

/* ══════════════════════════════════════════════════════════════════════
   ① 通用护栏：模板有输入框 ⇒ 必须进可编辑字段清单
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n① 模板绑定字段 ⊆ EDIT_FIELDS（防止再漏一格）')

const efRaw = (vue.match(/const EDIT_FIELDS = \[[\s\S]*?\]/) || [''])[0]
const allowedFields = [...efRaw.matchAll(/'([a-z_]+)'/g)].map(m => m[1])
const boundFields = [...new Set([...vue.matchAll(/v-model="editForm\.([A-Za-z_]+)"/g)].map(m => m[1]))]
const EXCEPTIONS = ['product_code']   // 新增态 v-if 单独提交；编辑态 readonly，不进 diff

ok(allowedFields.length > 20, '能抽出 EDIT_FIELDS 清单', allowedFields.length)
ok(boundFields.length > 20, '能抽出模板里的所有表单绑定字段', boundFields.length)
const missing = boundFields.filter(k => !allowedFields.includes(k) && !EXCEPTIONS.includes(k))
ok(missing.length === 0, '每个可输入字段都在提交白名单里（漏登记 = 保存按钮灰 / 静默不写）', missing)
ok(/<input v-if="isAdd" v-model="editForm\.product_code"/.test(vue)
   && /<input v-else :value="detailTarget\?\.product_code/.test(vue),
  '唯一例外 product_code 确实只在新增态可填、编辑态只读（例外不能被当后门）')
ok(/'medium_barcode'/.test(efRaw) && /'large_barcode'/.test(efRaw),
  'v805：中 / 大单位条码已进 EDIT_FIELDS')

/* ══════════════════════════════════════════════════════════════════════
   ② 两个输入框：能定位、不静默截断、校验失败看得见
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n② 包装单位页签的两个条码输入框')

for (const k of ['medium_barcode', 'large_barcode']) {
  ok(new RegExp(`v-model="editForm\\.${k}"`).test(vue), `${k} 绑 v-model`)
  ok(new RegExp(`data-f="${k}"`).test(vue), `${k} 有 data-f（校验失败 focusField 能定位）`)
  ok(new RegExp(`errors\\.${k}`).test(vue), `${k} 有字段级错误展示`)
  ok(new RegExp(`${k}:\\s*'pack'`).test(vue), `${k} 登记在 FIELD_TAB → 校验失败自动切回「包装单位」页签`)
  const input = (vue.match(new RegExp(`<input[^>]*v-model="editForm\\.${k}"[^>]*>`)) || [''])[0]
  ok(!/maxlength=/.test(input), `${k} 不用 maxlength 静默截断（超长必须报错）`)
}
ok(/const UNIT_BARCODE_FIELDS = \['medium_barcode', 'large_barcode'\]/.test(vue),
  '两档条码共用一份字段清单（校验与契约同源）')
ok(/for \(const k of UNIT_BARCODE_FIELDS\)[\s\S]*?if \(k in body && !isBarcodeOk\(body\[k\]\)\)/.test(vue),
  'saveEdit 对改动过的中 / 大单位条码做格式校验')
ok(/for \(const k of UNIT_BARCODE_FIELDS\)[\s\S]*?if \(!isBarcodeOk\(f\[k\]\)\)/.test(vue),
  'validateAdd 对新增中的中 / 大单位条码做同一份校验')
ok(/function barcodeErr\(/.test(vue), '报错文案按字段区分（不会只说「条码」让人找不到是哪一栏）')

/* ══════════════════════════════════════════════════════════════════════
   ③ 后端：查询层白名单 + 路由层格式闸（防绕过）
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n③ 后端两层都认这两个字段')

const blocks = [...qpy.matchAll(/allowed = \[[\s\S]*?\]/g)].map(m => m[0])
ok(blocks.length >= 2, '能抽出 product_create / product_update 两处字段白名单', blocks.length)
for (const [i, blk] of blocks.entries()) {
  ok(/'medium_barcode'/.test(blk) && /'large_barcode'/.test(blk),
    `第 ${i + 1} 处字段白名单含中 / 大单位条码`)
}
ok(/def _clean_barcode\(v, label="条码"\)/.test(py),
  '_clean_barcode 支持字段名（报错能说清是哪一栏）')
ok(/\(\("medium_barcode", "中单位条码"\), \("large_barcode", "大单位条码"\)\)/.test(py),
  '三档条码共用同一份校验口径（不在多处散落正则）')
const create = (py.match(/async def create_product\([\s\S]*?return \{"success": True, "id":/) || [''])[0]
const upd = (py.match(/async def update_product\([\s\S]*?\n\s*return _ret/) || [''])[0]
ok(/d\[_bk\] = _clean_barcode\(d\[_bk\], _bl\)/.test(create),
  'POST /api/products 对中 / 大单位条码过格式闸')
ok(/body\[_bk\] = _clean_barcode\(body\[_bk\], _bl\)/.test(upd),
  'PUT /api/products/{pid} 对中 / 大单位条码过格式闸')

/* ══════════════════════════════════════════════════════════════════════
   ④ 坏样本自证（把缺陷注回去，护栏必须判红）
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n④ 坏样本自证')

{
  /* A：两个字段又被漏出 EDIT_FIELDS ⇒ 通用护栏要抓到 */
  const badEf = `const EDIT_FIELDS = ['name','barcode','spec','unit','medium_unit','medium_ratio','large_unit','large_ratio']`
  const badAllowed = [...badEf.matchAll(/'([a-z_]+)'/g)].map(m => m[1])
  const badBound = ['name', 'barcode', 'spec', 'unit', 'medium_unit', 'medium_barcode', 'medium_ratio',
                    'large_unit', 'large_barcode', 'large_ratio']
  const badMissing = badBound.filter(k => !badAllowed.includes(k) && !EXCEPTIONS.includes(k))
  ok(badMissing.includes('medium_barcode') && badMissing.includes('large_barcode'),
    '坏样本 A：漏登记时通用护栏能抓到（这正是老张报的现象）')

  /* B：输入框加回 maxlength ⇒ 静默截断判据要抓到 */
  const badInput = `<input v-model="editForm.medium_barcode" class="input" maxlength="20">`
  ok(/maxlength=/.test(badInput) && !/maxlength=/.test(
    (vue.match(/<input[^>]*v-model="editForm\.medium_barcode"[^>]*>/) || [''])[0]),
    '坏样本 B：maxlength 回潮时判据能抓到')

  /* C：只修前端不修后端 ⇒ 绕过接口能塞脏码 */
  const badCreate = `async def create_product(request):\n    d = await request.json()\n    return {"success": True, "id": 1}`
  ok(!/_clean_barcode/.test(badCreate), '坏样本 C：后端漏格式闸时判据能抓到')
}

console.log(`\n㊿·h 包装单位条码可保存 结果：${pass} 通过 / ${fail} 失败`)
if (fail) process.exit(1)
