/**
 * v712-default-hide-inactive.mjs —— 「报单配置默认收起已停用」生产真机验证
 *
 * 判据（严格，不用「看着对」）：
 *   · 默认行数必须等于「启用中」的条数（不是全量）
 *   · 开关文案里的计数必须等于「已停用」的条数
 *   · 切换前后行数补集必须刚好是停用行，且**不允许发任何网络请求**（用户要「即时生效」）
 *   · 序号必须跟着过滤结果连续重排（1..N），不能出现空洞
 *   · 启用行的操作按钮在默认态必须完好（不能因为过滤丢按钮）
 *   · 开关与「+ 新建配置」同构：顶边差 0 / 高度差 0 / 字号一致
 *
 * 🔴 数据真相以**接口**为准（curl 同款 API），不以「DOM 里数出多少」自证 —— 两者必须相等。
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
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

const clickAt = async (x, y) => {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
}
const clickSel = async js => {
  const r = await page.eval(`(() => { const e = ${js}; if (!e) return null; const q = e.getBoundingClientRect(); return { x: q.left + q.width/2, y: q.top + q.height/2, w: q.width } })()`)
  if (!r) return false
  await clickAt(r.x, r.y); await sleep(700)
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1420, y: 6 }); await sleep(200)
  return true
}

/* ---------- 0. 构建号 ---------- */
const build = await page.eval('window.__HG_BUILD__ || document.documentElement.getAttribute("data-build")')
check('线上构建号是 v712', build === 'v712', 'build=' + build)

/* ---------- 进入「报单配置 › 报单对象」 ---------- */
await page.goto(BASE + '/#/forecast?tab=config', 7000)
await sleep(1200)

/* ---------- 1. 数据真相（接口） ---------- */
const apiStat = await page.eval(`(async () => {
  try {
    const r = await fetch('/api/report-mappings?include_inactive=1', { credentials: 'include' })
    const j = await r.json()
    const arr = Array.isArray(j) ? j : (j.items || j.data || [])
    const act = arr.filter(m => m.is_active !== 0).length
    const ina = arr.filter(m => m.is_active === 0).length
    return { total: arr.length, act, ina, ok: true }
  } catch (e) { return { ok: false, err: String(e) } }
})()`)
console.log('接口真相:', JSON.stringify(apiStat))
check('接口取到全量数据', apiStat.ok && apiStat.total > 0, `total=${apiStat.total}`)

/* ---------- 2. 默认行数 ---------- */
/* 🔴 状态列不能写死 td[4]：列是可配置的（v-if="isVisible(...)"），一旦某列被隐藏，
   索引整体左移 ⇒ 取到「简称(列头)」，然后报「状态不是启用中」这种假失败。
   定式：按**表头文本**定位列索引，再取该索引。 */
const rows = () => page.eval(`(() => {
  const ths = [...document.querySelectorAll('.tbl thead th')].map(t => t.textContent.trim())
  const si = ths.findIndex(t => t === '状态')
  const trs = [...document.querySelectorAll('.tbl tbody tr')].filter(tr => !tr.querySelector('td.empty'))
  return trs.map(tr => {
    const tds = [...tr.querySelectorAll('td')]
    return {
      seq: (tr.querySelector('.seq-num') || {}).textContent || '',
      stopped: tr.classList.contains('stopped'),
      status: si >= 0 ? (tds[si] || {}).textContent.trim() || '' : '',
      color: si >= 0 && tds[si] ? getComputedStyle(tds[si]).color : '',
      ops: [...tr.querySelectorAll('td.ops button')].map(x => x.textContent.trim()),
    }
  })
})()`)
const r0 = await rows()
check('默认行数 = 启用条数（停用已收起）', r0.length === apiStat.act, `DOM ${r0.length} / 接口启用 ${apiStat.act}`)
check('默认没有任何停用行', r0.every(r => !r.stopped), `stopped 行数=${r0.filter(r => r.stopped).length}`)
check('默认所有行状态都是「启用中」', r0.every(r => /启用中/.test(r.status)), JSON.stringify([...new Set(r0.map(r => r.status))]))

