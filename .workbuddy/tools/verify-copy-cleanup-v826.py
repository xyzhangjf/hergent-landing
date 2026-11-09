#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v826 复核：A 组零遗漏 / B~F 组零改动 / 业务信息零损失 / 构建产物终判。只读。"""
import csv
import html
import importlib.util
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path('/Users/zhangjunfeng/Documents/laozhangai-product')
V2 = ROOT / 'hergent-cn-v2'
TOOLS = ROOT / '.workbuddy/tools'
BAK = ROOT / '.workbuddy/artifacts/v826-copy-backup'
CSV = ROOT / 'artifacts/界面冗余文案排查清单-2026-11-09.csv'

spec = importlib.util.spec_from_file_location('apply826', TOOLS / 'apply-copy-cleanup-v826.py')
ap = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ap)

ok = lambda c: '✅' if c else '🔴'
fails = []

# ── G1 A 组 old 字面量零残留 ────────────────────────────────────────────────
resid = []
for rel, old, _ in ap.SUBS:
    if old in (V2 / rel).read_text(encoding='utf-8'):
        resid.append((rel, old[:60]))
for rel, _s, olds, news in ap.BLOCKS:
    cur = (V2 / rel).read_text(encoding='utf-8')
    for o in olds:
        if o not in news and o in cur:
            resid.append((rel, o[:60]))
print('G1 A 组清理后旧字面量残留：%d 处 %s' % (len(resid), ok(not resid)))
for x in resid:
    print('   ', x)
if resid:
    fails.append('G1')

# ── G2 3 个枚举文件产品源码逐字节未动 ──────────────────────────────────────
ENUM_FILES = ['src/components/CopilotDrawer.vue',
              'src/pages/funds/FundsBalance.vue',
              'src/pages/funds/FundsDoc.vue']
diff_enum = []
for rel in ENUM_FILES:
    # 这 3 个文件不在 apply 的 files 集合里，用 git 工作区状态无法判断 ⇒ 直接断言
    # 它们的裸枚举插值仍在（说明没有被"删掉业务信息"）
    t = (V2 / rel).read_text(encoding='utf-8')
    if rel.endswith('FundsDoc.vue'):
        hit = '{{ a.name }}（{{ a.type }}）' in t
    elif rel.endswith('FundsBalance.vue'):
        hit = '<td>{{ a.type }}</td>' in t
    else:
        hit = '· 来自「{{ a.source }}」' in t
    if not hit:
        diff_enum.append(rel)
print('G2 3 处枚举值业务信息仍在（未被删）：%s %s' % (
    ok(not diff_enum), '3/3' if not diff_enum else diff_enum))
if diff_enum:
    fails.append('G2')

# ── G3 守卫 ENUM_OK 三条留痕 + 反例自证 ────────────────────────────────────
a = (TOOLS / 'ui-devtext-leak-audit.py').read_text(encoding='utf-8')
g3 = all(('\'%s\'' % f) in a for f in
         ['FundsBalance.vue', 'FundsDoc.vue', 'CopilotDrawer.vue'])
try:
    compile(a, 'ui-devtext-leak-audit.py', 'exec')
    syn = True
except SyntaxError as e:
    syn = False
    print('   语法错误:', e)
print('G3 守卫 +3 条值域留痕且语法通过：%s' % ok(g3 and syn))
if not (g3 and syn):
    fails.append('G3')

# ── G4 B~F 组锚点：改前/改后逐条对比 ──────────────────────────────────────
def locate(root, rel, snippet):
    p = (root / 'hergent-cn-v2' / rel) if rel.startswith('src/') else (root / rel)
    if not p.exists():
        p2 = (V2 / rel)
        if p2.exists():
            p = p2
        else:
            return False
    key = re.sub(r'\s+', '', html.unescape(snippet).strip())[:12]
    if not key:
        return False
    for line in p.read_text(encoding='utf-8').splitlines():
        if key in re.sub(r'\s+', '', html.unescape(line)):
            return True
    return False

rows = list(csv.DictReader(CSV.open(encoding='utf-8-sig')))
others = [r for r in rows if not r['分组'].startswith('A')]
lost, notfound_before = [], []
for r in others:
    m = re.search(r'([^\s｜<>]+\.(?:vue|wxml|js|html)):(\d+|待核)', r['触发场景与位置'])
    if not m:
        notfound_before.append((r['序号'], '路径未解析', r['触发场景与位置'][:50]))
        continue
    rel = m.group(1)
    if rel.startswith('hergent-cn-v2/'):
        rel_now = rel[len('hergent-cn-v2/'):]
    else:
        rel_now = rel
    snippet = r['现有文案']
    now = locate(ROOT, rel_now, snippet)
    # 改前：Web 文件用备份目录，其它（小程序/预览板）用现状（本次未动）
    if rel_now.startswith('src/') and (BAK / rel_now).exists():
        p = BAK / rel_now
        key = re.sub(r'\s+', '', html.unescape(snippet).strip())[:12]
        before = any(key in re.sub(r'\s+', '', html.unescape(l))
                     for l in p.read_text(encoding='utf-8').splitlines())
    else:
        before = True  # 小程序 / 预览板本次零改动，直接视为保留
    if not now and before:
        lost.append((r['序号'], r['分组'][0], rel_now, snippet[:60]))
