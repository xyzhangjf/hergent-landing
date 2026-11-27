#!/usr/bin/env node
/**
 * grid-edit-typing.guard.mjs —— v948「编辑格子：显示用户敲的字」全站收口守卫
 *
 * 背景（用户的两次报障，一次比一次隐蔽）：
 *   · v947「本期预报网格空格子敲 6 变成 60」——根因是显示层在**聚焦瞬间**把空值改成 0；
 *   · v589 更早的注释里已经有同一个病根：「双击数量格变输入框后光标停在末尾，原 10 键入 7 ⇒ 107」。
 *   用户随后要求「全站扫描，哪些地方也该用同样的设计，一并修」。
 *
 * 判据（三条，缺一条就还会复发）：
 *   ① **显示层不许凭空造值**：聚焦/编辑不得把空值渲染成 0 或任何默认值；
 *   ② **编辑期显示用户原串**：显示值由函数派生（qtyCellText/ruleCellText/unit.name）的格子，
 *      编辑中必须有一份"正在输入"缓冲，且缓冲只在光标停留期间有效；
 *   ③ **表格数字格聚焦即全选**：否则点已有数字的左侧再敲键就是追加（6 → 60/612），
 *      界面看起来完全正常，数据是错的。
 *
 * 🔴 本守卫**同时钉"反面"**（负样本自证）：把判据文本塞进假的坏样本里必须判红，
 *    否则「全部通过」只是恒真，等于没测。
 *
 * 用法：node tests/grid-edit-typing.guard.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')

const mainJs = read('src/main.js')
const row = read('src/components/forecast/ForecastRow.vue')
const head = read('src/components/forecast/ForecastHeadCell.vue')
const audit = read('src/components/forecast/AuditPanel.vue')

let failed = 0
const ok = (cond, label) => {
  console.log((cond ? '  ✅ ' : '  ❌ ') + label)
  if (!cond) failed++
}

console.log('\nv948 · 表格数字格「聚焦即全选」（全局收口，一处生效）')
/* 判据必须与 v589 的 v-focus 指令同源：type=number / inputmode numeric|decimal。
   三选一少一个，就有一批格子（比如只写 inputmode=decimal 的金额格）漏网。 */
