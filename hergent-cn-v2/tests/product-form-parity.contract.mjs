/**
 * 契约组 ㉒ —— 「新增商品」与「编辑商品」必须是同一个界面（v689）
 * ==========================================================================
 * 老板原话：「新增商品和编辑商品 UI 应该一样，现在是两个样式，请与编辑商品页面对齐。」
 *
 * 为什么用「共用模板 + 模式切换」而不是「把两套模板改成一样」：
 *   两套模板哪怕今天改成一模一样，明天加一个字段、改一处措辞就会重新漂开 ——
 *   而漂开之后没人会记得去比对，用户又会看到「同一件东西两个样子」。
 *   ⇒ 本组钉的不是像素，而是**结构上只有一个弹窗**这个前提。
 *
 * 静默失效体质（这一组为什么必须在 CI 里）：
 *   · 新增偷偷退回 `bulk-upsert` ⇒ 接口 200、商品建出来了，但别名/单位档位/业务范围
 *     **全部没存上**，界面上一点异常都没有；
 *   · 新增又把条码框做成只读 ⇒ 建档时根本没法填条码，而条码是扫码/导入的关联键；
 *   · 「保存」按钮两套各绑一个函数 ⇒ 下学期必有人只改了其中一个。
 *
 * 判据设计（沿用组 ⑳㉑）：扫**剥掉注释后**的源码；每条关键判据配坏样本自证。
 */
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'
import { readProductSrc } from './_product-src.mjs'

