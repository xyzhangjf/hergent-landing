"""
Forecast Config Router — 配方化建议引擎 + 列方案 云端持久化（per-tenant）

实现：
  GET  /api/forecast/recipe         → {recipes: [...]}
  PUT  /api/forecast/recipe         → {ok:true}    body {recipes:[...]}
  GET  /api/forecast/column-schemes → {schemes: [...]}
  PUT  /api/forecast/column-schemes → {ok:true}    body {schemes:[...]}
  POST /api/forecast/push           → {ok:true}    body {period,summary,total_sku,total_qty,total_amount}
                                        （推企微/飞书审批通知；失败不阻断前端，前端自有剪贴板降级）

租户隔离由连接层（db.get_db_tx 按 token 上下文自动切租户库）保证；
本表落在租户库内，无需 tenant_id 列。前端 Forecast.vue 已带 localStorage 兜底，
本端点上线后"配方/列方案"即从本地兜底升级为真正云端随租户下发。
"""
import json
import os
import uuid
import urllib.request
import urllib.error
from datetime import datetime
from fastapi import APIRouter, Request, HTTPException
from core import _auth
import erp_db as db

# v389：临期判据唯一实现。此前本文件四处把 `products.expiry_days`（**保质期**）
# 当成临期阈值来比剩余天数（详见 domain/batch_tracker.py 的 v389 注释块），
# 导致同一批货在本页与 AI 一页纸上显示不同临期状态。此后一律走这两个函数。
from domain.batch_tracker import (
    load_threshold_days, is_near_expiry, near_expiry_sku_count,
)

router = APIRouter(prefix="/api/forecast", tags=["forecast-config"])

# v166：留痕明细一律说人话 —— 面板是给业务人员（文员/经理/老板）看的，
# 'approved' / 'ack' 这类状态码对他们没有意义；同时明细里不再重复「动作」那一段
# （面板是按「时间 · 修改人 · 动作 · 明细」四段渲染的，明细再写一遍动作就是同一事实存两处）。
_SUB_STATE_CN = {"draft": "草稿", "submitted": "已提交", "approved": "已通过",
                 "rejected": "已驳回", "revised": "退回修改"}
_INTERV_STATE_CN = {"open": "待处理", "ack": "已确认", "resolved": "已解决"}


def _ensure_table(conn):
    conn.execute(
        """CREATE TABLE IF NOT EXISTS forecast_config(
               kind TEXT PRIMARY KEY,
               payload TEXT NOT NULL,
               updated_at TEXT NOT NULL)"""
    )
    # D10 (2026-07-24)：惰性补齐本模块高频查询索引（老租户库缺索引时首次请求顺带创建）——
    # accuracy 的 (period_id, order_date) 关联、extra_qty 的 (start,end,product_id) upsert。
    try:
        conn.execute("CREATE INDEX IF NOT EXISTS idx_forecast_submissions_period ON forecast_submissions(period_id, order_date)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_forecast_extra_qty_period ON forecast_extra_qty(period_start, period_end, product_id)")
    except Exception:
        pass


def _get(conn, kind):
    _ensure_table(conn)
    row = conn.execute("SELECT payload FROM forecast_config WHERE kind=?", (kind,)).fetchone()
    if not row:
        return []
    try:
        return json.loads(row["payload"]) or []
    except Exception:
        return []


def _put(conn, kind, data):
    _ensure_table(conn)
    conn.execute(
        "INSERT OR REPLACE INTO forecast_config(kind, payload, updated_at) VALUES(?,?,?)",
        (kind, json.dumps(data, ensure_ascii=False), datetime.now().isoformat()),
    )


# ---------- v160 (2026-09-14) 租户业务参数 ----------
# 舟谱模板的「业务员 / 部门 / 仓库」列、自提单号起始序号、商品名内嵌的下单主体清单 ——
# 原先硬编码在 forecast.py 与 import_router.py 里，且写的是**一家客户的值**。
# 存取的唯一实现在 db/queries/business_profile.py，此处只做读写与审计。
_PROFILE_FIELDS = ("company_name", "salesman", "warehouse", "order_entities",
                   "zt_seq_start", "entity_departments")


@router.get("/business-profile")
async def get_business_profile_ep(request: Request):
    _auth(request)
    return {"profile": db.get_business_profile(),
            "defaults": db.BUSINESS_DEFAULTS,
            "fields": list(_PROFILE_FIELDS)}


@router.put("/business-profile")
async def put_business_profile_ep(request: Request):
    u = _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须是对象")
    kw = {k: d[k] for k in _PROFILE_FIELDS if k in d}
    try:
        prof = db.save_business_profile(**kw)
    except ValueError as e:
        raise HTTPException(400, str(e))   # 非法值一律 400，**绝不静默改写**
    # 变更审计（fail-closed：审计失败不影响保存）
    try:
        who = (u.get("username") or u.get("name") or u.get("id")) if isinstance(u, dict) else str(u)
        with db.get_db_tx() as conn:
            log = _get(conn, "business_profile_audit") or []
            log.append({"at": datetime.now().isoformat(), "by": who, "after": prof})
            _put(conn, "business_profile_audit", log[-50:])
    except Exception:
        pass
    return {"ok": True, "profile": prof}


@router.get("/recipe")
async def get_recipe(request: Request):
    _auth(request)
    with db.get_db_tx() as conn:
        return {"recipes": _get(conn, "recipe")}


@router.put("/recipe")
async def put_recipe(request: Request):
    u = _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    recipes = d.get("recipes") if isinstance(d, dict) else None
    if not isinstance(recipes, list):
        raise HTTPException(400, "recipes 必须为数组")
    with db.get_db_tx() as conn:
        old = _get(conn, "recipe") or []
        _put(conn, "recipe", recipes)
    # 配方口径同步到**本租户**的 Hermes 技能包（fail-closed：失败只告警，不影响保存）
    # ⚠️ 必须显式传租户号：同步目标是 /opt/hermes-tenants/hergent_t<N>/skills，
    # 每个租户一份，取错租户就会把 A 家的口径写进 B 家 AI 的脑子里。
    try:
        from recipe_sync import trigger_sync_from_service
        trigger_sync_from_service(db.get_tenant_context())
    except Exception as _e:
        import logging
        logging.getLogger("hergent").warning(f"recipe→skill sync skipped: {_e}")
    # 配方变更审计（预报配方为列表，摘要走「数量/名单变化」；fail-closed）
    try:
        from routers.recipe_evolution import record_recipe_audit
        who = (u.get("username") or u.get("name") or u.get("id")) if isinstance(u, dict) else str(u)
        old_names = [r.get("name") for r in old if isinstance(r, dict) and r.get("name")]
        new_names = [r.get("name") for r in recipes if isinstance(r, dict) and r.get("name")]
        added = [n for n in new_names if n not in old_names]
        removed = [n for n in old_names if n not in new_names]
        parts = [f"配方数 {len(old)}→{len(recipes)}"]
        if added:
            parts.append("新增：" + "、".join(added))
        if removed:
            parts.append("删除：" + "、".join(removed))
        record_recipe_audit(who, "forecast_recipe", "预报", old, recipes, detail="；".join(parts))
    except Exception as _e:
        import logging
        logging.getLogger("hergent").warning(f"recipe audit skipped: {_e}")
    return {"ok": True}


