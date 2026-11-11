/**
 * v548 撤销链诊断 —— 分步定位 F2 撤销冒烟 FAIL 断在哪一环
 *
 * 旁证探针：「回退」按钮（tb-edit-group，:disabled="!dirtySinceSave"）
 *   dirtySinceSave 只在 pushCellSnap 里置真 ⇒ 回退按钮 enabled ⇔ pushCellSnap 执行过。
 *   Ctrl+Z 后「重做」不可从 DOM 读，但 undo 执行会改变 DOM 值本身。
 */
import fs from 'node:fs'
import { launch } from '../../../.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'http://localhost:5173'
const TOKEN = process.env.F2_TOKEN || ''
if (!TOKEN) { console.log('🔴 缺 F2_TOKEN'); process.exit(2) }

const INIT = `
(function(){
  try {
    localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)});
    localStorage.setItem('hergent_v2_tenant', '1');
    localStorage.setItem('hergent_v2_csrf', 'probe-csrf');
    localStorage.setItem('hergent_v2_user', JSON.stringify({id:2,username:'boss',role:'boss',roles:['boss'],name:'张俊峰'}));
  } catch (e) {}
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
const jget = (expr) => p.eval(`JSON.stringify((function(){ ${expr} })())`).then(s => JSON.parse(s))
let p
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const st = (t) => console.log('\n── ' + t)

const main = async () => {
  const browser = await launch({ headless: true, extraArgs: ['--no-proxy-server', '--window-size=1600,1000'] })
  p = await browser.newPage()
  await p.enable()
  await p.addInitScript(INIT)
  await p.goto(BASE + '/?__r=seed', 3000)
  await p.goto(BASE + '/?__r=' + Date.now() + '#/forecast', 6000)

  st('进入编辑态')
  console.log('click 改单:', await p.eval(`window.__clickIn('.toolbar', '改单')`))
  for (let i = 0; i < 15; i++) {
    await sleep(1000)
    if ((await jget(`return document.querySelectorAll('input.cell-qty').length`)) > 0) break
  }

  st('STEP1 初始态：第一个 cell-qty 的索引 + 回退按钮状态（focus 前）')
  console.log(JSON.parse(await p.eval(`JSON.stringify((function(){
    var el = document.querySelector('input.cell-qty');
    var hbtn = [].slice.call(document.querySelectorAll('button')).filter(function(b){
      return ((b.textContent||'').replace(/\\s+/g,'')) === '回退' })[0];
    return {
      dataR: el && el.dataset.r, dataC: el && el.dataset.c,
      value: el && el.value,
      focused: document.activeElement === el,
      huituiDisabled: hbtn ? hbtn.disabled : 'no-btn',
      activeTag: document.activeElement && document.activeElement.tagName
    };
  })())`)))

  st('STEP2 el.focus() 后：focus 事件是否被 Vue 处理（无直接旁证，读 activeElement）')
  console.log(JSON.parse(await p.eval(`JSON.stringify((function(){
    var el = document.querySelector('input.cell-qty');
    el.focus();
    return { focusedNow: document.activeElement === el };
  })())`)))

  st('STEP3 设值+input+change 后：回退按钮 disabled？(=pushCellSnap 是否执行) + 值')
  console.log(JSON.parse(await p.eval(`JSON.stringify((function(){
    var el = document.querySelector('input.cell-qty');
    var desc = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value');
    if (desc && desc.set) desc.set.call(el, '99'); else el.value = '99';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    var hbtn = [].slice.call(document.querySelectorAll('button')).filter(function(b){
      return ((b.textContent||'').replace(/\\s+/g,'')) === '回退' })[0];
    return {
      valueAfter: el.value,
      huituiDisabled: hbtn ? hbtn.disabled : 'no-btn'
    };
  })())`)))
  await sleep(500)

  st('STEP4b 一体化同步链：edit-tbl 内 input → focus → 设值 → change → Ctrl+Z → 值+toast')
  console.log(JSON.parse(await p.eval(`JSON.stringify((function(){
    var tbl = document.querySelector('table.edit-tbl');
    var el = tbl && tbl.querySelector('input.cell-qty');
    if (!el) return { fail: 'no-input-in-edit-tbl', tblExists: !!tbl };
    el.focus();
    var before = el.value;
    var desc = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value');
    if (desc && desc.set) desc.set.call(el, '77'); else el.value = '77';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    var afterSet = el.value;
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    var toasts = [].slice.call(document.querySelectorAll('.toast .toast-msg')).map(function(x){ return x.textContent });
    return {
      tblExists: !!tbl, dataR: el.dataset.r, dataC: el.dataset.c,
      before: before, afterSet: afterSet, afterUndo: el.value, toasts: toasts
    };
  })())`)))
  await sleep(400)

  st('STEP9 终极武器：直达 Vue setupState，数据层直查撤销栈')
  console.log(JSON.parse(await p.eval(`JSON.stringify((function(){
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
    var snap = function(tag){ return {
      tag: tag, undoLen: S.undoStack.length, redoLen: S.redoStack.length,
      canUndo: S.canUndo, dirty: S.dirtySinceSave,
      row0: JSON.stringify(S.cross.rows[0] ? S.cross.rows[0].qtyByUnit : null)
    }; };
    var s0 = snap('before');
    var el = document.querySelector('table.edit-tbl input.cell-qty');
    if (!el) return { fail: 'no-input', s0: s0 };
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    el.focus();
    var desc = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value');
    if (desc && desc.set) desc.set.call(el, '55'); else el.value = '55';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    var s1 = snap('after-change');
    var evt = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true });
    el.dispatchEvent(evt);
    var s2 = snap('after-ctrlz');
    return { s0: s0, s1: s1, s2: s2, prevented: evt.defaultPrevented,
      units0: S.cross.units && S.cross.units[0] ? S.cross.units[0].name : null,
      visibleColsLen: S.visibleCols.length,
      undoType: typeof S.undo, pushType: typeof S.pushCellSnap };
  })())`)))
  st('STEP10 直调 composable：pushCellSnap / undo 纯逻辑测试（绕过 DOM 事件）')
  console.log(JSON.parse(await p.eval(`JSON.stringify((function(){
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
    var before = { undoLen: S.undoStack.length, zhou: S.cross.rows[0] ? S.cross.rows[0].qtyByUnit['周运潘'] : null };
    /* ① composable 栈操作：直调 pushCellSnap(0, 6, old=0, new=55) */
    S.pushCellSnap(0, 6, 0, 55);
    var afterPush = { undoLen: S.undoStack.length, canUndo: S.canUndo };
    /* ② undo 逻辑：writeCellVal(0,6,old=0) 应把数据写回 0 */
    S.undo(true);   /* silent=true 不弹 toast */
    var afterUndo = { undoLen: S.undoStack.length, redoLen: S.redoStack.length, zhou: S.cross.rows[0] ? S.cross.rows[0].qtyByUnit['周运潘'] : null };
    /* ③ 重做：数据应回到 55 */
    S.redo();
    var afterRedo = { undoLen: S.undoStack.length, redoLen: S.redoStack.length, zhou: S.cross.rows[0] ? S.cross.rows[0].qtyByUnit['周运潘'] : null };
    return { before: before, afterPush: afterPush, afterUndo: afterUndo, afterRedo: afterRedo };
  })())`)))
  console.log('console 报错:', JSON.stringify(p.errors.slice(0, 6)))
  await browser.close()
}
main().catch(e => { console.log('🔴 异常：' + (e.stack || e.message)); process.exit(3) })
