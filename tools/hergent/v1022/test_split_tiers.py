#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v1022（A-2）`split_tiers` 的离线单测（**不连库、不 import 应用**）。

被测对象：`db/queries/units.py::split_tiers` —— 把**小单位**总量按商品三档
拆成「整件 / 中包 / 散」，供 `/api/psi/stock` 的 `summary.tiers` 使用。

🔴 为什么这个文件必须存在：A-2 上线当天全仓**0 个**针对 `split_tiers` 的自动化用例，
   唯一的守卫是 QA 手跑的一遍。本文件把下面这些**用算术钉住**，任何人改动拆档逻辑
   都会立刻红：
   · `rebuilt == q`（三段乘回本商品换算比后必须等于原量 —— 这条能抓住「丢量」）
   · 小数不许被 `int()` 截断（`math.floor` 的钉子）
   · 非整数换算比那一档**不拆**、量往下一档落
   · 商品档案缺失 ⇒ 全量进 `unsplittable`，**不许**悄悄并进 `small`
   · 聚合粒度：调用方必须按「商品-仓」合并后再传，按批次行各拆会把散数虚高
   · 档案里「大件比中包还小」的反向比（生产真实存在）⇒ 只**锁当前行为**，防无声漂移

用法：
    # 本地跑工作副本（自动回退）
    python3 tools/hergent/v1022/test_split_tiers.py
    # 指定被测文件
    UNITS_PY=/opt/hergent-erp/db/queries/units.py python3 tools/hergent/v1022/test_split_tiers.py
