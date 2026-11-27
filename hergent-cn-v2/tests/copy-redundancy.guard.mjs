#!/usr/bin/env node
/**
 * copy-redundancy.guard.mjs —— 前端「冗余文案」清理守卫（A 档全做后，用户追加「B 和 C 都做了」）
 *
 * 用户先要求「全站逐页检查冗余文案，列清单，本轮不动代码」，看到清单后拍板「A」，
 * 又追加「把 B 和 C 都做了」。三档判据写死如下，缺一条就还会复发：
 *   B 组「过长/暴露公式与实现」：公式摊给老板、同源/快照/解耦等开发口吻、啰嗦举例一律收紧
 *   C 组「空态/页脚免责套话」：变量名与开发流程、排期、多余安抚不上界面，老板只需知道「暂无数据」
 *   R 组「重复」：同一信息在同一页相邻两处说两遍
 *     R1 品牌筛选：按钮 title 只说「要不要点」，弹层 bp-tip 才说完整口径（悬停/点开各司其职）
 *     R2 AuditPanel：「AI 不下单」只在确认按钮上说一次，toast 只报结果
 *     R3 ReminderConfig：「保存后立即生效」只在底部说一次（那句还带「已发出不撤回」的限定）
 *     R4 BidRadar：抓取时间只在副标题说一次，角标/空态不再重复
 *     R5 AllocPanel：输入框 title 只说「怎么填」，「减单不分摊」原理交给上方正文
 *   K 组「黑话」：给不懂英文的业务人看，英文缩写/技术口吻一律展开成中文
 *     SKU→商品、MOQ→起订量、BV 去掉、system prompt→给团队定的规矩、
 *     LLM/tracing→模型调用全程记录、24h→近24小时、JSON→文件、
 *     webhook→通知地址、AppKey/AppSecret 服务端环境变量→交给技术配置
 *
 * 🔴 本守卫带坏样本自证（HG_SRC_ROOT 指向变异副本必须判红），否则「全绿」只是恒真。
 *
 * 用法：node tests/copy-redundancy.guard.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = process.env.HG_SRC_ROOT
  ? path.resolve(process.env.HG_SRC_ROOT)              // 坏样本：HG_SRC_ROOT 指向「含 src/ 子目录」的根
  : path.resolve(HERE, '..')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')

let failed = 0
function ok(cond, msg) {
  if (cond) console.log('  ✅ ' + msg)
  else { console.error('  ❌ ' + msg); failed++ }
}
// 开发者注释不渲染给用户 —— 三类都要去：HTML 注释、JS 块注释、JS 行注释
// （Forecast.vue 里 SKU/MOQ 的残留很多在 // 与 /* */ 注释里，不去会误判成用户可见）
const noCmt = (s) => s
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1')
const forecast = noCmt(read('src/pages/Forecast.vue'))
const audit = noCmt(read('src/components/forecast/AuditPanel.vue'))
const reminder = noCmt(read('src/components/forecast/ReminderConfig.vue'))
const alloc = noCmt(read('src/components/forecast/AllocPanel.vue'))
const bid = noCmt(read('src/pages/BidRadar.vue'))
const rebate = noCmt(read('src/pages/Rebate.vue'))
const role = noCmt(read('src/pages/RoleManage.vue'))
const aiops = noCmt(read('src/pages/AiOps.vue'))
const cron = noCmt(read('src/pages/CronJobs.vue'))
const connect = noCmt(read('src/pages/ConnectCenter.vue'))
// B/C 档涉及的文件
const lossAcc = noCmt(read('src/pages/LossAccounting.vue'))
const productTarget = noCmt(read('src/pages/ProductTarget.vue'))
const priceChannels = noCmt(read('src/pages/PriceChannels.vue'))
const reportMapping = noCmt(read('src/pages/ReportMapping.vue'))
const reportUnavailable = noCmt(read('src/components/ReportUnavailable.vue'))
const placeholder = noCmt(read('src/pages/Placeholder.vue'))
const dataLedger = noCmt(read('src/components/DataLedger.vue'))
const payroll = noCmt(read('src/pages/PayrollWorkflow.vue'))
const lossFlow = noCmt(read('src/pages/LossWorkflow.vue'))

console.log('\n── R 组：重复文案 ──────────────────────────────────────────')
ok((forecast.match(/title="按品牌（供货方）筛选报单，可多选"/g) || []).length === 2,
  'R1a 品牌按钮 title 收紧成「可多选」（两态各一处，共 2）')
ok(!/按品牌（供货方）筛选报单：表格只显示这些品牌/.test(forecast),
  'R1b 品牌按钮 title 不许再把弹层那套完整口径搬上来')
