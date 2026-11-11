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
  G8 整卡 wx:if 存在且覆盖卡内每一条（v837 删标题后防空框 / 防空态误藏）

--selftest 用 8 个故意改坏的样本反向自证守卫本身有效。

🔴 v835 / v836（2026-11-09）之后的重读口径 —— 老板先后拍板删了三样东西、改了一处承载方式，
   本脚本的基线仍是 v820 改造前（`v820-fill-backup`），所以这些删除会被算成「丢失」。
   处理原则：**登记为已批准变更 + 每条配一条反向断言**，不允许纯放行（纯放行 = 判别力归零）。
     · v835 删 `.share-bar`（分享到群）⇒ G2 少 genSample、G3 少 (`if`,`periods.length`)、G4 原生分享 button 消失；
       ⇒ G4 改判为**承担分享能力的东西**：`onShareAppMessage` 必须存在（按钮只是二次入口）。
     · v835 删 `.sample-bar`（往期样单）⇒ G2 少 genSample、G3 少 (`if`,`periods.length && !submitResult`)；
       ⇒ 反向断言：`genSample()` 方法必须还在（删的是入口，不是能力）。
     · v835 删期次行「到货 YYYY-MM-DD」⇒ G3 少 (`if`,`period.needArrivalHint && period.arrival_date`)；
       ⇒ 反向断言：`shortPeriodName` 必须存在（到货日改由期次名承载）。
     · v835 `.bw-bar` 移到常显区 ⇒ G5 折叠区少 bwBanner；
       ⇒ 反向断言：`bw-bar` **必须**在 notice-more **之前**（若被误移回折叠区，默认就看不到可报品牌）。
     · v835 门店名超 8 字可点看全名 ⇒ G2 多 showStoreFull（登记为批准新增）。
     · v836 删 `.recent-stores`（最近报单）⇒ G2 少 pickRecent、G3 少 (`if`,`recentStores.length`)+(`for`,`recentStores`)；
       ⇒ 反向断言：`pickRecent`/`loadRecentStores` **必须已不存在**（连方法一起清了，不留死代码）。
     · v837 删卡头「本期要点」整行（≈66rpx）⇒ 卡从"恒渲染"变"有内容才渲染"，G8 新增；
       ⇒ 反向断言：条件必须**逐项覆盖**卡内每一条，缺哪一项那一类单独出现时整卡被误藏。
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


def strip_js_comments(text):
    """JS 的块注释 + 行注释。必须剥：v836 把「已删除 pickRecent/loadRecentStores」
    写进了注释，不剥就会把「记录历史」误判成「死代码还在」。"""
    s = re.sub(r'/\*.*?\*/', '', text, flags=re.S)
    return re.sub(r'(^|[^:])//[^\n]*', r'\1', s)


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
    'serverSub',          # last-bar 链的链头（submittedInfo / lastOrder 是该链的 elif，由 G7 守原文）
    'sampleInfo',
    'pendingOn',
    'msgUnread > 0',
    'pendingSubmit && cartCount',
    'offline',
    'salesFresh',
]

# v835：`.bw-bar`（本期可报品牌）是唯一被提到**常显区**的横幅 —— 老板要求它默认可见。
# 守在这里而不是守折叠区：若哪天被误移回折叠区，用户默认就看不到「这期能报什么」，
# 而折叠条本身不点名它，等于静默消失。
EXPECT_VISIBLE = ['bw-bar']

