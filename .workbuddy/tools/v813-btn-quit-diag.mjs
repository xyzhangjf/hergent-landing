/**
 * v813 诊断：no-permission 页 .btn-quit（size="mini"）在 320 屏偏上 1.25px 的成因
 * 用真实 wxss 抽规则 → 生成多种变体 → 4 倍像素扫描量上下留白
 * 运行：node .workbuddy/tools/v813-btn-quit-diag.mjs
 */
import { createRequire } from 'node:module'
const require = createRequire('/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/package.json')
const { chromium } = require('playwright')
const { PNG } = require('pngjs')
import { readFileSync } from 'node:fs'

const ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product'
const MP = `${ROOT}/forecast-order-miniprogram-20260812T023419087Z/miniprogram`
const DPR = 4
const WIDTHS = [320, 375, 414]

// 微信基础库 button 默认样式（含 size="mini" 分支）
const BASE = `
button{position:relative;display:block;margin-left:auto;margin-right:auto;padding-left:14px;padding-right:14px;box-sizing:border-box;font-size:18px;text-align:center;text-decoration:none;line-height:2.55555556;border-radius:5px;border:0;width:184px;overflow:hidden;color:#000;background-color:#f8f8f8;font-family:inherit}
button[size=mini]{display:inline-block;line-height:2.3;font-size:13px;padding:0 1.34em}
button::after{content:" ";width:200%;height:200%;position:absolute;top:0;left:0;border:1px solid rgba(0,0,0,.2);transform:scale(.5);transform-origin:0 0;box-sizing:border-box;border-radius:10px}
`

const rpx = (css, W) => css.replace(/(-?[\d.]+)rpx/g, (_, n) => `${(parseFloat(n) * W) / 750}px`)

/** 从真实 wxss 里抽出 .btn-quit 那条规则 */
function realRule() {
  const s = readFileSync(`${MP}/pages/no-permission/no-permission.wxss`, 'utf8')
  const noComment = s.replace(/\/\*[\s\S]*?\*\//g, '')
  const m = noComment.match(/\.btn-quit\{[^}]*\}/)
  if (!m) throw new Error('找不到 .btn-quit 规则')
  return m[0]
}

const ORIG = realRule()

/** 变体：都保持视觉不变（宽度、描边、圆角、字号、颜色） */
const VARIANTS = {
  'A 现状(inline-flex+line-height:88rpx)': ORIG,

  'B inline-flex + line-height:normal': ORIG.replace('line-height:88rpx', 'line-height:normal'),

  'C inline-flex 去 align-items(默认 stretch)': ORIG.replace('align-items:center;', '').replace('justify-content:center;', ''),

  'D display:flex + width:fit-content': ORIG.replace('display:inline-flex', 'display:flex').replace(
    'width:auto!important;', 'width:fit-content!important;'),

  'E 纯 block(去 flex) + height/line-height 相等': ORIG
    .replace('display:inline-flex', 'display:block')
    .replace('align-items:center;', '').replace('justify-content:center;', '')
    .replace('width:auto!important;', 'width:fit-content;'),

  'F inline-flex + line-height:normal + 去 padding 上下残留': ORIG
    .replace('line-height:88rpx', 'line-height:normal')
    .replace('padding:0 40rpx', 'padding:0 40rpx;box-sizing:border-box'),
}

const page = (css) => `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#eef0f2;font-family:-apple-system,"PingFang SC","Hiragino Sans GB",sans-serif}
.wrap{padding:24px 16px}
${css}
</style></head><body><div class="wrap"><button class="btn-quit" size="mini">退出登录</button></div></body></html>`

/** 4 倍像素扫描：按钮内上下留白（跳过 inset 描边） */
function measure(png) {
  const at = (x, y) => {
    const i = (png.width * y + x) << 2
    return [png.data[i], png.data[i + 1], png.data[i + 2]]
  }
  const bg = at(png.width >> 1, 2) // 按钮底色 #fff
  const x0 = Math.floor(png.width * 0.35)
  const x1 = Math.ceil(png.width * 0.65)
  const skip = Math.round(3 * DPR)
  let top = -1, bot = -1
  for (let y = skip; y < png.height - skip; y++) {
    let hit = 0
    for (let x = x0; x < x1; x++) {
      const c = at(x, y)
      if (Math.hypot(c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]) > 100) hit++
    }
    if (hit >= 2) { if (top < 0) top = y; bot = y }
  }
  if (top < 0) return null
  return {
    上留白: top / DPR,
    下留白: (png.height - 1 - bot) / DPR,
    偏差: ((top + bot) / 2 - (png.height - 1) / 2) / DPR,
  }
}

const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
const rows = []
const geo = {}

for (const [name, rule] of Object.entries(VARIANTS)) {
  for (const W of WIDTHS) {
    const p = await browser.newPage({ viewport: { width: W, height: 240 }, deviceScaleFactor: DPR })
    await p.setContent(page(`${BASE}${rpx(rule, W)}`))
    const el = p.locator('.btn-quit')
    const buf = await el.screenshot()
    if (W === 375) {
      geo[name] = await p.evaluate(() => {
        const e = document.querySelector('.btn-quit')
        const cs = getComputedStyle(e)
        const r = document.createRange()
        r.selectNodeContents(e)
        const rr = r.getBoundingClientRect()
        return {
          display: cs.display, lineHeight: cs.lineHeight, height: cs.height,
          padTop: cs.paddingTop, padBot: cs.paddingBottom, border: cs.borderTopWidth,
          boxSizing: cs.boxSizing, fontSize: cs.fontSize,
          按钮: { w: +e.getBoundingClientRect().width.toFixed(2), h: +e.getBoundingClientRect().height.toFixed(2) },
          文字框: { top: +rr.top.toFixed(2), h: +rr.height.toFixed(2) },
        }
      })
    }
    await p.close()
    const png = PNG.sync.read(buf)
    const m = measure(png)
    rows.push({
      变体: name, 屏宽: W,
      按钮高: +(png.height / DPR).toFixed(2),
      上: m ? +m.上留白.toFixed(2) : null,
      下: m ? +m.下留白.toFixed(2) : null,
      '偏差(正=偏下)': m ? +m.偏差.toFixed(2) : null,
    })
  }
}
await browser.close()

console.log('\n=== 变体 × 屏宽（px，正数=文字偏下）===')
console.table(rows)
console.log('\n=== 375 屏几何 ===')
console.table(geo)

const mx = (n) => Math.max(...rows.filter(r => r.变体 === n).map(r => Math.abs(r['偏差(正=偏下)'])))
console.log('\n=== 各变体最大 |偏差| ===')
for (const n of Object.keys(VARIANTS)) console.log(`${mx(n).toFixed(2).padStart(5)} px  ${n}`)
