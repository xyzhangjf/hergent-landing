/* v634 单测：从 SFC 源码里抽真实函数执行（不复制粘贴逻辑，避免测的是副本） */
import fs from 'node:fs'

const SFC = '/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/src/components/CopilotDrawer.vue'
const src = fs.readFileSync(SFC, 'utf8')

const start = src.indexOf('const _dnCache = new Map()')
const endMark = '_dnCache.set(src, v)\n  return v\n}'
const end = src.indexOf(endMark)
if (start < 0 || end < 0) { console.log('FAIL 抽不到函数段', start, end); process.exit(1) }
const code = src.slice(start, end + endMark.length)

const mod = new Function(code + '\nreturn { docNoteView, _docName, _decodePct, _decodeUnder }')()
const { docNoteView, _docName } = mod

const CASE_BIN = `[The user sent a document: '9_E6_9C_88_E9_94_80_E5_94_AE_E7_BB_93_E7_AE_97_E6_98_8E_E7_BB_86_.xlsx'. It is saved at: /opt/hermes-tenants/hergent_t1/cache/documents/doc_c40ca93e97e6_9%E6%9C%88%E9%94%80%E5%94%AE%E7%BB%93%E7%AE%97%E6%98%8E%E7%BB%86+.xlsx. Its text is not inlined here (it's a binary format such as PDF or DOCX). To read it, extract the document's text yourself — for example with the terminal tool or the ocr-and-documents skill — before answering, instead of asking the user to paste the contents.]`
const CASE_2 = `[The user sent a document: '2026_E5_B9_B49_E6_9C_88_E5_B7_A5_E8_B5_84_E8_A1_A8.xlsx'. It is saved at: /opt/hermes-tenants/hergent_t1/cache/documents/doc_7a74528acb47_2026%E5%B9%B49%E6%9C%88%E5%B7%A5%E8%B5%84%E8%A1%A8.xlsx. Its text is not inlined here (it's a binary format such as PDF or DOCX). To read it, extract the document's text yourself — before answering, instead of asking the user to paste the contents.]`
const CASE_CN = `【附件：9月销售结算明细.xlsx（120 行）】（已上传，AI 已读取全量数据）\n\n我的问题：算一下工资`
const CASE_PLAIN = `这个月的工资算一下`

let pass = 0, fail = 0
function chk(label, got, want) {
  const ok = got === want
  console.log(`${ok ? '✅ PASS' : '🔴 FAIL'}  ${label}\n      got  = ${JSON.stringify(got)}${ok ? '' : `\n      want = ${JSON.stringify(want)}`}`)
  ok ? pass++ : fail++
}

// ① 二进制文档注 → 中文名 + 正文为空
const r1 = docNoteView(CASE_BIN)
chk('二进制文档注归一为中文名', r1.docs[0] && r1.docs[0].name, '9月销售结算明细 .xlsx')
chk('剥掉注后正文为空', r1.text, '')

// ② 第二份（名字里带年份数字紧邻编码）
const r2 = docNoteView(CASE_2)
chk('第二份文档名', r2.docs[0] && r2.docs[0].name, '2026年9月工资表.xlsx')

// ③ 前端自己拼的中文【附件：】**不能被吃掉**（那是给人看的）
const r3 = docNoteView(CASE_CN)
chk('中文附件提示原样保留', r3.text, CASE_CN)
chk('中文附件不产生 chip', r3.docs.length, 0)

// ④ 普通文本零副作用
const r4 = docNoteView(CASE_PLAIN)
chk('普通文本原样', r4.text, CASE_PLAIN)
chk('普通文本无 chip', r4.docs.length, 0)

// ⑤ 注 + 人话混排：正文只留人话
const r5 = docNoteView(CASE_BIN + '\n\n帮我算一下工资')
chk('注+人话 → 正文只留人话', r5.text, '帮我算一下工资')
chk('注+人话 → 仍有 1 个 chip', r5.docs.length, 1)

// ⑥ 一次两份文档
const r6 = docNoteView(CASE_BIN + '\n' + CASE_2)
chk('一次两份 → 2 个 chip', r6.docs.length, 2)

// ⑦ path 缺失时退 display_name（下划线字节解码）——兜底路径，只求「不是乱码」。
//    ⚠️ 已知局限：`_` 既当字节分隔符又当空格，这条路径会丢掉原来的空格
//    （上例末尾那个 `_` 表示空格，解码不出来）。真实数据里 agent_path 一定存在，
//    所以优先走 path、不触发这里；兜底只保「能读出中文」。
chk('path 缺失退 display_name', _docName('9_E6_9C_88_E9_94_80_.xlsx', ''), '9月销.xlsx')

// ⑧ 空内容
chk('空内容', docNoteView('').text, '')

console.log(`\n===== ${fail === 0 ? 'ALL PASS' : 'HAS FAIL'} : ${pass} pass / ${fail} fail =====`)
process.exit(fail === 0 ? 0 : 1)
