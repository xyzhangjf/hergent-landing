/* 打印模板 M2 契约（v1015，2026-11-29）
   ────────────────────────────────────────────────────────────────────────
   钉住「改了不报错、下次一定出事」的事：

   A. 后端 template-variables 接口的 key 必须 = 渲染数据真实字段（铁律 11：
      枚举值必须库里真实存值，否则编辑器插入的占位符预览全是空白）。
      具体：采购单 7 类、销售单 9 类，且 items_table 不是 items。
   B. 预览 HTML 清洗：`_sanitize_html` 去 script / on* 事件 / javascript:
      / iframe·object / @import；三条渲染出口（preview/output/direct）都过清洗。
   C. 明细单元格 HTML 转义（商品名带尖括号不得破坏表格）。
   D. 前端接线：Print.vue 挂载 PrintTemplateList；三个组件存在且职责到位
      （列表 CRUD + 编辑器变量插入 + 预览 sandbox iframe）。
   E. printApi 封装了 variables / preview / setDefault 三条，走已映射 /api/print。

   🔴 静态判据剥注释；必须注册进 tests/run-all.mjs。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FE = ROOT
const BE = path.resolve(ROOT, '../../hergent-erp/server')
const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')
const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/^\s*\/\/.*$/gm, '')

let pass = 0, fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) } else { fail++; console.log('  ❌ ' + msg) }
}

console.log('打印模板 M2 契约（v1015）\n')

const rt = strip(read(path.join(BE, 'routers/print_templates.py')))

// ── A 变量清单与渲染数据同源 ─────────────────────────────────
ok(/@router\.get\("\/template-variables"\)/.test(rt), 'A1 后端有 /template-variables 端点')
const poBlock = rt.match(/"purchase_order"\s*:\s*\[([\s\S]*?)\]\s*,\s*"sale_order"/)?.[1] || ''
const soBlock = rt.match(/"sale_order"\s*:\s*\[([\s\S]*?)\n\s*\],?\s*\n\}/)?.[1] || ''
const keysOf = (b) => [...b.matchAll(/"key"\s*:\s*"([a-z_]+)"/g)].map(m => m[1])
const poKeys = keysOf(poBlock)
const soKeys = keysOf(soBlock)
const poNeed = ['order_no', 'order_date', 'status', 'supplier_name', 'total_amount', 'note', 'items_table']
ok(poNeed.every(k => poKeys.includes(k)), `A2 采购单变量含全部真实渲染字段（实际 ${poKeys.join(',')}）`)
ok(!poKeys.includes('items') && poKeys.includes('items_table'), 'A3 明细用 items_table，不暴露 items 原始数据')
ok(!poKeys.includes('customer_name'), 'A4 采购单变量无 customer_name（真实数据里没有，防假变量）')
const soNeed = ['order_no', 'order_date', 'status', 'customer_name', 'customer_phone', 'customer_address', 'total_amount', 'discount', 'note', 'items_table']
ok(soNeed.every(k => soKeys.includes(k)), `A5 销售单变量含客户/优惠/明细真实字段（实际 ${soKeys.join(',')}）`)
// 变量清单的 key 必须能在 _load_record_data 返回字典里找到对应的字面量键
const renderFn = rt.match(/def _load_record_data[\s\S]*?def _sample_data/)?.[0] || ''
for (const k of ['order_no', 'supplier_name', 'total_amount', 'customer_name', 'items']) {
  ok(new RegExp(`"${k}"\\s*:`).test(renderFn), `A6 渲染数据真实返回 ${k}（变量 ${k.replace('items','items_table')} 有来源）`)
}

// ── B HTML 清洗 ──────────────────────────────────────────────
ok(/def _sanitize_html\s*\(/.test(rt), 'B1 后端有 _sanitize_html')
ok(/_SCRIPT_RE\s*=/.test(rt) && /_SCRIPT_RE\.sub\("",/.test(rt), 'B2 清洗去 <script> 块')
ok(/_ONATTR_RE/.test(rt) && /_ONATTR_RE\.sub\("",/.test(rt), 'B3 清洗去 on* 事件属性')
ok(/_JSURL_RE/.test(rt) && /javascript:/.test(rt), 'B4 清洗去 javascript: 伪协议')
ok(/_IFRAME_RE/.test(rt) && /iframe\|object\|embed/.test(rt), 'B5 清洗去 iframe/object/embed')
ok(/_CSS_IMPORT_RE/.test(rt) && /@import/.test(rt), 'B6 清洗去 CSS @import 外链')
// v1017 起三条出口统一走 _render_document（内部按 print_mode 分派套打/设计器/旧 HTML），
// 出口处的清洗位置随之改变 —— 断言改认新入口，语义不变：三个出口都必须过清洗。
// v1019：假 PDF 的 /output /direct 已下线（返 410），新增执行端点 /api/psi/print/render。
// 清洗要求不变：预览与执行端点都必须过 _sanitize_html。
const sanitizeCalls = (rt.match(/_sanitize_html\(_render_document\(/g) || []).length
ok(sanitizeCalls >= 2, `B7 渲染出口都过清洗（preview/执行端点，实际 ${sanitizeCalls} 处）`)
ok((rt.match(/HTTPException\(410/g) || []).length >= 2, 'B7b 假 PDF 两个出口已下线')

// ── C 明细单元格转义 ─────────────────────────────────────────
const renderTpl = rt.match(/def _render_template[\s\S]*?def _load_record_data/)?.[0] || ''
ok(/_html\.escape/.test(renderTpl), 'C1 _render_template 用 html.escape')
ok(/esc\s*=\s*lambda/.test(renderTpl) && /esc\(it\.get\("name"/.test(renderTpl), 'C2 明细商品名/规格经 esc() 转义')

// ── D 前端接线 ───────────────────────────────────────────────
const printVue = strip(read(path.join(FE, 'src/pages/Print.vue')))
ok(/import PrintTemplateList from '..\/components\/PrintTemplateList\.vue'/.test(printVue), 'D1 Print.vue 引入 PrintTemplateList')
ok(/<PrintTemplateList[^>]*v-else-if="tab === 'templates'"[^>]*\/>/.test(printVue), 'D2 templates 页签挂载列表组件')
ok(!/模板编辑器与变量插入正在开发/.test(printVue), 'D3 M2 空态文案已移除')

const list = strip(read(path.join(FE, 'src/components/PrintTemplateList.vue')))
for (const fn of ['loadAll', 'openCreate', 'openEdit', 'doDuplicate', 'doDelete', 'doPreview']) {
  ok(new RegExp(`function ${fn}\\s*\\(`).test(list), `D4 列表组件有 ${fn} 动作`)
}
ok(/confirm\(/.test(list) && /删除模板/.test(list), 'D5 删除模板二次确认')
ok(/:disabled="!!r\.is_default"/.test(list), 'D6 默认模板禁止删除')
ok(/<PrintTemplateEditor/.test(list) && /<PrintPreview/.test(list), 'D7 列表串起编辑器与预览')

const editor = strip(read(path.join(FE, 'src/components/PrintTemplateEditor.vue')))
ok(/function insertVar\s*\(/.test(editor) && /selectionStart/.test(editor), 'E1 编辑器变量插入到光标处')
ok(/\{\{\$\{key\}\}\}/.test(read(path.join(FE, 'src/components/PrintTemplateEditor.vue'))), 'E2 变量占位符格式 {{key}}')
ok(/请填写模板名称/.test(editor), 'E3 编辑器有模板名非空校验')
ok(/<textarea/.test(editor) && !/contenteditable/.test(editor), 'E4 内容用纯文本 HTML 编辑，不开富文本执行')

const previewRaw = read(path.join(FE, 'src/components/PrintPreview.vue'))
const preview = strip(previewRaw)
ok(/sandbox="allow-modals allow-same-origin"/.test(preview), 'E5 预览 iframe sandbox 可打印')
// 🔴 用 strip 后的正文判，注释里写着「不给 allow-scripts」会被原文误命中（本契约首版假红）。
// v1019：放开同源才能让父页调 print()；脚本权限仍绝不给。
ok(!/allow-scripts/.test(preview) && /allow-same-origin/.test(preview), 'E6 预览 iframe 不给脚本权限、保留同源')
ok(/contentWindow/.test(preview) && /\.print\(\)/.test(preview), 'E7 预览打印走 iframe.contentWindow.print()')
ok(/@page/.test(preview) && /size:/.test(preview), 'E8 预览注入 @page 纸张设置')

// ── F API 封装 ───────────────────────────────────────────────
const api = strip(read(path.join(FE, 'src/api/print.js')))
ok(/variables:\s*\(docType\)/.test(api) && /template-variables/.test(api), 'F1 printApi.variables 封装')
ok(/preview:\s*\(id, recordId\)/.test(api) && /\/preview\//.test(api), 'F2 printApi.preview 封装')
ok(/setDefault:\s*\(id\)/.test(api) && /is_default:\s*'1'/.test(api), 'F3 printApi.setDefault 走 PUT + is_default')

console.log(`\n${pass}/${pass + fail} 通过`)
process.exit(fail ? 1 : 0)
