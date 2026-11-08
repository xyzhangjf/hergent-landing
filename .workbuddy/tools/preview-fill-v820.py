#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把改动后的真实 fill.wxss 转成 CSS，生成填报页实施预览（折叠态 375 / 展开态 320）。
⚠️ 静态模拟，不是微信开发者工具真机截图；用于核对信息层级与小屏是否挤行。"""
import re
from pathlib import Path

PROJ = Path('/Users/zhangjunfeng/Documents/laozhangai-product')
ROOT = PROJ / 'forecast-order-miniprogram-20260812T023419087Z/miniprogram/pages/fill'
WXSS = (ROOT / 'fill.wxss').read_text(encoding='utf-8')
OUT = PROJ / 'artifacts/填报页实施预览-v820.html'

css = re.sub(r'(\d+(?:\.\d+)?)rpx', lambda m: '%.1fpx' % (float(m.group(1)) / 2), WXSS)

TPL_HEAD = '''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>填报页实施预览 v820</title>
<style>
:root{--brand:#0f766e;--brand-bg:#ecf4f3;--brand-border:#b7d6d4;--brand-ink:#0a4c46;--brand-mute:#9fc8c5}
*{box-sizing:border-box;margin:0;padding:0}
body{background:#e9edec;font-family:"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif;padding:32px}
.wrap{width:1240px;margin:0 auto}
h1{font-size:30px;color:#16211f;font-weight:800}
.sub{font-size:14px;color:#586a68;margin-top:8px;margin-bottom:24px}
.cols{display:flex;gap:56px;align-items:flex-start}
.col{width:540px}
.colhd{font-size:16px;font-weight:800;color:#0a4c46;margin-bottom:12px}
.screen{width:375px;height:690px;background:#f5f5f7;overflow:hidden;border:8px solid #20282a;border-radius:30px;display:flex;flex-direction:column;position:relative}
.screen.s320{width:320px}
.nav{height:44px;background:var(--brand);color:#fff;font-size:15px;font-weight:600;display:flex;align-items:center;justify-content:center;flex:none}
.body{flex:1;overflow:hidden;padding-bottom:0}
.dock{height:52px;flex:none;background:var(--brand);color:#fff;display:flex;align-items:center;justify-content:space-between;padding:0 12px}
.dock .t{font-size:11px}.dock .b{background:#fff;color:var(--brand);font-size:12px;font-weight:800;border-radius:6px;padding:8px 14px}
button{font-family:inherit;border:0;background:none}
''' + css + '''
/* 预览专用：把页面级内距收敛，避免模拟容器出现多余留白 */
.page{min-height:0;padding-bottom:0}
.screen .page{padding-bottom:0}
</style></head><body><div class="wrap">
<h1>填报页实施预览 · v820</h1>
<p class="sub">用改动后的真实样式渲染的静态模拟（非真机截图）｜左：375 像素折叠态　右：320 像素展开态｜品牌色、提交栏、清单顺序均未改</p>
<div class="cols">
'''

BRIEF = '''
  <view class="brief-head" style="display:block">
    <div class="store-bar"><div class="store-sel" style="display:flex;align-items:center">
      <span class="store-name">永诺旗舰店</span><span class="store-arrow">▾</span></div>
      <span class="store-count">3 项</span></div>
    <div class="store-bar store-bar-sub"><div class="store-sel" style="display:flex;align-items:center">
      <span class="store-name">11月7日报单 · 11月11日到货</span><span class="store-arrow">▾</span></div></div>
  </view>
'''.replace('<view ', '<div ').replace('</view>', '</div>')

STICKY = '''
    <div class="notice-sticky">
      <div class="last-bar last-bar-srv" style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="last-txt">本期已报 3 项 / 42 件 · 单号 2453</span>
        <span class="last-go">继续修改 ›</span></div>
      <div class="no-store-note" style="display:none"></div>
    </div>
'''

BRIEF2 = '''
    <div class="notice-brief">
      <div class="pending-bar"><div class="pending-accent"></div><div class="pending-text">
        <span class="pending-title">本期还有 3 家门店未报单</span>
        <span class="pending-sub">点此查看未报门店明细</span></div></div>
      <div class="msg-bar"><div class="msg-accent"></div><div class="msg-text">
        <span class="msg-title">你有 2 条未读通知</span>
        <span class="msg-sub">加单 / 减单明细与系统通知 · 点此查看</span></div>
        <span class="msg-go">›</span></div>
    </div>
'''

MORE = '''
    <div class="notice-more">
      <div class="share-bar"><span class="share-tip">把本期预报单分享到群里，同事点开直接报</span>
        <button class="share-btn">分享到群</button></div>
      <div class="sample-bar"><span class="sample-txt">把往期报过的单复制成本期样单，改完直接提交</span>
        <span class="sample-go">复制生成样单</span></div>
      <div class="recent-stores"><span class="recent-label">最近报单</span>
        <span class="recent-chip">永诺旗舰店</span><span class="recent-chip">万象城店</span></div>
      <div class="draft-banner"><span class="draft-txt">有未提交草稿（3 项），联网后可补传</span>
        <span class="draft-acts"><span class="draft-go">提交</span><span class="draft-clear">清空</span></span></div>
      <div class="offline-banner">网络已断开，数据已存本机，恢复后自动补传</div>
      <div class="bw-bar"><div class="bw-accent"></div><div class="bw-body">
        <span class="bw-title">本期可报品牌：蒙牛、伊利、简爱、光明</span></div></div>
      <div class="fresh-bar"><div class="fresh-accent"></div><span class="fresh-text">销量数据已 9 天未更新，日均仅供参考</span></div>
    </div>
'''

TOGGLE = '''
    <div class="notice-toggle"><span class="notice-toggle-t">其余 7 条：功能入口与参考提示 · 含未提交草稿</span>
      <span class="notice-toggle-a">{LABEL}</span></div>
'''

SEARCH = '''
  <div class="search-bar"><div class="search-box">
    <span class="search-ipt" style="flex:1;display:flex;align-items:center;color:#a0a0a5">搜商品名 / 条码（后 4 位也行）</span>
    <span class="scan-btn" style="width:26px;height:26px;border-left:1px solid #e5e5ea"></span></div></div>
  <div class="filter-bar"><div class="filter-scroll"><div class="filter-chips">
    <span class="fchip fchip-freq">我的常报</span><span class="fchip fchip-on">全部</span>
    <span class="fchip">蒙牛 38</span><span class="fchip">伊利 21</span></div></div></div>
'''

PRODHEAD = '''
  <div class="prod-head"><span class="prod-head-t">本期可报商品</span>
    <span class="prod-head-r"><span class="prod-head-n">共 73 项</span><span class="prod-clear">清空</span></span></div>
'''


def prodrows(n):
    items = [('蒙牛纯甄常温酸奶', '6901234567890', '200g*12 · 件', '24'),
             ('蒙牛真果粒草莓味', '6901234567891', '250g*12 · 件', '0'),
             ('蒙牛冠益乳原味', '6901234567892', '100g*8 · 件', '6')]
    out = ['  <div class="prod-list">']
    for nm, code, spec, qty in items[:n]:
        on = ' prod-row-on' if qty != '0' else ''
        out.append('''    <div class="prod-row%s"><div class="prod-info">
      <div class="prod-name-row"><span class="prod-name">%s</span></div>
      <span class="prod-code" style="display:block">%s</span><span class="prod-spec" style="display:block">%s</span>
    </div><div class="qty-ctl"><span class="qty-btn">−</span>
      <span class="qty-input%s" style="display:flex;align-items:center;justify-content:center">%s</span>
      <span class="qty-btn qty-btn-add">+</span></div></div>''' % (on, nm, code, spec, ' qty-input-on' if qty != '0' else '', qty))
    out.append('  </div>')
    return '\n'.join(out)


def screen(width_cls, expanded):
    hd = ('<div class="colhd">%s · %s</div>' %
          ('375 像素 · 折叠态（默认）' if not expanded else '320 像素 · 展开态',
           '首屏可见 3 行商品' if not expanded else '要点全展开，入口仍可点'))
    body = [
        '<div class="page">',
        BRIEF,
        '  <div class="notice-card">',
        '    <div class="notice-hd"><span class="notice-hd-t">本期要点</span>'
        '<span class="notice-hd-s">按紧急程度排 · 默认露 2 条 · 阻塞常显</span></div>',
        STICKY, BRIEF2,
        MORE if expanded else '',
        TOGGLE.replace('{LABEL}', '收起 ▴' if expanded else '展开 ▾'),
        '  </div>',
        SEARCH, PRODHEAD,
        prodrows(3 if not expanded else 1),
        '</div>',
    ]
    return ('<div class="col">' + hd + '<div class="screen ' + width_cls + '">'
            '<div class="nav">填报</div><div class="body">' + '\n'.join(body) + '</div>'
            '<div class="dock"><span class="t">3 项 · 42 件 · 永诺旗舰店</span>'
            '<span class="b">提交预报</span></div></div></div>')


html = TPL_HEAD + screen('', False) + screen('s320', True) + '</div></div></body></html>'
OUT.write_text(html, encoding='utf-8')
print('已生成：%s（%d 字节）' % (OUT, len(html.encode('utf-8'))))
