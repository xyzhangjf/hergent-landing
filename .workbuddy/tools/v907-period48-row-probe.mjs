const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v907：线上核对「11月16日报单」这期网格里到底有多少行、多少新希望商品（只读）
   目的：解释用户看到的 43 与库里清单 45 行的差。
   输出：/tmp/v907/rows.json + 控制台统计 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = 'https://hergent.cn'
const OUT = '/tmp/v907'
mkdirSync(OUT, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j = await r.json().catch(()=>null)
  const tk = (j&&j.data&&j.data.token)||(j&&j.token)
  if (tk) localStorage.setItem('hg_token', tk)
  return !!tk
})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(12000)
console.log('选期次:', await page.eval(`(function(){
  const sel = document.querySelector('.sel-period')
  if (!sel) return 'no-sel'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月16日') >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return o.textContent.trim()
})()`))
await sleep(11000)

const info = await page.eval(`(function(){
  const trs = [...document.querySelectorAll('tbody tr')]
  const rows = trs.map(tr => {
    const pn = tr.querySelector('.pname')
    return {
      名称: pn ? (pn.childNodes[0] && pn.childNodes[0].textContent || '').trim() : (tr.textContent||'').trim().slice(0, 30),
      已停用: !!tr.querySelector('.off-tag'),
      显示: getComputedStyle(tr).display
    }
  }).filter(r => r.名称)
  const xw = rows.filter(r => /新希望|活润|条状|牛角包|百利包|乖小罐|奶皮子|初心/.test(r.名称))
  return {
    可见行总数: rows.filter(r => r.显示 !== 'none').length,
    行总数: rows.length,
    新希望系行: xw.length,
    新希望系可见: xw.filter(r => r.显示 !== 'none').length,
    已停用行: rows.filter(r => r.已停用).map(r => r.名称),
    页面上有没有行数文字: (document.querySelector('.tbl-count,.row-count,.grid-count') || {}).textContent || ''
  }
})()`)
console.log('统计:', JSON.stringify(info, null, 1))
await br.close()
