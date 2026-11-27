<script setup>
/* ── v918：整期「取整方式」= **下拉触发器**（`取整 向下 ▾`）────────────────────
   v895 原本是两颗并排的 `.btn-sm`（`取整` + `向下` + `向上`）放在 `.grid-ctl-row` 里。
   用户 2026-11-15 反馈「这套按钮不好看」，拍板改下拉。线上像素实测了它为什么难看：
     · 132px = `取整`(12px，24) + **2px** + `向下`(52) + **2px** + `向上`(52)
       —— 标签与按钮、按钮与按钮的间距**完全相同**，于是读成一个词「取整向下」＋「向上」；
     · 两颗按钮内距 12px，同行其它按钮全是 10px ⇒ 同一行里唯一"胖一点"的两个，却不成组；
     · 选中态 `浅灰底 + 青绿描边` 与「今日下单」开启态**完全同形**：一个开关、一个二选一，长得一样。
   根因不是配色 —— 这是**一个设置**，却被做成了**两个平级动作按钮**，还跟真动作排在同一形制。
   改成下拉后约 100px，且与同行「到货周期 ▾ / 复制报单 ▾」同形制 ⇒ 一眼是"设置 + 它的当前值"。

   🔴 组件**只管触发器**，弹层由页面（`Forecast.vue`）渲染**唯一一份**，两态共用。
      为什么不自己带弹层：
       ① 弹层外壳 `.tb-pop-panel`、遮罩 `.pop-overlay`、定位 `positionTbPop()` 全在页面的
          **scoped** 样式与脚本里；子组件渲染出的节点拿不到页面的 scoped 规则 ⇒ 自带弹层就得
          照抄一份外壳 = 两个真相，改一处另一处不跟（本项目反复栽在这上面）。
       ② 弹层必须 `Teleport to="body"` 才能压住副驾抽屉与全屏层，而「同时只开一个」的互斥
          （`_closePopPanes`）本来就集中在页面。
   ⇒ 组件 emit `toggle(触发按钮元素)`，父级管开关 + 定位；`open` 只用于给按钮挂 on 态。
   ⚠️ 不做 `v-model`：父级的 setRoundDir 还要落 localStorage + 重算 grand + 提示，
      收成一个事件让父级全权处理，避免"组件里改了一半、父级不知道"。

   ── v950（2026-11-17 用户拍板）：查看态**只展示、不可点** ────────────────────
   用户原话：「把『取整向下/向上』做成在编辑态才能点击，非编辑态是灰色的，只展示」。
   理由（与 v210/v589/v947 那条判据同源）：这是个**会改全站数字**的整期开关 ——
   点一下所有行的「最终下单 / 加减单」当场重算。查看态的人（文员、经理）看到的是**当期已定的
   下单口径**，他若随手一切，屏幕上每个数字都变了却不是他改的、也没落库，等于给他看了一份
   「不存在的数据」。既有注释（Forecast.vue 两态各放一个）当时的顾虑是"切完要立刻看到效果"，
   那只在改单态成立；查看态根本没有可验证的"改后效果"，它只需要**如实显示当前用哪一档**。

   `disabled` 的视觉判据（不是简单 opacity:.45 压暗 —— 那样文字糊、还留着按钮框）：
     · **去掉触发器箭头** —— 有箭头就是在说"能展开"，这是最容易骗人的一个符号；
     · 去掉描边与悬停底色，`cursor:default` —— 读成一个「设置名 + 当前值」的标签，
       与同行真按钮（品牌 / 今日下单 / 复制报单）区分开；
     · 文字转灰（`--t3`），但**不降透明度** —— 数值本身有信息量（主管要按它核对最终下单），
       压到看不清就白展示了；
     · `title` 换成「…要改请在改单时切换」，把"为什么点不动"当场讲清（不留悬案）。 */
import { ref, computed } from 'vue'
import Icon from '../Icon.vue'

const props = defineProps({
  dir: { type: String, default: 'down' },
  open: { type: Boolean, default: false },
  /* v950：查看态传 true ⇒ 纯展示。组件**自己也要挡住 emit**（不是只靠父级），
     否则父级的 toggleRoundPop 一旦被别处调用就绕过了这条判据。 */
  disabled: { type: Boolean, default: false }
})
const emit = defineEmits(['toggle'])

const btn = ref(null)
const label = computed(() => (props.dir === 'up' ? '向上' : '向下'))
/* 悬停文案：先说"当前是什么"，再说"点开能干什么"。旧版两颗按钮的 title 讲的是
   「点这颗会变成什么」—— 现在只有一个触发器，语义自然收成"当前状态 + 可切换"。
   v950：查看态追加"要改请在改单时切换"，让灰掉的控件自带解释。 */