const HERE = path.dirname(url.fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
/* v979：本组钉的是「结构上只有一个弹窗」，判据横跨页面（开放入口）与编辑弹窗组件
   （formMode / isAdd / hasUnsaved / 遮罩与页签）。弹窗已拆到 components/product/ 下 ⇒
   走拼接读取器；写死单文件路径会让「不存在第二个弹窗」这类**否定断言**恒真（假绿）。 */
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

const raw = readProductSrc()
const s = stripComments(raw)

/* ══════════════════════════════════════════════════════════════════════
   ① 结构上只有一个弹窗（这是「不会再漂移」的唯一保证）
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n① 新增与编辑共用一个弹窗模板')

ok(/const\s+formMode\s*=\s*ref\(/.test(s), '存在 formMode（编辑/新增的模式开关）')
ok(/const\s+isAdd\s*=\s*computed\(/.test(s), '存在 isAdd 计算属性')
ok(/const\s+hasUnsaved\s*=\s*computed\(/.test(s), '关闭确认用 hasUnsaved（新增填了东西也要提示）')

/* 旧那套「新增商品弹窗」必须彻底消失：它同时有独立的 addOpen + addForm + saveAdd。 */
ok(!/const\s+addOpen\s*=\s*ref\(/.test(s), '旧新增弹窗的 addOpen 已删除（不再有第二个弹窗）')
ok(!/const\s+addForm\s*=\s*ref\(/.test(s), '旧新增弹窗的 addForm 已删除（不再有第二份表单）')
ok(!/const\s+addSaving\s*=\s*ref\(/.test(s), '旧新增弹窗的 addSaving 已删除')
ok((s.match(/class="pa-overlay"/g) || []).length === 3,
  '遮罩数量回到 3 个（编辑 / 导入 / 补进价）—— 新增弹窗那层没了',
  (s.match(/class="pa-overlay"/g) || []).length)

/* 新增必须写进**同一个** editForm（否则模板复用只是假象） */
const openAddBody = (s.match(/function openAdd\(\)\s*\{[\s\S]*?\n\}/) || [''])[0]
ok(/editForm\.value\s*=/.test(openAddBody), 'openAdd 填的是同一个 editForm（不是另一份表单）')
ok(/editBaseline\.value\s*=/.test(openAddBody), 'openAdd 同时设了 diff 基线（dirtyCount 才能算）')
/* v979：编辑弹窗拆成 components/product/ProductEditModal.vue 之后，「新增打开的是**同一个**
   弹窗」这件事从「都设 detailOpen」变成了结构性事实：全仓只有一个编辑弹窗组件，
   两个入口只负责摆好 mode/target 再 open。判据随之改成下面两条（判别力不降反升：
   以前多一个弹窗只要它不叫 detailOpen 就抓不到，现在一数 <ProductEditModal 就露馅）。 */
const modalTagCount = (s.match(/<ProductEditModal\b/g) || []).length
ok(modalTagCount === 1, '全仓只有一个编辑弹窗实例（新增与编辑共用它）', modalTagCount)
/* v990：入口改为 router.push 全屏路由，fill* 函数承担原「切 mode + 开弹窗」职责。
   断言随之更新 —— 仍守住「新增/编辑共用同一个编辑组件」这一核心语义。 */
ok(/function startAdd \(\) \{\s*router\.push\('\/archive\/products\/new'\)/.test(s),
  '新增入口走全屏路由（v990）')
ok(/function startEdit \(p\) \{\s*router\.push\('\/archive\/products\/' \+ p\.id/.test(s),
  '编辑入口走全屏路由（v990）')
ok(/function fillAdd \(\) \{[^}]*editMode\.value = 'add'[^}]*editOpen\.value = true/.test(s),
  'fillAdd 仍切 mode=add 并打开同一个编辑组件')
ok(/function fillEdit \(p\) \{[^}]*editMode\.value = 'edit'[^}]*editOpen\.value = true/.test(s),
  'fillEdit 仍切 mode=edit 并打开同一个编辑组件')
ok(/formMode\.value\s*=\s*'add'/.test(openAddBody), "openAdd 把模式切成 'add'")
ok(/formMode\.value\s*=\s*'edit'/.test((s.match(/function openDetail\([\s\S]*?\n\}/) || [''])[0]),
  "openDetail 把模式切回 'edit'（否则编辑别人时会带着新增的空表单）")

/* 一个保存入口，两套按钮共绑 */
ok(/function saveForm\(\)/.test(s), '存在唯一的保存入口 saveForm()')
ok((s.match(/@click="saveForm\(\)"/g) || []).length === 2,
  '两处「保存」按钮都绑 saveForm()（新增/编辑各一，不会再只改一边）',
  (s.match(/@click="saveForm\(\)"/g) || []).length)
ok(!/@click="saveEdit\(\)"/.test(s) && !/@click="saveAdd"/.test(s),
  '模板里没有任何按钮直连 saveEdit / saveAdd（避免绕过 saveForm 分流）')

/* ══════════════════════════════════════════════════════════════════════
   ② 四个页签两种模式都在（这是「UI 一样」的核心）
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n② 四个页签 / 字段排布两种模式一致')

const tabsBlock = (s.match(/<div class="main-tabs"[\s\S]*?<\/div>/) || [''])[0]
for (const t of ['基本信息', '包装单位', '价格', '库存效期']) {
  ok(tabsBlock.includes(t), `页签「${t}」在共用模板里（两种模式都有）`)
}
ok(!/v-if="!isAdd"/.test(tabsBlock) && !/v-if="isAdd"/.test(tabsBlock),
  '页签条本身不按模式隐藏（新增也能切 4 个页签）')

/* 关键分组必须两种模式都在：业务范围 / 包装单位三档 / 默认开单单位 / 价格矩阵 */
/* v979：编辑弹窗拆到组件后，页面里第一个 `class="pa-modal-body"` 已经是「下单日」弹层的了
   ⇒ 用全量 indexOf 会切错窗口（bodyHtml 里当然找不到「业务范围」）→ 判据假红/假绿的温床。
   改成先锚编辑弹窗独有的标题 id（pa-edit-title），再取它之后的 body 段。 */
const _anchor = s.indexOf('id="pa-edit-title"')
const bodyHtml = _anchor < 0 ? '' : s.slice(_anchor, s.indexOf('class="pa-modal-ft"', _anchor))
for (const [kw, label] of [
  ['业务范围', '业务范围（可销售/可退货/可采购）'],
  ['小单位（基础单位）', '包装单位·小单位'],
  ['中单位', '包装单位·中单位'],
  ['大单位', '包装单位·大单位'],
  ['默认开单单位', '默认开单单位四档'],
  ['价格矩阵（按单位档位）', '价格矩阵'],
  ['描述', '描述'],
]) {
  ok(bodyHtml.includes(kw), `共用弹窗里有「${label}」`)
}

/* 只有「编辑才成立」的两块必须按模式隐藏 */
ok(/<template v-if="!isAdd">[\s\S]{0,400}?pa-sec-click/.test(bodyHtml),
  '「修改记录」在新增时隐藏（新商品没有记录可查）')
ok(/<template v-if="!isAdd">[\s\S]{0,300}?pa-active/.test(bodyHtml),
  '「状态」区在新增时隐藏（新建一律启用）')

/* v804：条码新增 / 编辑共用同一个**可填**输入框 —— 文员输错要能改，不能再退回只读。
   条理由「关联键不可改」改成「可改 + 护栏」，见 ProductArchive.vue 顶部注释 ②。 */
ok(/<input v-model="editForm\.barcode"/.test(bodyHtml),
  '条码新增/编辑共用同一个可填输入框（v-model 绑 editForm.barcode）')
ok(/<input v-if="isAdd" v-model="editForm\.product_code"/.test(bodyHtml),
  '新增时厂家编码可填')
ok(!/<input v-else :value="detailTarget\?\.barcode/.test(bodyHtml),
  '编辑时条码不再有只读展示分支')
ok(!/title="条码是关联键，不可修改"/.test(bodyHtml),
  '「关联键不可修改」的旧 title 已删除')

/* ══════════════════════════════════════════════════════════════════════
   ③ 新增走 POST /api/products（不再靠 bulk-upsert 覆盖别人）
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n③ 新增用 product_create（全字段），不再 upsert')

const saveAddBody = (s.match(/async function saveAdd\(\)\s*\{[\s\S]*?\n\}/) || [''])[0]
ok(/api\('\/api\/products',\s*\{\s*method:\s*'POST'/.test(saveAddBody),
  "新增调 POST /api/products（对应后端 product_create）")
ok(!/bulkUpsert/.test(saveAddBody), '新增不再走 bulk-upsert（那条路 17 个列、同名即覆盖别人）')
ok(/body\[k\]\s*=\s*_norm\(k,\s*f\[k\]\)/.test(saveAddBody),
  '新增提交全部 EDIT_FIELDS（不是手写几个字段的子集）')
ok(/body\.barcode\s*=/.test(saveAddBody) && /body\.product_code\s*=/.test(saveAddBody),
  '新增对条码做 trim 兜底、并单独提交厂家编码（后者仍不在 EDIT_FIELDS 里）')
ok(/unit-prices/.test(saveAddBody),
  '价格矩阵在新增时随主保存一起写（有填才发，见下一条）')
ok(/const priced\s*=/.test(saveAddBody),
  '价格矩阵「有填才写」—— 全零就不发那次 PUT')

/* 校验：名称必填 / 到货周期 / 数值非负，且错误挂到字段上（不是只飘 toast） */
const validateAddBody = (s.match(/function validateAdd\(\)\s*\{[\s\S]*?\n\}/) || [''])[0]
ok(/errs\.name\s*=/.test(validateAddBody), '校验：名称为空要报错')
ok(/parseArrivalDays/.test(validateAddBody), '校验：到货周期走同一份规则（utils/arrival.js）')
ok(/EDIT_NUM_FIELDS/.test(validateAddBody), '校验：数值字段逐个判非负（不是只判一个）')
ok(/errors\.value\s*=\s*errs/.test(saveAddBody) && /focusField/.test(saveAddBody),
  '校验失败把错误挂到字段并跳到出错页签（不是只飘一条 toast）')

/* 保存按钮可用条件 */
ok(/const\s+canSaveAdd\s*=\s*computed\(/.test(s), '存在 canSaveAdd（名称没填不让点保存）')
ok(/!canSaveAdd/.test(s), '新增模式下保存按钮受 canSaveAdd 控制')

/* ══════════════════════════════════════════════════════════════════════
   ③.5 保存成功后的关窗路径（v979 拆分时真出过这个回归）
   ──────────────────────────────────────────────────────────────────────
   拆分后弹窗自带 `tryClose()`，开头一行是 `if (saving.value) return`。
   若在 try 里直接 `tryClose(true)`，那一刻 saving 还是 true ⇒
   **请求 200、toast「已保存」也弹了，弹窗却纹丝不动**，用户只会说「保存没反应」。
   老代码是父级直接置 `detailOpen = false`，所以拆分前不存在这个坑。

   两条硬判据：
     ① 强关窗只允许出现在 finally 里、且用 quiet 模式（第二条参数 true），
        否则「已保存」之后还会补一句「已放弃 N 处未保存的改动」——**同一件事说两遍且说反**；
     ② 保存成功后必须把 editBaseline 跟着挪（否则 dirtyCount 仍 > 0，关窗时误报「已放弃」）。

   ⚠️ 这一组是「禁止某写法」⇒ 必须单文件读。走拼接读取器的话，只要**任一**文件没写
      该写法断言就成立，等于永远为真（假绿）。
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n③.5 保存成功后的关窗路径')
{
  const modalSrc = stripComments(read(path.join(ROOT, 'src/components/product/ProductEditModal.vue')))
  const strongCloses = (modalSrc.match(/tryClose\(true[^)]*\)/g) || [])
  ok(strongCloses.filter(x => x === 'tryClose(true, true)').length === 2,
    '编辑 / 新增两条保存路径都走静默强关 tryClose(true, true)', strongCloses)
  ok(!/if \(priceOk\) tryClose\(true\)/.test(modalSrc),
    '保存路径不再在 try 里直接关窗（会被 saving 守卫挡下 ⇒ 弹窗不关）')
  ok(/function tryClose\(force, quiet/.test(modalSrc),
    'tryClose 有 quiet 参数（保存后关窗不该再说「已放弃」）')
  ok(/for \(const k of Object\.keys\(body\)\) b\[k\] = body\[k\]/.test(modalSrc),
    '保存成功后 editBaseline 跟着挪（否则关窗误报「已放弃 N 处改动」）')
}

/* ══════════════════════════════════════════════════════════════════════
   ④ 坏样本自证（注回缺陷必须判红）
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n④ 坏样本自证（注回缺陷必须判红）')
{
  /* A. 又冒出一个独立弹窗 ⇒ 遮罩数会变成 4 */
  const bad = '<div v-if="addOpen" class="pa-overlay"></div><div class="pa-overlay"></div><div class="pa-overlay"></div><div class="pa-overlay"></div>'
  ok((bad.match(/class="pa-overlay"/g) || []).length !== 3, '坏样本：多一个弹窗时「遮罩=3」判据能抓到')

  /* B. 新增偷回 bulk-upsert ⇒ 必须被判红 */
  const badSave = `async function saveAdd () { const r = await productsApi.bulkUpsert([row]) }`
  ok(!/api\('\/api\/products',\s*\{\s*method:\s*'POST'/.test(badSave), '坏样本：走 bulkUpsert 时本判据能抓到')

  /* C. 条码又退回只读（v804 回归）⇒ 必须被判红 */
  const badBarcode = `<input :value="detailTarget?.barcode || '—'" class="input" readonly>`
  ok(!/<input v-model="editForm\.barcode"/.test(badBarcode), '坏样本：条码退回只读时本判据能抓到')

  /* D. 只提交手写的几个字段 ⇒ 必须被判红 */
  const badBody = `body = { name: f.name, sale_price: f.sale_price }`
  ok(!/body\[k\]\s*=\s*_norm\(k,\s*f\[k\]\)/.test(badBody), '坏样本：只提交子集时本判据能抓到')

  /* E. 保存按钮直连旧函数 ⇒ 必须被判红 */
  const badBtn = `<button @click="saveEdit()">保存</button>`
  ok(/@click="saveEdit\(\)"/.test(badBtn), '坏样本：按钮直连 saveEdit 时本判据能抓到（应为 true）')

  /* F. 回到「try 里直接关窗」（v979 拆分的原回归形态）⇒ ③.5 必须判红 */
  const badClose = `const priceOk = true
    if (priceOk) tryClose(true)
  } catch (e) { toast('保存失败', 'err') }
  finally { saving.value = false }`
  ok(/if \(priceOk\) tryClose\(true\)/.test(badClose),
    '坏样本：try 里直接关窗时「不再在 try 里关窗」判据能抓到')
  ok(!/tryClose\(true, true\)/.test(badClose),
    '坏样本：没有静默强关时「两条路径都静默强关」判据能抓到')

  /* G. 保存后不挪基线 ⇒ 关窗会误报「已放弃 N 处改动」，判据必须抓到 */
  const badBaseline = `Object.assign(p, body)`
  ok(!/for \(const k of Object\.keys\(body\)\) b\[k\] = body\[k\]/.test(badBaseline),
    '坏样本：不挪基线时「基线跟着挪」判据能抓到')
}

console.log(`\n组 ㉒ 结果：${pass} 通过 / ${fail} 失败`)
if (fail) process.exit(1)
