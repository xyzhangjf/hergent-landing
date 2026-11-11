/**
 * v453 采购单详情页 R1–R9 只读真机验收探针
 *
 *   验收目标（舟谱二次对标后的 9 项 UI 优化）：
 *     R1 层级 —— 「应付余额 / 预付余额」常驻信息带右端（**不展开**「更多信息」就能看到）
 *     R2 行高 —— 商品名与规格**同行内联**（原来是两行）
 *     R3 计数 —— 备注编辑态显示 `n/200`
 *     R4 新列 —— 明细新增「入库金额」（默认收进列设置，齿轮里能找到）
 *     R5 编辑 —— 经办人 / 部门 / 仓库 / 单据日期 就地 ▾ 改（保存/取消常驻明处）
 *     R6 附件 —— 上传提回主路径（图标按钮，非文字按钮）
 *     R7 视觉 —— 信息带去边框（白底、无上边框）
 *     R8 吸底 —— 底部总额条 sticky，且**在 .ipd-plain 之外**（在里面会静默失效）
 *     R9 页头 —— 标题 / 单号 / 状态压一行
 *     回归  —— O13「供应商类别」按角色隐藏的反例仍然成立
 *
 *   协议（hergent-e2e-readonly-probe）：
 *     · 零写入：探针不点保存；唯一的"改"是桩改权限响应（不改库）。
 *     · 令牌：复用 v324 老板会话（SELECT-only 取回，零残留），addInitScript 注入 localStorage。
 *     · 判别力：不只看"元素在不在"，而是量**计算样式与几何**（R2 行数 / R7 边框 / R8 position
 *       与父节点 / R9 同行）—— 只看 DOM 会像 v451 那样"34 条断言全绿却上线了错视觉"。
 *
 *   运行：PROBE_TOKEN=$(ssh root@47.113.224.140 'python3 /tmp/v324-probe-token.py') \
 *          && PROBE_TOKEN="$PROBE_TOKEN" node v453-purchase-detail-r1-r9-e2e.mjs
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
        // 🔴 必须挑一张**有明细**的：R2（商品名行）与 R8（总额条）都依赖 items 非空，
        //    挑到"只有表头的导入单"会让这两项假绿（元素压根不渲染）。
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

  // ---- Phase B：R1 / R2 / R6 / R7 / R8 / R9（只读量样式与几何，不展开任何折叠）----
  await page.goto(BASE + '/?__r=' + Date.now() + '#/inventory/purchase/' + oid, 8500)
  await waitForSel(page, '.ipd-barhd', 9000)
  await sleep(600)
  const routeB = await page.eval('location.href')
  rec('P3 已到达详情路由', (routeB || '').indexOf('inventory/purchase') >= 0,
      '含 inventory/purchase', (routeB || '').slice(-40))

  /* ★R1：不展开「更多信息」就能看到两个供应商余额。
     判据同时验两条：① 在 .ipd-barhd 里；② 「更多信息」此时**仍是收起的**
     （否则等于没搬，只是原来那一份还在）。 */
  const r1 = await page.eval(
    `(function(){
      var bar = document.querySelector('.ipd-barhd');
      var txt = bar ? (bar.textContent || '') : '';
      return {
        inBar: txt.indexOf('应付余额') >= 0 && txt.indexOf('预付余额') >= 0,
        moreStillClosed: !document.querySelector('.ipd-moreinfo-body'),
        hasSep: !!document.querySelector('.ipd-bm-sep'),
        expInBar: txt.indexOf('预计到货') >= 0,
      };
    })()`)
  rec('P4 ★R1 应付/预付余额常驻信息带（未展开更多信息）',
      r1.inBar === true && r1.moreStillClosed === true,
      'inBar=true 且 moreStillClosed=true', JSON.stringify(r1))
  rec('P5 R1 配套：预计到货搬进信息带（未展开即可见）', r1.expInBar === true, 'true', r1.expInBar)

  /* ★R2：商品名与规格**同一行**。只数 DOM 会假绿 —— 必须量几何：
     `.ipd-name-line` 必须只有**一个**行盒，且规格 span 是 inline（不是 block）。 */
  const r2 = await page.eval(
    `(function(){
      var line = document.querySelector('.ipd-name-line');
      if (!line) return { found: false };
      var spec = line.querySelector('.ipd-spec');
      var nameEl = line.querySelector('.ipd-gname');
      var rects = line.getClientRects();
      return {
        found: true,
        lineBoxes: rects.length,
        height: Math.round(line.getBoundingClientRect().height),
        specDisplay: spec ? getComputedStyle(spec).display : null,
        sameRow: !!(spec && nameEl) &&
                 Math.abs(spec.getBoundingClientRect().top - nameEl.getBoundingClientRect().top) < 6,
      };
    })()`)
  rec('P6 ★R2 商品名 + 规格同行内联（1 个行盒、规格 inline、同一基线）',
      r2.found === true && r2.lineBoxes === 1 && r2.specDisplay === 'inline' && r2.sameRow === true,
      'lineBoxes=1 且 display=inline 且 sameRow', JSON.stringify(r2))

  /* ★图标修复：铅笔必须是**真铅笔**。ICONS[name] 缺失会静默兜底成齿轮 ——
     判据看 <path> 的 d 里有没有 pencil 的那段弧（`M17 3a2.85`），而不是看按钮在不在。 */
  const rIcon = await page.eval(
    `(function(){
      function dOf(sel) {
        var b = document.querySelector(sel);
        if (!b) return null;
        var p = b.querySelector('svg path');
        return p ? (p.getAttribute('d') || '') : '';
      }
      var pencilD = dOf('.ipd-pencil') || '';
      var clipBtn = document.querySelector('.ipd-icobtn');
      var clipD = '';
      if (clipBtn) {
        var cp = clipBtn.querySelector('svg path');
        clipD = cp ? (cp.getAttribute('d') || '') : '';
      }
      return {
        pencilIsReal: pencilD.indexOf('M17 3a2.85') >= 0,
        pencilIsGear: pencilD.indexOf('M12 20h9') >= 0 || pencilD.indexOf('circle') >= 0,
        hasClipBtn: !!clipBtn,
        clipIsReal: clipD.indexOf('M21.44 11.05') >= 0,
      };
    })()`)
  rec('P7 ★铅笔是真铅笔（不是兜底齿轮）',
      rIcon.pencilIsReal === true && rIcon.pencilIsGear === false,
      'd 含 M17 3a2.85 且不含齿轮', JSON.stringify(rIcon))
  rec('P8 ★R6 附件图标按钮在主路径且是真回形针',
      rIcon.hasClipBtn === true && rIcon.clipIsReal === true,
      'hasClipBtn=true 且 clipIsReal=true', JSON.stringify(rIcon))

  const r79 = await page.eval(
    `(function(){
      var bar = document.querySelector('.ipd-barhd');
      var cs = bar ? getComputedStyle(bar) : null;
      var tb = document.querySelector('.ipd-total-bar');
      var tcs = tb ? getComputedStyle(tb) : null;
      var h2 = document.querySelector('.page-hd h2');
      var sub = document.querySelector('.page-hd .page-sub');
      return {
        barBorderTop: cs ? cs.borderTopWidth : null,
        barBg: cs ? cs.backgroundColor : null,
        totalPos: tcs ? tcs.position : null,
        totalParentIsPlain: !!(tb && tb.parentElement &&
                               (tb.parentElement.className || '').indexOf('ipd-plain') >= 0),
        headSameRow: !!(h2 && sub) &&
                     Math.abs(h2.getBoundingClientRect().top - sub.getBoundingClientRect().top) < 14,
        h2Top: h2 ? Math.round(h2.getBoundingClientRect().top) : null,
        subTop: sub ? Math.round(sub.getBoundingClientRect().top) : null,
      };
    })()`)
  rec('P9 ★R7 信息带去边框（上边框 0、背景透明）',
      r79.barBorderTop === '0px' && /rgba\(0, 0, 0, 0\)|transparent/.test(r79.barBg || ''),
      'borderTop=0px 且背景透明', JSON.stringify({ bt: r79.barBorderTop, bg: r79.barBg }))
  /* ★R8：position 必须是 sticky **且**父节点不是 .ipd-plain ——
     留在 overflow:hidden 的 .ipd-plain 里 sticky 会静默失效（不报错、不动）。 */
  rec('P10 ★R8 总额条 sticky 且在 .ipd-plain 之外',
      r79.totalPos === 'sticky' && r79.totalParentIsPlain === false,
      'position=sticky 且父节点非 ipd-plain',
      JSON.stringify({ pos: r79.totalPos, parentIsPlain: r79.totalParentIsPlain }))
  rec('P11 ★R9 页头标题与副标题同一行',
      r79.headSameRow === true, '同基线(<14px)',
      'h2Top=' + r79.h2Top + ' subTop=' + r79.subTop)

  // ---- Phase C：R4（新列默认收起、齿轮里能找到）----
  const r4 = await page.eval(
    `(function(){
      var ths = Array.prototype.slice.call(document.querySelectorAll('.ipd-tbl th'));
      var headHas = ths.some(function(t){ return (t.textContent||'').indexOf('入库金额') >= 0; });
      var gear = document.querySelector('.ipd-tbl .col-cfg.gear');
      if (gear) gear.click();
      return { headHas: headHas, hasGear: !!gear };
    })()`)
  await sleep(700)
  const r4b = await page.eval(
    `(function(){
      var items = Array.prototype.slice.call(document.querySelectorAll('.col-menu-list li, .col-menu-list label, .col-menu button'));
      var txt = items.map(function(n){ return n.textContent || ''; }).join('|');
      return { menuHas: txt.indexOf('入库金额') >= 0, count: items.length };
    })()`)
  rec('P12 ★R4「入库金额」默认收起（表头无）、齿轮里有（可选中）',
      r4.headHas === false && r4b.menuHas === true,
      '表头无 且 齿轮菜单有', JSON.stringify({ headHas: r4.headHas, menuHas: r4b.menuHas, n: r4b.count }))

  // ---- Phase D：R3 + R5（点铅笔进编辑态，量控件；不点保存）----
  await page.goto(BASE + '/?__r=' + Date.now() + '#/inventory/purchase/' + oid, 8500)
  await waitForSel(page, '.ipd-barhd', 9000)
  await sleep(500)
  await page.eval(`(function(){ var p = document.querySelector('.ipd-pencil'); if (p) p.click(); return !!p; })()`)
  await sleep(1200)   // 等 refs（经办人/部门/仓库）拉回来
  const r35 = await page.eval(
    `(function(){
      var bar = document.querySelector('.ipd-barhd');
      var sels = bar ? bar.querySelectorAll('select.ipd-edit-sel').length : 0;
      var dates = bar ? bar.querySelectorAll('input[type=date]').length : 0;
      var note = bar ? bar.querySelectorAll('input.ipd-edit-in:not([type=date])').length : 0;
      var cntEl = document.querySelector('.ipd-edit-count');
      var cnt = cntEl ? (cntEl.textContent || '').trim() : null;
      var acts = document.querySelectorAll('.ipd-edit-actions button').length;
      // R5 之后保存/取消必须在明处 —— 「更多信息」此时**仍是收起的**才说明没藏起来
      var moreClosed = !document.querySelector('.ipd-moreinfo-body');
      return { sels: sels, dates: dates, note: note, cnt: cnt, acts: acts, moreClosed: moreClosed };
    })()`)
  rec('P13 ★R5 编辑态：经办人/部门/仓库 三个下拉', r35.sels === 3, '3', 'sels=' + r35.sels)
  rec('P14 ★R5 编辑态：单据日期 + 预计到货 两个日期输入', r35.dates === 2, '2', 'dates=' + r35.dates)
  rec('P15 ★R3 备注字数计数', /^\d+\/200$/.test(r35.cnt || ''), '形如 n/200', 'cnt=' + r35.cnt)
  rec('P16 ★R5 保存/取消常驻明处（无需展开更多信息）',
      r35.acts >= 2 && r35.moreClosed === true, '按钮>=2 且 moreClosed=true',
      JSON.stringify({ acts: r35.acts, moreClosed: r35.moreClosed }))

  // ---- Phase E：回归 —— O13 反例仍成立（桩掉 accounts ⇒ 供应商类别消失）----
  await page.goto(BASE + '/?__r=' + Date.now() + '&__dropAccounts=1#/inventory/purchase/' + oid, 8500)
  await waitForSel(page, '.ipd-barhd', 9000)
  await sleep(500)
  const stubCalls = await page.eval('window.__permStubCalls || 0')
  await page.eval(`(function(){ var t = document.querySelector('.ipd-moreinfo-tg'); if (t) t.click(); return !!t; })()`)
  await sleep(800)
  const o13 = await page.eval(
    `(function(){
      var bfs = Array.prototype.slice.call(document.querySelectorAll('.ipd-bf'));
      var hasCat = bfs.some(function(d){ return (d.textContent||'').indexOf('供应商类别') >= 0; });
      return { hasCat: hasCat, pencils: document.querySelectorAll('.ipd-pencil').length };
    })()`)
  rec('P17 ★回归 O13 反例：桩掉 accounts 后「供应商类别」消失',
      stubCalls >= 1 && o13.hasCat === false, '桩被调用且 hasCat=false',
      'stubCalls=' + stubCalls + ' hasCat=' + o13.hasCat)
  rec('P18 回归：铅笔仍在（字段级门禁，页面未崩）', o13.pencils >= 1, '>=1', 'pencils=' + o13.pencils)

  // ---- Phase F：零写入 + 控制台 ----
  const writes = await page.eval(
    `(function(){ try { return JSON.parse(localStorage.getItem('__probe_writes') || '[]'); } catch(e){ return []; } })()`)
  const bizWrites = (writes || []).filter(function (w) { return /header|update|purchase|save|note|expected/i.test(w); })
  rec('P19 全程零业务写请求（只读探针纪律）', bizWrites.length === 0, '0 条', JSON.stringify(bizWrites))
  rec('P20 控制台 0 报错', page.errors.length === 0, '0',
      page.errors.length + ' 条 → ' + JSON.stringify(page.errors.slice(0, 5)))

  await browser.close()

  console.log('\n==================== v453 采购详情 R1–R9 只读验收 ====================')
  console.log('采购单 id = ' + oid + '（明细 ' + pickRes.items + ' 行）')
  console.log(recs.join('\n'))
  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项')
  process.exit(fail > 0 ? 1 : 0)
}

main().catch((e) => {
  console.error('探针异常：', e && e.stack ? e.stack : e)
  process.exit(3)
})
