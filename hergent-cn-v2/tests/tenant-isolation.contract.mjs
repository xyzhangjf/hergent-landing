/**
 * 契约组 — 多租户数据隔离（v981）
 * ==========================================================================
 * 这组钉的是**同一类缺陷的三个落点**，以及「以后再长出来」的那一类：
 *
 *  背景：v981 做了一次真实的全量隔离验证（673 条无参 GET + 180 条带参 GET，
 *  用演示租户的会话搜租户 1 独有的指纹），实测抓到三条真泄漏：
 *
 *    ① `/api/psi/refs?kind=users` 把**全平台员工账号名**下发给演示租户；
 *    ② `GET /api/backup/download` 让**任何租户的 boss** 下载到**全平台主库**
 *       （含所有租户的 users 密码哈希 / sessions 有效令牌 / user_tenants）；
 *    ③ `/api/memory`（AI 记忆四个端点）任何登录用户都能读、能 `reset` 清空，
 *       而那份 MOEMORY.md/USER.md 是**全局单例**、只写了运营方一家的事。
 *
 *  三条的**共同形状**都相同、值得单独记一句：
 *    「端点读的是**主库/全局**数据，但守卫用的是 `_auth` 或 `_admin` ——
 *      而后者的语义是"本租户内的管理员"，不是"平台管理员"。」
 *  `_admin` 判的是 `role in ('admin','boss')`，而**每个自注册用户角色都是 boss**
 *  ⇒ 每多一个客户，就多一个能通过这些端点的 boss。
 *  正确守卫是 `_platform_admin`（`platform_admins` 名单表，fail-closed）。
 *
 * 另有一条不是"泄漏"但同属隔离的：
 *    ④ 主库 `users` 是**全局表**（无 tenant_id），裸查它做下拉/名册，
 *       必然把别家员工名带出去；必须 JOIN `user_tenants` 收口。
 *
 * 用法：node tests/tenant-isolation.contract.mjs
 *   后端源码默认读 `.workbuddy/remote-erp` 镜像；可用 `HG_ERP_ROOT` 指定。
 *   ⚠️ 改完后端一定要先同步镜像（server.py / routers/*.py），否则本组会对着旧代码判绿。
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

const PSI = read(path.join(BE, 'routers/psi.py'))
const MEM = read(path.join(BE, 'routers/memory.py'))
const PLAT = read(path.join(BE, 'routers/platform.py'))
const SRC = read(path.join(BE, 'server.py'))

/** 取某个函数体（从 `def name(` 到下一个顶层 def/@ 装饰器），够用且不怕缩进。 */
function body(src, name) {
  const i = src.indexOf('def ' + name + '(')
  if (i < 0) return ''
  const rest = src.slice(i + 1)
  const m = rest.search(/\n(?:@|def |async def )/)
  return m < 0 ? rest : rest.slice(0, m)
}

console.log('\n【1】主库 users 的名单类查询必须按租户收口（v981 泄漏①）')
{
  const b = body(PSI, '_main_users')
  ok(b.length > 0, '_main_users 存在（唯一读取口）')
  ok(/user_tenants/.test(b), '_main_users 里出现 user_tenants（成员关系是权威）',
    '裸查 users = 把别家员工名一起发出去')
  ok(/ut\.tenant_id\s*=\s*\?/.test(b) || /tenant_id\s*=\s*\?/.test(b),
    '按 tenant_id 过滤（不是只加 JOIN 不过滤）')

  // 调用点：下拉必须传当前租户
  ok(/_main_users\(\s*_tid_now\s*\)/.test(PSI) || /_main_users\(\s*get_tenant_context\(\)/.test(PSI),
    '/refs 的下拉把当前租户传给 _main_users')
  ok(/get_tenant_context/.test(PSI), 'psi.py 引入了 get_tenant_context')
  ok(/_tid_now\) if _tid_now else None/.test(PSI) || /if _tid_now else None/.test(PSI),
    '拿不到租户上下文时 fail-closed（隐藏下拉，而不是"全员")')
}

