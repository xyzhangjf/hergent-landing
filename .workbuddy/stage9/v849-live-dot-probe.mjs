/**
 * v849 线上真机探针（只读，不写任何业务数据）：
 * 用真实登录会话在浏览器里打开侧栏「预报订单管理」弹窗，数 `.sb-pop-dot`。
 *
 * 覆盖：① 未打开 ⇒ 0 圆点；② 打开「本期预报」⇒ 只有它亮（复现路径）；
 *       ③ 再开「历史期次」「报单对象」⇒ 各亮各的；④ 关掉其中一个 ⇒ 只少它自己；
 *       ⑤ 点一个子页入口 ⇒ 最近打开按完整身份落盘。
 *
 * 用法：node .workbuddy/stage9/v849-live-dot-probe.mjs
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_OPEN_AREA = `(() => {
  if (document.querySelector('.sb-pop')) return JSON.stringify({ok:true,already:true})
  const btns=[...document.querySelectorAll('.sb-area-btn')]
  const b=btns.find(x=>(x.textContent||'').indexOf('预报订单管理')>=0)
  if(!b) return JSON.stringify({ok:false,names:btns.map(x=>(x.textContent||'').trim())})
  b.click()
  return JSON.stringify({ok:true})
})()`

const JS_READ = `(() => {
  const pop=document.querySelector('.sb-pop')
  if(!pop) return JSON.stringify({ok:false,why:'no popup'})
  const rows=[...pop.querySelectorAll('.sb-pop-row')].map(r=>{
    const a=r.querySelector('.sb-pop-item')
    return {name:(a?a.textContent:'').trim().replace(/\\s+/g,' '),dot:!!r.querySelector('.sb-pop-dot'),
            cur:!!(a&&a.classList.contains('cur'))}
  })
  return JSON.stringify({
    ok:true, rows, dots:rows.filter(r=>r.dot).map(r=>r.name),
    chips:[...pop.querySelectorAll('.sb-pop-recent-chip')].map(c=>(c.textContent||'').trim()),
    tabs:[...document.querySelectorAll('.tab-item .tab-title')].map(t=>(t.textContent||'').trim())
  })
})()`

const JS_CLOSE_TAB = (title) => `(() => {
  const c=[...document.querySelectorAll('.tab-item .tab-close')]
    .find(x=>(x.getAttribute('title')||'').indexOf(${JSON.stringify(title)})>=0)
  if(!c) return JSON.stringify({ok:false,titles:[...document.querySelectorAll('.tab-item .tab-title')].map(t=>(t.textContent||'').trim())})
  c.click(); return JSON.stringify({ok:true})
})()`

const JS_CLICK_ENTRY = (name) => `(() => {
  const pop=document.querySelector('.sb-pop'); if(!pop) return JSON.stringify({ok:false,why:'no popup'})
  const a=[...pop.querySelectorAll('.sb-pop-item')].find(x=>(x.textContent||'').trim().indexOf(${JSON.stringify(name)})>=0)
  if(!a) return JSON.stringify({ok:false,why:'no entry'})
  a.click(); return JSON.stringify({ok:true,href:a.getAttribute('href')})
})()`

const JS_RECENTS = `(() => JSON.stringify(JSON.parse(localStorage.getItem('hergent_recent_pages')||'[]')))()`

let pass = 0, fail = 0
const ok = (cond, label, extra = '') => {
  if (cond) { pass++; console.log('  ✅ ' + label + (extra ? '  ' + extra : '')) }
  else { fail++; console.log('  ❌ ' + label + (extra ? '  → ' + extra : '')) }
}

async function readPopup (page, tag) {
  const opened = JSON.parse(await page.eval(JS_OPEN_AREA))
  if (!opened.ok) { console.log('  ❌ 打不开弹窗', JSON.stringify(opened)); fail++; return null }
  await sleep(450)
  const r = JSON.parse(await page.eval(JS_READ))
  if (!r.ok) { console.log('  ❌ 读不到弹窗', JSON.stringify(r)); fail++; return null }
  console.log(`  [${tag}] 标签=${JSON.stringify(r.tabs)}  圆点=${JSON.stringify(r.dots)}  条目数=${r.rows.length}`)
  return r
}

async function main () {
  const browser = await launch({})
  const page = await browser.newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  const lg = JSON.parse(await page.eval(JS_LOGIN(USER, PASS)))
  console.log('登录:', lg.ok ? 'ok' : JSON.stringify(lg))
  if (!lg.ok) process.exit(2)
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  await page.goto(BASE + '/#/workbench', 2500)
  await page.raw.send('Page.reload', {})
  await sleep(6500)
  console.log('构建号:', await page.eval(`(() => document.documentElement.dataset.build || '?')()`))

  // ① 未打开任何预报子页
  let r = await readPopup(page, '工作台（未开预报）')
  ok(r && r.dots.length === 0, '未打开任何预报功能 ⇒ 弹窗 0 个圆点', r ? JSON.stringify(r.dots) : '')

  // ② 复现路径：打开「本期预报」
  await page.goto(BASE + '/#/forecast', 2600)
  await sleep(2600)
  r = await readPopup(page, '只开本期预报')
  ok(r && r.dots.length === 1 && r.dots[0].indexOf('本期预报') >= 0,
    '打开「本期预报」⇒ 只有它亮（不再整组 7 条）', r ? JSON.stringify(r.dots) : '')

  // ③ 多开：历史期次 + 报单对象
  await page.goto(BASE + '/#/forecast?tab=history', 2400)
  await sleep(2400)
  r = await readPopup(page, '再开历史期次')
  ok(r && r.dots.length === 2 && r.dots.some((x) => x.indexOf('历史期次') >= 0),
    '再开「历史期次」⇒ 新增它自己那颗，本期预报仍在', r ? JSON.stringify(r.dots) : '')
  await page.goto(BASE + '/#/forecast?tab=config', 2400)
  await sleep(2400)
  r = await readPopup(page, '再开报单对象')
  ok(r && r.dots.length === 3 && r.dots.some((x) => x.indexOf('报单对象') >= 0),
    '再开「报单对象」⇒ 3 颗，各入口互不影响', r ? JSON.stringify(r.dots) : '')

  // ④ 关掉一个标签 ⇒ 只少它自己
  const cl = JSON.parse(await page.eval(JS_CLOSE_TAB('历史期次')))
  await sleep(900)
  r = await readPopup(page, '关掉历史期次')
  ok(cl.ok && r && r.dots.length === 2 && !r.dots.some((x) => x.indexOf('历史期次') >= 0),
    '关掉「历史期次」标签 ⇒ 只消失它自己的圆点', JSON.stringify({ cl, dots: r && r.dots }))

  // ⑤ 最近打开按完整身份落盘（点「商品目标」）
  const clicked = JSON.parse(await page.eval(JS_CLICK_ENTRY('商品目标')))
  await sleep(1200)
  const rec = JSON.parse(await page.eval(JS_RECENTS))
  const hit = rec.find((x) => x && x.query && x.query.tab === 'target')
  ok(clicked.ok && !!hit, '点「商品目标」⇒ 最近打开记成 {path:/forecast,query:{tab:target}}',
    JSON.stringify({ clicked, first: rec[0] }))

  console.log(`\n══ 线上真机结果: ${pass} 通过 / ${fail} 失败 ══`)
  await browser.close().catch(() => {})
  process.exit(fail === 0 ? 0 : 1)
}
main().catch((e) => { console.error('探针异常:', e); process.exit(2) })
