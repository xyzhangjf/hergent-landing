/* S1.2 / S1.3 契约：档案管理新增两个只读入口
   ---------------------------------------------------------------------------
   S1.2 单位档案：**本页只读**的聚合入口，数据来自 products 主档三档单位，**不新建单位表**。
     钉死「三处登记一致」（pages.js + router + Archive.vue + Shell NAV）与「本页只读不写」。

     v986（2026-11-22）业务变更：老板要求「单位档案要在弹窗里有入口」⇒ 单位**名字典**
     变成可维护（新增/改名/停用），但**本页仍是只读聚合视图**，维护走 `UnitDictModal`。
     ⇒ A11 的判据从「匹配旧标题字面量」改为「分工说明三要素同时在场」：
        本页只读 · 维护在「管理单位」· 换算仍在商品档案。
        放掉字面量不等于放掉意图 —— 少了任何一条，用户仍会以为「这页坏了」或
        「单位档案能改换算」（后者最危险：换算的第二份事实会让开单口径分叉）。
     ⇒ 同时补 A12~A14 三条新护栏，钉住这次新长出来的两个入口与「不碰换算」。 */
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'
const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..')
const read = rel => fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : ''
/* 只剥整行 // 注释（用 [ \t]* 不用 \s* —— \s 含换行会吞掉相邻代码行）。
   块注释不在这里剥：项目源码里有文档性 /* 片段，非贪婪跨行匹配会把正常代码吃掉。 */
const stripComments = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/^[ \t]*\/\/.*$/gm, '')

const unitSrc = stripComments(read('src/pages/UnitArchive.vue'))
const unitRaw = read('src/pages/UnitArchive.vue')
const archive = stripComments(read('src/pages/Archive.vue'))
const pages = stripComments(read('src/constants/pages.js'))
const router = stripComments(read('src/router/index.js'))
const shell = stripComments(read('src/components/Shell.vue'))
const cust = stripComments(read('src/pages/CustomerArchive.vue'))
const credit = stripComments(read('src/components/customer/CreditOverview.vue'))
const unitModal = stripComments(read('src/components/dict/UnitDictModal.vue'))
/* v990 BUG 修复护栏：全屏编辑壳布局 + 回列表刷新 */
const editorShell = read('src/components/archive/ArchiveEditorShell.vue')
const whsrc = stripComments(read('src/pages/WarehouseArchive.vue'))
const supsrc = stripComments(read('src/pages/SupplierArchive.vue'))
const brsrc = stripComments(read('src/pages/BrandArchive.vue'))
const prodEdit = stripComments(read('src/components/product/ProductEditModal.vue'))
const beDicts = read('../.workbuddy/remote-erp/routers/dicts.py')
const beDb = read('../.workbuddy/remote-erp/erp_db.py')

let failed = 0, total = 0
const ok = (cond, name) => { total++; console.log(`  ${cond ? '✅' : '❌'} ${name}`); if (!cond) failed++ }

