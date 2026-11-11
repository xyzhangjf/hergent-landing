/**
 * v851 侧栏弹窗「全量版式」只读探针：逐个打开 12 个职能区，量所有行的元素排布。
 *
 * 线上仍是 v849（v850 未上线），故在**浏览器内存**里复刻 v850 修复态：
 *   CSS  : .sb-pop-col{flex:0 1 auto} .sb-pop-dot{margin-left:0}
 *   DOM  : 圆点从 .sb-pop-item 内移到 .sb-pop-row 最末
 * 再给每行都注入一个标准圆点（模拟「所有入口都已打开」的极端），量圆点落在哪里。
 * 全程零写请求、零业务数据改动；注入只发生在 DOM/CSS 内存层。
 *
 * 用法：node .workbuddy/stage9/v851-all-areas-probe.mjs
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/stage9/v851-all-areas.json'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const BOSS_USER = JSON.stringify({ id: 2, username: USER, display_name: '版式量测',
  role: 'boss', roles: ['boss'], name: '版式量测' })

const INIT = `
;(function(){
  try { localStorage.setItem('hergent_v2_user', ${JSON.stringify(BOSS_USER)}); } catch(e){}
  var f = window.fetch;
  window.fetch = function(a,b){
    var u = (typeof a === 'string') ? a : ((a && a.url) || '');
    if (String(u).indexOf('/api/auth/permissions') >= 0)
      return Promise.reject(new Error('probe: keep perms unknown (fail-open)'));
    return f.apply(this, arguments);
  };
})();
`
const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'
const JS_FORCE_BOSS = `(() => {
  try { localStorage.setItem('hergent_v2_user', ${JSON.stringify(BOSS_USER)}); } catch(e){}
  return JSON.stringify({ok:true, role: JSON.parse(localStorage.getItem('hergent_v2_user')||'{}').role})
})()`
const JS_AREAS = `(() => JSON.stringify([...document.querySelectorAll('.sb-area-btn')]
  .map(x => (x.textContent||'').trim())))()`
const JS_SWITCH = (label) => `(() => {
  const btns=[...document.querySelectorAll('.sb-area-btn')]
  const b=btns.find(x=>(x.textContent||'').trim().indexOf(${JSON.stringify(label)})>=0)
  if(!b) return JSON.stringify({ok:false,names:btns.map(x=>(x.textContent||'').trim())})
  b.click(); return JSON.stringify({ok:true})
})()`
const JS_CLOSE = `(() => {
  const b=[...document.querySelectorAll('.sb-area-btn')].find(x=>x.getAttribute('aria-expanded')==='true')
  if(b) b.click(); return 'ok'
})()`

const CSS_FIX850 = `
.sb-pop-col{flex:0 1 auto !important}
.sb-pop-dot{margin-left:0 !important}
`
const JS_CSS = (css) => `(() => {
  let s = document.getElementById('__v851_css')
  if (!s) { s = document.createElement('style'); s.id = '__v851_css'; document.head.appendChild(s) }
  s.textContent = ${JSON.stringify(css)}
  return 'ok'
})()`

/* 把每行的圆点统一重建为「行末直接子元素」—— 等价 v850 的 DOM 结构。
   带 data-probe 标记，重复执行不会叠加。 */
const JS_PREP_DOTS = `(() => {
  const pop=document.querySelector('.sb-pop'); if(!pop) return JSON.stringify({ok:false})
  pop.querySelectorAll('.sb-pop-dot').forEach(d=>d.remove())
  pop.querySelectorAll('.sb-pop-row').forEach(r=>{
    const i=document.createElement('i'); i.className='sb-pop-dot'; i.dataset.probe='1'
    i.title='已打开'; i.setAttribute('aria-label','已打开'); r.appendChild(i)
  })
  return JSON.stringify({ok:true})
})()`
const JS_CLEAR_DOTS = `(() => {
  const pop=document.querySelector('.sb-pop'); if(!pop) return 'no popup'
  pop.querySelectorAll('.sb-pop-dot').forEach(d=>d.remove())
  return 'ok'
})()`

const JS_RECENT = (on) => `(() => {
  const pop=document.querySelector('.sb-pop'); if(!pop) return 'no popup'
  const old=pop.querySelector('[data-probe-recent]'); if(old) old.remove()
  if(!${on}) return 'off'
  const d=document.createElement('div'); d.className='sb-pop-recent'; d.dataset.probeRecent='1'
  const names=['本期预报','历史期次','采购单','销售单','库存查询','报单配置']
  d.innerHTML='<span class="sb-pop-recent-lb">最近打开</span>'+names.map(n=>
    '<a class="sb-pop-recent-chip" href="javascript:void(0)">'+n+'</a>').join('')
  pop.insertBefore(d,pop.firstChild)
  return 'on'
})()`

