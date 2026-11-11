/**
 * v452 采购单详情页（舟谱对标 O1–O9）—— 只读真机验收探针（生产 hergent.cn）
 *
 * 靶点：PO 178（PO20261012f2303e，confirmed，2 行明细，print_count=0，总额 824）
 *   —— 预扫描（v452-probe-prescan*.py）确认的真实单据，含条码/规格/双单位字段。
 *
 * 验的是 v452 九项在新构建上**真的渲染出来**（不是"代码写了"）：
 *   O1 动作区收敛「主路径 + 更多 ▾」      O2 明细去卡片壳 + 列序对齐 + 批次/到期默认隐藏
 *   O3 明细金额无 ¥                      O4 数量带单位
 *   O5 单据信息单行横排 + 金额贴右 + 更多信息折叠
 *   O6 规格并入商品名小字                O7 底部订单总额条
 *   O8 状态 tag 弱化 / 未登记灰字（经列设置只读取证）  O9 表格密度 8px/12px
 *
 * 🔴 零写入纪律（hergent-e2e-readonly-probe）：
 *   · 探针**不点**任何会触发写的按钮：不打印、不审核、不确认入库、不到货、不改列。
 *   · 列设置菜单**只开不点**：toggleCol 会 debounce POST /api/ui/col-prefs
 *     （useColPrefs.push）——点一下就把 boss 的列偏好改掉，属于探针致变，禁止。
 *   · 应用自身有一个**自动 seed**：页面挂载时若云端无该页偏好，syncFromCloud 会
 *     push 一次默认快照（同样 POST /api/ui/col-prefs）。这是产品既有行为、任何用户
 *     开页都会发生，不算探针写入 ⇒ 断言「非 GET ≤ 1 且唯一就是这一条」。
 *   · 令牌是**复用** boss 现有活跃会话（预扫描只 SELECT sessions，不 INSERT）⇒
 *     不存在"新建会话要回收"；也不注销（注销=把老板本人踢下线）。
 *
 * 运行：
 *   V452_TOKEN=$(ssh root@47.113.224.140 'cat /tmp/v452-probe-token') \
 *   NODE_PATH=/Users/zhangjunfeng/.workbuddy/binaries/node/workspace/node_modules \
 *   node .workbuddy/tools/v452-purchase-detail-layout-probe.mjs
 */
import fs from 'node:fs'
import { launch } from '../../../.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const PO = '178'
const TOKEN = process.env.V452_TOKEN || ''
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v452-采购单详情-舟谱对齐-2026-10-12'

if (!TOKEN) {
  console.log('🔴 缺 V452_TOKEN 环境变量')
  process.exit(2)
}
fs.mkdirSync(OUT, { recursive: true })

const PASS = []
const FAIL = []
const ok = (name, cond, detail = '') => {
  ;(cond ? PASS : FAIL).push(name)
  console.log('  ' + (cond ? 'PASS' : 'FAIL') + '  ' + name + (detail ? ' | ' + detail : ''))
}
const section = (t) => console.log('\n' + '─'.repeat(76) + '\n' + t + '\n' + '─'.repeat(76))
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

