#!/usr/bin/env node
/**
 * 前端测试统一入口（P1-1）
 *
 * 此前 package.json **没有 test 脚本**，三个契约测试只能靠人记命令手敲 ⇒
 * 等于没有基线。这里把它们收成一条 `npm test`。
 *
 * 三组：
 *   ① 万元↔元 往返（loss-accounting-money）—— 纯函数，必跑
 *   ② SFC 模板符号检查（sfc-symbols）—— 全量扫 src 下所有 .vue 文件。
 *      模板里引用未定义标识符时 **构建不报错**、只在运行时静默不渲染，
 *      是"页面能开但某处没反应"的高发形态，必须全量扫。
 *   ③ 返利口径契约（rebate-calc）—— 打真实 HTTP，需账号；
 *      没给账号时 **跳过而非失败**（不能因为没凭据就红）。
 *
 * 用法：
 *   npm test
 *   npm test -- --user mptest --pass 'Mptest@1'
 *   node tests/run-all.mjs --skip-sfc        # 跳过耗时的全量 SFC 扫描
 * 退出码：有失败 1，全过 0。
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const NODE = process.execPath

const argv = process.argv.slice(2)
const has = (n) => argv.includes('--' + n)
const val = (n, def) => {
  const i = argv.indexOf('--' + n)
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def
}

function run(file, args, opts = {}) {
  const r = spawnSync(NODE, [path.join(__dirname, file), ...args], {
    cwd: ROOT, encoding: 'utf8', timeout: opts.timeout || 120000,
    env: { ...process.env, ...(opts.env || {}) },
  })
  return {
    code: r.status ?? (r.error ? -1 : 0),
    out: ((r.stdout || '') + (r.stderr || '')).trim(),
  }
}

/* 已知缺陷白名单：基线**不因它变红**，但每次运行都显式打印。
   为什么不一刀切改红：单个遗留缺陷会让 CI 长期红 ⇒ 没人看 ⇒ 新引入的缺陷也混进去。
   为什么不一刀切删掉：忘了就等于永远不修。登记即负债，必须带说明。 */
/* 2026-10-22：首条已销账 —— Forecast.vue 的 openAlloc(allocRowRef(r)) 已改 openAlloc(r)，
   AllocPanel 里那个从未被调用的 allocRowRef 也一并删除。当前无遗留缺陷。
   机制保留：新发现的已知缺陷照此登记（带说明 + 修法），不要删掉这套白名单。 */
const KNOWN_ISSUES = []

function walkVue(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walkVue(p, acc)
    else if (e.name.endsWith('.vue')) acc.push(p)
  }
  return acc
}

const results = []
const t0 = Date.now()

// ── ① 万元↔元 往返 ──────────────────────────────────────────
console.log('── ① 万元↔元 往返（真实 SFC 实现）──')
{
  const r = run('loss-accounting-money.contract.mjs', ['src/pages/LossAccounting.vue'])
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '万元↔元往返', ok: r.code === 0, code: r.code })
}

// ── ② SFC 全量符号检查 ──────────────────────────────────────
if (has('skip-sfc')) {
  console.log('\n── ② SFC 全量符号检查 —— 已跳过(--skip-sfc) ──')
} else {
  console.log('\n── ② SFC 全量符号检查（src/**/*.vue）──')
  const files = walkVue(path.join(ROOT, 'src'))
  const bad = []
  const crashed = []
  const accepted = []
  for (const f of files) {
    const rel = path.relative(ROOT, f)
    const r = run('sfc-symbols.contract.mjs', [rel], { timeout: 60000 })
    if (r.code === 0) continue
    // 检查器自身崩了（编译器抛异常）≠ 模板符号缺失，必须分开统计，
    // 否则"脚本坏了"会被当成"代码坏了"，基线永远修不干净。
    if (/Node\.js v\d|at async asyncRunEntryPoint|^\w*Error:/m.test(r.out)) {
      const first = r.out.split('\n').find((l) => /Error:/.test(l)) || '(未知)'
      crashed.push({ rel, err: first.slice(0, 120) })
      continue
    }
    // 精确取「① 被调用 / ② 被引用的标识符」里未定义的那两行 —— 那才是判失败的依据
    // （v629 起 ② 也判失败：漏掉它等于放过 `v-if="open"` 那类「静默不渲染」）
    const m1 = r.out.match(/① 被调用的标识符：共 \d+ 个，未定义 (\d+) 个\n\s*(.*)/)
    const m2 = r.out.match(/② 指令\/插值中引用的标识符：共 \d+ 个，未定义 (\d+) 个\n\s*(.*)/)
    const miss = [m1 && m1[1] !== '0' ? '调用:' + m1[2] : '', m2 && m2[1] !== '0' ? '引用:' + m2[2] : '']
      .filter(Boolean).join(' | ').slice(0, 200) || '(未能解析)'
    const known = KNOWN_ISSUES.find((k) => k.file === rel && miss.includes(k.sym))
    if (known) accepted.push({ rel, miss, note: known.note })
    else bad.push({ rel, miss })
  }
  console.log(`  扫描 ${files.length} 个 .vue | 符号缺失 ${bad.length} 个 | 已知缺陷 ${accepted.length} 个 | 检查器崩溃 ${crashed.length} 个`)
  for (const b of bad) console.log(`  ❌ ${b.rel}\n        │ 未定义: ${b.miss}`)
  for (const a of accepted) console.log(`  ⚠️  ${a.rel}（已登记已知缺陷，不阻断）\n        │ ${a.note}`)
  for (const c of crashed) console.log(`  ⛔ ${c.rel}\n        │ 检查器崩溃: ${c.err}`)
  results.push({
    name: 'SFC 符号检查',
    ok: bad.length === 0 && crashed.length === 0,
    detail: `共 ${files.length}，新增缺失 ${bad.length}，已知 ${accepted.length}，崩溃 ${crashed.length}`,
  })
}

// ── ③ 返利口径契约（需账号） ────────────────────────────────
{
  const user = val('user', process.env.REBATE_USER || '')
  const pass = val('pass', process.env.REBATE_PASS || '')
  const base = val('base', process.env.REBATE_BASE || 'https://hergent.cn')
  console.log('\n── ③ 返利口径契约（真实 HTTP）──')
  if (!user || !pass) {
    console.log('  ⏭ SKIP：未提供账号（--user/--pass 或 REBATE_USER/REBATE_PASS）')
  } else {
    const r = run('rebate-calc.contract.mjs', ['--base', base, '--user', user, '--pass', pass], { timeout: 300000 })
    const tail = r.out.split('\n').filter(Boolean).slice(-4).join('\n   ')
    console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
    results.push({ name: '返利口径契约', ok: r.code === 0, code: r.code })
  }
}

// ── ④ <script setup> 跨组件 / 漏 import 符号检查 ───────────
/* 为什么需要第 4 组（v629）：② 只扫**模板**表达式，而 `_allocPid()` / `parseNumInput()`
   这类调用写在 <script setup> 里 ⇒ 构建不报错、模板检查也看不见，
   只有**真机点那一下**才 ReferenceError，还被 ErrorBoundary 吞成"点了没反应"。 */
{
  console.log('\n── ④ <script setup> 跨组件 / 漏 import 符号检查 ──')
  const r = run('cross-sfc-symbol.contract.mjs', [], { timeout: 120000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '脚本内符号检查', ok: r.code === 0, code: r.code })
}

