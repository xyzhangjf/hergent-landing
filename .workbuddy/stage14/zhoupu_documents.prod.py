# -*- coding: utf-8 -*-
"""舟谱单据导入（v269，2026-09-25）：把舟谱导出的两张表落成 Hergent 的销售单。

支持两种文件形态，自动判别（不让用户选，选错就全错）：
  · zhoupu_sale      「销售结算明细表」 —— 客户维度（XSJS 销售 + THJS 退货）
  · zhoupu_transfer  「调拨订单明细表」 —— 业务员维度（调入仓 = 业务员）

🔴 **本模块的业务口径全部来自用户 2026-09-25 逐条拍板**，每条都写在下面。
   改任何一条之前先问用户 —— 这往核心数据（提货/达成）里写，猜错了很难回退：
  1. 现有 580 条 `XD…` 单是**报单量**、不是提货量 ⇒ 由调用方在本次导入前处置，
     本模块不负责删除（写生产数据的动作不藏在解析里）。
  2. 销售结算单 → `order_type='self_pickup'`，挂 `customer_id`（客户）。
     调拨单     → `order_type='transfer'`，挂 `customer_id`（**调入仓对应的员工**）。
  3. 调拨单业绩归「**调入仓**」（田顺达仓 → 田顺达）；「经办人」另存备查。
     实测同一张单里两者常不是同一个人（`DB260925000001` 调入仓=田顺达仓、经办人=仲嫚嫚）。
  4. THJS 退货（负数量）**要进**，否则算不出净达成；调拨单「待审核」**不进**（货还没出库）。
  5. 客户 / 商品 / 员工匹配不上 ⇒ **跳过**并出清单，**不自动建档**（零脏数据）。
     仓库匹配不上 ⇒ **回退默认仓**（不为此丢一张单）+ 出告警清单。
  6. 单位：**舟谱给的「结算数量」与「结算价」本来就是一对**（数量×单价=结算金额，
     抽样 3 万行 100% 成立）⇒ 只要找到 `unit` 与舟谱单位一致的那个档案，数量就能**一字不改地存**。
     若条码命中的档案 `unit` 不一致（系统里同一件商品存在「简称档案」与「正式档案」两份，
     而舟谱条码挂在简称档案上）⇒ 改去找**同名的孪生正式档案**（用户拍板「记到正式档案，不换算」）。
     仍然找不到 ⇒ 跳过 + 清单。**绝不自己编换算比。**

🔴 🔴 v272（2026-09-25）：**匹配加「归一化」两层**（书写差异 / 括号注记）。
   起因：核准「待补档案清单」时发现，103 个「匹配不上」的商品里有 5 个其实是**同一个商品** ——
   舟谱写 `*`、系统写 `x`（相似度 1.0），或一方多了「（新）」「（通路版）」这种注记。
   不修这层就只能靠**建档**去绕 ⇒ 等于在系统里为同一件商品造第二份档案（数据分裂，比不匹配更糟）。
   ⇒ 两层都**建索引时撞车即作废**（`_uniq_index`）：撞车证明「抹过头」，宁可退回匹配不上。
   🔴 **客户 / 门店只到第一层，绝不去括号**：实测去括号会把「美联（保康店）」「美联（东津店）」
      并成同一个「美联」（28 组撞车），是不同门店 —— 静默串数据比不匹配危险得多。

🔴 🔴 v274（2026-09-25）：**入口从侧栏迁进「能力中心 › 连接器 › ERP 数据源」**，
   并在本模块加**通道回执**（`system_config` 的 `zhoupu_import_receipt` 键）。
   起因是用户不认可为一个低频动作占一行侧栏；而能力中心那页本就有一区叫「ERP 数据源」
   （畅捷通 / 金蝶两张卡），且同页 MCP 区的文案**已经写着「接入舟谱、第三方数据源等」**、
   点下去却只弹「即将上线」—— 是个假入口。舟谱本就是「数据来源渠道」，所以：
   · 侧栏两条入口（桌面 + 移动）删掉；`/zhoupu-import` **路由保留**（卡片深链 / 刷新 / 收藏）。
   · 卡片要能显示「已接入 · 上次导入 9月25日 16:11 · 225 张单」⇒ 导入成功后落一份回执。
   🔴 回执**只记"这个通道自己干了什么"**（时间 / 形态 / 文件名 / 本次新建张数 / 累计次数），
      **不记累计行数**：累计要从 `sale_orders` 反查，而那张表**没有任何列能标识"是本通道建的"**
      （`order_type` 列默认值就是 `'self_pickup'`，v88 迁移就有 ⇒ 拿它当标识会把系统自建单也数进去）。
      与其加一个会随舟谱改编号规则而**静默归零**的单号前缀白名单，不如只报通道自己的账。
   ⚠️ 回执写失败**绝不能让导入结果变成失败**：导入已提交，回执只是卡片的装饰 ⇒ 整体吞异常只记日志。

🔴 🔴 v271（2026-09-25）：**导入改后台任务**（根治超时）。
   同步版实测：整年销售结算表 268.7 秒，而 nginx `proxy_read_timeout` 只有 300 秒 ——
   只剩 31 秒余量，文件稍大一点就 504，而用户看到的只是「失败」。
   现在 `preview` / `execute` 都**立即返回 job_id**，前端轮询 `/status/{job_id}` 看进度。
   ⇒ 两条连带设计，缺一不可：
     ① 后台线程**必须自己 `set_tenant_context`**：租户上下文是 `contextvars`，
        `threading.Thread` **不继承**父线程的 context（实测新线程里 `_tenant_db` 是 None，
        会退化到主库 `erp.db` ⇒ 往主库写销售单）。
     ② 长事务必须**分批 commit**：SQLite 是单写者，4 分钟不提交会把全站写操作堵死
        （`busy_timeout` 只有 5 秒 ⇒ 别人直接报 database is locked）。
        分批后「整批原子」没了 —— 但幂等由舟谱单号保证，**重跑是安全的**。

实现要点（都是踩过的坑，别改回去）：
  · 读舟谱导出**必须** `ws.reset_dimensions()`：它写的 `<dimension>` 是错的，
    openpyxl `read_only=True` 时 `max_column` 会恒为 1，表现为「这个表只有一列」。
  · 表头**不在第一行**（销售结算表在第 6 行、调拨表在第 5 行）⇒ 按「谁命中的必需列最多」找表头行。
  · 末尾有「合计」尾行（`单据编号` 列写着"合计"）⇒ 按编号长度过滤。
  · 同一单据的明细行在文件里是**连续的**（实测：22,441 个连续块 = 22,441 张单，调拨 503=503）
    ⇒ 可以**流式**按编号切块，不必把 15 万行明细读进内存（容器内内存上限 768MB）。
"""
import hashlib
import io
import logging
import os
import re
import tempfile
import threading
import time
import uuid
from collections import OrderedDict

import openpyxl

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from core import _auth

_logger = logging.getLogger("hergent")
# 🔴 prefix 必须带 `/api`：`server.py` 里是 `app.include_router(zhoupu_documents_router)`
#    （没有统一挂 /api 前缀），而 nginx 只把 `location /api/` 反代到 :8700。
#    少了 `/api` ⇒ 路由注册成 `/import/zhoupu/preview`，请求永远打不到（404），
#    而且 openapi 里看得见它 —— 特别容易误判成「已经上线了」。
#    （同文件的 `import_router` 是自己带 `/api/import` 的，别照抄它的相对写法。）
router = APIRouter(prefix="/api/import/zhoupu", tags=["import-zhoupu"])

# ---------------------------------------------------------------------------
# 一、两种文件形态的定义
# ---------------------------------------------------------------------------

# `fields` 是**有序**字典：绑定时的「先到先得」顺序即此顺序。
#   这一点很关键：调拨表有**两个同名的「单位名称」列**（出库单位 / 入库单位），
#   `` unit `` 排在前面只会吃掉第一个 —— 而实测两列取值 5,890 行完全一致，用哪个都一样。
_SALE = OrderedDict([
    ("no",      ("单据编号", ["单据编号", "单据号", "单号"])),
    ("customer", ("客户名称", ["客户名称", "客户", "门店名称"])),
    ("product", ("商品名称", ["商品名称", "商品"])),
    ("barcode", ("条形码",   ["条形码", "条码", "国际条码"])),
    ("qty",     ("结算数量", ["结算数量", "数量"])),
    ("unit",    ("单位名称", ["单位名称", "单位", "单位名"])),
    ("price",   ("结算价",   ["结算价", "单价", "结算单价", "折后价"])),
    ("ops",     ("业务员",   ["业务员", "销售人员", "销售员"])),
    ("warehouse", ("仓库",   ["仓库", "发货仓库", "出货仓库", "出库仓库"])),
])
_SALE_REQUIRED = ("no", "customer", "product", "qty")

_TRANSFER = OrderedDict([
    ("no",        ("单据",   ["单据", "单据编号", "单据号", "调拨单号", "单号"])),
    ("product",   ("商品名称", ["商品名称", "商品"])),
    ("barcode",   ("条形码",  ["条形码", "条码", "国际条码"])),
    ("wh_in",     ("调入仓库", ["调入仓库", "调入仓", "入货仓库", "入仓"])),
    ("wh_out",    ("调出仓库", ["调出仓库", "调出仓", "出货仓库", "出仓"])),
    ("agent",     ("经办人",  ["经办人", "业务员", "操作员"])),
    ("dt",        ("单据时间", ["单据时间", "单据日期", "日期", "制单时间"])),
    ("qty",       ("出库数量", ["出库数量", "出库数", "数量"])),
    ("unit",      ("单位名称", ["单位名称", "单位", "单位名"])),
    ("status",    ("订单状态", ["订单状态", "状态"])),
])
_TRANSFER_REQUIRED = ("no", "product", "wh_in", "qty")

