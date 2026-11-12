/* v850/v851 契约：侧栏弹窗**版式**判据钉死，覆盖全部 11 个职能区。
 *
 * 报障链路（2026-11-11，老板实看弹窗）：
 *   v850 ① 「进销存的创建按钮跟它前面的字段间距是否过宽」—— 根因不是 gap：
 *        `.sb-pop-col{flex:1 1 auto}` 把 `_placePop` 的 maxWidth 吃满，出现「最近打开」
 *        后弹窗 671→791px、名字→创建空白 14→44~70px。改成 `flex:0 1 auto` 回到 14~40px。
 *     ② 「圆点应该在『创建』按钮后面」—— 旧版挂在 `.sb-pop-item` 内 + `margin-left:auto`
 *        ⇒ 被顶到链接右端，恰在「创建」左侧 4px。改成排整行最末。
 *   v851 ③ 全量排查 11 个区，发现两处**所有区共有**的残留：
 *      · 「最近打开」chip 行与列同级 ⇒ 弹窗按 max-content 定宽，再 +364px（列宽不变）
 *        ⇒ 右侧一大片空白；数据报表等超宽区还会顶到 maxWidth。修法：列包进
 *        `.sb-pop-body`、`.sb-pop` 改 block、chip 行 `width:auto`。
 *      · v855 下线 2 个空态入口后共 163 个；其中只有 7 条带「创建」、3 条带「明细」，
 *        其余 **153 条**没有常驻右侧
 *        按钮；`.sb-pop-item{flex:1}`
 *        把行末圆点甩到列右端，名字→圆点 14~110px（数据报表最远）。修法：按
 *        `rowTail()` 分两处渲染 —— 有按钮排按钮后，没按钮紧贴名字。
 *
 * 🔴 为什么是静态契约：这几处都「构建通过、页面不报错、只有眼睛看得出」，行为级测不出来；
 *    且注释里会复述旧写法（假红），必须只切代码段判、不扫整文件。
 *    真机像素由 `.workbuddy/stage9/v851-all-areas-probe.mjs` / `v851-ab-probe.mjs` 覆盖。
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

/* ── 只取代码段，注释里的旧写法不算数 ───────────────────────────────────── */
function stripComments (s) {
  let out = '', mode = 'code', quote = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i], d = s[i + 1] || ''
    if (mode === 'code') {
      if (c === '<' && d === '!') { mode = 'html'; i++; continue }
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
  return src.slice(at, src.indexOf('}', at) + 1)
}

function guard (shell) {
  const bad = []
  const has = (cond, label) => { if (!cond) bad.push(label) }
  const tpl = stripComments(shell.slice(shell.indexOf('<template>'), shell.indexOf('</template>')))
  const script = stripComments(shell.slice(shell.indexOf('<script setup>'), shell.lastIndexOf('</script>')))

  /* ① 圆点两分支（v850 + v851） */
  const iItem = tpl.indexOf('class="sb-pop-item"')
  const iNew = tpl.indexOf('class="sb-pop-new"')
  const iItemEnd = iItem >= 0 ? tpl.indexOf('</router-link>', iItem) : -1
  const iNewEnd = iNew >= 0 ? tpl.indexOf('</router-link>', iNew) : -1
  const iInline = tpl.indexOf('v-if="isTabOpen(x) && !rowTail(x)"')
  const iTail = tpl.indexOf('v-if="isTabOpen(x) && rowTail(x)"')
  has(iItem >= 0 && iNew >= 0, '条目链接与「创建」按钮都在模板里')
  has(iInline > iItem && iInline < iItemEnd,
    '无按钮行的圆点必须挂在条目链接内、紧跟名字（否则被 flex:1 甩到列右端）')
  has(iTail > iNewEnd && iNewEnd > 0, '有按钮行的圆点必须排在「创建」按钮之后')
  has(iInline >= 0 && iTail > iInline, '两个圆点分支都在且顺序正确')
  has(!/v-if="isTabOpen\(x\)"/.test(tpl), '不许出现无条件圆点（一行会出两个点或退回旧形态）')
  has(tpl.includes('isTabOpen(x) && !rowTail(x)') && tpl.includes('isTabOpen(x) && rowTail(x)'),
    '两分支必须互斥（!rowTail / rowTail）')
  has(!tpl.includes('isTabOpen(x.path)'), 'v849 身份判据不许退回只比 path')
  has(script.includes('function rowTail(x)') && /x\.create \|\| x\.drill/.test(script),
    'rowTail 判据存在且只看静态 create / drill')
  const rt = (script.match(/function rowTail\(x\)\s*\{[^}]*\}/) || [''])[0]
  has(rt.length > 0 && !/badgeOf\(x\)/.test(rt),
    'rowTail 不许把动态徽标算进去（会让圆点位置跳动）')

  /* ② 全部区共用一套行模板 ⇒ 不存在「某个区漏改」 */
  has((tpl.match(/class="sb-pop-row"/g) || []).length === 1,
    '所有区共用唯一一套行模板（11 个区一并覆盖）')
  has((tpl.match(/class="sb-pop-col"/g) || []).length === 1,
    '所有区共用唯一一套列模板')

  /* ③ 弹窗宽度只由列决定（v851） */
  /* 🔴 必须先剥注释：正文注释里写过 `.sb-pop{overflow-y:auto}` 这种片段、且 CSS 规则内
     也复述了旧写法 `width:100%` —— 直接对原文切片会取错规则 / 把注释当代码（假红）。 */
  const css = stripComments(shell)
  const popCss = cssRule(css, '.sb-pop')
  const bodyCss = cssRule(css, '.sb-pop-body')
  const recentCss = cssRule(css, '.sb-pop-recent')
  const colCss = cssRule(css, '.sb-pop-col')
  const dotCss = cssRule(css, '.sb-pop-dot')
  has(/display:block/.test(popCss), '.sb-pop 必须是 block（chip 行不再参与定宽）')
  has(!/flex-wrap/.test(popCss), 'flex-wrap 已从 .sb-pop 移走')
  has(/display:flex/.test(bodyCss) && /flex-wrap:wrap/.test(bodyCss),
    '列容器 .sb-pop-body 承接 flex + flex-wrap（窄屏折行不变）')
  const iRecent = tpl.indexOf('class="sb-pop-recent"')
  const iBody = tpl.indexOf('class="sb-pop-body"')
  const iCol = tpl.indexOf('class="sb-pop-col"')
  has(iRecent >= 0 && iBody > iRecent && iCol > iBody,
    '「最近打开」在 body 之外、列在 body 之内')
  /* 按声明逐条判，别用 /width:100%/ —— 它会命中合法的 `min-width:100%`（假红）。 */
  const recentDecls = (recentCss.match(/\{([^}]*)\}/) || ['', ''])[1].split(';').map(s => s.trim())
  has(recentDecls.includes('width:0') && recentDecls.includes('min-width:100%'),
    'chip 行必须 width:0 + min-width:100%（intrinsic 贡献归零，窄区不被撑宽）')
  has(!recentDecls.some(d => /^width:(auto|100%)$/.test(d)),
    'chip 行不许退回 width:auto / width:100%（会把弹窗顶到 378px）')

  /* ④ v850 两处原判据不许被带坏 */
  has(dotCss.length > 0 && !dotCss.includes('margin-left:auto'),
    '圆点不许再用 margin-left:auto 顶到链接右端')
  has(/flex:\s*0 1 auto/.test(colCss) && !/flex:\s*1 1 auto/.test(colCss),
    '列宽不许 grow（flex:0 1 auto）')
  has(/min-width:124px/.test(colCss) && /max-width:240px/.test(colCss),
    '窄屏折行保底 / 列宽上限不变')
  return bad
}

