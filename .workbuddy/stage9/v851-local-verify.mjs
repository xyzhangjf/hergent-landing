/**
 * v851 本地真机验证：跑**真实构建产物**（dist/），不注入任何 CSS 覆盖。
 *
 * 与线上探针的差别：线上仍是旧版，只能靠内存模拟；这里量的是 Shell.vue 改完后的
 * 真实 CSS + 真实 DOM 结构。只做两类无副作用的 DOM 注入：
 *   ① 往「最近打开」行补 6 个 chip（制造最宽场景）
 *   ② 给每行补一个标准圆点（模拟「所有入口都已打开」，位置按真实模板的两处分支）
 * 静态服务：python3 -m http.server 8899 --bind 127.0.0.1 --directory dist
 * 用法：node .workbuddy/stage9/v851-local-verify.mjs
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_LOCAL || 'http://127.0.0.1:8899'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/stage9/v851-local-verify.json'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const BOSS = JSON.stringify({ id: 2, username: 'probe', display_name: '版式验证',
  role: 'boss', roles: ['boss'], name: '版式验证' })

const INIT = `;(function(){
  try { document.cookie='hergent_auth=1; path=/'; } catch(e){}
  try {
    localStorage.setItem('hergent_v2_user', ${JSON.stringify(BOSS)});
    localStorage.setItem('hergent_v2_tenant','1');
    localStorage.setItem('hergent_v2_token','probe');
  } catch(e){}
  var f=window.fetch;
  window.fetch=function(a,b){
    var u=(typeof a==='string')?a:((a&&a.url)||'');
    if(String(u).indexOf('/api/')>=0){
      if(String(u).indexOf('permissions')>=0) return Promise.reject(new Error('probe: fail-open'));
      return Promise.resolve(new Response('{}',{status:200,headers:{'Content-Type':'application/json'}}));
    }
    return f.apply(this,arguments);
  };
})();`

const JS_AREAS = `(() => JSON.stringify([...document.querySelectorAll('.sb-area-btn')]
  .map(x=>(x.textContent||'').trim())))()`
const JS_CLOSE = `(() => {
  const b=[...document.querySelectorAll('.sb-area-btn')].find(x=>x.getAttribute('aria-expanded')==='true')
  if(b)b.click();return 'ok'
})()`
const JS_SWITCH = (label) => `(() => {
  const b=[...document.querySelectorAll('.sb-area-btn')].find(x=>(x.textContent||'').trim().indexOf(${JSON.stringify(label)})>=0)
  if(!b)return JSON.stringify({ok:false});b.click();return JSON.stringify({ok:true})
})()`
const JS_CLEAN = `(() => {
  const pop=document.querySelector('.sb-pop');if(!pop)return 'no popup'
  pop.querySelectorAll('[data-probe-recent]').forEach(d=>d.remove())
  pop.querySelectorAll('.sb-pop-dot').forEach(d=>d.remove())
  return 'ok'
})()`
/* 🔴 Shell.vue 的样式是 **scoped**：`.sb-pop-recent[data-v-xxx]`。手动 createElement
   出来的元素不带这个属性 ⇒ 吃不到真实 CSS（会把 0 宽的裸 div 当成 chip 行，量出假红）。
   注入前必须把弹窗元素的 data-v-xxx 原样补到每个注入节点上。 */
