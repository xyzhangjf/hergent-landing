/* v845 契约：改单网格里「输入完数之后方向键必须有反应」。
 *
 * 报障原话（2026-11-11）：「在本期预报网格里，手动输入一个数据后，为什么按键盘方向键没有反应，
 *  不能移动光标」。
 *
 * 根因：`onGridKey` 判据是 `cellTyping && editing` ⇒ 输入态下**方向键整族**放行给浏览器。
 *   当年（v210）这么做是为了「在数字中间移光标改一位」（Q21），但代价被低估：
 *     · 双击 / 在同一格再点一次 / F2 都进输入态，而输入态只能靠键盘跳格或鼠标点别格退出
 *       —— 恰恰是方向键失效的那一刻，键盘上没有别的出路；
 *     · 数量格内容通常 1~3 位，光标在末尾时 ←→ 无处可移、↑↓ 在单行输入框里天然无效
 *       ⇒ 看起来就是「方向键坏了」。
 *
 * 修法：把「整族放行」收窄成「按格分键」——
 *   · 本格还没打过字 ⇒ 整族放行（datalist 候选的 ↑↓、字内 ←→ 一字不变）；
 *   · 本格打过字 ⇒ ↑↓ 跳格；←→ 只在光标顶到行首/行尾时跳格，中间仍移光标（Q21 不复发）；
 *   · Home / End / PageUp / PageDown 永远放行。
 *
 * 🔴 本护栏**做行为级验证**：把源码里那段判据原样抽出来用 new Function 装成纯函数再跑断言，
 *   不是只数关键字。每条断言都配坏样本自证（只打印 ✅ 的护栏等于没有护栏）。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const PAGE = path.join(ROOT, 'src/pages/Forecast.vue')

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}

const src = fs.readFileSync(PAGE, 'utf8')
/** 剥注释再判源码结构 —— 本文件的注释里就抄着旧写法与「返回放行」的解释，不剥必假阳性。 */
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const code = strip(src)

