/**
 * v631e：把「表体工具行」按 row 的实际矩形裁出来看（整页截图缩放后 y 差值肉眼不可靠），
 * 并补做**全屏态**的 A/B —— v631 验收里全屏 1366/1280 的 tail 落到第二行（相对行顶 39），
 * 要确认这是 v630 就有的（行里有「改单」，本来就挤）还是本次引入的。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v631'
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

const JS_GEO = `(() => {
  const row = document.querySelector('.grid-area .grid-ctl-row')
  if (!row) return JSON.stringify({ ok:false })
  const rr = row.getBoundingClientRect()
  const tail = row.querySelector('.grid-tail').getBoundingClientRect()
  const fsb = row.querySelector('.grid-fs-btn').getBoundingClientRect()
  const zg = row.querySelector('.zoom-group').getBoundingClientRect()
  return JSON.stringify({ ok:true, vw: window.innerWidth,
    rowTop: Math.round(rr.top), rowH:+rr.height.toFixed(1), rowLeft: Math.round(rr.left), rowRight: Math.round(rr.right),
    tailTop:+(tail.top-rr.top).toFixed(1), tailRight: Math.round(tail.right),
    fsbTop:+(fsb.top-rr.top).toFixed(1), fsGapRight:+(rr.right-fsb.right).toFixed(1),
    zoomGap:+(fsb.left-zg.right).toFixed(1),
    folded: (tail.top-rr.top) > rr.height/2 })
})()`

/* 还原旧结构（缩放回行首 + 假 label + 全屏按钮移出行外 absolute） */
const JS_OLD = `(() => {
  const row = document.querySelector('.grid-area .grid-ctl-row')
  const area = row.closest('.grid-area')
  const tail = row.querySelector('.grid-tail')
  const zg = tail.querySelector('.zoom-group')
  const fsb = tail.querySelector('.grid-fs-btn')
  const vs = row.querySelector('.view-seg-wrap')
  const editBtn = Array.from(row.querySelectorAll('button')).filter(b => /改单/.test(b.textContent))[0]
  // 行首位置：查看态在 ViewSeg 之后；全屏且无 ViewSeg 时插到最前
  if (vs) row.insertBefore(zg, vs.nextSibling); else row.insertBefore(zg, row.firstChild)
  const lb = document.createElement('span')
  lb.textContent = '缩放'
  lb.style.cssText = 'font-size:12px;line-height:1;white-space:nowrap;color:var(--t2)'
  zg.insertBefore(lb, zg.firstChild)
  area.appendChild(fsb)
  fsb.style.cssText = 'position:absolute;top:8px;right:8px;z-index:30;width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;border:none;background:none;border-radius:8px;color:var(--t2);cursor:pointer'
  tail.remove()
  const rr = row.getBoundingClientRect()
  return JSON.stringify({ rowH:+rr.height.toFixed(1), labelW:+lb.getBoundingClientRect().width.toFixed(1),
    zoomW:+zg.getBoundingClientRect().width.toFixed(1), hasEditBtn: !!editBtn })
})()`
const JS_OLD_GEO = `(() => {
  const row = document.querySelector('.grid-area .grid-ctl-row')
  const rr = row.getBoundingClientRect()
  const zg = row.querySelector('.zoom-group').getBoundingClientRect()
  return JSON.stringify({ rowH:+rr.height.toFixed(1), zoomTop:+(zg.top-rr.top).toFixed(1),
    zoomFolded: (zg.top-rr.top) > rr.height/2 })
})()`

async function shotRow(page, w, tag) {
  const g = JSON.parse(await page.eval(JS_GEO))
  if (!g.ok) return null
  const y = Math.max(0, g.rowTop - 6)
  await page.screenshot(OUT + '/row-' + tag + '.png',
    { clip: { x: 0, y, width: g.vw, height: Math.round(g.rowH) + 12, scale: 1 } })
  console.log('  裁图 row-' + tag + '.png  高 ' + (Math.round(g.rowH) + 12) + '（row 实际 ' + g.rowH + '）')
  return g
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(13000)

  console.log('\n===== 查看态（稳定 13s 后）=====')
  for (const w of [1600, 1440, 1366]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 850, deviceScaleFactor: 1, mobile: false })
    await sleep(1200)
    const g = await shotRow(page, w, 'view-' + w)
    console.log('  ' + w + ': 行高 ' + g.rowH + ' 折行=' + g.folded +
      ' | tail 相对行顶 ' + g.tailTop + ' | 缩放↔按钮 ' + g.zoomGap + ' | 按钮右内距 ' + g.fsGapRight)
  }

  console.log('\n===== 全屏态 1366（A/B：新 vs 还原旧结构）=====')
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
  await sleep(1000)
  await page.eval(`(() => { document.querySelector('.grid-area .grid-fs-btn').click(); return 1 })()`)
  await sleep(1200)
  const gNew = await shotRow(page, 1366, 'fs-1366-new')
  console.log('  新结构: 行高 ' + gNew.rowH + ' 折行=' + gNew.folded + ' tail 相对行顶 ' + gNew.tailTop)
  const oldInfo = JSON.parse(await page.eval(JS_OLD)); await sleep(400)
  const gOld = JSON.parse(await page.eval(JS_OLD_GEO))
  console.log('  旧结构: 行高 ' + gOld.rowH + ' 折行=' + gOld.zoomFolded +
    ' 缩放组宽 ' + oldInfo.zoomW + '（label ' + oldInfo.labelW + '）改单按钮在=' + oldInfo.hasEditBtn)
  await page.screenshot(OUT + '/row-fs-1366-old.png',
    { clip: { x: 0, y: 0, width: 1366, height: 120, scale: 1 } })
  console.log('\n  结论：' + (gNew.rowH > gOld.rowH ? '*** 全屏本次多折一行 ***' : '全屏无回归（旧结构同样折行）'))
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
