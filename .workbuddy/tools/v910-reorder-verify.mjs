const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v910 线上验收：本期（11月16日）网格滚到底，核对新希望系 45 行的实际可见顺序（只读） */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = 'https://hergent.cn'
const OUT = '/tmp/v910'
mkdirSync(OUT, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await page.goto(BASE + '/#/login', 7000)
console.log('登录:', await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j = await r.json().catch(()=>null)
  const tk = (j&&j.data&&j.data.token)||(j&&j.token)
  if (tk) localStorage.setItem('hg_token', tk)
  return !!tk
})()`))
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

// 隐藏快捷键浮层，避免干扰
await page.eval(`(function(){ document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none'); return 1 })()`)

// 滚到底部：网格滚动容器是 .tbl.cross-tbl.edit-tbl（编辑态）或 .cross-viewport（查看态）
const scrollInfo = await page.eval(`(function(){
  const cands = [...document.querySelectorAll('.cross-viewport,.tbl,div')]
    .filter(e => e.scrollHeight > e.clientHeight + 200 && e.clientHeight > 200)
    .sort((a,b)=>b.scrollHeight-a.scrollHeight)
  if (!cands.length) return {ok:false, n:0}
  const e = cands[0]
  e.scrollTop = e.scrollHeight
  return {ok:true, cls:e.className.slice(0,60), sh:e.scrollHeight, ch:e.clientHeight, st:e.scrollTop}
})()`)
console.log('滚动:', JSON.stringify(scrollInfo))
await sleep(2500)

const tail = await page.eval(`(function(){
  const trs = [...document.querySelectorAll('tbody tr')]
  const rows = trs.map(tr => {
    const pn = tr.querySelector('.pname')
    const txt = pn ? (pn.childNodes[0] && pn.childNodes[0].textContent || '').trim() : ''
    if (!txt) return null
    const bcs = [...tr.querySelectorAll('td')].map(td => (td.textContent||'').trim()).filter(t => /^69\\d{11}$/.test(t))
    return { 名称: txt, 条码: bcs[0] || '', 显示: getComputedStyle(tr).display }
  }).filter(Boolean).filter(r => r.显示 !== 'none')
  const xw = rows.filter(r => /新希望|活润|条状|牛角包|百利包|乖小罐|奶皮子|初心/.test(r.名称))
  return { 当前DOM行数: rows.length, 新希望系: xw }
})()`)
console.log('末尾可见新希望系行数 =', tail.新希望系.length)
tail.新希望系.forEach((r, i) => console.log('  %s. %s  [%s]', i + 1, r.名称.slice(0, 40), r.条码 || '空码'))
writeFileSync(OUT + '/tail-rows.json', JSON.stringify(tail, null, 1))
await page.screenshot(OUT + '/grid-bottom.png')
await br.close()
