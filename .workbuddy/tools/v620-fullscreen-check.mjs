/**
 * v620 补充：全屏态（`.grid-area.is-fs`）两态胶囊是否也贴同一处右边界。
 * 全屏汇总条 padding 6px 8px，判据仍用「胶囊右边界到行内容右边界」= 0±1。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = 'https://hergent.cn'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v620'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fail = []
const log = (...a) => console.log(...a)
const chk = (n, c, d = '') => { if (c) log('PASS', n, d); else { fail.push(n); log('FAIL', n, d) } }

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_BOX = `(() => {
  const row = document.querySelector('.grid-area > .pin') || document.querySelector('.grid-area > .edit-summary')
  if (!row) return JSON.stringify({ ok: false })
  const rs = getComputedStyle(row), rb = row.getBoundingClientRect()
  const pr = parseFloat(rs.paddingRight) || 0, br = parseFloat(rs.borderRightWidth) || 0
  const chip = row.querySelector('.sprint-chip')
  const contentRight = rb.right - pr - br
  return JSON.stringify({ ok: true,
    state: row.classList.contains('pin') ? 'readonly' : 'edit',
    isFs: row.parentElement.classList.contains('is-fs'),
    rowPadRight: pr, rowH: +rb.height.toFixed(1),
    contentRight: +contentRight.toFixed(1),
    chipRight: chip ? +chip.getBoundingClientRect().right.toFixed(1) : null,
    gap: chip ? +(contentRight - chip.getBoundingClientRect().right).toFixed(1) : null })
})()`

const JS_FS = `(()=>{
  const b = document.querySelector('.grid-fs-btn'); if (!b) return JSON.stringify({ok:false, why:'no fs btn'})
  b.click(); return JSON.stringify({ok:true})
})()`

const JS_EDIT_FS = `(()=>{
  function tx(el){ return el ? String(el.textContent || '').trim() : '' }
  const scope = document.querySelector('.grid-area .grid-ctl-row') || document.querySelector('.tb-act')
  if (!scope) return JSON.stringify({ok:false, why:'no row'})
  let hit = null
  Array.from(scope.querySelectorAll('button')).forEach(b => { if (!hit && /改单/.test(tx(b))) hit = b })
  if (!hit) return JSON.stringify({ok:false, btns:[...scope.querySelectorAll('button')].map(b=>tx(b))})
  hit.click(); return JSON.stringify({ok:true, clicked: tx(hit)})
})()`
const JS_CONFIRM = `(()=>{
  var m = document.querySelector('.ui-modal-card'); if(!m) return JSON.stringify({ok:false})
  var hit=null
  Array.from(m.querySelectorAll('button')).forEach(function(b){ if(!hit && /^(确认|仍要进入|继续|确定)$/.test(b.textContent.trim())) hit=b })
  if(!hit) return JSON.stringify({ok:false})
  hit.click(); return JSON.stringify({ok:true})
})()`

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  await page.eval(JS_LOGIN('mptestsp', 'Mpsup@1'))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9500)
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 913, deviceScaleFactor: 1, mobile: false })
  await sleep(900)

  log('进全屏:', await page.eval(JS_FS))
  await sleep(1200)
  let fsBox = { ok: false }
  for (let i = 0; i < 12; i++) { fsBox = JSON.parse(await page.eval(JS_BOX)); if (fsBox.ok && fsBox.isFs) break; await sleep(400) }
  log('全屏查看态:', JSON.stringify(fsBox))
  chk('F1', fsBox.ok && fsBox.isFs && Math.abs(fsBox.gap) <= 1, `gap=${fsBox.gap} padR=${fsBox.rowPadRight}`)
  await page.screenshot(OUT + '/F1-fs-readonly.png')

  log('全屏改单:', await page.eval(JS_EDIT_FS))
  await sleep(800)
  await page.eval(JS_CONFIRM)
  let fsEdit = { ok: false }
  for (let i = 0; i < 20; i++) {
    await sleep(500)
    await page.eval(JS_CONFIRM)
    fsEdit = JSON.parse(await page.eval(JS_BOX))
    if (fsEdit.ok && fsEdit.state === 'edit') break
  }
  log('全屏编辑态:', JSON.stringify(fsEdit))
  chk('F2', fsEdit.ok && fsEdit.state === 'edit' && Math.abs(fsEdit.gap) <= 1, `gap=${fsEdit.gap} padR=${fsEdit.rowPadRight}`)
  chk('F3', fsBox.ok && fsEdit.ok && Math.abs((fsEdit.gap ?? 99) - (fsBox.gap ?? -99)) <= 1,
    `全屏两态差 ${fsEdit.gap - fsBox.gap}`)
  await page.screenshot(OUT + '/F2-fs-edit.png')

  log(fail.length ? 'FAILED: ' + fail.join(',') : 'ALL PASS')
  process.exit(fail.length ? 1 : 0)
}
main()
