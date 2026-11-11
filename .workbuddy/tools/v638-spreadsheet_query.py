"""
spreadsheet_query.py — 上传表格全量查询（无 pandas 依赖）

从 routers/chat_attachment.py 抽取（2026-08-22, P1 MCP 解耦）：
  后端 chat_attachment 与生产 spreadsheet MCP server（/opt/hergent-mcp-spreadsheet）
  共用同一套解析/计算逻辑，避免重复实现与口径漂移。

能力：
  - _load_sheets(path)  -> {sheet_name: [ {col: val}, ... ]}   (csv / xlsx)
  - _to_float(v)        -> float|None（清洗逗号/货币符号）
  - _run_query(path, op, body) -> dict（summary/columns/sum/groupby/filter/match）
op 与 body 契约见 _run_query 注释；错误统一抛 fastapi HTTPException。

v638（2026-10-20）两个真实报障的修复：
  ① **表头不在第 1 行**（舟谱导出的标题行 + 筛选条件行把表头顶到第 5 行；工资表的
     「福宝商贸 2026年9月工资表」标题 + 口径说明行把表头顶到第 3 行）——
     旧实现一律 `rows[0]` 当表头 ⇒ 列名变成「福宝商贸 2026年9月工资表 / 列2 / 列3…」，
     列名全废、认列全对空，而 summary **看起来正常**（有列、有行数）⇒ 静默失效。
     现改为 `_detect_header_row()` 自动探测，`summary` 会回传探测到的行号；
     也可用 `header_row` 显式指定（1-based，人看的行号）。
  ② **只能单列汇总**（做不了「业务员 × 客户渠道」交叉）—— `groupby` 的 by/column
     现在都支持多列（`"业务员,客户渠道"` / 数组），一次调用出交叉表；
     结果按金额降序、最多 500 组并显式 `truncated` 标记（不静默截断成"看起来完整"）。
"""
import os

from fastapi import HTTPException

# 表头自动探测最多向下看多少行（舟谱/银行/微信导出实测都在前 6 行内）
HEADER_SCAN_ROWS = 15

# 单次 groupby 最多回多少组（交叉统计 业务员×渠道 通常 < 200，超过就是口径拉太细）
GROUP_LIMIT = 500


def _cell_str(v) -> str:
    return "" if v is None else str(v)


def _nonempty_count(row) -> int:
    if not row:
        return 0
    return sum(1 for c in row if c is not None and str(c).strip() != "")


def _detect_header_row(rows, max_scan: int = HEADER_SCAN_ROWS) -> int:
    """探测表头在第几行（0-based）。找不到可信表头就回 0。

    判据（针对真实导出实测出来的形态）：
      · 标题行 / 筛选条件行：非空单元格 1~2 个（「销售结算明细表」「筛选条件：2026-09」）
      · 表头行：非空单元格数接近整表最宽的一行，且**下一行也够宽**（说明下面是数据）

    🔴 为什么要求「下一行也够宽」：只按"非空最多"会命中**合并单元格的大标题**
      或者「合计」行；加上下采样一致性，标题/条件行（下面通常还是窄行）会被排除。

    实测样本（生产真实文件）：
      工资表      ne=[1,1,21,20,20,…] → 命中 2（「序号/姓名/岗位…」）
      销售结算明细 ne=[23,20,20,…]     → 命中 0
      采购明细     ne=[28,24,24,…]     → 命中 0
    """
    n = min(len(rows or []), max_scan)
    if n <= 0:
        return 0
    ne = [_nonempty_count(rows[i]) for i in range(n)]
    best = max(ne)
    if best < 2:
        return 0
    floor = max(2, int(best * 0.5))
    for i in range(n):
        if ne[i] < floor:
            continue
        nxt = ne[i + 1] if i + 1 < len(ne) else None
        # 下一行缺失（表头即最后一行）→ 无可判，认它
        if nxt is None or nxt >= max(2, int(ne[i] * 0.6)):
            return i
    return 0


def _split_cols(v):
    """把列名参数拆成数组：'业务员,客户渠道' / '业务员×客户渠道' / ['业务员','客户渠道']"""
    if v is None:
        return []
    if isinstance(v, (list, tuple, set)):
        items = [str(x) for x in v]
    else:
        s = str(v)
        for sep in ("，", "、", "×", "|", "+", ";", "；", "/"):
            s = s.replace(sep, ",")
        items = s.split(",")
    return [x.strip() for x in items if x.strip()]


