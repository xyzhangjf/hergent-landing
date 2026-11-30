/* ============================================================
   printTemplateRender.js — 打印模板渲染器（前端侧，v1017）
   ------------------------------------------------------------
   与后端 `routers/print_templates.py::_render_elements/_render_blocks`
   **同一套规则**：坐标 mm、字号 pt、四类占位（$P/$T/$F/$Z）、
   明细 $F 横向排列 = 表格列、空行补到 detail_rows。

   两处用途：
     1. 画布编辑器里「本地即时预览」（不请求后端，改一个坐标立刻见效果）
     2. 打印时若需要纯前端出稿（离线/断网），可直接用 build*Doc

   ⚠️ 改这里的任何规则，必须同批改后端同名函数，否则会出现
      「编辑器里对齐了、打出来错位」——这类 bug 只有真机才看得见。
   ============================================================ */

const FIELD_LABEL = {
  order_no: '单号', order_date: '单据日期', status: '单据状态', note: '备注',
  supplier_name: '供应商名称', supplier_phone: '供应商电话', supplier_address: '供应商地址',
  customer_name: '客户名称', customer_phone: '客户电话', customer_address: '客户地址',
  total_amount: '合计金额', total_qty: '合计数量', item_count: '品项数',
  discount: '优惠金额',
  no: '行号', name: '商品名称', spec: '规格',
  quantity: '数量', unit: '单位', price: '单价', amount: '金额',
}

/** 单据类型：只列真实支持取数的 5 类（与后端 _SCHEMA_GROUPS 同源）。 */
export const DOC_TYPES = [
  { key: 'sale_order', label: '销售单' },
  { key: 'purchase_order', label: '采购单' },
  { key: 'sale_return', label: '销售退货单' },
  { key: 'purchase_return', label: '采购退货单' },
  { key: 'transfer', label: '调拨单' },
]

/** 套打纸张预设（mm）。商超三联单主流规格。 */
export const DOT_PRESETS = [
  { key: 'tri206', label: '三联单 206×117', w: 206, h: 117 },
  { key: 'tri241', label: '针式连续纸 241×140', w: 241, h: 140 },
  { key: 'custom', label: '自定义尺寸', w: 0, h: 0 },
]

/** 元素类型 → 中文名（画布图例 & 属性面板共用） */
export const ELEMENT_LABEL = {
  P: '单据字段', T: '合计字段', F: '明细列', Z: '打印常量',
  text: '固定文字', image: '图片', table: '明细表格',
  qrcode: '二维码', barcode: '条形码', grid: '布局网格',
}

/** 普通模式的流式控件 */
export const BLOCK_LABEL = {
  text: '标题文字', field: '字段', image: '图片', table: '明细表格',
}

export function fieldLabel(key) {
  return FIELD_LABEL[key] || key || ''
}

export function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

export function alignOf(v, dflt = 'left') {
  const a = String(v || '').trim().toLowerCase()
  return ['left', 'center', 'right'].includes(a) ? a : dflt
}

export function mm(v, dflt = 0) {
  const n = Number(v)
  return Number.isFinite(n) ? n : dflt
}

const TOKEN_RE = /^\$([PFTZ])\{([^}]*)\}$/
const LEGACY_RE = /^\{\{([^}]*)\}\}$/

/** $P{order_no} / $T{total_amount} / $Z{中百} / {{order_no}} / 纯文本 → 字符串 */
export function resolveToken(token, data, constants, item) {
  if (token == null) return ''
  const s = String(token).trim()
  const m = s.match(TOKEN_RE)
  if (m) {
    const [, prefix, key] = m
    if (prefix === 'Z') return (constants || {})[key] ?? ''
    if (prefix === 'F') return item ? (item[key] ?? '') : ((data || {})[key] ?? '')
    return (data || {})[key] ?? ''
  }
  const m2 = s.match(LEGACY_RE)
  if (m2) return (data || {})[m2[1]] ?? ''
  return s
}

/** 明细列（$F 元素横向排列 = 表格列） */
export function columnsFromElements(elements) {
  return (elements || [])
    .filter(e => e && e.type === 'F')
    .slice()
    .sort((a, b) => mm(a.x) - mm(b.x))
    .map(e => ({
      key: e.field || '',
      label: fieldLabel(e.field),
      w: mm(e.w, 20),
      align: e.align || 'center',
      fontSize: mm(e.fontSize, 9),
    }))
}

