/* ============================================================================
   契约：候选输入框（SuggestInput）—— 「聚焦即全量 / 自由输入不被削 / 弹窗归我们」。

   背景（2026-12-11，用户在真机上报的两个 P1）：
     ① 新建商品 → 包装单位页签 → 「小单位」下拉只有「件」一条；
     ② 浅色模式下这个下拉弹窗是**黑底**。
   同一处根因：用的是原生 `<datalist>`。
     · 它的过滤是浏览器固有行为（Chrome 按输入框当前值做过滤）⇒ 小单位默认值「件」
       一进框，聚焦后候选只剩「件」。接口本身 200 / 10 条 / 名字全对，**不是没数据**。
     · 它的弹窗是浏览器私有 UI，CSS 与主题变量都够不到 ⇒ 按操作系统深色模式渲染。
   结论：换自绘候选列表。本契约就是把「换了以后不许退化回原生 / 不许丢自由输入」
   这几件事钉住。

   🔴 本契约**只管行为与来源**，不管好看不好看。
   ⚠️ 扫描纪律：
     · 断言前**先剥 HTML 注释** —— 本仓注释里写满了被禁写法本身（`<datalist>`、
       `startsWith`、`background:#000`），不剥会把文档判成违规（v664/v671 同族）。
     · 一律用 Node 正则（本机 shell `grep "A|B"` 会静默失效）。

   🔴 2026-12-12 重构（本轮的核心改动）：
     「浮层挡住了别的控件」那一段判定（isContainer / usableControl / focusableOf /
      探查与让路分支）已从 `SuggestInput.vue` 的 `<script setup>` 抽到
      `src/components/suggest/panelGuard.mjs`（纯 ESM、零 Vue 依赖）。
      ⇒ 契约改为**直接 import 真函数、用普通对象桩驱动**，判据是行为级的。
     旧写法（`fnBody()` 正则切函数体 + `new Function` 拼源码跑）已全部删除：
     那套对重构过敏（改个名 / 加个参数 / 改成 async 就误红甚至整段崩），
     而且只能证明「源码里出现过某个词」，证明不了行为。
     坏样本也随之改成**对模块导出函数的行为变异**（注入退化实现 / 退化桩），
     不再在内存里改源码字符串。
   ========================================================================== */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import {
  isContainer,
  usableControl,
  focusableOf,
  createPanelGuard,
  resetForOpen,
  FOCUSABLE_SEL,
  TEXTUAL_SEL,
} from '../src/components/suggest/panelGuard.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'src')

let pass = 0
let fail = 0
const fails = []

function ok (cond, label, extra = '') {
  if (cond) { pass++; console.log('  ✅ ' + label) }
  else { fail++; fails.push(label); console.log('  ❌ ' + label + (extra ? '  ← ' + extra : '')) }
}

const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8')
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex')