def _build_header_row(header_row):
    """`_load_sheets` 的 header_row 语义：None=自动探测；int=0-based 指定行。"""
    if header_row is None:
        return None
    try:
        hr = int(header_row)
    except (TypeError, ValueError):
        return None
    return hr if hr >= 0 else None


def _load_sheets(path: str, header_row=None, meta: dict = None) -> dict:
    """返回 {sheet_name: [ {col: val}, ... ]}。

    header_row=None（默认）⇒ 自动探测表头行；int ⇒ 按指定行（0-based）当表头。
    meta 传入 dict 时，回填每个 sheet 的探测结果：{sheet: {"header_row": i, "auto": bool}}。
    """
    hr_fixed = _build_header_row(header_row)
    ext = os.path.splitext(path)[1].lower()
    if ext == ".csv":
        import csv
        with open(path, encoding="utf-8-sig", errors="replace", newline="") as f:
            rows = list(csv.reader(f))
        if not rows:
            return {"CSV": []}
        hr = hr_fixed if hr_fixed is not None else _detect_header_row(rows)
        hr = min(hr, len(rows) - 1)
        if meta is not None:
            meta["CSV"] = {"header_row": hr, "auto": hr_fixed is None}
        header = [_cell_str(c).strip() for c in rows[hr]]
        data = [dict(zip(header, r)) for r in rows[hr + 1:] if any(str(c).strip() for c in r)]
        return {"CSV": data}
    # 用维度无关的流式读取，避免 openpyxl read_only 轻信 <dimension> 导致只读到首行
    from xlsx_stream import stream_xlsx
    result = stream_xlsx(path)
    out = {}
    for ws_title, rows in result.items():
        if not rows:
            out[ws_title] = []
            if meta is not None:
                meta[ws_title] = {"header_row": 0, "auto": False}
            continue
        hr = hr_fixed if hr_fixed is not None else _detect_header_row(rows)
        hr = max(0, min(hr, len(rows) - 1))
        if meta is not None:
            meta[ws_title] = {"header_row": hr, "auto": hr_fixed is None}
        header = [_cell_str(c).strip() for c in (rows[hr] or [])]
        data = []
        for r in rows[hr + 1:]:
            if r is None or all(c is None for c in r):
                continue
            data.append({header[i]: ("" if i >= len(r) or r[i] is None else r[i]) for i in range(len(header))})
        out[ws_title] = data
    return out


def _load_sheets_raw(path: str) -> dict:
    """返回 {sheet_name: [[原始单元格...], ...]} —— **含表头行在内的全部行**，未按表头重键。

    为什么需要它：银行/微信/舟谱导出的表头**普遍不在第 1 行**（舟谱账户收支明细的
    表头在第 5 行，上面是标题行 + 筛选条件行）。`_load_sheets` 一律拿第 1 行当表头，
    遇到这类文件会把标题行塞进列名 ⇒ 认列/对账全部对空。故对账工作台（v527）先经
    本函数拿原始行让人选表头行，再按选定行读数据。

    🔴 读表仍只有这一处实现：csv / xlsx 两条分支与 `_load_sheets` 同源同语义
       （同一个 csv.reader / 同一个 xlsx_stream.stream_xlsx），不引入第二种解析。
    """
    ext = os.path.splitext(path)[1].lower()
    if ext == ".csv":
        import csv
        with open(path, encoding="utf-8-sig", errors="replace", newline="") as f:
            return {"CSV": list(csv.reader(f))}
    from xlsx_stream import stream_xlsx
    out = {}
    for ws_title, rows in stream_xlsx(path).items():
        out[ws_title] = [["" if c is None else c for c in (r or [])] for r in rows]
    return out