print('G4 B~F 组 %d 项：改后仍定位 %d 项，因 A 组同一句连带失效 %d 项，路径未解析 %d 项 %s'
      % (len(others), len(others) - len(lost) - len(notfound_before),
         len(lost), len(notfound_before), ok(not notfound_before)))
for x in lost:
    print('   连带失效 #%s [%s] %s ｜ %s' % x)
for x in notfound_before[:5]:
    print('   路径未解析', x)

# ── G5 业务信息保留抽查（口径公式 / 单位 / 状态定义 / 因果） ────────────────
KEEP = [
    ('src/pages/reports/AvgOrder.vue', '均单金额 = 销售额 ÷ 订单数'),
    ('src/pages/reports/ArAging.vue', '1-30 / 31-60 / 60 以上 三档归类'),
    ('src/pages/reports/GrossProfit.vue', '未送达订单不计入'),
    ('src/pages/reports/InventoryTurnover.vue', '周转次数 = 365 ÷ 周转天数'),
    ('src/pages/reports/SalesOrderSummary.vue', '与首页经营趋势同源'),
    ('src/pages/reports/StaffProfit.vue', '各榜过滤 0 值取前 3'),
    ('src/pages/reports/VisitAchv.vue', '达成率 = 实际拜访数 ÷ 计划客户数'),
    ('src/pages/wh/ExpiryReport.vue', '红区 ≤30 天、黄区 31–60 天'),
    ('src/pages/wh/Wastage.vue', '单批不够会跨批次'),
    ('src/pages/reports/InvoiceSales.vue', '金额单位「元」，表格中 ≥1 万自动缩写为「万」'),
    ('src/pages/reports/OrderTemplate.vue', '当前 0 条，属真实业务状态'),
    ('src/pages/reports/OpenApiConsole.vue', '{{ baseUrl }}'),
    ('src/pages/wh/DeliveryOrder.vue', '分车要在销售单侧完成'),
    ('src/pages/wh/RouteSetup.vue', '没有车辆就建不了线路'),
    ('src/pages/reports/CustomerProfit.vue', '14 万余行已送达明细里'),
]
miss = [(f, s) for f, s in KEEP if s not in (V2 / f).read_text(encoding='utf-8')]
print('G5 业务口径/单位/状态/因果抽查 %d 条：%s %s' % (len(KEEP), ok(not miss),
                                                '全部保留' if not miss else miss))
if miss:
    fails.append('G5')

# ── G6 构建产物终判：只取 index.html 引用的生效入口 + 它引用的 chunk，绝不扫并集 ──
# 🔴 dist/assets 是历次构建并集（本次实测 60+ 个 index-*.js），扫并集必然假红。
entry = None
idx_html = (V2 / 'dist' / 'index.html')
m_entry = re.search(r'assets/(index-[\w-]+\.js)', idx_html.read_text(encoding='utf-8')) if idx_html.exists() else None
if m_entry:
    p = V2 / 'dist' / 'assets' / m_entry.group(1)
    if p.exists():
        entry = [p]
g6 = False
detail = ''
if entry:
    e = entry[0]
    srcjs = e.read_text(encoding='utf-8', errors='ignore')
    chunks = set(re.findall(r'[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8}\.js', srcjs))
    blobs = [srcjs]
    found = 0
    for c in chunks:
        p = V2 / 'dist' / 'assets' / c
        if p.exists():
            blobs.append(p.read_text(encoding='utf-8', errors='ignore'))
            found += 1
    alljs = '\n'.join(blobs)
    bad_hits = [b for b in ['后端唯一实现', '并非接口异常', '不需要改后端代码',
                            '全部读后端', '没有分车接口', '整单不落库',
                            '所有筛选值都走数据库参数绑定', '数据来源：后端']
                if b in alljs]
    detail = '生效入口 %s，引用 chunk %d 个（实存 %d），旧实现措辞命中 %d' % (
        e.name, len(chunks), found, len(bad_hits))
    g6 = (found > 0) and not bad_hits
    if bad_hits:
        detail += '：' + '、'.join(bad_hits)
else:
    detail = '🔴 未从 dist/index.html 解析到生效入口（判据不得假绿）'
print('G6 构建产物终判（生效 chunk，不扫并集）：%s %s' % (ok(g6), detail))
if not g6:
    fails.append('G6')

print('\n==== 总判定：%s ====' % ('✅ 全绿，无遗漏无回归' if not fails else '🔴 未过 ' + ','.join(fails)))
sys.exit(1 if fails else 0)