# === v158 进价闸门（per-tenant 开关，**默认关闭**）===
# 背景：模版填写说明与商品档案页长期承诺「没录进价的商品报单时会被拒收」，但代码从未实现
# （forecast_cross 分支 skipped 从不自增、无任何校验 → 行被照收、静默记成 0 价）。
# 2026-09-13 生产只读预检：真实租户在售 269 个商品 **100% 缺进价**、已录进价数 = 0，
# 近一月报单涉及 96 个商品里 95 个缺进价 → 直接开拒收会让报单域当天停摆。
# v165 更正：**进价 ＝ 厂家结算价（同一个量）** —— 用户 2026-09-14 定调。
# 上述「269 个缺进价」实为「`factory_price` 列全空，但价都在 `purchase_price`（进价）里」，
# 因此闸门判据与 missing_count 已统一改走 `db.factory_price_sql`（factory_price 优先，缺则取 purchase_price）：
# 真实租户待补数 269 → **213**（56 个进价已有值的不再算缺）。
# 故做成开关：**默认关闭**，用户补完价格后自己打开。**判据本身在 db.factory_price_verdict
# / db.factory_price_sql（唯一实现），本端点只管开关值**，不改任何商品/报单数据。
@router.get("/factory-price-gate")
def get_factory_price_gate(request: Request):
    """读闸门状态 + 还有多少启用商品**连进价都没有**（UI 显示「还有 N 个没补」）。"""
    _auth(request)
    with db.get_db_tx() as conn:
        data = _get(conn, db.FACTORY_PRICE_GATE_KIND)
    enabled = bool(data.get("enabled")) if isinstance(data, dict) else False
    return {
        "ok": True,
        "enabled": enabled,
        "missing_count": db.count_missing_factory_products(),
        "note": "开启后，报单导入与小程序报单都会拒收「连进价都没有」的商品行；"
                "关掉则不拦（不影响任何已有数据）。两列同义，任一个有值即不必再补。",
    }


@router.put("/factory-price-gate")
async def put_factory_price_gate(request: Request):
    """开/关进价闸门 —— 只写开关值，不动任何商品数据。"""
    u = _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    if not isinstance(d, dict) or "enabled" not in d:
        raise HTTPException(400, "缺少 enabled")
    enabled = bool(d.get("enabled"))
    missing = db.count_missing_factory_products()
    with db.get_db_tx() as conn:
        _put(conn, db.FACTORY_PRICE_GATE_KIND, {"enabled": enabled})
    # 审计留痕（fail-closed：审计失败只告警，不影响开关本身生效）
    try:
        with db.get_db_tx() as conn2:
            # 名字只走 by 列：detail 里再拼一遍 = 同一事实存两处，必漂移（v166 改）
            _append_audit(conn2, 0, "factory_price_gate",
                          f"{'开启' if enabled else '关闭'}"
                          f"（当时连进价都没有的启用商品 {missing} 个）",
                          who=_audit_who(user=u))
    except Exception as _e:
        import logging
        logging.getLogger("hergent").warning(f"factory_price_gate audit skipped: {_e}")
    return {"ok": True, "enabled": enabled, "missing_count": missing}


@router.get("/column-schemes")
async def get_schemes(request: Request):
    _auth(request)
    with db.get_db_tx() as conn:
        return {"schemes": _get(conn, "column_schemes")}


@router.put("/column-schemes")
async def put_schemes(request: Request):
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    schemes = d.get("schemes") if isinstance(d, dict) else None
    if not isinstance(schemes, list):
        raise HTTPException(400, "schemes 必须为数组")
    with db.get_db_tx() as conn:
        _put(conn, "column_schemes", schemes)
    return {"ok": True}


# ── v161 (2026-09-15) 报单矩阵列注册表 ────────────────────────────────────────
# 服务端成为"列"的权威：`system` 段是**不可删除列**（前端不得另留一份判据），
# `custom` 段是用户自建列（值存 products.extra_json）。
# 唯一实现见 db/queries/forecast_columns.py；本层只做鉴权 + 错误码转换。
# 非法输入一律 400 —— **绝不静默改写**（静默改写会造出"填了没生效"的不可诊断缺陷）。

@router.get("/columns")
async def get_columns(request: Request):
    _auth(request)
    return {"columns": db.list_columns()}


@router.post("/columns")
async def post_column(request: Request):
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须为对象")
    try:
        col = db.add_column(db.MODULE_PRODUCTS, d.get("label"), d.get("type") or "text")
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True, "column": col}


@router.put("/columns/{key}")
async def put_column(key: str, request: Request):
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须为对象")
    try:
        col = db.update_column(db.MODULE_PRODUCTS, key, label=d.get("label"),
                               sort_order=d.get("sort_order"))
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True, "column": col}


@router.delete("/columns/{key}")
async def del_column(key: str, request: Request):
    """删除自定义列。**系统列 → 400**（fail-closed，不可删除）。"""
    _auth(request)
    try:
        res = db.delete_column(db.MODULE_PRODUCTS, key)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True, **res}


@router.post("/push")
async def push_forecast(request: Request):
    """推送预报单审批通知到企微/飞书。失败仅告警不阻断（前端自带剪贴板降级）。"""
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须为对象")
    period = d.get("period") or "未指定期次"
    summary = d.get("summary") or d.get("message") or ""
    try:
        from feishu_notify import push_to_wecom, push_to_feishu
        title = f"预报单审批 · {period}"
        body = summary or f"【预报单待审批】{period}"
        wecom_ok = push_to_wecom(title, body)
        feishu_ok = push_to_feishu(title, body)
        return {"ok": True, "wecom": bool(wecom_ok), "feishu": bool(feishu_ok)}
    except Exception as e:
        # 推送通道异常不阻断前端保存流程；返回 soft_fail 供前端提示
        return {"ok": False, "soft_fail": True, "detail": str(e)}


# ---------- 防御式查询助手（缺表/缺列静默降级为 []） ----------
def _rows(conn, sql, params=()):
    try:
        cur = conn.execute(sql, params)
        cols = [d[0] for d in cur.description]
        return [dict(zip(cols, row)) for row in cur.fetchall()]
    except Exception:
        return []


# ---------- P8-2 接实时库存的临期/缺货预警 ----------
@router.get("/realtime-warn")
async def realtime_warn(request: Request, period_id: int = 0):
    """对比实时库存(inventory：数量/批次/到期)与安全库存/保质期，输出临期/缺货预警。
    纯查询、只读，缺表即返回空列表（前端降级为仅看安全库存告警）。"""
    _auth(request)
    with db.get_db_tx() as conn:
        # D6 (2026-07-24)：加 LIMIT 防御大租户库全表扫（原无界扫描商品全表+库存分组）；
        # (period_id, order_date)/(product_id) 相关索引由 _ensure_table 惰性补齐（D10）。
        # v389：SELECT 里**故意不再取** `expiry_days` —— 它在这里曾被当成临期阈值用
        # （`days <= expiry_days`），而那是恒真式：任何没过期的批次剩余天数都 ≤ 保质期，
        # 等于「有保质期的商品一律报临期」。留着列只会诱使后人再犯。
        prods = _rows(conn, "SELECT id, name, safety_stock FROM products ORDER BY id LIMIT 500")
        inv = _rows(conn,
            "SELECT product_id, COALESCE(SUM(quantity),0) AS qty, MIN(expiry_date) AS exp, MAX(batch_no) AS batch "
            "FROM inventory GROUP BY product_id")
        inv_map = {r["product_id"]: r for r in inv}
        thr = load_threshold_days(conn=conn)   # v389：临期阈值唯一来源 = 货损配方
        today = datetime.now().date()
        items = []
        for p in prods:
            im = inv_map.get(p["id"]) or {}
            qty = im.get("qty") or 0
            exp = im.get("exp") or ""
            safety = p.get("safety_stock") or 0
            warn, msg = "", ""
            if safety > 0 and qty <= 0:
                warn, msg = "stockout", f"缺货：安全库存 {safety}，当前库存 0"
            elif safety > 0 and qty < safety * 0.5:
                warn, msg = "low", f"库存偏低：{qty} < 安全库存 {safety} 的 50%"
            if exp and exp not in ("", "0000-00-00", "1970-01-01", "NULL"):
                try:
                    ed = datetime.strptime(str(exp)[:10], "%Y-%m-%d").date()
                    days = (ed - today).days
                    if days < 0:
                        warn, msg = (warn or "expired"), (msg or f"已过期（批次 {im.get('batch')} 到期 {exp[:10]}）")
                    elif is_near_expiry(days, thr):   # v389：阈值来自配方，不再跟保质期比
                        warn, msg = (warn or "expiry"), (msg or f"临期：{days} 天后到期（{thr} 天内需处理）")
                except Exception:
                    pass
            if warn:
                items.append({"product_id": p["id"], "name": p["name"], "stock": qty,
                              "batch_no": im.get("batch"), "expiry_date": exp, "warn": warn, "msg": msg})
        return {"items": items}


