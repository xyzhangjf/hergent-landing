// v814 视觉与布局验证：汇总页「选择日期」→「选择期次」
// 用真实 summary.wxss + app.wxss 变量渲染，并用元素几何量测证明：
//   ① 长期次名不会把「一键复制表格」挤出屏幕（旧实现里它是短日期，不会暴露这个风险）
//   ② 名字超长时按钮内出省略号，但「▾」箭头常驻（否则看不出可点）
//   ③ 无期次时按钮置灰、提示条与空态文案正确
import { createRequire } from 'node:module'
const require = createRequire('/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/package.json')
const { chromium } = require('playwright')
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product'
const MP = `${ROOT}/forecast-order-miniprogram-20260812T023419087Z/miniprogram`
const PAGE = 'forecast-order-miniprogram-20260812T023419087Z/miniprogram'
const OUT = `${ROOT}/artifacts/v814-summary-period-picker.png`

const vars = readFileSync(`${MP}/app.wxss`, 'utf8').match(/page\{[\s\S]*?\}/)[0].replace(/^page/, ':root')

// 小程序基础样式里的 button / picker 默认值（picker 默认块级，button 默认 184px + 上下 1px padding）
const BASE = `button{position:relative;display:block;margin-left:auto;margin-right:auto;
padding-left:14px;padding-right:14px;box-sizing:border-box;font-size:18px;text-align:center;
text-decoration:none;line-height:2.55555556;border-radius:5px;border:0;overflow:hidden;width:184px;
color:#000;background-color:#f8f8f8}
button::after{content:" ";width:200%;height:200%;position:absolute;top:0;left:0;border:1px solid rgba(0,0,0,.2);
transform:scale(.5);transform-origin:0 0;box-sizing:border-box;border-radius:10px}
picker{display:block}`

const rpx = (css, W) => css.replace(/(-?[\d.]+)rpx/g, (_, n) => `${(parseFloat(n) * W) / 750}px`)

const cssOf = (ver) => ver === '改前'
  ? execSync(`git -C ${ROOT} show HEAD:${PAGE}/pages/summary/summary.wxss`, { encoding: 'utf8' })
  : readFileSync(`${MP}/pages/summary/summary.wxss`, 'utf8')

// 生产实际数据（2026-11-08 核查 tenant_1）：期次 44 = 31 条报单，名称就是这种裸日期格式
const ROWS = [
  ['蒙牛纯甄风味酸奶 200g*12', '箱', 320, 336],
  ['蒙牛特仑苏纯牛奶 250ml*12', '箱', 186, 176],
  ['蒙牛真果粒 250g*12', '箱', 94, 96],
]

function shell(W, opts) {
  const rows = opts.rows
  return `<div class="page">
  <div class="hd">
    <div class="hd-title">预报汇总总表</div>
    <div class="hd-sub">${opts.label || '默认期次'} · ${rows.length} 个 SKU</div>
  </div>
  <div class="actions">
    ${opts.old
      ? `<picker><div class="date-btn">${opts.date || '选择日期'} ▾</div></picker>`
      : `<picker><div class="period-btn ${opts.off ? 'off' : ''}"><span class="period-txt">${opts.label || '选择期次'}</span><span class="period-caret">▾</span></div></picker>`}
    <button class="copy-btn">一键复制表格</button>
  </div>
  ${opts.tip ? `<div class="period-tip">${opts.tip}</div>` : ''}
  ${rows.length ? `<div class="table">
    <div class="tr th"><div class="td w1">商品</div><div class="td w2">单位</div><div class="td w3">合计</div><div class="td w4">AI 建议</div></div>
    ${rows.map(r => `<div class="tr">
      <div class="td w1"><div class="pname">${r[0]}</div><div class="pspec"></div></div>
      <div class="td w2">${r[1]}</div><div class="td w3 num">${r[2]}</div>
      <div class="td w4"><div class="ai-num more">${r[3]}</div><div class="ai-diff">建议多进 ${r[3] - r[2]}</div></div>
    </div>`).join('')}
  </div>
  <div class="ai-hint">AI 建议 = 近 7 天销量预测（未来 7 天），仅供参考</div>`
  : `<div class="empty">${opts.empty || '本期次还没有预报提交'}</div>`}
</div>`
}

