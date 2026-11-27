/* v1013 契约（阶段 2-1）：列表页外壳 `PsiListShell` 抽取的边界与回归钉子。
 *
 * 为什么需要它（这三条都属于「改了没报错、但下次一定出事」）：
 *   ① **`.inv-page` 被"顺手"上提到全局** —— 全仓 12 个页面在用这个类，且声明不一致
 *      （4 页 `display:block`、3 个建单页 `min-height:100%`）。上提到 `psi-list.css`
 *      后与它们同权重 (0,1,0)，胜负由样式加载顺序决定 ⇒ 构建顺序一变就漂。
 *      本仓铁律明令禁止「靠顺序赢」，故这里钉死：全局文件里**不许**出现它的规则。
 *   ② **四态分支又长回页面里** —— 抽壳的全部价值就是把
 *      `Skeleton / 错误态 + 重试 / 空态 + EmptyState` 这一组收成一份。
 *      一旦有人在宿主页重新手写，壳就退化成"多套了一层 div"，比不抽更糟。
 *   ③ **云端列设置 page 键被顺手统一大小写** —— `INV-TRANSFER-LIST` / `purchase`
 *      这些字符串是 `ui_col_prefs` 的**主键**，改了等于把用户调过的列宽/冻结/顺序
 *      全部变成读不到的孤儿行（R-3）。本批一个字都不许动。
 *
 * 只扫"会真正执行"的内容（剥掉 HTML 注释与块注释）—— 本仓已有多次
 * 「扫到注释里的示例」的误报。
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

const SHELL = strip(read('src/components/PsiListShell.vue'))
const SHELL_RAW = read('src/components/PsiListShell.vue')
const CSS = strip(read('src/styles/psi-list.css'))
const TRANS = strip(read('src/pages/inventory/InvTransferList.vue'))
const PUR = strip(read('src/pages/inventory/InvPurchaseList.vue'))
const SALE = strip(read('src/pages/inventory/InvSaleList.vue'))

/* ══ ① 壳本身：四态 + 插槽 ══════════════════════════════════════════ */
console.log('\n── A. PsiListShell 的四态与插槽 ──')
ok(/<Skeleton\s+v-if="loading"/.test(SHELL), 'A1 加载态由壳统一渲染（Skeleton v-if=loading）')
ok(/v-else-if="error"/.test(SHELL) && /state-error/.test(SHELL), 'A2 错误态由壳统一渲染')
ok(/@click="\$emit\('retry'\)"/.test(SHELL), 'A3 错误态的重试按钮 emit retry（不给宿主页留第二个出口）')
ok(/v-else-if="empty"/.test(SHELL) && /<EmptyState/.test(SHELL), 'A4 空态由壳统一渲染（EmptyState）')
ok(/<slot\s+v-else\s*\/>/.test(SHELL), 'A5 有数据时走默认插槽（表格仍归宿主页）')
for (const s of ['filter', 'tabs', 'notice', 'empty-extra']) {
  ok(new RegExp(`<slot\\s+name="${s}"`).test(SHELL), `A6 插槽 #${s} 存在`)
}
ok(!/class="card[^"]*filter"/.test(SHELL), 'A7 壳**不**给筛选卡外壳（各页私有前缀挂 scoped，壳改名会让样式全失效）')
ok(!/<table/.test(SHELL), 'A8 壳**不**吞表格本体（colgroup/冻结偏移各页差异大）')