const JS_READ = `(() => {
  const pop = document.querySelector('.sb-pop')
  if (!pop) return JSON.stringify({ok:false,why:'no popup'})
  const R = (e) => e ? (()=>{const r=e.getBoundingClientRect();return {
    l:Math.round(r.left), r:Math.round(r.right), w:Math.round(r.width)}})() : null
  const cols = [...pop.querySelectorAll('.sb-pop-col')].map((c) => ({
    hd: ((c.querySelector('.sb-pop-hd')||{}).textContent||'').trim(),
    w: Math.round(c.getBoundingClientRect().width),
    rows: [...c.querySelectorAll('.sb-pop-row')].map((rw) => {
      const item=rw.querySelector('.sb-pop-item'), span=item&&item.querySelector('span')
      const dot=rw.querySelector('.sb-pop-dot'), neu=rw.querySelector('.sb-pop-new')
      const badge=rw.querySelector('.sb-pop-badge'), drill=rw.querySelector('.sb-pop-drill')
      const sr=span&&span.getBoundingClientRect(), nr=neu&&neu.getBoundingClientRect()
      const dr=dot&&dot.getBoundingClientRect(), rr=rw.getBoundingClientRect()
      const ir=item&&item.getBoundingClientRect()
      const extras=[badge,drill,neu,dot].filter(Boolean)
        .map(e=>e.getBoundingClientRect()).sort((a,b)=>a.left-b.left)
      const firstExtra=extras[0]||null
      return {
        name: span?span.textContent.trim():'',
        hasCreate:!!neu, hasDrill:!!drill, hasBadge:!!badge,
        row:R(rw), label:R(span), item:R(item), create:R(neu), drill:R(drill), badge:R(badge), dot:R(dot),
        gapNameToFirstExtra: (sr&&firstExtra)?Math.round(firstExtra.left-sr.right):null,
        gapNameToCreate:(sr&&nr)?Math.round(nr.left-sr.right):null,
        gapNameToDot:(sr&&dr)?Math.round(dr.left-sr.right):null,
        gapCreateToDot:(nr&&dr)?Math.round(dr.left-nr.right):null,
        gapDotToCreate:(nr&&dr)?Math.round(nr.left-dr.right):null,
        gapItemToFirstExtra:(ir&&firstExtra)?Math.round(firstExtra.left-ir.right):null,
        gapFirstExtraToRowEnd:firstExtra?Math.round(rr.right-firstExtra.right):null,
        dotInsideItem:!!(dot&&item&&item.contains(dot)),
        dotLeftOfCreate:!!(dr&&nr&&dr.left<nr.left),
        dotRightOfCreate:!!(dr&&nr&&dr.left>nr.left),
      }
    })
  }))
  const pr=pop.getBoundingClientRect()
  const cs=(e)=>e?getComputedStyle(e):null
  const col0=pop.querySelector('.sb-pop-col'), it0=pop.querySelector('.sb-pop-item')
  const dot0=pop.querySelector('.sb-pop-dot'), row0=pop.querySelector('.sb-pop-row')
  return JSON.stringify({ok:true, popW:Math.round(pr.width), popH:Math.round(pr.height),
    popRect:{l:Math.round(pr.left),t:Math.round(pr.top),w:Math.round(pr.width),h:Math.round(pr.height)},
    computed:{colFlex:cs(col0)&&cs(col0).flex, itemFlex:cs(it0)&&cs(it0).flex,
      dotMarginLeft:cs(dot0)&&cs(dot0).marginLeft, rowGap:cs(row0)&&cs(row0).gap},
    cols})
})()`