ok((forecast.match(/只勾选要报单的品牌：表格将只显示这些品牌/g) || []).length === 2,
  'R1c 完整口径只在弹层 bp-tip 留一份（两态各一处，供点开后阅读）')
ok(!/已定稿 \$\{r\.adopted \|\| 0\} 个商品（AI 只建议/.test(audit) && !/个 SKU（AI 只建议，不自动下单）/.test(audit),
  'R2a toast 只报结果，「AI 不下单」不许在 toast 再说一遍')
ok(/确认定稿（人点生效，AI 不下单）/.test(audit),
  'R2b 「AI 不下单」保留在确认按钮上（决策点只说一次）')
ok(/subtitle="谁、什么时候、用什么方式催销售报单 —— 你说了算"/.test(reminder) &&
   !/你说了算，保存后立即生效/.test(reminder),
  'R3 「立即生效」副标题里删掉，只在底部保留（底部还带「已发出不撤回」）')
ok(/保存后立即对后续所有期次生效；已发出的提醒不会撤回/.test(reminder),
  'R3b 底部那句更完整的限定仍在')
ok(!/数据每日 07:10 自动更新/.test(bid),
  'R4a 「每日07:10」只在副标题说一次，角标与搜索空态都不许重复')
ok(/最新公告 \{\{ maxDate \|\| '—' \}\}/.test(bid),
  'R4b 角标只留「最新公告日期」这个独有信息')
ok(/减单的填法见上方说明/.test(alloc) &&
   !/减单不分摊 —— 减单减的是向厂家订的量/.test(alloc),
  'R5 输入框 title 只说怎么填，减单原理不重复（引用上方正文）')

console.log('\n── K 组：英文黑话与技术口吻 ────────────────────────────────')
const userText = [forecast, audit, rebate, role, aiops, cron, connect].join('\n')
ok(!/\bSKU\b/.test(userText),
  'K1 SKU 全展开成「商品」（预报/审核台/返利/雷达，模板与推送文案）')
ok(!/\bMOQ\b/.test(userText) && /最小起订量/.test(forecast),
  'K2 MOQ → 最小起订量')
ok(!/\(BV\)/.test(rebate), 'K3 未结算余额去掉英文缩写 BV')
ok(!/system prompt/.test(role) && /给团队定的规矩/.test(role),
  'K4 system prompt → 给团队定的规矩')
ok(!/\bLLM\b|tracing|24h/.test(aiops) && /模型调用全程记录/.test(aiops) && /近24小时/.test(aiops),
  'K5 LLM/tracing/24h → 模型调用全程记录 / 近24小时')
ok(!/当 JSON 备份/.test(aiops) && /当文件备份/.test(aiops),
  'K6 JSON 备份 → 文件备份')
ok(!/机器人 webhook|webhook 地址/.test(cron) && /通知地址/.test(cron),
  'K7 webhook → 通知地址（两处：说明 + 输入框占位）')
ok(!/服务端环境变量|AppKey \/ AppSecret|AppID \/ AppSecret 配置/.test(connect),
  'K8 授权弹窗去掉「服务端环境变量」，改成密钥交技术配置（步骤不断）')
ok(/密钥交给技术配置好后/.test(connect),
  'K8b 授权步骤仍完整：创建应用 → 回调地址 → 密钥配置 → 点授权')
ok(!/拿到 QQ 机器人的 AppID 和 AppSecret 后/.test(connect) && /应用编号和密钥/.test(connect),
  'K9 QQ 引导中文在前（平台原词只括注一次，便于在外部页面找到字段）')

console.log('\n── B 组：过长 / 暴露公式与实现 ──────────────────────────────')
ok(/复制屏幕上的报单复制/.test(forecast) === false && /把屏幕上的报单复制成可粘贴 Excel 的表格，空格留空、行序与屏幕一致/.test(forecast) &&
   !/只含报单对象列（第一个 → 最后一个）/.test(forecast),
  'B1 复制整表 title 收紧，50 字三条件不再塞进悬停框')
ok(/有报单 = 最终下单\(箱\)有数量；复制顺序与屏幕一致/.test(forecast) &&
   !/搜索 \/ 列筛选 \/ 「仅显示有报单」也计入/.test(forecast),
  'B2 复制弹层判定口径压成一句（筛选说明上行已覆盖，不再重复）')
ok(/系统补货建议（按件）：点工具栏「补货建议」后自动填入/.test(forecast) &&
   !/弹窗同源/.test(forecast),
  'B3 建议列 title 去「同源」技术口吻')
