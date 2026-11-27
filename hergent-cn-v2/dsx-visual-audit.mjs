// P4 视觉实测：给 D/S/X 页喂真实感数据，截图找与舟谱四段式的差距
import { chromium } from 'playwright'
const BASE = 'http://127.0.0.1:8913'
const b = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } })
await ctx.addCookies([{ name: 'hergent_auth', value: '1', domain: '127.0.0.1', path: '/' }])

const ACCT_TYPES = [
  { key: 'accounts', label: '账户', hint: '收付款用的账户（现金 / 银行 / 微信）。', count: 4, pk: 'id', name_col: 'name', admin_write: false,
    fields: [
      { name: 'name', label: '账户名称', type: 'text', required: true, options: [], admin_only: false, hint: '', hide_in_table: false },
      { name: 'code', label: '账户编号', type: 'text', options: [], admin_only: false, hint: '', hide_in_table: false },
      { name: 'acc_type', label: '账户类型', type: 'select', options: [{value:'现金',label:'现金'},{value:'银行',label:'银行'}], admin_only: false, hint: '', hide_in_table: false },
      { name: 'opening_balance', label: '期初余额', type: 'money', options: [], admin_only: true, hint: '', hide_in_table: false },
      { name: 'sort_order', label: '排序号', type: 'int', options: [], admin_only: false, hint: '', hide_in_table: false },
    ] }
]
const ACCT_ROWS = [
  { id: 1, name: '现金账户', code: 'CASH', acc_type: '现金', opening_balance: 12000, sort_order: 1 },
  { id: 2, name: '招行基本户', code: 'CMB001', acc_type: '银行', opening_balance: 350000, sort_order: 2 },
  { id: 3, name: '微信零钱', code: 'WX', acc_type: '微信', opening_balance: 800, sort_order: 3 },
  { id: 4, name: '支付宝', code: 'ALI', acc_type: '支付宝', opening_balance: 0, sort_order: 4 },
]

const MOCK = (u) => {
  if (u.includes('/api/auth/me')) return { user: { role: 'boss', roles: ['data','crm','stock','sales','hr'] } }
  if (u.includes('/api/auth/permissions')) return { permissions: ['data','crm','stock','sales','hr','dashboard'], user: { role: 'boss' }, custom_roles: [] }
  if (u.includes('/api/dicts?')) return ACCT_TYPES
  if (u.includes('/api/dicts/accounts')) return { items: ACCT_ROWS, total: 4, type: 'accounts', label: '账户', pk: 'id', name_col: 'name', fields: ACCT_TYPES[0].fields }
  if (u.includes('/api/dicts')) return ACCT_TYPES
  if (u.includes('/api/fields/meta')) return { modules: [{key:'customers',label:'客户'},{key:'products',label:'商品'},{key:'suppliers',label:'供应商'}], items: [
    { id:1, module:'customers', field_label:'冰柜编号', field_name:'freezer_no', field_type:'text', options:[], sort_order:1 },
    { id:2, module:'customers', field_label:'货架层数', field_name:'shelf_level', field_type:'select', options:['两层','三层'], sort_order:2 },
    { id:3, module:'customers', field_label:'片区经理', field_name:'region_mgr', field_type:'text', options:[], sort_order:3 },
  ] }
  if (u.includes('/api/schemes') || u.includes('/api/price-schemes')) return { items: [], total: 0 }
  if (u.includes('/api/credit')) return { items: [], total: 0 }
  if (u.includes('/api/channels')) return { items: [] }
  return { items: [], total: 0, success: true }
}

async function shot(key, query) {
  const p = await ctx.newPage()
  await p.route('**/api/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK(r.request().url())) }))
  await p.goto(`${BASE}/#/archive/${key}${query || ''}`, { waitUntil: 'domcontentloaded' })
  await p.waitForTimeout(1200)
  const path = `/tmp/dsx-${key}.png`
  await p.screenshot({ path, fullPage: false })
  const tblInfo = await p.evaluate(() => {
    const t = document.querySelector('table')
    if (!t) return { table: false }
    const ths = [...t.querySelectorAll('thead th')].map(x => x.textContent.trim())
    const firstRow = [...(t.querySelectorAll('tbody tr')[0]?.querySelectorAll('td') || [])].map(x => x.textContent.trim())
    return { table: true, ths, firstRow, zebra: getComputedStyle(t.querySelector('tbody tr:nth-child(even)') || t).backgroundColor }
  })
  console.log(key, JSON.stringify(tblInfo))
  await p.close()
}

await shot('dicts', '?type=accounts')
await shot('fields')
await shot('opening')
await shot('prices')
await shot('price-schemes')
await shot('credit-schemes')
await b.close()
process.exit(0)
