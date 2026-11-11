/**
 * v842 探针：期次胶囊「能放宽到多少而不把工具栏顶折」。
 *
 * 背景：v803（2026-11-07）把新期次名改成自动派生「11月X日报单 · 11月Y日到货」，
 * 文字宽 178.7px；而 .sel-period 的 max-width 208 是按 v619 时期最长名 163.3px
 * （「9月20日报单9月25日到货」）定的 ⇒ 现在 needW≈218.7 > 208，末尾「货」被裁。
 *
 * 本探针只读：临时改内联 max-width 逐档扫描，量工具栏高度；不写任何数据、不改构建。
 * 输出：每档「不折行的最大 max-width」与「该档期次名能否整句装下」。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v842'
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

// 给 max-width 赋值后量：胶囊实宽、文字宽、needW、工具栏高
const JS_SET = (mw) => `(() => {
  const s = document.querySelector('.sel-period')
  if (!s) return JSON.stringify({ ok: false })
  const tb = document.querySelector('.card.toolbar')
  const cv = document.createElement('canvas').getContext('2d')
  const cs = getComputedStyle(s)
  cv.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily
  let worst = 0, worstT = ''
  for (const o of s.options) { const w = cv.measureText(o.text).width; if (w > worst) { worst = w; worstT = o.text } }
  s.style.maxWidth = ${JSON.stringify(String(mw))}
  const rect = s.getBoundingClientRect()
  const padL = parseFloat(cs.paddingLeft) || 0
  const padR = parseFloat(cs.paddingRight) || 0
  return JSON.stringify({
    ok: true, selW: +rect.width.toFixed(1),
    textW: +worst.toFixed(1), longest: worstT,
    needW: +(worst + padL + padR + 24).toFixed(1),
    tbH: +tb.getBoundingClientRect().height.toFixed(1),
  })
})()`

// 还原内联覆盖
const JS_RESET = `(() => { const s = document.querySelector('.sel-period'); if (s) s.style.maxWidth = ''; return 1 })()`

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9000)

  const build = await page.eval(`(() => document.documentElement.dataset.build || window.__HG_BUILD__ || '?')()`)
  console.log('构建号:', build)

  const result = {}
  for (const vw of [1600, 1512, 1440, 1366, 1280]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride',
      { width: vw, height: 900, deviceScaleFactor: 1, mobile: false })
    await sleep(700)
    await page.eval(JS_RESET)

    let base = JSON.parse(await page.eval(JS_SET('')))
    if (!base.ok) {
      for (let i = 0; i < 15 && !base.ok; i++) { await sleep(600); base = JSON.parse(await page.eval(JS_SET(''))) }
    }
    if (!base.ok) { console.log(`vw=${vw} 找不到 .sel-period`); continue }

    const rows = []
    let fitMax = null          // 不折行的最大 max-width
    for (let mw = 140; mw <= 300; mw += 4) {
      const r = JSON.parse(await page.eval(JS_SET(mw + 'px')))
      rows.push({ mw, ...r })
      if (r.tbH <= 72) fitMax = mw
      else break
    }
    await page.eval(JS_RESET)

    const need = base.needW
    const last = rows[rows.length - 1]
    result[vw] = { base, need, fitMax, breakAt: last.tbH > 72 ? last.mw : null }
    console.log(`vw=${vw} selW=${base.selW} textW=${base.textW} `
      + `needW=${need} 不折行上限≈${fitMax}px ${fitMax >= need ? '✅ 够' : '❌ 差 ' + (need - fitMax).toFixed(1) + 'px'}`)
    if (rows.filter(r => r.tbH > 72).length) {
      console.log('   首次折行于 maxW=' + rows.filter(r => r.tbH > 72)[0].mw + 'px (tbH=' + rows.filter(r => r.tbH > 72)[0].tbH + ')')
    }
  }

  console.log('\n--- 汇总 ---')
  for (const [vw, r] of Object.entries(result)) {
    console.log(`vw=${vw} needW=${r.need} 上限=${r.fitMax} 最长名「${r.base.longest}」`)
  }
  fs.writeFileSync(OUT + '/fit.json', JSON.stringify(result, null, 2))
  console.log('明细:', OUT + '/fit.json')
  process.exit(0)
}
main()