console.log('══ v851 侧栏弹窗版式契约（11 区：圆点位置 + 弹窗定宽 + v850 判据）══')
const shell = fs.readFileSync(SHELL, 'utf8')

console.log('\n① 真身护栏')
const gb = guard(shell)
ok(gb.length === 0, '真身护栏全绿', gb.join('；'))

console.log('\n② 坏样本自证（只打印 ✅ 的护栏等于没有护栏）')
const mutations = [
  ['列宽退回 flex:1 1 auto', (s) => s.replace('.sb-pop-col{flex:0 1 auto;', '.sb-pop-col{flex:1 1 auto;')],
  ['圆点重新加 margin-left:auto', (s) => s.replace('.sb-pop-dot{width:5px;', '.sb-pop-dot{margin-left:auto;width:5px;')],
  ['身份判据退回只比 path', (s) => s.replace('v-if="isTabOpen(x) && !rowTail(x)"', 'v-if="isTabOpen(x.path)"')],
  ['无按钮行圆点挪回行末（甩到列右端）', (s) => s.replace(
    'v-if="isTabOpen(x) && !rowTail(x)"', 'v-if="false"')],
  ['有按钮行圆点挪回链接内（落在创建前）', (s) => s.replace(
    'v-if="isTabOpen(x) && rowTail(x)"', 'v-if="false"')],
  ['两分支合并不互斥', (s) => s.replace(
    'v-if="isTabOpen(x) && rowTail(x)"', 'v-if="isTabOpen(x) && !rowTail(x)"')],
  ['rowTail 把动态徽标算进去', (s) => s.replace(
    'return !!(x && (x.create || x.drill))', 'return !!(x && (x.create || x.drill || badgeOf(x)))')],
  ['.sb-pop 退回 flex 定宽', (s) => s.replace('.sb-pop{position:fixed;min-width:168px;display:block;',
    '.sb-pop{position:fixed;min-width:168px;display:flex;align-items:flex-start;flex-wrap:wrap;')],
  ['chip 行退回 width:auto', (s) => s.replace('width:0;min-width:100%}', 'width:auto}')],
  ['chip 行退回 width:100%', (s) => s.replace('width:0;min-width:100%}', 'width:100%}')],
  ['chip 行丢掉 min-width:100%', (s) => s.replace('width:0;min-width:100%}', 'width:0}')],
  ['body 丢掉 flex-wrap（窄屏不折行）', (s) => s.replace(
    '.sb-pop-body{display:flex;align-items:flex-start;flex-wrap:wrap}',
    '.sb-pop-body{display:flex;align-items:flex-start}')],
  ['圆点退回无条件渲染（一行两点）', (s) => s.replace(
    'v-if="isTabOpen(x) && rowTail(x)"', 'v-if="isTabOpen(x)"')],
]
for (const [label, mutate] of mutations) {
  const s2 = mutate(shell)
  ok(s2 !== shell && guard(s2).length > 0, '坏样本必须被抓：' + label)
}

console.log('\n③ 模板仍可编译（防改坏标签配对）')
try {
  const { parse, compileTemplate } = await import('@vue/compiler-sfc')
  const desc = parse(shell).descriptor
  const res = compileTemplate({ source: desc.template.content, filename: 'Shell.vue', id: 'v851' })
  ok((res.errors || []).length === 0, 'SFC 模板编译零错误',
    (res.errors || []).map(e => String(e)).join(' | ').slice(0, 200))
} catch (e) {
  ok(false, 'SFC 模板编译零错误', String(e && e.message || e).slice(0, 200))
}

console.log(`\n══ RESULT: ${pass} 通过 / ${failed} 失败 ══`)
process.exit(failed === 0 ? 0 : 1)
