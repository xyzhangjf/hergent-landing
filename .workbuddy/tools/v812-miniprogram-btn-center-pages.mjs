// v812 逐页对比图：隐私设置 / 登录 / 填报 三处按钮，左=改前 右=改后（均为真实 wxss 渲染）
import { createRequire } from 'node:module'
const require = createRequire('/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/package.json')
const { chromium } = require('playwright')
const { PNG } = require('pngjs')
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product'
const MP = `${ROOT}/forecast-order-miniprogram-20260812T023419087Z/miniprogram`
const PAGE = 'forecast-order-miniprogram-20260812T023419087Z/miniprogram'
const W = 375
const vars = readFileSync(`${MP}/app.wxss`, 'utf8').match(/page\{[\s\S]*?\}/)[0].replace(/^page/, ':root')

const BASE = `button{position:relative;display:block;margin-left:auto;margin-right:auto;
padding-left:14px;padding-right:14px;box-sizing:border-box;font-size:18px;text-align:center;
text-decoration:none;line-height:2.55555556;border-radius:5px;border:0;overflow:hidden;width:184px;color:#000;background-color:#f8f8f8}
button::after{content:" ";width:200%;height:200%;position:absolute;top:0;left:0;border:1px solid rgba(0,0,0,.2);
transform:scale(.5);transform-origin:0 0;box-sizing:border-box;border-radius:10px}
button[size=mini]{display:inline-block;line-height:2.3;font-size:13px;padding:0 1.34em}`
const rpx = (css) => css.replace(/(-?[\d.]+)rpx/g, (_, n) => `${(parseFloat(n) * W) / 750}px`)

const WXSS = ['pages/privacy-settings/privacy-settings.wxss', 'pages/login/login.wxss', 'pages/fill/fill.wxss']
const cssOf = (ver) => WXSS.map(f => ver === '改前'
  ? execSync(`git -C ${ROOT} show HEAD:${PAGE}/${f}`, { encoding: 'utf8' })
  : readFileSync(`${MP}/${f}`, 'utf8')).join('\n')

// 实测偏差（320/375/414 屏宽，4 倍像素扫描，PingFang）
const DEV = {
  '改前': { revoke: [0.38, 0.50, -1.13], pbtn: [-1.88, -0.13, -1.25], submit: [-0.50, -0.88, -1.00] },
  '改后': { revoke: [0.38, 0.50, -0.13], pbtn: [0.13, -0.13, -0.25], submit: [-0.50, 0.13, 0.00] },
}
const fmt = (a) => a.map(v => (v > 0 ? '+' : '') + v.toFixed(2)).join(' / ')
const ok = (a) => a.every(v => Math.abs(v) <= 0.5)

const html = (ver, css) => `<!doctype html><html><head><meta charset="utf-8"><style>
${BASE}
${rpx(vars)}
${rpx(css)}
html,body{margin:0;padding:0;background:#eef0f2;font-family:-apple-system,"PingFang SC",sans-serif;width:${W}px}
.lead{font-size:15px;font-weight:700;color:#1d1d1f;padding:14px 16px 10px}
.lead span{font-weight:400;font-size:11px;color:#6b7280;display:block;margin-top:3px}
.grp{background:#fff;margin:0 10px 12px;border-radius:12px;padding:12px}
.grp-t{font-size:12px;font-weight:600;color:#1d1d1f}
.grp-d{font-size:10.5px;color:#9ca3af;margin:2px 0 10px}
.stage{background:#f5f5f7;border-radius:8px;padding:14px 16px}
.v{display:flex;align-items:center;justify-content:space-between;margin-top:8px;font-size:10px}
.v .n{color:#6b7280}
.v .b{padding:1px 6px;border-radius:12px;color:#fff;font-weight:600}
.v .b.ok{background:#0f766e}
.v .b.bad{background:#ff3b30}
</style></head><body>
<div class="lead">${ver}<span>320 / 375 / 414 三屏宽偏差，正数=偏下</span></div>

<div class="grp">
  <div class="grp-t">隐私设置 · 撤回隐私同意</div>
  <div class="grp-d">原 height:92rpx + line-height:92rpx（未重置上下 padding）</div>
  <div class="stage"><button class="revoke">撤回隐私同意</button></div>
  <div class="v"><span class="n">偏差 px</span><span class="b ${ok(DEV[ver].revoke) ? 'ok' : 'bad'}">${fmt(DEV[ver].revoke)}</span></div>
</div>

<div class="grp">
  <div class="grp-t">登录 · 同意并继续</div>
  <div class="grp-d">原 flex:1 + height/line-height 等值</div>
  <div class="stage"><view class="privacy-actions"><button class="p-btn disagree">暂不同意</button><button class="p-btn agree">同意并继续</button></view></div>
  <div class="v"><span class="n">偏差 px</span><span class="b ${ok(DEV[ver].pbtn) ? 'ok' : 'bad'}">${fmt(DEV[ver].pbtn)}</span></div>
</div>

<div class="grp">
  <div class="grp-t">填报 · 提交预报</div>
  <div class="grp-d">原 height/line-height 等值 + 左右 64rpx</div>
  <div class="stage" style="padding:0"><view class="submit-bar"><view class="submit-total">3 项 · 120 件 · 某某超市</view><button class="submit-btn">提交预报</button></view></div>
  <div class="v"><span class="n">偏差 px</span><span class="b ${ok(DEV[ver].submit) ? 'ok' : 'bad'}">${fmt(DEV[ver].submit)}</span></div>
</div>
</body></html>`

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const shots = {}
for (const ver of ['改前', '改后']) {
  const p = await browser.newPage({ viewport: { width: W, height: 620 }, deviceScaleFactor: 2 })
  await p.setContent(html(ver, cssOf(ver)))
  await p.waitForTimeout(120)
  shots[ver] = PNG.sync.read(await p.screenshot({ fullPage: true }))
  await p.close()
}
await browser.close()

// 横拼两张（左改前 / 右改后）
const gap = 12
const A = shots['改前'], B = shots['改后']
const out = new PNG({ width: A.width + gap + B.width, height: Math.max(A.height, B.height) })
for (let i = 0; i < out.data.length; i += 4) { out.data[i] = 238; out.data[i + 1] = 240; out.data[i + 2] = 242; out.data[i + 3] = 255 }
const blit = (src, dx) => {
  for (let y = 0; y < src.height; y++)
    for (let x = 0; x < src.width; x++) {
      const si = (src.width * y + x) << 2, di = (out.width * (y) + x + dx) << 2
      out.data[di] = src.data[si]; out.data[di + 1] = src.data[si + 1]
      out.data[di + 2] = src.data[si + 2]; out.data[di + 3] = 255
    }
}
blit(A, 0); blit(B, A.width + gap)
const file = `${ROOT}/artifacts/v812-miniprogram-btn-center-compare.png`
writeFileSync(file, PNG.sync.write(out))
console.log('已生成', file, `${out.width}x${out.height}`)
