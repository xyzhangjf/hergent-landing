/**
 * v624b：副驾富文本渲染体检（标题 / 列表 / 表格 / 引用 / 代码块 / 目录 / 控件）
 * 目的：v624 发现 `<style scoped>` 下的 `.md ...` 规则对 v-html 注入的子元素**全部失效**
 *       （编译成 `.md p[data-v-hash]`，v-html 的 DOM 没有 data-v 属性）。
 *       这里把每种块都塞进一条回复，量「规则到底有没有生效」，并截图留证。
 * 用法：HG_TAG=before HG_W=1440 node v624b-md-rich-probe.mjs
 * 只读：POST/DELETE 被桩接住。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v624'
const TAG = process.env.HG_TAG || 'before'
const W = Number(process.env.HG_W || 1440)
const H = Number(process.env.HG_H || 1400)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(...a)

const CONTENT = [
  '# 九月经营小结',
  '',
  '## 一、达成情况',
  '',
  '整体达成率 96.4%，缺口主要在低温酸奶。',
  '',
  '1. 蒙牛低温：达成 98%，环比 -2 个百分点。',
  '2. 简爱：达成 91%，缺 4,200 元。',
  '',
  '- 要点一：临促费用未结',
  '- 要点二：永辉配送费待确认',
  '',
  '| 品牌 | 目标 | 实际 | 达成率 |',
  '| --- | --- | --- | --- |',
  '| 蒙牛低温 | 120000 | 117600 | 98% |',
  '| 简爱 | 46000 | 42000 | 91% |',
  '',
  '> **结论**：九月整体达成，酸奶线要盯。',
  '',
  '```',
  'SELECT brand, SUM(amount) FROM soi GROUP BY brand;',
  '```',
].join('\n')

const STUB = `(() => {
  const orig = window.fetch.bind(window)
  const SID = 'sv624rich'
  const MSGS = [
    { role: 'user', content: '给我一份九月经营小结。', created_at: '2026-10-19 17:36:00' },
    { role: 'assistant', content: ${JSON.stringify(CONTENT)}, created_at: '2026-10-19 17:37:00' }
  ]
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : ((input && input.url) || '')
    if (url.indexOf('/api/ai/sessions') > -1) {
      const method = ((init && init.method) || 'GET').toUpperCase()
      const json = (o) => Promise.resolve(new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      if (/\\/api\\/ai\\/sessions\\/[^/?]+/.test(url)) return json({ ok: true, session: { session_id: SID, title: 'v624 富文本', messages: MSGS } })
      if (method === 'POST' || method === 'DELETE' || method === 'PUT') return json({ ok: true })
      return json({ ok: true, sessions: [{ session_id: SID, title: 'v624 富文本', updated_at: '2026-10-19 17:37:10', role_id: 'copilot' }] })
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
  return 1 })()`
const JS_OPEN = `(() => { const b = document.querySelector('.tb-copilot'); if (!b) return 'no-btn'; b.click(); return 'ok' })()`
const JS_BUILD = `(() => document.documentElement.getAttribute('data-build') || '')()`

const JS_MEASURE = `(() => {
  const md = document.querySelector('.cp-body .md')
  if (!md) return JSON.stringify({ err: 'no-md' })
  const g = (sel) => md.querySelector(sel)
  const cs = (el, props) => { if (!el) return null; const s = getComputedStyle(el); const o = {}; props.forEach(p => o[p] = s[p]); return o }
  const h1 = g('h1'), h2 = g('h2'), p = g('p'), ol = g('ol'), ul = g('ul')
  const th = g('th'), td = g('td'), bq = g('blockquote'), pre = g('pre')
  const cb = g('.md-codeblock'), cbbar = g('.md-codeblock__bar'), ln = g('.md-ln')
  const chart = g('.md-table-chart-toggle')
  return JSON.stringify({
    h1: cs(h1, ['fontSize', 'marginTop', 'marginBottom', 'fontWeight']),
    h2: cs(h2, ['fontSize', 'marginTop', 'marginBottom', 'fontWeight']),
    p: cs(p, ['marginBottom', 'fontSize']),
    ol: cs(ol, ['paddingLeft', 'marginTop']),
    ul: cs(ul, ['paddingLeft', 'marginTop']),
    th: cs(th, ['borderTopWidth', 'paddingLeft', 'background']),
    td: cs(td, ['borderTopWidth', 'paddingLeft']),
    bq: cs(bq, ['borderLeftWidth', 'paddingLeft', 'background']),
    pre: cs(pre, ['paddingLeft', 'borderRadius']),
    codeblock: cs(cb, ['borderTopWidth', 'borderRadius', 'background']),
    codebar: cs(cbbar, ['display', 'paddingLeft', 'background']),
    lnDisp: ln ? getComputedStyle(ln).display : null,
    hasChartToggle: !!chart,
    tableW: (() => { const t = g('table'); return t ? Math.round(t.getBoundingClientRect().width) : null })(),
    mdW: Math.round(md.getBoundingClientRect().width)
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
await sleep(3200)

log('\n=== 视口 %s ｜ 构建号 %s ===', W, await page.eval(JS_BUILD))
const d = JSON.parse(await page.eval(JS_MEASURE))
if (d.err) log('🔴', d.err)
else {
  const row = (k, o) => log('%s %s', k.padEnd(10), JSON.stringify(o))
  ;['h1', 'h2', 'p', 'ol', 'ul', 'th', 'td', 'bq', 'pre', 'codeblock', 'codebar'].forEach((k) => row(k, d[k]))
  log('ln display=%s ｜ 表格宽=%s / md宽=%s ｜ 看图表按钮=%s', d.lnDisp, d.tableW, d.mdW, d.hasChartToggle)
}
const box = JSON.parse(await page.eval(`(() => { const a = document.querySelector('.copilot'); if (!a) return '{}'; const r = a.getBoundingClientRect(); return JSON.stringify({x:r.x,y:r.y,width:r.width,height:Math.min(r.height, ${H})}) })()`))
if (box.width) {
  await page.screenshot(OUT + '/rich-' + TAG + '-' + W + '.png', { clip: { ...box, scale: 1 } })
  log('截图:', OUT + '/rich-' + TAG + '-' + W + '.png')
}
await browser.close()
