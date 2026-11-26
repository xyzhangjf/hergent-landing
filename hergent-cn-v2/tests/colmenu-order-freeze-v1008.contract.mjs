/* v1008 契约：列设置「拖拽排序 + 冻结列」共用件化，与「参考成本价」角色闸门。
 *
 * 为什么需要它（这一批的缺陷都属于"看着对、其实没接上"，零报错）：
 *   ① **假控件**：把「冻结列 / 调整顺序」两列无条件画在面板上，而宿主页的表头仍是
 *      写死的 v-if ⇒ 拖了不动、点了不冻，界面上没有任何提示（`ColMenuPanel` 头部
 *      那条老注释警告的正是这件事）。
 *   ② **静默丢列**：`colOrder` 里没有登记的新列若不在渲染时补到末尾，升级后新增的列
 *      会从面板里整片消失，用户读成"我的字段没了"（采购页 v415 踩过一次）。
 *   ③ **配置丢失**：改云端 page 键 / 改 cfg 结构 ⇒ 用户存过的列显隐一次性归零。
 *      本批要求：page 键不动；没开能力的页面写出去的 cfg 与改动前逐字一致。
 *   ④ **进货价泄漏**：参考成本价若只按"列显隐"控制，业务员勾一下就能看到成本。
 *
 * 只扫"会真正执行"的内容（剥掉 HTML / 块注释）—— 本仓已有多次"扫到注释里的示例"的误报。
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
/** 取一个函数体（非贪婪到第一个行首 `}`） */
const fnBody = (src, name) => {
  const m = src.match(new RegExp('function\\s+' + name + '\\s*\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}'))
  return m ? m[0] : ''
}

const CS = strip(read('src/composables/useColSettings.js'))
const PANEL = strip(read('src/components/ColMenuPanel.vue'))
const SALE = strip(read('src/pages/inventory/InvSaleList.vue'))
const TRANS = strip(read('src/pages/inventory/InvTransferList.vue'))
const FORM = strip(read('src/pages/inventory/new/SaleDocForm.vue'))
const ROLES = strip(read('src/constants/roles.js'))

/* ── ① 共享件：能力默认关闭，老页面零影响 ── */
console.log('① 共享件默认关闭（27 个宿主页零影响）')
{
  ok(/useColSettings\s*\(page,\s*colList,\s*opts\s*=\s*\{\}\)/.test(CS),
    '签名带第三参数且默认 {}（不传 = 老行为）')
  ok(/const\s+orderable\s*=\s*opts\.orderable\s*===\s*true/.test(CS)
    && /const\s+freezeable\s*=\s*opts\.freezeable\s*===\s*true/.test(CS),
    '两个能力用 === true 严格判定（不给 truthy 留后门）')
  // snapshot：order / frozen 必须挂在 if (orderable) / if (freezeable) 里
  const snap = fnBody(CS, '_snapshot')
  ok(!!snap, '  └ 找到 _snapshot 函数体')
  ok(/if\s*\(orderable\)\s*o\.order\s*=/.test(snap), 'cfg 里 order 只在开启排序时才写')
  ok(/if\s*\(freezeable\)\s*o\.frozen\s*=/.test(snap), 'cfg 里 frozen 只在开启冻结时才写')
  ok(!/o\.(order|frozen)\s*=/.test(snap.replace(/if\s*\((orderable|freezeable)\)\s*o\.(order|frozen)\s*=[^;\n]*;?/g, '')),
    '  └ 没有"无条件写 order/frozen"的分支（否则老页面 cfg 结构被改）')
  // apply：读 cfg.order / cfg.frozen 也必须在能力判定里
  ok(/if\s*\(orderable\s*&&\s*cfg\s*&&\s*Array\.isArray\(cfg\.order\)/.test(CS),
    'apply 只在开启排序时读 cfg.order')
  ok(/if\s*\(freezeable\s*&&\s*cfg\s*&&\s*typeof\s+cfg\.frozen\s*===\s*'string'/.test(CS),
    'apply 只在开启冻结时读 cfg.frozen')
}

/* ── ② 面板：不传能力 = 不出现那两列（不摆假控件） ── */
console.log('② 面板：能力由宿主页显式声明')
{
  ok(/const\s+canReorder\s*=\s*computed\(\(\)\s*=>\s*typeof\s+props\.onReorder\s*===\s*'function'\)/.test(PANEL),
    'canReorder 由「传没传 onReorder」决定')
  ok(/const\s+canFreeze\s*=\s*computed\(\(\)\s*=>\s*typeof\s+props\.onFreeze\s*===\s*'function'\)/.test(PANEL),
    'canFreeze 由「传没传 onFreeze」决定')
  ok(/<th\s+v-if="canFreeze"[^>]*>冻结列/.test(PANEL), '「冻结列」表头带 v-if="canFreeze"')
  ok(/<th\s+v-if="canReorder"[^>]*>调整顺序/.test(PANEL), '「调整顺序」表头带 v-if="canReorder"')
  ok(/<td\s+v-if="canFreeze">[\s\S]{0,120}?class="cs-sw"/.test(PANEL), '冻结开关单元格同样在 canFreeze 里')
  ok(/<td\s+v-if="canReorder">[\s\S]{0,120}?class="cs-drag"/.test(PANEL), '拖拽手柄单元格同样在 canReorder 里')
  // draggable 必须写成三元 + null：不传能力时**不产生该属性**（DOM 与 v1007 逐字一致）
  ok(/:draggable="canReorder\s*\?\s*\(c\.key\s*!==\s*fixedFrozen\)\s*:\s*null"/.test(PANEL),
    'draggable 用「三元 + null」（不开能力时不渲染该属性）')
  ok(/function\s+frozenClickable[\s\S]*?key\s*===\s*props\.fixedFrozen\)\s*return\s+false/.test(PANEL),
    '恒冻结列不接受点击（它本来就是冻结的）')
  ok(/function\s+frozenOf[\s\S]*?key\s*===\s*props\.fixedFrozen\)\s*return\s+true/.test(PANEL),
    '恒冻结列在面板上显示为「已开」（不撒谎说没冻）')
}

