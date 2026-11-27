const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v923c：那条「缝」里到底是谁画的 —— 用 elementFromPoint 直接问
   用户 2026-11-15：「可以看一下跟商品名称那一列是冻结列有没有关系」
   ⇒ 在合计条下方那条 17px 带子里取几个点，问浏览器「这里是谁」，
     再滚到中间位置看合计条是否真的钉在底部。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 2, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(15000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await sleep(600)

const probe = `(function(){
  const vp=document.querySelector('.cross-viewport'), bar=document.querySelector('.col-total-bar')
  const vr=vp.getBoundingClientRect(), b_=bar.getBoundingClientRect()
  const who=(x,y)=>{const e=document.elementFromPoint(x,y);if(!e)return 'null';
    const td=e.closest('td,th'); const tr=e.closest('tr');
    return e.tagName+'.'+(e.className||'').toString().slice(0,40)
      +(td?(' | td.'+ (td.className||'') + (td.classList.contains('frozen')?'[FROZEN]':'')):'')
      +(tr?(' | tr#'+ (tr.querySelector('.seq,td')||{}).textContent?.trim().slice(0,6)):'')}
  const pts=[]
  const y0=Math.round(b_.bottom)+3, y1=Math.round(vr.bottom)-3
  for(const y of [y0, Math.round((y0+y1)/2), y1]){
    pts.push({y, x300: who(300,y), x800: who(800,y), x1300: who(1300,y)})
  }
  /* 合计条之后的 DOM 兄弟，看有没有东西排在它后面 */
  const after=[...vp.children].map(c=>c.tagName+'.'+String(c.className).slice(0,30))
  return {scrollTop: Math.round(vp.scrollTop), max: Math.round(vp.scrollHeight-vp.clientHeight),
    合计条:{top:Math.round(b_.top),bottom:Math.round(b_.bottom)},
    容器:{top:Math.round(vr.top),bottom:Math.round(vr.bottom)},
    容器后代:after, 带内命中:pts}
})()`

/* ① 滚到中间（合计条必须钉在底部） */
await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=Math.round((vp.scrollHeight-vp.clientHeight)*0.5);return vp.scrollTop})()`)
await sleep(700)
console.log('【中间位置】' + JSON.stringify(await page.eval(probe), null, 1))
await page.screenshot('/tmp/v923-mid.png')

/* ② 滚到最底 */
await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=vp.scrollHeight;return vp.scrollTop})()`)
await sleep(700)
console.log('【最底部】' + JSON.stringify(await page.eval(probe), null, 1))

await br.close?.()
process.exit(0)
