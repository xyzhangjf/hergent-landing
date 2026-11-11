#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v824 守卫：汇总总表「长名省略号 + 点开看全称」。

检查项：
  G1 省略号截断未变：.pname 规则与改前逐字相同，且仍含三段省略号声明
  G2 短名节点逐字不变（除 wx:else 外），且短名上没有任何点击事件
  G3 长名用 catchtap（不冒泡）、行 bindtap="toggleSrc" 未动、浮层 mask/box 也是 catchtap
  G4 范围闸：把约定的改动段换回旧文本后，wxml/js 必须与改前备份逐字节相同；
     wxss 必须是纯追加（改前内容作为前缀原封不动）
  G5 浮层清晰可读、可关闭：大字号自动换行、两个关闭入口、默认关闭、品牌变量
  G6 判定模块行为矩阵（用 node 执行真实 utils/fullName.js，不另写一份复刻逻辑）
  G7 标签栈式配对 + 所有 bind*/catch* 事件在 js 中有方法
  --selftest 反向自证：故意改坏 8 处，每处必须只由对应规则报错（防假绿）

用法：python3 .workbuddy/tools/verify-summary-fullname-v824.py [--selftest]
"""
import io
import json
import re
import subprocess
import sys
import tempfile
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MP = ROOT / 'forecast-order-miniprogram-20260812T023419087Z' / 'miniprogram'
PAGE = MP / 'pages' / 'summary'
BAK = ROOT / '.workbuddy' / 'artifacts' / 'v824-summary-backup'
HELPER = MP / 'utils' / 'fullName.js'

FILES = {'wxml': (PAGE / 'summary.wxml', BAK / 'summary.wxml'),
         'js': (PAGE / 'summary.js', BAK / 'summary.js'),
         'wxss': (PAGE / 'summary.wxss', BAK / 'summary.wxss')}


def read(p):
    return p.read_text(encoding='utf-8')


# ── 约定改动段：(改后文本, 改前文本)。G4 用它们做「还原后逐字节相等」 ──────────
WXML_EDITS = [
    # v829（C 组 #157）：删「点商品行看来源」（每行已有可见的「N 条来源 ▾ 展开」），
    #   保留「长名点开看全称」作交互发现提示（守则 §6）。
    # 🔴 v839（2026-11-09 老板拍板）：这一行整行删了，v829 那条「只改后半句」的登记作废。
    #   三段逐段判过：① 期次与正下方 `.period-txt` 完全重复；② 「共 N 项」搬进表头
    #   （下一条登记）；③ 「长名点开看全称」的发现性改由 `.pname.tap` 品牌深绿承担。
    #   整行删除没法写成常规 (new, before) ⇒ 连 `</view>` 一起登记成整块，还原后仍逐字节相同。
    ("""    <view class="hd-title">预报汇总总表</view>
    <!-- v839（2026-11-09 老板拍板）**删掉副标题整行**，三段逐段盘过：
         ① 期次 —— 正下方 `.period-txt` 就是同一个 `periodLabel`，纯重复；
         ② 共 N 项 —— 唯一真信息，已搬进表头「商品 N 项」（更贴数据，见下）；
         ③ 长名点开看全称 —— v829 曾以「删了 v824 全称功能不可发现」为由保留，但它
            真正的失效点在位置：提示在标题下、长名在第 20 行以后，滚到那里早看不见。
            发现性实际由 `.pname.tap{color:var(--brand-ink)}` 承担（长名深绿 / 短名黑，
            本身即在说「我和别人不一样」）。🔴 前提：这条变色必须留着。 -->
  </view>""",
     """    <view class="hd-title">预报汇总总表</view>
    <view class="hd-sub">{{periodLabel || '最近一期'}} · 共 {{rows.length}} 项商品 · 点商品行看来源</view>
  </view>"""),
    # v839：「共 N 项商品」从删掉的副标题搬进表头。`.table` 本身 wx:if="{{rows.length}}"
    #   ⇒ 0 项时表头不渲染，不会出现「商品 0 项」的空表头。
    ("""      <!-- v839：「共 N 项商品」从删掉的副标题搬到这里。表头就在数据上方，
           滚两屏也不会像原来那样和数字分离；`.table` 本身 wx:if="{{rows.length}}"，
           所以 0 项时表头根本不渲染，不会出现「商品 0 项」的空表头。 -->
      <view class="td w1">商品 {{rows.length}} 项</view>""",
     """      <view class="td w1">商品</view>"""),
    ("""          <!-- 长名：省略号仍由 .pname 负责（那条样式一字未改），额外可点开看全称。
               🔴 必须用 catchtap：父级 .row-tap 是 bindtap="toggleSrc"（点行展开来源），
                  换成 bindtap 会冒泡 ⇒ 看个名字顺带把来源展开/收起，属于误触。
               🔴 短名走 wx:else，节点与改前逐字一致（点击行为也照旧：展开来源）。 -->
          <view class="pname tap" wx:if="{{item.nameLong}}" catchtap="showFullName" data-index="{{index}}">{{item.product_name}}</view>
          <view class="pname" wx:else>{{item.product_name}}</view>""",
     """          <view class="pname">{{item.product_name}}</view>"""),
    # 浮层整块是纯插入：换回 '' 即还原为改前文件
    ("""
  <!-- 长名全称弹层：与 .table 同级、不嵌在行内 ⇒ 不撑列宽、不改行高、不碰任何一行的数据。
       mask 用 catchtap 关闭，同时拦住点击穿透到下面的表格行；
       box 用 catchtap="noop" 拦住内部点击，避免「正在读长名」却把弹层关掉（照 login 页 A3 范式）。 -->
  <view class="fullname-mask" wx:if="{{fullNameOpen}}" catchtap="closeFullName">
    <view class="fullname-box" catchtap="noop">
      <view class="fullname-text">{{fullName}}</view>
      <button class="fullname-close" bindtap="closeFullName">关闭</button>
    </view>
  </view>
