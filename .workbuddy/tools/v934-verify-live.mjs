const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v934 线上复检：删掉「到货周期」筛选按钮后的三件事
 *  ① 按钮真的没了、工具行少一个控件、行高不变；
 *  ② 留下的筛子（品牌 / 今日下单）与合计口径照旧 —— 删的是视图开关，不是数据；
 *  ③ 「到货周期」这一**列**还在（只删筛子，不删信息）。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto('https://hergent.cn/#/forecast', 9000); await sleep(11000)

const s1 = await page.eval(`(()=>{
  const row = document.querySelector('.tb-filters')
  const rr = row.getBoundingClientRect()
  const btns = [...row.querySelectorAll('button')].map(b => ({ t: b.textContent.replace(/\\s+/g,' ').trim().slice(0,12), w: Math.round(b.getBoundingClientRect().width) }))
  /* 「到货周期」这一列（表头 + 首屏前 3 个单元格）*/
  const ths = [...document.querySelectorAll('.cross-tbl thead th')].map(t => t.textContent.replace(/\\s+/g,' ').trim())
  const cycIdx = ths.findIndex(t => t === '到货周期')
  let cells = []
  if (cycIdx >= 0) {
    cells = [...document.querySelectorAll('.cross-tbl tbody tr')].slice(0, 3)
      .map(tr => { const td = tr.children[cycIdx]; return td ? td.textContent.trim() : '' })
  }
  const foot = (document.querySelector('.pin') || {}).textContent || ''
  return {
    行高: Math.round(rr.height), 控件数: btns.length, 控件: btns,
    还有到货周期按钮: btns.some(b => b.t.indexOf('到货周期') >= 0),
    表头是否有到货周期列: cycIdx >= 0, 到货周期列前3格: cells,
    行数提示: (foot.match(/共\\s*\\d+\\s*个商品/) || [''])[0],
  }
})()`)
console.log('① 工具行与表结构'); console.log(JSON.stringify(s1, null, 1))

/* 品牌筛选仍可用 */
const s2 = await page.eval(`(async()=>{
  const b = [...document.querySelectorAll('.tb-filters button')].find(x => /品牌/.test(x.textContent))
  if (!b) return { err: 'no brand btn' }
  b.click(); await new Promise(r => setTimeout(r, 900))
  const open = !!document.querySelector('.brand-pop:not(.cycle-pop), .tb-pop-panel.brand-pop')
  const items = [...document.querySelectorAll('.bp-item')].map(x => x.textContent.replace(/\\s+/g,' ').trim()).slice(0, 6)
  const ov = !!document.querySelector('.pop-overlay')
  document.body.click(); await new Promise(r => setTimeout(r, 600))
  return { 打开: open, 遮罩: ov, 选项: items, 关闭后: !!document.querySelector('.tb-pop-panel') }
})()`)
console.log('② 品牌筛选'); console.log(JSON.stringify(s2, null, 1))

/* 今日下单仍可用，且筛出的行数与到货周期无关 */
const s3 = await page.eval(`(async()=>{
  const before = document.querySelectorAll('.cross-tbl tbody tr').length
  const b = [...document.querySelectorAll('.tb-filters button')].find(x => /今日下单/.test(x.textContent))
  if (!b) return { err: 'no today btn' }
  b.click(); await new Promise(r => setTimeout(r, 1600))
  const after = document.querySelectorAll('.cross-tbl tbody tr').length
  const src = (document.querySelector('.rsrc') || document.querySelector('[class*=filter-src]') || {}).textContent || ''
  const sumTxt = (document.querySelector('.pin') || {}).textContent || ''
  b.click(); await new Promise(r => setTimeout(r, 1200))
  return { 筛前行: before, 筛后行: after, 汇总条提到今日下单: /今日下单/.test(sumTxt),
           汇总摘要: sumTxt.replace(/\\s+/g,' ').trim().slice(0, 120),
           恢复行: document.querySelectorAll('.cross-tbl tbody tr').length }
})()`)
console.log('③ 今日下单'); console.log(JSON.stringify(s3, null, 1))

await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v934-live.png')
console.log('shot ok')
await br.close()
