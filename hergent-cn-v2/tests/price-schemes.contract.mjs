/**
 * 契约组 — 价格方案（T2，2026-11-22 · 对标舟谱「价格方案：命名价盘 + 整套套客户」）
 * ==========================================================================
 * 这一组钉的不是"功能有没有"，而是**六件会静默出错的事**（都不报错、只会"看起来做了"）：
 *
 *  ① **方案不是第二套取价真相**：套用必须写进 `customer_prices`，开单取价链只认那张表。
 *     若哪天有人让 `match_price` 去读方案表，就会出现「方案价 / 专属价 谁说了算」的二义性。
 *  ② **套用只能部分更新三档**：`INSERT OR REPLACE` 在唯一键冲突时是 DELETE+INSERT，
 *     没写进列清单的档一律回 DEFAULT ⇒ 把老板手工抹的零静默清零（本项目 v228 真实踩过）。
 *  ③ **预览与执行必须同一份计算**：预览说"覆盖 12 行"实际写 30 行，是这个项目
 *     最常见的信任崩塌方式（新视图与列表必须同一批数据，v981 踩过）。
 *  ④ **三档留空 = 按换算比自动算**：否则套用后会出现"填了小档、中档还是客户旧价"的半残状态。
 *  ⑤ **建表必须在租户库**：`_safe_migrate` 走 `get_db()`、启动时无租户上下文 ⇒ 只改主库，
 *     老库因当年手工建过表看不出来、**只有新租户炸**（v986 实测：主库 4 条 ok、tenant_1 零条）。
 *  ⑥ **开单取价端点曾经不存在**：前端从 v683 起调 `GET /api/psi/product-pricing`，
 *     生产 404（实测），四个建单页一直静默落 `catch` 兜底。补端点后必须钉住它在。
 *
 * 用法：node tests/price-schemes.contract.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'

const HERE = path.dirname(url.fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const BE = process.env.HG_ERP_ROOT || path.resolve(ROOT, '../.workbuddy/remote-erp')
const read = p => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')
const stripComments = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/^[ \t]*\/\/.*$/gm, '')

const beMod = read(path.join(BE, 'db/queries/price_schemes.py'))
const bePricing = read(path.join(BE, 'db/queries/product_pricing.py'))
const beCrm = read(path.join(BE, 'routers/crm.py'))
const beServer = read(path.join(BE, 'server.py'))

const page = stripComments(read(path.join(ROOT, 'src/pages/PriceSchemes.vue')))
const router = stripComments(read(path.join(ROOT, 'src/router/index.js')))
const shell = stripComments(read(path.join(ROOT, 'src/components/Shell.vue')))
const pages = stripComments(read(path.join(ROOT, 'src/constants/pages.js')))
const unitPricing = stripComments(read(path.join(ROOT, 'src/pages/inventory/new/unitPricing.js')))
const saleDoc = stripComments(read(path.join(ROOT, 'src/pages/inventory/new/SaleDocForm.vue')))
const psiApi = stripComments(read(path.join(ROOT, 'src/api/psi.js')))

let pass = 0, fail = 0
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + label) } else {
    fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : ''))
  }
}

console.log('\n[A] 后端：方案模块')

ok(beMod.length > 2000, 'A1 存在独立模块 db/queries/price_schemes.py（不塞进 crm.py / erp_db.py）')
ok(/CREATE TABLE IF NOT EXISTS price_scheme_items/.test(beMod)
  && /UNIQUE\(scheme_id, product_id\)/.test(beMod),
   'A2 方案明细表带 (scheme_id, product_id) 唯一键 —— 同一商品不能在同一方案里出现两次')
ok(/CREATE TABLE IF NOT EXISTS price_scheme_customers/.test(beMod)
  && /UNIQUE\(scheme_id, customer_id\)/.test(beMod),
   'A3 套用关系表带唯一键 —— 同一客户套两次是覆盖，不是插两行')
ok(/def ensure_tables\(conn\)/.test(beMod) && /for sql in _DDL:\s*\n\s*conn\.execute\(sql\)/.test(beMod),
   'A4 建表走 ensure_tables(conn)（对**当前连接所在库**执行，不依赖启动迁移）')
/* ⑥ 的反面：模块里不许出现"启动时迁移"那种只能在主库生效的写法。
   🔴 断言必须锚到**调用语法**（行首 + 括号），不能只找名字 ——
      本模块的 docstring 里正好在解释"为什么不能用 `_safe_migrate`"，
      裸查名字会把那段说明判成违规（本项目反复踩的"否定断言被注释打败"）。 */
