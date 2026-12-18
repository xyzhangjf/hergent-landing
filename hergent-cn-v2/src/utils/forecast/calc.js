import { fmtBox } from './format.js'

// v184d：**报单金额的计价基准 = 进价（元/箱）**。
// 🔴 v226b 收紧：只认 `factory_price`，**不再回退 `purchase_price`**。为什么必须收紧：
//   · 量纲：`purchase_price` 是**元/小单位**（生产实测 `factory_price = pp × perCase × 0.9`，46/46 成立），
//     而本函数返回值要乘 `rowFinalQty`（**箱数**）⇒ 回退会让金额**差一个 perCase 倍**（10~36 倍）。
//   · 语义：`purchase_price` 生产实测 **56/56 == `sale_price`**（其中 46/46 还 == `dist_price`）
//     ⇒ 它存的是「卖给门店的价」，压根不是进货成本；拿它当进价是在说假话。
//   · 生产影响：命中 10 个商品，而它们 `pp == sp` 逐个全等 ⇒ **金额数值零变化**
//     （回退 pp 与回退售价本就等价），只是界面从「缺规格」如实改成「缺价」。
// ⚠️ 与「档案完整性」口径的区别（**别把两件事混成一件事**）：
//   `ProductArchive.fpEff()` 与后端 `db.factory_price_sql` **仍保留**回退 —— 它们回答的是
//   「这个商品档案里有没有录过价格信息」（用于列表展示与缺价计数/闸门），**不是**「算金额用多少钱」。
//   同一个词「进价」在两个问题下答案不同，是有意的；改任意一处前先想清问的是哪一个。
export function factoryPrice(r) {
  return Number(r?.factory_price || 0)
}

/* v189：规格 → **每箱小单位数**（「合计(箱) = 合计(小单位) ÷ 规格」里那个「规格」的唯一实现）。
   🔴 原四处都写 parseFloat(spec)，取到的是**净含量**、不是每箱数：
        parseFloat('200g*12') = 200（克）、parseFloat('1500ML*6桶') = 1500 ⇒ 箱数被缩小 250 倍。
        生产只读实测（期次 9）：规格 200g*12 的 24 件 → 算出 **0 箱**（正确应为 2；该期合计 0 → 3）。
   🔴 为什么不能「先合计小单位、再除以某个规格」：生产档案 288 个商品里 **192 个规格是描述串**
        （'250g*24瓶' / '90g*8杯*12组' / '210g*10瓶*6提手提装'）、**30 个为空** —— 规格异构时
        该式**没有定义**。成立的唯一定义是**逐行除、再相加**（见 rowBoxes），本函数只负责那一「除」。
   规则（对全量档案逐一验过）：
     ① 取规格串里**最后一个**数字 = 每箱小单位数（250g*24瓶→24、100g*8杯*12组→12、1500ML*6桶→6）；
     ② 报单单位(unit)也在规格里出现、且比末位更靠前（更细）时按层级相乘：
        100g*8杯*12组 且 unit=杯 → 8×12 = 96（1 箱 = 12 组 = 96 杯）；
     ③ 纯数字规格（'12'）即其本身；
     ④ 不含任何数字 → 0（缺规格 ⇒ 不换算，界面走「缺规格」分支，**不静默当 1**）。 */
/* v222（2026-09-21）：换算的**数据源**改为「商品档案优先 → 规格解析回退」——尺度与语义**完全不变**
   （仍返回「1 个大单位 = 多少个小单位」= 每箱小单位数；报单单位落在中/大单位层时按层级折算）。
   🔴 为什么改：规格串是**自由文本**，生产实测三类翻车 ——
      · 净含量被当成装箱数：'340G' ⇒ 340 瓶（与真值 12 差 **28.3 倍**）；
      · 末位数字不是装箱数：'195g×24盒（130g+65g）' 被末位抓成 **65**；
      · 空规格 28 个 ⇒ 连箱数都算不出（界面显示「缺规格」）。
     而 `products.large_ratio/medium_ratio` **结构化、有来源**（import_zhoupu.py 读舟谱「大单位换算」，
      与本轮舟谱档案逐值比对 **96.8% 一致**），且**已被定价引擎消费**（domain/pricing_engine.py）。
   🔴 权威唯一性：这是「1 件 = 24 瓶」在本系统的**唯一权威**；`unit_conversions` / `unit_archive`
      在生产上都是 **0 行空表**、**不得反向写入**（同一事实存两份必然漂移）。
   🔴 判据是 `large_ratio > 0`，**不是** `has_multi_unit` —— 实测该标志位漏标 9 条，拿它当判据会静默漏商品。
   🔴 三级尺度以**档案**为准（规格串只是兜底）：报单单位 == 大单位 ⇒ 1；== 中单位 ⇒ lr/mr；
      其余（更细/未知名）⇒ lr。**回退只在档案无换算时发生**，逐字保留 v189 规则，不做「先猜再看」。
   参数 `arc` = 行对象（含 large_unit/large_ratio/medium_unit/medium_ratio，由 /api/products/grid 下发）；
      **不传 ⇒ 完全回到 v189 行为**（供测试与未配套升级的调用方，不静默按 1 算）。 */
