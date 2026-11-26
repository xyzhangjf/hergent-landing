# -*- coding: utf-8 -*-
"""进销存日期筛选审计（阶段 0-3 / v1007）。

为什么需要它：`date_to='2026-11-25'` 与库里 `order_date='2026-11-25 10:00:00'` 做**字符串比较**时
`'2026-11-25 10:00:00' <= '2026-11-25'` 是 **False** ⇒ **最后一天整天**的单全部漏掉，
而查询零报错、分页器照常、合计照样算，只能靠对数才发现（v1004 已踩：`date()` 之前 22,505 单，
之后 22,506 单，差的就是当天）。

🔴 只审**上界**（`<` / `<=`）。下界 `>= '2026-11-25'` 对带时分秒的值**永远成立**
   （'2026-11-25 10:00:00' > '2026-11-25'），不会漏行 —— 把它一起报出来只会淹没真问题。
   （2026-11-26 首版就是这么误报 47 处的。）

判据来源（生产 tenant_1.db 只读实测）：
   sale_orders.order_date     22,506 行 **全是 19 位**（带时分秒）
   purchase_orders.order_date 690 行 19 位 + 52 行 10 位（混合）
   *.created_at / *_time      19 位

三条豁免（都会在输出里标注原因，不是静默放过）：
   ① 列已被 `date()` / `substr()` / `strftime()` 包裹 —— 比的是日期，本来就对；
   ② 参数侧自己补了时分秒（`date_to + " 23:59:59"`，可在下一行）；
   ③ 行尾显式标注 `# date-ok: <理由>` —— 给人看的豁免，必须写理由。

用法：
    python3 .workbuddy/tools/audit-psi-date-filters.py          # 有命中 → 退出码 1
    python3 .workbuddy/tools/audit-psi-date-filters.py --all    # 连豁免也列出来
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BE = os.path.join(ROOT, '.workbuddy', 'remote-erp')

# 进销存（psi）实际会走到的代码。范围写死是让「扫出 0 处」这句话可复核。
FILES = [
    'routers/psi.py',
    'db/queries/purchases.py',
    'db/queries/sales.py',
    'db/queries/composite.py',
    'erp_db.py',
]

TIME_COL = r'[A-Za-z_][A-Za-z0-9_]*(?:_at|_time|order_date|doc_date|settle_date)'
# 三种危险形态（都要求右值是**绑定的参数** `?`，字面量常量不在此列）：
#   ① 上界 `<` / `<=` —— 漏掉最后一天整天；
#   ② 等值 `=`     —— 10 位串永远不等于 19 位串，恒不命中（只认 `别名.列`，
#                     因为写语句（SET / UPDATE）里从不带别名 ⇒ 天然排除写操作）；
#   ③ BETWEEN    —— 上界同上。
CMP = re.compile(
    r'(?P<col>(?:[A-Za-z_][A-Za-z0-9_]*\.)?' + TIME_COL + r')'
    r'\s*(?P<op><=|<|BETWEEN)\s*(?P<rhs>\?|[\'"])'
    r'|(?P<qcol>[A-Za-z_][A-Za-z0-9_]*\.' + TIME_COL + r')\s*(?P<eqop>=)\s*(?P<eqrhs>\?)')
WRAP = re.compile(r'(?:date|substr|strftime|julianday|datetime)\(\s*$')
# 参数侧补时分秒：`date_to + " 23:59:59"` / `date_str+"T23:59:59"` / `end + ' 23:59'`
SUFFIX = re.compile(r'\+\s*[\'"][\sT]?\d{2}:\d{2}')
DATE_OK = re.compile(r'#\s*date-ok\s*:\s*\S')

# 范围外：这些函数里的日期比较不属于「进销存单据筛选」，硬改会动到别的模块语义。
OUT_OF_SCOPE = {
    'task_get_due': '定时任务：run_time 是 HH:MM、last_run 判的是「今天跑过没有」，不是日期区间',
    'archive_old_data': '历史归档：按天切割，「早于 cutoff 那天」本来就不该含当天',
}


def scan():
    """返回 (待修列表, 豁免列表, 范围外列表)。"""
    bad, waived, outside = [], [], []
    for rel in FILES:
        path = os.path.join(BE, rel)
        if not os.path.exists(path):
            bad.append((rel, 0, '文件不存在（审计范围失效）', ''))
            continue
        in_doc = False
        cur_fn = ''
        lines = open(path, encoding='utf-8').read().split('\n')
        for i, raw in enumerate(lines, 1):
            if raw.startswith('def ') or raw.startswith('async def '):
                cur_fn = raw.split('(')[0].replace('async def ', '').replace('def ', '').strip()
            q = raw.count('"""') + raw.count("'''")
            if q:
                if q % 2 == 1:
                    in_doc = not in_doc
                continue
            if in_doc:
                continue
            code = raw.split('#')[0]
            for m in CMP.finditer(code):
                # 两个分支都可能命中；取真正命中的那个列的起点（另一个是 None）
                _starts = [m.start(g) for g in ('col', 'qcol')
                           if m.group(g) is not None]
                if not _starts:
                    continue
                if WRAP.search(code[:min(_starts)]):
                    waived.append((rel, i, m.group(0).strip(), '① 已被 date()/substr() 包裹'))
                    continue
                if DATE_OK.search(raw):
                    waived.append((rel, i, m.group(0).strip(), '③ 行内 date-ok 豁免'))
                    continue
                # ② 时分秒补在本行或**下一行**（`params.append(date_to+" 23:59:59")`）
                nxt = lines[i].split('#')[0] if i < len(lines) else ''
                if SUFFIX.search(code[m.end():]) or SUFFIX.search(nxt):
                    waived.append((rel, i, m.group(0).strip(), '② 参数侧补了时分秒'))
                    continue
                if cur_fn in OUT_OF_SCOPE:
                    outside.append((rel, i, m.group(0).strip(), cur_fn,
                                    OUT_OF_SCOPE[cur_fn]))
                    continue
                bad.append((rel, i, m.group(0).strip(), code.strip()[:130]))
    return bad, waived, outside


if __name__ == '__main__':
    bad, waived, outside = scan()
    if '--all' in sys.argv:
        print('豁免 %d 处：' % len(waived))
        for rel, ln, pat, why in waived:
            print('  %s:%s  %s  ⟵ %s' % (rel, ln, pat, why))
        print()
    if outside:
        print('范围外 %d 处（不是单据日期筛选，已逐条说明，不改）：' % len(outside))
        for rel, ln, pat, fn, why in outside:
            print('  %s:%s  %s  ⟵ %s()：%s' % (rel, ln, pat, fn, why))
        print()
    if not bad:
        print('OK 进销存日期筛选：0 处裸比较（%d 处豁免 + %d 处范围外，均已标注原因）'
              % (len(waived), len(outside)))
        sys.exit(0)
    print('待修 %d 处（时间列与上界/等值直接做字符串比较，会漏掉最后一天整天或恒不命中）：' % len(bad))
    for rel, ln, pat, code in bad:
        print('  %s:%s  %s\n      %s' % (rel, ln, pat, code))
    sys.exit(1)
