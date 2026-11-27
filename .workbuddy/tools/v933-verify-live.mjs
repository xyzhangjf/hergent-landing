const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v933 线上复检：红点①行内跟字（胶囊内、垂直居中）②点开即灭且持久
 * 用户（2026-11-16）：「1. 调整红点位置，使其位于『本期须知』文字后方且在胶囊组件内水平居中显示；
 *   2. 为该红点添加点击交互——当用户点击『本期须知』按钮后，红点应被移除并持久保存状态，
 *   避免用户再次进入时重复显示。」
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)

/* 关键前置：先清掉「已读」记忆，假装从没点过 —— 否则红点天然不亮，看不出改前改后 */
await page.eval(`(()=>{localStorage.removeItem('hergent_forecast_notice_seen');return localStorage.getItem('hergent_forecast_notice_seen')})()`)

await page.goto('https://hergent.cn/#/forecast', 9000); await sleep(11000)

/* ── ① 红点几何 ───────────────────────────────────────────────────────────── */
const geo = await page.eval(`(()=>{
  const btn = document.querySelector('.notice-btn')
  if (!btn) return { err: 'no-btn' }
  const dot = btn.querySelector('.n-dot')
  const txt = [...btn.childNodes].find(n => n.nodeType === 3 && n.textContent.trim())
  const b = btn.getBoundingClientRect()
  const out = {
    按钮: { w: Math.round(b.width), h: Math.round(b.height), x: Math.round(b.x), y: Math.round(b.y) },
    文字: txt ? txt.textContent.trim() : '(找不到文本节点)',
    有红点: !!dot,
    按钮定位: getComputedStyle(btn).position,
    本行高: Math.round((document.querySelector('.tb-filters')||{getBoundingClientRect:()=>({height:0})}).getBoundingClientRect().height),
  }
  if (dot) {
    const d = dot.getBoundingClientRect()
    const rng = document.createRange()
    if (txt) rng.selectNodeContents(txt)
    const t = txt ? rng.getBoundingClientRect() : null
    const cs = getComputedStyle(dot)
    out.红点 = {
      定位: cs.position, w: +d.width.toFixed(1), h: +d.height.toFixed(1),
      x: Math.round(d.x), y: Math.round(d.y), cx: +((d.left + d.right) / 2).toFixed(1),
    }
    out.几何 = {
      文字右边界到红点左边界: t ? +((d.left) - t.right).toFixed(1) : null,
      红点右边界到胶囊右边界: +((b.right - 1) - d.right).toFixed(1),
      红点中心与胶囊中线差: +(((d.top + d.bottom) / 2) - ((b.top + b.bottom) / 2)).toFixed(1),
      红点中心与文字中线差: t ? +(((d.top + d.bottom) / 2) - ((t.top + t.bottom) / 2)).toFixed(1) : null,
      红点是否溢出胶囊: (d.right > b.right - 1) || (d.top < b.top) || (d.bottom > b.bottom),
      红点色: cs.backgroundColor,
    }
  }
  out.记忆 = localStorage.getItem('hergent_forecast_notice_seen')
  return out
})()`)
console.log('① 红点几何（点开前）'); console.log(JSON.stringify(geo, null, 1))

/* ── ② 点击 → 红点灭 + 写记忆 ────────────────────────────────────────────── */
const after = await page.eval(`(async()=>{
  const b = document.querySelector('.notice-btn')
  b.click()
  await new Promise(r => setTimeout(r, 1400))
  const btn2 = document.querySelector('.notice-btn')
  return {
    面板已开: !!document.querySelector('.notice-modal'),
    红点还在: !!btn2.querySelector('.n-dot'),
    按钮宽度: Math.round(btn2.getBoundingClientRect().width),
    记忆: localStorage.getItem('hergent_forecast_notice_seen'),
    按钮title: btn2.getAttribute('title'),
  }
})()`)
console.log('② 点开后'); console.log(JSON.stringify(after, null, 1))

/* ── ③ 关面板 + 刷新：记忆要跨页面存活 ───────────────────────────────────── */
await page.eval(`(()=>{const x=document.querySelector('.notice-modal .col-set-x'); if(x) x.click(); return !!x})()`)
await sleep(600)
await page.eval(`(async()=>{ location.hash='#/forecast'; location.reload() })()`)
await sleep(11000)
const reload = await page.eval(`(()=>{
  const btn = document.querySelector('.notice-btn')
  return { 刷新后红点还在: !!(btn && btn.querySelector('.n-dot')),
           按钮宽度: btn ? Math.round(btn.getBoundingClientRect().width) : 0,
           记忆: localStorage.getItem('hergent_forecast_notice_seen') }
})()`)
console.log('③ 刷新后（应无红点、记忆保留）'); console.log(JSON.stringify(reload, null, 1))

await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v933-after-reload.png')

/* ── ④ 切到没有「已读」记录的期次：红点应重新亮（按期次记，不是永久静音）────── */
const other = await page.eval(`(async()=>{
  const sel = document.querySelector('.period-select, .fp-select select, select.fp-sel')
  if (!sel) return { err: 'no-select' }
  const opts = [...sel.options].map(o => ({ v: o.value, t: o.textContent.trim() }))
  const cur = sel.value
  const cand = opts.find(o => o.v && o.v !== cur && /11月14|11-14|47/.test(o.t + o.v))
  const pick = cand || opts.find(o => o.v && o.v !== cur)
  if (!pick) return { err: 'no-other-option', opts: opts.slice(0, 6) }
  sel.value = pick.v
  sel.dispatchEvent(new Event('change', { bubbles: true }))
  await new Promise(r => setTimeout(r, 9000))
  const btn = document.querySelector('.notice-btn')
  return { 切到: pick.t, 当期红点: !!(btn && btn.querySelector('.n-dot')),
           记忆: localStorage.getItem('hergent_forecast_notice_seen') }
})()`)
console.log('④ 换期次（未看过 ⇒ 红点应重新亮）'); console.log(JSON.stringify(other, null, 1))

await br.close()
