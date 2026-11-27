/**
 * 契约组 ㊿·g —— 商品档案「条码可修改」（v804，2026-11-07）
 * ==========================================================================
 * 老张原话：「商品档案里的条码不能修改……用户可能会输错条码，所以需要支持条码可修改」。
 *
 * 🔴 为什么必须钉成契约（这是一条**静默失效**体质很强的链路）：
 *   ① 前端把条码做成 readonly / 又从 EDIT_FIELDS 里拿掉 ⇒ 界面看着能改、保存时
 *      diff 里根本没有 barcode，后端一个字段都不会写，用户以为改好了；
 *   ② 只放前端不补后端 ⇒ 带空格 / 中文 / 超长的脏码直接入库，扫码与舟谱导入静默失配；
 *   ③ 只补校验不搬 `forecast_barcode_units` ⇒ 改正条码后报单单位回落默认档，
 *      旧码还留一条永远用不上的配置（生产 115 行人工映射）；
 *   ④ 图省事按「条码必须唯一」硬拦 ⇒ 会误伤生产 24 组合法共码
 *      （多规格共码 / 赠品占位码 / 两个户头），文员反而改不动。
 *
 * 生产实测事实（2026-11-07 只读探针，tenant_1.db）：
 *   · `PRAGMA index_list(products)` → idx_products_barcode 的 **unique=0**（普通索引）；
 *   · 重复条码 24 组；同名同规格同品牌且都在售的「真重复」0 组；
 *   · 非空条码最长 15 位，仅 1 条测试档含下划线。
 *
 * 判据覆盖：前端源码、后端路由、查询层白名单、CSS 令牌、坏样本自证。
 */
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'
import { readProductSrc } from './_product-src.mjs'

