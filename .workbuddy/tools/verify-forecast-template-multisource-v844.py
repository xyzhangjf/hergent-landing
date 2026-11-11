#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v844 守卫：舟谱导入模板必须「跨渠道取数 + 支持品牌筛选 + 减单负数不被丢」。

背景（2026-11-11 报障）：`_fetch_submissions` 写死 `source='web'` ⇒ 模板只出
「电脑录入」那一份，小程序自报的整块缺席（期次 44 少 8127 件 / 7 张调拨单）。
这个 bug 潜伏了很久，因为主管早期会把小程序数据整单粘回电脑端，
期次 42/43 的 web 恰好等于全量，看起来「一直是对的」。

本守卫用 **AST** 判定，不靠字符串计数 —— 理由（本项目踩过的三次坑）：
  · 字符串计数会把 docstring 里的举例算进去 ⇒ 假红；
  · tokenize 抹字符串会让相邻 token 粘连 ⇒ 假绿；
  · 直接 grep 源码会扫到本文件的注释 ⇒ 自我误判。
故：只取**函数体内、非 docstring** 的字符串常量与比较表达式。

判据（每条都配反向自证，见 --selftest）：
  G1 `_fetch_submissions` 的 SQL 常量里**不得**出现 `source=` 过滤
  G2 `_fetch_submissions` 必须过滤 `status` 且排除 `__列占位__`
  G3 `_build_zhoupu_data` 必须有 `brands` 形参
  G4 `_build_zhoupu_data` 必须真的用上品牌判据（`_brand_ok`）
  G5 明细聚合层必须是 `qty == 0` 跳过、**不得**是 `qty <= 0`（否则减单负数被整块丢掉）
  G6 `_zhoupu_empty_reason` 必须能接收 `brands`（空模板时要点名品牌筛选）
  G7 HTTP 端点必须把 brands 传给**两次** build（判幂等那次 + 占号后那次）

跑法：
    python3 verify-forecast-template-multisource-v844.py            # 扫本仓 routers/forecast.py
    python3 verify-forecast-template-multisource-v844.py --dir DIR  # 扫生产真实字节（DIR 下找 routers/forecast.py 或直接给文件）
    python3 verify-forecast-template-multisource-v844.py --selftest # 正反双向自证
