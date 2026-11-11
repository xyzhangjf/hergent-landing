#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v819 之 server.py 逻辑验证：从**真实源码**用 AST 取字面量，再跑一遍过滤逻辑。

不靠"读代码觉得对"，而是：
  ① AST 解析出两个 employee endpoint 的 `allowed` 列表与 PUT 的 `_clearable` 集合；
  ② 用这两个真集合复现 server.py 的过滤语义（`d[k] != '' or k in _clearable`）；
  ③ 断言「界面能删空的列」真的能落库、「不该被清空的列」仍然被忽略。

反向自证：把 _clearable 置空再跑一遍，断言「清空场景」必须失败 —— 证明断言确实在测这件事。
"""
import ast
import os
import sys

PASS, FAIL = [], []


def ok(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print("  %s %s%s" % ("PASS" if cond else "FAIL", name, ("  ← %s" % detail) if detail else ""))


HR_8 = {"contract_no", "contract_type", "contract_sign_date", "contract_start",
        "contract_end", "perf_period", "perf_level", "perf_score"}

# `_clearable` 只放**文本**列：perf_score 是 REAL（数字），传空串的语义与文本清空不同，
# v706 的口径明确只放开 7 列。断言必须按这个真实口径写，否则是测试写错而不是代码错。
HR_CLEARABLE = HR_8 - {"perf_score"}


def find_endpoints(tree):
    """返回 [(funcname, allowed_list, clearable_set_or_None)]"""
    out = []
    for node in ast.walk(tree):
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        if node.name not in ("employee_create_endpoint", "employee_update_endpoint"):
            continue
        allowed, clearable = None, None
        for sub in ast.walk(node):
            if isinstance(sub, ast.Assign):
                for t in sub.targets:
                    if isinstance(t, ast.Name) and t.id == "allowed":
                        try:
                            allowed = ast.literal_eval(sub.value)
                        except Exception:
                            pass
                    if isinstance(t, ast.Name) and t.id == "_clearable":
                        try:
                            clearable = set(ast.literal_eval(sub.value))
                        except Exception:
                            pass
        out.append((node.name, allowed, clearable))
    return out


def simulate(allowed, clearable, payload):
    """复现 server.py PUT 分支的过滤语义，返回真正会落库的键。"""
    clearable = clearable or set()
    sets = []
    for k in allowed:
        if k in payload and payload[k] is not None and (payload[k] != "" or k in clearable):
            sets.append(k)
    return sets


def main():
    src = os.path.join(os.path.dirname(__file__), "..", "stage4", "v819-src", "server.py")
    with open(os.path.abspath(src), "r", encoding="utf-8") as f:
        code = f.read()
    tree = ast.parse(code)

    eps = find_endpoints(tree)
    print("\n[A] 两个写端点都被找到，且 allowed 含 8 键")
    ok("A1 找到 2 个端点", len(eps) == 2, [e[0] for e in eps])
    for name, allowed, _ in eps:
        ok("A2 %s allowed 含 8 键" % name,
           allowed is not None and HR_8 <= set(allowed),
           "缺 %s" % sorted(HR_8 - set(allowed or [])) if allowed else "未解析到 allowed")

    put = [e for e in eps if e[0] == "employee_update_endpoint"]
    clearable = put[0][2] if put else None
    allowed_put = put[0][1] if put else []

    print("\n[B] _clearable 覆盖面（界面能删空的列必须能落库）")
    ok("B1 _clearable 存在", clearable is not None, "None 表示没补" if clearable is None else "")
    want_clear = {"position", "employee_no", "hire_date", "id_card", "bank_name",
                  "bank_account", "social_insurance_city"} | HR_8
    if clearable:
        ok("B2 基本信息 7 列可清空", {"position", "employee_no", "hire_date", "id_card",
                                "bank_name", "bank_account", "social_insurance_city"} <= clearable)
        ok("B3 合同/绩效 7 个文本列可清空（perf_score 是数字列，不放开）", HR_CLEARABLE <= clearable)
        ok("B4 不该放开的列没被误放", "salary_structure" not in clearable and "department_id" not in clearable,
           sorted(clearable))

    print("\n[C] 语义模拟：清空能落库、其余仍按原口径")
    if clearable is not None:
        s = simulate(allowed_put, clearable, {"position": "", "name": "张三"})
        ok("C1 岗位删空 → 落库（老板报的 bug 修好）", "position" in s, s)
        s = simulate(allowed_put, clearable, {"contract_end": ""})
        ok("C2 合同到期日删空 → 落库", "contract_end" in s, s)
        s = simulate(allowed_put, clearable, {"salary_structure": ""})
        ok("C3 薪资结构传空串 → 仍不落库（原有语义不变）", "salary_structure" not in s, s)
        s = simulate(allowed_put, clearable, {"perf_score": 85, "contract_no": "HT-001"})
        ok("C4 正常赋值照常落库", {"perf_score", "contract_no"} <= set(s), s)
    else:
        ok("C1 岗位删空 → 落库（老板报的 bug 修好）", False, "无 _clearable")
        ok("C2 合同到期日删空 → 落库", False)
        ok("C3 薪资结构传空串 → 仍不落库（原有语义不变）", True, "无 _clearable，原本就不放开")
        ok("C4 正常赋值照常落库", bool(simulate(allowed_put, None, {"perf_score": 85})))

    print("\n[D] 反向自证：把 _clearable 置空，C1/C2 必须失败")
    if clearable is not None:
        s = simulate(allowed_put, set(), {"position": ""})
        ok("D1 无 _clearable 时岗位删空不落库（证明 C1 测的是这件事）", "position" not in s, s)
        s = simulate(allowed_put, set(), {"contract_end": ""})
        ok("D2 无 _clearable 时合同到期日删空不落库", "contract_end" not in s, s)

    print("\n结果：%d PASS / %d FAIL" % (len(PASS), len(FAIL)))
    if FAIL:
        print("FAIL 项：%s" % FAIL)
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
