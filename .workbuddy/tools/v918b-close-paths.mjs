const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v918b：只验「取整下拉」的三条关闭路径，避免和其它截图步骤互相干扰。
   ① 开着时再点触发器 → 关；② 点遮罩 → 关；③ 选一项 → 关。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto('https://hergent.cn/#/forecast', 8000)
await sleep(14000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)

const open = () => page.eval(`(function(){const t=document.querySelector('.rd-trigger'); t.click(); return 1})()`)
const state = () => page.eval(`(function(){return {
  面板: !!document.querySelector('.tb-pop-panel.round-pop'),
  触发器on: document.querySelector('.rd-trigger').classList.contains('on'),
  遮罩: !!document.querySelector('.pop-overlay')
}})()`)

console.log('起始：', JSON.stringify(await state()))
await open(); await sleep(800)
console.log('① 点开：      ', JSON.stringify(await state()))
await page.eval(`(function(){document.querySelector('.rd-trigger').click(); return 1})()`); await sleep(800)
console.log('② 再点触发器：', JSON.stringify(await state()))
await open(); await sleep(800)
await page.eval(`(function(){const o=document.querySelector('.pop-overlay'); if(o)o.click(); return !!o})()`); await sleep(800)
console.log('③ 点遮罩：    ', JSON.stringify(await state()))
await open(); await sleep(800)
await page.eval(`(function(){const o=[...document.querySelectorAll('.round-pop .rd-opt')].find(x=>/向下/.test(x.textContent)); o.click(); return 1})()`); await sleep(800)
console.log('④ 选当前档：  ', JSON.stringify(await state()))
await open(); await sleep(700)
// 打开品牌下拉，验证互斥
await page.eval(`(function(){const b=[...document.querySelectorAll('.grid-ctl-row button')].find(x=>/^品牌/.test((x.textContent||'').trim())); if(b)b.click(); return !!b})()`); await sleep(800)
console.log('⑤ 开品牌下拉：', JSON.stringify(await page.eval(`(function(){return {取整面板:!!document.querySelector('.tb-pop-panel.round-pop'), 品牌面板:!!document.querySelector('.tb-pop-panel.brand-pop')}})()`)))
await br.close?.()
process.exit(0)
