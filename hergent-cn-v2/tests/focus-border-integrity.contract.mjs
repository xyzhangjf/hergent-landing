/* v806 契约：聚焦 / 高亮边框必须**四边等宽、圆角完整、不被祖先裁切**。
 *
 * 用户报障：「高亮状态，输入框有的地方粗，有点地方细，而且不够圆润」。
 * 真机 3x 截图像素实测（商品档案搜索框）：
 *     上边 1px / 左边 1px / 下边 2px / 右边 2px。
 * 根因：v750 把文本控件焦点环写成 `outline:2px + outline-offset:-1px`，
 *   环占 `-1px…+1px` ⇒ **仍有 1px 画在元素外侧**；而 `.pa-filters` 是
 *   `overflow-x:auto`（计算后 y 也是 auto）的横向滚动容器，输入控件贴着
 *   它的上、左边缘 ⇒ 外侧 1px 被直角裁掉，圆角弧线同时被削出缺口。
 *
 * 修复口径（两条，都不改颜色 / 宽度 / 触发条件）：
 *   ① 全站文本控件 offset -1px → **-2px**（环完全在内侧，外侧 0px）
 *   ② 会裁切的容器内的按钮/链接等，同样把环移到内侧（仅这些容器，
 *      普通容器里的纯文字链接 / 实底 chip 仍保留外扩环，避免回归）
 *
 * 🔴 判据要挡住四类回归，每条都有坏样本自证：
 *   ① 全局键盘焦点环被删（可访问性归零）
 *   ② 文本控件 offset 退回 -1px 或任何 > -2 的值（粗细不一 + 圆角缺口复发）
 *   ③ 裁切容器名单漏登记 / 登记过期 / `:is()` 与 `:where()` 之间空格丢了
 *      （空格丢了就从"容器内后代"变成"容器自身"，规则静默失效）
 *   ④ 新规则顺手改了 `outline`（会跟 v749 组框接管的 outline:none 打架）
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const VARS = path.join(ROOT, 'src/styles/variables.css')
const SRC = path.join(ROOT, 'src')

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '')
const norm = (s) => s.replace(/\s+/g, ' ').trim()

/** 粗切 `sel{body}`（本项目 CSS 无嵌套花括号，够用） */
function rules(css) {
  const out = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m
  while ((m = re.exec(css))) out.push({ sel: norm(m[1]), body: norm(m[2]) })
  return out
}

/* 审计（8 个代表页）确认会裁切、且**整体紧密贴边**的容器 —— 必须全部登记。
   🔴 刻意不收 `.view-wrap` / `.cp-split` 这类整页根滚动容器：它们包住几乎全站
      控件，一刀切内缩等于给全站按钮换风格（回归）；其内部输入控件已由 ① 保护。 */
const REQUIRED = ['.sb-nav', '.tb-strip', '.table-wrap', '.seg', '.pa-filters']
const FORBIDDEN_ROOT = ['.view-wrap', '.cp-split']

function check(varsRaw, sourceOverflowHits) {
  const css = strip(varsRaw)
  const rs = rules(css)
  const issues = []

  /* ① 全局键盘焦点环保留（v717 建立，不能为消缺陷删掉） */
  const global = rs.find(r => /^:where\(button,a,input,select,textarea,summary,\[tabindex\]\):focus-visible:focus-visible$/.test(r.sel))
  if (!global) issues.push('全局 :focus-visible 焦点环规则缺失')
  else {
    if (!/outline:2px solid var\(--p-dark\)/.test(global.body)) issues.push('全局环颜色/宽度被改')
    if (!/outline-offset:2px/.test(global.body)) issues.push('全局环 offset 被改（普通容器按钮须保持外扩）')
    if (/outline:\s*none/.test(global.body)) issues.push('全局环被删')
  }

  /* ② 全站文本控件：必须完全内缩 -2px，不允许任何 -1px 残留 */
  const textRule = rs.find(r => /^:is\(input,select,textarea\)/.test(r.sel) && /:focus-visible:focus-visible$/.test(r.sel))
  if (!textRule) issues.push('文本控件焦点环规则缺失')
  else {
    if (!/outline-offset:-2px/.test(textRule.body)) issues.push('文本控件 offset 不是 -2px')
    if (/outline:\s*none/.test(textRule.body)) issues.push('文本控件环被删')
    if (!/:not\(\.err\)/.test(textRule.sel)) issues.push('错误态未排除')
  }
  const anyMinusOne = rs.filter(r => /:focus-visible/.test(r.sel) && /outline-offset:\s*-1px/.test(r.body))
  if (anyMinusOne.length) issues.push(`仍有 ${anyMinusOne.length} 条 -1px 外扩焦点环`)

  /* ③ 裁切容器名单：存在 / 后代选择器空格 / 只改 offset / 双向登记 */
  const clip = rs.find(r => /^:is\(\.sb-nav/.test(r.sel) && /:focus-visible:focus-visible$/.test(r.sel))
  if (!clip) issues.push('裁切容器焦点环规则缺失')
  else {
    if (!/:is\([^)]*\)\s+:where\(/.test(clip.sel)) issues.push('`:is()` 与 `:where()` 之间缺空格（会变成匹配容器自身，规则失效）')
    if (!/:where\(button,a,input,select,textarea,summary,\[tabindex\]\)/.test(clip.sel)) issues.push('裁切规则的元素清单不完整')
    if (!/outline-offset:-2px/.test(clip.body)) issues.push('裁切规则 offset 不是 -2px')
    if (/(^|[^-\w])outline\s*:/.test(clip.body.replace(/outline-offset\s*:[^;]+;?/g, ''))) issues.push('裁切规则改了 outline（会与 v749 组框接管冲突）')
    const listed = (clip.sel.match(/:is\(([^)]*)\)/) || [, ''])[1].split(',').map(s => s.trim())
    for (const cls of REQUIRED) if (!listed.includes(cls)) issues.push(`裁切容器 ${cls} 未登记`)
    for (const cls of listed) if (FORBIDDEN_ROOT.includes(cls)) issues.push(`误收整页根滚动容器 ${cls}（会让全站按钮换风格）`)
    for (const cls of listed) if (cls && !sourceOverflowHits.has(cls)) issues.push(`登记项 ${cls} 在源码里已无 overflow 裁切定义（过期条目）`)
  }
  return issues
}

