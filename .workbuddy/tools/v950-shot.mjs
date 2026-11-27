#!/usr/bin/env node
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v950 截图：查看态 / 改单态 的「取整」控件对比（裁到工具行） */
import { launch } from './lib/cdp-lite.mjs'
const BASE = process.env.BASE || 'http://127.0.0.1:8802'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1680, height: 950, deviceScaleFactor: 2, mobile: false })
await page.goto(`${BASE}/#/login`, 12000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json();localStorage.setItem('hg_token',(j&&j.data&&j.data.token)||(j&&j.token));localStorage.setItem('hergent.forecast.roundDir','down');return 1})()`)
await page.goto(`${BASE}/#/forecast`, 18000)
await sleep(3500)

async function clipShot(file) {
  const r = await page.eval(`(()=>{
    const el=[...document.querySelectorAll('.rd-trigger')].find(e=>e.offsetParent!==null)
    if(!el) return null
    const row=el.closest('.grid-ctl-row')||el.parentElement
    const b=row.getBoundingClientRect(); const t=el.getBoundingClientRect()
    return {row:{x:b.x,y:b.y,w:b.width,h:b.height}, btn:{x:t.x,y:t.y,w:t.width,h:t.height}}
  })()`)
  if (!r) { console.log('找不到控件'); return null }
  const pad = 8
  await page.screenshot(file, { clip: {
    x: Math.max(0, Math.round(r.btn.x - 240)), y: Math.max(0, Math.round(r.btn.y - pad)),
    width: 520, height: Math.round(r.btn.h + pad * 2), scale: 2 } })
  console.log('saved', file, JSON.stringify(r))
  return r
}

await clipShot('/tmp/rd-ro.png')

await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(e=>e.offsetParent!==null&&/^改\\s*单$/.test((e.innerText||'').trim()));if(b)b.click();return !!b})()`)
await sleep(4500)
await clipShot('/tmp/rd-ed.png')
console.log('页面报错:', page.errors.length ? page.errors.slice(0,3) : '无')
await br.close()