/** 剥 HTML 注释（保留行数，便于定位；注释里的反面教材不算实现）。 */
function stripHtmlComments (s) {
  return s.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
}
/** 剥 JS 块注释与行注释（注释里大量出现 `startsWith` / `trim` 这类被禁字样的讲解）。 */
function stripJsComments (s) {
  return s
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(Math.max(0, m.length - p1.length)))
}
/** 取 <template> / <script> / <style> 三段。 */
function part (src, tag) {
  const m = src.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`))
  return m ? m[1] : ''
}
/** 剥 CSS 注释（组件样式注释里就写着 `color-scheme` 这个反面教材，
 *  不剥会把"讲解为什么不用它"判成"用了它"——v664/v671 同族教训）。 */
function stripCssComments (s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
}

const CMP_REL = 'components/SuggestInput.vue'
const GUARD_REL = 'components/suggest/panelGuard.mjs'
const MODAL_REL = 'components/product/ProductEditModal.vue'
const cmpRaw = read(CMP_REL)
const guardRaw = read(GUARD_REL)
const modalRaw = read(MODAL_REL)
const md5Cmp0 = md5(cmpRaw)
const md5Guard0 = md5(guardRaw)
const md5Modal0 = md5(modalRaw)

const cmp = stripJsComments(stripHtmlComments(cmpRaw))
const cmpTpl = stripHtmlComments(part(cmpRaw, 'template'))
const cmpCss = stripCssComments(part(cmpRaw, 'style'))
const cmpScr = stripJsComments(part(cmpRaw, 'script'))
const guardScr = stripJsComments(guardRaw)
/* 令牌定义在 variables.css 里 —— 引用一个「没定义过」的变量不会报错，只会静默失效
   （层级退回 auto ⇒ 浮层被页面元素压住）。所以契约要亲自读一次那份文件。 */
const CSS_VARS = stripCssComments(read('styles/variables.css'))

/* ============================ 判据（纯函数 / 行为级） ============================
   判据尽量以「喂桩 → 看行为」的形式写：坏样本把退化实现/退化桩注入进来，
   判据必须判红。只有模板结构 / CSS 令牌 / 文案这类没有行为可言的，才保持文本级。 */

/** ① 聚焦时**无条件**给全量候选：必须有 `typed` 闸门，且未敲键时原样返回全量池。 */
function judgeFocusShowsAll (script) {
  if (!/typed\s*=\s*ref\(\s*false\s*\)/.test(script)) return false
  if (!/function\s+openPanel\s*\(/.test(script)) return false
  const m = script.match(/const\s+filtered\s*=\s*computed\([\s\S]*?\)\s*\n/)
  if (!m) return false
  const body = m[0]
  const gate = /if\s*\(\s*!\s*typed\.value[\s\S]{0,40}\)\s*return\s+opts\.value/.test(body)
  return gate
}

/** ①b **行为级**：真调 `resetForOpen`，要求它把 `typed` 按回 false、`idx` 归 -1、`place` 跑一次。
 *  比静态 grep 硬：谁把这行删了/挪了，`typed` 会保持 true —— 正是「聚焦又只剩 1 条」的变异。 */
function judgeOpenPanelResetsTyped (resetFn = resetForOpen) {
  const state = { open: { value: false }, typed: { value: true }, idx: { value: 5 } }
  let placeCalled = 0
  try {
    resetFn(state, () => { placeCalled += 1 })
  } catch (e) {
    return false
  }
  return state.open.value === true && state.typed.value === false && state.idx.value === -1 && placeCalled === 1
}

/** ② 输入后按「包含」匹配，不是前缀（前缀正是原生 datalist 的病）。 */
function judgeIncludesMatch (script) {
  const m = script.match(/const\s+filtered\s*=\s*computed\([\s\S]*?\)\s*\n/)
  if (!m) return false
  const body = m[0]
  if (/\.startsWith\s*\(/.test(body)) return false
  return /\.includes\s*\(\s*query\.value\s*\)/.test(body)
}

/** ③ 主题只走本仓变量：弹窗底色 / 描边 / 文字都必须是 var(--…)，且不依赖 color-scheme。 */
function judgeThemeVars (css) {
  if (!/\.si-pop\s*\{[\s\S]*?\}/.test(css)) return false
  const pop = css.match(/\.si-pop\s*\{([\s\S]*?)\}/)[1]
  const need = [
    /background\s*:\s*var\(--bg\b/,
    /border\s*:\s*[^;]*var\(--bd\b/,
    /color\s*:\s*var\(--t1\b/,
    /z-index\s*:\s*var\(--z-sug-pop\b/,
  ]
  if (!need.every((re) => re.test(pop))) return false
  // 🔴 不许依赖 color-scheme：本仓 :root 恒 light，依赖它等于把黑底问题重新交回浏览器
  if (/color-scheme/.test(css)) return false
  // 写死颜色的声明 = 深色主题下必然错一个（背景用 var 但描边写死这类也要拦住）
  if (/(?:^|[;{\s])background\s*:\s*#[0-9a-fA-F]{3,8}/.test(css)) return false
  if (/(?:^|[;{\s])color\s*:\s*#[0-9a-fA-F]{3,8}/.test(css)) return false
  return true
}

/** ④ 无障碍与键盘：combobox / listbox / option / aria-activedescendant 全套。
 *  ⚠️ `aria-controls` 必须**跟着 open 走**（收起时不指向不存在的节点 = 悬空引用）。 */
function judgeAria (tpl, script) {
  return /role="combobox"/.test(tpl) &&
    /:aria-expanded=/.test(tpl) &&
    /:aria-controls="[^"]*\blistId\b[^"]*"/.test(tpl) &&
    /:aria-controls="[^"]*\bopen\b[^"]*"/.test(tpl) &&
    /:aria-activedescendant="activeDescendant"/.test(tpl) &&
    /role="listbox"/.test(tpl) &&
    /role="option"/.test(tpl) &&
    /:aria-selected=/.test(tpl) &&
    /const\s+activeDescendant\s*=\s*computed/.test(script)
}

/** ⑤ 回车选候选时不许把回车继续传给表单（否则顺手提交 / 关闭模态）。 */
function judgeEnterNoSubmit (script) {
  const m = script.match(/if\s*\(\s*k\s*===\s*'Enter'\s*\)\s*\{([\s\S]*?)\n  \}/)
  if (!m) return false
  const body = m[1]
  return /preventDefault\s*\(/.test(body) && /pick\s*\(/.test(body)
}

/** ⑤b 回车那个 `if` 的**条件本身**：必须同时要求「面板开着」与「有高亮项」。
 *  🔴 QA 变异 M5b 的教训：只看函数体里有没有 preventDefault，把条件改成「只要 open 就吞」
 *     照样全绿 —— 而那会让整页回车都提交不了（连没开面板、没高亮的正常回车也吞掉）。 */
function judgeEnterGuardCond (script) {
  const m = script.match(/k\s*===\s*'Enter'[\s\S]{0,120}?if\s*\(([^)]*)\)\s*\{/)
  if (!m) return false
  const cond = m[1]
  return /\bopen\.value\b/.test(cond) && /idx\.value\s*>=\s*0/.test(cond)
}

/** ⑪ 焦点选择器不许**裸匹配** `tabindex`（QA 2026-12-11 二报，一个字符的雷）。
 *  这条只能对**选择器字符串**判：它是「写法」本身，没有别的行为入口；
 *  但它的后果（容器被当成控件 ⇒ 候选全让路）另有行为级判据 ⑥c 兜住。 */
function judgeFocusSel (sel) {
  // ⚠️ `[tabindex]` 这个子串在正确写法里也**存在**（`[tabindex]:not([tabindex="-1"])`
  //    的开头就是它），所以不能直接用 `/\[tabindex\]/` 判裸匹配 —— 要判「后面没跟 :not 豁免」。
  if (/\[tabindex\](?!:not\(\[tabindex="-1"\]\))/.test(sel)) return false
  return /\[tabindex\]:not\(\[tabindex="-1"\]\)/.test(sel)
}

/** ⑨ 层级令牌必须**真的定义过**（不是只被引用）：引用一个没定义的变量 = 静默失效。 */
function judgeZTokenDefined (cssVars) {
  return /--z-sug-pop\s*:\s*\d+/.test(cssVars)
}

/** ⑩ 模板里不许再给候选项加一层 `includes` 过滤（问题 1 换个姿势复发）。 */
function judgeNoTemplateRefilter (tpl) {
  return !/v-(?:show|if)\s*=\s*"[^"]*includes\s*\(/.test(tpl)
}

/** ⑥ 自由输入不被削：输入即原样上抛，不许 trim / 截断 / 改写。 */
function judgeFreeInput (script) {
  if (!/emit\('update:modelValue',\s*e\.target\.value\)/.test(script)) return false
  if (/e\.target\.value\.trim\s*\(/.test(script)) return false
  return true
}

/** ⑦ 空态三种可分：正在读 / 读取失败 / 没有数据 / 没有匹配 —— 四句各不相同且中文无英文缩写。 */
function judgeEmptyStates (script) {
  const pick = (name) => {
    const m = script.match(new RegExp(`${name}\\s*:\\s*\\{\\s*type:\\s*String,\\s*default:\\s*'([^']*)'`))
    return m ? m[1] : ''
  }
  const t = ['emptyText', 'errorText', 'noMatchText', 'loadingText'].map(pick)
  if (t.some((x) => !x)) return false
  if (new Set(t).size !== 4) return false
  // 界面文案禁英文缩写：默认文案里不许出现连续 2 个以上拉丁字母
  if (t.some((x) => /[A-Za-z]{2,}/.test(x))) return false
  return /if\s*\(props\.loading\)/.test(script) && /if\s*\(props\.loadError\)/.test(script)
}

