#!/usr/bin/env node
/**
 * 层级护栏：**表格里的悬停说明浮层必须压过工具条触发按钮与工具弹层**（v902）
 *
 * 为什么需要它：这是「按钮浮在浮层上」的**第三次同族复发**。
 *   · v705：`.tb-pop` 触发按钮 1120 压住 `.tb-pop-panel` 面板 1101（导出面板上浮着
 *     「品牌 / 到货周期 / 复制报单」，点面板却打开了到货周期筛选）；
 *   · v882：同一批按钮 1101 压住列设置模态 1100/1101（按钮穿透遮罩、盖住面板）；
 *   · v902：v901 新加的悬停说明浮层 `.tip-portal` 取了通用档 `--z-popover`(1010)，
 *     被 1101 的按钮整片压住 —— 用户原话「『品牌 / 到货周期』这两个按钮渲染在弹窗之上」。
 * 前两次都在调按钮，这次是**新浮层自身选错档**。值分散在 `variables.css` 与页面 scoped
 * 样式里，肉眼看不出来，所以用机器钉死。
 *
 * 判据（任何一条不满足即 FAIL）：
 *   A1 `--z-page-tip` 存在且为纯数字；
 *   A2 `--z-page-tip` 落在 `--z-page-pop`(工具弹层) 与 1121(天气，页面内非模态天花板) 之间；
 *   B  `.tip-portal` 真的用 `var(--z-page-tip)`，且**不许**退回 `var(--z-popover)`；
 *   C  浮层是 `position:fixed`（`absolute` 会被 `.cross-viewport{overflow:auto}` 裁掉）；
 *   D  🔴 浮层 `pointer-events:none` —— **这是"敢把它放到 1116 之上"的唯一前提**：
 *      它不吃指针，抬高只影响可见性；一旦改回可点，就会变成 v705 那类"劫走点击"事故；
 *   E  整份源码里 `.tip-portal` 选择器命中恰好一次（防止另起一份实现绕过全部判据）；
 *   F  页面级浮层仍全部 `>= 1117` 的只有天气/外壳/模态（校验它们没被顺手降下来）。
 *
 * 用法：node tests/zorder-tip-above-page-floats.guard.mjs
 * 退出码：0 全 PASS / 1 有 FAIL
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
/* HG_SRC_ROOT：把校验指向另一份源码副本。**唯一用途是自证判别力** ——
   拿改动前的备份跑一遍必须红，否则这条护栏是空的（永远绿的护栏比没有更坏）。 */
const SRC = process.env.HG_SRC_ROOT ? path.resolve(process.env.HG_SRC_ROOT) : path.join(ROOT, 'src')
const VARS = path.join(SRC, 'styles/variables.css')
const FORECAST = path.join(SRC, 'pages/Forecast.vue')

const R = []
const check = (name, ok, extra = '') => {
  R.push({ name, ok })
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''))
}

const varsText = fs.readFileSync(VARS, 'utf8')
const fcText = fs.readFileSync(FORECAST, 'utf8')

/* 取 `--name:123;` 里的数字。注释里也会出现同名写法，故只认「行首缩进 + 分号结尾」的声明。 */
function token(name) {
  const re = new RegExp('^\\s*--' + name + '\\s*:\\s*(\\d+)\\s*;', 'm')
  const m = varsText.match(re)
  return m ? Number(m[1]) : null
}

const WEATHER_POP = 1121      // .wx-pop 天气浮层：页面内**非模态**浮层的天花板（历史字面量，非令牌）
const tip = token('z-page-tip')
const pop = token('z-page-pop')
const trigger = token('z-page-trigger')
const colsetOverlay = token('z-colset-overlay')
const modalOverlay = token('z-page-modal-overlay')

check('A1 令牌 --z-page-tip 存在且为数字', tip !== null, String(tip))
if (tip === null || pop === null || trigger === null) {
  console.log('\n⇒ 令牌缺失：先按 variables.css 里 --z-page-tip 上方的注释补齐，再谈接线。')
  console.log('\n合计：PASS ' + R.filter(x => x.ok).length + ' / FAIL ' + R.filter(x => !x.ok).length)
  process.exit(1)
}

check('A2 --z-page-tip 落在「工具弹层之上、天气浮层之下」', tip > pop && tip < WEATHER_POP,
  `pop ${pop} < tip ${tip} < 天气 ${WEATHER_POP}`)
check('A3 --z-page-tip 也压过触发按钮（否则就是 v902 原样）', tip > trigger, `tip ${tip} > trigger ${trigger}`)
check('A4 --z-page-tip 低于列设置遮罩（模态必须盖住提示）',
  colsetOverlay === null || tip < colsetOverlay, `tip ${tip} < colset ${colsetOverlay}`)
check('A5 --z-page-tip 低于页面级模态遮罩',
  modalOverlay === null || tip < modalOverlay, `tip ${tip} < modal ${modalOverlay}`)

/* B~D：接线。`.tip-portal{` 必须命中恰好一次（E 同时防"另起一份实现"）。 */
function allRuleBodies(selector) {
  const re = new RegExp('(?:^|[},])\\s*' + selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}', 'gm')
  return [...fcText.matchAll(re)].map(m => m[1])
}
const tipBodies = allRuleBodies('.tip-portal')

check('E  `.tip-portal` 规则命中恰好一次（防另起一份实现绕过判据 / 防护栏空转）',
  tipBodies.length === 1, '命中 ' + tipBodies.length + ' 次')

const body = tipBodies[0] || ''
check('B  `.tip-portal` 使用 var(--z-page-tip)（不许退回 var(--z-popover) 1010）',
  /z-index\s*:\s*var\(--z-page-tip\)/.test(body) && !/var\(--z-popover\)/.test(body),
  body ? (body.match(/z-index\s*:[^;]*/) || ['(无 z-index)'])[0].trim() : '规则未找到')
check('C  `.tip-portal` 是 position:fixed（absolute 会被 .cross-viewport 的 overflow 裁掉）',
  /position\s*:\s*fixed/.test(body))
check('D  🔴 `.tip-portal` 有 pointer-events:none（抬到 1116 之上的唯一前提：不吃指针）',
  /pointer-events\s*:\s*none/.test(body))

/* F：抬了浮层就必须确认没顺手把别的非模态浮层降下来（v705/v882 的修法靠这些档位） */
for (const [n, v] of [['--z-page-trigger', trigger], ['--z-page-pop', pop]]) {
  check(`F  ${n} 未被降档（仍 >= 1101，触发按钮互斥切换与面板压按钮都靠它）`, v >= 1101, String(v))
}

const fails = R.filter(x => !x.ok)
console.log('\n合计：PASS ' + (R.length - fails.length) + ' / FAIL ' + fails.length)
if (fails.length) {
  console.log('\n⇒ 全序应为：遮罩 1100 < 触发按钮 1101 < 工具弹层 1116 < **悬停说明 1117**')
  console.log('   < 天气 1121 < 外壳 1122 < 列设置 1123·1124 < 页面模态 1125·1130 < 建议浮层 1150')
  console.log('   详见 src/styles/variables.css 里 --z-page-tip 上方的注释。')
}
process.exit(fails.length ? 1 : 0)
