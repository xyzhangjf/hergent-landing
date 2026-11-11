/**
 * v462-shot.mjs —— 分享弹窗浅色/深色真机截图（直观展示背景跟随主题）
 *   node v462-shot.mjs
 */
import { launch } from './lib/cdp-lite.mjs'
import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.env.HG_ROOT || '/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2'
const DIST = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist-v462'
const SHOT_DIR = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v462-share'
const API_TARGET = 'https://erp.hergent.cn'
const ACCT = { username: 'mptestsp', password: 'Mpsup@1' }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
try { fs.mkdirSync(SHOT_DIR, { recursive: true }) } catch { /* ignore */ }

const MIME = { '.html': 'text/html;charset=utf-8', '.js': 'text/javascript;charset=utf-8', '.css': 'text/css;charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' }

function serve(dir) {
  const t = new URL(API_TARGET)
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const url = req.url || '/'
      if (url.startsWith('/api')) {
        const pr = https.request({ hostname: t.hostname, port: 443, path: url, method: req.method, headers: { ...req.headers, host: t.hostname } },
          (pres) => { res.writeHead(pres.statusCode || 502, pres.headers); pres.pipe(res) })
        pr.on('error', (e) => { res.writeHead(502); res.end('proxy error: ' + e.message) })
        req.pipe(pr); return
      }
      let f = path.join(dir, url.split('?')[0])
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dir, 'index.html')
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream' })
      fs.createReadStream(f).pipe(res)
    })
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }))
  })
}

async function login() {
  const r = await fetch(API_TARGET + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ACCT) })
  const d = await r.json()
  if (!d.token) throw new Error('登录失败：' + JSON.stringify(d).slice(0, 200))
  return d
}
const initSrc = (d, theme) => [
  "localStorage.setItem('hergent_v2_token'," + JSON.stringify(d.token) + ");",
  "localStorage.setItem('hergent_v2_csrf'," + JSON.stringify(d.csrf_token || '') + ");",
  "localStorage.setItem('hergent_v2_user'," + JSON.stringify(JSON.stringify(d.user || {})) + ");",
  "localStorage.setItem('hergent_v2_tenant'," + JSON.stringify(String(d.tenant_id || 1)) + ");",
  "localStorage.setItem('hergent_theme','" + theme + "');",
].join('')
const SETUP = "(function(){var el=document.querySelector('#app');if(!el||!el.__vue_app__)return 'no-app';var app=el.__vue_app__;var pinia=app.config.globalProperties.$pinia;if(!pinia)return 'no-pinia';var st=pinia._s.get('app');if(!st)return 'no-store';st.ui.copilotOpen=true;st.chat.streaming=false;st.chat.messages=[{role:'user',content:'探针问题'},{role:'assistant',content:'这是一条用于验收分享弹窗背景跟随主题的副驾回复文本。'}];return 'ok'})()"
const CLICK_SHARE = "(function(){var b=[].slice.call(document.querySelectorAll('.cp-msg-actions .cp-act')).filter(function(x){return (x.getAttribute('title')||'')==='分享'})[0];if(!b)return 'no-share';b.click();return 'ok'})()"
const CLICK_QR = "(function(){var m=document.querySelector('.cp-share-menu');if(!m)return 'no-menu';var b=[].slice.call(m.querySelectorAll('button')).filter(function(x){return String(x.textContent||'').indexOf('生成二维码')>=0})[0];if(!b)return 'no-qr-btn';b.click();return 'ok'})()"

async function shot(theme, cred) {
  const r = await serve(path.join(ROOT, DIST))
  const browser = await launch({ headless: true, extraArgs: ['--autoplay-policy=no-user-gesture-required'] })
  const page = await browser.newPage()
  await page.enable()
  await page.addInitScript(initSrc(cred, theme))
  await page.goto('http://127.0.0.1:' + r.port + '/', 5500)
  await page.eval(SETUP)
  await sleep(1400)
  await page.eval(CLICK_SHARE)
  await sleep(500)
  await page.screenshot(SHOT_DIR + '/share-' + theme + '.png')
  console.log('截图: ' + SHOT_DIR + '/share-' + theme + '.png')
  await page.eval(CLICK_QR)
  await sleep(900)
  await page.screenshot(SHOT_DIR + '/qr-' + theme + '.png')
  console.log('截图: ' + SHOT_DIR + '/qr-' + theme + '.png')
  await browser.close()
}

;(async () => {
  const cred = await login()
  for (const t of ['light', 'dark']) await shot(t, cred)
  console.log('完成')
})().catch((e) => { console.error('异常:', e); process.exit(2) })