export function perCase(spec, unit, arc) {
  // ① 档案换算优先（唯一权威）
  const lr = arc ? (Number(arc.large_ratio) || 0) : 0
  if (lr > 0) {
    const u0 = String(unit == null ? '' : unit).trim()
    const lu = String(arc.large_unit == null ? '' : arc.large_unit).trim()
    const mu = String(arc.medium_unit == null ? '' : arc.medium_unit).trim()
    const mr = Number(arc.medium_ratio) || 0
    if (u0 && lu && u0 === lu) return 1                    // 按大单位（件/箱）报单 ⇒ 1 个 = 1 箱
    if (u0 && mu && u0 === mu && mr > 0) return lr / mr    // 按中单位报单 ⇒ 1 箱 = lr/mr 个中单位
    return lr                                              // 按小单位报单（当前生产全部命中此支）
  }
  // ② 回退：规格串解析（v189 规则，逐字保留）
  const s = String(spec == null ? '' : spec)
  // 「数字 + 紧随其后的单位字串」分段（'*' / 'x' / '×' 只作分隔）
  const segs = []
  const re = /(\d+(?:\.\d+)?)\s*([^\d\s*×xX·]*)/g
  let m
  while ((m = re.exec(s))) {
    const n = parseFloat(m[1])
    if (n > 0) segs.push({ n, u: String(m[2] || '').trim() })
  }
  if (!segs.length) return 0                        // ④ 无数字
  const last = segs[segs.length - 1]
  if (segs.length === 1 && !last.u) return last.n    // ③ 纯数字规格
  if (!last.u) return last.n                         // 末位无单位（'500g*12'）⇒ 它就是每箱数
  const u0 = String(unit == null ? '' : unit).trim()
  if (!u0 || u0 === last.u) return last.n            // ① 同单位 / 报单单位缺失
  const i = segs.findIndex(x => x.u === u0)
  if (i >= 0 && i < segs.length - 1) {               // ② 报单单位更细 ⇒ 层级相乘
    return segs.slice(i).reduce((p, x) => p * x.n, 1)
  }
  return last.n
}

/* v207：箱数换算的**唯一实现**（不含取整）—— rowBoxes / 只读表行构造 / 编辑格子回写共用这一处。
   🔴 为什么去掉 Math.round（原 v184e 写法。用户 2026-09-19 报障：期次 14 / 永辉东津店
       的报单「合计(小单位)」有 9、「合计(箱)」却是 0）：
       报单数量按**最小销售单位**录入（瓶/杯/组/袋），「合计(箱)」= 数量 ÷ 每箱小单位数
       **可以是小数** —— 这是用户 2026-09-13 已拍板的口径（`件数 = 数量 ÷ 规格`，明确可为小数）。
       旧实现先 Math.round ⇒ 不足半箱的行被抹成 **0**；更贵的是连带
       `下单金额 = 最终下单(箱) × 单价(进价/箱)` 一起变 0，而「单价(进价/箱)」列本身不为 0
       ⇒ 用户只看到金额栏凭空归零，看不出是哪一步丢的。
   🔴 取整**只发生在「最终下单」**（见 rowFinalQty），理由：厂商不拆零发货。
   ⚠️ 保留 **3** 位小数（不是 2 位）：185ml×24瓶 报 3 瓶 = 0.125，2 位会显示成 0.13。
      用户自己的报单 Excel 里「件数」就是 3 位（实锤：3.625）⇒ 同精度便于逐行对账。 */
export function boxesOf(total, spec, unit, arc) {
  const pc = perCase(spec, unit, arc)
  const t = Number(total) || 0
  if (!(pc > 0) || !t) return 0
  return Math.round(t / pc * 1000) / 1000
}

// v184e / v207：合计(箱) —— 与只读表「合计(箱)」列、rowFinalQty（最终下单）、下单金额同源。
//   v188 仅改列名（原「件数(箱)」），公式与 key(`boxes`) 不变。
//   v189 修「规格」的取法：parseFloat(spec) 取的是净含量 ⇒ 改走 perCase（唯一实现）。
//   v207 去掉取整（抹零元凶）—— 见 boxesOf 上方说明。
export function rowBoxes(r) {
  if (!r) return 0
  const total = rowTotalForBox(r)
  return boxesOf(total, r.spec, r.unit, r)
}

/* v661：换算「合计(箱)」时用的总量 —— 有分摊叠加就用「报量 + 分摊」，否则用后端权威 total。
   `r.total` 是后端 `SUM(quantity)`（只读行才有），它**不含**分摊 ⇒ 不能直接拿来算。
   v895：**导出**。分摊面板的「按整箱向下/向上」必须先拿到「报单量（小单位）」才能反算
   那个整数箱对应的加减单量（`F×pc − B`）；若在那里改写成 `rowBoxes(r) × pc`，
   就多经过一次 3 位小数四舍五入 ⇒ 反算出来的预填值与格子里的预填值差一瓶。
   ⇒ 分母只认这一处，面板直接复用。 */
