/**
 * v633b A/B：确认「1440/1366/1280 工具行折行」的**唯一真凶**是不是 .row-more（188.3px），
 * 并给出三条候选修法的实测余量，再决定改哪条。
 *
 * 三条候选（同一页面、同一状态，只改一个变量）：
 *   A 现状
 *   B 隐藏 .grid-ctl-row .row-more
 *   C 换成短文案「868 个未显示」
 *   D 短文案 + 去 icon 间距（只看宽度是否够）
 *
 * 判据纪律：
 *   ① 行高 34=单行 / 68-74=两行（实测基线，别用 top 去重，垂直居中差 3px 会误判）
 *   ② 必须**注入克隆件**才准：直接改 DOM 会让 flex 重排，但要等 rAF + 双帧
 *   ③ 余量 = 可用宽 - 子元素宽之和 - gap×n - 各元素 margin（v621g 教训：margin 不计入 rect）
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const WIDTHS = [1512, 1440, 1366, 1280]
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

const JS_M = `(() => {
  const area = document.querySelector('.grid-area')
  const row = area && area.querySelector('.grid-ctl-row')
  if (!row) return JSON.stringify({ ok:false })
  const rr = row.getBoundingClientRect()
  const kids = [...row.children].filter(k => k.getBoundingClientRect().width > 0)
  const items = kids.map(k => {
    const r = k.getBoundingClientRect(), cs = getComputedStyle(k)
    return { c:(k.className||k.tagName).toString().slice(0,30), w:+r.width.toFixed(1),
      ml:parseFloat(cs.marginLeft)||0, mr:parseFloat(cs.marginRight)||0 }
  })
  const cs = getComputedStyle(row)
  const gap = parseFloat(cs.columnGap) || 0
  const padL = parseFloat(cs.paddingLeft)||0, padR = parseFloat(cs.paddingRight)||0
  // 真实占用 = 每个子件的宽 + 左右 margin，再 + 间隔
  let need = padL + padR
  items.forEach((it, i) => { need += it.w + it.ml + it.mr + (i ? gap : 0) })
  const avail = rr.width
  // 第二行是否有内容（真实折行判据）
  const tops = [...new Set(items.map(i => {
    const el = [...row.children].find(x => (x.className||x.tagName).toString().slice(0,30) === i.c)
    return Math.round(el.getBoundingClientRect().top)
  }))]
  return JSON.stringify({
    ok:true, vw:innerWidth,
    rowH:+rr.height.toFixed(1), avail: Math.round(avail), need: Math.round(need),
    slack: Math.round(avail - need), gap, tops,
    items,
  })
})()`

/** 隐藏 .row-more（不改数据，只改显示） */
const JS_HIDE = `(() => { const e = document.querySelector('.grid-ctl-row .row-more')
  if (!e) return JSON.stringify({ ok:false })
  e.dataset._ab = '1'; e.style.display = 'none'; return JSON.stringify({ ok:true, w:e.getBoundingClientRect().width }) })()`
const JS_SHOW = `(() => { const e = document.querySelector('.grid-ctl-row .row-more[data-_ab]')
  if (!e) return JSON.stringify({ ok:false }); e.style.display = ''; return JSON.stringify({ ok:true }) })()`

/** 换短文案：「另有 868 个在售商品未显示」→「868 个未显示」 */
const JS_SHORT = `(() => { const e = document.querySelector('.grid-ctl-row .row-more')
  if (!e) return JSON.stringify({ ok:false })
  const n = (e.textContent.match(/\\d+/) || ['0'])[0]
  e.dataset._txt = e.innerHTML
  e.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" style="flex:0 0 auto"><circle cx="12" cy="12" r="10"/><path d="M12 8v5M12 16h.01"/></svg>' + n + ' 个未显示'
  return JSON.stringify({ ok:true, w:+e.getBoundingClientRect().width.toFixed(1) }) })()`
const JS_LONG = `(() => { const e = document.querySelector('.grid-ctl-row .row-more[data-_txt]')
  if (!e) return JSON.stringify({ ok:false }); e.innerHTML = e.dataset._txt; delete e.dataset._txt
  return JSON.stringify({ ok:true }) })()`

async function setW(page, w, h = 900) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await sleep(900)
  await page.eval('(() => { window.scrollTo(0,0); return 1 })()')
  await sleep(300)
}
async function settle() { await sleep(650) }
async function m(page) { return JSON.parse(await page.eval(JS_M)) }

const fmt = (t, d) => {
  if (!d.ok) { console.log(t, 'ERR', JSON.stringify(d)); return }
  console.log(t.padEnd(10), '行高', String(d.rowH).padStart(5),
    '| 可用', d.avail, 'need', d.need, '余量', String(d.slack).padStart(4),
    '| 子件', d.items.length, '| tops', d.tops.length)
}

async function main() {
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(13000)

  for (const w of WIDTHS) {
    await setW(page, w)
    await settle()
    const a = await m(page)
    fmt('W' + w + ' A现状', a)

    console.log('  隐藏 row-more:', await page.eval(JS_HIDE)); await settle()
    const b = await m(page)
    fmt('W' + w + ' B隐藏', b)

    console.log('  复原:', await page.eval(JS_SHOW)); await settle()
    console.log('  换短文案:', await page.eval(JS_SHORT)); await settle()
    const c = await m(page)
    fmt('W' + w + ' C短文', c)

    console.log('  复原文案:', await page.eval(JS_LONG)); await settle()
    console.log('')
  }
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
