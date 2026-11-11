/* ㊿·f 自动开表期次命名同源（v803 补漏，2026-11-07）
 *
 * 为什么单独立一条：
 *   v803 首版只改了 Web **手工新建期次**的名称派生，但生产日常期次几乎全部由
 *   `scheduler.py::_auto_period_open` 自动开表生成，名称写死为
 *   `f"{p['order_date']} 报单期次"`（生产期次 #42~#44 实测全是
 *   `2026-11-0X 报单期次`，**不带到货日**）。不改这里，小程序两页的
 *   「名称自带双日期」判据永远为 false ⇒ 老板要的「期次名直接体现报单/到货」
 *   在生产上永远不会生效。
 *
 * 判据口径（老板拍板）：
 *   · A 案命名 `M月D日报单 · M月D日到货`，报单日取 order_end（下单截止）；
 *   · 历史期次原名一律不动 ⇒ 本契约禁止源码里出现批量改名的 SQL；
 *   · 自动开表是每 5 分钟一轮的定时任务 ⇒ 日期缺失/异常必须逐字回落到旧名，
 *     绝不能因为命名函数抛错导致建表失败；
 *   · 幂等闸按 (order_start, order_end) 查重，不按名称 ⇒ 改名不许动它。
 *
 * 🔴 每个坏样本必须至少判否一条；注释里的反例会自撞，probe 先剥 Python 注释。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJ = path.resolve(ROOT, '..')
const SCHED = path.join(PROJ, '.workbuddy/remote-erp/scheduler.py')
const DATEJS = path.join(ROOT, 'src/utils/forecast/date.js')

let failed = 0
const ok = (cond, label) => {
  console.log(`  ${cond ? '✅' : '❌'} ${label}`)
  if (!cond) failed++
}
const SRC = fs.readFileSync(SCHED, 'utf8')

/** 剥掉 Python 注释/文档字符串里的反例文字，避免「注释里抄了旧写法」造成空白支票。 */
function stripComments(s) {
  return s
    .replace(/"""[\s\S]*?"""/g, '')
    .replace(/'''[\s\S]*?'''/g, '')
    .split('\n').map((l) => l.replace(/#.*$/, '')).join('\n')
}

function probe(raw) {
  const s = stripComments(raw)
  // 🔴 回落分支必须**限定在纯函数体内**判：scheduler.py 全文到处是 except Exception，
  //    全文匹配会让「删掉函数里的 try/except」这个坏样本漏网（首版实测踩过）。
  const i = s.indexOf('def _v803_auto_period_name')
  const j = s.indexOf('def _auto_period_open', i)
  const body = i >= 0 && j > i ? s.slice(i, j) : ''
  return {
    'A 自动开表命名纯函数存在': /def _v803_auto_period_name\(order_end, arrival_date, fallback=""\):/.test(s),
    'B 建表调用点改用派生名（报单日取 oe、到货日取 arr）':
      /db\.forecast_period_create\(\s*_v803_auto_period_name\(oe, arr, f"\{p\['order_date'\]\} 报单期次"\), os_, oe, arr\)/.test(s),
    'C 旧写死名称不再作为第一个参数':
      !/forecast_period_create\(f"\{p\['order_date'\]\} 报单期次", os_, oe, arr\)/.test(s),
    'D 命名格式逐字为 A 案（不带年份、中间是「 · 」）':
      s.includes('return "%s报单 · %s到货" % (_a, _b)'),
    'E 异常/缺日期有回落分支，且回落到旧名':
      /except Exception:/.test(body) && /pass/.test(body) &&
      /return fallback or \("%s 报单期次" % \(order_end or ""\)\)/.test(body),
    'F 幂等闸仍按日期窗口查重（与名称无关）':
      /SELECT id FROM forecast_periods WHERE order_start=\? AND order_end=\?/.test(s),
    'G 没有批量改历史期次名的 SQL':
      !/UPDATE\s+forecast_periods\s+SET\s+name/i.test(s),
    'H 纯函数在 _auto_period_open 之前定义（调用时已可见）':
      s.indexOf('def _v803_auto_period_name') > 0 &&
      s.indexOf('def _v803_auto_period_name') < s.indexOf('def _auto_period_open'),
    'I 派生名只在建表这一处被使用':
      (s.match(/_v803_auto_period_name\(/g) || []).length === 2, // 定义 + 调用
  }
}

/** 从源码切出纯函数体执行，不 import 整个 scheduler（避免拉起 db / routers 依赖）。 */
function pyName(orderEnd, arrival, fallback = 'X 报单期次') {
  const py = `
import os
p, a, b, f = os.environ['SCHED'], os.environ['A'], os.environ['B'], os.environ['F']
src = open(p, encoding='utf-8').read()
s = src.index('def _v803_auto_period_name')
e = src.index('def _auto_period_open', s)
ns = {}
exec(compile(src[s:e], 'scheduler.py', 'exec'), ns)
print(ns['_v803_auto_period_name'](a, b, f))
`
  return execFileSync('python3', ['-c', py], {
    encoding: 'utf8',
    env: { ...process.env, SCHED, A: orderEnd, B: arrival, F: fallback },
  }).trim()
}

console.log('A. 源码静态判据')
const base = probe(SRC)
for (const [label, pass] of Object.entries(base)) ok(pass, label)

console.log('\nB. 纯函数真跑 + 与 Web buildPeriodName 同源')
const web = await import('file://' + DATEJS)
const pairs = [
  ['2026-11-08', '2026-11-12'],
  ['2026-01-01', '2026-01-05'],
  ['2026-12-30', '2027-01-03'],
]
for (const [oe, arr] of pairs) {
  const got = pyName(oe, arr)
  const want = web.buildPeriodName(oe, arr)
  ok(got === want, `${oe} / ${arr} → 「${got}」与 Web A 案一致`)
}
ok(pyName('', '2026-11-12', '2026-11-08 报单期次') === '2026-11-08 报单期次',
  '报单日缺失 ⇒ 逐字回落旧名，建表不中断')
ok(pyName('bad', 'bad', '2026-11-08 报单期次') === '2026-11-08 报单期次',
  '脏日期 ⇒ 逐字回落旧名，建表不中断')
ok(!pyName('2026-11-08', '2026-11-12').includes('2026'),
  'A 案不带年份（208px 下拉装得下）')

console.log('\nC. 坏样本自证（每条必须检出）')
const bad = [
  ['删掉派生函数（回到写死命名）',
    (s) => s.replace(/def _v803_auto_period_name[\s\S]*?\n\ndef _auto_period_open/, 'def _auto_period_open')],
  ['建表调用点改回写死 f-string',
    (s) => s.replace(/_v803_auto_period_name\(oe, arr, f"\{p\['order_date'\]\} 报单期次"\)/,
      'f"{p[\'order_date\']} 报单期次"')],
  ['格式改成带年份（A 案被推翻）',
    (s) => s.replace('return "%s报单 · %s到货" % (_a, _b)',
      'return "%s年%s到货" % (_a, _b)')],
  ['去掉回落分支（命名函数抛错即建表失败）',
    (s) => s.replace('    except Exception:\n        pass\n', '')],
  ['回落改成空串（建出无名称期次）',
    (s) => s.replace('return fallback or ("%s 报单期次" % (order_end or ""))', 'return ""')],
  ['动幂等闸（改成按名称查重）',
    (s) => s.replace('SELECT id FROM forecast_periods WHERE order_start=? AND order_end=?',
      'SELECT id FROM forecast_periods WHERE name=?')],
  ['偷偷批量改历史期次名（违反老板拍板）',
    (s) => s + '\n    db.execute("UPDATE forecast_periods SET name = \'x\'")\n'],
]
for (const [label, make] of bad) {
  const s = make(SRC)
  const changed = s !== SRC
  const detected = changed && Object.values(probe(s)).some((v) => !v)
  ok(detected, label)
}

console.log(`\nRESULT: ${failed === 0 ? 'ALL PASS' : `FAILED (${failed})`}  判据 ${Object.keys(base).length} 项 / 坏样本 ${bad.length} 个`)
process.exit(failed === 0 ? 0 : 1)
