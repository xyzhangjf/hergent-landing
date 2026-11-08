#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v820 填报页要点卡 · 独立验收守卫（发版前跑一次）

与改造脚本分开实现，避免「自己写、自己验」的假绿。检查：
  G1 标签配对（状态机解析，能正确处理 {{...}} 里的 '>'，如 msgUnread > 0）
  G2 所有 bind/catch 事件名在 fill.js 里都有方法定义（防「入口在、点了没反应」）
  G3 原有 wx:if / wx:elif / wx:for 条件集合零丢失，wx:elif 数量不变
  G4 open-type="share" 仍在（微信原生分享按钮不能变成普通 view）
  G5 折叠区 7 类横幅的条件与「其余 N 条」计数表达式一一对应
  G6 noticeOpen 默认 false、toggleNotice 方法存在、新增样式无硬编码品牌色
  G7 三条 wx:elif 链（实际 10 个 elif）逐字节保留

--selftest 用 4 个故意改坏的样本反向自证守卫本身有效。
"""
import re
import sys
from pathlib import Path

ROOT = Path('/Users/zhangjunfeng/Documents/laozhangai-product/forecast-order-miniprogram-20260812T023419087Z/miniprogram/pages/fill')
PROJ = Path('/Users/zhangjunfeng/Documents/laozhangai-product')
BAK = PROJ / '.workbuddy/artifacts/v820-fill-backup'
WXML, WXSS, JS = ROOT / 'fill.wxml', ROOT / 'fill.wxss', ROOT / 'fill.js'

VOID = {'input', 'image', 'icon', 'import', 'include', 'wxs'}


def strip_comments(text):
    return re.sub(r'<!--.*?-->', '', text, flags=re.S)


def tags(text):
    """返回 [(kind, name)]，kind ∈ open/close/self；逐字符跳过引号与 {{}} 内的 '>'。"""
    out = []
    s = strip_comments(text)
    i, n = 0, len(s)
    while i < n:
        if s[i] != '<':
            i += 1
            continue
        j = i + 1
        quote = None
        brace = 0
        while j < n:
            c = s[j]
            if quote:
                if c == quote:
                    quote = None
            elif c in '"\'':
                quote = c
            elif c == '{' and j + 1 < n and s[j + 1] == '{':
                brace += 1
                j += 1
            elif c == '}' and brace and j + 1 < n and s[j + 1] == '}':
                brace -= 1
                j += 1
            elif c == '>' and brace == 0:
                break
            j += 1
        raw = s[i + 1:j]
        i = j + 1
        if not raw or raw.startswith(('!', '?')):
            continue
        m = re.match(r'(/?)\s*([a-zA-Z][\w-]*)', raw)
        if not m:
            continue
        name = m.group(2).lower()
        if m.group(1) == '/':
            out.append(('close', name))
        elif raw.rstrip().endswith('/') or name in VOID:
            out.append(('self', name))
        else:
            out.append(('open', name))
    return out


def check_pair(wxml):
    stack = []
    for kind, name in tags(wxml):
        if kind == 'open':
            stack.append(name)
        elif kind == 'close':
            if not stack:
                return False, '多余的 </%s>' % name
            if stack[-1] != name:
                return False, '</%s> 与 <%s> 不配对' % (name, stack[-1])
            stack.pop()
    if stack:
        return False, '未闭合：%s' % stack[-5:]
    return True, ''


def check_events(wxml, js):
    names = set(re.findall(r'\b(?:bind|catch)[a-zA-Z]+\s*=\s*"([A-Za-z_$][\w$]*)"', strip_comments(wxml)))
    defined = set(re.findall(r'^\s{2,}(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(', js, flags=re.M))
    missing = sorted(names - defined)
    return missing, names, defined


COND = re.compile(r'\bwx:(if|elif|for)\s*=\s*"\{\{([^}]*)\}\}"')


def cond_bag(wxml):
    out = {}
    for m in COND.finditer(strip_comments(wxml)):
        k = (m.group(1), m.group(2).strip())
        out[k] = out.get(k, 0) + 1
    return out


MORE_EXPECT = [
    'periods.length',
    'periods.length && !submitResult',
    'recentStores.length',
    'pendingSubmit && cartCount',
    'offline',
    'bwBanner',
    'salesFresh',
]


def check_more(wxml):
    # 🔴 不能用 `(.*?)\n    </view>` 找折叠区结尾：卡内 draft-acts / bw-body 等子节点
    #    的闭合标签也是 4 空格缩进，会在半路截断（第一版守卫就是这么误报的）。
    #    改用「下一个 notice-toggle」作终点 —— 它是折叠区的固定后继兄弟节点。
    try:
        start = wxml.index('<view class="notice-more"')
        end = wxml.index('<view class="notice-toggle"', start)
    except ValueError:
        return ['找不到 notice-more / notice-toggle 边界']
    if 'wx:if="{{noticeOpen}}"' not in wxml[start:start + 120]:
        return ['notice-more 缺少 wx:if="{{noticeOpen}}"']
    body = strip_comments(wxml[start:end])
    conds = [c.strip() for k, c in cond_bag(body).keys() if k == 'if']
    errs = []
    for want in MORE_EXPECT:
        if want not in conds:
            errs.append('折叠区缺条件：%s' % want)
    # 计数表达式里 7 个变量必须都在（条数由模板实时相加，不写死、不进 setData）
    tm = re.search(r'其余 \{\{(.*?)\}\} 条', wxml, flags=re.S)
    if not tm:
        errs.append('找不到「其余 N 条」计数表达式')
    else:
        expr = tm.group(1)
        for key in ['periods.length', 'submitResult', 'recentStores.length',
                    'pendingSubmit', 'cartCount', 'offline', 'bwBanner', 'salesFresh']:
            if key not in expr:
                errs.append('计数表达式缺变量：%s' % key)
    return errs


def run(wxml_text, wxss_text, js_text, before_text, label='正式', quiet=False):
    errs = []

    ok, why = check_pair(wxml_text)
    if not ok:
        errs.append('G1 标签配对：' + why)

    missing, names, defined = check_events(wxml_text, js_text)
    if missing:
        errs.append('G2 事件无方法：%s' % missing)
    # G2b：入口零丢失（相对改造前）。少了任何一个 bind/catch 都是「点了没反应」的假入口。
    ev_before = set(re.findall(r'\b(?:bind|catch)[a-zA-Z]+\s*=\s*"([A-Za-z_$][\w$]*)"',
                               strip_comments(before_text)))
    lost_ev = sorted(ev_before - names)
    if lost_ev:
        errs.append('G2 事件丢失：%s' % lost_ev)
    extra_ev = sorted(names - ev_before - {'toggleNotice'})
    if extra_ev:
        errs.append('G2 新增了预期外事件：%s' % extra_ev)

    b, a = cond_bag(before_text), cond_bag(wxml_text)
    lost = {k: v for k, v in b.items() if a.get(k, 0) < v}
    if lost:
        errs.append('G3 条件丢失：%s' % list(lost)[:5])
    if len(re.findall(r'wx:elif=', strip_comments(before_text))) != \
       len(re.findall(r'wx:elif=', strip_comments(wxml_text))):
        errs.append('G3 wx:elif 数量变化')

    if not re.search(r'<button[^>]*open-type="share"', wxml_text):
        errs.append('G4 原生分享 button 丢失')

    errs += ['G5 ' + e for e in check_more(wxml_text)]

    if not re.search(r'noticeOpen:\s*false', js_text):
        errs.append('G6 noticeOpen 默认不是 false')
    if not re.search(r'toggleNotice\(\)\s*\{', js_text):
        errs.append('G6 toggleNotice 方法缺失')
    new_css = wxss_text.split('v820 · 填报页信息架构')[-1]
    for bad in ('#0f766e', '#0F766E', '#0e7490', '#22d3ee', '#06b6d4'):
        if bad in new_css:
            errs.append('G6 新增样式出现硬编码品牌/旧色值：%s' % bad)

    # G7：链原文（改造前的 34-40 / 118-135 行）必须逐字节还在
    bl = before_text.splitlines(keepends=True)
    for name, chain in [('期次链', ''.join(bl[33:40])), ('已报单链', ''.join(bl[117:135]))]:
        if chain not in wxml_text:
            errs.append('G7 %s 原文被改动' % name)

    if errs:
        if not quiet:
            print('[%s] ❌ %d 项不通过' % (label, len(errs)))
            for e in errs:
                print('   - ' + e)
        return False, errs
    if not quiet:
        print('[%s] ✅ G1~G7 全绿｜标签配对 · %d 个事件均有方法 · %d 个条件零丢失 · 折叠区 7 类'
              % (label, len(names), len(b)))
    return True, []


def selftest(wxml, wxss, js, before):
    """故意改坏 4 处，每一处必须由**对应的那条规则**抓到；且不许有 G5 假报错混进来
    （否则守卫自己有 bug 也会「看起来全抓到」—— 第一版就踩过这个坑）。"""
    cases = [
        ('删一个事件', wxml.replace('bindtap="genSample"', '', 1), wxss, js, 'G2'),
        ('打断 wx:elif 链', wxml.replace("wx:elif=\"{{period.wstate === 'past'}}\"",
                                        "wx:if=\"{{period.wstate === 'past'}}\"", 1), wxss, js, 'G3'),
        ('删一个闭合标签', wxml.replace('  </view>\n\n  <!-- 搜索', '  \n\n  <!-- 搜索', 1), wxss, js, 'G1'),
        ('默认值改成 true', wxml, wxss, js.replace('noticeOpen: false', 'noticeOpen: true', 1), 'G6'),
    ]
    caught = 0
    for name, w, s, j, want in cases:
        ok, errs = run(w, s, j, before, label='自证·' + name, quiet=True)
        hit = (not ok) and any(e.startswith(want) for e in errs)
        noise = any(e.startswith('G5') for e in errs)
        if hit and not noise:
            caught += 1
            print('  ✅ %s → 由 %s 抓到' % (name, want))
        else:
            print('  ❌ %s → 未由 %s 抓到 / 有 G5 噪声：%s' % (name, want, errs))
    print('反向自证：%d/%d 个故意改坏的样本被对应规则抓到' % (caught, len(cases)))
    return caught == len(cases)


if __name__ == '__main__':
    w, s, j = (WXML.read_text(encoding='utf-8'),
               WXSS.read_text(encoding='utf-8'),
               JS.read_text(encoding='utf-8'))
    before = (BAK / 'fill.wxml').read_text(encoding='utf-8')
    ok, _ = run(w, s, j, before)
    st_ok = True
    if '--selftest' in sys.argv:
        print()
        st_ok = selftest(w, s, j, before)
        if not st_ok:
            print('❌ 守卫本身无效，禁止发版')
    sys.exit(0 if (ok and st_ok) else 1)
