// 客户档案附件（v975）—— 生产真机验收（headless Chrome + cookie 注入）
// 用法：node contact-attach-check.mjs <boss_token>
//
// 覆盖：① 经营信息页签出现附件区 ② 新建后能立刻传（不必关弹窗再开）
//      ③ 真实上传落库 ④ 下载字节一致 ⑤ 另一家客户看不到这家的附件
//      ⑥ 伪装成 .png 的可执行文件被拒 ⑦ 删除后列表清空
//      ⑧ 接口级越权：拿别家 cid 去下载同一 aid 必须 404
//      ⑨ 通用 /api/attachments 端点现状（记录，不判失败）
import { chromium } from 'playwright'
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BOSS = process.argv[2]
if (!BOSS) { console.error('用法：node contact-attach-check.mjs <boss_token>'); process.exit(1) }

const BASE = 'https://hergent.cn'
const out = []
let fails = 0
const ok = (k, v, extra = '') => { out.push((v ? '✅' : '❌') + ' ' + k + (extra ? ' ｜ ' + extra : '')); return v }
function assert(k, v, extra = '') { if (!ok(k, v, extra)) fails++ }
const note = (k, extra = '') => { out.push('📝 ' + k + (extra ? ' ｜ ' + extra : '')) }

const STAMP = Date.now().toString(36)
const NAME_A = `【验收】附件甲-${STAMP}`
const NAME_B = `【验收】附件乙-${STAMP}`

// 1x1 透明 PNG：头 4 字节是 \x89PNG，能过 magic-byte 嗅探
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const DIR = mkdtempSync(join(tmpdir(), 'ct-attach-'))
const PNG_PATH = join(DIR, '食品经营许可证.png')
writeFileSync(PNG_PATH, Buffer.from(PNG_B64, 'base64'))
const PNG_BYTES = readFileSync(PNG_PATH)
// 伪装件：MZ 头（Windows 可执行）但扩展名 .png —— 必须被拒
const FAKE_PATH = join(DIR, '伪装照片.png')
writeFileSync(FAKE_PATH, Buffer.concat([Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'binary'), Buffer.alloc(512, 0x41)]))

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true })
await ctx.addCookies([
  { name: 'erp_token', value: BOSS, domain: 'hergent.cn', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'csrf_token', value: 'v975', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'hergent_tenant', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
])
const page = await ctx.newPage()
const errs = []
page.on('pageerror', e => errs.push(String(e)))
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()) })

await page.goto(`${BASE}/?v=v975b${STAMP}#/archive/customers`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('table.tbl tbody tr', { timeout: 30000 })

/* ---------- 辅助 ---------- */
const isPost = (u, path) => u.endsWith(path) && true
async function openAdd() {
  await page.getByRole('button', { name: /新增客户/ }).click()
  await page.waitForSelector('.cas-tabs', { timeout: 10000 })
}
async function fillNameAndSave(name) {
  await page.locator('.cas-tab', { hasText: '基本信息' }).click()
  await page.waitForTimeout(120)
  await page.locator('.cas-f', { hasText: '客户名称' }).locator('input').fill(name)
  const [resp] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/api/contacts') && r.request().method() === 'POST', { timeout: 20000 }),
    page.getByRole('button', { name: /^保存$/ }).click(),
  ])
  await page.waitForTimeout(1600)
  let id = 0
  try { id = (await resp.json()).id || 0 } catch (e) {}
  return id
}
async function toOper() { await page.locator('.cas-tab', { hasText: '经营信息' }).click(); await page.waitForTimeout(200) }
async function closeModal() {
  const done = page.getByRole('button', { name: '完成', exact: true })
  if (await done.count()) { await done.click() } else { await page.getByRole('button', { name: '取消', exact: true }).click() }
  await page.waitForSelector('.cas-tabs', { state: 'detached', timeout: 10000 })
}
async function openEditByName(name) {
  const search = page.locator('.cas-search input, input[placeholder*="搜索"]').first()
  await search.fill(name)
  await page.waitForTimeout(900)
  const rows = page.locator('table.tbl tbody tr')
  if (!await rows.count()) return false
  await rows.first().getByText('编辑', { exact: true }).click()
  await page.waitForSelector('.cas-tabs', { timeout: 10000 })
  return true
}

/* ============ 一、新建态：附件区明说「先保存」，且不画假按钮 ============ */
await openAdd()
await toOper()
assert('经营信息页签出现「相关附件」', await page.locator('.ct-attach').count() === 1)
const emptyTxt = (await page.locator('.ct-attach-empty').first().textContent()) || ''
assert('新建态说明「先保存客户」', emptyTxt.includes('先保存客户'), emptyTxt.trim())
assert('新建态没有可点的上传按钮', await page.locator('.ct-attach-actions').count() === 0)

/* ============ 二、保存 ⇒ 就地转编辑态 ============ */
const cidA = await fillNameAndSave(NAME_A)
assert('新建拿到客户 id', cidA > 0, 'cid=' + cidA)
assert('新建后主按钮变「完成」', await page.getByRole('button', { name: '完成', exact: true }).count() === 1)
assert('新建后弹窗保持打开（不强制关闭）', await page.locator('.cas-tabs').count() === 1)

/* ============ 三、立刻上传 ============ */
await toOper()
assert('保存后出现「上传附件」按钮', await page.getByRole('button', { name: '上传附件' }).count() === 1)

let aid = 0
{
  const [up] = await Promise.all([
    page.waitForResponse(r => /\/api\/contacts\/\d+\/attachments$/.test(r.url()) && r.request().method() === 'POST', { timeout: 30000 }),
    page.locator('.ct-attach-file').setInputFiles(PNG_PATH),
  ])
  try { aid = (await up.json()).id || 0 } catch (e) {}
  await page.waitForTimeout(1800)
}
assert('上传拿到附件 id', aid > 0, 'aid=' + aid)
const listTxt = (await page.locator('.ct-attach-list').textContent().catch(() => '')) || ''
assert('上传后列表出现文件名', listTxt.includes('食品经营许可证'), listTxt.trim().slice(0, 60))

