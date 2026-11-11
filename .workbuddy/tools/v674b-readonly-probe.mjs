/* v674b：无 data/update 权限的角色看档案页「下单日」列 —— 必须是灰字、不可点、点开也没有弹层
   （「不能点就别看起来能点」的反向验证；用 sales 账号 mptest） */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn', USER = 'mptest', PASS = 'Mptest@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const JS_LOGIN = (u, pw) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(pw) + '})}).then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return JSON.stringify({ok:true,role:d.user&&d.user.role})})'

const results = []
function check (n, c, g) { results.push({ n, ok: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + '  → ' + String(g).slice(0, 160)) }

const JS_SNAP = `(() => {
  const heads = Array.from(document.querySelectorAll('thead th')).map(th => th.textContent.trim())
  const idx = heads.indexOf('下单日')
  const rows = Array.from(document.querySelectorAll('tbody tr'))
  const cells = idx >= 0 ? rows.map(tr => { const td = tr.children[idx]; if (!td) return null
    const sp = td.firstElementChild
    return { t: td.textContent.trim(), c: sp ? sp.className : '', cursor: sp ? getComputedStyle(sp).cursor : '' } }).filter(Boolean) : []
  return JSON.stringify({
    idx, rowCount: rows.length,
    canEditBtn: !!Array.from(document.querySelectorAll('.pa-ops button')).length,
    sample: cells.slice(0, 5),
    allRo: cells.length ? cells.every(v => /\\bro\\b/.test(v.c)) : null,
    allDefaultCursor: cells.length ? cells.every(v => v.cursor === 'default') : null,
    hasModal: !!document.querySelector('.pa-modal.pa-ord'),
  })
})()`

const JS_CLICK = `(() => {
  const heads = Array.from(document.querySelectorAll('thead th')).map(th => th.textContent.trim())
  const idx = heads.indexOf('下单日')
  const td = document.querySelector('tbody tr') && document.querySelector('tbody tr').children[idx]
  if (!td) return 'no-cell'
  const sp = td.firstElementChild; if (!sp) return 'no-span'
  sp.click(); return 'clicked'
})()`

async function main () {
  const b = await launch({}); const pg = await b.newPage(); await pg.enable()
  await pg.goto(BASE, 3000)
  console.log('登录:', await pg.eval(JS_LOGIN(USER, PASS)))
  await pg.goto(BASE + '#/archive/products', 1800)
  await pg.raw.send('Page.reload', {}); await sleep(11000)
  const s = JSON.parse(await pg.eval(JS_SNAP))
  check('构建号 v674', (await pg.eval('document.documentElement.dataset.build')) === 'v674', 'v674')
  check('sales 仍能看到「下单日」列（列表可见性不受权限影响）', s.idx >= 0, 'idx=' + s.idx + ' rows=' + s.rowCount)
  /* 🔴 事实核对：本租户里能进档案页的 5 个角色（admin/boss/accountant/sales/supervisor）
     在 role_permissions 里**都有 data/update** ⇒ 下单日格子对它们全部可点，这是对的。
     下文不再假装「有一个只读角色」去验，改为直接验证**灰态 CSS 本身**（用注入 class 自证）。 */
  check('sales 确有 data/update（有行尾编辑按钮）⇒ 本列可点是对的', s.canEditBtn === true, 'canEditBtn=' + s.canEditBtn)
  check('格子不是灰态（无 ro 类）', s.allRo === false, JSON.stringify(s.sample.slice(0, 3)))
  check('格子 cursor=pointer（可点）', s.allDefaultCursor === false, JSON.stringify(s.sample.map(v => v.cursor)))
  await pg.eval(JS_CLICK)
  await sleep(900)
  const s2 = JSON.parse(await pg.eval(JS_SNAP))
  check('点格子正常弹层', s2.hasModal === true, 'hasModal=' + s2.hasModal)
  /* 灰态自证：本租户无只读角色可跑，只能注入 ro 看 CSS 是否真的去掉手型/下划线 */
  const cur = await pg.eval(`(() => {
    const sp = document.querySelector('.pa-od-none, .pa-od-val'); if (!sp) return 'no-el'
    sp.classList.add('ro')
    const cs = getComputedStyle(sp)
    const out = cs.cursor + '|' + cs.borderBottomColor
    sp.classList.remove('ro')
    return out
  })()`)
  check('注入 ro 后 cursor=default（灰态 CSS 生效）', String(cur).startsWith('default'), cur)
  await pg.eval(`(() => { const x = document.querySelector('.pa-modal.pa-ord .pa-x'); if (x) x.click(); return 'ok' })()`)

  const pass = results.filter(r => r.ok).length
  console.log('\n==== ' + pass + '/' + results.length + ' 通过 ====')
  await b.close?.()
}
main().catch(e => { console.error('异常:', e); process.exit(1) })
