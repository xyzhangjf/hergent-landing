"""
Dict routes — 参数化「基础字典」维护（S2，2026-11-20）

对标舟谱「档案管理」里那一排字典入口（账户 / 费用类别 / 收入类别 / 调账类型 /
往来标签 / 结算期限 / 业务类型 / 科目）。**表全都在，此前只缺一个能维护它们的界面**
—— 见 `docs/design-review/2026-11-18-档案管理对齐舟谱/档案管理弹窗入口对标-缺口与开发计划.md` §9.2。

设计口径（改之前先读完）：
  · **一个参数化端点组服务 8 类字典**，不做 8 套。`DICTS` 是唯一配置源：表名、字段、
    引用体检都写在这里，前端只按 `GET /api/dicts` 回的元数据渲染。
  · **不是新建表**：8 张表早已存在于租户库（费用类别 59 行、科目 343 行…），
    本文件只读写它们，绝不另立第二份字典（两份事实必然漂移）。
  · **`accounts` 表是旧体系**（按账户名称与 `cash_flow.account` 关联），与
    `funds_db.account_*` 操作的 `fund_accounts`（新体系、按 tenant_id 分租户）
    是两套东西 —— 这里只碰 `accounts`，见 erp_db.py v982 注释。
  · **删除一律先做引用体检**：被单据引用的值不能硬删（硬删会让历史单据失去名称），
    返回 400 + 引用笔数，引导用户「停用」。没有引用才真删。
  · **停用 ≠ 删除**：`is_active=0` 后不出现在下拉里，但历史单据照旧能显示原名。
  · 金额/比率**不舍入**（原值落库），只在显示层格式化 —— 与本项目 `_raw()` 口径一致。

路由登记（🔴 漏了就是「连 boss 都 403」）：
  `/api/dicts` → `data`（见 server.py `_PATH_MODULE_MAP`）。
"""

from fastapi import APIRouter, Request, HTTPException
from fastapi.responses import JSONResponse
from core import _auth, _check_perm, user_roles
from db.connection import get_db

router = APIRouter(prefix="/api", tags=["dicts"])


# ---------------------------------------------------------------- 错误信封
def _fail(status: int, msg: str, **extra):
    """结构化错误。

    🔴 本项目踩过的坑：`raise HTTPException(4xx, detail={...})` 会把 dict 摊平成
    字符串、`return x or HTTPException(...)` 更是个假 404（HTTP 仍 200）。
    ⇒ 统一走带 `success` 键的 JSONResponse。
    """
    return JSONResponse(status_code=status,
                        content={"ok": False, "success": False, "message": msg, **extra})


def _opt(pairs):
    """选项统一成 [{value,label}]。

    🔴 标签必须是中文：本项目纪律「界面文案不许英文缩写」（老板原话：经销商看不懂）。
       值（value）仍存英文，避免动既有数据口径。
    """
    return [{"value": v, "label": l} for v, l in pairs]


def _field(name, label, kind="text", required=False, options=None,
           admin_only=False, hint=""):
    return {"name": name, "label": label, "type": kind, "required": required,
            "options": options or [], "admin_only": admin_only, "hint": hint}


