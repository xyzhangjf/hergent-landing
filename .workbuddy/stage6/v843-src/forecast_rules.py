"""预报「数量录入规则」—— 两端唯一判据。

本模块存在的理由（2026-09-20）：同一件事（「一格数量是否合法」）原先在**四处**各有一套判据，
而且给出四个不同的答案：

    后端 POST /api/forecast-submissions                  上限 10000，负数静默跳过
    后端 POST /api/forecast-submissions/save-matrix      无上限，负数静默跳过，非法数量静默归 0
    Web 前端 Forecast.vue                                上限 999999（QTY_MAX=999999）
    小程序 forecast-order-miniprogram                    上限 99999，正则 \\d+ 连负数都打不进来

后果（**真实可复现，非理论风险**）：
    1. 「多少算超量」四个答案 ⇒ 前端放行的量后端可能拒收、反之亦然，且**谁都不告诉用户**
       判据在哪一端不一致（用户只会看到「保存失败」或「保存成功了但数不对」）。
    2. 前端 `cellErrMsg` 用 **`parseFloat`（前缀解析）** 判数字：`parseFloat("12箱")` = 12
       ⇒ 判**合法**、不标红、保存时放行；后端 `int("12箱")` 抛 ValueError ⇒ `qty=0`
       ⇒ `continue` ⇒ **这一格被静默丢弃**。用户以为报上去了（漏订货，屏幕上没有任何痕迹）。
       ⚠️ 前端那句文案写的是「必须是数字（当前值无法识别，如「12箱」请改为 12）」
          —— **文案承诺了、实现没做到**：`parseFloat` 恰恰把「12箱」认成 12。
       同一格在两端一个说"12"、一个说"没有"，这是最坏的一类不一致。

设计（照抄 `business_profile.py` 的范式）：
    · 规则值（qty_max / name_required）存**租户库** `forecast_config`（kind="forecast_rules"），
      与业务参数 / 配方 / 渠道审计同表不同 kind（同一张表，DDL 幂等同构，见 `_ensure_kv`）。
    · 判据（`normalize_qty` / `collect_violations`）只在本文件**一处**；两个后端写入口直接调，
      前端经 `GET /api/forecast-submissions/validation-spec` 取同一份规则与**同一份文案模板**。
    · `kind` 名与前端 `ERR_KINDS` 的 `k` **逐字同名**（over/neg/int/num/name），
      前端拿它做分组筛选，跨端同名才能「点一行跳到那一格」。
    · 读路径 **fail-safe**（读不到/坏 payload 回落 `RULES_DEFAULTS`，绝不因配置问题让报单崩掉）；
      写路径非法 **抛 ValueError**（路由转 400），**绝不静默截断成默认值** ——
      静默改写数值上限等于「用户以为设了、其实没设」，比报错贵得多。

⚠️ 本模块**不**判「条码重复」与「取值不在候选中」：前者是商品档案的跨行关系、后者是前端列定义
   （options/enforceOptions）的产物，后端两处都没有对应的列定义，硬搬到后端只会造出第二份口径。
"""
import json
import logging
import math
import re
import unicodedata
from datetime import datetime

from db.connection import get_db

log = logging.getLogger("hergent")

# KV kind —— 与「业务参数(profile)」「配方(recipe)」「渠道审计」共用 forecast_config 表
RULES_KIND = "forecast_rules"

# 中性默认值。qty_max 取 **99999** 的理由：
#   ① 四个现存口径里它最贴近真实业务上限（小程序已是 99999，生产实测真实最大量仅 360）；
#   ② 远高于任何真实批量（≥360 都不误伤，实测 tenant_1/tenant_10 共 2303 条明细 max=360）；
#   ③ 远低于前端的 999999 —— 999999 挡不住「手滑多按一位」（如 12000 按成 120000），
#      而这个上限的存在意义正是挡手滑，不是挡业务量。
RULES_DEFAULTS = {
    "qty_max": 99999,
    "name_required": True,
}

# qty_max 的可配置范围：至少 1（0 会让整表全红），至多 999999999（再大就没有拦截意义）
_QTY_MAX_FLOOR = 1
_QTY_MAX_CEIL = 999999999
_RULES_FIELDS = ("qty_max", "name_required")

