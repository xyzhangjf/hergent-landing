#!/usr/bin/env node
/* v841 行为验证：把真身 fill.js 装进 vm，stub 掉微信 API，逐条跑三条路径。
   结构守卫只能证明"代码写成什么样"，这里证明"跑起来是什么结果"。 */
const fs = require('fs')
const vm = require('vm')
const path = require('path')

const MP = '/Users/zhangjunfeng/Documents/laozhangai-product/forecast-order-miniprogram-20260812T023419087Z/miniprogram'
const FILE = path.join(MP, 'pages/fill/fill.js')

let PAGE = null
const log = { toast: [], modal: [] }
const storage = {}

const sandbox = {
  console: { log: () => {}, warn: () => {}, error: console.error },
  setTimeout, clearTimeout, setInterval, clearInterval,
  Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, parseInt, parseFloat, isNaN,
  wx: {
    getStorageSync: (k) => (k in storage ? storage[k] : null),
    setStorageSync: (k, v) => { storage[k] = v },
    removeStorageSync: (k) => { delete storage[k] },
    showToast: (o) => log.toast.push(String(o && o.title)),
    showModal: (o) => { log.modal.push(o) },
    getNetworkType: () => {},
    onNetworkStatusChange: () => {},
    stopPullDownRefresh: () => {},
    reLaunch: () => {},
    switchTab: () => {},
    setClipboardData: () => {}
  },
  getApp: () => ({ globalData: {} }),
  Page: (o) => { PAGE = o },
  require: (p) => {
    if (p.indexOf('periodName') >= 0) return require(path.join(MP, 'utils/periodName.js'))
    if (p.indexOf('/api') >= 0) return { request: () => Promise.resolve({}) }
    if (p.indexOf('track') >= 0) return { track: () => {}, EVENTS: {} }
    if (p.indexOf('perm') >= 0) return { peekPerms: () => ({ known: false, canReport: true }) }
    return {}
  }
}
vm.createContext(sandbox)
vm.runInContext(fs.readFileSync(FILE, 'utf8'), sandbox, { filename: 'fill.js' })
if (!PAGE) { console.error('❌ 没抓到 Page 配置'); process.exit(1) }

function makePage(products) {
  const p = Object.create(PAGE)
  p.data = JSON.parse(JSON.stringify(PAGE.data))
  p.data.products = products.map(x => Object.assign({ qty: 0 }, x))
  p.data.store = { id: 7, name: '测试店' }
  p.data.period = { id: 42, name: '11/11报单 · 11/13到货' }
  p.cartMap = {}
  p._qtyMap = {}
  p._prodIndex = {}
  p.data.products.forEach((x, i) => { p._prodIndex[String(x.id)] = i })
  p.setData = function (patch) {
    for (const k of Object.keys(patch)) {
      const m = k.match(/^(\w+)\[(\d+)\]\.(\w+)$/)
      if (m) p.data[m[1]][Number(m[2])][m[3]] = patch[k]
      else p.data[k] = patch[k]
    }
  }
  p.submit = function () { p._submitted = true }
  return p
}
function reset() { log.toast.length = 0; log.modal.length = 0 }
const P_GOOD = { id: 1, name: '蒙牛纯牛奶', brand: '蒙牛', brand_key: 'mn', unit: '箱', orderable: true }
const P_BAD = { id: 2, name: '新希望鲜奶', brand: '新希望', brand_key: 'xw', unit: '箱', orderable: false }
const P_BAD2 = { id: 3, name: '新希望酸奶', brand: '新希望', brand_key: 'xw', unit: '袋', orderable: false }

let total = 0, pass = 0
function run(name, fn) {
  total++
  reset()
  try {
    const ok = fn()
    /* 🔴 防假绿：`_doSubmit` 是 async，若测试函数写成 async，`fn()` 返回的是 Promise
       —— 永远 truthy ⇒ 这条断言恒过。宁可在这里喊出来，也不要一个永远绿的假测试。 */
    if (ok && typeof ok.then === 'function') {
      console.log('  ❌ ' + name + ' → 测试函数返回了 Promise（会被当成恒过，必须写成同步断言）')
      return
    }
    if (ok) { pass++; console.log('  ✅ ' + name) }
    else console.log('  ❌ ' + name)
  } catch (e) { console.log('  ❌ ' + name + ' → 抛异常 ' + e.message) }
}

