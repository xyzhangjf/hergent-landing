const app = getApp()
const { request } = require('../../utils/api')
const { isApprover } = require('../../utils/roles')
const { sourceLabel } = require('../../utils/sourceLabel')
const { normalizePeriodName } = require('../../utils/periodName')
const { isLongName } = require('../../utils/fullName')

/* v814（2026-11-08）：筛选维度由「日期」改为「期次」。
 *
 * 🔴 这不只是文案：原来的 `picker mode="date"` 在本业务下**取不到数据**。
 *   报单落库时 `order_date` 一律取**期次的 order_start**（见
 *   `routers/forecast_submissions.py` 的期次解析段），而老板在日历上随手点的
 *   那个日期几乎不可能正好等于某期的 `order_start` ⇒ 选了日期反而变成空表。
 *   （后端 v372 已在 `forecast_submission_summary` 里写明同一件事：全参为空时
 *     兜底到 `forecast_period_default()`，注释原话「小程序『预报汇总总表』打开即空，
 *     因为它只传 date、从不传 period_id」。）
 *   改为「期次」后请求带 `period_id`，走后端既有的**双口径**归属
 *   （`period_id` 精确命中；`period_id=0` 的历史行回退日期窗口），与 Web 端逐字同源。
 *
 * 期次列表的来源与降级：
 *   ① `GET /api/forecast/periods` —— 全量期次（含已关闭），归 `forecast` 模块；
 *      生产实测 tenant_1 的 admin/boss/supervisor 都持该模块。
 *   ② 失败则降级 `GET /api/forecast-submissions/open-periods` —— 只含 open 期次，
 *      归 `data` 模块（更宽）。宁可少几期可选项，也不要整页筛选失灵。
 *   ③ 两条都失败 ⇒ 不传 period_id，让后端走默认期次兜底，并明确告知用户。
 *
 * ⚠️ 有意**不**缓存期次列表：老板刚在 Web 端建了期次、转头在小程序就要能选到。
 *   额度代价只是一次轻量 GET（onShow 触发），而列表过期会让「新建的期次找不到」，
 *   那正是本项目反复出现的「看不见就以为没生效」。
 */

// 上次停留的期次（跨页面进出保留）。⚠️ 与 fill 页的 `fs_period_id` **刻意分开**：
//   那是「我要报哪一期」（必须是自己能报的窗口内期次），这里是「我要看哪一期」的
//   汇总筛选（老板经常回看已关闭的历史期次）—— 共用一个键会互相把对方的选择改掉。
const PICK_KEY = 'fs_summary_period_id'

/** 期次在界面上的名字：优先后端 name，缺名时用 order_start 派生，最后兜底编号。 */
function periodLabelOf(p) {
  const nm = normalizePeriodName(p && p.name)
  let base = nm
  if (!base) {
    const od = String((p && p.order_start) || '')
    const m = od.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    // 后端未部署 / 期次被删 / 名称为空 ⇒ 不能让选项变成空白（空白项点了不知道选了啥）
    base = m ? (Number(m[2]) + '月' + Number(m[3]) + '日报单') : ('期次 #' + ((p && p.id) || ''))
  }
  const st = String((p && p.status) || '')
  // 已关闭的期次照常可看（老板回看历史），但要标出来 —— 否则会和进行中的期次混淆
  return base + (st && st !== 'open' ? '（已关闭）' : '')
}

/* 来源明细那一列显示什么 —— v821（2026-11-08）起收敛到 utils/sourceLabel.js。
 *
 * 🔴 历史坑：`role` 是「一列两义」—— 既存真实账号角色（sales/guide/boss/distributor），
 *    又存两个中文哨兵（'导入' / '主管调整'）冒充录入渠道。v814 只做显示层映射，
 *    把 '导入' 说成「电脑录入」，当时不动后端哨兵值是对的（改它要牵连 Web 端
 *    save-matrix、「非导入量」拆分逻辑与历史数据，风险远大于收益）。
 *
 * 🔴 v821 必须切判据：后端 v816~v819 已把渠道拆到独立字段 `source`
 *    （mini / web / web_adjust），汇总接口 sources[] 两者都下发；
 *    **期 3 起电脑代录行的 role 会留空**，再按 role 判渠道必然显示「未署名」。
 *    现在 source 判渠道、role 只负责显示真实身份，译名单源见 utils/sourceLabel.js。
 */

