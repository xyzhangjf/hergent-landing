/**
 * v711-table.mjs —— 表格「表头列 vs 数据列」左右边界对齐检查
 *
 * 判据：同一列，thead 的单元格与 tbody 首个数据行的单元格，left/right 差 > 1px ⇒ 错位。
 * 排除：colspan/rowspan 跨列的单元格（分组表头），它们本来就不与单列一一对应。
 */
import { launch } from './lib/cdp-lite.mjs'
const TOKEN = process.env.HG_TOKEN
const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))

const CHECK = `(() => {
  const out = []
  document.querySelectorAll('table').forEach((tb, ti) => {
    const cs = getComputedStyle(tb)
    if (cs.display === 'none') return
    const ths = [...tb.querySelectorAll('thead tr')].pop() // 取最后一行表头（最细粒度）
    if (!ths) return
    const thCells = [...ths.children]
    const bodyRows = [...tb.querySelectorAll('tbody tr')].filter(tr => tr.offsetParent !== null)
    if (!bodyRows.length) return
    const tdCells = [...bodyRows[0].children]
    if (thCells.length !== tdCells.length) {
      out.push({ tb: (tb.className || 'table').slice(0, 24), note: '列数不一致', th: thCells.length, td: tdCells.length })
      return
    }
    const bad = []
    for (let i = 0; i < thCells.length; i++) {
      const a = thCells[i], b = tdCells[i]
      if (a.colSpan > 1 || b.colSpan > 1) continue
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect()
      if (ra.width < 2 || rb.width < 2) continue
      const dl = Math.abs(ra.left - rb.left), dr = Math.abs(ra.right - rb.right)
      if (dl > 1 || dr > 1) bad.push({ i, dl: +dl.toFixed(2), dr: +dr.toFixed(2),
        th: (a.textContent || '').trim().slice(0, 12), td: (b.textContent || '').trim().slice(0, 12) })
    }
    if (bad.length) out.push({ tb: (tb.className || 'table').slice(0, 24), cols: thCells.length, bad: bad.slice(0, 6), total: bad.length })
  })
  return out
})()`

const PAGES = ['/#/forecast', '/#/archive/employees', '/#/archive/products', '/#/inventory/purchase', '/#/inventory/sale', '/#/inventory/stock', '/#/reports/gross-profit', '/#/reports/inventory-turnover']

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable(); await page.raw.send('Network.enable')
await page.goto(BASE + '/login', 3200)
for (const c of [{ name: 'erp_token', value: TOKEN, httpOnly: true }, { name: 'hergent_auth', value: '1' }, { name: 'csrf_token', value: 'x' }, { name: 'hergent_tenant', value: '1' }])
  await page.raw.send('Network.setCookie', { ...c, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

for (const p of PAGES) {
  await page.goto(BASE + p, 5600); await sleep(1200)
  const r = await page.eval(CHECK)
  console.log(`\n### ${p}  表格 ${r.length} 有问题`)
  if (!r.length) { console.log('  ✅ 表头与数据列边界一致'); continue }
  r.forEach(t => {
    if (t.note) { console.log(`  [${t.tb}] ${t.note}: th ${t.th} / td ${t.td}`); return }
    console.log(`  [${t.tb}] ${t.cols} 列中 ${t.total} 列错位：`)
    t.bad.forEach(x => console.log(`     第 ${x.i} 列 Δ左${x.dl} Δ右${x.dr}  「${x.th}」/「${x.td}」`))
  })
}
await b.close()
