/**
 * v670：核对「永辉编码」列已出现在汇总表、行数=175、行序按模板；
 * 并模拟**老用户 localStorage 里没有该列**的情形，确认新列仍自动落位在「厂家编码」之后。
 * 全程只读：不点保存、不改数据。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn', USER = 'mptestsp', PASS = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const p = (n, c, d = '') => console.log(c ? 'PASS' : 'FAIL', n, d)

const JS_LOGIN = (u, pw) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(pw) + '})})'
  + '.then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_SURVEY = `(() => {
  const t = document.querySelector('table.tbl.cross-tbl:not(.edit-tbl)'); if (!t) return JSON.stringify({ ok:false })
  const ths = [...t.querySelectorAll('thead th')].map(x => (x.textContent||'').replace(/\\s+/g,' ').trim())
  const ci = f => ths.findIndex(x => x.includes(f))
  const trs = [...t.querySelectorAll('tbody tr.data-row')].filter(x => x.getBoundingClientRect().height > 0)
  const iPc = ci('厂家编码'), iYh = ci('永辉编码'), iName = ci('商品名称')
  const rows = trs.slice(0, 12).map(tr => {
    const g = i => i < 0 ? '?' : (tr.children[i] ? (tr.children[i].textContent||'').replace(/\\s+/g,' ').trim() : '?')
    return { code:g(iPc), yh:g(iYh), name:g(iName).slice(0,28) }
  })
  const yhFilled = trs.filter(tr => iYh >= 0 && (tr.children[iYh].textContent||'').trim() && (tr.children[iYh].textContent||'').trim() !== '—').length
  /* 🔴 虚拟滚动只渲染首屏（实测 22 行）—— 用页面自己的汇总条文字取总行数，别数 tr */
  /* ⚠️ 用 textContent 而不是 innerText：headless 下 innerText 对部分容器返回空串，
     实测把「N 个商品」整条读成 -1（判据失效却不报错） */
  const bodyTxt = ((document.querySelector('.pin') || document.body).textContent || '')
  /* 汇总条在**无筛选**时写的是「N 个商品 · M 个报单单元」（「筛选后 X / 共 Y 行」只在有列筛选时出现） */
  const m = bodyTxt.match(/(\d+)\s*个商品/) || bodyTxt.match(/共\s*(\d+)\s*行/)
  const totalAll = m ? Number(m[1]) : -1
  return JSON.stringify({ ok:true, total: trs.length, totalAll, iYh, iPc, yhFilled,
    headers: ths.slice(0, 12), rows })
})()`

/* 把 localStorage 里的列配置「退回旧版」：删掉 yonghui_code，模拟老用户 */
const JS_DOWNGRADE_CFG = `(() => {
  const k = 'forecast_cols_v1'
  const raw = localStorage.getItem(k)
  if (!raw) return JSON.stringify({ ok:false, why:'无本地列配置（新用户）' })
  let cfg; try { cfg = JSON.parse(raw) } catch(e) { return JSON.stringify({ ok:false, why:'解析失败' }) }
  if (!cfg.order) return JSON.stringify({ ok:false, why:'无 order' })
  const before = cfg.order.length
  cfg.order = cfg.order.filter(c => c.key !== 'yonghui_code')
  if (cfg.vis) delete cfg.vis.yonghui_code
  localStorage.setItem(k, JSON.stringify(cfg))
  return JSON.stringify({ ok:true, before, after: cfg.order.length })
})()`

/** 数据层直查：汇总接口里 imported_products 的行数 = 本期清单行数（比数 DOM 可靠） */
const JS_API_COUNT = `fetch('/api/forecast-submissions/summary?period_id=40',{headers:{'Authorization':'Bearer '+(localStorage.getItem('hergent_v2_token')||'')}})
  .then(r=>r.json()).then(d=>JSON.stringify({ ok:true, imported:(d.imported_products||[]).length,
    rows:(d.rows||[]).length, yhFilled:(d.imported_products||[]).filter(x=>String(x.yonghui_code||'').trim()).length }))
  .catch(e=>JSON.stringify({ok:false,err:String(e)}))`

const EXPECT = ['130200003023', '130200003009', '130200000762', '130200004407',
  '130200001483', '130200001468', '130200001469', '130200001476']

async function main() {
  const b = await launch({}); const pg = await b.newPage(); await pg.enable()
  await pg.goto(BASE, 3000)
  console.log('登录:', await pg.eval(JS_LOGIN(USER, PASS)))
  await pg.goto(BASE + '/#/forecast', 1800)
  await pg.raw.send('Page.reload', {}); await sleep(11000)
  console.log('构建号:', await pg.eval(`(() => document.documentElement.dataset.build || '?')()`))

  // ① 首次进入（干净 profile = 新用户路径，走 defaultColOrder）
  let r = JSON.parse(await pg.eval(JS_SURVEY))
  if (!r.ok) { console.log('未找到汇总表'); process.exit(1) }
  console.log('\n表头前 12 列:', JSON.stringify(r.headers))
  p('A1 「永辉编码」列已出现', r.iYh >= 0, '列位=' + r.iYh)
  p('A2 紧跟「厂家编码」之后', r.iYh >= 0 && r.iYh === r.iPc + 1, `厂家编码=${r.iPc} 永辉编码=${r.iYh}`)
  const api = JSON.parse(await pg.eval(JS_API_COUNT))
  console.log('接口:', JSON.stringify(api))
  p('A3 本期清单 = 175 行（接口 imported_products）', api.ok && api.imported === 175, 'imported=' + api.imported)
  p('A3b 接口下发的永辉编码非空数 = 75', api.ok && api.yhFilled === 75, '非空=' + api.yhFilled)
  p('A4 首屏可见行里该列有值（22 行中应多数有值）', r.yhFilled >= 15, `有值=${r.yhFilled}/${r.total}`)
  console.log('--- 前 12 行（编码 / 永辉 / 名称）---')
  r.rows.forEach((x, i) => console.log(`  ${String(i + 1).padStart(2)} ${x.code.padEnd(14)} ${(x.yh||'').padEnd(9)} ${x.name}`))
  const codes = r.rows.map(x => x.code).filter(Boolean)
  p('A5 前 8 行编码与模板一致', EXPECT.every((c, i) => codes[i] === c), codes.slice(0, 8).join(','))

  // ② 模拟老用户：删掉本地配置里的新列 → reload → 应自动补回且仍紧跟厂家编码
  console.log('\n降级本地列配置:', await pg.eval(JS_DOWNGRADE_CFG))
  await pg.raw.send('Page.reload', {}); await sleep(10000)
  const r2 = JSON.parse(await pg.eval(JS_SURVEY))
  p('B1 老配置下新列仍出现', r2.ok && r2.iYh >= 0, '列位=' + (r2 && r2.iYh))
  p('B2 老配置下落位仍在厂家编码之后', r2.ok && r2.iYh === r2.iPc + 1, `厂家编码=${r2 && r2.iPc} 永辉编码=${r2 && r2.iYh}`)
  const api2 = JSON.parse(await pg.eval(JS_API_COUNT))
  p('B3 老配置下清单仍 175 行', api2.ok && api2.imported === 175, 'imported=' + api2.imported)

  await pg.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v670/汇总表-永辉编码列.png')
  console.log('\n截图已存 outputs/v670/汇总表-永辉编码列.png')
  await b.close?.()
}
main().catch(e => { console.error('异常:', e && e.message); process.exit(1) })
