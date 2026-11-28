/**
 * v842 单测：上一单带入时按「本期品牌白名单」剔除不可报品牌及其明细。
 *
 * 用 node:vm 加载**真实** fill.js（不是复制的判据），mock 微信运行时，
 * 直接调页面方法断言 cartMap / setData 结果。
 * 用法：node tests/v842-brand-purge.test.mjs
 */
import vm from 'node:vm'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

const FILE = process.env.FILL_JS_OVERRIDE
  || path.resolve(new URL('../pages/fill/fill.js', import.meta.url).pathname)
const src = fs.readFileSync(FILE, 'utf8')

let pageConfig = null
const toastCalls = []
const modalCalls = []
const storage = {}

const wxMock = {
  getStorageSync: (k) => storage[k],
  setStorageSync: (k, v) => { storage[k] = v },
  removeStorageSync: (k) => { delete storage[k] },
  showToast: (o) => toastCalls.push(o),
  showModal: (o) => modalCalls.push(o),
  showLoading: () => {},
  hideLoading: () => {},
  showActionSheet: () => {},
  getSystemInfoSync: () => ({ statusBarHeight: 20, windowWidth: 375, windowHeight: 667 }),
  createSelectorQuery: () => ({ select: () => ({ boundingClientRect: () => ({ exec: () => {} }) }) }),
  nextTick: (fn) => fn(),
  getNetworkType: () => Promise.resolve({ networkType: 'wifi' }),
  onNetworkStatusChange: () => {},
}
const ctx = {
  getApp: () => ({ globalData: {} }),
  Page: (c) => { pageConfig = c },
  __request: () => Promise.resolve({}),
  require: (p) => {
    if (p.includes('utils/api')) return { request: (...args) => ctx.__request(...args) }
    if (p.includes('utils/track')) return { track: () => {}, EVENTS: { SUBMIT: 'submit' } }
    if (p.includes('utils/perm')) return { peekPerms: () => ({}) }
    if (p.includes('utils/periodName')) return { shortPeriodName: (x) => x }
    return {}
  },
  wx: wxMock,
  console,
  setTimeout, clearTimeout,
}
vm.createContext(ctx)
vm.runInContext(src, ctx, { filename: 'fill.js' })
assert(pageConfig, 'fill.js 必须调用 Page({...})')

function makePage(extra = {}) {
  const p = Object.assign({}, pageConfig)
  p.data = JSON.parse(JSON.stringify(pageConfig.data))
  p.setData = function (patch) {
    for (const k of Object.keys(patch)) {
      if (k.includes('[')) continue // 数组下标路径本测试不模拟
      this.data[k] = patch[k]
    }
  }
  p.cartMap = {}
  p._prodIndex = {}
  p._qtyMap = {}
  p._bwPid = ''
  p._bwPurgePid = ''
  Object.assign(p, extra)
  return p
}
const cartArr = (p) => Object.keys(p.cartMap).map(k => p.cartMap[k])
const byId = (p, id) => cartArr(p).find(c => String(c.id) === String(id))

let pass = 0
const ok = (cond, msg) => {
  assert.ok(cond, msg)
  pass++
  console.log('  ✅ ' + msg)
}

console.log('\n══ A. 上一单带入：本期不可报品牌被剔除，可报品牌与其它字段保留 ══')
{
  const p = makePage()
  // 上一单快照：三个品牌，两个本期不可报（其中一个商品**不在已加载页**）
  p.data.lastOrder = {
    count: 3, qty: 6,
    items: [
      { id: 101, name: '蒙牛纯奶', spec: '250ml×12', unit: '件', qty: 2, brand_key: '蒙牛' },
      { id: 102, name: '新希望酸奶', spec: '100g×8', unit: '件', qty: 3, brand_key: '新希望' },
      { id: 103, name: '光明鲜奶', spec: '200ml×6', unit: '箱', qty: 1, brand_key: '光明' },
    ],
  }
  // 品牌窗口：新希望 / 光明 本期不可报。判据来自服务端，前端只消费。
  p.data.bwBrands = {
    '新希望': { orderable: false, cn: '周一、五', lock_msg: '新希望只能在每周一、五报单' },
    '光明': { orderable: false, cn: '周二', lock_msg: '光明只能在每周二报单' },
  }
  // 关键：products 只铺开了 101；102/103 在"未加载页"，旧判据会 fail-open 放行
  p.data.products = [{ id: 101, brand: '蒙牛', brand_key: '蒙牛', orderable: true }]
  p._prodIndex = { '101': 0 }
  p.applyLastOrder()

  ok(cartArr(p).length === 1, '带入后只剩 1 项（本期可报品牌）')
  ok(!!byId(p, 101), '蒙牛（本期可报）保留')
  ok(!byId(p, 102) && !byId(p, 103), '新希望 / 光明（本期不可报）全部剔除，含未加载页那一项')
  const kept = byId(p, 101)
  ok(kept.qty === 2 && kept.spec === '250ml×12' && kept.unit === '件',
    '保留项的 qty / spec / unit 等其它字段原样保留')
  ok(kept.brand_key === '蒙牛', '保留项携带 brand_key（供后续清理/提交复用）')
  ok(/新希望/.test(toastCalls.at(-1)?.title || '') && /光明/.test(toastCalls.at(-1)?.title || ''),
    'toast 点名被剔除的品牌（不静默少数据）')
}