const html = (W, opts) => `<!doctype html><html><head><meta charset="utf-8"><style>
${BASE}
${rpx(vars, W)}
${rpx(cssOf(opts.ver), W)}
html,body{margin:0;padding:0;background:#f5f5f7;font-family:-apple-system,"PingFang SC","Hiragino Sans GB",sans-serif;width:${W}px}
</style></head><body>${shell(W, opts)}</body></html>`

// 量测：按钮是否完整可见、文字是否省略、箭头是否还在
async function measure(page, W) {
  return await page.evaluate((W) => {
    const q = (s) => document.querySelector(s)
    const r = (s) => { const e = q(s); return e ? e.getBoundingClientRect() : null }
    const copy = r('.copy-btn')
    const pk = r('picker')
    const txt = q('.period-txt')
    const caret = r('.period-caret')
    // 页面左右内边距是 32rpx，随屏宽换算（375 屏 = 16px，320 屏 = 13.65px）
    const pad = (32 * W) / 750
    return {
      copyRight: copy ? +copy.right.toFixed(1) : null,
      copyW: copy ? +copy.width.toFixed(1) : null,
      pickerW: pk ? +pk.width.toFixed(1) : null,
      txtTruncated: txt ? txt.scrollWidth > txt.clientWidth + 1 : null,
      caretVisible: (caret && pk) ? (caret.width > 2 && caret.right <= pk.right + 0.5 && caret.left >= pk.left - 0.5) : null,
      btnRight: pk ? +pk.right.toFixed(1) : null,
      caretRight: caret ? +caret.right.toFixed(1) : null,
      overflowRight: copy ? +(copy.right - (W - pad)).toFixed(1) : null,
    }
  }, W)
}

const CASES = [
  { key: 'prod', W: 375, title: '生产实际期次名', label: '2026-11-08 报单期次', date: '2026-11-08', rows: ROWS },
  { key: 'long', W: 375, title: '新格式长名（v803 起）', label: '11月8日报单 · 11月10日到货（已关闭）', date: '2026-11-08', rows: ROWS },
  { key: 'narrow', W: 320, title: '320 窄屏 + 长名', label: '11月8日报单 · 11月10日到货（已关闭）', date: '2026-11-08', rows: ROWS },
]

