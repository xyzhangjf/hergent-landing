import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn'
const TOKEN = process.env.HG_TOKEN
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.goto(BASE, 3000)
await page.eval(`(() => { localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)}); localStorage.setItem('hergent_v2_tenant','1'); return 'ok' })()`)
await page.goto(BASE, 3000)
await page.eval(`(() => { const b = document.querySelector('.tb-copilot'); if (b) b.click(); return 'ok' })()`)
await sleep(3500)
await page.eval(`(() => { const b = document.querySelector('.cp-icon-btn[title="搜索历史消息"]'); if (b) b.click(); return 'ok' })()`)
await sleep(400)
await page.eval(`(() => {
  const el = document.querySelector('.cp-search-input')
  const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  s.call(el, '平凡'); el.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'
})()`)
await sleep(1500)
// 装上观察器，记录类名出现
await page.eval(`(() => {
  window.__FLASH_LOG = []
  const mo = new MutationObserver(muts => {
    for (const m of muts) {
      if (m.type === 'attributes' && m.attributeName === 'class') {
        const el = m.target
        if (el.classList && el.classList.contains('msg-hit-flash')) window.__FLASH_LOG.push('ADD@' + Date.now())
      }
    }
  })
  const box = document.querySelector('.cp-body')
  mo.observe(box, { subtree: true, attributes: true, attributeFilter: ['class'] })
  window.__MO = mo
  return 'ok'
})()`)
console.log('before enter: msgs=', await page.eval(`document.querySelectorAll('.cp-body .msg').length`))
await page.eval(`(() => { const el = document.querySelector('.cp-search-input'); el.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true, cancelable:true})); return 'ok' })()`)
for (let i = 0; i < 20; i++) {
  await sleep(150)
  const st = await page.eval(`JSON.stringify({ n: document.querySelectorAll('.msg-hit-flash').length, log: (window.__FLASH_LOG||[]).length })`)
  process.stdout.write(i + ':' + st + ' ')
}
console.log('\n--- 事后 ---')
console.log('flash log =', await page.eval(`JSON.stringify(window.__FLASH_LOG || [])`))
console.log('current id =', await page.eval(`(() => { const app=document.querySelector('#app').__vue_app__; const st=app.config.globalProperties.$pinia._s.get('app'); return st.chat.currentId })()`))
console.log('msg 数量 =', await page.eval(`document.querySelectorAll('.cp-body .msg').length`))
console.log('含平凡的气泡数 =', await page.eval(`[...document.querySelectorAll('.cp-body .msg')].filter(x=>x.textContent.includes('平凡')).length`))
console.log('errors =', JSON.stringify((page.errors||[]).slice(0,3)))
await b.close()
