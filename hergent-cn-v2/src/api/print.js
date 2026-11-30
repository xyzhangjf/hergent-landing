/* ============================================================
   print.js — 打印设置 / 打印模板 / 打印记录 API 封装（v1014，2026-11-29）
   ------------------------------------------------------------
   后端 = `hergent-erp/server/routers/print_templates.py`（prefix `/api/print`），
   数据层 `print_db.py`（租户级）。全部走已映射前缀 `/api/print`，前端可见性在
   `pages.js::/print` 用 `module:'print'` + `ADMIN_ROLES` 表达，与权限页「系统 › 打印」
   勾选行同源。默认只给老板/管理员。

   ⚠️ 契约同 `client.js`：`api()` 成功返回 `data.data`（无该字段则返回整包）；
      失败抛 `Error`（挂 `err.status`）。页面必须显示错误，不许 `catch {}` 吞掉。
   ============================================================ */
import { api } from './client.js'

function qs(params) {
  const p = new URLSearchParams()
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '' || v === false || v === 0) return
    p.append(k, String(v))
  })
  const s = p.toString()
  return s ? `?${s}` : ''
}

export const printApi = {
  /* —— 打印设置三段（mobile / desktop / paper） —— */
  // section 省略 → 返回 {mobile, desktop, paper} 全量
  config: (section) => api(`/api/print/config${section ? `?section=${encodeURIComponent(section)}` : ''}`),
  saveConfig: (section, data) => api(`/api/print/config/${encodeURIComponent(section)}`,
    { method: 'PUT', body: data }),

  /* —— 打印模板（既有能力） —— */
  templates: (docType) => api(`/api/print/templates${docType ? `?doc_type=${encodeURIComponent(docType)}` : ''}`),
  template: (id) => api(`/api/print/templates/${id}`),
  createTemplate: (data) => api('/api/print/templates', { method: 'POST', body: data }),
  updateTemplate: (id, data) => api(`/api/print/templates/${id}`, { method: 'PUT', body: data }),
  duplicateTemplate: (id) => api(`/api/print/templates/${id}/duplicate`, { method: 'POST' }),
  deleteTemplate: (id) => api(`/api/print/templates/${id}`, { method: 'DELETE' }),
  // 设默认走既有 PUT（后端 print_template_update 事务内取消同类型旧默认），不新增路由。
  setDefault: (id) => api(`/api/print/templates/${id}`, { method: 'PUT', body: { is_default: '1' } }),
  variables: (docType) => api(`/api/print/template-variables?doc_type=${encodeURIComponent(docType || 'purchase_order')}`),
  // v1017 编辑器字段面板（分组 + 占位 token，与渲染器同源）
  schema: (docType) => api(`/api/print/template-schema?doc_type=${encodeURIComponent(docType || 'purchase_order')}`),
  // 🔴 v1019：后端返回 {success, html, data}，其中 `data` 是**单据数据**不是信封。
  //    client.js 默认取 `data.data` ⇒ 拿到单据数据、html 丢失 ⇒ 点预览必弹「预览内容为空」。
  //    这里必须 raw:true 取整包，调用方读 res.html。
  preview: (id, recordId) => api(`/api/print/preview/${id}`,
    { method: 'POST', body: { record_id: recordId || 0 }, raw: true }),
  // 执行端点走 /api/psi ⇒ 随单据权限；返回 {html, template}（已取 data.data）。
  render: (docType, recordId, templateId = 0) => api(
    `/api/psi/print/render/${encodeURIComponent(docType)}/${recordId}?template_id=${templateId || 0}`),
  paperSizes: () => api('/api/print/paper-sizes'),

  /* —— 打印常量（模板里 $Z{字段名} 引用） —— */
  constants: () => api('/api/print/constants'),
  createConstant: (data) => api('/api/print/constants', { method: 'POST', body: data }),
  updateConstant: (id, data) => api(`/api/print/constants/${id}`, { method: 'PUT', body: data }),
  deleteConstant: (id) => api(`/api/print/constants/${id}`, { method: 'DELETE' }),

  /* —— 打印记录 —— */
  logs: (params) => api(`/api/print/logs${qs(params)}`),
  addLog: (data) => api('/api/print/logs', { method: 'POST', body: data }),
}
