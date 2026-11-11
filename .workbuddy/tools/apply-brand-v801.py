#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v801 品牌色统一：主色回到 #0F766E（沉稳青绿 H175°），保留 v800 建立的 10 档色阶结构。

背景：v800 把全渠道改成深青蓝 #0e7490 后，用户实看整套界面反馈「还没有青绿好看」。
      本版不是回退到 v751 的零散令牌，而是保留 --brand-1..10 + 语义映射这套骨架，
      只把基准色换回青绿；所有派生档位由同一公式重算，对比度闸门全部重验。

用法：python3 .workbuddy/tools/apply-brand-v801.py
每处精确替换都断言命中次数；任何一处不匹配立即退出，不留半改状态。
改前自动把受影响文件备份到 .workbuddy/artifacts/_bak_brand_v801_20261107/。

色阶（单一事实源，brand-8 = #0F766E）：
  brand-1..7  = 主色按 4/8/15/25/40/60/80% 叠白的实色
  brand-8     = 主色
  brand-9/10  = 主色压黑 18%/36%（hover / pressed / 强调文字）
实测：brand-7 白底 3.73:1；brand-8 白字 5.47:1；brand-9 白字 7.31:1；
      --p-ink = brand-10 #0a4c46 对 --p-bg 8.54:1（护栏闸 ≥7）、白底 9.84:1；
      小程序 --brand-ink 对 --brand-bg #ecf4f3 8.81:1（闸 ≥7）。
"""
import re
import shutil
import sys
from pathlib import Path

ROOT = Path('/Users/zhangjunfeng/Documents/laozhangai-product')
WEB = ROOT / 'hergent-cn-v2'
MINI = ROOT / 'forecast-order-miniprogram-20260812T023419087Z' / 'miniprogram'
GUARD = ROOT / '.workbuddy/tools/check-miniprogram-brand.mjs'
BAK = ROOT / '.workbuddy/artifacts/_bak_brand_v801_20261107'

BASE = (15, 118, 110)


def hx(c):
    return '#' + ''.join(f'{round(v):02x}' for v in c)


def mix_white(a):
    return tuple(round(c * a + 255 * (1 - a)) for c in BASE)


def mix_black(k):
    return tuple(round(c * (1 - k)) for c in BASE)


RAMP = {i: mix_white(a) for i, a in
        enumerate([.04, .08, .15, .25, .40, .60, .80], 1)}
RAMP[8] = BASE
RAMP[9] = mix_black(.18)
RAMP[10] = mix_black(.36)

RAMP_BLOCK = """  /* ===== v801 Hergent 品牌色阶（唯一事实源）=================================
     基准 brand-8 = #0f766e（沉稳青绿 H175°）＝ 桌面 / 小程序 / PWA / Web 图标底色。
     1~7 = 主色按不同比例叠白的实色（浅染底 / 描边 / 禁用态）；9~10 = 主色压黑（hover / pressed）。
     🔴 v800 建立的这套十档结构保留不变，v801 只把基准色由 #0e7490 换回青绿；
        以后换品牌色只改这一组，下方语义令牌按档位取值，不许各处另挑色相。
     语义映射：--p=7 / --p-dark=8 / --p-solid=8 / --p-solid-h=9 /
               --p-ink=10 / --p-bg≈2 / --p-border≈4 / --chart-1=8
     实测：brand-7 白底 3.73:1、brand-8 白字 5.47:1、brand-9 白字 7.31:1、
           --p-ink 对 --p-bg 8.54:1（闸 >=7）。 */
  --brand-1:#f5faf9;   /*  4% 叠白 · 最浅底 */
  --brand-2:#ecf4f3;   /*  8% 叠白 · 选中浅染 */
  --brand-3:#dbeae9;   /* 15% 叠白 */
  --brand-4:#c3dddb;   /* 25% 叠白 · 描边 */
  --brand-5:#9fc8c5;   /* 40% 叠白 · 禁用实心底 */
  --brand-6:#6fada8;   /* 60% 叠白 */
  --brand-7:#3f918b;   /* 80% 叠白 · 装饰 / 边框（白底 3.73:1 过 UI 组件闸） */
  --brand-8:#0f766e;   /* 品牌主色 · 实心底 / 主交互（白字 5.47:1） */
  --brand-9:#0c615a;   /* 压黑 18% · hover（白字 7.31:1） */
  --brand-10:#0a4c46;  /* 压黑 36% · pressed / --p-ink */
