/**
 * v623：副驾「工具执行情况」展开后，行内容从容器溢出（修复前复现 / 修复后验收）
 *
 * 桩数据：把 `/api/ai/sessions*` 换成一段含 tools 的会话（其余请求打真实后端）。
 * tools 里放 6 种形态（都是 Hermes 真实会下发的）：
 *   ① 中文长 label  ② 无空格超长 MCP 工具名  ③ emoji + 带规格的长 label
 *   ④ 短名（对照组） ⑤ 长文件路径  ⑥ 120 字符无空格串（最极端）
 * 只读：POST / DELETE 也被桩接住，不往演示租户写任何东西。
 *
 * 用法：HG_W=1440|1024|390 node v623-tool-overflow-probe.mjs
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v623'
const TAG = process.env.HG_TAG || 'before'
const W = Number(process.env.HG_W || 1440)
const H = Number(process.env.HG_H || 900)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(...a)

const STUB = `(() => {
  const orig = window.fetch.bind(window)
  const SID = 'sv623tool'
  const LONG = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  const MSGS = [
    { role: 'user', content: '帮我算一下本月各品牌的销售达成，顺便看库存。', created_at: '2026-10-19 11:00:00' },
    { role: 'assistant', content: '好的，我分三步来做：先取数，再算达成，最后看库存。', created_at: '2026-10-19 11:00:20',
      tools: [
        { name: 'spreadsheet_query', emoji: '🔎', label: '读取本月销售报表并按品牌与门店汇总计算达成率与缺口', status: 'done', ms: 1200 },
        { name: 'mcp__hermes_spreadsheet__spreadsheet_query_filter_sort_groupby', emoji: '📊', label: '', status: 'running' },
        { name: 'sku_inventory', emoji: '📦', label: '查询「蒙牛红枣酸牛奶1000g*10桶」在永诺旗舰店的可用库存与效期分布', status: 'done', ms: 340 },
        { name: 'openpyxl_export', emoji: '💾', label: '导出 Excel', status: 'done', ms: 88 },
        { name: '', emoji: '', label: '读取文件 /Users/zhangjunfeng/Documents/laozhangai-product/outputs/2026-10/销售明细_蒙牛低温_2026年10月第一期.xlsx', status: 'done', ms: 150 },
        { name: 'x', emoji: '', label: LONG, status: 'done', ms: 10 }
      ]
    },
    { role: 'user', content: '好，继续。', created_at: '2026-10-19 11:01:00' },
    { role: 'assistant', content: '第一步取数已经完成，正在按品牌汇总。', created_at: '2026-10-19 11:01:10' }
  ]
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : ((input && input.url) || '')
    if (url.indexOf('/api/ai/sessions') > -1) {
      const method = ((init && init.method) || 'GET').toUpperCase()
      const json = (o) => Promise.resolve(new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      if (/\\/api\\/ai\\/sessions\\/[^/?]+/.test(url)) return json({ ok: true, session: { session_id: SID, title: 'v623 工具溢出', messages: MSGS } })
      if (method === 'POST' || method === 'DELETE' || method === 'PUT') return json({ ok: true })
      return json({ ok: true, sessions: [{ session_id: SID, title: 'v623 工具溢出', updated_at: '2026-10-19 11:01:10', role_id: 'copilot' }] })
    }
    return orig(input, init)
  }
  return 1
})()`

const JS_LOGIN_DEMO = `fetch('/api/auth/demo-login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
  .then(r=>r.json()).then(d=>{
    if(!d.token) return JSON.stringify({ok:false})
    localStorage.setItem('hergent_v2_token', d.token)
    localStorage.setItem('hergent_v2_tenant', String(d.tenant_id))
    localStorage.setItem('hergent_v2_user', JSON.stringify(d.user))
    localStorage.removeItem('hergent_chat_sessions_v1')
    return JSON.stringify({ok:true, role:d.user && d.user.role})
  })`

const JS_HOOK = `(() => { if (window.__HG_ERRS__) return 1; window.__HG_ERRS__ = [];
  window.addEventListener('error', e => window.__HG_ERRS__.push('err:' + (e.message || '')));
  window.addEventListener('unhandledrejection', e => window.__HG_ERRS__.push('rej:' + (e.reason && e.reason.message || e.reason)));
  return 1 })()`
const JS_ERR = `(() => JSON.stringify(window.__HG_ERRS__ || []))()`
const JS_OPEN = `(() => { const b = document.querySelector('.tb-copilot'); if (!b) return 'no-btn'; b.click(); return 'ok' })()`
const JS_BUILD = `(() => document.documentElement.getAttribute('data-build') || '')()`

/** 展开第一条带工具的 .msg-tools（非流式 ⇒ 默认折叠，必须点开） */
const JS_EXPAND = `(() => {
  const hd = document.querySelector('.msg-tools .cp-tools-hd')
  if (!hd) return 'no-hd'
  hd.click()
  return 'ok'
})()`