console.log('── 第 1 层：只拦"加"、放行"删" ──')

run('不可报 + 从 0 加到 5 → 弹窗拦住，不写入', () => {
  const p = makePage([P_BAD])
  p.setQty(2, 5)
  return log.modal.length === 1 && Object.keys(p.cartMap).length === 0 && p.data.products[0].qty === 0
})

run('不可报 + 车里 5 件，减到 0 → 放行，车里删掉', () => {
  const p = makePage([P_BAD])
  p.cartMap['2|箱'] = { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 5 }
  p.setQty(2, 0)
  return log.modal.length === 0 && Object.keys(p.cartMap).length === 0 && p.data.products[0].qty === 0
})

run('不可报 + 手输 0（onQtyInput 路径）→ 同样放行', () => {
  const p = makePage([P_BAD])
  p.cartMap['2|箱'] = { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 3 }
  p.onQtyInput({ currentTarget: { dataset: { id: 2 } }, detail: { value: '0' } })
  return log.modal.length === 0 && Object.keys(p.cartMap).length === 0
})

run('不可报 + 点「−」减到 0（onQtyMinus 路径）→ 放行', () => {
  const p = makePage([P_BAD])
  p.cartMap['2|箱'] = { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 1 }
  p.onQtyMinus({ currentTarget: { dataset: { id: 2 } } })
  return log.modal.length === 0 && Object.keys(p.cartMap).length === 0
})

run('可报商品照常加（闸没被改坏）', () => {
  const p = makePage([P_GOOD])
  p.setQty(1, 8)
  return log.modal.length === 0 && p.cartMap['1|箱'] && p.cartMap['1|箱'].qty === 8
})

console.log('── 第 2 层：恢复购物车后按本期报单日清零 ──')

run('车里有 2 项不可报 + 1 项可报 → 清 2 项，可报的留着', () => {
  const p = makePage([P_GOOD, P_BAD, P_BAD2])
  p.cartMap['1|箱'] = { key: '1|箱', id: 1, name: '蒙牛纯牛奶', unit: '箱', qty: 20 }
  p.cartMap['2|箱'] = { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 13 }
  p.cartMap['3|袋'] = { key: '3|袋', id: 3, name: '新希望酸奶', unit: '袋', qty: 6 }
  p._bwPurgeCartOnLoad(42)
  return Object.keys(p.cartMap).length === 1 && p.cartMap['1|箱'].qty === 20
})

run('清零必须点名品牌（不静默）', () => {
  const p = makePage([P_GOOD, P_BAD, P_BAD2])
  p.cartMap['2|箱'] = { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 13 }
  p.cartMap['3|袋'] = { key: '3|袋', id: 3, name: '新希望酸奶', unit: '袋', qty: 6 }
  p._bwPurgeCartOnLoad(42)
  const t = log.toast.join(' | ')
  return t.indexOf('已清零 2 项') >= 0 && t.indexOf('新希望') >= 0
})

run('行内数量同步归零（不只是车里删）', () => {
  const p = makePage([P_BAD])
  p.data.products[0].qty = 13
  p.cartMap['2|箱'] = { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 13 }
  p._bwPurgeCartOnLoad(42)
  return p.data.products[0].qty === 0
})

run('同期次只跑一次（不重复弹提示）', () => {
  const p = makePage([P_BAD])
  p.cartMap['2|箱'] = { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 13 }
  p._bwPurgeCartOnLoad(42)
  const first = log.toast.length
  p.cartMap['2|箱'] = { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 9 }
  p._bwPurgeCartOnLoad(42)
  return first === 1 && log.toast.length === 1
})

run('切期次（pid 变）→ 重新判一次', () => {
  const p = makePage([P_BAD])
  p.cartMap['2|箱'] = { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 13 }
  p._bwPurgeCartOnLoad(42)
  p.cartMap['2|箱'] = { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 9 }
  p._bwPurgeCartOnLoad(43)
  return Object.keys(p.cartMap).length === 0 && log.toast.length === 2
})

run('空车不跑（零成本）', () => {
  const p = makePage([P_BAD])
  p._bwPurgeCartOnLoad(42)
  return log.toast.length === 0 && p._bwPurgePid === undefined
})

