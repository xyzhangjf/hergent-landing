/**
 * v954-history-time-probe.mjs —— 副驾历史会话「仅查看不改时间」真机验证
 *
 * 用户报障：点开历史消息只是查看、没发消息，历史面板那条会话的时间却变成查看时刻。
 * 修复后判据：查看前后该会话显示的时间文本不变、无 console 报错。
 *
 * 账号用 boss（历史会话多）；只读查看，绝不发消息、不点删除/新对话。
 */
import { launch } from './lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const log = (s) => console.log(s)

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,detail:d.detail||d.message||""});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true,user:(d.user&&d.user.username)||""})})'

// 打开副驾抽屉：顶栏 .tb-copilot（Shell.vue openCopilot）
const JS_OPEN_COPILOT = `(()=>{
  var b=document.querySelector('.tb-copilot');
  if(b){b.click();return 'clicked:.tb-copilot'}
  return 'notfound'
})()`

// 点历史会话按钮：title="历史会话"
const JS_CLICK_HISTORY = `(()=>{
  var bs=Array.from(document.querySelectorAll('button,[title]'));
  var b=bs.find(x=>(x.getAttribute('title')||'')==='历史会话');
  if(b){b.click();return true}return false
})()`

// 读历史列表每条会话的 标题 + 时间文本（.cp-hist-item 内），返回 JSON
const JS_READ_LIST = `(()=>{
  var items=Array.from(document.querySelectorAll('.cp-hist-item'));
  return JSON.stringify(items.slice(0,8).map(function(el,i){
    var t='';
    var all=Array.from(el.querySelectorAll('*'));
    for(var k=0;k<all.length;k++){var s=(all[k].innerText||'').trim();if(/^\\d{1,2}:\\d{2}$|^\\d{1,2}\\/\\d{1,2}\\s/.test(s)){t=s;break}}
    return {i:i,title:(el.innerText||'').split('\\n')[0].slice(0,24),time:t}
  }))
})()`

// 点开第 idx 条会话
const JS_OPEN_ITEM = (idx) => `(()=>{var el=document.querySelectorAll('.cp-hist-item')[${idx}];if(el){el.click();return true}return false})()`

let browser
let failed = false
try {
  log('=== v954 历史会话查看不改时间 · 真机验证 ===')
  browser = await launch()
  const page = await browser.newPage()
  await page.enable()
  log('浏览器就绪')

  await page.goto(BASE, 3500)
  // demo-login：返回 demo 租户 boss token（有副驾权限），验证 UI 无报错 + 面板可开
  const JS_DEMO = `fetch('/api/auth/demo-login',{method:'POST'}).then(r=>r.json().then(d=>({s:r.status,d:d})))
    .then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,detail:d.detail||d.message||''});
    localStorage.setItem('hergent_v2_token',d.token);
    if(d.tenant_id)localStorage.setItem('hergent_v2_tenant',String(d.tenant_id));
    if(d.user)localStorage.setItem('hergent_v2_user',JSON.stringify(d.user));
    return JSON.stringify({ok:true,user:d.user&&d.user.username,role:d.user&&d.user.role,demo:true})})`
  let li = JSON.parse(await page.eval(JS_DEMO))
  log('demo 登录：' + JSON.stringify(li))
  if (!li.ok) {
    li = JSON.parse(await page.eval(JS_LOGIN(USER, PASS)))
    log('回退账号登录：' + JSON.stringify(li))
  }
  if (!li.ok) { log('⛔ 登录失败，无法验证'); process.exit(2) }

  await page.goto(BASE + '/#/forecast', 4500)
  await sleep(1500)

  // 打开副驾
  const diag = await page.eval(`JSON.stringify({tbCopilot:!!document.querySelector('.tb-copilot'),copilot:document.querySelectorAll('[class*=copilot]').length,bodyLen:(document.body.innerText||'').length,url:location.href})`)
  log('DOM 诊断：' + diag)
  let op = await page.eval(JS_OPEN_COPILOT)
  log('打开副驾：' + op)
  await sleep(1200)
  // 有些实现首次进入会自动恢复最近会话并显示对话；点历史按钮切到历史视图
  const his = await page.eval(JS_CLICK_HISTORY)
  log('点历史按钮：' + his)
  await sleep(1800)

  const listBefore = JSON.parse(await page.eval(JS_READ_LIST))
  log('查看前历史列表（前8条）：' + JSON.stringify(listBefore))
  if (!listBefore.length) { log('⛔ 无历史会话，无法验证（账号可能无会话）'); process.exit(3) }

  // 点开第 0 条查看（纯前端查看，不发消息）
  const opened = await page.eval(JS_OPEN_ITEM(0))
  log('点开第0条查看：' + opened)
  await sleep(1200)
  // 再点历史回到列表
  await page.eval(JS_CLICK_HISTORY)
  await sleep(1800)
  const listAfter = JSON.parse(await page.eval(JS_READ_LIST))
  log('查看后历史列表（前8条）：' + JSON.stringify(listAfter))

  // 判据：按**索引**对齐（同名会话多条，按 title 对齐会错位误判）。
  // 查看不改 updated_at ⇒ 列表排序也不应变化 ⇒ 同索引应是同一条会话、时间相同。
  // 排除 time 为空的新会话（本地即时生成、无服务端时间）。
  let changed = []
  const n = Math.min(listBefore.length, listAfter.length)
  for (let i = 0; i < n; i++) {
    const b = listBefore[i], a = listAfter[i]
    if (b.time && a.time && a.time !== b.time) changed.push({ idx: i, title: b.title, before: b.time, after: a.time })
  }
  const orderChanged = listBefore.length === listAfter.length &&
    listBefore.some((b, i) => b.title !== listAfter[i].title)
  if (changed.length || orderChanged) {
    log('❌ 时间被查看改写或列表顺序变化：' + JSON.stringify({ changed, orderChanged })); failed = true
  } else {
    log('✅ 查看前后会话时间与顺序均未变')
  }

  const errs = (page.errors || []).filter(e => !/favicon|net::ERR/.test(e))
  if (errs.length) { log('❌ 页面报错：' + JSON.stringify(errs.slice(0, 5))); failed = true }
  else log('✅ 无 console.error / 未捕获异常')

  log(failed ? '\n❌ FAIL' : '\n✅ PASS')
  process.exit(failed ? 1 : 0)
} catch (e) {
  log('探针异常：' + (e && e.stack || e))
  process.exit(9)
} finally {
  if (browser && browser.close) { try { await browser.close() } catch (_) {} }
}
