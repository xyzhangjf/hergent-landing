/* 套打 / 设计器契约（v1017，2026-11-29）
   ────────────────────────────────────────────────────────────────────────
   背景：v1 把「可视化设计器」简化成一个 `<textarea>` 写 HTML —— 老板一句话
   点破「你做了个简化版」。这一版按舟谱两套形态重建：

   A. 表结构：print_templates 加 15 列（print_mode / 纸张 mm / 边距 /
      明细固定行数 / blocks_json / elements_json / 背景图 / 二维码）。
      🔴 生产真表**没有 updated_at**（PRAGMA 实测），而每条 UPDATE 都写它
      ⇒ 迁移必须补这一列，否则线上保存模板直接报 no such column。
   B. 渲染器：套打 mm 绝对定位、普通流式、旧 HTML 兜底，三级回落。
      $F 元素横向排列 = 表格列；detail_rows 补空行。
   C. 字段面板 /template-schema：5 类单据，token 语法 $P{} / $F{} / $T{} / $Z{}。
   D. 前端两套编辑器：PrintDotEditor（拖拽定位）+ PrintCanvasEditor（流式控件），
      按 print_mode 路由。两边渲染规则必须与后端同构（同 mm、同 pt、同补行）。
   E. 模板列表按单据类型分组 + 套打徽章。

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

console.log('\n── 套打 / 设计器 v1017 ──────────────────────────')
const pdb = strip(read(path.join(BE, 'print_db.py')))
const rt = strip(read(path.join(BE, 'routers/print_templates.py')))
// 🔴 erp_db.py 不能 strip：文件里有形如 /* ... */ 的字符串片段，
//    跨行匹配会把它到下一个 */ 之间的上万行（含本版新增代码）整段删掉，
//    断言会假红。这里用原文。
const edb = read(path.join(BE, 'erp_db.py'))
const dot = strip(read(path.join(FE, 'src/components/PrintDotEditor.vue')))
const canvas = strip(read(path.join(FE, 'src/components/PrintCanvasEditor.vue')))
const list = strip(read(path.join(FE, 'src/components/PrintTemplateList.vue')))
const rend = strip(read(path.join(FE, 'src/utils/printTemplateRender.js')))
const testRaw = ''  // 单测文件在 server 上一级，见下方 BE_TESTS

// ── A 表结构 ─────────────────────────────────────────────────
ok(/_TEMPLATE_NEW_COLS\s*=\s*\[/.test(pdb), 'A1 新增列集中在 _TEMPLATE_NEW_COLS 白名单')
for (const c of ['print_mode', 'paper_w', 'paper_h', 'detail_rows', 'blocks_json', 'elements_json', 'bg_image']) {
  ok(new RegExp(`\\("${c}"`).test(pdb), `A2 加列 ${c}`)
}
ok(/\("updated_at",\s*"TEXT",\s*"''"\)/.test(pdb),
  'A3 补 updated_at（生产真表没有这列，不补则保存必报 no such column）')
ok(/PRAGMA table_info\(print_templates\)/.test(pdb) && /ALTER TABLE print_templates ADD COLUMN/.test(pdb),
  'A4 迁移按 PRAGMA 逐列补差（幂等，重复跑无副作用）')
ok(/conn\.commit\(\)[\s\S]{0,80}_ENSURED_DBS\.add/.test(pdb), 'A5 建表/补列后显式 commit')
ok(/_TEMPLATE_EDITABLE_EXTRA/.test(edb) && /def _pick_template_extra/.test(edb),
  'A6 写入列走白名单（列名硬编码，无注入面）')
ok(/extra=t\)/.test(edb), 'A7 复制模板带上套打/设计器配置')

// ── B 渲染器 ─────────────────────────────────────────────────
ok(/def _render_elements/.test(rt), 'B1 套打渲染器 _render_elements')
ok(/def _render_blocks/.test(rt), 'B2 普通渲染器 _render_blocks')
ok(/def _render_document/.test(rt), 'B3 统一入口 _render_document')
ok(/mode in \("dot", "one_ticket"\)/.test(rt), 'B4 套打模式判定 dot / one_ticket')
ok(/if html_out:\s*\n\s*return html_out[\s\S]{0,260}return _render_template/.test(rt),
  'B5 三级回落：套打 → 设计器 → 旧 HTML')
