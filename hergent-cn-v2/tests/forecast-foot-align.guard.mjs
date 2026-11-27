/* v884 护栏：主表 / 独立合计行「几何同源」—— 禁止两表各自依赖容器宽度
 * ---------------------------------------------------------------------------
 * 为什么需要它 —— 用户原话：「我在点击『内部员工报单』后，合计行的列跟网格严重错位」。
 * 截图像素实测：黄色「合计(小单位)」带 1120→1420、青色「最终下单」带 1320→1700，
 * 位置比 1.27~1.29 且越靠右偏得越多 ⇒ 是「底部表格整体按比例被拉伸」，不是漏列平移。
 * 真机复现（1440 视口，把 .col-total-bar/.col-total-vp 撑到未隐藏时的 2884px）：
 *   主表该列 104px、合计行同列 139px，ratio 1.281 / 1.288 —— 与截图吻合。
 * 根因：两张表各自吃全局 `table.tbl{width:100%}` + 本页 `.cross-tbl{min-width:100%}`，
 *   主表在 overflow:auto 里不被拉伸，独立合计行容器一宽就被 table-layout:fixed
 *   按比例拉伸填满 ⇒ 两表列宽分叉。只写 width 无效（min-width:100% 会撑回去）。
 *
 * ⇒ 钉住结构约束：两态四张表必须共用同一个 computed style（zoom + width/minWidth/maxWidth
 *   全部锁到「可见列 colW 累加」），且列集合变化后必须重同步 --foot-sl。
 *
 * 判别力自证：HG_SRC_ROOT=<v883 旧源码副本> 跑出多项 FAIL / exit 1。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = process.env.HG_SRC_ROOT || path.join(ROOT, 'src')
const F = path.join(SRC, 'pages/Forecast.vue')
if (!fs.existsSync(F)) { console.error('  ❌ 找不到 src/pages/Forecast.vue'); process.exit(1) }
const raw = fs.readFileSync(F, 'utf8')
/* v885：编辑态行尾 td 在子组件里，撤列必须两文件同步检查 */
const ROW_FILE = path.join(SRC, 'components/forecast/ForecastRow.vue')
const rowRaw = fs.existsSync(ROW_FILE) ? fs.readFileSync(ROW_FILE, 'utf8') : ''

/* 模板 HTML 注释 / JS 块注释 / 行注释里写了大量「反例说明」，扫进去全是假阳性 */
const strip = s => s
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
const src = strip(raw)
const rowSrc = strip(rowRaw)

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}
const has = (re) => re.test(src)

console.log('v884 · 主表 / 合计行几何同源')

/* ── ① 唯一宽度真源 ─────────────────────────────────────────────────────── */
const iV = src.indexOf('const viewTableW'), iE = src.indexOf('const editTableW'), iL = src.indexOf('function _lockedTableStyle')
const vBlock = iV >= 0 && iE > iV ? src.slice(iV, iE) : ''
const eBlock = iE >= 0 && iL > iE ? src.slice(iE, iL) : ''
ok(/colOrderList\.value\.reduce/.test(vBlock) && /colW\(c\.key\)/.test(vBlock) && /c\.hidden/.test(vBlock),
  'V1  查看态总宽 = colOrderList 可见列 colW 累加（与主表 colgroup 同判据）')
/* v928：判据从「内联 internalOnly && externalSet」收口到唯一函数 `unitHiddenByName`
   （列级「仅显示有报单」也走它）—— 这里钉的是"与 colgroup 同判据"，不是那个具体表达式。 */
ok(/editColKeys\.value\.reduce/.test(eBlock) && /colW\(k\)/.test(eBlock) &&
   /unitHiddenByName\(k\)/.test(eBlock),
  'V2  改单态总宽 = editColKeys 可见列 colW 累加（与改单态 colgroup 同判据 unitHiddenByName）')

