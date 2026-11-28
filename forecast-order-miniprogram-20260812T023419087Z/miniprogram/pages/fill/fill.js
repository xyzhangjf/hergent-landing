const app = getApp()
const { request } = require('../../utils/api')
const { track, EVENTS } = require('../../utils/track')
const { peekPerms } = require('../../utils/perm')
const { shortPeriodName } = require('../../utils/periodName')

Page({
  data: {
    stores: [], storeIdx: 0, store: {}, storeEmpty: false,   // storeEmpty: P0-1 空门店说明条
    periods: [], periodIdx: 0, period: {},  // A 方案：报单期次（对齐到货窗口）
    kw: '',
    // 全量铺开（2026-09-06）：进入即列出全部可预报商品，分页滚动加载，避免首屏卡顿
    products: [], total: 0, pageSize: 30, hasMore: true, loadingMore: false,
    cart: [], cartCount: 0, cartQty: 0, cartOpen: false,
    // P1-3: qtyMap 由 data 移入实例属性 _qtyMap（模板 0 引用），避免每次点击全量 setData
    submitting: false, autoFocus: false,
    showTop: false,          // P2-7: 滚动超一屏显示「回到顶部」
    initialLoading: false,   // P2-2: 商品首屏加载中（避免误显「没有找到商品」）
    loadError: '',           // P2-5: 商品首屏加载失败文案（非空时显示错误视图+重试）
    // v215（2026-09-20）：商品列表口径回执 + 空态区分
    listScope: '',           // 'period' = 本期报单清单；'catalog' = 档案兜底（旧口径）
    periodEmpty: false,      // 本期确实没有（或还没配）报单商品清单 —— 与「搜索无匹配」是两回事
    /* v266（2026-09-27）：筛选面（品牌 + 我的常报）—— 全部是**过滤**语义，
       只改「显示哪些行」，不改数量、不改顺序、不写任何业务数据。
       · brandFacets 只含**本期清单内**的品牌（后端按整期聚合）⇒ 点开必有结果；
         label 可能是哨兵 '__blank__'（= 未分类），**不能**是空串 —— 空串在 query 里
         与"不过滤"同形，直接下发会让这个 chip 一点就变成"显示全部"（静默失效）。
       · freqReady=false 时「我的常报」chip **整条不渲染**：不给一个点了 0 项的按钮。 */
    brandFacets: [],
    brandSel: '',            // 选中品牌 label（'' = 全部）
    freqReady: false,        // 常报统计是否已够数据（不足 ⇒ 不显示该筛选）
    freqOn: false,           // 「我的常报」开关
    filterEmpty: false,      // 筛选后为空 —— 与「本期没配清单」是两个完全不同的空态
    filterHint: '',          // 空态里点名「是哪个条件挡住了」（只说"没有商品"会把用户支使去找管理员）
    /* v761（2026-11-04）：扫码结果条 —— null = 不显示。
       形状 { kind, tip, sub, act, actKind }；kind 全集见 `_scanTip()`：
       ok / box / dup / fuzzy / notfound / error / bad / **locked（v765：品牌不在报单日）**。
       🔴 文案全部在 `_scanTip()` 里拼，**不在 wxml 里做分支**：这么多种组合摊在模板上必漏一种
          （v759 的教训 —— 文案与状态机必须同处一地，才可能一眼看出有没有漏）。 */
    scanRes: null,
    offline: false,          // P2-3/5: 断网提示（顶部横幅 + 恢复自动补传）
    pendingSubmit: false,      // M11: 存在未提交草稿（离线/失败），待联网补传
    // 2026-09-06 跨期次沿用：提交后不清空，记住「上次报了什么」，下期可一键带入
    lastOrder: null,           // { periodId, periodName, at, count, qty, items[] } 同门店上次报单快照
    submittedInfo: null,       // { sid, count, qty, at } 当前门店 + 当前期次已提交（本机回执，仅兜底）
    /* v759（2026-11-04 · 方案 B）：**服务端**「本期已有单」—— { sid, status, count, qty, at,
       writable, pid, items, tip, actLabel }。
       为什么必须有它（而不是把上面那条 `submittedInfo` 修好就行）：
       · `submittedInfo` 是**纯本机 Storage**（`fs_sub_<店>_<期次>`）⇒ 换手机 / 清缓存 /
         换人登录 / 杀进程后重进，页面就退回「本期没报过」，而单其实好好躺在库里。
         v758 给撤回补的 `_fsRecall` 信号只治「同一台手机同一次运行」，边界没消失。
       · 更要紧的是它**只会有"已报"一种状态** —— 撤回后本机要么没键（看不见）、要么残留
         （说错话）。"本期这单现在是什么状态"只有服务端答得准。
       两条横幅**互斥渲染**（服务端优先）：一屏出现两条「本期已报」是最容易让人不信数字的
       那种 UI 缺陷（v735 同族：同一语义两处显示，各自都对、合起来是错的）。 */
    serverSub: null,
    /* v765 / v772（2026-11-05）：**品牌报单日窗口**。
       数据来自 `GET /api/forecast/brand-window?period_id=`，逐品牌给
       `{ orderable, weekdays_label, tip, lock_msg, next_date }`；前端只做三件事：
       行内短标签 / 行禁用 / 顶部横幅。**一个星期的推算都不在这里做**
       （2 天/期 与 7 天/周 互质 ⇒ 星期以 7 期为周期循环，这条算法只许有一份实现）。
       · `bwBrands` = 品牌 label -> { orderable, cn, tip, lock_msg }（空对象 = 全放行）
       · `bwBanner` = 完整的一句「本期可报品牌：…」（空串 ⇒ 整条不渲染）
       🔴 v772 口径：品牌范围 = **本期预报清单**。没配报单日的品牌后端自动算可报，
          主句一次列全；不再有「其它品牌均可报」，也撤掉了可展开明细
          （主句已是完整清单，再展开就是重复一遍同样的话）。
       🔴 只说"本期能报什么"，**不说"哪些不能报"**。
       取不到 / 接口失败 / 老板没开开关 ⇒ 两项都空 ⇒ 行为与 v764 一字不差。 */
    bwBrands: {},
    bwBanner: '',
    /* v227（2026-09-21）：样单来源回执 —— { name, count, qty, outTip, outOfScope }。
       它回答的是"车里这些数从哪来、跟本期清单合不合"—— 而这个答案直接决定用户下一步
       是"直接提交"还是"先改几个"（需求原话：「如果无需修改，则可直接提交」）。
       ⚠️ 切期次 / 切门店 / 清空时必须清除：`outTip` 里的越界结论是**按期次清单**算的，
          换一期它就过期了，留着就是让页面说错话。 */
    sampleInfo: null,
    /* v224（2026-09-21）：**页内结果卡**（方案 A）—— 提交成功后的持久回执。
       为什么必须有：提交按钮 `position:fixed` 在**屏幕底部**，而唯一那条持久回执
       （`submittedInfo`）渲染在**页面顶部**；成功提示又只靠 `wx.showModal`（会自动消失）
       ⇒ 用户视线停在刚点过的按钮上，看到的仍是「提交预报」这个**还能点**的按钮，
       「不知道提交成功没有」成为必然结果 —— 这不是"缺反馈"，是**反馈放错了位置**。
       方案 A：把结果卡渲染在**刚点过的那个位置**（底部固定区），卡片在、按钮不在
       ⇒ 视野与状态一致，且它不会自己消失（对比：弹窗会）。
       ⚠️ 「继续修改」是唯一出口 —— 它同时也是防重复提交的一环（见 submit()）。 */
    submitResult: null,        // 提交成功回执卡数据；非空即显示，显示期间底部提交栏让位
    submitError: null,         // 提交失败错误条 { msg, retryable, kind, hint }
    /* v393（2026-10-07）：**提交前明细核对层**。
       用户原话：「提交报单的时候，弹窗里边能不能显示本次提交的这个订单的明细，
                 让用户可以检查自己。如果不合适，可以直接点取消，然后返回去再修改。」
       为什么必须**自绘**而不能用 `wx.showModal`：它的 content 是**纯文本**，而一次报单
       常几十项（本项目单期清单实测 154 行）⇒ 塞进弹窗只能显示前几行，
       **看不全就等于没检查**，反而给出"我核对过了"的错觉。
       为什么**改单路径也要它**：原实现里 `dup` 存在时直接 `confirmed = true`，
       **跳过一切确认界面** ⇒ 恰恰是"改了数量重报"这个最需要核对明细的场景，
       用户反而一个商品都看不到（详见 `_doSubmit()` 里的说明）。
       ⚠️ 标题沿用「确认提交预报？」—— D21/D22/D24 三条验收的锚点就是这串文案，
          本次只换载体（原生弹窗 → 页内层），文案一字不改，既有验收串全部继续成立。 */
    confirmOpen: false,        // 明细核对层是否展开
    /* v420/v421：点明细层「未填 / 未达标」项 → 关层回到主列表、**真的定位到那一行**。
       🔴 两个状态**必须分开**（v421 拆的，v420 合用一个是错的）：
          · `flashId` = 高亮（青边 + 闪烁），由 CSS 动画播完自然停，4 秒后撤类；
          · `focusId` = 数量输入框聚焦（`focus="{{item.id === focusId}}"`）。
       合用一个 id 的后果：清理定时器到点时会**连带把 input 的聚焦撤掉**，用户正打字
       就被收键盘。拆开后，高亮的撤除与聚焦的撤除各自独立、互不牵连。
       ⚠️ `focusId` 清理前会检查该行是否已填数（用户开始填了就不打扰他，见 `_scrollTo`）。 */
    focusId: '',
    flashId: '',
    confirmRows: [],           // 明细行 [{ key, name, spec, qty, unit, low }]；low ∈ ''|'未达标'|'未填'
    confirmDup: null,          // 改单场景 { sid, count, qty }；非空 ⇒ 层内提示"将更新这一单"
    confirmLow: 0,             // 本单内低于均单目标的项数（>0 ⇒ 层内顶部汇总一行）
    /* v304（2026-09-28）：本期报单进度提醒条 —— 「还有几个单元没报 / 我负责的还没报」。
       为什么要有它：企微/站内信是**推出去**，而销售每天必开小程序 —— 这是**零授权、必达**的
       那一条（微信订阅消息对「工具→效率」这类目拿不到长期订阅，只能一次性授权，
       不适合做系统主动催单的主渠道）。
       🔴 数据与后端催单**同源**（后端直接复用调度器那一份口径）⇒ 页面说的"还差几个"
          与催单催的"还差谁"永远是同一件事，不会出现"页面说报完了、催单还在催"。
       ⚠️ 提醒条是**辅助信息**：接口失败一律静默降级，绝不挡住报单这个主流程。 */
    pending: null,             // 接口原始响应（备查）
    pendingOn: false,          // 是否渲染提醒条（有开放期次 且 还有未报单元）
    pendingTitle: '',          // 主句
    pendingSub: '',            // 副句
    /* v318：未读通知数（加单/减单明细 + 系统通知）。
       0 = 不渲染通知条（**不显示 0**，避免在页头挂一条"你有 0 条通知"的纯噪音）。 */
    msgUnread: 0,
    /* v820：本期要点卡的展开态。默认 false = 只露阻塞类 + 2 条非阻塞提示。
       🔴 折叠区里的横幅条件一个没删，展开后全部原样渲染；「其余 N 条」由 wxml
          直接按条件实时相加，不在这里维护计数（少一处 setData 就少一处说谎）。 */
    noticeOpen: false,
  },
  cartMap: {},
  _qtyMap: {},        // P1-3: 实例属性版 qtyMap（id -> 已填数量），供分页回填/行同步读取
  _prodIndex: {},     // P1-2: id -> products 下标索引，O(1) 定位免全表遍历
  _loadedPeriodId: '',   // v215: 当前商品列表是按哪个期次铺开的（'' = 未铺开，需重拉）
  /* v266（2026-09-27）：筛选面（品牌 + 我的常报）已拉取的判据，形如 `期次|门店`。
     🔴 **两个维度都要进 key**：品牌面按期次（换期次 ⇒ 换清单 ⇒ 换品牌集合），
        常报面按**门店**（换门店 ⇒ 同一期次的常报内容不同）。只带期次会让切门店后
        拿着上一家的常报过滤本期商品 —— 页面零报错、结果全错。
     🔴 放实例属性不放 data：它只用于"要不要发请求"这个内部判据，页面不渲染它，
        进 data 会引发无意义 setData（与 `_qtyMap` / `_loadedPeriodId` 同理）。 */
  _facetsKey: '',
  _seq: 0,           // F3: 搜索请求序号，用于丢弃过期响应
  _searchTimer: null,
  _persistTimer: null, // P1-1: 购物车写盘防抖计时器
  _scrollTop: 0,      // P1-4: 页面滚动位置（切 tab 回来恢复）
  _lastShowTop: false, // P2-7: 回顶按钮显隐节流（避免每帧 setData）
  /* v224（2026-09-21）：提交实例锁 —— **必须同步上锁**。
     原实现只靠 `disabled="{{submitting}}"`，而 `submitting:true` 是在
     「确认弹窗点确认之后」才 setData 的 ⇒ 连点两下会**弹两次确认框**、进而发两次请求
     （第二次覆盖第一次，结果虽然不重复落单，但用户会看到两次"提交成功"）。
     实例锁在函数第一行就置位，绕开 setData 的异步窗口。 */
  _submitLock: false,
  /* v393（2026-10-07）：明细核对层的 Promise 兑现句柄 —— 见 `_askConfirm()`。
     `_askConfirm()` 返回一个挂在这里的 Promise，由 `confirmSubmit()`（true）或
     `cancelConfirm()`（false）兑现。放实例属性而非 data：它是"谁在等这个框"的内部
     状态，页面不渲染它（进 data 只会白跑一次 setData）。
     ⚠️ 两个出口都必须**先清空再兑现** —— 否则第二次提交会去 resolve 一个已经结束的
        Promise（不报错、静默失效，提交会像"点了没反应"）。 */
  _confirmResolve: null,
  /* v370（2026-10-03）：商品行「库存 · 日均」整段文案 —— 老板选项 A + B + C。
     · **A 带单位**：原来写死「库存 745 · 日均 6852.97」两个数都不带单位，
       而同屏的「均单目标 248 包」是带单位的 ⇒ 同页标注不一致，必被误读。
     · **v371 单位与报单对齐**（老板追加：「库存/日均的单位要和报单对齐，有中单位就
       显示中单位，没有中单位才显示小单位」）⇒ 单位与数值**都取后端折算好的
       `disp_unit` / `*_disp`**，本页**不自己乘换算比**（后端 `per_case` 是唯一权威）。
     · **A 库存显示「你所在仓」**：后端只在**这个人真有本人仓**时下发 `my_stock`；
       没有本人仓（外部客户 / boss）时**缺这个键** ⇒ 这里回退「全公司」并**如实写出来**，
       绝不把全公司数字说成「你的仓」。
     · **C 库存为 0 整段不显示库存**：老板原话「库存为 0 时不显示」。
       ⚠️ 与「没有本人仓」严格分开：前者是真有 0 库存，后者是不适用。
     · **日均 0 照常显示**（那是事实陈述：近 30 天确实没卖）；但库存与日均**都没有**
       时显示「暂无库存与销量数据」，**不拿 0 冒充数据**（R8）。
     · 日均四舍五入到整数：它是**参考值**（不像均单要照着填单），显示 6852.97 只会
       让销售以为是精确到小数点的实测值。
     · 数字与单位之间**留一个空格**（与同屏「均单目标 248 包」同一排版口径）。 */
  _metaText(it, hasMyWh) {
    if (!it) return ''
    // 🔴 v371：单位与数值都取后端**折算好的那一对**（`disp_unit` + `stock_disp` /
    //    `stock_all_disp` / `avg_disp`）。前端**不做任何单位换算** —— 老板口径是
    //    「有中单位就显示中单位」，换算规则由后端 `per_case`（唯一权威）算；
    //    这里自己乘一遍就是第二份实现，必然漂移。
    //    ⚠️ 老版本后端不下发这些键 ⇒ 下面的三元逐级回落到 v370 字段，**向前兼容**。
    const u = (it.disp_unit || it.unit_raw || it.unit || '').trim()
    const parts = []
    // 库存：优先本人仓；没有本人仓 ⇒ 回退全公司合计并**如实写出来**
    // 🔴 **判「有没有本人仓」用 `my_stock`（v370 的键，语义 = 本人仓存在性）**，
    //    **不用 `stock_disp`** —— v371 加折算键时若顺手把判据也换掉，v370 的字段就被
    //    遗忘：后端一旦回滚到 v370，前端会把**所有人的库存**都写成「全公司库存」
    //    （零报错、界面看着正常）。两个字段各司其职：存在性看 `my_stock`，值看 `stock_disp`。
    let stock = 0
    let scope = '全公司库存'
    if (hasMyWh && it.my_stock !== undefined && it.my_stock !== null) {
      // v371 有 `stock_disp`（已折算到中单位）；v370 后端没有 ⇒ 回落 `my_stock` 原值
      stock = Number(it.stock_disp !== undefined && it.stock_disp !== null
        ? it.stock_disp : it.my_stock) || 0
      scope = '本人仓'
    } else {
      stock = Number(it.stock_all_disp !== undefined && it.stock_all_disp !== null
        ? it.stock_all_disp : it.current_stock) || 0
    }
    if (stock > 0) parts.push(scope + ' ' + this._numText(stock) + ' ' + (u || '件'))
    const avg = Number(it.avg_disp !== undefined && it.avg_disp !== null
      ? it.avg_disp : it.avg_daily_sales) || 0
    if (avg > 0) parts.push('日均 ' + Math.round(avg) + ' ' + (u || '件'))
    return parts.length ? parts.join(' · ') : '暂无库存与销量数据'
  },

  /* v760：名称截断判定 —— **不按字数、按「字宽」估**。
     🔴 为什么不直接数 length：名称是全角/半角混排（`230g*24瓶`、`PET瓶185ml`），
        一个 ASCII 字符只占半个字宽；按字数算会把"明明放得下"的判成截断、
        把"真的超了"漏掉 —— 两种错都直接表现成箭头该有不有 / 不该有却有。
     🔴 为什么不量 DOM（`scrollHeight`）：小程序的 SelectorQuery 拿不到文本节点的
        `scrollHeight`（只有 scroll-view 给），187 行逐行量既贵也量不准。
     ⇒ 用字宽模型估：ASCII 记 0.56 字宽，其余记 1 字宽。实测本期 187 个商品，
        0.50 / 0.56 / 0.60 三种假设得出**同一个** 89% 结论（名字里的 ASCII 段都短，
        不吃边界），说明这个模型在真实数据上是稳的。
     ⚠️ 阈值 10.2 = `.prod-info` 可用宽 308rpx（334 减箭头 26）÷ 30rpx 字号，
        **特意取略低值**：多挂一个箭头只是点了没变化，少挂一个就是"这行看不清也没法展开"。 */
  _nameUnits(s) {
    let u = 0
    const str = String(s || '')
    for (let i = 0; i < str.length; i++) u += str.charCodeAt(i) < 128 ? 0.56 : 1
    return u
  },
  _nameMore(s) { return this._nameUnits(s) > 10.2 },

  /* v760：搜索命中的关键词分段（供 wxml 逐段渲染高亮）。
     🔴 为什么必须高亮：命中词常落在**第 20 字**，而一行只显示 11 字 ⇒ 截断后
        用户看到的是"这行跟我搜的词毫无关系"，会以为搜索坏了。
        所以搜索态一律展开 + 命中词标黄，一眼看出为什么匹配。 */
  _nameSegs(name, kw) {
    const s = String(name || '')
    const k = String(kw || '').trim()
    if (!k) return [{ i: 0, t: s, hit: false }]
    const low = s.toLowerCase()
    const kl = k.toLowerCase()
    const out = []
    let i = 0
    while (i < s.length) {
      const j = low.indexOf(kl, i)
      if (j < 0) break
      if (j > i) out.push({ i: out.length, t: s.slice(i, j), hit: false })
      out.push({ i: out.length, t: s.slice(j, j + k.length), hit: true })
      i = j + k.length
    }
    if (i < s.length) out.push({ i: out.length, t: s.slice(i), hit: false })
    return out.length ? out : [{ i: 0, t: s, hit: false }]
  },

  /* v760：展开状态的存放处。
     🔴 **不能存在商品对象上**：`loadProducts` 每次重铺都用 `Object.assign` 重建行对象，
        存在 item 上的展开标记会被整批冲掉（表现：展开了一个、上下滚动回来又收起来）。
        所以状态放实例属性（按 id 存），渲染时再回填到行上。 */
  _nmOpenSet() {
    if (!this._nmOpen) this._nmOpen = new Set()
    return this._nmOpen
  },
  toggleName(e) {
    const id = String((e.currentTarget.dataset || {}).id || '')
    if (!id) return
    const idx = (this._prodIndex || {})[id]
    if (idx === undefined) return
    const p = this.data.products[idx]
    if (!p || !p.nameMore) return      // 放得下就没有可展开的，不做无意义重渲染
    const set = this._nmOpenSet()
    const open = !set.has(id)
    if (open) set.add(id); else set.delete(id)
    const patch = {}
    patch['products[' + idx + '].nmOpen'] = open
    this.setData(patch)
    if (open) { try { wx.vibrateShort({ type: 'light' }) } catch (err) {} }
  },
  /* v760：长按复制条码 —— 条码的价值有一半在"能被抄走"：
     手机里对着实物抄后 4 位去搜索框一搜就定位（搜索已支持条码片段匹配）。 */
  copyBarcode(e) {
    const code = String((e.currentTarget.dataset || {}).code || '')
    if (!code) return
    wx.setClipboardData({
      data: code,
      success: () => wx.showToast({ title: '条码已复制', icon: 'none' })
    })
  },

  /* v370：销量数据新鲜度提示文案（老板选项 B）。
     🔴 这条提示的价值全在「**说清那个日均是哪段时间的**」：
       后端 `sales_freshness` 带的 `window_start/window_end` 才是日均的真实区间
       （锚在最后一笔单，**不是**「近 30 天」）。只说「8 天没更新」而不给区间，
       用户仍会把它当今天的行情。
     ⚠️ 分档措辞：>30 天属「已停更」而不是「有点旧」—— 语气不同，行动也不同
       （前者该去查为什么没单，后者只是知道一下）。
     ⚠️ `fresh`（≤7 天）返回空串 ⇒ 模板整条不渲染，不拿正常状态占界面。 */
  _freshText(f) {
    if (!f || !f.max_date) return ''
    const days = Number(f.days_stale) || 0
    if (days <= 7) return ''
    const win = (f.window_start || '') + ' ~ ' + (f.window_end || '')
    if (days > 30) {
      return '销量数据已停更 ' + days + ' 天（最后一笔 ' + f.max_date +
        '）：商品旁的「日均」是 ' + win + ' 这 30 天的平均，不代表现在'
    }
    return '销量数据已 ' + days + ' 天未更新（最后一笔 ' + f.max_date +
      '）：「日均」按 ' + win + ' 这 30 天算'
  },

  /* v264c（2026-09-24）：均单目标（方案 §5.1）—— 提示用，**只读、不参与任何写入**。
     · `_avgMap`  = pid(字符串) -> 后端 `/avg-target` 的那一项（**原样存**，含 flags 与 per_unit）
     · `_avgPid`  = 已拉过哪一期（避免每次 onShow / 翻页重复请求）
     🔴 v298（2026-09-27）：**删掉了 `_avgNums`** —— 它曾是「提交前比对」的基准，却是在
        `applyAvgToRows()` 里按 **已加载出来的行**（`this.data.products`）建的 ⇒ 基准取决于
        "用户滚到哪了"：同一个单子滚到 30 行提交、和滚到 154 行提交，判据不同，且**两边都不报错**。
        现在一律由 `_avgTargets()` 从 `_avgMap`（**整期全量**）现算（见该方法注释）。
     🔴 一律**不自己算**均单：口径 = (月目标 − 已达成) ÷ 剩余可报期次，还要折到填单单位；
        小程序算一遍就是第二份实现（本项目已多次为此付学费）。 */
  _avgMap: {},
  _avgPid: '',
  _avgMapPid: '',
  /* v304（2026-09-28）：提醒条上次拉取时刻（60 秒节流）。
     onShow 在切 tab / 从其它页返回时会反复触发，而「还差几个没报」按分钟级刷新足够；
     放进 data 会引发无意义的 setData（同 `_qtyMap` / `_loadedPeriodId` 的道理）。 */
  _pendingAt: 0,
  /* v318：未读通知数的上次拉取时刻（同款 60 秒节流）。
     为什么这条提醒要出现在**填报页**而不是只在「我的」里：加单/减单明细是**定向**通知，
     而销售每天必开的就是这一页 —— 只在「我的」挂角标，等于赌他会主动去点那一栏。 */
  _msgAt: 0,

  /* P2-3: 全局网络监听——断网提示 + 恢复后自动补传草稿（仅注册一次） */
  onLoad(options) {
    // 2026-10-17：分享进入带参 —— 群成员从分享卡片点开时 options.periodId = 被分享的期次。
    // 仅冷启动走 onLoad；存下，等 onShow→loadPeriods→_applyPeriods 落地时优先选中（用后即焚）。
    this._sharedPeriodId = (options && options.periodId != null) ? String(options.periodId) : ''
    wx.getNetworkType({
      success: (r) => {
        const off = !r.networkType || r.networkType === 'none'
        if (off !== this.data.offline) this.setData({ offline: off })
      }
    })
    if (wx.onNetworkStatusChange) {
      wx.onNetworkStatusChange((res) => {
        this.setData({ offline: !res.isConnected })
        if (res.isConnected) {
          // 网络恢复：静默恢复本地购物车（不弹框）；自动补传交给 onShow（页面可见时）
          this._periodWarned = false
          // 二期: restoreCart 内部已按当前门店键恢复（fs_cart_<storeId>）
          if (!this.data.cartCount) this.restoreCart()
        }
      })
    }
  },
  /* P2-1: 下拉刷新——清缓存强制重拉门店/期次/商品 */
  onPullDownRefresh() {
    app.globalData._fsCache = {}
    this._periodWarned = false
    // v215：下拉刷新 = **强制**重拉商品 ⇒ 先清掉「已按某期铺开」的标记。
    // 原来这里把 loadProducts 与 loadPeriods **并发** ⇒ 商品开始加载时 this.data.period
    // 还是 {}，拿不到期次号（v215 之前没有期次参数所以看不出问题，但口径一直是错的）。
    // 现在改为「先把期次定下来，再按期次铺商品」。
    this._loadedPeriodId = ''
    // v266：下拉刷新 = 强制重拉，筛选面同理（清判据 ⇒ `loadFacets` 不再短路）
    this._facetsKey = ''
    Promise.all([
      this.loadStores(),
      this.loadPeriods()
    ]).then(() => this.syncProductsForPeriod()).then(() => {
      wx.stopPullDownRefresh()
    }).catch(() => {
      wx.stopPullDownRefresh()
    })
  },
  onShow(options) {
    // 2026-10-17：分享进入（含小程序已打开时热启动点开分享卡片）也带 periodId，这里补接收
    if (options && options.periodId != null) this._sharedPeriodId = String(options.periodId)
    const token = app.globalData.token || wx.getStorageSync('fs_token')
    if (!token) { wx.reLaunch({ url: '/pages/login/login' }); return }
    // P0-2（2026-09-20）：**权限闸的第二道**。登录时已判过一次，这里补的是「登录后被改角色」
    // 与「从无权限页 / 其它入口直接进填报页」两条路径。
    // 只用**缓存判据**（零请求）：`known=false`（还没拉到）时 fail-open 放行 ——
    // 一次接口抖动不能把能干活的人挡在门外，真无权限仍由后端 403 兜住。
    const perm = peekPerms()
    if (perm.known && !perm.canReport) {
      wx.reLaunch({ url: '/pages/no-permission/no-permission' })
      return
    }
    /* v434：从「我的预报提交」点「复制」过来的源数据（跨页送达，见 mine.js copyRecord）。
       必须在 loadPeriods（→ syncProductsForPeriod）**之前**取出 —— 期次/门店缓存命中时
       那条链会同步跑完，晚一步就赶不上带入。取出即清 globalData，保证只消费一次。 */
    this._pendingCopy = (app.globalData && app.globalData._fsCopy) || null
    if (this._pendingCopy) app.globalData._fsCopy = null
    /* v758（2026-11-04）：刚在「我的提交」里撤回过的单，**必须清掉本机「本期已报」回执**。
       不清的后果是假状态横幅：页面顶部照样挂「✓ 本期已报 23 项 / 300 件 · 内容已保留，可继续修改」，
       而那张单其实已经撤回、不计入本期汇总 ⇒ 用户以为报过了、不再提交 ⇒ **漏单**。
       （`submittedInfo` 是纯本机 Storage，服务端撤回不会回写它，只能靠这条信号带过来。）
       ⚠️ 键用 `_subKeyOf` 构造，不在这里照抄字符串 —— 见该方法注释。 */
    const _recall = (app.globalData && app.globalData._fsRecall) || null
    if (_recall) {
      app.globalData._fsRecall = null
      try {
        wx.removeStorageSync(this._subKeyOf({ id: _recall.store_id, kind: _recall.store_kind },
                                            _recall.period_id))
      } catch (e) { console.warn('[fill] clear fs_sub after recall failed:', e) }
      /* v759：撤回后必须让**服务端横幅**重拉一次 —— 否则它仍显示「✓ 本期已有单」（缓存 key
         同店同期次，`refreshServerSub` 会直接返回）。本机回执清干净了、页面却从另一处
         继续说着撤回前的话，是最典型的"修了一半"。 */
      this._serverSubKey = ''
    }
    /* v759（方案 B）：回到填报页 = 用户最想知道"本期我到底报没报"的时刻。
       60 秒节流：足够覆盖"去别的页转一圈回来"，又不至于每次切 tab 都拉一遍带明细的列表
       （一店最多十几单、单条最多几十行，不是可以随便刷的数据量）。 */
    if (Date.now() - (this._serverSubAt || 0) > 60000) this._serverSubKey = ''
    this.restoreCart()       // M8: 恢复持久化购物车（跨页面销毁不丢）
    this.loadStores()        // P1-4: 内部带 5min 内存缓存
    // v215（2026-09-20）：期次必须**先于**商品定下来。
    // 原实现是 `loadPeriods()` 与 `loadProducts()` 并发 —— 商品开始加载时
    // `this.data.period` 还是 `{}`，拿不到期次号；且原守卫是「products 非空则不重拉」
    // ⇒ 切期次后永远看到的是上一期的商品。
    // 现在统一由 `_applyPeriods()` → `syncProductsForPeriod()` 决定要不要重拉：
    // 期次没变则不重拉（保留滚动位置与已加载内容），期次变了才重拉。
    this.loadPeriods()       // A 方案：拉取当前可报单期次（内部带 5min 缓存）
    this.loadPending()       // v304: 本期报单进度提醒条（只读接口，60s 节流，失败静默）
    this.loadMsgUnread()     // v318: 未读通知条（同上：只读、60s 节流、失败静默）
    /* P2-3/v224: 自动补传**不在**这里同步调用。
       原实现紧跟 `loadPeriods()` 同步跑 ⇒ 补传开始时 `this.data.period` 很可能还是 `{}`
       （`loadPeriods` 是 async，走网络的路径下还没回来）⇒ `_doSubmit` 的守卫直接弹
       「请先选择报单期次」：用户看到的是一个**莫名其妙的错误**，而草稿仍然没传上去。
       现在改为「期次定案之后再补传」—— 由 `_applyPeriods` 末尾的 `_autoResumeDraft()` 接手。
       （`onPullDownRefresh` 早已修过同类竞态，这条当时漏了。） */
    this._wantAutoResume = true
    // P1-4: 恢复切走前的滚动位置（150ms 等首帧渲染完成再滚）
    if (this._scrollTop > 0) {
      const st = this._scrollTop
      setTimeout(() => wx.pageScrollTo({ scrollTop: st, duration: 0 }), 150)
    }
  },
  /* 2026-10-17：分享到群 —— 把当前报单期次打包成分享卡片。
     群成员点开即进入本页并自动选中被分享的期次（见 onLoad + _applyPeriods 的 _sharedPeriodId 机制）。
     路径带 periodId；身份仍由各人登录账号决定（内部群成员各有账号，点开进的是「自己账号 + 指定期次」报单页）。 */
  onShareAppMessage() {
    const p = this.data.period || {}
    const pid = (p.id != null) ? p.id : ''
    const name = p.name || '预报订单'
    return {
      title: `【${name}】预报订单填报`,
      path: `/pages/fill/fill?periodId=${pid}`
    }
  },
  onPageScroll(e) {
    const st = (e && e.scrollTop) || 0
    this._scrollTop = st
    const show = st > 600
    if (show !== this._lastShowTop) {
      this._lastShowTop = show
      this.setData({ showTop: show })
    }
  },
  backTop() {
    wx.pageScrollTo({ scrollTop: 0, duration: 300 })
  },

  /* v304（2026-09-28）：拉「本期还差谁没报」→ 顶部提醒条。**只读接口，不写任何业务数据**。
     · 60 秒节流：onShow 在切 tab / 从其它页返回时会反复触发，这件事按分钟级刷新足够；
     · 失败**静默降级**（不写 loadError、不弹错）：提醒条是辅助信息，绝不能因为它挂了
       就把「报单」这件主事挡住；
     · 与后端催单**同源**（后端复用调度器那一份口径），小程序**不做任何二次计算** ——
       一旦在这里自己算一遍，就会出现"页面说的"和"催单催的"两把尺子。
     · 文案里的数字一律带中文单位（"个单元"），不用英文缩写。
     ── v369（2026-10-03 · 老板原话：「这个信息不应该让所有报单人都知道，报单人只需要
        知道自己还有几家没报就可以了」）────────────────────────────────────
     ⚠️ 后端按 `scope` 分两种口径（判据 = **角色**：`sales`/`distributor` 算纯报单，
        `admin`/`boss`/`supervisor`/`accountant` 算管理角色）：
       · `scope='self'`（销售 / 分销商）—— **只给** `my_missing`，
         `units_total/reported/missing` 一律 0（全局家数不下发，避免互相比较）。
         ⇒ 这里**绝不能**再拿 `units_missing` 去渲染「本期还有 N 个单元没报单」，
           否则等于把后端刚藏起来的全局又拼回界面（后端改了就白改）。
       · `scope='all'`（老板 / 主管 / 财务）—— 全局计数照旧，用于催单。
     ⚠️ `scope='self'` 且 `my_missing` 为空 ⇒ **不渲染**：自己名下没有待报，
       就不要在报单页顶上挂一条纯噪音的条子。 */
  async loadPending(force) {
    const now = Date.now()
    if (!force && this._pendingAt && (now - this._pendingAt) < 60000) return
    this._pendingAt = now
    try {
      const d = await request('/api/forecast-submissions/pending-summary')
      if (!d || !d.ok) return
      const names = d.my_missing || []
      const selfOnly = d.scope === 'self'          // v369：只看自己
      const end = (d.period && d.period.order_end) || ''
      if (selfOnly) {
        // 报单人：主句只说「你负责的几家店还没报」，副句**不带任何全局计数**。
        const patch = {
          pending: d,
          pendingOn: !!(d.has_period && names.length > 0),
          pendingTitle: '你负责的 ' + names.length + ' 家店还没报单',
          pendingSub: '',
        }
        if (names.length) {
          patch.pendingSub = names.slice(0, 2).join('、') + (names.length > 2 ? ' 等' : '')
            + (end ? ' · 截止 ' + end : '')
        }
        this.setData(patch)
        return
      }
      const total = d.units_total || 0
      const reported = d.units_reported || 0
      const missing = d.units_missing || 0
      // 有"我负责的门店"时优先说这个 —— 销售能直接对上自己该做的事；
      // 没有归属绑定时退化为全局进度（fail-safe，不显示一个空的主语）。
      const title = names.length
        ? ('你负责的 ' + names.length + ' 家店还没报单')
        : ('本期还有 ' + missing + ' 个单元没报单')
      let sub = '已报 ' + reported + ' / ' + total + ' 个单元'
      if (end) sub += '，截止 ' + end
      if (names.length) {
        sub += ' · ' + names.slice(0, 2).join('、') + (names.length > 2 ? ' 等' : '')
      }
      this.setData({
        pending: d,
        pendingOn: !!(d.has_period && missing > 0),
        pendingTitle: title,
        pendingSub: sub,
      })
    } catch (e) {
      // 静默降级（见方法头注释第 2 条）
    }
  },

  /* v318：拉「我有几条未读通知」→ 顶部通知条 + 跳转「我的通知」。
     · 与 `loadPending` 同款 60 秒节流（同一个 onShow 触发点，同一档刷新频率足够）；
     · 失败**静默**：通知条是辅助信息，不能因为它挂了就挡住报单（同 `loadPending` 的纪律）；
     · 只取 `limit=1` 算未读数 —— 不要在首页拉 30 条正文（这一页的主事是报单）。
     · 🔴 文案带中文单位（"条"）。 */
  async loadMsgUnread(force) {
    const now = Date.now()
    if (!force && this._msgAt && (now - this._msgAt) < 60000) return
    this._msgAt = now
    try {
      const d = await request('/api/messages?limit=1')
      this.setData({ msgUnread: Number(d.unread_count || 0) })
    } catch (e) {
      // 静默降级：拿不到就不显示这一条（不写 0 也不报错，避免"看起来没有通知"的假结论）
    }
  },
  goMessages() { wx.navigateTo({ url: '/pages/messages/messages' }) },

  /* 触底加载下一页（分页滚动，避免一次性渲染数百 SKU 卡顿） */
  onReachBottom() {
    if (this.data.loadingMore || !this.data.hasMore) return
    this.setData({ loadingMore: true })
    this.loadProducts(this.data.kw, true)
  },

  /* 拉取期次：Web 端所有 status='open' 的期次（含已过单日窗口的），
     有效期次排最前并默认选中；过期项在名称后标注「（已过窗口）」 */
  /* v227（2026-09-21）：本地「今天」（YYYY-MM-DD）。
     为什么不用 toISOString()：那是 **UTC** —— 北京时间 00:00~08:00 之间会比真实日期
     早一天，期次窗口判定（"未开始" vs "已过"）会整体错一格。本项目已有同类教训
     （v224 提交时间、v225 推送计数），这里从一开始就用本地时间。 */
  _todayStr() {
    const d = new Date()
    const p2 = (n) => (n < 10 ? '0' + n : '' + n)
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate())
  },
  async loadPeriods() {
    try {
      const cached = this._fsCacheGet('periods')
      if (cached) { this._applyPeriods(cached); return }
      const d = await request('/api/forecast-submissions/open-periods')
      /* v227（2026-09-21）：窗口状态由**两态**改**三态**。
         原实现把 `in_window === false` 一律标成「（已过窗口）」，而该标志有两种成因：
           · `order_start` 已过   → 真的「已过窗口」（只能求管理员重开本期）
           · `order_start` 在未来 → 「尚未开始」（管理员把下一期提前建好了）
         后端 `forecast_open_periods_all()` 的过滤条件是 `status='open'`（**不带日期**），
         所以"尚未开始"的期次**本来就在列表里** —— 对它说"已过窗口"是把话说反了，
         下方警示条还会跟着教用户"提交会被拒绝"，而真实原因（还没到日子）完全不同。
         ⚠️ 生产实测 2026-09-21：tenant_1 的 4 个 open 期次**恰好都是"已过"**，
           所以这个错误从未显形；一旦管理员把下一期提前建好，当天就会说谎。
         ⚠️ 判定用**本地** today（见 `_todayStr`），并顺带把 `wstate` 一并下发 ——
           WXML 里不再重复比较日期字符串（两处比较 = 两处迟早分叉）。 */
      const today = this._todayStr()
      const periods = (d.periods || []).map(p => {
        let wstate = 'in'
        if (p.in_window === false) {
          wstate = (p.order_start && today < p.order_start) ? 'future' : 'past'
        }
        return Object.assign({}, p, {
          wstate,
          display: (p.name || '')
            + (wstate === 'future' ? '（未开始）' : (wstate === 'past' ? '（已过窗口）' : ''))
        })
      })
      this._fsCacheSet('periods', periods)
      this._applyPeriods(periods)
    } catch (e) {
      // D1: 不再静默吞错。期次是提交的必填项，加载失败必须让用户知道
      console.warn('[fill] loadPeriods failed:', e && e.message)
      if (!this._periodWarned && (!this.data.periods || !this.data.periods.length)) {
        this._periodWarned = true
        wx.showToast({ title: '报单期次加载失败，请返回重试', icon: 'none' })
      }
      // v215：期次接口失败时 `_applyPeriods` 不会执行 ⇒ 商品也不会铺开，
      // 用户看到的是「期次在、商品空」（比"都空"更难理解）。若本地还留着上次
      // 选中的期次，就仍按它把商品铺开（期次号存在 Storage 里，不依赖这次请求）。
      this.syncProductsForPeriod()
    }
  },
  _applyPeriods(periods) {
    /* v803 立的规矩（v835 仍然有效，只是换了承载方式）：期次名称自带「报单日 · 到货日」，
       右侧那条「到货 YYYY-MM-DD」是重复信息 ⇒ 不单列。
       🔴 历史原名不动：像「9月7日报单 · 蒙牛+简爱」这种没写到货日的老期次，
          以及后端未部署 / 名称为空的异常数据，必须**继续显示**到货日期，不能丢信息
          —— v835 之后由 shortPeriodName 把它并进名称（`9/7报单 · 9/11到货 · 蒙牛+简爱`），
          且**日期排在品牌名之前**，保证一行放不下被截断时先截品牌名、不截到货日。
       🔴 在这里统一算，而不是只在 loadPeriods 的 map 里算：本函数还有「读本地缓存」
          那条入口（loadPeriods 失败兜底），缓存里的期次对象没有这个字段。
          onPeriodChange 从 this.data.periods 取，归一化后自然带上。 */
    periods = (periods || []).map(p => Object.assign({}, p, {
      /* v835（取代 v803 的 needArrivalHint）：头部一行要同时放门店与期次 ⇒ 另给一份压短的名字。
         它顺带接管了 v803 那条「到货 YYYY-MM-DD」兜底提示要说的事 ——
         老期次名里没写到货日的，shortPeriodName 会用 arrival_date 补一段「M/D到货」，
         所以右侧那条独立提示删掉之后仍然不丢信息（v803 定的铁律：历史期次不许丢到货日）。
         🔴 原 needArrivalHint 字段已删除：它唯一的消费方就是那条被删的提示行，
            留着只会让后来的人以为「到货日还有另一条兜底」。
         ⚠️ 在这里算（而不是 loadPeriods 的 map 里）：本函数还有「读本地缓存」那条入口，
            缓存里的期次对象没有这个字段。 */
      shortName: shortPeriodName(p.name, p.arrival_date)
    }))
    const savedId = wx.getStorageSync('fs_period_id')
    // 二期: 默认选中「未过窗口」的有效期次 —— 用户上次停留在已过期期次时，
    // 重新进入不应默认选中过期项（否则填完提交必被后端 400 拒绝）
    let idx = 0
    // 2026-10-17：分享带参优先 —— 群成员点开分享卡片时强制选中被分享期次（仅首次，用后即焚）
    if (this._sharedPeriodId) {
      const si = periods.findIndex(p => String(p.id) === this._sharedPeriodId)
      if (si >= 0 && periods[si].in_window !== false) idx = si
      this._sharedPeriodId = ''
    } else if (this._pendingCopy && this._pendingCopy.revise && this._pendingCopy.period_id) {
      /* v758（2026-11-04）「继续修改已撤回单」：**期次必须对齐**，否则一律不带入。
         为什么不能省：下面 `_applyCopySample` 只切门店、不切期次（v434 的设计前提是
         "样单落到用户当前选中的期次"）。对"改这一单"来说这个前提是错的 ——
         源单在 11-04 期、用户当前停在 11-02 期时，23 行会整批报到 11-02，
         而且**没有任何报错**（数量都合法、商品都在清单内），是最难发现的一类错数据。
         ⚠️ 期次已关闭/不在 open 列表 ⇒ 不选中；由 `_applyCopySample` 明确拒绝并说明，
            绝不"就近塞进别的期次"。 */
      const ci = periods.findIndex(p => String(p.id) === String(this._pendingCopy.period_id))
      if (ci >= 0 && periods[ci].in_window !== false) idx = ci
    } else if (savedId !== '' && savedId != null && savedId !== undefined) {
      const found = periods.findIndex(p => String(p.id) === String(savedId))
      if (found >= 0 && periods[found].in_window !== false) idx = found
      else {
        const openIdx = periods.findIndex(p => p.in_window !== false)
        if (openIdx >= 0) idx = openIdx
      }
    } else {
      const openIdx = periods.findIndex(p => p.in_window !== false)
      if (openIdx >= 0) idx = openIdx
    }
    this.setData({ periods, period: periods[idx] || {}, periodIdx: idx })
    // 同步选中值回 Storage，避免下次仍指向旧期次
    const sel = periods[idx]
    if (sel && sel.id !== undefined) wx.setStorageSync('fs_period_id', sel.id)
    this.refreshBanners()
    // v215：期次定案后，把商品列表对齐到**这个期次**（期次没变则不重拉）
    this.syncProductsForPeriod(sel && sel.id)
    // v224：期次定案之后，才允许"自动补传上次没传成功的草稿"（见 onShow 里的注释）
    this._autoResumeDraft()
  },

  /* v224（2026-09-21）：自动补传的唯一触发点 —— 期次已定案。
     为什么必须等期次：`_doSubmit` 的第一个业务守卫就是「有没有选中期次」，
     没有期次就补传 = 必然弹「请先选择报单期次」把用户弄糊涂，而草稿依旧留在本机。
     只在 onShow 请求过时执行一次（`_wantAutoResume`），避免切期次/下拉刷新时意外补传。 */
  _autoResumeDraft() {
    if (!this._wantAutoResume) return
    this._wantAutoResume = false
    if (!this.data.pendingSubmit || !this.data.cartCount || this.data.offline) return
    if (!((this.data.period || {}).id)) return
    this.resumeDraft()
  },

  /* v215（2026-09-20）：保证「商品列表 = 当前选中期次的报单清单」。
     为什么要单独一层：商品的铺开必须**依赖期次**（期次不同 → 清单不同），
     而原实现里两者是并发或互不感知的：
       · onShow：loadPeriods() 与 loadProducts() 同时发 ⇒ 商品加载时 period 还是 {}；
       · 切期次：onPeriodChange 只改了 period，**商品一行都不重拉** ⇒ 用户切到另一期，
         看到的还是上一期的商品，提交时才发现商品不对（或被后端按本期清单剔除）。
     触发点共三处：`_applyPeriods`（含下拉刷新/重进页面）、`onPeriodChange`、`loadPeriods` 失败兜底。
     ⚠️ 判据用 `_loadedPeriodId`（内存态，非 data）—— 放 data 会引发无意义 setData。 */
  syncProductsForPeriod(pidOverride) {
    // ⚠️ 显式收期次号优先：不依赖「setData 之后 this.data 已更新」这一隐含时序，
    //    调用方刚拿到的新期次直接传进来，永远取到的是**要铺的那一期**。
    const pid = (pidOverride !== undefined && pidOverride !== null && pidOverride !== '')
      ? pidOverride
      : (this.data.period || {}).id
    // 期次还没定（首次进入、接口还没回来）⇒ 什么都不做，等 `_applyPeriods` 再调
    if (pid === undefined || pid === null || pid === '') return Promise.resolve()
    /* v266：筛选面同样**依赖期次**，所以一起在这里拉。
       ⚠️ 必须放在下面的"已铺过"短路**之前** —— 那个短路判的是**商品列表**，
          而筛选面还多一个维度（门店）：换门店时商品不用重拉（清单按期次），
          但常报要重算。放短路之后就会出现"换了门店，常报还是上一家的"。
       ⚠️ 不 await：chips 晚到不影响商品铺开；若它发现筛选必须被重置（见 `_applyFacets`），
          会自己再重拉一次列表。 */
    this.loadFacets()
    // 已经按这一期铺过了：不重拉，保留滚动位置与已加载内容。
    // `periodEmpty` 也算"铺过了"—— 否则本期清单为空的用户每次 onShow 都要空跑一次请求。
    if (String(this._loadedPeriodId) === String(pid) &&
        (this.data.products.length || this.data.periodEmpty)) {
      /* v841：商品没重拉 ⇒ `loadProducts` 里那一挂不会跑，但车可能刚被换过
         （切店 `restoreCart(true)`、断网恢复）。这里补一次：`_prodIndex` 是上次铺开的、
         仍然有效，判定条件是齐的；同期次靠 `_bwPurgePid` 短路，零成本。 */
      this._bwPurgeCartOnLoad(pid)
      this._maybeApplyPendingCopy()   // v434：商品已就绪 ⇒ 若有「复制源」待带入，此刻落
      return Promise.resolve()
    }
    this._loadedPeriodId = pid
    return this.loadProducts('', false).then(() => this._maybeApplyPendingCopy())
  },

  /* A 方案：切换报单期次 */
  onPeriodChange(e) {
    const i = +e.detail.value
    const period = this.data.periods[i] || {}
    const oldId = (this.data.period || {}).id
    this.setData({ period, periodIdx: i })
    wx.setStorageSync('fs_period_id', period.id !== undefined ? period.id : '')
    // v224：切期次后必须清除旧结果卡/错误条 —— 它们说的是**上一个期次**的那一单，
    // 留在屏幕上会被当成"本期已提交"（多期并存时这种误读最危险）。
    // v227：样单条同理 —— 它的越界结论是按**上一期的清单**算的，换期后失效。
    /* v266：筛选面同理，而且必须**连 chips 一起清空** —— 品牌是"本期清单内"的聚合，
       换期次后旧品牌可能整条都不存在。留着旧 chips 有两个后果：① 点它得到空列表
       （后端按未知品牌返回明确空集），② 用户以为自己"选了本期确实有的品牌"。 */
    this.setData({
      submitResult: null, submitError: null, sampleInfo: null,
      brandFacets: [], brandSel: '', freqReady: false, freqOn: false,
      filterEmpty: false, filterHint: '',
      // v761：扫码结果条说的是**上一个期次**的商品，留着会把人指向一个本期不存在的行
      scanRes: null
    })
    this.refreshBanners()                // 期次变了，重新判断「本期是否已报」
    // 二期: 已填数量切到新期次 → 轻提示（数据保留可沿用，但别提交错期次）
    if (this.data.cartCount > 0 && period.id !== oldId && period.in_window !== false) {
      wx.showToast({
        title: `已切到「${period.name || ''}」，已填 ${this.data.cartCount} 项保留，提交前请核对期次`,
        icon: 'none', duration: 2500
      })
    }
    // 不能提交的期次：提前告知（后端提交时仍会二次校验并 400 拒绝）
    // v227：区分「尚未开始」与「已过」—— 前者是**可用的**（先做样单，等开放再提交），
    // 后者只能求管理员重开本期。原文案只有一种说法，把"还没到日子"说成了"过期了"。
    if (period.wstate === 'future') {
      wx.showToast({
        title: '该期次还没开始报单',
        icon: 'none', duration: 3000
      })
    } else if (period.wstate === 'past' || period.in_window === false) {
      wx.showToast({
        title: '该期次已截止报单',
        icon: 'none', duration: 2500
      })
    }
    // v215：商品清单是**按期次**的 ⇒ 切期次必须重新铺开商品。
    // ⚠️ 已填购物车**有意**跨期次保留（跨期沿用），但其中可能有**不属于新期次**的商品：
    //    提交时后端会按本期清单剔除并在回执里逐项说明，故这里只重铺列表、不动购物车。
    this.syncProductsForPeriod(period.id)
  },

  /* M8 二期: 购物车持久化到 Storage，按门店分键 fs_cart_<storeId>（根治串店）
     旧版 fs_cart 单份 → 首次进某店时自动迁移到 fs_cart_<storeId> 后删旧键
     force=true 仅在「主动切店」时用（无条件切到新店的车）；其余场景若已有进行中
     填报（cartMap 非空）则不覆盖，避免门店列表加载前就开始填报的数据被清掉

     🔴 v294（2026-09-27）：键里**必须**带对象类型。
     门店与本人仓的 id 空间独立、可以撞号 —— 「门店 5」与「本人仓 5」同时存在，
     正是本次要支持的业务场景（一个人既报门店的单、也报自己仓的调拨单）。
     只按 id 分键会让两个对象的购物车**互相覆盖**：切到「本人仓 5」时会看到
     「门店 5」的车（正是二期当初修掉的「串店」，换个入口又回来了）。
     ⚠️ 门店沿用**旧键形状**（`fs_cart_<id>`）—— 不能改：一改，升级后所有人
        正在填的购物车全部找不到（静默清空，且用户已习惯"切走再回来数量还在"）。
        本人仓加 `wh_` 前缀区分（原先不存在这类键，无迁移负担）。 */
  _objKey(o) {
    const s = o || {}
    if (s.id == null) return null
    return s.kind === 'warehouse' ? ('wh_' + s.id) : String(s.id)
  },
  _cartKey() {
    const k = this._objKey(this.data.store)
    return k ? 'fs_cart_' + k : null
  },
  restoreCart(force) {
    const key = this._cartKey()
    // 门店未定（还没加载出列表）时不读写，避免把数据挂到 fs_cart_0 脏键
    if (!key) return
    if (!force && (this.data.cartCount || Object.keys(this.cartMap).length)) return
    let saved = null
    try {
      saved = wx.getStorageSync(key)
      // 迁移：历史单份版 → 当前店键（仅一次）
      if (!saved || !saved.length) {
        const legacy = wx.getStorageSync('fs_cart')
        if (legacy && legacy.length) {
          saved = legacy
          try { wx.setStorageSync(key, legacy); wx.removeStorageSync('fs_cart') } catch (e) { console.warn('[fill] migrate cart failed:', e) }
        }
      }
      if (saved && saved.length) {
        this.cartMap = {}
        for (const c of saved) this.cartMap[c.key] = c
      } else {
        this.cartMap = {}
      }
      /* v841：整车被整体换掉 ⇒ 上一轮的"已清零"标记作废，让下一轮重判。
         （键只按门店、不含期次，所以这里恢复出来的数量可能有一半是上期的，
           而那些商品这一期未必可报 —— 正是老板报的那场事故。判定交给
           `_bwPurgeCartOnLoad()`，它要等商品铺开才敢下结论。） */
      this._bwPurgePid = ''
      this.syncCart()
    } catch (e) { console.warn('[fill] restoreCart failed:', e) }
  },

  /* P1-4: 门店/期次 5min 内存缓存——切 tab 回来不重拉，减少首屏等待 */
  _fsCacheGet(key) {
    const c = app.globalData._fsCache || (app.globalData._fsCache = {})
    const hit = c[key]
    if (hit && Date.now() - hit.t < 300000) return hit.data
    return null
  },
  _fsCacheSet(key, data) {
    const c = app.globalData._fsCache || (app.globalData._fsCache = {})
    c[key] = { t: Date.now(), data }
  },
  async loadStores() {
    const cached = this._fsCacheGet('stores')
    if (cached) { this._applyStores(cached); return }
    try {
      const d = await request('/api/forecast-submissions/stores')
      const stores = d.stores || []
      this._fsCacheSet('stores', stores)
      this._applyStores(stores)
    } catch (e) {
      wx.showToast({ title: e.message || '门店加载失败', icon: 'none' })
    }
  },
  _applyStores(stores) {
    // F1 修复：保留上次选中的门店，不强制重置为 stores[0]
    // 🔴 v294：选中的对象要**连类型一起**记住并比对 —— 「门店 5」与「本人仓 5」是
    //   两个不同的对象。只比 id 会恢复出错的那一个，于是购物车、商品清单、
    //   「上次报单」快照全部张冠李戴，而界面看起来完全正常。
    //   兼容旧值：老版本存的是裸 id（字符串/数字），此时按门店处理。
    const savedRaw = wx.getStorageSync('fs_store_id')
    let savedId = savedRaw
    let savedKind = 'store'
    if (savedRaw && typeof savedRaw === 'object') {
      savedId = savedRaw.id
      savedKind = savedRaw.kind || 'store'
    }
    const list = (stores || []).map(s => Object.assign({}, s, {
      kind: s.kind || 'store',
      // 下拉要能一眼分清门店与本人仓 —— 两者名字可能很像，而报出来的是完全不同的单
      // （自提 vs 调拨）。只显示 name 用户会选错，且错了不会报错。
      label: (s.kind === 'warehouse') ? ((s.name || '') + '（本人仓 · 调拨单）') : (s.name || ''),
    }))
    let idx = 0
    if (savedId !== '' && savedId !== null && savedId !== undefined) {
      const found = list.findIndex(s =>
        String(s.id) === String(savedId) && s.kind === savedKind)
      if (found >= 0) idx = found
    }
    // P0-1（2026-09-20）：空列表要显式说出来。`/stores` 返回空数组有三种成因
    // （没配报单配置 / 员工关联为空 / 后端回退分支），对用户而言都是同一件事：配置没到位。
    this.setData({ stores: list, store: list[idx] || {}, storeIdx: idx, storeEmpty: !list.length })
    /* v266：门店定案 ⇒ 常报面要按这个门店重算（判据 key 里含 store_id，会自动重拉；
       ⚠️ 这里必须放在 setData **之后** —— `loadFacets` 读的是 `this.data.store`）。
       期次未定时 `loadFacets` 内部直接返回，不会有半截请求。 */
    this.loadFacets()
    // 二期: 门店定案后再恢复该店的购物车（fs_cart_<storeId>，根治串店）
    this.restoreCart()
    this.refreshBanners()
  },
  /* P0-1（2026-09-20）：把「没门店」的解锁动作写成一句可直接转发的话 */
  copyStoreHint() {
    const u = (app && app.globalData.user) || wx.getStorageSync('fs_user') || {}
    wx.setClipboardData({
      data: '我的小程序账号（' + (u.username || '') + '）没有可以报单的门店，提交不了。' +
            '麻烦在电脑上打开【预报订单管理 → 报单配置】，把我的门店加上。',
      success: () => wx.showToast({ title: '已复制，发给管理员即可', icon: 'none' })
    })
  },
  /* v215（2026-09-20）：把「本期没有商品清单」的解锁动作写成一句可直接转发的话。
     与 copyStoreHint 同款思路 —— 一线销售不需要理解系统，只要能把这句原话转出去。 */
  copyPeriodHint() {
    const p = this.data.period || {}
    const u = (app && app.globalData.user) || wx.getStorageSync('fs_user') || {}
    wx.setClipboardData({
      data: '小程序报单页的「' + (p.name || '当前期次') + '」这一期，可报商品清单是空的，'
            + '所有销售都报不了单。麻烦在电脑上打开【预报订单管理 → 导入模板】，'
            + '把本期的商品导入进去。（反馈人账号：' + (u.username || '') + '）',
      success: () => wx.showToast({ title: '已复制，发给管理员即可', icon: 'none' })
    })
  },

  /* ---- 2026-09-06 跨期次沿用：上次报单快照 + 本期已提交回执 ----
     需求：提交后不清空，下次报单时能看到「上次报了什么」，可一键带入后直接提交。
     - lastOrder  按「门店」维度存：换期次仍在，用于一键带入
     - submitted  按「门店+期次」维度存：本期已报过，提交前拦截防重复下单
     🔴 v294：两个键都要带**对象类型**（走 `_objKey`）—— 门店与本人仓 id 会撞号，
     不带类型的话「门店 5」的「上次报单」会被「本人仓 5」覆盖（一键带入带错货），
     而「本期已提交」还会互相拦截/互相放行（防重复下单**失效**）。 */
  _lastKey() {
    const k = this._objKey(this.data.store)
    return 'fs_last_cart_' + (k || '0')
  },
  /* v758（2026-11-04）：键名构造收敛成**一处** —— `_subKey()` 与本文件里「撤回后清回执」
     都调它。原来只有一个调用方，第二处若照抄 `'fs_sub_' + k + '_' + pid`，将来改格式
     （v294 就给键加过 kind 前缀）必然漏改一处 ⇒ 清了 A 键、页面读 B 键，回执照样挂着。 */
  _subKeyOf(o, pid) {
    const k = this._objKey(o)
    return 'fs_sub_' + (k || '0') + '_' + (pid != null ? pid : '0')
  },
  _subKey() {
    const p = this.data.period
    return this._subKeyOf(this.data.store, p && p.id != null ? p.id : '0')
  },
  refreshBanners() {
    let last = null, sub = null
    try {
      last = wx.getStorageSync(this._lastKey()) || null
      sub = wx.getStorageSync(this._subKey()) || null
    } catch (e) { console.warn('[fill] refreshBanners failed:', e) }
    if (last && (!last.items || !last.items.length)) last = null
    this.setData({ lastOrder: last, submittedInfo: sub })
    // v759：本机回执刷完就去问服务端「本期到底有没有单」—— 挂在 refreshBanners 里而不是
    //   逐个调用点补，是因为它本来就在**所有**相关时机被调用（期次定案 / 切期次 / 门店定案 /
    //   切门店 / 提交成功），少一处就少一次刷新，且将来加时机只改一处。
    this.refreshServerSub()
  },

  /* ============ v759（2026-11-04 · 方案 B）服务端「本期已有单」 ============
     需求（承接 v758）：让用户**不需要先撤回**就能看到并改自己这一期报过的单。
     用户原话：「已撤销的单子，如果用户想修改后再次提交，有没有便捷途径，现在是撤销后需全部重新填报」
     —— v758 修的是"已经撤回了怎么救"，这一条修的是"压根不该想到撤回"。

     🔴 为什么不自动带入：覆盖式预填会静默替换掉用户已填的数。与 v434 样单同一纪律 ——
        **凡覆盖既有输入的动作，必须先让用户点、再确认**（`_applySample` 里已有确认弹窗）。
        所以这里只给一条横幅 + 一个按钮。
     🔴 期次能不能改由服务端 `period_writable` 决定（v758 同口径），前端不自己算日期：
        前端自己判必然与后端 `forecast_period_writable` 分叉 ⇒「按钮亮着、点了报错」。
     🔴 只按「当前门店 + 当前期次」取一条：一店一期一单（v224），不存在歧义。
     🔴 失败一律**静默**：这是一条只读提示，绝不该因为它打断报单（后端 5xx / 断网时
        页面照常可填可提交，退回本机回执兜底）。 */
  refreshServerSub(force) {
    const store = this.data.store || {}
    const p = this.data.period || {}
    if (!store.id || !p.id) { this.setData({ serverSub: null }); return }
    // 同店同期次不重复请求（切店/切期次才换 key）；`force` 用于提交后刷新件数
    const key = (this._objKey(store) || '0') + '_' + p.id
    if (!force && key === this._serverSubKey) return
    this._serverSubKey = key
    request('/api/forecast-submissions/my?limit=100&store_id=' + store.id
      + '&store_kind=' + encodeURIComponent(store.kind || 'store'))
      .then((d) => {
        // 请求在飞的时候用户又切了店/期次 ⇒ 结果已过期，丢弃（否则横幅说别家的单）
        if (key !== this._serverSubKey) return
        const rec = (d.records || []).find((r) => String(r.period_id) === String(p.id))
        this._serverSubAt = Date.now()      // 供 onShow 的 60s 节流判断
        this.setData({ serverSub: this._buildServerSub(rec, p.id) })
      })
      .catch(() => {
        // 失败不缓存结论：清掉 key，下一次 refreshBanners（切店/改期/提交后）会重试
        if (key === this._serverSubKey) this._serverSubKey = ''
      })
  },

  /* 服务端单 → 横幅数据。`rec` 为空（本期确实没报过）返回 null。
     🔴 文案在这里拼、不在 wxml 里做三元嵌套：五种组合（已报/已撤回/已驳回 × 期次开/关）
        摊在模板里必漏一种，而漏掉的那种恰好是"期次关了还提示能改"这类假入口。 */
  _buildServerSub(rec, pid) {
    if (!rec) return null
    // v362：空占位单（product_id=0 / 数量 0）后端已剔出列表；这里再按"有量"兜一次，
    //   因为"有单但没有任何有效明细"对用户等于"没报过"（点进去只会得到空车）。
    const items = (rec.items || []).filter((it) => it && Number(it.product_id) > 0 && Number(it.quantity) > 0)
    if (!items.length) return null
    const status = String(rec.status || 'pending')
    const writable = !!rec.period_writable
    const sid = rec.id
    const n = items.length
    const qty = items.reduce((s, it) => s + Number(it.quantity || 0), 0)
    let tip = ''
    let actLabel = ''
    if (status === 'recalled') {
      tip = '↩ 本期单号 ' + sid + ' 已撤回 · ' + n + ' 项 / ' + qty + ' 件还在'
            + (writable ? '，可继续修改' : ' · 期次已关闭，改单请在电脑上')
      actLabel = writable ? '继续修改' : ''
    } else if (status === 'rejected') {
      // v758 纪律：驳回是审批方否掉的，本人不能自己拉回来（且驳回带处理意见，绕过去就丢了）
      tip = ('本期单号 ' + sid + ' 已被驳回 · ' + n + ' 项 / ' + qty + ' 件，请联系主管')
    } else {
      tip = '✓ 本期已有单号 ' + sid + ' · ' + n + ' 项 / ' + qty + ' 件'
            + (writable ? '（改完提交即更新本单）' : ' · 期次已关闭')
      actLabel = writable ? '继续修改' : ''
    }
    return {
      sid, status, count: n, qty, writable, pid,
      items,
      tip, actLabel,
    }
  },

  /* 横幅上的「继续修改」：把服务端这一单的明细带回填报页。
     入口闸门三层：status 不是 recalled/pending ⇒ 没有按钮；writable=false ⇒ 没有按钮；
     点了之后 `_applySample` 还有一道「覆盖当前已填？」确认。 */
  reviseServerSub() {
    const s = this.data.serverSub
    if (!s || !s.actLabel) return
    this._applySample({
      name: '单号 ' + s.sid,
      count: s.count, qty: s.qty,
      pid: s.pid,
      revise: true, sid: s.sid,
      items: s.items,
    })
  },

  /* 一键把上次报单内容带入当前填报（可再改，也可直接提交） */
  applyLastOrder() {
    const last = this.data.lastOrder
    if (!last || !last.items || !last.items.length) return
    this.cartMap = {}
    for (const it of last.items) {
      if (!it || !it.id || !(it.qty > 0)) continue
      const unit = it.unit || '件'
      const key = it.id + '|' + unit
      this.cartMap[key] = { key, id: it.id, name: it.name, spec: it.spec || '', unit, qty: it.qty, brand_key: String(it.brand_key || '') }
    }
    /* v765：上次报单里的商品，这一期可能正落在「不在报单日」的品牌里 ⇒ 先剔再进车。
       🔴 这一条不能省着"反正 setQty 会挡"：这里**根本不走 setQty**（直接建 cartMap），
          不剔就等于给了一个绕过闸门的后门 —— 填的时候进不去、一键带进来却能提交。 */
    const purged = this._bwPurgeCart()
    this.syncCart()
    this.applyQtyToRows()
    if (purged.n) {
      wx.showToast({
        title: '已带入 ' + this.data.cartCount + ' 项，跳过 ' + purged.n + ' 项（'
               + purged.brands.join('、') + '本期不可报）',
        icon: 'none', duration: 3000
      })
    } else {
      wx.showToast({ title: `已带入 ${last.count} 项 / ${last.qty} 件`, icon: 'none' })
    }
    track(EVENTS.SUBMIT, { action: 'apply_last_order', count: last.count, qty: last.qty })
  },

  /* ============ v227（2026-09-21）：**复制生成样单** ============
     需求（用户原话）：「报单人能否具备样单体验功能：在小程序中选择一个期次后，
     直接点击复制生成样单，然后切换到已开放的期次。如果样单内容需要修改，支持直接
     改单；如果无需修改，则可直接提交。」

     ⚠️ 实现的三个边界，缺一条这个功能就会"说谎"：
       ① **源** = 该门店在某个往期报过的单（含数量），取自**服务端**，不是本机快照。
          为什么不用现成的 `lastOrder`（`fs_last_cart_<storeId>`）：那是本机 Storage、
          只存"最近一次"，**换台手机就没了** —— 而报单人是拿自己手机干活的。
       ② **落点** = 当前选中的期次（提交时用的就是它）。所以"切到已开放的期次再提交"
          这个动作，复用的正是既有的「切期次保留已填数量」行为，**不需要新机制**。
       ③ **样单不落库**。它只是一份本地草稿。落库会造出"未开放期次的报单"，与
          「一店一期一单」「未在窗口内不许报」两条硬规则直接冲突（后端必 400）。
          ⇒ 生成样单**不发任何写请求**，只发一次读。

     ⚠️ 两个必须挡住的坑：
       · **撤回/驳回的单不能当源** —— `recall` 只是 `UPDATE status='recalled'`（行还在），
         拿它当样单 = 把"已作废的数量"再报一次，而用户以为是在沿用有效的单。
       · **同店同期可能有多条历史单**（v224「一店一期一单」之前的存量，生产实测存在：
         店 2220 在 period 9 就有 user 5 / user 2 两条）。取 **id 最大**那条 ——
         `/my` 已按 `ORDER BY id DESC` 返回，所以"首见即最新"。 */
  async genSample() {
    const store = this.data.store || {}
    if (!store.id) {
      /* 无门店 vs 没选门店是两句话 —— 前者要去找管理员，后者点一下选择器即可。
         判据用 `stores`（既有字段）而非 P0-1 的 `storeEmpty`：语义等价（后者就是
         `!stores.length`），但不把本轮代码挂到在途工作上；「一个字段两处判据」迟早分叉。 */
      wx.showToast({
        title: (this.data.stores || []).length ? '请先选择门店' : '你还没有被配置报单门店',
        icon: 'none'
      })
      return
    }
    wx.showLoading({ title: '读取往期单据…', mask: true })
    let recs = []
    try {
      // v227：按门店取全（一店一期一单 ⇒ 条数 == 该店报过的期次数，量很小）
      // v294：`store_kind` 必须一起传 —— 门店与本人仓的 id 可以撞号，
      // 只传 store_id 会把「本人仓 5」的往期单当成「门店 5」的样单（张冠李戴，且不报错）。
      const d = await request('/api/forecast-submissions/my?limit=100&store_id=' + store.id
        + '&store_kind=' + encodeURIComponent(store.kind || 'store'))
      recs = d.records || []
    } catch (e) {
      wx.hideLoading()
      wx.showToast({ title: e.message || '读取往期单据失败', icon: 'none' })
      return
    }
    wx.hideLoading()

    const seen = {}
    const srcs = []
    for (const r of recs) {
      const st = String(r.status || '')
      if (st === 'recalled' || st === 'rejected') continue   // 作废单不是有效源
      const pid = (r.period_id == null) ? 0 : r.period_id
      if (seen[pid]) continue                                // 已按 id DESC ⇒ 首见即最新
      seen[pid] = 1
      const items = (r.items || []).filter(it => it && it.product_id && Number(it.quantity) > 0)
      if (!items.length) continue
      srcs.push({
        pid,
        date: r.order_date || '',
        name: this._periodName(pid, r.order_date),
        count: items.length,
        qty: items.reduce((s, it) => s + Number(it.quantity || 0), 0),
        items: items
      })
    }
    if (!srcs.length) {
      wx.showToast({ title: '这个门店还没有可复制的往期单据', icon: 'none', duration: 2500 })
      return
    }
    /* ActionSheet 有两处硬限制：选项 ≤6 条、每条文本不宜过长。
       超出按"最新优先"截断 —— 报单人多半只想照上一期，不会翻到半年前。 */
    const MAX = 6
    const top = srcs.slice(0, MAX)
    const curId = String((this.data.period || {}).id)
    const labels = top.map(s => {
      let t = s.name + ' · ' + s.count + '项 ' + s.qty + '件'
      if (String(s.pid) === curId) t = '★ ' + t
      return t.length > 20 ? t.slice(0, 19) + '…' : t
    })
    if (srcs.length > MAX) labels.push('（更早的 ' + (srcs.length - MAX) + ' 期未列出）')
    wx.showActionSheet({
      itemList: labels,
      success: (res) => {
        const src = top[res.tapIndex]
        if (!src) return
        this._applySample(src)
      },
      fail: () => {}
    })
  },

  /* 期次号 → 可读名称。优先当前列表里的名字；源期次可能已关闭（不在 open 列表里），
     那时退回日期 —— 报单人不认识期次号，但认识"9月19日那期"。 */
  _periodName(pid, date) {
    const hit = (this.data.periods || []).find(p => String(p.id) === String(pid))
    if (hit && hit.name) return hit.name
    return date ? (date.slice(5) + ' 那期') : ('期次 #' + pid)
  },

  /* 把源单铺成样单（覆盖式）。有已填内容先确认 —— 一键清掉别人填了半天的东西，
     是这个页面上最容易造成实际损失的动作。 */
  _applySample(src) {
    if (!src) return
    const doIt = () => {
      this.cartMap = {}
      for (const it of src.items) {
        const unit = it.unit || '件'
        const key = it.product_id + '|' + unit
        this.cartMap[key] = {
          key, id: it.product_id,
          name: it.product_name || ('#' + it.product_id),
          spec: it.spec || '', unit, qty: Number(it.quantity) || 0,
          brand_key: String(it.brand_key || '')
        }
      }
      /* v765：样单/继续修改同样**绕过 setQty** ⇒ 同一道剔除，见 `_bwPurgeCart()`。
         与"越界预检"（下面的 `outside`）是**两件事**，不许合并：
           · outside  = 不在本期清单 → 提交时后端会自动跳过（`skipped_out_of_scope`）；
           · 本批剔除 = 在清单内、但该品牌今天不能报 → 前后端都会拒，必须当场剔。 */
      const purged = this._bwPurgeCart()
      this.syncCart()
      this.applyQtyToRows()
      /* 越界预检：**只在本期清单完整可见时**才下结论。两条前提缺一不可：
         ① 列表已全部加载（`products` 是分页的，只比第一页会把"还没翻到"误报成"不在清单"）；
         ② **没有生效的过滤/搜索**（v266 补）—— 过滤后 `products` 与 `total` 都只剩"筛过的"
            那一份，两者仍然相等 ⇒ 判据①照样成立，但下面的 `inScope` 只装得下筛选后可见的
            商品 ⇒ 凡是**被筛掉的**都会被误报成"不在本期清单"，而用户会照着这句提示去删
            本来该报的商品。这是**零报错的假阳性**，比不提示更危险。
         （补前遗留：只有 `kw` 时就已经有这个缺陷 —— 搜完再生成样单就会误报，一并修掉。） */
      const narrowed = !!(this.data.kw || this.data.brandSel || this.data.freqOn)
      const loadedAll = !narrowed
        && this.data.total > 0 && this.data.products.length >= this.data.total
      let outside = []
      if (loadedAll) {
        const inScope = {}
        for (const p of this.data.products) inScope[String(p.id)] = 1
        outside = src.items.filter(it => !inScope[String(it.product_id)])
      }
      const outTip = loadedAll
        ? (outside.length
            ? (outside.length + ' 项不在本期清单，提交时会被自动跳过')
            : '全部商品都在本期清单内')
        : '提交时不在本期清单的商品会自动跳过'
      /* v765：被品牌报单日挡住的那几项**必须留在回执条上**（不能只靠 toast）——
         toast 两秒就没了，而用户会盯着这行数去核对"为什么少了 3 项"、
         甚至直接提交一个已经少了货的单。 */
      const lockNote = purged.n
        ? ('；另有 ' + purged.n + ' 项因「' + purged.brands.join('、') + '」本期不在报单日，已跳过')
        : ''
      this.setData({
        sampleInfo: { name: src.name,
                      // 剔过之后以车里实际数量为准，不拿"源单数量"冒充（否则回执条自己说谎）
                      count: purged.n ? this.data.cartCount : src.count,
                      qty: purged.n ? this.data.cartQty : src.qty,
                      // v758：revise/sid 决定 wxml 用哪一句文案（"样单来自" vs "继续修改单号 N"）
                      revise: !!src.revise, sid: src.sid || 0,
                      outTip: outTip + lockNote, outOfScope: outside.length }
      })
      wx.showToast({
        title: src.revise
          ? ('已带回单号 ' + (src.sid || '') + '（' + this.data.cartCount + ' 项 / ' + this.data.cartQty + ' 件）')
          : ('已生成样单（' + this.data.cartCount + ' 项 / ' + this.data.cartQty + ' 件）'),
        icon: 'none', duration: purged.n ? 3200 : 2200
      })
      track(EVENTS.SUBMIT, {
        action: src.revise ? 'revise_recalled' : 'gen_sample',
        pid: src.pid, count: src.count, qty: src.qty
      })
    }
    if (this.data.cartCount) {
      wx.showModal({
        title: '覆盖当前已填内容？',
        content: '当前已填 ' + this.data.cartCount + ' 项 / ' + this.data.cartQty
               + ' 件，将被「' + src.name + '」的 ' + src.count + ' 项替换。',
        confirmText: '覆盖', cancelText: '取消', confirmColor: '#0f766e',
        success: (r) => { if (r.confirm) doIt() },
        fail: () => {}
      })
    } else {
      doIt()
    }
  },

  /* 收起样单说明条（内容仍在，只是不再占位） */
  dismissSample() {
    this.setData({ sampleInfo: null })
  },

  /* ============ v434：「我的预报提交」→ 复制某期到当前填报 ============
     与上面的「复制生成样单」(genSample) 是同一件事的两条入口：
       · genSample：在**填报页内**按当前门店挑往期（ActionSheet，源取自服务端）；
       · 本族：在**「我的提交」列表里**按期次点「复制」，源数据随页面带过来。
     两条最终都落到 `_applySample()`（同一份"铺样单 + 越界预检 + 覆盖确认 + 打点"实现）。 */

  /* 等「门店列表 + 商品清单」都就绪后再带入。两者都是 onShow 里的异步链、谁先到不定
     （缓存命中时又可能同步完成），故用**有界重试**收敛，而不是赌某个时序。
     最多 ~4s（16×250ms），超时明确提示、不静默吞掉。 */
  _maybeApplyPendingCopy(tries) {
    const p = this._pendingCopy
    if (!p) return
    const storesReady = (this.data.stores || []).length > 0
    const productsReady = this.data.products.length > 0 || this.data.periodEmpty
    if (!storesReady || !productsReady) {
      if ((tries || 0) < 16) {
        setTimeout(() => this._maybeApplyPendingCopy((tries || 0) + 1), 250)
      } else {
        this._pendingCopy = null
        wx.showToast({ title: '数据还没加载好，请稍后重试', icon: 'none' })
      }
      return
    }
    this._pendingCopy = null
    this._applyCopySample(p)
  },

  /* 把复制源落到当前填报。
     🔴 **门店对齐**：源单是「某门店某期次」的 ⇒ 必须回到**同一门店**，否则会把 A 店的货
        填进 B 店（且不报错）。找到就切（复用 `_switchStore`，自带 flush/串店防护/恢复购物车）；
        找不到（该门店已不在报单范围）就**明确拒绝**，绝不硬塞进当前门店。 */
  _applyCopySample(p) {
    if (!p) return
    /* v758：先对期次，再谈明细。
       `_applyPeriods` 已尽力把期次切到源单所在期；走到这里仍不一致 ⇒ 那个期次
       已经不在「可报期次」里（关闭/删除）⇒ **明确拒绝**。
       这就是「期次已关闭的撤回单不能继续修改」的唯一拦截点（服务端另有
       forecast_period_writable 硬锁兜底，前端这层只是为了给出人话的解释）。 */
    if (p.revise) {
      const curP = this.data.period || {}
      if (String(curP.id) !== String(p.period_id)) {
        wx.showModal({
          title: '无法继续修改',
          content: '这张单所在的期次（' + (p.name || '该期次') + '）已经关闭，不能再改动。'
            + '如果需要调整数量，请找主管在电脑上改单。',
          showCancel: false
        })
        return
      }
    }
    const items = (p.items || []).filter(it => it && Number(it.product_id) > 0 && Number(it.quantity) > 0)
    if (!items.length) { wx.showToast({ title: '这条单没有可复制的商品', icon: 'none' }); return }
    const sid = p.store_id, skd = p.store_kind || 'store'
    const i = (this.data.stores || []).findIndex(s =>
      String(s.id) === String(sid) && (s.kind || 'store') === skd)
    const cur = this.data.store || {}
    const same = String(cur.id) === String(sid) && (cur.kind || 'store') === skd
    if (i < 0 && !same) {
      wx.showModal({
        title: '无法带入',
        content: '这条单的门店（' + (p.store_name || '未知') + '）不在你当前的报单门店列表里。',
        showCancel: false
      })
      return
    }
    // 先切店、再带入：`_switchStore` 会恢复目标店的购物车，随后 `_applySample` 覆盖它
    // （若目标店本就有在填内容，`_applySample` 的「覆盖当前已填内容?」确认会拦一道）。
    if (i >= 0 && !same) this._switchStore(i)
    this._applySample({
      name: p.name || '历史单',
      count: items.length,
      qty: items.reduce((s, it) => s + Number(it.quantity || 0), 0),
      pid: p.period_id || 0,
      // v758：原样透传「这是改某一单」的标志 + 单号（文案要靠单号让用户对上号）
      revise: !!p.revise, sid: p.sid || 0,
      items: items,
    })
  },

  /* 把已填数量回填到已加载的商品行（带入上次 / 翻页 / 搜索后用） */
  applyQtyToRows() {
    const qm = this._qtyMap || {}
    const patch = {}
    this.data.products.forEach((p, i) => {
      const v = qm[p.id] || 0
      if (p.qty !== v) patch['products[' + i + '].qty'] = v
    })
    if (Object.keys(patch).length) this.setData(patch)
  },

  /* ══════════════════ v266（2026-09-27）：筛选面（品牌 + 我的常报）══════════════════
     用户需求原话：「商品太多了，能不能加个品牌选择」+「每期报单的商品基本一样，常报的
     能不能排在前面」。拍板结论：**都做成"过滤"**（用户回「1.过滤」），统计范围锚
     **本门店**（用户回「2.本门店」）。

     为什么是"过滤"而不是"置顶排序"：
       · 商品顺序是**铁律**（v215：小程序必须与 Web 端逐字同序，后端按模板行序返回）——
         前端一旦重排，"同一期在两个端看到不同的表"就会成为常态，而对账靠的就是这个表；
       · 过滤是**可逆、可退出**的：chip 一关，顺序立刻回到与 Web 端一致的全量。
     已端到端验证：过滤结果是全量的**同序子序列**（相对顺序逐项一致）。

     ⚠️ 三条必须同时成立，缺一条就有死锁或说谎（都在下面的代码里实现）：
       ① **不留死锁**：chip 不渲染时，它背后的筛选开关必须是关着的 —— 否则列表被一个
          **看不见的筛选**过滤着，用户没有任何 UI 能取消它（列表永远空、屏幕上找不到原因）。
          见 `_applyFacets` 的两条自洽修正。
       ② **不泄漏哨兵**：后端把"空品牌"编码成 `__blank__`（空串在 query 里与"不过滤"同形，
          直接下发会让「未分类」chip 一点就变成"显示全部"）。前端只认 `label`（传参用），
          显示一律走 `name`（`__blank__` → 「未分类」）。
       ③ **不说谎的空态**：筛选后为空 ≠ 本期没配清单。前者去掉条件就能看到东西，
          后者要去找管理员 —— 混在一起会把用户支使到错误的方向上。 */
  _brandNameOf(label) {
    if (label === '__blank__') return '未分类'
    const hit = (this.data.brandFacets || []).find(b => b.label === label)
    return (hit && hit.name) || label || ''
  },

  /* 空态里点名当前生效的条件 —— 用户看到"没有商品"时，最需要知道的是**哪一个条件**在起作用。 */
  _filterHint(kw) {
    const parts = []
    if (this.data.brandSel) parts.push('品牌「' + this._brandNameOf(this.data.brandSel) + '」')
    if (this.data.freqOn) parts.push('「我的常报」')
    if (kw) parts.push('关键词「' + kw + '」')
    return parts.length
      ? ('当前条件：' + parts.join(' ＋ '))
      : ''
  },

  /* 拉筛选面。判据 `期次|门店`（见 `_facetsKey` 注释）；`force=true` 供下拉刷新用。 */
  loadFacets(force) {
    const pid = (this.data.period || {}).id
    if (pid === undefined || pid === null || pid === '') return Promise.resolve()
    const sid = (this.data.store || {}).id || 0
    const key = String(pid) + '|' + String(sid)
    if (!force && this._facetsKey === key) return Promise.resolve()
    this._facetsKey = key            // 请求发出即占位，防同 key 重复发
    let q = '?period_id=' + pid
    if (sid) q += '&store_id=' + sid
    return request('/api/products/fill-facets' + q)
      .then(d => {
        // 竞态：响应回来时若已切走（期次/门店变了）就丢弃 —— 与 loadProducts 的 `_seq` 同理
        if (this._facetsKey !== key) return
        this._applyFacets(d)
      })
      .catch(e => {
        /* 拉不到就**降级为"没有筛选面"**：chips 不渲染，但搜索与报单照常可用。
           ⚠️ 失败必须清掉 `_facetsKey` —— 否则下次进页会因"已拉过"被短路，
              筛选面**永久**回不来（这正是本项目最忌的静默失效）。 */
        if (this._facetsKey === key) this._facetsKey = ''
        console.warn('[fill] loadFacets failed:', e && e.message)
      })
  },

  _applyFacets(d) {
    const raw = (d && d.brands) || []
    // 哨兵只活在**传参层**；显示层一律换成 `name`（见本段头注释 ②）
    const brands = raw.map(b => Object.assign({}, b, {
      name: (b.label === '__blank__' ? '未分类' : (b.label || ''))
    }))
    /* ⚠️ `frequent.count` **不显示**：后端返回的是"窗口内出现≥N次的商品数"，
       它**没有与本期清单求交** ⇒ 与点开后的实际条数不一致（会显示"常报 12"，点开却只有 9）。
       品牌 chip 的 `count` 与点开后的 total **逐字一致**（已实测：蒙牛低温 73 = 73），
       所以那个可以显示。R8：宁可不显示数字，也不显示一个会变的数字。 */
    const freqReady = !!(d && d.frequent && d.frequent.ready)
    let brandSel = this.data.brandSel
    let freqOn = this.data.freqOn
    let dirty = false
    /* ① 品牌自洽：选中的品牌必须仍在**本次**筛选面里。换期次后旧品牌可能整条都不存在
       （如上一期有「友芝友」、本期没有）—— 此时后端按未知品牌返回明确空集（`1=0`），
       而那个 chip 已经不在屏幕上 ⇒ 用户没有任何 UI 能取消它（列表永远空 + 找不到原因）。 */
    if (brandSel && !brands.some(b => b.label === brandSel)) { brandSel = ''; dirty = true }
    /* ② 常报自洽：同一条铁律 —— `ready=false` 时 chip 不渲染，开关就必须是关的。
       （换期次 / 切门店后新门店数据不足，就会走到这一支。） */
    if (freqOn && !freqReady) { freqOn = false; dirty = true }
    const patch = { brandFacets: brands, freqReady, brandSel, freqOn }
    // 筛选面变了 ⇒ 上一次"筛选后为空"的结论作废，必须由重拉后的结果重新下
    if (dirty) patch.filterEmpty = false
    this.setData(patch)
    // 筛选被强制改过 ⇒ 列表内容与屏幕上的筛选状态已不一致，必须重拉
    if (dirty) this.loadProducts(this.data.kw, false)
  },

  /* 点品牌 chip：**再点一次 = 取消**（回全部）。这是 chip 的通用语义，也省掉了
     一个"清除"按钮在小屏上占的位置。 */
  pickBrand(e) {
    const label = (e.currentTarget.dataset.label || '')
    this.setData({
      brandSel: (this.data.brandSel === label) ? '' : label,
      filterEmpty: false, scanRes: null
    })
    this.loadProducts(this.data.kw, false)
  },

  toggleFreq() {
    // 防御：chip 不渲染时不该被触发，但真机上事件仍可能命中（见 `_applyFacets` ①②）
    if (!this.data.freqReady) return
    this.setData({ freqOn: !this.data.freqOn, filterEmpty: false, scanRes: null })
    this.loadProducts(this.data.kw, false)
  },

  /* 空态上的出口：一次点击回到"能看到全部商品"的状态。
     为什么把关键词也一起清掉 —— 用户点的是"清除筛选条件"，而空态只告诉他"没有商品"；
     若只清品牌/常报而留下关键词，很可能点完仍是空 ⇒ 一次"看起来没生效"的点击，
     比一开始就不给这个按钮更糟。 */
  clearFilters() {
    if (this._searchTimer) clearTimeout(this._searchTimer)
    this._lastKw = ''
    this.setData({ brandSel: '', freqOn: false, kw: '', filterEmpty: false, filterHint: '', scanRes: null })
    /* v421：**返回 Promise**（原来丢弃返回值）。v420 的定位链靠 `setTimeout(600ms)` 猜
       "网络回没回"，猜早了就查不到、退化成一个"自己找"的提示 —— 那正是用户报的故障。
       现在调用方 `await` 它，等这次重铺真的落地（`products` 已换、`_prodIndex` 已重建）
       再往下走，时序不再靠猜。既有调用方忽略返回值，行为不变。 */
    return this.loadProducts('', false)
  },

  /* v215（2026-09-20）：**按期次**拉取商品 —— 数据源从「商品档案」换成「本期报单清单」。
     用户拍板：「报单商品的判定基准不是商品档案（档案里很多赠品不需要报单），
     应该以每一期次内实际包含哪些商品作为基准」，且要求「Web 端某期有几个商品，
     小程序就展示几个，排列顺序也必须完全一致」。
     ⇒ 后端按模板行序（`sort_no`，与 Web 端逐字同构）返回，前端**原样渲染、不再排序**。
     - keyword 为空：本期清单全量铺开，分页返回
     - keyword 非空：在**本期清单内**做过滤定位（只过滤、不改序，与 Excel 筛选同体验）
     - append=true 时追加到已有列表末尾（滚动加载）
     原「按 is_active 商品档案全量铺开」的口径已废弃（实测某期 Web 端 154 / 小程序 285）。 */
  /* ══════════════════ v765（2026-11-04）：品牌报单日窗口 ══════════════════════
     需求（用户原话）：「当某期次不属于某品牌的报单日时，该品牌商品可选择隐藏或展示但
     禁止提交，并提示『该商品可报单时间为每周X、Y，本期不可提报』；同时在填报页顶部横幅
     汇总展示本期可报单品牌提醒。」老板拍板：**展示但禁用**（不隐藏）。

     三条实现纪律（缺一条这个功能就会"说谎"）：
       ① **判定只在后端**。星期与期次的映射不是"今天星期几"这么简单：期次是 2 天一期、
          星期是 7 天一循环，两者互质 ⇒ 某个品牌配「周一、四」时是**每 14 天命中 2 期**，
          不是每周两次。这套算法已在 `domain/brand_order_window.py` 过 71 项断言，
          小程序再算一遍就是第二份实现（本项目为"两份实现"付过多轮学费）。
       ② **行级只认服务端下发的 `orderable === false`**。字段缺失（老后端 / 判定异常）
          ⇒ 按可报处理，与后端 fail-safe 同向：误判成"不能报"的代价是全员报不了单。
       ③ **所有写入口一起挡**。`setQty` 只是其中之一：`applyLastOrder`（一键带入上次）、
          `_applySample`（样单 / 继续修改）、离线草稿补传都是**绕过 setQty** 的第二条写入口。
          只挡 setQty 的后果是"填不进去、但带上来的却提交了"，且零报错。 */

  /* 按 pid 拉一次（同期次不重复请求；失败清 key 以便下次重试） */
  loadBrandWindows(pid) {
    const p = (pid === undefined || pid === null || pid === '') ? '' : String(pid)
    if (!p) {
      // 没期次 ⇒ 一定没有任何限制（判定依赖期次的报单截止日）
      this._bwPid = ''
      if (this.data.bwBanner || Object.keys(this.data.bwBrands || {}).length) {
        this.setData({ bwBrands: {}, bwBanner: '' })
      }
      return Promise.resolve()
    }
    if (this._bwPid === p) return Promise.resolve()
    this._bwPid = p
    return request('/api/forecast/brand-window?period_id=' + p)
      .then(d => {
        if (this._bwPid !== p) return          // 竞态：回来时已切走（与 loadProducts 的 _seq 同理）
        const brands = {}
        for (const k of Object.keys((d && d.brands) || {})) {
          const b = (d.brands || {})[k] || {}
          brands[k] = {
            orderable: b.orderable !== false,
            cn: String(b.weekdays_label || ''),
            tip: String(b.tip || ''),
            /* v765d：拦截弹窗整句由后端拼（品牌+星期+具体日期三样都在里面）。
               前端自己拼过一次「品牌：周X 才能报单」，那是**第二份口径**，
               日期一加必然漂（谁拼谁负责，两处拼必有两套标点与措辞）。 */
            lock_msg: String(b.lock_msg || '')
          }
        }
        /* v772：横幅整句由后端按**本期预报清单**给（没配规则的品牌已算进去），
           前端只渲染、不拼品牌名、不补兜底句、不展开明细。 */
        this.setData({
          bwBrands: brands,
          bwBanner: String((d && d.banner) || '')
        })
        /* v842：品牌判据到位 ⇒ 补跑一次清理。上一单里落在**未加载页**的不可报品牌，
           行级判据（只认已铺开的行）够不着；这里用刚拿到的 bwBrands 按品牌键补剔。
           清掉同期次标记，让 `_bwPurgeCartOnLoad` 真的执行（它内部按 pid 短路）。
           🔴 两个接口谁先回来都不漏：商品先回 ⇒ 第一次用行级、这次用品牌级；
              品牌先回 ⇒ 这次就按品牌剔干净，商品回来那次自然剔不到。 */
        this._bwPurgePid = ''
        this._bwPurgeCartOnLoad(p)
      })
      .catch(e => {
        /* 🔴 静默降级，且**不阻塞报单**：这是装饰性信息（与 pending / avg-target 同族）。
           但要清掉 `_bwPid` —— 否则一次网络抖动会让本期次永久停在"没有限制"上。 */
        this._bwPid = ''
        console.warn('[fill] 品牌报单日拉取失败（按全放行）:', e && e.message)
      })
  },

  /* 行内短标签：`周一、四可报`。取不到（还没拉到 / 没配）⇒ 空串，模板退到通用句。 */
  _bwShort(item) {
    const k = String((item && item.brand_key) || '')
    const b = (this.data.bwBrands || {})[k]
    return (b && b.cn) || String((item && item.lock_cn) || '')
  },

  /* 统一拦截句（setQty / 扫码 / 提交前共用一处文案，三处各拼一句必然漂） */
  _bwMsg(item) {
    const b = (this.data.bwBrands || {})[String((item && item.brand_key) || '')] || {}
    /* v765d：后端已给整句「简爱 只能在每周一、四报单，请在11月5日（周四）填报」，
       直接用；取不到（老后端 / 接口失败）才退到下面这句兜底 —— 兜底**不带日期**，
       因为前端没有星期表，硬算出来的日期是第三种口径。 */
    if (b.lock_msg) return b.lock_msg
    const cn = this._bwShort(item)
    const brand = String((item && item.brand) || '').trim()
    return (brand ? brand + '：' : '') + (cn ? cn + ' 才能报单' : '本期不可提报')
  },

  /* v765d：**填了不可报的商品 → 弹窗**（原来只是一条 2.6s 的 toast）。
     用户原话：「如果用户没看到这个提示，还是去填报不能提报的商品，给一个弹窗提示：
     本期不可报，请在某某日填报」。toast 消失太快，页面顶部那条横幅又在滚动区之外
     —— 用户在小键盘弹起、列表滚到一半时根本看不到它。

     🔴 必须节流：`+` 连点、手输「123」都会连发多次 `setQty`，而 `wx.showModal`
        是**串行排队**的 —— 不节流会连弹 3~4 个一模一样的窗，用户只能一个个点掉。
         按**品牌**节流（不是按商品）：同品牌下不同商品说的是同一句限制。 */
  _bwLock(item, msg) {
    const k = String((item && item.brand_key) || (item && item.brand) || '')
    const now = Date.now()
    if (this._bwLockKey === k && now - (this._bwLockAt || 0) < 4000) return
    this._bwLockKey = k
    this._bwLockAt = now
    wx.showModal({
      title: '本期不可提报',
      content: msg || '这个商品本期不可提报',
      showCancel: false,
      confirmText: '知道了',
      confirmColor: '#0f766e'
    })
  },

  /* 一键带入 / 样单 / 草稿恢复的**清车后体检**：
     把"本期不该报的品牌"从车里剔掉，并返回被剔的品牌名（供 toast 点名）。
     🔴 静默剔除＝丢数：用户填了 23 行，进去只剩 20 行而不说，比报错更糟。 */
  _bwPurgeCart() {
    const blocked = {}
    let n = 0
    const bw = this.data.bwBrands || {}
    for (const k of Object.keys(this.cartMap || {})) {
      const c = this.cartMap[k]
      if (!c) continue
      /* v842：**品牌级判据优先**。购物车项自带 `brand_key` ⇒ 不依赖商品是否铺开。
         🔴 判据仍是服务端 `bwBrands`（唯一实现，见 loadBrandWindows），前端只做映射，
            不在本地推星期 —— 否则又多一份会漂的口径。
         🔴 只认 `orderable === false`：字段缺失（品牌没配规则 / 窗口还没回来）按可报，
            与 setQty / 行内禁用同一把尺子。 */
      const bk = String(c.brand_key || '')
      const b = bk ? bw[bk] : null
      let locked = !!(b && b.orderable === false)
      let brand = String(c.brand || bk || '未分类')
      /* 行级兜底：历史购物车项没有 brand_key、或品牌窗口比商品清单晚回来时，
         仍用服务端下发的行级 `orderable` 兜住（原 v841 判据，一字不改）。 */
      const i = (this._prodIndex || {})[String(c.id)]
      const p = i === undefined ? null : this.data.products[i]
      if (!locked && p && p.orderable === false) {
        locked = true
        brand = String(p.brand || brand)
      }
      if (!locked) continue
      blocked[brand] = 1
      delete this.cartMap[k]
      n++
    }
    return { n: n, brands: Object.keys(blocked) }
  },

  /* v841（2026-11-09）：**恢复购物车之后的自动清零**（老板要求的主体功能）。
     业务事故：新希望只每周一、五可下单，11/10 那期本不该报，但系统把上期数量自动
     带了出来（`restoreCart` 的键只按门店、不含期次，跨期沿用是有意的），于是
     「带出来了 → 删不掉 → 提交被拦」三方互锁，最后只能整车清空重填。

     🔴 挂钩点必须在 `_prodIndex` 重建**之后**。`restoreCart()` 在 onShow 就跑
        （408 行），那时商品清单还没铺开、`_prodIndex` 是空的 ⇒ `_bwPurgeCart()` 里
        「查不到索引就放行」会空跑一次、返回 0 项 —— 看起来做了其实没做（假绿）。
     两个入口都要调：
       · `loadProducts` 首次全量铺开后（冷启动 / 切期次）；
       · `syncProductsForPeriod` 的"已铺过"短路分支（切店后恢复购物车，不重拉商品）。
     同期次只跑一次（`_bwPurgePid`）：清完立即落盘，下次进来车里已经没有这些项，
        不必每次 onShow 都扫一遍。而 `restoreCart()` 会把这个标记清空 —— 那是
        "整车被换掉"的信号（切店 / 网络恢复），必须重判。
     🔴 只清「品牌本期不可报」这一类（行级 `orderable === false`，与 `setQty`、
        提交闸门**同一把尺子**，都是服务端下发的同一个字段）。
        **不清**「不在本期清单」的商品：恢复购物车时清单可能还没导完，误清就是丢数
        （`fill.js:754` 已有口径：清单外的交给后端剔除并逐项说明）。 */
  _bwPurgeCartOnLoad(pid) {
    const p = (pid === undefined || pid === null || pid === '') ? '' : String(pid)
    if (!p) return
    if (this._bwPurgePid === p) return
    if (!Object.keys(this.cartMap || {}).length) return
    this._bwPurgePid = p
    const purged = this._bwPurgeCart()
    if (!purged.n) return
    this.syncCart()
    this.applyQtyToRows()
    /* 🔴 必须点名：静默少几行数量，用户会以为系统吃单了（`_bwPurgeCart` 头注释的纪律）。 */
    wx.showToast({
      title: '已清零 ' + purged.n + ' 项（' + purged.brands.join('、') + '本期不可报）',
      icon: 'none', duration: 3000
    })
  },

  /* v841：提交前那 N 项「本期不可报」的**一键移除**（老板要求的第 3 层兜底）。
     为什么不能只把文案改成"可以删了"、然后靠 `setQty` 让用户自己删：车里有一部分商品
     **根本不在已加载的页里**（分页 30 条/页）。`bwBad` 判得到它们 —— 判据是 `_prodIndex`，
     而那是由「已铺开的行」建的 —— 但用户滚到列表里翻不到那一行，手动删无从下手
     （`_bwPurgeCart` 头注释里写明的那个盲区，代码 2618 行也承认过）。
     🔴 剔完**不自动提交**：让用户自己再按一次。两个理由 ——
        ① 剔掉之后车里可能一件不剩，自动提交只会换来一句"还没填数量"；
        ② 用户有权先看一眼剩下的是什么，再决定要不要报。 */
  _bwPurgeAtSubmit(keys) {
    let n = 0
    for (const k of keys || []) {
      if (this.cartMap[k]) { delete this.cartMap[k]; n++ }
    }
    if (!n) return
    this.syncCart()
    this.applyQtyToRows()
    wx.showToast({ title: '已移除 ' + n + ' 项，请确认后再次提交', icon: 'none', duration: 3000 })
  },

  async loadProducts(keyword, append) {
    // F3 修复：请求序号，响应返回时若已不是最新请求则丢弃，避免竞态覆盖
    const seq = (this._seq = (this._seq || 0) + 1)
    const offset = append ? this.data.products.length : 0
    // P2-2: 首屏/重搜进入加载态（商品区此时为空，避免误显空态）
    if (!append && !this.data.products.length) this.setData({ initialLoading: true, loadError: '' })
    try {
      let q = `?limit=${this.data.pageSize}&offset=${offset}`
      // 🔴 期次号**必须**带上：不带时后端回退旧口径（商品档案全量铺开），
      //    那正是「Web 端 154 个、小程序 285 个」的成因。
      const pid = (this.data.period || {}).id
      if (pid !== undefined && pid !== null && pid !== '') q += `&period_id=${pid}`
      /* v765：与商品**同一期次**拉一次品牌窗口（横幅/短标签用）。
         为什么挂在这里而不是 onShow：期次一变就要重拉，而 `loadProducts` 正是
         「期次已落地」之后唯一必走的那一步；同期次由 `_bwPid` 短路，翻页不重复请求。
         ⚠️ 与 `loadProducts` **不 await**：横幅是装饰信息，等它就是让报单慢一拍。 */
      this.loadBrandWindows(pid)
      if (keyword) q += `&q=${encodeURIComponent(keyword)}`
      /* v266：筛选参数（品牌 / 我的常报）—— 与 `q` 同属**过滤**语义，三者 AND 叠加：
         · `brand` 必须 encodeURIComponent：品牌名含中文，哨兵 `__blank__` 也在其中；
         · `store_id` **只在常报开着时**才带 —— 常报按**门店**统计，后端也只在该分支读它
           （不带时后端 `_store_or_zero` 会归 0 ⇒ 返回明确空集，而不是静默全量）。
         🔴 这里绝不改 `limit`/`offset` 以外的任何东西，也绝不本地排序：顺序由后端按
            模板行序（`sort_no`）给出，过滤只是"少给几行"，不是"换一个顺序"。 */
      const brandSel = this.data.brandSel || ''
      if (brandSel) q += `&brand=${encodeURIComponent(brandSel)}`
      if (this.data.freqOn) {
        q += '&frequent=1'
        const sid = (this.data.store || {}).id
        if (sid) q += `&store_id=${sid}`
      }
      const d = await request('/api/products/fill-search' + q)
      if (seq !== this._seq) return
      const qm = this._qtyMap || {}
      /* v370：**每次重铺都重算**「库存 · 日均」整段文案（含分页追加）。
         🔴 必须在数据构造时算，不能事后 patch 数组 —— `my_stock` 是后端按**本人仓**
         算的，换账号 / 换仓范围后旧文案会留在界面上，零报错地显示着别人的库存。 */
      const hasMyWh = (d.my_warehouses || []).length > 0
      /* v760：名称的「截断 / 展开 / 命中高亮」三件事都必须在**这里**重算，
         与 v370 的 metaText 同一条纪律：换账号、换关键词后旧文案若留在界面上，
         会零报错地显示着错的内容（这里表现为"搜新词、高亮还停在旧词"）。 */
      const _kw = String(keyword || '').trim()
      const _open = this._nmOpenSet()
      const list = (d.items || []).map(it => Object.assign({}, it, {
        qty: qm[it.id] || 0,
        // hasMyWh 仍下发：`_metaText()` 口径保留着（`库存/日均` 这一行 v760 起不渲染）
        metaText: this._metaText(it, hasMyWh),
        // v760：条码原样下发（空串 = 真的没有 ⇒ 模板整节点不渲染，不拿 0 冒充）
        barcode: String(it.barcode || '').trim(),
        nameSegs: this._nameSegs(it.name, _kw),
        nameMore: this._nameMore(it.name),
        // 搜索态一律展开：命中词常落在被截掉的后半段，不展开等于没高亮
        nmOpen: !!_kw || _open.has(String(it.id))
      }))
      const total = typeof d.total === 'number' ? d.total : list.length
      const products = append ? this.data.products.concat(list) : list
      // P1-2: 重建 id->下标索引（供 setQty/_syncRow O(1) 定位）
      const idx = {}
      products.forEach((p, i) => { idx[String(p.id)] = i })
      this._prodIndex = idx
      const patch = {
        products,
        total,
        hasMore: products.length < total,
        loadingMore: false,
        initialLoading: false,
        loadError: '',
        listScope: d.scope || '',
        // v370：本人仓口径 + 销量新鲜度（都只增键，旧字段语义不变）
        hasMyWh: hasMyWh,
        salesFresh: this._freshText(d.sales_freshness)
      }
      /* 空态现在有**三种互斥成因**，各自的可行动作完全不同，绝不能用同一句话糊过去：
           · 筛选后为空  → 去掉某个条件即可，用户自己就能解决；
           · 搜索词没匹配 → 换个词即可；
           · 本期没配清单 → 只有管理员能解决（要引导他去转发提示）。
         v266 补的是第一类：在此之前它与第二类共用一句「本期没有匹配『kw』的商品」，
         而**筛选**（品牌/常报）造成的空**根本没有对应文案** —— 列表空着、搜索框也空着、
         屏幕上没有任何东西解释为什么（这正是"看起来坏了"的典型现场）。
         ⚠️ `periodEmpty` 只在「无关键词 **且** 无筛选的首屏」下结论：三个条件缺一，
            结论都会说谎（把"筛选太窄"说成"本期没配清单" = 把用户支使去找管理员）。 */
      const filtered = !!(brandSel || this.data.freqOn)
      if (!append) {
        patch.filterEmpty = (!list.length && filtered)
        // 不成对清掉会留下上一条空态的"是哪个条件挡住了"，下次空态换个条件时会指错人
        patch.filterHint = patch.filterEmpty ? this._filterHint(keyword) : ''
        if (!keyword && !filtered) patch.periodEmpty = (!list.length && d.scope === 'period')
      }
      this.setData(patch)
      /* v841：商品清单铺开、`_prodIndex` 重建**之后**才谈得上判定 —— 见
         `_bwPurgeCartOnLoad()` 的头注释（为什么不能挂在 `restoreCart` 里）。
         只在首屏/重铺（`!append`）跑：翻页时 products 是累积的，不需要重扫。 */
      if (!append) this._bwPurgeCartOnLoad(pid)
      // v264c：商品铺开后拉一次均单目标（按期次缓存，翻页/搜索不重复请求），
      //   再贴到刚渲染的行上 —— 「目标先到 / 商品先到」两种时序都能收敛。
      this.loadAvgTargets(pid)
      this.applyAvgToRows()
      /* v761：返回**这次重铺到底成没成**。扫码链路必须知道 —— 请求失败时 `products`
         还是上一次的旧列表，若照旧往下比对，会把"网络失败"说成"这个条码不在本期清单里"
         （一个看起来很有说服力的假结论）。既有调用方一律忽略返回值，行为不变。 */
      return true
    } catch (e) {
      // v215：首屏失败要让「已按本期铺开」的标记失效，否则重进页面时
      // `syncProductsForPeriod` 会认为"铺过了"而不再重试 ⇒ 一直空列表。
      if (!append) this._loadedPeriodId = ''
      this.setData({ loadingMore: false, initialLoading: false })
      // P2-5: 首屏商品加载失败给错误视图（可重试），翻页失败仅 toast 不打扰
      if (!this.data.products.length) {
        this.setData({ loadError: e.message || '商品加载失败' })
      } else {
        wx.showToast({ title: e.message || '加载失败', icon: 'none' })
      }
      return false
    }
  },

  /* P2-5: 错误视图「点此重试」 */
  reloadProducts() {
    this.setData({ loadError: '' })
    this.loadProducts('', false)
  },

  /* ══════════════════ v264c（2026-09-24）：均单目标提示 ══════════════════════
     用户需求原话：「报单行要能看到均单目标，浅色提示，不要抢眼」+「低于目标时提交前
     弹一次确认」。数据全部来自后端 `/api/product-targets/avg-target`。

     · 为什么**整期一次取**、不按当前页商品取：商品是按 pageSize=30 滚动分页铺开的，
       按页取会让「翻到第二页才发现没提示」，且每翻一页多发一次请求。整期一次拿全，
       翻页零等待（本期清单量与 Web 端一致，实测一两百条，一次响应可接受）。
     · 为什么**不做本地换算**：均单 =（月目标 − 已达成）÷ 剩余可报期次，还要折成
       填单单位 —— 这套口径只由后端算，小程序再算一遍就是第二份实现。
     · 失败**静默**（不弹错、不阻塞报单）：提示是增益列，报单才是主功能。 */
  loadAvgTargets(pid) {
    const p = pid === undefined || pid === null || pid === '' ? '' : String(pid)
    if (!p) return Promise.resolve()
    if (this._avgPid === p) return Promise.resolve()   // 同一期次已拉过
    this._avgPid = p
    return request('/api/product-targets/avg-target?period_id=' + p)
      .then(d => {
        // ⚠️ `items` 的键是 JSON 序列化后的**字符串**商品 id（后端是 int 键）。
        //    这里统一 `.map(String)` 存，取值端也一律 `String(p.id)` —— 两边同一种键型，
        //    否则会出现「本地测试命中、真机恒取不到」的静默空提示。
        const src = (d && d.items) || {}
        const m = {}
        Object.keys(src).forEach(k => { m[String(k)] = src[k] })
        this._avgMap = m
        // 🔴 数据与"它属于哪一期"必须**绑定存**：切期次后商品会重拉，而 `applyAvgToRows`
        //    是异步触发的 —— 只存 map、不存 pid，就会出现"拿上一期的目标贴到本期的行上"
        //    这种零报错的错贴（本项目最忌的一类）。
        this._avgMapPid = p
        /* v330+1：服务端给的「我是不是本期目标承接人」。
           🔴 **只有明确的 false 才算非承接人** —— 老版本后端不返回这个字段（undefined）时
              保持原行为（照常提醒）。绝不能因为字段缺失就把提醒静默关掉（同族铁律「降级即抹掉」）。
           为什么需要它：均单是「(月目标 − 已达成) ÷ 剩余可报期次」的**整期全量**口径，
           不按人过滤 ⇒ 分销商这类**没有目标的人**也会拿到同一个团队参考值，却被提示
           「有 1 个有目标的商品还没填」= 拿别人的目标、以"你的目标"的口吻对他说话。 */
        this._avgHolder = (d && d.is_holder === false) ? false : true
        this.applyAvgToRows()
      })
      .catch(() => { this._avgPid = '' })   // 失败不记缓存：下次进页/切期次可重试
  },

  /* 把均单目标贴到**已渲染的行**上（只增 `avgText` / `avgNum` 两个字段，幂等）。
     幂等很重要：本方法会被「商品到」与「目标到」两个异步分支各调一次，谁先到都成立。 */
  applyAvgToRows() {
    if (!this.data.products.length) return
    // 🔴 期次校验：`_avgMap` 可能属于**上一期**（用户刚切了期次、新请求还没回来）。
    //    不校验就会把上一期的目标贴到本期的行上，而且不会报错。
    const curPid = String((this.data.period || {}).id === undefined ? '' : (this.data.period || {}).id)
    if (!curPid || String(this._avgMapPid || '') !== curPid) return
    const m = this._avgMap || {}
    const patch = {}
    this.data.products.forEach((p, i) => {
      const it = m[String(p.id)]
      const txt = this._avgText(it, p.unit)
      if (p.avgText !== txt) patch['products[' + i + '].avgText'] = txt
      /* v298：本方法**只负责显示**。`avgNum`（行内数值）继续贴，供调试与后续使用，
         但**不再**兼作「提交前比对」的基准 —— 那件事已归 `_avgTargets()`（整期全量）。
         留在这里会造成两份基准，而两份基准迟早会分叉。 */
      const av = this._avgNum(it, p.unit)
      if (p.avgNum !== av) patch['products[' + i + '].avgNum'] = av
    })
    if (Object.keys(patch).length) this.setData(patch)
  },

  /* 均单目标的**数值**（行内单位口径）。取不到 = 0（= 不比、不提示）——**绝不用 0 冒充**：
     0 在这里的语义是"没有可比的基准"，不是"目标为零"。 */
  _avgNum(it, unit) {
    if (!it || !unit) return 0
    const fl = it.flags || {}
    if (fl.no_target || fl.no_convert || fl.no_window || fl.done) return 0
    const pu = it.avg_per_unit || it.per_unit || {}
    const v = pu[unit]
    if (v === undefined || v === null) return 0
    const n = Number(v)
    return n > 0 ? n : 0
  },

  /* 均单目标的**展示文案**。取不到一律返回空串 ⇒ 模板不渲染（R8：无目标不显示，
     不拿 0 冒充、也不说"无法计算"这种让人焦虑的话）。
     唯一的例外是 `done`（本期已达标）：它不是"没有数据"，而是一句**准确**的结论。 */
  _avgText(it, unit) {
    if (!it || !unit) return ''
    const fl = it.flags || {}
    if (fl.done) return '本期已达标'
    const n = this._avgNum(it, unit)
    if (!n) return ''
    return '均单目标 ' + this._numText(n) + ' ' + unit
  },

  /* 数量文案：整数不带小数点，小数最多 3 位（与 Web 端 `boxesOf` 同精度 —— 1 箱 = 8 包
     这类换算经常不是整数，直接 toFixed 会满屏 .0）。 */
  _numText(v) {
    const n = Number(v) || 0
    return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000)
  },

  /* v298（2026-09-27）：本期**有均单目标**的商品 -> { target, unit, name }，**整期全量**。
     数据源 = `_avgMap`（`/avg-target` 不带 product_ids 时的全量返回），**不是**已渲染的行 ——
     这样判据与"用户滚到第几行"无关（旧实现在这点上是错的，见文件头 `_avgNums` 那段注释）。
     返回 null = 期次对不上（目标还没回来 / 属于上一期）⇒ 调用方**一律不提示**，
     绝不拿上一期的目标判本期的未达标（那是零报错的错报）。
     ⚠️ 目标值仍一律走 `_avgNum()`：no_target / no_convert / no_window / done 四类**不计** ⇒
        「没设目标」「本期已达标」「缺单位换算」「已无到货窗口」都不会进这张表，
        提示条数天然有界（生产实测 2026-09：本期清单 154 个商品里只有 3 个设了月目标）。 */
  _avgTargets() {
    const m = this._avgMap
    if (!m) return null
    const curPid = String((this.data.period || {}).id === undefined ? '' : (this.data.period || {}).id)
    if (!curPid || String(this._avgMapPid || '') !== curPid) return null
    const out = {}
    Object.keys(m).forEach(pid => {
      const it = m[pid]
      const unit = this._unitOf(pid, it)
      const t = this._avgNum(it, unit)
      if (!(t > 0)) return                      // 与 `_avgText` 同一条判据：取不到 = 不计
      out[pid] = { target: t, unit, name: this._nameOf(pid, it) }
    })
    return out
  },

  /* 取「用户实际看到的那个单位」：优先已加载的商品行（= 输入框里的单位，与行上那条
     「均单目标 N」**同一个来源** —— D20「两把尺子」就靠它守住）；该行还没滚到时，退回
     后端给的报单单位（`avg-target` 的 `item.unit`，`order_unit` 优先，与 `fill-search` 同源）。 */
  _unitOf(pid, it) {
    const row = this._rowOf(pid)
    return (row && row.unit) || (it && it.unit) || ''
  },
  /* 名字优先取**用户看得见的那一行**；行还没滚到时用后端 `product_name`
     （= 老板在「商品目标」页建目标时用的那个名字，比档案名更贴近他的认知）。 */
  _nameOf(pid, it) {
    const row = this._rowOf(pid)
    if (row && row.name) return row.name
    return (it && it.product_name) || ''
  },
  /* 已加载的商品行（还没滚到 ⇒ null）。`_prodIndex` = id -> products 下标的 O(1) 索引 */
  _rowOf(pid) {
    const i = (this._prodIndex || {})[String(pid)]
    return (i === undefined) ? null : (this.data.products[i] || null)
  },

  /* 提交前提醒的清单：**本期有目标、但没填够**的商品 ——「未达标」是唯一判据。
     🔴 v298 修的两个不一致（病根都在这里）：
       ① **完全未填（空值）也要提示**。原实现遍历 `this.data.cart`，而 `cartMap` **只装
          qty>0 的商品**（`setQty()` 里 `qty<=0` 直接 `delete`；`applyLastOrder()` 还显式
          跳过 `!(it.qty>0)`）⇒「一个字没填」的商品**在结构上就进不了这个循环**，于是
          同一个字段出现两种行为：填了但没够 → 弹提醒；完全没填 → 一句话都没有。
          用户原话：「使字段为空时也能触发明确的提示，并保证两种情况（填了未达标、
          完全未填）的提示行为一致且符合预期。」
          ⇒ 现在按**目标表**遍历，cart 只用来查已填数量，**查不到的一律按 0 算**。
       ② 基准从「已渲染的行」换成「整期全量」（见 `_avgTargets()`）。
     ⚠️「未填」与「填了但不够」**成因不同、该做的事也不同**（一个可能漏了、一个是要不要加），
        所以每条都带 `empty`，由 `_doSubmit()` 分叉文案 —— 但**判据是同一个**（`q < target`），
        两者走同一条弹窗、同样"只提醒不阻拦"，这就是"提示行为一致"。
     ⚠️ `unit` 取目标侧单位（与行上那条提示同源）；`qty` 是行内单位口径的已填数。 */
  _lowList() {
    const basis = this._avgTargets()
    const out = []
    if (!basis) return out
    // 已填数量：cart 只装 qty>0 ⇒ **没出现在 cart 里的商品 = 完全未填 = 0**
    const qtyOf = {}
    this.data.cart.forEach(c => { qtyOf[String(c.id)] = Number(c.qty) || 0 })
    Object.keys(basis).forEach(pid => {
      const b = basis[pid]
      const q = qtyOf[pid] === undefined ? 0 : qtyOf[pid]
      if (q < b.target) {
        out.push({
          id: Number(pid), name: b.name, unit: b.unit,
          qty: q, target: b.target, empty: !(q > 0)
        })
      }
    })
    /* 「完全未填」排前面 —— 那更可能是"漏了"，比"报少了"更该先看。
       ⚠️ 这个 sort **只作用于 `out`**（本方法算出来的提醒清单，一个派生的一次性数组），
          **绝不碰 `this.data.products`**：商品顺序是后端契约（v215：小程序必须与 Web 端
          逐字同序），这个页面上任何地方都不得重排商品列表。 */
    out.sort((a, b) => (a.empty === b.empty ? 0 : (a.empty ? -1 : 1)))
    return out
  },

  /* 搜索：对已铺开列表做过滤定位（防抖）
     最小触发长度：纯数字 3 位（后 4 位条码常见，2 位命中过多无意义）、其它 2 字符；
     未达阈值不请求，只有从"有效搜索"退回时才恢复全量，避免每敲一键都拉一次全表 */
  onSearch(e) {
    const kw = (e.detail.value || '').trim()
    // v761：一旦开始手打关键词，上一条扫码结果就不再有意义（留着会说"已定位：别的东西"）
    this.setData({ kw, scanRes: null })
    if (this._searchTimer) clearTimeout(this._searchTimer)
    const minLen = /^\d+$/.test(kw) ? 3 : 2
    const wasSearching = this._lastKw != null && this._lastKw.length >= minLen
    this._lastKw = kw
    if (kw.length < minLen) {
      if (wasSearching) this._searchTimer = setTimeout(() => this.loadProducts('', false), 150)
      return
    }
    this._searchTimer = setTimeout(() => this.loadProducts(kw, false), 250)
  },

  clearSearch() {
    this.setData({ kw: '', scanRes: null })
    this._lastKw = ''
    if (this._searchTimer) clearTimeout(this._searchTimer)
    this.loadProducts('', false)
  },

  /* ══════════ v761（2026-11-04）：扫一扫报单 ══════════
     需求原话：「搜索框内新增扫码图标，点击后通过扫描商品条码完成报单」。

     🔴 扫码**不新建任何东西**。它只是把该条码对应的那一行滚到眼前、光标放进数量框；
        扫 1 件与手点「+」1 件走**同一条写路径**、同一张单的同一个格子（`_qtyMap` / `setQty`）
        ⇒ 不存在"扫码记录"与"手填记录"两套数据要合并，也就不存在对账问题。
     🔴 绝不覆盖已填数量：全程不碰 `_qtyMap`。扫一次把用户已报的数冲掉，是这个功能
        唯一能造成的**静默数据损失**（数量合法、无报错）。
     🔴 必须先清品牌/常报筛选：两者是 AND 叠加，带着"椰果"品牌去扫一个"纯甄"的码会返回空
        ⇒ 弹出「不在本期清单里」这个**假结论**（用户据此以为这商品本期不用报）。 */
  onScanTap() {
    /* v762（2026-11-04）：一维码「认不出」的两个物理原因，代码改不了，只能**提前**教一次：
       ① 贴太近 —— 低于镜头最近对焦距离，整片糊。而且人越扫不出越往近怼，恶性循环。
       ② 竖着扫 —— EAN-13 只能横向解码，竖着举手机永远认不出。
       🔴 关键在于 `wx.scanCode` **没有 `prompt` 参数**（官方只有 onlyFromCamera / scanType /
          success / fail / complete）⇒ 一旦进了微信扫码页，一个字也写不进去。
          所以唯一的时机是「拉相机之前」。首次教一次，之后不再打扰（`fs_scan_tip` 落本机）。 */
    if (wx.getStorageSync('fs_scan_tip')) { this._openScanner(); return }
    wx.showModal({
      title: '扫条码小提示',
      content: '对准包装上的黑白竖条纹条码，手机离 10~15 厘米、横向拿稳。\n认不出就远近动一下找焦点；也可以先拍张清楚的照片，再点扫码页的「相册」选它。',
      /* 🔴 单按钮、不带取消：点图标的目的就是扫，给个「不用了」就等于让他点了没反应
         （与 `fail` 空函数是同一个形态）。要退出，按手机的返回键即可。 */
      showCancel: false,
      confirmText: '开始扫',
      success: (r) => {
        /* 安卓按返回键关层时 success 也会进来（confirm=false）⇒ 必须判一下，
           否则"想退出"的人被直接推进相机，这是比"点了没反应"更烦的反向 bug */
        if (!r || !r.confirm) return
        try { wx.setStorageSync('fs_scan_tip', 1) } catch (e) {}
        this._openScanner()
      }
    })
  },

  /* 真正拉起微信扫码界面。单独抽出来是因为「继续扫 / 再试一次」也要走它 ——
     引导只教一次，重试不该再弹一遍提示。 */
  _openScanner() {
    wx.scanCode({
      /* 一维码 + 二维码都认：包装上两种都有，只开一种等于随机失效一半 */
      scanType: ['barCode', 'qrCode'],
      /* 允许相册：有人存了商品图/整箱标签，只给相机等于少一条路 */
      onlyFromCamera: false,
      success: (res) => { this._onScanResult(res) },
      fail: (err) => { this._onScanFail(err) }
    })
  },

  /* 🔴 v762：`fail` 原本是一句空函数。用户主动取消（cancel）确实该静默 ——
     但**相机权限被拒 / 系统错误**也从这里走 ⇒ 全部成了「点了没反应」，
     用户永远不知道是自己权限没开，只当成「这功能不灵」。三类必须分开说。 */
  _onScanFail(err) {
    const msg = String((err && err.errMsg) || '')
    /* 主动取消：正常动作，弹「扫码失败」是冤枉他 */
    if (msg.indexOf('cancel') >= 0) return
    if (msg.indexOf('auth') >= 0 || msg.indexOf('permission') >= 0) {
      /* 用户拒过一次后微信不会再弹授权框 ⇒ 只能引导去设置页手动打开 */
      wx.showModal({
        title: '没有相机权限',
        content: '扫条码要用相机。请在设置里打开「摄像头」再回来重试。\n也可以用搜索框直接输入条码数字。',
        confirmText: '去设置',
        success: (r) => { if (r.confirm) wx.openSetting({}) }
      })
      return
    }
    wx.showModal({
      title: '没能打开扫码',
      content: '可以再试一次；也可以在搜索框里直接输入条码数字，一样能定位到这个商品。',
      confirmText: '再试一次',
      cancelText: '知道了',
      success: (r) => { if (r.confirm) this._openScanner() }
    })
  },

  /* 从扫码结果里抽商品条码。
     🔴 二维码内容常是 `https://xxx.com/p/6934665094026` 或 `条码:6934…`，
        直接拿整串去搜**必然空**（后端是对条码列做 LIKE，不做 URL 解析）。
     抽法：纯数字直接认；否则在串里找 8–14 位连续数字段，优先 13 位（本期条码全是 EAN-13）。
     抽不出 ⇒ 返回 ''，由调用方明说"这不是商品条码" —— 绝不拿整串去搜，
     那会搜出一个假的"不在本期清单里"。 */
  _pickCode(raw) {
    const s = String(raw || '').trim()
    if (!s) return ''
    if (/^\d+$/.test(s)) return s.length >= 8 ? s : ''
    const seg = s.match(/\d{8,14}/g) || []
    if (!seg.length) return ''
    return seg.find(x => x.length === 13) || seg.sort((a, b) => b.length - a.length)[0]
  },

  /* 扫码结果 → 搜索 → 定位。四种落点各自说自己的话（见 `_scanTip`）。 */
  async _onScanResult(res) {
    const raw = String((res && (res.result || res.rawData)) || '').trim()
    const code = this._pickCode(raw)
    if (!code) {
      this.setData({ scanRes: this._scanTip('bad', { raw: raw.slice(0, 24) }) })
      return
    }
    if (this._searchTimer) clearTimeout(this._searchTimer)
    this._lastKw = code
    /* 扫码值**留在搜索框里**：用户要看得见"刚扫的是哪个码"，也要能手动删掉重来。
       清筛选与写 kw 在同一次 setData 里 —— 分两次会出现"用旧筛选 + 新关键词"的中间态请求。 */
    this.setData({
      kw: code, brandSel: '', freqOn: false, filterEmpty: false, filterHint: '', scanRes: null
    })
    const loaded = await this.loadProducts(code, false)
    /* 取数失败（或被更新的请求顶掉，此时返回 undefined）：`products` 还是**上一次的旧列表**，
       照旧往下比对就会把"网络失败"说成"这个条码不在本期清单里" —— 一个看起来很有说服力的
       假结论，用户据此就漏报了这一个商品。所以这一支必须单独说"没取到"。 */
    if (loaded !== true) {
      this.setData({ scanRes: this._scanTip('error', { code }) })
      return
    }
    const rows = this.data.products || []
    /* 🔴 必须**逐行比对条码**，不能直接取第一行：期次分支的 `order_by` 是模板行序
       （不是相关度），片段命中时会混进别的商品，第一行不一定是精确命中那一行。
     🔴 而且**精确命中可能不止一个**。生产实测本期有 6 组商品共用同一个条码：
        `蒙牛红枣酸牛奶1000g*10桶` 与 `蒙牛红枣酸牛奶1000g*10桶（福宝下单）` 同码、
        `蒙牛果纤维芭乐菠萝200g*10瓶*6组` 与 `…*24瓶` 同码（同品不同装箱）。
        同一实物不同渠道/装箱，条码天然相同。此时"静默定位第 1 个"会让用户把数量
        填进**另一个渠道的那一行** —— 数量合法、零报错、对账才发现。所以必须点名。 */
    const hits = rows.filter(r => String(r.barcode || '') === code)
    let kind = 'ok'
    let target = hits[0] || null
    let others = []
    if (!rows.length) {
      kind = 'notfound'
    } else if (hits.length > 1) {
      kind = 'dup'
      others = hits.slice(1, 3).map(r => r.name)     // 最多点两个，多了反而看不清
    } else if (!hits.length) {
      /* 搜到了但主条码一个都对不上 ⇒ 扫的是整箱/中包/厂家编码（后端 code_fields 含这三个）。 */
      target = rows[0]
      kind = rows.length === 1 ? 'box' : 'fuzzy'
    }
    if (!target) {
      this.setData({ scanRes: this._scanTip('notfound', { code }) })
      return
    }
    /* v765：扫到的商品**本期不能报**（品牌不在报单日）—— 必须是单独一种结果。
       不能沿用「已定位」那条绿色回执：绿色等于告诉用户"可以填"，
       而实际填了会被 setQty 挡回 ⇒ 提示说能填、填了没反应（v761 同族坑）。
       仍然滚到那一行：用户要能看见"就是这一行"，才知道是品牌限制而不是扫错码。 */
    if (target.orderable === false) {
      this.setData({
        scanRes: this._scanTip('locked', {
          code, name: target.name, brand: target.brand, cn: this._bwShort(target)
        })
      }, () => {
        if (this._hasRow(target.id)) this._scrollTo(target.id)
      })
      return
    }
    const patch = this._scanTip(kind, {
      code, name: target.name, n: hits.length || rows.length, others, othersN: hits.length - 1,
      qty: Number(target.qty) || 0, unit: target.unit || '件'
    })
    /* 先 setData 再滚：`_scrollTo` 要靠 `#prod-<id>` 查节点，列表还没渲染完就查必然查不到
       （此时"点了没反应"，且不报错）。 */
    this.setData({ scanRes: patch }, () => {
      if (this._hasRow(target.id)) this._scrollTo(target.id)
    })
  },

  /* 结果条上的主按钮：`all` = 看本期全部（清空搜索），其余 = 继续扫下一个。 */
  onScanAct() {
    const r = this.data.scanRes || {}
    if (r.actKind === 'all') { this.clearSearch(); return }   // clearSearch 里已清 scanRes
    /* 走 `_openScanner` 而不是 `onScanTap`：首次引导只教一次，重试不该再弹 */
    this._openScanner()
  },

  closeScanRes() {
    if (this.data.scanRes) this.setData({ scanRes: null })
  },

  /* 全部结果类型的文案。放一处的好处：加一种状态时，能一眼看到几种都写全了没有
     （拆在 wxml 里做 wx:if 分支，必漏一种 —— v759 同一条纪律）。 */
  _scanTip(kind, o) {
    const d = o || {}
    if (kind === 'bad') {
      /* 扫到方形二维码 / 付款码 / 网址都会落到这里。只说「这不是商品条码」，
         用户不知道该扫什么 —— 直接描述**要扫的那个东西长什么样**（黑白竖条纹）。 */
      return { kind: kind, tip: '这不是商品条码', act: '重扫', actKind: 'scan',
               sub: d.raw
                 ? ('扫到的是「' + d.raw + '」· 要扫包装上的黑白竖条纹条码')
                 : '请对准包装上的黑白竖条纹条码再扫一次' }
    }
    if (kind === 'notfound') {
      return { kind: kind, tip: '这个条码不在本期清单里', act: '看全部', actKind: 'all',
               sub: '条码 ' + d.code + ' · 可按名称搜，或看清本期全部商品' }
    }
    if (kind === 'error') {
      return { kind: kind, tip: '扫到了，但没能取到商品数据', act: '重扫', actKind: 'scan',
               sub: '可能是网络问题（条码 ' + d.code + '），稍后重试或按名称搜' }
    }
    /* v765：第六种 —— 「扫到了、但它本期不能报」。
       🔴 与 `notfound`（不在清单里）**必须分开**：两者用户的下一步动作完全不同 ——
          notfound = 这条码没录/不是本期商品，去找管理员；locked = 商品在、只是今天不能报，
          等可报那天再说。合成一句「不在本期清单里」就是让用户去查一个不存在的错。 */
    if (kind === 'locked') {
      return { kind: kind, tip: '这个商品本期不能报单', act: '看全部', actKind: 'all',
               sub: (d.brand || '该品牌') + (d.cn ? ('：' + d.cn + ' 才能报单') : '：本期不在报单日')
                    + ' · 「' + (d.name || '') + '」' }
    }
    if (kind === 'ok') {
      return { kind: kind, tip: '已定位：' + (d.name || ''), act: '继续扫', actKind: 'scan',
               sub: d.qty > 0
                 ? ('本期已填 ' + d.qty + ' ' + d.unit + '（未改动，直接改数量即可）')
                 : '在下方数量框填件数即可' }
    }
    if (kind === 'box') {
      /* 琥珀 + 说清单位：整箱码扫出来，这一行填的是**按瓶/盒**报的数量。
         不说，用户会把 2 箱填成 2，差一整箱的量 —— 这是本功能唯一可能造成真实损失的地方。 */
      return { kind: kind, tip: '扫到的不是单瓶条码（可能是整箱码）', act: '继续扫', actKind: 'scan',
               sub: (d.name || '') + ' · 这一行填的是按「' + d.unit + '」报的数量' }
    }
    if (kind === 'dup') {
      /* 同条码多行（本期实测 6 组：不同渠道 / 不同装箱的同一实物）。
         🔴 必须把"还有哪几个"直接写出来：只说"已定位第 1 个"，用户没有理由去怀疑，
            数量就填进了另一个渠道的那一行 —— 数量合法、零报错、对账才发现。 */
      const oth = (d.others || []).filter(Boolean)
      const more = d.othersN > oth.length ? ' 等 ' + d.othersN + ' 个' : ''
      return { kind: kind, tip: '这个条码本期对应 ' + d.n + ' 个商品', act: '继续扫', actKind: 'scan',
               sub: '已定位「' + (d.name || '') + '」' +
                    (oth.length ? ' · 同条码还有「' + oth.join('」「') + '」' + more : '') +
                    ' · 请核对名称再填' }
    }
    return { kind: kind, tip: '这个条码匹配到 ' + d.n + ' 个商品', act: '继续扫', actKind: 'scan',
             sub: '已定位「' + (d.name || '') + '」· 若不是这个，直接按名称搜更准' }
  },

  /* v836 删除：M10「最近报单」快捷入口相关的 loadRecentStores() / pickRecent()。
     横幅已按老板要求下线，切门店统一走头部 picker（数据源 = `/stores` 全量）。
     留着这两个方法只会每次 onShow 多打一次 `/api/forecast-submissions/my`，
     而结果没有任何消费者 —— 属于「UI 删了、请求还在」的半截活，一并清掉。 */

  /* v835（2026-11-09）：门店名超过 8 个字时，头部只显示 8 字 + 省略号 ⇒ 点它看全名。
     为什么要拦：`picker` 是整块包裹的，点名字本来会直接拉起选择器，没有"读全名"的机会。
     拦截只在**真被截断**时发生（见 fill.wxml 的 wx:if 分支）：
       · 名字 ≤8 字 ⇒ 这一支根本不渲染，点击行为与以前一字不差（点一下换门店）；
       · 名字 >8 字 ⇒ 点名字弹全名，点右侧 ▾ 才是换门店。
     🔴 判据 `length > 8` 必须与 CSS 的 `max-width:8.4em` 同尺（理由见 fill.wxss 注释）。
     🔴 弹窗里要明说"怎么换门店"：用户点名字被弹窗接住后，若不知道 ▾ 才是换门店，
        会以为选择器坏了。 */
  showStoreFull() {
    const name = (this.data.store || {}).name || ''
    if (!name) return
    wx.showModal({
      title: '门店全名',
      content: name + '\n\n要更换门店请点右侧 ▾',
      showCancel: false,
      confirmText: '知道了'
    })
  },

  onStoreChange(e) {
    const i = +e.detail.value
    this._switchStore(i)
  },

  /* 二期: 切换门店统一入口 —— 先 flush 旧店购物车 → 换店 → 恢复新店购物车（防串店） */
  _switchStore(i) {
    const store = this.data.stores[i] || {}
    if (!store || !store.id) return
    // v294：同 id 的「门店」与「本人仓」是两个对象 —— 比较必须带类型，
    //       否则从「门店 5」切到「本人仓 5」会被判成"没换店"而直接 return，
    //       购物车与商品清单都停在上一个对象上（静默不切换）。
    const cur = this.data.store || {}
    if (store.id === cur.id && (store.kind || 'store') === (cur.kind || 'store')) return
    this.flushCart()                 // 旧店的已填数量先落盘（fs_cart_<旧 id 键>）
    this.setData({ store, storeIdx: i, cartOpen: false, pendingSubmit: false, submitResult: null, submitError: null, sampleInfo: null, scanRes: null })
    // v294：连类型一起存（对象而非裸 id）。读取端 _applyStores 兼容旧裸 id。
    wx.setStorageSync('fs_store_id', { id: store.id, kind: store.kind || 'store' })
    this.restoreCart(true)           // 切店：无条件载入新店的购物车（fs_cart_<新 id 键>）
    this.refreshBanners()            // 门店变了，读该门店的上次报单快照
    /* v266：常报是**按门店**算的 ⇒ 换店后即使筛选开关没变，"常报"的内容也换了。
       ⚠️ 放在 setData **之后**（`loadFacets` 读的是 `this.data.store`）。
       ⚠️ 商品清单本身**不**随门店变（它按期次），所以只在「我的常报」真正生效时才重拉列表
          —— 否则每次切店都白请求一次全量。
       若新门店常报数据不足，`_applyFacets` 会替用户把开关关掉并自行重拉（`dirty` 分支），
       此时这里的 `this.data.freqOn` 已是 false ⇒ 不会重复请求。 */
    this.loadFacets().then(() => {
      if (this.data.freqOn) this.loadProducts(this.data.kw, false)
    })
  },

  /* 行内填报（2026-09-06）：直接在铺开的商品行上填数量，无需先加入购物车再改
     后端 qty = int(quantity)，小数会被静默截断，因此这里只允许整数 */
  onQtyInput(e) {
    const id = e.currentTarget.dataset.id
    // 只取第一段连续数字：与后端 int(quantity) 行为一致（12.5 -> 12），不会拼成 125
    const m = String(e.detail.value == null ? '' : e.detail.value).match(/\d+/)
    let n = m ? parseInt(m[0], 10) : 0
    if (isNaN(n)) n = 0
    if (n > 99999) n = 99999
    this.setQty(id, n)
  },

  onQtyMinus(e) {
    const id = e.currentTarget.dataset.id
    const cur = (this._qtyMap || {})[id] || 0
    this.setQty(id, cur > 0 ? cur - 1 : 0)
  },

  onQtyPlus(e) {
    const id = e.currentTarget.dataset.id
    this.setQty(id, ((this._qtyMap || {})[id] || 0) + 1)
  },

  /* 统一入口：写入购物车 + 同步行内显示 + 持久化（防抖）
     P1-2: 通过 _prodIndex O(1) 定位商品行，不再全表 find */
  setQty(id, qty) {
    if (id === undefined || id === null) return
    const i = (this._prodIndex || {})[String(id)]
    if (i === undefined) return
    const p = this.data.products[i]
    if (!p) return
    /* v765：**唯一写入口的第一道闸**。`+` / `−` / 手输 / 扫码全都落到这里
       （`onQtyPlus` / `onQtyMinus` / `onQtyInput` / `_pickCode` 的填数都转调它），
       所以闸放在这里，不需要在四个手势里各写一遍。
       🔴 判据是 `=== false` 不是 `!p.orderable`：老后端没有这个字段（`undefined`），
         真值判断会把「字段缺失」当成「不许报」⇒ 一次后端降级就让全员报不了单。
       🔴 不能做成"点了没反应"：不可报**必须**说出可报时间，否则用户以为界面卡了
          （v761 扫码 `fail:()=>{}` 吞掉 auth deny 的同一个坑）。 */
    /* 🔴 v841（2026-11-09）：**只拦"加"，放行"删"** —— `&& qty > 0` 是这道闸的全部要害。
       事故现场（老板转述业务员原话）：新希望只每周一、五可下单，报 11/10 那期时系统把
       上期数量自动带了出来；业务员删不掉（手输 0 / 点「−」都落到这里被弹窗退回），
       提交又被拦「请先把这几项的件数删掉再提交」—— 而这句话在当前代码下**做不到**。
       病根：这道闸对"从 0 加到 5"和"从 5 减到 0"一视同仁，可**减到 0 是纠正错误，
       不是填进去**。删掉任何商品在任何时候都是安全动作，拦住它等于让用户没有出路
       （唯一出口是整车清空 `clearCart`，把这一期其它已填的一起丢掉）。
       ⇒ 写入正数量才拦；`qty <= 0` 一律放行（下面 else 分支 `delete` 掉）。
       ⚠️ 不要改成 `qty >= 0`：`0` 必须放行，否则"改成 0"这种最自然的删除动作还是被挡。 */
    if (p.orderable === false && qty > 0) {
      /* v765d：toast → 弹窗（理由见 `_bwLock`）。
         🔴 这里**仍然 return**，不改数量：弹窗是"说清楚"，不是"允许填了再说"。 */
      this._bwLock(p, this._bwMsg(p))
      return
    }
    const key = p.id + '|' + (p.unit || '件')
    if (qty > 0) {
      if (this.cartMap[key]) this.cartMap[key].qty = qty
      /* v842：购物车项带上品牌键（服务端 fill-search 下发），供 `_bwPurgeCart()`
         在"商品未铺开"时也能按品牌级判据剔除。只增键，不改既有字段语义。 */
      else this.cartMap[key] = { key, id: p.id, name: p.name, spec: p.spec || '', unit: p.unit || '件', qty, brand_key: String(p.brand_key || '') }
    } else {
      delete this.cartMap[key]
    }
    this.syncCart()
    // 只更新这一行；值未变时不 setData，避免受控 input 光标跳动
    const val = qty > 0 ? qty : 0
    if (this.data.products[i].qty !== val) {
      this.setData({ ['products[' + i + '].qty']: val })
    }
  },

  toggleCart() { this.setData({ cartOpen: !this.data.cartOpen }) },
  /* v820：本期要点卡展开 / 收起。只动这一个布尔，不碰任何业务数据。 */
  toggleNotice() { this.setData({ noticeOpen: !this.data.noticeOpen }) },

  plus(e) {
    const c = this.cartMap[e.currentTarget.dataset.key]
    if (c) { c.qty += 1; this._syncRow(c) }
  },
  minus(e) {
    const c = this.cartMap[e.currentTarget.dataset.key]
    if (!c) return
    c.qty -= 1
    if (c.qty <= 0) delete this.cartMap[e.currentTarget.dataset.key]
    this._syncRow(c)
  },
  removeItem(e) {
    const c = this.cartMap[e.currentTarget.dataset.key]
    delete this.cartMap[e.currentTarget.dataset.key]
    this._syncRow(c)
  },

  /* 购物车区的改动回写到铺开列表的对应行 */
  _syncRow(c) {
    this.syncCart()
    if (!c) return
    const i = (this._prodIndex || {})[String(c.id)]
    if (i === undefined) return
    const cur = this.cartMap[c.key]
    const val = cur ? cur.qty : 0
    if (this.data.products[i].qty !== val) this.setData({ ['products[' + i + '].qty']: val })
  },

  /* P1-1/P1-3: 同步渲染态（只推 cart/cartCount/cartQty 标量与数组，qtyMap 已转实例属性）；
     持久化走 300ms 防抖，连点 +/- 不再每次同步写盘卡顿 */
  syncCart() {
    const cart = Object.keys(this.cartMap).map(k => this.cartMap[k])
    const qtyMap = {}
    let cartQty = 0
    for (const c of cart) {
      /* v842：旧版 storage 里的购物车项没有品牌键 ⇒ 从已铺开行补一次，
         让品牌级判据对它同样生效（补不到就留空，仍由行级判据兜底）。只增键。 */
      if (!c.brand_key && this._prodIndex) {
        const i = this._prodIndex[String(c.id)]
        const p = i === undefined ? null : this.data.products[i]
        if (p && p.brand_key) c.brand_key = String(p.brand_key)
      }
      qtyMap[c.id] = c.qty; cartQty += c.qty
    }
    this._qtyMap = qtyMap
    this.setData({ cart, cartCount: cart.length, cartQty })
    this._schedulePersist(cart, this._cartKey())
  },
  _schedulePersist(cart, key) {
    if (this._persistTimer) clearTimeout(this._persistTimer)
    this._persistTimer = setTimeout(() => {
      this._persistTimer = null
      this._writeCart(cart, key)
    }, 300)
  },
  _writeCart(cart, key) {
    if (!key) return
    try { wx.setStorageSync(key, cart) } catch (e) { console.warn('[fill] persist cart failed:', e) }
  },
  /* 页面切走/销毁前把未落盘的购物车强制写入（防抖窗口内的最后一次不丢） */
  flushCart() {
    if (this._persistTimer) {
      clearTimeout(this._persistTimer)
      this._persistTimer = null
    }
    const cart = Object.keys(this.cartMap).map(k => this.cartMap[k])
    this._writeCart(cart, this._cartKey())
  },
  onHide() { this.flushCart() },
  onUnload() { this.flushCart() },

  /* 提交入口：外层兜底。此前前端异常（未定义变量等）会静默失败，表现为「点了没反应」，
     这里统一捕获并给出提示，同时保证 submitting 一定复位，避免按钮永久禁用。 */
  /* v224（2026-09-21）：提交入口 —— 同步上锁 + 统一错误分级。
     原实现的问题不在"有没有 try/catch"，而在两处：
       ① **锁太晚**：`submitting:true` 要等确认弹窗点完才 setData ⇒ 连点两下弹两次框、发两次请求；
       ② **错误一刀切**：所有失败都进"已存草稿 + 自动补传"（见 `_doSubmit` 原 catch）。
     现在：同步锁挡连点；错误统一交给 `_showSubmitError` 按可重试性分流。 */
  async submit() {
    if (this._submitLock) return
    this._submitLock = true
    this.setData({ submitError: null })   // 上一次的失败原因不该跨次留存
    try {
      await this._doSubmit()
    } catch (e) {
      console.error('[fill] submit error:', e)
      this._showSubmitError(e)
    } finally {
      this._submitLock = false
      this.setData({ submitting: false })
    }
  },

  /* v224（2026-09-21）：把异常翻译成**用户能据以行动**的错误条。

     为什么必须分级（这是本次最该改的一点）：
       原实现所有失败都走同一条路 —— `pendingSubmit: true` + toast「…已存草稿」+ 进待补传。
       于是「商品不在本期清单」「未录进价」「本期已定稿」「无门店权限」这些
       **改数据才能解决、重试一万次结果一样**的失败，也被登记成"待补传"：
       用户每进一次页面被自动重试打扰一次、每次必然再失败一次，
       而**真正的原因他一次都没看到**（toast 只说"已存草稿"，听起来像网络问题）。

     判据：`statusCode` 4xx = 业务拒绝（不可重试）；网络层失败 / 5xx = 可重试。
       · 业务拒绝 ⇒ `pendingSubmit: false`（**必须**，否则自动补传会变成骚扰源），
         页面级错误条把后端原话显示出来 —— 后端 400 的文案本就是写给业务员看的
         （"所选商品不在本期的报单清单里：XXX，请以填报页列出的商品为准"）。
       · 可重试 ⇒ 保留草稿 + 自动补传是对的，但要**说出来**（"已存草稿，联网后自动重试"）。 */
  _showSubmitError(e) {
    const sc = (e && e.statusCode) || 0
    const isNetwork = !!(e && e.isNetwork)
    const raw = (e && e.message) ? String(e.message) : ''
    const business = sc >= 400 && sc < 500     // 含 200 + success:false 的信封（走 message 分支）
    let msg = raw || '提交失败'
    if (!business) {
      msg = isNetwork ? ('网络不通：' + (raw || '已存草稿，联网后自动重试'))
                      : ('服务器暂时没响应：' + (raw || '已存草稿，稍后自动重试'))
    }
    this.setData({
      pendingSubmit: !business,
      submitError: { msg, retryable: !business, statusCode: sc }
    })
    track(EVENTS.SUBMIT_FAIL, { msg: msg.slice(0, 80), retryable: !business })
  },

  /* v224：错误条上的两个动作 —— 「重试」/「知道了」。 */
  retrySubmit() {
    this.setData({ submitError: null })
    this.submit()
  },
  dismissSubmitError() {
    this.setData({ submitError: null })
  },

  /* v224 **方案 A**：「继续修改」—— 收起结果卡，把底部还原成提交栏。
     它同时是防重复提交的最后一环：结果卡显示期间底部**没有**提交按钮，
     想再提交必须先明确地点一次「继续修改」（而不是连点那个还亮着的按钮）。 */
  backToEdit() {
    this.setData({ submitResult: null })
  },

  /* ==================== v393（2026-10-07）：提交前「明细核对层」 ====================
     用户原话：「提交报单的时候，弹窗里边能不能显示本次提交的这个订单的明细，让用户可以
               检查自己。如果不合适，可以直接点取消，然后返回去再修改。」
     · 它**取代的只是最后一步**「确认提交预报？」那个原生弹窗；
       未达标提醒、改单（dup）提醒两条**原样保留**（它们各有验收依赖，见 `_doSubmit()`）。
     · 「返回修改」= 只关掉这一层，**一个已填数量都不动**（购物车本来就在本机 Storage 里，
       关个层更不会碰它）—— 这正是用户要的"点取消，然后返回去再修改"。 */
  _askConfirm(opts) {
    opts = opts || {}
    const { cart } = this.data
    /* v419（2026-10-09）· **方案 2**：原是「未达标提醒」「本期已报过」两条 **系统弹窗**
       （`wx.showModal`）+ 这一层（自绘）⇒ 提交一次连弹三次、其中两次长得一样。
       现在两条**不再各自弹窗**，信息与出口**全部并进本层**（口径与原弹窗逐字一致）：
         · 未达标 → `.cf-sum` 标题 + `.cf-warn` 明细（含"未填 / 均单 M"与"x / 均单 M"两种写法）
         · 已报过 → `.cf-dup` 两行（原文案串 + 已报 n 项 /「去查看」= 原弹窗的取消出口）
       ⇒ 一次看全、一处确认，**信息一条不少、选择权一个不少**。
       ⚠️ 参数可选：不传时按现状自算（`_askConfirm()` 的旧调用方仍可用）。 */
    const low = opts.low != null ? opts.low
      : ((this._avgHolder === false) ? [] : this._lowList())
    const dup = opts.dup != null ? opts.dup
      : (wx.getStorageSync(this._subKey()) || null)
    /* 未达标标记：只标注**本单里**的商品。
       `_lowList()` 是按**整期目标表**遍历的（所以它也会列出"完全没填"的商品），
       而没填的商品根本不进 cart ⇒ 不属于"本次提交的明细"，不列进下方明细表。
       ⚠️ `_avgHolder === false` 的短路（在 low 的取值处）与旧提醒**同一判据**：
          非目标承接人（如分销商唐成）不拿别人的目标来给他标红。 */
    const lowMap = {}
    low.forEach(x => {
      lowMap[String(x.id)] = x.empty ? '未填' : '未达标'
    })
    // 行序 = cart 顺序 = 用户填报顺序；**绝不重排**（商品顺序是后端契约，见 _lowList 注释）
    const rows = cart.map(c => ({
      key: c.key,
      name: c.name,
      spec: c.spec || '',
      qty: c.qty,
      unit: c.unit || '',
      low: lowMap[String(c.id)] || ''
    }))
    /* 未达标提醒区（v419）：文案与原弹窗**逐字一致**（D21/D25/D27 的验收串就靠它）。
       🔴 「未填」的商品**不在 cart 里** ⇒ 下方明细表看不到它们 —— 这一区是它们**唯一**的出口，
          必须列出来，否则用户永远不知道"有商品漏填了"（v298 立这条提醒的全部意义）。
       ⚠️ 只列前 LOW_SHOW 条 + 「…等 N 个」：清单条数天然有界（生产实测本期只有 3 个商品设了
          月目标），但万一客户设多了也不能让这块把面板撑爆（面板高度必须 < 78vh）。 */
    const lineOf = (x) => x.empty
      ? (x.name + ' 未填 / 均单 ' + this._numText(x.target) + ' ' + (x.unit || ''))
      : (x.name + ' ' + this._numText(x.qty) + ' / 均单 ' + this._numText(x.target) + ' ' + (x.unit || ''))
    const notFilled = low.filter(x => x.empty)
    const short = low.filter(x => !x.empty)
    const lowTitle = (notFilled.length && short.length)
      ? ('有 ' + low.length + ' 个有目标的商品未达标')
      : (notFilled.length
          ? ('有 ' + notFilled.length + ' 个有目标的商品还没填')
          : ('有 ' + short.length + ' 个商品低于均单目标'))
    const LOW_SHOW = 5
    return new Promise(res => {
      this._confirmResolve = res
      this.setData({
        confirmOpen: true,
        confirmRows: rows,
        confirmLow: low.length,                       // v419：改为**全部**未达标/未填数（不止 cart 内的）
        confirmLowTitle: lowTitle,
        /* v421：每项多带一个 `name` —— 交给 `jumpToLow()` 做**兜底定位**用。
           🔴 为什么必须有它：这份清单是按**整期目标表**算的（`_lowList()`），
              而主列表是按 `pageSize=30` 分页铺开的 ⇒ 清单里的商品**大多不在**
              当前已渲染的 30 行里。v420 只带 `id` 时，定位查不到索引就只能弹一句
              「请在列表里找这一项」—— 用户点的目的是**省去自己找**，这不是解决。
              带上名字后，可以用它做一次「清单内搜索」把目标拉进首屏（见 `_locateRow`）。 */
        confirmLowRows: low.slice(0, LOW_SHOW).map(x => ({ id: x.id, name: x.name, text: lineOf(x) })),
        confirmLowMore: low.length > LOW_SHOW ? ('…等 ' + low.length + ' 个') : '',
        confirmLowNote: notFilled.length
          ? ('没填的商品按 0 计算（共 ' + notFilled.length + ' 个）。')
          : '',
        confirmDup: (dup && dup.sid) ? dup : null
      })
    })
  },
  /* 层内「确认提交」—— 兑现 Promise(true)，`_doSubmit()` 接着发请求。 */
  confirmSubmit() {
    const r = this._confirmResolve
    this._confirmResolve = null      // 先清空再兑现（否则下次提交会 resolve 一个已结束的 Promise）
    this.setData({ confirmOpen: false })
    if (r) r(true)
  },
  /* 层内「返回修改」—— 兑现 Promise(false) ⇒ `_doSubmit()` 直接 return。
     ⚠️ 这里**只关层**：不清 cart、不清行内数量、不写 Storage。 */
  cancelConfirm() {
    const r = this._confirmResolve
    this._confirmResolve = null
    this.setData({ confirmOpen: false })
    if (r) r(false)
  },
  /* v419：「去查看」—— 原「本期已报过」弹窗取消时的出口（跳「我的提交」）。
     方案 2 把那条弹窗并进本层后，这个出口**不能丢**（否则改单人没法回去看已报的那一单）。
     关层 + 兑现 Promise(false) ⇒ `_doSubmit()` 随即 return（与原行为等价）。 */
  goMine() {
    const r = this._confirmResolve
    this._confirmResolve = null
    this.setData({ confirmOpen: false })
    if (r) r(false)
    wx.switchTab({ url: '/pages/mine/mine' })
  },
  /* v420（起）/ v421（**重写定位链**）：点明细层「有 N 个有目标的商品还没填」清单里的某一项
     → 关层回到主列表、并**直接定位**到那个商品行（滚动 + 高亮 + 聚焦数量框），
     省去用户手动在几十行里找。语义 = 「返回修改」（不落库、不动数量），只是多一步定位。

     🔴 v421 修的是 v420 的**假实现**。真机故障（用户 2026-10-09 截图）：
        点了一下，页面纹丝不动，只弹出一句「已清掉筛选，请在列表里找这一项」。
        根因：这份清单是按**整期目标表**算的（`_lowList()`），而主列表按 `pageSize=30`
        分页铺开 ⇒ 清单里的商品**大多还没被加载**，`_prodIndex` 里根本没有它。
        v420 遇到这种情况就**放弃定位**、把活儿推回给用户 —— 而用户点它正是为了不自己找。
        另有一个独立缺陷：v420 靠 `setTimeout(600ms)` 猜"网络回没回"，猜早了同样落到那句提示。

     ⇒ 现在三步递进，**点了一定到位**：
        ① 目标已在当前列表（`_prodIndex` 命中）→ 直接定位；
        ② 有筛选（关键词/品牌/常报）→ `await clearFilters()`（**等重铺真的落地**，不猜时序）
           后重查，命中即定位；
        ③ 仍不在（目标在整期清单里、但排在已加载的 30 条之后）→ **用它自己的名字做
           「清单内搜索」**（`loadProducts(name)`）把目标拉进首屏，再定位。
           ⚠️ 这一步成立的前提：`_lowList()`（`avg-target`）与 `fill-search` **数据源同源**
              （两者都取 `forecast_period_product_ids`）⇒ 清单里的商品一定能被搜到。
        三步都落空才提示 —— 且文案必须是**能行动的**（指向搜索框），绝不写"你自己找"。 */
  jumpToLow(e) {
    const ds = e.currentTarget.dataset || {}
    const id = Number(ds.id)
    if (!id) return
    const name = String(ds.name || '')
    const r = this._confirmResolve
    this._confirmResolve = null
    this.setData({ confirmOpen: false })
    if (r) r(false)      // 关层的出口 = 「返回修改」（与 `cancelConfirm()` 同一条路，不动任何已填数）
    this._locateRow(id, name)
  },
  async _locateRow(id, name) {
    if (!this._hasRow(id) && (this.data.kw || this.data.brandSel || this.data.freqOn)) {
      await this.clearFilters()
    }
    if (this._hasRow(id)) { this._scrollTo(id); return }
    /* 目标在整期清单里、但排在已加载的 30 条之后 ⇒ 逐级用搜索词把它拉进首屏。
       为什么不"把全部翻完"：整期一两百条要连发 5~7 次请求，且用户得等；搜索是后端一次
       `LIKE` 过滤（`fill-search` 的 `q`），代价恒定、一次到位。 */
    const words = this._searchWords(name)
    for (let i = 0; i < words.length; i++) {
      await this.loadProducts(words[i], false)   // 内部已 catch，不会抛
      if (this._hasRow(id)) { this._scrollTo(id); return }
    }
    /* 真到不了（商品名全是符号 / 目标已不在本期清单）⇒ 给**能行动**的出口。
       🔴 文案纪律：不许出现"请在列表里找这一项" —— 用户点它就是为了不找。 */
    wx.showToast({
      title: '没找到「' + (name || '该商品') + '」，请用上方搜索框按名称找',
      icon: 'none', duration: 2500
    })
  },
  /* 目标行是否**已在渲染中的列表里**。`_prodIndex`（id -> products 下标）只在
     `loadProducts` 落地时重建 ⇒ 它就是"当前列表"的权威判据（比遍历 `products` 便宜）。 */
  _hasRow(id) {
    return (this._prodIndex || {})[String(id)] !== undefined
  },
  /* 把商品名变成**递进的搜索词**：先用原名（唯一性最强）→ 去掉符号 → 截前 8 字。
     ⚠️ 为什么要递进：生产上的商品名含 `*`、`(`、`+`、`·` 与全角字符
        （如「每日鲜酪桂花马蹄125g*…」「每日鲜酪蓝莓+3发货(2…」），而搜索是 `LIKE '%词%'`：
        原样搜通常没事，但名字里一旦夹着省略号 / 不可见字符，原样搜必然 0 命中 ——
        此时截短取前几个字是**唯一**还能定位的路径。 */
  _searchWords(name) {
    const raw = String(name || '').trim()
    if (!raw) return []
    const out = [raw]
    const noSym = raw.replace(/[…·*+()（）\s]/g, '').trim()
    if (noSym && noSym !== raw) out.push(noSym)
    const head = noSym.slice(0, 8)
    if (head.length >= 4 && head !== noSym) out.push(head)
    return out
  },
  _scrollTo(id) {
    const q = wx.createSelectorQuery().in(this)
    q.select('#prod-' + id).boundingClientRect()
    q.selectViewport().scrollOffset()
    q.exec(res => {
      if (res && res[0]) {
        // 上留 110px：让目标行落在**屏幕上部** —— 键盘弹起后它仍在可视区内、不被压住
        const top = (res[1] ? res[1].scrollTop : 0) + res[0].top - 110
        wx.pageScrollTo({ scrollTop: top, duration: 200 })
      }
      /* v421：**先滚动、后聚焦**（v420 是同时 setData）。因为 input 一旦 focus，
         微信会自动把它滚进可视区 ⇒ 与上面这次 `pageScrollTo` 抢同一个滚动位置，
         最终停在哪取决于谁后到（实测会落在"目标行看得见但被键盘压住"的地方）。
         现在等滚动跑完（200ms）再聚焦，键盘弹起时目标行已在上部，两者不再打架。 */
      setTimeout(() => {
        this.setData({ focusId: id, flashId: id })
      }, 220)
    })
    /* 高亮 4 秒、聚焦 2.5 秒后各自撤掉。两个状态**不共用**同一个 id（v421 拆开，
       见 data 注释）：否则撤高亮的定时器会连带收掉用户正在打字的键盘。
       两个 setData 前都先核对"要撤的还是不是本次定位的那一项" —— 连续点两项时，
       前一次的定时器绝不能把后一次的高亮/聚焦误撤。 */
    setTimeout(() => {
      if (this.data.flashId !== id) return
      this.setData({ flashId: '' })
    }, 4000)
    setTimeout(() => {
      if (this.data.focusId !== id) return
      const row = this._rowOf(id)
      if (row && Number(row.qty) > 0) return   // 用户已经开始填了 ⇒ 不收他的键盘
      this.setData({ focusId: '' })
    }, 2500)
  },

  noop() {},   // v393: 阻断弹层内部的点击/滑动冒泡到遮罩（照 login.js 的 A3 范式）

  /* v224：单号一键复制 —— 结果卡上的单号必须**能被拿去用**（对账、报给主管、找回这一单）。 */
  copySid() {
    const sid = (this.data.submitResult || {}).sid
    if (!sid) return
    wx.setClipboardData({
      data: String(sid),
      success: () => wx.showToast({ title: '单号已复制', icon: 'none' })
    })
  },

  async _doSubmit() {
    // v393：`cartQty` 从解构里去掉 —— 原来只有那个「共 N 项 / M 件」的 showModal 用它，
    //       现在件数由明细层从 `confirmRows` 自己算，留着就是一个没人读的变量。
    const { cart, store, period } = this.data
    if (!cart.length) {
      wx.showToast({ title: '还没填数量，先在商品行填数量', icon: 'none' })
      return
    }
    if (!store || !store.id) {
      // P0-1（2026-09-20）：区分「没选」与「压根没有可选的」—— 后者是配置问题，
      // 让用户去「选择门店」是把他支使到一个空列表上（原先的 toast 就是这样，说不清原因）。
      wx.showToast({
        title: this.data.storeEmpty ? '你还没有被配置报单门店，请联系管理员' : '请先选择报单门店',
        icon: 'none', duration: 2500
      })
      return
    }
    if (!period || !period.id) {
      wx.showToast({ title: '请先选择报单期次', icon: 'none' })
      return
    }
    /* v765：**提交前最后一道品牌报单日检查**。
       为什么 setQty 挡过了还要再挡一次 —— 车里的数量有不走 setQty 的来路：
         · 切期次保留已填（数量跟着商品走，期次一换判定就变了）；
         · 离线草稿补传（`restoreCart` 直接回填 cartMap）；
         · 样单里超出「已加载页」的商品（`_bwPurgeCart` 只判得到已铺开的行）。
       这些都不报错，只会让"本期不该报的品牌"混进单里 → 后端整单拒 → 用户从头重填。
       🔴 这里**绝不自动剔**：不打招呼地删掉几行数量，比拒绝提交更糟（用户以为提交了 23 项）。
       🔴 文案点名**品牌 + 可报星期**，不说"有 3 项不合法" —— 后者用户无法行动。 */
    const bwBad = []
    /* v841：`bwBad` 存名字（文案用），`bwBadKeys` 存购物车键（**真正要剔的**）。
       只存名字剔不了 —— 同一个商品可能有箱/件两种键，按名字反查一定会漏或错。 */
    const bwBadKeys = []
    const bwByBrand = {}
    /* v842：与 `_bwPurgeCart()` 同一把尺子 —— 品牌级判据优先（不依赖商品是否已铺开），
       行级 `orderable` 兜底。两条写入口过去都只看已加载行，未加载页的上一单品牌会
       一路混到提交；这里补上后，提交数据只剩本期允许报的品牌。 */
    const bw = this.data.bwBrands || {}
    for (const c of cart) {
      const bk = String(c.brand_key || '')
      const b = bk ? bw[bk] : null
      const i = (this._prodIndex || {})[String(c.id)]
      const p = i === undefined ? null : this.data.products[i]
      if (!(b && b.orderable === false) && !(p && p.orderable === false)) continue
      bwBad.push(c.name)
      bwBadKeys.push(c.key)
      bwByBrand[String((p && p.brand) || bk || '未分类')] = p
        ? this._bwMsg(p)
        : ((b && b.lock_msg) || '本期不可提报')
    }
    if (bwBad.length) {
      const lines = Object.keys(bwByBrand).map(k => '· ' + bwByBrand[k]).join('\n')
      wx.showModal({
        title: '本期有商品不可提报',
        /* v765d：明细行由 `_bwMsg()` 给**整句**（品牌 + 每周X、Y + 具体哪天再来）。
           末尾不再写「其它品牌不受影响」—— 本期可能一个品牌都不可报（生产上就有），
           那句话在全禁时是假的，而这正是用户最需要准确信息的时刻。
           v841：末尾那句从「请先把这几项的件数删掉再提交」改成给**出路**。
           原来那句在当前代码下曾经是**做不到的事**（`setQty` 连减到 0 一起拦），
           现在两条路都通：点「一键移除」，或返回自己在列表里删（第 1 层已放开）。
           为什么这里仍然**不默认自动剔**（v765 的纪律）：不打招呼地删掉几行数量，
           比拒绝提交更糟 —— 用户以为提交了 23 项。所以是「问一句、点了才剔」。 */
        content: '下面 ' + bwBad.length + ' 项商品本期不可提报：\n' + lines
               + '\n\n可一键移除这 ' + bwBad.length + ' 项（其它已填数量不受影响），'
               + '也可以返回自己改。',
        /* ⚠️ 微信 `confirmText` / `cancelText` 上限 4 个字符，超了会被截断或直接不生效
           —— 所以是「一键移除」而不是「移除这 N 项」。 */
        confirmText: '一键移除',
        cancelText: '返回修改',
        confirmColor: '#0f766e',
        success: (res) => { if (res.confirm) this._bwPurgeAtSubmit(bwBadKeys) }
      })
      return
    }
    /* v264c（2026-09-24）/ v298（2026-09-27）：**未达标**（含「完全未填」）的商品 —— 提交前提醒一次。
       口径（用户拍板，与 D5-A「建议态」同一精神）：系统只**提示**，绝不替用户改数量；
       改不改由人决定，但**必须让他知道**。所以：
         · 只提醒、不阻拦 —— 点「继续提交」照常走下面的确认流程
         · 「返回修改」直接 return，不改动任何状态
       位置放在「本期已报过 / 首次提交」两种确认**之前**：改单场景（下调数量）更需要它，
       而走「已报过」分支的人同样该被提醒到，放在后面会漏掉他们。
       🔴 v298：清单里现在**既有「填了但低于目标」也有「完全没填」**（判据同一条 `q < target`），
          而且**成因不同、该做的事不同**，所以标题与明细行**分叉**：同一句话糊两种成因，
          用户就不知道该改哪个 ——「未填」= 可能漏了（要他去补）；「N / 均单 M」= 报少了。
          ⚠️ 只有「低于」这一类时**标题保持原文案不变**（D21 的验收串依赖它）。
       ⚠️ `showModal` 的 content 是**纯文本**，不要写 markdown 强调符号（`**` 会原样显示）。 */
    /* v330+1：**非目标承接人不弹这条提醒**。
       唐成是分销商、也是报单人，但老板没有给他设商品目标（他 `employee_id=0`、
       不在任何 `product_target_alloc` 名单里）⇒ 均单那个团队参考值与他无关，
       提示「有 1 个有目标的商品还没填」只会让他以为自己漏填了别人的目标。
       🔴 判据**只认服务端给的明确 false**：字段缺失（老后端）时照常提醒，不静默关闭。 */
    /* v419（2026-10-09）· **方案 2**：这里原先先弹「未达标提醒」、再弹「本期已报过」，
       然后才进明细核对层 —— 提交一次要过三关，其中两关是系统弹窗（与第三关视觉不同）。
       现在两条提醒的数据原样交给 `_askConfirm()`，由层内**一次**呈现（文案口径一字未改）。
       ⇒ 判据与旧实现完全相同：`_avgHolder === false` 短路、`_lowList()` 的 `q < target`、
          dup 快照取自 `_subKey()`；变的只是"在哪显示"。
       ⚠️ 旧 dup 弹窗的「去查看」（取消时跳「我的提交」）已由层内 `.cf-dup` 的「去查看」承接。 */
    const low = (this._avgHolder === false) ? [] : this._lowList()
    /* 2026-09-06 / v224：同一门店 + 同一期次已报过 —— 先确认。
       v224 订正文案：后端语义是**覆盖同一单**（v224 起单号还保持不变），
       原文案却写「再提交会新增一单」—— 与后端相反：会把用户吓住（怕重复下单）、
       也会让人按"新增"去理解对账。现在三件事一次说清：改的是哪一单、单号不变、不会多一条。
       ⚠️ showModal 的 content 是**纯文本**，不要写 markdown 强调符号（`**` 会原样显示）。 */
    /* v419：原来这里弹「本期已报过，将更新这一单」—— 已并进层内 `.cf-dup`（见 `_askConfirm()`）。
       `store` / `period` 的取值改由层内模板直接呈现（`{{store.name}}` / `{{period.name}}`）。 */
    const dup = wx.getStorageSync(this._subKey())
    /* v393（2026-10-07）：最后一步改为**明细核对层**（取代原「确认提交预报？」原生弹窗）。
       🔴 v393 修的洞：原实现是 `if (!confirmed)` —— 于是 **dup 存在时（= 改单）整段被跳过**，
          改数量重报的人**看不到任何核对界面**。而改单恰恰是最需要核对明细的场景
          （用户原话：「让用户可以检查自己…如果不合适，也可以直接点取消，然后返回去再修改」）。
          ⇒ **无条件**走这一层：首次提交与改单一视同仁。
       🔴 v419（2026-10-09）**方案 2**：未达标提醒、已报过提醒**也并进这一层**（原先各自弹系统弹窗）
          ⇒ 提交只过**一关**。三条验收串（「确认提交预报？」/「有 N 个商品低于均单目标」/
          「有 N 个有目标的商品未达标」/「本期已报过，这次是更新同一单（单号 X 不变，不会多出一条）」）
          **一字未改**，只是全部搬到了层内 ⇒ 验收串继续成立、只换了载体。
       ⚠️ 这层只负责"确认/取消"；「返回修改」不动任何已填数量（见 `cancelConfirm()`）；
          「去查看」（改单退出到「我的提交」）见 `goMine()`。 */
    const okConfirm = await this._askConfirm({ low, dup })
    if (!okConfirm) return
    this.setData({ submitting: true, pendingSubmit: false })
    try {
      // v108-fix: 不再传 price/role（铁律①报单人不看金额；role 由后端按 token 校验）
      // A 方案：携带 period_id，后端校验期次并按其 order_start 落 order_date（对齐到货窗口）
      const items = cart.map(c => ({
        product_id: c.id, product_name: c.name, spec: c.spec,
        unit: c.unit, quantity: c.qty
      }))
      const d = await request('/api/forecast-submissions', 'POST', { store, items, period_id: period.id })
      const total = (d && d.total_qty != null) ? d.total_qty : cart.reduce((s, c) => s + c.qty, 0)
      // 后端会把「已停售」「不属于本期清单」的商品挡在库外并分别回传；
      // 两类都同步从「上次报单」快照里剔除 —— 否则下次一键带入又会带进来、又被拦一次。
      //   · skipped_inactive     —— 商品已停售（2026-09-12）
      //   · skipped_out_of_scope —— 商品不属于本期清单（v215；典型来路是
      //                             「一键带入上次报单」把**上一期**的商品带了进来）
      const skipped = (d && d.skipped_inactive) || []
      const skippedScope = (d && d.skipped_out_of_scope) || []
      const skippedSet = new Set(skipped.concat(skippedScope))
      const kept = cart.filter(c => !skippedSet.has(c.name))
      track(EVENTS.SUBMIT, { store: store.name, qty: total })
      /* v224：提交时间一律取**本机本地时间**。
         原实现用 `new Date().toISOString()` —— 那是 **UTC**，比北京时间早 8 小时，
         而它正是「本期已报（{{at}}）」与「上次报单（{{at}}）」两处**给用户看的时间**
         ⇒ 用户看到的报单时间永远比实际早 8 小时（本项目已知的 `created_at` UTC 家族问题，
         只不过这一处直接摆在用户眼前）。 */
      const _p2 = (n) => (n < 10 ? '0' + n : '' + n)
      const _now = new Date()
      const at = _now.getFullYear() + '-' + _p2(_now.getMonth() + 1) + '-' + _p2(_now.getDate())
               + ' ' + _p2(_now.getHours()) + ':' + _p2(_now.getMinutes())
      const sid = (d && (d.id || d.submission_id)) || ''
      const isUpdate = !!(d && d.created === false)   // false = 改的是已有那一单
      const _names = (arr) => arr.slice(0, 2).join('、') + (arr.length > 2 ? ' 等' : '')
      // 2026-09-06：提交成功后**不再清空**——数据留在页面上，方便查看/微调/下期沿用
      try {
        const snapshot = {
          periodId: period.id, periodName: period.name || '',
          at,
          count: kept.length, qty: total,
          items: kept.map(c => ({ id: c.id, name: c.name, spec: c.spec, unit: c.unit, qty: c.qty,
                                  brand_key: String(c.brand_key || '') }))
        }
        wx.setStorageSync(this._lastKey(), snapshot)
        wx.setStorageSync(this._subKey(), { sid, count: kept.length, qty: total, at })
      } catch (e) { console.warn('[fill] save last order failed:', e) }
      this.refreshBanners()
      // v759：刚提交完，服务端这一单的项数/件数变了 ⇒ **必须**强制重拉，不能走 key 去重
      //   （同店同期次 key 没变，去重会让横幅一直报提交前那个件数）。
      this.refreshServerSub(true)
      /* v224 **方案 A**：不再用 `wx.showModal` 报成功。
         为什么换掉 —— 弹窗按设计**会自己消失**，消失之后页面上剩下的还是一个
         「提交预报」按钮（数据有意不清空），于是"到底提交成功没有"重新变成不可知。
         现在两层：① 一条短暂的 success toast（立即的对勾，与提交动作在时间上分开）；
                  ② 一张**不会消失**的结果卡，渲染在刚点过的那个位置（底部固定区）。
         结果卡字段 = 核对"这一单对不对"真正要的四件事（单号/门店期次/项件/时刻）
         ＋ 被自动跳过的商品（不说出来，用户就会以为全报上去了）。 */
      this.setData({
        pendingSubmit: false,
        cartOpen: false,
        submitError: null,
        submitResult: {
          sid, isUpdate,
          storeName: store.name || '',
          periodName: period.name || period.display || '',
          count: kept.length, qty: total, at,
          skipInactiveText: skipped.length ? _names(skipped) : '',
          skipScopeText: skippedScope.length ? _names(skippedScope) : ''
        }
      })
      wx.showToast({ title: '提交成功', icon: 'success', duration: 1200 })
    } catch (e) {
      // v224：此处**不再自己决定怎么报错**，统一抛给 `submit()` 的 `_showSubmitError` 分级。
      // 原实现在这里把**所有**失败都当成网络问题（`pendingSubmit: true` +「已存草稿」）⇒
      // 400/403/409 这些"改数据才能解决"的失败被登记成"待补传"：每次进页面自动重试一次、
      // 每次必然再失败一次，而真正的原因用户一次都没看到。
      throw e
    }
  },

  /* M11: 离线/失败草稿一键补传（购物车已持久化在 Storage，直接重新提交） */
  resumeDraft() {
    if (!this.data.cartCount) { this.setData({ pendingSubmit: false }); return }
    this.submit()
  },
  /* 查看我的报单（mine 在 tabBar 内；summary 已移出 tabBar，只能 navigateTo） */
  goSummary() {
    wx.switchTab({ url: '/pages/mine/mine' })
  },
  clearCart() {
    this.cartMap = {}
    this.syncCart()
    this.clearRowQty()
    this.setData({ pendingSubmit: false, submitResult: null, submitError: null, cartOpen: false, sampleInfo: null })
  },

  /* v433：常驻「一键清空」入口（prod-head 右上角，cartCount>0 时显示）。
     🔴 破坏性操作（清掉所有已填数量，不可撤销）⇒ 先确认再清，避免销售手滑把半张单清空。
     确认后直接复用 clearCart()（已是"清空全部"的完整实现：cartMap 置空 + 行内 qty 归零 + 清提交/草稿态）。 */
  onClearAll() {
    if (!this.data.cartCount) return
    wx.showModal({
      title: '清空已填数量',
      content: '确定清空本次已填报的 ' + this.data.cartCount + ' 项 / ' + this.data.cartQty + ' 件吗？清空后需重新填写，且不可撤销。',
      confirmText: '清空',
      confirmColor: '#ff3b30',
      cancelText: '取消',
      success: (res) => { if (res.confirm) this.clearCart() },
    })
  },

  /* 清空所有行内已填数量（提交成功 / 清空购物车后） */
  clearRowQty() {
    const patch = {}
    this.data.products.forEach((p, i) => { if (p.qty) patch['products[' + i + '].qty'] = 0 })
    if (Object.keys(patch).length) this.setData(patch)
  }
})