# ---------------------------------------------------------------- 8 类字典配置
# refs: [(表名, 列名, 比对方式)]，比对方式 ∈ {'id','name'}
#   'id'   → WHERE 列 = 本行主键
#   'name' → WHERE 列 = 本行 name（旧表用文本存名字，如 `cash_flow.account`）
# `tags` 另走特殊分支（tag_type + 改名同步已打标实体），不放进通用 refs。
DICTS = {
    "accounts": {
        "label": "账户",
        "hint": "收付款用的账户（现金 / 银行 / 微信）。期初余额只有老板与管理员能改；"
                "删除前会检查是否已有收支流水引用。",
        "table": "accounts", "pk": "id", "order": "sort_order, id",
        "name_col": "name",
        "fields": [
            _field("name", "账户名称", required=True),
            _field("code", "账户编号", hint="可空；对账时按编号更稳"),
            # 🔴 选项值必须与**库里真实存的值**一致：生产 `accounts.acc_type` 存的是
            #   中文（现金/银行/微信/支付宝），写成 `cash/bank` 的话老数据在下拉里
            #   一行都匹配不上（显示成"不填"），一保存还会被改成英文 —— 中文老板看不懂。
            _field("acc_type", "账户类型", "select", options=_opt([
                ("现金", "现金"), ("银行", "银行"), ("微信", "微信"),
                ("支付宝", "支付宝"), ("其他", "其他")])),
            _field("opening_balance", "期初余额", "money", admin_only=True,
                   hint="期初建账的口径，改它等于改账；故限老板 / 管理员"),
            _field("status", "状态", "select", options=_opt([
                ("正常", "正常"), ("冻结", "冻结")])),
            _field("note", "备注"),
            _field("sort_order", "排序号", "int"),
        ],
        "refs": [("cash_flow", "account", "name"),
                 ("prepay_refunds", "account", "name")],
    },
    "expense_categories": {
        "label": "费用类别",
        "hint": "费用单与管理费用报销的归类（陈列费 / 促销费 / 运费…）。"
                "费用报表按这里的名字出表，不维护就只剩「费用类别 12」这种编号。",
        "table": "expense_categories", "pk": "id", "order": "parent_id, id",
        "name_col": "name",
        "fields": [
            _field("name", "类别名称", required=True),
            # 生产实际存 customer / supplier / internal（英文枚举），不是 expense/cost。
            _field("type", "归属", "select", options=_opt([
                ("customer", "客户"), ("supplier", "供应商"), ("internal", "内部")])),
            _field("parent_id", "上级类别编号", "int",
                   hint="填 0 = 一级；填别的一级的编号即成子类（两级够用）"),
            _field("gl_account", "对应会计科目编码"),
            _field("requires_receipt", "必须附票据", "bool"),
        ],
        "refs": [("expense_orders", "category_id", "id"),
                 ("expense_requests", "category", "name"),
                 ("expense_budgets", "category_name", "name")],
    },
    "income_categories": {
        "label": "收入类别",
        "hint": "其他收入单的归类（返利收入 / 废品收入 / 利息收入…）。",
        "table": "income_categories", "pk": "id", "order": "type, id",
        "name_col": "name",
        "fields": [
            _field("name", "类别名称", required=True),
            _field("type", "归属", "select", options=_opt([
                ("customer", "向客户收"), ("supplier", "厂家给"),
                ("internal", "内部（废品/利息）")]),
                   hint="customer=向客户收的、supplier=厂家给的、internal=内部（废品/利息）"),
            _field("parent_id", "上级类别编号", "int"),
            _field("gl_account", "对应会计科目编码"),
        ],
        "refs": [("income_orders", "category_id", "id")],
    },
    "adjustment_types": {
        "label": "调账类型",
        "hint": "资金调账的原因分类。没有标准原因，月底对账就说不清「这笔钱为什么调」。",
        "table": "adjustment_types", "pk": "id", "order": "id",
        "name_col": "name",
        "fields": [
            _field("name", "类型名称", required=True),
            _field("description", "说明"),
        ],
        "refs": [],
    },
    "payment_terms": {
        "label": "结算期限",
        "hint": "「月结 30 天」「半月结」这类**期限类型**。它和客户档案上的「账期天数」"
                "不是一回事：这里定义规则名，客户档案引用它。",
        "table": "payment_terms", "pk": "id", "order": "id",
        "name_col": "name",
        "fields": [
            _field("name", "期限名称", required=True),
            _field("days", "账期天数", "int"),
            _field("discount_days", "折扣期天数", "int", hint="在此天数内付款享折扣，可空"),
            _field("discount_pct", "折扣比例", "number", hint="填 2 表示 2%；不吃折扣就留空"),
            _field("description", "说明"),
        ],
        "refs": [],
    },
    "business_types": {
        "label": "业务类型",
        "hint": "订单的业务分类（正常销售 / 搭赠 / 试饮…）。定价与报表按它分口径。",
        "table": "business_types", "pk": "id", "order": "id",
        "name_col": "name",
        "fields": [
            _field("name", "类型名称", required=True),
            _field("description", "说明"),
            _field("affects_inventory", "影响库存", "bool"),
            _field("affects_accounting", "影响记账", "bool"),
        ],
        "refs": [("contacts", "business_type", "name")],
    },
    "chart_of_accounts": {
        "label": "会计科目",
        "hint": "总账科目表。报损凭证与期初建账都引用这里的编码 —— 编码一旦被凭证用过就不能删。",
        "table": "chart_of_accounts", "pk": "code", "order": "code",
        "name_col": "name",
        "fields": [
            _field("code", "科目编码", required=True, hint="主键，建成后不建议改"),
            _field("name", "科目名称", required=True),
            # 🔴 科目类别在库里存的就是中文（资产/负债/共同/权益/成本/损益/收入/费用），
            #   生产 343 行实测；写英文值会让 343 行全部匹配不上选项。
            _field("category", "类别", "select", options=_opt([
                ("资产", "资产"), ("负债", "负债"), ("权益", "权益"),
                ("收入", "收入"), ("费用", "费用"), ("成本", "成本"),
                ("损益", "损益"), ("共同", "共同")])),
            _field("parent_code", "上级科目编码"),
            _field("level", "级次", "int"),
        ],
        "refs": [("journal_entries", "account_code", "code"),
                 ("gl_entries", "account_code", "code"),
                 ("budget_lines", "account_code", "code")],
        # 科目改动直接影响账表 ⇒ 只给老板 / 管理员
        "admin_write": True,
    },
    "tags": {
        "label": "标签字典",
        "hint": "客户 / 商品 / 供应商共用的**同一套**标签（v983 定口径：只认这张表，"
                "不再往 document_tags / dimension_tags 里写）。改名会把已打标的档案一起改掉。",
        "table": "tag_definitions", "pk": "id", "order": "sort_order, name",
        "name_col": "name",
        "fields": [
            _field("name", "标签名称", required=True),
            _field("tag_type", "适用对象", "select", required=True,
                   options=_opt([("contact", "客户"), ("product", "商品"),
                                 ("supplier", "供应商")]),
                   hint="contact=客户、product=商品、supplier=供应商"),
            _field("color", "颜色", hint="如 #06b6d4，可空"),
            _field("sort_order", "排序号", "int"),
        ],
        "refs": [],          # 见 _tag_ref_count()：文本列逗号存名，单独算
        "tag_mode": True,
    },
}

