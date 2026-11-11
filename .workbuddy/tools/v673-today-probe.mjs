/* v673 真机复核：下单日列 / 今日下单筛选 / 品牌叠加 / 复制报单提示
   期望值（由接口 + 同一份 orderDays 判定算出，2026-10-31 = 周六、31 号单号）：
     共 187 行，已配下单日 32 个 ⇒ 今日命中 166（蒙牛低温57 蒙牛鲜奶21 简爱51 新希望37）
     勾「新希望」叠加 ⇒ 37 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn', USER = 'mptestsp', PASS = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const JS_LOGIN = (u, pw) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(pw) + '})}).then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));localStorage.removeItem("hergent.forecast.brandSel");return JSON.stringify({ok:true})})'

const results = []
function check (name, cond, got) {
  results.push({ name, ok: !!cond, got: String(got) })
  console.log((cond ? '✓' : '✗') + ' ' + name + '  → ' + String(got).slice(0, 160))
}

const JS_SNAP = `(() => {
  const pin = document.querySelector('.pin')
  const heads = Array.from(document.querySelectorAll('thead th')).map(th => th.textContent.trim())
  const hasCol = heads.some(h => h.startsWith('下单日'))
  const colVals = Array.from(document.querySelectorAll('td.fc-order')).slice(0, 14)
    .map(td => td.textContent.trim())
  const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.replace(/\\s+/g,'').startsWith('今日下单'))
  return JSON.stringify({
    build: document.documentElement.dataset.build || '?',
    hasCol,
    headCount: heads.length,
    colVals,
    btnFound: !!btn,
    btnOn: btn ? btn.classList.contains('on') : null,
    btnTitle: btn ? btn.title : '',
    pin: pin ? pin.textContent.replace(/\\s+/g,' ').trim().slice(0, 220) : '',
  })
})()`

const JS_CLICK_TODAY = `(() => {
  const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.replace(/\\s+/g,'').startsWith('今日下单'))
  if (!btn) return 'no-btn'
  btn.click(); return 'clicked'
})()`

async function main () {
  const b = await launch({}); const pg = await b.newPage(); await pg.enable()
  await pg.goto(BASE, 3000)
  console.log('登录:', await pg.eval(JS_LOGIN(USER, PASS)))
  await pg.goto(BASE + '/#/forecast', 1800)
  await pg.raw.send('Page.reload', {}); await sleep(13000)

  const s0 = JSON.parse(await pg.eval(JS_SNAP))
  check('构建号 v673', s0.build === 'v673', s0.build)
  check('表头有「下单日」列', s0.hasCol, 'heads=' + s0.headCount)
  check('未筛选时显示 187 个商品', /187 个商品/.test(s0.pin), s0.pin.slice(0, 60))
  check('今日下单按钮存在', s0.btnFound, s0.btnFound)
  check('按钮初始未激活', s0.btnOn === false, s0.btnOn)
  check('按钮 title 写清今天', /10月31日 周六/.test(s0.btnTitle), s0.btnTitle.slice(0, 80))
  check('列值来自规则文案', s0.colVals.some(v => /单号|双号|每月|周一|周二|周三|周四|周五|周六|周日|未设置|每天/.test(v)) && !s0.colVals.some(v => v === '—'),
    JSON.stringify(s0.colVals))

  console.log('点今日下单:', await pg.eval(JS_CLICK_TODAY))
  await sleep(1600)
  const s1 = JSON.parse(await pg.eval(JS_SNAP))
  check('筛选后 166 / 共 187', /筛选后\s*166\s*\/\s*共 187 行/.test(s1.pin), s1.pin.slice(0, 90))
  check('汇总条自证来源含「今日下单」', /今日下单/.test(s1.pin), s1.pin.slice(0, 120))
  check('按钮已激活', s1.btnOn === true, s1.btnOn)

  /* 叠加品牌：勾新希望 */
  const tick = await pg.eval(`(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('品牌'))
    if (!btn) return 'no-btn'
    btn.click(); return 'opened'
  })()`)
  await sleep(700)
  const ticked = await pg.eval(`(() => {
    const clear = Array.from(document.querySelectorAll('.bp-acts .link-btn')).find(x => x.textContent.trim() === '清空')
    if (clear) clear.click()
    const item = Array.from(document.querySelectorAll('.bp-item')).find(l => l.textContent.trim() === '新希望')
    if (!item) return 'no-item'
    item.querySelector('input[type=checkbox]').click()
    return 'ticked'
  })()`)
  await sleep(1600)
  const s2 = JSON.parse(await pg.eval(JS_SNAP))
  check('品牌浮层打开', tick === 'opened', tick)
  check('勾到新希望', ticked === 'ticked', ticked)
  check('今日+新希望 = 37', /筛选后\s*37\s*\/\s*共 187 行/.test(s2.pin), s2.pin.slice(0, 120))
  check('汇总条自证「2 项筛选」', /等 2 项/.test(s2.pin), s2.pin.slice(0, 140))
  const title = await pg.eval(`(() => { const e = document.querySelector('.pin-filtered'); return e ? e.title : '' })()`)
  check('title 写全两个来源', /品牌 1\/5/.test(title) && /今日下单/.test(title), title.slice(0, 120))

  /* 关掉复制面板前先验证列值真的按规则渲染：品牌换成蒙牛低温（其中有 13 个配了规则），再滚一屏 */
  await pg.eval(`(() => {
    const clr = Array.from(document.querySelectorAll('.bp-acts .link-btn')).find(x => x.textContent.trim() === '清空')
    if (clr) clr.click()
    const item = Array.from(document.querySelectorAll('.bp-item')).find(l => l.textContent.trim() === '蒙牛低温')
    if (item) item.querySelector('input[type=checkbox]').click()
    return 'ok'
  })()`)
  await sleep(1500)
  await pg.eval(`(() => {
    const cands = Array.from(document.querySelectorAll('div')).filter(d => d.scrollHeight > d.clientHeight + 200 && d.querySelector('table'))
    cands.sort((a, b) => b.scrollHeight - a.scrollHeight)
    if (cands[0]) cands[0].scrollTop = Math.floor(cands[0].scrollHeight * 0.35)
    return cands.length
  })()`)
  await sleep(1200)
  const ruleCells = await pg.eval(`(() => JSON.stringify(Array.from(document.querySelectorAll('td.fc-order')).map(td => td.textContent.trim())))()`)
  const rc = JSON.parse(ruleCells)
  check('滚动后能看到规则文案（单号/双号/每月/周X）', rc.some(v => /^(单号|双号|每天|每月|周)/.test(v)), JSON.stringify(rc.slice(0, 14)))

  /* 复制报单面板提示 */
  const cp = await pg.eval(`(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('复制报单'))
    if (!btn) return 'no-btn'
    btn.click()
    return 'opened'
  })()`)
  await sleep(700)
  const cpTip = await pg.eval(`(() => {
    const t = document.querySelector('.copy-pop .cp-tip')
    const n = document.querySelector('.copy-pop .cp-tip.ok')
    return JSON.stringify({ tip: t ? t.textContent.replace(/\\s+/g,' ').trim() : null, ok: n ? n.textContent.replace(/\\s+/g,' ').trim() : null })
  })()`)
  const cpObj = JSON.parse(cpTip)
  check('复制面板提示含「今日下单（10月31日 周六）」', !!cpObj.tip && /今日下单（10月31日 周六）/.test(cpObj.tip), cpObj.tip)

  console.log('\n=== 汇总 ===')
  const bad = results.filter(r => !r.ok)
  console.log(bad.length ? 'FAIL ' + bad.length + '/' + results.length : 'PASS ' + results.length + '/' + results.length)
  await b.close?.()
  process.exit(bad.length ? 1 : 0)
}
main().catch(e => { console.error('异常:', e && e.message); process.exit(1) })
