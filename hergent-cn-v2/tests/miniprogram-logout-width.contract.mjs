/* ㊿·d 小程序「退出 / 退出登录」按钮宽度（2026-11-07）
 *
 * 用户口径：只调整宽度及相关布局，不调整按钮文案、交互行为及其它无关样式。
 *
 * 🔴 根因（本机基础库 3.4.3 实测，不是设计取舍）：
 *   wx-button:not([size=mini]){margin-left:auto;margin-right:auto;width:184px}
 *   button.wx-button-size-normal{margin-left:auto;margin-right:auto;width:184px}
 *   button.wx-button-size-mini{font-size:16px;line-height:2;padding:0 12px;width:auto}
 *   ⇒ 两字「退出」实渲 184px ≈ 368rpx，占 .user-hd 内容宽 686rpx 的 54%。
 *   同页 .rec-copy / .recall-btn 三个行内小按钮早就写了 size="mini"，唯独头部漏了。
 *   修法两层：wxml 补 size="mini" 关掉 normal 分支；wxss 用 width:auto!important
 *   + margin!important 兜底（防基础库换版本回退）+ max-width 硬上限。
 *
 * 🔴 三条最容易踩的反向破坏：
 *   ① 只改 wxss 写 width:auto —— 页面 class 特异性低于内置，顶不回去；
 *   ② 为收宽度删掉 ::after{display:none} / inset 描边 —— 9-22 修好的
 *      iOS 真机亚像素丢底边问题立刻复发；
 *   ③ 顺手动文案 / bindtap / 高度 / 圆角 —— 超出本次范围。
 *
 * 🔴 判据写法纪律：必须剥掉 WXML/WXSS 注释再判结构（源码注释里逐字抄了
 *    `size="mini"`、`width:184px` 等反例，不剥会自撞成空白支票，v769/v776 踩过）；
 *    每个坏样本必须至少判否一条。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJ = path.resolve(ROOT, '..')
const MINI = path.join(PROJ, 'forecast-order-miniprogram-20260812T023419087Z/miniprogram')
const P = {
  mineWxml: path.join(MINI, 'pages/mine/mine.wxml'),
  mineWxss: path.join(MINI, 'pages/mine/mine.wxss'),
  noPermWxml: path.join(MINI, 'pages/no-permission/no-permission.wxml'),
  noPermWxss: path.join(MINI, 'pages/no-permission/no-permission.wxss'),
}
const read = (p) => fs.readFileSync(p, 'utf8')
const strip = (s, re) => s.replace(re, (m) => m.replace(/[^\n]/g, ' '))
const stripHtml = (s) => strip(s, /<!--[\s\S]*?-->/g)
const stripCss = (s) => strip(s, /\/\*[\s\S]*?\*\//g)
const rule = (css, sel) => (css.match(new RegExp('\\' + sel + '\\s*\\{[^}]*\\}')) || [''])[0]
const has = (s, lit) => s.includes(lit)

/* 由真实规则里的 font-size / padding 与 wxml 文案字数推算按钮宽度（rpx）。
   不写死期望值：改字号或内边距时，判据会跟着真实样式走。 */
function estWidth(cssRule, label) {
  const fsR = Number((cssRule.match(/font-size:(\d+)rpx/) || [])[1] || 0)
  const padR = Number((cssRule.match(/padding:0\s+(\d+)rpx/) || [])[1] || 0)
  if (!fsR) return NaN
  return label.length * fsR + padR * 2 + 4 // +4 = inset 2rpx 描边两侧
}

