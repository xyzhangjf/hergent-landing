const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v912c：换 hash 后的最终复检（只查关键项） */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(13000)
await page.eval(`(function(){const sel=document.querySelector('.sel-period');if(!sel)return 0;const o=[...sel.options].find(x=>(x.textContent||'').indexOf('11月16日')>=0);if(!o)return 0;const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;set.call(sel,o.value);sel.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`)
await sleep(12000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
console.log(await page.eval(`(function(){
  const t=s=>document.querySelectorAll(s).length
  const btn=[...document.querySelectorAll('.card.toolbar button')].map(b=>(b.textContent||'').trim()).filter(Boolean)
  const gr=document.querySelector('.grid-ctl-row')
  const fl=gr?gr.querySelector('.tb-filters'):null
  const first=fl?[...fl.children].filter(c=>c.getBoundingClientRect().width>0)[0]:null
  return {切换器:t('.view-seg-wrap'), 草稿面板:t('.draft-section'), 别名弹窗:t('.al-modal'),
          主栏按钮:btn, 工具行首:(first?(first.textContent||'').trim().slice(0,10):'(空)'),
          网格行:t('.tbl.cross-tbl tbody tr'), 主栏高:Math.round(document.querySelector('.card.toolbar').getBoundingClientRect().height)}
})()`).then(JSON.stringify))
await br.close?.(); process.exit(0)