ok(/填「元\/箱」；留空自动用上一期填过的价/.test(forecast) &&
   !/同源/.test(forecast.match(/title="填「元\/箱」[^"]*"/)?.[0] || '') &&
   !/\*\*/.test(forecast.match(/title="填「元\/箱」[^"]*"/)?.[0] || ''),
  'B4 单价 title 收紧且无 markdown ** 残留')
ok(/所有金额按同一口径折算，临期销售也一样/.test(lossAcc) && !/分子里不允许混两种币值/.test(lossAcc),
  'B5 货损悬浮提示去「分子」公式口吻')
ok(/货损金额 ÷ 公司销售额（明细点「展开构成」）/.test(lossAcc) &&
   !/分子 = ①门店退货/.test(lossAcc) && !/分母 = 公司销售金额/.test(lossAcc),
  'B6 公司表头公式收成白话，明细交「展开构成」')
ok(/合计只加金额、不含率（各率分母不同，不能相加）。/.test(lossAcc) &&
   !/并列核对关系，不是替代/.test(lossAcc),
  'B7 表尾 title 压成一句')
ok(/货损率按月核算、可每天更新；每次保存会重算本月结果。/.test(lossAcc) &&
   !/写一份当月账快照与当日趋势点/.test(lossAcc),
  'B8 保存说明去「快照/趋势点」存储实现')
ok(/均单剩余\(箱\)：按剩下的期次，把还没完成的目标平均到每期/.test(productTarget) &&
   !/均单剩余\(箱\) = \(月目标 − 已达成\) ÷ 剩余可报期次/.test(productTarget),
  'B9 目标口径条公式改白话')
ok(/每家对接的系统不一样，所以系统/.test(priceChannels) && !/有人只做永辉，有人做永辉＋沃尔玛＋美联/.test(priceChannels),
  'B10 渠道说明删啰嗦举例')
ok(/在此填报实际达成与实际返利 · 支持人工录入 \/ Excel 导入 \/ AI 自动回填/.test(rebate) &&
   !/实际返利供仪表盘「全年月度达成」返利柱使用/.test(rebate),
  'B11 返利副标题删数据流向内部说明')
ok(/简称就是报单汇总表的列头文字，系统按它来对应列。/.test(reportMapping) && !/与全称解耦/.test(reportMapping),
  'B12 报单配置去「解耦」开发术语')

console.log('\n── C 组：空态 / 页脚免责套话 ────────────────────────────────')
ok(/这块业务有数据后，这里会自动出数。/.test(reportUnavailable) &&
   !/报表页已正式落地并纳入权限门禁/.test(reportUnavailable) && !/无需再次开发/.test(reportUnavailable),
  'C1 报表空态免责套话收成一句')
ok(/「\{\{ area \}\}」这块的能力正在建设中，会按批次陆续开放。/.test(placeholder) &&
   !/对齐舟谱的侧栏形态/.test(placeholder) && !/PLACEHOLDER_PAGES/.test(placeholder),
  'C2a 占位页去对齐舟谱/URL 实现与代码变量名')
ok(/这一页暂时没有业务数据。/.test(placeholder) && !/表里移出并换成真实页面/.test(placeholder),
  'C2b 占位页页脚去开发流程')
ok(/读不到就如实提示，不会当成 0/.test(dataLedger) && !/读不到就是读不到 —— 不会显示成 0/.test(dataLedger),
  'C3a 台账错误态收紧')
ok(/「条数」是从后台真实数据里数出来的，不是上传次数。/.test(dataLedger) &&
   !/只在本组件这一处定义 —— 换口径改这里即可/.test(dataLedger),
  'C3b 台账页脚去运维口吻')
ok(!/没有技术参数，只有你熟悉的业务问题/.test(payroll) && /员工档案里写了工资的，优先用档案/.test(payroll),
  'C4a 工资流程去多余安抚')
ok(!/这里没有技术参数，只有你熟悉的业务问题/.test(lossFlow) && /每个客户算法不同，改这 5 项就行。/.test(lossFlow),
  'C4b 货损流程去多余安抚')
ok(/本周期以「确认定稿」为准。/.test(audit) && !/逐单审批为历史流程，仅用于追溯/.test(audit),
  'C5 审核台去废弃流程解释')
ok(/逐人实报（谁报了多少）需要先为员工维护别名，/.test(productTarget) &&
   !/在下一批上线 —— 它依赖员工与报单门店的别名对应关系/.test(productTarget),
  'C6 目标空态去排期与实现')

console.log(failed ? `\n  ❌ ${failed} 项未通过` : '\n  ✅ 全部通过')
process.exit(failed ? 1 : 0)