export function rowTotalForBox(r) {
  if (!r) return 0
  if (r.total != null && !rowHasAlloc(r)) return Number(r.total) || 0
  return rowSumAll(r)
}

/* v207：某一行的「合计(箱)」**换算不出来**（有报单但商品档案没规格）—— 全站**唯一判据**。
   boxText（单元格文案）、boxMissingRows（表尾未计入行数）、单元格警示样式 全部引用它。
   ⚠️ 绝不在别处再写一遍这个条件：两处判据一旦漂移，就会出现「表尾说有 2 行缺规格、
      单元格却一个都没标」这种自相矛盾的界面。 */
export function boxMissing(r) {
  if (!r) return false
  const total = rowTotalForBox(r)
  return total > 0 && !(perCase(r.spec, r.unit, r) > 0)
}

/* v207：「合计(箱)」的**显示取值** —— 把「缺规格」与「真的是 0」分开。
   缺规格时 perCase 返回 0 ⇒ 根本换算不出来；若照常显示 0，用户看到的就是「报了单却 0 箱」，
   与本次报障**长得一模一样、根因完全不同**（一个是取整抹零、一个是商品档案没规格）。
   与 perCase 规则④「缺规格 ⇒ 不换算，界面走「缺规格」分支，不静默当 1」一致。 */
export function boxText(r) {
  if (!r) return '—'
  return boxMissing(r) ? '缺规格' : fmtBox(rowBoxes(r))
}

/* 🔴 v223（2026-09-21）：**单价(进价/箱) = 商品档案的进价本身，不做任何乘除。**
   轨迹 —— 三轮都在调「乘多少」，没人质疑「该不该乘」：
     v184e 写 `进价 × parseFloat(规格)`（取到的是净含量）；v189 把「规格」换成每箱小单位数（1500ML*6桶 由 ×1500 变 ×6）；
     v222 把「每箱小单位数」的数据源从规格解析换成档案换算 —— 三次都没动那个「×」。
   🔴 事实：`products.factory_price` 的单位**就是「元/箱（大单位）」**，不是「元/小单位」。三条**互相独立**的数据逐条吻合：
     ① `进价 ÷ large_ratio` = 每小单位成本，再 `÷ 0.9` = 档案 `dist_price`
        （1494: 75÷15=5.00 → 5.5556 ✓；1454: 124.80÷24=5.20 → 5.7778 ✓；1477: 94.80÷12=7.90 → 8.7778 ✓；1539: 62÷8=7.75 → 8.6111 ✓）
     ② `sale_order_items.unit_price` **逐字等于** `dist_price`（1494 全部 389 行 = 5.5556；1454 227 行 = 5.7778；1539 343 行 = 8.6111）
     ③ 反证：若进价是「元/小单位」，1494 一箱成本 = 75 × 15 = 1125 元，而门店买一箱只付 83.33 元 ⇒ **卖一箱亏 1041 元**，不可能
   旁证（后端同口径）：`domain/pricing_engine._get_standard_price` 写 `大单位价 = sale_price × large_ratio`
     ⇒ **`sale_price` / `purchase_price` / `dist_price` 是「元/小单位」，只有 `factory_price` 是「元/大单位」**。
   ⇒ 再乘 perCase 就是把「元/箱」又乘一次每箱单位数 ⇒ **单价与金额同时被放大 perCase 倍**
     （1454 曾显示 124.80 × 24 = 2995.20，真值 124.80，放大 24 倍）。这正是 v217「价格被放大」诊断出的那个根，v223 才真正修掉。
   ⚠️ 单价**不再依赖 perCase** ⇒ 缺规格的行也照样显示单价；但箱数仍算不出来 ⇒ 金额仍走「缺规格」（见 amountValue 守卫）。
   v190：**自动价** = 换算的唯一实现，供 pricePerCase 与录入框占位提示共用。
     结果归一化到「分」：进价是浮点（`62/0.9` 这类），不归一就会出现
     「界面上写着 3840.00、金额却是 3839.9996 累出来的」——用户拿去对账差几分钱。这是**计价精度**，不是掩盖误差。
   ✅ v226b 已收紧（原遗留项）：`factoryPrice()` 不再回退 `purchase_price`（元/小单位） —— 见其定义处注释。
     命中 10 个商品、`pp == sp` 全等 ⇒ **金额数值零变化**；文案由「缺规格」改为更前置、更准确的「缺价」
     （它们既没箱价、也没规格，先缺的是价）。要让它们能算金额，须在**商品档案**按「元/箱」补一个进价。 */
export function priceAuto(r) {
  const fp = factoryPrice(r)
  if (fp <= 0) return null                      // 缺价
  return Math.round(fp * 100) / 100
}

