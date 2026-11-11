// v707：只截「绩效与附件」+ 附件区的视觉（滚到底部）
const puppeteer = require('puppeteer-core')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const BASE = 'https://hergent.cn'
const TOKEN = process.env.HG_TOKEN || ''
const sleep = ms => new Promise(r => setTimeout(r, ms))

;(async () => {
  const b = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  const p = await b.newPage()
  await p.setViewport({ width: 1440, height: 1000 })
  const ck = (name, value, extra = {}) => ({
    name, value, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax', ...extra,
  })
  await p.setCookie(
    ck('erp_token', TOKEN, { httpOnly: true }), ck('hergent_auth', '1'),
    ck('csrf_token', 'shot' + Date.now()), ck('hergent_tenant', '1'),
  )
  await p.goto(BASE + '/#/archive/employees', { waitUntil: 'networkidle2', timeout: 60000 })
  await sleep(2600)
  await p.evaluate(() => {
    const btns = [...document.querySelectorAll('button,a')]
      .filter(x => x.offsetParent !== null && /^编辑$/.test(x.textContent.trim()))
    if (btns.length) btns[0].click()
  })
  await sleep(1600)
  // 滚到弹窗底部
  await p.evaluate(() => {
    const box = document.querySelector('.df-edit-body')
    if (box) {
      let el = box.parentElement
      while (el && el.scrollHeight <= el.clientHeight + 4) el = el.parentElement
      if (el) el.scrollTop = el.scrollHeight
      else box.scrollIntoView({ block: 'end' })
    }
  })
  await sleep(800)
  await p.screenshot({ path: '/tmp/v707-edit-bottom.png' })
  console.log('已截图 /tmp/v707-edit-bottom.png')
  await b.close()
})()