export function buildItemsTable(items, cols, emptyRows = 0) {
  const list = Array.isArray(items) ? items : []
  const columns = (cols && cols.length) ? cols : [
    { key: 'no', label: '行号' }, { key: 'name', label: '商品名称' },
    { key: 'spec', label: '规格' }, { key: 'quantity', label: '数量' },
    { key: 'unit', label: '单位' }, { key: 'price', label: '单价' },
    { key: 'amount', label: '金额' },
  ]
  const th = columns.map(c =>
    `<th style="${c.w ? `width:${mm(c.w, 20)}mm;` : ''}font-size:${mm(c.fontSize, 9)}pt">${escapeHtml(c.label || c.key)}</th>`
  ).join('')
  let body = list.map(it =>
    `<tr>${columns.map(c =>
      `<td style="text-align:${alignOf(c.align, 'center')};font-size:${mm(c.fontSize, 9)}pt">${escapeHtml(it ? it[c.key] : '')}</td>`
    ).join('')}</tr>`
  ).join('')
  const pad = Math.max(0, Number(emptyRows || 0) - list.length)
  for (let i = 0; i < pad; i += 1) {
    body += `<tr>${columns.map(() => '<td>&nbsp;</td>').join('')}</tr>`
  }
  return `<table class="pz-tbl" style="width:100%;border-collapse:collapse">`
    + `<thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>`
}

function safeImg(src) {
  const s = String(src || '').trim()
  return /^(https?:\/\/|data:image\/)/i.test(s) ? s : ''
}

/** 套打：elements_json → 完整 HTML 文档（含 @page，可直接塞 iframe srcdoc） */
export function buildDotDocument(template, data, constants) {
  const t = template || {}
  let els = []
  try {
    els = JSON.parse(t.elements_json || '[]')
  } catch (e) {
    els = []
  }
  const list = (Array.isArray(els) ? els : []).filter(e => e && ELEMENT_LABEL[e.type])
  if (!list.length) return ''

  const pw = mm(t.paper_w, 0) || 206
  const ph = mm(t.paper_h, 0) || 117
  // v1019：高度偏移加到上边距 —— 套打打歪时唯一的校准手段；前后端必须一致。
  const mt = mm(t.margin_top) + mm(t.height_offset), mr = mm(t.margin_right)
  const mb = mm(t.margin_bottom), ml = mm(t.margin_left)
  const items = (data && data.items) || []

  const parts = []
  const bg = safeImg(t.bg_image)
  if (bg) {
    const op = Math.max(0, Math.min(100, Number(t.bg_opacity ?? 100)))
    parts.push(`<img class="pz-bg" src="${escapeHtml(bg)}" style="position:absolute;left:0;top:0;width:${pw}mm;height:${ph}mm;opacity:${(op / 100).toFixed(2)}">`)
  }

  if (columnsFromElements(list).length) {
    const cols = columnsFromElements(list)
    const first = list.filter(e => e.type === 'F').sort((a, b) => mm(a.x) - mm(b.x))[0]
    const w = cols.reduce((s, c) => s + mm(c.w, 20), 0)
    parts.push(`<div style="position:absolute;left:${mm(first.x)}mm;top:${mm(first.y)}mm;width:${w}mm">`
      + buildItemsTable(items, cols, Number(t.detail_rows || 0)) + '</div>')
  }

  list.forEach((e) => {
    if (e.type === 'F') return
    const base = `position:absolute;left:${mm(e.x)}mm;top:${mm(e.y)}mm;width:${mm(e.w, 40)}mm;`
      + `min-height:${mm(e.h, 6)}mm;font-size:${mm(e.fontSize, 9)}pt;text-align:${alignOf(e.align)};`
      + `${e.bold ? 'font-weight:700;' : ''}`
    if (['P', 'T', 'Z', 'text'].includes(e.type)) {
      const val = resolveToken(e.token || e.field || e.text, data, constants)
      parts.push(`<div style="${base}">${escapeHtml(val)}</div>`)
    } else if (e.type === 'image') {
      const src = safeImg(e.src)
      if (src) parts.push(`<img src="${escapeHtml(src)}" style="${base}object-fit:contain">`)
    } else if (e.type === 'table') {
      parts.push(`<div style="${base}">${buildItemsTable(items, e.cols || null, 0)}</div>`)
    } else if (e.type === 'qrcode' || e.type === 'barcode') {
      // 一期不生成图形，印内容文本占位（与后端一致）；二期接入二维码库再补真图
      const txt = resolveToken(e.token || t.qr_content, data, constants)
      parts.push(`<div style="${base}border:1px dashed #999;font-size:7pt;text-align:center">${escapeHtml(txt)}</div>`)
    } else if (e.type === 'grid') {
      parts.push(`<div style="${base}border:1px solid #ccc"></div>`)
    }
  })

  return `<!doctype html><html><head><meta charset="utf-8"><style>`
    + `@page{size:${pw}mm ${ph}mm;margin:0}`
    + `body{margin:0}`
    + `.pz-page{position:relative;width:${pw}mm;height:${ph}mm;margin:0 auto;`
    + `font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;color:#000;overflow:hidden}`
    + `.pz-page .pz-tbl th,.pz-page .pz-tbl td{border:1px solid #000;padding:0 1mm;line-height:1.4}`
    + `</style></head><body>`
    + `<div class="pz-page" style="padding:${mt}mm ${mr}mm ${mb}mm ${ml}mm">${parts.join('')}</div>`
    + `</body></html>`
}

