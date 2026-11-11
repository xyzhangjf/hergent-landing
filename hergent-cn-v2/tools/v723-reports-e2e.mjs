/**
 * v723 真机验收 —— 报表平台化（配置驱动报表）在生产前端上跑通。
 *
 * 环境：生产前端 https://hergent.cn（线上压缩产物）+ 生产租户 1 的**只读**报表接口。
 *   · 本探针**只读**：不打任何写接口，不改库，验完只清自己的临时登录态。
 *   · 判据全部落在**用户可见的字面量**上（标题 / 横幅文案 / 合计行 / 空态标题），
 *     不看 class 名、不看接口 200 —— 本项目「接口 200 但界面没生效」已踩过多次。
 *
 * 本轮要证的四件事：
 *   A. 已配置的报表（sales-order）真的出数，且 **5000 行截断要明说**、**合计是全部行的**；
 *   B. 同一个组件切到另一条报表（customer-rank）会整套重载，不会留着上一张的列；
 *   C. 未配置的报表（summary）显示「还没配数据口径」，**不是"没数据"也不是"加载失败"**；
 *   D. v720 的「数据健康自检」不回归。
 *
 * 用法：PROBE_TOKEN=<token> node tools/v723-reports-e2e.mjs
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const TOKEN = process.env.PROBE_TOKEN
const TENANT = process.env.PROBE_TENANT || '1'
const BASE = 'https://hergent.cn'
const SHOT_DIR = process.env.SHOT_DIR || '/tmp/v723-shots'

if (!TOKEN) { console.error('缺 PROBE_TOKEN'); process.exit(2) }
fs.mkdirSync(SHOT_DIR, { recursive: true })

const R = []
const ok = (id, label, cond, got) => R.push({ id, label, ok: !!cond, got: got === undefined ? '' : String(got) })
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

/* 页面内小工具：可见性、取文本、等待 */
const HELPER = `(function(){
  if (window.__t) return;
  window.__t = {
    vis: function(el){ return !!el && el.getBoundingClientRect().width > 0 && getComputedStyle(el).display !== 'none'; },
    txt: function(sel){ var e = document.querySelector(sel); return e ? e.textContent.replace(/\\s+/g,' ').trim() : null; },
    raw: function(sel){ var e = document.querySelector(sel); return e ? e.textContent : null; },
    n: function(sel){ return document.querySelectorAll(sel).length; },
    all: function(sel){ return [].slice.call(document.querySelectorAll(sel)); },
    allTxt: function(sel){ return window.__t.all(sel).map(function(e){ return e.textContent.replace(/\\s+/g,' ').trim() }); },
    setSel: function(sel, v){
      var s = document.querySelector(sel); if (!s) return null;
      var st = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      st.call(s, v); s.dispatchEvent(new Event('change', {bubbles:true})); return s.value;
    },
    setInput: function(sel, v){
      var el = document.querySelector(sel); if (!el) return null;
      var st = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      st.call(el, v); el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true}));
      return el.value;
    },
    clickBtn: function(t){
      var b = window.__t.all('button').filter(function(e){ return window.__t.vis(e) && e.textContent.replace(/\\s+/g,'') === t })[0];
      if (!b) return false; b.click(); return true;
    },
    /* 表格列名（表头），用来证明"切换报表后列换了" */
    heads: function(){ return window.__t.all('table.tbl thead th').map(function(e){ return e.textContent.replace(/\\s+/g,'') }) }
  };
})()`

async function waitFor(page, expr, ms = 30000, step = 300) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    const v = await page.eval(`(function(){ ${HELPER}; try { return !!( ${expr} ) } catch(e){ return false } })()`).catch(() => false)
    if (v) return true
    await sleep(step)
  }
  return false
}

const browser = await launch({ headless: true })
const page = await browser.newPage()
await page.enable()

