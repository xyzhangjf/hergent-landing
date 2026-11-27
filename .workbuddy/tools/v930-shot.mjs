import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false })
await page.goto('file:///tmp/v930-mock.html', 1200)
await sleep(900)

const r1 = await page.screenshot('/tmp/v930-panel.png')
console.log('shot1', r1)

await page.eval(`(function(){ document.getElementById('ov').style.display='none'; document.getElementById('md').style.display='none'; return 1 })()`)
await sleep(300)
const r2 = await page.screenshot('/tmp/v930-page.png')
console.log('shot2', r2)

const geo = await page.eval(`(function(){
  const r = document.querySelector('.need').getBoundingClientRect()
  const m = document.querySelector('.modal').getBoundingClientRect()
  return { btn: {x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width), h:Math.round(r.height)},
           modal: {x:Math.round(m.x), y:Math.round(m.y), w:Math.round(m.width), h:Math.round(m.height)} }
})()`)
console.log(JSON.stringify(geo))
await br.close()
