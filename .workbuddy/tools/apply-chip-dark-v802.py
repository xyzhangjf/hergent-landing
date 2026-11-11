#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v802：修掉「全部」按钮的异色光圈 + 深色段亮青令牌按十档色阶重算。

两件事一起做（用户「都做」）：
  1) .chip.on 实底按钮的 border-color 从 var(--p) 改 var(--p-solid) —— 那圈更浅的边消失。
  2) :root.dark 里 5 个语义令牌 + --chart-1 仍是 v735 的亮青系（H189°），
     与青绿实心底（H175°）跨色系；改为按色阶反向取档 brand-7/6/5。

深底不能照搬浅色的暗档（brand-8 对 #1c1c1e 只有 3.11:1），故按亮度反取：
  --p      = brand-7 #3f918b  装饰/边框   对 bg 4.57:1（UI 闸 3:1）
  --p-dark = brand-6 #6fada8  焦点环/SVG  对 bg 6.66:1
  --p-ink  = brand-5 #9fc8c5  强调文字    对 --p-bg 8.62:1（护栏 ≥7）
  --p-rgb / --p-border = brand-6；--chart-1 深色 = brand-6。

每处替换都断言命中次数，改前备份，跑完做残留自检。可重跑（已改状态会明确报「未命中」）。
"""
from pathlib import Path
import shutil
import sys

R = Path('/Users/zhangjunfeng/Documents/laozhangai-product')
W = R / 'hergent-cn-v2'
BAK = R / '.workbuddy/artifacts/_bak_chip_dark_v802_20261107'
BAK.mkdir(parents=True, exist_ok=True)

VARS = W / 'src/styles/variables.css'
PSI = W / 'src/styles/psi-list.css'
LOSS = W / 'src/components/LossDashboard.vue'
ARCHIVE = W / 'src/pages/ProductArchive.vue'
GUARD = W / 'scripts/check-tokens.mjs'

FILES = [VARS, PSI, LOSS, ARCHIVE, GUARD]
for p in FILES:
    shutil.copy2(p, BAK / p.name)
print(f'改前备份 {len(FILES)} 个文件 -> {BAK}\n')


def rep(path, old, new, want=1, label='', soft=False):
    """精确替换并断言命中数；soft=True 的注释项允许 0 命中但要显式报告。"""
    s = path.read_text(encoding='utf-8')
    got = s.count(old)
    tag = label or (old.strip().splitlines()[0][:56])
    if got != want:
        if soft and got == 0:
            print(f'  [注释·未命中] {tag}')
            return
        print(f'  ❌ 命中数不符 {path.name}: 期望 {want} 实得 {got} :: {tag}')
        sys.exit(1)
    path.write_text(s.replace(old, new, want), encoding='utf-8')
    print(f'  ✅ {path.name:24s} x{got}  {tag}')


# ── 1) .chip.on：选中态实底按钮不再套一圈更浅的边 ──────────────────────────
rep(VARS,
    '.chip.on{background:var(--p-solid);color:#fff;border-color:var(--p)}',
    '/* v802：选中态实底按钮不再套一圈更浅的边。此前 border-color:var(--p) 是 v496 从\n'
    '   .chip:hover 顺手沿用的装饰令牌 —— 浅色下 #3f918b 比底 #0f766e 浅三档，深色下更是\n'
    '   亮青 #22d3ee 配青绿底（跨色系），看着像贴错色的一圈「光圈」。边框跟底同色即视觉消失；\n'
    '   :focus-visible 的键盘焦点环保留不动（可访问性不能删）。 */\n'
    '.chip.on{background:var(--p-solid);color:#fff;border-color:var(--p-solid)}',
    label='.chip.on 边框 -> var(--p-solid)')

# ── 2) 深色段令牌整块替换 ───────────────────────────────────────────────────
OLD_DARK = '''  --p:#22d3ee;            /* 深色下品牌青提亮 */
  --p-dark:#06b6d4;       /* v735：深色下同样只当实心底/边框/SVG 描边，文字一律走 --p-ink */
  /* v723：`--p-ink`(原 --p-deep) 深色下由 #0891b2 提亮到 #22d3ee —— 它只当「淡青底(--p-bg)
     上的青字」用（btn-badge / pin-more / err-grp.on / la-ml-badge 等 10 处），#0891b2 对 10% 青底
     只有 3.7~4.0:1，11~12px 小字读不清。提亮后 7.6:1。
     🔴 前提：它**不再当白字底** —— 原先 3 处 hover 底已一并改为 --p-solid-h。
     浅色侧 v735 已从 #0f766e 压深到 #0a5a6d（原 4.96 不达标），见 :root 处说明。 */
  --p-ink:#22d3ee;        /* v376 建；v735 起是**唯一的强调文字色**（--p-deep 已并入）—— 对选中青底约 7:1 */
  --p-solid:#0f766e;      /* v801：= brand-8，白字 5.47:1（深色下也不用亮青 --p） */
  --p-solid-h:#0c615a;    /* v801：= brand-9，hover 白字 7.31:1 */

  --p-rgb:34,211,238;
  --p-bg:rgba(15,118,110,.10);
  --p-border:rgba(34,211,238,.30);'''

NEW_DARK = '''  /* v802：深色段语义令牌**反向取档**，全部落在 :root 的十档色阶内（brand-7/6/5）。
     由来：v801 只把 --p-solid/--p-solid-h 同步成 brand-8/9，而 --p/--p-dark/--p-ink/
     --p-rgb/--p-border 仍是 v735 的亮青系（#22d3ee / #06b6d4，H189°），与青绿实心底
     （H175°）跨色系 ⇒ 深色下「按钮是青绿、边框和焦点环是亮青」。
     深底不能照搬浅色的暗档（brand-8 对 #1c1c1e 只有 3.11:1），故按亮度反取：
       --p      = brand-7 #3f918b  装饰/边框   对 bg 4.57:1（UI 闸 3:1）
       --p-dark = brand-6 #6fada8  焦点环/SVG  对 bg 6.66:1
       --p-ink  = brand-5 #9fc8c5  强调文字    对 --p-bg 8.62:1（护栏 ≥7）、对 bg4 5.34:1
     三档递增亮度、无「同值两个名字」；--p-solid/--p-solid-h 保持 brand-8/9 作白字底。 */
  --p:#3f918b;            /* v802：= brand-7，与浅色同值（装饰/边框） */
  --p-dark:#6fada8;       /* v802：= brand-6，深底提亮一档；焦点环/SVG 描边/指示条 */
  --p-ink:#9fc8c5;        /* v802：= brand-5，唯一强调文字色；对 --p-bg 8.62:1 */
  --p-solid:#0f766e;      /* v801：= brand-8，白字 5.47:1 */
  --p-solid-h:#0c615a;    /* v801：= brand-9，hover 白字 7.31:1 */

  --p-rgb:111,173,168;              /* v802：= brand-6 RGB（浅染/描边用，深底可见） */
  --p-bg:rgba(15,118,110,.10);      /* v801：10% 主色浅染 */
  --p-border:rgba(111,173,168,.30); /* v802：= brand-6，30% 描边 */'''

rep(VARS, OLD_DARK, NEW_DARK, label=':root.dark 五令牌按色阶重算')

# ── 3) 深色图表主色 ────────────────────────────────────────────────────────
rep(VARS,
    '  --chart-1:#22d3ee;',
    '  --chart-1:#6fada8;   /* v802：= brand-6（原亮青；浅色 --chart-1 已是 brand-8 #0f766e） */',
    label='深色 --chart-1 -> brand-6')

# ── 4) 浅色色阶头部补深色映射说明 ──────────────────────────────────────────
rep(VARS,
    '     语义映射：--p=7 / --p-dark=8 / --p-solid=8 / --p-solid-h=9 /\n'
    '               --p-ink=10 / --p-bg≈2 / --p-border≈4 / --chart-1=8\n',
    '     语义映射（浅色）：--p=7 / --p-dark=8 / --p-solid=8 / --p-solid-h=9 /\n'
    '               --p-ink=10 / --p-bg≈2 / --p-border≈4 / --chart-1=8\n'
    '     v802 深色段**反向取档**：--p=7 / --p-dark=6 / --p-ink=5 / --p-rgb·--p-border·--chart-1=6。\n'
    '               --p-solid=8、--p-solid-h=9、--p-bg=10% 主色均不反转（白字底不随主题变亮）。\n',
    label='色阶头部补深色映射')

# ── 5) 历史注释收口（避免以后再按「深色 --p-dark 是亮青」判断） ─────────────
COMMENTS = [
    (VARS, '     深色下 --p-dark 是亮青 #06b6d4 ⇒ 白字 2.43。浅色两者同值，外观不变。 */',
           '     v802 起深色 --p-dark 已按色阶改为 brand-6 #6fada8；结论不变：白字底一律走 --p-solid。 */'),
    (VARS, '   🔴 根因：`--p-dark` 在深色模式下是**亮青 #06b6d4**（它当文字色是对的，对深底 5:1+），',
           '   🔴 根因：`--p-dark` 在 v801 前的深色模式下是**亮青 #06b6d4**（跨色系且白字底不达标），'),
    (VARS, '/* v723：文字色 --p-dark → --p-ink。深色下 --p-dark 是亮青 #06b6d4，对 --bg4 只有 4.0:1；\n'
           '   v801：--p-ink 浅色取 brand-10 #0a4c46、--p-dark 取 brand-8 #0f766e（不再同值）；深色 #22d3ee（对 bg4 5.39）。 */',
           '/* v723：文字色 --p-dark → --p-ink。\n'
           '   v801：--p-ink 浅色取 brand-10 #0a4c46、--p-dark 取 brand-8 #0f766e（不再同值）。\n'
           '   v802：深色 --p-ink 取 brand-5 #9fc8c5（对 bg4 5.34）、--p-dark 取 brand-6 #6fada8。 */'),
    (VARS, '   - 用 `--p-dark` 而不是 `--p`：亮青 #06b6d4 在白底只有 2.43:1，\n'
           '     焦点指示属 UI 组件需 3:1，--p-dark(#0f766e) 是 5.47:1 且深色主题已适配。',
           '   - 用 `--p-dark` 而不是 `--p`：亮青 #06b6d4 在白底只有 2.43:1，\n'
           '     焦点指示属 UI 组件需 3:1；v801 起浅色 --p-dark=brand-8 #0f766e 是 5.47:1，\n'
           '     v802 起深色 --p-dark=brand-6 #6fada8 对深底 6.66:1，两套主题均已适配。'),
    (PSI,  '/* v723：底色 `--p-dark` → `--p-solid`。深色下 `--p-dark` 是亮青 #06b6d4，白字只有 2.43:1，',
           '/* v723：底色 `--p-dark` → `--p-solid`。改前深色 `--p-dark` 是亮青 #06b6d4，白字只有 2.43:1，'),
    (GUARD, "      的第二个名字，深色下同值 #22d3ee）。",
            "      的第二个名字；v802 起深色已按色阶分成 brand-6/5，不再同值）。"),
    (GUARD, "  console.error('\\n--p-dark(#0e7490) 对白底 5.36、对 --p-bg 只有 4.96 —— 比\"次要文字\"还淡，')",
            "  console.error('\\n--p-dark(#0f766e) 对白底 5.47、对 --p-bg 只有 4.96 —— 比\"次要文字\"还淡，')"),
]
for p, old, new in COMMENTS:
    rep(p, old, new, label='注释收口: ' + old.strip().splitlines()[0][:48], soft=True)

# ── 6) 其它文件的亮青落点 ──────────────────────────────────────────────────
rep(LOSS, '  --c-net:   #22d3ee;', '  --c-net:   #6fada8;  /* v802：= brand-6，与深色 --chart-1 同源 */',
    label='LossDashboard 深色 --c-net')
rep(LOSS, '  --c-g1: #22d3ee;', '  --c-g1: #6fada8;     /* v802：= brand-6 */',
    label='LossDashboard 深色 --c-g1')
rep(ARCHIVE, 'rgba(var(--p-rgb,6,182,212),.14)', 'rgba(var(--p-rgb,111,173,168),.14)',
    label='ProductArchive 旧亮青 fallback 收口')

# ── 7) 残留自检 ────────────────────────────────────────────────────────────
print('\n===== 残留自检（源码中的亮青字面量） =====')
TARGETS = ['#22d3ee', '#06b6d4', '34,211,238', '6,182,212']
for p in FILES:
    s = p.read_text(encoding='utf-8')
    for t in TARGETS:
        n = s.count(t)
        if n:
            print(f'  ⚠ {p.name}: {t} x{n}（历史注释或守卫禁用清单则属预期）')
print('\n===== 新值自检 =====')
v = VARS.read_text(encoding='utf-8')
di = v.index(':root.dark{')
light, dark = v[:di], v[di:]
checks = [
    ('.chip.on{background:var(--p-solid);color:#fff;border-color:var(--p-solid)}', v, 1, 'chip 边框'),
    ('--p:#3f918b;', light, 1, '浅色 --p'),
    ('--p:#3f918b;', dark, 1, '深色 --p'),
    ('--p-dark:#6fada8;', dark, 1, '深色 --p-dark'),
    ('--p-ink:#9fc8c5;', dark, 1, '深色 --p-ink'),
    ('--p-rgb:111,173,168;', dark, 1, '深色 --p-rgb'),
    ('--p-border:rgba(111,173,168,.30);', dark, 1, '深色 --p-border'),
    ('--chart-1:#6fada8;', dark, 1, '深色 --chart-1'),
]
for t, seg, want, tag in checks:
    got = seg.count(t)
    print(f'  {"✅" if got == want else "❌"} {tag:18s} {t}  x{got}')
    if got != want:
        sys.exit(1)
print('\n✅ v802 改造完成')
