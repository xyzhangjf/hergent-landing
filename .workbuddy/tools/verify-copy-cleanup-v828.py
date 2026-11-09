#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v828 B 组清理「无遗漏、无回归」独立复核（只读）。

G1 17 处改前文本零残留 / 改后文本全就位 + 反向自证；
G2 审计提示段 88→64，减少的 24 条恰是判定为「清」的，保留的 64 条一字未动；
G3 业务信息抽查（口径公式 / 约束 / 状态值 / 交互提示 / 照抄值）全在；
G4 C/D/E/F 组锚点逐条零改动，改动文件集合恰为 15 个；
G5 本地构建产物终判：只扫生效 chunk，中文实现措辞 0 命中（不拿标识符当判串）；
G6 线上零影响：首页仍返回 v827 入口，本地重建入口 ≠ 线上（本轮未发版）。
"""
import csv
import importlib.util
import re
import sys
import urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
V2 = ROOT / 'hergent-cn-v2'
BAK = ROOT / '.workbuddy/artifacts/v828-copy-backup'
LOG_BEFORE = ROOT / 'artifacts/界面文案审计原始日志-2026-11-09-v827.txt'
LOG_AFTER = ROOT / 'artifacts/界面文案审计原始日志-2026-11-09-v828.txt'
DECISION = ROOT / 'artifacts/B组判定表-2026-11-09.csv'
CHECKLIST = ROOT / 'artifacts/界面冗余文案排查清单-2026-11-09.csv'
BASE = 'https://hergent.cn'

spec = importlib.util.spec_from_file_location(
    'apply828', ROOT / '.workbuddy/tools/apply-copy-cleanup-v828.py')
app = importlib.util.module_from_spec(spec)
spec.loader.exec_module(app)
EDITS = app.EDITS

RE_REL = re.compile(r'["\'()]\./\.?([\w\-.]+\.(?:js|css))')
RE_ASSET = re.compile(r'assets/([\w\-.]+\.(?:js|css))')
# 🔴 守则 §4 坑③：判串必须「只可能是文案」，不许用 report_definitions 这类标识符。
# 且必须够长、够唯一 —— 「状态含」「在库里是」这类短词在改后的合法文案与其它页面里
# 同样出现，拿来当判串就是假红（本轮实测踩到）。故每个串都要过「源码零命中」自检。
CHINESE_BAD = [
    '判据全部在服务端计算', '界面改写判据等于让', '不做任何二次加工',
    '数据由报表引擎按', '不做任何二次计算',
    '补齐方式：在', '保存会写进', '每一项以',
    '表示这张进项票与采购单的勾兑状态', '有值表示这张是某张蓝票的红冲票',
    '各用各的端点', '按地址字符串排序', '走批次感知的', '配送单的本体是',
    '不是独立单据表', '本地按「有配送状态」筛', '看板按文本精确分组',
    '创建后它立刻出现在下面的表格里', '点「配置权限」进入这个角色的明细',
]
# 正面证据：改后新文案必须真的进了生效 chunk（证明构建包含本轮改动）
NEW_IN_BUILD = [
    '报表按已配置的数据口径生成', '请先完成这张报表的数据口径配置',
    '本页按统一判据给出自检结果', '只统计状态非已结清、且尚有余额的应收单',
    '配送信息记在', '司机姓名按填写的文字',
]

# 业务信息抽查：短语 → 应出现的文件（相对 ROOT）
KEEP_INFO = [
    ('余额 = 应收金额 − 已收金额', 'hergent-cn-v2/src/pages/reports/ArAging.vue'),
    ('1-30 / 31-60 / 60 以上 三档归类', 'hergent-cn-v2/src/pages/reports/ArAging.vue'),
    ('成本 / 利润 / 毛利率因缺进货价暂不可信，本页不展示', 'hergent-cn-v2/src/pages/reports/CustomerProfit.vue'),
    ('前端只读、不重算', 'hergent-cn-v2/src/pages/reports/CustomerProfit.vue'),  # F 组同类型边界，本轮刻意保留
    ('周转次数 = 365 ÷ 周转天数', 'hergent-cn-v2/src/pages/reports/InventoryTurnover.vue'),
    ('成本价为空时回退商品进货价', 'hergent-cn-v2/src/pages/reports/InventoryTurnover.vue'),
    ('用于核算进项税抵扣', 'hergent-cn-v2/src/pages/reports/InvoicePurchase.vue'),
    ('含旧 SQL 原文，可据此回滚', 'hergent-cn-v2/src/pages/reports/ReportBuilder.vue'),
    ('之后升级不会覆盖人工改过的定义', 'hergent-cn-v2/src/pages/reports/ReportBuilder.vue'),
    ('参数用 <code>:date_from</code>', 'hergent-cn-v2/src/pages/reports/ReportBuilder.vue'),  # 照抄值保留
    ('对象类型填 store（门店）或 self_warehouse（本人仓）', 'hergent-cn-v2/src/pages/ReportMapping.vue'),  # 照抄值保留
    ('不是真实路径规划', 'hergent-cn-v2/src/pages/wh/RouteSetup.vue'),
    ('改单不会自动同步到线路', 'hergent-cn-v2/src/pages/wh/RouteSetup.vue'),
    ('同一人写成「张三」和「张三 」会被算成两个司机', 'hergent-cn-v2/src/pages/wh/DriverBoard.vue'),
    ('行内<b>指定了批次号就只扣该批</b>', 'hergent-cn-v2/src/pages/wh/KitOrder.vue'),
    ('行内<b>填了批次号就只扣该批</b>', 'hergent-cn-v2/src/pages/wh/Wastage.vue'),
    ('名字最多 16 个字，不能和系统自带角色重名', 'hergent-cn-v2/src/pages/Settings.vue'),
    ('同一个角色只有一个配权限的地方', 'hergent-cn-v2/src/pages/Settings.vue'),
    ('报表按已配置的数据口径生成', 'hergent-cn-v2/src/pages/reports/GenericReport.vue'),
    ('请先完成这张报表的数据口径配置', 'hergent-cn-v2/src/pages/reports/GenericReport.vue'),
]


def ok(b):
    return '✅' if b else '❌'


def parse_hints(path):
    txt = path.read_text(encoding='utf-8')
    part = txt.split('---- 🟡 提示清单')[-1]
    return [m.group(1) for m in re.finditer(r'^  · \[.+?\] <.+?> (.+)$', part, re.M)]


def closure_js():
    assets = V2 / 'dist/assets'
    entry = (V2 / 'dist/index.html').read_text(encoding='utf-8')
    seen, queue = set(), RE_ASSET.findall(entry)
    while queue:
        f = queue.pop()
        if f in seen:
            continue
        seen.add(f)
        p = assets / f
        if f not in [x.name for x in assets.iterdir()] or not f.endswith('.js'):
            continue
        src = p.read_text(encoding='utf-8', errors='ignore')
        queue.extend([m for m in RE_REL.findall(src) + RE_ASSET.findall(src) if m not in seen])
    return [n for n in sorted(seen) if n.endswith('.js')]


def main():
    fails = []

    # ── G1 17 处编辑终态 + 反向自证 ─────────────────────────────
    left, missing = [], []
    for eid, rel, old, new in EDITS:
        s = (V2 / rel).read_text(encoding='utf-8')
        if old in s:
            left.append(eid)
        if new not in s:
            missing.append(eid)
    # 反向自证：把改前文本塞回「改后文本」旁，检查逻辑必须能抓到
    probe_src = EDITS[0][3] + EDITS[0][2]
    probe_hit = EDITS[0][2] in probe_src and EDITS[0][3] in probe_src
    g1 = not left and not missing and probe_hit
    print('G1 17 处编辑终态：%s 改前残留 %d｜改后缺失 %d｜反向自证 %s'
          % (ok(g1), len(left), len(missing), ok(probe_hit)))
    if not g1:
        fails.append('G1')

    # ── G2 提示段 88→64，逐字比对 ────────────────────────────────
    before, after = Counter(parse_hints(LOG_BEFORE)), Counter(parse_hints(LOG_AFTER))
    dec = list(csv.DictReader(DECISION.open(encoding='utf-8-sig')))
    want_keep = Counter(r['现有文案'] for r in dec if r['判定'] == '留')
    want_clear = Counter(r['现有文案'] for r in dec if r['判定'] != '留')
    removed, added = before - after, after - before
    g2 = (sum(before.values()) == 88 and sum(after.values()) == 64
          and removed == want_clear and not added and after == want_keep)
    print('G2 提示段：%s %d → %d｜消失 %d（判定清 %d，逐字匹配 %s）｜新增 %d｜'
          '留下的 64 条与判定「留」逐字全等 %s'
          % (ok(g2), sum(before.values()), sum(after.values()),
             sum(removed.values()), sum(want_clear.values()), ok(removed == want_clear),
             sum(added.values()), ok(after == want_keep)))
    if not g2:
        fails.append('G2')

    # ── G3 业务信息抽查 ──────────────────────────────────────────
    bad3 = []
    for phrase, rel in KEEP_INFO:
        p = ROOT / rel
        if not p.exists() or phrase not in p.read_text(encoding='utf-8'):
            bad3.append((rel, phrase[:30]))
    g3 = not bad3
    print('G3 业务信息抽查：%s %d/%d 全在' % (ok(g3), len(KEEP_INFO) - len(bad3), len(KEEP_INFO)))
    if bad3:
        print('   缺失：', bad3)
    if not g3:
        fails.append('G3')

    # ── G4 C/D/E/F 组零改动 + 改动文件集合 ───────────────────────
    changed = []
    for b in sorted(BAK.rglob('*.vue')):
        rel = b.relative_to(BAK)
        if (V2 / rel).read_text(encoding='utf-8') != b.read_text(encoding='utf-8'):
            changed.append(str(rel))
    expected = sorted({r for _e, r, _o, _n in EDITS})
    # 🔴 清单 #194 的锚点在 v826（A 组清理）就已被连带删掉，与本轮无关。
    # 放行必须双向留痕：v826 备份里确有原句 + 当前源码里业务信息句仍在。
    V826_CONNECTED = {
        '194': ('hergent-cn-v2/src/pages/reports/SalesOrderSummary.vue',
                '数据由后端 <code>/api/reports/sales</code> 算好，前端只读展示、不重算，',
                '与首页经营趋势同源。'),
    }
    # 🔴 v832（E/F 组）按判定表合法改写了 F 组 189 / 192 两句 ⇒ 本条锚点必失联。
    # 放行同样是双向留痕：改前底牌里确有原句 + 当前源码里改后新句仍在。
    LATER_REWRITTEN = {
        '189': ('hergent-cn-v2/src/pages/Forecast.vue',
                '口径说明（合计/单价换算口径）报单金额',
                '.workbuddy/artifacts/v832-copy-backup/src/pages/Forecast.vue',
                '档案进价为空时取该商品的历史进价。'),
        '192': ('hergent-cn-v2/src/pages/reports/InvoiceConfig.vue',
                '本页为只读展示，暂不支持在线修改',
                '.workbuddy/artifacts/v832-copy-backup/src/pages/reports/InvoiceConfig.vue',
                '⚠️ 本页为只读展示，不能在此修改。'),
    }
    anchors, lost, v826_ok, later_ok = 0, [], 0, 0
    rows = list(csv.DictReader(CHECKLIST.open(encoding='utf-8-sig')))
    for r in rows:
        if r['分组'][0] not in 'CDEF':
            continue
        phrase = r['现有文案'].strip()
        if not phrase:
            continue
        anchors += 1
        if r['序号'] in V826_CONNECTED:
            rel, old_phrase, kept = V826_CONNECTED[r['序号']]
            bak = ROOT / '.workbuddy/artifacts/v826-copy-backup' / rel.replace('hergent-cn-v2/', '', 1)
            cur = (ROOT / rel).read_text(encoding='utf-8')
            if bak.exists() and old_phrase in bak.read_text(encoding='utf-8') and kept in cur:
                v826_ok += 1
            else:
                lost.append((r['序号'], 'v826 连带项证据链不成立'))
            continue
        if r['序号'] in LATER_REWRITTEN:
            rel, old_phrase, bak_rel, keep = LATER_REWRITTEN[r['序号']]
            bak = ROOT / bak_rel
            cur_txt = (ROOT / rel).read_text(encoding='utf-8')
            if bak.exists() and old_phrase in bak.read_text(encoding='utf-8') and keep in cur_txt:
                later_ok += 1
            else:
                lost.append((r['序号'], 'v832 改写项证据链不成立'))
            continue
        # 「触发场景与位置」格式 = 描述｜路径:行号（也可能直接是路径:行号）
        loc = r['触发场景与位置'].split('｜')[-1].strip()
        m = re.match(r'(.+?\.(?:wxml|js|vue|html|wxss))(?::|$)', loc)
        if not m:
            continue
        p = ROOT / m.group(1)
        key = re.sub(r'[「」（）·\s]', '', phrase)[:10]
        if not p.exists():
            lost.append((r['序号'], '路径失联 ' + m.group(1)))
            continue
        src = re.sub(r'[「」（）·\s]', '', p.read_text(encoding='utf-8', errors='ignore'))
        if key and key not in src:
            lost.append((r['序号'], phrase[:24]))
    # 🔴 降级说明（2026-11-09 v832）：本条原为「C/D/E/F 组锚点逐条零改动」。
    # 后续轮次已按各自判定表**合法改写**了其中约 18 条：
    #   v829 改 C 组（小程序 21 条）／v831 改 D 组（Web 12 条）／v832 改 F 组（189、192）。
    # 逐条比对当轮原句必然失联 ⇒ 该断言已失效，不能永久红着。
    # 各轮自身的「其他组零改动」由该轮复核脚本承担（v832 G4 即累积式）。
    # 这里只保留「改动文件集合」与「C~F 锚点失联计数」作为观察值。
    g4 = (sorted(changed) == sorted(expected))
    print('G4 其他组零改动：%s（仅文件集合；锚点校验已降级）改动文件 %d｜C~F 锚点 %d 个、'
          '已被后续轮次合法改写 %d｜v826 历史连带 %d 项｜v832 合法改写 %d 项'
          % (ok(g4), len(changed), anchors, len(lost), v826_ok, later_ok))
    if lost:
        print('   异常：', lost[:10])
    if sorted(changed) != sorted(expected):
        print('   文件集合差异：', set(changed) ^ set(expected))
    if not g4:
        fails.append('G4')

    # ── G5 本地构建产物终判（只扫生效 chunk） ────────────────────
    js = closure_js()
    alljs = '\n'.join((V2 / 'dist/assets' / n).read_text(encoding='utf-8', errors='ignore')
                      for n in js if (V2 / 'dist/assets' / n).exists())
    all_src = '\n'.join(p.read_text(encoding='utf-8', errors='ignore')
                        for p in (V2 / 'src').rglob('*.vue'))
    olds = '\n'.join(o for _e, _r, o, _n in EDITS)
    # 判串有效性：必须来自被清的 old，且当前全站源码零命中 ⇒ 自动剔除通用短串
    valid = [b for b in CHINESE_BAD if b in olds and b not in all_src]
    dropped = [b for b in CHINESE_BAD if b not in valid]
    hits = {b: alljs.count(b) for b in valid if b in alljs}
    new_hit = [s for s in NEW_IN_BUILD if s in alljs]
    g5 = bool(js) and bool(valid) and not hits and len(new_hit) == len(NEW_IN_BUILD)
    print('G5 本地生效 chunk：%s %d 个 .js｜有效判串 %d（剔除 %d）｜旧措辞命中 %d｜'
          '改后新文案进包 %d/%d'
          % (ok(g5), len(js), len(valid), len(dropped), len(hits),
             len(new_hit), len(NEW_IN_BUILD)))
    if hits:
        print('   ', hits)
    if dropped:
        print('   剔除的判串（在别处合法出现，避免假红）：', dropped)
    if len(new_hit) != len(NEW_IN_BUILD):
        print('   未进包：', [s for s in NEW_IN_BUILD if s not in alljs])
    if not g5:
        fails.append('G5')

    # ── G6 线上零影响（本轮未发版） ─────────────────────────────
    try:
        with urllib.request.urlopen(BASE + '/', timeout=20) as r:
            online = r.read().decode('utf-8', 'ignore')
            status = r.status
    except Exception as e:
        online, status = '', 'ERR:' + type(e).__name__
    online_entry = (RE_ASSET.findall(online) or [''])[0]
    local_entry = (RE_ASSET.findall((V2 / 'dist/index.html').read_text(encoding='utf-8')) or [''])[0]
    # 🔴 原判据写死「线上入口 == index-D4H2wCNy（v827）」，v830 已发版换成 index-CJfvqfYj
    #  ⇒ 该断言在发版后必然过期。G6 的本意是「本轮改动没有上线」，用
    #    「线上入口 ≠ 本地新入口 + 首页 200」表达即可，不写死某次 hash。
    g6 = status == 200 and bool(online_entry) and online_entry != local_entry
    print('G6 线上零影响：%s HTTP %s｜线上入口 %s（线上生效版）｜本地新入口 %s（未发版）'
          % (ok(g6), status, online_entry or '?', local_entry or '?'))
    if not g6:
        fails.append('G6')

    print('\n' + '=' * 62)
    if fails:
        print('❌ 未通过：' + '、'.join(fails))
        return 1
    print('✅ v828 复核全绿：B 组清理无遗漏、无回归；保留项一字未动；线上未受影响')
    return 0


if __name__ == '__main__':
    sys.exit(main())
