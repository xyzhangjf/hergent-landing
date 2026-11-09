#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v829｜C 组（小程序）文案清理落地。
🔴 铁律：只删实现层措辞 / 纯复述，绝不删业务信息。
每条 (rel, old, new) 断言 old 在改前文件中恰好出现 1 次；任一不满足则整体不写。
--dry 只做断言；正式写前先备份到 v829-copy-backup（已存在则不覆盖）。
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MP = ROOT / 'forecast-order-miniprogram-20260812T023419087Z/miniprogram'
BAK = ROOT / '.workbuddy/artifacts/v829-copy-backup'

# (改动点, 相对路径, 改前精确文本, 改后文本, 对应清单序号)
EDITS = [
 ('E01', 'pages/fill/fill.wxml',
  '      <text class="notice-hd-t">本期要点</text>\n'
  '      <text class="notice-hd-s">按紧急程度排 · 默认露 2 条 · 阻塞常显</text>\n',
  '      <text class="notice-hd-t">本期要点</text>\n', '150'),
 ('E02', 'pages/fill/fill.wxml',
  ' 条：功能入口与参考提示{{pendingSubmit && cartCount',
  ' 条{{pendingSubmit && cartCount', '151'),
 ('E03', 'pages/fill/fill.wxml',
  '加单 / 减单明细与系统通知 · 点此查看',
  '加单 / 减单明细与系统通知', '152'),
 ('E04', 'pages/fill/fill.wxml',
  '把本期预报单分享到群里，同事点开直接报',
  '同事点开直接报', '153'),
 ('E05', 'pages/fill/fill.wxml',
  '把往期报过的单复制成本期样单，改完直接提交',
  '往期报过的单，改完直接提交', '154'),
 ('E06', 'pages/fill/fill.wxml',
  '        <view class="empty-txt">本期没有匹配「{{kw}}」的商品</view>\n'
  '        <view class="empty-txt empty-sub">也可以清空搜索词，看本期的全部商品</view>\n'
  '        <view class="retry-btn" bindtap="clearSearch">清空搜索</view>\n',
  '        <view class="empty-txt">本期没有匹配「{{kw}}」的商品</view>\n'
  '        <view class="retry-btn" bindtap="clearSearch">清空搜索</view>\n', '156'),
 ('E07', 'pages/summary/summary.wxml',
  " · 共 {{rows.length}} 项商品 · 点商品行看来源 · 长名点开看全称",
  " · 共 {{rows.length}} 项商品 · 长名点开看全称", '157'),
 ('E08', 'pages/messages/messages.wxml',
  '    加单 / 减单明细在本期预报<text class="hl">定稿</text>后发送；已读状态在网页端与小程序共用。\n',
  '    加单 / 减单明细在本期预报<text class="hl">定稿</text>后发送。\n', '158'),
 ('E09', 'pages/no-permission/no-permission.wxml',
  '把这句提示发给你的管理员（点下面按钮可直接复制）',
  '把这句提示发给你的管理员', '159'),
 ('E10', 'pages/password/password.wxml',
  'placeholder="至少 8 位，含数字和字母"',
  'placeholder="请输入新密码"', '160'),
 ('E11', 'pages/fill/fill.js',
  "? ('当前条件：' + parts.join(' ＋ ') + '，去掉其中一项就能看到更多商品')",
  "? ('当前条件：' + parts.join(' ＋ '))", '161'),
 ('E12', 'pages/fill/fill.wxml',
  '网络已断开，数据已存本机，恢复后自动补传',
  '网络已断开，已填的数量不会丢，联网后继续提交', '164'),
 ('E13', 'pages/fill/fill.wxml',
  '均单目标是按月目标和剩余可报期次推算的参考值，不是必须达到的数。',
  '均单目标仅供参考，不是必须达到的数。', '165'),
 ('E14', 'pages/fill/fill.js',
  ": '提交时系统会核对本期清单，不在的会自动跳过'",
  ": '提交时不在本期清单的商品会自动跳过'", '166'),
 ('E15', 'pages/summary/summary.js',
  "periodTip: '期次列表没加载出来，先显示最近一期的数据'",
  "periodTip: '期次列表没加载出来，当前显示最近一期'", '168'),
 ('E16', 'pages/summary/summary.js',
  "periodTip: '还没建报单期次，先显示最近一期的数据'",
  "periodTip: '还没建报单期次，当前显示最近一期'", '168'),
 ('E17', 'pages/fill/fill.js',
  "title: '该期次还没到报单时间，可以先做样单，开放后再提交',",
  "title: '该期次还没开始报单',", '169'),
 ('E18', 'pages/fill/fill.js',
  "title: '该期次报单窗口已过，提交会被拒绝',",
  "title: '该期次已截止报单',", '170'),
 ('E19', 'pages/fill/fill.wxss',
  '.notice-hd-s{font-size:22rpx;color:#86868b}\n', '', '150'),
]