const JS_RECENT = (on) => `(() => {
  const pop=document.querySelector('.sb-pop');if(!pop)return 'no popup'
  const old=pop.querySelector('[data-probe-recent]');if(old)old.remove()
  if(!${on})return 'off'
  const scope=[...pop.attributes].map(x=>x.name).find(n=>n.indexOf('data-v-')===0)||''
  const d=document.createElement('div');d.className='sb-pop-recent';d.dataset.probeRecent='1'
  if(scope)d.setAttribute(scope,'')
  const names=['本期预报','历史期次','采购单','销售单','库存查询','报单配置']
  d.innerHTML='<span class="sb-pop-recent-lb">最近打开</span>'+names.map(n=>
    '<a class="sb-pop-recent-chip" href="javascript:void(0)">'+n+'</a>').join('')
  d.querySelectorAll('*').forEach(e=>{if(scope)e.setAttribute(scope,'')})
  pop.insertBefore(d,pop.querySelector('.sb-pop-body')||pop.firstChild)
  return 'on'
})()`
/* 按真实模板的两处分支放圆点：有常驻按钮⇒行末；没有⇒条目链接内紧跟名字 */
const JS_DOTS = `(() => {
  const pop=document.querySelector('.sb-pop');if(!pop)return 'no popup'
  const scope=[...pop.attributes].map(x=>x.name).find(n=>n.indexOf('data-v-')===0)||''
  pop.querySelectorAll('.sb-pop-dot').forEach(d=>d.remove())
  pop.querySelectorAll('.sb-pop-row').forEach(r=>{
    const item=r.querySelector('.sb-pop-item'),span=item&&item.querySelector('span')
    const tail=!!r.querySelector('.sb-pop-new,.sb-pop-drill')
    const i=document.createElement('i');i.className='sb-pop-dot';i.dataset.probe='1'
    if(scope)i.setAttribute(scope,'')
    if(tail)r.appendChild(i); else if(span)span.after(i)
  });return 'ok'
})()`
const JS_READ = `(() => {
  const pop=document.querySelector('.sb-pop');if(!pop)return JSON.stringify({ok:false})
  const R=e=>e?(()=>{const r=e.getBoundingClientRect();return{l:Math.round(r.left),r:Math.round(r.right),w:Math.round(r.width)}})():null
  const cols=[...pop.querySelectorAll('.sb-pop-col')].map(c=>({
    w:Math.round(c.getBoundingClientRect().width),
    hd:((c.querySelector('.sb-pop-hd')||{}).textContent||'').trim(),
    rows:[...c.querySelectorAll('.sb-pop-row')].map(rw=>{
      const item=rw.querySelector('.sb-pop-item'),span=item&&item.querySelector('span')
      const dots=[...rw.querySelectorAll('.sb-pop-dot')]
      const dot=dots[0]||null
      const tails=[...rw.querySelectorAll('.sb-pop-new,.sb-pop-drill,.sb-pop-badge')]
      const sr=span&&span.getBoundingClientRect(),dr=dot&&dot.getBoundingClientRect()
      const lastTail=tails.length?tails[tails.length-1].getBoundingClientRect():null
      const nr=rw.querySelector('.sb-pop-new')&&rw.querySelector('.sb-pop-new').getBoundingClientRect()
      return {name:span?span.textContent.trim():'',hasTail:tails.length>0,
        dotCount:dots.length,dotInItem:!!(dot&&item&&item.contains(dot)),
        label:R(span),dot:R(dot),create:R(rw.querySelector('.sb-pop-new')),
        gapNameToDot:(sr&&dr)?Math.round(dr.left-sr.right):null,
        gapNameToCreate:(sr&&nr)?Math.round(nr.left-sr.right):null,
        dotAfterTail:!!(dr&&lastTail&&dr.left>=lastTail.right-1),
        dotBeforeTail:!!(dr&&lastTail&&dr.left<lastTail.left)}
    })
  }))
  const pr=pop.getBoundingClientRect()
  const recent=pop.querySelector('.sb-pop-recent')
  return JSON.stringify({ok:true,popW:Math.round(pr.width),
    colSum:cols.reduce((s,c)=>s+c.w,0),colW:cols.map(c=>c.w),
    hasRecent:!!recent,recentChips:recent?recent.querySelectorAll('.sb-pop-recent-chip').length:0,
    hasBody:!!pop.querySelector('.sb-pop-body'),
    popDisplay:getComputedStyle(pop).display,
    cols})
})()`

