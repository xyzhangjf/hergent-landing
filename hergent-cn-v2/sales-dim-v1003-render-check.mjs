/* 销售汇总表（v1003）产物探针
   ─────────────────────────────────────────────────────────────
   验证 dist 里真的打进了这张新页，而不是只改源码、产物还是旧的。
   锚点一律用**中文字面量 / DOM class / 接口字段名**，不依赖被压缩的局部变量名。
*/
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)))
const DIST = path.join(ROOT, 'dist', 'assets')
const read = (p) => fs.readFileSync(p, 'utf8')

let pass = 0, fail = 0
function ok (c, n, m) { if (c) { pass++; console.log('  ✓ ' + n) } else { fail++; console.log('  ✗ ' + n + (m ? ' — ' + m : '')) } }

const indexHtml = read(path.join(ROOT, 'dist', 'index.html'))
const entry = (indexHtml.match(/index-[A-Za-z0-9_-]+\.js/) || [''])[0]
ok(!!entry, '1 产物入口存在', entry)

const entryJs = read(path.join(DIST, entry))
const jsMatch = entryJs.match(/SalesDimSummary-([A-Za-z0-9_-]+)\.js/)
ok(!!jsMatch, '2 入口引用了销售汇总表 chunk', jsMatch ? jsMatch[0] : '未找到')
const js = jsMatch ? read(path.join(DIST, jsMatch[0])) : ''
const cssMatch = entryJs.match(/SalesDimSummary-([A-Za-z0-9_-]+)\.css/)
const css = cssMatch ? read(path.join(DIST, cssMatch[0])) : ''

ok(js.includes('销售汇总表'), '3 页面标题在产物')
ok(js.includes('展开组合') && js.includes('不展开'), '4 展开组合入口与默认项在产物')
for (const d of ['按客户', '按商品', '按品牌', '按类别', '按片区', '按渠道', '按业务员', '按仓库']) {
  ok(js.includes(d), '5 维度按钮 ' + d)
}
ok(js.includes('销售数量') && js.includes('退货数量'), '6 数量两列在产物')
ok(js.includes('销售金额') && js.includes('退货金额') && js.includes('净销售额'), '7 金额三列在产物')
ok(js.includes('└ '), '8 子行缩进前缀在产物')
ok(js.includes('sd-child-row'), '9 子行样式类名在产物')
ok(css.includes('sd-child-row'), '10 子行样式规则打进了 CSS')
ok(js.includes('amount_net') && js.includes('amount_gross') && js.includes('amount_return'), '11 三个金额字段都被前端读取')
ok(js.includes('qty_gross') && js.includes('qty_return'), '12 数量字段都被前端读取')
ok(js.includes('transfer_excluded'), '13 被排除的调拨单数在产物里（差异可见）')
ok(js.includes('负数明细行'), '14 退货口径的说明文案在产物')
ok(js.includes('最小单位'), '15 数量口径的说明文案在产物')
ok(js.includes('dim=') && js.includes('sub='), '16 请求同时带主维度与子维度参数')

/* 语法合法性：ESM 产物不能用 new Function（必假红），走 node --check */
let syntaxOk = true, syntaxMsg = ''
try {
  const tmp = path.join(ROOT, 'dist', 'assets', '__probe_check.mjs')
  fs.writeFileSync(tmp, js)
  execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' })
  fs.unlinkSync(tmp)
} catch (e) {
  syntaxOk = false
  syntaxMsg = (e.stderr || e.stdout || '').toString().slice(0, 200)
}
ok(syntaxOk, '17 产物是合法 ESM（node --check）', syntaxMsg)

/* 刻意不做的列不得出现在产物（防以后有人偷加假列） */
const colsRegion = js.slice(js.indexOf('销售数量'), js.indexOf('净销售额') + 40)
ok(!/出库率/.test(colsRegion), '18 列里没有「出库率」')
ok(!/结算数量|结算金额/.test(colsRegion), '19 列里没有结算口径')
ok(!/\bpp\b|\bQoQ\b|\bMoM\b/.test(js), '20 产物无英文缩写')

console.log('\n══ RESULT: ' + pass + ' 通过 / ' + fail + ' 失败 ══')
process.exit(fail ? 1 : 0)
