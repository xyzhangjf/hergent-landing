/** v501 诊断 2：为什么 `.psi-pager` 不在 DOM 里（只读）。 */
import { launch } from './lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = 'https://hergent.cn'
const TOKEN = fs.readFileSync('/tmp/v501-token.txt', 'utf8').trim()
const USER_JSON = JSON.stringify({ id: 1, username: 'boss', role: 'boss', roles: ['boss'], name: '老板' })

const browser = await launch({ headless: true })
const page = await browser.newPage()
await page.enable()
const sleep = ms => new Promise(r => setTimeout(r, ms))
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto(BASE + '/#/login', 4500)
await sleep(800)
await page.eval(`
  localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)});
  localStorage.setItem('hergent_v2_tenant', '1');
  localStorage.setItem('hergent_v2_csrf', 'probe-csrf');
  localStorage.setItem('hergent_v2_user', ${JSON.stringify(USER_JSON)});
`)

for (const hash of ['#/inventory/purchase?kind=order', '#/inventory/sale?type=self_pickup&kind=order']) {
  await page.goto(BASE + '/' + hash, 5000)
  await sleep(2500)
  const d = await page.eval(`(() => {
    const q = s => [...document.querySelectorAll(s)]
    const cards = q('.inv-page .card')
    const last = cards[cards.length - 1]
    return {
      hash: location.hash,
      pagerN: q('.inv-page .psi-pager').length,
      pagerAny: q('.psi-pager').length,
      unknown: q('psipager, PsiPager').map(e => e.tagName),
      cardN: cards.length,
      lastCardTail: last ? last.innerHTML.slice(-420) : '',
      hasTbl: q('.inv-page table').length,
      rowsN: q('.inv-page table tbody tr').length,
    }
  })()`)
  console.log('==== ' + hash)
  console.log(JSON.stringify(d, null, 2).slice(0, 1600))
}
console.log('page.errors = ' + JSON.stringify(page.errors.slice(0, 10), null, 2))
await browser.close()
