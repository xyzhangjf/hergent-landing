#!/usr/bin/env node
/**
 * v856 / T15 证照到期预警契约（防「填了不生效」与「端点被 {cid} 吞掉」）
 *
 * 🔴 两条历史病根，本契约各锁一条：
 *   1) 「前端加了输入、后端白名单没放行 ⇒ 保存成功、打开为空」（v316/v387 同族）。
 *      判据 = 前端 FORM_FIELDS 的两列，必须同时在 contact_create 与 contact_update
 *      两处 allowed 里（快照 `.workbuddy/stage13/contacts-allowlist.json`，部署后从生产重抽）。
 *   2) 「/contacts/license-expiring 排在 /contacts/{cid} 之后 ⇒ 被当成 cid 解析 → 422」
 *      （同 /contacts/options 的注释）。判据 = 端点定义位置必须在 `@router.get("/contacts/{cid}")` 之前。
 *
 * 用法：node tests/contact-license-expiry.contract.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const CUSTOMER = path.join(ROOT, 'src/pages/CustomerArchive.vue')
const SUPPLIER = path.join(ROOT, 'src/pages/SupplierArchive.vue')
const ALERT = path.join(ROOT, 'src/components/LicenseExpiryAlert.vue')
const ALLOW = path.resolve(ROOT, '../.workbuddy/stage13/contacts-allowlist.json')
const DATA_PY = path.resolve(ROOT, '../.workbuddy/stage13/data.prod.py')

const FIELDS = ['license_type', 'license_expiry']

let pass = 0, fail = 0
const ok = (c, label, extra) => {
  if (c) { pass++; console.log('  ✅ ' + label) }
  else { fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : '')) }
}

/** 从 `const NAME = [ ... ]` 抽取字符串项（括号配对，逐行去注释）。 */
function listFrom(src, name) {
  const a = src.indexOf('const ' + name)
  if (a < 0) return null
  const b = src.indexOf('[', a)
  if (b < 0) return null
  let depth = 0, end = -1
  for (let i = b; i < src.length; i++) {
    if (src[i] === '[') depth++
    else if (src[i] === ']') { depth--; if (depth === 0) { end = i; break } }
  }
  if (end < 0) return null
  const body = src.slice(b + 1, end)
    .split('\n').map(l => l.split('#')[0]).join('\n')
  return [...body.matchAll(/'([A-Za-z0-9_]+)'/g)].map(m => m[1])
}

function checkPage(src, label, type, pageName) {
  console.log(`\n── ${label} 字段与模板 ──`)
  const ff = listFrom(src, 'FORM_FIELDS')
  ok(Array.isArray(ff), `${pageName} 能解析出 FORM_FIELDS`)
  if (!Array.isArray(ff)) return
  for (const f of FIELDS) {
    ok(ff.includes(f), `${pageName} FORM_FIELDS 含 ${f}`)
    ok(src.includes(`v-model="form.${f}"`), `${pageName} 模板有 v-model="form.${f}" 输入框`)
  }
  ok(src.includes('LicenseExpiryAlert'), `${pageName} 引入并使用了 LicenseExpiryAlert 预警条`)
  ok(src.includes(`<LicenseExpiryAlert type="${type}"`), `${pageName} 预警条传 type="${type}"`)
}

function run(srcCustomer, srcSupplier) {
  checkPage(srcCustomer, '客户档案', 'customer', 'CustomerArchive')
  checkPage(srcSupplier, '供应商档案', 'supplier', 'SupplierArchive')

  console.log('\n── 预警组件 ──')
  ok(fs.existsSync(ALERT), 'LicenseExpiryAlert.vue 存在')
  if (fs.existsSync(ALERT)) {
    const a = fs.readFileSync(ALERT, 'utf8')
    ok(a.includes('/api/contacts/license-expiring'), '组件调用 /api/contacts/license-expiring')
    ok(/catch\s*\(/.test(a) && a.includes('console.warn'), '失败不空吞（catch 里有 console.warn）')
  }

  console.log('\n── 后端白名单（两处都放行才不算假上线）──')
  ok(fs.existsSync(ALLOW), 'contacts-allowlist.json 存在')
  if (fs.existsSync(ALLOW)) {
    const j = JSON.parse(fs.readFileSync(ALLOW, 'utf8'))
    for (const f of FIELDS) {
      ok((j.contact_create || []).includes(f), `contact_create 放行 ${f}`)
      ok((j.contact_update || []).includes(f), `contact_update 放行 ${f}`)
    }
  }

  console.log('\n── 端点注册顺序（防被 /{cid} 吞）──')
  ok(fs.existsSync(DATA_PY), 'data.prod.py 快照存在')
  if (fs.existsSync(DATA_PY)) {
    const d = fs.readFileSync(DATA_PY, 'utf8')
    const iExp = d.indexOf('"/contacts/license-expiring"')
    const iCid = d.indexOf('"/contacts/{cid}"')
    ok(iExp > 0, '端点 /contacts/license-expiring 存在')
    ok(iExp > 0 && iCid > 0 && iExp < iCid, '端点定义在 /contacts/{cid} 之前（顺序正确）')
  }
}

// ---- 真身 ----
const cSrc = fs.readFileSync(CUSTOMER, 'utf8')
const sSrc = fs.readFileSync(SUPPLIER, 'utf8')
console.log('══ T15 证照到期预警契约 ══')
run(cSrc, sSrc)

// ---- 坏样本自证：判据真的会判红 ----
console.log('\n── 坏样本自证 ──')
{
  const bad = cSrc.replace("'license_expiry']", "]", 1) // 删掉客户页 FORM_FIELDS 的 license_expiry
  const before = fail
  const saved = fail
  // 用局部计数器跑一次，避免污染总数
  let bfail = 0
  const b = (cond) => { if (!cond) bfail++ }
  const ff = listFrom(bad, 'FORM_FIELDS') || []
  b(ff.includes('license_expiry'))
  ok(bad !== cSrc, '坏样本确实改动了源码（删 FORM_FIELDS.license_expiry）')
  ok(bfail === 1, '判据判红：缺 license_expiry 被抓住（防「只改前端」回潮）')
}

console.log('\n' + (fail ? `❌ ${fail} 失败 / ${pass} 通过` : `✅ 全部通过（${pass} 项）`))
process.exit(fail ? 1 : 0)
