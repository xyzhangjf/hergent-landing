/**
 * v711-extra.mjs —— 补扫：AI 副驾抽屉 + 375px 窄屏
 *
 * 为什么单列：副驾是独立抽屉（DOM 结构复杂），窄屏是用户上一轮亲自发现问题的场景（v708）。
 */
import { launch } from './lib/cdp-lite.mjs'
const TOKEN = process.env.HG_TOKEN
const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))

const SCAN = `(() => {
  const items = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  let tn
  while ((tn = walker.nextNode())) {
    const t = (tn.nodeValue || '').trim(); if (!t) continue
    const el = tn.parentElement; if (!el) continue
    if (['SCRIPT','STYLE','NOSCRIPT','TITLE','OPTION'].includes(el.tagName)) continue
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    const op = parseFloat(cs.opacity); if (!isNaN(op) && op < 0.05) continue
    let r; try { r = document.createRange(); r.selectNodeContents(tn) } catch { continue }
    const rs = r.getClientRects(); if (!rs.length) continue
    const rect = rs[0]; if (rect.width < 2 || rect.height < 4) continue
    if (rect.bottom < -4 || rect.top > innerHeight + 4 || rect.right < -4 || rect.left > innerWidth + 4) continue
    items.push({ t: t.slice(0, 22), fs: Math.round(parseFloat(cs.fontSize)*100)/100, lh: cs.lineHeight,
      top: +rect.top.toFixed(2), bot: +rect.bottom.toFixed(2), cy: +((rect.top+rect.bottom)/2).toFixed(2),
      left: Math.round(rect.left), right: Math.round(rect.right), el,
      path: (() => { const b=[]; let n=el,d=0; while(n&&n!==document.body&&d<4){let s=n.tagName.toLowerCase()
        const c=(n.className&&typeof n.className==='string')?n.className.trim().split(/\\s+/).filter(Boolean).slice(0,2):[]
        if(c.length)s+='.'+c.join('.'); b.unshift(s); n=n.parentElement; d++} return b.join('>') })() })
  }
  function lcaDepth(a,b){const A=[];let n=a,d=0;while(n&&d<12){A.push(n);n=n.parentElement;d++}
    let m=b,db=0;while(m&&db<12){const i=A.indexOf(m);if(i>=0)return{node:m,da:i,db};m=m.parentElement;db++}return null}
  const mis=[];const seen=new Set()
  for(let i=0;i<items.length;i++)for(let j=i+1;j<items.length;j++){
    const a=items[i],b=items[j]
    if(a.fs!==b.fs)continue
    if(Math.abs(a.cy-b.cy)>2)continue
    const ov=Math.min(a.bot,b.bot)-Math.max(a.top,b.top)
    if(ov<Math.min(a.bot-a.top,b.bot-b.top)*0.6)continue
    const gap=Math.max(0,Math.max(a.left,b.left)-Math.min(a.right,b.right))
    if(gap>240)continue
    const L=lcaDepth(a.el,b.el); if(!L||L.da>3||L.db>3)continue
    if(L.node.getBoundingClientRect().width>700)continue
    const d=+Math.abs(a.top-b.top).toFixed(2); if(d<0.4)continue
    const k=a.path+'|'+b.path+'|'+d; if(seen.has(k))continue; seen.add(k)
    mis.push({d,a:a.t,b:b.t,pa:a.path,pb:b.path})
  }
  const icons=[]
  document.querySelectorAll('svg.ico').forEach(sv=>{
    const sr=sv.getBoundingClientRect()
    if(sr.width<5||sr.width>44||sr.bottom<0||sr.top>innerHeight)return
    const ic=(sr.top+sr.bottom)/2
    const par=sv.parentElement; if(!par)return
    const w=document.createTreeWalker(par,NodeFilter.SHOW_TEXT);let t,best=null
    while((t=w.nextNode())){const txt=(t.nodeValue||'').trim();if(!txt)continue
      const g=document.createRange();g.selectNodeContents(t);const rs=g.getClientRects();if(!rs.length)continue
      const r=rs[0];if(Math.abs((r.top+r.bottom)/2-ic)>8)continue
      best={txt:txt.slice(0,16),d:+Math.abs((r.top+r.bottom)/2-ic).toFixed(2)};break}
    if(best&&best.d>0.8)icons.push({...best,p:(par.className||par.tagName).toString().slice(0,30)})
  })
  /* 横向溢出检查（窄屏专用） */
  const ovf = []
  document.querySelectorAll('*').forEach(e=>{
    const cs=getComputedStyle(e); if(cs.display==='none'||cs.position==='fixed')return
    const r=e.getBoundingClientRect(); if(r.width<10||r.height<4)return
    if(r.right>innerWidth+2 && r.left<innerWidth) ovf.push((e.className||e.tagName).toString().slice(0,28)+' right='+Math.round(r.right))
  })
  return { total: items.length, mis, icons, ovf: [...new Set(ovf)].slice(0,6) }
})()`

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable(); await page.raw.send('Network.enable')
await page.goto(BASE + '/login', 3200)
for (const c of [{ name: 'erp_token', value: TOKEN, httpOnly: true }, { name: 'hergent_auth', value: '1' }, { name: 'csrf_token', value: 'x' }, { name: 'hergent_tenant', value: '1' }])
  await page.raw.send('Network.setCookie', { ...c, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' })
const clickAt = async (x, y) => {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
}
const dump = r => {
  r.mis.slice(0, 8).forEach(x => console.log(`     [文字] Δ${x.d}px 「${x.a}」vs「${x.b}」\n            ${x.pa}\n            ${x.pb}`))
  r.icons.slice(0, 8).forEach(x => console.log(`     [图标] Δ${x.d}px 「${x.txt}」@${x.p}`))
  if (r.ovf.length) console.log(`     [溢出] ${r.ovf.join(' | ')}`)
}

/* ---------- A. 副驾抽屉（1440） ---------- */
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto(BASE + '/#/workbench', 6000)
let n0 = await page.eval('document.getElementsByTagName("*").length')
const cp = await page.eval(`(() => { const e = document.querySelector('.tb-copilot'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left+r.width/2, y: r.top+r.height/2 } })()`)
if (cp) await clickAt(cp.x, cp.y)
await sleep(2000)
const n1 = await page.eval('document.getElementsByTagName("*").length')
console.log(`\n########## A. AI 副驾抽屉 ##########`)
console.log(`  节点 ${n0} → ${n1}（${n1 > n0 ? '已打开' : '⚠️ 未打开'}）`)
console.log('  报错:', (page.errors || []).length ? page.errors.slice(0, 2) : '无')
const ra = await page.eval(SCAN)
console.log(`  文本 ${ra.total} · 文字错位 ${ra.mis.length} · 图标偏移 ${ra.icons.length}`)
if (ra.mis.length || ra.icons.length) dump(ra); else console.log('  ✅ 无问题')

/* ---------- B. 375px 窄屏 ---------- */
const MOBILE = [['经营工作台', '/#/workbench'], ['预报订单', '/#/forecast'], ['员工档案', '/#/archive/employees'], ['采购单列表', '/#/inventory/purchase'], ['设置', '/#/settings'], ['毛利分析', '/#/reports/gross-profit']]
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true })
for (const [name, p] of MOBILE) {
  await page.goto(BASE + p, 5200); await sleep(1000)
  const r = await page.eval(SCAN)
  const n = r.mis.length + r.icons.length
  console.log(`\n########## B. 375px ${name} ##########`)
  console.log(`  文本 ${r.total} · 文字错位 ${r.mis.length} · 图标偏移 ${r.icons.length} · 横向溢出 ${r.ovf.length}`)
  if (n || r.ovf.length) dump(r); else console.log('  ✅ 无问题')
}

await b.close()