# ---- 违规类型（kind）—— 与前端 Forecast.vue 的 ERR_KINDS.k **逐字同名** ----
VK_NUM = "num"      # 非数字
VK_NEG = "neg"      # 负数
VK_INT = "int"      # 非整数
VK_OVER = "over"    # 数量过大
VK_NAME = "name"    # 商品名称必填

# ---- 文案模板 —— 与前端 message **逐字同构**，经 validation-spec 下发，前端不再各写一份 ----
# `{max}` 是唯一的占位符（不用 %s / .format：三端各自的格式化引擎都可能把花括号吃掉）
MSG_NUM = "必须是数字（当前值无法识别，如「12箱」请改为 12）"
MSG_NEG = "不能为负数"
MSG_INT = "必须为整数"
MSG_OVER = "数量过大（上限 {max}）"
MSG_NAME = "商品名称必填（该行已填报数量）"

# 顺序与前端 ERR_KINDS 前五项一致 ⇒ 查错面板的分组排列跨端同序
VIOLATION_KINDS = (
    {"k": VK_OVER, "label": "数量过大", "msg": MSG_OVER},
    {"k": VK_NEG, "label": "负数", "msg": MSG_NEG},
    {"k": VK_INT, "label": "非整数", "msg": MSG_INT},
    {"k": VK_NUM, "label": "非数字", "msg": MSG_NUM},
    {"k": VK_NAME, "label": "商品名称必填", "msg": MSG_NAME},
)
_TEMPLATES = {x["k"]: x["msg"] for x in VIOLATION_KINDS}

# 数字的**整串**判据（不用 float() 直接试 —— 那会接受 "nan"/"inf"/"1_000" 之类）。
# 允许**记数法**（`1e3` → 1000）：Excel 里 `1e3` 就是一个合法数字，前端 `Number("1e3")`
# 也认 ⇒ 不认会让「前端放行、后端拒收」。实测这一条被本模块的自测抓出（见 v213-rules-selftest.py）。
#
# 🔴 字符集写成 `[0-9]` 而**不是** `\d`（2026-09-20 由变异体 M6 牵出）：
#    Python 的 `\d` 默认是 **Unicode 感知**的 —— 它连阿拉伯-印度数字（`١٢٣`）、
#    天城文数字（`१२`）一起放行，而 `float()` 也照收（`float("١٢")` = 12.0）。
#    前端 JS 正则（无 `u` 标志）的 `\d` 是 **ASCII-only**、`Number("١٢٣")` = NaN
#    ⇒ **两端分裂**：后端收货、前端标红。同一格两个答案，正是本模块要消灭的东西。
#    ⚠️ 全角数字不靠这条兜：`normalize_num_text` 的 NFKC 已经把全角折成 ASCII。
#    变异体 M6（去掉 NFKC）**曾经抓不到任何东西**，正是因为 `\d` 的宽严把 NFKC 变成了
#    冗余层 —— 那本身是「判据在替解释器的宽容背书」，不是判据。
_NUM_RE = re.compile(r"^[+-]?[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$")

