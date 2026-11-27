#!/usr/bin/env node
/**
 * T16 下线入口契约（W0，§4.5 决议 5）
 *
 * 「个性化报表」「库存上报分析」两个诚实空态入口下线。验收不是「侧栏看不见」就算完：
 *   §4.3 empty_reports_offline 禁止项写的是「禁止保留『隐藏但可直达』的深链」。
 * 所以本契约同时钉住四层：
 *   ① PAGE_RULES 不再登记（否则 REPORT_PAGES 循环会自动赋权，下线失效）
 *   ② REPORT_PAGES 不再生成动态路由
 *   ③ NAV 不再挂入口
 *   ④ 路由守卫按 bizCaliber 的名单拦深链，且名单只有一份
 * 另外必须保住：其余 4 个诚实空态一字不变、报表设计器仍过滤 personal、
 * 报表区 38→36、全站侧栏下线后 165→163，v960 算工资由 1 拆 3 净增 2 ⇒ 165（v849 契约另有 165 总数断言）。
 *
 * 用法：node tests/offline-reports.contract.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'src')
const PAGES = path.join(SRC, 'constants/pages.js')
const SHELL = path.join(SRC, 'components/Shell.vue')
const ROUTER = path.join(SRC, 'router/index.js')
const BUILDER = path.join(SRC, 'pages/reports/ReportBuilder.vue')

let pass = 0
let fail = 0
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + label) }
  else { fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : '')) }
}
const read = (p) => fs.readFileSync(p, 'utf8')

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, acc)
    else if (/\.(js|vue)$/.test(e.name)) acc.push(p)
  }
  return acc
}

/** 抹掉注释（保留字符串），与 v849 契约同一实现 —— 避免注释里的历史说明造成假红。 */
function stripComments(s) {
  let out = '', mode = 'code', quote = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i], d = s[i + 1] || ''
    if (mode === 'code') {
      if (c === '/' && d === '*') { mode = 'block'; i++; continue }
      if (c === '/' && d === '/') { mode = 'line'; i++; continue }
      if (c === '"' || c === "'" || c === '`') { mode = 'str'; quote = c; out += c; continue }
      out += c
    } else if (mode === 'block') { if (c === '*' && d === '/') { mode = 'code'; i++ } }
    else if (mode === 'line') { if (c === '\n') { mode = 'code'; out += '\n' } }
    else if (mode === 'str') {
      if (c === '\\') { out += c + d; i++; continue }
      if (c === quote) mode = 'code'
      out += c
    }
  }
  return out
}
function navLiteral(shell) {
  const a = shell.indexOf('const NAV = [')
  const end = shell.indexOf('\n]', a)
  return stripComments(shell.slice(a + 'const NAV = '.length, end + 2))
}
const stubPaths = new Proxy({}, { get: (_t, k) => '/stub/' + String(k).toLowerCase() })
function loadNav(shell) {
  const NAV = new Function('DOC_PATHS', 'return ' + navLiteral(shell))(stubPaths)
  const all = []
  for (const it of NAV) for (const g of (it.groups || [])) for (const x of (g.items || [])) all.push({ area: it.name, ...x })
  return { NAV, all }
}
/** 从 pages.js 抽真实 REPORT_PAGES 数据行，不另造镜像表。 */
function reportPages(src) {
  const a = src.indexOf('export const REPORT_PAGES = [')
  const b = src.indexOf('\n]', a)
  const block = stripComments(src.slice(a, b))
  return [...block.matchAll(/\{\s*path:\s*'([^']+)',\s*title:\s*'([^']+)',\s*name:\s*'([^']+)'\s*\}/g)]
    .map((m) => ({ path: m[1], title: m[2], name: m[3] }))
}

const M = await import(new URL('../src/constants/bizCaliber.js', import.meta.url).href)
const NAMES = M.BIZ_CALIBER.empty_reports_offline
const PATHS = M.offlineReportPaths()
const KEEP = ['预订货品汇总表', '预订货单明细表', '物料数据汇总', '物料使用汇总']

/** 静态判据；坏样本自证复用它，确保「加回一行」真能被抓到。 */
function checkOffline(pages, shell, router) {
  const reasons = []
  const rp = reportPages(pages)
  for (let i = 0; i < PATHS.length; i++) {
    const p = PATHS[i], n = NAMES[i]
    if (new RegExp("^\\s*'" + p.replace(/\//g, '\\/') + "'\\s*:\\s*\\{", 'm').test(pages)) reasons.push('PAGE_RULES 仍有登记行 ' + p)
    if (rp.some((r) => r.path === p || r.title === n)) reasons.push('REPORT_PAGES 仍含 ' + n)
    if (shell.includes("path: '" + p + "'")) reasons.push('NAV 仍挂入口 ' + p)
    if (router.includes("path: 'reports/" + p.slice('/reports/'.length) + "'")) reasons.push('router 仍有显式/动态 route ' + p)
  }
  if (rp.length !== 27) reasons.push('REPORT_PAGES 应为 27 条（29 − 2），实际 ' + rp.length)
  for (const n of KEEP) if (!rp.some((r) => r.title === n)) reasons.push('保留空态被误删：' + n)
  if (!/import \{ isOfflineReport, offlineReportName \} from '\.\.\/constants\/bizCaliber'/.test(router)) {
    reasons.push('router 未 import 口径配置源')
  }
  if (!/if \(isOfflineReport\(to\.path\)\)/.test(router)) reasons.push('路由守卫未消费下线名单（假下线）')
  if (!/query:\s*\{\s*denied:\s*offlineReportName\(to\.path\)/.test(router)) reasons.push('拦截未回落工作台并带中文 denied')
  if (/ReportsStockUpload|ReportsPersonalReport/.test(router)) reasons.push('router 仍懒加载下线页组件')
  return { ok: reasons.length === 0, reasons, rp }
}

console.log('══ T16 下线入口契约（§4.5 决议 5）══')
const pages = read(PAGES), shell = read(SHELL), router = read(ROUTER), builder = read(BUILDER)
const chk = checkOffline(pages, shell, router)
ok(chk.ok, '静态判据：四层下线全部到位、保留空态未动', chk.reasons)

console.log('\n── 单一名单（T0 ↔ T16 闭环）──')
ok(JSON.stringify(NAMES) === JSON.stringify(['个性化报表', '库存上报分析']), '下线名单来自 bizCaliber', NAMES)
ok(JSON.stringify(PATHS) === JSON.stringify(['/reports/personal', '/reports/stock-upload']), '路径映射来自 bizCaliber', PATHS)
const otherSrc = walk(SRC).filter((p) => ![PAGES, SHELL, ROUTER].includes(p))
const listHits = otherSrc.filter((p) => {
  const s = read(p)
  return /empty_reports_offline|offlineReportPaths/.test(s) && !p.endsWith('bizCaliber.js')
})
ok(listHits.length === 0, '其它源码不另写下线名单', listHits.map((p) => path.relative(ROOT, p)))
ok(/isOfflineReport|offlineReportName/.test(router), 'router 消费的是配置源判据而非硬编码 path')

/* v984：177 = 170 + 7 —— 原「基础字典」一个入口摊成 8 个业务入口（净增 7）。
   T1：178 = + 销售类目（2026-11-22，档案管理 › 商品相关）。
   T2：179 = + 价格方案（独立页 /archive/price-schemes）。 */
const ALL_NAV = 179
console.log('\n── 入口数量（全站 179、报表区 38→36）──')
const { all } = loadNav(shell)
ok(all.length === ALL_NAV, '全站侧栏入口 179（170 + 单据选项摊成 8 个 + 销售类目 1 + 价格方案 1）', all.length)
const reportArea = all.filter((x) => x.area === '数据报表')
ok(reportArea.length === 36, '数据报表区入口 36', reportArea.length)
ok(chk.rp.length === 27, 'REPORT_PAGES 27 条（原 29 − 2）', chk.rp.length)
for (const p of PATHS) ok(!all.some((x) => x.path === p), 'NAV 全站无 ' + p)

console.log('\n── 保留项与历史留痕 ──')
for (const n of KEEP) ok(chk.rp.some((r) => r.title === n), '保留空态仍在：' + n)
ok(builder.includes("!== 'personal'"), '报表设计器仍过滤已下线的 personal')
for (const f of ['StockUpload.vue', 'PersonalReport.vue']) {
  ok(fs.existsSync(path.join(SRC, 'pages/reports', f)), '组件文件保留作历史留痕：' + f)
}
const refs = walk(SRC).filter((p) => /StockUpload\.vue|PersonalReport\.vue/.test(read(p)))
ok(refs.length === 0, '全 src 无任何对下线组件的引用', refs.map((p) => path.relative(ROOT, p)))
ok(/ReportUnavailable/.test(read(path.join(SRC, 'pages/reports/StockUpload.vue'))), '下线页原有诚实空态文案未被改写')

console.log('\n── 坏样本自证（判据必须抓得住「加回一行」）──')
/* 每个坏样本明确只改一层；checkOffline 是全局合取，任何一层松动都必须判红。 */
const bad = [
  {
    label: 'REPORT_PAGES 加回个性化报表', layer: 'pages',
    f: (p) => p.replace("  { path: '/reports/customer-rank',          title: '客户销额排名',              name: 'customer-rank' }\n]",
      "  { path: '/reports/customer-rank',          title: '客户销额排名',              name: 'customer-rank' },\n  { path: '/reports/personal',               title: '个性化报表',               name: 'personal' }\n]"),
  },
  {
    label: 'NAV 加回库存上报分析', layer: 'shell',
    f: (s) => s.replace("        { path: '/reports/visit-achv',  name: '拜访达成',     icon: 'check' }",
      "        { path: '/reports/visit-achv',  name: '拜访达成',     icon: 'check' },\n        { path: '/reports/stock-upload', name: '库存上报分析', icon: 'bars' }"),
  },
  {
    label: 'PAGE_RULES 加回登记行', layer: 'pages',
    f: (p) => p.replace('export const REPORT_PAGES = [',
      "  '/reports/personal': { title: '个性化报表', module: 'reports', lock: true },\nexport const REPORT_PAGES = ["),
  },
  { label: '去掉路由守卫拦截（假下线）', layer: 'router', f: (r) => r.replace('if (isOfflineReport(to.path)) {', 'if (false) {') },
  { label: '去掉配置源 import', layer: 'router', f: (r) => r.replace("import { isOfflineReport, offlineReportName } from '../constants/bizCaliber'", '') },
  {
    label: 'router 加回显式 route', layer: 'router',
    f: (r) => r.replace("        { path: 'invoice/sales'", "        { path: 'reports/personal', component: ReportsPersonalReport },\n        { path: 'invoice/sales'"),
  },
  /* 🔴 必须全量替换：'物料数据汇总' 在 PAGE_RULES 里也出现一次，
     只 replace 第一处会打在数组外，判据自然不红 —— 那是坏样本没构造好，不是判据松。 */
  { label: '保留空态被改名／误删', layer: 'pages', f: (p) => p.replaceAll("'物料数据汇总'", "'物料数据汇总X'") },
]
for (const b of bad) {
  const base = { pages, shell, router }
  const mutated = { ...base, [b.layer]: b.f(base[b.layer]) }
  ok(mutated[b.layer] !== base[b.layer], '坏样本确实改动了 ' + b.layer + '：' + b.label)
  const r = checkOffline(mutated.pages, mutated.shell, mutated.router)
  ok(!r.ok, '  └ 判据判红：' + b.label, r.ok ? '判据假绿！' : r.reasons[0])
}

console.log('\n══ T16 结果：' + pass + ' 通过 / ' + fail + ' 失败 ══')
if (fail) process.exit(1)
