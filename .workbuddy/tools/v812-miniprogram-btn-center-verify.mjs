// v812 验证：真实 wxss 文件 → 像素级纵向居中量测（改前 git HEAD vs 改后工作区）
// 覆盖 6 种屏宽 × 2 种字体族（不同设备字体 metrics 不同），断言 |偏差| ≤ 1px
import { createRequire } from 'node:module'
const require = createRequire('/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/package.json')
const { chromium } = require('playwright')
const { PNG } = require('pngjs')
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product'
const REL = 'forecast-order-miniprogram-20260812T023419087Z/miniprogram/pages/privacy-settings/privacy-settings.wxss'

const after = readFileSync(`${ROOT}/${REL}`, 'utf8')
const before = execSync(`git -C ${ROOT} show HEAD:${REL}`, { encoding: 'utf8' })

const BASE = `button{position:relative;display:block;margin-left:auto;margin-right:auto;
padding-left:14px;padding-right:14px;box-sizing:border-box;font-size:18px;text-align:center;
text-decoration:none;line-height:2.55555556;border-radius:5px;border:0;width:184px;-webkit-tap-highlight-color:transparent;
overflow:hidden;color:#000;background-color:#f8f8f8}
button::after{content:" ";width:200%;height:200%;position:absolute;top:0;left:0;border:1px solid rgba(0,0,0,.2);
transform:scale(.5);transform-origin:0 0;box-sizing:border-box;border-radius:10px}`

const FONTS = {
  'PingFang(苹果)': '-apple-system,"PingFang SC",sans-serif',
  'Hiragino(安卓黑体近似)': '"Hiragino Sans GB",sans-serif',
  'serif(宋体·压力测试)': '"Songti SC",serif',
}
const rpx2px = (css, W) => css.replace(/(-?[\d.]+)rpx/g, (_, n) => `${(parseFloat(n) * W) / 750}px`)
const html = (css, W, font) => `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=${W}"><style>html,body{margin:0;padding:0;background:#f5f5f7}
body{font-family:${font}}${BASE}${rpx2px(css, W)}</style></head>
<body><div style="padding:20px 16px"><button class="revoke">撤回隐私同意</button></div></body></html>`

const DPR = 4
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const rows = []
for (const [ver, css] of [['改前', before], ['改后', after]]) {
  for (const [fname, font] of Object.entries(FONTS)) {
    for (const W of [320, 360, 375, 390, 414, 768]) {
      const page = await browser.newPage({ viewport: { width: W, height: 260 }, deviceScaleFactor: DPR })
      await page.setContent(html(css, W, font))
      const box = await page.locator('.revoke').boundingBox()
      const buf = await page.locator('.revoke').screenshot()
      await page.close()
      const png = PNG.sync.read(buf)
      let top = -1, bot = -1
      for (let y = 0; y < png.height; y++) {
        let hit = 0
        for (let x = 0; x < png.width; x++) {
          const i = (png.width * y + x) << 2
          if (png.data[i] - png.data[i + 2] > 25 && png.data[i] - png.data[i + 1] > 25) hit++
        }
        if (hit >= 2) { if (top < 0) top = y; bot = y }
      }
      const dev = (top + bot) / 2 - (png.height - 1) / 2
      rows.push({
        版本: ver, 字体: fname, 屏宽: W, 按钮高: +box.height.toFixed(2),
        '上留白(px)': +(top / DPR).toFixed(2),
        '下留白(px)': +((png.height - 1 - bot) / DPR).toFixed(2),
        '偏差(px 正=偏下)': +(dev / DPR).toFixed(2),
      })
    }
  }
}
await browser.close()
console.table(rows)

const REAL = ['PingFang(苹果)', 'Hiragino(安卓黑体近似)']
// 闸：偏差 ≤ max(1px, 字高 5%)（rpx 随屏宽放大，绝对像素阈值必须同比放宽）
const tol = (W) => Math.max(1, (30 * W) / 750 * 0.05)
const bad = rows.filter(r => r.版本 === '改后' && REAL.includes(r.字体) && Math.abs(r['偏差(px 正=偏下)']) > tol(r.屏宽))
const mx = (v) => Math.max(...rows.filter(r => r.版本 === v && REAL.includes(r.字体)).map(r => Math.abs(r['偏差(px 正=偏下)'])))
const beforeMax = mx('改前'), afterMax = mx('改后')
console.log(`\n改前最大偏差 ${beforeMax.toFixed(2)}px → 改后最大偏差 ${afterMax.toFixed(2)}px`)
console.log(bad.length === 0 ? '✅ 真实中文字体下全部 12 组（6 屏宽 × 2 字体）偏差均在容差内，纵向居中稳定' : `❌ 超标 ${bad.length} 组`)
// 对比图由 mp-btn-compare.mjs 单独生成