# ---------- P8-3 预测准确率追踪（上期预报 vs 实际销量） ----------
@router.get("/accuracy")
async def accuracy(request: Request, period_id: int = 0):
    """对比某期预报提交量(forecast_submission_items)与实际销量(sale_order_items)，算命中率。
    缺数据或缺表即返回 note，前端提示「需先完成至少一期预报+产生实际销量」。
    A7 (2026-07-24)：报单匹配双口径——先按 period_id 精确关联（新数据已落键），
    再以 order_date∈期次窗口回退（历史/小程序早期报单 period_id=0，此前被 WHERE 过滤
    导致恒"数据不足"）。"""
    _auth(request)
    with db.get_db_tx() as conn:
        period = _rows(conn, "SELECT id, name, order_start, order_end FROM forecast_periods WHERE id=?", (period_id,))
        if not period:
            period = _rows(conn, "SELECT id, name, order_start, order_end FROM forecast_periods ORDER BY id DESC LIMIT 1")
        if not period:
            return {"hit_rate": None, "items": [], "note": "无预报期次，无法计算准确率"}
        p = period[0]
        try:
            fq = _rows(conn,
                "SELECT fsi.product_id AS pid, COALESCE(p.name, fsi.product_name) AS name, SUM(fsi.quantity) AS fq "
                "FROM forecast_submission_items fsi JOIN forecast_submissions fs ON fs.id=fsi.submission_id "
                "LEFT JOIN products p ON p.id=fsi.product_id "
                "WHERE fs.period_id=? OR (fs.period_id=0 AND fs.order_date BETWEEN ? AND ?) "
                "GROUP BY fsi.product_id", (p["id"], p["order_start"], p["order_end"]))
            aq = _rows(conn,
                "SELECT soi.product_id AS pid, SUM(soi.quantity) AS aq FROM sale_order_items soi "
                "JOIN sale_orders so ON so.id=soi.order_id WHERE so.order_date BETWEEN ? AND ? GROUP BY soi.product_id",
                (p["order_start"], p["order_end"]))
        except Exception:
            return {"hit_rate": None, "items": [], "note": "预报/销量数据不足，需先完成一期预报并产生实际销量"}
        amap = {r["pid"]: r["aq"] for r in aq}
        items, hits = [], 0
        for f in fq:
            pid = f["pid"]
            fc = f["fq"] or 0
            ac = amap.get(pid) or 0
            diff = ac - fc
            # 命中：实际落在预报 ±30% 内
            hit = (fc > 0 and ac > 0 and abs(diff) <= fc * 0.3)
            if hit: hits += 1
            items.append({"product": f["name"], "forecast": fc, "actual": ac,
                          "diff": diff, "hit": hit})
        total = len(items)
        # 同步纳入「实际有销量但无预报」的遗漏项
        fc_pids = {f["pid"] for f in fq}
        for r in aq:
            if r["pid"] not in fc_pids:
                items.append({"product": f"(id {r['pid']})", "forecast": 0, "actual": r["aq"], "diff": r["aq"], "hit": False})
        return {"hit_rate": (round(hits / total * 100) if total else None),
                "items": items, "note": f"基准期次：{p['name']}（{p['order_start']}~{p['order_end']}）"}


# ---------- P9-4 审批流回写（预报单状态机，per period） ----------
@router.get("/submission")
async def get_submission(request: Request, period_id: int = 0):
    """读取某期预报单审批状态。状态：draft/submitted/approved/rejected/revised。"""
    _auth(request)
    with db.get_db_tx() as conn:
        st = _get(conn, f"approval:{period_id}") or {}
        return {"status": st.get("status", "draft"),
                "by": st.get("by"), "at": st.get("at"), "reason": st.get("reason", "")}


@router.post("/submission")
async def post_submission(request: Request):
    """状态机推进：{period_id, action:'submit'|'approve'|'reject'|'revise', reason?}。"""
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须为对象")
    pid = d.get("period_id") or 0
    action = d.get("action")
    reason = d.get("reason", "") or ""
    if action not in ("submit", "approve", "reject", "revise"):
        raise HTTPException(400, "action 非法")
    # 取人放在事务外：_auth 会开主库连接，避免在租户库事务内嵌套取会话
    who = auth_user_name(request)
    with db.get_db_tx() as conn:
        st = _get(conn, f"approval:{pid}") or {"status": "draft"}
        cur = st.get("status", "draft")
        nxt = {"submit": "submitted", "approve": "approved", "reject": "rejected", "revise": "revised"}.get(action, cur)
        st = {"status": nxt, "by": who,
              "at": datetime.now().isoformat(), "reason": reason}
        _put(conn, f"approval:{pid}", st)
        # 回写审计
        _append_audit(conn, pid, f"submission.{action}",
                      f"状态 → {_SUB_STATE_CN.get(nxt, nxt)}" + (f"；原因：{reason}" if reason else ""),
                      who=who)
    return {"ok": True, **st}


def auth_user_name(request):
    """登录用户名（审批状态 by 等复用）。

    v166：收敛为 `_audit_who` 的委托 —— 「修改人怎么取」全仓只此一条规则，
    避免审批状态与改动留痕各写一套取人逻辑后静默漂移（此前两者取的字段就不同）。
    """
    return _audit_who(request=request)


# ---------- P9-5 云端共享批注（per period，多人共享，localStorage 兜底） ----------
@router.get("/notes")
async def get_notes(request: Request, period_id: int = 0):
    _auth(request)
    with db.get_db_tx() as conn:
        return {"notes": _get(conn, f"notes:{period_id}") or {}}


@router.put("/notes")
async def put_notes(request: Request):
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须为对象")
    pid = d.get("period_id") or 0
    notes = d.get("notes")
    if not isinstance(notes, dict):
        raise HTTPException(400, "notes 必须为对象(map)")
    # 合并：云端以 product_id 为键，PUT 传全量（前端本地 merge 后上传）
    with db.get_db_tx() as conn:
        _put(conn, f"notes:{pid}", notes)
    return {"ok": True}


# ---------- P9-6 改动留痕审计（per period，追加式） ----------
# v166 (2026-09-15)：此前本表 `by` 恒为硬编码 "system" —— 「改动留痕」面板永远显示不出
# 「谁改的」，而汇总表恰恰是文员与业务经理多人共改的，正是最需要留人的场景。
# 现约定：**修改人的唯一实现 = _audit_who()**，只从登录态取，绝不接受请求体里的 by
# （前端传的人不作为凭据，防伪造）。存储仍为 forecast_config 表 kind='audit:<period>'，
# 不新建表、不做数据迁移 —— 存量记录原样可读（老记录没有 by，前端显示为「系统」）。
def _audit_who(user=None, request=None):
    """修改人显示名：display_name → username → name → id → system。"""
    try:
        u = user if isinstance(user, dict) else (_auth(request) if request is not None else None)
    except Exception:
        return "system"
    if isinstance(u, dict):
        return str(u.get("display_name") or u.get("username") or u.get("name") or u.get("id") or "system")
    return str(u or "system")


def _append_audit(conn, pid, action, detail, ref_id="", who=""):
    key = f"audit:{int(pid or 0)}"
    arr = _get(conn, key) or []
    if not isinstance(arr, list):
        arr = []
    arr.append({"at": datetime.now().isoformat(), "by": (who or "system"), "action": action,
                "detail": detail, "ref_id": ref_id})
    arr = arr[-200:]  # 每个周期最多留 200 条
    _put(conn, key, arr)


