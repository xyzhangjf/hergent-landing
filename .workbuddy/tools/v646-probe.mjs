import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn'
const TOKEN = process.env.HG_TOKEN
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/probe-shots'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const log = (...a) => console.log(...a)

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
const errs = []
page.on?.('Runtime.exceptionThrown', e => errs.push(String(e).slice(0, 160)))

await page.goto(BASE, 3000)
await page.eval(`(() => { localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)}); localStorage.setItem('hergent_v2_tenant','1'); return 'ok' })()`)
await page.goto(BASE, 4500)

// 打开副驾抽屉
await page.eval(`(() => { const b = document.querySelector('.tb-copilot'); if (b) b.click(); return !!b })()`)
await sleep(3500)

// 打开历史会话
const opened = await page.eval(`(() => { const b = document.querySelector('.cp-icon-btn[title="历史会话"]'); if (b) b.click(); return !!b })()`)
await sleep(2500)
log('历史面板打开:', opened)
await page.screenshot(`${OUT}/v646-a-history.png`)

// 读列表
const list = await page.eval(`(() => Array.from(document.querySelectorAll('.cp-hist-item')).map(e => ({
  title: (e.querySelector('.cp-hist-title')||{}).textContent || '',
  meta: (e.querySelector('.cp-hist-meta')||{}).textContent || ''
})))()`)
log('会话条目:', JSON.stringify(list, null, 1))

// 点开企微那条
const clicked = await page.eval(`(() => {
  const items = Array.from(document.querySelectorAll('.cp-hist-item'))
  const t = items.find(e => ((e.querySelector('.cp-hist-title')||{}).textContent||'').includes('企微消息接收确认'))
  if (!t) return 'NOT_FOUND'
  t.click(); return 'OK'
})()`)
log('点击企微会话:', clicked)
await sleep(3000)
await page.screenshot(`${OUT}/v646-b-conv.png`)

// 读气泡
const bubbles = await page.eval(`(() => Array.from(document.querySelectorAll('.msg')).slice(-6).map(e => ({
  role: e.className.replace(/msg\\s*/,'').slice(0,12),
  text: (e.textContent||'').replace(/\\s+/g,' ').trim().slice(0, 60)
})))()`)
log('气泡:', JSON.stringify(bubbles, null, 1))

const hitUser = JSON.stringify(bubbles).includes('我现在在企微给你发信息')
const hitBot = JSON.stringify(bubbles).includes('收到了，通道正常')
log(`\n判定：企微提问=${hitUser ? '✅' : '❌'} 副驾回复=${hitBot ? '✅' : '❌'}`)
log('JS 异常:', errs.length ? JSON.stringify(errs.slice(0, 2)) : '无')
await b.close()
