/* ============================================================================
   契约：可空对象属性在渲染期被求值 —— `v-show` 不拦渲染，一行就能整页崩。

   事故（2026-12-12 真机取证，本轮之前就存在）：
     CustomerArchive.vue 的「客户自定义字段」面板写成

       <CustomFieldsPanel v-show="formTab === 'settle' && editTarget"
                          :entity-id="editTarget.id" … />

     `v-show` 只切 display，**元素照旧创建**，所以 `:entity-id="editTarget.id"`
     在渲染期就求值。而「新增客户」走 `openAdd()` → `router.push('/archive/customers/new')`，
     这时 `editTarget` 是 `null` ⇒ `null.id` 抛 TypeError ⇒ 整个 ArchiveEditorShell
     子树进错误边界，整页只剩「页面出错了 / 点此重试」。
     不是边缘场景：新增客户这条路 **100% 崩**。来源 4c44cf31b（全屏编辑壳那次迁移）。

   为什么这条要单独立契约：这类 bug 换一个文件、换一个字段就能复发，而且
     · Vue 编译器不报错（`v-show` 的表达式不看子属性）
     · 构建不报错
     · 只有"真走到那个页面、且那个引用恰好是 null"才会炸
     本项目对"模板里引用未定义标识符"已经有一条全量扫（sfc-symbols），
     那条管的是"符号不存在"；本条管的是"符号存在但值是 null" —— 两回事，都要有。

   判据：
     ① 正向：模板里任何「动态绑定（`:x` / `v-bind:x`）的右值去取可空对象的属性」
        的标签，同一元素上的"存不存在"判断必须是 `v-if`，不能是 `v-show`；
        并且 `v-if` 的表达式里必须**点名那个可空对象**（`v-if="editTarget"`），
        否则 `v-if="formTab === 'settle'"` 这种照样会在 null 上求值。
        「可空对象」不是靠猜：从 `<script>` 里取 `ref(null)` / `ref(undefined)` /
        `ref()` 声明的标识符集合，只有它们才可能是 null。
     ② 反向自证：把修好的那行在内存里改回 `v-show`，判据必须报红（证明有牙）。
        另做两个坏样本：`v-if` 里没点名对象、`v-if` 点了名但没判空（都该红）。
     ③ 通用扫描：全仓 `.vue` 里"带 `v-show` 且同一元素上取了可空对象属性"的模式，
        当前命中数必须是 0（命中即红，风控用；将来若真有人写出合法的，再登记说明）。

   实现注意（踩过的坑，别退回去）：
     · `templateOf` 必须按 `<template>` / `</template>` 的**深度**配对。
       非贪婪正则 `/<template[^>]*>([\s\S]*?)<\/template>/` 会在页面里第一个
       **嵌套** `<template v-if>` 的闭合处截断（CustomerArchive 第 141 行），
       于是第 358 行那块面板根本不在被检文本里 —— 判据假绿。
     · `parseTag` 遇到自闭合的 `/`（name 为空串）必须手动前进一格，否则死循环
       （症状：只打出【1】标题就 exit 143）。
     · 判 :entity-id 时正则要认开头的冒号：`^(?::|v-bind:)entity-id$`。
   ============================================================================ */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'src')

let pass = 0
let fail = 0
const fails = []

function ok (cond, label, extra = '') {
  if (cond) { pass++; console.log('  ✅ ' + label) }
  else { fail++; fails.push(label); console.log('  ❌ ' + label + (extra ? '  ← ' + extra : '')) }
}

const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8')

/** 剥 HTML 注释（保留行数，便于定位）。注释里写满了反面教材，不剥会把文档判成违规。 */
function stripHtmlComments (s) {
  return s.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
}

/** 取顶层 `<template>` 段 —— 按深度配对，嵌套 `<template v-if>` 不会提前收尾。 */
function templateOf (src) {
  const open = src.search(/<template(\s[^>]*)?>/)
  if (open < 0) return ''
  const bodyStart = src.indexOf('>', open) + 1
  const re = /<template(?=[\s>])|<\/template\s*>/g
  re.lastIndex = bodyStart
  let depth = 1
  let m
  while ((m = re.exec(src)) !== null) {
    if (m[0].charAt(1) === '/') {
      depth--
      if (depth === 0) return src.slice(bodyStart, m.index)
    } else {
      depth++
    }
  }
  return src.slice(bodyStart)
}

/** 取 `<script setup>` 段（没有就退回第一个 `<script>`）。 */
function scriptOf (src) {
  const m = src.match(/<script[^>]*>([\s\S]*?)<\/script>/)
  return m ? m[1] : ''
}

