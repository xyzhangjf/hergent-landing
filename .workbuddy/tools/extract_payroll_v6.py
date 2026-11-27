# -*- coding: utf-8 -*-
"""从工资表 v6 提取 9 月全量数据 -> 结构化 JSON（导入源 + 前端兜底）。
只读 Excel，不改原表。口径以老板 2026-11-17 改版后的表为准。
"""
import json, openpyxl, os

SRC = "/Users/zhangjunfeng/Documents/证照/福宝商贸-2026年9月工资表-v6.xlsx"
OUT = "/Users/zhangjunfeng/Documents/laozhangai-product/docs/design-review/2026-11-17-算工资模块优化方案/data/payroll-2026-09.json"

wb = openpyxl.load_workbook(SRC, data_only=True)

def num(v):
    if isinstance(v, (int, float)):
        return round(float(v), 4)
    return 0.0

def s(v):
    return str(v).strip() if v not in (None, "") else ""

# ---- 第一张表：主表 23 列 ----
ws = wb["一、工资表"]
HEAD = {  # 字段名 -> 列号(1-based)，改版后 23 列
    "seq":1,"name":2,"role":3,"base":4,"attend":5,"seniority":6,"perf":7,
    "sale_bonus":8,"proc_bonus":9,"tel":10,"sale_comm":11,"item_comm":12,
    "other":13,"deduct":14,"co_si_in":15,"co_mi_in":16,"income_total":17,
    "si_self":18,"mi_self":19,"co_si_back":20,"co_mi_back":21,"cash":22,"note":23,
}
employees = []
for r in range(4, ws.max_row + 1):
    seq = ws.cell(r, 1).value
    name = s(ws.cell(r, 2).value)
    if not isinstance(seq, (int, float)) or not name:
        continue  # 跳过临促(待填)/赵艳代管/合计/说明行，后面单独处理
    e = {k: (s(ws.cell(r, c).value) if k in ("name","role","note") and isinstance(ws.cell(r,c).value,str)
             else num(ws.cell(r, c).value)) for k, c in HEAD.items()}
    employees.append(e)

# 应发 = 收入合计 - 公司承担(进收入合计的两列)
for e in employees:
    e["gross"] = round(e["income_total"] - e["co_si_in"] - e["co_mi_in"], 2)

# 合计行(29)
total = {}
for k, c in HEAD.items():
    if k in ("seq","name","role","note"):
        continue
    total[k] = num(ws.cell(29, c).value)
total["gross"] = round(total["income_total"] - total["co_si_in"] - total["co_mi_in"], 2)

# ---- 第二张表：业务员提成与货损 ----
ws2 = wb["二、业务员提成与货损"]
h2 = {s(ws2.cell(3,c).value).replace("\n",""): c for c in range(1, ws2.max_column+1)}
def col2(key):
    for k,c in h2.items():
        if key in k: return c
    return None
sales_detail = []
for r in range(4, 12):
    nm = s(ws2.cell(r,1).value)
    if not nm or nm == "合计": continue
    sales_detail.append({
        "name": nm,
        " transfer_in": num(ws2.cell(r,2).value),
        "to_expiry_wh": num(ws2.cell(r,3).value),
        "expiry_sales": num(ws2.cell(r,4).value),
        "net_loss": num(ws2.cell(r,5).value),
        "loss_rate": num(ws2.cell(r,6).value),
        "net_sales": num(ws2.cell(r,7).value),
        "r8_sales": num(ws2.cell(r,8).value),
        "r8_ratio": num(ws2.cell(r,9).value),
        "loss_target": num(ws2.cell(r,10).value),
        "loss_factor": num(ws2.cell(r,11).value),
        "comm_before_loss": num(ws2.cell(r,12).value),
        "comm_after_loss": num(ws2.cell(r,13).value),
        "target_rate": num(ws2.cell(r,14).value),
        "vs_v4": num(ws2.cell(r,15).value),
    })

# ---- 第三张表：导购提成 ----
ws3 = wb["三、导购提成"]
guides = []
for r in range(4, 9):
    nm = s(ws3.cell(r,1).value)
    if not nm or nm == "合计": continue
    guides.append({
        "name": nm, "stores": s(ws3.cell(r,2).value),
        "net_sales_2": num(ws3.cell(r,3).value), "comm_2": num(ws3.cell(r,4).value),
        "haitemai_net": num(ws3.cell(r,5).value), "haitemai_after": num(ws3.cell(r,6).value),
        "haitemai_comm": num(ws3.cell(r,7).value), "sale_comm_total": num(ws3.cell(r,8).value),
        "item_comm": num(ws3.cell(r,9).value), "comm_total": num(ws3.cell(r,10).value),
        "note": s(ws3.cell(r,11).value),
    })

