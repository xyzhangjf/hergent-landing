/* ㊿·j　部署自检判据：JS + CSS 双入口（v808，2026-11-08）
   ────────────────────────────────────────────────────────────────────────
   病根（生产实证，用户当场反馈）：
     用户原话「之前部署到生产后，页面上会有一个刷新按钮，现在没有了，所以我怀疑是不是
     还没有部署」。查实：v306c 的部署自检正则只认 `assets/index-*.js`，而那次做的是
     **纯 CSS 手术式部署**（只换 index.html 的 CSS 引用，JS 入口 md5 与线上完全一致）
     ⇒ 「服务器 JS 名 == 当前页面 JS 名」⇒ 判定无新版本 ⇒ 提示永不出现
     ⇒ 老板那个一直开着的标签页永远跑旧 CSS，而且毫无提示。

   🔴 为什么这类缺陷必须靠契约守：
      它连「功能坏」都不是 —— 界面一切正常，只是**新样式永远不生效且没有任何信号**。
      而样式差异（2px 焦点环、色阶偏差）恰恰是最难靠肉眼发现的一类，人会先怀疑"是不是没部署"，
      再怀疑"是不是我眼花"，最后才会想到"自检本身瞎了"。这个排查成本高得离谱。

   🔴 护栏要点：
      ① **实跑**纯函数（`src/composables/updateAssets.js` 零依赖）—— 不是文本正则比对，
         所以"换个地方写死"骗不过去；
      ② **反向坏样本**：把旧正则（只认 .js）跑同一个纯 CSS 变更场景，必须**漏报** ——
         这条断言是"修复确实有必要的证据"，不是修辞；
      ③ 静态三态：useAppUpdate.js 必须 import 判据（不许自己再写一套）、
         App.vue 的提示与刷新动作一个不少（防「删功能冒充修复」）。 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pickAssets, isStale } from '../src/composables/updateAssets.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')
const stripComments = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')

const hookSrc = stripComments(read('src/composables/useAppUpdate.js'))
const appSrc = read('src/App.vue')

let pass = 0, fail = 0
const ok = (cond, msg, extra = '') => {
  if (cond) { pass++; console.log('  ✅ ' + msg) }
  else { fail++; console.log('  ❌ ' + msg + (extra ? '  ← ' + extra : '')) }
}

/* ── 真实形态样本（取自线上 index.html 的实际结构）──────────────────────── */
const REAL_HTML = `<!DOCTYPE html><html><head>
<link rel="icon" type="image/svg+xml" href="/favicon-v3.svg">
<script type="module" crossorigin src="/assets/index-2h5e_Zs0.js"></script>
<link rel="stylesheet" crossorigin href="/assets/index-BndfQp65.css">
</head><body><div id="app"></div></body></html>`

console.log('A. 实跑 pickAssets：从线上真实 HTML 形态取出两类入口')
{
  const a = pickAssets(REAL_HTML)
  ok(a.js === 'index-2h5e_Zs0.js', '取出 JS 入口（含 .js 后缀）', JSON.stringify(a))
  ok(a.css === 'index-BndfQp65.css', '取出 CSS 入口（含 .css 后缀）', JSON.stringify(a))
  ok(a.js !== a.css, '两类入口不会互相串档（同一个名字不会被两处同时收下）')
}

console.log('\nB. 🔴 核心场景：纯 CSS 变更（JS 入口一字未动）必须判「有新版本」')
{
  const cur = pickAssets(REAL_HTML)
  const srvSameCssNewJs = REAL_HTML.replace('index-BndfQp65.css', 'index-Cvrxelbt.css')
  const srv = pickAssets(srvSameCssNewJs)
  ok(srv.js === cur.js, '前提成立：JS 入口两边完全相同', `${srv.js} vs ${cur.js}`)
  ok(srv.css !== cur.css, '前提成立：CSS 入口不同', `${srv.css} vs ${cur.css}`)
  ok(isStale(srv, cur) === true, 'isStale 判为过期（这正是一次 CSS-only 部署）')
}

console.log('\nC. 纯 JS 变更（v306c 原本就能覆盖的场景，不许退化）')
{
  const cur = pickAssets(REAL_HTML)
  const srv = pickAssets(REAL_HTML.replace('index-2h5e_Zs0.js', 'index-BaWS8uD-.js'))
  ok(isStale(srv, cur) === true, 'JS 名不同 ⇒ 判为过期')
}

console.log('\nD. 完全一致 ⇒ 不得误报（否则每次轮询都弹提示，比不提示更糟）')
{
  const cur = pickAssets(REAL_HTML)
  const srv = pickAssets(REAL_HTML)
  ok(isStale(srv, cur) === false, '两类都相同 ⇒ 不提示')
}