/* ====================== 支柱：给「让路」逻辑喂普通对象桩 ======================
   这些桩模拟的是真机里出现过的四种「浮层底下压着谁」：
     · 模态根（`tabindex="-1"` 的焦点兜底容器）→ 候选照常选中；
     · 真输入框 → 让路、把焦点交过去、不取候选；
     · 原生下拉框 → **真让路**（浮层同步藏掉，浏览器自己把 mousedown 派给它）；
     · 只读输入框（条码 / 换算比）→ 不算「用户想点的控件」，候选照常选中。
   桩的字段严格按真函数读取的属性补齐：
     isContainer 读 nodeType / matches / isContentEditable / getAttribute；
     usableControl 读 nodeType / disabled / readOnly；
     focusableOf 读 closest / label.control / getBoundingClientRect。 */

const REAL_DOC = globalThis.document
function withDoc (doc, fn) {
  globalThis.document = doc
  try { return fn() } finally {
    if (REAL_DOC === undefined) delete globalThis.document
    else globalThis.document = REAL_DOC
  }
}

function mkContainer () {
  const root = {
    nodeType: 1,
    isContentEditable: false,
    disabled: false,
    readOnly: false,
    getAttribute: (k) => (k === 'tabindex' ? '-1' : null),
    matches: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 700, right: 900, bottom: 700 }),
  }
  // 模拟「选择器里只要出现 [tabindex]（不管有没有 :not）就命中容器」——
  // 相当于再过一道：即使选择器写法退化，容器型保险也该兜住。
  root.closest = (sel) => (String(sel).includes('[tabindex]') ? root : null)
  return root
}

function mkInput (opts = {}) {
  const inp = {
    nodeType: 1,
    id: 'si-mid-input',
    isContentEditable: false,
    disabled: false,
    readOnly: !!opts.readOnly,
    getAttribute: () => null,
    focusCalls: 0,
    focus () { this.focusCalls += 1 },
    matches: (sel) => (opts.matches ? opts.matches(sel) : String(sel).includes('input')),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 32, right: 200, bottom: 32 }),
  }
  inp.closest = (sel) => (String(sel).includes('input') && !opts.noSelf ? inp : null)
  return inp
}

function mkSelect () {
  const sel = {
    nodeType: 1,
    isContentEditable: false,
    disabled: false,
    readOnly: false,
    getAttribute: () => null,
    focusCalls: 0,
    pickerCalls: 0,
    focus () { this.focusCalls += 1 },
    showPicker () { this.pickerCalls += 1 },
    matches: (s) => String(s).includes('select'),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 32, right: 200, bottom: 32 }),
  }
  sel.closest = (s) => (String(s).includes('select') ? sel : null)
  return sel
}

/** 「点它就是要它自己动作」的按钮型桩：能聚焦、但**不该**被拦默认动作。
 *  用来证明 ⑥b 真的在数 preventDefault 次数（不是走过场）。 */
function mkButton () {
  const b = {
    nodeType: 1,
    isContentEditable: false,
    disabled: false,
    readOnly: false,
    getAttribute: () => null,
    focusCalls: 0,
    focus () { this.focusCalls += 1 },
    // ⚠️ 判据要精确到「是 FOCUSABLE_SEL 这条」，不能只 /button/：
    //    TEXTUAL_SEL 里也含 `[type=button]` 字样，粗判会让按钮被误认成文本框。
    matches: (s) => (String(s).includes('button') && !String(s).includes('[type=')),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 80, height: 32, right: 80, bottom: 32 }),
  }
  b.closest = (s) => (String(s).includes('button') && !String(s).includes('[type=') ? b : null)
  return b
}