try {
  /* ---------- 登录态（localStorage 三件套；本前端认 Bearer，不认 cookie） ---------- */
  const boot = await page.addInitScript(`
    localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)});
    localStorage.setItem('hergent_v2_tenant', ${JSON.stringify(TENANT)});
    localStorage.setItem('hergent_v2_user', JSON.stringify({ username:'v723probe', role:'boss', display_name:'v723 验收' }));
  `)

  /* ================= A. sales-order：已配置 + 截断 ================= */
  await page.goto(BASE + '/#/reports/sales-order', 2500)
  const readyA = await waitFor(page, "window.__t.n('.gr-hollow') || window.__t.n('.gr-card') || window.__t.n('.state-error')", 40000)
  ok('A0', '报表页渲染出结果区（卡片/未配置/报错三态之一）', readyA, readyA ? 'ok' : 'timeout')
  await sleep(600)

  const a = await page.eval(`(function(){ ${HELPER};
    return {
      h2: window.__t.txt('.page-hd h2'),
      sub: window.__t.txt('.page-sub'),
      warn: window.__t.txt('.gr-warn'),
      warnVis: window.__t.vis(document.querySelector('.gr-warn')),
      footLb: window.__t.txt('table.tbl tfoot td.ft-lb'),
      kpis: window.__t.allTxt('.kpi-val'),
      kpiLbs: window.__t.allTxt('.kpi-label'),
      rowN: window.__t.n('table.tbl tbody tr'),
      heads: window.__t.heads(),
      secCnt: window.__t.txt('.gr-cnt'),
      err: window.__t.txt('.state-error'),
      hollow: window.__t.txt('.gr-hollow h3')
    };
  })()`)

  ok('A1', '标题 = 销售订单汇总表', a.h2 === '销售订单汇总表', a.h2)
  ok('A2', '没有落进「未配置」或报错态', !a.hollow && !a.err, (a.hollow || a.err || 'clean'))
  ok('A3', '截断横幅可见', a.warnVis === true, a.warnVis)
  ok('A4', '横幅写清「结果超出显示上限」', (a.warn || '').indexOf('结果超出显示上限') >= 0, a.warn)
  ok('A5', '横幅给出全量行数 22,254 与显示上限 5,000',
    (a.warn || '').indexOf('22,254') >= 0 && (a.warn || '').indexOf('5,000') >= 0, a.warn)
  ok('A6', '页头副标题标了「已截断」', (a.sub || '').indexOf('已截断') >= 0, a.sub)
  ok('A7', '表尾合计行写的是「全部 22,254 行」而不是 5000 行',
    (a.footLb || '').indexOf('合计（全部 22,254 行）') >= 0, a.footLb)
  ok('A8', '明细只渲染 5000 行（上限生效）', a.rowN === 5000, a.rowN)
  ok('A9', '概览卡出现销售金额 ¥8,786,107.59（= BI 基准）',
    (a.kpis || []).indexOf('¥8,786,107.59') >= 0, (a.kpis || []).join(' | '))
  ok('A10', '概览卡数量与合计列数量一致（≤4）', (a.kpis || []).length >= 1 && (a.kpis || []).length <= 4, (a.kpis || []).length)
  ok('A11', '表头有「序号」+ 多列（≥4 列）', a.heads.length >= 5 && a.heads[0] === '序号', a.heads.join('/'))

  await page.screenshot(SHOT_DIR + '/v723-a-sales-order.png')

  /* ---- A2. 日期筛选真的绑到参数上：自定义 2026-09-01~09-30 ----
     🔴 为什么用 9 月而不是「本月」：生产库**10 月 0 张销售单**（舟谱数据只到 9 月），
        选「本月」拿到的是 0 行 —— 那是**数据事实**，证明不了筛选生效，反而会
        把「筛选根本没绑上」伪装成通过（0 行也是 0 行）。9 月有 2,343 行 / 112.8 万，
        换成它才能分辨"绑上了"和"没绑上"。 */
  const hasSel = await page.eval(`(function(){ ${HELPER}; return window.__t.n('.gr-acts select') })()`)
  ok('A12', '日期快捷下拉存在（说明后端声明了 date 类筛选）', hasSel >= 1, hasSel)
  if (hasSel >= 1) {
    await page.eval(`(function(){ ${HELPER}; return window.__t.setSel('.gr-acts select', 'custom') })()`)
    await sleep(400)
    await page.eval(`(function(){ ${HELPER};
      var ds = window.__t.all('.gr-date');
      if (ds.length < 2) return 'no-inputs';
      window.__t.setInput('.gr-date', '2026-09-01');
      window.__t.setInput('.gr-acts .gr-date:nth-of-type(1)', '2026-09-01');
      var ds2 = window.__t.all('.gr-date');
      var st = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      st.call(ds2[1], '2026-09-30'); ds2[1].dispatchEvent(new Event('input', {bubbles:true}));
      return ds2[0].value + '~' + ds2[1].value;
    })()`)
    await sleep(300)
    await page.eval(`(function(){ ${HELPER}; return window.__t.clickBtn('刷新') })()`)
    const changed = await waitFor(page, "window.__t.txt('.page-sub') && window.__t.txt('.page-sub').indexOf('2,343') >= 0", 25000)
    await sleep(600)
    const b = await page.eval(`(function(){ ${HELPER};
      return {
        sub: window.__t.txt('.page-sub'),
        footLb: window.__t.txt('table.tbl tfoot td.ft-lb'),
        warnVis: window.__t.vis(document.querySelector('.gr-warn')),
        kpis: window.__t.allTxt('.kpi-val'),
        rowN: window.__t.n('table.tbl tbody tr'),
        empty: window.__t.txt('.state-empty')
      };
    })()`)
    ok('A13', '自定义 9 月区间后副标题 = 共 2,343 行（筛选真的绑上了）', changed, b.sub)
    ok('A14', '截断横幅消失（2,343 < 5,000）', b.warnVis === false, b.warnVis)
    ok('A15', '明细行数 = 2,343（全量都在，没被截）', b.rowN === 2343, b.rowN)
    ok('A16', '表尾合计行数 = 2,343，与副标题同一份 row_count',
      (b.footLb || '').indexOf('合计（全部 2,343 行）') >= 0, b.footLb)
    ok('A17', '金额合计 = ¥1,128,410.51（接口独立复核值）',
      (b.kpis || []).indexOf('¥1,128,410.51') >= 0, (b.kpis || []).join(' | '))
    await page.screenshot(SHOT_DIR + '/v723-b-september.png')
  }

  /* ================= B. 同组件切报表：customer-rank ================= */
  const headsBefore = a.heads.join('/')
  await page.goto(BASE + '/#/reports/customer-rank', 2500)
  const readyB = await waitFor(page, "window.__t.txt('.page-hd h2') === '客户销额排名' && (window.__t.n('.gr-card') || window.__t.n('.gr-hollow'))", 40000)
  await sleep(800)
  const c = await page.eval(`(function(){ ${HELPER};
    return { h2: window.__t.txt('.page-hd h2'), heads: window.__t.heads(), rowN: window.__t.n('table.tbl tbody tr'),
             hollow: window.__t.txt('.gr-hollow h3'), err: window.__t.txt('.state-error'), sub: window.__t.txt('.page-sub') };
  })()`)
  ok('B1', '切到客户销额排名后标题变了', c.h2 === '客户销额排名', c.h2)
  ok('B2', '没有沿用上一张报表的列（表头已换）', c.heads.join('/') !== headsBefore && c.heads.length >= 4, c.heads.join('/'))
  ok('B3', '该报表有数据（不是未配置/报错）', !c.hollow && !c.err && c.rowN > 0, (c.hollow || c.err || ('rows=' + c.rowN)))
  await page.screenshot(SHOT_DIR + '/v723-c-customer-rank.png')

  /* ================= C. 未配置：summary ================= */
  await page.goto(BASE + '/#/reports/summary', 2500)
  const readyC = await waitFor(page, "window.__t.n('.gr-hollow') || window.__t.n('.gr-card') || window.__t.n('.state-error')", 40000)
  await sleep(600)
  const d = await page.eval(`(function(){ ${HELPER};
    return { h2: window.__t.txt('.page-hd h2'), h3: window.__t.txt('.gr-hollow h3'), p: window.__t.txt('.gr-hollow-desc'),
             foot: window.__t.txt('.gr-hollow-foot'), sub: window.__t.txt('.page-sub'),
             tbls: window.__t.n('table.tbl'), err: window.__t.txt('.state-error') };
  })()`)
  ok('C0', '未配置条目渲染出结果区', readyC, readyC ? 'ok' : 'timeout')
  ok('C1', '显式写「这张报表还没有配数据口径」', d.h3 === '这张报表还没有配数据口径', d.h3)
  /* 🔴 这两条是 v723 真机跑出来的**真缺陷**的判据：从「客户销额排名」切过来时，
     title ref 没被重置 ⇒ 未配置卡片里写的是上一张报表的名字。只在"上一张配了、
     下一张没配"的路径上出现，靠肉眼极难发现。 */
  ok('C1a', '页头标题 = 汇总报表（不是上一张的名字）', d.h2 === '汇总报表', d.h2)
  ok('C1b', '未配置说明里的报表名与当前页一致（不是「客户销额排名」）',
    (d.p || '').indexOf('「汇总报表」') >= 0 && (d.p || '').indexOf('客户销额排名') < 0, d.p)
  ok('C2', '明确区分「不是没数据」', (d.p || '').indexOf('不是"没有数据"') >= 0 || (d.p || '').indexOf('不是“没有数据”') >= 0, d.p)
  ok('C3', '副标题 = 报表定义尚未配置', d.sub === '报表定义尚未配置', d.sub)
  ok('C4', '此时**不渲染表格**（不当成空数据）', d.tbls === 0, d.tbls)
  ok('C5', '不是报错态（不能显示加载失败）', !d.err, d.err || 'clean')
  ok('C6', '给出补齐方式（report_definitions）', (d.foot || '').indexOf('report_definitions') >= 0, d.foot)
  await page.screenshot(SHOT_DIR + '/v723-d-not-configured.png')

  /* ================= D. 防回归：data-health ================= */
  await page.goto(BASE + '/#/reports/data-health', 2500)
  const readyD = await waitFor(page, "window.__t.n('.dh-card') > 0 || window.__t.txt('.page-hd h2') === '数据健康自检'", 40000)
  await sleep(600)
  const e = await page.eval(`(function(){ ${HELPER};
    return { h2: window.__t.txt('.page-hd h2'), cards: window.__t.n('.dh-card'), err: window.__t.txt('.state-error') };
  })()`)
  ok('D0', '数据健康自检页渲染', readyD, readyD ? 'ok' : 'timeout')
  ok('D1', '标题 = 数据健康自检', e.h2 === '数据健康自检', e.h2)
  ok('D2', '六张卡都在', e.cards === 6, e.cards)
  ok('D3', '无报错态', !e.err, e.err || 'clean')
  await page.screenshot(SHOT_DIR + '/v723-e-data-health.png')

  /* ================= F. 调拨汇总表：仓名 + 中文状态（v724 修正） ================= */
  await page.goto(BASE + '/#/reports/transfer', 2500)
  const readyF = await waitFor(page, "window.__t.txt('.page-hd h2') === '调拨汇总表' && (window.__t.n('.gr-card') || window.__t.n('.gr-hollow'))", 40000)
  await sleep(700)
  const f = await page.eval(`(function(){ ${HELPER};
    var tr = document.querySelector('table.tbl tbody tr');
    var tds = tr ? [].slice.call(tr.querySelectorAll('td')).map(function(e){ return e.textContent.replace(/\\s+/g,' ').trim() }) : [];
    return { h2: window.__t.txt('.page-hd h2'), heads: window.__t.heads(), cells: tds,
             body: document.querySelector('table.tbl') ? document.querySelector('table.tbl').textContent : '',
             err: window.__t.txt('.state-error'), hollow: window.__t.txt('.gr-hollow h3') };
  })()`)
  ok('F0', '调拨汇总表渲染', readyF, readyF ? 'ok' : 'timeout')
  ok('F1', '标题 = 调拨汇总表', f.h2 === '调拨汇总表', f.h2)
  ok('F2', '表头有调出仓/调入仓',
    (f.heads || []).indexOf('调出仓') >= 0 && (f.heads || []).indexOf('调入仓') >= 0,
    (f.heads || []).join('/'))
  ok('F3', '整表没有英文状态值 draft/pending/approved 残留',
    ['draft', 'pending', 'approved', 'completed', 'cancelled'].every(function (w) { return (f.body || '').indexOf(w) < 0 }),
    'ok')
  /* ⚠️ 列下标要按 tbody 的 td 数（含「序号」列）：
     0 序号 · 1 单号 · 2 日期 · 3 商品 · 4 调出仓 · 5 调入仓 · 6 数量 · 7 装卸费 · 8 状态
     第一版写成 slice(3,5) 取到的是「商品/调出仓」——**判据错位仍然会 PASS**（空商品显示「—」），
     这就是"断言写错比代码错更难发现"的典型，已按接口返回值逐个校正。 */
  ok('F4', '调出仓/调入仓显示的是仓库名称而不是数字',
    (function () {
      const c = f.cells || []
      const a = c[4], b = c[5]
      const notNum = (x) => !!x && x !== '—' && !/^\d+$/.test(x)
      return notNum(a) && notNum(b)
    })(), (f.cells || []).slice(4, 6).join('→'))
  ok('F5', '状态列显示中文（草稿/已审核…）',
    (f.cells || []).some(function (c) { return ['草稿', '待审核', '已审核', '已确认', '已完成', '已作废'].indexOf(c) >= 0 }),
    (f.cells || []).slice(-1)[0])
  await page.screenshot(SHOT_DIR + '/v723-f-transfer.png')

  /* ================= E. 控制台零错误 ================= */
  const errs = (page.errors || []).filter(x => x.indexOf('favicon') < 0)
  ok('E1', '控制台 0 错误', errs.length === 0, errs.slice(0, 4).join(' ǀ '))

  await page.removeInitScript(boot)
} catch (ev) {
  ok('Z9', '探针自身异常', false, ev && ev.message)
} finally {
  await browser.close()
}

/* ---------- 汇总 ---------- */
const pass = R.filter(r => r.ok).length
const fail = R.length - pass
console.log('\n===== v723 报表平台化 真机验收 =====')
for (const r of R) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.id.padEnd(4)} ${r.label}${r.got ? '   [' + r.got + ']' : ''}`)
console.log(`\n合计 ${R.length} 项：PASS ${pass} / FAIL ${fail}`)
console.log('截图目录：' + SHOT_DIR)
process.exit(fail ? 1 : 0)