const HERE = path.dirname(url.fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
/* v979：编辑弹窗已拆到 components/product/ 下，本组判据横跨「字段表白名单 + 模板输入框 +
   saveEdit 校验 + CSS 提示色」四处，天然分散在页面与子组件两侧 ⇒ 必须走拼接读取器。
   单文件路径会让这组断言在拆分后静默失效（详见 tests/_product-src.mjs 顶部说明）。 */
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
   ① 前端：编辑态真的有入口，且改动真的进 PUT body
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n① 编辑态条码可填、且进 diff 提交白名单')

ok(/<input v-model="editForm\.barcode"/.test(vue),
  '基本信息页签的条码框绑 v-model（新增 / 编辑共用同一个输入框）')
ok(!/v-else :value="detailTarget\?\.barcode/.test(vue),
  '编辑态不再有「只读展示」分支')
ok(!/title="条码是关联键，不可修改"/.test(vue),
  '旧的「关联键不可修改」title 已删除')
ok(!/关联键，不可改/.test(vue),
  '旧的「关联键，不可改」提示文案已删除')

const ef = (vue.match(/const EDIT_FIELDS = \[[\s\S]*?\]/) || [''])[0]
ok(/'barcode'/.test(ef), 'barcode 在 EDIT_FIELDS 里（保存时才会被 diff 到、才进 PUT body）')
ok(!/'product_code'/.test(ef), '厂家编码仍不在白名单里（上游同步，不是手输纠错场景）')
ok(/barcode:\s*'base'/.test(vue), 'FIELD_TAB 登记 barcode → 校验失败能跳回「基本信息」页签')
ok(/:value="editForm\.barcode \|\| '—'"/.test(vue),
  '包装单位页签的「小单位条码」跟随 editForm（不是停在打开弹窗时的旧值）')
ok(/data-f="barcode"/.test(vue), '条码框有 data-f，focusField 能定位')

/* 后端查询层白名单本来就有 barcode —— 这是「只锁前端」的直接证据，不能被人误删。 */
const allowed = (qpy.match(/def product_update\([\s\S]*?allowed = \[[\s\S]*?\]/) || [''])[0]
ok(/'barcode'/.test(allowed), 'db/queries/products.py::product_update 白名单含 barcode')
ok(/log_product_changes/.test(qpy), '查询层有字段级修改记录（改码会留痕，可追溯）')

/* ══════════════════════════════════════════════════════════════════════
   ② 前后端同一份格式闸（不能静默截断 / 不能只挡一边）
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n② 格式校验前后端同源')

ok(/const BARCODE_RE = \/\^\[0-9A-Za-z_-\]\{0,32\}\$\//.test(vue),
  '前端 BARCODE_RE：数字/字母/-/_，最多 32 位，允许清空')
ok(/_BARCODE_RE = re\.compile\(r"\[0-9A-Za-z_-\]\{0,32\}\\Z"\)/.test(py),
  '后端 _BARCODE_RE 与前端同字符集、同上限')
ok(/function isBarcodeOk\(/.test(vue) && /_clean_barcode\(/.test(py),
  '两端各有唯一的判定入口（不散落多处正则）')
ok(/if \('barcode' in body && !isBarcodeOk\(body\.barcode\)\)/.test(vue),
  'saveEdit 对改动的条码做格式校验')
ok(/if \(!isBarcodeOk\(f\.barcode\)\)/.test(vue),
  'validateAdd 对新增的条码做同一份校验')
ok(/if "barcode" in d:\s*\n\s*d\["barcode"\] = _clean_barcode/.test(py),
  'POST /api/products（新增）也过后端格式闸')
ok(/body\["barcode"\] = _clean_barcode/.test(py),
  'PUT /api/products/{pid}（编辑）过后端格式闸')
ok(!/maxlength="32"/.test(vue),
  '不用 maxlength 静默截断（超长必须报错，不能偷偷改掉用户输入）')

/* ══════════════════════════════════════════════════════════════════════
   ③ 后端三道护栏：真重复拦截 / 合法共码放行+提示 / 人工映射搬迁
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n③ 后端护栏（不误伤合法共码）')

const upd = (py.match(/async def update_product\([\s\S]*?\n\s*return _ret/) || [''])[0]
ok(upd.length > 500, '能完整抽出 update_product 函数体', upd.length)
ok(/SELECT id, name, spec, brand FROM products WHERE barcode=\? AND id<>\? AND is_active=1/.test(upd),
  '查的是「别的在售商品」是否也用这个码（不是查全表唯一）')
ok(/_true_dup = \[r for r in _others/.test(upd), '存在「真重复」候选集')
for (const f of ['name', 'spec', 'brand']) {
  ok(new RegExp(`str\\(r\\["${f}"\\]`).test(upd), `真重复判据含 ${f} 同值比较`)
}
ok(/raise HTTPException\(\s*400,[\s\S]*?重复建档/.test(upd),
  '真重复返回中文 400（提示去核对两条档案）')
ok(/_bc_warn = \(/.test(upd) && /多规格共码属正常/.test(upd),
  '其它共码不拦，但生成提示文案')
ok(/"barcode_warning": _bc_warn/.test(py) || /_ret\["barcode_warning"\] = _bc_warn/.test(py),
  '提示随 success 回执返回（前端才会 toast 出来）')
ok(/INSERT OR IGNORE INTO forecast_barcode_units/.test(upd),
  '改码时把「条码→报单单位」人工映射搬到新码（新码已有配置则不覆盖）')
ok(/DELETE FROM forecast_barcode_units WHERE barcode=\?/.test(upd),
  '搬完删掉旧码那条，不残留永远用不上的配置')
ok(/_c2\.commit\(\)/.test(upd), '显式 commit（get_db 退出是 rollback，漏了就白做）')
ok(/if "barcode" in body and body\["barcode"\] and _bc_old and _bc_old != body\["barcode"\]/.test(upd),
  '只在「改成非空新码」时搬迁（清空条码保留旧映射，改回来还能用）')

/* 前端必须消费那条提示，否则后端说了也白说。 */
ok(/res\?\.barcode_warning/.test(vue), 'saveEdit 消费后端 barcode_warning 并提示文员')
ok(/const barcodeClearHint = computed\(/.test(vue) && /barcodeClearHint/.test(vueRaw),
  '有「清空条码」行内提示（定义 + 模板引用）')
ok(/const barcodeShareHint = computed\(/.test(vue) && /barcodeShareHint/.test(vueRaw),
  '有「合法共码」行内提示（定义 + 模板引用）')
ok(/\.pa-bc-note\{[^}]*color:var\(--warn\)/.test(vue),
  '提示色用 var(--warn)（深色段自动反向，不硬编码色值）')

/* ══════════════════════════════════════════════════════════════════════
   ④ 坏样本自证（注回缺陷必须判红）
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n④ 坏样本自证')

{
  /* A：编辑又退回只读 */
  const bad = `<input v-else :value="detailTarget?.barcode || '—'" class="input" readonly>`
  ok(/v-else :value="detailTarget\?\.barcode/.test(bad), '坏样本 A：只读分支回退时判据能抓到')
  /* B：条码从白名单里被拿掉 ⇒ 界面能改、保存不提交 */
  const badEf = `const EDIT_FIELDS = ['name','spec','unit']`
  ok(!/'barcode'/.test(badEf), '坏样本 B：白名单漏了 barcode 时判据能抓到')
  /* C：格式闸被摘掉 */
  const badSave = `if ('name' in body && !String(body.name).trim()) errs.name = '商品名称不能为空'`
  ok(!/isBarcodeOk\(body\.barcode\)/.test(badSave), '坏样本 C：saveEdit 少了格式校验时判据能抓到')
  /* D：图省事按唯一硬拦 ⇒ 误伤 24 组合法共码 */
  const badPy = `if _others: raise HTTPException(400, "条码已存在")`
  ok(/if _others:\s*raise/.test(badPy), '坏样本 D：无条件拦重复时判据能抓到（真实现用的是 _true_dup）')
  /* E：忘了搬映射 / 忘了 commit */
  const badMove = `db.product_update(pid, **body); return {"success": True}`
  ok(!/forecast_barcode_units/.test(badMove), '坏样本 E：没搬映射时判据能抓到')
  /* F：硬编码警示色（深色段会瞎） */
  const badCss = `.pa-bc-note{color:#854F0B}`
  ok(!/color:var\(--warn\)/.test(badCss), '坏样本 F：写死色值时判据能抓到')
}

console.log(`\n㊿·g 条码可修改 结果：${pass} 通过 / ${fail} 失败`)
if (fail) process.exit(1)
