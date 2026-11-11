/**
 * v454 采购单详情页 R10–R13 只读真机验收探针
 *
 *   验收目标（舟谱结构复刻）：
 *     R10 信息带可编辑字段星号 —— 经办人/部门/仓库/备注 的 label 前有 `*`，且有一行图例；
 *          **供应商不带 `*`**（不可改，能改的才标）；无写权限时星号与图例都消失。
 *     R11 明细末列表头 = 「操作」（原来是「历史」；格内按钮文字仍是「历史」）。
 *     R12 明细新增「期望生产日期」列，**默认收进列设置**（表头无、齿轮里有）。
 *     R13 查看日志弹层双页签（订单日志 / 物流日志）；物流页为**显式占位**；
 *          行历史态（logPid>0）**不显示**页签。
 *
 *   协议（hergent-e2e-readonly-probe）：
 *     · 零写入：探针不点任何保存/提交；唯一"改"是桩改权限响应（不改库）。
 *     · 令牌：复用 v324 老板会话（SELECT-only 取回，零残留），addInitScript 注入 localStorage。
 *     · 判别力：
 *         ① 不只看"元素在不在"，而是看**它在哪个 label 里**、**默认显隐到底对不对**；
 *         ② 每项带**反例**（R10 掉权限 → 星号必须消失；R13 行历史 → 页签必须消失）。
 *
 *   运行：PROBE_TOKEN=$(ssh root@47.113.224.140 'python3 /tmp/v324-probe-token.py') \
 *          PROBE_TOKEN="$PROBE_TOKEN" node v454-purchase-detail-r10-r13-e2e.mjs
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
  console.log('🔴 未拿到探针令牌（PROBE_TOKEN 为空）。')
  process.exit(2)
}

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
    /* v454 权限桩：只在本轮需要反例时（URL 带 __dropInventory=1）改**响应**，
       不碰任何服务端数据。掉 inventory ⇒ canWrite(=canDo('inventory','create')) = false。 */
    if (url.indexOf('/api/auth/permissions') >= 0 && location.search.indexOf('__dropInventory=1') >= 0) {
      window.__permStubCalls++;
      return _orig.apply(this, arguments).then(function (resp) {
        return resp.clone().json().then(function (body) {
          try {
            if (body && body.permissions_detail && typeof body.permissions_detail === 'object'
                && !Array.isArray(body.permissions_detail)) {
              var pd = Object.assign({}, body.permissions_detail);
              delete pd['inventory'];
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

/** 在页面里按文本点一个元素（返回是否点到）。 */
const CLICK_BY_TEXT = `
window.__clickByText = function (sel, text, nth) {
  var els = document.querySelectorAll(sel);
  var hit = 0;
  for (var i = 0; i < els.length; i++) {
    if ((els[i].textContent || '').indexOf(text) >= 0) {
      hit++;
      if (hit === (nth || 1)) { els[i].click(); return true; }
    }
  }
  return false;
};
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
async function waitForGone (page, sel, ms) {
  const end = Date.now() + (ms || 6000)
  while (Date.now() < end) {
    const n = await page.eval(`document.querySelectorAll(${JSON.stringify(sel)}).length`)
    if (n === 0) return true
    await sleep(300)
  }
  return false
}

async function main () {
  const browser = await launch({ headless: true })
  const page = await browser.newPage()
  await page.enable()
  await page.addInitScript(initScript)

  // ---- Phase A：登录态 + 挑一张**有明细**的采购单（只读 GET）----
  await page.goto(BASE + '/?__r=' + Date.now() + '#/workbench', 8000)
  await sleep(2500)
  const loginState = await page.eval(
    `(function(){ return { href: location.href, onLogin: location.href.indexOf('/login') >= 0 }; })()`)
  rec('P1 登录态自检（未跳登录页）', !loginState.onLogin, 'onLogin=false', 'onLogin=' + loginState.onLogin)

  const pickRes = await page.eval(
    `(async function(){
      var H = { 'Authorization': 'Bearer ' + window.__TOKEN, 'X-Tenant-Id': '${TENANT}', 'X-Client': 'web' };
      try {
        var r = await fetch('/api/psi/purchase-orders?limit=50', { headers: H });
        if (!r.ok) return { err: 'list ' + r.status };
        var d = await r.json();
        var rows = (d && d.orders) || (d && d.data && d.data.rows) || (d && d.rows) || [];
        // 🔴 必须挑有明细的：R11（末列表头）与 R12（列设置）都依赖明细表真的渲染出来。
        for (var i = 0; i < Math.min(rows.length, 8); i++) {
          var id = rows[i] && rows[i].id;
          if (!id) continue;
          var r2 = await fetch('/api/psi/purchase-orders/' + id, { headers: H });
          if (!r2.ok) continue;
          var d2 = await r2.json();
          var items = (d2 && d2.order && d2.order.items) || d2.items || [];
          if (items.length > 0) return { id: id, items: items.length, tried: i + 1, total: rows.length };
        }
        return { id: rows[0] ? rows[0].id : null, items: 0, tried: Math.min(rows.length, 8), total: rows.length };
      } catch (e) { return { err: String(e) }; }
    })()`)
  rec('P2 取到**有明细**的真实采购单（只读 GET）', !!(pickRes && pickRes.id && pickRes.items > 0),
      'id 非空且 items>0', JSON.stringify(pickRes))
  const oid = pickRes && pickRes.id
  if (!oid || !pickRes.items) {
    console.log(recs.join('\n')); await browser.close()
    console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项'); process.exit(2)
  }

  // ---- Phase B：R10 / R11 / R12（正常老板权限，只读）----
  await page.goto(BASE + '/?__r=' + Date.now() + '#/inventory/purchase/' + oid, 8500)
  await waitForSel(page, '.ipd-barhd', 9000)
  await sleep(700)
  const routeB = await page.eval('location.href')
  rec('P3 已到达详情路由', (routeB || '').indexOf('inventory/purchase') >= 0,
      '含 inventory/purchase', (routeB || '').slice(-40))

  /* ★R10：星号必须**在可编辑字段的 label 里**，且**供应商不带**。
     只看 `.ipd-req` 数量会漏掉"标错字段"这种错 —— 逐个回读它所属 label 的文字。 */
  const r10 = await page.eval(
    `(function(){
      var reqs = [].slice.call(document.querySelectorAll('.ipd-req'));
      var labels = reqs.map(function (el) {
        var p = el.parentElement;
        return p ? (p.textContent || '').replace(/\\s+/g, '') : '';
      });
      var bar = document.querySelector('.ipd-barhd');
      var barTxt = bar ? (bar.textContent || '').replace(/\\s+/g, '') : '';
      var sup = null;
      var supEl = [].slice.call(document.querySelectorAll('.ipd-barhd .ipd-bf')).filter(function (d) {
        return (d.querySelector('.ipd-lb') || {}).textContent === '供应商';
      })[0];
      if (supEl) sup = !!supEl.querySelector('.ipd-req');
      var note = document.querySelector('.ipd-reqnote');
      return {
        count: reqs.length,
        labels: labels,
        supplierHasStar: sup,
        noteText: note ? (note.textContent || '').replace(/\\s+/g, '') : null,
        supplierInBar: barTxt.indexOf('供应商') >= 0,
      };
    })()`)
  const wantFields = ['经办人', '部门', '仓库', '备注']
  const labelsOk = wantFields.every((f) => (r10.labels || []).some((s) => s.indexOf(f) >= 0))
  rec('P4 ★R10 4 个可编辑字段（经办人/部门/仓库/备注）label 前都有 `*`',
      r10.count >= 4 && labelsOk === true,
      'count>=4 且 4 个字段名都命中', 'count=' + r10.count + ' labels=' + JSON.stringify(r10.labels))
  rec('P5 ★R10 「供应商」**不带** `*`（不可改的字段不标）',
      r10.supplierHasStar === false,
      'supplierHasStar=false', 'supplierHasStar=' + r10.supplierHasStar)
  rec('P6 ★R10 星号图例存在且话说清了（"可直接修改"，不是"必填"）',
      !!(r10.noteText && r10.noteText.indexOf('可在本页直接修改') >= 0),
      '含「可在本页直接修改」', String(r10.noteText))

  /* ★R11：明细**末列表头**必须是「操作」。
     ⚠️ 只看"页面里有没有'操作'两个字"会假绿（动作区那么多按钮）——
        必须锁定**最后一个 th** 的文字。 */
  const r11 = await page.eval(
    `(function(){
      var tbl = document.querySelector('.ipd-tbl');
      if (!tbl) return { found: false };
      var ths = tbl.querySelectorAll('thead th');
      var last = ths[ths.length - 1];
      var body = tbl.querySelectorAll('tbody tr');
      var btn = body.length ? body[0].querySelector('.ipd-hist-btn') : null;
      return {
        found: true, thCount: ths.length,
        lastTh: last ? (last.textContent || '').replace(/\\s+/g, '') : null,
        btnText: btn ? (btn.textContent || '').replace(/\\s+/g, '') : null,
      };
    })()`)
  rec('P7 ★R11 明细末列表头 = 「操作」（格内按钮仍是「历史」）',
      r11.found === true && r11.lastTh === '操作' && r11.btnText === '历史',
      'lastTh=操作 且 btnText=历史', 'thCount=' + r11.thCount + ' lastTh=' + r11.lastTh + ' btn=' + r11.btnText)

  /* ★R12：默认**不显示**「期望生产日期」列（def:false）。
     🔴 判据是"表头里找不到它"，不是"列设置在不在" —— 默认可见 = 没按方案收进列设置。 */
  const r12a = await page.eval(
    `(function(){
      var tbl = document.querySelector('.ipd-tbl');
      var ths = tbl ? tbl.querySelectorAll('thead th') : [];
      var has = false;
      for (var i = 0; i < ths.length; i++) if ((ths[i].textContent || '').indexOf('期望生产日期') >= 0) has = true;
      return { thVisible: has, thCount: ths.length };
    })()`)
  rec('P8 ★R12 「期望生产日期」默认**不在**表头（已收进列设置）',
      r12a.thVisible === false, 'thVisible=false', JSON.stringify(r12a))

  // ★R12：打开表头齿轮 → 列设置面板里必须能找到这一列
  await page.eval(CLICK_BY_TEXT)
  await page.eval(`window.__clickByText('.ipd-tbl thead .col-cfg.gear', '', 1)`)
  const menuShown = await waitForSel(page, '.col-menu', 5000)
  const r12b = await page.eval(
    `(function(){
      var menu = document.querySelector('.col-menu');
      var txt = menu ? (menu.textContent || '').replace(/\\s+/g, '') : '';
      return { menuShown: !!menu, hasCol: txt.indexOf('期望生产日期') >= 0, txt: txt.slice(0, 200) };
    })()`)
  rec('P9 ★R12 列设置面板里能找到「期望生产日期」（可手动打开）',
      menuShown === true && r12b.hasCol === true,
      'menuShown=true 且 hasCol=true', JSON.stringify({ menuShown: menuShown, hasCol: r12b.hasCol }))
  // 收起列设置（点遮罩），不要留着挡住后面的点击
  await page.eval(`(function(){ var o=document.querySelector('.col-menu-overlay'); if(o) o.click(); })()`)
  await waitForGone(page, '.col-menu', 4000)

  // ---- Phase C：R13 日志弹层（行历史反例 → 整单日志双页签 → 物流占位）----
  /* 先走**行历史**（点行内「历史」）：这是 R13 的反例 —— 行历史态不该出现页签。 */
  await page.eval(`(function(){
    var b = document.querySelector('.ipd-hist-btn');
    if (b) b.click();
  })()`)
  const rowDlg = await waitForSel(page, '.ipd-dlg-wide', 6000)
  await sleep(900)
  const c1 = await page.eval(
    `(function(){
      var dlg = document.querySelector('.ipd-dlg-wide');
      if (!dlg) return { open: false };
      return {
        open: true,
        hasTabs: !!dlg.querySelector('.ipd-logtabs'),
        title: (dlg.querySelector('.ipd-dlg-hd') || {}).textContent || '',
      };
    })()`)
  rec('P10 ★R13 反例：行历史弹层**不显示**「订单日志/物流日志」页签',
      c1.open === true && c1.hasTabs === false,
      'open=true 且 hasTabs=false', JSON.stringify(c1))
  // 关闭行历史弹层
  await page.eval(`window.__clickByText('.ipd-dlg-ft .btn', '关闭', 1)`)
  await waitForGone(page, '.ipd-dlg-wide', 5000)

  /* 再走**整单日志**：动作区「更多 ▾」→「查看日志」。 */
  await page.eval(`window.__clickByText('.ipd-pm-main', '更多', 1)`)
  await sleep(500)
  const moreClicked = await page.eval(`window.__clickByText('.ipd-mi', '查看日志', 1)`)
  const allDlg = await waitForSel(page, '.ipd-dlg-wide', 6000)
  await sleep(1000)
  const c2 = await page.eval(
    `(function(){
      var dlg = document.querySelector('.ipd-dlg-wide');
      if (!dlg) return { open: false };
      var tabs = [].slice.call(dlg.querySelectorAll('.ipd-logtabs .main-tab'))
        .map(function (b) { return (b.textContent || '').replace(/\\s+/g, ''); });
      var onTab = dlg.querySelector('.ipd-logtabs .main-tab.on');
      return {
        open: true, tabs: tabs,
        on: onTab ? (onTab.textContent || '').replace(/\\s+/g, '') : null,
      };
    })()`)
  rec('P11 ★R13 整单日志弹层有两个页签：订单日志 / 物流日志',
      allDlg === true && (c2.tabs || []).length === 2 &&
      c2.tabs.indexOf('订单日志') >= 0 && c2.tabs.indexOf('物流日志') >= 0,
      '两个页签且名称正确', 'moreClicked=' + moreClicked + ' tabs=' + JSON.stringify(c2.tabs))
  rec('P12 ★R13 打开时默认停在「订单日志」页',
      c2.on === '订单日志', 'on=订单日志', 'on=' + c2.on)

  await page.eval(`window.__clickByText('.ipd-logtabs .main-tab', '物流日志', 1)`)
  await sleep(700)
  const c3 = await page.eval(
    `(function(){
      var dlg = document.querySelector('.ipd-dlg-wide');
      if (!dlg) return { open: false };
      var txt = (dlg.textContent || '').replace(/\\s+/g, '');
      var logi = dlg.querySelector('.ipd-logistics');
      var note = dlg.querySelector('.ipd-log-note');
      return {
        open: true,
        hasLogiBlock: !!logi,
        hasPlaceholder: txt.indexOf('这张单还没有物流信息') >= 0,
        hasExplain: !!note && (note.textContent || '').indexOf('还没有物流数据源') >= 0,
        leakedOrderTable: !!dlg.querySelector('.ipd-logwrap'),
      };
    })()`)
  rec('P13 ★R13 物流日志页为**显式占位**（有说明"是还没接，不是查不到"）',
      c3.open === true && c3.hasLogiBlock === true && c3.hasPlaceholder === true && c3.hasExplain === true,
      '有物流块 + 占位文案 + 说明', JSON.stringify(c3))
  rec('P14 ★R13 切到物流页后**不残留**订单日志表（不是两页内容叠在一起）',
      c3.leakedOrderTable === false, 'leakedOrderTable=false', 'leakedOrderTable=' + c3.leakedOrderTable)

  // 切回订单日志：表格或空态必须回来（证明页签真会切换，不是单向）
  await page.eval(`window.__clickByText('.ipd-logtabs .main-tab', '订单日志', 1)`)
  await sleep(700)
  const c4 = await page.eval(
    `(function(){
      var dlg = document.querySelector('.ipd-dlg-wide');
      if (!dlg) return { open: false };
      return {
        open: true,
        hasLogiBlock: !!dlg.querySelector('.ipd-logistics'),
        hasOrderArea: !!(dlg.querySelector('.ipd-logwrap') || dlg.querySelector('.state-empty')
                         || dlg.querySelector('.state-error')),
      };
    })()`)
  rec('P15 ★R13 切回「订单日志」页：物流块消失、订单区回来',
      c4.open === true && c4.hasLogiBlock === false && c4.hasOrderArea === true,
      'hasLogiBlock=false 且 hasOrderArea=true', JSON.stringify(c4))
  await page.eval(`window.__clickByText('.ipd-dlg-ft .btn', '关闭', 1)`)
  await waitForGone(page, '.ipd-dlg-wide', 5000)

  // ---- Phase D：R10 权限反例（掉 inventory → 星号与图例必须消失）----
  await page.goto(BASE + '/?__r=' + Date.now() + '&__dropInventory=1#/inventory/purchase/' + oid, 8500)
  await waitForSel(page, '.ipd-barhd', 9000)
  await sleep(900)
  const d1 = await page.eval(
    `(function(){
      var bar = document.querySelector('.ipd-barhd');
      return {
        pageAlive: !!bar,
        reqCount: document.querySelectorAll('.ipd-req').length,
        hasNote: !!document.querySelector('.ipd-reqnote'),
        hasPencil: !!document.querySelector('.ipd-pencil'),
        stubCalls: window.__permStubCalls || 0,
        barText: bar ? (bar.textContent || '').replace(/\\s+/g, '').slice(0, 60) : null,
      };
    })()`)
  rec('P16 ★R10 反例：无写权限（掉 inventory）时星号**全部消失**',
      d1.pageAlive === true && d1.stubCalls > 0 && d1.reqCount === 0,
      'stubCalls>0 且 reqCount=0', JSON.stringify(d1))
  rec('P17 ★R10 反例：图例与铅笔同时消失（不是只删星号）',
      d1.hasNote === false && d1.hasPencil === false,
      'hasNote=false 且 hasPencil=false',
      JSON.stringify({ hasNote: d1.hasNote, hasPencil: d1.hasPencil }))
  rec('P18 ★R10 反例：详情页本身没崩（信息带仍渲染、供应商仍可见）',
      d1.pageAlive === true && !!(d1.barText && d1.barText.indexOf('供应商') >= 0),
      'pageAlive=true 且 含供应商', String(d1.barText))

  // ---- Phase E：零业务写 + 控制台 ----
  const writes = await page.eval(`localStorage.getItem('__probe_writes') || '[]'`)
  rec('P19 全程零业务写（无任何非 GET 的 /api/ 请求）',
      writes === '[]' || writes === '', '[]', String(writes).slice(0, 200))

  const errs = (page.errors || []).filter((e) => String(e).indexOf('favicon') < 0)
  rec('P20 控制台 0 报错', errs.length === 0, '0 条', errs.length ? JSON.stringify(errs.slice(0, 3)) : '0 条')

  console.log(recs.join('\n'))
  await browser.close()
  console.log('\n──── 通过 ' + pass + ' 项，失败 ' + fail + ' 项 ────')
  if (fail > 0) process.exit(1)
}

main().catch((e) => { console.error('探针异常：', e); process.exit(3) })
