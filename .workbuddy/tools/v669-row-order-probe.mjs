/**
 * v669：核对「2026-10-31 报单期次」商品行序是否已按附件模板顺序。
 * 只读：不改数据、不点保存。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_PERIOD = `(() => {
  const el = [...document.querySelectorAll('select option')].map(o => (o.textContent||'').trim()).filter(t => /报单期次/.test(t))
  const cur = [...document.querySelectorAll('select')].map(s => (s.options[s.selectedIndex]||{}).text || '').filter(t => /报单期次/.test(t))
  return JSON.stringify({ cur, all: el.slice(0, 6) })
})()`

const JS_ROWS = `(() => {
  const t = document.querySelector('table.tbl.cross-tbl:not(.edit-tbl)'); if (!t) return JSON.stringify({ ok: false })
  const ths = [...t.querySelectorAll('thead th')].map(x => (x.textContent||'').replace(/\\s+/g,' ').trim())
  const ci = f => ths.findIndex(x => x.includes(f))
  const iPc = ci('厂家编码'), iName = ci('商品名称')
  const trs = [...t.querySelectorAll('tbody tr.data-row')].filter(x => x.getBoundingClientRect().height > 0)
  const rows = trs.slice(0, 22).map(tr => {
    const g = i => i < 0 ? '?' : (tr.children[i] ? (tr.children[i].textContent||'').replace(/\\s+/g,' ').trim() : '?')
    return { code: g(iPc), name: g(iName).slice(0, 30) }
  })
  return JSON.stringify({ ok: true, total: trs.length, rows })
})()`

const EXPECT = ['130200003023', '130200003009', '130200000762', '130200004407', '130200001483',
  '130200001483', '130200001468', '130200001469', '130200001476', '130200001478',
  '130200002899', '130200001696']

async function main() {
  const b = await launch({})
  const p = await b.newPage()
  await p.enable()
  await p.goto(BASE, 3000)
  console.log('登录:', await p.eval(JS_LOGIN(USER, PASS)))
  await p.goto(BASE + '/#/forecast', 1800)
  await p.raw.send('Page.reload', {})
  await sleep(10000)
  console.log('构建号:', await p.eval(`(() => document.documentElement.dataset.build || '?')()`))
  console.log('期次下拉:', await p.eval(JS_PERIOD))

  const r = JSON.parse(await p.eval(JS_ROWS))
  if (!r.ok) { console.log('未找到汇总表'); process.exit(1) }
  console.log('可见行数:', r.total)
  console.log('--- 页面实际前 12 行 ---')
  r.rows.slice(0, 12).forEach((x, i) => console.log(`  ${String(i + 1).padStart(2)} ${x.code}  ${x.name}`))
  const got = r.rows.slice(0, EXPECT.length).map(x => x.code)
  const same = got.length === EXPECT.length && got.every((c, i) => c === EXPECT[i])
  console.log('\n顺序与模板一致:', same ? 'PASS' : 'FAIL')
  if (!same) console.log('  期望:', EXPECT.join(','), '\n  实际:', got.join(','))
  await p.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v669/汇总表-10-31-新顺序.png')
  console.log('截图已存')
  await b.close?.()
}
main().catch(e => { console.error('异常:', e && e.message); process.exit(1) })
