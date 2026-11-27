import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto('https://hergent.cn/#/forecast', 9000); await sleep(10000)

// 切到 47 期（11月14日报单 · 11月18日到货）：这一期各品牌到货日本来就不一样
const switched = await page.eval(`(async()=>{
  const s = document.querySelector('select.sel-period')
  if (!s) return 'no-select'
  const opt = [...s.options].find(o => /11月14日/.test(o.textContent))
  if (!opt) return 'no-opt'
  s.value = opt.value
  s.dispatchEvent(new Event('change', { bubbles: true }))
  await new Promise(r => setTimeout(r, 4500))
  const b = document.querySelector('.notice-btn'); if (b) b.click()
  await new Promise(r => setTimeout(r, 2000))
  return s.options[s.selectedIndex].textContent
})()`)
console.log('period =', switched)
await sleep(1500)

const rows = await page.eval(`(()=>{
  const m = document.querySelector('.notice-modal'); if(!m) return {err:'no modal'}
  const box = m.getBoundingClientRect()
  return {
    期次: (m.querySelector('.pn-period-n')||{}).textContent,
    行: [...m.querySelectorAll('.pn-tbl tbody tr')].map(tr => {
      const t = [...tr.querySelectorAll('td')]
      return [t[0].textContent.trim(), t[1].textContent.trim(), t[2].textContent.trim(),
              t[2].className.replace('pn-td-a','').trim(), t[3].textContent.replace(/\\s+/g,' ').trim()]
    }),
    框: [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)],
  }
})()`)
console.log(JSON.stringify(rows, null, 1))
await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v932-live-47.png')
console.log('shot ok')
await br.close()