/* ══ ② 关键：`.inv-page` 只许在壳的 scoped 里 ══════════════════════ */
console.log('\n── B. `.inv-page` 的作用域（本批最大的坑）──')
/* 剥注释后再找选择器规则：`^\\.inv-page\\s*\\{` 只命中「行首的规则」，注释已剥掉。 */
const cssHasRule = /^\.inv-page\s*\{/m.test(CSS)
ok(!cssHasRule, 'B1 全局 psi-list.css **不含** `.inv-page{...}` 规则（12 个页面在用，同权重靠顺序决胜）')
const shellStyle = (SHELL_RAW.match(/<style scoped>([\s\S]*?)<\/style>/) || [, ''])[1]
ok(/\.inv-page\s*\{/.test(shellStyle), 'B2 壳自己的 <style scoped> 里有 `.inv-page` 规则（scoped ⇒ 权重 (0,2,0) 且零外溢）')
ok(/display:\s*flex/.test(shellStyle) && /flex-direction:\s*column/.test(shellStyle),
   'B3 壳的规则是 flex 列（列表卡 flex:1 撑满、表体自滚 = 表头/合计行冻结的前提）')

/* ══ ③ 已迁移的页：四态分支必须从宿主页消失 ══════════════════════ */
console.log('\n── C. 调拨列表已迁入，且没有留下第二份四态 ──')
ok(/<PsiListShell/.test(TRANS), 'C1 调拨列表根元素是 PsiListShell')
ok(!/<Skeleton\s+v-if="loading"/.test(TRANS), 'C2 调拨页没有自己的 Skeleton 分支')
ok(!/class="state-error"/.test(TRANS), 'C3 调拨页没有自己的错误态分支')
ok(!/<EmptyState/.test(TRANS), 'C4 调拨页没有自己的空态组件（空态交给壳的 props）')
ok(!/\.inv-page\s*\{/.test((TRANS.match(/<style scoped>([\s\S]*?)<\/style>/) || [, ''])[1]),
   'C5 调拨页 scoped 里不再留 `.inv-page` 规则（第二份就是第二个真相来源）')
ok(/:empty-action-label="canWrite \? '新建' \+ title : ''"/.test(TRANS),
   'C6 空态按钮跟着写权限开关（没权限时不摆一个点了 403 的按钮）')

/* ══ ④ 销售列表已迁入（v1013 第二段）════════════════════════════════ */
console.log('\n── D. 销售列表已迁入，且没有留下第二份四态 ──')
ok(/<PsiListShell/.test(SALE), 'D1 销售列表根元素是 PsiListShell')
ok(!/<Skeleton\s+v-if="loading"/.test(SALE), 'D2 销售页没有自己的 Skeleton 分支')
ok(!/class="state-error"/.test(SALE), 'D3 销售页没有自己的错误态分支')
ok(!/<EmptyState/.test(SALE), 'D4 销售页没有自己的空态组件（空态交给壳的 props）')
ok(!/\.inv-page\s*\{/.test((SALE.match(/<style scoped>([\s\S]*?)<\/style>/) || [, ''])[1]),
   'D5 销售页 scoped 里不再留 `.inv-page` 规则（第二份就是第二个真相来源）')
/* 本页的空态图标是 `receipt`（销售单），调拨是 `refresh` —— 壳不猜图标，必须由宿主页给。
   写错/漏写不会报错，只会静默兜底成齿轮图标，故钉死。 */
ok(/empty-icon="receipt"/.test(SALE), 'D6 空态图标是 receipt（不是壳的默认 inbox / 调拨的 refresh）')
/* 空态文案的两档（有筛选 / 无筛选）× 两视图（销售单 / 退货单）必须原样搬进 props：
   少一档就会在「筛空了」时说「还没有销售单」，在退货视图下说成销售单。 */
ok(/hasFilter[\s\S]{0,160}?当前条件下没有[\s\S]{0,60}?退货单[\s\S]{0,60}?销售单/.test(SALE),
   'D7 空态文案保留「有筛选」那一档，且分销售单 / 退货单两种说法')
ok(/还没有退过货[\s\S]{0,40}?还没有销售单/.test(SALE),
   'D8 空态文案保留「无筛选」那一档（退货视图说"还没有退过货"）')
/* 四个插槽缺一个就是内容整块消失（slot 未提供 = 该段不渲染，零报错）。 */
;['filter', 'tabs', 'notice'].forEach((s2, i) => {
  ok(new RegExp(`<template #${s2}>`).test(SALE), `D${9 + i} <template #${s2}> 存在（缺了整段静默不渲染）`)
})
/* 列设置面板的 4 个视图键在迁移中一个都不能换（R-3 的销售侧）。 */
ok(/useColSettings\('INV-SALE-LIST'/.test(SALE) && /useColSettings\('INV-SALE-RETURN-LIST'/.test(SALE),
   'D12 面板仍按视图取云端配置（两套 page 键原样未动）')

/* ══ ⑤ 采购列表已迁入（v1013d，三页中最后一张）═════════════════════ */
console.log('\n── E. 采购列表已迁入，且没有留下第二份四态 ──')
ok(/<PsiListShell/.test(PUR), 'E1 采购列表根元素是 PsiListShell')
ok(!/<Skeleton\s+v-if="loading"/.test(PUR), 'E2 采购页没有自己的 Skeleton 分支')
ok(!/class="state-error"/.test(PUR), 'E3 采购页没有自己的错误态分支')
ok(!/<EmptyState/.test(PUR), 'E4 采购页没有自己的空态组件（空态交给壳的 props）')
ok(!/\.inv-page\s*\{/.test((PUR.match(/<style scoped>([\s\S]*?)<\/style>/) || [, ''])[1]),
   'E5 采购页 scoped 里不再留 `.inv-page` 规则（第二份就是第二个真相来源）')
/* 本页空态图标是 `inbox`（与壳默认同值，但显式给 —— 漏给会静默兜底成齿轮，
   而采购页旧骨架用的正是 inbox，写错会造成视觉变化）。 */
ok(/empty-icon="inbox"/.test(PUR), 'E6 空态图标显式给 inbox（采购页旧空态就是它）')
/* 空态文案两档 × 两视图（采购单 / 退货单）原样进 props。 */
ok(/当前条件下没有单据[\s\S]{0,40}?还没有退过货[\s\S]{0,40}?还没有单据/.test(PUR),
   'E7 空态文案四档都在（有筛选「没有单据」/ 无筛选「退过货」「还没有单据」）')
/* 本页比另两张多的三块，各走各的插槽 —— 缺一个就是整块静默消失。 */
;['filter', 'tabs', 'notice', 'empty-extra'].forEach((s2, i) => {
  ok(new RegExp(`<template #${s2}>`).test(PUR), `E${8 + i} <template #${s2}> 存在（草稿/页签/批量结果/退货说明各就各位）`)
})
/* 草稿区（仅退货 + 有待审核草稿）必须在 #filter 里，不能随四态消失。 */
ok(/<template #filter>\s*<div v-if="isReturn && drafts.length"/.test(PUR),
   'E12 待审核退货草稿条在 #filter 首元素（始终可见，不受 loading/empty 影响）')
/* 退货空态「两条路都能建」的补充说明进 #empty-extra，且文案未被改写。 */
ok(/<template #empty-extra>[\s\S]{0,400}?可以直接新建[\s\S]{0,120}?转单为/.test(PUR),
   'E13 退货「两条路都能建」说明在 #empty-extra（在描述后、按钮前）')

/* ══ ⑥ R-3：云端列设置 page 键一个字都没动 ═════════════════════════ */
console.log('\n── F. 云端列设置 page 键（R-3，改了 = 用户列宽/冻结/顺序全丢）──')
ok(/useColSettings\('INV-TRANSFER-LIST'/.test(TRANS), "F1 调拨页 page 键仍是 'INV-TRANSFER-LIST'（历史大小写，别统一）")
ok(/useColSettings\('INV-SALE-LIST'/.test(SALE), "F2 销售页 page 键仍是 'INV-SALE-LIST'")
ok(/useColSettings\('INV-SALE-RETURN-LIST'/.test(SALE), "F3 销售退货 page 键仍是 'INV-SALE-RETURN-LIST'")
ok(/useColPrefs\('purchase'/.test(PUR), "F4 采购页 page 键仍是 'purchase'")

console.log('\n────────────────────────────────────────')
if (failed) { console.log(`🔴 失败 ${failed} 条`); process.exit(1) }
console.log('✅ 全部通过')
