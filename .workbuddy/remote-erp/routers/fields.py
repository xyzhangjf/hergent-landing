"""
Fields routes — 自定义字段：定义维护 + 值读写（S5，2026-11-20）

现状（核查结论，别重复造引擎）：
  · `/api/custom-fields` 的 **GET + POST 早就有**（`routers/platform.py`），
    `custom_fields` 表在 tenant_1 上已有 5 行 —— 但那 5 行全是 `is_system=1`
    （商品名称/条码/标准售价/分销价/厂家编码 = **系统字段的元数据**，不是"自定义"字段）。
  · 采购单已经接这套引擎（`psi/purchase-custom-fields` 全套 CRUD）。
  · 缺口只有两个：① 定义能建不能改/删；② **值没有地方存**（此前只有采购单带值）。

本文件补的正是这两块：
  · `PUT/DELETE /api/custom-fields/{fid}` —— 改标签 / 排序 / 选项，删定义（系统字段禁删）。
  · `custom_field_values` 表（v983 迁移）+ `/api/custom-field-values` 读写 ——
    客户 / 商品 / 供应商三类档案共用一张值表，按 (module, entity_id, field_id) 唯一。

三条口径：
  ① **不碰 is_system=1 的行** —— 那是系统字段元数据，删了会让「字段元数据驱动」整条链断掉。
  ② **删定义即删值**：值表按 field_id 关联，删字段时一并清掉，不留孤儿值。
  ③ **值按 module 分域**：`module ∈ {customers, products, suppliers}`（与既有 `products` 口径统一）。

路由登记：`/api/custom-fields` 已在 `_PATH_MODULE_MAP`（data）；
本文件的 `/api/custom-field-values` 与 `/api/fields` 也要登记。
"""

from datetime import datetime

from fastapi import APIRouter, Request, HTTPException
from fastapi.responses import JSONResponse
from core import _auth, _check_perm, user_roles
from db.connection import get_db

router = APIRouter(prefix="/api", tags=["fields"])

MODULES = {
    "customers": "客户",
    "products": "商品",
    "suppliers": "供应商",
}
TYPES = {"text": "文本", "number": "数字", "date": "日期", "select": "单选"}


def _fail(status: int, msg: str, **extra):
    return JSONResponse(status_code=status,
                        content={"ok": False, "success": False, "message": msg, **extra})


def _is_admin(u):
    return bool(set(user_roles(u)) & {"admin", "boss"})


def _norm_name(raw):
    """字段名只许小写字母 / 数字 / 下划线 —— 它同时是导出表头与 API 键。"""
    s = str(raw or "").strip()
    if not s:
        raise HTTPException(400, "字段名不能为空")
    out = []
    for ch in s:
        if ch.isalnum() and (ch.isascii()):
            out.append(ch.lower())
        elif ch in "_-":
            out.append("_")
    name = "".join(out).strip("_")
    if not name or not name[0].isalpha():
        raise HTTPException(400, "字段名要以字母开头，只能含字母 / 数字 / 下划线（如 cabinet_no）")
    return name


def _norm_type(t):
    t = str(t or "text").strip()
    if t not in TYPES:
        raise HTTPException(400, "字段类型只能是：文本 / 数字 / 日期 / 单选")
    return t


# ------------------------------------------------------------------ 定义
@router.get("/fields/meta")
def fields_meta(request: Request, module: str = ""):
    """给三类档案表单用的字段定义（**不含系统字段**）。

    为什么单独开一个端点而不复用 `/api/custom-fields`：那个接口把 `is_system=1` 的
    商品名称/条码/售价一起返回（它是"字段元数据目录"），直接拿去渲染自定义区会把
    这些系统字段**再画一遍**，页面上出现两个「商品名称」。这里默认过滤掉。
    """
    _auth(request)
    with get_db() as conn:
        sql = ("SELECT id,module,field_name,field_label,field_type,options,sort_order "
               "FROM custom_fields WHERE COALESCE(is_system,0)=0")
        params = []
        if module:
            sql += " AND module=?"
            params.append(module)
        sql += " ORDER BY module,sort_order,id"
        rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
    for r in rows:
        r["options"] = [x.strip() for x in str(r.get("options") or "").split(",") if x.strip()]
    return {"items": rows, "modules": [{"key": k, "label": v} for k, v in MODULES.items()],
            "types": [{"value": k, "label": v} for k, v in TYPES.items()]}


