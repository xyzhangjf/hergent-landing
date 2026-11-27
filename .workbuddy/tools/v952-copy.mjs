const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v952：B/C 档冗余文案上线复验。
   逐页核对新文案真正渲染、旧文案消失、无控制台报错。
   用法：BASE=https://hergent.cn node .workbuddy/tools/v952-copy.mjs */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const BASE = process.env.BASE || 'https://hergent.cn'

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1680, height: 950, deviceScaleFactor: 1, mobile: false })
await page.goto(`${BASE}/#/login`, 8000)
const tok = await page.eval(`(async()=>{
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const t=(j&&j.data&&j.data.token)||(j&&j.token); if(t) localStorage.setItem('hg_token',t); return !!t
})()`)
console.log('登录:', tok)

async function visit(hash, wait = 5500) {
  await page.goto(`${BASE}/?t=v${Date.now()}#/${hash}`, 14000)
  await sleep(wait)
  const h = await page.eval(`location.hash`)
  return h
}

function check(label, obj) {
  const bad = Object.entries(obj).filter(([k, v]) => v === false || v === '缺失')
  console.log(`${bad.length ? '❌' : '✅'} ${label}: ${JSON.stringify(obj)}`)
}

// ── 预报页：B1/B2/B3/B4 + AuditPanel C5 ──
let h = await visit('forecast', 7000)
console.log('入口:', await page.eval(`[...document.querySelectorAll('script[src]')].map(x=>x.src.split('/').pop()).filter(x=>/index-/.test(x)).join(',')`), 'hash:', h)
const fc = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('[title]')].map(x=>x.getAttribute('title')).join(' | ')
  return {
    'B1新': t.includes('把屏幕上的报单复制成可粘贴 Excel 的表格'),
    'B1旧无': !t.includes('只含报单对象列'),
    'B4新': t.includes('填「元/箱」；留空自动用上一期填过的价'),
    'B4旧无': !t.includes('自动沿用上一期录入过的价'),
  }
})()`)
check('预报页 title(B1/B4)', fc)
// 点复制报单看 B2
await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/复制报单/.test((x.innerText||'')));if(b){b.scrollIntoView({block:'center'});b.click()}})()`)
await sleep(700)
const b2 = await page.eval(`(()=>{const body=document.body.innerText||'';return {
  'B2新': body.includes('有报单 = 最终下单(箱)有数量'),
  'B2旧无': !body.includes('搜索 / 列筛选 / 「仅显示有报单」也计入'),
}})()`)
check('复制弹层(B2)', b2)

// ── 货损核算 B5/B6/B7/B8 ──
h = await visit('loss-accounting', 6000)
const la = await page.eval(`(()=>{
  const body=document.body.innerText||'', t=[...document.querySelectorAll('[title]')].map(x=>x.getAttribute('title')).join(' | ')
  return {
    '路由正确': location.hash.includes('loss-accounting'),
    'B6新': body.includes('货损金额 ÷ 公司销售额'),
    'B6旧无': !body.includes('分子 = ①门店退货'),
    'B5旧无': !t.includes('分子里不允许混两种币值'),
    'B8新': body.includes('货损率按月核算'),
  }
})()`)
check('货损核算(B5-B8)', la)

// ── 商品目标 B9 + C6 ──
h = await visit('product-target', 6000)
const pt = await page.eval(`(()=>{const body=document.body.innerText||'';return {
  '路由正确': location.hash.includes('product-target'),
  'B9新': body.includes('均单剩余(箱)：按剩下的期次'),
  'B9旧无': !body.includes('均单剩余(箱) = (月目标'),
  'C6旧无': !body.includes('在下一批上线 —— 它依赖'),
}})()`)
check('商品目标(B9/C6)', pt)

// ── 渠道价格 B10 ──
h = await visit('price-channels', 6000)
const pc = await page.eval(`(()=>{const body=document.body.innerText||'';return {
  '路由正确': location.hash.includes('price-channels'),
  'B10新': body.includes('每家对接的系统不一样'),
  'B10旧无': !body.includes('有人只做永辉'),
}})()`)
check('渠道价格(B10)', pc)

// ── 返利 B11 ──
h = await visit('rebate', 6000)
const rb = await page.eval(`(()=>{const body=document.body.innerText||'';return {
  '路由正确': location.hash.includes('rebate'),
  'B11新': body.includes('在此填报实际达成与实际返利'),
  'B11旧无': !body.includes('实际返利供仪表盘'),
}})()`)
check('返利(B11)', rb)

console.log('页面报错:', page.errors.length ? page.errors.slice(0,5) : '无')
await br.close()
