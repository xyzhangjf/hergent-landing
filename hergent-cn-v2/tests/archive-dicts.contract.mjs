/**
 * 契约组 — 单据选项维护（S2，2026-11-20 · 对标舟谱「档案管理 › 字典类 8 项」）
 * ==========================================================================
 * 钉住四件会**静默失效**的事（都不报错，只会"看起来做了"）：
 *
 *  ① **一个页服务 8 类**，前端不许写第二份字典清单。字段/选项/类型全部来自
 *     `GET /api/dicts` 的元数据 ⇒ 加一类只需改后端 `DICTS`。
 *  ② **删除前必须查引用**。后端 `DELETE` 要有引用体检，且引用 > 0 时返回 400
 *     并带笔数；页面要把这句话显示出来，不许吞成"删除失败"。
 *  ③ **停用 ≠ 删除**：有 `is_active` 的一律软删（可恢复），历史单据仍能显示原名。
 *  ④ **路由必须登记 `_PATH_MODULE_MAP`**，否则连 boss 都 403 MODULE_NOT_CONFIGURED
 *     （同一颗雷本项目踩过 5 次）。且 `/api/opening/` 用了带斜杠的前缀，避免把
 *     `/api/opening-balances` 抢成 `data`。
 *
 * 用法：node tests/archive-dicts.contract.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'

const HERE = path.dirname(url.fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const BE = process.env.HG_ERP_ROOT || path.resolve(ROOT, '../.workbuddy/remote-erp')
const read = p => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')
const stripComments = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/^[ \t]*\/\/.*$/gm, '')

const page = read(path.join(ROOT, 'src/pages/DictArchive.vue'))
const pageSrc = stripComments(page)
const archive = stripComments(read(path.join(ROOT, 'src/pages/Archive.vue')))
const pages = stripComments(read(path.join(ROOT, 'src/constants/pages.js')))
const router = stripComments(read(path.join(ROOT, 'src/router/index.js')))
const shell = stripComments(read(path.join(ROOT, 'src/components/Shell.vue')))

const beDicts = read(path.join(BE, 'routers/dicts.py'))
const beServer = read(path.join(BE, 'server.py'))

let pass = 0, fail = 0
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + label) } else {
    fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : ''))
  }
}

console.log('\n[A] 入口登记四处一致（缺一处 = 假入口或假封锁）')
ok(/key: 'dicts',\s*path: '\/archive\/dicts'/.test(archive), 'A1 Archive.vue TABS 登记 dicts')
ok(/if \(p\.endsWith\('\/dicts'\)\) return 'dicts'/.test(archive), 'A2 tabFromPath 登记 dicts（刷新不落回员工档案）')
ok(/<DictArchive v-if="activeTab === 'dicts'" \/>/.test(archive), 'A3 模板渲染 DictArchive')
ok(/'\/archive\/dicts':\s*\{ title: '单据选项', module: 'data'/.test(pages), 'A4 pages.js 登记 /archive/dicts（module:data，标题为业务名）')
ok(/\{\s*path: 'dicts', component: Archive/.test(router), 'A5 router 登记 dicts 子路由')
/* S6（v984）：侧栏不再是一个笼统入口，而是摊成 8 个业务项 —— 账户管理 / 费用类别 /
   收入类别 / 调账类型 / 结算期限 / 会计科目 / 业务类型 / 标签维护。
   它们同 path、靠 `q.type` 区分（`entryMatches` 逐键比 ⇒ 各亮各的，不会一开全亮）。 */
/* T1（2026-11-22）：第 10 类「销售类目」也挂在同 path 上（`?type=product_categories`），
   故入口数 8 → 9。**不是新增页面** —— 一个页服务 10 类这条结构没变。 */
const dictNav = shell.match(/path: '\/archive\/dicts',\s*q: \{ type: '[a-z_]+' \}/g) || []
ok(dictNav.length === 9, 'A6 侧栏把 9 类摊成业务入口（每项带 q.type）', dictNav.length)
ok(['accounts', 'expense_categories', 'income_categories', 'adjustment_types',
    'payment_terms', 'chart_of_accounts', 'business_types', 'tags', 'product_categories']
     .every(k => shell.includes(`type: '${k}'`)), 'A7 9 个入口齐全，一类不少（不自行简化）')
ok(!/基础字典/.test(pages + shell + archive + pageSrc), 'A8 「基础字典」已从全部文案里清零（换成经销商看得懂的业务名）')

