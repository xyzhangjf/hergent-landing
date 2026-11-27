const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v930 量测：为「本期须知」按钮找一个不会挤破行的位置
   方法：在真实页面上分别把一枚 80px 宽 / 28px 高的按钮注入三个候选容器，
        看所在行的高度有没有从 1 行变 2 行。只读页面本身，注入只存在于本次会话。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })

async function login() {
  await page.goto(BASE + '/#/login', 7000)
  await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
}

const PROBE = `(function(){
  const H = el => el ? Math.round(el.getBoundingClientRect().height) : null
  const tb = document.querySelector('.toolbar')
  const ctl = document.querySelector('.grid-ctl-row')
  const ctx = document.querySelector('.toolbar .tb-ctx')
  const tail = document.querySelector('.grid-ctl-row .grid-tail')
  const mk = () => { const b=document.createElement('button'); b.textContent='本期须知';
    b.style.cssText='width:80px;height:28px;flex:0 0 auto;font-size:12px;border:1px solid #888;background:transparent;border-radius:6px'; return b }
  const base = { toolbar: H(tb), ctl: H(ctl) }
  const out = { base }
  if (ctx) { const b=mk(); ctx.appendChild(b); out.插工具栏期次组 = H(tb); b.remove() }
  if (ctl) { const b=mk(); ctl.insertBefore(b, ctl.firstChild); out.插工具行行首 = H(ctl); b.remove() }
  if (tail) { const b=mk(); tail.insertBefore(b, tail.firstChild); out.插工具行尾部 = H(ctl); b.remove() }
  if (ctx) { const b=mk(); b.style.width='44px'; b.textContent='须知'; ctx.appendChild(b); out.插窄按钮44 = H(tb); b.remove() }
  if (tail) { const b=mk(); b.style.width='44px'; b.textContent='须知'; tail.insertBefore(b, tail.firstChild); out.插窄按钮44尾部 = H(ctl); b.remove() }
  out.工具行尾部现有宽 = tail ? Math.round(tail.getBoundingClientRect().width) : null
  out.工具行内容右边界 = ctl ? Math.round([...ctl.children].reduce((m,c)=>Math.max(m,c.getBoundingClientRect().right),0) - ctl.getBoundingClientRect().left) : null
  return out
})()`

for (const [w, h] of [[1600, 1000], [1440, 900]]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: false })
  await login()
  await page.goto(BASE + '/#/forecast', 9000)
  await sleep(15000)
  console.log(`\n===== ${w}×${h} =====`)
  console.log(JSON.stringify(await page.eval(PROBE)))
}
await br.close()