/* boot 期注入：localStorage 种子 + 全量请求记录（fetch 与 XHR 双通道）。
   addInitScript 对每个新文档生效 ⇒ ?__r= 硬导航后记录重新计数，正好覆盖
   「最终文档内的全部交互」。 */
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
    try { window.__reqs.push(String(m).toUpperCase() + ' ' + u); } catch (e) {}
    return oo.apply(this, arguments);
  };
})();
`

/** 页面内工具：按容器+精确文本点按钮（铁律：按钮必须按容器限定，不能全局 query） */
const HELPERS = `
window.__clickIn = function(containerSel, exactText){
  var c = document.querySelector(containerSel);
  if (!c) return 'no-container';
  var want = (exactText || '').replace(/\\s+/g, '');
  var b = [].slice.call(c.querySelectorAll('button')).filter(function(x){
    return ((x.textContent || '').replace(/\\s+/g, '')) === want;
  })[0];
  if (!b) return 'no-button';
  b.click();
  return 'clicked';
};
window.__clickPmCaret = function(mainText){
  var pms = [].slice.call(document.querySelectorAll('.ipd-acts .ipd-pm'));
  for (var i = 0; i < pms.length; i++){
    var m = pms[i].querySelector('.ipd-pm-main');
    if (m && ((m.textContent || '').replace(/\\s+/g,'')) === (mainText || '').replace(/\\s+/g,'')){
      var c = pms[i].querySelector('.ipd-pm-caret');
      if (c) { c.click(); return 'clicked'; }
    }
  }
  return 'not-found';
};
window.__vis = function(el){
  if (!el) return false;
  var r = el.getBoundingClientRect();
  var s = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
};
`

const dump = () => `JSON.stringify((function(){
  var q = function(s){ return document.querySelector(s) };
  var qa = function(s){ return [].slice.call(document.querySelectorAll(s)) };
  var vis = window.__vis;
  var barhd = q('.ipd-barhd');
  var barhdR = barhd && barhd.getBoundingClientRect();
  var money = q('.ipd-bmoney');
  var moneyR = money && money.getBoundingClientRect();
  var fields = qa('.ipd-barhd .ipd-bf').map(function(f){
    var r = f.getBoundingClientRect();
    return { label: (f.querySelector('.ipd-lb')||{}).textContent, value: (f.querySelector('.ipd-bfv')||{}).textContent, top: Math.round(r.top) };
  });
  var tbl = q('.tbl.ipd-tbl');
  var headers = qa('.tbl.ipd-tbl thead th').map(function(th){ return (th.textContent||'').replace(/\\s+/g,'').trim() });
  var rows = qa('.tbl.ipd-tbl tbody tr').map(function(tr){
    var tds = qa('td', tr);
    return {
      name: (tds[1]||{}).textContent,
      spec: ((tr.querySelector('.ipd-spec')||{}).textContent||''),
      specFont: (function(){ var s=tr.querySelector('.ipd-spec'); return s ? getComputedStyle(s).fontSize : null })(),
      unitCell: (tds[3]||{}).textContent,
      price: (tds[5]||{}).textContent,
      qty: (tds[6]||{}).textContent,
      amount: (tds[7]||{}).textContent,
      recv: (tds[8]||{}).textContent,
      nums: tds.filter(function(td){ return td.classList.contains('num') }).map(function(td){ return td.textContent })
    };
  });
  var firstNumTd = q('.tbl.ipd-tbl tbody td.num');
  var tag = q('.page-sub .tag');
  var tagS = tag && getComputedStyle(tag);
  var totalBar = q('.ipd-total-bar');
  return {
    href: location.href,
    h2: ((q('h2')||{}).textContent||'').trim(),
    subText: ((q('.page-sub')||{}).textContent||'').replace(/\\s+/g,' ').trim(),
    errState: !!q('.state-error'),
    loadingState: !!q('.state-empty') && !!q('.state-empty').textContent.match(/加载中/),
    barhd: !!barhd,
       barhdH: barhdR ? Math.round(barhdR.height) : null,
    barhdTop: barhdR ? Math.round(barhdR.top) : null,
    fields: fields,
    moneyExists: !!money,
    moneyRight: moneyR ? Math.round(moneyR.right) : null,
    barhdRight: barhdR ? Math.round(barhdR.right) : null,
    moneyTop: moneyR ? Math.round(moneyR.top) : null,
    moneyLabels: qa('.ipd-bmoney .ipd-lb').map(function(e){ return e.textContent }),
    moneyValues: qa('.ipd-bmoney .ipd-bmv').map(function(e){ return e.textContent }),
    plainExists: !!q('.ipd-plain'),
    tblInCard: !!tbl && !!tbl.closest('.card'),
    tblMinW: tbl ? getComputedStyle(tbl).minWidth : null,
    headers: headers,
    rows: rows,
    tdPadTop: firstNumTd ? getComputedStyle(firstNumTd).paddingTop : null,
    tagText: tag ? tag.textContent.trim() : null,
    tagH: tagS ? tagS.height : null,
    tagFs: tagS ? tagS.fontSize : null,
    totalBarExists: !!totalBar,
    totalAmt: ((q('.ipd-total-amt')||{}).textContent||'').trim(),
    totalNote: ((q('.ipd-total-note')||{}).textContent||'').trim(),
    hasMoreBtn: qa('.ipd-acts .ipd-pm-main').some(function(b){ return ((b.textContent||'').replace(/\\s+/g,'')) === '更多' })
  };
})())`

const read = async (p) => JSON.parse(await p.eval(dump()))
const hardGo = async (p, hash, ms = 10000) => p.goto(BASE + '/?__r=' + Date.now() + hash, ms)

const main = async () => {
  const browser = await launch({ headless: true, extraArgs: ['--no-proxy-server', '--window-size=1920,1080'] })
  const p = await browser.newPage()
  await p.enable()
  await p.addInitScript(INIT)
  await p.addInitScript(HELPERS)

  /* 种子落地自证：先开一次根路径，确认 localStorage 真的写进去了 */
  await p.goto(BASE + '/?__r=seed', 7000)
  const seeded = await p.eval(`JSON.stringify({
    token: (localStorage.getItem('hergent_v2_token')||'').length,
    tenant: localStorage.getItem('hergent_v2_tenant'),
    user: localStorage.getItem('hergent_v2_user')
  })`)
  const s = JSON.parse(seeded)
  section('P0 登录态种子自证')
  ok('P0 localStorage 种子落地（token 长度 > 0）', s.token > 0, 'len=' + s.token)
  ok('P0 tenant = 1', s.tenant === '1', String(s.tenant))

  /* ───────────────────────────────────────── 详情页 */
  section('P0 深链落位：/#/inventory/purchase/178（真实 boss 会话，无桩）')
  await hardGo(p, '#/inventory/purchase/' + PO)
  const r = await read(p)
  ok('P0 落在目标路由', r.href.includes('#/inventory/purchase/' + PO), r.href.split('#')[1] || r.href)
  ok('P0 页标题 = 采购单详情', r.h2 === '采购单详情', r.h2)
  ok('P0 无加载错误态（.state-error 未出现）', !r.errState)
  ok('P0 ★ v452 新信息带 .ipd-barhd 已渲染（旧版为 .ipd-hd 竖排卡）', r.barhd)
  await p.screenshot(OUT + '/01-详情页-信息带与明细.png')

  section('P1 布局断言（O5 信息带 / O2 列序去壳 / O3 无¥ / O4 单位 / O6 规格小字 / O7 总额条 / O8/O9 密度）')
  ok('O5 信息带单行 compact（高度 < 56px）', r.barhdH !== null && r.barhdH < 56, 'height=' + r.barhdH + 'px')
  ok('O5 主字段与金额组同一行（top 一致）',
     r.fields.length > 0 && r.moneyTop !== null && r.barhdTop !== null
       && Math.abs(r.moneyTop - r.fields[0].top) <= 6
       && r.moneyTop >= r.barhdTop - 4 && r.moneyTop < r.barhdTop + r.barhdH,
     'moneyTop=' + r.moneyTop + ' fieldTop=' + (r.fields[0] || {}).top
       + '（粗体金额组 align-items:baseline，rect top 高 2-3px 属字体度量，非换行；信息带整带 46px 单行）')
  ok('O5 金额组贴右（右缘差 < 40px）',
     r.moneyRight !== null && r.barhdRight !== null && r.barhdRight - r.moneyRight < 40,
     'barhdRight=' + r.barhdRight + ' moneyRight=' + r.moneyRight)
  ok('O5 金额组三项齐全（订单金额/入库金额/应付金额）',
     JSON.stringify(r.moneyLabels) === JSON.stringify(['订单金额', '入库金额', '应付金额']),
     JSON.stringify(r.moneyLabels))
  ok('O5 订单金额 = 824（真实单据总额）',
     parseFloat((r.moneyValues[0] || '').replace(/[^\d.]/g, '')) === 824, r.moneyValues[0])
  const fieldMap = {}
  r.fields.forEach(f => { fieldMap[f.label] = f.value })
  ok('O5 主字段六项（供应商=蒙牛酸奶）',
     ['供应商', '经办人', '部门', '仓库', '备注', '单据日期'].every(k => k in fieldMap) && fieldMap['供应商'] === '蒙牛酸奶',
     JSON.stringify(fieldMap))

  ok('O2 列序对齐舟谱（商品名称→条形码→单位→参考成本价→采购价→订单数量→订单金额→已到货→行备注→历史）',
     JSON.stringify(r.headers) === JSON.stringify(['', '商品名称', '条形码', '单位', '参考成本价', '采购价', '订单数量', '订单金额', '已到货', '行备注', '历史']),
     JSON.stringify(r.headers))
  ok('O2 批次号/到期日默认不渲染（def:false 生效）',
     !r.headers.includes('批次号') && !r.headers.includes('到期日'))
  ok('O2 规格列已删（并入商品名小字）', !r.headers.includes('规格'))
  ok('O2 去卡片壳：.ipd-plain 直铺且表格不在 .card 内', r.plainExists && !r.tblInCard,
     'plain=' + r.plainExists + ' inCard=' + r.tblInCard)
  const allNumText = r.rows.reduce((a, row) => a + row.nums.join('|'), '')
  ok('O3 明细金额格无 ¥（货币符号只留合计/总额条）', !allNumText.includes('¥'), allNumText.slice(0, 80))
  ok('O4 数量带单位（第 1 行订单数量 = 数字 + 空格 + 单位）',
     r.rows.length > 0 && /^\d+(\.\d+)?\s+\S+$/.test((r.rows[0].qty || '').trim()),
     'qty=' + JSON.stringify(r.rows[0] && r.rows[0].qty))
  ok('O6 规格小字挂商品名（第 1 行 spec=12，字号 11px）',
     r.rows.length > 0 && (r.rows[0].spec || '').trim() === '12' && r.rows[0].specFont === '11px',
     'spec=' + JSON.stringify(r.rows[0] && r.rows[0].spec) + ' font=' + (r.rows[0] || {}).specFont)
  ok('O7 底部订单总额条存在且金额=824',
     r.totalBarExists && parseFloat((r.totalAmt || '').replace(/[^\d.]/g, '')) === 824,
     'amt=' + r.totalAmt + ' note=' + r.totalNote)
  ok('O7 总额条备注含行数（共 2 行）', (r.totalNote || '').includes('2'), r.totalNote)
  ok('O8 页头状态 tag 弱化（20px / 11px）', r.tagH === '20px' && r.tagFs === '11px',
     'h=' + r.tagH + ' fs=' + r.tagFs + ' text=' + r.tagText)
  ok('O9 表格密度 8px/12px（padding-top = 8px）', r.tdPadTop === '8px', 'paddingTop=' + r.tdPadTop)
  ok('O9 表格 min-width = 1480px（v452 收窄口径）', r.tblMinW === '1480px', 'minWidth=' + r.tblMinW)

  /* ───────────────────────────────────────── 交互（只开菜单，不点功能按钮） */
  section('P2 交互断言（O1 更多菜单 / 打印菜单 / O5 更多信息 / 列设置默认态只读）')

  // O1 更多 ▾
  const c1 = await p.eval(`window.__clickIn('.ipd-acts', '更多')`)
  await sleep(350)
  const moreMenu = await p.eval(`(function(){
    var m = document.querySelector('.ipd-more-menu');
    if (!m || !window.__vis(m)) return JSON.stringify({ open: false });
    var items = [].slice.call(m.querySelectorAll('.ipd-mi')).map(function(b){
      return { t: ((b.childNodes[0]||{}).textContent||'').trim(), n: ((b.querySelector('.ipd-mi-n')||{}).textContent||'').trim(), disabled: b.disabled === true };
    });
    var heads = [].slice.call(m.querySelectorAll('.ipd-pm-hd')).map(function(h){ return (h.textContent||'').trim() });
    return JSON.stringify({ open: true, items: items, heads: heads });
  })()`)
  const mm = JSON.parse(moreMenu)
  ok('O1 「更多 ▾」可展开', mm.open, c1)
  const moreTexts = (mm.items || []).map(i => (i.t || '').trim())
  ok('O1 更多菜单收录全部搬家项（复制/查看日志/附件/上一条/下一条）',
     ['复制', '查看日志', '附件', '上一条', '下一条'].every(t => moreTexts.includes(t)),
     JSON.stringify(moreTexts))
  ok('O1 「转单为 / 相邻单据」两个分组标题在（搬家的是分组不是按钮）',
     ['转单为', '相邻单据'].every(t => (mm.heads || []).includes(t)), JSON.stringify(mm.heads))
  ok('O1 转单为组三项齐全（采购退货/销售单/调拨单）',
     ['采购退货', '销售单', '调拨单'].every(t => moreTexts.includes(t)))
  const itOf = (t) => ((mm.items || []).find(i => (i.t || '').trim() === t) || {})
  ok('O1 附件项带个数副标题（角标信息随搬家保留）',
     /这张单还没有附件|个，点开管理/.test(itOf('附件').n || ''), JSON.stringify(itOf('附件').n))
  ok('O1 相邻单据带口径副标题（上一条/下一条说明「采购单」口径）',
     /采购单/.test(itOf('上一条').n || '') || /采购单/.test(itOf('下一条').n || ''),
     'prev=' + JSON.stringify(itOf('上一条').n) + ' next=' + JSON.stringify(itOf('下一条').n))
  ok('O1 置灰项带说明（销售单/调拨单 disabled 且副标题解释原因）',
     itOf('销售单').disabled === true && !!itOf('销售单').n && itOf('调拨单').disabled === true && !!itOf('调拨单').n,
     'sales.n=' + JSON.stringify(itOf('销售单').n) + ' transfer.n=' + JSON.stringify(itOf('调拨单').n))
  await p.screenshot(OUT + '/02-更多菜单.png')
  await p.eval(`window.__clickIn('.ipd-acts', '更多')`)  // 收起，避免两个菜单同屏
  await sleep(250)

  // 打印设置菜单
  const c2 = await p.eval(`window.__clickPmCaret('打印')`)
  await sleep(350)
  const pm = JSON.parse(await p.eval(`(function(){
    var pms = [].slice.call(document.querySelectorAll('.ipd-acts .ipd-pm'));
    var box = null;
    for (var i = 0; i < pms.length; i++){
      var m = pms[i].querySelector('.ipd-pm-main');
      if (m && ((m.textContent||'').replace(/\\s+/g,'')) === '打印'){ box = pms[i]; break; }
    }
    var menu = box && box.querySelector('.ipd-pm-menu');
    if (!menu || !window.__vis(menu)) return JSON.stringify({ open: false });
    return JSON.stringify({
      open: true,
      hd: ((menu.querySelector('.ipd-pm-hd')||{}).textContent||'').trim(),
      items: [].slice.call(menu.querySelectorAll('.ipd-mi')).map(function(b){ return ((b.childNodes[0]||{}).textContent||'').trim() })
    });
  })()`))
  ok('打印设置菜单可展开', pm.open, c2)
  ok('打印菜单标题含「打印设置 · 已打印 0 次」', /打印设置\s*·\s*已打印\s*0\s*次/.test(pm.hd || ''), pm.hd)
  ok('打印菜单三项（打印并计数/直接打印/刷新打印次数）',
     ['打印并计数', '直接打印', '刷新打印次数'].every(t => (pm.items || []).includes(t)), JSON.stringify(pm.items))
  await p.screenshot(OUT + '/03-打印设置菜单.png')
  await p.eval(`window.__clickPmCaret('打印')`)
  await sleep(250)

  // O5 更多信息
  const beforeBody = await p.eval(`!!document.querySelector('.ipd-moreinfo-body')`)
  const c3 = await p.eval(`(function(){ var b = document.querySelector('.ipd-moreinfo-tg'); if (!b) return 'no-btn'; b.click(); return 'clicked' })()`)
  await sleep(350)
  const mi = JSON.parse(await p.eval(`(function(){
    var body = document.querySelector('.ipd-moreinfo-body');
    if (!body || !window.__vis(body)) return JSON.stringify({ open: false });
    var labels = [].slice.call(body.querySelectorAll('.ipd-bf .ipd-lb')).map(function(e){ return (e.textContent||'').replace(/\\s+/g,'').trim() });
    return JSON.stringify({ open: true, labels: labels });
  })()`))
  ok('O5 更多信息默认收起（点前无 body）', !beforeBody)
  ok('O5 「更多信息 ▾」可展开', mi.open, c3)
  ok('O5 折叠区收录全部次要字段（供应商类别/预计到货/创建人/审核时间/供应商应付余额/供应商预付余额）',
     ['供应商类别', '预计到货', '创建人', '审核时间', '供应商应付余额', '供应商预付余额'].every(t => (mi.labels || []).includes(t)),
     JSON.stringify(mi.labels))
  await p.screenshot(OUT + '/04-更多信息展开.png')
  await p.eval(`(function(){ var b = document.querySelector('.ipd-moreinfo-tg'); if (b) b.click() })()`)
  await sleep(200)

  // 列设置默认态（只开不点）
  const c4 = await p.eval(`(function(){ var g = document.querySelector('.ipd-plain .col-cfg.gear'); if (!g) return 'no-gear'; g.click(); return 'clicked' })()`)
  await sleep(400)
  const cm = JSON.parse(await p.eval(`(function(){
    var menu = document.querySelector('.col-menu');
    if (!menu || !window.__vis(menu)) return JSON.stringify({ open: false });
    var items = [].slice.call(menu.querySelectorAll('.col-menu-list li')).map(function(li){
      var cb = li.querySelector('input[type=checkbox]');
      return { label: (li.textContent||'').replace(/固定/,'').replace(/\\s+/g,'').trim(), checked: !!(cb && cb.checked), disabled: !!(cb && cb.disabled) };
    });
    return JSON.stringify({ open: true, items: items });
  })()`))
  ok('列设置菜单可展开（齿轮可达）', cm.open, c4)
  const cbOf = (label) => ((cm.items || []).find(i => i.label === label) || {})
  ok('列设置：批次号默认未勾选（def:false 到达界面）', cbOf('批次号').checked === false, JSON.stringify(cbOf('批次号')))
  ok('列设置：到期日默认未勾选（def:false 到达界面）', cbOf('到期日').checked === false, JSON.stringify(cbOf('到期日')))
  ok('列设置：可选列条形码/参考成本价/行备注默认勾选',
     ['条形码', '参考成本价', '行备注'].every(l => cbOf(l).checked === true))
  ok('列设置：core 列 disabled（固定不可勾选）',
     ['商品名称', '单位', '采购价', '订单数量', '订单金额', '已到货', '历史'].every(l => cbOf(l).disabled === true))
  await p.screenshot(OUT + '/05-列设置默认态.png')
  await p.eval(`(function(){ var o = document.querySelector('.col-menu-overlay'); if (o) o.click() })()`)
  await sleep(250)

  /* ───────────────────────────────────────── 零写入 + 控制台 */
  section('P3 零写入自证 + 控制台')
  const reqs = JSON.parse(await p.eval(`JSON.stringify(window.__reqs || [])`))
  const writes = reqs.filter(x => !/^GET /.test(x))
  const seedWrites = writes.filter(x => /^POST .*\/api\/ui\/col-prefs/.test(x))
  const otherWrites = writes.filter(x => !/^POST .*\/api\/ui\/col-prefs/.test(x))
  ok('P3 探针致写 = 0（除应用自动 seed 外无任何 POST/PUT/DELETE）', otherWrites.length === 0,
     'writes=' + JSON.stringify(writes))
  ok('P3 自动 seed 的 col-prefs 写 ≤ 1 次（产品既有行为）', seedWrites.length <= 1, 'n=' + seedWrites.length)
  console.log('  请求清单（' + reqs.length + ' 条）：')
  reqs.forEach(x => console.log('    ' + x))
  console.log('  控制台错误 ' + p.errors.length + ' 条：' + JSON.stringify(p.errors.slice(0, 8)))
  ok('P3 控制台 0 报错', p.errors.length === 0)

  console.log('\n' + '='.repeat(76))
  console.log(`  PASS ${PASS.length} / FAIL ${FAIL.length}`)
  FAIL.forEach(f => console.log('   FAIL: ' + f))
  console.log('='.repeat(76))
  await browser.close()
  process.exit(FAIL.length ? 1 : 0)
}

main().catch(async (e) => {
  console.log('🔴 探针自身异常：' + (e && e.message))
  process.exit(3)
})
