#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v800 品牌色统一：全渠道回滚到 #0e7490（深青蓝），撤销 v751「沉稳青瓷」#0F766E。

用法：python3 .workbuddy/tools/apply-brand-v800.py
每处替换都断言精确命中次数；任何一处不匹配立即退出，不留半改状态。
改前自动把受影响文件备份到 .workbuddy/artifacts/_bak_brand_v800_20261107/。

色阶（单一事实源，brand-8 = #0e7490）：
  brand-1..7  = 主色按 4/8/15/25/40/60/80% 叠白的实色
  brand-8     = 主色
  brand-9/10  = 主色压黑 18%/36%（hover / pressed）
对比度实测：brand-8 白字 5.36:1；brand-9 白字 7.21:1；
  --p-ink #0a5564 对 rgba(14,116,144,.10) 叠白 = 7.33:1（护栏闸 ≥7）。
"""
import os
import re
import shutil
import sys
from pathlib import Path

ROOT = Path('/Users/zhangjunfeng/Documents/laozhangai-product')
WEB = ROOT / 'hergent-cn-v2'
MINI = ROOT / 'forecast-order-miniprogram-20260812T023419087Z' / 'miniprogram'
GUARD = ROOT / '.workbuddy/tools/check-miniprogram-brand.mjs'
BAK = ROOT / '.workbuddy/artifacts/_bak_brand_v800_20261107'

RAMP_BLOCK = """  /* ===== v800 Hergent 品牌色阶（唯一事实源）=================================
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

# path -> [(old, new, expected_count)]
PLAN = {}

PLAN[WEB / 'src/styles/variables.css'] = [
    ("""/* ============================================================
   Hergent v2 — 蓝图设计令牌（浅色默认 + 深色）
   对齐《hergent-cn-ui改造蓝图-优化版》：品牌青 #06b6d4
   ============================================================ */""",
     """/* ============================================================
   Hergent v2 — 蓝图设计令牌（浅色默认 + 深色）
   v800 品牌统一：主色 #0e7490（深青蓝 H193°），与桌面 / 小程序 / PWA 图标同色。
   撤销 v751「沉稳青瓷」#0F766E 配色；下方 --brand-1..10 为唯一色阶事实源。
   ============================================================ */""", 1),
    ('  color-scheme:light;\n', '  color-scheme:light;\n' + RAMP_BLOCK, 1),
    ('  --p:#0D9488;            /* 品牌青 — 装饰/高亮（v751：由 #06b6d4→#0D9488，与主色同色相 H175°） */',
     '  --p:#3e90a6;            /* 装饰/边框 = brand-7（v800：回到深青蓝同色相，白底 3.66:1 过 UI 组件闸） */', 1),
    ('  --p-dark:#0F766E;       /* 主交互（白字可读 5.47:1；v751 品牌焕新 #0e7490→#0F766E，色相 H193°→H175° 贴 Logo） */',
     '  --p-dark:#0e7490;       /* 主交互 = brand-8（v800：白字 5.36:1；撤销 v751 青绿，与品牌图标同色） */', 1),
    ('  --p-ink:#0a5564;        /* v751：由 #0a5a6d→#0a5564（只压深一档，因 --p-bg 从 6% 亮青改为 10% 主色浅染后底色更深）；对 --p-bg 7.32 / 白底 8.41；v735 语义：强调态**文字色**，勿用于白字背景 */',
     '  --p-ink:#0a5564;        /* v800 保留此值：brand-8 的加深档，对 rgba(14,116,144,.10) 叠白 7.33:1（闸 >=7）、白底 8.41；强调态**文字色**，勿用于白字背景 */', 1),
    ('  --p-solid:#0F766E;      /* v751 品牌焕新：#0e7490→#0F766E（白字 5.47:1） */',
     '  --p-solid:#0e7490;      /* 实心选中底 = brand-8（v800：白字 5.36:1） */', 1),
    ('  --p-solid-h:#0B5C56;\n',
     '  --p-solid-h:#0b5f76;   /* = brand-9，hover 白字 7.21:1 */\n', 1),
    ('  --p-rgb:13,148,136;', '  --p-rgb:14,116,144;', 1),
    ('  --p-bg:rgba(15,118,110,.10);   /* v751：由 6% 隐形亮青改为 10% 主色同色相浅染，选中态/徽标底可见 */',
     '  --p-bg:rgba(14,116,144,.10);   /* v800：10% 主色浅染（约 brand-2），选中态/徽标底可见 */', 1),
    ('  --p-border:rgba(15,118,110,.28);', '  --p-border:rgba(14,116,144,.28);   /* 约 brand-4 */', 1),
    ('  --chart-1:#0F766E;   /* 青（品牌，v751 与 --p-solid 同值） */',
     '  --chart-1:#0e7490;   /* 品牌青蓝 = brand-8（v800） */', 1),
    ('  --st-teal-txt:#0F766E;  /* P1(v717)：原 --teal #1d9e75 当文字仅 3.39，本底 4.69 */',
     '  --st-teal-txt:#0e7490;  /* v800：白底 5.36:1（原 --teal #1d9e75 当文字仅 3.39） */', 1),
    ('  --role-txt-staff:#0F766E;        /* 4.71:1 */',
     '  --role-txt-staff:#0e7490;        /* 5.36:1（v800） */', 1),
    ('  --p-solid:#0F766E;      /* v717：实心选中底，白字 5.47:1（v751 #0e7490→#0F766E；深色下也不用亮青 --p） */',
     '  --p-solid:#0e7490;      /* v800：= brand-8，白字 5.36:1（深色下也不用亮青 --p） */', 1),
    ('  --p-solid-h:#0B5C56;    /* v723：实心底 hover，白字 ~7.5:1（v751 #0b5f75→#0B5C56） */',
     '  --p-solid-h:#0b5f76;    /* v800：= brand-9，hover 白字 7.21:1 */', 1),
    ('  --p-bg:rgba(15,118,110,.10);\n  --p-border:rgba(34,211,238,.30);',
     '  --p-bg:rgba(14,116,144,.10);\n  --p-border:rgba(34,211,238,.30);', 1),
]

PLAN[WEB / 'src/utils/printable.js'] = [
    ('#0F766E', '#0e7490', 5),
    ('rgba(15,118,110,.10)', 'rgba(14,116,144,.10)', 1),
]

PLAN[WEB / 'src/styles/psi-list.css'] = [
    ('   v751 品牌焕新：--p-solid 改为 #0F766E（白字 5.47），色相 H193°→H175° 贴 Logo 左端。 */',
     '   v800 品牌统一：--p-solid 回到 #0e7490（白字 5.36），与品牌图标同色，撤销 v751 青绿。 */', 1),
]

PLAN[WEB / 'src/components/rebate/MonthlyAchvChart.vue'] = [
    ("  sales: { fill: '#0D9488', deep: '#0F766E', lbl: '#0F766E' },  /* v751 品牌焕新：亮青 #06b6d4→#0D9488、蓝青 #0e7490→#0F766E（沉稳青瓷） */",
     "  sales: { fill: '#3e90a6', deep: '#0e7490', lbl: '#0e7490' },  /* v800：brand-7 / brand-8，撤销 v751 沉稳青瓷 */", 1),
    ('.lg-deep { background: linear-gradient(180deg, #0F766E 0%, #0F766E 50%, #0D9488 50%, #0D9488 100%); }  /* v751 品牌焕新：上=深档 #0F766E / 下=装饰青 #0D9488 */',
     '.lg-deep { background: linear-gradient(180deg, #0e7490 0%, #0e7490 50%, #3e90a6 50%, #3e90a6 100%); }  /* v800：上=brand-8 / 下=brand-7 */', 1),
]

PLAN[WEB / 'src/components/LossDashboard.vue'] = [
    ('  --c-net:   #0F766E;   /* 货损净额：品牌青（与 --p-dark 同源，v751 品牌焕新 #0891b2→#0F766E 沉稳青瓷） */',
     '  --c-net:   #0e7490;   /* 货损净额：品牌青蓝 = brand-8（v800，与 --p-dark 同源） */', 1),
    ('  --c-g1: #0F766E;       /* v751 品牌焕新：#0891b2→#0F766E */',
     '  --c-g1: #0e7490;       /* v800：= brand-8 */', 1),
]

PLAN[WEB / 'tests/miniprogram-fill-prod-row.contract.mjs'] = [
    ("'white-space:normal;color:#0f766e'", "'white-space:normal;color:#0e7490'", 1),
]

LEGAL_OLD = """     原 #0d9488（青绿，色相差 18°）在这里只当 h1 与链接色，链接对比度 3.5:1
     低于 AA 4.5；v717 改 #0e7490 后 5.36:1；v751 品牌焕新（沉稳青瓷）改 #0F766E 后 5.47:1。
     注：Logo 渐变 #0d9488→#06b6d4 按决策保持不动，App 主色已拉到 H175° 与之同色相。 */"""
