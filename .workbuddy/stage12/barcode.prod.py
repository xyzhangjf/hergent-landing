"""Barcode Scanning Operations Router (v89 Phase 1)"""
from fastapi import APIRouter, Request, HTTPException
from pydantic import BaseModel, Field, ConfigDict, ValidationError
from typing import Any
import json
import erp_db as db
from core import _auth, pydantic_error_detail

router = APIRouter(prefix="/api/barcode", tags=["barcode"])

class _Base(BaseModel):
    model_config = ConfigDict(extra="allow")

def _v(model, d):
    try:
        model(**d)
    except ValidationError as e:
        raise HTTPException(422, detail=pydantic_error_detail(e))

class Val0(_Base):
    barcode: Any = ""
    quantity: Any = 1
    warehouse_id: Any = 1
    cost: Any = 0
    operator_id: Any = "scan"

class Val1(_Base):
    barcode: Any = ""
    quantity: Any = 1
    warehouse_id: Any = 1
    operator_id: Any = "scan"



@router.get("/product/{barcode}")
def lookup_product(request: Request, barcode: str):
    """Look up a product by its barcode (supports primary + alt barcodes)."""
    _auth(request)
    # Search primary barcode on products table
    with db.get_db() as conn:
        r = conn.execute(
            "SELECT id, name, spec, unit, sale_price AS price, purchase_price AS cost, barcode, is_active FROM products WHERE barcode=? AND is_active=1",
            (barcode,)
        ).fetchone()
        if r:
            p = dict(r)
            # Get current stock
            s = conn.execute(
                "SELECT COALESCE(SUM(quantity),0) as qty FROM inventory WHERE product_id=? AND quantity>0 GROUP BY product_id",
                (p["id"],)
            ).fetchone()
            p["stock_qty"] = float(s["qty"]) if s else 0
            return {"success": True, "data": p}

        # Search alternate barcodes table
        r2 = conn.execute(
            "SELECT p.id, p.name, p.spec, p.unit, p.sale_price AS price, p.purchase_price AS cost, p.barcode, p.is_active FROM product_barcodes pb JOIN products p ON pb.product_id=p.id WHERE pb.barcode=? AND p.is_active=1",
            (barcode,)
        ).fetchone()
        if r2:
            p2 = dict(r2)
            s2 = conn.execute(
                "SELECT COALESCE(SUM(quantity),0) as qty FROM inventory WHERE product_id=? AND quantity>0 GROUP BY product_id",
                (p2["id"],)
            ).fetchone()
            p2["stock_qty"] = float(s2["qty"]) if s2 else 0
            return {"success": True, "data": p2}

    return {"success": False, "error": "未找到对应产品"}


@router.post("/scan-in")
async def scan_in(request: Request):
    """Barcode scan stock-in. Creates scan log + adds inventory via batch_in."""
    _auth(request)
    d = await request.json(); _v(Val0, d)
    
    barcode = d.get("barcode", "")
    quantity = float(d.get("quantity", 1))
    warehouse_id = int(d.get("warehouse_id", 1))
    cost = float(d.get("cost", 0))
    operator_id = d.get("operator_id", "scan")

    if not barcode or quantity <= 0:
        return {"success": False, "error": "条码和数量不能为空"}

    # Look up product
    with db.get_db() as conn:
        r = conn.execute("SELECT id FROM products WHERE barcode=? AND is_active=1", (barcode,)).fetchone()
        if not r:
            r = conn.execute(
                "SELECT pb.product_id as id FROM product_barcodes pb JOIN products p ON pb.product_id=p.id WHERE pb.barcode=? AND p.is_active=1",
                (barcode,)
            ).fetchone()
        if not r:
            return {"success": False, "error": "未找到对应产品"}
        product_id = r["id"]

    # Record scan log
    db.barcode_scan_log(barcode, product_id, "in", quantity, warehouse_id, "", 0, operator_id)

    # Add inventory (use batch_in pattern). 正确参数顺序: (product_id, warehouse_id, quantity, cost_price)
    try:
        db.batch_in(product_id, warehouse_id, quantity, cost)
        return {"success": True, "product_id": product_id, "quantity": quantity, "action": "scan-in"}
    except Exception as e:
        return {"success": False, "error": f"入库失败: {str(e)[:200]}"}


@router.post("/scan-out")
async def scan_out(request: Request):
    """Barcode scan stock-out. Uses FEFO batch_out + creates scan log."""
    _auth(request)
    d = await request.json(); _v(Val1, d)
    
    barcode = d.get("barcode", "")
    quantity = float(d.get("quantity", 1))
    warehouse_id = int(d.get("warehouse_id", 1))
    operator_id = d.get("operator_id", "scan")

    if not barcode or quantity <= 0:
        return {"success": False, "error": "条码和数量不能为空"}

    with db.get_db() as conn:
        r = conn.execute("SELECT id FROM products WHERE barcode=? AND is_active=1", (barcode,)).fetchone()
        if not r:
            r = conn.execute(
                "SELECT pb.product_id as id FROM product_barcodes pb JOIN products p ON pb.product_id=p.id WHERE pb.barcode=? AND p.is_active=1",
                (barcode,)
            ).fetchone()
        if not r:
            return {"success": False, "error": "未找到对应产品"}
        product_id = r["id"]

    # Record scan log
    db.barcode_scan_log(barcode, product_id, "out", quantity, warehouse_id, "", 0, operator_id)

    # Deduct inventory via FEFO. 正确参数顺序: (product_id, warehouse_id, quantity_needed)
    try:
        db.batch_out_fefo(product_id, warehouse_id, quantity)
        return {"success": True, "product_id": product_id, "quantity": quantity, "action": "scan-out"}
    except Exception as e:
        return {"success": False, "error": f"出库失败: {str(e)[:200]}"}


@router.get("/history")
def scan_history(request: Request, limit: int = 50, offset: int = 0):
    """Get barcode scan history with optional date filters."""
    _auth(request)
    return {"success": True, "data": db.barcode_scan_log_list(limit, offset)}
