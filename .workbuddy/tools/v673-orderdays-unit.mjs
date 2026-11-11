/* v673：orderDays.js 纯逻辑自测（含反向自证：错规则必须判错）*/
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const SRC = '/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/src/utils/orderDays.js'
const TMP = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/.orderDays.test.mjs'
writeFileSync(TMP, readFileSync(SRC, 'utf8'))
const M = await import(pathToFileURL(TMP).href)

const SAT31 = new Date(2026, 9, 31)   // 2026-10-31 周六、31 是单号
const FRI30 = new Date(2026, 9, 30)   // 2026-10-30 周五、双号
const MON2 = new Date(2026, 10, 2)    // 2026-11-02 周一、双号

let pass = 0
const fails = []
function ok (name, cond, extra) {
  if (cond) { pass++; return }
  fails.push(name + (extra ? ' → ' + extra : ''))
}

ok('iso 周六=6', M.isoWeekday(SAT31) === 6, M.isoWeekday(SAT31))
ok('空规则=每天 命中周六', M.orderRuleHit('', SAT31) === true)
ok('d 命中', M.orderRuleHit('d', FRI30) === true)
ok('单号 命中 31 号', M.orderRuleHit('p:odd', SAT31) === true)
ok('单号 不命中 30 号', M.orderRuleHit('p:odd', FRI30) === false)
ok('双号 命中 30 号', M.orderRuleHit('p:even', FRI30) === true)
ok('双号 不命中 31 号', M.orderRuleHit('p:even', SAT31) === false)
ok('w:6 命中周六', M.orderRuleHit('w:6', SAT31) === true)
ok('w:1,3 不命中周六', M.orderRuleHit('w:1,3', SAT31) === false)
ok('w:1 命中周一', M.orderRuleHit('w:1', MON2) === true)
ok('m:31 命中', M.orderRuleHit('m:31', SAT31) === true)
ok('m:3,7 不命中 31', M.orderRuleHit('m:3,7', SAT31) === false)
ok('多段 OR：w:1 或 单号 命中 31', M.orderRuleHit('w:1|p:odd', SAT31) === true)
ok('多段 OR：都不中', M.orderRuleHit('w:1|m:3', SAT31) === false)
ok('乱码规则退化为每天（不筛空）', M.orderRuleHit('zzz:9', SAT31) === true)

ok('文案 空=未设置', M.orderRuleText('') === '未设置', M.orderRuleText(''))
ok('文案 d=每天', M.orderRuleText('d') === '每天', M.orderRuleText('d'))
ok('文案 单号', M.orderRuleText('p:odd') === '单号', M.orderRuleText('p:odd'))
ok('文案 双号', M.orderRuleText('p:even') === '双号', M.orderRuleText('p:even'))
ok('文案 周', M.orderRuleText('w:1,3,5') === '周一三五', M.orderRuleText('w:1,3,5'))
ok('文案 周日', M.orderRuleText('w:7') === '周日', M.orderRuleText('w:7'))
ok('文案 每月(≤4)', M.orderRuleText('m:3,7,11,15') === '每月3·7·11·15', M.orderRuleText('m:3,7,11,15'))
ok('文案 每月(>4 省略)', M.orderRuleText('m:3,7,11,15,19,23,27') === '每月3·7·11·15…', M.orderRuleText('m:3,7,11,15,19,23,27'))

ok('今天文案', M.todayLabel(SAT31) === '10月31日 周六', M.todayLabel(SAT31))

/* 品名识别：拿生产里真实的品名验 */
const cases = [
  ['每日鲜酪蓝莓+3发货(单号下单）', 'p:odd'],
  ['每日鲜酪原味100g+3发货，单号下单', 'p:odd'],
  ['果蔬冠冠紫甘蓝黑莓黑加仑200g+3发货，双号下单', 'p:even'],
  ['250冠爆珠蓝莓马蹄+3到货（单号下单)', 'p:odd'],
  ['友芝友汉口老酸奶桂花+4到货（3.7.11.15.19.23.27）', 'm:3,7,11,15,19,23,27'],
  ['友芝友致纯缤纷果粒圆周杯90g*8杯+4到货（5.11.19.25）', 'm:5,11,19,25'],
  ['每日鲜语4.0A2β-酪蛋白云上有机720ml（固定每周二，四，五，日下单）', 'w:2,4,5,7'],
  ['红桶（福宝下单）', null],
  ['蒙牛酸牛奶原味桶1100g*10桶', null],
  ['新希望(南山)百利包芋泥160ml*16袋', null],
]
cases.forEach(([n, want]) => {
  const g = M.guessOrderRuleFromName(n)
  const got = g ? g.rule : null
  ok('识别「' + n.slice(0, 22) + '」', got === want, got + ' ≠ ' + want)
})

console.log(fails.length ? 'FAIL ' + fails.length + '/' + (pass + fails.length) : 'PASS ' + pass + '/' + pass)
fails.forEach(f => console.log('  ✗ ' + f))
process.exit(fails.length ? 1 : 0)
