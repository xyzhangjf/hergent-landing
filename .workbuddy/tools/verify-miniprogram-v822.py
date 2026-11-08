#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v822 守卫：小程序三页第 2 稿落地（汇总总表 + 我的提交）。

检查项：
  G1 wxml 标签配对（栈式，忽略注释/自闭合）
  G2 所有 bind* 事件在对应 js 中有方法，且改前事件零丢失
  G3 改前条件/循环判据零丢失（wx:if 条件字符串按集合比对）
  G4 wx:if → wx:elif → wx:else 链连续，中间不得插元素节点
  G5 「一键复制表格」函数逐字未变（仅允许 C 阶段的 sourceLabel 参数变化）
  G6 合规与结构：备案号常显可点、tabBar 项数不变、无第三个 tab
  G7 新增方法有实现、新增 data 字段有默认值、展开状态默认值 false
  G8 新增样式不引入硬编码品牌色，品牌变量仍在用
  --selftest 反向自证：故意改坏 6 处，必须由对应规则抓到

用法：python3 .workbuddy/tools/verify-miniprogram-v822.py [--selftest]
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MP = ROOT / 'forecast-order-miniprogram-20260812T023419087Z' / 'miniprogram'
BAK_SUM = ROOT / '.workbuddy' / 'artifacts' / 'v821-source-backup'
BAK_MINE = ROOT / '.workbuddy' / 'artifacts' / 'v822-mine-backup'

TARGETS = [
    ('summary', MP / 'pages/summary/summary.wxml', MP / 'pages/summary/summary.js',
     MP / 'pages/summary/summary.wxss', BAK_SUM / 'summary.wxml', BAK_SUM / 'summary.js'),
    ('mine', MP / 'pages/mine/mine.wxml', MP / 'pages/mine/mine.js',
     MP / 'pages/mine/mine.wxss', BAK_MINE / 'mine.wxml', BAK_MINE / 'mine.js'),
]


def read(p):
    return p.read_text(encoding='utf-8')


def strip_comments(s):
    s = re.sub(r'<!--.*?-->', '', s, flags=re.S)
    s = re.sub(r'/\*.*?\*/', '', s, flags=re.S)
    return s


def check_pair(wxml):
    """栈式配对；返回 (ok, 首个错误)。"""
    s = strip_comments(wxml)
    toks = re.findall(r'<(/?)([a-zA-Z][\w-]*)([^>]*?)(/?)>', s)
    stack = []
    for closing, tag, attrs, selfclose in toks:
        if selfclose or tag in ('image', 'input', 'import', 'include', 'wxs'):
            continue
        if not closing:
            stack.append(tag)
        else:
            if not stack or stack[-1] != tag:
                return False, '闭合 </%s> 与栈顶 %s 不符' % (tag, stack[-1] if stack else '空')
            stack.pop()
    if stack:
        return False, '未闭合：%s' % stack[-1]
    return True, ''


def event_names(wxml):
    return re.findall(r'bind(?:tap|change|touchstart|touchmove|touchend|touchcancel|input|confirm|blur|focus|longpress|submit|scroll)="([^"]+)"', wxml)


def cond_bag(wxml):
    # (?!-) 很重要：否则 `wx:for-item` / `wx:for-index` 会被误计成一个 wx:for
    return re.findall(r'wx:(if|elif|for|else)(?!-)(?:="([^"]*)")?', wxml)


def cond_strings(bag):
    return sorted([v.strip() for k, v in bag if k == 'if' and v.strip()])


