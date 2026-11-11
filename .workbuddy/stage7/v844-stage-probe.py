#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v844 staging 全链路探针：舟谱模板「跨渠道取数」+「品牌筛选」+「减单负数」。
2026-11-11。

跑法（在 /tmp/v844-stage 下，用 staging 代码 + staging 库副本）：
    cd /tmp/v844-stage && set -a && . /opt/hergent-erp/.env && set +a \
      && runuser -u hergent --preserve-environment -- python3 v844-stage-probe.py

为什么必须跑真身函数而不是「读一遍代码觉得对」：
  · 取数口径（_fetch_submissions）与聚合/单位换算（_build_zhoupu_data）是**两层**，
    只改前者不验证后者，会得到「行数对了但量不对」（比少行更难发现）；
  · 「负数是减单」这个判断只有跑真库才知道 —— 期次 45 有 9 行 web_adjust 共 −717，
    原实现 `qty <= 0: continue` 会把它们整块丢掉，行数看不出任何异常；
  · 品牌筛选是新参数，必须证明「不传 / 传空数组 / 传全品牌」三种情形**逐字节一致**，
    否则老前端（不传该键）会被静默改行为。

设计纪律：
  · 每条「放行」断言都配一条**反向断言**（D 组）—— 只证明「现在对了」不足以说明
    这个断言能失败；反向样本必须由同一份代码路径产生。
  · 数字全部先打印事实再断言，失败时能直接看出「差多少、差在哪」。
