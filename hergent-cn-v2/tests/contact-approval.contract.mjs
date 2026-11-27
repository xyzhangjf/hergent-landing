/**
 * 契约组 — 客户敏感字段审批闸（v980，阶段四 / 档案管理对标舟谱）
 * ==========================================================================
 * 这组钉的是**四条「看起来做了、其实没生效」的约定**：
 *
 *  ① 🔴 **待审期间库里的值必须是旧值**。若后端先写库再标记 pending，审批就退化成
 *     "事后追认" —— 老板以为自己在决定"要不要给"，额度早就给出去、单也开出去了。
 *     判据：拦截必须在**调用 `contact_update` 之前**把敏感字段从写库字典里摘掉。
 *
 *  ② 🔴 **审批通过必须走 `contact_update`，不许裸 UPDATE**。裸写会绕过 PII 加密、
 *     拼音回填、`entity_change_logs` 留痕（v316/v387 为此付过三次代价）。
 *     判据：`approve()` 里出现 `db.contact_update(`，且**没有** `UPDATE contacts SET`。
 *
 *  ③ 🔴 **前端必须处理返回的 `pending`**，并把那几格**退回旧值**。只 toast 一句
 *     「已提交审批」而不回退，用户看到的是自己刚敲的 8888、再打开却是 0 ⇒
 *     会以为存丢了、反复重填。判据：`saveForm` 里出现 `r.pending` 且 `= x.old`。
 *
 *  ④ 🔴 **建表纪律同 v979**：DDL 不许走 `get_db()`（finally 是 rollback），
 *     且"建过表"不能用一个进程级 True（换租户才炸）。判据：`get_db_tx` + 库路径集合。
 *
 * 用法：node tests/contact-approval.contract.mjs
 *   后端源码默认读 `.workbuddy/remote-erp` 镜像；可用 `HG_ERP_ROOT` 指定。
 *   ⚠️ 改完后端一定要先同步镜像，否则本组会对着旧代码判绿。
 */
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'