console.log('① 判据结构：旧的「方向键整族放行」必须已消失')
{
  const oldFamily = /cellTyping\.value\s*&&\s*editing\s*&&\s*\(\s*e\.key\s*===\s*'ArrowDown'/.test(code)
  ok(!oldFamily, 'onGridKey 里不再存在「cellTyping && editing && (ArrowDown…ArrowRight…)」整族放行')
  // 坏样本自证：把旧写法拼回去，判据必须能抓到（证明这条不是恒真）
  const bad = code.replace('function onGridKey(e) {', "function onGridKey(e) { if (cellTyping.value && editing && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) return")
  ok(/cellTyping\.value\s*&&\s*editing\s*&&\s*\(\s*e\.key\s*===\s*'ArrowDown'/.test(bad), '坏样本：旧整族放行写法会被判为违规')
}

console.log('② 打字标记 _typedEl：三处维护点必须齐全')
{
  ok(/let _typedEl = null/.test(code), '_typedEl 有声明')
  /* 赋值点必须带 data-r 守卫 —— 批量填值框 / 列宽框也走 numInput，
     把它们记进来会让格内输入框恒不相等 ⇒ 修复当场失效（静默无效，最难查）。 */
  ok(/if \(el\.dataset && el\.dataset\.r != null\) _typedEl = el/.test(code),
    'numInput 里带「只认表格内格子」的守卫才标记')
  ok(/_typedEl = null/.test(code.replace(/let _typedEl = null/, '')), 'focusCell 换格时会清空标记')
  // 坏样本：去掉 dataset 守卫（变成无条件赋值）
  const bad = code.replace('if (el.dataset && el.dataset.r != null) _typedEl = el', '_typedEl = el')
  ok(!/if \(el\.dataset && el\.dataset\.r != null\) _typedEl = el/.test(bad), '坏样本：无条件赋值会被判为违规')
}

console.log('③ 行为级：从源码抽出判据，用真实分支跑八种按键场景')
{
  /* ⚠️ 切片必须用**未剥注释**的原文：结尾锚点就是那行中文注释。剥了注释会切不到，
     而切不到时下面所有行为断言都会"恰好"报错 —— 那种失败长得像功能坏了，其实是护栏自己坏了。 */
  const start = src.indexOf('const arrowKey =')
  /* 结尾锚点必须是**注释块的起点**，不能是注释里的某句话 ——
     切在句子中间会把 `/*` 截成未闭合注释，new Function 直接抛「Invalid or unexpected token」。 */
  const end = src.indexOf('/* 其余情形', start)
  ok(start > 0 && end > start, '能从源码定位判据段（找不到就说明被改写/挪走，需人工复核）')
  let snippet = ''
  if (start > 0 && end > start) {
    snippet = src.slice(start, end)
    // 补上闭合：判据段的最后一个 if 块
    snippet += '\n  }\n'
  }
  let judge = null
  try {
    judge = new Function('cellTyping', 'editing', '_typedEl', 'e', snippet + '\nreturn "NAV"')
  } catch (e) {
    ok(false, '判据段可被独立执行', String(e && e.message))
  }
  const T = { value: true }        // cellTyping = true（输入态）
  const F = { value: false }       // 导航态
  const input = (val, selStart, selEnd) => ({
    tagName: 'INPUT', value: val, selectionStart: selStart, selectionEnd: selEnd,
  })
  const key = (k) => ({ key: k })
  /** 判据段里裸 `return` = 放行给浏览器（返回 undefined）；落到末尾 = 'NAV'（提交并移动） */
  const run = (cellTyping, editing, typedEl, ev) => judge(cellTyping, editing, typedEl, ev)

  if (judge) {
    // —— 未打字（刚双击进格）：整族放行，候选与字内移光标不受影响 ——
    const el0 = input('20', 2, 2)
    ok(run(T, true, null, { key: 'ArrowUp', target: el0 }) !== 'NAV', '未打字 · ↑ ⇒ 放行（原生 datalist 候选可用）')
    ok(run(T, true, null, { key: 'ArrowDown', target: el0 }) !== 'NAV', '未打字 · ↓ ⇒ 放行')
    ok(run(T, true, null, { key: 'ArrowLeft', target: el0 }) !== 'NAV', '未打字 · ← ⇒ 放行')

    // —— 已打字（用户报障场景）：↑↓ 直通跳格 ——
    const el1 = input('20', 2, 2)
    ok(run(T, true, el1, { key: 'ArrowUp', target: el1 }) === 'NAV', '已打字 · ↑ ⇒ 跳格（报障主诉）')
    ok(run(T, true, el1, { key: 'ArrowDown', target: el1 }) === 'NAV', '已打字 · ↓ ⇒ 跳格（报障主诉）')

    // —— 已打字 · ←→：中间移光标、边界跳格（Q21「改一位数字」不复发） ——
    const mid = input('1234', 2, 2)
    ok(run(T, true, mid, { key: 'ArrowLeft', target: mid }) !== 'NAV', '已打字 · ← 光标在中间 ⇒ 移光标')
    ok(run(T, true, mid, { key: 'ArrowRight', target: mid }) !== 'NAV', '已打字 · → 光标在中间 ⇒ 移光标')
    const atEnd = input('1234', 4, 4)
    ok(run(T, true, atEnd, { key: 'ArrowRight', target: atEnd }) === 'NAV', '已打字 · → 光标在行尾 ⇒ 跳格出去')
    const atStart = input('1234', 0, 0)
    ok(run(T, true, atStart, { key: 'ArrowLeft', target: atStart }) === 'NAV', '已打字 · ← 光标在行首 ⇒ 跳格出去')

    // —— 全选态（进格时 select() 的效果）：必须先让浏览器收掉选区，不能直接跳 ——
    const selected = input('1234', 0, 4)
    ok(run(T, true, selected, { key: 'ArrowRight', target: selected }) !== 'NAV', '已打字 · 全选态按 → ⇒ 放行（先收选区）')
    ok(run(T, true, selected, { key: 'ArrowLeft', target: selected }) !== 'NAV', '已打字 · 全选态按 ← ⇒ 放行')

    // —— Home / End / PageUp / PageDown 永远放行 ——
    ok(run(T, true, el1, { key: 'Home', target: el1 }) !== 'NAV', '已打字 · Home ⇒ 放行')
    ok(run(T, true, el1, { key: 'End', target: el1 }) !== 'NAV', '已打字 · End ⇒ 放行')
    ok(run(T, true, el1, { key: 'PageDown', target: el1 }) !== 'NAV', '已打字 · PageDown ⇒ 放行')

    // —— 导航态：一行都不能被这段拦住（否则方向键跳格整体失效，就是老病复发） ——
    ok(run(F, true, null, { key: 'ArrowDown', target: el1 }) === 'NAV', '导航态 · ↓ ⇒ 跳格')
    ok(run(F, true, el1, { key: 'ArrowLeft', target: input('1234', 2, 2) }) === 'NAV', '导航态 · ← ⇒ 跳格（不受输入态规则影响）')
    // —— 焦点不在输入框（拖框选后）：editing=false ⇒ 一律按导航处理（原自愈逻辑必须保留） ——
    ok(run(T, false, el1, { key: 'ArrowDown', target: { tagName: 'TD' } }) === 'NAV', '焦点不在输入框 ⇒ 按导航处理（拖框选自愈）')

    // —— 坏样本：删掉「未打字就放行」那一行 ⇒ 候选 / 移光标全被抢走，断言必须报错 ——
    try {
      const badSrc = snippet.replace('if (e.target !== _typedEl) return', '')
      const badJudge = new Function('cellTyping', 'editing', '_typedEl', 'e', badSrc + '\nreturn "NAV"')
      const r = badJudge(T, true, null, { key: 'ArrowUp', target: input('20', 2, 2) })
      ok(r === 'NAV', '坏样本：去掉「未打字放行」后，未打字按 ↑ 不再放行（护栏非恒真）')
    } catch (e) { ok(false, '坏样本构造失败', String(e && e.message)) }
  }
}

console.log('')
console.log(failed === 0 ? 'ARROW-NAV CONTRACT: ALL PASS' : `ARROW-NAV CONTRACT: FAILED (${failed})`)
process.exit(failed === 0 ? 0 : 1)
