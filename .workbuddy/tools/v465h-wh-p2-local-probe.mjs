/**
 * v465h-wh-p2-local-probe.mjs —— 仓配管理 P2（库存作业 6 页落真身）**本地**只读探针
 *
 * 为什么是「本地」而不是打生产：P2 尚未提交、尚未部署（用户要求"保留本地待命"）。
 * 打生产只能证明"还没上线"；于是打**本地构建产物** + **打桩 fetch**，断言的是
 * 「这 6 页在真实构建产物里能被路由到、能挂载、列表/明细两个分支都能渲染、零运行时错误」。
 *
 * 🔴 打桩不是"美化结果"，而是**唯一能在无后端时把页面推到"正常态"的手段**：
 *    不打桩 ⇒ 守卫 `loadPerms()` 失败会 fail-open（放行）、页面进 `.state-error`，
 *    那时"零 console 错误"变成弱断言（错误态本身就把页面吞了）。
 *
 * 🔴 打桩数据**照抄后端真实列契约**（不是凭印象编）：
 *     · `stock_freezes`   = id/freeze_no/warehouse_id/scope/reason/operator_id/status/created_at/released_at
 *                           + `item_count`（`list_stock_freezes` 用相关子查询算出来的，见 erp_db.py:7238）
 *     · `kit_orders`      = id/order_no/type/product_id/warehouse_id/total_quantity/status/note/operator_id/created_at/confirmed_at
 *     · `wastage_orders`  = id/order_no/type/warehouse_id/total_loss/note/operator_id/status/journal_id/created_at
 *     · `/api/wh/stocktake` = P1 自建表，行含 take_no/status/item_count/counted/diff_count/diff_qty/completed_at
 *   哪个字段拼错了，探针会以"表头下的格子里是 `—`/`0`"暴露出来 —— 这正是它比"页面能打开"更有价值的地方。
 *
 * 🔴 **反例自证**（判据有效性的证据，不是装饰）：同模块、**仍是占位**的 `/wh/delivery`
 *    必须落在「开发中」骨架（`.ph-card`）。
 *    ⚠️ 上一轮（`v465e-wh-p1-local-probe.mjs`）拿 `/wh/pnl` 当反例 —— 本轮 `/wh/pnl` **已落真身**，
 *       反例必须换成 P3 的三页之一，否则判据自称"占位页不是真页"就是空话。
 *    若判据把占位页也判成"已落真身"，整个探针就没有判别力。
 *
 * 只读：只 GET 静态资源（本地）+ 打桩响应，零写请求、零生产流量。
 * 用法：node .workbuddy/tools/v465h-wh-p2-local-probe.mjs
 */
import { launch } from './lib/cdp-lite.mjs'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const DIST = process.env.DIST || '/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/dist-v465h'
const SHOT_DIR = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v465h-wh-p2'
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.log(`缺少构建产物：${DIST}/index.html（先跑 vite build --outDir ${DIST}）`)
  process.exit(2)
}
fs.mkdirSync(SHOT_DIR, { recursive: true })

/* ---------------- 极简静态服务器（只服务构建产物） ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.map': 'application/json',
}
const server = http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0])
  const f = path.join(DIST, u === '/' ? 'index.html' : u)
  if (!f.startsWith(DIST)) { res.writeHead(403); return res.end() }
  try {
    const buf = fs.readFileSync(f)
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' })
    res.end(buf)
  } catch {
    res.writeHead(404); res.end('not found')
  }
})
const PORT = await new Promise(r => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const BASE = `http://127.0.0.1:${PORT}/`
console.log(`静态服务器 ${BASE}  →  ${DIST}`)

/* ---------------- boot 期注入：token + 打桩 fetch ----------------
   🔴 必须走 `addInitScript`（在**文档的任何脚本之前**执行）：`store.loadPerms()` 是
      boot 期发的请求，导航完再改 `window.fetch` 就打不进去了（v267 踩过）。 */
