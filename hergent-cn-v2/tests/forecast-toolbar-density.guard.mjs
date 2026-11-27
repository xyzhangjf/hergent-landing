#!/usr/bin/env node
/* ── v913 表格工具行「紧凑度」护栏 ────────────────────────────────────────────
   钉住两件事：
     A. 文案「仅员工报单」不许回退成「仅内部员工报单」（它是 1600 一行的宽度前提之一）；
     B. 让 1600 能一行的三处收紧（gap 8→6、本行控件 padding 12→10）不许被"还原成好看的数字"。

   为什么值得单独钉：这三处看起来像"随手调的数字"，实际是**算出来的临界值**。
   1600 实测（改前）：第一行 8 控件 871px + 7×8 gap = 927，最右 1212；
   `.tb-filters` 右界 1268 ⇒ 只剩 56px，而「复制报单」要 8+102=110 ⇒ 差 54px。
   改后：控件 813 + 7×6 = 855，加 6+98 = 959 ≤ 985 ⇒ 富余 30px，一行成立。
   ⇒ 谁把 gap 改回 8、或把 padding 改回 12，1600 就会悄悄退回两行，
     而那是个**不会报错**的回归（只是多占 40px 高度），肉眼很难发现。

   🔴 1440 及以下两行是**预期状态，不是 bug**：9 个控件合计约 1146px、可用仅 823px（差 323px）。
      本护栏不要求它们一行 —— 别在这儿加"必须一行"的断言，那是永远失败的。
   🔴 改动必须限定在「本行内」（`.grid-ctl-row>.tb-filters …`）。若改成全局
      `.btn-sm{padding:…}`，会连带收窄所有工具栏与弹层面板里的按钮 ⇒ C 项专钉这个。 */
import fs from 'fs'
import path from 'path'

const ROOT = process.env.HG_SRC_ROOT || path.resolve(process.cwd(), 'src')
const F = path.join(ROOT, 'pages/Forecast.vue')
const src = fs.readFileSync(F, 'utf8')
// 去注释后判 CSS（注释里保留着改前/改后的说明文字，含旧数字，不能参与匹配）
const noCmt = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')

let pass = 0, fail = 0
function ok(cond, label) {
  if (cond) { pass++; console.log('  ✅ ' + label) }
  else { fail++; console.log('  ❌ ' + label) }
}

console.log('\n=== v913 表格工具行密度护栏 ===\n')

console.log('A｜文案（宽度前提）')
{
  const lbl = (noCmt.match(/> 仅员工报单<\/label>/g) || []).length
  ok(lbl === 2, `A1 「仅员工报单」必须出现 2 处（查看态 + 编辑态），实测 ${lbl}`)
  ok(!/> 仅内部员工报单</.test(noCmt), 'A2 不许回退成「仅内部员工报单」（多 2 字 = 多 26px）')
  ok(/v-model="internalOnly"/.test(noCmt), 'A3 勾选绑定 internalOnly 不许改名（GridZoomCtl / ForecastRow 都在用它）')
}

console.log('\nB｜1600 一行的三处收紧')
{
  // 🔴 锚点必须带行首：全屏态那条 `.grid-area.is-fs .grid-ctl-row{…gap:var(--sp-h6)}` 也含
  //    `.grid-ctl-row{…gap:var(--sp-h6)` 子串，裸写正则会把它当成基础规则 ⇒ 漏判（首跑就踩了）。
  const rowGap = /(^|\n)\.grid-ctl-row\{[^}]*gap:var\(--sp-h6\)/.test(noCmt)
  ok(rowGap, 'B1 .grid-ctl-row 的 gap 必须 6px（var(--sp-h6)）')
  const flGap = /(^|\n)\.grid-ctl-row>\.tb-filters\{[^}]*gap:var\(--sp-h6\)/.test(noCmt)
  ok(flGap, 'B2 .grid-ctl-row>.tb-filters 的 gap 必须 6px')
  const btnPad = /(^|\n)\.grid-ctl-row>\.tb-filters \.btn-sm\{[^}]*padding-left:var\(--sp-h10\)[^}]*padding-right:var\(--sp-h10\)/.test(noCmt)
  ok(btnPad, 'B3 本行 .btn-sm 横向内边距必须 10px（限本行，见 C）')
  const tgPad = /(^|\n)\.grid-ctl-row>\.tb-filters \.tb-toggle\{[^}]*padding-left:var\(--sp-h10\)[^}]*padding-right:var\(--sp-h10\)/.test(noCmt)
  ok(tgPad, 'B4 本行 .tb-toggle 横向内边距必须 10px（限本行，见 C）')
  // 用变量而不是裸 10px（构建的裸 px 检查会拦），那就必须同时钉住变量值 —— 否则
  // 有人把 --sp-h10 从 10px 改成 8px，B3/B4 照样"通过"，而宽度前提已经变了。
  const vars = fs.readFileSync(path.join(ROOT, 'styles/variables.css'), 'utf8')
  ok(/--sp-h10:\s*10px/.test(vars), 'B5 --sp-h10 必须仍等于 10px（B3/B4 的数值前提）')
}

