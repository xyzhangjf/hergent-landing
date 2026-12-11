/* ============================================================================
   契约：候选输入框（SuggestInput）—— 「聚焦即全量 / 自由输入不被削 / 弹窗归我们」。

   背景（2026-12-11，用户在真机上报的两个 P1）：
     ① 新建商品 → 包装单位页签 → 「小单位」下拉只有「件」一条；
     ② 浅色模式下这个下拉弹窗是**黑底**。
   同一处根因：用的是原生 `<datalist>`。
     · 它的过滤是浏览器固有行为（Chrome 按输入框当前值做过滤）⇒ 小单位默认值「件」
       一进框，聚焦后候选只剩「件」。接口本身 200 / 10 条 / 名字全对，**不是没数据**。
     · 它的弹窗是浏览器私有 UI，CSS 与主题变量都够不到 ⇒ 按操作系统深色模式渲染。
   结论：换自绘候选列表。本契约就是把「换了以后不许退化回原生 / 不许丢自由输入」
   这几件事钉住。

   🔴 本契约**只管行为与来源**，不管好看不好看。
   ⚠️ 扫描纪律：
     · 断言前**先剥 HTML 注释** —— 本仓注释里写满了被禁写法本身（`<datalist>`、
       `startsWith`、`background:#000`），不剥会把文档判成违规（v664/v671 同族）。
     · 一律用 Node 正则（本机 shell `grep "A\|B"` 会静默失效）。
     · 坏样本**只在内存里改字符串**，不落盘 ⇒ 不会污染工作区（v1025 那套是落盘后还原，
       这里没必要冒险）。
   ========================================================================== */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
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
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex')

/** 剥 HTML 注释（保留行数，便于定位；注释里的反面教材不算实现）。 */
function stripHtmlComments (s) {
  return s.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
}
/** 剥 JS 块注释与行注释（注释里大量出现 `startsWith` / `trim` 这类被禁字样的讲解）。 */
function stripJsComments (s) {
  return s
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(Math.max(0, m.length - p1.length)))
}
/** 取 <template> / <script> / <style> 三段。 */
function part (src, tag) {
  const m = src.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`))
  return m ? m[1] : ''
}
/** 剥 CSS 注释（组件样式注释里就写着 `color-scheme` 这个反面教材，
 *  不剥会把"讲解为什么不用它"判成"用了它"——v664/v671 同族教训）。 */
function stripCssComments (s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
}

const CMP_REL = 'components/SuggestInput.vue'
const MODAL_REL = 'components/product/ProductEditModal.vue'
const cmpRaw = read(CMP_REL)
const modalRaw = read(MODAL_REL)
const md5Cmp0 = md5(cmpRaw)
const md5Modal0 = md5(modalRaw)

const cmp = stripJsComments(stripHtmlComments(cmpRaw))
const cmpTpl = stripHtmlComments(part(cmpRaw, 'template'))
const cmpCss = stripCssComments(part(cmpRaw, 'style'))
const cmpScr = stripJsComments(part(cmpRaw, 'script'))
/* 令牌定义在 variables.css 里 —— 引用一个「没定义过」的变量不会报错，只会静默失效
   （层级退回 auto ⇒ 浮层被页面元素压住）。所以契约要亲自读一次那份文件。 */
const CSS_VARS = stripCssComments(read('styles/variables.css'))

/* ============================ 判据（纯函数） ============================
   抽成纯函数只有一个目的：坏样本能直接喂进来证明「这些判据有牙」。 */

/** 用花括号配平切出某个 `function name (...) { ... }` 的**函数体**。
 *  🔴 QA 教训：全文 `grep typed.value = false` 会被注释、别的函数、甚至输入框默认值误命中，
 *     变异删掉 openPanel 里那一行也照样全绿。所有「位置敏感」的判据都必须先切函数体。 */
function fnBody (script, name) {
  const i = script.search(new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*\\{`))
  if (i < 0) return ''
  const start = script.indexOf('{', i)
  let depth = 0
  for (let j = start; j < script.length; j++) {
    const c = script[j]
    if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) return script.slice(start + 1, j)
    }
  }
  return ''
}

