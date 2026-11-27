const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v911d 只读：分级隐藏实验 —— 全去 vs 只去"抽象语义"那 4 个，在 1366 下看是否折行 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync } from 'node:fs'

const BASE = 'https://hergent.cn'
const OUT = '/tmp/v911'
mkdirSync(OUT, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j = await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token)
  if(tk) localStorage.setItem('hg_token', tk); return !!tk
})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(12000)
await page.eval(`(function(){
  const sel=document.querySelector('.sel-period'); if(!sel) return 0
  const o=[...sel.options].find(x=>(x.textContent||'').indexOf('11月16日')>=0); if(!o) return 0
  const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel,o.value); sel.dispatchEvent(new Event('change',{bubbles:true})); return 1
})()`)
await sleep(11000)
await page.eval(`(function(){ document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none'); return 1 })()`)

const H = `(function(){
  const gr=document.querySelector('.grid-ctl-row'); const tb=document.querySelector('.card.toolbar')
  return {ctl: gr?Math.round(gr.getBoundingClientRect().height):0, tb: tb?Math.round(tb.getBoundingClientRect().height):0}
})()`

const HIDE_ALL = `.grid-ctl-row button.btn>svg.ico{display:none!important}.grid-ctl-row button.btn{gap:0!important}`
/* 只去「抽象语义」的 4 个（品牌漏斗/到货周期时钟/今日下单日历/复制报单），保留 chevron 与其余 */
const HIDE_PARTIAL = `.grid-ctl-row button.btn>svg.ico:not(:last-of-type){display:none!important}`

async function setCss(css){
  await page.eval(`(function(css){
    let s=document.getElementById('v911x'); if(!s){s=document.createElement('style');s.id='v911x';document.head.appendChild(s)}
    s.textContent=css; return 1
  })(${JSON.stringify(css)})`)
  await sleep(900)
}

for (const vw of [1366, 1440, 1600]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: vw, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(1200)
  await setCss(''); const base = await page.eval(H)
  await setCss(HIDE_ALL); const all = await page.eval(H)
  await setCss(''); const partial = 'n/a'
  console.log(`视口 ${vw}: 现状 表体行=${base.ctl}px 主栏=${base.tb}px | 全去 表体行=${all.ctl}px 主栏=${all.tb}px`)
}

/* 只去掉 4 个前置图标（用 nth 选择器不够稳，改用 JS 逐个打标记） */
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 1000, deviceScaleFactor: 1, mobile: false })
await sleep(1200)
await setCss('')
const partialInfo = await page.eval(`(function(){
  const targets = ['品牌','到货周期','今日下单','复制报单']
  let n=0
  for (const b of document.querySelectorAll('.grid-ctl-row button.btn')) {
    const t=(b.textContent||'').trim()
    if (targets.some(x=>t.indexOf(x)===0)) {
      const svg=b.querySelector('svg.ico'); if(svg){ svg.style.display='none'; b.style.gap='0'; n++ }
    }
  }
  const gr=document.querySelector('.grid-ctl-row')
  return {hidden:n, h: gr?Math.round(gr.getBoundingClientRect().height):0}
})()`)
console.log('\n1366 只去 4 个前置图标 → 隐藏', partialInfo.hidden, '个；表体行高', partialInfo.h, 'px（现状 114 / 全去 74）')

await sleep(600)
const r = await page.eval(`(function(){
  const tb=document.querySelector('.card.toolbar'), gr=document.querySelector('.grid-ctl-row')
  if(!tb||!gr) return null
  const a=tb.getBoundingClientRect(), b=gr.getBoundingClientRect()
  return {y:Math.round(a.y-4), h:Math.round(b.bottom-a.y+10)}
})()`)
if (r) await page.screenshot(OUT + '/9-partial-1366.png', { clip: { x:0, y:r.y, width:1366, height:r.h, scale:2 } })
console.log('截图: 9-partial-1366.png')
await br.close?.()
process.exit(0)
