/* v1019 打印闭环契约：从「模板」到「纸」再到「记录」
   ────────────────────────────────────────────────────────────────────────
   背景：v1017/v1018 把配置面复刻完了，但三张列表页 + 调拨详情页各自 window.print()
   打的是「当前表格」，模板改字号纸上不变；打印记录 0 行、打印常量 0 行。
   本契约守住五条：执行端点权限、真单据渲染、六处入口、记录回写、五条阻断修复。

   🔴 用 strip 去注释再断言：实现层说明里也会写这些标识符，直接读原文会假绿。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BE = path.resolve(ROOT, '../../hergent-erp')
const read = (p) => fs.readFileSync(p, 'utf8')
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')

let pass = 0, fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) } else { fail++; console.log('  ❌ ' + msg) }
}

console.log('\n── 打印闭环 v1019 ─────────────────────────────────')

const rt = strip(read(path.join(BE, 'server/routers/print_templates.py')))
const sr = strip(read(path.join(BE, 'server/server.py')))
const api = strip(read(path.join(ROOT, 'src/api/print.js')))
const exec = read(path.join(ROOT, 'src/utils/printDoc.js'))

// ── A 后端执行端点 ──────────────────────────────────────────
console.log('\n[A] 执行端点')
ok(/exec_router\s*=\s*APIRouter\(prefix="\/api\/psi\/print"/.test(rt), 'A1 执行端点挂 /api/psi，随单据权限')
ok(/@exec_router\.get\("\/render\/\{doc_type\}\/\{record_id\}"/.test(rt), 'A2 render 路由签名')
ok(/_PRINT_DOC_TYPES\s*=\s*\([^)]*sale_order[^)]*transfer/.test(rt), 'A3 五类单据白名单')
ok(/if doc_type not in _PRINT_DOC_TYPES/.test(rt), 'A4 非法单据类型 400')
ok(/not tmpl or tmpl\.get\("doc_type"\) != doc_type/.test(rt), 'A5 指定模板必须匹配单据类型')
ok(/_sanitize_html\(_render_document\(tmpl, data\)\)/.test(rt), 'A6 真单据渲染过清洗')
ok((rt.match(/HTTPException\(410/g) || []).length >= 2, 'A7 假 PDF /output /direct 已下线')
ok(/from routers\.print_templates import[\s\S]{0,120}exec_router as print_exec_router/.test(sr)
  && /app\.include_router\(print_exec_router\)/.test(sr), 'A8 server.py 注册执行 router')
ok(/is_default:\s*Any/.test(rt), 'A9 更新模板 is_default 兼容数字与字符串')

// ── B 前端执行器 ────────────────────────────────────────────
console.log('\n[B] 打印执行器')
ok(/\/api\/psi\/print\/render\//.test(api), 'B1 printApi.render 走执行端点')
ok(/raw:\s*true/.test(api) && /\/preview\//.test(api), 'B2 预览用 raw 取整包（不再被 data.data 吃掉 html）')
ok(/res\.success === false/.test(strip(read(path.join(ROOT, 'src/components/PrintTemplateList.vue')))), 'B3 预览检查 success')
ok(/setAttribute\('sandbox', 'allow-modals allow-same-origin'\)/.test(exec), 'B4 隐藏 iframe 可打印')
ok(!/allow-scripts/.test(exec), 'B5 执行器不给脚本权限')
ok(/\.print\(\)/.test(exec) && /printApi\.addLog/.test(exec), 'B6 打印后写记录')
ok(/if \(!ok\) return/.test(read(path.join(ROOT, 'src/pages/inventory/InvPurchaseDetail.vue'))), 'B7 采购纸没出来不记业务打印数')

// ── C 六处入口 ──────────────────────────────────────────────
console.log('\n[C] 单据入口')
const PAGES = {
  'InvSaleList.vue': 'sale_order', 'InvPurchaseList.vue': 'purchase_order',
  'InvTransferList.vue': 'transfer', 'InvSaleDetail.vue': 'sale_order',
  'InvPurchaseDetail.vue': 'purchase_order', 'InvTransferDetail.vue': 'transfer',
}
for (const [file, docType] of Object.entries(PAGES)) {
  const src = strip(read(path.join(ROOT, 'src/pages/inventory', file)))
  ok(/printDocument/.test(src) && src.includes(`'${docType}'`), `C ${file} 接执行器 (${docType})`)
}

// ── D 五条阻断修复 ──────────────────────────────────────────
console.log('\n[D] 阻断项修复')
ok(/HTTPException\(500, f"保存打印设置失败/.test(rt), 'D1 配置写失败不再 HTTP 200 假成功')
ok(/mt \+= _mm\(tmpl\.get\("height_offset"\), 0\)/.test(rt)
  && /mm\(t\.margin_top\) \+ mm\(t\.height_offset\)/.test(read(path.join(ROOT, 'src/utils/printTemplateRender.js'))),
  'D2 height_offset 前后端一致生效')
ok(!/sandbox="allow-modals"/.test(strip(read(path.join(ROOT, 'src/components/PrintPreview.vue')))), 'D3 预览 sandbox 已放开同源')
ok(!/sandbox="allow-modals"/.test(strip(read(path.join(ROOT, 'src/components/PrintDotEditor.vue')))), 'D4 套打预览 sandbox 已放开同源')
ok(!/sandbox="allow-modals"/.test(strip(read(path.join(ROOT, 'src/components/PrintCanvasEditor.vue')))), 'D5 设计器预览 sandbox 已放开同源')

console.log(`\n打印闭环 v1019：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