def elif_chain_ok(wxml):
    """按**同级兄弟**判 wx:if → wx:elif → wx:else 链，而不是按「相邻行」。

    🔴 首次实现按行相邻判，把两处合法 WXML 误判成断链：
       · `<view class="hint-row" wx:if>` 内含子节点，子节点行夹在它和 `wx:elif` 之间；
       · `wx:else` 前面隔着 `</block>` 闭合标签。
    微信的真实规则是「同级相邻」，故用缩进找最近的同级开始标签。
    """
    s = strip_comments(wxml)
    rows = []
    for line in s.splitlines():
        t = line.rstrip()
        if not t.strip() or '<' not in t:
            continue
        st = t.strip()
        if st.startswith('</'):
            continue
        rows.append((len(t) - len(t.lstrip()), st))
    for i, (ind, row) in enumerate(rows):
        if 'wx:elif=' in row or re.search(r'wx:else(?:\s|>)', row):
            j = i - 1
            while j >= 0 and rows[j][0] > ind:
                j -= 1
            if j < 0 or ('wx:if=' not in rows[j][1] and 'wx:elif=' not in rows[j][1]):
                return False, row
    return True, ''


def methods(js):
    return set(re.findall(r'^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{', js, re.M))


def copy_fn(js):
    m = re.search(r'  copyAll\(\)\s*\{.*?\n  \}', js, flags=re.S)
    return m.group(0) if m else ''