/* ── ③ 顺序与冻结的算法（三条会静默出错的边界） ── */
console.log('③ 重排算法：不丢列 / 冻结列归位 / 隐藏不占槽')
{
  ok(/for\s*\(const\s+k\s+of\s+colOrder\.value\)[\s\S]{0,80}?if\s*\(c\)\s*out\.push\(c\)/.test(CS),
    '按 colOrder 取列，已删除的键丢弃')
  ok(/for\s*\(const\s+c\s+of\s+cols\)\s*if\s*\(!colOrder\.value\.includes\(c\.key\)\)\s*out\.push\(c\)/.test(CS),
    'colOrder 里没登记的新列追加到末尾（升级不丢列）')
  ok(/const\s+head\s*=\s*fixedFrozen\s*\?\s*vis\.filter\(c\s*=>\s*c\.key\s*===\s*fixedFrozen\)\s*:\s*\[\]/.test(CS),
    '恒冻结列强制归位最左（sticky 偏移依赖它恒在第一位）')
  ok(/const\s+hit\s*=\s*rest\.find\(c\s*=>\s*c\.key\s*===\s*fk\)[\s\S]{0,60}?if\s*\(hit\)/.test(CS),
    '第二冻结列被隐藏时**不冻**（否则留一个空槽把后续列挤开）')
  // 面板 rows 的兜底：colOrder 里没有的列也要显示
  ok(/const\s+seen\s*=\s*new\s+Set\(out\.map\(c\s*=>\s*c\.key\)\)[\s\S]{0,80}?props\.colList\.filter/.test(PANEL),
    '面板本身也补一次"未登记列追加末尾"（两道保险）')
}

