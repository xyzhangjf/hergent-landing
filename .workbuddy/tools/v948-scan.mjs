const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v948 扫描探针：全站「表格数字格」聚焦后是否全选（= 再敲数字会不会拼接）
   判据：点已有数字的格子 →
     selectionStart===0 && selectionEnd===len  ⇒ 全选（敲数字整体替换，安全）
     否则 ⇒ 光标落点（敲数字会拼进去，点数字**左边**就可能出现 6→60）
   另附：空格子敲 6 是否得 6、聚焦瞬间 value 是否被改写成 "0"。
   ⚠️ 只读：不点保存、不触发写接口（盘点页 blur 会 saveRow，故盘点只测有值格并随后刷新）。
   用法：node .workbuddy/tools/v948-scan.mjs [--dark] */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const BASE = process.env.BASE || 'https://hergent.cn'

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1680, height: 950, deviceScaleFactor: 1, mobile: false })
await page.goto(`${BASE}/#/login`, 7000)
const tk = await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','light')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const t=(j&&j.data&&j.data.token)||(j&&j.token); if(t) localStorage.setItem('hg_token',t); return !!t
})()`)
console.log('登录 mptestsp:', tk ? '✅' : '❌')

const visit = async hash => {
  await page.goto(`${BASE}/?t=s${Date.now()}#${hash}`, 9000)
  await sleep(6000)
  return page.eval(`({host: location.hash, txt: document.body.innerText.slice(0,120).replace(/\\s+/g,' ')})`)
}

/* 找表格里的数字输入框（td 内的 input，排除 checkbox/radio/date/file） */
const qSel = `td input:not([type=checkbox]):not([type=radio]):not([type=date]):not([type=range]):not([type=file]), th input:not([type=checkbox])`

const probeInputs = async (label) => {
  const info = await page.eval(`(()=>{
    const all=[...document.querySelectorAll('${qSel}')].filter(x=>x.offsetHeight>0)
    const filled=all.filter(x=>String(x.value).trim()!=='' )
    const empty=all.filter(x=>String(x.value).trim()==='')
    return {total:all.length, filled:filled.length, empty:empty.length}
  })()`)
  if (!info.total) { console.log(`  ${label}: 无表格数字输入框（或页面未达）`); return }
  /* 有值格：点中间偏左，看是否全选 */
  const t = await page.eval(`(()=>{
    const all=[...document.querySelectorAll('${qSel}')].filter(x=>x.offsetHeight>0&&String(x.value).trim()!=='')
    const el=all.find(x=>String(x.value).length>=2)||all[0]
    if(!el) return {ok:false}
    el.scrollIntoView({block:'center'})
    const r=el.getBoundingClientRect()
    return {ok:true, value:el.value, x:Math.round(r.left+Math.max(3,r.width*0.25)), y:Math.round(r.top+r.height/2)}
  })()`)
  if (!t.ok) { console.log(`  ${label}: 共 ${info.total} 格（有值 0）`); return }
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: t.x, y: t.y, button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: t.x, y: t.y, button: 'left', clickCount: 1 })
  await sleep(350)
  const sel = await page.eval(`(()=>{const el=document.activeElement;if(el.tagName!=='INPUT')return{tag:el.tagName};return{value:el.value,len:String(el.value).length,s:el.selectionStart,e:el.selectionEnd}})()`)
  const full = sel.s === 0 && sel.e === String(t.value).length && String(t.value).length > 0
  await page.raw.send('Input.insertText', { text: '6' })
  await sleep(300)
  const after = await page.eval(`document.activeElement.value`)
  console.log(`  ${label}: 共 ${info.total} 格(有值 ${info.filled}/空 ${info.empty}) · 点值「${t.value}」→ ${JSON.stringify(sel)} → 敲6=「${after}」 ${full ? '✅ 全选' : '🔴 未全选'}`)
  /* 撤销这次输入，避免污染页面状态（不保存） */
  await page.eval(`(()=>{const el=document.activeElement; el.value=${JSON.stringify(String(t.value))}; return 1})()`)
}

for (const [hash, label] of [
  ['/forecast', '预报·查看态'],
  ['/archive/prices', '渠道与价格'],
  ['/wh/stocktake', '盘点单'],
  ['/inventory/purchases/new', '采购单新建'],
  ['/inventory/sales/new', '销售单新建'],
  ['/inventory/transfers/new', '调拨单新建'],
  ['/target', '商品目标'],
  ['/loss', '亏损核算'],
  ['/rebate', '返利'],
]) {
  const r = await visit(hash)
  const landed = r.host === '#' + hash
  console.log(`\n[${label}] ${r.host} ${landed ? '' : '⚠️ 未落到目标路由'}`)
  if (!landed) { console.log('  首屏:', r.txt); continue }
  await probeInputs(label)
}

console.log('\n页面报错:', page.errors.length ? page.errors.slice(0, 6) : '无')
await br.close()
