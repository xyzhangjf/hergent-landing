const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v948 诊断：① 全局 focusin 规则为何没全选 ② 客户列改名框为何没吃进输入 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const BASE = process.env.BASE || 'http://127.0.0.1:8801'
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1680, height: 950, deviceScaleFactor: 1, mobile: false })
await page.goto(`${BASE}/#/login`, 6000)
await page.eval(`(async()=>{
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const t=(j&&j.data&&j.data.token)||(j&&j.token); if(t) localStorage.setItem('hg_token',t); return !!t
})()`)
await page.goto(`${BASE}/?t=d${Date.now()}#/forecast`, 8000)
await sleep(6500)

// A. 产物里到底有没有那段代码
console.log('bundle 含 focusin:', await page.eval(`[...document.querySelectorAll('script[src]')].map(x=>x.src).join(',')`))
const has = await page.eval(`(async()=>{
  const src=[...document.querySelectorAll('script[src]')].map(x=>x.src).find(x=>/index-/.test(x))
  const t=await (await fetch(src)).text()
  return {focusin: t.includes("'focusin'") || t.includes('"focusin"'), crossTbl: t.includes('.cross-tbl'), selectCall: t.includes('select()')}
})()`)
console.log('产物特征:', JSON.stringify(has))

// B. 合成一个 td 数字框，手动 focus 后看 activeElement 与选区；再手动派发 focusin 看差别
const r1 = await page.eval(`(()=>{
  const host=document.createElement('div')
  host.style.cssText='position:fixed;left:20px;top:20px;z-index:99999;background:#fff;padding:6px'
  host.innerHTML='<table><tbody><tr><td><input id="syn1" inputmode="numeric" value="12"></td></tr></tbody></table>'
  document.body.appendChild(host)
  const el=document.getElementById('syn1')
  const seen={}
  document.addEventListener('focusin', ()=>{ seen.focusin=(seen.focusin||0)+1 }, true)
  el.focus()
  const a=document.activeElement
  return {tag:a.tagName, id:a.id, isSyn:a===el, s:el.selectionStart, e:el.selectionEnd, len:el.value.length, seen}
})()`)
console.log('B 合成聚焦:', JSON.stringify(r1))

// C. 几毫秒后再读一次（排除"focus 之后浏览器又重设选区"）
await sleep(300)
console.log('C 300ms 后:', JSON.stringify(await page.eval(`(()=>{const el=document.getElementById('syn1');const a=document.activeElement;return {active:a.id||a.tagName, value:el.value, s:el.selectionStart, e:el.selectionEnd}})()`)))

// D. 手动调一次 select 作为对照
console.log('D 手动 select:', JSON.stringify(await page.eval(`(()=>{const el=document.getElementById('syn1');el.select();return {s:el.selectionStart,e:el.selectionEnd}})()`)))

// E. 客户列表头改名框：进改单态后看它能否聚焦
await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.offsetHeight>0&&x.innerText.trim()==='改单');if(b)b.click();return !!b})()`)
await sleep(7000)
const e1 = await page.eval(`(()=>{
  const el=document.querySelector('th .cell-cust'); if(!el) return {ok:false}
  el.scrollIntoView({block:'center'})
  const r=el.getBoundingClientRect()
  const hit=document.elementFromPoint(Math.round(r.left+r.width/2), Math.round(r.top+r.height/2))
  el.focus()
  const a=document.activeElement
  return {ok:true, rect:{x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)},
          hitTag:hit&&hit.tagName, hitCls:hit&&hit.className, activeTag:a.tagName, activeIsIt:a===el,
          value:el.value, s:el.selectionStart, e:el.selectionEnd}
})()`)
console.log('E 改名框:', JSON.stringify(e1))
await br.close()