/** 普通模式：blocks_json → 完整 HTML 文档（流式） */
export function buildFlowDocument(template, data, constants) {
  const t = template || {}
  let blocks = []
  try {
    blocks = JSON.parse(t.blocks_json || '[]')
  } catch (e) {
    blocks = []
  }
  const list = (Array.isArray(blocks) ? blocks : []).filter(b => b && BLOCK_LABEL[b.type])
  if (!list.length) return ''
  const items = (data && data.items) || []

  const body = list.map((b) => {
    const fs = mm(b.fontSize, 10)
    const al = alignOf(b.align)
    const bold = b.bold ? 'font-weight:700;' : ''
    if (b.type === 'text') {
      return `<div style="font-size:${fs}pt;text-align:${al};${bold}">${escapeHtml(b.text)}</div>`
    }
    if (b.type === 'field') {
      const flag = b.label ? `<span style="color:#555">${escapeHtml(b.label)}：</span>` : ''
      return `<div style="font-size:${fs}pt;text-align:${al};${bold}">${flag}`
        + `${escapeHtml(resolveToken(b.token || b.field, data, constants))}</div>`
    }
    if (b.type === 'image') {
      const src = safeImg(b.src)
      if (!src) return ''
      const w = mm(b.w, 0)
      return `<div style="text-align:${al}"><img src="${escapeHtml(src)}" style="${w ? `width:${w}mm;` : ''}max-width:100%"></div>`
    }
    if (b.type === 'table') {
      return buildItemsTable(items, b.cols || null, 0)
    }
    return ''
  }).join('')

  if (!body) return ''
  return `<!doctype html><html><head><meta charset="utf-8"><style>`
    + `@page{margin:10mm}body{margin:0}`
    + `.pz-doc{font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;color:#111;padding:12mm;line-height:1.6}`
    + `.pz-doc .pz-tbl th,.pz-doc .pz-tbl td{border:1px solid #333;padding:1mm 2mm}`
    + `.pz-doc .pz-tbl thead th{background:#f2f2f2}`
    + `</style></head><body><div class="pz-doc">${body}</div></body></html>`
}

/** 统一入口：按 print_mode 选套打/普通；都空返回 ''（调用方回落到后端 template_html 预览） */
export function buildTemplateDocument(template, data, constants) {
  const mode = String((template && template.print_mode) || 'normal')
  if (mode === 'dot' || mode === 'one_ticket') {
    const dot = buildDotDocument(template, data, constants)
    if (dot) return dot
  }
  return buildFlowDocument(template, data, constants)
}

/** 样张数据：编辑器没有真实单据时用它预览（与后端 _sample_data 一致） */
export const SAMPLE_DATA = {
  order_no: 'SO-2026-0001',
  order_date: '2026-06-22',
  customer_name: '测试客户',
  customer_phone: '13800138000',
  customer_address: '北京市朝阳区测试路100号',
  supplier_name: '测试供应商',
  supplier_phone: '027-88886666',
  supplier_address: '武汉市江汉区测试大道1号',
  total_amount: '12,580.00',
  total_qty: '30',
  item_count: 2,
  discount: '200.00',
  status: '已签收',
  note: '样例数据',
  items: [
    { no: 1, name: '示例商品A', spec: '500ml×24瓶', quantity: 10, unit: '箱', price: '58.00', amount: '580.00' },
    { no: 2, name: '示例商品B', spec: '200g×12袋', quantity: 20, unit: '箱', price: '35.00', amount: '700.00' },
  ],
}
