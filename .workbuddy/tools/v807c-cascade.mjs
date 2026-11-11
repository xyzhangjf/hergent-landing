/**
 * v807c：dump 聚焦按钮实际命中且含 outline 的 CSS 规则，按特异性排序。
 */
import { createRequire } from 'node:module'
import path from 'node:path'
const require = createRequire(path.resolve(import.meta.dirname, '../../hergent-cn-v2/package.json'))
const { chromium } = require('playwright')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })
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
let sel='button.btn-primary'
for(let i=0;i<140;i++){await page.keyboard.press('Tab');const on=await page.evaluate(({sel,i2})=>document.activeElement===[...document.querySelectorAll(sel)][i2],{sel,i2:idx});if(on)break}
const out = await page.evaluate(({sel,i2})=>{
  const el=[...document.querySelectorAll(sel)][i2]
  if(!el)return {err:'no el'}
  const res=[]
  for(const ss of document.styleSheets){
    let rules; try{rules=ss.cssRules}catch(e){continue}
    for(const r of rules){
      if(!r.selectorText) continue
      let match=false
      try{match=el.matches(r.selectorText)}catch(e){}
      if(!match) continue
      const s=r.style
      const hasOutline = s.outlineStyle||s.outlineWidth||s.outlineColor||s.outlineOffset||s.outline
      if(!hasOutline) continue
      // 计算特异性（粗略）
      const sel=r.selectorText
      const a=(sel.match(/#/g)||[]).length
      const b=(sel.match(/(\[[^\]]+\])|::?[a-z-]+|\.[a-zA-Z][\w-]*|::[a-z-]+/g)||[]).length
      res.push({sel, decl:r.cssText.split('{')[1]?.replace('}','').trim().slice(0,160), spec:`(${a},${b})`})
    }
  }
  return {matched:res, count:res.length}
}, {sel,i2:idx})
console.log('命中且含 outline 的规则数:', out.count)
for(const r of out.matched) console.log(`  spec${r.spec}  ${r.sel}  =>  ${r.decl}`)
await browser.close()
