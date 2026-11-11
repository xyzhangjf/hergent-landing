/**
 * v452 采购单详情页 O10/O13 只读真机验收探针
 *
 *   验收目标：
 *     O10 —— 详情页行内编辑：老板(canWrite)能看到「铅笔」入口，点开后露出
 *             「备注」+「预计到货」两个输入框与「保存/取消」按钮（只读探针不点保存）。
 *     O13 —— 敏感字段「供应商类别」按能力隐藏：老板(accounts 读权限)可见；
 *            桩掉 accounts 模块后该字段消失，但页面其余（铅笔等）不受影响（字段级门禁，非整页崩）。
 *
 *   协议（hergent-e2e-readonly-probe）：
 *     · 零写入：唯一的写动作是探针自己不发（不点保存）。权限桩只改写「响应」，不改库。
 *     · 令牌：复用 v324 现有老板会话（零残留），通过 addInitScript 注入 localStorage。
 *     · 判别力：O13 用「桩改身份」(iron law 7) —— 同一老板令牌 + 同一构建，只差 permissions_detail 里的
 *       accounts 一个键，字段必须翻转；并断言桩真的被调用过(>=1)排除「页面没渲染」假绿。
 *     · 反例对照：基线(可见) 与 反例(消失) 同时成立才算有判别力。
 *
 *   运行：PROBE_TOKEN=$(ssh root@47.113.224.140 'python3 /tmp/v324-probe-token.py') \
 *          && PROBE_TOKEN="$PROBE_TOKEN" node v452-purchase-detail-o10-o13-e2e.mjs
 */
import { launch } from './lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const TOKEN = (process.env.PROBE_TOKEN || '').trim()
const TENANT = '1'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const recs = []
let pass = 0, fail = 0
function rec (name, ok, want, got) {
  if (ok) pass++; else fail++
  recs.push((ok ? '✅' : '❌') + ' ' + name + '  →  期望=' + want + '  实测=' + got)
}

if (!TOKEN) {
  console.log('🔴 未拿到探针令牌（PROBE_TOKEN 为空）。请先用 v324-probe-token.py 取得老板会话令牌。')
  process.exit(2)
}

/* addInitScript：在每个新文档的页面脚本之前执行。
   ① 注入 localStorage 令牌（零写入，复用现有会话）；② 装 window.fetch 桩：
      - 记录所有非 GET 的 /api/ 业务写请求到 localStorage.__probe_writes（跨文档累积，证明零写入）；
      - 当 URL 命中 /api/auth/permissions 且 location.search 含 __dropAccounts=1 时，
        从 permissions_detail 里删掉 accounts 键（模拟「非 accounts 角色」），其余原样放行。 */
const initScript = `
(function () {
  try { localStorage.setItem('hergent_v2_token', '${TOKEN}'); } catch (e) {}
  try { localStorage.setItem('hergent_v2_tenant', '${TENANT}'); } catch (e) {}
  window.__TOKEN = '${TOKEN}';
  var _orig = window.fetch;
  window.__permStubCalls = 0;
  window.fetch = function (u, o) {
    var url = typeof u === 'string' ? u : ((u && u.url) || '');
    var m = ((o && o.method) || (u && u.method) || 'GET').toUpperCase();
    try {
      if (url.indexOf('/api/') >= 0 && m !== 'GET') {
        var _w = []; try { _w = JSON.parse(localStorage.getItem('__probe_writes') || '[]'); } catch (e) {}
        _w.push(m + ' ' + url);
        try { localStorage.setItem('__probe_writes', JSON.stringify(_w)); } catch (e) {}
      }
    } catch (e) {}
    if (url.indexOf('/api/auth/permissions') >= 0 && location.search.indexOf('__dropAccounts=1') >= 0) {
      window.__permStubCalls++;
      return _orig.apply(this, arguments).then(function (resp) {
        return resp.clone().json().then(function (body) {
          try {
            if (body && body.permissions_detail && typeof body.permissions_detail === 'object'
                && !Array.isArray(body.permissions_detail)) {
              var pd = Object.assign({}, body.permissions_detail);
              delete pd['accounts'];
              body.permissions_detail = pd;
            }
          } catch (e) {}
          return new Response(JSON.stringify(body), {
            status: resp.status, headers: { 'Content-Type': 'application/json' },
          });
        });
      });
    }
    return _orig.apply(this, arguments);
  };
})();
`

async function waitForSel (page, sel, ms) {
  const end = Date.now() + (ms || 9000)
  while (Date.now() < end) {
    const n = await page.eval(`document.querySelectorAll(${JSON.stringify(sel)}).length`)
    if (n > 0) return true
    await sleep(400)
  }
  return false
}

