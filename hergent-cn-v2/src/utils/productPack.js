/**
 * 商品「结算单位（大单位）」与换算比 —— **唯一实现**
 * ==========================================================================
 * 由来（v979）：商品档案拆出 ProductEditModal / ProductPriceMatrix 后，「进价（元/件）」这类
 * 说明文字在**列表页**与**编辑弹窗**两处都要用同一个 `packUnit()`。若各写一份 =
 * 第二份拷贝 = 静默漂移（同一商品在列表说「件」、在弹窗说「箱」，用户会以为进价填错了）。
 *
 * 🔴 口径（v887 生产事故后定，别改）：
 *   · 「结算单位」= 商品**大单位**（`large_unit`），没有大单位层级时回退成「件」；
 *   · 换算比唯一真源 = `large_ratio`（与 `utils/forecast/calc.js::perCase` 同口径）；
 *   · `large_ratio` 为 0 / 空 ⇒ 按 1 处理（= 没有大单位层级，不做折算、不编造换算）。
 *   🔴 本文件**只读不写**，绝不参与金额计算。预报算钱走 `Forecast.vue::factoryPrice()`
 *      （只认 `products.factory_price`，不回退历史进价列）—— 两处口径有意分家。
 */

/** 结算单位名：大单位优先，没有则「件」。 */
export function packUnit(p) {
  return String(p?.large_unit || '').trim() || '件'
}

/** 换算比：1 个大单位 = ? 个小单位。<=0 视为 1（无该层级，不做折算）。 */
export function _packRatio(p) {
  const r = Number(p?.large_ratio) || 0
  return r > 0 ? r : 1
}

/** 结算单位那一格：`件（1件=10桶）`；无换算比时只写单位，不编造换算。 */
export function packUnitText(p) {
  const pu = packUnit(p), r = _packRatio(p), su = String(p?.unit || '').trim()
  return (r > 1 && su) ? `${pu}（1${pu}=${r}${su}）` : pu
}
