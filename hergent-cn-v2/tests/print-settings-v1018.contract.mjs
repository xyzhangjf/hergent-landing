/* 打印设置完整性契约（P1，v1018）
   ────────────────────────────────────────────────────────────────────────
   钉住 P1 三件事，防止「界面上有、存不下去」或「存下去了、取不出来」：

   A. 纸张设置拆「单据打印 / 报表打印」两套（舟谱是两个 tab，各存一份值）。
      🔴 历史扁平值必须能读（v1017 只存一套）—— 否则上线当天老板的旧设置全部丢失。
      🔴 v1 凭印象写的 repeat_footer / border_style / page_x / page_y 必须清掉
         （舟谱真实只有「每页打印表头」一项，多出来的开关是幻觉）。
   B. 手机端「分享模板」映射：三类单据 → 模板 id。
      🔴 必须服务端校验「模板存在且类型匹配」，否则能存进一个根本打不出来的组合。
   C. is_default 修复脚本：默认只预演，必须显式 --apply 才写库（生产运行中写库会全站 401）。

   🔴 静态判据剥注释；必须注册进 tests/run-all.mjs。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FE = ROOT
const BE = path.resolve(ROOT, '../../hergent-erp')
const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')
const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/^\s*\/\/.*$/gm, '')

let pass = 0, fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) } else { fail++; console.log('  ❌ ' + msg) }
}

console.log('\n── 打印设置完整性 v1018 ───────────────────────────────')
const pdb = strip(read(path.join(BE, 'server/print_db.py')))
const pvue = strip(read(path.join(FE, 'src/pages/Print.vue')))
const tlist = strip(read(path.join(FE, 'src/components/PrintTemplateList.vue')))
const fixer = read(path.join(BE, 'scripts/fix-print-default-v1017.py'))

// ── A 纸张两套 ───────────────────────────────────────────────
console.log('\n[A] 纸张设置两套')
ok(/PAPER_TABS\s*=\s*\("doc",\s*"report"\)/.test(pdb), 'A1 后端两套键 = doc / report')
const paperDoc = (pdb.match(/DEFAULT_PAPER_DOC\s*=\s*\{([\s\S]*?)\n\}/) || [, ''])[1]
ok(/default_paper/.test(paperDoc) && /print_type/.test(paperDoc)
  && /margin_top/.test(paperDoc) && /repeat_header/.test(paperDoc),
  'A2 单据那套含纸张/类型/边距/表头')
ok(!/repeat_footer/.test(paperDoc), 'A3 删掉臆造的「每页打印表尾」（舟谱没有）')
ok(!/border_style/.test(paperDoc) && !/page_x/.test(paperDoc) && !/page_y/.test(paperDoc),
  'A4 删掉臆造的边框样式 / 页面偏移分坐标')
ok(/def _norm_paper/.test(pdb) && /out\["doc"\]\.update\(\{k: stored\[k\]/.test(pdb),
  'A5 历史扁平值归到 doc 段（v1017 的旧设置不丢）')
ok(/def _merge_section/.test(pdb) && /if section == "paper":\s*\n\s*return _norm_paper/.test(pdb),
  'A6 读路径对 paper 走归一化')
ok(/if section == "paper":\s*\n\s*#[\s\S]{0,120}?merged = _norm_paper\(payload\)/.test(pdb),
  'A7 写路径对 paper 走归一化（两段各自留字段）')

ok(/const PAPER_TABS\s*=\s*\[/.test(pvue) && /'doc'/.test(pvue) && /'report'/.test(pvue),
  'A8 前端两套 tab 常量与后端同键')
ok(/const paperTab\s*=\s*ref\('doc'\)/.test(pvue), 'A9 默认停在「单据打印」')
ok(/draft\.paper\[paperTab\]\.margin_top/.test(pvue), 'A10 表单绑到当前 tab 那一套（不是扁平键）')
ok(/单据打印/.test(pvue) && /报表打印/.test(pvue), 'A11 两个 tab 文案')
ok(/paper:\s*\{\s*doc:\s*paperSeg\(\),\s*report:\s*paperSeg\(\)\s*\}/.test(pvue),
  'A12 前端默认值也是两套')
ok(/for \(const t of \['doc', 'report'\]\)/.test(pvue), 'A13 回填/保存逐段处理，不整对象覆盖')
ok(/paperConfig\.value = cfg && cfg\.doc \? cfg\.doc : cfg/.test(tlist),
  'A14 模板预览取「单据」那一套（报表的不串进来）')

// ── B 分享模板映射 ───────────────────────────────────────────
console.log('\n[B] 手机端分享模板')
ok(/SHARE_MAP_KEYS\s*=\s*\("sale_order",\s*"purchase_order",\s*"sale_return"\)/.test(pdb),
  'B1 只允许三类单据（我方无访销/车销/自提业态）')
ok(/def _check_template_map/.test(pdb), 'B2 服务端校验映射')
ok(/SELECT id, name, doc_type FROM print_templates WHERE id IN/.test(pdb),
  'B3 校验模板真实存在')
ok(/不是\{SHARE_MAP_LABEL\[k\]\}的模板/.test(pdb) || /不是.*的模板/.test(pdb),
  'B4 校验单据类型匹配（选错类型要报错，不能静默存）')
ok(/raise ValueError/.test(pdb.split('def _check_template_map')[1]?.slice(0, 1800) || ''),
  'B5 不合法一律抛错（不静默清空）')
ok(/merged\["doc_template_map"\] = _check_template_map/.test(pdb),
  'B6 保存 mobile 段时接上校验')

ok(/const SHARE_MAP\s*=\s*\[/.test(pvue), 'B7 前端三类下拉常量仍在（配置保留）')
// v1019：小程序端不读 doc_template_map，选了也不生效 ⇒ UI 收起，避免误导。
// 映射表 / 过滤 / 空值清理函数全部保留，等手机端接上直接恢复 UI 即可。
ok(/手机暂不支持/.test(pvue), 'B8 分享模板区如实标注手机暂不支持')
ok(/draft\.mobile\.doc_template_map/.test(pvue), 'B9 映射配置仍保留在草稿里')
ok(/function mapOptions/.test(pvue) && /function pruneShareMap/.test(pvue), 'B10 过滤与空值清理逻辑保留')
ok(!/v-model="draft\.mobile\.doc_template_map\[s\.key\]"/.test(pvue), 'B11 不再展示假生效的下拉')

// ── C is_default 修复脚本 ────────────────────────────────────
console.log('\n[C] 默认模板修复脚本')
ok(fixer.length > 0, 'C1 脚本存在')
ok(/add_argument\("--apply", action="store_true"/.test(fixer), 'C2 --apply 显式开关')
ok(/args\.apply and not args\.db/.test(fixer), 'C3 指定 --db 时不自动备份（副本预演）')
ok(/is_active/.test(fixer), 'C4 停用的模板不参与选举')
ok(/if any\(int\(r\[3\] or 0\) == 1 for r in live\)/.test(fixer),
  'C5 已有默认的类型一律不动')
ok(/ORDER BY created_at, id/.test(fixer), 'C6 取最早创建的那张（可预测）')

console.log(`\n打印设置完整性 v1018：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
