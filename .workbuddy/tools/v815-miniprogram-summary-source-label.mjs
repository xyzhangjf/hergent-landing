/* v815 小程序「汇总总表 › 来源明细」报单人前缀：英文角色 → 中文标签
 *
 * 用户 2026-11-08 截图报障：同一列里 `sales` / `guide` 与中文「导入」并排。
 * 根因：wxml 直接输出 `forecast_submissions.role` 原值 ——
 *   · 小程序报单人是后端规范英文角色名（sales/guide/boss/distributor）
 *   · 电脑端汇总表保存时后端写死中文字面量 '导入'（哨兵，非角色）
 *
 * 本脚本只做**布局验证**：用真实 summary.wxss + 微信 button 基础样式渲染来源明细，
 * 量改前（裸英文）与改后（中文）的左侧文本宽度 / 是否换行 / 是否与右侧数量重叠。
 */
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product'
const MP = path.join(ROOT, 'forecast-order-miniprogram-20260812T023419087Z/miniprogram')
const require_ = createRequire(path.join(ROOT, 'hergent-cn-v2/package.json'))
const { chromium } = require_('playwright')

const OUT = path.join(ROOT, 'artifacts/v815-summary-source-label.png')
const DPR = 3

// 微信基础样式（button 是自定义元素，picker 不影响本页这段）
const BASE = `view{display:block}
wx-button{position:relative;display:block;margin-left:auto;margin-right:auto;
  padding-left:14px;padding-right:14px;box-sizing:border-box;font-size:18px;text-align:center;
  text-decoration:none;line-height:2.55555556;border-radius:5px;border:0;overflow:hidden;
  width:184px;color:#000;background-color:#f8f8f8}`

const vars = `:root{--brand:#0f766e;--brand-bg:#ecf4f3;--brand-border:#b7d6d4;
  --brand-ink:#0a4c46;--brand-mute:#9fc8c5}`
const wxss = readFileSync(path.join(MP, 'pages/summary/summary.wxss'), 'utf8')

const rpx = (c, W) => c.replace(/(-?[\d.]+)rpx/g, (_, n) => `${(parseFloat(n) * W) / 750}px`)

// 生产真实数据（期次 44 只读核对）
const SOURCES = [
  { role: 'sales', label: '业务员', store: '刘正宝', qty: 72 },
  { role: 'sales', label: '业务员', store: '田顺达', qty: 300 },
  { role: 'guide', label: '导购', store: '美联保康', qty: 24 },
  { role: '导入', label: '电脑录入', store: '易胜琳', qty: 12 },
  { role: 'distributor', label: '分销商', store: '美宜佳便利店', qty: 8 },
  { role: 'boss', label: '老板', store: '本人仓', qty: 4 }
]
const UNIT = '袋'
const PNAME = '现代牧场鲜牛奶百利包180ML*12袋'

