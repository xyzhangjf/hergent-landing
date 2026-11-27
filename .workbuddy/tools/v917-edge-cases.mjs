const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v917 边界复检：全屏 / 窄屏 1366 / 行少（无纵向滚动条）三档下，
   吸底合计条是否仍然「贴在表体下方、横向滚动条在它下面」。
*/
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))

const M = `(function(tag){
  var vp=document.querySelector('.cross-viewport');
  var bar=document.querySelector('.col-total-bar');
  if(!vp||!bar) return {tag:tag, err:'missing'};
  var r=vp.getBoundingClientRect(), b=bar.getBoundingClientRect();
  var sbH=vp.offsetHeight-vp.clientHeight;
  var tbl=vp.querySelector('table');
  var tw=tbl?Math.round(tbl.getBoundingClientRect().width):0;
  var rows=[];
  var all=vp.querySelectorAll('tbody tr');
  for(var i=0;i<all.length;i++){
    var t=all[i];
    if(t.closest('.col-total-bar')) continue;
    if(t.classList.contains('vs-spacer')) continue;
    if(t.getBoundingClientRect().height<=1) continue;
    rows.push(t);
  }
  var last=rows.length?rows[rows.length-1]:null;
  var lastBottom=last?Math.round(last.getBoundingClientRect().bottom):null;
  return {
    tag: tag,
    视口: innerWidth+'x'+innerHeight,
    全屏: !!document.querySelector('.grid-area.is-fs'),
    容器: [Math.round(r.top),Math.round(r.bottom)],
    合计条: [Math.round(b.top),Math.round(b.bottom)],
    滚动条高: sbH,
    滚动条在合计条下方: b.bottom <= Math.round(r.bottom-sbH)+1.5,
    有纵向滚动: vp.scrollHeight > vp.clientHeight+1,
    最后一行底: lastBottom,
    合计条顶: Math.round(b.top),
    最后一行未被压: lastBottom===null?true:(lastBottom <= Math.round(b.top)+1),
    合计条宽: Math.round(b.width),
    表宽: tw
  };
})`

const run = async (w, h, tag) => {
  const br = await launch({ headless: true })
  const page = await br.newPage()
  await page.enable()
  await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
  await page.goto(BASE + '/#/login', 7000)
  await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
  await page.goto(BASE + '/#/forecast', 8000)
  await sleep(14000)
  await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
  await page.eval(`(function(){const vp=document.querySelector('.cross-viewport'); if(vp) vp.scrollTop=99999; return 1})()`)
  await sleep(900)
  console.log(`\n===== ${tag} 滚到底 =====`)
  console.log(JSON.stringify(await page.eval(`${M}('${tag}')`), null, 1))
  if (tag === 'fullscreen') {
    await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v917-fs.png',
      { clip: { x: 0, y: Math.max(0, h - 420), width: Math.min(w, 1600), height: 420, scale: 1 } })
  }
  return { br, page }
}

/* 全屏 */
{
  const { br, page } = await run(1600, 900, 'fs-pre')
  await page.eval(`(function(){const b=[...document.querySelectorAll('button')].find(x=>/全屏/.test(x.getAttribute('title')||'')||/全屏/.test(x.getAttribute('aria-label')||'')); if(b)b.click(); return !!b})()`)
  await sleep(3000)
  await page.eval(`(function(){const vp=document.querySelector('.cross-viewport'); if(vp) vp.scrollTop=99999; return 1})()`)
  await sleep(900)
  console.log('\n===== 全屏 滚到底 =====')
  console.log(JSON.stringify(await page.eval(`${M}('fullscreen')`), null, 1))
  await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v917-fs.png',
    { clip: { x: 0, y: 480, width: 1600, height: 420, scale: 1 } })
  await br.close?.()
}

/* 窄屏 1366 */
{
  const { br } = await run(1366, 768, '1366')
  await br.close?.()
}

process.exit(0)