TYPE_ALIAS = {"account": "accounts", "expense": "expense_categories",
              "income": "income_categories", "adjustment": "adjustment_types",
              "term": "payment_terms", "business": "business_types",
              "coa": "chart_of_accounts", "tag": "tags"}


def _spec(dtype: str):
    key = TYPE_ALIAS.get(dtype, dtype)
    spec = DICTS.get(key)
    if not spec:
        raise HTTPException(404, f"没有这类字典：{dtype}")
    return key, spec


def _count_refs(conn, spec, row):
    """返回 [(说明, 笔数)]，只含 > 0 的项。

    表/列不存在一律当 0 —— 不同租户库版本不同（有的库还没建 `expense_budgets`），
    体检不能因为「表没建」就报错，那会让删除按钮无故变灰。
    """
    out = []
    for table, col, how in spec.get("refs") or []:
        val = row.get("id") if how == "id" else row.get(spec.get("name_col") or "name")
        if val in (None, ""):
            continue
        try:
            n = conn.execute(
                f'SELECT COUNT(*) FROM "{table}" WHERE "{col}"=?', (val,)).fetchone()[0]
        except Exception:
            n = 0
        if n:
            out.append((f"{table}.{col}", int(n)))
    return out


def _tag_ref_count(conn, name):
    """标签是「文本列里逗号存名字」，只能 LIKE 数。

    只数 `is_active=1` 的？不 —— **历史档案也要算**：一个标签若还挂在停用客户身上，
    直接删掉它，那家客户的历史标签就成了筛不出来的野值。
    """
    key = str(name or "").replace(" ", "")
    if not key:
        return []
    out = []
    for table, col in (("contacts", "tags"), ("products", "tags")):
        try:
            n = conn.execute(
                f'SELECT COUNT(*) FROM "{table}" '
                f"WHERE (',' || REPLACE(COALESCE({col},''),' ','') || ',') LIKE ?",
                ("%," + key + ",%",)).fetchone()[0]
        except Exception:
            n = 0
        if n:
            out.append((f"{table}.{col}", int(n)))
    return out


