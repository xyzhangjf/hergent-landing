"""
Trade Fair Router (v93) — 订货会管理
Event management, bulk order entry, on-site payment, gift tracking, post-event report
"""
from fastapi import APIRouter, Request, HTTPException
from pydantic import BaseModel, Field, ConfigDict, ValidationError
from typing import Any
import json, logging
import erp_db as db
from core import _auth, pydantic_error_detail
from datetime import datetime

router = APIRouter(prefix="/api/trade-fair", tags=["trade_fair"])

class _Base(BaseModel):
    model_config = ConfigDict(extra="allow")

def _v(model, d):
    try:
        model(**d)
    except ValidationError as e:
        raise HTTPException(422, detail=pydantic_error_detail(e))

class Val0(_Base):
    name: str = ""
    event_date: str = ""
    location: Any = ""
    note: Any = ""

class Val1(_Base):
    items: Any = []
    gifts: Any = []
    auto_create_sale: Any = False
    customer_name: Any = ""
    customer_phone: Any = ""
    event_date: Any = None
    payment_method: Any = "现结"
    amount_paid: Any = 0


# ====== Event CRUD ======

@router.post("/events")
async def create_event(request: Request):
    u = _auth(request); d = await request.json(); _v(Val0, d)
    with db.get_db() as conn:
        conn.execute("CREATE TABLE IF NOT EXISTS trade_fair_events (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,event_date TEXT,location TEXT,status TEXT DEFAULT 'active',note TEXT,created_by TEXT,created_at TEXT DEFAULT (datetime('now','localtime')))")
        conn.execute("CREATE TABLE IF NOT EXISTS trade_fair_orders (id INTEGER PRIMARY KEY AUTOINCREMENT,event_id INTEGER,customer_name TEXT,customer_phone TEXT,items TEXT,payment_method TEXT,amount_paid REAL DEFAULT 0,gifts TEXT,operator TEXT,created_at TEXT DEFAULT (datetime('now','localtime')))")
        c = conn.execute("INSERT INTO trade_fair_events (name,event_date,location,note,created_by) VALUES (?,?,?,?,?)",
            (d.get("name"), d.get("event_date"), d.get("location",""), d.get("note",""), str(u.get("id",""))))
        conn.commit()
    return {"success": True, "event_id": c.lastrowid}


@router.get("/events")
def list_events(request: Request):
    _auth(request)
    with db.get_db() as conn:
        rows = conn.execute("SELECT * FROM trade_fair_events ORDER BY id DESC LIMIT 20").fetchall()
        events = []
        for r in rows:
            ev = dict(r)
            stats = conn.execute("SELECT COUNT(*) as orders, COALESCE(SUM(amount_paid),0) as total_paid FROM trade_fair_orders WHERE event_id=?", (ev["id"],)).fetchone()
            ev["order_count"] = stats[0] or 0
            ev["total_paid"] = stats[1] or 0
            events.append(ev)
    return {"success": True, "events": events}


@router.get("/events/{eid}")
def get_event(eid: int, request: Request):
    _auth(request)
    with db.get_db() as conn:
        ev = conn.execute("SELECT * FROM trade_fair_events WHERE id=?", (eid,)).fetchone()
        if not ev: return {"success": False, "error": "Event not found"}
        orders = [dict(r) for r in conn.execute("SELECT * FROM trade_fair_orders WHERE event_id=? ORDER BY id DESC", (eid,)).fetchall()]
        # Parse items JSON for each order
        for o in orders:
            try: o["items"] = json.loads(o["items"] or "[]")
            except (ValueError, TypeError): o["items"] = []
            try: o["gifts"] = json.loads(o["gifts"] or "[]")
            except (ValueError, TypeError): o["gifts"] = []
    return {"success": True, "event": dict(ev), "orders": orders}


@router.post("/events/{eid}/close")
async def close_event(eid: int, request: Request):
    _auth(request)
    with db.get_db() as conn:
        conn.execute("UPDATE trade_fair_events SET status='closed' WHERE id=?", (eid,))
        conn.commit()
    return {"success": True}


# ====== Bulk Order Entry ======

