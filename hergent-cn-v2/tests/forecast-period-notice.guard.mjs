/* v931 护栏：「本期须知」按钮 + 居中面板
 * ---------------------------------------------------------------------------------------------
 * 用户需求（2026-11-16）：
 *   「请在电脑端『本期预报』页面设计一个常驻提示，用于展示本期应报品牌名单，功能对标现有
 *     小程序端的横幅提示……先输出设计方案，经审核确认后再编码实现。」
 *   → 方案评审后改为按钮形态：「做成按钮看行不行，点击后弹出一个类似列设置的居中面板，
 *     有本期需报品牌、何时下单等信息，你帮我设计一下，先画个图我看看，没问题后再改代码」
 *   → 拍板（2026-11-16 10:37）：「1.留；2.露出；3.红点吧；4.就『本期须知』吧，不要前面的
 *     问号图标。另把面板里『何时下单』改成『下单日』，把『可报星期』也改成『下单日』」
 *
 * 为什么不做常驻横幅（实测，不是估计）：
 *   · 主工具栏 1600 横向只剩 48px ⇒ 往里插任何按钮都从 66px 折到 104px（挤掉一行商品）；
 *   · 表格工具行插入 90×26 按钮后 1600 仍 34px、1440 仍 72px ⇒ **零代价**，按钮只能放这里；
 *   · 通栏条要占 26~38px 高，等于 37 行变 35 行 —— 而这一页的核心用途就是「一屏多看行」。
 *
 * 本护栏钉 Eleven 件事（每条都对应一个真实会漂的地方）：
 *   A. 必须复用「列设置」那套 `.col-set-*` 骨架，不新造弹窗皮肤；
 *   B. 面板**只读**：不发请求、没有保存按钮；
 *   C. 可报状态/下单日/下次可报日**只读后端**，前端不许自己算星期；
 *   D. 三种关闭方式都要在（遮罩 / Esc / 顶栏 ×）；
 *   E. 按钮文案「本期须知」且**不带问号图标**（用户明确要求）；
 *   F. 红点判据两条，且期次关闭后第二条不许再亮（否则永久噪音）；
 *   F3~F7（v933）. 红点**行内跟字 + 胶囊内垂直居中**（不许再绝对定位溢到角外）、
 *      点开按钮即置为已读、已读短路排在判据前、按期次记不永久静音、读写都要容错；
 *   G. 端点复用小程序那个 `brand-window`，不许另起接口、不许退成 `/preview`；
 *   H. 进度分母是客户列名册且去重（拿 rows 数门店会数成 N 倍）；
 *   I. 不可报的品牌**也要露出**（拍板第 2 点：露出），不许过滤掉；
 *   J. 文案「下单日」两处（区块标题 + 表头），旧的「何时下单」「可报星期」不许回来；
 *   J6~J10（v932）. 到货日必须是**品牌级**（读 `brand_arrivals`），不许整列一个期次日期；
 *   K. 取不到数据静默降级、不 toast —— 附加信息不许挡住报单主流程。
 *
 * 判别力自证：`HG_SRC_ROOT=<v931 改动前副本> node tests/forecast-period-notice.guard.mjs` 必须大面积标红。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = process.env.HG_SRC_ROOT || path.join(ROOT, 'src')
const F = path.join(SRC, 'pages/Forecast.vue')
const P = path.join(SRC, 'components/forecast/PeriodNoticePanel.vue')
for (const f of [F, P]) {
  if (!fs.existsSync(f)) { console.error('  ❌ 找不到 ' + f); process.exit(1) }
}
/* 注释里写满了"旧实现是什么样"的说明（`何时下单`、`可报星期` 这些反例），
   扫进去全是假阳性 —— JS 注释一律剥掉。⚠️ 模板里的 `<!-- -->` 不剥，故断言别去匹配注释文案。 */
const strip = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
const src = strip(fs.readFileSync(F, 'utf8'))
const panel = strip(fs.readFileSync(P, 'utf8'))

