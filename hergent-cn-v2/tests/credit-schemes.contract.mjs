/**
 * 契约组 — 信用管控方案（v989，2026-11-22 · 把 v107 起就躺着、零界面零作用的三档模板接成能用的）
 * ==========================================================================
 * 这一组钉的不是「功能有没有」，而是**六件会静默出错的事**（都不报错、只会"看起来做了"）：
 *
 *  ① **方案不是第二套额度真相**：套用必须写进 `contacts.credit_limit / credit_days`，
 *     开单超额拦截（`erp_db.check_hierarchy_credit`）只认那两列。
 *     若哪天有人让 `check_hierarchy_credit` 去读方案表，就会变成「方案额度 / 客户额度
 *     谁说了算」的二义性 —— 而这直接决定**一单能不能下**，比价格更硬。
 *  ② **套用必须逐条走 `contact_update`**：一条 `UPDATE ... WHERE id IN` 之后
 *     「谁把这 40 家的额度从 0 改成 5000」查不到任何记录，且绕过 PII 加密/类型归一。
 *     本仓已有反例在 `erp_db.batch_contact_update`（裸 UPDATE），别再把新代码接过去。
 *  ③ **非老板套用必须入队审批，不得直写**：v980 的敏感字段闸（`contact_approval`）
 *     就是为了「业务员不能自己给客户加额度」。套用若直写，等于给这条闸开后门。
 *  ④ **模板里只有 2 个字段真的会落库**：`freeze_days` / `warning_days` 全仓零消费方
 *     （`contacts` 里都没这两列）。界面若展示它们，等于卖一个不存在的功能。
 *  ⑤ **「已欠」与「套用后立刻超限」必须进预览**：生产 181 家客户挂着期初应收共 131 万
 *     （2026-06-29 一次性导入、从未核销）。给它们设额度会立刻超限，
 *     不把这两点摆出来，老板只会认为新功能坏了（根因完全不在这次套用上）。
 *  ⑥ **`routers/finance.py` 那三个信用端点曾全部指向不存在的函数**（一调 ImportError → 500）。
 *     补好之后要钉住它们指向真实存在的实现，别再退回 `db.queries.finance.<不存在>`。
 *
 * 用法：node tests/credit-schemes.contract.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'

const HERE = path.dirname(url.fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const BE = process.env.HG_ERP_ROOT || path.resolve(ROOT, '../.workbuddy/remote-erp')
const read = p => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')
const stripComments = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '')

const beMod = read(path.join(BE, 'db/queries/credit_schemes.py'))
const beCrm = read(path.join(BE, 'routers/crm.py'))
const beFin = read(path.join(BE, 'routers/finance.py'))
const beApproval = read(path.join(BE, 'routers/contact_approval.py'))

const page = stripComments(read(path.join(ROOT, 'src/pages/CreditSchemes.vue')))
const router = stripComments(read(path.join(ROOT, 'src/router/index.js')))
const shell = stripComments(read(path.join(ROOT, 'src/components/Shell.vue')))
const pages = stripComments(read(path.join(ROOT, 'src/constants/pages.js')))
const runAll = read(path.join(ROOT, 'tests/run-all.mjs'))

let pass = 0, fail = 0
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + label) } else {
    fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : ''))
  }
}

console.log('\n[A] 后端：独立模块 + 租户侧建表')

ok(beMod.length > 3000, 'A1 存在独立模块 db/queries/credit_schemes.py（不塞进 crm.py / erp_db.py）')
ok(/def ensure_tables\(conn\)/.test(beMod) && /for sql in _DDL:/.test(beMod),
   'A2 建表走 ensure_tables(conn)（对**当前连接所在库**执行，不依赖启动迁移）')
/* ⑥ 的反面：不许出现"启动时迁移"那种只能在主库生效的写法。
   🔴 断言锚到**调用语法**（行首 + 括号），不能只找名字 —— 本模块 docstring 里正好在解释
      "为什么不能用 `_safe_migrate`"，裸查名字会把那段说明判成违规（本项目反复踩的假红）。 */
