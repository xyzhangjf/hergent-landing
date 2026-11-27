const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v925 诊断：查看态「报单」列里，值为 0 的格子到底显示成什么？
   ① 统计 .qty-num 的文本分布（"0" 有几个、空的有几个、其余几个）
   ② dump 一行的 qtyByUnit（看后端给的是 0 还是 null）
   结论决定改法：查看态若根本不显示 0（数据层是 null），编辑态照它做即可。 */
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
await sleep(500)

console.log('环境 ' + JSON.stringify(await page.eval(`(function(){
  return {入口:[...document.scripts].map(x=>x.src).filter(x=>x.indexOf('/assets/index-')>=0).map(x=>x.split('/').pop())[0]}
})()`)))

/* ① 查看态：所有 .qty-num 的文本分布 */
console.log('查看态 qty-num 文本分布 ' + JSON.stringify(await page.eval(`(function(){
  const all=[...document.querySelectorAll('.qty-num')]
  const stat={总数:all.length, 文本0:0, 空:0, 其它:0, 样例:[]}
  all.forEach(el=>{
    const t=(el.textContent||'').trim()
    if(t==='0') stat.文本0++
    else if(t==='') stat.空++
    else { stat.其它++; if(stat.样例.length<8) stat.样例.push(t) }
  })
  return stat
})()`)))

/* ② 表体前几行的 qtyByUnit（Vue 内部状态不好取，退一步：直接看 td 的 title 与相邻列） */
console.log('前 3 行报单格 ' + JSON.stringify(await page.eval(`(function(){
  const rows=[...document.querySelectorAll('.cross-tbl tbody tr')].filter(tr=>!tr.closest('.col-total-bar')).slice(0,3)
  return rows.map(tr=>({
    行: (tr.querySelector('td')||{}).textContent,
    报单格: [...tr.querySelectorAll('.qty-num')].map(el=>JSON.stringify((el.textContent||'').trim()))
  }))
})()`)))

/* ③ 进改单态：点行尾「改单」按钮，统计 input.cell-qty 的 value 分布 */
const clicked = await page.eval(`(function(){
  const b=[...document.querySelectorAll('button,a')].find(x=>/^改\\s*单$/.test((x.textContent||'').trim()) || (x.textContent||'').includes('改单'))
  if(!b) return '没找到改单按钮'
  b.click(); return 'clicked: '+(b.textContent||'').trim().slice(0,10)
})()`)
console.log('进入改单 ' + clicked)
await sleep(6000)

console.log('编辑态 input.cell-qty 分布 ' + JSON.stringify(await page.eval(`(function(){
  const all=[...document.querySelectorAll('.edit-grid-wrap input.cell-qty')]
  const stat={总数:all.length, 文本0:0, 空:0, 其它:0, 样例:[]}
  all.forEach(el=>{
    const t=(el.value||'').trim()
    if(t==='0') stat.文本0++
    else if(t==='') stat.空++
    else { stat.其它++; if(stat.样例.length<8) stat.样例.push(t) }
  })
  return stat
})()`)))

await page.screenshot('/tmp/v925-edit.png', { clip: { x: 0, y: 0, width: 1600, height: 1000, scale: 1 } })
console.log('截图 /tmp/v925-edit.png')
await br.close?.()
