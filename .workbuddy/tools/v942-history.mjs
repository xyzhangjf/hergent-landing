import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const DARK = process.argv.includes('--dark')
const THEME = DARK ? 'dark' : 'light'
const SEL = DARK ? 'rgb(66, 96, 95)' : 'rgb(186, 215, 213)'

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${THEME}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk
})()`)
await page.goto(`https://hergent.cn/?t=v942h${DARK?'d':'l'}${Date.now()}#/forecast?tab=history`, 9000)
await sleep(14000)
const h = await page.eval(`(()=>{
  const trs=[...document.querySelectorAll('.history-tbl tbody tr')].filter(x=>x.offsetHeight>0)
  let a=trs.find(x=>x.classList.contains('active')), injected=false
  // 该账号 29 期里没有 open 期次 ⇒ 在真实渲染行上临时加 .active，验证 scoped 规则生效
  if(!a && trs.length>2){ a=trs[1]; a.classList.add('active'); injected=true }
  return {hash:location.hash, n:trs.length, active:!!a, injected, cls:a?a.className:'',
    bg:a?getComputedStyle(a).backgroundColor:null,
    body:(document.querySelector('.history-card')?.innerText||'').slice(0,120).replace(/\\s+/g,' ')}
})()`)
console.log(THEME, JSON.stringify(h))
console.log(h.active && h.bg === SEL ? `✅ 当前期次行 = ${SEL}` : (h.n ? '❌ 当前期次行色不对' : '⚠️ 该账号无历史期次行'))
await br.close()
