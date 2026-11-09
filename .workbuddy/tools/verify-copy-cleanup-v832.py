#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""E/F 组清理独立复核（v832）—— 无遗漏、无回归

G1 终态：3 处 old 零残留 / new 恰 1 次
G2 反向自证：把 new 逆替换回 old 后，与改前底牌逐字节一致
G3 业务信息：口径公式 11 项 + 只读告知全部保留
G4 范围：相对 v831 底牌只有这 2 个文件变化；C 组小程序未回退；E 组板未动
G5 构建产物：生效 chunk 旧实现串 0 命中、新文案进包
G6 审计器：违规 0
G7 判串纪律：判串须来自被清的 old、不得是通用短词
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
V2 = ROOT / 'hergent-cn-v2'
BAK = ROOT / '.workbuddy/artifacts/v832-copy-backup'
BAK_PREV = ROOT / '.workbuddy/artifacts/v831-copy-backup'
MP = ROOT / 'forecast-order-miniprogram-20260812T023419087Z/miniprogram'
AUDIT_LOG = ROOT / 'artifacts/界面文案审计原始日志-2026-11-09-v832.txt'

FILES = ['src/pages/Forecast.vue', 'src/pages/reports/InvoiceConfig.vue']
EDITS = [
    ('F189a', 'src/pages/Forecast.vue',
     '档案进价为空时回退到档案里的历史进价列。',
     '档案进价为空时取该商品的历史进价。'),
    ('F189b', 'src/pages/Forecast.vue',
     '档案缺则按规格串解析（如「250g*24瓶」=24、纯数字规格「12」=12）。',
     '档案里没填每箱数时，按商品规格自动换算。'),
    ('F192', 'src/pages/reports/InvoiceConfig.vue',
     '      <p>⚠️ 本页为只读展示，暂不支持在线修改。配置开票平台属后续集成工作。</p>\n',
     '      <p>⚠️ 本页为只读展示，不能在此修改。</p>\n'),
]

# 🔴 判串纪律（守则 §4 坑③）：判串必须「只可能来自被清的这一句」。
#    「历史进价列」在商品档案页 ProductArchive.vue 有 6 处**用户可见列名** ⇒ 不可当判串；
#    「规格串」同理出现在代码注释 ⇒ 用完整句片段。
OLDS = ['回退到档案里的历史进价列', '档案缺则按规格串解析', '暂不支持在线修改', '属后续集成工作']
NEWS = ['取该商品的历史进价', '按商品规格自动换算', '不能在此修改']

FAILS = []


def ok(b):
    return '✅' if b else '❌'


def cur(rel):
    return (V2 / rel).read_text(encoding='utf-8')


def old(rel):
    return (BAK / rel).read_text(encoding='utf-8')


def old_of(eid, rel):
    return dict((e[0], e[2]) for e in EDITS)[eid]


def closure_js():
    """从 dist/index.html → 入口 js → 入口引用到的全部 chunk 文件名"""
    idx = (V2 / 'dist/index.html').read_text(encoding='utf-8')
    m = re.search(r'assets/(index-[A-Za-z0-9_-]+\.js)', idx)
    if not m:
        return [], ''
    entry = m.group(1)
    src = (V2 / 'dist/assets' / entry).read_text(encoding='utf-8', errors='ignore')
    names = set(re.findall(r'[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8}\.js', src))
    names.add(entry)
    names = {n for n in names if (V2 / 'dist/assets' / n).exists()}
    return sorted(names), entry


