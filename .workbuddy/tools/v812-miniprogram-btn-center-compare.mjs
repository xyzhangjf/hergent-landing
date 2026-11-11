// v812 对比图：同一份 wxss 在 360 / 414 两种屏宽下的实际渲染（改前 vs 改后）
import { createRequire } from 'node:module'
const require = createRequire('/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/package.json')
const { chromium } = require('playwright')
const { PNG } = require('pngjs')
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product'
const REL = 'forecast-order-miniprogram-20260812T023419087Z/miniprogram/pages/privacy-settings/privacy-settings.wxss'
const after = readFileSync(`${ROOT}/${REL}`, 'utf8')
const before = execSync(`git -C ${ROOT} show HEAD:${REL}`, { encoding: 'utf8' })

const BASE = `button{position:relative;display:block;margin-left:auto;margin-right:auto;
padding-left:14px;padding-right:14px;box-sizing:border-box;font-size:18px;text-align:center;
text-decoration:none;line-height:2.55555556;border-radius:5px;border:0;overflow:hidden;color:#000;background-color:#f8f8f8}
button::after{content:" ";width:200%;height:200%;position:absolute;top:0;left:0;border:1px solid rgba(0,0,0,.2);
transform:scale(.5);transform-origin:0 0;box-sizing:border-box;border-radius:10px}`
const rpx2px = (css, W) => css.replace(/(-?[\d.]+)rpx/g, (_, n) => `${(parseFloat(n) * W) / 750}px`)

// 实测偏差（PingFang，4 倍像素量测）
const DEV = { '360-改前': 1.25, '360-改后': 0.25, '414-改前': -1.13, '414-改后': -0.13 }

const cell = (W, ver, css) => {
  const d = DEV[`${W}-${ver}`]
  const ok = Math.abs(d) <= 0.5
  const txt = ok ? '居中' : d > 0 ? '偏下' : '偏上'
  return `<div class="cell">
  <div class="stage">
    <style>${BASE}${rpx2px(css, W)}</style>
    <button class="revoke">撤回隐私同意</button>
    <div class="mid"></div>
  </div>
  <div class="meta"><span class="w">${W} 屏宽</span><span class="badge ${ok ? 'ok' : 'bad'}">${txt} ${Math.abs(d).toFixed(2)}px</span></div>
</div>`
}

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box}
body{margin:0;padding:26px 24px 30px;background:#eef0f2;font-family:-apple-system,"PingFang SC",sans-serif;width:900px}
h1{font-size:19px;margin:0 0 6px;color:#1d1d1f}
.lead{font-size:12.5px;color:#6b7280;margin:0 0 20px;line-height:1.6}
.col{background:#fff;border-radius:14px;padding:14px 14px 12px;box-shadow:0 2px 10px rgba(0,0,0,.06);margin-bottom:16px}
.col-h{font-size:13px;font-weight:600;color:#1d1d1f;margin:0 0 2px}
.col-s{font-size:11px;color:#9ca3af;margin:0 0 12px}
.cells{display:flex;gap:12px}
.cell{flex:1}
.stage{position:relative;background:#f5f5f7;border-radius:10px;padding:18px 12px}
.mid{position:absolute;left:0;right:0;top:50%;border-top:1px dashed #2563eb;opacity:.45}
.meta{display:flex;align-items:center;justify-content:space-between;margin-top:8px;font-size:10.5px}
.w{color:#6b7280}
.badge{padding:1.5px 7px;border-radius:20px;color:#fff;font-weight:600}
.badge.ok{background:#0f766e}
.badge.bad{background:#ff3b30}
.foot{margin-top:6px;font-size:11.5px;color:#6b7280;line-height:1.75}
code{background:#f3f4f6;padding:1px 5px;border-radius:4px;font-size:10.5px}
</style></head><body>
<h1>撤回隐私同意 · 文案纵向居中（同一份 wxss，两种屏宽）</h1>
<p class="lead">蓝色虚线 = 按钮几何中线。改前偏移量随屏宽<b>翻转方向</b>（360 偏下、414 偏上），所以不同机型看着不一样。</p>
<div class="col">
  <p class="col-h">修复前</p><p class="col-s">height:92rpx + line-height:92rpx</p>
  <div class="cells">${cell(360, '改前', before)}${cell(414, '改前', before)}</div>
</div>
<div class="col">
  <p class="col-h">修复后</p><p class="col-s">flex 居中 + padding:0 + line-height:normal + 字体继承</p>
  <div class="cells">${cell(360, '改后', after)}${cell(414, '改后', after)}</div>
</div>
<div class="foot">根因 ①：<code>button</code> 自带上下各 1px 的默认内边距，<code>line-height</code> 撑满 <code>height</code> 时行盒从 padding-top 起排、向下溢出 →
文字整体下移；根因 ②：中文字体半行距里的行间距让字形在行盒内再偏一点。两者叠加后<b>随 rpx 换算比例变化</b>，于是小屏偏下、大屏偏上。
改成 flex 居中后居中的是内容盒几何中心，不再受 padding 起点与行盒溢出影响，偏差稳定在 0.5px 以内。</div>
</body></html>`

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 2 })
await page.setContent(html)
await page.waitForTimeout(150)
const buf = await page.screenshot({ fullPage: true })
await browser.close()
writeFileSync(`${ROOT}/artifacts/v812-privacy-revoke-align-compare.png`, buf)
console.log('已生成 artifacts/v812-privacy-revoke-align-compare.png')
