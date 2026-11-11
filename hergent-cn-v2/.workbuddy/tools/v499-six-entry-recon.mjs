/**
 * v499 侦察探针：进销存 **六个列表入口** 的现状快照（只读，零写入）。
 *
 * 起因（老板原话）：「要把采购单那套状态页签分类补齐到 采购退单列表 / 自提订单列表 /
 *   自提退单列表 / 车销订单列表 / 车销退单列表」。
 * ⇒ 动手前先把「生产现在到底是什么样」钉死，尤其要验**退单列表是不是空的**（空 =
 *     不是缺页签，是接错了表：退货真实落在 `purchase_returns` / `return_orders`）。
 *
 * 只读纪律：只导航 + 读 DOM + 读已发请求，不点任何写操作按钮。
 *
 * 运行：
 *   V499_TOKEN=$(ssh root@47.113.224.140 'python3 /tmp/v324-probe-token.py 2>/dev/null | tail -1') \
 *   node .workbuddy/tools/v499-six-entry-recon.mjs
 */
import { launch } from '../../../.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const TOKEN = process.env.V499_TOKEN || ''
if (!TOKEN) { console.log('🔴 缺 V499_TOKEN'); process.exit(2) }

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const INIT = `
(function(){
  try {
    localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)});
    localStorage.setItem('hergent_v2_tenant', '1');
    localStorage.setItem('hergent_v2_csrf', 'probe-csrf');
    localStorage.setItem('hergent_v2_user', JSON.stringify({id:2,username:'boss',role:'boss',roles:['boss'],name:'张俊峰'}));
  } catch (e) {}
  window.__reqs = [];
  var of = window.fetch;
  window.fetch = function(u, o){
    try {
      var m = (o && o.method) || 'GET';
      var url = (typeof u === 'string') ? u : ((u && u.url) || '');
      window.__reqs.push(String(m).toUpperCase() + ' ' + url);
    } catch (e) {}
    return of.apply(this, arguments);
  };
  var oo = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(m, u){
    try { window.__reqs.push(String(m).toUpperCase() + ' ' + u) } catch (e) {}
    return oo.apply(this, arguments);
  };
})();
`

/* 一次读完「这一页现在长什么样」：
   标题 / 副标题 / 页签档位+计数 / 表格行数 / 空态文案 / 本页发过的列表请求 */
const SNAP = `
(function(){
  var q = function(s){ return document.querySelector(s) };
  var tabs = [];
  var bar = q('.psi-tabs') || q('.ipl-tabs');
  if (bar) {
    bar.querySelectorAll('.main-tab').forEach(function(b){
      var n = b.querySelector('.psi-tabn') || b.querySelector('.ipl-tabn');
      tabs.push({
        text: (b.textContent||'').replace((n && n.textContent)||'', '').trim(),
        count: n ? Number((n.textContent||'').trim()) : null,
        on: b.classList.contains('on')
      });
    });
  }
  /* 表格行数：三页表格类名不同（ipl-tbl / isl-tbl），取任一 */
  var tbl = q('.ipl-tbl') || q('.isl-tbl') || q('.psi-tbl');
  var bodyRows = 0;
  if (tbl) {
    var tb = tbl.querySelector('tbody');
    if (tb) bodyRows = tb.querySelectorAll('tr').length;
  }
  /* 空态：各页文案不同，抓「还没有 / 没有单据」那句 */
  var empty = '';
  var ps = document.querySelectorAll('p');
  for (var i=0;i<ps.length;i++){
    var t = (ps[i].textContent||'').trim();
    if (/还没有|没有单据|当前条件下没有/.test(t)) { empty = t; break }
  }
  return {
    title: (q('h2') && q('h2').textContent || '').trim(),
    sub: (q('.page-sub') && q('.page-sub').textContent || '').trim(),
    tabs: tabs,
    tabsFound: !!bar,
    bodyRows: bodyRows,
    empty: empty
  };
})();
`

const ENTRIES = [
  { key: '采购单',     url: '/inventory/purchase?kind=order' },
  { key: '采购退货单', url: '/inventory/purchase?kind=return' },
  { key: '自提订单',   url: '/inventory/sale?type=self_pickup&kind=order' },
  { key: '自提退单',   url: '/inventory/sale?type=self_pickup&kind=return' },
  { key: '车销订单',   url: '/inventory/sale?type=vehicle_sale&kind=order' },
  { key: '车销退单',   url: '/inventory/sale?type=vehicle_sale&kind=return' },
]

const browser = await launch({ headless: true })
const page = await browser.newPage()
await page.enable()
const initId = await page.addInitScript(INIT)

const rows = []
try {
  for (const e of ENTRIES) {
    const url = BASE + '/#' + e.url + '&__r=' + Date.now()
    await page.eval('window.__reqs = []').catch(() => {})
    await page.goto(url, 6000)
    await sleep(1500)
    const s = await page.eval(SNAP)
    const rs = await page.eval('window.__reqs.slice()')
    const list = rs.filter(u => /\/api\/psi\/(purchase-orders|sale-orders|purchase-return-orders|sale-return-orders)|\/api\/sales\/return-orders/.test(u))
    rows.push({ ...e, ...s, req: list.slice(-1)[0] || '(无列表请求)' })
  }
} finally {
  await page.removeInitScript(initId).catch(() => {})
  await browser.close()
}

console.log('\n' + '═'.repeat(100))
console.log('进销存六个列表入口 · 生产现状快照（只读）')
console.log('═'.repeat(100))
for (const r of rows) {
  console.log('\n▍' + r.key + '   「' + r.title + '」' + (r.sub ? ' — ' + r.sub : ''))
  console.log('  页签：' + (r.tabsFound
    ? r.tabs.map(t => t.text + '(' + t.count + ')' + (t.on ? '←选中' : '')).join(' / ')
    : '⛔ 无页签条'))
  console.log('  表格行数：' + r.bodyRows + (r.empty ? '   空态文案：' + r.empty : ''))
  console.log('  列表请求：' + r.req)
}
console.log('\n' + '═'.repeat(100))
