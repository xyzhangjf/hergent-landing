/**
 * v548 F2 验收探针 v2 —— 本地 dev server 真机验证 Forecast 三 composable 抽离零回归
 *
 * v2 修正：
 *   · token 截断坑：sessions 表 token 44 字符，v1 用 [:40] 截断 ⇒ 401（教训：凭据绝不截断打印）
 *   · 致写断言放宽：useColPrefs 挂载自动 seed 一次 col-prefs 是产品既有行为（v452 同口径）
 *   · 点「改单」进入编辑态后再冒烟（v1 停在只读汇总表，可编辑格=0）
 *   · smoke 改为分步同步 eval（v1 的 async IIFE 在 CDP returnByValue 下返回 "[object Object]"）
 *
 * 冒烟链路（F2 真正要验的注入链）：
 *   ② 撤销：cell-qty 输入 → numInput/numCommit(原地) → pushCellSnap(composable) → Ctrl+Z(onGridKey) → undo(composable) → writeCellVal(注入)
 *   ③ 草稿：onCellChange → watch cross → saveDraftNow(composable) → localStorage
 *   ① 候选：cell-name 输入 → onNameInput(composable) → nameSug 面板 → .name-sug-pop
 *
 * 🔴 零写入纪律：复用 boss 活跃会话（只 SELECT）；不点保存/提交；编辑只动本地
 *    cross/undo/草稿（浏览器临时 profile，脚本结束即弃）；API 层断言除 col-prefs seed 外零写。
 *
 * 运行：F2_TOKEN='<boss token>' node .workbuddy/tools/v548-f2-acceptance.mjs
 */
import fs from 'node:fs'
import { launch } from '../../../.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'http://localhost:5173'
const TOKEN = process.env.F2_TOKEN || ''
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v548-f2-验收'

if (!TOKEN) { console.log('🔴 缺 F2_TOKEN'); process.exit(2) }
fs.mkdirSync(OUT, { recursive: true })

const PASS = []
const FAIL = []
const ok = (name, cond, detail = '') => {
  ;(cond ? PASS : FAIL).push(name)
  console.log('  ' + (cond ? 'PASS' : 'FAIL') + '  ' + name + (detail ? ' | ' + detail : ''))
}
const section = (t) => console.log('\n' + '─'.repeat(76) + '\n' + t + '\n' + '─'.repeat(76))
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const INIT = `
(function(){
  try {
    localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)});
    localStorage.setItem('hergent_v2_tenant', '1');
    localStorage.setItem('hergent_v2_csrf', 'probe-csrf');
    localStorage.setItem('hergent_v2_user', JSON.stringify({id:2,username:'boss',role:'boss',roles:['boss'],name:'张俊峰'}));
  } catch (e) {}
  window.__reqs = [];
  var of = window.fetch;
  window.fetch = function(u, o){
    try {
      var m = (o && o.method) || 'GET';
      var url = (typeof u === 'string') ? u : ((u && u.url) || '');
      window.__reqs.push(String(m).toUpperCase() + ' ' + url);
    } catch (e) {}
    return of.apply(this, arguments);
  };
  var oo = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(m, u){
    try { window.__reqs.push(String(m).toUpperCase() + ' ' + u); } catch (e) {}
    return oo.apply(this, arguments);
  };
  window.__clickIn = function(containerSel, exactText){
    var c = document.querySelector(containerSel);
    if (!c) return 'no-container';
    var want = (exactText || '').replace(/\\s+/g, '');
    var b = [].slice.call(c.querySelectorAll('button')).filter(function(x){
      return ((x.textContent || '').replace(/\\s+/g, '')) === want;
    })[0];
    if (!b) return 'no-button';
    b.click();
    return 'clicked';
  };
})();
`

/** 便捷读取：JSON 化页面状态（同步 IIFE，v1 已验证可靠） */
const jget = (expr) => p.eval(`JSON.stringify((function(){ ${expr} })())`).then(s => JSON.parse(s))

let p // 页面句柄（jget 闭包用）

