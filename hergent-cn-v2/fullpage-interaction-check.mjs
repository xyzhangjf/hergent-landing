// 全站全屏编辑交互系统检查：新建/编辑/必填校验/浏览器后退/列表刷新（4 主档）
import { chromium } from 'playwright'
const BASE = 'http://127.0.0.1:8913'
const out = []; let fails = 0
const ok = (k, v, e='') => { out.push((v?'✅':'❌')+' '+k+(e?' ｜ '+e:'')); if(!v) fails++ }
const browser = await chromium.launch({ channel: 'chrome', headless: true })

async function mkCtx (seed) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } })
  await ctx.addCookies([{ name: 'hergent_auth', value: '1', domain: '127.0.0.1', path: '/' }])
  let list = seed()
  let getN = 0, postN = 0, putN = 0
  const peek = () => ({ getN, postN, putN, list })
  await ctx.route('**/api/**', r => {
    const u = r.request().url(); const m = r.request().method()
    let body = {}
    if (u.includes('/api/auth/me')) body = { user: { role: 'boss', roles: ['data','crm','stock','hr'] } }
    else if (u.includes('/api/auth/permissions')) body = { permissions: ['data','crm','stock','hr','sales','dashboard'], user: { role: 'boss' }, custom_roles: [] }
    else if (u.includes('/api/warehouses/full') && m==='GET') { getN++; body = list }
    else if (u.includes('/api/warehouses/full') && m==='POST') { postN++; const d=JSON.parse(r.request().postData()||'{}'); list=list.concat([{id:2,...d}]); body={id:2} }
    else if (u.includes('/api/warehouses/full') && m==='PUT') { putN++; const d=JSON.parse(r.request().postData()||'{}'); list=list.map(x=>x.id===1?{...x,...d}:x); body={success:true} }
    else body = { items: [], total: 0 }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  return { ctx, peek }
}

// A. 仓库编辑流程：点编辑→改名→保存→列表刷新
{
  const { ctx, peek } = await mkCtx(() => [{id:1,name:'原仓',address:'',contact_name:'',contact_phone:'',is_default:1}])
  const p = await ctx.newPage()
  await p.goto(`${BASE}/#/archive/warehouses`, { waitUntil:'domcontentloaded' }); await p.waitForTimeout(700)
  await p.locator('table.tbl tbody tr').first().getByRole('button',{name:'编辑'}).click()
  await p.waitForTimeout(600)
  ok('编辑→全屏壳', await p.locator('.aes-page').count()===1 && /\/warehouses\/1\/edit/.test(p.url()))
  ok('编辑表单回填原名', (await p.locator('.aes-page input').first().inputValue())==='原仓')
  await p.locator('.aes-page input').first().fill('改名仓')
  await p.locator('.aes-ft').getByRole('button',{name:'保存'}).click()
  await p.waitForTimeout(900)
  const rows = await p.locator('table.tbl tbody tr').allTextContents()
  ok('编辑保存后回列表', /\/archive\/warehouses$/.test(p.url()))
  ok('编辑后列表显示新名', rows.some(t=>t.includes('改名仓')), rows.join('|').slice(0,80))
  ok('编辑确实PUT', peek().putN>=1, 'PUT='+peek().putN)
  await ctx.close()
}

// B. 必填校验：空名称点保存不提交
{
  const { ctx, peek } = await mkCtx(() => [{id:1,name:'原仓',is_default:1}])
  const p = await ctx.newPage()
  await p.goto(`${BASE}/#/archive/warehouses/new`, { waitUntil:'domcontentloaded' }); await p.waitForTimeout(700)
  await p.locator('.aes-ft').getByRole('button',{name:'保存'}).click()
  await p.waitForTimeout(500)
  ok('空名称不提交', peek().postN===0, 'POST='+peek().postN)
  ok('空名称留在编辑页', /\/warehouses\/new/.test(p.url()))
  ok('有错误提示(toast)', await p.locator('.toast, .toast-err, [class*=toast]').count()>0)
  await ctx.close()
}

// C. 浏览器后退：编辑页后退→回列表+壳关闭
{
  const { ctx, peek } = await mkCtx(() => [{id:1,name:'原仓',is_default:1}])
  const p = await ctx.newPage()
  await p.goto(`${BASE}/#/archive/warehouses`, { waitUntil:'domcontentloaded' }); await p.waitForTimeout(600)
  await p.getByRole('button',{name:/新建仓库/}).first().click(); await p.waitForTimeout(500)
  ok('新建→全屏', await p.locator('.aes-page').count()===1)
  await p.goBack(); await p.waitForTimeout(600)
  ok('浏览器后退→回列表', /\/archive\/warehouses$/.test(p.url()), p.url())
  ok('后退后壳关闭', await p.locator('.aes-page').count()===0)
  await ctx.close()
}

await browser.close()
console.log(out.join('\n'))
console.log(`\n结果：${out.length-fails} 通过 / ${fails} 失败`)
process.exit(fails?1:0)