run('🔴 反向证明：_prodIndex 为空时一项都清不掉（这就是"挂错位置"的后果）', () => {
  const p = makePage([P_BAD])
  p._prodIndex = {}                       // 模拟商品还没铺开
  p.cartMap['2|箱'] = { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 13 }
  p._bwPurgeCartOnLoad(42)
  return Object.keys(p.cartMap).length === 1 && log.toast.length === 0
})

run('restoreCart 把"已清零"标记作废（切店/断网恢复要重判）', () => {
  const p = makePage([P_BAD])
  p._bwPurgePid = '42'
  storage['fs_cart_7'] = [{ key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 13 }]
  p.restoreCart(true)
  const restored = Object.keys(p.cartMap).length === 1
  const cleared = p._bwPurgePid === ''
  return restored && cleared
})

console.log('── 第 3 层：提交前一键移除 ──')

run('_bwPurgeAtSubmit 只剔指定项，其它保留', () => {
  const p = makePage([P_GOOD, P_BAD])
  p.cartMap['1|箱'] = { key: '1|箱', id: 1, name: '蒙牛纯牛奶', unit: '箱', qty: 20 }
  p.cartMap['2|箱'] = { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 13 }
  p._bwPurgeAtSubmit(['2|箱'])
  return Object.keys(p.cartMap).length === 1 && p.cartMap['1|箱'].qty === 20
})

run('🔴 剔完不自动提交', () => {
  const p = makePage([P_GOOD, P_BAD])
  p.cartMap['2|箱'] = { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 13 }
  p._bwPurgeAtSubmit(['2|箱'])
  return p._submitted !== true && log.toast.join('').indexOf('请确认后再次提交') >= 0
})

run('提交拦截弹窗：有"返回修改"，点取消什么都不动', () => {
  const p = makePage([P_GOOD, P_BAD])
  p.data.cart = [{ key: '1|箱', id: 1, name: '蒙牛纯牛奶', unit: '箱', qty: 20 },
                 { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 13 }]
  p.cartMap['1|箱'] = p.data.cart[0]
  p.cartMap['2|箱'] = p.data.cart[1]
  /* bwBad 分支在第一个 await 之前，同步就跑完了 ⇒ 不用 await，断言才是真的 */
  p._doSubmit().catch(() => {})
  const m = log.modal[0]
  const hasCancel = m && m.cancelText === '返回修改' && m.confirmText === '一键移除'
  if (!hasCancel) return false
  m.success({ cancel: true })
  return Object.keys(p.cartMap).length === 2 && p._submitted !== true
})

run('提交拦截弹窗：点"一键移除"剔掉那项，弹窗不再挡', () => {
  const p = makePage([P_GOOD, P_BAD])
  p.data.cart = [{ key: '1|箱', id: 1, name: '蒙牛纯牛奶', unit: '箱', qty: 20 },
                 { key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 13 }]
  p.cartMap['1|箱'] = p.data.cart[0]
  p.cartMap['2|箱'] = p.data.cart[1]
  p._doSubmit()
  const m = log.modal[0]
  if (!m) return false
  m.success({ confirm: true })
  return Object.keys(p.cartMap).length === 1 && p.cartMap['1|箱'].qty === 20
})

run('提交拦截弹窗文案点名品牌与可报日（不说"有 1 项不合法"）', () => {
  const p = makePage([P_GOOD, P_BAD])
  p.data.cart = [{ key: '2|箱', id: 2, name: '新希望鲜奶', unit: '箱', qty: 13 }]
  p.cartMap['2|箱'] = p.data.cart[0]
  p.data.bwBrands = { xw: { orderable: false, cn: '周一、五可报', tip: '', lock_msg: '新希望 只能在每周一、五报单，请在11月13日（周五）填报' } }
  p._doSubmit()
  const c = (log.modal[0] || {}).content || ''
  return c.indexOf('下面 1 项商品本期不可提报') >= 0 && c.indexOf('新希望 只能在每周一、五报单') >= 0
})

setTimeout(() => {
  console.log('\n结果：' + pass + '/' + total + (pass === total ? ' 全通过' : ' 有失败'))
  process.exit(pass === total ? 0 : 1)
}, 400)