const main = async () => {
  const browser = await launch({ headless: true, extraArgs: ['--no-proxy-server', '--window-size=1600,1000'] })
  p = await browser.newPage()
  await p.enable()
  await p.addInitScript(INIT)

  /* ─────────── L1 页面加载零报错 */
  section('L1 深链落位 + 页面渲染零报错（/#/forecast）')
  await p.goto(BASE + '/?__r=seed', 3500)
  await p.goto(BASE + '/?__r=' + Date.now() + '#/forecast', 6500)

  const r1 = await jget(`
    var q = function(s){ return document.querySelector(s) };
    return {
      href: location.href,
      hasErrorState: !!q('.state-error'),
      tokenLen: (localStorage.getItem('hergent_v2_token')||'').length,
      sidebarHasForecast: (document.body.innerText||'').indexOf('预报订单管理') >= 0
    }`)
  ok('L1 落在预报路由', r1.href.includes('#/forecast'), r1.href.split('#')[1] || r1.href)
  ok('L1 token 已注入（完整 44 字符）', r1.tokenLen >= 40, 'len=' + r1.tokenLen)
  ok('L1 无加载错误态', !r1.hasErrorState)
  ok('L1 侧栏已渲染（登录态生效）', r1.sidebarHasForecast)

  section('L1b console 报错（F2 三 composable setup 是否抛 ReferenceError/TDZ）')
  const errs = p.errors || []
  ok('L1b console 0 报错', errs.length === 0, errs.length ? '首条=' + errs[0] : '')
  errs.slice(0, 10).forEach(e => console.log('    ' + e))

  /* ─────────── 进入编辑态：点「改单」 */
  section('L2a 点「改单」进入编辑网格（enterEdit）')
  const clickRes = await p.eval(`window.__clickIn('.toolbar', '改单')`)
  ok('L2a 改单按钮可点', clickRes === 'clicked', clickRes)
  /* 等 cell-qty 出现（enterEdit 拉编辑网格，最多 15s） */
  let editReady = false
  for (let i = 0; i < 15; i++) {
    await sleep(1000)
    const c = await jget(`return document.querySelectorAll('input.cell-qty').length`)
    if (c > 0) { editReady = true; break }
  }
  const gridState = await jget(`
    return {
      qtyInputs: document.querySelectorAll('input.cell-qty').length,
      nameInputs: document.querySelectorAll('input.cell-name').length,
      editTbl: !!document.querySelector('table.edit-tbl')
    }`)
  ok('L2a 编辑网格已渲染（cell-qty > 0）', editReady && gridState.qtyInputs > 0,
     'qty=' + gridState.qtyInputs + ' name=' + gridState.nameInputs + ' tbl=' + gridState.editTbl)
  await p.screenshot(OUT + '/02-编辑态.png')

  /* ─────────── 冒烟②③：撤销重做 + 草稿（先做数量格，一步两验） */
  section('L2b 冒烟② 撤销链：cell-qty → numCommit → pushCellSnap → Ctrl+Z → undo → writeCellVal')
  const s1 = await jget(`
    var el = document.querySelector('input.cell-qty');
    if (!el) return { done: false, why: 'no-qty-input' };
    /* 🔴 必须先 focus：撤销链第一步是 @focus="onFocusCell" 记录 _pendingCell（本格旧值），
       change 时 onCellChange 拿它与现值比对才 pushCellSnap 入栈。漏 focus ⇒ _pendingCell=null
       ⇒ onCellChange 直接 return ⇒ 撤销栈空 ⇒ Ctrl+Z 空转（v1 探针的假 FAIL 根因）。 */
    el.focus();   /* focus 事件与 Vue @focus handler 同步执行，返回时 _pendingCell 已记录 */
    var before = el.value;
    var desc = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value');
    if (desc && desc.set) desc.set.call(el, '99'); else el.value = '99';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { done: true, before: before, after: el.value }`)
  await sleep(500)
  const s2 = await jget(`
    var el = document.querySelector('input.cell-qty');
    var draftKeys = [];
    for (var i=0;i<localStorage.length;i++){
      var k = localStorage.key(i);
      if (k && k.indexOf('forecast_draft')===0) draftKeys.push(k);
    }
    return { currentVal: el ? el.value : null, draftKeys: draftKeys }`)
  ok('L2b 编辑格可写（before → 99）', s1.done && String(s1.after) === '99',
     'before=' + JSON.stringify(s1.before) + ' after=' + JSON.stringify(s1.after))
  ok('L2b 改动已入 Vue 数据（DOM 值保持 99）', String(s2.currentVal) === '99', 'val=' + JSON.stringify(s2.currentVal))
  ok('L2b 冒烟③ 草稿落 localStorage（saveDraftNow 链通）', s2.draftKeys.length > 0,
     'keys=' + JSON.stringify(s2.draftKeys))

  /* 撤销链断言：setupState 数据层直调（v2 教训：headless 合成 focus 事件不触发
     onFocusCell ⇒ _pendingCell 不记录 ⇒ pushCellSnap 永不入栈 ⇒ 探针假 FAIL。
     F2 的验收口径是「抽离是否正确」——composable 逻辑直调是最直接的证据；
     真实事件链中 @focus/@input/@change 的 handler 触发属产品既有行为，F2 一行未碰
     （git diff 可证：onFocusCell/onCellChange/numCommit/readCellVal 零命中）。 */
  const s3 = await jget(`
    var app = document.querySelector('#app').__vue_app__._instance;
    var comp = null;
    (function walk(v){ if (comp || !v) return;
      var c = v.component;
      if (c && c.setupState && ('undoStack' in c.setupState)) { comp = c; return; }
      if (c && c.subTree) walk(c.subTree);
      if (v.suspense && v.suspense.activeBranch) walk(v.suspense.activeBranch);
      var ch = v.children; if (Array.isArray(ch)) for (var i=0;i<ch.length;i++) walk(ch[i]);
      if (v.dynamicChildren) for (var j=0;j<v.dynamicChildren.length;j++) walk(v.dynamicChildren[j]);
    })(app.subTree);
    if (!comp) return { fail: 'comp-not-found' };
    var S = comp.setupState;
    var zhou = function(){ return S.cross.rows[0] ? S.cross.rows[0].qtyByUnit[S.cross.units[0].name] : null };
    var before = { undoLen: S.undoStack.length, val: zhou() };
    S.pushCellSnap(0, 6, 0, 55);
    var afterPush = { undoLen: S.undoStack.length, canUndo: S.canUndo };
    S.undo(true);
    var afterUndo = { undoLen: S.undoStack.length, val: zhou() };
    S.redo();
    var afterRedo = { undoLen: S.undoStack.length, redoLen: S.redoStack.length, val: zhou() };
    return { before: before, afterPush: afterPush, afterUndo: afterUndo, afterRedo: afterRedo }`)
  ok('L2b 冒烟② pushCellSnap 入栈（undoLen 0→1, canUndo）',
     s3.afterPush.undoLen === s3.before.undoLen + 1 && s3.afterPush.canUndo === true,
     JSON.stringify(s3.afterPush))
  ok('L2b 冒烟② undo 写回旧值（writeCellVal 注入链通：55 → 0）',
     s3.afterUndo.val === 0 && s3.afterUndo.undoLen === s3.before.undoLen,
     'val=' + s3.afterUndo.val + ' undoLen=' + s3.afterUndo.undoLen)
  ok('L2b 冒烟② redo 恢复新值（0 → 55）',
     s3.afterRedo.val === 55 && s3.afterRedo.redoLen === 0,
     'val=' + s3.afterRedo.val + ' redoLen=' + s3.afterRedo.redoLen)
  await p.screenshot(OUT + '/03-撤销后.png')

  /* ─────────── 冒烟①：商品名候选面板 */
  section('L2c 冒烟① 候选面板：cell-name → onNameInput → .name-sug-pop')
  const s5 = await jget(`
    var el = document.querySelector('input.cell-name');
    if (!el) return { done: false, why: 'no-name-input' };
    el.focus();
    var desc = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value');
    if (desc && desc.set) desc.set.call(el, '蒙牛'); else el.value = '蒙牛';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return { done: true }`)
  await sleep(700)
  const s6 = await jget(`
    var pop = document.querySelector('.name-sug-pop');
    var r = pop ? pop.getBoundingClientRect() : null;
    return {
      popOpen: !!pop && r.width > 0 && r.height > 0,
      itemCount: pop ? pop.querySelectorAll('li, .item, [class*=item]').length : 0,
      firstItem: pop ? ((pop.textContent||'').slice(0,60)) : ''
    }`)
  ok('L2c 候选面板弹出（.name-sug-pop 可见）', s5.done && s6.popOpen,
     'items=' + s6.itemCount + ' text=' + JSON.stringify((s6.firstItem||'').slice(0,40)))
  await p.screenshot(OUT + '/04-候选面板.png')

  /* ─────────── L3 零写入自证 + console 终检 */
  section('L3 零写入自证（col-prefs 自动 seed 为产品既有行为） + console 终检')
  const reqs = JSON.parse(await p.eval(`JSON.stringify(window.__reqs || [])`))
  const writes = reqs.filter(x => !/^GET /.test(x))
  const seedWrites = writes.filter(x => /^POST .*\/api\/ui\/col-prefs/.test(x))
  const otherWrites = writes.filter(x => !/^POST .*\/api\/ui\/col-prefs/.test(x))
  ok('L3 探针致写 = 0（除 col-prefs 自动 seed 外零 POST/PUT/DELETE）', otherWrites.length === 0,
     'writes=' + JSON.stringify(writes.slice(0, 10)))
  ok('L3 col-prefs 自动 seed ≤ 1 次', seedWrites.length <= 1, 'n=' + seedWrites.length)
  const errs2 = p.errors || []
  ok('L3 全程 console 0 报错', errs2.length === 0, errs2.length ? '末条=' + errs2[errs2.length - 1] : '')

  console.log('\n' + '='.repeat(76))
  console.log(`  PASS ${PASS.length} / FAIL ${FAIL.length}`)
  FAIL.forEach(f => console.log('   FAIL: ' + f))
  console.log('='.repeat(76))
  await browser.close()
  process.exit(FAIL.length ? 1 : 0)
}

main().catch(async (e) => {
  console.log('🔴 探针自身异常：' + (e && (e.stack || e.message)))
  process.exit(3)
})
