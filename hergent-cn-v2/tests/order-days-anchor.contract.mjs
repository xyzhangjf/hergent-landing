#!/usr/bin/env node
/**
 * 契约 — 下单日「单号 / 双号」= 锚点隔天轮换（v1046 口径修复）
 * ==========================================================================
 * 病根：`products.order_days` 的 `p:odd` / `p:even` 旧口径按「自然月**日号**奇偶」判。
 *   跨月撞车 —— 12/31（31 号，奇）与 1/1（1 号，奇）同属单号组 ⇒ 同一批单号品
 *   **连着两天命中**（12/31 已下单，1/1 又提示该下）。
 * 已拍板口径：以 `2026-12-31`（属**单号组**）为锚点，与锚点的**整天数差**
 *   · 偶数 → `p:odd`（隔天·单号组）   · 奇数 → `p:even`（隔天·双号组）
 *   存储串不变（零数据迁移、零后端改动），只有判定与文案变。
 *
 * 本文件钉住六件事（任一被改回，这里就红）：
 *  ① 2026-12-01..12-31 逐日，新判定与旧判定（`getDate()%2`）**0 差异**（现网配置不会被改命）；
 *  ② 锚点当天的归属 + 跨年首日：12/31 → odd、1/1 → even、1/2 → odd、1/3 → even、1/4 → odd、12/30 → even；
 *  ③ 相邻两天同一品**绝不连号**（12/1 → 次年 3/1 逐日扫，含跨月/跨年）；
 *  ④ 远日期按**累计天数**轮换，不按年重置（2027-12-31 与 2028-01-01 仍交替）；
 *  ⑤ 其它规则（`d` / `''` / `w:` / `m:` / 组合 `w:2|p:even`）行为**一律不变**；
 *  ⑥ 文案（`隔天·单号组 / 隔天·双号组`）与文本解析（认新词也认旧词）。
 *
 * 用法：node tests/order-days-anchor.contract.mjs
 */
import assert from 'node:assert/strict'
import {
  ORDER_ANCHOR,
  orderDayGroup,
  orderRuleHit,
  orderRuleText,
  orderRuleFull,
  orderRuleFromText,
  guessOrderRuleFromName,
} from '../src/utils/orderDays.js'

let pass = 0
const ok = (msg) => { pass++; console.log('PASS  ' + msg) }

/** 'YYYY-MM-DD' → 该日 UTC 零点（**按字面年月日**，避免时区把日子挪一天）。 */
const utc = (y, m, d) => Date.UTC(y, m - 1, d)
/** 'YYYY-MM-DD' → 该日日期串（+n 天）。 */
const addDays = (ymd, n) => {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(utc(y, m, d) + n * 86400000).toISOString().slice(0, 10)
}
/** 旧口径（要被替换掉的那条）：日号奇偶。 */
const oldHit = (rule, ymd) => {
  const [, , d] = ymd.split('-').map(Number)
  if (rule === 'p:odd') return d % 2 === 1
  return d % 2 === 0
}

/* ============ ① 2026 年 12 月整月：新判定 === 旧判定（0 差异） ============
   🔴 这是「零数据迁移」的凭据：现网已配 `p:odd`/`p:even` 的品，
      在 2026-12 这个月里每天该不该下的答案**一个字都没变**。 */
{
  const days = []
  for (let n = 0; n < 31; n++) days.push(addDays('2026-12-01', n))
  assert.equal(days[0], '2026-12-01')
  assert.equal(days[30], '2026-12-31')
  let diffs = 0
  for (const ymd of days) {
    for (const rule of ['p:odd', 'p:even']) {
      const now = orderRuleHit(rule, ymd)
      const old = oldHit(rule, ymd)
      /* 两种传参形态都要一致：字符串 与 Date（本地年月日） */
      const nowDate = orderRuleHit(rule, new Date(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))))
      if (now !== old || nowDate !== old) {
        diffs++
        console.log(`  ✗ ${ymd} ${rule}: 新=${now}（Date 形态=${nowDate}）旧=${old}`)
      }
      /* 同一状态下 odd / even 必须互补（不能两天都命中，也不能两天都不命中） */
      assert.notEqual(now, orderRuleHit(rule === 'p:odd' ? 'p:even' : 'p:odd', ymd),
        `${ymd} ${rule}：单双号必须互补（恰有一组命中）`)
    }
  }
  assert.equal(diffs, 0, `2026-12 整月新旧判定必须 0 差异，实测 ${diffs} 处差异`)
  ok('① 2026-12-01..12-31 逐日 × {p:odd,p:even}（字符串 + Date 两种入参）新旧判定 0 差异')
}