def _load_sheet_rows(path: str, sheet: str = "", header_row: int = 0, max_rows: int = 0):
    """按**指定表头行**读某 sheet：返回 (columns, rows_as_dicts, total_rows)。

    header_row 从 0 计（0 = 第 1 行，与 `_load_sheets` 既有语义兼容）。
    max_rows > 0 且数据行超限 ⇒ 抛 HTTPException。
      🔴 绝不静默截断：截断会让对账少算钱，且报告看起来"正常"（比报错危险得多）。
    """
    sheets = _load_sheets_raw(path)
    name = sheet or next(iter(sheets), "")
    raw = sheets.get(name)
    if raw is None:
        raise HTTPException(400, f"工作表「{name}」不存在（可用：{'、'.join(sheets) or '无'}）")
    total = len(raw)
    if header_row < 0 or header_row >= total:
        raise HTTPException(400, f"表头行号越界：本表共 {total} 行，表头行须在 1~{total} 之间")
    # 表头去重：重名列会让 dict 键互相覆盖（后列覆盖前列）⇒ 金额列静默丢失。
    #   第 2 次起加 #n 后缀；若后缀名本身已被占用（文件里真有「金额#2」列）则顺延，
    #   保证每列都能被单独映射、且不互相覆盖。
    counts: dict = {}
    cols: list = []
    for i, h in enumerate(raw[header_row]):
        key = ("" if h is None else str(h)).strip()
        if not key:
            key = f"列{i + 1}"
        n = counts.get(key, 0) + 1
        counts[key] = n
        if n > 1:
            cand = f"{key}#{n}"
            while cand in counts:
                n += 1
                counts[key] = n
                cand = f"{key}#{n}"
            key = cand
            counts[key] = 1
        cols.append(key)
    data = []
    for r in raw[header_row + 1:]:
        if r is None or all(c is None or str(c).strip() == "" for c in r):
            continue
        data.append({cols[i]: ("" if i >= len(r) or r[i] is None else r[i])
                     for i in range(len(cols))})
    if max_rows and len(data) > max_rows:
        raise HTTPException(
            400,
            f"数据量过大（{len(data)} 行 > 上限 {max_rows} 行）。请按月拆分文件后再对账")
    return cols, data, total


def _to_float(v):
    try:
        return float(str(v).replace(",", "").replace("￥", "").replace("¥", "").strip())
    except Exception:
        return None


def _parse_header_row_param(body: dict):
    """body.header_row：1-based 的行号（人看的行号）；0/空 = 自动探测。"""
    v = body.get("header_row")
    if v is None or v == "":
        return None
    try:
        n = int(float(str(v).strip()))
    except (TypeError, ValueError):
        return None
    return n - 1 if n >= 1 else None