"""
import argparse
import ast
import os
import sys

TARGET = os.path.join("routers", "forecast.py")


class Probe:
    def __init__(self, src, label):
        self.src = src
        self.label = label
        self.tree = ast.parse(src)
        self.fails = []
        self.passes = []

    # ---------- 工具 ----------
    def fn(self, name):
        for n in ast.walk(self.tree):
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name == name:
                return n
        return None

    def body_nodes(self, node):
        """函数体节点，**剔除 docstring**（第一句 Expr(Constant str)）—— 那是唯一允许
        出现历史口径举例的地方，把它算进判据就会假红。"""
        body = list(node.body)
        if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant) \
                and isinstance(body[0].value.value, str):
            body = body[1:]
        return body

    def consts(self, node):
        """函数体内（非 docstring）的**全部字符串常量** = SQL 与文案的真实字节。"""
        out = []
        for b in self.body_nodes(node):
            for n in ast.walk(b):
                if isinstance(n, ast.Constant) and isinstance(n.value, str):
                    out.append(n.value)
        return out

    def comparisons(self, node):
        """函数体内全部比较表达式（取源码文本，便于判 `qty == 0` / `qty <= 0`）。"""
        out = []
        for b in self.body_nodes(node):
            for n in ast.walk(b):
                if isinstance(n, ast.Compare):
                    out.append(ast.get_source_segment(self.src, n) or "")
        return out

    def calls(self, node, callee):
        """函数体内对 callee 的调用，返回源码文本列表。"""
        out = []
        for b in self.body_nodes(node):
            for n in ast.walk(b):
                if isinstance(n, ast.Call):
                    f = n.func
                    nm = getattr(f, "id", None) or getattr(f, "attr", None)
                    if nm == callee:
                        out.append(ast.get_source_segment(self.src, n) or "")
        return out

    # ---------- 判据 ----------
    def check(self, gid, desc, cond, detail=""):
        (self.passes if cond else self.fails).append("%s %s" % (gid, desc))
        print(("  ✅ " if cond else "  ❌ ") + "%s %s" % (gid, desc) + (("   " + str(detail)) if detail else ""))

    def run(self):
        print("── %s ──" % self.label)

        # G1
        f1 = self.fn("_fetch_submissions")
        if f1 is None:
            self.check("G1", "找不到 `_fetch_submissions`（函数被改名？守卫需同步）", False)
            return
        consts1 = self.consts(f1)
        _src_hits = [c for c in consts1 if "source=" in c.replace(" ", "")]
        self.check("G1", "`_fetch_submissions` 的 SQL 不含 `source=` 过滤（禁止退回「只读电脑录入」）",
                   not _src_hits, _src_hits[:2])

        # G2
        _all1 = " ".join(consts1)
        self.check("G2a", "`_fetch_submissions` 过滤已撤回/驳回（`status NOT IN`）",
                   "status NOT IN" in _all1, "")
        self.check("G2b", "`_fetch_submissions` 排除 `__列占位__` 虚拟行",
                   "__列占位__" in _all1, "")

        # G3 / G4
        f2 = self.fn("_build_zhoupu_data")
        if f2 is None:
            self.check("G3", "找不到 `_build_zhoupu_data`", False)
            return
        _args = [a.arg for a in f2.args.args] + [a.arg for a in f2.args.kwonlyargs]
        self.check("G3", "`_build_zhoupu_data` 有 `brands` 形参（品牌筛选入口）",
                   "brands" in _args, _args)
        _uses = [n for n in ast.walk(f2) if isinstance(n, ast.Name) and n.id == "_brand_ok"]
        self.check("G4", "`_build_zhoupu_data` 真的用了品牌判据 `_brand_ok`",
                   len(_uses) >= 2, "命中 %d 处" % len(_uses))

        # G5
        _cmps = self.comparisons(f2)
        _le = [c for c in _cmps if "<=" in c]
        _eq = [c for c in _cmps if "==" in c]
        self.check("G5a", "明细层用 `qty == 0` 跳过（零量行）", any("qty" in c for c in _eq), _eq[:3])
        self.check("G5b", "明细层**不**用 `qty <= 0` 跳过（否则 web_adjust 负数被整块丢掉）",
                   not any("qty" in c and "<=" in c for c in _le), _le[:3])

        # G6
        f3 = self.fn("_zhoupu_empty_reason")
        _a3 = [a.arg for a in f3.args.args] if f3 else []
        self.check("G6", "`_zhoupu_empty_reason` 能接收 `brands`（空模板时点名品牌筛选）",
                   "brands" in _a3, _a3)

        # G7：端点里两次 build 都要带 brands
        _gen = self.fn("import_template_generate")
        if _gen is None:
            self.check("G7", "找不到 `import_template_generate`", False)
            return
        _builds = self.calls(_gen, "_build_zhoupu_data")
        _with_brands = [c for c in _builds if "brands=" in c]
        self.check("G7", "生成端点两次 `_build_zhoupu_data` 都传 `brands=`",
                   len(_builds) >= 2 and len(_with_brands) == len(_builds),
                   "共 %d 次，带 brands %d 次" % (len(_builds), len(_with_brands)))


def find_target(root):
    if os.path.isfile(root):
        return root
    p = os.path.join(root, TARGET)
    if os.path.isfile(p):
        return p
    return None


def run_file(path):
    with open(path, "r", encoding="utf-8") as f:
        src = f.read()
    p = Probe(src, path)
    p.run()
    return p


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()

    if a.selftest:
        here = os.path.dirname(os.path.abspath(__file__))
        new = os.path.join(here, "..", "stage7", "v844-src", "forecast.py")
        old = os.path.join(here, "..", "stage7", "v844-src", "forecast.py.prod")
        if not (os.path.isfile(old) and os.path.isfile(new)):
            print("自证需要两份样本：stage7/v844-src/forecast.py.prod（改前）与 forecast.py（改后）")
            return 2
        print("=" * 70)
        print("自证 A：改前的生产原文件（判据必须**失败**，否则守卫是假的）")
        print("=" * 70)
        po = run_file(old)
        print("  → 失败 %d 条（期望 ≥3）" % len(po.fails))
        print()
        print("=" * 70)
        print("自证 B：改后的文件（判据必须**全过**）")
        print("=" * 70)
        pn = run_file(new)
        print("  → 失败 %d 条（期望 0）" % len(pn.fails))
        print()
        ok = len(po.fails) >= 3 and len(pn.fails) == 0
        print("自证结论：%s" % ("✅ 守卫双向有效" if ok else "❌ 守卫无效（要么抓不到旧代码，要么误判新代码）"))
        return 0 if ok else 1

    t = find_target(a.dir)
    if not t:
        print("找不到 routers/forecast.py（--dir=%s）" % a.dir)
        return 2
    p = run_file(t)
    print()
    print("结果：%d 通过 / %d 失败" % (len(p.passes), len(p.fails)))
    if p.fails:
        for x in p.fails:
            print("   ❌", x)
        return 1
    print("全部通过")
    return 0


if __name__ == "__main__":
    sys.exit(main())