# ── v835 / v836 已批准的产品变更（登记在白名单里，不当作「丢失」）──────────────
# 每条都必须配 `run()` 里的反向断言，否则这份白名单就成了自动放行。
APPROVED_LOST_EVENTS = {'genSample', 'pickRecent'}
APPROVED_NEW_EVENTS = {'showStoreFull', 'toggleNotice'}
APPROVED_LOST_CONDS = {
    ('if', 'periods.length'),                              # v835 删 .share-bar
    ('if', 'periods.length && !submitResult'),             # v835 删 .sample-bar
    ('if', 'period.needArrivalHint && period.arrival_date'),  # v835 删「到货」附注
    ('if', 'recentStores.length'),                         # v836 删 .recent-stores
    ('for', 'recentStores'),                               # v836 删 .recent-stores
}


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
    # v835：bw-bar 必须在折叠区**之前**（常显），且不许在折叠区里重复渲染。
    # 🔴 用「所有出现位置」而不是「第一次出现」：真实风险是有人把节点复制一份塞进折叠区，
    #    此时 index() 拿到的仍是常显区那一份，判据会静默放行。
    for cls in EXPECT_VISIBLE:
        poses = [m.start() for m in re.finditer(r'class="%s"' % cls, wxml)]
        if not poses:
            errs.append('常显区缺 %s' % cls)
        elif any(p > start for p in poses):
            errs.append('%s 出现在折叠区（或重复渲染）' % cls)
    # 计数表达式里 7 个变量必须都在（条数由模板实时相加，不写死、不进 setData）
    tm = re.search(r'其余 \{\{(.*?)\}\} 条', wxml, flags=re.S)
    if not tm:
        errs.append('找不到「其余 N 条」计数表达式')
    else:
        expr = tm.group(1)
        for key in ['serverSub', 'submittedInfo', 'lastOrder', 'sampleInfo', 'pendingOn',
                    'msgUnread', 'pendingSubmit', 'cartCount', 'offline', 'salesFresh']:
            if key not in expr:
                errs.append('计数表达式缺变量：%s' % key)
        # 项数必须等于折叠区实际渲染的条目数（v835 后为 7）。
        # 这条是防「加了横幅忘了加计数」——只看变量在不在，漏掉一个 `+ 1` 是查不出来的。
        n_terms = len([t for t in expr.split('+') if t.strip()])
        if n_terms != len(MORE_EXPECT):
            errs.append('计数表达式 %d 项 ≠ 折叠区 %d 条' % (n_terms, len(MORE_EXPECT)))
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
    lost_ev = sorted(ev_before - names - APPROVED_LOST_EVENTS)
    if lost_ev:
        errs.append('G2 事件丢失：%s' % lost_ev)
    extra_ev = sorted(names - ev_before - APPROVED_NEW_EVENTS)
    if extra_ev:
        errs.append('G2 新增了预期外事件：%s' % extra_ev)
    # G2c 白名单的反向断言 —— 没有这一组，上面的白名单就是纯放行：
    #   · genSample：删的是「复制生成样单」的入口条，能力本身必须还在（我的提交 → 复制 仍走它）
    if 'genSample' in APPROVED_LOST_EVENTS and not re.search(r'\bgenSample\s*\(', js_text):
        errs.append('G2 白名单放行了 genSample，但能力也被删了（应只剩入口消失）')
    #   · pickRecent / loadRecentStores：横幅删了就连方法一起清，不许留死代码（会白发请求）
    js_code = strip_js_comments(js_text)
    for gone in ('pickRecent', 'loadRecentStores'):
        if re.search(r'\b%s\b' % gone, js_code):
            errs.append('G2 %s 应随「最近报单」横幅一并删除，js 里仍有' % gone)

    b, a = cond_bag(before_text), cond_bag(wxml_text)
    lost = {k: v for k, v in b.items() if a.get(k, 0) < v and k not in APPROVED_LOST_CONDS}
    if lost:
        errs.append('G3 条件丢失：%s' % list(lost)[:5])
    # G3b 白名单反向断言：被删的两个横幅若哪天悄悄加回来，条件会多出来 —— 这里不拦（多出来是
    #   G2 的 extra_ev 管），但要保证「删了入口、能力还在」这条契约成立：
    #   期次名的「到货」信息改由 shortPeriodName 承载，函数必须在。
    if ('if', 'period.needArrivalHint && period.arrival_date') in APPROVED_LOST_CONDS \
       and 'shortPeriodName' not in js_text:
        errs.append('G3 到货附注已删，但 shortPeriodName 也不在（到货日无处承载）')
    if len(re.findall(r'wx:elif=', strip_comments(before_text))) != \
       len(re.findall(r'wx:elif=', strip_comments(wxml_text))):
        errs.append('G3 wx:elif 数量变化')

    # G4：v835 删掉了「分享到群」按钮（老板要求），分享能力改由右上角菜单承载 ⇒
    #     判据从「按钮必须在」改成「能力必须在」，并保留对按钮形态的约束：
    #     将来若把按钮加回来，仍必须用原生 open-type，不许退化成普通 view 去调 API。
    if re.search(r'class="[^"]*\bshare-btn\b', wxml_text) and \
       not re.search(r'<button[^>]*open-type="share"', wxml_text):
        errs.append('G4 分享按钮存在但不是原生 open-type="share"')
    if not re.search(r'onShareAppMessage\s*\(', js_text):
        errs.append('G4 分享能力丢失：fill.js 没有 onShareAppMessage')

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

    # G8（v837）：卡头「本期要点」整行删掉之后，这张卡不能再恒渲染。
    #   🔴 两种失败都不报错、只让界面变差，所以必须写成断言：
    #      a) 没有 wx:if ⇒ 「无阻塞 + bwBanner 空 + 折叠区全空」时剩一个 1rpx 描边 +
    #         16rpx 圆角的**白框**，看起来像渲染失败（标题原本是它的最小内容）；
    #      b) 有 wx:if 但漏了某一类 ⇒ 那一类单独出现时**整张卡被藏掉** —— 阻塞提示
    #         （无期次 / 窗口已过 / 无门店）或可报品牌被吃掉，比白框严重得多。
    #   ⇒ 判据不是"有 wx:if 就行"，而是**逐项覆盖**：常显区 4 类 + 折叠区 8 个变量。
    CARD_COVER = ['periods.length', 'period.wstate', 'storeEmpty', 'bwBanner',
                  'serverSub', 'sampleInfo', 'pendingOn', 'msgUnread', 'pendingSubmit',
                  'cartCount', 'offline', 'salesFresh']
    mcard = re.search(r'<view[^>]*class="notice-card"[^>]*wx:if="\{\{([^"]*)\}\}"', wxml_text)
    if not mcard:
        errs.append('G8 notice-card 缺少整卡 wx:if（删标题后空态会剩一个白框）')
    else:
        ccond = mcard.group(1)
        lack = [k for k in CARD_COVER if k not in ccond]
        if lack:
            errs.append('G8 整卡条件漏项：%s（该类单独出现时整卡被误藏）' % lack)
        # 条件里不许出现取反的阻塞项（`!storeEmpty` 这种"反着写"能过上面的 in 检查，
        #   但语义正好相反 —— 有门店时藏卡、没门店时显示，等于把最关键的红条藏了）。
        for k in ('storeEmpty', 'bwBanner'):
            if re.search(r'!\s*%s' % k, ccond):
                errs.append('G8 整卡条件把 %s 取反了（会藏掉该显示的那一类）' % k)

    if errs:
        if not quiet:
            print('[%s] ❌ %d 项不通过' % (label, len(errs)))
            for e in errs:
                print('   - ' + e)
        return False, errs
    if not quiet:
        checked = len(b) - len(APPROVED_LOST_CONDS)
        print('[%s] ✅ G1~G8 全绿｜标签配对 · %d 个事件均有方法 · %d 类条件零丢失'
              '（另 %d 类按 v835/v836 批准变更豁免）· 折叠区 %d 条'
              % (label, len(names), checked, len(APPROVED_LOST_CONDS), len(MORE_EXPECT)))
    return True, []