const html = (ver, W) => {
  const items = SOURCES.map(s => {
    const pre = ver === '改前' ? s.role : s.label
    return `<view class="src-item"><text>${pre} · ${s.store}</text><text class="src-qty">${s.qty} ${UNIT}</text></view>`
  }).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${BASE}
${vars}
${rpx(wxss, W)}
html,body{margin:0;padding:0;background:#f5f5f7;font-family:-apple-system,"PingFang SC",sans-serif}
  </style></head><body>
    <view class="src-title">来源明细</view>
    <view class="src-list">
      <view class="src-group">
        <view class="src-gname">${PNAME}（${UNIT}）</view>
        ${items}
      </view>
    </view>
  </body></html>`
}

const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
const shots = {}
const report = []

for (const ver of ['改前', '改后']) {
  for (const W of [375, 320]) {
    const pg = await browser.newPage({ viewport: { width: W, height: 300 }, deviceScaleFactor: DPR })
    await pg.setContent(html(ver, W))
    const rows = await pg.evaluate(() => {
      const out = []
      document.querySelectorAll('.src-item').forEach((el, i) => {
        const [left, right] = el.children
        const lb = left.getBoundingClientRect()
        const rb = right.getBoundingClientRect()
        const eb = el.getBoundingClientRect()
        // 换行判定：文本盒子高度 > 单行高度（line-height 为 normal，用字号 ×1.4 近似下限）
        const fs = parseFloat(getComputedStyle(el).fontSize)
        out.push({
          i,
          text: left.textContent,
          leftW: +lb.width.toFixed(1),
          gap: +(rb.left - lb.right).toFixed(1),   // 与右侧数量的水平间距（负 = 重叠）
          h: +eb.height.toFixed(1),
          wrapped: eb.height > fs * 2,             // 超过两倍字号基本就是折行了
          overflow: +(right.right - eb.right).toFixed(1)
        })
      })
      return out
    })
    report.push({ 版本: ver, 屏宽: W, rows })
    const buf = await pg.screenshot({ path: `/tmp/v815-${ver}-${W}.png`, fullPage: true })
    shots[`${ver}-${W}`] = buf.toString('base64')
    await pg.close()
  }
}

// ---- 结论 ----
console.log('\n=== 每条来源的布局（左侧文本宽 / 与右侧数量间距 / 是否折行） ===')
for (const r of report) {
  const worstGap = Math.min(...r.rows.map(x => x.gap))
  const wrap = r.rows.filter(x => x.wrapped)
  const over = r.rows.filter(x => x.overflow > 0.5)
  console.log(`${r.版本} ${r.屏宽}屏：最小间距 ${worstGap}px，折行 ${wrap.length} 条，出界 ${over.length} 条，` +
    `最宽 ${Math.max(...r.rows.map(x => x.leftW))}px`)
}
const after = report.filter(r => r.版本 === '改后')
const bad = after.filter(r => r.rows.some(x => x.gap < 6 || x.wrapped || x.overflow > 0.5))
console.log(bad.length === 0
  ? '✅ 改后 2 屏宽：无折行、无出界、左文与数量间距均 ≥ 6px'
  : `❌ 改后有 ${bad.length} 组存在挤压/折行`)

// 单独看最长那条（电脑录入 · 易胜琳 与 分销商 · 美宜佳便利店）
for (const r of report) {
  const t = r.rows.map(x => `${x.text} = ${x.leftW}px`).join(' | ')
  console.log(`  ${r.版本} ${r.屏宽}：${t}`)
}

// ---- 拼对比图 ----
const card = (ver, W) => `<div class="c">
  <div class="ct">${ver} · ${W}px</div>
  <img src="data:image/png;base64,${shots[`${ver}-${W}`]}">
</div>`
const board = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#eef0f2;font-family:-apple-system,"PingFang SC",sans-serif;padding:22px}
h1{font-size:17px;margin:0 0 4px;color:#1d1d1f}
p.sub{font-size:12px;color:#6e6e73;margin:0 0 16px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}
.c{background:#fff;border-radius:12px;padding:10px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
.ct{font-size:12px;font-weight:600;color:#1d1d1f;margin-bottom:8px}
.c img{width:100%;display:block;border-radius:6px}
</style></head><body>
<h1>汇总总表 › 来源明细：报单人前面那格</h1>
<p class="sub">左＝改前（后端 role 原值，一半英文一半中文）｜右＝改后（统一中文：业务员 / 导购 / 电脑录入 / 分销商 / 老板）</p>
<div class="grid">${card('改前', 375)}${card('改后', 375)}${card('改前', 320)}${card('改后', 320)}</div>
</body></html>`

writeFileSync('/tmp/v815-board.html', board)
const bp = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 2 })
await bp.goto('file:///tmp/v815-board.html')
await bp.waitForTimeout(400)
await bp.screenshot({ path: OUT, fullPage: true })
await bp.close()
await browser.close()
console.log('\n对比图 →', OUT)