# ---- 输入法容错表（2026-09-20）——「全角数字自动转半角」的**唯一口径** ----
# 🔴 为什么 NFKC 不够：NFKC 只折**全角形**（`．` U+FF0E → `.`），而中文输入法在中文标点态下
#    打出来的是 **`。` U+3002（表意句号）**，NFKC 对它**不做任何事**。
#    这是「小数点打不出来」的真凶：用户敲 `.`，进格子的是 `。`，然后被 `_NUM_RE` 拒收。
#    ⚠️ 更前置的一层（2026-09-20 真机取证，**推翻了我先前的猜测**，见 v214 报告）：
#       `<input type=number>` 的真实行为**不是**「收不到全角字符」，而是**静默加工**：
#           `１２。５` → `125`   （中文句号被删 ⇒ 小数点消失 ⇒ **数量放大 10 倍**）
#           `12箱`    → `12`    （汉字被删 ⇒ 脏值变成合法数字）
#           `12.`     → `12`    （中间态被打断 ⇒ 小数根本打不出来）
#       用户**看不到任何异常**，而数字已经被改掉了 —— 比「输不进去」危险得多，正是
#       v213 刚立的原则要消灭的那一类（宁可标红，也不要静默丢/改）。
#       ⇒ 前端已改 `type=text` + 本表净化（见 Forecast.vue `toHalfNum`），`type=text` 会**原样**
#         收下 `１２。５`，净化层才有机会看到用户真实敲的东西。
#
# 🔴 只收「在数字格内语义唯一」的字符 —— 不做任何歧义映射（如 `O`→`0`、`l`→`1`）：
#    那类映射会把「用户真打错的字」静默改成看似合法的数字，比报错贵得多。
# 　(U+3000) 表意空格**刻意不在这张表里**：NFKC 会先把 U+3000 折成**普通空格**，
#    因此「先 NFKC、再查表」的实现永远匹配不到它 —— 写进来就是**死条目**，
#    反而制造「已经处理了」的错觉。真正兜住它的是末尾的 `.strip()`
#    （前端 `toHalfNum` 末尾的 `.trim()` 与之同源）。
_HALF_MAP = {
    "。": ".",   # U+3002 表意句号   —— NFKC **不转**，本表的核心理由
    "、": ",",   # U+3001 顿号       —— 数字格内不可能是列举，只可能是千分位
    "—": "-",    # U+2014 em dash    —— 负号手误
    "–": "-",    # U+2013 en dash
    "\u2212": "-",  # U+2212 数学减号 —— 从公式/某些输入法复制的「负号」常是它，不是 ASCII 的 -
    "．": ".",   # U+FF0E 全角句点   —— NFKC 已覆盖，显式列出以便与前端逐字比对
    "，": ",",   # U+FF0C 全角逗号   —— NFKC 已覆盖
    "－": "-",   # U+FF0D 全角连字符 —— NFKC 已覆盖
    "＋": "+",   # U+FF0B 全角加号   —— NFKC 已覆盖
}


def normalize_num_text(s):
    """数字文本的**输入法容错归一** —— 三端唯一实现。

    顺序：NFKC（全角数字/字母/正负号 → 半角）→ 容错表（中文标点 → 半角）→ 去千分位逗号 → 去首尾空白。

    🔴 前端 `Forecast.vue` 的 `toHalfNum()` 是**同一张表**（`HALF_MAP`）。
       两侧改动必须同步 —— `v213-rules-selftest.py` 会拿同一批样例逐字断言两侧结果一致。
    ⚠️ 本函数**只做归一**，不判合法：`"12箱"` 经它仍是 `"12箱"`（`箱` 不在表内）⇒ 仍被拒。
       这是刻意的 —— 归一的作用域是「输入法带来的形近字符」，不是「把脏数据洗干净」。
    """
    if s is None:
        return ""
    t = unicodedata.normalize("NFKC", str(s))
    for k, v in _HALF_MAP.items():
        if k in t:
            t = t.replace(k, v)
    return t.replace(",", "").strip()


def _ensure_kv(conn):
    """幂等建 KV 表（与 `forecast_config._ensure_table` 同构、**同一张表**）。"""
    conn.execute(
        """CREATE TABLE IF NOT EXISTS forecast_config(
               kind TEXT PRIMARY KEY,
               payload TEXT NOT NULL,
               updated_at TEXT NOT NULL)"""
    )


# ---------------------------------------------------------------- 判据（唯一实现）