Page({
  data: {
    rows: [],
    noAuth: false,
    loading: true,
    // 期次筛选
    periods: [],        // [{id, name, status, order_start, arrival_date, label}]
    periodNames: [],    // picker mode=selector 的 range
    periodIdx: 0,
    period: {},
    periodLabel: '',    // 当前期次的显示名（按钮 + 副标题共用，只算一次）
    periodTip: '',      // 期次列表异常时的提示条（空串 = 不显示）
    // v821（第 2 稿）：来源随行展开。srcOpen 用下标数组，避免给 rows 塞状态字段
    // 污染「复制汇总」的数据源；allSrcOpen 是「展开全部 / 收起全部」的开关。
    srcOpen: [],
    allSrcOpen: false,
    // 长名全称浮层：只存展示态，绝不写回 rows（那里是「复制汇总」的数据源）
    fullNameOpen: false,
    fullName: ''
  },
  onShow() {
    const token = app.globalData.token || wx.getStorageSync('fs_token')
    if (!token) { wx.reLaunch({ url: '/pages/login/login' }); return }
    // P0-5: 权限前置判断，不再依赖后端错误文案匹配
    const role = (app.globalData.user && app.globalData.user.role) || ((wx.getStorageSync('fs_user') || {}).role) || ''
    if (!isApprover(role)) {
      this.setData({ noAuth: true, rows: [], loading: false, fullNameOpen: false, fullName: '' })
      return
    }
    this.setData({ noAuth: false })
    this.loadPeriods()
  },
  async loadPeriods() {
    this.setData({ loading: true })
    let list = null
    let currentId = 0
    try {
      const d = await request('/api/forecast/periods')
      list = d.periods || []
      currentId = (d.current && d.current.id) || 0
    } catch (e) {
      // 降级：`open-periods` 归 data 模块，权限面比 `/api/forecast` 宽
      try {
        const d2 = await request('/api/forecast-submissions/open-periods')
        list = d2.periods || []
      } catch (e2) {
        list = null
      }
    }
    if (list === null) {
      // 期次拿不到 ≠ 汇总拿不到：summary 接口归 data 模块，通常仍可用。
      // 此时**不传** period_id，由后端 `forecast_period_default()` 兜默认期次。
      this.setData({
        periods: [], periodNames: [], periodIdx: 0, period: {}, periodLabel: '',
        periodTip: '期次列表没加载出来，当前显示最近一期'
      })
      this.loadSummary()
      return
    }
    this._applyPeriods(list, currentId)
  },
  _applyPeriods(list, currentId) {
    const periods = (list || []).map(p => ({
      id: p.id,
      name: normalizePeriodName(p.name),
      status: p.status || '',
      order_start: p.order_start || '',
      arrival_date: p.arrival_date || '',
      label: periodLabelOf(p)
    }))
    if (!periods.length) {
      this.setData({
        periods: [], periodNames: [], periodIdx: 0, period: {}, periodLabel: '',
        periodTip: '还没建报单期次，当前显示最近一期'
      })
      this.loadSummary()
      return
    }
    // 选中优先级：上次看的那期 → 后端给的「默认期次」→ 列表第一条
    // ⚠️ 后端 `forecast_period_list()` 是 id DESC（新期在前），第一条通常是最新期，
    //    但「最新」不等于「该看的那期」（比如刚建好的下一期还是空的）⇒ 不能只看第一条。
    const saved = wx.getStorageSync(PICK_KEY)
    let idx = periods.findIndex(p => String(p.id) === String(saved))
    if (idx < 0) {
      const ci = periods.findIndex(p => String(p.id) === String(currentId || 0))
      idx = ci >= 0 ? ci : 0
    }
    this._selectPeriod(idx, periods)
  },
  _selectPeriod(idx, periods) {
    const list = periods || this.data.periods
    const sel = list[idx] || {}
    if (sel.id !== undefined && sel.id !== null) wx.setStorageSync(PICK_KEY, sel.id)
    this.setData({
      periods: list,
      periodNames: list.map(p => p.label),
      periodIdx: idx,
      period: sel,
      periodLabel: sel.label || '',
      periodTip: ''
    })
    this.loadSummary()
  },
  onPeriodChange(e) {
    const idx = Number(e.detail.value) || 0
    this._selectPeriod(idx)
  },
  async loadSummary() {
    const pid = (this.data.period || {}).id
    try {
      // 有期次就按期次查（后端 period_id 双口径）；没有就留空让后端兜默认期次
      const q = pid ? ('?period_id=' + encodeURIComponent(pid)) : ''
      const d = await request('/api/forecast-submissions/summary' + q)
      // 来源明细挂一个显示名供 wxml 渲染（字段名沿用 roleText，避免牵动模板与复制逻辑）；
      // 判据已由 role 切到 source，role 只保留作身份显示。后端原始字段一律不动。
      const rows = (d.rows || []).map(r => ({
        ...r,
        srcCount: (r.sources || []).length,
        // 纯显示态：只决定这一行的商品名可不可点，不改任何后端字段
        nameLong: isLongName(r.product_name),
        sources: (r.sources || []).map(s => ({ ...s, roleText: sourceLabel(s.source, s.role) }))
      }))
      // 换期次后旧行的展开态必须清掉，否则第 3 行还开着、却是上一期的数据
      this.setData({ rows, loading: false, srcOpen: [], allSrcOpen: false, fullNameOpen: false, fullName: '' })
    } catch (e) {
      // 🔴 失败时**清空**而不是保留上一期的行：切换期次后若残留上一期的数字，
      //    老板会把它当成当前期次的数据复制出去（「复制汇总」就在旁边）。
      //    宁可空表 + 一句原因，也不给错数据。
      this.setData({ rows: [], loading: false, srcOpen: [], allSrcOpen: false, fullNameOpen: false, fullName: '' })
      wx.showToast({ title: e.message || '加载失败', icon: 'none' })
    }
  },
  toggleSrc(e) {
    const i = Number(e.currentTarget.dataset.index)
    if (isNaN(i) || i < 0 || i >= this.data.rows.length) return
    const open = this.data.srcOpen.slice()
    open[i] = !open[i]
    this.setData({ srcOpen: open, allSrcOpen: open.every(Boolean) && open.length >= this.data.rows.length })
  },
  toggleAllSrc() {
    const all = !this.data.allSrcOpen
    const open = all ? this.data.rows.map(() => true) : []
    this.setData({ srcOpen: open, allSrcOpen: all })
  },
  /* 长名点开看全称：只从 rows 读 product_name，不改写任何行、不触发来源展开。
     🔴 wxml 用的是 catchtap，冒泡已在父级 .row-tap 之前被拦住 ⇒
        这里不必、也不能动 srcOpen，否则会变成「看个名字顺带收起来源」。 */
  showFullName(e) {
    const i = Number(e.currentTarget.dataset.index)
    if (isNaN(i) || i < 0 || i >= this.data.rows.length) return
    this.setData({ fullName: String(this.data.rows[i].product_name || ''), fullNameOpen: true })
  },
  closeFullName() {
    this.setData({ fullNameOpen: false, fullName: '' })
  },
  noop() {},   // 阻断浮层内部点击冒泡到遮罩（照 fill.js / login.js 既有范式）
  copyAll() {
    const { rows } = this.data
    if (!rows.length) { wx.showToast({ title: '没有数据可复制', icon: 'none' }); return }
    // 复制出去的文本里必须写清是哪一期 —— 只写「预报汇总总表」会让人分不清手上的表属于哪期
    let text = '预报汇总总表 ' + (this.data.periodLabel || '最近一期') + '\n'
    text += '商品\t单位\t合计\tAI建议\n'
    for (const r of rows) {
      const ai = (r.ai_suggested_qty !== null && r.ai_suggested_qty !== undefined) ? r.ai_suggested_qty : ''
      text += `${r.product_name}${r.spec ? '(' + r.spec + ')' : ''}\t${r.unit}\t${r.total_qty}\t${ai}\n`
    }
    // v838：合计行 —— 老板把汇总发群里，第一句被问的就是「总共多少」，以前得人工加。
    //   🔴🔴 绝对不能把 rows 的 total_qty 直接相加：低温奶同时有箱 / 提 / 袋 / 瓶，
    //      「120 箱 + 30 袋 = 150」是个没有物理意义的假数，比不给合计更糟
    //      （拿它去下单会直接报错量）。必须**按单位分组**求和，单位空的分到 '' 一组。
    //   单位种类 = 1 时说「共 N 项 · 206 箱」；多种单位才列明细「共 N 项 · 206 箱 / 30 袋」。
    const byUnit = new Map()
    for (const r of rows) {
      const u = String(r.unit || '').trim()
      const q = Number(r.total_qty)
      if (!Number.isFinite(q)) continue
      byUnit.set(u, (byUnit.get(u) || 0) + q)
    }
    if (byUnit.size === 1) {
      const [u, q] = [...byUnit][0]
      text += `合计：共 ${rows.length} 项` + (u ? ` · ${+q.toFixed(2)} ${u}` : '') + '\n'
    } else if (byUnit.size > 1) {
      const parts = [...byUnit].map(([u, q]) => `${+q.toFixed(2)} ${u || '件'}`)
      text += `合计：共 ${rows.length} 项 · ${parts.join(' / ')}\n`
    } else {
      text += `合计：共 ${rows.length} 项\n`
    }
    // 来源明细
    text += '\n来源明细\n'
    text += '来源\t门店\t商品\t数量\n'
    for (const r of rows) {
      for (const s of r.sources || []) {
        text += `${s.roleText || sourceLabel(s.source, s.role)}\t${s.store || ''}\t${r.product_name}${r.spec ? '(' + r.spec + ')' : ''}(${r.unit})\t${s.qty}\n`
      }
    }
    wx.setClipboardData({
      data: text,
      success: () => wx.showToast({ title: '已复制汇总', icon: 'success' })
    })
  }
})
