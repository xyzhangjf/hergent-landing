/**
 * 汇总总表第一列的商品名会不会被省略号截断（决定要不要挂「点开看全称」）。
 *
 * 🔴 为什么需要一个判定，而不是给所有商品名都加点击事件：
 *    需求要求「短名称保持原有展示方式」。短名当前是一个纯展示的 .pname 节点，
 *    点击会冒泡到父级 .row-tap 的 bindtap="toggleSrc"（展开来源）。
 *    若给短名也挂 catchtap，等于悄悄改掉了它的点击行为；
 *    若给短名弹一个和屏上一模一样的名字，更是无意义的打扰。
 *    ⇒ 只对「确实可能被截断」的名称加交互，短名节点逐字不动。
 *
 * 🔴 为什么用估算而不是 createSelectorQuery 实测 scrollWidth：
 *    小程序的 boundingClientRect 不返回 scrollWidth；要拿真实溢出得逐行
 *    setData 后再测量，73 项商品会多一次渲染往返，还会和「换期次清空展开态」
 *    抢时机。rpx 是**按屏宽等比缩放**的（750rpx = 屏宽），字号 26rpx 同样缩放，
 *    所以「一行能放几个字」在 320 / 375 / 414 屏上是同一个数，估算与设备无关。
 *
 * 列宽推导（全部取自 summary.wxss，改列宽时这里要同步）：
 *    750 - 32×2(.table 左右 margin) - 24×2(.tr 左右 padding) = 638rpx
 *    .w1 = 638 × 2.4 / (2.4 + 0.9 + 1.25) ≈ 336rpx
 *    .pname font-size:26rpx，中文字宽约 1em ⇒ 一行约 12.9 个中文字。
 *  阈值取 11（保守）：≤11 个中文字当量**绝不会**被截断，保持原样；
 *  ≥12 个一律可点。边界上「其实没截断但可点」是无害的（点开看到完整名，
 *  内容真实），反过来「已截断却不可点」才是功能缺失，故阈值宁小不大。
 */
const NAME_LONG_UNITS = 11

/** 字符显示宽度当量：中文/全角 1，半角字母数字符号 0.55，空格 0.3。
 *  末尾做两位小数归一是必要的：0.55 累加 20 次在 IEEE754 下会得到
 *  11.000000000000002，恰好卡在阈值边界上被判成「长名」，属于不稳定的假边界。 */
function displayUnits(name) {
  const s = String(name == null ? '' : name)
  let u = 0
  for (const ch of s) {
    const code = ch.codePointAt(0)
    if (code > 0x2e80) u += 1
    else if (ch === ' ') u += 0.3
    else u += 0.55
  }
  return Math.round(u * 100) / 100
}

function isLongName(name) {
  return displayUnits(name) > NAME_LONG_UNITS
}

module.exports = { displayUnits, isLongName, NAME_LONG_UNITS }
