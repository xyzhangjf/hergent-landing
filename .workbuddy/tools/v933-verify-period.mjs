const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v933 附加验证：红点记忆是**按期次**的 —— 48 期看过 ⇒ 48 不亮；切到没看过的 47 期
 * （该期「新希望」orderable=false）⇒ 红点必须重新亮，否则就是"永久静音"，会把下一期的
 * 真问题一起吞掉。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.eval(`(()=>{localStorage.removeItem('hergent_forecast_notice_seen');return 1})()`)
await page.goto('https://hergent.cn/#/forecast', 9000); await sleep(11000)

const cur = await page.eval(`(()=>{const s=document.querySelector('.sel-period');return s?{v:s.value,t:s.options[s.selectedIndex].textContent.trim()}:{err:'no-sel'}})()`)
console.log('当前期次', JSON.stringify(cur))

const other = await page.eval(`(async()=>{
  const sel = document.querySelector('.sel-period')
  if (!sel) return { err: 'no-sel' }
  const opts = [...sel.options].map(o => ({ v: o.value, t: o.textContent.trim() }))
  const cand = opts.find(o => o.v && o.v !== sel.value && /47/.test(o.v + o.t))
  if (!cand) return { err: 'no-47', opts: opts.slice(0, 8) }
  sel.value = cand.v
  sel.dispatchEvent(new Event('change', { bubbles: true }))
  await new Promise(r => setTimeout(r, 10000))
  const btn = document.querySelector('.notice-btn')
  const dot = btn && btn.querySelector('.n-dot')
  return { 切到: { v: cand.v, t: cand.t },
           换期后红点: !!dot,
           换期后按钮宽: btn ? Math.round(btn.getBoundingClientRect().width) : 0,
           记忆: localStorage.getItem('hergent_forecast_notice_seen'),
           当前选择器值: sel.value }
})()`)
console.log('④ 换到未看过的期次'); console.log(JSON.stringify(other, null, 1))

await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v933-period47.png')

/* 在 47 期点开 ⇒ 只把 47 记进去，48 的记录要留着（能来回切） */
const after47 = await page.eval(`(async()=>{
  document.querySelector('.notice-btn').click()
  await new Promise(r => setTimeout(r, 1500))
  return { 红点还在: !!document.querySelector('.notice-btn').querySelector('.n-dot'),
           记忆: localStorage.getItem('hergent_forecast_notice_seen') }
})()`)
console.log('⑤ 在 47 期点开后'); console.log(JSON.stringify(after47, null, 1))

await br.close()
