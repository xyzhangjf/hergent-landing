/* v809 契约：**实心底按钮的边框必须与底色同值**（否则深色下露一圈「光圈」）。
 *
 * 用户报障：「按钮周围一圈与底色不一致的光圈」，点名三处 ——
 *   报单对象「新建配置」/ 报单自动化「关闭拦截」/ 模板参数「保存」。
 *
 * 真机取证（深色模式，计算样式）：
 *   新建配置 .btn-primary  bg=rgb(15,118,110) border=rgb(111,173,168) Δ209
 *   保存     .btn-primary  bg=rgb(15,118,110) border=rgb(111,173,168) Δ209
 *   关闭拦截 .bw-btn-on    bg=rgb(15,118,110) border=rgb(63,145,139)  Δ104
 * 根因：底色取 brand-8（--p-solid），边框取了 brand-6/7（--p-dark / --p）。
 *   浅色段这几档同值 ⇒ 看不见；v802 深色段反向取档后才拉开 ⇒ 只有深色下复现。
 *   ⚠️ 这也解释了为什么此前一直在 focus-visible 上打转、怎么改都没变化。
 *
 * 本契约挡两类回归：
 *   ① 同一规则里「实心底 + 异档 border-color」重新出现（源码扫描，含 .vue）
 *   ② variables.css 的全局兜底被删（新页面照抄 scoped `.btn{border:1px solid …}`
 *      时仍能压住）
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = path.join(ROOT, 'src')
const VARS = path.join(SRC, 'styles', 'variables.css')

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '')

/** 粗切 `sel{body}`（项目 CSS 无嵌套花括号） */
function rules(css) {
  const out = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m
  while ((m = re.exec(css))) out.push({ sel: m[1].replace(/\s+/g, ' ').trim(), body: m[2] })
  return out
}

/* 实心底令牌：只认这几种"实心铺色" */
const SOLID_BG = /background(?:-color)?\s*:\s*var\(--(p-solid|dan-solid|suc-solid|war-solid|p-solid-h)\)/
/* 异档边框令牌：精确到右括号，避免把 var(--p-solid) 误判成 var(--p) */
const OFF_BORDER = /border(?:-[a-z]+)?-color\s*:\s*var\(--(p|p-dark|dan|suc|war)\)/

/** 返回违规列表（导出便于坏样本自证） */
export function findViolations(css) {
  const bad = []
  for (const r of rules(strip(css))) {
    if (SOLID_BG.test(r.body) && OFF_BORDER.test(r.body)) bad.push(r)
  }
  return bad
}

/* ── ① 坏样本自证：三种坏写法必须被抓到 ─────────────────────────── */
{
  const BAD = [
    ['.x{background:var(--p-solid);border-color:var(--p-dark);color:#fff}', 'border-color:--p-dark'],
    ['.y{background:var(--p-solid);border-color:var(--p);color:#fff}', 'border-color:--p'],
    ['.z{background:var(--dan-solid);border-color:var(--dan);color:#fff}', 'border-color:--dan'],
  ]
  for (const [css, label] of BAD) {
    ok(findViolations(css).length === 1, '坏样本能被抓到：' + label)
  }
  /* 好写法不能被误报 */
  const GOOD = [
    '.a{background:var(--p-solid);border-color:transparent;color:#fff}',
    '.b{background:var(--p-solid);border-color:var(--p-solid);color:#fff}',
    '.c{background:var(--p-solid);color:#fff}',              // 压根没写边框
    '.d{border-color:var(--p-dark);color:var(--p-ink)}',      // 无实心底（hover 描边）
    '.e{background:var(--bg4);border-color:var(--p)}',        // 浅底选中态描边＝设计
    '.f{background:var(--p-bg);border-color:var(--p)}',       // 浅染底描边＝设计
  ]
  for (const css of GOOD) {
    ok(findViolations(css).length === 0, '好写法不误报：' + css.slice(0, 52))
  }
}

/* ── ② 全源码扫描：不得再出现「实心底 + 异档边框」 ───────────── */
{
  const files = []
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) { if (!/node_modules|dist/.test(e.name)) walk(p) }
      else if (/\.(vue|css)$/.test(e.name)) files.push(p)
    }
  }
  walk(SRC)

  const hits = []
  for (const f of files) {
    for (const r of findViolations(fs.readFileSync(f, 'utf8'))) {
      hits.push(`${path.relative(ROOT, f)}  ${r.sel.slice(0, 46)}  ${r.body.replace(/\s+/g, ' ').slice(0, 70)}`)
    }
  }
  ok(hits.length === 0, `全源码无「实心底 + 异档边框」（扫 ${files.length} 个 .vue/.css）`,
    hits.length ? '\n     ' + hits.slice(0, 8).join('\n     ') : '')
}

/* ── ③ 全局兜底仍在（新页面照抄 scoped .btn 也不会长回光圈） ────── */
{
  const css = strip(fs.readFileSync(VARS, 'utf8'))
  const hasGuard = /button\.btn-primary\s*,\s*a\.btn-primary[\s\S]{0,160}border-color\s*:\s*transparent/.test(css)
  ok(hasGuard, 'variables.css 保留 v809 全局兜底（button.btn-primary / a.btn-primary → border-color:transparent）')
  ok(/v809/.test(fs.readFileSync(VARS, 'utf8')), 'v809 决策注释仍在（后人改回 --p-dark 前会看到原因）')
}

console.log('')
if (failed) { console.log(`❌ 失败 ${failed} 项`); process.exit(1) }
console.log('✅ ALL PASS — 实心按钮边框与底色同值，深色下不再露「光圈」')
