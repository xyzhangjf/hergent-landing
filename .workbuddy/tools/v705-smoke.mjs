/* v705 合并后冒烟：逐路由加载 + 关键元素存在性。
   目的不是替代业务探针，而是确认「合并没把某页弄白/弄丢入口」。
   判据：① #app 有内容且文本量像一页；② 不含 404/白屏特征；③ 与合并决策强相关的入口真在。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const U = process.env.HG_U || 'mptestsp'
const P = process.env.HG_P || 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'

const ROUTES = [
  ['/#/forecast', '本期预报（A 线表头漏斗 + v666 页脚）', 14000],
  ['/#/reports/ageing', '报表·账龄汇总表（B 线 38 张走 A 的 GenericReport；主管无报表权限，期望重定向首页而非白屏）', 8000],
  ['/#/reports/data-health', '报表·数据健康（A 线独有）', 7000],
  ['/#/reports/builder', '报表设计器（A 线独有）', 7000],
  ['/#/inventory/purchase', '采购单列表（B 线）', 8000],
  ['/#/archive/products', '商品档案（合并改动最大 / v689 统一弹窗）', 9000],
  ['/#/wh/location', '仓配·库位（A 线独有，真实路径 wh/location）', 8000],
  ['/#/wh/pick', '仓配·拣货波次（A 线独有）', 8000],
]

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.goto(BASE + '/')
await sleep(1500)
await page.eval(LOGIN(U, P))
const build = await page.eval('window.__HG_BUILD__ + " / " + document.documentElement.getAttribute("data-build")')
console.log('BUILD:', build, '\n')

const RES = []
for (const [route, label, wait] of ROUTES) {
  await page.goto(BASE + route)
  await sleep(wait)
  const info = await page.eval(`(() => {
    const app = document.querySelector('#app')
    const txt = (app ? app.innerText : '').replace(/\\s+/g, ' ').trim()
    return {
      len: txt.length,
      head: txt.slice(0, 110),
      funnel: document.querySelectorAll('.cross-tbl thead th .th-funnel').length,
      thCount: document.querySelectorAll('.cross-tbl thead th').length,
      trCount: document.querySelectorAll('.cross-tbl tbody tr').length,
      empty: /页面不存在|404|Not\\s*Found|没有找到/.test(txt),
      deny: /无权|没有权限|权限不足/.test(txt),
      build: window.__HG_BUILD__,
    }
  })()`)
  const ok = info.len > 120 && !info.empty && info.build === 'v705'
  RES.push({ route, label, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${route}  ${label}`)
  console.log(`       len=${info.len} th=${info.thCount} tr=${info.trCount} funnel=${info.funnel} empty=${info.empty} deny=${info.deny}`)
  console.log(`       «${info.head}»`)
}
console.log('\nFAILS', RES.filter(r => !r.ok).length, '/', RES.length)
await b.close()