# ---------------------------------------------------------------------------
# v313（2026-09-28）：三种**财务单据**形态（采购 / 收入 / 费用）
# ---------------------------------------------------------------------------
#
# 服务「厂商对账单邮件自动对账」（方案：`docs/邮件对账-方案与开发计划-2026-09-28.md`）。
# 业务口径**全部来自用户 2026-09-28 逐条拍板**，每条都写在下面，改之前先问用户：
#
#  1. 数量核对取「**采购入库数量**」（实收），**不是**「订单数量」。
#     实测 2026-08 的 1,134 行两者**恰好全等**（该月无入库差异）——
#     恰恰因为现在相等，不改口径将来必错。
#  2. 金额取舟谱给的**金额列**（采购入库金额 / 单据金额），**不用** `数量×单价` 现算。
#     实测采购明细：`Σ(入库数量×采购价) = 936,604.87` vs `Σ(采购入库金额) = 936,599.78`，
#     差 **¥5.09**（45 行有差，单行最大 ¥0.48）—— 因为「采购价」是 4 位小数而金额是舍入后的值。
#     做**金额对账**时这点差就是 45 行**假差异**。
#  3. 「整单」= **一单一条记录**：收入/费用明细表里同一个单号可能有多行
#     （按「收入类别」/「费用类别」拆行）⇒ 必须**先按单号汇总金额再落库**
#     （实测收入 `GYSR2609090001` = 5 行 ⇒ 1 张单）。
#     ⚠️ `income_orders` 没有明细行表，一单多类别**无法用现有表表达** ⇒ 类别原文进 `note`。
#        这是**有意的取舍**（对账比的是金额；将来需要类别明细再加表），不是遗漏。
#  4. 日期取「**单据时间**」列，**不用** `_doc_date(单号)`：
#     实测 `CD260901000001` 的单据时间是 `2026-08-31` 而单号内编的是 `260901`（9/1）——
#     按单号取日期会把这批 8 月单**错归到 9 月**（期次错位）。
#  5. 单据类型 ↔ 单号前缀必须**双源互校**（`GYSR`↔供应商收入单、`KHFY`↔客户费用单…），
#     不一致即 skip + 清单。理由见 `docs/…` §1.4：**同一份文件里混着不同业务性质的单据** ——
#     不分流就会拿「银行手续费 0.56 元」「卖废品 48 元」去和厂家对账，报告直接变噪音。
#  6. `status` **不写**舟谱的「已审核」：`income_orders.status` / `expense_orders.status` 的
#     语义是**收付状态**（默认 `'unpaid'`），而「已审核」是**审批状态**。把「已审核」写进去
#     会让账龄逻辑当成「已收款」⇒ **静默错账**。⇒ 舟谱状态只进 `note`，`status` 保持默认。
#  7. 导入**不生成应收/应付**（落库函数传 `post_ledger=False`）：这批是**已结算的历史单据**，
#     重新生成往来账会污染账龄（且难以回退）。报告里会显式说明这一点。
#
# 与销售/调拨两张表的**结构差异**（决定走哪条落库路径）：
#   · 采购明细：有商品/数量/单价 ⇒ 与销售同形，走「按商品明细落库」（`do_import`）
#   · 收入/费用：**一行 = 一个单据类别**、没有商品 ⇒ 走 `do_import_money`（按单号汇总金额）

# 采购明细（「采购单明细」导出）。
_PURCHASE = OrderedDict([
    ("no",       ("单据",     ["单据", "单据号", "单据编号", "采购单号", "单号"])),
    ("product",  ("商品名称", ["商品名称", "商品"])),
    ("barcode",  ("条形码",   ["条形码", "条码", "国际条码"])),
    ("supplier", ("供应商",   ["供应商", "供货商", "厂商"])),
    ("agent",    ("经办人",   ["经办人", "业务员", "操作员"])),
    ("warehouse", ("仓库",    ["仓库", "入库仓库", "收货仓库"])),
    ("dt",       ("单据时间", ["单据时间", "单据日期", "日期", "制单时间"])),
    # 🔴 数量列 = 「采购入库数量」（用户拍板，见文件头第 1 条）。
    ("qty",      ("采购入库数量", ["采购入库数量", "入库数量", "实收数量"])),
    # ⚠️ 「单位名称」在采购表里有**三个同名列**（订单 / 采购入库 / 采购退货，实测列 9/14/19）。
    #    `unit` 按「先到先得」拿到第一个（订单单位）；紧接着声明的 `_unit_in` 拿到第二个
    #    （采购入库单位）—— 它**不对外暴露**（下划线开头 = 不进 `columns` 报告），
    #    只用于**一致性校验**：两列取值不一致 ⇒ 跳过该行 + 出清单，**不猜**。
    #    实测 2026-08 的 1,134 行两列 **100% 一致**，但**不靠这个巧合**：舟谱若某天改成
    #    「订单按箱、入库按瓶」，静默存错单位等于存了一个无法自证的数字。
    ("unit",     ("单位名称", ["单位名称", "单位", "单位名"])),
    ("_unit_in", ("采购入库单位名称", ["单位名称"])),
    ("price",    ("采购价",   ["采购价", "采购单价", "进价", "单价"])),
    ("amount",   ("采购入库金额", ["采购入库金额", "入库金额", "金额"])),
    # 退货数量非空 = 该行含退货。本批（2026-08）实测 1,134 行**全为空**（该月无退货），
    # 所以只用来「发现即拦」：非空 ⇒ 跳过 + 清单（`purchase_order_items.quantity` 有
    # `CHECK(quantity>0)`，负数进不去；退货怎么记是另一个口径，不能顺手猜）。
    ("retqty",   ("采购退货数量", ["采购退货数量", "退货数量"])),
    ("status",   ("订单状态", ["订单状态", "状态"])),
])
_PURCHASE_REQUIRED = ("no", "product", "qty", "dt")

# 收入单明细（「收入单明细表」导出）。一行 = 一个「收入类别」。
_INCOME = OrderedDict([
    ("dt",      ("单据时间", ["单据时间", "单据日期", "日期"])),
    ("otype",   ("单据类型", ["单据类型", "类型"])),
    ("no",      ("单据号",   ["单据号", "单据编号", "单号"])),
    ("contact", ("往来单位", ["往来单位", "结算单位", "供应商"])),
    ("cat",     ("收入类别", ["收入类别", "类别"])),
    ("emp",     ("员工",     ["员工", "经办人", "业务员"])),
    ("brand",   ("品牌",     ["品牌"])),
    ("status",  ("单据状态", ["单据状态", "状态"])),
    ("amount",  ("单据金额(元)", ["单据金额(元)", "单据金额", "金额"])),
])
_INCOME_REQUIRED = ("no", "otype", "amount", "dt")

# 费用单明细（「费用单明细表」导出）。一行 = 一个「费用类别」。
_EXPENSE = OrderedDict([
    ("dt",      ("单据时间", ["单据时间", "单据日期", "日期"])),
    ("otype",   ("单据类型", ["单据类型", "类型"])),
    ("no",      ("单据号",   ["单据号", "单据编号", "单号"])),
    ("contact", ("往来单位", ["往来单位", "结算单位", "供应商", "客户"])),
    ("cat",     ("费用类别", ["费用类别", "类别"])),
    ("emp",     ("员工",     ["员工", "经办人", "业务员"])),
    ("brand",   ("品牌",     ["品牌"])),
    ("status",  ("单据状态", ["单据状态", "状态"])),
    ("amount",  ("单据金额", ["单据金额", "金额"])),
])
_EXPENSE_REQUIRED = ("no", "otype", "amount", "dt")

# 🔴 单据类型 → (落库 `type`, 允许的单号前缀集合)。**双源互校**用：类型列与前缀不一致即 skip。
#    前缀实测取自 2026-08 三份真实导出（GYSR/XJSR、GYFY/KHFY/XJFY、采购 CD26）。
_TYPE_MAP = {
    "zhoupu_income": {
        "供应商收入单": ("supplier", ("GYSR",)),
        "客户收入单":   ("customer", ("KHSR",)),
        "内部收入单":   ("internal", ("XJSR",)),
    },
    "zhoupu_expense": {
        "供应商费用单": ("supplier", ("GYFY",)),
        "客户费用单":   ("customer", ("KHFY",)),
        "内部费用单":   ("internal", ("XJFY",)),
    },
}

# 🔴 内部单（收入 `XJSR` / 费用 `XJFY`）的「往来单位」列在舟谱里**一律是 `-`** ——
#    不是缺档案，是内部单本来就没有外部往来单位（实测 8 月收入 3 行 + 费用 96 行，100% 是 `-`）。
#    但 `contact_id` 是 NOT NULL，且**全新库**里这些表有 `REFERENCES contacts(id)` ⇒ 不能写 0。
#    ⇒ 统一挂到一个**显式命名的**档案上。理由：
#      · 报表里能一眼看出「这是内部单」，而不是孤儿行；
#      · 用户改名不用改代码；
#      · 找不到时**可见地 blocked**（见 `do_import_money`），绝不静默写 0。
#    ⚠️ 这个档案**不是自动建的**（沿用「不自动建档」红线）：缺失时那批内部单会被 blocked
#       并在缺漏清单里点名，由用户在档案页建一个同名档案即可。
_INTERNAL_CONTACT = "内部往来"

# 🔴 单据分侧开关。往这两个元组里加/减值即可，**不需要改任何逻辑** ——
#    这样「分几步放开」就落在**一处可审计、可回退的常量**上，而不是散在几个 if 里。
#
# ⚠️ 2026-09-30 更正（v313c）：M0.1 时我在这里记了两条「放开前的拦路石」，
#    **实测证明两条都记错了** —— 教训是「约束要看**库里的建表语句**，不能看代码里的 CREATE TABLE」：
#      ① 记的是「`receivables` 有 `CHECK(amount>=0)` ⇒ 客户费用单必崩」。
#         真相：`erp_db.py:1739` 的 `CREATE TABLE IF NOT EXISTS receivables` **确实**有该 CHECK，
#         但**生产/dev 的真实库里那张表是老版本建的、没有 CHECK**（`IF NOT EXISTS` 不会改它）
#         ⇒ 真实库**不崩**（会静默写入负数，这更危险）；只有**全新库**才会崩。
#         处置：导入侧一律 `post_ledger=False` ⇒ 根本不写应收/应付，这条分支走不到。
#      ② 记的是「`contacts` 外键开启 ⇒ `contact_id=0` 进不去」。
#         真相：三张单据表（`expense_orders` / `income_orders` / `receivables`）
#         `PRAGMA foreign_key_list` 实测**外键数全是 0**。`PRAGMA foreign_keys=ON` 是开了，
#         但**表里没声明 REFERENCES**，开关就无从生效 ⇒ `contact_id=0` 能写进去。
#         处置：**不能因为「现在能写」就写 0**（全新库有 REFERENCES 会崩，且 0 在报表里是孤儿行）
#         ⇒ 内部单显式挂到「内部往来」档案（见 `_INTERNAL_CONTACT`）。
#    ⇒ 一句话：代码要同时站得住「老库」和「全新库」，判据取**更严的那个**。
_ALLOW_TYPES = {
    # M0.2（v313c）放开：客户侧 + 内部侧。供应商侧在 M0.1 已验收。
    # 客户费用单是**与厂商对账强相关**的部分（向厂商申请费用核销时它是主体），
    # 内部单则是全量口径所需（金额最大：8 月 ¥186,443.68 / 96 行 / 79 单）。
    "zhoupu_income": ("supplier", "customer", "internal"),
    "zhoupu_expense": ("supplier", "customer", "internal"),
}

SPECS = {
    "zhoupu_sale":     {"label": "舟谱销售结算明细表", "fields": _SALE,
                        "required": _SALE_REQUIRED, "sheet": "销售结算明细表",
                        "family": "product"},
    "zhoupu_transfer": {"label": "舟谱调拨订单明细表", "fields": _TRANSFER,
                        "required": _TRANSFER_REQUIRED, "sheet": "调拨报表明细",
                        "family": "product"},
    "zhoupu_purchase": {"label": "舟谱采购单明细表", "fields": _PURCHASE,
                        "required": _PURCHASE_REQUIRED, "sheet": "采购明细",
                        "family": "product"},
    "zhoupu_income":   {"label": "舟谱收入单明细表", "fields": _INCOME,
                        "required": _INCOME_REQUIRED, "sheet": "收入单明细表",
                        "family": "money"},
    "zhoupu_expense":  {"label": "舟谱费用单明细表", "fields": _EXPENSE,
                        "required": _EXPENSE_REQUIRED, "sheet": "费用单明细表",
                        "family": "money"},
}

# 单据形态的对外文案（`/source-status` 卡片 + 报错提示共用，避免两处各写一份漂移）
_KIND_LIST = "销售结算明细表 · 调拨订单明细表 · 采购单明细表 · 收入单明细表 · 费用单明细表"