"""

OLD_RAMP_BLOCK = """  /* ===== v800 Hergent 品牌色阶（唯一事实源）=================================
     基准 brand-8 = #0e7490（深青蓝 H193°）＝ 桌面 / 小程序 / PWA / Web 图标底色。
     1~7 = 主色按不同比例叠白的实色（浅染底 / 描边 / 禁用态）；9~10 = 主色压黑（hover / pressed）。
     🔴 以后换品牌色只改这一组，下方语义令牌按档位取值，不许各处另挑色相。
     语义映射：--p=7 / --p-dark=8 / --p-solid=8 / --p-solid-h=9 /
               --p-ink=8 的加深档 / --p-bg≈2 / --p-border≈4 / --chart-1=8
     实测：brand-8 白字 5.36:1、brand-9 白字 7.21:1、--p-ink 对 --p-bg 7.33:1。 */
  --brand-1:#f5f9fb;   /*  4% 叠白 · 最浅底 */
  --brand-2:#ecf4f6;   /*  8% 叠白 · 选中浅染 */
  --brand-3:#dbeaee;   /* 15% 叠白 */
  --brand-4:#c3dce3;   /* 25% 叠白 · 描边 */
  --brand-5:#9fc7d3;   /* 40% 叠白 · 禁用实心底 */
  --brand-6:#6eacbc;   /* 60% 叠白 */
  --brand-7:#3e90a6;   /* 80% 叠白 · 装饰 / 边框（白底 3.66:1 过 UI 组件闸） */
  --brand-8:#0e7490;   /* 品牌主色 · 实心底 / 主交互（白字 5.36:1） */
  --brand-9:#0b5f76;   /* 压黑 18% · hover（白字 7.21:1） */
  --brand-10:#094a5c;  /* 压黑 36% · pressed */
