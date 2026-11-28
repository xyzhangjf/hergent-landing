/* v1016 契约：侧栏「向上展开」三区（数据报表 / 档案管理 / 系统）的定位判据钉死。
 *
 * 报障（2026-11-29 老板提）：这三区在侧栏最下方，`_placePop` 一律把弹窗 top 贴在
 *   触发行顶、按「视口底 − top − 16」给高度 ⇒ 底部只剩一二百像素，`Math.max(160,...)`
 *   又把高度兜回 160px ⇒ 七列报表内容挤在 160px 里出现上下滚动条、还被屏底挡住。
 * 修法（参考舟谱同款交互）：这三区改为只给 `bottom`、不给 `top`，弹窗底边贴触发行、
 *   内容向上生长；高度上限按视口顶余量算，弹窗完整落在视口内。
 *
 * 🔴 为什么是静态契约：定位对/错「构建通过、页面不报错、只有眼睛看得出」，行为级测不出来；
 *    且源码注释里复述了旧写法（`top = r.top - 6`、`Math.max(160, ...)`），必须只切代码段判。
 *    真实像素由 `sidebar-pop-upward-render-check.mjs`（多视口高度）覆盖。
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

/* ── 只取 <script setup> 代码段，注释里的旧写法不算数 ───────────────────── */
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

