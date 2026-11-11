/**
 * v501 进销存七个列表页 —— 布局优化**上线后**真机验收（生产 https://hergent.cn）。
 *
 * 只读：只导航 + 采集 + 点「下一页 / 查询 / 状态页签」这三个只读交互，不做任何写操作。
 *
 * 断言分四类：
 *   A 结构（v501 改了什么）
 *     ① 页头 `.page-hd` 已消失（七入口）
 *     ② 页签行 `.psi-tabbar` 出现，且右侧动作组 `.psi-tabact` 带着「新建 / 刷新」
 *     ③ 顶部标签栏**当前标签**文本 = 侧栏显示名（v501 补的按 kind/type 取标题）
 *   B 布局（老板要的三件事）
 *     ④ 每个筛选项 `.psi-f`：标签与输入框**垂直中心对齐**（同行，不再上下两行）
 *     ⑤ 同一筛选行内元素**两两不重叠**
 *     ⑥ 页面**无横向滚动**（表格内部 .table-wrap 横滚是设计内的，不算）
 *     ⑦ 打印筛选区高度（信息密度对比用）
 *   C 逻辑未变（回归防线）
 *     ⑧ 分页器换件后翻页仍生效（当前页高亮切到第 2 页，总数不变）
 *     ⑨ 点「查询」仍正常重拉
 *     ⑩ 点状态页签后各档计数**不漂移**（v498 铁律）
 *   D 全程零未捕获 JS 错误（走 cdp-lite 的 `page.errors`）
 *
 * ⚠️ cdp-lite 的接口（踩过两次的坑）：`newPage()` **不接参数**、`goto(url, settleMs)`
 *    第二参是**毫秒数**不是 options 对象、没有 `page.on`、改视口要自己发
 *    `Emulation.setDeviceMetricsOverride`。错误统一落在 `page.errors`（须先 `enable()`）。
 *
 * 运行：
 *   V501_TOKEN=$(cat /tmp/v501-token.txt) \
 *   NODE_PATH=/Users/zhangjunfeng/.workbuddy/binaries/node/workspace/node_modules \
 *   /Users/zhangjunfeng/.workbuddy/binaries/node/versions/22.22.2-6/bin/node \
 *     .workbuddy/tools/v501-list-layout-verify.mjs
 */
import { launch } from './lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const TOKEN = process.env.V501_TOKEN || fs.readFileSync('/tmp/v501-token.txt', 'utf8').trim()
const USER_JSON = JSON.stringify({ id: 1, username: 'boss', role: 'boss', roles: ['boss'], name: '老板' })
const OUT = '/tmp/v501-shots/after'
try { fs.mkdirSync(OUT, { recursive: true }) } catch { /* ignore */ }

const PAGES = [
  ['po',   '#/inventory/purchase?kind=order',                 '采购单'],
  ['pr',   '#/inventory/purchase?kind=return',                '采购退货单'],
  ['sp-o', '#/inventory/sale?type=self_pickup&kind=order',    '自提订单'],
  ['sp-r', '#/inventory/sale?type=self_pickup&kind=return',   '自提退单'],
  ['vs-o', '#/inventory/sale?type=vehicle_sale&kind=order',   '车销订单'],
  ['vs-r', '#/inventory/sale?type=vehicle_sale&kind=return',  '车销退单'],
  ['tf',   '#/inventory/transfer',                            '调拨单'],
]
const WIDTHS = [1600, 1366]

let pass = 0, fail = 0
const errs = []
function ok (cond, label, extra) {
  if (cond) { pass++; return true }
  fail++; errs.push('FAIL ' + label + (extra ? '  ::  ' + extra : ''))
  return false
}

const browser = await launch({ headless: true })
const page = await browser.newPage()
await page.enable()

const sleep = ms => new Promise(r => setTimeout(r, ms))
async function setViewport (w, h) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
}
async function go (url) {
  await page.goto(url, 4500)
  await sleep(1200)
}
async function settle () { await sleep(1500) }

/* 🔴 先落在本站 origin 上再写 localStorage（about:blank 上访问 localStorage 会 SecurityError） */
await setViewport(1600, 900)
await go(BASE + '/#/login')
await page.eval(`
  localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)});
  localStorage.setItem('hergent_v2_tenant', '1');
  localStorage.setItem('hergent_v2_csrf', 'probe-csrf');
  localStorage.setItem('hergent_v2_user', ${JSON.stringify(USER_JSON)});
`)