/* ── ② 锁死三件套，容器再宽也拉不动 ────────────────────────────────────── */
const lock = src.match(/function\s+_lockedTableStyle\s*\(w\)\s*\{([\s\S]{0,420}?)\n\}/)
const body = lock ? lock[1] : ''
ok(!!lock, 'V3  存在 _lockedTableStyle 单一构造函数')
ok(/zoom:/.test(body) && /width:/.test(body) && /minWidth:/.test(body) && /maxWidth:/.test(body),
  'V4  同时锁 zoom / width / minWidth / maxWidth（漏 minWidth 会被 min-width:100% 撑回容器宽）')
ok(/zoom:\s*gridZoom\.value\s*\+\s*'%'/ .test(body),
  'V5  zoom 读 gridZoom.value（写成 gridZoom + "%" 会得到 [object Object]%）')
ok(/const\s+px\s*=\s*Math\.max\(1,\s*w\)\s*\+\s*'px'/.test(body) &&
   /width:\s*px/.test(body) && /minWidth:\s*px/.test(body) && /maxWidth:\s*px/.test(body),
  'V6  四个值都来自同一个 px 常量，杜绝两表取到不同宽度')
ok(has(/const\s+viewTableStyle\s*=\s*computed\(\(\)\s*=>\s*_lockedTableStyle\(viewTableW\.value\)\)/) &&
   has(/const\s+editTableStyle\s*=\s*computed\(\(\)\s*=>\s*_lockedTableStyle\(editTableW\.value\)\)/),
  'V7  viewTableStyle / editTableStyle 两个共享 computed 就位')

/* ── ③ 两态四张表全部接同一个 style 对象 ───────────────────────────────── */
const tables = [...src.matchAll(/<table\b[^>]*>/g)].map(m => m[0])
  .filter(t => /class="[^"]*\bcross-tbl\b/.test(t))
ok(tables.length === 4, 'V8  Forecast.vue 里共 4 张 cross-tbl（两态各「主表 + 独立合计行」）', `实得 ${tables.length}`)
const viewBound = tables.filter(t => /:style="viewTableStyle"/.test(t)).length
const editBound = tables.filter(t => /:style="editTableStyle"/.test(t)).length
ok(viewBound === 2, 'V9  查看态主表 + 查看态合计行都绑 viewTableStyle', `实得 ${viewBound}`)
ok(editBound === 2, 'V10 改单态主表 + 改单态合计行都绑 editTableStyle（后者此前连 zoom 都没绑）', `实得 ${editBound}`)
ok(!has(/:style="\{\s*zoom:\s*gridZoom\s*\+\s*'%'\s*\}"/),
  'V11 无遗留的逐表手写 zoom 绑定')
const footEdit = tables.find(t => /aria-label="合计行"/.test(t))
ok(!!footEdit && /:style="editTableStyle"/.test(footEdit),
  'V12 「合计行」那张表确实接上了 editTableStyle')

/* ── ④ 四处 colgroup 同源，防 v2026-1112 隐藏判据被单点漏改 ─────────────── */
const colgroups = [...src.matchAll(/<colgroup>([\s\S]{0,420}?)<\/colgroup>/g)].map(m => m[1])
ok(colgroups.length === 4, 'V13 四处 colgroup 齐全', `实得 ${colgroups.length}`)
ok(colgroups.filter(g => /display:\s*'none'/.test(g)).length === 4,
  'V14 四处 colgroup 都带隐藏列判据（合计行漏隐藏会整段右移）')
ok(colgroups.filter(g => /colOrderList/.test(g)).length === 2 &&
   colgroups.filter(g => /editColKeys/.test(g)).length === 2,
  'V15 查看态两表同源于 colOrderList、改单态两表同源于 editColKeys')

