/* v673b 真机：改单态「批量操作 → 批量设置下单日」弹窗（打开即验，不点应用）*/
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn', USER = 'mptestsp', PASS = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const JS_LOGIN = (u, pw) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(pw) + '})}).then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));localStorage.removeItem("hergent.forecast.brandSel");return JSON.stringify({ok:true})})'

const res = []
const check = (n, c, g) => { res.push(!!c); console.log((c ? '✓' : '✗') + ' ' + n + '  → ' + String(g).slice(0, 200)) }

async function main () {
  const b = await launch({}); const pg = await b.newPage(); await pg.enable()
  await pg.goto(BASE, 3000)
  console.log('登录:', await pg.eval(JS_LOGIN(USER, PASS)))
  await pg.goto(BASE + '/#/forecast', 1800)
  await pg.raw.send('Page.reload', {}); await sleep(13000)

  // 进改单
  const edit = await pg.eval(`(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => /^(\\s*)改单/.test(b.textContent) || b.textContent.replace(/\\s+/g,'') === '改单')
    if (!btn) return 'no-btn'
    btn.click(); return 'clicked'
  })()`)
  check('进入改单', edit === 'clicked', edit)
  await sleep(3500)

  // 全选当前可见（序号列表头复选框）
  const sel = await pg.eval(`(() => {
    const cb = document.querySelector('thead input.row-pick')
    if (!cb) return 'no-cb'
    if (!cb.checked) cb.click()
    return 'clicked'
  })()`)
  await sleep(700)
  const badge = await pg.eval(`(() => {
    const menu = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('批量操作'))
    return menu ? menu.textContent.replace(/\\s+/g,' ').trim() : ''
  })()`)
  check('全选可见行（角标给出已选数）', /批量操作\s*\d+/.test(badge), badge)

  // 打开批量操作 → 批量设置下单日
  const open = await pg.eval(`(() => {
    const menu = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('批量操作'))
    if (!menu) return 'no-menu'
    menu.click()
    return 'opened'
  })()`)
  await sleep(700)
  const hasItem = await pg.eval(`(() => {
    const items = Array.from(document.querySelectorAll('.batch-item')).map(x => x.textContent.replace(/\\s+/g,' ').trim())
    return JSON.stringify(items)
  })()`)
  check('批量菜单有「批量设置下单日」', /批量设置下单日/.test(hasItem), hasItem)

  const clickItem = await pg.eval(`(() => {
    const it = Array.from(document.querySelectorAll('.batch-item')).find(x => x.textContent.includes('批量设置下单日'))
    if (!it) return 'no-item'
    it.click(); return 'clicked'
  })()`)
  check('点击打开弹窗', clickItem === 'clicked', clickItem)
  await sleep(1200)

  const modal = await pg.eval(`(() => {
    const t = document.querySelector('.modal, .m-card, [role=dialog]')
    const txt = t ? t.textContent.replace(/\\s+/g,' ').trim() : ''
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('按识别结果设置'))
    const disabled = btn ? btn.disabled : null
    const chips = Array.from(document.querySelectorAll('.cb-chip')).map(c => c.textContent.trim())
    const preview = document.querySelector('.ord-preview')
    const radios = Array.from(document.querySelectorAll('.ord-mode')).map(x => x.textContent.trim())
    return JSON.stringify({
      hasTitle: /批量设置下单日/.test(txt),
      btnText: btn ? btn.textContent.replace(/\\s+/g,' ').trim() : null,
      btnDisabled: disabled,
      chips: chips.slice(0, 8),
      preview: preview ? preview.textContent.replace(/\\s+/g,' ').trim() : null,
      radios,
      lead: /不产生报单数量/.test(txt),
    })
  })()`)
  const m = JSON.parse(modal)
  check('弹窗标题=批量设置下单日', m.hasTitle, m.hasTitle)
  check('写明「不产生报单数量」', m.lead, m.lead)
  check('五个规则选项', m.radios.length === 5, JSON.stringify(m.radios))
  check('识别按钮可用且给出可识别数', m.btnText && /按识别结果设置（\d+ 个）/.test(m.btnText) && m.btnDisabled === false, m.btnText + ' disabled=' + m.btnDisabled)
  check('当前下单日分布有内容', m.chips.length > 0, JSON.stringify(m.chips))

  // 选「每月几号」→ 等重渲染 → 再填非法值，看是否标红并说明
  const pickRadio = await pg.eval(`(() => {
    const r = Array.from(document.querySelectorAll('.ord-mode')).find(x => x.textContent.trim() === '每月几号')
    if (!r) return 'no-radio'
    r.querySelector('input[type=radio]').click()
    return 'clicked'
  })()`)
  check('点「每月几号」', pickRadio === 'clicked', pickRadio)
  await sleep(600)
  const hasSub = await pg.eval(`(() => !!document.querySelector('.ord-sub input.cb-input'))()`)
  check('出现「每月几号」输入框', hasSub === true, hasSub)
  const fill = await pg.eval(`(() => {
    const inp = document.querySelector('.ord-sub input.cb-input')
    if (!inp) return 'no-input'
    inp.value = '3、7、11、32'
    inp.dispatchEvent(new Event('input', { bubbles: true }))
    return 'filled'
  })()`)
  check('填入 3、7、11、32', fill === 'filled', fill)
  await sleep(800)
  const bad = await pg.eval(`(() => {
    const inp = document.querySelector('.ord-sub input.cb-input')
    const sums = Array.from(document.querySelectorAll('.cb-sum')).map(x => x.textContent.trim())
    return JSON.stringify({ hasBad: inp ? inp.classList.contains('bad') : null, sums })
  })()`)
  const bd = JSON.parse(bad)
  check('非法值(32) 标红并说明 1~31', bd.hasBad === true && bd.sums.some(t => /1~31/.test(t)), JSON.stringify(bd))

  await b.close?.()
  const bad2 = res.filter(x => !x).length
  console.log('\n=== ' + (bad2 ? 'FAIL ' + bad2 + '/' + res.length : 'PASS ' + res.length + '/' + res.length) + ' ===')
  process.exit(bad2 ? 1 : 0)
}
main().catch(e => { console.error('异常:', e && e.message); process.exit(1) })