/** 从脚本里取「可能是 null 的顶层标识符」：`ref(null)` / `ref(undefined)` / `ref()`。
 *  `ctx`（组件实例）、`row`（v-for 变量）这类恒有值的不会进集合 —— 风控扫描才不会自己刷出假红。 */
function nullableRefsOf (src) {
  const s = scriptOf(src)
  const set = new Set()
  // 只认两种"可空"硬证据：
  //   a) ref/shallowRef/reactive 直接以 null/undefined/空参初始化；
  //   b) computed(() => props.x) —— 转手到 prop，调用方传什么这边都不知道，按最坏情况（可空）算。
  const re = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:(?:shallowRef|ref|reactive)\s*(?:<[^<>]*>)?\s*\(\s*(?:null|undefined)?\s*\)|computed\s*(?:<[^<>]*>)?\s*\(\s*\(\s*\)\s*=>\s*props\.[\w$]+)/g
  let m
  while ((m = re.exec(s)) !== null) set.add(m[1])
  return set
}

/* ---------------------------------------------------------------------------
   ① 把开标签拆成「指令表」。
   为什么要自己拆而不是用正则一把梭：属性值里可能出现 `>`（`v-if="a > b"`）、
   引号里还有单引号。所以按引号状态走一遍，只把**引号外的 `>`** 当成标签结束。
   --------------------------------------------------------------------------- */
function parseTag (tagText) {
  const attrs = {}
  // 去掉 `<Tag` 与结尾 `>`
  const body = tagText.replace(/^<\s*[A-Za-z][\w.-]*/, '').replace(/>\s*$/, '')
  let i = 0
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i])) i++
    if (i >= body.length) break
    const nameStart = i
    while (i < body.length && !/[\s=/>]/.test(body[i])) i++
    const name = body.slice(nameStart, i)
    // 自闭合标签的 `/`、以及孤立的分隔符：name 会是空串，此时必须手动前进一格，
    // 否则下一次循环落在同一个字符上 —— 死循环（本轮踩过：exit 143 只打出【1】标题）。
    if (!name) { i++; continue }
    while (i < body.length && /\s/.test(body[i])) i++
    let value = null
    if (body[i] === '=') {
      i++
      while (i < body.length && /\s/.test(body[i])) i++
      const q = body[i]
      if (q === '"' || q === "'") {
        const end = body.indexOf(q, i + 1)
        value = body.slice(i + 1, end < 0 ? body.length : end)
        i = end < 0 ? body.length : end + 1
      } else {
        const st = i
        while (i < body.length && !/\s/.test(body[i])) i++
        value = body.slice(st, i)
      }
    }
    if (name) attrs[name] = value
  }
  return attrs
}

/** 扫模板里的全部开标签（引号感知、可跨行），返回 { line, text }。 */
function scanTags (tpl) {
  const tags = []
  let i = 0
  let line = 1
  while (i < tpl.length) {
    const c = tpl[i]
    if (c === '\n') { line++; i++; continue }
    if (c !== '<') { i++; continue }
    // 闭合标签 / 注释残留 / `<` 后不是字母：都不是开标签，前进一格
    if (!/[A-Za-z]/.test(tpl[i + 1] || '')) { i++; continue }
    let j = i + 1
    let quote = ''
    while (j < tpl.length) {
      const ch = tpl[j]
      if (quote) { if (ch === quote) quote = '' }
      else if (ch === '"' || ch === "'") quote = ch
      else if (ch === '>') break
      else if (ch === '\n') line++
      j++
    }
    tags.push({ line, text: tpl.slice(i, Math.min(j + 1, tpl.length)) })
    i = j + 1
  }
  return tags
}

/** 找出模板里所有「动态绑定取了可空对象属性」的标签（含行号）。 */
function findNullablePropTags (tpl, nullableSet) {
  const out = []
  for (const t of scanTags(tpl)) {
    const attrs = parseTag(t.text)
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null) continue
      if (!k.startsWith(':') && !k.startsWith('v-bind:')) continue
      const owner = nullableOwnerOf(v)
      if (!owner || !nullableSet.has(owner)) continue
      out.push({
        line: t.line,
        tag: t.text.replace(/\s+/g, ' ').trim().slice(0, 120),
        attrs,
        hitAttr: k,
        hitVal: v,
        owner,
        // `obj?.prop` 自带短路，null 上不会炸 —— 这一类不要求 v-if（但记下来，报告里点数）
        optChain: /^[A-Za-z_$][\w$]*\s*\?\./.test(String(v).trim()),
      })
      break
    }
  }
  return out
}