console.log('\nC｜不许全局收窄（会误伤其它工具栏 / 弹层按钮）')
{
  // 全局 .btn-sm{...} 里出现 padding-left/right:10px 即为误伤
  const globalBtn = /(^|\n)\.btn-sm\{[^}]*padding-(left|right):10px/.test(noCmt)
  ok(!globalBtn, 'C1 不许改全局 .btn-sm 的 padding')
  const globalTg = /(^|\n)\.tb-toggle\{[^}]*padding-(left|right):10px/.test(noCmt)
  ok(!globalTg, 'C2 不许改全局 .tb-toggle 的 padding')
  const bang = /\.grid-ctl-row[^{]*\{[^}]*!important/.test(noCmt)
  ok(!bang, 'C3 本行规则不许用 !important（要能被全屏态覆盖）')
}

console.log('\nD｜全屏态优先级不能被打乱')
{
  const fsBtn = /\.grid-area\.is-fs \.grid-ctl-row>\.tb-edit-group>\.btn\{padding-left:9px;padding-right:9px\}/.test(noCmt)
  ok(fsBtn, 'D1 全屏态 9px 那条必须仍在（特异性 4 > 本行 3，靠它压过 B3）')
}

console.log('\nE｜「显示空列」不许回来（v914 撤除）')
{
  /* v914（2026-11-15）用户拍板撤除，两态都删。三条依据（别再按"想不起来为什么删"改回来）：
       ① 判定只认 6 个纯文本主档列 —— 带 fmt 的三列（到货周期 `—` / 下单日 `未设置` /
          分销价 `—`）占位符被当成"有值"，永远进不了收起集合，与注释宣称的"收档案缺口"不符；
       ② 生产实测期次 48（195 个商品行）没有任何一列整列全空 ⇒ 勾不勾表头都是 28 列，长期空转；
       ③ 改单态那颗是纯假旋钮：编辑网格列由 editColKeys（只读 visibleCols）决定，从不读收起集合。
     现口径：**主档列一律全显示**；"我要这列消失"的唯一合法入口是列设置（colVis，显式可恢复）。 */
  const hasToggle = /显示空列/.test(noCmt)
  ok(!hasToggle, 'E1 模板里不许再出现「显示空列」勾选框（查看态/改单态都不许）')
  ok(!/showEmptyCols/.test(noCmt), 'E2 状态量 showEmptyCols 不许回来（有开关=有第二条隐藏列的路）')
  ok(!/hiddenEmptyCols/.test(noCmt), 'E3 「已收起 N 个空列」角标不许回来')
  ok(!/emptyColSet/.test(noCmt), 'E4 空列判定集合 emptyColSet 不许回来')
  // 主档列的渲染路径必须仍然逐列铺开（不许改头换面成别的过滤条件）
  const pushAll = /visibleCols\.value\.forEach\(c => \{\s*\n\s*cols\.push\(\{ type: 'master'/.test(noCmt)
  ok(pushAll, 'E5 colOrderList 必须把 visibleCols 逐列铺开（不得在循环里再套过滤）')
}

console.log('\nF｜「取整」必须是下拉触发器，不是两颗并排按钮（v918）')
{
  /* 用户 2026-11-15：「取整"向上/向下"这套按钮我觉得不好看」，拍板改下拉。删的理由不是审美偏好，
     是**语义错位**（线上像素实测）：
       · 132px = `取整`(24) + **2px** + `向下`(52) + **2px** + `向上`(52) —— 标签与按钮、按钮与
         按钮间距**完全一样** ⇒ 读成一个词「取整向下」＋「向上」；
       · 两颗按钮内距 12px，同行其它按钮 10px ⇒ 唯一"胖一点"的两个，却不成组；
       · 选中态与「今日下单」开启态**完全同形**：一个是开关、一个是二选一，长得一模一样。
     ⇒ 一个设置被做成了两个平级动作，还跟真动作排同一形制。
     改后：`取整 向下 ▾` 约 100px，与「到货周期 ▾ / 复制报单 ▾」同形制。
     🔴 两条红线，任一被破坏都会退化成"半吊子"：
        ① 组件只管触发器，弹层必须留在页面里唯一一份（自带弹层 = 外壳照抄第二份，
           而 `.tb-pop-panel` / `.pop-overlay` / `positionTbPop()` 都是页面 scoped 的，抄了不跟）；
        ② 面板必须复用 `.tb-pop-panel` + `popStyle`，不许自写 fixed 定位（会丢掉翻到上方、
           限高、副驾/全屏层级那几套既有处理）。 */
  const RD = fs.readFileSync(path.join(ROOT, 'components/forecast/RoundDirSeg.vue'), 'utf8')
  const rdNoCmt = RD.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')
  const btns = (rdNoCmt.match(/<button/g) || []).length
  ok(btns === 1, `F1 触发器组件里只能有 1 个 <button>，实测 ${btns}（回到 2 个 = 并排按钮回来了）`)
  ok(!/Teleport|tb-pop-panel|position:fixed/.test(rdNoCmt),
    'F2 组件不许自带弹层（外壳/遮罩/定位都在页面，自带一份就是两个真相）')
  const panels = (noCmt.match(/class="tb-pop-panel round-pop"/g) || []).length
  ok(panels === 1, `F3 页面里「取整」面板必须恰好 1 份（两态共用），实测 ${panels}`)
  ok(/if \(except !== 'round'\) roundPopOpen\.value = false/.test(noCmt),
    'F4 roundPopOpen 必须进 _closePopPanes 互斥（否则会与品牌/复制报单两个弹层同时开着）')
  ok(/<div v-if="roundPopOpen" class="tb-pop-panel round-pop" :style="popStyle"/.test(noCmt),
    'F5 面板必须复用 .tb-pop-panel + popStyle（不自己写 fixed 定位）')
  /* v950 改判：原来要求「两处引用都接 open 与 toggle」（uses === 2）。
     用户 2026-11-17 拍板查看态只展示不可点 ⇒ 只有**改单态**那一颗接 open/toggle，
     查看看态那颗连 @toggle 都不许挂（挂了就等于给灰控件留了开面板的路）。 */
  const uses = (noCmt.match(/:open="roundPopOpen" @toggle="toggleRoundPop"/g) || []).length
  ok(uses === 1, `F6 只有改单态那一颗接 open 与 toggle，实测 ${uses}（=2 说明查看态也能开了）`)
}

console.log('\nN｜「取整」查看态只展示、改单态才可点（v950）')
{
  /* 用户 2026-11-17 原话：「把『取整向下/向上』做成在编辑态才能点击，非编辑态是灰色的，只展示」。
     这是会改全站数字的整期开关：点一下所有行「最终下单 / 加减单」当场重算。查看态看到的是
     **当期已定的口径**，随手一切 ⇒ 满屏数字变了却不是他改的、也没落库 ⇒ 给他看了一份不存在的数据。
     三条判据：① 查看态那颗传 disabled；② 改单态那颗不传；③ 灰掉之后**真的点不动**
     （组件内部也要挡住 emit，不能只靠模板少挂一个事件）。 */
  const rdRaw = fs.readFileSync(path.join(ROOT, 'components/forecast/RoundDirSeg.vue'), 'utf8')
  const rd = rdRaw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')
  ok(/<RoundDirSeg :dir="roundDir" disabled\/>/.test(noCmt),
    'N1 查看态那颗必须传 disabled（灰字纯展示）')
  ok(!/<RoundDirSeg :dir="roundDir" disabled[^>]*@toggle/.test(noCmt),
    'N2 查看态那颗不许再挂 @toggle（挂了就有开面板的路）')
  /* 用「取出所有 <RoundDirSeg …/> 标签」来判，避免正则跨标签误匹配 */
  const rdTags = noCmt.match(/<RoundDirSeg[^>]*\/>/g) || []
  const clickable = rdTags.filter(t => /@toggle=/.test(t))
  ok(rdTags.length === 2, `N3 页面里必须恰好 2 颗「取整」触发器（查看 / 改单各一），实测 ${rdTags.length}`)
  ok(clickable.length === 1 && !/disabled/.test(clickable[0]),
    `N4 可点的必须恰好 1 颗，且不能带 disabled，实测 ${clickable.length} 颗可点`)
  ok(/disabled: \{ type: Boolean, default: false \}/.test(rd),
    'N5 RoundDirSeg 要有 disabled prop')
  /* ③ 真拦得住 —— 光有 prop 不生效等于装饰品 */
  ok(/function onTap\(\) \{\s*\n\s*if \(props\.disabled\) return/.test(rd),
    'N6 disabled 时 onTap 必须早退（组件自己挡 emit，不只靠模板少挂事件）')
  ok(/<Icon v-if="!disabled" name="chevron-down"\/>/.test(rd),
    'N7 灰态不画 ▾（箭头 = "可展开"的承诺，灰着还留着是自相矛盾）')
  /* ① 父级兜底：查看态即使被程序性调用也不许开面板 */
  ok(/function toggleRoundPop \(el\) \{\s*\n[\s\S]{0,400}?if \(!editMode\.value\) return/.test(noCmt),
    'N8 toggleRoundPop 必须有 editMode 早退（双保险）')
  /* ② 退出改单时要收面板 —— 否则面板浮在只读表上，而触发器已经灰了，用户连关它的按钮都点不动 */
  ok(/function leaveEdit\(\) \{[\s\S]{0,320}?roundPopOpen\.value = false/.test(noCmt),
    'N9 leaveEdit 必须收起取整面板')
  /* 视觉判据：灰但不能糊。用 opacity 压暗会让数值看不清，而主管正是靠它核对最终下单 */
  ok(/\.rd-trigger\.is-off[\s\S]{0,200}?border-color:transparent/.test(rd) &&
     /\.rd-trigger\.is-off \.rd-lb,[\s\S]{0,120}?color:var\(--t3\)/.test(rd),
    'N10 灰态要去描边 + 文字转 --t3（做成标签，不是"半透明的按钮"）')
  ok(!/\.rd-trigger\.is-off[^{]*\{[^}]*opacity:/.test(rd),
    'N11 灰态**不许**用 opacity 压暗（数值要看得到）')
  /* 🔴 v950 实测踩的两个坑，都是「看起来改了、其实没生效」那一类，必须钉住：
     ① `.btn` 自带 `display:inline-flex; gap:6px` ⇒ 只改 margin-right 时组内实测仍是 **10px**
        （4px margin + 6px flex gap），跟组外 16px 只差 1.6 倍，两个字还是断的 ⇒ 必须 `gap:0`；
     ② `.btn` 把 font-weight 定在 500 ⇒ 灰态两个词等重、字号只差 1px，层次当场没了
        （而 --t2/--t3 在本项目是同一个色值，换色号救不了）⇒ 标签必须显式 400。 */
  ok(/\.rd-trigger\.is-off\{gap:0\}/.test(rd),
    'N12 灰态必须把 .btn 自带的 flex gap 压成 0（否则组内实际 10px，两个词仍读成两截）')
  ok(/\.rd-trigger\.is-off \.rd-lb\{margin-right:var\(--sp-1\);font-weight:400\}/.test(rd),
    'N13 灰态标签必须 4px 内距 + font-weight 400（层次靠字号/字重，不靠色号）')
}

console.log('\n' + '─'.repeat(52))
const total = pass + fail
if (fail === 0) { console.log(`✅ 全部通过（${total} 项）\n`); process.exit(0) }
console.log(`❌ ${fail}/${total} 项未通过\n`)
process.exit(1)