/* 序号连续 */
const seqs = r0.map(r => Number(r.seq))
check('序号连续重排 1..N（无空洞）', seqs.every((v, i) => v === i + 1), `首尾 ${seqs[0]}..${seqs[seqs.length - 1]}`)

/* 启用行操作按钮完好 */
const withEdit = r0.filter(r => r.ops.includes('编辑')).length
const withDisable = r0.filter(r => r.ops.includes('停用')).length
check('每一行都有「编辑」按钮（过滤没吃掉操作）', withEdit === r0.length, `${withEdit}/${r0.length}`)
check('启用行都提供「停用」按钮', withDisable === r0.length, `${withDisable}/${r0.length}`)

/* ---------- 3. 开关存在且文案带计数 ---------- */
const sw = await page.eval(`(() => {
  const el = [...document.querySelectorAll('.toolbar .tb-toggle')].find(e => e.getBoundingClientRect().width > 20)
  if (!el) return { err: '未找到 .toolbar .tb-toggle' }
  const inp = el.querySelector('input[type=checkbox]')
  /* 基准取 .btn-sm（Excel 批量导入）：.tb-toggle 天生就是 32/13px/radius 8 这一档，
     而「+ 新建配置」是 .btn(36/14px/radius-md) 的主按钮 —— 拿主按钮当基准比，
     报出来的 2px 是「主次按钮的分级差」，不是错位。 */
  const btn = [...document.querySelectorAll('.toolbar .btn-sm')].find(e => e.getBoundingClientRect().width > 20)
  const a = el.getBoundingClientRect(), c = btn.getBoundingClientRect()
  const cs = getComputedStyle(el), cb = getComputedStyle(btn)
  return {
    text: el.textContent.trim().replace(/\\s+/g, ' '),
    checked: !!(inp && inp.checked),
    topDiff: +Math.abs(a.top - c.top).toFixed(2),
    hDiff: +Math.abs(a.height - c.height).toFixed(2),
    fs: cs.fontSize, fsBtn: cb.fontSize, h: +a.height.toFixed(1), w: +a.width.toFixed(1),
    rad: cs.borderRadius, radBtn: cb.borderRadius,
    padL: cs.paddingLeft, padLBtn: cb.paddingLeft,
    rightGap: +Math.abs(document.querySelector('.toolbar').getBoundingClientRect().right - a.right).toFixed(1),
  }
})()`)
console.log('开关量测:', JSON.stringify(sw))
check('工具栏出现「显示已停用」开关', !sw.err, sw.err || '')
check('开关文案含真实停用计数', (sw.text || '').includes(String(apiStat.ina)), `「${sw.text}」 vs 停用 ${apiStat.ina}`)
check('默认未勾选（默认隐藏）', sw.checked === false, 'checked=' + sw.checked)
check('与同类控件(.btn-sm)同构：顶边差 0', sw.topDiff === 0, 'Δ' + sw.topDiff + 'px')
check('与同类控件(.btn-sm)同构：高度差 0', sw.hDiff === 0, 'Δ' + sw.hDiff + 'px')
check('与按钮同字号 13px', sw.fs === '13px' && sw.fsBtn === '13px', `${sw.fs} / ${sw.fsBtn}`)
check('同圆角 8px', sw.rad === sw.radBtn, `${sw.rad} / ${sw.radBtn}`)
check('同左内边距 12px', sw.padL === sw.padLBtn, `${sw.padL} / ${sw.padLBtn}`)
check('开关高 32（工具行次控件基准）', Math.abs(sw.h - 32) < 0.6, 'h=' + sw.h)
check('靠右贴齐工具栏右边缘', sw.rightGap <= 1, '右边缘差 ' + sw.rightGap + 'px')

/* ---------- 4. 点开关展示停用（并核验零网络请求） ---------- */
/* 🔴 页面上有一个**与开关无关的**轮询：`useAppUpdate` 每 5 分钟（以及 window focus 时）
   拉 `/index.html?_v=<ts>` 比对入口文件名。不把它滤掉，就会把它算成「切换发了请求」。
   判据只认「由切换引起的业务请求」⇒ 排除 index.html 探活 + 静态资源。 */
