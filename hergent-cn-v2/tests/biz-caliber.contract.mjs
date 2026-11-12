#!/usr/bin/env node
/**
 * T0 口径单一事实源契约（W0）
 *
 * 护栏目标：§4 五条拍板口径只能有一处代码定义。历史教训是「同一指标在 10 张经营报表
 * 各自取数 ⇒ 互相打架」（共性问题 #3），以及 v277「前端填了、后端白名单不认、静默回旧值」。
 * 本契约同时钉住：① 8 项取值与 §4.3 逐字一致；② 对象冻结、拼错 key 抛错；
 * ③ 全 src 不得出现第二处口径字面量；④ 下线名单是唯一一份且带 path 映射。
 *
 * 用法：node tests/biz-caliber.contract.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'src')
const CFG = path.join(SRC, 'constants/bizCaliber.js')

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
    else if (/\.(js|vue|mjs)$/.test(e.name)) acc.push(p)
  }
  return acc
}

/* §4.3 规格表逐字拷贝，仅用于比对，不参与运行时。 */
const FROZEN = {
  price_basis: 'tax_inclusive',
  tax_rounding: 'line_then_round_cent',
  cost_basis: 'net_of_tax',
  valuation_method: 'moving_average',
  free_item_sales: 'exclude',
  free_item_cost: 'promotion_expense',
  funds_unlock_wave: 'W3_after_field_level_acl',
}
const FROZEN_KEYS = Object.keys(FROZEN)
const OFFLINE_NAMES = ['个性化报表', '库存上报分析']

