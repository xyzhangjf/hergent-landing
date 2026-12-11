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

/* ============================ 判据（纯函数） ============================
   抽成纯函数只有一个目的：坏样本能直接喂进来证明「这些判据有牙」。 */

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

/** ④ 无障碍与键盘：combobox / listbox / option / aria-activedescendant 全套。 */
function judgeAria (tpl, script) {
  return /role="combobox"/.test(tpl) &&
    /:aria-expanded=/.test(tpl) &&
    /:aria-controls="listId"/.test(tpl) &&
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
  ok(/typed\.value\s*=\s*false/.test(cmpScr), '每次打开把「已敲键」标记复位')
  ok(judgeIncludesMatch(cmpScr), '敲键后按「包含」匹配，且源码里没有 startsWith 前缀匹配')
}

console.log('\n【3】主题：只用本仓变量，不依赖 color-scheme')
{
  ok(judgeThemeVars(cmpCss), '弹窗底 / 描边 / 文字 / 层级全部取 var(--…)，无写死颜色、无 color-scheme')
}

console.log('\n【4】键盘与无障碍')
{
  ok(judgeAria(cmpTpl, cmpScr), 'combobox + listbox + option + aria-activedescendant + aria-expanded 齐全')
  ok(/ArrowDown/.test(cmpScr) && /ArrowUp/.test(cmpScr), '上下键移动高亮')
  ok(/k\s*===\s*'Escape'/.test(cmpScr) && /stopPropagation\s*\(/.test(cmpScr), 'Esc 只关下拉并阻断冒泡（不连带关模态）')
  ok(judgeEnterNoSubmit(cmpScr), '回车选中候选时 preventDefault（不触发表单提交）')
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
