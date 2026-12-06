/* ㊿·e　资金模块：词汇归一化 + 合计必须来自服务端（v1012）
   ────────────────────────────────────────────────────────────────────────
   修的是什么（2026-11-27 只读实测真实租户 1 后确认，不是推测）：

   ① **类型 / 状态存在两套词汇**：新建单写英文 key（`receipt`/`posted`），
      历史导入的 **8,649 张**写中文标签（`收款单`/`已审核`）。代码全程只认英文 key
      ⇒ 28 个资金单据页（每页钉死一个 docType）在真实账上**全是空表**，
      一张单都看不见；状态列整列显示「未知」。**这个模块上线以来在真实数据上从未显示过一行。**
   ② **`party_type` 全为空串、`party_id` 全为 0** ⇒ 客户/供应商对账单、
      员工欠款三页永远空表（与①是两个独立原因）。
   ③ **列表 limit 与前端求和**：`/funds/docs` limit=50、`/funds/flow` limit=200、
      银行对账 5,156 条，而前端把「当前页之和」标成「本页合计」，页面从不说明还差多少。
      银行对账还多一层：**先截断后过滤**（全账户取 200 条再筛银行 ⇒ 可能整页空）。

   本契约钉住前端侧不许回退的六件事：
     A. 资金页面不许再出现 `pageTotals` / 「本页合计」（剥注释后判定）；
     B. 单据页 / 对账单 / 银行对账 / 余额表都要消费服务端 `summary`（余额表是 `opening_total`）；
     C. 被 limit 截断时必须说出来，不许静默 —— 没分页器的页写「共 N 条（显示最近 M 条）」；
        单据页自 v1022 起接了服务端分页器（能翻到全部），改为钉「PsiPager + 服务端 total」；
     D. 状态文案必须走 `normFundStatus`，别名表必须含「已审核」；
     E. 单据页的状态判断（过账/作废按钮）也要走归一化，不许直接比 `'draft'`；
     F. 对账单不许再叫「应收 / 应付 / 期末余额」—— 本模块只有收付款单据，没有应收台账。

   🔴 静态判据一律**剥注释**：这些页面里逐字写着「原先标『本页合计』」的说明，
      不剥会自撞假红（psi-list-summary 同族踩过）。
   🔴 必须显式注册进 tests/run-all.mjs（runner 不自动扫描 *.contract.mjs）。
*/

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FUNDS = path.join(ROOT, 'src/pages/funds')
const read = (p) => fs.readFileSync(p, 'utf8')
const readIf = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')

const stripJs = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/^\s*\/\/.*$/gm, '')

let pass = 0
let fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) } else { fail++; console.log('  ❌ ' + msg) }
}

const pages = ['FundsDoc.vue', 'FundsStatement.vue', 'FundsBankReconcile.vue', 'FundsBalance.vue', 'FundsFlow.vue']
const src = {}
for (const f of pages) src[f] = stripJs(read(path.join(FUNDS, f)))

console.log('\n── A. 不许再出现「前端对当前页求和」──')
for (const f of pages) {
  ok(!/\bpageTotals\b/.test(src[f]), `${f} 无 pageTotals`)
  ok(!src[f].includes('本页合计'), `${f} 无「本页合计」字样`)
}

console.log('\n── B. 合计必须消费服务端 summary ──')
ok(/summary\.value\s*=|const summary = ref/.test(src['FundsDoc.vue']), 'FundsDoc 有 summary 状态')
ok(/dl\.summary/.test(src['FundsDoc.vue']), 'FundsDoc 从接口取 summary')
ok(/by_status/.test(src['FundsDoc.vue']), 'FundsDoc 的 KPI 读 by_status（不是遍历当前页）')
ok(/summary\.value/.test(src['FundsStatement.vue']), 'FundsStatement 消费 summary')
ok(/d\.summary/.test(src['FundsStatement.vue']), 'FundsStatement 从接口取 summary')
ok(/summary\.value/.test(src['FundsBankReconcile.vue']), 'FundsBankReconcile 消费 summary')
ok(/d\.summary/.test(src['FundsBankReconcile.vue']), 'FundsBankReconcile 从接口取 summary')
ok(/opening_total/.test(src['FundsBalance.vue']), 'FundsBalance 读服务端 opening_total')
ok(/d\.total/.test(src['FundsBalance.vue']), 'FundsBalance 读服务端 total')

