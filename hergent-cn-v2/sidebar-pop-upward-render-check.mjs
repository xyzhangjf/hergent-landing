/* v1016 侧栏底部三区弹窗「向上展开」渲染探针 —— 量真实 dist 产物的定位像素。
   判据（本地 dist + mock API + boss 角色，不依赖生产后端）：
     · 三区（数据报表 reports / 档案管理 archive / 系统 system）：
       ① 弹窗只有 bottom、没有 top（fixed 定位，底边锚定 ⇒ 向上生长）；
       ② 弹窗完整落在视口内：top ≥ 8、bottom ≤ vh − 8；
       ③ 底边贴着触发行（差 ≈ 8px，不是向下展开那样顶边贴行）；
       ④ 主体在触发行上方（popup.top < trigger.top）—— 确实"向上展开"；
       ⑤ 不产生页面级纵向滚动条（scrollHeight ≤ clientHeight）。
     · 对照：上半部区（进销存 psi）仍 top 贴行、无 bottom（向下展开，一字未动）。
     · 多视口高度（900 / 768 / 640）复测，验证"兼顾不同屏幕高度"。
   用法：node sidebar-pop-upward-render-check.mjs
*/
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = 8957
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }

function serve () {
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0])
      let f = path.join(DIST, u === '/' ? 'index.html' : u)
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html')
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' })
      fs.createReadStream(f).pipe(res)
    })
    s.listen(PORT, '127.0.0.1', () => resolve(s))
  })
}

let pass = 0, fail = 0
const ok = (c, m) => { c ? (pass++, console.log('  ✅ ' + m)) : (fail++, console.log('  ❌ ' + m)) }

const BOSS = JSON.stringify({ id: 2, username: 'probe', display_name: '弹窗验证',
  role: 'boss', roles: ['boss'], name: '弹窗验证' })

const server = await serve()
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})
const errs = []
const ctx = await browser.newContext({ viewport: { width: 1700, height: 900 } })
await ctx.addInitScript(`;(function(){
  try { document.cookie='hergent_auth=1; path=/'; } catch(e){}
  try {
    localStorage.setItem('hergent_v2_user', ${JSON.stringify(BOSS)});
    localStorage.setItem('hergent_v2_tenant','1');
    localStorage.setItem('hergent_v2_token','probe');
  } catch(e){}
  var f=window.fetch;
  window.fetch=function(a,b){
    var u=(typeof a==='string')?a:((a&&a.url)||'');
    if(String(u).indexOf('/api/')>=0){
      if(String(u).indexOf('permissions')>=0) return Promise.reject(new Error('probe: fail-open'));
      return Promise.resolve(new Response('{}',{status:200,headers:{'Content-Type':'application/json'}}));
    }
    return f.apply(this,arguments);
  };
})();`)

const page = await ctx.newPage()
page.on('pageerror', (e) => errs.push(String(e)))
await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }))

const goto = async () => {
  await page.goto('http://127.0.0.1:' + PORT + '/#/reports/sales-order', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(250)
}

/* 🔴 拆成「点开」与「量」两步，中间 await 一帧：Vue 的 v-if 渲染是异步的，
   同一个 page.evaluate 里 click 后立刻读 DOM 会拿到**上一个区**的旧弹窗
   （第一版就栽在这里：量进销存却读到系统的 bottom，看着像代码错，其实探针错）。 */
const openArea = async (label) => {
  const r = await page.evaluate((lbl) => {
    const btns = [...document.querySelectorAll('.sb-area-btn')]
    const btn = btns.find((x) => (x.textContent || '').trim().indexOf(lbl) >= 0)
    if (!btn) return JSON.stringify({ ok: false, names: btns.map((x) => (x.textContent || '').trim()) })
    const open = btns.find((x) => x.getAttribute('aria-expanded') === 'true')
    if (open && open !== btn) open.click()
    if (btn.getAttribute('aria-expanded') !== 'true') btn.click()
    return JSON.stringify({ ok: true })
  }, label)
  await page.waitForTimeout(120)
  return JSON.parse(r)
}
const measure = async (label) => {
  return page.evaluate((lbl) => {
    const btns = [...document.querySelectorAll('.sb-area-btn')]
    const btn = btns.find((x) => (x.textContent || '').trim().indexOf(lbl) >= 0)
    const pop = document.querySelector('.sb-pop')
    if (!btn || !pop) return JSON.stringify({ ok: false, reason: 'no popup' })
    const pr = pop.getBoundingClientRect()
    const tr = btn.getBoundingClientRect()
    const st = pop.getAttribute('style') || ''
    return JSON.stringify({
      ok: true,
      hasTop: /\btop\s*:/.test(st),
      hasBottom: /\bbottom\s*:/.test(st),
      top: Math.round(pr.top), bottom: Math.round(pr.bottom),
      tTop: Math.round(tr.top), tBottom: Math.round(tr.bottom),
      vh: window.innerHeight,
      scrollH: document.documentElement.scrollHeight,
      clientH: document.documentElement.clientHeight,
      popSH: pop.scrollHeight, popCH: pop.clientHeight,
      cols: pop.querySelectorAll('.sb-pop-col').length,
    })
  }, label)
}
const closeAll = async () => {
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.sb-area-btn')].find((x) => x.getAttribute('aria-expanded') === 'true')
    if (b) b.click()
  })
  await page.waitForTimeout(120)
}