const anomalies = (r, tag) => {
  if (!r || !r.ok) return ['读不到弹窗']
  const out = []
  const rows = r.cols.flatMap(c => c.rows)
  const withCreate = rows.filter(x => x.hasCreate)
  const noCreate = rows.filter(x => !x.hasCreate)
  const dotBeforeCreate = withCreate.filter(x => x.dotLeftOfCreate)
  const farDot = noCreate.filter(x => x.gapNameToDot !== null && x.gapNameToDot > 24)
  const wideGap = rows.filter(x => x.gapNameToCreate !== null && x.gapNameToCreate > 40)
  const colSum = r.cols.reduce((s, c) => s + c.w, 0)
  if (dotBeforeCreate.length) out.push('圆点在创建按钮前 ' + dotBeforeCreate.length + ' 行')
  if (farDot.length) out.push('无创建行圆点离名字 >24px：' + farDot.length + ' 行（最大 ' +
    Math.max(...farDot.map(x => x.gapNameToDot)) + 'px）')
  if (wideGap.length) out.push('名字→创建 >40px：' + wideGap.length + ' 行（' +
    Math.min(...wideGap.map(x => x.gapNameToCreate)) + '~' +
    Math.max(...wideGap.map(x => x.gapNameToCreate)) + 'px）')
  if (r.popW - colSum > 60) out.push('弹窗比列宽总和多 ' + (r.popW - colSum) + 'px（右侧空白）')
  out.push('弹窗=' + r.popW + 'px 列宽=[' + r.cols.map(c => c.w).join(',') + ']' +
    ' 行=' + rows.length + ' 带创建=' + withCreate.length + ' 不带=' + noCreate.length +
    ' 名字→创建=' + (withCreate.length ? Math.min(...withCreate.map(x => x.gapNameToCreate)) + '~' +
      Math.max(...withCreate.map(x => x.gapNameToCreate)) + 'px' : '—') +
    ' 无创建行名字→圆点=' + (noCreate.length ? Math.min(...noCreate.map(x => x.gapNameToDot)) + '~' +
      Math.max(...noCreate.map(x => x.gapNameToDot)) + 'px' : '—'))
  return out
}

async function main () {
  const browser = await launch({})
  const page = await browser.newPage()
  await page.enable()
  await page.addInitScript(INIT)
  await page.goto(BASE, 3000)
  const lg = JSON.parse(await page.eval(JS_LOGIN(USER, PASS)))
  console.log('登录:', lg.ok ? 'ok' : JSON.stringify(lg))
  if (!lg.ok) process.exit(2)
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  await page.eval(JS_FORCE_BOSS)
  await page.goto(BASE + '/#/inventory/purchase?kind=order', 2600)
  await page.raw.send('Page.reload', {})
  await sleep(6500)
  console.log('构建号:', await page.eval(`(() => document.documentElement.dataset.build || '?')()`))
  const areas = JSON.parse(await page.eval(JS_AREAS))
  console.log('可见职能区 (' + areas.length + ')：', areas.join(' / '))

  const report = []
  for (const label of areas) {
    await page.eval(JS_CLOSE)
    const sw = JSON.parse(await page.eval(JS_SWITCH(label)))
    if (!sw.ok) { console.log('\n【' + label + '】切换失败 ' + JSON.stringify(sw)); continue }
    await sleep(420)

    // ① 线上现状（v849）
    const raw = JSON.parse(await page.eval(JS_READ))
    // ② v850 修复态：CSS + 每行末尾一个标准圆点 + 无最近打开
    await page.eval(JS_CSS(CSS_FIX850))
    await page.eval(JS_PREP_DOTS)
    await sleep(180)
    const fix = JSON.parse(await page.eval(JS_READ))
    // ③ 同上 + 最近打开（看是否撑宽 / 抖动）
    await page.eval(JS_RECENT(true))
    await sleep(180)
    const recent = JSON.parse(await page.eval(JS_READ))
    await page.eval(JS_RECENT(false))
    await page.eval(JS_CLEAR_DOTS)

    console.log('\n══ 【' + label + '】══')
    console.log('  现状 v849 : ' + anomalies(raw).slice(-1)[0])
    console.log('  修复态 v850:')
    for (const a of anomalies(fix)) console.log('    · ' + a)
    console.log('  +最近打开 : 弹窗 ' + (fix.popW) + ' → ' + (recent.popW) + 'px  ' +
      '列宽 [' + fix.cols.map(c => c.w).join(',') + '] → [' + recent.cols.map(c => c.w).join(',') + ']')
    // 明细：所有「创建」行 + 离名字最远的 5 个无创建行
    const rows = fix.cols.flatMap(c => c.rows)
    const detail = rows.filter(x => x.hasCreate).concat(
      rows.filter(x => !x.hasCreate).sort((a, b) => (b.gapNameToDot || 0) - (a.gapNameToDot || 0)).slice(0, 5))
    for (const x of detail) console.log('    - ' + x.name.padEnd(10) +
      ' 创建=' + (x.hasCreate ? '有' : '无') + ' 名字→创建=' + String(x.gapNameToCreate).padStart(4) +
      ' 名字→圆点=' + String(x.gapNameToDot).padStart(4) +
      ' 创建→圆点=' + String(x.gapCreateToDot).padStart(4) +
      ' 圆点在创建左=' + x.dotLeftOfCreate)
    report.push({ label, raw, fix, recent })
  }
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2), 'utf8')
  console.log('\n完整数据 → ' + OUT)
  await browser.close().catch(() => {})
}
main().catch((e) => { console.error('探针异常:', e); process.exit(2) })
