import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const DARK = process.argv.includes('--dark')
const THEME = DARK ? 'dark' : 'light'
const HOVER = DARK ? 'rgb(63, 71, 70)' : 'rgb(211, 226, 223)'
const SEL = DARK ? 'rgb(66, 96, 95)' : 'rgb(186, 215, 213)'
const BG2 = DARK ? 'rgb(44, 44, 46)' : 'rgb(245, 245, 247)'

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })

await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${THEME}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk
})()`)

const visit = async (hash) => {
  await page.goto(`https://hergent.cn/?t=v942${DARK?'d':'l'}${Date.now()}#${hash}`, 9000)
  await sleep(9000)
}
const readExpr = `const read=td=>{const c=getComputedStyle(td);const m=c.backgroundImage.match(/rgb\\([^)]+\\)/);return m?m[0]:c.backgroundColor}`

async function hover(x, y) {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' })
  await sleep(600)
}
async function away() {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 8, y: 8, button: 'none' })
  await sleep(350)
}

console.log('=== 主题', THEME, '===')
console.log('BUILD', await page.eval(`[...document.querySelectorAll('script[src]')].map(x=>x.src).filter(x=>/index-/.test(x)).join(',')`))

// ── 1. 商品档案：全站标准表 table.tbl 的悬停整行 ──
await visit('/archive/products')
const p = await page.eval(`(()=>{
  const rows=[...document.querySelectorAll('table.tbl tbody tr')].filter(x=>x.offsetHeight>0)
  const stopped=rows.find(x=>x.classList.contains('stopped'))
  return {n:rows.length, first:rows[1]?.className, stopped:!!stopped,
    cells:rows[1]?[...rows[1].children].length:0}
})()`)
console.log('档案表:', JSON.stringify(p))
if (p.n > 2) {
  const g = await page.eval(`(()=>{
    const t=[...document.querySelectorAll('table.tbl tbody tr')].filter(x=>x.offsetHeight>0)[1]
    const b=t.children[1].getBoundingClientRect()
    return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}
  })()`)
  await hover(g.x, g.y)
  const r = await page.eval(`(()=>{${readExpr}
    const t=[...document.querySelectorAll('table.tbl tbody tr')].filter(x=>x.offsetHeight>0)[1]
    const cs=[...t.children].map(read)
    return {tr:getComputedStyle(t).backgroundColor, uniq:[...new Set(cs)], n:cs.length}
  })()`)
  const tdOk = r.uniq.every(c => c === 'rgba(0, 0, 0, 0)' || c === HOVER)
  console.log('档案悬停:', JSON.stringify(r), '期望 tr=', HOVER, 'td 透明或同色',
    r.tr === HOVER && tdOk ? '✅ 整行同色（td 透明透出 tr）' : '❌')
  await away()
}
if (p.n > 3) {
  // 该账号的档案里未必真有停用行：临时给第 3 行加 .stopped，验证状态色优先级不被 hover 盖
  await page.eval(`(()=>{const t=[...document.querySelectorAll('table.tbl tbody tr')].filter(x=>x.offsetHeight>0)[3]; t.classList.add('stopped'); return 1})()`)
  const g = await page.eval(`(()=>{
    const t=[...document.querySelectorAll('table.tbl tbody tr.stopped')].find(x=>x.offsetHeight>0)
    const b=t.children[1].getBoundingClientRect()
    return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}
  })()`)
  await hover(g.x, g.y)
  const r = await page.eval(`(()=>{${readExpr}
    const t=[...document.querySelectorAll('table.tbl tbody tr.stopped')].find(x=>x.offsetHeight>0)
    return {tr:getComputedStyle(t).backgroundColor, td:[...t.children].map(read).slice(0,4)}
  })()`)
  console.log('停用行悬停:', JSON.stringify(r), '状态色期望', BG2,
    r.td.every(c => c === BG2) ? '✅ 状态色未被盖' : '⚠️ 见上')
  await away()
}

if (p.n > 6) {
  // 测试账号的采购列表没有单据 ⇒ 在真实表格上临时套 psi 三件套，验证三条规则合成色
  await page.eval(`(()=>{
    const t=document.querySelector('table.tbl'); t.classList.add('psi-tbl')
    const tr=[...t.querySelectorAll('tbody tr')].filter(x=>x.offsetHeight>0)[6]
    tr.classList.add('psi-on'); tr.children[2].classList.add('psi-frz'); return 1
  })()`)
  const r = await page.eval(`(()=>{${readExpr}
    const tr=document.querySelector('table.tbl.psi-tbl tbody tr.psi-on')
    const cs=[...tr.children].map(read)
    return {tr:getComputedStyle(tr).backgroundColor, uniq:[...new Set(cs)], n:cs.length, frz:read(tr.children[2])}
  })()`)
  const psiOk = r.uniq.every(c => c === 'rgba(0, 0, 0, 0)' || c === SEL)
  console.log('psi 勾选模拟:', JSON.stringify(r), '期望', SEL,
    r.tr === SEL && psiOk && r.frz === SEL ? '✅ 勾选整行同色（含冻结列）' : '❌')
  await page.eval(`(()=>{const t=document.querySelector('table.tbl');t.classList.remove('psi-tbl');
    const tr=t.querySelector('tr.psi-on');if(tr){tr.classList.remove('psi-on');tr.children[2].classList.remove('psi-frz')}return 1})()`)
}

