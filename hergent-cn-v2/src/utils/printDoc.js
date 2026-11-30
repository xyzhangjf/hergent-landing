/* v1019 · 打印执行器：单据页唯一出口
   ------------------------------------------------------------
   以前三张列表页 + 调拨详情页各自 window.print() 打「当前表格」，
   模板改字号纸上不变。这里统一走 /api/psi/print/render（随单据权限），
   把模板渲染出的 HTML 送进隐藏 iframe 打印，成功后写一条打印记录。
   🔴 不生成 PDF：浏览器「另存为 PDF」即可，服务端 PDF 已下线（410）。 */
import { printApi } from '../api/print.js'
import { toast } from '../store'

function pageDoc(html) {
  if (/@page/i.test(html || '')) return html
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:10mm}body{margin:0}</style></head><body>${html || ''}</body></html>`
}

function printHtml(doc) {
  return new Promise((resolve, reject) => {
    const f = document.createElement('iframe')
    f.setAttribute('sandbox', 'allow-modals allow-same-origin')
    f.setAttribute('title', '打印单据')
    f.style.cssText = 'position:fixed;left:-10000px;top:0;width:1mm;height:1mm;border:0'
    f.onload = () => {
      try {
        const w = f.contentWindow
        if (!w) throw new Error('打印窗口未就绪')
        w.focus()
        w.print()
        setTimeout(() => { f.remove(); resolve() }, 400)
      } catch (e) { f.remove(); reject(e) }
    }
    f.onerror = () => { f.remove(); reject(new Error('打印内容加载失败')) }
    f.srcdoc = doc
    document.body.appendChild(f)
  })
}

/**
 * @param {string} docType  sale_order / purchase_order / sale_return / purchase_return / transfer
 * @param {number} recordId 单据 id
 * @param {object} opts     { templateId, docNo, count, title }
 * @returns {Promise<boolean>} 是否成功打印
 */
export async function printDocument(docType, recordId, opts = {}) {
  const { templateId = 0, docNo = '', count = true, title = '单据' } = opts
  let r
  try {
    r = await printApi.render(docType, recordId, templateId)
  } catch (e) {
    toast(`打印失败：${e.message || e}`, 'error')
    return false
  }
  if (!r || !r.html) {
    toast('打印失败：没有可用的打印模板或渲染内容为空', 'error')
    return false
  }
  try {
    await printHtml(pageDoc(r.html))
  } catch (e) {
    toast(`打印失败：${e.message || e}`, 'error')
    return false
  }
  if (count) {
    try {
      await printApi.addLog({
        doc_type: docType, doc_id: recordId, doc_no: docNo,
        template_id: r.template?.id || 0, template_name: r.template?.name || '',
        channel: 'browser', copies: 1, status: 'success',
        request_id: `print-${docType}-${recordId}-${Date.now()}`,
      })
    } catch (e) {
      // 纸已经打出来了，记录失败不能回滚成「打印失败」；只提示，让老板去记录页核对。
      toast(`单据已打印，但打印记录写入失败：${e.message || e}`, 'error')
    }
  }
  return true
}