def normalize_qty(raw, allow_negative=False):
    """把一格的原始输入归一化 → `(qty, kind)`。**三端共用这一条判据。**

    `allow_negative`（v843，2026-11-11）：**只给「交叉表差额」这一种输入用**，默认 False。
      `False` = 一格的**数量**不能是负的（小程序报单、网格直接粘负数 —— 数量本身无负值语义）。
      `True`  = 允许负数原样通过（负的是「差额」，见下）。
    🔴 为什么差额可以为负：电脑端矩阵保存时，前端发的是**差额**
      （`合计 − 门店自报`，见 Forecast.vue `qty_by_unit` 构造段）。主管把门店报的 20 改成 15，
      差额就是 -5 —— 这**不是**「数量填了负数」，而是「在门店已报基础上减 5」。
      后端 `save_matrix` 的 v741 段早就把负差额落成 `role='主管调整'` 明细，
      但本函数当时无条件判 `VK_NEG` ⇒ 前一道门禁先把请求 400 掉，那条减单分支
      **从未执行过一次**（生产 `forecast_submissions.source='web_adjust'` 恒为 0 条，
      是这件事的铁证）。用户 2026-11-03 拍的「主管有减单的权利」因此一直没兑现。
    ⚠️ 放宽的**只有符号**：整数性（VK_INT）、数字形态（VK_NUM）、上限（VK_OVER）一字不改。

    返回 `(int, None)` = 合法（**0 = 未填**，与前端「空串即合法」同判据：稀疏矩阵里
        没写过就是没写过，不该报错）；
    返回 `(None, VK_*)` = 非法，交调用方决定怎么报。

    与前端「整串解析」的对应关系（已实测，见模块 docstring 的表格）：
        "12"   → 12      " 12 " → 12      "+12" → 12      "1e3" → 1000
        "12.0" → 12      "1,200" → 1200   "１２" → 12（NFKC 归一，全角数字）
        "12。5" → 12.5   "1、200" → 1200  "１２。５" → 12.5（容错表：中文标点 → 半角，见 normalize_num_text）
        "12箱" → VK_NUM  "abc" → VK_NUM   "1.5" → VK_INT  "-3" → VK_NEG
        "-3" → -3（仅当 `allow_negative=True`，见下方参数说明）
    ⚠️ 判据是**整串**匹配（`_NUM_RE`），不是前缀解析：`parseFloat("12箱")` = 12 这种「认前缀」
       的行为在前端造成过静默丢弃（见模块 docstring 的后果 2），这里不重演。
    ⚠️ 非有限值（`float("inf")` / 手写 `Infinity`）→ VK_NUM：后端走 `math.isfinite`，
       前端（#546）在 Number.isNaN 之后补 `Number.isFinite` —— 两端都归「非数字」。
    ⚠️ 不用 `float(s)` 直接试：`float` 接受 `"nan"` / `"inf"` / `"1_000"`（Python 3.6+ 下划线
       分隔符），这些都是脏数据而不是数量。用 `_NUM_RE` 把「什么是数字」写成可枚举的一条正则。
    ⚠️ `bool` 必须显式挡掉：Python 里 `isinstance(True, int)` 为真，`float(True)` = 1.0
       ⇒ 不挡的话 JSON 里一个 `true` 会静默变成「1 件」。
    """
    if raw is None:
        return 0, None
    if isinstance(raw, bool):
        return None, VK_NUM
    if isinstance(raw, int):
        n = float(raw)
    elif isinstance(raw, float):
        n = raw
    else:
        s = str(raw).strip()
        if s == "":
            return 0, None
        # 输入法容错归一（NFKC + 中文标点 → 半角 + 去千分位）。**唯一实现**，见 normalize_num_text。
        s = normalize_num_text(s)
        if not _NUM_RE.match(s):
            return None, VK_NUM
        n = float(s)
    if not math.isfinite(n):
        return None, VK_NUM      # JSON 里手写的 Infinity/NaN（`json.loads` 是接受的）
    if n < 0 and not allow_negative:
        return None, VK_NEG
    if n != int(n):
        return None, VK_INT
    return int(n), None


def fmt_msg(kind, rules=None):
    """把 kind 渲染成**文案**（占位符按当前规则填充）。两端显示同一句话的来源。"""
    r = rules or get_rules()
    t = _TEMPLATES.get(kind, "")
    if kind == VK_OVER:
        return t.replace("{max}", str(int(r.get("qty_max") or RULES_DEFAULTS["qty_max"])))
    return t


def qty_violation(raw, rules=None, allow_negative=False):
    """单格判据 → `(qty, violation_or_None)`；violation = `{"kind","msg"}`。

    这是「一格数量合法吗」的**唯一出口** —— 后端两处、前端一处（经 spec 的文案）都走它。
    `allow_negative` 原样透传给 `normalize_qty`（语义见那里）；只影响符号，其余判据不变。
    """
    r = rules or get_rules()
    n, kind = normalize_qty(raw, allow_negative=allow_negative)
    if kind is not None:
        return None, {"kind": kind, "msg": fmt_msg(kind, r)}
    try:
        qmax = int(r.get("qty_max") or RULES_DEFAULTS["qty_max"])
    except (TypeError, ValueError):
        qmax = RULES_DEFAULTS["qty_max"]
    if n > qmax:
        return n, {"kind": VK_OVER, "msg": MSG_OVER.replace("{max}", str(qmax))}
    return n, None


