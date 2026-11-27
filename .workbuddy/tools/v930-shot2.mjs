import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false })
await page.goto('file:///tmp/v930-mock.html', 1200)
await sleep(800)
await page.eval(`(function(){
  document.body.style.background='#ffffff'
  document.querySelector('.app').style.display='none'
  document.getElementById('ov').style.display='none'
  return 1 })()`)
await sleep(300)
console.log(await page.screenshot('/tmp/v930-clean.png'))
console.log(JSON.stringify(await page.eval('(function(){var m=document.querySelector(".modal").getBoundingClientRect();return [Math.round(m.x),Math.round(m.y),Math.round(m.width),Math.round(m.height)]})()')))
await br.close()