/* v190：「单价(进价/箱)」取值 = **手工录入优先**，否则自动价。
   录入值是权威 —— 直接用它（同样归一到分，钱只到分位），不再经进价回算，
   免得「填 100、保存后显示 99.9996」。
   🔴 2026-09-18 口径变更（用户拍板「**只在本期生效**」）：手工价随报单落进
   `forecast_extra_qty.case_price`（唯一键含 产品×期次）⇒ 只影响本期；
   **不再反推写回商品档案** —— 写档案会改掉**所有期次**的金额。
   要在别期也用这个价，就在那一期自己再填一次。
   🔴 v191b（同日稍晚，用户拍板「**直接延用上一期，不加按钮**」）⇒ 取值链由两级变**三级**：
       ① 本期手工录入（`r.casePrice`，随 save-matrix 落库、只在本期生效）
       ② **沿用**：本期之前**最近一次录入**过的价（`r.casePriceInherit`，后端随 summary 下发）
       ③ 都没有 ⇒ 按商品档案进价自动算（`priceAuto`）
   ②是**只读参考值，绝不落库** —— 不碰档案、也不写本期记录 ⇒「没填」不会被保存成「填过」，
   清空输入框即可撤销（回落到 ②/③）。 */
export function priceInherit(r) {
  const iv = Number(r && r.casePriceInherit)
  return iv > 0 ? Math.round(iv * 100) / 100 : null
}

/* v191b：沿用来源的期次标签（后端下发 last_case_period_start/end，形如 2026-08-30 / 2026-09-15）。
   纯展示，不参与任何计算；同一年只给「月/日」，跨年或非本年带上年份。 */
export function inheritPeriodLabel(ps, pe) {
  const p = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''))
    return m ? { y: m[1], t: m[2] + '/' + m[3] } : null
  }
  const a = p(ps)
  const b = p(pe) || a
  if (!a) return '上一期'
  if (b.y === a.y && a.y === String(new Date().getFullYear())) return a.t + '–' + b.t
  return a.y + '/' + a.t + '–' + b.t
}

export function pricePerCase(r) {
  const cv = Number(r && r.casePrice)
  if (cv > 0) return Math.round(cv * 100) / 100   // ① 本期手工录入
  const iv = priceInherit(r)
  if (iv != null) return iv                        // ② 沿用上一期录入的价（不落库）
  return priceAuto(r)                              // ③ 按商品档案进价自动算
}

/* v190：录入框灰字占位 —— 未手工录入时显示「**当前实际生效的价**」，让用户一眼知道现在按多少算；
   缺价则直接说明，而不是留一个空白框让人猜。
   ⚠️ v191b：占位值改用 `pricePerCase`（= 生效值）而不是只给 `priceAuto`（自动价）——
   生效值还可能是「沿用上一期录入的价」，只显示自动价会与旁边「下单金额」列对不上（同屏两个口径）。
   来源差异放在 `title` 里说清（见 priceTitle），灰字本身不区分来源。
   ⚠️ v223：单价已不依赖 perCase ⇒ 空态**只剩「缺价」一种**（原「缺规格」分支成了死代码，已删）；
     缺规格的提示仍在「合计(箱)」列（boxText）与金额列（amountValue 守卫）里出现，没有丢信息。 */
export function pricePh(r) {
  const eff = pricePerCase(r)
  if (eff != null) return eff.toFixed(2)
  return '缺价，请填'
}

/* v190：来源必须可自证 —— 手工价与自动价不得长得一样。
   v191b：三级来源各一句，且「沿用」态要点名**是哪一期的**录入价（否则老板会以为是自己本期填的）。
   沿用态同样只进灰字占位：不实填、不加粗 ⇒ 一眼能与「本期手工录入」区分开。 */
export function priceTitle(r) {
  const a = priceAuto(r)
  const cv = Number(r && r.casePrice)
  const iv = priceInherit(r)
  let head
  if (cv > 0) {
    head = '本期手工录入价（只在本期生效：本次报单按这个价算金额，不写回商品档案，也不影响其他期次）'
  } else if (iv != null) {
    head = '沿用「' + (r.casePriceInheritPeriod || '上一期') + '」录入的价 ¥' + iv.toFixed(2)
      + '/箱 —— 本期不用重填；直接填数即可改，清空则回到档案自动价'
  } else {
    head = '按商品档案的进价：进价本身就是「元/箱」，直接作为单价(进价/箱)。可直接录入覆盖。'
  }
  return head + (a != null ? `\n自动价 ¥${a.toFixed(2)}/箱` : '')
}

/* v184e：下单金额(进价)（元）= 最终下单(箱) × 单价(进价/箱)；缺价或缺规格返回 null（界面显示「缺价/缺规格」）。
   🔴 v223 补第二道守卫：单价改回「进价本身」后**不再依赖 perCase**，若这里仍只看 `pricePerCase`，
      缺规格的行会算出 `rowFinalQty(=0) × 单价 = 0.00` —— 与旁边「合计(箱)」写着「缺规格」自相矛盾，
      而且会被当成本期真的一分钱没有。⇒ 与 `perCase` 规则④「缺规格不静默当 1」同判据，显式返回 null。 */