const FREEZES = [
  { id: 2, freeze_no: 'FRZ20261011131500', warehouse_id: 2, scope: 'partial', reason: '临期品专项盘点',
    operator_id: 'boss', status: 'active', created_at: '2026-10-11 13:15:00', released_at: '', item_count: 1 },
  { id: 1, freeze_no: 'FRZ20261011120000', warehouse_id: 1, scope: 'full', reason: '月末整仓盘点',
    operator_id: 'boss', status: 'released', created_at: '2026-10-11 12:00:00', released_at: '2026-10-11 12:40:00', item_count: 2 },
]
const KITS = [
  { id: 2, order_no: 'KIT20261011140000', type: 'disassemble', product_id: 1, product_name: '蒙牛纯甄大礼包',
    warehouse_id: 1, total_quantity: 4, status: 'confirmed', note: '拆成单支',
    operator_id: 'boss', created_at: '2026-10-11 14:00:00', confirmed_at: '2026-10-11 14:05:00' },
  { id: 1, order_no: 'KIT20261011133000', type: 'assemble', product_id: 1, product_name: '蒙牛纯甄大礼包',
    warehouse_id: 1, total_quantity: 10, status: 'draft', note: '春节礼盒',
    operator_id: 'boss', created_at: '2026-10-11 13:30:00', confirmed_at: '' },
]
const WASTAGE = [
  { id: 2, order_no: 'WS20261011141000', type: 'damaged', warehouse_id: 1, total_loss: 168.4,
    note: '运输挤压', operator_id: 'boss', status: 'rejected', journal_id: 0, created_at: '2026-10-11 14:10:00' },
  { id: 1, order_no: 'WS20261011135500', type: 'expired', warehouse_id: 1, total_loss: 328.5,
    note: '临期下架', operator_id: 'boss', status: 'approved', journal_id: 91, created_at: '2026-10-11 13:55:00' },
]
const TAKES = [
  { id: 2, take_no: 'ST20261011150000', status: 'in_progress', item_count: 48, counted: 12,
    diff_count: 0, diff_qty: 0, completed_at: '' },
  { id: 1, take_no: 'ST20261011100000', status: 'completed', item_count: 48, counted: 48,
    diff_count: 3, diff_qty: -12, completed_at: '2026-10-11 11:20:00' },
]

