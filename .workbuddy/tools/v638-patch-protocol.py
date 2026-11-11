#!/usr/bin/env python3
# v638：给副驾的读表指引补两条硬口径（交叉统计一次调完 / 表头行别猜列名）
import shutil, sys

P = "/opt/hergent-erp/reply_protocol.py"
s = open(P, encoding="utf-8").read()
OLD = "- `spreadsheet_summary` / `spreadsheet_query` / `spreadsheet_reconcile_files`：读表、算数、对账。\n"
NEW = (
    "- `spreadsheet_summary` / `spreadsheet_query` / `spreadsheet_reconcile_files`：读表、算数、对账。\n"
    "  · **交叉统计一次调完**：要「业务员 × 客户渠道」这类二维结果，就把两列一起传给 `by`\n"
    "    （`by=\"业务员,客户渠道\"`），**不要**拆成先按业务员、再按渠道两轮 —— 两轮的单列结果\n"
    "    还原不出交叉值，拼出来的数一定是错的。\n"
    "  · **列名像标题就说明表头认错了**：舟谱/银行导出前面常有标题行、筛选条件行，表头可能在第 5 行。\n"
    "    `spreadsheet_summary` 会回传探测到的 `header_row`；若列名是「销售结算明细表」「筛选条件：…」\n"
    "    这类文字，就拿 `header_row` 显式指定重试，**不要**改去猜列名或说「读不出来」。\n"
)
if OLD not in s:
    print("FAIL: 锚点未找到")
    sys.exit(1)
s = s.replace(OLD, NEW, 1)
shutil.copy2(P, P + ".bak-v638")
open(P, "w", encoding="utf-8").write(s)
print("OK")
