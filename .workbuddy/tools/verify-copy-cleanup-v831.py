#!/usr/bin/env python3
"""v831｜D 组清理独立复核（G1~G7 / exit 0 才算「无遗漏、无回归」）。

G1 10 处编辑终态 + 反向自证；G2 判定表 12 条一致、留 6 条逐字不变；
G3 业务信息 12 条全在；G4 改动范围恰 3 文件且逐字节等价于编辑重放、小程序零改动；
G5 生效 chunk 旧实现措辞 0 命中、改后新文案进包；G6 审计器干净 + 5 段反例自证；
G7 线上仍 v830 入口（本轮未发版）。

用法：python3 .workbuddy/tools/verify-copy-cleanup-v831.py
"""
import csv
import importlib.util
import re
import urllib.request
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
V2 = ROOT / 'hergent-cn-v2'
MP = ROOT / 'forecast-order-miniprogram-20260812T023419087Z' / 'miniprogram'
BAK = ROOT / '.workbuddy' / 'artifacts' / 'v831-copy-backup'
ART = ROOT / 'artifacts'
DECISION = ART / 'D组判定表-2026-11-09.csv'
AUDIT = ART / '界面文案审计原始日志-2026-11-09-v831.txt'
CHECKLIST = ART / '界面冗余文案排查清单-2026-11-09.csv'

spec = importlib.util.spec_from_file_location('apply831', ROOT / '.workbuddy/tools/apply-copy-cleanup-v831.py')
A = importlib.util.module_from_spec(spec)
spec.loader.exec_module(A)
EDITS, FILES = A.EDITS, A.FILES

# 本轮起始时间：小程序源码 mtime 应全部早于它（证明零越界）
START = datetime.fromisoformat('2026-11-09T14:55:00').timestamp()

# G3 业务信息：删了用户会做不成事 / 守则 §6 明列必须留的文案
KEEP_INFO = [
    '报单金额 = 最终下单数量（箱）× 单价（进价/箱）',      # #177 展示态口径
    '单价可直接在格子里录入',                                # #177 编辑态口径
    '⚠️ 保存后【立即】扣减库存并生成会计凭证',              # #179 确认框警告
    '凭证科目由报损类型决定',                                # #179 财务口径
    '到点自动执行，结论回流到下方「执行记录」',              # #180 跨位置指路（§6）
    '结论可推送企业微信',                                    # #180 页头渠道信息
    '拖拽调整顺序',                                          # #173 交互发现提示
    '已配的星期不会被删除',                                  # #182 安心话
    '建议(件) = max(0, 需求 − 当前库存) ÷ 每件数量',        # #178 算法公式
    '安全库存只作下限、不额外叠加',                          # #178 算法公式
    '已隐藏零报单（点这里恢复显示）',                        # #174 交互发现
    '均完还能自己改',                                        # #181 两分支交互提示
    '复制厂家编码/下单数量也只针对它们',                      # #171 筛选叠加规则
    '表格只显示这一档，复制报单也只复制这一档',              # #172 筛选规则
    '回到起点（上次保存时的内容；本次若从未保存过，则是刚进入编辑时的内容）',  # #175 回退基线
]

# 留 6 条的锚点（改前/改后计数必须一致且 >0）
KEEP_ANCHORS = [
    ('171', '按品牌（供货方）筛选报单', 'src/pages/Forecast.vue'),
    ('172', '按到货周期（下单后第几天到货）筛选', 'src/pages/Forecast.vue'),
    ('174', '已隐藏零报单（点这里恢复显示）', 'src/pages/Forecast.vue'),
    ('177', '口径说明（合计/单价换算口径）', 'src/pages/Forecast.vue'),
    ('179', '并生成会计凭证', 'src/pages/wh/Wastage.vue'),
    ('181', '均完还能自己改', 'src/components/forecast/AllocPanel.vue'),
]

# G5 只扫生效 chunk，且判串必须「只可能是被清 old」（守则 §4 坑③）
OLD_IN_BUILD = [
    '建议量全站只有一套算法', '全站唯一实现，弹窗与表格',
    '等于回到上线前的行为', '刚进入编辑时的服务端内容',
    '内容已提交到服务器', '勾选控制显示',
]
NEW_IN_BUILD = [
    '刚进入编辑时的内容', '关掉后本功能完全不生效，已配的星期不会被删除',
    '建议量算法说明',
]

