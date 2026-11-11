/**
 * v618 补充验证：查看态「到货周期」面板里的指路文案。
 *
 * 为什么单独验：v617 的入口已撤，用户在这个面板看到「238 个没设周期」后需要知道去哪设。
 * 而「批量操作」按钮只在**编辑态** —— 文案若只说「工具栏批量操作」，用户在查看态会四处找。
 * 判据：tip 文本必须同时含「改单」与「批量操作 → 批量设置到货周期」。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json()).then(d=>{if(!d.token)return "no";localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'

const JS_OPEN = `(() => {
  const b = [...document.querySelectorAll('.grid-ctl-row .btn')].find(x => (x.textContent||'').includes('到货周期'))
  if (!b) return 'no-btn'; b.click(); return 'clicked' })()`

const JS_TIP = `(() => {
  const p = document.querySelector('.cycle-pop'); if (!p) return JSON.stringify({ ok: false })
  const tips = [...p.querySelectorAll('.bp-tip')].map(x => (x.textContent || '').replace(/\\s+/g, ' ').trim())
  const entry = !!p.querySelector('.cyc-set-entry')
  const r = p.getBoundingClientRect()
  return JSON.stringify({ ok: true, tips, entry, h: Math.round(r.height), w: Math.round(r.width) })
})()`

const run = async () => {
  const browser = await launch({})
  const page = await browser.newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('login', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9000)
  console.log('点周期:', await page.eval(JS_OPEN))
  await sleep(800)
  const r = JSON.parse(await page.eval(JS_TIP))
  console.log('面板:', JSON.stringify(r, null, 1))
  const t = (r.tips || []).join(' | ')
  const ok = r.ok && !r.entry && /改单/.test(t) && /批量操作/.test(t) && /批量设置到货周期/.test(t)
  console.log(ok ? 'PASS 指路文案含「改单」+「批量操作 → 批量设置到货周期」，且旧入口已撤'
                 : 'FAIL 指路文案不对')
  await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v618/D1-查看态周期面板指路.png')
  await browser.close()
  if (!ok) process.exit(1)
}
run().catch((e) => { console.error('FATAL', e && e.message); process.exit(1) })
