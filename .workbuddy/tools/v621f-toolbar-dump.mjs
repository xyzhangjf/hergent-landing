// v621f：逐个量工具栏子控件真实宽度，为「1440 及以下工具栏折行」找可压缩项
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = 'mptestsp', PASS = 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const log = (...a) => console.log(...a)

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_DUMP = `(()=>{
  const tb = document.querySelector('.toolbar')
  if (!tb) return JSON.stringify({ err:'no toolbar; cards=' + JSON.stringify([...document.querySelectorAll('.card')].slice(0,6).map(e=>String(e.className.baseVal!==undefined?e.className.baseVal:e.className))) + ' url=' + location.hash })
  const R = e => { const r = e.getBoundingClientRect(); return { x:Math.round(r.x), w:Math.round(r.width*10)/10, y:Math.round(r.top) } }
  const tr = tb.getBoundingClientRect()
  const out = { avail: Math.round(tr.width), h: Math.round(tb.getBoundingClientRect().height), items: [] }
  const walk = (parent, depth) => {
    for (const c of parent.children) {
      const r = R(c)
      const cls = (c.className && c.className.baseVal !== undefined ? c.className.baseVal : c.className) || ''
      const txt = (c.innerText||'').trim().replace(/\\s+/g,' ').slice(0,18)
      out.items.push({ d: depth, tag: c.tagName.toLowerCase(), cls: String(cls).slice(0,40), w: r.w, x: r.x, y: r.y, txt })
      if (depth < 1 && c.children.length && !/btn|tb-sep/.test(String(cls))) walk(c, depth+1)
    }
  }
  walk(tb, 0)
  const total = out.items.filter(i=>i.d===0).reduce((s,i)=>s+i.w,0)
  out.topTotal = Math.round(total*10)/10
  out.gap = parseFloat(getComputedStyle(tb).gap) || 0
  out.topCount = out.items.filter(i=>i.d===0).length
  out.realNeed = Math.round((total + out.gap*(out.topCount-1))*10)/10
  return JSON.stringify(out)
})()`

const page = await (await launch({})).newPage()
await page.enable()
await page.goto(BASE, 2500)
log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
await page.goto(BASE + '/#/forecast', 2500)
await page.raw.send('Page.reload', {})
await sleep(12000)

for (const w of [1600, 1512, 1440, 1366, 1280]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 913, deviceScaleFactor: 1, mobile: false })
  await sleep(800)
  const d = JSON.parse(await page.eval(JS_DUMP))
  if (d.err) { log('ERR', d.err); break }
  log(`\n== vw=${w}  toolbar avail=${d.avail} need=${d.realNeed} (含 gap)  h=${d.h}  ${d.realNeed<=d.avail?'单行✅':'折行❌ 差 '+(d.realNeed-d.avail)}`)
  for (const i of d.items) {
    if (i.d === 0) log(`   [组] ${i.cls}  w=${i.w} x=${i.x}`)
  }
  log('   -- 组内明细 --')
  for (const i of d.items) {
    if (i.d === 1) log(`      ${i.tag}.${i.cls} w=${i.w} x=${i.x} «${i.txt}»`)
  }
}
await page.raw.send('Target.closeTarget', { targetId: page.targetId }).catch(()=>{})