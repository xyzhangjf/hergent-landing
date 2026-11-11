/**
 * v628 诊断（只读）：
 *   ① 点「改单」为什么没进编辑态 —— dump 点击后出现的弹层/提示文案（区分权限不足 vs 我改坏了）
 *   ② 页面顶部多出来的黄色横幅（"当前没有进行中的期次"）是不是本次改动引入的
 *      —— dump `.page` 直接子元素的顺序与高度，看工具栏之前有没有我新增的节点
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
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

const JS_STRUCT = `(() => {
  const pick = (el) => ({ tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 60),
    h: +el.getBoundingClientRect().height.toFixed(1),
    top: +el.getBoundingClientRect().top.toFixed(1),
    txt: String(el.textContent || '').replace(/\\s+/g,' ').trim().slice(0, 40) })
  const page = document.querySelector('.page')
  const vw = document.querySelector('.view-wrap')
  return JSON.stringify({
    pageKids: page ? [...page.children].map(pick) : null,
    gridAreaPrev: (() => { const a = document.querySelector('.grid-area')
      if (!a || !a.parentElement) return null
      const k = [...a.parentElement.children]; const i = k.indexOf(a)
      return k.slice(Math.max(0, i - 4), i).map(pick) })(),
    bodyKids: [...document.body.children].slice(0, 14).map(pick),
    scrollY: window.scrollY,
    vwScroll: vw ? vw.scrollTop : null,
  })
})()`

const JS_CLICK_EDIT = `(()=>{ var s=document.querySelector('.tb-act'); if(!s) return JSON.stringify({ok:false,why:'no tb-act'})
  var hit=null, all=[]; Array.from(s.querySelectorAll('button')).forEach(b=>{ all.push({t:b.textContent.trim(), dis:b.disabled, title:b.title||''}); if(!hit && /改单/.test(b.textContent)) hit=b })
  if(!hit) return JSON.stringify({ok:false, btns: all}); if(hit.disabled) return JSON.stringify({ok:false,why:'disabled', btns: all})
  hit.click(); return JSON.stringify({ok:true, btns: all}) })()`

const JS_DUMP = `(() => {
  const sel = '[role="dialog"],.ui-modal,.ui-modal-card,.imp-modal,.imp-overlay,.confirm,.toast,.toast-box,.msg,.el-message,.v-modal'
  const nodes = [...document.querySelectorAll(sel)].map(e => ({
    cls: String(e.className || '').slice(0, 50),
    h: +e.getBoundingClientRect().height.toFixed(1),
    txt: String(e.textContent || '').replace(/\\s+/g,' ').trim().slice(0, 90),
    vis: e.offsetParent !== null || getComputedStyle(e).position === 'fixed',
  })).filter(x => x.txt)
  /* 全页搜"无权限/不可/不允许/只读"一类提示 */
  const bodyTxt = String(document.body.innerText || '')
  const hints = []
  for (const k of ['无权限','没有权限','不可编辑','不允许','只读','无权','请先']) {
    const i = bodyTxt.indexOf(k); if (i >= 0) hints.push(k + '@' + i)
  }
  return JSON.stringify({ nodes: nodes.slice(0, 8), hints,
    edit: !!document.querySelector('.grid-area > .edit-summary'),
    readonly: !!document.querySelector('.grid-area > .pin'),
    url: location.hash })
})()`

async function main() {
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(10000)
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
  await sleep(1200)

  console.log('\n--- 页面结构 ---')
  console.log(JSON.stringify(JSON.parse(await page.eval(JS_STRUCT)), null, 1))

  console.log('\n--- 点改单 ---')
  console.log(await page.eval(JS_CLICK_EDIT))
  for (let i = 0; i < 6; i++) {
    await sleep(700)
    console.log(`[+${(i + 1) * 0.7}s]`, await page.eval(JS_DUMP))
  }
  await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v628/DIAG-edit.png')
  process.exit(0)
}
main()