_NOISE_RE = re.compile(r"[\s（）()（）+到货发货单号下单，,：:、·*×xX\-—]")
_DOC_DATE_RE = re.compile(r"^[A-Za-z]+(\d{6})")

# v272：括号及括号内内容（`bare` 层用）。为什么单独一条：像「（新）」「（通路版）」
#       「（鸣鸣很忙5890）」这种后缀只是舟谱/系统各自加的注记，不是商品名的一部分。
_PAREN_RE = re.compile(r"\([^)]*\)|（[^）]*）|\[[^]]*\]|【[^】]*】")


def _clean(s):
    return _NOISE_RE.sub("", str(s or ""))


def _nkey(s):
    """归一化键一：抹掉**纯书写差异** —— 空格、`*`/`x`/`×`、全半角括号。

    v272 实测：系统里「简爱light …120克x24杯」、舟谱里是「…120克*24杯」，
    相似度 1.0 却因为连乘号写法不同一直匹配不上，被当成两个商品。"""
    return _clean(s)


def _tight(s):
    """只去空白（判断「是不是仅差空格的重复档案」用）。"""
    return re.sub(r"\s+", "", str(s or ""))


def _split_alias(raw):
    """拆 `contacts.alias`：分隔符同时认半角逗号 / 中文逗号 / 顿号 / 分号 / 竖线。

    v313：为什么认这么多种 —— 这个值是**人在界面上填**的，全角半角混用是必然的。
    只认半角逗号 ⇒ 填了顿号的人会遇到「明明填了却没生效」且**零报错**
    （同 v271 那类静默失效：用户根本不知道是自己分隔符用错了）。"""
    return [p.strip() for p in re.split(r"[,，、;；|]", str(raw or ""))]


def _bkey(s):
    """归一化键二：在 `_nkey` 基础上再去掉括号及括号内的注记。

    ⚠️ **只对商品用，对客户/门店绝不能用** —— 实测客户侧加这层会撞 28 组：
       「美联（保康店）」「美联（东津店）」… 去括号后全成了「美联」，
       会把不同门店静默并成一家（比不匹配危险得多）。商品侧实测 0 新增撞车。"""
    return _clean(_PAREN_RE.sub("", str(s or "")))


def _norm(s):
    """表头/单据号/人名统一比较口径：去首尾空白、去内部空格与换行。"""
    return re.sub(r"\s+", "", str(s or "").strip())


def _num(s):
    """舟谱的数量/单价一律是浮点表示的串（'3.0' '-27.0' '2.6167'）。
    空串/ '--' / '合计' 都要安全返回 None（不抛、也不当成 0 —— 那是把缺失静默变成 0）。"""
    t = re.sub(r"[,\s]", "", str(s or "").strip())
    if not t or t in ("--", "-", "—"):
        return None
    try:
        return float(t)
    except ValueError:
        return None


def _doc_date(no):
    """销售结算表**没有日期列** —— 日期只能从单据编号里解（`XSJS260924000065` → 2026-09-24）。

    实测 144,568 / 144,569 行可解（唯一的失败就是末尾那行「合计」）。
    🔴 这是唯一日期来源：编号规则一变就**静默失效**（所有单会落同一天），
       所以解不出来时返回 None 并让调用方跳过 + 记账，而不是猜个今天。"""
    m = _DOC_DATE_RE.match(str(no or "").strip())
    if not m:
        return None
    ymd = m.group(1)
    yy, mm, dd = int(ymd[:2]), int(ymd[2:4]), int(ymd[4:6])
    if not (1 <= mm <= 12 and 1 <= dd <= 31):
        return None
    return "20%02d-%02d-%02d" % (yy, mm, dd)


# ---------------------------------------------------------------------------
# 二、读表：找表头行 / 列绑定 / 流式产出行
# ---------------------------------------------------------------------------

def detect_file(fp):
    """判别是哪一种舟谱导出，并定位表头行。返回 (kind, sheet_name, header_row, headers)。

    为什么不写死「表头在第几行」：销售结算表在第 6 行、调拨表在第 5 行，
    而它俩的表头之上是「筛选条件块」，行数会随用户勾选的条件增减而变。
    ⇒ 判据取「哪一行的必需列命中最多」，而不是行数。"""
    wb = openpyxl.load_workbook(fp, read_only=True, data_only=True)
    try:
        names = wb.sheetnames
        # 先用 sheet 名缩小范围（两张表的 sheet 名各自固定且不同）
        cand_sheets = []
        for kind, spec in SPECS.items():
            if spec["sheet"] in names:
                cand_sheets.append((kind, spec["sheet"]))
        if not cand_sheets:
            for sn in names:
                cand_sheets.append((None, sn))
        best = None
        for kind, sn in cand_sheets:
            ws = wb[sn]
            ws.reset_dimensions()
            for i, row in enumerate(ws.iter_rows(max_row=15, values_only=True)):
                head = [_norm(c) for c in row]
                for k, spec in ([(kind, SPECS[kind])] if kind else list(SPECS.items())):
                    fields = spec["fields"]
                    hit = 0
                    for fld, (_, aliases) in fields.items():
                        for a in aliases:
                            if a in head:
                                hit += 1
                                break
                    if not best or hit > best[0]:
                        best = (hit, k, sn, i, list(row))
        if not best or best[0] < 3:
            raise ValueError("没找到舟谱表头（%s 五种都不匹配），请确认文件是舟谱导出的原表" % _KIND_LIST)
        hit, kind, sn, hr, headers = best
        # 复核：「必需列是否全中」。
        # 🔴 **先**试得分最高的那个 kind，只有它不满足时才按 SPECS 顺序去找别的。
        #    为什么不直接 `for k, spec in SPECS.items(): … break`（v313 之前的写法）：
        #    那等于「取 SPECS 声明顺序里第一个满足的」，一旦两个形态的表头有重叠列就会
        #    **把得分更高的形态判掉** —— 实测收入表头能同时满足 `_EXPENSE` 的 8 个字段。
        #    这与 v296「映射首个 `startswith` 命中即停 ⇒ 13 条被遮蔽」是同一类缺陷。
        headn = [_norm(c) for c in headers]
        for k in [kind] + [k2 for k2 in SPECS if k2 != kind]:
            spec = SPECS[k]
            if all(any(a in headn for a in spec["fields"][f][1]) for f in spec["required"]):
                kind = k
                break
        return kind, sn, hr, headers
    finally:
        wb.close()


def bind_columns(headers, spec):
    """把表头列绑到内部字段名。返回 {field: col_index}。

    同名列按 `fields` 的声明顺序「先到先得」，占用过的列不再被后面的字段认领 ——
    这样调拨表那两个「单位名称」不会双双认给同一个字段。"""
    headn = [_norm(c) for c in headers]
    used = set()
    bind = {}
    for fld, (_, aliases) in spec["fields"].items():
        for a in aliases:
            for i, h in enumerate(headn):
                if i in used:
                    continue
                if h == a:
                    bind[fld] = i
                    used.add(i)
                    break
            if fld in bind:
                break
    missing = [spec["fields"][f][0] for f in spec["required"] if f not in bind]
    if missing:
        raise ValueError("缺少必需的列：" + "、".join(missing))
    return bind


def iter_rows(fp, sheet, header_row, bind):
    """流式产出明细行 dict。**每次调用都重开工作簿**（用 generator 分段读）。"""
    wb = openpyxl.load_workbook(fp, read_only=True, data_only=True)
    try:
        ws = wb[sheet]
        ws.reset_dimensions()
        ncol = max(bind.values()) + 1
        for i, r in enumerate(ws.iter_rows(values_only=True)):
            if i <= header_row:
                continue
            vals = list(r)
            if len(vals) < ncol:
                continue
            yield i, vals
    finally:
        wb.close()


def row_get(vals, bind, fld):
    i = bind.get(fld)
    if i is None or i >= len(vals):
        return ""
    v = vals[i]
    return "" if v is None else v


# ---------------------------------------------------------------------------
# 三、参照数据解析（客户 / 商品 / 员工 / 仓库）
# ---------------------------------------------------------------------------

