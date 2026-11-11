/* v811 契约：**删除 / 修改报单人之后，客户列顺序不许跳位**。
 *
 * 用户补充场景（2026-11-08）：「用户在实际运用过程中，会删除或修改报单人」。
 *
 * 根因：客户列顺序偏好 `custOrder` 是一份**列名快照**（全量字符串数组）。
 *   改单态 `renameCol()` 只改 `cross.units[i].name`。若不同步偏好 ⇒ 回查看态
 *   `orderedUnits()` 找不到新名 ⇒ rank = MAX_SAFE_INTEGER ⇒ 该列被排到**最末位**
 *   （第 1 列改名后跑到第 21 列）。
 *
 * 🔴 落点的选择（本契约最重要的一条）：
 *   改名在改单态是**待保存**动作（与 delCol 同类）。若在 renameCol 里立刻写云端，
 *   「改完发现写错 → 直接刷新、不保存」会变成：列名退回旧名、偏好里却是新名
 *   ⇒ 旧名反而跳末尾（修一个造一个）。所以落点必须在 **saveEdits 成功、退出编辑态之前**：
 *   `custOrder` = 本次保存后的实际列序（与拖列结束 `_custUp` 的全量写同一语义）。
 *
 * 本契约挡五类回归：
 *   ① `renameCol` 里**不许**写偏好（必须留给保存那一刻）
 *   ② 保存成功处必须把当前列序确认为偏好，且**在 exitEditAfterSave 之前**
 *   ③ 只在偏好非空时写（否则会给没拖过列的租户凭空冻结一份顺序）
 *   ④ 行为级：用页面里**真实的** `orderedUnits` 算法跑一遍，断言改名后位置不变
 *   ⑤ 删列**不许**把名字从偏好里删掉（保留孤儿是 v199「加回同名回原位」的基础）
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const PAGE = path.join(ROOT, 'src', 'pages', 'Forecast.vue')

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}

const rawPage = fs.readFileSync(PAGE, 'utf8')
/* 本页注释极密（动辄十几行解释），不剥注释会把"注释里写了"误判成"已实现" */
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
const page = strip(rawPage)

/** 从 `function name(` 起按花括号配平取函数体 */
function bodyOf (src, name) {
  const re = new RegExp('(?:async\\s+)?function\\s+' + name + '\\s*\\([^)]*\\)\\s*\\{')
  const m = re.exec(src)
  if (!m) return null
  const i = src.indexOf('{', m.index + m[0].length - 1)
  let depth = 0
  for (let j = i; j < src.length; j++) {
    const c = src[j]
    if (c === '{') depth++
    else if (c === '}') { depth--; if (depth === 0) return src.slice(i, j + 1) }
  }
  return null
}

const renameFn = bodyOf(page, 'renameCol')
const delFn = bodyOf(page, 'delCol')
const saveFn = bodyOf(page, 'saveEdits')
const sortFn = bodyOf(page, 'orderedUnits')