@router.get("/audit")
async def get_audit(request: Request, period_id: int = 0):
    """本期改动留痕（按时间正序，最多 200 条）。

    v166：额外回传 `global_items`（'audit:0' 键）—— 进价闸门 / 连接器回写 / 采购单推送 /
    异常处置 / AI 根因分析 / 期次删除 这些**与单一期次无关**的动作一直写在 audit:0，
    而前端只读 'audit:<当期id>'，等于写完就再也看不到。这里把它们交还给界面，
    但**分列展示**（不揉进本期时间线），避免把全局动作误读成"本期被改过"。
    period_id=0 时 items 本身就是全局，故 global_items 置空避免重复。
    """
    _auth(request)
    pid = int(period_id or 0)
    with db.get_db_tx() as conn:
        return {"items": _get(conn, f"audit:{pid}") or [],
                "global_items": (_get(conn, "audit:0") or []) if pid != 0 else []}


@router.post("/audit")
async def post_audit(request: Request):
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须为对象")
    pid = d.get("period_id") or 0
    action = d.get("action") or "change"
    detail = d.get("detail") or ""
    ref_id = d.get("ref_id") or ""
    # ⚠️ 修改人一律从登录态取；请求体里即使带了 by 也**不采信**（防伪造留痕）
    who = auth_user_name(request)
    with db.get_db_tx() as conn:
        _append_audit(conn, pid, action, detail, ref_id, who=who)
    return {"ok": True, "by": who}


# ---------- P10-7 配方行业模板库（护城河变现：成功客户 recipe 一键套用） ----------
@router.get("/recipe-templates")
async def get_templates(request: Request):
    _auth(request)
    with db.get_db_tx() as conn:
        return {"templates": _get(conn, "recipe_templates") or []}


@router.put("/recipe-templates")
async def put_templates(request: Request):
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须为对象")
    templates = d.get("templates")
    if not isinstance(templates, list):
        raise HTTPException(400, "templates 必须为数组")
    with db.get_db_tx() as conn:
        _put(conn, "recipe_templates", templates)
    return {"ok": True}


# ---------- P10-8 经营看板 BI 聚合（货损/返利/工资/预报 轻量汇总） ----------
@router.get("/bi")
async def bi_summary(request: Request, period_id: int = 0):
    """聚合经营看板指标。各指标独立 try，失败返回 null（前端跳过该卡片）。"""
    _auth(request)
    with db.get_db_tx() as conn:
        # 返利合同进度
        rebate = _rows(conn,
            "SELECT COALESCE(SUM(target_amount),0) AS tgt, COUNT(*) AS n FROM rebate_contracts")
        rb = rebate[0] if rebate else {"tgt": 0, "n": 0}
        # 工资（最近一期 net_salary 合计）
        payroll = _rows(conn,
            "SELECT COALESCE(SUM(net_salary),0) AS amt FROM salaries ORDER BY id DESC LIMIT 200")
        pr = payroll[0]["amt"] if payroll else 0
        # 货损风险（临期 SKU 数）
        # v389：原实现 `WHERE expiry_days>0 AND expiry_days<=7 AND safety_stock>0`
        # 统计的是「**保质期**不到 7 天、且设了安全库存的商品」——纯商品主数据，
        # 与「库里这批货还剩几天过期」无关：鲜奶（保质期 5 天）刚入库就算风险，
        # 常温奶（180 天）只剩 2 天却不算。现改走 batch_tracker 唯一实现。
        loss = near_expiry_sku_count(conn=conn)
        ln = loss["count"]
        # 预报金额（最新期次提交量 × 进价，尽力而为）
        fc_amt = None
        try:
            fc = _rows(conn,
                "SELECT COALESCE(SUM(fsi.quantity * COALESCE(p.dist_price,0)),0) AS amt "
                "FROM forecast_submission_items fsi JOIN forecast_submissions fs ON fs.id=fsi.submission_id "
                "LEFT JOIN products p ON p.id=fsi.product_id WHERE fs.period_id=(SELECT MAX(id) FROM forecast_periods)")
            fc_amt = fc[0]["amt"] if fc else None
        except Exception:
            fc_amt = None
        return {"rebate_target": rb["tgt"], "rebate_contracts": rb["n"],
                "payroll_latest": pr, "loss_risk_skus": ln, "forecast_amount": fc_amt}


# ---------- P10-9 连接器回写（经畅捷通/金蝶/舟谱回写 ERP；战略：回写走连接器不自研） ----------
@router.post("/connector-writeback")
async def connector_writeback(request: Request):
    """审批通过后经连接器回写 ERP。MVP 为适配器骨架：无连接器配置时 soft_fail 降级，
    不阻断审批闭环；配置好后（环境变量/DataSourceAdapter）可在此真正下发。"""
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须为对象")
    connector = d.get("connector") or "kingdee"
    pid = d.get("period_id") or 0
    items = d.get("items") or []
    # 记录审计（无论是否成功都留痕；取人在事务外，审计失败不影响回写本身）
    try:
        who = auth_user_name(request)
        with db.get_db_tx() as conn:
            _append_audit(conn, pid, "connector_writeback",
                          f"尝试经 {connector} 下发 {len(items)} 条", ref_id=connector, who=who)
    except Exception:
        pass
    # MVP：未配置连接器通道 → 软失败，前端提示需配置
    return {"ok": False, "soft_fail": True,
            "detail": f"连接器 {connector} 未配置（战略：回写走连接器不自研）。已在审计留痕，配置 DataSourceAdapter 后可真正下发。"}


# ---------- P11-1 数据缺口补录（库存缺 batch_no / expiry_date） ----------
@router.get("/data-gaps")
async def data_gaps(request: Request):
    """列出库存缺批次/到期的商品（即那 54 行数据缺口）。缺表降级为空列表。
    D9 (2026-07-24)：原 `COALESCE(MAX(batch_no),'')` 只按商品聚合——同一商品多库存行
    部分有值部分无值时 MAX 掩盖缺口漏报。改为 EXISTS 语义：只要存在任一库存行缺批次
    或缺到期即命中。"""
    _auth(request)
    with db.get_db_tx() as conn:
        rows = _rows(conn,
            "SELECT p.id AS pid, p.name AS name, p.barcode AS barcode, p.spec AS spec, "
            "COALESCE(MAX(i.batch_no),'') AS batch_no, COALESCE(MAX(i.expiry_date),'') AS expiry_date "
            "FROM products p LEFT JOIN inventory i ON i.product_id=p.id "
            "GROUP BY p.id "
            "HAVING EXISTS (SELECT 1 FROM inventory i2 WHERE i2.product_id=p.id AND (i2.batch_no IS NULL OR i2.batch_no='')) "
            "OR EXISTS (SELECT 1 FROM inventory i2 WHERE i2.product_id=p.id AND (i2.expiry_date IS NULL OR i2.expiry_date='' OR i2.expiry_date IN ('0000-00-00','1970-01-01')))")
        items = [{"product_id": r["pid"], "name": r["name"], "barcode": r["barcode"], "spec": r["spec"],
                  "has_batch": bool(r["batch_no"]),
                  "has_expiry": bool(r["expiry_date"] and r["expiry_date"] not in ("0000-00-00", "1970-01-01"))}
                 for r in rows]
        return {"items": items, "total": len(items)}


@router.post("/data-gaps")
async def save_data_gap(request: Request):
    """补录某商品的 batch_no / expiry_date 到 inventory（UPSERT，缺列静默降级）。"""
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须为对象")
    pid = d.get("product_id")
    batch = (d.get("batch_no") or "").strip()
    exp = (d.get("expiry_date") or "").strip()
    if not pid:
        raise HTTPException(400, "product_id 必填")
    with db.get_db_tx() as conn:
        try:
            cur = conn.execute("UPDATE inventory SET batch_no=?, expiry_date=? WHERE product_id=?", (batch, exp, pid))
            if cur.rowcount == 0:
                conn.execute(
                    "INSERT INTO inventory(product_id, warehouse_id, quantity, batch_no, expiry_date) VALUES(?,1,0,?,?)",
                    (pid, batch, exp))
        except Exception as e:
            try:
                conn.execute("UPDATE inventory SET batch_no=? WHERE product_id=?", (batch, pid))
                conn.execute("UPDATE inventory SET expiry_date=? WHERE product_id=?", (exp, pid))
            except Exception:
                raise HTTPException(500, f"补录失败：{e}")
    return {"ok": True}


