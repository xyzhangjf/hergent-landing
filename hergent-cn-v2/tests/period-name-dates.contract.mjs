/* ㊿·e 期次名称体现「报单日 / 到货日」+ 三页联动（v803，2026-11-07）
 *
 * 老板口径（三项都拍了推荐档）：
 *   ① 命名 A 案：`11月7日报单 · 11月11日到货`（沿用习惯、最短、不带年份）
 *   ② 历史 A 案：只对新期次自动命名，历史原名不动 + 前端兜底显示
 *   ③ 我的提交 A 案：一行期次名替换两处裸日期
 *
 * 🔴 为什么这不是「改三处文案」：期次名一直被 `parsePeriodDates` 反解析成日期字段、
 *    复制期次又由 `shiftPeriodNameDates` 按名称里的「M月D日」整体平移。
 *    名称与日期字段＝两个真相，对不上就是错期导出（舟谱模板按 order_start~order_end
 *    窗口取数，不是按 period_id）。⇒ 名称改为由「下单截止 + 预计到货」**只读派生**。
 *
 * 🔴 四条最容易踩的反向破坏（每条都有坏样本自证）：
 *    ① 名称输入框改回可编辑 / createPeriod 不用派生名 ⇒ 双源复活；
 *    ② 直接删掉填报页「到货」行或「我的提交」两处日期，不做历史兜底 ⇒
 *       「9月7日报单 · 蒙牛+简爱」这类老期次丢信息；
 *    ③ 兜底判据只在 loadPeriods 里算 ⇒ `_applyPeriods(cached)` 那条本地缓存入口漏掉；
 *    ④ 后端另开 SQL / 硬写列补 period_name ⇒ v765c「缺列租户列表 500」复发。
 *
 * 🔴 判据写法纪律：必须剥掉 HTML/JS/Py 注释再判结构（源码注释里逐字抄了反例，
 *    不剥会自撞成空白支票，v769/v776 踩过）；每个坏样本必须至少判否一条。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJ = path.resolve(ROOT, '..')
const MINI = path.join(PROJ, 'forecast-order-miniprogram-20260812T023419087Z/miniprogram')
const F = {
  date: path.join(ROOT, 'src/utils/forecast/date.js'),
  vue: path.join(ROOT, 'src/pages/Forecast.vue'),
  fillWxml: path.join(MINI, 'pages/fill/fill.wxml'),
  fillJs: path.join(MINI, 'pages/fill/fill.js'),
  mineWxml: path.join(MINI, 'pages/mine/mine.wxml'),
  mineJs: path.join(MINI, 'pages/mine/mine.js'),
  mineWxss: path.join(MINI, 'pages/mine/mine.wxss'),
  pnUtil: path.join(MINI, 'utils/periodName.js'),
  erp: path.join(PROJ, '.workbuddy/remote-erp/erp_db.py'),
  route: path.join(PROJ, '.workbuddy/remote-erp/routers/forecast_submissions.py'),
}
const read = (p) => fs.readFileSync(p, 'utf8')
const strip = (s, re) => s.replace(re, (m) => m.replace(/[^\n]/g, ' '))
const stripHtml = (s) => strip(s, /<!--[\s\S]*?-->/g)
const stripJs = (s) => strip(strip(s, /\/\*[\s\S]*?\*\//g), /\/\/[^\n]*/g)
const stripPy = (s) => s.split('\n').map((l) => l.replace(/^\s*#.*$/, '')).join('\n')

function probe(S) {
  const v = stripJs(stripHtml(S.vue))
  const fj = stripJs(S.fillJs)
  const fw = stripHtml(S.fillWxml)
  const mj = stripJs(S.mineJs)
  const mw = stripHtml(S.mineWxml)
  const mx = stripJs(S.mineWxss)
  const e = stripPy(S.erp)
  const u = stripJs(S.pnUtil)
  const d = stripJs(S.date)
  const c = {}

  // ── A 命名唯一真相：Web 端派生函数存在且只读 ──────────────────
  c['date.js 导出 buildPeriodName'] = /export function buildPeriodName\s*\(/.test(d)
  c['buildPeriodName 取 order_end + arrival（不是 order_start）'] =
    /function buildPeriodName\s*\(orderEndIso,\s*arrivalIso\)/.test(d)
  c['Web 端 periodNameHasBothDates 存在'] = /export function periodNameHasBothDates\s*\(/.test(d)
  c['Forecast.vue import 了 buildPeriodName'] = /import\s*\{[^}]*buildPeriodName[^}]*\}\s*from\s*'\.\.\/utils\/forecast\/date\.js'/.test(v)
  c['npAutoName 由 buildPeriodName(下单截止, 预计到货) 派生'] =
    /const npAutoName = computed\(\(\) => buildPeriodName\(np\.value\?\.order_end,\s*np\.value\?\.arrival\)\)/.test(v)

  // ── B 新建期次表单：只读、无双源、无 v180 反解析 ───────────────
  c['名称输入框是 :value="npAutoName" 且 readonly'] =
    /:value="npAutoName"[^>]*readonly/.test(v)
  c['名称输入框不再可编辑（无 v-model="np.name"）'] = !/v-model="np\.name"/.test(v)
  c['v180 名称→日期反解析整套已退役'] =
    !/onPeriodNameInput|applyNameDatesNow|npNameDates|markNpTouched|resetNpTouched/.test(v)
  c['createPeriod 提交的是派生名（不是 np.name）'] =
    /const b = \{ \.\.\.np\.value, name: npAutoName\.value \}/.test(v)
  c['npSoftWarn 用派生名做同名检查'] = /periodSoftWarn\(npAutoName\.value,/.test(v)
  c['改期次（历史）表单仍可手改名称'] = /v-model="pe\.name"/.test(v)
  c['改期次表单说明了历史名称不随日期变'] = /历史期次：名称保持原名/.test(v)

  // ── C ① Web 导出舟谱：当前期次确认条 + 下拉 title ─────────────
  c['期次下拉 title 补了到货日'] = /:title="p\.name \+ '｜报单 ' \+ p\.order_start \+ ' ~ ' \+ p\.order_end \+ \(p\.arrival_date \? '｜到货 ' \+ p\.arrival_date : ''\)"/.test(v)
  c['导出面板有 .zp-cur 当前期次确认条'] = /<div class="zp-cur" v-if="currentPeriod">/.test(v)
  c['确认条显示期次名称'] = /class="zp-cur-name"[^>]*>\{\{ currentPeriod\.name \}\}/.test(v)
  c['确认条显示报单窗口'] = /报单 \{\{ currentPeriod\.order_start \}\} ~ \{\{ currentPeriod\.order_end \}\}/.test(v)
  c['确认条显示到货日'] = /到货 \{\{ currentPeriod\.arrival_date \}\}/.test(v)
  c['确认条对历史名缺到货日有说明'] = /v-if="!periodNameHasBothDates\(currentPeriod\.name\)"/.test(v)
  c['未选期次时有提示、不是空白'] = /zp-cur zp-cur-none/.test(v)
  c['原 .zp-hd 分区标题保留（不破坏既有选择器）'] = /<div class="zp-hd">舟谱导入模板/.test(v)
  c['确认条样式走品牌令牌'] = /\.zp-cur\{[^}]*var\(--p-bg\)/.test(v)
  c['只读名称样式走品牌令牌'] = /\.np-name-auto\{[^}]*var\(--p-ink\)/.test(v)

  // ── D ② 小程序填报页：期次名压短，到货日并进名字（v835 起） ──────
  /* 🔴 v803 的判据是「填报页必须有一条『到货 {{period.arrival_date}}』行 + needArrivalHint 兜底」。
     v835 把门店与期次并到同一行，那条独立提示行删了，改成由 shortPeriodName 把到货日
     **并进名称**，且排在品牌名之前（一行放不下被 CSS 截断时，先吃掉品牌名，不拍到货日）。
     铁律没变 ——「历史期次不许丢到货日」——只是承载方式从"多一行"变成"并进名字"。
     ⇒ 判据按新承载方式断言。不换判据的话，守卫会在**正确改动**上报红（v835 实测如此），
       而如果干脆删掉判据，「老期次丢到货日」这个真 bug 就再也没人拦了。 */
  c['填报页期次名走压短名（shortName 优先）'] = /period\.shortName \|\| period\.name/.test(fw)
  c['填报页不再单列「到货」行'] =
    !/<text class="store-count"[^>]*>到货 \{\{period\.arrival_date\}\}<\/text>/.test(fw)
  c['fill.js 引入 periodName 工具'] = /require\('\.\.\/\.\.\/utils\/periodName'\)/.test(fj)
  c['shortName 在 _applyPeriods 里算（覆盖本地缓存入口）'] =
    /_applyPeriods\(periods\)\s*\{[\s\S]{0,1600}shortName: shortPeriodName\(p\.name, p\.arrival_date\)/.test(fj)
  c['needArrivalHint 死字段已清（不留"另有兜底"的错觉）'] = !/needArrivalHint\s*:/.test(fj)

  // ── E ③ 我的预报提交：一行期次名 + 历史兜底 ───────────────────
  c['mine.js 引入 periodName 工具'] = /require\('\.\.\/\.\.\/utils\/periodName'\)/.test(mj)
  c['records map 产出 periodName（归一化）'] = /periodName: normalizePeriodName\(r\.period_name\)/.test(mj)
  c['records map 产出 hideDates（同源判据）'] = /hideDates: periodNameHasBothDates\(normalizePeriodName\(r\.period_name\)\)/.test(mj)
  c['records map 仍是 ...r 展开（不丢既有字段）'] = /\.map\(r => \(\{ \.\.\.r,/.test(mj)
  c['两处裸日期收进 !hideDates 兜底分支'] = /<block wx:if="\{\{!item\.hideDates\}\}">/.test(mw)
  c['兜底分支里两处日期文案逐字未动'] =
    /报单 \{\{item\.order_date\}\}/.test(mw) && /到货 \{\{item\.arrivalDate\}\}/.test(mw)
  c['期次名独占一行且只在有值时渲染'] = /<text class="rec-period" wx:if="\{\{item\.periodName\}\}">\{\{item\.periodName\}\}<\/text>/.test(mw)
  c['期次名样式用 var(--brand-ink)（不写死 tint）'] = /\.rec-period\{[^}]*color:var\(--brand-ink\)/.test(mx)
  c['原 .rec-dates / .rec-date 样式未被改动'] =
    /\.rec-date\{font-size:24rpx;color:#86868b\}/.test(mx) && /\.rec-dates\{[^}]*flex-wrap:wrap/.test(mx)

  // ── F 后端：同一批查询顺带补 period_name ─────────────────────
  c['后端逐条写 d["period_name"]'] = /d\["period_name"\] = _pname\.get\(_pid, ""\)/.test(e)
  c['后端从 SELECT * 结果里取 name'] = /_pname\[_k\] = str\(_prd\.get\("name"\) or ""\)\.strip\(\)/.test(e)
  c['后端仍用 SELECT *，不硬写新列'] = /SELECT \* FROM forecast_periods WHERE id IN/.test(e)
  c['后端异常时两个字典一起清空（fail-safe）'] = /except Exception:\s*\n\s*_parr = \{\}\s*\n\s*_pname = \{\}/.test(e)
  c['后端原 arrival_date 补齐未被动过'] = /d\["arrival_date"\] = _parr\.get\(_pid, ""\)/.test(e)
  const i0 = S.route.indexOf('def my_submissions')
  c['/my 路由原样透传 records（不丢新键）'] = i0 >= 0 &&
    /return \{"ok": True, "records": records\}/.test(S.route.slice(i0))

  // ── G 跨工程同源：判据正则逐字一致 ────────────────────────────
  const token = (src) => (src.match(/s\.match\([^\n]*\|\| \[\]/) || [''])[0]
  const reWeb = token(d)
  const reMini = token(u)
  c['Web / 小程序的「自带双日期」判据正则逐字同源'] = !!reWeb && reWeb === reMini
  c['两端判据都要求「到货」二字 + ≥2 个日期 token'] =
    /indexOf\('到货'\) < 0\) return false/.test(d) && /indexOf\('到货'\) < 0\) return false/.test(u) &&
    /hits\.length >= 2/.test(d) && /hits\.length >= 2/.test(u)
  return c
}

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}

const SRC = Object.fromEntries(Object.entries(F).map(([k, p]) => [k, read(p)]))
const base = probe(SRC)
console.log('A–G. 源码四层 + 数据层判据（对照组：原样必须全绿）')
for (const [k, val] of Object.entries(base)) ok(val, k)
ok(Object.values(base).every(Boolean), '对照组全绿',
  `实测 ${Object.values(base).filter(Boolean).length}/${Object.values(base).length}`)

console.log('\nH. 命名纯函数真跑（Web date.js 动态 import）')
const dateMod = await import('file://' + F.date)
const build = dateMod.buildPeriodName
const hasBoth = dateMod.periodNameHasBothDates
const shift = dateMod.shiftPeriodNameDates
const parse = dateMod.parsePeriodDates
const name = build('2026-11-07', '2026-11-11')
ok(name === '11月7日报单 · 11月11日到货', 'A 案格式逐字正确（不补零、不带年份）', name)
ok(build('2026-01-05', '2026-01-09') === '1月5日报单 · 1月9日到货', '个位月日不补零')
ok(build('', '2026-11-11') === '' && build('bad', 'bad') === '', '非法/缺日期 ⇒ 空名（创建被前端拦下）')
ok(name.length <= 24, '名称长度装得下 .sel-period 的 208px 限宽', `${name.length} 字`)
ok(hasBoth(name) === true, '新格式自带双日期 ⇒ 两页可隐藏日期附注')
ok(hasBoth('9月20日报单9月25日到货') === true, '历史完整名（无分隔点）也判 true')
ok(hasBoth('9月7日报单 · 蒙牛+简爱') === false, '历史缺到货日 ⇒ 判 false（走兜底）')
ok(hasBoth('') === false && hasBoth(null) === false, '空名 ⇒ 判 false（后端未部署走兜底）')
ok(parse(name).length === 2, 'parsePeriodDates 仍能解析出两个日期（其它消费者不炸）')
const shifted = shift(name, 2, '2026-11-07')
ok(shifted === '11月9日报单 · 11月13日到货', '复制期次平移 2 天仍保持 A 案格式', shifted)
ok(hasBoth(shifted) === true, '平移后仍自带双日期')

console.log('\nI. 小程序工具纯函数真跑（与 Web 端同结果）')
function loadCommon(code) {
  const mod = { exports: {} }
  new Function('module', 'exports', code + '\nreturn module.exports')(mod, mod.exports)
  return mod.exports
}
const pn = loadCommon(SRC.pnUtil)
const samples = [
  ['11月7日报单 · 11月11日到货', true], ['9月20日报单9月25日到货', true],
  ['9月7日报单 · 蒙牛+简爱', false], ['', false], [undefined, false], ['None', false],
]
let pnBad = 0
for (const [s, want] of samples) {
  const gotWeb = hasBoth(s)
  const gotMini = pn.periodNameHasBothDates(s)
  if (gotWeb !== want || gotMini !== want) { console.log(`  ❌ ${JSON.stringify(s)} web=${gotWeb} mini=${gotMini} want=${want}`); pnBad++ }
}
ok(pnBad === 0, `${samples.length} 个样本两端判据逐字一致`)
ok(pn.normalizePeriodName(' 11月7日报单 ') === '11月7日报单' &&
   pn.normalizePeriodName('None') === '' && pn.normalizePeriodName(undefined) === '',
   '名称归一：去空白 / 脏字面量 / 缺键')

console.log('\nI-2. 填报页压短名真跑（v835：到货日不许被丢了）')
const sn = pn.shortPeriodName
ok(typeof sn === 'function', 'shortPeriodName 已导出（填报页头部压短名）')
ok(sn('11月11日报单 · 11月13日到货', '2026-11-13') === '11/11报单 · 11/13到货',
  '新格式压短：只换写法，报单日与到货日一个不少')
ok(sn('9月7日报单 · 蒙牛+简爱', '2026-09-11') === '9/7报单 · 9/11到货 · 蒙牛+简爱',
  '历史缺到货日 ⇒ 用 arrival_date 补，且日期排在品牌名**之前**')
ok(sn('9月7日报单 · 蒙牛+简爱', '') === '9/7报单 · 蒙牛+简爱',
  '历史缺到货日且无 arrival_date ⇒ 不硬造日期')
ok(sn('特殊加单期', '2026-11-13') === '特殊加单期', '非结构化名 ⇒ 原样（不塞日期）')
ok(sn('', '2026-11-13') === '' && sn(null) === '', '空名 ⇒ 空（不渲染假名）')
ok(sn('11月7日报单11月11日到货', '') === '11/7报单 · 11/11到货', '历史无分隔点也能压短')

console.log('\nJ. 坏样本自证（每个都必须至少判否一条）')
const bads = [
  ['名称输入框改回可编辑（双源复活）', 'vue', (s) => s.replace(':value="npAutoName" class="input np-name-auto" readonly', 'v-model="np.name" class="input"')],
  ['createPeriod 直接用 np.name（手敲名又生效）', 'vue', (s) => s.replace('const b = { ...np.value, name: npAutoName.value }', 'const b = np.value')],
  ['命名带年份（下拉 208px 会被截）', 'date', (s) => s.replace('`${Number(a[2])}月${Number(a[3])}日报单 · ${Number(b[2])}月${Number(b[3])}日到货`', '`${a[1]}年${Number(a[2])}月${Number(a[3])}日报单 · ${b[1]}年${Number(b[2])}月${Number(b[3])}日到货`')],
  ['命名改成 B 案（打断 M月D日 正则与复制期次）', 'date', (s) => s.replace('`${Number(a[2])}月${Number(a[3])}日报单 · ${Number(b[2])}月${Number(b[3])}日到货`', '`${a[2]}-${a[3]} 报单 → ${b[2]}-${b[3]} 到货`')],
  ['派生名取 order_start（自动开表口径会差一天）', 'vue', (s) => s.replace('buildPeriodName(np.value?.order_end, np.value?.arrival)', 'buildPeriodName(np.value?.order_start, np.value?.arrival)')],
  ['删掉导出确认条（文员又看不见该导哪期）', 'vue', (s) => s.replace('<div class="zp-cur" v-if="currentPeriod">', '<div class="zp-cur" v-if="false">')],
  ['下拉 title 去掉到货日', 'vue', (s) => s.replace(":title=\"p.name + '｜报单 ' + p.order_start + ' ~ ' + p.order_end + (p.arrival_date ? '｜到货 ' + p.arrival_date : '')\"", ":title=\"p.order_start + ' ~ ' + p.order_end\"")],
  ['确认条删掉历史名兼容说明', 'vue', (s) => s.replace(' v-if="!periodNameHasBothDates(currentPeriod.name)"', '')],
  ['改期次表单也改成只读（历史原名无法修正）', 'vue', (s) => s.replace('v-model="pe.name" class="input"', ':value="pe.name" class="input" readonly')],
  ['填报页改回原名（不压短）⇒ 到货日不再并进名字', 'fillWxml', (s) => s.replace("{{period.shortName || period.name || '选择报单周期'}}", "{{period.name || '选择报单周期'}}")],
  ['shortPeriodName 不补到货日（老期次丢信息）', 'pnUtil', (s) => s.replace("if (m) parts.push((+m[1]) + '/' + (+m[2]) + '到货')", "if (m) { /* 故意不补 */ }")],
  ['shortPeriodName 把品牌名排到日期前（截断先吃掉到货日）', 'pnUtil', (s) => s.replace('if (extra) parts.push(extra)', 'if (extra) parts.unshift(extra)')],
  ['我的提交删掉兜底分支（历史期次只剩名称）', 'mineWxml', (s) => s.replace('<block wx:if="{{!item.hideDates}}">', '<block wx:if="{{false}}">')],
  ['hideDates 恒 true（老期次两处日期全丢）', 'mineJs', (s) => s.replace('hideDates: periodNameHasBothDates(normalizePeriodName(r.period_name))', 'hideDates: true')],
  ['periodName 不归一（undefined 渲染出来）', 'mineJs', (s) => s.replace('periodName: normalizePeriodName(r.period_name)', 'periodName: r.period_name')],
  ['期次名写死 tint 色（品牌守卫会红）', 'mineWxss', (s) => s.replace('color:var(--brand-ink)', 'color:#0a4c46')],
  ['后端不补 period_name（前端永远拿不到）', 'erp', (s) => s.replace('d["period_name"] = _pname.get(_pid, "")', 'pass')],
  ['后端另开 SQL 硬写列（缺列租户 500）', 'erp', (s) => s.replace('"SELECT * FROM forecast_periods WHERE id IN (%s)"', '"SELECT id, name FROM forecast_periods WHERE id IN (%s)"')],
  ['后端异常只清一个字典（脏值透出）', 'erp', (s) => s.replace('except Exception:\n                _parr = {}\n                _pname = {}', 'except Exception:\n                _parr = {}')],
  ['小程序判据正则与 Web 漂移', 'pnUtil', (s) => s.replace('s.indexOf(\'到货\') < 0', 's.indexOf(\'报单\') < 0')],
]
for (const [label, key, mutate] of bads) {
  const src = { ...SRC, [key]: mutate(SRC[key]) }
  const changed = src[key] !== SRC[key]
  const p = probe(src)
  const reds = Object.entries(p).filter(([k, val]) => base[k] && !val).map(([k]) => k)
  // 命名格式类坏样本由 H 组纯函数判否，probe 未必覆盖 ⇒ 额外跑一次函数
  let funcRed = false
  try {
    if (key === 'date') {
      const mod = loadDateAsCjs(src.date)
      const n = mod.buildPeriodName('2026-11-07', '2026-11-11')
      funcRed = n !== '11月7日报单 · 11月11日到货'
    } else if (key === 'pnUtil') {
      /* v835：填报页压短名的两条铁律 ——
         ① 历史名缺到货日时，必须用 arrival_date 补出来；
         ② 到货日必须排在品牌名之前（一行被截断时先吃品牌名）。
         任一条破了都算判否。 */
      const mod = loadCommon(src.pnUtil)
      const got = typeof mod.shortPeriodName === 'function'
        ? String(mod.shortPeriodName('9月7日报单 · 蒙牛+简爱', '2026-09-11')) : ''
      const iArrive = got.indexOf('到货')
      const iBrand = got.indexOf('蒙牛')
      funcRed = iArrive < 0 || (iBrand >= 0 && iArrive > iBrand)
    }
  } catch { /* 非法改样本也算被拦 */ funcRed = true }
  ok(changed && (reds.length > 0 || funcRed), label,
    reds.length ? `判否 ${reds.length} 条（${reds[0]}）` : (funcRed ? '纯函数判否' : '⚠️ 未检出'))
}

/* date.js 是 ESM；坏样本只想验「生成出来的字符串」，用最小变换转 CJS 跑。 */
function loadDateAsCjs(code) {
  const body = code.replace(/export (function|const) /g, '$1 ') +
    '\nmodule.exports = { buildPeriodName, periodNameHasBothDates, shiftPeriodNameDates, parsePeriodDates }'
  const mod = { exports: {} }
  new Function('module', 'exports', body)(mod, mod.exports)
  return mod.exports
}

console.log('\n' + (failed === 0 ? 'RESULT: ALL PASS' : `RESULT: FAILED (${failed})`))
process.exit(failed === 0 ? 0 : 1)
