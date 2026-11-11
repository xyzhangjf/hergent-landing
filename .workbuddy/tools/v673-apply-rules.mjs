/* v673：把「品名识别」提案写入生产（按规则分组，逐组调 batch-order-days）*/
import { readFileSync } from 'node:fs'

const BASE = 'https://hergent.cn'
const hits = JSON.parse(readFileSync('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/.v673-proposals.json', 'utf8'))

const login = await fetch(BASE + '/api/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'mptestsp', password: 'Mpsup@1' }),
}).then(r => r.json())
const tok = login.token

const groups = new Map()
hits.forEach(h => {
  if (!groups.has(h.rule)) groups.set(h.rule, [])
  groups.get(h.rule).push(Number(h.pid))
})

let total = 0
for (const [rule, ids] of groups) {
  const r = await fetch(BASE + '/api/products/batch-order-days', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
    body: JSON.stringify({ product_ids: ids, rule }),
  }).then(x => x.json())
  total += Number(r.changed) || 0
  console.log(rule.padEnd(28), 'ids=' + ids.length, 'changed=' + r.changed)
}
console.log('总计写入', total)