/** 造一次按下并真跑守卫。返回全部可观测行为（不读源码、不看函数体）。 */
function runGuard (makeGuard, opts) {
  const o = opts || {}
  const underNode = o.underNode === undefined ? mkInput() : o.underNode
  const overrides = o.overrides || {}
  const log = { close: 0, refocus: 0, prevent: 0, peWrites: [], layoutReads: 0, efpWhileNone: 0, display: 'block' }
  let pe = 'auto'

  const panel = { contains: (n) => n === panel, style: {} }
  Object.defineProperty(panel.style, 'pointerEvents', { get: () => pe, set: (v) => { log.peWrites.push(v); pe = v } })
  Object.defineProperty(panel.style, 'display', { get: () => log.display, set: (v) => { log.display = v } })
  if (overrides.noLayoutProbe) {
    // 退化桩：offsetHeight 是个普通字段 ⇒ 守卫读它也「刷不动」样式
    panel.offsetHeight = 200
  } else {
    Object.defineProperty(panel, 'offsetHeight', { get () { log.layoutReads += 1; return 200 } })
  }

  const selfInput = { nodeType: 1, id: 'si-small-input', focus () {} }
  let passFlag = false
  const deps = {
    getPanelEl: () => panel,
    getInputEl: () => selfInput,
    close: () => { log.close += 1 },
    refocusInput: overrides.refocusInput || (() => { log.refocus += 1 }),
    markPass: overrides.markPass || (() => { passFlag = true }),
    takePass: () => { const v = passFlag; passFlag = false; return v },
  }

  // 命中的节点：不给退路坐标时用指针坐标探。刷过样式（读过布局）才命得中下面的控件，
  // 否则仍命中浮层自己 —— 这正是真机里「不强制 reflow 探针永远返回浮层」的现象。
  const doc = {
    activeElement: underNode || null,
    contains: () => true,
    elementFromPoint: () => {
      if (log.layoutReads > 0) {
        if (pe === 'none') log.efpWhileNone += 1
        return underNode
      }
      return panel
    },
  }

  const li = o.blank ? null : { nodeType: 1, closest: (s) => (s === '.si-opt' ? li : null) }
  const target = {
    nodeType: 1,
    closest: (s) => (s === '.si-opt' ? li : null),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 20, right: 100, bottom: 20 }),
  }
  const ev = { button: 0, target, clientX: 400, clientY: 300, preventDefault: () => { log.prevent += 1 } }

  return withDoc(doc, () => {
    const guard = makeGuard(deps)
    guard.onPointerDown(ev)
    // 一次性标记：第一次读必须为真、第二次必须为假（读完即清）
    const first = deps.takePass()
    const second = deps.takePass()
    return {
      passed: first,
      passedAgain: second,
      close: log.close,
      refocus: log.refocus,
      prevent: log.prevent,
      peWrites: log.peWrites,
      layoutReads: log.layoutReads,
      efpWhileNone: log.efpWhileNone,
      display: log.display,
      focusCalls: underNode && typeof underNode.focusCalls === 'number' ? underNode.focusCalls : 0,
      pickerCalls: underNode && typeof underNode.pickerCalls === 'number' ? underNode.pickerCalls : 0,
    }
  })
}

/** ⑥b **行为级**：按下先探查浮层底下是什么 ——
 *   · 底下是**别的可编辑控件** ⇒ 让路：置一次性放行标记、收面板、**不取候选**；
 *   · 底下是**焦点兜底容器** ⇒ 按「没有控件」处理，候选照常选中；
 *   · 底下是**原生下拉** ⇒ 真让路（见 ⑥d）；
 *   · 底下是**只读控件** ⇒ 同样按「没有控件」处理。
 *  同时钉住探查本身：先 `pointerEvents:'none'`、读一次布局强制刷新、探完还原。 */
function judgePassThroughBehavior (makeGuard = createPanelGuard, overrides = {}) {
  // 1) 真输入框：让路
  const editable = (overrides.mkTextual || mkInput)()
  const a = runGuard(makeGuard, { underNode: editable, overrides })
  if (a.passed !== true) return false
  if (a.passedAgain !== false) return false          // 标记必须一次性
  if (a.close !== 1) return false
  if (a.prevent !== 1) return false                  // 文本框类必须拦默认动作，否则焦点被抢回
  if (a.focusCalls < 1) return false
  if (a.layoutReads < 1) return false                // 必须强制一次样式刷新
  if (a.efpWhileNone < 1) return false               // 探查时浮层必须已经让路
  if (a.peWrites.join('>') !== 'none>auto') return false   // 让路 → 还原

  // 2) 模态根（tabindex="-1"）：不许让路
  const b = runGuard(makeGuard, { underNode: mkContainer(), overrides })
  if (b.passed !== false) return false
  if (b.close !== 0) return false
  if (b.prevent !== 0) return false

  // 3) 只读控件：不许让路（点它没有任何用处）
  const c = runGuard(makeGuard, { underNode: mkInput({ readOnly: true }), overrides })
  if (c.passed !== false) return false
  if (c.close !== 0) return false
  return c.prevent === 0
}

/** ⑥c **行为级**：容器识别 + 可用性过滤（纯函数，直接喂桩）。
 *  选择器再退化，容器保险也必须兜住 —— 这是「一个字符的雷」的第二道防线。 */
function judgeContainerNotStolen (focusableImpl = focusableOf) {
  const c = mkContainer()
  const i = mkInput()
  const s = mkSelect()
  const ro = mkInput({ readOnly: true })
  if (focusableImpl(c, 400, 300) !== null) return false
  if (focusableImpl(i, 400, 300) !== i) return false
  if (focusableImpl(s, 400, 300) !== s) return false
  // 只读控件：能聚焦但点不了 ⇒ 不是「用户想点的控件」
  if (focusableImpl(ro, 400, 300) !== null) return false
  // 裸 [tabindex] 桩（选择器退化到会命中模态根）：仍要被 isContainer 兜住
  const bare = mkContainer()
  bare.closest = () => bare
  if (focusableImpl(bare, 400, 300) !== null) return false
  // 反向对照：容器类型识别本身要成立（否则上面几条是「永远返回 null」的空判据）
  return isContainer(c) === true && isContainer(i) === false &&
    usableControl(i) === i && usableControl(ro) === null
}

/** ⑥d **行为级**：候选压在**原生下拉框**上时的让路方式（本轮 2026-12-12 的核心修复）。
 *
 *  先说实测（真机 Chrome 158，商品编辑「包装单位」页签，大单位候选浮层压住「采购默认单位」）：
 *    · 旧写法：`focus()` + `close()`。结果 `activeElement === select`，但 `:open === false`
 *      —— 原生下拉**没展开**；mousedown 的 target 是 `BODY`（原命中目标已被摘掉）。
 *      用户点一下「什么都没发生」，必须点第二次才展开。
 *    · 「同步 display:none，让浏览器把 mousedown 派给 select」**做不到**：
 *      Chrome 在 pointerdown 那一刻就把这次按下的 mousedown 目标定死了 ——
 *      mousedown 派发时 `elementFromPoint()` 已返回 SELECT，`e.target` 仍是 BODY。
 *
 *  ⇒ 最终实现：`preventDefault()` 掐掉那条**注定落空的 mousedown**（不掐就会把刚打开的
 *     原生列表/焦点打掉），然后 `focus()` + `showPicker()` 显式唤起原生下拉。
 *     契约据此断言：放行标记置起（绝不改用户的值）、收面板、焦点在 select、
 *     **showPicker 调用恰好一次**、浮层当场不可见、pointerdown 的默认动作被拦一次。
 *  🔴 为什么不是「select 收到 mousedown」：上面实测证明这条路在 Chrome 里不存在，
 *     写那条断言等于钉一个永远绿的假判据。 */