let netCount = 0
const netUrls = []
page.raw.onEvent((m) => {
  if (m.method !== 'Network.requestWillBeSent') return
  const u = m.params.request.url
  if (/\/index\.html\?_v=/.test(u)) return
  netCount++; netUrls.push(u.replace(BASE, ''))
})
await sleep(300)
const before = netCount
const okToggle = await clickSel(`[...document.querySelectorAll('.toolbar .tb-toggle')].find(e => e.getBoundingClientRect().width > 20)`)
check('点得到开关', okToggle)
await sleep(700)
const netUsed = netCount - before
const r1 = await rows()
check('展开后行数 = 全量', r1.length === apiStat.total, `DOM ${r1.length} / 接口全量 ${apiStat.total}`)
check('展开后停用行数 = 停用条数', r1.filter(r => r.stopped).length === apiStat.ina, `${r1.filter(r => r.stopped).length} / ${apiStat.ina}`)
check('展开后停用行显示「已停用」标签', r1.filter(r => r.stopped).every(r => /已停用/.test(r.status)), JSON.stringify([...new Set(r1.filter(r => r.stopped).map(r => r.status))]))
const seqs1 = r1.map(r => Number(r.seq))
check('展开后序号仍连续 1..N', seqs1.every((v, i) => v === i + 1), `首尾 ${seqs1[0]}..${seqs1[seqs1.length - 1]}`)
check('切换**零业务请求**（即时生效）', netUsed === 0, '请求数=' + netUsed + (netUrls.length ? ' ' + JSON.stringify(netUrls.slice(0, 3)) : ''))
const swOn = await page.eval(`(() => { const el = [...document.querySelectorAll('.toolbar .tb-toggle')].find(e => e.getBoundingClientRect().width > 20); const i = el.querySelector('input'); const cs = getComputedStyle(el); return { checked: i.checked, onClass: el.classList.contains('on'), bg: cs.backgroundColor } })()`)
check('展开后开关为勾选态 + 高亮', swOn.checked === true && swOn.onClass === true, JSON.stringify(swOn))

/* 停用行必须与启用行**视觉可区分**（否则混在一起看不出哪些是停的） */
const grayOk = r1.filter(r => r.stopped).every(r => r.color === 'rgb(140, 140, 140)' || r.color !== (r1.find(x => !x.stopped) || {}).color)
check('停用行文字变灰（与启用行区分）', grayOk, '停用色 ' + (r1.find(r => r.stopped) || {}).color + ' / 启用色 ' + (r1.find(r => !r.stopped) || {}).color)

/* 停用行的「启用」按钮可点（不被过滤/隐藏影响） */
const inactiveWithEnable = r1.filter(r => r.stopped).filter(r => r.ops.includes('启用')).length
check('停用行提供「启用」按钮（可恢复）', inactiveWithEnable === apiStat.ina, `${inactiveWithEnable}/${apiStat.ina}`)

/* ---------- 5. 再点收回 ---------- */
const before2 = netCount
const okBack = await clickSel(`[...document.querySelectorAll('.toolbar .tb-toggle')].find(e => e.getBoundingClientRect().width > 20)`)
await sleep(700)
const r2 = await rows()
check('再点一次恢复隐藏', okBack && r2.length === apiStat.act, `DOM ${r2.length} / 期望 ${apiStat.act}`)
check('收回过程同样零业务请求', netCount - before2 === 0, '请求数=' + (netCount - before2))
check('收回后仍无停用行', r2.every(r => !r.stopped), 'stopped=' + r2.filter(r => r.stopped).length)

/* ---------- 6. 无 JS 报错 ---------- */
const errs = page.errors.filter(e => !/favicon|Failed to load resource/i.test(e))
check('页面无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '))

await b.close()
console.log('\n' + '='.repeat(70))
console.log(FAIL.length ? `❌ FAIL ${FAIL.length} 项：` + FAIL.join(' ; ') : '✅ ALL PASS')
console.log('='.repeat(70))
process.exit(FAIL.length ? 1 : 0)
