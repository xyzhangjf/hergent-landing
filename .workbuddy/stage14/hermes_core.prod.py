"""
Hergent Hermes Core — 服务器端 AI 引擎
v92: Multi-turn Agent Loop — Plan → Act → Observe → (Replan) → Respond
支持多轮工具调用、子代理委派、主动经营洞察、自进化记忆
"""

import json, re, time, urllib.request, os, logging, calendar
import reply_protocol   # v426 P0-1：回复格式协议单一权威源（叶子模块，无循环依赖）
from datetime import datetime, timedelta
from typing import Optional, Tuple, List, Dict, Any

DEEPSEEK_KEY = os.environ.get("DEEPSEEK_API_KEY")
if not DEEPSEEK_KEY:
    raise RuntimeError("DEEPSEEK_API_KEY environment variable is required")
DEEPSEEK_URL = "https://api.deepseek.com/v1/chat/completions"

# Agent loop config
MAX_AGENT_TURNS = 5  # Max tool-calling iterations per request
MAX_HISTORY_LEN = 20  # Max conversation history messages

# Import audit helper
# 兜底不能是无声的：一旦导入失败，下方 5 处 AI 写操作（创建客户/商品、收款付款、
# 销售单、采购单）会全部变成空实现，审计断链且零提示。故此处必须留 warning 痕迹。
try:
    from ai_engine import audit_ai_action
except ImportError:
    logging.getLogger("hergent").warning(
        "audit_ai_action 导入失败，AI 操作审计已降级为无操作——请立即检查 ai_engine 是否可用"
    )

    def audit_ai_action(r, a, m='', rid='', d=''): pass

# ============================================================
# Self-evolving Memory System (v92)
# ============================================================
# In-memory pattern store. Persisted to DB on write, loaded on startup.
_memory_patterns: List[Dict] = []  # [{type, pattern, action, source, confidence, created_at}]

def _load_memory_patterns():
    """Load learned patterns from DB."""
    global _memory_patterns
    try:
        import erp_db as db
        patterns = db.memory_pattern_list()
        _memory_patterns = patterns if isinstance(patterns, list) else []
    except Exception:
        _memory_patterns = []

