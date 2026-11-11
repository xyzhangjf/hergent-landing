/**
 * v630b：同一次页面状态下，把 查看态 / 模拟编辑态 / 编辑态+工具箱收图标 三种情形的余量一次测清。
 * 为什么重做：v630 的编辑态余量（19~54）与 v629 的查看态余量（64~154）相差 105px，
 *   跨探针跨次运行无法归因（页面状态可能不同，比如 confirm-badge 有没有带审批人姓名）。
 *   ⇒ 必须在**同一次运行、同一页面状态**里做 A/B，判据只认"加按钮前后 toolbar 高度变没变"。
 *
 * 判据：模拟态（未插第二行）第一行 62 = 不折；100 = 折行。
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

const JS_SNAP = `(() => {
  const tb = document.querySelector('.toolbar'); const act = document.querySelector('.tb-act')
  const cs = getComputedStyle(tb); const tbR = tb.getBoundingClientRect()
  const kids = Array.from(act.children).filter(e => e.tagName === 'BUTTON' || e.tagName === 'DIV')
  const vis = kids.filter(e => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0)
  const last = vis[vis.length - 1]
  const cb = document.querySelector('.confirm-badge')
  return JSON.stringify({
    h: +tb.getBoundingClientRect().height.toFixed(1),
    slack: last ? +(tbR.right - (parseFloat(cs.paddingRight)||0) - last.getBoundingClientRect().right).toFixed(1) : null,
    gap: cs.gap,
    selPeriod: (() => { const s = document.querySelector('.sel-period'); return s ? +s.getBoundingClientRect().width.toFixed(1) : null })(),
    badge: cb ? cb.textContent.replace(/\\s+/g,' ').trim().slice(0,24) : null,
    badgeW: cb ? +cb.getBoundingClientRect().width.toFixed(1) : null,
    lastW: last ? +last.getBoundingClientRect().width.toFixed(1) : null,
  })
})()`

const JS_EDIT_ON = `(() => {
  const tb = document.querySelector('.toolbar'); const act = document.querySelector('.tb-act')
  tb.classList.add('tb-dense')
  const edit = Array.from(act.querySelectorAll('button')).filter(b => /改单/.test(b.textContent))[0]
  if (edit) edit.style.display = 'none'
  const old = document.getElementById('__probe_adv'); if (old) old.remove()
  const wrap = document.createElement('div'); wrap.className = 'tb-pop'; wrap.id = '__probe_adv'
  const adv = document.createElement('button')
  adv.className = 'btn btn-sm btn-ghost'
  adv.innerHTML = '<span class="__adv_txt">工具箱</span> <svg class="ico" width="16" height="16" style="width:16px;height:16px"></svg>'
  wrap.appendChild(adv); act.appendChild(wrap)
  return JSON.stringify({ ok:true, advW: +adv.getBoundingClientRect().width.toFixed(1) })
})()`

const JS_EDIT_OFF = `(() => {
  const tb = document.querySelector('.toolbar'); const act = document.querySelector('.tb-act')
  tb.classList.remove('tb-dense')
  const edit = Array.from(act.querySelectorAll('button')).filter(b => /改单/.test(b.textContent))[0]
  if (edit) edit.style.display = ''
  const a = document.getElementById('__probe_adv'); if (a) a.remove()
  const b = document.getElementById('__probe_board'); if (b) b.remove()
  return JSON.stringify({ ok:true })
})()`

/* 插入冲刺按钮；mode = 'txt'（全名，含 icon + 4 字）| 'icon'（纯 icon）
   真实按钮实测：全名 100px，纯图标 42px。这里用固定宽度复刻，避免 innerHTML 宽度偏差。 */
