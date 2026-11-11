/**
 * v628 只读测量：本期预报页「顶部返利冲刺卡」到底占掉多少垂直空间。
 *
 * 用户诉求原文：「本期预报页面，总感觉把冲刺面板横在工具栏和网格中间有点不太合适，很占空间」
 *
 * 要回答的是三个数（全部真机量，不看截图猜）：
 *   ① 冲刺卡实际高度 + 它的外距（margin）= 撤掉能省多少「整页高度」；
 *   ② `.cross-viewport`（表体滚动区）当前高度 vs 它的上限 72vh ——
 *      **若已顶到上限，撤卡不会让表格变大，只让整页变短**（结论完全相反，必须先分清）；
 *   ③ 顶部卡到底哪几行在占高度（标题行 / 决策横幅），给"瘦身"方案提供依据。
 *
 * 只读：不点改单、不写任何数据。多档视口重复量。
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
    const s = getComputedStyle(el)
    return { top: +b.top.toFixed(1), bottom: +b.bottom.toFixed(1), h: +b.height.toFixed(1),
             mt: parseFloat(s.marginTop) || 0, mb: parseFloat(s.marginBottom) || 0,
             pt: parseFloat(s.paddingTop) || 0, pb: parseFloat(s.paddingBottom) || 0 } }
  const card   = document.querySelector('.sprint-card')
  const hd     = card && card.querySelector('.panel-hd')
  const banner = card && card.querySelector('.sprint-banner')
  const body   = card && card.querySelector('.panel-body')
  const area   = document.querySelector('.grid-area')
  const vp     = document.querySelector('.cross-viewport')
  const tb     = document.querySelector('.tb-act') || document.querySelector('.toolbar')
  const pin    = document.querySelector('.grid-area > .pin')
  const page   = document.querySelector('.page')
  const vh = window.innerHeight
  const vpS = vp ? getComputedStyle(vp) : null
  return JSON.stringify({
    vw: window.innerWidth, vh,
    build: document.documentElement.dataset.build || window.__HG_BUILD__ || '?',
    toolbar: R(tb),
    card: R(card), hd: R(hd), banner: R(banner),
    bodyVisible: !!(body && body.offsetParent !== null),
    bodyH: body ? +body.getBoundingClientRect().height.toFixed(1) : null,
    area: R(area),
    viewport: R(vp),
    vpClientH: vp ? vp.clientHeight : null,
    vpScrollH: vp ? vp.scrollHeight : null,
    vpMaxH: vpS ? vpS.maxHeight : null,
    vpMaxHpx: vpS && vpS.maxHeight.endsWith('px') ? parseFloat(vpS.maxHeight) : null,
    vp72vh: +(vh * 0.72).toFixed(1),
    pin: R(pin),
    pinText: pin ? String(pin.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 60) : null,
    docH: Math.round(document.documentElement.scrollHeight),
    pageH: page ? +page.getBoundingClientRect().height.toFixed(1) : null,
    cardBetween: !!(card && area && tb && card.getBoundingClientRect().top >= tb.getBoundingClientRect().bottom - 1
                    && card.getBoundingClientRect().bottom <= area.getBoundingClientRect().top + 1),
    sprintRows: document.querySelectorAll('.sprint-card .panel-body tbody tr').length,
    chipText: (() => { const c = document.querySelector('.sprint-chip'); return c ? c.textContent.replace(/\\s+/g,' ').trim().slice(0,50) : null })(),
  })
})()`

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9500)

  for (const [w, h] of [[1600, 913], [1440, 900], [1366, 768]]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride',
      { width: w, height: h, deviceScaleFactor: 1, mobile: false })
    await sleep(900)
    await page.eval(`(() => { window.scrollTo(0, 0); return 1 })()`)
    await sleep(300)
    const m = JSON.parse(await page.eval(JS_MEASURE))
    console.log('\n===== ' + w + '×' + h + ' =====')
    console.log(JSON.stringify(m, null, 1))
    if (m.card) {
      const occupy = m.card.h + m.card.mt + m.card.mb
      console.log(`>> 冲刺卡占垂直: ${m.card.h} + margin ${m.card.mt}/${m.card.mb} = ${occupy.toFixed(1)}px`
        + `  (占视口 ${(occupy / m.vh * 100).toFixed(1)}%)`)
      console.log(`>> 其中 标题行 ${m.hd ? m.hd.h : '-'}px / 决策横幅 ${m.banner ? m.banner.h : '-'}px`
        + ` / 明细 ${m.bodyVisible ? m.bodyH : '折叠'}px`)
      if (m.vpClientH != null) {
        const cap = m.vp72vh
        console.log(`>> 表体高度 ${m.vpClientH}px vs 上限 72vh=${cap}px ⇒ `
          + (m.vpClientH >= cap - 1 ? '已顶到上限（撤卡不会让表格变高，只让整页变短）'
                                    : `未顶到上限（差 ${(cap - m.vpClientH).toFixed(1)}px，内容不足）`))
        console.log(`>> 表格内容高 ${m.vpScrollH}px（滚动差 ${(m.vpScrollH - m.vpClientH)}px）`)
      }
    }
    await page.screenshot(`${OUT}/M-${w}x${h}.png`)
  }
  process.exit(0)
}
main()
