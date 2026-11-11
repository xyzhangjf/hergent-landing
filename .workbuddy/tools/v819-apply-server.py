#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v819 之 server.py：补回 11-07 部署时被整体覆盖掉的员工档案写端能力。

11-07 那次部署换了 6 个文件，其中 `server.py` 与 `erp_db.py` 是**整体覆盖**。
比对生产备份 `/tmp/hergent-bak-20261107/server.py`（11-07 部署前的生产真身）发现，
覆盖后丢了以下两块（前端已在用、库表已有列，只差写端放行）：

  1. `POST /api/employees` 与 `PUT /api/employees/{eid}` 的 `allowed` 白名单缺 8 列
     ⇒ 合同 / 绩效字段**前端能填、保存静默丢弃**（库里有列，值永远不进）。
  2. `PUT` 的 `_clearable` 白名单（v706 + v737）
     ⇒ 界面上能删空的输入框（岗位 / 工号 / 入职日 / 身份证 / 开户行 / 账号 / 社保城市 /
        合同 7 列）删空后不落库，提示"保存成功"但旧值还在。
        老板原话：「柏万红是导购，档案里写的是老板，删掉保存后又变回老板」。

只补这两块，不动 11-07 新增的状态机收口（那是改进，保留）。

用法：python3 v819-apply-server.py [--apply]
"""
import os
import sys

SRC = os.path.join(os.path.dirname(__file__), "..", "stage4", "v819-src", "server.py")

ALLOWED_8 = (
    "'contract_no','contract_type','contract_sign_date','contract_start','contract_end',"
    "'perf_period','perf_level','perf_score'"
)

CLEARABLE_BLOCK = (
    "    # v706（2026-11-01）：合同 / 绩效里这 7 个**文本**列允许被清空（传 '' 即清空）。\n"
    "    #   为什么必须单列白名单：下面那句 `d[k] != ''` 把空串一律当作\"没传\" —— 对既有字段\n"
    "    #   这是**对的**（多数调用方只传要改的键，传 '' 的本意就是\"别动\"）。但合同一到期，\n"
    "    #   老板要在弹窗里把「合同编号 / 到期日」清空，他发出的正是空串 ⇒ 被当成\"没传\" ⇒\n"
    "    #   界面提示保存成功、库里旧值还在（典型静默失效）。\n"
    "    #   🔴 只放开本次新增的这 7 列，既有字段语义一个不动（`warehouse_id` 仍走它自己的\n"
    "    #      传 0 清空口径，见下）。\n"
    "    #   🔴 v737（2026-11-03）：把**基本信息区**的 7 个自由文本列也放进来。老板实测：\n"
    "    #      「柏万红是导购，档案里岗位写的是老板，删掉保存后又变回老板」。\n"
    "    #      这是 v706 那条注释的**同族第二次踩**：当时只放开了合同/绩效 7 列，\n"
    "    #      而「岗位 / 工号 / 入职日期 / 身份证 / 开户行 / 银行账号 / 社保城市」在界面上\n"
    "    #      同样是**用户能删空的输入框**，删空后走的是完全一样的静默失效路径。\n"
    "    #      ⇒ 判据不是\"新加的列\"才要放开，而是**界面上能清空的列**一律要放开：\n"
    "    #        用户能删掉它，就必须能落库，否则\"保存成功\"是假的。\n"
    "    #      ⚠️ 放开空串的代价已核过：全仓 `PUT /api/employees/*` 的调用方只有本页与\n"
    "    #        tools/ 下两个探针脚本（只传 `warehouse_id`），没有\"传空串表示别动\"的调用方。\n"
    "    _clearable = {'contract_no','contract_type','contract_sign_date','contract_start',\n"
    "                  'contract_end','perf_period','perf_level',\n"
    "                  'employee_no','position','hire_date','id_card','bank_name',\n"
    "                  'bank_account','social_insurance_city'}\n"
)

ITEMS = [
    (
        "POST allowed +8 列",
        '    if not name:\n'
        '        raise HTTPException(400, "员工姓名必填")\n'
        "    allowed = ['employee_no','department_id','position','hire_date','id_card','bank_name',"
        "'bank_account','social_insurance_city','social_insurance_base','housing_fund_base',"
        "'salary_structure','warehouse_id']\n",
        '    if not name:\n'
        '        raise HTTPException(400, "员工姓名必填")\n'
        "    allowed = ['employee_no','department_id','position','hire_date','id_card','bank_name',"
        "'bank_account','social_insurance_city','social_insurance_base','housing_fund_base',"
        "'salary_structure','warehouse_id'," + ALLOWED_8 + "]\n",
    ),
    (
        "PUT allowed +8 列",
        '        raise HTTPException(404, "员工不存在")\n'
        "    allowed = ['employee_no','department_id','position','hire_date','id_card','bank_name',"
        "'bank_account','social_insurance_city','social_insurance_base','housing_fund_base',"
        "'salary_structure','warehouse_id']\n",
        '        raise HTTPException(404, "员工不存在")\n'
        "    allowed = ['employee_no','department_id','position','hire_date','id_card','bank_name',"
        "'bank_account','social_insurance_city','social_insurance_base','housing_fund_base',"
        "'salary_structure','warehouse_id'," + ALLOWED_8 + "]\n",
    ),
    (
        "PUT _clearable + 条件放开空串",
        "    for k in allowed:\n"
        "        if k in d and d[k] is not None and d[k] != '':\n"
        "            v = d[k]\n"
        "            # v294：`warehouse_id` 允许被**清空**（传 0 = 取消个人仓绑定）。\n",
        CLEARABLE_BLOCK +
        "    for k in allowed:\n"
        "        if k in d and d[k] is not None and (d[k] != '' or k in _clearable):\n"
        "            v = d[k]\n"
        "            # v294：`warehouse_id` 允许被**清空**（传 0 = 取消个人仓绑定）。\n",
    ),
]


def main():
    apply = "--apply" in sys.argv
    path = os.path.abspath(SRC)
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()
    total = text.count("\n")

    print("目标：%s" % path)
    print("模式：%s" % ("APPLY" if apply else "DRY-RUN"))
    print("-" * 70)

    bad = []
    for label, old, new in ITEMS:
        cnt = text.count(old)
        if cnt != 1:
            bad.append((label, cnt))
            print("  ✗ %-30s 命中 %d 次（要求 1）" % (label, cnt))
            continue
        text = text.replace(old, new, 1)
        print("  ✓ %-30s +%d 行" % (label, new.count("\n") - old.count("\n")))

    print("-" * 70)
    if bad:
        print("❌ %d 项锚点异常，未写入。" % len(bad))
        return 1
    if apply:
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
        print("✅ 已写入。行数 %d → %d" % (total, text.count("\n")))
    else:
        print("ℹ️  dry-run：%d/%d 锚点唯一命中，未写入。" % (len(ITEMS), len(ITEMS)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
