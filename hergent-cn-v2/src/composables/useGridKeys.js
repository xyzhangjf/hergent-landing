/* 明细表「键盘流」—— v1009（阶段 0-2，对齐舟谱建单页）
   ---------------------------------------------------------------------------
   老板的原话是「一天能不能录完几十单」。现在录一行要在 鼠标→键盘→鼠标 之间来回切：
   选完商品、点数量、点单价、点下一行……每单 20 行就是 80 次鼠标。

   本文件只做**焦点移动**，一个字都不碰业务：
     · Enter      → 下一行同列（最后一格/最后一行时原地不动，不新增行）
     · Tab        → 右一格（Shift+Tab 左一格）；到表尾让原生 Tab 接管（能离开表格）
     · ← / →      → 左/右一格，**只在光标到边界时**触发（否则改数字时没法挪光标）
     · ↑ / ↓      → 同列上/下一行

   🔴 三条不能破的纪律：
     1. **不改任何提交语义**：全部靠 `el.focus()` 的副作用（原生 blur → `@change`）完成，
        绝不能在这里调 `@change` / 提交函数。`@change` 是提交、不是显示（RULES 第 6 条）。
     2. **不抢下拉与数字框的方向键**：`<select>` 的 ↑↓←→ 是选项导航，`type=number`
        的 ↑↓ 是调值 —— 抢了就是"键盘坏了"。
     3. **带 `data-gk-off` 的子树不拦 Enter / 方向键**：商品组合框自己要用 Enter 选中，
        并且 ↑↓ 在候选列表里上下选。Tab 仍归本文件管（否则从上一格永远跳不进商品格）。

   🔴 为什么用**DOM 几何**而不是给每个输入框加 `data-row/data-col`：
     后者要在 3 个页面、几十个单元格上各写一遍，漏一个就是"这一列按 Enter 不动"，
     而且以后加列必忘。几何法零标注：`td` 的顺序就是列序，`tr` 的顺序就是行序。
   --------------------------------------------------------------------------- */

import { nextTick } from 'vue'

/** 真正的"输入控件"：有它才谈得上编辑。 */
const CTRL_SEL = 'input:not([type="hidden"]):not([disabled]):not([readonly]),'
  + ' select:not([disabled]), textarea:not([disabled])'
/** 编辑触发器：cell-edit 型页面（采购建单）的格子平时是 `<span tabindex="0">`，点一下才变输入框。 */
const TRIG_SEL = '[tabindex]:not([tabindex="-1"])'

function tdsOf (tr) {
  if (!tr || !tr.children) return []
  return Array.prototype.filter.call(tr.children, n => n && n.tagName === 'TD')
}
function ctrlIn (cell) { return cell && cell.querySelector ? cell.querySelector(CTRL_SEL) : null }
function trigIn (cell) { return cell && cell.querySelector ? cell.querySelector(TRIG_SEL) : null }
/** 可编辑格 = 有输入控件，或有一个能点开的触发器。只读列（金额/库存/条码）两者都没有。 */
function isEditable (cell) { return !!(ctrlIn(cell) || trigIn(cell)) }

/** 光标送到文本末尾（从左边进一格时，用户想接着往后打，不想覆盖原值）。 */
function putCaretEnd (el) {
  if (!el || !el.setSelectionRange) return
  try {
    const n = String(el.value == null ? '' : el.value).length
    el.setSelectionRange(n, n)
  } catch (_) { /* type=number / date 不支持 selection，忽略即可 */ }
}

/**
 * 把焦点送进某个单元格。
 * - 有输入控件 → 直接聚焦
 * - 只有触发器（采购建单的 span）→ 先 `click()` 让页面自己展开输入框，再聚焦
 *   🔴 必须让**页面自己**展开：`cellOn` / `openProd` 里带着 `_prevUnit` 快照、
 *      供应商锁定校验等业务判断，这里复制一份必然分岔。
 * @returns {boolean} 是否找到落脚点
 */
export function focusGridCell (cell) {
  if (!cell) return false
  const c = ctrlIn(cell)
  if (c) {
    c.focus()
    putCaretEnd(c)
    return true
  }
  const t = trigIn(cell)
  if (!t) return false
  t.click()
  nextTick(() => {
    const c2 = ctrlIn(cell)
    if (c2) {
      c2.focus()
      putCaretEnd(c2)
    }
  })
  return true
}