console.log('\n── C. 被 limit 截断必须说出来 ──')
/* 🔴 v1022：FundsDoc 已接**服务端分页器**（PsiPager，翻页重新请求）—— 用户能自己翻到全部，
   不再存在「只给最近 50 张、还不告诉你」的静默截断 ⇒ 「显示最近 N 张」这句对单据页
   **不再适用**（写了反而是错的：用户明明能翻到第 2 页，界面却说只显示最近 50 张）。
   故单据页这条改为钉「分页器 + 服务端 total」：有分页器 = 用户能看全，比一句提示更强。
   银行对账 / 资金流水两页**没有**分页器，原判据一字不动。 */
ok(/PsiPager/.test(src['FundsDoc.vue']) && /total\.value\s*=/.test(src['FundsDoc.vue']),
  'FundsDoc 接了分页器并读服务端 total（不再静默截断）')
ok(/显示最近/.test(src['FundsBankReconcile.vue']), '银行对账写出「显示最近 N 条」')
ok(/共 \$\{/.test(src['FundsFlow.vue']), '资金流水写出「共 N 条」')

console.log('\n── D. 状态词汇归一化 ──')
const labels = stripJs(read(path.join(ROOT, 'src/constants/fundLabels.js')))
ok(/export const FUND_STATUS_ALIAS/.test(labels), 'fundLabels 有 FUND_STATUS_ALIAS 别名表')
ok(/已审核/.test(labels) && /'posted'/.test(labels), '别名表含「已审核」→ posted')
ok(/export function normFundStatus/.test(labels), '导出 normFundStatus')
ok(/normFundStatus\(s\)/.test(labels), 'fundStatusText/Tag 内部走归一化')

console.log('\n── E. 单据页状态判断也要归一化 ──')
ok(!/d\.status === 'draft'/.test(src['FundsDoc.vue']), 'FundsDoc 不再直接比 d.status === \'draft\'')
ok(/normFundStatus\(d\.status\)/.test(src['FundsDoc.vue']), 'FundsDoc 用 normFundStatus 判状态')

console.log('\n── F. 对账单不许自称「应收 / 应付 / 期末余额」──')
ok(!/期末余额|应收<|应付</.test(src['FundsStatement.vue']), '对账单表头无「应收/应付/期末余额」')
ok(/收款<\/th>/.test(src['FundsStatement.vue']) && /净额<\/th>/.test(src['FundsStatement.vue']), '对账单表头为「收款 / 付款 / 净额」')

/* 后端 funds_db.py 不在本仓（长期问题：6 个活路由模块 git 与本机全无），
   存在时才校验，避免把「文件不在」伪装成「代码正确」。 */
const be = readIf(path.join(ROOT, '..', '.workbuddy', 'remote-erp', 'funds_db.py'))
if (be) {
  console.log('\n── G. 后端（存在副本才校验）──')
  const py = be.replace(/^\s*#.*$/gm, '')
  ok(/def doc_summary/.test(py), 'funds_db 有 doc_summary')
  ok(/_EXTRA_TYPE_PARTY/.test(py), 'funds_db 有 DOC_META 之外的补充类型表')
  ok(/预收退款单/.test(py), '补充类型表含「预收退款单」（漏了客户对账少 118 万）')
  ok(/def _type_clause/.test(py) && /def _status_clause/.test(py), 'funds_db 有类型/状态 WHERE 归一化')
  ok(/BANK_FLOW_LIMIT/.test(py), '银行对账有独立 limit 并可上报 truncated')
} else {
  console.log('\n  ⚠️  后端 funds_db.py 不在本仓，跳过 G 组（不是通过，是没得查）')
}

console.log(`\nRESULT: ${fail === 0 ? 'PASSED' : 'FAILED'} (${pass} passed, ${fail} failed)`)
process.exit(fail === 0 ? 0 : 1)