class RefIndex(object):
    """一次性把 tenants 库里的参照数据读入内存，避免逐行查库（15 万行 × 4 次查询会很慢）。"""

    def __init__(self, db):
        self.prods = []
        self.by_bar = {}
        self.by_name = {}
        for r in db.execute(
                "SELECT id,name,spec,unit,barcode FROM products "
                "WHERE COALESCE(is_active,1)=1"):
            p = {"id": r["id"], "name": str(r["name"] or "").strip(),
                 "unit": str(r["unit"] or "").strip(),
                 "barcode": str(r["barcode"] or "").strip()}
            self.prods.append(p)
            if p["barcode"]:
                # 同一条码在系统里可能挂了多行（实测 9 组）⇒ 先到先得，且**下游会再判单位**
                self.by_bar.setdefault(p["barcode"], p)
            self.by_name.setdefault(p["name"], p)

        self.cust, self.emp, self.sup, self.wh, self.person = {}, {}, {}, {}, {}
        # v313c：任意类型档案的「名字 → id」（内部单挂「内部往来」要用 —— 它既不是客户也不是供应商，
        #   `cust_id` / `sup_id` 都找不到）。**先到先得**；撞名时按 `supplier → customer → 其它`
        #   的优先级见下方赋值处，保证取到的是稳定的一个。
        self.any_id = {}
        # v313 别名池：`{type: {别名: 档案id}}`。`amb_alias` 记被作废的（撞车）别名，供诊断。
        self._alias, self.amb_alias = {}, set()
        # v313：别名列。`contacts.alias` 由迁移 `v313_contact_alias` 加，**但这个库可能还没跑迁移**
        #   （例如生产先写值、代码后上线）。不探测直接用会在旧库上抛 `no such column` ⇒
        #   整个导入模块挂掉。所以先 PRAGMA，没有就退化成「不支持别名」——
        #   ⚠️ 退化时**不要静默**：`self.has_alias=False` 会让别名全部失效，属「口径变窄」，
        #   由 `_note_missing` 的缺漏清单自然暴露（那几张单会照旧出现在清单里）。
        self.has_alias = any(x[1] == "alias" for x in db.execute("PRAGMA table_info(contacts)"))
        _sql = ("SELECT id,name,type,COALESCE(alias,'') AS alias FROM contacts"
                if self.has_alias else
                "SELECT id,name,type,'' AS alias FROM contacts")
        for r in db.execute(_sql + " WHERE COALESCE(is_active,1)=1"):
            nm = str(r["name"] or "").strip()
            if not nm:
                continue
            self.person.setdefault(nm, r["type"])
            # v313c：供应商/客户优先占位（它们是精确池的成员，取到的一定是同一个 id，
            #   避免 `any_id` 与 `sup_id`/`cust_id` 对同一个名字给出两个答案）。
            if r["type"] in ("supplier", "customer"):
                self.any_id[nm] = r["id"]
            else:
                self.any_id.setdefault(nm, r["id"])
            if str(r["alias"] or "").strip():
                for a in _split_alias(r["alias"]):
                    if not a:
                        continue
                    pool = self._alias.setdefault(r["type"], {})
                    # 🔴 撞车即作废：同一个别名被两个不同档案声明 ⇒ 一定是有人在档案里填错了，
                    #    这时「猜一个」比「不认」危险得多（静默串数据）。作废后该别名退回匹配不上，
                    #    那几张单会出现在缺漏清单里让人看一眼 —— 与 `_uniq_index` 同一条纪律。
                    if a in pool and pool[a] != r["id"]:
                        self.amb_alias.add((r["type"], a))
                        pool.pop(a, None)
                    elif a not in pool:
                        pool[a] = r["id"]
            if r["type"] == "customer":
                self.cust.setdefault(nm, r["id"])
            elif r["type"] == "employee":
                self.emp.setdefault(nm, r["id"])
            elif r["type"] == "supplier":
                # v313：采购的「供应商」、收入/费用的「往来单位」都落到这里。
                # 原先只索引 customer / employee ⇒ 供应商**全被丢掉**（对账的四类单据里
                # 三类都挂在供应商上，漏了这一步会让它们 100% 进「匹配不上」）。
                self.sup.setdefault(nm, r["id"])
        for r in db.execute("SELECT id,name,is_default FROM warehouses"):
            self.wh[str(r["name"] or "").strip()] = r["id"]
            if r["is_default"]:
                self.wh.setdefault("__default__", r["id"])
        # v272：归一化索引。建索引时**撞车即作废** —— 见 `_uniq_index`。
        self.by_nkey, self.amb_nkey = self._uniq_index(
            (_nkey(p["name"]), p, p["id"], p["name"]) for p in self.prods)
        self.by_bkey, self.amb_bkey = self._uniq_index(
            (_bkey(p["name"]), p, p["id"], p["name"]) for p in self.prods)
        self.cust_nkey, self.amb_cust = self._uniq_index(
            (_nkey(nm), i, i, nm) for nm, i in self.cust.items())
        # 🔴 只到 `nkey` 为止：**不建 `bkey`**（去括号会把「美联（保康店）」「美联（东津店）」
        #    并成同一个「美联」—— 实测 28 组撞车，是不同门店，静默串数据比不匹配危险得多）。
        self.emp_nkey, self.amb_emp = self._uniq_index(
            (_nkey(nm), i, i, nm) for nm, i in self.emp.items())
        # v313 供应商侧同一条纪律：只到 `nkey`，**不建 `bkey`**。
        #   为什么这条对供应商也成立：供应商名里同样有「（福宝低温）」「（湖北恒滋）」这类
        #   注记，而去括号会把「蒙牛酸奶」与「蒙牛酸奶（湖北恒滋）」并成一家 —— 实测
        #   2026-08 采购明细里两者**同时存在**（706 行 / 4 行），是不同签约主体。
        self.sup_nkey, self.amb_sup = self._uniq_index(
            (_nkey(nm), i, i, nm) for nm, i in self.sup.items())
        self.fallback_wh = self.wh.get("总仓") or self.wh.get("__default__") or 1
        self._twin = {}

    @staticmethod
    def _uniq_index(pairs):
        """建 {归一化键: 值}，**凡撞车的键一律作废**。

        为什么这么保守：归一化本质是抹掉差异，抹少了修不好、抹多了会把两个不同档案
        并成一个（静默串数据，且不报错）。撞车就是「抹过头」的**证据**，
        这时宁可退回「匹配不上 → 出现在缺漏清单里让人看一眼」，也不冒串数据的险。"""
        idx, amb = {}, set()
        for k, v, vid, orig in pairs:
            if not k:
                continue
            cur = idx.get(k)
            if cur is None:
                idx[k] = (v, vid, orig)
                continue
            if vid == cur[1]:
                continue
            if _tight(cur[2]) == _tight(orig):
                # 不是「抹过头」，是系统里**本来就有两份只差空格的重复档案**（实测 5 组）。
                # 这种取 id 小的那个 —— 稳定，且不会因为我们这一层改动让它们从「能匹配」变「不能」。
                if vid < cur[1]:
                    idx[k] = (v, vid, orig)
            else:
                amb.add(k)
        for k in amb:
            idx.pop(k, None)
        return {k: v for k, (v, vid, _o) in idx.items()}, amb

    def _sim(self, a, b):
        import difflib
        return difflib.SequenceMatcher(None, _clean(a), _clean(b)).ratio()

    def cust_id(self, name):
        """客户：**别名 → 名称精确 → 归一化**（v272）。**到此为止，不去括号** —— 理由见 `_uniq_index`。

        🔴 v313 别名为什么排在**最前面**：别名是人工逐条确认过的**业务事实**（「这两家其实是一家」），
        可信度最高；而归一化是**模糊推断**。顺序反了会出现「人工确认过的别名被模糊匹配抢走」——
        那正是别名存在的意义被抵消。"""
        nm = str(name or "").strip()
        return (self._alias.get("customer", {}).get(nm)
                or self.cust.get(nm)
                or self.cust_nkey.get(_nkey(name)))

    def emp_id(self, name):
        """员工 / 调入仓对应的人：**别名 → 精确 → 归一化**。理由同 `cust_id`。"""
        nm = str(name or "").strip()
        return (self._alias.get("employee", {}).get(nm)
                or self.emp.get(nm)
                or self.emp_nkey.get(_nkey(name)))

    def sup_id(self, name):
        """供应商（v313）：采购的「供应商」、收入/费用的「往来单位」都用它。

        与 `cust_id` 同一纪律：**别名 → 精确 → 归一化**，**到此为止、不去括号**。

        🔴 为什么供应商侧**必须**有别名这一层而归一化救不了：
           `蒙牛酸奶（湖北恒滋）` 若走归一化（哪怕只是去括号）就会并进 `蒙牛酸奶`，
           而这两个在 2026-08 采购明细里**同时存在**（4 行 / 706 行），是两个签约主体
           （福宝 / 恒滋两个户头）⇒ 恒滋的 ¥11,832 会**静默挂到福宝账上，零报错**。
           别名是唯一能表达「这两个不是一家、但那个写法就是这家」的机制。"""
        nm = str(name or "").strip()
        return (self._alias.get("supplier", {}).get(nm)
                or self.sup.get(nm)
                or self.sup_nkey.get(_nkey(name)))

    def contact_id_for(self, btype, name):
        """按**单据类型**解析往来单位（v313c，M0.2）。

        🔴 为什么不能一律 `sup_id()`：M0.1 时只有这一条路，能跑是因为只导供应商侧。
           放开客户侧后，客户名会被拿去**供应商池**里找 ⇒ 100% 落空，
           78 张客户费用单会整批出现在「匹配不上」里，看起来像「客户档案全缺」，
           实际是**找错了池子**（这类假象最难自查，因为清单里的名字确实都在）。

        · `supplier` → 供应商池（别名 → 精确 → 归一化）
        · `customer` → 客户池（同 `cust_id` 纪律）
        · `internal` → 内部单无外部往来单位 ⇒ 挂 `_INTERNAL_CONTACT` 指定的档案
        """
        if btype == "internal":
            return self.any_id.get(_INTERNAL_CONTACT)
        nm = str(name or "").strip()
        if btype == "customer":
            return self.cust_id(nm)
        return self.sup_id(nm)

    def product(self, name, barcode, unit):
        """返回 (product, note)。note ∈ {'', 'twin', 'unit_mismatch'}。

        回落链：**条码 → 名称 → v272 归一化名称 → v272 去括号注记 → 孪生正式档案**。
        「孪生」这一步不是我发明的：系统里同一件商品常有「简称档案」（unit 是中单位、
        换算比是空的，但舟谱条码挂在它身上）和「正式档案」（unit 与舟谱一致、换算齐全）两份，
        用户拍板记到正式档案 ⇒ 所以当条码命中的档案单位跟舟谱对不上时，去找同名的正式档案。

        🔴 归一化那两层（v272）为什么必须有，且必须**放在名称精确之后**：
           实测 103 个「匹配不上」里有 5 个其实是同一个商品 —— 只是舟谱写 `*`、系统写 `x`
           （相似度 1.0），或一方多了「（新）」「（通路版）」这种注记。
           不修这层就只能靠**建档**去绕，那等于在系统里为同一件商品造第二份档案（数据分裂）。"""
        p = self.by_bar.get(_norm(barcode)) if barcode else None
        note = ""
        if p is None:
            p = self.by_name.get(str(name or "").strip())
        if p is None:
            p = self.by_nkey.get(_nkey(name))
            note = "norm" if p else ""
        if p is None:
            p = self.by_bkey.get(_bkey(name))
            note = "norm" if p else ""
        if p is None:
            return None, "miss"
        if p["unit"] == unit:
            return p, note
        key = (p["id"], _clean(name), unit)
        if key in self._twin:
            tw = self._twin[key]
            return (tw, "twin") if tw else (None, "unit_mismatch")
        best, bs = None, 0.0
        for q in self.prods:
            if q["id"] == p["id"] or q["unit"] != unit:
                continue
            s = self._sim(name, q["name"])
            if s >= 0.55 and s > bs:
                best, bs = q, s
        self._twin[key] = best
        return (best, "twin") if best else (None, "unit_mismatch")


# ---------------------------------------------------------------------------
# 四、核心：流式解析 → 按单据切块 → 逐单入库
# ---------------------------------------------------------------------------

def _person_hint(ref, who):
    """给「匹配不上」附一句**能照着做**的提示。

    为什么要多这一句：缺漏清单里有两类完全不同的事，用户看不出区别就没法行动 ——
      ① 系统里压根没这个人（要建档）
      ② 有同名的**另一种**档案（客户↔员工错位，只需补一条）
    另外像「临期仓 / 总仓」这种**本来就不是业务员仓**的也会走到这里 —— 那些是正常的，
    不该跟「需要补档案」混成同一句，否则用户会白补一堆员工档案。"""
    t = ref.person.get(who)
    if t == "customer":
        return "（有同名客户档案、缺员工档案）"
    if t == "employee":
        return "（有同名员工档案、缺客户档案）"
    if t:
        return "（档案类型是 %s）" % t
    return "（系统里没有这个人）"