/* ── ⑤ v917：合计条搬进滚动容器吸底 ⇒ 横向跟随 / 高度垫片两套机制全部作废 ────
 * 用户原话：「左右滚动条现在在合计行上方，把合计行和表体分开了」。
 * 滚动条属滚动容器、贴在它底边 ⇒ 合计条只要在容器外，就永远在滚动条下面。
 * 搬进容器 + `sticky bottom:0` 后顺序变成「表体 → 合计条 → 横向滚动条」。
 * 🔴 这一组两个方向都要钉：
 *   · 新结构在位（sticky / max-content / 内层不裁剪）；
 *   · 旧机制不许回来（`--foot-sl` 位移、1/z 缩放补偿、等高垫片）。
 *   只删一半最危险：留下 translateX 会把冻结列推走一份（实测错位 1675px）；
 *   留下垫片会在最后一行与合计条之间多出 20px 空白（实测）。
 * 判别力自证：把 `.col-total-bar` 的 sticky/max-content 还原、把 overflow:hidden 加回，
 *   本组必红。
 */
ok(!has(/function\s+syncFootHeight/) && !has(/function\s+syncFootScroll/),
  'V16 合计条已无任何 JS 横滚/高度同步（同一张滚动画布 ⇒ 天生对齐，不需要补丁）')