"""
import os
import sys
import collections

STAGE = "/tmp/v844-stage"
os.environ["ERP_DB_PATH"] = os.path.join(STAGE, "erp.db")
sys.path.insert(0, STAGE)

import sqlite3                                              # noqa: E402
import db.connection as dbc                                 # noqa: E402
dbc.set_tenant_context(1)                                   # tenant_1
import routers.forecast as F                                # noqa: E402

P44 = ("2026-11-07", "2026-11-08")   # 期次 44：小程序自报 10 家 / web 只补了 4 家
P45 = ("2026-11-09", "2026-11-10")   # 期次 45：v843 差额口径（web + web_adjust）

OK, FAIL = [], []


def check(name, cond, detail=""):
    (OK if cond else FAIL).append(name)
    print(("  ✅ " if cond else "  ❌ ") + name + (("   " + str(detail)) if detail else ""))


def build(win, brands=None):
    return F._build_zhoupu_data(win[0], win[1], brands=brands)


def docs_of(rows, name_idx=2, qty_idx=15):
    """按源单据号分组 → {单号: {name, qty, n}}。"""
    out = collections.OrderedDict()
    for r in rows:
        d = out.setdefault(r[0], {"name": r[name_idx], "q": 0, "n": 0})
        d["q"] += r[qty_idx] or 0
        d["n"] += 1
    return out


def _norm(n):
    """调拨行的「调入仓」列是 `别名+仓`（如「刘善涛仓」），归一回报单别名。"""
    n = str(n or "").strip()
    return n[:-1] if n.endswith("仓") else n


def doc_by_name(rows, name_idx=2, qty_idx=15):
    """按报单对象名分组（单号在批量生成时会变，名字才稳定）。"""
    out = {}
    for r in rows:
        d = out.setdefault(_norm(r[name_idx]), {"q": 0, "n": 0})
        d["q"] += r[qty_idx] or 0
        d["n"] += 1
    return out


def db_qty(win, store, source=None):
    """库里该门店该窗口的合计（真身数据，用来和模板对账）。"""
    con = sqlite3.connect(os.path.join(STAGE, "erp.db"))
    try:
        sql = ("SELECT COALESCE(SUM(total_qty),0) q FROM forecast_submissions "
               "WHERE order_date>=? AND order_date<=? AND store_name=? "
               "AND status NOT IN ('rejected','recalled')")
        args = [win[0], win[1], store]
        if source:
            sql += " AND source=?"
            args.append(source)
        return con.execute(sql, args).fetchone()[0] or 0
    finally:
        con.close()


# ══════════════════════════════════════════════════════════════════════
print("=" * 74)
print("A 组：跨渠道取数（期次 44 —— 用户报障的那一期）")
print("=" * 74)
zt44, db44, w44 = build(P44)
zt44_name = doc_by_name(zt44, 2, 15)
db44_name = doc_by_name(db44, 2, 10)
tot44 = sum(d["q"] for d in zt44_name.values()) + sum(d["q"] for d in db44_name.values())

print("  自提单 %d 张 / 调拨单 %d 张 / 总件数 %.0f" % (
    len(docs_of(zt44, 2, 15)), len(docs_of(db44, 1, 10)), tot44))
print("  调拨对象：%s" % "、".join(db44_name.keys()))
print("  自提对象：%s" % "、".join(zt44_name.keys()))

# 期次 44 的「本人仓」共 8 个；刘小顶 mini/web 都是 0（真的没报），其余 7 个必须都出单。
SELF_WH_44 = ["刘善涛", "刘小顶", "刘正宝", "周运潘", "毛辉", "王琴", "田顺达", "程欢欢"]
_missing = [a for a in SELF_WH_44 if a not in db44_name and db_qty(P44, a) > 0]
check("A1 期次44：8 个本人仓里「有量却没出调拨单」= 0", _missing == [], _missing)
check("A2 期次44：调拨单 7 张（唯一没出的是零报单的刘小顶）",
      len(docs_of(db44, 1, 10)) == 7, len(docs_of(db44, 1, 10)))

# 总量 = 小程序 8127 + web 1714 = 9841（web 与 mini 门店互斥，相加不该有重复）
_uni = db_qty(P44, "", None)
check("A3 期次44：总件数 = 9841（mini 8127 + web 1714）", int(tot44) == 9841, "实际 %d" % tot44)

# 逐对象对账：模板量必须 = 库里该对象三源合计（这是本次修的核心等式）
_bad = []
for _a in SELF_WH_44 + list(zt44_name.keys()):
    _want = db_qty(P44, _a)
    _got = (db44_name.get(_a, {}).get("q") or 0) + (zt44_name.get(_a, {}).get("q") or 0)
    if _want > 0 and abs(_got - _want) > 0.5:
        _bad.append((_a, _want, _got))
check("A4 期次44：每个报单对象「模板量 = 库里三源合计」", _bad == [], _bad)

print()
print("=" * 74)
print("B 组：减单负数（期次 45 —— v843 写的是差额，web_adjust 全为负）")
print("=" * 74)
zt45, db45, w45 = build(P45)
db45_name = doc_by_name(db45, 2, 10)
zt45_name = doc_by_name(zt45, 2, 15)
for _a in ("刘善涛", "周运潘", "程欢欢", "田顺达", "毛辉", "刘正宝", "刘小顶", "王琴"):
    _mn = db_qty(P45, _a, "mini")
    _wb = db_qty(P45, _a, "web")
    _aj = db_qty(P45, _a, "web_adjust")
    _got = (db45_name.get(_a, {}).get("q") or 0) + (zt45_name.get(_a, {}).get("q") or 0)
    print("   %-6s mini=%6.0f web=%5.0f adjust=%6.0f  期望=%6.0f  模板=%6.0f  %s"
          % (_a, _mn, _wb, _aj, _mn + _wb + _aj, _got,
             "✅" if abs(_got - (_mn + _wb + _aj)) < 0.5 else "❌"))

_bad45 = []
for _a in ("刘善涛", "周运潘", "程欢欢", "田顺达", "毛辉", "刘正宝", "刘小顶", "王琴"):
    _exp = db_qty(P45, _a, "mini") + db_qty(P45, _a, "web") + db_qty(P45, _a, "web_adjust")
    _got = (db45_name.get(_a, {}).get("q") or 0) + (zt45_name.get(_a, {}).get("q") or 0)
    if abs(_got - _exp) > 0.5:
        _bad45.append((_a, _exp, _got))
check("B1 期次45：8 个本人仓「模板量 = mini + web + web_adjust」", _bad45 == [], _bad45)
check("B2 期次45：刘善涛 = 1512（1470 + 142 − 100，负差额真的减掉了）",
      abs((db45_name.get("刘善涛", {}).get("q") or 0) + (zt45_name.get("刘善涛", {}).get("q") or 0) - 1512) < 0.5,
      (db45_name.get("刘善涛", {}).get("q"), zt45_name.get("刘善涛", {}).get("q")))

# 模板里绝不能出现非正数量（舟谱会拒收；也说明聚合后剔除生效）
_neg = [r for r in zt45 if (r[15] or 0) <= 0] + [r for r in db45 if (r[10] or 0) <= 0]
check("B3 期次45：模板里没有 <= 0 的数量行", _neg == [], len(_neg))

print()
print("=" * 74)
print("C 组：脏数据过滤（占位行 / 已撤回）")
print("=" * 74)
_all_rows = zt44 + db44 + zt45 + db45
_placeholder = [r for r in _all_rows if "__列占位__" in str(r)]
check("C1 模板里没有 `__列占位__` 虚拟行", _placeholder == [], len(_placeholder))
# 生产唯一一条 recalled 是 2026-09-20 唐成（小程序 210 件），窗口外 —— 用一个包含它的窗口反证
zt_rc, db_rc, w_rc = build(("2026-09-20", "2026-09-20"))
_has_rec = any("唐成" in str(r) for r in zt_rc + db_rc)
check("C2 已撤回（recalled）的报单不进模板（2026-09-20 唐成 210 件）", not _has_rec,
      "自提 %d 行 / 调拨 %d 行" % (len(zt_rc), len(db_rc)))

print()
print("=" * 74)
print("D 组：品牌筛选")
print("=" * 74)
zt_all, db_all, w_all = build(P44)
n_all = len(zt_all) + len(db_all)
zt_xw, db_xw, w_xw = build(P44, brands=["新希望"])
n_xw = len(zt_xw) + len(db_xw)

con = sqlite3.connect(os.path.join(STAGE, "erp.db"))
con.row_factory = sqlite3.Row
bc2brand = {str(r["barcode"] or "").strip(): (r["brand"] or "")
            for r in con.execute("SELECT barcode, brand FROM products")}
con.close()

_brs = collections.Counter()
for r in zt_xw:
    _brs[bc2brand.get(str(r[13]).strip(), "（查不到）")] += 1
for r in db_xw:
    _brs[bc2brand.get(str(r[8]).strip(), "（查不到）")] += 1
print("  不筛：%d 行 / 新希望：%d 行 / 品牌分布=%s" % (n_all, n_xw, dict(_brs)))
check("D1 brands=['新希望']：出的行全部属于新希望", set(_brs.keys()) <= {"新希望"}, dict(_brs))
check("D2 brands=['新希望']：行数从 %d 降到 %d（确实筛掉了东西）" % (n_all, n_xw),
      0 < n_xw < n_all, (n_all, n_xw))
_warn_txt = " ".join(w_xw)
check("D3 筛后 warnings 说清「剔除多少行」+ 指向清空入口",
      ("剔除 %d 行" % (n_all - n_xw)) in _warn_txt and "清空" in _warn_txt, _warn_txt[:160])

# 反向样本 A：传**全部**品牌 ⇒ 必须与不筛逐字节一致（证明筛选是「按集合命中」而不是「有值就改行为」）
_all_brands = sorted({b for b in bc2brand.values() if b})
zt_ab, db_ab, _ = build(P44, brands=_all_brands)
check("D4 反向：传「全部品牌」⇒ 与不筛逐字节相同", zt_ab == zt_all and db_ab == db_all,
      (len(zt_ab), len(db_ab)))

# 反向样本 B：不存在品牌 ⇒ 0 行，且给出两类可解释警告（不是静默空）
zt_nx, db_nx, w_nx = build(P44, brands=["绝不存在的品牌"])
_txt_nx = " ".join(w_nx)
check("D5 反向：筛到不存在品牌 ⇒ 0 行 + 点名「筛选后没有任何明细」",
      not zt_nx and not db_nx and "筛选后本期没有任何明细" in _txt_nx, _txt_nx[:160])

# 反向样本 C：brands=[] / 不传 ⇒ 完全等价（老前端不传该键时行为必须逐字不变）
zt_e, db_e, _ = build(P44, brands=[])
check("D6 反向：brands=[] 与不传逐字节相同（老前端行为不变）",
      zt_e == zt_all and db_e == db_all, (len(zt_e), len(db_e)))

print()
print("=" * 74)
print("E 组：确定性与回归")
print("=" * 74)
a = build(P44)
b = build(P44)
check("E1 同参数两次调用逐字节相同（幂等/指纹前提）", a[0] == b[0] and a[1] == b[1])
_fp1 = {}
_fp2 = {}
F._build_zhoupu_data(P44[0], P44[1], meta_out=_fp1)
F._build_zhoupu_data(P44[0], P44[1], meta_out=_fp2)
check("E2 内容指纹稳定（不含单号）",
      _fp1.get("zt", {}).get("fingerprint") == _fp2.get("zt", {}).get("fingerprint"))
# 空模板解释不该再出现旧口径那句话
_reason = F._zhoupu_empty_reason("zhoupu-pickup", P44[0], P44[1])
check("E3 空模板解释已不含旧口径「小程序直接报的单不参与」",
      "不参与模板生成" not in _reason and "下单表导入" not in _reason, _reason[:120])
_reason_b = F._zhoupu_empty_reason("zhoupu-pickup", P44[0], P44[1], ["新希望"])
check("E4 带品牌时，空模板解释会点名品牌筛选", "新希望" in _reason_b, _reason_b[:120])

print()
print("=" * 74)
print("结果：%d 通过 / %d 失败" % (len(OK), len(FAIL)))
if FAIL:
    for x in FAIL:
        print("   ❌", x)
    sys.exit(1)
print("全部通过")
