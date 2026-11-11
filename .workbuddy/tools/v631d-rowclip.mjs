/**
 * v631d：只截「表体工具行」这一块（按 row 的 rect 裁），用于确认缩放组到底在不在同一行。
 * 前两次交替出现"量到 34 / 图上是两行"，靠整页截图判读不可靠（图片被缩放，y 差值难辨）。
 * 裁切高度 = rowH + 12：若 rowH=34 而图里出现两行，那一定是我判读错了；反之亦然。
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

const JS_RECT = `(() => {
  const row = document.querySelector('.grid-area .grid-ctl-row')
  if (!row) return JSON.stringify({ ok:false })
  const r = row.getBoundingClientRect()
  const tail = row.querySelector('.grid-tail').getBoundingClientRect()
  const fsb = row.querySelector('.grid-fs-btn').getBoundingClientRect()
  // 命中测试：按钮中心点最上层是不是它自己（验证没被别的元素盖住）
  const hit = document.elementFromPoint(fsb.left + fsb.width/2, fsb.top + fsb.height/2)
  return JSON.stringify({ ok:true, vw: window.innerWidth, vh: window.innerHeight,
    rowTop:+r.top.toFixed(1), rowH:+r.height.toFixed(1), rowRight:+r.right.toFixed(1),
    tailTop:+tail.top.toFixed(1), tailLeft:+tail.left.toFixed(1),
    fsbTop:+fsb.top.toFixed(1), fsbLeft:+fsb.left.toFixed(1),
    hitTag: hit ? (hit.tagName + '.' + (hit.className.toString().split(' ')[0] || '')) : null,
    hitIsBtn: !!(hit && hit.closest && hit.closest('.grid-fs-btn')),
  })
})()`

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(13000)

  for (const w of [1600, 1440]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 850, deviceScaleFactor: 1, mobile: false })
    await sleep(1200)
    await page.eval('(() => { window.scrollTo(0,0); return 1 })()')
    const r = JSON.parse(await page.eval(JS_RECT))
    console.log('\n===== ' + w + ' =====')
    console.log(JSON.stringify(r))
    const shot = await page.raw.send('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: false,
      clip: { x: 0, y: Math.max(0, r.rowTop - 6), width: r.vw, height: r.rowH + 12, scale: 1 },
    })
    fs.writeFileSync(OUT + '/row-' + w + '.png', Buffer.from(shot.data, 'base64'))
    console.log('  已裁切保存 row-' + w + '.png（高 ' + (r.rowH + 12) + '，按 row 实际高度裁）')
  }
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
