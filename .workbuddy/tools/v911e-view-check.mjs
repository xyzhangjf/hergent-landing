const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v911e 查看态主工具栏高度（三视口），确认改图标没有把主栏顶折 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync } from 'node:fs'
const BASE='https://hergent.cn'; const OUT='/tmp/v911'; mkdirSync(OUT,{recursive:true})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const br=await launch({headless:true}); const page=await br.newPage(); await page.enable()
await page.raw.send('Network.setCacheDisabled',{cacheDisabled:true})
await page.raw.send('Emulation.setFocusEmulationEnabled',{enabled:true}).catch(()=>{})
await page.goto(BASE+'/#/login',7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE+'/#/forecast',8000); await sleep(12000)
await page.eval(`(function(){const sel=document.querySelector('.sel-period');if(!sel)return 0;const o=[...sel.options].find(x=>(x.textContent||'').indexOf('11月16日')>=0);if(!o)return 0;const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;set.call(sel,o.value);sel.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`)
await sleep(11000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)

console.log('模式:', await page.eval(`(function(){
  return {编辑组: !!document.querySelector('.tb-edit-group'), 提示: (document.querySelector('.save-state')||{}).textContent||''}
})()`).then(JSON.stringify))

for (const vw of [1920,1600,1536,1440,1366,1280]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride',{width:vw,height:1000,deviceScaleFactor:1,mobile:false})
  await sleep(1400)
  const h=await page.eval(`(function(){
    const tb=document.querySelector('.card.toolbar'), gr=document.querySelector('.grid-ctl-row')
    const rows=(el)=>{ if(!el) return 0
      const kids=[...el.children].filter(c=>c.getBoundingClientRect().width>0)
      const tops=new Set(kids.map(c=>Math.round(c.getBoundingClientRect().top)))
      return tops.size }
    return {主栏高: tb?Math.round(tb.getBoundingClientRect().height):0, 主栏行数: rows(tb),
            表体行高: gr?Math.round(gr.getBoundingClientRect().height):0, 表体行数: rows(gr)}
  })()`)
  console.log(`  ${vw}: 主栏 ${h.主栏高}px/${h.主栏行数}行  表体行 ${h.表体行高}px/${h.表体行数}行`)
}
await page.raw.send('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false})
await sleep(1400)
const r=await page.eval(`(function(){
  const tb=document.querySelector('.card.toolbar'), gr=document.querySelector('.grid-ctl-row')
  const a=tb.getBoundingClientRect(), b=gr.getBoundingClientRect()
  return {y:Math.round(a.y-6), h:Math.round(b.bottom-a.y+10)}
})()`)
await page.screenshot(OUT+'/13-live-view-1600.png',{clip:{x:0,y:r.y,width:1600,height:r.h,scale:2}})
console.log('截图: 13-live-view-1600.png')
await br.close?.(); process.exit(0)
