const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v929 方案量测：为「本期应报品牌」常驻提示找位置预算
   只读，不改任何东西。测 1600×1000 与 1440×900 两档：
   · 主工具栏 / 表格工具行 的富余宽度（能不能塞进同一行）
   · 表体可视高、行高、可见行数（加一条通栏会少几行）
   · 现成 .gate-bar 的实际高度（作为通栏条的尺寸基准）
   · 期次下拉的位置与宽度（判断能不能做成「期次 + 品牌」同组） */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })

async function login() {
  await page.goto(BASE + '/#/login', 7000)
  await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
}

const MEASURE = `(function(){
  const px = n => Math.round(n*10)/10
  const box = el => el ? (()=>{const r=el.getBoundingClientRect(); return {w:px(r.width), h:px(r.height), x:px(r.left), y:px(r.top), r:px(r.right)}})() : null
  const tb = document.querySelector('.toolbar')
  const ctx = document.querySelector('.toolbar .tb-ctx')
  const ctxInner = document.querySelector('.toolbar .tb-ctx .tb-group, .toolbar .tb-ctx')
  const ctl = document.querySelector('.grid-ctl-row')
  const vp  = document.querySelector('.cross-viewport')
  const head = document.querySelector('.cross-tbl thead')
  const tr1 = [...document.querySelectorAll('.cross-tbl tbody tr')].find(t=>t.getBoundingClientRect().height>5) || null
  const gate = document.querySelector('.gate-bar')
  const sel = document.querySelector('.sel-period')
  const pageEl = document.querySelector('.page')
  /* 视线内第一张卡片的顶边，用来判断「插一条通栏」会把它推下去多少 */
  const firstCard = document.querySelector('.page > .card') || tb
  const out = {
    视口: { w: innerWidth, h: innerHeight },
    主工具栏: box(tb),
    期次组: box(ctx),
    期次下拉: box(sel),
    表格工具行: box(ctl),
    表体: box(vp),
    表头: box(head),
    首行: box(tr1),
    现成通栏gate: box(gate),
    页面容器: box(pageEl),
  }
  /* 主工具栏一行的富余宽度：最后一个子组右边缘 与 工具栏内右边界 的差 */
  if (tb) {
    const cs = getComputedStyle(tb)
    const innerR = tb.getBoundingClientRect().right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth||0)
    const kids = [...tb.querySelectorAll(':scope > .tb-group, :scope > .tb-edit-group')]
    const last = kids.length ? kids[kids.length-1].getBoundingClientRect() : null
    out.主工具栏富余 = last ? px(innerR - last.right) : null
    out.主工具栏子组数 = kids.length
    out.主工具栏折行 = tb.getBoundingClientRect().height > 50
  }
  /* 表格工具行富余：最后子元素右边缘 vs 行内右边界 */
  if (ctl) {
    const cs = getComputedStyle(ctl)
    const innerR = ctl.getBoundingClientRect().right - parseFloat(cs.paddingRight||0)
    const kids = [...ctl.children]
    const last = kids.length ? kids[kids.length-1].getBoundingClientRect() : null
    out.表格工具行富余 = last ? px(innerR - last.right) : null
    out.表格工具行折行 = ctl.getBoundingClientRect().height > 44
  }
  /* 行高与可见行数 */
  if (tr1 && vp) {
    const rh = tr1.getBoundingClientRect().height
    out.行高 = px(rh)
    out.表体可见行数 = Math.round(vp.clientHeight / rh)
  }
  return out
})()`

for (const [w, h] of [[1600, 1000], [1440, 900]]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: false })
  await login()
  await page.goto(BASE + '/#/forecast', 9000)
  await sleep(15000)
  const m = await page.eval(MEASURE)
  console.log(`\n===== ${w}×${h} =====`)
  console.log(JSON.stringify(m, null, 1))
}
await br.close()
