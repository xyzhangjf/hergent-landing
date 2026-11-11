/**
 * v624：副驾回复里的有序列表（1./2./3.）序号跑到容器外（修复前复现 / 修复后验收）
 *
 * 复现用户截图：一段含 `1. / 2. / 3.` 的回复 + 文件卡。
 * 量什么：
 *   ① `.md` 里 p / ol / li 的**真实 computed 值**（判断 .md 那套排版规则到底有没有生效）
 *   ② `ol` 左边界 vs `.md` 内容盒左边界（序号是否钻到气泡内边距里 / 钻出气泡）
 *   ③ 第一行正文文本左边 vs 列表文本左边（用户看到的就是这个错位）
 *   ④ `.md` / `.cp-body` 是否出现横向溢出
 *
 * 用法：HG_W=1440 node v624-md-list-probe.mjs
 * 只读：POST/DELETE 被桩接住，不往任何租户写数据。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v624'
const TAG = process.env.HG_TAG || 'before'
const W = Number(process.env.HG_W || 1440)
const H = Number(process.env.HG_H || 900)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(...a)

const CONTENT = [
  '文件已经做好了，5 页的完整工资表，24 人的实发金额可以直接拿去发薪。',
  '',
  '**【依据】** 应发 114,743.58、实发 109,080.52，人数 24 人（含秦小芳一行，金额为 0，只作备注）。这次逐项重算并校验过：提成 20,546.66（业务员 17,423.38 ÷ 导购 3,123.28）、单品提成 1,803.80。',
  '',
  '**【需要你确认】** 这三项如果调整了，就要重算：',
  '',
  '1. 导购销量提成 2% 的比例，本月是 3,123 元，比 7 月少一半，口径是不是变了。',
  '2. 7 月那几笔一次性发放的款项（2 季度回补、永辉配送费、临促、赵艳代管）9 月还发不发。',
  '3. 个税要不要代扣，这张表和 7 月一样没有扣。',
].join('\n')

const STUB = `(() => {
  const orig = window.fetch.bind(window)
  const SID = 'sv624list'
  const MSGS = [
    { role: 'user', content: '把 9 月工资表做出来。', created_at: '2026-10-19 17:36:00' },
    { role: 'assistant', content: ${JSON.stringify(CONTENT)}, created_at: '2026-10-19 17:37:00' }
  ]
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : ((input && input.url) || '')
    if (url.indexOf('/api/ai/sessions') > -1) {
      const method = ((init && init.method) || 'GET').toUpperCase()
      const json = (o) => Promise.resolve(new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      if (/\\/api\\/ai\\/sessions\\/[^/?]+/.test(url)) return json({ ok: true, session: { session_id: SID, title: 'v624 列表', messages: MSGS } })
      if (method === 'POST' || method === 'DELETE' || method === 'PUT') return json({ ok: true })
      return json({ ok: true, sessions: [{ session_id: SID, title: 'v624 列表', updated_at: '2026-10-19 17:37:10', role_id: 'copilot' }] })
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

const JS_MEASURE = `(() => {
  const md = document.querySelector('.cp-body .md')
  if (!md) return JSON.stringify({ err: 'no-md' })
  const cs = getComputedStyle(md)
  const mr = md.getBoundingClientRect()
  const padL = parseFloat(cs.paddingLeft) || 0
  const contentL = mr.left + padL + (parseFloat(cs.borderLeftWidth) || 0)
  const p = md.querySelector('p')
  const ol = md.querySelector('ol')
  const li = md.querySelector('li')
  const pcs = p ? getComputedStyle(p) : null
  const ocs = ol ? getComputedStyle(ol) : null
  const lcs = li ? getComputedStyle(li) : null
  // 文本节点真实左边界（Range 量的是字形框，不是盒子）
  const textLeft = (el) => {
    if (!el) return null
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let n = w.nextNode()
    while (n && !n.textContent.trim()) n = w.nextNode()
    if (!n) return null
    const r = document.createRange(); r.selectNodeContents(n)
    const b = r.getBoundingClientRect()
    return Math.round(b.left * 10) / 10
  }
  const bubble = md.closest('.msg-bubble')
  const br = bubble ? bubble.getBoundingClientRect() : null
  return JSON.stringify({
    mdLeft: Math.round(mr.left * 10) / 10,
    mdRight: Math.round(mr.right * 10) / 10,
    mdWidth: Math.round(mr.width * 10) / 10,
    mdPadLeft: padL,
    mdFontSize: cs.fontSize,
    mdLineHeight: cs.lineHeight,
    contentLeft: Math.round(contentL * 10) / 10,
    bubbleLeft: br ? Math.round(br.left * 10) / 10 : null,
    bubbleRight: br ? Math.round(br.right * 10) / 10 : null,
    p: pcs ? { fontSize: pcs.fontSize, marginTop: pcs.marginTop, marginBottom: pcs.marginBottom, lineHeight: pcs.lineHeight, textLeft: textLeft(p), left: Math.round(p.getBoundingClientRect().left*10)/10 } : null,
    ol: ocs ? {
      paddingLeft: ocs.paddingLeft, marginTop: ocs.marginTop, marginBottom: ocs.marginBottom,
      listStyleType: ocs.listStyleType, listStylePosition: ocs.listStylePosition,
      fontSize: ocs.fontSize,
      left: Math.round(ol.getBoundingClientRect().left*10)/10,
      right: Math.round(ol.getBoundingClientRect().right*10)/10,
      scrollW: ol.scrollWidth, clientW: ol.clientWidth,
      items: ol.children.length
    } : null,
    li: (li && lcs) ? {
      textLeft: textLeft(li),
      left: Math.round(li.getBoundingClientRect().left*10)/10,
      markerSize: lcs.fontSize
    } : null,
    // 列表正文相对段落正文的左错位（>0 向右缩进；<0 向左钻出）
    listIndent: (textLeft(p) != null && li) ? Math.round((textLeft(li) - textLeft(p)) * 10) / 10 : null,
    mdScrollOverflow: md.scrollWidth - md.clientWidth,
    cpBodyOverflow: (() => { const b = document.querySelector('.cp-body'); return b ? b.scrollWidth - b.clientWidth : null })()
  })
})()`

const browser = await launch({})
const page = await browser.newPage()
await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
await page.goto(BASE, 2500)
log('演示登录:', await page.eval(process.env.HG_TOKEN
  ? `(() => {
      localStorage.setItem('hergent_v2_token', ${JSON.stringify(process.env.HG_TOKEN)})
      localStorage.setItem('hergent_v2_tenant', '10')
      localStorage.setItem('hergent_v2_user', JSON.stringify({ id: 4, username: 'demo_boss', display_name: '张记乳品（演示）', role: 'boss' }))
      localStorage.removeItem('hergent_chat_sessions_v1')
      return JSON.stringify({ ok: true, via: 'token' })
    })()`
  : JS_LOGIN_DEMO))
await page.addInitScript(JS_HOOK)
const id = await page.addInitScript(STUB)
await page.goto(BASE + '/#/forecast', 2000)
await page.raw.send('Page.reload', {})
await sleep(11000)
await page.removeInitScript(id)

log('打开副驾:', await page.eval(JS_OPEN))
await sleep(3200)

const d = JSON.parse(await page.eval(JS_MEASURE))
log('\n=== 视口 %s ｜ 构建号 %s ===', W, await page.eval(JS_BUILD))
if (d.err) {
  log('🔴 探针没找到 .md：', d.err)
} else {
  log('.md  left=%s right=%s width=%s padLeft=%s font=%s lineH=%s', d.mdLeft, d.mdRight, d.mdWidth, d.mdPadLeft, d.mdFontSize, d.mdLineHeight)
  log('气泡  left=%s right=%s', d.bubbleLeft, d.bubbleRight)
  log('段落  left=%s 文本左=%s font=%s marginBottom=%s lineH=%s', d.p.left, d.p.textLeft, d.p.fontSize, d.p.marginBottom, d.p.lineHeight)
  log('ol    left=%s right=%s paddingLeft=%s listStyle=%s/%s font=%s scrollW=%s clientW=%s items=%s',
    d.ol.left, d.ol.right, d.ol.paddingLeft, d.ol.listStyleType, d.ol.listStylePosition, d.ol.fontSize, d.ol.scrollW, d.ol.clientW, d.ol.items)
  log('li    left=%s 文本左=%s', d.li.left, d.li.textLeft)
  log('列表相对段落左错位 = %s px   （负 = 向左钻出，正 = 向右缩进）', d.listIndent)
  log('md 横向溢出=%s ｜ cp-body 横向溢出=%s', d.mdScrollOverflow, d.cpBodyOverflow)

  const bad = []
  if (d.listIndent != null && d.listIndent < 8) bad.push('列表未缩进/向左溢出(' + d.listIndent + 'px)')
  if (d.mdScrollOverflow > 0) bad.push('md 横向溢出 ' + d.mdScrollOverflow + 'px')
  if (d.p.marginBottom === '0px') bad.push('.md p 规则未生效(margin-bottom=0)')
  if (parseFloat(d.ol.paddingLeft) < 20) bad.push('ol paddingLeft 太小(' + d.ol.paddingLeft + ')')
  const errs = JSON.parse(await page.eval(JS_ERR))
  log('\n判定：%s', bad.length ? '🔴 FAIL — ' + bad.join('；') : '✅ PASS')
  log('控制台报错=%s', JSON.stringify(errs).slice(0, 160))
}

const box = JSON.parse(await page.eval(`(() => { const a = document.querySelector('.copilot'); if (!a) return '{}'; const r = a.getBoundingClientRect(); return JSON.stringify({x:r.x,y:r.y,width:r.width,height:r.height}) })()`))
if (box.width) {
  await page.screenshot(OUT + '/list-' + TAG + '-' + W + '.png', { clip: { ...box, scale: 1 } })
  log('截图:', OUT + '/list-' + TAG + '-' + W + '.png')
}
await browser.close()
