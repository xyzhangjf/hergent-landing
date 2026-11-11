#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v823 守卫：Web 端「非导入量」判据与后端 FORECAST_IMPORT_SCOPE_SQL 同源。

验收目标（预报来源字段解耦 期 3 前置）：
  G1 后端 scope 常量唯一定义，且其 source IN (...) 与前端 WEB_SOURCES 逐项相同
  G2 Forecast.vue 的 curNI 已切到 isNonImportSource，代码里不再有 role 渠道哨兵判据
  G3 helper 导出齐全、相对 import 路径可解析、Forecast.vue 确实 import 了它
  G4 行为矩阵：v819 生产现有 (source, role) 组合新旧判据逐字一致（用户零感知）；
     期 3 目标场景新判据必须正确
  G5 保存差额链路未动 + 相对备份「除约定的 5 段外一字未改」
  G6 反向自证：故意改坏 6 处，每处必须由对应规则抓到（防假绿）
"""
import base64
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / '.workbuddy/stage4/v819-src/erp_db.py'
HELPER = ROOT / 'hergent-cn-v2/src/utils/forecast/sourceScope.js'
VUE = ROOT / 'hergent-cn-v2/src/pages/Forecast.vue'
BAK = ROOT / '.workbuddy/artifacts/v823-forecast-backup/Forecast.vue'
IMPORT_LINE = "import { isNonImportSource } from '../utils/forecast/sourceScope.js'"

# 本次约定允许改动的 6 段：(new_text, old_text)。把 new 换回 old 后应与备份逐字相同。
EDITS = [
    ("""import SelectAllCheckbox from '../components/SelectAllCheckbox.vue'
/* v823：编辑态「非导入量」判据与后端 `FORECAST_IMPORT_SCOPE_SQL` 同源（按 source，不按 role）。
   期 3 起电脑代录行 role 留空，继续用 `'导入'` 哨兵会算错保存差额 ⇒ v741 改数回退事故复活。 */
import { isNonImportSource } from '../utils/forecast/sourceScope.js'
import { FC_ROW_CTX } from '../components/forecast/rowCtx.js'""",
     """import SelectAllCheckbox from '../components/SelectAllCheckbox.vue'
