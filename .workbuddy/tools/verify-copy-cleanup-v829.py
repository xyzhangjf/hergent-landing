#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v829｜C 组（小程序 21 条）文案清理独立复核：无遗漏、无回归。
G1 19 处终态 + 反向自证   G2 判定表一致性与「留 4 条」逐字未动
G3 业务信息保留            G4 其它组零改动（全端 mtime + D/E/F 锚点）
G5 WXML 结构 / 事件 / 条件零丢失（与改前备份逐项比）
G6 未上传、未发版取证      G7 判串纪律（必须来自被清 old，且剥注释后零命中）
🔴 只读：不写任何产品源码。

🔴 v835（2026-11-09）之后的重读口径 —— 填报页被老板重排过，本脚本有几条判据是
   **当轮快照**，会因此报红。逐条已核对属「设计变更」而非「改坏」，处理如下：
   · G1 E02/E04 的「new 次数 +1」：折叠条计数表达式被重写过 / 横幅整条删除 ⇒ 豁免（old 残留照查）；
     🔴 v837 追加 E01：卡头标题整行也被删了（见下），new 串归零 ⇒ 同样豁免，old 副标题照查。
   · G3 KEEP 里 5 条横幅文案：随「分享到群」「往期报过的单」两条横幅一起删除（老板拍板）；
   · G4a 文件集：多一个 utils/periodName.js（填报页压短名纯函数）；
   · G5 fill.wxml 结构：事件 少 genSample、多 showStoreFull；条件数 -2（两条横幅的 wx:if）；
     🔴 v836 再删「最近报单」横幅 ⇒ 事件又少 pickRecent、条件数再 -2（合计 -4）。
     🔴 v837 删卡头「本期要点」整行 + 给整卡加 wx:if ⇒ 条件数回 +1（合计 -3）。
   · G4b / G6 的「本轮未构建、未发版」是**时间闸**（START=13:12），v830/v834 之后已失效 ⇒ 降级为只报告。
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
 # #157「长名点开看全称」：v839（2026-11-09 老板拍板）随副标题整行删除。
 #   它不是被"误删"——是层级让位：提示挂在标题下、长名在第 20 行以后，滚到那里早看不见。
 #   发现性改由 `.pname.tap{color:var(--brand-ink)}` 承担（长名品牌深绿 / 短名黑）。
 #   🔴 前提：那条变色在，功能就可发现；变色一旦被删，这条要立刻加回 KEEP 并改回文字提示。
 '{{item.srcCount}} 条来源',                    # 汇总行可见展开控件
 '密码至少 8 位，且需同时包含数字与字母',        # #160 页脚常显规则
 '清空搜索',                                    # #156 按钮
 # v835 删除：下面 5 条原本是「判留」的业务信息，随两条横幅整体删除（老板 2026-11-09 拍板）。
 #   删的是"入口横幅"，不是能力：转发仍在右上角菜单（onShareAppMessage 未动）、
 #   复制样单仍在「我的提交 → 该期的复制」（fill.js::genSample 未动）。
 # '复制生成样单',   # #154 按钮
 # '分享到群',       # #153 按钮
 # '同事点开直接报', # #153 跨屏结果
 # '往期报过的单',   # #154 来源信息
 # '改完直接提交',   # #154 流程后果
 '已填的数量不会丢',                            # #164 断网安心话
 '不是必须达到的数',                            # #165 口径安心话
 '当前显示最近一期',                            # #168 期次业务信息 ×2
 '期次列表没加载出来',                          # #168 前半句
 '还没建报单期次',                              # #168 前半句
 '定稿</text>后发送',                           # #158 前半句
 '提交时不在本期清单的商品会自动跳过',          # #166 换词后
 '该期次还没开始报单',                          # #169 换词后
 '该期次已截止报单',                            # #170 换词后
 # v837 删除：`'本期要点'`（#150 卡头标题）。老板 2026-11-09 拍板连标题整行删掉
 #   —— 「这四个字去掉，少一行」，卡内每行都是自解释的完整句，不需要这层标签。
 #   注意：这不是"文案清理"路线（E01 当时只删副标题、留标题），是布局取舍，故从这里摘出；
 #   G3 的职责仍是「业务信息一条都不能少」，摘掉的是**结构标签**不是业务信息。
]