function judgeSelectOpensInOneClick (makeGuard = createPanelGuard, overrides = {}) {
  const select = mkSelect()
  const r = runGuard(makeGuard, { underNode: select, overrides })
  if (r.passed !== true) return false          // passThrough 必须生效：绝不改用户的值
  if (r.close !== 1) return false
  if (r.focusCalls < 1) return false           // 焦点必须在 select 上（不是「点完还在原输入框」）
  if (r.pickerCalls !== 1) return false        // 必须显式唤起原生下拉 —— 否则就是「点不动 / 要点两次」
  if (r.display !== 'none') return false       // 浮层必须当场不可见（不许压着刚展开的原生列表）
  if (r.prevent !== 1) return false            // 掐掉那条注定落空的 mousedown（否则会把焦点/弹窗打掉）
  return r.peWrites.join('>') === 'none>auto'
}

/** ⑥e **行为级**：「只收面板」那一支必须把焦点收回输入框（Teleport 到 body 的浮层，
 *  按下的默认动作会把焦点交给模态根 `tabindex="-1"` —— 用户接着打字就打到空处）。
 *  收焦点还不许顺手把面板重开（那条在组件里靠 keepFocus 一次性标记，见下方文本断言）。 */
function judgeBlankKeepsFocus (makeGuard = createPanelGuard, overrides = {}) {
  // 底下没有控件（点在浮层空白 / 内边距 / 边缘），且没命中候选项
  const plain = { nodeType: 1, matches: () => false, getAttribute: () => null, closest: () => null }
  const r = runGuard(makeGuard, { underNode: plain, blank: true, overrides })
  if (r.prevent !== 1) return false   // 必须拦默认动作，否则焦点飞走
  if (r.close !== 1) return false
  return r.refocus === 1              // 必须把焦点收回本组件输入框
}

/* ============================== 判据执行 ============================== */

