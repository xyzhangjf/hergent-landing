#!/usr/bin/env python3
"""F1: Forecast.vue 第0层纯函数抽离 —— 搬 date/format/calc 三个纯函数模块到 src/utils/forecast/

用法（必须在 hergent-cn-v2 目录下运行）:
  python3 .workbuddy/tools/forecast-f1-split.py --dry-run   # 只探测块边界，不修改任何文件
  python3 .workbuddy/tools/forecast-f1-split.py             # 真正执行搬运

设计要点:
- 用「1-based 行号区间」从**未修改的源文件**提取块（行号稳定）
- 用「精确文本 replace」删除源文件的块（块文本唯一，删除顺序不影响后续块）
- 对块内顶格 `function`/`const`/`let` 定义行加 `export ` 前缀
- 在源文件 import 区末尾插入 3 行 import
"""
import sys, os, re

SRC = 'src/pages/Forecast.vue'
OUT_DIR = 'src/utils/forecast'

# 块定义：文件名 -> [(start_line, end_line, label), ...]，行号 1-based 含两端
# 顺序 = 源文件出现顺序（不影响删除，删除用精确文本）
BLOCKS = {
    'calc.js': [
        (3676, 3690, 'factoryPrice'),
        (3691, 3752, 'perCase'),
        (3753, 3769, 'boxesOf'),
        (3770, 3778, 'rowBoxes'),
        (3779, 3787, 'boxMissing'),
        (3788, 3795, 'boxText'),
        (3796, 3820, 'priceAuto'),
        (3821, 3837, 'priceInherit'),
        (3838, 3850, 'inheritPeriodLabel'),
        (3851, 3857, 'pricePerCase'),
        (3858, 3869, 'pricePh'),
        (3870, 3887, 'priceTitle'),
        (3916, 3925, 'amountValue'),
        (4784, 4786, 'rowSum'),
        (9540, 9559, 'rowExtraQty/rowFinalQty'),
    ],
    'format.js': [
        (5969, 5969, 'statFmt'),
        (7206, 7219, 'HALF_MAP'),
        (7220, 7228, 'toHalfNum'),
        (7286, 7302, 'parseNumInput'),
        (12596, 12612, 'fmt/fmtBox'),
    ],
    'date.js': [
        (10467, 10492, 'ARR_WEEKDAY_CN/parseArrivalWeekdays/countWeekdayArrivalsInWindow'),
        (12251, 12272, 'addDaysStr/shiftPeriodNameDates'),
        (12386, 12391, 'fmtDate'),
        (12423, 12442, 'parsePeriodDates'),
    ],
}

# 每个 utils 文件的 import 头（calc 依赖 format 的 fmtBox）
FILE_HEADERS = {
    'calc.js': "import { fmtBox } from './format.js'\n\n",
    'format.js': '',
    'date.js': '',
}

# 源文件要插入的 import（插在 import 区末尾 ruleCoversMonth 之后）
IMPORT_LINES = (
    "import { fmt, fmtBox, statFmt, toHalfNum, parseNumInput } from '../utils/forecast/format.js'\n"
    "import { rowSum, rowExtraQty, rowFinalQty, factoryPrice, perCase, boxesOf, rowBoxes, boxMissing, boxText, priceAuto, priceInherit, inheritPeriodLabel, pricePerCase, pricePh, priceTitle, amountValue } from '../utils/forecast/calc.js'\n"
    "import { fmtDate, addDaysStr, shiftPeriodNameDates, parseArrivalWeekdays, countWeekdayArrivalsInWindow, parsePeriodDates, ARR_WEEKDAY_CN } from '../utils/forecast/date.js'\n"
)


def add_exports(block_text):
    """对块内顶格 function/const/let 定义行加 export 前缀（只动定义行，函数体一字不改）。"""
    out = []
    for line in block_text.split('\n'):
        m = re.match(r'^(function\s|const\s|let\s)', line)
        if m:
            line = 'export ' + line
        out.append(line)
    return '\n'.join(out)


def main():
    dry = '--dry-run' in sys.argv
    src = open(SRC, encoding='utf-8').read()
    lines = src.split('\n')

    # 校验行号不越界
    for fname, blocks in BLOCKS.items():
        for s, e, label in blocks:
            if s < 1 or e > len(lines):
                print(f'❌ {fname} {label}: 行号越界 L{s}-L{e}（文件 {len(lines)} 行）')
                sys.exit(1)

    if dry:
        print('=== dry-run：块边界探测 ===')
        for fname, blocks in BLOCKS.items():
            for s, e, label in blocks:
                head = lines[s - 1]
                tail = lines[e - 1]
                print(f'[{fname}] {label}: L{s}-L{e} ({e - s + 1} 行)')
                print(f'    首: {head[:72]}')
                print(f'    尾: {tail[:72]}')
        print(f'\n共 {sum(len(b) for b in BLOCKS.values())} 个块')
        return

    # === 真执行 ===
    os.makedirs(OUT_DIR, exist_ok=True)

    # 1) 提取块 -> 写新文件（按块在源文件的顺序拼接，保持原相对顺序）
    extracted = {fname: [] for fname in BLOCKS}
    for fname, blocks in BLOCKS.items():
        for s, e, label in blocks:
            block_text = '\n'.join(lines[s - 1:e])
            # 删除块后，源文件里留下的空行处理：块本身不带头尾空行
            extracted[fname].append(add_exports(block_text))

    for fname, blocks in extracted.items():
        body = FILE_HEADERS.get(fname, '') + '\n\n'.join(blocks) + '\n'
        out_path = os.path.join(OUT_DIR, fname)
        open(out_path, 'w', encoding='utf-8').write(body)
        print(f'✅ 写入 {out_path}（{len(blocks)} 个块）')

    # 2) 从源文件删除块：先合并「连续块」为一个删除区，一次 replace。
    #    逐块 replace 会在块边界累积空行（连续 12 块逐块删 = 留 12 空行）；合并后一次删只留 1 空行。
    all_blocks = sorted((s, e, fname, label)
                        for fname, blocks in BLOCKS.items()
                        for s, e, label in blocks)
    merged = []  # [start, end, [labels]]
    for s, e, fname, label in all_blocks:
        if merged and merged[-1][1] + 1 == s:   # 连续块（上一块结束行 +1 == 本块起始行）
            merged[-1][1] = e
            merged[-1][2].append(label)
        else:
            merged.append([s, e, [label]])

    remaining = src
    for s, e, labels in merged:
        region = '\n'.join(lines[s - 1:e])
        if region not in remaining:
            print(f'❌ 删除失败：区 L{s}-L{e}（{"+".join(labels)}）文本未找到')
            sys.exit(1)
        remaining = remaining.replace(region, '', 1)
        print(f'  删除区 L{s}-L{e}（{len(labels)} 块：{"+".join(labels)[:56]}）')

    # 3) 删除区边界自然留 1 空行，无需额外压缩

    # 4) 插入 import（锚点 = ruleCoversMonth import 行）
    anchor = "import { ruleCoversMonth } from '../components/rebate/useMonthlyAchv.js'"
    if anchor not in remaining:
        print('❌ 未找到 import 锚点 ruleCoversMonth')
        sys.exit(1)
    remaining = remaining.replace(anchor, anchor + '\n' + IMPORT_LINES.rstrip('\n'), 1)

    open(SRC, 'w', encoding='utf-8').write(remaining)
    print(f'✅ 源文件已更新（删块 + 插 import）：{SRC}')


if __name__ == '__main__':
    main()