import { FC_ROW_CTX } from '../components/forecast/rowCtx.js'"""),
    ("""    /* v741（易胜玲改数回退）：编辑格显示的是**跨渠道合计**（电脑录入 + 小程序报单等），
       但 save-matrix 只覆盖「电脑端清理范围」内的行（v819 起 = source IN ('web','web_adjust')）——
       小程序报的那部分永远删不掉，刷新后又叠加回来，
       用户改完的合计被抵消 ⇒ "回到改单前"。这里额外记一份「非导入」的来源量，保存时从合计里拆掉，
       只把差额写进电脑端行，刷新后合计 = 差额 + 非导入 = 用户改的值（不动小程序数据，非破坏性）。
       ⚠️ v823：「清理范围」的判据见 utils/forecast/sourceScope.js，与后端常量同源，别在这里另写一份。 */""",
     """    /* v741（易胜玲改数回退）：编辑格显示的是**跨角色合计**（电脑录入'导入' + 小程序'distributor' 等），
       但 save-matrix 只覆盖 '导入' 行 —— 小程序报的那部分永远删不掉，刷新后又叠加回来，
       用户改完的合计被抵消 ⇒ "回到改单前"。这里额外记一份「非导入」的来源量，保存时从合计里拆掉，
       只把差额写进 '导入'，刷新后合计 = 差额 + 非导入 = 用户改的值（不动小程序数据，非破坏性）。 */"""),
    ("""      /* v741：非导入来源（小程序报单等）单独归集 —— 与 srcByPid 同源遍历。
         🔴 必须同时排除「主管调整」：那是**本机制自己的产物**（减单负数行），
            若把它算进「非导入」，下次保存时 差额 = 合计 − (门店自报 + 调整) = 0
            ⇒ 不再写任何行 ⇒ 调整行被 scope 一并清掉 ⇒ 合计跳回门店自报量。
         🔴 v823：判据改为与后端 `FORECAST_IMPORT_SCOPE_SQL`（v819 起 `source IN
            ('web','web_adjust')`）同源 —— 「非导入」= 后端清理范围之外的来源。
            旧判据 `s.role && s.role !== '导入' && s.role !== '主管调整'` 在期 3
            电脑代录行 `role` 留空后必然误判，差额算错即 v741 事故复活。
            无 `source` 的历史行由 `sourceScope.js` 的兼容桥退回旧判据，行为逐字不变。 */
      const curNI = (r.sources || []).filter(isNonImportSource)""",
     """      /* v741：非导入来源（小程序'distributor' 等）单独归集 —— 与 srcByPid 同源遍历。
         🔴 必须同时排除 `主管调整`：那是**本机制自己的产物**（减单负数行），
            若把它算进「非导入」，下次保存时 差额 = 合计 − (门店自报 + 调整) = 0
            ⇒ 不再写任何行 ⇒ 调整行被 scope 一并清掉 ⇒ 合计跳回门店自报量。
            非导入只应包含「门店/仓库自己报的」，即 role 存在且既非导入也非主管调整。 */
      const curNI = (r.sources || []).filter(s => s.role && s.role !== '导入' && s.role !== '主管调整')"""),
    ("""        /* v741：格子显示的是「跨渠道合计」（电脑录入 + 小程序等），而本接口只覆盖
           电脑端清理范围内的行（v819 起按 `source IN ('web','web_adjust')`，见 sourceScope.js）。""",
     """        /* v741：格子显示的是「跨角色合计」（电脑录入 + 小程序等），而本接口只覆盖 '导入' 行。"""),
    ("""       ⇒ 别人改的是小程序报单（v823 起判据 = `source` 不在电脑端清理范围）时
         **不会**误报冲突（保存也动不到它）；""",
     """       ⇒ 别人改的是小程序报单（role≠'导入'）时**不会**误报冲突（保存也动不到它）；"""),
    # v829 同步白名单：v826 A 组清掉 Forecast.vue 一处 title 的实现措辞（「后端唯一实现，
    #   前端不再自算」→「同源」）。这是 v823 之后**合法**的文案清理，不是 v823 夹带改动。
    #   🔴 纪律：守卫不许永久红着（否则所有人学会忽略它）；后续版本若再改此文件须同样留痕。
    #   用三单引号是因为文本以 " 结尾，三双引号会与结束符粘连。
    ('''title="系统补货建议（按件）：与工具栏「补货建议」弹窗同源，点过一次「补货建议」后自动填入"''',
     '''title="系统补货建议（按件）：与工具栏「补货建议」弹窗同一套算法 —— 后端唯一实现，前端不再自算；点过一次「补货建议」后填入"'''),
]

# 行为矩阵：(名称, source, role, 期望「非导入」, 组)
#   prod   = v819 生产回填后实际存在的组合，新旧判据必须逐字一致
#   target = 期 3 目标 / 兼容桥 / 边界场景，只校验新判据
CASES = [
    ('电脑录入·哨兵role',        'web',        '导入',     False, 'prod'),
    ('主管调整·哨兵role',        'web_adjust', '主管调整', False, 'prod'),
    ('小程序·业务员',            'mini',       'sales',    True,  'prod'),
    ('小程序·导购',              'mini',       'guide',    True,  'prod'),
    ('小程序·老板',              'mini',       'boss',     True,  'prod'),
    ('小程序·分销商',            'mini',       'distributor', True, 'prod'),
    ('历史行·无source·哨兵导入',  None,         '导入',     False, 'target'),
    ('历史行·无source·主管调整',  None,         '主管调整', False, 'target'),
    ('历史行·无source·真实角色',  None,         'sales',    True,  'target'),
    ('历史行·无source·空role',    None,         '',         False, 'target'),
    ('期3·电脑代录·空role',       'web',        '',         False, 'target'),
    ('期3·主管调整·空role',       'web_adjust', '',         False, 'target'),
    ('期3·电脑代录·带真实角色',   'web',        'sales',    False, 'target'),
    ('期3·小程序·空role',         'mini',       '',         True,  'target'),
    ('未知source·视为范围外',     'wechat',     'sales',    True,  'target'),
    ('空串source·走兼容桥',       '',           'sales',    True,  'target'),
    ('前后空格·web',              ' web ',      'sales',    False, 'target'),
    ('null source·空role',        None,         None,       False, 'target'),
]


def read(p):
    return Path(p).read_text(encoding='utf-8')


def g1(backend, helper):
    errs = []
    defs = re.findall(r'^FORECAST_IMPORT_SCOPE_SQL\s*=\s*"([^"]*)"', backend, re.M)
    if len(defs) != 1:
        return ['G1 后端 scope 常量定义数应为 1，实测 %d（v817 曾定义两次导致守卫假绿）' % len(defs)]
    m = re.search(r"source\s+IN\s*\(([^)]*)\)", defs[0], re.I)
    vals = sorted(set(re.findall(r"['\"]([^'\"]+)['\"]", m.group(1)))) if m else []
    hm = re.search(r'export const WEB_SOURCES\s*=\s*\[([^\]]*)\]', helper)
    hvals = sorted(set(re.findall(r"['\"]([^'\"]+)['\"]", hm.group(1)))) if hm else []
    if not vals or not hvals or vals != hvals:
        errs.append('G1 后端 source IN 取值 %s 与前端 WEB_SOURCES %s 不一致' % (vals, hvals))
    if 'source IN' not in defs[0]:
        errs.append('G1 后端 scope 仍不是 source 判据（期 2 未上线？）')
    return errs


def code_lines(text):
    """逐行剥掉 /* */ 块注释（含跨行）、HTML <!-- --> 与 // 行注释，返回 (行号, 纯代码)。
    🔴 不能只按「行首是不是 *」判 —— 本项目大量多行注释的中间行是中文说明开头，
       首版守卫把注释里引用的旧判据当成代码，正式运行直接误报。"""
    in_block = in_html = False
    out = []
    for i, raw in enumerate(text.splitlines(), 1):
        s = raw
        if in_block:
            if '*/' not in s:
                continue
            s = s.split('*/', 1)[1]
            in_block = False
        if in_html:
            if '-->' not in s:
                continue
            s = s.split('-->', 1)[1]
            in_html = False
        while '/*' in s:
            head, rest = s.split('/*', 1)
            if '*/' in rest:
                s = head + rest.split('*/', 1)[1]
            else:
                s, in_block = head, True
                break
        while '<!--' in s:
            head, rest = s.split('<!--', 1)
            if '-->' in rest:
                s = head + rest.split('-->', 1)[1]
            else:
                s, in_html = head, True
                break
        s = re.sub(r'//.*$', '', s)
        out.append((i, s))
    return out


def g2(vue):
    errs = []
    cur = [l.strip() for l in vue.splitlines() if 'const curNI' in l]
    if len(cur) != 1:
        errs.append('G2 curNI 赋值行数应为 1，实测 %d' % len(cur))
    elif 'filter(isNonImportSource)' not in cur[0]:
        errs.append('G2 curNI 未使用 isNonImportSource：%s' % cur[0])
    for i, line in code_lines(vue):
        s = line.strip()
        if ("!== '导入'" in s or "!= '导入'" in s or "=== '导入'" in s) and 's.role' in s:
            errs.append('G2 第 %d 行仍有 role 渠道哨兵判据：%s' % (i, s[:90]))
    return errs


def g3(vue, helper):
    errs = []
    for name in ('export const WEB_SOURCES', 'export function isWebSourceRow',
                 'export function isNonImportSource'):
        if name not in helper:
            errs.append('G3 helper 缺导出：%s' % name)
    if IMPORT_LINE not in vue:
        errs.append('G3 Forecast.vue 缺 import 语句')
    resolved = (VUE.parent / '../utils/forecast/sourceScope.js').resolve()
    if not resolved.exists():
        errs.append('G3 import 相对路径解析不到文件：%s' % resolved)
    return errs


def g4(helper):
    """用 Node 直接跑 helper 源码（data URL import，绕开 .js 的 CJS 解析），比对新旧判据。"""
    errs = []
    b64 = base64.b64encode(helper.encode('utf-8')).decode('ascii')
    cases = [{'name': n, 'source': s, 'role': r, 'want': w, 'group': g}
             for n, s, r, w, g in CASES]
    script = """import { isWebSourceRow, isNonImportSource, WEB_SOURCES } from 'data:text/javascript;base64,%s'