def collect_violations(entries, rules=None, allow_negative=False):
    """一批「数量格」的全部违规 —— **唯一判据**，两个写入口与前端清单同一份。

    entries: `[{"row": 1-based 行号, "col": 列名, "name": 该行商品名, "qty": 原始值}, ...]`
             （同一 row 可多次出现 = 该商品在多个客户列上各有数量）
    返回 `[{"row", "col", "kind", "msg"}, ...]`，按**行→列的出现序**（= 网格的阅读顺序，
        前端的查错清单也是行优先，两者顺序一致才能「点一条跳一格」而不迷路）。

    「商品名称必填」是**行级**判断，故只报一次：前端该错的触发条件是 `rowSum(rw) > 0`
      （这一行已经填了数量却没名字 —— 保存后会变成无名商品/孤儿数量）。
      所以判据同样是「该行存在正数量」，报在**该行第一个有正数量的列**上。
    `allow_negative` 原样透传（见 `normalize_qty`）。⚠️ 放行负数**不会**让「商品名称必填」
      跟着吃亏：锚点判据是 `qty > 0`，负差额不算「该行有数量」⇒ 纯减单行仍不因缺名字报错，
      与放宽前逐字同判。
    """
    r = rules or get_rules()
    pending = []          # [(seq, violation)] —— 先攒，最后按 seq 排（名字错要插回锚点位置）
    row_name = {}         # row -> 商品名
    row_anchor = {}       # row -> (seq, col) 该行第一个有正数量的格（名字错的落点）
    seq = 0
    for e in entries or []:
        if not isinstance(e, dict):
            continue
        seq += 1
        try:
            row = int(e.get("row") or 0)
        except (TypeError, ValueError):
            row = 0
        col = str(e.get("col") or "")
        row_name[row] = str(e.get("name") or "").strip()
        qty, v = qty_violation(e.get("qty"), r, allow_negative=allow_negative)
        if v:
            pending.append((seq, {"row": row, "col": col, "kind": v["kind"], "msg": v["msg"]}))
        elif qty > 0 and row not in row_anchor:
            row_anchor[row] = (seq, col)
    if r.get("name_required"):
        for row, (s, col) in row_anchor.items():
            if not row_name.get(row):
                pending.append((s, {"row": row, "col": col, "kind": VK_NAME,
                                    "msg": fmt_msg(VK_NAME, r)}))
    pending.sort(key=lambda x: x[0])
    return [v for _, v in pending]


# ---------------------------------------------------------------- 两个写入口的适配（只reshape，不判）

def violations_for_items(items, rules=None):
    """小程序 `POST /api/forecast-submissions` 的适配。

    items 是**扁平**的（门店在 body 层，没有客户列维度）⇒ 列名固定「报单数量」，
    行号 = 明细在数组里的 1-based 序号。
    """
    entries = []
    for i, it in enumerate(items or []):
        if not isinstance(it, dict):
            continue
        entries.append({"row": i + 1, "col": "报单数量",
                        "name": it.get("product_name"), "qty": it.get("quantity")})
    return collect_violations(entries, rules)


def violations_for_matrix(rows, customers, rules=None, allow_negative=True):
    """Web `POST /api/forecast-submissions/save-matrix` 的适配。

    rows 是 `[{product_name, qty_by_unit: {客户名: qty}}]` 的**交叉表** ⇒
    行号 = 商品在 rows 里的 1-based 序号（与前端网格行号一致），列名 = 客户名（与网格列名一致），
    这样前端才能拿 `{row, col}` 直接定位到那一格。
    ⚠️ 只遍历 `customers` 里的客户名 —— 与保存逻辑 `qb.get(cname)` 的作用域**逐字一致**；
       `qty_by_unit` 里多出来的键根本不会被写库，对它们报错会造出「报了但改不了」的假违规。

    🔴 `allow_negative=True`（v843）是本适配器的**默认**，不是可选项：本入口收到的
       `qty_by_unit` 是**差额**（`合计 − 门店自报`，前端 Forecast.vue 的 `qty_by_unit` 构造段），
       不是网格里那一格的绝对值。差额为负 = 主管在门店已报基础上减单，业务上合法，
       由 `save_matrix` 的 v741 段落成 `role='主管调整'`。**千万不要**跟着
       `violations_for_items`（小程序）一起禁负 —— 那是另一件事：
       小程序发的是**每一格的绝对值**，绝对值不能为负。
       ⚠️ 「网格里直接粘负数」仍然被拦（前端 `cellErrMsg` 本地校验 + 这里）；放行的只有差额。
    """
    cs = [str(c or "").strip() for c in (customers or [])]
    entries = []
    for ri, row in enumerate(rows or []):
        if not isinstance(row, dict):
            continue
        qb = row.get("qty_by_unit")
        if not isinstance(qb, dict):
            qb = {}
        name = row.get("product_name")
        for cname in cs:
            if not cname:
                continue
            entries.append({"row": ri + 1, "col": cname, "name": name, "qty": qb.get(cname)})
    return collect_violations(entries, rules, allow_negative=allow_negative)


