/* ============================================================================
   部署自检的判据纯函数（v808）
   ----------------------------------------------------------------------------
   为什么单独一个文件：判据是「我改了到底生效没有」的唯一自动信号，必须能被
   **实跑**的契约测试守住（tests/app-update-detect.contract.mjs）。
   若把逻辑留在 useAppUpdate.js 里，测试只能做正则文本比对 —— 那种测试既骗得过
   「换个地方写死」，也测不出边界行为。故纯函数抽离，零依赖（不 import vue、不碰 DOM）。
   ========================================================================= */

/** 同时匹配 JS 与 CSS 入口（构建产物一律 `assets/index-<hash>.<ext>`）。 */
const ENTRY_RE = /assets\/(index-[A-Za-z0-9_-]+\.(?:js|css))/g

/**
 * 从一段文本（HTML 源码 / 页面里所有 src、href 拼成的串）取出两类入口名。
 * @param {string} text
 * @returns {{js: string, css: string}} 取不到的那类为空串
 */
export function pickAssets(text) {
  const out = { js: '', css: '' }
  if (!text) return out
  ENTRY_RE.lastIndex = 0
  let m
  while ((m = ENTRY_RE.exec(String(text)))) {
    const name = m[1]
    if (name.endsWith('.js')) {
      if (!out.js) out.js = name
    } else if (!out.css) {
      out.css = name
    }
  }
  return out
}

/**
 * 服务器上的入口 vs 当前页面正在跑的入口 —— 是否已过期。
 * 🔴 只比「两边都抓到」的那一类：某类没加载成功（CSS 被拦、脚本内联）时
 *    不参与比较，避免把「读不到」误报成「有新版本」。
 * @param {{js: string, css: string}} srv 服务器 index.html 里的入口
 * @param {{js: string, css: string}} cur 当前页面实际在跑的入口
 */
export function isStale(srv, cur) {
  if (!srv || !cur) return false
  if (srv.js && cur.js && srv.js !== cur.js) return true
  if (srv.css && cur.css && srv.css !== cur.css) return true
  return false
}