def _flush_order(conn, kind, order_no, head, items, stats, fail):
    """把攒好的一张单写进库。按 `kind` 派发到对应的落库函数。

    v313：原先写死调 `sale_order_create`（只服务销售/调拨）；现在四类形态各走各的。
    `fail(reason, key, n_lines, detail)` 把失败**记进缺漏清单** ——
    v313 之前这里收到的是个一次性的 `[]` ⇒ 建单失败只累加 `stats['orders_failed']`，
    用户看不到**是哪几张单**失败（「报告比数据本身更危险」，同文件头 v271 那段）。
    """
    if not items:
        stats["orders_empty"] += 1
        return
    try:
        if kind == "zhoupu_transfer" or kind == "zhoupu_sale":
            from db.queries.sales import sale_order_create
            res = sale_order_create(
                head["customer_id"], items,
                warehouse_id=head["warehouse_id"], note=head["note"],
                operator_id=head.get("operator_id", ""), driver_id=head.get("driver_id", ""),
                order_date=head["order_date"], status="signed",
                order_no=order_no, order_type=head["order_type"],
                skip_credit_check=True,   # 外部已发生的单据不该再过赊账额度
                db_conn=conn, skip_entity_log=True,
            )
        elif kind == "zhoupu_purchase":
            from db.queries.purchases import purchase_order_create
            res = purchase_order_create(
                head["supplier_id"], items,
                warehouse_id=head["warehouse_id"], note=head["note"],
                operator_id=head.get("operator_id", ""),
                order_no=order_no, order_date=head["order_date"],
                # 🔴 显式 status='received'：舟谱「订单状态=已完成」+ 该行有入库数量 ⇒ 已收货是事实。
                #    不这么传的话默认逻辑会按金额阈值判成 `pending_approval`，
                #    62 张历史单会在待审批列表里堆一屏，且 `get_pnl()` 不认它们。
                status=head.get("status") or "received",
                db_conn=conn,
                # v403：落来源，供进销存列表如实区分「舟谱导入单」与「界面自建单」。
                source="zhoupu",
            )
        elif kind == "zhoupu_income":
            from db.queries.finance import income_order_create
            res = income_order_create(
                # 🔴 v313c：M0.1 时写死 "supplier"（那时只导供应商侧）。现在按单据类型走 ——
                #    否则客户收入单 / 内部收入单会被**当成供应商单落库**，type 列全错。
                head.get("type") or "supplier", head["contact_id"], head["amount"],
                category_id=0, note=head["note"], operator_id=head.get("operator_id", ""),
                order_no=order_no, order_date=head["order_date"],
                db_conn=conn,
                # 🔴 post_ledger=False：这批是**已结算的历史单据**，重新生成往来账会污染账龄。
                post_ledger=False,
            )
        elif kind == "zhoupu_expense":
            from db.queries.finance import expense_order_create
            res = expense_order_create(
                # 同上：按单据类型落 `type`（客户费用单 / 内部费用单不能再写成 supplier）。
                head.get("type") or "supplier", head["contact_id"], head["amount"],
                category_id=0, note=head["note"], operator_id=head.get("operator_id", ""),
                brand=head.get("brand", ""),
                order_no=order_no, order_date=head["order_date"],
                db_conn=conn, post_ledger=False,
            )
        else:
            raise ValueError("未知的舟谱单据形态：%s" % kind)
    except Exception as e:
        stats["orders_failed"] += 1
        fail("建单失败", order_no, len(items), str(e)[:180])
        return
    if res.get("existed"):
        stats["orders_existed"] += 1
    elif res.get("error"):
        stats["orders_failed"] += 1
        fail("建单被拒", order_no, len(items), str(res.get("error"))[:180])
    else:
        stats["orders_created"] += 1
        stats["lines_created"] += len(items)


def do_import(conn, ref, fp, kind, sheet, header_row, bind, dry_run=False,
              progress=None, commit_every=0, stop_cb=None):
    """流式扫描文件，按单据编号切块，逐单入库（dry_run=True 时只统计不写库）。

    v271 三个只为后台任务服务的参数（同步调用时全不传，行为与原来完全一致）：
      · `progress(lines, orders)` —— 每 500 行回调一次，用来更新任务进度
      · `commit_every`            —— 每 N 张单提交一次（**长事务变短**，别把全站堵死）
      · `stop_cb()`               —— 用户点「中止」时返回 True ⇒ 在**单据边界**停下来
        （不在行中间停：一张单的明细必须整张进或整张不进，否则会出现半张单）"""
    stats = {"orders_total": 0, "orders_created": 0, "orders_existed": 0,
             "orders_failed": 0, "orders_empty": 0, "orders_blocked": 0,
             "lines_total": 0, "lines_created": 0, "lines_skipped": 0,
             "commits": 0, "aborted": False}
    missing_map = OrderedDict()   # (reason,key) -> {lines, sample}
    warn_map = OrderedDict()
    # 🔴 `cur_blocked` 不能省：一张单据的第一行就撞上「客户/调入仓匹配不上」时，
    #    这张单**整张都没有落脚点**（customer_id 是 NOT NULL）。早期版本在这里把 `cur_no` 置空，
    #    结果这张单再也不会被 flush ⇒ **从统计里凭空消失**（实测 22,441 张只报了 21,824 张）。
    #    报告比数据本身更危险 —— 差的那 617 张在报表上表现为「从来没发生过」，没人会去查。
    #    正确做法：整单标记为 blocked，**照样计入 orders_total**，并归入 orders_blocked 单独可见。
    cur_no, cur_items, cur_head, cur_blocked = None, [], None, None
    dmin = dmax = None
    n_flush = 0   # 已 flush 的单据数（用于分批 commit）

    def _note_missing(reason, key, sample=""):
        k = (reason, key)
        e = missing_map.get(k)
        if e is None:
            e = missing_map[k] = {"reason": reason, "key": key, "lines": 0, "sample": sample}
        e["lines"] += 1
        stats["lines_skipped"] += 1

    def _note_warn(reason, key, sample=""):
        k = (reason, key)
        e = warn_map.get(k)
        if e is None:
            e = warn_map[k] = {"reason": reason, "key": key, "lines": 0, "sample": sample}
        e["lines"] += 1

    def _fail(reason, key, n_lines, detail=""):
        """**整单**失败记账。`lines` 按该单的明细行数计（不是 1）—— 否则缺漏清单里的
        「影响多少行」会严重低估，用户据此判断要不要处理会判断错。"""
        n = max(int(n_lines or 0), 1)
        k = (reason, key)
        e = missing_map.get(k)
        if e is None:
            e = missing_map[k] = {"reason": reason, "key": key, "lines": 0, "sample": detail}
        e["lines"] += n
        stats["lines_skipped"] += n

    transfer = (kind == "zhoupu_transfer")
    purchase = (kind == "zhoupu_purchase")

    for i, vals in iter_rows(fp, sheet, header_row, bind):
        no = _norm(row_get(vals, bind, "no"))
        # 「合计」尾行 / 空行：单据编号那一列写的是"合计"，长度远短于真编号
        if not no or len(no) < 6:
            continue
        stats["lines_total"] += 1
        if progress and stats["lines_total"] % 500 == 0:
            progress(stats["lines_total"], stats["orders_total"])

        if no != cur_no:
            if cur_no is not None:
                stats["orders_total"] += 1
                if cur_blocked:
                    stats["orders_blocked"] += 1
                elif not dry_run:
                    _flush_order(conn, kind, cur_no, cur_head, cur_items, stats, _fail)
                    n_flush += 1
                    # 🔴 分批提交：不这么做，一次 4 分钟的写事务会把全站写操作堵到超时。
                    if commit_every and n_flush % commit_every == 0:
                        conn.commit()
                        stats["commits"] += 1
                elif cur_items:
                    stats["orders_created"] += 1
                    stats["lines_created"] += len(cur_items)
                else:
                    # 🔴 预览时「整单一行都没匹配上」也必须记账。不记的话这张单在报告里
                    #    **既不是 created 也不在 missing/blocked 里**，表现为「从来没发生过」——
                    #    用户拿 orders_total 去对厂家的单据张数就会发现差了几张却找不到人去问。
                    #    （落库路径由 `_flush_order` 记 `orders_empty`，这里补的是预览路径。）
                    stats["orders_empty"] += 1
                if stop_cb and stop_cb():
                    stats["aborted"] = True
                    cur_no, cur_items, cur_head, cur_blocked = None, [], None, None
                    break
            cur_no, cur_items, cur_head, cur_blocked = no, [], None, None
        if cur_blocked:
            # 同单据的后续行不必再重复解析，直接按同一个原因记账
            _note_missing(cur_blocked[0], cur_blocked[1], str(row_get(vals, bind, "product") or "").strip())
            continue

        qty = _num(row_get(vals, bind, "qty"))
        unit = _norm(row_get(vals, bind, "unit"))
        pname = str(row_get(vals, bind, "product") or "").strip()
        barcode = _norm(row_get(vals, bind, "barcode"))

        # --- 调拨单：状态不是「已入库」= 货还没出库 ⇒ 不计提货 ---
        if transfer:
            st = _norm(row_get(vals, bind, "status"))
            if st and st != "已入库":
                _note_missing("调拨单未出库（状态=%s）" % st, no, pname)
                continue
            if qty is None:
                _note_missing("调拨单无出库数量", no, pname)
                continue

        # --- 采购明细的两条前置检查（v313）---
        if purchase:
            # ① 退货行：`purchase_order_items.quantity` 有 `CHECK(quantity>0)`，负数进不去；
            #    「退货怎么记」是另一个口径（冲减？独立退单？），**不能顺手猜** ⇒ 发现即拦。
            #    本批（2026-08）实测 1,134 行退货数量**全为空**，所以正常情况下这里一条都不会命中。
            retq = _num(row_get(vals, bind, "retqty"))
            if retq:
                _note_missing("采购退货行（退货数量=%s）本批不导入" % retq, no, pname)
                continue
            # ② 单位一致性：同名列「单位名称」的第 1 个（订单单位，绑在 `unit`）与
            #    第 2 个（采购入库单位，绑在 `_unit_in`）必须一致。
            #    不一致 ⇒ 跳过 + 清单，**不猜**：数量取自入库数量而单位若来自订单，
            #    就等于存了一个自相矛盾、无法自证的数字。
            u_in = _norm(row_get(vals, bind, "_unit_in"))
            if u_in and unit and u_in != unit:
                _note_missing("入库单位(%s)≠订单单位(%s)，需人工确认" % (u_in, unit), no, pname)
                continue

        if qty is None:
            _note_missing("数量缺失或非数字", no, pname)
            continue
        if purchase and int(round(qty)) <= 0:
            _note_missing("采购入库数量≤0（本模块只记实收正数；退货见「采购退货数量」列）", no, pname)
            continue

        # --- 商品匹配（含孪生正式档案回落）---
        prod, note = ref.product(pname, barcode, unit)
        if prod is None:
            _note_missing("商品匹配不上（%s）" % ("条码+名称都查不到" if note == "miss"
                                             else "单位对不上且无同名正式档案"), pname, barcode or pname)
            continue
        if note == "twin":
            _note_warn("已改挂正式档案（原档案单位=%s）" % (
                (ref.by_bar.get(_norm(barcode)) or {}).get("unit", "?")), pname)
        elif note == "norm":
            # 归一化是「抹掉差异后才对上」⇒ 必须让用户看得见抹了哪些，好抽查有没有认错。
            _note_warn("按归一化名称认出（写法有出入）", pname,
                       "舟谱「%s」→ 系统「%s」" % (pname, prod["name"]))

        price = _num(row_get(vals, bind, "price")) if "price" in bind else None
        if price is None:
            price = 0.0
        q = int(round(qty)) if abs(qty - round(qty)) < 1e-6 else qty
        _item = {"product_id": prod["id"], "quantity": q, "unit_price": price}
        if purchase:
            # 🔴 金额用舟谱给的**列值**（`采购入库金额`），不用 `q×price` 现算：
            #    实测全表 `Σ(数量×价) = 936,604.87` vs `Σ(列值) = 936,599.78`，差 ¥5.09（45 行）。
            #    金额对账要的是「厂家的数」，差一分就是一行假差异。
            _amt = _num(row_get(vals, bind, "amount"))
            if _amt is not None:
                _item["amount"] = _amt
            _item["unit"] = unit      # 原始单位持久化（`purchase_order_items.unit`，v313 新增列）
        cur_items.append(_item)

        if cur_head is None:
            # 🔴 日期来源按形态分派。采购**必须**取「单据时间」列：
            #    实测 `CD260901000001` 的单据时间是 `2026-08-31`，而单号内编的是 `260901`（9/1）
            #    —— 按单号取日期会把这批 8 月单错归到 9 月（期次错位），
            #    而 `_doc_date` 对不上时**只会让整单进「日期无法确定」清单**，不会报错。
            if transfer or purchase:
                d = str(row_get(vals, bind, "dt") or "")[:10]
            else:
                d = _doc_date(no)
            if not d or len(d) < 8:
                cur_blocked = ("单据日期无法确定", no)
                _note_missing(cur_blocked[0], cur_blocked[1], pname)
                cur_items = []
                continue
            if transfer:
                in_wh = str(row_get(vals, bind, "wh_in") or "").strip()
                who = re.sub(r"仓$", "", in_wh)
                cid = ref.emp_id(who)
                if not cid:
                    cur_blocked = ("调入仓找不到对应员工" + _person_hint(ref, who), who or in_wh)
                    _note_missing(cur_blocked[0], cur_blocked[1], pname)
                    cur_items = []
                    continue
                wid = ref.wh.get(in_wh)
                if not wid:
                    wid = ref.fallback_wh
                    _note_warn("调入仓未建档，已回退默认仓", in_wh, pname)
                agent = str(row_get(vals, bind, "agent") or "").strip()
                cur_head = {"customer_id": cid, "warehouse_id": wid,
                            "order_type": "transfer", "operator_id": who,
                            "driver_id": agent,
                            "note": "舟谱调拨单:%s%s" % (no, (" | 经办人:" + agent) if agent else ""),
                            "order_date": d + " 00:00:00"}
            elif purchase:
                # v313 采购：挂**供应商**（`purchase_orders.supplier_id`）。
                sname = str(row_get(vals, bind, "supplier") or "").strip()
                sid_ = ref.sup_id(sname)
                if not sid_:
                    cur_blocked = ("供应商在系统里找不到" + _person_hint(ref, sname), sname)
                    _note_missing(cur_blocked[0], cur_blocked[1], pname)
                    cur_items = []
                    continue
                wname = str(row_get(vals, bind, "warehouse") or "").strip()
                wid = ref.wh.get(wname)
                if not wid:
                    # 仓库匹配不上 ⇒ 回退默认仓（不为此丢一张单），但出告警清单（同销售单纪律）
                    wid = ref.fallback_wh
                    if wname:
                        _note_warn("仓库未建档，已回退默认仓", wname, pname)
                ops = str(row_get(vals, bind, "agent") or "").strip()
                cur_head = {"supplier_id": sid_, "warehouse_id": wid,
                            "operator_id": ops,
                            # `status` 由 `_flush_order` 兜底成 'received'；这里显式写上便于阅读。
                            "status": "received",
                            "note": "舟谱采购单:%s%s" % (no, (" | 经办人:" + ops) if ops else ""),
                            "order_date": d + " 00:00:00"}
            else:
                cname = str(row_get(vals, bind, "customer") or "").strip()
                cid = ref.cust_id(cname)
                if not cid:
                    cur_blocked = ("客户在系统里找不到" + _person_hint(ref, cname), cname)
                    _note_missing(cur_blocked[0], cur_blocked[1], pname)
                    cur_items = []
                    continue
                wname = str(row_get(vals, bind, "warehouse") or "").strip()
                wid = ref.wh.get(wname)
                if not wid:
                    wid = ref.fallback_wh
                    if wname:
                        _note_warn("仓库未建档，已回退默认仓", wname, pname)
                ops = str(row_get(vals, bind, "ops") or "").strip()
                cur_head = {"customer_id": cid, "warehouse_id": wid,
                            "order_type": "self_pickup", "operator_id": ops,
                            "note": "舟谱单据:%s" % no,
                            "order_date": d + " 00:00:00"}
            if dmin is None or d < dmin:
                dmin = d
            if dmax is None or d > dmax:
                dmax = d

    if cur_no is not None:
        stats["orders_total"] += 1
        # 🔴 尾单也要判 `cur_blocked`：循环内的 flush 判了，尾部原先没判 ⇒ 文件里**最后一张**
        #    被 blocked 的单会被当成 `orders_empty`（而不是 `orders_blocked`），
        #    于是「有几张单没进来」的读数少一张，用户按它核对会以为全进来了。
        if cur_blocked:
            stats["orders_blocked"] += 1
        elif not dry_run:
            _flush_order(conn, kind, cur_no, cur_head, cur_items, stats, _fail)
            n_flush += 1
        elif cur_items:
            stats["orders_created"] += 1
            stats["lines_created"] += len(cur_items)
        else:
            stats["orders_empty"] += 1   # 同循环内：预览时整单一行都没匹配上也要记账
    if not dry_run and n_flush:
        # 收尾提交（aborted 也要提交：已 flush 的都是完整单据，不该丢）
        conn.commit()
        stats["commits"] += 1

    return {
        "kind": kind,
        "label": SPECS[kind]["label"],
        "sheet": sheet,
        "header_row": header_row + 1,
        "date_from": dmin, "date_to": dmax,
        "stats": stats,
        "missing": sorted(missing_map.values(), key=lambda x: -x["lines"]),
        "warnings": sorted(warn_map.values(), key=lambda x: -x["lines"]),
    }