/* ── ④ 三页接线：排序真的作用到表格 ── */
console.log('④ 三页接线（销售 / 销售退货 / 调拨）')
{
  ok(/INV-SALE-LIST',\s*COLS,\s*SALE_COL_OPTS/.test(SALE), '销售订单视图传了 opts')
  ok(/INV-SALE-RETURN-LIST',\s*SR_COLS,\s*RETURN_COL_OPTS/.test(SALE), '销售退货视图传了 opts（独立一套）')
  ok(/INV-TRANSFER-LIST',\s*COLS,\s*COL_OPTS/.test(TRANS), '调拨列表传了 opts')
  // 🔴 页面键一个字都不许改：改了 = 用户存过的列显隐一次性丢失
  ok(/useColSettings\('INV-SALE-LIST'/.test(SALE) && /useColSettings\('INV-SALE-RETURN-LIST'/.test(SALE)
    && /useColSettings\('INV-TRANSFER-LIST'/.test(TRANS), '云端 page 键保持原名（不改键 = 不丢配置）')
  // visibleCols 必须取 orderedCols，不能退回 COLS.filter
  ok(/const\s+visibleCols\s*=\s*computed\(\(\)\s*=>\s*activeSet\.value\.orderedCols\.value\)/.test(SALE),
    '销售页 visibleCols 取自 orderedCols')
  ok(/const\s+visibleCols\s*=\s*computed\(\(\)\s*=>\s*orderedCols\.value\)/.test(TRANS),
    '调拨页 visibleCols 取自 orderedCols')
  ok(!/visibleCols\s*=\s*computed\(\(\)\s*=>\s*(COLS|activeCOLS\.value)\.filter/.test(SALE + TRANS),
    '  └ 没有残留"未排序的 filter"版本（两份 visibleCols 会互相覆盖）')
  // 表元素必须下发 --psi-frz-4
  ok((SALE.match(/'--psi-frz-4':\s*frz2Left\s*\+\s*'px'/g) || []).length === 1, '销售页表元素下发 --psi-frz-4')
  ok((TRANS.match(/'--psi-frz-4':\s*frz2Left\s*\+\s*'px'/g) || []).length === 1, '调拨页表元素下发 --psi-frz-4')
  // thead / tbody / tfoot 三处都要走 frzCls（各写一遍 = 三处漂移）
  ok((SALE.match(/frzCls\(c\)/g) || []).length >= 3, '销售页 thead/tbody/tfoot 三处共用 frzCls',
    `(${(SALE.match(/frzCls\(c\)/g) || []).length})`)
  ok((TRANS.match(/frzCls\(c\)/g) || []).length >= 3, '调拨页 thead/tbody/tfoot 三处共用 frzCls',
    `(${(TRANS.match(/frzCls\(c\)/g) || []).length})`)
  // 🔴 第二冻结列偏移必须现算，不能写死 232
  ok(/const\s+frz2Left\s*=\s*computed\(\(\)\s*=>\s*\{[\s\S]{0,200}?return\s+LEFT_FROZEN\s*\+\s*\(c\s*\?\s*Number\(c\.w\)/.test(SALE),
    '销售页第二冻结列偏移 = LEFT_FROZEN + 列宽（现算）')
  ok(/const\s+frz2Left\s*=\s*computed\(\(\)\s*=>\s*\{[\s\S]{0,200}?return\s+LEFT_FROZEN\s*\+\s*\(c\s*\?\s*Number\(c\.w\)/.test(TRANS),
    '调拨页第二冻结列偏移 = LEFT_FROZEN + 列宽（现算）')
  ok(!/frz2Left[\s\S]{0,40}=\s*232/.test(SALE + TRANS), '  └ 没有把 232 写死')
}

/* ── ⑤ 参考成本价：角色闸门 + 不造假 ── */
console.log('⑤ 参考成本价（boss / admin / 会计，fail-closed）')
{
  ok(/export const COST_PRICE_ROLES = \['admin', 'boss', 'accountant'\]/.test(ROLES),
    'COST_PRICE_ROLES = 管理员 / 老板 / 会计')
  const fn = fnBody(ROLES, 'canSeeCostPrice')
  ok(!!fn, '  └ 找到 canSeeCostPrice')
  ok(/if\s*\(!k\)\s*return\s+false/.test(fn), '角色未加载（空串）⇒ 先不给（宁可闪一下，不闪给业务员）')
  ok(!/return\s+roleIn\(/.test(fn), '  └ 不复用 roleIn（它对空串放行，用在进货价上是错的）')
  ok(/canCostPrice && isVisible\('cost'\)/.test(FORM), '表头两个条件都要满足（角色闸门 ∧ 列显隐）')
  ok(/canCostPrice && isVisible\('cost'\)/.test(FORM) && (FORM.match(/isVisible\('cost'\)/g) || []).length >= 2,
    '表头与表体同时受管（只藏一处会留下半列）')
  ok(/const\s+panelCols\s*=\s*computed\([\s\S]{0,160}?DOC_COLS\.filter\(c\s*=>\s*c\.key\s*!==\s*'cost'\)/.test(FORM),
    '面板列清单按角色裁（业务员看不到这一行，不会勾了没反应）')
  ok(/<ColMenuPanel[^>]*:col-list="panelCols"/.test(FORM), '面板改用 panelCols')
  ok(/'cost',\s*label:\s*'参考成本价'/.test(FORM), '列名是「参考成本价」（不是「成本价」—— 它只是参照）')
  ok(/costPrice:\s*''/.test(FORM), '空行工厂里 costPrice 用空串（"没填"与"是 0"必须分得开）')
  const ctx = fnBody(FORM, 'costText')
  ok(!!ctx && /if\s*\(!row\.product_id\)\s*return\s*''/.test(ctx), '没选商品 ⇒ 空（不是 —）')
  ok(!!ctx && /if\s*\(!\(v\s*>\s*0\)\)\s*return\s*'—'/.test(ctx), '档案没填 / 为 0 ⇒ —（不渲染 ¥0.00）')
  ok(/row\.costPrice = Number\(p\.purchase_price\) > 0 \? Number\(p\.purchase_price\) : ''/.test(FORM),
    'applyProduct 只收 >0 的档案进货价，0/空一律落空串')
}

console.log(failed === 0 ? '\n  ALL PASS' : `\n  FAILED(${failed})`)
process.exit(failed === 0 ? 0 : 1)