/** ① 聚焦时**无条件**给全量候选：必须有 `typed` 闸门，且未敲键时原样返回全量池。 */
function judgeFocusShowsAll (script) {
  if (!/typed\s*=\s*ref\(\s*false\s*\)/.test(script)) return false
  if (!/function\s+openPanel\s*\(/.test(script)) return false
  const m = script.match(/const\s+filtered\s*=\s*computed\([\s\S]*?\)\s*\n/)
  if (!m) return false
  const body = m[0]
  const gate = /if\s*\(\s*!\s*typed\.value[\s\S]{0,40}\)\s*return\s+opts\.value/.test(body)
  return gate
}

/** ①b **行为级**：把 `openPanel` 的函数体真跑一遍，要求它把 `typed` 按回 false。
 *  比静态 grep 硬：删掉那一行，`typed` 会保持 true —— 正是「聚焦又只剩 1 条」的变异。 */
function judgeOpenPanelResetsTyped (script) {
  const body = fnBody(script, 'openPanel')
  if (!body) return false
  const open = { value: false }
  const typed = { value: true }       // 故意先当它是「已经敲过字」的状态
  const idx = { value: 5 }
  let placeCalled = 0
  try {
    // eslint-disable-next-line no-new-func
    const run = new Function('open', 'typed', 'idx', 'passThrough', 'place', body)
    run(open, typed, idx, false, () => { placeCalled += 1 })
  } catch (e) {
    return false
  }
  return open.value === true && typed.value === false && idx.value === -1 && placeCalled === 1
}

/** ② 输入后按「包含」匹配，不是前缀（前缀正是原生 datalist 的病）。 */
function judgeIncludesMatch (script) {
  const m = script.match(/const\s+filtered\s*=\s*computed\([\s\S]*?\)\s*\n/)
  if (!m) return false
  const body = m[0]
  if (/\.startsWith\s*\(/.test(body)) return false
  return /\.includes\s*\(\s*query\.value\s*\)/.test(body)
}

/** ③ 主题只走本仓变量：弹窗底色 / 描边 / 文字都必须是 var(--…)，且不依赖 color-scheme。 */
function judgeThemeVars (css) {
  if (!/\.si-pop\s*\{[\s\S]*?\}/.test(css)) return false
  const pop = css.match(/\.si-pop\s*\{([\s\S]*?)\}/)[1]
  const need = [
    /background\s*:\s*var\(--bg\b/,
    /border\s*:\s*[^;]*var\(--bd\b/,
    /color\s*:\s*var\(--t1\b/,
    /z-index\s*:\s*var\(--z-sug-pop\b/,
  ]
  if (!need.every((re) => re.test(pop))) return false
  // 🔴 不许依赖 color-scheme：本仓 :root 恒 light，依赖它等于把黑底问题重新交回浏览器
  if (/color-scheme/.test(css)) return false
  // 写死颜色的声明 = 深色主题下必然错一个（背景用 var 但描边写死这类也要拦住）
  if (/(?:^|[;{\s])background\s*:\s*#[0-9a-fA-F]{3,8}/.test(css)) return false
  if (/(?:^|[;{\s])color\s*:\s*#[0-9a-fA-F]{3,8}/.test(css)) return false
  return true
}

/** ④ 无障碍与键盘：combobox / listbox / option / aria-activedescendant 全套。
 *  ⚠️ `aria-controls` 必须**跟着 open 走**（收起时不指向不存在的节点 = 悬空引用）。 */
function judgeAria (tpl, script) {
  return /role="combobox"/.test(tpl) &&
    /:aria-expanded=/.test(tpl) &&
    /:aria-controls="[^"]*\blistId\b[^"]*"/.test(tpl) &&
    /:aria-controls="[^"]*\bopen\b[^"]*"/.test(tpl) &&
    /:aria-activedescendant="activeDescendant"/.test(tpl) &&
    /role="listbox"/.test(tpl) &&
    /role="option"/.test(tpl) &&
    /:aria-selected=/.test(tpl) &&
    /const\s+activeDescendant\s*=\s*computed/.test(script)
}

/** ⑤ 回车选候选时不许把回车继续传给表单（否则顺手提交 / 关闭模态）。 */
function judgeEnterNoSubmit (script) {
  const m = script.match(/if\s*\(\s*k\s*===\s*'Enter'\s*\)\s*\{([\s\S]*?)\n  \}/)
  if (!m) return false
  const body = m[1]
  return /preventDefault\s*\(/.test(body) && /pick\s*\(/.test(body)
}

/** ⑤b 回车那个 `if` 的**条件本身**：必须同时要求「面板开着」与「有高亮项」。
 *  🔴 QA 变异 M5b 的教训：只看函数体里有没有 preventDefault，把条件改成「只要 open 就吞」
 *     照样全绿 —— 而那会让整页回车都提交不了（连没开面板、没高亮的正常回车也吞掉）。 */
function judgeEnterGuardCond (script) {
  const m = script.match(/k\s*===\s*'Enter'[\s\S]{0,120}?if\s*\(([^)]*)\)\s*\{/)
  if (!m) return false
  const cond = m[1]
  return /\bopen\.value\b/.test(cond) && /idx\.value\s*>=\s*0/.test(cond)
}

/** ⑧ 浮层挡住别的控件时不许替用户选：必须有 pointerdown 探查 + 让路还原 + pick 放行标记。 */
function judgePassThrough (tpl, script) {
  if (!/@pointerdown="onPanelPointerDown"/.test(tpl)) return false
  const probe = fnBody(script, 'elementUnder')
  if (!probe) return false
  // 让路与还原必须在同一个同步块里（跨 await 就会漏掉这次点击）
  if (!/pointerEvents\s*=\s*'none'/.test(probe)) return false
  if (!/pointerEvents\s*=\s*(?:prev|'')/.test(probe)) return false
  // 改完 style 必须强制一次样式刷新，否则 elementFromPoint 可能仍命中浮层自己（实测踩过）
  if (!/void\s+el\.offset(?:Height|Width)/.test(probe)) return false
  if (/await\s/.test(probe)) return false
  if (!/document\.elementFromPoint\s*\(/.test(probe)) return false
  const body = fnBody(script, 'onPanelPointerDown')
  if (!body) return false
  if (!/elementUnder\s*\(/.test(body)) return false
  // 判定顺序：底下的控件优先 —— 命中控件就 close 后 return，绝不走到 pick
  if (!/ctl\s*&&\s*ctl\s*!==\s*inpEl\.value/.test(body)) return false
  if (!/passThrough\s*=\s*true/.test(body)) return false
  // 文本框类还必须拦掉按下的默认动作，否则焦点会被默认动作抢回原控件（真机实测）
  if (!/preventDefault\s*\(/.test(body)) return false
  if (!/TEXTUAL_SEL/.test(body)) return false
  // pick 必须认这个一次性标记
  const p = fnBody(script, 'pick')
  return /if\s*\(passThrough\)/.test(p)
}

/** ⑨ 层级令牌必须**真的定义过**（不是只被引用）：引用一个没定义的变量 = 静默失效。 */
function judgeZTokenDefined (cssVars) {
  return /--z-sug-pop\s*:\s*\d+/.test(cssVars)
}

/** ⑩ 模板里不许再给候选项加一层 `includes` 过滤（问题 1 换个姿势复发）。 */
function judgeNoTemplateRefilter (tpl) {
  return !/v-(?:show|if)\s*=\s*"[^"]*includes\s*\(/.test(tpl)
}

/** ⑥ 自由输入不被削：输入即原样上抛，不许 trim / 截断 / 改写。 */
function judgeFreeInput (script) {
  if (!/emit\('update:modelValue',\s*e\.target\.value\)/.test(script)) return false
  if (/e\.target\.value\.trim\s*\(/.test(script)) return false
  return true
}

/** ⑦ 空态三种可分：正在读 / 读取失败 / 没有数据 / 没有匹配 —— 四句各不相同且中文无英文缩写。 */
function judgeEmptyStates (script) {
  const pick = (name) => {
    const m = script.match(new RegExp(`${name}\\s*:\\s*\\{\\s*type:\\s*String,\\s*default:\\s*'([^']*)'`))
    return m ? m[1] : ''
  }
  const t = ['emptyText', 'errorText', 'noMatchText', 'loadingText'].map(pick)
  if (t.some((x) => !x)) return false
  if (new Set(t).size !== 4) return false
  // 界面文案禁英文缩写：默认文案里不许出现连续 2 个以上拉丁字母
  if (t.some((x) => /[A-Za-z]{2,}/.test(x))) return false
  return /if\s*\(props\.loading\)/.test(script) && /if\s*\(props\.loadError\)/.test(script)
}

/* ============================== 判据执行 ============================== */

console.log('\n【1】组件骨架：浮层逃出裁切 + 贴输入框定位')
{
  ok(fs.existsSync(path.join(SRC, CMP_REL)), '组件文件存在：src/' + CMP_REL)
  ok(/<Teleport\s+to="body">/.test(cmpTpl), '浮层 Teleport 到 body（逃出模态滚动容器 / overflow:hidden）')
  ok(/position\s*:\s*fixed/.test(cmpCss), '浮层 position:fixed（坐标按输入框 rect 现算）')
  ok(/getBoundingClientRect\s*\(/.test(cmpScr), '定位读输入框 getBoundingClientRect()')
  ok(/--z-sug-pop/.test(cmpCss), '层级取本仓语义档 --z-sug-pop（与商品名建议浮层同档）')
  ok(/addEventListener\('scroll',\s*onWinScroll,\s*true\)/.test(cmpScr), '监听滚动用 capture（模态内滚动容器不冒泡到 window）')
}

console.log('\n【2】聚焦即全量（用户报的「只有件」的正面判据）')
{
  ok(judgeFocusShowsAll(cmpScr), '未敲键时不按输入框既有值过滤，直接返回全量候选')
  ok(judgeOpenPanelResetsTyped(cmpScr), '行为级：把 openPanel 真跑一遍，`typed` 被打回 false（删掉那行即判红）')
  ok(judgeIncludesMatch(cmpScr), '敲键后按「包含」匹配，且源码里没有 startsWith 前缀匹配')
  ok(judgeNoTemplateRefilter(cmpTpl), '模板里没有给候选项再加一层 includes 过滤（v-show / v-if）')
}

console.log('\n【3】主题：只用本仓变量，不依赖 color-scheme')
{
  ok(judgeThemeVars(cmpCss), '弹窗底 / 描边 / 文字 / 层级全部取 var(--…)，无写死颜色、无 color-scheme')
  ok(judgeZTokenDefined(CSS_VARS), '--z-sug-pop 在 variables.css 里**真有定义**（不是只被引用）')
}

console.log('\n【4】键盘与无障碍')
{
  ok(judgeAria(cmpTpl, cmpScr), 'combobox + listbox + option + aria-activedescendant + aria-expanded 齐全')
  ok(/:aria-controls="[^"]*\bopen\b[^"]*"/.test(cmpTpl), '收起时不渲染 aria-controls（避免悬空引用）')
  ok(/<ul\s+:id="listId"/.test(cmpTpl), 'listbox 容器始终渲染 ⇒ 打开状态下 id 一定存在（空态也不悬空）')
  ok(/ArrowDown/.test(cmpScr) && /ArrowUp/.test(cmpScr), '上下键移动高亮')
  ok(/k\s*===\s*'Escape'/.test(cmpScr) && /stopPropagation\s*\(/.test(cmpScr), 'Esc 只关下拉并阻断冒泡（不连带关模态）')
  ok(judgeEnterNoSubmit(cmpScr), '回车选中候选时 preventDefault（不触发表单提交）')
  ok(judgeEnterGuardCond(cmpScr), '回车判定条件同时要求「面板开着」与「有高亮项」（M5b：只要 open 就吞 → 判红）')
}

console.log('\n【5】自由输入不许被削')
{
  ok(judgeFreeInput(cmpScr), '输入原样上抛，源码里没有对输入值 trim / 改写')
  ok(/@mousedown\.prevent="pick\(v\)"/.test(cmpTpl), '候选用 mousedown.prevent（否则 click 前已 blur，点上去没反应）')
  ok(/emit\('pick', v\)/.test(cmpScr), '选中额外上报 pick 事件（宿主页可联动）')
}

console.log('\n【6】空态文案：三种「没有」必须说清，且中文无英文缩写')
{
  ok(judgeEmptyStates(cmpScr), '正在读取 / 读取失败 / 没有数据 / 没有匹配 四句互不相同且无拉丁字母缩写')
}

console.log('\n【6b】浮层不许替用户做决定（QA 2026-12-11：点中单位却改了小单位）')
{
  ok(judgePassThrough(cmpTpl, cmpScr), 'pointerdown 先探查浮层底下是什么：命中的是别的可聚焦控件就交还焦点、不取候选')
}

console.log('\n【7】接入点：只动这一页的三档单位名')
{
  const modalTpl = stripHtmlComments(part(modalRaw, 'template'))
  const n = (modalTpl.match(/<SuggestInput\b/g) || []).length
  ok(n === 3, 'ProductEditModal 恰好 3 个 SuggestInput（小 / 中 / 大单位）', '实际 ' + n)
  ok(/v-model="editForm\.unit"/.test(modalTpl) &&
     /v-model="editForm\.medium_unit"/.test(modalTpl) &&
     /v-model="editForm\.large_unit"/.test(modalTpl), '三个绑定字段与改造前逐字一致')
  ok(!/<datalist\b/.test(modalTpl), '模板里已无 <datalist>（注释里提到不算，已剥）')
  ok(!/list="pa-unit-suggest"/.test(modalTpl), '无残留的 list="pa-unit-suggest" 引用')
  ok(/const unitSuggestError = ref\(false\)/.test(modalRaw), '读取失败状态单独立了一个 ref（不再静默清空）')
  ok(/:load-error="unitSuggestError"/.test(modalTpl), '失败状态已接到组件上（否则面板会把"没读到"说成"没有单位"）')
  ok(/f\.unit = '件'/.test(modalRaw), '小单位默认值「件」保留（经销商习惯，靠"聚焦即全量"化解过滤问题）')
}

console.log('\n【8】范围守卫：其余 8 处 datalist 原样不动')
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
  let cnt = 0
  for (const f of all) {
    const t = stripHtmlComments(fs.readFileSync(f, 'utf8'))
    cnt += (t.match(/<datalist\b/g) || []).length
  }
  ok(cnt === 8, '全站仍有 8 处 datalist（本轮只迁包装单位，其余不许顺手动）', '实际 ' + cnt)
}

console.log('\n【9】坏样本自证（判据有牙）')
{
  // A：把「未敲键返回全量」的闸门去掉 ⇒ 退回原生 datalist 的按值过滤
  const badA = cmpScr.replace(/if\s*\(!\s*typed\.value\s*\|\|\s*!query\.value\)\s*return\s+opts\.value/, '')
  ok(badA !== cmpScr, '坏样本 A 确实被改动（mutator 打空即视为失败）')
  ok(judgeFocusShowsAll(badA) === false, '坏样本 A：去掉 typed 闸门 → 判据 ② 判红')

  // B：把「包含」改成「前缀」
  const badB = cmpScr.replace('v.toLowerCase().includes(query.value)', 'v.toLowerCase().startsWith(query.value)')
  ok(badB !== cmpScr, '坏样本 B 确实被改动')
  ok(judgeIncludesMatch(badB) === false, '坏样本 B：改回前缀匹配 → 判据 ② 判红')

  // C：把弹窗底色写死（浅色下就会跟着系统深色变成黑底那类问题的镜像）
  const badC = cmpCss.replace(/background:\s*var\(--bg\)/, 'background:#000')
  ok(badC !== cmpCss, '坏样本 C 确实被改动', 'mutator 与源码写法脱节（令牌写法变了就同步改这里）')
  ok(judgeThemeVars(badC) === false, '坏样本 C：底色写死 #000 → 判据 ③ 判红')

  // D：回车不拦默认行为
  const badD = cmpScr.replace(/e\.preventDefault\(\)\n(\s*)e\.stopPropagation\(\)\n(\s*)pick/, 'pick')
  ok(badD !== cmpScr, '坏样本 D 确实被改动')
  ok(judgeEnterNoSubmit(badD) === false, '坏样本 D：回车不 preventDefault → 判据 ⑤ 判红')

  // E：静默 trim 用户输入
  const badE = cmpScr.replace("emit('update:modelValue', e.target.value)", "emit('update:modelValue', e.target.value.trim())")
  ok(badE !== cmpScr, '坏样本 E 确实被改动')
  ok(judgeFreeInput(badE) === false, '坏样本 E：静默 trim → 判据 ⑥ 判红')

  // F：空态文案塞英文缩写
  const badF = cmpScr.replace("default: '暂无可选项，可直接输入'", "default: '暂无可选项 Empty'")
  ok(badF !== cmpScr, '坏样本 F 确实被改动')
  ok(judgeEmptyStates(badF) === false, '坏样本 F：空态文案带 Empty → 判据 ⑦ 判红')

  /* ---- 下面四个变异照抄 QA 的 M1 / M3 / M4 / M5b（原先它们全绿通过） ---- */

  // G（QA M1）：删掉 openPanel 里的 `typed.value = false` ⇒ 聚焦又只剩 1 条
  const badG = cmpScr.replace('  typed.value = false\n', '')
  ok(badG !== cmpScr, '坏样本 G（M1）确实被改动')
  ok(judgeOpenPanelResetsTyped(badG) === false, '坏样本 G（M1）：删掉 typed 复位 → ①b 行为级判红')

  // H（QA M3）：模板给候选项再加一层 includes 过滤 ⇒ 问题 1 换个姿势复发
  const badH = cmpTpl.replace('<li\n            v-for="(v, i) in filtered"', '<li v-show="v.includes(\'\')"\n            v-for="(v, i) in filtered"')
  ok(badH !== cmpTpl, '坏样本 H（M3）确实被改动', 'mutator 与模板写法脱节（换行/缩进变了就同步改这里）')
  ok(judgeNoTemplateRefilter(badH) === false, '坏样本 H（M3）：模板二次过滤 → 判据 ⑩ 判红')

  // I（QA M4）：variables.css 里删掉 --z-sug-pop 定义 ⇒ 层级静默失效
  const badI = CSS_VARS.replace(/--z-sug-pop\s*:\s*\d+;/, '')
  ok(badI !== CSS_VARS, '坏样本 I（M4）确实被改动')
  ok(judgeZTokenDefined(badI) === false, '坏样本 I（M4）：删掉层级令牌定义 → 判据 ⑨ 判红')

  // J（QA M5b）：回车条件改成「只要 open 就吞」⇒ 整页按回车都存不了盘
  const badJ = cmpScr.replace('if (open.value && idx.value >= 0 && filtered.value[idx.value] != null) {', 'if (open.value) {')
  ok(badJ !== cmpScr, '坏样本 J（M5b）确实被改动')
  ok(judgeEnterGuardCond(badJ) === false, '坏样本 J（M5b）：回车条件只剩 open → 判据 ⑤b 判红')

  // K：删掉 pointerdown 探查 ⇒「点中单位却改了小单位」复发
  const badK = cmpTpl.replace('        @pointerdown="onPanelPointerDown"\n', '')
  ok(badK !== cmpTpl, '坏样本 K 确实被改动')
  ok(judgePassThrough(badK, cmpScr) === false, '坏样本 K：去掉 pointerdown 探查 → 判据 ⑧ 判红')

  // L：pick 不再认「放行」标记 ⇒ 浮层仍会把候选写进值里
  const badL = cmpScr.replace(/  if \(passThrough\) \{ passThrough = false; return \}\n/, '')
  ok(badL !== cmpScr, '坏样本 L 确实被改动')
  ok(judgePassThrough(cmpTpl, badL) === false, '坏样本 L：pick 不认放行标记 → 判据 ⑧ 判红')

  // M：不拦按下的默认动作 ⇒ 焦点被默认动作抢回原控件（真机实测过的那个半成品）
  const badM = cmpScr.replace(/\s*if \(typeof ctl\.matches === 'function' && ctl\.matches\(TEXTUAL_SEL\)\) e\.preventDefault\(\)\n/, '\n')
  ok(badM !== cmpScr, '坏样本 M 确实被改动')
  ok(judgePassThrough(cmpTpl, badM) === false, '坏样本 M：不拦默认动作 → 判据 ⑧ 判红')

  // N：让路后不刷样式 ⇒ 探针仍命中浮层自己，判定永远走不到「底下是控件」
  const badN = cmpScr.replace('  void el.offsetHeight\n', '')
  ok(badN !== cmpScr, '坏样本 N 确实被改动')
  ok(judgePassThrough(cmpTpl, badN) === false, '坏样本 N：不强制样式刷新 → 判据 ⑧ 判红')
}

console.log('\n【10】收尾：源码未被本测试污染')
{
  ok(md5(read(CMP_REL)) === md5Cmp0, 'SuggestInput.vue 未被改动')
  ok(md5(read(MODAL_REL)) === md5Modal0, 'ProductEditModal.vue 未被改动')
}

console.log('\n' + '-'.repeat(66))
console.log(`  通过 ${pass} 条，失败 ${fail} 条`)
if (fail) console.log('  失败项：\n   - ' + fails.join('\n   - '))
console.log('-'.repeat(66))
process.exit(fail === 0 ? 0 : 1)
