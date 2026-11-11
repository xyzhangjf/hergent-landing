// v708：只截「角色下拉」那一块，确认箭头 + 省略号的实际观感（不是靠指标推断）
const puppeteer = require('puppeteer-core')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const TOKEN = process.env.HG_TOKEN || ''
const sleep = ms => new Promise(r => setTimeout(r, ms))

;(async () => {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] })
  const p = await b.newPage()
  await p.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true })
  const ck = (n, v, ex = {}) => ({ name: n, value: v, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax', ...ex })
  await p.setCookie(ck('erp_token', TOKEN, { httpOnly: true }), ck('hergent_auth', '1'),
    ck('csrf_token', 'm' + Date.now()), ck('hergent_tenant', '1'))
  await p.goto('https://hergent.cn/#/archive/employees', { waitUntil: 'networkidle2', timeout: 60000 })
  await sleep(2600)
  await p.evaluate(() => {
    const btn = [...document.querySelectorAll('button,a')].filter(x => x.offsetParent && /^编辑$/.test(x.textContent.trim()))[0]
    if (btn) btn.click()
  })
  await sleep(1500)
  // 滚到角色下拉可见，并把它滚到视口中部
  const ok = await p.evaluate(() => {
    const s = [...document.querySelectorAll('select.acc-role')].filter(x => x.offsetParent)[0]
    if (!s) return false
    s.scrollIntoView({ block: 'center' })
    return true
  })
  console.log('定位到角色下拉:', ok)
  await sleep(700)
  // 截视口中部一条（含标签 + 下拉 + 说明）
  await p.screenshot({ path: '/tmp/v708-select.png', clip: { x: 0, y: 200, width: 375, height: 400 } })
  await sleep(200)
  // 顺便量一次滚到底后整页是否仍无溢出
  const m = await p.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    selW: Math.round([...document.querySelectorAll('select.acc-role')].filter(x => x.offsetParent)[0].getBoundingClientRect().width),
  }))
  console.log('量值:', JSON.stringify(m))
  console.log('截图: /tmp/v708-select.png')
  await b.close()
})()
