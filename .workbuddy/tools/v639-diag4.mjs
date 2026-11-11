import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn'
const TOKEN = process.env.HG_TOKEN
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.goto(BASE, 3000)
await page.eval(`(() => {
  window.__ERR = []
  window.addEventListener('error', e => window.__ERR.push(String(e.message || e)))
  window.addEventListener('unhandledrejection', e => window.__ERR.push('rej:' + String(e.reason)))
  localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)})
  localStorage.setItem('hergent_v2_tenant','1'); return 'ok' })()`)
await page.goto(BASE, 4000)
await page.eval(`(() => { const b = document.querySelector('.tb-copilot'); if (b) b.click(); return 'ok' })()`)
await sleep(4000)
console.log('drawer=', await page.eval(`JSON.stringify({copilot: !!document.querySelector('.copilot'), cpBody: document.querySelectorAll('.cp-body').length, msgs: document.querySelectorAll('.cp-body .msg').length, snack: !!document.querySelector('.cp-search-pane')})`))
await page.eval(`(() => { const b = document.querySelector('.cp-icon-btn[title="搜索历史消息"]'); if (b) b.click(); return 'ok' })()`)
await sleep(500)
await page.eval(`(() => {
  const el = document.querySelector('.cp-search-input')
  if (!el) return 'no-input'
  const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  s.call(el, '平凡'); el.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'
})()`)
await sleep(1600)
console.log('hits=', await page.eval(`document.querySelectorAll('.cp-search-item').length`))
console.log('cpBody count=', await page.eval(`document.querySelectorAll('.cp-body').length`))
// 观察器
await page.eval(`(() => {
  window.__LOG = []
  const box = document.querySelector('.cp-body')
  if (!box) return 'no-box'
  const mo = new MutationObserver(ms => {
    for (const m of ms) {
      if (m.type === 'attributes' && m.attributeName === 'data-hit') window.__LOG.push('data-hit->' + m.target.getAttribute('data-hit'))
      if (m.type === 'childList') window.__LOG.push('childList+' + m.addedNodes.length)
    }
  })
  mo.observe(box, { subtree: true, attributes: true, attributeFilter: ['data-hit'], childList: true })
  window.__ST0 = box.scrollTop
  return 'ok'
})()`)
await page.eval(`(() => { const el = document.querySelector('.cp-search-input'); el.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true, cancelable:true})); return 'ok' })()`)
for (let i = 0; i < 14; i++) {
  await sleep(200)
  const s = await page.eval(`JSON.stringify({ hit: document.querySelectorAll('.msg[data-hit]').length,
     pane: !!document.querySelector('.cp-search-pane'), st: (document.querySelector('.cp-body')||{}).scrollTop,
     log: (window.__LOG||[]).slice(-3) })`)
  process.stdout.write(i + ':' + s + '  ')
}
console.log('\nST0 =', await page.eval('window.__ST0'))
console.log('LOG =', await page.eval('JSON.stringify(window.__LOG)'))
console.log('ERR =', await page.eval('JSON.stringify(window.__ERR)'), '| page.errors =', JSON.stringify(page.errors || []))
await b.close()