console.log('\nE. 只抓到一类时不参与比较（读不到 ≠ 有新版本）')
{
  const cur = pickAssets(REAL_HTML)
  /* 当前页面没拿到 CSS（如被扩展拦截 / 内联样式），服务器有 —— 不能因此判过期 */
  const curNoCss = { js: cur.js, css: '' }
  const srv = pickAssets(REAL_HTML.replace('index-BndfQp65.css', 'index-Crxelbt.css'))
  ok(isStale(srv, curNoCss) === false, '当前 CSS 读不到 ⇒ CSS 那一路跳过，只比 JS（相同）')
  /* 反向：服务器 HTML 里没有 CSS（老包/代理改写过），也不许拿空串去比 */
  const srvNoCss = { js: cur.js, css: '' }
  ok(isStale(srvNoCss, cur) === false, '服务器 CSS 读不到 ⇒ 同样跳过')
}

console.log('\nF. 边界输入不崩（自检失败必须静默，不能打扰用户）')
{
  ok(isStale(null, { js: 'a.js', css: '' }) === false, 'null 入参 ⇒ false，不抛')
  ok(isStale({ js: 'a.js', css: '' }, null) === false, 'null 入参（反向）⇒ false，不抛')
  const e = pickAssets('')
  ok(e.js === '' && e.css === '', '空串 ⇒ 两类都空', JSON.stringify(e))
  ok(pickAssets(null).js === '', 'null ⇒ 不抛，返回空')
  const multi = pickAssets(
    '/assets/index-AAA.js /assets/index-BBB.js /assets/index-CCC.css /assets/index-DDD.css')
  ok(multi.js === 'index-AAA.js', '多个 JS 时取第一个（入口只有一个）', multi.js)
  ok(multi.css === 'index-CCC.css', '多个 CSS 时取第一个', multi.css)
}

console.log('\nG. 🔴 反向坏样本：旧判据（只认 .js）在纯 CSS 变更场景必然漏报')
{
  /* 这就是 v306c 当年的正则，一字不改地放回来 */
  const OLD_RE = /assets\/(index-[A-Za-z0-9_-]+\.js)/
  const oldPick = (t) => { const m = OLD_RE.exec(t); return m ? m[1] : '' }
  const curHtml = REAL_HTML
  const srvHtml = REAL_HTML.replace('index-BndfQp65.css', 'index-Cvrxelbt.css')
  ok(oldPick(srvHtml) === oldPick(curHtml),
    '坏样本自证：旧判据看纯 CSS 变更 ⇒ 两边 JS 名相同（= 漏报）')
  ok(oldPick(srvHtml) !== '' && !/\.css$/.test(oldPick(srvHtml)),
    '坏样本自证：旧判据压根取不到 CSS 名')
  const newStale = isStale(pickAssets(srvHtml), pickAssets(curHtml))
  ok(newStale === true, '同场景新判据 ⇒ 正确报出新版本（修复确实有效）')
}

console.log('\nH. 静态三态：判据只有一个源，且提示/刷新动作一个不少')
{
  ok(/from\s+['"]\.\/updateAssets['"]/.test(hookSrc),
    'useAppUpdate.js 从 ./updateAssets 引入判据（唯一源）')
  ok(/pickAssets\(/.test(hookSrc) && /isStale\(/.test(hookSrc),
    '两个纯函数都真的被调用（不是引了不用）')
  ok(!/index-\[A-Za-z0-9_-\]\+\\\.js\)/.test(hookSrc),
    'useAppUpdate.js 里没有残留「只认 .js」的内联正则（旧病根不许复活）')
  ok(/index-\[A-Za-z0-9_-\]\+\\\.\(\?:js\|css\)\)/.test(
       stripComments(read('src/composables/updateAssets.js'))),
    'updateAssets.js 的正则同时覆盖 js 与 css')
  ok(/querySelectorAll\('script\[src\]'\)/.test(hookSrc),
    '当前入口从 script[src] 实读（不发起请求、不吃缓存）')
  ok(/querySelectorAll\('link\[rel="stylesheet"\]\[href\]'\)/.test(hookSrc),
    '当前 CSS 从 link[rel=stylesheet] 实读')
  ok(/cache:\s*'no-store'/.test(hookSrc), '服务器 HTML 仍走 no-store（否则自己骗自己）')
  ok(/location\.reload\(\)/.test(hookSrc), '刷新动作仍可用（提示必须能点）')
  ok(/class="upd-tip"/.test(appSrc) && /有新版本可用/.test(appSrc) && /点击刷新/.test(appSrc),
    'App.vue 的提示条三件套（类名/文案/刷新入口）一个不少')
}

console.log('\n' + '='.repeat(66))
console.log(`RESULT: ${fail === 0 ? 'ALL PASS' : `FAILED (${fail})`}  pass=${pass} fail=${fail}`)
console.log('='.repeat(66))
process.exit(fail === 0 ? 0 : 1)