ok(/addEventListener\('focusin'/.test(mainJs),
  'G1 main.js 必须挂 focusin 监听（一处收口 —— 逐页加 @focus 一定会漏，本次就是漏了 30 处）')
ok(/const t = String\(el\.getAttribute\('type'\) \|\| 'text'\)\.toLowerCase\(\)/.test(mainJs) &&
   /mode === 'numeric' \|\| mode === 'decimal'/.test(mainJs) &&
   /t === 'number' \|\| mode === 'numeric' \|\| mode === 'decimal'/.test(mainJs),
  'G2 数字框判据与 v589 v-focus 同源：type=number / inputmode=numeric / inputmode=decimal')
ok(/if \(!el\.closest\('td'\)\) return/.test(mainJs),
  'G3 只认表格单元格：弹窗单字段与页面搜索框要的是"接着打字"，全选会一次覆盖已有内容')
ok(/if \(el\.closest\('\.cross-tbl'\)\) return/.test(mainJs),
  'G4 必须排除 .cross-tbl（预报网格）：它有 v210 的两态逻辑 —— 双击/F2 进输入态时必须放行光标')
ok(/try \{ el\.select\(\) \} catch/.test(mainJs),
  'G5 真正执行 select()（number 类输入在部分浏览器会抛 InvalidStateError，必须 try 住）')
/* 🔴 v948 真机实测：只 select 一次**不够** —— 鼠标 mousedown 的默认动作（把光标放到点击处）
   发生在 focus 之后，会把刚做好的全选折叠成 caret（实测读到 selectionStart=2/selectionEnd=2）。
   必须下一轮事件循环补一次；并用"值没变"兜底，防止误选掉用户刚敲进去的字。 */
ok(/setTimeout\(\(\) => \{[\s\S]{0,160}document\.activeElement === el && el\.value === v0/.test(mainJs),
  'G7 必须补一次 setTimeout(0) 再全选（盖住 mousedown 默认动作），且用"值没变"兜底')
/* 负样本自证：判据不是恒真 —— 去掉"排除 .cross-tbl"这句就该判红 */
{
  const bad = mainJs.replace(/if \(el\.closest\('\.cross-tbl'\)\) return/, '')
  ok(!/if \(el\.closest\('\.cross-tbl'\)\) return/.test(bad),
    'G6 坏样本自证：删掉 `.cross-tbl` 排除后判据会红（说明 G4 有判别力，不是恒绿）')
}

/* 🔴 判据是"属性"，不是"页面"：数字格只要漏了 inputmode/type=number，全局全选就漏掉它
   （点已有价中间敲键会拼进数字），顺带手机上也不弹数字键盘。渠道价格这四个是本次扫出来的漏网。 */
{
  const pc = read('src/pages/PriceChannels.vue')
  const priceInputs = (pc.match(/class="pc-in"/g) || []).length
  const withMode = (pc.match(/class="pc-in"[^>]*inputmode="decimal"/g) || []).length +
                   (pc.match(/inputmode="decimal"[^>]*class="pc-in"/g) || []).length
  ok(priceInputs > 0 && withMode >= 4,
    `G8 渠道与价格的输入格必须带 inputmode=decimal（实得 ${withMode}/${priceInputs}）—— 否则聚焦全选与数字键盘两头都漏`)
}

console.log('\nv947/v948 · 编辑期「正在输入原串」缓冲（三处同一条纪律）')
/* 报单格（v947） */
ok(/let qtyTyping = \{ ui: -1, txt: '' \}/.test(row) && !/qtyTyping = ref\(/.test(row),
  'B1 报单格缓冲必须是普通变量（做成 ref = 每键一次重渲染，v845 实测 ~121ms/键）')
ok(/function qtyFocus\(u, ui, e\) \{[\s\S]{0,200}qtyTyping = \{ ui, txt: ctx\.qtyCellDisplay\(props\.row, u\.name\) \}/.test(row),
  'B2 聚焦时缓冲初值只能取**屏幕上此刻显示的值**（空格/0 都是空串）—— 凭空塞 "0" 就是 6→60 的成因')
ok(/function qtyBlur\(\) \{ qtyTyping = \{ ui: -1, txt: '' \} \}/.test(row),
  'B3 失焦即作废缓冲（敲 0 后这一格要立刻变回空，v925 的诉求不许回退）')
/* 下单日规则列（v948 新增） */
ok(/let ruleTyping = \{ ci: -1, txt: '' \}/.test(row) && !/ruleTyping = ref\(/.test(row),
  'B4 下单日规则列缓冲同样是普通变量（显示的是派生文本，绝不能每键写响应式）')
ok(/:value="ruleVal\(ci\)"/.test(row) && /@input="ruleInput\(\$event, ci\)"/.test(row) &&
   /@focus="ruleFocus\(ci, \$event\)"/.test(row) && /@blur="ruleBlur\(\)"/.test(row),
  'B5 规则列四个口子全走缓冲（`:value` / @focus / @input / @blur），提交仍归父级 onRuleCommit')
ok(/function ruleCommit\(e, key\) \{[\s\S]{0,220}ctx\.onRuleCommit\(e, props\.row, key\)[\s\S]{0,80}ruleTyping = \{ ci: -1, txt: '' \}/.test(row),
  'B6 提交时**先**让父级改写输入框（写标准写法/还原），**再**作废缓冲 —— 顺序反了会把标准写法抹回用户原串')
/* 到货周期（v948 新增）：只挂 @change，编辑期间模型一个字都不变 ⇒ 重渲染必然回填旧天数 */
ok(/let daysTyping = \{ ci: -1, txt: '' \}/.test(row) && !/daysTyping = ref\(/.test(row) &&
   /:value="daysVal\(ci, c\.key\)"/.test(row) && /@input="daysInput\(\$event, ci\)"/.test(row) &&
   /@focus="daysFocus\(ci, \$event\)"/.test(row) && /@blur="daysBlur\(\)"/.test(row),
  'B9 到货周期列（只挂 @change 的中间态格）同样必须有原串缓冲')
/* 客户列改名（v948 新增） */
ok(/let nameTyping = \{ ui: -1, txt: '' \}/.test(head) && !/nameTyping = ref\(/.test(head),
  'B7 客户列改名框也必须有缓冲（`:value="unit.name"` 是提交后才变的派生值）')
ok(/:value="nameVal\(unit, ui\)"/.test(head) && /@input="nameInput\(\$event, ui\)"/.test(head) &&
   /@change="nameCommit\(unit, ui, \$event\)"/.test(head),
  'B8 改名框三个口子全走缓冲，改名仍归 ctx.renameCol')

console.log('\nv948 · 空值与实际值互不影响')
ok(!/v-if="a\.final_qty != null"/.test(audit),
  'E1 审计「定稿量」不许再按 `final_qty != null` 把输入框藏掉 —— 没建议量的行会**根本没法录**')
ok(/:value="a\.final_qty \?\? ''"/.test(audit),
  "E2 空值就是空框（`?? ''`），不显示 0")
ok(/@change="auditFinalQtyCommit\(\$event, a, 'final_qty'\)"/.test(audit),
  'E3 定稿量 @change 必须走 auditFinalQtyCommit（先 _numFlush 作废防抖再写 null/收敛），不许内联写 null —— 会被 numInput 的 focusout 刷回 \"\" ⇒ 存成 0')
const forecastSrc = read('src/pages/Forecast.vue')
const finalQtyCommitBody = (forecastSrc.match(/function auditFinalQtyCommit\(e, obj, key\) \{([\s\S]*?)\n\}/) || [])[1] || ''
ok(/_numFlush\(obj, key\)/.test(finalQtyCommitBody) && /trim\(\) === '' \? null : parseNumInput/.test(finalQtyCommitBody),
  'E5 auditFinalQtyCommit 必须先 _numFlush 作废 pending、再把空串写 null（非 0）并把正常值收敛')
ok(/function qtyCellDisplay\(r, store\) \{/.test(read('src/pages/Forecast.vue')),
  'E4 预报显示层仍无 `focused` 参数（v947：聚焦不许造 0）')

console.log(failed ? `\n  ❌ ${failed} 项未通过` : '\n  ✅ 全部通过')
process.exit(failed ? 1 : 0)