;(async () => {
  const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
  const report = []

  for (const c of CASES) {
    const row = { 场景: c.title, 屏宽: c.W }
    for (const ver of ['改前', '改后']) {
      const page = await browser.newPage({ viewport: { width: c.W, height: 900 }, deviceScaleFactor: 2 })
      await page.setContent(html(c.W, { ...c, ver }))
      const m = await measure(page, c.W)
      if (ver === '改前') {
        row['改前_复制按钮右边界'] = m.copyRight
        row['改前_期次按钮宽'] = m.pickerW
      } else {
        row['改后_复制按钮右边界'] = m.copyRight
        row['改后_期次按钮宽'] = m.pickerW
        row['改后_文字省略'] = m.txtTruncated ? '是' : '否'
        row['改后_箭头可见'] = m.caretVisible ? '是' : '否'
        row['改后_出屏(px)'] = m.overflowRight
      }
      if (c.key === 'prod' || c.key === 'long') {
        await page.screenshot({ path: `/tmp/v814-${c.key}-${ver === '改前' ? 'old' : 'new'}.png`, fullPage: true })
      }
      if (c.key === 'narrow' && ver === '改后') {
        await page.screenshot({ path: '/tmp/v814-narrow-new.png', fullPage: true })
      }
      await page.close()
    }
    report.push(row)
  }

  // 状态图：提示条 / 置灰 / 空态
  const states = [
    { label: '', rows: [], off: true, tip: '期次列表加载失败，当前显示系统默认期次的数据', empty: '本期次还没有预报提交', t: '期次加载失败 → 按钮置灰 + 提示条' },
    { label: '2026-11-08 报单期次', rows: [], tip: '', t: '该期次确实没有报单' },
  ]
  for (let i = 0; i < states.length; i++) {
    const page = await browser.newPage({ viewport: { width: 375, height: 420 }, deviceScaleFactor: 2 })
    await page.setContent(html(375, { ...states[i], ver: '改后' }))
    await page.screenshot({ path: `/tmp/v814-state-${i}.png`, fullPage: true })
    await page.close()
  }

  console.table(report)
  writeFileSync('/tmp/v814-report.json', JSON.stringify(report, null, 2))

  // 断言
  const bad = []
  for (const r of report) {
    if (r['改后_出屏(px)'] > 0) bad.push(`${r.场景}：复制按钮出屏 ${r['改后_出屏(px)']}px`)
    if (r['改后_箭头可见'] !== '是') bad.push(`${r.场景}：▾ 箭头不可见`)
    if (r.屏宽 === 320 && r['改后_期次按钮宽'] < 90) bad.push(`${r.场景}：期次按钮过窄 ${r['改后_期次按钮宽']}px`)
  }
  console.log(bad.length ? '❌ ' + bad.join(' / ') : '✅ 三个场景：复制按钮完整可见、箭头常驻、期次按钮未被压瘪')

  // 拼图
  const toB64 = (p) => 'data:image/png;base64,' + readFileSync(p).toString('base64')
  const card = (title, src, note) => `<div class="c"><div class="t">${title}</div><img src="${src}"><div class="n">${note}</div></div>`
  const board = `<!doctype html><html><head><meta charset="utf-8"><style>
  body{margin:0;background:#eef0f2;font-family:-apple-system,"PingFang SC",sans-serif;padding:22px}
  h2{font-size:17px;margin:0 0 14px;color:#1d1d1f}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;align-items:start}
  .c{background:#fff;border-radius:12px;padding:10px;box-shadow:0 1px 3px rgba(0,0,0,.07)}
  .c img{max-height:420px;object-fit:cover;object-position:top}
  .t{font-size:13px;font-weight:600;color:#1d1d1f;margin-bottom:8px}
  .n{font-size:11px;color:#86868b;margin-top:6px;line-height:1.5}
  img{width:100%;display:block;border-radius:8px;border:1px solid #eee}
  .states{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:14px;align-items:start}
  .k{font-size:12px;color:#0f766e;background:#ecf4f3;border-radius:20px;padding:3px 10px;display:inline-block;margin-bottom:6px}
  </style></head><body>
  <h2>汇总总表筛选：日期 → 期次（375 屏 · 真实 wxss 渲染）</h2>
  <div class="grid">
    ${card('改前 · picker mode="date"', toB64('/tmp/v814-prod-old.png'), '按钮显示 2026-11-08 这类短日期；但生产库该日期报单数为 <b>0</b>，数据都记在期次的 order_start（11-07）。')}
    ${card('改后 · picker mode="selector"', toB64('/tmp/v814-prod-new.png'), '按钮显示期次名"2026-11-08 报单期次"，请求带 period_id=44 → 该期 31 条报单。')}
    ${card('改后 · 新格式长名', toB64('/tmp/v814-long-new.png'), '名字超长时按钮内省略（…），「▾」箭头常驻，"一键复制表格"完整不被挤压。')}
    ${card('改后 · 320 窄屏 + 长名', toB64('/tmp/v814-narrow-new.png'), '最窄屏下同样不出屏、不压瘪。')}
  </div>
  <div class="states">
    ${card('异常态：期次拉不到', toB64('/tmp/v814-state-0.png'), '按钮置灰不可点 + 提示条说明"显示默认期次数据"；汇总照常显示（期次拉不到 ≠ 汇总拉不到）。')}
    ${card('正常空态', toB64('/tmp/v814-state-1.png'), '文案由「今天还没有预报提交」改为「本期次还没有预报提交」。')}
  </div>
  </body></html>`
  // 对比板本质是 HTML 拼图 ⇒ 先落 html，再用浏览器截成真正的 PNG（.png 交给 present_files 才有缩略图）
  const BOARD_HTML = '/tmp/v814-board.html'
  writeFileSync(BOARD_HTML, board)
  const bp = await browser.newPage({ viewport: { width: 1200, height: 700 }, deviceScaleFactor: 2 })
  await bp.goto('file://' + BOARD_HTML)
  await bp.waitForTimeout(400)
  await bp.screenshot({ path: OUT, fullPage: true })
  await bp.close()
  await browser.close()
  console.log('对比图 →', OUT)
})().catch(e => { console.error(e); process.exit(1) })