// ── ⑤ 副驾「新对话」入口契约 ─────────────────────────────────
/* 为什么需要第 5 组（v663）：用户报「新对话按键藏在历史会话里，修过又回退了」。
   查实是**生产热修没进 git** —— 下次从源码整包构建同步就自动覆盖回旧形态。
   这条护栏盯的就是那个"唯一入口被藏起来"的结构，不依赖样式和浏览器。 */
{
  console.log('\n── ⑤ 副驾「新对话」入口契约（常驻标题栏，不许藏进历史面板）──')
  const r = run('copilot-newchat.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '副驾新对话入口', ok: r.code === 0, code: r.code })
}

// ── ⑥ 舟谱模板分批号段契约 ───────────────────────────────────
/* 为什么需要第 6 组（v665）：同期次因各品牌到货不同要分几批导出，而舟谱要求源单据号
   唯一 —— 号段统一性在后端（库内水位），但前端两处会让它白费：`zt_seq_start` 默认值
   被改回 21，或导出后不把「第几批 / 哪段单号」说给用户（分批时那是对账的唯一凭据）。 */
{
  console.log('\n── ⑥ 舟谱模板分批号段契约（起始序号 01 起 + 导出回报批次）──')
  const r = run('zhoupu-batch.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '舟谱分批号段', ok: r.code === 0, code: r.code })
}

// ── ⑦ 列设置面板契约（层级 / 勾选同步）──────────────────────
/* 为什么需要第 7 组（v669）：两个缺陷都"改动一眼看不出坏" ——
   ① 面板 z 档一回落，全屏时就被全屏层盖住（真实鼠标点不到，零报错）；
   ② 复选框写回 `@click.prevent` + 单向 `:checked`，真实鼠标必现「勾选态不刷新」，
      而 JS 的 `el.click()` 探针**量不出来**（无 pre-click activation）⇒ 只能靠静态契约钉住。 */
{
  console.log('\n── ⑦ 列设置面板契约（全屏层级 + 勾选态同步）──')
  const r = run('colmenu-sync.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '列设置面板契约', ok: r.code === 0, code: r.code })
}

// ── ⑧ 全站「全选」统一契约 ─────────────────────────────────
/* 为什么需要第 8 组（v671）：本期预报那颗三态全选框上提成共享件后推广到 10 处，
   这类约定最典型的死法是「新页面照着老写法抄一遍」—— 抄出来的框没半选态，
   或用 `@click.prevent` 手写 ⇒ 真实鼠标一点勾选态就与真实状态永久相反
   （v669 同源，且 JS 的 el.click() 探针量不出来）⇒ 只能靠静态契约**扫全站**钉住。 */
{
  console.log('\n── ⑧ 全站「全选」统一契约（共享件 + 半选态 + 不得手写三态）──')
  const r = run('select-all.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '全站全选统一', ok: r.code === 0, code: r.code })
}

// ── ⑨ 勾选列内边距契约（复选框右边三个小点）──────────────────
/* 为什么需要第 9 组（v672）：缺陷由三条各自合理的规则叠出来 ——
   `.psi-tbl td{overflow:hidden;text-overflow:ellipsis}` + `table.tbl td{padding:10px 14px}`
   + 36px 勾选列 ⇒ 内容盒 8px < 13px 复选框 ⇒ Chrome 补画「…」。
   而它**只在默认密度露出来**（紧凑档 padding 8px 不溢出），所以从 v532 起潜伏了很久。
   这条契约钉「左右内边距归零 + 私有勾选列类名不得复活 + 不许靠加宽列遮」。 */
{
  console.log('\n── ⑨ 勾选列内边距契约（复选框右侧不画省略号）──')
  const r = run('chk-col-padding.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '勾选列内边距', ok: r.code === 0, code: r.code })
}

/* v673：副驾抽屉层级 —— 页面级非模态浮层必须让位。
   现象：侧栏（AI 副驾抽屉 z950）打开时，预报页「品牌/到货周期/复制报单」的**弹层**
   整块浮在抽屉上。根因：`.tb-pop-panel` 是 `Teleport to="body"`，v135 那条
   `.page.copilot-on .tb-pop-panel` **永不匹配**（祖先没了）⇒ 面板恒 1101；
   列菜单（.col-menu 1101 / 遮罩 1100）更是从没进过名单。
   修法：CopilotDrawer 给 `<body>` 挂 copilot-on，规则收到 styles/app-layers.css（唯一源）。 */
{
  console.log('\n── ⑩ 副驾抽屉层级契约（页面浮层不给盖抽屉）──')
  const r = run('overlay-layers.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '副驾抽屉层级', ok: r.code === 0, code: r.code })
}

// ⑪ 应用外壳浮层层级（v674）
/* 现象：左侧导航悬停/点开「进销存」「仓配管理」等，弹窗上有「品牌 / 到货周期 /
   复制报单」按钮浮着，条目点不到。
   根因：`.sb-pop` 写死 z-index:30，而页面工具条容器 .tb-pop 是 --z-page-bar:1120
   ⇒ 两套层级体系没对齐，位置一重叠按钮必然在上（1440 中 5 个职能区、
   1366 中 5 个且含两个按钮）。修法：新增 --z-shell-pop:1122（1120 与 1125 之间）。 */
{
  console.log('\n── ⑪ 应用外壳浮层层级契约（侧栏弹窗不被页面按钮盖）──')
  const r = run('shell-pop-layer.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '外壳浮层层级', ok: r.code === 0, code: r.code })
}

// ⑫ 顶部导航栏高度（v675）
/* 反馈原话：「顶部导航栏我觉得有一点点高了，请稍微调矮一点」。
   事实：高度只由 --topbar-h 决定，原先 56px，而栏内最高的三件（.tb-btn /
   .tb-copilot / .wx-now）都是 34px ⇒ 上下各 11px，比控件"松"一圈。
   修法：48px（上下各 7px）。契约钉区间 [44,52] + 上下呼吸位 ≥6px +
   唯一源（不许别处重复/改名定义、.topbar 不许写死 px）。 */
{
  console.log('\n── ⑫ 顶栏高度契约（48px · 唯一源 · 控件不挤爆）──')
  const r = run('shell-topbar-h.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '顶栏高度', ok: r.code === 0, code: r.code })
}

// ⑬ 侧栏条目高度（v676 建 / v677 恢复高度）
/* 反馈原话（v676）：「顶部导航栏也有点高，就是侧边栏各功能模块的导航栏」。
   事实：`.sb-item` 高度 = line-height + 上下 padding（从没设 height）。改前 9px 纵向 padding
   + 13px/1.6 ⇒ 38.8px；而职能区按钮因 `.sb-area-btn{font:inherit}` 被冲回 14px ⇒ 40.4px
   ⇒ 同一列两种行高。v676 收到 34px。
   v677（老板：「把模块页签恢复到之前的高度」）⇒ padding 回 9px、line-height 回 1.6 ⇒ **38.8px**，
   **只退高度、不回滚 v676 的两个缺陷修复**（行高仍显式、`.sb-area-btn` 仍是 font-family:inherit），
   故契约区间随之上移到 37–40。
   契约钉「推算高度 37–40 + 行高必须显式（否则 button 走 UA normal 又分叉）+ 禁 font 简写
   + 禁写死 height + 禁止页面覆写」。 */
{
  console.log('\n── ⑬ 侧栏条目高度契约（38.8px · 两种条目归一 · 不写死 height）──')
  const r = run('sidebar-item-h.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '侧栏条目高度', ok: r.code === 0, code: r.code })
}

// ⑭ 全局标签栏高度（v677）
/* 反馈原话：「请把全局标签栏调矮一点」。
   这块 = 顶栏正下方那一行「[⟳] 采购单 × ｜ [⟳] 本期预报 ×」（TabBar.vue），
   **不是**顶栏（v675）、**不是**侧栏条目（v676/v677）、**不是**页内 StatusTabs。
   整条高度 = 条目高 + 2×纵向 padding + 1px 底边线：v676 及以前 28+12+1=41，v677 收成 26+8+1=35。
   契约钉「三处条目高必须相等（漏改 .tab-more-btn 会把整条重新撑回 37）+ 推算整条 33–39
   + .tabbar 禁写死 height + .tab-more-menu 的 top 必须跟条目同步（差值容差 1px）
   + 禁止页面覆写」。 */
{
  console.log('\n── ⑭ 全局标签栏高度契约（35px · 三处条目同步 · 下拉 top 跟随）──')
  const r = run('tabbar-h.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '标签栏高度', ok: r.code === 0, code: r.code })
}

// ⑮ 行内「更多操作」菜单 + 列表操作列单行不溢出（v678）
/* 现象：采购单列表「关联 / 操作」两列把 6 按钮 + 3 链接全靠 `flex-wrap` 挤两行 ⇒
   行高 32.8 → 43~48.6px，一屏少看三行。修复 = 不常用动作收进共享件 `RowMoreMenu`
   （Teleport 到 body 的下拉），常用动作留外面单行；关联列「退货」移入操作列 ⋯。
   这类约定最易死的死法：① 下拉没 Teleport+fixed 被 overflow 裁掉；② `.ipl-op` 回退成
   wrap 复发；③ INLINE_MAX / NO_ACT 改坏 ⇒ 模板 `|| NO_ACT` 取不到 .inline 直接炸。
   契约钉「共享件 Teleport+fixed / 单根 / 开合关闭 + InvPurchaseList 接入 + inline↔more 拆分
   + 单行不溢出（nowrap + 列宽按最不利密度算）」，每条断言带"已知坏样本"自证判别力。 */
{
  console.log('\n── ⑮ 行内更多操作菜单 + 操作列单行不溢出契约（v678）──')
  const r = run('row-more-menu.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '行内更多菜单/单行不溢出', ok: r.code === 0, code: r.code })
}

// ⑯ 列表页页头控制区密度（筛选工具条卡片 + 状态页签条，v679）
/* 现象：筛选一行控件塞进 18px 内距的 `.card` 里 ⇒ 1920 实测卡高 70px、纯留白 36px（占 51%）；
   状态页签 `.main-tab` 40px 高、横向 18px 内距，与下方紧凑表格脱节。
   收敛 = 13 个筛选卡内距 18→10/14、`.psi-tabbar .main-tab` 收紧到 7/12 + 13px、`.psi-frow` gap 12→10。
   这类"密度"约定最易死的死法：① 新页面裸用 `.card` 不补筛选类名 ⇒ 回落 18px；② 页面 scoped
   给筛选卡另写 padding ⇒ 第二份真相源。契约同时钉"无页面 scoped padding"以防漂移。 */
{
  console.log('\n── ⑯ 页头控制区密度契约（v679）──')
  const r = run('toolbar-density.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '页头控制区密度', ok: r.code === 0, code: r.code })
}

// ── ⑰ 建单页行高/规范一致性契约（v680）─────────────────────────
{
  console.log('\n── ⑰ 建单页行高与规范一致性契约（v680）──')
  const r = run('psi-order-form-density.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '建单页行高与规范一致性', ok: r.code === 0, code: r.code })
}

// ── ⑱ 开单单位可选 + 单位×价格联动契约（v683）────────────────
/* 老板原话：「各类单据开单时的商品单位需支持手动选择，替代当前写死的"箱"」。
   改造前四页各一套口径：采购三档下拉但换档「价×k、量÷k」；采购退货要勾"按小单位"；
   销售/调拨只读文字；档案 default_*_unit 有控件能存但全仓零读取；销售/退货/调拨
   三张明细表 DDL 里压根没有 unit 列。
   这类约定最易死的死法：① 前端自己乘 ratio 带价 ⇒ 采购页把「元/小单位」的档案价
   当「元/大单位」（7.22 元/板 算成 0.72，差 10 倍，330 个商品）；② 换档顺手把数量
   也除了（老板拍板的是「数量不动、金额跟着变」）；③ 切客户不清定价缓存 ⇒ 带错价
   且界面看着完全正常；④ 下拉能选但不提交 unit ⇒ 选了「箱」只扣 1 瓶。
   契约钉「共享模块唯一入口 + 四页下拉/提交/清缓存 + 后端快照 archive×ratio +
   只采购回退大包装 + 详情 unit_label 回退链」，每条带坏样本自证判别力。 */
{
  console.log('\n── ⑱ 开单单位可选 + 单位×价格联动契约（v683）──')
  const r = run('unit-pricing.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '开单单位×价格联动', ok: r.code === 0, code: r.code })
}

/* ⑲ v684：自由退货 + 「商品不在该伙伴历史记录里」提醒（采购退货 / 自提退单 / 车销退单）。
   老板原话：「采购退货页不再以『按原单退货』作为主入口…选中不在采购记录中的商品时
   仅给出提醒，但仍允许继续退货。自提退单和车销退单需采用相同的逻辑与提醒机制」。
   本组最重要的一条：提醒状态**不得**出现在 validate / disabled 里 —— 一旦有人顺手
   在校验里加一句 `if (histCount) return`，功能就变成拦截，而界面**看不出区别**。 */
{
  console.log('\n── ⑲ 自由退货 + 商品不在伙伴历史记录提醒契约（v684）──')
  const r = run('free-return.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '自由退货提醒（不拦截）', ok: r.code === 0, code: r.code })
}

/* ⑳ v685：老板报「新建采购订单页，商品单位还是不能选择」。
   真因不是单位控件坏了，而是 ①refs 只拉 500 条（生产 1270 个商品，后端 ORDER BY id DESC
   ⇒ 老商品压根不在列表里）②候选只显示名称+条码，同名的「单档无价」垃圾档案长得一模一样
   且排在前面。两条都**零报错**，只能靠这一组机械钉住。 */
{
  console.log('\n── ⑳ 商品候选「可辨识+可用优先」+ refs 拉全量契约（v685）──')
  const r = run('product-pick.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '商品候选可用优先', ok: r.code === 0, code: r.code })
}

/* ㉑ v686：老板三项要求（未选伙伴锁商品 / 业务员带出部门 / 「经办人」统一叫「业务员」）。
   三项全是**静默失效体质**：锁没锁商品格、部门有没有带出来、少改一处名字，
   接口都一路 200、界面都"看着正常"，只有真去点、真去读才发现。 */
{
  console.log('\n── ㉑ 开单三件事：锁商品 / 带出部门 / 业务员命名契约（v686）──')
  const r = run('handler-business.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '开单三件事（v686）', ok: r.code === 0, code: r.code })
}

/* ㉒ v689：老板「新增商品和编辑商品 UI 应该一样」。钉的是**结构只有一个弹窗**，
   不是像素 —— 两套模板哪怕今天改一样，明天加个字段就又漂开。 */
{
  console.log('\n── ㉒ 新增/编辑商品同一个界面契约（v689）──')
  const r = run('product-form-parity.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '新增/编辑商品同界面（v689）', ok: r.code === 0, code: r.code })
}

// ── ㉓ 员工档案「可清空字段」前后端配对契约（v737）──────────────
/* 老板原话：「柏万红是导购，员工档案里把她的岗位名称写的是『老板』，我删掉点击保存后
   又变回『老板』」。三层各自"正确"、合起来是一次零报错的假保存：
   前端 `|| undefined` → JSON.stringify 丢键 → 后端 `if k in d` 判不到 →
   回读校验 `body[k] === undefined` 又跳过 ⇒ toast「已保存」但库里没变。
   单改任何一层都测不出（改前端不改后端会变成"保存未生效"红字，改后端不改前端毫无变化），
   只能靠静态钉住这一对。 */
{
  console.log('\n── ㉓ 员工档案可清空字段契约（清空必须真落库）──')
  const r = run('employee-clearable.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '员工档案可清空字段', ok: r.code === 0, code: r.code })
}

// ── ㉔ 冻结列行底色契约（v738）────────────────────────────────
/* 用户原话：「预报订单汇总表里，前面三列『序号/商品名称/到货周期』没有跟后面的列一样，
   行与行之间的背景色是深浅交替的」。根因不是斑马纹没画上，而是**画在了被盖住的地方** ——
   冻结列为了遮横向滚动的内容，自己在 td 上刷了一层不透明白底，把 `<tr>` 的斑马纹整块盖掉。
   任何单点检查都看不出来（两条规则各自都"对"），只能靠结构约束钉住：
   行底色统一走 `--row-bg`，冻结列只负责"照着刷"。 */
{
  console.log('\n── ㉔ 冻结列行底色契约（斑马纹必须跟着行走）──')
  const r = run('forecast-sticky-zebra.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '冻结列行底色', ok: r.code === 0, code: r.code })
}

// ── ㉕ 客户列拖动排序契约（v739）──────────────────────────────
/* 需求：「把某一报单人的整列拖到其他报单人所在列的前面或后面，并顺序持久化」。
   这一族缺陷的形态是"四件事里缺一件"（加载不排序 / 表尾按列号算 / 没阈值 / 不写偏好），
   每一件单独看都能"正常工作"，合起来就是"拖完刷新就回去"。 */
{
  console.log('\n── ㉕ 客户列拖动排序契约（拖完必须真的记住）──')
  const r = run('forecast-cust-col-order.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '客户列拖动排序', ok: r.code === 0, code: r.code })
}

// ── ㉖ 删客户列「做得到 + 说清楚还要保存」契约（v740）──────
/* 报障：「易胜玲那一列为什么删不掉呢？是因为她本期已报单吗？」
   功能本身是好的（改单态点 ✕ 后保存载荷 customers 不含她 + hidden_customers 含她），
   让人"删不掉"的是两个静默：只读态只有一句不可点的灰字；改单态删完零反馈，
   刷新即回来。护栏钉住"入口可点"与"删完必须说还要保存"。 */
{
  console.log('\n── ㉖ 删客户列契约（入口可点 + 删完要说还要保存）──')
  const r = run('forecast-delcol-persistence.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '删客户列反馈', ok: r.code === 0, code: r.code })
}

// ── ㉗ 改单保存数量「真的生效」契约（v741）──────────────────
/* 报障：「改了易胜玲的报单数量，点保存，数量又回到改单前」。
   根因是显示用跨角色合计、保存只覆盖 role='导入'，小程序那份刷新又叠加回来。
   ⚠️ v741 当时漏了本块 ⇒ 护栏写好了却没人跑（孤儿）。v745 补注册。 */
{
  console.log('\n── ㉗ 改单保存数量契约（改的数必须真的生效）──')
  const r = run('forecast-qty-revert.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '改单保存数量生效', ok: r.code === 0, code: r.code })
}

// ── ㉘ 列设置面板「面板内滚动不收起」契约（v742）─────────────
/* 报障：「列设置面板，鼠标往下滚动的时候会自动关闭」。
   面板列表本来就有 overflow:auto，但开合逻辑监听任意 scroll 就收起 ⇒ 翻列即关。
   ⚠️ v742 当时漏了本块 ⇒ 孤儿护栏。v745 补注册。 */
{
  console.log('\n── ㉘ 列设置面板滚动契约（面板内翻列不收起）──')
  const r = run('colmenu-scroll-dont-close.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '列设置面板滚动不误关', ok: r.code === 0, code: r.code })
}

// ── ㉙ 缩放后虚拟滚动不留白契约（v745）───────────────────────
/* 报障：「点击缩放按钮缩小网格后，显示的行数最多只有 20 行，下方大量留白」。
   根因是坐标系混用：表格带 zoom，而虚拟窗口把 scrollTop+viewportH 当成未缩放值，
   缩小时窗口只覆盖半个屏 ⇒ 只挂一半行。 */
{
  console.log('\n── ㉙ 缩放后铺满契约（缩小不得只渲染半屏）──')
  const r = run('forecast-zoom-virtual.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '缩放后虚拟滚动铺满', ok: r.code === 0, code: r.code })
}

// ── ㉚ 改单态首批行数随缩放契约（v746）─────────────────────────
/* ㉙ 修的是只读态虚拟滚动；改单态走「首批 N 行 + 双 rAF 补齐」，`EDIT_FIRST_BATCH` 是定值
   ⇒ 缩到 50% 时 24 行只占半屏（真机实测空 284px）。且旧 `fillEditRows` 把「击键让路」
   放在最前，用户一边打字一边看着下方空白一直挂着。 */
{
  console.log('\n── ㉚ 改单态首批行数随缩放（缩小后首屏必须铺满）──')
  const r = run('forecast-edit-batch-zoom.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '改单态首批行数随缩放', ok: r.code === 0, code: r.code })
}

// ── ㉞ 预报页工具行按钮（v755）────────────────────────────────
/* v753 曾把「品牌筛选 / 新增客户列」两个常驻按钮撤成右键菜单；v754 品牌按钮恢复，
   v755 新增客户列按钮也恢复、右键菜单整体撤除。
   护栏钉：两个按钮都是可见 button 且各自调用既有 toggleBrandPop/toggleAddColPop；
   工具行无 @contextmenu、无 openTbCtx/tbCtx；🔴 表体单元格右键 onTbCtx 不受影响。 */
{
  const r = run('forecast-toolbar-buttons.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '工具行按钮（v755）', ok: r.code === 0, code: r.code })
}

// ── ㉛ 采购审批留痕契约（v1007 / 阶段 0-1）───────────────────
/* `approval_history` 建好但全库 0 行：采购审核走的是 `purchase_order_approve`，
   只写 `audit_time`/`auditor_id`，从没调过 `doc_approve` ⇒ 界面查不到「谁批的」，
   反审核之后连审核人都被清掉、无处可查。本条钉：写留痕 / 只记真事 / 日志优先读留痕且不重复 /
   不拿 id 冒充姓名 / 三个 op 各按签名调用。 */
{
  console.log('\n── ㉛ 采购审批留痕（谁在哪一关批的，要查得到）──')
  const r = run('purchase-approval-trail-v1007.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '采购审批留痕（v1007）', ok: r.code === 0, code: r.code })
}

// ── ㉜ 列设置「拖拽排序 + 冻结列」与参考成本价（v1008 / 阶段 1-1 · 1-2）──
/* 这一批的缺陷都属于"看着对、其实没接上"：面板画了冻结开关但表头没挂 .psi-frz-4
   ⇒ 点了不冻；页面没取 orderedCols ⇒ 拖了不动；改了云端 page 键 ⇒ 用户存的显隐全丢；
   参考成本价只受"列显隐"管 ⇒ 业务员勾一下就看到进货价。本条逐项钉住。 */
{
  console.log('\n── ㉜ 列设置拖序/冻结 + 参考成本价（v1008）──')
  const r = run('colmenu-order-freeze-v1008.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '列设置拖序/冻结+参考成本价（v1008）', ok: r.code === 0, code: r.code })
}

// ── ㉞ 诚实空态文案契约（计划卡 A-5）────────────────────────────
/* 空态页文案是纯静态字符串：改坏不报错、构建照样过、接口不受影响，
   唯一暴露路径是「有人正好点开那一页」⇒ 典型测不出来。
   本契约把三要素（尚未启用 / 缺什么 / 不是故障）、参数非空、路由带 title、
   以及「入口撤」的三条口径全部收成源码判据，并自带 13 个坏样本自证有牙。 */
{
  console.log('\n── ㉞ 诚实空态文案契约（计划卡 A-5）──')
  const r = run('empty-state-copy.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '诚实空态文案', ok: r.code === 0, code: r.code })
}

// ── ㉟ 表尾合计取数契约（计划卡 B-1）────────────────────────────
/* 「合计」是老板最容易拿计算器去对的数字，而本项目列表全是服务端分页 / LIMIT 截断
   （报表 LIMIT 500、应收 Top 50、客户档案每页 20、调拨明细 LIMIT 200）。
   一旦有人图省事对当前页 reduce，表尾就只有全量的几分之一、界面却一模一样
   （v992 修过同款、A-2 虚高 7,717）。本契约把「只读服务端聚合 / 无合计显「—」/
   骨架不提供求和能力」钉成源码判据，自带 7 个坏样本自证有牙。 */
{
  console.log('\n── ㉟ 表尾合计取数契约（计划卡 B-1）──')
  const r = run('table-footer-summary.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '表尾合计取数', ok: r.code === 0, code: r.code })
}

// ── ㊱ 导出/复制「数值 0 留空」契约（v1032）────────────────────
/* 报障：「主管在导出预报订单进行修改时，报单数据是 0 的请把它做成是空，不要显示 0。」
   根因不是漏了判空，而是 v703 的判据只挡「缺这个键」（`v == null`），挡不住数据里大量
   存在的**显式 0**（`addUnit()` 建客户列时给每行塞 0、草稿恢复/复制行也写 0）。
   本契约钉：判据行为（0 留空 / 负数原样）+ 8 个数值分支全部接线 + 主档列与序号列
   **不许**被误伤 + 一键复制同源 + 屏幕口径（cellText）不动，自带 3 个坏样本自证有牙。 */
{
  console.log('\n── ㊱ 导出/复制「数值 0 留空」契约（v1032）──')
  const r = run('forecast-export-zero-blank.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '导出零值留空', ok: r.code === 0, code: r.code })
}

/* 导出「加减单」列单位错位（v1035）：屏幕显示小单位、旧导出写箱数，差一个装箱数。
   契约钉：cellRaw 的 extra 分支走 extraShowSmall（屏幕同源）、保留 blankZero（0 留空不回退），
   自带坏样本自证（rowExtraQty=-0.5 箱 vs extraShowSmall=-6 瓶）。 */
{
  console.log('\n── 导出「加减单」小单位口径契约（v1035）──')
  const r = run('forecast-export-extra-unit.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '导出加减单小单位', ok: r.code === 0, code: r.code })
}

/* 整表否定数校验（v1036）：用户拍板「整个表都做成支持负数」，主管在 Excel 加「调整」列
   填减单负数整表粘回来。契约抽取 cellErrMsg 真函数体验证：负数放行、整数/上限/格式三种
   校验不松（不挑列名/列号），并带旧写法坏样本自证。 */
{
  console.log('\n── 整表否定数校验契约（v1036）──')
  const r = run('forecast-negative-allowed.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '整表否定数校验', ok: r.code === 0, code: r.code })
}

/* 稀疏尾列不被剥（v1037）：主管在 Excel「调整」列只填少数行负数，整表粘回来时
   被 v868 幽灵列判据当「被 Tab 挤错位的商品名」搬走并清空。契约抽 pasteRegion
   剥列段真函数体，验证稀疏数字列整列保留、v862 全空列/v868 真幽灵列两条回归不破，
   并带旧判据坏样本自证。 */
{
  console.log('\n── 稀疏尾列不被剥契约（v1037）──')
  const r = run('forecast-paste-sparse-last-col.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '稀疏尾列不被剥', ok: r.code === 0, code: r.code })
}

/* 加减单来源持久标记（v1038）：主管把调整列贴到整箱后，旧预填被差值判据误判成手填、
   仍在向下取整。契约验真 calc.js 行为（auto 重算 / manual 锁定 / legacy 启发式兜底）
   + 坏样本自证 + 前端全链路接线。 */
{
  console.log('\n── 加减单来源持久标记契约（v1038）──')
  const r = run('forecast-extra-source.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '加减单来源持久标记', ok: r.code === 0, code: r.code })
}

/* V3-01：经营报表负毛利率不得显示成 0，缺数必须显示 —。 */
{
  console.log('\n── 报表百分比与负毛利率契约（V3-01）──')
  const r = run('report-percent.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '报表百分比与负毛利率', ok: r.code === 0, code: r.code })
}

// ── D-1 收款列表：新旧状态隔离 + 专用只读接口 + 全量合计 ──
{
  console.log('\n── D-1 收款列表升级契约 ──')
  const r = run('receipt-list-d1.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: 'D-1 收款列表升级', ok: r.code === 0, code: r.code })
}

// ── D-2 收款独立创建页：整数分 + 草稿幂等/版本 + 旧接口隔离 ──
{
  console.log('\n── D-2 收款独立创建页契约 ──')
  const r = run('receipt-edit-d2.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: 'D-2 收款独立创建页', ok: r.code === 0, code: r.code })
}

// ── D-3 收款闭环：状态机 + 审核/交款副作用 + 留痕回滚 + 旧入口关闭 ──
{
  console.log('\n── D-3 收款审核交款与回滚契约 ──')
  const r = run('receipt-workflow-d3.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: 'D-3 收款审核交款与回滚', ok: r.code === 0, code: r.code })
}

// ── 下单日「单号 / 双号」= 锚点隔天轮换（v1046 口径修复）─────────
/* 病根：`p:odd` / `p:even` 旧口径按「自然月**日号**奇偶」判，跨月撞车 ——
   12/31（31 号）与 1/1（1 号）同属单号组 ⇒ 同一批品连着两天命中。
   已拍板：以 2026-12-31（单号组）为锚点连续隔天轮换，存储串不变。
   本块让「12 月零差异 / 跨年不连号 / 文案新词 / 新老词都能解析」每版都被真正执行。 */
{
  console.log('\n── 下单日锚点隔天判定契约（v1046）──')
  const r = run('order-days-anchor.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '下单日锚点隔天判定', ok: r.code === 0, code: r.code })
}

// ── ㉝ 护栏注册自检（防「写了但没人跑」的孤儿护栏）──────────────
/* 🔴 本文件**不自动扫描** tests 目录，每个契约都要在上面的块里显式 `run(...)`。
   代价是：新加的 .contract.mjs 只要忘了注册，就会静默地永远不执行 ——
   `npm test` 照样 ALL PASS，给人"有护栏"的错觉。
   实测已踩过三次：v741（改单保存）、v742（列设置面板）、v745（缩放留白）
   都是先写好、当场手跑通过，却没接进来。这一段把"漏注册"变成**红**。
   判据就是本文件自身的源码文本：文件名被提到过一次即视为已注册。 */
{
  console.log('\n── ㉝ 护栏注册自检（不许有没被执行的契约）──')
  const selfSrc = fs.readFileSync(path.join(__dirname, 'run-all.mjs'), 'utf8')
  const all = fs.readdirSync(__dirname).filter((f) => f.endsWith('.contract.mjs'))
  /* 只认 `run('xxx.contract.mjs'` 这种**带引号的实参**：写在注释里提一嘴不算注册，
     否则"注释里提到过但没 run"会被误判为已接好（那正是最隐蔽的假通过）。 */
  const missing = all.filter((f) =>
    !selfSrc.includes(`'${f}'`) && !selfSrc.includes(`"${f}"`))
  if (missing.length) {
    console.log('  ❌ 以下契约文件没被注册（写了也不会跑）：')
    for (const f of missing) console.log('     · ' + f)
  } else {
    console.log(`  ✅ ${all.length} 个契约全部已注册`)
  }
  results.push({ name: '护栏注册自检', ok: missing.length === 0, code: missing.length ? 1 : 0 })
}

// ── ㉜ 侧栏一级区图标唯一性契约（v747）─────────────────────────
/* 报障：「侧边栏『经营分析和数据报表』前面的图标是一样的」—— analytics 与 reports 都写
   `bar-chart`。功能全绿、只有看才看得出来，所以必须靠静态判据守。
   除唯一性外还查**图标名存在性**（写错不会报错，会兜底成齿轮，v453 教训）。 */
{
  console.log('\n── ㉜ 侧栏图标唯一性（一级区不许撞图标 / 图标名必须存在）──')
  const r = run('sidebar-icon-unique.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '侧栏图标唯一性', ok: r.code === 0, code: r.code })
}

// ── ㉝ 小程序品牌色契约（v748）─────────────────────────────────
/* 报障：「一键置顶按钮背景色还没改成统一的品牌色」。根因是它写成 `rgba(6,182,212,.92)`
   —— 数值上就是旧亮青 #06b6d4，只认 #hex 的校验看不见；而且半透明让品牌色随背景漂移。
   更关键：`.workbuddy/tools/check-miniprogram-brand.mjs` 当时**没有任何 runner 在跑**，
   手工跑是绿的却漏掉这个按钮 ⇒ 本块唯一的职责就是让它每版都被真正执行。 */
{
  console.log('\n── ㉝ 小程序品牌色（唯一值 / rgb 写法 / 半透明 / 校验真在跑）──')
  const r = run('miniprogram-brand.contract.mjs', [], { timeout: 120000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '小程序品牌色', ok: r.code === 0, code: r.code })
}

// ── ㉞ 组框接管焦点环契约（v749）─────────────────────────────────
/* 报障：「点供应商输入框会出现一个品牌色的定位框，全站多处输入控件一样」——
   组框已经在 :focus-within 上画了环，框内控件又画了一层 2px outline（尖角套圆角）。
   判据查三件：接管规则存在 / 特异性压得住全局环 / 画环容器与登记名单**双向**一致。 */
{
  console.log('\n── ㉞ 组框接管焦点环（不许一大一小两层环）──')
  const r = run('focus-ring-takeover.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '组框接管焦点环', ok: r.code === 0, code: r.code })
}

// ── ㉟ 小程序撤回按钮归属闸门（v755）──────────────────────────────
/* 报障：「员工点撤回提示仅本人或管理员能撤回，但点的就是员工本人」。
   「我的提交」含「我负责门店报过的」别人的单（v224），而撤回按钮当时只判 status==pending
   ⇒ 员工点了别人的单被后端挡回。本块钉：按钮必须吃服务端的 can_recall、字段不许被白名单丢掉、
   后端判据与 recall 同源且 /my 真的把 role 传下去了。 */
{
  console.log('\n── ㉟ 小程序撤回归属闸门（can_recall 服务端判定）──')
  const r = run('miniprogram-recall-gate.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '小程序撤回归属闸门', ok: r.code === 0, code: r.code })
}

// ── ㊱ 已关闭期次可改单 + 粘贴落点（v756）────────────────────────
/* 报障（主管）：Excel 改完粘回已关闭期次 ⇒ 保存按钮灰；粘贴完没有任何视觉反馈。
   本块钉三组：① 三道闸（enterEdit / saveDisabled / saveEdits）必须带 v305 授权豁免；
   ② 三条粘贴路径都要标落点 + 用商品名/客户名报坐标；③ 提示条与防同名函数覆盖。 */
{
  console.log('\n── ㊱ 已关闭期次可改单 + 粘贴落点（v756）──')
  const r = run('forecast-closed-paste.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '关单改单+粘贴落点', ok: r.code === 0, code: r.code })
}

// ── ㊱·b 纯数字列粘贴静默错误拦截（v781）──────────────────────
/* 报障（2026-11-05）：Excel 复制「唐成」报单整列，未点选落点格直接 Ctrl+V ⇒ 纯数字被主档
   粘贴当成「新增商品名」，唐成列数量落空还偷生一堆数字商品行。onPaste 新增拦截分支 +
   pasteIsPureNumbers 纯函数：未选中单元格 + 纯数字列时提示并 return，不新增任何行。 */
{
  console.log('\n── ㊱·b 纯数字列粘贴静默错误拦截（v781）──')
  const r = run('forecast-paste-pure-number.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '纯数字列粘贴拦截', ok: r.code === 0, code: r.code })
}

// ── ㊱·c 粘贴「空白 / 0」覆盖清空（v783）────────────────────────
/* 报障（2026-11-06）：Excel 把某商品改成 0 或空白，粘贴进系统若系统当前值不是 0/空白，
   这一格粘不进去。根因是 v379 刻意让粘贴空格一律不覆盖（防静默清零），但本表空白语义本就
   是「这一期不报」，改单清空即此意，被故意跳过反而静默留旧值。v783 反转：空白也覆盖清空
   （qty→0、文本→空），提示明确报出「清空了几格」，尾行整行空白不撑空行。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs（v748 起连踩三轮）。 */
{
  console.log('\n── ㊱·c 粘贴空白/0 覆盖清空（v783）──')
  const r = run('forecast-paste-blank-clears.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '粘贴空白覆盖清空', ok: r.code === 0, code: r.code })
}

// ── ㊱·d 粘贴「严格 N 行全覆盖」（v785）────────────────────────────
/* 报障（2026-11-06，第三次粘贴报障）：易胜玲复制 99 行（含空白行）只进 76 行，
   第 98 个商品 Excel 为 0、系统里仍残留旧值 12。🔴 上一版 v784 归因「品牌筛选藏行」不成立
   —— 藏行不会让旧值 12 留在原地。真因在写入层三处：onPaste filter 删空白行（99→76 且错位）、
   parseTSV 尾部 pop 剥空白数据行、pasteRegion 按 maxWriteR 撑行 + clears 越界跳过。
   后端 save_matrix 是「删旧建新」且 qty_by_unit 只发已存在的 key ⇒ 那格从未被触达，
   旧值就永远留库里，故修复必须在前端写入层。
   🔴 强护栏：抽取真实 parseTSV/pasteCellEmpty/writeCellVal/pasteRegion 注入桩实跑 99 行，
   直接断言 model 最终值 + 三组坏样本自证；静态判据一律剥注释（防逐字抄代码自撞空白支票）。 */
{
  console.log('\n── ㊱·d 粘贴严格 N 行全覆盖（v785）──')
  const r = run('forecast-paste-strict-n-rows.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '粘贴严格N行全覆盖', ok: r.code === 0, code: r.code })
}

// ── ㊱·e 粘贴视觉反馈只留网格主色高亮（v790）──────────────────
/* 需求（2026-11-06 22:00，用户原话）：「粘贴成功后不需要展示这个『区块粘贴』区域，
   仅保留网格中粘贴区域的品牌色高亮，让用户视觉上能看到粘了哪些区域即可，其它交互逻辑不变。」
   🔴 口径三段反转，别再改回去：
      v786 面板常驻 → v787 按下保存/取消即收起 → **v790 面板整个不要了**。
   🔴 护栏要点：① A 段是**反向判据**（面板/`pasteResult`/`setPasteResult`/`.pr-*`
      必须不存在），且与「高亮还在」成对判 —— 否则把粘贴功能删光也能全绿；
      ② pasteLandCls 抽真实函数体注入 vm 实跑：内部淡底 / 四边描边 / 框外无色 / 清空后全无色；
      ③ 跨文件：高亮真正画在 `ForecastRow.vue` 的 `ctx.pasteLandCls`（普通列 + 数量列两处），
         页面侧删干净不等于行组件也删干净；
      ④ clearPasteLand() 全文恰好 2 处 + 实跑「保存」「取消」都清（2 组坏样本自证）；
      ⑤ 面板没了以后 toast 是唯一文字确认（行数/列数/落点/逐行全覆盖）⇒ 单独钉 F 段。 */
{
  console.log('\n── ㊱·e 粘贴只留主色高亮（v790）──')
  const r = run('forecast-paste-land-only.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '粘贴只留主色高亮', ok: r.code === 0, code: r.code })
}

// ── ㊿·d 查错可诊断性 + 负数清 0（v791）────────────────────────────
/* 报障（2026-11-06 22:30，用户原话）：「在本期预报粘贴后，出现下面这个报错，导致不能保存，
   但实际粘贴过去的数字没有负数。7 处待修正 / 负数 7 …… 吾悦 · 不能为负数」
   实测：生产 tenant_1 这 7 个商品在吾悦全是正数（30/4/6…），全库 quantity<0 一条都没有
   ⇒ 负数只在前端内存/本地草稿里；原实现只说「不能为负数」，既不给值也没有出口。
   🔴 护栏要点：
      ① A 段抽 `pushErr` + `ERR_KINDS` + `errKindOf` 注入 vm **实跑**：负数/超上限/非整数
         三类都带值、空值不带空括号、文本类原样；并**成对判前缀未变**（分组/筛选靠 `^` 前缀）；
      ② 取值必须 `rawCellVal` 而非 `readCellVal` —— 后者对数量列有 `|| 0`，会造出
         「不能为负数（当前 0）」这种自相矛盾的句子；
      ③ B 段钉「单份写入实现」：applyFixList 恰好 1 处定义、pushBatchSnap 恰好 1 处，
         负数名单与 fixables 名单都走它（两份实现必然漂移）；
      ④ C 段钉粘贴当场报负数（两条粘贴路径都要），不等保存才被拦。 */
{
  console.log('\n── ㊿·d 查错带当前值 + 负数清 0（v791）──')
  const r = run('forecast-neg-diagnose.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '查错带当前值 + 负数清 0', ok: r.code === 0, code: r.code })
}

// ── ㊿·e 粘贴 = 绝对覆盖（v792）────────────────────────────────────
/* 口径（2026-11-06 23:01，老张原话三条）：「系统 6 + Excel 0 ⇒ 0（减单）／
   Excel 6 ⇒ 6（没改单）／ Excel 12 ⇒ 12（加 6）」。
   🔴 护栏要点：
      ① A 段抽 `writeCellVal` **真实函数体**注入 vm 实跑三条场景；「连粘两次仍是同一个数」
         是反累加的分水岭（写成 `+=` 会翻倍），并配累加版坏样本自证；
      ② B 段钉「显示值」这一半：门店格 = 报量 + 分摊叠加，粘贴必须先把该格接管
         （`qtyCellTakeOver`）再写值，否则「粘 12 显示 18 / 粘 0 分摊把旧量顶回来」；
         配「删掉接管调用」坏样本（屏幕变 18）；
      ③ C 段钉写入入口唯一（四条路径全走 writeCellVal）+ 全仓不许出现 `qtyByUnit[...] +=`；
      ④ D 段钉落库「先删本期导入再重建」+ 0 不落行 + 负数落主管调整。 */
{
  console.log('\n── ㊿·e 粘贴 = 绝对覆盖（v792）──')
  const r = run('forecast-paste-overwrite.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '粘贴 = 绝对覆盖', ok: r.code === 0, code: r.code })
}

// ── ㊲ 填报页商品行（条码 + 名称可展开，v760）──────────────────────
/* 需求（2026-11-04）：商品名下方展示条码；名称超长省略号 + 点击展开；库存/日均那行撤掉。
   本块钉四组：① 条码空值不渲染且整串不截断；② 截断交 CSS 不按字数切；
   ③ 展开按字宽判、短名不给假入口、状态不挂商品对象；④ 库存行的"一行恢复"路径。 */
{
  console.log('\n── ㊲ 填报页商品行（条码 + 名称可展开，v760）──')
  const r = run('miniprogram-fill-prod-row.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '商品行条码+名称展开', ok: r.code === 0, code: r.code })
}

/* v761（2026-11-04）：填报页搜索框「扫一扫」。
   这一版最容易出的错**一个都不会抛异常**：拿整串 URL 去搜（假"没找到"）、
   带着品牌筛选去扫（假"不在清单里"）、取第一行当命中（定位到别的商品）、
   扫码顺手写数量（冲掉用户已填的数）。所以本块钉的是这四条 + 入口在框内。 */
{
  console.log('\n── ㊳ 填报页搜索框扫码报单（v761）──')
  const r = run('miniprogram-scan-fill.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '扫码报单', ok: r.code === 0, code: r.code })
}

// ── ㊴ 登录页「使用范围说明」审核合规（v764）─────────────────────────
/* 用户问「这行字是合规必须的吗，能否去掉」。查证结论：是。微信《小程序账号登录规范》
   对「体验范围特定」类（仅内部人员用、对外无注册）要求「首页有明显的使用范围说明」，
   官方合规案例原话即「仅限内部员工可使用」，内部使用不是豁免理由而是必须写说明的理由。
   🔴 顺带发现两层问题：`miniprogram-legal-consistency-check.py` 的 38 项**从没有 runner
   在跑**（一直靠手敲命令看 ALL GREEN）；而这条文案本身**零断言**，删掉照样全绿。
   本块把它接进 `npm test`，并强制 `--self-test` 往副本注入 8 种错误写法逐一必红。 */
{
  console.log('\n── ㊴ 登录页使用范围说明（合规硬要求，v764）──')
  const r = run('miniprogram-legal.contract.mjs', [], { timeout: 180000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '登录页使用范围说明', ok: r.code === 0, code: r.code })
}

// ── ㊵ 按品牌报单日管控 · 判定内核（v765 → v779）───────────────────
/* 用户要求「某期次不属于某品牌报单日时，该品牌商品禁止提交」。这是一个
   **双向都会静默出错**的判定：判宽=该拦没拦；判紧=全员报不了单（更贵）。
   两种都不抛异常。判定内核在 `domain/brand_order_window.py`（生产后端），
   校验脚本是 `.py` —— 不注册进 `run()` 就等于永不执行（v764 同族教训）。
   🔴 v779：拦截层补读 `order_max_early_days`，与编排层 `match_brands_to_periods`
   共用「可提前 E 天」窗口（此前同一期编排判可报、小程序判不可报）；弹窗日期
   改为只查真实期次表，禁止日历推算（生产 43 期之后没有未来期次）。
   140 项真判据 + 20 个坏样本，含 AST 判调用节点防 docstring 自撞。 */
{
  console.log('\n── ㊵ 品牌报单日判定内核（v779）──')
  const r = run('forecast-brand-window.contract.mjs', [], { timeout: 240000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '品牌报单日判定', ok: r.code === 0, code: r.code })
}

// ── ㊶ 按品牌报单日管控 · 小程序三道闸门（v765）────────────────────
/* ㊵ 只证「算法对不对」，管不到小程序有没有**真的用它**。最可能的失败形态是
   只挡住 `setQty`、漏了 `_applyLastOrder` / `_applySample` 这两条绕过它的写入口
   ⇒「手填进不去、一键带进来却能提交」，且零报错。判据是静态源码 + 坏样本自证。 */
{
  console.log('\n── ㊶ 品牌报单日 · 小程序闸门（v765）──')
  const r = run('forecast-brand-window-mini.contract.mjs', [], { timeout: 120000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '品牌报单日小程序闸门', ok: r.code === 0, code: r.code })
}

// ── ㊷ 按品牌报单日管控 · Web 配置界面（v765）──────────────────────
/* 组件写了没挂进页面 = 老板找不到开关；开关发字符串 = 点「关闭」其实打开
   （后端 bool("false") 为真）。两者都不报错，只能静态判 + 坏样本自证。 */
{
  console.log('\n── ㊷ 品牌报单日 · Web 配置（v765）──')
  const r = run('forecast-brand-window-web.contract.mjs', [], { timeout: 120000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '品牌报单日Web配置', ok: r.code === 0, code: r.code })
}

// ── ㊸ 全站「指路文案」契约（v766）──────────────────────────────────
/* 老板原话：「请帮我全站排查一下哪些地方也应该采取这种『去配置、去填写』关联设计，
   给用户提供快速跳转到对应页面入口，而不是只提供文案，让用户自己去找」。
   实测根因是跳转写法 4 套并存 ⇒ 每次「加个可点入口」都要重新发明，多数时候干脆没加。
   最贵的两处是**四张利润报表**：缺进价时毛利率恒为 100%，看起来像生意极好，
   而提示只有一句「请先在商品档案补齐进货价」—— 点不动，用户找不到。
   本块钉：死文案数三态（超基线红 / 低于基线红并提示下调）+ 18 条已修锚点仍在位
   + `<GoLink>` 用了必须 import（漏了会整段静默不渲染）+ tooltip 豁免不许过期
   + 坏样本自证（死文案必检出、有入口不误报）。 */
{
  console.log('\n── ㊸ 全站「指路文案」契约（死文案只降不升，v766）──')
  const r = run('go-hint.contract.mjs', [], { timeout: 120000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '指路文案可点入口', ok: r.code === 0, code: r.code })
}

// ── ㊹ 指路文案 vs 权限门禁（v767）─────────────────────────────
/* 比 ㊸ 更隐蔽的一族：文案指向的不是**别的页面**，而是本页一颗**被权限藏起来**的按钮。
   页头普遍写 `v-if="canDo('data','create')"`，只读角色能进页面但看不到那颗按钮，
   空态却无条件说「点右上角「+ 新增客户」」⇒ 用户去右上角找，那里什么都没有 ⇒
   结论是「系统坏了 / 数据丢了」，不是「我没权限」。
   本块钉：未保护数三态（基线 0）+ 10 条已修锚点仍在位 + `noNewPermHint` 用了必须 import
   + 坏样本自证三条（闸门裸文案必检出 / 在分支里不误报 / 无闸门不误报）。
   🔴 「在不在分支里」不能用「附近 N 行有没有 canDo」判 —— 第一版这么写，按钮隔三行
      就把坏样本判成"已保护"，当场漏掉。改成「本行含权限调用」或「未闭合 template 祖先含权限调用」。 */
{
  console.log('\n── ㊹ 指路文案 vs 权限门禁（v767）──')
  const r = run('btn-hint-perm.contract.mjs', [], { timeout: 120000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '指路文案权限分支', ok: r.code === 0, code: r.code })
}

// ── ㊺ 「带权限闸门的跳转」收敛契约（v768）────────────────────────────
/* v291 起，把「canSee 判据 + toast 提示 + router.push」这三行**手抄了 11 份**，
   代价已经实际发生：只有一处写「请联系管理员」、一处还在用 `location.hash`
   （拿不到 Promise，吞不掉重复导航的 reject）、页名全是手抄（v311 改名时得逐个改）。
   收敛到 `utils/useGoPage.js` 后，本块钉住回退：
   手抄数三态（基线 0）+ 唯一实现仍完整（含 label 覆盖与 catch）+ 16 条锚点仍在位
   + **实例名不许叫 goPage**（四个档案页里 goPage(p) 是分页函数，同名 const+function 是
     SyntaxError，跨作用域则静默覆盖）+ 用了 goNav 必须 import + 坏样本自证 4 条。
   🔴 判据必须**先剥注释再判**：本仓注释里大量抄着反例（Shell.vue 说明里就有
      `canSee('/data-fill')` 那一段），不剥会自撞；但剥的时候**行数必须保持不变**，
      否则报出来的行号集体前移（v766 第一版就是这么错的）。 */
{
  console.log('\n── ㊺ 权限跳转收敛（手抄数只降不升，v768）──')
  const r = run('go-nav-unified.contract.mjs', [], { timeout: 120000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '权限跳转收敛', ok: r.code === 0, code: r.code })
}

// ── ㊻ 品牌目标「返利率可留空」契约（v769）─────────────────────
/* v126 的硬拦「请至少填写一个月的返利率」逼用户对没返利的厂家编一个费率。
   撤拦本身简单，难的是：后端 resolve_month_rate 对「该月不在 monthly_rates」会
   **向前找最近有值的月** ⇒ 留空月会被套上前一个月的费率，凭空多算返利且零报错。
   所以契约同时钉住「真跑 buildMonthlyPayloads 的 7 种形态」+「前后端同源静态判据」
   + 6 个坏样本（删落 0 / 硬拦换马甲 / 后端全放行 / 删非数字判据 / 改核心计算）。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs（v748 起连踩三轮）。 */
{
  console.log('\n── ㊻ 品牌目标返利率可留空（v769）──')
  const r = run('rebate-rate-optional.contract.mjs', [], { timeout: 120000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '返利率可留空', ok: r.code === 0, code: r.code })
}

// ── ㊼ 短中文文案禁止逐字竖排（v770）───────────────────────────
/* 商品档案状态列「启用」被表格 min-content 压成上下两字（中文可按字断行）。
   判据按 CSS **规则块**定位 .tag / tfoot .ft-lb / .wsa-lb / .ibt-search .btn，
   逐条要求 white-space:nowrap；6 个坏样本分别删/改 nowrap 自证能红。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs（v748 起连踩三轮）。 */
{
  console.log('\n── ㊼ 短中文文案禁止竖排（v770）──')
  const r = run('status-text-nowrap.contract.mjs', [], { timeout: 120000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '短文案禁止竖排', ok: r.code === 0, code: r.code })
}

// ── ㊽ 我的预报提交「到货日期」（v771）──────────────────────────
/* 报单日期旁新增到货日期展示：后端按期次 id 补字段（/open-periods 只给未关闭期次，
   前端自己拼会大面积空白）；标签统一「到货日期」；空值/缺键整段不渲染。
   真跑归一纯函数 12 态 + records map 仿真三态 + 10 个坏样本自证。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs（v748 起连踩三轮）。 */
{
  console.log('\n── ㊽ 我的预报提交到货日期（v771）──')
  const r = run('miniprogram-arrival-date.contract.mjs', [], { timeout: 120000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '到货日期展示', ok: r.code === 0, code: r.code })
}

// ── ㊾ 导购通知受众分流 / 管理兜底拆分 / 外部账号定向（v773→v774→v775→v776）──
/* v330 收口受众时导购还是 web 端，v333 才收紧成 mini ⇒ 生产 5 个在职导购里
   3 个可见 0 条通知（含马耀秀，本人会话实测 total=0）。v773 补 guide 修好「漏给」，
   但 8 条规则一锅端，把「预报催单」兜底广播（无 recipients、正文含别人单元名＋
   金额）也放给了导购 ⇒ 可见 0→31。v774 只撤 3 条催单规则 ⇒ 31→20；
   v775（B 方案）从写端拆出独立 event_key `forecast_reminder_unbound`，兜底广播
   连同存量行一并收窄到管理链，一线/外部角色不再看到金额。定向催单靠 recipients
   定向优先，不依赖受众表。经营/账务/洞察类一概不动。
   v776（D 方案）修的是**发送目标**而非可见性：`report_mapping` 5 行分销商
   `employee_id=0` 但有 `external_user_id` ⇒ 每期只发兜底广播、本人 0 条催单
   （唐成实测）。写端加人级定向 `forecast_remind_ext_<uid>`，正文只列自己单元、
   不带本期总金额；账号映射两个名字都收（易胜玲别名「易胜琳」）、在职 + 租户
   收口、缺列防护，且是纯增量（管理端 Δ0）。受众表同名前缀仅作异常态兜底。
   35 条静态/仿真判据 + 27 个坏样本（含「漏传 recipients」「正文塞金额」
   「只取别名漏人」「删租户收口」「破坏纯增量」）自证；另有运行态真判据脚本
   真跑 message_visible。🔴 静态判据必须锚在代码行上 —— 查全文 `user_tenants`
   会被 docstring 自撞成空白支票（本轮 m20 实测检出 0 条后修正）。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs（v748 起连踩三轮）。 */
{
  console.log('\n── ㊾ 导购通知受众 / 兜底拆分 / 外部定向（v776）──')
  const r = run('notification-guide-audience.contract.mjs', [], { timeout: 120000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '导购通知受众', ok: r.code === 0, code: r.code })
}

// ── ㊿ 我的预报提交明细行：去规格（v777）+ 数量单位不折行（v778）────
/* v777 用户只要求「显示去掉」，范围＝mine.wxml 的 .rec-item 明细行。
   🔴 两条反向破坏：① 顺手删 mine.js::copyRecord 的 spec ⇒ 复制/继续修改
      静默丢规格（填报页靠它确认商品行），编译与请求都不报错；
      ② 全仓替换 spec ⇒ 填报页 .prod-spec/.cart-spec、汇总 .pspec、
      隐私协议的「规格」字段全被误删，而服务端仍确实在收集该字段。
   v778：长商品名换行时右侧被 flex 压缩，旧绑定「{{数量}} {{单位}}」的空格
      成了折行点 ⇒「24」/「瓶」分两行。两层独立保险：wxml 去掉空格 +
      wxss `.it-qty{flex:none;white-space:nowrap}`、`.it-name{flex:1;min-width:0}`。
      🔴 只去空格不够：中文排版里「数字｜汉字」边界仍可断行（Chrome 实测仍拆行）。
   23 条静态判据（剥注释后判结构，防注释自撞）+ 25 个坏样本自证。
   另有真实浏览器渲染验证（8 样本 × 3 宽度，量 Range 行盒与坐标）：
     `node tests/perf/v778/verify-linewrap.mjs`（依赖系统 Chrome，手动跑，未注册进本 runner）。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs（v748 起连踩三轮）。 */
{
  console.log('\n── ㊿ 我的提交明细行：去规格 + 数量不折行（v778）──')
  const r = run('miniprogram-mine-spec.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '我的提交明细行', ok: r.code === 0, code: r.code })
}

// ── ㊿·b 前端构建号构建时注入（v788）────────────────────────────
/* 阶段 0 实测：main.js 手工构建号漏改 31 版（线上 v787 / 源码 v756），
   排查「改了没变」时 data-build 反而误导。现由 vite.config.js 构建时注入
   vNNN@提交短哈希@构建时间。护栏：三态（旧硬编码消失 / 新注入出现 / 消费点不丢）
   ＋动态 import 真实 config 校验格式与 HEAD 哈希一致＋4 组坏样本自证。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs。 */
{
  console.log('\n── ㊿·b 前端构建号构建时注入（v788）──')
  const r = run('frontend-build-id.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '前端构建号构建时注入', ok: r.code === 0, code: r.code })
}

// ── ㊿·c 采购单「是否录生产日期」由用户自由选择（v789）──────────────
/* 老张 2026-11-06 拍板：每个客户习惯不一样，不能写死「必须录生产日期」。
   阶段 1 演示数据演练还实测出：录了生产日期、明细行也存了，但 confirm → batch_in
   不接收该字段 ⇒ 台账里永远空（后端补丁在 .workbuddy/stage1/patches/）。
   护栏：三态（旧无条件提交消失 / 新租户级开关出现 / 既有校验不丢）
   ＋抽真实函数体注入 vm 实跑＋7 组坏样本自证。36 判据。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs。 */
{
  console.log('\n── ㊿·c 采购单生产日期可选（v789）──')
  const r = run('purchase-prod-date-optional.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '采购单生产日期可选', ok: r.code === 0, code: r.code })
}

// ── ㊿·d 小程序「退出」按钮宽度（2026-11-07）─────────────────────
/* 报障：两字「退出」在真机上被撑到约半屏宽。根因不是设计取舍 —— 微信基础库
   对非 mini button 硬设 wx-button:not([size=mini]){width:184px;margin:auto}，
   同页三个行内小按钮都写了 size="mini"，唯独头部退出漏了。
   护栏：23 判据（size=mini / width:auto!important / max-width 上限 / 右对齐与 24rpx 间距
   / 文案 bindtap 高度圆角描边一律未动）＋13 个坏样本自证。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs。 */
{
  console.log('\n── ㊿·d 小程序退出按钮宽度（184px 内置宽度不许回归）──')
  const r = run('miniprogram-logout-width.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '小程序退出按钮宽度', ok: r.code === 0, code: r.code })
}

// ── ㊿·e 期次名称体现「报单日 / 到货日」+ 三页联动（v803）─────────
/* 老张 2026-11-07 拍板三项推荐档：① 命名 `M月D日报单 · M月D日到货`
   ② 只对新期次自动命名、历史原名不动 ③ 「我的预报提交」用一行期次名替换两处裸日期。
   🔴 名称不是纯展示（还被反解析成日期、被复制期次按月日平移）⇒ 改为由
      「下单截止 + 预计到货」只读派生，杜绝双源；历史名缺到货日时两页必须回落显示。
   护栏：A–G 源码四层 + 数据层判据、H/I 两端纯函数真跑、J 21 组坏样本自证。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs。 */
{
  console.log('\n── ㊿·e 期次名称与三页日期展示（v803）──')
  const r = run('period-name-dates.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '期次名称与三页日期', ok: r.code === 0, code: r.code })
}

/* ㊿·f 自动开表期次命名同源（v803 补漏，2026-11-07）。
   生产日常期次由 scheduler._auto_period_open 自动生成，首版 v803 漏了这条路径，
   导致「名称自带双日期」判据在生产永远为 false。护栏：9 项静态判据 + 纯函数真跑
   与 Web buildPeriodName 逐案比对 + 7 个坏样本自证。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs。 */
{
  console.log('\n── ㊿·f 自动开表期次命名（v803）──')
  const r = run('period-name-auto-open.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '自动开表期次命名', ok: r.code === 0, code: r.code })
}

/* ㊿·g 商品档案「条码可修改」（v804，2026-11-07）。
   老张实操作中发现条码输错改不了：根因是前端锁成 readonly + 不进 EDIT_FIELDS，
   而后端白名单一直允许改；「唯一索引」这个理由在生产也不成立
   （idx_products_barcode 的 unique=0，24 组合法共码）。
   护栏：前后端同源格式闸、真重复拦截、合法共码提示、forecast_barcode_units 映射搬迁、
   字段级修改留痕。判据 4 组 + 6 个坏样本自证。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs。 */
{
  console.log('\n── ㊿·g 商品档案条码可修改（v804）──')
  const r = run('product-barcode-editable.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '商品档案条码可修改', ok: r.code === 0, code: r.code })
}

/* ㊿·h v805：包装单位的中 / 大单位条码能保存。
   老张实报「增加中单位条码时保存按钮是灰的」—— 两个输入框一直在、
   后端白名单也认，唯独漏在前端 EDIT_FIELDS 之外 ⇒ dirtyCount=0 且提交不带。
   除钉死这两个字段外，另立通用护栏：模板里所有 v-model="editForm.X"
   必须登记在 EDIT_FIELDS（product_code 例外），下次加字段漏登记直接判红。 */
{
  console.log('\n── ㊿·h 包装单位条码可保存（v805）──')
  const r = run('product-unit-barcode-fields.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '包装单位条码可保存', ok: r.code === 0, code: r.code })
}

/* ㊿·i v806：聚焦 / 高亮边框四边等宽、圆角完整、不被祖先裁切。
   老张实报「高亮状态，输入框有的地方粗，有点地方细，而且不够圆润」——
   真机像素量到 上/左 1px、下/右 2px：v750 的 `outline:2px + offset:-1px`
   仍外扩 1px，被 `.pa-filters{overflow-x:auto}` 直角裁掉。
   修法 = 文本控件 offset 改 -2px（完全内缩）+ 裁切容器内按钮环也内缩。
   契约双向查：全局环保留 / 无 -1px 残留 / 容器名单登记且不过期 /
   `:is()` 与 `:where()` 的后代空格 / 只改 offset 不改 outline，5 个坏样本自证。 */
{
  console.log('\n── ㊿·i 聚焦边框完整性（v806）──')
  const r = run('focus-border-integrity.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '聚焦边框完整性', ok: r.code === 0, code: r.code })
}

/* ㊿·j v808：部署自检判据扩到「JS + CSS 双入口」。
   老张原话：「之前部署到生产后，页面上会有一个刷新按钮，现在没有了，所以我怀疑是不是还没部署」。
   查实：v306c 的正则只认 `index-*.js`，而那次是**纯 CSS 手术式部署**（JS 入口 md5 与线上完全一致）
   ⇒ 自检判定"无新版本" ⇒ 提示永不出现 ⇒ 一直开着的标签页永远跑旧 CSS 且零提示。
   🔴 这一族的贵处：界面完全正常，只是新样式永不生效；而 2px 焦点环、色阶偏差这类差异
      恰恰最难肉眼发现，人会先怀疑"是不是没部署"，排查成本极高。
   护栏：实跑零依赖纯函数（updateAssets.js）+ 反向坏样本（旧判据在同场景必须漏报）
       + 静态三态（判据唯一源 / 提示与刷新动作一个不少）。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs。 */
{
  console.log('\n── ㊿·j 部署自检 JS+CSS 双入口（v808）──')
  const r = run('app-update-detect.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '部署自检JS+CSS双入口', ok: r.code === 0, code: r.code })
}

/* ㊿·k v809：实心按钮的边框必须与底色同值。
   老张原话：「还有光圈，我之前报的那三处没有任何变化」—— 三处分别是
   报单对象「新建配置」/ 报单自动化「关闭拦截」/ 模板参数「保存」。
   深色模式实机取证：底色 --p-solid(#0f766e) 而边框取 --p-dark(#6fada8)，Δ209；
   浅色段两档同值故不可见 ⇒ 这一族**只在深色下复现**，浅色验证永远抓不到。
   ⚠️ 此前 v807/v808 一直在 focus-visible 上找原因，方向错了 —— 那个圈默认态就在。
   护栏：源码级扫描 215 个 .vue/.css + 6 个坏样本自证 + 3 个正例防误报。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs。 */
{
  console.log('\n── ㊿·k 实心按钮边框同色（v809）──')
  const r = run('solid-button-border.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '实心按钮边框同色', ok: r.code === 0, code: r.code })
}

/* ㊿·l v810：客户列（报单人）顺序「查看态 ↔ 改单态」必须同源。
   老张原话：「11月8日期次，报单人在本期预报页面里的顺序，点击『改单』前后不一致」。
   查实：查看态 `loadCross` 调 `orderedUnits()`（按客户列拖拽偏好 cfg.cust 排），
   改单态 `loadEditGrid` **从未调用** ⇒ 用服务端 `ORDER BY MIN(s.id)`（首次报单先后）。
   tenant_1 实证：cust 23 列（唐成…美联保康 + 成丽/备货/易胜玲），尾部三人次序与
   服务端不同 ⇒ 一点改单列就跑。生产 erp_db.py 的 apply_unit_order 调用在后续部署中
   丢失（仅存在于 backups/），后端 unit_order 已是孤儿数据，实际顺序源只有前端 cust。
   护栏：函数体级定位 —— 两态都必须出现 orderedUnits()，且每处 colTotals 之前已排序。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs。 */
{
  console.log('\n── ㊿·l 客户列顺序两态一致（v810）──')
  const r = run('forecast-unit-order-parity.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '客户列顺序两态一致', ok: r.code === 0, code: r.code })
}

/* ㊿·m v811：删除 / 修改报单人之后列顺序不许跳位。
   老张补充场景：「用户在实际运用过程中，会删除或修改报单人」。
   查实：客户列顺序偏好 custOrder 是**列名快照**，而 renameCol 只改 cross.units[i].name、
   不同步偏好 ⇒ 回查看态排序时新名 rank=MAX_SAFE_INTEGER ⇒ 该列被排到**最末位**
   （第 1 列改名后跑到第 21 列）。契约含**行为级**验证：从源码抽出真实 orderedUnits
   跑一遍，并保留"不同步就跳末尾"的对照断言，防止护栏退化成恒真。
   🔴 必须显式注册：run-all 不自动扫描 *.contract.mjs。 */
{
  console.log('\n── ㊿·m 改名后列顺序不跳位（v811）──')
  const r = run('forecast-rename-order.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-3).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '改名后列序不跳位', ok: r.code === 0, code: r.code })
}

// ── 改单网格方向键契约（v845）──────────────────────────────
/* 报障：「手动输入一个数据后，按方向键没有反应，不能移动光标」。
   根因是输入态把方向键**整族**放行（v210 为治「改一位数字」），代价是输完数的人
   键盘上没有出路。本块做**行为级**验证：把源码判据段抽出来跑，不是数关键字。 */
{
  console.log('\n── 改单网格方向键契约（输完数能走）──')
  const r = run('forecast-arrow-nav.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '改单网格方向键', ok: r.code === 0, code: r.code })
}

// ── 侧栏弹窗「已打开」圆点身份契约（v849）──────────────────────
/* 报障：「打开『本期预报』后，预报订单管理下所有功能入口都显示圆点」。
   根因是圆点只比 path，而 8 组入口同 path 不同 tab/q。本块做行为级验证：
   抽真实 Shell.vue 判据 + 真实 NAV + 真实 useTabs 状态，跑复现/开/关/多开/
   全组逐条，并带旧版判据对照与 4 个静态坏样本。 */
{
  console.log('\n── 侧栏弹窗圆点身份契约（本期预报复现）──')
  const r = run('sidebar-pop-dot-identity.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '侧栏弹窗圆点身份', ok: r.code === 0, code: r.code })
}

// ── 侧栏弹窗版式契约（v850）──────────────────────────────────
/* 老板实看弹窗提的两处：① 「创建」按钮离前面的字段太远；② 圆点在「创建」前面。
   查实 ① 不是 gap 大，是 `.sb-pop-col{flex:1 1 auto}` 把视口给的 maxWidth 全吃满
   ⇒ 弹窗出现「最近打开」后 671→791px，空白 14→44~70px；② 是圆点挂在条目链接里
   被 margin-left:auto 顶到右端。两处都「构建不报错、只有眼睛看得出」⇒ 静态契约钉死，
   并带 4 个坏样本自证 + SFC 模板编译校验。 */
{
  console.log('\n── 侧栏弹窗版式契约（圆点在「创建」后 + 列宽不 grow）──')
  const r = run('sidebar-pop-layout.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '侧栏弹窗版式', ok: r.code === 0, code: r.code })
}

// ── 侧栏底部三区弹窗「向上展开」契约（v1016）────────────────
/* 老板提：数据报表/档案管理/系统三区在侧栏最下方，弹窗向下展开被屏底挡住、
   还挤出上下滚动条。改为底边锚定触发行、内容向上铺开，顶边留白完整在视口内。
   定位对错「构建不报错、只有眼睛看得出」⇒ 静态契约钉死 + 9 个坏样本自证，
   真实像素另由 sidebar-pop-upward-render-check.mjs 多视口覆盖。 */
{
  console.log('\n── 侧栏底部三区向上展开契约（数据报表/档案/系统）──')
  const r = run('sidebar-pop-upward.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '侧栏弹窗向上展开', ok: r.code === 0, code: r.code })
}

// ── W0/T0 口径单一事实源契约（v855）─────────────────────────
/* §4 五条拍板口径只能有一处代码定义。共性问题 #3 是「10 张经营报表各自取数
   ⇒ 同一指标互相打架」；本契约钉住 8 项取值、冻结、禁止项与下线名单，
   并扫全 src 禁止第二处口径字面量。T3/T8 后续一律接这一份。 */
{
  console.log('\n── 口径单一事实源契约（§4 五条拍板）──')
  const r = run('biz-caliber.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '口径单一事实源', ok: r.code === 0, code: r.code })
}

// ── W0/T16 下线入口契约（v855）──────────────────────────────
/* §4.5 决议 5：下线「个性化报表」「库存上报分析」。验收不止「侧栏看不见」，
   §4.3 明令禁止「隐藏但可直达」的深链 ⇒ 四层（注册表／动态路由／NAV／守卫）
   一起钉，且守卫必须消费口径配置源里的名单。 */
{
  console.log('\n── 下线入口契约（2 个空态报表）──')
  const r = run('offline-reports.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '下线入口', ok: r.code === 0, code: r.code })
}

// ── W0/T1 A 类字段上页面契约（v855）────────────────────────
/* 核心判据不是「前端有没有输入框」，而是**后端白名单收不收**：
   products.py::product_update 有 allowed，不登记就「填了保存、静默回旧值」
   （v277 large_ratio 同款坑）。契约读生产白名单快照做交叉校验，
   并守住 tax_rate 等 4 列在后端补丁落地前不许提前上页面。 */
{
  console.log('\n── A 类字段上页面契约（防静默回退）──')
  const r = run('archive-a-fields.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: 'A 类字段白名单', ok: r.code === 0, code: r.code })
}

/* v856/T15 证照到期预警：锁「前端录入 + 后端两处白名单 + 端点注册顺序」
   —— 缺任一处就是「填了保存、打开为空」或「/license-expiring 被 /{cid} 吞成 422」。 */
{
  console.log('\n── 证照到期预警契约（防假上线 / 端点被吞）──')
  const r = run('contact-license-expiry.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '证照到期预警', ok: r.code === 0, code: r.code })
}

/* v857/T15² 信用超限拦截：锁「单一校验源 + 失败必须可见 + 失败不污染关联数据」
   —— 这三件事都不会让构建/页面报错，只能靠契约盯（原来额度校验是零调用的死代码，
   端点还会把失败回成 success:true ⇒ 前端提示「已保存」而单没建成）。 */
{
  console.log('\n── 信用超限拦截契约（防死代码 / 防假成功 / 防脏状态）──')
  const r = run('credit-intercept.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '信用超限拦截', ok: r.code === 0, code: r.code })
}

/* v858/T15² 超限**转审批**：锁「超限不再硬拒绝、单必须压成 draft 并进审批流、
   开单页额度快照与判定同源」。这三件事都不报错，只能靠契约盯 ——
   改回 400 等于推翻老板 2026-11-12 的决定，落成 signed 则管控当场作废。 */
{
  console.log('\n── 超限转审批契约（防回潮 / 防假成功 / 防口径分叉）──')
  const r = run('credit-hold-approval.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '超限转审批', ok: r.code === 0, code: r.code })
}

/* v859/T5-a 状态跃迁收口 + 退单接入待我审核：锁「写 status 必须走单一口
   （否则 doc_versions 永远不落库 = 阶段 1 白做）」「退单不再点不动」「待审清单不盲审」。
   静态守卫本身也在这里被 --strict 真跑一遍，并有坏样本自证它不会恒绿。 */
{
  console.log('\n── 状态收口与退单审批契约（防管道没接 / 防假绿 / 防死角）──')
  const r = run('state-machine-write.contract.mjs', [], { timeout: 90000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '状态收口与退单审批', ok: r.code === 0, code: r.code })
}

/* v948 编辑格子「显示用户敲的字」：用户连报两次（v947 报单格 6→60、v589 早年的 10→107），
   随后要求"全站扫描，同类一并修"。守卫钉三条：不凭空造值 / 编辑期原串缓冲 / 表格数字格聚焦全选，
   并带负样本自证（判据不是恒真）。 */
{
  console.log('\n── 编辑格子打字纪律（不造值 / 原串缓冲 / 聚焦全选）──')
  const r = run('grid-edit-typing.guard.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '编辑格子打字纪律', ok: r.code === 0, code: r.code })
}

/* 文案冗余清理：用户要「全站逐页查冗余文案」，看到清单拍板 A 档，后追加「B 和 C 都做了」。
   守卫钉四组：R「同一信息不说两遍」、K「英文黑话展开成中文」、B「过长/暴露公式实现」、
   C「空态/页脚免责套话」，带坏样本自证。 */
{
  console.log('\n── 冗余文案清理（去重 / 去黑话 / 收公式 / 空态）──')
  const r = run('copy-redundancy.guard.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '冗余文案清理', ok: r.code === 0, code: r.code })
}

/* v979 客户地图点位（阶段三 3.4）：钉四条会"静默失效"的约定 ——
   ① key 不进前端源码；② 点位接口复用列表的 `_contact_where`（否则列表 3 行、地图 200 点）；
   ③ DDL 不许在读事务里（`get_db()` 是 rollback）；④ 建表状态必须按租户库记。 */
{
  console.log('\n── 客户地图点位（key 不进源码 / 筛选同源 / 建表纪律）──')
  const r = run('contact-map.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '客户地图点位', ok: r.code === 0, code: r.code })
}

/* v980（阶段四）客户敏感字段审批闸：钉四条"看起来做了、其实没生效"的约定 ——
   ① 待审期间库里必须是旧值（先写库就变事后追认）；② 通过必须走 contact_update；
   ③ 前端要把被挂起的格子退回旧值；④ 建表纪律同 v979。 */
{
  console.log('\n── 客户敏感字段审批闸（不生效就要能判红）──')
  const r = run('contact-approval.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '客户敏感字段审批闸', ok: r.code === 0, code: r.code })
}

/* v981 多租户数据隔离：钉住「读主库/全局数据，却只用 _auth 或 _admin 守着」这一类。
   实测抓到三条真泄漏（全平台员工名下拉 / 全平台主库可被任意租户 boss 下载 /
   AI 记忆全局单例可被任意登录用户读与清空）。_admin 判的是"本租户管理员"，
   而每个自注册用户角色都是 boss ⇒ 每多一个客户就多一个能过闸的人。 */
{
  console.log('\n── 多租户数据隔离（读主库就必须平台管理员）──')
  const r = run('tenant-isolation.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '多租户数据隔离', ok: r.code === 0, code: r.code })
}

/* S1.1 上次售价/上次采购价派生列：钉住「派生展示不落 products 表 / 口径与单品接口同源 /
   价格不舍入 / 采购价后端按权限抹空 / 列表与轨迹同源 / 新接口登记路由模块」。 */
{
  console.log('\n── 上次售价/上次采购价派生列（S1.1）──')
  const r = run('product-last-prices.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '上次售价/上次采购价派生列', ok: r.code === 0, code: r.code })
}

/* S1.2/S1.3 档案管理两个只读入口：钉住「新页签四处登记一致（否则假入口/假封锁）/
   只读不造第二份单位表 / 信用查看不伪造已用授信、不改额度（仍走 v980）」。 */
{
  console.log('\n── 档案管理只读入口（S1.2 单位档案 / S1.3 信用管控）──')
  const r = run('archive-entry-s1.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '档案管理只读入口', ok: r.code === 0, code: r.code })
}

/* S2 单据选项：8 类参数化维护页 —— 钉住「一个页服务 8 类 / 删前查引用 / 停用可恢复 /
   /api/dicts 已登记模块（不登记连 boss 都 403）」。 */
{
  console.log('\n── 单据选项维护（S2）──')
  const r = run('archive-dicts.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '单据选项维护', ok: r.code === 0, code: r.code })
}

/* T2 价格方案：命名价盘 + 整套套客户 —— 钉住「套用只写 customer_prices、只覆盖填了的档、
   预览与执行同一份计算、建表在租户库、开单取价端点真的在（它曾长期 404）」。 */
{
  console.log('\n── 价格方案（T2）──')
  const r = run('price-schemes.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '价格方案', ok: r.code === 0, code: r.code })
}

/* v989 信用管控方案：把 v107 起就躺着、零界面零作用的三档额度模板接成能用的 ——
   钉住「套用写 contacts 而非第二套真相、逐条走 contact_update 不裸批改、
   非老板入队审批不直写、模板只落 2 个字段、已欠/立刻超限必须进预览、
   finance.py 三个曾必 500 的死端点已指向真实实现」。 */
{
  console.log('\n── 信用管控方案（v989）──')
  const r = run('credit-schemes.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '信用管控方案', ok: r.code === 0, code: r.code })
}

/* S3 期初建账：7 项 + 平衡校验 + 锁定状态机 —— 钉住「锁了不能写 / 解锁留痕 /
   不平不许锁 / 库存期初不覆盖在跑库存 / 读接口不建表」。 */
{
  console.log('\n── 期初建账与锁定（S3）──')
  const r = run('opening-balance.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '期初建账与锁定', ok: r.code === 0, code: r.code })
}

/* S4/S5 商品标签 + 自定义字段 —— 钉住「一套标签字典 / tags 进白名单与 diff /
   筛选走服务端 / 自定义字段不碰系统字段 / 删定义即删值」。 */
{
  console.log('\n── 商品标签 + 自定义字段（S4/S5）──')
  const r = run('archive-tags-fields.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '商品标签+自定义字段', ok: r.code === 0, code: r.code })
}

/* v992（P0-1）进销存三列表「底部合计」必须来自服务端 —— 钉住「合计不再对当前页求和」：
   采购页早就走 summary，销售/调拨两页却是前端算「本页合计」，10 条/页时老板看到的
   销售总额是错的（差几十倍、零提示）。本契约同时盯前端取数与后端 summary 键，
   并拦「pageTotals 求和」这个会静默跑通的旧实现复活。 */
{
  console.log('\n── 进销存列表合计来自服务端（v992 / P0-1）──')
  const r = run('psi-list-summary.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '列表合计来自服务端', ok: r.code === 0, code: r.code })
}

/* v993（P1-D1）单据中心：CTE UNION 五类单据 + 服务端净额 + 只读页面。
   钉住「退货记负 / 调拨不编钱 / 同一 WHERE 驱动合计 / 前端不求和 / 无创建入口」。 */
{
  console.log('\n── 单据中心只读混合流水（v993 / P1-D1）──')
  const r = run('documents-center.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '单据中心只读混合流水', ok: r.code === 0, code: r.code })
}

/* v994（P1）销售详情六项改造：两页签 / 信用条 / 混合单位 / 待审核水印 /
   货款收款视角 / 上下一条，且空数据严格不编数（null → —，不显示假 ¥0.00）。 */
{
  console.log('\n── 销售详情六项改造（v994 / P1）──')
  const r = run('sale-detail-v994.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '销售详情六项改造', ok: r.code === 0, code: r.code })
}

/* v995（P1 剩余项）销售退货单详情：独立路由 + 单张只读端点 + 明细换算派生 +
   相邻单据 + 列表跳详情，且空值诚实（原单号/混合量空显示 —，不编数）。 */
{
  console.log('\n── 销售退货单详情（v995 / P1）──')
  const r = run('sale-return-detail-v995.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '销售退货单详情', ok: r.code === 0, code: r.code })
}

/* v996（P2）调拨单详情：独立路由（transfer/detail/:id，不能是 transfer/:id）+
   单张只读端点 + 明细换算派生 + 相邻单据 + 审批链唯一实现 + 金额诚实（null 不是 0）。 */
{
  console.log('\n── 调拨单详情（v996 / P2）──')
  const r = run('transfer-detail-v996.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '调拨单详情', ok: r.code === 0, code: r.code })
}

/* v997（P2+P3）调拨列表口径与建单快捷键：
   大/中/小分档（不折小单位、三档不相加、历史单落 none 档）+ 合计共享同一段 JOIN +
   假排序下架 + 批量「追加备注」（追加不覆盖、逐条 UPDATE）+ 勾选浮条 + Ctrl+S/Enter 三闸门。 */
{
  console.log('\n── 调拨列表分档与建单快捷键（v997）──')
  const r = run('transfer-tier-v997.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '调拨分档与快捷键', ok: r.code === 0, code: r.code })
}

/* v998（D+E）逾期应收「单条脏数据不连坐」+ 演示数据防复发：
   due_date 空串不再让整块逾期卡片消失（改前 tenant_10 逾期卡 0 张）+ 两处口径统一到
   overdue_ar + seed 脚本的 products 换算补 unit/order_unit 并幂等守卫。 */
{
  console.log('\n── 逾期应收静默失效与演示数据防复发（v998）──')
  const r = run('overdue-ar-v998.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '逾期应收口径', ok: r.code === 0, code: r.code })
}

/* v999：五项改动（批量标记 DDL / 待审核水印 / 复制单据 / 综合订单 / 账龄标注）。 */
{
  console.log('\n── 五项改动源码契约（v999）──')
  const r = run('v999-five-items.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: 'v999 五项改动', ok: r.code === 0, code: r.code })
}

/* v1000-B：采购明细补到「单据×商品行」级，89 万差额显式标注。 */
{
  console.log('\n── 采购明细商品行级契约（v1000-B）──')
  const r = run('purchase-detail-items-v1000.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '采购明细商品行级', ok: r.code === 0, code: r.code })
}

/* v1000-A：采购汇总升级多维，明细口径 + 89 万差额显式标注，不放无数据假列。 */
{
  console.log('\n── 采购汇总多维契约（v1000-A）──')
  const r = run('purchase-dim-summary-v1000.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '采购汇总多维', ok: r.code === 0, code: r.code })
}

/* v1001：采购汇总 P2 两项 —— 展开组合汇总 + 展示方式（原单位 / 小单位）。
   🔴 小单位按商品档案三档现值算（不用单据里导入默认的 base_qty）；折不出来的行单独计数，不硬折。 */
{
  console.log('\n── 采购汇总组合与数量口径契约（v1001）──')
  const r = run('purchase-dim-v1001.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '汇总组合与数量口径', ok: r.code === 0, code: r.code })
}

/* v1002：真机验收回修 —— 计数不带两位小数、KPI 跟随数量口径、维度/组合/口径进地址栏。
   🔴 这三条静态契约与渲染探针都测不出来（是格式与跟随层面），只能靠真实登录态目视发现。 */
{
  console.log('\n── 采购汇总真机验收回修契约（v1002）──')
  const r = run('purchase-dim-v1002.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '汇总真机回修', ok: r.code === 0, code: r.code })
}

/* v1003：销售汇总表（8 维度 × 单数/数量/退货/净额）。口径边界由生产库核验定死：
   退货是负数明细行、出库率与结算口径与成本毛利均无数据支撑故不做。 */
{
  console.log('\n── 销售汇总表多维契约（v1003）──')
  const r = run('sales-dim-v1003.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '销售汇总多维', ok: r.code === 0, code: r.code })
}

/* v1004：销售订单明细双视图（按单据 / 按商品行）+ 服务端合计。
   边界同样由生产库核验定死：unit 全空不列、received_amount 全 0 不下发、
   两套金额口径差额显式上报、赠品只计数量不计金额。 */
{
  console.log('\n── 销售明细双视图契约（v1004）──')
  const r = run('sales-detail-v1004.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '销售明细双视图', ok: r.code === 0, code: r.code })
}

// ── 销售汇总表：笔单价 + 片区/渠道对照基准（v1005）──────────────
{
  console.log('\n── 销售汇总对照基准契约（v1005）──')
  const r = run('sales-peer-v1005.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '销售汇总对照基准', ok: r.code === 0, code: r.code })
}

// ── 资金模块：词汇归一化 + 服务端合计（v1012）──────────────
{
  console.log('\n── 资金模块词汇/合计契约（v1012）──')
  const r = run('funds-vocab-summary.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '资金词汇与合计', ok: r.code === 0, code: r.code })
}

// ── 列表页外壳抽取（阶段 2-1 / v1013）───────────────────────
/* 为什么需要它：三条都是「改了不报错、下次一定出事」——
   ① `.inv-page` 被顺手"上提"到全局（全仓 12 页在用、声明还不一致 ⇒ 靠加载顺序决胜）；
   ② 四态分支又长回宿主页里（壳退化成多套一层 div，比不抽更糟）；
   ③ 云端列设置 page 键被统一大小写（= 用户调过的列宽/冻结/顺序全变成孤儿行）。 */
{
  console.log('\n── 列表页外壳契约（v1013 / 阶段 2-1）──')
  const r = run('psi-list-shell.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '列表页外壳', ok: r.code === 0, code: r.code })
}

// ── 采购列表列设置面板迁入共享件（阶段 2-1 第二段 / v1013）──
/* 为什么需要它：四条都是「改了不报错、下次一定出事」——
   ① 面板又长回第二份（迁之前就是这个状态，v881/v1008 每次都得改两处）；
   ② `is-default-on` 被注掉 ⇒「恢复默认勾选」把 29 列全勾上（横向炸开，按钮名字还叫"恢复默认"）；
   ③ 拖拽拿过滤后的序列回写 colOrder ⇒ 退货视图拖一下，采购单专属列静默消失；
   ④ 「恢复默认顺序」判据退回 `canReorder || canFreeze` ⇒ 又变成点了没反应的假控件。 */
{
  console.log('\n── 采购列设置面板契约（v1013 / 阶段 2-1）──')
  const r = run('purchase-colmenu-shared.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '采购列设置面板', ok: r.code === 0, code: r.code })
}

// ── 打印设置模块（v1014）────────────────────────────────────
/* 为什么需要它：四条都是「改了不报错、下次一定出事」——
   ① `print` 模块四处不同步 ⇒ 有勾选框但接口 403 / boss 看不到入口；
   ② 保存一段后重新拉全量覆盖 draft ⇒ 丢掉其它段未保存输入（静默）；
   ③ `?tab=settings` 直达 watch 不触发 ⇒ 页面空白；
   ④ 后端 DDL 用进程级 True ⇒ tenant_1 建完 tenant_10 `no such table`。 */
{
  console.log('\n── 打印设置契约（v1014）──')
  const r = run('print-settings-v1014.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '打印设置', ok: r.code === 0, code: r.code })
}

// M2（v1015）：模板列表 + 编辑器 + 预览。钉住变量清单与渲染数据同源、HTML 清洗、
// 明细转义、预览 sandbox 双保险；缺任一处 = 插入的占位符预览空白 / 模板脚本注入。
{
  console.log('\n── 打印模板契约（v1015）──')
  const r = run('print-templates-v1015.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '打印模板M2', ok: r.code === 0, code: r.code })
}

// M3（v1016）：打印记录页。钉住 list/summary 同 WHERE、date() 筛选、默认不限日期、
// 汇总读服务端不手算、doc_type 真实枚举、PsiPager 分页接线；缺任一处 = 汇总少算 / 打开即空。
{
  console.log('\n── 打印记录契约（v1016）──')
  const r = run('print-logs-v1016.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '打印记录M3', ok: r.code === 0, code: r.code })
}

// v1017：打印常量（对应舟谱自定义字段）。钉住独立表不复用 custom_fields、
// 上限 30/10/16、重名与超限中文提示、$Z{} 真的能进渲染；缺任一处 = 商超编码印不出被拒收。
{
  console.log('\n── 打印常量契约（v1017）──')
  const r = run('print-constants-v1017.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '打印常量', ok: r.code === 0, code: r.code })
}

// v1017：套打 + 设计器。钉住 15 列迁移（含生产缺的 updated_at）、三级回落、
// $F 成列与补空行、前后端渲染同构、两套编辑器按 print_mode 路由。
{
  console.log('\n── 套打 / 设计器契约（v1017）──')
  const r = run('print-dot-editor-v1017.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '套打设计器', ok: r.code === 0, code: r.code })
}

// v1018：渲染一致性。同一份模板 + 同一份数据交两端跑，比 @page/定位元素/表头/单元格/文本
// —— 套打「编辑器对齐了、打出来错位」只有这条能挡住（前提是 fixture 唯一）。
{
  console.log('\n── 渲染一致性契约（v1018）──')
  const r = run('print-parity-v1017.contract.mjs', [], { timeout: 90000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '渲染一致性', ok: r.code === 0, code: r.code })
}

// v1018：打印设置完整性。纸张拆单据/报表两套（旧扁平值必须能读）、手机端分享模板
// 映射的服务端校验、is_default 修复脚本只预演不写库。
{
  console.log('\n── 打印设置完整性契约（v1018）──')
  const r = run('print-settings-v1018.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '打印设置完整性', ok: r.code === 0, code: r.code })
}

// v1019：打印闭环。执行端点权限 / 六处单据入口 / 记录回写 / 五条阻断修复。
{
  console.log('\n── 打印闭环契约（v1019）──')
  const r = run('print-exec-v1019.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '打印闭环', ok: r.code === 0, code: r.code })
}

// v1022：「本页合计」标签禁令。列表**确实**是全量返回时，把标签写成「本页合计」会让人
// 误以为那只是眼前这一页 —— 数字没错，但信任被消耗掉了。契约只管**渲染给用户看的文案**
// （模板文本 / title·placeholder·aria-label / confirm·toast·alert·prompt 字面量），
// 注释里提到不算（注释大量引用被禁写法本身，算进来只会造出假红）。
// 自带 8 个坏样本自证有牙；豁免名单登记的是「数字确有分页上限」的真活口页面，只许缩短。
{
  console.log('\n── 「本页合计」标签禁令（v1022）──')
  const r = run('page-total-label.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '本页合计标签禁令', ok: r.code === 0, code: r.code })
}

// v1025（B-2）：7 页表尾合计**必须读服务端全量聚合**，前端不许再对可见行 reduce。
// 🔴 与上面 ㉟ 的区别：㉟ 管「表尾这一行有没有、取的什么字段」；
//    本契约管「**取数来源**」—— 表尾那几个 computed 的定义体里不许出现
//    `rows.reduce(...)` / 逐行累加。生产 0 行的页面现在看不出数字错，
//    但取数方式错了，一有数据就错，所以必须钉住。
// 自带 6 个坏样本自证有牙（改回 reduce / 恢复本地 filter / 标签改回「本页合计」）。
{
  console.log('\n── 7 页表尾读服务端聚合（v1025 / B-2）──')
  const r = run('footer-server-agg.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '表尾读服务端聚合', ok: r.code === 0, code: r.code })
}

// 2026-12-11：新建商品 → 包装单位 → 「小单位」下拉只有「件」+ 浅色下弹窗黑底。
// 根因全是原生 datalist（过滤行为不可关、弹窗是浏览器私有 UI 不可样式化），
// 已换成自绘候选组件 `src/components/SuggestInput.vue`。本契约钉住它的行为底线：
// 聚焦无条件全量 / 包含匹配 / 自由输入不被削 / 只用仓内主题变量 / 回车不提交 /
// 空态三种说清；并守住「其余 8 处 datalist 这轮不许顺手动」。
// 自带 6 个坏样本自证有牙（去掉 typed 闸门 / 改前缀 / 底色写死 / 回车不拦 /
// 静默 trim / 空态塞英文缩写）。
{
  console.log('\n── 候选输入框行为契约（v1026）──')
  const r = run('unit-suggest.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '候选输入框契约', ok: r.code === 0, code: r.code })
}

// 2026-12-12（P0）：新「新增客户」页 100% 崩 —— CustomFieldsPanel 写成
// `v-show="formTab === 'settle' && editTarget"` + `:entity-id="editTarget.id"`。
// `v-show` **不阻止渲染**，元素照旧创建 ⇒ null.id 在渲染期抛错 ⇒ 整壳进错误边界。
// 本契约钉住「取了可空 ref 属性的那一层必须是 v-if 且点名判空」，并全仓风控扫
// `v-show` + 可空属性同元素（当前 0 处）。自带 4 个坏样本 + 1 个对照组自证有牙。
{
  console.log('\n── 可空引用渲染期求值契约（P0）──')
  const r = run('archive-null-safe.contract.mjs', [], { timeout: 60000 })
  const tail = r.out.split('\n').filter(Boolean).slice(-2).join('\n   ')
  console.log(r.code === 0 ? '  ✅ PASS' : '  ❌ FAIL', '\n   ' + tail)
  results.push({ name: '可空引用空安全', ok: r.code === 0, code: r.code })
}

// ── 汇总 ────────────────────────────────────────────────────
const failed = results.filter((r) => !r.ok)
console.log('\n' + '='.repeat(66))
for (const r of results) {
  console.log(`  ${r.ok ? '✅' : '❌'} ${r.name.padEnd(20)} ${r.detail ?? ('rc=' + r.code)}`)
}
console.log('RESULT: ' + (failed.length === 0 ? 'ALL PASS' : `FAILED (${failed.length})`)
  + `   ${((Date.now() - t0) / 1000).toFixed(1)}s`)
console.log('='.repeat(66))
process.exit(failed.length === 0 ? 0 : 1)
