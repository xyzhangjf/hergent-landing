// v707：375px 窄屏验证（栅格单列 + 附件区不横向溢出）
const puppeteer = require('puppeteer-core')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const BASE = 'https://hergent.cn'
const TOKEN = process.env.HG_TOKEN || ''
const sleep = ms => new Promise(r => setTimeout(r, ms))
const FAIL = []
const check = (l, c, e = '') => { console.log((c ? '  ✅ ' : '  ❌ ') + l + (e ? '  ' + e : '')); if (!c) FAIL.push(l) }

;(async () => {
  const b = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  const p = await b.newPage()
  await p.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true })
  const ck = (n, v, ex = {}) => ({ name: n, value: v, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax', ...ex })
  await p.setCookie(ck('erp_token', TOKEN, { httpOnly: true }), ck('hergent_auth', '1'),
    ck('csrf_token', 'm' + Date.now()), ck('hergent_tenant', '1'))
  await p.goto(BASE + '/#/archive/employees', { waitUntil: 'networkidle2', timeout: 60000 })
  await sleep(2800)
  const opened = await p.evaluate(() => {
    const btns = [...document.querySelectorAll('button,a')]
      .filter(x => x.offsetParent !== null && /^编辑$/.test(x.textContent.trim()))
    if (btns.length) { btns[0].click(); return true }
    return false
  })
  check('窄屏下能打开编辑弹窗', opened)
  await sleep(1500)

  const m = await p.evaluate(() => {
    const box = document.querySelector('.df-edit-body')
    if (!box) return { found: false }
    const grid = box.querySelector('.df-edit-grid')
    const gs = grid ? getComputedStyle(grid).gridTemplateColumns : ''
    // 弹窗内的滚动容器
    let sc = box.parentElement
    while (sc && sc.scrollHeight <= sc.clientHeight + 4) sc = sc.parentElement
    if (sc) sc.scrollTop = sc.scrollHeight
    const att = document.querySelector('.cf-attach')
    return {
      found: true,
      gridCols: gs,
      attOverflow: att ? att.scrollWidth - att.clientWidth : null,
      docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  check('弹窗在窄屏可渲染', m.found)
  if (m.found) {
    // 单列判定：grid-template-columns 只应有一个轨道值
    const tracks = String(m.gridCols).trim().split(/\s+/).filter(Boolean)
    check('栅格退化为单列', tracks.length === 1, 'grid-template-columns=' + m.gridCols)
    check('附件区无横向溢出', m.attOverflow === null || m.attOverflow <= 1, 'overflow=' + m.attOverflow)
    check('页面无横向溢出', m.docOverflow <= 1, 'doc overflow=' + m.docOverflow)
  }
  await sleep(500)
  await p.screenshot({ path: '/tmp/v707-mobile.png' })
  console.log('截图: /tmp/v707-mobile.png')
  await b.close()
  console.log('\n' + (FAIL.length ? 'RESULT: FAIL ' + JSON.stringify(FAIL) : 'RESULT: ALL PASS'))
  process.exit(FAIL.length ? 1 : 0)
})()