async function main () {
  const browser = await launch({ headless: true })
  const page = await browser.newPage()
  await page.enable()
  await page.addInitScript(initScript)

  // ---- Phase A：登录态自检 + 取真实采购单 id（只读 GET）----
  const hrefA = await page.goto(BASE + '/?__r=' + Date.now() + '#/workbench', 8000)
  await sleep(2500)
  const loginState = await page.eval(
    `(function(){ return { href: location.href, onLogin: location.href.indexOf('/login') >= 0 }; })()`)
  rec('P1 登录态自检（未跳登录页）', !loginState.onLogin, 'onLogin=false', 'onLogin=' + loginState.onLogin
      + ' href=' + (loginState.href || '').slice(0, 60))

  const listRes = await page.eval(
    `(async function(){
      try {
        var r = await fetch('/api/psi/purchase-orders?limit=50', {
          headers: { 'Authorization': 'Bearer ' + window.__TOKEN, 'X-Tenant-Id': '${TENANT}', 'X-Client': 'web' } });
        if (!r.ok) return { err: r.status };
        var d = await r.json();
        var rows = (d && d.orders) || (d && d.data && d.data.rows) || (d && d.rows) || [];
        var first = rows[0];
        return { id: first ? first.id : null, count: rows.length, keys: Object.keys(d || {}) };
      } catch (e) { return { err: String(e) }; }
    })()`)
  rec('P2 取到真实采购单 id（只读 GET）', !!(listRes && listRes.id), '非空正整数', JSON.stringify(listRes))
  const oid = listRes && listRes.id
  if (!oid) { console.log(recs.join('\n')); await browser.close(); console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项'); process.exit(2); }

  // ---- Phase B：O13 基线(老板可见) + O10 入口与编辑表单 ----
  const hrefB = await page.goto(BASE + '/?__r=' + Date.now() + '#/inventory/purchase/' + oid, 8500)
  await waitForSel(page, '.ipd-barhd', 9000)
  await sleep(500)
  const routeB = await page.eval('location.href')
  rec('P3 已到达详情路由（hash 含 inventory/purchase）',
      (routeB || '').indexOf('inventory/purchase') >= 0, '含 inventory/purchase', (routeB || '').slice(-40))

  const expandB = await page.eval(
    `(function(){ var tg = document.querySelector('.ipd-moreinfo-tg'); if (tg) tg.click(); return { hasTg: !!tg }; })()`)
  await sleep(800)
  const visRes = await page.eval(
    `(function(){
      var bfs = Array.prototype.slice.call(document.querySelectorAll('.ipd-bf'));
      var hasCat = bfs.some(function(d){ return (d.textContent||'').indexOf('供应商类别') >= 0; });
      var pencils = document.querySelectorAll('.ipd-pencil').length;
      return { hasCat: hasCat, pencils: pencils };
    })()`)
  rec('P4 ★O13 基线：老板可见「供应商类别」', visRes.hasCat === true, 'hasCat=true',
      'hasCat=' + visRes.hasCat + '（更多信息按钮=' + expandB.hasTg + '）')
  rec('P5 O10 入口：铅笔按钮存在（canWrite）', visRes.pencils >= 1, '>=1', 'pencils=' + visRes.pencils)

  const editRes = await page.eval(
    `(function(){ var p = document.querySelector('.ipd-pencil'); if (p) p.click(); return { clicked: !!p }; })()`)
  await sleep(700)
  const formRes = await page.eval(
    `(function(){
      var ins = document.querySelectorAll('.ipd-edit-in').length;
      var actions = document.querySelectorAll('.ipd-edit-actions button').length;
      return { ins: ins, actions: actions };
    })()`)
  rec('P6 ★O10 编辑表单：备注 + 预计到货 两输入框', formRes.ins === 2, '2', 'ins=' + formRes.ins)
  rec('P7 O10 编辑表单：保存/取消按钮出现', formRes.actions >= 1, '>=1', 'actions=' + formRes.actions)

  // ---- Phase C：O13 反例 —— 桩掉 accounts 后字段必须消失（零写入，桩改身份）----
  const hrefC = await page.goto(BASE + '/?__r=' + Date.now() + '&__dropAccounts=1#/inventory/purchase/' + oid, 8500)
  await waitForSel(page, '.ipd-barhd', 9000)
  await sleep(500)
  const stubCalls = await page.eval('window.__permStubCalls || 0')
  rec('P8 O13 反例：权限桩确实被调用（排除「页面没渲染」假绿）', stubCalls >= 1, '>=1', 'calls=' + stubCalls)

  const expandC = await page.eval(
    `(function(){ var tg = document.querySelector('.ipd-moreinfo-tg'); if (tg) tg.click(); return { hasTg: !!tg }; })()`)
  await sleep(800)
  const hidRes = await page.eval(
    `(function(){
      var bfs = Array.prototype.slice.call(document.querySelectorAll('.ipd-bf'));
      var hasCat = bfs.some(function(d){ return (d.textContent||'').indexOf('供应商类别') >= 0; });
      var pencils = document.querySelectorAll('.ipd-pencil').length;
      return { hasCat: hasCat, pencils: pencils };
    })()`)
  rec('P9 ★O13 反例：桩掉 accounts 后「供应商类别」消失', hidRes.hasCat === false, 'hasCat=false',
      'hasCat=' + hidRes.hasCat + '（更多信息按钮=' + expandC.hasTg + '）')
  rec('P10 O13 反例：铅笔仍在（字段级门禁，页面未崩）', hidRes.pencils >= 1, '>=1', 'pencils=' + hidRes.pencils)

  // ---- Phase D：零写入 + 控制台 ----
  const writes = await page.eval(
    `(function(){ try { return JSON.parse(localStorage.getItem('__probe_writes') || '[]'); } catch(e){ return []; } })()`)
  const bizWrites = (writes || []).filter(function (w) { return /header|update|purchase|save|note|expected/i.test(w); })
  rec('P11 全程零业务写请求（只读探针纪律）', bizWrites.length === 0, '0 条',
      JSON.stringify(bizWrites))
  rec('P12 控制台 0 报错', page.errors.length === 0, '0', page.errors.length + ' 条 → ' + JSON.stringify(page.errors.slice(0, 5)))

  await browser.close()

  console.log('\n==================== v452 采购详情 O10/O13 只读验收 ====================')
  console.log('采购单 id = ' + oid)
  console.log(recs.join('\n'))
  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项')
  process.exit(fail > 0 ? 1 : 0)
}

main().catch((e) => {
  console.error('探针异常：', e && e.stack ? e.stack : e)
  process.exit(3)
})