def main():
    print('=' * 68)
    print('E/F 组清理复核 v832')
    print('=' * 68)

    # ── G1 终态 ────────────────────────────────────────────────
    bad = []
    for eid, rel, _o, new in EDITS:
        o = old_of(eid, rel)
        t = cur(rel)
        if t.count(o) != 0 or t.count(new) != 1:
            bad.append('%s old=%d new=%d' % (eid, t.count(o), t.count(new)))
    g1 = not bad
    print('G1 终态：%s %d 处编辑 / %d 文件%s' % (ok(g1), len(EDITS), len(FILES),
                                           '' if g1 else '  ' + '; '.join(bad)))
    if not g1:
        FAILS.append('G1')

    # ── G2 反向自证 ────────────────────────────────────────────
    revert = {r: cur(r) for r in FILES}
    for eid, rel, _o, new in EDITS:
        o = old_of(eid, rel)
        revert[rel] = revert[rel].replace(new, o, 1)
    diff = [r for r in FILES if revert[r] != old(r)]
    g2 = not diff
    print('G2 反向自证：%s 逆替换后与改前底牌%s' % (ok(g2), '逐字节一致' if g2 else '不一致：' + str(diff)))
    if not g2:
        FAILS.append('G2')

    # ── G3 业务信息保留 ────────────────────────────────────────
    f = cur('src/pages/Forecast.vue')
    MUST_F = ['报单金额 = 最终下单数量（箱）× 单价（进价/箱）',
              '单价(进价/箱) = 商品档案的进价',
              '本身就是「元/箱」', '不再乘任何换算',
              '每箱数（= 每箱有几个报单单位）',
              '取商品档案的单位换算',
              '合计(箱) = ', '可为小数', '报 3 瓶 ÷ 24 瓶/箱 = 0.125 箱',
              '不足一箱按一箱', '厂商不拆零发货', '加单(箱)', '最终下单(箱)']
    inv = cur('src/pages/reports/InvoiceConfig.vue')
    MUST_I = ['本页为只读展示', '不能在此修改',
              '开票配置项。', '每一项对应一个配置名称（如税号、开票平台）']
    miss = [x for x in MUST_F if x not in f] + [x for x in MUST_I if x not in inv]
    g3 = not miss
    print('G3 业务信息：%s 口径公式 %d/%d + 只读告知 %d/%d%s'
          % (ok(g3), len(MUST_F) - len([x for x in MUST_F if x not in f]), len(MUST_F),
             len(MUST_I) - len([x for x in MUST_I if x not in inv]), len(MUST_I),
             '' if g3 else '  缺失：' + str(miss)))
    if not g3:
        FAILS.append('G3')

    # ── G4 范围 ────────────────────────────────────────────────
    # 4a 相对本轮改前底牌（v832，= v831 完成后状态），只有这 2 个文件发生变化
    changed = []
    if BAK.exists():
        for b in sorted(BAK.rglob('*.vue')):
            rel = str(b.relative_to(BAK))
            if (V2 / rel).read_text(encoding='utf-8') != b.read_text(encoding='utf-8'):
                changed.append(rel)
    g4a = sorted(changed) == sorted(FILES)
    # 4b C 组小程序未回退
    C_EDITS = [('pages/fill/fill.wxml', '如暂无数据', None)]
    c_ok = True
    c_detail = []
    try:
        import importlib.util
        spec = importlib.util.spec_from_file_location(
            'v829', ROOT / '.workbuddy/tools/apply-copy-cleanup-v829.py')
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        crels = sorted({e[1] for e in m.EDITS})
        ctext = '\n'.join((MP / r).read_text(encoding='utf-8') for r in crels)
        for e in m.EDITS:
            if e[2] and e[2] in ctext:
                c_ok = False
                c_detail.append('残留 %s' % e[2][:26])
            if e[3] and e[3] not in ctext:
                c_ok = False
                c_detail.append('缺失 %s' % e[3][:26])
    except Exception as ex:  # noqa: BLE001
        c_ok = False
        c_detail.append('取 C 组编辑集失败 %s' % ex)
    # 4c E 组板未被改动（应仍含原说明）
    E_ANCHORS = [
        ('artifacts/汇总总表长名全称预览-v824.html', '静态模拟（非真机截图）'),
        ('artifacts/汇总总表长名全称预览-v824.html', '交互口径：长名'),
        ('artifacts/汇总总表长名全称预览-v824.html', '不动清单：合计列'),
        ('artifacts/填报页实施预览-v820.html', '静态模拟（非真机截图）'),
        ('artifacts/小程序两页实施预览-v822.html', '不动清单：品牌色'),
        ('artifacts/小程序三页成套改版稿-2026-11-08.html', '默认只露 2 条'),
    ]
    e_lost = [f'{p}::{k}' for p, k in E_ANCHORS
              if not (ROOT / p).exists() or k not in (ROOT / p).read_text(encoding='utf-8')]
    g4 = g4a and c_ok and not e_lost
    print('G4 范围：%s 相对改前底牌变化 %d 文件%s｜C 组小程序%s｜E 组 6 锚点失联 %d'
          % (ok(g4), len(changed),
             '（=预期 2）' if g4a else '（预期 2，实际 %s）' % changed,
             '未回退' if c_ok else '异常 ' + str(c_detail[:3]), len(e_lost)))
    if not g4:
        FAILS.append('G4')

    # ── G5 构建产物 ────────────────────────────────────────────
    js, entry = closure_js()
    blobs = ['\n'.join((V2 / 'dist/assets' / n).read_text(encoding='utf-8', errors='ignore')
                       for n in js)]
    alljs = blobs[0] if blobs else ''
    hits = {x: alljs.count(x) for x in OLDS if x in alljs}
    missn = [x for x in NEWS if x not in alljs]
    g5 = bool(js) and not hits and not missn
    print('G5 构建产物：%s 生效 %d 个 chunk（入口 %s）｜旧串命中 %d｜新文案缺 %d'
          % (ok(g5), len(js), entry, len(hits), len(missn)))
    if hits:
        print('    旧串：', hits)
    if missn:
        print('    缺：', missn)
    if not g5:
        FAILS.append('G5')

    # ── G6 审计器 ──────────────────────────────────────────────
    g6 = False
    d = ''
    if AUDIT_LOG.exists():
        t = AUDIT_LOG.read_text(encoding='utf-8')
        # 🔴 必须锚定总结行；反例自证段也有「违规 2 处 / 5 处」，裸 search 会抓错
        m = re.search(r'扫描 \d+ 个 \.vue：🔴 违规 (\d+) 处', t)
        g6 = bool(m) and m.group(1) == '0' and '✅ 干净' in t
        d = ('总结行违规 %s 处' % m.group(1)) if m else '未解析到总结行'
    else:
        d = '日志缺失'
    print('G6 审计器 FULL：%s %s' % (ok(g6), d))
    if not g6:
        FAILS.append('G6')

    # ── G7 判串纪律 ────────────────────────────────────────────
    src_all = '\n'.join(cur(r) for r in FILES)
    not_from_old = [x for x in OLDS if all(x not in old_of(e[0], e[1]) for e in EDITS)]
    too_short = [x for x in OLDS if len(x) < 4]
    residual = [x for x in OLDS if x in src_all]
    g7 = not not_from_old and not too_short and not residual
    print('G7 判串纪律：%s %d 个判串｜非 old 来源 %d｜过短 %d｜源码残留 %d'
          % (ok(g7), len(OLDS), len(not_from_old), len(too_short), len(residual)))
    if not g7:
        FAILS.append('G7')

    print('-' * 68)
    if FAILS:
        print('❌ 未通过：%s' % '、'.join(FAILS))
        return 1
    print('✅ 总判定：无遗漏、无回归')
    return 0


if __name__ == '__main__':
    sys.exit(main())
