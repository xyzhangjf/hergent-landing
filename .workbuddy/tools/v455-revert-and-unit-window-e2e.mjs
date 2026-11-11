/**
 * v455 只读真机验收探针（两件事）
 *
 *   A. 采购单详情页 —— 「撤销」验收（老板拍板不做）：
 *      · 「期望生产日期」列**彻底消失**：表头没有、列设置菜单里也没有、DOM 无 epdate 痕迹；
 *      · 查看日志弹层**没有页签**、没有「物流日志」字样、没有物流占位块；
 *      · 回归：入库金额列仍在（列设置里）、供应商类别门禁仍在、末列表头仍是「操作」。
 *
 *   B. 采购建单页 —— 舟谱创建页复刻 + 采购价单位窗口：
 *      · 页头「必填项」图例；表格工具栏「按小单位采购」总闸（默认关 = 按大单位）；
 *      · 底部 Ctrl+S / Ctrl+Enter 快捷键提示（真快捷键，见 onHotkey）；
 *      · 列序对齐舟谱：商品|条码|单位|参考成本价|采购价|订单数量|订单金额|可用库存|实际库存|…；
 *      · ★单位窗口**安全换算**：选商品 ⇒ 默认落在**大单位**；填价 100 / 量 10 ⇒ 金额 1000；
 *          切到小单位 ⇒ 价与量按比例互换（价 ÷比率、量 ×比率）、**金额不变**；
 *          再开总闸 ⇒ 全表回小档、价量换算回来。
 *
 *   协议（hergent-e2e-readonly-probe）：零写入。探针只在本页**客户端状态**上操作
 *      （选商品 / 填格子 / 切单位 / 拨开关），不点任何保存 / 提交；非 GET 的 /api/ 调用
 *      由 fetch 桩记录到 localStorage，最后断言为空。
 *
 *   运行：PROBE_TOKEN=$(ssh root@47.113.224.140 'python3 /tmp/v324-probe-token.py') \
 *          PROBE_TOKEN="$PROBE_TOKEN" node v455-revert-and-unit-window-e2e.mjs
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

if (!TOKEN) { console.log('🔴 未拿到探针令牌（PROBE_TOKEN 为空）。'); process.exit(2) }

const initScript = `
(function () {
  try { localStorage.setItem('hergent_v2_token', '${TOKEN}'); } catch (e) {}
  try { localStorage.setItem('hergent_v2_tenant', '${TENANT}'); } catch (e) {}
  // 单位总闸偏好**显式清零**：探针要验「默认 = 按大单位」，
  // 不能被上次真机调试残留在 localStorage 里的 '1' 带偏（那会让默认档变成小档）。
  try { localStorage.removeItem('ipn_small_unit_mode'); } catch (e) {}
  window.__TOKEN = '${TOKEN}';
  var _orig = window.fetch;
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
    return _orig.apply(this, arguments);
  };
})();
`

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

/* 单位格的**当前档位名**：显示态读 `.ipn-v`，编辑态（下拉开着）读 select.value。
   🔴 不能读整个 td 的 textContent：那会把「1箱=12组」这类换算小字拼进来
      （v455 第一版就是这么读的，拿到 "箱1箱=12组"，断言全假失败）。 */