@router.post("/events/{eid}/orders")
async def add_order(eid: int, request: Request):
    u = _auth(request); d = await request.json(); _v(Val1, d)
    items = d.get("items", [])
    gifts = d.get("gifts", [])

    # Auto-create sale orders for each item if requested
    created_orders = []
    if d.get("auto_create_sale", False) and items:
        for it in items:
            try:
                # Create sale order via existing API
                with db.get_db() as conn:
                    # Find or create customer
                    cust_name = it.get("customer_name", d.get("customer_name", ""))
                    cust_phone = it.get("customer_phone", d.get("customer_phone", ""))
                    cust = conn.execute("SELECT id FROM contacts WHERE name=? AND type='customer'", (cust_name,)).fetchone()
                    if cust:
                        cid = cust[0]
                    else:
                        cid = conn.execute("INSERT INTO contacts (name,type,phone,is_active) VALUES (?,?,?,1)", (cust_name, "customer", cust_phone)).lastrowid
                        # 先落库：canonical 建单另开连接，读不到本连接未提交的客户行。
                        conn.commit()

                    # Find product
                    prod_name = it.get("product_name", "")
                    prod = conn.execute("SELECT id,sale_price FROM products WHERE name=?", (prod_name,)).fetchone()
                    if not prod: continue
                    qty = float(it.get("quantity", 1))
                    price = float(it.get("unit_price", prod[1]))
                    total = qty * price

                    # v856/T15²: 改走 canonical 建单（原实现裸 INSERT sale_orders/sale_order_items，
                    #   绕过了状态机、审计留痕、金额计算、单位三件套，属「薄壳直写业务表」反模式）。
                    #   skip_credit_check=True 是**刻意保持改造前行为等价**：订货会现场以现结为主，
                    #   原来也从不做信用校验；要不要让订货会占赊账额度是业务口径，另行决定。
                    from db.queries.sales import sale_order_create
                    _r = sale_order_create(
                        customer_id=cid,
                        items=[{"product_id": prod[0], "quantity": qty, "unit_price": price}],
                        operator_id=str(u.get("id", "")),
                        note="订货会订单",
                        order_date=d.get("event_date", datetime.now().strftime("%Y-%m-%d")),
                        status="draft",
                        skip_credit_check=True,
                    )
                    if _r.get("error"):
                        logging.getLogger("hergent").debug(f"订货会建单跳过: {_r['error']}")
                        continue
                    created_orders.append(_r.get("order_id"))
            except Exception as e:
                logging.getLogger("hergent").debug(f"skipping: {e}")

    with db.get_db() as conn:
        c = conn.execute("INSERT INTO trade_fair_orders (event_id,customer_name,customer_phone,items,payment_method,amount_paid,gifts,operator) VALUES (?,?,?,?,?,?,?,?)",
            (eid, d.get("customer_name",""), d.get("customer_phone",""),
             json.dumps(items, ensure_ascii=False), d.get("payment_method","现结"),
             float(d.get("amount_paid", 0)), json.dumps(gifts, ensure_ascii=False),
             str(u.get("id",""))))
        conn.commit()
    return {"success": True, "order_id": c.lastrowid, "sale_orders_created": created_orders}


@router.delete("/orders/{oid}")
def delete_order(oid: int, request: Request):
    _auth(request)
    with db.get_db() as conn:
        conn.execute("DELETE FROM trade_fair_orders WHERE id=?", (oid,))
        conn.commit()
    return {"success": True}


# ====== Post-Event Report ======

@router.get("/events/{eid}/report")
def get_event_report(eid: int, request: Request):
    _auth(request)
    with db.get_db() as conn:
        ev = conn.execute("SELECT * FROM trade_fair_events WHERE id=?", (eid,)).fetchone()
        if not ev: return {"success": False, "error": "Event not found"}
        orders = [dict(r) for r in conn.execute("SELECT * FROM trade_fair_orders WHERE event_id=?", (eid,)).fetchall()]

        total_orders = len(orders)
        total_amount = 0
        total_paid = 0
        total_items = 0
        product_summary = {}
        gift_summary = {}

        for o in orders:
            total_paid += float(o.get("amount_paid", 0))
            try: items = json.loads(o.get("items","[]"))
            except (ValueError, TypeError): items = []
            try: gifts = json.loads(o.get("gifts","[]"))
            except (ValueError, TypeError): gifts = []

            for it in items:
                qty = float(it.get("quantity", 0))
                price = float(it.get("unit_price", 0))
                total_amount += qty * price
                total_items += qty
                pn = it.get("product_name", "未知")
                if pn not in product_summary: product_summary[pn] = 0
                product_summary[pn] += qty

            for g in gifts:
                gn = g.get("product_name", "赠品")
                gq = float(g.get("quantity", 0))
                if gn not in gift_summary: gift_summary[gn] = 0
                gift_summary[gn] += gq

    return {
        "success": True,
        "event": dict(ev),
        "total_orders": total_orders,
        "total_amount": round(total_amount, 2),
        "total_paid": round(total_paid, 2),
        "total_items": round(total_items, 2),
        "product_ranking": sorted([{"name": k, "qty": v} for k, v in product_summary.items()], key=lambda x: -x["qty"]),
        "gift_summary": [{"name": k, "qty": v} for k, v in gift_summary.items()],
    }
