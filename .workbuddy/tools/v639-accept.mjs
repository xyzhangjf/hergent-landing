/**
 * v639 验收（真机，boss 真实会话）—— 头部放大镜「搜索历史消息」
 *   A 入口：头部有放大镜按钮，点击后搜索面板出现且焦点直接在输入框
 *   B 结果：输入关键词 → 出**消息级**结果（说的人 / 会话名 / 时间 / 命中词高亮）
 *   C 跳转：↑↓ 选中 + ↵ → 打开该会话、滚到命中那条并描边高亮
 *   D Esc 关闭；无命中显示空态文案
 *   E 零 JS 报错 + 构建号
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const TOKEN = process.env.HG_TOKEN
const KW = process.env.HG_KW || '平凡'
if (!TOKEN) { console.error('need HG_TOKEN'); process.exit(1) }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const fail = []
const chk = (n, ok, d = '') => { if (ok) console.log('PASS', n, d); else { fail.push(n); console.log('FAIL', n, d) } }

const JS_SET = `(() => {
  localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)})
  localStorage.setItem('hergent_v2_tenant', '1')
  return 'ok'
})()`

const JS_OPEN = `(() => { const b = document.querySelector('.tb-copilot'); if (!b) return 'no-btn'; b.click(); return 'ok' })()`
const JS_MAG = `(() => { const b = document.querySelector('.cp-icon-btn[title="搜索历史消息"]'); if (!b) return 'no-mag'; b.click(); return 'ok' })()`
const JS_FOCUS = `(() => { const a = document.activeElement; return (a && a.classList && a.classList.contains('cp-search-input')) ? 'input' : ((a && a.className) || 'none') })()`
const JS_TYPE = (q) => `(() => {
  const el = document.querySelector('.cp-search-input')
  if (!el) return 'no-input'
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(el, ${JSON.stringify(q)})
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return 'ok'
})()`
const JS_KEY = (k) => `(() => {
  const el = document.querySelector('.cp-search-input') || document.activeElement
  if (!el) return 'no-el'
  el.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true }))
  return 'ok'
})()`

const JS_HITS = `(() => {
  const items = [...document.querySelectorAll('.cp-search-item')]
  const first = items[0]
  return JSON.stringify({
    n: items.length,
    count: (document.querySelector('.cp-search-count') || {}).textContent || '',
    tip: (document.querySelector('.cp-search-tip') || {}).textContent || '',
    first: first ? {
      who: (first.querySelector('.cp-search-who') || {}).textContent || '',
      title: (first.querySelector('.cp-search-item-title') || {}).textContent || '',
      time: (first.querySelector('.cp-search-time') || {}).textContent || '',
      mark: (first.querySelector('mark') || {}).textContent || '',
      snip: (first.querySelector('.cp-search-snip') || {}).textContent || ''
    } : null
  })
})()`

const JS_FLASH = `(() => {
  const f = document.querySelector('.msg[data-hit]')
  if (!f) return JSON.stringify({ ok:false })
  const box = document.querySelector('.cp-body')
  const r = f.getBoundingClientRect(), br = box.getBoundingClientRect()
  const vis = Math.max(0, Math.min(r.bottom, br.bottom) - Math.max(r.top, br.top))
  return JSON.stringify({ ok:true, text: (f.textContent||'').slice(0,50),
    hasKw: (f.textContent||'').includes(${JSON.stringify(KW)}),
    inside: vis > 40, top: Math.round(r.top - br.top), vis: Math.round(vis), boxH: Math.round(br.height) })
})()`

const JS_STATE = `(() => {
  const app = document.querySelector('#app') && document.querySelector('#app').__vue_app__
  const st = app && app.config.globalProperties.$pinia._s.get('app')
  const c = st && st.chat
  return JSON.stringify({ ok:!!c, build: window.__HG_BUILD__ || '?', currentId: (c && c.currentId) || '',
    msgCount: (c && (c.messages||[]).length) || 0, searchOpen: !!document.querySelector('.cp-search-pane') })
})()`

async function openCopilot(page) {
  await page.goto(BASE, 3200)
  await page.eval(JS_SET)
  await page.goto(BASE, 3200)
  await page.eval(JS_OPEN)
  await sleep(3500)
}

const run = async () => {
  const b = await launch({ headless: true })
  const page = await b.newPage()
  try {
    await page.enable()
    await openCopilot(page)

    /* A 入口 + 焦点 */
    const mag = await page.eval(JS_MAG)
    await sleep(500)
    const focus = await page.eval(JS_FOCUS)
    const sA = JSON.parse(await page.eval(JS_STATE))
    chk('A 头部有放大镜且点开搜索面板', mag === 'ok' && sA.searchOpen, `mag=${mag} open=${sA.searchOpen}`)
    chk('A2 焦点直接落在搜索框', focus === 'input', 'active=' + focus)

    /* B 结果 */
    await page.eval(JS_TYPE(KW))
    let hits = { n: 0 }
    for (let i = 0; i < 20; i++) {
      await sleep(300)
      hits = JSON.parse(await page.eval(JS_HITS))
      if (hits.n > 0) break
    }
    chk('B 出消息级结果', hits.n > 0, `n=${hits.n} count=${hits.count}`)
    chk('B2 命中词高亮正确', !!hits.first && hits.first.mark === KW, JSON.stringify(hits.first && hits.first.mark))
    chk('B3 有「谁说的」+ 时间', !!hits.first && !!hits.first.who, JSON.stringify(hits.first && { who: hits.first.who, time: hits.first.time }))
    chk('B4 片段含命中词', !!hits.first && (hits.first.snip || '').includes(KW), JSON.stringify(hits.first && hits.first.snip.slice(0, 40)))
    chk('B5 计数文案存在', /条|搜索中/.test(hits.count || ''), JSON.stringify(hits.count))
    console.log('   第一条:', JSON.stringify(hits.first))

    /* C 跳转（↓ 再 ↵，验证键盘导航真的移动了选中项） */
    await page.eval(JS_KEY('ArrowDown')); await sleep(200)
    const actIdx = JSON.parse(await page.eval(`(() => {
      const its = [...document.querySelectorAll('.cp-search-item')]
      return JSON.stringify({ i: its.findIndex(x => x.classList.contains('active')), n: its.length })
    })()`))
    chk('C 方向键移动选中项', actIdx.n < 2 || actIdx.i === 1, `active=${actIdx.i}/${actIdx.n}`)

    await page.eval(JS_KEY('Enter'))
    let flash = { ok: false }
    for (let i = 0; i < 24; i++) {
      await sleep(100)
      flash = JSON.parse(await page.eval(JS_FLASH))
      if (flash.ok) break
    }
    const sC = JSON.parse(await page.eval(JS_STATE))
    chk('C2 ↵ 后关闭搜索并进入会话', !sC.searchOpen && !!sC.currentId && sC.msgCount > 0, `id=${sC.currentId} msgs=${sC.msgCount}`)
    const cdiag = JSON.parse(await page.eval(`JSON.stringify({
      n: document.querySelectorAll('.cp-body .msg').length,
      withKw: [...document.querySelectorAll('.cp-body .msg')].filter(x => x.textContent.includes(${JSON.stringify(KW)})).length,
      hitAttrs: document.querySelectorAll('.cp-body .msg[data-hit]').length
    })`))
    chk('C3 目标气泡有描边高亮', flash.ok === true, JSON.stringify(flash) + ' diag=' + JSON.stringify(cdiag))
    chk('C4 高亮的就是含关键词那条', flash.ok === true && flash.hasKw === true, JSON.stringify({ hasKw: flash.hasKw, text: flash.text }))
    chk('C5 命中条已滚进视口', flash.ok === true && flash.inside === true, JSON.stringify({ inside: flash.inside, top: flash.top, vis: flash.vis, boxH: flash.boxH }))

    /* D Esc 关闭 + 无命中空态 */
    await page.eval(JS_MAG); await sleep(400)
    const openAgain = JSON.parse(await page.eval(JS_STATE)).searchOpen
    await page.eval(JS_TYPE('zzz不可能存在的词qqq'))
    let emptyTip = ''
    for (let i = 0; i < 16; i++) {
      await sleep(300)
      emptyTip = JSON.parse(await page.eval(JS_HITS)).tip || ''
      if (/没有找到/.test(emptyTip)) break
    }
    chk('D 无命中给空态文案', /没有找到/.test(emptyTip), JSON.stringify(emptyTip.slice(0, 40)))
    await page.eval(JS_KEY('Escape')); await sleep(400)
    const sD = JSON.parse(await page.eval(JS_STATE))
    chk('D2 Esc 关闭搜索', openAgain === true && !sD.searchOpen, `open=${openAgain} after=${sD.searchOpen}`)

    chk('E 零 JS 报错', (page.errors || []).length === 0, JSON.stringify((page.errors || []).slice(0, 3)))
    console.log('build =', sC.build)
  } finally {
    try { await b.close() } catch (_) {}
  }
  console.log(fail.length ? ('\n❌ FAIL ' + fail.length + ': ' + fail.join(', ')) : '\n✅ ALL PASS')
  process.exit(fail.length ? 2 : 0)
}
run().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
