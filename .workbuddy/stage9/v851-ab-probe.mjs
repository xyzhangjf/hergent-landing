/**
 * v851 A/B 预览：只在浏览器内存里试 CSS/DOM，不落盘、不改源码、不写业务数据。
 * 验证两条候选修法：
 *   ① 无尾元素行让 .sb-pop-item 不 grow ⇒ 圆点从行尾回到名字旁
 *   ② 最近打开行不再决定弹窗宽度（contain:inline-size vs DOM 包裹）
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/stage9/v851-ab.json'
const SHOT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/stage9/'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const BOSS_USER = JSON.stringify({ id: 2, username: USER, display_name: '版式量测',
  role: 'boss', roles: ['boss'], name: '版式量测' })
const INIT = `;(function(){
  try { localStorage.setItem('hergent_v2_user', ${JSON.stringify(BOSS_USER)}); } catch(e){}
  var f=window.fetch; window.fetch=function(a,b){
    var u=(typeof a==='string')?a:((a&&a.url)||'');
    if(String(u).indexOf('/api/auth/permissions')>=0) return Promise.reject(new Error('probe'));
    return f.apply(this,arguments);
  };})();`
const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'
const JS_SWITCH = (label, close) => `(() => {
  if(${close}){const b=[...document.querySelectorAll('.sb-area-btn')].find(x=>x.getAttribute('aria-expanded')==='true');if(b)b.click()}
  const btns=[...document.querySelectorAll('.sb-area-btn')]
  const b=btns.find(x=>(x.textContent||'').trim().indexOf(${JSON.stringify(label)})>=0)
  if(!b) return JSON.stringify({ok:false})
  b.click(); return JSON.stringify({ok:true})
})()`
const JS_CSS = (css) => `(() => {
  let s=document.getElementById('__v851ab_css')
  if(!s){s=document.createElement('style');s.id='__v851ab_css';document.head.appendChild(s)}
  s.textContent=${JSON.stringify(css)};return 'ok'
})()`
const JS_PREP_DOTS = `(() => {
  const pop=document.querySelector('.sb-pop');if(!pop)return 'no popup'
  pop.querySelectorAll('.sb-pop-dot').forEach(d=>d.remove())
  pop.querySelectorAll('.sb-pop-row').forEach(r=>{
    const i=document.createElement('i');i.className='sb-pop-dot';i.dataset.probe='1';r.appendChild(i)
  });return 'ok'
})()`
const JS_RECENT = (on) => `(() => {
  const pop=document.querySelector('.sb-pop');if(!pop)return 'no popup'
  const old=pop.querySelector('[data-probe-recent]');if(old)old.remove()
  if(!${on})return 'off'
  const d=document.createElement('div');d.className='sb-pop-recent';d.dataset.probeRecent='1'
  const names=['本期预报','历史期次','采购单','销售单','库存查询','报单配置']
  d.innerHTML='<span class="sb-pop-recent-lb">最近打开</span>'+names.map(n=>
    '<a class="sb-pop-recent-chip" href="javascript:void(0)">'+n+'</a>').join('')
  pop.insertBefore(d,pop.firstChild);return 'on'
})()`
/* 候选①：模拟「无尾元素行不 grow」—— 给没有 创建/明细/徽标 的行加 no-tail */
const JS_NO_TAIL = `(() => {
  const pop=document.querySelector('.sb-pop');if(!pop)return 'no popup'
  pop.querySelectorAll('.sb-pop-row').forEach(r=>{
    const tail=r.querySelector('.sb-pop-new,.sb-pop-drill,.sb-pop-badge')
    r.classList.toggle('no-tail',!tail)
  });return 'ok'
})()`
/* 候选②b：把列包进 .sb-pop-body，recent 留在外层，使其不参与宽度计算 */
const JS_WRAP = (on) => `(() => {
  const pop=document.querySelector('.sb-pop');if(!pop)return 'no popup'
  const body=pop.querySelector('[data-probe-body]')
  if(!${on}){
    if(body){[...body.children].forEach(c=>pop.insertBefore(c,body));body.remove()}
    return 'unwrapped'
  }
  if(body)return 'already'
  const cols=[...pop.querySelectorAll('.sb-pop-col')]
  const b=document.createElement('div');b.className='sb-pop-body';b.dataset.probeBody='1'
  pop.insertBefore(b,cols[0]);cols.forEach(c=>b.appendChild(c));return 'wrapped'
})()`
const CSS_850 = `.sb-pop-col{flex:0 1 auto !important}.sb-pop-dot{margin-left:0 !important}`
const CSS_NOTAIL = `.sb-pop-row.no-tail>.sb-pop-item{flex:0 1 auto !important}`
const CSS_CONTAIN = `.sb-pop-recent{contain:inline-size !important}`
const CSS_WRAP = `.sb-pop{display:block !important}
.sb-pop-body{display:flex !important;align-items:flex-start !important;flex-wrap:wrap !important}
.sb-pop-recent{width:auto !important}`
const JS_READ = `(() => {
  const pop=document.querySelector('.sb-pop');if(!pop)return JSON.stringify({ok:false})
  const R=e=>e?(()=>{const r=e.getBoundingClientRect();return{l:Math.round(r.left),r:Math.round(r.right),w:Math.round(r.width)}})():null
  const cols=[...pop.querySelectorAll('.sb-pop-col')].map(c=>({
    hd:((c.querySelector('.sb-pop-hd')||{}).textContent||'').trim(),
    w:Math.round(c.getBoundingClientRect().width),
    rows:[...c.querySelectorAll('.sb-pop-row')].map(rw=>{
      const span=rw.querySelector('.sb-pop-item span'),dot=rw.querySelector('.sb-pop-dot')
      const sr=span&&span.getBoundingClientRect(),dr=dot&&dot.getBoundingClientRect()
      return {name:span?span.textContent.trim():'',
        hasTail:!!rw.querySelector('.sb-pop-new,.sb-pop-drill,.sb-pop-badge'),
        noTail:rw.classList.contains('no-tail'),
        gapNameToDot:(sr&&dr)?Math.round(dr.left-sr.right):null,
        label:R(span),dot:R(dot),row:R(rw)}
    })
  }))
  const pr=pop.getBoundingClientRect()
  const rows=cols.flatMap(c=>c.rows)
  const noTailRows=rows.filter(x=>!x.hasTail)
  const tailRows=rows.filter(x=>x.hasTail)
  return JSON.stringify({ok:true,popW:Math.round(pr.width),popH:Math.round(pr.height),
    popRect:{l:Math.round(pr.left),t:Math.round(pr.top),w:Math.round(pr.width),h:Math.round(pr.height)},
    colW:cols.map(c=>c.w),colSum:cols.reduce((s,c)=>s+c.w,0),
    noTailMax:noTailRows.length?Math.max(...noTailRows.map(x=>x.gapNameToDot||0)):null,
    noTailMin:noTailRows.length?Math.min(...noTailRows.map(x=>x.gapNameToDot||0)):null,
    tailMax:tailRows.length?Math.max(...tailRows.map(x=>x.gapNameToDot||0)):null,
    rows:rows.length,noTail:noTailRows.length,cols})
})()`
const brief = (r) => r && r.ok ? '弹窗=' + String(r.popW).padStart(4) + 'px 列和=' +
  String(r.colSum).padStart(4) + ' 右侧空白=' + String(r.popW - r.colSum).padStart(4) +
  ' 无尾行名字→圆点=' + String(r.noTailMin) + '~' + String(r.noTailMax) + 'px' +
  ' 有尾行=' + String(r.tailMax) + 'px' : '读不到'

