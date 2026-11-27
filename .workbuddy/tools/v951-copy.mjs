const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v951：本轮「冗余文案 A 档」线上/本地复验。
   逐页检查改动后的文案真正渲染，且无控制台报错。
   用法：BASE=http://127.0.0.1:8803 node .workbuddy/tools/v951-copy.mjs */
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

async function visit(hash, wait = 4500) {
  await page.goto(`${BASE}/?t=v${Date.now()}#/${hash}`, 14000)
  await sleep(wait)
}

// ── 预报页：品牌 title / 黑话 / 审核台 ──
await visit('forecast', 7000)
console.log('入口:', await page.eval(`[...document.querySelectorAll('script[src]')].map(x=>x.src.split('/').pop()).filter(x=>/index-/.test(x)).join(',')`))
const fc = await page.eval(`(()=>{
  const body=document.body.innerText||''
  const btn=[...document.querySelectorAll('button')].find(b=>/^品牌/.test((b.innerText||'').trim()))
  return {
    brandTitle: btn?btn.getAttribute('title'):'无品牌按钮',
    hasSkuVisible: /\\bSKU\\b/.test(body),
    hasMoqVisible: /\\bMOQ\\b/.test(body),
    hasMinOrder: /最小起订量|未达起订量/.test(body),
    hasHealthLabel: /每个商品的评分/.test(body),
  }
})()`)
console.log('预报页:', JSON.stringify(fc))
// 点品牌按钮看 bp-tip 完整说明
await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^品牌/.test((x.innerText||'').trim())); if(b){b.scrollIntoView({block:'center'});b.click()}})()`)
await sleep(800)
const bp = await page.eval(`(()=>{const p=document.querySelector('.bp-tip');return p?(p.innerText||'').replace(/\\s+/g,' ').slice(0,80):'无bp-tip'})()`)
console.log('品牌弹层说明:', bp)

// ── 招投标雷达：角标 ──
await visit('bid-radar')
const bid = await page.eval(`(()=>{const b=document.querySelector('.br-fresh');return b?(b.innerText||'').trim():'无角标'})()`)
console.log('雷达角标:', bid)

// ── 返利：未结算余额 ──
await visit('rebate')
const reb = await page.eval(`(()=>{const body=document.body.innerText||'';return {hasBV:/\(BV\)/.test(body), hasLabel:/未结算余额/.test(body)}})()`)
console.log('返利页:', JSON.stringify(reb))

// ── 连接中心：授权引导 + QQ ──
await visit('connect')
const conn = await page.eval(`(()=>{const body=document.body.innerText||'';return {hasEnv:/服务端环境变量/.test(body), hasKeyToTech:/密钥交给技术配置/.test(body)}})()`)
console.log('连接中心:', JSON.stringify(conn))

// ── 定时任务 ──
await visit('cron')
const cron = await page.eval(`(()=>{const body=document.body.innerText||'';return {hasWebhook:/webhook/.test(body), hasNotice:/通知地址/.test(body)}})()`)
console.log('定时任务:', JSON.stringify(cron))

console.log('页面报错:', page.errors.length ? page.errors.slice(0,3) : '无')
await br.close()
