// v707 员工档案真机验证：分区渲染 + 合同到期提示 + 附件上传/列表/清理
// token 通过环境变量 HG_TOKEN 传入（不写进文件）。截图只落 /tmp（内部验证用）。
const puppeteer = require('puppeteer-core')
const fs = require('fs')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const BASE = 'https://hergent.cn'
const TOKEN = process.env.HG_TOKEN || ''
const FAIL = []
const sleep = ms => new Promise(r => setTimeout(r, ms))
function check(label, cond, extra = '') {
  console.log((cond ? '  ✅ ' : '  ❌ ') + label + (extra ? '  ' + extra : ''))
  if (!cond) FAIL.push(label)
}

;(async () => {
  if (!TOKEN) { console.log('缺 HG_TOKEN'); process.exit(1) }
  const b = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  const p = await b.newPage()
  await p.setViewport({ width: 1440, height: 1000 })
  const errs = []
  p.on('pageerror', e => errs.push('pageerror: ' + String(e).slice(0, 300)))
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)) })

  const csrf = 'smoke' + Date.now()
  const ck = (name, value, extra = {}) => ({
    name, value, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax', ...extra,
  })
  await p.setCookie(
    ck('erp_token', TOKEN, { httpOnly: true }),
    ck('hergent_auth', '1'),
    ck('csrf_token', csrf),
    ck('hergent_tenant', '1'),
  )

  await p.goto(BASE + '/#/archive/employees', { waitUntil: 'networkidle2', timeout: 60000 })
  await sleep(3000)
  console.log('构建号:', await p.evaluate(() => window.__HG_BUILD__))
  console.log('URL:', p.url())

  const bodyText = await p.evaluate(() => document.body.innerText || '')
  check('页面已渲染（含「员工」）', /员工/.test(bodyText))
  check('未落到登录页', !/登录|账号登录/.test(bodyText.slice(0, 200)), bodyText.slice(0, 60).replace(/\n/g, ' '))

  // 打开编辑弹窗：找行内「编辑」按钮
  const opened = await p.evaluate(() => {
    const btns = [...document.querySelectorAll('button,a')]
      .filter(x => x.offsetParent !== null && /^编辑$/.test(x.textContent.trim()))
    if (!btns.length) return false
    btns[0].click(); return true
  })
  check('找到并点击「编辑」', opened)
  await sleep(1800)

  const modalInfo = await p.evaluate(() => {
    const box = document.querySelector('.df-edit-body')
    if (!box) return { found: false }
    const txt = box.innerText || ''
    const titles = [...box.querySelectorAll('.df-sec-title')].map(x => x.textContent.trim())
    return { found: true, titles, txtLen: txt.length }
  })
  check('编辑弹窗已打开', modalInfo.found, modalInfo.found ? '' : '找不到 .df-edit-body')
  if (modalInfo.found) {
    console.log('  分区顺序:', modalInfo.titles.join(' → '))
    check('含「合同与薪资」', modalInfo.titles.includes('合同与薪资'))
    check('含「绩效与附件」', modalInfo.titles.includes('绩效与附件'))
    const order = ['基本信息', '岗位与任职', '合同与薪资', '绩效与附件', '工资发放账户', '登录账号']
    const idx = order.map(t => modalInfo.titles.indexOf(t))
    check('六个分区顺序正确', idx.every((v, i) => v >= 0) && idx.every((v, i) => i === 0 || v > idx[i - 1]),
      JSON.stringify(idx))

    // 合同字段是否存在
    const fields = await p.evaluate(() => {
      const box = document.querySelector('.df-edit-body')
      const labels = [...box.querySelectorAll('.df-field > span')].map(x => x.textContent.trim())
      return labels
    })
    for (const f of ['合同编号', '合同类型', '签订日期', '合同起始', '合同到期',
      '考核周期', '绩效等级', '绩效得分']) {
      check('字段存在：' + f, fields.some(x => x.startsWith(f)))
    }

    // 到期提示：填入一个已过期的日期，看徽标是否出现
    const tip = await p.evaluate(() => {
      const box = document.querySelector('.df-edit-body')
      const labels = [...box.querySelectorAll('.df-field')]
      const lab = labels.find(l => l.textContent.trim().startsWith('合同到期'))
      if (!lab) return { ok: false, why: 'no label' }
      const inp = lab.querySelector('input')
      if (!inp) return { ok: false, why: 'no input' }
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(inp, '2020-01-01')
      inp.dispatchEvent(new Event('input', { bubbles: true }))
      return { ok: true }
    })
    await sleep(600)
    if (tip.ok) {
      const tipTxt = await p.evaluate(() => {
        const el = document.querySelector('.cf-end-tip')
        return el ? { txt: el.textContent.trim(), cls: el.className } : null
      })
      check('过期日期显示「已到期」提示', !!tipTxt && /已到期/.test(tipTxt.txt),
        tipTxt ? tipTxt.txt + ' | ' + tipTxt.cls : '没有 .cf-end-tip')
    } else {
      check('能找到合同到期输入框', false, tip.why)
    }

    // 未来日期 → 正常态（不出提示或出 ok 态）
    await p.evaluate(() => {
      const box = document.querySelector('.df-edit-body')
      const lab = [...box.querySelectorAll('.df-field')].find(l => l.textContent.trim().startsWith('合同到期'))
      const inp = lab && lab.querySelector('input')
      if (!inp) return
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(inp, '2099-01-01')
      inp.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await sleep(500)
    const okTip = await p.evaluate(() => {
      const el = document.querySelector('.cf-end-tip')
      return el ? { txt: el.textContent.trim(), cls: el.className } : null
    })
    check('远期日期不再显示到期提示', !okTip || !/已到期|还剩/.test(okTip.txt),
      okTip ? okTip.txt : '无提示')

    // 还原成空（不写入库，仅界面）
    await p.evaluate(() => {
      const box = document.querySelector('.df-edit-body')
      const lab = [...box.querySelectorAll('.df-field')].find(l => l.textContent.trim().startsWith('合同到期'))
      const inp = lab && lab.querySelector('input')
      if (!inp) return
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(inp, '')
      inp.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await sleep(300)

    // 附件区
    const attach = await p.evaluate(() => {
      const el = document.querySelector('.cf-attach')
      return el ? { found: true, txt: el.innerText.slice(0, 200), hasInput: !!el.querySelector('input[type=file]') } : { found: false }
    })
    check('附件区存在', attach.found)
    check('附件区有文件输入', attach.found && attach.hasInput)
    console.log('  附件区文案:', attach.found ? attach.txt.replace(/\n/g, ' / ').slice(0, 120) : '-')

    await p.screenshot({ path: '/tmp/v707-edit-modal.png', fullPage: false })
    console.log('  截图: /tmp/v707-edit-modal.png')

    // 上传一个真实 PDF（走界面 file input）
    const pdfPath = '/tmp/v707-smoke.pdf'
    fs.writeFileSync(pdfPath, Buffer.from('%PDF-1.4\nv707 ui smoke\n%%EOF\n'))
    const fileInput = await p.$('.cf-attach input[type=file]')
    if (fileInput) {
      await fileInput.uploadFile(pdfPath)
      await sleep(4500)
      const after = await p.evaluate(() => {
        const el = document.querySelector('.cf-attach')
        return el ? el.innerText : ''
      })
      check('上传后列表出现该文件', /v707-smoke\.pdf/.test(after), after.replace(/\n/g, ' / ').slice(0, 160))
      // 清理放在脚本外（用 boss 会话直接调 DELETE），这里只验证 UI 链路
      console.log('  上传成功；测试附件在脚本外清理')
    } else {
      check('能找到附件 file input', false)
    }
  }

  console.log('页面错误:', errs.length ? JSON.stringify(errs.slice(0, 6), null, 2) : '无')
  await b.close()
  console.log('\n' + (FAIL.length ? 'RESULT: FAIL ' + JSON.stringify(FAIL) : 'RESULT: ALL PASS'))
  process.exit(FAIL.length ? 1 : 0)
})()