console.log('\n【1】组件骨架：浮层逃出裁切 + 贴输入框定位')
{
  ok(fs.existsSync(path.join(SRC, CMP_REL)), '组件文件存在：src/' + CMP_REL)
  ok(fs.existsSync(path.join(SRC, GUARD_REL)), '让路逻辑已抽成模块：src/' + GUARD_REL + '（纯 ESM，无 Vue 依赖）')
  ok(!/from\s+['"]vue['"]/.test(guardScr), 'panelGuard.mjs 不 import vue（Node 里跑契约、Vite 里跑构建，两边都能载）')
  ok(/<Teleport\s+to="body">/.test(cmpTpl), '浮层 Teleport 到 body（逃出模态滚动容器 / overflow:hidden）')
  ok(/position\s*:\s*fixed/.test(cmpCss), '浮层 position:fixed（坐标按输入框 rect 现算）')
  ok(/getBoundingClientRect\s*\(/.test(cmpScr), '定位读输入框 getBoundingClientRect()')
  ok(/--z-sug-pop/.test(cmpCss), '层级取本仓语义档 --z-sug-pop（与商品名建议浮层同档）')
  ok(/addEventListener\('scroll',\s*onWinScroll,\s*true\)/.test(cmpScr), '监听滚动用 capture（模态内滚动容器不冒泡到 window）')
}

console.log('\n【2】聚焦即全量（用户报的「只有件」的正面判据）')
{
  ok(judgeFocusShowsAll(cmpScr), '未敲键时不按输入框既有值过滤，直接返回全量候选')
  ok(judgeOpenPanelResetsTyped(), '行为级：真调 resetForOpen，`typed` 被打回 false（删掉那行即判红）')
  ok(/resetForOpen\s*\(\s*\{\s*open\s*,\s*typed\s*,\s*idx\s*\}/.test(cmpScr), '组件 openPanel 确实走 resetForOpen（模块被真接上，不是死代码）')
  ok(judgeIncludesMatch(cmpScr), '敲键后按「包含」匹配，且源码里没有 startsWith 前缀匹配')
  ok(judgeNoTemplateRefilter(cmpTpl), '模板里没有给候选项再加一层 includes 过滤（v-show / v-if）')
}

console.log('\n【3】主题：只用本仓变量，不依赖 color-scheme')
{
  ok(judgeThemeVars(cmpCss), '弹窗底 / 描边 / 文字 / 层级全部取 var(--…)，无写死颜色、无 color-scheme')
  ok(judgeZTokenDefined(CSS_VARS), '--z-sug-pop 在 variables.css 里**真有定义**（不是只被引用）')
}

console.log('\n【4】键盘与无障碍')
{
  ok(judgeAria(cmpTpl, cmpScr), 'combobox + listbox + option + aria-activedescendant + aria-expanded 齐全')
  ok(/:aria-controls="[^"]*\bopen\b[^"]*"/.test(cmpTpl), '收起时不渲染 aria-controls（避免悬空引用）')
  ok(/<ul\s+:id="listId"/.test(cmpTpl), 'listbox 容器始终渲染 ⇒ 打开状态下 id 一定存在（空态也不悬空）')
  ok(/ArrowDown/.test(cmpScr) && /ArrowUp/.test(cmpScr), '上下键移动高亮')
  ok(/k\s*===\s*'Escape'/.test(cmpScr) && /stopPropagation\s*\(/.test(cmpScr), 'Esc 只关下拉并阻断冒泡（不连带关模态）')
  ok(judgeEnterNoSubmit(cmpScr), '回车选中候选时 preventDefault（不触发表单提交）')
  ok(judgeEnterGuardCond(cmpScr), '回车判定条件同时要求「面板开着」与「有高亮项」（M5b：只要 open 就吞 → 判红）')
}

console.log('\n【5】自由输入不许被削')
{
  ok(judgeFreeInput(cmpScr), '输入原样上抛，源码里没有对输入值 trim / 改写')
  ok(/@mousedown\.prevent="pick\(v\)"/.test(cmpTpl), '候选用 mousedown.prevent（否则 click 前已 blur，点上去没反应）')
  ok(/emit\('pick', v\)/.test(cmpScr), '选中额外上报 pick 事件（宿主页可联动）')
}

console.log('\n【6】空态文案：三种「没有」必须说清，且中文无英文缩写')
{
  ok(judgeEmptyStates(cmpScr), '正在读取 / 读取失败 / 没有数据 / 没有匹配 四句互不相同且无拉丁字母缩写')
}

console.log('\n【6b】浮层不许替用户做决定（QA 2026-12-11：点中单位却改了小单位）')
{
  ok(/@pointerdown="onPanelPointerDown"/.test(cmpTpl), '模板仍在 pointerdown 上接管（这一下先问「底下是谁」）')
  ok(/if\s*\(guard\.takePass\(\)\)\s*return/.test(cmpScr), 'pick 认一次性放行标记（被判定为「点底下控件」时不写值）')
  ok(typeof isContainer === 'function' && typeof usableControl === 'function' &&
     typeof focusableOf === 'function' && typeof createPanelGuard === 'function' &&
     typeof resetForOpen === 'function', '模块导出了契约要用的五个函数（真 import，不再切源码）')
  ok(judgePassThroughBehavior(), '行为级：底下是别的可编辑控件 → 让路 + 不取候选；底是容器/只读 → 候选照常选中')
  ok(judgeContainerNotStolen(), '行为级：容器型（tabindex="-1"）不算控件；输入框 / 下拉算控件；只读不算')
}

console.log('\n【6c】浮层底下的「焦点兜底容器」不算控件（QA 2026-12-11 二报：9/10 候选点不中）')
{
  ok(judgeFocusSel(FOCUSABLE_SEL), 'FOCUSABLE_SEL 带 :not([tabindex="-1"])，不裸匹配 [tabindex]')
  ok(/input\s*:\s*not\(\[type=checkbox\]\)/.test(TEXTUAL_SEL) && /textarea/.test(TEXTUAL_SEL), 'TEXTUAL_SEL 收窄到「真文本输入」+ textarea（按钮类不该被拦）')
  ok(judgeBlankKeepsFocus(), '行为级：点浮层空白/内边距只收面板，且把焦点收回原输入框（不重开面板）')
  // ⚠️ 这一条**只能留在文本级**：`keepFocus` 是组件内的闭包变量（focus() 同步派发，
  //    一次性标记只在 refocusInput 里亮灭），模块侧看不到它；而「不重开面板」的后果
  //    需要真 Vue 实例（focus 事件）才观察得到，Node 契约里造不出来。
  ok(/if\s*\(keepFocus\)\s*return/.test(cmpScr), '文本级（注明原因）：onFocus 里有 `if (keepFocus) return` —— 收回焦点不顺手重开面板')
}

console.log('\n【6d】候选压在「下拉框」上：一次点击就让路给原生下拉（2026-12-12）')
{
  ok(judgeSelectOpensInOneClick(), '行为级：select 让路 → 焦点落到 select + showPicker 唤起原生下拉 + 浮层当场不可见（点一次就展开，值不变）')
  ok(/SELECT_SEL/.test(guardScr) && /hidePanelNow/.test(guardScr), 'select 分支走「真让路」实现（不是只 close 了事）')
  ok(judgeSelectOpensInOneClick() && judgePassThroughBehavior(), '同一守卫里，文本框 / 容器 / 只读 / 下拉 四条分支互不串味')
}

console.log('\n【7】接入点：只动这一页的三档单位名')
{
  const modalTpl = stripHtmlComments(part(modalRaw, 'template'))
  // 🔴 只数**三档单位**这三个绑定：本组件是通用件，同批还有别的字段（品牌等）在接入，
  //    数「全弹窗有几个 <SuggestInput>」会把别人的改动算成本契约的回归（假红）。
  const n = (modalTpl.match(/<SuggestInput\s+v-model="editForm\.(?:unit|medium_unit|large_unit)"/g) || []).length
  ok(n === 3, 'ProductEditModal 里三档单位各一个 SuggestInput（小 / 中 / 大单位）', '实际 ' + n)
  ok(/v-model="editForm\.unit"/.test(modalTpl) &&
     /v-model="editForm\.medium_unit"/.test(modalTpl) &&
     /v-model="editForm\.large_unit"/.test(modalTpl), '三个绑定字段与改造前逐字一致')
  ok(!/<datalist\b/.test(modalTpl), '模板里已无 <datalist>（注释里提到不算，已剥）')
  ok(!/list="pa-unit-suggest"/.test(modalTpl), '无残留的 list="pa-unit-suggest" 引用')
  ok(/const unitSuggestError = ref\(false\)/.test(modalRaw), '读取失败状态单独立了一个 ref（不再静默清空）')
  ok(/:load-error="unitSuggestError"/.test(modalTpl), '失败状态已接到组件上（否则面板会把"没读到"说成"没有单位"）')
  ok(/f\.unit = '件'/.test(modalRaw), '小单位默认值「件」保留（经销商习惯，靠"聚焦即全量"化解过滤问题）')
}

console.log('\n【8】范围：原生候选清单只剩预报网格一处（另 7 处已迁到自绘组件）')
{
  /* 🔴 2026-12-12 口径变更（用户拍板「剩余 8 处全部接过去」）：
     本节原来锁的是「全站必须仍是 8 处，不许顺手动」—— 那是上一轮「只改包装单位」时的
     范围守卫。本轮把供应商类别 / 结算方式 / 客户业态·片区·业务员·线路 / 商品品牌（表格
     行内 + 编辑弹窗）共 7 处迁到 SuggestInput，只剩预报网格那一处**故意不动**（它不是顺手
     能改的：宿主是几百行 × 每行一个输入框的高频网格，而且 `tests/perf/forecast-style-
     snapshot.mjs` 会逐节点比对该网格的渲染指纹，多包一层 wrapper 必然打破基线 ——
     改基线让它变绿正是「改护栏迁就代码」，不做）。
     ⇒ 守卫改成两个方向同时卡死：
        正向：全站只许剩 1 处，且必须有且仅有预报网格那一处（防「又有人新加第 9 处」）；
        反向：已迁走的 4 个文件不许回退（回退 = 两个原始问题一起复发）。 */
  const all = []
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.vue')) all.push(p)
    }
  }
  walk(SRC)
  const perFile = []
  for (const f of all) {
    const t = stripHtmlComments(fs.readFileSync(f, 'utf8'))
    const n = (t.match(/<datalist\b/g) || []).length
    if (n) perFile.push({ rel: path.relative(SRC, f).split(path.sep).join('/'), n })
  }
  const cnt = perFile.reduce((a, b) => a + b.n, 0)
  ok(cnt === 1, '全站只剩 1 处原生候选清单节点（预报网格整列共享那一处）', '实际 ' + cnt)
  ok(perFile.length === 1 && perFile[0].rel === 'components/forecast/ForecastRow.vue',
    '仅存的那一处就是预报网格 ForecastRow.vue（既证明另 7 处已迁走，也证明没人新加第 9 处）',
    '实际 ' + JSON.stringify(perFile))

  /* 反向守卫：已迁移的 4 个文件不许回退 —— 不许再出现原生候选清单节点，也不许用 `list="…"`
     （原生属性）或 `:list="…"`（动态绑定）把候选塞回 input。回退就是两个原始问题一起复发
     （聚焦后只剩框里那条 + 浅色主题下按系统深色渲染成黑底）。
     ⚠️ 注释已在上面剥掉，所以这里命中的只有真代码（本仓注释里写满了被禁写法本身）。 */
  const MIGRATED = [
    'pages/SupplierArchive.vue',
    'pages/CustomerArchive.vue',
    'pages/ProductArchive.vue',
    'components/product/ProductEditModal.vue',
  ]
  const back = []
  for (const rel of MIGRATED) {
    const t = stripHtmlComments(read(rel))
    if (/<datalist\b/.test(t)) back.push(rel + ' 仍有原生候选清单节点')
    if (/<input[^>]*\s(?::list|list)\s*=/.test(t)) back.push(rel + ' 仍有 input 挂 list 属性')
  }
  ok(back.length === 0, '已迁移的 4 个文件没有回退（无原生候选节点、无 input 挂 list）', '实际 ' + back.join('；'))
}

console.log('\n【9】坏样本自证（判据有牙）')
{
  /* 说明：以下变异分两类 ——
     ① 文本级判据（模板结构 / CSS 令牌 / 文案 / 变量定义）：改字符串足够，且它们本来就是
        「写法唯一入口」式的判据；
     ② 行为级判据：**不再改源码字符串**，而是把退化实现 / 退化桩喂进去，看判据是否判红。
        这才是「有牙」的正确证明 —— 判据若只认字符串，重构就会误红或漏红。 */

  // A：把「未敲键返回全量」的闸门去掉 ⇒ 退回原生 datalist 的按值过滤
  const badA = cmpScr.replace(/if\s*\(!\s*typed\.value\s*\|\|\s*!query\.value\)\s*return\s+opts\.value/, '')
  ok(badA !== cmpScr, '坏样本 A 确实被改动（mutator 打空即视为失败）')
  ok(judgeFocusShowsAll(badA) === false, '坏样本 A：去掉 typed 闸门 → 判据 ② 判红')

  // B：把「包含」改成「前缀」
  const badB = cmpScr.replace('v.toLowerCase().includes(query.value)', 'v.toLowerCase().startsWith(query.value)')
  ok(badB !== cmpScr, '坏样本 B 确实被改动')
  ok(judgeIncludesMatch(badB) === false, '坏样本 B：改回前缀匹配 → 判据 ② 判红')

  // C：把弹窗底色写死（浅色下就会跟着系统深色变成黑底那类问题的镜像）
  const badC = cmpCss.replace(/background:\s*var\(--bg\)/, 'background:#000')
  ok(badC !== cmpCss, '坏样本 C 确实被改动', 'mutator 与源码写法脱节（令牌写法变了就同步改这里）')
  ok(judgeThemeVars(badC) === false, '坏样本 C：底色写死 #000 → 判据 ③ 判红')

  // D：回车不拦默认行为
  const badD = cmpScr.replace(/e\.preventDefault\(\)\n(\s*)e\.stopPropagation\(\)\n(\s*)pick/, 'pick')
  ok(badD !== cmpScr, '坏样本 D 确实被改动')
  ok(judgeEnterNoSubmit(badD) === false, '坏样本 D：回车不 preventDefault → 判据 ⑤ 判红')

  // E：静默 trim 用户输入
  const badE = cmpScr.replace("emit('update:modelValue', e.target.value)", "emit('update:modelValue', e.target.value.trim())")
  ok(badE !== cmpScr, '坏样本 E 确实被改动')
  ok(judgeFreeInput(badE) === false, '坏样本 E：静默 trim → 判据 ⑥ 判红')

  // F：空态文案塞英文缩写
  const badF = cmpScr.replace("default: '暂无可选项，可直接输入'", "default: '暂无可选项 Empty'")
  ok(badF !== cmpScr, '坏样本 F 确实被改动')
  ok(judgeEmptyStates(badF) === false, '坏样本 F：空态文案带 Empty → 判据 ⑦ 判红')

  // G（QA M1）：resetForOpen 只开面板、不复位 typed ⇒ 聚焦又只剩 1 条
  //   —— 行为级：喂一个「只置 open」的退化实现
  const badG = (state, place) => { state.open.value = true; place() }
  ok(judgeOpenPanelResetsTyped(badG) === false, '坏样本 G（M1）：复位实现漏掉 typed → ①b 行为级判红')

  // H（QA M3）：模板给候选项再加一层 includes 过滤 ⇒ 问题 1 换个姿势复发
  const badH = cmpTpl.replace('<li\n            v-for="(v, i) in filtered"', '<li v-show="v.includes(\'\')"\n            v-for="(v, i) in filtered"')
  ok(badH !== cmpTpl, '坏样本 H（M3）确实被改动', 'mutator 与模板写法脱节（换行/缩进变了就同步改这里）')
  ok(judgeNoTemplateRefilter(badH) === false, '坏样本 H（M3）：模板二次过滤 → 判据 ⑩ 判红')

  // I（QA M4）：variables.css 里删掉 --z-sug-pop 定义 ⇒ 层级静默失效
  const badI = CSS_VARS.replace(/--z-sug-pop\s*:\s*\d+;/, '')
  ok(badI !== CSS_VARS, '坏样本 I（M4）确实被改动')
  ok(judgeZTokenDefined(badI) === false, '坏样本 I（M4）：删掉层级令牌定义 → 判据 ⑨ 判红')

  // J（QA M5b）：回车条件改成「只要 open 就吞」⇒ 整页按回车都存不了盘
  const badJ = cmpScr.replace('if (open.value && idx.value >= 0 && filtered.value[idx.value] != null) {', 'if (open.value) {')
  ok(badJ !== cmpScr, '坏样本 J（M5b）确实被改动')
  ok(judgeEnterGuardCond(badJ) === false, '坏样本 J（M5b）：回车条件只剩 open → 判据 ⑤b 判红')

  // K：模板去掉 pointerdown 探查 ⇒「点中单位却改了小单位」复发（模板级）
  const badK = cmpTpl.replace('        @pointerdown="onPanelPointerDown"\n', '')
  ok(badK !== cmpTpl, '坏样本 K 确实被改动')
  ok(/@pointerdown="onPanelPointerDown"/.test(badK) === false, '坏样本 K：去掉 pointerdown 探查 → ⑥b 模板断言判红')

  // L：markPass 退化成空操作 ⇒ 守卫「让路」了但 pick 不认，候选仍会写进值里
  //   —— 行为级：注入一个不置标记的桩
  const badL = judgePassThroughBehavior(createPanelGuard, { markPass: () => {} })
  ok(badL === false, '坏样本 L：注入「不置放行标记」的桩 → ⑥b 行为级判红')

  // M：文本框类不拦按下的默认动作 ⇒ 焦点被默认动作抢回原控件（真机实测过的那个半成品）
  //   —— 行为级：把「底下那个控件」换成按钮型桩（它能聚焦、但本来就不该被拦默认动作），
  //      判据要求文本框路径 preventDefault 恰好 1 次，这里会是 0 次 ⇒ 必须判红
  const badM = judgePassThroughBehavior(createPanelGuard, { mkTextual: mkButton })
  ok(badM === false, '坏样本 M：底下控件不再走文本框分支（preventDefault 次数为 0）→ ⑥b 判红')

  // N：让路后不刷样式 ⇒ 探针仍命中浮层自己，判定永远走不到「底下是控件」
  //   —— 行为级：面板桩的 offsetHeight 是普通字段（读它刷不动样式），探针一直返回浮层
  const badN = judgePassThroughBehavior(createPanelGuard, { noLayoutProbe: true })
  ok(badN === false, '坏样本 N：不强制样式刷新（探针仍命中浮层）→ ⑥b 判红')

  // P（QA 二报的那个字符）：FOCUSABLE_SEL 退化回裸 [tabindex] ⇒ 模态根被当成控件、候选全让路
  //   —— 两半：① 选择器常数本身退化 → 判据 ⑥c 判红；② 即便选择器退化，容器型桩仍被
  //      isContainer 兜住（行为级，证明「第二道保险」真的在） */
  const badP = '[tabindex]'
  ok(badP !== FOCUSABLE_SEL, '坏样本 P：裸 [tabindex] 的选择器确实退化')
  ok(judgeFocusSel(badP) === false, '坏样本 P：焦点选择器裸匹配 [tabindex] → ⑥c 判红')
  ok(judgeContainerNotStolen() === true, '坏样本 P（对照）：选择器再怎么退化，容器型桩仍被容器保险兜住（⑥c 行为级）')

  // Q：把 focusableOf 里那道「容器型」保险去掉 ⇒ 选择器再退化时无人兜底
  //   —— 行为级：喂一个「只会 closest、不认容器」的退化实现
  const badQ = (node, x, y) => {
    if (!node || node.nodeType !== 1) return null
    return node.closest ? node.closest(FOCUSABLE_SEL) : null
  }
  ok(judgeContainerNotStolen(badQ) === false, '坏样本 Q：去掉容器保险（容器桩被当成控件）→ ⑥c 行为级判红')

  // R：「只收面板」后不还焦点 ⇒ 焦点停在模态根，用户接着打字打到空处
  //   —— 行为级：注入一个不调 refocusInput 的守卫
  const badR = judgeBlankKeepsFocus(createPanelGuard, { refocusInput: () => {} })
  ok(badR === false, '坏样本 R：只收面板不还焦点 → ⑥c 行为级判红')
}

console.log('\n【10】收尾：源码未被本测试污染')
{
  ok(md5(read(CMP_REL)) === md5Cmp0, 'SuggestInput.vue 未被改动')
  ok(md5(read(GUARD_REL)) === md5Guard0, 'panelGuard.mjs 未被改动')
  ok(md5(read(MODAL_REL)) === md5Modal0, 'ProductEditModal.vue 未被改动')
}

console.log('\n' + '-'.repeat(66))
console.log(`  通过 ${pass} 条，失败 ${fail} 条`)
if (fail) console.log('  失败项：\n   - ' + fails.join('\n   - '))
console.log('-'.repeat(66))
process.exit(fail === 0 ? 0 : 1)
