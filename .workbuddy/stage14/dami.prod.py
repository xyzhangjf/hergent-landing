"""
Hergent ERP — 大秘（含自进化记忆）
负责通过自然语言对话完成客户/供应商/商品的录入和查询
越用越聪明：纠错学习 + 模式积累 + 习惯预测
"""

import json, logging
import erp_db as db
from erp_db import get_ai_mode, WRITE_INTENTS
from ai_engine import parse_user_message, simple_fallback, audit_ai_action
from memory import (
    find_similar_corrections, auto_learn_from_action,
    get_smart_suggestions, log_interaction, get_learning_stats
)

# 存储每个用户的对话上下文
_conversations = {}  # {"user_id:role": [{"role":"user"|"assistant","content":"..."}]}


def handle_message(user_id, text, role='dami'):
    """
    处理用户消息，返回 (reply, action_result, cost_info, suggestions)
    """
    from ai_engine import get_stats
    stats_before = get_stats()

    # 获取上下文 (per-role独立上下文)
    ctx_key = f"{user_id}:{role}"
    ctx = _conversations.get(ctx_key, [])

    # AI 解析
    result = parse_user_message(text, context=ctx[-6:] if ctx else None)
    if not result:
        result = simple_fallback(text)

    stats_after = get_stats()
    cost_info = {
        "mode": "ai" if stats_after["ai"] > stats_before["ai"] else "local",
        "local_count": stats_after["local"],
        "ai_count": stats_after["ai"]
    }

    intent = result.get("intent", "unknown")
    params = result.get("params", {})
    missing = result.get("missing", [])
    reply = result.get("reply", "收到，我来处理。")

    # AI mode check
    mode = get_ai_mode()
    if mode == "disabled":
        return "AI 已暂停工作。请使用传统 ERP 模式操作，或在设置中重新启用。", None, {}, []
    if mode == "readonly" and intent in WRITE_INTENTS:
        return f"当前为只读咨询模式，「{intent}」操作已拦截。如需执行，请切换到自动模式。", None, {}, []

    # 🔍 查历史记忆：有没有类似纠错？只补充偏好字段，不覆盖用户明确输入的名字
    corrections = find_similar_corrections(user_id, text)
    if corrections:
        last_correction = corrections[0]
        if last_correction.get("params_json"):
            try:
                corrected_params = json.loads(last_correction["params_json"])
                # 只补充 settlement_method / credit_days 等偏好，不覆盖 name / phone
                for k in ["settlement_method", "credit_days", "address"]:
                    if k in corrected_params and not params.get(k):
                        params[k] = corrected_params[k]
                if corrected_params.get("name") or corrected_params.get("phone"):
                    reply += "\n💡 已参考历史偏好"
            except Exception as e:
                logging.getLogger("hergent").debug(f"optional step failed: {e}")

    # 🧠 智能建议
    suggestions = get_smart_suggestions(user_id, text, intent)

    # 保存上下文 (per-role)
    ctx.append({"role": "user", "content": text})
    ctx.append({"role": "assistant", "content": reply})
    if len(ctx) > 20:
        ctx = ctx[-20:]
    _conversations[ctx_key] = ctx

    # 如果有缺失字段，返回提问
    if missing:
        log_interaction(user_id, text, reply, intent, cost_info["mode"], 1)
        return reply, None, cost_info, suggestions

    # 置信度不够 → 不执行操作，让上层走 Hermes
    confidence = result.get("confidence", 0.5) if isinstance(result, dict) else 0.5
    if confidence < 0.5:
        return reply, None, cost_info, suggestions

    # 根据意图执行操作
    action_result = None
    if intent == "create_task":
        import erp_db as db
        tid = db.task_create(name=params.get('name','定时任务'), freq=params.get('freq','daily'), run_time=params.get('time','09:00'), prompt=text, role='dami', user_id=user_id)
        return f"✅ 定时任务已创建！\n📋 {params.get('name','')}\n⏰ {params.get('freq','daily')} {params.get('time','09:00')} 执行\n\n到时我会自动处理。", {"success":True,"id":tid}, cost_info, []

    if intent == "create_customer":
        action_result = _execute_create_contact(params)
        if action_result.get("success"):
            reply = f"✅ 已录入{params.get('type','客户')}：{params['name']}\n{action_result.get('detail','')}"
            auto_learn_from_action(user_id, intent, {**params, **action_result})
        else:
            reply = f"❌ 录入失败：{action_result.get('error','')}"
    elif intent == "create_sale_order":
        action_result = _execute_create_sale_order(params)
        if action_result.get("success"):
            reply = f"✅ 销售单已创建！\n📋 {action_result.get('order_no','')}\n👤 {params.get('customer_name','')}\n💰 金额：¥{action_result.get('total_amount',0):.2f}"
            if action_result.get('detail'): reply += f"\n{action_result['detail']}"
            # Suggest delivery
            reply += f"\n\n需要发货吗？"
        else:
            reply = f"❌ 开单失败：{action_result.get('error','')}"
    elif intent == "create_product":
        action_result = _execute_create_product(params)
        if action_result.get("success"):
            reply = f"✅ 已录入商品：{params['name']}\n{action_result.get('detail','')}"
            auto_learn_from_action(user_id, intent, {**params, **action_result})
        else:
            reply = f"❌ 录入失败：{action_result.get('error','')}"
    elif intent == "query":
        action_result = _execute_query(params, text)

    # 附上建议
    if suggestions:
        reply += "\n" + "\n".join(suggestions)

    # 📝 记录日志
    log_interaction(user_id, text, reply, intent, cost_info["mode"],
                    1 if (action_result and action_result.get("success")) else 0)

    return reply, action_result, cost_info, suggestions


