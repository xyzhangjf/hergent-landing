import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import { pinia, setTheme } from './store'
import { bootstrapTenantContext } from './api/client'
import { initDensity } from './composables/useDensity'
import './styles/variables.css'
import './styles/col-menu.css'   // 列设置齿轮 + 面板 + 列宽拖动手柄（全站表格页复用，v432 / v444）
import './styles/psi-list.css'   // 进销存列表页统一规范：.psi-tbl 固定布局 / .psi-frz-N 冻结列 / .psi-quick 快捷档（三页共用，v496）
import './styles/chart.css'      // 图表外壳 / 图例 / 三态 / tooltip / 排行条（全站图表复用，v491）
import './styles/forecast-modal.css' // 弹窗壳层共享类：.imp-modal / .imp-hd / .imp-x / .imp-body / .imp-tip / .del-actions / .warn-text（v560：forecast 懒加载子组件共用，必须在入口 chunk）
import './styles/select-all.css'     // v671：全站统一的「全选」三态复选框 .sa-cb（配合 components/SelectAllCheckbox.vue）
import './styles/app-layers.css'     // v673：副驾抽屉打开（body.copilot-on）时，页面级非模态浮层让位（含 Teleport 到 body 的弹层）

// 恢复主题
setTheme(localStorage.getItem('hergent_theme') === 'dark' ? 'dark' : 'light')

// 启动时清理可能失效的租户 cookie（老会话/演示残留会让所有业务接口 403）
// 🔴 必须先于 initDensity：密度读的是**租户级**偏好，若带着残留 cookie 先发出去，
//    会读到上一个租户的配置（cookie 残留正是这条清理要对付的毛病）。
bootstrapTenantContext()

// 恢复表格密度（v417k）：本地先即时生效，联网后再用云端对齐（失败不影响本机）
initDensity()

const app = createApp(App)

// 全局错误兜底：捕获组件生命周期/渲染之外的未处理异常，避免静默崩溃（P0 评审清单）。
app.config.errorHandler = (err, instance, info) => {
  console.error('[global error]', err, info)
}

/* v589：全局 `v-focus` 指令 —— 元素挂载即聚焦；数字类输入框**同时全选内容**。
   🔴 为什么必须补：模板里 `v-focus` 已用了 10 处（`Forecast.vue` 只读列表双击进编辑、
      `InvPurchaseNew` / `PurchaseOrderForm` / `ProductCombo` 的建单单元格），但**全仓从未注册过这个指令**
      ⇒ Vue 只 warn 一句 `Failed to resolve directive: focus` 然后**全程静默无效**。
      症状（v589 真机实测）：双击数量格变成输入框后，光标停在**末尾**、内容是追加
      （原 10，键入 7 ⇒ 107），用户以为"填错了数"，也说不出哪里不对。
      这正是「以前改过、后来又被回退」的那类静默丢失：指令没了不报错、构建照样过。
   🔴 只对数字框全选：备注/商品关键字这类文本框要的是"接着打字"，全选会把已有内容一次覆盖掉。
      判据取 inputmode 或 type=number 或 .cell-qty/.cell-num（与表格数字格同源）。
   ⚠️ `<select>` 没有 select() ⇒ 只聚焦；focus 不会展开下拉，安全。 */
app.directive('focus', {
  mounted (el, binding) {
    if (!el || !el.focus) return
    try { el.focus({ preventScroll: true }) } catch (e) { try { el.focus() } catch (e2) { /* 忽略 */ } }
    if (binding.value === false || !el.select || el.tagName !== 'INPUT') return
    const t = String(el.getAttribute('type') || 'text').toLowerCase()
    const mode = String(el.getAttribute('inputmode') || '').toLowerCase()
    const numeric = t === 'number' || mode === 'numeric' || mode === 'decimal'
      || el.classList.contains('cell-qty') || el.classList.contains('cell-num')
    if (!numeric) return
    const pick = () => { try { el.select() } catch (e) { /* 某些输入类型会抛 InvalidStateError */ } }
    pick()
    /* 🔴 必须在**本轮事件默认行为之后**再选一次（v589 实测）：
       「双击数量格进编辑」时，这个 input 是 `dblclick` 处理器里渲染出来的，浏览器双击的默认动作
       （选中光标处的词）发生在我们 select() **之后** ⇒ 刚做好的全选被折叠成"光标停在末尾"，
       于是键入 7 变成 107。放到下一轮事件循环补一次即可盖住它。
       ⚠️ 加 isConnected + activeElement 双重判断：元素已被 v-if 撤掉、或用户已把焦点挪走时不许再抢。 */
    setTimeout(() => {
      if (el.isConnected && document.activeElement === el) pick()
    }, 0)
  }
})