# ---------- P11-2 安全库存 AI 建议（按历史销量波动） ----------
@router.get("/safety-suggest")
async def safety_suggest(request: Request, ids: str = ""):
    """基于历史销量标准差给安全库存建议（95% 服务水平）。ids=逗号分隔 product_id（前端传可见行）。
    D1 (2026-07-24)：原每商品一次销量子查询（N+1，前端多行时拖慢）；改为一次 GROUP BY
    聚合出 n/Σx/Σx²，样本标准差 = sqrt((Σx²−Σx²/n)/(n−1))，数值等价且只查一次。"""
    _auth(request)
    id_list = [int(x) for x in ids.split(",") if x.strip().isdigit()]
    if not id_list:
        return {"items": []}
    with db.get_db_tx() as conn:
        rows = _rows(conn,
            f"SELECT p.id AS pid, p.name AS name, p.safety_stock AS cur "
            f"FROM products p WHERE p.id IN ({','.join('?' * len(id_list))})", id_list)
        # 一次拉全量销量聚合（n/Σq/Σq²），避免逐商品子查询
        agg = {r["pid"]: r for r in _rows(conn,
            "SELECT soi.product_id AS pid, COUNT(*) AS n, SUM(soi.quantity) AS sum_q, "
            "SUM(soi.quantity*soi.quantity) AS sum_sq "
            "FROM sale_order_items soi JOIN sale_orders so ON so.id=soi.order_id "
            f"WHERE soi.product_id IN ({','.join('?' * len(id_list))}) GROUP BY soi.product_id", id_list)}
        result = []
        for r in rows:
            pid = r["pid"]
            a = agg.get(pid) or {}
            n = int(a.get("n") or 0)
            suggested = None
            if n >= 2:
                sum_q = float(a.get("sum_q") or 0)
                sum_sq = float(a.get("sum_sq") or 0)
                var = (sum_sq - sum_q * sum_q / n) / (n - 1)
                if var < 0:
                    var = 0.0
                suggested = int(round(1.65 * var ** 0.5))
            result.append({"product_id": pid, "name": r["name"], "current": r["cur"] or 0, "suggested": suggested})
        return {"items": result}


# ---------- P12-4 偏差归因复盘（预报 vs 实际 + 品类维度） ----------
@router.get("/variance")
async def variance(request: Request, period_id: int = 0):
    """在准确率基础上补充品类(category)维度，供前端做分级准确率与归因标签。"""
    _auth(request)
    with db.get_db_tx() as conn:
        period = _rows(conn, "SELECT id, name, order_start, order_end FROM forecast_periods WHERE id=?", (period_id,))
        if not period:
            period = _rows(conn, "SELECT id, name, order_start, order_end FROM forecast_periods ORDER BY id DESC LIMIT 1")
        if not period:
            return {"hit_rate": None, "items": [], "note": "无预报期次"}
        p = period[0]
        try:
            fq = _rows(conn,
                "SELECT fsi.product_id AS pid, COALESCE(p.name, fsi.product_name) AS name, "
                "COALESCE(p.category,'') AS category, SUM(fsi.quantity) AS fq "
                "FROM forecast_submission_items fsi JOIN forecast_submissions fs ON fs.id=fsi.submission_id "
                "LEFT JOIN products p ON p.id=fsi.product_id WHERE fs.period_id=? GROUP BY fsi.product_id", (p["id"],))
            aq = _rows(conn,
                "SELECT soi.product_id AS pid, SUM(soi.quantity) AS aq FROM sale_order_items soi "
                "JOIN sale_orders so ON so.id=soi.order_id WHERE so.order_date BETWEEN ? AND ? GROUP BY soi.product_id",
                (p["order_start"], p["order_end"]))
        except Exception:
            return {"hit_rate": None, "items": [], "note": "预报/销量数据不足"}
        amap = {r["pid"]: r["aq"] for r in aq}
        items, hits = [], 0
        for f in fq:
            fc = f["fq"] or 0
            ac = amap.get(f["pid"]) or 0
            diff = ac - fc
            hit = (fc > 0 and ac > 0 and abs(diff) <= fc * 0.3)
            if hit:
                hits += 1
            items.append({"product_id": f["pid"], "product": f["name"], "category": f["category"],
                          "forecast": fc, "actual": ac, "diff": diff, "hit": hit})
        total = len(items)
        return {"hit_rate": (round(hits / total * 100) if total else None), "items": items,
                "note": f"基准期次：{p['name']}"}


@router.get("/variance-attr")
async def get_variance_attr(request: Request, period_id: int = 0):
    _auth(request)
    with db.get_db_tx() as conn:
        return {"attrs": _get(conn, f"variance_attr:{period_id}") or {}}


@router.put("/variance-attr")
async def put_variance_attr(request: Request):
    """存储用户对偏差的归因标签（天气/促销/节假日等）。per period。"""
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    pid = d.get("period_id") or 0
    attrs = d.get("attrs")
    if not isinstance(attrs, dict):
        raise HTTPException(400, "attrs 必须为对象")
    with db.get_db_tx() as conn:
        _put(conn, f"variance_attr:{pid}", attrs)
    return {"ok": True}


# ---------- P12-5 自然语言改单（AI 引擎解析为网格改动） ----------
@router.post("/nl-edit")
async def nl_edit(request: Request):
    """把"A减10箱因竞品促销"解析为网格改动 [{product_id, delta}]。失败返回 ok:false，前端回退手动。"""
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    text = (d.get("text") or "").strip()
    products = d.get("products") if isinstance(d.get("products"), list) else []
    if not text:
        raise HTTPException(400, "text 必填")
    # D8 修复 (2026-07-24)：text 长度上限 500，防超大文本打爆 AI 引擎；edits 结果上限 100 防失控数组
    if len(text) > 500:
        raise HTTPException(400, "指令过长（最大 500 字）")
    catalog = "\n".join(f"- id={p.get('product_id')} 名称={p.get('name')}" for p in products[:60]) or "(无候选清单)"
    prompt = (
        "你是低温奶经销商的预报单编辑助手。根据自然语言指令，从候选商品中匹配要修改的商品，"
        "给出数量变动 delta（箱，正=增、负=减）。只输出 JSON 数组，不要解释。\n"
        '格式：[{"product_id": <id>, "delta": <整数>}]\n'
        f"候选商品：\n{catalog}\n\n用户指令：{text}"
    )
    try:
        import re
        from ai_engine import call_ai
        resp = call_ai([{"role": "user", "content": prompt}], temperature=0.2)
        m = re.search(r"\[.*\]", resp, re.S)
        arr = json.loads(m.group(0)) if m else []
        edits = []
        for e in (arr or [])[:100]:
            pid = e.get("product_id")
            delta = e.get("delta")
            if pid is not None and isinstance(delta, (int, float)):
                edits.append({"product_id": int(pid), "delta": int(delta)})
        return {"ok": True, "edits": edits}
    except Exception as e:
        return {"ok": False, "reason": f"AI 解析失败：{e}", "edits": []}


# ---------- P13-8 供应商 PO 聚合（按品牌聚合 + 连接器回写，不自研下单） ----------
@router.post("/supplier-po")
async def supplier_po(request: Request):
    """把当前预报网格按品牌(≈供货方)聚合成采购单草稿。body {items:[{product_id, qty}]}。"""
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    items = d.get("items") if isinstance(d, dict) else None
    if not isinstance(items, list) or not items:
        raise HTTPException(400, "items 必须为非空数组")
    ids = [int(x["product_id"]) for x in items if str(x.get("product_id", "")).isdigit()]
    qmap = {int(x["product_id"]): (x.get("qty") or 0) for x in items if str(x.get("product_id", "")).isdigit()}
    if not ids:
        raise HTTPException(400, "items 缺少有效 product_id")
    with db.get_db_tx() as conn:
        prods = _rows(conn,
            f"SELECT id, name, COALESCE(brand,'') AS brand FROM products WHERE id IN ({','.join('?' * len(ids))})", ids)
        groups = {}
        for p in prods:
            brand = p["brand"] or "未分类"
            groups.setdefault(brand, {"brand": brand, "lines": []})
            groups[brand]["lines"].append({"product_id": p["id"], "name": p["name"], "qty": qmap.get(p["id"], 0)})
        # 保持传入顺序
        seen = []
        for pid in ids:
            for p in prods:
                if p["id"] == pid and p["brand"] not in seen:
                    seen.append(p["brand"] or "未分类")
        pos = [groups[b] for b in seen if b in groups]
    return {"pos": pos, "total_lines": sum(len(g["lines"]) for g in pos)}


