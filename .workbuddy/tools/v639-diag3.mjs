import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn'
const TOKEN = process.env.HG_TOKEN
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.goto(BASE, 3000)
await page.eval(`(() => { localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)}); localStorage.setItem('hergent_v2_tenant','1'); return 'ok' })()`)
await page.goto(BASE, 4000)
for (const t of [1000, 2000, 4000, 6000, 9000]) {
  await sleep(t === 1000 ? 1000 : 2000)
  const s = await page.eval(`JSON.stringify({
    t: ${t}, hash: location.hash,
    appKids: (document.querySelector('#app') || {}).childElementCount,
    nodes: document.querySelectorAll('#app *').length,
    textLen: (document.body.innerText || '').length,
    shell: !!document.querySelector('.sidebar, .app-shell, .layout, .sb, .tb'),
    cls: [...document.querySelectorAll('#app > *')].map(x => x.className).slice(0,4)
  })`)
  console.log(s)
}
console.log('errors =', JSON.stringify(page.errors || []))
await b.close()
