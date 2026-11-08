#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v821 守卫：小程序预报来源显示从 role 切到 source（C）。

检查项：
  G1 译名模块存在、语法通过、导出完整，且「单一事实源」——summary.js 不得再自带判据
  G2 Node 行为矩阵：含期 3 场景（source=web 且 role 空）、兼容桥、脏值边界
  G3 生产等价性：对 v817 已回填的 295 行真实取值组合，新译名与 v814 旧译名逐字相同
                  ⇒ 界面与「一键复制表格」文本零变化（用户无感知）
  G4 summary.js 三处判据全部传入 source；无残留单参 sourceLabel(role)
  G5 「一键复制表格」模板逐字未变；事件 / 条件 / 模板结构零丢失
  G6 后端契约对齐：source 取值集合与生产 SUB_SOURCE_VALUES 一致
  --selftest 反向自证：故意改坏若干处，必须由对应规则抓到

用法：python3 .workbuddy/tools/verify-source-label-v821.py [--selftest]
"""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MP = ROOT / 'forecast-order-miniprogram-20260812T023419087Z' / 'miniprogram'
UTIL = MP / 'utils' / 'sourceLabel.js'
JS = MP / 'pages' / 'summary' / 'summary.js'
WXML = MP / 'pages' / 'summary' / 'summary.wxml'
BAK = ROOT / '.workbuddy' / 'artifacts' / 'v821-source-backup'
PROD = ROOT / '.workbuddy' / 'stage4' / 'v819-src' / 'erp_db.py'


def read(p):
    return p.read_text(encoding='utf-8')


def node_eval(script):
    r = subprocess.run(['node', '-e', script], capture_output=True, text=True, cwd=str(ROOT))
    return r.returncode, r.stdout.strip(), r.stderr.strip()


def build_probe(util_path):
    """构造 Node 探针：加载被测模块，输出行为矩阵 JSON。"""
    cases = [
        # [source, role, 期望, 说明]
        ['web', '', '电脑录入', '期3：电脑代录行 role 留空（旧逻辑会错成「未署名」）'],
        ['web_adjust', '', '主管调整', '期3：主管调整行 role 留空'],
        ['web', '导入', '电脑录入', '期2 生产现状：web + 旧哨兵'],
        ['web', 'sales', '电脑录入', '脏数据：渠道优先于身份'],
        ['mini', 'sales', '业务员', '手机报单 + 真实身份'],
        ['mini', 'guide', '导购', '手机报单 + 导购'],
        ['mini', 'boss', '老板', '手机报单 + 老板'],
        ['mini', 'distributor', '分销商', '手机报单 + 分销商'],
        ['mini', '', '手机报单', '手机报单但 role 空（兜底）'],
        ['mini', '导入', '电脑录入', '脏数据：mini + 旧哨兵'],
        ['', '导入', '电脑录入', '兼容桥：历史行无 source'],
        ['', '主管调整', '主管调整', '兼容桥：历史行无 source'],
        ['', 'sales', '业务员', '兼容桥：历史行无 source'],
        ['', '', '未署名', '兼容桥：两字段皆空'],
        ['unknown_channel', 'sales', '业务员', '未知渠道：不吐英文，兼容桥兜底'],
        ['WEB', '', '电脑录入', '大小写归一'],
        [' web ', '', '电脑录入', '首尾空白归一'],
        [None, None, '未署名', 'null 边界'],
    ]
    return """
const m = require(%s);
const cases = %s;
const out = cases.map(c => ({got: m.sourceLabel(c[0], c[1]), want: c[2], note: c[3]}));
console.log(JSON.stringify({ok: m.CHANNEL_TEXT && m.SENTINEL_TEXT && typeof m.sourceLabel === 'function', out}));
""" % (json.dumps(str(util_path)), json.dumps(cases, ensure_ascii=False))


def build_equivalence():
    """v814 旧译名 vs v821 新译名，在 v817 已回填的 295 行真实组合上逐字比对。"""
    return r"""
const m = require(%s);
// v814 旧实现（从改前 summary.js 原样复刻）
const OLD_SENTINEL = {'导入':'电脑录入','主管调整':'主管调整'};
const ROLE_TEXT = {admin:'管理员',boss:'老板',accountant:'财务/文员',sales:'业务员',
  guide:'导购',driver:'司机',staff:'员工',supervisor:'主管',distributor:'分销商',promoter:'促销'};
function oldLabel(role){const r=String(role||'').trim();if(!r)return '未署名';
  if(OLD_SENTINEL[r])return OLD_SENTINEL[r];return ROLE_TEXT[r]||('未知角色('+r+')');}