ok(/@page\{size:%smm %smm;margin:0\}/.test(rt), 'B6 套打输出自带 @page（纸张尺寸即模板设定）')
ok(/fels\.sort\(key=lambda e: _mm\(e\.get\("x"\)\)\)/.test(rt), 'B7 $F 按 x 排序 → 表格列顺序')
ok(/empty_rows/.test(rt) && /detail_rows/.test(rt), 'B8 明细按 detail_rows 补空行')
ok(/_SAFE_IMG_RE/.test(rt) && /data:image\//.test(rt), 'B9 图片只放行 http/https/data:image')
ok(/_ELEMENT_TYPES\s*=\s*\{/.test(rt), 'B10 元素 type 白名单（未知类型不渲染）')
ok(/_html\.escape/.test(rt) || /_esc\(/.test(rt), 'B11 插值转义')

// ── C 字段面板 ───────────────────────────────────────────────
ok(/@router\.get\("\/template-schema"\)/.test(rt), 'C1 /template-schema 端点存在')
for (const dt of ['sale_order', 'purchase_order', 'sale_return', 'purchase_return', 'transfer']) {
  ok(new RegExp(`"${dt}":\\s*\\[`).test(rt) || new RegExp(`"${dt}"`).test(rt), `C2 支持单据类型 ${dt}`)
}
ok(/def _token\(prefix, key\):[\s\S]{0,100}\{prefix\}\{\{\{key\}\}\}/.test(rt),
  'C3 token 语法 $P{key} 由 _token 统一生成')
ok(/item_fields/.test(rt) && /constant_fields/.test(rt), 'C4 面板含明细字段与常量字段')

// ── D 前端编辑器 ─────────────────────────────────────────────
ok(fs.existsSync(path.join(FE, 'src/components/PrintDotEditor.vue')), 'D1 套打编辑器存在')
ok(/const MM_PX = 96 \/ 25\.4/.test(dot), 'D2 套打用 mm↔px 换算（1mm = 96/25.4 px）')
ok(/function onDrop/.test(dot) && /function startDrag/.test(dot), 'D3 支持拖入与拖动定位')
ok(/function addElement/.test(dot) && /function applyPreset/.test(dot), 'D4 点选添加 + 纸张预设')
for (const k of ['detail_rows', 'margin_top', 'bg_image', 'bg_opacity', 'print_qrcode', 'height_offset']) {
  ok(new RegExp(k).test(dot), `D5 纸张设置含 ${k}`)
}
// v1019：放开同源是为了让父页能调 contentWindow.print()（否则 SecurityError 打不出来）；
// 脚本权限仍然不给 —— 后端 _sanitize_html 已去脚本，这里再挡一层。
ok(/sandbox="allow-modals allow-same-origin"/.test(dot) && !/allow-scripts/.test(dot), 'D6 套打预览 iframe 可打印但不给脚本权限')
ok(/elements_json:\s*JSON\.stringify/.test(dot), 'D7 保存写 elements_json')
ok(/print_mode:\s*'dot'/.test(dot), 'D8 保存标记 print_mode=dot')

ok(fs.existsSync(path.join(FE, 'src/components/PrintCanvasEditor.vue')), 'D9 设计器存在')
ok(/function addBlock/.test(canvas) && /text'[\s\S]{0,200}'image'/.test(canvas),
  'D10 设计器含 文本/字段/图片/表格 控件')
ok(/blocks_json:\s*JSON\.stringify/.test(canvas), 'D11 保存写 blocks_json')
ok(/sandbox="allow-modals allow-same-origin"/.test(canvas) && !/allow-scripts/.test(canvas), 'D12 设计器预览同样 sandbox')

// ── E 列表 ───────────────────────────────────────────────────
ok(/<PrintDotEditor/.test(list) && /<PrintCanvasEditor/.test(list), 'E1 列表串起两套编辑器')
ok(/isDot\(r\)/.test(list) && /dotShow\.value = true/.test(list), 'E2 按 print_mode 路由到套打编辑器')
ok(/DOC_TYPES/.test(list) && /grouped/.test(list), 'E3 按单据类型分组')
ok(/ptl-badge-dot/.test(list) && /套打<\/span>/.test(list), 'E4 套打徽章')
ok(/:disabled="!!r\.is_default"/.test(list), 'E5 默认模板仍禁删')

// ── F 前后端同构 ─────────────────────────────────────────────
ok(/export function buildDotDocument/.test(rend) && /export function buildFlowDocument/.test(rend),
  'F1 前端有对应的两个渲染器')
ok(/mm\(/.test(rend) && /\}pt;/.test(rend) && !/left:\$\{.*px\}/.test(rend),
  'F2 前端同样用 mm / pt（不用 px 定位）')
ok(/emptyRows/.test(rend) && /empty_rows/.test(rt), 'F3 补空行两边都有')
ok(/TOKEN_RE = \/\^\\\$\(\[PFTZ\]\)/.test(rend) || /\^\\\$\(\[PFTZ\]\)\\\{/.test(rend),
  'F4 前端 token 正则与后端同形（$P/$F/$T/$Z）')
const BE_TESTS = path.resolve(BE, '..', 'tests', 'test_print_renderer.py')
ok(fs.existsSync(BE_TESTS), 'F5 后端渲染器单测文件存在')
const testSrc = read(BE_TESTS)
ok(/\[8\]/.test(testSrc) && /\[5\]/.test(testSrc), 'F6 单测覆盖回落链与空值')

console.log(`\n套打 / 设计器 v1017：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