@router.put("/custom-fields/{fid}")
async def update_field(fid: int, request: Request):
    u = _auth(request)
    if not _is_admin(u):
        raise HTTPException(403, "自定义字段的定义只有老板 / 管理员能改")
    body = await request.json() or {}
    with get_db() as conn:
        row = conn.execute("SELECT * FROM custom_fields WHERE id=?", (fid,)).fetchone()
        if not row:
            return _fail(404, "字段不存在")
        row = dict(row)
        if row.get("is_system"):
            return _fail(400, "这是系统字段（商品名称/条码/售价等），不能在自定义字段里改")
        sets, params = [], []
        if "field_label" in body:
            lab = str(body.get("field_label") or "").strip()
            if not lab:
                return _fail(400, "显示名不能为空")
            sets.append("field_label=?"); params.append(lab)
        if "field_type" in body:
            sets.append("field_type=?"); params.append(_norm_type(body.get("field_type")))
        if "options" in body:
            opts = body.get("options")
            if isinstance(opts, list):
                opts = ",".join([str(x).strip() for x in opts if str(x).strip()])
            sets.append("options=?"); params.append(str(opts or ""))
        if "sort_order" in body:
            try:
                sets.append("sort_order=?"); params.append(int(body.get("sort_order") or 0))
            except (TypeError, ValueError):
                return _fail(400, "排序号要填整数")
        if not sets:
            return _fail(400, "没有要改的内容")
        conn.execute("UPDATE custom_fields SET " + ",".join(sets) + " WHERE id=?",
                     params + [fid])
        conn.commit()
    return {"success": True, "id": fid}


@router.delete("/custom-fields/{fid}")
def delete_field(fid: int, request: Request):
    u = _auth(request)
    if not _is_admin(u):
        raise HTTPException(403, "自定义字段的定义只有老板 / 管理员能删")
    with get_db() as conn:
        row = conn.execute("SELECT * FROM custom_fields WHERE id=?", (fid,)).fetchone()
        if not row:
            return _fail(404, "字段不存在")
        if dict(row).get("is_system"):
            return _fail(400, "这是系统字段，不能删除")
        n = 0
        try:
            n = conn.execute("SELECT COUNT(*) FROM custom_field_values WHERE field_id=?",
                             (fid,)).fetchone()[0]
        except Exception:
            n = 0
        conn.execute("DELETE FROM custom_field_values WHERE field_id=?", (fid,))
        conn.execute("DELETE FROM custom_fields WHERE id=?", (fid,))
        conn.commit()
    return {"success": True, "id": fid, "values_removed": n}


# ------------------------------------------------------------------ 值
@router.get("/custom-field-values")
def list_values(request: Request, module: str = "", entity_id: int = 0):
    u = _auth(request)
    if not _check_perm(u, "data", "read"):
        raise HTTPException(403, "权限不足：需要「档案管理」权限")
    with get_db() as conn:
        sql = ("SELECT v.field_id, v.value, f.field_name, f.field_label, f.field_type "
               "FROM custom_field_values v JOIN custom_fields f ON f.id=v.field_id")
        where, params = [], []
        if module:
            where.append("v.module=?"); params.append(module)
        if entity_id:
            where.append("v.entity_id=?"); params.append(int(entity_id))
        if where:
            sql += " WHERE " + " AND ".join(where)
        return [dict(r) for r in conn.execute(sql, params).fetchall()]


@router.put("/custom-field-values/{module}/{entity_id}")
async def save_values(module: str, entity_id: int, request: Request):
    """按字段增量保存（前端改一个字段就存一个，不依赖外层表单的保存按钮）。

    body: {"values": [{"field_id": 12, "value": "A-01"}]}
    """
    u = _auth(request)
    if module not in MODULES:
        return _fail(400, "不支持的模块：%s（只支持 customers / products / suppliers）" % module)
    if not _check_perm(u, "data", "update"):
        raise HTTPException(403, "权限不足：需要「档案管理」的编辑权限")
    body = await request.json() or {}
    items = body.get("values") or []
    if not isinstance(items, list):
        return _fail(400, "values 要是数组")
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    saved = 0
    with get_db() as conn:
        for it in items:
            try:
                fid = int(it.get("field_id") or 0)
            except (TypeError, ValueError):
                continue
            if not fid:
                continue
            f = conn.execute(
                "SELECT id,module FROM custom_fields WHERE id=?", (fid,)).fetchone()
            if not f:
                continue
            if dict(f).get("module") != module:
                # 字段不属于这个模块 —— 静默跳过会把值写到错的地方，宁可报错
                raise HTTPException(400, "字段 #%d 不属于「%s」" % (fid, MODULES[module]))
            val = it.get("value")
            val = "" if val is None else str(val)
            conn.execute(
                "INSERT INTO custom_field_values (module,entity_id,field_id,value,updated_at) "
                "VALUES (?,?,?,?,?) "
                "ON CONFLICT(module,entity_id,field_id) DO UPDATE SET "
                "value=excluded.value, updated_at=excluded.updated_at",
                (module, int(entity_id), fid, val, now))
            saved += 1
        conn.commit()
    return {"success": True, "saved": saved}