/* ============ ② 锚点归属 + 跨年首日 ============ */
{
  assert.equal(ORDER_ANCHOR, '2026-12-31', '锚点常量必须是 2026-12-31')
  assert.equal(orderDayGroup('2026-12-31'), 'odd', '锚点日属单号组')
  const cases = [
    ['2026-12-30', 'even'],
    ['2026-12-31', 'odd'],
    ['2027-01-01', 'even'],
    ['2027-01-02', 'odd'],
    ['2027-01-03', 'even'],
    ['2027-01-04', 'odd'],
  ]
  for (const [ymd, grp] of cases) {
    assert.equal(orderDayGroup(ymd), grp, `${ymd} 应属 ${grp} 组`)
    assert.equal(orderRuleHit('p:odd', ymd), grp === 'odd', `${ymd} p:odd 命中应为 ${grp === 'odd'}`)
    assert.equal(orderRuleHit('p:even', ymd), grp === 'even', `${ymd} p:even 命中应为 ${grp === 'even'}`)
  }
  ok('② 锚点与跨年：12/30→双号组、12/31→单号组、1/1→双号组、1/2→单号组、1/3→双号组、1/4→单号组')
}

/* ============ ③ 相邻两天同一品绝不连号（12/1 → 次年 3/1 逐日扫） ============ */
{
  let prev = addDays('2026-12-01', 0)
  let n = 0
  for (let i = 1; i <= 91; i++) {
    const cur = addDays('2026-12-01', i)
    for (const rule of ['p:odd', 'p:even']) {
      const a = orderRuleHit(rule, prev)
      const b = orderRuleHit(rule, cur)
      assert.ok(!(a && b), `${rule}：${prev} 与 ${cur} 连号命中了（这就是本次要治的病）`)
      /* 也不许两天都不中：隔天组的定义就是「每天恰有一组」 */
      assert.ok(a || b, `${rule}：${prev} 与 ${cur} 都没命中（隔天组断档）`)
    }
    prev = cur
    n++
  }
  assert.equal(n, 91)
  assert.equal(prev, '2027-03-02', '扫到 2027-03-02（跨 12月/1月/2月/闰年前）')
  ok('③ 2026-12-01..2027-03-02 逐日：同品相邻两天绝不连号，且每天恰有一组命中（无断档）')
}

/* ============ ④ 远日期按累计天数轮换（不按年重置） ============ */
{
  /* 2026-12-31 → 2027-12-31 相差 365 天（2027 非闰年）= 奇数 ⇒ 单号组翻到双号组 */
  assert.equal(orderDayGroup('2027-12-31'), 'even', '2027-12-31 距锚点 365 天（奇）→ 双号组')
  /* 2027-12-31 → 2028-01-01 相差 1 天 ⇒ 必须交替 */
  assert.equal(orderDayGroup('2028-01-01'), 'odd', '2028-01-01 与 2027-12-31 必须交替 → 单号组')
  assert.equal(orderRuleHit('p:odd', '2027-12-31'), false)
  assert.equal(orderRuleHit('p:even', '2027-12-31'), true)
  assert.equal(orderRuleHit('p:odd', '2028-01-01'), true)
  assert.equal(orderRuleHit('p:even', '2028-01-01'), false)
  /* 2028 是闰年：2/29 也算一天，跨过去后组别不重排 */
  assert.equal(orderDayGroup('2028-02-28'), 'odd')
  assert.equal(orderDayGroup('2028-02-29'), 'even')
  assert.equal(orderDayGroup('2028-03-01'), 'odd')
  ok('④ 远日期按累计天数轮换：2027-12-31=双号组、2028-01-01=单号组、闰日 2028-02-29=双号组')
}