ok(!/^\s*_safe_migrate\s*\(/m.test(beMod),
   'A5 模块里不调用 _safe_migrate（它只落主库 ⇒ 新租户会 no such table）')

console.log('\n[B] 套用：写进客户专属价，且只覆盖填了的档')

ok(/ON CONFLICT\(customer_id,product_id\) DO UPDATE SET/.test(beMod),
   'B1 写客户价用 ON CONFLICT DO UPDATE（不是 INSERT OR REPLACE —— 后者会把没写的档清零）')
ok(!/INSERT\s+OR\s+REPLACE\s+INTO\s+customer_prices/i.test(beMod),
   'B2 模块里没有 INSERT OR REPLACE customer_prices')
ok(/cols\s*=\s*\["customer_id",\s*"product_id",\s*"price",\s*"small_unit_price"\]/.test(beMod)
  && /if has_m:\s*\n\s*cols\.append\("medium_unit_price"\)/.test(beMod)
  && /if has_l:\s*\n\s*cols\.append\("large_unit_price"\)/.test(beMod),
   'B3 中/大档**只在有价且商品真有该档时**才进列清单（留空 = 不动客户那一档）')
ok(/_plan_rows\(db, sid, customer_ids\)/.test(beMod)
  && (beMod.match(/_plan_rows\(db, sid, customer_ids\)/g) || []).length >= 2,
   'B4 预览与执行共用 _plan_rows（两份计算 = 预览和实际写入必然对不上）')
ok(/round\(v\["price"\] \* mr, 2\)/.test(beMod) && /round\(v\["price"\] \* lr, 2\)/.test(beMod),
   'B5 三档留空时按换算比自动补（口径与 sales.py::_cp_auto_unit 一致：round(小单位价×ratio,2)）')
ok(/items\.pop\(pid, None\)|clean\.pop\(pid, None\)/.test(beMod),
   'B6 小档为 0 的明细不落库（没有价的行套用时只会被跳过，留着反而让人以为套上了）')
ok(/audit_log\(/.test(beMod) && /价格方案套用/.test(beMod),
   'B7 套用写审计留痕（谁在什么时候把哪个方案套给了几个客户）')
ok(/def unbind_price_scheme_customer/.test(beMod) && /不动客户价/.test(beMod),
   'B8 解除登记不动客户价（价已是事实，回退要单独做）')
/* 实测踩到的坑（2026-11-22）：客户 2852 的 55 行专属价中/大档全是 0，
   原样抄进方案 ⇒ 明细是「小 5.00 / 中 0 / 大 0」，套用后开单选「箱」取不到价，
   界面上却完全看不出错。抄底稿与手填必须同一条自动补全口径。 */
ok(/def seed_price_scheme_from_customer[\s\S]{0,1600}?if med <= 0 and mr > 1:\s*\n\s*med = round\(price \* mr, 2\)/.test(beMod),
   'B9 抄底稿时中/大档为 0 也按换算比补（否则套出"半残价盘"，界面看不出错）')

console.log('\n[C] 开单取价：客户专属价第 0 档')

ok(/_CUSTOMER_PRICE_KINDS = \("sale", "sale_return"\)/.test(bePricing),
   'C1 只对销售单/销售退货读专属价（采购对方是供应商；赠送单故意不放，否则凭空生出金额）')
/* 判"谁优先"不能靠抓一段字符串 —— 中间插一行注释就会假红（本轮已踩）。
   改成**比位置**：resolve_pricing 函数体内，"customer" 赋值点必须早于 _hit_last 调用点。 */
const rpBody = bePricing.slice(bePricing.indexOf('def resolve_pricing'),
                               bePricing.indexOf('def price_of_unit'))
const iCust = rpBody.indexOf('"customer"')
const iLast = rpBody.indexOf('_hit_last(db, pid')
ok(iCust > 0 && iLast > 0 && iCust < iLast,
   'C2 专属价在 _hit_last 之前命中（老板拍板：专属价优先于上次成交价）', { iCust, iLast })
ok(/_GLOBAL_LAST_ENABLED = False/.test(bePricing),
   'C3 全局"上次成交价"两档默认关闭（会把别家特价带进这一单，属定价口径变更，须单独拍板）')
ok(/if not _GLOBAL_LAST_ENABLED:\s*\n\s*return 0\.0, ""/.test(bePricing)
  && /if not _GLOBAL_LAST_ENABLED:\s*\n\s*return 0\.0\s*\n/.test(bePricing),
   'C4 开关真的接在两档查询入口上（不是写个常量摆着）')
/* 真机实测（2026-11-22）：客户小档专属 8.7 元/杯、大档空 ⇒ 大档落档案价 95.04 元/件，
   而 16 杯 × 8.7 = 139.2 —— 买一件比买 16 杯便宜 44 元。档位混用两套来源就会这样，
   且界面上看不出来（每条价单看都"合理"）。 */
ok(/if cpv <= 0 and o\["key"\] != "small"/.test(bePricing)
  && /cpv = _round4\(_small \* ratio\)/.test(bePricing),
   'C5 专属价只填小档时中/大档按换算比推算（否则买一件比买 N 个小单位还便宜）')

console.log('\n[D] 端点：曾经缺失的那个必须真的在')

ok(/@router\.get\("\/psi\/product-pricing"\)/.test(beCrm),
   'D1 补上了 GET /api/psi/product-pricing（前端 v683 起就在调，生产长期 404）')
ok(/"\/api\/price-schemes": "sales"/.test(beServer),
   'D2 /api/price-schemes 已登记 _PATH_MODULE_MAP（否则连 boss 都 403）')
ok(/"\/api\/psi": "inventory"/.test(beServer),
   'D3 /api/psi 前缀归 inventory（新端点靠前缀继承权限，与文件放在哪个 router 无关）')
ok(/psiApi\.productPricing\(id, pricingKind\.value, \{ customer_id/.test(saleDoc),
   'D4 开单页把 customer_id 传进了取价接口（不传就永远拿不到专属价）')
ok(/customer: '这个客户的专属价'/.test(unitPricing),
   'D5 price_source 为 customer 时有中文文案（界面要能说清"这个价从哪来"）')

console.log('\n[E] 前端：四处分发登记齐全（缺一处就是假入口 / 假封锁）')

ok(/path:\s*'price-schemes',\s*component:\s*PriceSchemes/.test(router),
   'E1 路由登记 /archive/price-schemes（不登记刷新会落回员工档案页签）')
ok(/path:\s*'\/archive\/price-schemes',\s*name:\s*'价格方案'/.test(shell),
   'E2 侧栏入口（缺它 = 深链能进、找不到入口）')
ok(/'\/archive\/price-schemes':\s*\{[^}]*module:\s*'sales'/.test(pages),
   'E3 可见性精确登记 + module: sales（不登记会继承 /archive 的 BIZ_ROLES ⇒ 业务员进去全 403）')
ok(/api\('\/api\/price-schemes\/' \+ curId\.value \+ '\/preview'/.test(page)
  && /api\('\/api\/price-schemes\/' \+ curId\.value \+ '\/apply'/.test(page),
   'E4 页面上「预览影响」与「套用」是两个独立动作（不许点一下就写库）')
ok(/canDo\('sales', 'update'\)/.test(page),
   'E5 按钮门禁用 sales（与接口归口一致；用 data 会变成"看得见、点了 403"）')
ok(/从客户 \/ 档案价抄一份/.test(page) || /抄一份/.test(page),
   'E6 提供「抄一份」底稿入口（生产 65 个商品有价，从空表手填没人会用第二次）')

console.log(fail ? `\n  ❌ ${fail} / ${pass + fail} 项未通过` : `\n  ✅ 全部 ${pass} 项通过`)
process.exit(fail ? 1 : 0)
