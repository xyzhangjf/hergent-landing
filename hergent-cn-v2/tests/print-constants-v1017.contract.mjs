/* 打印常量契约（v1017，2026-11-29）
   ────────────────────────────────────────────────────────────────────────
   钉住「商超送货单印不出供应商编码 = 直接拒收」这条业务刚需的实现：

   A. 数据层 print_db.py：print_constants 独立表（不复用 custom_fields ——
      那张表是 module='products' 的商品字段，语义完全不同）；
      上限 30 条 / 字段名 ≤10 字 / 字段值 ≤16 字，应用层校验。
   B. 接口 /api/print/constants 四件套；错误走 raise HTTPException，
      不用 `return x or HTTPException(...)`（那是假 404，本项目踩过）。
   C. 前端 PrintConstantsPanel.vue 挂在模板列表的「打印常量」子页签；
      上限与后端同源、删除二次确认。
   D. 常量要能真的进模板：constants_map() + $Z{} 解析。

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

console.log('\n── 打印常量 v1017 ───────────────────────────────')
const pdb = strip(read(path.join(BE, 'print_db.py')))
const rt = strip(read(path.join(BE, 'routers/print_templates.py')))
const api = strip(read(path.join(FE, 'src/api/print.js')))
const panel = strip(read(path.join(FE, 'src/components/PrintConstantsPanel.vue')))
const list = strip(read(path.join(FE, 'src/components/PrintTemplateList.vue')))

// ── A 数据层 ─────────────────────────────────────────────────
ok(/CREATE TABLE IF NOT EXISTS print_constants/.test(pdb), 'A1 print_constants 独立建表')
ok(/UNIQUE\(field_name\)/.test(pdb), 'A2 字段名唯一（同名校验有 DB 兜底）')
ok(/CONSTANTS_MAX\s*=\s*30/.test(pdb) && /CONST_NAME_MAX\s*=\s*10/.test(pdb)
  && /CONST_VALUE_MAX\s*=\s*16/.test(pdb), 'A3 上限 30 条 / 名 10 字 / 值 16 字')
ok(/打印常量最多/.test(pdb) && /字段名最多/.test(pdb) && /字段值最多/.test(pdb),
  'A4 超限报中文文案（业务口吻，不露技术词）')
ok(/字段名「\{n\}」已经有了/.test(pdb), 'A5 重名给明确提示，不吞成通用错误')
ok(/def constants_create[\s\S]{0,400}get_db_tx\(\)/.test(pdb), 'A6 写走 get_db_tx（读连接 finally 是 rollback）')
ok(/def constants_update\(cid[\s\S]{0,600}id!=\?/.test(pdb),
  'A7 改名查重排除自身（id!=?，写成 id=? 会把自己判成重名）')
ok(/def constants_map\(\)/.test(pdb) && /field_name.*field_value/.test(pdb),
  'A8 constants_map() 供渲染器按名取值')

// ── B 接口 ───────────────────────────────────────────────────
ok(/@router\.get\("\/constants"\)/.test(rt), 'B1 GET /constants')
ok(/@router\.post\("\/constants"\)/.test(rt), 'B2 POST /constants')
ok(/@router\.put\("\/constants\/\{cid\}"\)/.test(rt), 'B3 PUT /constants/{id}')
ok(/@router\.delete\("\/constants\/\{cid\}"\)/.test(rt), 'B4 DELETE /constants/{id}')
ok(/except ValueError as e:\s*\n\s*raise HTTPException\(400, str\(e\)\)/.test(rt),
  'B5 校验失败转 400 并把原因原样给前端')
ok(/raise HTTPException\(404, "这条常量不存在/.test(rt),
  'B6 不存在时 raise 404（不是 return ... or HTTPException，那种是假 404）')
ok(/print_db\.ensure_tables\(\)/.test(rt), 'B7 路由入口先建表/补列（租户库 lazy）')

// ── C 前端 ───────────────────────────────────────────────────
ok(/constants:\s*\(\)\s*=>\s*api\('\/api\/print\/constants'\)/.test(api), 'C1 printApi.constants 封装')
ok(/createConstant:.*POST/.test(api) && /updateConstant:.*PUT/.test(api)
  && /deleteConstant:.*DELETE/.test(api), 'C2 增/改/删三个动作齐备')
ok(fs.existsSync(path.join(FE, 'src/components/PrintConstantsPanel.vue')), 'C3 常量面板组件存在')
ok(/const nameMax = 10/.test(panel) && /const valueMax = 16/.test(panel)
  && /const maxCount = 30/.test(panel), 'C4 前端上限与后端同源（30/10/16）')
ok(/confirm\(/.test(panel) && /删除常量/.test(panel), 'C5 删除二次确认')
ok(/const canAdd = computed\(\(\) => rows\.value\.length < maxCount\)/.test(panel),
  'C6 到上限后禁用新增（不靠提交后报错）')
ok(/emit\('changed'\)/.test(panel), 'C7 常量变更通知父级刷新字段面板')
ok(/<PrintConstantsPanel/.test(list) && /打印常量/.test(list),
  'C8 模板列表挂「打印常量」子页签')
ok(/sub === 'const'/.test(list), 'C9 子页签可切换')

// ── D 进模板 ─────────────────────────────────────────────────
ok(/def _resolve_token/.test(rt) && /prefix == "Z"/.test(rt),
  'D1 渲染器解析 $Z{} 取常量')
ok(/print_db\.constants_map\(\)/.test(rt), 'D2 渲染入口注入常量表')
ok(/constant_fields/.test(rt), 'D3 字段面板返回常量项（可拖到画布）')

console.log(`\n打印常量 v1017：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
