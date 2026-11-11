import { ref, onMounted, onUnmounted } from 'vue'
import { pickAssets, isStale } from './updateAssets'

/* v306c（2026-09-28）：部署自检 —— 「我在服务器上已经修好了」不等于「你浏览器里跑的是修好的那版」。
 *
 * 🔴 病根（生产实证）：hergent.cn 是 SPA（单页应用），页面一旦打开，JS 就留在内存里跑。
 *    我在服务器上重新部署后，老板那个 15:20 打开、一直没刷新的标签页**仍然跑旧代码** ——
 *    表现就是「你说修好了，我点了还是失败」（下载记录里那条「无法从网站上提取文件」）。
 *    这类「静默的旧版本」没有任何提示，只能靠人猜，是最费时间的一类问题。
 *
 * 判据（可靠且不依赖任何后端配合）：
 *    构建产物是**哈希文件名**（assets/index-XXXX.js / .css），而 index.html 是 no-store
 *    ⇒ 服务器上有没有新版本，直接从「现在服务器上 index.html 引用的入口文件名」就能看出来。
 *    把它和「当前页面正在跑的入口文件名」一比，不同 = 我手上这版是旧的。
 *
 * ⚠️ 刻意**不自动刷新**：老板可能正在输入框里打字，替他点刷新会丢内容。
 *    只提示（页面底部一颗小圆角提示），刷新动作由人点。
 * ⚠️ 失败一律静默：网络抖动、离线、老浏览器不该因为一个自检就报错打扰用户。
 *
 * ============================================================================
 * 🔴🔴 v808（2026-11-08）：判据从「只看 JS 入口」扩到「JS + CSS 双入口」
 * ----------------------------------------------------------------------------
 * 病根（生产实证。用户当场反馈：「之前部署后页面上会有个刷新按钮，现在没有了，
 * 所以我怀疑是不是还没部署」）：
 *   v306c 的正则只认 `index-*.js`。而我那次做的是 **纯 CSS 手术式部署**
 *   （只换 index.html 的 CSS 引用，JS 入口一字未动，md5 与线上完全一致）
 *   ⇒ 服务器 JS 名 == 当前页面 JS 名
 *   ⇒ 自检判定「没有新版本」⇒ 提示**永不出现**
 *   ⇒ 老板那个一直开着的标签页**永远跑旧 CSS**，而且毫无提示。
 *   危害不止这一次：凡「只改样式 / 只换静态资源」的部署（v801 品牌色、v807 焦点环
 *   这类）都会静默失效，最后只能靠肉眼猜“到底生效没有”，而样式的差异又恰恰最难一眼看出。
 * 改法：两类入口分别抓、**分别比**（纯函数抽到 ./updateAssets.js，由契约实跑守护）；
 *       只比「两边都抓到」的那一类，某类没加载成功时不参与比较，避免误报。
 * ========================================================================= */

/** 当前页面**实际在跑**的两类入口名（从已挂载的 script/link 上读，不发起请求）。 */
function currentAssets() {
  const parts = []
  document.querySelectorAll('script[src]').forEach((el) => parts.push(el.getAttribute('src') || ''))
  document.querySelectorAll('link[rel="stylesheet"][href]').forEach((el) => parts.push(el.getAttribute('href') || ''))
  return pickAssets(parts.join(' '))
}

export function useAppUpdate() {
  const hasNew = ref(false)
  let cur = { js: '', css: '' }
  let timer = null
  let stopped = false

  async function check() {
    if (stopped || hasNew.value) return
    if (!cur.js && !cur.css) return
    try {
      const r = await fetch('/index.html?_v=' + Date.now(), {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      })
      if (!r.ok) return
      if (isStale(pickAssets(await r.text()), cur)) hasNew.value = true
    } catch (e) {
      /* 自检失败不打扰用户 */
    }
  }

  function onVisible() {
    if (document.visibilityState === 'visible') check()
  }

  onMounted(() => {
    /* DOM 就绪后再取当前入口：index.html 里的 script/link 此时一定已挂上。 */
    cur = currentAssets()
    check()
    timer = setInterval(check, 5 * 60 * 1000)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', check)
  })

  onUnmounted(() => {
    stopped = true
    if (timer) clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('focus', check)
  })

  return { hasNew, reload: () => location.reload() }
}
