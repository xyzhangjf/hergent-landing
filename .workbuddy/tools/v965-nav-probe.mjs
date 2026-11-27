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

// 像用户一样：先进首页，再点侧栏「薪酬」组
await page.goto('https://hergent.cn/?__r=' + Date.now(), 12000)
await sleep(8000)

const step1 = await page.eval(`(function(){
  const txt = s => { const e=document.querySelector(s); return e ? e.textContent.replace(/\\s+/g,' ').trim() : '' };
  // 找侧栏里所有含「工资/提成」的导航项
  const hits = [...document.querySelectorAll('aside a, nav a, .sb a, [class*=sidebar] a')]
    .map(a => ({ text: a.textContent.replace(/\\s+/g,' ').trim(), href: a.getAttribute('href') || '' }))
    .filter(x => /工资|提成|薪酬/.test(x.text));
  // 找「薪酬」分组标题位置
  const groups = [...document.querySelectorAll('aside *, nav *, [class*=sidebar] *')]
    .filter(e => e.children.length === 0 && e.textContent.trim() === '薪酬')
    .map(e => ({ tag: e.tagName, cls: e.className }));
  return { hash: location.hash, hits, groups, splash: txt('.sb-beian') };
})()`)
console.log('===== 首页侧栏 =====')
console.log(JSON.stringify(step1, null, 2))
await page.screenshot('/tmp/v965-check-home.png')

// 点「提成」
const clicked = await page.eval(`(function(){
  const cands = [...document.querySelectorAll('a')].filter(a => a.textContent.replace(/\\s+/g,' ').trim() === '提成');
  if (!cands.length) return { found: false };
  cands[0].click();
  return { found: true, count: cands.length, href: cands[0].getAttribute('href') };
})()`)
console.log('点击「提成」:', JSON.stringify(clicked))
await sleep(6000)

const step2 = await page.eval(`(function(){
  const txt = s => { const e=document.querySelector(s); return e ? e.textContent.replace(/\\s+/g,' ').trim() : '' };
  return {
    hash: location.hash,
    title: txt('h1'),
    subs: [...document.querySelectorAll('.comm-sub')].map(e=>e.textContent.replace(/\\s+/g,' ').trim()),
    recon: txt('.comm-recon'),
    reconCheck: txt('.cr-check'),
    bizRows: [...document.querySelectorAll('.comm-tbl tbody tr')].length,
    guideRows: [...document.querySelectorAll('.comm-guide-tbl tbody tr')].length,
    firstBiz: [...document.querySelectorAll('.comm-tbl tbody tr')].slice(0,2).map(tr=>[...tr.querySelectorAll('td')].map(td=>td.textContent.replace(/\\s+/g,' ').trim())),
    resources: performance.getEntriesByType('resource').map(r=>r.name).filter(n=>/PayrollModule/.test(n)),
    errors: window.__errors || []
  }
})()`)
console.log('===== 点击提成后 =====')
console.log(JSON.stringify(step2, null, 2))
await page.screenshot('/tmp/v965-check-commission.png')

await br.close?.()
process.exit(0)
