/* v747 验收：「经营分析」与「数据报表」两个侧栏一级区的图标必须**形状不同**。
 *
 * 判据不是查源码字符串（那是护栏干的事），而是**量真实 DOM 里两个 svg 的 path d 值**：
 * 用户看到的只有像素 —— 图标名写对但映射到同一张图，也是同一个 bug。
 *
 * 🔴 探针身份（v729 教训，本次又踩）：服务器上的 `/root/probe_token.py` 是**旧版**
 *   硬编码 user 1（admin），命令行传 uid 无效 ⇒ `REPORT_VIEWER_ROLES=['boss','supervisor']`
 *   把「数据报表/仓配/资金/市场营销」四个区**整个不渲染** ⇒ 探针报「数据报表未找到」。
 *   这不是 bug，是身份不对。所以本脚本先断言「侧栏区数 ≥ 11 且确实是 boss」，否则结论作废。
 */
import { launch, CHROME_DEFAULT } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const TOKEN = (process.env.HG_TOKEN || fs.readFileSync('/tmp/probe_tok.txt', 'utf8')).trim()
const b = await launch({ headless: true, chromePath: CHROME_DEFAULT })
const p = await b.newPage(); await p.enable()
for (const c of [
  { name: 'erp_token', value: TOKEN, httpOnly: true },
  { name: 'hergent_auth', value: '1' }, { name: 'csrf_token', value: 'x' }, { name: 'hergent_tenant', value: '1' },
]) await p.raw.send('Network.setCookie', { ...c, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' })
await p.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false })
await p.goto('https://hergent.cn/#/workbench', 7000)

console.log('① 线上版本 =', await p.eval(`document.documentElement.dataset.build || (window.__HG_BUILD__||'')`))

/* 真实结构：`.sidebar > .sb-nav > .sb-area`（v465 起每个一级区一个 .sb-area，
   区内第一段文本 = 区名，区的图标是区标题行里的第一个 svg）。 */
const dump = JSON.parse(await p.eval(`(function(){
  const side = document.querySelector('.sidebar')
  if (!side) return JSON.stringify({ err: 'no-sidebar' })
  const areas = [...side.querySelectorAll('.sb-area')]
  const rows = areas.map(function (el) {
    /* 区标题行：取 .sb-area 里「文本节点等于区名」的那个头部节点（子项都在它之后） */
    const txt = (el.innerText || '').split('\\n').map(s => s.trim()).filter(Boolean)
    const name = txt[0] || ''
    /* 图标 = 该 .sb-area 内第一个 svg（区标题在子项之前，DOM 顺序即视觉顺序） */
    const svg = el.querySelector('svg')
    const ds = svg ? [...svg.querySelectorAll('path')].map(n => n.getAttribute('d')) : []
    const box = svg ? svg.getBoundingClientRect() : null
    return { name: name, n: ds.length, ds: ds, w: box ? Math.round(box.width) : 0, h: box ? Math.round(box.height) : 0 }
  })
  return JSON.stringify({ n: rows.length, rows: rows })
})()`))

if (dump.err) { console.log('❌', dump.err); await b.close(); process.exit(1) }
console.log('② 侧栏一级区数 =', dump.n, '（boss 应 ≥ 11；偏少说明令牌权限不对，结论作废）')
for (const r of dump.rows) console.log(`   · ${r.name}  ${r.w}×${r.h}  ${r.n} 段`)

let bad = 0
const ok = (c, l, e = '') => { if (c) console.log('  ✅', l, e); else { console.log('  ❌', l, e); bad++ } }

ok(dump.n >= 11, '身份自检：侧栏区数 ≥ 11（否则是权限过滤，不是图标问题）', `实际 ${dump.n}`)

const A = dump.rows.find(r => r.name === '经营分析')
const R = dump.rows.find(r => r.name === '数据报表')
console.log('③ 经营分析 =', A ? A.ds.join(' | ') : '未找到')
console.log('④ 数据报表 =', R ? R.ds.join(' | ') : '未找到')

if (!A || !R) { console.log('❌ 两个区未同时出现，无法比对'); await b.close(); process.exit(1) }

ok(A.ds.length > 0 && R.ds.length > 0, '两个图标都真实渲染出图形', `经营分析 ${A.ds.length} 段 / 数据报表 ${R.ds.length} 段`)
const same = JSON.stringify(A.ds) === JSON.stringify(R.ds)
ok(!same, '两个图标 path 不完全相同（这是本次报障的核心判据）', same ? '❗仍然一模一样' : '形状已区分')

/* 兜底齿轮自检：Icon.vue 的兜底是 `|| ICONS.settings` ⇒ 图标名写错会**静默变齿轮**。
   ⚠️ 但「系统」区**本来就该是齿轮**（`key:'system', icon:'settings'`）——
   第一版判据把这条也算违规，误报了一次。正确判据是「齿轮只允许出现在系统区」。 */
const gear = dump.rows.filter(r => r.ds.join('').indexOf('M12.22') >= 0 && r.name !== '系统').map(r => r.name)
ok(gear.length === 0, '没有区图标退化成兜底齿轮（齿轮只允许出现在「系统」区）', gear.length ? '齿轮：' + gear.join('、') : '')

/* 截图：只截「经营分析 .. 数据报表」覆盖的纵向区间，3 倍放大便于人眼比对形状 */
const box = JSON.parse(await p.eval(`(function(){
  const areas = [...document.querySelectorAll('.sidebar .sb-area')]
  function head(name){
    for (const a of areas) {
      const t = (a.innerText||'').split('\\n').map(s=>s.trim()).filter(Boolean)[0]
      if (t === name) {
        /* 头部高度 = 该区第一个 svg 所在行的矩形 */
        const s = a.querySelector('svg'); const r = s.getBoundingClientRect()
        const rowTop = r.y - (r.height * 0.55)
        return { top: rowTop, left: a.getBoundingClientRect().x, right: a.getBoundingClientRect().right, h: r.height * 2.1 }
      }
    }
    return null
  }
  const a = head('经营分析'), r = head('数据报表')
  if (!a || !r) return 'null'
  const top = Math.min(a.top, r.top) - 4
  const bottom = Math.max(a.top + a.h, r.top + r.h) + 4
  return JSON.stringify({ x: Math.round(a.left) - 2, y: Math.round(top),
    w: Math.round(Math.max(a.right, r.right) - a.left) + 4, h: Math.round(bottom - top) })
})()`))
if (box) {
  /* ⚠️ 截图必须走 `p.screenshot(path, {clip})` —— 直接 `p.raw.send('Page.captureScreenshot')`
     拿到的是 `{result:{data}}`，取 `.data` 恒 undefined（本次踩了一次）。
     且 clip 字段是 x/y/width/height（不是 w/h）。 */
  const got = await p.screenshot('/tmp/v747-icons.png',
    { clip: { x: box.x, y: box.y, width: box.w, height: box.h, scale: 3 } })
  console.log(got ? '⑤ 局部截图 = ' + got : '  ⚠️ 局部截图未落盘', JSON.stringify(box))
}
/* 整页留一张，便于看上下文 */
const full = await p.screenshot('/tmp/v747-full.png')
console.log('⑥ 整页截图 =', full || '(未落盘)')

await b.close()
console.log(bad ? `\n❌ v747 侧栏图标验收失败 ${bad} 条` : '\n✅ v747 侧栏图标验收通过')
process.exit(bad ? 1 : 0)