export function amountValue(r) {
  const pc = pricePerCase(r)
  if (pc == null) return null
  if (!(perCase(r.spec, r.unit, r) > 0)) return null   // v223：缺规格 ⇒ 箱数无从换算 ⇒ 金额也谈不上
  return rowFinalQty(r) * pc
}

export function rowSum(r) {
  return Object.values(r.qtyByUnit || {}).reduce((s, v) => s + (parseInt(v) || 0), 0)
}

/* ── v661：分摊结果叠加层（用户 2026-10-24 拍板「门店列直接显示最终量」）──────────
   用户原话：「分摊数量没有回填」→ 补问后确认：他要的是**各门店那一列**出现分摊后的量
   （例：东津报 3 箱 + 分到 2.5 箱 ⇒ 那格显示 5.5 箱）。

   🔴 为什么是**显示层叠加**而不是把量写进 `qtyByUnit`：
      写进去就等于改写了业务员报的原始量，且 `forecast_extra_alloc.reported_box`
      下一次就会以"已被改过的量"为基准 ⇒ 再分摊一次会在定稿上**再加一遍**（无解的死循环）。
      叠加层则以**报单原值**为基准 ⇒ 天然幂等、清除本期占比即归零、随时可撤销。

   行上的两个字段（都由 `Forecast.vue::applyAllocToRows` 写入，**均非持久化**）：
     · `r.allocByStore` = { 门店名: 数量 }，已换算成与 `qtyByUnit` **同单位**（最小单位）
     · `r.allocTaken`   = { 门店名: true }，用户手动改过那一格 ⇒ 视为接管，不再叠加
   ⚠️ 判据必须走 `allocOfStore`（它统一处理 `allocTaken`），别在别处直接读 `allocByStore`。 */
export function allocOfStore(r, store) {
  const m = (r && r.allocByStore) || null
  if (!m || !store) return 0
  if (r.allocTaken && r.allocTaken[store]) return 0
  const v = Number(m[store])
  return isFinite(v) ? v : 0
}
export function allocSum(r) {
  const m = (r && r.allocByStore) || null
  if (!m) return 0
  let s = 0
  for (const k of Object.keys(m)) s += allocOfStore(r, k)
  return s
}
/* 本行是否真的叠加了分摊（= 门店列已含加单）。为真时「合计(箱)」已包含加单，
   「最终下单」就**不能**再 + extraQty，否则同一笔加单会被算两遍。
   🔴 v915（2026-11-15 用户拍板）：分摊**只服务加单**（`allocSum` 恒 ≥ 0）。
      减单（尤其"仓库有货所以少订"那种）一律不分摊 —— 门店提货量保持报单原值，
      差额只体现在「最终下单」上。判据收口在 `Forecast.vue::buildAllocMap`（只写 > 0 的格）。 */
export const rowHasAlloc = (r) => allocSum(r) !== 0

/* v896（用户 2026-11-15 提出）：把小单位分摊量强制成**整数**（最大余数法）。
   🔴 业务事实：瓶/组/袋**不可再拆**。后端 `allocate(total_delta)` 是箱级浮点算法
      （−4 瓶 ⇒ −0.333 箱，按占比给 3 家 ⇒ 每家 −0.111 箱），×pc 换回小单位就是
      −1.333 / −1.333 / −1.333 瓶 —— 报表上凭空把瓶子切开了，用户明确不接受。
   ✅ 算法（与财务分钱同一套）：每家先取整，余下的零头按「小数部分」从大到小依次 +1，
      直到合计正好等于 round(Σ输入) ⇒ **每人整数、总量守恒**（不多一瓶也不少一瓶）。
      用户拍板：零头给「小数部分最大的那家」（并列时按表内顺序，稳定可复现）。
   ⚠️ 只做修匀、不做重新分配：后端因「有人报量不够被夹到 0」而分不满的部分，
      本函数不会凭空补出来（Σ 就只等于实际分出去的量）—— 分不满必须由面板显式说出来。
   ⚠️ 混号（同时有加有减）不属于分摊的正常输出，遇到时退化为逐项四舍五入，绝不乱搬。 */