const UNIT_READ = `
window.__unitText = function (td) {
  if (!td) return '';
  var v = td.querySelector('.ipn-v');
  if (v) return (v.textContent || '').replace(/\\s+/g, '');
  var s = td.querySelector('select');
  if (s) return s.value || '';
  return '';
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
  await page.addInitScript(CLICK_BY_TEXT)
  await page.addInitScript(UNIT_READ)

  // ═══════════════ Phase A：详情页「撤销」验收 ════════════════════════════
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

  await page.goto(BASE + '/?__r=' + Date.now() + '#/inventory/purchase/' + oid, 8500)
  await waitForSel(page, '.ipd-barhd', 9000)
  await sleep(700)

  /* ★R12 撤销：表头不能有「期望生产日期」，且源码里不该有 epdate 痕迹 */
  const r12 = await page.eval(
    `(function(){
      var ths = [].slice.call(document.querySelectorAll('.ipd-tbl thead th'))
        .map(function (t) { return (t.textContent || '').replace(/\\s+/g, ''); });
      var bodyHtml = document.body.innerHTML;
      return {
        ths: ths,
        hasEpdateTh: ths.indexOf('期望生产日期') >= 0,
        domMentionsEpdate: (bodyHtml.match(/期望生产日期/g) || []).length,
        hasEpdateAttr: (bodyHtml.match(/epdate/g) || []).length,
      };
    })()`)
  rec('P3 ★R12 撤销：表头无「期望生产日期」列', r12.hasEpdateTh === false,
      'hasEpdateTh=false', 'ths=' + JSON.stringify(r12.ths))
  rec('P4 ★R12 撤销：整页 DOM 无该字段任何痕迹（含列设置菜单）',
      r12.domMentionsEpdate === 0 && r12.hasEpdateAttr === 0,
      '文本痕迹=0 且 epdate 痕迹=0',
      '文本=' + r12.domMentionsEpdate + ' epdate=' + r12.hasEpdateAttr)

  /* 列设置菜单里也不能有（def:false 的列在菜单里能勾选 —— 必须真删了注册项） */
  await page.eval(`(function(){ var g = document.querySelector('.col-cfg.gear'); if (g) g.click(); })()`)
  await waitForSel(page, '.col-menu-list', 4000)
  await sleep(500)
  const colMenu = await page.eval(
    `(function(){
      var items = [].slice.call(document.querySelectorAll('.col-menu-list li'))
        .map(function (li) { return (li.textContent || '').replace(/\\s+/g, ''); });
      return {
        items: items,
        hasEpdate: items.join('|').indexOf('期望生产日期') >= 0,
        hasRamt: items.join('|').indexOf('入库金额') >= 0,
      };
    })()`)
  rec('P5 ★R12 撤销：列设置菜单里也**没有**「期望生产日期」',
      colMenu.hasEpdate === false, '菜单无该项', '菜单项=' + JSON.stringify(colMenu.items))
  rec('P6 回归：列设置菜单里**仍有**「入库金额」（v453 R4 没被误伤）',
      colMenu.hasRamt === true, '有「入库金额」', 'hasRamt=' + colMenu.hasRamt)
  // 关掉列设置面板（点遮罩/面板外）
  await page.eval(`(function(){ var x = document.querySelector('.col-menu-x'); if (x) x.click(); })()`)
  await sleep(300)

  /* ★R13 撤销：整单日志弹层不该有页签、不该有物流字样 */
  await page.eval(`window.__clickByText('.ipd-pm-main', '更多', 1)`)
  await sleep(500)
  await page.eval(`window.__clickByText('.ipd-mi', '查看日志', 1)`)
  const allDlg = await waitForSel(page, '.ipd-dlg-wide', 6000)
  await sleep(1000)
  const r13 = await page.eval(
    `(function(){
      var dlg = document.querySelector('.ipd-dlg-wide');
      if (!dlg) return { open: false };
      var txt = (dlg.textContent || '').replace(/\\s+/g, '');
      return {
        open: true,
        tabs: dlg.querySelectorAll('.main-tabs .main-tab, .ipd-logtabs').length,
        hasLogisticsWord: txt.indexOf('物流日志') >= 0,
        hasLogisticsBlock: !!dlg.querySelector('.ipd-logistics'),
        hasOrderLogArea: !!(dlg.querySelector('.ipd-logwrap') || dlg.querySelector('.state-empty')
                            || dlg.querySelector('.state-error')),
      };
    })()`)
  rec('P7 ★R13 撤销：整单日志弹层**无页签**、无「物流日志」字样、无物流占位块',
      allDlg === true && r13.tabs === 0 && r13.hasLogisticsWord === false && r13.hasLogisticsBlock === false,
      'tabs=0 且无物流字样/块', JSON.stringify(r13))
  rec('P8 回归：日志弹层本体仍在（订单日志表格 / 空态区没被一起删）',
      r13.hasOrderLogArea === true, '有日志内容区', 'hasOrderLogArea=' + r13.hasOrderLogArea)
  await page.eval(`window.__clickByText('.ipd-dlg-ft .btn', '关闭', 1)`)
  await waitForGone(page, '.ipd-dlg-wide', 5000)

  /* 回归：O13 供应商类别门禁（老板账号应可见）+ 末列表头「操作」。
     🔴 「供应商类别」住在**「更多信息 ▾」折叠区**里（默认收起 ⇒ v-if 不渲染）——
        必须先展开再查，否则查不到是探针漏了一步，不是门禁坏了。 */
  await page.eval(`(function(){ var t = document.querySelector('.ipd-moreinfo-tg'); if (t) t.click(); })()`)
  await sleep(600)
  const reg = await page.eval(
    `(function(){
      var ths = [].slice.call(document.querySelectorAll('.ipd-tbl thead th'))
        .map(function (t) { return (t.textContent || '').replace(/\\s+/g, ''); });
      var html = document.body.innerHTML;
      return {
        lastTh: ths.length ? ths[ths.length - 1] : '',
        hasSupplierCategory: html.indexOf('供应商类别') >= 0,
      };
    })()`)
  rec('P9 回归：明细末列表头仍是「操作」（v454 R11 未回退）',
      reg.lastTh === '操作', '末列=操作', '末列=' + reg.lastTh)
  rec('P10 回归：老板账号仍能看到「供应商类别」（O13 门禁未误伤）',
      reg.hasSupplierCategory === true, '有该字段', 'hasSupplierCategory=' + reg.hasSupplierCategory)

  // ═══════════════ Phase B：建单页（舟谱复刻 + 单位窗口）═══════════════════
  await page.goto(BASE + '/?__r=' + Date.now() + '#/inventory/purchase/new', 9000)
  await waitForSel(page, '.ipn-tbl', 12000)
  await sleep(900)

  /* B1 页头图例 / B2 总闸 / B3 快捷键提示 */
  const hd = await page.eval(
    `(function(){
      return {
        legend: !!document.querySelector('.ipn-legend'),
        legendText: (function(){ var l = document.querySelector('.ipn-legend'); return l ? (l.textContent || '').replace(/\\s+/g,'') : ''; })(),
        toggle: !!document.querySelector('.ipn-unitsw input'),
        toggleText: (function(){ var t = document.querySelector('.ipn-unitsw-tx'); return t ? (t.textContent || '') : ''; })(),
        toggleChecked: (function(){ var t = document.querySelector('.ipn-unitsw input'); return t ? t.checked : null; })(),
        kbd: !!document.querySelector('.ipn-kbd-hint'),
        kbdText: (function(){ var k = document.querySelector('.ipn-kbd-hint'); return k ? (k.textContent || '').replace(/\\s+/g,'') : ''; })(),
      };
    })()`)
  rec('P11 ★舟谱复刻：页头有「必填项」图例', hd.legend === true && hd.legendText.indexOf('必填项') >= 0,
      '图例含「必填项」', JSON.stringify(hd.legendText))
  rec('P12 ★单位窗口：表格工具栏有「按小单位采购」总闸，且**默认关**（= 按大单位）',
      hd.toggle === true && hd.toggleText.indexOf('按小单位采购') >= 0 && hd.toggleChecked === false,
      '有开关且默认未勾选', JSON.stringify({ tx: hd.toggleText, checked: hd.toggleChecked }))
  rec('P13 ★舟谱复刻：底部有 Ctrl+S / Ctrl+Enter 快捷键提示',
      hd.kbd === true && hd.kbdText.indexOf('保存') >= 0 && hd.kbdText.indexOf('保存并审核') >= 0,
      '含两个快捷键说明', JSON.stringify(hd.kbdText))

  /* B4 列序（舟谱口径） */
  const cols = await page.eval(
    `(function(){
      var ths = [].slice.call(document.querySelectorAll('.ipn-tbl thead th'))
        .map(function (t) { return (t.textContent || '').replace(/\\s+|\\*/g, ''); })
        .filter(function (t) { return t && t !== '列设置'; });
      return ths;
    })()`)
  const idx = (n) => cols.indexOf(n)
  rec('P14 ★舟谱复刻：列序 = 商品|条码|单位|参考成本价|采购价|订单数量|订单金额|可用库存|实际库存',
      idx('参考成本价') > idx('单位') && idx('参考成本价') < idx('采购价') &&
      idx('采购价') < idx('订单数量') && idx('订单数量') < idx('订单金额') &&
      idx('订单金额') < idx('可用库存') && idx('可用库存') < idx('实际库存'),
      '参考成本价在采购价前、库存在金额后', JSON.stringify(cols))

  /* B5 选一个「有价 + 有多档」的商品，验默认档 = 大单位 */
  const prodRes = await page.eval(
    `(async function(){
      var H = { 'Authorization': 'Bearer ' + window.__TOKEN, 'X-Tenant-Id': '${TENANT}', 'X-Client': 'web' };
      try {
        var r = await fetch('/api/psi/refs?take_all=1&limit=2000', { headers: H });
        var d = await r.json();
        var ps = (d && d.products) || [];
        for (var i = 0; i < ps.length; i++) {
          var p = ps[i];
          var opts = p.unit_options || [];
          var big = null, sm = null;
          for (var j = 0; j < opts.length; j++) {
            if (opts[j].key === 'large') big = opts[j];
            if (opts[j].key === 'small') sm = opts[j];
          }
          if (big && sm && Number(p.purchase_price) > 0) {
            return { name: p.name, big: big.name, small: sm.name, ratio: Number(big.ratio), price: Number(p.purchase_price) };
          }
        }
        return { err: '没有找到「有价且两档以上」的商品' };
      } catch (e) { return { err: String(e) }; }
    })()`)
  rec('P15 取到「有参考成本价 + 有大/小两档」的测试商品（只读 GET）',
      !!(prodRes && prodRes.name && prodRes.ratio > 1), 'ratio>1', JSON.stringify(prodRes))

  const num = (s) => { const m = String(s == null ? '' : s).replace(/[^0-9.\-]/g, ''); return m === '' ? null : Number(m) }
  if (prodRes && prodRes.name) {
    // 点第一行的商品格 → 输入商品全名 → 点第一项
    await page.eval(`(function(){
      var td = document.querySelector('.ipn-tbl tbody tr .ipn-c-prod');
      if (td) td.click();
    })()`)
    await waitForSel(page, '.ipn-c-prod input.ipn-in', 5000)
    await page.eval(`(function(){
      var inp = document.querySelector('.ipn-c-prod input.ipn-in');
      inp.value = ${JSON.stringify(prodRes.name)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await waitForSel(page, '.ipn-prod-list li', 5000)
    await page.eval(`(function(){
      var li = document.querySelector('.ipn-prod-list li');
      if (li) li.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    })()`)
    await sleep(800)

    /* ★默认档必须是大单位（老板口径），且参考成本价列有值 */
    const afterPick = await page.eval(
      `(function(){
        var tr = document.querySelector('.ipn-tbl tbody tr');
        var unitTd = tr.querySelector('.ipn-c-unit');
        var refTd = tr.querySelector('.ipn-c-ref');
        var convs = [].slice.call(tr.querySelectorAll('.ipn-conv')).map(function (d) { return (d.textContent || '').replace(/\\s+/g,''); });
        return {
          unit: window.__unitText(unitTd),
          ref: (refTd.textContent || '').replace(/\\s+/g,''),
          convs: convs,
        };
      })()`)
    rec('P16 ★单位窗口：选完商品默认落在**大单位**（老板口径：默认按大单位进货）',
        afterPick.unit === prodRes.big, '单位=' + prodRes.big, JSON.stringify(afterPick))
    rec('P17 参考成本价列有值（档案价按大单位显示，未折算时不加提示行）',
        afterPick.ref.indexOf('¥') >= 0, '含 ¥', 'ref=' + afterPick.ref)

    /* 填 采购价=100、订单数量=10 ⇒ 金额应为 1000 */
    await page.eval(`(function(){
      var td = document.querySelector('.ipn-tbl tbody tr .ipn-c-price'); if (td) td.click();
    })()`)
    await waitForSel(page, '.ipn-c-price input.ipn-in', 4000)
    await page.eval(`(function(){
      var i = document.querySelector('.ipn-c-price input.ipn-in');
      i.value = '100'; i.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await page.eval(`(function(){
      var td = document.querySelector('.ipn-tbl tbody tr .ipn-c-qty'); if (td) td.click();
    })()`)
    await waitForSel(page, '.ipn-c-qty input.ipn-in', 4000)
    await page.eval(`(function(){
      var i = document.querySelector('.ipn-c-qty input.ipn-in');
      i.value = '10'; i.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await sleep(500)
    const before = await page.eval(
      `(function(){
        var tr = document.querySelector('.ipn-tbl tbody tr');
        var qtyConv = '';
        var cs = tr.querySelectorAll('.ipn-c-qty .ipn-conv');
        if (cs.length) qtyConv = (cs[0].textContent || '').replace(/\\s+/g,'');
        return {
          unit: (tr.querySelector('.ipn-c-unit').textContent || '').replace(/\\s+/g,''),
          price: (tr.querySelector('.ipn-c-price').textContent || '').replace(/\\s+/g,''),
          qty: (tr.querySelector('.ipn-c-qty').textContent || '').replace(/\\s+/g,''),
          amt: (tr.querySelector('.ipn-amt').textContent || '').replace(/\\s+/g,''),
          qtyConv: qtyConv,
        };
      })()`)
    rec('P18 大单位下：价 100 × 量 10 ⇒ 金额 1000',
        num(before.amt) === 1000, '金额=1000', JSON.stringify(before))

    /* ★切到小单位：价 ÷比率、量 ×比率、金额不变 */
    await page.eval(`(function(){
      var td = document.querySelector('.ipn-tbl tbody tr .ipn-c-unit'); if (td) td.click();
    })()`)
    await waitForSel(page, '.ipn-c-unit select.ipn-unit-sel', 4000)
    await page.eval(`(function(){
      var s = document.querySelector('.ipn-c-unit select.ipn-unit-sel');
      s.value = ${JSON.stringify(prodRes.small)};
      s.dispatchEvent(new Event('change', { bubbles: true }));
    })()`)
    await sleep(600)
    const after = await page.eval(
      `(function(){
        var tr = document.querySelector('.ipn-tbl tbody tr');
        var refConv = '';
        var cs = tr.querySelectorAll('.ipn-c-ref .ipn-conv');
        if (cs.length) refConv = (cs[0].textContent || '').replace(/\\s+/g,'');
        return {
          unit: window.__unitText(tr.querySelector('.ipn-c-unit')),
          price: (tr.querySelector('.ipn-c-price').textContent || '').replace(/\\s+/g,''),
          qty: (tr.querySelector('.ipn-c-qty').textContent || '').replace(/\\s+/g,''),
          amt: (tr.querySelector('.ipn-amt').textContent || '').replace(/\\s+/g,''),
          ref: (tr.querySelector('.ipn-c-ref').textContent || '').replace(/\\s+/g,''),
          refConv: refConv,
        };
      })()`)
    /* 期望值：价保留 4 位（100÷12=8.3333）、量 4 位（10×12=120）。
       金额列 2 位显示 ⇒ 8.3333×120=999.996 → ¥1,000.00（视觉不变）。 */
    const wantPrice = Math.round(100 / prodRes.ratio * 10000) / 10000
    const wantQty = 10 * prodRes.ratio
    rec('P19 ★★单位窗口安全换算：切到小单位后 价=' + wantPrice + '（100÷' + prodRes.ratio + '）、量=' + wantQty + '（10×' + prodRes.ratio + '）',
        after.unit === prodRes.small && num(after.price) === wantPrice && num(after.qty) === wantQty,
        '单位=' + prodRes.small + ' 价=' + wantPrice + ' 量=' + wantQty, JSON.stringify(after))
    rec('P20 ★★换算后**金额不变**（不是价量各改各的、金额漂移）',
        num(after.amt) === 1000, '金额仍=1000', '金额=' + after.amt)
    rec('P21 ★参考成本价随档位折算，并给出「档案价 ¥x/大单位」提示行（可审计，不静默改数）',
        after.ref.indexOf('¥') >= 0 && after.refConv.indexOf('档案价') >= 0 && after.refConv.indexOf(prodRes.big) >= 0,
        '有折算值 + 档案价提示含' + prodRes.big, JSON.stringify({ ref: after.ref, refConv: after.refConv }))

    /* ★开总闸：全表回小档（本行已是小档 ⇒ 价量应保持不变） */
    await page.eval(`(function(){ var t = document.querySelector('.ipn-unitsw input'); if (t) t.click(); })()`)
    await sleep(700)
    const toggled = await page.eval(
      `(function(){
        var tr = document.querySelector('.ipn-tbl tbody tr');
        return {
          checked: (function(){ var t = document.querySelector('.ipn-unitsw input'); return t ? t.checked : null; })(),
          unit: window.__unitText(tr.querySelector('.ipn-c-unit')),
          price: (tr.querySelector('.ipn-c-price').textContent || '').replace(/\\s+/g,''),
          qty: (tr.querySelector('.ipn-c-qty').textContent || '').replace(/\\s+/g,''),
          amt: (tr.querySelector('.ipn-amt').textContent || '').replace(/\\s+/g,''),
        };
      })()`)
    rec('P22 ★总闸打开：开关生效、本行保持小档、价/量/金额均不变（幂等，不重复换算）',
        toggled.checked === true && toggled.unit === prodRes.small &&
        num(toggled.price) === wantPrice && num(toggled.qty) === wantQty && num(toggled.amt) === 1000,
        'checked=true 且三项不变', JSON.stringify(toggled))
  }

  /* B6 零写入 + 控制台零错误 */
  const writes = await page.eval(
    `(function(){ try { return JSON.parse(localStorage.getItem('__probe_writes') || '[]'); } catch (e) { return []; } })()`)
  rec('P23 零业务写（探针全程未发任何非 GET /api/ 请求）',
      !writes || writes.length === 0, '写请求数=0', JSON.stringify(writes))
  const errs = (page.pageErrors || []).filter((e) => !/favicon|Failed to load resource/i.test(e))
  rec('P24 控制台 0 报错', errs.length === 0, 'errors=0', JSON.stringify(errs.slice(0, 3)))

  await browser.close()
  console.log(recs.join('\n'))
  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项')
  process.exit(fail ? 1 : 0)
}

main().catch((e) => { console.log('🔴 探针异常：' + (e && e.stack || e)); process.exit(3) })
