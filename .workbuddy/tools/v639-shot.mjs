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
await page.eval(`(() => { const b = document.querySelector('.tb-copilot'); if (b) b.click(); return 'ok' })()`)
await sleep(4000)
await page.eval(`(() => { const b = document.querySelector('.cp-icon-btn[title="搜索历史消息"]'); if (b) b.click(); return 'ok' })()`)
await sleep(600)
await page.screenshot('/tmp/v639-a-empty.png')
await page.eval(`(() => {
  const el = document.querySelector('.cp-search-input')
  const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  s.call(el, '工资'); el.dispatchEvent(new Event('input', { bubbles: true })); return 'ok' })()`)
await sleep(1800)
await page.screenshot('/tmp/v639-b-results.png')
await page.eval(`(() => { const el = document.querySelector('.cp-search-input'); el.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true, cancelable:true})); return 'ok' })()`)
await sleep(1400)
await page.screenshot('/tmp/v639-c-hit.png')
console.log('done', JSON.stringify((page.errors||[]).slice(0,2)))
await b.close()