def run(targets, app_json, label='正式'):
    errs, hits = [], set()
    all_wxml = {}

    for name, wp, jp, sp, bwp, bjp in targets:
        w, j, s = read(wp), read(jp), read(sp)
        bw, bj = read(bwp), read(bjp)
        all_wxml[name] = (w, j, s, bw, bj)

        ok, why = check_pair(w)
        if not ok:
            errs.append('G1 [%s] 标签不配对：%s' % (name, why))
        if name == 'summary' and ok:
            hits.add('G1')

        ev_new, ev_old = set(event_names(w)), set(event_names(bw))
        ms = methods(j)
        missing_ev = sorted(ev_new - ms)
        if missing_ev:
            errs.append('G2 [%s] 事件无对应方法：%s' % (name, missing_ev))
        lost_ev = sorted(ev_old - ev_new)
        if lost_ev:
            errs.append('G2 [%s] 改前事件丢失：%s' % (name, lost_ev))
        if not missing_ev and not lost_ev:
            hits.add('G2-' + name)

        # 「条件零丢失」= 功能判据零丢失。第 2 稿把独立来源区并入行内展开，
        # 有意移除的只有一条：原「来源明细」标题的 wx:if（商品名不再重复一遍）。
        # 其余判据（权限、空态、AI 分支、左滑删除、撤回、日期兜底…）一条都不能少。
        ALLOW_REMOVED = {'summary': {'{{!noAuth && rows.length}}'}, 'mine': set()}
        old_if = set(cond_strings(cond_bag(bw)))
        new_if = set(cond_strings(cond_bag(w)))
        lost_if = sorted((old_if - new_if) - ALLOW_REMOVED[name])
        if lost_if:
            errs.append('G3 [%s] 功能判据丢失：%s' % (name, lost_if[:6]))
        # 循环层：来源区并入行内后，summary 少一层 rows 循环是有意的；其它页不许少
        old_for = len([1 for k, _ in cond_bag(bw) if k == 'for'])
        new_for = len([1 for k, _ in cond_bag(w) if k == 'for'])
        floor = old_for - (1 if name == 'summary' else 0)
        if new_for < floor:
            errs.append('G3 [%s] wx:for 数量减少 %d → %d（下限 %d）' % (name, old_for, new_for, floor))
        if not lost_if and new_for >= floor:
            hits.add('G3-' + name)

        ok, row = elif_chain_ok(w)
        if not ok:
            errs.append('G4 [%s] wx:elif/else 链被打断：%s' % (name, row[:80]))
        elif name == 'mine':
            hits.add('G4')

    # ---- G5 复制文本函数逐字未变（只允许 C 阶段的参数变化） ----
    w, j, s, bw, bj = all_wxml['summary']
    cur, old = copy_fn(j), copy_fn(bj)
    if not cur or not old:
        errs.append('G5 找不到 copyAll 函数体')
    else:
        norm = lambda x: x.replace('sourceLabel(s.source, s.role)', 'sourceLabel(s.role)')
        if norm(cur) != old:
            errs.append('G5 一键复制表格函数被改动（除显示名判据外必须逐字不动）')
        else:
            hits.add('G5')
        for key in ['预报汇总总表 ', '商品\\t单位\\t合计\\tAI建议', '\\n来源明细\\n',
                    '来源\\t门店\\t商品\\t数量', '已复制完整表格']:
            if key not in cur:
                errs.append('G5 复制文本关键片段丢失：%s' % key)

    # ---- G6 合规与结构 ----
    mw, mj, ms_, mbw, mbj = all_wxml['mine']
    beian = re.search(r'<view class="beian"([^>]*)>', mw)
    if not beian or 'bindtap="copyBeian"' not in beian.group(0):
        errs.append('G6 备案号不在常显可点容器里')
    if 'wx:if' in (beian.group(1) if beian else ''):
        errs.append('G6 备案号被条件隐藏（合规不允许）')
    for txt in ['备案号：鄂ICP备2026027973号-2X', 'beian.miit.gov.cn']:
        if txt not in mw:
            errs.append('G6 备案文案/查询网址丢失：%s' % txt)
    # 「编号下方链接」⇒ 两个 view 仍是上下两块，不能并成一行
    if not re.search(r'class="beian-no"[^>]*>.*?</view>\s*<view class="beian-link"', mw, re.S):
        errs.append('G6 备案号与查询网址不再是上下两行（合规要求「编号下方」）')
    try:
        import json
        tab_now = json.loads(app_json).get('tabBar', {}).get('list', [])
        tab_bak = json.loads(read(BAK_MINE / 'app.json')).get('tabBar', {}).get('list', [])
        if len(tab_now) != len(tab_bak) or [x.get('pagePath') for x in tab_now] != [x.get('pagePath') for x in tab_bak]:
            errs.append('G6 tabBar 项被改动（本轮约定不加第三个 tab）')
        else:
            hits.add('G6-tab')
    except Exception as e:
        errs.append('G6 app.json 解析失败：%s' % e)
    if 'copyBeian' not in methods(mj):
        errs.append('G6 copyBeian 方法丢失')

    # ---- G7 新增方法与默认值 ----
    for name, (w, j, s, bw, bj) in all_wxml.items():
        want_methods = {'summary': ['toggleSrc', 'toggleAllSrc'], 'mine': ['toggleSettings']}[name]
        for m in want_methods:
            if m not in methods(j):
                errs.append('G7 [%s] 新增方法缺失：%s' % (name, m))
            if 'bindtap="%s"' % m not in w:
                errs.append('G7 [%s] 新增方法无绑定：%s' % (name, m))
    want_data = {
        'summary': ['srcOpen: []', 'allSrcOpen: false'],
        'mine': ['settingsOpen: false']
    }
    for name, keys in want_data.items():
        w, j, s, bw, bj = all_wxml[name]
        for k in keys:
            if k not in j:
                errs.append('G7 [%s] data 缺默认值：%s' % (name, k))
    if all(k in all_wxml[n][1] for n, ks in want_data.items() for k in ks):
        hits.add('G7')

    # ---- G8 新增样式无硬编码品牌色 ----
    for name, (w, j, s, bw, bj) in all_wxml.items():
        tail = s.split('/* ── v82')[-1] if '/* ── v82' in s else ''
        bad = [c for c in re.findall(r'#[0-9a-fA-F]{6}', tail) if c.lower() == '#0f766e']
        if bad:
            errs.append('G8 [%s] 新增样式硬编码品牌色' % name)
        if 'var(--brand)' not in tail:
            errs.append('G8 [%s] 新增样式未使用品牌变量' % name)
    if not errs:
        hits.add('G8')

    if errs:
        print('[%s] ❌ %d 项不通过' % (label, len(errs)))
        for e in errs:
            print('   - ' + e)
        return False, hits
    print('[%s] ✅ G1~G8 全绿｜两页标签配对 · 事件零丢失 · 条件零丢失 · 复制文本逐字不动 · 备案常显 · tab 不变'
          % label)
    return True, hits


