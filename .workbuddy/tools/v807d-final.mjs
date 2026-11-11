/**
 * v807d：决定性探测聚焦 .btn-primary 的已解析 outline，并注入对照规则。
 */
import { createRequire } from 'node:module'
import path from 'node:path'
const require = createRequire(path.resolve(import.meta.dirname, '../../hergent-cn-v2/package.json'))
const { chromium } = require('playwright')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 3 })
const page = await ctx.newPage()
await page.goto('https://hergent.cn/?cb='+Date.now(), { waitUntil:'domcontentloaded', timeout:60000 })
await sleep(2200)
await page.evaluate(()=>{const e=[...document.querySelectorAll('button,a')].find(x=>/演示/.test(x.textContent||''));e&&e.click()})
await sleep(3200)
await page.evaluate(()=>{location.hash='#/forecast?tab=config'})
await sleep(3000)
const idx = await page.evaluate(()=>{const els=[...document.querySelectorAll('button.btn-primary')];let el=els.find(e=>/新建配置/.test(e.textContent||''))||els[0];if(!el)return -1;el.scrollIntoView({block:'center'});return els.indexOf(el)})
await sleep(300)
await page.evaluate(()=>document.body.focus())
const sel='button.btn-primary'
for(let i=0;i<140;i++){await page.keyboard.press('Tab');const on=await page.evaluate(({sel,i2})=>document.activeElement===[...document.querySelectorAll(sel)][i2],{sel,i2:idx});if(on)break}
// 注入对照：强制 outline 红线，确认元素能响应 outline
await page.addStyleTag({content:'button.btn-primary:focus-visible{outline:4px dashed magenta !important;outline-offset:0 !important}'})
await sleep(300)
const r = await page.evaluate(({sel,i2})=>{
  const el=[...document.querySelectorAll(sel)][i2]
  const c=getComputedStyle(el)
  return {
    cls:(el.className||'').toString(),
    outlineStyle:c.outlineStyle, outlineWidth:c.outlineWidth, outlineColor:c.outlineColor, outlineOffset:c.outlineOffset,
    color:c.color,
    pd:c.getPropertyValue('--p-dark'),
    tabIndex: el.getAttribute('tabindex'),
    tag: el.tagName,
  }
}, {sel,i2:idx})
console.log('聚焦 .btn-primary 已解析 outline:', JSON.stringify(r,null,2))
const box = await page.locator(sel).nth(idx).boundingBox().catch(()=>null)
if(box){const sh='/tmp/v807d-final.png';await page.screenshot({path:sh,clip:{x:Math.max(0,box.x-40),y:Math.max(0,box.y-40),width:Math.min(400,box.width+80),height:Math.min(160,box.height+80)}});console.log('截图:',sh)}
await browser.close()