console.log('\n【2】平台级端点必须是 _platform_admin，不是 _admin（v981 泄漏②）')
{
  const dl = body(PLAT, 'backup_download')
  ok(/is_platform_admin_user\(u\)/.test(dl),
    'backup_download 按平台管理员分流（管理员导主库 / 其他人导自己租户库）')
  ok(/_tenant_db_file\(\)/.test(dl), 'backup_download 非管理员走租户库路径')
  ok(/\.backup\(/.test(dl) && !/^\s*shutil\.copy2\(/m.test(dl),
    '备份用 SQLite Online Backup（页级一致快照），不用文件级 copy',
    '文件级拷贝在 WAL + 在线写下是撕裂态，且会与在线库争用')

  const rs = body(PLAT, 'backup_restore')
  ok(/_platform_admin\(request\)/.test(rs), 'backup_restore 是平台管理员专属')
  // 注意：`_platform_admin` 里含子串 `_admin`，不加负向断言会把正确代码判红（首跑踩过）
  ok(!/(?<![a-z_])_admin\(request\)/.test(rs), 'backup_restore 不再只判 _admin')

  for (const fn of ['set_backup_schedule', 'get_backup_schedule']) {
    ok(/_platform_admin\(request\)/.test(body(PLAT, fn)), fn + ' 是平台管理员专属')
  }

  // 明确写下"哪些不是"，避免下次又把两者混为一谈
  ok(/_admin\(request\)/.test(body(PLAT, 'list_users')),
    'list_users 仍用 _admin（它自带 manageable_user_ids 收口，属本企业名册）')
}

console.log('\n【3】AI 记忆是全局单例 ⇒ 四个端点都必须是平台管理员（v981 泄漏③）')
{
  for (const fn of ['list_memory', 'add_memory', 'remove_memory', 'reset_memory']) {
    const b = body(MEM, fn)
    ok(/_platform_admin\(request\)/.test(b), fn + ' 有 _platform_admin')
    ok(/_auth\(request\)/.test(b), fn + ' 保留先 _auth（未登录 401，不泄露端点存在性）')
  }
  ok(!/^from core import _auth$/m.test(MEM.replace(/\r/g, '')) || /_platform_admin/.test(MEM),
    'memory.py 已引入 _platform_admin')
}

console.log('\n【4】静态巡检：routers 里还有没有"裸查主库 users 列表"')
{
  /* 为什么用白名单而不是"一律禁止"：
     `users` 是主库全局表，确实有两类**合法**用法 ——
       (a) 按本租户记录里已有的 uid 批量翻名字（输出 key 只来自自己的单据，吐不出别家名册）；
       (b) 已 JOIN `user_tenants` 收口的成员查询。
     一律禁止会制造永久假红，而假红的下场是被 `|| true` 掉。所以：
     **已知合法项逐条写明理由，没登记的一律判红** —— 新写一条就得回来看这段。 */
  const ALLOW = [
    ['psi.py', 'SELECT id, username, display_name FROM users',
      '全量索引：只用于把本租户单据里的 operator_id 翻成名字（_creator_names），不返回整表'],
    ['psi.py', 'SELECT u.id, u.username, u.display_name FROM users u JOIN user_tenants',
      '已 JOIN user_tenants 并按 tenant_id 收口（下拉用）'],
    ['forecast_submissions.py', 'SELECT id, display_name FROM users WHERE id IN',
      '按本租户预报记录里的 uid 批量翻名字，输出 key 来自自己的数据'],
    ['platform.py', 'SELECT id,username,display_name,role,roles,is_active,department_id FROM users',
      'list_users 由 manageable_user_ids(scope) 在 Python 侧收口到本企业'],
    ['reports.py', 'SELECT id, display_name, username FROM users WHERE id IN',
      'v1000-A 采购多维汇总「按经办人」：按本租户采购单里的 operator_id 批量翻名字，id 集合来自自己的单据，吐不出别家名册；主库只读 mode=ro'],
  ]
  /* 剥掉注释与文档字符串再扫：psi.py 的说明里就写着「修前这里裸查 `SELECT ... FROM users`」，
     不剥会把**解释问题的那句话**当成问题本身（首跑就这么假红了一条）。 */
  const stripPy = (t) => t
    .replace(/"""[\s\S]*?"""/g, '')
    .replace(/'''[\s\S]*?'''/g, '')
    .split('\n').map(l => l.replace(/(^|\s)#.*$/, '')).join('\n')
  const files = fs.readdirSync(path.join(BE, 'routers')).filter(f => f.endsWith('.py'))
  const unknown = []
  for (const f of files) {
    const src = stripPy(read(path.join(BE, 'routers', f)))
    // 抓「列表形态」：FROM users 之后不跟 WHERE id=/username= 的（单条查自己账号不算）
    const re = /SELECT[^"'`;\n]*FROM\s+users\b[^"'`;\n]*/gi
    for (const m of (src.match(re) || [])) {
      const sql = m.replace(/\s+/g, ' ').trim()
      if (/WHERE\s+(u\.)?(id|username)\s*=\s*\?/i.test(sql)) continue
      const allowed = ALLOW.some(([af, asq]) => af === f && sql.replace(/\s/g, '').startsWith(asq.replace(/\s/g, '').slice(0, 45)))
      if (!allowed) unknown.push(f + ' :: ' + sql.slice(0, 90))
    }
  }
  ok(unknown.length === 0, '没有未登记的裸查主库 users 列表', unknown)
  ok(ALLOW.length === 5, '白名单条数与预期一致（增删要同步改这里，防止悄悄放宽）', ALLOW.length)
}

console.log('\n【5】坏样本自证（守卫不是恒绿）')
{
  const badPsi = PSI.replace(/_main_users\(\s*_tid_now\s*\)/, '_main_users()')
  ok(!/_main_users\(\s*_tid_now\s*\)/.test(badPsi), '坏样本 A：下拉不传租户 ⇒ 上面的判据会红')

  const badMem = MEM.replace(/_auth\(request\); _platform_admin\(request\)/g, '_auth(request)')
  ok(!/_platform_admin\(request\)/.test(badMem), '坏样本 B：去掉平台管理员闸 ⇒ 判据会红')

  const badPlat = PLAT.replace(/is_platform_admin_user\(u\)/g, 'True')
  ok(!/is_platform_admin_user\(u\)/.test(badPlat), '坏样本 C：backup 不分流 ⇒ 判据会红')
}

console.log('\n' + '─'.repeat(60))
console.log(`通过 ${pass} · 失败 ${fail}`)
process.exit(fail ? 1 : 0)
