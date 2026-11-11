/**
 * v631b：A/B 对照 —— 表体工具行的折行到底是**这次改动造成**的，还是本来就折。
 *
 * 为什么必须同页 A/B：跨版本对比拿不到旧包（生产只有当前 chunk），
 * 而"当前行高 68"这个数字本身不能证明什么 —— 这行在 v618 起「批量操作」常驻后就可能已经折了。
 * 做法：把 DOM 还原成 v630 的结构（缩放条回行首 + 补回「缩放」二字 + 全屏按钮移出行外并改回 absolute），
 * 量一次；再还原回 v631 结构量一次。**同一页面、同一数据、只差结构**。
 *
 * 还原要点（顺序不能错，否则量到中间态）：
 *   ① 先把 .zoom-group 插回 ViewSeg 之后（行首第二位）
 *   ② 给它插一个 12px 的「缩放」文字（旧版 .zb-label 尺寸）
 *   ③ fs 按钮移出 .grid-ctl-row、挂回 .grid-area，恢复 absolute top:8 right:8
 *   ④ 删掉空的 .grid-tail
 *   还原后行高 = v630 的真实基线。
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

/* 当前结构量一次 */
const JS_NEW = `(() => {
  const row = document.querySelector('.grid-ctl-row')
  const tail = row.querySelector('.grid-tail')
  if (!row || !tail) return JSON.stringify({ ok:false })
  const rr = row.getBoundingClientRect(), tr = tail.getBoundingClientRect()
  return JSON.stringify({ ok:true, vw: window.innerWidth,
    rowH:+rr.height.toFixed(1), tailTop:+(tr.top-rr.top).toFixed(1),
    tailW:+tr.width.toFixed(1),
    zoomW:+tail.querySelector('.zoom-group').getBoundingClientRect().width.toFixed(1),
    folded: (tr.top - rr.top) > rr.height / 2,
    items: Array.from(row.children).map(c => c.className.toString().split(' ')[0] + ':' + Math.round(c.getBoundingClientRect().width)),
  })
})()`

/* 还原成 v630 结构 */
const JS_OLD = `(() => {
  const row = document.querySelector('.grid-ctl-row')
  const area = row.closest('.grid-area')
  const tail = row.querySelector('.grid-tail')
  const zg = tail.querySelector('.zoom-group')
  const fsb = tail.querySelector('.grid-fs-btn')
  // ① 缩放条回行首（ViewSeg 之后）
  const vs = row.querySelector('.view-seg-wrap')
  row.insertBefore(zg, vs ? vs.nextSibling : row.firstChild)
  // ② 补回「缩放」二字（旧版 12px、无 padding）
  const lb = document.createElement('span')
  lb.className = '__probe_label'
  lb.textContent = '缩放'
  lb.style.cssText = 'font-size:12px;white-space:nowrap;color:var(--t2)'
  zg.insertBefore(lb, zg.firstChild)
  // ③ 全屏按钮移出行外，恢复 absolute
  area.appendChild(fsb)
  fsb.style.cssText = 'position:absolute;top:8px;right:8px;z-index:30;width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;border:none;background:none;border-radius:8px;color:var(--t2);cursor:pointer'
  // ④ 删空 tail
  tail.remove()
  return JSON.stringify({ ok:true, labelW:+lb.getBoundingClientRect().width.toFixed(1),
    zoomW:+zg.getBoundingClientRect().width.toFixed(1) })
})()`

/* 还原回 v631 结构（重新加载页面最省事，但为了同一次运行，手动搬回） */
const JS_BACK = `(() => {
  location.reload(); return 1
})()`

async function setW(page, w, h = 850) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await sleep(700)
  await page.eval('(() => { window.scrollTo(0,0); return 1 })()')
}

async function main() {
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(11000)

  for (const w of [1600, 1512, 1440, 1366, 1280]) {
    await setW(page, w)
    const n = JSON.parse(await page.eval(JS_NEW))
    console.log('\n===== ' + w + ' =====')
    console.log('  v631（新）行高', n.rowH, '| tail 宽', n.tailW, '| 缩放组宽', n.zoomW, '| 折行', n.folded)
    console.log('  元素:', n.items.join(' '))

    const o = JSON.parse(await page.eval(JS_OLD)); await sleep(250)
    const after = JSON.parse(await page.eval(`(() => {
      const row = document.querySelector('.grid-ctl-row')
      const rr = row.getBoundingClientRect()
      const zg = row.querySelector('.zoom-group')
      const zr = zg.getBoundingClientRect()
      return JSON.stringify({ rowH:+rr.height.toFixed(1), zoomW:+zr.width.toFixed(1),
        zoomTop:+(zr.top-rr.top).toFixed(1), folded:(zr.top-rr.top) > rr.height/2 })
    })()`))
    console.log('  v630（旧）行高', after.rowH, '| 缩放组宽', after.zoomW, '（label ' + o.labelW + '）| 折行', after.folded)
    console.log('  >> 差 ' + (n.rowH - after.rowH).toFixed(1) + 'px  ' + (n.rowH > after.rowH ? '*** 本次改动导致多折一行 ***' : '（本次无回归）'))

    // 重载恢复干净状态，避免结构被改后影响下一档
    await page.raw.send('Page.reload', {})
    await sleep(9000)
  }
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