def _money_note(head, order_no):
    """收入/费用单的 `note`：把**无法落进列**的信息原样留档，不丢也不猜。

    · 类别原文：`income_orders` 没有明细行表 ⇒ 一单多类别表达不了，只能进备注
    · 舟谱状态：`status` 列是**收付状态**（默认 'unpaid'），而「已审核」是**审批状态** ——
      写进去会让账龄逻辑当成「已收款」（静默错账）⇒ 只留在备注里备查
    · 员工：目标表里 `employee_id` 是 TEXT 且语义未确认（存 id 还是姓名？）⇒ 不猜，进备注
    """
    parts = ["舟谱%s:%s" % (head.get("otype", ""), order_no)]
    if head.get("cats"):
        parts.append("类别:" + " / ".join(head["cats"]))
    if head.get("emp"):
        parts.append("员工:" + head["emp"])
    if head.get("zstatus"):
        parts.append("舟谱状态:" + head["zstatus"])
    return " | ".join(parts)


def do_import_money(conn, ref, fp, kind, sheet, header_row, bind, dry_run=False,
                    progress=None, commit_every=0, stop_cb=None):
    """收入单 / 费用单明细表的落库循环（v313）。

    为什么**单开一条路**而不是往 `do_import` 里塞分支 —— 三处结构差异：
      ① **没有商品明细**：一行就是一个「收入类别 / 费用类别」，没有 product/qty/price
      ② **要按单号汇总金额**：同单号可能有多行（实测收入 `GYSR2609090001` = 5 行 ⇒ 1 张单），
         而落库是「**一单一条记录**」（`income_orders` 没有明细行表）
      ③ **要按单据类型分流**：一份文件里混着供应商/客户/内部三类，M0.1 只放行供应商侧

    ⚠️ 与 `do_import` 不同，这里**不依赖「同单号的行连续」**（按单号聚到 dict，顺序无关）。
       实测 158 单确实全连续，但不把结论建在这个巧合上。
    """
    stats = {"orders_total": 0, "orders_created": 0, "orders_existed": 0,
             "orders_failed": 0, "orders_empty": 0, "orders_blocked": 0,
             "lines_total": 0, "lines_created": 0, "lines_skipped": 0,
             "commits": 0, "aborted": False}
    missing_map = OrderedDict()
    warn_map = OrderedDict()
    tmap = _TYPE_MAP.get(kind, {})
    allowed = _ALLOW_TYPES.get(kind, ())
    cur_no, cur_rows, cur_head, cur_blocked = None, [], None, None
    dmin = dmax = None
    n_flush = 0

    def _note_missing(reason, key, sample=""):
        k = (reason, key)
        e = missing_map.get(k)
        if e is None:
            e = missing_map[k] = {"reason": reason, "key": key, "lines": 0, "sample": sample}
        e["lines"] += 1
        stats["lines_skipped"] += 1

    def _note_warn(reason, key, sample=""):
        k = (reason, key)
        e = warn_map.get(k)
        if e is None:
            e = warn_map[k] = {"reason": reason, "key": key, "lines": 0, "sample": sample}
        e["lines"] += 1

    def _fail(reason, key, n_lines, detail=""):
        n = max(int(n_lines or 0), 1)
        k = (reason, key)
        e = missing_map.get(k)
        if e is None:
            e = missing_map[k] = {"reason": reason, "key": key, "lines": 0, "sample": detail}
        e["lines"] += n
        stats["lines_skipped"] += n

    # 🔴 在**进入落库路径之前**就被挡下的单号（与落库路径**不相交**：这些行一律 `continue`，
    #    从不成为 `cur_no`）⇒ 可独立计数，不会与 `_flush_cur` 重复。
    pre_blocked = set()

    def _pre_block(no, bucket):
        """整单在落库路径之外被挡下时记账（**一个单号只记一次**）。

        🔴 不记的后果**不是「少一个数字」**，而是：
           这张单会**同时**从 `orders_total` 与各分项里消失 ⇒ 会计恒等式
           `created+existed+failed+empty+blocked == orders_total` **两边同时为空、
           照样成立却失去判别力** ⇒ 探针会认同 bug。

        实测（v313 首次全绿但实际是假绿）：收入明细表真实 **6 张单**（3 供应商 + 3 内部），
           旧写法（过滤后才计数）报 `orders_total=3`，而恒等式"通过"。
           费用表更甚：真实 **158 张单**，旧写法只报 1 张。
        """
        if no in pre_blocked:
            return
        pre_blocked.add(no)
        stats["orders_total"] += 1
        stats[bucket] += 1

    def _flush_cur():
        """收一张单：**先判 blocked / 空，再决定落库还是记账**。返回是否真的走了落库。

        🔴 判 blocked 必须在最前，两个理由（都不是理论问题，实测都撞到过）：
           ① 阻塞单的 `cur_head` 是 `None`（没有落脚点），直接进落库分支会 `TypeError`；
           ② 若不判，它会**悄悄计入 `orders_created`** —— 预览读数凭空多出几张单，
              而用户是拿这个数去核对「厂家给了我几张单」的。
        """
        stats["orders_total"] += 1
        if cur_blocked is not None:
            stats["orders_blocked"] += 1
            return False
        if cur_head is None:
            # 理论上到不了（blocked 分支已 return），保留兜底以便将来改动时不静默。
            stats["orders_empty"] += 1
            return False
        if not dry_run:
            cur_head["note"] = _money_note(cur_head, cur_no)
            _flush_order(conn, kind, cur_no, cur_head, cur_rows, stats, _fail)
        else:
            stats["orders_created"] += 1
            stats["lines_created"] += len(cur_rows)
        return True

    for i, vals in iter_rows(fp, sheet, header_row, bind):
        no = _norm(row_get(vals, bind, "no"))
        # 「合计」尾行 / 空行：单据号那一列写的是"合计"，长度远短于真编号（同 do_import）
        if not no or len(no) < 6:
            continue
        stats["lines_total"] += 1
        if progress and stats["lines_total"] % 500 == 0:
            progress(stats["lines_total"], stats["orders_total"])

        # --- ① 单据类型 → 落库 type（未知类型不猜）---
        otype = str(row_get(vals, bind, "otype") or "").strip()
        mapped = tmap.get(otype)
        if not mapped:
            _pre_block(no, "orders_failed")
            _note_missing("单据类型不在已知映射里（%s）" % (otype or "空"), no, otype)
            continue
        btype, prefixes = mapped
        # --- ② 双源互校：类型列 vs 单号前缀（实测 GYSR/XJSR、GYFY/KHFY/XJFY 一一对应）---
        if prefixes and not no.startswith(prefixes):
            _pre_block(no, "orders_failed")
            _note_missing("单据类型(%s)与单号前缀(%s)对不上" % (otype, no[:4]), no, no[:4])
            continue
        # --- ③ M0.1：只放行供应商侧。被挡下的行**单独归类**（不能混进「匹配不上」）---
        if btype not in allowed:
            _pre_block(no, "orders_blocked")
            _note_warn("本批不导入的非供应商单据（%s）" % otype, otype, no[:4])
            continue

        amount = _num(row_get(vals, bind, "amount"))
        if amount is None:
            _note_missing("金额缺失或非数字", no, "")
            continue

        if no != cur_no:
            if cur_no is not None:
                if _flush_cur():
                    n_flush += 1
                if commit_every and n_flush % commit_every == 0:
                    conn.commit()
                    stats["commits"] += 1
                if stop_cb and stop_cb():
                    stats["aborted"] = True
                    cur_no, cur_rows, cur_head, cur_blocked = None, [], None, None
                    break
            cname = str(row_get(vals, bind, "contact") or "").strip()
            # 🔴 v313c：按**单据类型**找池子。M0.1 这里写死 `ref.sup_id(cname)`，
            #    放开客户侧后会拿客户名去供应商池找 ⇒ 整批落空（详见 `contact_id_for` 注释）。
            cid = ref.contact_id_for(btype, cname)
            cur_no, cur_rows, cur_blocked = no, [], None
            if not cid:
                # 整单没有落脚点（`contact_id` 是 NOT NULL）⇒ 整单 marked blocked，
                # **照样计入 orders_total**，并归入 orders_blocked 单独可见（同 do_import 纪律：
                # 消失的单据比失败的单据危险得多）。
                if btype == "internal":
                    # 提示要说清**真正缺的是什么**：内部单的往来单位本来就是 `-`，
                    #   缺的是那个承载内部单的档案 —— 否则用户会以为要去建一堆 `-` 档案。
                    cur_blocked = ("内部单缺少承载档案「%s」" % _INTERNAL_CONTACT,
                                   _INTERNAL_CONTACT)
                else:
                    cur_blocked = ("往来单位在系统里找不到" + _person_hint(ref, cname), cname)
                _note_missing(cur_blocked[0], cur_blocked[1], otype)
                cur_head = None
                continue
            dt = str(row_get(vals, bind, "dt") or "")[:10]
            if not dt or len(dt) < 8:
                cur_blocked = ("单据日期无法确定", no)
                _note_missing(cur_blocked[0], cur_blocked[1], otype)
                cur_head = None
                continue
            if dmin is None or dt < dmin:
                dmin = dt
            if dmax is None or dt > dmax:
                dmax = dt
            cur_head = {"type": btype,          # v313c：落单时按它写 `type` 列（M0.1 写死 supplier）
                        "contact_id": cid, "amount": 0.0, "otype": otype,
                        "cats": [], "emp": str(row_get(vals, bind, "emp") or "").strip(),
                        "zstatus": str(row_get(vals, bind, "status") or "").strip(),
                        "brand": str(row_get(vals, bind, "brand") or "").strip(),
                        "operator_id": str(row_get(vals, bind, "emp") or "").strip(),
                        "note": "", "order_date": dt + " 00:00:00"}

        if cur_blocked or cur_head is None:
            if cur_blocked:
                _note_missing(cur_blocked[0], cur_blocked[1], otype)
            continue

        cat = str(row_get(vals, bind, "cat") or "").strip()
        if cat and cat not in cur_head["cats"]:
            cur_head["cats"].append(cat)
        cur_head["amount"] += amount
        cur_rows.append({"amount": amount})

    if cur_no is not None:
        # 尾单统一走 `_flush_cur`（它自己判 blocked / 空）—— 原先这里只判了 blocked 没判「整单没进任何行」，
        # 两处口径不一致正是这类漏算的来源。
        if _flush_cur():
            n_flush += 1
    if not dry_run and n_flush:
        conn.commit()
        stats["commits"] += 1

    return {
        "kind": kind,
        "label": SPECS[kind]["label"],
        "sheet": sheet,
        "header_row": header_row + 1,
        "date_from": dmin, "date_to": dmax,
        "stats": stats,
        "missing": sorted(missing_map.values(), key=lambda x: -x["lines"]),
        "warnings": sorted(warn_map.values(), key=lambda x: -x["lines"]),
        "only_types": list(allowed),
    }