const INIT = `
(function(){
  try { localStorage.setItem('hergent_v2_token','probe-local-token'); } catch(e){}
  try { localStorage.setItem('hergent_v2_tenant','1'); } catch(e){}
  /* 🔴 明细分支需要"点开得动" ⇒ 每个 get 端点都得给一份真身（含 items）。
     只给列表不给明细，点「查看」会落 state-error，detail 用例就成了假通过。 */
  var FREEZE_DETAIL = { id:1, freeze_no:'FRZ20261011120000', warehouse_id:1, scope:'full', reason:'月末整仓盘点',
    operator_id:'boss', status:'active', created_at:'2026-10-11 12:00:00', released_at:'',
    items:[ {id:11, freeze_id:1, product_id:1, product_name:'蒙牛特仑苏纯牛奶', quantity:86, snapshot_at:'2026-10-11 12:00:00'},
            {id:12, freeze_id:1, product_id:2, product_name:'蒙牛纯甄酸牛奶', quantity:40, snapshot_at:'2026-10-11 12:00:00'} ] };
  var KIT_DETAIL = { id:1, order_no:'KIT20261011133000', type:'assemble', product_id:1, product_name:'蒙牛纯甄大礼包',
    warehouse_id:1, total_quantity:10, status:'draft', note:'春节礼盒', operator_id:'boss',
    created_at:'2026-10-11 13:30:00', confirmed_at:'',
    items:[ {id:21, order_id:1, product_id:1, product_name:'蒙牛特仑苏纯牛奶', product_spec:'250ml×12', quantity:10, unit_price:52.5, is_input:1},
            {id:22, order_id:1, product_id:2, product_name:'蒙牛纯甄酸牛奶', product_spec:'200g×12', quantity:8, unit_price:44.0, is_input:1} ] };
  var WASTAGE_DETAIL = { order:{ id:1, order_no:'WS20261011135500', type:'expired', warehouse_id:1, total_loss:328.5,
      note:'临期下架', operator_id:'boss', status:'approved', journal_id:91, created_at:'2026-10-11 13:55:00' },
    items:[ {id:31, wastage_id:1, product_id:1, product_name:'蒙牛特仑苏纯牛奶', quantity:3, cost_price:52.5, loss_amount:157.5, batch_no:'B20260901', reason_code:'', note:''},
            {id:32, wastage_id:1, product_id:2, product_name:'蒙牛纯甄酸牛奶', quantity:4, cost_price:42.75, loss_amount:171.0, batch_no:'B20260903', reason_code:'', note:''} ] };
  var TAKE_DETAIL = { id:1, take_no:'ST20261011100000', status:'completed', item_count:48, counted:48,
    diff_count:3, diff_qty:-12, completed_at:'2026-10-11 11:20:00',
    items:[ {id:41, take_id:1, product_id:1, product_name:'蒙牛特仑苏纯牛奶', warehouse_id:1, system_qty:86, actual_qty:80},
            {id:42, take_id:1, product_id:2, product_name:'蒙牛纯甄酸牛奶', warehouse_id:1, system_qty:40, actual_qty:40} ] };
  var ROUTES = [
    ['/api/auth/permissions', {
      permissions: ['*','stock','data','crm','inventory','funds','hr','payroll','loss','ai'],
      user: { role:'boss', roles:['boss'], display_name:'本地探针' },
      plan:'pro', capabilities:{}, perms_rev:'probe',
      custom_roles: [], permissions_detail: { '*': ['*'] }
    }],
    ['/api/auth/perms-rev', { perms_rev:'probe' }],
    /* 给两条仓库 + 两个商品：不是为了"好看"，而是为了让**下拉有选项** ——
       select 无选项时是空框，量不出宽度对不对；ProductCombo 无商品时点开是空面板。 */
    ['/api/warehouses', { data: [ { id:1, name:'总仓' }, { id:2, name:'低温二仓' } ] }],
    ['/api/products', { items: [
      { id:1, name:'蒙牛特仑苏纯牛奶', spec:'250ml×12', unit:'箱', barcode:'6901000001' },
      { id:2, name:'蒙牛纯甄酸牛奶',   spec:'200g×12',  unit:'箱', barcode:'6901000002' }
    ], total: 2 }],
    ['/api/stock-freezes/list', { success:true, data: ${JSON.stringify(FREEZES)} }],
    ['/api/assembly/list', { success:true, data: ${JSON.stringify(KITS)} }],
    ['/api/wastage/list', { orders: ${JSON.stringify(WASTAGE)}, total: ${WASTAGE.length} }],
    ['/api/wh/stocktake', { items: ${JSON.stringify(TAKES)}, total: ${TAKES.length} }],
    ['/api/expiry/forecast', { data: [] }],
    ['/api/vehicles', { data: [] }],
    ['/api/inventory/low-stock', { data: [] }]
  ];
  /* 🔴 详情端点**按路径里的 id 返回同 id 的明细**（不是写死 id=1）：列表第一行可能是 id=2
     （后端 ORDER BY id DESC），写死 1 会让"点第一行"拿回另一张单 ⇒ 明细用例假失败/假通过。
     逐个 id 铺桩也不对：铺了几个就只能点那几个，掩盖"某行点不开"的真缺陷。 */
  var DETAIL_PREFIX = [
    ['/api/stock-freezes/', FREEZE_DETAIL],
    ['/api/assembly/',      KIT_DETAIL],
    ['/api/wastage/',       WASTAGE_DETAIL],
    ['/api/wh/stocktake/',  TAKE_DETAIL]
  ];
  function allDigits(s){ if(!s) return false; for(var k=0;k<s.length;k++){ var c=s.charCodeAt(k); if(c<48||c>57) return false; } return true; }
  window.__probe = { calls: [], unmatched: [], detail: [] };
  window.fetch = function(input, init){
    var url = (typeof input === 'string') ? input : (input && input.url) || '';
    var p = url.replace(/^https?:\\/\\/[^/]+/, '').split('?')[0];
    window.__probe.calls.push(p);
    var body = null;
    for (var i=0;i<ROUTES.length;i++){ if (p === ROUTES[i][0]) { body = ROUTES[i][1]; break; } }
    if (body === null) {
      for (var j=0;j<DETAIL_PREFIX.length;j++){
        var pre = DETAIL_PREFIX[j][0];
        if (p.indexOf(pre) === 0 && allDigits(p.slice(pre.length))) {
          var o = JSON.parse(JSON.stringify(DETAIL_PREFIX[j][1]));
          var nid = Number(p.slice(pre.length));
          if (o.order) o.order.id = nid; else o.id = nid;
          window.__probe.detail.push([p, nid]);
          body = o; break;
        }
      }
    }
    if (body === null) { window.__probe.unmatched.push(p); body = { ok:true, success:true, data: [], items: [], total: 0 }; }
    return Promise.resolve(new Response(JSON.stringify(body),
      { status: 200, headers: { 'content-type': 'application/json' } }));
  };
})();
`

