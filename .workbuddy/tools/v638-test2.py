import sys, json, os, openpyxl
sys.path.insert(0, "/opt/hergent-erp")
from spreadsheet_query import _run_query, _load_sheets

SALES = "/opt/hermes-tenants/hergent_t1/cache/documents/doc_8a2fa2d43388_2026%E5%B9%B49%E6%9C%88%E9%94%80%E5%94%AE%E7%BB%93%E7%AE%97%E6%98%8E%E7%BB%86%E8%A1%A8.xlsx"
fails = []
def chk(n, ok, d=""):
    print(("PASS " if ok else "FAIL ") + n, d if not ok else "")
    if not ok: fails.append(n)

# 1) 交叉统计：业务员 × 客户渠道
r = _run_query(SALES, "groupby", {"by": "业务员,客户渠道", "column": "结算金额"})
chk("1 交叉统计出结果", r.get("group_count", 0) > 10, "groups=%s" % r.get("group_count"))
chk("1b 分组键是二元组形态", any(" × " in (g.get("key") or "") for g in r["groups"][:50]),
    "keys=%s" % [g["key"] for g in r["groups"][:3]])
chk("1c 保留 keys 数组", all(isinstance(g.get("keys"), list) and len(g["keys"]) == 2 for g in r["groups"][:10]))
chk("1d 按金额降序", all(r["groups"][i]["sum"] >= r["groups"][i+1]["sum"] for i in range(min(20, len(r["groups"])-1))))
chk("1e 未截断", r.get("truncated") is False, "n=%s" % r.get("group_count"))
print("  样例:", json.dumps(r["groups"][:3], ensure_ascii=False))
# 交叉表里各组合的金额之和 == 全表金额（口径闭合）
full = _run_query(SALES, "sum", {"column": "结算金额"})
cross_total = round(sum(g["sum"] for g in r["groups"]), 2)
chk("1f 交叉表金额合计=全表合计", abs(cross_total - full["sum"]) < 0.05,
    "cross=%s full=%s" % (cross_total, full["sum"]))

# 2) 旧单列调用仍然兼容（外部/前端可能按老结构读）
r2 = _run_query(SALES, "groupby", {"by": "客户渠道", "column": "结算金额"})
chk("2 单列兼容（by/column 是字符串，带 sum）", isinstance(r2["by"], str) and r2["by"] == "客户渠道"
    and isinstance(r2["column"], str) and "sum" in r2["groups"][0], json.dumps(r2["groups"][:1], ensure_ascii=False))

# 3) 多指标
r3 = _run_query(SALES, "groupby", {"by": "业务员,客户渠道", "columns": "结算金额,结算数量"})
g0 = r3["groups"][0]
chk("3 多指标一次出", set(g0["sums"].keys()) == {"结算金额", "结算数量"} and "sum" not in g0, json.dumps(g0, ensure_ascii=False)[:120])

# 4) 合成「舟谱筛选栏把表头顶到第 5 行」的文件
tmp = "/tmp/v638-head5.xlsx"
wb = openpyxl.Workbook(); ws = wb.active; ws.title = "销售流水"
ws.append(["销售流水明细表"])
ws.append(["筛选条件：2026-09-01 至 2026-09-30"])
ws.append(["客户渠道：全部"])
ws.append(["业务员：全部"])
ws.append(["业务员", "客户渠道", "客户名称", "结算金额", "结算数量"])
ws.append(["程欢欢", "校园", "东风超市", 1200.5, 10])
ws.append(["程欢欢", "社区", "佳佳便利", 800.0, 6])
ws.append(["刘小顶", "校园", "一中食堂", 2200.0, 18])
ws.append(["刘小顶", "校园", "二中食堂", 300.0, 2])
wb.save(tmp)

s = _run_query(tmp, "summary", {})
sh = s["sheets"][0]
chk("4 表头第5行能探测到", sh["header_row"] == 5 and sh["columns"][0] == "业务员", json.dumps(sh, ensure_ascii=False)[:220])
r4 = _run_query(tmp, "groupby", {"by": "业务员,客户渠道", "column": "结算金额"})
want = {"程欢欢|校园": 1200.5, "程欢欢|社区": 800.0, "刘小顶|校园": 2500.0}
got = {"|".join(g["keys"]): g["sum"] for g in r4["groups"]}
chk("4b 交叉值正确（含合并同组求和）", got == want, json.dumps(got, ensure_ascii=False))
# 4c 显式 header_row 覆盖（1-based）
r5 = _run_query(tmp, "summary", {"header_row": 5})
chk("4c 显式 header_row=5 同样正确", r5["sheets"][0]["columns"][0] == "业务员" and r5["sheets"][0]["header_row_auto"] is False,
    json.dumps(r5["sheets"][0], ensure_ascii=False)[:200])
# 4d 显式给错的行（1）应当报出标题行做列名 —— 证明"可覆盖"而不是被自动探测强改
r6 = _run_query(tmp, "summary", {"header_row": 1})
chk("4d 显式指定优先于自动探测", r6["sheets"][0]["columns"][0] == "销售流水明细表", json.dumps(r6["sheets"][0]["columns"][:2], ensure_ascii=False))
os.remove(tmp)

print("\n%s" % ("✅ ALL PASS" if not fails else "❌ FAIL: " + ", ".join(fails)))
sys.exit(1 if fails else 0)