# ---- 第四张表：单品提成明细 ----
ws4 = wb["四、单品提成明细"]
stores4 = [s(ws4.cell(3,c).value) for c in range(3,11)]
items = []
for r in range(4, 14):
    nm = s(ws4.cell(r,1).value)
    if not nm or nm == "合计": continue
    items.append({
        "product": nm, "price": num(ws4.cell(r,2).value),
        "qty": [num(ws4.cell(r,c).value) for c in range(3,11)],
        "amount": num(ws4.cell(r,11).value),
    })

# ---- 第五张表：口径与待确认 ----
ws5 = wb["五、口径与待确认"]
calibers = []
for r in range(4, ws5.max_row+1):
    item = s(ws5.cell(r,1).value)
    if not item: continue
    calibers.append({"item": item, "rule": s(ws5.cell(r,2).value), "pending": s(ws5.cell(r,3).value)})

# ---- 第六张表：企微工资条 ----
ws6 = wb["六、工资条明细(上传企微用)"]
slips = []
for r in range(4, ws6.max_row+1):
    nm = s(ws6.cell(r,1).value)
    if not nm or nm == "合计" or nm.startswith("注"): continue
    slips.append({
        "name": nm, "base": num(ws6.cell(r,2).value), "seniority": num(ws6.cell(r,3).value),
        "perf": num(ws6.cell(r,4).value), "sale_bonus": num(ws6.cell(r,5).value),
        "proc_bonus": num(ws6.cell(r,6).value), "tel": num(ws6.cell(r,7).value),
        "sale_comm": num(ws6.cell(r,8).value), "item_comm": num(ws6.cell(r,9).value),
        "other": num(ws6.cell(r,10).value), "deduct": num(ws6.cell(r,11).value),
        "si_self": num(ws6.cell(r,12).value), "mi_self": num(ws6.cell(r,13).value),
        "cash": num(ws6.cell(r,14).value), "income_total": num(ws6.cell(r,15).value),
    })
slip_total = {"base": num(ws6.cell(28,2).value), "cash": num(ws6.cell(28,14).value),
              "income_total": num(ws6.cell(28,15).value)}

# 临促(待填) + 赵艳代管：主表序号为空的两条
extras = []
for r in (27, 28):
    nm = s(ws.cell(r,2).value)
    inc = num(ws.cell(r,17).value)
    cash = num(ws.cell(r,22).value)
    # 临促/代管无社保，应发=收入合计=现金收入
    extras.append({"name": nm, "role": s(ws.cell(r,3).value),
                   "income_total": inc, "cash": cash, "gross": inc,
                   "base": 0, "seniority": 0, "perf": 0, "sale_bonus": 0,
                   "proc_bonus": 0, "tel": 0, "sale_comm": inc, "item_comm": 0,
                   "other": 0, "deduct": 0, "co_si_in": 0, "co_mi_in": 0,
                   "co_si_back": 0, "co_mi_back": 0, "si_self": 0, "mi_self": 0})

data = {
    "month": "2026-09",
    "source": "福宝商贸-2026年9月工资表-v6.xlsx",
    "caliber_note": "收入合计=应发+公司承担社保医保(一词两用:公司用工成本/员工挣到的全部); 现金收入=收入合计-社保个人-医保个人-公司承担社保-公司承担医保",
    "summary": {
        "headcount": len(employees) + len(extras), "gross": total["gross"],
        "cash": total["cash"], "income_total": total["income_total"],
        "avg_cash": round(total["cash"] / (len(employees) + len(extras)), 2),
        "si_self": total["si_self"], "mi_self": total["mi_self"],
        "co_si": total["co_si_in"], "co_mi": total["co_mi_in"],
        "slip_headcount": len(slips), "slip_cash": slip_total["cash"],
        "slip_income_total": slip_total["income_total"],
        "temp_labor_gap": round(total["cash"] - slip_total["cash"], 2),
    },
    "employees": employees, "extras": extras,
    "sales_detail": sales_detail, "guides": guides, "items": items,
    "calibers": calibers, "slips": slips,
}

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)

print("WROTE", OUT)
print("主表员工", len(employees), "| 企微工资条", len(slips), "| 业务员", len(sales_detail),
      "| 导购", len(guides), "| 单品", len(items), "| 口径", len(calibers))
print("合计: 应发", total["gross"], "现金收入", total["cash"], "收入合计", total["income_total"])
print("企微: 现金", slip_total["cash"], "收入合计", slip_total["income_total"], "临促差额", data["summary"]["temp_labor_gap"])
