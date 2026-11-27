/**
 * 商品档案域源码读取器（v979 拆分后共用）
 * ==========================================================================
 * 由来：v979 把 `src/pages/ProductArchive.vue`（2,715 行）拆成
 *   「列表容器（ProductArchive.vue）+ 编辑弹窗（ProductEditModal.vue）
 *    + 价格矩阵 + 条码 / 供应商 / 单位换算 / 按仓补货点 四个子表 + 批量补进价」。
 *
 * 🔴 为什么必须有这一层（而不是每个测试各自写死 pages/ProductArchive.vue）：
 *   本域有 7 个契约测试是**按文件路径读源码再断言文本**的。拆分后那段文本搬到了
 *   子组件里 ⇒ 写死单文件路径的断言会**静默失效**（读到的字符串里没有那段，
 *   正向断言立刻变红还好；真正危险的是 `!/xxx/` 这类否定断言 —— 文件里没有它，
 *   断言永远为真，判据看起来绿灯、实际什么都没守住）。
 *   ⇒ 统一从本函数取「页面 + 全部商品域子组件」的拼接文本，断言语义**一条都不改**。
 *
 * ⚠️ 使用边界（别把判别力寄托在拼接上）：
 *   · 「某字段/某函数**存在**」→ 用拼接文本，正确；
 *   · 「某写法**不许出现**」（`!/X/`）→ 拼接会削弱它：只要**任一**文件没写 X 就成立。
 *     这类判据请单独指定文件（`read('components/product/ProductEditModal.vue')`）。
 *   · 需要「模板绑定 ⊆ 白名单」这种**跨文件对账**的（archive-a-fields / product-form-parity），
 *     用拼接文本是对的 —— 字段表在 A 文件、输入框在 B 文件正是拆分后的常态。
 *
 * ⚠️ 新增商品域子组件时**不用改本文件**：它按目录扫，不是写死清单。
 */
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'

const HERE = path.dirname(url.fileURLToPath(import.meta.url))
export const ROOT = path.resolve(HERE, '..')
export const SRC = path.join(ROOT, 'src')

const PAGE = 'pages/ProductArchive.vue'
const DIR = 'components/product'
/* 商品域**共用纯函数**（拆分时从页面抽出的唯一实现）。也要纳入读取范围，
   否则「口径说明文字引用的 packUnit/packUnitText」这类断言会因为函数搬走而读空。 */
const EXTRA = ['utils/productPack.js']

/** 商品域的**全部**源码文件（相对 src/ 的路径，页面在前、子组件按文件名排序）。 */
export function productFiles () {
  const out = [PAGE]
  const dir = path.join(SRC, DIR)
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir).sort()) {
      if (f.endsWith('.vue')) out.push(DIR + '/' + f)
    }
  }
  for (const f of EXTRA) out.push(f)
  return out
}

/** 读单个文件（相对 src/）。不存在返回空串 —— 契约里的「文件缺失」应判红在断言上，
 *  而不是抛异常把整组测试打成崩溃（崩了就只看得到最后一行，看不出是哪条判据）。 */
export function read (rel) {
  const p = path.join(SRC, rel)
  if (!fs.existsSync(p)) return ''
  return fs.readFileSync(p, 'utf8')
}

/** 商品域拼接源码。`withHeader` = 每个文件前加一行分隔注释，便于失败时定位在哪个文件。 */
export function readProductSrc (withHeader = false) {
  return productFiles()
    .map(f => (withHeader ? `\n/* ==== ${f} ==== */\n` : '') + read(f))
    .join('\n')
}

export default readProductSrc