# ================= P14 算法智能深化 =================

# ---------- P14-1/2 时间序列预测 + 置信区间 ----------
@router.get("/ts-forecast")
async def ts_forecast(request: Request, ids: str = "", period_id: int = 0):
    """基于历史销量按月聚合，最小二乘外推下期，返回预测值/95%区间/可信度 + 历史序列。"""
    _auth(request)
    id_list = [int(x) for x in ids.split(",") if x.strip().isdigit()]
    if not id_list:
        return {"items": [], "note": "未传入商品"}
    with db.get_db_tx() as conn:
        # D1 修复 (2026-07-24)：原每商品 2 次子查询（序列+名称）= N+1；改为一次 IN 批量
        # 拉全量月度序列与名称，内存重组，查询次数恒定 2。
        placeholders = ",".join("?" * len(id_list))
        series_map = {}
        for r in _rows(conn,
            "SELECT soi.product_id AS pid, strftime('%Y-%m', so.order_date) AS m, COALESCE(SUM(soi.quantity),0) AS q "
            "FROM sale_order_items soi JOIN sale_orders so ON so.id=soi.order_id "
            f"WHERE soi.product_id IN ({placeholders}) AND so.order_date IS NOT NULL AND so.order_date<>'' "
            "GROUP BY soi.product_id, m ORDER BY soi.product_id, m", id_list):
            series_map.setdefault(r["pid"], []).append((r["m"], r["q"] or 0))
        name_map = {r["id"]: r["name"] for r in _rows(conn,
            f"SELECT id, name FROM products WHERE id IN ({placeholders})", id_list)}
        result = []
        for pid in id_list:
            series = series_map.get(pid, [])
            name = name_map.get(pid, f"id {pid}")
            pred, low, high, conf, method = None, None, None, None, "数据不足"
            n = len(series)
            if n >= 3:
                xs = list(range(n)); ys = [q for _, q in series]
                mx = sum(xs) / n; my = sum(ys) / n
                denom = sum((x - mx) ** 2 for x in xs)
                slope = sum((xs[i] - mx) * (ys[i] - my) for i in range(n)) / denom if denom else 0
                intercept = my - slope * mx
                pred = max(0, round(intercept + slope * n))
                resid = [(ys[i] - (intercept + slope * xs[i])) for i in range(n)]
                sd = (sum(r * r for r in resid) / (n - 2)) ** 0.5 if n > 2 else 0
                low = max(0, round(pred - 1.96 * sd)); high = round(pred + 1.96 * sd)
                conf = round(max(0, min(99, 100 - min(60, (sd / max(1, my)) * 60))))
                method = "线性回归外推"
            elif n >= 1:
                pred = round(sum(q for _, q in series) / n)
                low = high = pred; conf = None; method = "历史均值"
            result.append({"product_id": pid, "name": name, "predicted": pred,
                           "low": low, "high": high, "confidence": conf,
                           "method": method, "history": series})
        return {"items": result, "note": "方法：≥3 个月历史用线性回归外推并给 95% 区间；否则历史均值"}


# ---------- P14-3 节假日/促销日历因子 ----------
@router.get("/calendar-factors")
async def get_calendar_factors(request: Request):
    _auth(request)
    with db.get_db_tx() as conn:
        return {"factors": _get(conn, "calendar_factors") or {"factors": {}, "selected": ""}}


@router.put("/calendar-factors")
async def put_calendar_factors(request: Request):
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须为对象")
    with db.get_db_tx() as conn:
        _put(conn, "calendar_factors", {"factors": d.get("factors") or {}, "selected": d.get("selected") or ""})
    return {"ok": True}


# ---------- P14-4 滞销/临期反向预警（去库存） ----------
@router.get("/slow-movers")
async def slow_movers(request: Request):
    """低动销(近90天销量低于安全库存一半) 且/或 临期库存，给去库存建议。"""
    _auth(request)
    with db.get_db_tx() as conn:
        # v389：同上，不再取 expiry_days 当临期阈值用
        prods = _rows(conn, "SELECT id, name, safety_stock FROM products")
        inv = _rows(conn, "SELECT product_id, COALESCE(SUM(quantity),0) AS qty, MIN(expiry_date) AS exp FROM inventory GROUP BY product_id")
        inv_map = {r["product_id"]: r for r in inv}
        sales = _rows(conn,
            "SELECT soi.product_id AS pid, COALESCE(SUM(soi.quantity),0) AS q "
            "FROM sale_order_items soi JOIN sale_orders so ON so.id=soi.order_id "
            "WHERE so.order_date >= date('now','-90 days') GROUP BY soi.product_id")
        sales_map = {r["pid"]: r["q"] or 0 for r in sales}
        thr = load_threshold_days(conn=conn)   # v389
        today = datetime.now().date()
        items = []
        for p in prods:
            pid = p["id"]
            s90 = sales_map.get(pid, 0)
            im = inv_map.get(pid) or {}
            qty = im.get("qty") or 0
            exp = im.get("exp") or ""
            slow = s90 <= (p.get("safety_stock") or 0) * 0.5
            near = False; dte = None
            if exp and exp not in ("", "0000-00-00", "1970-01-01"):
                try:
                    ed = datetime.strptime(str(exp)[:10], "%Y-%m-%d").date()
                    dte = (ed - today).days
                    if is_near_expiry(dte, thr):   # v389：不再跟保质期比（原写法恒真）
                        near = True
                except Exception:
                    pass
            if slow or near:
                sugg = []
                if near:
                    sugg.append(f"临期 {dte} 天，优先促销/调拨去化")
                if slow:
                    sugg.append("近90天动销低，控制补货")
                items.append({"product_id": pid, "name": p["name"], "sales_90d": s90,
                              "inv_qty": qty, "expiry_days_left": dte,
                              "slow": slow, "near_expiry": near,
                              "suggestion": "；".join(sugg) or "关注"})
        return {"items": items, "note": f"命中 {len(items)} 个需去化商品"}


# ================= P15 反向与自动化闭环 =================

# ---------- P15-5 采购单直发（持久化 + 连接器推送） ----------
@router.post("/purchase-order")
async def create_purchase_order(request: Request):
    """按品牌聚合预报量为采购单草稿并持久化为待下发记录。"""
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    items = d.get("items") if isinstance(d, dict) else None
    if not isinstance(items, list) or not items:
        raise HTTPException(400, "items 必填")
    ids = [int(x["product_id"]) for x in items if str(x.get("product_id", "")).isdigit()]
    qmap = {int(x["product_id"]): (x.get("qty") or 0) for x in items if str(x.get("product_id", "")).isdigit()}
    if not ids:
        raise HTTPException(400, "items 缺少有效 product_id")
    with db.get_db_tx() as conn:
        prods = _rows(conn, f"SELECT id, name, COALESCE(brand,'') AS brand FROM products WHERE id IN ({','.join('?' * len(ids))})", ids)
        groups = {}
        for p in prods:
            brand = p["brand"] or "未分类"
            groups.setdefault(brand, {"brand": brand, "lines": []})
            groups[brand]["lines"].append({"product_id": p["id"], "name": p["name"], "qty": qmap.get(p["id"], 0)})
        seen = []
        for pid in ids:
            for p in prods:
                if p["id"] == pid and (p["brand"] or "未分类") not in seen:
                    seen.append(p["brand"] or "未分类")
        pos = [groups[b] for b in seen if b in groups]
        orders = _get(conn, "purchase_orders") or []
        if not isinstance(orders, list):
            orders = []
        # D7 修复 (2026-07-24)：原 max(id)+1 在并发下会撞号覆盖记录；改为 UUID 片段，
        # 唯一性由随机源保证（前端仅作展示字符串，无数字类型依赖）。
        po_id = uuid.uuid4().hex[:12]
        po = {"id": po_id, "created_at": datetime.now().isoformat(), "status": "draft",
              "pos": pos, "total_lines": sum(len(g["lines"]) for g in pos)}
        orders.append(po)
        orders = orders[-100:]
        _put(conn, "purchase_orders", orders)
    return {"ok": True, "po": po}