/** 按行 uid 定位到某个命名格（`data-col="qty"`），给"选完商品直接跳数量"用。 */
export function focusRowCell (uid, col) {
  if (uid === undefined || uid === null || !col) return false
  const td = document.querySelector(`tr[data-uid="${uid}"] td[data-col="${col}"]`)
  if (!td) return false
  return focusGridCell(td)
}

/* ---- 以下为内部移动逻辑 ---- */

function nearestEditable (tr, ci) {
  const cols = tdsOf(tr)
  if (!cols.length) return null
  const idx = Math.max(0, Math.min(ci, cols.length - 1))
  if (isEditable(cols[idx])) return cols[idx]
  for (let d = 1; d < cols.length; d++) {
    if (cols[idx + d] && isEditable(cols[idx + d])) return cols[idx + d]
    if (cols[idx - d] && isEditable(cols[idx - d])) return cols[idx - d]
  }
  return null
}

function moveRow (rows, cell, dir) {
  const tr = cell.parentElement
  const ci = tdsOf(tr).indexOf(cell)
  const start = rows.indexOf(tr)
  for (let k = start + dir; k >= 0 && k < rows.length; k += dir) {
    const cand = nearestEditable(rows[k], ci)
    if (cand) return focusGridCell(cand)
  }
  return false
}

function flatCells (rows) {
  const out = []
  rows.forEach(tr => tdsOf(tr).forEach(td => { if (isEditable(td)) out.push(td) }))
  return out
}

function moveFlat (rows, cell, dir) {
  const list = flatCells(rows)
  const i = list.indexOf(cell)
  if (i < 0) return false
  const j = i + dir
  if (j < 0 || j >= list.length) return false
  return focusGridCell(list[j])
}

/** 单行文本：光标在末尾才算"到右边界"，在开头才算"到左边界"。 */
function atEdge (el, side) {
  if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return true
  if (typeof el.selectionStart !== 'number') return true
  const len = String(el.value == null ? '' : el.value).length
  return side === 'right' ? el.selectionStart >= len : el.selectionStart <= 0
}

/**
 * 给明细表挂键盘流。用法：
 *   `<table @keydown="onGridKey">` + `const { onGridKey } = useGridKeys()`
 * 🔴 挂在 table 上而不是每个 input 上：一次绑定覆盖全表，新加的列自动纳入。
 */
export function useGridKeys () {
  function onGridKey (e) {
    if (!e || e.isComposing) return                 // 输入法组字中，一个键都不抢
    const el = e.target
    if (!el || !el.tagName) return
    const tag = el.tagName
    /* 只接管真控件。`<span tabindex=0>` 上的 Enter 交给页面（展开格子 / 打开商品选择），
       这里若也处理，会与页面的 `@keydown.enter` 同帧跑两遍。 */
    if (tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') return
    if (el.disabled || el.readOnly) return

    const cell = el.closest ? el.closest('td') : null
    if (!cell) return
    const tr = cell.parentElement
    const tbody = tr && tr.parentElement
    if (!tbody) return
    const rows = Array.prototype.filter.call(tbody.children, n => n && n.tagName === 'TR')
    if (!rows.length) return

    const off = !!(el.closest && el.closest('[data-gk-off]'))
    const key = e.key

    if (key === 'Tab') {
      /* Tab 一律归本文件：原生 Tab 会先落到「删除行 / 插入行」按钮和列宽手柄上，
         录单时那是纯噪音。走到表格尽头时**不**拦截，让原生行为把焦点带出表格。 */
      if (moveFlat(rows, cell, e.shiftKey ? -1 : 1)) e.preventDefault()
      return
    }
    if (off) return                                  // 商品组合框等：Enter / ↑↓ 归它自己
    if (tag === 'SELECT') return                     // 下拉的方向键是选选项
    if (tag === 'INPUT' && el.type === 'number') return  // 数字框的 ↑↓ 是调值

    if (key === 'Enter' || key === 'ArrowDown') {
      e.preventDefault()
      moveRow(rows, cell, 1)
    } else if (key === 'ArrowUp') {
      e.preventDefault()
      moveRow(rows, cell, -1)
    } else if (key === 'ArrowRight') {
      if (atEdge(el, 'right')) { e.preventDefault(); moveFlat(rows, cell, 1) }
    } else if (key === 'ArrowLeft') {
      if (atEdge(el, 'left')) { e.preventDefault(); moveFlat(rows, cell, -1) }
    }
  }
  return { onGridKey }
}