/* ---------------- 6 个真页（列表分支） ----------------
   🔴 `cells` 是**字段名对齐的硬自证**：模板读 `r.freeze_no`/`r.order_no`/`r.total_loss`…
      一旦字段名写错，格子里会退化成兜底文案（`#1`）或 `—`，而不是真单号/真金额。
      「页面能打开」抓不到这种漂移，「第一格必须是 FRZ/KIT/WS/ST 开头的真单号」能。 */
const CASES = [
  { name: '盘点差异单',        hash: '#/wh/stocktake-diff', title: '盘点差异单',        land: '.std-acts', tbl: '.std-tbl',
    cells: [{ i: 1, label: '单号取真字段 take_no', check: v => v.startsWith('ST') },
            { i: 5, label: '差异数取真字段 diff_count', check: v => Number(v) > 0 }] },
  { name: '静态盘点单-整仓',   hash: '#/wh/stocktake-full', title: '静态盘点单（整仓）', land: '.sfz-acts', tbl: '.sfz-tbl',
    cells: [{ i: 1, label: '单号取真字段 freeze_no', check: v => v.startsWith('FRZ') },
            { i: 4, label: '快照商品数取真字段 item_count', check: v => v === '2' }] },
  { name: '静态盘点单-部分',   hash: '#/wh/stocktake-part', title: '静态盘点单（部分）', land: '.sfz-acts', tbl: '.sfz-tbl',
    cells: [{ i: 1, label: '单号取真字段 freeze_no', check: v => v.startsWith('FRZ') },
            { i: 5, label: '原因取真字段 reason', check: v => v === '临期品专项盘点' }] },
  { name: '损益单',            hash: '#/wh/pnl',            title: '损益单',            land: '.wl-acts',  tbl: '.wl-tbl',
    cells: [{ i: 1, label: '单号取真字段 order_no', check: v => v.startsWith('WS') },
            { i: 5, label: '金额取真字段 total_loss', check: v => v === '¥168.40' },
            { i: 2, label: '类型取真字段 type', check: v => v === '破损报损' }] },
  { name: '组合单',            hash: '#/wh/combo',          title: '组合单',            land: '.kt-acts',  tbl: '.kt-tbl',
    cells: [{ i: 1, label: '单号取真字段 order_no', check: v => v.startsWith('KIT') },
            { i: 2, label: '商品名取 JOIN 别名 product_name', check: v => v.indexOf('礼包') >= 0 },
            { i: 4, label: '数量取真字段 total_quantity', check: v => v === '10' }] },
  { name: '拆分单',            hash: '#/wh/split',          title: '拆分单',            land: '.kt-acts',  tbl: '.kt-tbl',
    cells: [{ i: 1, label: '单号取真字段 order_no', check: v => v.startsWith('KIT') },
            { i: 4, label: '数量取真字段 total_quantity', check: v => v === '4' }] },
  /* 反例自证：同模块、**仍是占位页**（P3）⇒ 必须落在「开发中」骨架，而不是真页。
     ⚠️ 本轮不能再用 `/wh/pnl` —— 它已落真身。 */
  { name: '配送单（仍是占位）', hash: '#/wh/delivery',      title: '配送单',            land: '.ph-card',  tbl: null, real: false },
]

let pass = 0, fail = 0
const browser = await launch({ headless: true })

