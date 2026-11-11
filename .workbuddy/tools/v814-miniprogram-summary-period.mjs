#!/usr/bin/env node
/**
 * v814 小程序「预报汇总总表」筛选维度：日期 → 期次
 *
 * 这不是文案测试，而是**跑真实页面代码**的行为级断言：
 *   - 加载 pages/summary/summary.js（CommonJS 打桩 getApp/Page/wx）
 *   - wx.request 打桩并记录**实际请求 URL** ⇒ 能证明切换期次真的换了 period_id
 *   - 覆盖：默认选中、上次选择优先、已关闭期次、名称缺失兜底、两条降级路径、空列表
 *
 * 反向自证：把 summary.js 里的 `period_id=` 改回 `date=`（或删掉 _applyPeriods 的
 * 选中优先级），本脚本必须转红 —— 否则说明断言是空转的。
 *
 * 用法：node .workbuddy/tools/v814-miniprogram-summary-period.mjs
 */
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product'
const MP = path.join(ROOT, 'forecast-order-miniprogram-20260812T023419087Z/miniprogram')
const JS = path.join(MP, 'pages/summary/summary.js')

const require_ = createRequire(path.join(ROOT, 'hergent-cn-v2/package.json'))

const _err = console.error
console.error = (...a) => { const s = String(a[0] || ''); if (!/^\[error\]|^\[track\]/.test(s)) _err(...a) }

let pass = 0
const fails = []
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ✅ ' + msg) }
  else { fails.push(msg); console.log('  ❌ ' + msg) }
  return !!cond
}

// ---------- 打桩：wx / getApp / Page ----------
const storage = {}
const calls = []          // 记录所有 wx.request
const clips = []          // 记录 setClipboardData 的内容（测「一键复制表格」）
let routes = {}           // path 前缀 → { statusCode, data } | 'throw'

global.wx = {
  getStorageSync: (k) => (k in storage ? storage[k] : ''),
  setStorageSync: (k, v) => { storage[k] = v },
  removeStorageSync: (k) => { delete storage[k] },
  showToast: () => {},
  reLaunch: () => {},
  setClipboardData: (o) => { if (o) { clips.push(String(o.data || '')); o.success && o.success() } },
  request: (opt) => {
    const url = String(opt.url || '')
    calls.push(url)
    const p = url.replace(/^https?:\/\/[^/]+/, '')
    let hit = null
    for (const prefix of Object.keys(routes)) {
      if (p.startsWith(prefix)) { hit = routes[prefix]; break }
    }
    if (!hit || hit === 'throw') {
      setTimeout(() => opt.fail && opt.fail({ errMsg: 'request:fail' }), 0)
      return
    }
    setTimeout(() => opt.success && opt.success({ statusCode: hit.statusCode || 200, data: hit.data || {} }), 0)
  }
}
global.getApp = () => ({
  globalData: { token: 'tok', user: { role: 'boss' }, tenantId: '1', apiBase: 'https://hergent.cn' }
})

let pageDef = null
global.Page = (obj) => { pageDef = obj }

// 清掉可能被缓存的模块（每次重建实例）
const need = [path.join(MP, 'pages/summary/summary.js'),
              path.join(MP, 'utils/api.js'),
              path.join(MP, 'utils/periodName.js'),
              path.join(MP, 'utils/roles.js'),
              path.join(MP, 'utils/track.js')]
for (const f of need) delete require_.cache ? null : null

const summary = require_(JS)
if (!pageDef && summary && typeof summary === 'object' && summary.data) pageDef = summary

function newPage() {
  const inst = Object.assign({}, pageDef)
  inst.data = JSON.parse(JSON.stringify(pageDef.data))
  inst.setData = function (p) { Object.assign(this.data, p) }
  return inst
}

// 等打桩的 setTimeout(0) 回调链跑完：request 是异步 resolve 的，setData 之后再断言
const tick = (ms = 60) => new Promise(r => setTimeout(r, ms))