LEGAL_NEW = """     v800 品牌统一：主色 #0e7490（深青蓝 H193°），链接 / h1 对比度 5.36:1 过 AA。
     撤销 v751「沉稳青瓷」#0F766E；品牌图标已统一为深青蓝满底 + 白 H。 */"""
for f in ('privacy.html', 'terms.html'):
    PLAN[WEB / 'public/legal' / f] = [
        (LEGAL_OLD, LEGAL_NEW, 1),
        (':root{--p:#0F766E;', ':root{--p:#0e7490;', 1),
    ]

# ---- 小程序 ----
PLAN[MINI / 'app.wxss'] = [
    ('     #0F766E (175°)  深青，白字 5.47  ✓   ← Web --p-solid 同值（v751 品牌焕新）',
     '     #0e7490 (193°)  深青蓝，白字 5.36  ✓  ← Web --p-solid 同值（v800 品牌统一）', 1),
    ('   --brand = #0F766E，与 Web 端 --p-solid 完全同值（v751 品牌焕新：色相 H193°→H175° 贴 Logo 渐变左端 #0d9488）。',
     '   --brand = #0e7490，与 Web 端 --p-solid 完全同值（v800 撤销 v751，与品牌图标同色）。', 1),
    ('     压浅染底 #ECF4F3 4.90 ✓     压灰底 #f2f2f7     4.80 ✓',
     '     压浅染底 #ECF4F6 4.81 ✓     压灰底 #f2f2f7     4.80 ✓', 1),
    ('   ⚠️ 4.90 只够 AA。', '   ⚠️ 4.81 只够 AA。', 1),
    ('     --brand-bg     主色 8% over 白   = #ECF4F3   浅染底',
     '     --brand-bg     主色 8% over 白   = #ECF4F6   浅染底', 1),
    ('     --brand-border 主色 30% over 白  = #B7D6D4   浅描边',
     '     --brand-border 主色 30% over 白  = #B7D5DE   浅描边', 1),
    ('     --brand-ink    浅染底上的正文     = #0a5a54   压 --brand-bg 7.22:1',
     '     --brand-ink    浅染底上的正文     = #0a5564   压 --brand-bg 7.55:1', 1),
    ('     --brand-mute   主色 40% over 白  = #9FC8C5   禁用态**实心**底（压白字）',
     '     --brand-mute   主色 40% over 白  = #9FC7D3   禁用态**实心**底（压白字）', 1),
    ('   🔴 为什么不写 `rgba(15,118,110,.08)`', '   🔴 为什么不写 `rgba(14,116,144,.08)`', 1),
    ('  --brand:#0F766E;', '  --brand:#0e7490;', 1),
    ('  --brand-bg:#ECF4F3;', '  --brand-bg:#ECF4F6;', 1),
    ('  --brand-border:#B7D6D4;', '  --brand-border:#B7D5DE;', 1),
    ('  --brand-ink:#0a5a54;', '  --brand-ink:#0a5564;', 1),
    ('  --brand-mute:#9FC8C5;', '  --brand-mute:#9FC7D3;', 1),
]
PLAN[MINI / 'app.json'] = [('#0F766E', '#0e7490', 2)]
PLAN[MINI / 'app.js'] = [("confirmColor: '#0F766E'", "confirmColor: '#0e7490'", 1)]
PLAN[MINI / 'pages/fill/fill.js'] = [("'#0F766E'", "'#0e7490'", 3)]
PLAN[MINI / 'pages/privacy-settings/privacy-settings.wxml'] = [('color="#0F766E"', 'color="#0e7490"', 1)]
PLAN[MINI / 'CLAUDE.md'] = [
    ('### 10. 品牌色只有一个值：`var(--brand)` = `#0F766E`（v736 建立，v751 品牌焕新·沉稳青瓷由 #0e7490→#0F766E，色相 H193°→H175° 贴 Logo 渐变左端）',
     '### 10. 品牌色只有一个值：`var(--brand)` = `#0e7490`（v736 建立，v800 品牌统一撤销 v751 青瓷配色，与桌面 / 小程序 / PWA / Web 图标同色）', 1),
]