# ---------------------------------------------------------------- 值归一
def _coerce(field, raw):
    kind = field["type"]
    if kind == "int":
        if raw in (None, ""):
            return None
        try:
            return int(float(raw))
        except (TypeError, ValueError):
            raise HTTPException(400, f"「{field['label']}」要填整数")
    if kind in ("money", "number"):
        if raw in (None, ""):
            return None
        try:
            return float(raw)          # 🔴 不舍入：原值落库，显示层再格式化
        except (TypeError, ValueError):
            raise HTTPException(400, f"「{field['label']}」要填数字")
    if kind == "bool":
        if raw in (None, ""):
            return 0
        return 1 if str(raw).lower() in ("1", "true", "yes", "on") else 0
    if kind == "select":
        v = str(raw if raw is not None else "").strip()
        allowed = [o["value"] for o in (field.get("options") or [])]
        if v and allowed and v not in allowed:
            raise HTTPException(400, f"「{field['label']}」只能选：{'、'.join(allowed)}")
        return v
    return str(raw if raw is not None else "").strip()


# ---------------------------------------------------------------- 元数据
@router.get("/dicts")
def list_dict_types(request: Request):
    """字典类型目录 + 每类行数。前端左侧栏就是这份元数据渲染的。"""
    u = _auth(request)
    if not _check_perm(u, "data", "read"):
        raise HTTPException(403, "权限不足：需要「档案管理」权限")
    out = []
    with get_db() as conn:
        for key, spec in DICTS.items():
            try:
                n = conn.execute(f'SELECT COUNT(*) FROM "{spec["table"]}"').fetchone()[0]
            except Exception:
                n = None
            out.append({"key": key, "label": spec["label"], "hint": spec["hint"],
                        "count": n, "fields": spec["fields"],
                        "pk": spec["pk"], "name_col": spec["name_col"],
                        "admin_write": bool(spec.get("admin_write"))})
    return out


@router.get("/dicts/{dtype}")
def list_dict(dtype: str, request: Request, keyword: str = "",
              include_inactive: bool = False, tag_type: str = "", limit: int = 500):
    u = _auth(request)
    if not _check_perm(u, "data", "read"):
        raise HTTPException(403, "权限不足：需要「档案管理」权限")
    key, spec = _spec(dtype)
    sql = f'SELECT * FROM "{spec["table"]}"'
    where, params = [], []
    if spec.get("tag_mode"):
        if tag_type:
            where.append("tag_type=?")
            params.append(tag_type)
        if not include_inactive:
            where.append("is_active=1")
    else:
        if not include_inactive and "status" in [f["name"] for f in spec["fields"]]:
            pass  # accounts 用 status 表示冻结，仍要列出来（冻结不等于停用）
        if not include_inactive and "is_active" in [f["name"] for f in spec["fields"]]:
            where.append("is_active=1")
    if keyword:
        kw = f"%{keyword.strip()}%"
        cols = [f["name"] for f in spec["fields"] if f["type"] == "text"]
        if cols:
            where.append("(" + " OR ".join([f'"{c}" LIKE ?' for c in cols]) + ")")
            params += [kw] * len(cols)
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += f' ORDER BY {spec["order"]} LIMIT ?'
    params.append(max(1, min(int(limit or 500), 2000)))
    with get_db() as conn:
        rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
    return {"items": rows, "total": len(rows), "type": key,
            "label": spec["label"], "pk": spec["pk"], "name_col": spec["name_col"],
            "fields": spec["fields"]}