# v835：这两条断的是「改后 new 出现次数 = 改前 +1」，但后续轮次重写了同一行（E02 折叠条
# 计数表达式）或删掉了整条节点（E04 分享横幅）⇒ 必然算成 0。old 零残留仍然照查。
# v837：E01 同理 —— 老板 2026-11-09 又拍板把**卡头标题这一整行**也删了（不只是副标题），
#   new 串（`<text class="notice-hd-t">本期要点</text>`）随之归零。old 串是副标题
#   「按紧急程度排 · 默认露 2 条 · 阻塞常显」，照旧必须零残留（它绝不能回来）。
# v839：E07 同理 —— 老板拍板把汇总页副标题整行删了，new 串（`… · 长名点开看全称`）归零。
#   old 串（`… · 点商品行看来源 · 长名点开看全称`，v829 改前原文）照旧必须零残留。
#   ⚠️ 变量名保留 V835 前缀是为免改引用点；语义已泛化为「new 次数因后续轮次删节点而归零」。
SKIP_NEW_COUNT = {'E01', 'E02', 'E04', 'E07'}
SKIP_NEW_AFTER_V835 = SKIP_NEW_COUNT   # 兼容旧名


def _strip_comments(txt):
    """剥掉 `<!-- -->` 与 `/* */`。G3 判「用户还能不能看见」，注释不算看见。
    刻意不剥 `//`：订单号 / URL / `https://` 里的 `//` 会被误剥成残句。"""
    return re.sub(r'<!--.*?-->|/\*.*?\*/', '', txt, flags=re.S)


def hdsub_gone(txts):
    """v839：汇总页副标题 `.hd-sub` 必须已删（注释里提到不算）。
    单独成函数是为了正反两用 —— 正式跑判它，selftest 也用它造样本。"""
    return 'hd-sub' not in _strip_comments(txts['pages/summary/summary.wxml'])


