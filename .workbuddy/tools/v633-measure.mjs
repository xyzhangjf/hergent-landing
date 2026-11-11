/**
 * v633 基线实测：查看态 vs 编辑态，「工具行行数 + 表体高度」
 *
 * 目的（对应 v632 后遗留的两项）：
 *   ② 1440/1366/1280 查看态工具行为什么还是两行 —— 是不是 180px 的确认徽标撑的
 *   ③ 查看态表体（上限 72vh+119）vs 编辑态表体（上限 72vh）差多少，进出是否肉眼跳
 *
 * 判据纪律（血的教训）：
 *   - 判折行**不能**看容器 height（全屏/固定高度容器会把它压成 min-height）
 *     也不能用 `tail.top - row.top <= 1`（align-items:center 天然差 4px）
 *   ⇒ 用「行内子元素 top 去重后的个数」当行数
 *   - 徽标宽度必须量真元素，别拿注释里的历史数字（v621g 的 164.8 会过时）
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v633'
const WIDTHS = [1600, 1512, 1440, 1366, 1280]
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

const JS_M = `(() => {
  const area = document.querySelector('.grid-area')
  if (!area) return JSON.stringify({ ok:false, why:'no .grid-area' })
  const edit = !!area.querySelector('.edit-grid-wrap')
  const row = area.querySelector('.grid-ctl-row')
  const wrap = area.querySelector('.cross-viewport') || area.querySelector('.edit-grid-wrap')
  const tbl = area.querySelector('table.cross-tbl') || area.querySelector('table')
  const badge = area.querySelector('.confirm-badge')
  const bt = badge ? badge.getBoundingClientRect() : null
  // ---- 行数：行内直接子元素的 top 去重 ----
  let lines = 0, rowH = 0, kids = []
  if (row) {
    const rr = row.getBoundingClientRect()
    rowH = +rr.height.toFixed(1)
    const tops = []
    for (const k of row.children) {
      const r = k.getBoundingClientRect()
      if (!r.width && !r.height) continue
      tops.push(Math.round(r.top))
      kids.push({ c:(k.className || k.tagName).toString().slice(0, 34), w:+r.width.toFixed(1), t:Math.round(r.top) })
    }
    lines = [...new Set(tops)].length
  }
  const wr = wrap ? wrap.getBoundingClientRect() : null
  const tr = tbl ? tbl.getBoundingClientRect() : null
  const cs = wrap ? getComputedStyle(wrap) : null
  const total = area.querySelector('.col-total-bar')
  const tor = total ? total.getBoundingClientRect() : null
  const foot = document.querySelector('.pin')
  const fr = foot ? foot.getBoundingClientRect() : null
  return JSON.stringify({
    ok:true, vw: innerWidth, vh: innerHeight, edit,
    build: window.__HG_BUILD__ || '?',
    lines, rowH, rowRight: row ? Math.round(row.getBoundingClientRect().right) : null,
    kids,
    badge: badge ? { text:(badge.textContent||'').replace(/\\s+/g,' ').trim(), w:+bt.width.toFixed(1) } : null,
    wrapH: wr ? +wr.height.toFixed(1) : null,
    wrapTop: wr ? Math.round(wr.top) : null,
    wrapBottom: wr ? Math.round(wr.bottom) : null,
    wrapMaxH: cs ? cs.maxHeight : null,
    tblH: tr ? Math.round(tr.height) : null,
    totalBottom: tor ? Math.round(tor.bottom) : null,
    footTop: fr ? Math.round(fr.top) : null,
    docOverflowY: document.documentElement.scrollHeight - innerHeight,
  })
})()`

/** 改单按钮没有专属类名 ⇒ 按**可见文本**找（去掉空白后严格等于「改单」这个按钮本身）。
 *  不能用 `includes('改单')`：编辑态入口文案是「改单填写」，会误命中。 */
const JS_EDIT = `(() => {
  const bs = [...document.querySelectorAll('button')].filter(b => {
    const t = (b.textContent || '').replace(/\\s+/g, '')
    return t === '改单' && b.offsetParent
  })
  if (!bs.length) return JSON.stringify({ ok:false, why:'no 改单 button' })
  if (bs[0].disabled) return JSON.stringify({ ok:false, why:'改单 disabled' })
  bs[0].click(); return JSON.stringify({ ok:true, n:bs.length })
})()`

const JS_CANCEL = `(() => {
  const g = document.querySelector('.tb-edit-group')
  if (!g) return JSON.stringify({ ok:false, why:'no .tb-edit-group' })
  const b = [...g.querySelectorAll('button')].find(x => (x.textContent||'').replace(/\\s+/g,'') === '取消')
  if (!b) return JSON.stringify({ ok:false, why:'no 取消' })
  b.click(); return JSON.stringify({ ok:true })
})()`

async function setW(page, w, h = 850) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await sleep(1200)
  await page.eval('(() => { window.scrollTo(0,0); return 1 })()')
  await sleep(400)
}

/** 轮询到连续 3 次一致（布局/徽标接口晚到会让只量一次得出假象） */
async function stable(page) {
  let prev = null, same = 0, last = null
  for (let i = 0; i < 12; i++) {
    last = JSON.parse(await page.eval(JS_M))
    const sig = JSON.stringify([last.lines, last.rowH, last.wrapH, last.badge && last.badge.w, last.edit])
    if (sig === prev) { if (++same >= 2) return last } else { same = 0; prev = sig }
    await sleep(400)
  }
  return last
}

const show = (tag, m) => {
  if (!m.ok) { console.log(tag, 'ERR', JSON.stringify(m)); return }
  console.log(tag, '| 行数', m.lines, '| 行高', m.rowH, '| 徽标', m.badge ? m.badge.w + 'px「' + m.badge.text + '」' : '无',
    '| 表体', m.wrapH + 'px(' + m.wrapTop + '→' + m.wrapBottom + ') max=' + m.wrapMaxH,
    '| 合计底', m.totalBottom, '| 页脚顶', m.footTop, '| 溢出', m.docOverflowY)
  if (m.lines > 1) console.log('      子元素:', m.kids.map(k => k.c + ':' + k.w + '@' + k.t).join('  '))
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

  console.log('\n===== 查看态 =====')
  for (const w of WIDTHS) {
    await setW(page, w)
    show('VIEW ' + w, await stable(page))
  }

  console.log('\n===== 进编辑态 =====')
  await setW(page, 1440)
  console.log('点改单:', await page.eval(JS_EDIT))
  await sleep(2500)
  for (const w of WIDTHS) {
    await setW(page, w)
    show('EDIT ' + w, await stable(page))
  }

  // 同一宽度下「查看 → 编辑」的位移，才是用户进出时真正看到的跳变
  console.log('\n===== 出入编辑态跳变（同一次运行，逐档）=====')
  for (const w of [1440, 1366, 1280]) {
    await setW(page, w)
    const e = await stable(page)
    console.log('取消:', await page.eval(JS_CANCEL))
    await sleep(2400)
    const v = await stable(page)
    console.log('W' + w, '编辑态表体', e.wrapH, '→ 查看态', v.wrapH, '| 差', (v.wrapH - e.wrapH).toFixed(1),
      '| 表体底', e.wrapBottom, '→', v.wrapBottom)
    // 跳变后要能再次进编辑态，否则下一档量的是错的
    console.log('  重进:', await page.eval(JS_EDIT))
    await sleep(2500)
  }

  await page.screenshot(OUT + '/state.png')
  console.log('\n截图: ' + OUT + '/state.png')
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
