// v708：诊断——量 select 的父容器、computed flex-basis、媒体查询是否命中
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
  const info = await p.evaluate(() => {
    const sels = [...document.querySelectorAll('select.acc-role')].filter(x => x.offsetParent)
    return sels.map(s => {
      const cs = getComputedStyle(s)
      const par = s.parentElement
      const pcs = getComputedStyle(par)
      return {
        parentClass: par.className,
        parentTag: par.tagName,
        parentW: Math.round(par.getBoundingClientRect().width),
        parentWrap: pcs.flexWrap,
        w: Math.round(s.getBoundingClientRect().width),
        flex: cs.flex,
        flexBasis: cs.flexBasis,
        attr: [...s.attributes].map(a => a.name).filter(n => n.startsWith('data-v')),
        scopeOfParent: [...par.attributes].map(a => a.name).filter(n => n.startsWith('data-v')),
      }
    })
  })
  console.log(JSON.stringify(info, null, 2))
  console.log('视口宽:', await p.evaluate(() => innerWidth))
  // 找出包含「flex:1 1 100%」的样式表是否被应用
  const sheets = await p.evaluate(() => {
    const out = []
    for (const sh of document.styleSheets) {
      let rules
      try { rules = sh.cssRules } catch { continue }
      if (!rules) continue
      for (const r of rules) {
        if (r.type === CSSRule.MEDIA_RULE && r.conditionText.includes('768')) {
          for (const rr of r.cssRules) {
            if (rr.selectorText && rr.selectorText.includes('df-acc-row') && rr.style.flex) {
              out.push({ sheet: sh.href ? sh.href.split('/').pop() : '(inline)', sel: rr.selectorText, flex: rr.style.flex })
            }
          }
        }
      }
    }
    return out
  })
  console.log('媒体查询里的 df-acc-row 规则:', JSON.stringify(sheets))
  // 判定该规则是否 match 到 select
  const matched = await p.evaluate(() => {
    const s = [...document.querySelectorAll('select.acc-role')].filter(x => x.offsetParent)[0]
    if (!s) return 'no select'
    const out = []
    for (const sh of document.styleSheets) {
      let rules
      try { rules = sh.cssRules } catch { continue }
      if (!rules) continue
      for (const r of rules) {
        if (r.type === CSSRule.MEDIA_RULE) {
          for (const rr of r.cssRules) {
            if (rr.selectorText && rr.selectorText.includes('df-acc-row') && rr.style.flex) {
              try { out.push({ sel: rr.selectorText, matches: s.matches(rr.selectorText) }) } catch (e) { out.push({ sel: rr.selectorText, err: String(e) }) }
            }
          }
        }
      }
    }
    return out
  })
  console.log('selector 是否命中该 select:', JSON.stringify(matched))
  await b.close()
})()
