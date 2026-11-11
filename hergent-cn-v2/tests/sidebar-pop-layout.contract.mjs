/* v850 契约：侧栏弹窗**版式**两处判据钉死。
 *
 * 报障（2026-11-11，老板实看弹窗）：
 *   ① 「进销存的创建按钮跟它前面的字段间距是否过宽」—— 实测确实偏宽，但根因不是 gap：
 *      `.sb-pop-col{flex:1 1 auto}` 会把 `_placePop` 按视口算出的 `maxWidth` 全部吃满。
 *      弹窗一出现「最近打开」行就从 671px 撑到 791px，4 列各涨 30px，
 *      名字→「创建」的空白 14px → 44~70px。改成 `flex:0 1 auto` 后回到 14~40px 且不再抖动。
 *   ② 「圆点应该在『创建』按钮后面，而不是在前面」—— 旧版 `<i class="sb-pop-dot">`
 *      挂在 `.sb-pop-item` 里 + `margin-left:auto` ⇒ 被顶到条目链接右端，
 *      恰好落在「创建」按钮**左侧 4px**。现在排在整行最末，靠 DOM 顺序定位。
 *
 * 🔴 为什么是静态契约：这两处都是「构建通过、页面不报错、只有眼睛看得出」的形态，
 *    行为级测不出来；且注释里会复述旧写法（假红），必须只切代码段判、不扫整文件。
 *    v849 的**身份判据**（isTabOpen / entryMatches）一字未动，本契约额外确认它没被带坏。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SHELL = path.join(ROOT, 'src/components/Shell.vue')

let pass = 0, failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) { pass++; console.log('  ✅ ' + label) }
  else { failed++; console.log('  ❌ ' + label + (extra ? '  → ' + extra : '')) }
}

/* ── 只取 <template> 与 <style> 的代码段，注释里的旧写法不算数 ───────────── */
function stripComments (s) {
  let out = '', mode = 'code', quote = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i], d = s[i + 1] || ''
    if (mode === 'code') {
      if (c === '<' && d === '!') { /* HTML 注释 */ mode = 'html'; i++; continue }
      if (c === '/' && d === '*') { mode = 'block'; i++; continue }
      if (c === '/' && d === '/') { mode = 'line'; i++; continue }
      if (c === '"' || c === "'" || c === '`') { mode = 'str'; quote = c; out += c; continue }
      out += c
    } else if (mode === 'html') { if (c === '-' && d === '-' && s[i + 2] === '>') { mode = 'code'; i += 2 } } else if (mode === 'block') { if (c === '*' && d === '/') { mode = 'code'; i++ } } else if (mode === 'line') { if (c === '\n') { mode = 'code'; out += '\n' } } else if (mode === 'str') {
      if (c === '\\') { out += c + d; i++; continue }
      if (c === quote) mode = 'code'
      out += c
    }
  }
  return out
}

function cssRule (src, selector) {
  const at = src.indexOf(selector + '{')
  if (at < 0) return ''
  const end = src.indexOf('}', at)
  return src.slice(at, end + 1)
}

function guard (shell) {
  const bad = []
  const has = (cond, label) => { if (!cond) bad.push(label) }
  const tpl = stripComments(shell.slice(shell.indexOf('<template>'), shell.indexOf('</template>')))

  const iItem = tpl.indexOf('class="sb-pop-item"')
  const iNew = tpl.indexOf('class="sb-pop-new"')
  const iDot = tpl.indexOf('class="sb-pop-dot"')
  const iItemEnd = iItem >= 0 ? tpl.indexOf('</router-link>', iItem) : -1
  const iNewEnd = iNew >= 0 ? tpl.indexOf('</router-link>', iNew) : -1

  has(iItem >= 0 && iNew >= 0 && iDot >= 0, '三个元素都在模板里')
  has(iItemEnd > 0 && !tpl.slice(iItem, iItemEnd).includes('sb-pop-dot'),
    '圆点不许挂在条目链接 .sb-pop-item 内部')
  has(iDot > iNewEnd && iNewEnd > 0, '圆点必须排在「创建」按钮之后')
  has(tpl.includes('v-if="isTabOpen(x)"'), 'v849 身份判据 isTabOpen(x) 未被带坏')
  has(!tpl.includes('isTabOpen(x.path)'), '不许退回只比 path 的旧判据')

  const dotCss = cssRule(shell, '.sb-pop-dot')
  const colCss = cssRule(shell, '.sb-pop-col')
  has(dotCss.length > 0 && !dotCss.includes('margin-left:auto'),
    '圆点不许再用 margin-left:auto 顶到条目链接右端')
  has(/flex:\s*0 1 auto/.test(colCss), '列宽不许 grow（flex:0 1 auto）')
  has(!/flex:\s*1 1 auto/.test(colCss), '不许退回 flex:1 1 auto')
  has(/min-width:124px/.test(colCss) && /max-width:240px/.test(colCss),
    '窄屏折行保底 / 列宽上限不变')
  return bad
}

console.log('══ v850 侧栏弹窗版式契约（圆点在「创建」后 + 列宽不 grow）══')
const shell = fs.readFileSync(SHELL, 'utf8')

console.log('\n① 真身护栏')
const gb = guard(shell)
ok(gb.length === 0, '真身护栏全绿', gb.join('；'))

console.log('\n② 坏样本自证（只打印 ✅ 的护栏等于没有护栏）')
const mutations = [
  ['圆点挪回条目链接内部', (s) => s.replace(
    '<span>{{ x.name }}</span></router-link>',
    '<span>{{ x.name }}</span><i v-if="isTabOpen(x)" class="sb-pop-dot"></i></router-link>')],
  ['列宽退回 flex:1 1 auto', (s) => s.replace('.sb-pop-col{flex:0 1 auto;', '.sb-pop-col{flex:1 1 auto;')],
  ['圆点重新加 margin-left:auto', (s) => s.replace('.sb-pop-dot{width:5px;', '.sb-pop-dot{margin-left:auto;width:5px;')],
  ['身份判据退回只比 path', (s) => s.replace('v-if="isTabOpen(x)"', 'v-if="isTabOpen(x.path)"')],
]
for (const [label, mutate] of mutations) {
  const s2 = mutate(shell)
  ok(s2 !== shell && guard(s2).length > 0, '坏样本必须被抓：' + label)
}

console.log('\n③ 模板仍可编译（防改坏标签配对）')
try {
  const { parse, compileTemplate } = await import('@vue/compiler-sfc')
  const desc = parse(shell).descriptor
  const res = compileTemplate({ source: desc.template.content, filename: 'Shell.vue', id: 'v850' })
  ok((res.errors || []).length === 0, 'SFC 模板编译零错误',
    (res.errors || []).map(e => String(e)).join(' | ').slice(0, 200))
} catch (e) {
  ok(false, 'SFC 模板编译零错误', String(e && e.message || e).slice(0, 200))
}

console.log(`\n══ RESULT: ${pass} 通过 / ${failed} 失败 ══`)
process.exit(failed === 0 ? 0 : 1)
