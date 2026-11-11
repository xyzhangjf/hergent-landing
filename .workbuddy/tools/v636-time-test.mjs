/* v636 单测：从 SFC 源码抽真实函数执行（不复制粘贴逻辑）
   验证「消息时间」这条链：toTs 归一 / fmtMsgTime / fmtTime 对四种输入的行为，
   以及 showDemo 三条演示消息是否都带 created_at。 */
import fs from 'node:fs'

const SFC = '/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/src/components/CopilotDrawer.vue'
const src = fs.readFileSync(SFC, 'utf8')

let pass = 0, fail = 0
function chk(label, got, want) {
  const ok = String(got) === String(want)
  console.log(`${ok ? '✅ PASS' : '🔴 FAIL'}  ${label}  got=${JSON.stringify(got)}${ok ? '' : ` want=${JSON.stringify(want)}`}`)
  ok ? pass++ : fail++
}

/* ---------- ① 抽 toTs / fmtMsgTime / fmtArtTime / fmtTime ---------- */
const s1 = src.indexOf('function toTs(v) {')
const e1 = src.indexOf('/* 新产物（artifact 数量增加）时自动弹开')
if (s1 < 0 || e1 < 0) { console.log('FAIL 抽不到时间函数段', s1, e1); process.exit(1) }
const blockA = src.slice(s1, e1)

const s2 = src.indexOf('function fmtTime(ts) {')
const e2 = src.indexOf('function toggleHistory()')
if (s2 < 0 || e2 < 0) { console.log('FAIL 抽不到 fmtTime', s2, e2); process.exit(1) }
const blockB = src.slice(s2, e2)

const M = new Function(blockA + '\n' + blockB + '\nreturn { toTs, fmtMsgTime, fmtArtTime, fmtTime }')()
const { toTs, fmtMsgTime, fmtTime } = M

/* ---------- ② 输入归一 ---------- */
const ms = Date.parse('2026-10-20T11:05:00')
chk('toTs 数字 ms 原样', toTs(ms), ms)
chk('toTs SQL 串（空格）', toTs('2026-10-20 11:05:00'), ms)
chk('toTs ISO 串', toTs('2026-10-20T11:05:00'), ms)
chk('toTs 空值 → 0', toTs(''), 0)
chk('toTs null → 0', toTs(null), 0)
chk('toTs 垃圾串 → 0', toTs('not-a-date'), 0)

/* ---------- ③ 消息时间格式 ---------- */
chk('今天 → 只有时分', fmtMsgTime(ms), '11:05')
chk('今年往日 → 月日 时分', fmtMsgTime(Date.parse('2026-03-02T08:07:00')), '03-02 08:07')
chk('去年 → 年月日 时分', fmtMsgTime(Date.parse('2025-12-31T23:59:00')), '2025-12-31 23:59')
chk('无时间 → 空串（模板 v-if 据此不渲染）', fmtMsgTime(''), '')
chk('无时间(null) → 空串', fmtMsgTime(null), '')

/* ---------- ④ 历史列表时间：SQL 串不能出 Invalid Date ---------- */
const todayStr = (() => {
  const d = new Date(); const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} 09:08:07`
})()
const tToday = fmtTime(todayStr)
chk('fmtTime(SQL 串, 今天) 不含 Invalid', /Invalid/.test(tToday), false)
chk('fmtTime(SQL 串, 今天) 形如 09:08', /^09:08$/.test(tToday), true)
chk('fmtTime(数字 ms) 正常', /Invalid/.test(fmtTime(ms)), false)
chk('fmtTime 空 → 空串', fmtTime(''), '')

/* ---------- ⑤ showDemo 三条必须都带 created_at ---------- */
const demoStart = src.indexOf('function showDemo() {')
const demoEnd = src.indexOf('function onCardAction(', demoStart)
const demo = src.slice(demoStart, demoEnd)
chk('showDemo 有共用时间变量', /const demoAt = Date\.now\(\)/.test(demo), true)
chk('showDemo push 次数', (demo.match(/chat\.messages\.push\(\{/g) || []).length, 3)
chk('showDemo 带 created_at 次数', (demo.match(/created_at: demoAt/g) || []).length, 3)

/* ---------- ⑥ 全文件：还有没有漏写时间的 push ---------- */
const pushes = [...src.matchAll(/chat\.messages\.push\(\{[\s\S]{0,600}?\n  \}\)/g)].map(m => m[0])
const noTime = pushes.filter(p => !/created_at/.test(p))
console.log(`\n— 全文件 push 共 ${pushes.length} 处，无 created_at 的 ${noTime.length} 处`)
for (const p of noTime) {
  const head = p.split('\n').slice(0, 3).join(' ').slice(0, 110)
  console.log(`   ⚠️ ${head}`)
}
chk('无 created_at 的 push 只剩「已切换角色」分隔线（语义上不显示时间）',
  noTime.every(p => /isSwitch/.test(p)), true)

console.log(`\n===== ${pass} passed, ${fail} failed =====`)
process.exit(fail ? 1 : 0)