const JS_BOARD = (mode) => `(() => {
  const tb = document.querySelector('.toolbar'); const act = document.querySelector('.tb-act')
  const logBtn = document.querySelector('.log-btn')
  const old = document.getElementById('__probe_board'); if (old) old.remove()
  const nb = document.createElement('button')
  nb.className = 'btn btn-sm btn-ghost'; nb.id = '__probe_board'
  ${mode === 'txt'
    ? "nb.innerHTML = '<svg class=\"ico\" width=\"16\" height=\"16\" style=\"width:16px;height:16px\"></svg> 冲刺看板'"
    : "nb.innerHTML = '<svg class=\"ico\" width=\"16\" height=\"16\" style=\"width:16px;height:16px\"></svg>'"}
  if (logBtn && logBtn.nextSibling) act.insertBefore(nb, logBtn.nextSibling); else act.appendChild(nb)
  return JSON.stringify({ ok:true, w: +nb.getBoundingClientRect().width.toFixed(1) })
})()`

/* 编辑态把「工具箱」文字收成图标（拟采用的腾空间手法，与「补货建议」v621f 同族） */
const JS_ADV_ICON = `(() => {
  const s = document.querySelector('.__adv_txt'); if (!s) return JSON.stringify({ ok:false })
  s.style.display = 'none'
  const adv = s.closest('button')
  return JSON.stringify({ ok:true, advW: +adv.getBoundingClientRect().width.toFixed(1) })
})()`
const JS_ADV_TXT = `(() => { const s = document.querySelector('.__adv_txt'); if (s) s.style.display = ''
  const adv = s ? s.closest('button') : null
  return JSON.stringify({ ok:true, advW: adv ? +adv.getBoundingClientRect().width.toFixed(1) : null }) })()`

async function snap(page) { return JSON.parse(await page.eval(JS_SNAP)) }

async function main() {
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(11000)
  await page.eval(`(() => { window.scrollTo(0,0); return 1 })()`)

  const rows = []
  for (const w of [1600, 1512, 1440, 1366, 1280]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 850, deviceScaleFactor: 1, mobile: false })
    await sleep(800)
    await page.eval(`(() => { window.scrollTo(0,0); return 1 })()`)

    const view = await snap(page)                        // ① 查看态
    await page.eval(JS_EDIT_ON); await sleep(150)
    const edit = await snap(page)                        // ② 模拟编辑态基线
    await page.eval(JS_BOARD('txt')); await sleep(150)
    const eTxt = await snap(page)                        // ③ 编辑态 + 全名按钮
    await page.eval(JS_BOARD('icon')); await sleep(150)
    const eIcon = await snap(page)                       // ④ 编辑态 + 纯图标按钮
    await page.eval(JS_ADV_ICON); await sleep(150)
    const eAdvIconIcon = await snap(page)                // ⑤ 编辑态 + 工具箱收图标 + 纯图标按钮
    await page.eval(JS_BOARD('txt')); await sleep(150)
    const eAdvIconTxt = await snap(page)                 // ⑥ 编辑态 + 工具箱收图标 + 全名按钮
    await page.eval(JS_EDIT_OFF); await sleep(200)
    const back = await snap(page)                        // 还原校验

    const f = (h) => (h > 62.5 ? '❌折' : '✅不折')
    rows.push({
      宽度: w,
      '查看态 h': view.h, '查看态余量': view.slack,
      '编辑态 h': edit.h, '编辑态余量': edit.slack,
      '③全名': f(eTxt.h), '④图标': f(eIcon.h),
      '⑤工具箱收图标+图标': f(eAdvIconIcon.h), '⑥工具箱收图标+全名': f(eAdvIconTxt.h),
      '还原': back.h, '徽标': view.badge + '(' + view.badgeW + ')', '期次选择': view.selPeriod,
    })
    console.log('\n===== ' + w + ' =====')
    console.log(JSON.stringify(rows[rows.length - 1]))
  }
  console.log('\n===== 汇总 =====')
  console.log(['宽度', '查看态余量', '编辑态余量', '③全名', '④图标', '⑤工具箱图标+图标', '⑥工具箱图标+全名'].join('\t'))
  for (const r of rows) {
    console.log([r['宽度'], r['查看态余量'], r['编辑态余量'], r['③全名'], r['④图标'], r['⑤工具箱收图标+图标'], r['⑥工具箱收图标+全名']].join('\t'))
  }
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
