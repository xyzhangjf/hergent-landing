/**
 * 契约组 — 期初建账 7 项 + 锁定状态机（S3，2026-11-20 · 阶段四 4.2）
 * ==========================================================================
 * 钉住六条「错了不会报错、只会悄悄算错账」的约定：
 *
 *  ① **锁定后不许写**：所有写接口都要过 `_guard_unlocked`（409）。漏一个 =
 *     锁了还能改，锁定形同虚设。
 *  ② **解锁必须留痕**：`entity_change_logs` 一条都不能少（谁 / 何时 / 为什么）。
 *  ③ **不平不许锁定**：科目借贷差 ≠ 0 时 `lock` 必须 400 并把差额说出来。
 *  ④ **期初不给在跑的账用**：库存期初遇到"该商品已有库存"必须拒绝，
 *     绝不允许把库存覆盖成 0（这是会亏钱的一类错）。
 *  ⑤ **金额不舍入**：落库原值，只在显示层格式化。
 *  ⑥ **读接口不建表**：`get_db()` 的 finally 是 rollback ⇒ 读接口里 INSERT 会被
 *     静默回滚（本项目已为此付过代价）。建行只在写接口里做。
 *
 * 用法：node tests/opening-balance.contract.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'

const HERE = path.dirname(url.fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const BE = process.env.HG_ERP_ROOT || path.resolve(ROOT, '../.workbuddy/remote-erp')
const read = p => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')
const stripComments = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/^[ \t]*\/\/.*$/gm, '')

const page = read(path.join(ROOT, 'src/pages/OpeningBalance.vue'))
const pageSrc = stripComments(page)
const archive = stripComments(read(path.join(ROOT, 'src/pages/Archive.vue')))
const pages = stripComments(read(path.join(ROOT, 'src/constants/pages.js')))
const router = stripComments(read(path.join(ROOT, 'src/router/index.js')))
const shell = stripComments(read(path.join(ROOT, 'src/components/Shell.vue')))

const be = read(path.join(BE, 'routers/opening.py'))
const beDb = read(path.join(BE, 'erp_db.py'))
const beServer = read(path.join(BE, 'server.py'))

let pass = 0, fail = 0
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + label) } else {
    fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : ''))
  }
}

console.log('\n[A] 入口登记四处一致')
ok(/key: 'opening',\s*path: '\/archive\/opening'/.test(archive), 'A1 Archive.vue TABS 登记 opening')
ok(/if \(p\.endsWith\('\/opening'\)\) return 'opening'/.test(archive), 'A2 tabFromPath 登记 opening')
ok(/<OpeningBalance v-if="activeTab === 'opening'" \/>/.test(archive), 'A3 模板渲染 OpeningBalance')
ok(/'\/archive\/opening':\s*\{ title: '期初建账', module: 'data'/.test(pages), 'A4 pages.js 登记（module:data）')
ok(/\{\s*path: 'opening', component: Archive/.test(router), 'A5 router 登记子路由')
ok(/path: '\/archive\/opening',\s*name: '期初建账'/.test(shell), 'A6 侧栏 NAV 有「期初建账」')

console.log('\n[B] 7 项期初齐全且都用既有表')
for (const k of ['ar', 'ap', 'pre_ar', 'pre_ap', 'coa', 'inventory', 'cashflow']) {
  ok(new RegExp(`"key": "${k}"`).test(be), `B ${k} 在 OPEN_TYPES 里`)
}
ok(/opening_balances/.test(be), 'B8 写的是既有 opening_balances 表（不另建第二份期初）')
ok(/pre-ar/.test(be) && /pre-ap/.test(be), 'B9 预收/预付沿用旧端点已有的 btype 命名')

console.log('\n[C] 锁定状态机')
ok(/_safe_migrate_script\("v983_opening_periods"/.test(beDb), 'C1 opening_periods 表有迁移（v983）')
ok(/CREATE TABLE IF NOT EXISTS opening_periods/.test(beDb), 'C2 单行状态表 DDL 在位')
ok(/def _guard_unlocked/.test(be) && /409/.test(be), 'C3 锁定后写接口返回 409')
ok((be.match(/_guard_unlocked\(conn\)/g) || []).length >= 3,
   'C4 至少三条写路径都过 _guard_unlocked（entries/delete/lock）',
   (be.match(/_guard_unlocked\(conn\)/g) || []).length)
ok(/entity_change_logs/.test(be), 'C5 锁 / 解锁都写变更日志')
ok(/'unlock'/.test(be) && /reason/.test(be), 'C6 解锁必须写原因（否则 400）')
ok(/_is_boss\(u\)/.test(be) && /只有老板 \/ 管理员能操作/.test(be), 'C7 锁定/解锁限老板与管理员')
ok(!/locked_by.*DEFAULT NULL/.test(beDb), 'C8 锁定人字段有默认空串（不用 NULL 比较）')

console.log('\n[D] 平衡校验')
ok(/coa_balance/.test(be) && /借方合计/.test(be), 'D1 科目借贷平衡（差额写进 detail）')
ok(/inventory_cost/.test(be), 'D2 库存期初必须有单位成本')
ok(/ar_prear/.test(be), 'D3 同一客户不许混挂应收与预收')
ok(/if blocking:/.test(be) && /不能锁定/.test(be), 'D4 校验不过时 lock 直接 400 并说明')

console.log('\n[E] 危险操作边界（错一次就是真金白银）')
ok(/已有库存/.test(be) && /不能在期初里覆盖/.test(be), 'E1 库存期初拒绝覆盖在跑库存')
ok(/inventory_logs/.test(be), 'E2 库存期初写流水留痕（change_type=opening）')
ok(/未\*\*自动冲回\*\*/.test(be) || /未.*自动冲回/.test(be), 'E3 删除库存期初时明示"库存不自动冲回"')
ok(!/round\(.*amount/.test(be), 'E4 金额不做四舍五入（只在显示层格式化）')

console.log('\n[F] 读接口不写库 + 路由登记')
ok(/def _status_lenient/.test(be), 'F1 读接口用 lenient 取状态（拿不到就按 open）')
const overviewBody = be.split('def opening_overview')[1] || ''
ok(!/INSERT OR IGNORE/.test(overviewBody.split('\n\n')[0]),
   'F2 读接口开头不做 INSERT OR IGNORE（会被 get_db 的 rollback 静默丢弃）')
ok(/"\/api\/opening\/": "data"/.test(beServer), 'F3 _PATH_MODULE_MAP 用带斜杠前缀（不抢 opening-balances）')
ok(/"\/api\/opening-balances": "accounts"/.test(beServer), 'F4 旧端点仍是 accounts（没被改成 data）')
ok(/include_router\(opening_router\)/.test(beServer), 'F5 server.py 注册 opening_router')

console.log('\n[G] 前端向导')
ok(/'\/api\/opening\/overview'/.test(pageSrc), 'G1 读概览')
ok(/'\/api\/opening\/entries'/.test(pageSrc), 'G2 写明细')
ok(/\/api\/opening\/entries\//.test(pageSrc) && /method: 'DELETE'/.test(pageSrc), 'G3 删除单行')
ok(/\/api\/opening\/lock/.test(pageSrc) && /\/api\/opening\/unlock/.test(pageSrc), 'G4 锁定 / 解锁')
ok(/解锁必须写原因|请写解锁原因/.test(page), 'G5 解锁要填原因')
ok(/v-for="\(t, i\) in types"/.test(pageSrc) && /ob-step/.test(pageSrc), 'G6 七步可见（左栏逐步）')

console.log(fail ? `\n  ❌ ${fail} / ${pass + fail} 项未通过` : `\n  ✅ 全部 ${pass} 项通过`)
process.exit(fail ? 1 : 0)
