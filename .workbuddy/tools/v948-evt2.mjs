/* v948 最小验证（真实鼠标点击版）：focus/focusin 是否派发；程序性 focus() 不派发已被证明 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 6000)
await sleep(2000)
const box = await page.eval(`(()=>{
  const d=document.createElement('div')
  d.style.cssText='position:fixed;left:40px;top:40px;z-index:99999;background:#fff;padding:10px;border:1px solid #ccc'
  d.innerHTML='<table><tbody><tr><td><input id="z1" inputmode="numeric" value="12" style="width:120px;height:28px"></td></tr></tbody></table>'
  document.body.appendChild(d)
  window.__seen=[]
  document.addEventListener('focus', ()=>window.__seen.push('focus-cap'), true)
  document.addEventListener('focusin', ()=>window.__seen.push('focusin-cap'), true)
  const el=document.getElementById('z1')
  const r=el.getBoundingClientRect()
  return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2)}
})()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 })
await sleep(350)
console.log('点击后:', JSON.stringify(await page.eval(`(()=>{
  const el=document.getElementById('z1')
  return {seen:window.__seen, active:document.activeElement.id, s:el.selectionStart, e:el.selectionEnd, len:el.value.length}
})()`)))
await br.close()
