// v707 生产冒烟：整站加载 + 员工档案 chunk 能否真正被 ESM 解析加载
const puppeteer = require('puppeteer-core')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const BASE = 'https://hergent.cn'
const CHUNK = process.argv[2] || '/assets/Archive-BFdEx5vQ.js'

;(async () => {
  const b = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  const p = await b.newPage()
  await p.setViewport({ width: 1440, height: 900 })
  const errs = []
  p.on('pageerror', e => errs.push('pageerror: ' + String(e).slice(0, 300)))
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)) })
  p.on('requestfailed', r => errs.push('reqfail: ' + r.url().slice(-70)))

  await p.goto(BASE + '/?cb=' + Date.now(), { waitUntil: 'networkidle2', timeout: 60000 })
  const build = await p.evaluate(() => window.__HG_BUILD__ || '(未定义)')
  console.log('构建号:', build)

  // 动态 import 目标 chunk：能 import 成功 = 它的所有依赖（Icon/apiBlob/...）路径正确、
  // 且没有顶层执行期错误；返回 default 是否为组件对象可进一步确认模板编译产物完好。
  const r = await p.evaluate(async (url) => {
    try {
      const m = await import(url)
      const def = m.default
      return {
        ok: true,
        keys: Object.keys(m),
        hasDefault: !!def,
        defName: def ? (def.name || def.__name || '(无名)') : null,
        looksLikeComponent: !!(def && (def.setup || def.render || def.__name || def.name)),
      }
    } catch (e) {
      return { ok: false, err: String(e).slice(0, 400) }
    }
  }, CHUNK)
  console.log('chunk import:', JSON.stringify(r, null, 2))
  console.log('页面错误:', errs.length ? JSON.stringify(errs, null, 2) : '无')
  await b.close()
  process.exit(r.ok && errs.length === 0 ? 0 : 1)
})()
