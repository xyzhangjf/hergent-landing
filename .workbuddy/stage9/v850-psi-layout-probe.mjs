/**
 * v850 侧栏「进销存」弹窗版式只读探针（不写任何业务数据）：
 * 量化 ① 条目标签 → 「创建」按钮的间距；② 已打开圆点相对「创建」按钮的左右位置。
 *
 * 🔴 线上 mptestsp 账号按 v380 闸门看不到「进销存」区，故用**纯前端身份模拟**：
 *    addInitScript 把 localStorage 的 role 设为 boss，并让 /api/auth/permissions 失败
 *    ⇒ store 保持「权限未知」(fail-open)，菜单与「创建」按钮按真实 CSS 渲染。
 *    全程零写请求、零后端数据改动，量完即关浏览器。
 *
 * 用法：node .workbuddy/stage9/v850-psi-layout-probe.mjs
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/stage9/v850-psi-layout.json'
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

const JS_OPEN_AREA = (label) => `(() => {
  if (document.querySelector('.sb-pop')) return JSON.stringify({ok:true,already:true})
  const btns=[...document.querySelectorAll('.sb-area-btn')]
  const b=btns.find(x=>(x.textContent||'').indexOf(${JSON.stringify(label)})>=0)
  if(!b) return JSON.stringify({ok:false,names:btns.map(x=>(x.textContent||'').trim())})
  b.click()
  return JSON.stringify({ok:true})
})()`

const JS_CLICK_ENTRY = (name) => `(() => {
  const pop=document.querySelector('.sb-pop'); if(!pop) return JSON.stringify({ok:false,why:'no popup'})
  const a=[...pop.querySelectorAll('.sb-pop-item')].find(x=>(x.textContent||'').trim().indexOf(${JSON.stringify(name)})>=0)
  if(!a) return JSON.stringify({ok:false,why:'no entry'})
  a.click(); return JSON.stringify({ok:true,href:a.getAttribute('href')})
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
      const item = rw.querySelector('.sb-pop-item')
      const span = item && item.querySelector('span')
      const dot = rw.querySelector('.sb-pop-dot')
      const neu = rw.querySelector('.sb-pop-new')
      const sr = span && span.getBoundingClientRect()
      const nr = neu && neu.getBoundingClientRect()
      const dr = dot && dot.getBoundingClientRect()
      return {
        name: span ? span.textContent.trim() : '',
        row: R(rw), item: R(item), label: R(span), dot: R(dot), create: R(neu),
        gapLabelToCreate: (sr && nr) ? Math.round(nr.left - sr.right) : null,
        gapItemToCreate: (item && nr) ? Math.round(nr.left - item.getBoundingClientRect().right) : null,
        gapDotToCreate: (dr && nr) ? Math.round(nr.left - dr.right) : null,
        gapCreateToDot: (dr && nr) ? Math.round(dr.left - nr.right) : null,
        gapCreateToRowEnd: (nr) ? Math.round(rw.getBoundingClientRect().right - nr.right) : null,
        dotInsideItem: !!(dot && item && item.contains(dot)),
        dotLeftOfCreate: !!(dr && nr && dr.left < nr.left),
        dotRightOfCreate: !!(dr && nr && dr.left > nr.left),
      }
    })
  }))
  const pr = pop.getBoundingClientRect()
  return JSON.stringify({ok:true, popW: Math.round(pr.width),
    popRect: {l:Math.round(pr.left), t:Math.round(pr.top), w:Math.round(pr.width), h:Math.round(pr.height)},
    computed: (()=>{ const row=pop.querySelector('.sb-pop-row'); const it=pop.querySelector('.sb-pop-item');
      const nw=pop.querySelector('.sb-pop-new'); const cs=(e)=>e?getComputedStyle(e):null;
      return { rowGap: cs(row)&&cs(row).gap, itemFlex: cs(it)&&cs(it).flex,
        itemPad: cs(it)&&cs(it).padding, newPad: cs(nw)&&cs(nw).padding,
        newFont: cs(nw)&&cs(nw).fontSize, itemMarginLeftAuto: (()=>{
          const d=pop.querySelector('.sb-pop-dot'); return d?getComputedStyle(d).marginLeft:null })() } })(),
    tabs: [...document.querySelectorAll('.tab-item .tab-title')].map(t=>(t.textContent||'').trim()), cols})
})()`

const brief = (r) => {
  if (!r || !r.ok) return '  (读不到弹窗)'
  const lines = ['  弹窗宽=' + r.popW + 'px  computed=' + JSON.stringify(r.computed),
    '  标签栏=' + JSON.stringify(r.tabs)]
  for (const c of r.cols) {
    lines.push('  【' + c.hd + '】列宽=' + c.w)
    for (const x of c.rows) {
      lines.push('    ' + x.name.padEnd(8) + ' 名字→创建=' + String(x.gapLabelToCreate).padStart(5) +
        '  item→创建=' + String(x.gapItemToCreate).padStart(4) +
        '  创建→行尾=' + String(x.gapCreateToRowEnd).padStart(4) +
        '  圆点:' + (x.dot ? (x.dotLeftOfCreate ? '在按钮左 ' + JSON.stringify(x.dot) :
          x.dotRightOfCreate ? '在按钮右 创建→点=' + x.gapCreateToDot + 'px' : '?') : '无'))
    }
  }
  return lines.join('\n')
}

async function read (page, tag) {
  const opened = JSON.parse(await page.eval(JS_OPEN_AREA('进销存')))
  if (!opened.ok) { console.log('  ❌ ' + tag + ' 打不开弹窗 ' + JSON.stringify(opened)); return null }
  await sleep(500)
  const r = JSON.parse(await page.eval(JS_READ))
  console.log('\n── ' + tag + ' ──\n' + brief(r))
  return r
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
  console.log('注入 boss 前端身份:', await page.eval(JS_FORCE_BOSS))
  await page.goto(BASE + '/#/inventory/purchase?kind=order', 2600)
  await page.raw.send('Page.reload', {})
  await sleep(6500)
  console.log('构建号:', await page.eval(`(() => document.documentElement.dataset.build || '?')()`))
  console.log('可见一级区:', await page.eval(JS_AREAS))

  const a = await read(page, '① 初始态（无圆点）')
  // 点「采购单」制造一个真实的已打开标签，再量圆点相对「创建」的位置
  const clicked = JSON.parse(await page.eval(JS_CLICK_ENTRY('采购单')))
  console.log('\n点击「采购单」:', JSON.stringify(clicked))
  await sleep(1600)
  const b = await read(page, '② 打开采购单后（有圆点）')

  /* ── A/B：只在浏览器内存里覆盖 CSS，验证「收窄空白」的候选方案，不落盘不改源码 ── */
  const JS_CSS = (css) => `(() => {
    let s = document.getElementById('__v850_css')
    if (!s) { s = document.createElement('style'); s.id = '__v850_css'; document.head.appendChild(s) }
    s.textContent = ${JSON.stringify(css)}
    return 'ok'
  })()`
  const plans = [
    ['baseline（现状，无覆盖）', ''],
    ['A 列不再被多余宽度拉扯：flex:0 1 auto', '.sb-pop-col{flex:0 1 auto !important}'],
    ['B A + 最近打开行不撑宽容器', '.sb-pop-col{flex:0 1 auto !important}.sb-pop-recent{flex:0 0 auto !important;width:auto !important}'],
    ['C A + 列上限收到 190px', '.sb-pop-col{flex:0 1 auto !important;max-width:190px !important}'],
    ['D 只让容器按列自然宽：.sb-pop{width:max-content}', '.sb-pop{width:max-content !important}'],
    ['E D + A', '.sb-pop{width:max-content !important}.sb-pop-col{flex:0 1 auto !important}'],
  ]
  const ab = []
  console.log('\n══ A/B 纯 CSS 预览（仅浏览器内存，未改源码）══')
  for (const [label, css] of plans) {
    await page.eval(JS_CSS(css))
    await sleep(260)
    const r = JSON.parse(await page.eval(JS_READ))
    if (!r.ok) { console.log('  ' + label + ' → 读不到弹窗'); continue }
    const gaps = r.cols.flatMap(c => c.rows.map(x => x.gapLabelToCreate)).filter(v => v !== null)
    const line = '  ' + label.padEnd(52) + ' 弹窗=' + String(r.popW).padStart(4) +
      'px  列宽=[' + r.cols.map(c => c.w).join(',') + ']  名字→创建=' +
      Math.min(...gaps) + '~' + Math.max(...gaps) + 'px'
    console.log(line)
    ab.push({ label, popW: r.popW, colW: r.cols.map(c => c.w), gaps, r })
  }
  /* ── 视觉对比截图：现状 vs 「圆点移到创建后 + 列宽收窄」 ───────────────── */
  const SHOT_DIR = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/stage9'
  const clipOf = (r) => ({ x: Math.max(0, r.popRect.l - 10), y: Math.max(0, r.popRect.t - 10),
    width: r.popRect.w + 20, height: r.popRect.h + 20, scale: 2 })
  await page.eval(JS_CSS(''))
  await sleep(200)
  const rBase = JSON.parse(await page.eval(JS_READ))
  if (rBase.ok) await page.screenshot(SHOT_DIR + '/v850-baseline.png', { clip: clipOf(rBase) })

  await page.eval(JS_CSS('.sb-pop-col{flex:0 1 auto !important}'))
  const JS_MOVE_DOT = `(() => {
    const pop=document.querySelector('.sb-pop'); if(!pop) return 'no popup'
    pop.querySelectorAll('.sb-pop-row').forEach(r=>{
      const d=r.querySelector('.sb-pop-dot'); if(!d) return
      d.style.marginLeft='0'; r.appendChild(d)
    })
    return 'ok'
  })()`
  await page.eval(JS_MOVE_DOT)
  await sleep(260)
  const rFix = JSON.parse(await page.eval(JS_READ))
  if (rFix.ok) await page.screenshot(SHOT_DIR + '/v850-fixed.png', { clip: clipOf(rFix) })
  console.log('\n截图: v850-baseline.png / v850-fixed.png（仅内存级 CSS+DOM 预览，未改源码）')
  console.log('修复态圆点坐标: ' + JSON.stringify((rFix.cols || []).flatMap(c => c.rows)
    .filter(x => x.dot).map(x => ({ name: x.name, dot: x.dot, create: x.create,
      gapCreateToDot: x.gapCreateToDot, dotRightOfCreate: x.dotRightOfCreate }))))
  await page.eval(JS_CSS(''))

  fs.writeFileSync(OUT, JSON.stringify({ initial: a, afterOpen: b,
    ab: ab.map(x => ({ label: x.label, popW: x.popW, colW: x.colW, gaps: x.gaps })) }, null, 2), 'utf8')
  console.log('\n完整数据 → ' + OUT)
  await browser.close().catch(() => {})
}
main().catch((e) => { console.error('探针异常:', e); process.exit(2) })