def run_file(conn, fp, dry_run=False, progress=None, commit_every=0, stop_cb=None):
    """判别形态 → 建列绑定 → 跑。dry_run=True 即「预览」。（写库与否全在这一个开关上。）

    v313：按 `SPECS[kind]["family"]` 分派到两条落库路径 ——
    `product`（销售/调拨/采购，有商品明细）走 `do_import`；
    `money`（收入/费用，一行一个类别、无商品）走 `do_import_money`。
    """
    kind, sheet, header_row, headers = detect_file(fp)
    spec = SPECS[kind]
    bind = bind_columns(headers, spec)
    ref = RefIndex(conn)
    runner = do_import_money if spec.get("family") == "money" else do_import
    rep = runner(conn, ref, fp, kind, sheet, header_row, bind, dry_run=dry_run,
                 progress=progress, commit_every=commit_every, stop_cb=stop_cb)
    # 下划线开头的字段（如采购的 `_unit_in`）是**内部校验用**的辅助列，不进对用户展示的列报告。
    rep["columns"] = [{"field": f, "header": spec["fields"][f][0], "col": bind[f]}
                      for f in spec["fields"] if f in bind and not f.startswith("_")]
    return rep


# ---------------------------------------------------------------------------
# 五、任务登记处（v271：导入改后台任务，HTTP 请求只负责开工和查进度）
# ---------------------------------------------------------------------------
#
# 为什么不用「库表存任务状态」：任务进度要**边写边更新**，而导入本身持有一个写事务
# （SQLite 单写者）⇒ 另一个连接来 UPDATE 进度会撞 `SQLITE_BUSY`。
# 内存 dict 的前提是**单进程**：生产是 `python3 server.py`（uvicorn 单 worker，实测
# `ps aux | grep uvicorn` = 0 个独立进程）⇒ 安全。若日后改成多 worker，这里必须换成
# 进程外存储（Redis / 主库表），否则轮询会打到一个不知道该任务的进程上，表现为「进度永远 0%」。

_TMP = {}
_TMP_DIR = os.path.join(tempfile.gettempdir(), "hergent-zhoupu")

# token -> {lines_total, orders_total, tenant, filename, ts}
# execute 阶段的进度百分比需要分母，分母只有 preview 扫完才知道 ⇒ 记在这里，
# **不信任前端回传**（回传的数字可以随便编，进度条骗人比不显示更糟）。
_PREVIEW_META = {}

_JOBS = {}
_JOB_LOCK = threading.Lock()
_JOB_TTL = 3600          # 任务结束后再保留 1 小时供回看
_FILE_TTL = 24 * 3600    # 暂存文件 24 小时后清掉


def _new_job(kind, tenant, username):
    jid = uuid.uuid4().hex[:12]
    job = {"id": jid, "kind": kind, "tenant": tenant, "username": username,
           "status": "running", "phase": "正在读表", "cancel": False,
           "lines_done": 0, "lines_total": 0, "orders_done": 0, "orders_total": 0,
           "started_at": time.time(), "ended_at": None, "error": None, "result": None}
    with _JOB_LOCK:
        _JOBS[jid] = job
    return job


def _active_job(tenant):
    """同一租户同时只允许一个任务在跑 —— 两个导入并发写同一批销售单没有意义，
    而且会让进度条互相打架。返回正在跑的那个 job（没有则 None）。"""
    with _JOB_LOCK:
        for j in _JOBS.values():
            if j["tenant"] == tenant and j["status"] == "running":
                return j
    return None


def _sweep():
    """顺手清掉过期任务与暂存文件（不然 15 万行的 xlsx 会在 /tmp 里堆着）。"""
    now = time.time()
    with _JOB_LOCK:
        for jid, j in list(_JOBS.items()):
            if j["status"] != "running" and (now - (j["ended_at"] or now)) > _JOB_TTL:
                _JOBS.pop(jid, None)
    try:
        for fn in os.listdir(_TMP_DIR):
            fp = os.path.join(_TMP_DIR, fn)
            if os.path.isfile(fp) and (now - os.path.getmtime(fp)) > _FILE_TTL:
                os.remove(fp)
    except OSError:
        pass


def _job_progress(job, total_lines):
    """生成 progress 回调：每 500 行被调用一次（`total_lines` 为 0 表示分母未知 —— 预览阶段）。"""
    def _cb(lines, orders):
        job["lines_done"] = lines
        job["orders_done"] = max(orders, job["orders_done"])
        job["phase"] = "已读 %s 行 / %s 张单" % (lines, job["orders_done"])
    return _cb


def _job_view(job):
    el = round(time.time() - job["started_at"], 1)
    # 分母未知（预览）时 `percent` 给 null ⇒ 前端转「不确定进度」的动画条。
    # 不给 0：0% 一动不动跟卡死看起来一样，用户会去刷新页面（刷新就丢了 job_id）。
    pct = None
    if job["lines_total"]:
        pct = 100 if job["status"] != "running" else min(
            99, int(100.0 * job["lines_done"] / job["lines_total"]))
    v = {k: job[k] for k in ("id", "kind", "status", "phase", "lines_done", "lines_total",
                             "orders_done", "orders_total", "error")}
    v["percent"] = pct
    v["elapsed_sec"] = el
    if job["status"] != "running":
        v["result"] = job["result"]
    return v


# ---------------------------------------------------------------------------
# 五之二、通道回执（v274）
# ---------------------------------------------------------------------------
#
# 给「能力中心 › 连接器 › ERP 数据源」那张卡用：它要能像畅捷通/金蝶一样回答
# 「连上了吗、上次同步是什么时候」，而不是只是一个按钮。
#
# 🔴 为什么用 `system_config` 而不是新建表：这是一条**一行**的通道状态，租户库里
#    `system_config(key TEXT PRIMARY KEY, value TEXT)` 本来就存在、就是干这个的
#    （全站已有 wecom_webhook_url / pricing_settings / period_lock_enforced 等在用）。
#    新建表要走租户库 schema 对账 + 多一个要维护的迁移。
# 🔴 为什么不用 `datasource_bindings`（那个才是"数据源"的正式表）：它存的是**加密凭据**，
#    而舟谱这条路没有凭据（是上传 Excel）；塞一条假凭据进去会污染那张表的语义。
_RECEIPT_KEY = "zhoupu_import_receipt"


