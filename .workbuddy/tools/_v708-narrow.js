// v708：375px 窄屏回归 —— 顶栏用户名单行 / 无横向溢出 / 天气隐藏 / 角色下拉有箭头+全称
// 判定全用几何量（getBoundingClientRect / getClientRects / computed style），不靠肉眼。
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

  // ── ① 顶栏（未开弹窗前量，弹窗会盖住但不影响顶栏布局）
  const tb = await p.evaluate(() => {
    const el = document.querySelector('.tb-user-name')
    const wrap = document.querySelector('.tb-user')
    const top = document.querySelector('.topbar')
    const wx = document.querySelector('.wx')
    const rects = el ? el.getClientRects().length : -1
    const r = el ? el.getBoundingClientRect() : null
    const lh = el ? parseFloat(getComputedStyle(el).lineHeight) || 0 : 0
    return {
      nameText: el ? el.textContent.trim() : '',
      rects,                                   // 单行 ⇒ 1
      nameH: r ? Math.round(r.height) : -1,
      lineH: Math.round(lh),
      wrapW: wrap ? Math.round(wrap.getBoundingClientRect().width) : -1,
      wrapH: wrap ? Math.round(wrap.getBoundingClientRect().height) : -1,
      topOverflow: top ? top.scrollWidth - top.clientWidth : null,
      wxDisplay: wx ? getComputedStyle(wx).display : '(无 .wx)',
      topbarH: top ? Math.round(top.getBoundingClientRect().height) : -1,
      docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  console.log('\n【顶栏】', JSON.stringify(tb))
  check('用户名确实是「张俊峰」(登录态有效)', tb.nameText === '张俊峰', '实测 ' + tb.nameText)
  check('用户名只占 1 行（不再逐字换行）', tb.rects === 1, 'getClientRects=' + tb.rects)
  check('名字高度 ≈ 单行行高', tb.nameH > 0 && tb.nameH <= tb.lineH + 6, `${tb.nameH} vs lineH ${tb.lineH}`)
  check('用户胶囊高度 = 32（未被撑高）', tb.wrapH > 0 && tb.wrapH <= 34, 'h=' + tb.wrapH)
  check('用户胶囊宽度 ≤ 96', tb.wrapW > 0 && tb.wrapW <= 98, 'w=' + tb.wrapW)
  check('顶栏自身无横向溢出', tb.topOverflow !== null && tb.topOverflow <= 1, 'overflow=' + tb.topOverflow)
  check('页面无横向溢出', tb.docOverflow <= 1, 'doc overflow=' + tb.docOverflow)
  check('窄屏天气已隐藏', tb.wxDisplay === 'none', 'display=' + tb.wxDisplay)

  // ── ② 角色下拉（打开编辑弹窗）
  const opened = await p.evaluate(() => {
    const btns = [...document.querySelectorAll('button,a')]
      .filter(x => x.offsetParent !== null && /^编辑$/.test(x.textContent.trim()))
    if (btns.length) { btns[0].click(); return true }
    return false
  })
  check('能打开编辑弹窗', opened)
  await sleep(1600)

  const sel = await p.evaluate(() => {
    const list = [...document.querySelectorAll('select.acc-role')].filter(x => x.offsetParent !== null)
    if (!list.length) return { found: false, count: 0 }
    const s = list[0]
    const cs = getComputedStyle(s)
    const chosen = s.options[s.selectedIndex]
    return {
      found: true, count: list.length,
      bgImage: (cs.backgroundImage || '').slice(0, 60),
      padRight: cs.paddingRight,
      textOverflow: cs.textOverflow,
      whiteSpace: cs.whiteSpace,
      title: s.getAttribute('title') || '',
      optionText: chosen ? chosen.textContent : '',
      w: Math.round(s.getBoundingClientRect().width),
      h: Math.round(s.getBoundingClientRect().height),
    }
  })
  console.log('\n【角色下拉】', JSON.stringify(sel))
  check('弹窗内找到 .acc-role', sel.found, 'count=' + sel.count)
  if (sel.found) {
    check('补上了自绘下拉箭头（背景 svg）', /svg\+xml|data:image/.test(sel.bgImage), sel.bgImage)
    check('右侧为箭头让位（padding-right ≥ 28）', parseFloat(sel.padRight) >= 28, sel.padRight)
    check('关闭态用省略号而非硬切', sel.textOverflow === 'ellipsis', sel.textOverflow)
    check('title 等于当前选中项全称', sel.title === sel.optionText && !!sel.title,
      `title=${sel.title.slice(0, 18)}… / option=${sel.optionText.slice(0, 18)}…`)
    check('控件高度仍为 36（未被样式改动破坏）', Math.abs(sel.h - 36) <= 1, 'h=' + sel.h)
  }

  // 弹窗内也不能横向溢出
  const dlg = await p.evaluate(() => {
    const box = document.querySelector('.df-edit-body')
    return { docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, hasBody: !!box }
  })
  check('弹窗打开后页面仍无横向溢出', dlg.docOverflow <= 1, 'overflow=' + dlg.docOverflow)

  await sleep(400)
  await p.screenshot({ path: '/tmp/v708-narrow.png' })
  console.log('\n截图: /tmp/v708-narrow.png')
  await b.close()
  console.log('\n' + (FAIL.length ? 'RESULT: FAIL ' + JSON.stringify(FAIL) : 'RESULT: ALL PASS'))
  process.exit(FAIL.length ? 1 : 0)
})()
