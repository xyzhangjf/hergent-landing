/* 调拨单审批链解析 —— **列表页与详情页共用的唯一实现**。
 *
 * 🔴 为什么抽出来：v996 加调拨详情页时，审批链解析（`approval_chain` JSON +
 *    `approval_node` 下标 + 角色判定）在列表页已经有一份。详情页要显示"第几关/待谁审"、
 *    并摆「通过 / 驳回」按钮，若在详情页再抄一份，两处资格判定迟早会漂：
 *    一侧改了规则（比如以后加「部门主管」），另一侧仍按旧规则显示按钮 ⇒ 点了就 403。
 *    所以只留这一份，两个页面都从这里 import。
 *
 * 🔴 前端只决定**按钮显隐**；真正的权限硬闸在服务端 `_can_approve`。
 *    越权点按仍会被 403 挡回 —— 这里放宽不会造成越权，只会造成"点了没用"。
 */

/** 解析 `approval_chain`（库里是 JSON 文本，可能为 NULL / 空串 / 脏数据）⇒ 恒返回数组。 */
export function parseChain (r) {
  try {
    const a = JSON.parse((r && r.approval_chain) || '[]')
    return Array.isArray(a) ? a : []
  } catch (e) { return [] }
}

/** 当前节点下标（0 基）。脏值一律回落 0 —— 与列表页既有口径一致。 */
export function currentNodeIndex (r) {
  const n = Number((r && r.approval_node) || 0)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

/** 当前节点名（优先 `name`，没配名字就用角色）。链为空返回空串。 */
export function currentNodeName (r) {
  const nd = parseChain(r)[currentNodeIndex(r)]
  return nd ? (nd.name || nd.role || '') : ''
}

/** 当前登录人能否审这一关。`admin` / `boss` 恒可（与服务端 `_can_approve` 同义）。 */
export function canAct (r, role) {
  if (!r || r.status !== 'pending_approval') return false
  if (role === 'admin' || role === 'boss') return true
  const nd = parseChain(r)[currentNodeIndex(r)]
  return !!(nd && nd.role === role)
}

/** 「第 N / M 关：待【X】审批」—— 链为空时给空串，不编一个"第 1 / 0 关"。 */
export function progressText (r) {
  const chain = parseChain(r)
  if (!chain.length) return ''
  return `第 ${currentNodeIndex(r) + 1} / ${chain.length} 关：待【${currentNodeName(r)}】审批`
}

/** 审批链的人话列表（提交确认框里用）。链为空返回空数组。 */
export function chainNames (r) {
  return parseChain(r).map((n, i) => `${i + 1}. ${(n && (n.name || n.role)) || '未命名节点'}`)
}