/* ---------------------------------------------------------------------------
   ② 判据本体（纯函数，好喂坏样本）
   --------------------------------------------------------------------------- */

/** 这个 `v-if` 表达式点名了那个可空对象、而且是"判它有没有"吗？
 *  接受：`editTarget` / `editTarget && …` / `!isAdd && editTarget` / `!!editTarget`
 *        / `editTarget !== null` / `detailTarget?.id`
 *  拒绝：`formTab === 'settle'`（没点名）、`editTarget.id`（点名了但在 null 上求值） */
function guardsNull (expr, objName) {
  if (!expr) return false
  const e = String(expr).trim()
  const esc = objName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (!new RegExp('(^|[^\\w$.])' + esc + '([^\\w$]|$)').test(e)) return false
  // 只要出现 `obj.` / `obj[` 这种"不带问号继续往下取属性"，就不算判空（除非同时有 `obj && `）
  const deref = new RegExp('(^|[^\\w$.])' + esc + '\\s*(\\.|\\[)')
  if (deref.test(e) && !new RegExp(esc + '\\s*&&').test(e) && !new RegExp(esc + '\\s*\\?\\.').test(e)) return false
  return true
}

/** 分散在 `attr="A.id"` 里的可空对象名（`A`）。仅认「标识符 + 一个成员」这种形态，
 *  避免把 `FM(k).label`、`tabs[0].key` 这类表达式的"对象"当成可空引用。 */
function nullableOwnerOf (val) {
  const m = String(val).trim().match(/^([A-Za-z_$][\w$]*)\s*(\?)?\.[A-Za-z_$]/)
  return m ? m[1] : null
}

/** 正向判据：所有「动态绑定取了可空对象属性」的标签，存不存在必须是 v-if 且点名判空。
 *  `obj?.prop` 这种自带短路的写法不算 —— 它在 null 上不炸。
 *  返回 { hits, guarded, safeOptChain, bad }。 */
function judgeNullableBindings (tpl, nullableSet) {
  const all = findNullablePropTags(tpl, nullableSet)
  const hits = all.filter((h) => !h.optChain)
  const safeOptChain = all.length - hits.length
  const bad = []
  const seen = new Set()
  for (const h of hits) {
    const key = h.line + '|' + h.tag
    if (seen.has(key)) continue
    seen.add(key)
    if (h.attrs['v-show'] != null) { bad.push({ line: h.line, why: `v-show（不拦渲染）· ${h.hitAttr}="${h.hitVal}"`, tag: h.tag }); continue }
    if (h.attrs['v-if'] == null) { bad.push({ line: h.line, why: `连 v-if 都没有 · ${h.hitAttr}="${h.hitVal}"`, tag: h.tag }); continue }
    if (!guardsNull(h.attrs['v-if'], h.owner)) {
      bad.push({ line: h.line, why: `v-if="${h.attrs['v-if']}" 没判 ${h.owner} 为空`, tag: h.tag })
    }
  }
  return { hits, safeOptChain, bad }
}

/** 通用风控扫描：带 `v-show` 且同一元素上取了可空对象属性。 */
function scanVShowNullableRefs (tpl, nullableSet) {
  const out = []
  for (const t of scanTags(tpl)) {
    const attrs = parseTag(t.text)
    if (attrs['v-show'] == null) continue
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'v-show' || v == null) continue
      if (!k.startsWith(':') && !k.startsWith('v-bind:')) continue
      const owner = nullableOwnerOf(v)
      if (!owner || !nullableSet.has(owner)) continue
      out.push({ line: t.line, attr: k, val: v, owner })
    }
  }
  return out
}

/* ============================ 开始断言 ============================ */
console.log('\n【1】正向：取了可空对象属性的那一层，必须是 v-if 且点名判空')
{
  const files = [
    ['pages/CustomerArchive.vue', '客户档案（本次事故点）'],
    ['pages/SupplierArchive.vue', '供应商档案'],
    ['components/product/ProductEditModal.vue', '商品编辑弹窗'],
  ]
  let totalHits = 0
  for (const [rel, label] of files) {
    const raw = read(rel)
    const tpl = stripHtmlComments(templateOf(raw))
    const nullable = nullableRefsOf(raw)
    const { hits, safeOptChain, bad } = judgeNullableBindings(tpl, nullable)
    totalHits += hits.length
    ok(hits.length >= 1,
      `${label}：找到 ${hits.length} 处「可空绑定」（另 ${safeOptChain} 处是 obj?.prop 自带短路，不计）；可空集合 ${nullable.size} 个：${[...nullable].join('/') || '空'}`)
    ok(bad.length === 0,
      `${label}：${hits.length} 处全部由 v-if 保住（不许 v-show、v-if 必须点名判空）`,
      bad.map((b) => `第${b.line}行 ${b.why}`).join('；'))
  }
  ok(totalHits === 5, `全仓 self-entity 面板共 5 处（供应商×2、客户×2、商品×1），实际 ${totalHits} 处`)
}