"""

OLD_INK_COMMENT = """  /* 🔴 v735：`--p-ink` 是全站唯一的「强调文字色」，值由 #0e7490 压深到 #0a5a6d。
     判据不是"更黑更好看"，是**它压在最差的底上够不够**：`--p-ink` 最常在 `--p-bg`
     (rgba(14,116,144,.06) 叠白 ≈ #f0fbfc) 上当"选中态文字"，而 #0e7490 在那块底上只有 **4.96:1**
     —— 比侧栏**未选中**项的 5.25 还低，层级是倒的。
     实测目标（可点文字按 AAA 7:1）：#0a5a6d 在旧 --p-bg 上 7.39、白底 7.79；
     v751 把 --p-bg 升级为 10% 主色同色相浅染（底色更深）后，--p-ink 同步压到 #0a5564，
     对新 --p-bg 7.32、白底 8.41，仍守住 ≥7。 */"""

NEW_INK_COMMENT = """  /* 🔴 v735 起 `--p-ink` 是全站唯一的「强调文字色」。判据不是"更黑更好看"，
     而是**它压在最差的底上够不够**：最常压在 `--p-bg`（主色浅染）上当选中态文字，
     历史主色 #0e7490 在旧 6% 浅底上只有 4.96:1，比侧栏未选中项还低，层级是倒的。
     v801：不再另挑一个色阶外的值，直接取 **brand-10 #0a4c46**（与基准同色相、
     语义令牌完全按档位取值）。对 v801 --p-bg（10% 青绿叠白）8.54:1、白底 9.84:1，
     留足 ≥7:1 闸门余量。 */"""

# path -> [(old, new, expected_count)]  —— 顺序敏感，先全量校验再应用
PLAN = {}

PLAN[WEB / 'src/styles/variables.css'] = [
    ("""/* ============================================================
   Hergent v2 — 蓝图设计令牌（浅色默认 + 深色）
   v800 品牌统一：主色 #0e7490（深青蓝 H193°），与桌面 / 小程序 / PWA 图标同色。
   撤销 v751「沉稳青瓷」#0F766E 配色；下方 --brand-1..10 为唯一色阶事实源。
   ============================================================ */""",
     """/* ============================================================
   Hergent v2 — 蓝图设计令牌（浅色默认 + 深色）
   v801 品牌统一：主色回到 #0F766E（沉稳青绿 H175°），与桌面 / 小程序 / PWA 图标同色。
   保留 v800 建立的 --brand-1..10 十档色阶与语义映射，只换基准色；不是回退到 v751 零散令牌。
   下方色阶为唯一事实源，改品牌色只改这一组。
   ============================================================ */""", 1),
    (OLD_RAMP_BLOCK, RAMP_BLOCK, 1),
    (OLD_INK_COMMENT, NEW_INK_COMMENT, 1),
    ('  --p:#3e90a6;            /* 装饰/边框 = brand-7（v800：回到深青蓝同色相，白底 3.66:1 过 UI 组件闸） */',
     '  --p:#3f918b;            /* 装饰/边框 = brand-7（v801：白底 3.73:1 过 UI 组件闸） */', 1),
    ('  --p-dark:#0e7490;       /* 主交互 = brand-8（v800：白字 5.36:1；撤销 v751 青绿，与品牌图标同色） */',
     '  --p-dark:#0f766e;       /* 主交互 = brand-8（v801：白字 5.47:1；与品牌图标同色） */', 1),
    ('  --p-ink:#0a5564;        /* v800 保留此值：brand-8 的加深档，对 rgba(14,116,144,.10) 叠白 7.33:1（闸 >=7）、白底 8.41；强调态**文字色**，勿用于白字背景 */',
     '  --p-ink:#0a4c46;        /* v801：= brand-10，对 rgba(15,118,110,.10) 叠白 8.54:1（闸 >=7）、白底 9.84；强调态**文字色**，勿用于白字背景 */', 1),
    ('  --p-solid:#0e7490;      /* 实心选中底 = brand-8（v800：白字 5.36:1） */',
     '  --p-solid:#0f766e;      /* 实心选中底 = brand-8（v801：白字 5.47:1） */', 1),
    ('  --p-solid-h:#0b5f76;   /* = brand-9，hover 白字 7.21:1 */',
     '  --p-solid-h:#0c615a;   /* = brand-9，hover 白字 7.31:1 */', 1),
    ('  --p-bg:rgba(14,116,144,.10);   /* v800：10% 主色浅染（约 brand-2），选中态/徽标底可见 */',
     '  --p-bg:rgba(15,118,110,.10);   /* v801：10% 主色浅染（约 brand-2），选中态/徽标底可见 */', 1),
    ('  --p-border:rgba(14,116,144,.28);   /* 约 brand-4 */',
     '  --p-border:rgba(15,118,110,.28);   /* 约 brand-4 */', 1),
    ('  --chart-1:#0e7490;   /* 品牌青蓝 = brand-8（v800） */',
     '  --chart-1:#0f766e;   /* 品牌青绿 = brand-8（v801） */', 1),
    ('  --st-teal-txt:#0e7490;  /* v800：白底 5.36:1（原 --teal #1d9e75 当文字仅 3.39） */',
     '  --st-teal-txt:#0f766e;  /* v801：白底 5.47:1（原 --teal #1d9e75 当文字仅 3.39） */', 1),
    ('  --role-txt-staff:#0e7490;        /* 5.36:1（v800） */',
     '  --role-txt-staff:#0f766e;        /* 5.47:1（v801） */', 1),
    ('  --p-solid:#0e7490;      /* v800：= brand-8，白字 5.36:1（深色下也不用亮青 --p） */',
     '  --p-solid:#0f766e;      /* v801：= brand-8，白字 5.47:1（深色下也不用亮青 --p） */', 1),
    ('  --p-solid-h:#0b5f76;    /* v800：= brand-9，hover 白字 7.21:1 */',
     '  --p-solid-h:#0c615a;    /* v801：= brand-9，hover 白字 7.31:1 */', 1),
    ('  --p-bg:rgba(14,116,144,.10);\n', '  --p-bg:rgba(15,118,110,.10);\n', 1),
    ('     焦点指示属 UI 组件需 3:1，--p-dark(#0e7490) 是 5.36:1 且深色主题已适配。',
     '     焦点指示属 UI 组件需 3:1，--p-dark(#0f766e) 是 5.47:1 且深色主题已适配。', 1),
    ('      浅色下 `--p-solid` 与 `--p-dark` 同值 #0e7490 ⇒ 浅色外观零变化。 */',
     '      浅色下 `--p-solid` 与 `--p-dark` 同值 #0f766e ⇒ 浅色外观零变化。 */', 1),
    ('   --p-ink 浅色与 --p-dark 同值 #0e7490（浅色零变化）、深色 #22d3ee（对 bg4 5.39）。 */',
     '   v801：--p-ink 浅色取 brand-10 #0a4c46、--p-dark 取 brand-8 #0f766e（不再同值）；深色 #22d3ee（对 bg4 5.39）。 */', 1),
    ('   基本看不见，等于没有焦点指示。鼠标点进来靠边框变色（#e5e5ea→#0e7490，5.36:1）足够；',
     '   基本看不见，等于没有焦点指示。鼠标点进来靠边框变色（#e5e5ea→#0f766e，5.47:1）足够；', 1),
]

PLAN[WEB / 'src/styles/psi-list.css'] = [
    ('   v800 品牌统一：--p-solid 回到 #0e7490（白字 5.36），与品牌图标同色，撤销 v751 青绿。 */',
     '   v801 品牌统一：--p-solid 回到 #0f766e（白字 5.47），与品牌图标同色，保留 v800 十档色阶结构。 */', 1),
]

PLAN[WEB / 'src/components/rebate/MonthlyAchvChart.vue'] = [
    ("  sales: { fill: '#3e90a6', deep: '#0e7490', lbl: '#0e7490' },  /* v800：brand-7 / brand-8，撤销 v751 沉稳青瓷 */",
     "  sales: { fill: '#3f918b', deep: '#0f766e', lbl: '#0f766e' },  /* v801：brand-7 / brand-8（青绿色阶） */", 1),
    ('.lg-deep { background: linear-gradient(180deg, #0e7490 0%, #0e7490 50%, #3e90a6 50%, #3e90a6 100%); }  /* v800：上=brand-8 / 下=brand-7 */',
     '.lg-deep { background: linear-gradient(180deg, #0f766e 0%, #0f766e 50%, #3f918b 50%, #3f918b 100%); }  /* v801：上=brand-8 / 下=brand-7 */', 1),
]

PLAN[WEB / 'src/components/LossDashboard.vue'] = [
    ('  --c-net:   #0e7490;   /* 货损净额：品牌青蓝 = brand-8（v800，与 --p-dark 同源） */',
     '  --c-net:   #0f766e;   /* 货损净额：品牌青绿 = brand-8（v801，与 --p-dark 同源） */', 1),
    ('  --c-g1: #0e7490;       /* v800：= brand-8 */',
     '  --c-g1: #0f766e;       /* v801：= brand-8 */', 1),
]

LEGAL_OLD = """  /* 品牌色统一（v736/v751）：与主应用 --p-solid、小程序 --brand 同值。
     v800 品牌统一：主色 #0e7490（深青蓝 H193°），链接 / h1 对比度 5.36:1 过 AA。
     撤销 v751「沉稳青瓷」#0F766E；品牌图标已统一为深青蓝满底 + 白 H。 */"""
LEGAL_NEW = """  /* 品牌色统一（v736/v751）：与主应用 --p-solid、小程序 --brand 同值。
     v801：主色回到 #0F766E（沉稳青绿 H175°），链接 / h1 对比度 5.47:1 过 AA。
     v800 的十档色阶结构保留；品牌图标同步为青绿满底 + 白 H。 */"""
for f in ('privacy.html', 'terms.html'):
    PLAN[WEB / 'public/legal' / f] = [
        (LEGAL_OLD, LEGAL_NEW, 1),
        (':root{--p:#0e7490;', ':root{--p:#0f766e;', 1),
    ]

PLAN[GUARD] = [
    (' *   ② app.wxss 必须声明 --brand 且值精确等于 #0e7490',
     ' *   ② app.wxss 必须声明 --brand 且值精确等于 #0f766e', 1),
    ("/** 唯一的品牌色 —— 与 Web 端 --p-solid 同值（v800 品牌统一：撤销 v751 青瓷，回到 #0e7490） */\nconst BRAND = '#0e7490'",
     "/** 唯一的品牌色 —— 与 Web 端 --p-solid 同值（v801：回到沉稳青绿 #0f766e，保留 v800 十档色阶结构） */\nconst BRAND = '#0f766e'", 1),
    ("/** 不许再出现的旧值（含 v751 沉稳青瓷 #0f766e 及其 hover 档） */\nconst STALE = ['#06b6d4', '#0891b2', '#0f766e', '#0d9488', '#0b5c56', '#0a5a6d']",
     "/** 不许再出现的旧值（含 v800 深青蓝 #0e7490 及其 hover 档、v751 旧 hover） */\nconst STALE = ['#06b6d4', '#0891b2', '#0e7490', '#0d9488', '#0b5f76', '#0b5c56', '#0a5a6d']", 1),
    ("""  ['--brand-bg', '#ecf4f6', '浅染底（主色 8% over 白）'],
  ['--brand-border', '#b7d5de', '浅描边（主色 30% over 白）'],
  ['--brand-ink', '#0a5564', '浅染底上的正文（压 --brand-bg 7.55:1）'],
  ['--brand-mute', '#9fc7d3', '禁用态**实心**底（压白字，主色 40% over 白）'],""",
     """  ['--brand-bg', '#ecf4f3', '浅染底（主色 8% over 白）'],
  ['--brand-border', '#b7d6d4', '浅描边（主色 30% over 白）'],
  ['--brand-ink', '#0a4c46', '浅染底上的正文 = brand-10（压 --brand-bg 8.81:1）'],
  ['--brand-mute', '#9fc8c5', '禁用态**实心**底（压白字，主色 40% over 白）'],""", 1),
    ("""const STALE_TINT = ['#ecfeff', '#a5f3fc', '#e0f7fb', '#e6f7fb', '#f0fdfa', '#99f6e4', '#a8e0e6',
  '#ecf4f3', '#b7d6d4', '#0a5a54', '#9fc8c5']""",
     """const STALE_TINT = ['#ecfeff', '#a5f3fc', '#e0f7fb', '#e6f7fb', '#f0fdfa', '#99f6e4', '#a8e0e6',
  '#0a5a54', '#ecf4f6', '#b7d5de', '#0a5564', '#9fc7d3']""", 1),
    ("  ['#ecf4f6', '浅染底 --brand-bg（msg-bar / 标签 / 回执横幅）'],",
     "  ['#ecf4f3', '浅染底 --brand-bg（msg-bar / 标签 / 回执横幅）'],", 1),
    ('/* ── ② app.wxss 的 --brand 必须存在且等于 #0e7490 ───────────────────────── */',
     '/* ── ② app.wxss 的 --brand 必须存在且等于 #0f766e ───────────────────────── */', 1),
    ("""const inkOnTint = ratio('#0a5564', '#ecf4f6')