""", ''),
    # v838：按钮改名「一键复制表格」→「复制汇总」（粘到微信是一段文字、只有粘到 Excel 才是表格，
    #   原名把后果说成了保证）。还原后仍与 v824 备份逐字节相同。
    ("""    <!-- v838：按钮文案「一键复制表格」→「复制汇总」。
         原名把"粘到 Excel 才是表格、粘到微信只是一段文字"说成了保证；
         这个按钮实际干的是"把本期汇总（含来源明细）整段放进剪贴板"。
         缩短后也顺手缓解了 actions 行的宽度压力（picker + 按钮挤一行）。 -->
    <button class="copy-btn" bindtap="copyAll">复制汇总</button>""",
     """    <button class="copy-btn" bindtap="copyAll">一键复制表格</button>"""),
]

# ── v838：wxss 原先只允许「纯追加」 ─────────────────────────────────────────
# v824 那轮只有"新增浮层样式"，所以判据是 `改后文本以改前为前缀`。v838 要在既有注释里
# 改按钮名 ⇒ 增加「登记段还原后逐字节相等」这条路径。🔴 不是放松：两条路径都要求
# 除登记段之外**一个字都没动**（纯追加路径仍要求长度变大）。
WXSS_EDITS = [
    ('否则会把右边的「复制汇总」挤出屏幕。', '否则会把右边的「一键复制表格」挤出屏幕。'),
    # v839：`.hd-sub` 规则随节点一起删除。summary 页的 `.hd-sub` 是本地样式，其它页各有自己的
    #   同名规则（password / forgot / privacy-settings），所以删这条不影响它们。
    #   🔴 这是"删一行"，登记成 (注释块, 原规则行) ⇒ 还原后那一行原样回来，
    #      G4 的"改前每一行按顺序还在"照旧成立，判别力不降。
    ("""/* v839 删除：`.hd-sub`（副标题「期次 · 共 N 项 · 长名点开看全称」）。
   summary 页这套样式是本地定义的，其它页（password / forgot / privacy-settings）
   各有自己的 `.hd-sub`，删这条**不影响它们**。节点已删 ⇒ 规则一并删掉，不留死样式。 */