console.log('\n══ B. 行级判据兜底：旧购物车项无 brand_key，已铺开行 orderable=false 仍剔 ══')
{
  const p = makePage()
  p.cartMap = {
    '201|件': { key: '201|件', id: 201, name: '旧项', spec: '', unit: '件', qty: 4 },
    '202|件': { key: '202|件', id: 202, name: '正常项', spec: '', unit: '件', qty: 1 },
  }
  p.data.products = [
    { id: 201, brand: '新希望', orderable: false },
    { id: 202, brand: '蒙牛', orderable: true },
  ]
  p._prodIndex = { '201': 0, '202': 1 }
  p.data.bwBrands = {} // 品牌窗口还没回来
  const out = p._bwPurgeCart()
  ok(out.n === 1 && out.brands[0] === '新希望', '旧项按行级 orderable 剔除，正常项保留')
  ok(!!p.cartMap['202|件'] && !p.cartMap['201|件'], 'cartMap 实际状态正确')
}

console.log('\n══ C. fail-open：品牌没配规则 / 窗口未回来 ⇒ 一律放行 ══')
{
  const p = makePage()
  p.cartMap = {
    '301|件': { key: '301|件', id: 301, name: '未配规则', unit: '件', qty: 1, brand_key: '简爱' },
    '302|件': { key: '302|件', id: 302, name: '窗口未回', unit: '件', qty: 2, brand_key: '蒙牛' },
  }
  p.data.products = [] // 完全未铺开
  p._prodIndex = {}
  p.data.bwBrands = { '简爱': { orderable: true } } // 只有可报的品牌在表里
  const out = p._bwPurgeCart()
  ok(out.n === 0 && cartArr(p).length === 2, '取不到明确 false 的两项都放行（不误删可报品牌）')
}

console.log('\n══ D. 品牌窗口到位后补跑清理（两个接口竞态：品牌晚于商品回来）══')
{
  const p = makePage()
  p.data.period = { id: 43, name: '第43期' }
  p.data.store = { id: 7, kind: 'store', name: '测试店' }
  // 上一单已恢复进车，但商品清单还没铺开 ⇒ 行级判据此刻无能为力
  p.cartMap = {
    '401|件': { key: '401|件', id: 401, name: '蒙牛', unit: '件', qty: 1, brand_key: '蒙牛' },
    '402|件': { key: '402|件', id: 402, name: '新希望', unit: '件', qty: 5, brand_key: '新希望' },
  }
  p.data.products = []
  p._prodIndex = {}
  p._bwPurgePid = '43' // 商品铺开那次已经"清过"（其实什么都没清到）

  let requested = ''
  ctx.__request = (url) => {
    requested = url
    return Promise.resolve({
      brands: {
        '蒙牛': { orderable: true },
        '新希望': { orderable: false, weekdays_label: '周一、五', lock_msg: '新希望只能在每周一、五报单' },
      },
      banner: '本期可报品牌：蒙牛',
    })
  }
  await p.loadBrandWindows('43') // 真正调用被改函数（含"判据到位后补跑清理"）
  ok(/brand-window\?period_id=43/.test(requested), '确实拉了本期品牌窗口接口')

  ok(cartArr(p).length === 1 && !!byId(p, 401), '品牌判据到位后补剔成功，可报品牌保留')
  const t = toastCalls.at(-1)?.title || ''
  ok(/新希望/.test(t), '补剔也点名品牌（用户看得见少了几项）')
}

console.log('\n══ E. 购物车项写入时携带 brand_key（新填/带入/快照全链路）══')
{
  const p = makePage()
  const pRow = { id: 501, name: '蒙牛', brand: '蒙牛', brand_key: '蒙牛', unit: '件', spec: 'x', qty: 0 }
  p.data.products = [pRow]
  p._prodIndex = { '501': 0 }
  p.setQty(501, 3)
  ok(byId(p, 501)?.brand_key === '蒙牛', 'setQty 写入的购物车项带 brand_key')

  // 旧 storage 项补键：syncCart 时从已铺开行补
  const p2 = makePage()
  p2.cartMap = { '501|件': { key: '501|件', id: 501, name: '蒙牛', unit: '件', qty: 2 } }
  p2.data.products = [pRow]
  p2._prodIndex = { '501': 0 }
  p2.syncCart()
  ok(byId(p2, 501)?.brand_key === '蒙牛', '旧 storage 项在 syncCart 时补齐 brand_key')
}

console.log('\n══ F. 提交前闸门：未加载页的不可报品牌也拦下，提交数据不留它 ══')
{
  const p = makePage()
  p.data.store = { id: 1, name: '测试店', kind: 'store' }
  p.data.period = { id: 44, name: '本期' }
  const c1 = { key: '1|件', id: 1, name: '蒙牛', unit: '件', qty: 2, brand_key: '蒙牛' }
  const c2 = { key: '2|件', id: 2, name: '新希望', unit: '件', qty: 3, brand_key: '新希望' }
  p.cartMap = { '1|件': c1, '2|件': c2 }
  p.data.cart = [c1, c2]
  p.data.products = [{ id: 1, brand: '蒙牛', orderable: true }] // 新希望在"未加载页"
  p._prodIndex = { '1': 0 }
  p.data.bwBrands = { '新希望': { orderable: false, lock_msg: '新希望只能在每周一、五报单' } }

  const before = modalCalls.length
  let posted = false
  ctx.__request = (url, method) => { if (method === 'POST') posted = true; return Promise.resolve({}) }
  await p._doSubmit()
  ok(modalCalls.length === before + 1, '提交前弹出拦截弹窗')
  ok(/新希望/.test(modalCalls.at(-1)?.content || ''), '弹窗点名不可报品牌与可报时间')
  ok(!posted, '拦截时不发提交请求（脏数据进不了库）')

  modalCalls.at(-1).success({ confirm: true }) // 用户点「一键移除」
  ok(cartArr(p).length === 1 && !!byId(p, 1) && !byId(p, 2),
    '一键移除只剔不可报品牌，可报品牌与其它字段保留')
}

console.log(`\n全部通过：${pass} 项断言\n`)
