/* v673：把本期清单按「品名识别」算出下单日提案（只打印，不写库）*/
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const SRC = '/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/src/utils/orderDays.js'
const TMP = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/.orderDays.test.mjs'
writeFileSync(TMP, readFileSync(SRC, 'utf8'))
const M = await import(pathToFileURL(TMP).href)

const BASE = 'https://hergent.cn'
const login = await fetch(BASE + '/api/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'mptestsp', password: 'Mpsup@1' }),
}).then(r => r.json())
const tok = login.token
const sum = await fetch(BASE + '/api/forecast-submissions/summary?period_id=40', {
  headers: { Authorization: 'Bearer ' + tok },
}).then(r => r.json())

const rows = sum.imported_products || []
const hits = []
rows.forEach(x => {
  const g = M.guessOrderRuleFromName(x.name) || M.guessOrderRuleFromName(x.import_name || '')
  if (g) hits.push({ pid: x.id, name: x.name, brand: x.brand, rule: g.rule, why: g.why })
})
console.log('清单行数', rows.length, '可识别', hits.length)
hits.forEach(h => console.log(' ', h.rule.padEnd(26), '|', String(h.brand).padEnd(6), '|', h.name.slice(0, 46), '|', h.why))
writeFileSync('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/.v673-proposals.json', JSON.stringify(hits, null, 1))