def selftest(wxml, wxss, js, before):
    """故意改坏 6 处，每一处必须由**对应的那条规则**抓到；且不许有 G5 假报错混进来
    （否则守卫自己有 bug 也会「看起来全抓到」—— 第一版就踩过这个坑）。

    🔴 后两条是 v835/v836 新增判据的样本：新规则不配坏样本等于没验过。
       尤其「bw-bar 必须在常显区」—— 它守的是老板「可报品牌默认可见」的明确要求，
       失效时界面不报错，只会静默变回折叠。"""
    cases = [
        ('删一个事件', wxml.replace('bindtap="resumeDraft"', '', 1), wxss, js, 'G2'),
        ('打断 wx:elif 链', wxml.replace("wx:elif=\"{{period.wstate === 'past'}}\"",
                                        "wx:if=\"{{period.wstate === 'past'}}\"", 1), wxss, js, 'G3'),
        ('删一个闭合标签', wxml.replace('  </view>\n\n  <!-- 搜索', '  \n\n  <!-- 搜索', 1), wxss, js, 'G1'),
        ('默认值改成 true', wxml, wxss, js.replace('noticeOpen: false', 'noticeOpen: true', 1), 'G6'),
        # v835：可报品牌横幅在折叠区里又渲染一份 ⇒ 必须被抓
        ('可报品牌横幅塞进折叠区',
         wxml.replace('<view class="notice-toggle"',
                      '<view class="bw-bar"></view>\n    <view class="notice-toggle"', 1),
         wxss, js, 'G5'),
        # v836：把删掉的 pickRecent 加回来 ⇒ 死代码判据必须抓到
        ('死代码加回来', wxml, wxss, js + '\n  pickRecent(e) {}\n', 'G2'),
        # v837：整卡 wx:if 被删 ⇒ 空态白框判据必须抓到
        ('整卡 wx:if 被删',
         wxml.replace('class="notice-card" wx:if="{{',
                      'class="notice-card" data-guard="{{', 1), wxss, js, 'G8'),
        # v837：整卡条件漏掉可报品牌 ⇒ 「有 wx:if 就放行」的假绿必须被抓
        ('整卡条件漏 bwBanner', wxml.replace('|| bwBanner || ', '|| ', 1), wxss, js, 'G8'),
    ]
    caught = 0
    for name, w, s, j, want in cases:
        ok, errs = run(w, s, j, before, label='自证·' + name, quiet=True)
        hit = (not ok) and any(e.startswith(want) for e in errs)
        # G5 噪声检查只对「本来不该碰折叠区」的样本生效；
        # 样本本身就是拿 G5 当判据的，不能把它自己的命中当噪声排除掉。
        noise = any(e.startswith('G5') for e in errs) and want != 'G5'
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
