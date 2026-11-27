/* v1013 契约（阶段 2-1 第二段）：采购列表的列设置面板迁入共享件 `ColMenuPanel`。
 *
 * 为什么需要它（每一条都是「改了不报错、但下次一定出事」）：
 *   ① **面板又长出第二份** —— 迁之前它就是这个状态：`ColMenuPanel` 一份 + 采购页自绘一份。
 *      两套代码同一件事（草稿制、冻结列、拖拽、云端持久化），v881/v1008 每次都得改两处。
 *      本仓已有一类专项缺陷叫「同一条规则抄多份 ⇒ 漏抄那份出错」。
 *      故钉死：`class="col-set-modal"` 全仓只许出现在 `components/ColMenuPanel.vue`。
 *   ② **默认勾选口径被"统一"** —— 共享件是「可选列默认全开，除非 `def:false`」，
 *      采购页是「`on===true` 才显示」（30 列里有 14 列默认收起）。
 *      谁把 `is-default-on` 注掉，点「恢复默认勾选」就会把 29 列全勾上 —— 横向直接炸开，
 *      而"恢复默认"这四个字看上去还很对。
 *   ③ **拖拽把当前视图外的列删掉** —— 面板渲染序列 = `colOrder` 的有效项，
 *      而采购单 / 退货单两张列集不同。若拿过滤后的序列回写 `colOrder`，
 *      在退货视图拖一下，采购单专属列就从顺序里**静默消失**（表格列少几列，零报错）。
 *   ④ **「恢复默认顺序」变回假控件** —— 原判据是 `canReorder || canFreeze`，
 *      只要宿主有拖序能力就画按钮，但没传 `onResetLayout` 时点了什么都不做。
 *      本组件注释从 v1008 起就写着「不传则该按钮不出现」，实现反着来。
 *
 * 只扫"会真正执行"的内容（剥掉 HTML 注释与块注释）。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')
const strip = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '')

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name.endsWith('.vue')) out.push(p)
  }
  return out
}

const PANEL = strip(read('src/components/ColMenuPanel.vue'))
const PUR_RAW = read('src/pages/inventory/InvPurchaseList.vue')
const PUR = strip(PUR_RAW)
const TRANS = strip(read('src/pages/inventory/InvTransferList.vue'))
const SALE = strip(read('src/pages/inventory/InvSaleList.vue'))

/* ══ ① 全仓只有一份面板实现 ══════════════════════════════════════════ */
console.log('\n── A. 面板实现唯一 ──')
const owners = walk(path.join(ROOT, 'src'))
  .filter(f => /class="col-set-modal"/.test(strip(fs.readFileSync(f, 'utf8'))))
  .map(f => path.relative(path.join(ROOT, 'src'), f).replace(/\\/g, '/'))
/* `/forecast` 是**已登记的第三份**（v400 起，带"列方案"那一轴，本轮不动 ——
   收编它要连列方案一起搬，属独立一项）。除它之外再多一处就是回归。 */
const KNOWN = ['components/ColMenuPanel.vue', 'pages/Forecast.vue']
const extraOwners = owners.filter(f => !KNOWN.includes(f))
ok(owners.includes('components/ColMenuPanel.vue') && extraOwners.length === 0,
  'A1 `col-set-modal` 只出现在共享件（外加已登记的 Forecast）—— 没有新增自绘面板',
  JSON.stringify(owners))
