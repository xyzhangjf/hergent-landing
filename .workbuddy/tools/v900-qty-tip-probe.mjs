const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v900 线上只读复检：查看态「报单数字」不再有「¥X（按行单价估算）」弹窗。
   检查三件事：① 数字格里没有 `.tip` 子元素、没有 ¥ 文本；
   ② `tip-wrap`（虚线下划线/help 光标）只挂在**真有悬停内容**（title 非空）的格上；
   ③ 不写库、page error 0。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.BASE || 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.goto(BASE + '/#/login', 6000)
await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j = await r.json().catch(()=>null)
  const tk = (j&&j.data&&j.data.token)||(j&&j.token)
  if (tk) localStorage.setItem('hg_token', tk)
  return !!tk
})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(11000)
await page.eval(`(function(){
  const sel = document.querySelector('select'); if (!sel) return 'x'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月14日') >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return o.textContent.trim()
})()`)
await sleep(9000)

const scan = `(function(){
  const tx = e => ((e && e.innerText) || '').trim()
  const tbl = [...document.querySelectorAll('table')].find(t =>
    [...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0))
  if (!tbl) return { err: 'no-table' }
  const cells = [...tbl.querySelectorAll('tbody .qty-num')]
  const tipN = cells.reduce((n, c) => n + c.querySelectorAll('.tip').length, 0)
  const yenN = cells.filter(c => tx(c).indexOf('¥') >= 0).length
  const wrapWithTitle = cells.filter(c => c.classList.contains('tip-wrap') &&
    (c.getAttribute('title') || '').trim()).length
  const wrapNoTitle = cells.filter(c => c.classList.contains('tip-wrap') &&
    !(c.getAttribute('title') || '').trim()).length
  const withTitle = cells.filter(c => (c.getAttribute('title') || '').trim()).length
  const dashed = cells.filter(c => {
    const cs = getComputedStyle(c)
    return cs.cursor === 'help' || /dashed/.test(cs.borderBottomStyle)
  }).length
  /* 明细展开行：各单元后面还有没有 ¥ */
  const detYen = [...tbl.querySelectorAll('.det-unit')].filter(e => tx(e).indexOf('¥') >= 0).length
  return {
    报单格: cells.length, 带tip弹窗: tipN, 带金额符号: yenN,
    有title: withTitle, 有title且挂tipwrap: wrapWithTitle, tipwrap但没title: wrapNoTitle,
    虚线下划线或help光标: dashed, 明细各单元还有金额符号: detYen,
    样本: cells.slice(0, 3).map(c => ({ t: tx(c), title: (c.getAttribute('title') || '').slice(0, 40),
      cls: c.className }))
  }
})()`
console.log('查看态扫描:', JSON.stringify(await page.eval(scan), null, 1))
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 300))
await br.close()