def selftest(targets, app_json):
    """故意改坏 6 处，必须每处都被抓到，且不得出现无关噪声。"""
    def probe(w_sum, j_sum, w_mine, j_mine, appj):
        # 用临时文件替换 run 的输入（不改磁盘原件）
        import tempfile, shutil
        tmp = Path(tempfile.mkdtemp(prefix='v822-selftest-'))
        out = []
        for name, wp, jp, sp, bwp, bjp in targets:
            nw = w_sum if name == 'summary' else w_mine
            nj = j_sum if name == 'summary' else j_mine
            p1, p2 = tmp / (name + '.wxml'), tmp / (name + '.js')
            p1.write_text(nw, encoding='utf-8')
            p2.write_text(nj, encoding='utf-8')
            out.append((name, p1, p2, sp, bwp, bjp))
        try:
            ok, _ = run(out, appj, label='自证')
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        return ok

    W1, J1 = read(targets[0][1]), read(targets[0][2])
    W2, J2 = read(targets[1][1]), read(targets[1][2])
    # 真的往 tabBar 里插一项（首版用了个 no-op replace，自证会假绿）
    import json as _json
    _app = _json.loads(app_json)
    _app.setdefault('tabBar', {}).setdefault('list', []).append(
        {'pagePath': 'pages/extra/extra', 'text': '多余入口'})
    app_third_tab = _json.dumps(_app, ensure_ascii=False)
    cases = [
        ('删闭合标签', W1.replace('    </block>\n  </view>', '  </view>', 1), J1, W2, J2, app_json, 'G1'),
        ('删一个事件绑定', W1, J1, W2.replace('bindtap="goPassword"', '', 1), J2, app_json, 'G2'),
        ('丢一个功能判据', W1, J1, W2.replace('wx:if="{{item.can_recall}}"', '', 1), J2, app_json, 'G3'),
        ('复制文本改列顺序', W1, J1.replace("${s.store || ''}\\t${r.product_name}", "${r.product_name}\\t${s.store || ''}", 1), W2, J2, app_json, 'G5'),
        ('备案号改成可隐藏', W1, J1, W2.replace('<view class="beian" bindtap="copyBeian">', '<view class="beian" wx:if="{{settingsOpen}}" bindtap="copyBeian">', 1), J2, app_json, 'G6'),
        ('加第三个 tab', W1, J1, W2, J2, app_third_tab, 'G6'),
    ]
    caught = 0
    for name, w1, j1, w2, j2, appj, expect in cases:
        # 严格口径：必须「不通过」且**由对应规则**报错，且没有别组噪声。
        # 首版只判「不通过」，参数错位制造的一堆无关报错也算抓到 ⇒ 假绿。
        import io
        from contextlib import redirect_stdout
        buf = io.StringIO()
        with redirect_stdout(buf):
            ok = probe(w1, j1, w2, j2, appj)
        lines = [l.strip() for l in buf.getvalue().splitlines() if l.strip().startswith('- ')]
        rules = [re.search(r'G\d', l).group(0) for l in lines if re.search(r'G\d', l)]
        hit_expect = (not ok) and expect in rules and all(r == expect for r in rules)
        if hit_expect:
            caught += 1
            print('   ✅ 抓到：%s（%s，%d 条报错全来自该规则）' % (name, expect, len(rules)))
        else:
            print('   ❌ 漏掉/噪声：%s（期望 %s，实际规则 %s，ok=%s）' % (name, expect, rules, ok))
    print('反向自证：%d/%d' % (caught, len(cases)))
    return caught == len(cases)


if __name__ == '__main__':
    app_json = read(MP / 'app.json')
    ok, _ = run(TARGETS, app_json)
    if '--selftest' in sys.argv:
        print()
        if not selftest(TARGETS, app_json):
            print('❌ 守卫本身无效，禁止发版')
            sys.exit(2)
    sys.exit(0 if ok else 1)