@router.get("/purchase-orders")
async def list_purchase_orders(request: Request):
    _auth(request)
    with db.get_db_tx() as conn:
        return {"orders": _get(conn, "purchase_orders") or []}


@router.post("/purchase-order/push")
async def push_purchase_order(request: Request):
    """把采购单经连接器直推供应商（复用回写骨架；未配置 soft_fail）。"""
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    po_id = d.get("po_id")
    pos = d.get("pos") if isinstance(d.get("pos"), list) else []
    connector = d.get("connector") or "kingdee"
    lines = []
    for g in pos:
        for l in (g.get("lines") or []):
            lines.append({"product_id": l.get("product_id"), "qty": l.get("qty")})
    try:
        who = auth_user_name(request)
        with db.get_db_tx() as conn:
            _append_audit(conn, 0, "purchase_order_push",
                          f"尝试经 {connector} 推送 #{po_id}（{len(lines)} 条）",
                          ref_id=connector, who=who)
            orders = _get(conn, "purchase_orders") or []
            for o in orders:
                if o.get("id") == po_id:
                    o["status"] = "pushed"; o["pushed_at"] = datetime.now().isoformat()
            _put(conn, "purchase_orders", orders)
    except Exception:
        pass
    return {"ok": False, "soft_fail": True,
            "detail": f"连接器 {connector} 未配置（战略：回写走连接器不自研）。已审计留痕，配置 DataSourceAdapter 后可真正直推供应商。"}


# ---------- P15-6 异常自愈闭环（干预方案 + 处置状态） ----------
@router.get("/interventions")
async def get_interventions(request: Request):
    """列出健康异常 + 系统建议干预方案 + 处置状态。"""
    _auth(request)
    with db.get_db_tx() as conn:
        issues = []
        # v389：同上，不再取 expiry_days 当临期阈值用
        prods = _rows(conn, "SELECT id, name, safety_stock FROM products")
        inv = _rows(conn, "SELECT product_id, COALESCE(SUM(quantity),0) AS qty, MIN(expiry_date) AS exp FROM inventory GROUP BY product_id")
        inv_map = {r["product_id"]: r for r in inv}
        thr = load_threshold_days(conn=conn)   # v389
        today = datetime.now().date()
        for p in prods:
            im = inv_map.get(p["id"]) or {}
            qty = im.get("qty") or 0; exp = im.get("exp") or ""
            safety = p.get("safety_stock") or 0
            if safety > 0 and qty < safety:
                issues.append({"id": f"low:{p['id']}", "product": p["name"], "severity": "warn",
                               "issue": f"库存 {qty} 低于安全库存 {safety}",
                               "action": "建议补货至安全库存以上，或下调安全库存"})
            if exp and exp not in ("", "0000-00-00", "1970-01-01"):
                try:
                    dte = (datetime.strptime(str(exp)[:10], "%Y-%m-%d").date() - today).days
                    if is_near_expiry(dte, thr):   # v389：不再跟保质期比（原写法恒真）
                        # 已过期（dte<0）同属货损风险，但文案必须区分 —— 说「临期 -3 天」是 bug 级文案
                        iss_txt = f"已过期 {-dte} 天" if dte < 0 else f"临期 {dte} 天（{thr} 天内需处理）"
                        issues.append({"id": f"exp:{p['id']}", "product": p["name"], "severity": "risk",
                                       "issue": iss_txt,
                                       "action": "建议优先促销/调拨去化，避免货损"})
                except Exception:
                    pass
        saved = _get(conn, "interventions") or {}
        for it in issues:
            st = saved.get(it["id"])
            it["status"] = (st or {}).get("status", "open") if st else "open"
            it["note"] = (st or {}).get("note", "") if st else ""
        return {"issues": issues, "note": f"共 {len(issues)} 项待处理"}


@router.post("/interventions")
async def post_intervention(request: Request):
    """更新某异常的处置状态（open/ack/resolved）+ 备注。"""
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    iid = d.get("id"); status = d.get("status") or "open"; note = d.get("note", "") or ""
    if not iid:
        raise HTTPException(400, "id 必填")
    who = auth_user_name(request)
    with db.get_db_tx() as conn:
        saved = _get(conn, "interventions") or {}
        saved[iid] = {"status": status, "note": note, "at": datetime.now().isoformat(), "by": who}
        _put(conn, "interventions", saved)
        _append_audit(conn, 0, "intervention",
                      f"{iid} → {_INTERV_STATE_CN.get(status, status)}" + (f"；备注：{note}" if note else ""),
                      who=who)
    return {"ok": True}


