const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v918 线上复检：「取整」下拉
   ① 触发器形态与宽度（对 v895 的 132px 两颗按钮）；
   ② 点开 → 面板出现、不压住触发器、两项文案与选中勾；
   ③ 选「向上」→ 触发器文字变、面板关、toast 出现；再选回「向下」；
   ④ 改单态同样能开（两态共用一份面板）；
   ⑤ 截图留存（触发器特写 + 面板全貌）。
*/
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(14000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)

const T = `(function(){
  const t=document.querySelector('.rd-trigger')
  if(!t) return {err:'no-trigger'}
  const q=t.getBoundingClientRect(), s=getComputedStyle(t)
  return {文字:(t.textContent||'').replace(/\\s+/g,' ').trim(), 宽:Math.round(q.width), 高:Math.round(q.height),
          左:Math.round(q.left), 上:Math.round(q.top), 有下拉箭头:!!t.querySelector('svg'),
          内距:s.paddingLeft+'/'+s.paddingRight, on:t.classList.contains('on')}
})`
console.log('\n① 触发器'); console.log(JSON.stringify(await page.eval(T + '()')))

// 点开
const OPEN = `(function(){const t=document.querySelector('.rd-trigger'); if(!t) return {err:'no-trigger'}; t.click(); return {clicked:true}})()`
await page.eval(OPEN)
await sleep(900)
const P = `(function(){
  const p=document.querySelector('.tb-pop-panel.round-pop')
  const t=document.querySelector('.rd-trigger')
  if(!p) return {err:'no-panel'}
  const r=p.getBoundingClientRect(), tr=t.getBoundingClientRect()
  const cs=getComputedStyle(p)
  const opts=[...p.querySelectorAll('.rd-opt')].map(o=>({
    文字:(o.textContent||'').replace(/\\s+/g,' ').trim(),
    选中:o.classList.contains('on'),
    有勾:!!o.querySelector('svg'),
    字号:getComputedStyle(o.querySelector('.rd-opt-lb')).fontSize
  }))
  return {面板:[Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)],
          定位:cs.position, 层级:cs.zIndex,
          不压触发器: r.top>=tr.bottom-0.5 || r.bottom<=tr.top+0.5,
          与触发器间距: Math.round(r.top-tr.bottom),
          标题:(p.querySelector('.rd-pop-hd')||{}).textContent,
          副题:(p.querySelector('.rd-pop-sub')||{}).textContent,
          选项:opts,
          脚注:(p.querySelector('.rd-pop-tip')||{}).textContent,
          遮罩:!!document.querySelector('.pop-overlay')}
})`
console.log('\n② 面板'); console.log(JSON.stringify(await page.eval(P + '()'), null, 1))
const pr = await page.eval(P + '()')
if (pr.面板) {
  await page.screenshot(`${OUT}/v918-pop-open.png`, { clip: { x: pr.面板[0] - 230, y: pr.面板[1] - 46, width: pr.面板[2] + 250, height: pr.面板[3] + 60, scale: 2 } })
}
await page.eval(`(function(){document.querySelector('.rd-trigger').click(); return 1})()`)
await sleep(600)
const tg = await page.eval(T + '()')
await page.screenshot(`${OUT}/v918-trigger.png`, { clip: { x: tg.左 - 150, y: tg.上 - 6, width: 330, height: 44, scale: 4 } })

// 关闭路径：再点一次触发器 / 点遮罩
await page.eval(`(function(){document.querySelector('.rd-trigger').click(); return 1})()`)
await sleep(700)
console.log('   再点触发器后（应变关）:', JSON.stringify(await page.eval(`(function(){return {面板在:!!document.querySelector('.tb-pop-panel.round-pop')}})()`)))
await page.eval(`(function(){document.querySelector('.rd-trigger').click(); return 1})()`)
await sleep(600)
await page.eval(`(function(){const o=document.querySelector('.pop-overlay'); if(o)o.click(); return !!o})()`)
await sleep(600)
console.log('   点遮罩后（应变关）:', JSON.stringify(await page.eval(`(function(){return {面板在:!!document.querySelector('.tb-pop-panel.round-pop')}})()`)))
await page.eval(`(function(){document.querySelector('.rd-trigger').click(); return 1})()`)
await sleep(700)

// 选「向上」
await page.eval(`(function(){const o=[...document.querySelectorAll('.round-pop .rd-opt')].find(x=>/向上/.test(x.textContent)); if(!o) return {err:'no-up'}; o.click(); return {ok:true}})()`)
await sleep(900)
const after = await page.eval(`(function(){
  const t=document.querySelector('.rd-trigger')
  const toast=document.querySelector('.toast, .hg-toast, [class*="toast"]')
  return {触发器文字:(t.textContent||'').replace(/\\s+/g,' ').trim(),
          面板还在:!!document.querySelector('.tb-pop-panel.round-pop'),
          toast: toast? (toast.textContent||'').trim().slice(0,60): null,
          列头最终下单: [...document.querySelectorAll('.cross-tbl thead th')].map(th=>(th.textContent||'').trim()).filter(x=>/最终下单/.test(x))[0]||null}
})()`)
console.log('\n③ 选「向上」后'); console.log(JSON.stringify(after, null, 1))

// 选回「向下」，保持线上口径默认
await page.eval(`(function(){const t=document.querySelector('.rd-trigger'); t.click(); return 1})()`)
await sleep(700)
await page.eval(`(function(){const o=[...document.querySelectorAll('.round-pop .rd-opt')].find(x=>/向下/.test(x.textContent)); if(o)o.click(); return 1})()`)
await sleep(700)
console.log('\n④ 已还原为向下：', JSON.stringify(await page.eval(`(function(){return {文字:(document.querySelector('.rd-trigger').textContent||'').replace(/\\s+/g,' ').trim()}})()`)))

// 改单态
await page.eval(`(function(){const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='改单'); if(b)b.click(); return !!b})()`)
await sleep(5000)
console.log('\n⑤ 改单态触发器:', JSON.stringify(await page.eval(T + '()')))
await page.eval(OPEN)
await sleep(900)
const P2 = await page.eval(P + '()')
console.log('   改单态面板:', JSON.stringify({ err: P2.err, 面板: P2.面板, 不压触发器: P2.不压触发器, 选项数: (P2.选项 || []).length }))
if (P2.面板) {
  await page.screenshot(`${OUT}/v918-pop-edit.png`, { clip: { x: P2.面板[0] - 40, y: P2.面板[1] - 40, width: P2.面板[2] + 80, height: P2.面板[3] + 60, scale: 2 } })
}
await br.close?.()
process.exit(0)