// ── 2. 采购列表：psi 勾选态 + 冻结列 + 悬停 ──
await visit('/inventory/purchase')
await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^查询$/.test((x.textContent||'').trim())); if(b) b.click(); return !!b})()`)
await sleep(5000)
const q = await page.eval(`(()=>{
  const rows=[...document.querySelectorAll('table.tbl.psi-tbl tbody tr')].filter(x=>x.offsetHeight>0)
  return {url:location.hash, title:document.title,
    tables:[...document.querySelectorAll('table')].map(x=>x.className).slice(0,8),
    body:(document.body.innerText||'').slice(0,160).replace(/\\s+/g,' '),
    n:rows.length, cls:rows[1]?.className, cbs:rows[1]?[...rows[1].querySelectorAll('input[type=checkbox]')].length:0,
    frz:rows[1]?[...rows[1].children].filter(td=>td.className.includes('psi-frz')).length:0}
})()`)
console.log('采购表:', JSON.stringify(q))
if (q.n > 2 && q.cbs) {
  const g = await page.eval(`(()=>{
    const t=[...document.querySelectorAll('table.tbl.psi-tbl tbody tr')].filter(x=>x.offsetHeight>0)[1]
    const cb=t.querySelector('input[type=checkbox]'), b=cb.getBoundingClientRect()
    return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}
  })()`)
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: g.x, y: g.y, button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g.x, y: g.y, button: 'left', clickCount: 1 })
  await sleep(700); await away()
  const r = await page.eval(`(()=>{${readExpr}
    const t=[...document.querySelectorAll('table.tbl.psi-tbl tbody tr.psi-on')].filter(x=>x.offsetHeight>0)[0]
    if(!t) return {none:true}
    const cs=[...t.children].map(read)
    return {cls:t.className, tr:getComputedStyle(t).backgroundColor, uniq:[...new Set(cs)], n:cs.length,
      frz:[...t.querySelectorAll('td.psi-frz')].map(read)}
  })()`)
  console.log('勾选行:', JSON.stringify(r), '期望', SEL,
    !r.none && r.tr === SEL && r.uniq.length === 1 && r.uniq[0] === SEL ? '✅ 勾选整行同色（含冻结列）' : '❌')

  const g2 = await page.eval(`(()=>{
    const t=[...document.querySelectorAll('table.tbl.psi-tbl tbody tr')].filter(x=>x.offsetHeight>0)[2]
    const b=t.children[2].getBoundingClientRect()
    return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}
  })()`)
  await hover(g2.x, g2.y)
  const r2 = await page.eval(`(()=>{${readExpr}
    const t=[...document.querySelectorAll('table.tbl.psi-tbl tbody tr')].filter(x=>x.offsetHeight>0)[2]
    const cs=[...t.children].map(read)
    return {tr:getComputedStyle(t).backgroundColor, uniq:[...new Set(cs)], n:cs.length}
  })()`)
  console.log('采购悬停:', JSON.stringify(r2), '期望', HOVER,
    r2.tr === HOVER && r2.uniq.length === 1 && r2.uniq[0] === HOVER ? '✅ 悬停整行同色' : '❌')
  await away()
}

// ── 3. 历史期次页：当前期次行 active ──
await visit('/forecast')
await page.eval(`(()=>{
  const els=[...document.querySelectorAll('button,a,[role=tab],span')].filter(x=>x.children.length===0 && /历史期次/.test(x.textContent||''))
  if(els[0]) els[0].click(); return els.length
})()`)
await sleep(6000)
const h = await page.eval(`(()=>{
  const trs=[...document.querySelectorAll('.history-tbl tbody tr')].filter(x=>x.offsetHeight>0)
  const a=trs.find(x=>x.classList.contains('active'))
  return {n:trs.length, active:!!a, cls:a?a.className:'', bg:a?getComputedStyle(a).backgroundColor:null}
})()`)
console.log('历史期次:', JSON.stringify(h), '期望', SEL,
  h.active && h.bg === SEL ? '✅ 当前期次行同选中色' : (h.n ? '❌' : '⚠️ 该账号无历史行'))

await br.close()