export function intAllocSmall(list) {
  const a = (Array.isArray(list) ? list : []).map(v => Number(v) || 0)
  if (!a.length) return []
  const hasPos = a.some(v => v > 1e-9)
  const hasNeg = a.some(v => v < -1e-9)
  if (hasPos && hasNeg) return a.map(v => Math.round(v))
  const sign = a.reduce((s, v) => s + v, 0) < 0 ? -1 : 1
  const abs = a.map(v => Math.abs(v))
  const target = Math.round(abs.reduce((s, v) => s + v, 0))
  const ints = abs.map(v => Math.floor(v + 1e-9))
  let rest = target - ints.reduce((s, v) => s + v, 0)
  if (rest > 0) {
    const order = abs.map((v, i) => ({ i, f: v - Math.floor(v + 1e-9) }))
      .sort((x, y) => (y.f - x.f) || (x.i - y.i))
    for (let k = 0; k < rest; k++) ints[order[k % order.length].i]++
  } else if (rest < 0) {
    const order = abs.map((v, i) => ({ i, f: v - Math.floor(v + 1e-9) }))
      .sort((x, y) => (x.f - y.f) || (x.i - y.i))
    for (let k = 0; k < -rest; k++) {
      const i = order[k % order.length].i
      if (ints[i] > 0) ints[i]--
    }
  }
  return ints.map(v => v * sign)
}
/* 合计(小单位) 的**显示口径**（含分摊）。`rowSum` 保持纯净不变 —— 它被 40+ 处
   （含保存后的下单载荷）调用，改它会连带把"报单量"的含义改掉。 */
export const rowSumAll = (r) => rowSum(r) + allocSum(r)

// 「最终下单」唯一口径（用户口径 2026-09-15 订正）：**报单合计 + 加单**，不区分是否定稿。
//   - 基准：只读主表行带后端权威 total（=SUM(quantity)）；编辑态草稿行无 total → 回退 rowSum（单元求和）。
//   - 加单兼容两种存法：只读态 extra_qty（后端 forecast_extra_qty）/ 编辑态 extraQty（本地草稿）。
//   ⚠️ 本函数是全站唯一实现 —— 模板显示 / 列统计 / 列筛选 / aria / 复制报单 / 下单金额 全部走它。
//      改口径只改这里一处。（旧实现按「已定稿取 final_qty、未定稿取 0」分支，与显示口径并不一致。）
export const rowExtraQty = (r) => Number(r && (r.extra_qty != null ? r.extra_qty : r.extraQty)) || 0

/* ══════════════════════════════════════════════════════════════════════════
   v895（2026-11-15 用户拍板）· 「加减单」改成**小单位**，取整方向可整期切换

   用户原话：「把『加单（箱）』改成『加减单（小单位）』，以小单位来加减单；
   最终下单目前的逻辑是向上取整，改成向下取整，并在加减单这一列把减掉的量预填进去，
   用负数红字表示」；「有的用户习惯向上取整」⇒ 整期开关。

   ── 一条恒等式把三件事绑死（**改任何一处前先读这段**）──────────────
        B = 报单量（小单位，整数）
        pc = 每箱数（perCase，唯一实现）
        F = 最终下单(箱) = 取整(B ÷ pc)          ← 方向由 roundDirOf(r) 决定
        E = 加减单(小单位) = F × pc − B          ← 恒等于「整箱对齐差额」
      ⇒ `F × pc = B + E` **恒成立**，且 E 一定能被 pc 整除。
         这是「预填 / 手填 / 分摊」三者不打架的地基：加减单不是一个自由量，
         它只是「最终下单箱数」的另一种写法。

   ── 预填为什么是**派生值**而不是写进 `extraQty` ─────────────────────
     写进字段就有两个死结：① 和手填打架（谁是准的？）；② 报单量一改就过期
     （小程序补报一条，预填还挂在上一个数上，且**零报错**）。
     派生值天然没有这两个问题：B 变 ⇒ E 自动跟着变。
     落库只在**保存**那一刻发生（见 extraSaveBox），且写进去的值 == 预填值
     ⇒ 下次加载判据仍是「auto」（见 extraIsAuto 的幂等说明），不会退化成"人工值"。

   ── 手工值怎么和预填区分（不用新增字段）──────────────────────────
     判据：|手工值 − 预填值| < 0.5 个小单位 ⇒ 视为「还是系统那个数」，仍按 auto 处理。
     · 用户没动过 ⇒ 相等 ⇒ auto ⇒ 报单量变了会跟着重算（正确）
     · 用户改过 ⇒ 不等 ⇒ manual ⇒ 不再被覆盖（正确）
     · 用户恰好填了一模一样的数 ⇒ 判成 auto —— 唯一副作用是"报单量再变时会跟着变"，
       而那正是他要的结果。**用一条判据换掉一个字段，且两边都给出正确行为。**
   ══════════════════════════════════════════════════════════════════════════ */

/** 取整方向：'down'（默认，2026-11-15 起）/ 'up'（旧行为，习惯向上的人整期切） */
export const roundDirOf = (r) => (r && r.roundDir === 'up' ? 'up' : 'down')

/* 取整到整数箱。`±1e-9` 是浮点护栏：72/24 可能算成 3.0000000000000004，
   不加护栏 floor 会掉到 2、ceil 会跳到 4（v207 踩过，注释留在原处）。 */
