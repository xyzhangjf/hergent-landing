/**
 * v586b 诊断：编辑态改「加单 / 单价 / 删行」后，冲刺面板是否实时跟随（不保存）。
 * 每个动作前后面板表格逐行比对。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v586-contrib-live'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_PANEL = `(() => {
  const pop = document.querySelector('.sprint-pop')
  const card = (pop && pop.querySelector('.sprint-card.is-bare')) || document.querySelector('.sprint-card')
  if (!card) return JSON.stringify({ found: false })
  let t = null
  for (const x of card.querySelectorAll('table')) { if ((x.innerText||'').includes('本期预报贡献')) { t = x; break } }
  if (!t) return JSON.stringify({ found: false, why: 'no-table' })
  const rows = [...t.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(td => (td.innerText||'').replace(/\\s+/g,' ').trim()))
  return JSON.stringify({ found: true, rows })
})()`

const JS_CHIPPOS = `(() => { const c = document.querySelector('.sprint-chip'); if (!c) return 'NO'
  c.scrollIntoView({ block: 'center' }); const r = c.getBoundingClientRect()
  return JSON.stringify({ x: +(r.left+r.width/2).toFixed(1), y: +(r.top+r.height/2).toFixed(1) }) })()`

const JS_FOCUS = (sel, i) => `(() => {
  const list = [...document.querySelectorAll(${JSON.stringify(sel)})]
  const el = list[${i}]; if (!el) return JSON.stringify({ ok:false, n:list.length })
  el.focus(); el.select()
  const tr = el.closest('tr'); const nm = tr ? (tr.querySelector('.cell-name') ? tr.querySelector('.cell-name').value : '') : ''
  return JSON.stringify({ ok:true, n:list.length, name:nm, val:el.value })
})()`

let browser
const log = (...a) => console.log(...a)

try {
  fs.mkdirSync(OUT, { recursive: true })
  browser = await launch()
  const page = await browser.newPage()
  await page.enable()
  const move = (x, y) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 })
  const openPanel = async (pos) => { await move(40, 300); await sleep(200); await move(pos.x, pos.y); await sleep(600) }

  await page.goto(BASE, 3500)
  await page.eval(JS_LOGIN(USER, PASS))
  await page.goto(BASE + '/#/forecast', 7000)
  await sleep(3500)
  await page.eval(`(() => { const b=[...document.querySelectorAll('button')].find(x=>/^改单$/.test((x.innerText||'').trim())); if(b&&!b.disabled)b.click(); return 1 })()`)
  await sleep(2500)
  await page.eval(`(() => { const b=[...document.querySelectorAll('button')].find(x=>/^(仍要进入|确定|确认|继续)/.test((x.innerText||'').trim())); if(b)b.click(); return 1 })()`)
  await sleep(2500)

  const pos = JSON.parse(await page.eval(JS_CHIPPOS))
  await sleep(600)
  await openPanel(pos)
  let base = JSON.parse(await page.eval(JS_PANEL))
  log('基线面板:')
  ;(base.rows || []).forEach(r => log('   ', r.slice(1, 8).join(' | ')))

  // ── T1 加单（td.pt-xmtd input.cell-qty）
  let q = JSON.parse(await page.eval(JS_FOCUS('td.pt-xmtd input.cell-qty', 0)))
  log('T1 加单框:', JSON.stringify(q))
  if (q.ok) {
    await page.raw.send('Input.insertText', { text: '10' })
    await sleep(900)
    await openPanel(pos)
    const after = JSON.parse(await page.eval(JS_PANEL))
    const d = JSON.stringify(base.rows) !== JSON.stringify(after.rows)
    log('T1 加单 10 ⇒ 面板变=' + d)
    if (d) after.rows.forEach((r, i) => { if (JSON.stringify(r) !== JSON.stringify(base.rows[i])) { log('   改前:', base.rows[i].slice(1, 8).join(' | ')); log('   改后:', r.slice(1, 8).join(' | ')) } })
    base = after
  }

  // ── T2 单价（td.price input.cell-price）
  q = JSON.parse(await page.eval(JS_FOCUS('td.price input.cell-price', 0)))
  log('T2 单价框:', JSON.stringify(q))
  if (q.ok) {
    await page.raw.send('Input.insertText', { text: '500' })
    await sleep(900)
    await openPanel(pos)
    const after = JSON.parse(await page.eval(JS_PANEL))
    const d = JSON.stringify(base.rows) !== JSON.stringify(after.rows)
    log('T2 单价 500 ⇒ 面板变=' + d)
    if (d) after.rows.forEach((r, i) => { if (JSON.stringify(r) !== JSON.stringify(base.rows[i])) { log('   改前:', base.rows[i].slice(1, 8).join(' | ')); log('   改后:', r.slice(1, 8).join(' | ')) } })
    base = after
    await page.screenshot(OUT + '/编辑态-加单与单价改后.png')
  }

  // ── T3 删行（第一行删除按钮）
  const del = await page.eval(`(() => { const b=[...document.querySelectorAll('button.btn-del')][0]; if(!b) return 'NO'
    const tr=b.closest('tr'); const nm=tr&&tr.querySelector('.cell-name')?tr.querySelector('.cell-name').value:''
    b.click(); return JSON.stringify({clicked:true,name:nm}) })()`)
  log('T3 删行:', del)
  await sleep(1200)
  await page.eval(`(() => { const b=[...document.querySelectorAll('button')].find(x=>/^(确定|确认|删除|是)$/.test((x.innerText||'').trim())); if(b)b.click(); return 1 })()`)
  await sleep(1200)
  await openPanel(pos)
  const after3 = JSON.parse(await page.eval(JS_PANEL))
  const d3 = JSON.stringify(base.rows) !== JSON.stringify(after3.rows)
  log('T3 删行后 ⇒ 面板变=' + d3)
  if (d3) after3.rows.forEach((r, i) => { if (JSON.stringify(r) !== JSON.stringify(base.rows[i])) { log('   改前:', (base.rows[i]||[]).slice(1, 8).join(' | ')); log('   改后:', r.slice(1, 8).join(' | ')) } })
  await page.screenshot(OUT + '/编辑态-删行后.png')

  log('页面错误:', JSON.stringify((page.errors || []).filter(x => !/favicon|ResizeObserver/i.test(String(x))).slice(-3)))
} catch (e) {
  log('探针异常:', e && e.message)
} finally {
  if (browser) await browser.close()
}