const oldNI = s => !!(s && s.role && s.role !== '导入' && s.role !== '主管调整')
const cases = %s
const rows = cases.map(c => {
  const s = { source: c.source, role: c.role }
  return { ...c, now: isNonImportSource(s), old: oldNI(s), web: isWebSourceRow(s) }
})
console.log(JSON.stringify({ webSources: WEB_SOURCES, rows }))
""" % (b64, json.dumps(cases, ensure_ascii=False))
    with tempfile.NamedTemporaryFile('w', suffix='.mjs', encoding='utf-8', delete=False) as f:
        f.write(script)
        tmp = f.name
    try:
        p = subprocess.run(['node', tmp], capture_output=True, text=True, timeout=30)
        if p.returncode != 0:
            return ['G4 Node 行为矩阵执行失败：%s' % p.stderr.strip()[:300]]
        data = json.loads(p.stdout.strip().splitlines()[-1])
    finally:
        Path(tmp).unlink(missing_ok=True)
    for row in data['rows']:
        if row['now'] != row['want']:
            errs.append('G4 [%s] 期望非导入=%s 实测=%s' % (row['name'], row['want'], row['now']))
        if row['group'] == 'prod' and row['now'] != row['old']:
            errs.append('G4 [%s] 生产现有组合行为变化：旧=%s 新=%s（用户零感知要求）'
                        % (row['name'], row['old'], row['now']))
        if row['web'] != (not row['now']):
            errs.append('G4 [%s] isWebSourceRow 与 isNonImportSource 不互补' % row['name'])
    if sorted(data['webSources']) != ['web', 'web_adjust']:
        errs.append('G4 WEB_SOURCES 运行时值异常：%s' % data['webSources'])
    return errs


def g5(vue, before, scope_check=True):
    errs = []
    # curNI 那行由 G2 单独守；这里只守「归集」与「差额」两步，避免规则职责重叠
    for key in ('nonImportQtyByUnit[name] = (nonImportQtyByUnit[name] || 0) + (s.qty || 0)',
                'out[k] = (Number(q[k]) || 0) - (Number(ni[k]) || 0)'):
        if key not in vue:
            errs.append('G5 保存差额链路关键语句丢失：%s' % key)
    if not scope_check:
        return errs
    # 改动范围白名单：把约定的 5 段 new_text 换回 old_text 后，必须与改前备份逐字节相同。
    # 自证样本会故意改 VUE，故那一轮关闭本项（另用专门样本单独验证它能抓到漂移）。
    restored = vue
    for new, old in EDITS:
        if new not in restored:
            errs.append('G5 约定改动段未找到（改了别处或改法已漂移）：%s…' % new[:60])
            continue
        restored = restored.replace(new, old, 1)
    if restored != before:
        errs.append('G5 除约定的 %d 段外，Forecast.vue 还有其它改动' % len(EDITS))
    return errs


def run(backend, helper, vue, before, label='正式', scope_check=True):
    rules = {
        'G1': g1(backend, helper),
        'G2': g2(vue),
        'G3': g3(vue, helper),
        'G4': g4(helper),
        'G5': g5(vue, before, scope_check),
    }
    bad = {k: v for k, v in rules.items() if v}
    if bad:
        print('[%s] ❌ %d 条规则不通过' % (label, len(bad)))
        for k, v in bad.items():
            for e in v:
                print('   - ' + e)
        return bad
    print('[%s] ✅ G1~G5 全绿｜后端/前端取值同源 · 旧判据清零 · %d 例行为矩阵 · 差额链路零改动'
          % (label, len(CASES)))
    return {}


def selftest(backend, helper, vue, before):
    """故意改坏 6 处；每处必须命中「期望规则集合」，多报/漏报都算守卫无效。
    期望集合允许合理联动（如漏一个取值会同时被取值比对 G1 与行为矩阵 G4 抓到），
    但绝不允许某个样本靠无关规则的噪声蒙混过关。"""
    cases = [
        ('后端 scope 改取值',     {'G1'}, backend.replace("source IN ('web','web_adjust')",
                                                         "source IN ('web')", 1), helper, vue, False),
        ('前端漏一个取值',       {'G1', 'G4'}, backend,
         helper.replace("['web', 'web_adjust']", "['web']", 1), vue, False),
        ('curNI 改回旧判据',     {'G2'}, backend, helper,
         vue.replace('filter(isNonImportSource)',
                     "filter(s => s.role && s.role !== '导入')", 1), False),
        ('删掉 import',          {'G3'}, backend, helper,
         vue.replace(IMPORT_LINE + '\n', '', 1), False),
        ('helper 把 mini 也当 web', {'G1', 'G4'}, backend,
         helper.replace("['web', 'web_adjust']", "['web', 'web_adjust', 'mini']", 1), vue, False),
        ('额外改一处业务代码',   {'G5'}, backend, helper,
         vue.replace('const srcByPid = {}', 'const srcByPid = {}\n    const _oops = 1', 1), True),
    ]
    caught = 0
    for name, expect, b, h, v, scope_check in cases:
        bad = run(b, h, v, before, label='自证·' + name, scope_check=scope_check)
        got = set(bad)
        if got == expect:
            caught += 1
            print('   ✅ 抓到：%s（%s）' % (name, '+'.join(sorted(got))))
        else:
            print('   ❌ 自证不合格：%s 期望 %s，实际 %s' % (name, sorted(expect), sorted(got)))
    print('反向自证：%d/%d 个样本命中对应规则集合' % (caught, len(cases)))
    return caught == len(cases)


if __name__ == '__main__':
    for p in (BACKEND, HELPER, VUE, BAK):
        if not p.exists():
            print('❌ 缺文件：%s' % p)
            sys.exit(2)
    b_, h_, v_, before_ = read(BACKEND), read(HELPER), read(VUE), read(BAK)
    ok = not run(b_, h_, v_, before_)
    if '--selftest' in sys.argv:
        print()
        if not selftest(b_, h_, v_, before_):
            print('❌ 守卫本身无效，禁止发版')
            sys.exit(2)
    sys.exit(0 if ok else 1)