/* ================= 一、列表分支：6 真页 + 1 反例 ================= */
for (const c of CASES) {
  const page = await browser.newPage()
  await page.enable()
  await page.addInitScript(INIT)
  try {
    await page.goto(BASE + c.hash, 3000)
    const raw = await page.eval(`(function(){
      var h2 = document.querySelector('.page-hd h2');
      return JSON.stringify({
        href: location.href,
        h2: h2 ? h2.textContent.trim() : '',
        hasPage: !!document.querySelector('.page'),
        hasLandmark: !!document.querySelector(${JSON.stringify(c.land)}),
        hasPhCard: !!document.querySelector('.ph-card'),
        hasErrState: !!document.querySelector('.state-error'),
        errText: ((document.querySelector('.state-error')||{}).innerText||'').slice(0,140),
        kpi: document.querySelectorAll('.kpi-strip .kpi').length,
        tblRows: document.querySelectorAll('table.tbl tbody tr').length,
        emptyState: !!document.querySelector('.state-empty'),
        cells: (function(){
          var tr = document.querySelector('table.tbl tbody tr');
          if (!tr) return [];
          return Array.prototype.slice.call(tr.querySelectorAll('td'))
            .map(function(td){ return td.textContent.replace(/\\s+/g,' ').trim(); });
        })(),
        probeCalls: (window.__probe && window.__probe.calls.length) || 0,
        unmatched: (window.__probe && window.__probe.unmatched) || []
      });
    })()`)
    const d = JSON.parse(raw)
    const errs = page.errors || []
    const checks = [
      ['标题逐字命中', d.h2 === c.title],
      ['页根渲染', d.hasPage],
      [`关键地标在(${c.land})`, d.hasLandmark],
      ['零 console 错误', errs.length === 0],
    ]
    if (c.real === false) {
      checks.push(['确为占位骨架（反例自证）', d.hasPhCard === true])
      /* 🔴 判别力自证 —— "占位页是占位页"本身不构成证据，必须证明**真页判据套上去会失败**：
         否则「不是占位骨架 / KPI≥3 / 有数据行」这三条可能对任何页面都恒真。
         这里把真页的三条核心判据原样套到占位页上，要求**全部失败**。 */
      const realCriteria = [
        ['不是占位骨架', d.hasPhCard === false],
        [`KPI 条渲染（KPI≥3，实测 ${d.kpi}）`, d.kpi >= 3],
        [`列表有数据行（>0，实测 ${d.tblRows}）`, d.tblRows > 0],
      ]
      const failed = realCriteria.filter(x => !x[1]).map(x => x[0])
      checks.push([`判别力：真页判据套在占位页上须全数失败（失败 ${failed.length}/${realCriteria.length}）`,
        failed.length === realCriteria.length])
    } else {
      checks.push(['不是占位骨架', d.hasPhCard === false])
      checks.push(['未落入错误态（打桩后应走正常分支）', d.hasErrState === false])
      checks.push([`KPI 条渲染（容 3~4 格，实测 ${d.kpi}）`, d.kpi >= 3])
      checks.push([`列表已渲染出数据行（实测 ${d.tblRows}，桩数据非空）`, d.tblRows > 0])
      checks.push(['boot 期确已发出接口请求（桩被打到）', d.probeCalls > 0])
      /* 字段名对齐的硬自证：格子里必须是真字段值，不是兜底文案 */
      ;(c.cells || []).forEach(cc => {
        const v = d.cells[cc.i] === undefined ? '' : d.cells[cc.i]
        checks.push([`第 ${cc.i} 格 · ${cc.label}（实测 "${v}"）`, cc.check(v)])
      })
    }
    const bad = checks.filter(x => !x[1]).map(x => x[0])
    const ok = bad.length === 0
    ok ? pass++ : fail++
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}   ${d.href.replace(BASE, '')}`)
    console.log(`      h2="${d.h2}" KPI=${d.kpi} 表格行=${d.tblRows} 空态=${d.emptyState} `
      + `占位卡=${d.hasPhCard} 错误态=${d.hasErrState} 桩请求=${d.probeCalls}`)
    if (d.cells && d.cells.length) console.log(`      首行格子：${d.cells.join(' | ')}`)
    if (d.hasErrState && d.errText) console.log(`      错误态文案：${d.errText}`)
    if (d.unmatched && d.unmatched.length) console.log(`      ⚠ 未铺桩的请求：${d.unmatched.join(', ')}`)
    if (bad.length) console.log(`      ✗ ${bad.join(' / ')}`)
    if (errs.length) console.log(`      console: ${errs.slice(0, 3).join(' | ')}`)
    await page.screenshot(path.join(SHOT_DIR, `${c.name}.png`)).catch(() => {})
  } catch (e) {
    fail++
    console.log(`FAIL  ${c.name}  异常: ${e.message}`)
  }
}

/* ================= 二、明细分支：点「查看」进 detail
   🔴 为什么必须单独一例：列表页根本不渲染明细表，`*Get` 端点 + detail 模板
      在列表用例里**一次也没被执行过**。不点开 = 那半页没被验证。
   四条明细表类名：`.std-tbl` / `.sfz-tbl` / `.wl-tbl` / `.kt-tbl`。 */
const DETAIL_CASES = [
  { name: '盘点差异单-明细', hash: '#/wh/stocktake-diff', op: '.std-op', tbl: '.std-tbl' },
  { name: '静态盘点单-明细', hash: '#/wh/stocktake-full', op: '.sfz-op', tbl: '.sfz-tbl' },
  { name: '损益单-明细',     hash: '#/wh/pnl',            op: '.wl-op',  tbl: '.wl-tbl'  },
  { name: '组合单-明细',     hash: '#/wh/combo',          op: '.kt-op',  tbl: '.kt-tbl'  },
]
for (const c of DETAIL_CASES) {
  const page = await browser.newPage()
  await page.enable()
  await page.addInitScript(INIT)
  try {
    await page.goto(BASE + c.hash, 3000)
    const clicked = await page.eval(`(function(){
      var b = document.querySelector(${JSON.stringify(c.op)});
      if (!b) return 'no-button';
      if (b.disabled) return 'disabled';
      b.click();
      return 'clicked';
    })()`)
    /* 「查看」触发的是异步 loadDetail ⇒ 轮询等明细表出现 */
    let shown = false
    for (let i = 0; i < 24; i++) {
      if (await page.eval(`!!document.querySelector(${JSON.stringify(c.tbl)})`)) { shown = true; break }
      await new Promise(r => setTimeout(r, 150))
    }
    const raw = await page.eval(`(function(){
      var t = document.querySelector(${JSON.stringify(c.tbl)});
      return JSON.stringify({
        tblRows: t ? t.querySelectorAll('tbody tr').length : -1,
        hasBack: !!Array.prototype.slice.call(document.querySelectorAll('button'))
                    .filter(function(x){ return x.textContent.indexOf('返回') >= 0 }).length,
        hasErrState: !!document.querySelector('.state-error'),
        errText: ((document.querySelector('.state-error')||{}).innerText||'').slice(0,140),
        dashCells: (function(){
          if(!t) return -1;
          var n=0; t.querySelectorAll('tbody td').forEach(function(td){ if(td.textContent.trim()==='—') n++; });
          return n;
        })(),
        detailCalls: (window.__probe && window.__probe.detail) || [],
        unmatched: (window.__probe && window.__probe.unmatched) || []
      });
    })()`)
    const d = JSON.parse(raw)
    const errs = page.errors || []
    const checks = [
      ['列表行找到「查看」并可点', clicked === 'clicked'],
      ['明细分支已挂载（明细表出现）', shown],
      [`明细渲染出数据行（实测 ${d.tblRows}）`, d.tblRows > 0],
      ['有「返回」可回列表', d.hasBack === true],
      ['明细未落入错误态', d.hasErrState === false],
      ['零 console 错误', errs.length === 0],
    ]
    const bad = checks.filter(x => !x[1]).map(x => x[0])
    const ok = bad.length === 0
    ok ? pass++ : fail++
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}   明细行=${d.tblRows} 破折号格=${d.dashCells} 错误态=${d.hasErrState} 详情请求=${JSON.stringify(d.detailCalls)}`)
    if (d.hasErrState && d.errText) console.log(`      错误态文案：${d.errText}`)
    if (d.unmatched && d.unmatched.length) console.log(`      ⚠ 未铺桩的请求：${d.unmatched.join(', ')}`)
    if (bad.length) console.log(`      ✗ ${bad.join(' / ')}`)
    if (errs.length) console.log(`      console: ${errs.slice(0, 3).join(' | ')}`)
    await page.screenshot(path.join(SHOT_DIR, `${c.name}.png`)).catch(() => {})
  } catch (e) {
    fail++
    console.log(`FAIL  ${c.name}  异常: ${e.message}`)
  }
}

await browser.close()
server.close()
console.log(`\n===== 汇总：PASS ${pass} / FAIL ${fail} =====`)
console.log(`截图：${SHOT_DIR}`)
process.exit(fail ? 1 : 0)
