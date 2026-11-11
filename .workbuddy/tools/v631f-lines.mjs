/**
 * v631f：全屏 1366 下，工具行到底占**几行**（新 vs 旧），以及表体起始位置差多少。
 * 前几次 rowH 读数自相矛盾（rowH 30 但子元素 top 39）⇒ 改判据：
 *   ① 行数 = 子元素 top 去重后的个数（这是几何事实，不依赖容器高度计算）
 *   ② 表体起始位置 = thead 的 top（用户真正的损失在这里：能看几行数据）
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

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

const JS_LINES = `(() => {
  const area = document.querySelector('.grid-area')
  const row = area.querySelector('.grid-ctl-row')
  if (!row) return JSON.stringify({ ok:false })
  const rr = row.getBoundingClientRect()
  const kids = Array.from(row.children).filter(c => getComputedStyle(c).display !== 'none')
  const tops = {}
  kids.forEach(c => {
    const t = Math.round(c.getBoundingClientRect().top)
    const key = String(t)
    tops[key] = (tops[key] || 0) + 1
  })
  const lines = Object.keys(tops).sort((a,b) => a-b)
  const th = area.querySelector('table.cross-tbl thead')
  const theadTop = th ? Math.round(th.getBoundingClientRect().top) : null
  return JSON.stringify({ ok:true, vw: window.innerWidth,
    rowTop: Math.round(rr.top), rowH:+rr.height.toFixed(1),
    lineCount: lines.length, tops: lines.map(t => t + '(' + tops[t] + ')'),
    theadTop,
    kids: kids.map(c => c.className.toString().split(' ').filter(Boolean)[0] + ':' + Math.round(c.getBoundingClientRect().width)),
  })
})()`

const JS_OLD = `(() => {
  const row = document.querySelector('.grid-area .grid-ctl-row')
  const area = row.closest('.grid-area')
  const tail = row.querySelector('.grid-tail')
  const zg = tail.querySelector('.zoom-group')
  const fsb = tail.querySelector('.grid-fs-btn')
  const vs = row.querySelector('.view-seg-wrap')
  if (vs) row.insertBefore(zg, vs.nextSibling); else row.insertBefore(zg, row.firstChild)
  const lb = document.createElement('span')
  lb.textContent = '缩放'
  lb.style.cssText = 'font-size:12px;line-height:1;white-space:nowrap;color:var(--t2)'
  zg.insertBefore(lb, zg.firstChild)
  area.appendChild(fsb)
  fsb.style.cssText = 'position:absolute;top:8px;right:8px;z-index:30;width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;border:none;background:none;border-radius:8px;color:var(--t2);cursor:pointer'
  tail.remove()
  return JSON.stringify({ ok:true, labelW:+lb.getBoundingClientRect().width.toFixed(1) })
})()`

async function main() {
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(13000)

  for (const w of [1366, 1280, 1440]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 768, deviceScaleFactor: 1, mobile: false })
    await sleep(1200)
    console.log('\n===== 全屏 ' + w + ' =====')
    await page.eval(`(() => { document.querySelector('.grid-area .grid-fs-btn').click(); return 1 })()`)
    await sleep(1200)
    const n = JSON.parse(await page.eval(JS_LINES))
    console.log('  新：行数 ' + n.lineCount + ' | 各元素 top：' + n.tops.join(' ') + ' | 表头 top ' + n.theadTop)
    console.log('     元素：' + n.kids.join(' '))
    const o1 = JSON.parse(await page.eval(JS_OLD)); await sleep(400)
    const o = JSON.parse(await page.eval(JS_LINES))
    console.log('  旧：行数 ' + o.lineCount + ' | 各元素 top：' + o.tops.join(' ') + ' | 表头 top ' + o.theadTop + '（label ' + o1.labelW + '）')
    console.log('     元素：' + o.kids.join(' '))
    console.log('  >> 表体下移 ' + (n.theadTop - o.theadTop) + 'px' + (n.theadTop - o.theadTop > 4 ? '  *** 回归 ***' : '（无回归）'))
    // 退出全屏 + reload 复位
    await page.raw.send('Page.reload', {})
    await sleep(10000)
  }
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