const COLLECT = `(() => {
  const q = (s, r) => [...(r || document).querySelectorAll(s)]
  const rect = el => { const b = el.getBoundingClientRect(); return { t: b.top, l: b.left, w: b.width, h: b.height } }
  const out = {}
  out.pageHd = q('.inv-page .page-hd').length
  out.tabbar = q('.inv-page .psi-tabbar').length
  out.tabactBtns = q('.inv-page .psi-tabact button').map(b => b.textContent.trim())
  out.tabTitle = (document.querySelector('.tabbar .tab-item.on .tab-title') || {}).textContent || ''
  out.psiTabs = q('.inv-page .psi-tabs .main-tab').map(t => t.textContent.trim())
  out.pager = !!document.querySelector('.inv-page .psi-pager')
  out.pgCount = (document.querySelector('.inv-page .psi-pg-cnt') || {}).textContent || ''
  out.curPage = (document.querySelector('.inv-page .psi-pg.on') || {}).textContent || ''
  /* 表格行数 —— 决定分页器该不该出现：空态（0 行）走「无数据」分支，
     卡片里是空态提示而**没有表格、也就没有分页器**（这不是缺陷）。
     🔴 探针必须据此分支，否则会把「探针账号没数据」误判成「分页器坏了」
     （v501 首轮就踩了：demo_boss 无权访问 tenant 1 ⇒ 全线空态 ⇒ 35 条假失败）。 */
  out.rowsN = q('.inv-page table tbody tr').length
  out.fields = q('.inv-page .psi-f').map(f => {
    const lb = f.querySelector('label'), ctl = f.querySelector('input,select')
    if (!lb || !ctl) return null
    const a = lb.getBoundingClientRect(), b = ctl.getBoundingClientRect()
    return {
      lb: lb.textContent.trim(),
      d: Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)),
      lbBefore: a.left < b.left
    }
  }).filter(Boolean)
  out.overlaps = []
  for (const row of q('.inv-page .psi-frow')) {
    const kids = [...row.children].map(k => ({ cls: (k.className || '').toString().slice(0, 40), r: rect(k) }))
    for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
      const A = kids[i].r, B = kids[j].r
      const ox = Math.min(A.l + A.w, B.l + B.w) - Math.max(A.l, B.l)
      const oy = Math.min(A.t + A.h, B.t + B.h) - Math.max(A.t, B.t)
      if (ox > 1 && oy > 1) out.overlaps.push([kids[i].cls, kids[j].cls, Math.round(ox), Math.round(oy)])
    }
  }
  const de = document.documentElement
  out.hScroll = de.scrollWidth - de.clientWidth
  out.strips = q('.inv-page > *').slice(0, 8).map(el => ({
    cls: (el.className || '').toString().slice(0, 34), h: Math.round(el.getBoundingClientRect().height)
  }))
  out.filterH = (() => { const e = document.querySelector('.inv-page .card'); return e ? Math.round(e.getBoundingClientRect().height) : -1 })()
  return out
})()`

async function collect () {
  try { return await page.eval(COLLECT) } catch (e) { return { EVALERR: String(e && e.message || e) } }
}

