#!/usr/bin/env python3
# v638：给 spreadsheet MCP server 的 spreadsheet_query 补「多列交叉」与「表头行」参数。
# 做法：整段替换 @mcp.tool def spreadsheet_query(...) 函数体（不碰其它工具）。
import re, shutil, sys, time

P = "/opt/hergent-mcp-spreadsheet/server.py"
src = open(P, encoding="utf-8").read()

NEW = '''@mcp.tool
def spreadsheet_query(file_id: str, op: str, sheet: str = "", column: str = "",
                      by: str = "", bys: str = "", columns: str = "",
                      header_row: int = 0,
                      sheet_a: str = "", sheet_b: str = "",
                      key: str = "", amount: str = "", value: str = "") -> dict:
    """对上传的整张表做计算（只读）。op 可选：

    - summary: 列出工作表的行数/列数/列名，并回传**自动探测到的表头行号**（1-based）。
    - groupby: 分组汇总。**交叉统计就把多个列名同时传给 by**（或 bys），例如
               by="业务员,客户渠道" → 每组 = 一个「业务员 × 渠道」组合。
               column 也可传多列（"销售额,数量"）一次出多个指标。
               结果按金额降序，group_count 是总组数；超过 500 组时 truncated=true。
      ⚠️ 做「业务员 × 渠道」这类交叉表**必须一次调用完成**，不要拆成"先按业务员、
         再按渠道"两轮 —— 两轮的单列结果无法还原交叉值。
    - sum: 对某一列求和，需 column（可传多列）
    - filter: 筛选 column 列包含 value 的行，需 column + value
    - columns: 返回某表的列名，需 sheet
    - match: 对账。sheet_a 与 sheet_b 两张表（同一文件内）按 key 列对齐，比较 amount 列的差异。
             返回仅存在于A / 仅存在于B / 金额不一致(mismatch) 三类。
             需 sheet_a + sheet_b + key + amount

    header_row: 表头在第几行（**人看的行号，从 1 开始**）。不填由系统自动探测
               （舟谱/银行导出前面常有标题行、筛选条件行，表头可能在第 5 行）。
               若返回的列名看起来是标题或说明文字（如「销售结算明细表」「筛选条件：…」），
               就是探测错了 —— 先用 summary 看行列结构，再显式传 header_row 重试。

    调用前请先用 spreadsheet_summary 确认 sheet 名、列名与 header_row，再传准确参数。"""
    log.info("spreadsheet_query file_id=%s op=%s sheet=%s header_row=%s",
             file_id, op, sheet, header_row)
    path = _locate(file_id)
    if not path:
        return {"error": "文件不存在或 file_id 无效（请确认上传成功且 file_id 正确）"}
    body = {k: v for k, v in dict(
        sheet=sheet, column=column, by=by, bys=bys, columns=columns,
        header_row=header_row, sheet_a=sheet_a, sheet_b=sheet_b,
        key=key, amount=amount, value=value).items() if v}
    try:
        return chat_attachment._run_query(path, op, body)
    except HTTPException as e:
        return {"error": str(e.detail)}


'''

pat = re.compile(r"@mcp\.tool\ndef spreadsheet_query\(.*?\n\n\n@mcp\.tool\ndef spreadsheet_reconcile_files", re.DOTALL)
m = pat.search(src)
if not m:
    print("FAIL: 找不到 spreadsheet_query 段落")
    sys.exit(1)
old = m.group(0)
new_block = NEW + "@mcp.tool\ndef spreadsheet_reconcile_files"
src2 = src[:m.start()] + new_block + src[m.end():]

# summary 的 docstring 补一句（让 AI 知道它会回 header_row）
src2 = src2.replace(
    '"在调用任何计算前，先用本工具了解文件结构（有哪些 sheet、列叫什么）。"""',
    '"在调用任何计算前，先用本工具了解文件结构（有哪些 sheet、列叫什么、表头在第几行）。\\n"\n    "回传的 header_row 是自动探测值（1-based）；列名若是标题/说明文字，说明探测错了，\\n"\n    "把 header_row 显式传给 spreadsheet_query 重试。"""')

shutil.copy2(P, P + ".bak-v638")
open(P, "w", encoding="utf-8").write(src2)
print("OK: replaced", len(old), "->", len(new_block), "bytes; backup", P + ".bak-v638")