def handle_correction(user_id, original_input, correct_params, role='dami'):
    """
    用户纠正大秘的错误
    correct_params: {"name": "正确值", ...}
    """
    from memory import save_correction

    # 找到之前的交互
    ctx_key = f"{user_id}:{role}"
    ctx = _conversations.get(ctx_key, [])
    ai_output = ""
    for msg in reversed(ctx):
        if msg["role"] == "assistant":
            ai_output = msg["content"]
            break

    save_correction(
        user_id=user_id,
        original_input=original_input,
        ai_result={"reply": ai_output},
        correct_result=str(correct_params),
        intent_type=correct_params.get("_intent", "create_customer"),
        correct_params=correct_params
    )

    return f"✅ 已记住纠正！下次不会再错了。学到了：{json.dumps(correct_params, ensure_ascii=False)}"


def get_dami_stats(user_id, role='dami'):
    """获取大秘学习统计"""
    stats = get_learning_stats(user_id)
    ctx_key = f"{user_id}:{role}"
    ctx_count = len(_conversations.get(ctx_key, [])) // 2
    return {
        **stats,
        "conversation_rounds": ctx_count,
        "summary": f"📊 我已处理 {stats['interactions']} 次交互，本地处理率 {stats['local_rate']}，学习了 {stats['patterns']} 个模式，被纠正 {stats['corrections']} 次"
    }


def _check_credit(customer_id, total_amount):
    """Check customer credit limit. Returns (ok, message)."""
    try:
        cust = db.contact_get(customer_id)
        credit_limit = (cust.get('credit_limit', 0) or 0) if cust else 0
        if credit_limit <= 0:
            return True, ""
        ar_rows = db.receivable_list(contact_type='customer')
        current_ar = sum(
            r['amount'] - r.get('paid_amount', 0)
            for r in ar_rows.get('receivables', [])
            if r.get('contact_id') == customer_id and r.get('status') != 'paid'
        )
        if current_ar + total_amount > credit_limit:
            return False, f"超信用额度（可用¥{credit_limit - current_ar:.0f}，本次¥{total_amount:.0f}）"
        return True, ""
    except Exception:
        return True, ""

def _check_stock(items):
    """Check stock for each item. Returns [(name, current, need, warning), ...]."""
    warnings = []
    try:
        for it in items:
            pid = it.get('product_id')
            if not pid:
                continue
            inv = db.inventory_query(product_id=pid)
            current = sum(r.get('quantity', 0) for r in inv) if inv else 0
            need = it.get('quantity', 0)
            if current < need:
                pname = it.get('product_name', '?')
                warnings.append((pname, current, need,
                               f"库存不足：{pname} 库存{current}，需要{need}"))
    except Exception as e:
        logging.getLogger("hergent").warning(f"stock warning check failed: {e}")
    return warnings

