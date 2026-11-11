/**
 * v813 小程序 size="mini" 按钮文字纵向居中验证
 * 关键：微信内置 mini 样式有两套，真机 WebView 是 13px/line-height:2.3，
 *      开发者工具(weui)是 16px/line-height:2 —— 行盒高度不同，都对同一份 wxss 生效。
 *      两套都要跑，才算"不同设备都保持居中"。
 * 运行：node .workbuddy/tools/v813-miniprogram-btn-quit-center.mjs
 */
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
const require = createRequire('/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/package.json')
const { chromium } = require('playwright')
const { PNG } = require('pngjs')

const ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product'
const MP = `${ROOT}/forecast-order-miniprogram-20260812T023419087Z/miniprogram`
const DPR = 3
const WIDTHS = [320, 360, 375, 390, 414, 428, 768]

const TARGETS = [
  { label: '无权限页 退出登录', wxss: 'pages/no-permission/no-permission.wxss', sel: '.btn-quit' },
  { label: '我的页 退出', wxss: 'pages/mine/mine.wxss', sel: '.logout' },
]

// 真机 WebView 内置样式（从微信开发者工具 app.asar 提取的原文）
const BASE_WEBVIEW = `
wx-button{-webkit-tap-highlight-color:transparent;background-color:#f8f8f8;border-radius:5px;box-sizing:border-box;color:#000;cursor:pointer;display:block;font-size:18px;line-height:2.55555556;margin-left:auto;margin-right:auto;overflow:hidden;padding-left:14px;padding-right:14px;position:relative;text-align:center;text-decoration:none}
wx-button:after{border:1px solid rgba(0,0,0,.2);border-radius:10px;box-sizing:border-box;content:" ";height:200%;left:0;position:absolute;top:0;transform:scale(.5);transform-origin:0 0;width:200%}
wx-button[size=mini]{display:inline-block;font-size:13px;line-height:2.3;padding:0 1.34em}
`
// 开发者工具 / weui 那套（模拟器实测走这套：16px×2=32px 行高、0.75em=12px padding）
const BASE_DEVTOOLS = `
wx-button{background-color:#f8f8f8;border-radius:4px;box-sizing:border-box;color:#000;display:block;font-size:17px;font-weight:700;line-height:1.41176471;margin-left:auto;margin-right:auto;overflow:hidden;padding:8px 24px;position:relative;text-align:center}
wx-button:not([size=mini]){margin-left:auto;margin-right:auto;width:184px}
wx-button:after{display:none}
wx-button[size=mini]{display:inline-block;font-size:16px;line-height:2;padding:0 .75em;width:auto}
`

const rpx = (css, W) => css.replace(/(-?[\d.]+)rpx/g, (_, n) => `${(parseFloat(n) * W) / 750}px`)

function ruleOf(cssText, sel) {
  const noComment = cssText.replace(/\/\*[\s\S]*?\*\//g, '')
  const m = noComment.match(new RegExp(sel.replace('.', '\\.') + '\\{[^}]*\\}'))
  if (!m) throw new Error(`找不到 ${sel} 规则`)
  return m[0]
}

const html = (base, rule, W, cls) => `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#f5f5f7;font-family:-apple-system,"PingFang SC","Hiragino Sans GB",sans-serif}
.wrap{padding:24px 16px;text-align:center}
${base}
${rpx(rule, W)}
</style></head><body><div class="wrap"><wx-button class="${cls}" size="mini">退出登录</wx-button></div></body></html>`

const isRed = (r, g, b) => r > 150 && g < 120 && b < 120 && (r - g) > 55 && (r - b) > 55

function analyze(png) {
  const px = (x, y) => { const i = ((png.width * y) + x) << 2; return [png.data[i], png.data[i + 1], png.data[i + 2]] }
  let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const [r, g, b] = px(x, y)
      if (isRed(r, g, b)) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y }
    }
  }
  if (maxX < 0) return null
  const box = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
  const border = Math.round(3 * DPR) // 2rpx 描边 + 抗锯齿
  const x0 = Math.round(box.x + box.w * 0.3), x1 = Math.round(box.x + box.w * 0.7)
  let top = -1, bot = -1
  for (let y = box.y + border; y < box.y + box.h - border; y++) {
    let hit = 0
    for (let x = x0; x < x1; x++) { const [r, g, b] = px(x, y); if (isRed(r, g, b)) hit++ }
    if (hit >= 2) { if (top < 0) top = y; bot = y }
  }
  if (top < 0) return null
  return { box, 上: (top - box.y) / DPR, 下: (box.y + box.h - 1 - bot) / DPR, 偏差: (((top + bot) / 2) - (box.y + (box.h - 1) / 2)) / DPR }
}

const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
const rows = []
for (const t of TARGETS) {
  const CUR = ruleOf(readFileSync(`${MP}/${t.wxss}`, 'utf8'), t.sel)
  const OLD = ruleOf(execSync(`git -C ${ROOT} show HEAD:forecast-order-miniprogram-20260812T023419087Z/miniprogram/${t.wxss}`, { encoding: 'utf8' }), t.sel)
  const cls = t.sel.slice(1)
  for (const [baseName, base] of [['真机13px/2.3', BASE_WEBVIEW], ['工具16px/2', BASE_DEVTOOLS]]) {
    for (const [ver, rule] of [['改前', OLD], ['改后', CUR]]) {
      for (const W of WIDTHS) {
        const p = await browser.newPage({ viewport: { width: W, height: 220 }, deviceScaleFactor: DPR })
        await p.setContent(html(base, rule, W, cls))
        const buf = await p.locator(t.sel).screenshot()
        await p.close()
        const m = analyze(PNG.sync.read(buf))
        rows.push({
          目标: t.label, 内置: baseName, 版本: ver, 屏宽: W,
          按钮: m ? `${(m.box.w / DPR).toFixed(1)}×${(m.box.h / DPR).toFixed(1)}` : '—',
          '偏差(正=偏下)': m && +m.偏差.toFixed(2),
        })
      }
    }
  }
}
await browser.close()

const short = rows.map(r => ({ ...r, 目标: r.目标.replace('无权限页 ', '').replace('我的页 ', '') }))
console.table(short)

for (const t of TARGETS) {
  const rs = rows.filter(r => r.目标 === t.label)
  const after = rs.filter(r => r.版本 === '改后')
  const before = rs.filter(r => r.版本 === '改前')
  const bad = after.filter(r => Math.abs(r['偏差(正=偏下)']) > 1)
  const bMax = Math.max(...before.map(r => Math.abs(r['偏差(正=偏下)'])))
  const aMax = Math.max(...after.map(r => Math.abs(r['偏差(正=偏下)'])))
  console.log(`${t.label}: 改前最大 ${bMax.toFixed(2)}px → 改后最大 ${aMax.toFixed(2)}px  ${bad.length ? `❌ 超 1px 共 ${bad.length} 组` : '✅ 全部 ≤1px'}（${after.length} 组）`)
}
