#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v820 · 填报页信息架构改版（按「三页成套稿 1/3」定稿落地）

只做三件事，且**不删任何功能节点、不改任何事件与条件**：
  1) 门店 + 期次两条 store-bar 合成一张紧凑头部 brief-head；
  2) 12 类横幅收进一张「本期要点」卡：
     · notice-sticky = 阻塞类（已报单 / 期次截止 / 无门店）+ 关键回执，永不折叠；
     · notice-brief  = 非阻塞默认只露 2 条（进度、未读通知）；
     · notice-more   = 其余功能入口与参考提示，wx:if="{{noticeOpen}}" 折叠；
  3) 搜索 / 扫码结果 / 筛选 / 商品清单顺序不变，清单回到首屏。

自证（写完立即跑）：事件名、open-type、wx:if/wx:elif 条件、各类节点数逐一比对，
改动前必须是改动后的子集；新增只允许 noticeOpen / toggleNotice 两个。
"""
import re
import shutil
import sys
from pathlib import Path

ROOT = Path('/Users/zhangjunfeng/Documents/laozhangai-product/forecast-order-miniprogram-20260812T023419087Z/miniprogram/pages/fill')
PROJ = Path('/Users/zhangjunfeng/Documents/laozhangai-product')
WXML, WXSS, JS = ROOT / 'fill.wxml', ROOT / 'fill.wxss', ROOT / 'fill.js'
BAK = PROJ / '.workbuddy/artifacts/v820-fill-backup'


def die(msg):
    print('ABORT: ' + msg)
    sys.exit(1)


before_wxml = WXML.read_text(encoding='utf-8')
lines = before_wxml.splitlines(keepends=True)

# ---------- 锚点校验：行号漂移就停手，绝不盲改 ----------
ANCHORS = {
    1: '<view class="page ',
    3: '  <view class="store-bar">',
    18: '  <view class="store-bar">',
    30: '  <view class="share-bar"',
    34: '  <view class="reported-note"',
    39: '  <view class="period-warn"',
    40: '  <view class="period-warn period-warn-future"',
    47: '  <view class="pending-bar"',
    61: '  <view class="msg-bar"',
    75: '  <view class="sample-bar"',
    81: '  <view class="sample-info"',
    92: '  <view class="no-store-note"',
    98: '  <view class="recent-stores"',
    104: '  <view class="draft-banner"',
    118: '  <view class="last-bar last-bar-srv',
    126: '  <view class="last-bar last-bar-done"',
    131: '  <view class="last-bar" wx:elif',
    146: '  <view class="offline-banner"',
    153: '  <view class="search-bar">',
    173: '  <view class="scan-res ',
    192: '  <view class="filter-bar"',
    213: '  <view class="bw-bar"',
    221: '  <view class="prod-head">',
    239: '  <view class="fresh-bar"',
    244: '  <view class="prod-list">',
    455: '</view>',
}
for n, frag in ANCHORS.items():
    if n > len(lines) or frag not in lines[n - 1]:
        die('L%d 锚点不符，文件已漂移：%r' % (n, lines[n - 1].rstrip() if n <= len(lines) else 'EOF'))

# 防重复执行
if 'notice-card' in before_wxml or 'noticeOpen' in before_wxml:
    die('要点卡已存在，拒绝重复执行（先回滚再重跑）')


def seg(a, b):
    """取 1-based 闭区间原文，逐字节保留（含注释）。"""
    return ''.join(lines[a - 1:b])


# ---------- 原块（内容与注释一字不改，只换位置） ----------
head_store = seg(2, 15)
head_period = seg(17, 29).replace('<view class="store-bar">',
                                  '<view class="store-bar store-bar-sub">', 1)

blk_warn = seg(34, 40)          # reported-note wx:if + period-warn wx:elif ×2（链必须连续）
blk_nostore = seg(90, 95)       # 阻塞：无门店
blk_last = seg(112, 135)        # 阻塞：已报单（serverSub / submittedInfo）+ 参考：上次报单（wx:elif 链）
blk_deadcomment = seg(137, 143)  # 「M9 死代码」说明，紧跟 last-bar
blk_sampleinfo = seg(79, 88)    # 样单/继续修改来源回执（含「收起」）
blk_pending = seg(42, 53)       # 默认 2 条之一：进度
blk_msg = seg(55, 68)           # 默认 2 条之二：未读通知

blk_share = seg(30, 33)         # 微信原生分享 button，必须保留实体节点
blk_sample = seg(70, 78)
blk_recent = seg(97, 101)
blk_draft = seg(103, 110)       # 草稿提交 / 清空（破坏性操作，展开后照常可点）
blk_offline = seg(145, 146)
blk_bw = seg(203, 218)
blk_fresh = seg(232, 242)

blk_search = seg(148, 167)
blk_scan = seg(169, 181)        # 扫码结果：必须紧跟搜索框，不进卡
blk_filter = seg(183, 201)
blk_prodhead = seg(220, 230)
tail = seg(244, 455)            # 商品清单 / 已选 / 底部提交栏 / 核对层 / 回顶 —— 原样

# ---------- 新增胶水 ----------
BRIEF_OPEN = (
    '  <!-- v820：门店 + 期次合成一个紧凑头部（原来两条整宽白条）。\n'
    '       picker 的 range / range-key / value / bindchange 一字未改，只压内距与字号。 -->\n'
    '  <view class="brief-head">\n'
)
BRIEF_CLOSE = '  </view>\n\n'

CARD_OPEN = (
    '  <!-- v820：「本期要点」卡 —— 12 类横幅收成一张卡。\n'
    '       🔴 所有横幅节点、wx:if 条件、bind 事件、open-type 全部原样保留，只重排位置：\n'
    '         · sticky = 阻塞类（已报单 / 期次截止 / 无门店）与关键回执，永不折叠（老张拍板）；\n'
    '         · brief  = 非阻塞默认只露 2 条（进度、未读通知）；\n'
    '         · more   = 其余功能入口与参考提示，点卡底展开。\n'
    '       ⚠️ reported-note(wx:if) / period-warn(wx:elif×2) 与 last-bar(wx:if / wx:elif×2)\n'
    '          两条 wx:elif 链必须各自连续，中间不许插入任何元素节点（注释不受影响）。 -->\n'
    '  <view class="notice-card">\n'
    '    <view class="notice-hd">\n'
    '      <text class="notice-hd-t">本期要点</text>\n'
    '      <text class="notice-hd-s">按紧急程度排 · 默认露 2 条 · 阻塞常显</text>\n'
    '    </view>\n'
    '    <view class="notice-sticky">\n'
)
STICKY_CLOSE_BRIEF_OPEN = '    </view>\n    <view class="notice-brief">\n'
BRIEF_CLOSE_MORE_OPEN = (
    '    </view>\n'
    '    <view class="notice-more" wx:if="{{noticeOpen}}">\n'
)
MORE_CLOSE = '    </view>\n'

# 「其余 N 条」= 折叠区 7 个条件的真实条数，由模板实时算，不写死、不进 setData
MORE_COUNT = (
    '(periods.length ? 1 : 0) + '
    '(periods.length ? (!submitResult ? 1 : 0) : 0) + '
    '(recentStores.length ? 1 : 0) + '
    '(pendingSubmit ? (cartCount ? 1 : 0) : 0) + '
    '(offline ? 1 : 0) + (bwBanner ? 1 : 0) + (salesFresh ? 1 : 0)'
)
TOGGLE = (
    '    <!-- 0 条时整条不渲染（不给「展开 0 条」这种假入口）；有草稿时在文案里点名，\n'
    '         免得破坏性操作被折叠后找不到。 -->\n'
    '    <view class="notice-toggle" '
    'wx:if="{{periods.length || recentStores.length || (pendingSubmit && cartCount) || offline || bwBanner || salesFresh}}" '
    'bindtap="toggleNotice">\n'
    '      <text class="notice-toggle-t">其余 {{' + MORE_COUNT + '}} 条：功能入口与参考提示'
    '{{pendingSubmit && cartCount ? \' · 含未提交草稿\' : \'\'}}</text>\n'
    '      <text class="notice-toggle-a">{{noticeOpen ? \'收起 ▴\' : \'展开 ▾\'}}</text>\n'
    '    </view>\n'
)
CARD_CLOSE = '  </view>\n\n'

NEW_WXML = ''.join([
    lines[0],
    BRIEF_OPEN, head_store, head_period, BRIEF_CLOSE,
    CARD_OPEN,
    blk_warn, blk_nostore, blk_last, blk_deadcomment, blk_sampleinfo,
    STICKY_CLOSE_BRIEF_OPEN,
    blk_pending, blk_msg,
    BRIEF_CLOSE_MORE_OPEN,
    blk_share, blk_sample, blk_recent, blk_draft, blk_offline, blk_bw, blk_fresh,
    MORE_CLOSE, TOGGLE, CARD_CLOSE,
    blk_search, blk_scan, blk_filter, blk_prodhead,
    tail,
])

# ---------- WXSS：只追加，不改任何既有规则 ----------
WXSS_BLOCK = '''

/* ==================== v820 · 填报页信息架构：紧凑头部 + 本期要点卡 ====================
   🔴 只做「收拢」：所有横幅节点原样保留，这里仅把卡内条目的外边距/圆角/描边改成行式。
      语义底色（橙进度 / 绿已报 / 红阻塞 / 灰参考）全部保留，不引入新色值。
   🔴 品牌色一律走 var(--brand) 系列，不写字面量（check-miniprogram-brand.mjs 守卫）。 */
.brief-head{margin:16rpx 24rpx 0;background:#fff;border:1rpx solid var(--brand-border);border-radius:16rpx;overflow:hidden}
.brief-head .store-bar{padding:18rpx 24rpx;background:transparent;border-bottom:1rpx solid #f0f3f2}
.brief-head .store-bar-sub{padding-top:14rpx;padding-bottom:14rpx;border-bottom:0}
.brief-head .store-name{font-size:28rpx}
.brief-head .store-count{font-size:24rpx}

.notice-card{margin:16rpx 24rpx 0;background:#fff;border:1rpx solid var(--brand-border);border-radius:16rpx;overflow:hidden}
.notice-hd{display:flex;align-items:center;justify-content:space-between;padding:16rpx 24rpx;border-bottom:1rpx solid #eef3f2}
.notice-hd-t{font-size:28rpx;font-weight:700;color:var(--brand-ink)}
.notice-hd-s{font-size:22rpx;color:#86868b}
/* 卡内统一成「行」：去外边距、去圆角、只留一条分隔线 */
.notice-card .period-warn,.notice-card .reported-note,.notice-card .share-bar,
.notice-card .pending-bar,.notice-card .msg-bar,.notice-card .sample-bar,
.notice-card .sample-info,.notice-card .no-store-note,.notice-card .recent-stores,
.notice-card .draft-banner,.notice-card .last-bar,.notice-card .offline-banner,
.notice-card .bw-bar,.notice-card .fresh-bar{
  margin:0;border-radius:0;border-top:0;border-left:0;border-right:0;
  border-bottom:1rpx solid #f0f3f2;
}
.notice-card .recent-stores{padding:14rpx 24rpx}
/* 阻塞类左侧红条：一眼区分「影响能不能提交」与「仅供参考」 */
.notice-sticky .period-warn,.notice-sticky .reported-note,
.notice-sticky .no-store-note,.notice-sticky .last-bar-srv,.notice-sticky .last-bar-done{
  border-left:6rpx solid #dc2626;
}
.notice-toggle{display:flex;align-items:center;justify-content:space-between;gap:16rpx;padding:18rpx 24rpx;background:#f7f9f8}
.notice-toggle-t{font-size:22rpx;color:#586a68;flex:1;line-height:1.5}
.notice-toggle-a{font-size:24rpx;color:var(--brand);font-weight:600;flex:0 0 auto}
'''

# ---------- JS：一个 data 字段 + 一个开关方法 ----------
JS_DATA_OLD = '    msgUnread: 0,\n  },'
JS_DATA_NEW = (
    '    msgUnread: 0,\n'
    '    /* v820：本期要点卡的展开态。默认 false = 只露阻塞类 + 2 条非阻塞提示。\n'
    '       🔴 折叠区里的横幅条件一个没删，展开后全部原样渲染；「其余 N 条」由 wxml\n'
    '          直接按条件实时相加，不在这里维护计数（少一处 setData 就少一处说谎）。 */\n'
    '    noticeOpen: false,\n'
    '  },'
)
JS_METHOD_OLD = '  toggleCart() { this.setData({ cartOpen: !this.data.cartOpen }) },\n'
JS_METHOD_NEW = (
    '  toggleCart() { this.setData({ cartOpen: !this.data.cartOpen }) },\n'
    '  /* v820：本期要点卡展开 / 收起。只动这一个布尔，不碰任何业务数据。 */\n'
    '  toggleNotice() { this.setData({ noticeOpen: !this.data.noticeOpen }) },\n'
)

before_js = JS.read_text(encoding='utf-8')
if JS_DATA_OLD not in before_js:
    die('fill.js data 段锚点未命中')
if JS_METHOD_OLD not in before_js:
    die('fill.js toggleCart 锚点未命中')
if 'noticeOpen' in before_js or 'toggleNotice' in before_js:
    die('fill.js 已有 v820 痕迹，拒绝重复执行')

new_js = before_js.replace(JS_DATA_OLD, JS_DATA_NEW, 1).replace(JS_METHOD_OLD, JS_METHOD_NEW, 1)

# ---------- 自证 1：节点 / 事件 / 条件零丢失 ----------
TAG_RE = re.compile(r'<(view|block|button|input|picker|scroll-view|text)\b')
EVENT_RE = re.compile(r'\bbind(?:tap|input|change|longpress|touchstart|touchmove|touchend|touchcancel|blur|focus|confirm|scroll|lower|upper)\s*=\s*"([^"]+)"')
CATCH_RE = re.compile(r'\bcatch(?:tap|touchmove)\s*=\s*"([^"]+)"')
COND_RE = re.compile(r'\bwx:(?:if|elif|else|for)\s*=\s*"\{\{([^}]*)\}\}"')
OPEN_RE = re.compile(r'\bopen-type\s*=\s*"([^"]+)"')


def bag(text, rx):
    out = {}
    for m in rx.finditer(text):
        out[m.group(1) if m.lastindex else m.group(0)] = out.get(m.group(1) if m.lastindex else m.group(0), 0) + 1
    return out


def tagbag(text):
    out = {}
    for m in TAG_RE.finditer(text):
        out[m.group(1)] = out.get(m.group(1), 0) + 1
    return out


for label, rx in [('标签', None), ('bind 事件', EVENT_RE), ('catch 事件', CATCH_RE),
                  ('wx:if/elif/for 条件', COND_RE), ('open-type', OPEN_RE)]:
    b = tagbag(before_wxml) if rx is None else bag(before_wxml, rx)
    a = tagbag(NEW_WXML) if rx is None else bag(NEW_WXML, rx)
    missing = {k: v for k, v in b.items() if a.get(k, 0) < v}
    if missing:
        die('%s 丢失：%s' % (label, missing))
    added = {k: a[k] - b.get(k, 0) for k in a if a[k] > b.get(k, 0)}
    if label == 'bind 事件' and added != {'toggleNotice': 1}:
        die('bind 事件新增项超出预期：%s' % added)
    if label == 'open-type' and added:
        die('open-type 不允许新增：%s' % added)
    # 标签允许新增：胶水层本身就要加 view / text 容器，后面单独核对类型白名单

# 标签数：新增胶水 view 是允许的，单独核对「原有标签类型无减少」已在上面 missing 覆盖；
# 这里额外确认新增的只是 view/text 两类，且数量与胶水一致。
tag_added = {k: tagbag(NEW_WXML)[k] - tagbag(before_wxml).get(k, 0)
             for k in tagbag(NEW_WXML) if tagbag(NEW_WXML)[k] > tagbag(before_wxml).get(k, 0)}
if set(tag_added) - {'view', 'text'}:
    die('出现非预期新增标签类型：%s' % tag_added)
print('自证 1 ✅ 事件 / open-type / 条件 / 原有标签 零丢失；新增 bind 仅 toggleNotice')

# ---------- 自证 2：两条 wx:elif 链逐字节保留 ----------
# 链是整块搬运的（seg 原样返回），所以「链原文仍在 + elif 总数不变」就等价于链没被打断：
# 任何在 wx:if 与 wx:elif 之间插元素的行为都会改写这段原文或改变 elif 数量。
for name, chain in [('reported-note → period-warn ×2', seg(34, 40)),
                    ('last-bar wx:if → wx:elif ×2', seg(118, 135))]:
    if chain not in NEW_WXML:
        die('链原文被改动：%s' % name)
n_elif_b = len(re.findall(r'wx:elif=', before_wxml))
n_elif_a = len(re.findall(r'wx:elif=', NEW_WXML))
if n_elif_b != n_elif_a:
    die('wx:elif 数量变化 %d -> %d' % (n_elif_b, n_elif_a))
print('自证 2 ✅ 两条 wx:elif 链逐字节保留（%d 个 elif 未增减）' % n_elif_a)

# ---------- 写入：先备份，再一次性落盘 ----------
BAK.mkdir(parents=True, exist_ok=True)
for f in (WXML, WXSS, JS):
    shutil.copy2(f, BAK / f.name)
print('备份 → %s' % BAK)

WXML.write_text(NEW_WXML, encoding='utf-8')
WXSS.write_text(WXSS.read_text(encoding='utf-8').rstrip('\n') + '\n' + WXSS_BLOCK, encoding='utf-8')
JS.write_text(new_js, encoding='utf-8')

print('✅ 已写入：fill.wxml（重排）/ fill.wxss（追加 %d 行）/ fill.js（+1 字段 +1 方法）'
      % len(WXSS_BLOCK.splitlines()))
print('   折叠区 7 类：分享 / 样单 / 最近门店 / 草稿 / 断网 / 可报品牌 / 销量新鲜度')
print('   常显区：无可报期次·窗口已过·未开始 / 无门店 / 已报单(含上次快照) / 样单回执')
print('   默认 2 条：报单进度 / 未读通知')
