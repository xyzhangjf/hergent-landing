/* v674 真机复核：商品档案页「下单日」列 + 单条编辑弹层 + 真写入 + 回滚

   验证链（一条不能少）：
     ① 列真的在表头、且位置紧跟「到货周期」
     ② 列值三态渲染（有规则 → 短文案；未设置 → 「未设」）
     ③ 点「未设」打开弹层，**回显当前值**（不是空表单）
     ④ 选规则 → 预览变 → 保存按钮从禁用转可用 → 点保存
     ⑤ 接口里该商品 order_days 真的变了（防「保存了没写进去」）
     ⑥ 单元格立刻变（本地同步）
     ⑦ **回滚**到空串（不留痕；探针不许改脏生产）

   账号用 mptestsp（supervisor，有 data/update）。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const _SRC = '/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/src/utils/orderDays.js'
const _TMP = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/.orderDays.probe.mjs'
writeFileSync(_TMP, readFileSync(_SRC, 'utf8'))
const M = await import(pathToFileURL(_TMP).href)
const BASE = 'https://hergent.cn', USER = 'mptestsp', PASS = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const JS_LOGIN = (u, pw) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(pw) + '})}).then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return JSON.stringify({ok:true})})'

const results = []
function check (name, cond, got) {
  results.push({ name, ok: !!cond, got: String(got) })
  console.log((cond ? '✓' : '✗') + ' ' + name + '  → ' + String(got).slice(0, 200))
}

const AUTH = "Authorization:'Bearer '+localStorage.getItem('hergent_v2_token')"

const JS_SNAP = `(() => {
  const heads = Array.from(document.querySelectorAll('thead th')).map(th => th.textContent.trim())
  const idx = heads.indexOf('下单日')
  const cyc = heads.indexOf('到货周期')
  const rows = Array.from(document.querySelectorAll('tbody tr'))
  const cells = idx >= 0 ? rows.map(tr => {
    const td = tr.children[idx]
    if (!td) return null
    const sp = td.firstElementChild
    return { t: td.textContent.trim(), c: sp ? sp.className : '' }
  }).filter(Boolean) : []
  return JSON.stringify({
    build: document.documentElement.dataset.build || '?',
    idx, cyc, heads,
    rowCount: rows.length,
    vals: cells.slice(0, 60),
  })
})()`

const JS_OPEN_FIRST_UNSET = `(() => {
  const heads = Array.from(document.querySelectorAll('thead th')).map(th => th.textContent.trim())
  const idx = heads.indexOf('下单日'), nIdx = heads.indexOf('名称')
  const rows = Array.from(document.querySelectorAll('tbody tr'))
  for (const tr of rows) {
    const td = tr.children[idx]; if (!td) continue
    const sp = td.querySelector('.pa-od-none')
    if (!sp) continue
    if (sp.classList.contains('ro')) return JSON.stringify({ ok: false, why: 'ro(无权限)' })
    sp.click()
    return JSON.stringify({ ok: true, name: tr.children[nIdx].textContent.trim(), cell: td.textContent.trim() })
  }
  return JSON.stringify({ ok: false, why: 'no-unset-row' })
})()`

const JS_MODAL = `(() => {
  const m = document.querySelector('.pa-modal.pa-ord')
  if (!m) return JSON.stringify({ open: false })
  const g = (s) => { const e = m.querySelector(s); return e ? e.textContent.replace(/\\s+/g, ' ').trim() : '' }
  const modes = Array.from(m.querySelectorAll('.ord-mode')).map(x => x.textContent.trim())
  const saveBtn = Array.from(m.querySelectorAll('.pa-modal-ft .btn')).find(b => /保存/.test(b.textContent))
  const checked = Array.from(m.querySelectorAll('.ord-mode input')).filter(i => i.checked).map(i => i.value)
  return JSON.stringify({
    open: true,
    title: g('.pa-modal-hd b'),
    now: g('.pa-od-v'),
    hit: g('.pa-od-hit'),
    modes,
    checked,
    prev: g('.pa-ord-preview'),
    sum: g('.pa-modal-ft .pa-ft-note'),
    saveDisabled: saveBtn ? saveBtn.disabled : null,
    saveTitle: saveBtn ? saveBtn.title : '',
  })
})()`

const JS_PICK = (t) => `(() => {
  const m = document.querySelector('.pa-modal.pa-ord')
  if (!m) return 'no-modal'
  const r = Array.from(m.querySelectorAll('.ord-mode')).find(x => x.textContent.trim() === ${JSON.stringify(t)})
  if (!r) return 'no-option'
  r.querySelector('input').click()
  return 'ok'
})()`

const JS_SAVE = `(() => {
  const m = document.querySelector('.pa-modal.pa-ord')
  if (!m) return 'no-modal'
  const b = Array.from(m.querySelectorAll('.pa-modal-ft .btn')).find(x => /保存/.test(x.textContent))
  if (!b) return 'no-btn'
  if (b.disabled) return 'disabled'
  b.click(); return 'clicked'
})()`

const JS_API_BY_NAME = (name) => `fetch('/api/products?keyword=' + encodeURIComponent(${JSON.stringify(name)}), { headers: { ${AUTH} } })
  .then(r => r.json())
  .then(d => { const it = (d.items || []).find(x => x.name === ${JSON.stringify(name)}) || null
    return JSON.stringify(it ? { id: it.id, name: it.name, order_days: it.order_days } : null) })`

const JS_ROLLBACK = (pid) => `fetch('/api/products/batch-order-days', { method: 'POST',
  headers: { 'Content-Type': 'application/json', ${AUTH} },
  body: JSON.stringify({ product_ids: [${pid}], rule: '' }) }).then(r => r.json()).then(d => JSON.stringify(d))`

async function main () {
  const b = await launch({}); const pg = await b.newPage(); await pg.enable()
  await pg.goto(BASE, 3000)
  console.log('登录:', await pg.eval(JS_LOGIN(USER, PASS)))
  await pg.goto(BASE + '/#/archive/products', 1800)
  await pg.raw.send('Page.reload', {}); await sleep(11000)

  const s0 = JSON.parse(await pg.eval(JS_SNAP))
  check('构建号 v674', s0.build === 'v674', s0.build)
  check('表头有「下单日」列', s0.idx >= 0, 'idx=' + s0.idx + ' heads=' + s0.heads.length)
  check('下单日紧跟「到货周期」之后', s0.idx === s0.cyc + 1, 'cyc=' + s0.cyc + ' od=' + s0.idx)
  check('渲染出商品行', s0.rowCount > 0, 'rows=' + s0.rowCount)
  check('列值：未设置显示「未设」而非破折号',
    s0.vals.some(v => v.t === '未设') && !s0.vals.some(v => v.t === '—'),
    JSON.stringify(s0.vals.slice(0, 6).map(v => v.t)))
  check('单元格可点（无 ro 类）', s0.vals.some(v => /pa-od-(val|none)/.test(v.c) && !/ro/.test(v.c)),
    JSON.stringify(s0.vals.slice(0, 4).map(v => v.c)))

  /* ---- 打开第一个「未设」的品 ---- */
  const op = JSON.parse(await pg.eval(JS_OPEN_FIRST_UNSET))
  check('点「未设」格子打开弹层', op.ok === true, JSON.stringify(op))
  if (!op.ok) { console.log('\n中止：无法打开弹层'); await b.close?.(); return }
  await sleep(900)

  const m0 = JSON.parse(await pg.eval(JS_MODAL))
  check('弹层存在', m0.open === true, m0.open)
  check('标题带商品名', m0.title.indexOf(op.name.slice(0, 8)) >= 0, m0.title)
  check('回显当前值「未设置（按每天算）」', /未设置/.test(m0.now), m0.now)
  check('给出「今天在列」判断（未设置恒命中）', m0.hit === '今天在列', m0.hit)
  check('5 个规则选项齐全', m0.modes.length === 5, JSON.stringify(m0.modes))
  check('未选规则时保存按钮禁用', m0.saveDisabled === true, 'disabled=' + m0.saveDisabled)
  check('底部提示引导先选规则', /先选一个下单日规则/.test(m0.sum), m0.sum)

  /* ---- 选「双号」 ---- */
  check('点「双号」', (await pg.eval(JS_PICK('双号'))) === 'ok', 'picked')
  await sleep(700)
  const m1 = JSON.parse(await pg.eval(JS_MODAL))
  check('双号被选中回显', m1.checked.join(',') === 'p:even', JSON.stringify(m1.checked))
  check('预览变成「双号」', /双号/.test(m1.prev), m1.prev)
  check('保存按钮转为可用', m1.saveDisabled === false, 'disabled=' + m1.saveDisabled)
  check('底部汇总说清将改为什么', /将改为「双号」/.test(m1.sum), m1.sum)

  /* ---- 保存 ---- */
  check('点保存', (await pg.eval(JS_SAVE)) === 'clicked', 'clicked')
  await sleep(2500)

  const m2 = JSON.parse(await pg.eval(JS_MODAL))
  check('保存后弹层关闭', m2.open === false, m2.open)

  const s1 = JSON.parse(await pg.eval(JS_SNAP))
  const row = s1.vals.find(v => v.t === '双号')
  check('单元格立刻变「双号」（本地同步）', !!row, JSON.stringify(s1.vals.slice(0, 8).map(v => v.t)))

  /* ---- 接口核对 + 回滚 ---- */
  const api0 = JSON.parse(await pg.eval(JS_API_BY_NAME(op.name)) || 'null')
  check('接口里 order_days 真的写成 p:even', api0 && api0.order_days === 'p:even',
    api0 ? JSON.stringify(api0) : 'null')
  if (api0 && api0.id) {
    const rb = JSON.parse(await pg.eval(JS_ROLLBACK(api0.id)))
    check('回滚为空串成功', !!rb && rb.success !== false, JSON.stringify(rb).slice(0, 120))
    const api1 = JSON.parse(await pg.eval(JS_API_BY_NAME(op.name)) || 'null')
    check('回滚后接口值为空（不留痕）', api1 && String(api1.order_days || '') === '',
      api1 ? JSON.stringify({ order_days: api1.order_days }) : 'null')
  } else check('取到商品 id', false, api0 ? JSON.stringify(api0) : 'null')

  /* ---- 已配规则的品：渲染文案必须 == orderRuleText(rule) ---- */
  const rp = JSON.parse(await pg.eval(`fetch('/api/products?limit=5000', { headers: { ${AUTH} } })
    .then(r => r.json())
    .then(d => { const it = (d.items || []).find(x => String(x.order_days || '').trim()); return JSON.stringify(it ? { id: it.id, name: it.name, order_days: it.order_days } : null) })`) || 'null')
  check('库里存在已配下单日的商品', !!rp, rp ? JSON.stringify(rp) : 'null')
  if (rp) {
    const want = M.orderRuleText(rp.order_days)
    await pg.eval(`(() => { const inp = document.querySelector('.pa-kw'); if (!inp) return 'x'
      inp.value = ${JSON.stringify(rp.name)}; inp.dispatchEvent(new Event('input', { bubbles: true })); return 'ok' })()`)
    await sleep(2200)
    const s2 = JSON.parse(await pg.eval(JS_SNAP))
    const hit = s2.vals.find(v => v.t === want)
    check('已配规则的品渲染成短文案（= orderRuleText）', !!hit,
      'want=' + want + ' rule=' + rp.order_days + ' got=' + JSON.stringify(s2.vals.slice(0, 5).map(v => v.t)))
    check('已配规则的行也保持可点', !!hit && /pa-od-val/.test(hit.c) && !/ro/.test(hit.c), hit ? hit.c : 'no-row')
  }

  const pass = results.filter(r => r.ok).length
  console.log('\n==== ' + pass + '/' + results.length + ' 通过 ====')
  if (pass < results.length) results.filter(r => !r.ok).forEach(r => console.log('FAIL:', r.name, '→', r.got))
  await b.close?.()
}
main().catch(e => { console.error('探针异常:', e); process.exit(1) })
