const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v903 追证：自绘浮层**自身**的尺寸分布 —— min-width:240 是否把短文案也撑成大空框。
   纯只读。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = process.env.BASE || 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.goto(BASE + '/#/login', 6000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(11000)
await page.eval(`(function(){const sel=document.querySelector('select');const o=[...sel.options].find(x=>(x.textContent||'').indexOf('11月14日')>=0);const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;set.call(sel,o.value);sel.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`)
await sleep(9000)

const out = await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const vp = document.querySelector('.cross-viewport')
  if (vp) vp.scrollLeft = vp.scrollWidth
  await sleep(300)
  const cells = [...document.querySelectorAll('.cross-viewport tbody .pt-xm')]
  const rows = []
  for (const c of cells.slice(0, 30)) {
    c.dispatchEvent(new MouseEvent('mouseenter'))
    await sleep(120)
    const p = document.querySelector('.tip-portal')
    if (!p) { c.dispatchEvent(new MouseEvent('mouseleave')); continue }
    const r = p.getBoundingClientRect()
    const t = p.innerText.replace(/\\s+/g, ' ').trim()
    rows.push({ 字: t.length, 行: p.querySelectorAll('i').length, 宽: Math.round(r.width), 高: Math.round(r.height),
                首句: t.slice(0, 34) })
    c.dispatchEvent(new MouseEvent('mouseleave'))
    await sleep(60)
  }
  const widths = [...new Set(rows.map(r => r.宽))]
  return { 样本数: rows.length, 出现的宽度: widths, 明细: rows }
})()`)
console.log(JSON.stringify({ 样本数: out.样本数, 出现的宽度: out.出现的宽度 }, null, 1))
for (const r of out.明细 || []) console.log(`${String(r.字).padStart(3)}字 ${r.行}行  ${String(r.宽).padStart(3)}×${String(r.高).padStart(3)}  「${r.首句}」`)
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 200))
await br.close()