# ---------------------------------------------------------------- 规则读写（KV）

def _clean_qty_max(v):
    """qty_max 归一化。非法**抛 ValueError**（绝不静默截断成默认值）。"""
    if isinstance(v, bool):
        raise ValueError("数量上限必须是数字")
    try:
        n = int(str(v).strip())
    except (TypeError, ValueError, AttributeError):
        raise ValueError("数量上限必须是数字")
    if not (_QTY_MAX_FLOOR <= n <= _QTY_MAX_CEIL):
        raise ValueError("数量上限取值 %d~%d" % (_QTY_MAX_FLOOR, _QTY_MAX_CEIL))
    return n


def _clean_bool(v):
    """布尔字段归一化。接受 true/false 与 1/0 / "1"/"0" / "true"/"false" / "是"/"否"。"""
    if isinstance(v, bool):
        return v
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        if v in (0, 1):
            return bool(v)
        raise ValueError("布尔开关只能是 true/false")
    s = str(v or "").strip().lower()
    if s in ("1", "true", "yes", "y", "是", "开", "on"):
        return True
    if s in ("0", "false", "no", "n", "否", "关", "off"):
        return False
    raise ValueError("布尔开关只能是 true/false")


def get_rules() -> dict:
    """读本租户数量录入规则。**fail-safe**：读不到 / 解析失败 / 脏值一律回落 `RULES_DEFAULTS`。

    与 `get_business_profile` 同判据：读路径绝不因一条坏配置让报单主流程崩掉；
    但**逐字段**回落（qty_max 坏了不影响 name_required 生效），不是整条丢弃。
    """
    r = dict(RULES_DEFAULTS)
    try:
        with get_db() as db:
            _ensure_kv(db)
            row = db.execute(
                "SELECT payload FROM forecast_config WHERE kind=?", (RULES_KIND,)
            ).fetchone()
        if not row:
            return r
        raw = row["payload"] if hasattr(row, "keys") else row[0]
        data = json.loads(raw) if raw else {}
        if not isinstance(data, dict):
            return r
        try:
            r["qty_max"] = _clean_qty_max(data.get("qty_max"))
        except ValueError:
            pass          # 存量脏值 → 该字段当没配（其余字段照常生效）
        try:
            r["name_required"] = _clean_bool(data.get("name_required"))
        except ValueError:
            pass
    except Exception as e:
        log.warning("forecast_rules 读取失败，回落默认规则: %s", e)
    return r


def set_rules(**patch) -> dict:
    """保存本租户规则。白名单字段 + 逐项校验；非法值**抛 ValueError**（路由层转 400）。

    与 `save_business_profile` 同判据：只写传进来的字段（其余保持原值）。
    """
    fields = {}
    if "qty_max" in patch:
        fields["qty_max"] = _clean_qty_max(patch.get("qty_max"))
    if "name_required" in patch:
        fields["name_required"] = _clean_bool(patch.get("name_required"))
    if not fields:
        raise ValueError("没有可保存的字段")

    r = get_rules()
    r.update(fields)
    with get_db() as db:
        _ensure_kv(db)
        db.execute(
            "INSERT OR REPLACE INTO forecast_config(kind, payload, updated_at) VALUES(?,?,?)",
            (RULES_KIND, json.dumps({k: r[k] for k in _RULES_FIELDS}, ensure_ascii=False),
             datetime.now().isoformat()),
        )
        db.commit()
    return r


def validation_spec() -> dict:
    """两端共用的校验规格（`GET /api/forecast-submissions/validation-spec` 的载荷）。

    带上**文案模板**（kinds[].msg）是刻意的：前端渲染红框 / 悬停提示 / 查错清单时直接用
    这里的字符串 ⇒ 「同一个错误在两端显示同一句话」不再靠人工对齐，而是**同一份数据**；
    改上限时也只改一处，两端同时变。
    """
    r = get_rules()
    return {
        "qty_max": r["qty_max"],
        "name_required": r["name_required"],
        "kinds": [dict(x) for x in VIOLATION_KINDS],
    }
