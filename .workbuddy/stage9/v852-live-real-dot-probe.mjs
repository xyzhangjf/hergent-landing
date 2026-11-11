/**
 * v852 线上真实圆点冒烟：不注入任何圆点，靠**真实路由 → 标签栏 → isTabOpen** 让 Vue 自己渲染。
 * 验证两个分支：有「创建」按钮 ⇒ 圆点在按钮后；没有 ⇒ 圆点紧跟名字；一行只有一个点。
 * 走系统代理访问 https://hergent.cn；fetch 仍被拦截，不写任何业务数据。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = process.env.HG_LIVE || 'https://hergent.cn'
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
const JS_OPEN = (label) => `(() => {
  const b=[...document.querySelectorAll('.sb-area-btn')].find(x=>(x.textContent||'').trim().indexOf(${JSON.stringify(label)})>=0)
  if(!b)return 'missing';b.click();return 'ok'})()`
const JS_HREFS = (name) => `(() => {
  const pop=document.querySelector('.sb-pop');if(!pop)return JSON.stringify({ok:false})
  const a=[...pop.querySelectorAll('.sb-pop-item')].find(x=>(x.textContent||'').trim().indexOf(${JSON.stringify(name)})>=0)
  return JSON.stringify({ok:!!a,href:a?a.getAttribute('href'):null})
})()`
const JS_READ = `(() => {
  const pop=document.querySelector('.sb-pop');if(!pop)return JSON.stringify({ok:false})
  const rows=[...pop.querySelectorAll('.sb-pop-row')].map(rw=>{
    const dots=[...rw.querySelectorAll('.sb-pop-dot')]
    const item=rw.querySelector('.sb-pop-item'),span=item&&item.querySelector('span')
    const neu=rw.querySelector('.sb-pop-new')
    const sr=span&&span.getBoundingClientRect(),dr=dots[0]&&dots[0].getBoundingClientRect()
    const nr=neu&&neu.getBoundingClientRect()
    return {name:span?span.textContent.trim():'',dots:dots.length,
      dotInItem:!!(dots[0]&&item&&item.contains(dots[0])),
      gapNameToDot:(sr&&dr)?Math.round(dr.left-sr.right):null,
      gapCreateToDot:(nr&&dr)?Math.round(dr.left-nr.right):null}
  })
  return JSON.stringify({ok:true,totalDots:pop.querySelectorAll('.sb-pop-dot').length,
    tabs:[...document.querySelectorAll('.tab-item .tab-title')].map(t=>(t.textContent||'').trim()),
    lit:rows.filter(x=>x.dots>0),rows:rows.length})
})()`
async function main () {
  const browser = await launch({})
  const page = await browser.newPage()
  await page.enable()
  await page.addInitScript(INIT)
  await page.goto(BASE + '/#/', 3000)
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  await page.raw.send('Page.reload', {})
  await sleep(5200)

  let fail = 0
  for (const [area, name, expect] of [
    ['进销存', '采购单', 'afterCreate'],
    ['预报订单管理', '本期预报', 'afterName'],
  ]) {
    await page.eval(JS_CLOSE)
    await page.eval(JS_OPEN(area))
    await sleep(300)
    const h = JSON.parse(await page.eval(JS_HREFS(name)))
    if (!h.ok) { console.log('❌ 找不到条目 ' + name); fail++; continue }
    // 用条目自己的 href 导航 ⇒ tab 身份与菜单条目完全一致
    await page.eval(`(() => { location.href = ${JSON.stringify(h.href)}; return 'ok' })()`)
    await sleep(1500)
    await page.eval(JS_CLOSE)
    await page.eval(JS_OPEN(area))
    await sleep(350)
    const r = JSON.parse(await page.eval(JS_READ))
    const hit = r.lit.find(x => x.name === name)
    const checks = []
    checks.push(['只亮该行且一行一个点', hit && hit.dots === 1])
    if (expect === 'afterCreate') checks.push(['圆点在「创建」按钮之后（不在链接内）',
      hit && !hit.dotInItem && hit.gapCreateToDot !== null && hit.gapCreateToDot >= 0 && hit.gapCreateToDot <= 8])
    else checks.push(['圆点紧跟名字（在链接内）',
      hit && hit.dotInItem && hit.gapNameToDot !== null && hit.gapNameToDot <= 14])
    console.log('\n【' + area + ' › ' + name + '】href=' + h.href)
    console.log('  标签栏=' + JSON.stringify(r.tabs) + '  弹窗行数=' + r.rows + ' 圆点总数=' + r.totalDots)
    console.log('  命中行=' + JSON.stringify(hit))
    for (const [label, okv] of checks) { console.log((okv ? '  ✅ ' : '  ❌ ') + label); if (!okv) fail++ }
  }
  console.log('\n══ 真实圆点冒烟：' + (4 - fail) + ' 通过 / ' + fail + ' 失败 ══')
  await browser.close().catch(() => {})
  process.exit(fail === 0 ? 0 : 1)
}
main().catch((e) => { console.error('探针异常:', e); process.exit(2) })