# ---------- P15-7 Hermes 深度联动（异常根因分析） ----------
def _hermes_chat(messages):
    base = os.environ.get("HERMES_API_BASE", "http://127.0.0.1:18765")
    key = os.environ.get("HERMES_API_KEY", "")
    if not key:
        return None, "HERMES_API_KEY 未配置（生产 .env 需设置）"
    model = os.environ.get("HERMES_MODEL", "deepseek-v4-flash")
    url = base.rstrip("/") + "/v1/chat/completions"
    body = json.dumps({"model": model, "messages": messages, "temperature": 0.3}).encode("utf-8")
    req = urllib.request.Request(url, data=body,
                                 headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return data.get("choices", [{}])[0].get("message", {}).get("content", ""), None
    except urllib.error.HTTPError as e:
        return None, f"Hermes 返回 {e.code}"
    except Exception as e:
        return None, f"Hermes 连接失败: {str(e)[:120]}"


@router.post("/hermes-analyze")
async def hermes_analyze(request: Request):
    """把预报异常/经营问题交给 Hermes 大脑做根因分析。失败 soft_fail 不阻断。"""
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    context = (d.get("context") or "").strip()
    if not context:
        raise HTTPException(400, "context 必填")
    messages = [
        {"role": "system", "content": "你是低温奶经销商的经营副驾大脑。针对用户给出的预报/库存/销售异常，给出简洁的根因分析与可执行建议（3-5 条）。用中文。"},
        {"role": "user", "content": context},
    ]
    analysis, err = _hermes_chat(messages)
    if err:
        return {"ok": False, "soft_fail": True, "detail": err}
    try:
        with db.get_db_tx() as conn:
            _append_audit(conn, 0, "hermes_analyze", "调用完成（结果见副驾会话）",
                          ref_id="hermes", who=auth_user_name(request))
    except Exception:
        pass
    return {"ok": True, "analysis": analysis}


# ================= P16 商业化与生态 =================

# ---------- P16-8 配方市场：已下线（2026-09-14） ----------
# 原 GET /recipe-market、POST /recipe-market、POST /recipe-market/adopt 三个端点已删除：
# 前端「配方市场」按钮/面板随 P0-2「最小诚实化」下线（Forecast.vue:5148），全仓已无调用方
# （前后端双向 grep 均 0 命中）。保留墓碑注释以免日后被重新发明。
# 存量配置键 recipe_market 仍留在 forecast_config 表里，不再读写，不做数据迁移。
# 注意：本段下方的 recipe_templates（:432/:448）是「建议算法」面板在用的，与市场无关，勿连带删。


# ---------- P16-9 数据健康分（每 SKU 评分） ----------
@router.get("/data-health")
async def data_health(request: Request):
    """每 SKU 数据质量评分（批号/到期/价格/主档完整性）。返回明细 + 平均分。"""
    _auth(request)
    with db.get_db_tx() as conn:
        prods = _rows(conn, "SELECT id, name, barcode, spec, safety_stock, expiry_days, sale_price, purchase_price, dist_price FROM products")
        inv = _rows(conn, "SELECT product_id, COALESCE(MAX(batch_no),'') AS batch, COALESCE(MAX(expiry_date),'') AS exp FROM inventory GROUP BY product_id")
        inv_map = {r["product_id"]: r for r in inv}
        items = []
        for p in prods:
            miss = []
            score = 100
            if not p.get("barcode"): miss.append("条码"); score -= 12
            if not p.get("spec"): miss.append("规格"); score -= 10
            if not (p.get("safety_stock") and p["safety_stock"] > 0): miss.append("安全库存"); score -= 15
            if not (p.get("expiry_days") and p["expiry_days"] > 0): miss.append("保质期"); score -= 15
            if not (p.get("sale_price") and p["sale_price"] > 0): miss.append("售价"); score -= 12
            im = inv_map.get(p["id"]) or {}
            if not im.get("batch"): miss.append("批号"); score -= 12
            if not (im.get("exp") and im["exp"] not in ("", "0000-00-00", "1970-01-01")): miss.append("到期日"); score -= 12
            score = max(0, score)
            items.append({"product_id": p["id"], "name": p["name"], "score": score, "missing": miss})
        avg = round(sum(x["score"] for x in items) / len(items)) if items else None
        items.sort(key=lambda x: x["score"])
        return {"items": items, "avg": avg, "note": f"平均数据健康分 {avg}"}


# ================= 报单提醒控制面板（per-tenant 配置） =================
# 配置存于 forecast_config 表 kind='reminder'（与配方/列方案同一张表，复用 _get/_put）。
# 前端「设置 › 报单提醒」面板读写这两个端点；调度器 scheduler._run_forecast_reminder 读取它。
# 安全：阈值/时间一律服务端归一化校验，前端传脏值也不会破坏调度逻辑（绝不静默改写业务数据）。
REMINDER_DEFAULT = {
    "enabled": True,
    "lead_hours": 3,
    "final_hours": 1,
    "deadline_time": "18:00",
    "per_sales": True,
    # 🔴 v305（2026-09-28）：`wecom` 默认值从 `False` 改成 **`True`**。
    #   理由（有实测支撑，不是猜）：企微是这个项目**唯一真正接通**的提醒渠道 ——
    #   2026-09-28 在服务沙箱里实测到租户 Hermes 的凭据是好的
    #   （`enabled_channels(1) == ['wecom']`，并拿到投递回执 `message_id: aibot_send_msg-…`），
    #   而**全局** `WECOM_WEBHOOK_URL` **从未配置过** ⇒ 默认关闭等于"提醒功能默认不可达"。
    #   ⚠️ 安全性由 `_push_tenant_channels` 保证（v352 起）：演示 / 只读租户**一律不外发**；
    #      多租户下**禁止回落全局 webhook**（全局渠道无租户身份，会串台）⇒ 默认开启
    #      **不会**对未接入的租户产生噪音、报错或串台（详见其 docstring）。
    "channels": {"inapp": True, "wecom": True},
    "quiet": {"start": "22:00", "end": "08:00"},
    # 🔴 v305（2026-09-28）用户拍板：`summary`「截止后汇总给主管/老板」**保留开关但默认关闭**。
    #   他对我提的「关单后通知」明确说「不做」；而这个节点同样属于"关单后通知"。
    #   做成"默认关"而不是"删掉面板项"：删了以后想用还得改代码，留着则勾一下就生效 ——
    #   前提是它**真的会生效**（见下方 `_normalize_reminder` 与 `scheduler._run_forecast_reminder`），
    #   否则就成了他最讨厌的那类「假开关」。
    "nodes": {"new_period": True, "lead": True, "final": True, "summary": False},
}


def _normalize_reminder(d):
    import re
    out = dict(REMINDER_DEFAULT)
    if not isinstance(d, dict):
        return out
    try:
        out["enabled"] = bool(d.get("enabled", True))
    except Exception:
        pass
    try:
        lh = int(d.get("lead_hours", 3))
        out["lead_hours"] = lh if 1 <= lh <= 48 else 3
    except Exception:
        pass
    try:
        fh = int(d.get("final_hours", 1))
        out["final_hours"] = fh if 1 <= fh <= 24 else 1
    except Exception:
        pass
    if out["final_hours"] >= out["lead_hours"]:
        out["final_hours"] = max(1, out["lead_hours"] - 1)
    dt = str(d.get("deadline_time", "18:00") or "18:00").strip()
    if re.match(r"^([01]\d|2[0-3]):[0-5]\d$", dt):
        out["deadline_time"] = dt
    ch = d.get("channels") or {}
    # v305：`wecom` 的默认值同样是 True（与上方 `REMINDER_DEFAULT` 一致）——
    #   两处不一致会造成「不传这个键」与「传 false」行为不同，是最难查的一类暗坑。
    out["channels"] = {"inapp": bool(ch.get("inapp", True)), "wecom": bool(ch.get("wecom", True))}
    q = d.get("quiet") or {}
    qs = str(q.get("start", "22:00") or "22:00").strip()
    qe = str(q.get("end", "08:00") or "08:00").strip()
    hm = r"^([01]\d|2[0-3]):[0-5]\d$"
    out["quiet"] = {"start": qs if re.match(hm, qs) else "22:00",
                    "end": qe if re.match(hm, qe) else "08:00"}
    nd = d.get("nodes") or {}
    # 🔴 v305：每个节点的默认值**逐个给**，不再一律 True —— `summary` 的默认是 **False**
    #   （见 `REMINDER_DEFAULT` 上方注释：用户明确"关单后通知不做"）。
    #   ⚠️ 这里必须与 `REMINDER_DEFAULT["nodes"]` 保持一致，否则 `PUT` 归一化的结果
    #      会与 `GET` 的默认值不同 —— 就成了「不传这个键时行为跟传的不一样」的暗坑。
    _NODE_DFLT = {"new_period": True, "lead": True, "final": True, "summary": False}
    out["nodes"] = {k: bool(nd.get(k, _d)) for k, _d in _NODE_DFLT.items()}
    # 🔴 v305（2026-09-28）：`per_sales` **此前根本没被读过** —— `out = dict(REMINDER_DEFAULT)`
    #   会把默认 True 带出来，但用户传的 false 被**静默丢弃**（面板上那个开关是个**假开关**：
    #   勾掉它、保存、刷新，它又回到勾上）。这正是用户选 B/C 方案时要消灭的那类「配了不生效」。
    #   `bool(...)` 包一层：前端可能传 0/1/"true" 等形态，归一到真正的布尔。
    try:
        out["per_sales"] = bool(d.get("per_sales", True))
    except Exception:
        pass
    return out


@router.get("/reminder-config")
async def get_reminder_config(request: Request):
    """读报单提醒配置（无配置返回默认值，前端据此初始化面板）。"""
    _auth(request)
    with db.get_db_tx() as conn:
        raw = _get(conn, "reminder")
    return {"ok": True, "config": _normalize_reminder(raw)}


@router.put("/reminder-config")
async def put_reminder_config(request: Request):
    """写报单提醒配置。任何字段都经 _normalize_reminder 归一化，非法值回落默认，不抛 500。"""
    u = _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    cfg = _normalize_reminder(d)
    with db.get_db_tx() as conn:
        _put(conn, "reminder", cfg)
    # 审计（fail-closed）
    try:
        who = (u.get("username") or u.get("name") or u.get("id")) if isinstance(u, dict) else str(u)
        with db.get_db_tx() as conn:
            log = _get(conn, "reminder_audit") or []
            log.append({"at": datetime.now().isoformat(), "by": who, "config": cfg})
            _put(conn, "reminder_audit", log[-50:])
    except Exception:
        pass
    return {"ok": True, "config": cfg}


# ================= P16-10 移动端录单（Web 侧闭环；小程序工程另立） =================
# 复用既有 POST /api/forecast/orders（submitOrder）与审批状态机（submission），
# 前端在 P13-9 面板内提供简化录单表单，实现「录单→审批」Web 侧闭环。
