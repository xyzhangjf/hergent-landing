/**
 * v629 容量实测：在工具栏 `.tb-act` 的「改单」按钮前插入一个「冲刺看板」按钮，
 * 会不会把单行工具栏挤折行？——内存了教训：只能真机量是否折行，不能靠注释里的余量数字。
 *
 * 判据（记忆 v619）：`.card.toolbar` 高 —— 单行 62 / 两行 100（查看态正常不会有第二行，
 *   查看态折行=100；编辑态正常两行=100，多折一行=138）
 * 输出：每档 before/tbH-after/slack/按钮实宽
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

const JS_PROBE = `(() => {
  const tb = document.querySelector('.toolbar')
  const act = document.querySelector('.tb-act')
  if (!tb || !act) return JSON.stringify({ ok: false, why: 'no toolbar/tb-act' })
  const cs = getComputedStyle(tb)
  const tbR = tb.getBoundingClientRect()
  const pr = parseFloat(cs.paddingRight) || 0
  const kids = Array.from(act.children).filter(e => e.tagName === 'BUTTON' || e.tagName === 'DIV')
  const last = kids[kids.length - 1]
  const lastR = last ? last.getBoundingClientRect() : null
  const editBtn = Array.from(act.querySelectorAll('button')).filter(b => /改单/.test(b.textContent))[0]
  const tbH0 = +tb.getBoundingClientRect().height.toFixed(1)
  return JSON.stringify({
    ok: true, vw: window.innerWidth,
    tbH0: tbH0,
    slack: lastR ? +(tbR.right - pr - lastR.right).toFixed(1) : null,
    tbLeft: +tbR.left.toFixed(1), tbRight: +tbR.right.toFixed(1),
    hasEdit: !!editBtn,
    actCount: kids.length,
    actNames: kids.map(e => (e.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 10)),
  })
})()`

const JS_INSERT = `(() => {
  const tb = document.querySelector('.toolbar')
  const act = document.querySelector('.tb-act')
  const editBtn = Array.from(act.querySelectorAll('button')).filter(b => /改单/.test(b.textContent))[0]
  const old = document.getElementById('__probe_board_btn'); if (old) old.remove()
  const nb = document.createElement('button')
  nb.className = 'btn btn-sm btn-ghost'
  nb.id = '__probe_board_btn'
  nb.innerHTML = '<svg class="ico" width="16" height="16" style="width:16px;height:16px"></svg> 冲刺看板'
  if (editBtn) act.insertBefore(nb, editBtn); else act.appendChild(nb)
  const tbH = +tb.getBoundingClientRect().height.toFixed(1)
  const w = +nb.getBoundingClientRect().width.toFixed(1)
  const nbSvg = nb.querySelector('.ico')
  return JSON.stringify({ ok: true, tbHInserted: tbH, btnW: w, iconW: nbSvg ? +nbSvg.getBoundingClientRect().width.toFixed(1) : null })
})()`

const JS_INSERT_ICONONLY = `(() => {
  const tb = document.querySelector('.toolbar')
  const act = document.querySelector('.tb-act')
  const old = document.getElementById('__probe_board_btn'); if (old) old.remove()
  const nb = document.createElement('button')
  nb.className = 'btn btn-sm btn-ghost'
  nb.id = '__probe_board_btn'
  nb.innerHTML = '<svg class="ico" width="16" height="16" style="width:16px;height:16px"></svg>'
  act.appendChild(nb)
  return JSON.stringify({ ok: true, tbHIconOnly: +tb.getBoundingClientRect().height.toFixed(1),
    btnW: +nb.getBoundingClientRect().width.toFixed(1) })
})()`

const JS_REMOVE = `(() => { const old = document.getElementById('__probe_board_btn'); if (old) old.remove()
  const tb = document.querySelector('.toolbar')
  return JSON.stringify({ ok: true, tbHAfterRemove: +tb.getBoundingClientRect().height.toFixed(1) }) })()`

async function main() {
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(10000)
  await page.eval(`(() => { window.scrollTo(0,0); return 1 })()`)

  for (const [w, h] of [[1600, 913], [1512, 900], [1440, 900], [1366, 768], [1280, 800]]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
    await sleep(900)
    await page.eval(`(() => { window.scrollTo(0,0); return 1 })()`)
    const base = JSON.parse(await page.eval(JS_PROBE))
    const ins = JSON.parse(await page.eval(JS_INSERT))
    const io = JSON.parse(await page.eval(JS_INSERT_ICONONLY))
    const rm = JSON.parse(await page.eval(JS_REMOVE))
    const wrap = ins.tbHInserted > base.tbH0 + 2
    const wrapIcon = io.tbHIconOnly > base.tbH0 + 2
    console.log('\n===== ' + w + 'x' + h + ' =====')
    console.log(JSON.stringify({ ...base, ...ins, ...io, ...rm }, null, 1))
    console.log('  >> 带文字是否折行: ' + (wrap ? '❌ 折行 ' + base.tbH0 + ' → ' + ins.tbHInserted : '✅ 不折 ' + ins.tbHInserted)
      + ' ｜ 仅图标: ' + (wrapIcon ? '❌ 折行 ' + io.tbHIconOnly : '✅ 不折 ' + io.tbHIconOnly)
      + ' ｜ 余量 ' + base.slack + 'px ｜ 按钮宽 ' + ins.btnW + ' / 图标版 ' + io.btnW)
  }
  console.log('\n完成')
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