/* ============ 四、伪装文件被拒 ============ */
let fakeStatus = 0
{
  const [r] = await Promise.all([
    page.waitForResponse(x => /\/api\/contacts\/\d+\/attachments$/.test(x.url()) && x.request().method() === 'POST', { timeout: 30000 }).catch(() => null),
    page.locator('.ct-attach-file').setInputFiles(FAKE_PATH),
  ])
  fakeStatus = r ? r.status() : 0
  await page.waitForTimeout(1500)
}
const cntAfterFake = await page.locator('.ct-attach-list li').count()
assert('伪装成 .png 的可执行文件被后端拒（4xx）', fakeStatus >= 400 && fakeStatus < 500, 'HTTP ' + fakeStatus)
assert('伪装文件未进入列表', cntAfterFake === 1, '当前 ' + cntAfterFake + ' 个附件')

/* ============ 五、下载字节一致 ============ */
let dlOk = false, dlSize = 0
try {
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.locator('.ct-attach-name').first().click(),
  ])
  const got = readFileSync(await dl.path())
  dlSize = got.length
  dlOk = got.length === PNG_BYTES.length && got.equals(PNG_BYTES)
} catch (e) { dlOk = false }
assert('下载回来的文件与上传的字节完全一致', dlOk, '源 ' + PNG_BYTES.length + 'B / 收 ' + dlSize + 'B')

/* ============ 六、另一家客户看不到这家的附件 ============ */
await closeModal()
const searchBox = page.locator('.cas-search input, input[placeholder*="搜索"]').first()
if (await searchBox.count()) { await searchBox.fill(''); await page.waitForTimeout(500) }
await openAdd()
const cidB = await fillNameAndSave(NAME_B)
assert('第二家客户也建成功', cidB > 0, 'cid=' + cidB)
await toOper()
await page.waitForTimeout(1300)
const listB = await page.locator('.ct-attach-list li').count()
assert('第二家客户附件列表为空（没串上一家的证照）', listB === 0, '实际 ' + listB)
const emptyB = (await page.locator('.ct-attach-empty').first().textContent()) || ''
assert('空态文案是「还没有附件」', emptyB.includes('还没有附件'), emptyB.trim())
await closeModal()

/* ============ 七、接口级越权（同一登录用户，只换 cid） ============
   用 cidB（真实存在的另一家客户）去下载属于 cidA 的 aid —— 这才是真正在测
   「附件归属」而不是「客户不存在」。 */
if (aid && cidA && cidB) {
  const rOk = await page.request.get(`${BASE}/api/contacts/${cidA}/attachments/${aid}/download`)
  assert('正确客户下载 → 200', rOk.status() === 200, 'HTTP ' + rOk.status())
  const rBad = await page.request.get(`${BASE}/api/contacts/${cidB}/attachments/${aid}/download`)
  assert('拿别家客户 cid 下载同一 aid → 404（不是 403，不泄漏 aid 是否存在）',
    rBad.status() === 404, 'HTTP ' + rBad.status())
  const rGhost = await page.request.get(`${BASE}/api/contacts/999999/attachments/${aid}/download`)
  assert('不存在的客户 cid → 404', rGhost.status() === 404, 'HTTP ' + rGhost.status())
  const rListB = await page.request.get(`${BASE}/api/contacts/${cidB}/attachments`)
  const jB = await rListB.json().catch(() => ({}))
  assert('别家客户的附件列表不包含这条', !(jB.items || []).some(x => x.id === aid),
    '共 ' + ((jB.items || []).length) + ' 条')
  // 通用端点（未收口）：仅记录，不算失败 —— 前端已不用它，但端点仍在
  const rGen = await page.request.get(`${BASE}/api/attachments/${aid}/download`)
  note('通用 /api/attachments/{aid}/download 现状', 'HTTP ' + rGen.status() + '（前端已不用，端点仍在）')
} else {
  assert('越权测试前置数据齐全', false, `aid=${aid} cidA=${cidA} cidB=${cidB}`)
}

/* ============ 八、重新打开 ⇒ 附件真落库；删除后清空 ============ */
assert('能重新搜到第一家客户', await openEditByName(NAME_A))
await toOper()
await page.waitForTimeout(1300)
const beforeDel = await page.locator('.ct-attach-list li').count()
assert('重新打开后附件还在（落库不是内存态）', beforeDel === 1, '实际 ' + beforeDel)
await page.locator('.ct-attach-del').first().click()
await page.waitForTimeout(700)
const cfm = page.getByRole('button', { name: /^确认|^确定|^删除$/ }).last()
if (await cfm.count()) { await cfm.click() }
await page.waitForTimeout(2000)
const afterDel = await page.locator('.ct-attach-list li').count()
assert('删除后列表为空', afterDel === 0, '实际 ' + afterDel)

/* ============ 九、页面异常（400 是伪装件被拒的预期响应，排除） ============ */
const realErrs = errs.filter(e => !/status of 4\d\d/.test(e))
assert('页面无未预期 JS 异常', realErrs.length === 0, realErrs.slice(0, 2).join(' | '))

await browser.close()

console.log(out.join('\n'))
console.log('\n' + (fails ? `❌ ${fails} 项未通过` : '✅ 全部通过') + `（${out.length} 项）`)
console.log('测试客户名（用于清理）：', NAME_A, '|', NAME_B)
console.log('cid:', cidA, cidB, 'aid:', aid)
process.exit(fails ? 1 : 0)
