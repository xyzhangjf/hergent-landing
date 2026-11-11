/**
 * v712-extra.mjs —— 两个未覆盖场景
 *   ① 375px 窄屏：工具栏加了一个 145px 控件后会不会横向溢出（本页此前没有 @media）
 *   ② 全停用空态：用**只读的 fetch 桩**造数据（不动数据库），验证不会谎报「暂无报单配置」
 */
import { launch } from './lib/cdp-lite.mjs'
const TOKEN = process.env.HG_TOKEN
const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const FAIL = []
const check = (l, c, e = '') => { console.log((c ? '  ✅ ' : '  ❌ ') + l + (e ? '  ' + e : '')); if (!c) FAIL.push(l) }

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable(); await page.raw.send('Network.enable')
await page.goto(BASE + '/login', 3200)
for (const c of [{ name: 'erp_token', value: TOKEN, httpOnly: true }, { name: 'hergent_auth', value: '1' }, { name: 'csrf_token', value: 'x' }, { name: 'hergent_tenant', value: '1' }])
  await page.raw.send('Network.setCookie', { ...c, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' })

/* ---------------- ① 窄屏三档 ---------------- */
for (const W of [320, 375, 414]) {
  console.log(`\n【${W}px 窄屏】`)
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: W, height: 812, deviceScaleFactor: 2, mobile: true })
  await page.goto(BASE + '/#/forecast?tab=config', 7000)
  await sleep(1400)
  const narrow = await page.eval(`(() => {
    const tb = document.querySelector('.toolbar')
    const tr = tb.getBoundingClientRect()
    const kids = [...tb.children].map(e => { const r = e.getBoundingClientRect(); return { t: e.textContent.trim().slice(0,10), l: +r.left.toFixed(1), r: +r.right.toFixed(1), top: +r.top.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) } })
    return {
      tbRight: +tr.right.toFixed(1), tbH: +tr.height.toFixed(1), kids,
      overflowX: document.documentElement.scrollWidth - innerWidth,
      wrap: getComputedStyle(tb).flexWrap,
      sw: (() => { const e = tb.querySelector('.tb-toggle'); if (!e) return null; const r = e.getBoundingClientRect(); return { l: +r.left.toFixed(1), r: +r.right.toFixed(1), w: +r.width.toFixed(1) } })(),
    }
  })()`)
  console.log('   控件:', narrow.kids.map(k => `${k.t}[l${k.l} r${k.r} w${k.w}]`).join(' | '), '| toolbar 高', narrow.tbH)
  check(`${W}px 无横向溢出`, narrow.overflowX <= 0, `溢出 ${narrow.overflowX}px`)
  const out = narrow.kids.filter(k => k.r > W + 0.5)
  check(`${W}px 控件都在视口内`, out.length === 0, out.length ? JSON.stringify(out) : '')
  check(`${W}px 开关存在且未变形`, narrow.sw && narrow.sw.w > 100 && narrow.sw.w < 200, JSON.stringify(narrow.sw))
}

/* ---------------- ② 全停用空态（fetch 桩，只读） ---------------- */
console.log('\n【全停用时为空态】')
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
const stub = `
(() => {
  const orig = window.fetch
  window.__stubHit = 0
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || ''
    if (/\\/api\\/report-mappings(\\?|$)/.test(url) && !/refs|health|legacy/.test(url)) {
      window.__stubHit++
      /* 6 条全部 is_active = 0 ⇒ 默认视图应为空，但**不能**说「暂无报单配置」 */
      const fake = Array.from({ length: 6 }, (_, i) => ({
        id: 9000 + i, tenant_id: 1, employee_id: 1, counterparty_type: 'store',
        counterparty_id: 100 + i, system_name: '桩门店' + (i + 1), report_alias: '桩' + (i + 1),
        order_template: 'self_pickup', src_wh: 0, dst_wh: 0, is_active: 0,
        created_at: '2026-01-01 00:00:00', channel_id: 0, external_user_id: 0,
        employee_name: '张三', person_name: '张三', subject_kind: 'employee',
      }))
      return Promise.resolve(new Response(JSON.stringify(fake), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    }
    return orig.apply(this, arguments)
  }
})()`
const sid = await page.addInitScript(stub)
await page.raw.send('Page.reload', {})
await sleep(8000)
const empty = await page.eval(`(() => {
  const cell = document.querySelector('.tbl tbody td.empty')
  const btn = cell && cell.querySelector('button')
  if (btn) { const r = btn.getBoundingClientRect(); return { text: cell.textContent.trim().replace(/\\s+/g,' '), hasBtn: true, bx: r.left + r.width/2, by: r.top + r.height/2 } }
  return { text: cell ? cell.textContent.trim().replace(/\\s+/g,' ') : null, hasBtn: false, rows: [...document.querySelectorAll('.tbl tbody tr')].length }
})()`)
console.log('  空态:', JSON.stringify(empty), 'stubHit=', await page.eval('window.__stubHit || 0'))
check('桩生效（接口被替换）', (await page.eval('window.__stubHit || 0')) > 0, 'hit=' + await page.eval('window.__stubHit || 0'))
check('空态文案不谎报「暂无报单配置」', empty.text && !/暂无报单配置/.test(empty.text), '「' + empty.text + '」')
check('空态写明「6 条已停用已收起」', empty.text && /6 条已停用已收起/.test(empty.text), '「' + empty.text + '」')
check('空态提供就地「显示已停用」按钮', empty.hasBtn === true)

/* 点它应当把 6 条放出来（数据仍在内存里，说明之前只是过滤，没有丢） */
if (empty.hasBtn) {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(empty.bx), y: Math.round(empty.by), button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(empty.bx), y: Math.round(empty.by), button: 'left', clickCount: 1 })
  await sleep(900)
  const after = await page.eval(`[...document.querySelectorAll('.tbl tbody tr')].filter(t => !t.querySelector('td.empty')).length`)
  check('点空态按钮后 6 条全部出现', after === 6, '行数=' + after)
}
await page.removeInitScript(sid)

const errs = page.errors.filter(e => !/favicon|Failed to load resource/i.test(e))
check('无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '))

await b.close()
console.log('\n' + '='.repeat(70))
console.log(FAIL.length ? `❌ FAIL ${FAIL.length} 项：` + FAIL.join(' ; ') : '✅ ALL PASS')
console.log('='.repeat(70))
process.exit(FAIL.length ? 1 : 0)