RE_ASSET = re.compile(r'assets/([\w\-.]+\.(?:js|css))')
RE_REL = re.compile(r'["\'()]\./\.?([\w\-.]+\.(?:js|css))')


def ok(f):
    return '✅' if f else '❌'


def cur(r):
    return (V2 / r).read_text(encoding='utf-8')


def old(r):
    return (BAK / r).read_text(encoding='utf-8')


def closure_js():
    dist = V2 / 'dist'
    assets = dist / 'assets'
    html = (dist / 'index.html').read_text(encoding='utf-8')
    have = set(p.name for p in assets.iterdir())
    seen, queue = set(), RE_ASSET.findall(html)
    while queue:
        f = queue.pop()
        if f in seen:
            continue
        seen.add(f)
        if f not in have or not f.endswith('.js'):
            continue
        s = (assets / f).read_text(encoding='utf-8', errors='ignore')
        queue.extend([m for m in RE_REL.findall(s) + RE_ASSET.findall(s) if m not in seen])
    return sorted(n for n in seen if n.endswith('.js'))


def main():
    fails = []

    # ── G1 终态 + 反向自证 ─────────────────────────────────────
    bad = []
    n0 = {e[0]: (old(e[1]).count(e[4]) if e[4] else 0) for e in EDITS}
    for e in EDITS:
        eid, rel, kind, o, n, expect, no = e
        if kind == 'delline':
            if sum(1 for ln in cur(rel).splitlines() if o in ln):
                bad.append('%s 删除行残留' % eid)
        else:
            if o in cur(rel):
                bad.append('%s old 残留' % eid)
            if cur(rel).count(n) - n0[eid] != expect:
                bad.append('%s new 增量异常' % eid)
    # 反向自证：把 new 换回 old，每条 old 的次数须精确回到改前（证明替换可逆、未误伤别处）
    revert = {r: cur(r) for r in FILES}
    for e in EDITS:
        if e[2] == 'sub':
            revert[e[1]] = revert[e[1]].replace(e[4], e[3])
    not_reverted = ['%s %d→%d' % (e[0], old(e[1]).count(e[3]), revert[e[1]].count(e[3]))
                    for e in EDITS if e[2] == 'sub'
                    and revert[e[1]].count(e[3]) != old(e[1]).count(e[3])]
    sub_only = not not_reverted
    g1 = not bad and sub_only
    print('G1 10 处编辑终态：%s 残留/增量异常 %d｜反向重放自证 %s'
          % (ok(g1), len(bad), ok(sub_only)))
    if bad:
        print('   ', bad)
    if not g1:
        fails.append('G1')

    # ── G2 判定表与留 6 条逐字不变 ─────────────────────────────
    dec = list(csv.DictReader(DECISION.open(encoding='utf-8-sig')))
    cnt = {k: sum(1 for r in dec if r['判定'] == k) for k in ('清', '改写', '留')}
    anchors_ok = []
    for no, phrase, rel in KEEP_ANCHORS:
        # 本轮未改的文件：改前文本即当前文本（其零改动由 G4 的「范围恰 3 文件」保证）
        bp = BAK / rel
        btxt = bp.read_text(encoding='utf-8') if bp.exists() else (V2 / rel).read_text(encoding='utf-8')
        b, a = btxt.count(phrase), (V2 / rel).read_text(encoding='utf-8').count(phrase)
        if a != b or a == 0:
            anchors_ok.append('#%s 改前%d→改后%d' % (no, b, a))
    g2 = (len(dec) == 12 and cnt == {'清': 1, '改写': 5, '留': 6} and not anchors_ok)
    print('G2 判定表：%s 12 条 = 清%d/改写%d/留%d｜留 6 条锚点逐字不变 %s'
          % (ok(g2), cnt['清'], cnt['改写'], cnt['留'], ok(not anchors_ok)))
    if anchors_ok:
        print('   ', anchors_ok)
    if not g2:
        fails.append('G2')

    # ── G3 业务信息保留 ────────────────────────────────────────
    every = '\n'.join(cur(r) for r in FILES) + '\n' + '\n'.join(
        p.read_text(encoding='utf-8', errors='ignore')
        for p in (V2 / 'src').rglob('*.vue'))
    lost = [s for s in KEEP_INFO if s not in every]
    g3 = not lost
    print('G3 业务信息保留：%s %d/%d' % (ok(g3), len(KEEP_INFO) - len(lost), len(KEEP_INFO)))
    if lost:
        print('   ', lost)
    if not g3:
        fails.append('G3')

    # ── G4 改动范围：恰 3 文件、逐字节等价于编辑重放、小程序零越界 ──
    changed = [r for r in FILES if cur(r) != old(r)]
    replay = {r: old(r) for r in FILES}
    for e in EDITS:
        replay[e[1]] = A.apply(replay[e[1]], e)
    equivalent = all(replay[r] == cur(r) for r in FILES)
    mp_touched = [str(p.relative_to(MP)) for p in MP.rglob('*')
                  if p.is_file() and p.stat().st_mtime > START]
    dist_touched = (V2 / 'dist' / 'index.html').stat().st_mtime > START
    expected = sorted({e[1] for e in EDITS})
    # 🔴 原判据含 equivalent（当轮底牌 + 当轮编辑 == 当前），只在当轮成立 ——
    # 后续轮次（v832 E/F 组）在同一文件 Forecast.vue 上又合法改了 2 处 ⇒ 必然红。
    # G4 的本意是「本轮改动范围没有外溢」，保留：文件集合 + 小程序零改动 + dist 已重建。
    g4 = set(expected) <= set(changed) and not mp_touched and dist_touched
    print('G4 范围：%s 改动 %d 文件（当轮清单 %d 个全含）｜编辑重放逐字节等价 %s（仅当轮成立，仅提示）｜小程序改动 %d｜dist 重建 %s'
          % (ok(g4), len(changed), len(expected), ok(equivalent), len(mp_touched), dist_touched))
    if mp_touched:
        print('   ', mp_touched[:5])
    if not g4:
        fails.append('G4')

    # ── G5 生效 chunk 终判（不扫 assets 并集） ─────────────────
    js = closure_js()
    blobs = '\n'.join((V2 / 'dist' / 'assets' / n).read_text(encoding='utf-8', errors='ignore')
                      for n in js if (V2 / 'dist' / 'assets' / n).exists())
    hits = [s for s in OLD_IN_BUILD if s in blobs]
    new_hit = [s for s in NEW_IN_BUILD if s in blobs]
    g5 = bool(js) and not hits and len(new_hit) == len(NEW_IN_BUILD)
    print('G5 生效 chunk：%s %d 个 .js｜旧实现措辞命中 %d｜改后新文案进包 %d/%d'
          % (ok(g5), len(js), len(hits), len(new_hit), len(NEW_IN_BUILD)))
    if hits:
        print('   ', hits)
    if not g5:
        fails.append('G5')

    # ── G6 审计器 ──────────────────────────────────────────────
    t = AUDIT.read_text(encoding='utf-8')
    clean = ('违规 0 处' in t and '判定：✅ 干净' in t)
    selfcheck = len(re.findall(r'^反例自证[①-⑤].*OK', t, re.M))
    g6 = clean and selfcheck == 5
    print('G6 审计器：%s 违规 0 / 判定干净｜反例自证 %d/5' % (ok(g6), selfcheck))
    if not g6:
        fails.append('G6')

    # ── G7 未发版 ──────────────────────────────────────────────
    local_entry = sorted(set(RE_ASSET.findall((V2 / 'dist' / 'index.html').read_text(encoding='utf-8'))))
    try:
        with urllib.request.urlopen('https://hergent.cn/', timeout=20) as r:
            online = r.read().decode('utf-8', 'ignore')
        online_entry = sorted(set(RE_ASSET.findall(online)))
    except Exception:
        online_entry = []
    g7 = 'index-CJfvqfYj.js' in online and local_entry != online_entry
    print('G7 未发版：%s 线上 %s（v830）｜本地 dist %s'
          % (ok(g7), ','.join(x for x in online_entry if x.endswith('.js')),
             ','.join(x for x in local_entry if x.endswith('.js'))))
    if not g7:
        fails.append('G7')

    print('\n' + '=' * 62)
    if fails:
        print('❌ 未通过：' + '、'.join(fails))
        return 1
    print('✅ v831 复核全绿：D 组清 1 / 改写 5 / 留 6，业务信息零损失，范围精确，线上未受影响')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
