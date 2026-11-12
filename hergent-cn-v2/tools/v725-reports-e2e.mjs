/**
 * v725 真机验收 —— 21 条报表全配 + 调拨合并 + 报表设计器
 *
 * 环境：生产前端 https://hergent.cn（线上压缩产物）+ 生产租户 1 的只读接口。
 *   · 本探针**只读**：不点保存、不打写接口。设计器只做「选中 + 试跑」。
 *   · 判据全部落在**用户可见的字面量**上（标题 / 横幅 / 合计行 / 状态文案），
 *     不看接口 200 —— 本项目「接口 200 但界面没生效」踩过多次（v697/v723）。
 *
 * 要证的四件事：
 *   A. 29 条报表**逐条**都能渲染，且各自落在「有数据 / 空表 / 本产品未启用」三态之一，
 *      没有一条是报错或白屏；
 *   B. 列类型（fieldtype）真的生效：金额带 ¥、百分比带 %、数字右对齐 —— 这是 v725
 *      从 ERPNext 借来的那套，如果前端没跟上，界面上会"看着正常但格式全错"；
 *   C. 调拨合并（transfer）两套入口都在，且舟谱那批的调出仓写「未记录」；
 *   D. 报表设计器：能列出清单、能载入 SQL、能试跑出结果。
 *
 * 用法：PROBE_TOKEN=<token> node tools/v725-reports-e2e.mjs
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const TOKEN = process.env.PROBE_TOKEN
const TENANT = process.env.PROBE_TENANT || '1'
const BASE = 'https://hergent.cn'
const SHOT_DIR = process.env.SHOT_DIR || '/tmp/v725-shots'

if (!TOKEN) { console.error('缺 PROBE_TOKEN'); process.exit(2) }
fs.mkdirSync(SHOT_DIR, { recursive: true })

const R = []
const ok = (id, label, cond, got) => R.push({ id, label, ok: !!cond, got: got === undefined ? '' : String(got) })
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const HELPER = `(function(){
  if (window.__t) return;
  window.__t = {
    vis: function(el){ return !!el && el.getBoundingClientRect().width > 0 && getComputedStyle(el).display !== 'none'; },
    txt: function(sel){ var e = document.querySelector(sel); return e ? e.textContent.replace(/\\s+/g,' ').trim() : null; },
    n: function(sel){ return document.querySelectorAll(sel).length; },
    all: function(sel){ return [].slice.call(document.querySelectorAll(sel)); },
    allTxt: function(sel){ return window.__t.all(sel).map(function(e){ return e.textContent.replace(/\\s+/g,' ').trim() }); },
    clickBtn: function(t){
      var b = window.__t.all('button').filter(function(e){ return window.__t.vis(e) && e.textContent.replace(/\\s+/g,'') === t })[0];
      if (!b) return false; b.click(); return true;
    },
    heads: function(){ return window.__t.all('table.tbl thead th').map(function(e){ return e.textContent.replace(/\\s+/g,'') }) },
    /* 某列第一行的文本（按表头名找列序） */
    firstCell: function(headName){
      var hs = window.__t.all('table.tbl thead th').map(function(e){ return e.textContent.replace(/\\s+/g,'') });
      var i = hs.indexOf(headName); if (i < 0) return null;
      var tr = document.querySelector('table.tbl tbody tr'); if (!tr) return null;
      var tds = tr.querySelectorAll('td'); return tds[i] ? tds[i].textContent.trim() : null;
    },
    /* 某列表头与第一行单元格的对齐方式 */
    alignOf: function(headName){
      var hs = window.__t.all('table.tbl thead th').map(function(e){ return e.textContent.replace(/\\s+/g,'') });
      var i = hs.indexOf(headName); if (i < 0) return null;
      var tr = document.querySelector('table.tbl tbody tr'); if (!tr) return null;
      var tds = tr.querySelectorAll('td'); if (!tds[i]) return null;
      return getComputedStyle(tds[i]).textAlign;
    }
  };
})()`

async function waitFor(page, expr, ms = 45000, step = 300) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    const v = await page.eval(`(function(){ ${HELPER}; try { return !!( ${expr} ) } catch(e){ return false } })()`).catch(() => false)
    if (v) return true
    await sleep(step)
  }
  return false
}

/* 29 条报表：路径 → 期望标题 + 期望态
   'data' = 有数据行；'empty' = 空表（诚实空态）；'off' = 本产品未启用的模块 */
const SPEC = [
  ['/reports/sales-order', '销售订单汇总表', 'data'],
  ['/reports/purchase', '采购汇总表', 'data'],
  ['/reports/transfer', '调拨汇总表', 'data'],
  ['/reports/other-inout', '其他出入库汇总表', 'data'],
  ['/reports/summary', '汇总报表', 'data'],
  ['/reports/ar-summary', '应收账款汇总表', 'data'],
  ['/reports/other-receivable', '其他应收汇总表', 'data'],
  ['/reports/fee-summary', '费用单汇总表', 'empty'],
  ['/reports/income-summary', '收入汇总表', 'empty'],
  ['/reports/account-flow', '账户收支明细', 'data'],
  ['/reports/online-receipt', '线上收款流水', 'data'],
  ['/reports/receipt-detail', '收款明细表', 'empty'],
  ['/reports/payment-detail', '付款明细表', 'empty'],
  ['/reports/presale-goods', '预订货品汇总表', 'data'],
  ['/reports/presale-orders', '预订货单明细表', 'data'],
  ['/reports/fee-usage', '费用使用记录', 'empty'],
  ['/reports/material-data', '物料数据汇总', 'off'],
  ['/reports/material-usage', '物料使用汇总', 'off'],
  ['/reports/attendance', '考勤统计', 'empty'],
  ['/reports/visit-log', '拜访记录', 'data'],
  ['/reports/visit-achv', '拜访达成', 'data'],
  /* 🔴 v855（W0/T16，§4.5）：「库存上报分析」已下线，不再参与逐页渲染巡检。 */
  ['/reports/company-profit', '企业经营利润', 'data'],
  ['/reports/customer-profit', '客户利润概览', 'data'],
  ['/reports/customer-profit-analysis', '客户利润分析', 'data'],
  ['/reports/staff-profit', '员工利润分析', 'data'],
  ['/reports/goods-sales', '商品销售分析', 'data'],
  ['/reports/customer-rank', '客户销额排名', 'data'],
  /* 🔴 v855（W0/T16，§4.5）：「个性化报表」已下线，不再参与逐页渲染巡检。 */
]

const browser = await launch({ headless: true })
const page = await browser.newPage()
await page.enable()

try {
  const boot = await page.addInitScript(`
    localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)});
    localStorage.setItem('hergent_v2_tenant', ${JSON.stringify(TENANT)});
    localStorage.setItem('hergent_v2_user', JSON.stringify({ username:'v725probe', role:'boss', display_name:'v725 验收' }));
  `)

  /* ================= A. 29 条逐页 ================= */
  let nOk = 0
  for (const [path, title, expect] of SPEC) {
    const id = 'A:' + path.split('/').pop()
    await page.goto(BASE + '/#' + path, 1500)
    const ready = await waitFor(page, "window.__t.n('.gr-card') || window.__t.n('.gr-hollow') || window.__t.n('.state-error')", 45000)
    if (!ready) { ok(id, path + ' 渲染', false, 'timeout'); continue }
    await sleep(250)

    const s = await page.eval(`(function(){ ${HELPER};
      return {
        h2: window.__t.txt('.page-hd h2'),
        err: window.__t.txt('.state-error'),
        hollow: window.__t.txt('.gr-hollow h3'),
        reason: window.__t.txt('.gr-hollow-desc'),
        rows: window.__t.n('table.tbl tbody tr'),
        empty: window.__t.txt('.state-empty'),
        heads: window.__t.ns ? 0 : window.__t.heads().length
      };
    })()`)

    const bad = []
    if (s.err) bad.push('报错:' + s.err.slice(0, 40))
    if (s.h2 !== title) bad.push('标题是「' + s.h2 + '」不是「' + title + '」')

    if (expect === 'off') {
      if (!s.hollow || s.hollow.indexOf('本产品还没有这个模块') < 0) bad.push('未显示未启用态（' + s.hollow + '）')
      if (!s.reason) bad.push('未启用但没有原因')
    } else if (expect === 'empty') {
      if (s.rows > 0) bad.push('期望空表却出了 ' + s.rows + ' 行')
      else if (!s.empty) bad.push('空表但没有空态文案')
    } else {
      if (s.rows === 0 && !s.empty) bad.push('既没行也没空态文案')
    }
    ok(id, path + ' → ' + expect, bad.length === 0, bad.join('; ') || (s.rows + '行'))
    if (bad.length === 0) nOk++
  }
  ok('A0', '27 条报表全部渲染正确（v855 下线 2 条后）', nOk === SPEC.length, nOk + '/' + SPEC.length)

  /* ================= B. fieldtype 真的生效 ================= */
  await page.goto(BASE + '/#/reports/sales-order', 2000)
  await waitFor(page, "window.__t.n('table.tbl tbody tr') > 0", 45000)
  await sleep(400)
  const b1 = await page.eval(`(function(){ ${HELPER};
    return {
      amt: window.__t.firstCell('金额'),
      qty: window.__t.firstCell('数量'),
      amtAlign: window.__t.alignOf('金额'),
      dateCell: window.__t.firstCell('日期'),
      heads: window.__t.heads(),
      foot: window.__t.txt('table.tbl tfoot td.ft-lb'),
      kpi: window.__t.allTxt('.kpi-val')
    };
  })()`)
  ok('B1', '金额列带 ¥ 与两位小数（Currency 生效）', /^¥[\d,]+\.\d{2}$/.test(b1.amt || ''), b1.amt)
  ok('B2', '金额列右对齐', b1.amtAlign === 'right', b1.amtAlign)
  ok('B3', '日期列是 YYYY-MM-DD（不带时分秒）', /^\d{4}-\d{2}-\d{2}$/.test(b1.dateCell || ''), b1.dateCell)
  ok('B4', '表头含「仓库」「金额」，不含英文状态列', b1.heads.indexOf('仓库') >= 0 && b1.heads.indexOf('状态') < 0, b1.heads.join('/'))
  ok('B5', '合计行写「全部 22,254 行」', (b1.foot || '').indexOf('22,254') >= 0, b1.foot)
  ok('B6', '概览卡出现 ¥8,786,107.59', (b1.kpi || []).some(x => x.indexOf('8,786,107.59') >= 0), (b1.kpi || []).join('|'))
  await page.screenshot(SHOT_DIR + '/v725-sales-order.png')

  /* 百分比：毛利率带 %，且不是 6299% 那种荒唐值 */
  await page.goto(BASE + '/#/reports/customer-profit', 2000)
  await waitFor(page, "window.__t.n('table.tbl tbody tr') > 0", 45000)
  await sleep(400)
  const b2 = await page.eval(`(function(){ ${HELPER};
    return {
      mp: window.__t.firstCell('毛利率'),
      kpiLbs: window.__t.allTxt('.kpi-label'),
      kpiVals: window.__t.allTxt('.kpi-val'),
      heads: window.__t.heads()
    };
  })()`)
  ok('B7', '毛利率列带 %', /%$/.test(b2.mp || ''), b2.mp)
  ok('B8', '首行毛利率在 -100%~100%（不是求和的荒唐值）',
    (function () { const n = parseFloat(String(b2.mp || '').replace('%', '')); return isFinite(n) && n > -100 && n < 100 })(), b2.mp)
  ok('B9', '概览卡把「毛利」放上去了（不只看成本）',
    (b2.kpiLbs || []).some(x => x.indexOf('毛利') >= 0), (b2.kpiLbs || []).join('|'))
  await page.screenshot(SHOT_DIR + '/v725-customer-profit.png')

  /* ================= C. 调拨合并 ================= */
  await page.goto(BASE + '/#/reports/transfer', 2000)
  await waitFor(page, "window.__t.n('table.tbl tbody tr') > 0", 45000)
  await sleep(400)
  const c1 = await page.eval(`(function(){ ${HELPER};
    var hs = window.__t.heads();
    var iSrc = hs.indexOf('来源'), iFrom = hs.indexOf('调出仓');
    var srcs = [], froms = [];
    window.__t.all('table.tbl tbody tr').forEach(function(tr){
      var td = tr.querySelectorAll('td');
      if (iSrc >= 0 && td[iSrc]) srcs.push(td[iSrc].textContent.trim());
      if (iFrom >= 0 && td[iFrom]) froms.push(td[iFrom].textContent.trim());
    });
    return { heads: hs, rows: srcs.length, srcSet: srcs.filter(function(v,i,a){return a.indexOf(v)===i}),
             uniqFrom: froms.filter(function(v,i,a){return a.indexOf(v)===i}).slice(0,6) };
  })()`)
  ok('C1', '调拨合并后出现「来源」列', c1.heads.indexOf('来源') >= 0, c1.heads.join('/'))
  ok('C2', '两个来源都在（调拨单 / 舟谱导入）', c1.srcSet.length === 2, c1.srcSet.join('+'))
  ok('C3', '有大把舟谱导入的行（不是只有 1 张模块单）', c1.rows > 1000, c1.rows)
  ok('C4', '「调出仓」出现「未记录」（不拿仓号冒充）', c1.uniqFrom.indexOf('未记录') >= 0, c1.uniqFrom.join('/'))

  /* C5 专治「日期被压成两行」（v658 修的视觉缺陷）。
     判据分两层：① 计算样式 white-space=nowrap（防以后有人把 inline style 拿掉）；
     ② 实测单元格的**内容高度** ≤ 单行行高 ×1.3。
     🔴 第一版判据漏了减 padding：拿 getBoundingClientRect().height 直接比 lineHeight，
        上下各 6px 的 padding 就被当成「第二行」，40 行全报折行，而截图里明明是一行
        —— 判据假 FAIL 比不判更坏，它会让人去改没坏的代码。 */
  const c5 = await page.eval(`(function(){ ${HELPER};
    var hs = window.__t.heads();
    var iDate = hs.indexOf('日期');
    if (iDate < 0) return { skip: true, heads: hs };
    var trs = window.__t.all('table.tbl tbody tr').slice(0, 40);
    var wrapped = 0, wsBad = 0, sample = [], lh = 0, pad = 0;
    trs.forEach(function(tr){
      var td = tr.querySelectorAll('td')[iDate];
      if (!td) return;
      var cs = getComputedStyle(td);
      lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5 || 18;
      pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      if (cs.whiteSpace !== 'nowrap') wsBad++;
      var inner = td.getBoundingClientRect().height - pad;
      if (inner > lh * 1.3) {
        wrapped++; if (sample.length < 3) sample.push(td.textContent.trim());
      }
    });
    return { skip: false, n: trs.length, wrapped: wrapped, wsBad: wsBad, sample: sample,
             lh: lh, pad: pad };
  })()`)
  ok('C5', '日期列不换行（不再被压成 2026-09-\\n23）',
    !c5.skip && c5.wrapped === 0 && c5.wsBad === 0,
    c5.skip ? '无日期列'
      : ('折行 ' + c5.wrapped + ' 行、white-space 非 nowrap ' + c5.wsBad + ' 处、行高 ' +
         (c5.lh || 0).toFixed(1) + 'px 内边距 ' + (c5.pad || 0) + 'px ' + (c5.sample || []).join('|')))

  await page.screenshot(SHOT_DIR + '/v725-transfer-merged.png')

  /* ================= D. 未启用态 ================= */
  await page.goto(BASE + '/#/reports/material-data', 2000)
  await waitFor(page, "window.__t.n('.gr-hollow')", 30000)
  await sleep(300)
  const d1 = await page.eval(`(function(){ ${HELPER};
    return { h3: window.__t.txt('.gr-hollow h3'), desc: window.__t.txt('.gr-hollow-desc'),
             tbl: window.__t.n('table.tbl'), sub: window.__t.txt('.page-sub') };
  })()`)
  ok('D1', '未启用页写「本产品还没有这个模块」', d1.h3 === '本产品还没有这个模块', d1.h3)
  ok('D2', '未启用页给出具体原因（不是一句空话）', (d1.desc || '').length > 10, (d1.desc || '').slice(0, 40))
  ok('D3', '未启用页不渲染空表格', d1.tbl === 0, d1.tbl)
  ok('D4', '未启用页副标题不写「还没配口径」', (d1.sub || '').indexOf('未配置') < 0, d1.sub)
  await page.screenshot(SHOT_DIR + '/v725-material-unavailable.png')

  /* ================= E. 报表设计器 ================= */
  await page.goto(BASE + '/#/reports/builder', 2500)
  const readyE = await waitFor(page, "window.__t.n('.rb-item') > 0", 40000)
  ok('E0', '设计器渲染出报表清单', readyE, readyE ? 'ok' : 'timeout')

  const e1 = await page.eval(`(function(){ ${HELPER};
    return { n: window.__t.n('.rb-item'), first: window.__t.txt('.rb-item .rb-item-t') };
  })()`)
  /* 🔴 v855：这一项读的是 `reportEngineApi.defs()`（**后端报表定义**），与前端 REPORT_PAGES
     下线动作无关 ⇒ 仍应列出 28 张（过滤 personal 后）。别顺着前端 27 条把它改成 26。 */
  ok('E1', '报表设计器清单列出 28 张（后端 defs，与前端下线无关）', e1.n === 28, e1.n)

  /* 点开「销售订单汇总表» 拿 SQL */
  await page.eval(`(function(){ ${HELPER};
    var b = window.__t.all('.rb-item').filter(function(e){ return e.textContent.indexOf('销售订单汇总表') >= 0 })[0];
    if (b) b.click(); return !!b;
  })()`)
  const gotSql = await waitFor(page, "document.querySelector('.rb-sql') && document.querySelector('.rb-sql').value.length > 20", 25000)
  ok('E2', '选中后载入了 SQL 原文', gotSql, gotSql ? 'ok' : 'timeout')

  const e3 = await page.eval(`(function(){ ${HELPER};
    var ta = document.querySelector('.rb-sql');
    return {
      sqlHead: ta ? ta.value.slice(0, 30) : '',
      cols: window.__t.n('.rb-col:not(.rb-col-hd)'),
      title: (document.querySelector('.rb-grid2 .rb-in') || {}).value || '',
      badge: window.__t.txt('.rb-badge')
    };
  })()`)
  ok('E3', 'SQL 是 SELECT 开头', (e3.sqlHead || '').toUpperCase().indexOf('SELECT') === 0, e3.sqlHead)
  ok('E4', '列定义表格渲染出 7 行', e3.cols === 7, e3.cols)
  ok('E5', '内置报表标「系统内置」', (e3.badge || '').indexOf('系统内置') >= 0, e3.badge)

  /* 试跑 */
  const clicked = await page.eval(`(function(){ ${HELPER}; return window.__t.clickBtn('试跑') })()`)
  ok('E6', '点得到「试跑」按钮', clicked === true, clicked)
  const ran = await waitFor(page, "window.__t.n('.rb-sec .tbl tbody tr') > 0 || window.__t.n('.rb-err')", 60000)
  ok('E7', '试跑产出结果或明确报错（不是一直转）', ran, ran ? 'ok' : 'timeout')
  await sleep(600)
  const e8 = await page.eval(`(function(){ ${HELPER};
    return { rows: window.__t.n('.rb-sec .tbl tbody tr'), err: window.__t.txt('.rb-err p'),
             note: window.__t.txt('.rb-sec-note') };
  })()`)
  ok('E8', '试跑未报错', !e8.err, e8.err)
  ok('E9', '试跑结果表有行', e8.rows > 0, e8.rows)
  await page.screenshot(SHOT_DIR + '/v725-builder.png')

  /* ================= F. 控制台零错误 ================= */
  const errs = (page.errors || []).filter(x => x.indexOf('favicon') < 0)
  ok('F1', '控制台 0 错误', errs.length === 0, errs.slice(0, 4).join(' ǀ '))

  await page.removeInitScript(boot)
} catch (ev) {
  ok('Z9', '探针自身异常', false, ev && ev.message)
} finally {
  await browser.close()
}

const pass = R.filter(r => r.ok).length
const fail = R.length - pass
console.log('\n===== v725 真机验收 =====')
for (const r of R) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.id.padEnd(24)} ${r.label}${r.got ? '   [' + r.got + ']' : ''}`)
console.log(`\n合计 ${R.length} 项：PASS ${pass} / FAIL ${fail}`)
console.log('截图目录：' + SHOT_DIR)
process.exit(fail ? 1 : 0)
