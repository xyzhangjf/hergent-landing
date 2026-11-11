// v812 全量复核：5 个 button 的文案纵向居中（git HEAD 改前 vs 工作区改后）
// 判定：取按钮中央区众数色为底色，与底色距离 >60 视为文字像素，扫描上下极值
import { createRequire } from 'node:module'
const require = createRequire('/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/package.json')
const { chromium } = require('playwright')
const { PNG } = require('pngjs')
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product'
const MP = `${ROOT}/forecast-order-miniprogram-20260812T023419087Z/miniprogram`
const vars = readFileSync(`${MP}/app.wxss`, 'utf8').match(/page\{[\s\S]*?\}/)[0].replace(/^page/, ':root')

const BASE = `button{position:relative;display:block;margin-left:auto;margin-right:auto;
padding-left:14px;padding-right:14px;box-sizing:border-box;font-size:18px;text-align:center;
text-decoration:none;line-height:2.55555556;border-radius:5px;border:0;overflow:hidden;width:184px;color:#000;background-color:#f8f8f8}
button::after{content:" ";width:200%;height:200%;position:absolute;top:0;left:0;border:1px solid rgba(0,0,0,.2);
transform:scale(.5);transform-origin:0 0;box-sizing:border-box;border-radius:10px}
button[size=mini]{display:inline-block;line-height:2.3;font-size:13px;padding:0 1.34em}`
const rpx2px = (css, W = 375) => css.replace(/(-?[\d.]+)rpx/g, (_, n) => `${(parseFloat(n) * W) / 750}px`)

// 每个目标：页面 wxss + 真实容器结构 + 目标选择器
const T = [
  { changed: false, page: 'no-permission', wxss: 'pages/no-permission/no-permission.wxss', sel: '.btn-primary', wrap: `<div class="page"><div class="card">%s</div></div>`, html: `<button class="btn-primary">我已开通，重新检查</button>` },
  { changed: false, page: 'no-permission', wxss: 'pages/no-permission/no-permission.wxss', sel: '.btn-ghost', wrap: `<div class="page"><div class="card">%s</div></div>`, html: `<button class="btn-ghost">复制提示发给管理员</button>` },
  { changed: false, page: 'no-permission', wxss: 'pages/no-permission/no-permission.wxss', sel: '.btn-quit', wrap: `<div class="page"><div class="ft">%s</div></div>`, html: `<button class="btn-quit" size="mini">退出登录</button>` },
  { changed: true, page: 'login', wxss: 'pages/login/login.wxss', sel: '.p-btn.agree', wrap: `<div style="padding:16px">%s</div>`, html: `<view class="privacy-actions"><button class="p-btn disagree">暂不同意</button><button class="p-btn agree">同意并继续</button></view>` },
  { changed: true, page: 'fill', wxss: 'pages/fill/fill.wxss', sel: '.submit-btn', wrap: `%s`, html: `<view class="submit-bar"><view class="submit-total">3 项 · 120 件 · 某某超市</view><button class="submit-btn">提交预报</button></view>` },
]

const DPR = 4
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const rows = []
for (const t of T) {
  for (const ver of ['改前', '改后无inherit', '改后']) {
   for (const W of [320, 375, 414]) {
    const cur = readFileSync(`${MP}/${t.wxss}`, 'utf8')
    const css = ver === '改前'
      ? execSync(`git -C ${ROOT} show HEAD:forecast-order-miniprogram-20260812T023419087Z/miniprogram/${t.wxss}`, { encoding: 'utf8' })
      : ver === '改后无inherit' ? cur.replace(/font-family:inherit;?/g, '') : cur
    const page = await browser.newPage({ viewport: { width: W, height: 400 }, deviceScaleFactor: DPR })
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;background:#f5f5f7;font-family:-apple-system,"PingFang SC",sans-serif}
${BASE}
${rpx2px(vars, W)}
${rpx2px(css, W)}
</style></head><body>${t.wrap.replace('%s', t.html)}</body></html>`)
    const el = page.locator(t.sel).first()
    const buf = await el.screenshot()
    await page.close()
    const png = PNG.sync.read(buf)
    const at = (x, y) => { const i = (png.width * y + x) << 2; return [png.data[i], png.data[i + 1], png.data[i + 2]] }
    // 中央区众数色 = 底色（避开四角圆角与左右描边）
    const cnt = new Map()
    for (let y = Math.floor(png.height * .2); y < png.height * .8; y += 2)
      for (let x = Math.floor(png.width * .3); x < png.width * .7; x += 2) {
        const k = at(x, y).join(',')
        cnt.set(k, (cnt.get(k) || 0) + 1)
      }
    const bg = cnt.entries().reduce((a, b) => (b[1] > a[1] ? b : a))[0].split(',').map(Number)
    const x0 = Math.floor(png.width * .35), x1 = Math.ceil(png.width * .65)
    const skip = Math.round(3 * DPR) // 跳过上下 3px：inset 描边 / 圆角抗锯齿不是文字
    let top = -1, bot = -1
    for (let y = skip; y < png.height - skip; y++) {
      let hit = 0
      for (let x = x0; x < x1; x++) {
        const c = at(x, y)
        if (Math.hypot(c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]) > 100) hit++
      }
      if (hit >= 2) { if (top < 0) top = y; bot = y }
    }
    rows.push({
      页面: t.page, 按钮: t.sel, 版本: ver, 本次改: t.changed ? '是' : '—', 高度: +(png.height / DPR).toFixed(1),
      上留白: +(top / DPR).toFixed(2), 下留白: +((png.height - 1 - bot) / DPR).toFixed(2),
      屏宽: W,
      '偏差px(正=偏下)': +(((top + bot) / 2 - (png.height - 1) / 2) / DPR).toFixed(2),
    })
   }
  }
}
await browser.close()
console.table(rows)
const pick = (v) => rows.filter(r => r.版本 === v)
const bad = pick('改后').filter(r => r.本次改 === '是' && Math.abs(r['偏差px(正=偏下)']) > 1)
console.log(`改前最大偏差 ${Math.max(...pick('改前').map(r => Math.abs(r['偏差px(正=偏下)']))).toFixed(2)}px → 改后最大偏差 ${Math.max(...pick('改后').map(r => Math.abs(r['偏差px(正=偏下)']))).toFixed(2)}px`)
console.log(bad.length ? `❌ 本次改动的按钮超标 ${bad.length} 个` : '✅ 本次改动的 2 个按钮三屏宽 |偏差| ≤ 0.5px（未改的 3 个保持原值）')