function guard (shell) {
  const bad = []
  const has = (cond, label) => { if (!cond) bad.push(label) }
  const script = stripComments(shell.slice(shell.indexOf('<script setup>'), shell.lastIndexOf('</script>')))

  /* ① 向上区集合：恰好这三个 key（侧栏最下方三项），不多不少 */
  has(/UPWARD_POP_KEYS\s*=\s*new Set\(\['reports',\s*'archive',\s*'system'\]\)/.test(script),
    '向上区集合 = reports / archive / system（数据报表 / 档案管理 / 系统）')
  has(!/UPWARD_POP_KEYS\.add\(/.test(script), '集合不在别处被追加（判定只有一份）')

  /* ② 函数签名带 key，两个调用点都传 key */
  has(/function _placePop\(ev, key\)/.test(script), '_placePop 接收 key')
  has((script.match(/_placePop\(ev, key\)/g) || []).length >= 3,
    '定义 + areaEnter + areaToggle 共 ≥3 处带 key（两个入口都传）')
  has(!/_placePop\(ev\)\s*;/.test(script) && !/_placePop\(ev\)\s*$/m.test(script),
    '不许存在只传 ev 的旧调用（key 丢失 ⇒ 三区退回向下）')

  /* ③ 向上分支：只给 bottom 不给 top；向下分支：只给 top 不给 bottom */
  const iIf = script.indexOf('if (UPWARD_POP_KEYS.has(key))')
  const iElse = iIf >= 0 ? script.indexOf('} else {', iIf) : -1
  has(iIf >= 0 && iElse > iIf, '向上分支 if/else 结构在')
  const up = iIf >= 0 && iElse > iIf ? script.slice(iIf, iElse) : ''
  const down = iElse > iIf ? script.slice(iElse, script.indexOf('function areaKeep', iElse)) : ''
  has(/bottom:\s*bottom \+ 'px'/.test(up), '向上分支写 bottom')
  has(!/\btop:/.test(up), '向上分支不写 top（同时给 top+bottom 会被拉成两端对齐，向上展开失效）')
  has(/top:\s*top \+ 'px'/.test(down), '向下分支仍写 top')
  has(!/\bbottom:/.test(down), '向下分支不写 bottom（撞掉向上锚点）')

  /* ④ 视口夹取：bottom 上限 + 高度按顶边余量算 */
  has(/bottom\s*=\s*Math\.min\(Math\.max\(8,\s*vh - r\.bottom - 8\),\s*Math\.max\(8,\s*vh - 168\)\)/.test(up),
    'bottom 夹取：贴触发行底 +8、下限 8、上限 vh-168（上方至少留 160px）')
  has(/maxH\s*=\s*Math\.max\(120,\s*vh - bottom - 8\)/.test(up),
    'maxH 按「视口顶 − bottom − 8px 边距」算（顶边留白 ⇒ 完整在视口内）')
  has(!/Math\.max\(160,\s*vh - top - 16\)/.test(up),
    '向上分支不许复用向下那套 Math.max(160, vh-top-16)（老毛病的根）')

  /* ⑤ 向下分支判据原样保留（最小改动面） */
  has(/const top\s*=\s*Math\.max\(8,\s*r\.top - 6\)/.test(down), '向下分支 top 判据未变')
  has(/const maxH\s*=\s*Math\.max\(160,\s*vh - top - 16\)/.test(down), '向下分支 maxH 判据未变')

  /* ⑥ 数据/功能零改动：入口、key、 Teleport 都还在 */
  const tpl = stripComments(shell.slice(shell.indexOf('<template>'), shell.indexOf('</template>')))
  has(/<Teleport to="body">/.test(tpl), '弹窗仍 Teleport 到 body（定位容器没变）')
  has(/:style="popStyle"/.test(tpl), '弹窗仍用 popStyle 定位（没换成 CSS 类）')
  return bad
}

console.log('══ v1016 侧栏弹窗向上展开契约（底部三区：定位 + 视口夹取 + 向下判据保留）══')
const shell = fs.readFileSync(SHELL, 'utf8')

console.log('\n① 真身护栏')
const gb = guard(shell)
ok(gb.length === 0, '真身护栏全绿', gb.join('；'))

console.log('\n② 坏样本自证（只打印 ✅ 的护栏等于没有护栏）')
const mutations = [
  ['三区集合少一个（漏掉系统）', (s) => s.replace("'reports', 'archive', 'system'", "'reports', 'archive'")],
  ['三区集合多一个（波及经营分析）', (s) => s.replace("'reports', 'archive', 'system'", "'reports', 'archive', 'system', 'analytics'")],
  ['函数退回不收 key', (s) => s.replace('function _placePop(ev, key)', 'function _placePop(ev)')],
  ['areaEnter 漏传 key', (s) => s.replace('_placePop(ev, key)\n  openArea.value', '_placePop(ev)\n  openArea.value')],
  ['向上分支漏 bottom（弹窗不定位）', (s) => s.replace("bottom: bottom + 'px', left,", "left,")],
  ['向上分支同时写 top（两端对齐，向上失效）', (s) => s.replace(
    "popStyle.value = {\n      bottom: bottom + 'px', left,", "popStyle.value = {\n      top: top + 'px', bottom: bottom + 'px', left,")],
  ['向上分支丢视口夹取（bottom 无上限）', (s) => s.replace(
    'const bottom = Math.min(Math.max(8, vh - r.bottom - 8), Math.max(8, vh - 168))',
    'const bottom = Math.max(8, vh - r.bottom - 8)')],
  ['向上分支 maxH 退回向下老公式', (s) => s.replace(
    'const maxH = Math.max(120, vh - bottom - 8)', 'const maxH = Math.max(160, vh - bottom - 16)')],
  ['向下分支被改成向上（波及上半部 8 区）', (s) => s.replace(
    "top: top + 'px', left,\n      maxWidth: maxW + 'px', maxHeight: maxH + 'px',",
    "bottom: top + 'px', left,\n      maxWidth: maxW + 'px', maxHeight: maxH + 'px',")],
]
for (const [label, mutate] of mutations) {
  const s2 = mutate(shell)
  ok(s2 !== shell && guard(s2).length > 0, '坏样本必须被抓：' + label)
}

console.log('\n③ 模板仍可编译（防改坏标签配对）')
try {
  const { parse, compileTemplate } = await import('@vue/compiler-sfc')
  const desc = parse(shell).descriptor
  const res = compileTemplate({ source: desc.template.content, filename: 'Shell.vue', id: 'v1016' })
  ok((res.errors || []).length === 0, 'SFC 模板编译零错误',
    (res.errors || []).map(e => String(e)).join(' | ').slice(0, 200))
} catch (e) {
  ok(false, 'SFC 模板编译零错误', String(e && e.message || e).slice(0, 200))
}

console.log(`\n══ RESULT: ${pass} 通过 / ${failed} 失败 ══`)
process.exit(failed === 0 ? 0 : 1)