const JS_MEASURE = `(() => {
  const box = document.querySelector('.msg-tools')
  if (!box) return JSON.stringify({ err: 'no-msg-tools' })
  const body = box.querySelector('.cp-tools-body')
  const cpBody = document.querySelector('.cp-body')
  const br = body ? body.getBoundingClientRect() : null
  const rows = [...box.querySelectorAll('.cp-tool')].map(el => {
    const name = el.querySelector('.cp-tool-name')
    const st = el.querySelector('.cp-tool-st')
    const nr = name ? name.getBoundingClientRect() : null
    return {
      text: (name ? name.innerText : '').slice(0, 24),
      rowW: Math.round(el.getBoundingClientRect().width*10)/10,
      rowScrollW: el.scrollWidth,
      overflowPx: el.scrollWidth - el.clientWidth,
      nameR: nr ? Math.round(nr.right*10)/10 : null,
      stL: st ? Math.round(st.getBoundingClientRect().left*10)/10 : null,
      // > 0 = 名字压到状态标签上
      nameOverSt: (nr && st) ? Math.round((nr.right - st.getBoundingClientRect().left)*10)/10 : null,
      nameH: name ? Math.round(name.getBoundingClientRect().height*10)/10 : null
    }
  })
  return JSON.stringify({
    boxR: Math.round(box.getBoundingClientRect().right*10)/10,
    bodyR: br ? Math.round(br.right*10)/10 : null,
    bodyScrollW: body ? body.scrollWidth : null,
    bodyClientW: body ? body.clientWidth : null,
    cpBodyScrollW: cpBody ? cpBody.scrollWidth : null,
    cpBodyClientW: cpBody ? cpBody.clientWidth : null,
    hScroll: cpBody ? cpBody.scrollWidth - cpBody.clientWidth : null,
    rows
  })
})()`

const browser = await launch({})
const page = await browser.newPage()
await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
await page.goto(BASE, 2500)
log('演示登录:', await page.eval(JS_LOGIN_DEMO))
await page.addInitScript(JS_HOOK)
const id = await page.addInitScript(STUB)
await page.goto(BASE + '/#/forecast', 2000)
await page.raw.send('Page.reload', {})
await sleep(11000)
await page.removeInitScript(id)

log('打开副驾:', await page.eval(JS_OPEN))
await sleep(2600)
log('展开工具:', await page.eval(JS_EXPAND))
await sleep(700)

const d = JSON.parse(await page.eval(JS_MEASURE))
log('\n=== 视口 %s ｜ 构建号 %s ===', W, await page.eval(JS_BUILD))
log('msg-tools 右边=%s  body 右边=%s  body scrollW=%s clientW=%s',
  d.boxR, d.bodyR, d.bodyScrollW, d.bodyClientW)
log('cp-body 横向滚动量=%s  (scrollW=%s clientW=%s)', d.hScroll, d.cpBodyScrollW, d.cpBodyClientW)
log('\n=== 每一行 ===')
let bad = 0
for (const r of d.rows) {
  const over = r.overflowPx > 0 || r.nameOverSt > 0
  if (over) bad++
  log('%s [%s] rowW=%s scrollW=%s 溢出=%s | name 右边=%s 状态左边=%s 压住=%s | nameH=%s',
    over ? '🔴' : '✅', r.text, r.rowW, r.rowScrollW, r.overflowPx, r.nameR, r.stL, r.nameOverSt, r.nameH)
}
const errs = JSON.parse(await page.eval(JS_ERR))
log('\n行溢出数=%s / %s ｜ cp-body 横向滚动=%s ｜ 控制台报错=%s', bad, d.rows.length, d.hScroll, JSON.stringify(errs).slice(0, 160))
log((bad === 0 && d.hScroll <= 0 && errs.length === 0) ? 'RESULT PASS 工具行全部收在卡片内' : 'RESULT FAIL')

const box = JSON.parse(await page.eval(`(() => { const a = document.querySelector('.copilot'); if (!a) return '{}'; const r = a.getBoundingClientRect(); return JSON.stringify({x:r.x,y:r.y,width:r.width,height:r.height}) })()`))
if (box.width) {
  await page.screenshot(OUT + '/T-' + TAG + '.png', { clip: { ...box, scale: 1 } })
  log('截图:', OUT + '/T-' + TAG + '.png')
}
await browser.close()