const UP = [
  ['数据报表', '数据报表'],
  ['档案管理', '档案管理'],
  ['系统', '系统'],
]

for (const height of [900, 768, 640]) {
  console.log(`\n── 视口高度 ${height}px ──`)
  await page.setViewportSize({ width: 1700, height })
  await goto()
  const areaNames = await page.locator('.sb-area-btn').allInnerTexts()
  ok(areaNames.some((n) => n.includes('数据报表')) && areaNames.some((n) => n.includes('系统')),
    `H${height} 侧栏职能区渲染出来了（共 ${areaNames.length} 个，boss fail-open）`)

  /* 基线：弹窗关闭时页面本身的 scrollHeight（外壳+顶栏有约 30px 固有溢出，与弹窗无关）。
     判据只看「开弹窗是否让页面变长」，不要求绝对等于视口高度。 */
  await closeAll()
  const baseScroll = await page.evaluate(() => document.documentElement.scrollHeight)

  for (const [label, needle] of UP) {
    const opened = await openArea(needle)
    if (!opened.ok) { ok(false, `H${height} ${label} 未找到按钮：${JSON.stringify(opened.names)}`); continue }
    const m = JSON.parse(await measure(needle))
    if (!m.ok) { ok(false, `H${height} ${label} 弹窗未打开：${m.reason || JSON.stringify(m.names)}`); continue }
    ok(m.hasBottom && !m.hasTop,
      `H${height} ${label} 只写 bottom 不写 top（向上锚定）：bottom=${m.hasBottom} top=${m.hasTop}`)
    ok(m.top >= 7 && m.bottom <= m.vh - 7,
      `H${height} ${label} 完整落在视口内：top=${m.top} ≥8，bottom=${m.bottom} ≤ ${m.vh - 8}`)
    ok(Math.abs(m.bottom - m.tBottom) <= 14,
      `H${height} ${label} 底边贴触发行（差≈8px）：popup.bottom=${m.bottom} vs trigger.bottom=${m.tBottom}`)
    ok(m.top < m.tTop,
      `H${height} ${label} 主体在触发行上方（确实向上展开）：popup.top=${m.top} < trigger.top=${m.tTop}`)
    ok(m.scrollH <= baseScroll + 1,
      `H${height} ${label} 未新增页面级纵向滚动条：scrollH=${m.scrollH} ≤ 基线 ${baseScroll}`)
  }

  /* 对照：上半部区仍向下 */
  const psiOpen = await openArea('进销存')
  const psi = psiOpen.ok ? JSON.parse(await measure('进销存')) : { ok: false }
  if (psi.ok) {
    ok(psi.hasTop && !psi.hasBottom,
      `H${height} 进销存仍 top 贴行、无 bottom（向下展开未动）：top=${psi.hasTop} bottom=${psi.hasBottom}`)
    ok(Math.abs(psi.top - psi.tTop) <= 14,
      `H${height} 进销存顶边贴触发行：popup.top=${psi.top} vs trigger.top=${psi.tTop}`)
  } else {
    ok(false, `H${height} 进销存弹窗未打开`)
  }
}

/* 收尾：确认无 pageerror */
ok(errs.length === 0, `全程无 pageerror${errs.length ? '：' + errs.slice(0, 3).join(' | ') : ''}`)

await browser.close()
server.close()
console.log(`\n══ RESULT: ${pass} 通过 / ${fail} 失败 ══`)
process.exit(fail === 0 ? 0 : 1)