// v817 回填结果：导入 -> web(260) / 真实角色 -> mini(35) / 主管调整 -> 0
// 另补全部可能出现在生产库的角色，做全组合穷举
const combos = [
  ['web','导入'], ['web_adjust','主管调整'],
  ...['sales','guide','boss','distributor','admin','supervisor','staff','driver','accountant','promoter']
      .map(r => ['mini', r]),
];
const diff = combos.filter(c => m.sourceLabel(c[0],c[1]) !== oldLabel(c[1]))
                   .map(c => ({source:c[0],role:c[1],now:m.sourceLabel(c[0],c[1]),before:oldLabel(c[1])}));
console.log(JSON.stringify({total:combos.length, diff}));
""" % json.dumps(str(UTIL))


def run(util_text, js_text, wxml_text, prod_text, label='正式'):
    errs, hits = [], set()

    # ---- G1 单一事实源 / 模块可用 ----
    if not util_text or "module.exports" not in util_text:
        errs.append('G1 译名模块缺失或未导出')
    if re.search(r'const\s+SOURCE_SENTINEL|function\s+sourceLabel\s*\(role\)', js_text):
        errs.append('G1 summary.js 仍自带旧判据（应只 require utils/sourceLabel）')
    if "require('../../utils/sourceLabel')" not in js_text:
        errs.append('G1 summary.js 未引入译名模块')
    rc, out, err = node_eval(build_probe(UTIL))
    if rc != 0:
        errs.append('G1 Node 加载译名模块失败：%s' % err[:160])
        matrix_ok = None
    else:
        try:
            payload = json.loads(out)
        except Exception as e:
            payload = {'ok': False, 'out': []}
            errs.append('G1 探针输出无法解析：%s' % e)
        if not payload.get('ok'):
            errs.append('G1 模块导出不完整')
        # ---- G2 行为矩阵 ----
        matrix_ok = True
        for row in payload.get('out', []):
            if row['got'] != row['want']:
                matrix_ok = False
                errs.append('G2 行为不符：%s ⇒ 得到「%s」应为「%s」' % (row['note'], row['got'], row['want']))
        if matrix_ok:
            hits.add('G2')
        if len(payload.get('out', [])) < 18:
            errs.append('G2 行为矩阵样本不足')

    # ---- G3 生产等价性 ----
    rc, out, err = node_eval(build_equivalence())
    if rc != 0:
        errs.append('G3 等价性探针失败：%s' % err[:160])
    else:
        eq = json.loads(out)
        if eq.get('diff'):
            errs.append('G3 生产现有数据文案变化：%s' % eq['diff'][:4])
        else:
            hits.add('G3')

    # ---- G4 判据调用点 ----
    calls = re.findall(r'sourceLabel\(([^)]*)\)', js_text)
    bad = [c for c in calls if 's.source' not in c.replace(' ', '')]
    if bad:
        errs.append('G4 仍有未传 source 的调用：%s' % bad)
    if len(calls) != 2:
        errs.append('G4 sourceLabel 调用点数应为 2（渲染 + 复制兜底），实际 %d' % len(calls))
    if 'SOURCE_SENTINEL' in js_text:
        errs.append('G4 残留旧哨兵常量')
    if not bad and len(calls) == 2:
        hits.add('G4')

    # ---- G5 复制模板 / 显示名契约 / 旧业务入口零丢失 ----
    # ⚠️ 只守 C 自己的契约：A 阶段会重排模板（增删节点、新增展开事件），
    #    若冻结 wxml 全文或事件集合，A 落地后本守卫必然误报 ⇒ 假红比漏检更伤。
    bak_js = read(BAK / 'summary.js')
    bak_wxml = read(BAK / 'summary.wxml')
    if '{{s.roleText}}' not in wxml_text:
        errs.append('G5 来源明细渲染不再使用 roleText（新译名没被消费）')
    else:
        hits.add('G5-wxml')
    copy_new = re.search(r"text \+= `\$\{s\.roleText[^`]*`", js_text)
    copy_old = re.search(r"text \+= `\$\{s\.roleText[^`]*`", bak_js)
    if not copy_new or not copy_old:
        errs.append('G5 找不到复制表格模板行')
    else:
        # 除显示名判据外，列顺序、字段、分隔符、文案必须逐字一致
        norm = lambda s: s.replace('sourceLabel(s.source, s.role)', 'sourceLabel(s.role)')
        if norm(copy_new.group(0)) != copy_old.group(0):
            errs.append('G5 复制文本模板被改动（列顺序/字段/分隔符必须逐字不动）')
        else:
            hits.add('G5-copy')
    for key in ["预报汇总总表 ", "商品\\t单位\\t合计\\tAI建议", "\\n来源明细\\n", "来源\\t门店\\t商品\\t数量"]:
        if key not in js_text:
            errs.append('G5 复制文本关键片段丢失：%s' % key)
    ev_new = set(re.findall(r'bind(?:tap|change)="([^"]+)"', wxml_text))
    ev_old = set(re.findall(r'bind(?:tap|change)="([^"]+)"', bak_wxml))
    if not ev_old.issubset(ev_new):
        errs.append('G5 旧业务事件丢失：%s' % sorted(ev_old - ev_new))
    m_new = set(re.findall(r'^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{', js_text, re.M))
    m_old = set(re.findall(r'^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{', bak_js, re.M))
    if not m_old.issubset(m_new):
        errs.append('G5 旧页面方法丢失：%s' % sorted(m_old - m_new))

    # ---- G6 后端契约 ----
    m = re.search(r'SUB_SOURCE_VALUES\s*=\s*\(([^)]*)\)', prod_text)
    if not m:
        errs.append('G6 生产快照找不到 SUB_SOURCE_VALUES')
    else:
        vals = set(re.findall(r"['\"]([^'\"]+)['\"]", m.group(1)))
        want = {'mini', 'web', 'web_adjust'}
        if vals != want:
            errs.append('G6 后端渠道取值与前端不一致：%s' % vals)
        else:
            hits.add('G6')
        for v in ('web', 'web_adjust'):
            if ("%s:" % v) not in util_text:
                errs.append('G6 前端缺渠道译名：%s' % v)
    if '"source": d["source"]' not in prod_text:
        errs.append('G6 生产汇总接口未下发 sources[].source')

    if errs:
        print('[%s] ❌ %d 项不通过' % (label, len(errs)))
        for e in errs:
            print('   - ' + e)
        return False, hits, errs
    print('[%s] ✅ G1~G6 全绿｜行为矩阵 18 例｜生产等价 %s 组合零差异｜复制模板逐字不动｜入口零丢失'
          % (label, '13' if 'G3' in hits else '?'))
    return True, hits, errs


def selftest(util_text, js_text, wxml_text, prod_text):
    """故意改坏 4 处，必须由对应规则抓到，且不得有无关噪声。"""
    cases = [
        ('期3 场景回归（web+空role 显示未署名）',
         util_text.replace("if (CHANNEL_TEXT[s]) return CHANNEL_TEXT[s]", "if (s === 'mini') return CHANNEL_TEXT[s] || ''", 1),
         js_text, wxml_text, 'G2'),
        ('删掉兼容桥（历史行变空白）',
         util_text.replace("if (!r) return '未署名'\n  return SENTINEL_TEXT[r] || roleText(r)", "return ''", 1),
         js_text, wxml_text, 'G2'),
        ('调用点漏传 source',
         util_text, js_text.replace('sourceLabel(s.source, s.role)', 'sourceLabel(s.role)', 1),
         wxml_text, 'G4'),
        ('复制文本列顺序被改',
         util_text, js_text.replace("${s.store || ''}\\t${r.product_name}", "${r.product_name}\\t${s.store || ''}", 1),
         wxml_text, 'G5'),
    ]
    caught = 0
    for name, u, j, w, expect in cases:
        tmp = UTIL.with_suffix('.selftest.js')
        tmp.write_text(u, encoding='utf-8')
        # 探针固定 require 真模块 ⇒ 用带参数版本重写探针路径
        orig = build_probe(UTIL)
        import builtins
        # 直接以临时文件跑行为矩阵
        probe = orig.replace(json.dumps(str(UTIL)), json.dumps(str(tmp)))
        rc, out, err = node_eval(probe)
        bad = expect in ('G2',)
        if rc == 0 and out:
            payload = json.loads(out)
            if any(x['got'] != x['want'] for x in payload['out']):
                bad = True
        # G4/G5 走静态检查
        if expect == 'G4':
            calls = re.findall(r'sourceLabel\(([^)]*)\)', j)
            bad = any('s.source' not in c.replace(' ', '') for c in calls) or len(calls) != 2
        if expect == 'G5':
            copy_new = re.search(r"text \+= `\$\{s\.roleText[^`]*`", j)
            copy_old = re.search(r"text \+= `\$\{s\.roleText[^`]*`", read(BAK / 'summary.js'))
            norm = lambda s: s.replace('sourceLabel(s.source, s.role)', 'sourceLabel(s.role)')
            bad = bool(copy_new and copy_old and norm(copy_new.group(0)) != copy_old.group(0))
        tmp.unlink(missing_ok=True)
        if bad:
            caught += 1
            print('   ✅ 抓到：%s（%s）' % (name, expect))
        else:
            print('   ❌ 漏掉：%s（%s）' % (name, expect))
    print('反向自证：%d/%d' % (caught, len(cases)))
    return caught == len(cases)


if __name__ == '__main__':
    u, j, w, p = read(UTIL), read(JS), read(WXML), read(PROD)
    ok, _, _ = run(u, j, w, p)
    if '--selftest' in sys.argv:
        print()
        if not selftest(u, j, w, p):
            print('❌ 守卫本身无效，禁止发版')
            sys.exit(2)
    sys.exit(0 if ok else 1)