/* ============ ⑤ 其它规则一行都不能变 ============ */
{
  /* 🔴 生产调用点（`Forecast.vue::rowOrderHit` / `ProductArchive.vue::ordHitToday`）
     一律传**本地 Date**（`new Date()`），所以这里也按本地 Date 断言 ——
     字符串入参的 `new Date('YYYY-MM-DD')` 是 UTC 解析后取本地 getDate/getDay，
     在西时区会整体挪一天（周几口径的既有行为，本次不动它）。 */
  const local = (ymd) => {
    const [y, m, d] = ymd.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  const W = (ymd) => {   // 旧实现的周几：本地 Date 的 ISO 口径
    const w = local(ymd).getDay()
    return w === 0 ? 7 : w
  }
  const DAY = (ymd) => Number(ymd.slice(8, 10))
  const probes = [
    '2026-12-01', '2026-12-25', '2026-12-31',
    '2027-01-01', '2027-01-04', '2027-02-28', '2027-03-01', '2027-06-15',
  ]
  for (const ymd of probes) {
    const D = local(ymd)
    /* `d` = 每天恒真 */
    assert.equal(orderRuleHit('d', D), true, `${ymd} d 恒真`)
    /* '' = 未设置 = 按每天（刻意口径：不让用户被筛空） */
    assert.equal(orderRuleHit('', D), true, `${ymd} 空串恒真`)
    assert.equal(orderRuleHit(null, D), true, `${ymd} null 恒真`)
    /* w:1,3,5 */
    assert.equal(orderRuleHit('w:1,3,5', D), [1, 3, 5].includes(W(ymd)), `${ymd} w:1,3,5`)
    /* w:7（周日）不被 0 口径弄丢 */
    assert.equal(orderRuleHit('w:7', D), W(ymd) === 7, `${ymd} w:7`)
    /* m:1,4,7 */
    assert.equal(orderRuleHit('m:1,4,7', D), [1, 4, 7].includes(DAY(ymd)), `${ymd} m:1,4,7`)
    /* 组合规则：任一命中即算 —— w:2 周一 **或** p:even 双号组 */
    assert.equal(
      orderRuleHit('w:2|p:even', D),
      W(ymd) === 2 || orderDayGroup(D) === 'even',
      `${ymd} 组合 w:2|p:even`
    )
    /* p 段在**字符串**与 **Date** 两种入参下必须同答案（日号偶发漂移就查这里） */
    assert.equal(orderRuleHit('p:odd', D), orderRuleHit('p:odd', ymd), `${ymd} p:odd 两种入参应一致`)
    assert.equal(orderRuleHit('p:even', D), orderRuleHit('p:even', ymd), `${ymd} p:even 两种入参应一致`)
    /* 认不出的串仍按每天兜底（既有口径，未改） */
    assert.equal(orderRuleHit('x:1', D), true, `${ymd} 认不出的串仍按每天兜底`)
  }
  /* d 与 p 并存：d 恒真吃掉整条 */
  assert.equal(orderRuleHit('d|p:odd', local('2026-12-30')), true, 'd 与 p 并存恒真')
  /* w:1（周一）| m:1（1 号）：2026-12-02 是周三、2 号 ⇒ 都不中 */
  assert.equal(orderRuleHit('w:1|m:1', local('2026-12-02')), false, 'w:1|m:1 在 2026-12-02（周三, 2 号）不命中')
  /* 组合里只要有一段命中就算：2026-12-07 是周一（w:1 命中，7 号也命中 m:1） */
  assert.equal(orderRuleHit('w:1|m:1', local('2026-12-07')), true, 'w:1|m:1 在 2026-12-07 命中')
  ok('⑤ 其它规则不变：d / 空串 / null / w:1,3,5 / w:7 / m:1,4,7 / w:2|p:even / 认不出兜底')
}

/* ============ ⑥ 文案与新老词解析 ============ */
{
  assert.equal(orderRuleText('p:odd'), '隔天·单号组', '列表文案 p:odd')
  assert.equal(orderRuleText('p:even'), '隔天·双号组', '列表文案 p:even')
  assert.equal(orderRuleText('d'), '每天')
  assert.equal(orderRuleText(''), '未设置')
  assert.equal(orderRuleText('w:2|p:even'), '周二 或 隔天·双号组', '组合规则文案（拼接逻辑不变）')

  const oddFull = orderRuleFull('p:odd')
  assert.ok(oddFull.includes('隔天·单号组'), `完整文案 p:odd 应含「隔天·单号组」，实际：${oddFull}`)
  assert.ok(oddFull.includes('12/31'), `完整文案 p:odd 应含锚点「12/31」，实际：${oddFull}`)
  const evenFull = orderRuleFull('p:even')
  assert.ok(evenFull.includes('隔天·双号组'), `完整文案 p:even 应含「隔天·双号组」，实际：${evenFull}`)
  assert.ok(evenFull.includes('1/1'), `完整文案 p:even 应含「1/1」，实际：${evenFull}`)
  assert.equal(orderRuleFull('w:2|p:even'), '周二，或隔天·双号组（1/1、1/3、1/5…）', '组合完整文案')

  /* 文本 → 规则：新词、旧词都得认（旧词是为了老用户手输的习惯不被打断） */
  const parseCases = [
    ['单号', 'p:odd'],
    ['双号', 'p:even'],
    ['隔天·单号组', 'p:odd'],
    ['隔天·双号组', 'p:even'],
    ['单日', 'p:odd'],
    ['双日', 'p:even'],
    ['逢单', 'p:odd'],
    ['逢双', 'p:even'],
    ['奇数', 'p:odd'],
    ['偶数', 'p:even'],
    ['周一三五', 'w:1,3,5'],
    ['每天', 'd'],
    ['', ''],
    ['未设置', ''],
    ['p:odd', 'p:odd'],
    ['w:2|p:even', 'w:2|p:even'],
  ]
  for (const [text, expect] of parseCases) {
    assert.equal(orderRuleFromText(text), expect, `orderRuleFromText(${JSON.stringify(text)})`)
  }
  /* 新词不能因为带 `·` 被 ① 的紧凑串分支误判成别的规则，也不能被判成每天 */
  assert.notEqual(orderRuleFromText('隔天·单号组'), 'd', '「隔天·单号组」不得被读成每天')
  assert.notEqual(orderRuleFromText('隔天·双号组'), 'd', '「隔天·双号组」不得被读成每天')
  /* 认不出的串必须返回 null（不是 '' —— '' 是合法的"未设置"） */
  assert.equal(orderRuleFromText('随便写点什么'), null, '认不出 → null')
  /* 身边带尾缀/括号的新词也认 */
  assert.equal(orderRuleFromText('隔天·单号组（下单）'), 'p:odd', '带尾缀的新词')

  /* 品名识别：label 换新词，rule 与 why 不变 */
  const g1 = guessOrderRuleFromName('每日鲜酪蓝莓+3发货(单号下单)')
  assert.ok(g1, '「单号下单」应能识别')
  assert.equal(g1.rule, 'p:odd')
  assert.ok(g1.label.includes('单号组'), `label 应为新词，实际：${g1.label}`)
  assert.equal(g1.why, '品名写了「单号下单」', 'why 照抄品名原话，不变')
  const g2 = guessOrderRuleFromName('友芝友汉口老酸奶(双号下单)')
  assert.ok(g2, '「双号下单」应能识别')
  assert.equal(g2.rule, 'p:even')
  assert.ok(g2.label.includes('双号组'), `label 应为新词，实际：${g2.label}`)
  assert.equal(guessOrderRuleFromName('蒙牛纯牛奶250ml'), null, '无线索 → null（宁可不填）')
  ok('⑥ 文案（隔天·单号组 / 隔天·双号组）与解析（认新词、认旧词、认品名）')
}

console.log(`\n全部通过：${pass} 组断言（order-days-anchor v1046）`)
