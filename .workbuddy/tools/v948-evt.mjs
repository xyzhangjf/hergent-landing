/* v948 最小验证：focus / focusin 在合成 input 上是否派发（决定全局规则用哪个事件） */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.goto('https://hergent.cn/#/login', 6000)
await sleep(1500)
const r = await page.eval(`(()=>{
  const d=document.createElement('div')
  d.style.cssText='position:fixed;left:20px;top:20px;z-index:99999;background:#fff;padding:6px'
  d.innerHTML='<table><tbody><tr><td><input id="z1" inputmode="numeric" value="12"></td></tr></tbody></table>'
  document.body.appendChild(d)
  const el=document.getElementById('z1')
  const seen=[]
  document.addEventListener('focus', ()=>seen.push('focus-cap'), true)
  document.addEventListener('focusin', ()=>seen.push('focusin-cap'), true)
  el.addEventListener('focus', ()=>seen.push('focus-el'))
  el.addEventListener('focusin', ()=>seen.push('focusin-el'))
  el.focus()
  return {seen, active:document.activeElement.id, s:el.selectionStart, e:el.selectionEnd}
})()`)
console.log('同步结果:', JSON.stringify(r))
await sleep(400)
console.log('400ms 后:', JSON.stringify(await page.eval(`(()=>{const el=document.getElementById('z1');return {active:document.activeElement.id,s:el.selectionStart,e:el.selectionEnd}})()`)))
await br.close()
