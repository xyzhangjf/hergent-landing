/* 打印设置契约（v1014，2026-11-29）
   ────────────────────────────────────────────────────────────────────────
   钉住五件「改了不报错、下次一定出事」的事：

   A. `print` 模块四处同源：core._ALL_MODULES / MODULE_LABEL / _DEFAULT_PERMS['boss']
      / server._PATH_MODULE_MAP['/api/print']='print'，且前端 pages.js::/print.module='print'
      + permView.js 有勾选行。缺任一处 = 「有勾选框但接口 403」或「boss 看不到入口」。
   B. 前端按段标脏：`mark(section)` 逐段；保存成功只回填本段、只清本段脏标记。
      🔴 绝不允许「保存一段后重新拉全量覆盖 draft」—— 那会静默丢掉其它段未保存输入。
   C. `?tab=settings` 直达时 onMounted 显式加载（watch 不因初值触发）。
   D. 后端 DDL 按库文件路径记 ensured 集合（不是进程级 True），写走 get_db_tx、读走 get_db；
      时间筛用 date(printed_at)。
   E. 采购单打印计数接口同步写一条 print_logs，request_id 幂等。

   🔴 静态判据剥注释（代码注释里逐字写着旧口径，不剥会自撞假红）。
   🔴 必须显式注册进 tests/run-all.mjs。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FE = ROOT                                   // laozhangai-product/hergent-cn-v2
const BE = path.resolve(ROOT, '../../hergent-erp/server')  // 后端真身
const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')
const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/^\s*\/\/.*$/gm, '')

let pass = 0, fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) } else { fail++; console.log('  ❌ ' + msg) }
}

console.log('打印设置契约（v1014）\n')

// ── A 模块四处同源 ──────────────────────────────────────────
const core = strip(read(path.join(BE, 'core.py')))
const srv = strip(read(path.join(BE, 'server.py')))
// 🔴 pages.js / permView.js **只剥 `//` 行注释**，不剥块注释 —— 它们的目标文本在
//   代码行里，而文件里 `/* */` 有可能是字面量/正则片段；剥块注释会误吞整段（本契约
//   A6/A7 首版就因此假红）。core/server/vue 用完整 strip 无此问题。
const stripLines = (s) => s.replace(/^\s*\/\/.*$/gm, '')
const pages = stripLines(read(path.join(FE, 'src/constants/pages.js')))
const pv = stripLines(read(path.join(FE, 'src/constants/permView.js')))
ok(/"print"/.test(core.match(/_ALL_MODULES\s*=\s*\[[^\]]*\]/)?.[0] || ''),
  'A1 core._ALL_MODULES 含 print')
ok(/"print"\s*:\s*"打印"/.test(core), 'A2 core.MODULE_LABEL 有 print 译名')
ok(/"print"/.test(core.match(/"boss"\s*:\s*\[[^\]]*\]/)?.[0] || ''),
  'A3 core._DEFAULT_PERMS.boss 含 print（其余角色不给）')
ok(/"print"\s*:\s*\{[^}]*entries[^}]*"打印"/.test(core),
  'A4 core.MODULE_IMPACT.print.entries 含「打印」')
ok(/"\/api\/print"\s*:\s*"print"/.test(srv),
  'A5 server._PATH_MODULE_MAP["/api/print"]="print"（从 sales 拆出）')
ok(/'\/print'[\s\S]{0,120}module:\s*'print'/.test(pages),
  'A6 pages.js /print 挂 module:print（不再 module:null）')
ok(/\{\s*name:\s*'打印'\s*,\s*module:\s*'print'\s*\}/.test(pv),
  'A7 permView.js 系统组有「打印」勾选行')
// 其余角色不得含 print（默认只给 boss/admin）
const otherRoles = (core.match(/"(accountant|sales|guide|driver|staff|supervisor|distributor)"\s*:\s*\[[^\]]*\]/g) || [])
ok(otherRoles.every((r) => !/"print"/.test(r)),
  'A8 会计/业务员/导购/司机/员工/主管/分销商默认都不含 print')

// ── B 按段标脏、保存不覆盖别段 ──────────────────────────────
const vue = strip(read(path.join(FE, 'src/pages/Print.vue')))
ok(/function mark\(section\)\s*\{[\s\S]{0,200}dirty\[section\]\s*=\s*true/.test(vue),
  'B1 mark(section) 按段标脏（不是三段全脏）')
ok(!/markDirty\(\)/.test(vue) && !/function markDirty/.test(vue),
  'B2 旧的「三段全脏」markDirty 已移除')
ok(/@input="mark\('mobile'\)"|@change="mark\('mobile'\)"/.test(vue),
  'B3 手机版字段按段标脏')
ok(/@input="mark\('desktop'\)"|@change="mark\('desktop'\)"/.test(vue),
  'B4 电脑版字段按段标脏')
ok(/@input="mark\('paper'\)"|@change="mark\('paper'\)"/.test(vue),
  'B5 纸张字段按段标脏')
// 保存成功只回填本段、清本段；绝不重新拉全量覆盖 draft
const saveFn = vue.match(/async function save\(section\)[\s\S]*?\n\}/)?.[0] || ''
ok(/dirty\[section\]\s*=\s*false/.test(saveFn), 'B6 保存成功只清本段脏标记')
ok(/draft\[section\]/.test(saveFn), 'B7 保存成功只回填本段')
ok(!/printApi\.config\(\)/.test(saveFn),
  'B8 保存后不重新拉全量覆盖 draft（否则丢别段未保存输入）')

// ── C 直达加载 ──────────────────────────────────────────────
ok(/onMounted\(\(\)\s*=>\s*\{\s*if\s*\(tab\.value\s*===\s*'settings'\)\s*loadConfig\(\)\s*\}\)/.test(vue),
  'C1 onMounted 对 ?tab=settings 直达显式加载')

// ── D 后端数据层 ────────────────────────────────────────────
const pdb = strip(read(path.join(BE, 'print_db.py')))
ok(/_ENSURED_DBS\s*=\s*set\(\)/.test(pdb), 'D1 ensured 按集合记（非进程级 True）')
ok(/_db_file\(/.test(pdb) && /tenant_\{tid\}\.db|tenant_%d\.db|f"tenant_/.test(pdb),
  'D2 按租户库文件路径记 ensured（防 tenant_1 建完 tenant_10 炸）')
ok(/conn\.commit\(\)/.test(pdb), 'D3 lazy DDL 显式 commit')
ok(/with get_db_tx\(\)/.test(pdb) && /config_save/.test(pdb), 'D4 配置写走 get_db_tx')
ok(/date\(printed_at\)/.test(pdb), 'D5 打印记录按时间筛用 date()')
ok(/request_id/.test(pdb) && /SELECT id FROM print_logs WHERE request_id/.test(pdb),
  'D6 request_id 幂等防重复点击')

// ── E 采购单打印联动 ────────────────────────────────────────
const psi = strip(read(path.join(BE, 'routers/psi.py')))
const printFn = psi.match(/def psi_print_purchase_order[\s\S]*?\n    return \{"success": True, "order_id": oid/)?.[0] || ''
ok(/_db_po_bump_print/.test(printFn), 'E1 既有 print_count 计数保留')
ok(/print_db/.test(printFn) && /log_add/.test(printFn),
  'E2 同一动作同步写统一打印记录')
ok(/request\.query_params\.get\("request_id"/.test(printFn)
   && /f"po:\{oid\}/.test(printFn) && /request_id=_req_id/.test(printFn),
  'E3 打印记录带 request_id 幂等（优先客户端键，缺省 po: 前缀 uuid）')
ok(!/request_id=f"po:[^\n]*print_count/.test(printFn),
  'E4 request_id 不依赖 print_count（否则同单第二次打印被当重复丢日志）')
ok(/uuid4\(\)/.test(printFn), 'E5 无客户端幂等键时用 uuid 生成（每次点击唯一）')

console.log(`\n${pass}/${pass + fail} 通过`)
if (fail) process.exit(1)
