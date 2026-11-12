/**
 * 业务口径单一事实源（W0 / T0）
 * ============================================================
 * 唯一依据：docs/五模块ERPNext对标差异与补齐计划-2026-11-11.md §4
 *   （2026-11-11 23:49 老板逐条拍板：含税 / 赠品不计销售额 / 维持移动加权 /
 *     资金区 W3 能力化且字段级优先 / 下线 2 个空态报表）
 *
 * 🔴 纪律（§4 开头原话）：T0／T3／T7／T8／T11 及所有报表取数一律以此为准；
 *    任何页面、接口、报表不得另立口径或提供「含税／未税切换」。
 *
 * 本文件只放**冻结口径**与只读访问函数，不放计算实现：
 *   · 含税价反算未税净额／税额属于 W1-T3，等 §4.4 两个技术参数确认后再落；
 *     现在写进去只会做出「字段加了、税额恒 0」的假上线（§4-C3）。
 *   · 报表公共口径层属于 W2-T8，届时接本文件，不另建常量。
 *
 * 对象全部 Object.freeze：改口径必须回到 §4 走拍板 + 改本文件，
 * 不允许在某个页面里就地覆盖一个值。
 */

export const CALIBER_VERSION = 'W0-2026-11-12'
export const CALIBER_DECISION_REF = 'docs/五模块ERPNext对标差异与补齐计划-2026-11-11.md §4'

/** §4.3 的 8 个冻结配置项。取值逐字对应规格表，禁止在此之外另立同名常量。 */
export const BIZ_CALIBER = Object.freeze({
  // 进价与售价统一按含税价录入；未税净额与税额由系统反算。禁止 tax_exclusive 选项（C2）。
  price_basis: 'tax_inclusive',
  // 按明细行计算、合计四舍五入到分，误差 ≤ 0.01 元；禁止按单头一次性反算（多行多税率会偏）。
  tax_rounding: 'line_then_round_cent',
  // 库存成本、毛利、经营利润一律取未税净额；禁止把含税额计入库存成本（C1）。
  cost_basis: 'net_of_tax',
  // 维持现状，不引入 FIFO 队列、不重算历史成本（决议 3）。
  valuation_method: 'moving_average',
  // 赠品行销售额 = 0、数量不进均单分母（决议 2 / C7）。
  free_item_sales: 'exclude',
  // 赠品成本默认归集到促销费用；此项老板未单独拍板，按推荐默认，可一句话推翻（R10）。
  free_item_cost: 'promotion_expense',
  // 字段级权限先验收通过，才允许解 BOSS_ROLES+lock（决议 4 / T12）。
  funds_unlock_wave: 'W3_after_field_level_acl',
  // 下线的空态报表**名字**（决议 5 / §4.5）。path 映射见 OFFLINE_REPORT_PATHS。
  empty_reports_offline: Object.freeze(['个性化报表', '库存上报分析']),
})

/** §4.3 的作用域／生效点／禁止项，作为规格镜像保留，便于评审时逐条对照。 */
export const CALIBER_SPEC = Object.freeze({
  price_basis: Object.freeze({ scope: '全局＋按单据可追溯', applies: '建单价录入／导入模板／价格表', forbidden: 'tax_exclusive 选项' }),
  tax_rounding: Object.freeze({ scope: '单据明细', applies: '采购／销售／结算／发票', forbidden: '按单头一次性反算' }),
  cost_basis: Object.freeze({ scope: '库存与毛利', applies: '入库成本／出库核算／成本调价／10 张经营报表', forbidden: '含税额入库存成本' }),
  valuation_method: Object.freeze({ scope: '库存', applies: '成本页脚标注／库存账自检', forbidden: 'FIFO 队列与重算历史成本' }),
  free_item_sales: Object.freeze({ scope: '销售与报表', applies: '赠品行／均单／客户销额排名／毛利／商品销售分析／促销 ROI', forbidden: '赠品数量计入均单分母' }),
  free_item_cost: Object.freeze({ scope: '销售与报表', applies: '赠品成本归集／促销 ROI 费用侧／企业经营利润', forbidden: '赠品成本摊进商品销售成本' }),
  funds_unlock_wave: Object.freeze({ scope: '权限', applies: '角色权限／资金 32 页／字段级 403', forbidden: '字段级权限完成前解 BOSS_ROLES+lock' }),
  empty_reports_offline: Object.freeze({ scope: '侧栏 NAV', applies: 'NAV／路由深链／回归清单', forbidden: '隐藏但可直达的深链' }),
})

/**
 * 下线报表的「名字 → 路径」映射。
 * 这是**位置映射**，不是第二套口径：名字的唯一定义在 BIZ_CALIBER.empty_reports_offline，
 * 契约会断言两张表一一对应。
 */
export const OFFLINE_REPORT_PATHS = Object.freeze({
  '个性化报表': '/reports/personal',
  '库存上报分析': '/reports/stock-upload',
})

/** §4-C6：报表页脚统一口径标注，不得出现「含税毛利」「未税毛利」两套名称。 */
export const CALIBER_FOOTNOTE = '含税价录入／未税额核算・移动加权'

/** 只读取值。拼错 key 直接抛错，避免 undefined 静默传播成另一套默认口径。 */
export function caliber(key) {
  if (!Object.prototype.hasOwnProperty.call(BIZ_CALIBER, key)) {
    throw new Error('[口径] 未定义的配置项：' + key + '（唯一事实源：' + CALIBER_DECISION_REF + '）')
  }
  return BIZ_CALIBER[key]
}

/** 下线判据：名字或路径都认。T16 的路由守卫从这里取，不另写名单。 */
export function isOfflineReport(nameOrPath) {
  if (!nameOrPath) return false
  const names = BIZ_CALIBER.empty_reports_offline
  if (names.includes(nameOrPath)) return true
  return Object.entries(OFFLINE_REPORT_PATHS).some(([n, p]) => names.includes(n) && p === nameOrPath)
}

/** 被拦时给工作台 toast 用的中文名（Shell.vue 监听 route.query.denied）。 */
export function offlineReportName(nameOrPath) {
  if (!nameOrPath) return ''
  const names = BIZ_CALIBER.empty_reports_offline
  if (names.includes(nameOrPath)) return nameOrPath
  for (const [n, p] of Object.entries(OFFLINE_REPORT_PATHS)) {
    if (names.includes(n) && p === nameOrPath) return n
  }
  return ''
}

/** 当前生效的下线路径清单（供契约与回归清单取用）。 */
export function offlineReportPaths() {
  return BIZ_CALIBER.empty_reports_offline.map((n) => OFFLINE_REPORT_PATHS[n])
}
