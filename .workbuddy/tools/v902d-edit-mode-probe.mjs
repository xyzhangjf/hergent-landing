const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v902d：**改单态**（编辑态）复核 —— 加减单格是 input，浮层挂在整格 `.pt-xmtd` 上。
   用户日常操作在改单态，层级必须与查看态一致。只读：只点「改单」切换视图，不填不改。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.BASE || 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.goto(BASE + '/#/login', 7000)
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
  return 1
})()`)
await sleep(9000)

const entered = await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const btn = [...document.querySelectorAll('button')].find(b => (b.textContent||'').trim() === '改单')
  if (!btn) return 'no-btn'
  if (btn.disabled) return 'disabled'
  btn.click()
  await sleep(9000)
  const n = document.querySelectorAll('.pt-xmtd').length
  return n ? 'ok/' + n : 'no-editor/' + n
})()`)
console.log('进入改单态:', entered)

const res = await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  /* 改单态的 mouseenter 绑在 **input** 上（不是 td）—— mouseenter 不冒泡，dispatch 给 td 收不到 */
  const tds = [...document.querySelectorAll('.pt-xmtd input.cell-input')]
  for (let i = 0; i < Math.min(tds.length, 40); i++) {
    tds[i].dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
    await sleep(110)
    const p = document.querySelector('.tip-portal')
    if (!p) continue
    /* 把浮层逐个挪到工具条触发按钮上，看栈序（浮层临时可点才进 elementsFromPoint） */
    p.style.pointerEvents = 'auto'
    const isTip = el => !!(el.classList && el.classList.contains('tip-portal'))
    const tag = el => el.tagName.toLowerCase() + (el.classList && el.classList.length ? '.' + [...el.classList].slice(0,2).join('.') : '')
    const bad = [], all = []
    for (const d of document.querySelectorAll('.tb-pop')) {
      const r = d.getBoundingClientRect()
      const cx = r.x + r.width / 2, cy = r.y + r.height / 2
      p.style.left = Math.round(cx - p.offsetWidth / 2) + 'px'
      p.style.top = Math.round(cy - p.offsetHeight / 2) + 'px'
      const stack = document.elementsFromPoint(cx, cy)
      const iTip = stack.findIndex(isTip)
      const row = { 按钮: (d.innerText||'').replace(/\\s+/g,' ').trim().slice(0,8), z: getComputedStyle(d).zIndex,
                    tipIndex: iTip, 被盖: iTip > 0, 栈顶: stack.slice(0,2).map(tag).join(' | ') }
      all.push(row); if (row.被盖) bad.push(row)
    }
    p.style.pointerEvents = 'none'
    return { 行: i, tipZ: getComputedStyle(p).zIndex, bad, all,
             星号残留: (p.innerText||'').indexOf('**') >= 0,
             加粗段数: p.querySelectorAll('b').length }
  }
  return { err: 'no-tip', tds: tds.length }
})()`)
console.log('改单态:', JSON.stringify(res, null, 1))
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 200))
await br.close()