def _execute_create_sale_order(params):
    """执行创建销售单 — 按名称查客户和商品"""
    try:
        customer_name = params.get("customer_name", "")
        items = params.get("items", [])
        if not customer_name or not items:
            return {"success": False, "error": "缺少客户名或商品信息"}

        # 查客户
        cust_list = db.contact_list(keyword=customer_name, contact_type='customer')
        if not cust_list:
            return {"success": False, "error": f"未找到客户「{customer_name}」，请先录入"}
        customer = cust_list[0]
        customer_id = customer['id']
        customer_display = customer['name']
        if customer.get('phone'): customer_display += f"({customer['phone']})"

        # 查商品并补充价格
        enriched_items = []
        total = 0
        for it in items:
            pid = it.get('product_id')
            pname = it.get('product_name', '')
            if not pid and pname:
                plist = db.product_list(keyword=pname)
                if plist:
                    p = plist[0]
                    pid = p['id']
                    if not it.get('unit_price') or it['unit_price'] <= 0:
                        it['unit_price'] = p.get('sale_price') or 0
                    pname = p['name']
            if not pid:
                return {"success": False, "error": f"未找到商品「{pname}」，请先录入"}
            qty = it.get('quantity', 1)
            price = it.get('unit_price', 0)
            amt = qty * price
            total += amt
            enriched_items.append({"product_id": pid, "product_name": pname, "quantity": qty, "unit_price": price, "amount": amt})

        # 信用额度检查
        ok, msg = _check_credit(customer_id, total)
        if not ok:
            return {"success": False, "error": msg, "risk_level": "high",
                    "confirm_text": f"超信用额度！客户{customer['name']}额度不足"}

        # 库存检查（不拦截，但警告）
        stock_warnings = _check_stock(enriched_items)

        # 创建销售单
        result = db.sale_order_create(customer_id, enriched_items, note=params.get('note',''), discount=params.get('discount',0))
        # v856/T15²: 失败时 result 是 {'error':...}，原实现继续取 result['order_no'] 会抛
        #   KeyError，被外层 except 吞成 "error: 'order_no'" —— 用户看不到真正原因（如信用超限）。
        if result.get('error'):
            return {"success": False, "error": result['error']}
        audit_ai_action("大秘", "创建销售单", "sales", result.get('id', 0),
                        f"客户:{customer['name']}, 金额:¥{total:.2f}, 商品:{len(enriched_items)}种")
        item_texts = []
        for it in enriched_items:
            item_texts.append(it['product_name'] + "x" + str(it['quantity']) + " ¥" + str(int(it['amount'])))
        detail = "商品：" + "，".join(item_texts)
        if stock_warnings:
            detail += "\n⚠️ " + "\n".join(w[-1] for w in stock_warnings)
        return {"success": True, "order_no": result['order_no'], "total_amount": total, "detail": detail,
                "customer_id": customer_id, "customer_name": customer['name'],
                "risk_level": "high",
                "confirm_text": f"已创建销售单 #{result['order_no']}\n客户：{customer['name']}\n金额：¥{total:.2f}"}
    except Exception as e:
        return {"success": False, "error": str(e)}

def _execute_create_contact(params):
    """执行创建客户/供应商"""
    try:
        cid = db.contact_create(
            name=params["name"],
            contact_type=params.get("type", "customer"),
            phone=params.get("phone", ""),
            address=params.get("address", ""),
            settlement_method=params.get("settlement_method", "现结"),
            credit_days=params.get("credit_days", 0)
        )
        audit_ai_action("大秘", f"创建{params.get('type','客户')}", "contacts", cid,
                        f"{params['name']}, {params.get('phone','-')}, {params.get('settlement_method','现结')}")
        detail = f"电话：{params.get('phone','-')} | {params.get('settlement_method','现结')}"
        if params.get("credit_days"):
            detail += f" {params['credit_days']}天"
        return {"success": True, "id": cid, "detail": detail,
                "risk_level": "low",
                "confirm_text": f"已创建{params.get('type','客户')}：{params['name']}"}
    except Exception as e:
        return {"success": False, "error": str(e)}


def _execute_create_product(params):
    """执行创建商品"""
    try:
        pid = db.product_create(
            name=params["name"],
            spec=params.get("spec", ""),
            unit=params.get("unit", "件"),
            brand=params.get("brand", ""),
            category=params.get("category", ""),
            purchase_price=params.get("purchase_price", 0),
            sale_price=params.get("sale_price", 0),
            safety_stock=params.get("safety_stock", 0)
        )
        audit_ai_action("大秘", "创建商品", "products", pid,
                        f"{params['name']}, 进¥{params.get('purchase_price',0)}, 售¥{params.get('sale_price',0)}")
        detail = f"进价¥{params.get('purchase_price',0)} | 售价¥{params.get('sale_price',0)}"
        return {"success": True, "id": pid, "detail": detail,
                "risk_level": "low",
                "confirm_text": f"已创建商品：{params['name']}"}
    except Exception as e:
        return {"success": False, "error": str(e)}


def _execute_query(params, text):
    """执行查询"""
    # 查询客户
    if any(kw in text for kw in ["客户", "联系人", "供应商", "查", "找"]):
        contacts = db.contact_list(keyword=params.get("name", ""))
        if contacts:
            names = [f"{c['name']}({c['phone'] or '-'})" for c in contacts[:10]]
            return {"success": True, "result": f"找到 {len(contacts)} 个联系人：\n" + "\n".join(names)}
        return {"success": True, "result": "未找到匹配的联系人"}
    # 查询商品
    if any(kw in text for kw in ["商品", "库存", "货", "产品"]):
        products = db.product_list(keyword=params.get("name", ""))
        if products:
            names = [f"{p['name']} {p['spec']} (¥{p['sale_price']})" for p in products[:10]]
            return {"success": True, "result": f"找到 {len(products)} 个商品：\n" + "\n".join(names)}
        return {"success": True, "result": "未找到匹配的商品"}


def clear_context(user_id, role='dami'):
    """清除用户对话上下文"""
    ctx_key = f"{user_id}:{role}"
    _conversations.pop(ctx_key, None)
