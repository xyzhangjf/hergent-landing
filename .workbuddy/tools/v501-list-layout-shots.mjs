/**
 * v501 进销存七个列表页 —— 布局优化前的**基线截图**（生产 https://hergent.cn）。
 * 只读：只导航 + 截图 + 采集工具条/页签结构，不点任何写操作。
 *
 * 运行：
 *   V501_TOKEN=$(cat /tmp/v501-token.txt) \
 *   NODE_PATH=/Users/zhangjunfeng/.workbuddy/binaries/node/workspace/node_modules \
 *   /Users/zhangjunfeng/.workbuddy/binaries/node/versions/22.22.2-6/bin/node \
 *     .workbuddy/tools/v501-list-layout-shots.mjs
 */
import { launch } from './lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const TOKEN = process.env.V501_TOKEN || fs.readFileSync('/tmp/v501-token.txt', 'utf8').trim()
const USER_JSON = JSON.stringify({ id: 1, username: 'admin', role: 'admin', roles: ['admin'], name: '管理员' })
const OUT = '/tmp/v501-shots'
try { fs.mkdirSync(OUT, { recursive: true }) } catch { /* ignore */ }

const PAGES = [
  ['po',     '#/inventory/purchase?kind=order'],
  ['pr',     '#/inventory/purchase?kind=return'],
  ['sp-o',   '#/inventory/sale?type=self_pickup&kind=order'],
  ['sp-r',   '#/inventory/sale?type=self_pickup&kind=return'],
  ['vs-o',   '#/inventory/sale?type=vehicle_sale&kind=order'],
  ['vs-r',   '#/inventory/sale?type=vehicle_sale&kind=return'],
  ['tf',     '#/inventory/transfer'],
]

const browser = await launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
/* 🔴 先落在本站 origin 上再写 localStorage（about:blank 上访问 localStorage 会 SecurityError） */
await page.goto(BASE + '/#/login', { waitUntil: 'networkidle2', timeout: 45000 })
await page.eval(`
  localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)});
  localStorage.setItem('hergent_v2_tenant', '1');
  localStorage.setItem('hergent_v2_csrf', 'probe-csrf');
  localStorage.setItem('hergent_v2_user', ${JSON.stringify(USER_JSON)});
`)

for (const [name, hash] of PAGES) {
  await page.goto(BASE + '/' + hash, { waitUntil: 'networkidle2', timeout: 45000 })
  await page.eval(`new Promise(r => setTimeout(r, 1800))`)
  const shot = OUT + '/v501-' + name + '.png'
  await page.screenshot(shot)
  /* 采集页面结构：页内所有「页签条」候选（psi-tabs / tab 条 / nav 条），供判读 */
  const info = await page.eval(`(() => {
    const out = {}
    const q = (s) => document.querySelectorAll(s)
    out.psiTabs = [...q('.psi-tabs')].map(t => t.textContent.trim().slice(0, 120))
    out.tabBar = [...q('.tabbar .tab, .tab-bar .tab, [class*="tabbar"]')].length
    out.pageH2 = (document.querySelector('.page-hd h2') || {}).textContent || ''
    /* 主内容区第一屏的所有条状容器（识别重复导航用） */
    out.strips = [...document.querySelectorAll('.inv-page > *')]
      .slice(0, 12)
      .map(el => ({ cls: el.className && el.className.toString().slice(0, 60), tag: el.tagName, h: Math.round(el.getBoundingClientRect().height) }))
    return out
  })()`)
  console.log('== ' + name + ' ' + hash)
  console.log('   h2: ' + info.pageH2)
  console.log('   psiTabs: ' + JSON.stringify(info.psiTabs))
  console.log('   strips: ' + JSON.stringify(info.strips))
}
await browser.close()
console.log('DONE → ' + OUT)