const tip = computed(() => {
  const base = props.dir === 'up'
    ? '取整方式：向上 —— 不足一箱也按一箱订（多订），加减单是正数'
    : '取整方式：向下 —— 不足一箱的零头不订（少订），加减单是负数'
  return props.disabled ? base + '。查看时不能改，要切换请点「改单」' : base + '。点开可切换'
})
function onTap() {
  if (props.disabled) return
  /* 🔴 必须 `btn.value`：在 `<script setup>` 里 `btn` 是 ref 本身，**只有模板里才会自动解包**。
     原实现在模板里写 `@click="emit('toggle', btn)"` 拿到的是 DOM 元素；收成函数后若照抄 `btn`
     ⇒ 父级 `positionTbPop()` 拿到的是 ref 对象，`t.getBoundingClientRect is not a function`
     抛异常、面板定位失效（v950 探针实测到 2 条 pageerror）。 */
  emit('toggle', btn.value)
}
</script>

<template>
  <button ref="btn" type="button" class="btn btn-sm btn-ghost rd-trigger"
          :class="{ on: open && !disabled, 'is-off': disabled }"
          :aria-haspopup="disabled ? 'false' : 'true'"
          :aria-expanded="disabled ? undefined : (open ? 'true' : 'false')"
          :aria-disabled="disabled ? 'true' : undefined"
          :title="tip"
          @click="onTap">
    <span class="rd-lb">取整</span><span class="rd-val">{{ label }}</span>
    <!-- v950：灰色展示态**不画箭头** —— 箭头是"可展开"的承诺，灰着还留着是自相矛盾 -->
    <Icon v-if="!disabled" name="chevron-down"/>
  </button>
</template>

<style scoped>
/* 标签弱、当前值强 —— 在一个按钮里做出「设置名 + 设定值」的层次，这正是下拉相对
   两颗平级按钮的核心差别（旧版把二者拆成三个同权重元素，谁也不从属于谁）。
   🔴 on 态**只染当前值、不染标签**：两个都染成主色时层次当场消失，读起来又变成
      两个并列的词（首版实测）。按钮"开着"由描边+底色表达，颜色留给值。 */
.rd-trigger{white-space:nowrap}
.rd-lb{font-size:var(--fs-sm);color:var(--t3);margin-right:var(--sp-h6)}
.rd-val{color:var(--t1)}
.rd-trigger.on .rd-val{color:var(--p-ink)}

/* ── v950：查看态 = 纯展示标签 ────────────────────────────────────────────────
   判据见文件头：去框、去悬停、去箭头、灰字、`cursor:default`，但**不降透明度**。
   🔴 为什么不用现成的 `.btn:disabled{opacity:.45}`：那一套是"暂时点不了，等下还能点"，
      画面语言是半透明压在原按钮上；这里是"本来就不该点"⇒ 必须换形态（框和箭头一起拿掉），
      否则用户看到的是"一个坏掉的按钮"，会去反复点、然后以为页面卡了。
   `padding` 与 `.btn` 保持一致，切换两态时这一格的占位宽度变化只来自箭头本身。 */
.rd-trigger.is-off{
  cursor:default;
  color:var(--t3);              /* 按钮自身也转灰：将来若挂图标/其它子节点，一并继承 */
  background:transparent;
  border-color:transparent;
  box-shadow:none;
}
.rd-trigger.is-off .rd-lb,
.rd-trigger.is-off .rd-val{color:var(--t3)}
/* 🔴 灰态必须**收紧内部间距**：`取整`(12px 弱) 与 `向下`(13px 强) 原来靠「一个盒子把它们
   包在一起」成组，盒子拿掉后内部间距恰好等于本行控件间距（6px）⇒ 又退化成 v918 用户原话里
   「读成一个词『取整向下』＋『向下』」那种断裂感。
   ⚠️ 实测踩的坑：光改 `margin-right` 不管用 —— `.btn` 自己带 `display:inline-flex; gap:6px`，
   两个 span 之间还有 6px flex gap，4px margin 叠上去实测 **10px**。必须 `gap:0` 一起压掉，
   组内才是 4px。组外 = 按钮内距 10px + 行 gap 6px = 16px ⇒ 4:1，一眼是一个短语。 */
.rd-trigger.is-off{gap:0}
.rd-trigger.is-off .rd-lb{margin-right:var(--sp-1);font-weight:400}
/* 层次也不能再靠颜色（灰态两级同为 --t3，而 --t2/--t3 在本项目是**同一个色值**，
   换过去等于没换）⇒ 由**字号 + 字重**承担：标签 12px/400、值 13px/500。
   ⚠️ 必须显式写 400 —— `.btn` 把 font-weight 定在 500，不写就会和值一样重，两个字等权。 */
/* 灰态下不许有任何悬停反馈（父级 .btn-ghost:hover 会给底色，这里显式压掉） */
.rd-trigger.is-off:hover{background:transparent;border-color:transparent}
</style>