# ---------------------------------------------------------------- 写
def _require_write(u, spec, action):
    if spec.get("admin_write"):
        if not (set(user_roles(u)) & {"admin", "boss"}):
            raise HTTPException(403, "这一项影响账表，只有老板 / 管理员能改")
    if not _check_perm(u, "data", action):
        raise HTTPException(403, "权限不足：需要「档案管理」的编辑权限")


def _pick_payload(u, spec, payload, for_update=False):
    """把请求体收敛到白名单字段，顺带做 admin_only 拦截与必填校验。"""
    fields = {f["name"]: f for f in spec["fields"]}
    is_boss = bool(set(user_roles(u)) & {"admin", "boss"})
    out = {}
    for name, raw in (payload or {}).items():
        f = fields.get(name)
        if not f:
            continue
        if f.get("admin_only") and not is_boss:
            raise HTTPException(403, f"「{f['label']}」只有老板 / 管理员能改")
        out[name] = _coerce(f, raw)
    if not for_update:
        for f in spec["fields"]:
            if f["required"] and not out.get(f["name"]):
                raise HTTPException(400, f"「{f['label']}」不能为空")
    return out


@router.post("/dicts/{dtype}")
async def create_dict(dtype: str, request: Request):
    u = _auth(request)
    key, spec = _spec(dtype)
    _require_write(u, spec, "create")
    payload = await request.json() or {}
    data = _pick_payload(u, spec, payload)
    tbl, name_col = spec["table"], spec["name_col"]
    with get_db() as conn:
        # 同名去重：同一张字典里两个同名值，下拉里会出现两行一样的，
        #   老板会认定「有一个是坏的」，然后删掉其中一个（被删的可能正是有人在用的）。
        dup_sql = f'SELECT * FROM "{tbl}" WHERE {name_col}=?'
        dup_params = [data.get(name_col)]
        if spec.get("tag_mode"):
            dup_sql += " AND tag_type=?"
            dup_params.append(data.get("tag_type") or "product")
        dup = conn.execute(dup_sql, dup_params).fetchone()
        if dup:
            # 同名且已停用 ⇒ 直接恢复（避免「删了重建」那条把老数据变成野值的路）
            if dict(dup).get("is_active") == 0:
                conn.execute(f'UPDATE "{tbl}" SET is_active=1 WHERE "{spec["pk"]}"=?',
                             (dict(dup)[spec["pk"]],))
                conn.commit()
                return {"success": True, "id": dict(dup)[spec["pk"]], "restored": True}
            return _fail(400, f"已经有同名条目了：{data.get(name_col)}",
                         id=dict(dup)[spec["pk"]])
        cols = list(data.keys())
        marks = ",".join("?" * len(cols))
        cur = conn.execute(
            f'INSERT INTO "{tbl}" ({",".join(chr(34) + c + chr(34) for c in cols)}) '
            f"VALUES ({marks})", [data[c] for c in cols])
        conn.commit()
        return {"success": True, "id": cur.lastrowid}