ok(!/^\s*_safe_migrate\s*\(/m.test(beMod),
   'A3 模块里不调用 _safe_migrate（它只落主库 ⇒ 新租户会 no such table）')
ok(/CREATE TABLE IF NOT EXISTS credit_control_schemes/.test(beMod)
  && /warning_days/.test(beMod) && /freeze_days/.test(beMod),
   'A4 既有表 DDL 按生产 7 列逐列抄（漏一列时 IF NOT EXISTS 对老库跳过 ⇒ 只有新库缺列）')
ok(/CREATE TABLE IF NOT EXISTS credit_scheme_customers/.test(beMod)
  && /UNIQUE\(scheme_id, customer_id\)/.test(beMod),
   'A5 套用关系表带唯一键 —— 同一客户套两次是覆盖，不是插两行')
ok(/if not conn\.execute\("SELECT 1 FROM credit_control_schemes LIMIT 1"\)\.fetchone\(\)/.test(beMod),
   'A6 seed 只在表**完全为空**时插入（按名字补会在老板改名后把旧名塞回来）')

console.log('\n[B] 套用：逐条走既有写通道 + 非老板入队审批')

ok(/from db\.queries\.contacts import contact_update/.test(beMod),
   'B1 套用走 `contact_update`（留痕 / 类型归一 / PII 只有那一处实现）')
ok(/def apply_scheme\(sid, customer_ids, user_name="", can_direct=False\)/.test(beMod),
   'B2 apply_scheme 显式收 can_direct —— 判定 place 在路由层（要看 user["role"]）')
ok(/from routers\.contact_approval import split_sensitive/.test(beMod),
   'B3 非老板路径走 v980 的 `split_sensitive`（不自己造第二套审批口径）')
/* 🔴 这条最容易回退：有人为了"简单"把 apply_scheme 改成一条 UPDATE。
   裸 UPDATE 的好处是快 100 倍，坏处是查不到谁改的 —— 而信用额度是钱的事。 */
ok(!/UPDATE\s+contacts\s+SET[^;]*WHERE\s+id\s+IN\s*\(/i.test(beMod),
   'B4 模块里**没有** `UPDATE contacts ... WHERE id IN`（裸批改 ⇒ 零留痕，纪律 ②）')
ok(!/^from routers\.contact_approval import/m.test(beMod)
  && /^\s+from routers\.contact_approval import split_sensitive/m.test(beMod),
   'B5 `split_sensitive` 在函数内按需 import（模块顶层 import 会让老板直写也被 core / ERP_SECRET 绑住）')
ok(/raise SchemeError\("请先勾选要套用的客户"\)/.test(beMod)
  && /一次最多套用 500 个客户/.test(beMod),
   'B6 有空选与上限校验（部分成功比直接拒绝更难查）')

console.log('\n[C] 数据口径：只落 2 个字段 + 已欠/超限必须进预览')

ok(/patch = \{"credit_limit": want_lim, "credit_days": want_days\}/.test(beMod),
   'C1 套用只写 credit_limit / credit_days 两个字段')
ok(!/freeze_days.*contact_update|contact_update.*freeze_days/.test(beMod),
   'C2 不把 freeze_days / warning_days 写进 contacts（列不存在，零消费方）')
ok(/over_after = want_lim > 0 and used > want_lim/.test(beMod),
   'C3 预览算「套用后立刻超限」（181 家期初应收会立刻触发，不标就是埋雷）')
ok(/_OPEN_AR = "type='ar' AND status IN \('unpaid','partial','overdue'\)"/.test(beMod),
   'C4 应收口径与 `check_hierarchy_credit` 逐字同源（写 status!=\'paid\' 会把作废红冲算成欠款）')
ok(/from erp_db import check_hierarchy_credit/.test(beMod),
   'C5 单客户校验**委托** erp_db（不在这里重算 AR，否则界面可用余额与拦截判定会分岔）')
ok(/def _plan_rows\(db, sid, customer_ids\)/.test(beMod)
  && /preview_apply/.test(beMod) && /apply_scheme/.test(beMod),
   'C6 预览与执行共用同一份计算（说改 12 家却写 30 家 = 信任崩塌）')
ok(/drifted/.test(beMod) && /abs\(cur_lim - sch\["credit_limit"\]\) >= 0\.005/.test(beMod),
   'C7 已套用清单给 drifted（当前值已与方案不一致：手工改过 / 方案改过没重套）')
ok(/def set_scheme_active/.test(beMod) && /include_inactive/.test(beMod),
   'C8 补上停用与 include_inactive（老 db.get_credit_schemes 只查 is_active=1 ⇒ 停用即永久消失）')

console.log('\n[D] 端点：齐全且指向真实实现')

const crEndpoints = [
  ['@router.get("/credit-schemes")', 'D1 列表'],
  ['@router.post("/credit-schemes")', 'D2 新建'],
  ['@router.get("/credit-schemes/{sid}")', 'D3 详情'],
  ['@router.put("/credit-schemes/{sid}")', 'D4 修改'],
  ['@router.post("/credit-schemes/{sid}/active")', 'D5 启停'],
  ['@router.get("/credit-schemes/{sid}/candidates")', 'D6 候选客户'],
  ['@router.get("/credit-schemes/{sid}/customers")', 'D7 已套用清单'],
  ['@router.post("/credit-schemes/{sid}/preview")', 'D8 影响预览'],
  ['@router.post("/credit-schemes/{sid}/apply")', 'D9 套用'],
]
for (const [sig, label] of crEndpoints) {
  ok(beCrm.includes(sig), label + ' `' + sig.replace('@router.', '') + '` 存在')
}

/* 🔴 ⑥ 的反面：finance.py 那三个端点曾 import 三个**全仓不存在**的函数 ⇒ 一调 500。
   断言必须锚「不许再 import db.queries.finance 的信用函数」，且必须指向 credit_schemes。 */
ok(!/from db\.queries\.finance import (get_credit_overview|batch_update_credit|check_credit_limit)/.test(beFin),
   'D10 finance.py 不再 import 三个不存在的 db.queries.finance 信用函数（曾是必 500 的死端点）')
ok(/from db\.queries\.credit_schemes import credit_overview as _overview/.test(beFin)
  && /batch_update_credit as _batch/.test(beFin)
  && /check_credit_limit as _check/.test(beFin),
   'D11 finance.py 三个信用端点指向 credit_schemes 的真实实现')
ok(/只有老板可以批量调整信用额度/.test(beFin),
   'D12 `/api/credit/batch-update` 限老板（批量是敏感写入口，不能绕开审批闸）')
ok(/_SCHEME_ERRORS/.test(beCrm),
   'D13 crm.py 用元组捕获两个模块各自的 SchemeError（只捕一个会漏成 500）')

console.log('\n[E] 前端：四处登记 + 交互纪律')

ok(/const CreditSchemes = \(\) => import\('\.\.\/pages\/CreditSchemes\.vue'\)/.test(router)
  && /path: 'credit-schemes', component: CreditSchemes/.test(router),
   'E1 路由已登记（route 与 import 都要，漏一个就是白页）')
ok(/'\/archive\/credit-schemes':\s*\{[^}]*module:\s*'data'/.test(pages),
   "E2 可见性精确登记 + module: 'data'（与接口归口一致，否则进去全 403）")
ok(/\{ path: '\/archive\/credit-schemes', name: '信用方案'/.test(shell),
   'E3 侧栏有入口（没入口 = 页面存在但没人找得到）')
ok(/canDo\('data', 'update'\)/.test(page),
   'E4 按钮门禁用 data（与接口归口一致；用 sales 会变成"看得见、点了 403"）')
ok(/api\('\/api\/credit-schemes\/' \+ curId\.value \+ '\/preview'/.test(page)
  && /api\('\/api\/credit-schemes\/' \+ curId\.value \+ '\/apply'/.test(page),
   'E5 「影响预览」与「套用」是两个独立动作（不许点一下就写库）')
ok(/over_after/.test(page) && /已欠/.test(page),
   'E6 预览里展示「已欠」与「立刻超限」（181 家期初应收，见纪律 ⑤）')
ok(/isBoss/.test(page) && /提交待审批/.test(page),
   'E7 非老板看到的按钮文案是「提交待审批」（写明不直接生效，否则以为已经改完了）')
ok(/import GoLink from '\.\.\/components\/GoLink\.vue'/.test(page) && /<GoLink/.test(page),
   'E8 跨页指路是可点 GoLink 且**显式 import**（无 unplugin-vue-components，漏 import 静默不渲染）')
ok(/run\('credit-schemes\.contract\.mjs'/.test(runAll),
   'E9 本契约已注册到 run-all.mjs（没注册 = 写了也不会跑）')

console.log(fail ? `\n  ❌ ${fail} / ${pass + fail} 项未通过` : `\n  ✅ 全部 ${pass} 项通过`)
process.exit(fail ? 1 : 0)