function roundBoxToInt(box, dir) {
  const v = Number(box) || 0
  return dir === 'up' ? Math.ceil(v - 1e-9) : Math.floor(v + 1e-9)
}
/* 就近对齐到整箱（手工加减单用）：离哪边近取哪边；正好半箱时按本期方向。
   为什么手工值不按 roundDir 一刀切：用户填 +10 瓶是「想多要」，向下取整会变成
   「少订」，与他的意图相反。就近 = 两边都不违背意图，且平局仍尊重本期方向。 */
function nearestBox(box, dir) {
  const v = Number(box) || 0
  const f = Math.floor(v)
  const d = v - f
  if (d < 0.5 - 1e-9) return f
  if (d > 0.5 + 1e-9) return f + 1
  return dir === 'up' ? f + 1 : f
}

/* 手工填的加减单（**小单位**）。库/`r.extraQty` 里存的仍是**箱**（4368 行历史，
   v895 用户拍板「仍存箱、界面换算」）⇒ 显示时乘 pc，写入时除 pc，只在这一处换算。
   pc 缺失（缺规格）时返回 0 —— 换算不出来就不装作有数，与 boxMissing 同一纪律。 */
export const extraManualSmall = (r) => {
  if (!r) return 0
  const pc = perCase(r.spec, r.unit, r)
  if (!(pc > 0)) return 0
  const bx = rowExtraQty(r)
  if (!bx) return 0
  return Math.round(bx * pc)
}

/* 系统预填的加减单（小单位）= 向下取整要"少订"的那点量（负数）或向上取整"多订"的（正数）。
   🟢 只在「没有手工值、也没叠加分摊」时才是当前显示值 —— 判据见 extraShowSmall。 */
export const prefillExtraSmall = (r) => {
  if (!r) return 0
  const pc = perCase(r.spec, r.unit, r)
  if (!(pc > 0)) return 0
  if (rowHasAlloc(r)) return 0          // 分摊已落进门店列 ⇒ 差额由 allocSum 表达，不再预填
  const B = rowTotalForBox(r)
  if (!B) return 0
  const F = roundBoxToInt(B / pc, roundDirOf(r))
  return Math.round(F * pc - B)
}

/* v1038（2026-12-18）· 加减单的「自动 / 手工」**持久标记**（`forecast_extra_qty.source`）
   ── 为什么不能再靠差值猜 ──────────────────────────────────────────────
     旧判据 `|手工值 − 当前预填| < 0.5` 把「旧预填」误判成「主管手填」：
       ① 主管把调整列贴到正好整箱 ⇒ B 变了、预填变成 0；
       ② 库里还躺着一笔上次保存写进去的旧预填（−3 瓶 = −0.125 箱）；
       ③ 旧判据算 |−3 − 0| = 3 ≥ 0.5 ⇒ 判成「手工值」⇒ 永远盖住正确预填，还向下取整。
     根因是「猜」：派生值和人工值长得一模一样。现改为显式留痕：
       · `'auto'`   = 系统预填（保存时落库的派生值，下次加载仍按**当前**合计重算）；
       · `'manual'` = 主管手填（锁定，不再被预填覆盖）；
       · 其余（旧数据 `'legacy'` / 空 / `'suggested-accepted'`）= 旧启发式兜底（历史行行为不变）。
     前后端可各自独立上线：后端没升级（不下发 extra_source）⇒ 空 ⇒ 退回旧启发式，不炸。 */
export const extraSourceOf = (r) => {
  if (!r) return ''
  const s = r.extraSource != null ? r.extraSource : r.extra_source
  return s == null ? '' : String(s).trim().toLowerCase()
}

/* 这一行的加减单是否仍是「系统预填」（= 用户没动过）。 */
export const extraIsAuto = (r) => {
  const man = extraManualSmall(r)
  if (!man) return true
  const src = extraSourceOf(r)
  if (src === 'auto') return true      // 显式：系统预填 ⇒ 永远按当前合计重算（不锁旧值）
  if (src === 'manual') return false   // 显式：主管手填 ⇒ 锁定
  return Math.abs(man - prefillExtraSmall(r)) < 0.5   // 旧数据：退回启发式
}

/* 保存载荷里的 `source`（与 extraSaveBox 同源，定义在 extraIsAuto 之后）。
   「手填」必须是**显式且确实与预填不同**的值；其余一律 auto —— 这样下次加载系统能自己重算。 */
export const extraSaveSource = (r) => {
  const man = extraManualSmall(r)
  if (man && !extraIsAuto(r)) return 'manual'
  return 'auto'
}

/* 🔴 加减单列的**唯一显示值**（小单位）。四个消费者全走它：
   单元格 / 表尾合计 / 只读态 / 分摊面板初始化。
   ⚠️ 顺序有讲究：分摊叠加 > 手工值 > 预填。分摊放最前是因为门店列已经含了分摊量，
      再把预填叠上去就是同一笔差额算两遍（v661 的原坑）。 */
export const extraShowSmall = (r) => {
  if (!r) return 0
  if (rowHasAlloc(r)) return Math.round(allocSum(r))
  const man = extraManualSmall(r)
  if (man && !extraIsAuto(r)) return man
  return prefillExtraSmall(r)
}

