const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v911f 冒烟：删图标后各下拉触发器仍可正常展开（只读，不点任何写操作） */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE='https://hergent.cn'
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const br=await launch({headless:true}); const page=await br.newPage(); await page.enable()
await page.raw.send('Network.setCacheDisabled',{cacheDisabled:true})
await page.raw.send('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false})
await page.raw.send('Emulation.setFocusEmulationEnabled',{enabled:true}).catch(()=>{})
await page.goto(BASE+'/#/login',7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE+'/#/forecast',8000); await sleep(12000)
await page.eval(`(function(){const sel=document.querySelector('.sel-period');if(!sel)return 0;const o=[...sel.options].find(x=>(x.textContent||'').indexOf('11月16日')>=0);if(!o)return 0;const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;set.call(sel,o.value);sel.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`)
await sleep(11000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)

const probe = async (label, openFn, checkSel) => {
  await page.eval(`(function(){document.querySelectorAll('.pop-overlay').forEach(e=>e.click());return 1})()`)
  await sleep(400)
  const opened = await page.eval(openFn)
  await sleep(900)
  const panel = await page.eval(`(function(){
    const p=document.querySelector('${checkSel}')
    if(!p) return {ok:false}
    const r=p.getBoundingClientRect()
    const items=[...p.querySelectorAll('button')].map(b=>{
      const c=b.cloneNode(true); c.querySelectorAll('svg').forEach(e=>e.remove())
      return (c.textContent||'').replace(/\\s+/g,' ').trim().slice(0,16)
    }).filter(Boolean)
    return {ok:r.width>0, w:Math.round(r.width), h:Math.round(r.height), items}
  })()`)
  console.log(`  ${label}: 触发=${opened} 面板=${panel.ok?'✓ '+panel.w+'×'+panel.h:'✗'} 项=${(panel.items||[]).join(' | ')}`)
}

console.log('下拉冒烟（删图标后触发器仍可用）:')
await probe('导出', `(function(){const b=[...document.querySelectorAll('.tb-data button')].find(x=>(x.textContent||'').indexOf('导出')>=0);if(!b)return 'no';b.click();return 'ok'})()`, '.tb-pop-panel')
await probe('品牌', `(function(){const b=[...document.querySelectorAll('.grid-ctl-row button')].find(x=>(x.textContent||'').indexOf('品牌')===0);if(!b)return 'no';b.click();return 'ok'})()`, '.brand-pop')
await probe('到货周期', `(function(){const b=[...document.querySelectorAll('.grid-ctl-row button')].find(x=>(x.textContent||'').indexOf('到货周期')>=0);if(!b)return 'no';b.click();return 'ok'})()`, '.cycle-pop')
await probe('复制报单', `(function(){const b=[...document.querySelectorAll('.grid-ctl-row button')].find(x=>(x.textContent||'').indexOf('复制报单')>=0);if(!b)return 'no';b.click();return 'ok'})()`, '.copy-pop')

/* 编辑态：批量操作 / 新增客户列 / 补录商品 */
await page.eval(`(function(){document.querySelectorAll('.pop-overlay').forEach(e=>e.click());const b=[...document.querySelectorAll('.card.toolbar button')].find(x=>(x.textContent||'').trim().indexOf('改单')===0);if(b)b.click();return 1})()`)
await sleep(9000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await probe('批量操作', `(function(){const b=[...document.querySelectorAll('.grid-ctl-row button')].find(x=>(x.textContent||'').indexOf('批量操作')>=0);if(!b)return 'no';b.click();return 'ok'})()`, '.batch-pop')
await probe('新增客户列', `(function(){const b=[...document.querySelectorAll('.grid-ctl-row button')].find(x=>(x.textContent||'').indexOf('新增客户列')>=0);if(!b)return 'no';b.click();return 'ok'})()`, '.tb-pop-panel')
await probe('工具箱', `(function(){const b=[...document.querySelectorAll('.tb-act button')].find(x=>(x.textContent||'').trim().indexOf('工具箱')>=0);if(!b)return 'no';b.click();return 'ok'})()`, '.tb-pop-panel')

console.log('\n补录商品按钮可点性:', await page.eval(`(function(){
  const b=[...document.querySelectorAll('.tb-edit-group button')].find(x=>(x.textContent||'').trim()==='补录商品')
  if(!b) return 'no-btn'
  const r=b.getBoundingClientRect()
  const el=document.elementFromPoint(r.x+r.width/2, r.y+r.height/2)
  return {可点: b===el||b.contains(el), 宽:Math.round(r.width), 文字:b.textContent.trim()}
})()`).then(JSON.stringify))

await br.close?.(); process.exit(0)
