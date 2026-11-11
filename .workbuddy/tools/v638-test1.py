import sys, glob, os, json
sys.path.insert(0, "/opt/hergent-erp")
from spreadsheet_query import _run_query

SALES = "/opt/hermes-tenants/hergent_t1/cache/documents/doc_8a2fa2d43388_2026%E5%B9%B49%E6%9C%88%E9%94%80%E5%94%AE%E7%BB%93%E7%AE%97%E6%98%8E%E7%BB%86%E8%A1%A8.xlsx"
PAY = "/opt/hermes-tenants/hergent_t1/cache/documents/doc_7a74528acb47_2026%E5%B9%B49%E6%9C%88%E5%B7%A5%E8%B5%84%E8%A1%A8.xlsx"

def show(tag, d, n=6):
    s = json.dumps(d, ensure_ascii=False)
    print(tag, s[:700] + ("…" if len(s) > 700 else ""))

sm = _run_query(PAY, "summary", {})
show("[工资表 summary]", sm)
cols = sm["sheets"][0]["columns"]
print("工资表 header_row =", sm["sheets"][0]["header_row"], "auto =", sm["sheets"][0]["header_row_auto"])

show("[工资表 groupby 岗位×姓名? -> 岗位/基本工资]", _run_query(PAY, "groupby", {"sheet": sm["sheets"][0]["name"], "by": "岗位", "column": "基本工资"}))

ss = _run_query(SALES, "summary", {})
print("\n[销售明细] sheets:", [(x["name"], x["rows"], x["cols"], x["header_row"]) for x in ss["sheets"]])
sc = ss["sheets"][0]["columns"]
print("列名:", sc)