function check (r, label) {
  const rows = r.cols.flatMap(c => c.rows)
  const bad = []
  const num = (v) => v === null ? '—' : v
  if (!r.hasBody) bad.push('缺少 .sb-pop-body')
  if (r.popDisplay !== 'block') bad.push('.sb-pop display=' + r.popDisplay)
  if (r.popW - r.colSum > 20) bad.push('弹窗比列和多 ' + (r.popW - r.colSum) + 'px')
  const tailRows = rows.filter(x => x.hasTail), plainRows = rows.filter(x => !x.hasTail)
  const multiDot = rows.filter(x => x.dotCount !== 1)
  if (multiDot.length) bad.push('圆点数≠1 的行 ' + multiDot.length)
  const tailWrong = tailRows.filter(x => !x.dotAfterTail || x.dotInItem)
  if (tailWrong.length) bad.push('有按钮行圆点没排在按钮后 ' + tailWrong.length)
  const plainWrong = plainRows.filter(x => !x.dotInItem || x.gapNameToDot > 14)
  if (plainWrong.length) bad.push('无按钮行圆点没紧跟名字 ' + plainWrong.length)
  const wideCreate = rows.filter(x => x.gapNameToCreate !== null && x.gapNameToCreate > 40)
  if (wideCreate.length) bad.push('名字→创建 >40px ' + wideCreate.length)
  const gPlain = plainRows.map(x => x.gapNameToDot).filter(v => v !== null)
  const gCreate = rows.map(x => x.gapNameToCreate).filter(v => v !== null)
  return { label, ok: bad.length === 0, bad, popW: r.popW, colSum: r.colSum,
    rows: rows.length, tail: tailRows.length, plain: plainRows.length,
    gapPlain: gPlain.length ? Math.min(...gPlain) + '~' + Math.max(...gPlain) : '—',
    gapCreate: gCreate.length ? Math.min(...gCreate) + '~' + Math.max(...gCreate) : '—',
    recentChips: r.recentChips }
}

async function main () {
  const browser = await launch({ extraArgs: ['--no-proxy-server'] })
  const page = await browser.newPage()
  await page.enable()
  await page.addInitScript(INIT)
  await page.goto(BASE + '/#/', 3000)
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  await page.raw.send('Page.reload', {})
  await sleep(5200)
  const areas = JSON.parse(await page.eval(JS_AREAS))
  console.log('本地构建产物：' + BASE + '  构建号=' +
    await page.eval(`(() => document.documentElement.dataset.build || '?')()`))
  console.log('可见职能区 (' + areas.length + ')：' + areas.join(' / '))
  if (!areas.length) { console.log('❌ 前端没渲染出侧栏（登录态模拟失败）'); process.exit(2) }

  const report = []
  let fail = 0
  for (const label of areas) {
    await page.eval(JS_CLOSE)
    await page.eval(JS_SWITCH(label))
    await sleep(320)
    await page.eval(JS_CLEAN)
    await page.eval(JS_DOTS)
    await sleep(120)
    const plain = JSON.parse(await page.eval(JS_READ))
    // 制造 6 个 chip 的「最近打开」行，看弹窗是否被撑宽
    await page.eval(JS_RECENT(true))
    await sleep(140)
    const withRecent = JSON.parse(await page.eval(JS_READ))
    const c1 = check(plain, label + ' 无最近打开')
    const c2 = check(withRecent, label + ' +6 chip')
    if (withRecent.popW - plain.popW > 4) c2.bad.push('最近打开把弹窗撑宽 ' +
      (withRecent.popW - plain.popW) + 'px'), c2.ok = false
    for (const c of [c1, c2]) {
      if (!c.ok) fail++
      console.log((c.ok ? '  ✅ ' : '  ❌ ') + c.label.padEnd(24) +
        ' 弹窗=' + String(c.popW).padStart(4) + ' 列和=' + String(c.colSum).padStart(4) +
        ' 行=' + String(c.rows).padStart(3) + ' 有按钮=' + String(c.tail).padStart(2) +
        ' 无按钮=' + String(c.plain).padStart(3) +
        ' 无按钮行名字→点=' + String(c.gapPlain).padStart(7) +
        ' 名字→创建=' + String(c.gapCreate).padStart(7) +
        (c.bad.length ? '  ⇐ ' + c.bad.join('；') : ''))
    }
    report.push({ label, plain: c1, withRecent: c2 })
    await page.eval(JS_CLEAN)
    await page.eval(JS_RECENT(false))
  }
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2), 'utf8')
  console.log('\n══ 本地真机验证：' + (areas.length * 2 - fail) + ' 通过 / ' + fail + ' 失败 ══')
  console.log('完整数据 → ' + OUT)
  await browser.close().catch(() => {})
  process.exit(fail === 0 ? 0 : 1)
}
main().catch((e) => { console.error('探针异常:', e); process.exit(2) })