/** 静态判据：从源码文本里抽 `key: 'value'`。坏样本自证复用同一函数。 */
function scanSource(src) {
  const reasons = []
  for (const k of FROZEN_KEYS) {
    const re = new RegExp('\\b' + k + "\\s*:\\s*'([^']*)'")
    const m = src.match(re)
    if (!m) reasons.push('缺配置项 ' + k)
    else if (m[1] !== FROZEN[k]) reasons.push(k + ' 取值漂移：' + m[1])
  }
  // 🔴 必须锚定 BIZ_CALIBER 本身：文件里还有 CALIBER_SPEC / OFFLINE_REPORT_PATHS 的
  //    Object.freeze，只判「任意 freeze」会让「去掉外层冻结」的坏样本假绿。
  if (!/export const BIZ_CALIBER\s*=\s*Object\.freeze\(\s*\{/.test(src)) reasons.push('BIZ_CALIBER 未冻结')
  if (/price_basis:\s*'tax_exclusive'/.test(src)) reasons.push('出现被禁止的 tax_exclusive 选项')
  for (const n of OFFLINE_NAMES) {
    if (!src.includes("'" + n + "'")) reasons.push('下线名单缺 ' + n)
  }
  const offline = src.match(/empty_reports_offline:\s*Object\.freeze\(\[([^\]]*)\]\)/)
  if (!offline) reasons.push('下线名单未冻结')
  else {
    const got = [...offline[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
    if (got.length !== OFFLINE_NAMES.length || got.some((n, i) => n !== OFFLINE_NAMES[i])) {
      reasons.push('下线名单内容/顺序不符：' + got.join(','))
    }
  }
  return { ok: reasons.length === 0, reasons }
}

console.log('══ T0 口径单一事实源契约（§4 五条拍板）══')
const src = read(CFG)
const scan = scanSource(src)
ok(scan.ok, '静态判据：8 项取值、冻结、禁止项、下线名单全部合规', scan.reasons)

const M = await import(new URL('../src/constants/bizCaliber.js', import.meta.url).href)

console.log('\n── 运行时取值 ──')
ok(M.CALIBER_VERSION === 'W0-2026-11-12', '版本号 = W0-2026-11-12', M.CALIBER_VERSION)
ok(M.CALIBER_DECISION_REF.includes('§4'), '决议出处指向 §4', M.CALIBER_DECISION_REF)
for (const k of FROZEN_KEYS) {
  ok(M.BIZ_CALIBER[k] === FROZEN[k], k + ' = ' + FROZEN[k], M.BIZ_CALIBER[k])
}
ok(JSON.stringify(M.BIZ_CALIBER.empty_reports_offline) === JSON.stringify(OFFLINE_NAMES),
  'empty_reports_offline = 两个下线名字', M.BIZ_CALIBER.empty_reports_offline)
ok(Object.keys(M.BIZ_CALIBER).length === 8, '配置项恰好 8 个（不多不少）', Object.keys(M.BIZ_CALIBER))
ok(JSON.stringify(Object.keys(M.CALIBER_SPEC).sort()) === JSON.stringify(Object.keys(M.BIZ_CALIBER).sort()),
  '规格镜像 CALIBER_SPEC 与配置项一一对应')

console.log('\n── 冻结与只读取值 ──')
ok(Object.isFrozen(M.BIZ_CALIBER), 'BIZ_CALIBER 已冻结')
ok(Object.isFrozen(M.BIZ_CALIBER.empty_reports_offline), '下线名单已冻结')
ok(Object.isFrozen(M.CALIBER_SPEC), '规格镜像已冻结')
ok(Object.isFrozen(M.OFFLINE_REPORT_PATHS), '路径映射已冻结')
let threw = false
try { M.caliber('price_basi') } catch { threw = true }
ok(threw, '拼错 key 抛错（不静默返回 undefined）')
ok(M.caliber('price_basis') === 'tax_inclusive', 'caliber() 只读取值正确')

console.log('\n── 下线判据（T16 消费同一份名单）──')
for (const n of OFFLINE_NAMES) ok(M.isOfflineReport(n), '按名字命中：' + n)
ok(M.isOfflineReport('/reports/personal'), '按路径命中：/reports/personal')
ok(M.isOfflineReport('/reports/stock-upload'), '按路径命中：/reports/stock-upload')
ok(M.offlineReportName('/reports/stock-upload') === '库存上报分析', '路径反查中文名（toast 用）')
ok(M.offlineReportName('个性化报表') === '个性化报表', '名字原样返回')
ok(M.offlineReportName('/reports/builder') === '', '报表设计器不被误判为下线')
for (const p of ['/reports/preorder', '/reports/material-data', '/reports/material-usage', '/reports/sales-order']) {
  ok(!M.isOfflineReport(p), '保留入口不被误杀：' + p)
}
ok(JSON.stringify(M.offlineReportPaths()) === JSON.stringify(['/reports/personal', '/reports/stock-upload']),
  'offlineReportPaths() 与名单顺序一致', M.offlineReportPaths())
ok(Object.keys(M.OFFLINE_REPORT_PATHS).length === OFFLINE_NAMES.length,
  '路径映射不多不少（禁止留隐藏深链）')

console.log('\n── 报表页脚口径（§4-C6）──')
ok(M.CALIBER_FOOTNOTE.includes('含税价录入') && M.CALIBER_FOOTNOTE.includes('未税额核算'),
  '页脚含「含税价录入／未税额核算」', M.CALIBER_FOOTNOTE)
ok(M.CALIBER_FOOTNOTE.includes('移动加权'), '页脚标注计价方法', M.CALIBER_FOOTNOTE)
ok(!/含税毛利|未税毛利/.test(M.CALIBER_FOOTNOTE), '不出现两套毛利名称')
ok(!/[A-Za-z]{3,}/.test(M.CALIBER_FOOTNOTE), '页脚文案不含英文缩写（面向业务人）', M.CALIBER_FOOTNOTE)

console.log('\n── 全 src 不得有第二处口径字面量 ──')
const others = walk(SRC).filter((p) => p !== CFG)
const banned = Object.values(FROZEN).concat(['tax_exclusive'])
const hits = []
for (const p of others) {
  const s = read(p)
  for (const v of banned) {
    for (const q of ["'" + v + "'", '"' + v + '"']) {
      if (s.includes(q)) hits.push(path.relative(ROOT, p) + ' → ' + v)
    }
  }
}
ok(hits.length === 0, '其它源码文件零口径硬编码（共扫 ' + others.length + ' 个文件）', hits.slice(0, 8))
ok(/§4/.test(src) && /Object\.freeze/.test(src), '配置源自带决议出处与冻结说明')

console.log('\n── 坏样本自证（判据必须抓得住漂移）──')
const bad = [
  ['改成被禁止的未税选项', (s) => s.replace("price_basis: 'tax_inclusive'", "price_basis: 'tax_exclusive'")],
  ['删掉计价方法', (s) => s.replace(/\s*valuation_method: 'moving_average',/, '')],
  ['去掉外层冻结', (s) => s.replace('export const BIZ_CALIBER = Object.freeze({', 'export const BIZ_CALIBER = {')],
  ['下线名单私自加第三项', (s) => s.replace("'库存上报分析']", "'库存上报分析', '汇总报表']")],
  ['赠品成本改摊进销售成本', (s) => s.replace("free_item_cost: 'promotion_expense'", "free_item_cost: 'cogs'")],
]
for (const [label, mutate] of bad) {
  const r = scanSource(mutate(src))
  ok(!r.ok, '坏样本被拦：' + label, r.ok ? '判据假绿！' : r.reasons[0])
}

console.log('\n══ T0 结果：' + pass + ' 通过 / ' + fail + ' 失败 ══')
if (fail) process.exit(1)