# ---- 小程序守卫 ----
PLAN[GUARD] = [
    ('/** 唯一的品牌色 —— 与 Web 端 --p-solid 同值（v751 品牌焕新·沉稳青瓷：#0e7490→#0F766E，色相 H193°→H175° 贴 Logo） */\nconst BRAND = \'#0f766e\'',
     '/** 唯一的品牌色 —— 与 Web 端 --p-solid 同值（v800 品牌统一：撤销 v751 青瓷，回到 #0e7490） */\nconst BRAND = \'#0e7490\'', 1),
    ('/** 不许再出现的旧值 / 另两档青（含 v751 之前的旧主色 #0e7490） */\nconst STALE = [\'#06b6d4\', \'#0891b2\', \'#0e7490\', \'#0d9488\', \'#0a5a6d\']',
     '/** 不许再出现的旧值（含 v751 沉稳青瓷 #0f766e 及其 hover 档） */\nconst STALE = [\'#06b6d4\', \'#0891b2\', \'#0f766e\', \'#0d9488\', \'#0b5c56\', \'#0a5a6d\']', 1),
    ("  ['--brand-bg', '#ecf4f3', '浅染底（主色 8% over 白）'],\n  ['--brand-border', '#b7d6d4', '浅描边（主色 30% over 白）'],\n  ['--brand-ink', '#0a5a54', '浅染底上的正文（压 --brand-bg 7.22:1）'],\n  ['--brand-mute', '#9fc8c5', '禁用态**实心**底（压白字，主色 40% over 白）'],",
     "  ['--brand-bg', '#ecf4f6', '浅染底（主色 8% over 白）'],\n  ['--brand-border', '#b7d5de', '浅描边（主色 30% over 白）'],\n  ['--brand-ink', '#0a5564', '浅染底上的正文（压 --brand-bg 7.55:1）'],\n  ['--brand-mute', '#9fc7d3', '禁用态**实心**底（压白字，主色 40% over 白）'],", 1),
    ("const STALE_TINT = ['#ecfeff', '#a5f3fc', '#e0f7fb', '#e6f7fb', '#f0fdfa', '#99f6e4', '#a8e0e6']",
     "const STALE_TINT = ['#ecfeff', '#a5f3fc', '#e0f7fb', '#e6f7fb', '#f0fdfa', '#99f6e4', '#a8e0e6',\n  '#ecf4f3', '#b7d6d4', '#0a5a54', '#9fc8c5']", 1),
    ('/* ── ② app.wxss 的 --brand 必须存在且等于 #0f766e ───────────────────────── */',
     '/* ── ② app.wxss 的 --brand 必须存在且等于 #0e7490 ───────────────────────── */', 1),
    ("  ['#ecf4f3', '浅染底 --brand-bg（msg-bar / 标签 / 回执横幅）'],",
     "  ['#ecf4f6', '浅染底 --brand-bg（msg-bar / 标签 / 回执横幅）'],", 1),
    ("const inkOnTint = ratio('#0a5a54', '#ecf4f3')", "const inkOnTint = ratio('#0a5564', '#ecf4f6')", 1),
    ('`--brand-ink #0a5a54 压在 --brand-bg #ecf4f3 只有 ${inkOnTint.toFixed(2)}:1，低于 7:1（横幅正文要求）`',
     '`--brand-ink #0a5564 压在 --brand-bg #ecf4f6 只有 ${inkOnTint.toFixed(2)}:1，低于 7:1（横幅正文要求）`', 1),
    ('notes.push(`#ffffff on --brand-mute #9fc8c5 = ${ratio(\'#ffffff\', \'#9fc8c5\').toFixed(2)}  禁用态（WCAG 对 disabled 豁免）`)',
     'notes.push(`#ffffff on --brand-mute #9fc7d3 = ${ratio(\'#ffffff\', \'#9fc7d3\').toFixed(2)}  禁用态（WCAG 对 disabled 豁免）`)', 1),
    ('const tb = [0x0f, 0x76, 0x6e]', 'const tb = [0x0e, 0x74, 0x90]', 1),
]


