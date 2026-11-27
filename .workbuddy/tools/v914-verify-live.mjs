const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v914 线上复检：「显示空列」两态都已消失，且表格/工具栏无回归。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(14000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await sleep(400)

const RPT = `(function(){
  const gr=document.querySelector('.grid-ctl-row')
  const toggles=[...document.querySelectorAll('.tb-toggle')].map(l=>(l.textContent||'').trim())
  const badges=[...document.querySelectorAll('.confirm-badge')].map(e=>(e.textContent||'').trim())
  const tbl=document.querySelector('.cross-tbl')
  const th=tbl?[...tbl.querySelectorAll('thead th')].map(e=>(e.textContent||'').trim()).filter(Boolean):[]
  const body=tbl?tbl.querySelectorAll('tbody tr').length:0
  return {入口:!!gr, 勾选框:toggles, 徽标:badges, 表头列数:th.length, 表头:th.slice(0,6), 行数:body,
          有显示空列:toggles.some(t=>t.indexOf('空列')>=0) || badges.some(t=>t.indexOf('空列')>=0)}
})()`
console.log('===== 查看态 =====')
console.log(JSON.stringify(await page.eval(RPT), null, 1))

// 进改单态
console.log('\n===== 改单态 =====')
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');
  const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='改单'); if(b)b.click(); return !!b})()`)
await sleep(3000)
console.log(JSON.stringify(await page.eval(RPT), null, 1))

console.log('\n入口脚本:', await page.eval(`(function(){const s=[...document.scripts].map(x=>x.src).filter(x=>x.indexOf('/assets/index-')>=0);return s})()`))
await br.close?.()
process.exit(0)