def read_all():
    return {rel: (MP / rel).read_text(encoding='utf-8')
            for rel in sorted({e[1] for e in EDITS})}


def main():
    dry = '--dry' in sys.argv
    before = read_all()
    # ① 逐条断言：old 恰好 1 次（兼作幂等保护）；
    #    new 不是 old 子串时，改前不得已存在；记录改前 new 次数供终态增量自检。
    problems, n_new_before, is_sub = [], {}, {}
    for eid, rel, old, new, no in EDITS:
        n = before[rel].count(old)
        if n != 1:
            problems.append('%s %s old 命中 %d 次（应为 1；0 次通常是已执行过）' % (eid, rel, n))
        sub = bool(new) and (new in old)
        is_sub[eid] = sub
        n_new_before[eid] = before[rel].count(new) if new else 0
        if new and not sub and n_new_before[eid]:
            problems.append('%s %s new 已存在（疑似重复执行）' % (eid, rel))
    if problems:
        print('❌ 断言失败，未写入：')
        for p in problems:
            print('   ', p)
        return 2
    print('① 断言全绿：%d 处编辑 / %d 个文件' % (len(EDITS), len(before)))
    if dry:
        for eid, rel, old, new, no in EDITS:
            line = before[rel][:before[rel].find(old)].count('\n') + 1
            print('   %-4s #%-4s %s:%d  %s → %s'
                  % (eid, no, rel, line, old.replace('\n', '⏎')[:52],
                     (new.replace('\n', '⏎')[:52] or '（删）')))
        return 0

    # ② 备份（幂等：已存在不覆盖）
    BAK.mkdir(parents=True, exist_ok=True)
    saved = 0
    for rel in before:
        dst = BAK / rel
        if dst.exists():
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(MP / rel, dst)
        saved += 1
    print('② 备份：新增 %d 个原件 → %s' % (saved, BAK.relative_to(ROOT)))

    # ③ 应用（全部在内存完成后一次性写，避免半成品）
    after = dict(before)
    for eid, rel, old, new, no in EDITS:
        after[rel] = after[rel].replace(old, new, 1)
    for rel, txt in after.items():
        (MP / rel).write_text(txt, encoding='utf-8')

    # ④ 终态自检：old 零残留、new 次数增量精确符合预期
    #    new 是 old 子串 ⇒ 改前后次数不变；否则应 +1。
    left = []
    for eid, rel, old, new, no in EDITS:
        if old in after[rel]:
            left.append((eid, 'old 残留'))
        if new:
            expect = n_new_before[eid] + (0 if is_sub[eid] else 1)
            got = after[rel].count(new)
            if got != expect:
                left.append((eid, 'new 次数 %d，预期 %d' % (got, expect)))
    if left:
        print('❌ 写入后自检失败：', left)
        return 3
    add = dels = 0
    for rel in before:
        b, a = len(before[rel].splitlines()), len(after[rel].splitlines())
        if a > b:
            add += a - b
        else:
            dels += b - a
    print('③ 写入完成：%d 处编辑 / %d 文件 / 行净变化 %+d（+%d −%d）'
          % (len(EDITS), len(before), add - dels, add, dels))
    print('④ 终态自检全绿：19 处 old 零残留、new 各 1 次')
    return 0


if __name__ == '__main__':
    sys.exit(main())
