/**
 * v630 容量实测：**编辑态（改单）**工具栏第一行加「冲刺看板」按钮会不会顶折行。
 *
 * 为什么用"模拟编辑态"而不是真的点改单：demo 租户（mptestsp）当前没有"进行中"期次，
 * 点改单直接弹「请先新建期次」（v628 就卡在这里）。而编辑态第一行的差异是可枚举、可精确复现的
 * （读模板确认：.tb-ctx / .tb-data 两段**没有任何 editMode 分支**）：
 *     ① 工具栏加 .tb-dense（gap 6 / tb-sep margin 3 / .sel-period 收到 150@≤1439、126@≤1369）
 *     ② 「改单」按钮不渲染
 *     ③ 多一个「工具箱」按钮（实测 89px，无前置 icon，只有文字 + chevron-down）
 *     ④ 第二行 .tb-edit-group 独占整行 —— 不影响第一行是否折行
 * 模拟 ⇒ 只读、零副作用、不碰生产数据。
 *
 * 判据：.toolbar 高 —— 编辑态正常两行 = 100；多折一行 = 138（v619 实测基线）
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

/* 进入"模拟编辑态"：加 tb-dense、摘掉改单、补上真实的工具箱按钮 */
const JS_TO_EDIT = `(() => {
  const tb = document.querySelector('.toolbar'); const act = document.querySelector('.tb-act')
  if (!tb || !act) return JSON.stringify({ ok:false, why:'no toolbar' })
  const edit = Array.from(act.querySelectorAll('button')).filter(b => /改单/.test(b.textContent))[0]
  const logBtn = document.querySelector('.log-btn')
  const h0 = +tb.getBoundingClientRect().height.toFixed(1)
  tb.classList.add('tb-dense')
  if (edit) edit.style.display = 'none'
  /* 工具箱：真实模板是 <div class="tb-pop"><button class="btn btn-sm btn-ghost">工具箱 <Icon chevron-down/></button></div>
     —— 注意文字前**没有** icon，别照着别的按钮加。 */
  const old = document.getElementById('__probe_adv'); if (old) old.remove()
  const wrap = document.createElement('div'); wrap.className = 'tb-pop'; wrap.id = '__probe_adv'
  const adv = document.createElement('button')
  adv.className = 'btn btn-sm btn-ghost'
  adv.innerHTML = '工具箱 <svg class="ico" width="16" height="16" style="width:16px;height:16px"></svg>'
  wrap.appendChild(adv); act.appendChild(wrap)
  const hEdit = +tb.getBoundingClientRect().height.toFixed(1)
  const cs = getComputedStyle(tb)
  const tbR = tb.getBoundingClientRect()
  const sp = document.querySelector('.sel-period')
  return JSON.stringify({ ok:true, vw: window.innerWidth,
    hEdit: hEdit, advW: +adv.getBoundingClientRect().width.toFixed(1),
    editBtnW: edit ? +edit.getBoundingClientRect().width.toFixed(1) : null,
    selPeriodW: sp ? +sp.getBoundingClientRect().width.toFixed(1) : null,
    slack: +(tbR.right - (parseFloat(cs.paddingRight)||0) - adv.getBoundingClientRect().right).toFixed(1),
    logIdx: logBtn ? Array.from(act.children).indexOf(logBtn) : -1 })
})()`

/* 在「修改日志」之后插入冲刺看板按钮（带文字版） */
const JS_INSERT_TXT = `(() => {
  const tb = document.querySelector('.toolbar'); const act = document.querySelector('.tb-act')
  const logBtn = document.querySelector('.log-btn')
  const old = document.getElementById('__probe_board'); if (old) old.remove()
  const nb = document.createElement('button')
  nb.className = 'btn btn-sm btn-ghost'; nb.id = '__probe_board'
  nb.innerHTML = '<svg class="ico" width="16" height="16" style="width:16px;height:16px"></svg> 冲刺看板'
  if (logBtn && logBtn.nextSibling) act.insertBefore(nb, logBtn.nextSibling); else act.appendChild(nb)
  return JSON.stringify({ ok:true, hTxt: +tb.getBoundingClientRect().height.toFixed(1), btnW: +nb.getBoundingClientRect().width.toFixed(1) })
})()`

/* 退化为纯图标版（把文字 span 隐藏，模拟 .tb-board-txt{display:none}） */
const JS_TO_ICON = `(() => {
  const tb = document.querySelector('.toolbar')
  const nb = document.getElementById('__probe_board'); if (!nb) return JSON.stringify({ ok:false })
  const txt = Array.from(nb.childNodes).filter(n => n.nodeType === 3 || (n.nodeType === 1 && !/ico/.test(n.className||'')))
  txt.forEach(n => { if (n.nodeType === 3) { const s = document.createElement('span'); s.textContent = n.textContent
    s.style.display='none'; nb.replaceChild(s, n) } else n.style.display = 'none' })
  return JSON.stringify({ ok:true, hIcon: +tb.getBoundingClientRect().height.toFixed(1), btnW: +nb.getBoundingClientRect().width.toFixed(1) })
})()`

/* 清理，恢复查看态，避免污染下一档 */
const JS_RESTORE = `(() => {
  const tb = document.querySelector('.toolbar')
  tb.classList.remove('tb-dense')
  const edit = Array.from(document.querySelectorAll('.tb-act button')).filter(b => /改单/.test(b.textContent))[0]
  if (edit) edit.style.display = ''
  const a = document.getElementById('__probe_adv'); if (a) a.remove()
  const b = document.getElementById('__probe_board'); if (b) b.remove()
  return JSON.stringify({ ok:true, hBack: +tb.getBoundingClientRect().height.toFixed(1) })
})()`

async function main() {
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(11000)
  await page.eval(`(() => { window.scrollTo(0,0); return 1 })()`)

  console.log('\n【编辑态第一行的余量：正值=放得下 100px 全名按钮，负值=只能收成图标(42px)】')
  for (const w of [1600, 1512, 1440, 1366, 1280]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 850, deviceScaleFactor: 1, mobile: false })
    await sleep(800)
    await page.eval(`(() => { window.scrollTo(0,0); return 1 })()`)
    const e = JSON.parse(await page.eval(JS_TO_EDIT))
    const t = JSON.parse(await page.eval(JS_INSERT_TXT))
    const i = JSON.parse(await page.eval(JS_TO_ICON))
    const r = JSON.parse(await page.eval(JS_RESTORE))
    const need = 100 + 6            // 按钮 + gap（编辑态 tb-dense gap=6）
    const wrapTxt = t.hTxt > e.hEdit + 2
    const wrapIcon = i.hIcon > e.hEdit + 2
    console.log('\n===== ' + w + '（模拟编辑态）=====')
    console.log('  编辑态基线 toolbar 高 ' + e.hEdit + '（正常应为 100）｜改单按钮宽 ' + e.editBtnW + '｜工具箱宽 ' + e.advW + '｜期次选择器宽 ' + e.selPeriodW)
    console.log('  加全名按钮: ' + t.hTxt + ' → ' + (wrapTxt ? '❌ 折行' : '✅ 不折') + '（按钮宽 ' + t.btnW + '，余量 ' + e.slack + '，需 ' + need + '）')
    console.log('  收成纯图标: ' + i.hIcon + ' → ' + (wrapIcon ? '❌ 折行' : '✅ 不折') + '（按钮宽 ' + i.btnW + '）')
    console.log('  还原后 toolbar 高 ' + r.hBack + '（应回到 62）')
  }
  console.log('\n完成')
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
