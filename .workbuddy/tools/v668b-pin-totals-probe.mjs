/**
 * v668b：只读排查「筛选后合计显示 0」—— 截图里筛出 1 行（报 24 提），但底部汇总条写 合计(小单位) 0。
 * 判据全是读数，不做任何写操作。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_PIN = `(() => {
  const pin = document.querySelector('.pin')
  if (!pin) return JSON.stringify({ ok: false })
  const big = pin.querySelector('.big')
  const minis = [...pin.querySelectorAll('.mini')].map(x => (x.textContent || '').replace(/\\s+/g, ' ').trim())
  return JSON.stringify({ ok: true, big: (big.textContent || '').replace(/\\s+/g, ' ').trim(), minis })
})()`

/* 逐行读：商品名 / 各客户列数量 / 合计(小单位) / 合计(箱) —— 用表头文字定位列索引，不靠 class */
const JS_ROWS = `(() => {
  const t = document.querySelector('table.tbl.cross-tbl:not(.edit-tbl)'); if (!t) return JSON.stringify({ ok: false })
  const ths = [...t.querySelectorAll('thead th')].map(x => (x.textContent || '').replace(/\\s+/g, ' ').trim())
  const ci = (frag) => ths.findIndex(x => x.includes(frag))
  const iQty = ci('合计(小单位)'), iBox = ci('合计(箱)'), iPc = ci('厂家编码'), iName = ci('商品名称')
  const trs = [...t.querySelectorAll('tbody tr.data-row')].filter(x => x.getBoundingClientRect().height > 0)
  const rows = trs.slice(0, 6).map(tr => {
    const g = (i) => i < 0 ? '?' : (tr.children[i] ? (tr.children[i].textContent || '').replace(/\\s+/g, ' ').trim() : '?')
    return { name: g(iName).slice(0, 26), code: g(iPc), qty: g(iQty), box: g(iBox),
      cells: [...tr.children].map(td => (td.textContent || '').replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 8) }
  })
  return JSON.stringify({ ok: true, n: trs.length, ths, rows })
})()`

const JS_FILTER_ONE = `(() => {
  const t = document.querySelector('table.tbl.cross-tbl:not(.edit-tbl)'); if (!t) return 'no-table'
  const th = [...t.querySelectorAll('thead th')].find(x => (x.textContent || '').includes('厂家编码'))
  if (!th) return 'no-th'
  th.querySelector('.th-funnel').click()
  return 'opened'
})()`

const JS_PICK_FIRST = `(() => {
  const p = document.querySelector('.ctx-menu.ctx-fx-menu'); if (!p) return 'no-panel'
  const all = p.querySelector('.ctx-uniq-all input')
  if (all && all.checked) all.click()
  const l = [...p.querySelectorAll('.ctx-fx-list .ctx-uniq-item')]
    .find(x => ((x.querySelector('.ctx-uniq-val') || {}).textContent || '').trim() === '130200000133')
  if (!l) return 'no-item'
  l.querySelector('input').click()
  return 'picked'
})()`

async function main() {
  const browser = await launch({})
  const page = await browser.newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9000)
  console.log('构建号:', await page.eval(`(() => document.documentElement.dataset.build || '?')()`))

  await sleep(1500)
  console.log('\n=== 无筛选 ===')
  console.log('汇总条:', await page.eval(JS_PIN))
  const r0 = JSON.parse(await page.eval(JS_ROWS))
  console.log('表头:', JSON.stringify(r0.ths))
  r0.rows.slice(0, 3).forEach(r => console.log('  ', JSON.stringify(r)))

  console.log('\n开面板:', await page.eval(JS_FILTER_ONE))
  await sleep(600)
  console.log('勾一个:', await page.eval(JS_PICK_FIRST))
  await sleep(1600)
  console.log('\n=== 筛 130200000133 ===')
  console.log('汇总条:', await page.eval(JS_PIN))
  const r1 = JSON.parse(await page.eval(JS_ROWS))
  r1.rows.forEach(r => console.log('  ', JSON.stringify(r)))
  await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v668/B1-筛选后合计.png')
  await browser.close?.()
}
main().catch(e => { console.error('异常:', e && e.message); process.exit(1) })
