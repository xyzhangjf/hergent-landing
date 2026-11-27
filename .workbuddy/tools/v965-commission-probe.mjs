import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const TOKEN = process.env.TOKEN
if (!TOKEN) { console.error('TOKEN missing'); process.exit(2) }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 2, mobile: false })
for (const c of [
  { name: 'erp_token', value: TOKEN, httpOnly: true },
  { name: 'hergent_auth', value: '1', httpOnly: false },
  { name: 'csrf_token', value: 'probe-csrf', httpOnly: false },
  { name: 'hergent_tenant', value: '1', httpOnly: false },
]) {
  await page.raw.send('Network.setCookie', { ...c, domain: '.hergent.cn', path: '/', secure: true })
}
await page.addInitScript(`(function(){
  try {
    window.__errors=[]; window.addEventListener('error',e=>window.__errors.push(String(e.message)));
    localStorage.setItem('hergent_v2_tenant','1');
    localStorage.setItem('hergent_v2_user', JSON.stringify({id:2,username:'boss',role:'boss',roles:['boss'],name:'老板'}));
  } catch(e){}
})()`)

const TXT = `const txt = s => { const e=document.querySelector(s); return e ? e.textContent.replace(/\\s+/g,' ').trim() : '' };`

// ① 提成单
await page.goto('https://hergent.cn/?__r=' + Date.now() + '#/payroll?tab=commission', 12000)
await sleep(8000)
const bill = await page.eval(`(function(){ ${TXT}
  return {
    hash: location.hash,
    title: txt('h1'),
    subs: [...document.querySelectorAll('.comm-sub')].map(e=>e.textContent.trim()),
    activeSub: (document.querySelector('.comm-sub.on')||{}).textContent?.trim(),
    recon: txt('.comm-recon'),
    reconCheck: txt('.cr-check'),
    bizHeader: txt('.comm-tbl thead'),
    bizRows: [...document.querySelectorAll('.comm-tbl tbody tr')].slice(0,10).map(tr=>[...tr.querySelectorAll('td')].slice(0,5).map(td=>td.textContent.replace(/\\s+/g,' ').trim())),
    guideHeader: txt('.comm-guide-tbl thead'),
    guideRows: [...document.querySelectorAll('.comm-guide-tbl tbody tr')].map(tr=>[...tr.querySelectorAll('td')].map(td=>td.textContent.replace(/\\s+/g,' ').trim())),
    errors: window.__errors || []
  }
})()`)
console.log('===== 提成单 =====')
console.log(JSON.stringify(bill, null, 2))
await page.screenshot('/tmp/v965-bill.png')

// ② 货损系数
await page.eval(`(function(){ const subs=[...document.querySelectorAll('.comm-sub')]; const t=subs.find(e=>e.textContent.includes('货损系数')); if(t) t.click(); })()`)
await sleep(2500)
const coef = await page.eval(`(function(){ ${TXT}
  return {
    activeSub: (document.querySelector('.comm-sub.on')||{}).textContent?.trim(),
    header: txt('.comm-coef-tbl thead'),
    rows: [...document.querySelectorAll('.comm-coef-tbl tbody tr')].map(tr=>[...tr.querySelectorAll('td')].map(td=>td.textContent.replace(/\\s+/g,' ').trim())),
    formula: txt('.comm-formula'),
    errors: window.__errors || []
  }
})()`)
console.log('===== 货损系数 =====')
console.log(JSON.stringify(coef, null, 2))
await page.screenshot('/tmp/v965-coef.png')

// ③ 提成规则
await page.eval(`(function(){ const subs=[...document.querySelectorAll('.comm-sub')]; const t=subs.find(e=>e.textContent.includes('提成规则')); if(t) t.click(); })()`)
await sleep(1200)
const rules = await page.eval(`(function(){ ${TXT}
  return {
    activeSub: (document.querySelector('.comm-sub.on')||{}).textContent?.trim(),
    header: txt('.comm-rule-tbl thead'),
    rows: [...document.querySelectorAll('.comm-rule-tbl tbody tr')].map(tr=>[...tr.querySelectorAll('td')].map(td=>td.textContent.replace(/\\s+/g,' ').trim())),
    guideRule: txt('.comm-panel .note-inline'),
    errors: window.__errors || []
  }
})()`)
console.log('===== 提成规则 =====')
console.log(JSON.stringify(rules, null, 2))
await page.screenshot('/tmp/v965-rules.png')

await br.close?.()
process.exit(0)