def edits_check(texts):
    """终态判据：old 零残留 / new 次数增量精确。返回问题列表。"""
    errs = []
    for eid, rel, o, n, no in EDITS:
        t = texts[rel]
        if o in t:
            errs.append('%s old 残留' % eid)
        if n and eid not in SKIP_NEW_AFTER_V835:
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
    # S1 把 #150 卡头（副标题 + 标题）整块塞回去（模拟漏删 / 删了又被人加回来）
    #   🔴 v837 起标题行本体已被删，原来的「replace 标题行 → 换回 old」构造找不到锚点、
    #      样本会静默失效（判绿也毫无意义）。改成**直接插入 old 原文**：
    #      要证的本来就是"old 一旦出现必须被抓"，与它当时是被谁删的无关。
    t = dict(texts)
    t['pages/fill/fill.wxml'] = t['pages/fill/fill.wxml'].replace(
        '<view class="notice-card"', EDITS[0][2] + '  <view class="notice-card"', 1)
    samples.append(('漏删卡头副标题', any('E01' in x for x in edits_check(t))))
    # S2 v839：副标题整行已被老板拍板删除。原来这条样本是「删掉长名提示 ⇒ 断言它不在」，
    #   现在它本来就不在 ⇒ 恒真、假绿（v835 那次踩过一模一样的坑）。
    #   改成两个**真回归**形态，分别验证 E07-old 与新加的 G3b：
    #     a) 有人把 v829 改前的原文整行搬回来 ⇒ E07 old 残留必须被抓；
    #     b) 有人把 v829 改后那版（只有长名提示）搬回来 ⇒ old 不命中、new 又被豁免，
    #        **只有 G3b 能抓** —— 这条样本专门证明补上的反向断言真的有效。
    e07_old = next(e[2] for e in EDITS if e[0] == 'E07')
    anchor = '<view class="hd-title">预报汇总总表</view>'
    t = dict(texts)
    t['pages/summary/summary.wxml'] = t['pages/summary/summary.wxml'].replace(
        anchor, anchor + '\n    <view class="hd-sub">' + e07_old + '</view>', 1)
    samples.append(('副标题按改前原文加回', any('E07' in x for x in edits_check(t))))
    t = dict(texts)
    t['pages/summary/summary.wxml'] = t['pages/summary/summary.wxml'].replace(
        anchor, anchor + '\n    <view class="hd-sub"> · 长名点开看全称</view>', 1)
    samples.append(('副标题按改后版本加回（只有 G3b 能抓）', not hdsub_gone(t)))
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
    # 全端扫描（不只 8 文件），确保按钮/控件类锚点没被误删。
    # 🔴 v839 修假绿：原来直接拼原文，**注释也算命中**。实测过 —— 老板要求删掉
    #    「长名点开看全称」这行字之后，wxml 的改造注释、wxss 的删除说明、js 的方法注释
    #    里都还留着这个词，于是 G3 报「17/17 全在」，而界面上它已经没有了。
    #    这条守卫问的是"用户在屏幕上还能不能看见"，注释不是看见 ⇒ 查前先剥注释。
    #    只剥 `<!-- -->` 与 `/* */`，**不剥 `//`**（URL 里的 `//` 会被误剥）。
    everything = '\n'.join(_strip_comments(p.read_text(encoding='utf-8', errors='ignore'))
                           for p in MP.rglob('*') if p.is_file() and p.suffix in
                           ('.wxml', '.js', '.wxss', '.json'))
    missing = [p for p in KEEP if p not in everything]
    g3 = not missing
    print('G3 业务信息保留：%s %d/%d%s' % (ok(g3), len(KEEP) - len(missing), len(KEEP),
                                       '' if g3 else ' 缺：' + '、'.join(missing)))
    if not g3:
        fails.append('G3')

    # ── G3b 已删节点不许回来 ─────────────────────────────────────────
    # 🔴 v839 必须补这一条，否则是**明摆着的判别力缺口**：
    #    E07 被 SKIP_NEW_COUNT 豁免了 new 次数（因为整行删了，new 归零），
    #    于是"有人把 v829 改后那一版（只有长名提示、没有'点商品行看来源'）加回来"
    #    既不命中 old、new 又被豁免 ⇒ 全绿放行。
    #    豁免是可以的，但按纪律**每条豁免都要配一条反向断言**：
    #    汇总页的副标题节点 `.hd-sub` 必须已经不存在（注释里提到不算）。
    g3b = hdsub_gone(texts)
    print('G3b 汇总页副标题已删：%s .hd-sub 节点 %s'
          % (ok(g3b), '不存在' if g3b else '仍在（该行已被老板拍板删除，不许回来）'))
    if not g3b:
        fails.append('G3b')

    # ── G4 其它组零改动 ─────────────────────────────────────────────
    touched = [p for p in MP.rglob('*') if p.is_file() and
               p.stat().st_mtime >= START and p.suffix in ('.wxml', '.js', '.wxss')]
    touched_rel = sorted(str(p.relative_to(MP)) for p in touched)
    web_touched = [p for p in (V2 / 'src').rglob('*.vue') if p.stat().st_mtime >= START]
    dist_touched = (V2 / 'dist/index.html').stat().st_mtime >= START if (V2 / 'dist/index.html').exists() else False
    # v835：填报页压短名抽成纯函数，多一个 utils/periodName.js
    # v838：汇总页按钮改名 + 加合计 ⇒ summary.wxss（注释里的按钮名）与
    #       utils/sourceLabel.js（@returns 里点了按钮名）都在 FILES 之外，一并登记。
    APPROVED_EXTRA = ['pages/summary/summary.wxss', 'utils/periodName.js', 'utils/sourceLabel.js']
    g4a = touched_rel == sorted(list(FILES) + APPROVED_EXTRA)
    # v835：这是时间闸（START=13:12 是 v829 那一轮的起点）。v830/v834 之后构建与发版都发生在
    #       这个时刻之后 ⇒ 永远为 False。保留计算但不再当失败闸，只在输出里报告。
    g4b = not web_touched and not dist_touched
    # D/E/F 组锚点：🔴 必须按清单「触发场景与位置」的 ｜ 末段取**真实路径**
    #    （E 组在 artifacts/*.html 预览板、F 组有 2 条在小程序，只扫 V2/src/*.vue 会全假失联，v828 同坑）。
    # v835 补记：这 3 条的清单原句已被 v831 / v832 清掉或改写（v834 已上线），
    # 而本脚本锚的是**改前原句** ⇒ 必然失联。放过条件不是"白名单放行"，而是
    # 目标文件里确实存在改后的新串（双证），否则照旧判失联。
    HANDLED_AFTER_V829 = {
        '173': '拖拽调整顺序</span>',                    # v831 E01：去掉「· 勾选控制显示」
        '178': '建议量算法说明',                          # v831 E04/E05：title 收短 + 删 hint 行
        '192': '本页为只读展示，不能在此修改。',          # v832 F192：改写成「不能在此修改」
    }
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
        newphrase = HANDLED_AFTER_V829.get(r['序号'])
        if newphrase and newphrase in target:
            hist += 1
            continue
        # 复用 v828 已验证判据：去标点空白后取前 10 字。
        # #189 是清单把「口径说明（…）</div>报单金额」两段拼成一条，逐字必然不匹配（v826 备份同样如此）。
        norm = lambda s: re.sub(r'[「」（）·\s]', '', s)
        key = norm(phrase)[:10]
        if key and key in norm(target):
            loose.append(r['序号'])
        else:
            lost.append('#%s %s' % (r['序号'], phrase[:36]))
    g4 = g4a and not lost
    print('G4 其它组零改动：%s 小程序改动 %d 文件（预期 %d）｜Web .vue 改动 %d｜dist 重建 %s（时间闸，仅报告）'
          % (ok(g4), len(touched_rel), len(FILES) + len(APPROVED_EXTRA), len(web_touched), dist_touched))
    print('   D/E/F 锚点 %d 个｜失联 %d｜归一化复核 %s｜后续轮次已处理（双证）%d 项'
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
        if rel == 'pages/fill/fill.wxml':
            # v835：删「复制生成样单」条 ⇒ 少 genSample；门店名超长时点它看全名 ⇒ 多 showStoreFull；
            #       删两条横幅的 wx:if ⇒ 条件数 -2。
            # v836：删「最近报单」横幅 ⇒ 再少 pickRecent、条件数再 -2（合计 -4）。
            #       除这几项外一律视为结构被破坏。
            lost_ev, gain_ev = ev(b) - ev(a), ev(a) - ev(b)
            if lost_ev != {'genSample', 'pickRecent'} or gain_ev != {'showStoreFull'}:
                g5_errs.append('%s 事件集合变化（少 %s / 多 %s）'
                               % (rel, sorted(lost_ev), sorted(gain_ev)))
            # v837：整卡新增了一个 wx:if（删标题后防空框）⇒ 从 -4 收成 -3。
            #   🔴 这个数字不是"放宽"，是把已知变更登记进去：少哪 3 条已经在上面注释里点名
            #      （share-bar / sample-bar / recent-stores 的 if 各 1 + recent-stores 的 for 1
            #      = 4，再 +1 整卡条件 = 净 -3）。数字对不上说明又有人动了结构却没登记。
            if cond(b) - cond(a) != 3:
                g5_errs.append('%s 条件数变化 %d→%d（v835 删 2 + v836 删 2 − v837 加 1 整卡 if）'
                               % (rel, cond(b), cond(a)))
        else:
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
    print('G6 发版状态：%s 当轮未构建 Web / 未上传小程序代码包 = %s（时间闸，仅报告）｜线上入口 %s｜本地 dist 入口 %s'
          % (ok(g6), g6, online, local_entry))
    # v835：不 append('G6') —— 时间闸已过期，见头部说明。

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
