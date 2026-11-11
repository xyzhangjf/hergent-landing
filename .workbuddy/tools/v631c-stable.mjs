/**
 * v631c：等布局**稳定**后再量（v631 与 v631b 都可能量到"数据未到"的早期状态）。
 *
 * 症状：v631 的 A4-1600 量到行高 34（单行），但同一档截图里 tail 明明在第二行。
 * 原因：`.confirm-badge`（已收起 N 个空列 / 另有 N 个商品未显示）是**接口晚到**才出现的，
 *   它一出现就给行内加 180px ⇒ 单行变两行。量在它到达之前，截图在它到达之后。
 * 判据：连续 3 次（间隔 700ms）量到相同的 rowH 才算稳定，否则继续等。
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

const JS_SNAP = `(() => {
  const area = document.querySelector('.grid-area')
  const row = area ? area.querySelector('.grid-ctl-row') : null
  const tail = row ? row.querySelector('.grid-tail') : null
  if (!row || !tail) return JSON.stringify({ ok:false, area:!!area, row:!!row, tail:!!tail })
  const rr = row.getBoundingClientRect(), tr = tail.getBoundingClientRect()
  const fr = tail.querySelector('.grid-fs-btn').getBoundingClientRect()
  const zr = tail.querySelector('.zoom-group').getBoundingClientRect()
  return JSON.stringify({
    ok:true, vw: window.innerWidth, build: window.__HG_BUILD__ || '?',
    rowH:+rr.height.toFixed(1), rowTop:+rr.top.toFixed(1), rowRight:+rr.right.toFixed(1),
    tailTop:+(tr.top-rr.top).toFixed(1), tailH:+tr.height.toFixed(1),
    fsTop:+(fr.top-rr.top).toFixed(1), fsRight:+(rr.right-fr.right).toFixed(1),
    zoomGap:+(fr.left-zr.right).toFixed(1),
    folded: (tr.top - rr.top) > rr.height / 2,
    items: Array.from(row.children).map(c => ({
      c: c.className.toString().split(' ').filter(Boolean)[0],
      w: Math.round(c.getBoundingClientRect().width),
      vis: getComputedStyle(c).display !== 'none',
    })),
  })
})()`

async function waitStable(page, tag) {
  let prev = null, same = 0, last = null
  for (let i = 0; i < 18; i++) {
    const s = JSON.parse(await page.eval(JS_SNAP))
    if (!s.ok) { await sleep(700); continue }
    last = s
    const key = s.rowH + '|' + JSON.stringify(s.items.map(x => x.w))
    if (key === prev) same++; else { same = 0; prev = key }
    if (same >= 2) return s
    await sleep(700)
  }
  console.log('  [' + tag + '] 未达稳定，返回最后一次采样')
  return last
}

async function setW(page, w, h = 850) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await sleep(900)
  await page.eval('(() => { window.scrollTo(0,0); return 1 })()')
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(12000)

  for (const w of [1600, 1512, 1440, 1366, 1280]) {
    await setW(page, w)
    const s = await waitStable(page, String(w))
    console.log('\n===== ' + w + '（稳定态）=====')
    console.log('  行高', s.rowH, '| 折行', s.folded, '| tail 相对行顶', s.tailTop,
      '| 全屏按钮相对行顶', s.fsTop, '| 按钮右内距', s.fsRight, '| 缩放↔按钮间距', s.zoomGap)
    console.log('  元素:', s.items.map(i => i.c + ':' + i.w + (i.vis ? '' : '(隐)')).join(' '))
    await page.screenshot(OUT + '/stable-' + w + '.png')
  }
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