/* 用户手填 → 对齐整箱后的**实际**加减单（小单位）。见 nearestBox 注释。
   `intentSmall` = 输入框里那个人填的数（正=加、负=减）。 */
export const extraAlignSmall = (r, intentSmall) => {
  if (!r) return 0
  const pc = perCase(r.spec, r.unit, r)
  if (!(pc > 0)) return 0
  const B = rowTotalForBox(r)
  const v = Number(intentSmall) || 0
  if (!v) return 0                       // 清空 = 回到系统预填（不是"填了个 0"）
  const F = nearestBox((B + v) / pc, roundDirOf(r))
  return Math.round(F * pc - B)
}

/* 保存载荷里的 `extra_qty`（**箱**，与库表/后端同单位）。
   取值 = 当前显示值 ÷ pc，而不是 `r.extraQty` —— 预填没被写进字段，
   直接用 r.extraQty 会把"屏幕上明明有 −5 瓶"存成 0（定稿/分摊全部落空）。 */
export const extraSaveBox = (r) => {
  if (!r) return 0
  const pc = perCase(r.spec, r.unit, r)
  const man = rowExtraQty(r)
  if (!(pc > 0)) return man
  if (man && !extraIsAuto(r)) return man          // 手工值原样（已是箱）
  const s = extraShowSmall(r)
  if (!s) return 0
  return Math.round(s / pc * 1e6) / 1e6
}

export const rowFinalQty = (r) => {
  if (!r) return 0
  /* v184e：最终下单 = 合计(箱) + 加单(箱)（此前是 合计 + 加单（按件），与「合计(箱)」列脱节）。
     v207：补上**取整** —— 用户 2026-09-13 拍板「取整只发生在最终下单」，方向 = 商品级、默认**向上**。
       理由：**厂商不拆零发货** ⇒ 报了 3 瓶（=0.125 箱）实际下单就是 1 箱。
       不取整会有两个说不通的后果：① 「最终下单」出现小数箱，而这列是要拿去厂家系统下单的；
       ② `下单金额 = 最终下单(箱) × 单价(元/箱)` 会按 0.125 箱算钱 —— 现实中收不到这种货。
       ⚠️ `- 1e-9` 是浮点护栏：24/24 可能算成 1.0000000000000002，Math.ceil 会直接跳到 2 箱。
       ⚠️ 「按商品配置取整方向」**暂未实现** —— 商品档案里没有这个字段（`products` 无取整方向列），
          所以一律按默认向上。将来要支持，就在此处读 `r.round_dir`（'ceil' 向上 / 'floor' 向下）。
       ⚠️ 本函数是全站唯一实现（模板 / 列统计 / 列筛选 / aria / 复制报单 / 下单金额 / 返利达成 全走它）
          ⇒ 改口径只改这一处；但也意味着**改一次，全站一起动**。
     🔴 v661：有分摊叠加时**不再 + 加单** —— 分摊已经把加单分进各门店列，那些量已含在
        `rowBoxes` 里，再加一次就是把同一笔加单算两遍（22 箱的定稿会显示成 32 箱）。
        判据 `rowHasAlloc` 只看"这一行此刻是否真的叠加了分摊"，所以：
        填了加单但没分摊 ⇒ 老口径；分摊了但门店列还没叠加 ⇒ 老口径。两者都对。

     🔴 v895（2026-11-15）：取整方向从「一律向上」改为**按 roundDirOf(r)**（默认向下），
        且手工加减单改为**按意图就近对齐整箱**（见 nearestBox）。
        验算（B=77 瓶、pc=24、向下）：无手工 ⇒ floor(3.208)=3 箱；预填 = 3×24−77 = −5 瓶；
        用户填 +10 ⇒ 就近到 4 箱 ⇒ 显示 +19 瓶 —— 三条路径给出同一箱数，永不打架。 */
  const pc = perCase(r.spec, r.unit, r)
  const dir = roundDirOf(r)
  /* 缺规格：箱数无从换算（perCase=0）。沿用旧行为 —— 取整部分恒 0，手工加减单原样（箱）。 */
  if (!(pc > 0)) return roundBoxToInt(rowBoxes(r), dir) + rowExtraQty(r)
  /* 分摊已叠加：门店列含分摊 ⇒ 总量本身就该是整箱，只取整、不再叠手工值。 */
  if (rowHasAlloc(r)) return roundBoxToInt(rowBoxes(r), dir)
  const B = rowTotalForBox(r)
  if (!B) return 0
  const man = extraManualSmall(r)
  /* 手工值（含"恰好等于预填"的那种）一律走就近对齐 —— 它本身就是从整箱反推出来的，
     所以这条分支对 auto/manual 都给出同一个整数箱，方向参数只影响正好半箱的平局。 */
  if (man) return nearestBox((B + man) / pc, dir)
  return roundBoxToInt(B / pc, dir)
}