@router.put("/dicts/{dtype}/{rid}")
async def update_dict(dtype: str, rid: str, request: Request):
    u = _auth(request)
    key, spec = _spec(dtype)
    _require_write(u, spec, "update")
    payload = await request.json() or {}
    data = _pick_payload(u, spec, payload, for_update=True)
    if not data:
        return _fail(400, "没有要改的内容")
    tbl, pk, name_col = spec["table"], spec["pk"], spec["name_col"]
    with get_db() as conn:
        row = conn.execute(f'SELECT * FROM "{tbl}" WHERE "{pk}"=?', (rid,)).fetchone()
        if not row:
            return _fail(404, "条目不存在")
        old = dict(row)
        new_name = data.get(name_col)
        if new_name and new_name != old.get(name_col):
            dup_sql = f'SELECT "{pk}" FROM "{tbl}" WHERE {name_col}=? AND "{pk}"<>?'
            dup_params = [new_name, rid]
            if spec.get("tag_mode"):
                dup_sql += " AND tag_type=?"
                dup_params.append(old.get("tag_type") or "product")
            if conn.execute(dup_sql, dup_params).fetchone():
                return _fail(400, "已经有同名条目了")
        sets = ",".join([f'"{c}"=?' for c in data])
        conn.execute(f'UPDATE "{tbl}" SET {sets} WHERE "{pk}"=?',
                     list(data.values()) + [rid])
        # 标签改名：已打标的客户 / 商品一起改，否则「标签改了名、老档案还挂旧名」
        #   ⇒ 按新名筛不出来，旧名又不在字典里（野值）。
        renamed = bool(new_name and new_name != old.get(name_col))
        if spec.get("tag_mode") and renamed:
            _on = str(old.get(name_col)).replace(" ", "")
            _nn = str(new_name)
            for table in ("contacts", "products"):
                try:
                    rows = conn.execute(
                        f'SELECT "id",tags FROM "{table}" '
                        f"WHERE (',' || REPLACE(COALESCE(tags,''),' ','') || ',') LIKE ?",
                        ("%," + _on + ",%",)).fetchall()
                except Exception:
                    continue
                for r in rows:
                    parts = [x.strip() for x in str(r["tags"] or "").split(",") if x.strip()]
                    parts = [(_nn if x.replace(" ", "") == _on else x) for x in parts]
                    seen, out = set(), []
                    for x in parts:
                        if x not in seen:
                            seen.add(x)
                            out.append(x)
                    conn.execute(f'UPDATE "{table}" SET tags=? WHERE id=?',
                                 (",".join(out), r["id"]))
        conn.commit()
    return {"success": True, "id": rid}


@router.delete("/dicts/{dtype}/{rid}")
def delete_dict(dtype: str, rid: str, request: Request):
    u = _auth(request)
    key, spec = _spec(dtype)
    _require_write(u, spec, "delete")
    tbl, pk = spec["table"], spec["pk"]
    with get_db() as conn:
        row = conn.execute(f'SELECT * FROM "{tbl}" WHERE "{pk}"=?', (rid,)).fetchone()
        if not row:
            return _fail(404, "条目不存在")
        row = dict(row)
        refs = (_tag_ref_count(conn, row.get(spec["name_col"]))
                if spec.get("tag_mode") else _count_refs(conn, spec, row))
        if refs:
            detail = "、".join([f"{n} 笔（{where}）" for where, n in refs])
            msg = (f"「{row.get(spec['name_col'])}」还有 {detail} 引用，不能删除。"
                   f"要让它从下拉里消失，请改成「停用」——历史单据仍能显示原名。")
            return _fail(400, msg, refs=[{"where": w, "count": n} for w, n in refs])
        # 有 is_active 列的一律软删（可恢复），没有的才真删
        has_active = "is_active" in [f["name"] for f in spec["fields"]] or spec.get("tag_mode")
        if has_active:
            conn.execute(f'UPDATE "{tbl}" SET is_active=0 WHERE "{pk}"=?', (rid,))
            conn.commit()
            return {"success": True, "id": rid, "soft": True}
        conn.execute(f'DELETE FROM "{tbl}" WHERE "{pk}"=?', (rid,))
        conn.commit()
    return {"success": True, "id": rid, "soft": False}


@router.get("/dicts/{dtype}/{rid}/refs")
def dict_refs(dtype: str, rid: str, request: Request):
    """引用体检（删除前预览用；也供「为什么删不掉」的解释）。"""
    u = _auth(request)
    if not _check_perm(u, "data", "read"):
        raise HTTPException(403, "权限不足：需要「档案管理」权限")
    key, spec = _spec(dtype)
    with get_db() as conn:
        row = conn.execute(f'SELECT * FROM "{spec["table"]}" WHERE "{spec["pk"]}"=?',
                           (rid,)).fetchone()
        if not row:
            return _fail(404, "条目不存在")
        row = dict(row)
        refs = (_tag_ref_count(conn, row.get(spec["name_col"]))
                if spec.get("tag_mode") else _count_refs(conn, spec, row))
    return {"refs": [{"where": w, "count": n} for w, n in refs],
            "total": sum(n for _, n in refs)}
