const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v912 线上验收：逐单补录下线后
 *   ① 视图切换器 / 报单草稿面板 必须消失
 *   ② 「补货建议」按钮 + 审核台 + 厂家返利卡 必须还在且能用
 *   ③ 三视口工具行高度（确认没有把行数搞坏）
 *   ④ 截图留证
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync } from 'node:fs'
const BASE = 'https://hergent.cn'
const OUT = '/tmp/v912'
mkdirSync(OUT, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(13000)
await page.eval(`(function(){const sel=document.querySelector('.sel-period');if(!sel)return 0;const o=[...sel.options].find(x=>(x.textContent||'').indexOf('11月16日')>=0);if(!o)return 0;const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;set.call(sel,o.value);sel.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`)
await sleep(12000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)

/* ① 消失项 */
console.log('\n=== ① 该消失的 ===')
console.log(await page.eval(`(function(){
  const t=(s)=>document.querySelectorAll(s).length
  return {
    视图切换容器: t('.view-seg-wrap'),
    视图切换按钮: t('.view-seg'),
    报单草稿面板: t('.draft-section'),
    搜索下拉: t('.search-dropdown'),
    别名弹窗: t('.al-modal'),
    表格工具行首控件: (function(){
      const gr=document.querySelector('.grid-ctl-row'); if(!gr) return '(无该行)'
      const first=[...gr.querySelectorAll('button,label,input')].filter(e=>e.getBoundingClientRect().width>0)[0]
      if(!first) return '(空)'
      const c=first.cloneNode(true); c.querySelectorAll('svg').forEach(e=>e.remove())
      return (c.textContent||'').trim().slice(0,12) || first.className
    })()
  }
})()`).then(JSON.stringify))

/* ② 活功能 */
console.log('\n=== ② 该留的 ===')
const keep = await page.eval(`(function(){
  const btns=[...document.querySelectorAll('.card.toolbar button')].filter(b=>b.getBoundingClientRect().width>0)
  const txt=btns.map(b=>{const c=b.cloneNode(true);c.querySelectorAll('svg').forEach(e=>e.remove());return (c.textContent||'').trim()})
  return {
    主工具栏按钮: txt,
    有补货建议: txt.some(x=>x.indexOf('补货建议')>=0),
    有修改日志: txt.some(x=>x.indexOf('修改日志')>=0),
    有改单: txt.some(x=>x.indexOf('改单')>=0),
  }
})()`)
console.log(JSON.stringify(keep))

/* 点「补货建议」→ 审核台必须打开 */
const auditOpen = await page.eval(`(function(){
  const b=[...document.querySelectorAll('.card.toolbar button')].find(x=>(x.textContent||'').indexOf('补货建议')>=0)
  if(!b) return 'no-btn'
  b.click(); return 'clicked'
})()`)
await sleep(6000)
console.log('审核台:', await page.eval(`(function(){
  const p=document.querySelector('.audit-panel, .imp-panel, [class*=audit]')
  if(!p) return '未出现'
  const rows=document.querySelectorAll('table tbody tr').length
  const ths=[...document.querySelectorAll('th')].map(t=>(t.textContent||'').trim()).filter(Boolean)
  return {面板: p.className.slice(0,40), 表格行数: rows, 表头: ths.slice(0,10)}
})()`).then(JSON.stringify))
await page.screenshot(OUT + '/1-audit-panel.png', { clip: { x: 0, y: 60, width: 1600, height: 780, scale: 1 } })

/* 关掉审核台 */
await page.eval(`(function(){document.querySelectorAll('.imp-x,.al-x').forEach(e=>e.click());document.querySelectorAll('.pop-overlay,.imp-overlay').forEach(e=>e.remove&&e.remove());return 1})()`)
await sleep(1500)

/* 厂家返利卡 */
console.log('厂家返利卡:', await page.eval(`(function(){
  const el=[...document.querySelectorAll('.card')].find(c=>(c.textContent||'').indexOf('厂家返利')>=0)
  if(!el) return '不存在'
  const rows=el.querySelectorAll('tbody tr').length
  return {存在:true, 合同行数:rows, 标题:(el.querySelector('.panel-hd')||{}).textContent.trim().slice(0,24)}
})()`).then(JSON.stringify))

/* ③ 三视口高度 */
console.log('\n=== ③ 各视口行数 ===')
for (const vw of [1920, 1600, 1440, 1366, 1280]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: vw, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(1500)
  const h = await page.eval(`(function(){
    const tb=document.querySelector('.card.toolbar'), gr=document.querySelector('.grid-ctl-row')
    const rows=(el)=>{ if(!el) return 0
      const kids=[...el.children].filter(c=>c.getBoundingClientRect().width>0)
      return new Set(kids.map(c=>Math.round(c.getBoundingClientRect().top))).size }
    return {主栏高: tb?Math.round(tb.getBoundingClientRect().height):0, 主栏行数: rows(tb),
            表体行高: gr?Math.round(gr.getBoundingClientRect().height):0, 表体行数: rows(gr)}
  })()`)
  console.log(`  ${vw}: 主栏 ${h.主栏高}px/${h.主栏行数}行   表体行 ${h.表体行高}px/${h.表体行数}行`)
}

/* ④ 截图 */
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await sleep(1600)
const r = await page.eval(`(function(){
  const tb=document.querySelector('.card.toolbar'), gr=document.querySelector('.grid-ctl-row')
  const a=tb.getBoundingClientRect(), b=gr.getBoundingClientRect()
  return {y:Math.round(a.y-6), h:Math.round(b.bottom-a.y+10)}
})()`)
await page.screenshot(OUT + '/2-toolbar-1600.png', { clip: { x: 0, y: r.y, width: 1600, height: r.h, scale: 2 } })

await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false })
await sleep(1600)
await page.screenshot(OUT + '/3-toolbar-1366.png', { clip: { x: 0, y: r.y, width: 1366, height: r.h + 40, scale: 2 } })

console.log('\n截图: /tmp/v912/1-audit-panel.png / 2-toolbar-1600.png / 3-toolbar-1366.png')
await br.close?.()
process.exit(0)