""",
     '.hd-sub{font-size:24rpx;color:#86868b;margin-top:8rpx}\n'),
]

JS_EDITS = [
    ("""const { normalizePeriodName } = require('../../utils/periodName')
const { isLongName } = require('../../utils/fullName')""",
     """const { normalizePeriodName } = require('../../utils/periodName')"""),
    ("""    allSrcOpen: false,
    // 长名全称浮层：只存展示态，绝不写回 rows（那里是「复制汇总」的数据源）
    fullNameOpen: false,
    fullName: ''
  },""",
     """    allSrcOpen: false
  },"""),
    ("""      this.setData({ noAuth: true, rows: [], loading: false, fullNameOpen: false, fullName: '' })""",
     """      this.setData({ noAuth: true, rows: [], loading: false })"""),
    ("""        srcCount: (r.sources || []).length,
        // 纯显示态：只决定这一行的商品名可不可点，不改任何后端字段
        nameLong: isLongName(r.product_name),
        sources: (r.sources || []).map(s => ({ ...s, roleText: sourceLabel(s.source, s.role) }))""",
     """        srcCount: (r.sources || []).length,
        sources: (r.sources || []).map(s => ({ ...s, roleText: sourceLabel(s.source, s.role) }))"""),
    ("""      this.setData({ rows, loading: false, srcOpen: [], allSrcOpen: false, fullNameOpen: false, fullName: '' })""",
     """      this.setData({ rows, loading: false, srcOpen: [], allSrcOpen: false })"""),
    ("""      this.setData({ rows: [], loading: false, srcOpen: [], allSrcOpen: false, fullNameOpen: false, fullName: '' })""",
     """      this.setData({ rows: [], loading: false, srcOpen: [], allSrcOpen: false })"""),
    ("""  /* 长名点开看全称：只从 rows 读 product_name，不改写任何行、不触发来源展开。
     🔴 wxml 用的是 catchtap，冒泡已在父级 .row-tap 之前被拦住 ⇒
        这里不必、也不能动 srcOpen，否则会变成「看个名字顺带收起来源」。 */
  showFullName(e) {
    const i = Number(e.currentTarget.dataset.index)
    if (isNaN(i) || i < 0 || i >= this.data.rows.length) return
    this.setData({ fullName: String(this.data.rows[i].product_name || ''), fullNameOpen: true })
  },
  closeFullName() {
    this.setData({ fullNameOpen: false, fullName: '' })
  },
  noop() {},   // 阻断浮层内部点击冒泡到遮罩（照 fill.js / login.js 既有范式）
  copyAll() {""",
     """  copyAll() {"""),
    # v829（C 组 #168）：两处兜底提示换词，保留「当前显示最近一期」业务信息，去掉渲染规则措辞。
    ("""periodTip: '期次列表没加载出来，当前显示最近一期'""",
     """periodTip: '期次列表没加载出来，先显示最近一期的数据'"""),
    ("""periodTip: '还没建报单期次，当前显示最近一期'""",
     """periodTip: '还没建报单期次，先显示最近一期的数据'"""),
    # v838：按钮改名 ⇒ 另外两处注释里的旧名同步（纯注释，逻辑零改动）
    ('污染「复制汇总」的数据源', '污染「一键复制表格」的数据源'),
    ('（「复制汇总」就在旁边）', '（「一键复制表格」就在旁边）'),
    # v838：copyAll 新增「按单位分组的合计」块 —— 整块登记，还原成 '' 即回到 v824 文本。
    #   ⚠️ 源码里的 '\n' 是反斜杠 + n 两个字符，这里必须写成 \\n，否则 Python 会把它当换行。
    ("""    // v838：合计行 —— 老板把汇总发群里，第一句被问的就是「总共多少」，以前得人工加。
    //   🔴🔴 绝对不能把 rows 的 total_qty 直接相加：低温奶同时有箱 / 提 / 袋 / 瓶，
    //      「120 箱 + 30 袋 = 150」是个没有物理意义的假数，比不给合计更糟
    //      （拿它去下单会直接报错量）。必须**按单位分组**求和，单位空的分到 '' 一组。
    //   单位种类 = 1 时说「共 N 项 · 206 箱」；多种单位才列明细「共 N 项 · 206 箱 / 30 袋」。
    const byUnit = new Map()
    for (const r of rows) {
      const u = String(r.unit || '').trim()
      const q = Number(r.total_qty)
      if (!Number.isFinite(q)) continue
      byUnit.set(u, (byUnit.get(u) || 0) + q)
    }
    if (byUnit.size === 1) {
      const [u, q] = [...byUnit][0]
      text += `合计：共 ${rows.length} 项` + (u ? ` · ${+q.toFixed(2)} ${u}` : '') + '\\n'
    } else if (byUnit.size > 1) {
      const parts = [...byUnit].map(([u, q]) => `${+q.toFixed(2)} ${u || '件'}`)
      text += `合计：共 ${rows.length} 项 · ${parts.join(' / ')}\\n`
    } else {
      text += `合计：共 ${rows.length} 项\\n`
    }
""", ''),
    ("""      success: () => wx.showToast({ title: '已复制汇总', icon: 'success' })""",
     """      success: () => wx.showToast({ title: '已复制完整表格', icon: 'success' })"""),
]


def strip_comments(s):
    s = re.sub(r'<!--.*?-->', '', s, flags=re.S)
    s = re.sub(r'/\*.*?\*/', '', s, flags=re.S)
    return s


def check_pair(wxml):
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
    return (False, '未闭合：%s' % stack[-1]) if stack else (True, '')


def event_names(wxml):
    return set(re.findall(r'(?:bind|catch)(?:tap|change|longpress|touchstart|touchmove|touchend|input|confirm|blur|focus|submit|scroll)="([^"]+)"', wxml))


def methods(js):
    return set(re.findall(r'^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{', js, re.M))


def pname_rule(wxss):
    m = re.search(r'^\.pname\{([^}]*)\}', wxss, re.M)
    return m.group(0) if m else ''


def probe_helper(helper_text, cases):
    """用 node 执行「真实」判定模块，避免在守卫里复刻一份可能写错的逻辑。"""
    with tempfile.NamedTemporaryFile(mode='w', suffix='.js', encoding='utf-8', delete=False) as f:
        f.write(helper_text)
        tmp = Path(f.name)
    script = ("const m=require(process.argv[1]);const cs=JSON.parse(process.argv[2]);"
              "console.log(JSON.stringify(cs.map(c=>[m.displayUnits(c),m.isLongName(c),m.NAME_LONG_UNITS])))")
    try:
        r = subprocess.run(['node', '-e', script, str(tmp), json.dumps(cases, ensure_ascii=False)],
                           capture_output=True, text=True, timeout=15)
        if r.returncode != 0:
            return None, r.stderr.strip()
        return json.loads(r.stdout.strip()), ''
    finally:
        tmp.unlink(missing_ok=True)


# 行为矩阵：(名称, 期望是否可点)。中文 1 当量、半角 0.55、空格 0.3，阈值 11。
CASES = [
    ('蒙牛真果粒草莓味', False),
    ('伊利安慕希原味', False),
    ('光明如实发酵乳无蔗糖版', False),      # 11 个中文：边界内，短名
    ('一' * 11, False),                      # 恰好 11 当量
    ('一' * 12, True),                       # 12 当量：开始可点
    ('一二三四五六七八九十甲乙', True),
    ('蒙牛真果粒草莓味250g*12盒整箱装促销版', True),
    ('蒙牛纯牛奶250ml*12整箱', True),        # 中英混排
    ('Mengniu Deluxe Pure Milk 250ml*12', True),
    ('A' * 20, False),                       # 20×0.55 = 11.0，边界内
    ('A' * 21, True),
    ('一' * 60, True),                       # 超长：浮层内部滚动
    ('', False), (None, False), (123, False), ('   ', False),
]


def run(cur, bak, helper_text, label='正式', scope_check=True):
    w, j, s = cur['wxml'], cur['js'], cur['wxss']
    bw, bj, bs = bak['wxml'], bak['js'], bak['wxss']
    errs = []

    # ---- G1 省略号截断一字未改 ----
    rule_now, rule_old = pname_rule(s), pname_rule(bs)
    if rule_now != rule_old or not rule_now:
        errs.append('G1 .pname 规则被改动或丢失（%r → %r）' % (rule_old, rule_now))
    for key in ('overflow:hidden', 'text-overflow:ellipsis', 'white-space:nowrap'):
        if key not in rule_now:
            errs.append('G1 .pname 缺省略号声明：%s' % key)
    # 其它列宽规则不许动
    for sel in ('.w1{', '.w3{', '.w4{'):
        now = re.search(r'^' + re.escape(sel) + r'[^}]*\}', s, re.M)
        old = re.search(r'^' + re.escape(sel) + r'[^}]*\}', bs, re.M)
        if (now.group(0) if now else '') != (old.group(0) if old else ''):
            errs.append('G1 列宽规则被改动：%s' % sel)

    # ---- G2 短名节点逐字不变 ----
    short = re.search(r'<view class="pname"([^>]*)>([^<]*)</view>', w)
    if not short:
        errs.append('G2 找不到短名分支节点')
    else:
        attrs, body = short.group(1).strip(), short.group(2)
        if attrs.replace('wx:else', '').strip():
            errs.append('G2 短名分支多了属性：%s' % attrs)
        if 'wx:else' not in attrs:
            errs.append('G2 短名分支缺 wx:else')
        if body != '{{item.product_name}}':
            errs.append('G2 短名插值被改：%s' % body)
        if re.search(r'(?:bind|catch)\w+="', attrs):
            errs.append('G2 短名被挂了点击事件（应完全保持原样）')
    old_short = re.search(r'<view class="pname">([^<]*)</view>', bw)
    if not old_short or old_short.group(1) != '{{item.product_name}}':
        errs.append('G2 备份里的短名节点不符合预期')

    # ---- G3 不冒泡、不干扰同行其它操作 ----
    lng = re.search(r'<view class="pname tap"([^>]*)>', w)
    if not lng:
        errs.append('G3 找不到长名分支节点')
    else:
        a = lng.group(1)
        if 'catchtap="showFullName"' not in a:
            errs.append('G3 长名未用 catchtap="showFullName"')
        if re.search(r'bind\w+="', a):
            errs.append('G3 长名用了 bind*，会冒泡到行展开来源')
        if 'wx:if="{{item.nameLong}}"' not in a or 'data-index="{{index}}"' not in a:
            errs.append('G3 长名缺条件或行下标')
    row_now = re.search(r'<view class="tr row-tap[^>]*>', w)
    row_old = re.search(r'<view class="tr row-tap[^>]*>', bw)
    if not row_now or not row_old or row_now.group(0) != row_old.group(0):
        errs.append('G3 行容器 bindtap="toggleSrc" 被改动')
    if w.count('catchtap="closeFullName"') != 1 or 'catchtap="noop"' not in w:
        errs.append('G3 浮层 mask/box 未用 catchtap 拦穿透')
    # 事件是否有对应方法统一交给 G7，避免规则职责重叠造成自证噪声
    # 浮层必须在循环之外
    if w.find('</block>') > w.find('class="fullname-mask"'):
        errs.append('G3 浮层被放进了 wx:for 循环内')

    # ---- G4a copyAll 正向契约（v838；**不依赖备份**，任何模式都跑） -------------
    #   🔴 原判据是"函数体与 v824 改前逐字节相同"，那守的是"v824 那轮没碰它"。
    #      现在业务上明确要改它（按钮改名 + 加按单位合计），若沿用原判据，这条会永久红着
    #      ⇒ 迟早被人当噪声关掉，反而把真正"复制功能被改坏"一起放过去。
    #      改成**正向契约 + 反向断言**：
    #        ① 必须有按单位分组的 Map —— 低温奶同时有箱/提/袋/瓶，把 total_qty 直接相加
    #           （120 箱 + 30 袋 = 150）是没有物理意义的假数，拿它去下单直接报错量；
    #        ② 主表 + 来源明细两段都必须还在（删任一段都是功能丢失）。
    #      放在范围闸**之外**：范围闸比对备份、只对"这一轮改了什么"负责；
    #      这两条是"代码本身必须成立的性质"，selftest 关掉范围闸时也必须照样生效。
    m1 = re.search(r'  copyAll\(\)\s*\{.*?\n  \}', j, re.S)
    if not m1:
        errs.append('G4 copyAll 函数不存在（复制功能整个丢了）')
    else:
        body = m1.group(0)
        if 'new Map()' not in body or 'byUnit' not in body:
            errs.append('G4 copyAll 缺按单位分组的合计（跨单位直接相加是假数）')
        if re.search(r'\b(?:sum|total|all)\s*\+=[^\n]*total_qty', body):
            errs.append('G4 copyAll 把所有 total_qty 累加到单变量（跨单位求和，箱袋相加）')
        # 🔴 判串必须带转义与表头：只查裸的「来源明细」会被上面那行注释
        #    `// 来源明细` 骗过 —— 段落删了、注释还在 ⇒ 判绿（第一版就这么假绿了一次）。
        for want in ('\\n来源明细\\n', '商品\\t单位\\t合计'):
            if want not in body:
                errs.append('G4 copyAll 缺复制段：%s' % want)

    # ---- G4b 范围闸：还原后逐字节相等 / wxss 改前行零丢失 ----
    if scope_check:
        for kind, edits, now, old in (('wxml', WXML_EDITS, w, bw), ('js', JS_EDITS, j, bj)):
            restored = now
            for new, before in edits:
                if new not in restored:
                    errs.append('G4 [%s] 约定改动段未找到：%s…' % (kind, new[:48].replace('\n', '⏎')))
                    continue
                restored = restored.replace(new, before, 1)
            if restored != old:
                errs.append('G4 [%s] 除约定段外还有其它改动（长度 %d → 备份 %d）' % (kind, len(restored), len(old)))
        # wxss：①先把登记段还原；②要求"改前每一行都原样、按顺序还在"。
        #   这比原来的"纯追加（前缀比较）"只多允许一件事：登记过的那几行可以被改写。
        #   删除 / 改写未登记的既有行照样抓 —— 判别力没有降。
        #   （v824 自己新增的浮层样式是**追加行**，天然满足第②条，不需要额外登记。）
        restored_s, ws_ok = s, True
        for new, before in WXSS_EDITS:
            if new not in restored_s:
                errs.append('G4 [wxss] 约定改动段未找到：%s' % new[:48])
                ws_ok = False
                continue
            restored_s = restored_s.replace(new, before, 1)
        if ws_ok:
            pos, miss = 0, []
            for ln in bs.splitlines():
                if not ln.strip():
                    continue
                hit = restored_s.find(ln, pos)
                if hit < 0:
                    miss.append(ln.strip()[:40])
                    break
                pos = hit + len(ln)
            if miss:
                errs.append('G4 [wxss] 改前样式行丢失或被改动：%s' % miss)
        if len(s) <= len(bs):
            errs.append('G4 [wxss] 没有新增样式')
        for key in ('r.total_qty', 'r.ai_suggested_qty', 'r.sources', 'r.product_name'):
            if j.count(key) < bj.count(key):
                errs.append('G4 汇总字段被改写：%s' % key)

    # ---- G5 浮层可读可关闭 ----
    if 'wx:if="{{fullNameOpen}}"' not in w or 'fullNameOpen: false' not in j:
        errs.append('G5 浮层没有条件渲染或默认不是关闭')
    if '<view class="fullname-text">{{fullName}}</view>' not in w:
        errs.append('G5 完整名称插值丢失')
    txt = re.search(r'^\.fullname-text\{([^}]*)\}', s, re.M)
    if not txt:
        errs.append('G5 缺 .fullname-text 样式')
    else:
        t = txt.group(1)
        fs = re.search(r'font-size:(\d+)rpx', t)
        if not fs or int(fs.group(1)) < 32:
            errs.append('G5 完整名字号过小（应 ≥32rpx）')
        for key in ('word-break:break-all', 'line-height:', 'max-height:'):
            if key not in t:
                errs.append('G5 完整名缺可读性样式：%s' % key)
    closes = len(re.findall(r'(?:bind|catch)tap="closeFullName"', w))
    if closes < 2:
        errs.append('G5 关闭入口少于 2 个（遮罩 + 关闭按钮）')
    if not re.search(r'  closeFullName\(\)\s*\{[^}]*fullNameOpen:\s*false', j):
        errs.append('G5 closeFullName 未把浮层置为关闭')
    # 用固定注释头定位新增段，不用「改前内容是前缀」——自证会故意改坏旧规则，
    # 那种情况下前缀失配会让 G5 跟着报一堆无关错（连锁噪声）。
    MARK = '/* ── 长名称查看 ──'
    tail = s.split(MARK, 1)[1] if MARK in s else ''
    if 'var(--brand)' not in tail or '#0f766e' in tail.lower():
        errs.append('G5 新增样式品牌色写法不合规')
    if '.fullname-close::after{border:none}' not in tail:
        errs.append('G5 关闭按钮未去掉小程序默认边框')
    # v825：弹层内只保留商品名称本身，不得再出现「展示规则说明 / 实现说明 / 重复解释」文案
    for key in ('完整商品名称', '表格里仍以省略号显示', '避免撑开列宽', '此处为完整名称',
                'fullname-label', 'fullname-tip'):
        if key in w or key in s:
            errs.append('G5 弹层残留冗余说明文案：%s' % key)

    # ---- G6 判定模块真实行为矩阵 ----
    out, why = probe_helper(helper_text, [c[0] for c in CASES])
    if out is None:
        errs.append('G6 判定模块执行失败：%s' % why)
    else:
        for (name, want), (units, got, thr) in zip(CASES, out):
            if got != want:
                errs.append('G6 判定错误 %r：期望 %s，实测 %s（%.2f 当量）' % (name, want, got, units))
        if out[0][2] != 11:
            errs.append('G6 阈值不是 11（列宽推导变了要同步改）')
        # 当量本身也要合理：中文 1、半角 0.55、空格 0.3
        probe2, _ = probe_helper(helper_text, ['中', 'A', ' '])
        if probe2 and [round(x[0], 2) for x in probe2] != [1.0, 0.55, 0.3]:
            errs.append('G6 字符当量算法异常：%s' % [x[0] for x in probe2])

    # ---- G7 标签配对 + 事件有方法 ----
    ok, why = check_pair(w)
    if not ok:
        errs.append('G7 标签不配对：%s' % why)
    missing = sorted(event_names(w) - methods(j))
    if missing:
        errs.append('G7 事件无对应方法：%s' % missing)

    if errs:
        print('[%s] ❌ %d 项不通过' % (label, len(errs)))
        for e in errs:
            print('   - ' + e)
        return False, errs
    print('[%s] ✅ G1~G7 全绿｜省略号未动 · 短名原样 · catchtap 不冒泡 · 其它列/汇总字段未动 · 复制含按单位合计 · 浮层可关 · %d 例行为矩阵'
          % (label, len(CASES)))
    return True, []


def selftest(cur, bak, helper_text):
    """故意改坏 8 处：每处必须「只」由对应规则报错，否则是守卫假绿。

    改动落在约定段内部的样本会连带触发 G4 的范围闸（前序 v823 踩过的连锁噪声），
    故这类样本关闭 scope_check；另设一个「约定段之外多改一处」的样本专门验 G4。
    """
    def probe(w, j, s, h, scope=True):
        buf = io.StringIO()
        with redirect_stdout(buf):
            ok, _ = run({'wxml': w, 'js': j, 'wxss': s}, bak, h,
                        label='自证', scope_check=scope)
        lines = [l.strip() for l in buf.getvalue().splitlines() if l.strip().startswith('- ')]
        return ok, [re.search(r'G\d', l).group(0) for l in lines if re.search(r'G\d', l)]

    W, J, S = cur['wxml'], cur['js'], cur['wxss']
    cases = [
        ('去掉省略号', 'G1', W, J,
         S.replace('.pname{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
                   '.pname{overflow:hidden;white-space:nowrap}', 1), helper_text, False),
        ('给短名也挂点击', 'G2', W.replace('<view class="pname" wx:else>',
                                    '<view class="pname" wx:else catchtap="showFullName">', 1),
         J, S, helper_text, False),
        ('长名改回 bindtap（冒泡）', 'G3', W.replace('catchtap="showFullName"',
                                            'bindtap="showFullName"', 1), J, S, helper_text, False),
        ('额外改一处其它列', 'G4', W.replace('class="td w3 num"', 'class="td w3 num" data-x="1"', 1),
         J, S, helper_text, True),
        ('删掉关闭按钮', 'G5', W.replace('      <button class="fullname-close" bindtap="closeFullName">关闭</button>\n', '', 1),
         J, S, helper_text, False),
        ('阈值改成 100（全不可点）', 'G6', W, J, S,
         helper_text.replace('NAME_LONG_UNITS = 11', 'NAME_LONG_UNITS = 100'), False),
        ('删掉 showFullName 方法', 'G7', W, J.replace("""  showFullName(e) {
    const i = Number(e.currentTarget.dataset.index)
    if (isNaN(i) || i < 0 || i >= this.data.rows.length) return
    this.setData({ fullName: String(this.data.rows[i].product_name || ''), fullNameOpen: true })
  },
""", '', 1), S, helper_text, False),
        ('把弹层说明文案加回来', 'G5', W.replace('      <view class="fullname-text">{{fullName}}</view>',
                                        '      <view class="fullname-label">完整商品名称</view>\n'
                                        '      <view class="fullname-text">{{fullName}}</view>', 1),
         J, S, helper_text, False),
        # v838：合计一旦退化成「所有 total_qty 直接相加」⇒ 箱袋混算（120 箱 + 30 袋 = 150），
        #   反向断言必须抓到。这条比"函数被改动"重要得多：改了函数不可怕，算错量才可怕。
        ('合计偷偷跨单位相加', 'G4', W,
         J.replace('const byUnit = new Map()',
                   'let sum = 0\n    for (const r of rows) { sum += Number(r.total_qty) }\n'
                   '    const byUnit = new Map()', 1), S, helper_text, False),
        # v838：来源明细整段被删（只复主表）也是功能丢失
        ('删掉来源明细段', 'G4', W,
         J.replace("text += '\\n来源明细\\n'", "text += ''", 1), S, helper_text, False),
    ]
    caught = 0
    for name, expect, w, j, s, h, scope in cases:
        ok, rules = probe(w, j, s, h, scope)
        good = (not ok) and expect in rules and all(r == expect for r in rules)
        if good:
            caught += 1
            print('   ✅ 抓到：%s（仅 %s，%d 条报错）' % (name, expect, len(rules)))
        else:
            print('   ❌ 自证不合格：%s 期望仅 %s，实际 %s，ok=%s' % (name, expect, rules, ok))
    print('反向自证：%d/%d' % (caught, len(cases)))
    return caught == len(cases)


if __name__ == '__main__':
    cur = {k: read(v[0]) for k, v in FILES.items()}
    bak = {k: read(v[1]) for k, v in FILES.items()}
    helper = read(HELPER)
    ok, _ = run(cur, bak, helper)
    if '--selftest' in sys.argv:
        print()
        if not selftest(cur, bak, helper):
            print('❌ 守卫本身无效，禁止发版')
            sys.exit(2)
    sys.exit(0 if ok else 1)
