/**
 * v851 窄弹窗区 A/B：真实构建产物 + 内存 CSS 覆盖，找「最近打开 chip 行不参与定宽」的稳解。
 * 只量 4 个窄区（预报订单管理 / 目标与返利 / 核算 / 经营分析）+ 进销存作宽区对照。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = process.env.HG_LOCAL || 'http://127.0.0.1:8899'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const BOSS = JSON.stringify({ id: 2, username: 'probe', display_name: 'probe',
  role: 'boss', roles: ['boss'], name: 'probe' })
const INIT = `;(function(){
  try { document.cookie='hergent_auth=1; path=/' } catch(e){}
  try { localStorage.setItem('hergent_v2_user', ${JSON.stringify(BOSS)});
    localStorage.setItem('hergent_v2_tenant','1'); localStorage.setItem('hergent_v2_token','probe') } catch(e){}
  var f=window.fetch; window.fetch=function(a,b){
    var u=(typeof a==='string')?a:((a&&a.url)||'');
    if(String(u).indexOf('/api/')>=0){
      if(String(u).indexOf('permissions')>=0)return Promise.reject(new Error('probe'));
      return Promise.resolve(new Response('{}',{status:200,headers:{'Content-Type':'application/json'}}));
    } return f.apply(this,arguments);
  };})();`
const JS_CLOSE = `(() => {const b=[...document.querySelectorAll('.sb-area-btn')].find(x=>x.getAttribute('aria-expanded')==='true');if(b)b.click();return 'ok'})()`
const JS_SWITCH = (label) => `(() => {
  const b=[...document.querySelectorAll('.sb-area-btn')].find(x=>(x.textContent||'').trim().indexOf(${JSON.stringify(label)})>=0)
  if(!b)return 'missing';b.click();return 'ok'})()`
const JS_CSS = (css) => `(() => {
  let s=document.getElementById('__v851rab');
  if(!s){s=document.createElement('style');s.id='__v851rab';document.head.appendChild(s)}
  s.textContent=${JSON.stringify(css)};return 'ok'})()`
const JS_RECENT = (on) => `(() => {
  const pop=document.querySelector('.sb-pop');if(!pop)return 'no popup'
  const old=pop.querySelector('[data-probe-recent]');if(old)old.remove()
  if(!${on})return 'off'
  const d=document.createElement('div');d.className='sb-pop-recent';d.dataset.probeRecent='1'
  const names=['本期预报','历史期次','采购单','销售单','库存查询','报单配置']
  d.innerHTML='<span class="sb-pop-recent-lb">最近打开</span>'+names.map(n=>
    '<a class="sb-pop-recent-chip" href="javascript:void(0)">'+n+'</a>').join('')
  pop.insertBefore(d,pop.querySelector('.sb-pop-body')||pop.firstChild);return 'on'})()`
const JS_READ = `(() => {
  const pop=document.querySelector('.sb-pop');if(!pop)return JSON.stringify({ok:false})
  const cols=[...pop.querySelectorAll('.sb-pop-col')]
  const colSum=Math.round(cols.reduce((s,c)=>s+c.getBoundingClientRect().width,0))
  const rec=pop.querySelector('.sb-pop-recent')
  const pr=pop.getBoundingClientRect(),rr=rec&&rec.getBoundingClientRect()
  const body=pop.querySelector('.sb-pop-body')
  return JSON.stringify({ok:true,popW:Math.round(pr.width),popH:Math.round(pr.height),colSum,
    recentW:rr?Math.round(rr.width):null,recentH:rr?Math.round(rr.height):null,
    bodyW:body?Math.round(body.getBoundingClientRect().width):null,
    chipRows:rec?new Set([...rec.querySelectorAll('.sb-pop-recent-chip')].map(c=>Math.round(c.getBoundingClientRect().top))).size:0,
    colRows:cols.length?Math.max(...cols.map(c=>new Set([...c.querySelectorAll('.sb-pop-row')].map(r=>Math.round(r.getBoundingClientRect().top))).size)):0})})()`

const PLANS = [
  ['0 现状（无覆盖）', ''],
  ['1 recent contain:inline-size', '.sb-pop-recent{contain:inline-size !important}'],
  ['2 .sb-pop width:max-content', '.sb-pop{width:max-content !important}'],
  ['3 body width:max-content', '.sb-pop-body{width:max-content !important}'],
  ['4 recent width:0;min-width:100%', '.sb-pop-recent{width:0 !important;min-width:100% !important}'],
  ['5 ①+③', '.sb-pop-recent{contain:inline-size !important}.sb-pop-body{width:max-content !important}'],
  ['6 recent 绝对定位 + body 上边距', '.sb-pop{position:fixed !important}.sb-pop-recent{position:absolute !important;top:7px !important;left:7px !important;right:7px !important}.sb-pop-body{margin-top:40px !important}'],
]
async function main () {
  const browser = await launch({ extraArgs: ['--no-proxy-server'] })
  const page = await browser.newPage()
  await page.enable()
  await page.addInitScript(INIT)
  await page.goto(BASE + '/#/', 3000)
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  await page.raw.send('Page.reload', {})
  await sleep(5200)
  for (const area of ['预报订单管理', '目标与返利', '核算', '经营分析', '进销存']) {
    await page.eval(JS_CLOSE)
    await page.eval(JS_SWITCH(area))
    await sleep(300)
    await page.eval(JS_RECENT(true))
    console.log('\n══ 【' + area + '】+6 chip ══')
    for (const [label, css] of PLANS) {
      await page.eval(JS_CSS(css))
      await sleep(150)
      const r = JSON.parse(await page.eval(JS_READ))
      console.log('  ' + label.padEnd(38) + ' 弹窗=' + String(r.popW).padStart(4) +
        ' 列和=' + String(r.colSum).padStart(4) + ' 空白=' + String(r.popW - r.colSum).padStart(4) +
        ' chip行宽=' + String(r.recentW).padStart(4) + ' 高=' + String(r.recentH).padStart(3) +
        ' chip行数=' + r.chipRows + ' body宽=' + r.bodyW)
    }
    await page.eval(JS_CSS(''))
    await page.eval(JS_RECENT(false))
  }
  await browser.close().catch(() => {})
}
main().catch((e) => { console.error('探针异常:', e); process.exit(2) })