def _run_query(path: str, op: str, body: dict) -> dict:
    """对整张表做计算。op 支持：
      summary — 每 sheet 名称/行数/列数/列名/表头行号（header_row 为 null 表示没指定行）
      columns — 指定 sheet 的列名
      sum     — 指定列求和（_to_float 清洗）；column 可传多列
      groupby — 按 by 列分组求 column 列和；**by / column 都可传多列**（交叉统计）
      filter  — column 含 value 的行（最多 50）
      match   — 同文件两 sheet（或跨文件 sheet_a/sheet_b）对账

    body.header_row（可选，1-based）强制指定表头行；不传则自动探测。
    错误抛 HTTPException(400)。
    """
    meta = {}
    hr = _parse_header_row_param(body)
    sheets = _load_sheets(path, hr, meta)

    def _sheet_meta(name):
        m = meta.get(name) or {}
        i = m.get("header_row", 0)
        return {"header_row": i + 1, "header_row_auto": bool(m.get("auto", False))}

    if op == "summary":
        out = []
        for n, d in sheets.items():
            item = {"name": n, "rows": len(d), "cols": len(d[0]) if d else 0,
                    "columns": list(d[0].keys()) if d else []}
            item.update(_sheet_meta(n))
            out.append(item)
        return {"sheets": out,
                "note": "header_row 是自动探测到的表头行（1-based，人看的行号）；"
                        "若列名明显是标题/说明文字，请用 header_row 参数显式指定再查。"}
    sheet = body.get("sheet") or next(iter(sheets), "")
    data = sheets.get(sheet)
    if data is None:
        raise HTTPException(400, f"找不到工作表 {sheet}")
    if op == "columns":
        return {"sheet": sheet, "columns": list(data[0].keys()) if data else [], **_sheet_meta(sheet)}
    if op == "sum":
        cols = _split_cols(body.get("columns") or body.get("column"))
        if not cols:
            raise HTTPException(400, "sum 需要 column（列名）")
        totals = {c: 0.0 for c in cols}
        cnt = 0
        for r in data:
            hit = False
            for c in cols:
                fv = _to_float(r.get(c))
                if fv is not None:
                    totals[c] += fv
                    hit = True
            if hit:
                cnt += 1
        res = {"sheet": sheet, "column": cols[0] if len(cols) == 1 else cols,
               "count": cnt, "sums": {c: round(v, 2) for c, v in totals.items()}}
        if len(cols) == 1:
            res["sum"] = round(totals[cols[0]], 2)
        res.update(_sheet_meta(sheet))
        return res
    if op == "groupby":
        # 🔴 v638：交叉统计的唯一实现。by 多列 = 交叉；column 多列 = 多指标。
        bys = _split_cols(body.get("bys") or body.get("by"))
        cols = _split_cols(body.get("columns") or body.get("column"))
        if not bys:
            raise HTTPException(400, "groupby 需要 by（分组列；交叉统计传多列，如 \"业务员,客户渠道\"）")
        if not cols:
            raise HTTPException(400, "groupby 需要 column（要汇总的数值列）")
        agg = {}
        for r in data:
            vals = {}
            for c in cols:
                fv = _to_float(r.get(c))
                if fv is not None:
                    vals[c] = fv
            if not vals:
                continue
            k = tuple(_cell_str(r.get(b)).strip() for b in bys)
            e = agg.get(k)
            if e is None:
                e = {"count": 0, "sums": {c: 0.0 for c in cols}}
                agg[k] = e
            e["count"] += 1
            for c, v in vals.items():
                e["sums"][c] += v
        groups = []
        for k, e in agg.items():
            item = {"key": " × ".join(k) if len(k) > 1 else (k[0] if k else ""),
                    "count": e["count"],
                    "sums": {c: round(v, 2) for c, v in e["sums"].items()}}
            if len(k) > 1:
                item["keys"] = list(k)
            if len(cols) == 1:
                item["sum"] = round(e["sums"][cols[0]], 2)
            groups.append(item)
        groups.sort(key=lambda x: -sum(x["sums"].values()))
        total_groups = len(groups)
        return {"sheet": sheet,
                "by": bys[0] if len(bys) == 1 else bys,
                "column": cols[0] if len(cols) == 1 else cols,
                "group_count": total_groups,
                "groups": groups[:GROUP_LIMIT],
                "truncated": total_groups > GROUP_LIMIT,
                **_sheet_meta(sheet)}
    if op == "filter":
        col = str(body.get("column", ""))
        val = str(body.get("value", ""))
        out = [r for r in data if val in _cell_str(r.get(col, ""))][:50]
        res = {"sheet": sheet, "column": col, "value": val, "matched": len(out), "rows": out}
        res.update(_sheet_meta(sheet))
        return res
    if op == "match":
        sa = body.get("sheet_a", sheet); sb = body.get("sheet_b", "")
        key = body.get("key", ""); amt = body.get("amount", "")
        da = sheets.get(sa); db_table = sheets.get(sb)
        if da is None or db_table is None:
            raise HTTPException(400, "match 需要 sheet_a / sheet_b 两个表")
        # 🔴 这里**不再**维护第二份键对账实现。
        #    本块此前与 `recon_engine.reconcile_by_key` 各写一份（口径相同、
        #    代码两份 ⇒ 必然漂移；两份 docstring 还都声称「已收拢」，其实没收到）。
        #    现统一委托过去：外层 4 个键 + 内层 6 个结果键**逐字不变**，
        #    另多回一组覆盖率字段（rows_*_total / skipped_no_key_* / common_keys /
        #    vacuous / warning）—— 用于识别「两侧都没有共同单号 ⇒ 什么都没比出来」
        #    这种**看起来像「完全一致」的空报告**。
        from recon_engine import reconcile_by_key
        out = reconcile_by_key(da, db_table, key, amt)
        return {"sheet_a": sa, "sheet_b": sb, "key": key, "amount": amt, **out}
    raise HTTPException(400, f"不支持的操作 {op}")