console.log('── A. 改名函数**不许**抢跑写偏好（必须等保存）──')
if (!renameFn) {
  ok(false, '能定位 renameCol()')
} else {
  ok(true, '能定位 renameCol()')
  /* 在改名瞬间写云端 ⇒ 「改完不保存就刷新」会把偏好改成新名、列名退回旧名 ⇒ 旧名跳末尾 */
  ok(!/custOrder/.test(renameFn),
    'renameCol 内不出现 custOrder（改名是待保存动作，偏好留到保存成功再确认）')
  ok(!/_persistCols\(\)/.test(renameFn), 'renameCol 内不落库列偏好')
  /* 但改名本身该做的事必须还在，防止为了"不碰偏好"把迁移一起删了 */
  ok(/cfDrop\(oldName,\s*'qty'\)/.test(renameFn.replace(/\s+/g, ' ')) || /cfDrop\(oldName/.test(renameFn),
    '筛选键随改名迁移（v666 的口径不能被这次改动带掉）')
}

console.log('\n── B. 保存成功处：当前列序 = 偏好（且在退出编辑态之前）──')
if (!saveFn) {
  ok(false, '能定位 saveEdits()')
} else {
  ok(true, '能定位 saveEdits()')
  const iCust = saveFn.search(/custOrder\.value\s*=\s*_nextCust/)
  const iExit = saveFn.indexOf('exitEditAfterSave()')
  ok(iCust >= 0, '保存成功后把列序写入 custOrder')
  ok(iCust >= 0 && iExit >= 0 && iCust < iExit,
    '写入发生在 exitEditAfterSave() 之前（之后写＝当场不生效，用户仍看到列跳）',
    `cust@${iCust} < exit@${iExit}`)
  /* 必须在成功分支里。不能用「第一个 catch 之前」判 —— saveEdits 内部有嵌套 try/catch
     （商品档案 bulk-upsert 那段），第一个 catch 出现在成功路径中间，会误判。
     改用更可靠的锚点：`exitEditAfterSave()` 全函数只出现一次、且只在**成功**路径
     （失败分支停在编辑态，另有红横幅）⇒ 紧邻它之前即为成功分支。 */
  const nExit = (saveFn.match(/exitEditAfterSave\(\)/g) || []).length
  ok(nExit === 1, 'exitEditAfterSave() 在 saveEdits 内只出现一次（唯一成功出口）', `${nExit} 处`)
  ok(iCust >= 0 && iExit >= 0 && iExit - iCust > 0 && iExit - iCust < 1200,
    '写入紧贴在唯一成功出口之前（保存失败不会改偏好）', `相距 ${iExit - iCust} 字符`)
  ok(/if\s*\(\s*custOrder\.value\.length\s*\)/.test(saveFn.replace(/\s+/g, ' ')) ||
     /custOrder\.value\.length/.test(saveFn),
    '只在偏好非空时写（没拖过列的租户不该被一次普通保存冻结出顺序）')
  ok(/_persistCols\(\)/.test(saveFn), '确认后落库（只改内存 ⇒ 刷新即丢，等于没修）')
  ok(/JSON\.stringify\(_nextCust\)\s*!==\s*JSON\.stringify\(custOrder\.value\)/.test(saveFn.replace(/\s+/g, ' ')),
    '内容没变就不写（避免每次保存都白发一次云端请求）')
}

console.log('\n── C. 行为级：用页面真实算法跑一遍改名场景 ──')
if (!sortFn) {
  ok(false, '能定位 orderedUnits() 以做行为验证')
} else {
  /* 把 `custOrder.value` 换成入参，直接执行页面里的真实算法（不是另写一份模拟）。
     参数名不能叫 `order` —— 函数体第一行就是 `const order = custOrder.value`，
     替换后会变成 `const order = order`（重复声明 TDZ 报错）。 */
  const body = sortFn.slice(1, -1).replace(/custOrder\.value/g, '__custOrder')
  let orderedUnits = null
  try { orderedUnits = new Function('list', '__custOrder', body) } catch (e) { orderedUnits = null }
  ok(typeof orderedUnits === 'function', '能从源码提取并执行 orderedUnits')

  if (typeof orderedUnits === 'function') {
    const cust = ['A', 'B', 'C', 'D']
    const units = cust.map(n => ({ name: n }))

    /* 保存时已把列序整体确认为偏好（含改名后的新名）⇒ 位置保持 */
    const fixedCust = cust.map(n => (n === 'B' ? 'B2' : n))
    const fixedUnits = units.map(u => ({ name: u.name === 'B' ? 'B2' : u.name }))
    const r1 = orderedUnits(fixedUnits, fixedCust).map(u => u.name)
    ok(JSON.stringify(r1) === JSON.stringify(['A', 'B2', 'C', 'D']),
      '改名后列位置不变（第 2 列仍在第 2 列）', JSON.stringify(r1))

    /* 修复前行为：偏好未同步 ⇒ 应复现"跳到末尾"，证明这条断言真的有判别力 */
    const broken = orderedUnits(fixedUnits, cust).map(u => u.name)
    ok(JSON.stringify(broken) === JSON.stringify(['A', 'C', 'D', 'B2']),
      '对照：偏好不同步时确实跳到末尾（断言有效，不是恒真）', JSON.stringify(broken))

    /* 删除后加回同名：偏好里保留的孤儿让该列回原位（v199 可逆路径） */
    const readd = orderedUnits([{ name: 'A' }, { name: 'B' }, { name: 'C' }], cust).map(u => u.name)
    ok(JSON.stringify(readd) === JSON.stringify(['A', 'B', 'C']), '删列后加回同名 ⇒ 回原位置', JSON.stringify(readd))

    /* 全新客户（偏好里从未出现）：排末尾，且不挤乱既有顺序 */
    const fresh = orderedUnits([...units, { name: '新人' }], cust).map(u => u.name)
    ok(fresh[fresh.length - 1] === '新人' && JSON.stringify(fresh.slice(0, 4)) === JSON.stringify(cust),
      '偏好外的新客户稳定留末尾（既有顺序不被打乱）', JSON.stringify(fresh))

    /* 改名后再删列：偏好里留着新名 ⇒ 下次保存前不会把老列序挤乱 */
    const afterDel = orderedUnits([{ name: 'A' }, { name: 'C' }, { name: 'D' }], fixedCust).map(u => u.name)
    ok(JSON.stringify(afterDel) === JSON.stringify(['A', 'C', 'D']), '改名 + 删列组合后剩余列序不变', JSON.stringify(afterDel))
  }
}

console.log('\n── D. 删列不许动偏好（保住「加回同名回原位」）──')
if (!delFn) {
  ok(false, '能定位 delCol()')
} else {
  ok(!/custOrder/.test(delFn),
    '删列时**不**从 custOrder 移除名字：孤儿是 v199「填回同名即恢复原位」的基础')
  ok(/hiddenUnits\(\)/.test(delFn), '删列仍走 hiddenUnits 隐藏（可逆载体没被破坏）')
}

console.log('')
if (failed) { console.log(`❌ ${failed} 项失败`); process.exit(1) }
console.log('✅ ALL PASS')
