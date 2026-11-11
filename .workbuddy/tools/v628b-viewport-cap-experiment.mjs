/**
 * v628b 只读实验：把「撤掉冲刺卡」和「表体高度上限」两件事分别/一起注入页面，
 * 量出四种组合下表格的位置与高度 —— 用来回答用户「表体整体上移不好看，高度上限能调吗」。
 *
 * 不改任何文件、不写数据：只在页面里 addStyleTag 覆盖 CSS，量完就扔。
 *
 * 四组（同一视口下依次测）：
 *   G0 基线
 *   G1 只撤冲刺卡                    → 表体顶上移、下边也上移（用户觉得"不好看"的那种）
 *   G2 只把上限提到 calc(72vh+133px) → 卡片还在，页面更长
 *   G3 撤卡 + 上限 +133px           → 期望：表体底边/页脚位置/整页高 = 与基线一致，表格长高 133
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v628'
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

const JS_MEASURE = `(() => {
  const R = (el) => { if (!el) return null; const b = el.getBoundingClientRect()
    return { top: +b.top.toFixed(1), bottom: +b.bottom.toFixed(1), h: +b.height.toFixed(1) } }
  const vp  = document.querySelector('.cross-viewport')
  const pin = document.querySelector('.grid-area > .pin')
  const card= document.querySelector('.sprint-card')
  const area= document.querySelector('.grid-area')
  const rowsRendered = vp ? vp.querySelectorAll('tbody tr').length : 0
  return JSON.stringify({
    vw: window.innerWidth, vh: window.innerHeight,
    card: R(card), cardShown: !!(card && card.offsetParent !== null),
    area: R(area), viewport: R(vp), pin: R(pin),
    vpClientH: vp ? vp.clientHeight : null,
    rowsRendered,
    docH: Math.round(document.documentElement.scrollHeight),
  })
})()`

/* 让虚拟滚动重测一次视口高：改完 CSS 必须滚一下，否则渲染窗口还是旧高度（底部会空一片） */
const JS_NUDGE = `(() => { const v = document.querySelector('.cross-viewport')
  if (!v) return 0; v.scrollTop = v.scrollTop + 1; v.dispatchEvent(new Event('scroll', { bubbles: true }));
  requestAnimationFrame(() => { v.scrollTop = 0 }); return 1 })()`

const CSS_HIDE_CARD = '.sprint-card{display:none !important}'
/* 119 而不是 133：实测撤卡后 grid-area 只上移 119px（卡片 115 + 其 margin-bottom 4；
   margin-top 14 被父级间距吸收）。用 133 会让页脚比基线多 14px。 */
const CSS_TALL = '.cross-viewport{max-height:calc(72vh + 119px) !important}'

async function snap(page, label) {
  await sleep(700)
  const m = JSON.parse(await page.eval(JS_MEASURE))
  console.log(`\n[${label}]`)
  console.log(`  冲刺卡 ${m.cardShown ? m.card.h + 'px @' + m.card.top : '已撤'}`)
  console.log(`  表体   top=${m.viewport.top} h=${m.viewport.h} bottom=${m.viewport.bottom} (渲染 ${m.rowsRendered} 行)`)
  console.log(`  页脚   top=${m.pin.top} bottom=${m.pin.bottom}`)
  console.log(`  整页   h=${m.docH}`)
  return m
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9500)

  for (const [w, h] of [[1600, 913], [1366, 768]]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride',
      { width: w, height: h, deviceScaleFactor: 1, mobile: false })
    await sleep(900)
    console.log('\n================ ' + w + '×' + h + ' ================')

    /* G0 基线 */
    await page.eval(`(() => { document.querySelectorAll('style[data-v628]').forEach(e => e.remove()); window.scrollTo(0,0); return 1 })()`)
    await page.eval(JS_NUDGE)
    const g0 = await snap(page, `G0 基线 ${w}`)
    await page.screenshot(`${OUT}/G0-${w}.png`)

    /* G1 只撤卡 */
    await page.eval(`(() => { const s = document.createElement('style'); s.dataset.v628 = '1';
      s.textContent = ${JSON.stringify(CSS_HIDE_CARD)}; document.head.appendChild(s); window.scrollTo(0,0); return 1 })()`)
    await page.eval(JS_NUDGE)
    const g1 = await snap(page, `G1 只撤卡 ${w}`)

    /* G2 只提上限（撤卡样式移除） */
    await page.eval(`(() => { document.querySelectorAll('style[data-v628]').forEach(e => e.remove());
      const s = document.createElement('style'); s.dataset.v628 = '1';
      s.textContent = ${JSON.stringify(CSS_TALL)}; document.head.appendChild(s); window.scrollTo(0,0); return 1 })()`)
    await page.eval(JS_NUDGE)
    const g2 = await snap(page, `G2 只提上限 ${w}`)

    /* G3 撤卡 + 提上限 */
    await page.eval(`(() => { const s = document.querySelector('style[data-v628]') || document.createElement('style');
      s.dataset.v628 = '1'; s.textContent = ${JSON.stringify(CSS_HIDE_CARD + CSS_TALL)};
      document.head.appendChild(s); window.scrollTo(0,0); return 1 })()`)
    await page.eval(JS_NUDGE)
    const g3 = await snap(page, `G3 撤卡+提上限 ${w}`)
    await page.screenshot(`${OUT}/G3-${w}.png`)

    console.log('\n  ---- 差异（相对基线）----')
    console.log(`  G1 只撤卡:      表体 top ${(g1.viewport.top - g0.viewport.top).toFixed(1)} / h ${(g1.viewport.h - g0.viewport.h).toFixed(1)}`
      + ` / 页脚 top ${(g1.pin.top - g0.pin.top).toFixed(1)} / 整页 ${g1.docH - g0.docH}`)
    console.log(`  G2 只提上限:    表体 top ${(g2.viewport.top - g0.viewport.top).toFixed(1)} / h ${(g2.viewport.h - g0.viewport.h).toFixed(1)}`
      + ` / 页脚 top ${(g2.pin.top - g0.pin.top).toFixed(1)} / 整页 ${g2.docH - g0.docH}`)
    console.log(`  G3 撤卡+提上限: 表体 top ${(g3.viewport.top - g0.viewport.top).toFixed(1)} / h ${(g3.viewport.h - g0.viewport.h).toFixed(1)}`
      + ` / 页脚 top ${(g3.pin.top - g0.pin.top).toFixed(1)} / 整页 ${g3.docH - g0.docH}`)
    console.log(`  第一屏可见表体: 基线 ${(Math.min(g0.vh, g0.viewport.bottom) - g0.viewport.top).toFixed(0)}px`
      + ` → G3 ${(Math.min(g3.vh, g3.viewport.bottom) - g3.viewport.top).toFixed(0)}px`)
  }
  /* 收尾：把注入的样式清干净 */
  await page.eval(`(() => { document.querySelectorAll('style[data-v628]').forEach(e => e.remove()); return 1 })()`)
  process.exit(0)
}
main()
