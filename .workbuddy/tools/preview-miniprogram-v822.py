#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v822 静态预览：把改动后的真实 summary.wxss / mine.wxss 作用域化后渲染。

⚠️ 静态模拟，非微信开发者工具真机截图；用于核对信息层级与 320 像素窄屏是否挤行。
输出 artifacts/小程序两页实施预览-v822.html
"""
import re
from pathlib import Path

PROJ = Path('/Users/zhangjunfeng/Documents/laozhangai-product')
MP = PROJ / 'forecast-order-miniprogram-20260812T023419087Z' / 'miniprogram'
OUT = PROJ / 'artifacts' / '小程序两页实施预览-v822.html'


def scope(wxss, sel):
    s = re.sub(r'/\*.*?\*/', '', wxss, flags=re.S)
    s = re.sub(r'(\d+(?:\.\d+)?)rpx', lambda m: '%.1fpx' % (float(m.group(1)) / 2), s)
    out = []
    for m in re.finditer(r'([^{}]+)\{([^{}]*)\}', s):
        selectors, body = m.group(1).strip(), m.group(2)
        if not selectors or selectors.startswith('@'):
            out.append(m.group(0))
            continue
        parts = [sel + ' ' + x.strip() for x in selectors.split(',')]
        out.append(', '.join(parts) + ' {' + body + '}')
    return '\n'.join(out)


CSS_SUM = scope((MP / 'pages/summary/summary.wxss').read_text(encoding='utf-8'), '.s-sum')
CSS_MINE = scope((MP / 'pages/mine/mine.wxss').read_text(encoding='utf-8'), '.s-mine')

HEAD = '''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>小程序两页实施预览 v822</title>
<style>
:root{--brand:#0f766e;--brand-bg:#ecf4f3;--brand-border:#b7d6d4;--brand-ink:#0a4c46;--brand-mute:#9fc8c5}
*{box-sizing:border-box;margin:0;padding:0}
body{background:#e9edec;font-family:"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif;padding:28px}
.wrap{width:1580px;margin:0 auto}
h1{font-size:28px;color:#16211f;font-weight:800}
.sub{font-size:13px;color:#586a68;margin:8px 0 22px;line-height:1.6}
.rows{display:flex;gap:26px;flex-wrap:wrap}
.panel{width:770px;background:#fff;border-radius:16px;padding:18px 20px 20px;margin-bottom:24px}
.ph{font-size:15px;font-weight:800;color:#0a4c46;margin-bottom:4px}
.pd{font-size:12px;color:#6b7c7a;margin-bottom:14px}
.screens{display:flex;gap:24px;align-items:flex-start}
.col{display:flex;flex-direction:column;align-items:center}
.screen{width:375px;height:620px;background:#f5f5f7;border:6px solid #20282a;border-radius:24px;overflow:hidden;display:flex;flex-direction:column;flex:none}
.screen.w320{width:320px}
.nav{height:34px;background:var(--brand);color:#fff;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center;flex:none}
.body{flex:1;overflow:hidden}
.tag{font-size:11px;color:#6b7c7a;text-align:center;margin-top:7px;font-weight:700}
.page{min-height:0;padding-bottom:0}
button{font-family:inherit;border:0;background:none}
''' + CSS_SUM + '\n' + CSS_MINE + '''
/* 预览专用：模拟 view 的块级行为；真实小程序里 view 默认 display:block */
.s-sum view,.s-mine view,.s-sum block,.s-mine block{display:block}
.s-sum text,.s-mine text{display:inline}
.cut{position:relative;border-bottom:1px dashed #e11d48;margin:6px 0 0}
.cut::after{content:'首屏边界';position:absolute;right:0;top:-1px;transform:translateY(-100%);font-size:10px;color:#e11d48;background:#fff;padding:1px 5px}
</style></head><body><div class="wrap">
<h1>小程序两页实施预览 · v822（C + A 落地后）</h1>
<p class="sub">用改动后的真实样式、按真实 375 / 320 像素宽度渲染的静态模拟（非真机截图）｜每页左 375 像素折叠态、右 320 像素展开态｜
品牌色、4 个入口、一键复制表格文本、备案号常显均未改｜屏高 620 像素，超出部分即需下滑</p>
<div class="rows">
'''


def sum_screen(w320=False, opened=False):
    cls = 's-sum screen' + (' w320' if w320 else '')
    rows = [
        ('蒙牛真果粒草莓味', '250g*12 · 件', 30, 28),
        ('伊利安慕希原味', '205g*12 · 件', 24, 30),
        ('光明如实发酵乳', '135g*3 · 盒', 18, 18),
        ('蒙牛特仑苏纯牛奶', '250ml*12 · 件', 12, 15),
        ('君乐宝纯享酸奶', '300g · 瓶', 9, 9),
        ('完达山甄选纯奶', '250ml*12 · 件', 6, 8),
    ]
    html = ['<div class="col"><div class="%s"><div class="nav">预报汇总总表</div><div class="body"><div class="page">' % cls]
    html.append('<div class="hd"><div class="hd-title">预报汇总总表</div>'
                '<div class="hd-sub">11月8日报单 · 11月10日到货 · 共 73 项商品 · 点商品行看来源</div></div>')
    html.append('<div class="actions"><div class="period-btn"><span class="period-txt">11月8日报单</span>'
                '<span class="period-caret">▾</span></div><button class="copy-btn">一键复制表格</button></div>')
    html.append('<div class="table"><div class="tr th"><div class="td w1">商品</div>'
                '<div class="td w3">合计</div><div class="td w4">AI 建议</div></div>')
    for i, (nm, sp, qty, ai) in enumerate(rows):
        on = opened and i == 0
        html.append('<div class="tr row-tap %s"><div class="td w1"><div class="pname">%s</div>'
                    '<div class="pspec">%s</div><div class="src-caret">4 条来源 %s</div></div>'
                    '<div class="td w3 num">%d</div><div class="td w4"><div class="ai-num %s">%d</div>'
                    '<div class="ai-diff">%s %d</div></div></div>'
                    % ('on' if on else '', nm, sp, '▴ 收起' if on else '▾ 展开', qty,
                       'more' if ai >= qty else 'less', ai,
                       '建议多进' if ai > qty else ('人工偏多' if ai < qty else ''), abs(ai - qty)))
        if on:
            html.append('<div class="src-inline"><div class="src-hd">来源明细 · %s（件）</div>' % nm)
            for who, store, n in [('业务员', '永诺旗舰店', 12), ('导购', '沃尔玛光谷店', 8),
                                  ('电脑录入', '总部汇总表', 6), ('分销商', '中百仓储', 4)]:
                html.append('<div class="src-item"><span>%s · %s</span>'
                            '<span class="src-qty">%d 件</span></div>' % (who, store, n))
            html.append('</div>')
    html.append('</div>')
    html.append('<div class="hint-row"><div class="ai-hint">AI 建议 = 近 7 天销量预测（未来 7 天），仅供参考</div>'
                '<div class="all-src">%s</div></div>' % ('收起全部' if opened else '展开全部'))
    html.append('</div></div></div><div class="tag">%s · %s</div></div>'
                % ('320 像素' if w320 else '375 像素', '展开态' if opened else '折叠态'))
    return ''.join(html)


def mine_screen(w320=False, opened=False):
    cls = 's-mine screen' + (' w320' if w320 else '')
    html = ['<div class="col"><div class="%s"><div class="nav">我的提交</div><div class="body"><div class="page">' % cls]
    html.append('<div class="user-hd"><div class="avatar">张</div><div class="user-info">'
                '<div class="user-name">张俊峰</div><div class="user-role">老板</div></div>'
                '<button class="logout">退出</button></div>')
    html.append('<div class="quick-row">'
                '<div class="entry"><div class="entry-ic">总</div><div class="entry-main">'
                '<div class="entry-title">汇总总表</div><div class="entry-sub">跨门店汇总、明细来源与复制</div>'
                '</div><div class="entry-arrow">›</div></div>'
                '<div class="entry"><div class="entry-ic">知</div><div class="entry-main">'
                '<div class="entry-title">我的通知<span class="entry-badge">2</span></div>'
                '<div class="entry-sub">加单 / 减单明细 · 系统通知</div></div>'
                '<div class="entry-arrow">›</div></div></div>')
    html.append('<div class="more-toggle"><span>%s</span><span class="more-caret">%s</span></div>'
                % ('收起账号设置' if opened else '账号设置 · 修改密码 / 隐私', '▴' if opened else '▾'))
    if opened:
        html.append('<div class="more-box">'
                    '<div class="entry"><div class="entry-ic">密</div><div class="entry-main">'
                    '<div class="entry-title">修改密码</div><div class="entry-sub">修改后其它设备需重新登录</div>'
                    '</div><div class="entry-arrow">›</div></div>'
                    '<div class="entry"><div class="entry-ic">隐</div><div class="entry-main">'
                    '<div class="entry-title">隐私设置</div><div class="entry-sub">协议查阅 · 撤回同意 · 统计开关</div>'
                    '</div><div class="entry-arrow">›</div></div></div>')
    html.append('<div class="sec-title">我的预报提交</div><div class="list">')
    for i, (store, status, qty) in enumerate([
        ('永诺旗舰店', '已提交', 42), ('沃尔玛光谷店', '已定稿', 30), ('中百仓储', '已撤回', 18)]):
        html.append('<div class="swipe"><div class="swipe-body"><div class="rec">'
                    '<div class="rec-hd"><span class="rec-store">%s</span>'
                    '<span class="rec-status status-%s">%s</span></div>'
                    '<span class="rec-period">11月8日报单 · 11月10日到货</span>'
                    '<div class="rec-ft"><span class="rec-no">单号 24%02d</span>'
                    '<span class="rec-total">共 %d 件</span>'
                    '<button class="rec-copy">复制</button>'
                    '<span class="rec-expand">%s</span></div>'
                    '</div></div></div>' % (
                        store, {'已提交': 'pending', '已定稿': 'approved', '已撤回': 'recalled'}[status],
                        status, 50 + i, qty, '收起' if (opened and i == 0) else '展开'))
        if opened and i == 0:
            html.append('<div class="rec" style="margin-top:-10px;border-top:1px solid #f2f2f7">'
                        '<div class="rec-items"><div class="rec-item"><span class="it-name">蒙牛真果粒草莓味</span>'
                        '<span class="it-qty">18件</span></div>'
                        '<div class="rec-item"><span class="it-name">伊利安慕希原味</span>'
                        '<span class="it-qty">24件</span></div></div></div>')
    html.append('</div>')
    html.append('<div class="beian"><div class="beian-no">备案号：鄂ICP备2026027973号-2X</div>'
                '<div class="beian-link">备案查询：beian.miit.gov.cn（点击复制网址）</div></div>')
    html.append('</div></div></div><div class="tag">%s · %s</div></div>'
                % ('320 像素' if w320 else '375 像素', '展开态' if opened else '折叠态'))
    return ''.join(html)


def panel(title, desc, a, b):
    return ('<div class="panel"><div class="ph">%s</div><div class="pd">%s</div>'
            '<div class="screens">%s%s</div></div>' % (title, desc, a, b))


BODY = (
    panel('① 预报汇总总表', '4 列收成 3 列（单位并入商品副行）｜点行就地展开来源｜合计转主色、AI 降灰｜「共 73 项商品」',
          sum_screen(False, False), sum_screen(True, True)) +
    panel('② 我的提交', '用户条压紧｜常用两入口并排｜改密/隐私收进可展开区｜提交记录上移｜备案号常显可点',
          mine_screen(False, False), mine_screen(True, True))
)

FOOT = '''</div>
<p style="font-size:12px;color:#6b7c7a;margin-top:6px;line-height:1.7">
不动清单：品牌色与四档浅色、tabBar 两项、所有功能入口与事件、一键复制表格的完整文本（含来源明细四列）、
备案号与查询网址（合规要求「编号下方链接」，故保持上下两行不并排）、左滑删除与撤回按钮的服务端判据。
</p></div></body></html>'''

OUT.write_text(HEAD + BODY + FOOT, encoding='utf-8')
print('written:', OUT)
