/**
 * v582 真机验证：合计行「? 口径说明」入口
 *   P1 `.caliber-q` 真的渲染出来（= 不是被 v-if 分支漏掉）
 *   P2 图标不是齿轮兜底（读取 SVG path 数量 = 3）
 *   P3 点一下出浮层、再点收起
 *   P4 浮层贴在合计栏上方、在视口内
 *   P5 合计行高度未被按钮撑高（21px）
 * 绝不点「保存」等写操作。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v582-caliber-q'
const SHOT = OUT + '/真机-合计问号.png'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s,detail:d.detail||d.message||""});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true,role:(d.user&&d.user.role)||"",tenant:d.tenant_id})})'

const JS_PROBE = `(() => {
  const q = (s) => document.querySelector(s)
  const btns = document.querySelectorAll('.caliber-q')
  const b = btns[0]
  const pop = q('.caliber-pop')
  const bar = q('.col-total-bar')
  const row = q('.col-total') || q('.foot-row')
  const paths = b ? b.querySelectorAll('svg path').length : 0
  const br = bar ? bar.getBoundingClientRect() : null
  const pr = pop ? pop.getBoundingClientRect() : null
  const rr = row ? row.getBoundingClientRect() : null
  return JSON.stringify({
    btnCount: btns.length,
    iconPaths: paths,
    btnLabel: b ? (b.getAttribute('aria-label') || '') : '',
    popOpen: !!pop,
    popTop: pr ? +pr.top.toFixed(1) : null,
    popBottom: pr ? +pr.bottom.toFixed(1) : null,
    popW: pr ? +pr.width.toFixed(1) : null,
    popH: pr ? +pr.height.toFixed(1) : null,
    barTop: br ? +br.top.toFixed(1) : null,
    rowH: rr ? +rr.height.toFixed(1) : null,
    gapPopToBar: (pr && br) ? +(br.top - pr.bottom).toFixed(1) : null,
    inViewport: pr ? (pr.top >= 0 && pr.bottom <= innerHeight) : null,
    boundary: /页面出错了/.test(document.body.innerText || ''),
    bodyLen: (document.body.innerText || '').length,
  })
})()`

const JS_CLICK_Q = `(() => { const b = document.querySelector('.caliber-q'); if (!b) return 'NO_BTN'; b.click(); return 'CLICKED' })()`

let browser
try {
  fs.mkdirSync(OUT, { recursive: true })
  browser = await launch()
  const page = await browser.newPage()
  await page.enable()

  await page.goto(BASE, 3500)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))

  await page.goto(BASE + '/#/forecast', 6000)
  await sleep(3000)

  let st = JSON.parse(await page.eval(JS_PROBE))
  console.log('初始（未点 ?）:', JSON.stringify(st, null, 1))
  if (!st.btnCount) {
    console.log('⚠️ 页面上没有 .caliber-q —— 需要确认当前账号是否有预报页权限')
  } else {
    // 先把合计栏滚进视口再点（合计栏在长页面下方，否则浮层截图拍不到）
    console.log('滚动到合计栏:', await page.eval(`(()=>{var b=document.querySelector('.col-total-bar');if(!b)return 'NO_BAR';b.scrollIntoView({block:'center'});return 'OK'})()`))
    await sleep(600)
    console.log('点击 ?:', await page.eval(JS_CLICK_Q))
    await sleep(500)
    st = JSON.parse(await page.eval(JS_PROBE))
    console.log('点开后:', JSON.stringify(st, null, 1))
    try { await page.screenshot(SHOT) } catch (e) { console.log('截图失败', e.message) }
    console.log('再点收起:', await page.eval(JS_CLICK_Q))
    await sleep(400)
    const st2 = JSON.parse(await page.eval(JS_PROBE))
    console.log('收起后 popOpen =', st2.popOpen)
  }
} catch (e) {
  console.log('FAIL:', e.message)
} finally {
  if (browser) await browser.close()
}