"""
import importlib.util
import os
import re
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent                 # tools/hergent/v1022
ROOT = HERE.parents[2]                                 # 仓库根
DEFAULT_PROD = Path("/opt/hergent-erp/db/queries/units.py")
WORK_COPY = ROOT / ".workbuddy/backend-work/v1022/units.py"


def _resolve_target():
    """被测文件的解析顺序：环境变量 → 生产默认路径 → 本仓工作副本。

    🔴 带「回退到工作副本」这一档并**打印出来**，是为了让 `python3 tools/hergent/v1022/
       test_split_tiers.py` 在开发机上也能直接跑（否则默认路径不存在就全军覆没）；
       但来源必须显式可见，不能让人以为测的是生产那份。CI/上线机上有
       `/opt/hergent-erp/db/queries/units.py`，永远走第二档。
    """
    env = (os.environ.get("UNITS_PY") or "").strip()
    if env:
        return Path(env), "环境变量 UNITS_PY"
    if DEFAULT_PROD.exists():
        return DEFAULT_PROD, "生产默认路径"
    print("⚠️ 未找到 %s，回退到工作副本：%s" % (DEFAULT_PROD, WORK_COPY))
    return WORK_COPY, "工作副本回退"


def _load_module(path):
    if not path.exists():
        raise RuntimeError("被测文件不存在：%s（可用 UNITS_PY 指定）" % path)
    spec = importlib.util.spec_from_file_location("units_under_test", str(path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


UNITS_PATH, UNITS_SOURCE = _resolve_target()
units = _load_module(UNITS_PATH)
split_tiers = units.split_tiers

# ── 商品档案样本（形状与 `products` 表一行一致；值取自生产真实档案）──────────
P_FULL = {"unit": "袋", "medium_unit": "包", "medium_ratio": 8,
          "large_unit": "件", "large_ratio": 40}          # 三档齐全（本仓少数派）
P_SMALL = {"unit": "袋", "medium_unit": "", "medium_ratio": "",
           "large_unit": "", "large_ratio": ""}           # 只有小档
P_HALF_BIG = {"unit": "袋", "medium_unit": "包", "medium_ratio": 4,
              "large_unit": "件", "large_ratio": 2.5}      # 大档比非整数
P_BOTTLE = {"unit": "瓶", "medium_unit": "组", "medium_ratio": 4.0,
            "large_unit": "件", "large_ratio": 24.0}       # 生产：瓶 / 组 / 件
P_BOTTLE_NO_MED = {"unit": "瓶", "medium_unit": "", "medium_ratio": None,
                   "large_unit": "件", "large_ratio": 24.0}  # 生产：瓶 / 件（无中队）
P_BAG = {"unit": "袋", "medium_unit": "包", "medium_ratio": 8,
         "large_unit": "", "large_ratio": ""}              # 生产：袋 / 包（无大队）
# 🔴 生产 1650「简爱」真实档案：1 件 = 4 杯，却 1 组 = 12 杯 ⇒ 大件比中包还小（档案错）
P_INVERTED = {"unit": "杯", "medium_unit": "组", "medium_ratio": 12.0,
              "large_unit": "件", "large_ratio": 4.0}


class SplitTiersTest(unittest.TestCase):
    """拆档纯函数的算术与边界。每条都同时校验 `rebuilt == q`。"""

    # ── 断言脚手架 ──────────────────────────────────────────────────
    def assertSplit(self, qty, prod, **expected):
        """调 `split_tiers` 并按期望逐键比对；顺带校验**重建值 == 原量**。

        🔴 `rebuilt` 是函数自己用内部整数比算回来的总量，`base_qty` 只是入参归一值；
           两者相等才能证明「没有哪一段被丢掉」。这条是 A-2 首版最缺的东西：
           当时模块文档要求调用方自己重建，`psi.py` 却拿 `base_qty`（= 入参本身）
           去比，告警恒不触发，等于没有自检。
        """
        r = split_tiers(qty, prod)
        for k, v in expected.items():
            self.assertAlmostEqual(
                float(r[k]), float(v), places=4,
                msg="%s 期望 %.4f 实际 %.4f（档案=%r，qty=%r）" % (k, float(v), float(r[k]), prod, qty))
        # 重建值必须等于入参量（1e-6 容差：quantity 最多 3 位小数，round(...,4) 后无尾巴）
        self.assertLessEqual(abs(float(r["rebuilt"]) - float(qty or 0)), 1e-6,
                             "rebuilt=%.6f 与 qty=%r 不等 ⇒ 拆档丢量了；结果=%r"
                             % (float(r["rebuilt"]), qty, r))
        return r

    # ── ① 三档齐全：653 = 16×40 + 1×8 + 5 ──────────────────────────
    def test_three_tiers_653(self):
        """三档齐全（袋/包8/件40）：653 ⇒ 整 16 / 中 1 / 散 5 / 算不出 0。"""
        self.assertSplit(653, P_FULL, large=16, medium=1, small=5, unsplittable=0)

    # ── ② 只有小档 ─────────────────────────────────────────────────
    def test_only_small_tier_653(self):
        """只有小档（`medium_ratio` 为空串）：653 全落散档，**不是** unsplittable。

        🔴 「只有一档」是生产常态（204 个有库存商品里 197 个有大队、仅 48 个有中队；
           两级商品也很常见）⇒ 这条必须绿，否则等于要求三档齐全才肯算。
        """
        self.assertSplit(653, P_SMALL, large=0, medium=0, small=653, unsplittable=0)

    # ── ③ 大档比非整数 ⇒ 该档不拆，量往下落 ─────────────────────────
    def test_large_ratio_not_integer_falls_through(self):
        """大档比 2.5（非整数）⇒ 大档不拆，653 = 163×4 + 1 ⇒ 中 163 / 散 1。

        🔴 非整数比拆出来的件数会出现「半件」，实物不成立 ⇒ 宁可全落散也不编数。
        """
        self.assertSplit(653, P_HALF_BIG, large=0, medium=163, small=1, unsplittable=0)

    # ── ④ 档案缺失 ⇒ 全量进 unsplittable ───────────────────────────
    def test_empty_profile_is_unsplittable(self):
        """`prod=None`（商品档案缺失）⇒ `unsplittable == 653`，散档**必须是 0**。

        🔴 这一条守的是库存口径级错误：把 653 当「653 个」并进散档，界面看起来正常、
           数字全错。宁可报「算不出档」让人去补档案。
        """
        self.assertSplit(653, None, large=0, medium=0, small=0, unsplittable=653)

    # ── ⑤ 零量 ────────────────────────────────────────────────────
    def test_zero_qty(self):
        """q=0 ⇒ 四档全 0、`rebuilt`=0（不是 None / 不是报错）。"""
        self.assertSplit(0, P_FULL, large=0, medium=0, small=0, unsplittable=0)

    # ── ⑥ 带小数：钉住 math.floor，不许退化成 int() ─────────────────
    def test_decimal_qty_keeps_fraction(self):
        """带小数（瓶/组4/件24）：70674.578 ⇒ 整 2944 / 中 4 / 散 **2.578**。

        算术：70674.578 = 2944×24 + 18.578；18.578 = 4×4 + 2.578。
        🔴 这条同时钉两件事：
           ① `inventory.quantity` 生产上**有小数**（tenant_1 实测 SUM=70674.578、6 行带小数）；
           ② 取件数必须 `math.floor`、余数**原样**往下走 —— 若有人改回 `int(q // lr)`
              再 `int()` 收尾，散档会变成 2.0，`rebuilt` 就凑不回 70674.578，本用例立刻红。
        ⚠️ 顺带留一个「无中队」的对照：瓶/件24 的档案下同一总量 ⇒ 散 18.578
              （说明差值 16.0 正是被中档吃掉的那 4 组）。
        """
        self.assertSplit(70674.578, P_BOTTLE, large=2944, medium=4, small=2.578, unsplittable=0)
        self.assertSplit(70674.578, P_BOTTLE_NO_MED, large=2944, medium=0, small=18.578,
                         unsplittable=0)

    # ── ⑦ 聚合粒度：合并后再拆，散数才不虚高 ────────────────────────
    def test_aggregate_grain_merged_30_bags(self):
        """两批各 15 袋 ⇒ 调用方必须传**合并值 30**（袋/包8）⇒ 中 3 / 散 6。

        🔴 这是对 `psi.py` 里 `GROUP BY product_id, warehouse_id` 的行为钉子：
           若按**批次行**各拆，两批分别得「1 中 + 7 散」，合起来是「2 中 + 14 散」
           —— 散数虚高（14 vs 6）、中包数虚低。仓库里这两批是可以拼箱的，
           所以聚合粒度错了，数字就是错的（而且零报错）。
        """
        self.assertSplit(30, P_BAG, large=0, medium=3, small=6, unsplittable=0)
        # 对照：按批次各拆的结果（供人核对注释里的 2 中 + 14 散）
        self.assertSplit(15, P_BAG, large=0, medium=1, small=7, unsplittable=0)

    # ── ⑧ 反向比（生产真实脏档案）：只锁当前行为 ────────────────────
    def test_expected_current_behavior_tier_ratio_inverted(self):
        """`杯/组12/件4`（1 件=4 杯 < 1 组=12 杯，生产 1650 简爱的真实档案）q=792 ⇒ 整 198 / 中 0。

        🔴 **这是当前行为，不是正确行为**：档案里「大件比中包还小」属数据问题（待商品档案
           修正）。本用例只锁当前输出，防止有人改拆档顺序 / 改档位可比性判断时
           **无声漂移**（792 杯现在会显示成「198 件」，实际是 66 件 + 0 组 + 0 杯 —— 差 3 倍）。
           修档案后本用例的期望值要随之更新，那时是**有意的**变更，不是回归。
        """
        r = self.assertSplit(792, P_INVERTED, large=198, medium=0, small=0, unsplittable=0)
        self.assertEqual(r["large"] * 4, 792, "198 件 × 4 杯/件 = 792 杯（按大档比自洽）")
        self.assertLess(P_INVERTED["large_ratio"], P_INVERTED["medium_ratio"],
                        "档案异常的证据：1 件（4 杯）比 1 组（12 杯）还小 —— "
                        "同一批货按大档口径是 198 件、按中档口径是 66 组，两者不自洽")

    # ── ⑨ 纯函数：不许连库 ────────────────────────────────────────
    def test_purity_no_db_import(self):
        """被测模块不许连库：既没有 `import erp_db` 这类语句，命名空间里也没有库句柄。

        🔴 `units.py` 的核心承诺是「纯函数，不连库」——探针要在**没有库的环境**里能跑。
           一旦有人为了取商品档案在模块级 `import erp_db`，所有离线取证立刻失效。
        """
        src = UNITS_PATH.read_text(encoding="utf-8")
        imports = re.findall(r"^\s*(?:import|from)\s+([\w.]+)", src, re.M)
        bad = [m for m in imports if m == "erp_db" or m.startswith("db.") or m == "db"]
        self.assertEqual(bad, [], "units.py 在模块级 import 了库：%r" % bad)
        own = {k for k in vars(units) if not k.startswith("__")}
        self.assertNotIn("erp_db", own, "units 模块命名空间里出现了 erp_db")
        self.assertTrue(hasattr(units, "split_tiers"), "被测文件应导出 split_tiers")


if __name__ == "__main__":
    print("=" * 74)
    print("v1022（A-2）split_tiers 单测 · 被测文件：%s（%s）" % (UNITS_PATH, UNITS_SOURCE))
    print("=" * 74)
    unittest.main(verbosity=2)
