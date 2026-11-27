/**
 * 契约组 — 客户地图点位（v979，阶段三 3.4 / 对标舟谱「地图显示」）
 * ==========================================================================
 * 这组钉的是**四条会静默失效的约定**（都不会报错，只会"看起来没做"）：
 *
 *  ① **地图 key 不进前端源码**。写死一次 key，任何打开网页的人都能抄走
 *     （本项目为"硬编码密钥"付过代价：副驾代理 key、设置页 localStorage 明文）。
 *     判据：前端 `.vue` 里不许出现腾讯 key 的字面量赋值；SDK URL 必须用变量拼。
 *
 *  ② **地图与列表必须是同一批客户**。后端点位接口若自己写一份 WHERE，
 *     就会出现「列表筛 3 行、地图画 200 个点」——两个视图互相打脸，
 *     而且没有任何报错。判据：`routers/contact_map.py` 必须 import 并调用
 *     `_contact_where`，且**不许**出现自写的 `FROM contacts` + `WHERE` 组合。
 *
 *  ③ **DDL 不许出现在读接口的事务里**。`get_db()` 的 finally 是 rollback
 *     （只有 `get_db_tx()` 才 commit）⇒ 建表语句被静默回滚，表现为
 *     「接口能返回、表却不存在」。判据：建表必须自开 `get_db_tx()`。
 *
 *  ④ **建表状态必须按租户库区分**。进程级一个 `True` ⇒ tenant_1 建完就置位，
 *     tenant_10 第一次查询 "no such table"（只会在换租户时才炸）。
 *
 * 用法：node tests/contact-map.contract.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'

const HERE = path.dirname(url.fileURLToPath(import.meta.url))
// 后端源码不在本仓（生产机 / .workbuddy/remote-erp 镜像），本组只读本仓前端 +
// 一份**显式传入**的后端文件路径；没给就跳过后端部分（不假装通过）。
const ROOT = path.resolve(HERE, '..')
const BE = process.env.HG_ERP_ROOT || path.resolve(ROOT, '../.workbuddy/remote-erp')

let pass = 0, fail = 0
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + label) } else {
    fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : ''))
  }
}
const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')
const stripComments = (s) => s
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:\w])\/\/[^\n]*/g, '$1')

console.log('组 · 客户地图点位（v979）')

/* ───────── ① 前端：key 不进源码 ───────── */
{
  console.log('\n① 地图 key 不进前端源码')
  const fe = stripComments(read(path.join(ROOT, 'src/components/customer/CustomerMap.vue')))
  ok(fe.length > 500, '前端地图组件存在', fe.length)
  // 形如 key: 'xxxx' / key="xxxx" 的硬编码（变量拼接不算）
  const hardKey = fe.match(/\bkey\s*[:=]\s*['"][A-Za-z0-9-]{8,}['"]/)
  ok(!hardKey, '组件里没有硬编码的地图 key', hardKey && hardKey[0])
  ok(/encodeURIComponent\(cfg\.value\.key\)/.test(fe), 'SDK 的 key 用运行时变量拼（来自后端）')
  ok(!/https:\/\/map\.qq\.com\/api\/gljs[^'"]*\?[^'"]*key=(?!' *\+)/.test(fe),
    'SDK URL 里没有预先写死的 key 参数')

  const page = stripComments(read(path.join(ROOT, 'src/pages/CustomerArchive.vue')))
  ok(/import CustomerMap/.test(page), '客户档案页引用了地图组件')
  ok(/const mapQuery = computed\(\(\) => \['type=customer'\]\.concat\(filterParams\(\)\)/.test(page),
    '地图查询串复用列表的 filterParams（同一份筛选口径）')
  ok(/viewMode === 'list'/.test(page) && /<CustomerMap v-else/.test(page),
    '列表 / 地图 二选一渲染（不是两套并存）')
}

/* ───────── ② 后端：复用同一套筛选 ───────── */
{
  console.log('\n② 后端点位接口复用 _contact_where（不写第二份 WHERE）')
  const be = stripComments(read(path.join(BE, 'routers/contact_map.py')))
  if (!be) {
    console.log('  ⏭  跳过：找不到后端源码（设 HG_ERP_ROOT 指向含 routers/ 的目录）', BE)
  } else {
    ok(/from db\.queries\.contacts import _contact_where/.test(be), 'import 了列表/计数/导出共用的 _contact_where')
    ok(/_contact_where\(/.test(be), '实际调用了 _contact_where')
    // 自写 WHERE 的典型形态：同一条语句里既 FROM contacts 又 WHERE（条件不再由 _contact_where 给）
    const ownWhereLines = be.split('\n').filter(l => /FROM contacts/i.test(l) && /\bWHERE\b/i.test(l))
    ok(ownWhereLines.length === 0, '没有自写「FROM contacts … WHERE」的第二套过滤', ownWhereLines[0])
    ok(/LIMIT 2000/.test(be), '点位查询有上限（一次画 5000 个 marker 会卡死浏览器）')
  }
}

/* ───────── ③④ 后端：建表纪律 ───────── */
{
  console.log('\n③ 建表走事务、④ 按租户库区分')
  const be = stripComments(read(path.join(BE, 'routers/contact_map.py')))
  if (!be) {
    console.log('  ⏭  跳过：找不到后端源码')
  } else {
    ok(/with db\.get_db_tx\(\) as w:[\s\S]{0,200}?w\.execute\(_DDL\)/.test(be),
      '建表自己开 get_db_tx（读事务会被 rollback 掉）')
    ok(/_READY = set\(\)/.test(be) && /_READY\.add\(p\)/.test(be),
      '_READY 按库路径记（进程级 True 会让第二个租户 no such table）')
    ok(/# 每个\*\*租户库\*\*都要建一次/.test(read(path.join(BE, 'routers/contact_map.py'))),
      '注释写清了「为什么不能用一个进程级 True」')
  }
}

/* ───────── 坏样本自证 ───────── */
console.log('\n⑤ 坏样本自证（注回缺陷必须判红）')
{
  ok(/\bkey\s*[:=]\s*['"]ABCDEF123456['"]/.test(`key: 'ABCDEF123456'`),
    '坏样本：硬编码 key 时①能抓到')
  const badFe = `s.src = 'https://map.qq.com/api/gljs?v=1.exp&key=ABCDEF123456'`
  ok(/https:\/\/map\.qq\.com\/api\/gljs[^'"]*\?[^'"]*key=(?!' *\+)/.test(badFe),
    '坏样本：URL 里拼死 key 时①能抓到')
  const badBe = `sql = "SELECT id FROM contacts WHERE is_active=1"`
  ok(badBe.split('\n').some(l => /FROM contacts/i.test(l) && /\bWHERE\b/i.test(l)),
    '坏样本：自写 WHERE 时②能抓到')
  const badDdl = `with db.get_db() as conn:\n    conn.execute(DDL)`
  ok(!/with db\.get_db_tx\(\) as w:[\s\S]{0,200}?w\.execute\(_DDL\)/.test(badDdl),
    '坏样本：在读事务里建表时③能抓到')
  const badReady = `_READY = False\n_READY = True`
  ok(!/_READY = set\(\)/.test(badReady), '坏样本：进程级 True 时④能抓到')
}

console.log(`\n组 · 客户地图点位 结果：${pass} 通过 / ${fail} 失败`)
if (fail) process.exit(1)