console.log('\n[B] 一个页服务 8 类（前端不写第二份字典清单）')
ok(/api\('\/api\/dicts'\)/.test(pageSrc), 'B1 类型清单来自 GET /api/dicts（元数据驱动）')
ok(/cur\.value\.fields|cur\.fields/.test(pageSrc), 'B2 表格列按后端返回的 fields 渲染')
ok(!/费.*类别.*:\s*\[\s*'/.test(pageSrc), 'B3 前端不内联字典类型数组（不在页里写死 8 类）')
/* v985：页内左侧类型栏已删 —— 类型切换只走侧栏那 8 个业务入口（档案管理弹层里已有分组）。
   同一件事留两个入口，就会"两处各亮一半"。 */
ok(!/da-rail/.test(pageSrc) && !/v-for="t in types"/.test(pageSrc),
   'B4 页内不再有第二套类型栏（类型从侧栏 8 个业务入口切）')
ok(/route\.query\.type/.test(pageSrc), 'B5 当前类型由 URL `?type=` 决定（与侧栏入口的 q.type 同源）')
ok(/watch\(\(\) => route\.query\.type/.test(pageSrc), 'B6 切换入口时 watch 重新加载（同 path 不重建，不 watch 会停在原地）')

console.log('\n[C] 删除有引用、停用可恢复')
ok(/\/api\/dicts\//.test(pageSrc) && /method: 'DELETE'/.test(pageSrc), 'C1 页面走 DELETE /api/dicts/{type}/{id}')
ok(/停用/.test(page) && /恢复/.test(page), 'C2 页面提供「停用 / 恢复」（停用 ≠ 删除）')
ok(/还有 .* 引用，不能删除/.test(beDicts) || /不能删除/.test(beDicts), 'C3 后端对被引用项拒绝删除并说明原因')
ok(/soft/.test(beDicts), 'C4 有 is_active 的一律软删（可恢复）')
ok(/_tag_ref_count/.test(beDicts), 'C5 标签引用按文本列 LIKE 统计（contacts.tags / products.tags）')
ok(/改名/.test(beDicts) && /contacts/.test(beDicts) && /products/.test(beDicts),
   'C6 标签改名同步已打标的客户与商品（否则旧名成野值）')

console.log('\n[C2] 视觉对齐（v990 P4：与 L 族列表四段式统一序号列）')
ok(/<th class="seq-th">序号<\/th>/.test(pageSrc), 'C2-1 字典表有序号列（对齐 L 族客户/商品档案）')
ok(/<td class="seq-cell"><span class="seq-num">\{\{ i \+ 1 \}\}<\/span><\/td>/.test(pageSrc),
   'C2-2 序号用 seq-cell/seq-num 令牌（全局列宽与等宽数字，非手写样式）')
ok(/v-for="\(r, i\) in rows"/.test(pageSrc), 'C2-3 行循环带索引 i（序号数据源）')

console.log('\n[D] 后端结构约束')
ok(/APIRouter\(prefix="\/api"/.test(beDicts), 'D1 路由前缀 /api（与既有 router 一致）')
ok(/from db\.connection import get_db/.test(beDicts), 'D2 走统一连接（租户库自动切换）')
/* 🔴 D3 必须**先剥 Python 的 `#` 行注释**再断言。
   否则源码注释里那句「`get_db()` 的 finally 是 rollback…`CREATE TABLE` 在 sqlite3 下会隐式提交」
   会让这条判据变成假红 —— 注释里本来就该能讨论 CREATE TABLE，那不是"在读写函数里建表"。
   （只剥 `#` 行注释，**不剥三引号字符串**：建表语句就在三引号里，剥了会变成永远为真的假绿。） */
const beDictsNoHash = beDicts.replace(/^\s*#.*$/gm, '')
ok(!/get_db_{0,1}\(\)[\s\S]{0,200}CREATE TABLE/.test(beDictsNoHash),
   'D3 不在字典读写里建表（10 张表早已存在）')
ok(/accounts/.test(beDicts) && /expense_categories/.test(beDicts) && /income_categories/.test(beDicts)
   && /adjustment_types/.test(beDicts) && /payment_terms/.test(beDicts) && /business_types/.test(beDicts)
   && /chart_of_accounts/.test(beDicts) && /tag_definitions/.test(beDicts),
   'D4 8 类字典全部落在既有表上')
ok(/_check_perm\(u, "data", "read"\)/.test(beDicts), 'D5 读接口要 data/read（与页面 module 同轴）')
ok(/admin_only/.test(beDicts), 'D6 敏感字段（账户期初余额）标 admin_only，非老板不可改')

console.log('\n[E] 路由登记（不登记 = 连 boss 都 403）')
ok(/"\/api\/dicts": "data"/.test(beServer), 'E1 _PATH_MODULE_MAP 登记 /api/dicts → data')
ok(/include_router\(dicts_router\)/.test(beServer), 'E2 server.py 注册 dicts_router')

console.log('\n[F] 文案纪律')
ok(!/pp\b|\) pp|%p/.test(page), 'F1 界面无英文缩写（pp / mo / avg 之类）')
/* 🔴 选项**值**必须与库里真实存的一致：账户类目存中文（现金/银行/微信），
   科目类别存中文（资产/负债/…），费用类型存英文（customer/supplier/internal）。
   这条判据就是防止"照英文习惯写 cash/bank"把既有 343 行科目全变成匹配不上的孤儿。 */
ok(/\("现金", "现金"\)/.test(beDicts) && /\("资产", "资产"\)/.test(beDicts) && /\("customer", "客户"\)/.test(beDicts),
   'F2 选项值与生产真实存值一致（中文账户/科目 + 英文费用类型）')

/* ==========================================================================
   G 组 — 销售类目（T1，2026-11-22）
   钉住的都是「查了真库才发现的坑」，不是通用规范：
     ① `products.category` 存的是**斜杠全路径**（生产 312 个商品实测），
        改名必须按路径段级联 —— 写成 `WHERE category=旧名` 会 0 行命中，
        接口还照样 200（这是本项目第 4 次踩「静默不生效」）。
     ② 表结构必须与生产 5 列对齐（`PRAGMA table_info` 实测），
        `IF NOT EXISTS` 对老库跳过 ⇒ 少一列只有新租户炸。
     ③ 树形写操作要防环 + 同级重名，否则一支会从树上掉下来、下拉里出现两行同名。
     ④ 商品分类改下拉，但**绝不静默清空**历史野值。
   ========================================================================== */
console.log('\n[G] 销售类目（路径式分类树）')
const editModal = stripComments(read(path.join(ROOT, 'src/components/product/ProductEditModal.vue')))
const tabTitles = read(path.join(ROOT, 'src/constants/tabTitles.js'))
ok(/\"product_categories\": \{/.test(beDicts) && /path_mode/.test(beDicts),
   'G1 后端登记 product_categories 且走路径模式（不是普通字典）')
ok(/_cascade_cat_path/.test(beDicts) && /LIKE \?/.test(beDicts) && /substr\(category/.test(beDicts),
   'G2 改名按路径前缀级联（= old OR LIKE old/%，substr 保留尾部）—— 不是等值 UPDATE')
ok(/CREATE TABLE IF NOT EXISTS product_categories/.test(beDicts)
   && /name TEXT DEFAULT ''/.test(beDicts) && /parent_id INTEGER DEFAULT 0/.test(beDicts)
   && /sort_order INTEGER DEFAULT 0/.test(beDicts) && /is_active INTEGER DEFAULT 1/.test(beDicts),
   'G3 懒建表语句与生产 5 列逐列对齐（少一列只有新租户炸）')
ok(/_is_descendant/.test(beDicts) && /不能选它自己的下级/.test(beDicts),
   'G4 换上级防环（选自己的下级会让这一支脱离整棵树）')
ok(/_inject_parent_options/.test(beDicts) && /（不选 = 一级大类）/.test(beDicts),
   'G5 「上一级」下发为下拉选项（值=id、标签=全路径），老板不用填数字')
ok(/hide_in_table/.test(beDicts) && /hide_in_table/.test(pageSrc),
   'G6 hide_in_table 只藏表格列、不藏表单（层级已由缩进表达）')
ok(/da-tree/.test(pageSrc) && /_level/.test(pageSrc),
   'G7 表格按层级缩进显示（否则看不出谁是谁的下级）')
ok(/api\('\/api\/dicts\/product_categories/.test(editModal) && /<select v-if=\"catReady\"/.test(editModal),
   'G8 商品档案「分类」改成下拉（取值来自销售类目树）')
ok(/catLegacy/.test(editModal) && /不在分类表里/.test(editModal) && /v-else v-model=\"editForm\.category\"/.test(editModal),
   'G9 野值不当场清空 + 类目表拉不到时退回手填（不给老板断路）')
ok(/product_categories: '销售类目'/.test(tabTitles),
   'G10 标签栏登记销售类目（不登记会并排 9 条同名的「单据选项」）')
ok(/_path_ref_count/.test(beDicts) && /category LIKE \?/.test(beDicts),
   'G11 引用体检按路径前缀数（含子孙节点上的商品）')

console.log(fail ? `\n  ❌ ${fail} / ${pass + fail} 项未通过` : `\n  ✅ 全部 ${pass} 项通过`)
process.exit(fail ? 1 : 0)
