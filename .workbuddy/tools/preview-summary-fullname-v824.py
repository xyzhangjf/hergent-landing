#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v824 静态预览：汇总总表长名省略号 + 点开看全称浮层。

⚠️ 静态模拟，非微信开发者工具真机截图。
   按 375 / 320 两种屏宽**分别**换算 rpx（750rpx = 屏宽），否则 320 屏会被
   误判成「弹层挤出屏幕」——上一轮预览踩过缩放失真的坑。
   唯一覆写：把真机上的 position:fixed 改成 absolute，让遮罩只覆盖手机屏而非浏览器窗口。
输出 artifacts/汇总总表长名全称预览-v824.html
"""
import re
from pathlib import Path

PROJ = Path('/Users/zhangjunfeng/Documents/laozhangai-product')
MP = PROJ / 'forecast-order-miniprogram-20260812T023419087Z' / 'miniprogram'
OUT = PROJ / 'artifacts' / '汇总总表长名全称预览-v824.html'
WXSS = (MP / 'pages' / 'summary' / 'summary.wxss').read_text(encoding='utf-8')

LONG_NAME = '蒙牛真果粒草莓味250g*12盒整箱装促销限量版'


def scope(sel, k):
    s = re.sub(r'/\*.*?\*/', '', WXSS, flags=re.S)
    s = re.sub(r'(\d+(?:\.\d+)?)rpx', lambda m: '%.2fpx' % (float(m.group(1)) * k), s)
    out = []
    for m in re.finditer(r'([^{}]+)\{([^{}]*)\}', s):
        selectors, body = m.group(1).strip(), m.group(2)
        if not selectors or selectors.startswith('@'):
            out.append(m.group(0))
            continue
        parts = [sel + ' ' + x.strip() for x in selectors.split(',')]
        out.append(', '.join(parts) + ' {' + body + '}')
    return '\n'.join(out)


CSS_375 = scope('.s375', 375 / 750)
CSS_320 = scope('.s320', 320 / 750)

HEAD = '''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>汇总总表长名全称预览 v824</title>
<style>
:root{--brand:#0f766e;--brand-bg:#ecf4f3;--brand-border:#b7d6d4;--brand-ink:#0a4c46;--brand-mute:#9fc8c5}
*{box-sizing:border-box;margin:0;padding:0}
body{background:#e9edec;font-family:"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif;padding:26px}
.wrap{width:1540px;margin:0 auto}
h1{font-size:27px;color:#16211f;font-weight:800}
.sub{font-size:13px;color:#586a68;margin:8px 0 20px;line-height:1.65}
.screens{display:flex;gap:22px;align-items:flex-start}
.col{display:flex;flex-direction:column;align-items:center}
.screen{position:relative;width:375px;height:620px;background:#f5f5f7;border:6px solid #20282a;border-radius:24px;overflow:hidden;display:flex;flex-direction:column;flex:none}
.screen.w320{width:320px}
.nav{height:34px;background:var(--brand);color:#fff;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center;flex:none}
.body{flex:1;overflow:hidden}
.tag{font-size:11px;color:#6b7c7a;text-align:center;margin-top:8px;font-weight:700}
.tag b{color:#0a4c46}
.page{min-height:0;padding-bottom:0}
button{font-family:inherit;border:0;background:none}
''' + CSS_375 + '\n' + CSS_320 + '''
/* 预览专用：真机是 fixed 覆盖整屏，这里改成 absolute 只覆盖手机屏 */
.s375 .fullname-mask,.s320 .fullname-mask{position:absolute;left:0;top:0;right:0;bottom:0}
</style></head><body><div class="wrap">
<h1>汇总总表 · 长名省略号 + 点开看全称（v824）</h1>
<p class="sub">用改动后的真实样式、按 375 / 320 屏宽分别换算 rpx 渲染的静态模拟（非真机截图）｜
左起：375 列表态 / 375 弹层态 / 320 列表态 / 320 弹层态｜长名在表格里仍是单行省略号，短名与原样式逐字一致｜
合计、AI 建议、来源展开三项的列宽与数字位置不变</p>
<div class="screens">
'''

ROWS = [
    ('蒙牛真果粒草莓味', '250g*12 · 件', 30, 28, False),
    (LONG_NAME, '250g*12 · 件', 24, 30, True),
    ('伊利安慕希原味', '205g*12 · 件', 18, 18, False),
    ('光明如实发酵乳', '135g*3 · 盒', 12, 15, False),
    ('蒙牛特仑苏纯牛奶', '250ml*12 · 件', 9, 9, False),
    ('君乐宝纯享酸奶', '300g · 瓶', 6, 8, False),
]


def screen(w320=False, popup=False):
    cls = 's320' if w320 else 's375'
    sw = ' w320' if w320 else ''
    h = ['<div class="col"><div class="%s screen%s"><div class="nav">预报汇总总表</div>'
         '<div class="body"><div class="page">' % (cls, sw)]
    h.append('<div class="hd"><div class="hd-title">预报汇总总表</div>'
             '<div class="hd-sub">11月8日报单 · 11月10日到货 · 共 73 项商品 · 点商品行看来源 · 长名点开看全称</div></div>')
    h.append('<div class="actions"><div class="period-btn"><span class="period-txt">11月8日报单</span>'
             '<span class="period-caret">▾</span></div><button class="copy-btn">一键复制表格</button></div>')
    h.append('<div class="table"><div class="tr th"><div class="td w1">商品</div>'
             '<div class="td w3">合计</div><div class="td w4">AI 建议</div></div>')
    for nm, sp, qty, ai, long in ROWS:
        h.append('<div class="tr row-tap"><div class="td w1">'
                 '<div class="pname%s">%s</div><div class="pspec">%s</div>'
                 '<div class="src-caret">4 条来源 ▾ 展开</div></div>'
                 '<div class="td w3 num">%d</div><div class="td w4">'
                 '<div class="ai-num %s">%d</div><div class="ai-diff">%s %d</div></div></div>'
                 % (' tap' if long else '', nm, sp, qty,
                    'more' if ai >= qty else 'less', ai,
                    '建议多进' if ai > qty else ('人工偏多' if ai < qty else ''), abs(ai - qty)))
    h.append('</div>')
    h.append('<div class="hint-row"><div class="ai-hint">AI 建议 = 近 7 天销量预测（未来 7 天），仅供参考</div>'
             '<div class="all-src">展开全部</div></div>')
    if popup:
        h.append('<div class="fullname-mask"><div class="fullname-box">'
                 '<div class="fullname-text">%s</div>'
                 '<button class="fullname-close">关闭</button></div></div>' % LONG_NAME)
    h.append('</div></div></div><div class="tag">%s · <b>%s</b></div></div>'
             % ('320 像素' if w320 else '375 像素', '点开全称 · 弹层态' if popup else '表格态 · 长名省略号'))
    return ''.join(h)


BODY = screen(False, False) + screen(False, True) + screen(True, False) + screen(True, True)

FOOT = '''</div>
<p style="font-size:12px;color:#6b7c7a;margin-top:16px;line-height:1.8">
交互口径：长名（≥12 个中文字当量）点名称看全称，用 catchtap 拦住冒泡 ⇒ 不会顺带展开/收起来源；
短名节点与改前逐字一致，点击仍按原样展开来源。弹层两种关闭方式：点「关闭」按钮、点遮罩；
点弹层卡片内部不会误关。表格内 .pname 的 overflow / text-overflow / white-space 一字未改，列宽与行高稳定。
</p>
<p style="font-size:12px;color:#6b7c7a;margin-top:6px;line-height:1.8">
不动清单：合计列、AI 建议列、规格单位副行、来源展开提示、期次筛选、一键复制表格的完整文本、
所有汇总数值与后端字段口径。弹层只读取当前行的 product_name，不写回任何数据。
</p></div></body></html>'''

OUT.write_text(HEAD + BODY + FOOT, encoding='utf-8')
print('written:', OUT)