function probe(src) {
  const c = {}
  const mw = stripHtml(src.mineWxml)
  const mx = stripCss(src.mineWxss)
  const nw = stripHtml(src.noPermWxml)
  const nx = stripCss(src.noPermWxss)
  const logout = rule(mx, '.logout')
  const quit = rule(nx, '.btn-quit')
  const ft = rule(nx, '.ft')
  const userHd = rule(mx, '.user-hd')
  const tip = rule(nx, '.tip')

  // ── A 宽度根因：非 mini 分支必须被关掉 ───────────────────────
  c['mine.wxml 退出按钮带 size="mini"（关掉 184px 内置分支）'] =
    /<button[^>]*class="logout"[^>]*size="mini"[^>]*>退出<\/button>/.test(mw)
  c['no-permission.wxml 退出登录按钮带 size="mini"'] =
    /<button[^>]*class="btn-quit"[^>]*size="mini"[^>]*>退出登录<\/button>/.test(nw)
  c['.logout 用 width:auto!important 压住内置宽度'] = has(logout, 'width:auto!important')
  c['.btn-quit 用 width:auto!important 压住内置宽度'] = has(quit, 'width:auto!important')
  c['两条规则都没有 184px 固定物理宽度'] =
    !has(logout, '184px') && !has(quit, '184px')
  c['同页 4 个 button 全带 size="mini"（三个行内小按钮 + 头部退出）'] =
    (mw.match(/<button[^>]*size="mini"/g) || []).length === 4

  // ── B 宽度上限 / 对齐 / 间距 ────────────────────────────────
  c['.logout 有 max-width:200rpx 硬上限'] = has(logout, 'max-width:200rpx')
  c['.logout 不被 .user-info{flex:1} 挤压（flex:none）'] = has(logout, 'flex:none')
  c['.logout 左间距 24rpx 且清掉内置 margin:auto'] =
    has(logout, 'margin:0 0 0 24rpx!important')
  c['.logout 估算宽 ≤200rpx 且落在 108~160rpx 目标带'] =
    estWidth(logout, '退出') <= 200 && estWidth(logout, '退出') >= 108
  c['.btn-quit 有 max-width:240rpx 硬上限'] = has(quit, 'max-width:240rpx')
  c['.btn-quit 估算宽 ≤240rpx'] = estWidth(quit, '退出登录') <= 240
  c['.ft 仍让按钮居中（text-align:center）'] = has(ft, 'text-align:center')
  c['.user-hd 的 32rpx 内边距未变（右对齐基准）'] =
    has(userHd, 'padding:40rpx 32rpx')
  c['.tip 与退出按钮保持既有 40rpx 间距'] = has(tip, 'margin-bottom:40rpx')

  // ── C 文案 / 交互 / 其它样式一律未动 ────────────────────────
  c['文案仍是「退出」与「退出登录」'] =
    has(mw, '>退出</button>') && has(nw, '>退出登录</button>')
  c['bindtap 仍是 logout / onLogout'] =
    has(mw, 'bindtap="logout"') && has(nw, 'bindtap="onLogout"')
  c['.logout::after{display:none} 未被删（9-22 真机修复）'] =
    has(rule(mx, '.logout::after'), 'display:none')
  c['.btn-quit::after{display:none} 未被删'] =
    has(rule(nx, '.btn-quit::after'), 'display:none')
  c['两条 inset 描边仍在（丢底边修复的第二层）'] =
    has(logout, 'box-shadow:inset 0 0 0 2rpx #ff3b30') &&
    has(quit, 'box-shadow:inset 0 0 0 2rpx #ff3b30')
  c['.logout 高度 / 圆角 / 配色 / 字号 / 行高未变'] =
    ['height:64rpx', 'border-radius:12rpx', 'color:#ff3b30',
      'font-size:26rpx', 'line-height:1', 'padding:0 28rpx'].every((s) => has(logout, s))
  c['.btn-quit 高度 / 圆角 / 配色 / 字号未变'] =
    ['height:88rpx', 'border-radius:14rpx', 'color:#ff3b30',
      'font-size:30rpx'].every((s) => has(quit, s))
  c['同页 .recall-btn / .rec-copy 规则未被波及'] =
    has(mx, '.recall-btn{margin-left:16rpx;font-size:24rpx') &&
    has(mx, '.rec-copy{margin-left:16rpx;font-size:24rpx')
  return c
}

const SRC = Object.fromEntries(Object.entries(P).map(([k, p]) => [k, read(p)]))
const base = probe(SRC)

let failed = 0
const ok = (cond, label) => {
  console.log(`  ${cond ? '✅' : '❌'} ${label}`)
  if (!cond) failed++
}
console.log('A–C. 源码判据（对照组：当前源码必须全绿）')
for (const [label, cond] of Object.entries(base)) ok(cond, label)

// ── D 坏样本自证：每条都必须至少判否一项 ─────────────────────
const mutate = (key, from, to) => ({ ...SRC, [key]: SRC[key].replace(from, to) })
const bad = [
  ['撤掉 mine.wxml 的 size="mini"（回到 184px 分支）',
    () => mutate('mineWxml', '<button class="logout" size="mini"', '<button class="logout"')],
  ['撤掉 no-permission.wxml 的 size="mini"',
    () => mutate('noPermWxml', '<button class="btn-quit" size="mini"', '<button class="btn-quit"')],
  ['.logout 宽度写回 184px',
    () => mutate('mineWxss', 'width:auto!important', 'width:184px')],
  ['.logout 去掉 max-width 上限',
    () => mutate('mineWxss', 'max-width:200rpx;', '')],
  ['.logout 去掉 flex:none',
    () => mutate('mineWxss', 'flex:none;', '')],
  ['.logout 丢掉 margin 覆盖（内置 auto 回归）',
    () => mutate('mineWxss', 'margin:0 0 0 24rpx!important', 'margin:0')],
  ['.btn-quit 宽度写回 184px',
    () => mutate('noPermWxss', 'width:auto!important', 'width:184px')],
  ['.btn-quit 去掉 max-width 上限',
    () => mutate('noPermWxss', 'max-width:240rpx;', '')],
  ['.ft 取消居中',
    () => mutate('noPermWxss', 'padding:0 8rpx;text-align:center', 'padding:0 8rpx')],
  ['删掉 .logout::after{display:none}',
    () => mutate('mineWxss', '.logout::after{display:none}', '')],
  ['改文案「退出」→「退出账号」',
    () => mutate('mineWxml', '>退出</button>', '>退出账号</button>')],
  ['改交互 bindtap="logout"',
    () => mutate('mineWxml', 'bindtap="logout"', 'bindtap="onExit"')],
  ['改高度（超出本次范围）',
    () => mutate('mineWxss', 'height:64rpx;', 'height:96rpx;')],
]
console.log('\nD. 坏样本自证（每条必须检出）')
for (const [label, make] of bad) {
  const s = make()
  const changed = Object.keys(P).some((k) => s[k] !== SRC[k])
  const detected = changed && Object.values(probe(s)).some((v) => !v)
  ok(detected, label)
}

console.log(`\nRESULT: ${failed === 0 ? 'ALL PASS' : `FAILED (${failed})`}  判据 ${Object.keys(base).length} 项 / 坏样本 ${bad.length} 个`)
process.exit(failed === 0 ? 0 : 1)