ok(!/<Teleport[^>]*to="body"/.test(PUR), 'A2 采购页不再自己 Teleport 面板到 body')
ok(!/\buseColDraft\s*\(/.test(PUR), 'A3 采购页不再自己解 useColDraft（草稿状态机只有共享件一份）')
ok(!/\buseColMenu\s*\(/.test(PUR), 'A4 采购页不再自己解 useColMenu（开合 / Esc 只有共享件一份）')

/* ══ ② 采购页的接线（差异全部走 props / 插槽） ══════════════════════ */
console.log('\n── B. 采购页接共享件的方式 ──')
ok(/<ColMenuPanel/.test(PUR), 'B1 用 <ColMenuPanel>')
for (const p of ['col-list', 'is-visible', 'toggle-col', 'reset-cols', 'col-order',
  'frozen-key', 'freeze-keys', 'fixed-frozen', 'on-reorder', 'on-freeze']) {
  ok(new RegExp(':' + p + '="').test(PUR), `B2 传了必需 prop \`:${p}\``)
}
ok(/:is-default-on="/.test(PUR), 'B3 传了 `is-default-on`（默认勾选口径，见 ②）')
ok(/:note="/.test(PUR), 'B4 传了 `note`（说明文案要交代自定义字段与恢复默认）')
ok(!/:on-reset-layout=/.test(PUR), 'B5 **不传** `on-reset-layout`（本页的"恢复默认"是另一件事，放在 #extra 里）')
ok(/<template\s+#name-extra="\{[^}]*col[^}]*\}"/.test(PUR), 'B6 用 `#name-extra` 放自定义字段的改名 / 删除')
ok(/<template\s+#extra>/.test(PUR), 'B7 用 `#extra` 放「新增字段 / 恢复默认」整块')
ok(/<template\s+#name-extra/.test(PUR) && /col\.custom/.test(PUR), 'B8 改名按钮按 `col.custom` 判断（不是每行都画）')

/* ══ ③ 共享件的口径注入：默认必须「不传即旧行为」 ═══════════════════ */
console.log('\n── C. ColMenuPanel 的可选口径 ──')
ok(/isDefaultOn:\s*\{\s*type:\s*Function,\s*default:\s*null/.test(PANEL),
  'C1 `isDefaultOn` 默认 null（不传 ⇒ 20 个宿主页口径不变）')
ok(/note:\s*\{\s*type:\s*String,\s*default:\s*''/.test(PANEL),
  "C2 `note` 默认 ''（不传 ⇒ 文案不变）")
ok(/typeof props\.isDefaultOn === 'function'/.test(PANEL),
  'C3 initDraft 里有注入分支（不注入就退回 `def !== false`）')
ok(/if\s*\(props\.note\)\s*return\s*props\.note/.test(PANEL), 'C4 noteText 优先用宿主页文案')
ok(/v-if="typeof onResetLayout === 'function'"/.test(PANEL),
  'C5 「恢复默认顺序」按钮按**有没有回调**显示（不摆点了没反应的按钮）')
ok(!/v-if="canReorder \|\| canFreeze"[^>]*onResetLayoutClick/.test(PANEL),
  'C6 已不再用 `canReorder || canFreeze` 判这个按钮')

/* ══ ④ 拖拽不得丢掉当前视图之外的列 ═════════════════════════════════ */
console.log('\n── D. 拖拽换序（不许静默丢列）──')
const dropFn = (PUR.match(/function onColDrop[\s\S]*?\n\}/) || [''])[0]
ok(dropFn.length > 0, 'D1 onColDrop 存在')
ok(/colOrder\.value\.slice\(\)/.test(dropFn), 'D2 以**完整** colOrder 为底做移动（slice，不是过滤后的序列）')
ok(/a\.indexOf\(toKey\)/.test(dropFn), 'D3 落点按 toKey 定位（面板下标 ≠ colOrder 下标时必须这样）')
ok(!/colOrder\.value\s*=\s*seq(\.slice\(\))?\s*$/.test(dropFn), 'D4 不得把过滤后的 seq 回写成 colOrder')
ok(/for \(const k of seq\) if \(!a\.includes\(k\)\) a\.push\(k\)/.test(dropFn),
  'D5 未登记的追加项补到末尾（让 a 能按下标对齐面板序列）')

/* ══ ⑤ 其它宿主页不受影响 ═══════════════════════════════════════════ */
console.log('\n── E. 其它两个进销存列表页 ──')
ok(/:on-reset-layout="onResetLayout"/.test(TRANS), 'E1 调拨列表仍传 onResetLayout（C5 改判据后按钮不会消失）')
ok(/:on-reset-layout="onResetLayout"/.test(SALE), 'E2 销售列表仍传 onResetLayout')
ok(!/:is-default-on=/.test(TRANS) && !/:is-default-on=/.test(SALE),
  'E3 两页没传 is-default-on ⇒ 口径保持「默认全开」不变')

/* ══ ⑥ 符号检查器要认作用域插槽 ═════════════════════════════════════ */
console.log('\n── F. SFC 符号检查器 ──')
const CHK = read('tests/sfc-symbols.contract.mjs')
ok(/v-slot/.test(CHK) && /tplLocals\.add/.test(CHK),
  'F1 检查器把作用域插槽的解构变量当模板局部变量（否则 `#slot="{ col }"` 被误判未定义）')

console.log(failed ? `\nXX 有 ${failed} 条未通过` : '\nOK 采购页列设置面板与共享件一致')
process.exit(failed ? 1 : 0)