def main():
    # 1) 先全量校验，任何一处不匹配就整体退出
    for path, pairs in PLAN.items():
        if not path.exists():
            sys.exit(f'文件不存在: {path}')
        s = path.read_text(encoding='utf-8')
        # 逐条在「前序替换已应用」的文本上校验，顺序敏感
        for old, new, want in pairs:
            got = s.count(old)
            if got != want:
                sys.exit(f'命中数不符: {path.relative_to(ROOT)} | 期望 {want} 实得 {got} | {old[:70]!r}')
            s = s.replace(old, new, want)

    # 2) 备份
    BAK.mkdir(parents=True, exist_ok=True)
    for path in list(PLAN) + [MINI / 'assets/tab-fill-active.png', MINI / 'assets/tab-mine-active.png']:
        if not path.exists():
            continue
        dest = BAK / str(path.relative_to(ROOT)).replace('/', '__')
        shutil.copy2(path, dest)
    print(f'备份 {len(PLAN) + 2} 个文件 -> {BAK}')

    # 3) 应用
    total = 0
    for path, pairs in PLAN.items():
        s = path.read_text(encoding='utf-8')
        for old, new, want in pairs:
            s = s.replace(old, new, want)
            total += want
        path.write_text(s, encoding='utf-8')
        print(f'  {str(path.relative_to(ROOT)):72s} {len(pairs):2d} 项')

    # 4) 全站机械收口：界面装饰用旧亮青 rgba -> 主色 rgba（同 alpha，语义不变）
    n_rgba = 0
    for base in (WEB / 'src',):
        for p in base.rglob('*'):
            if p.suffix not in ('.vue', '.css', '.js') or not p.is_file():
                continue
            s = p.read_text(encoding='utf-8')
            o = s
            s = s.replace('rgba(6,182,212,', 'rgba(14,116,144,')
            s = s.replace('rgba(13,148,136,', 'rgba(14,116,144,')
            if s != o:
                p.write_text(s, encoding='utf-8')
                c = o.count('rgba(6,182,212,') + o.count('rgba(13,148,136,')
                n_rgba += c
                print(f'  rgba 收口 {str(p.relative_to(ROOT)):64s} {c:2d} 处')
    print(f'共 {total} 处精确替换 + {n_rgba} 处 rgba 机械收口')

    # 5) 残留自检
    print('\n===== 残留自检（应为空 / 仅历史注释） =====')
    pat = re.compile(r'#0[fF]766[eE]|#0[dD]9488|#0[bB]5[cC]56|15,118,110|13,148,136')
    for base in (WEB / 'src', WEB / 'public', MINI, ROOT / '.workbuddy/tools/check-miniprogram-brand.mjs',
                 WEB / 'tests'):
        paths = [base] if base.is_file() else [p for p in base.rglob('*')
                                              if p.is_file() and p.suffix in ('.vue', '.css', '.js', '.json', '.wxss', '.wxml', '.html', '.mjs', '.md')]
        for p in paths:
            for i, line in enumerate(p.read_text(encoding='utf-8', errors='ignore').splitlines(), 1):
                if pat.search(line):
                    print(f'  ! {p.relative_to(ROOT)}:{i}: {line.strip()[:110]}')


if __name__ == '__main__':
    main()