def _save_receipt(conn, kind, filename, rep, operator):
    """落一份回执。**吞掉所有异常** —— 导入已经提交了，这里失败不该让用户看到「导入失败」。"""
    try:
        import json as _json
        old = _read_receipt_raw(conn)
        st = rep.get("stats") or {}
        rec = {
            "last_at": time.strftime("%Y-%m-%d %H:%M:%S"),
            "last_kind": kind,
            "last_kind_label": SPECS.get(kind, {}).get("label", kind),
            "last_filename": str(filename or "")[:160],
            "last_orders_created": int(st.get("orders_created") or 0),
            "last_orders_existed": int(st.get("orders_existed") or 0),
            "last_lines_created": int(st.get("lines_created") or 0),
            "last_elapsed_sec": rep.get("elapsed_sec"),
            "last_operator": str(operator or "")[:40],
            "aborted": bool(rep.get("aborted")),
            "import_count": int((old or {}).get("import_count") or 0) + 1,
        }
        conn.execute("INSERT OR REPLACE INTO system_config (key,value) VALUES (?,?)",
                     (_RECEIPT_KEY, _json.dumps(rec, ensure_ascii=False)))
        conn.commit()
        return rec
    except Exception as e:
        _logger.warning("zhoupu 回执写入失败（不影响导入结果）：%s", e)
        return None


def _read_receipt_raw(conn):
    try:
        r = conn.execute("SELECT value FROM system_config WHERE key=?", (_RECEIPT_KEY,)).fetchone()
        if not r:
            return None
        import json as _json
        return _json.loads(r[0] if not hasattr(r, "keys") else r["value"])
    except Exception:
        return None


# ---------------------------------------------------------------------------
# 六、后台工作线程
# ---------------------------------------------------------------------------

def _worker_preview(job, fp, filename):
    """后台跑「预演」：不写库，产出清单 + token。"""
    try:
        from db.connection import set_tenant_context, get_db
        # 🔴 必须自己设：contextvars **不会被 threading.Thread 继承**，
        #    漏了这行 ⇒ `_tenant_db` 为 None ⇒ 连到主库 erp.db（读不到客户/商品，全变缺漏）。
        set_tenant_context(job["tenant"])
        with get_db() as conn:
            rep = run_file(conn, fp, dry_run=True,
                           progress=_job_progress(job, 0),
                           stop_cb=lambda: job["cancel"])
        token = hashlib.md5(("%s|%s" % (time.time(), filename or "")).encode()).hexdigest()[:16]
        dst = os.path.join(_TMP_DIR, "p_%s.xlsx" % token)
        os.replace(fp, dst)
        _PREVIEW_META[token] = {"lines_total": rep["stats"]["lines_total"],
                                "orders_total": rep["stats"]["orders_total"],
                                "tenant": job["tenant"], "filename": filename,
                                "ts": time.time()}
        rep["token"] = token
        rep["filename"] = filename
        rep["aborted"] = rep["stats"].get("aborted", False)
        # 中止过的预览不给执行：它扫到的只是文件的前半段，照它导入会漏掉后半段
        # 🔴 判据是「**本批真能落的单** > 0」，不是「文件里有单 > 0」：
        #    v313 修正计数口径后，`orders_total` 把「本批不导入的非供应商单据」
        #    （`orders_blocked`）与「类型/前缀对不上的坏单」（`orders_failed`）也计入了。
        #    若仍用 `orders_total > 0`，上传一份**纯客户费用单**的文件也会显示「可执行」，
        #    点下去却导 0 张 ⇒ 用户以为系统坏了。
        #    ⚠️ 不扣 `orders_empty`：它是「整单一行都没匹配上」，在**档案齐全**的正式环境
        #    里才有意义，扣掉会改变采购路径既有行为（空库预览 62 单全 empty ⇒ 变不可执行）。
        _st = rep["stats"]
        importable = (_st.get("orders_total", 0) - _st.get("orders_blocked", 0)
                      - _st.get("orders_failed", 0))
        rep["can_execute"] = importable > 0 and not rep["aborted"]
        job["result"] = rep
        job["status"] = "done"
        job["phase"] = "读完了"
    except Exception as e:
        _logger.exception("zhoupu preview job failed")
        job["status"] = "failed"
        job["error"] = str(e)[:300]
    finally:
        job["ended_at"] = time.time()


def _worker_execute(job, fp, token):
    """后台跑「落库」：分批提交，可中止。"""
    t0 = time.time()
    try:
        from db.connection import set_tenant_context, get_db
        set_tenant_context(job["tenant"])
        meta = _PREVIEW_META.get(token) or {}
        job["lines_total"] = meta.get("lines_total", 0)
        job["orders_total"] = meta.get("orders_total", 0)
        with get_db() as conn:
            rep = run_file(conn, fp, dry_run=False,
                           progress=_job_progress(job, meta.get("lines_total", 0)),
                           commit_every=200,      # 每 200 张单提交一次
                           stop_cb=lambda: job["cancel"])
            # v274：落通道回执（供能力中心「ERP 数据源」卡片显示「已接入 / 上次导入」）。
            # 用**同一个连接**写：此时 run_file 已经 commit 过（写锁已释放），不复用会多开一次连接。
            # 中止也记 —— 卡片要显示的是「上次动作发生在何时」，不是「上次成功」。
            _save_receipt(conn, rep.get("kind", ""), meta.get("filename"), rep, job["username"])
        rep["token"] = token
        rep["aborted"] = rep["stats"].get("aborted", False)
        rep["elapsed_sec"] = round(time.time() - t0, 1)
        rep["operator"] = job["username"]
        job["result"] = rep
        job["status"] = "done"
        job["phase"] = ("已中止（已导入的部分已保存）" if rep["aborted"] else "导入完成")
        if not rep["aborted"]:
            # 只有完整跑完才删暂存文件；中止/失败时留着，用户可以直接再点一次
            try:
                os.remove(fp)
            except OSError:
                pass
    except Exception as e:
        _logger.exception("zhoupu execute job failed")
        job["status"] = "failed"
        job["error"] = str(e)[:300]
    finally:
        job["ended_at"] = time.time()


def _start(job, fn, args):
    t = threading.Thread(target=fn, args=(job,) + args, daemon=True)
    t.start()
    return t


# ---------------------------------------------------------------------------
# 七、HTTP 端点：开工 / 查进度 / 中止
# ---------------------------------------------------------------------------

def _guard(request: Request):
    u = _auth(request)
    if u.get("role") not in ("admin", "boss"):
        raise HTTPException(403, "仅管理员 / 老板可导入舟谱单据")
    return u


def _tenant_of(request):
    from db.connection import get_tenant_context
    tid = get_tenant_context()
    if not tid:
        tid = request.headers.get("X-Tenant-Id") or request.cookies.get("hergent_tenant")
    try:
        return int(tid)
    except (TypeError, ValueError):
        raise HTTPException(400, "缺少租户上下文")


@router.post("/preview")
async def zhoupu_preview(request: Request, file: UploadFile = File(...)):
    """上传文件 → **立即返回 job_id**，解析在后台跑（前端轮询 /status/{job_id}）。

    为什么要异步（v271）：整年销售结算表 268.7 秒，nginx `proxy_read_timeout` 300 秒，
    同步版本只剩 31 秒余量 —— 文件再大一点就是一次 504，而用户看到的只是「失败了」。"""
    u = _guard(request)
    tid = _tenant_of(request)
    busy = _active_job(tid)
    if busy:
        raise HTTPException(409, "已有一个导入任务在跑（%s），请等它结束或先中止" % busy["phase"])
    content = await file.read()
    if not content:
        raise HTTPException(400, "文件内容为空")
    if len(content) > 60 * 1024 * 1024:
        raise HTTPException(400, "文件超过 60MB，请按月份分批导出")
    os.makedirs(_TMP_DIR, exist_ok=True)
    _sweep()
    stamp = uuid.uuid4().hex[:12]
    fp = os.path.join(_TMP_DIR, "u_%s.xlsx" % stamp)
    with open(fp, "wb") as f:
        f.write(content)
    job = _new_job("preview", tid, u.get("username", ""))
    _start(job, _worker_preview, (fp, file.filename))
    return {"success": True, "data": {"job_id": job["id"]}}


@router.post("/execute")
async def zhoupu_execute(request: Request, token: str = Form(...)):
    """按 preview 给的 token 落库 → **立即返回 job_id**。

    分批提交（每 200 张单一次）：中途失败不会整批回滚，但**幂等由舟谱单号保证**，
    修好问题再导一遍即可，已导入的单会被查重跳过、不会重复。"""
    u = _guard(request)
    tid = _tenant_of(request)
    import re as _re
    if not _re.match(r"^[0-9a-f]{16}$", token or ""):
        raise HTTPException(400, "token 不合法")
    fp = os.path.join(_TMP_DIR, "p_%s.xlsx" % token)
    if not os.path.exists(fp):
        raise HTTPException(400, "预览已过期，请重新上传文件")
    meta = _PREVIEW_META.get(token)
    if meta and meta.get("tenant") != tid:
        raise HTTPException(403, "这份预览不属于当前租户")
    busy = _active_job(tid)
    if busy:
        raise HTTPException(409, "已有一个导入任务在跑（%s），请等它结束或先中止" % busy["phase"])
    job = _new_job("execute", tid, u.get("username", ""))
    job["token"] = token
    _start(job, _worker_execute, (fp, token))
    return {"success": True, "data": {"job_id": job["id"]}}


@router.get("/status/{job_id}")
async def zhoupu_status(request: Request, job_id: str):
    """查任务进度。跑完后 `result` 里带上完整报告。"""
    _guard(request)
    with _JOB_LOCK:
        job = _JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "任务不存在或已过期（服务重启会丢任务，请重新上传文件）")
    return {"success": True, "data": _job_view(job)}


@router.post("/cancel/{job_id}")
async def zhoupu_cancel(request: Request, job_id: str):
    """请求中止。**协作式**：在下一张单据的边界停下来，已导入的完整单据会保留。"""
    _guard(request)
    with _JOB_LOCK:
        job = _JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "任务不存在或已过期")
    if job["status"] != "running":
        return {"success": True, "data": {"status": job["status"]}}
    job["cancel"] = True
    job["phase"] = "正在中止（等当前这张单写完就停）"
    return {"success": True, "data": {"status": "cancelling"}}


@router.get("/source-status")
async def zhoupu_source_status(request: Request):
    """「能力中心 › 连接器 › ERP 数据源」那张卡片的读数（v274）。

    🔴 这张卡要能和旁边的畅捷通 / 金蝶一样回答「连上了吗、上次同步是什么时候」，
       所以这里只报**本通道自己的账**（回执），不去 `sale_orders` 反查累计 ——
       那张表没有任何列能标识「是本通道建的」（`order_type` 的列默认值就是 `self_pickup`）。
       ⇒ 读数含义 = 「这个通道最近一次动作」，**不是**「库里现有多少张舟谱单」。
          两者在「有人手工删过单」时会不一致，而卡片上的说法必须与读数含义一致。

    未用过 ⇒ `connected=False`，前端显示「未使用」并把卡片当入口（不是错误态）。
    """
    _guard(request)
    from db.connection import get_db
    with get_db() as conn:
        rec = _read_receipt_raw(conn)
    if not rec:
        return {"success": True, "data": {
            "connected": False, "label": "舟谱 / 导出表",
            "what": _KIND_LIST}}
    out = {"connected": True, "label": "舟谱 / 导出表",
           "what": _KIND_LIST}
    for k in ("last_at", "last_kind", "last_kind_label", "last_filename",
              "last_orders_created", "last_lines_created", "last_operator",
              "aborted", "import_count"):
        out[k] = rec.get(k)
    return {"success": True, "data": out}