// ---------- 数据夹具 ----------
const P_NEW = { id: 24, name: '11月8日报单 · 11月10日到货', status: 'open', order_start: '2026-11-08', arrival_date: '2026-11-10' }
const P_OLD = { id: 23, name: '11月2日报单 · 11月4日到货', status: 'closed', order_start: '2026-11-02', arrival_date: '2026-11-04' }
const P_NONAME = { id: 22, name: '', status: 'closed', order_start: '2026-10-25', arrival_date: '2026-10-27' }
const P_EMPTY = { id: 21, name: 'null', status: 'closed', order_start: '', arrival_date: '' }

const rowOf = (qty) => ({ product_name: '蒙牛纯甄', spec: '200g*12', unit: '箱', total_qty: qty, ai_suggested_qty: qty + 2, sources: [] })

async function main() {
  console.log('\n=== A. 期次列表 → 选项文案 ===')
  routes = {
    '/api/forecast/periods': { data: { success: true, periods: [P_NEW, P_OLD, P_NONAME, P_EMPTY], current: { id: 24 } } },
    '/api/forecast-submissions/summary': { data: { ok: true, rows: [rowOf(30)] } }
  }
  calls.length = 0
  delete storage['fs_summary_period_id']
  let p = newPage()
  await p.loadPeriods()
  await tick()

  ok(p.data.periodNames.length === 4, `期次全部进 picker（${p.data.periodNames.length}/4）`)
  ok(p.data.periodNames[0] === '11月8日报单 · 11月10日到货', `进行中期次原文显示：${p.data.periodNames[0]}`)
  ok(p.data.periodNames[1].endsWith('（已关闭）'), `已关闭期次带状态后缀：${p.data.periodNames[1]}`)
  ok(p.data.periodNames[2] === '10月25日报单（已关闭）', `名称为空时按 order_start 派生：${p.data.periodNames[2]}`)
  ok(p.data.periodNames[3] === '期次 #21（已关闭）', `无名称也无日期时兜底编号：${p.data.periodNames[3]}`)
  ok(p.data.periodLabel === '11月8日报单 · 11月10日到货', `默认选中 = 后端 current（id 24）：${p.data.periodLabel}`)
  ok(p.data.periodNames.every(n => n && n.trim()), '没有空白选项（点了不知道选了啥）')

  console.log('\n=== B. 数据字段：请求确实按期次而非日期 ===')
  const sumUrl = calls.find(u => u.includes('/summary')) || ''
  ok(/[?&]period_id=24\b/.test(sumUrl), `汇总请求带 period_id=24：${sumUrl.replace('https://hergent.cn', '')}`)
  ok(!/[?&]date=/.test(sumUrl), '汇总请求不再带 date 参数')
  ok(p.data.rows.length === 1 && p.data.rows[0].total_qty === 30, '按期次取到并渲染了 1 行数据')
  ok(p.data.loading === false, '加载态已结束（空态提示不会误闪）')

  console.log('\n=== C. 交互：切换期次 ===')
  calls.length = 0
  p.onPeriodChange({ detail: { value: 1 } })
  await tick()
  const switchUrl = calls.find(u => u.includes('/summary')) || ''
  ok(/[?&]period_id=23\b/.test(switchUrl), `切到第 2 项后请求 period_id=23：${switchUrl.replace('https://hergent.cn', '')}`)
  ok(p.data.periodIdx === 1 && p.data.periodLabel === '11月2日报单 · 11月4日到货（已关闭）', '界面同步显示选中的期次名')
  ok(String(storage['fs_summary_period_id']) === '23', '选择已记忆（下次进来停在这一期）')

  console.log('\n=== D. 复访：上次选择优先于后端 current ===')
  calls.length = 0
  p = newPage()
  await p.loadPeriods()
  await tick()
  ok(p.data.periodIdx === 1, `复访停留在上次选的第 2 期（实际 idx=${p.data.periodIdx}）`)
  ok(/[?&]period_id=23\b/.test(calls.find(u => u.includes('/summary')) || ''), '复访请求也用上次那期')

  console.log('\n=== E. 降级：/api/forecast/periods 不可用 ===')
  routes = {
    '/api/forecast/periods': { statusCode: 403, data: { ok: false, detail: '无权限' } },
    '/api/forecast-submissions/open-periods': { data: { ok: true, periods: [P_NEW] } },
    '/api/forecast-submissions/summary': { data: { ok: true, rows: [rowOf(12)] } }
  }
  delete storage['fs_summary_period_id']
  calls.length = 0
  p = newPage()
  await p.loadPeriods()
  await tick()
  ok(p.data.periodNames.length === 1, '降级到 open-periods 后仍有可选项')
  ok(/[?&]period_id=24\b/.test(calls.find(u => u.includes('/summary')) || ''), '降级后仍按期次查汇总')
  ok(p.data.periodTip === '', '降级成功不打扰用户（不弹提示）')

  console.log('\n=== F. 全失败：仍能看到默认期次的数据 + 明确告知 ===')
  routes = {
    '/api/forecast/periods': 'throw',
    '/api/forecast-submissions/open-periods': 'throw',
    '/api/forecast-submissions/summary': { data: { ok: true, rows: [rowOf(8)] } }
  }
  p = newPage()
  await p.loadPeriods()
  await tick()
  ok(p.data.periodTip.length > 0 && !/系统默认/.test(p.data.periodTip), `有提示条且无技术腔：${p.data.periodTip}`)
  const fbUrl = calls.filter(u => u.includes('/summary')).pop() || ''
  ok(!/[?&]period_id=/.test(fbUrl), `不传 period_id，交给后端默认期次兜底：${fbUrl.replace('https://hergent.cn', '')}`)
  ok(p.data.rows.length === 1, '汇总数据照常显示（期次拉不到不等于汇总拉不到）')
  ok(p.data.periodNames.length === 0, '没有可选项（按钮置灰，不是假装可选）')

  console.log('\n=== G. 空期次表 ===')
  routes = {
    '/api/forecast/periods': { data: { success: true, periods: [], current: null } },
    '/api/forecast-submissions/summary': { data: { ok: true, rows: [] } }
  }
  p = newPage()
  await p.loadPeriods()
  await tick()
  ok(p.data.periodTip.includes('还没建报单期次'), `空表提示：${p.data.periodTip}`)
  ok(p.data.periodNames.length === 0, '无选项')

  console.log('\n=== H. 汇总失败：不残留上一期数字 ===')
  routes = {
    '/api/forecast/periods': { data: { success: true, periods: [P_NEW], current: { id: 24 } } },
    '/api/forecast-submissions/summary': { statusCode: 500, data: { ok: false, detail: 'boom' } }
  }
  p = newPage()
  p.data.rows = [rowOf(99)]     // 假装上一期还留着数据
  await p.loadPeriods()
  await tick()
  ok(p.data.rows.length === 0, '请求失败时清空 rows（避免把上一期数字当真数据复制出去）')

  console.log('\n=== J. 来源明细：报单人前面那格必须译成中文 ===')
  // 生产真实值（tenant_1 只读核对，2026-11-08）：role 分布 = 导入 260 / sales 15 / guide 9 / boss 8 / distributor 3
  // 「导入」不是角色，是电脑端汇总表保存时后端硬编码的哨兵值（user_id 恒为老板）
  const SRC_FIXTURE = [
    { role: 'sales', store: '刘正宝', qty: 72 },
    { role: 'guide', store: '美联保康', qty: 24 },
    { role: '导入', store: '易胜琳', qty: 12 },
    { role: 'boss', store: '东津', qty: 8 },
    { role: 'distributor', store: '美宜佳', qty: 3 },
    { role: '', store: '未署名店', qty: 1 }
  ]
  routes = {
    '/api/forecast/periods': { data: { success: true, periods: [P_NEW], current: { id: 24 } } },
    '/api/forecast-submissions/summary': { data: { ok: true, rows: [
      { product_name: '蒙牛纯甄', spec: '', unit: '袋', total_qty: 120, ai_suggested_qty: null, sources: SRC_FIXTURE }
    ] } }
  }
  calls.length = 0
  delete storage['fs_summary_period_id']
  p = newPage()
  await p.loadPeriods()
  await tick()
  const s6 = p.data.rows[0].sources
  ok(s6.length === 6, `明细 ${s6.length} 条来源全部保留（map 没丢行）`)
  ok(s6[0].roleText === '业务员', `sales → 业务员（实际 ${s6[0].roleText}）`)
  ok(s6[1].roleText === '导购', `guide → 导购（实际 ${s6[1].roleText}）`)
  ok(s6[2].roleText === '电脑录入', `导入 → 电脑录入（实际 ${s6[2].roleText}）`)
  ok(s6[3].roleText === '老板', `boss → 老板（实际 ${s6[3].roleText}）`)
  ok(s6[4].roleText === '分销商', `distributor → 分销商（实际 ${s6[4].roleText}）`)
  ok(s6[5].roleText === '未署名', `role 为空 → 未署名（实际 ${s6[5].roleText}）`)
  ok(s6.every(x => !/^[a-z_]+$/.test(x.roleText)), `没有裸英文角色：${s6.map(x => x.roleText).join(' / ')}`)
  ok(s6[0].role === 'sales' && s6[2].role === '导入', '后端原值 role 保留（复制/排查要用）')
  ok(s6[0].qty === 72 && s6[0].store === '刘正宝', '数量与门店未被 map 改坏')

  // 复制出去的文本同样不能出现裸英文（老板粘到微信里给人看）
  clips.length = 0
  p.copyAll()
  const txt = clips[0] || ''
  ok(txt.includes('业务员\t刘正宝'), '复制文本里是「业务员」而不是 sales')
  ok(txt.includes('电脑录入\t易胜琳'), '复制文本里「导入」显示为「电脑录入」')
  ok(!/\bsales\t|\bguide\t/.test(txt), '复制文本无裸英文角色')
  ok(/来源\t门店\t商品\t数量/.test(txt), `复制表头改成「来源」：${(txt.match(/来源\t门店.*/) || [''])[0]}`)

  console.log('\n=== I. 源码守卫 ===')
  const src = readFileSync(JS, 'utf8')
  ok(/period_id=/.test(src), '源码用 period_id 拼查询')
  ok(!/onDate\s*\(/.test(src), '旧的 onDate 处理器已移除')
  const wxml = readFileSync(path.join(MP, 'pages/summary/summary.wxml'), 'utf8')
  ok(/mode="selector"/.test(wxml), 'wxml 用 selector 选择器')
  ok(/选择期次/.test(wxml), 'wxml 占位文案 = 选择期次')
  ok(!/选择日期/.test(wxml), 'wxml 已无「选择日期」')
  ok(/本期次还没有预报提交/.test(wxml), '空态文案已改「本期次」')
  ok(/\{\{s\.roleText\}\}/.test(wxml), 'wxml 渲染 roleText')
  ok(!/\{\{s\.role\}\}/.test(wxml), 'wxml 不再直接输出裸 s.role')

  console.log('\n' + '='.repeat(56))
  if (fails.length) {
    console.log(`❌ ${fails.length} 项失败 / 共 ${pass + fails.length} 项`)
    fails.forEach(f => console.log('   · ' + f))
    process.exit(1)
  }
  console.log(`✅ 全部 ${pass} 项通过`)
}

main().catch(e => { console.error('ERR', e); process.exit(1) })
