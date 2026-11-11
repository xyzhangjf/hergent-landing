/**
 * v586 诊断：编辑态改数量后，「本期预报贡献 / 距目标还差 / 建议均单」是否实时变（不保存）。
 *   步骤：登录 → 预报页 → 改单 → 悬停胶囊打开面板 → 读表 → 逐行键入 500 → 每次读表比对
 *   只读诊断，绝不点保存。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v586-contrib-live'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true,role:(d.user&&d.user.role)||""})})'

// 读面板：找到表头含「本期预报贡献」的那张表，返回每行单元格文本
const JS_PANEL = `(() => {
  const pop = document.querySelector('.sprint-pop')
  const card = (pop && pop.querySelector('.sprint-card.is-bare')) || document.querySelector('.sprint-card')
  if (!card) return JSON.stringify({ found: false, popOpen: !!pop })
  const tables = [...card.querySelectorAll('table')]
  let t = null
  for (const x of tables) { if ((x.innerText || '').includes('本期预报贡献')) { t = x; break } }
  if (!t) return JSON.stringify({ found: false, popOpen: !!pop, why: 'no-table', txt: (card.innerText||'').replace(/\\s+/g,' ').slice(0,200) })
  const head = [...t.querySelectorAll('thead th')].map(th => (th.innerText||'').replace(/\\s+/g,' ').trim())
  const rows = [...t.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(td => (td.innerText||'').replace(/\\s+/g,' ').trim()))
  return JSON.stringify({ found: true, popOpen: !!pop, head, rows })
})()`

const JS_CHIPPOS = `(() => {
  const c = document.querySelector('.sprint-chip'); if (!c) return 'NO'
  c.scrollIntoView({ block: 'center' })
  const r = c.getBoundingClientRect()
  return JSON.stringify({ x: +(r.left + r.width/2).toFixed(1), y: +(r.top + r.height/2).toFixed(1) })
})()`

// 第 i 个数量输入框聚焦并全选
const JS_FOCUS_QTY = (i) => `(() => {
  const list = [...document.querySelectorAll('.edit-tbl input.cell-qty')]
  const el = list[${i}]
  if (!el) return JSON.stringify({ ok: false, n: list.length })
  el.focus(); el.select()
  const tr = el.closest('tr')
  const name = tr ? (tr.querySelector('.cell-name') ? tr.querySelector('.cell-name').value : '') : ''
  return JSON.stringify({ ok: true, n: list.length, name, val: el.value })
})()`

let browser
const log = (...a) => console.log(...a)
try {
  fs.mkdirSync(OUT, { recursive: true })
  browser = await launch()
  const page = await browser.newPage()
  await page.enable()
  const move = (x, y) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 })

  await page.goto(BASE, 3500)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 7000)
  await sleep(3500)

  // 进编辑态
  log('点改单:', await page.eval(`(() => {
    const b = [...document.querySelectorAll('button')].find(x => /^改单$/.test((x.innerText||'').trim()))
    if (!b) return 'NO_BTN'; if (b.disabled) return 'DISABLED'; b.click(); return 'CLICKED'
  })()`))
  await sleep(2500)
  log('确认弹窗:', await page.eval(`(() => {
    const b = [...document.querySelectorAll('button')].find(x => /^(仍要进入|确定|确认|继续)/.test((x.innerText||'').trim()))
    if (b) { b.click(); return 'CONFIRMED' } return 'NONE'
  })()`))
  await sleep(2500)

  const pos = JSON.parse(await page.eval(JS_CHIPPOS))
  await sleep(600)
  await move(40, 300); await sleep(300)
  await move(pos.x, pos.y); await sleep(900)

  const before = JSON.parse(await page.eval(JS_PANEL))
  log('面板(改前):', JSON.stringify({ found: before.found, popOpen: before.popOpen, head: before.head }))
  if (before.rows) before.rows.forEach(r => log('   ', r.join(' | ')))
  if (!before.found) throw new Error('面板没打开/没找到表：' + JSON.stringify(before).slice(0, 300))
  await page.screenshot(OUT + '/编辑态-改前.png')

  let hitIdx = -1, changed = null, qtyInfo = null
  for (let i = 0; i < 14; i++) {
    const q = JSON.parse(await page.eval(JS_FOCUS_QTY(i)))
    if (!q.ok) { log('输入框用尽 i=' + i, JSON.stringify(q)); break }
    await page.raw.send('Input.insertText', { text: '500' })
    await sleep(700)
    // 重新把鼠标停在胶囊上（键入后焦点在输入框，浮层可能已收）
    await move(40, 300); await sleep(200)
    await move(pos.x, pos.y); await sleep(500)
    const after = JSON.parse(await page.eval(JS_PANEL))
    const diff = JSON.stringify(before.rows) !== JSON.stringify(after.rows)
    log(`  #${i} ${q.name} 键入 500 ⇒ 面板变=${diff}`)
    if (diff) { hitIdx = i; changed = after; qtyInfo = q; break }
  }

  if (hitIdx >= 0) {
    log('')
    log('变了的行（改前 → 改后）:')
    changed.rows.forEach((r, i) => {
      const b = before.rows[i] || []
      if (JSON.stringify(b) !== JSON.stringify(r)) {
        log('   行' + i + ' 改前:', b.join(' | '))
        log('   行' + i + ' 改后:', r.join(' | '))
      }
    })
    await page.screenshot(OUT + '/编辑态-改后.png')
  } else {
    log('')
    log('⚠️ 键入 14 个数量格后面板一个数字都没变 —— 贡献不跟随编辑，确认是 bug')
    await page.screenshot(OUT + '/编辑态-键入后无变化.png')
  }

  // 再看胶囊本身（同一帧是否变）
  const chipTxt = await page.eval(`(() => { const c = document.querySelector('.sprint-chip'); return c ? (c.innerText||'').replace(/\\s+/g,' ').trim() : 'NO' })()`)
  log('胶囊文案:', chipTxt)
  log('页面错误:', JSON.stringify((page.errors || []).filter(x => !/favicon|ResizeObserver/i.test(String(x))).slice(-3)))
} catch (e) {
  log('探针异常:', e && e.message)
} finally {
  if (browser) await browser.close()
}
