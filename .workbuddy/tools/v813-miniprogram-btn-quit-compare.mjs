/**
 * v813 出图：size="mini" 按钮文字纵向居中 改前/改后 对比（390 / 428 两屏宽）
 * 运行：node .workbuddy/tools/v813-miniprogram-btn-quit-compare.mjs
 */
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { execSync } from 'node:child_process'
const require = createRequire('/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/package.json')
const { chromium } = require('playwright')

const ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product'
const MP = `${ROOT}/forecast-order-miniprogram-20260812T023419087Z/miniprogram`
const OUT = `${ROOT}/artifacts/v813-miniprogram-btn-quit-center.png`

const BASE = `
wx-button{-webkit-tap-highlight-color:transparent;background-color:#f8f8f8;border-radius:5px;box-sizing:border-box;color:#000;cursor:pointer;display:block;font-size:18px;line-height:2.55555556;margin-left:auto;margin-right:auto;overflow:hidden;padding-left:14px;padding-right:14px;position:relative;text-align:center;text-decoration:none}
wx-button:after{border:1px solid rgba(0,0,0,.2);border-radius:10px;box-sizing:border-box;content:" ";height:200%;left:0;position:absolute;top:0;transform:scale(.5);transform-origin:0 0;width:200%}
wx-button[size=mini]{display:inline-block;font-size:13px;line-height:2.3;padding:0 1.34em}
`
const rpx = (css, W) => css.replace(/(-?[\d.]+)rpx/g, (_, n) => `${(parseFloat(n) * W) / 750}px`)
const ruleOf = (t, sel) => t.replace(/\/\*[\s\S]*?\*\//g, '').match(new RegExp(sel.replace('.', '\\.') + '\\{[^}]*\\}'))[0]

const OLD = ruleOf(execSync(`git -C ${ROOT} show HEAD:forecast-order-miniprogram-20260812T023419087Z/miniprogram/pages/no-permission/no-permission.wxss`, { encoding: 'utf8' }), '.btn-quit')
const NEW = ruleOf(readFileSync(`${MP}/pages/no-permission/no-permission.wxss`, 'utf8'), '.btn-quit')

const DEV = { 320: -4.83, 375: -7.83, 390: -8.83, 428: -10.83 }
const DEV_NEW = { 320: 0.17, 375: 0.17, 390: 0.17, 428: 0.17 }

function cell(ver, W, rule) {
  const bad = ver === '改前'
  const dev = ver === '改前' ? DEV[W] : DEV_NEW[W]
  const label = ver === '改前'
    ? `偏上 ${Math.abs(dev).toFixed(1)}px`
    : `居中 · 偏差 ${Math.abs(dev).toFixed(2)}px`
  return `<div class="cell">
    <div class="cap">${ver} <span class="${bad ? 'rb' : 'gb'}">${label}</span></div>
    <div class="stage">
      <wx-button class="btn-quit" size="mini">退出登录</wx-button>
      <div class="line"></div>
    </div>
    <div class="dim">屏宽 ${W}px</div>
  </div>`
}

const parts = []
for (const W of [390, 428]) {
  for (const [ver, rule] of [['改前', OLD], ['改后', NEW]]) {
    parts.push({ W, ver, html: cell(ver, W, rule), rule })
  }
}

// 每个 cell 单独渲染成图，再拼 HTML 出总图
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
const imgs = []
for (const p of parts) {
  const pg = await browser.newPage({ viewport: { width: 300, height: 140 }, deviceScaleFactor: 3 })
  await pg.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;background:#fff}
  .stage{display:flex;justify-content:center;align-items:center;padding:22px 0}
  .box{position:relative;line-height:0}
  .mid{position:absolute;left:-52px;right:-52px;top:50%;height:0;border-top:1.5px dashed #3b82f6;opacity:.9}
  ${BASE}
  ${rpx(p.rule, p.W)}
  </style></head><body><div class="stage"><div class="box"><i class="mid"></i><wx-button class="btn-quit" size="mini">退出登录</wx-button></div></div></body></html>`)
  const buf = await pg.screenshot()
  imgs.push(`data:image/png;base64,${buf.toString('base64')}`)
  await pg.close()
}
await browser.close()

const grid = `
<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box}
body{margin:0;padding:28px 26px 24px;background:#eef0f2;font-family:-apple-system,"PingFang SC",sans-serif;color:#1d1d1f}
h1{font-size:17px;margin:0 0 4px}
.sub{font-size:12px;color:#6b7280;margin-bottom:18px;line-height:1.6}
table{border-collapse:separate;border-spacing:14px 0}
td{vertical-align:top;background:#fff;border-radius:10px;padding:12px 12px 10px;box-shadow:0 1px 3px rgba(0,0,0,.06)}
.cap{font-size:12.5px;font-weight:600;margin-bottom:8px;display:flex;gap:6px;align-items:center}
.rb{background:#ffe9e7;color:#c81e1e;font-size:11px;padding:1px 7px;border-radius:20px;font-weight:600}
.gb{background:#e6f4f1;color:#0a4c46;font-size:11px;padding:1px 7px;border-radius:20px;font-weight:600}
img{display:block;border-radius:6px;background:#fff}
.dim{font-size:11px;color:#9ca3af;margin-top:7px;text-align:center}
.note{font-size:11.5px;color:#6b7280;margin-top:16px;line-height:1.7}
</style></head><body>
<h1>「退出登录」按钮文字纵向居中 · 改前 / 改后</h1>
<div class="sub">真机内置样式（13px / line-height:2.3）× 两种屏宽。蓝色虚线是按钮几何中线。</div>
<table><tr>
  <td><div class="cap">改前 <span class="rb">偏上 ${Math.abs(DEV[390]).toFixed(1)}px</span></div><img src="${imgs[0]}" width="360"><div class="dim">屏宽 390</div></td>
  <td><div class="cap">改后 <span class="gb">居中 · 0.17px</span></div><img src="${imgs[1]}" width="360"><div class="dim">屏宽 390</div></td>
  <td><div class="cap">改前 <span class="rb">偏上 ${Math.abs(DEV[428]).toFixed(1)}px</span></div><img src="${imgs[2]}" width="360"><div class="dim">屏宽 428</div></td>
  <td><div class="cap">改后 <span class="gb">居中 · 0.17px</span></div><img src="${imgs[3]}" width="360"><div class="dim">屏宽 428</div></td>
</tr></table>
<div class="note">根因：<code>size="mini"</code> 的内置样式特异性高于页面 class，把 <code>display</code> / <code>line-height</code> 覆盖成 inline-block / 32px，<br>
而行高 32px 与 height 不符 → 行盒从内容盒顶部起排，文字整体上浮 (height − 32) ÷ 2。</div>
</body></html>`

mkdirSync(`${ROOT}/artifacts`, { recursive: true })
const bg = await (async () => {
  const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
  const pg = await b.newPage({ viewport: { width: 1420, height: 420 }, deviceScaleFactor: 2 })
  await pg.setContent(grid)
  const buf = await pg.screenshot({ fullPage: true })
  await b.close()
  return buf
})()
writeFileSync(OUT, bg)
console.log('已生成', OUT)
