/* ============================================================
   fundLabels.js —— 资金管理「词表 + 单据元信息」唯一源
   ------------------------------------------------------------
   页面不各自 hardcode 单据中文名 / 对方类型 / 是否需要明细行。
   引擎 FundsDoc.vue 与所有报表页都从这里取，改一处全站一致
   （对齐 UI-SPEC §8 + 仓配规范「词表唯一源」纪律）。
   ============================================================ */

/* 单据类型 → 元信息
   partyType: 对方类型（customer/supplier/internal/none）
   partyLabel: 对方下拉/输入框标签
   itemMode: 明细行模式（null / 'settle' 源单核销 / 'cost' 商品成本）
   dir: 资金方向（in 收 / out 付 / transfer 调拨 / cost 成本） */
export const FUND_DOC_META = {
  receipt:          { label: '收款单',     partyType: 'customer', partyLabel: '客户',   itemMode: null,      dir: 'in' },
  'customer-fee':   { label: '客户费用单', partyType: 'customer', partyLabel: '客户',   itemMode: null,      dir: 'in' },
  'advance-receipt':{ label: '预收款单',   partyType: 'customer', partyLabel: '客户',   itemMode: null,      dir: 'in' },
  writeoff:         { label: '核销单',     partyType: 'customer', partyLabel: '客户',   itemMode: 'settle',  dir: 'in' },
  'sales-settle':   { label: '销货结算单', partyType: 'customer', partyLabel: '客户',   itemMode: 'settle',  dir: 'in' },
  'return-settle':  { label: '退货结算单', partyType: 'customer', partyLabel: '客户',   itemMode: 'settle',  dir: 'in' },
  'other-receivable':{ label: '其他应收单', partyType: 'customer', partyLabel: '客户',  itemMode: null,      dir: 'in' },
  payment:          { label: '付款单',     partyType: 'supplier', partyLabel: '供应商', itemMode: null,      dir: 'out' },
  'supplier-fee':   { label: '供应商费用单', partyType: 'supplier', partyLabel: '供应商', itemMode: null,    dir: 'out' },
  'advance-payment':{ label: '预付款单',   partyType: 'supplier', partyLabel: '供应商', itemMode: null,      dir: 'out' },
  'purchase-settle':{ label: '采购结算单', partyType: 'supplier', partyLabel: '供应商', itemMode: 'settle',  dir: 'out' },
  'internal-fee':   { label: '内部费用单', partyType: 'internal', partyLabel: '员工',   itemMode: null,      dir: 'out' },
  'internal-income':{ label: '内部收入单', partyType: 'internal', partyLabel: '员工',   itemMode: null,      dir: 'in' },
  transfer:         { label: '资金调拨单', partyType: 'none',     partyLabel: '',       itemMode: null,      dir: 'transfer' },
  'in-cost':        { label: '入库核算单', partyType: 'supplier', partyLabel: '供应商', itemMode: 'cost',    dir: 'cost' },
  'out-cost':       { label: '出库核算单', partyType: 'customer', partyLabel: '客户',   itemMode: 'cost',    dir: 'cost' },
  'cost-adjust':    { label: '成本调价单', partyType: 'none',     partyLabel: '',       itemMode: 'cost',    dir: 'cost' }
}

/* 单据类型 → 中文名（列表/详情通用） */
export function fundDocLabel(t) {
  return (FUND_DOC_META[t] && FUND_DOC_META[t].label) || t || '单据'
}

/* 状态中文 + 徽标修饰类（全局 .tag 的 ok/warn/bad/info） */
export const FUND_DOC_STATUS = {
  draft:  { label: '草稿',   tag: 'info' },
  posted: { label: '已过账', tag: 'ok' },
  void:   { label: '已作废', tag: 'bad' }
}
/* 🔴 v1012：库里状态**两套写法并存** —— 新建单写 'draft'/'posted'/'void'，
   历史导入的 8,649 张写「已审核」。不归一化时真实账上状态列整列显示「未知」。
   与后端 `_STATUS_ALIASES` 同一张表，改一处必须同步另一处。 */
export const FUND_STATUS_ALIAS = {
  '草稿': 'draft', '待审核': 'draft',
  '已审核': 'posted', '已过账': 'posted',
  '已作废': 'void', '作废': 'void'
}
export function normFundStatus(s) {
  const k = String(s == null ? '' : s).trim()
  if (FUND_DOC_STATUS[k]) return k
  return FUND_STATUS_ALIAS[k] || k
}
export function fundStatusText(s) {
  const k = normFundStatus(s)
  return (FUND_DOC_STATUS[k] && FUND_DOC_STATUS[k].label) || '未知'
}
export function fundStatusTag(s) {
  const k = normFundStatus(s)
  return (FUND_DOC_STATUS[k] && FUND_DOC_STATUS[k].tag) || ''
}

/* D-1 收款闭环状态：历史档与新六态是两个口径，不能只按 status 文本显示。
   workflow_version=0 的历史已审核只叫「历史已入账」，不得冒充新流程「已完成」。 */
export const RECEIPT_WORKFLOW_STATUS = {
  draft:        { label: '草稿',   tag: 'info' },
  pending:      { label: '待审核', tag: 'warn' },
  approved:     { label: '待交款', tag: 'info' },
  handing_over: { label: '交款中', tag: 'warn' },
  completed:    { label: '已完成', tag: 'ok' },
  void:         { label: '已作废', tag: 'bad' },
}

export function receiptStatusText(d) {
  if (Number(d && d.workflow_version) !== 1) {
    const k = normFundStatus(d && d.status)
    if (k === 'posted') return '历史已入账'
    if (k === 'draft') return '历史草稿'
    if (k === 'void') return '已作废'
    return '历史单据'
  }
  const k = String(d.status || '')
  if (k === 'void' && Number(d.reversed_receipt_id || 0) > 0) return '红冲单'
  if (k === 'completed' && Number(d.reversed_receipt_id || 0) > 0) return '已红冲'
  return (RECEIPT_WORKFLOW_STATUS[k] && RECEIPT_WORKFLOW_STATUS[k].label) || '未知'
}

export function receiptStatusTag(d) {
  if (Number(d && d.workflow_version) !== 1) return normFundStatus(d && d.status) === 'void' ? 'bad' : 'info'
  const k = String(d.status || '')
  return (RECEIPT_WORKFLOW_STATUS[k] && RECEIPT_WORKFLOW_STATUS[k].tag) || ''
}

/* 明细行模式 → 列定义（引擎复用） */
export const FUND_ITEM_COLS = {
  settle: [
    { key: 'ref_no',  label: '源单号', placeholder: '如 XS20261011-001', type: 'text' },
    { key: 'amount',  label: '金额',   placeholder: '0.00', type: 'num' }
  ],
  cost: [
    { key: 'product_name', label: '商品', placeholder: '商品名称', type: 'text' },
    { key: 'qty',          label: '数量', placeholder: '0',     type: 'num' },
    { key: 'cost',         label: '单位成本', placeholder: '0.00', type: 'num' }
  ]
}