let failed = 0
let total = 0
function ok(cond, msg) {
  total++
  if (cond) console.log('  ✅ ' + msg)
  else { console.error('  ❌ ' + msg); failed++ }
}

console.log('\nv931 · 本期须知：按钮（表格工具行）+ 居中面板（复用列设置皮肤）')

/* ── A 骨架 ─────────────────────────────────────────────────────────────── */
ok(/<Teleport to="body">/.test(panel),
  'A1 面板 Teleport 到 body —— 否则会被 .cross-card{overflow:hidden} 与全屏层 .grid-area.is-fs 裁掉')
ok(/class="col-set-modal/.test(panel) && /class="col-set-hd"/.test(panel) && /class="col-set-ft"/.test(panel),
  'A2 复用全站唯一的 .col-set-* 骨架（与「列设置」同一套皮肤，不新造弹窗形态）')

/* ── B 只读 ─────────────────────────────────────────────────────────────── */
ok(!/\bapi\(|\bfetch\(/.test(panel),
  'B1 面板自己不取数（数据由页面传入）—— 面板只负责展示，避免第二份加载路径')
ok(!/<button[^>]*class="[^"]*cs-btn-primary/.test(panel) && !/>\s*保存\s*</.test(panel),
  'B2 面板是只读的：没有「保存」按钮（它不改任何东西，只有「关闭」）')

/* ── C 判定只读后端 ─────────────────────────────────────────────────────── */
ok(/\{\{ b\.weekdays \|\| '不限（每天可报）' \}\}/.test(panel),
  'C1 下单日直接渲染后端 weekdays_label（没配规则的品牌 = 每天可报），前端不拼「每周 X」')
ok(/\{\{ b\.next/.test(panel),
  'C2 下次可报日直接渲染后端 next_date（日历推算已禁用：会给不存在的期次日期）')
ok(!/getDay\(|toLocaleDateString|WEEKDAY_LABEL/i.test(panel),
  'C3 面板里不许自己算星期 —— 2 天/期 与 7 天/周 互质，凭直觉必错（本项目栽过）')
ok(/orderable: j \? !!j\.orderable : true/.test(src),
  'C4 可报状态只读后端；取不到该品牌就按「可报」处理（与后端 fail-open 同向）')

/* ── D 三种关闭方式 ─────────────────────────────────────────────────────── */
ok(/class="col-set-overlay" @click="\$emit\('close'\)"/.test(panel),
  'D1 点遮罩关闭')
ok(/e\.key === 'Escape'/.test(panel) && /addEventListener\('keydown'/.test(panel),
  'D2 Esc 关闭（并要 removeEventListener，别在 body 上留死监听）')
ok(/class="col-set-x"/.test(panel),
  'D3 顶栏右侧 × 关闭（与列设置同一个位置与形态）')

/* ── E 按钮文案与形态 ───────────────────────────────────────────────────── */
const btnBlock = (() => {
  const i = src.indexOf('class="notice-btn"')
  if (i < 0) return ''
  const s = src.lastIndexOf('<button', i)
  const e = src.indexOf('</button>', i)
  return (s >= 0 && e > s) ? src.slice(s, e) : ''
})()
ok(/本期须知/.test(btnBlock),
  'E1 按钮文案「本期须知」（拍板：就这个名）')
ok(btnBlock && !/<Icon/.test(btnBlock),
  'E2 按钮里**不带问号图标**（用户 2026-11-16 明确：「不要前面的问号图标」）')
ok(/<span class="col-set-title">本期须知<\/span>/.test(panel),
  'E3 面板标题也是「本期须知」，与按钮同字')

/* ── F 红点 ─────────────────────────────────────────────────────────────── */
ok(/const noticeDot = computed\(\(\) => \{[\s\S]{0,400}?some\(b => !b\.orderable\)/.test(src),
  'F1 红点判据①：有品牌本期报不了单')
ok(/return !periodClosed\.value && pr\.total > 0 && pr\.left > 0/.test(src),
  'F2 红点判据②：期次还开着、且还有门店一家都没报（关单后不再亮，否则永久噪音）')
ok(/<span v-if="noticeDot" class="n-dot"/.test(src) &&
   /\.notice-btn \.n-dot\{flex:0 0 auto;width:6px;height:6px/.test(src) &&
   !/\.notice-btn \.n-dot\{position:absolute/.test(src),
  'F3 红点是**行内跟字**的小圆点 —— 落在文字后方、由 align-items:center 居中于胶囊中线；' +
  '旧版 position:absolute 会有一半悬在胶囊边框外（用户 2026-11-16：「在胶囊组件内居中显示」）')

/* ── F3~F7（v933）：点击即已读 + 持久记忆 ───────────────────────────────────
 * 用户（2026-11-16）：「为该红点添加点击交互——当用户点击『本期须知』按钮后，红点应被
 * 移除并持久保存状态，避免用户再次进入时重复显示」。
 * 钉四件事：点开就写、写的是**期次**（不是全局永久静音）、短路排在判据前、读写都容错。 */
ok(/function openNotice\(\)[\s\S]{0,320}?markNoticeSeen\(\)/.test(src),
  'F4 点开按钮当场调 markNoticeSeen()（不是等关闭时才记 —— 内容已经看到了，红点就该灭）')
ok(/const noticeDot = computed\(\(\) => \{\s*if \(noticeSeen\.value\) return false/.test(src),
  'F5 「已读」短路必须排在两条判据**之前** —— 排在后面等于没写（红点照样闪）')
ok(/hergent_forecast_notice_seen/.test(src) && /localStorage\.setItem\(NOTICE_SEEN_KEY/.test(src) &&
   /noticeSeenIds\.value\.includes\(noticePid\.value\)/.test(src),
  'F6 按期次记并落 localStorage（刷新/下次进入都记得）；全局永久静音会把下一期的真问题一起吞了')
ok(/JSON\.parse\(localStorage\.getItem\(NOTICE_SEEN_KEY\)/.test(src) &&
   /catch \(e\) \{ noticeSeenIds\.value = \[\] \}/.test(src) &&
   /localStorage\.setItem\(NOTICE_SEEN_KEY, JSON\.stringify\(noticeSeenIds\.value\)\) \} catch \(e\) \{\}/.test(src),
  'F7 localStorage 读/写都容错（隐私模式写不进时只是红点重新亮，不许把页面搞挂）')

/* ── G 数据来源 ─────────────────────────────────────────────────────────── */
ok(/api\('\/api\/forecast\/brand-window\?period_id=' \+ id\)/.test(src),
  'G1 复用小程序横幅那个端点（brand-window），不新建接口')
ok(!/brand-window\/preview/.test(src),
  'G2 不许退成 /preview（那是配置预览，口径是"最近 N 期矩阵"，不是本期状态）')
ok(/loadBrandWindow\(p\.id\)/.test(src),
  'G3 查看态加载完汇总就取一次，切期次会跟着重取')

/* ── H 进度口径 ─────────────────────────────────────────────────────────── */
ok(/const all = \[\.\.\.new Set\(\(cross\.value\.units \|\| \[\]\)\.map\(u => u && u\.name\)\.filter\(Boolean\)\)\]/.test(src),
  'H1 进度分母 = 客户列名册 + 去重（拿 cross.rows 数门店会把一家店数成 N 倍）')
ok(/const done = all\.filter\(n => rep\.has\(n\)\)\.length/.test(src),
  'H2 分子 = 其中「已提交报单」的门店（与疑漏订角标同一个 reportedStores，不另立一份）')

/* ── I 不可报品牌也要露出 ───────────────────────────────────────────────── */
ok((panel.match(/v-for="b in brands"/g) || []).length === 1,
  'I1 品牌只在**一张表**里遍历一次（v949：原来还有一块「本期需报品牌」chips，把品牌名又说了一遍）')
ok(!/brands\.filter\(/.test(panel),
  'I2 不许把「本期不可报」的品牌从列表里剔掉（拍板第 2 点：露出；表里只许按状态换文案）')

/* ── J 文案 ─────────────────────────────────────────────────────────────── */
ok(/<div class="pn-h">\s*品牌与下单日/.test(panel),
  'J1 区块标题含「下单日」（拍板：把「何时下单」改成「下单日」；v949 合并 chips 后成了「品牌与下单日」）')
ok(/<th class="pn-c-d">下单日<\/th>/.test(panel),
  'J2 表头也是「下单日」（拍板：把「可报星期」也改成「下单日」）')
ok(!/何时下单/.test(panel) && !/可报星期/.test(panel),
  'J3 旧文案「何时下单」「可报星期」不许回来')

ok(/<th class="pn-c-d">下单日<\/th><th class="pn-c-a">到货日<\/th><th class="pn-c-s">本期状态<\/th>/.test(panel),
  'J4 到货日夹在「下单日」与「本期状态」之间（用户 2026-11-16 追加：「在下单日后面，本期状态前面」）')

/* ── J6~J10（v932）：到货日改成**品牌级** ───────────────────────────────────
 * 用户（2026-11-16）：「不同品牌到货日不一样，在侧边栏『目标与返利』模块新增品牌目标
 * 时有设置到货日，请在那个里面取数。」
 * ⇒ 到货日不再一律取 `period.arrival_date`（那是基准品牌那一批的日期），改为读后端
 *   `brand_arrivals`（= 该品牌本期报单日 + 该品牌 order_lead_days，与配置表单同一算式）。
 * 钉五件事：表格用品牌值、三态齐全、兜底不冒充、前端不算日期、默认值不改语义。 */
/* 🔴 v949 修正：取模板正文原来用 `indexOf('</template>')` —— 一旦组件里出现**内层**
   `<template v-if>`（v949 的催人区就用了），切片会停在那个内层闭合标签上，后面的表格
   根本没进 tplOnly ⇒ J6/J8 会假红。改用 `lastIndexOf`（最外层 `<template>` 的闭合标签
   必然在最后）—— 这是修工具的盲区，不是放松判据。 */
const iTpl = panel.indexOf('<template>')
const iTplEnd = panel.lastIndexOf('</template>')
const tplOnly = iTpl >= 0 ? panel.slice(iTpl, iTplEnd > iTpl ? iTplEnd : panel.length) : ''
ok(/\{\{ arrivalOf\(b\) \}\}/.test(tplOnly) && !/\{\{ arrivalText \}\}/.test(tplOnly),
  'J6 到货日列渲染的是**该品牌**的值（arrivalOf(b)），不是整列一个期次日期（arrivalText 只许当兜底）')
ok(/src === 'none'[\s\S]{0,40}本期不到货/.test(panel) && /src === 'period'/.test(panel) && /src === 'rule'/.test(panel),
  'J7 三态齐全：rule（品牌自己的）/ none（本期没有它的报单日）/ period（无规则兜底）')
ok(/is-fb[\s\S]{0,120}is-none/.test(tplOnly) && /\.pn-td-a\.is-fb/.test(panel),
  'J8 兜底态在视觉上分开（淡色 + 虚线下划），不许与品牌到货日长得一样')
ok(/arrivalSource/.test(src) && /brand_arrivals/.test(src) && /a\.arrival_date/.test(src),
  'J9 前端只搬运后端 brand_arrivals 的 arrival_date / source，自己不算任何日期')
ok(!/new Date\([\s\S]{0,80}setDate|timedelta|lead_days\s*\+/.test(panel),
  'J10 面板里不许出现日期加减 —— 「报单日 + 提前天数」只有后端 arrival_schedule 一份实现')

/* ── M（v949）：未报门店名单 + 去冗余 + 一屏 ──────────────────────────────
 * 用户（2026-11-17）：「请帮我在『本期须知』里把具体有哪几家门店没报单加上，设计一下看放在
 * 哪个位置，另外把一些冗余的文案去掉，最好一屏显示所有信息」。
 * 钉五件事：
 *   M1 名单与进度条**同一次过滤**算出来（分开写迟早「说差 3 家、只列 2 家」）；
 *   M2 名单本身渲染出来（不是又给个数字）；
 *   M3 全报齐时给一句绿字，不留空容器（空着像加载失败）；
 *   M4 品牌 chips 区 / 长段 hint / 页脚说明三处冗余不许回来；
 *   M5 商品数并进品牌列，不再单独一块。 */
ok(/const unreported = all\.filter\(n => !rep\.has\(n\)\)[\s\S]{0,120}?return \{ total: all\.length, done, left: Math\.max\(0, all\.length - done\), unreported \}/.test(src),
  'M1 未报名单与 done/left 是**同一次过滤**的产物（分子分母名单三者必须同源，否则会出现"说差 3 家、名单 2 家"）')
ok(/:unreported="noticeProgress\.unreported"/.test(src) &&
   /unreported: \{ type: Array, default: \(\) => \[\] \}/.test(panel),
  'M2 名单由页面算好传入面板（面板只展示，口径一处实现）')
ok(/<span v-for="n in unreported" :key="n" class="pn-nm">\{\{ n \}\}<\/span>/.test(panel),
  'M3 名单真的把门店名逐个渲染出来（不是只显示"还差 N 家"这个数字）')
ok(/v-if="unreported\.length" class="pn-miss"/.test(panel) &&
   /v-else class="pn-allok">全部 \{\{ progress\.total \}\} 家门店都已报单/.test(panel),
  'M4 全报齐时换成一句绿字 —— 空名单会让人以为"名单加载失败"')
ok(!/class="pn-chips?"/.test(panel) && !/class="pn-ft-note"/.test(panel) && !/class="pn-hint"/.test(panel),
  'M5 三处冗余不许回来：品牌 chips（与下表重复）、到货日长段推算说明、页脚数据源说明')
ok(/<span class="pn-td-n">\{\{ b\.n \}\}<\/span>/.test(panel),
  'M6 商品数并进品牌列（灰小字），不再单开一块')
ok(/\.pn-nm \{[^}]*var\(--warn-amber\)[^}]*var\(--warn-amber-bg\)/.test(panel),
  'M7 未报门店用「待办黄」而不是危险红 —— 没报单不是错误，是还没做')

/* ── K 降级 ─────────────────────────────────────────────────────────────── */
ok(/catch \(e\) \{[\s\S]{0,260}?bwCtx\.value = null[\s\S]{0,140}?bwErr\.value = '品牌报单日读取失败'/.test(src),
  'K1 取不到就按「都能报」显示（bwCtx=null），不弹 toast、不留半截状态')
ok(!/loadBrandWindow[\s\S]{0,200}?toast\(/.test(src),
  'K2 这个附加信息不许 toast 报错 —— 它挡不住报单，报错就是纯噪音')

/* ── L 落点 ─────────────────────────────────────────────────────────────── */
const iRow = src.indexOf('class="grid-ctl-row"')
const iFilter = src.indexOf('class="tb-filters"')
const iBtn = src.indexOf('class="notice-btn"')
ok(iRow > 0 && iFilter > iRow && iBtn > iFilter,
  'L1 按钮落在表格工具行（.tb-filters）内 —— 实测只有这里两档分辨率都不折行')
ok((src.match(/class="notice-btn"/g) || []).length === 1,
  'L2 只有查看态一个入口（改单态工具行已是 9+1 两行，不再往里挤）')
ok(/<PeriodNoticePanel/.test(src) && /:brands="noticeBrands"/.test(src) && /:progress="noticeProgress"/.test(src),
  'L3 面板实例接的是页面算好的 brands / progress（数据口径一处实现）')

console.log(failed ? `\n  ❌ ${failed} / ${total} 项未通过` : `\n  ✅ 全部 ${total} 项通过`)
process.exit(failed ? 1 : 0)
