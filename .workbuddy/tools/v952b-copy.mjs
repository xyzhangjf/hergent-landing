const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v952b：B/C 档上线复验（修正假阴性）。
   正文去空白后匹配（穿透文本节点折行）；输出真实 hash 判断是否被权限踢回。
   用法：BASE=https://hergent.cn node .workbuddy/tools/v952b-copy.mjs */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const BASE = process.env.BASE || 'https://hergent.cn'
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1680, height: 950, deviceScaleFactor: 1, mobile: false })
await page.goto(`${BASE}/#/login`, 8000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const t=(j&&j.data&&j.data.token)||(j&&j.token);if(t)localStorage.setItem('hg_token',t);return !!t})()`)

// hash / 正文去空白 / title 属性合并
const snap = () => page.eval(`(()=>{
  const raw=document.body.innerText||''
  return {
    hash: location.hash,
    text: raw.replace(/\\s+/g,''),
    titles: [...document.querySelectorAll('[title]')].map(x=>x.getAttribute('title')).join(' | ').replace(/\\s+/g,''),
    head: raw.replace(/\\s+/g,' ').slice(0,90)
  }
})()`)
const has = (o, s) => o.includes(s.replace(/\s+/g, ''))

async function visit(hash, wait = 5200) {
  await page.goto(`${BASE}/?t=v${Date.now()}#/${hash}`, 14000)
  await sleep(wait)
  return snap()
}
function row(label, s, pairs) {
  const onRoute = s.hash.includes(pairs.route)
  const marks = pairs.checks.map(([k, needle, want]) => {
    const hit = has(k === 'title' ? s.titles : s.text, needle)
    const ok = (want === 'new') ? hit : !hit
    return `${ok ? '✅' : '❌'}${k}=${hit ? '有' : '无'}`
  }).join(' ')
  console.log(`${onRoute ? '📍' : '⛔跳转'} ${label} hash=${s.hash} | ${marks}`)
  if (!onRoute) console.log(`   首屏正文: ${s.head}`)
}

let s = await visit('forecast', 7000)
row('预报页(title)', s, { route: 'forecast', checks: [
  ['title','把屏幕上的报单复制成可粘贴 Excel 的表格','new'],
  ['title','填「元/箱」；留空自动用上一期填过的价','new'],
  ['title','只含报单对象列','old'],
]})
// 展开导出下拉看 B1 按钮 title、复制报单看 B2
await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/导出/.test((x.innerText||'')));if(b)b.click()})()`)
await sleep(500)
s = await snap()
row('预报页(导出下拉 B1)', s, { route: 'forecast', checks: [
  ['title','把屏幕上的报单复制成可粘贴 Excel 的表格','new'],
]})
await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/复制报单/.test((x.innerText||'')));if(b){b.scrollIntoView({block:'center'});b.click()}})()`)
await sleep(600)
s = await snap()
row('预报页(复制弹层 B2)', s, { route: 'forecast', checks: [
  ['text','有报单 = 最终下单(箱)有数量','new'],
  ['text','搜索 / 列筛选 / 「仅显示有报单」也计入','old'],
]})

s = await visit('loss-accounting', 6000)
row('货损核算(B5-B8)', s, { route: 'loss-accounting', checks: [
  ['text','货损金额 ÷ 公司销售额','new'],
  ['text','分子 = ①门店退货','old'],
  ['title','分子里不允许混两种币值','old'],
  ['text','货损率按月核算','new'],
  ['title','合计只加金额、不含率','new'],
]})

s = await visit('product-target', 6000)
row('商品目标(B9/C6)', s, { route: 'product-target', checks: [
  ['text','均单剩余(箱)：按剩下的期次','new'],
  ['text','均单剩余(箱) = (月目标','old'],
  ['text','在下一批上线 —— 它依赖','old'],
]})

s = await visit('price-channels', 6000)
row('渠道价格(B10)', s, { route: 'price-channels', checks: [
  ['text','每家对接的系统不一样','new'],
  ['text','有人只做永辉','old'],
]})

s = await visit('rebate', 6000)
row('返利(B11)', s, { route: 'rebate', checks: [
  ['text','实际返利供仪表盘','old'],
]})

console.log('页面报错:', page.errors.length ? page.errors.slice(0,5) : '无')
await br.close()
