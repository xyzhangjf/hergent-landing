import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto('https://hergent.cn/#/forecast', 9000); await sleep(10000)

// 点开「本期须知」
const opened = await page.eval(`(async()=>{const b=document.querySelector('.notice-btn'); if(!b) return 'no-btn'; b.click(); await new Promise(r=>setTimeout(r,1500)); return !!document.querySelector('.notice-modal')})()`)
console.log('opened =', opened)
await sleep(1500)

const rows = await page.eval(`(()=>{
  const m = document.querySelector('.notice-modal'); if(!m) return {err:'no modal'}
  const box = m.getBoundingClientRect()
  const tb = [...m.querySelectorAll('.pn-tbl tbody tr')].map(tr => {
    const t = [...tr.querySelectorAll('td')]
    const a = t[2]
    return { 品牌: t[0].textContent.trim(), 下单日: t[1].textContent.trim(),
             到货日: a.textContent.trim(), 兜底类: a.className.replace('pn-td-a','').trim(),
             提示: a.getAttribute('title') || '', 状态: t[3].textContent.replace(/\\s+/g,' ').trim() }
  })
  const chips = [...m.querySelectorAll('.pn-chip')].map(c => c.textContent.replace(/\\s+/g,' ').trim())
  const head = [...m.querySelectorAll('.pn-tbl th')].map(th => th.textContent.trim())
  return { 表头: head, 行: tb, chips, 面板: {w: Math.round(box.width), h: Math.round(box.height),
           x: Math.round(box.x), y: Math.round(box.y)},
           视口居中偏差: Math.round((box.x + box.width/2) - window.innerWidth/2),
           页脚: (m.querySelector('.pn-ft-note')||{}).textContent }
})()`)
console.log(JSON.stringify(rows, null, 1))

await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v932-live.png')
console.log('shot ok')
await br.close()