ok((src.match(/setProperty\('--foot-sl'/g) || []).length === 0,
  'V17 已无任何 `--foot-sl` 写入（三处全删：查看滚动 / 改单滚动 / 结构重同步）')
ok(!has(/function\s+footSlOf\s*\(/),
  'V21 footSlOf 整条删除（含 1/z 缩放预补偿 —— 它只为抵消 translateX 被 zoom 放大而存在）')
ok(!has(/translateX\(var\(--foot-sl/) && !has(/translateX\(calc\(-1 \* var\(--foot-sl/),
  'V22 合计条不再靠 translateX 跟随，冻结列也不再反向位移（两者同存会把冻结格推走一份）')
ok(!has(/class="foot-pad"/) && !has(/\.foot-pad\{/),
  'V33 已无 `.foot-pad` 节点与样式（垫片方案实测多余：合计条自身占位，滚到底间隙已是 0px）')
ok((src.match(/setProperty\('--foot-h'/g) || []).length === 0,
  'V34 已无 `--foot-h` 写入（高度同步整条删掉，不是留个没人读的变量）')
const barRule = (src.match(/\.col-total-bar\{([\s\S]{0,320}?)\}/) || [])[1] || ''
ok(/position:\s*sticky/.test(barRule) && /bottom:\s*0/.test(barRule),
  'V35 合计条 `position:sticky;bottom:0`（这是"滚动条落到它下方"的唯一实现方式）', barRule ? '' : '未找到规则')
ok(/width:\s*max-content/.test(barRule),
  'V36 合计条宽度 max-content —— 与表体同宽，否则横滚后它留在原地、列位全错')
const vpRule = (src.match(/\.col-total-vp\{([\s\S]{0,220}?)\}/) || [])[1] || ''
ok(!/overflow:\s*hidden/.test(vpRule),
  'V37 `.col-total-vp` 不许 overflow:hidden（它会变成 sticky 包含块，冻结列粘不住）', vpRule)
ok(!has(/\.cross-viewport\+\.col-total-bar/) && !has(/\.edit-grid-wrap\+\.col-total-bar/),
  'V38 不再有「合计条是滚动容器紧邻兄弟」的样式（那正是 v917 要消除的结构）')

/* ── ⑥ v885：编辑态行尾「操作」列已撤除，删除行唯一入口归右键菜单 ────────
 * 用户原话：「这一列的功能是提供删除行按钮，这个功能右键菜单里有，把它放在这儿
 *   一是重复，二是很容易误操作，把不该删的行删掉了」。
 * 撤列必须四处同步：editColKeys（colgroup 真源）/ thead th / ForecastRow 行尾 td / 表尾 td；
 * 少撤一处 ⇒ td 数 > col 数，table-layout:fixed 下整表错位（v884 刚修好几何同源）。
 */
ok(!has(/keys\.push\('op'\)/) && !has(/class="op-th"/) &&
   !has(/startResize\(\$event,\s*'op'\)/) && !has(/\bop:\s*64\b/) && !has(/\bop:\s*'操作'/),
  'V23 Forecast.vue 无「操作」列（列序 / 表头表尾 / 拖拽手柄 / 默认列宽 / 自适应表头文本全清）')
ok(rowSrc.length > 0 && !/class="op-th"/.test(rowSrc) && !/ctx\.delRow\(/.test(rowSrc),
  'V24 ForecastRow.vue 行尾删除按钮已撤除（无 op-th 格、无 delRow 调用）')

/* 静态列数一致性：thead 的 `<th>` + 两个 ForecastHeadCell（各渲染一列组）=
   表尾 foot-row 的 `<td>` = 行组件的 `<td>`。三者任一处漏撤 op 都会不等。 */
const n = (s, re) => (s.match(re) || []).length
const eh0 = src.indexOf('<table ref="editTblEl"'), eh1 = src.indexOf('</thead>', eh0)
const headBlock = eh0 >= 0 && eh1 > eh0 ? src.slice(eh0, eh1) : ''
const ft0 = src.indexOf('aria-label="合计行"'), fr0 = src.indexOf('<tr class="foot-row">', ft0)
const fr1 = src.indexOf('</tr>', fr0)
const footBlock = fr0 >= 0 && fr1 > fr0 ? src.slice(fr0, fr1) : ''
const headN = n(headBlock, /<th\b/g) + n(headBlock, /<ForecastHeadCell\b/g)
const footN = n(footBlock, /<td\b/g), rowN = n(rowSrc, /<td\b/g)
ok(headN > 0 && headN === footN && footN === rowN,
  'V25 编辑态表头 / 表尾 / 行组件列数三者一致（撤列四处同源）',
  `thead=${headN} foot=${footN} row=${rowN}`)

ok((src.match(/@click="ctxDeleteRow"/g) || []).length >= 2 && has(/function\s+ctxDeleteRow\s*\(/),
  'V26 右键菜单「删除此行 / 删除选中行」两个入口与实现仍在（撤按钮不撤功能）')
ok(has(/async\s+function\s+delRow\s*\(/) && has(/store\.confirm\(/),
  'V27 带二次确认的单行删除实现保留备用，未连同按钮一起误删')
ok(has(/:colspan="editColKeys\.length"/),
  'V28 分批挂载占位行仍按 editColKeys 动态算 colspan（撤列后自动少一格）')

/* ── ⑦ v886：加单格「分摊」按钮不再压数字（格内两段式） ─────────────────────
 * 用户原话：「当前『分摊』按钮遮挡了加单数量，需调整位置、尺寸或显示方式，
 *   确保按钮与加单数量均清晰可见、互不重叠」。
 * 事故数据：按钮 29.6×15 贴右下角，数字右边界 2848 落在按钮 [2823.4, 2853] 内 ⇒ 整格只剩「分摊」。
 * ⇒ 钉住三个配套数值：按钮 26×16 贴右 2px、数字区 padding-right ≥ 26+2+4、列默认宽 92。
 */
const ab = src.match(/:deep\(\.pt-alloc-btn\)\{([\s\S]{0,420}?)\}/)
const abBody = ab ? ab[1] : ''
const n1 = (re) => { const m = abBody.match(re); return m ? Number(m[1]) : NaN }
const abW = n1(/width:\s*(\d+)px/), abH = n1(/height:\s*(\d+)px/), abR = n1(/right:\s*(\d+)px/)
const padM = src.match(/\.cross-tbl :deep\(\.pt-xmtd \.cell-input\.cell-qty\)\{\s*padding-right:\s*([^;}]+)/)
/* 间距档位纪律：padding-right 必须写 var(--sp-7)（=32px），护栏按令牌表换算成 px 再比 */
const varsCss = (() => { try { return fs.readFileSync(path.join(SRC, 'styles/variables.css'), 'utf8') } catch { return '' } })()
const sp7 = Number((varsCss.match(/--sp-7:\s*(\d+)px/) || [])[1]) || 32
const padR = padM ? (/var\(--sp-7\)/.test(padM[1]) ? sp7 : (parseInt(padM[1], 10) || 0)) : 0
const needPad = (abW || 0) + (abR || 0) + 4
ok(!!abBody && abW === 26 && abH === 16 && abR === 2 &&
   /top:\s*50%/.test(abBody) && /translateY\(-50%\)/.test(abBody) && /padding:\s*0/.test(abBody) &&
   /display:\s*flex/.test(abBody) && /align-items:\s*center/.test(abBody),
  'V29 分摊按钮固定 26×16、贴右 2px、垂直居中、flex 居中文字、内边距为 0',
  `w=${abW} h=${abH} right=${abR}`)
ok(padR >= needPad && needPad > 0,
  'V30 数字区右侧留白 ≥ 按钮宽 + 贴边 + 4px 间隙（改按钮尺寸必须同步这条）',
  `padding-right=${padR} 需要≥${needPad}`)
ok(/extra:\s*92\b/.test(src),
  'V31 加单列默认宽 92px（78px 时数字区只剩 40px，5 位数放不下）')
ok(!/本格右下角/.test(src),
  'V32 悬停文案已同步为「本格右侧」（按钮位置改了，文案不能留旧说法）')

/* ── ⑧ v922：合计条 ↔ 横向滚动条之间不许再出现「缝」 ───────────────────────
 * 用户原话：「本期预报页面的左右滚动条和合计中间有一条缝隙，没有把商品名称挡住」。
 * v922 判成「轨道半透明」（改成实色 --bg4），线上仍复现 ⇒ v923 找到真因：
 * 写了 `scrollbar-color` 之后 Chrome 走 fluent 绘制，轨道/滑块都是**内缩+圆角胶囊**，
 * 17px 的滚动条盒子里只有中间 11~15px 被涂，**上沿留一条没涂到的带子**，
 * 而下层表体是按边框盒裁剪的 ⇒ 那条带子里露出行的上半截（用户截图里合计条下那 3px 文字）。
 * 治法：`scrollbar-color: auto` 交回 `::-webkit-scrollbar-*`，轨道是**满铺矩形**，涂满整盒。
 * 🔴 这两件事互斥：`scrollbar-color` 有值 ⇒ 伪元素全部失效（v922 实测 !important 也无效，
 *   连 v454 想要的 height:18px 都从未生效过）。所以下面四条一起钉住。
 */
ok(/\.cross-viewport,\s*\.edit-grid-wrap\{scrollbar-color:\s*auto\}/.test(src),
  'V39 滚动条必须交回 `::-webkit-scrollbar` 控制（scrollbar-color:auto）',
  '—— 留着颜色值的 scrollbar-color 会走胶囊绘制，轨道上沿留白露表体')
ok(!/scrollbar-color:\s*var\(--/.test(src),
  'V40 不许给 scrollbar-color 赋颜色值（哪怕实色 --bg4 —— 那会让下面四条伪元素全部失效）')
ok(/\.cross-viewport::-webkit-scrollbar,[\s\S]{0,200}height:15px;width:15px;background:var\(--bg4\)/.test(src),
  'V41 滚动条盒子必须满铺实色底（height:15px + background:var(--bg4)；15px 是为了占位与改前一致、一屏行数不变）')
ok(/\.cross-viewport::-webkit-scrollbar-track,[\s\S]{0,120}background:var\(--bg4\)/.test(src) &&
   /\.cross-viewport::-webkit-scrollbar-corner,[\s\S]{0,120}background:var\(--bg4\)/.test(src),
  'V42 轨道与右下交叉角都必须涂满 --bg4（漏一个就留一条缝）')

ok(/\.col-total-bar::after\{[^}]*top:100%;height:4px;[^}]*background:var\(--bg4\)/.test(src) &&
   /\.col-total-bar::after\{[^}]*pointer-events:none/.test(src),
  'V43 合计条必须有 4px 同色裙边兜底（任何一套滚动条绘制下，那条带子都盖得住）')

console.log(failed ? `\n  ❌ ${failed} 项未通过` : '\n  ✅ 全部 42 项通过')
process.exit(failed ? 1 : 0)
