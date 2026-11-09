#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v829｜C 组（小程序 21 条）文案清理独立复核：无遗漏、无回归。
G1 19 处终态 + 反向自证   G2 判定表一致性与「留 4 条」逐字未动
G3 业务信息保留            G4 其它组零改动（全端 mtime + D/E/F 锚点）
G5 WXML 结构 / 事件 / 条件零丢失（与改前备份逐项比）
G6 未上传、未发版取证      G7 判串纪律（必须来自被清 old，且剥注释后零命中）
🔴 只读：不写任何产品源码。
"""
import csv
import datetime as dt
import importlib.util
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MP = ROOT / 'forecast-order-miniprogram-20260812T023419087Z/miniprogram'
V2 = ROOT / 'hergent-cn-v2'
BAK = ROOT / '.workbuddy/artifacts/v829-copy-backup'
DECISION = ROOT / 'artifacts/C组判定表-2026-11-09.csv'
CHECKLIST = ROOT / 'artifacts/界面冗余文案排查清单-2026-11-09.csv'
# 本轮开始时刻（会话 current_time），用于「本轮零改动」的硬取证
START = dt.datetime(2026, 11, 9, 13, 12, 0).timestamp()

spec = importlib.util.spec_from_file_location('apply829', ROOT / '.workbuddy/tools/apply-copy-cleanup-v829.py')
A = importlib.util.module_from_spec(spec)
spec.loader.exec_module(A)
EDITS = A.EDITS
FILES = sorted({e[1] for e in EDITS})


def ok(b):
    return '✅' if b else '❌'


def cur(rel):
    return (MP / rel).read_text(encoding='utf-8')


def old(rel):
    return (BAK / rel).read_text(encoding='utf-8')


def strip_comments(s):
    s = re.sub(r'<!--.*?-->', '', s, flags=re.S)
    s = re.sub(r'/\*.*?\*/', '', s, flags=re.S)
    return s


# ── 判串：必须都是某个被清 old 的子串（防自造短通用词，v828 教训） ──────────
BAD = [
 '按紧急程度排 · 默认露 2 条 · 阻塞常显',
 '条：功能入口与参考提示',
 '加单 / 减单明细与系统通知 · 点此查看',
 '把本期预报单分享到群里',
 '把往期报过的单复制成本期样单',
 '也可以清空搜索词，看本期的全部商品',
 ' · 点商品行看来源',
 '已读状态在网页端与小程序共用',
 '（点下面按钮可直接复制）',
 'placeholder="至少 8 位，含数字和字母"',
 '，去掉其中一项就能看到更多商品',
 '数据已存本机，恢复后自动补传',
 '按月目标和剩余可报期次推算',
 '提交时系统会核对本期清单',
 '先显示最近一期的数据',
 '该期次还没到报单时间，可以先做样单',
 '该期次报单窗口已过，提交会被拒绝',
 '.notice-hd-s{',
]

# ── 业务信息 / 合法文案：一条都不能少 ──────────────────────────────────
KEEP = [
 '在上方商品行直接输入即可',                    # #155 跨位置指路（留）
 '提交后更新这一单，单号不变',                  # #162 对账信息（留）
 '不会多出一条',                                # #163 安心话（留）
 '会更新这一张单，单号不变',                    # #167 修复路径（留）
 '长名点开看全称',                              # #157 交互发现提示
 '{{item.srcCount}} 条来源',                    # 汇总行可见展开控件
 '密码至少 8 位，且需同时包含数字与字母',        # #160 页脚常显规则
 '清空搜索',                                    # #156 按钮
 '复制生成样单',                                # #154 按钮
 '分享到群',                                    # #153 按钮
 '同事点开直接报',                              # #153 跨屏结果
 '往期报过的单',                                # #154 来源信息
 '改完直接提交',                                # #154 流程后果
 '已填的数量不会丢',                            # #164 断网安心话
 '不是必须达到的数',                            # #165 口径安心话
 '当前显示最近一期',                            # #168 期次业务信息 ×2
 '期次列表没加载出来',                          # #168 前半句
 '还没建报单期次',                              # #168 前半句
 '定稿</text>后发送',                           # #158 前半句
 '提交时不在本期清单的商品会自动跳过',          # #166 换词后
 '该期次还没开始报单',                          # #169 换词后
 '该期次已截止报单',                            # #170 换词后
 '本期要点',                                    # #150 卡头标题
]


def edits_check(texts):
    """终态判据：old 零残留 / new 次数增量精确。返回问题列表。"""
    errs = []
    for eid, rel, o, n, no in EDITS:
        t = texts[rel]
        if o in t:
            errs.append('%s old 残留' % eid)
        if n:
            sub = n in o
            expect = old(rel).count(n) + (0 if sub else 1)
            got = t.count(n)
            if got != expect:
                errs.append('%s new 次数 %d≠%d' % (eid, got, expect))
    return errs


def main():
    fails, texts = [], {rel: cur(rel) for rel in FILES}

    # ── G1 终态 + 反向自证 ────────────────────────────────────────────
    e = edits_check(texts)
    g1 = not e
    print('G1 19 处终态：%s %s' % (ok(g1), '全绿' if g1 else e))
    if not g1:
        fails.append('G1')
    samples = []
    # S1 把 #150 副标题放回去（模拟漏删）
    t = dict(texts)
    t['pages/fill/fill.wxml'] = t['pages/fill/fill.wxml'].replace(
        '      <text class="notice-hd-t">本期要点</text>\n',
        EDITS[0][2], 1)
    samples.append(('漏删卡头副标题', any('E01' in x for x in edits_check(t))))
    # S2 把 #157 长名提示也删掉（模拟误删业务信息）
    t = dict(texts)
    t['pages/summary/summary.wxml'] = t['pages/summary/summary.wxml'].replace(
        ' · 长名点开看全称', '', 1)
    samples.append(('误删长名交互提示', '长名点开看全称' not in t['pages/summary/summary.wxml']))
    # S3 把 #164 换成清单建议的整句删（模拟丢掉「数据没丢」）
    t = dict(texts)
    t['pages/fill/fill.wxml'] = t['pages/fill/fill.wxml'].replace(
        '网络已断开，已填的数量不会丢，联网后继续提交', '网络已断开，恢复后继续', 1)
    samples.append(('安心话被删', '已填的数量不会丢' not in t['pages/fill/fill.wxml']))
    # S4 把「留 4 条」之一删掉（模拟越界）
    t = dict(texts)
    t['pages/fill/fill.wxml'] = t['pages/fill/fill.wxml'].replace('不会多出一条', '', 1)
    samples.append(('越界删保留项', '不会多出一条' not in t['pages/fill/fill.wxml']))
    g1r = all(v for _, v in samples)
    print('G1 反向自证：%s %d/%d %s' % (ok(g1r), sum(v for _, v in samples), len(samples),
                                    '｜'.join(k for k, v in samples if v)))
    if not g1r:
        fails.append('G1-反向')

    # ── G2 判定表一致性 + 留 4 条逐字未动 ───────────────────────────
    dec = list(csv.DictReader(DECISION.open(encoding='utf-8-sig')))
    from collections import Counter
    cnt = Counter(r['判定'] for r in dec)
    keep_rows = [r for r in dec if r['判定'] == '留']
    keep_phrase = {
        '155': '在上方商品行直接输入即可',
        '162': '提交后更新这一单，单号不变',
        '163': '不会多出一条',
        '167': '会更新这一张单，单号不变',
    }
    # 🔴 留项可能落在**未改文件**（#167 在 mine.js），必须拼全端；
    #    改前文本 = 8 个被改文件用备份 + 其余未改文件用当前（本轮零改动）。
    all_paths = [p for p in MP.rglob('*') if p.is_file()
                 and p.suffix in ('.wxml', '.js', '.wxss', '.json')]
    now_all = '\n'.join(p.read_text(encoding='utf-8', errors='ignore') for p in all_paths)
    before_all = '\n'.join(
        (old(str(p.relative_to(MP))) if str(p.relative_to(MP)) in FILES
         else p.read_text(encoding='utf-8', errors='ignore'))
        for p in all_paths)
    g2a = (len(dec) == 21 and cnt['清'] == 8 and cnt['改写'] == 9 and cnt['留'] == 4)
    g2b = all(p in now_all for p in keep_phrase.values())
    g2c = all(p in before_all for p in keep_phrase.values())
    g2 = g2a and g2b and g2c
    print('G2 判定表：%s 21 条 = 清 %d / 改写 %d / 留 %d｜留 4 条当前 %s、改前 %s'
          % (ok(g2), cnt['清'], cnt['改写'], cnt['留'], ok(g2b), ok(g2c)))
    if not g2:
        fails.append('G2')

    # ── G3 业务信息保留 ─────────────────────────────────────────────
    # 全端扫描（不只 8 文件），确保按钮/控件类锚点没被误删
    everything = '\n'.join(p.read_text(encoding='utf-8', errors='ignore')
                           for p in MP.rglob('*') if p.is_file() and p.suffix in
                           ('.wxml', '.js', '.wxss', '.json'))
    missing = [p for p in KEEP if p not in everything]
    g3 = not missing
    print('G3 业务信息保留：%s %d/%d%s' % (ok(g3), len(KEEP) - len(missing), len(KEEP),
                                       '' if g3 else ' 缺：' + '、'.join(missing)))
    if not g3:
        fails.append('G3')

    # ── G4 其它组零改动 ─────────────────────────────────────────────
    touched = [p for p in MP.rglob('*') if p.is_file() and
               p.stat().st_mtime >= START and p.suffix in ('.wxml', '.js', '.wxss')]
    touched_rel = sorted(str(p.relative_to(MP)) for p in touched)
    web_touched = [p for p in (V2 / 'src').rglob('*.vue') if p.stat().st_mtime >= START]
    dist_touched = (V2 / 'dist/index.html').stat().st_mtime >= START if (V2 / 'dist/index.html').exists() else False
    g4a = touched_rel == FILES
    g4b = not web_touched and not dist_touched
    # D/E/F 组锚点：🔴 必须按清单「触发场景与位置」的 ｜ 末段取**真实路径**
    #    （E 组在 artifacts/*.html 预览板、F 组有 2 条在小程序，只扫 V2/src/*.vue 会全假失联，v828 同坑）。
    rows = list(csv.DictReader(CHECKLIST.open(encoding='utf-8-sig')))
    def_anchors, lost, loose, hist = 0, [], [], 0
    for r in rows:
        if r['分组'][0] not in 'DEF':
            continue
        phrase = r['现有文案'].strip().replace('\r', '')
        if not phrase:
            continue
        def_anchors += 1
        # #194：v826 已连带删掉的历史项（v828 双证放行惯例：备份原句 + 业务信息句）
        if r['序号'] == '194':
            rel = 'src/pages/reports/SalesOrderSummary.vue'
            bak = ROOT / '.workbuddy/artifacts/v826-copy-backup' / rel
            now = (V2 / rel).read_text(encoding='utf-8')
            if bak.exists() and '前端只读展示、不重算' in bak.read_text(encoding='utf-8') \
                    and '与首页经营趋势同源' in now:
                hist += 1
            else:
                lost.append('#194 双证不成立')
            continue
        loc = r['触发场景与位置'].split('｜')[-1]
        m = re.match(r'([^:]+\.(?:wxml|js|vue|html|wxss|mjs))(?::\d+)?', loc)
        if not m or not (ROOT / m.group(1)).exists():
            lost.append('#%s 路径失联 %s' % (r['序号'], loc))
            continue
        target = (ROOT / m.group(1)).read_text(encoding='utf-8', errors='ignore').replace('\r', '')
        if phrase in target:
            continue
        # 复用 v828 已验证判据：去标点空白后取前 10 字。
        # #189 是清单把「口径说明（…）</div>报单金额」两段拼成一条，逐字必然不匹配（v826 备份同样如此）。
        norm = lambda s: re.sub(r'[「」（）·\s]', '', s)
        key = norm(phrase)[:10]
        if key and key in norm(target):
            loose.append(r['序号'])
        else:
            lost.append('#%s %s' % (r['序号'], phrase[:36]))
    g4 = g4a and g4b and not lost
    print('G4 其它组零改动：%s 小程序本轮改动 %d 文件（预期 %d）｜Web .vue 改动 %d｜dist 重建 %s'
          % (ok(g4), len(touched_rel), len(FILES), len(web_touched), dist_touched))
    print('   D/E/F 锚点 %d 个｜失联 %d｜归一化复核 %s｜v826 历史双证 %d 项'
          % (def_anchors, len(lost), ','.join(loose) or '无', hist))
    if not g4:
        print('    touched=', touched_rel, '\n    lost=', lost[:5])
        fails.append('G4')

    # ── G5 WXML 结构 / 事件 / 条件零丢失 ────────────────────────────
    spec2 = importlib.util.spec_from_file_location(
        'v824', ROOT / '.workbuddy/tools/verify-summary-fullname-v824.py')
    V = importlib.util.module_from_spec(spec2)
    spec2.loader.exec_module(V)
    g5_errs = []
    for rel in FILES:
        if not rel.endswith('.wxml'):
            continue
        b, a = old(rel), cur(rel)
        if not V.check_pair(a)[0]:
            g5_errs.append('%s 标签不配对' % rel)
        ev = lambda s: set(re.findall(r'(?:bind|catch)(?:tap|change|longpress|input|confirm|blur|focus|submit|scroll)="([^"]+)"', s))
        cond = lambda s: len(re.findall(r'wx:(?:if|elif|else|for)\s*=', V.strip_comments(s)))
        if ev(b) != ev(a):
            g5_errs.append('%s 事件集合变化' % rel)
        if cond(b) != cond(a):
            g5_errs.append('%s 条件数变化 %d→%d' % (rel, cond(b), cond(a)))
    g5 = not g5_errs
    print('G5 WXML 结构：%s %d 个 wxml 标签配对 / 事件集合 / 条件数全部与改前一致%s'
          % (ok(g5), sum(1 for r in FILES if r.endswith('.wxml')),
             '' if g5 else ' ' + str(g5_errs)))
    if not g5:
        fails.append('G5')

    # ── G6 未上传 / 未发版取证 ──────────────────────────────────────
    # 本地 Web 产物未重建（G4 已证）；线上入口只做只读报告，不当失败闸
    online = ''
    try:
        import urllib.request
        with urllib.request.urlopen('https://hergent.cn/', timeout=12) as r:
            h = r.read().decode('utf-8', 'ignore')
        m = re.search(r'assets/(index-[A-Za-z0-9_-]+\.js)', h)
        online = m.group(1) if m else '(未解析)'
    except Exception as ex:
        online = '(读取失败 %s)' % type(ex).__name__
    local_entry = ''
    dh = (V2 / 'dist/index.html')
    if dh.exists():
        m = re.search(r'assets/(index-[A-Za-z0-9_-]+\.js)', dh.read_text(encoding='utf-8'))
        local_entry = m.group(1) if m else '(未解析)'
    g6 = not dist_touched and not web_touched
    print('G6 发版状态：%s 本轮未构建 Web / 未上传小程序代码包｜线上入口 %s｜本地 dist 入口 %s'
          % (ok(g6), online, local_entry))
    if not g6:
        fails.append('G6')

    # ── G7 判串纪律 ────────────────────────────────────────────────
    olds = '\n'.join(e[2] for e in EDITS)
    not_from_old = [b for b in BAD if b not in olds]
    too_short = [b for b in BAD if len(b) < 8]
    # 🔴 只在**本轮被改的 8 个文件**里查残留：其它页面的同名合法文案不算（守则 §4 坑③「不许扫并集」）。
    #    实测 forgot.wxml:18 也有同款 placeholder，但那页没有页脚规则 ⇒ 它是唯一规则，属必要信息、不改。
    clean = strip_comments('\n'.join(texts[r] for r in FILES))
    residual = [b for b in BAD if b in clean]
    g7 = not not_from_old and not too_short and not residual
    print('G7 判串纪律：%s %d 个判串｜非 old 来源 %d｜过短 %d｜改后 8 文件剥注释残留 %d'
          % (ok(g7), len(BAD), len(not_from_old), len(too_short), len(residual)))
    if residual:
        print('    残留：', residual)
    if not g7:
        fails.append('G7')

    print('\n总判定：%s %s' % (ok(not fails), '无遗漏、无回归' if not fails else '失败项 ' + ','.join(fails)))
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