console.log('\n[S1.2] 单位档案（本页只读聚合 + 弹窗维护）')
ok(/key: 'units',\s*path: '\/archive\/units'/.test(archive), 'A1 Archive.vue TABS 登记 units')
ok(/if \(p\.endsWith\('\/units'\)\) return 'units'/.test(archive), 'A2 tabFromPath 登记 units（刷新不落回员工档案）')
ok(/<UnitArchive v-if="activeTab === 'units'" \/>/.test(archive), 'A3 模板渲染 UnitArchive')
ok(/import UnitArchive from '\.\/UnitArchive\.vue'/.test(archive), 'A4 导入 UnitArchive')
ok(/'\/archive\/units':\s*\{ title: '单位档案', module: 'data'/.test(pages), 'A5 pages.js 登记 /archive/units（module:data）')
ok(/\{\s*path: 'units', component: Archive/.test(router), 'A6 router 登记 units 子路由')
ok(/path: '\/archive\/units',\s*name: '单位档案'/.test(shell), 'A7 侧栏 NAV 加「单位档案」入口')
ok(/'\/api\/products\?include_inactive=1&limit=5000'/.test(unitSrc), 'A8 数据取自商品主档全量接口')
ok(/large_unit/.test(unitSrc) && /medium_unit/.test(unitSrc) && /ratio/.test(unitSrc), 'A9 摊开三档单位与换算比')
ok(!/method: 'POST'|method: 'PUT'|method: 'DELETE'/.test(unitSrc), 'A10 本页只读：无任何写请求（写走弹窗组件）')
/* A11：三要素同时在场才算「说清楚了」。v986 前这里钉的是旧标题字面量，业务已变更。 */
ok(/只读/.test(unitRaw) && /管理单位/.test(unitRaw) && /换算/.test(unitRaw)
   && /这一页和「管理单位」各管什么/.test(unitRaw),
   'A11 页面讲清分工：本页只读 · 维护在「管理单位」 · 换算仍在商品档案')
/* A12：老板 2026-11-22 的原始诉求 —— 弹窗里有入口。两个入口都钉住，少一个就退回"只能从侧栏进"。 */
ok(/<UnitDictModal :show="dictOpen"/.test(unitSrc) && /管理单位<\/button>/.test(unitRaw),
   'A12 单位一览页有「管理单位」→ 弹窗')
ok(/import UnitDictModal from '\.\.\/dict\/UnitDictModal\.vue'/.test(prodEdit)
   && /<UnitDictModal :show="unitDictOpen"/.test(prodEdit) && /单位档案<\/button>/.test(prodEdit),
   'A13 商品编辑弹窗「包装单位」页签有「单位档案」入口')
/* A14：最危险的一条 —— 单位档案**不许**变成第二份换算事实。
   `conversion_ratio / base_unit` 两列哪怕在表里，也不能出现在弹窗字段与前端提交体里。 */
ok(!/conversion_ratio|base_unit/.test(unitModal), 'A14 弹窗不读写换算列（换算权威只在商品主档）')
ok(/rename_block_refs/.test(beDicts) && /\("products", "unit", "name"\)/.test(beDicts)
   && /medium_unit/.test(beDicts) && /large_unit/.test(beDicts),
   'A15 后端单位字典：引用体检指向 products 三列 + 有引用禁止改名')
ok(/v986_unit_archive_active/.test(beDb) && /is_active INTEGER DEFAULT 1/.test(beDb),
   'A16 迁移补 unit_archive.is_active（缺它则新增的单位一保存就查不出）')

console.log('\n[S1.3] 信用管控查看入口')
ok(/import CreditOverview from '\.\.\/components\/customer\/CreditOverview\.vue'/.test(cust), 'B1 客户档案导入 CreditOverview')
ok(/<CreditOverview :show="creditOpen"/.test(cust), 'B2 挂载信用管控弹窗')
ok(/>信用管控<\/button>/.test(cust) && /creditOpen = true/.test(cust), 'B3 工具条有「信用管控」按钮')
ok(/'\/api\/contacts\?type=customer&include_inactive=1&limit=5000'/.test(credit), 'B4 数据取自 contacts 列表（含信用字段 + ar_balance）')
ok(/credit_limit/.test(credit) && /credit_days/.test(credit) && /settlement_method/.test(credit), 'B5 展示额度/账期/结算方式')
ok(/ar_balance/.test(credit), 'B6 展示应收余额')
ok(/应收余额/.test(credit) && !/已用授信/.test(credit), 'B7 不把应收余额冒充精确的"已用授信额度"（口径诚实）')
ok(!/method: 'POST'|method: 'PUT'/.test(credit), 'B8 查看入口无写请求（改额度仍走现有编辑 + v980 审批）')
ok(/超额拦截策略暂未启用/.test(credit), 'B9 明示策略未启用（不假装做了拦截功能）')
ok(/只看设了信用政策的客户/.test(credit), 'B10 有筛选（当前多为现结，能快速找出设了政策的）')

/* ── C 组：v990 全屏编辑页 BUG 修复护栏（2026-11-22，点「新建仓库」异常） ──
   ① 全屏壳必须脱离文档流铺满视口（position:fixed + inset:0），
      不能退回 height:100% 普通流 —— 那会把编辑表单挤到列表下方。
   ② 四个主档在从全屏编辑页回列表时必须刷新数据 —— save 里 router.push 后
      直接 return 跳过 load，且组件因路由派生 computed 复用不重建。
   ③ 离开守卫不能因壳未挂载而不能调用 next（导航卡死）。 */
ok(/\.aes-page\s*\{[^}]*position:\s*fixed/.test(editorShell), 'C1 全屏壳 .aes-page 用 position:fixed（脱离文档流）')
ok(/\.aes-page\s*\{[^}]*inset:\s*0/.test(editorShell), 'C2 全屏壳 .aes-page 用 inset:0 铺满视口')
ok(/\.aes-page\s*\{[^}]*z-index:\s*var\(--z-modal\)/.test(editorShell), 'C3 全屏壳 z-index 高于标签栏')
ok(!/\.aes-page\s*\{[^}]*height:\s*100%/.test(editorShell), 'C4 全屏壳不再用 height:100% 普通流（会嵌列表下方）')
for (const [k, s] of [['仓库', whsrc], ['供应商', supsrc], ['品牌', brsrc], ['客户', cust]]) {
  ok(/if\s*\(!isFullPage\.value\)[\s\S]{0,120}?\bload/.test(s), `${k}：回列表时刷新数据（!isFullPage 分支含 load）`)
}
ok(/typeof p\.then !== 'function'/.test(whsrc) && /typeof p\.then !== 'function'/.test(cust), 'C9 离开守卫有 next 兜底（壳未挂载不卡死导航）')

console.log(failed ? `\n  ❌ ${failed} / ${total} 项未通过` : `\n  ✅ 全部 ${total} 项通过`)
process.exit(failed ? 1 : 0)