if (inkOnTint < 7)
  errs.push(`--brand-ink #0a5564 压在 --brand-bg #ecf4f6 只有 ${inkOnTint.toFixed(2)}:1，低于 7:1（横幅正文要求）`)
else notes.push(`--brand-ink on --brand-bg = ${inkOnTint.toFixed(2)}  横幅正文`)
notes.push(`#ffffff on --brand-mute #9fc7d3 = ${ratio('#ffffff', '#9fc7d3').toFixed(2)}  禁用态（WCAG 对 disabled 豁免）`)""",
     """const inkOnTint = ratio('#0a4c46', '#ecf4f3')
if (inkOnTint < 7)
  errs.push(`--brand-ink #0a4c46 压在 --brand-bg #ecf4f3 只有 ${inkOnTint.toFixed(2)}:1，低于 7:1（横幅正文要求）`)
else notes.push(`--brand-ink on --brand-bg = ${inkOnTint.toFixed(2)}  横幅正文`)
notes.push(`#ffffff on --brand-mute #9fc8c5 = ${ratio('#ffffff', '#9fc8c5').toFixed(2)}  禁用态（WCAG 对 disabled 豁免）`)""", 1),
    ("  ...STALE_TINT.map((h) => [h, '旧亮青 tint（v763 废弃）']),",
     "  ...STALE_TINT.map((h) => [h, '旧 tint（已废弃）']),", 1),
    ('const tb = [0x0e, 0x74, 0x90]', 'const tb = [0x0f, 0x76, 0x6e]', 1),
]

# 批量收口（大小写变体一并覆盖，注释与声明同色）
BULK = [
    ('#0e7490', '#0f766e'), ('#0E7490', '#0F766E'),
    ('#3e90a6', '#3f918b'), ('#3E90A6', '#3F918B'),
    ('#0b5f76', '#0c615a'), ('#0B5F76', '#0C615A'),
    ('#0a5564', '#0a4c46'), ('#0A5564', '#0A4C46'),
    ('#ecf4f6', '#ecf4f3'), ('#ECF4F6', '#ECF4F3'),
    ('#b7d5de', '#b7d6d4'), ('#B7D5DE', '#B7D6D4'),
    ('#9fc7d3', '#9fc8c5'), ('#9FC7D3', '#9FC8C5'),
    ('14,116,144', '15,118,110'),
]
BULK_ROOTS = [WEB / 'src', WEB / 'tests', WEB / 'public/legal', MINI]
BULK_EXT = ('.vue', '.css', '.js', '.json', '.wxss', '.wxml', '.html', '.mjs', '.md')
TAB_ICONS = [MINI / 'assets/tab-fill-active.png', MINI / 'assets/tab-mine-active.png']


def bulk_targets():
    out, seen = [], set()
    for b in BULK_ROOTS:
        cand = [b] if b.is_file() else [p for p in b.rglob('*')
                                        if p.is_file() and p.suffix in BULK_EXT]
        for p in cand:
            if p not in seen:
                seen.add(p)
                out.append(p)
    return out


def main():
    # 0) 色阶自检：写死的 RAMP_BLOCK 必须与公式算出的值一致
    for i, c in RAMP.items():
        assert f'--brand-{i}:{hx(c)};' in RAMP_BLOCK, f'色阶档 {i} 与公式不符: {hx(c)}'
    print('色阶公式自检:', ' '.join(f'{i}={hx(RAMP[i])}' for i in range(1, 11)))

    # 1) 全量校验，任何一处不匹配就整体退出
    for path, pairs in PLAN.items():
        if not path.exists():
            sys.exit(f'文件不存在: {path}')
        s = path.read_text(encoding='utf-8')
        for old, new, want in pairs:
            got = s.count(old)
            if got != want:
                sys.exit(f'命中数不符: {path.relative_to(ROOT)} | 期望 {want} 实得 {got} | {old[:90]!r}')
            s = s.replace(old, new, want)
    print(f'精确替换校验通过: {len(PLAN)} 个文件 / {sum(len(v) for v in PLAN.values())} 条')

    # 2) 备份（精确目标 + 批量中会变化的文件 + 两张 PNG）
    changed = [p for p in bulk_targets()
               if any(a in p.read_text(encoding='utf-8', errors='ignore') for a, _ in BULK)]
    targets = list(dict.fromkeys(list(PLAN) + changed + TAB_ICONS))
    BAK.mkdir(parents=True, exist_ok=True)
    for p in targets:
        if p.exists():
            shutil.copy2(p, BAK / str(p.relative_to(ROOT)).replace('/', '__'))
    print(f'备份 {len(targets)} 个文件 -> {BAK}')

    # 3) 应用精确替换
    total = 0
    for path, pairs in PLAN.items():
        s = path.read_text(encoding='utf-8')
        for old, new, want in pairs:
            s = s.replace(old, new, want)
            total += want
        path.write_text(s, encoding='utf-8')
        print(f'  精确 {str(path.relative_to(ROOT)):70s} {len(pairs):2d} 项')

    # 4) 批量收口
    n_bulk, n_files = 0, 0
    for p in changed:
        s = p.read_text(encoding='utf-8')
        o = s
        local = 0
        for a, b in BULK:
            local += s.count(a)
            s = s.replace(a, b)
        if s != o:
            p.write_text(s, encoding='utf-8')
            n_bulk += local
            n_files += 1
    print(f'批量收口: {n_files} 个文件 / {n_bulk} 处（另 {total} 处精确替换）')

    # 5) 两张 tabBar 选中态图标像素级重染
    from PIL import Image
    OLD, NEW = (14, 116, 144), BASE
    for p in TAB_ICONS:
        im = Image.open(p).convert('RGBA')
        px = im.load()
        w, h = im.size
        n = 0
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                if a < 128:
                    continue
                if (r, g, b) == OLD:
                    px[x, y] = (*NEW, a)
                    n += 1
        im.save(p, 'PNG')
        print(f'  重染 {p.relative_to(ROOT)}: {n} 像素 -> {hx(NEW)}')

    # 6) 残留自检
    print('\n===== 残留自检（#0e7490 / v800 tint / 旧 RGB 应为 0） =====')
    pat = re.compile(r'#0[eE]7490|#3[eE]90[aA]6|#0[bB]5[fF]76|#0[aA]5564|#ecf4f6|#b7d5de|#9fc7d3|14,116,144', re.I)
    left = 0
    for p in bulk_targets() + [GUARD]:
        for i, line in enumerate(p.read_text(encoding='utf-8', errors='ignore').splitlines(), 1):
            if pat.search(line):
                print(f'  ! {p.relative_to(ROOT)}:{i}: {line.strip()[:110]}')
                left += 1
    print('残留条数:', left)


if __name__ == '__main__':
    main()