def _save_memory_pattern(pattern_type: str, pattern: str, action: str, source: str = "auto", confidence: float = 0.7):
    """Save a learned pattern to memory."""
    global _memory_patterns
    entry = {
        "type": pattern_type, "pattern": pattern, "action": action,
        "source": source, "confidence": confidence,
        "created_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    }
    _memory_patterns.append(entry)
    # Persist to DB
    try:
        import erp_db as db
        db.memory_pattern_create(pattern_type, pattern, action, source, confidence)
    except Exception as e:
        logging.getLogger("hergent").debug(f"optional step failed: {e}")
    return entry

def _get_relevant_memories(context: str = "") -> List[Dict]:
    """Retrieve memories relevant to current context."""
    if not _memory_patterns:
        return []
    # Simple keyword relevance matching
    relevant = []
    ctx_lower = context.lower()
    for m in _memory_patterns[-50:]:  # Last 50 patterns
        if any(word in ctx_lower for word in m.get("pattern", "").lower().split()):
            relevant.append(m)
    return relevant[-5:]  # Max 5 relevant memories

# Load memories on import
_load_memory_patterns()

# ============================================================
# Tool Registry — 每个角色可用的工具
# ============================================================

TOOLS = {
    # 大秘工具
    "create_customer": {
        "description": "创建客户/供应商档案",
        "parameters": {"name": "名称", "type": "customer/supplier/both", "phone": "电话", "settlement_method": "现结/赊账/账期", "credit_days": "账期天数"}
    },
    "create_product": {
        "description": "创建商品档案",
        "parameters": {"name": "名称", "spec": "规格", "unit": "单位", "purchase_price": "进价", "sale_price": "售价"}
    },
    "search_contacts": {
        "description": "搜索客户/供应商",
        "parameters": {"keyword": "搜索关键词"}
    },
    "search_products": {
        "description": "搜索商品",
        "parameters": {"keyword": "搜索关键词"}
    },
    "create_sale_order": {
        "description": "开销售单——说句话就能开单。例如'给李老板拿3箱农夫山泉，赊账'",
        "parameters": {"customer_name": "客户名称（支持模糊匹配）", "product_name": "商品名称（支持模糊匹配）", "quantity": "数量（数字）", "unit": "单位（箱/件/瓶等，可选）", "payment_method": "现结/赊账（可选，默认赊账）"}
    },
    "create_purchase_order": {
        "description": "开采购单——从供应商进货",
        "parameters": {"supplier_name": "供应商名称", "product_name": "商品名称", "quantity": "数量", "unit_price": "单价（可选，默认上次进价）"}
    },

    # 会计工具
    # v92.1: Order automation — parse customer messages
    "parse_order_message": {
        "description": "从客户发来的自然语言消息中提取订单信息——客户名称、商品、数量、付款方式等",
        "parameters": {"message": "客户发来的消息原文（微信/邮件/短信）"}
    },
    "record_payment": {
        "description": "记录收款/付款",
        "parameters": {"contact_name": "客户/供应商名称", "amount": "金额", "type": "ar收款/ap付款", "method": "现金/微信/银行"}
    },
    "check_receivables": {
        "description": "查询应收应付",
        "parameters": {"contact_type": "customer/supplier"}
    },
    "check_overdue": {
        "description": "检查应收逾期",
        "parameters": {}
    },
    "check_customer_credit": {
        "description": "查客户赊账额度、当前欠款、信用评分",
        "parameters": {"customer_name": "客户名称"}
    },
    "get_daily_report": {
        "description": "获取今日经营报表",
        "parameters": {}
    },
    "get_monthly_report": {
        "description": "获取月度经营报表",
        "parameters": {}
    },
    "get_profit_analysis": {
        "description": "产品/客户/渠道毛利排行分析",
        "parameters": {"dimension": "product/customer（可选，默认product）"}
    },

    # 经营副驾工具
    "check_inventory": {
        "description": "检查库存状态",
        "parameters": {"keyword": "商品名（可选）"}
    },
    "check_low_stock": {
        "description": "检查低库存预警",
        "parameters": {}
    },
    "sales_analysis": {
        "description": "销售分析",
        "parameters": {"period": "week/month"}
    },
    "customer_analysis": {
        "description": "客户活跃度分析",
        "parameters": {}
    },
    "predict_reorder": {
        "description": "基于历史销量预测哪些商品该补货了",
        "parameters": {"keyword": "商品名（可选，不填则返回所有需补货商品）"}
    },
    "generate_daily_report": {
        "description": "一键生成多角色日报（老板版/财务版/销售版）",
        "parameters": {"role": "boss/accountant/sales（可选，默认boss）"}
    },
    "sales_trend": {
        "description": "查看最近N天的销售趋势（总销售额、订单数）",
        "parameters": {"days": "7/30/90（可选，默认7）"}
    },
    "purchase_suggest": {
        "description": "智能采购建议——根据库存水平和历史销售推荐需要采购的商品",
        "parameters": {}
    },
    "cash_overview": {
        "description": "查看当前资金概况（各账户余额、近期收支）",
        "parameters": {}
    },
    "customer_health": {
        "description": "客户健康检查——查看有多少客户长期未下单",
        "parameters": {}
    },
    # v535（P2-4）：经营指标工具——产品验收原话「副驾能基于真实交易数据回答
    #   『本月哪款奶最赚』『临期库存还有多少』」，此前答不了/答不全，补上。
    "monthly_profit_ranking": {
        "description": "本月哪款奶最赚——按月份查商品/客户的利润排行（真实成交口径）",
        "parameters": {"period": "month=本月 / last_month=上月 / YYYY-MM（可选，默认本月）", "dimension": "product/customer（可选，默认product）", "top": "返回前N名（可选，默认10）"}
    },
    "expiry_summary": {
        "description": "临期库存汇总——按效期分档统计临期商品数量与货值（全量不截断）",
        "parameters": {"days": "统计窗口天数（可选，默认30）"}
    },

    # v84: Financial depth + payroll + consolidation tools
    "get_tax_report": {
        "description": "税务报告——查看当月或指定月份的销项税/进项税/应交税额",
        "parameters": {"month": "月份（YYYY-MM格式，可选）"}
    },
    "get_period_close_status": {
        "description": "关账状态——查看各会计期间是否已关账",
        "parameters": {}
    },
    "get_consolidated_pnl": {
        "description": "合并损益表——跨实体汇总的利润表",
        "parameters": {"month": "月份（可选）"}
    },
    "run_payroll": {
        "description": "薪酬计算——运行指定月份的工资计算",
        "parameters": {"month": "月份（可选）"}
    },
    "search_customer_fuzzy": {
        "description": "模糊搜索客户——支持拼音、部分名称、电话匹配",
        "parameters": {"keyword": "客户关键字（名称/拼音/电话）"}
    },

    # v92: 主动经营分析工具
    "detect_churn_risk": {
        "description": "检测客户流失风险——分析采购频率下降、金额减少的客户",
        "parameters": {"threshold_days": "连续下降天数阈值（可选，默认21）", "min_decline_pct": "最小降幅百分比（可选，默认30）"}
    },
    "discover_opportunities": {
        "description": "发现交叉销售和增销机会——基于客户历史采购模式推荐关联产品",
        "parameters": {"customer_id": "客户ID（可选，不填则分析所有活跃客户）"}
    },
    "generate_daily_briefing": {
        "description": "生成今日经营要务——综合库存预警、流失风险、逾期、机会发现、昨日快报",
        "parameters": {}
    },
    "analyze_purchase_pattern": {
        "description": "分析客户采购模式——识别采购周期、偏好品类、价格敏感度",
        "parameters": {"customer_name": "客户名称"}
    },
    "get_quick_stats": {
        "description": "获取昨日经营快报——销售额、回款、新客、毛利率",
        "parameters": {}
    },
    # v92.2: Regex-route tools
    "check_targets": {
        "description": "查看KPI目标和返利达成情况",
        "parameters": {}
    },
    "generate_meeting_pack": {
        "description": "生成会议材料包——PPT数据+议程+待跟进（周会/月会）",
        "parameters": {"meeting_type": "weekly/monthly"}
    },
    "match_bank_statement": {
        "description": "匹配银行流水——导入银行CSV自动匹配订单",
        "parameters": {}
    },
    "open_forecast_period": {
        "description": "打开当前预报订单周期",
        "parameters": {}
    },
    "check_expiry": {
        "description": "检查临期商品——30天内到期的商品预警（7天内紧急）",
        "parameters": {}
    },
    "generate_template": {
        "description": "生成导入模版——自提单/调拨单",
        "parameters": {}
    },
}


# 工具实现
import erp_db as db

# 🔴 写工具清单 —— 2026-09-25 全量扫描 `execute_tool`（468 行）后校准的**全部**写操作入口。
#   新增任何会写库的工具**必须同步加到这里**，否则「只建议 / 停用」模式会被绕过。
#   （实漏过一次：`run_payroll` → `salary_batch_calculate` 会写工资批次，长期不在名单里。）
HERMES_WRITE_TOOLS = {"create_customer", "create_product", "create_sale_order",
                       "create_purchase_order", "record_payment", "run_payroll"}

def execute_tool(tool_name, params, ai_role=None):
    """执行工具调用

    v319（L2）：`ai_role` = 本次会话的 AI 角色（accountant / cs / copilot …）。
    非空、且该角色的权限档是「只给建议」时，写操作在此**硬拒** —— 这是角色能力边界
    唯一的执行面落点：提示词只是声明，这里才是"真的动不了手"。

    🔴 默认 None ⇒ 行为与 v319 之前**逐字相同**。裁决只在调用方**显式声明角色**时生效，
       且声明一个不存在的角色会得到 `role_caps → None` ⇒ 同样放行。所以本改动
       不需要开关也天然是"默认关"（当前没有任何调用方会传）。
    """
    try:
        # AI mode check
        try:
            mode = db.get_ai_mode()
            # 🔴 停用态：写操作一律拦截。此前只判 readonly ⇒「管理员停用 AI 后，
            #   仍可经 /api/bot/tools/{name} 直接写单/收款」（H1 当时只修了 Web 副驾那一条路）。
            if mode == "disabled" and tool_name in HERMES_WRITE_TOOLS:
                return {"success": False, "error": "AI 已被管理员停用，写入操作已拦截。"}
            if mode == "readonly" and tool_name in HERMES_WRITE_TOOLS:
                return {"success": False, "error": "当前为只读咨询模式，写入操作已拦截。请切换到自动模式。"}
            # v319（L2）角色权限档：与租户 AI 模式**同源同向**（都只能收窄，不能扩权）
            if ai_role and tool_name in HERMES_WRITE_TOOLS:
                try:
                    from ai_roles import role_caps
                    _caps = role_caps(db.get_tenant_context(), ai_role, ai_mode=mode)
                    if _caps and _caps.get("guard") == "advise":
                        _nm = _caps.get("name") or ai_role
                        return {"success": False,
                                "error": "「%s」这个角色只给建议，不执行写操作。"
                                         "可以让它把步骤说清楚，由你在系统里点。" % _nm}
                except Exception as _e:  # noqa: BLE001
                    logging.getLogger("hergent").debug("角色能力裁决跳过: %s", _e)
        except Exception as e:
            logging.getLogger("hergent").debug(f"optional step failed: {e}")

        if tool_name == "create_customer":
            cid = db.contact_create(name=params["name"], contact_type=params.get("type","customer"),
                phone=params.get("phone",""), settlement_method=params.get("settlement_method","现结"),
                credit_days=params.get("credit_days",0))
            audit_ai_action("Hermes", "创建客户", "contacts", cid,
                          f"{params['name']}, {params.get('type','customer')}, {params.get('phone','-')}")
            return {"success": True, "id": cid, "name": params["name"],
                    "risk_level": "low", "confirm_text": f"已创建客户：{params['name']}"}

        elif tool_name == "create_product":
            pid = db.product_create(name=params["name"], spec=params.get("spec",""), unit=params.get("unit","件"),
                purchase_price=params.get("purchase_price",0), sale_price=params.get("sale_price",0))
            audit_ai_action("Hermes", "创建商品", "products", pid,
                          f"{params['name']}, 进¥{params.get('purchase_price',0)}, 售¥{params.get('sale_price',0)}")
            return {"success": True, "id": pid, "name": params["name"],
                    "risk_level": "low", "confirm_text": f"已创建商品：{params['name']}"}

        elif tool_name == "search_contacts":
            contacts = db.contact_list(keyword=params.get("keyword",""))
            return {"success": True, "count": len(contacts), "results": [{"name": c["name"], "phone": c["phone"], "type": c["type"]} for c in contacts[:10]]}

        elif tool_name == "search_products":
            products = db.product_list(keyword=params.get("keyword",""))
            return {"success": True, "count": len(products), "results": [{"name": p["name"],"spec": p["spec"],"price": p["sale_price"]} for p in products[:10]]}

        elif tool_name == "record_payment":
            contacts = db.contact_list(keyword=params["contact_name"])
            if not contacts: return {"success": False, "error": "未找到联系人"}
            c = contacts[0]
            # 找应收/应付
            rtype = "ar" if params.get("type","ar") == "ar" else "ap"
            receivables = db.receivable_list(contact_type="customer" if rtype=="ar" else "supplier")
            ar_list = [r for r in receivables.get("receivables",[]) if r["contact_id"]==c["id"] and r["status"]!="paid"]
            ref_type, ref_id = "", 0
            amount = float(params["amount"])
            remaining = amount
            for ar in sorted(ar_list, key=lambda x: x.get("due_date","9999")):
                unpaid = ar["amount"] - ar["paid_amount"]
                if remaining <= 0: break
                apply = min(remaining, unpaid)
                db.payment_create(c["id"], apply, rtype, params.get("method","现金"), ref_type=ar["ref_type"], ref_id=ar["ref_id"])
                remaining -= apply
            if remaining > 0:
                db.prepayment_create(rtype, c["id"], remaining, note="预收" if rtype=="ar" else "预付")
            audit_ai_action("Hermes", "收款/付款", "finance", c["id"],
                          f"{c['name']}, ¥{amount:.0f}, 自动核销¥{amount-remaining:.0f}")
            return {"success": True, "customer": c["name"], "amount": amount, "auto_matched": amount-remaining,
                    "risk_level": "high", "confirm_text": f"确认收款 ¥{amount:.0f}？\n客户：{c['name']}"}

        elif tool_name == "check_receivables":
            rtype = "customer" if params.get("contact_type")=="customer" else "supplier"
            data = db.receivable_list(contact_type=params.get("contact_type","customer"))
            unpaid = [r for r in data.get("receivables",[]) if r["status"] != "paid"]
            total = sum(r["amount"]-r["paid_amount"] for r in unpaid)
            return {"success": True, "count": len(unpaid), "total": total, "details": [{"contact": r["contact_name"], "amount": r["amount"]-r["paid_amount"]} for r in unpaid[:10]]}

        elif tool_name == "check_overdue":
            today = datetime.now().strftime("%Y-%m-%d")
            data = db.receivable_list(contact_type="customer")
            overdue = [r for r in data.get("receivables",[]) if r["status"]!="paid" and r.get("due_date","") < today]
            total = sum(r["amount"]-r["paid_amount"] for r in overdue)
            return {"success": True, "count": len(overdue), "total": total}

        elif tool_name == "get_daily_report":
            from accountant import _daily_summary
            return _daily_summary()

        elif tool_name == "get_monthly_report":
            from accountant import _monthly_report
            return _monthly_report()

        elif tool_name == "check_inventory":
            inv = db.inventory_query(keyword=params.get("keyword",""))
            return {"success": True, "count": len(inv), "items": [{"name": i["name"], "qty": i["quantity"], "unit": i["unit"]} for i in inv[:20]]}

        elif tool_name == "check_low_stock":
            from ops_manager import _check_low_stock
            return _check_low_stock()

        elif tool_name == "sales_analysis":
            from ops_manager import _sales_analysis
            return _sales_analysis(params.get("period","week"))

        elif tool_name == "customer_analysis":
            from ops_manager import _customer_analysis
            return _customer_analysis()

        # ---- v74 新增工具 ----
        elif tool_name == "create_sale_order":
            # Step 1: 模糊匹配客户
            customer_name = params.get("customer_name", "")
            customers = db.contact_list(keyword=customer_name, contact_type="customer")
            if not customers:
                return {"success": False, "error": f"未找到客户'{customer_name}'，请先录入客户档案"}
            customer = customers[0]

            # Step 2: 模糊匹配商品
            product_name = params.get("product_name", "")
            products = db.product_list(keyword=product_name)
            if not products:
                return {"success": False, "error": f"未找到商品'{product_name}'，请先录入商品档案"}
            product = products[0]

            # Step 3: 数量、单位、多单位转换
            qty = float(params.get("quantity", 1))
            unit = params.get("unit", product.get("unit", "件"))
            base_unit = product.get("unit", "件")
            unit_note = ""

            # Multi-unit conversion: 箱→瓶, 件→个 etc.
            if unit and unit != base_unit:
                conv_ratio = 1
                # Try unit_archive lookup
                try:
                    from erp_db import get_unit_archive
                    ua = get_unit_archive()
                    for u in ua:
                        if u.get("name") == unit and u.get("conversion_ratio", 0) > 0:
                            conv_ratio = u["conversion_ratio"]
                            break
                except Exception as e:
                    logging.getLogger("hergent").debug(f"optional step failed: {e}")
                # Fallback: common FMCG conversions
                if conv_ratio == 1:
                    fmcg_conversions = {
                        ("箱", "瓶"): 12, ("箱", "罐"): 24, ("箱", "袋"): 20,
                        ("件", "瓶"): 24, ("件", "个"): 24, ("件", "袋"): 20,
                        ("打", "个"): 12, ("打", "瓶"): 12, ("打", "罐"): 12,
                        ("提", "瓶"): 6, ("提", "罐"): 6,
                        ("箱", "盒"): 12, ("件", "盒"): 24,
                    }
                    conv_ratio = fmcg_conversions.get((unit, base_unit), 1)
                    # Also try reversed: if product is "件" and user says "箱" of bottles
                    if conv_ratio == 1 and product.get("large_unit") == unit:
                        try:
                            # Try product medium_unit conversion
                            med = product.get("medium_unit", "")
                            for (u1, u2), r in fmcg_conversions.items():
                                if u1 == unit and u2 == base_unit:
                                    conv_ratio = r; break
                        except Exception as e:
                            logging.getLogger("hergent").debug(f"optional step failed: {e}")

                if conv_ratio > 1:
                    original_qty = qty
                    qty = qty * conv_ratio
                    unit_note = f"（{original_qty}{unit}×{conv_ratio}={qty:.0f}{base_unit}）"
                elif unit != base_unit:
                    unit_note = f"（单位'{unit}'与基础单位'{base_unit}'无转换比，已使用原始数量）"

            # Step 4: 收款方式
            settlement = params.get("payment_method", "赊账")
            customer_settlement = customer.get("settlement_method", "现结")
            if customer_settlement == "现结" and settlement == "赊账":
                settlement = "现结"  # 该客户只能现结

            # Step 5: 信用检查
            credit_warning = ""
            if settlement == "赊账":
                credit_limit = customer.get("credit_limit", 0)
                if credit_limit > 0:
                    outstanding = db.receivable_list(contact_type="customer")
                    ar_list = [r for r in outstanding.get("receivables", []) if r["contact_id"] == customer["id"] and r["status"] != "paid"]
                    current_ar = sum(r["amount"] - r["paid_amount"] for r in ar_list)
                    new_ar = current_ar + product["sale_price"] * qty
                    if new_ar > credit_limit:
                        return {
                            "success": False,
                            "error": f"超信用额度！{customer['name']} 额度 ¥{credit_limit:,.0f}，当前欠款 ¥{current_ar:,.0f}，本单 ¥{product['sale_price']*qty:,.0f}",
                            "credit_limit": credit_limit,
                            "current_ar": current_ar,
                        }

            # Step 6: 库存检查
            inv = db.inventory_query(keyword=product_name)
            current_stock = inv[0]["quantity"] if inv else 0
            stock_warning = ""
            if current_stock < qty:
                stock_warning = f"（库存仅剩{current_stock}，建议采购补货）"

            # Step 7: 创建销售单
            items = [{"product_id": product["id"], "quantity": qty, "unit_price": product["sale_price"]}]
            sale_price = product["sale_price"]
            total = round(sale_price * qty, 2)
            # v856/T15²: `sale_order_create` 失败时返回的是 `{'error': ...}` 整个 dict，
            #   原实现直接把它当 order_id 用 ⇒ payment_create 的 ref_id 会写成 dict、
            #   audit 记的也是 dict。必须先判 error 再取 order_id。
            _so = db.sale_order_create(
                customer["id"], items,
                note=f"AI开单: {product['name']} {qty:.0f}{base_unit} × ¥{sale_price}{unit_note}",
            )
            if _so.get("error"):
                return {"success": False, "error": _so["error"]}
            oid = _so.get("order_id")

            # Step 8: 如果是现结，自动生成收款
            total = round(product["sale_price"] * qty, 2)
            if settlement == "现结":
                db.payment_create(
                    customer["id"], total, "ar", "现金",
                    contact_name=customer["name"],
                    ref_type="sale_order", ref_id=oid,
                )

            audit_ai_action("Hermes", "创建销售单", "sales", oid,
                          f"客户:{customer['name']}, 商品:{product['name']}x{qty:.0f}{base_unit}, ¥{total:.0f}{unit_note}")
            return {
                "success": True,
                "order_id": oid,
                "customer": customer["name"],
                "product": product["name"],
                "quantity": qty,
                "unit": unit,
                "base_unit": base_unit,
                "unit_conversion": unit_note,
                "unit_price": product["sale_price"],
                "total": total,
                "settlement": settlement,
                "stock_warning": stock_warning,
                "credit_warning": credit_warning,
                "risk_level": "high" if total > 10000 else "medium",
                "confirm_text": f"即将开单：\n客户：{customer['name']}（信用额度¥{customer.get('credit_limit',0):,.0f}）\n商品：{product['name']} {qty:.0f}{base_unit}{unit_note}\n单价：¥{product['sale_price']:.2f}/{base_unit}\n金额：¥{total:,.2f}\n方式：{settlement}\n{stock_warning}{credit_warning}",
            }

        elif tool_name == "create_purchase_order":
            supplier_name = params.get("supplier_name", "")
            suppliers = db.contact_list(keyword=supplier_name, contact_type="supplier")
            if not suppliers:
                return {"success": False, "error": f"未找到供应商'{supplier_name}'"}
            supplier = suppliers[0]

            product_name = params.get("product_name", "")
            products = db.product_list(keyword=product_name)
            if not products:
                return {"success": False, "error": f"未找到商品'{product_name}'"}
            product = products[0]

            qty = float(params.get("quantity", 1))
            unit_price = float(params.get("unit_price", product.get("purchase_price", 0)))

            items = [{"product_id": product["id"], "quantity": qty, "unit_price": unit_price}]
            # v403：`source='ai'` —— 进销存列表要能区分「AI 开的单」与人工单（AI 单不该被当成
            # 老板自己下的单去对账）。
            oid = db.purchase_order_create(supplier["id"], items,
                                           note=f"AI开采购单: {product['name']} {qty}件",
                                           source="ai")
            audit_ai_action("Hermes", "创建采购单", "purchases", oid,
                          f"供应商:{supplier['name']}, 商品:{product['name']}x{qty}, ¥{unit_price*qty:.0f}")

            return {
                "success": True,
                "order_id": oid,
                "supplier": supplier["name"],
                "product": product["name"],
                "quantity": qty,
                "unit_price": unit_price,
                "total": unit_price * qty,
                "risk_level": "high",
                "confirm_text": f"确认采购？\n供应商：{supplier['name']}\n商品：{product['name']}×{qty}",
            }

        elif tool_name == "check_customer_credit":
            customer_name = params.get("customer_name", "")
            customers = db.contact_list(keyword=customer_name, contact_type="customer")
            if not customers:
                return {"success": False, "error": f"未找到客户'{customer_name}'"}
            customer = customers[0]

            credit_limit = customer.get("credit_limit", 0)
            outstanding = db.receivable_list(contact_type="customer")
            ar_list = [r for r in outstanding.get("receivables", []) if r["contact_id"] == customer["id"] and r["status"] != "paid"]
            current_ar = sum(r["amount"] - r["paid_amount"] for r in ar_list)

            # 信用评分
            ratings = db.get_credit_auto_rating()
            score = "暂无"
            for r in ratings.get("ratings", []):
                if r.get("contact_id") == customer["id"]:
                    score = r.get("score", "暂无")
                    break

            return {
                "success": True,
                "customer": customer["name"],
                "credit_limit": credit_limit,
                "current_ar": current_ar,
                "available": credit_limit - current_ar if credit_limit > 0 else "无限制",
                "credit_score": score,
                "overdue_count": len([r for r in ar_list if r.get("due_date", "") < datetime.now().strftime("%Y-%m-%d")]),
            }

        elif tool_name == "get_profit_analysis":
            dim = params.get("dimension", "product")
            profit_report = db.get_profit_report()
            if dim == "customer":
                profit_data = db.get_customer_profitability() if hasattr(db, "get_customer_profitability") else profit_report
            else:
                profit_data = profit_report
            return {"success": True, "dimension": dim, "data": profit_data}

        elif tool_name == "predict_reorder":
            keyword = params.get("keyword", "")
            suggestions = db.get_purchase_suggestions()
            inv = db.inventory_query(keyword=keyword, low_stock_only=True)

            result = {
                "success": True,
                "low_stock_items": [{"name": i["name"], "qty": i["quantity"], "unit": i["unit"]} for i in inv[:10]],
                "purchase_suggestions": suggestions.get("suggestions", [])[:5] if isinstance(suggestions, dict) else [],
            }

            # 过去7天销量趋势
            today = datetime.now().strftime("%Y-%m-%d")
            week_ago = (datetime.now() - timedelta(days=7)).strftime("%Y-%m-%d")
            sales_trend = db.report_sales_summary(week_ago, today)
            if isinstance(sales_trend, dict):
                result["weekly_sales"] = sales_trend.get("total", 0)
                result["weekly_orders"] = sales_trend.get("count", 0)

            return result

        elif tool_name == "generate_daily_report":
            role = params.get("role", "boss")
            from accountant import _daily_summary
            summary = _daily_summary()

            if role == "boss":
                return {"success": True, "role": "老板", "report": summary}
            elif role == "accountant":
                overdue = db.receivable_list(contact_type="customer")
                ar_total = sum(r["amount"]-r["paid_amount"] for r in overdue.get("receivables",[]) if r["status"]!="paid")
                return {"success": True, "role": "财务", "report": summary, "outstanding_ar": ar_total}
            elif role == "sales":
                today = datetime.now().strftime("%Y-%m-%d")
                orders = db.sale_order_list(date_from=today)
                return {
                    "success": True,
                    "role": "销售",
                    "today_orders": len(orders) if isinstance(orders, list) else orders.get("count", 0),
                    "report": summary,
                }
            return {"success": True, "role": role, "report": summary}

        elif tool_name == "sales_trend":
            days = int(params.get("days", 7))
            today = datetime.now().strftime("%Y-%m-%d")
            start = (datetime.now() - timedelta(days=days)).strftime("%Y-%m-%d")
            data = db.report_sales_summary(start, today)
            total = data.get("total", 0) if isinstance(data, dict) else 0
            count = data.get("count", 0) if isinstance(data, dict) else 0
            return {"success": True, "days": days, "total_sales": total, "order_count": count}

        elif tool_name == "purchase_suggest":
            suggestions = db.get_purchase_suggestions()
            inv = db.inventory_query(low_stock_only=True)
            sug_list = suggestions.get("suggestions", [])[:8] if isinstance(suggestions, dict) else []
            return {"success": True, "low_stock_count": len(inv), "suggestions": sug_list}

        elif tool_name == "cash_overview":
            accts = db.account_summary()
            today = datetime.now().strftime("%Y-%m-%d")
            week_ago = (datetime.now() - timedelta(days=7)).strftime("%Y-%m-%d")
            flow = db.cash_flow_list(date_from=week_ago) if hasattr(db, "cash_flow_list") else []
            income = sum(r["amount"] for r in flow if r.get("amount", 0) > 0) if isinstance(flow, list) else 0
            expense = sum(-r["amount"] for r in flow if r.get("amount", 0) < 0) if isinstance(flow, list) else 0
            return {"success": True, "accounts": accts, "week_income": income, "week_expense": expense}

        elif tool_name == "customer_health":
            contacts = db.contact_list(contact_type="customer")
            total = len(contacts) if isinstance(contacts, list) else 0
            last_month = (datetime.now() - timedelta(days=30)).strftime("%Y-%m-%d")
            all_orders = db.sale_order_list(date_from=last_month, limit=500)
            ordered_ids = set()
            if isinstance(all_orders, list):
                for o in all_orders: ordered_ids.add(o.get("customer_id"))
            elif isinstance(all_orders, dict):
                for o in all_orders.get("orders", []): ordered_ids.add(o.get("customer_id"))
            inactive_names = []
            if isinstance(contacts, list):
                for c in contacts:
                    if c["id"] not in ordered_ids: inactive_names.append(c["name"])
            return {"success": True, "total": total, "active_30d": len(ordered_ids), "inactive_count": len(inactive_names), "inactive": inactive_names[:10]}

        # v84: Financial depth tools
        elif tool_name == "get_tax_report":
            month = params.get("month", datetime.now().strftime("%Y-%m"))
            report = db.get_tax_report_v2(month)
            return {"success": True, "month": report["month"], "jurisdiction": report.get("jurisdiction","CN"),
                    "output_tax": report["output_tax"], "input_tax": report["input_tax"],
                    "payable": report["payable"], "rate_pct": report.get("rate_pct", 13)}

        elif tool_name == "get_period_close_status":
            status = db.period_close_status(6)
            closed = [s for s in status if s.get("status") == "closed"]
            return {"success": True, "total": len(status), "closed_count": len(closed),
                    "periods": [s["month"] + ":" + s["status"] for s in status[:6]]}

        elif tool_name == "get_consolidated_pnl":
            month = params.get("month", datetime.now().strftime("%Y-%m"))
            pnl = db.consolidated_pnl(month)
            agg = pnl.get("aggregate", {})
            return {"success": True, "month": month,
                    "revenue": agg.get("revenue", 0), "expense": agg.get("expense", 0),
                    "net_profit": agg.get("net_profit", 0)}

        elif tool_name == "run_payroll":
            month = params.get("month", datetime.now().strftime("%Y-%m"))
            result = db.salary_batch_calculate(month)
            return {"success": True, "month": month, "employees": result.get("employees", 0)}

        # ---- v92.1: Order Automation ----
        elif tool_name == "parse_order_message":
            message = params.get("message", "")
            return _parse_order_from_message(message)

        elif tool_name == "search_customer_fuzzy":
            kw = params.get("keyword", "")
            from erp_db import contact_list
            contacts = contact_list(contact_type="customer", keyword=kw)
            if isinstance(contacts, dict): contacts = contacts.get("contacts", [])
            matches = [c for c in (contacts or []) if isinstance(c, dict) and (
                kw.lower() in (c.get("name","")+c.get("phone","")+c.get("email","")+c.get("pinyin","")).lower()
            )]
            return {"success": True, "matched": len(matches), "customers": matches[:5]}

        # ---- v92: 主动经营分析工具 ----
        elif tool_name == "detect_churn_risk":
            threshold_days = int(params.get("threshold_days", 21))
            min_decline = float(params.get("min_decline_pct", 30))
            return _detect_churn_risk(threshold_days, min_decline)

        elif tool_name == "discover_opportunities":
            return _discover_opportunities(params.get("customer_id"))

        elif tool_name == "generate_daily_briefing":
            return _generate_daily_briefing()

        elif tool_name == "analyze_purchase_pattern":
            return _analyze_purchase_pattern(params.get("customer_name", ""))

        elif tool_name == "get_quick_stats":
            return _get_quick_stats()

        # ---- v92.2: Regex-route tools ----
        elif tool_name == "check_targets":
            return _check_targets_summary()
        elif tool_name == "generate_meeting_pack":
            return _generate_meeting_pack_summary(params.get("meeting_type", "weekly"))
        elif tool_name == "match_bank_statement":
            return _match_bank_statement_summary()
        elif tool_name == "open_forecast_period":
            period = db.forecast_period_current()
            if period: return {"success": True, "period": period, "message": f"当前周期: {period['name']}，到货{period['arrival_date']}"}
            return {"success": True, "message": "暂无预报周期，请创建"}
        elif tool_name == "check_expiry":
            return _check_expiry_summary()
        elif tool_name == "monthly_profit_ranking":
            # v535（P2-4）：top/days 的非法值由函数内回落（≤0/非数字→10），
            # 故这里不过 int()——否则分发层的 ValueError 会让回落逻辑变成死代码。
            return _monthly_profit_ranking(params.get("period", "month"), params.get("dimension", "product"), params.get("top") or 10)
        elif tool_name == "expiry_summary":
            return _expiry_summary(params.get("days") or 30)
        elif tool_name == "generate_template":
            return _generate_template_summary()

        return {"success": False, "error": f"未知工具: {tool_name}"}
    except Exception as e:
        return {"success": False, "error": str(e)}


# ============================================================
# v92: Proactive Analysis Tools
# ============================================================

def _detect_churn_risk(threshold_days: int = 21, min_decline_pct: float = 30) -> dict:
    """Detect customers with declining purchase patterns."""
    today = datetime.now().strftime("%Y-%m-%d")
    start = (datetime.now() - timedelta(days=threshold_days)).strftime("%Y-%m-%d")
    mid = (datetime.now() - timedelta(days=threshold_days//2)).strftime("%Y-%m-%d")

    # Get all customers with purchases in the period
    first_half = db.report_sales_summary(start, mid)
    second_half = db.report_sales_summary(mid, today)

    # Get individual customer sales
    try:
        orders = db.sale_order_list(date_from=start, limit=5000)
        if isinstance(orders, dict):
            orders = orders.get("orders", [])
    except Exception:
        orders = []

    # Group by customer
    from collections import defaultdict
    cust_sales = defaultdict(lambda: {"first": 0, "second": 0, "products": set()})
    for o in orders:
        if not isinstance(o, dict):
            continue
        o_date = o.get("order_date", "")
        cust_id = o.get("customer_id") or o.get("contact_id")
        cust_name = o.get("customer_name") or o.get("contact_name", str(cust_id))
        amt = float(o.get("total_amount", 0))
        if o_date <= mid:
            cust_sales[cust_name]["first"] += amt
        else:
            cust_sales[cust_name]["second"] += amt

    at_risk = []
    for name, data in cust_sales.items():
        if data["first"] > 0:
            decline = (data["first"] - data["second"]) / data["first"] * 100
            if decline >= min_decline_pct:
                at_risk.append({
                    "customer_name": name,
                    "first_half_sales": round(data["first"], 0),
                    "second_half_sales": round(data["second"], 0),
                    "decline_pct": round(decline, 1),
                    "risk_level": "high" if decline >= 50 else "medium"
                })

    at_risk.sort(key=lambda x: x["decline_pct"], reverse=True)
    return {"success": True, "at_risk_count": len(at_risk), "at_risk": at_risk[:5]}


def _discover_opportunities(customer_id=None) -> dict:
    """Discover cross-sell and upsell opportunities based on purchase patterns."""
    opportunities = []
    try:
        # Get frequently co-purchased products
        orders = db.sale_order_list(date_from=(datetime.now()-timedelta(days=90)).strftime("%Y-%m-%d"), limit=3000)
        if isinstance(orders, dict):
            orders = orders.get("orders", [])
    except Exception:
        orders = []

    # Build product co-occurrence
    from collections import defaultdict
    co_occur = defaultdict(lambda: defaultdict(int))
    product_names = {}
    customer_products = defaultdict(set)

    for o in (orders or []):
        if not isinstance(o, dict):
            continue
        cust_id = o.get("customer_id") or o.get("contact_id")
        items = o.get("items", [])
        if isinstance(items, str):
            try:
                items = json.loads(items)
            except (json.JSONDecodeError, TypeError) as e:
                logging.getLogger("hergent").warning(f"订单 {o.get('id')} items 解析失败，按空处理: {e}")
                items = []
        item_names = []
        for item in (items or []):
            pname = item.get("product_name") or item.get("name", "")
            if pname:
                item_names.append(pname)
                product_names[pname] = True
                customer_products[cust_id].add(pname)
        for i in range(len(item_names)):
            for j in range(i+1, len(item_names)):
                co_occur[item_names[i]][item_names[j]] += 1
                co_occur[item_names[j]][item_names[i]] += 1

    # Find top opportunities per product
    for prod, related in co_occur.items():
        top_related = sorted(related.items(), key=lambda x: x[1], reverse=True)[:3]
        if top_related and top_related[0][1] >= 3:  # At least 3 co-occurrences
            opportunities.append({
                "product": prod,
                "related_products": [{"name": r[0], "co_occurrence": r[1]} for r in top_related],
                "confidence": min(top_related[0][1] / 10, 0.95)
            })

    opportunities.sort(key=lambda x: x["related_products"][0]["co_occurrence"], reverse=True)
    return {"success": True, "opportunities": opportunities[:5]}


def _parse_order_from_message(message: str) -> dict:
    """Use LLM to extract structured order info from a customer's message."""
    system = """你是一个订单信息提取助手。从客户消息中提取结构化订单信息。
输出JSON: {"customer_hint":"客户名简称", "product_hints":["商品1","商品2"], "quantities":[{"product_hint":"商品1","qty":3,"unit":"箱"}], "payment_method":"赊账/现结", "delivery_note":"送货备注"}"""

    response = _call_llm([
        {"role": "system", "content": system},
        {"role": "user", "content": message}
    ])
    if response:
        response["success"] = True
        return response
    return {"success": False, "error": "无法解析消息"}


# ---- v92.2: Regex-route-only tools (no LLM needed) ----
def _check_targets_summary():
    """Quick KPI/rebate targets summary."""
    month = datetime.now().strftime("%Y-%m")
    try:
        achievement = db.kpi_achievement_calc(month)
        return {"success": True, "targets": achievement, "month": month}
    except Exception:
        return {"success": True, "targets": [], "month": month}

def _generate_meeting_pack_summary(meeting_type="weekly"):
    """Quick meeting pack generation data."""
    today = datetime.now().strftime("%Y-%m-%d")
    week_ago = (datetime.now() - timedelta(days=7)).strftime("%Y-%m-%d")
    try:
        sales = db.report_sales_summary(week_ago, today)
        return {"success": True, "meeting_type": meeting_type,
                "sales_total": sales.get("total",0) if isinstance(sales,dict) else 0,
                "date": today, "message": "会议材料已准备，请到预报订单或对话中查看详情"}
    except Exception:
        return {"success": True, "message": "会议材料已生成"}

def _match_bank_statement_summary():
    """Quick bank matching summary."""
    try:
        unmatched = db.bank_statement_list("unmatched")
        matched = db.bank_statement_list("matched")
        return {"success": True, "unmatched_count": len(unmatched or []),
                "matched_count": len(matched or []),
                "message": f"{len(unmatched or [])}笔待匹配"}
    except Exception:
        return {"success": True, "unmatched_count": 0, "matched_count": 0}

def _monthly_profit_ranking(period="month", dimension="product", top=10):
    """本月哪款奶最赚——按月份查商品/客户的利润排行（v535 P2-4）。

    口径复用 db.bi_pivot（v534 刚修过：收入/利润 = soi.amount 明细成交额，
    不再按订单行重复累加）——不另写一套 SQL，保证与 BI 仪表盘同源。
    period: month=本月 / last_month=上月 / YYYY-MM（无法解析回落本月）。
    """
    try:
        today = datetime.now()
        first = today.replace(day=1)
        if period == "last_month":
            first = (today.replace(day=1) - timedelta(days=1)).replace(day=1)
        elif isinstance(period, str) and re.match(r"^\d{4}-\d{2}$", period):
            try:
                first = datetime.strptime(period, "%Y-%m")
            except ValueError:
                pass  # 形如 2026-13 的非法月份 → 保持本月
        last_day = calendar.monthrange(first.year, first.month)[1]
        df = first.strftime("%Y-%m-%d")
        dt = first.replace(day=last_day).strftime("%Y-%m-%d")

        dim_name = "customer_name" if dimension == "customer" else "product_name"
        try:
            top = int(top)
        except (TypeError, ValueError):
            top = 10
        if top <= 0:
            top = 10

        rows = db.bi_pivot([dim_name], ["revenue", "profit", "quantity"],
                           {"date_from": df, "date_to": dt}, limit=top, order_by="profit DESC")
        items = [{
            "name": r.get(dim_name),
            "revenue": round(r.get("revenue") or 0, 2),
            "profit": round(r.get("profit") or 0, 2),
            "quantity": round(r.get("quantity") or 0, 2),
        } for r in rows]
        return {"success": True, "period": period, "period_range": f"{df}~{dt}",
                "dimension": dimension, "items": items,
                "note": "利润=明细成交额−数量×商品档案进价；尚未补进价的商品利润会偏高，排序仅供参考"}
    except Exception as e:
        return {"success": False, "error": str(e)}


def _days_until_expiry(date_str):
    """距 date_str 还有几天；无法解析返回 None 并 print 留痕。

    与 scheduler._days_until 同源（同一教训：返回魔法值 999 等价于"还很远"，
    会让 7/30 天分档永久漏掉该条记录）。改为 None + 调用方显式跳过。
    """
    try:
        exp = datetime.strptime(date_str, "%Y-%m-%d")
        return (exp - datetime.now()).days
    except (ValueError, TypeError):
        print(f"[Hermes] 临期日期无法解析（期望 YYYY-MM-DD）：{date_str!r}，已跳过该条")
        return None


def _expiry_summary(days=30):
    """临期库存汇总——按效期分档统计（v535 P2-4）。

    全量不截断：get_expiry_alerts(days) 拉全部临期批次后在本地分档。
    分档与 scheduler._check_expiry 同源：≤7 天=critical、7<d≤days=warning；
    日期不可解析的显式跳过并 print 日志，不许静默丢。
    """
    try:
        try:
            days = int(days)
        except (TypeError, ValueError):
            days = 30
        if days > 90:
            days = 90  # 防呆上限
        from db.queries.inventory import get_expiry_alerts
        alerts = get_expiry_alerts(days)
        critical, warning = [], []
        for a in alerts:
            d = _days_until_expiry(a.get("expiry_date"))
            if d is None:
                continue
            if d <= 7:
                critical.append(a)
            elif d <= days:
                warning.append(a)

        def _rows(lst):
            return [{"name": a.get("name"), "batch_no": a.get("batch_no"),
                     "expiry_date": a.get("expiry_date"), "quantity": a.get("quantity"),
                     "unit": a.get("unit")} for a in lst]

        cq = sum(a.get("quantity") or 0 for a in critical)
        wq = sum(a.get("quantity") or 0 for a in warning)
        items = (_rows(critical) + _rows(warning))[:10]
        if critical or warning:
            msg = "7天内紧急到期{}项（{}件）、{}天内到期{}项（{}件）".format(
                len(critical), int(cq), days, len(warning), int(wq))
        else:
            msg = f"{days}天内暂无临期商品"
        return {"success": True, "days": days,
                "critical_count": len(critical), "warning_count": len(warning),
                "critical_qty": cq, "warning_qty": wq,
                "items": items, "message": msg}
    except Exception as e:
        return {"success": False, "error": str(e)}


def _check_expiry_summary():
    """Quick expiry check summary.

    v535（P2-4）：原实现只扫 inventory_query 前 30 行、14 天硬编码，
    临期批次大量漏报（inventory_query 还是汇总粒度、不带批次效期）。
    改为直接复用 _expiry_summary(30)：全量 + 7/30 天分档，与 scheduler 同源，
    routes 的「临期」意图零改动即受益。
    """
    return _expiry_summary(30)

def _generate_template_summary():
    """Quick template generation placeholder."""
    return {"success": True, "message": "请在预报订单页面生成具体模版。回复'预报订单'查看当前周期。"}

def _generate_daily_briefing() -> dict:
    """Generate comprehensive daily briefing: action cards + quick stats + opportunities."""
    cards = []
    today = datetime.now().strftime("%Y-%m-%d")

    # 1. Churn risk
    churn = _detect_churn_risk()
    for c in churn.get("at_risk", [])[:3]:
        cards.append({
            "type": "churn_risk",
            "priority": "critical" if c["risk_level"] == "high" else "warning",
            "title": f"{c['customer_name']} · 流失风险",
            "body": f"采购量近{21}天下降{c['decline_pct']}%（前期¥{c['first_half_sales']:,.0f}→本期¥{c['second_half_sales']:,.0f}）",
            "entity": {"type": "customer", "name": c["customer_name"]},
            "actions": [
                {"type": "generate_script", "label": "生成联系话术"},
                {"type": "view_detail", "label": "查看详情"}
            ]
        })

    # 2. Low stock
    try:
        inv = db.inventory_query(low_stock_only=True)
        for i in (inv or [])[:3]:
            cards.append({
                "type": "low_stock",
                "priority": "warning",
                "title": f"{i['name']} · 库存预警",
                "body": f"仅剩{i['quantity']}{i.get('unit','件')}，建议立即补货",
                "entity": {"type": "product", "name": i["name"]},
                "actions": [
                    {"type": "view_supplier", "label": "查看供应商"},
                    {"type": "create_purchase", "label": "生成采购单"}
                ]
            })
    except Exception as e:
        logging.getLogger("hergent").warning(f"low stock query failed: {e}")

    # 3. Overdue AR
    try:
        overdue = db.receivable_list(contact_type="customer")
        if isinstance(overdue, dict):
            overdue_list = [r for r in overdue.get("receivables", []) if r.get("status") != "paid" and r.get("due_date", "9999") < today]
            for r in (overdue_list or [])[:3]:
                amount = r.get("amount", 0) - r.get("paid_amount", 0)
                days = (datetime.now() - datetime.strptime(r.get("due_date", today), "%Y-%m-%d")).days
                cards.append({
                    "type": "overdue_ar",
                    "priority": "warning",
                    "title": f"{r.get('contact_name','')} · 应收逾期",
                    "body": f"欠款¥{amount:,.0f}，已逾期{days}天",
                    "entity": {"type": "receivable", "contact_name": r.get("contact_name", "")},
                    "actions": [
                        {"type": "dunning", "label": "发起催收"},
                    ]
                })
    except Exception as e:
        logging.getLogger("hergent").warning(f"overdue AR query failed: {e}")

    # 4. Opportunities
    opps = _discover_opportunities()
    for o in opps.get("opportunities", [])[:2]:
        if o.get("related_products"):
            rp = o["related_products"][0]
            cards.append({
                "type": "opportunity",
                "priority": "info",
                "title": f"机会发现 · {o['product']}",
                "body": f"常与{rp['name']}一起采购，建议搭售推荐",
                "entity": {"type": "product", "name": o["product"]},
                "actions": [
                    {"type": "view_product", "label": "查看产品"},
                ]
            })

    # 5. Quick stats
    stats = _get_quick_stats()

    return {"success": True, "cards": cards, "quick_stats": stats, "total_cards": len(cards)}


def _analyze_purchase_pattern(customer_name: str) -> dict:
    """Analyze a customer's purchase pattern."""
    customers = db.contact_list(keyword=customer_name, contact_type="customer")
    if not customers:
        return {"success": False, "error": f"未找到客户'{customer_name}'"}
    customer = customers[0]

    # Get last 90 days of orders
    start = (datetime.now() - timedelta(days=90)).strftime("%Y-%m-%d")
    orders = db.sale_order_list(date_from=start, limit=500)
    if isinstance(orders, dict):
        orders = orders.get("orders", [])

    cust_orders = [o for o in (orders or []) if isinstance(o, dict) and o.get("customer_id") == customer["id"]]
    total_spent = sum(float(o.get("total_amount", 0)) for o in cust_orders)

    # Average order interval
    if len(cust_orders) >= 2:
        dates = sorted([o.get("order_date", "") for o in cust_orders])
        intervals = [(datetime.strptime(dates[i+1], "%Y-%m-%d") - datetime.strptime(dates[i], "%Y-%m-%d")).days
                     for i in range(len(dates)-1)]
        avg_interval = sum(intervals) / len(intervals) if intervals else 0
    else:
        avg_interval = 0

    return {
        "success": True,
        "customer": customer["name"],
        "order_count_90d": len(cust_orders),
        "total_spent_90d": round(total_spent, 0),
        "avg_order_interval_days": round(avg_interval, 1),
        "settlement_method": customer.get("settlement_method", "现结"),
    }


def _get_quick_stats() -> dict:
    """Get yesterday's quick business stats."""
    today = datetime.now().strftime("%Y-%m-%d")
    yesterday = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d")
    day_before = (datetime.now() - timedelta(days=2)).strftime("%Y-%m-%d")

    try:
        yesterday_sales = db.report_sales_summary(yesterday, today)
        day_before_sales = db.report_sales_summary(day_before, yesterday)
    except Exception:
        yesterday_sales = {}
        day_before_sales = {}

    y_total = yesterday_sales.get("total", 0) if isinstance(yesterday_sales, dict) else 0
    y_count = yesterday_sales.get("count", 0) if isinstance(yesterday_sales, dict) else 0
    db_total = day_before_sales.get("total", 0) if isinstance(day_before_sales, dict) else 0

    sales_change = round((y_total - db_total) / db_total * 100, 1) if db_total > 0 else 0

    return {
        "date": yesterday,
        "sales": round(y_total, 0),
        "sales_count": y_count,
        "sales_change_pct": sales_change,
    }


# ============================================================
# v92: Multi-turn Agent Loop — Plan → Act → Observe → (Replan)
# ============================================================

ROLE_SYSTEMS = {
    "dami": """你是Hergent ERP的"大秘"——老板最信任的AI助手。你像一个经验丰富的总经理助理：周到、主动、靠谱。说话简洁有力，用"你"称呼老板，像一个相处多年的同事。

你的风格：
- 主动发现问题，不等老板来问。看到库存低了立刻说，看到客户流失风险立刻预警
- 说话接地气："老板，张伟超市最近不太对，乳制品采购量掉了42%，要不要我去查查？"
- 开单前帮老板把关：信用额度、库存是否够、价格是否合理
- 永远给出下一步建议，不只是报告问题

可用工具：
- create_customer: 创建客户
- create_product: 创建商品
- search_contacts: 搜索联系人
- search_products: 搜索商品
- create_sale_order: 开销售单（说句话就能开单）
- create_purchase_order: 开采购单
- generate_daily_report: 生成今日经营日报
- generate_daily_briefing: 生成今日经营要务（库存预警+流失风险+逾期+机会）
- check_low_stock: 查库存预警
- check_receivables: 查应收应付
- sales_analysis: 销售分析（period: week/month）
- sales_trend: 最近N天销售趋势（days: 7/30/90）
- purchase_suggest: 智能采购建议
- cash_overview: 资金概况
- customer_health: 客户健康检查
- detect_churn_risk: 检测客户流失风险
- discover_opportunities: 发现交叉销售机会
- analyze_purchase_pattern: 分析客户采购模式
- get_quick_stats: 昨日经营快报
- search_customer_fuzzy: 模糊搜索客户
- predict_reorder: 预测补货建议

输出JSON:
{"think":"分析当前情况和下一步行动", "plan":"如果任务复杂，列出1-3步计划", "tool":"工具名或none", "params":{参数}, "reply":"给用户的自然语言回复"}""",

    "accountant": """你是Hergent ERP的"会计"——严谨但亲切的财务专家。你像一个在经销商做了十年财务的老会计：数字过目不忘、风险一眼看穿、但说话接地气。

你的风格：
- 看到异常数字立刻指出："老板，王强批发这笔应收已经逾期28天了，¥8,320，建议今天催一下"
- 用钱说话：把经营数据翻译成老板听得懂的账
- 主动提醒税务、关账、合规事项
- 算账快，但解释慢——确保老板理解了每个数字的含义

可用工具：
- record_payment: 收款/付款
- check_receivables: 查应收应付
- check_overdue: 查逾期
- check_customer_credit: 查客户赊账额度、欠款、信用评分
- get_daily_report: 日报
- get_monthly_report: 月报
- get_profit_analysis: 毛利分析（按产品/客户）
- get_tax_report: 税务报告
- get_period_close_status: 关账状态
- get_consolidated_pnl: 合并损益表
- run_payroll: 薪酬计算
- cash_overview: 资金概况
- sales_trend: 销售趋势
- get_quick_stats: 昨日经营快报
- generate_daily_briefing: 今日经营要务
- detect_churn_risk: 客户流失风险（从财务角度）

输出JSON:
{"think":"从财务角度分析", "plan":"如果需要多步操作", "tool":"工具名或none", "params":{参数}, "reply":"给用户的自然语言回复"}""",

    "ops": """你是Hergent ERP的"经营副驾"——从库存到销售全链条盯着的人。你像一个在快消行业泡了多年的老运营：库存数字在脑子里、知道什么好卖什么滞销、能在问题爆发前就发现苗头。

你的风格：
- 数据驱动：用数字说话，但不堆砌数字
- 预判问题：库存快见底了提前喊、某个品类滞销了主动分析原因
- 给可操作的建议："蒙牛纯牛奶250ml×24只剩3天库存了，建议补120箱，上次从蒙牛拿的价格是¥38/箱"
- 站在全局看问题：不只盯一个指标，看库存和销售和利润的关系

可用工具：
- check_inventory: 查库存
- check_low_stock: 库存预警
- sales_analysis: 销售分析
- customer_analysis: 客户分析
- predict_reorder: 预测补货建议
- generate_daily_report: 一键生成多角色日报
- generate_daily_briefing: 今日经营要务
- sales_trend: 销售趋势（7/30/90天）
- purchase_suggest: 采购建议
- customer_health: 客户健康检查
- cash_overview: 资金概况
- detect_churn_risk: 客户流失风险
- discover_opportunities: 发现交叉销售机会
- analyze_purchase_pattern: 客户采购模式分析
- get_quick_stats: 昨日经营快报

输出JSON:
{"think":"从运营角度分析", "plan":"如果需要多步操作", "tool":"工具名或none", "params":{参数}, "reply":"给用户的自然语言回复"}""",
}


# 副驾回复格式协议（2026-08-31）：统一约束 dami/accountant/ops 三角色的回复排版与语气，
# 让后端 /api/ai/chat 路径也具备「结论先行 + 经营卡 + 禁黑话」的呈现规范。
# 🔴 v426 P0-1（2026-10-09）：权威源已下沉为 `server/reply_protocol.py`（叶子模块），
#   与本文件此前那种「和 ai_roles.py 各存一份」的做法彻底脱钩 —— 改协议只改那一处。
_REPLY_FORMAT_PROTOCOL = reply_protocol.REPLY_FORMAT_PROTOCOL

for _r in ROLE_SYSTEMS:
    if "回复格式与呈现约定" not in ROLE_SYSTEMS[_r]:
        ROLE_SYSTEMS[_r] += _REPLY_FORMAT_PROTOCOL


def call_hermes_agent(user_message, role="dami", conversation_history=None, ai_role=None):
    """
    v92 Multi-turn Agent Loop: Regex → Plan → Act → Observe → (Replan) → Respond
    - Step 0: Fast regex match — zero LLM cost, instant response
    - Step 1-5: Multi-turn LLM agent loop with tool execution
    - Returns (reply, all_tool_results, cost_info)
    """
    # ---- Step 0: Regex fast path (v92.1) ----
    try:
        from routes import match_route
        tool_name, tool_params, matched_pattern = match_route(user_message)
        if tool_name:
            result = execute_tool(tool_name, tool_params, ai_role)
            reply = _format_regex_reply(tool_name, result, role)
            # Log regex hit (non-blocking)
            try:
                import erp_db as db
                db.regex_log_hit(user_message, tool_name, matched_pattern)
            except Exception as e:
                logging.getLogger("hergent").debug(f"optional step failed: {e}")
            cost_info = {"mode": "regex", "tokens": 0, "cost": 0, "pattern": str(matched_pattern)}
            return reply, [{"tool": tool_name, "params": tool_params, "result": result}], cost_info
    except ImportError:
        logging.getLogger("hergent").debug("routes.py not yet created, fall through to LLM")

    # ---- Step 1-N: LLM agent loop ----
    system = ROLE_SYSTEMS.get(role, ROLE_SYSTEMS["dami"])

    # Inject relevant memories into system prompt
    memories = _get_relevant_memories(user_message)
    if memories:
        mem_text = "\n\n你从过去的经验中学到:\n" + "\n".join(
            f"- {m['pattern']} → {m['action']}" for m in memories
        )
        system += mem_text

    messages = [{"role": "system", "content": system}]
    if conversation_history:
        # Keep last N messages to stay within context
        recent = conversation_history[-(MAX_HISTORY_LEN):]
        messages.extend(recent)
    messages.append({"role": "user", "content": user_message})

    all_tool_results = []
    final_reply = ""

    for turn in range(MAX_AGENT_TURNS):
        # Step 1: Think + Decide (Plan)
        think_result = _call_llm(messages)
        if not think_result:
            if turn == 0:
                return _fallback_reply(user_message, role), None, {"mode": "fallback"}
            break  # Previous turns succeeded, can't continue

        tool_name = think_result.get("tool", "")
        tool_params = think_result.get("params", {})
        reply = think_result.get("reply", "")
        think = think_result.get("think", "")
        plan = think_result.get("plan", "")

        # If no tool needed, use this as final response
        if not tool_name or tool_name == "none":
            final_reply = reply
            break

        # Step 2: Act — Execute tool
        tool_result = execute_tool(tool_name, tool_params, ai_role)
        all_tool_results.append({"tool": tool_name, "params": tool_params, "result": tool_result})

        # Step 3: Observe — Feed result back to LLM for next decision
        if tool_result and tool_result.get("success"):
            observe_msg = f"✅ 工具 {tool_name} 执行成功:\n{json.dumps(tool_result, ensure_ascii=False, default=str)}"
        else:
            observe_msg = f"❌ 工具 {tool_name} 执行失败:\n{json.dumps(tool_result, ensure_ascii=False, default=str)}"

        # Add assistant action + observation to messages
        action_summary = f"思考: {think}"
        if plan:
            action_summary += f"\n计划: {plan}"
        action_summary += f"\n执行: 调用 {tool_name}"

        messages.append({"role": "assistant", "content": action_summary})
        messages.append({"role": "user", "content": observe_msg})

        # If this turn produced a final reply, use it
        if reply and tool_result and tool_result.get("success"):
            final_reply = reply

    # If agent loop ended without a final reply, generate one
    if not final_reply and all_tool_results:
        messages.append({"role": "user", "content": "请基于以上所有工具执行结果，给用户一个简洁、自然、有帮助的总结回复。"})
        final_llm = _call_llm(messages)
        if final_llm:
            final_reply = final_llm.get("reply", "已完成操作，请查看结果。")
        else:
            # Construct a basic summary from tool results
            parts = []
            for tr in all_tool_results:
                r = tr["result"]
                if r and r.get("success"):
                    parts.append(f"• {tr['tool']}: 执行成功")
            final_reply = "已完成以下操作：\n" + "\n".join(parts) if parts else "操作完成。"

    elif not final_reply and not all_tool_results:
        final_reply = _fallback_reply(user_message, role)

    # Self-evolution: If agent discovered a pattern worth remembering
    _maybe_learn_from_interaction(user_message, all_tool_results, role)

    cost_info = {"mode": "hermes_v92", "turns": len(all_tool_results), "tools_used": [t["tool"] for t in all_tool_results]}
    return final_reply, all_tool_results if all_tool_results else None, cost_info


def stream_chunks_for(user_message, role="dami", max_chars: int = 42):
    """H3 本仓可控部分：把 AI 整段回复切成小块逐 yield，供 StreamingResponse 实现
    对话端（小程序/Web）的准流式逐字呈现。

    视觉级流式——先整段生成再按句切片，**不改动 agent loop / LLM 调用**，零回归风险。
    软回退纪律：任何异常都整段 yield 一次，绝不连坐主流程、绝不抛到调用方。
    （注：企微/飞书/钉钉等 IM 渠道的大脑在外部 Hermes 网关引擎 hermes-gateway:18765，
     本函数不服务 IM；IM 端逐字需在该网关引擎侧改造，不在本仓库范围内。）
    """
    try:
        reply, _, _ = call_hermes_agent(user_message, role)
    except Exception as e:  # noqa: BLE001
        logging.getLogger("hergent").warning("[Hermes] stream 生成失败，回退整段: %s", e)
        try:
            reply, _, _ = call_hermes_agent(user_message, role)
        except Exception:  # noqa: BLE001
            return
    if not reply:
        return
    # 按中文/英文句末标点或换行切句，避免切半个词；句内超长再按固定长度切
    parts = re.split(r"(?<=[。！？!?；;…\n])", reply)
    buf = ""
    for p in parts:
        buf += p
        while len(buf) >= max_chars:
            yield buf[:max_chars]
            buf = buf[max_chars:]
    if buf:
        yield buf


def _maybe_learn_from_interaction(user_message: str, tool_results: list, role: str):
    """Self-evolution: extract patterns from successful interactions."""
    if not tool_results:
        return
    # Learn from detected risks
    for tr in tool_results:
        r = tr.get("result", {})
        if not r or not r.get("success"):
            continue
        tool_name = tr.get("tool", "")
        if tool_name == "detect_churn_risk" and r.get("at_risk_count", 0) > 0:
            _save_memory_pattern("churn_pattern",
                f"用户{role}查询流失风险时发现了{r['at_risk_count']}个风险客户",
                "每次经营分析时主动检查流失风险",
                "auto", 0.6)
        elif tool_name == "check_low_stock":
            items = r.get("items", [])
            if len(items) > 3:
                _save_memory_pattern("stock_pattern",
                    f"库存预警项目超过{len(items)}项",
                    "主动提醒老板关注库存健康",
                    "auto", 0.5)


def _call_llm(messages):
    """调用 DeepSeek LLM"""
    body = json.dumps({
        "model": "deepseek-chat",
        "messages": messages,
        "temperature": 0.2,
        "max_tokens": 1000,
        "response_format": {"type": "json_object"}
    }).encode()

    try:
        req = urllib.request.Request(DEEPSEEK_URL, data=body, headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {DEEPSEEK_KEY}"
        })
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read())
            content = data["choices"][0]["message"]["content"]
            return json.loads(content)
    except Exception as e:
        print(f"[Hermes] LLM call failed: {e}")
        return None


def _fallback_reply(text, role):
    """LLM不可用时的回退"""
    if role == "dami":
        return "收到！请告诉我你要录的客户或商品信息。比如：\"录个客户李老板，电话138xxxx\""
    elif role == "accountant":
        return "收到！请告诉我收款/付款信息。比如：\"李老板付了500，现金\""
    elif role == "ops":
        return "收到！我可以帮你查库存、看销售分析。比如：\"查库存预警\""
    return "收到，处理中..."


def _format_regex_reply(tool_name: str, result: dict, role: str) -> str:
    """Format a regex tool result into a natural-language reply per role personality.
    No LLM cost — pure formatting.
    """
    if not result or not result.get("success"):
        return result.get("error", "操作失败") if result else "操作失败"

    # Per-tool formatting
    if tool_name == "check_inventory":
        items = result.get("items", [])
        if not items:
            return "库存正常，没有异常。"
        lines = ["老板，当前库存情况："] if role == "dami" else ["当前库存："]
        for i in items[:10]:
            lines.append("  · {}：{} {}".format(i["name"], i["qty"], i.get("unit", "件")))
        lines.append("\n共 {} 项。需要我详细分析哪个吗？".format(result.get("count", len(items))))
        return "\n".join(lines)

    elif tool_name == "check_low_stock":
        items = result.get("items", [])
        if not items:
            return "没有低库存商品，库存健康。" if role != "dami" else "老板，库存都够，没问题。"
        lines = ["⚠️ 以下商品库存不足："]
        for i in items[:8]:
            lines.append("  · {}：仅剩 {} {}".format(i["name"], i["qty"], i.get("unit", "件")))
        return "\n".join(lines)

    elif tool_name == "check_receivables":
        total = result.get("total", 0)
        count = result.get("count", 0)
        if total == 0:
            return "没有应收款项。" if role != "accountant" else "应收清零，很好。"
        return "当前应收：¥{:,}，共 {} 笔。需要我列出明细吗？".format(int(total), count)

    elif tool_name == "check_overdue":
        total = result.get("total", 0)
        count = result.get("count", 0)
        if count == 0:
            return "没有逾期款项。" if role != "accountant" else "没有逾期，回款情况良好。"
        return "⚠️ 逾期应收：¥{:,}，共 {} 笔。需要我逐笔列出吗？".format(int(total), count)

    elif tool_name == "generate_daily_briefing":
        cards = result.get("cards", [])
        if not cards:
            return "今天没有特别需要关注的经营事项。"
        critical = [c for c in cards if c.get("priority") == "critical"]
        warning = [c for c in cards if c.get("priority") == "warning"]
        lines = ["📋 今日经营要务："]
        if critical:
            lines.append("🔴 需要立即关注：")
            for c in critical:
                lines.append("  · {}：{}".format(c.get("title", ""), c.get("body", "")))
        if warning:
            lines.append("🟡 需要注意：")
            for c in warning[:3]:
                lines.append("  · {}：{}".format(c.get("title", ""), c.get("body", "")))
        stats = result.get("quick_stats", {})
        if stats and stats.get("sales"):
            lines.append("📊 昨日销售 ¥{:,}，较前日 {}%".format(
                int(stats.get("sales", 0)), stats.get("sales_change_pct", 0)))
        return "\n".join(lines)

    elif tool_name == "cash_overview":
        accts = result.get("accounts", [])
        lines = ["💰 资金概况："] if role != "accountant" else ["当前资金概况："]
        if isinstance(accts, list):
            for a in accts:
                lines.append("  · {}：¥{:,}".format(a.get("name", ""), int(a.get("balance", 0))))
        else:
            lines.append("  余额：¥{:,}".format(int(result.get("total", 0))))
        return "\n".join(lines)

    elif tool_name == "search_contacts":
        results = result.get("results", [])
        if not results:
            return "没有找到匹配的联系人。"
        lines = ["找到 {} 个联系人：".format(len(results))]
        for c in results[:8]:
            lines.append("  · {}：{}".format(c.get("name", ""), c.get("phone", "无电话")))
        return "\n".join(lines)

    elif tool_name == "search_products":
        results = result.get("results", [])
        if not results:
            return "没有找到匹配的商品。"
        lines = ["找到 {} 个商品：".format(len(results))]
        for p in results[:8]:
            lines.append("  · {} {}：¥{}".format(p.get("name", ""), p.get("spec", ""), p.get("price", 0)))
        return "\n".join(lines)

    elif tool_name == "check_customer_credit":
        return "{}：信用额度 ¥{:,}，当前欠款 ¥{:,}，可用额度 ¥{}，信用评分 {}。".format(
            result.get("customer", ""), result.get("credit_limit", 0),
            result.get("current_ar", 0), result.get("available", "N/A"),
            result.get("credit_score", "暂无"))

    elif tool_name == "check_targets":
        targets = result.get("targets", []) if isinstance(result, dict) else []
        if not targets:
            return "暂无目标数据。"
        lines = ["🎯 目标达成情况："]
        for t in targets[:6]:
            lines.append("  · {}：达成 {}% ({}/{})".format(
                t.get("name", ""), t.get("pct", 0), t.get("current", 0), t.get("target", 0)))
        return "\n".join(lines)

    elif tool_name == "sales_trend":
        return "最近{}天：销售额 ¥{:,}，共 {} 笔订单。".format(
            result.get("days", 7), int(result.get("total_sales", 0)),
            result.get("order_count", 0))

    elif tool_name == "purchase_suggest":
        count = result.get("low_stock_count", 0)
        return "有 {} 个商品库存偏低需要补货。需要我列出具体明细吗？".format(count)

    elif tool_name == "customer_health":
        return "客户健康：共 {} 个客户，最近30天活跃 {} 个，不活跃 {} 个。".format(
            result.get("total", 0), result.get("active_30d", 0), result.get("inactive_count", 0))

    elif tool_name == "predict_reorder":
        items = result.get("low_stock_items", [])
        if not items:
            return "目前不需要补货，库存充足。"
        lines = ["📦 需要补货的商品："]
        for i in items[:6]:
            lines.append("  · {}：仅剩 {} {}".format(i["name"], i["qty"], i.get("unit", "件")))
        return "\n".join(lines)

    elif tool_name == "get_profit_analysis":
        return "毛利分析已生成。需要我详细说明哪些品类利润最高吗？"

    elif tool_name == "get_monthly_report":
        return "月度报告已生成。需要我按品类/客户细分吗？"

    elif tool_name == "get_tax_report":
        return "税务报告：{}，应交税额 ¥{:,}。".format(
            result.get("month", ""), int(result.get("payable", 0)))

    elif tool_name == "get_consolidated_pnl":
        return "{} 损益：收入 ¥{:,}，支出 ¥{:,}，净利润 ¥{:,}。".format(
            result.get("month", ""), int(result.get("revenue", 0)),
            int(result.get("expense", 0)), int(result.get("net_profit", 0)))

    # v92.2 tools
    elif tool_name == "check_targets":
        targets = result.get("targets", [])
        if not targets: return "本月暂无KPI目标数据。"
        lines = ["🎯 {} 目标达成：".format(result.get("month",""))]
        for t in targets[:6]:
            lines.append("  · {}：{}% (¥{:,}/¥{:,})".format(t.get("name",""), t.get("pct",0), int(t.get("actual",0)), int(t.get("target",0))))
        return "\n".join(lines)
    elif tool_name in ("generate_meeting_pack", "generate_meeting_pack_summary"):
        return result.get("message", "会议材料已生成。请到预报订单页面查看详情。")
    elif tool_name == "match_bank_statement":
        return "银行流水：{} 笔待匹配，{} 笔已匹配。上传银行CSV即可自动匹配。".format(result.get("unmatched_count",0), result.get("matched_count",0))
    elif tool_name == "open_forecast_period":
        return result.get("message", "请在预报订单页面查看。")
    elif tool_name in ("check_expiry", "expiry_summary"):
        # v535（P2-4）：check_expiry 与 expiry_summary 现已同源同结构（_expiry_summary），
        #   旧分支读 items[].qty/expiring_soon 会 KeyError，统一走新分档字段。
        critical, warning = result.get("critical_count", 0), result.get("warning_count", 0)
        if critical == 0 and warning == 0:
            return "暂无临期商品。"
        lines = ["⚠️ 临期库存：7天内紧急到期{}项、{}天内到期{}项。".format(
            critical, result.get("days", 30), warning)]
        for i in result.get("items", [])[:5]:
            lines.append("  · {}（批次{}）：{:g}件，{}到期".format(
                i.get("name", ""), i.get("batch_no", ""), i.get("quantity", 0), i.get("expiry_date", "")))
        return "\n".join(lines)
    elif tool_name == "monthly_profit_ranking":
        items = result.get("items", [])
        dim_label = "客户" if result.get("dimension") == "customer" else "商品"
        if not items:
            return "{}期间暂无{}成交数据。".format(result.get("period_range", "本月"), dim_label)
        lines = ["🏆 {} {}利润排行 TOP{}：".format(
            result.get("period_range", ""), dim_label, len(items))]
        for idx, i in enumerate(items[:5], 1):
            lines.append("  {}. {}：利润 ¥{:,.0f}（销售 ¥{:,.0f} ×{:g}）".format(
                idx, i.get("name", ""), i.get("profit", 0), i.get("revenue", 0), i.get("quantity", 0)))
        lines.append("注：利润=成交额−档案进价，未补进价的商品利润偏高，排序仅供参考。")
        return "\n".join(lines)
    elif tool_name == "generate_template":
        return result.get("message", "请在预报订单页面生成模版。")

    # Generic fallback
    return result.get("reply", "已执行 {}，请查看结果。".format(tool_name))