for (const w of WIDTHS) {
  await setViewport(w, 900)
  for (const [name, hash, title] of PAGES) {
    await go(BASE + '/' + hash)
    const c = await collect()
    const tag = name + '@' + w
    await page.screenshot(OUT + '/v501-' + name + '-' + w + '.png')
    if (c.EVALERR) { ok(false, tag + ' 采集脚本无异常', c.EVALERR); continue }

    /* A 结构 */
    ok(c.pageHd === 0, tag + ' 页头 .page-hd 已删除', 'found=' + c.pageHd)
    ok(c.tabbar === 1, tag + ' 页签行 .psi-tabbar 存在', 'n=' + c.tabbar)
    ok(c.tabactBtns.length >= 1, tag + ' 页签行右侧有动作按钮', JSON.stringify(c.tabactBtns))
    ok(c.tabTitle === title, tag + ' 顶部标签栏标题 = ' + title, 'got=' + JSON.stringify(c.tabTitle))
    if (c.rowsN > 0) {
      ok(c.pager, tag + ' 共享分页器 .psi-pager 存在', 'rows=' + c.rowsN)
      ok(/共 \d+ 条记录/.test(c.pgCount), tag + ' 分页器总数文案未变', c.pgCount)
    } else {
      console.log('   ⚠️ ' + tag + ' 当前账号下 0 行（空态 ⇒ 无分页器），跳过分页器断言')
    }

    /* B 布局 */
    const misaligned = (c.fields || []).filter(f => f.d > 3 || !f.lbBefore)
    ok((c.fields || []).length > 0, tag + ' 至少有一个筛选项', 'n=' + (c.fields || []).length)
    ok(misaligned.length === 0, tag + ' 筛选标签与输入框同行（中心对齐 + 标签在左）', JSON.stringify(misaligned))
    ok((c.overlaps || []).length === 0, tag + ' 筛选行内元素无重叠', JSON.stringify((c.overlaps || []).slice(0, 3)))
    ok(c.hScroll <= 2, tag + ' 页面无横向滚动', 'scrollW-clientW=' + c.hScroll)

    console.log('== ' + tag)
    console.log('   rows: ' + c.rowsN + '  acts: ' + JSON.stringify(c.tabactBtns) + '  filterH: ' + c.filterH)
    console.log('   strips: ' + JSON.stringify(c.strips))

    /* C 逻辑回归（只在 1600 这一轮做，避免把只读请求量翻倍） */
    if (w === 1600) {
      const before = c.pgCount
      const clicked = await page.eval(`(() => {
        const b = [...document.querySelectorAll('.inv-page .psi-pg')].find(x => x.textContent.trim() === '2')
        if (!b || b.disabled) return false
        b.click(); return true
      })()`).catch(() => false)
      if (clicked) {
        await settle()
        const c2 = await collect()
        if (!c2.EVALERR) {
          ok(c2.curPage === '2', tag + ' 翻到第 2 页（分页逻辑未破坏）', 'cur=' + c2.curPage)
          /* 🔴 只比**总数**这个数字，不能比整串文案：文案是「共 N 条记录，第 X–Y 条」，
             翻页后区间必然从 1–20 变 21–40 —— 拿整串比对会把「翻页成功」误判成失败
             （v501 首轮就是这样多出 2 条假失败）。 */
          const num = s => { const m = /共 (\d+) 条记录/.exec(s || ''); return m ? m[1] : '' }
          ok(num(c2.pgCount) === num(before), tag + ' 翻页后总数不变', before + ' → ' + c2.pgCount)
        }
      }
      await page.eval(`(() => { const b = [...document.querySelectorAll('.inv-page .psi-fbtns button')].find(x => x.textContent.trim() === '查询'); if (b) b.click() })()`).catch(() => {})
      await settle()
      const c3 = await collect()
      if (!c3.EVALERR) {
        if (c3.rowsN > 0) ok(c3.pager && /共 \d+ 条记录/.test(c3.pgCount), tag + ' 点查询后仍正常渲染', c3.pgCount)
        else console.log('   ⚠️ ' + tag + ' 点查询后仍 0 行（空态），跳过')
      }

      const tabInfo = await page.eval(`(() => {
        const tabs = [...document.querySelectorAll('.inv-page .psi-tabs .main-tab')]
        if (tabs.length < 2) return null
        const before = tabs.map(t => t.textContent.trim())
        tabs[1].click()
        return before
      })()`).catch(() => null)
      if (tabInfo) {
        await settle()
        const after = await page.eval(`[...document.querySelectorAll('.inv-page .psi-tabs .main-tab')].map(t => t.textContent.trim())`).catch(() => null)
        if (after) ok(JSON.stringify(after) === JSON.stringify(tabInfo), tag + ' 切状态页签后各档计数不漂移',
          JSON.stringify(tabInfo) + ' → ' + JSON.stringify(after))
      }
    }
  }
}

ok(page.errors.length === 0, '全程零未捕获 JS 错误 / console.error', page.errors.slice(0, 6).join(' | '))

await browser.close()
console.log('\n================ v501 真机验收 ================')
console.log('PASS ' + pass + ' / FAIL ' + fail)
if (errs.length) console.log(errs.join('\n'))
console.log('截图 → ' + OUT)
