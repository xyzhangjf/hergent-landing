/* v908 护栏 · 「期次复制清单时另补入新建商品」的前端提示口径
 * 跑法：node tests/forecast-period-seed-new.guard.mjs
 *
 * 为什么需要它：后端 `_period_copy_products` 现在会在复制源清单之后，
 * 再补入「源清单定格之后、源期次截止日之前新建的在售商品」（origin='seeded-new'）。
 * 前端有**两处**要读这两个新字段（`copied_new` / `added_new`），漏一处就会出现：
 *   ① 新建期次：「已沿用 195 个商品」—— 用户数出 197，以为串期；
 *   ② 复制清单：「该期清单是空的」—— 其实刚补进 2 个新品，是**假告警**（v282 同族）。
 * 这两条都是「后端做了事、界面没说出来」的静默失效，只有靠断言钉住。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = process.env.HG_SRC_ROOT || path.join(HERE, '..', 'src')
const p = path.join(ROOT, 'pages', 'Forecast.vue')

let pass = 0, fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) }
  else { fail++; console.log('  ❌ ' + msg) }
}

if (!fs.existsSync(p)) {
  console.log('  ❌ 找不到 ' + p)
  process.exit(1)
}
const src = fs.readFileSync(p, 'utf8')

/* 去掉注释，避免"注释里有正确写法"把断言骗过（v905 踩过：H2 用 !/border/ 判死正确代码） */
const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/<!--[\s\S]*?-->/g, '')

console.log('\n【P】期次复制清单 · 另补入新建商品的前端提示\n')

ok(/const\s+_newN\s*=\s*Number\(\(r\s*&&\s*r\.copied_new\)\s*\|\|\s*0\)/.test(code),
  'P1 新建期次读 `copied_new`（后端新字段，不读就只说一半）')

ok(/const\s+_newTip\s*=\s*_newN\s*>\s*0\s*\?/.test(code),
  'P2 有新品时拼 `_newTip` 后缀')

ok(/已沿用「\$\{_src\}」的\s*\$\{_copied\}\s*个商品\$\{_newTip\}/.test(code),
  'P3 「已沿用 N 个」这句必须带上 `_newTip`（否则 195 vs 197 说不清）')

ok(/else\s+if\s*\(_newN\s*>\s*0\)\s*\{/.test(code),
  'P4 有「源清单 0 个、但补入新品」的独立分支（不许落到「上一期里也没有商品清单」）')

ok(/const\s+_newN2\s*=\s*Number\(r\.added_new\s*\|\|\s*0\)/.test(code),
  'P5 复制清单按钮读 `added_new`')

ok(/Number\(r\.added\s*\|\|\s*0\)\s*\+\s*_newN2\s*===\s*0/.test(code),
  'P6 「填入 0 个」判据 = added + added_new（只判 added 会把补了新品误报成空清单）')

ok(!/Number\(r\.added\s*\|\|\s*0\)\s*===\s*0\s*\)\s*\{\s*\n\s*toast\(String\(r\.carry_warn/.test(code),
  'P7 旧的「只判 added === 0」写法不许回来')

ok(/已从「\$\{r\.src_name\}」填入\s*\$\{r\.added\}\s*个商品\$\{_newTip2\}/.test(code),
  'P8 「已填入 N 个」这句必须带上 `_newTip2`')

console.log(fail ? `\n  ❌ ${fail} 项未通过（${pass} 通过）` : `\n  ✅ 全部 ${pass} 项通过`)
process.exit(fail ? 1 : 0)
