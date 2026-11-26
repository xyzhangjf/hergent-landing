/**
 * 列设置「勾选草稿」唯一实现（v881，对标舟谱列设置弹窗的保存 / 可放弃交互）。
 *
 * ## 为什么抽成 composable
 * 全站列设置有 3 套实现：共享组件 ColMenuPanel（20 个页面）、Forecast 两态、
 * InvPurchaseList。此前勾选是 **即时生效**：`toggleCol` 一调用就写 colVis + 本地 / 云端持久化，
 * 用户勾错了只能一根根勾回去，也没有「放弃本次修改」的出口。
 * 现在统一成「打开时拍快照 → 只改草稿 → 保存时按 diff 提交 → 关闭即放弃」。
 * 🔴 这条规则若在三处各抄一遍，必然漂（本仓已多次踩「同一规则抄多份」的坑），
 *    故草稿状态机只有这一份，三处都 import 它。
 *
 * ## 契约（宿主只需提供三个函数）
 *   open(keys, current, defaults)
 *     keys     —— 参与勾选的**可选**列 key 数组（固定列 / 无权列不要放进来）
 *     current  —— (key) => boolean，当前真实显隐
 *     defaults —— (key) => boolean，该列的默认显隐（供「恢复默认勾选」）
 *   changedKeys() —— 与打开时快照不同的 key；宿主逐个调用自己的 toggleCol(key) 即可，
 *                    因为 toggleCol 语义就是「翻转」，翻转一次正好等于草稿值。
 *   accept()  —— 提交后把基线推进到当前草稿（面板不关时可以继续改）。
 *   discard() —— 放弃，回到打开时快照。
 *
 * ⚠️ 本 composable **只管勾选显隐**。拖拽顺序 / 冻结列 / 列方案 / 自定义字段增删
 *    属于结构性设置，仍按各页原有方式即时生效，不进草稿（否则「关闭」要不要撤销
 *    服务端字段都成了歧义）。面板里用一条说明写明这个分工。
 */
import { ref, computed } from 'vue'

export function useColDraft () {
  const draft = ref({})          // { [key]: boolean } 当前草稿，只含可选列
  let keys = []                  // 可选列 key 顺序（全选 / diff 都按它）
  let baseline = {}              // 打开面板时的真实显隐快照
  let defaultMap = {}            // 每列的默认显隐

  function open (list, current, defaults) {
    keys = Array.isArray(list) ? list.slice() : []
    const d = {}, b = {}, def = {}
    for (const k of keys) {
      const v = !!current(k)
      d[k] = v
      b[k] = v
      def[k] = !!defaults(k)
    }
    draft.value = d
    baseline = b
    defaultMap = def
  }

  function isOn (k) { return draft.value[k] === true }
  function setOn (k, v) {
    if (!(k in draft.value)) return        // 固定列 / 未登记列不参与草稿
    draft.value = { ...draft.value, [k]: !!v }
  }
  function toggle (k) { setOn(k, !isOn(k)) }

  const allOn = computed(() => keys.length > 0 && keys.every(k => isOn(k)))
  const someOn = computed(() => keys.some(k => isOn(k)))
  const dirty = computed(() => keys.some(k => draft.value[k] !== baseline[k]))

  /** 表头全选框：传 boolean 时按该值全设；不传时按「当前是否全选」取反。 */
  function toggleAll (v) {
    const on = typeof v === 'boolean' ? v : !allOn.value
    const d = {}
    keys.forEach(k => { d[k] = on })
    draft.value = d
  }
  function resetToDefault () {
    const d = {}
    keys.forEach(k => { d[k] = defaultMap[k] })
    draft.value = d
  }
  function changedKeys () {
    return keys.filter(k => draft.value[k] !== baseline[k])
  }
  function accept () { baseline = { ...draft.value } }
  function discard () { draft.value = { ...baseline } }

  return {
    draft, isOn, setOn, toggle, allOn, someOn, dirty,
    toggleAll, resetToDefault, changedKeys, accept, discard, open,
  }
}