/* ── v948（用户 2026-11-16「全站扫描，把同类的地方一并修复」）───────────────
   **表格数字格：聚焦即全选**（全局收口，一处生效，新增页面自动继承）。

   🔴 这是同一个病根的**第三次**冒头，前两次分别打在两个角落：
      · v210 预报网格：点格子即全选（不然「点一下就能直接打字整体替换」做不到）；
      · v589 `v-focus` 指令：双击数量格变输入框后，光标停在末尾、内容是追加
        —— 真机实测「原 10，键入 7 ⇒ 107」，用户以为填错了数；
      · v947 报单格：空值格聚焦时被显示层塞了个 "0"，敲 6 ⇒ "60"。
     三次的共性都是「**用户想看自己敲的字，屏幕上却是系统算出来的字/位置**」。
     前两次都是逐点打补丁（一处加 onFocusCell、一处加指令），于是没打的那 30 个
     表格格子（盘点实盘数、渠道价、进销存单据明细、返利档位、资金对账…）一直留着同一个坑：
     点数字**左边**再敲键 ⇒ 6 变成 60/612，报单/库存/金额直接错，而且**界面看起来完全正常**。

   ⇒ 判据与 v589 指令**同一套**（不许出现两套标准）：
      type=number / inputmode=numeric|decimal ⇒ 数字框 ⇒ 聚焦全选。
   ⚠️ 只认 `td` 内的输入框：弹窗表单的单个字段、页面顶部的搜索框要的是"接着打字"，
      全选会把已有内容一次覆盖掉（v589 同样的取舍）。
   ⚠️ 排除 `.cross-tbl`（预报网格）：它有 v210 自己的两态逻辑 —— 导航态单击全选、
      **输入态（双击 / F2）必须放行光标**，好让用户只改其中一位。全局规则盖上去会把这条打破。
   ⚠️ **必须补一次 `setTimeout(0)`**（v948 真机实测推翻了我最初的判断）：
      合成本地实测 —— 点击一个已是 "12" 的数字格，focus 监听确实跑了、`select()` 也调了，
      但松手时浏览器**又把光标放回点击位置**（读到 `selectionStart=2, selectionEnd=2`）。
      原因是鼠标 mousedown 的默认动作（"把光标放到点击处"）发生在我们 `select()` **之后**；
      这与 v589 注释里"双击默认动作把全选折叠成光标停在末尾"是同一个坑。
      下一轮事件循环再选一次即可盖住它；同时用 `el.value === v0` 兜一层 —— 万一用户
      在这 0ms 里已经敲进了字，就不许再全选（否则下一键会把刚敲的字整格替换掉）。
   ⚠️ 别改成"所有 td 内的 input 都全选"：批次号 / 备注 / 商品名这类格要能改中间一个字。 */
document.addEventListener('focusin', (e) => {
  const el = e.target
  if (!el || el.tagName !== 'INPUT' || typeof el.select !== 'function') return
  const t = String(el.getAttribute('type') || 'text').toLowerCase()
  const mode = String(el.getAttribute('inputmode') || '').toLowerCase()
  const numeric = t === 'number' || mode === 'numeric' || mode === 'decimal'
  if (!numeric) return
  if (!el.closest('td')) return
  if (el.closest('.cross-tbl')) return
  const pick = () => { try { el.select() } catch (err) { /* number 类输入在部分浏览器会抛 InvalidStateError，忽略即可 */ } }
  pick()
  const v0 = el.value
  setTimeout(() => {
    if (el.isConnected && document.activeElement === el && el.value === v0) pick()
  }, 0)
}, true)

/* v788：前端构建号改为**由 vite.config.js 在构建时注入**，此处只读、不再手改。
   用途不变 —— 部署后「页面没变化」时一眼分清是「代码没生效」还是「浏览器还在跑老包」：
   长期开着的标签页不会重新拉 index.html，看的永远是旧 chunk（v590 就这样被误判成"没修好"）。
   显示在「预报订单管理 → 修改日志」面板标题旁；控制台可查 `window.__HG_BUILD_FULL__`，
   或 `document.documentElement.dataset.build`，格式 `vNNN@提交短哈希@构建时间`，
   能直接定位线上这份包对应哪次提交（阶段 0「线上跑什么可回答」的硬缺口之一）。
   🔴 不要再在这里手写版本号：v591～v787 那行漏改 31 版，已在阶段 0 核实中确认为真实事故。 */
window.__HG_BUILD__ = __HG_BUILD_VERSION__
window.__HG_BUILD_FULL__ = __HG_BUILD_FULL__
if (typeof document !== 'undefined') document.documentElement.setAttribute('data-build', window.__HG_BUILD_FULL__)
console.info('[HG] 前端构建', window.__HG_BUILD_FULL__)

app.use(pinia).use(router).mount('#app')