console.log('\n【2】反向自证（判据有牙）')
{
  const rel = 'pages/CustomerArchive.vue'
  const raw = read(rel)
  const fixed = stripHtmlComments(templateOf(raw))
  const nullable = nullableRefsOf(raw)
  ok(judgeNullableBindings(fixed, nullable).hits.length === 2,
    '修好的真文件里，两块 CustomFieldsPanel（全屏态 / 弹窗态）都被扫到（模板没被嵌套 </template> 截断）')
  ok(judgeNullableBindings(fixed, nullable).bad.length === 0, '修好的真文件：判据判绿')

  // 坏样本 A：把当前那行改回 v-show（事故原样）
  const asShow = fixed.replace(
    /<CustomFieldsPanel\s+v-if="([^"]*)"([^>]*:entity-id="[^"]*")/,
    (m, cond, rest) => `<CustomFieldsPanel v-show="${cond}"${rest}`)
  ok(asShow !== fixed, '坏样本 A 构造成功（确实改成了 v-show）')
  const a = judgeNullableBindings(asShow, nullable)
  ok(a.bad.length > 0, '坏样本 A（v-show）被判红', a.bad.map((b) => b.why).join('；'))

  // 坏样本 B：v-if 没点名那个对象（只判页签）
  const noName = fixed.replace(
    /<CustomFieldsPanel\s+v-if="[^"]*"([^>]*:entity-id="editTarget\.id")/,
    (m, rest) => `<CustomFieldsPanel v-if="formTab === 'settle'"${rest}`)
  ok(noName !== fixed, '坏样本 B 构造成功')
  const b = judgeNullableBindings(noName, nullable)
  ok(b.bad.length > 0, '坏样本 B（v-if 没点名 editTarget）被判红', b.bad.map((x) => x.why).join('；'))

  // 坏样本 C：v-if 点名了但在 null 上继续取属性
  const deref = fixed.replace(
    /<CustomFieldsPanel\s+v-if="[^"]*"([^>]*:entity-id="editTarget\.id")/,
    (m, rest) => `<CustomFieldsPanel v-if="editTarget.id"${rest}`)
  ok(deref !== fixed, '坏样本 C 构造成功')
  const c = judgeNullableBindings(deref, nullable)
  ok(c.bad.length > 0, '坏样本 C（v-if="editTarget.id" 自己就在 null 上求值）被判红', c.bad.map((x) => x.why).join('；'))

  // 坏样本 D：把可空对象名换成恒有值的对象（哨兵 —— 判据不该乱报）
  const benign = fixed.replace(/:entity-id="editTarget\.id"/, ':entity-id="form.id"')
  ok(judgeNullableBindings(benign, nullable).bad.length === 0,
    '对照组（非可空对象 form.id）判绿 —— 判据只盯 ref(null) 那一类，不是见.就报')
}

console.log('\n【3】通用风控：v-show 与「可空对象属性引用」同元素')
{
  const all = []
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.vue')) all.push(p)
    }
  }
  walk(SRC)
  const found = []
  let refCount = 0
  for (const f of all) {
    const raw = fs.readFileSync(f, 'utf8')
    const nullable = nullableRefsOf(raw)
    if (nullable.size === 0) continue
    refCount += nullable.size
    const tpl = stripHtmlComments(templateOf(raw))
    for (const h of scanVShowNullableRefs(tpl, nullable)) found.push({ file: path.relative(ROOT, f), ...h })
  }
  ok(found.length === 0,
    `全仓 ${all.length} 个 .vue（其中 ${refCount} 个可空 ref 声明）：0 处「v-show + 同一元素取可空对象属性」`,
    found.slice(0, 6).map((x) => `${x.file}:${x.line} ${x.attr}="${x.val}"`).join('；'))
}

/* ── 汇总 ── */
console.log('\n' + '─'.repeat(60))
for (const f of fails) console.log('  ❌ ' + f)
console.log(`  RESULT: ${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