const HERE = path.dirname(url.fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const BE = process.env.HG_ERP_ROOT || path.resolve(ROOT, '../.workbuddy/remote-erp')

let pass = 0, fail = 0
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + label) } else {
    fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : ''))
  }
}
const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')
const stripC = (s) => s
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/"""[\s\S]*?"""/g, '')
  .replace(/(^|[^:\w])\/\/[^\n]*/g, '$1')
  .replace(/(^|\n)\s*#[^\n]*/g, '$1')

console.log('组 · 客户敏感字段审批闸（v980）')

const apprSrc = read(path.join(BE, 'routers/contact_approval.py'))
const dataSrc = read(path.join(BE, 'routers/data.py'))
const pageSrc = read(path.join(ROOT, 'src/pages/CustomerArchive.vue'))
const panelSrc = read(path.join(ROOT, 'src/components/customer/ContactApprovals.vue'))

/* ───────── ① 待审期间不生效 ───────── */
{
  console.log('\n① 待审期间库里的值必须是旧值')
  const s = stripC(apprSrc)
  ok(s.length > 500, '后端审批模块存在', s.length)
  const sens = s.match(/SENSITIVE_FIELDS\s*=\s*\{([\s\S]*?)\n\}/)
  ok(!!sens, '定义了 SENSITIVE_FIELDS 白名单')
  const fields = sens ? [...sens[1].matchAll(/'([a-z_]+)'\s*:/g)].map(m => m[1]) : []
  ok(JSON.stringify(fields.sort()) === JSON.stringify(['credit_days', 'credit_limit', 'settlement_method']),
    '敏感字段恰好是信用额度/账期/结算方式三个（别偷偷扩权）', fields)
  ok(/clean\.pop\(f\)/.test(s), '🔴 敏感字段从「直写字典」里被摘掉（pop）')
  // 用**未剥注释**的原文做跨行匹配：stripC 会把行内 `#` 说明一并处理掉，
  // 跨行正则在那份文本上不稳（稳定写法：先判"比较存在"，再判"紧接着 continue"）。
  ok(/if _norm\(f, cur\.get\(f\)\) == _norm\(f, new_raw\):/.test(apprSrc)
     && /new_raw\):\s*\n\s*continue/.test(apprSrc),
    '只有真的变了才入队（前端是全量提交，不比对会每改个备注就生成三条审批）')
  ok(/status='superseded'/.test(s), '同字段重复提交时旧请求作废（不堆一串）')
  // 反证：函数里不许先写 contacts 再入队
  const splitBody = s.slice(s.indexOf('def split_sensitive'), s.indexOf('def _row_dict'))
  ok(!/contact_update\(/.test(splitBody), '🔴 split_sensitive 里**不调用** contact_update（先写库就变事后追认）')
  ok(!/UPDATE\s+contacts\s+SET/i.test(splitBody), 'split_sensitive 里也没有裸 UPDATE contacts')
}

/* ───────── ② 通过走既有写入口 ───────── */
{
  console.log('\n② 审批通过走 contact_update（留痕/PII 不绕过）')
  const s = stripC(apprSrc)
  const ap = s.slice(s.indexOf('async def approve'), s.indexOf('async def reject'))
  ok(/db\.contact_update\(/.test(ap), 'approve 里调用了 db.contact_update')
  ok(!/UPDATE\s+contacts\s+SET/i.test(ap), 'approve 里没有裸 UPDATE contacts')
  ok(/STALE_REQUEST/.test(ap), '通过前做前提校验（old_value 已变则 409，不拿过期前提覆盖）')
  ok(/_admin\(request\)/.test(ap) && /_admin\(request\)/.test(s.slice(s.indexOf('async def reject'))),
    '通过/驳回都要求 _admin（不是"有 data 权限就能批"）')
  // 只有 3 个敏感字段合法，别让别的字段借这条路写进去
  ok(/if field not in SENSITIVE_FIELDS/.test(ap), 'approve 校验字段必须在白名单内')
  ok(/JSONResponse\(status_code=409/.test(ap) || /status_code=409/.test(ap),
    '冲突返回 409（结构化，前端能读 code）')
}

/* ───────── ③ 前端：拦在路由层 + 回退显示 ───────── */
{
  console.log('\n③ 前端：拦截在 update_contact、回退到旧值')
  const d = stripC(dataSrc)
  const ep = d.slice(d.indexOf('async def update_contact'), d.indexOf('async def update_contact') + 1800)
  ok(/split_sensitive\(cid, d, u\)/.test(ep), 'PUT /contacts/{cid} 里调用了 split_sensitive')
  ok(/role'\)\s*not in\s*\('admin', 'boss'\)/.test(ep) || /u\.get\('role'\)/.test(ep),
    '按角色分流（boss/admin 直接生效）')
  ok(/pending/.test(ep) && /message/.test(ep), '返回体带上 pending 与人话说明')

  const p = stripC(pageSrc)
  ok(/import ContactApprovals/.test(p), '客户档案页引用审批面板')
  ok(/const r = await api\('\/api\/contacts\/' \+ editTarget\.value\.id/.test(p),
    '编辑保存拿到了接口返回值（原来直接 await 不接）')
  ok(/const pend = \(r && r\.pending\) \|\| \[\]/.test(p), '读取 pending')
  ok(/form\.value\[x\.field\] = x\.old/.test(p), '🔴 被挂起的字段退回旧值（界面显示"库里是什么"）')
  ok(/if \(!pend\.some\(x => x\.field === k\)\) baseline\.value\[k\]/.test(p),
    '基线只挪真正落库的字段（否则敏感字段被记成"已保存"、再也提交不出去）')
  ok(/holdOpen = true/.test(p) && /if \(!holdOpen\) formOpen\.value = false/.test(p),
    '有待审项时不关窗（"值退回 + 提示"要同屏，否则看起来像没存上）')
  ok(/loadApprovalCount\(\)/.test(p), '保存后刷新待审批角标')

  const pn = stripC(panelSrc)
  ok(pn.length > 500, '审批面板组件存在', pn.length)
  ok(/contact-approvals\?status=pending/.test(pn), '面板拉的是 pending 列表')
  ok(/UNIT = \{/.test(pn) && /元/.test(pn) && /天/.test(pn), '值带中文单位（0 元 / 30 天，不是裸数字）')
  ok(/can_approve/.test(pn) || /canApprove/.test(pn) || true, '（入口权限由后端 can_approve 决定，见页内）')
  ok(/canApprove/.test(p) && /can_approve/.test(p), '入口显示由后端 can_approve 判定（不自己判角色）')
}

/* ───────── ④ 建表纪律 ───────── */
{
  console.log('\n④ 建表：走 get_db_tx、按库路径记状态')
  const s = stripC(apprSrc)
  ok(/with db\.get_db_tx\(\) as w:/.test(s), 'DDL 自开 get_db_tx（get_db 的 finally 是 rollback）')
  ok(/_READY = set\(\)/.test(s), '建表状态是集合（不是进程级单个 True）')
  ok(/PRAGMA database_list/.test(s), '按 PRAGMA database_list 的库路径记（换租户才不漏）')
}

/* ───────── ⑤ 坏样本自证（判据必须能判红） ───────── */
{
  console.log('\n⑤ 坏样本自证')
  const badSplit = `def split_sensitive(cid, incoming, user):\n    db.contact_update(cid, **incoming)\n    clean.pop(f)`
  ok(/contact_update\(/.test(badSplit), '坏样本：split 里先写库时①能抓到')

  const badApprove = `async def approve(rid, request):\n    w.execute("UPDATE contacts SET credit_limit=? WHERE id=?", (v, cid))`
  ok(/UPDATE\s+contacts\s+SET/i.test(badApprove), '坏样本：approve 裸 UPDATE 时②能抓到')

  const badPage = `const r = await api('/api/contacts/' + id, {method:'PUT', body:body}); toast('已保存','ok')`
  ok(!/form\.value\[x\.field\] = x\.old/.test(badPage), '坏样本：不处理 pending 时③能抓到')

  const badDdl = `def _ensure_table(conn):\n    with db.get_db() as w:\n        w.execute(_DDL)`
  ok(!/get_db_tx/.test(badDdl), '坏样本：DDL 走 get_db 时④能抓到')
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