/* ── 真实源码：收集每个类是否真的在画 overflow 裁切（跨 .vue / .css，跨行） ── */
function collectOverflowDefs() {
  const files = []
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(vue|css)$/.test(e.name)) files.push(p)
    }
  }
  walk(SRC)
  const hits = new Set()
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8')
    /* .vue 只取 <style> 块：JS / 模板里的花括号被 rules() 粗切后可能凑出
       假的 `overflow:auto` 规则，会让「登记项仍在画裁切」假绿。 */
    const css = strip(f.endsWith('.vue')
      ? [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n')
      : text)
    for (const r of rules(css)) {
      if (!/overflow(-x|-y)?\s*:\s*(auto|scroll|hidden|clip)/.test(r.body)) continue
      for (const cls of REQUIRED) {
        /* 类可出现在选择器的任意位置（`.table-wrap.freeze-list` 等） */
        if (new RegExp('\\' + cls + '(?![\\w-])').test(r.sel)) hits.add(cls)
      }
    }
  }
  return hits
}

console.log('── v806 聚焦 / 高亮边框完整性（四边等宽 · 圆角完整 · 不被裁切）──\n')
const raw = fs.readFileSync(VARS, 'utf8')
const hits = collectOverflowDefs()
console.log(`  源码中确有 overflow 裁切定义的登记类: ${[...hits].join(', ')}\n`)

const issues = check(raw, hits)
ok(issues.length === 0, '真实源码 ① ~ ④ 全部合规', issues.length ? '\n     - ' + issues.join('\n     - ') : '')

/* ── 坏样本自证：判据必须能抓到每一类回归 ── */
const bad = [
  ['文本控件退回 -1px（粗细不一复发）', raw.replace('outline-offset:-2px;   /* v806', 'outline-offset:-1px;   /* v806')],
  ['裁切规则去掉后代空格（静默失效）', raw.replace(') :where(button,a,input,select,textarea,summary,[tabindex]):focus-visible:focus-visible{\n  outline-offset:-2px;\n}\n/* 滚动条', '):where(button,a,input,select,textarea,summary,[tabindex]):focus-visible:focus-visible{\n  outline-offset:-2px;\n}\n/* 滚动条')],
  ['全局焦点环被删', raw.replace('outline:2px solid var(--p-dark);\n  outline-offset:2px;', 'outline:none;\n  outline-offset:2px;')],
  ['裁切容器漏登记 .pa-filters', raw.replace('.seg,.pa-filters)', '.seg)')],
  ['裁切规则顺手改了 outline', raw.replace(/^:is\(\.sb-nav[^\n]+\n  outline-offset:-2px;$/m, m => m.replace('outline-offset:-2px;', 'outline-offset:-2px;outline:none;'))],
  ['误收整页根滚动容器 .view-wrap', raw.replace('.tb-strip,.table-wrap,.seg', '.tb-strip,.table-wrap,.view-wrap,.seg')],
]
for (const [label, mutated] of bad) {
  const caught = mutated !== raw && check(mutated, hits).length > 0
  ok(caught, '坏样本能判红：' + label)
}

/* 源码锚点：商品档案筛选栏确实是横向滚动容器（根因证据链） */
const paVue = fs.readFileSync(path.join(ROOT, 'src/pages/ProductArchive.vue'), 'utf8')
ok(/\.pa-filters\{[^}]*overflow-x:auto/.test(strip(paVue)), '商品档案 .pa-filters 仍是横向滚动容器（根因锚点）')
ok(/\.pa-search\{[^}]*position:relative/.test(strip(paVue)), '搜索框仍为 .pa-search 包裹结构')

console.log(`\n${failed === 0 ? '✅ ALL PASS' : '❌ FAILED ' + failed}`)
process.exit(failed === 0 ? 0 : 1)
