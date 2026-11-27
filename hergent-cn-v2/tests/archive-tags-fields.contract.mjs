/**
 * 契约组 — 商品标签 + 自定义字段（S4 / S5，2026-11-20）
 * ==========================================================================
 * 钉住四件会**静默失效**的事：
 *
 *  ① **一套标签字典服务客户 + 商品 + 供应商**。`tag_definitions` 有 `tag_type`，
 *     `/api/tags/{contact|product|supplier}` 三类都已通 ⇒ 不许再往
 *     `document_tags` / `dimension_tags` 写第二套（那两张表至今 0 行就是证据）。
 *  ② **商品标签真的能写进去**：`tags` 必须在前端 `EDIT_FIELDS`（否则勾了保存静默回旧值）
 *     且在后端 `product_update` 白名单（后端早就有，这条防回退）。
 *  ③ **列表筛选走服务端 `tag` 参数**：本页是服务端分页，前端过滤会让 total 对不上。
 *  ④ **自定义字段不碰系统字段**：`custom_fields` 里 `is_system=1` 的 5 行是
 *     「商品名称/条码/售价」的元数据，渲染时必须过滤，否则表单里出现两个同名输入框。
 *
 * 用法：node tests/archive-tags-fields.contract.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'

const HERE = path.dirname(url.fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const BE = process.env.HG_ERP_ROOT || path.resolve(ROOT, '../.workbuddy/remote-erp')
const read = p => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')
const stripComments = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/^[ \t]*\/\/.*$/gm, '')

const listPage = stripComments(read(path.join(ROOT, 'src/pages/ProductArchive.vue')))
const modal = stripComments(read(path.join(ROOT, 'src/components/product/ProductEditModal.vue')))
const panel = stripComments(read(path.join(ROOT, 'src/components/CustomFieldsPanel.vue')))
const fieldsPage = stripComments(read(path.join(ROOT, 'src/pages/CustomFields.vue')))
const cust = stripComments(read(path.join(ROOT, 'src/pages/CustomerArchive.vue')))
const sup = stripComments(read(path.join(ROOT, 'src/pages/SupplierArchive.vue')))
const archive = stripComments(read(path.join(ROOT, 'src/pages/Archive.vue')))
const pages = stripComments(read(path.join(ROOT, 'src/constants/pages.js')))
const router = stripComments(read(path.join(ROOT, 'src/router/index.js')))
const shell = stripComments(read(path.join(ROOT, 'src/components/Shell.vue')))

const beData = read(path.join(BE, 'routers/data.py'))
const beFields = read(path.join(BE, 'routers/fields.py'))
const beDicts = read(path.join(BE, 'routers/dicts.py'))
const beDb = read(path.join(BE, 'erp_db.py'))
const beServer = read(path.join(BE, 'server.py'))

let pass = 0, fail = 0
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + label) } else {
    fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : ''))
  }
}

console.log('\n[A] 商品标签：写进去、筛出来')
ok(/'tags'/.test(modal.split('EDIT_FIELDS = [')[1]?.split(']')[0] || ''), 'A1 tags 在 EDIT_FIELDS（进 diff 与 PUT body）')
ok(/toggleTag/.test(modal) && /tag-chip/.test(modal), 'A2 弹窗有标签勾选组（chip 切换）')
ok(/def list_products\(.*tag: str/.test(beData), 'A3 列表接口支持 tag 参数（服务端筛）')
ok(/if tag:/.test(beData) && /replace\(" ", ""\)/.test(beData), 'A4 标签匹配去空格 + 两端补逗号（不误命中近似名）')
ok(/api\('\/api\/tags\/product'\)/.test(modal) && /api\('\/api\/tags\/product'\)/.test(listPage),
   'A5 商品标签候选来自 /api/tags/product（同一份字典）')
ok(/tagFilter/.test(listPage) && /'tag=' \+ encodeURIComponent/.test(listPage), 'A6 筛选走 URL 参数（服务端分页不漏行）')
ok(/tagList\(p\)/.test(listPage), 'A7 列表有标签列（可视）')

console.log('\n[B] 一套标签字典（不许造第二套打标）')
ok(/tag_definitions/.test(beDicts) && /tag_type/.test(beDicts), 'B1 字典统一落 tag_definitions.tag_type')
ok(/\("contact", "客户"\), \("product", "商品"\)/.test(beDicts), 'B2 三类适用对象在字典里可选（客户/商品/供应商）')
ok(!/INSERT INTO document_tags|INSERT INTO dimension_tags/.test(beDicts + beFields),
   'B3 不写 document_tags / dimension_tags（那两张表至今 0 行）')

console.log('\n[C] 自定义字段：定义页 + 三类档案接入')
ok(/key: 'fields',\s*path: '\/archive\/fields'/.test(archive), 'C1 Archive.vue 登记 fields 页签')
ok(/'\/archive\/fields':\s*\{ title: '自定义字段'/.test(pages), 'C2 pages.js 登记（module:data）')
ok(/\{\s*path: 'fields', component: Archive/.test(router), 'C3 router 登记子路由')
ok(/path: '\/archive\/fields',\s*name: '自定义字段'/.test(shell), 'C4 侧栏 NAV 有「自定义字段」')
ok(/module="customers"/.test(cust), 'C5 客户档案接入')
ok(/module="products"/.test(modal), 'C6 商品档案接入')
ok(/module="suppliers"/.test(sup), 'C7 供应商档案接入')
ok(/\/api\/custom-field-values/.test(panel), 'C8 面板读写值表')
ok(/v-if="pid\(\)/.test(panel) || /v-if="pid\(\) && /.test(panel), 'C9 只在编辑态（有 id）才渲染')

console.log('\n[D] 自定义字段：不碰系统字段、删定义即删值')
ok(/COALESCE\(is_system,0\)=0/.test(beFields), 'D1 /fields/meta 过滤系统字段（否则表单出现两个「商品名称」）')
ok(/is_system/.test(beFields) && /不能删除/.test(beFields), 'D2 系统字段禁删')
ok(/DELETE FROM custom_field_values WHERE field_id=\?/.test(beFields), 'D3 删定义时一并清值（不留孤儿值）')
ok(/UNIQUE\(module, entity_id, field_id\)/.test(beDb), 'D4 值表按 (module, entity_id, field_id) 唯一')
ok(/ON CONFLICT\(module,entity_id,field_id\)/.test(beFields), 'D5 值是 upsert（改一次存一次，不叠重复行）')
ok(/_is_admin\(u\)/.test(beFields), 'D6 定义的增改删限老板/管理员')

console.log('\n[D2] 视觉对齐（v990 P4：自定义字段表补序号列）')
ok(/<th class="seq-th">序号<\/th>/.test(fieldsPage), 'D2-1 自定义字段表有序号列')
ok(/v-for="\(f, i\) in rows"/.test(fieldsPage), 'D2-2 行循环带索引 i（序号数据源）')

console.log('\n[E] 路由登记与模板 DDL')
ok(/"\/api\/custom-field-values": "data"/.test(beServer), 'E1 值接口登记模块')
ok(/"\/api\/fields": "data"/.test(beServer), 'E2 字段元数据接口登记模块')
ok(/"\/api\/custom-fields": "data"/.test(beServer), 'E3 既有定义接口仍未丢登记')
ok(/v983_custom_field_values/.test(beDb), 'E4 值表有迁移（v983，主库建 + 启动同步到租户库）')

console.log(fail ? `\n  ❌ ${fail} / ${pass + fail} 项未通过` : `\n  ✅ 全部 ${pass} 项通过`)
process.exit(fail ? 1 : 0)
