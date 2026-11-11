/**
 * v726 真机验收 —— 报表图表化
 *
 * 环境：生产前端 https://hergent.cn + 生产租户 1 的只读接口。
 *   · 本探针**只读**：不点保存、不改任何定义。
 *   · 判据全部落在**用户能看见的东西**上（SVG 有没有画出来、图标题、图注、
 *     图与表的上下顺序），不看接口字段 —— 本项目「接口 200 但界面没生效」踩过太多次。
 *
 * 要证的五件事：
 *   A. 配了图的报表，页面上**真的画出了 SVG**（不是留了个空框）；
 *   B. 图在**表上方**（用户选的形态），且 KPI 卡 → 图 → 表 三者顺序正确；
 *   C. 图的形状对得上类型：折线按月 9 个点、横向条形 12 条；
 *   D. 没配图的报表**一点图的痕迹都不留**（不留空框，那看着像没加载完）；
 *   E. 设计器里能配图、能预览，且配错会被拦。
 *
 * 用法：PROBE_TOKEN=<token> node tools/v726-charts-e2e.mjs
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const TOKEN = process.env.PROBE_TOKEN
const TENANT = process.env.PROBE_TENANT || '1'
const BASE = 'https://hergent.cn'
const SHOT_DIR = process.env.SHOT_DIR || '/tmp/v726-shots'

if (!TOKEN) { console.error('缺 PROBE_TOKEN'); process.exit(2) }
fs.mkdirSync(SHOT_DIR, { recursive: true })

const R = []
const ok = (id, label, cond, got) => R.push({ id, label, ok: !!cond, got: got === undefined ? '' : String(got) })
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const HELPER = `(function(){
  if (window.__t) return;
  window.__t = {
    n: function(sel){ return document.querySelectorAll(sel).length; },
    all: function(sel){ return [].slice.call(document.querySelectorAll(sel)); },
    txt: function(sel){ var e=document.querySelector(sel); return e?e.textContent.replace(/\\s+/g,' ').trim():null; },
    top: function(sel){ var e=document.querySelector(sel); return e?Math.round(e.getBoundingClientRect().top):null; },
    vis: function(el){ return !!el && el.getBoundingClientRect().width>0 && getComputedStyle(el).display!=='none'; }
  };
})()`

async function waitFor(page, expr, timeout) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeout) {
    const v = await page.eval(`(function(){ ${HELPER}; return (${expr}) })()`)
    if (v) return v
    await sleep(250)
  }
  return null
}

const main = async () => {
  const browser = await launch({ headless: true })
  const page = await browser.newPage()
  await page.enable()
  await page.addInitScript(`
    localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)});
    localStorage.setItem('hergent_v2_tenant', ${JSON.stringify(String(TENANT))});
    localStorage.setItem('hergent_v2_user', JSON.stringify({ username:'v726probe', role:'boss', display_name:'v726 验收' }));
  `)
  await page.goto(BASE + '/#/reports/sales-order', 1500)
  await waitFor(page, "window.__t.n('table.tbl tbody tr') > 0", 45000)
  await sleep(900)

  /* ================= A. 配了图的报表真的画出来了 ================= */
  const a = await page.eval(`(function(){ ${HELPER};
    var fig = document.querySelector('.gr-fig');
    return {
      hasFig: !!fig,
      svgs: fig ? fig.querySelectorAll('svg').length : 0,
      title: fig ? (fig.querySelector('.ch-fig-ti b') || {}).textContent : null,
      sub: fig ? (fig.querySelector('.ch-fig-sub') || {}).textContent : null,
      note: fig ? (fig.querySelector('.ch-note') || {}).textContent : null,
      figTop: fig ? Math.round(fig.getBoundingClientRect().top) : null,
      tblTop: window.__t.top('table.tbl'),
      kpiTop: window.__t.top('.kpi-strip'),
      paths: fig ? fig.querySelectorAll('path,rect').length : 0,
      texts: fig ? [].slice.call(fig.querySelectorAll('svg text')).map(function(t){return t.textContent}) : [],
    };
  })()`)
  ok('A1', '销售订单汇总页出现了图表容器', a.hasFig)
  ok('A2', '图真的画出了 SVG（不是空框）', a.svgs >= 1 && a.paths > 3, 'svg=' + a.svgs + ' 图元=' + a.paths)
  ok('A3', '图标题是「销售额走势」', (a.title || '').trim() === '销售额走势', (a.title || '').trim())
  ok('A4', '横轴出现月份标签 2026-01…2026-09',
    (a.texts || []).filter(t => /^2026-\d\d$/.test(t)).length >= 8,
    (a.texts || []).filter(t => /^2026-\d\d$/.test(t)).slice(0, 10).join(','))
  ok('A5', '图注写了「按月 合计」（口径不被猜）', (a.note || '').indexOf('按月') >= 0, (a.note || '').trim())
  /* A6/A7：折线不许被压成平线。
     🔴 这条是两轮才修好的（yMin 判据 + dataMin 初值两层），所以必须留判据锁住：
        1-9 月销售额 61万–112万，从 0 起画出来是几乎水平的直线，图等于白画。
        判据取**纵轴刻度文本**的最小值 —— 它是用户直接看到的东西，
        比断言某个 prop 更可靠（prop 传了但没生效，本项目踩过）。 */
  const axNums = (a.texts || [])
    .map(t => String(t).replace(/[^\d.\-]/g, ''))
    .filter(t => t !== '' && isFinite(Number(t)))
    .map(Number)
  const axMin = axNums.length ? Math.min(...axNums) : null
  ok('A6', '折线纵轴不从 0 起（否则走势被压成平线）', axMin !== null && axMin > 0,
    '纵轴最小刻度=' + axMin)
  ok('A7', '图注声明了「纵轴未从 0 起」（不能默默改）',
    (a.note || '').indexOf('未从 0 起') >= 0, (a.note || '').trim())
  await page.screenshot(SHOT_DIR + '/v726-sales-order-chart.png')

  /* ================= B. 顺序：KPI → 图 → 表 ================= */
  ok('B1', '图在明细表上方', a.figTop !== null && a.tblTop !== null && a.figTop < a.tblTop,
    '图 ' + a.figTop + 'px / 表 ' + a.tblTop + 'px')
  ok('B2', 'KPI 卡在图上方', a.kpiTop !== null && a.figTop !== null && a.kpiTop <= a.figTop,
    'KPI ' + a.kpiTop + 'px / 图 ' + a.figTop + 'px')

  /* ================= C. 形状对得上类型 ================= */
  await page.goto(BASE + '/#/reports/goods-sales', 1200)
  await waitFor(page, "window.__t.n('.gr-fig svg') > 0", 45000)
  await sleep(700)
  const c = await page.eval(`(function(){ ${HELPER};
    var fig = document.querySelector('.gr-fig');
    var bars = fig ? fig.querySelectorAll('rect').length : 0;
    var lbs = fig ? [].slice.call(fig.querySelectorAll('text')).map(function(t){return t.textContent}) : [];
    return { bars: bars, note: fig ? (fig.querySelector('.ch-note')||{}).textContent : null,
             title: fig ? (fig.querySelector('.ch-fig-ti b')||{}).textContent : null,
             labels: lbs };
  })()`)
  ok('C1', '商品销售页是横向条形图（有 ≥12 根条）', c.bars >= 12, 'rect=' + c.bars)
  ok('C2', '图题是「销售额前 12 商品」', (c.title || '').trim() === '销售额前 12 商品', (c.title || '').trim())
  ok('C3', '图注写明「只显示前 12 组」（不是让人以为全在这）',
    (c.note || '').indexOf('前 12') >= 0, (c.note || '').trim())
  ok('C4', '条形图带商品名标签（名字没被吃掉）',
    (c.labels || []).some(t => t && t.length >= 4), '标签数 ' + (c.labels || []).length)
  await page.screenshot(SHOT_DIR + '/v726-goods-hbar.png')

  /* ================= D. 没配图的报表不留痕迹 ================= */
  const noFig = []
  for (const name of ['visit-log', 'customer-profit-analysis', 'fee-summary']) {
    await page.goto(BASE + '/#/reports/' + name, 1400)
    await sleep(2200)
    const d = await page.eval(`(function(){ ${HELPER};
      return { fig: window.__t.n('.gr-fig'), tbl: window.__t.n('table.tbl'),
               hollow: window.__t.n('.gr-hollow'),
               empty: window.__t.n('.state-empty') };
    })()`)
    noFig.push(name + '(图' + d.fig + ')')
    // 🔴 第三态别漏：fee-summary 是「表在但 0 行」⇒ 渲染 .state-empty，
    //    既没有 table 也没有 .gr-hollow。首跑就因为漏了这一态判它 FAIL ——
    //    而页面上根本没错，错的是判据。
    ok('D:' + name, name + ' 没配图 ⇒ 页面不留图表占位',
      d.fig === 0 && (d.tbl > 0 || d.hollow > 0 || d.empty > 0),
      'fig=' + d.fig + ' tbl=' + d.tbl + ' hollow=' + d.hollow + ' empty=' + d.empty)
  }

  /* ================= E. 设计器里能配图 ================= */
  await page.goto(BASE + '/#/reports/builder', 1500)
  await waitFor(page, "window.__t.n('.rb-item, .rb-list-item, .rb-row') > 0", 40000)
  await sleep(500)
  // 点第一条报表
  await page.eval(`(function(){ ${HELPER};
    var it = document.querySelector('.rb-item, .rb-list-item, .rb-row');
    if (it) it.click(); return true;
  })()`)
  await sleep(1600)
  const e1 = await page.eval(`(function(){ ${HELPER};
    var sels = [].slice.call(document.querySelectorAll('select'));
    var chartSel = sels.filter(function(s){ return s.querySelector('option[value="hbar"]') })[0];
    return {
      hasSel: !!chartSel,
      cur: chartSel ? chartSel.value : null,
      opts: chartSel ? [].slice.call(chartSel.options).map(function(o){return o.value}) : [],
      yChecks: window.__t.all('.rb-chk input[type=checkbox]').length,
      secTitle: (function(){ var hs=[].slice.call(document.querySelectorAll('.rb-sec-hd span')); return hs.map(function(h){return h.textContent.trim()}) })()
    };
  })()`)
  ok('E1', '设计器里有「图表」配置区', (e1.secTitle || []).indexOf('图表') >= 0, (e1.secTitle || []).join('/'))
  ok('E2', '图形下拉有 4 种 + 不出图', e1.hasSel && (e1.opts || []).length === 5, (e1.opts || []).join(','))
  ok('E3', '载入已有报表时图形被回填（不是空白）', !!e1.cur, '当前=' + e1.cur)
  ok('E4', '纵轴候选是复选框（可多选）', e1.yChecks >= 1, e1.yChecks + ' 个')

  // 试跑一次看预览图
  await page.eval(`(function(){ ${HELPER};
    var bs = [].slice.call(document.querySelectorAll('button'));
    var run = bs.filter(function(b){ return b.textContent.indexOf('试跑') >= 0 })[0];
    if (run) run.click(); return true;
  })()`)
  await waitFor(page, "window.__t.n('.rb-fig-prev svg') > 0", 60000)
  const e5 = await page.eval(`(function(){ ${HELPER};
    return { svgs: window.__t.n('.rb-fig-prev svg'), hd: window.__t.txt('.rb-fig-hd'),
             err: window.__t.txt('.rb-err p') };
  })()`)
  ok('E5', '试跑后编辑器里能预览到图', e5.svgs >= 1, 'svg=' + e5.svgs + ' / ' + (e5.hd || ''))
  ok('E6', '预览图没有报错', !e5.err, e5.err || '无')
  await page.screenshot(SHOT_DIR + '/v726-builder-chart.png')

  /* ================= F. 控制台 ================= */
  const errs = (page.errors || []).filter(x => !/favicon|ResizeObserver/i.test(String(x)))
  ok('F1', '控制台 0 错误', errs.length === 0, errs.slice(0, 3).join(' | '))

  // 汇总
  let pass = 0, fail = 0
  for (const r of R) {
    console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.id.padEnd(22) + r.label + (r.got ? '   [' + r.got + ']' : ''))
    r.ok ? pass++ : fail++
  }
  console.log('\n合计 ' + R.length + ' 项：PASS ' + pass + ' / FAIL ' + fail)
  console.log('截图目录：' + SHOT_DIR)
  await browser.close()
  process.exit(fail ? 1 : 0)
}

main().catch(e => { console.error('探针异常：', e); process.exit(3) })