async function main () {
  const browser = await launch({})
  const page = await browser.newPage()
  await page.enable()
  await page.addInitScript(INIT)
  await page.goto(BASE, 3000)
  const lg = JSON.parse(await page.eval(JS_LOGIN(USER, PASS)))
  if (!lg.ok) { console.log('登录失败'); process.exit(2) }
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  await page.goto(BASE + '/#/inventory/purchase?kind=order', 2600)
  await page.raw.send('Page.reload', {})
  await sleep(6500)

  const out = {}
  for (const area of ['进销存', '仓配管理', '数据报表']) {
    await page.eval(JS_SWITCH(area, true))
    await sleep(420)
    await page.eval(JS_CSS(CSS_850))
    await page.eval(JS_PREP_DOTS)
    await page.eval(JS_RECENT(false))
    await sleep(150)
    console.log('\n══ 【' + area + '】══')
    const plans = [
      ['0 v850 修复态 · 无最近打开', '', false, false],
      ['1 +最近打开（现状缺陷）', '', true, false],
      ['2 +最近打开 + contain:inline-size', CSS_CONTAIN, true, false],
      ['3 +最近打开 + DOM 包裹 .sb-pop-body', CSS_WRAP, true, true],
      ['4 ③ + 无尾行不 grow（圆点贴名字）', CSS_WRAP + '\n' + CSS_NOTAIL, true, true],
    ]
    const rec = []
    for (const [label, css, recent, wrap] of plans) {
      await page.eval(JS_CSS(CSS_850 + '\n' + css))
      await page.eval(JS_WRAP(wrap))
      await page.eval(JS_RECENT(recent))
      await page.eval(JS_NO_TAIL)
      await page.eval(JS_PREP_DOTS)
      await sleep(180)
      const r = JSON.parse(await page.eval(JS_READ))
      console.log('  ' + label.padEnd(44) + ' → ' + brief(r))
      rec.push({ label, r })
      if (label.startsWith('4')) {
        await page.screenshot(SHOT + 'v851-' + (area === '进销存' ? 'psi' : area === '仓配管理' ? 'wh' : 'reports') + '-fixed.png',
          { clip: { x: Math.max(0, r.popRect.l - 8), y: Math.max(0, r.popRect.t - 8), width: r.popRect.w + 16, height: r.popRect.h + 16, scale: 2 } })
      }
      if (label.startsWith('1')) {
        await page.screenshot(SHOT + 'v851-' + (area === '进销存' ? 'psi' : area === '仓配管理' ? 'wh' : 'reports') + '-baseline.png',
          { clip: { x: Math.max(0, r.popRect.l - 8), y: Math.max(0, r.popRect.t - 8), width: r.popRect.w + 16, height: r.popRect.h + 16, scale: 2 } })
      }
    }
    out[area] = rec.map(x => ({ label: x.label, popW: x.r.popW, colSum: x.r.colSum,
      noTailMin: x.r.noTailMin, noTailMax: x.r.noTailMax, tailMax: x.r.tailMax }))
    await page.eval(JS_CSS(''))
    await page.eval(JS_WRAP(false))
    await page.eval(JS_RECENT(false))
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8')
  console.log('\n完整数据 → ' + OUT)
  await browser.close().catch(() => {})
}
main().catch((e) => { console.error('探针异常:', e); process.exit(2) })
