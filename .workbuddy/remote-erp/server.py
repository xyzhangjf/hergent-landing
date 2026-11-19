"""
Hergent ERP Server v2 — 参考舟谱进销存
"""

import os, re, json, hashlib, uuid, urllib.request, urllib.parse, http.cookiejar, logging, subprocess
from datetime import datetime
from contextvars import ContextVar
from fastapi import FastAPI, Request, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
import uvicorn
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import erp_db as db
import perm_guard   # v475：角色权限的删除守卫 + 变更审计（独立模块，勿并回 erp_db）
from erp_db import execute_advice, undo_advice, get_trust_level, set_trust_level
from http_json import json_body as _json_body
from core import _hpw, _init_users, _master_db, _get_user, _auth, _check_perm, _auth_perm, _admin, _extract_token, register_exception_handler, error_envelope, _doc_owner_ok, _platform_admin, is_platform_admin_user, MODULE_LABEL

# Structured logging
_request_id_var = ContextVar('request_id', default='-')
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] [%(request_id)s] %(name)s: %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S',
)
_logger = logging.getLogger("hergent")
# Inject request_id into log records
_old_factory = logging.getLogRecordFactory()
def _record_factory(*args, **kwargs):
    record = _old_factory(*args, **kwargs)
    record.request_id = _request_id_var.get() if hasattr(_request_id_var, 'get') else '-'
    return record
logging.setLogRecordFactory(_record_factory)

PORT = int(os.environ.get("ERP_PORT", "8700"))
SECRET = os.environ.get("ERP_SECRET")
if not SECRET:
    raise RuntimeError("ERP_SECRET environment variable is required")
STATIC = os.path.join(os.path.dirname(__file__), "static")

ENV = os.environ.get("ENV", "development")
app = FastAPI(title="Hergent ERP", version="0.2.0",
              docs_url=None if ENV == "production" else "/docs",
              redoc_url=None if ENV == "production" else "/redoc")

# === Tenant Context Middleware ===
# v88: 非公开路径要求租户上下文；公开路径用 master DB。
# G2 (2026-07-25): 反向默认 deny —— 任何 /api/ 业务路径若不在白名单内，一律要求租户上下文，
# 杜绝新增业务路由静默落到主库形成跨租户通道。未知 /api 路径 → 403。
# master-only：读写 erp.db 全局表（users/role_permissions/permissions/config/sessions 等），绝不能切租户库。
_TENANT_MASTER_PREFIXES = (
    # 🔴 2026-09-19 P0：`/api/role-permissions` **已从此处移除**。它原先挂在这里 ⇒
    # `set_tenant_context(None)` ⇒ 角色权限的读写全落主库，全平台共用一份
    # （实测：同一令牌带 X-Tenant-Id 1/9/10 打 GET，三次返回逐字相同）。
    # 权限表本来就是每租户一份（v110 迁移已在各租户库建表并灌数据），故移出主库前缀，
    # 让它与其它业务接口一样按租户上下文读写。`/api/permissions`（模块清单，只读静态表）保留。
    "/api/users", "/api/permissions",
    "/api/force-logout", "/api/config", "/api/monitor",
)
_TENANT_REQUIRED_PREFIXES = (
    "/api/accounting-periods", "/api/ai", "/api/ai-audit-log", "/api/ai-mode", "/api/ai-query", "/api/ai-rollback",
    "/api/alerts", "/api/attachments", "/api/backup", "/api/bank-accounts", "/api/bank-auto-match", "/api/bank-statements",
    "/api/bank-transactions", "/api/batch", "/api/batch-trace", "/api/bi", "/api/bin-locations", "/api/brands",
    "/api/catalog-health", "/api/chat", "/api/contacts", "/api/correct", "/api/currencies", "/api/customer-hierarchy",
    "/api/customers", "/api/dami", "/api/dashboard", "/api/dashboard-prefs", "/api/day-close", "/api/demand-plans",
    "/api/dimension-tags", "/api/display-checks", "/api/display-fees", "/api/drill", "/api/duplicates", "/api/einvoice",
    "/api/einvoices", "/api/employees", "/api/exchange-orders", "/api/exchange-rates", "/api/expense-categories", "/api/export",
    "/api/fefo", "/api/field-changes", "/api/fixed-assets", "/api/forecast", "/api/freebie-orders", "/api/import",
    "/api/income-categories", "/api/inventory", "/api/invoices", "/api/last-prices", "/api/last-purchase-prices", "/api/last-sale-prices",
    "/api/merge", "/api/merge-contacts", "/api/merge-products", "/api/message-templates", "/api/messages", "/api/near-expiry", "/api/notification-channels",
    "/api/notify", "/api/ocr", "/api/option-types", "/api/order-templates", "/api/period-close", "/api/price-change",
    "/api/price-change-requests", "/api/price-history", "/api/price-lists", "/api/pricing", "/api/pricing-settings", "/api/procurement",
    "/api/product-attributes", "/api/product-categories", "/api/product-templates", "/api/products", "/api/profit-report", "/api/purchase-requisitions",
    "/api/purchase-returns", "/api/qc-records", "/api/rebate-contracts", "/api/rebate-summary",     "/api/ref-data", "/api/related-products", "/api/report-mappings",
    "/api/reports", "/api/salary-bank-file", "/api/salary-batch-calculate", "/api/salary-details", "/api/salary-save", "/api/salary-slip",
    "/api/salary-summary", "/api/sale-orders", "/api/sales-contracts", "/api/sales-targets", "/api/temp-logs", "/api/variants",
    "/api/visit-plans", "/api/visits", "/api/wastage", "/api/{full_path:path}",
)
_TENANT_PUBLIC_PREFIXES = ("/api/auth", "/api/tenants", "/api/api-tokens",
    # 🔴 v495：内部通道不按请求解析租户 —— 它直连主库签发令牌，租户由后续那次
    #    「带令牌的真实请求」解析。放进租户豁免前缀，避免中间件在这里做无意义的租户判定。
    "/api/internal",
    "/api/system", "/api/health", "/api/bot", "/api/webhook", "/api/portal",
    "/api/feature-flags", "/api/csp-report", "/api/v1", "/metrics", "/api/versions")


@app.middleware("http")
async def tenant_middleware(request: Request, call_next):
    path = request.url.path
    # API versioning
    if path.startswith("/api/v1/"):
        request.scope["path"] = "/api" + path[7:]
        path = request.scope["path"]

    is_api = path.startswith("/api/")
    is_master = path.startswith(_TENANT_MASTER_PREFIXES) or path.startswith(_TENANT_PUBLIC_PREFIXES)
    is_public_asset = not is_api  # 静态资源/首页等

    if is_master or is_public_asset:
        # 主库（全局表）或静态资源 —— 不设租户上下文
        db.set_tenant_context(None)
        response = await call_next(request)
        return response

    # G2 (2026-07-25): 所有 /api/ 业务路由默认要求租户上下文（fail-closed）
    tenant_id = request.headers.get("X-Tenant-Id") or request.cookies.get("hergent_tenant")
    if not tenant_id:
        tenant_id = request.query_params.get("tenant_id")
    if tenant_id is not None:
        # 提前校验格式（无论是否登录都拒绝非法 tenant id）
        try:
            tid = int(tenant_id)
        except (ValueError, TypeError):
            return JSONResponse(error_envelope(400, "无效的租户ID", "TENANT_INVALID"), status_code=400)
        user = _get_user(request)
        if user and not db.check_user_tenant(user["id"], tid):
            return JSONResponse(error_envelope(403, "无权访问该租户", "TENANT_FORBIDDEN"), status_code=403)
        db.set_tenant_context(tid)
        response = await call_next(request)
        return response
    # 未带 tenant id
    token = _extract_token(request)
    if not token:
        # 未登录：放行给认证中间件返回 401（不在此 403，避免打断登录页预取）
        db.set_tenant_context(None)
        response = await call_next(request)
        return response
    user = _get_user(request)
    if user:
        user_tenants = db.get_user_tenants(user["id"])
        if user_tenants and len(user_tenants) > 0:
            tid = user_tenants[0]  # get_user_tenants returns a list of tenant_id ints
            if tid > 0:
                db.set_tenant_context(tid)
                response = await call_next(request)
                return response
    return JSONResponse(error_envelope(403, "缺少租户上下文。请在请求头中设置 X-Tenant-Id 或登录后刷新页面。", "TENANT_REQUIRED"), status_code=403)

CORS_ORIGINS = os.environ.get("CORS_ORIGINS", "http://localhost:8700,http://127.0.0.1:8700,http://localhost:5173").split(",")
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

# Rate limiting middleware (graceful fallback if slowapi not installed)
try:
    from slowapi import Limiter
    from slowapi.util import get_remote_address
    from slowapi.middleware import SlowAPIMiddleware
    from slowapi.errors import RateLimitExceeded
    limiter = Limiter(key_func=get_remote_address, default_limits=["300/minute"])
    app.state.limiter = limiter
    app.add_middleware(SlowAPIMiddleware)
    @app.exception_handler(RateLimitExceeded)
    async def rate_limit_handler(request: Request, exc):
        return JSONResponse(error_envelope(429, "请求过于频繁，请稍后再试", "RATE_LIMITED"), status_code=429)
    print("[RateLimit] Enabled: 300 req/min default", flush=True)
except ImportError:
    print("[RateLimit] slowapi not installed — rate limiting disabled", flush=True)

# === Legacy Error Envelope Normalization (P1: 统一错误信封, 2026-08-22) ===
# 历史路由有 ~103 处直接 `return {"error": ...}`（缺 success/error_code/detail/message，
# 前端 api() 读 detail||message 会退化成"请求失败 (status)"）。不逐个改 103 处易碎站点，
# 只在一处中间件把这类 4xx/5xx JSON 响应归一化为统一信封（error_envelope 已带 detail/message）。
# 兼容 Starlette 1.x：call_next 返回 _StreamingResponse（无 response.body），需消费
# body_iterator 后重建；非改写路径同样重建原字节，避免消费后返回空 body。
@app.middleware("http")
async def error_envelope_normalize_middleware(request: Request, call_next):
    response = await call_next(request)
    if response.status_code < 400:
        return response
    if "application/json" not in response.headers.get("content-type", ""):
        return response
    try:
        from starlette.concurrency import iterate_in_threadpool
        raw = b"".join([c async for c in response.body_iterator])
    except Exception:
        return response
    try:
        body = json.loads(raw)
    except Exception:
        body = None
    rewrite = (isinstance(body, dict) and "success" not in body and "error_code" not in body
               and isinstance(body.get("error"), str) and body.get("error"))
    if rewrite:
        new_bytes = json.dumps(error_envelope(response.status_code, body["error"], "LEGACY_ERROR"),
                               ensure_ascii=False).encode("utf-8")
        response.body_iterator = iterate_in_threadpool([new_bytes])
        response.headers["content-length"] = str(len(new_bytes))
    else:
        response.body_iterator = iterate_in_threadpool([raw])  # 原样恢复
    return response

register_exception_handler(app)

# === Security Headers Middleware ===
CSP_REPORT_URI = os.environ.get("CSP_REPORT_URI", "/api/csp-report")
CSP_DIRECTIVES = "; ".join([
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://cdn.jsdelivr.net",
    "connect-src 'self' https:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    f"report-uri {CSP_REPORT_URI}",
    "report-to csp-endpoint",
])

@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Content-Security-Policy"] = CSP_DIRECTIVES
    response.headers["X-Permitted-Cross-Domain-Policies"] = "none"
    return response

# === Request ID Middleware ===
@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    _request_id_var.set(str(uuid.uuid4())[:8])
    response = await call_next(request)
    response.headers["X-Request-ID"] = _request_id_var.get()
    return response

# === Metrics Middleware (v84: HTTP request counting + latency) ===
@app.middleware("http")
async def metrics_middleware(request: Request, call_next):
    import time as _time
    t0 = _time.perf_counter()
    response = None
    try:
        response = await call_next(request)
        return response
    finally:
        status = response.status_code if response else 500
        duration = _time.perf_counter() - t0
        try:
            from metrics import record_request
            path = request.url.path
            # Truncate path params for metric cardinality
            parts = path.split('/')
            simple_path = '/'.join(p if not p.isdigit() and not (len(p)>30) else '{id}' for p in parts)
            record_request(request.method, simple_path[:80], str(status), duration)
        except Exception as e:
            logging.getLogger("hergent").warning(f"Metrics middleware error: {e}")

# === CSRF Protection Middleware ===
# v88: Fixed — no longer allows state-changing requests without CSRF protection.
# API tokens (api_tokens table) and bot tokens (hrt_ prefix) bypass CSRF.
CSRF_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
# 🔴 v495：`/api/internal` 是服务端到服务端的内部通道（MCP → 后端），不带 Cookie、
#    也不带用户 Bearer 令牌 —— 它靠「回环地址 + 共享密钥 + 目标用户启用状态」自证身份
#    （见 routers/internal_ai.py::_guard）。CSRF 防护的前提是「浏览器带着 Cookie 自动发起」，
#    该场景不存在，故豁免；真正的边界是该模块自己的 `_guard`，务必保留。
CSRF_EXEMPT_PATHS = {"/api/internal", "/api/auth/login", "/api/auth/register", "/api/auth/send-code", "/api/auth/demo-login", "/api/auth/mfa/login", "/api/auth/mfa/setup", "/api/auth/mfa/verify", "/api/auth/forgot-reset", "/metrics", "/api/csp-report", "/api/webhook", "/api/system/today-refresh"}

@app.middleware("http")
async def csrf_middleware(request: Request, call_next):
    if request.method.upper() in CSRF_SAFE_METHODS:
        return await call_next(request)
    # 🔴 v254 安全修复：CSRF 判定必须用**重写后**的真实路径。
    # `tenant_middleware` 会把 `/api/v1/x` 重写成 `/api/x`（落到**同一批端点**），
    # 而本中间件在重写**之前**执行 ⇒ 原来的 `path.startswith("/api/v1/")` 直接放行，
    # 等于给同一批写端点开了一条「绕过 CSRF」的后门（cookie 会话可被跨站伪造）。
    # 这里自行做同样的归一化，再套用豁免清单。Bearer 客户端不受影响（下方照旧豁免）。
    path = request.url.path
    if path.startswith("/api/v1/"):
        path = "/api" + path[7:]
    if path in CSRF_EXEMPT_PATHS or path.startswith("/api/internal/"):
        # 🔴 v495：`/api/internal/` 是**服务端到服务端**的内部通道（Hermes 的 MCP → 本后端），
        #   不带 Cookie、也不带用户 Bearer 令牌，CSRF 的前提（浏览器自动携带 Cookie）不成立。
        #   它真正的边界是 `routers/internal_ai.py::_guard`：回环地址 + 常量时间密钥比对
        #   + 目标用户启用状态，三条缺一即 403。**该守卫不可删。**
        #   ⚠️ 这里必须用前缀匹配：下面那句 `path in CSRF_EXEMPT_PATHS` 是**精确相等**，
        #   只把 "/api/internal" 塞进集合对 `/api/internal/ai/token` 是不生效的（已踩）。
        return await call_next(request)
    # Check if request uses Bearer token auth — bypass CSRF entirely.
    # CSRF only applies to cookie-based auth; Bearer tokens are immune
    # because browsers don't auto-attach them to cross-site requests.
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        return await call_next(request)
    # Require CSRF token header matching cookie for all other state-changing requests
    cookie_token = request.cookies.get("__Host-csrf") or request.cookies.get("csrf_token")
    header_token = request.headers.get("X-CSRF-Token")
    if not cookie_token or not header_token:
        return JSONResponse(error_envelope(403, "CSRF token required for state-changing requests. Please refresh the page.", "CSRF_REQUIRED"), status_code=403)
    if not __import__('hmac').compare_digest(cookie_token, header_token):
        return JSONResponse(error_envelope(403, "CSRF token mismatch", "CSRF_MISMATCH"), status_code=403)
    response = await call_next(request)
    return response

# === Global Authentication Middleware (P0-1: fail-closed) ===
# Require an authenticated user for ALL non-public /api routes.
# Closes the "endpoint forgot to call _auth" fail-open gap. Public paths
# (login, health, webhook, bot, portal, versions, ...) are exempt and remain
# enforced by their own endpoint guards. Mirrors the tenant middleware's
# /api/v1 rewrite so versioned routes are evaluated against the same public set.
@app.middleware("http")
async def auth_required_middleware(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/v1/"):
        path = "/api" + path[7:]
    # 角色头像公开（<img> 无法携带 token，仅 GET，展示资源非敏感）
    if request.method == "GET" and re.match(r"^/api/ai/roles/[^/]+/avatar$", request.url.path):
        return await call_next(request)
    # G2 (2026-07-25): 非法 tenant id 在认证前即拒绝（bad request 优先于 401）
    _tid_raw = request.headers.get("X-Tenant-Id") or request.cookies.get("hergent_tenant") or request.query_params.get("tenant_id")
    if _tid_raw is not None:
        try:
            int(_tid_raw)
        except (ValueError, TypeError):
            from fastapi.responses import JSONResponse
            return JSONResponse(error_envelope(400, "无效的租户ID", "TENANT_INVALID"), status_code=400)
    # Skip non-API routes and explicitly public API paths
    if not path.startswith("/api/") or any(path.startswith(p) for p in _PUBLIC_PATHS):
        return await call_next(request)
    # Fail-closed: no valid user -> 401 (never silently allow anonymous access)
    user = _get_user(request)
    if not user:
        from fastapi.responses import JSONResponse
        return JSONResponse(
            {"ok": False, "success": False, "data": None,
             "detail": "未认证：请先登录", "message": "未认证：请先登录",
             "error": "未认证：请先登录", "code": 401, "error_code": "UNAUTHENTICATED"},
            status_code=401,
        )
    request.state.user = user
    return await call_next(request)


# === RBAC Middleware (v74) ===
# ============================================================
# 🔴 P1 (2026-09-19)：`payroll` 窄模块
#    「薪酬 / 工资」这一族路径原先全部映射到 `hr`，而 `hr` 还包含 `/api/employees`
#    （`SELECT *` 出身份证号 + 开户行 + 银行账号 + 社保基数 + 底薪）。于是「让会计能算工资」
#    在权限上**无法表达** —— 给 `hr` 就等于把全公司实名与银行信息一起交出去，不给就什么都干不了。
#    现在拆开：算工资相关 → `payroll`（可单独授权给会计）；`/api/employees` 与
#    `/api/salary-bank-file` **留在 `hr`**。
#    - `/api/salary-bank-file` 刻意留在 `hr`：它是**真正拿去发钱**的凭据文件，
#      内容是 `账号|姓名|金额`（`erp_db.export_salary_bank_file`）⇒ 属实名与资金层（L3），
#      会计可以不看（2026-09-19 用户确认）。
#    - 注意 key 的**顺序即优先级**（首个 startswith 命中即停）：`/api/payroll-workflow`
#      必须排在 `/api/payroll` 之前，否则会被 `/api/payroll` 先吃掉（两者都映射 payroll，
#      当前无害，但顺序语义必须保持正确，避免日后给其中一个换模块时静默失效）。
# ============================================================
_PATH_MODULE_MAP = {
    # v380（2026-10-06）：进销存 —— 老板自研新能力，独立模块 `inventory`。
    #   🔴 为什么用 `/api/psi`（= Purchase-Sale-Inventory，进销存）而不是 `/api/inventory`：
    #      `/api/inventory` 已被**旧仓储域**占用并归 `stock`（见下一行），本能力与它无关；
    #      复用会同时被 `stock` 吞并（本表「首个 startswith 命中即停」），且语义混淆。
    #   默认只给 boss（`_DEFAULT_PERMS`），其余角色未登记 ⇒ 本前缀一律 403 MODULE_DENIED。
    "/api/psi": "inventory",
    # v848（2026-11-11 P0）：多级可配审批流 `routers/approvals.py`（prefix=/api/approvals，
    #   6 个端点）**从未在本表登记** ⇒ 中间件 fail-closed 恒 403 MODULE_NOT_CONFIGURED。
    #   用户实报：进销存 ›「待我审核」打开提示「权限不足：路径未配置访问模块
    #   （/api/approvals/pending）」、「审批链配置」同报（/api/approvals/flows）；
    #   采购/销售单详情里的 提交审核 / 通过 / 驳回 三个按钮其实也一直是坏的。
    #   🔴 归 `inventory` 而不是 `data`：① 两个页面都挂在 `/inventory` 下，pages.js
    #      `/inventory/flow-config` 与父行均写 `module: 'inventory'`；② 后端 doc_type
    #      只有 purchase / sale / transfer / return 四类进销存单据；③ 归 `data` 会把
    #      审批接口连带开给所有持「档案管理」的角色（销售/司机/分销商），是越权。
    #   ⚠️ 别指望被下面那四条 `/api/approval-*` → `data` 兜住：`approvals` 与
    #      `approval-` 在第 12 个字符就分叉（s ≠ -），两向 startswith 都是 False。
    #      `/api/archive-approvals` 同理（压根不以 /api/approv 开头）。
    #   ✅ 已对本表全部 311 个既有键做正反两向 startswith 核验：新增键既不吞别人，
    #      也不被别人吞 ⇒ 落在本位置安全，既有 311 条裁决结果逐条不变。
    "/api/approvals": "inventory",
    # v469（2026-10-11）：资金管理 —— `routers/funds.py`（`APIRouter(prefix="/api/funds")`，19 端点）。
    #   🔴 不登记 = **假配置**：护栏硬断言「凡是能勾的模块都有接口映射」直接转红，
    #      且运行时这些接口会被 fail-closed 判成未配置（403）⇒「入口看得见、取数 403」。
    #   ✅ 已对本表全部 307 个既有前缀做**正反两向 startswith** 静态核验：
    #      `/api/funds` 既不嵌套别人、也不被任何人吞并 ⇒ 落在本表任何位置都安全。
    "/api/funds": "funds",
    "/api/dashboard": "dashboard", "/api/products": "data", "/api/contacts": "data",
    # v983（2026-11-20 S2）：基础字典维护（routers/dicts.py，prefix=/api）。
    #   归 `data` —— 它就是「档案管理」下的一个页签，与商品/客户档案同模块。
    #   ⚠️ 与 `/api/dicts` 无嵌套冲突：全表没有别的 /api/dict* 前缀。
    "/api/dicts": "data",
    # v983（2026-11-20 S3）：期初建账（`/api/opening/overview|entries|check|lock|unlock`）。
    #   🔴 **键必须带末尾斜杠**：写成 `/api/opening` 会把 `/api/opening-balances`
    #      （旧端点，归 accounts）一起吞成 data ⇒ 会计角色原本能用、改完变 403。
    #   带斜杠后两者在第 12 个字符分叉（`/` ≠ `-`），互不影响。
    "/api/opening/": "data",
    # v983（2026-11-20 S5）：自定义字段的值 + 字段元数据目录。
    #   `/api/custom-fields`（定义读写）早就在表里归 data（第 622 行），这里补两个新前缀。
    "/api/custom-field-values": "data",
    "/api/fields": "data",
    # v980：客户敏感字段变更审批。归 `data` —— 与客户档案同域（能改档案的人才该看到
    #   「我提交的额度申请批了没」）。⚠️ 端点内部再分权：列表非 admin 只看自己提的，
    #   通过/驳回走 `_admin`（见 routers/contact_approval.py）。
    #   ⚠️ 与 `/api/contacts` 无嵌套：第 12 个字符分叉（`-` ≠ `s`）。
    "/api/contact-approvals": "data",
    # v980（2026-11-19）：**同一颗地雷第 5 次** —— `routers/commitments.py`（v303
    #   上线的「厂家承诺台账」，前端挂在 `Rebate.vue` 的页签里、`modules.js` 有 7 处调用）
    #   从未登记 ⇒ 恒 403 MODULE_NOT_CONFIGURED。实测 2026-11-19：
    #   `GET /api/commitments` = 403「路径未配置访问模块」。
    #   归 `sales`：前端 `/rebate` 页的 module 就是 `sales`，承诺是业务员在外口头答应的事，
    #   看得到页面的人就该能登记/兑现它 —— 归 `data` 会把「有档案权限就能改承诺」放给司机/分销商。
    "/api/commitments": "sales",
    "/api/inventory": "stock", "/api/sale-orders": "sales", "/api/purchase-orders": "buying",
    # v465c（2026-10-11 仓配管理 P0）：补 `/api/expiry` → `stock` 映射。
    #   🔴 这是一处**历史遗留的静默 403**：`routers/inventory.py` 的临期预警端点
    #      `GET /api/expiry/forecast`（本模块 router prefix = `/api`）**从未在本表登记** ⇒
    #      带 token 实测恒为 403 MODULE_NOT_CONFIGURED（旧前端「临期预警表」因此其实是坏的）。
    #   本表语义是「首个 startswith 命中即停」，`/api/expiry` 与既有前缀无嵌套关系
    #      （`/api/inventory` ≠ 前缀，`expiry` 也不嵌套任何更短前缀）⇒ 可安全新增。
    #   归 `stock` 与 `/api/inventory` 同域 ⇒ 只见效于已持 `stock` 的角色，零权限数据变更。
    "/api/expiry": "stock",
    # v465e（2026-10-11 仓配管理 P1）：两处补充，**都是同一颗地雷的后续**。
    #   ① `/api/inbound` → `stock`：`routers/inbound.py`（prefix=`/api/inbound`，5 个端点：
    #      列表/详情/建单/收货/取消）**从来没在本表登记** ⇒ 带 token 实测恒 403
    #      「路径未配置访问模块」。旧前端「仓配管理 › 入库单」因此其实一直是坏的；
    #      新前端 P1 要落这页，必须先补这条 —— 否则是「入口看得见、取数 403」的假入口。
    #      ⚠️ 别指望被既有前缀兜住：`/api/inbound` 与 `/api/inventory`（索引 8：`b`≠`v`）、
    #         `/api/invoices`（同为索引 8：`b`≠`v`）**在第 8 个字符就分叉** ⇒ 不登记必 403。
    #   ② `/api/wh` → `stock`：v465e 新增的出库单 / 其它出入库单（`routers/wh.py`）。
    #      与本模块其余能力同域（都是仓管岗）⇒ 零权限数据变更。
    #   🔴 两条前缀的嵌套关系已**静态核验**（对本表全部 310 个键做正反两向 startswith）：
    #      双向均为空 ⇒ 落在本表任何位置都安全。
    #      （顺带记一笔：`/api/webhooks` 看上去像 `/api/wh` 的嵌套，其实**不是** ——
    #        `webhooks` 第 7 个字符是 `e`、`wh` 是 `h`，索引 6 即分叉。目测会误判，须实测。）
    "/api/inbound": "stock",
    "/api/wh": "stock",
    # v349（2026-09-30）：`/api/loss/accounting` 从 `stock` 拆出，归新窄模块 `loss`。
    #   🔴 **必须排在 `/api/loss` 之前** —— `_check_perm` 的命中语义是
    #      「遍历 `_PATH_MODULE_MAP`，**首个 `path.startswith(prefix)` 即停**」；
    #      `/api/loss/accounting/trend` 同时匹配 `/api/loss` 与 `/api/loss/accounting`，
    #      谁在前谁说了算 ⇒ 写反了拆模块就**完全不生效**（且零报错，属静默失效）。
    #      这一条与 v347 把 `/api/forecast-audit` 排在 `/api/forecast` 之前是同一配方。
    #   ✅ 边界是干净的：`routers/loss_accounting.py` 的 prefix 就是 `/api/loss/accounting`，
    #      `routers/loss_workflow.py` 的 prefix 是 `/api/loss`（不含 `/accounting` 子路由）
    #      ⇒ 两者互不吞并：工作流接口仍归 `stock`，核算接口归 `loss`。
    "/api/loss/accounting": "loss",
    "/api/loss": "stock",
    "/api/payroll-workflow": "payroll",
    "/api/workflows": "data",
    "/api/chat-attachment": "chat",
    "/api/ai/skills": "chat",
    "/api/forecast-submissions": "data",
    # v264（2026-09-24）商品目标管理。🔴 **必须显式登记**，别指望被 `/api/products` 兜住：
    #   本映射用 `path.startswith(prefix)` 匹配，而 `"/api/product-targets".startswith("/api/products")`
    #   = **False**（`product-t` ≠ `products`）⇒ 不登记就是 fail-closed 403 MODULE_NOT_CONFIGURED，
    #   且前端只会显示「无权限」，看不出是路径匹配问题。
    #   归 `data` 与 `/api/forecast-submissions` 同域 ⇒ 既有角色权限已覆盖，**零权限数据变更**。
    "/api/product-targets": "data",
    "/api/collections": "accounts",
    # ④ 仓配闭环 W1（2026-10-29）：`routers/picking.py` 的 prefix 是 `/api/picking`，
    #   但本表此前只有一条**悬空**的 `/api/pick-waves` → stock（没有任何 router 用它）⇒
    #   `/api/picking/*` 实际未映射、带 token 实测恒 403 MODULE_NOT_CONFIGURED。
    #   补上真正命中的前缀。次序：与 `/api/pick-waves` 互不嵌套（第 11 字符 `i`≠`-`），
    #   落哪都安全；保留旧键无害（仅指向一个不存在的 router 前缀）。
    "/api/picking": "stock",
    "/api/pick-waves": "stock",
    "/api/payments": "accounts", "/api/receivables": "accounts", "/api/prepayments": "accounts",
    "/api/expense": "accounts", "/api/writeoffs": "accounts", "/api/settlements": "accounts",
    # ③ 往来账本 / 逐笔核销取数（与 receivables/writeoffs 同域 ⇒ 归 accounts）。
    # 🔴 不登记 = fail-closed 403（MODULE_NOT_CONFIGURED）：前端「往来核销」页进得去、取数全 403。
    #   路径无歧义：`/api/party-ledger` 不被 `/api/params`（`party-l`≠`params`）等任何更早前缀遮蔽；
    #   `/api/unreconciled` 不被 `/api/ui`（第 7 字符 `n`≠`i`）遮蔽 ⇒ 落此处安全。
    "/api/party-ledger": "accounts",
    "/api/unreconciled": "accounts",
    "/api/reports": "reports", "/api/audit": "reports", "/api/search": "data",
    "/api/users": "data", "/api/funnel": "crm", "/api/visits": "crm",
    "/api/quotations": "sales", "/api/return-orders": "sales",
    "/api/projects": "projects", "/api/project-tasks": "projects",
    "/api/goals": "goals", "/api/tasks": "tasks",
    # 考勤 / 请假属 HR 域（留下）；`/api/salaries` 是 legacy 的**月工资记录**表
    # （`erp_db.salary_create` / `get_salaries`，只有金额、无实名与银行字段）⇒ 归 payroll 层。
    "/api/attendance": "hr", "/api/leave": "hr", "/api/salaries": "payroll",
    "/api/chat": "chat", "/api/ai": "chat", "/api/correct": "chat",
    "/api/bank": "accounts", "/api/coa": "accounts", "/api/journal": "accounts",
    "/api/trial-balance": "accounts", "/api/cost-centers": "accounts",
    "/api/ocr": "data", "/api/stock-take": "stock", "/api/transfer": "stock",
    "/api/delivery": "sales",
    "/api/upload": "sales", "/api/uploads": "sales",  # v107.74: 访销订单附件真实上传/下载
    "/api/webhooks": "hr",
    # v86: IFRS 15 revenue recognition
    "/api/revenue-contracts": "accounts",
    "/api/performance-obligations": "accounts",
    "/api/obligations": "accounts",
    "/api/ifrs15-summary": "accounts",
    "/api/wms": "stock",
    "/api/assembly": "stock",
    "/api/stock-freezes": "stock",
    "/api/cost-anomaly": "stock",
    # v332（2026-09-29）：**从 `stock` 拆到独立窄模块 `forecast-audit`**。拆法见 `core._ALL_MODULES`
    #   上方整段。🔴 两个必须一起记住的点：
    #     ① 不拆的后果是**两头都错**：持有 `stock` 的司机/导购/销售能调 `/audit-period/adopt`
    #        **把报单定稿**（过授权），而主管没有 `stock` ⇒ 看得见入口、审核不了（该有的没有）。
    #     ② **顺序陷阱**：本行与 `/api/forecast`（下方，归 `data`）是前缀关系 ——
    #        `/api/forecast-audit`.startswith(`/api/forecast`) 为真，而本映射表是
    #        **首个命中即停** ⇒ 本行必须在 `/api/forecast` **之前**（现在就是）。
    #        改完的验收判据不是"写没写"，而是**实测解析到哪一个**（见 tools/v332-* 的探针）。
    "/api/forecast-audit": "forecast-audit",
    # v112 R38: rebate 全家族统一归 sales —— 返利由销售达成驱动，与 rebate-contracts / rebate-summary 同域，
    # 避免 Rebate.vue 同页四接口（rules/achievements/contracts/summary）跨两权限域导致部分操作 403。
    "/api/rebate-rules": "sales",
    # v109: 达成数据（与返利目标规则同模块，保证同一批人可管目标也可填达成）
    "/api/rebate-achievements": "sales",
    # v114 (B2-2): 返利申领审核队列（独立于 rebate-contracts 前缀，需显式登记）
    "/api/rebate-claims": "sales",
    # v375（2026-10-04）：结算节奏（核销资料提交日 / 上账日）—— 挂 `Rebate.vue` 页签里，
    #   与 rebate 全家族同归 `sales`。理由同上方 v112 R38：同页多接口跨两权限域会让
    #   部分操作莫名 403（v293 那个"入口进得去、页内取数 403 被静默吞"的老坑）。
    #   ⚠️ 路径无歧义：`/api/rebate-settlement` 不被任何更早前缀遮蔽（rebate 家族
    #   全是 `-rules` / `-achievements` / `-claims` / `-contracts` / `-summary` 这类
    #   具体段，本仓**没有**裸 `/api/rebate` 宽前缀）⇒ 首次 startswith 必命中本条。
    #   🔴 若不登记则 `module is None` ⇒ 中间件 **fail-closed 403**（见 `_check_perm`
    #   上方"unmapped module -> deny by default"）⇒ 新页签"进得去、取数全 403"。
    "/api/rebate-settlement": "sales",
    # v116: 通用租户参数（如全局默认到货周期天数）；sales/boss/supervisor 均可读，写亦归 data 模块
    "/api/params": "data",
    "/api/qc": "stock",
    "/api/rma": "sales",
    "/api/return-reasons": "sales",
    "/api/demand-forecast": "reports",
    "/api/promotion-impact": "reports",
    # v84: financial depth + HR payroll + export
    "/api/period-close": "accounts",
    "/api/accounting-standards": "accounts",
    "/api/coa-mappings": "accounts",
    "/api/tax-jurisdictions": "accounts",
    "/api/tax-report-v2": "accounts",
    "/api/entities": "reports",
    "/api/ic-reconciliation": "reports",
    "/api/ic-inventory-profit": "reports",
    "/api/consolidate": "reports",
    # 🔴 必须排在下面 `/api/payroll` **之前**（首个 startswith 命中即停）：它虽属 payroll 前缀，
    # 但返回的是 `账号|姓名|金额` 的代发文件（同样走 `erp_db.export_salary_bank_file`）
    # ⇒ 与 `/api/salary-bank-file` 同属「实名与资金层」，留在 `hr`。
    # 漏掉这一条，会计拿到 payroll 就能顺带读走全公司银行账号 —— 那会让本次拆分白做。
    "/api/payroll/bank-file": "hr",
    "/api/payroll": "payroll",
    "/api/salary-batch-calculate": "payroll",
    "/api/salary-save": "payroll",
    "/api/salary-summary": "payroll",
    "/api/social-insurance-config": "payroll",
    "/api/reports/export": "reports",
    "/api/saved-filters": "data",
    # v88: New endpoints
    "/api/backup": "hr", "/api/alerts": "cron",
    "/api/bpm": "hr", "/api/feature-flags": "hr",
    "/api/search": "data", "/api/attachments": "data",
    "/api/gl": "accounts", "/api/tax": "accounts",
    "/api/dunning": "accounts", "/api/payment-runs": "accounts",
    "/api/budgeting": "accounts",
    "/api/consignment": "stock", "/api/subcontract": "stock",
    "/api/blanket-pos": "buying",
    # P0-2: complete the RBAC module map so the default-deny (below) never
    # 403s a legitimate route. Previously any unmapped route defaulted to
    # "dashboard" (held by EVERY role) -> effectively open to all authenticated
    # users (privilege escalation). These prefixes cover the remaining business
    # routes; every module chosen is one the owner role (boss) already holds,
    # so P0-2 never locks out the boss, while non-privileged roles are correctly
    # restricted to their domain.
    # --- explicitly-mapped escalation routes (were defaulting to "dashboard") ---
    "/api/assembly": "stock",
    "/api/backorders": "sales",
    "/api/barcode": "stock",
    "/api/document-archive": "accounts",
    "/api/payment-import": "accounts",
    "/api/print": "sales",
    "/api/safety-stock": "stock",
    "/api/salary-send": "payroll",
    "/api/timeline": "sales",
    "/api/voucher-templates": "accounts",
    "/api/active-sessions": "data",
    "/api/addresses": "data",
    "/api/announcements": "data",
    "/api/ap-invoices": "accounts",
    "/api/api-stats": "data",
    "/api/approval-delegates": "data",
    "/api/approval-steps": "data",
    "/api/approval-workflows": "data",
    "/api/archive-approvals": "data",
    "/api/archive-old": "data",
    "/api/archive-relations": "data",
    "/api/asset-change-methods": "accounts",
    "/api/atp": "stock",
    "/api/auto-rules": "data",
    "/api/batch-archive": "data",
    "/api/batch-delete": "data",
    # 🔴 招投标雷达必须排在 `/api/bi` **之前**，这不是排版偏好：
    #   匹配是「首个 `startswith` 命中即停」（见 `_module_for_path` 上方那段中间件），
    #   而 `/api/bid-radar`.startswith("/api/bi") 成立 ⇒ 排在后面就会被 `/api/bi`(reports) 吞掉。
    #   ⚠️ v296 前的真实状况：这条**一直是被吞的死映射** —— `/api/bid-radar` 实际按
    #   `reports` 鉴权，而代码注释与 `pages.js` 都写着"归 data" ⇒ 两边都错。
    #   后果是一个**假入口**：`pages.js` 的 `/bid-radar` 放业务员进（roles 含 sales），
    #   但 sales 没有 `reports` ⇒ 点进去必 403。
    #   🔴 全表审计（v296）：共 13 条键被更早的前缀遮蔽，其中 **12 条遮蔽者与被遮蔽者同模块**
    #   （无害）；跨模块的只有本条与 `/api/pricing-settings`(hr) 被 `/api/pricing`(sales) 吞
    #   —— 后者是既有问题，本轮**未动**（动它等于改 `pricing` 域的鉴权，需单独评估）。
    "/api/bid-radar": "bid",
    "/api/bi": "reports",
    "/api/brands": "data",
    "/api/bundles": "data",
    "/api/check-duplicate": "data",
    "/api/combo-rules": "data",
    "/api/comments": "data",
    "/api/commission-rules": "data",
    "/api/competitor-info": "data",
    "/api/contact-persons": "data",
    "/api/contracts": "sales",
    "/api/credit-schemes": "data",
    "/api/credits": "accounts",
    # v296（2026-09-27）：`/api/cron` 从 `data` **拆出独立模块 `cron`**。
    #   动机：`data` 一条模块管 83 个接口前缀，「档案管理」这个业务名把它包装成一个勾选框，
    #   于是老板给某角色勾「档案管理」时，**一并**放开了定时任务的接口 —— 而老板以为只是给了档案。
    #   拆出后：权限页出现独立的「定时任务」勾选项，档案与定时任务可以分别授予。
    #   🔴 老租户的**等价性**由迁移脚本保证，且判据是「**默认**就持有 `data` 的四个角色」
    #     （boss / sales / staff / supervisor）才补 `cron`/`bid` —— 它们的 `data` 是产品给的，
    #     跟"能不能看定时任务"无关，补上才能保证接口可达性与拆之前逐条一致。
    #     而**老板手工勾出来的** `data`（典型：给会计勾了「档案管理」）**不补** ——
    #     那正是本次拆模块要消除的"连带放开"（勾档案却把定时任务一起给了）。
    #     ⚠️ 拆模块而**不**迁移 = 老租户定时任务**全部 403**（页面进得去、数据拉不到、零报错）。
    "/api/cron": "cron",
    "/api/audit": "data",  # 深挖第五期 ④：审计日志查询（跨租户）
    "/api/admin": "data",  # 深挖第五期 ①：多租户库自动备份（admin only，但 RBAC 走 data 模块）
    "/api/memory": "data",
    "/api/custom-fields": "data",
    "/api/customer-frequent": "sales",
    "/api/customer-prices": "sales",
    "/api/datasources": "data",
    "/api/departments": "data",
    "/api/display-checks": "data",
    "/api/doc-templates": "data",
    "/api/documents": "data",
    "/api/favorites": "data",
    "/api/field-permissions": "data",
    # E2 (2026-07-24)：/api/forecast 由 reports 收口到 data——
    # Forecast.vue 交叉表/准确性面板与小程序预报共用一套业务数据（forecast_submissions），
    # supervisor 默认只有 dashboard+data，卡在 reports 会导致主管进预报页恒 403。
    # v347（2026-09-30）：**从 `data` 拆到独立窄模块 `forecast`**（动机见 core.py
    #   `_ALL_MODULES` 上方整段：库管持 data 却因此看见「预报订货管理」）。
    #   🔴 上面那句"共用一套业务数据"**仍然成立** —— 共用的是 `/api/forecast-submissions/*`，
    #      那条前缀在本表里**另有登记、仍归 `data`**，且排在本行**之前**（本表首个
    #      startswith 命中即停）⇒ 小程序与报单提交链路**完全不受影响**。
    #      （小程序代码全量扫过：只调 `-submissions`，从不调 `/api/forecast/*`。）
    #   🔴 同理 `/api/forecast-audit` 也排在本行之前（v332 已拆，顺序是刻意的）。
    "/api/forecast": "forecast",
    "/api/gdpr": "data",
    "/api/hr": "hr",
    "/api/import": "data",
    "/api/import-template": "data",
    "/api/invoice-auto": "accounts",
    "/api/invoice-scan": "accounts",
    "/api/login-logs": "data",
    "/api/meeting": "data",
    "/api/merge-deliver": "sales",
    "/api/notification-prefs": "data",
    "/api/notifications": "data",
    "/api/numbering-rules": "data",
    "/api/opening-balances": "accounts",
    "/api/payment-terms": "accounts",
    "/api/pick-list": "stock",
    "/api/price-lists": "sales",
    "/api/price-schemes": "sales",
    "/api/product-barcodes": "data",
    "/api/product-categories": "data",
    "/api/product-suppliers": "data",
    "/api/product-variants": "data",
    "/api/promotions": "sales",
    "/api/quick-payment": "accounts",
    "/api/rebate-contracts": "sales",
    "/api/reconciliation": "accounts",
    "/api/rfq": "buying",
    "/api/route-optimizer": "stock",
    "/api/scheduled-reports": "reports",
    "/api/scheduled-tasks": "data",
    "/api/shipping-methods": "stock",
    "/api/signatures": "data",
    "/api/skills": "data",
    "/api/snapshots": "data",
    "/api/statements": "sales",
    "/api/statistical-kpis": "reports",
    "/api/stock-locks": "stock",
    "/api/store-tiers": "data",
    "/api/substitutes": "data",
    "/api/supplier-price-comparison": "data",
    "/api/supplier-prices": "buying",
    "/api/supplier-ratings": "buying",
    "/api/supplier-scorecard": "buying",
    "/api/tags": "data",
    "/api/today": "dashboard",
    "/api/trace-batch": "stock",
    "/api/trade-fair": "crm",
    "/api/unit-archive": "data",
    "/api/unit-conversions": "stock",
    "/api/validation-rules": "data",
    "/api/vehicle-load": "stock",
    "/api/vehicle-return": "stock",
    "/api/vehicle-sales": "stock",
    "/api/vehicle-stock": "stock",
    "/api/vehicles": "stock",
    "/api/visit-route": "crm",
    "/api/visit-routes": "crm",
    "/api/volume-discounts": "sales",
    "/api/warehouses": "stock",
    # v980（2026-11-19）：**第 4 次踩同一颗雷** —— `routers/purchase.py` 的
    #   `GET/POST /api/warehouse-reorder-points`（商品档案 › 主数据子表 › 按仓补货点）
    #   从未登记 ⇒ 中间件 fail-closed，**连 boss 都恒 403 MODULE_NOT_CONFIGURED**。
    #   表现：子表永远空白，且前端 `catch` 吞掉异常 ⇒ 看起来只是「这个商品没配补货点」。
    #   归 `stock`：与 `/api/warehouses`、`/api/unit-conversions` 同域（都是仓库维度），
    #   不扩大任何角色的权限。
    #   ✅ 已对全表做正反两向 startswith 核验：新键既不被别人抢走，也不拦截别人
    #      （`/api/wh` 在第 6 字符分叉：`a`≠`h`；`/api/warehouses` 在第 15 字符分叉：`-`≠`s`）。
    "/api/warehouse-reorder-points": "stock",
    "/api/zhoupu-forms": "data",
    # --- P0-2.1: map the 166 previously-UNMAPPED routes (MODULE_NOT_CONFIGURED=403
    # for everyone incl. boss). Each maps to a module the owner (boss) already
    # holds, so boss is never locked out; pure-admin routes go to "hr" which is
    # held ONLY by boss, keeping them owner-only without touching core.py.
    "/api/accounting-periods": "accounts",
    "/api/accounts": "accounts",
    "/api/batch": "stock",
    "/api/batch-operation": "stock",
    "/api/batch-trace": "stock",
    "/api/catalog-health": "stock",
    "/api/cockpit": "reports",
    "/api/config": "hr",
    # v980：`server.py` 的 `/api/monitor/health`、`/api/monitor/test-alert`（运维探活/告警）
    #   未登记 ⇒ 403。归 `hr`（boss-only）；前端无调用（运维用 curl/探针），但仍要登记，
    #   否则探针永远拿不到真实健康态，只看到 403。
    "/api/monitor": "hr",
    # v980：`routers/openapi.py`（v637 开放API 控制台，自助签发租户 API 令牌）同样未登记。
    #   归 `hr`（＝只有 boss 持有）：这是**凭证签发**入口，签出去的令牌能直读本租户数据，
    #   属 admin-only。⚠️ 别归 `data`：档案权限的角色一大片，等于把「自己给自己发令牌」开出去。
    "/api/openapi": "hr",
    "/api/cost-adjustments": "accounts",
    "/api/credit": "accounts",
    "/api/currencies": "accounts",
    "/api/customer-hierarchy": "accounts",
    "/api/customer-reconciliations": "accounts",
    "/api/customers": "crm",
    "/api/dami": "hr",
    "/api/day-close": "accounts",
    "/api/demand-plans": "buying",
    "/api/dimension-tags": "hr",
    "/api/display-fees": "accounts",
    "/api/drill": "reports",
    "/api/duplicates": "data",
    "/api/einvoice": "accounts",
    "/api/einvoices": "accounts",
    "/api/employee-settle-details": "hr",
    "/api/employee-settlements": "hr",
    "/api/employees": "hr",
    "/api/exchange-orders": "sales",
    "/api/exchange-rates": "accounts",
    "/api/export": "data",
    "/api/fefo": "stock",
    "/api/field-changes": "hr",
    "/api/fixed-assets": "accounts",
    "/api/force-logout": "hr",
    "/api/freebie-orders": "sales",
    "/api/fund-adjustments": "accounts",
    "/api/fund-transfers": "accounts",
    "/api/income-categories": "accounts",
    "/api/income-orders": "accounts",
    "/api/invoices": "accounts",
    "/api/last-prices": "data",
    "/api/last-purchase-prices": "buying",
    "/api/last-sale-prices": "sales",
    "/api/merge": "data",
    "/api/merge-contacts": "data",
    "/api/merge-products": "data",
    "/api/message-templates": "hr",
    # v166 通知中心：映射到 dashboard —— 它是 8 个角色**唯一共同拥有**的模块
    # （admin/boss/accountant/sales/guide/driver/staff/supervisor）；落到 data 会让
    # guide/driver/accountant 因未登记而 fail-closed 403。
    "/api/messages": "messages",
    "/api/near-expiry": "stock",
    "/api/notification-channels": "hr",
    "/api/notify": "hr",
    "/api/option-types": "hr",
    "/api/order-templates": "sales",
    "/api/other-payables": "accounts",
    "/api/other-receivables": "accounts",
    "/api/payment-orders": "accounts",
    "/api/permissions": "hr",
    "/api/prepay-refunds": "accounts",
    "/api/price-change": "buying",
    "/api/price-change-requests": "buying",
    "/api/price-history": "sales",
    "/api/pricing": "sales",
    "/api/pricing-settings": "hr",
    # v159: 价格渠道字典 / 商品×渠道矩阵。前缀匹配，与 /api/price-change 无冲突
    # （"price-channels"[0:17] = "price-channe" ≠ "price-change"）。
    "/api/price-channels": "data",
    "/api/procurement": "buying",
    "/api/product-attributes": "data",
    "/api/product-templates": "data",
    "/api/profit-report": "reports",
    "/api/purchase-requisitions": "buying",
    "/api/purchase-return-settlements": "buying",
    "/api/purchase-returns": "buying",
    "/api/purchase-settlements": "buying",
    "/api/rebate-summary": "sales",
    "/api/review": "buying",  # v104 审核中心 (A2) — AI 建议待人工批准, buying 模块权限
    "/api/ref-data": "hr",
    "/api/related-products": "data",
    "/api/return-settlements": "sales",
    "/api/role-permissions": "hr",
    # 🔴 留在 hr：银行代发文件含 `账号|姓名|金额`，属「实名与资金层」，会计可以不看。
    "/api/salary-bank-file": "hr",
    "/api/salary-details": "payroll",
    "/api/salary-slip": "payroll",
    "/api/sale-adjustments": "sales",
    "/api/sale-settlements": "sales",
    "/api/sales-contracts": "sales",
    "/api/sales-targets": "sales",
    "/api/supplier-reconciliations": "accounts",
    "/api/temp-logs": "hr",
    "/api/variants": "data",
    "/api/visit-plans": "crm",
    "/api/wastage": "stock",
    "/api/report-mappings": "data",
    # P5 (2026-09-06): 创始人自助开通后台。/api/platform/* 全命名空间映射到 hr
    # （仅 boss 持有），路由内部再以 _admin 二次鉴权，等价于 owner-only。
    "/api/platform": "hr",
}

# ---- v334（2026-09-30）：**只读 POST 白名单** ------------------------------------------------
# 由来：v334 把权限配置从「只勾模块」升级到「勾到动作」后，`action` 就不再是摆设
#   （此前生产两库 16 行权限值全是 list ⇒ `_perm_granted` 短路成 `module in perms`，
#    动作参数一次都没被读过）。一旦动作轴真的生效，**用 POST 做的"查询"会被误判成
#    「新增」** ⇒ 用户取消某角色的「新增」，会连带禁掉一批**只读功能**（页面表现为
#    「某个按钮点了没反应 / 数据空了」），而这两件事在业务上毫无关系。
#
# 🔴 为什么这张表**必须人工核定、不能自动推导**（实测证据，别再试图自动化）：
#     · 曾试过「按 HTTP 方法」→ 157 个 POST 一律算 create —— 误伤面过大。
#     · 曾试过「看 handler 函数体里有没有写 SQL」→ **136/157 查不到写 SQL**，因为
#       写操作都下沉到 `erp_db.py`，handler 里看不见（假阴性）。
#     · 曾试过「看 handler 调了哪些 `db.*` 函数」→ 仍不可靠：`employees/{eid}/toggle`、
#       `users/{uid}/password`、`ai/roles/seed` 这些**真写操作**会被判成"只读"
#       （它们直接用 `db.execute()` 内联写库，绕过了函数名判据）。
#     ⇒ 结论：**没有可靠的自动判据**，只能逐个打开看。宁缺勿滥 —— 未登记的 POST
#       一律维持「HTTP 语义」（= `create`），与 v334 之前的行为**完全一致**，
#       所以**登记不全不会破坏现状**，只是"取消新增"这一下的边界略宽（可逐步补齐）。
#
# 登记判据（三条全满足才准入）：
#   ① 函数体内**无任何** INSERT/UPDATE/DELETE（含 `db.execute()` 内联 SQL）；
#   ② 不改变任何持久状态（不写库、不发消息、不产生副作用的"操作"）；
#   ③ 语义上是"算/查/预览/校验"，不是"改"。
#
# ⚠️ 未登记但确实只读的接口清单（待核定，见 outputs/角色权限细粒度-检查报告-2026-09-30.md §五·约束 B）：
#    `/api/products/batch-price`（批量改价？）、`/api/bank-auto-match/*`（自动匹配 = 写）、
#    `/api/merge-contacts`、`/api/merge-products`（合并 = 写）等 —— **均暂不登记**。
_READ_ONLY_POST = (
    # —— 业务模块（真正影响用户的那些）——
    "/api/price-change/preview",       # 改价影响预览：纯计算，不落库
    "/api/rebate-contracts/simulate",  # 返利模拟测算：纯计算
    "/api/products/compare",           # 商品对比：纯查询
    "/api/pricing/match",              # 价格匹配（`match-batch` 同前缀同性质）
    "/api/einvoice/verify",            # 发票验真：外部校验，不落库
    "/api/product-targets/alloc-preview",  # v358 分解「比例↔数量」落定预演：纯计算，
                                           #   与 `/api/price-change/preview` 同性质
                                           #   （本页的落定只有后端这一份，前端只渲染返回值）
    # —— AI 域（归 `chat` 模块；AI 有独立开关，登记它可避免"取消新增"误伤 AI 查询）——
    "/api/ai-query",                   # 副驾只读 SQL 查询
    "/api/ai/analyze",                 # 数据分析
    "/api/ai/dedup-judge",             # 重名判定（只回建议）
    "/api/ai/parse-product-name",      # 商品名解析（只回建议）
    "/api/ai/price-suggestion",        # 定价建议（只回建议）
    "/api/ai/product-autofill",        # 商品补全建议（只回建议）
)

# 🔴 v495：`/api/internal` 是「AI 副驾 → 后端」的内部通道，凭**回环地址 + 共享密钥**
#    自证身份，不走用户 token（它替用户拿的是 30 分钟短期令牌，见 routers/internal_ai.py）。
#    ⇒ 加进公开前缀等于**免除登录校验**，所以这一前缀下的每个端点都必须自己守卫；
#    新增端点时请照 internal_ai.py 的 `_guard()` 写，勿裸奔。
_PUBLIC_PATHS = {"/api/auth", "/api/internal", "/api/system", "/api/health", "/api/tenants", "/api/backup", "/api/webhook", "/api/api-token", "/api/bot", "/api/portal", "/api/feature-flags", "/api/csp-report", "/api/versions", "/api/weather", "/api/weather/geocode", "metrics"}

# v211 (2026-09-20): 403 文案里的模块中文名。
# 由来：原文案是「你的角色'accountant'不能访问'data'模块」—— 非技术用户拿到这句完全不知道
# 「data 模块」是什么、该找谁，于是只会得出「系统坏了」。运维经验：**不可理解的拒绝 = 一次
# 工单**；可理解的拒绝 = 用户自己就解决了。所以必须给用户一个中文名 + 明确下一步。
#
# 🔴 v347（2026-09-30）：**本表不再是独立的一份** —— 改为 `core.MODULE_LABEL` 的别名。
#   两个原因，各自都足以致命：
#   ① **缺项 = 界面渲染内部枚举值**。实测 `/api/cron` 的 403 曾返回
#      「你的角色「业务员」没有「**cron**」的使用权限」—— 内部模块键直接渲染进了给业务员
#      看的文案（v331 / v338 / v339 明令禁止）。当时缺 **7 个**译名
#      （bid / cron / forecast-audit / goals / messages / projects / tasks），
#      同时躺着 **3 个死键**（ops-workbench / expiry / loss —— 都不在 `_PATH_MODULE_MAP`
#      值域里 ⇒ 永远不会命中，是 v328 删模块时漏删的）。补全 + 删死键只是止血。
#   ② **两份表取值不同 = 把用户指错地方**。`list_modules()`（权限页行名）与这里
#      （403 里让用户去勾的名字）此前是两份手抄的清单，19 项里 **10 项不一致**：
#      `data` 在权限页叫「档案管理」、这里叫「报单数据」；`accounts` 是「收付款」vs
#      「财务账目」…于是 403 文案让用户去开通一个**权限页上根本不存在的开关**。
#      ⇒ 合并成唯一源：403 里那个名字**就是**权限页那一行（原表与理由见 `core.MODULE_LABEL`）。
#   ⚠️ 保留 `_MODULE_CN` 这个名字是**有意**的：调用处读起来比 `MODULE_LABEL` 更贴用途
#      （"给用户看的中国名字"），改名只会制造一次无收益的全局 diff。
#   🔴 「缺键回落原名」这条 fallback 本身是对的（不静默掩盖），但它**不该被触发** ——
#      触发即意味着界面在渲染内部枚举值。护栏 `role-registry-consistency-check.py`
#      现在断言 `MODULE_LABEL` 键集与 `_ALL_MODULES` 逐项一致（缺项 / 死键都红）。
_MODULE_CN = MODULE_LABEL


def _module_cn(module):
    """模块名 → 中文标签（缺键回落原名，绝不隐藏）。"""
    return _MODULE_CN.get(str(module or ""), str(module or "未知"))


def _pretty_role(role):
    """角色名 → 中文（仅用于文案；权威译名在 `_DEFAULT_PERMS` 的消费端）。"""
    return {
        "admin": "管理员", "boss": "老板", "accountant": "会计", "sales": "业务员",
        "guide": "导购", "driver": "司机", "staff": "员工", "supervisor": "主管",
    }.get(str(role or ""), str(role or ""))

@app.middleware("http")
async def rbac_middleware(request: Request, call_next):
    path = request.url.path
    # 角色头像公开（<img> 无法携带 token，仅 GET）
    if request.method == "GET" and re.match(r"^/api/ai/roles/[^/]+/avatar$", request.url.path):
        return await call_next(request)
    # Skip non-API and public paths
    if not path.startswith("/api/") or any(path.startswith(p) for p in _PUBLIC_PATHS):
        return await call_next(request)

    # G2 (2026-07-25): 非法 tenant id 在最外层即拒绝（RBAC 先于 auth/tenant 执行）。
    # 放此处可确保未登录+非法tenant 也返回 400 而非 401。
    _tid_raw = request.headers.get("X-Tenant-Id") or request.cookies.get("hergent_tenant") or request.query_params.get("tenant_id")
    if _tid_raw is not None:
        try:
            int(_tid_raw)
        except (ValueError, TypeError):
            return JSONResponse(error_envelope(400, "无效的租户ID", "TENANT_INVALID"), status_code=400)

    # Determine module from path (first matching prefix wins)
    module = None
    for prefix, mod in _PATH_MODULE_MAP.items():
        if path.startswith(prefix):
            module = mod
            break

    # Map HTTP method to action
    method = request.method.upper()
    action_map = {"GET": "read", "POST": "create", "PUT": "update", "PATCH": "update", "DELETE": "delete"}
    action = action_map.get(method, "read")

    # v334（2026-09-30）：**只读 POST 纠偏** —— 把「用 POST 做的查询」从 `create` 改判成 `read`。
    # 🔴 为什么必须在 `_check_perm` **之前**改：动作轴此前在生产上是死的（所有权限值都是
    #    list ⇒ `_perm_granted` 短路成 `module in perms`），v334 让它真正生效后，
    #    若不改判，用户取消某角色的「新增」会**连带禁掉一批只读功能**（预览 / 模拟 / 对比 /
    #    AI 查询），而这两件事在业务上毫无关系 —— 那是把"权限收紧"错做成"功能残缺"。
    # 白名单的准入判据与待核定清单见 `_READ_ONLY_POST` 上方注释（**只能人工核定**）。
    # ⚠️ 只改 `action`，**不动 `module`** ⇒ 模块归属与 v334 之前逐条一致。
    if action == "create" and any(path.startswith(p) for p in _READ_ONLY_POST):
        action = "read"

    # Fail-closed: require an authenticated user. Defense in depth with the
    # global auth middleware — guarantees RBAC cannot be bypassed by an
    # anonymous request that somehow slipped past the auth gate.
    from core import _get_user, _check_perm
    user = _get_user(request)
    if not user:
        return JSONResponse({"ok": False, "success": False, "data": None,
                             "detail": "未认证：请先登录", "message": "未认证：请先登录",
                             "error": "未认证：请先登录", "code": 401, "error_code": "UNAUTHENTICATED"},
                            status_code=401)

    # v124 (2026-09-11): 会话持久化豁免 RBAC —— 这一族路径只读写"自己的会话"
    # （chat_sessions 表 WHERE user_id=?，不触碰任何业务数据），故不按 chat 模块管。
    # 否则 sales/supervisor 这类无 chat 权限的角色可以用副驾聊天（对话走 /hermes/，
    # 不经本中间件）却永远存不上会话，换设备必丢历史。
    # 覆盖：/api/ai/sessions*（列表/明细/写入/删除）+ /api/ai/search-chat（跨会话检索，
    # 同样只查自己的 chat_sessions —— 只豁免前者会让历史面板的搜索框静默失效）。
    # 其余 /api/ai/*（roles / profile / daily-log / advice / usage …）照旧按 chat 模块
    # fail-closed；认证仍由上方 _get_user 强制（会话路由内部再调 _auth 二次兜底）。
    # v301（2026-09-28）: `/api/ai/media` 一并豁免 —— 它落在 `/api/ai` 前缀上，本该按 `chat`
    # 模块裁决；但那是**副驾气泡里文件卡的下载口**（副驾回复携带 `MEDIA:<路径>` 时就渲染出卡片）。
    # 无 `chat` 权限的角色（sales/supervisor…）本来就能走 `/hermes/` 直连副驾聊天（不经本中间件），
    # 一旦他们收到带文件的回复，卡片会渲染出来、点下去却 403 —— **点得动但打不开**，比不给卡更糟。
    # （同一个坑 v293 已踩过一次：入口走前端 roles、页内取数走后端模块权限 ⇒ 403 被静默吞。）
    # 🔴 豁免的同样只是**模块判定**：认证仍由上方 `_get_user` 强制，端点内部再 `_auth` 兜底，
    #    且只放行**本租户** Hermes 家目录 `output/`·`media/` 子树（见 `_media_path_allowed`）。
    if (path.startswith("/api/ai/sessions") or path.startswith("/api/ai/search-chat")
            or path.startswith("/api/ai/media")):
        return await call_next(request)

    # v211 (2026-09-20)：小程序埋点 `/api/track` 豁免**模块判定**。
    # 为什么必须豁免：埋点要回答的第一个问题恰恰是「谁在各处撞墙」。而「无报单权限」的角色
    # （会计/导购/司机 —— `_DEFAULT_PERMS` 里没有 `data`）**登录后每一次动作都会被本中间件
    # 403**，若埋点也走 `data` 模块，恰恰是这群人的事件一条都收不到 —— 最需要被看见的
    # 人群变成唯一看不见的人群。认证仍由上方 `_get_user` 强制，写入只落**本租户自己**的库。
    # ⚠️ 与上面两处同理：豁免的只是**模块判定**，不是「任何登录用户可读全租户数据」
    #    —— 读端 `/api/track/stats` 反而必须收窄（见该端点的 `_admin` 判据）。
    if path.startswith("/api/track"):
        return await call_next(request)

    # v199 (2026-09-19 P0): 角色权限管理面**不在本中间件重复判模块** —— 它四个端点每个
    # 都已由 `core._admin` 兜底（role ∈ {admin, boss}）。而它映射的模块是 `hr`：一旦某个
    # 租户误把 boss 的 hr 撤掉，老板就打不开「唯一能把它改回来」的那个页面了
    # ⇒ **自我锁死且无法自救**。与上面 `/api/ai/sessions` 那条豁免同理：豁免的只是
    # **模块判定**，认证仍由上方 `_get_user` 强制、授权仍由 `_admin` 强制。
    if path.startswith("/api/role-permissions"):
        return await call_next(request)

    # v350 (2026-10-01 P0): `/api/permissions/modules`（模块清单）**同样豁免模块判定**。
    # 🔴 它是上一段 v199 豁免**漏掉的另一半**，而且正是"自我锁死"从旁路被绕开的那条缝：
    #    权限页（`Settings.vue`）要同时读两个端点 ——
    #      · `GET /api/role-permissions`      角色权限（v199 已豁免）
    #      · `GET /api/permissions/modules`   功能模块清单（**未豁免**，映射到 `hr`）
    #    而前端把它们放在同一个 `Promise.all` 里 ⇒ 只要后者 403，**前者拿到的数据也一起被丢掉**
    #    ⇒ `permRoles = []` ⇒ 权限页永久空白 —— 页面本身还在，但已经没有任何可操作的东西，
    #    而它恰恰是**唯一能改权限的页面**（自救通道被它自己管的东西掐断）。
    #    触发门槛极低：在「按角色配置 › 老板 › 配置权限」里取消「员工管理」的**任意一个勾**
    #    （不必四个全取消）并保存即可 —— 详情页写的是 dict 形态，落库后 boss 就缺了那个动作。
    # ⚠️ 豁免范围刻意收窄：**只这一个只读端点**（用完整前缀匹配，**不是** `/api/permissions` ——
    #    那是个更宽的路径段，将来若有读写端点挂在其下，不该被这条连带放行）。
    #    它返回的内容 = 模块 id + 中文标签 + 受影响的页面名，全部来自代码常量
    #    （`core._ALL_MODULES` / `MODULE_LABEL` / `MODULE_IMPACT`），**不含任何租户数据**，
    #    比已经豁免的 `/api/role-permissions`（含全租户角色权限）更不敏感。
    #    与该端点同族的 `_TENANT_MASTER_PREFIXES` 是**另一条轴**（租户上下文），不受此处影响。
    #    认证仍由上方 `_get_user` 强制（本中间件末尾那段 fail-closed）。
    # 前端侧同批加固（4 处）：详情视图 `isLockedModule` 上锁 + 保存前强制回补 + 拆 `Promise.all`。
    # ⇒ 即便本豁免将来被回退，那 4 处也能独立挡住这条路（纵深防御，不靠单点）。
    if path.startswith("/api/permissions/modules"):
        return await call_next(request)

    # v411 (2026-10-09, P2-4): `/api/ui/col-prefs`（列设置云端持久化）**豁免模块判定**。
    # 🔴 为什么必须豁免：它服务三个**跨模块**的页面 —— 预报汇总表（`data`）、采购订单列表
    #    与采购结算单列表（`inventory`）。而 `/api/ui` 未登记在 `_PATH_MODULE_MAP` ⇒
    #    fail-closed 403 `MODULE_NOT_CONFIGURED`。挑任何一个模块去登记都是错的：
    #      · 归 `inventory` ⇒ 只有预报权限的角色**存不上自己的列设置**；
    #      · 归 `data`      ⇒ 只有进销存权限的角色同样存不上。
    #    且前端只会显示"无权限"，看不出是路径没登记
    #    （v335 那条「门禁用**接口模块**非页面模块」踩的是同一个坑）。
    # ✅ 与上面 `/api/ai/sessions` 那条**完全同构**：它只读写**自己的界面偏好**
    #    （租户库 `ui_col_prefs` 里的一行 JSON），不触碰任何业务数据、不返回任何他人数据。
    #    认证仍由上方 `_get_user` 强制（本中间件末尾那段 fail-closed），端点内部再 `_auth`
    #    二次兜底；租户隔离由连接层保证（表在**租户库**，`db.get_db_tx` 按 token 上下文切库）。
    # ⚠️ 用**完整前缀**匹配（不是 `/api/ui` 一整个路径段）—— 将来若在 `/api/ui` 下挂
    #    有业务语义的端点，不该被这条连带放行。
    if path.startswith("/api/ui/col-prefs"):
        return await call_next(request)

    # ---- 本请求按哪个租户裁决权限（2026-09-19 P0）------------------------------------
    # 权限表已按租户分叉 ⇒ 这里必须先确定租户，否则会拿「内置默认」放行一个**已被本租户
    # 撤销**的模块（撤销失效 = 越权），比没有这个功能更糟。
    #
    # 🔴 为什么必须先 `check_user_tenant` 才敢用这个 id：取值路径 `perms_for(tid)` →
    # `tenant_scope` → `set_tenant_context`，而后者在租户库缺失时会**建库**（v88 兜底，
    # 建的是整库 schema）。盲信请求头 ⇒「带个 `X-Tenant-Id: 随机数` 打任意接口」就能让
    # 服务端为每个随机 id 建一整套库 = DoS 放大。tenant 中间件本来就在成员校验之后才设
    # 上下文，此处必须与它同一纪律。
    # 解析不到（未带租户头 + 无归属）时留 None —— `_check_perm` 会再退一步去查用户的首个
    # 租户；真解析不出来就只有内置默认，而这类请求随后会被 tenant 中间件 403 掉。
    _perm_tid = None
    if _tid_raw is not None:
        try:
            _v = int(_tid_raw)
            if db.check_user_tenant(user["id"], _v):
                _perm_tid = _v
        except Exception:
            _perm_tid = None

    # Fail-closed: unmapped module -> deny by default. Previously defaulted to
    # "dashboard", which every role holds, so any unmapped route was effectively
    # open to all authenticated users (privilege escalation). Now it is 403.
    if module is None:
        return JSONResponse({"ok": False, "success": False, "data": None,
                             "error": f"权限不足：路径未配置访问模块（{path}）", "code": 403,
                             "error_code": "MODULE_NOT_CONFIGURED"},
                            status_code=403)

    # v276：只读租户闸门 —— 拒绝一切写请求（`action != "read"` 即非 GET/HEAD/OPTIONS）。
    # 🔴 位置刻意放在 `_check_perm` **之前**：只读是「这个租户根本不允许写」，
    #    与「这个角色有没有该模块权限」是两个层面的判断。先判租户，才能保证**任何角色**
    #    （含 boss / admin）都写不进去 —— 否则演示租户的 boss 会因为「他有权限」而畅通无阻。
    # 🔴 租户口径走 `user_effective_readonly`（与 `_check_perm` 同一个 `effective_tenant_key`）
    #    —— 若改用请求头里的租户，attacker 只要**不带 X-Tenant-Id** 就绕过了闸门。
    if action != "read":
        from core import user_effective_readonly
        if user_effective_readonly(user):
            return JSONResponse({
                "ok": False, "success": False, "data": None,
                "error": "这是演示环境，数据为只读。想真实体验录入 / 开单，请用你自己的账号登录正式版。",
                "message": "演示环境只读",
                "code": 403, "error_code": "READONLY_TENANT",
            }, status_code=403)

    if not _check_perm(user, module, action, tenant_id=_perm_tid):
        # v211 (2026-09-20)：文案从「角色'accountant'不能访问'data'模块」改成**可操作**的
        # 中文描述 + 明确下一步。原文案把内部模块名直接甩给非技术用户，等于只说了「不行」
        # 而没说「怎么办」。`error_code` 保留机器可判据的稳定值（前端不要匹配中文文案）。
        # 🔴 v347（2026-09-30）**删掉末句「或把你的角色调整为需要报单的岗位（业务员 / 主管）」**：
        #   它写在**通用** 403 分支里，于是**每个模块**的拒绝都会带这句 —— 库管被挡在「仓库管理」
        #   外面，收到的建议却是"调整为业务员/主管"（牛头不对马嘴）；更荒谬的是业务员**本人**
        #   被挡在 `forecast` 外时，同一句话建议他"调整为业务员"（自己建议自己）。
        #   本项目的纪律是**界面不许说假话**（v331/v338/v339），而这句话对多数模块都是假的。
        #   前半句「请联系管理员…开通该模块」本身已是**正确且普适**的下一步 ⇒ 删掉多余的那半句即可。
        #   ⚠️ 顺带把"该模块"改成具体模块名 —— 「模块」是内部术语，不该出现在给业务员看的文案里。
        #   🔴 v347 续修：原文案里的路径 **【员工档案 → 角色权限】两个前端都不成立** ——
        #      新前端（hergent.cn）的权限页是「设置 › 权限」（`pages.js` 全篇都这么称呼它），
        #      旧 ERP（erp.hergent.cn）是「档案管理 › 角色权限配置」（`static/js/modules/archive-hub.js`）。
        #      一条**共享**的后端文案说不出对两边都正确的位置 ⇒ 只保留**两边都成立**的两件事：
        #      "找管理员" + "开通「X」"（X = `MODULE_LABEL`，v347 起已保证它**逐字**等于权限页那一行）。
        #      具体路径由各前端在自己的界面里给（新前端见 `Forecast.vue::forecastDenied` 横幅）。
        #   无测试依赖（已 grep `server/tests/` + `tools/`）；前端只做宽泛正则
        #   （`CopilotDrawer.vue` / `AiHub.vue` 匹配 `权限不足|MODULE_DENIED`）⇒ 改动安全。
        _act = "访问" if action == "read" else "操作"
        return JSONResponse({
            "success": False,
            "error": (f"权限不足：你的角色「{_pretty_role(user['role'])}」没有"
                      f"「{_module_cn(module)}」的使用权限。"
                      f"请联系管理员在网页端的权限设置里，为该角色开通"
                      f"「{_module_cn(module)}」。"),
            # 结构化字段：前端据此做本地化/引导，不必解析中文
            "code": 403, "error_code": "MODULE_DENIED",
            "module": module, "module_label": _module_cn(module),
            "action": action, "role": user["role"],
        }, status_code=403)

    return await call_next(request)

# === API Versions ===
@app.get("/api/versions")
def list_api_versions():
    return {
        "versions": [
            {"version": "v1", "status": "stable", "prefix": "/api", "deprecated": False},
            {"version": "v2", "status": "preview", "prefix": "/api/v2", "deprecated": False, "note": "v1 endpoints mirrored, future breaking changes will be v2-only"}
        ],
        "current": "v1"
    }

# === Modular Routers (Phase 2a) ===
from routers.auth import router as auth_router
from routers.data import router as data_router
from routers.sales import router as sales_router
from routers.finance import router as finance_router
from routers.reports import router as reports_router

# v720（2026-10-28）阶段 1 / M5：数据健康自检（6 张只读卡）。
# 🔴 路径落在 `/api/reports/data-health` ⇒ 命中既有 `/api/reports` 前缀
#    （首个 `path.startswith(prefix)` 即停）⇒ RBAC 自动归 `reports` 模块，
#    **不需要在 `_PATH_MODULE_MAP` 新增登记**。别为此再补一条同值键。
from routers.data_health import heavy_router as data_health_router
# v723（2026-10-28）阶段 4 / M3：报表平台化 —— 配置驱动报表执行器。
# 🔴 路径落在 `/api/reports/def/*` ⇒ 命中既有 `/api/reports` 前缀 ⇒ RBAC 自动归 `reports`，
#    **不需要在 `_PATH_MODULE_MAP` 新增登记**。
# ⚠️ 这个 router 执行的是**存在数据库里的 SQL**。它的安全性完全依赖
#    `routers/report_engine.py` 顶部那六层防护（只读连接 / 单条 SELECT / 敏感表禁访 /
#    参数绑定 / 行数上限 / 超时）。改那个文件前先读完那段注释。
from routers.report_engine import heavy_router as report_engine_router
from routers.purchase import router as purchase_router
from routers.inventory import router as inventory_router
from routers.hr import router as hr_router
from routers.crm import router as crm_router
from routers.vehicles import router as vehicles_router
from routers.workflow import router as workflow_router
from routers.approvals import router as approvals_router
from routers.platform import router as platform_router
from routers.tasks import router as tasks_router
from routers.import_router import router as import_router
# v495：AI 副驾内部通道 —— 为 MCP 签发「上传者本人」的短期令牌（多租户隔离的关键，
#   详细设计见 routers/internal_ai.py 的模块 docstring，勿删）。
from routers.internal_ai import router as internal_ai_router
# v269 (2026-09-25)：舟谱单据导入（销售结算明细表 / 调拨订单明细表 → sale_orders）。
from routers.zhoupu_documents import router as zhoupu_documents_router
from routers.reconciliation import router as reconciliation_router
from routers.loss_workflow import router as loss_workflow_router
# 货损核算（月度 · 期间流水口径）—— 与 loss_workflow（批次效期预测）是两个模块。
# RBAC 走前缀 `/api/loss` → stock 模块（见 _PATH_MODULE_MAP），**无需新增登记**。
from routers.loss_accounting import router as loss_accounting_router
from routers.payroll_workflow import router as payroll_workflow_router
from routers.payroll_module import router as payroll_module_router
from routers.workflow_registry import router as workflow_registry_router
from routers.chat_attachment import router as chat_attachment_router
from routers.ai_skills import router as ai_skills_router
from routers.ai_judgement import router as ai_judgement_router
from routers.ai_pager import router as ai_pager_router
from routers.experience_loop import router as experience_loop_router
from routers.recipe_evolution import router as recipe_evolution_router
from routers.copilot_proxy import router as copilot_proxy_router
from routers.ai_assist import router as ai_assist_router
# v456（2026-10-11）：副驾朗读改走服务端合成（微软 Edge 神经语音，免费无 key）。
#   动机见 routers/ai_tts.py 头部：浏览器 Web Speech 在 Chrome/macOS 上中文普通话**只有一个**
#   Google 在线音，用户无从换声、且各端音色不一致 ⇒ 朗读改为服务端出音频、前端只播放。
from routers.ai_tts import router as ai_tts_router
from routers.forecast_submissions import router as forecast_submissions_router
from routers.collections import router as collections_router
from routers.commitments import router as commitments_router   # v303 厂家承诺台账
from routers.rebate_settlement import router as rebate_settlement_router   # v375 结算节奏（核销提交日/上账日）
from routers.psi import router as psi_router   # v380 进销存（老板自研新能力，脚手架）
from routers.ui_prefs import router as ui_prefs_router   # v411 界面偏好（列设置）云端持久化
from routers.bot import router as bot_router
from routers.mfa import router as mfa_router
from routers.rfq import router as rfq_router
from routers.messages import router as messages_router
from routers.sso import router as sso_router
from routers.bi import router as bi_router
from routers.dashboard import router as dashboard_router
from routers.recruitment import router as recruitment_router
from routers.consolidation import router as consolidation_router
from routers.projects import router as projects_router
from routers.webhook import router as webhook_router
from routers.gdpr import router as gdpr_router
from routers.bpm import router as bpm_router
from routers.search import router as search_router
from routers.bid_radar import router as bid_radar_router
from routers.gl_dimensions import router as gl_dims_router
from routers.tax import router as tax_router
from routers.dunning import router as dunning_router
from routers.payment_run import router as payment_run_router
from routers.budgeting import router as budgeting_router
from routers.consignment import router as consignment_router
from routers.subcontracting import router as subcontracting_router
from routers.blanket_po import router as blanket_po_router
from routers.barcode import router as barcode_router
from routers.assembly import router as assembly_router
from routers.merge_deliver import router as merge_deliver_router
from routers.stock_lock import router as stock_lock_router
from routers.forecast_audit import router as forecast_audit_router
from routers.rebate_rules import router as rebate_rules_router
from routers.rebate_achievements import router as rebate_achievements_router
from routers.inbound import router as inbound_router
# v465e（2026-10-11 仓配管理 P1）：出库单 / 其它出入库单 —— 见 `routers/wh.py` 的模块说明。
from routers.wh import router as wh_router
from routers.delivery import router as delivery_router
from routers.picking import router as picking_router
from routers.locations import router as locations_router   # ④ 仓配闭环 W3：库位管理（/api/wh/locations → stock）
from routers.stock_freeze import router as stock_freeze_router
from routers.cost_anomaly import router as cost_anomaly_router
from routers.bank_api import router as bank_api_router
from routers.tax_filing import router as tax_filing_router
from routers.payment_import import router as payment_import_router
from routers.print_templates import router as print_templates_router
from routers.document_archive import router as document_archive_router
from routers.voucher_templates import router as voucher_templates_router
from routers.salary_send import router as salary_send_router
from routers.invoice_scan import router as invoice_scan_router
from routers.portal_api import router as portal_api_router
from routers.timeline import router as timeline_router
from routers.today import router as today_router
from routers.datasources import router as datasources_router
from routers.openapi import router as openapi_router
from routers.credits import router as credits_router
from routers.forecast import router as forecast_router
from routers.meeting import router as meeting_router
from routers.cron_tasks import router as cron_tasks_router
from routers.memory import router as memory_router
from routers.skills_api import router as skills_api_router
from routers.datasources_v2 import router as datasources_v2_router
from routers.route_optimizer import router as route_optimizer_router
from routers.trade_fair import router as trade_fair_router
from routers.invoice_auto_voucher import router as invoice_auto_voucher_router
from routers.zhoupu_gap import router as zhoupu_gap_router
from routers.forecast_config import router as forecast_config_router
# v264（2026-09-24）商品目标管理：目标建档/分解 + 均单目标 + 加单列预填。
#   权限沿用 `data`（与 /api/forecast-submissions/* 同模块）⇒ 无需改 _DEFAULT_PERMS。
from routers.product_targets import router as product_targets_router
# v159 (2026-09-14): 价格渠道字典 —— 渠道是**数据**不是代码，客户自行配置
from routers.price_channels import router as price_channels_router
# v979：客户地图点位 + 地理编码（阶段三 3.4）。
from routers.contact_map import router as contact_map_router
# v980（阶段四）：客户敏感字段变更审批（信用额度/账期/结算方式）。
from routers.contact_approval import router as contact_approval_router
# v983（2026-11-20 S2）：参数化基础字典维护（账户/费用类别/收入类别/调账类型/标签/
#   结算期限/业务类型/会计科目）。8 张表早已存在，这里只是给它们一个能维护的入口。
from routers.dicts import router as dicts_router
# v983（2026-11-20 S3）：期初建账 7 项 + 平衡校验 + 锁定状态机。
#   ⚠️ 前缀是 `/api/opening`（子路由全部落在 `/api/opening/...`），与旧端点
#      `/api/opening-balances`（routers/purchase.py，归 accounts）**不冲突**：
#      `_PATH_MODULE_MAP` 的键写成带斜杠的 `/api/opening/`，两者第 12 字符分叉
#      （`-` ≠ `/`）。
from routers.opening import router as opening_router
# v983（2026-11-20 S5）：自定义字段 —— 定义的改/删 + 值读写（定义与值同源一张表，
#   引擎在 platform.py 早就有，这里补缺的两块）。
from routers.fields import router as fields_router
from routers.weather import router as weather_router
from routers.admin_backup import router as admin_backup_router
from routers.ai_observability import router as ai_observability_router
from routers.recipe_io import router as recipe_io_router
from routers.audit_query import router as audit_query_router
from routers.ai_fallback import router as ai_fallback_router
# v471（2026-10-12）：资金管理 —— `routers/funds.py`（`APIRouter(prefix="/api/funds")`，19 端点）。
#   🔴 这两行**当初只改在生产、从未进 git** ⇒ 后来一次「从仓库部署 server.py」把它冲掉了，
#      结果生产 `/api/funds/*` **全部 404**（28 个页面能开、取数全挂，且前端只显示"加载失败"）。
#      本轮把**源码文件 + 接线**一起补进仓库 ⇒ 「仓库 == 生产意图」有唯一可追溯的落点。
#   ⚠️ 接线必须与源码**同批**：只补文件不补这两行 = 有代码、没路由（本次事故的原样）。
from routers.funds import funds_router

app.include_router(reconciliation_router)
app.include_router(loss_workflow_router)
app.include_router(loss_accounting_router)
app.include_router(payroll_workflow_router)
app.include_router(payroll_module_router)
app.include_router(workflow_registry_router)
app.include_router(chat_attachment_router)
app.include_router(ai_skills_router)
app.include_router(ai_judgement_router)
app.include_router(ai_pager_router)
app.include_router(experience_loop_router)
app.include_router(recipe_evolution_router)
app.include_router(copilot_proxy_router)
app.include_router(ai_assist_router)
app.include_router(ai_tts_router)   # v456：/api/ai/tts（朗读语音合成）
app.include_router(admin_backup_router)
app.include_router(ai_observability_router)
app.include_router(recipe_io_router)
app.include_router(audit_query_router)
app.include_router(ai_fallback_router)
app.include_router(forecast_submissions_router)
app.include_router(forecast_config_router)
app.include_router(product_targets_router)
app.include_router(price_channels_router)
app.include_router(contact_map_router)   # v979 /api/contacts/map/*（客户分布地图）
app.include_router(contact_approval_router)   # v980 /api/contact-approvals/*（敏感字段审批）
app.include_router(dicts_router)   # v983 /api/dicts/*（基础字典维护，S2）
app.include_router(opening_router)   # v983 /api/opening/*（期初建账 7 项 + 锁定，S3）
app.include_router(fields_router)   # v983 自定义字段（定义改删 + 值读写，S5）
app.include_router(collections_router)
app.include_router(commitments_router)
app.include_router(rebate_settlement_router)
app.include_router(psi_router)   # v380 进销存（脚手架：/api/psi → inventory，默认只 boss）
app.include_router(ui_prefs_router)   # v411 界面偏好（/api/ui → 豁免模块判定，见 rbac_middleware）
app.include_router(bot_router)
app.include_router(bid_radar_router)
app.include_router(import_router)
app.include_router(internal_ai_router)
app.include_router(zhoupu_documents_router)
app.include_router(auth_router)
app.include_router(mfa_router)
app.include_router(rfq_router)
app.include_router(messages_router)
app.include_router(sso_router)
app.include_router(bi_router)
app.include_router(dashboard_router)
app.include_router(recruitment_router)
app.include_router(consolidation_router)
app.include_router(projects_router)
app.include_router(webhook_router)
app.include_router(gdpr_router)
app.include_router(data_router)
app.include_router(sales_router)
app.include_router(finance_router)
app.include_router(reports_router)
app.include_router(data_health_router)   # v720: 数据健康自检（6 张只读卡）
app.include_router(report_engine_router)  # v723: 报表平台化（配置驱动报表，只读）
app.include_router(purchase_router)
app.include_router(inventory_router)
app.include_router(hr_router)
app.include_router(crm_router)
app.include_router(vehicles_router)
app.include_router(workflow_router)
app.include_router(approvals_router)
app.include_router(platform_router)
app.include_router(tasks_router)
from metrics import router as metrics_router
app.include_router(metrics_router)
app.include_router(bpm_router)
app.include_router(search_router)
app.include_router(gl_dims_router)
app.include_router(tax_router)
app.include_router(dunning_router)
app.include_router(payment_run_router)
app.include_router(budgeting_router)
app.include_router(consignment_router)
app.include_router(subcontracting_router)
app.include_router(blanket_po_router)
app.include_router(barcode_router)
app.include_router(assembly_router)
app.include_router(merge_deliver_router)
app.include_router(stock_lock_router)
app.include_router(inbound_router)
# v465e（2026-10-11 仓配 P1）：/api/wh（出库单 / 其它出入库单）。
# ⚠️ 与 `/api/inbound` 一样，**光 include_router 不够** —— 还必须进 `_PATH_MODULE_MAP`，
#    否则路由存在但被 rbac_middleware 以「未配置模块」fail-closed 403。
app.include_router(wh_router)
app.include_router(delivery_router)
app.include_router(picking_router)
app.include_router(locations_router)   # ④ 仓配闭环 W3：库位管理（已在 _PATH_MODULE_MAP 经 /api/wh → stock 命中）
app.include_router(stock_freeze_router)
app.include_router(cost_anomaly_router)
app.include_router(forecast_audit_router)
app.include_router(rebate_rules_router)
app.include_router(rebate_achievements_router)
app.include_router(bank_api_router)
app.include_router(tax_filing_router)
app.include_router(payment_import_router)
app.include_router(print_templates_router)
app.include_router(document_archive_router)
app.include_router(voucher_templates_router)
app.include_router(salary_send_router)
app.include_router(invoice_scan_router)
app.include_router(portal_api_router)
app.include_router(timeline_router)
app.include_router(today_router)
app.include_router(datasources_router)
app.include_router(openapi_router)
app.include_router(credits_router)
app.include_router(forecast_router)
app.include_router(meeting_router)
app.include_router(datasources_v2_router)
app.include_router(route_optimizer_router)
app.include_router(trade_fair_router)
app.include_router(invoice_auto_voucher_router)
app.include_router(zhoupu_gap_router)
app.include_router(cron_tasks_router)
app.include_router(memory_router)
app.include_router(skills_api_router)
# v196 (2026-09-19): 删除 ai_learning router（原 3 个接口：/analyze /approve /stats）。
#   三个接口没有一个能工作 —— 表 llm_calls_log 真实列是 tool_names 且**没有 prompt 列**，
#   故 /analyze 与 /stats 必然 500；/approve 写的 /opt/hergent-erp/server/routes.py 父目录不存在
#   （生产是 FLAT 布局，真 routes.py 在 /opt/hergent-erp/routes.py）⇒ 必然 FileNotFoundError。
#   且 /approve 的 regex / tool 两字段零校验就拼进代码行 ⇒ 一旦路径被"修对"即可注入任意 Python
#   到**全局** routes.py（跨租户生效）。因"既不可用又带注入面"故整体删除，勿从历史恢复。
app.include_router(weather_router)
# v471（2026-10-12）：资金管理（`/api/funds`，19 端点）。🔴 缺这行 = 28 个资金页**取数全 404**。
app.include_router(funds_router)

# ============================================================
# T3: 数据源凭据统一存储初始化 + 旧表迁移（每租户隔离）
# ============================================================
try:
    from datasource_store import init_datasource_store, migrate_legacy_tokens
    init_datasource_store()
    migrate_legacy_tokens()
except Exception as _e:
    print(f"[T3] datasource_store init skipped: {_e}", flush=True)

# ============================================================
# 权限管理（老板可自定义角色权限）
# ============================================================

@app.get("/api/permissions/modules")
def list_modules():
    """列出所有可配置权限的模块"""
    from core import _ALL_MODULES, MINI_MODULES, MODULE_IMPACT
    # v312：多返回一个只读标记 `mini` = 「该模块下的接口是否被手机端（小程序）真实调用」。
    #   🔴 它是**说明性**字段，不参与任何裁决（裁决仍按模块判，与端无关）。
    #      用途：权限页在模块行上打一个只读的「手机端」标记，让老板知道
    #      "这个模块在小程序里到底有没有对应功能"——避免把"勾了库存业务员就能在手机查库存"
    #      这种**不成立**的预期写进产品（小程序没有那个页面，勾了不生效）。
    #      判据清单与出处见 `core.MINI_MODULES` 上方整段。
    # v347（2026-09-30）：行名取自 `core.MODULE_LABEL`（**唯一源**）—— 这里原先内联了一份、
    #   `_MODULE_CN` 又一份，19 项里 10 项不一致 ⇒ 403 文案会让用户去开通一个**本页上不存在**
    #   的名字。逐项差异与合并理由见 `core.MODULE_LABEL` 上方整段。
    #   🔴 这里**不许再内联标签表**：护栏 `role-registry-consistency-check.py` 断言
    #      `MODULE_LABEL` 键集 ≡ `_ALL_MODULES`，并反查 server.py 里没有第二份内联标签。
    return {"modules": [{"id": m, "label": MODULE_LABEL.get(m, m), "mini": m in MINI_MODULES,
        # v328 批次 ④：告诉老板"勾了这个到底会怎样" —— 两类影响分开给
        #   （`entries` = 页面入口跟着变；`feeds` = 入口不变、但页面里的数据要靠它）。
        #   两者都空 ⇒ 前端显示"勾了在新版界面上看不到变化"，不再许诺兑现不了的事。
        "entries": MODULE_IMPACT.get(m, {}).get("entries", []),
        "feeds": MODULE_IMPACT.get(m, {}).get("feeds", []),
    } for m in _ALL_MODULES]}

def _perms_tenant_or_400():
    """角色权限的读写必须落在**具体租户**上，取不到就 400 —— **绝不回落主库**。

    🔴 2026-09-19 P0：这四个端点原先挂在 `_TENANT_MASTER_PREFIXES` 里（上下文恒为 None、
    读写恒落主库）。移出主库前缀后，若因任何原因拿不到租户上下文，`get_db()` 会退回主库 ——
    那会变成「保存成功、但不生效」的静默失败（比报错难查一个数量级）。所以此处 fail-closed。
    正常请求走不到这个分支：tenant 中间件在缺租户上下文时已经 403。
    """
    tid = db.get_tenant_context()
    if not tid:
        raise HTTPException(400, "缺少租户上下文：角色权限按租户存储，请在请求头带 X-Tenant-Id")
    return tid


# ---- 权限变更：审计 + 占用统计（2026-10-12，v475）--------------------------------
#
# 🔴 三块逻辑的实现**不在本文件**，而在独立模块 `server/perm_guard.py`
#    （`role_user_counts` / `role_in_use` / `audit_role_change`）。
#    原因不是"求整洁"，是共享工作区的现实：`erp_db.py` 当时混着另一条线**未提交**的
#    412 行改动，把新逻辑放进去就得连带提交他的在途代码 ⇒ 回滚会连带回滚别人的功能。
#    独立模块与那些文件**零重叠**，提交面干净、可单独回滚。
#
# 本节只保留**薄封装**，理由与 `admin_audit.py` 同源：
#   ① 审计失败**绝不阻断业务**（写不进去只 warning）；
#   ② 删除守卫 **fail-closed**：占用读不到 ⇒ 当作"有人在用"⇒ 拒绝删除。

def _audit_role_change(actor_name, role_name, action, detail=""):
    """权限写操作的统一留痕（薄封装，端点里好读）。"""
    return perm_guard.audit_role_change(actor_name, role_name, action, detail)


def _role_user_counts(tid):
    """本租户的角色占用表；读不到返回 `None`（= **不知道**，不是"没人用"）。"""
    try:
        c = perm_guard.role_user_counts([tid])
        return c if isinstance(c, dict) else None
    except Exception:
        return None


def _role_in_use(tid, role_name):
    """该角色能不能删。返回 `(不能删?, 说明)`（fail-closed 语义见 perm_guard）。"""
    return perm_guard.role_in_use(tid, role_name)


@app.get("/api/role-permissions")
def get_role_perms(request: Request):
    """获取**本租户**所有角色的权限配置"""
    # 🔴 v205：`_admin` 而不是 `_auth` —— 本族端点被 RBAC **模块判定**豁免了（见中间件里的
    # 注释：映射的模块是 `hr`，一旦某租户误把 boss 的 `hr` 撤掉，老板就打不开"唯一能把它
    # 改回来"的页面）。但豁免的只是**模块判定**，不能顺带放宽成"任何登录用户可读" ——
    # 否则 `sales`/`supervisor` 都能读到全租户的角色→模块矩阵（原实现由 `hr` 拦着）。
    # 用 `_admin`（判 role in admin/boss）正好两头都对：**按角色名**把关，
    # 不依赖 `hr` 模块 ⇒ 自我锁死的防护仍在，读权限却回到 admin/boss。
    from core import _admin
    _admin(request)
    tid = _perms_tenant_or_400()
    from core import _DEFAULT_PERMS
    from core import (role_end_for, builtin_role_end, role_end_is_custom,
                      end_to_scope, ROLE_END_PROTECTED)
    custom = db.get_all_role_permissions(tenant_id=tid)
    # Merge: show all roles from defaults + custom
    all_roles = {}
    # v475：一次性取本租户的角色占用数（`None` = 整个统计读不到）。
    # 🔴 判据必须分两层，**不能**按"字典里有没有这个角色"来推断：
    #   · `counts is None`（统计读失败）⇒ `user_count = null` = **未知**（前端显示「未知」）；
    #   · `counts` 拿到了，但这个角色**一个账号都没有** ⇒ 它**根本不会出现在字典里**
    #     ⇒ 必须显示 `0`，**不是** `null`。否则"没人用"会被显示成"不知道"，
    #       而删除守卫恰恰是靠这个数决定放不放行 —— 界面与守卫口径不一致时，人不敢点。
    #     （这条是 v475 生产验收探针抓出来的：只有 boss 那行有数字，其余全 null。）
    counts = _role_user_counts(tid)
    for role, perms in {**_DEFAULT_PERMS, **custom}.items():
        _end = role_end_for(role, tid)
        cd = (counts or {}).get(role)
        if counts is None:
            _uc, _uc_known = None, False
        else:
            _uc, _uc_known = int((cd or {}).get("total") or 0), True
        all_roles[role] = {
            "permissions": perms,
            "is_custom": role in custom,
            "is_default": role in _DEFAULT_PERMS,
            # ---- v475：这个角色本租户内有多少账号在用（`total` = 主角色 + 只挂兼任）----
            #   删除守卫与界面上「N 人在用」都读它。`null` = **整个统计读不到**，不是 0。
            "user_count": _uc,
            "user_count_known": _uc_known,
            # ---- v312：角色级登录端（「设置 › 权限」的「允许使用电脑端 / 允许使用手机端」）----
            # `end` = **实际生效值**（租户覆盖 ⊕ 内置默认），界面上的勾选状态读它；
            # `end_builtin` = **内置默认**，只用于「恢复默认」的比对与提示，**不要**拿它渲染勾选；
            # `default_login_scope` = 由 `end` 合成的单值 —— 也就是"给该角色新建账号时，
            #   可登录端会预填成什么"，供员工档案直接显示，**不另算一遍**；
            # `end_locked_web` = 电脑端是否锁死（老板/管理员）⇒ 前端对应复选框置灰。
            "end": _end,
            "end_is_custom": role_end_is_custom(role, tid),
            "end_builtin": builtin_role_end(role),
            "default_login_scope": end_to_scope(_end),
            "end_locked_web": role in ROLE_END_PROTECTED,
        }
    return {"roles": all_roles, "tenant_id": tid}

@app.post("/api/role-permissions")
async def save_role_perms(request: Request):
    """保存**本租户**的角色的权限配置（仅admin/boss可操作）

    🔴 v328（2026-09-29）：补**角色名校验**。此前只判「非空」⇒ 任意字符串都能落库 =
       「造角色」走了后门 —— 拼错的名字会变成一行**永不命中**的死配置，还会进
       `core.known_roles()` 摇身变成可派发的"合法角色"（派给谁，谁全员 403）。
       判据唯一实现 = `core.validate_role_name`（本端点 `allow_new=False`：
       只能改**已存在**的角色；新建角色走专门端点，见 v328 批次 ⑥）。
    """
    from core import _admin, validate_role_name
    u = _admin(request)
    tid = _perms_tenant_or_400()
    d = await request.json()
    role_name = str(d.get("role_name") or "").strip()
    permissions = d.get("permissions", [])
    if not role_name:
        raise HTTPException(400, "角色名不能为空")
    _ok, _why = validate_role_name(role_name, tid=tid)
    if not _ok:
        raise HTTPException(400, _why)
    # v334（2026-09-30）：**形态收敛** —— 旧 list 格式一律先转成**等价的 dict** 再落库。
    # 🔴 理由（这是一个真实的数据损坏路径，不是洁癖）：本端点与
    #    `POST /api/role-permissions/detail` 写**同一行的同一列**，而
    #    `erp_db.save_role_permissions` 是**整列覆盖**。若不收敛：用户在新细粒度界面里
    #    配好「该角色只能查看、不能改」，再回旧矩阵随手点一次保存 —— 整行被拍平成
    #    「四动作全开」，**不报任何错**，用户只会觉得"我配的权限自己变回去了"。
    #    收敛后两端点落库形态一致 ⇒ 覆盖只影响"有哪些模块"，动作维度不再被抹掉。
    # ✅ 转换**语义逐条等价**（旧 list 的本意就是"该模块全放行"）⇒ 现有行为零变化。
    from core import normalize_perms_shape, merge_module_list_into
    # 🔴 关键：旧矩阵**只有模块勾选框、没有动作列**，所以它保存时**必须合并**而不是覆盖 ——
    #    否则用户在新细粒度界面配好的动作会被悄悄重置成全开（静默丢信息，
    #    详见 `core.merge_module_list_into` 的注释）。
    # 读现有行与写新值都走**同一租户上下文**（`_perms_tenant_or_400()` 已就位）。
    try:
        _existing = db.get_role_permissions(role_name)
    except Exception:
        _existing = None                       # 老库无表 / 坏行 ⇒ 当没有细配，按全动作落
    _merged = (merge_module_list_into(_existing, permissions)
               if isinstance(permissions, list) else normalize_perms_shape(permissions))
    db.save_role_permissions(role_name, _merged)
    from core import reload_perms, perms_change_summary
    reload_perms(tid)          # 只失效本租户缓存（旧实现会把全局换成"保存者所在租户"那份）
    # v475：本端点前端已无调用方（v351 路线 A 撤掉旧矩阵），但**端点仍对外开放** ⇒
    #   正因为没人调它，它才更需要留痕：一条没人走、却能把权限整行改掉的门。
    _audit_role_change(u.get("username") or "", role_name, "保存角色权限（旧矩阵形态）",
                       perms_change_summary(_existing, _merged))
    return {"success": True}

@app.post("/api/role-permissions/new")
async def create_role(request: Request):
    """新建**自定义角色**（v328 批次 ⑥ —— 「造角色」的正门）。

    🔴 为什么必须有这个端点：v328 之前 `POST /api/role-permissions` 接受**任意**角色名，
       拼错的名字会变成一行永不命中的死配置，还会进 `known_roles()` 摇身变成"可派发的
       合法角色"（派给谁，谁就没有任何模块权限）。v328 给那个端点补了校验 ——
       **只许改已存在的角色** ⇒ 若不给新建留正门，客户就再也没有合法途径造角色了。
       （"堵后门"和"开正门"必须同一批做，只堵不开 = 功能被删。）

    行为：
      · `role_name` 过 `core.validate_role_name(allow_new=True)`（长度 / 符号 / 非内置重名）；
      · `from_role` 可空；给了就**复制它的模块权限与登录端**（老板要的是"拿现成角色改"，
        不是从零勾 15 个格子）；
      · 写租户库 + 失效本租户缓存 + 审计。

    🔴 只改**本租户**（`_perms_tenant_or_400`）—— 自定义角色按租户隔离，
       不能让 A 客户的角色出现在 B 客户的员工档案里。
    """
    from core import (_admin, validate_role_name, _DEFAULT_PERMS,
                      role_end_for, reload_perms, reload_role_end)
    u = _admin(request)
    tid = _perms_tenant_or_400()
    d = await request.json()
    name = str(d.get("role_name") or "").strip()
    _ok, _why = validate_role_name(name, tid=tid, allow_new=True)
    if not _ok:
        raise HTTPException(400, _why)
    if name in _DEFAULT_PERMS:
        raise HTTPException(400, "「%s」是系统自带角色，不能重名。请换一个名字。" % name)
    src = str(d.get("from_role") or "").strip()
    perms = []
    if src:
        cur = db.get_all_role_permissions(tenant_id=tid) or {}
        # 来源角色的权限：租户库覆盖优先，没覆盖 ⇒ 内置默认（与 `_check_perm` 的读法同源）
        perms = list(cur.get(src, _DEFAULT_PERMS.get(src, [])))
    db.save_role_permissions(name, perms)
    # 登录端一并复制（不给 ⇒ 走"未登记角色"的兜底 both）
    end_saved = False
    if src:
        try:
            e = role_end_for(src, tid) or {}
            db.save_role_end(name, bool(e.get("web")), bool(e.get("mini")))
            end_saved = True
        except Exception:
            end_saved = False
    reload_perms(tid)
    if end_saved:
        reload_role_end(tid)
    try:
        db.audit_log(u.get("username") or "",
                     "新建角色 %s" % name + ("（复制自 %s）" % src if src else ""),
                     "auth", name)
    except Exception:
        pass
    return {"success": True, "role_name": name, "permissions": perms}


@app.delete("/api/role-permissions/{role_name}")
def delete_role_perms(role_name: str, request: Request):
    """删除**本租户**的自定义权限配置，恢复默认

    🔴🔴 v475：**这个端点对两类角色做的是两件天差地别的事**，此前**前端文案与实际行为相反**：

      · **内置角色**（在 `_DEFAULT_PERMS` 里，如 `sales`）⇒ 删掉租户覆盖行 = **恢复默认**，
        可撤销（重新配一遍即可），无副作用。
      · **自定义角色**（不在 `_DEFAULT_PERMS` 里，如 `库管`）⇒ 那一行**就是角色本身**，
        删掉后它从 `core.known_roles()` 消失 ⇒
          ① 员工档案的角色下拉里再也选不到它；
          ② 🔴 **已分配了它的账号变成"什么都打不开"的僵尸**（`_check_perm` 找不到匹配行 ⇒
             全部模块 403，且**没有任何界面能把它救回来**）。
        而界面上那个按钮写的是「恢复默认」、二次确认写的是「确认把『库管』的权限恢复为默认？」
        —— 对自定义角色**"恢复默认"这件事根本不成立**（它没有默认）。
        （生产 `tenant_1.db` 实测真有一个这样的角色：`库管`。）
        ⇒ 本守卫把「不可撤销的破坏性动作」挡在服务端，**不依赖前端记得改文案**。

    守卫规则：目标是自定义角色且本租户还有账号在用（含只挂兼任的）⇒ 400 并说清怎么办。
    统计读不到 ⇒ **fail-closed 当作"在用"**（宁可挡住一次合法删除，也不放行一次让人变僵尸）。
    """
    from core import _admin
    u = _admin(request)
    tid = _perms_tenant_or_400()
    from core import _DEFAULT_PERMS, perms_change_summary
    is_custom_role = role_name not in _DEFAULT_PERMS
    if is_custom_role:
        in_use, why = _role_in_use(tid, role_name)
        if in_use:
            raise HTTPException(
                400,
                "「%s」%s，不能删：删掉这个角色，那些账号就会变成什么都打不开，"
                "而且没法再救回来。请先到「档案管理 › 员工档案」把这些账号改成别的角色，再来删除。"
                % (role_name, why))
        # 占用清零（或者占用统计读不到 → 上面已 fail-closed 挡住）⇒ 记录删前内容再删
        _before = None
        try:
            _before = (db.get_all_role_permissions(tenant_id=tid) or {}).get(role_name)
        except Exception:
            _before = None
        db.delete_role_permissions(role_name)
        _audit_role_change(
            u.get("username") or "", role_name, "删除自定义角色",
            perms_change_summary(_before, {}))
    else:
        # 内置角色 = 恢复默认（可撤销）。留痕记「恢复后等价于什么」——
        # 🔴 用 `_DEFAULT_PERMS` 落库等价值算差异，而不是写「无变化」，
        #    否则审计里会留下一条看着像"什么都没改"的记录。
        try:
            _before = db.get_role_permissions(role_name)
        except Exception:
            _before = None
        db.delete_role_permissions(role_name)
        _audit_role_change(
            u.get("username") or "", role_name, "恢复内置角色默认权限",
            perms_change_summary(_before, _DEFAULT_PERMS.get(role_name)))
    from core import reload_perms
    reload_perms(tid)
    return {"success": True, "deleted_custom_role": is_custom_role}


# ---- v312 (2026-09-28)：角色级**登录端**（「允许使用电脑端 / 允许使用手机端」）----------
# 需求原话（老板）：「在设置中为角色配置权限后，编辑员工并为员工分配该角色时，应自动继承
# 对应权限。例如，若给业务员角色仅配置了小程序权限，则该员工只有小程序权限。」
# 完整背景与两条硬约束写在 `core.ROLE_END_PROTECTED` 上方整段，这里只做执行与把关。
@app.post("/api/role-permissions/end")
async def save_role_end(request: Request):
    """保存某角色的**登录端**（勾选控制该角色的人默认能从哪个端登录）。

    🔴 三条把关，每条都对应一个具体事故形态：
      ① 角色名必须在白名单里（`core.normalize_role`）—— 否则写进一个拼错的角色名，
         那一行永远不被任何角色命中 = 静默无效配置；
      ② **两端不能同时不勾** —— 那种角色建不出能登录的账号，且唯一有权改回来的人
         可能正是被锁住的那个（本项目 v297 已有一次"用户被自己锁住"的实证）；
      ③ 老板 / 管理员的**电脑端不可关**（与设置页那两个"必选不可取消"的模块同源纪律）。
    🔴 与**内置默认同值 ⇒ 删行**，不写一行同值：这样 `end_is_custom` 才等价于
       "老板真的改过"（与 `core.custom_roles` 用内容判据是同一目的，手段不同 ——
       这里保存是**按角色逐条**的，不会有"整表 POST 留下全员同值行"的问题）。
    """
    from core import _admin, normalize_role, role_reject_detail
    from core import builtin_role_end, reload_role_end, ROLE_END_PROTECTED
    # 🔴 v475：这里原本是 `_admin(request)` **丢弃返回值**。v475 给本端点补审计时直接
    #    用了 `u.get("username")` ⇒ NameError ⇒ 「改登录端」直接 500。
    #    是 v475 的影子库探针抓到的（真机点不出这个按钮的那条路径最难自己想到）。
    u = _admin(request)
    tid = _perms_tenant_or_400()
    d = await request.json()
    role_name = str(d.get("role_name") or "").strip()
    if not role_name:
        raise HTTPException(400, "角色名不能为空")
    if not normalize_role(role_name):
        raise HTTPException(400, role_reject_detail(role_name))
    # 🔴 用 `bool(...)` 而不是 `d.get(k, 默认)`：前端漏传字段时**缺省即"不勾"**，
    #    而"不勾"会被下面的②拦住并给出中文原因 —— 比静默按 `True` 兜底安全得多
    #    （静默兜底正是"界面显示成功、实际没生效"的成因）。
    web = bool(d.get("allow_web"))
    mini = bool(d.get("allow_mini"))
    if not web and not mini:
        raise HTTPException(400, "「允许使用电脑端」与「允许使用手机端」至少要勾选一个 —— "
                                 "两个都不勾，这个角色的人将无法登录任何一端")
    if role_name in ROLE_END_PROTECTED and not web:
        raise HTTPException(400, "「%s」的电脑端不能关闭 —— 关掉之后您将无法进入后台把它改回来"
                            % role_name)
    if builtin_role_end(role_name) == {"web": web, "mini": mini}:
        db.delete_role_end(role_name)          # 与内置同值 ⇒ 不占行（= 恢复默认）
    else:
        db.save_role_end(role_name, web, mini)
    reload_role_end(tid)
    from core import role_end_is_custom
    # v475：改登录端同样留痕。🔴 这一项的后果比"能不能看某页"更隐蔽 ——
    #   两端都不勾会让人登不进任何一端（写端点已拦），单端关闭则会让该角色的人
    #   「打不开网页却能登小程序」而**毫无提示**，事后必须有据可查。
    _audit_role_change(u.get("username") or "", role_name, "改角色登录端",
                       "电脑端=%s 手机端=%s" % ("开" if web else "关", "开" if mini else "关"))
    return {"success": True, "role_name": role_name,
            "end": {"web": web, "mini": mini},
            "end_is_custom": role_end_is_custom(role_name, tid)}


@app.put("/api/role-permissions/rename")
async def rename_role(request: Request):
    """给**自定义角色**改名（v476）。

    🔴 为什么必须有它（不是"锦上添花"）：在没有它之前，想把「库管」改成「仓管」只能
    「新建一个 + 逐个改派员工 + 删掉旧的」。而**"删掉旧的"这一步正是 v475 才补上守卫的那一步**
    —— 也就是说，改名这件事在此之前**没有安全路径**，只能靠一个刚被修好的破坏性操作去凑。
    有了改名，这条路就不必再走了。

    · **只允许改自定义角色**（判据 `perm_guard.role_rename_plan`）：内置角色改名会让它
      与 `_DEFAULT_PERMS` 脱节 ⇒ 权限仍按旧名发放、新名谁都没有 ⇒ 造出一个"僵尸角色"。
    · **跨库两处都写**（租户库的 `role_permissions`/`role_end` + 主库的 `users`）；
      只写一处会留下"半改名"的尸体 ⇒ 那些账号当场全员 403（详见 `perm_guard.rename_custom_role`）。
    · 只改**本租户内**的账号 —— 别的客户的同名角色一个字都不动。
    ⚠️ `_admin` 在**函数体内** import（与同族 `delete_role_perms` / `save_role_perms_detail`
       同形）：本文件顶部也有一个同名 import，写成 `u = _admin(request)` 会绑到**模块级**那个，
       既与同族不一致，也让测试无法替换它。
    """
    from core import _admin
    u = _admin(request)
    tid = _perms_tenant_or_400()
    d = await request.json()
    f = str(d.get("from_role") or "").strip()
    t = str(d.get("to_role") or "").strip()
    new_name, why = perm_guard.role_rename_plan(tid, f, t)
    if not new_name:
        raise HTTPException(400, why)
    before = _role_user_counts(tid) or {}
    n_before = int((before.get(f) or {}).get("total") or 0)
    try:
        affected, primary, extra = perm_guard.rename_custom_role(tid, f, new_name)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, "改名没能完成：%s（请联系管理员确认角色配置是否一致）" % (e or "未知错误"))
    from core import reload_perms, reload_role_end
    reload_perms(tid)
    reload_role_end(tid)
    _audit_role_change(
        u.get("username") or "", f, "角色改名",
        "「%s」→「%s」，跟着改的账号 %d 个（主角色 %d / 兼任 %d）；改前占用 %d 人"
        % (f, new_name, affected, primary, extra, n_before))
    return {"success": True, "role_name": new_name, "affected_users": affected,
            "primary": primary, "extra": extra}


@app.get("/api/role-permissions/audit")
def get_role_perms_audit(request: Request, limit: int = 50, offset: int = 0,
                         log_type: str = "", who: str = "", role: str = "",
                         keyword: str = "", date_from: str = "", date_to: str = ""):
    """本租户**权限与授权变更**的留痕（v475 新增读取端点，v479 扩成「操作日志」模块）。

    🔴 为什么必须补这个**读取**端点（而不只是把写入口补上审计）：
       写审计之前本族 9 个端点里只有「新建角色」留痕；补齐之后又发现
       `erp_db.get_audit_logs` / `audit_log_search` 全仓**零调用方** ——
       只写不读 = "看起来做了权限审计，其实没人查得到"。补完写端点却不给读出口，
       等于把缺陷从「没记」换成「记了但看不见」，那还是**静默失效**。

    v479：从「页脚最近 30 条」升级为**独立日志模块**（前端「日志」按钮进入）——
      · 范围 = `perm_guard.PERM_LOG_TYPES` 白名单（权限与授权管理类变更）。
        🔴 不是 module='auth' 全量：生产实测 266 行 auth 里 256 行是登录/登出，
        全量展示会让"权限日志"里一条权限变更都看不到（详见 perm_guard 顶部注释）。
      · 筛选：操作人 / 操作类型 / 变更对象 / 关键词 / 起止日期 + limit/offset 分页；
      · 返回 `total`（**过滤后**总数）与 `types`（各类型计数，供筛选下拉显示）；
      · 🔴 **租户库 + 主库联合**：`/api/users/*`（给员工换角色/改登录范围/账号改名）
        在 `_TENANT_MASTER_PREFIXES` 里 ⇒ 审计落在**主库**，只读租户库会整段丢失
        "账号角色变更"（生产实测这些行只在主库有）；主库侧按 `user_tenants`
        收窄到本租户账号，别客户的一行都不过来看。
    """
    from core import _admin
    _admin(request)
    tid = _perms_tenant_or_400()      # 租户上下文；主库侧的账号类审计按它收窄到本租户
    try:
        n = int(limit or 50)
    except Exception:
        n = 50
    n = max(1, min(n, 200))
    try:
        off = int(offset or 0)
    except Exception:
        off = 0
    off = max(0, off)
    # 日期不做"猜"：格式不对就明说，绝不静默当成没筛（静默放宽 = 筛选形同虚设）。
    # 🔴 正则只查"长相反确"不够 —— `2026-13-01`（13 月）能过 `\d{4}-\d{2}-\d{2}`，
    #    却是个不存在的日子：放过去等于给一个永远筛不出东西的日期条件，还显示"筛选成功"。
    #    v479 探针实测抓到，故改用 strptime 真解析。
    from datetime import datetime as _dt
    for _d in (date_from, date_to):
        if _d:
            try:
                _dt.strptime(_d, "%Y-%m-%d")
            except ValueError:
                raise HTTPException(400, "日期要按「年-月-日」选真实日期，例如 2026-10-12")
    if log_type and log_type not in perm_guard.PERM_LOG_TYPE_KEYS:
        raise HTTPException(400, "未知的操作类型")
    items, total, type_counts = perm_guard.perm_audit_rows(
        tid, limit=n, offset=off, type_key=log_type, who=(who or "").strip(),
        role=(role or "").strip(), keyword=(keyword or "").strip(),
        date_from=(date_from or "").strip(), date_to=(date_to or "").strip())
    return {
        "items": items,
        "total": total,
        "returned": len(items),
        "limit": n,
        "offset": off,
        # 标签与计数都来自后端唯一实现（perm_guard）—— 前端不另维护一份中映射
        "types": [{"key": k, "label": lb, "count": int(type_counts.get(k, 0))}
                  for k, lb, _p, _k in perm_guard.PERM_LOG_TYPES],
    }


@app.delete("/api/role-permissions/end/{role_name}")
def reset_role_end(role_name: str, request: Request):
    """把某角色的登录端恢复为**内置默认**（= 删掉租户覆盖那一行）。"""
    from core import _admin, reload_role_end, role_end_map
    u = _admin(request)
    tid = _perms_tenant_or_400()
    # 🔴 取**租户覆盖**（`role_end_map`）而不是**生效值**（`role_end_for`，后者会把内置默认
    #    一起吐出来）—— 否则"本来就是默认、没配过"的情况也会被写成"之前电脑端=开"，
    #    审计里就会出现一条并不存在的改动。
    try:
        _prev = role_end_map(tid).get(role_name)
    except Exception:
        _prev = None
    db.delete_role_end(role_name)
    reload_role_end(tid)
    # v475：留痕。detail 记**恢复前是什么**（"恢复"这个动作本身没信息量，
    #   事后能回答的是"它之前被改成了什么、谁改的"）。
    _audit_role_change(u.get("username") or "", role_name, "恢复角色登录端为默认",
                       ("之前：电脑端=%s 手机端=%s" % ("开" if (_prev or {}).get("web") else "关",
                                                  "开" if (_prev or {}).get("mini") else "关"))
                        if isinstance(_prev, dict) else "之前：无本租户覆盖（本来就是默认）")
    return {"success": True}

@app.get("/api/role-permissions/detail")
def get_role_perms_detail(request: Request):
    """获取**本租户**所有角色的CRUD级权限详情（新格式 {module: [actions]}）"""
    # 同上：模块判定被豁免，所以这里必须用 `_admin`（按角色名）把住读权限。
    from core import _admin
    _admin(request)
    tid = _perms_tenant_or_400()
    from core import _DEFAULT_PERMS, _ALL_MODULES, _ALL_ACTIONS
    custom = db.get_all_role_permissions(tenant_id=tid) or {}
    all_roles = {}
    for role, perms in {**_DEFAULT_PERMS, **custom}.items():
        # Normalize to {module: {read:bool, create:bool, update:bool, delete:bool}}
        detail = {}
        for mod in _ALL_MODULES:
            if isinstance(perms, list):
                has_full = "*" in perms or mod in perms
                detail[mod] = {a: has_full for a in _ALL_ACTIONS}
            elif isinstance(perms, dict):
                mod_perms = perms.get(mod, perms.get("*", []))
                has_full = "*" in mod_perms if isinstance(mod_perms, list) else False
                detail[mod] = {a: has_full or a in (mod_perms if isinstance(mod_perms, list) else []) for a in _ALL_ACTIONS}
        all_roles[role] = {"modules": detail, "is_custom": role in custom}
    return {"roles": all_roles, "modules": _ALL_MODULES, "actions": _ALL_ACTIONS}

@app.post("/api/role-permissions/detail")
async def save_role_perms_detail(request: Request):
    """保存**本租户**角色的 CRUD 级权限（`{模块: [动作]}`）。

    🔴 v334（2026-09-30）补两处 —— 本端点此前是 v328 之后**唯一漏网**的写入口：
      ① **角色名校验缺失**。v328（2026-09-29）给旧端点 `POST /api/role-permissions` 补了
         `validate_role_name`，堵住「任意字符串落库 = 造角色后门」（拼错的名字会变成一行
         **永不命中**的死配置，还会进 `core.known_roles()` 摇身变成可派发的"合法角色"
         —— 派给谁，谁全员 403）。但本端点当时**没跟着补** ⇒ 后门原样留着。
         判据唯一实现 = `core.validate_role_name`（`allow_new=False`：只能改已存在的角色）。
      ② **形态收敛**。本端点与旧端点写同一行的同一列，收敛成同一形态才不会互相拍平
         （详见 `core.normalize_perms_shape` 的注释）。
    """
    from core import _admin, validate_role_name, normalize_perms_shape
    u = _admin(request)
    tid = _perms_tenant_or_400()
    d = await request.json()
    # `or ""` 而非默认值：调用方传 `null` 时 `.strip()` 会 AttributeError（500）
    role_name = str(d.get("role_name") or "").strip()
    permissions = d.get("permissions", {})  # {module: [actions]}
    if not role_name:
        raise HTTPException(400, "角色名不能为空")
    _ok, _why = validate_role_name(role_name, tid=tid)
    if not _ok:
        raise HTTPException(400, _why)
    _before = None
    try:
        _before = db.get_role_permissions(role_name)
    except Exception:
        _before = None
    _norm = normalize_perms_shape(permissions)
    db.save_role_permissions(role_name, _norm)
    from core import reload_perms, perms_change_summary
    reload_perms(tid)
    # 🔴 v475：**这是权限页真正在用的写入口**（模块 × 动作）⇒ 审计必须落在它身上。
    #   记**动作级**差异而不是「无变化」—— 老板最需要事后回答的正是
    #   「谁把哪个角色的哪个动作关掉了」（`_canon_perms` 只比模块集合，会把它误记成无变化）。
    _audit_role_change(u.get("username") or "", role_name, "保存角色权限（模块×动作）",
                       perms_change_summary(_before, _norm))
    return {"success": True, "message": f"角色'{role_name}'的CRUD权限已保存"}

def _manageable_user_ids(user):
    """调用者**可管理**的 user_id 集合。

    🔴 v254 安全修复：`users` / `user_tenants` 都是**主库全局表**，账号管理接口
    此前只判 `role in (admin,boss)`、不判归属 —— 任一租户的老板都能按 uid 改
    **其它租户乃至平台管理员**账号的密码/角色/状态 = 跨租户接管账号。
    范围 = 「与调用者同属至少一个租户的成员」。平台管理员返回 None（不设限）。
    取不到范围时返回空集合（fail-closed）。
    """
    from core import manageable_user_ids as _m
    return _m(user)


def _assert_user_manageable(request, uid: int):
    """账号级写操作的前置守卫：必须是 admin/boss，且目标账号在调用者企业范围内。"""
    from core import _admin
    u = _admin(request)
    scope = _manageable_user_ids(u)
    if scope is not None and int(uid) not in scope:
        raise HTTPException(403, "无权管理该账号：该账号不属于你所在的企业")
    return u


@app.put("/api/users/{uid}/role")
async def update_user_role(uid: int, request: Request):
    """修改用户的角色。

    v266 角色可叠加：`role` = **主角色**（单值、必填，语义与之前完全一致）；
    `roles` = **兼任角色**（可选，数组或逗号串；只**增加**权限，不改变主角色承载的
    单值语义）。两者都过 `core.normalize_role` 白名单。

    🔴 兼任角色里**任一非法值都整个拒绝（400）**，绝不静默丢弃 —— 静默丢弃正是
    「保存成功但没生效」这类最难查的故障（用户以为配好了，实际权限没动）。
    """
    from core import normalize_role, role_reject_detail
    u = _assert_user_manageable(request, uid)
    d = await request.json()
    # 🔴 2026-09-19：此前只校验非空，外部字符串原样写库 ⇒ 任何 admin/boss 都能造出新 admin/boss。
    #    白名单 = `core._DEFAULT_PERMS` + 本租户自定义角色（同一个 helper，两处写入口共用一份判据）。
    raw = d.get("role")
    new_role = normalize_role(raw)
    if not new_role:
        if not str(raw or "").strip():
            raise HTTPException(400, "角色不能为空")
        raise HTTPException(400, role_reject_detail(raw))
    # 兼任角色：数组 / 逗号串都收，去重，并去掉与主角色重复的项（重复项没有意义，
    # 留着会让界面显示「业务员（兼任：业务员）」这种噪音）。
    raw_extra = d.get("roles")
    if raw_extra is None:
        src = []
    elif isinstance(raw_extra, (list, tuple)):
        src = [str(x) for x in raw_extra]
    else:
        src = str(raw_extra).replace("；", ",").replace("，", ",").split(",")
    extras, seen = [], {new_role}
    for it in src:
        it = str(it or "").strip()
        if not it:
            continue
        r = normalize_role(it)
        if not r:
            raise HTTPException(400, role_reject_detail(it))
        if r not in seen:
            seen.add(r)
            extras.append(r)
    with db.get_db() as conn:
        # v328 G1：改角色时**顺便读回**该账号当前的登录端 —— 用来判断"要不要提醒老板对齐"。
        #   🔴 为什么端点要管这件事：`UPDATE` 只改 role/roles，`login_scope` 保持旧角色的值
        #      ⇒ 把「导购（仅网页端）」改成「业务员（仅小程序）」后，这个人**仍能登网页端**，
        #        与角色政策相悖，而界面上一声不吭（要等老板逛到员工档案页才发现）。
        #   🔴 为什么**不自动改**：v307 立的契约是「账号事实优先」—— 账号的端是既成事实
        #      （有人可能就是兼任两个角色、刻意要两端）。自动改 = 静默收回一个人的登录能力。
        #      ⇒ 本端点只把漂移**摆到台面上**（返回 drift 标记），由前端问一句、老板点头才改。
        # v479：同一行 SELECT 顺带读 `role`/`username` —— 给审计记「改前 → 改后」用
        #      （原来只记了 uid 与新角色，事后答不了"这个人原来是什么角色"）。
        row = conn.execute("SELECT login_scope, role, username FROM users WHERE id=?", (uid,)).fetchone()
        conn.execute("UPDATE users SET role=?, roles=? WHERE id=?", (new_role, ",".join(extras), uid))
        conn.commit()
    # 角色变更属敏感动作：原实现无审计。补上（谁把谁改成了什么角色）。
    # v479：审计行改成「操作日志模块能直接渲染」的形态 ——
    #   · `ref_id` 放**用户名**：变更对象是"人"，数字 uid 在业务上不可读；
    #   · `action` 收敛成「修改角色」（参数全部移进 detail），筛选/标签才归得进一类；
    #   · `detail` 记「改前 → 改后（含兼任）」—— 日志的核心承诺就是答得清"改成了什么、
    #     原来是什么"。
    try:
        _uname = (row["username"] if row is not None else "") or ("#%d" % uid)
        _old_role = (row["role"] if row is not None else "") or "（无角色）"
        db.audit_log(u.get("username") or "",
                     "修改角色",
                     "auth", _uname,
                     "「%s」：%s → %s%s" % (_uname, _old_role, new_role,
                                            "（兼任：" + "、".join(extras) + "）" if extras else ""))
    except Exception:
        pass
    try:
        from core import default_login_scope_for_role
        _tid = db.get_tenant_context()
        _dflt = default_login_scope_for_role(new_role, _tid)
        _cur = (row["login_scope"] if row else None) or ""
        _cur_norm = str(_cur).strip().lower()
    except Exception:
        _dflt, _cur_norm = "", ""
    return {
        "success": True, "role": new_role, "roles": extras,
        # 前端凭这三个字段决定要不要弹「按新角色对齐登录端？」
        "default_login_scope": _dflt,
        "login_scope": _cur_norm,
        "scope_drift": bool(_dflt and _cur_norm and _dflt != _cur_norm),
    }



@app.put("/api/users/{uid}/username")
async def update_user_username(uid: int, request: Request):
    """修改登录账号名（admin/boss，且目标账号须在调用者企业范围内）。

    v288（2026-09-27）：老板**代员工**改登录账号。
    此前只有本人自助（`PUT /api/auth/profile`）能改 —— 员工档案页的账号管理区
    有「重置密码 / 禁用账号 / 生成重置码」，**唯独没有改账号名**，于是"账号名建错了
    只能删了重建"（而删账号会连带丢掉报单配置与工资条链路）。

    本端点刻意做薄：权限闸 → 解析入参 → 审计。三种副作用（改 username / 同步 phone /
    同步未用重置码）全部收在 `db.user_rename`（唯一实现），本人自助那条路也调它。
    """
    u = _assert_user_manageable(request, uid)
    d = await request.json()
    # 字段名收两个：`new_username` 优先，`username` 作别名。
    # （不这么做的话，前端只要传错一个词，就是"提交成功但没改"的静默失败。）
    nu = d.get("new_username")
    if nu is None:
        nu = d.get("username")
    r = db.user_rename(uid, nu, actor=(u.get("username") or ""))
    if not r.get("success"):
        raise HTTPException(400, r.get("detail") or "修改失败")
    if r.get("changed"):
        db.audit_log(
            u.get("username") or "",
            "修改登录账号 %d: %s → %s" % (uid, r.get("old"), r.get("new"))
            + ("（手机号随账号同步）" if r.get("phone_synced") else "")
            + ("（未用重置码同步 %d 条）" % r["codes_synced"] if r.get("codes_synced") else ""),
            "auth", str(uid))
    return {"success": True, **r}


@app.post("/api/users/{uid}/password")
async def reset_user_password(uid: int, request: Request):
    """重置用户登录密码（admin/boss，且目标账号须在本企业范围内）。"""
    from core import _hpw, _validate_password
    _assert_user_manageable(request, uid)
    d = await request.json()
    pw = (d.get("password") or "").strip()
    # 🔴 v254：改用与「登录 / 改密」**同一套**口令策略。原为「至少 4 位」，
    # 比登录门槛（8 位且含字母数字）还低 ⇒ 管理员这条路径反而是最弱的口子。
    ok, msg = _validate_password(pw)
    if not ok:
        raise HTTPException(400, msg)
    with db.get_db() as conn:
        conn.execute("UPDATE users SET password_hash=? WHERE id=?", (_hpw(pw), uid))
        conn.commit()
    return {"success": True}


@app.post("/api/users/{uid}/reset-code")
async def issue_reset_code(uid: int, request: Request):
    """生成「忘记密码」一次性重置码（admin/boss）。

    2026-09-19：业务员 / 分销商 / 导购可能**只被允许登录小程序**、不分配网页端权限，
    而改密入口原本只在网页端首次登录时开一次（改过即永久关闭）→ 这类用户一旦
    忘记密码就只能让管理员代改，等于管理员知道员工密码。改成发码模式后：
    管理员只发一个码，**全程不知道员工最终设了什么密码**，责任边界清楚。

    流程：管理员在此生成 6 位码 → 线下发给员工 → 员工在小程序「忘记密码」页
    输码并自行设置新密码（`POST /api/auth/forgot-reset`，免登录）。

    码 30 分钟有效、一次性、错 5 次作废；生成新码会自动作废该用户旧码。
    实现与库的选择理由见 `password_reset.issue_code_for_user` 的 docstring。
    """
    u = _assert_user_manageable(request, uid)
    import password_reset as _pr
    result = _pr.issue_code_for_user(uid, created_by=(u.get("username") or ""))
    db.audit_log(u.get("username") or "", f"生成重置码 -> {result['username']}", "auth", str(uid))
    return result

@app.put("/api/users/{uid}/status")
async def set_user_status(uid: int, request: Request):
    """启用/禁用用户登录账号（admin/boss，且目标账号须在本企业范围内）。"""
    _assert_user_manageable(request, uid)
    d = await request.json()
    active = int(d.get("is_active", 0))
    if active not in (0, 1):
        raise HTTPException(400, "is_active 必须为 0 或 1")
    with db.get_db() as conn:
        conn.execute("UPDATE users SET is_active=? WHERE id=?", (active, uid))
        conn.commit()
    return {"success": True}


@app.put("/api/users/{uid}/login-scope")
async def set_user_login_scope(uid: int, request: Request):
    """设置账号的**登录范围**（v307）：`mini`=仅小程序 / `web`=仅网页端 / `both`=两端。

    🔴 只做「值收敛 + 落库 + 审计」，判据本身在 `core.login_scope_allows`（登录时裁决）。
    🔴 **禁止改自己的**：把自己设成「仅小程序」＝ 当场失去网页端入口，而**唯一有权限改回来
       的人正是自己** ⇒ 直接把账号锁死在门外（与「禁用自己账号」同族的自杀操作）。
       要改自己的范围，请由同企业的另一个管理员来改。
    """
    from core import normalize_login_scope as _norm_scope
    u = _assert_user_manageable(request, uid)
    if int(u.get("id") or 0) == int(uid):
        raise HTTPException(400, "不能修改自己的登录范围（改错会把您自己锁在门外），请由其他管理员修改")
    d = await request.json()
    raw = d.get("login_scope")
    if not str(raw or "").strip():
        raise HTTPException(400, "登录范围不能为空")
    scope = _norm_scope(raw, default=None)
    if not scope:
        raise HTTPException(400, "登录范围不合法：%s。可选：仅小程序（mini）、仅网页端（web）、两端（both）" % raw)
    with db.get_db() as conn:
        # v479：连旧范围一起读回来 —— 审计要能答"原来是什么"，只记新值等于只记了一半
        _old = conn.execute("SELECT login_scope, username FROM users WHERE id=?", (uid,)).fetchone()
        conn.execute("UPDATE users SET login_scope=? WHERE id=?", (scope, uid))
        conn.commit()
    try:
        _uname = (_old["username"] if _old is not None else "") or ("#%d" % uid)
        _before = (_old["login_scope"] if _old is not None else "") or "（未设置）"
        db.audit_log(u.get("username") or "", "修改登录范围", "auth", _uname,
                     "「%s」：%s → %s" % (_uname, _before, scope))
    except Exception:
        pass
    return {"success": True, "login_scope": scope}


@app.put("/api/users/{uid}/display-name")
async def set_user_display_name(uid: int, request: Request):
    """改账号的**显示名**（v317）。外部客户账号同时把 `external_ref` 一并对齐。

    🔴 为什么补这个写端：v308 建外部客户账号时把**客户名称**同时写进 `display_name` 与
       `external_ref`，但**没有任何接口能改**它们 —— 名字打错一个字的代价是
       「停用旧号 + 重建新号」（客户的登录账号跟着换，得重新通知他）。而这个名字正是
       「报单配置」下拉里显示、以及员工档案列表里显示的那一个。

    ⚠️ 只让**外部客户账号**改：员工账号的显示名与 `hr_employees.name` 是两套东西，
       在员工档案里改显示名会让「账号叫什么」与「档案叫什么」静默分叉
       （工资条、报单归属都按档案名走）。员工改名请走员工档案。
    """
    u = _assert_user_manageable(request, uid)
    d = await request.json()
    name = str((d or {}).get("display_name") or "").strip()
    if not name:
        raise HTTPException(400, "客户名称不能为空")
    if len(name) > 32:
        raise HTTPException(400, "客户名称最多 32 个字符")
    # 前置校验与写入必须在**同一个主库连接**里，否则会出现 TOCTOU：
    # 校验时是外部账号、写之前被改成员工账号 ⇒ 把员工账号的显示名改掉。
    from core import _master_db
    conn = _master_db()
    try:
        row = conn.execute("SELECT IFNULL(external_ref,'') AS ext FROM users WHERE id=?", (uid,)).fetchone()
        if not row:
            raise HTTPException(404, "账号不存在")
        if not str(row["ext"] or "").strip():
            raise HTTPException(400, "该账号不是外部客户账号 —— 员工改名请在员工档案里改")
        conn.execute("UPDATE users SET display_name=?, external_ref=? WHERE id=?", (name, name, uid))
        conn.commit()
    finally:
        conn.close()
    try:
        db.audit_log(u.get("username") or "", f"修改外部客户名称 {uid} -> {name}", "auth", str(uid))
    except Exception:
        pass
    return {"success": True, "display_name": name}


@app.get("/api/users")
def list_users(request: Request):
    """获取**本企业范围内**的用户（仅admin/boss可看）。

    🔴🔴 v317（2026-09-29）实测：**本路由永远不可达（死路由）**，不要在这里加字段。
       线上真正生效的是 `routers/platform.py::list_users`（同一路径 `GET /api/users`）——
       那个 router 以 `prefix="/api"` 在 `include_router` 阶段（本文件约 1012 行）注册，
       **早于**本函数的装饰器执行 ⇒ FastAPI 按注册顺序匹配，先命中即返回。
       实证（生产 curl，带 admin 凭证）：
         `GET /api/users` → `{"success":true,"data":[…11 条…],"total":11}`
       即 platform 那份的形状（`server.py` 这份回的是 `{"users": out}`），
       且返回字段里**没有 `external_ref` / `login_scope`** ⇒ 前端在这里加字段是白加。
       ⇒ 两个同路径实现并存是**缺陷**（应合并为一处）。收敛前请改 platform 那份。

    🔴 v254：`users` 是**主库全局表**，原实现返回**全部租户**的账号名册
    （用户名/姓名/角色/启用态跨租户泄漏）。改为按调用者所属租户过滤；
    平台管理员（独立名单表）不设限。`users`/`user_tenants` 都在主库 ⇒ 直连主库只读。
    """
    from core import _admin
    u = _admin(request)
    scope = _manageable_user_ids(u)
    con = db.sqlite3.connect("file:%s?mode=ro" % db.DB_PATH, uri=True)
    try:
        con.row_factory = db.sqlite3.Row
        # v308：`external_ref` 一并下发（非空 = 外部客户账号），员工档案据此列出「外部客户账号」。
        rows = con.execute("SELECT id, username, display_name, role, roles, is_active, login_scope, external_ref FROM users").fetchall()
    finally:
        con.close()
    if scope is not None:
        rows = [r for r in rows if r["id"] in scope]
    out = [dict(r) for r in rows]
    # v317（2026-09-29）：外部客户账号顺带给「可报对象数」。
    # 业务理由：开号 ≠ 能干活 —— 外部客户还要在「预报订单管理 › 报单配置」里配上门店，
    # 小程序下单里才有东西可选。不把这个数带出来，员工档案上「已开通」与「其实报不了单」
    # 长得一模一样（本次需求的原点就是这条静默落差）。
    # ⚠️ `report_mapping` 在**租户库** ⇒ 这里另开一次租户连接（`users` 走主库只读、已关闭）。
    # 查失败一律回落 0 **但不掩盖**：0 与「真没配」在界面上需要同样被提示（见前端提示条），
    # 所以这里只保证不 500，不假装有数据。
    try:
        _xids = [int(x["id"]) for x in out if str(x.get("external_ref") or "").strip()]
        _cnt = {}
        if _xids:
            with db.get_db() as _c:
                _q = ("SELECT external_user_id, COUNT(*) AS c FROM report_mapping "
                      "WHERE is_active=1 AND external_user_id IN (%s) GROUP BY external_user_id"
                      % ",".join("?" * len(_xids)))
                for _r in _c.execute(_q, tuple(_xids)).fetchall():
                    _cnt[int(_r["external_user_id"] or 0)] = int(_r["c"] or 0)
        for x in out:
            x["report_mapping_count"] = _cnt.get(int(x["id"]), 0)
    except Exception:
        for x in out:
            x["report_mapping_count"] = 0
    return {"users": out}

# ============================================================
# 用户管理
# ============================================================
@app.post("/api/auth/seed-users")
async def seed_test_users(request: Request):
    """Create demo users for different roles. Disabled in production (S1 fix)."""
    if ENV == "production":
        raise HTTPException(403, "seed-users is disabled in production")
    u = _admin(request)
    users = [
        ("boss","boss123","王老板","boss"),
        ("accountant","acc123","王会计","accountant"),
        ("sales","sales123","李业务","sales"),
    ]
    with db.get_db() as conn:
        for uname,pwd,dname,role in users:
            pwh = _hpw(pwd)
            existing = conn.execute("SELECT id FROM users WHERE username=?",(uname,)).fetchone()
            if not existing:
                conn.execute("INSERT INTO users (username,password_hash,display_name,role) VALUES (?,?,?,?)",(uname,pwh,dname,role))
        conn.commit()
    return {"success":True,"users":len(users)}

# ============================================================
# AI 团队 — 多角色对话入口
# ============================================================

_ROLES = {
    "dami": {"name": "大秘", "desc": "录客户/供应商/商品", "icon": "📋"},
    "accountant": {"name": "会计", "desc": "收款/付款/报表/催款", "icon": "💰"},
    "ops": {"name": "经营副驾", "desc": "库存预警/销售分析/日报", "icon": "📊"},
}

# ---- AI 可视化卡激活（Phase K，遗留死路）----
# 🔴 2026-09-24 核实：本块产出的 ```viz 围栏**前端已无解析器**（注释里的 renderVizCard 已不存在，
#   前端全仓 grep 无 `viz`），且前端**从不调用 /api/chat** ⇒ 本路径对用户零可见影响。
#   保留只为不惊动未知外部消费者；**不要再基于它加新功能**。
#   线上真正的「图表卡」走 `/api/ai/{loss,payroll,rebate,forecast}-card`，由前端 ResultCard 渲染。
_VIZ_KEYWORDS = {
    "profit": ["盈亏", "利润", "毛利", "赚", "赔", "亏损", "现金流", "盈利", "收益", "营收", "销售额", "卖了多少"],
    "anomaly": ["专属价", "异常价", "底价", "价格异常", "定价", "乱价", "低于底价"],
    "forecast": ["预测", "采购", "预报", "备货", "建议量", "该进", "补货"],
    "expiry": ["效期", "临期", "过期", "保质期", "批次", "快到期"],
}

def _viz_matched_type(text):
    for _t, _kws in _VIZ_KEYWORDS.items():
        if any(_kw in (text or "") for _kw in _kws):
            return _t
    return None

def _build_viz_block(text, role="dami"):
    """按业务场景用真实 ERP 数据生成 ```viz 代码块（或空串）。失败/无数据均安全返回空。"""
    _vt = _viz_matched_type(text)
    if not _vt:
        return ""
    try:
        if _vt == "profit":
            return _viz_profit()
        if _vt == "expiry":
            return _viz_expiry()
        # anomaly/forecast 依赖 sale_order_items（当前生产库=0），暂无真实数据，不发卡片避免噪声
        return ""
    except Exception as _e:
        print(f"[Viz] build failed: {_e}")
        return ""

def _viz_profit():
    _today = datetime.now()
    _mstart = _today.strftime("%Y-%m-01")
    _tstr = _today.strftime("%Y-%m-%d")
    _s = db.report_sales_summary(_mstart, _tstr)
    _rev = _s.get("total_amount") or 0
    _cnt = _s.get("count") or 0
    _disc = _s.get("total_discount") or 0
    _kpis = []
    if _rev:
        _kpis.append({"label": "本月营收", "val": f"¥{_rev:,.0f}", "delta": "", "dir": "up"})
    if _cnt:
        _kpis.append({"label": "订单数", "val": str(_cnt), "delta": "", "dir": "up"})
    if _disc:
        _kpis.append({"label": "折扣", "val": f"¥{_disc:,.0f}", "delta": "", "dir": "down"})
    if not _kpis:
        return ""  # 无真实营收数据，不发空卡
    _card = {"type": "profit", "title": "本月经营快报", "tag": _tstr, "kpis": _kpis, "spark": []}
    return "\n\n```viz\n" + json.dumps(_card, ensure_ascii=False) + "\n```\n"

def _viz_expiry():
    _today = datetime.now()
    _rows = db.get_expiring_soon(14)
    _items = []
    for _r in _rows or []:
        _ed = _r.get("expiry_date") or ""
        if not _ed:
            continue
        try:
            _dleft = (datetime.strptime(_ed, "%Y-%m-%d") - _today).days
        except Exception:
            continue
        if _dleft < 0:
            continue
        _pct = max(0, min(100, int(_dleft / 14 * 100)))
        _items.append({"product": _r.get("name") or "商品", "left": f"{_dleft}天", "pct": _pct})
    if not _items:
        return ""  # 无临期，正常情况不发卡
    _card = {"type": "expiry", "title": "效期预警（14天内）", "tag": _today.strftime("%Y-%m-%d"), "rows": _items[:8]}
    return "\n\n```viz\n" + json.dumps(_card, ensure_ascii=False) + "\n```\n"


@app.post("/api/chat")
async def ai_chat(request: Request):
    """AI团队统一对话入口 — 本地CRUD → Hermes工具 → AI对话 三级递进"""
    u = _auth(request)
    # v945：把触发本次 AI 操作的真人注入上下文，供留痕写入「AI（真人姓名）」
    try:
        from ai_engine import set_ai_owner
        set_ai_owner(u.get("id"))
    except Exception:
        pass
    data = await request.json()
    text = data.get("text", "").strip()
    role = data.get("role", "dami")

    # Server-side AI mode enforcement
    ai_mode = db.get_ai_mode()
    if ai_mode == "disabled":
        return {"reply": "AI功能已被管理员禁用。", "action": None, "cost": {}, "suggestions": []}

    if not text:
        return {"reply": f"我是{_ROLES.get(role,{}).get('name','AI')}，请说点什么"}

    # 第1级：本地规则（0 token，处理"录客户""开单"等CRUD操作）
    from dami import handle_message as dami_handle
    from accountant import handle_message as acc_handle
    from ops_manager import handle_message as ops_handle
    handlers = {"dami": dami_handle, "accountant": acc_handle, "ops": ops_handle}
    handle = handlers.get(role, dami_handle)
    result, tool_result, cost, suggestions = handle(str(u['id']), text, role)
    # 只有本地执行了具体操作（录客户/开单等）才直接返回
    if result and tool_result:
        return {"reply": result, "action": tool_result, "cost": cost, "suggestions": suggestions or []}

    # Readonly mode: block AI agent execution, only allow local CRUD
    if ai_mode == "readonly":
        return {"reply": "AI处于只读模式，不支持此操作。请手动操作或联系管理员切换模式。", "action": None, "cost": {}, "suggestions": []}

    # 流式分支（H3 本仓可控部分）：小程序/Web 端逐字呈现。
    # 默认不流式（仍返回 {"reply":...} JSON，现有客户端零影响）；仅当显式 stream=true 才走 StreamingResponse。
    # 兼容两种传参：body {"stream":true} 或 query ?stream=true/1/yes（后者便于 curl/EventSource 调用）
    if data.get("stream") or str(request.query_params.get("stream", "")).lower() in ("1", "true", "yes"):
        from hermes_core import stream_chunks_for
        return StreamingResponse(
            stream_chunks_for(text, role),
            media_type="text/plain; charset=utf-8",
        )

    # 第2级：Hermes Agent（20个工具，处理"今天销售多少""库存预警""应收逾期"等查询分析）
    try:
        from hermes_core import call_hermes_agent
        hermes_reply, hermes_tool, hermes_cost = call_hermes_agent(text, role)
        if hermes_reply and hermes_reply != "处理完成":
            _viz = _build_viz_block(text, role)
            return {"reply": (hermes_reply + _viz) if _viz else hermes_reply, "action": hermes_tool, "cost": hermes_cost, "suggestions": suggestions or []}
    except Exception as e:
        print(f"[Chat] Hermes failed: {e}")

    # 如果本地有实质性结果（不是"好的我帮你查查"这种空话），返回它
    if result and tool_result is not None:
        return {"reply": result, "action": tool_result, "cost": cost, "suggestions": suggestions or []}

    # 第3级：AI 自由对话（兜底）
    try:
        from ai_engine import chat_ai
        role_info = _ROLES.get(role, _ROLES["dami"])
        system_prompt = f"你是Hergent ERP的{role_info['name']}，{role_info['desc']}。用中文简短回复，不超过200字。"
        ai_reply = chat_ai([
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": text}
        ])
        _viz = _build_viz_block(text, role)
        _reply = ai_reply or f"我是{role_info['name']}，请再说一遍？"
        return {"reply": (_reply + _viz) if _viz else _reply, "action": None, "cost": {"mode": "ai"}, "suggestions": []}
    except Exception as e:
        print(f"[Chat] AI fallback failed: {e}")
        return {"reply": f"我是{_ROLES.get(role,{}).get('name','AI')}，暂时连不上服务器。请检查网络后重试。", "action": None, "cost": {}, "suggestions": []}

@app.post("/api/correct")
async def ai_correct(request: Request):
    """纠正AI错误"""
    u = _auth(request)
    if db.get_ai_mode() == "disabled":
        return {"reply": "AI功能已被管理员禁用。"}
    data = await request.json()
    from dami import handle_correction
    reply = handle_correction(str(u['id']), data.get("original", ""), data.get("params", {}))
    return {"reply": reply}

@app.get("/api/ai/loss-card")
async def ai_loss_card(request: Request):
    """M4 经营卡：聚合真实货损数据，返回 ResultCard 契约对象（只读，绝不 500）。

    前端在识别到货损意图时并行 fetch 该接口，命中即把真实数据渲染成
    m.card（复用 M1 已建的卡片渲染），使借鉴点①（对话+产物双栏）从示例变真用。
    租户上下文由中间件 _auth 自动设置，本接口只读聚合，安全。
    """
    u = _auth(request)
    if db.get_ai_mode() == "disabled":
        return {"card": None, "reason": "ai_disabled"}
    try:
        from datasource_adapter import get_business_adapter
        adapter = get_business_adapter(db.get_tenant_context())

        ws = adapter.get_wastage_summary(30)
        scan = adapter.get_expiry_scan(0)  # 0 = 全部仓库

        total_loss = round(ws.get("total_loss") or 0, 2)
        total_count = ws.get("total_count") or 0
        at_risk = round(scan.get("total_at_risk_value") or 0, 2)
        # v156 B：区分「真零」与「没数据」—— 铁律「0 只是个 0，不是真安全」。
        #   scan_expiry 的 SQL 带 `expiry_date != ''`，会把没录到期日的批次整体排除，
        #   于是「效期全空」反而算出 at_risk=0，旧判据据此渲染成全绿「库存健康」。
        unscanned = int(scan.get("unscanned_batches") or 0)
        expiry_complete = unscanned == 0
        # v157：口径跟随后端返回的 tier 清单（scan_expiry 按配方 threshold_days 分档），
        #   本文件不再自己写一份档位字面量 —— 否则改口径要改两处、必漏一处。
        _summ = scan.get("summary") or {}
        _risk_tiers = tuple(scan.get("risk_tiers") or ("expired", "red", "orange"))
        _watch_tiers = tuple(scan.get("watch_tiers") or ("yellow",))
        risk_batches = sum(int((_summ.get(t) or {}).get("count") or 0) for t in _risk_tiers)
        watch_batches = sum(int((_summ.get(t) or {}).get("count") or 0) for t in _watch_tiers)
        watch_value = round(scan.get("total_watch_value") or 0, 2)
        thr = int(scan.get("threshold_days") or 7)
        watch_hi = max(thr, 14)

        metrics = [
            {"label": "近 30 天货损", "value": f"¥{total_loss:,.0f}",
             "tone": "bad" if total_loss > 0 else "neutral"},
            {"label": "报损单数", "value": f"{total_count}", "tone": "neutral"},
            {"label": "临期风险值", "value": f"¥{at_risk:,.0f}",
             "hint": f"已过期 + {thr} 天内到期",
             "tone": "warn" if at_risk > 0 else ("neutral" if not expiry_complete else "good")},
            {"label": "临期批次", "value": f"{risk_batches}",
             "hint": f"{thr} 天内到期（含已过期）",
             "tone": "warn" if risk_batches > 0 else ("neutral" if not expiry_complete else "good")},
        ]
        # v157：「仅关注」档（threshold+1 ~ 14 天）单独摆出来。它不计入临期风险值，
        #   但**不许消失** —— 否则用户会以为这批货根本不存在（又一个「降级即抹掉」陷阱）。
        if watch_batches > 0:
            metrics.append({
                "label": f"仅关注({thr + 1}~{watch_hi}天)",
                "value": f"{watch_batches} 批 / ¥{watch_value:,.0f}",
                "tone": "neutral",
                "hint": "不计入临期风险值",
            })
        # 效期数据不全时，把「扫不到」显式摆出来，而不是让它消失在 0 里
        if not expiry_complete:
            metrics.append({"label": "未录效期批次", "value": f"{unscanned}",
                            "tone": "warn", "hint": "临期预警扫不到"})

        points = []
        for p in (ws.get("top_products") or [])[:3]:
            name = p.get("product_name") or f"商品#{p.get('product_id')}"
            loss = round(p.get("total_loss") or 0, 2)
            qty = p.get("total_qty") or 0
            tone = "bad" if loss >= 1000 else ("warn" if loss >= 200 else "neutral")
            points.append({
                "text": f"{name}：损失 ¥{loss:,.0f}（{qty} 件）",
                "tone": tone,
            })
        if not points:
            # v156 B：无报损单 ≠ 货损可控 —— 先看效期数据是否完整，不再一律报「绿」
            if expiry_complete:
                points.append({"text": "近 30 天没有已审批报损单，在库批次效期已录全。", "tone": "neutral"})
            else:
                points.append({"text": f"{unscanned} 个在库批次没录到期日，临期预警扫不到 —— "
                                        "别把它当成「没有临期风险」。", "tone": "warn"})

        trend = sorted(ws.get("daily_trend") or [], key=lambda x: x.get("date", ""))
        series = [round((t.get("loss") or 0), 0) for t in trend[-7:]]

        # M2：货损一卡双图 —— 近 7 日趋势（折线）+ 货损构成（环形）。
        #   构成取 Top 商品，余额归「其他」⇒ 环形恒为 100%，且与「近 30 天货损」自洽。
        _segs, _top_sum = [], 0.0
        for _p in (ws.get("top_products") or [])[:4]:
            _lv = round(_p.get("total_loss") or 0, 0)
            if _lv <= 0:
                continue
            _segs.append({"label": _p.get("product_name") or f"商品#{_p.get('product_id')}", "value": _lv})
            _top_sum += _lv
        _rest = round(total_loss - _top_sum, 0)
        if _rest > 0:
            _segs.append({"label": "其他", "value": _rest})
        _charts = [{"kind": "mini", "caption": "近 7 日货损(元)", "series": series}]
        if len(_segs) >= 2:
            _charts.append({"kind": "donut", "caption": "货损构成(元)", "segments": _segs})

        top_name = (ws.get("top_products") or [{}])[0].get("product_name")
        # v157：临期口径 = 配方阈值，必须写在人话里，否则用户无法判断「风险值」算了哪一批。
        _watch_note = (f"另有 {watch_batches} 个批次在 {thr + 1}~{watch_hi} 天区间，"
                       f"属「仅关注」（¥{watch_value:,.0f}），不计入风险值。"
                       if watch_batches > 0 else "")
        if total_loss > 0:
            summary = (f"近 30 天已审批货损 ¥{total_loss:,.0f}（{total_count} 单）"
                       + (f"，最严重为 {top_name}。" if top_name else "。"))
            if not expiry_complete:
                summary += f"另有 {unscanned} 个在库批次没录到期日，临期风险未纳入统计。"
            summary += f"临期口径按配方 {thr} 天。" + _watch_note
        elif not expiry_complete:
            # v156 B：绝不能把「没录数据」说成「库存健康」
            summary = (f"近 30 天没有已审批报损单，但 {unscanned} 个在库批次没录到期日，"
                       "临期风险还查不出来 —— 这不等于库存健康。")
        else:
            summary = f"近 30 天没有已审批报损单，在库批次效期已录全（临期口径按配方 {thr} 天）。"
            summary += _watch_note

        card = {
            "type": "loss",
            "title": "近 30 天货损核算（真实数据）",
            "source": "数据来源：报损审批单 + 库存效期表（近 30 天）",
            "summary": summary,
            "metrics": metrics,
            "points": points,
            "status": "draft",
            "chart": _charts,
            "actions": [
                {"key": "adopt", "label": "采纳建议", "primary": True},
                {"key": "detail", "label": "查看明细"},
                {"key": "forward", "label": "转发"},
                {"key": "reject", "label": "驳回"},
            ],
        }
        return {"card": card}
    except Exception as e:
        print(f"[loss-card] failed: {e}")
        return {"card": None, "reason": "compute_error"}


@app.get("/api/ai/payroll-card")
async def ai_payroll_card(request: Request):
    """M4 经营卡：聚合真实工资/提成数据，返回 ResultCard 契约（只读，绝不 500）。

    复用 loss-card 范式：前端识别到工资/提成/算工资意图时并行 fetch，
    命中即把真实数据渲染成 m.card（复用 M1 已建卡片渲染）。租户上下文由
    _auth 自动设置，本接口只读聚合 calculate_commissions()，安全降级。
    """
    u = _auth(request)
    if db.get_ai_mode() == "disabled":
        return {"card": None, "reason": "ai_disabled"}
    try:
        from datasource_adapter import get_business_adapter
        adapter = get_business_adapter(db.get_tenant_context())
        rows = adapter.get_commissions()  # 当期月，只读
        total_commission = round(sum((r.get("commission") or 0) for r in rows), 2)
        total_sales = round(sum((r.get("sales") or 0) for r in rows), 2)
        headcount = len(rows)
        avg_commission = round(total_commission / headcount, 2) if headcount else 0

        metrics = [
            {"label": "本月提成", "value": f"¥{total_commission:,.0f}", "tone": "neutral"},
            {"label": "提成人数", "value": f"{headcount}", "tone": "neutral"},
            {"label": "销售总额", "value": f"¥{total_sales:,.0f}", "tone": "neutral"},
            {"label": "人均提成", "value": f"¥{avg_commission:,.0f}", "tone": "neutral"},
        ]

        points = []
        for r in rows[:3]:
            name = r.get("name") or "员工"
            commission = round(r.get("commission") or 0, 2)
            sales = round(r.get("sales") or 0, 2)
            rate = r.get("rate_pct") or 0
            tone = "good" if commission > 0 else "warn"
            points.append({
                "text": f"{name}：提成 ¥{commission:,.0f}（销售额 ¥{sales:,.0f}，{rate}% 档）",
                "tone": tone,
            })
        if not points:
            points.append({"text": "本月暂无员工提成记录，请先维护提成规则与销售归属。", "tone": "warn"})

        series = [round((r.get("commission") or 0), 0) for r in rows[:7]]
        if total_commission > 0:
            summary = (f"本月 {headcount} 名员工合计提成 ¥{total_commission:,.0f}，"
                       f"销售总额 ¥{total_sales:,.0f}。")
        else:
            summary = "本月暂无已核算的提成数据。"

        card = {
            "type": "payroll",
            "title": "本月工资提成核算（真实数据）",
            "source": "数据来源：销售订单(已签收) + 员工提成方案（本月）",
            "summary": summary,
            "metrics": metrics,
            "points": points,
            "status": "draft",
            "chart": {"kind": "mini", "caption": "Top 员工提成(元)", "series": series},
            "actions": [
                {"key": "adopt", "label": "采纳建议", "primary": True},
                {"key": "detail", "label": "查看明细"},
                {"key": "forward", "label": "转发"},
                {"key": "reject", "label": "驳回"},
            ],
        }
        return {"card": card}
    except Exception as e:
        print(f"[payroll-card] failed: {e}")
        return {"card": None, "reason": "compute_error"}


@app.get("/api/ai/rebate-card")
async def ai_rebate_card(request: Request):
    """M4 经营卡：聚合真实返利进度，返回 ResultCard 契约（只读，绝不 500）。

    复用 loss-card 范式：前端识别到返利/算返利意图时并行 fetch，命中即把
    真实数据渲染成 m.card。本接口只读聚合 get_rebate_progress()，安全降级。
    """
    u = _auth(request)
    if db.get_ai_mode() == "disabled":
        return {"card": None, "reason": "ai_disabled"}
    try:
        from datasource_adapter import get_business_adapter
        adapter = get_business_adapter(db.get_tenant_context())
        contracts = adapter.get_rebate_progress()  # 未结合同 + 当年已达成，只读
        # v112 R8：预计返利按阶梯累进算法（tiers_json 逐档累乘），无阶梯才退回 rebate_pct 线性
        from domain.rebate_calc import calc_contract_amount
        total_target = round(sum((c.get("target_amount") or 0) for c in contracts), 2)
        total_achieved = round(sum((c.get("achieved") or 0) for c in contracts), 2)
        total_rebate = round(sum(calc_contract_amount(c, c.get("achieved") or 0)
                                 for c in contracts), 2)
        count = len(contracts)

        metrics = [
            {"label": "未结合同", "value": f"{count}", "tone": "neutral"},
            {"label": "目标总额", "value": f"¥{total_target:,.0f}", "tone": "neutral"},
            {"label": "已达成", "value": f"¥{total_achieved:,.0f}", "tone": "good"},
            {"label": "预计返利", "value": f"¥{total_rebate:,.0f}", "tone": "neutral"},
        ]

        points = []
        for c in contracts[:3]:
            name = c.get("customer_name") or "客户"
            target = c.get("target_amount") or 0
            achieved = c.get("achieved") or 0
            pct = round(achieved / target * 100, 1) if target else 0
            tone = "good" if pct >= 100 else ("warn" if pct >= 60 else "neutral")
            points.append({
                "text": f"{name}：达成 ¥{achieved:,.0f}/{target:,.0f}（{pct}%）",
                "tone": tone,
            })
        if not points:
            points.append({"text": "暂无未结返利合同，返利已结清或尚未录入。", "tone": "good"})

        top = contracts[:7]
        series = [round((c.get("achieved") or 0), 0) for c in top]
        labels = [((c.get("customer_name") or "客户"))[:6] for c in top]
        if count > 0:
            summary = (f"共 {count} 份未结返利合同，目标 ¥{total_target:,.0f}，"
                       f"已达成 ¥{total_achieved:,.0f}，预计返利 ¥{total_rebate:,.0f}。")
        else:
            summary = "当前无未结返利合同。"

        card = {
            "type": "rebate",
            "title": "返利进度核算（真实数据）",
            "source": "数据来源：返利合同 + 客户当年销售额",
            "summary": summary,
            "metrics": metrics,
            "points": points,
            "status": "draft",
            "chart": {"kind": "bar", "caption": "Top 客户已达成(元)", "series": series, "labels": labels},
            "actions": [
                {"key": "adopt", "label": "采纳建议", "primary": True},
                {"key": "detail", "label": "查看明细"},
                {"key": "forward", "label": "转发"},
                {"key": "reject", "label": "驳回"},
            ],
        }
        return {"card": card}
    except Exception as e:
        print(f"[rebate-card] failed: {e}")
        return {"card": None, "reason": "compute_error"}


@app.get("/api/ai/forecast-card")
async def ai_forecast_card(request: Request):
    """P0-4 预报订单卡：当前报单周期已报/未报单元 + 总订量/金额 + 近7日报单趋势。
    复用 scheduler._forecast_reminder_state（当前租户上下文，只读）。无开放周期 → card null 静默降级。"""
    u = _auth(request)
    if db.get_ai_mode() == "disabled":
        return {"card": None, "reason": "ai_disabled"}
    try:
        from datasource_adapter import get_business_adapter
        adapter = get_business_adapter(db.get_tenant_context())
        st = adapter.get_forecast_state()
        if not st:
            return {"card": None, "reason": "no_open_period"}
        p = st["period"]
        missing = st["missing"]
        reported = st["reported"]
        tot = st["totals"]
        trend = st.get("trend", [])
        top_units = st.get("top_units", [])
        metrics = [
            {"label": "已报单元", "value": f"{tot.get('units') or 0}", "tone": "good" if (tot.get('units') or 0) > 0 else "neutral"},
            {"label": "总订量", "value": f"{tot.get('qty') or 0} 件", "tone": "neutral"},
            {"label": "下单金额", "value": f"¥{(tot.get('amount') or 0):,.0f}", "tone": "neutral"},
            {"label": "未报单元", "value": f"{len(missing)}", "tone": "warn" if missing else "good"},
        ]
        points = []
        if top_units:
            points.append({"text": "本期待报 TOP：" + "；".join(f"{n} {q}件" for n, q in top_units), "tone": "neutral"})
        if missing:
            points.append({"text": f"还差 {len(missing)} 个单元未报：{'、'.join(missing[:8])}" + (" 等" if len(missing) > 8 else ""), "tone": "warn"})
        else:
            points.append({"text": f"本期 {len(reported)} 个单元已全部报单。", "tone": "good"})
        summary = (f"本期已报 {tot.get('units') or 0} 个单元 · 总订量 {tot.get('qty') or 0} 件 · ¥{(tot.get('amount') or 0):,.0f}"
                   + (f"，还有 {len(missing)} 个单元未报" if missing else "，已全部提交"))
        card = {
            "type": "forecast",
            "title": f"预报订单 · {p.get('name', '')}",
            "summary": summary,
            "metrics": metrics,
            "points": points,
            "status": "draft",
            "chart": {"kind": "mini", "caption": "近 7 日报单量(件)", "series": trend},
            "source": "预报提交 + 期次（forecast_submissions / forecast_periods）",
            "actions": [{"key": "detail", "label": "查看明细"}],
        }
        return {"card": card}
    except Exception as e:
        print(f"[forecast-card] failed: {e}")
        return {"card": None, "reason": "compute_error"}


@app.get("/api/datasources/business-source")
async def business_source_get(request: Request):
    """当前租户激活的业务数据源 + 可用清单（副驾能力中心展示用）。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    from datasource_adapter import get_business_source, list_sources
    return {"active": get_business_source(tid), "available": list_sources()}


@app.post("/api/datasources/business-source")
async def business_source_set(request: Request):
    """切换当前租户业务数据源。Phase1 仅允许切回 local（kingdee/excel 规划中）。"""
    u = _auth(request)
    tid = db.get_tenant_context()  # 请求用户所属租户，天然隔离
    try:
        body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
    except Exception:
        body = {}
    source = (body or {}).get("source", "")
    from datasource_adapter import set_business_source, get_business_source
    try:
        set_business_source(tid, source)
    except ValueError as e:
        return {"success": False, "error": str(e), "active": get_business_source(tid)}
    return {"success": True, "active": get_business_source(tid)}


@app.get("/api/ai/daily-log")
async def ai_daily_log(request: Request, days: int = 30):
    """P0-② 每日经营日志：返回最近 N 天关键经营指标快照（只读，绝不 500）。

    供副驾跨会话回忆「昨天/上周」真实数字（8:05 简报落库 daily_logs）。租户上下文由
    _auth 自动设置，本接口只读查询，安全降级返回空列表。
    """
    u = _auth(request)
    if db.get_ai_mode() == "disabled":
        return {"logs": [], "reason": "ai_disabled"}
    try:
        days = max(1, min(int(days), 90))
    except Exception:
        days = 30
    try:
        return {"logs": db.get_daily_logs(days)}
    except Exception as e:
        print(f"[daily-log] failed: {e}")
        return {"logs": [], "reason": "error"}


@app.get("/api/ai/profile")
async def ai_profile(request: Request):
    """P1-⑥ 客户画像：聚合经营规模 + 近30天关键指标，供副驾"开口就懂这家客户"。只读。"""
    u = _auth(request)
    if db.get_ai_mode() == "disabled":
        return {"profile": "", "reason": "ai_disabled"}
    try:
        parts = []
        # 经营规模
        try:
            with db.get_db() as c:
                cust_n = c.execute("SELECT COUNT(*) FROM contacts WHERE type IN ('customer','both') AND is_active=1").fetchone()[0]
            if cust_n:
                parts.append(f"客户 {cust_n} 家")
        except Exception as e:
            print(f"[profile] cust count error: {e}")
        try:
            with db.get_db() as c:
                prod_n = c.execute("SELECT COUNT(*) FROM products WHERE is_active=1").fetchone()[0]
            if prod_n:
                parts.append(f"商品 {prod_n} 个")
        except Exception as e:
            print(f"[profile] prod count error: {e}")
        # 近30天经营画像（来自每日简报日志 daily_logs）
        try:
            by_metric = {}
            for l in (db.get_daily_logs(30) or []):
                by_metric.setdefault(l["metric"], []).append(l["value"])
            loss = by_metric.get("loss_amount") or []
            if loss:
                avg = sum(loss) / len(loss)
                if avg > 0:
                    parts.append(f"近30天日均货损 ¥{avg:,.0f}")
            risk = by_metric.get("loss_risk_items") or []
            if risk and risk[-1] > 0:
                # v156 B：该指标口径已由「全部纳扫批次」修正为「临期批次数」，标签同步
                parts.append(f"当前临期批次 {int(risk[-1])} 个")
            achieved = by_metric.get("rebate_achieved") or []
            if achieved and achieved[-1] > 0:
                parts.append(f"当年返利已达成 ¥{achieved[-1]:,.0f}")
        except Exception as e:
            print(f"[profile] log error: {e}")
        return {"profile": "，".join(parts)}
    except Exception as e:
        print(f"[profile] failed: {e}")
        return {"profile": "", "reason": "error"}


# ============================================================
# AI 副驾「角色定位」多租户配置（2026-08-21）
# ============================================================
@app.get("/api/ai/role-catalog")
async def ai_role_catalog(request: Request):
    """v319（L2）：角色能力三轴的可选项 —— 技能包 / 数据范围 / 权限档。

    🔴 目录由**后端**下发，前端不写死：技能包 id 必须与 Hermes 运行时 skills 目录同名，
       写死在前端就会在"Hermes 加了新技能包"时静默缺项（用户勾不到 = 以为没有这个能力）。
    """
    _auth(request)
    from ai_roles import SKILL_CATALOG, DATA_SCOPE_CATALOG, GUARD_CATALOG
    return {"skills": SKILL_CATALOG, "data_scope": DATA_SCOPE_CATALOG, "guards": GUARD_CATALOG}


@app.get("/api/ai/roles")
async def ai_roles_list(request: Request):
    """列出当前租户全部团队（含内置5角色与自定义）。前端按 is_active 过滤展示。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    from ai_roles import list_roles
    return {"roles": list_roles(tid)}


@app.post("/api/ai/roles")
async def ai_roles_create(request: Request):
    """老板新建自定义角色（built_in=0）。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    try:
        body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
    except Exception:
        body = {}
    body = body or {}
    if not (body.get("name") or "").strip():
        return {"success": False, "error": "角色名不能为空"}
    from ai_roles import create_role
    rid = create_role(tid, body)
    return {"success": True, "role_id": rid}


@app.put("/api/ai/roles/{role_id}")
async def ai_roles_update(request: Request, role_id: str):
    """编辑角色：内置仅可改 is_active；自定义可改全部字段。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    try:
        body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
    except Exception:
        body = {}
    body = body or {}
    from ai_roles import update_role
    ok = update_role(tid, role_id, body)
    return {"success": ok, "error": "角色不存在" if not ok else None}


@app.delete("/api/ai/roles/{role_id}")
async def ai_roles_delete(request: Request, role_id: str):
    """删除自定义角色（内置不可删）。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    from ai_roles import delete_role
    ok = delete_role(tid, role_id)
    return {"success": ok, "error": "仅可删除自定义角色" if not ok else None}


@app.post("/api/ai/roles/seed")
async def ai_roles_seed(request: Request):
    """手动触发种子初始化（幂等；force=True 重种）。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    try:
        body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
    except Exception:
        body = {}
    body = body or {}
    from ai_roles import seed_roles
    seeded = seed_roles(tid, force=bool(body.get("force")))
    return {"success": True, "seeded": seeded}


# ===== 角色头像（与桌面版一致：每个角色一张自定义头像，256x256 正方形 PNG）=====
@app.get("/api/ai/roles/{role_id}/avatar")
def ai_role_avatar_get(role_id: str, request: Request):
    """公开读取角色自定义头像（供 <img> 引用，无需鉴权，类似 /uploads 图片）。无则 404。"""
    tid = db.get_tenant_context()
    from ai_roles import get_role_avatar_bytes, find_role_avatar_fallback
    data = get_role_avatar_bytes(tid, role_id) if tid else None
    if not data:
        # 无租户上下文（<img> 无法携带 token）时回退到已落盘头像
        data = find_role_avatar_fallback(role_id)
    if not data:
        return Response(status_code=404)
    return Response(content=data, media_type="image/png")


@app.post("/api/ai/roles/{role_id}/avatar")
async def ai_role_avatar_upload(role_id: str, request: Request):
    """上传/覆盖角色自定义头像。body: {filename, data(base64 PNG)}。服务端信任前端已裁剪为 256x256。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    try:
        d = await request.json()
    except Exception:
        return JSONResponse(error_envelope(400, "请求体解析失败", "BAD_JSON"), status_code=400)
    from upload_security import validate_image_upload
    try:
        png_bytes = validate_image_upload(d.get("filename") or f"{role_id}.png", d.get("data", ""))
    except Exception as e:
        return JSONResponse(error_envelope(400, "头像校验失败：" + str(e), "BAD_AVATAR"), status_code=400)
    from ai_roles import set_role_avatar
    url = set_role_avatar(tid, role_id, png_bytes)
    return {"success": True, "url": url}


@app.delete("/api/ai/roles/{role_id}/avatar")
def ai_role_avatar_delete(role_id: str, request: Request):
    """移除角色自定义头像，回退到 emoji/preset。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    from ai_roles import delete_role_avatar
    delete_role_avatar(tid, role_id)
    return {"success": True}


# ===== 连接手机：Hermes 官方通道（应用凭证 + 长连接 + 配对码审批）=====
@app.get("/api/ai/channels/config")
async def ai_channels_config_get(request: Request):
    """取本租户渠道总览：平台定义 + 凭证掩码 + 网关/平台连接态。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    from ai_channels import channel_view
    return channel_view(tid)


@app.put("/api/ai/channels/config")
async def ai_channels_config_put(request: Request):
    """保存渠道应用凭证（写入租户 Hermes .env 并重启网关生效）。body: {channel, config}。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    try:
        body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
    except Exception:
        body = {}
    body = body or {}
    channel = (body.get("channel") or "").strip()
    cfg = body.get("config") or {}
    if not channel:
        return JSONResponse(error_envelope(400, "channel 不能为空", "BAD_CHANNEL"), status_code=400)
    if not isinstance(cfg, dict) or not cfg:
        return JSONResponse(error_envelope(400, "config 必须为非空对象", "BAD_CONFIG"), status_code=400)
    from ai_channels import save_channel_config
    try:
        res = save_channel_config(tid, channel, cfg)
    except ValueError as e:
        return JSONResponse(error_envelope(400, "渠道保存失败：" + str(e), "BAD_CHANNEL"), status_code=400)
    return {"success": True, "channel": channel, "enabled": True, "gateway": res.get("restart")}


@app.post("/api/ai/channels/disconnect")
async def ai_channels_disconnect(request: Request):
    """断开渠道：摘掉凭证并重启网关。body: {channel}。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    try:
        body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
    except Exception:
        body = {}
    channel = ((body or {}).get("channel") or "").strip()
    if not channel:
        return JSONResponse(error_envelope(400, "channel 不能为空", "BAD_CHANNEL"), status_code=400)
    from ai_channels import disable_channel
    try:
        res = disable_channel(tid, channel)
    except ValueError as e:
        return JSONResponse(error_envelope(400, "断开失败：" + str(e), "BAD_CHANNEL"), status_code=400)
    return {"success": True, "channel": channel, "gateway": res.get("restart")}


@app.get("/api/ai/roles/{role_id}/channels")
async def ai_role_channels_get(role_id: str, request: Request):
    """取某角色已连渠道列表。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    from ai_channels import get_role_channels
    return {"role_id": role_id, "channels": get_role_channels(tid, role_id)}


@app.put("/api/ai/roles/{role_id}/channels")
async def ai_role_channels_put(role_id: str, request: Request):
    """批量设置某角色对各渠道的绑定。body: {items:[{channel, connected, role_config}]}。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    try:
        body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
    except Exception:
        body = {}
    body = body or {}
    items = body.get("items") or []
    if not isinstance(items, list):
        return JSONResponse(error_envelope(400, "items 必须为数组", "BAD_ITEMS"), status_code=400)
    from ai_channels import set_role_channels
    try:
        set_role_channels(tid, role_id, items)
    except ValueError as e:
        return JSONResponse(error_envelope(400, "角色绑定失败：" + str(e), "BAD_CHANNEL"), status_code=400)
    return {"success": True}


@app.delete("/api/ai/roles/{role_id}/channels/{channel}")
async def ai_role_channels_delete(role_id: str, channel: str, request: Request):
    """移除某角色对单渠道的绑定。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    from ai_channels import delete_role_channel
    delete_role_channel(tid, role_id, channel)
    return {"success": True}


@app.post("/api/ai/roles/{role_id}/push")
async def ai_role_push(role_id: str, request: Request):
    """把一条消息推到该角色已绑定的渠道（走租户自己的 Hermes 应用凭证）。

    由前端在助手回复落定后调用；无绑定则静默 skipped，绝不抛异常、不影响对话。
    body: {title?, content, kind?}。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    try:
        body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
    except Exception:
        body = {}
    body = body or {}
    content = (body.get("content") or "").strip()
    if not content:
        return JSONResponse(error_envelope(400, "content 不能为空", "BAD_CONTENT"), status_code=400)
    if len(content) > 4000:
        content = content[:4000] + "…"
    title = (body.get("title") or "").strip() or "AI 经营副驾"
    kind = (body.get("kind") or "reply").strip()
    from ai_channels import push_role_channels
    res = push_role_channels(tid, role_id, title, content, kind)
    return {"success": True, "result": res}


# ===== 网关运行态 / 探活 / 配对审批（Hermes 官方机制）=====
@app.get("/api/ai/channels/status")
async def ai_channels_status(request: Request):
    """取本租户网关运行态 + 各平台连接状态。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    from ai_channels import gateway_status
    return gateway_status(tid)


@app.post("/api/ai/channels/test")
async def ai_channels_test(request: Request):
    """探活某渠道：重启租户网关并等平台进入 connected。body: {channel}。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    try:
        body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
    except Exception:
        body = {}
    channel = (body.get("channel") or "").strip()
    if not channel:
        return JSONResponse(error_envelope(400, "channel 不能为空", "BAD_CHANNEL"), status_code=400)
    from ai_channels import test_channel
    try:
        return {"success": True, **test_channel(tid, channel)}
    except ValueError as e:
        return JSONResponse(error_envelope(400, "探活失败：" + str(e), "BAD_CHANNEL"), status_code=400)


@app.post("/api/ai/channels/restart")
async def ai_channels_restart(request: Request):
    """手动重连：重启本租户网关（改凭证后必须重启才会重新读取 .env）。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    from ai_channels import gateway_restart as _gw_restart
    try:
        return {"success": True, **_gw_restart(tid)}
    except ValueError as e:
        return JSONResponse(error_envelope(400, "重连失败：" + str(e), "BAD_CHANNEL"), status_code=400)


@app.get("/api/ai/channels/pairings")
async def ai_channels_pairings(request: Request):
    """待审批配对 + 已授权用户（数据来自租户 Hermes home/pairing）。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    from ai_channels import pairing_list
    return pairing_list(tid)


@app.post("/api/ai/channels/pairings/approve")
async def ai_channels_pairing_approve(request: Request):
    """批准配对码：让该 IM 用户获得跟 AI 对话的权限。body: {channel, code}。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    try:
        body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
    except Exception:
        body = {}
    body = body or {}
    channel = (body.get("channel") or "").strip()
    code = (body.get("code") or "").strip()
    if not channel or not code:
        return JSONResponse(error_envelope(400, "channel / code 不能为空", "BAD_CODE"), status_code=400)
    from ai_channels import pairing_approve
    r = pairing_approve(tid, channel, code)
    if not r.get("ok"):
        return JSONResponse(error_envelope(400, r.get("msg", "审批失败"), "PAIR_FAIL"), status_code=400)
    return {"success": True, **r}


@app.post("/api/ai/channels/pairings/revoke")
async def ai_channels_pairing_revoke(request: Request):
    """撤销某 IM 用户的访问权限。body: {channel, user_id}。"""
    u = _auth(request)
    tid = db.get_tenant_context()
    try:
        body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
    except Exception:
        body = {}
    body = body or {}
    channel = (body.get("channel") or "").strip()
    user_id = str(body.get("user_id") or "").strip()
    if not channel or not user_id:
        return JSONResponse(error_envelope(400, "channel / user_id 不能为空", "BAD_CODE"), status_code=400)
    from ai_channels import pairing_revoke
    r = pairing_revoke(tid, channel, user_id)
    if not r.get("ok"):
        return JSONResponse(error_envelope(400, r.get("msg", "撤销失败"), "PAIR_FAIL"), status_code=400)
    return {"success": True, **r}


@app.get("/api/chat/stats")
async def chat_stats(request: Request):
    """学习统计"""
    u = _auth(request)
    from dami import get_dami_stats
    return get_dami_stats(str(u['id']))

@app.get("/api/chat/roles")
async def chat_roles():
    """可用角色列表"""
    return _ROLES

@app.post("/api/dami/clear")
async def dami_clear(request: Request):
    """清除AI对话上下文"""
    u = _auth(request)
    if db.get_ai_mode() == "disabled":
        return {"reply": "AI功能已被管理员禁用。"}
    data = await request.json() if request.headers.get("content-type","").startswith("application/json") else {}
    role = data.get("role", "dami") if isinstance(data, dict) else "dami"
    from dami import clear_context
    clear_context(str(u['id']), role)
    return {"success": True}

# ============================================================
# Static
# ============================================================

# v15+v16 routes (must come before catch-all)
@app.get("/api/related-products/{product_id}")
def related_products(product_id: int, request: Request): _auth(request); return db.get_related_products(product_id)

@app.get("/api/drill/{metric}")
def drill_detail(metric: str, request: Request, date: str=""): _auth(request); return db.get_detail_drill(metric, date)

@app.post("/api/auth/api-tokens")
async def create_token(request: Request):
    u = _auth(request); d = await request.json()
    token = db.create_api_token(u['id'], d.get("name",""))
    return {"success":True,"token":token}

@app.get("/api/auth/api-tokens")
def list_tokens(request: Request):
    u = _auth(request); return db.list_api_tokens(u['id'])

@app.delete("/api/auth/api-tokens/{tid}")
def revoke_token(tid: int, request: Request):
    u = _auth(request); db.revoke_api_token(tid, u['id'])
    return {"success":True}

# === v19: 工资、分摊、对账确认、周报 ===
@app.post("/api/sale-orders/{oid}/allocate-cost")
async def alloc_cost(oid: int, request: Request):
    u = _auth(request)
    o = db.sale_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404)
    d = await request.json()
    db.allocate_cost(oid, d.get("amount",0), d.get("note",""))
    return {"success":True}

@app.get("/api/sale-orders/{oid}/profit")
def order_profit(oid: int, request: Request):
    u = _auth(request)
    o = db.sale_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404)
    r = db.get_order_profit(oid)
    return r or HTTPException(404)

# Public: portal statement confirmation via token — no login required
@app.post("/api/portal/confirm/{token}")
def confirm_portal(token: str):
    r = db.confirm_statement(token)
    return {"success":True,**r} if r else HTTPException(404)

# === v20: 客户专属价、车辆、促销、同比、授信、配送单 ===
@app.post("/api/sale-orders/{oid}/assign-vehicle")
async def assign_vehicle(oid: int, request: Request):
    u = _auth(request)
    o = db.sale_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404)
    d = await request.json()
    db.assign_vehicle(oid, d.get("vehicle_id",0), d.get("driver",""))
    return {"success":True}

@app.post("/api/day-close")
def day_close(request: Request):
    u = _auth(request)
    r = db.do_day_close(str(u['id']))
    db.audit_log(u.get('display_name') or u.get('username',''),"执行日结操作","operations")
    return {"success":True,**r}

@app.post("/api/products/compare")
async def compare_prods(request: Request):
    u = _auth(request); d = await request.json()
    return db.compare_products(d.get("ids",[]))

@app.get("/api/dashboard/range")
def dashboard_range(request: Request, start: str="", end: str=""):
    u = _auth(request)
    today = __import__('datetime').datetime.now()
    if not start: start = today.strftime("%Y-%m-%d")
    if not end: end = today.strftime("%Y-%m-%d")
    return db.get_dashboard_summary(start, end)

@app.get("/api/dashboard/full")
def dashboard_full(request: Request): _auth(request); return db.get_dashboard_full()

# === v25: 系统配置 ===
# 🔴 v981 隔离修复：`/api/config` 读写的是**主库 `system_config`**（在
#    `_TENANT_MASTER_PREFIXES` 里 ⇒ `set_tenant_context(None)`），也就是**全平台共用一份**。
#    修前两个端点都只判 `_auth` ⇒ 任何登录用户（每个自注册用户角色都是 boss）
#    都能改写全平台配置：把 `ai_mode` 关掉是全平台生效，把 `wecom_webhook_url`
#    换成自己的地址则等于把平台通知导走。演示租户因 `tenants.readonly=1` 碰巧被拦，
#    但**第二个真实客户不会被拦** —— 这类「靠别人恰好只读才没出事」的口子必须按平台管理员收口。
#    判定用既有 `_platform_admin`（`platform_admins` 名单表，fail-closed），
#    与「发邀请码 / 一键开通客户」同一口径 —— 不碰 RBAC 角色体系。
_PLATFORM_ONLY_CONFIG_KEYS = ('wecom_webhook_url',)   # 群机器人地址＝凭据

@app.get("/api/config")
def get_config(request: Request):
    u = _auth(request)
    cfg = db.get_all_config()
    # 非平台管理员：把凭据类键**抹成空串**（不是删键 —— 缺键会让老设置页渲染 undefined，
    # 而空串是既有的合法状态「未配置」）。平台管理员照常拿到真值。
    if not is_platform_admin_user(u):
        for k in _PLATFORM_ONLY_CONFIG_KEYS:
            if k in cfg:
                cfg[k] = ''
    return cfg

@app.post("/api/config")
async def save_config(request: Request):
    u = _platform_admin(request); d = await request.json()
    for k,v in d.items(): db.set_config(k,v)
    db.audit_log(u.get('display_name') or u.get('username',''),"更新了系统配置","settings")
    return {"success":True}

# === v26: AI查询、自动化规则 ===
@app.post("/api/ai-query")
async def ai_query(request: Request):
    u = _auth(request)
    if db.get_ai_mode() == "disabled":
        return {"error": "AI功能已被管理员禁用。"}
    d = await request.json()
    return db.ai_query(d.get("question",""))

@app.post("/api/purchase-returns")
async def create_purchase_return(request: Request):
    u = _auth(request); d = await request.json()
    r = db.purchase_return_create(d.get("purchase_order_id"),d.get("items",[]),d.get("reason",""),str(u['id']))
    return {"success":True,**r} if "error" not in r else HTTPException(400,r["error"])

@app.post("/api/qc-records")
async def create_qc_record(request: Request):
    u = _auth(request); d = await request.json()
    rid = db.qc_record_create(0, d.get("product_name",""), d.get("batch_no",""), d.get("sample_qty",0), d.get("defect_qty",0), d.get("result","pending"), d.get("inspector",""), d.get("note",""))
    return {"success":True,"id":rid}

@app.get("/api/qc-records")
def list_qc_records(request: Request): _auth(request); return db.qc_record_list()

@app.post("/api/inventory/dispose-expired")
async def dispose_expired(request: Request):
    u = _auth(request); d = await request.json()
    items = d.get("items",[])
    total = 0
    for it in items:
        qty = it.get("quantity",0)
        if qty>0:
            db.inventory_adjust(it["product_id"], 1, -qty, ref_type='disposal', ref_id=0)
        total += it.get("value",0)
    db.audit_log(u.get('display_name') or u.get('username',''), f"报废了{len(items)}种过期商品，损失 ¥{total:,.2f}","inventory")
    return {"success":True,"disposed":len(items),"total_loss":total}

@app.post("/api/temp-logs")
async def create_temp_log(request: Request):
    u = _auth(request); d = await request.json()
    with db.get_db() as conn:
        conn.execute("INSERT INTO temp_logs (location,temperature,recorded_at,operator,note) VALUES (?,?,?,?,?)",
            (d.get("location",""),d.get("temperature",0),d.get("recorded_at",""),d.get("operator",""),d.get("note","")))
        conn.commit()
    return {"success":True}

@app.get("/api/temp-logs")
def list_temp_logs(request: Request):
    _auth(request)
    with db.get_db() as conn:
        return [dict(r) for r in conn.execute("SELECT * FROM temp_logs ORDER BY id DESC LIMIT 500").fetchall()]

# Rebate contracts
@app.get("/api/rebate-contracts")
def rebate_contracts(request: Request): _auth(request); return db.get_rebate_contracts() if hasattr(db,'get_rebate_contracts') else []

@app.post("/api/rebate-contracts")
async def create_rebate(request: Request):
    u = _auth(request); d = await request.json()
    # v113: 阶梯计法 + 舍入策略（默认保持累进 / 四舍五入 2 位）
    r = db.create_rebate_contract(d.get("contact_id"), d.get("year", ""), d.get("target_amount", 0),
                                  d.get("rebate_pct", 0), d.get("contact_name", ""),
                                  d.get("contract_type", "revenue"), d.get("brand_id", 0),
                                  d.get("scale_type", "graduated"), d.get("rounding_mode", "half_up"),
                                  d.get("rounding_digits", 2))
    if isinstance(r, dict) and r.get("success") is False:
        return JSONResponse({"success": False, "detail": r.get("error", "创建失败")}, status_code=422)
    return r  # {success, id}

@app.put("/api/rebate-contracts/{cid}")
async def update_rebate(cid: int, request: Request):
    u = _auth(request); d = await request.json()
    r = db.update_rebate_contract(cid, d.get("contact_id"), d.get("year", ""), d.get("target_amount", 0),
                                  d.get("rebate_pct", 0), d.get("contact_name", ""),
                                  d.get("contract_type", "revenue"), d.get("brand_id", 0),
                                  d.get("scale_type", "graduated"), d.get("rounding_mode", "half_up"),
                                  d.get("rounding_digits", 2))
    if isinstance(r, dict) and r.get("success") is False:
        return JSONResponse({"success": False, "detail": r.get("error", "更新失败")}, status_code=422)
    return r


@app.post("/api/rebate-contracts/simulate")
async def rebate_contract_simulate(request: Request):
    """v113：年度合同 What-if 试算（用传入的合同快照计算，不落库、不改数据）。

    供「返利试算器」拖动达成额 / 切换计法时实时预演，也供前后端契约测试用同一组
    用例比对内核与接口是否一致（见 server/tests/fixtures/rebate_cases.json）。

    入参: { contract: {...合同快照...} 或 contract_id, achieved,
            scale_type?, rounding_mode?, rounding_digits? }
    出参: { success, data: { rebate, steps[], tiers[], scale_type, ... } }
    """
    _auth(request)
    try:
        body = await request.json()
    except Exception:
        body = {}
    ct = body.get("contract")
    cid = body.get("contract_id")
    if not isinstance(ct, dict):
        if not cid:
            return JSONResponse({"success": False, "detail": "contract 或 contract_id 必填"},
                                status_code=422)
        ct = next((x for x in (db.get_rebate_contracts() or [])
                   if int(x.get("id") or 0) == int(cid)), None)
        if not ct:
            return JSONResponse({"success": False, "detail": "合同不存在"}, status_code=404)
    achieved = float(body.get("achieved") or 0)
    from domain.rebate_calc import compute_contract_detail
    res = compute_contract_detail(
        ct, achieved,
        scale_type=(body.get("scale_type") or None),
        rounding_mode=(body.get("rounding_mode") or None),
        rounding_digits=body.get("rounding_digits"),
    )
    return {"success": True, "data": res}


@app.get("/api/rebate-contracts/{cid}/calc-detail")
def rebate_contract_calc_detail(cid: int, request: Request, achieved: float = 0,
                                scale_type: str = "", rounding_mode: str = "",
                                rounding_digits: int = 2):
    """v113：年度合同的返利算式链（透明化面板 / 试算器用）。

    返回 steps[]（基数 → 达成率 → 命中档位 → 比率 → 金额 → 舍入）与 tiers[] 档位明细，
    前端直接渲染，不重复实现算法。achieved 省略时取合同当年已达成（accruals 累计）。
    """
    _auth(request)
    rows = db.get_rebate_contracts() or []
    ct = next((x for x in rows if int(x.get("id") or 0) == int(cid)), None)
    if not ct:
        return JSONResponse({"success": False, "detail": "合同不存在"}, status_code=404)
    if not achieved:
        # 未指定达成额时，取该合同已计提月份累计的达成额作为基数
        try:
            achieved = sum(float((a or {}).get("achieved_amount") or 0)
                           for a in (db.get_rebate_accruals(cid) or []))
        except Exception:
            achieved = 0.0
    from domain.rebate_calc import compute_contract_detail
    res = compute_contract_detail(
        ct, achieved,
        scale_type=(scale_type or None),
        rounding_mode=(rounding_mode or None),
        rounding_digits=(rounding_digits if rounding_digits is not None else None),
    )
    res["contract_name"] = ct.get("contact_name") or ct.get("customer_name") or ""
    res["year"] = ct.get("year") or ""
    return {"success": True, "data": res}

@app.post("/api/rebate-contracts/{cid}/uns-settle")
async def uns_settle_rebate_endpoint(cid: int, request: Request):
    """v112 R7：反结算（作废应收单 → 合同回未结算态），财务误操作回滚通道。"""
    u = _auth(request)
    r = db.uns_settle_rebate(cid)
    if isinstance(r, dict) and r.get("success") is False:
        return JSONResponse({"success": False, "detail": r.get("error", "反结算失败")}, status_code=409)
    return r

@app.delete("/api/rebate-contracts/{cid}")
def delete_rebate(cid: int, request: Request):
    u = _auth(request)
    r = db.delete_rebate_contract(cid)
    if isinstance(r, dict) and r.get("success") is False:
        # v112 R4：已结算合同拒绝删除等业务拦截 → 409，前端据此展示原因
        return JSONResponse({"success": False, "detail": r.get("error", "删除失败")}, status_code=409)
    return r

@app.get("/api/reports/rebate-progress")
def rebate_progress(request: Request): _auth(request); return db.get_rebate_progress() if hasattr(db,'get_rebate_progress') else []

# ---- Exchange Orders (换货单) ----
@app.post("/api/exchange-orders")
async def create_exchange(request: Request):
    u = _auth(request); d = await request.json()
    with db.get_db() as conn:
        c = conn.execute("INSERT INTO exchange_orders (contact_id,exchange_type,order_date,note) VALUES (?,?,?,?)",(d.get("contact_id"),d.get("exchange_type"),d.get("order_date"),d.get("note")))
        eid = c.lastrowid
        for it in d.get("return_items",[]):
            conn.execute("INSERT INTO exchange_items (exchange_id,item_type,product_name,quantity,reason) VALUES (?,?,?,?,?)",(eid,"return",it.get("product_name"),it.get("quantity"),it.get("reason","")))
        for it in d.get("out_items",[]):
            conn.execute("INSERT INTO exchange_items (exchange_id,item_type,product_name,quantity,reason) VALUES (?,?,?,?,?)",(eid,"out",it.get("product_name"),it.get("quantity"),""))
        conn.commit()
    return {"success":True,"id":eid}

# ---- Freebie Orders (赠品出入库) ----
@app.post("/api/freebie-orders")
async def create_freebie(request: Request):
    u = _auth(request); d = await request.json()
    with db.get_db() as conn:
        c = conn.execute("INSERT INTO freebie_orders (type,order_date,source,activity,note) VALUES (?,?,?,?,?)",(d.get("type"),d.get("date"),d.get("source"),d.get("activity"),d.get("note")))
        fid = c.lastrowid
        for it in d.get("items",[]):
            conn.execute("INSERT INTO freebie_items (freebie_id,product_name,quantity) VALUES (?,?,?)",(fid,it.get("product_name"),it.get("quantity")))
        conn.commit()
    return {"success":True,"id":fid}

# ---- Display Fees (陈列费) ----
@app.post("/api/display-fees")
async def create_display_fee(request: Request):
    u = _auth(request); d = await request.json()
    with db.get_db() as conn:
        c = conn.execute("INSERT INTO display_fees (contact_id,display_type,amount,start_date,end_date,position,reason) VALUES (?,?,?,?,?,?,?)",(d.get("contact_id"),d.get("display_type"),d.get("amount"),d.get("start_date"),d.get("end_date"),d.get("position"),d.get("reason")))
        conn.commit()
    return {"success":True,"id":c.lastrowid}

# ---- Sales Targets (销售目标) ----
@app.post("/api/sales-targets")
async def create_sales_target(request: Request):
    u = _auth(request); d = await request.json()
    with db.get_db() as conn:
        conn.execute("INSERT INTO sales_targets (month,user_id,sales_target,collect_target,new_cust_target,visit_target,note) VALUES (?,?,?,?,?,?,?)",(d.get("month"),d.get("user_id"),d.get("sales_target"),d.get("collect_target"),d.get("new_cust_target"),d.get("visit_target"),d.get("note")))
        conn.commit()
    return {"success":True}

@app.get("/api/sales-targets")
def list_sales_targets(request: Request):
    _auth(request)
    with db.get_db() as conn:
        targets = [dict(r) for r in conn.execute("SELECT st.*,u.display_name as user_name FROM sales_targets st LEFT JOIN users u ON st.user_id=u.id ORDER BY st.month DESC,st.user_id").fetchall()]
        for t in targets:
            m = t.get("month","")
            uid = t.get("user_id",0)
            where = "so.order_date LIKE ? AND so.status IN ('delivered','signed')"
            params = [m+"%"]
            if uid>0: where += " AND so.salesperson_id=?"; params.append(uid)
            t["achieved"] = conn.execute(f"SELECT COALESCE(SUM(total_amount),0) FROM sale_orders so WHERE {where}",params).fetchone()[0]
            t["new_cust_achieved"] = conn.execute("SELECT COUNT(*) FROM contacts WHERE type='customer' AND created_at LIKE ?"+(f" AND assigned_salesperson=?" if uid>0 else ""),params).fetchone()[0]
        return targets

# ---- Visit Plans (拜访计划) ----
@app.post("/api/visit-plans")
async def create_visit_plan(request: Request):
    u = _auth(request); d = await request.json()
    with db.get_db() as conn:
        c = conn.execute("INSERT INTO visit_plans (plan_date,salesperson) VALUES (?,?)",(d.get("date"),d.get("salesperson")))
        pid = c.lastrowid
        for cid in d.get("contact_ids",[]):
            conn.execute("INSERT INTO visit_plan_items (plan_id,contact_id) VALUES (?,?)",(pid,cid))
        conn.commit()
    return {"success":True,"plan_id":pid}

# ---- Purchase Requisitions (采购申请) ----
@app.post("/api/purchase-requisitions")
async def create_purchase_req(request: Request):
    u = _auth(request); d = await request.json()
    with db.get_db() as conn:
        c = conn.execute("INSERT INTO purchase_requisitions (applicant,expected_date,reason) VALUES (?,?,?)",(d.get("applicant"),d.get("expected_date"),d.get("reason")))
        rid = c.lastrowid
        for it in d.get("items",[]):
            conn.execute("INSERT INTO requisition_items (requisition_id,product_name,quantity) VALUES (?,?,?)",(rid,it.get("product_name"),it.get("quantity")))
        conn.commit()
    # Submit to workflow engine if amount threshold met (>1000)
    total = sum(it.get("quantity",0) for it in d.get("items",[]))
    if total >= 5:
        try: db.doc_submit_for_approval("purchase_req", rid, total)
        except Exception as e:
            logging.getLogger("hergent").warning(f"Failed to submit purchase_req {rid} for approval: {e}")
    return {"success":True,"id":rid}

@app.get("/api/purchase-requisitions")
def list_purchase_reqs(request: Request):
    _auth(request)
    status = request.query_params.get("status", "")
    with db.get_db() as conn:
        where = "WHERE 1=1"
        params = []
        if status:
            where += " AND status=?"
            params.append(status)
        rows = conn.execute(f"SELECT * FROM purchase_requisitions {where} ORDER BY id DESC LIMIT 50", params).fetchall()
        results = [dict(r) for r in rows]
        for req in results:
            items = conn.execute("SELECT * FROM requisition_items WHERE requisition_id=?", (req["id"],)).fetchall()
            req["items"] = [dict(it) for it in items]
        return results

@app.post("/api/purchase-requisitions/{rid}/convert")
async def convert_purchase_req(rid: int, request: Request):
    """Convert approved purchase requisition to purchase order."""
    u = _auth(request)
    with db.get_db() as conn:
        req = conn.execute("SELECT * FROM purchase_requisitions WHERE id=?", (rid,)).fetchone()
        if not req:
            raise HTTPException(400, "请购单不存在")
        if req["status"] != "approved":
            raise HTTPException(400, f"请购单状态为'{req['status']}'，只有已审批的请购单才能生成采购单")
        items = conn.execute("SELECT * FROM requisition_items WHERE requisition_id=?", (rid,)).fetchall()
        if not items:
            raise HTTPException(400, "请购单无商品明细")

        # Create purchase order from requisition items
        po_items = []
        for it in items:
            prod = conn.execute("SELECT id FROM products WHERE name=? LIMIT 1", (it["product_name"],)).fetchone()
            if not prod:
                # Q2 (2026-07-25): 不静默回退 pid=1，明确报错避免错配到商品1。
                raise HTTPException(400, f"请购单商品'{it['product_name']}'在商品档案中不存在，请先建档")
            pid = prod[0]
            # Get last purchase price for this product
            last_price = conn.execute("SELECT purchase_price FROM products WHERE id=?", (pid,)).fetchone()
            price = last_price[0] if last_price and last_price[0] else 0
            po_items.append({"product_id": pid, "product_name": it["product_name"], "quantity": it["quantity"], "unit_price": price})

        # Find first supplier (default)
        supplier = conn.execute("SELECT id FROM contacts WHERE type='supplier' AND is_active=1 LIMIT 1").fetchone()
        if not supplier:
            # Q2 (2026-07-25): 不静默回退 sid=1（可能指向非供应商联系人）。
            raise HTTPException(400, "无可用供应商，请先在往来单位中新增供应商")
        sid = supplier[0]

        result = db.purchase_order_create(sid, po_items, note=f"请购单#{rid}转换")
        conn.execute("UPDATE purchase_requisitions SET status='converted' WHERE id=?", (rid,))
        conn.commit()
        db.audit_log(u.get('display_name') or u.get('username',''), f"请购单#{rid}→采购单","purchases")
        return {"success": True, **result}

# ---- Near-Expiry Processing (临期品处理) ----
@app.post("/api/near-expiry/process")
async def process_near_expiry(request: Request):
    u = _auth(request); d = await request.json()
    items = d.get("items",[])
    for it in items:
        db.inventory_adjust(it["product_id"], 1, -it.get("quantity",0), ref_type="near_expiry_"+d.get("action","promote"), ref_id=0)
    db.audit_log(u.get('display_name') or u.get('username',''), f"处理了{len(items)}种临期商品({d.get('action')})","inventory")
    return {"success":True,"processed":len(items)}

# ---- Demand Plans (要货计划) ----
@app.post("/api/demand-plans")
async def create_demand_plan(request: Request):
    u = _auth(request); d = await request.json()
    with db.get_db() as conn:
        c = conn.execute("INSERT INTO demand_plans (contact_id,delivery_date,priority,note) VALUES (?,?,?,?)",(d.get("contact_id"),d.get("delivery_date"),d.get("priority"),d.get("note")))
        did = c.lastrowid
        for it in d.get("items",[]):
            conn.execute("INSERT INTO demand_plan_items (plan_id,product_name,quantity) VALUES (?,?,?)",(did,it.get("product_name"),it.get("quantity")))
        conn.commit()
    return {"success":True,"id":did}

# ---- Sales Contracts (销售合同) ----
@app.post("/api/sales-contracts")
async def create_sales_contract(request: Request):
    u = _auth(request); d = await request.json()
    with db.get_db() as conn:
        c = conn.execute("INSERT INTO sales_contracts (contact_id,contract_no,contract_type,sign_date,start_date,end_date,amount,deposit,terms) VALUES (?,?,?,?,?,?,?,?,?)",(d.get("contact_id"),d.get("contract_no"),d.get("contract_type"),d.get("sign_date"),d.get("start_date"),d.get("end_date"),d.get("amount"),d.get("deposit"),d.get("terms")))
        conn.commit()
    return {"success":True,"id":c.lastrowid}

@app.get("/api/sales-contracts")
def list_sales_contracts(request: Request, contact_id: int=0):
    _auth(request)
    with db.get_db() as conn:
        where = "WHERE c.contact_id=?" if contact_id>0 else ""
        params = (contact_id,) if contact_id>0 else ()
        return [dict(r) for r in conn.execute(f"SELECT sc.*,co.name as customer_name FROM sales_contracts sc LEFT JOIN contacts co ON sc.contact_id=co.id {where} ORDER BY sc.id DESC",params).fetchall()]

# ---- Display Checks (陈列检查) ----
@app.post("/api/display-checks")
async def create_display_check(request: Request):
    u = _auth(request); d = await request.json()
    with db.get_db() as conn:
        c = conn.execute("INSERT INTO display_checks (contact_id,check_date,inspector,total_score,freshness,oos_count,note) VALUES (?,?,?,?,?,?,?)",(d.get("contact_id"),d.get("check_date"),d.get("inspector"),d.get("total_score"),d.get("freshness"),d.get("oos_count"),d.get("note")))
        conn.commit()
    return {"success":True,"id":c.lastrowid}

@app.post("/api/fixed-assets/depreciate")
def run_depreciation(request: Request):
    u = _auth(request)
    r = db.calculate_depreciation()
    db.audit_log(u.get('display_name') or u.get('username',''),f"计提折旧 ¥{r['total_depreciation']:,.2f}","assets")
    return {"success":True,**r}

@app.post("/api/customers/auto-tier")
def auto_tier_customers(request: Request):
    u = _auth(request)
    r = db.auto_update_customer_tiers()
    db.audit_log(u.get('display_name') or u.get('username',''),f"自动调整了{r['updated']}个客户等级","crm")
    return {"success":True,**r}

@app.post("/api/period-close")
def close_period(request: Request, month: str=""):
    u = _auth(request)
    if not month: month = datetime.now().strftime("%Y-%m")
    r = db.period_close(month)
    if "error" in r: raise HTTPException(400,r["error"])
    db.audit_log(u.get('display_name') or u.get('username',''),f"期末结转 {month} 利润 ¥{r['profit']:,.2f}","finance")
    return {"success":True,**r}

# === v29: 会计期间、现金流量直接法、财务指标、利润排行 ===
# Note: auto_journal_for_* calls now live inside the DB query layer
# (sales.py sale_order_deliver, purchases.py purchase_order_confirm, finance.py payment_create)

@app.get("/api/accounting-periods")
def list_periods(request: Request): _auth(request); return db.get_accounting_periods()

@app.post("/api/accounting-periods")
async def set_period(request: Request):
    u = _auth(request); d = await request.json()
    db.set_accounting_period(d.get("month"),d.get("status","open"))
    return {"success":True}

@app.post("/api/dimension-tags")
async def save_tags(request: Request):
    u = _auth(request); d = await request.json()
    db.add_tags(d.get("table"),d.get("id"),json.dumps(d.get("tags",{})))
    return {"success":True}

@app.get("/api/dimension-tags/{table}/{record_id}")
def get_record_tags(table: str, record_id: int, request: Request): _auth(request); return json.loads(db.get_dimension_tags(table,record_id) or "{}")

@app.get("/api/reports/pivot")
def pivot_report(request: Request, metric: str="amount", row_dim: str="region", col_dim: str="channel", month: str=""): _auth(request); return db.get_pivot_report(metric,row_dim,col_dim,month)

@app.get("/api/contacts/{cid}/detail")
def customer_detail(cid: int, request: Request): _auth(request); r = db.get_customer_detail(cid); return r or HTTPException(404)

@app.get("/api/product-categories")
def product_categories(request: Request): _auth(request); return db.get_product_categories()

@app.post("/api/product-categories")
async def create_category(request: Request):
    u = _auth(request); d = await request.json()
    cid = db.save_product_category(d.get("name"),d.get("parent_id",0))
    return {"success":True,"id":cid}

@app.get("/api/bank-accounts")
def bank_accounts(request: Request): _auth(request); return db.get_bank_accounts()
@app.post("/api/bank-accounts")
async def create_bank_account(request: Request):
    u = _auth(request); d = await request.json()
    bid = db.save_bank_account(d.get("bank_name"),d.get("account_name"),d.get("account_no",""),d.get("currency","CNY"))
    return {"success":True,"id":bid}
@app.get("/api/field-changes")
def field_changes(request: Request, table: str="", record_id: int=0, limit: int=50): _auth(request); return db.get_field_changes(table,record_id,limit)

# === v35: 价格历史、生命周期、供应商评估、关联视图 ===
@app.get("/api/price-history")
def price_history(request: Request, product_id: int=0, limit: int=50): _auth(request); return db.get_price_history(product_id, limit)

@app.put("/api/products/{pid}/lifecycle")
async def update_lifecycle(pid: int, request: Request):
    u = _auth(request); d = await request.json()
    db.update_product_lifecycle(pid, d.get("intro_date",""), d.get("discontinue_date",""), d.get("seasonal_start",""), d.get("seasonal_end",""))
    return {"success":True}

@app.put("/api/products/{pid}/accounts")
async def set_prod_accounts(pid: int, request: Request):
    u = _auth(request); d = await request.json()
    db.set_product_accounts(pid, d.get("income_account","6001"), d.get("expense_account","6401"))
    return {"success":True}
@app.get("/api/products/{pid}/accounts")
def get_prod_accounts(pid: int, request: Request): _auth(request); return db.get_product_accounts(pid)

@app.get("/api/ref-data/{rtype}")
def ref_data(rtype: str, request: Request): _auth(request); return db.get_ref_data(rtype)
@app.post("/api/ref-data/{rtype}")
async def create_ref_data(rtype: str, request: Request):
    u = _auth(request); d = await request.json(); rid = db.save_ref_data(rtype,d.get("name"),d.get("description",""))
    return {"success":True,"id":rid}

@app.get("/api/last-prices/{product_id}")
def last_prices(product_id: int, request: Request): _auth(request); return db.get_last_prices(product_id)

@app.get("/api/last-sale-prices")
def last_sale_prices(request: Request): _auth(request); return db.get_last_sale_prices_by_customer()

@app.get("/api/last-purchase-prices")
def last_purchase_prices(request: Request): _auth(request); return db.get_last_purchase_prices_by_supplier()

# === v38: 组合规则、增减方式 ===
@app.get("/api/product-categories/tree")
def category_tree(request: Request): _auth(request); return db.get_category_tree()

@app.get("/api/expense-categories/full")
def expense_categories_full(request: Request): _auth(request); return db.get_expense_categories_full()
@app.post("/api/expense-categories/full")
async def create_expense_cat(request: Request):
    u = _auth(request); d = await request.json(); eid = db.save_expense_category(d.get("name"),d.get("type","internal"),d.get("parent_id",0))
    return {"success":True,"id":eid}

@app.get("/api/income-categories/full")
def income_categories_full(request: Request): _auth(request); return db.get_income_categories_full()
@app.post("/api/income-categories/full")
async def create_income_cat(request: Request):
    u = _auth(request); d = await request.json(); iid = db.save_income_category(d.get("name"),d.get("type","customer"),d.get("parent_id",0))
    return {"success":True,"id":iid}

@app.get("/api/pricing-settings")
def pricing_settings(request: Request): _auth(request); return db.get_pricing_settings()
@app.post("/api/pricing-settings")
async def save_pricing(request: Request):
    u = _auth(request); db.save_pricing_settings(await request.json()); return {"success":True}

# === v116: 通用租户参数（全局默认到货周期等）。读写均归 data 模块（sales/boss/supervisor 可访问）。 ===
@app.get("/api/params")
def get_params(request: Request):
    _auth(request)
    from erp_db import get_tenant_param
    return {"success": True, "data": {
        "default_arrival_cadence_days": get_tenant_param("default_arrival_cadence_days", "2"),
    }}
@app.put("/api/params")
async def set_params(request: Request):
    _auth(request)
    from erp_db import set_tenant_param
    try:
        d = await request.json()
    except Exception:
        d = {}
    if not isinstance(d, dict):
        return JSONResponse(status_code=422, content={"success": False, "error": "请求体须为 JSON 对象"})
    if "default_arrival_cadence_days" in d:
        raw = str(d["default_arrival_cadence_days"]).strip()
        try:
            iv = int(float(raw))
        except (TypeError, ValueError):
            return JSONResponse(status_code=422, content={"success": False, "error": "到货周期默认天数须为整数"})
        if iv < 1 or iv > 30:
            return JSONResponse(status_code=422, content={"success": False, "error": "到货周期默认天数须在 1-30 之间"})
        set_tenant_param("default_arrival_cadence_days", str(iv))
    return {"success": True}

# === v91: Pricing Engine — multi-dimension price matching ===
@app.post("/api/pricing/match")
async def pricing_match(request: Request):
    """Match the correct price for customer + product + quantity.
    Body: {"customer_id": int, "product_id": int, "quantity": int, "unit": "small|medium|large", "warehouse_id": int}
    """
    _auth(request)
    from domain.pricing_engine import match_price
    d = await request.json()
    return match_price(
        customer_id=d.get("customer_id", 0),
        product_id=d.get("product_id", 0),
        quantity=d.get("quantity", 1),
        unit=d.get("unit", "small"),
        warehouse_id=d.get("warehouse_id", 1),
    )

@app.post("/api/pricing/match-batch")
async def pricing_match_batch(request: Request):
    """Match prices for multiple items at once (for order creation).
    Body: {"customer_id": int, "warehouse_id": int, "items": [{"product_id": int, "quantity": int, "unit": str}]}
    """
    _auth(request)
    from domain.pricing_engine import match_prices_batch
    d = await request.json()
    return match_prices_batch(
        customer_id=d.get("customer_id", 0),
        items=d.get("items", []),
        warehouse_id=d.get("warehouse_id", 1),
    )

@app.get("/api/pricing/explain")
def pricing_explain(
    request: Request,
    customer_id: int = 0,
    product_id: int = 0,
    quantity: int = 1,
    unit: str = "small",
):
    """Get a human-readable explanation of why this price was chosen."""
    _auth(request)
    from domain.pricing_engine import explain_price
    return explain_price(customer_id, product_id, quantity, unit)

@app.post("/api/pricing/invalidate-cache")
def pricing_invalidate(request: Request):
    """Invalidate price cache (call after price changes). Admin only."""
    _admin(request)
    from domain.pricing_engine import invalidate_price_cache
    customer_id = int(request.query_params.get("customer_id", 0))
    product_id = int(request.query_params.get("product_id", 0))
    invalidate_price_cache(customer_id, product_id)
    return {"success": True}

# === v91: Batch Tracker — FEFO + expiry warning engine ===
@app.get("/api/batch/expiry-scan")
def batch_expiry_scan(request: Request, warehouse_id: int = 0):
    """Scan all inventory for expiry status. Returns classified results."""
    _auth(request)
    from domain.batch_tracker import scan_expiry
    return scan_expiry(warehouse_id)

@app.get("/api/batch/discount-suggestions")
def batch_discount_suggestions(request: Request, warehouse_id: int = 0):
    """Get discount suggestions for near-expiry inventory."""
    _auth(request)
    from domain.batch_tracker import generate_discount_suggestions
    return {"suggestions": generate_discount_suggestions(warehouse_id)}

@app.get("/api/batch/fefo-check")
def batch_fefo_check(
    request: Request,
    product_id: int,
    warehouse_id: int = 1,
    batch_no: str = "",
):
    """Check if shipping from a specific batch violates FEFO."""
    _auth(request)
    from domain.batch_tracker import check_fefo_violation
    result = check_fefo_violation(product_id, warehouse_id, batch_no)
    return result or {"violation": False}

@app.get("/api/batch/trace/{batch_no}")
def batch_trace_full(batch_no: str, request: Request):
    """Full batch traceability: inbound to all outbound movements."""
    # v531（P1-5 收尾）：同 legacy 族 5 端点一起补 `_admin` —— 本端点回传
    #   `trace_batch_full` 的 traces（`SELECT * FROM batch_trace` 含 contact_name
    #   客户名），与 `/api/batch-trace/*` 是同数据的双胞胎出口。原 `_auth` 放行
    #   任何持 `stock` 模块的角色（会计/主管/仓管，v332b）⇒ 同样是外溢口。
    #   当前无前端调用本端点（v529 页走 `/api/batch-trace/{no}`），属纯 API 面收口。
    from core import _admin
    _admin(request)
    from domain.batch_tracker import trace_batch_full
    return trace_batch_full(batch_no)

@app.get("/api/batch/analytics")
def batch_analytics(request: Request, days: int = 30):
    """Shelf-life management analytics."""
    _auth(request)
    from domain.batch_tracker import shelf_life_analytics
    return shelf_life_analytics(days)


# ===== v95 A2: 审核中心 (v104 增强) =====
@app.get("/api/review/pending")
def review_pending(request: Request, limit: int = 50):
    """List pending AI advice items awaiting review (v104: 含置信度/优先级)."""
    _auth(request)
    from db.connection import get_db
    with get_db() as db:
        # v104: status 优先 (新机制), 兼容旧的 decision='' 老数据
        rows = db.execute(
            "SELECT * FROM ai_advice_log WHERE "
            "(status='pending' OR (status='' AND (decision='' OR decision IS NULL))) "
            "ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, created_at DESC LIMIT ?",
            (limit,)
        ).fetchall()
    items = []
    for r in rows:
        d = dict(r)
        # v104: status 字段为空时, 根据 decision 反推
        if not d.get('status'):
            d['status'] = 'pending' if not d.get('decision') else 'approved' if d.get('decision') in ('accepted','modified') else 'rejected'
        # 兼容字段: ai_reasoning = advice_text, action = task_type
        d.setdefault('ai_reasoning', d.get('advice_text', ''))
        d.setdefault('module', d.get('task_type', ''))
        d.setdefault('action', 'create')
        items.append(d)
    return {"success": True, "items": items, "total": len(items)}


@app.get("/api/review/stats")
def review_stats(request: Request):
    """侧边栏红点 + 审核页统计 (v104: pending_total 含历史)."""
    _auth(request)
    from db.connection import get_db
    with get_db() as db:
        # v104: 总待审核 (包含 status='pending' 或老 decision='' 的)
        pending = db.execute(
            "SELECT COUNT(*) FROM ai_advice_log WHERE "
            "(status='pending' OR (status='' AND (decision='' OR decision IS NULL)))"
        ).fetchone()[0]
        # 今日已批准 (用于展示效率)
        today_approved = db.execute(
            "SELECT COUNT(*) FROM ai_advice_log WHERE "
            "date(COALESCE(NULLIF(decided_at,''), created_at))=date('now') "
            "AND (decision IN ('accepted','modified') OR status='approved')"
        ).fetchone()[0]
        # 今日已驳回
        today_rejected = db.execute(
            "SELECT COUNT(*) FROM ai_advice_log WHERE "
            "date(COALESCE(NULLIF(decided_at,''), created_at))=date('now') "
            "AND (decision='rejected' OR status='rejected')"
        ).fetchone()[0]
    return {"success": True, "pending": pending, "pending_total": pending,
            "approved": today_approved, "rejected": today_rejected,
            "decided_today": today_approved + today_rejected}


@app.post("/api/review/{advice_id}/decide")
async def review_decide(request: Request, advice_id: int):
    """批准/驳回 AI 建议 (v105: 批准时真正执行动作 → 生成单据)."""
    user = _auth(request)
    from db.connection import get_db
    body = await request.json()
    decision = body.get("decision", "rejected")
    if decision not in ("accepted", "modified", "rejected"):
        return {"success": False, "detail": "Invalid decision"}
    modified_by = body.get("modified_by_user", "") or body.get("note", "")
    new_status = "approved" if decision in ("accepted", "modified") else "rejected"

    with get_db() as db:
        row = db.execute("SELECT * FROM ai_advice_log WHERE id=?", (advice_id,)).fetchone()
        if not row:
            return {"success": False, "detail": "建议不存在"}
        d = dict(row)
        extra = {}
        # 批准后若尚未执行 → 真正执行 (如生成采购单), 并落 result_entity
        if new_status == "approved" and d.get("status") == "pending":
            payload = body.get("payload")
            if payload is None:
                try:
                    payload = json.loads(d["payload_json"]) if d.get("payload_json") else {}
                except Exception:
                    payload = {}
            res = execute_advice(d.get("task_type", ""), payload, user)
            if res and res.get("executed"):
                extra["result_entity_type"] = res.get("entity_type", "")
                extra["result_entity_id"] = res.get("entity_id", 0) or 0
            else:
                return {"success": False, "detail": (res or {}).get("error", "执行失败")}
        db.execute(
            "UPDATE ai_advice_log SET decision=?, decided_at=datetime('now','localtime'), "
            "modified_by_user=?, status=?, result_entity_type=?, result_entity_id=?, "
            "executed_at=CASE WHEN ?>0 THEN datetime('now','localtime') ELSE executed_at END "
            "WHERE id=?",
            (decision, modified_by, new_status,
             extra.get("result_entity_type", d.get("result_entity_type", "")),
             extra.get("result_entity_id", d.get("result_entity_id", 0) or 0),
             extra.get("result_entity_id", 0) or 0,
             advice_id)
        )
        db.commit()
    return {"success": True, **extra}


@app.post("/api/review/batch-decide")
async def review_batch_decide(request: Request):
    """批量批准/驳回 (v105). Body: {ids:[int], decision:'accepted'|'rejected'}."""
    user = _auth(request)
    from db.connection import get_db
    body = await request.json()
    ids = body.get("ids") or []
    decision = body.get("decision", "rejected")
    if decision not in ("accepted", "rejected"):
        return {"success": False, "detail": "Invalid decision"}
    if not isinstance(ids, list) or not ids:
        return {"success": False, "detail": "ids 为空"}
    new_status = "approved" if decision == "accepted" else "rejected"
    results = []
    with get_db() as db:
        for aid in ids:
            try:
                aid = int(aid)
            except Exception:
                continue
            row = db.execute("SELECT * FROM ai_advice_log WHERE id=?", (aid,)).fetchone()
            if not row:
                results.append({"id": aid, "ok": False, "detail": "不存在"}); continue
            d = dict(row)
            entity_id = 0
            if new_status == "approved" and d.get("status") == "pending":
                try:
                    payload = json.loads(d["payload_json"]) if d.get("payload_json") else {}
                except Exception:
                    payload = {}
                res = execute_advice(d.get("task_type", ""), payload, user)
                if res and res.get("executed"):
                    entity_id = res.get("entity_id", 0) or 0
                else:
                    results.append({"id": aid, "ok": False, "detail": (res or {}).get("error", "执行失败")}); continue
            db.execute(
                "UPDATE ai_advice_log SET decision=?, decided_at=datetime('now','localtime'), "
                "status=?, result_entity_id=?, executed_at=CASE WHEN ?>0 THEN datetime('now','localtime') ELSE executed_at END "
                "WHERE id=?",
                (decision, new_status, entity_id, entity_id, aid)
            )
            db.commit()  # 逐项提交, 释放写锁避免后续 execute_advice 的 database is locked
            results.append({"id": aid, "ok": True, "entity_id": entity_id})
    return {"success": True, "results": results}


@app.get("/api/review/trust-levels")
def review_trust_levels(request: Request):
    """读取各任务类型的信任级别配置 (v105)."""
    _auth(request)
    from db.connection import get_db
    with get_db() as db:
        rows = db.execute("SELECT * FROM review_trust_levels ORDER BY task_type").fetchall()
    return {"success": True, "levels": [dict(r) for r in rows]}


@app.put("/api/review/trust-levels")
async def review_trust_levels_update(request: Request):
    """更新某任务类型的信任级别 (v105). Body: {task_type, level, undoable?, undo_window_min?}."""
    _auth(request)
    body = await request.json()
    task_type = (body.get("task_type") or "").strip()
    level = body.get("level", "L3")
    if not task_type:
        return {"success": False, "detail": "task_type 必填"}
    if level not in ("L1", "L2", "L3"):
        return {"success": False, "detail": "level 必须为 L1/L2/L3"}
    row = set_trust_level(task_type, level, int(body.get("undoable", 0)),
                           int(body.get("undo_window_min", 0)))
    return {"success": True, "level": row}


@app.post("/api/review/{advice_id}/undo")
async def review_undo(request: Request, advice_id: int):
    """撤销一条已执行的"先斩后奏"(L2)建议 (v105)."""
    _auth(request)
    r = undo_advice(advice_id)
    return r if isinstance(r, dict) else {"success": True}

# === Phase 2C: 每日盈亏快报 + 企业微信推送 ===

@app.get("/api/profit-report/daily")
def profit_report_daily(request: Request, date: str = ""):
    """Get daily profit report. Optional ?date=YYYY-MM-DD for historical."""
    _auth(request)
    from domain.profit_reporter import generate_daily_report
    return generate_daily_report(date)

@app.post("/api/profit-report/push")
def profit_report_push(request: Request, date: str = ""):
    """Generate and push daily profit report to WeCom/Feishu."""
    _auth(request)
    from domain.profit_reporter import push_daily_report
    result = push_daily_report(date)
    if not result["success"]:
        return JSONResponse(status_code=200, content=result)
    return result

@app.get("/api/profit-report/preview")
def profit_report_preview(request: Request, date: str = ""):
    """Preview the WeCom formatted message without pushing."""
    _auth(request)
    from domain.profit_reporter import generate_daily_report, format_wecom_message
    report = generate_daily_report(date)
    title, content = format_wecom_message(report)
    return {"title": title, "content": content, "report": report}

@app.get("/api/notify/wecom/status")
def wecom_notify_status(request: Request):
    """Check WeCom push configuration status."""
    _auth(request)
    from notify.wecom_notify import get_push_status
    return get_push_status()

@app.post("/api/notify/wecom/test")
def wecom_notify_test(request: Request):
    """Send a test message to WeCom."""
    _admin(request)
    from notify.wecom_notify import send_test_message
    return send_test_message()

@app.get("/api/notify/wecom/history")
def wecom_notify_history(request: Request, limit: int = 20):
    """Get push history."""
    _auth(request)
    from notify.wecom_notify import get_push_history
    return get_push_history(limit)

@app.post("/api/notify/wecom/config")
async def wecom_notify_config(request: Request):
    """保存企业微信群机器人 webhook 地址（用户自助配置，无需 SSH）。"""
    _admin(request)
    d = await request.json()
    url = (d.get("webhook_url") or "").strip()
    if url and not url.startswith("https://qyapi.weixin.qq.com/"):
        return JSONResponse(error_envelope(400, "webhook 地址格式不正确，应为 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...", "INVALID_WEBHOOK"), status_code=400)
    # 直接写主库 erp.db（全局配置，不受租户上下文影响）
    import sqlite3 as _sql
    from db.connection import DB_PATH
    conn = _sql.connect(DB_PATH)
    try:
        conn.execute("INSERT OR REPLACE INTO system_config (key,value) VALUES ('wecom_webhook_url',?)", (url,))
        conn.commit()
    finally:
        conn.close()
    return {"success": True, "configured": bool(url), "message": "已保存，任务执行后结果将自动推送到企业微信" if url else "已清除 webhook 配置"}

@app.get("/api/monitor/health")
def monitor_health(request: Request):
    """系统健康检查 + 企微推送状态 + 最近推送记录（仅管理员）。"""
    _admin(request)
    from monitoring import check_system_health
    from notify.wecom_notify import get_push_status, get_push_history
    h = check_system_health()
    h["wecom"] = get_push_status()
    h["recent_pushes"] = get_push_history(10)
    return {"success": True, "data": h}


@app.post("/api/monitor/test-alert")
def monitor_test_alert(request: Request):
    """发送一条测试告警到企微，验证通道是否打通（仅管理员）。"""
    _admin(request)
    from notify.wecom_notify import send_test_message
    return send_test_message()


# === AI 进化日志（curator 报告 + 技能自进化展示）===
@app.get("/api/ai/evolution")
def ai_evolution_log(request: Request):
    """展示 AI 副驾的自我进化记录：curator 运行报告 + 技能库状态。"""
    _auth(request)
    import os, glob, json as _json
    result = {"curator": {"runs": [], "last": None}, "skills": {"total": 0, "enabled": 0}, "last_run_at": None}
    # 1. curator 运行报告
    base = "/root/.hermes/logs/curator"
    runs = []
    try:
        dirs = sorted(glob.glob(os.path.join(base, "*")))
        for d in dirs[-10:]:
            rj = os.path.join(d, "run.json")
            if os.path.exists(rj):
                try:
                    with open(rj) as f:
                        run = _json.load(f)
                    report = os.path.join(d, "REPORT.md")
                    summary = ""
                    if os.path.exists(report):
                        with open(report) as f:
                            lines = f.read().splitlines()
                        # 取报告核心部分
                        summary = "\n".join(l for l in lines if l.strip() and not l.startswith("#") and not l.startswith("```"))[:600]
                    runs.append({
                        "started_at": run.get("started_at", ""),
                        "duration_seconds": run.get("duration_seconds", 0),
                        "counts": run.get("counts", {}),
                        "auto_transitions": run.get("auto_transitions", {}),
                        "summary": summary,
                    })
                except Exception:
                    pass
    except Exception:
        pass
    result["curator"]["runs"] = runs[-5:][::-1]
    if runs:
        result["curator"]["last"] = runs[-1]
        result["last_run_at"] = runs[-1].get("started_at", "")
    # 2. 技能库状态（走 Hermes 代理，根治直接读 /root/.hermes/skills 的权限坑：
    #    Hermes 会周期性把技能目录重置为 700，hergent 用户读不到 → 返回空。
    #    改为经 ai_skills router 的 _hermes_skills 取 Hermes GET /v1/skills，稳定且带中文描述）
    try:
        from routers.ai_skills import _hermes_skills
        raw, err = _hermes_skills()
        if raw is not None:
            _prebuilt = ("hergent-milk-", "hergent-", "erp")
            items = []
            for s in raw:
                name = s.get("name", "")
                desc = s.get("description", "") or ""
                items.append({
                    "name": name,
                    "title": desc or name,
                    "description": desc,
                    "source": "prebuilt" if any(name.startswith(p) for p in _prebuilt) else "generated",
                })
            result["skills"]["total"] = len(items)
            result["skills"]["enabled"] = len(items)
            result["skills"]["items"] = items[:20]
        else:
            # 代理不可用（Hermes 未连）：降级为空，不抛错
            result["skills"]["total"] = 0
            result["skills"]["enabled"] = 0
            result["skills"]["items"] = []
    except Exception:
        pass
    return result

# === Phase 3A: 智能需求预测引擎 ===

@app.get("/api/forecast/product/{product_id}")
def forecast_product_api(request: Request, product_id: int, days: int = 14, method: str = "auto"):
    """Get detailed forecast for a single product.

    Query params:
    - days: forecast horizon (default 14)
    - method: auto/ses/holt/hw7/hw30 (default auto)
    """
    _auth(request)
    from domain.forecast_engine import forecast_product
    return forecast_product(product_id, forecast_days=days, method=method)

@app.get("/api/forecast/overview")
def forecast_overview_api(request: Request, top_n: int = 50, days: int = 14):
    """Get forecast overview for all active products, sorted by urgency."""
    _auth(request)
    from domain.forecast_engine import forecast_overview
    return forecast_overview(top_n=top_n, forecast_days=days)

@app.post("/api/forecast/batch")
async def forecast_batch_api(request: Request):
    """Batch forecast for multiple products.

    Body: {"product_ids": [1,2,3], "days": 14}
    """
    _auth(request)
    from domain.forecast_engine import forecast_batch
    body = await request.json()
    pids = body.get("product_ids", [])
    days = body.get("days", 14)
    return forecast_batch(pids, forecast_days=days)

@app.get("/api/forecast/safety-stock/{product_id}")
def safety_stock_api(request: Request, product_id: int, service_level: float = 0.95,
                      lead_time: int = 0, method: str = "normal"):
    """Calculate safety stock for a product (v91 fixed: uses sales history)."""
    _auth(request)
    from db.connection import get_db
    with get_db() as db_conn:
        row = db_conn.execute("SELECT lead_time_days FROM products WHERE id=?", (product_id,)).fetchone()
        lt = lead_time if lead_time > 0 else (row["lead_time_days"] if row else 7)
    import erp_db
    return erp_db.safety_stock_calculate(product_id, method=method,
                                          service_level=service_level, lead_time_days=lt)

# === Phase 3B: 智能采购建议引擎 ===

@app.post("/api/procurement/generate-plan")
async def procurement_generate_plan(request: Request):
    """Generate a procurement plan by analyzing all active products.

    Body: {"forecast_days": null, "min_urgency": "medium", "include_zero_stock": false}
    """
    _auth(request)
    from domain.procurement_planner import generate_procurement_plan
    body = await request.json()
    return generate_procurement_plan(
        forecast_days=body.get("forecast_days"),
        min_urgency=body.get("min_urgency", "medium"),
        include_zero_stock=body.get("include_zero_stock", False),
    )

@app.get("/api/procurement/plans")
def procurement_plans_list(request: Request, status: str = "", limit: int = 20, offset: int = 0):
    """List procurement plans."""
    _auth(request)
    from domain.procurement_planner import list_procurement_plans
    return list_procurement_plans(status=status, limit=limit, offset=offset)

@app.get("/api/procurement/plans/{plan_id}")
def procurement_plan_detail(request: Request, plan_id: int):
    """Get full plan details with all line items."""
    _auth(request)
    from domain.procurement_planner import get_procurement_plan
    return get_procurement_plan(plan_id)

@app.post("/api/procurement/plans/{plan_id}/submit")
def procurement_plan_submit(request: Request, plan_id: int):
    """Submit a draft plan for approval."""
    _auth(request)
    from domain.procurement_planner import submit_for_approval
    return submit_for_approval(plan_id)

@app.post("/api/procurement/plans/{plan_id}/approve")
def procurement_plan_approve(request: Request, plan_id: int):
    """Approve a plan and convert to purchase orders."""
    u = _auth(request)
    from domain.procurement_planner import approve_plan
    return approve_plan(plan_id, approver=u.get("display_name") or u.get("username", ""))

@app.post("/api/procurement/plans/{plan_id}/reject")
async def procurement_plan_reject(request: Request, plan_id: int):
    """Reject a procurement plan."""
    _auth(request)
    from domain.procurement_planner import reject_plan
    body = await request.json()
    return reject_plan(plan_id, reason=body.get("reason", ""))

@app.post("/api/procurement/plans/{plan_id}/modify")
async def procurement_plan_modify(request: Request, plan_id: int):
    """Modify a line item in a draft plan."""
    _auth(request)
    from domain.procurement_planner import modify_plan_item
    body = await request.json()
    return modify_plan_item(
        plan_id,
        item_id=body.get("item_id"),
        new_qty=body.get("final_qty"),
        new_supplier_id=body.get("supplier_id"),
        note=body.get("note", ""),
    )

@app.post("/api/procurement/push")
def procurement_push(request: Request, plan_id: int = 0):
    """Push a procurement plan to WeCom. If plan_id=0, generate new plan first."""
    _admin(request)
    from notify.procurement_notify import push_procurement_plan
    from domain.procurement_planner import generate_procurement_plan, get_procurement_plan

    if plan_id == 0:
        plan = generate_procurement_plan(min_urgency="medium")
    else:
        detail = get_procurement_plan(plan_id)
        if "error" in detail:
            return detail
        plan = detail["plan"]
        plan["items"] = detail["items"]
        # Rebuild supplier grouping
        suppliers = {}
        for item in detail["items"]:
            sid = item.get("supplier_id", 0)
            if sid not in suppliers:
                suppliers[sid] = {"supplier_id": sid, "supplier_name": item.get("supplier_name", ""), "item_count": 0, "amount": 0}
            suppliers[sid]["item_count"] += 1
            suppliers[sid]["amount"] += item.get("amount", 0)
        plan["suppliers"] = list(suppliers.values())

    return push_procurement_plan(plan)

@app.post("/api/procurement/auto-generate")
def procurement_auto_generate(request: Request):
    """Auto-generate procurement plan and push to WeCom (scheduler endpoint)."""
    _admin(request)
    from notify.procurement_notify import auto_generate_and_push
    return auto_generate_and_push()

# === v92: Wastage / Loss tracking (Phase 4A) ===
@app.post("/api/wastage/create")
async def wastage_create(request: Request):
    u = _auth(request); d = await request.json()
    from domain.wastage_tracker import create_wastage_order
    return create_wastage_order(
        w_type=d.get("type", "expired"),
        warehouse_id=d.get("warehouse_id", 1),
        items=d.get("items", []),
        note=d.get("note", ""),
        operator_id=u.get("display_name") or u.get("username", ""),
    )

@app.get("/api/wastage/list")
def wastage_list(request: Request):
    _auth(request)
    from domain.wastage_tracker import list_wastage_orders
    status = request.query_params.get("status", "")
    w_type = request.query_params.get("type", "")
    limit = int(request.query_params.get("limit", 100))
    return list_wastage_orders(status=status, w_type=w_type, limit=limit)

@app.get("/api/wastage/summary")
def wastage_summary_api(request: Request):
    _auth(request)
    from domain.wastage_tracker import wastage_summary
    days = int(request.query_params.get("days", 30))
    return wastage_summary(days=days)

@app.get("/api/wastage/suggest-from-expiry")
def wastage_suggest(request: Request):
    """Suggest items for wastage disposal based on expired inventory."""
    _auth(request)
    from domain.wastage_tracker import suggest_from_expiry
    wh = int(request.query_params.get("warehouse_id", 1))
    return suggest_from_expiry(warehouse_id=wh)

# 🔴 v465i 修路由遮蔽：FastAPI 按**注册顺序**逐条匹配，静态段必须排在 `{wid}` 之前。
#    原顺序是 `/create` `/list` `/{wid}` `/{wid}/reject` `/summary` `/suggest-from-expiry`
#    —— `/summary` 与 `/suggest-from-expiry` 排在 `/{wid}` **后面**，于是它们被当成
#    `/{wid}` 的 `wid: int` 去解析 ⇒ 字符串转 int 失败 ⇒ **恒 422**，两个端点从来没可用过。
#    （`/{wid}/reject` 有**两段**，不会被单段的 `/{wid}` 吃掉，留在后面是安全的。）

@app.get("/api/wastage/{wid}")
def wastage_detail(wid: int, request: Request):
    _auth(request)
    from domain.wastage_tracker import get_wastage_detail
    return get_wastage_detail(wid)

@app.post("/api/wastage/{wid}/reject")
def wastage_reject(wid: int, request: Request):
    u = _auth(request)
    from domain.wastage_tracker import reject_wastage
    return reject_wastage(wid, operator_id=u.get("display_name") or u.get("username", ""))

# === v41: 数据治理 (v23 enhanced: fuzzy dedup + merge preview + quick check) ===
@app.get("/api/duplicates/{table}")
def find_dupes(table: str, request: Request):
    threshold = float(request.query_params.get("threshold", 0.6))
    return db.find_duplicates(table, threshold)

@app.get("/api/duplicates/check")
def quick_dup_check(request: Request):
    table = request.query_params.get("table", "contacts")
    name = request.query_params.get("name", "")
    phone = request.query_params.get("phone", "")
    return db.check_quick_duplicate(table, name, phone)

@app.get("/api/merge/preview")
def merge_preview(request: Request):
    table = request.query_params.get("table", "contacts")
    master_id = int(request.query_params.get("master", 0))
    dup_id = int(request.query_params.get("dup", 0))
    return db.get_merge_preview(table, master_id, dup_id) or {}

@app.post("/api/merge-contacts")
async def merge_cts(request: Request):
    u = _auth(request); d = await request.json()
    r = db.merge_contacts(d.get("master_id"), d.get("duplicate_id"),
                         u.get('display_name') or u.get('username', ''))
    db.audit_log(u.get('display_name') or u.get('username', ''), f"合并客户: {d.get('master_id')}←{d.get('duplicate_id')}", "contacts")
    return r

@app.post("/api/merge-products")
async def merge_prds(request: Request):
    u = _auth(request); d = await request.json()
    r = db.merge_products(d.get("master_id"), d.get("duplicate_id"),
                         u.get('display_name') or u.get('username', ''))
    db.audit_log(u.get('display_name') or u.get('username', ''), f"合并商品: {d.get('master_id')}←{d.get('duplicate_id')}", "products")
    return r

@app.get("/api/notification-channels")
def notif_channels(request: Request): _auth(request); return db.get_notification_channels()
@app.post("/api/notification-channels")
async def save_channel(request: Request):
    u = _auth(request); d = await request.json(); db.save_notification_channel(d.get("name"),d.get("channel_type"),d.get("config","{}"),d.get("is_active",1))
    return {"success":True}

# === v42: 运营工具 ===
@app.post("/api/force-logout")
async def force_logout_api(request: Request):
    u = _auth(request); d = await request.json(); db.force_logout(d.get("token","")); return {"success":True}

import ai_tools

@app.post("/api/ai/parse-product-name")
async def parse_prod_name(request: Request):
    """Parse product name like '农夫山泉550ml×24瓶' into structured fields."""
    u = _auth(request)
    d = await request.json()
    name = d.get("name", "")
    if not name:
        return {"error": "请提供商品名称"}
    use_ai = d.get("use_ai", True)
    if use_ai:
        result = ai_engine.parse_product_name_ai(name)
    else:
        result = ai_engine.parse_product_name(name)
    return result

@app.post("/api/ai/dedup-judge")
async def dedup_judge(request: Request):
    """AI judges uncertain fuzzy-matched pairs for duplicate detection."""
    u = _auth(request)
    d = await request.json()
    pairs = d.get("pairs", [])
    if not pairs:
        return {"results": []}
    judged = ai_engine.ai_dedup_judge(pairs)
    return {"results": judged}

@app.get("/api/catalog-health")
def catalog_health(request: Request):
    """Get catalog data quality score 0-100."""
    _auth(request)
    return ai_tools.tool_catalog_health()

@app.post("/api/ai/analyze")
async def ai_analyze(request: Request):
    """AI-powered ERP analysis using Hermes tool system."""
    u = _auth(request)
    if db.get_ai_mode() == "disabled":
        return {"error": "AI功能已被管理员禁用。", "type": "error"}
    d = await request.json()
    q = d.get("question", "")
    if q:
        # Natural Language Query
        result = ai_tools.nlq_process(q)
        result["type"] = "nlq"
    else:
        # Full analysis
        result = ai_tools.ai_analyze(d.get("type", "full"))
        result["type"] = "analysis"
    return result

@app.get("/api/ai/tools")
def list_ai_tools():
    """List all available AI tools (Hermes-compatible registry)."""
    return {name: {"description": v["description"], "params": v.get("params", [])} for name, v in ai_tools.AI_TOOLS.items()}

@app.post("/api/ai/tools/{tool_name}")
async def call_ai_tool(tool_name: str, request: Request):
    """Call a specific AI tool with parameters. Hermes-compatible interface."""
    if db.get_ai_mode() == "disabled":
        return {"error": "AI功能已被管理员禁用。"}
    d = await request.json()
    return ai_tools.get_tool(tool_name, **d)

@app.get("/api/ai/daily-report")
def get_daily_report(request: Request):
    """Get AI-generated daily business report."""
    _auth(request)
    return ai_tools.tool_generate_daily_report()

@app.get("/api/ai/dashboard-summary")
def get_dashboard_summary(request: Request):
    """Get complete dashboard summary for AI analysis."""
    _auth(request)
    return ai_tools.tool_dashboard_summary()

@app.get("/api/ai/insights")
def get_ai_insights(request: Request):
    """Get AI-generated insights and recommendations."""
    _auth(request)
    return ai_tools.ai_analyze()

# === v107.146: 采购计划 → 采购订单转换 ===
@app.post("/api/procurement/plans/{plan_id}/convert")
async def procurement_plan_convert(request: Request, plan_id: int):
    """将采购计划(已审批)转换为采购订单 — 按供应商分组生成 PO (P0-3)"""
    u = _auth(request)
    from domain.procurement_planner import get_procurement_plan
    from db.queries.purchases import purchase_order_create
    plan = get_procurement_plan(plan_id)
    if not plan or plan.get("error"):
        raise HTTPException(404, plan.get("error", "采购计划不存在"))
    if plan.get("status") not in ("approved", "pending_approval", "draft"):
        raise HTTPException(400, f"计划状态为 {plan.get('status')}，不可转单")
    items = plan.get("items") or []
    if not items:
        raise HTTPException(400, "计划无明细")
    by_sup = {}
    for it in items:
        qty = int(it.get("final_qty") or it.get("suggested_qty") or 0)
        if qty <= 0:
            continue
        sid = it.get("supplier_id") or 0
        by_sup.setdefault(sid, []).append({
            "product_id": it.get("product_id"),
            "product_name": it.get("product_name") or "",
            "quantity": qty,
            "unit_price": float(it.get("unit_price") or 0),
        })
    created = []
    for sid, its in by_sup.items():
        if not sid:
            continue
        r = purchase_order_create(sid, its, operator_id=str(u.get("id", "")), note=f"由采购计划#{plan_id}转单")
        if "error" not in r:
            created.append(r)
    return {"success": True, "count": len(created), "orders": created}

# === v107.146: AI 订单智能审核 (P1-7a) ===
@app.post("/api/ai/review-order")
async def ai_review_order(request: Request):
    """AI 初审销售订单 — 规则+LLM 双层: 价格偏离/新客大额/库存不足/额度超限"""
    u = _auth(request)
    d = await request.json()
    oid = int(d.get("order_id") or 0)
    from db.queries.sales import sale_order_get
    o = sale_order_get(oid)
    if not o:
        raise HTTPException(404, "订单不存在")
    order, items = o.get("order", {}), o.get("items", [])
    checks, risk = [], 0
    # 1) 客户额度
    try:
        from db.connection import get_db
        with get_db() as db:
            cu = db.execute("SELECT name, credit_limit FROM contacts WHERE id=?", (order.get("customer_id"),)).fetchone()
            used = db.execute("SELECT COALESCE(SUM(amount-paid_amount),0) FROM receivables WHERE type='ar' AND contact_id=? AND status IN ('unpaid','partial','overdue')", (order.get("customer_id"),)).fetchone()[0]
        if cu and cu["credit_limit"] and float(cu["credit_limit"]) > 0:
            over = float(used) + float(order.get("total_amount", 0)) > float(cu["credit_limit"])
            checks.append({"name": "信用额度", "pass": not over, "detail": f"欠款 ¥{float(used):.2f}+本单 ¥{float(order.get('total_amount',0)):.2f} vs 额度 ¥{cu['credit_limit']:.2f}"})
            if over: risk += 30
    except Exception:
        pass
    # 2) 大额新客
    if float(order.get("total_amount", 0)) >= 5000 and not order.get("received_amount"):
        checks.append({"name": "大额订单", "pass": False, "detail": "单笔 ≥¥5000 建议人工复核"})
        risk += 20
    # 3) 库存可用性
    shortage = []
    try:
        from db.connection import get_db
        with get_db() as db:
            for it in items:
                inv = db.execute("SELECT COALESCE(SUM(quantity),0) q FROM inventory WHERE product_id=? AND warehouse_id=?", (it["product_id"], order.get("warehouse_id") or 1)).fetchone()
                if inv and inv[0] < it["quantity"]:
                    shortage.append(f"{it.get('product_name') or it['product_id']}: 需{it['quantity']} 库存{inv[0]}")
    except Exception:
        pass
    if shortage:
        checks.append({"name": "库存充足", "pass": False, "detail": "缺货: " + "; ".join(shortage[:3])})
        risk += 25
    # 4) 价格偏离(平均单价 vs 商品档案参考价)
    price_diff = []
    try:
        from db.connection import get_db
        with get_db() as db:
            for it in items:
                p = db.execute("SELECT name, price FROM products WHERE id=?", (it["product_id"],)).fetchone()
                if p and p["price"]:
                    diff = abs(float(it["unit_price"]) - float(p["price"])) / float(p["price"])
                    if diff > 0.3:
                        price_diff.append(f"{p['name']}: 单价¥{it['unit_price']} vs 档案¥{p['price']}")
    except Exception:
        pass
    if price_diff:
        checks.append({"name": "价格合理", "pass": False, "detail": "; ".join(price_diff[:3])})
        risk += 20
    decision = "approve" if risk < 20 else ("review" if risk < 50 else "reject")
    checks.append({"name": "综合风险", "pass": risk < 50, "detail": f"风险分 {risk}/100"})
    try:
        from db.connection import get_db
        import json as _json
        with get_db() as db:
            db.execute("INSERT INTO ai_advice_log (task_type, entity_type, entity_id, advice_text, decision, modified_by_user) VALUES (?,?,?,?,?,?)",
                ("order_review", "sale_order", oid, _json.dumps(checks, ensure_ascii=False)[:2000], decision, str(u.get("id", ""))))
            db.commit()
    except Exception:
        pass
    return {"success": True, "order_id": oid, "decision": decision, "risk_score": risk, "checks": checks, "summary": ("通过" if decision == "approve" else "需人工复核" if decision == "review" else "建议驳回")}

# === v107.146: AI Agent 执行订单动作 (P1-7b) ===
@app.post("/api/ai/execute-order-action")
async def ai_execute_order_action(request: Request):
    """AI Agent 执行订单动作: approve/reject/cancel/deliver — 审计+幂等+状态机校验"""
    u = _auth(request)
    d = await request.json()
    oid = int(d.get("order_id") or 0)
    action = str(d.get("action") or "")
    if action not in ("approve", "reject", "cancel", "deliver"):
        raise HTTPException(400, "action 必须为 approve/reject/cancel/deliver")
    from db.connection import get_db
    from db.queries.sales import sale_order_get
    from erp_db import idempotency_get, idempotency_put
    ik = d.get("idempotency_key") or f"ai-exec-{oid}-{action}"
    ex = idempotency_get(ik)
    if ex:
        return {"success": True, "idempotent": True, "order_id": oid, "result": ex}
    o = sale_order_get(oid)
    if not o:
        raise HTTPException(404, "订单不存在")
    order = o.get("order", {})
    st = order.get("status", "")
    # 阶段 1（第 3 项）：deliver / cancel 的闸门**只留在 db 层**。
    # 🔴 原先这里各写一份 `status IN (...)`，与 db 层并不是同一套：
    #    · deliver 只认 draft/confirmed，而 `sale_order_deliver` 已认 picking/approved
    #      ⇒ 拣货中的单在路由层就被拦死，db 层根本没机会执行；
    #    · cancel 的集合散落两处，改一处忘一处就会分叉。
    # 现在统一由 `doc_state` 判定，路由层不再复述状态机。
    # 执行
    if action == "deliver":
        from db.queries.sales import sale_order_deliver
        r = sale_order_deliver(oid)
    elif action == "cancel":
        from db.queries.sales import sale_order_cancel
        r = sale_order_cancel(oid, str(u.get("id", "")))
    elif action == "approve":
        # 阶段 1（第 3 项）：**原先裸写 `SET status='confirmed' WHERE id=?`** ——
        # AI 可以把一张已签收（signed）甚至已作废（cancelled）的单改成「已确认」，
        # 库存不动、AR 不动，只把状态改了，且零报错。现在走白名单 + 中文原因。
        from db.queries.doc_state import check_transition, set_doc_status, IllegalTransition
        try:
            check_transition('sale_order', st, 'confirmed')
        except IllegalTransition as e:
            raise HTTPException(400, str(e))
        # v859（T5-a）：写入收口到单一源 —— 校验 + 乐观锁 + doc_versions 留痕一次到位。
        with get_db() as db:
            try:
                set_doc_status(db, 'sale_order', oid, 'confirmed',
                               operator_id=str(u.get("id", "")))
                db.commit()
            except IllegalTransition as e:
                raise HTTPException(409, "这张单刚被别人改过状态，本次确认未生效：%s" % e)
        r = {"success": True, "status": "confirmed"}
    elif action == "reject":
        from db.queries.doc_state import check_transition, set_doc_status, IllegalTransition
        try:
            check_transition('sale_order', st, 'rejected')
        except IllegalTransition as e:
            raise HTTPException(400, str(e))
        # v859（T5-a）：同上，收口到单一写入口（含留痕）。
        with get_db() as db:
            try:
                set_doc_status(db, 'sale_order', oid, 'rejected',
                               operator_id=str(u.get("id", "")))
                db.commit()
            except IllegalTransition as e:
                raise HTTPException(409, "这张单刚被别人改过状态，本次驳回未生效：%s" % e)
        r = {"success": True, "status": "rejected"}
    if "error" in r:
        raise HTTPException(400, r["error"])
    # 审计
    try:
        from db.connection import get_db as _g
        with _g() as db:
            db.execute("INSERT INTO audit_logs (user_name, action, module, ref_id, detail) VALUES (?,?,?,?,?)",
                (u.get("display_name") or "AI Agent", f"ai_exec_{action}", "sale_order", str(oid), f"AI Agent 执行 {action}"))
            db.commit()
    except Exception:
        pass
    idempotency_put(ik, action, oid, '', conn=None)
    return {"success": True, "order_id": oid, "action": action, "result": r}

# === v107.146: AI 自动补货建议 (P2-9a) ===
@app.get("/api/ai/replenishment")
def ai_replenishment(request: Request, warehouse_id: int = 1, limit: int = 20):
    """自动补货建议 — 安全库存+在途+预测需求"""
    _auth(request)
    from db.connection import get_db
    with get_db() as db:
        rows = db.execute("""
            SELECT p.id product_id, p.name product_name, p.safety_stock,
                   COALESCE((SELECT SUM(quantity) FROM inventory WHERE product_id=p.id AND warehouse_id=?),0) stock,
                   COALESCE((SELECT SUM(quantity) FROM purchase_order_items poi JOIN purchase_orders po ON poi.order_id=po.id WHERE poi.product_id=p.id AND po.status IN ('draft','confirmed','pending_approval')),0) on_order
            FROM products p WHERE p.safety_stock>0 ORDER BY p.safety_stock DESC LIMIT ?
        """, (warehouse_id, limit)).fetchall()
        out = []
        for r in rows:
            stock, on_order, ss = r["stock"], r["on_order"], r["safety_stock"]
            need = ss - stock - on_order
            if need > 0:
                out.append({"product_id": r["product_id"], "product_name": r["product_name"], "safety_stock": ss, "current_stock": stock, "on_order": on_order, "suggest_qty": need, "reason": f"安全库存{ss} - 现有{stock} - 在途{on_order} = 需补{need}"})
        return {"success": True, "warehouse_id": warehouse_id, "suggestions": out[:limit]}

# === v107.146: AI 价格建议 (P2-9b) ===
@app.post("/api/ai/price-suggestion")
async def ai_price_suggestion(request: Request):
    """价格建议 — 基于客户专属价+最近成交价+成本价"""
    u = _auth(request)
    d = await request.json()
    pid = int(d.get("product_id") or 0)
    cid = int(d.get("customer_id") or 0)
    from db.connection import get_db
    with get_db() as db:
        p = db.execute("SELECT name, sale_price, purchase_price FROM products WHERE id=?", (pid,)).fetchone()
        if not p:
            raise HTTPException(404, "商品不存在")
        base = float(p["sale_price"] or 0)
        cost = float(p["purchase_price"] or 0)
        # 客户专属价 (customer_prices 无 id 列, 联合主键, 不 ORDER BY)
        cp = db.execute("SELECT price FROM customer_prices WHERE product_id=? AND customer_id=? LIMIT 1", (pid, cid)).fetchone() if cid else None
        suggested = float(cp["price"]) if cp and cp["price"] else base
        # 最近成交价
        last = db.execute("SELECT unit_price FROM sale_order_items WHERE product_id=? ORDER BY id DESC LIMIT 1", (pid,)).fetchone()
        last_price = float(last["unit_price"]) if last else None
        margin = (suggested - cost) / suggested * 100 if suggested > 0 else 0
        return {"success": True, "product_id": pid, "product_name": p["name"], "suggested_price": round(suggested, 2), "min_price": round(max(cost * 1.05, suggested * 0.85), 2), "max_price": round(suggested * 1.15, 2), "cost_price": cost, "margin_pct": round(margin, 1), "customer_price": float(cp["price"]) if cp and cp["price"] else None, "last_sold_price": last_price, "basis": "客户专属价" if cp and cp["price"] else ("档案价" if not last_price else "最近成交价")}

# === v107.146: AI 交期承诺 (P2-9c) ===
@app.get("/api/ai/delivery-promise")
def ai_delivery_promise(request: Request, order_id: int = 0):
    """交期承诺 — 库存满足直接承诺, 否则按在途+生产周期估算"""
    _auth(request)
    from db.connection import get_db
    from db.queries.sales import sale_order_get
    o = sale_order_get(order_id)
    if not o:
        raise HTTPException(404, "订单不存在")
    order, items = o.get("order", {}), o.get("items", [])
    with get_db() as db:
        blockers = []
        est_days = 1
        for it in items:
            inv = db.execute("SELECT COALESCE(SUM(quantity),0) q FROM inventory WHERE product_id=? AND warehouse_id=?", (it["product_id"], order.get("warehouse_id") or 1)).fetchone()
            if inv and inv[0] < it["quantity"]:
                need = it["quantity"] - inv[0]
                po = db.execute("SELECT COALESCE(SUM(poi.quantity),0) q FROM purchase_order_items poi JOIN purchase_orders po ON poi.order_id=po.id WHERE poi.product_id=? AND po.status IN ('draft','confirmed','pending_approval')", (it["product_id"],)).fetchone()
                on_order = po[0] if po else 0
                days = 3 if on_order >= need else 7
                est_days = max(est_days, days)
                blockers.append({"product": it.get("product_name") or it["product_id"], "short": need, "on_order": on_order, "est_days": days})
    from datetime import datetime, timedelta
    promise = (datetime.now() + timedelta(days=est_days)).strftime("%Y-%m-%d")
    return {"success": True, "order_id": order_id, "promise_date": promise, "est_days": est_days, "confidence": "high" if not blockers else "medium", "blockers": blockers}

# === v107.146: 出库单(拣货波次)列表 — P2-10 ===
@app.get("/api/pick-waves")
def pick_waves_list(request: Request, status: str = "", limit: int = 50, offset: int = 0):
    """出库单列表 — 发货自动生成, 关联销售订单"""
    _auth(request)
    from db.connection import get_db
    with get_db() as db:
        w = "WHERE pw.status=? " if status else ""
        rows = db.execute(f"""
            SELECT pw.*, w.name AS warehouse_name,
                   (SELECT COUNT(*) FROM pick_wave_items pwi WHERE pwi.wave_id=pw.id) AS item_count,
                   (SELECT COALESCE(SUM(pwi.quantity),0) FROM pick_wave_items pwi WHERE pwi.wave_id=pw.id) AS total_qty
            FROM pick_waves pw LEFT JOIN warehouses w ON pw.warehouse_id=w.id
            {w}ORDER BY pw.id DESC LIMIT ? OFFSET ?""", (status, limit, offset) if status else (limit, offset)).fetchall()
        return {"success": True, "data": [dict(r) for r in rows]}

@app.get("/api/pick-waves/{wid}")
def pick_wave_detail(request: Request, wid: int):
    """出库单明细 — 含商品行与来源销售订单"""
    _auth(request)
    from db.connection import get_db
    with get_db() as db:
        pw = db.execute("SELECT pw.*, w.name AS warehouse_name FROM pick_waves pw LEFT JOIN warehouses w ON pw.warehouse_id=w.id WHERE pw.id=?", (wid,)).fetchone()
        if not pw:
            raise HTTPException(404, "出库单不存在")
        items = db.execute("""
            SELECT pwi.*, p.name AS product_name, so.order_no AS sale_order_no
            FROM pick_wave_items pwi LEFT JOIN products p ON pwi.product_id=p.id
            LEFT JOIN sale_orders so ON pwi.sale_order_id=so.id WHERE pwi.wave_id=?""", (wid,)).fetchall()
        return {"success": True, "wave": dict(pw), "items": [dict(r) for r in items]}

# === v74: Invoice OCR ===
@app.post("/api/ocr/invoice")
async def ocr_invoice(request: Request):
    """Upload invoice image, return recognized fields."""
    _auth(request)
    d = await request.json()
    image_b64 = d.get("image", "")
    if not image_b64: raise HTTPException(400, "请上传发票图片(base64)")
    if "," in image_b64 and image_b64.startswith("data:"):
        image_b64 = image_b64.split(",", 1)[1]
    from ocr import recognize_invoice
    result = recognize_invoice(image_b64)
    return result

@app.post("/api/ocr/receipt")
async def ocr_receipt(request: Request):
    """Upload receipt image, return recognized fields."""
    _auth(request)
    d = await request.json()
    image_b64 = d.get("image", "")
    if not image_b64: raise HTTPException(400, "请上传小票图片(base64)")
    if "," in image_b64 and image_b64.startswith("data:"):
        image_b64 = image_b64.split(",", 1)[1]
    from ocr import recognize_receipt
    result = recognize_receipt(image_b64)
    return result

@app.get("/")
def index(): return FileResponse(os.path.join(STATIC,"index.html"))

# === v4 新增: 日报、导入、FEFO ===
@app.post("/api/import/products")
async def import_products(request: Request):
    u = _auth(request); d = await request.json()
    r = db.import_products(d.get("items",[]))
    db.audit_log(u.get('display_name') or u.get('username',''),f"导入了{r['created']}个商品","import")
    return {"success":True,**r}

@app.post("/api/import/contacts")
async def import_contacts(request: Request):
    u = _auth(request); d = await request.json()
    r = db.import_contacts(d.get("items",[]))
    db.audit_log(u.get('display_name') or u.get('username',''),f"导入了{r['created']}个联系人","import")
    return {"success":True,**r}

@app.get("/api/fefo/{product_id}")
def fefo_suggestions(product_id: int, warehouse_id: int=1):
    return db.get_fefo_suggestions(product_id, warehouse_id)

# === v5: 退货、对账单、业绩、利润、调拨 ===
@app.post("/api/products/bulk-update-price")
async def bulk_update_price(request: Request):
    u = _auth(request); d = await request.json()
    r = db.bulk_update_prices(d.get("brand",""),d.get("category",""),d.get("pct",0))
    db.audit_log(u.get('display_name') or u.get('username',''),f"批量调价 {r['pct']}% 影响{r['updated']}个商品","products")
    return {"success":True,**r}

@app.get("/api/order-templates")
def list_templates(request: Request, user_id: str=""): _auth(request); return db.get_order_templates(user_id)

@app.post("/api/order-templates")
async def create_template(request: Request):
    _auth(request)
    d = await request.json()
    tid = db.save_order_template(d.get("name"),d.get("customer_id",0),d.get("items",[]),d.get("user_id",""))
    return {"success":True,"id":tid}

@app.delete("/api/order-templates/{tid}")
def delete_template(tid: int, request: Request): _auth(request); db.delete_order_template(tid); return {"success":True}

import shutil
@app.post("/api/portal/generate/{contact_id}")
def generate_portal(contact_id: int, request: Request):
    token = db.generate_portal_token(contact_id)
    return {"success":True,"url":f"https://erp.hergent.cn/portal/{token}","token":token}

@app.get("/api/portal/{token}")
def portal_view(token: str):
    cust = db.get_customer_by_portal_token(token)
    if not cust: raise HTTPException(404,"链接无效或已过期")
    summary = db.get_customer_summary(cust['id'])
    cust_stmt = db.get_statement(cust['id'])
    return {"customer":cust,"summary":summary,"statement":cust_stmt}

@app.get("/api/portal/{token}/products")
def portal_products(token: str):
    """Browse products available for ordering."""
    cust = db.get_customer_by_portal_token(token)
    if not cust: raise HTTPException(404,"链接无效")
    with db.get_db() as conn:
        prods = [dict(r) for r in conn.execute(
            "SELECT id,name,spec,unit,sale_price,category,brand,image_url FROM products WHERE is_active=1 ORDER BY category,name LIMIT 100"
        ).fetchall()]
        # Apply customer-specific price level if exists
        for p in prods:
            price = conn.execute(
                "SELECT price FROM price_list_items pli JOIN price_lists pl ON pli.list_id=pl.id WHERE pli.product_id=? AND pl.is_active=1 AND pl.type='sale' ORDER BY pl.created_at DESC LIMIT 1",
                (p["id"],)
            ).fetchone()
            if price: p["custom_price"] = price[0]
        return {"products": prods}

@app.post("/api/portal/{token}/order")
async def portal_create_order(token: str, request: Request):
    """Customer places an order via portal."""
    cust = db.get_customer_by_portal_token(token)
    if not cust: raise HTTPException(404,"链接无效")
    d = await request.json()
    items = d.get("items", [])
    if not items: return {"error": "请至少添加一个商品"}
    total = sum(it.get("quantity",0)*it.get("unit_price",0) for it in items)
    with db.get_db() as conn:
        no = db._gen_no("SO") if hasattr(db,'_gen_no') else "SO"+datetime.now().strftime("%Y%m%d%H%M%S")
        conn.execute(
            "INSERT INTO sale_orders (order_no,customer_id,total_amount,status,order_date,delivery_address,note) VALUES (?,?,?,?,?,?,?)",
            (no, cust["id"], total, "draft", datetime.now().strftime("%Y-%m-%d"), d.get("address",""), d.get("note",""))
        )
        oid = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
        for it in items:
            conn.execute(
                "INSERT INTO sale_order_items (order_id,product_id,product_name,quantity,unit_price,amount) VALUES (?,?,?,?,?,?)",
                (oid, it.get("product_id",0), it.get("product_name",""), it.get("quantity",1), it.get("unit_price",0), it.get("quantity",1)*it.get("unit_price",0))
            )
        conn.commit()
        return {"success": True, "order_id": oid, "order_no": no, "total": total}

@app.get("/portal/{token}")
async def portal_page(token: str):
    """Serve the customer self-service portal page."""
    import os
    fp = os.path.join(STATIC, "portal.html")
    return FileResponse(fp) if os.path.exists(fp) else FileResponse(os.path.join(STATIC,"index.html"))

@app.get("/api/portal/{token}/orders")
def portal_orders(token: str):
    """Customer views their orders."""
    cust = db.get_customer_by_portal_token(token)
    if not cust: raise HTTPException(404,"链接无效")
    with db.get_db() as conn:
        orders = [dict(r) for r in conn.execute(
            "SELECT id,order_no,total_amount,status,order_date FROM sale_orders WHERE customer_id=? ORDER BY id DESC LIMIT 20",
            (cust["id"],)
        ).fetchall()]
        for o in orders:
            o["items"] = [dict(r) for r in conn.execute(
                "SELECT product_name,quantity,unit_price,amount FROM sale_order_items WHERE order_id=?",
                (o["id"],)
            ).fetchall()]
        return {"orders": orders}

@app.post("/api/products/{pid}/image")
async def upload_product_image(pid: int, request: Request):
    import os
    u = _auth(request); d = await request.json()
    # M2 (2026-07-25): magic-byte validation — reject disguised executables.
    from upload_security import validate_image_upload
    img_data = validate_image_upload(d.get("filename") or f"product_{pid}.jpg", d.get("data",""))
    img_dir = os.path.join(STATIC,"uploads")
    os.makedirs(img_dir, exist_ok=True)
    fname = f"product_{pid}.jpg"
    with open(os.path.join(img_dir,fname),"wb") as f: f.write(img_data)
    db.update_product_image(pid, f"/uploads/{fname}")
    return {"success":True,"url":f"/uploads/{fname}"}

@app.post("/api/bank-statements")
async def create_bank_statement(request: Request):
    u = _auth(request); d = await request.json()
    sid = db.bank_statement_create(d.get("bank_account_id"),d.get("statement_date",""),d.get("opening_balance",0),d.get("closing_balance",0))
    # Import transactions
    for txn in d.get("transactions",[]):
        db.bank_transaction_create(sid,txn.get("date",""),txn.get("description",""),txn.get("amount",0),txn.get("type","debit"))
    return {"success":True,"statement_id":sid}

@app.get("/api/bank-statements")
def list_bank_statements(request: Request, bank_account_id: int=0): _auth(request); return db.bank_statement_list(bank_account_id)

@app.get("/api/bank-transactions/{statement_id}")
def list_bank_transactions(statement_id: int, request: Request): _auth(request); return db.bank_transaction_list(statement_id)

@app.post("/api/bank-transactions/{tid}/match")
async def bank_transaction_match(tid: int, request: Request): d = await request.json(); db.bank_transaction_match(tid,d.get("ref_type",""),d.get("ref_id",0)); return {"success":True}

@app.post("/api/bank-transactions/{tid}/unmatch")
def bank_transaction_unmatch(tid: int, request: Request): db.bank_transaction_unmatch(tid); return {"success":True}

@app.post("/api/bank-auto-match/{statement_id}")
def bank_auto_match(statement_id: int, request: Request): _auth(request); return db.bank_auto_match(statement_id)

# === v68: Multi-Currency ===
@app.get("/api/currencies")
def list_currencies(request: Request): _auth(request); return db.currency_list()

@app.post("/api/currencies")
async def create_currency(request: Request): _auth(request); d = await request.json(); db.currency_create(d.get("code"),d.get("name"),d.get("symbol",""),d.get("decimal_places",2)); return {"success":True}

@app.post("/api/exchange-rates")
async def set_exchange_rate(request: Request): _auth(request); d = await request.json(); db.exchange_rate_set(d.get("from_currency"),d.get("to_currency"),d.get("rate",1),d.get("effective_date","")); return {"success":True}

@app.get("/api/exchange-rates")
def list_exchange_rates(request: Request): _auth(request); return db.exchange_rate_list()

@app.get("/api/exchange-rates/convert")
def convert_currency(request: Request, from_currency: str="", to_currency: str="", amount: float=0):
    _auth(request)
    rate = db.exchange_rate_get(from_currency,to_currency)
    if not rate: raise HTTPException(400,"未找到汇率")
    return {"rate":rate,"converted":amount*rate}

# === v68: Multi-Level Approval Workflow ===
@app.get("/api/auth/token")
def auth_by_token(request: Request):
    token = request.headers.get("Authorization","").replace("Bearer ","")
    if not token: raise HTTPException(401,"Missing token")
    t = db.api_token_validate(token)
    if not t: raise HTTPException(401,"Invalid or expired token")
    return {"success":True,"user_id":t['user_id'],"permissions":t['permissions']}

# === v70: Webhooks ===
@app.get("/manifest.json")
def manifest():
    return {"name":"Hergent","short_name":"Hergent","start_url":"/","display":"standalone","background_color":"#0a0f1a","theme_color":"#06b6d4","icons":[{"src":"/icon.png","sizes":"512x512","type":"image/png"}]}

# === v10: 拼音搜索、删除保护、批量分类、健康检查 ===
@app.get("/api/contacts/{cid}/can-delete")
def can_delete_contact(cid: int): return db.check_can_delete_contact(cid)

@app.post("/api/products/batch-update")
async def batch_update_products(request: Request):
    u = _auth(request); d = await request.json()
    # v107.38: 支持 is_active 批量软删/恢复(此前该字段被忽略 → 前端"批量停用"静默失效)
    if 'is_active' in d and d.get('ids'):
        r = db.batch_set_active(d.get('ids',[]), 1 if d.get('is_active') else 0)
        db.audit_log(u.get('display_name') or u.get('username',''),f"批量{'恢复' if d.get('is_active') else '删除(软删)'}{r['updated']}个商品","products")
        # v107.41: 批量软删/恢复同步写入商品修改记录(每商品一条 action='batch')
        uname = u.get('display_name') or u.get('username','')
        act = 'restore' if d.get('is_active') else 'delete'
        for pid in d.get('ids', []):
            try:
                db.log_product_changes(pid, uname, [('is_active', '1' if d.get('is_active') else '0', '1' if d.get('is_active') else '0')], act)
            except Exception:
                pass
        return {"success":True,**r}
    r = db.batch_update_category(d.get("ids",[]),d.get("category",""),d.get("brand",""))
    db.audit_log(u.get('display_name') or u.get('username',''),f"批量更新{r['updated']}个商品","products")
    return {"success":True,**r}

@app.post("/api/products/batch-price")
async def batch_price_products(request: Request):
    u = _auth(request); d = await request.json()
    r = db.batch_price_adjust(d.get("ids",[]), d.get("sale_price"), d.get("purchase_price"), d.get("pct_change"))
    db.audit_log(u.get('display_name') or u.get('username',''), f"批量调价{r['updated']}个商品","products")
    return {"success":True,**r}

# v157: 存量商品批量补进价 —— 进价（factory_price）是 v132 新补的列，存量 SKU 全为 0，
# 而**进价闸门开启**后报单导入对「行内与档案都无进价」的行拒收 → 没有本入口
# 「进价必填」上线当天老商品全部导不进来。（闸门默认关闭，见 v158 /api/forecast/factory-price-gate）
# 交互：商品档案 → 批量补进价（默认只列 factory_price<=0 的商品）。
# RBAC：前缀 /api/products 已映射到 data 模块（create），无需新增登记。
@app.post("/api/products/batch-factory-price")
async def batch_factory_price_products(request: Request):
    u = _auth(request); d = await request.json()
    if not isinstance(d.get("items"), list):
        raise HTTPException(400, "items 必须是数组")
    uname = u.get('display_name') or u.get('username','')
    r = db.batch_set_factory_prices(d.get("items") or [], _user=uname)
    _skip = r.get('skipped') or []
    db.audit_log(uname, f"批量补进价 {r['updated']} 个商品（跳过 {len(_skip)}）", "products")
    return {"success":True, **r}

@app.post("/api/products/batch-status")
async def batch_status_products(request: Request):
    u = _auth(request); d = await request.json()
    r = db.batch_update_status(d.get("ids",[]), d.get("status",""))
    db.audit_log(u.get('display_name') or u.get('username',''), f"批量更新{r['updated']}个商品状态→{d.get('status','')}","products")
    return {"success":True,**r}

@app.post("/api/contacts/batch-update")
async def batch_update_contacts(request: Request):
    u = _auth(request); d = await request.json()
    r = db.batch_contact_update(d.get("ids",[]), **{k:v for k,v in d.items() if k not in ('ids',)})
    db.audit_log(u.get('display_name') or u.get('username',''), f"批量更新{r['updated']}个客户","contacts")
    return {"success":True,**r}

# v23: Product attribute templates
@app.get("/api/product-templates")
def list_attr_templates():
    return db.get_attr_templates()

@app.get("/api/product-attributes/{pid}")
def get_prod_attrs(pid: int):
    return db.get_product_attr_values(pid)

@app.put("/api/product-attributes/{pid}")
async def save_prod_attrs(pid: int, request: Request):
    u = _auth(request); d = await request.json()
    r = db.save_product_attr_values(pid, d.get("values", {}))
    return {"success": True, **r}

@app.get("/api/ai-audit-log")
def ai_audit_log(request: Request):
    """List AI operation audit logs, optionally filtered by role."""
    _auth(request)
    role = request.query_params.get("role", "")
    limit = request.query_params.get("limit", "50")
    return db.get_ai_audit_logs(role, int(limit))

@app.post("/api/ai-rollback/{log_id}")
async def ai_rollback(log_id: int, request: Request):
    """Roll back an AI operation by audit log ID."""
    u = _auth(request)
    ok, msg = db.rollback_ai_operation(log_id)
    return {"success": ok, "message": msg}

@app.get("/api/ai-mode")
def get_ai_mode():
    """Get current AI working mode: auto / readonly / disabled."""
    return {"mode": db.get_ai_mode()}

@app.put("/api/ai-mode")
async def set_ai_mode(request: Request):
    """Set AI working mode."""
    # 🔴 v325（2026-09-29）越权修复：此前只 `_auth(request)` ⇒ **任何登录员工**
    #   都能把全租户 AI 一键改成 disabled/readonly —— 员工能关掉老板的 AI。
    #   与本次「AI 消耗积分 ⇒ 默认只给管理员和老板」同一主题：开关本身也属管理动作。
    #   ⚠️ 判据用 `_admin`（role ∈ {admin,boss}）而非模块，理由同 `/api/role-permissions`
    #      的豁免：`_admin` 按**角色名**把关，不依赖 `chat` 模块 —— 否则把 boss 自己的
    #      `chat` 撤掉后就再也开不回来了（自我锁死且无法自救）。
    _admin(request)
    d = await request.json()
    mode = d.get("mode", "auto")
    ok = db.set_ai_mode(mode)
    return {"success": ok, "mode": db.get_ai_mode()}

# v24: Variant & hierarchy endpoints
@app.get("/api/option-types")
def list_option_types():
    return db.get_option_types()

@app.post("/api/option-types")
async def create_option_type(request: Request):
    d = await request.json()
    oid = db.save_option_type(d.get("name", ""))
    return {"success": True, "id": oid}

@app.post("/api/option-types/{ot_id}/values")
async def create_option_value(ot_id: int, request: Request):
    d = await request.json()
    vid = db.save_option_value(ot_id, d.get("value", ""))
    return {"success": True, "id": vid}

@app.get("/api/products/{pid}/options")
def get_prod_options(pid: int):
    return db.get_product_options(pid)

@app.put("/api/products/{pid}/options")
async def set_prod_options(pid: int, request: Request):
    d = await request.json()
    db.set_product_options(pid, d.get("option_type_ids", []))
    return {"success": True}

@app.post("/api/products/{pid}/generate-variants")
async def generate_variants(pid: int, request: Request):
    d = await request.json()
    return db.generate_variant_matrix(pid, d.get("sale_price"), d.get("purchase_price"))

@app.get("/api/products/{pid}/variants")
def get_variants(pid: int):
    return db.get_product_variants_full(pid)

@app.put("/api/variants/{vid}")
async def update_variant_endpoint(vid: int, request: Request):
    d = await request.json()
    return db.update_variant(vid, **d)

@app.get("/api/customer-hierarchy")
def customer_tree():
    return db.get_customer_tree()

@app.get("/api/customer-hierarchy/{pid}/ar")
def hierarchy_ar(pid: int):
    return db.get_hierarchy_ar(pid)

@app.put("/api/contacts/{cid}/parent")
async def set_contact_parent(cid: int, request: Request):
    _auth(request)
    d = await request.json()
    return db.set_customer_parent(cid, d.get("parent_id", 0))

@app.get("/api/contacts/{cid}/children")
def get_contact_children(cid: int):
    return db.get_customer_children(cid)

# v25: Rebate + Batch Trace endpoints
@app.put("/api/rebate-contracts/{cid}/tiers")
async def set_rebate_tiers(cid: int, request: Request):
    u = _auth(request)
    d = await request.json()
    r = db.save_rebate_tiers(cid, d.get("tiers", []))
    if r.get("success"):
        db.audit_log(u.get('display_name') or u.get('username', ''), f"设置返利阶梯 合同#{cid}", "finance")
    return r

# v111: 年度合同按 1~12 月构成 —— 月度目标读写
@app.get("/api/rebate-contracts/{cid}/months")
def get_rebate_months(cid: int, request: Request):
    _auth(request)
    return db.get_rebate_contract_months(cid)

@app.put("/api/rebate-contracts/{cid}/months")
async def set_rebate_months(cid: int, request: Request):
    u = _auth(request)
    d = await request.json()
    r = db.set_rebate_contract_months(cid, d.get("months", []))
    if r.get("success"):
        db.audit_log(u.get('display_name') or u.get('username', ''),
                     f"保存月度目标 合同#{cid} 共{r.get('updated', 0)}个月", "finance")
    return r

# v111: 合同月度全景（月度目标 / 分品牌达成 / 试算返利 / 已计提 / 累计）
@app.get("/api/rebate-contracts/{cid}/overview")
def get_rebate_overview(cid: int, request: Request):
    _auth(request)
    return db.get_rebate_contract_overview(cid)

@app.post("/api/rebate-contracts/{cid}/accrue")
async def accrue_rebate_endpoint(cid: int, request: Request):
    u = _auth(request)
    try:
        d = await request.json()
    except Exception:
        d = {}
    r = db.accrue_rebate(cid, d.get("month"))
    if r.get("success"):
        db.audit_log(u.get('display_name') or u.get('username', ''),
                     f"计提返利 合同#{cid} {r.get('month')} ¥{r.get('rebate', 0):.0f}", "finance")
    return r

@app.get("/api/rebate-contracts/{cid}/accruals")
def get_rebate_accruals_endpoint(cid: int, request: Request):
    _auth(request)
    return db.get_rebate_accruals(cid)

@app.post("/api/rebate-contracts/{cid}/settle")
async def settle_rebate_endpoint(cid: int, request: Request):
    u = _auth(request)
    r = db.settle_rebate(cid)
    if r.get("success"):
        db.audit_log(u.get('display_name') or u.get('username',''), f"结算返利 ¥{r.get('settled_amount',0):.0f}", "finance")
    return r

@app.get("/api/rebate-summary")
def rebate_summary(request: Request):
    _auth(request)
    cid = request.query_params.get("contact_id")
    return db.get_rebate_summary(int(cid) if cid else None)

# v114 (B2-2): 返利申领 + 审批状态机端点
@app.get("/api/rebate-contracts/{cid}/claim")
def get_rebate_claim_endpoint(cid: int, request: Request):
    _auth(request)
    return db.get_rebate_claim(cid)

@app.post("/api/rebate-contracts/{cid}/claim")
async def submit_rebate_claim_endpoint(cid: int, request: Request):
    u = _auth(request)
    try:
        d = await request.json()
    except Exception:
        d = {}
    r = db.submit_rebate_claim(cid, d.get("note", ""))
    if r.get("success"):
        db.audit_log(u.get('display_name') or u.get('username', ''), f"申领返利 合同#{cid}", "finance")
    return r

@app.post("/api/rebate-contracts/{cid}/claim/review")
async def review_rebate_claim_endpoint(cid: int, request: Request):
    u = _auth(request)
    try:
        d = await request.json()
    except Exception:
        d = {}
    r = db.review_rebate_claim(cid, d.get("action", ""),
                               u.get('display_name') or u.get('username', ''), d.get("note", ""))
    if r.get("success"):
        db.audit_log(u.get('display_name') or u.get('username', ''),
                     f"审核返利申领 合同#{cid} {d.get('action')}", "finance")
    return r

@app.get("/api/rebate-claims")
def list_rebate_claims_endpoint(request: Request):
    _auth(request)
    return db.list_rebate_claims()

# v114 (B2-3): 批量计提作业化
@app.post("/api/rebate-contracts/batch-accrue")
async def batch_accrue_endpoint(request: Request):
    u = _auth(request)
    try:
        d = await request.json()
    except Exception:
        d = {}
    r = db.batch_accrue_rebate(d.get("month"))
    if r.get("success"):
        db.audit_log(u.get('display_name') or u.get('username', ''),
                     f"批量计提 {r.get('month')} 共{r.get('ok_count')}个合同 ¥{r.get('total_rebate', 0):.0f}", "finance")
    return r

# v114 (B2-4): 返利余额（联系人未结算返利实时累计）
@app.get("/api/rebate-contracts/{cid}/balance")
def rebate_balance_endpoint(cid: int, request: Request):
    _auth(request)
    with db.get_db() as conn:
        ct = conn.execute("SELECT contact_id FROM rebate_contracts WHERE id=?", (cid,)).fetchone()
        contact_id = int(ct['contact_id']) if ct else 0
        balance = db.contact_rebate_balance(conn, contact_id)
    return {"success": True, "contract_id": cid, "contact_id": contact_id,
            "contact_rebate_balance": balance}

# 🔴 v531（P1-5 收尾，QA fresh-eyes 揪出）：本族 5 个端点统一补 `_admin` 角色守卫
#    （函数体内 import，同 rename_role 一族惯例，见本文件 L1686 注释——防模块级同名绑定）。
#    原因：它们都回传 `batch_trace` 行，含 contact_name（客户名）/ref_no；其中
#    `/api/batch/recall-impact` 直接产出「客户+电话」召回清单。此前只有全局 auth
#    中间件（任何登录用户可过）+ 模块映射 `stock`（会计/主管持 stock，v332b）⇒
#    生产租户会计/主管可深链 `/inventory/batch-trace` 读到客户电话，与前端
#    pages.js L512「ADMIN_ROLES 收窄」的注释意图相悖——前端 roleGateOpen ③档
#    「用户配置优先」对生产租户恒让位（v517 已给会计/主管迁 inventory 模块）⇒
#    只有后端角色守卫是真的。与 `/inventory/flow-config` 的「前端+后端双保险」对齐。
@app.get("/api/batch-trace/{batch_no}")
def batch_full_trace(batch_no: str, request: Request):
    from core import _admin
    _admin(request)
    return db.get_batch_full_trace(batch_no)

@app.get("/api/batch-trace/{batch_no}/forward")
def batch_forward_trace(batch_no: str, request: Request):
    from core import _admin
    _admin(request)
    return db.get_batch_forward_trace(batch_no)

@app.get("/api/batch-trace/{batch_no}/backward")
def batch_backward_trace(batch_no: str, request: Request):
    from core import _admin
    _admin(request)
    return db.get_batch_backward_trace(batch_no)

@app.get("/api/products/{pid}/batch-history")
def product_batch_history(pid: int, request: Request):
    from core import _admin
    _admin(request)
    return db.get_product_batch_history(pid)

@app.get("/api/batch/recall-impact/{batch_no}")
def batch_recall_impact(batch_no: str, request: Request):
    from core import _admin
    _admin(request)
    return db.get_recall_affected_customers(batch_no)

# v26: Price change approval + Price list versioning
@app.post("/api/price-change-requests")
async def create_price_change(request: Request):
    u = _auth(request); d = await request.json()
    return db.request_price_change(d.get("product_id"), d.get("field_name","sale_price"), d.get("old_value",0), d.get("new_value",0), d.get("reason",""), u.get('display_name') or u.get('username',''), d.get("effective_date",""))

@app.get("/api/price-change-requests")
def list_price_changes(request: Request):
    _auth(request)
    return db.get_price_change_requests(request.query_params.get("status", "pending"))

@app.post("/api/price-change-requests/{rid}/approve")
async def approve_price_change_endpoint(rid: int, request: Request):
    u = _auth(request)
    return db.approve_price_change(rid, u.get('display_name') or u.get('username',''))

@app.post("/api/price-change-requests/{rid}/reject")
async def reject_price_change_endpoint(rid: int, request: Request):
    u = _auth(request)
    return db.reject_price_change(rid, u.get('display_name') or u.get('username',''))

@app.post("/api/price-change/preview")
async def preview_price_change(request: Request):
    d = await request.json()
    return db.get_price_change_impact(d.get("items", []))

@app.post("/api/price-lists/{lid}/clone")
async def clone_price_list_endpoint(lid: int, request: Request):
    d = await request.json()
    return db.clone_price_list(lid, d.get("name", f"价目表副本"))

@app.get("/api/price-lists/compare")
def compare_price_lists_endpoint(request: Request):
    return db.compare_price_lists(int(request.query_params.get("a", 0)), int(request.query_params.get("b", 0)))

@app.post("/api/price-lists/{lid}/activate")
async def activate_price_list_endpoint(lid: int, request: Request):
    u = _auth(request)
    return db.activate_price_list(lid)

@app.put("/api/price-lists/{lid}/schedule")
async def schedule_price_list_endpoint(lid: int, request: Request):
    d = await request.json()
    return db.schedule_price_list_activation(lid, d.get("activate_at", ""))

@app.get("/api/price-lists/versions")
def price_list_versions(request: Request):
    return db.get_price_list_versions(request.query_params.get("type", ""))

# v28: Bin Locations (库位管理)
@app.get("/api/bin-locations")
def list_bin_locations(request: Request):
    wid = int(request.query_params.get("warehouse_id", 0))
    return db.get_bin_locations(wid)

@app.post("/api/bin-locations")
async def create_bin_location(request: Request):
    d = await request.json()
    bid = db.save_bin_location(d.get("warehouse_id", 1), d.get("code", ""), d.get("zone", ""), d.get("description", ""))
    return {"success": True, "id": bid}

@app.put("/api/bin-locations/{bid}")
async def update_bin_location(bid: int, request: Request):
    d = await request.json()
    db.update_bin_location(bid, d.get("code", ""), d.get("zone", ""), d.get("description", ""))
    return {"success": True}

@app.post("/api/bin-locations/{bid}/toggle")
async def toggle_bin_location(bid: int, request: Request):
    d = await request.json()
    db.toggle_bin_location(bid, d.get("is_active", True))
    return {"success": True}

@app.put("/api/inventory/{iid}/bin")
async def move_inventory_bin(iid: int, request: Request):
    u = _auth(request)
    d = await request.json()
    db.move_inventory_bin(iid, d.get("bin_location", ""))
    return {"success": True}

@app.post("/api/brands/{bid}/logo")
async def upload_brand_logo(bid: int, request: Request):
    """Upload brand logo as base64."""
    u = _auth(request); d = await request.json()
    import os
    data = d.get("data", "")
    if not data:
        return {"success": False, "error": "请提供图片数据"}
    # M2 (2026-07-25): magic-byte validation — reject disguised executables.
    from upload_security import validate_image_upload
    try:
        img_data = validate_image_upload(d.get("filename") or f"brand_{bid}.png", data)
    except HTTPException as e:
        return {"success": False, "error": e.detail}
    try:
        # Save to static/brands/
        os.makedirs("static/brands", exist_ok=True)
        fname = f"brand_{bid}_{int(__import__('time').time())}.png"
        with open(f"static/brands/{fname}", "wb") as f:
            f.write(img_data)
        url = f"/brands/{fname}"
        db.save_brand_edit(bid, logo_url=url)
        return {"success": True, "url": url}
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.get("/api/visits/optimize-route")
def optimize_visit_route_endpoint(request: Request):
    date = request.query_params.get("date", "")
    return db.optimize_visit_route(date or None)

# 舟谱 format dedicated import
ZHOUPU_MAPPINGS = {
    "products": {"商品名称": "name", "规格": "spec", "单位": "unit", "条码": "barcode", "品牌": "brand", "分类": "category", "进价": "purchase_price", "售价": "sale_price", "安全库存": "safety_stock", "保质期(天)": "expiry_days"},
    "contacts": {"客户名称": "name", "供应商名称": "name", "联系人": "name", "电话": "phone", "手机": "phone", "地址": "address", "结算方式": "settlement_method", "账期": "credit_days"},
}

@app.get("/api/import/zhoupu-template/{category}")
def get_zhoupu_template(category: str):
    cols = list(ZHOUPU_MAPPINGS.get(category, {}).keys())
    return {"category": category, "columns": cols, "note": "此行不会被导入"}

@app.get("/api/reports/tax-summary")
def tax_summary(month: str = ""):
    """Tax summary by rate — total sales, tax amount per rate."""
    return db.get_tax_summary(month)

@app.get("/api/reports/inventory-aging")
def inventory_aging():
    return db.get_inventory_aging()

@app.get("/api/health")
def health(): return db.get_health()

# === v88: Off-Site Backup API ===
@app.get("/api/backup/status")
def backup_status(request: Request):
    _auth(request)
    try:
        local = db.backup_history_list(10)
        return {"success": True, "data": {"local_backups": local, "config": db.backup_config_get()}}
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.post("/api/backup/trigger")
def backup_trigger(request: Request):
    _auth(request)
    try:
        from backup import trigger_backup
        result = trigger_backup()
        return {"success": True, "data": result}
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.post("/api/backup/config")
async def backup_config_save_endpoint(request: Request):
    u = _auth(request)
    if u["role"] not in ("admin", "boss"):
        raise HTTPException(403, "管理员权限才能配置备份")
    import json as _json
    data = await request.json()
    dest_type = data.get("dest_type", "")
    dest_config = data.get("dest_config_json", {})
    if not dest_type:
        return {"success": False, "error": "dest_type is required"}
    db.backup_config_save(dest_type, dest_config)
    return {"success": True}

@app.get("/api/backup/config")
def backup_config_get_endpoint(request: Request):
    _auth(request)
    cfg = db.backup_config_get()
    return {"success": True, "data": cfg}

# === v88: Alert Management API ===
# 🔴 P1-4（2026-10-22）本段的三处实质变更：
#   ① 端点此前调用 db.alert_rule_list/create/update/delete —— 这 6 个函数**在仓库里根本不存在**
#      ⇒ 一调必 500（AttributeError）。现已补齐（erp_db.py，按真实表结构实现）。
#   ② **写操作加 `_admin` 守卫**：告警规则是「系统级监控配置」（阈值/严重度/通道），
#      原先 `_auth` 放行全租户 ⇒ 任何一个登录角色都能改监控阈值。已收成 admin/boss。
#      读（列表/历史/待处理）与「确认/解决」保持 `_auth`（日常动作）。
#   ③ **metric / condition 白名单校验**：引擎只认 6 个指标、5 个比较条件；写进别的值
#      ⇒ 规则永不触发且无任何报错（静默恒 0 假失效族）。现在直接 400 拒掉。
@app.get("/api/alerts/rules")
def alert_rules_list(request: Request):
    _admin(request)
    return {"success": True, "data": db.alert_rule_list()}

@app.get("/api/alerts/metrics")
def alert_metrics_catalog(request: Request):
    """指标/条件目录（唯一源 = alerting.ALERT_METRICS / ALERT_CONDITIONS）。
    🔴 前端下拉**读这里**，不在前端另写一份指标清单 —— 否则后端加指标前端就得同步改。"""
    _admin(request)
    from alerting import ALERT_METRICS, ALERT_METRIC_UNITS, ALERT_CONDITIONS
    return {"success": True, "data": {
        "metrics": [{"key": k, "label": v, "unit": ALERT_METRIC_UNITS.get(k, "")} for k, v in ALERT_METRICS.items()],
        "conditions": [{"key": k, "label": v} for k, v in ALERT_CONDITIONS.items()],
    }}

@app.post("/api/alerts/rules")
async def alert_rules_create(request: Request):
    _admin(request)
    body = await _json_body(request)
    from alerting import ALERT_METRICS, ALERT_CONDITIONS
    name = (body.get("name") or "").strip()
    metric = (body.get("metric") or "").strip()
    condition = body.get("condition", "gt")
    if not name:
        raise HTTPException(400, "规则名称不能为空")
    if metric not in ALERT_METRICS:
        raise HTTPException(400, "不支持的监控指标：%s" % metric)
    if condition not in ALERT_CONDITIONS:
        raise HTTPException(400, "不支持的比较条件：%s" % condition)
    rid = db.alert_rule_create(
        name=name,
        metric=metric,
        condition=condition,
        threshold=body.get("threshold", 0),
        severity=body.get("severity", "warning"),
        channels=body.get("channels", "in-app"),
        is_active=body.get("is_active", 1),
        priority=body.get("priority", 0)
    )
    return {"success": True, "data": {"id": rid}}

@app.put("/api/alerts/rules/{rid}")
async def alert_rules_update(rid: int, request: Request):
    _admin(request)
    body = await _json_body(request)
    from alerting import ALERT_METRICS, ALERT_CONDITIONS
    if "metric" in body and body.get("metric") not in ALERT_METRICS:
        raise HTTPException(400, "不支持的监控指标：%s" % body.get("metric"))
    if "condition" in body and body.get("condition") not in ALERT_CONDITIONS:
        raise HTTPException(400, "不支持的比较条件：%s" % body.get("condition"))
    if "name" in body and not (body.get("name") or "").strip():
        raise HTTPException(400, "规则名称不能为空")
    db.alert_rule_update(rid, **body)
    return {"success": True}

@app.delete("/api/alerts/rules/{rid}")
def alert_rules_delete(rid: int, request: Request):
    _admin(request)
    db.alert_rule_delete(rid)
    return {"success": True}

@app.get("/api/alerts/history")
def alert_history_list_endpoint(request: Request, limit: int = 50):
    _admin(request)
    return {"success": True, "data": db.alert_history_list(limit)}

@app.get("/api/alerts/active")
def alert_active_list(request: Request):
    _admin(request)
    history = db.alert_history_list(20)
    active = [a for a in history if not a.get("resolved") and not a.get("acknowledged")]
    return {"success": True, "data": active}

@app.post("/api/alerts/{aid}/acknowledge")
def alert_acknowledge_endpoint(aid: int, request: Request):
    _admin(request)
    db.alert_acknowledge(aid)
    return {"success": True}

@app.post("/api/alerts/{aid}/resolve")
def alert_resolve_endpoint(aid: int, request: Request):
    _admin(request)
    db.alert_resolve(aid)
    return {"success": True}

# === v88: Feature Flags API ===
@app.get("/api/feature-flags")
def feature_flags_list(request: Request):
    _auth(request)
    return {"success": True, "data": db.feature_flag_list()}

@app.post("/api/feature-flags")
async def feature_flags_set(request: Request):
    _auth(request)
    body = await _json_body(request)
    db.feature_flag_set(body.get("name",""), body.get("enabled",1), body.get("rollout_pct",100), body.get("user_list",""), body.get("tenant_list",""))
    return {"success": True}

@app.get("/api/feature-flags/check")
def feature_flags_check(request: Request):
    """Client bootstrap: returns all enabled flags for UI consumption."""
    flags = db.feature_flag_list()
    return {"success": True, "data": [f for f in flags if f.get("enabled")]}

@app.delete("/api/feature-flags/{name}")
def feature_flags_delete(name: str, request: Request):
    _auth(request)
    db.feature_flag_delete(name)
    return {"success": True}

# === v88: Attachment Endpoints ===
@app.post("/api/attachments")
async def attachments_upload(request: Request):
    u = _auth(request)
    import base64
    body = await _json_body(request)
    # M2 (2026-07-25): magic-byte validation — reject disguised executables.
    from upload_security import validate_attachment_upload
    data = validate_attachment_upload(body.get("filename",""), body.get("data_b64",""))
    aid = db.attachment_create(
        ref_type=body.get("ref_type",""), ref_id=body.get("ref_id",0),
        filename=body.get("filename",""), file_data_b64=base64.b64encode(data).decode(),
        operator_id=str(u.get("id",""))
    )
    return {"success": True, "id": aid}

@app.get("/api/attachments/{ref_type}/{ref_id}")
def attachments_list(ref_type: str, ref_id: int, request: Request):
    _auth(request)
    files = db.get_attachments(ref_type, ref_id)
    return {"success": True, "data": files}

@app.get("/api/attachments/{aid}/download")
def attachments_download(aid: int, request: Request):
    _auth(request)
    from fastapi.responses import Response, FileResponse
    import os
    att = db.attachment_get_one(aid)
    if not att:
        raise HTTPException(404, "Attachment not found")
    fpath = os.path.realpath(os.path.join(os.path.dirname(__file__), "static", att.get("file_path","").lstrip("/")))
    static_root = os.path.realpath(os.path.join(os.path.dirname(__file__), "static"))
    if not fpath.startswith(static_root + os.sep):
        raise HTTPException(403, "Forbidden")
    if os.path.exists(fpath) and os.path.isfile(fpath):
        return FileResponse(fpath, filename=att.get("filename","file"))
    return Response(content=b"", status_code=404)

@app.delete("/api/attachments/{aid}")
def attachments_delete(aid: int, request: Request):
    _auth(request)
    db.attachment_delete(aid)
    return {"success": True}

# === v975: 客户档案附件（营业执照 / 食品经营许可证 / 门店照片）===
# 🔴 为什么另开一组而不是复用通用 `/api/attachments/{ref_type}/{ref_id}`：
#    通用那套**只校验登录**，知道 ref_id 就能读别人客户的证照（上面有法人姓名、
#    门店地址、许可证号）。员工档案 v706 已因此专门做了一套带归属校验的端点，
#    客户证照属同一类 PII，同一口径。
# 🔴 为什么读「附件是否真属于该客户」时全回 404 而不是 403：403 等于告诉对方
#    「这个 aid 存在，只是不属于你」，仍然泄漏了 aid 的存在性。
CONTACT_ATTACH_REF = "contact"
CONTACT_ATTACH_MAX_MB = 10


def _contact_attach_guard(cid, aid):
    """客户附件「下载 / 删除」共用护栏：客户存在 + 附件存在 + 附件真属于该客户。"""
    if not db.contact_get(cid):
        raise HTTPException(404, "客户不存在")
    att = db.attachment_get_one(aid)
    if not att:
        raise HTTPException(404, "附件不存在")
    if (str(att.get("ref_type") or "") != CONTACT_ATTACH_REF
            or int(att.get("ref_id") or 0) != int(cid)):
        raise HTTPException(404, "附件不存在")
    return att


@app.get("/api/contacts/{cid}/attachments")
def contact_attachments_list(cid: int, request: Request):
    """某客户的附件列表。"""
    _auth(request)
    if not db.contact_get(cid):
        raise HTTPException(404, "客户不存在")
    items = db.get_attachments(CONTACT_ATTACH_REF, cid) or []
    return {"success": True, "items": items, "count": len(items),
            "max_mb": CONTACT_ATTACH_MAX_MB}


@app.post("/api/contacts/{cid}/attachments")
async def contact_attachment_upload(cid: int, request: Request):
    """上传一个附件到该客户档案。

    🔴 内容校验走 `upload_security.validate_attachment_upload`（**按文件头嗅探**，
       不信扩展名）⇒ 把 `.exe` 改名 `.jpg` 会被拒。
    """
    u = _auth(request)
    import base64
    from upload_security import validate_attachment_upload
    if not db.contact_get(cid):
        raise HTTPException(404, "客户不存在")
    body = await _json_body(request)
    fn = str(body.get("filename") or "").strip()
    if not fn:
        raise HTTPException(400, "文件名不能为空")
    try:
        data = validate_attachment_upload(fn, body.get("data_b64") or "")
    except HTTPException:
        raise                      # 它已带对用户可读的原因（大小 / 类型）
    except Exception as e:         # noqa: BLE001
        raise HTTPException(400, f"附件校验失败：{e}")
    try:
        aid = db.attachment_create(CONTACT_ATTACH_REF, cid, fn,
                                   base64.b64encode(data).decode(),
                                   str(u.get("id") or ""))
    except ValueError as e:        # 扩展名 / 大小不合格 ⇒ 400，别变 500
        raise HTTPException(400, str(e))
    return {"success": True, "id": aid}


@app.get("/api/contacts/{cid}/attachments/{aid}/download")
def contact_attachment_download(cid: int, aid: int, request: Request):
    """下载附件。**先过归属护栏**，再按 `file_path` 定位文件。"""
    _auth(request)
    import os
    from fastapi.responses import FileResponse, Response
    att = _contact_attach_guard(cid, aid)
    # 不信库里的字符串：`file_path` 若被塞 `../../etc/passwd`，直接 join 能读到库外文件。
    root = os.path.realpath(os.path.join(os.path.dirname(__file__), "static"))
    fpath = os.path.realpath(os.path.join(root, str(att.get("file_path") or "").lstrip("/")))
    if not fpath.startswith(root + os.sep):
        raise HTTPException(404, "附件不存在")
    if os.path.isfile(fpath):
        return FileResponse(fpath, filename=att.get("filename") or "file")
    return Response(content=b"", status_code=404)


@app.delete("/api/contacts/{cid}/attachments/{aid}")
def contact_attachment_delete(cid: int, aid: int, request: Request):
    """删除附件行（盘上文件由 `attachment_delete` 判断是否还有别的行引用后再删）。"""
    _auth(request)
    _contact_attach_guard(cid, aid)
    db.attachment_delete(aid)
    return {"success": True}


@app.post("/api/csp-report")
async def csp_report(request: Request):
    """Collect CSP violation reports for monitoring."""
    body = await request.body()
    print(f"[CSP] {body[:500]}", file=sys.stderr, flush=True)
    return {"ok": True}


# === v88: Tenant Management API ===
# ⚠️ 2026-09-12 清理：此处原有 tenants_current / tenants_list / tenants_get /
# tenants_update / tenants_create / tenants_my 六个端点，**已删除**。它们的路径与
# routers/platform.py（前缀 /api，在文件上方 include_router 更早注册）完全同名，
# 路由表实测确认被静默遮蔽 —— 即从未生效过的死代码，而其中写的是**旧的弱鉴权**
# （`role in ("admin","boss")`，每个自注册用户都是 boss）。留着只会让下一个人改错
# 文件、或某天路由顺序一变就把弱鉴权实现"复活"成漏洞。
#
# 其中 `tenants_my` 还有**第二重**失效：它与 `/api/tenants/{tid}` 同族，被后者当成
# tid="my" 解析 → 对任何人恒返回 422（实测）。所以它不只是被遮蔽，而是从来没通过。
# 现已把 `/tenants/my`、`/tenants/current` 一并收进 routers/platform.py，且**放在
# `/tenants/{tid}` 之前注册**（静态路径必须先于路径参数，否则永远匹配不到）。
#
# 🔴 关于这一族路径的鉴权：`/api/tenants` 在 `_PUBLIC_PATHS` 里是**前缀匹配**，
# RBAC 中间件整层放行 → **鉴权 100% 依赖端点内的 `_auth` / `_platform_admin`**。
# 在此新增任何 `/api/tenants*` 端点，都必须自带鉴权，否则等于把全平台客户名单/成员
# 管理敞开（这就是 2026-09-12 修掉的那个泄漏的根因）。
# 另：本文件里定义的 `/api/tenants*` 一律**晚于** platform_router 注册，永远抢不到
# 同名路径 —— 新增端点请加到 routers/platform.py。


@app.get("/api/tenants/{tid}/members")
def tenants_members(tid: int, request: Request):
    """租户成员列表。平台管理员专属（改的是别人的租户成员关系）。"""
    _platform_admin(request)
    return {"success": True, "data": db.tenant_member_list(tid)}


@app.post("/api/tenants/{tid}/members")
async def tenants_member_add(tid: int, request: Request):
    """把已存在的账号加入某租户。平台管理员专属。

    原来只判 `_auth` = 任何登录用户都能往**任意**租户塞成员（越权面）。已收紧。
    """
    _platform_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体必须是合法 JSON")
    result = db.tenant_member_add(tid, body.get("username", ""), body.get("role", "user"))
    if not result.get("success"):
        raise HTTPException(400, result.get("error") or "添加成员失败")
    return result


@app.delete("/api/tenants/{tid}/members/{uid}")
def tenants_member_remove(tid: int, uid: int, request: Request):
    """把账号移出租户。平台管理员专属；最后一个成员受保护（见 erp_db 实现）。"""
    _platform_admin(request)
    result = db.tenant_member_remove(tid, uid)
    if not result.get("success"):
        raise HTTPException(400, result.get("error") or "移除成员失败")
    return result


@app.get("/api/tenants/{tid}/usage")
def tenants_usage(tid: int, request: Request):
    """租户用量（成员数/上限、库体积、核心业务表行数）。平台管理员专属。"""
    _platform_admin(request)
    return {"success": True, "data": db.tenant_usage_stats(tid)}


# === v88: Developer Dashboard API ===
@app.post("/api/system/today-refresh")
async def system_today_refresh(request: Request):
    """定时任务专用：内部密钥认证，强制重新生成今日要务并写缓存。"""
    import os
    from fastapi.responses import JSONResponse
    key = request.headers.get("X-Internal-Key", "")
    expected = os.environ.get("ERP_INTERNAL_KEY", "")
    if not expected or key != expected:
        return JSONResponse(error_envelope(401, "invalid internal key", "UNAUTHORIZED"), status_code=401)
    try:
        tid = int(request.headers.get("X-Tenant-Id") or request.query_params.get("tenant_id") or 1)
    except (TypeError, ValueError):
        return JSONResponse(error_envelope(400, "invalid tenant id", "TENANT_INVALID"), status_code=400)
    db.set_tenant_context(tid)
    try:
        from routers.today import _build_and_cache
        cards, stats, priority = _build_and_cache()
        # 定时任务推送闭环：生成简报后，若配置了企微 webhook 则推送（未配置则静默跳过）
        push_result = {"skipped": True, "reason": "no webhook"}
        try:
            from notify.wecom_notify import get_wecom_webhook, send_wecom
            # 演示租户不推送（避免演示数据推到老板企微）。tenants 在主库，须直连主库查
            import sqlite3 as _sql
            from db.connection import DB_PATH
            is_demo = False
            try:
                _conn = _sql.connect(DB_PATH)
                try:
                    _r = _conn.execute("SELECT subdomain FROM tenants WHERE id=?", (tid,)).fetchone()
                    is_demo = bool(_r and _r[0] == "demo")
                finally:
                    _conn.close()
            except Exception:
                pass
            if get_wecom_webhook() and not is_demo:
                lines = []
                for c in (cards or [])[:6]:
                    lines.append(f"- {c.get('title', '')}: {c.get('body', '')[:60]}")
                content = "\n".join(lines) if lines else "今日无经营要务"
                push_result = send_wecom(f"📊 今日经营要务（{len(cards or [])} 条）", content)
            elif is_demo:
                push_result = {"skipped": True, "reason": "demo tenant"}
        except Exception as e:
            logging.getLogger("hergent").warning(f"today push failed: {e}")
        return {"success": True, "cards": len(cards), "priority": len(priority), "tenant": tid, "push": push_result}
    except Exception as e:
        return JSONResponse(error_envelope(500, str(e), "INTERNAL_ERROR"), status_code=500)
    finally:
        db.set_tenant_context(None)


@app.get("/api/system/status")
def system_status(request: Request):
    """Rich system status for developer dashboard (admin/boss only)."""
    u = _auth(request)
    if u.get("role") not in ("admin", "boss"):
        raise HTTPException(403, "开发者权限才能查看系统状态")

    import os, time, platform

    # DB stats
    db_size_mb = round(os.path.getsize(db.DB_PATH) / 1024 / 1024, 2) if os.path.exists(db.DB_PATH) else 0
    disk = os.statvfs(os.path.dirname(db.DB_PATH))
    disk_free_gb = round(disk.f_frsize * disk.f_bavail / 1024 / 1024 / 1024, 1)

    # Table counts
    table_counts = {}
    try:
        with db.get_db() as conn:
            tables = conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_migrations%'").fetchall()
            for t in tables:
                try:
                    cnt = conn.execute(f"SELECT COUNT(*) FROM [{t['name']}]").fetchone()[0]
                    table_counts[t["name"]] = cnt
                except Exception as e:
                    logging.getLogger("hergent").debug(f"table count skipping: {e}")
    except Exception as e:
        logging.getLogger("hergent").warning(f"table counts query failed: {e}")

    # API metrics summary
    from metrics import _http_requests, _http_duration_sec, _active_sessions, _start_time
    total_requests = sum(_http_requests.values()) if hasattr(_http_requests, 'values') else 0
    error_requests = sum(c for k, c in (_http_requests.items() if isinstance(_http_requests, dict) else []) if '|5' in k)
    error_rate = round(error_requests / total_requests * 100, 2) if total_requests > 0 else 0

    # Top endpoints by request count
    top_endpoints = sorted(
        [{"path": k.split("|")[1], "method": k.split("|")[0], "status": k.split("|")[2], "count": v}
         for k, v in (_http_requests.items() if isinstance(_http_requests, dict) else [])],
        key=lambda x: x["count"], reverse=True
    )[:15]

    # Slowest endpoints
    slowest = []
    if isinstance(_http_duration_sec, dict):
        for k, durations in _http_duration_sec.items():
            if durations and len(durations) > 0:
                avg = sum(durations) / len(durations)
                if avg > 0.1:  # >100ms
                    parts = k.split("|")
                    slowest.append({"path": parts[1] if len(parts) > 1 else k, "avg_ms": round(avg * 1000, 1)})
        slowest.sort(key=lambda x: x["avg_ms"], reverse=True)

    # Python process info
    proc = None
    mem_mb = 0
    cpu_pct = 0
    try:
        import psutil
        proc = psutil.Process(os.getpid())
        mem_mb = round(proc.memory_info().rss / 1024 / 1024, 1)
        cpu_pct = proc.cpu_percent(interval=0.1)
    except ImportError:
        try: mem_mb = round(int(subprocess.check_output(['ps', '-o', 'rss=', '-p', str(os.getpid())], text=True).strip()) / 1024)
        except Exception as e:
            logging.getLogger("hergent").debug(f"optional step failed: {e}")

    # Recent migrations
    migrations = []
    try:
        with db.get_db() as md:
            rows = md.execute("SELECT * FROM _migrations ORDER BY executed_at DESC LIMIT 20").fetchall()
            migrations = [dict(r) for r in rows]
    except Exception as e:
        logging.getLogger("hergent").warning(f"migrations query failed: {e}")

    # Backup status
    backups = db.backup_history_list(5) if hasattr(db, 'backup_history_list') else []

    # Alert status
    alert_count = 0
    try:
        alert_history = db.alert_history_list(20) if hasattr(db, 'alert_history_list') else []
        alert_count = len([a for a in alert_history if not a.get("resolved")])
    except Exception as e:
        logging.getLogger("hergent").warning(f"alert_history_list failed: {e}")

    return {
        "success": True,
        "data": {
            "server": {
                "uptime_seconds": int(time.time() - _start_time),
                "python": platform.python_version(),
                "platform": platform.platform(),
                "pid": os.getpid(),
                "memory_mb": mem_mb,
                "cpu_pct": cpu_pct,
            },
            "database": {
                "engine": db.DB_ENGINE if hasattr(db, 'DB_ENGINE') else "sqlite",
                "path": db.DB_PATH if hasattr(db, 'DB_PATH') else "unknown",
                "size_mb": db_size_mb,
                "disk_free_gb": disk_free_gb,
                "table_count": len(table_counts),
                "total_rows": sum(table_counts.values()),
                "top_tables": sorted(
                    [{"name": k, "rows": v} for k, v in table_counts.items()],
                    key=lambda x: x["rows"], reverse=True
                )[:10],
            },
            "api": {
                "total_requests": total_requests,
                "error_rate_pct": error_rate,
                "active_sessions": _active_sessions,
                "top_endpoints": top_endpoints,
                "slowest_endpoints": slowest[:5],
            },
            "operations": {
                "migrations_total": len(migrations),
                "migrations_failed": len([m for m in migrations if m.get("status") == "failed"]),
                "backups": backups,
                "active_alerts": alert_count,
            }
        }
    }


@app.get("/api/system/logs")
def system_logs(request: Request, lines: int = 50):
    """Get recent server logs (tail of /tmp/hergent.log)."""
    u = _auth(request)
    if u.get("role") not in ("admin", "boss"):
        raise HTTPException(403)
    import os
    log_path = "/tmp/hergent.log"
    if not os.path.exists(log_path):
        return {"success": True, "data": [], "message": "日志文件不存在"}
    try:
        with open(log_path, "r") as f:
            all_lines = f.readlines()
            recent = all_lines[-lines:] if len(all_lines) > lines else all_lines
        return {"success": True, "data": [l.rstrip() for l in recent], "total_lines": len(all_lines)}
    except Exception as e:
        return {"success": False, "error": str(e)}


# v27: AI Smart Features
@app.get("/api/ai/daily-insight")
def ai_daily_insight(request: Request):
    """AI-generated daily business insight."""
    _auth(request)
    from ai_insights import generate_daily_insight
    return generate_daily_insight()

@app.get("/api/ai/credit-assessment/{cid}")
def ai_credit_assessment_endpoint(cid: int):
    """AI multi-dimensional credit assessment."""
    from ai_credit import ai_credit_assessment
    return ai_credit_assessment(cid)

@app.post("/api/ai/product-autofill")
async def ai_product_autofill_endpoint(request: Request):
    """AI-powered product field autofill from name."""
    if db.get_ai_mode() == "disabled":
        return {"error": "AI功能已被管理员禁用。"}
    d = await request.json()
    from ai_product_fill import ai_product_autofill
    return ai_product_autofill(d.get("name", ""))

@app.post("/api/ai/price-suggestion")
async def ai_price_suggestion_endpoint(request: Request):
    """AI price suggestion based on cost and market trends."""
    if db.get_ai_mode() == "disabled":
        return {"error": "AI功能已被管理员禁用。"}
    d = await request.json()
    from ai_pricing import ai_price_suggestion
    return ai_price_suggestion(d.get("product_id", 0))

# === v74: Migration Status ===
@app.get("/api/export/all")
def export_all(request: Request):
    _auth(request)
    return db.export_all_data()

# === v12: 多单位、区域、发票、应付、条码、模板 ===
@app.post("/api/invoices")
async def create_invoice(request: Request):
    u = _auth(request); d = await request.json()
    iid = db.invoice_create(d.get("sale_order_id"),d.get("invoice_no",""),d.get("invoice_date",""),d.get("tax_rate",0))
    db.audit_log(u.get('display_name') or u.get('username',''),f"开具发票 {d.get('invoice_no')}","sales")
    return {"success":True,"id":iid}

@app.get("/api/message-templates")
def msg_templates(): return db.get_message_templates()

@app.post("/api/message-templates")
async def create_msg_template(request: Request):
    d = await request.json()
    tid = db.save_message_template(d.get("name"),d.get("content"),d.get("category",""))
    return {"success":True,"id":tid}

# === v13: 预算、分类树、配送、供应商评估、授信记录、截图 ===
@app.post("/api/fixed-assets")
async def create_asset(request: Request):
    u = _auth(request); d = await request.json()
    aid = db.asset_create(d.get("name"),d.get("asset_type",""),d.get("purchase_price",0),d.get("purchase_date",""),str(u['id']))
    return {"success":True,"id":aid}

@app.get("/api/fixed-assets")
def list_assets(): return db.get_assets()

@app.get("/api/dashboard-prefs")
def get_prefs(request: Request):
    u = _auth(request)
    prefs = db.get_dashboard_prefs(str(u['id']))
    return {"widgets":prefs}

@app.post("/api/dashboard-prefs")
async def save_prefs(request: Request):
    u = _auth(request); d = await request.json()
    db.save_dashboard_prefs(str(u['id']),d.get("widgets",[]))
    return {"success":True}

# === v73: Attendance, Leave, Delivery, Price, Task Management ===

# E-Invoice stub endpoints
@app.post("/api/einvoice/generate")
async def einvoice_generate(request: Request):
    """Generate e-invoice from sale order (P3-7 real engine)."""
    _auth(request)
    d = await request.json()
    oid = d.get("order_id")
    if not oid:
        raise HTTPException(400, "order_id is required")
    from einvoice_engine import einvoice_generate as eg
    result = eg(oid, customer_tax_no=d.get("customer_tax_no", ""),
                invoice_date=d.get("invoice_date", ""),
                invoice_type=d.get("invoice_type", ""),
                operator_id=d.get("operator_id", ""))
    if "error" in result:
        raise HTTPException(400, result["error"])
    return result

@app.post("/api/einvoice/{invoice_id}/issue")
async def einvoice_issue(invoice_id: int, request: Request):
    _auth(request)
    from einvoice_engine import einvoice_issue as ei
    result = ei(invoice_id)
    if "error" in result:
        raise HTTPException(400, result["error"])
    return result

@app.post("/api/einvoice/{invoice_id}/red-flush")
async def einvoice_red_flush(invoice_id: int, request: Request):
    _auth(request)
    d = await request.json()
    from einvoice_engine import einvoice_red_flush as erf
    result = erf(invoice_id, d.get("reason", ""), d.get("operator_id", ""))
    if "error" in result:
        raise HTTPException(400, result["error"])
    return result

@app.get("/api/einvoice/{invoice_id}")
async def einvoice_status(invoice_id: int, request: Request):
    _auth(request)
    from einvoice_engine import einvoice_get as eg
    result = eg(invoice_id)
    if "error" in result:
        raise HTTPException(404, result["error"])
    return result

@app.get("/api/einvoice/{invoice_id}/export")
async def einvoice_export(invoice_id: int, request: Request, fmt: str = "xml"):
    _auth(request)
    from einvoice_engine import einvoice_export as ee
    return ee(invoice_id, fmt)

@app.post("/api/einvoice/verify")
async def einvoice_verify(request: Request):
    _auth(request)
    d = await request.json()
    from einvoice_engine import einvoice_verify as ev
    return ev(d.get("invoice_no", ""), d.get("invoice_code", ""))

@app.get("/api/einvoices")
def einvoice_list(request: Request, status: str = "", limit: int = 50):
    _auth(request)
    from einvoice_engine import einvoice_list as el
    return el(status, limit)

@app.post("/api/einvoice/config")
async def einvoice_config_save(request: Request):
    _auth(request)
    d = await request.json()
    from einvoice_engine import save_tax_config
    save_tax_config(d)
    return {"success": True}

@app.get("/api/einvoice/config")
def einvoice_config_get(request: Request):
    _auth(request)
    from einvoice_engine import get_tax_config
    return get_tax_config()

# ---- P3 Salary/Payroll API ----
@app.get("/api/salary-details")
def salary_details(request: Request, employee_id: int = 0, month: str = ""):
    _auth(request)
    return db.get_salary_details(employee_id=employee_id, month=month)

@app.get("/api/salary-summary")
def salary_summary(request: Request, month: str = ""):
    _auth(request)
    return db.get_salary_summary(month=month)

@app.post("/api/salary-batch-calculate")
async def salary_batch_calc(request: Request):
    _auth(request)
    d = await request.json()
    return db.salary_batch_calculate(month=d.get("month", ""))

@app.get("/api/salary-bank-file")
def salary_bank_file(request: Request, month: str = ""):
    _auth(request)
    return db.export_salary_bank_file(month=month)

@app.get("/api/salary-slip/{employee_id}/{month}")
def salary_slip(employee_id: int, month: str, request: Request):
    _auth(request)
    return db.export_salary_slip(employee_id, month)

@app.post("/api/salary-save")
async def salary_save_endpoint(request: Request):
    _auth(request)
    d = await request.json()
    result = db.salary_save(d.get("employee_id", 0), d.get("month", ""),
                           base_salary=d.get("base_salary", 0), performance=d.get("performance", 0),
                           commission=d.get("commission", 0), bonus=d.get("bonus", 0),
                           allowance=d.get("allowance", 0), overtime_pay=d.get("overtime_pay", 0),
                           deduction_other=d.get("deduction_other", 0))
    return result

@app.get("/api/employees")
def employee_list_endpoint(request: Request, department_id: int = 0, include_inactive: int = 0):
    _auth(request)
    return db.employee_list(department_id=department_id, include_inactive=include_inactive)

@app.post("/api/employees")
async def employee_create_endpoint(request: Request):
    """创建员工档案（补录用）。"""
    from core import _auth as _auth_required
    _auth_required(request)
    d = await request.json()
    name = (d.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "员工姓名必填")
    allowed = ['employee_no','department_id','position','hire_date','id_card','bank_name','bank_account','social_insurance_city','social_insurance_base','housing_fund_base','salary_structure','warehouse_id','contract_no','contract_type','contract_sign_date','contract_start','contract_end','perf_period','perf_level','perf_score']
    kw = {k: d[k] for k in allowed if k in d and d[k] is not None and d[k] != ''}
    # v294：`warehouse_id` 做一次 int 归一 —— 前端下拉值可能以字符串到达（"3"）。
    #  SQLite 的 INTEGER 亲和性本会替我们转，但显式转换让「传了脏值」当场变成 0（未设）
    #  而不是落进库再在 `report_mapping_create` 的本人仓分支上莫名报错。
    if 'warehouse_id' in kw:
        try:
            kw['warehouse_id'] = int(kw['warehouse_id'] or 0)
        except (TypeError, ValueError):
            kw['warehouse_id'] = 0
    eid = db.employee_create(name, **kw)
    return {"success": True, "employee_id": eid}

@app.put("/api/employees/{eid}")
async def employee_update_endpoint(eid: int, request: Request):
    """更新员工档案（补底薪/社保基数/银行账号）。"""
    from core import _auth as _auth_required
    _auth_required(request)
    d = await request.json()
    emp = db._get_employee(eid)
    if not emp:
        raise HTTPException(404, "员工不存在")
    allowed = ['employee_no','department_id','position','hire_date','id_card','bank_name','bank_account','social_insurance_city','social_insurance_base','housing_fund_base','salary_structure','warehouse_id','contract_no','contract_type','contract_sign_date','contract_start','contract_end','perf_period','perf_level','perf_score']
    sets, params = [], []
    name = (d.get("name") or "").strip()
    # v326（2026-09-29）：先留一份**改名前**的姓名 —— 下面要靠「新旧是否相同」来决定
    # 要不要联动登录账号的显示名（相同则一个跨库写都不做）。
    old_name = str(emp.get("name") or "").strip()
    if name:
        sets.append("name=?"); params.append(name)
    # v706（2026-11-01）：合同 / 绩效里这 7 个**文本**列允许被清空（传 '' 即清空）。
    #   为什么必须单列白名单：下面那句 `d[k] != ''` 把空串一律当作"没传" —— 对既有字段
    #   这是**对的**（多数调用方只传要改的键，传 '' 的本意就是"别动"）。但合同一到期，
    #   老板要在弹窗里把「合同编号 / 到期日」清空，他发出的正是空串 ⇒ 被当成"没传" ⇒
    #   界面提示保存成功、库里旧值还在（典型静默失效）。
    #   🔴 只放开本次新增的这 7 列，既有字段语义一个不动（`warehouse_id` 仍走它自己的
    #      传 0 清空口径，见下）。
    #   🔴 v737（2026-11-03）：把**基本信息区**的 7 个自由文本列也放进来。老板实测：
    #      「柏万红是导购，档案里岗位写的是老板，删掉保存后又变回老板」。
    #      这是 v706 那条注释的**同族第二次踩**：当时只放开了合同/绩效 7 列，
    #      而「岗位 / 工号 / 入职日期 / 身份证 / 开户行 / 银行账号 / 社保城市」在界面上
    #      同样是**用户能删空的输入框**，删空后走的是完全一样的静默失效路径。
    #      ⇒ 判据不是"新加的列"才要放开，而是**界面上能清空的列**一律要放开：
    #        用户能删掉它，就必须能落库，否则"保存成功"是假的。
    #      ⚠️ 放开空串的代价已核过：全仓 `PUT /api/employees/*` 的调用方只有本页与
    #        tools/ 下两个探针脚本（只传 `warehouse_id`），没有"传空串表示别动"的调用方。
    _clearable = {'contract_no','contract_type','contract_sign_date','contract_start',
                  'contract_end','perf_period','perf_level',
                  'employee_no','position','hire_date','id_card','bank_name',
                  'bank_account','social_insurance_city'}
    for k in allowed:
        if k in d and d[k] is not None and (d[k] != '' or k in _clearable):
            v = d[k]
            # v294：`warehouse_id` 允许被**清空**（传 0 = 取消个人仓绑定）。
            # ⚠️ 上面那道 `d[k] != ''` 会把空串当"没传"，所以清空必须由前端发数字 0；
            #    这里再把脏值收敛成 0，避免字符串落进库导致本人仓校验读到 0 却不报错。
            if k == 'warehouse_id':
                try:
                    v = int(v or 0)
                except (TypeError, ValueError):
                    v = 0
            sets.append(f"{k}=?"); params.append(v)
    if not sets:
        return {"success": True, "message": "无更新字段"}
    params.append(eid)
    with db.get_db_tx() as conn:
        conn.execute(f"UPDATE hr_employees SET {','.join(sets)} WHERE id=?", params)

    # v326（2026-09-29）：**改名要联动登录账号的显示名** —— 否则老板在员工档案里把
    # 「赵仓管」改成「郝洋」，该员工登录后右上角仍显示「赵仓管」（生产实证）。
    # 完整理由（为什么不改读端、租户收口为什么不可省、与 `sale_orders.operator_id`
    # 的已知耦合）都在 `erp_db.sync_employee_account_display_name` 的 docstring 里。
    # 🔴 只在**真的改了名**时才写：无变化也写会白白刷一条 UPDATE；更糟的是老板两次改名
    #    之间，档案名与账号名本就该被本次同步拉齐，多写一次毫无收益。
    renamed, rename_error = 0, ""
    if name and name != old_name:
        renamed, rename_error = db.sync_employee_account_display_name(eid, name)
    return {"success": True, "employee_id": eid, "updated": len(sets),
            "account_renamed": renamed, "rename_error": rename_error}

@app.post("/api/employees/{eid}/toggle")
async def employee_toggle_endpoint(eid: int, request: Request):
    """启用/停用员工（软停用：切换 is_active，并联动禁用/恢复其小程序登录账号）。"""
    from core import _auth as _auth_required
    _auth_required(request)
    d = await request.json()
    target = int(d.get("is_active", 0))
    emp = db._get_employee(eid)
    if not emp:
        raise HTTPException(404, "员工不存在")
    with db.get_db_tx() as conn:
        conn.execute("UPDATE hr_employees SET is_active=? WHERE id=?", (target, eid))

    # v110：联动登录账号（跨库：租户库 hr_employees → 主库 users）
    # 原实现只按 users.employee_code(TEXT) 匹配，而该列对真实员工为空（历史只写入过
    # 测试账号 9001/9002），联动形同虚设；且异常被 except: pass 吞掉、无任何反馈。
    # 现改为优先匹配新的整型 users.employee_id，失败则回退 employee_code，并返回受影响账号数。
    # 2026-09-15：该「优先/回退」逻辑已收敛进 `db._emp_link_expr()`（唯一实现），
    # 与 employee_list / report_mapping_mine / salary_send 同源，此处只调用它。
    accounts_affected = 0
    link_error = ""
    try:
        from core import _master_db
        mc = _master_db()
        try:
            try:
                # 2026-09-15：关联判定改走**唯一实现** `_emp_link_expr`（employee_id 优先，
                # 数字串 employee_code 兜存量）。原先手写 `IFNULL(employee_id,0)=? OR
                # employee_code=?`，与 employee_list / report_mapping_mine 的口径都不同。
                cur = mc.execute(
                    "UPDATE users SET is_active=? WHERE " + db._emp_link_expr("users") + "=?",
                    (target, eid))
            except Exception:
                # 兜底：老库可能没有 v110 新增的 employee_id 列（此时 _emp_link_expr 整个报错）
                cur = mc.execute(
                    "UPDATE users SET is_active=? WHERE employee_code=?", (target, str(eid)))
            mc.commit()
            accounts_affected = cur.rowcount or 0
        finally:
            mc.close()
    except Exception as e:
        link_error = str(e)
        import sys
        print(f"[WARN] employee toggle -> users link failed (emp={eid}): {link_error}",
              file=sys.stderr, flush=True)

    # 停用场景下，回带该员工名下的报单配置数：这些不能随停用作废（门店会没人报单），
    # 需由前端引导转交给接任者（见 POST /api/employees/{eid}/transfer-mappings）。
    report_mapping_count = 0
    if target == 0:
        try:
            with db.get_db() as c2:
                report_mapping_count = c2.execute(
                    "SELECT COUNT(*) FROM report_mapping WHERE employee_id=? AND is_active=1",
                    (eid,)).fetchone()[0] or 0
        except Exception:
            report_mapping_count = 0

    return {
        "success": True,
        "employee_id": eid,
        "is_active": target,
        "accounts_affected": accounts_affected,
        "report_mapping_count": report_mapping_count,
        "link_error": link_error,
    }

# ---- 报单映射 report_mapping (v109) ----
# === v706（2026-11-01）：员工档案附件（劳动合同 / 学历 / 体检报告…）===
# 🔴 为什么不复用通用端点 `/api/attachments`：那套**只做 `_auth`、不校验归属** ——
#    任意登录用户只要知道（或猜到）`ref_id`，就能列出 / 下载 / 删除某员工的合同与证件。
#    合同、身份证、体检报告是 PII，这个泄漏面不可接受。与 psi 采购单附件（v408 P1-8）
#    同一范式：四个端点都带「这条附件**真的**属于这个员工」的校验。
# 🔴 模块边界：本组路径以 `/api/employees` 为前缀 ⇒ RBAC 自动归 `hr`
#    （`_PATH_MODULE_MAP` 遍历 `path.startswith(prefix)`，首个命中即停），**无需新增登记**。
EMP_ATTACH_REF = "employee"
EMP_ATTACH_MAX_MB = 10
"""与 `erp_db.attachment_create` 的 `MAX_SIZE_MB=10` 对齐（**界面预检用**）。

⚠️ 为什么不是 psi 那个 20MB：20MB 是 `upload_security._MAX_ATTACHMENT_BYTES`（HTTP 层），
   而本路径最终落盘还要过 `attachment_create` 的 10MB ⇒ 取两者中**更严**的那个。
   用 20MB 会让用户传 15MB 的 PDF 时在 HTTP 层"通过"、到落盘才失败（等半天才报错）。
"""


def _emp_attach_guard(eid, aid):
    """员工附件「下载 / 删除」共用护栏：员工存在 + 附件存在 + **附件真属于该员工**。

    🔴 全部回 **404 而不是 403**：403 等于告诉对方「这个 id 存在，只是不属于你」，
       仍然泄漏了「有哪些 aid」。与 psi `_po_attach_guard` 同一口径。
    """
    if not db._get_employee(eid):
        raise HTTPException(404, "员工不存在")
    att = db.attachment_get_one(aid)
    if not att:
        raise HTTPException(404, "附件不存在")
    if (str(att.get("ref_type") or "") != EMP_ATTACH_REF
            or int(att.get("ref_id") or 0) != int(eid)):
        raise HTTPException(404, "附件不存在")
    return att


@app.get("/api/employees/{eid}/attachments")
def employee_attachments_list(eid: int, request: Request):
    """某员工的附件列表。"""
    _auth(request)
    if not db._get_employee(eid):
        raise HTTPException(404, "员工不存在")
    items = db.get_attachments(EMP_ATTACH_REF, eid) or []
    return {"success": True, "items": items, "count": len(items), "max_mb": EMP_ATTACH_MAX_MB}


@app.post("/api/employees/{eid}/attachments")
async def employee_attachment_upload(eid: int, request: Request):
    """上传一个附件到该员工档案。

    🔴 内容校验走 `upload_security.validate_attachment_upload`（**按文件头嗅探**，不信扩展名）
       ⇒ 把 `.exe` 改名 `.pdf` 会被拒。
    ✅ 同名不再需要拒绝：v706 已把 `attachment_create` 的落盘名改成
       `{ref_type}_{ref_id}_{8位随机}_{安全名}`，同名两次会落成两个文件，不再互相覆盖。
    """
    u = _auth(request)
    import base64
    from upload_security import validate_attachment_upload
    if not db._get_employee(eid):
        raise HTTPException(404, "员工不存在")
    body = await _json_body(request)
    fn = str(body.get("filename") or "").strip()
    if not fn:
        raise HTTPException(400, "文件名不能为空")
    try:
        data = validate_attachment_upload(fn, body.get("data_b64") or "")
    except HTTPException:
        raise                      # 它已带对用户可读的原因（大小 / 类型）
    except Exception as e:         # noqa: BLE001
        raise HTTPException(400, f"附件校验失败：{e}")
    try:
        aid = db.attachment_create(EMP_ATTACH_REF, eid, fn,
                                   base64.b64encode(data).decode(),
                                   str(u.get("id") or ""))
    except ValueError as e:        # 扩展名 / 大小不合格 ⇒ 400，别变 500
        raise HTTPException(400, str(e))
    return {"success": True, "id": aid}


@app.get("/api/employees/{eid}/attachments/{aid}/download")
def employee_attachment_download(eid: int, aid: int, request: Request):
    """下载附件。**先过归属护栏**，再按 `file_path` 定位文件。"""
    _auth(request)
    import os
    from fastapi.responses import FileResponse, Response
    att = _emp_attach_guard(eid, aid)
    # 🔴 不信库里的字符串：`file_path` 若被塞 `../../etc/passwd`，直接 join 能读到库外文件。
    #    先 realpath 再比对根目录前缀，越界一律当"不存在"。
    root = os.path.realpath(os.path.join(os.path.dirname(__file__), "static"))
    fpath = os.path.realpath(os.path.join(root, str(att.get("file_path") or "").lstrip("/")))
    if not fpath.startswith(root + os.sep):
        raise HTTPException(404, "附件不存在")
    if os.path.isfile(fpath):
        return FileResponse(fpath, filename=att.get("filename") or "file")
    return Response(content=b"", status_code=404)


@app.delete("/api/employees/{eid}/attachments/{aid}")
def employee_attachment_delete(eid: int, aid: int, request: Request):
    """删除附件行（盘上文件由 `attachment_delete` 判断是否还有别的行引用后再删）。"""
    _auth(request)
    _emp_attach_guard(eid, aid)
    db.attachment_delete(aid)
    return {"success": True}


@app.post("/api/employees/{eid}/transfer-mappings")
async def employee_transfer_mappings_endpoint(eid: int, request: Request):
    """离职交接：把某员工名下的报单配置整体转交给接任者。

    为什么不是「停用」：报单配置作废后，其负责的门店/客户将无人报单，直接造成业务中断。
    权限可以回收，报单必须交接。
    """
    _auth(request)
    d = await request.json()
    try:
        to_eid = int(d.get("to_employee_id") or 0)
    except (TypeError, ValueError):
        to_eid = 0
    if to_eid <= 0:
        raise HTTPException(400, "请选择转交接任者")
    if to_eid == eid:
        raise HTTPException(400, "接任者不能是本人")

    # 接任者必须存在且在职（避免把配置转给已离职的人）
    to_emp = db._get_employee(to_eid)
    if not to_emp:
        raise HTTPException(404, "接任者不存在")
    if to_emp.get("is_active") == 0:
        raise HTTPException(400, f"接任者「{to_emp.get('name')}」已停用，请先启用或另选他人")

    with db.get_db_tx() as conn:
        cur = conn.execute(
            "UPDATE report_mapping SET employee_id=? WHERE employee_id=? AND is_active=1",
            (to_eid, eid))
        moved = cur.rowcount or 0
    return {"success": True, "from_employee_id": eid,
            "to_employee_id": to_eid, "moved": moved}


@app.get("/api/employees/active")
def employees_active_list_endpoint(request: Request):
    """在职员工简表 —— 供「报单配置转交」等下拉选择使用。"""
    _auth(request)
    with db.get_db() as conn:
        rows = [dict(r) for r in conn.execute(
            "SELECT id, name, employee_no FROM hr_employees WHERE is_active=1 ORDER BY name"
        ).fetchall()]
    return {"employees": rows}


@app.get("/api/report-mappings")
def report_mapping_list_endpoint(request: Request, employee_id: int = 0, counterparty_type: str = "", include_inactive: int = 0, external_user_id: int = 0):
    _auth(request)
    return db.report_mapping_list(employee_id=employee_id, counterparty_type=counterparty_type, include_inactive=include_inactive, external_user_id=external_user_id)

@app.post("/api/report-mappings")
async def report_mapping_create_endpoint(request: Request):
    _auth(request)
    d = await request.json()
    return db.report_mapping_create(d)

@app.put("/api/report-mappings/{mid}")
async def report_mapping_update_endpoint(mid: int, request: Request):
    _auth(request)
    d = await request.json()
    return db.report_mapping_update(mid, d)

@app.post("/api/report-mappings/{mid}/toggle")
async def report_mapping_toggle_endpoint(mid: int, request: Request):
    _auth(request)
    d = await request.json()
    return db.report_mapping_toggle(mid, int(d.get("is_active", 0)))

@app.get("/api/report-mappings/health")
def report_mapping_health_endpoint(request: Request):
    _auth(request)
    return db.report_mapping_health()

@app.get("/api/report-mappings/refs")
def report_mapping_refs_endpoint(request: Request):
    _auth(request)
    return db.report_mapping_refs()


@app.get("/api/report-mappings/alias-pool")
def report_mapping_alias_pool_endpoint(request: Request):
    """报单简称（列头）名册 —— 「报单配置」页的简称输入框据此**点选**而非手打。

    v295（2026-09-27）新增。业务理由见 `erp_db.report_mapping_alias_pool` 的 docstring：
    汇总表列头是全历史 `store_name` 名册，手打一个名册外的名字 = 给汇总表**新增一列**
    （同一个门店裂成两列且永不合并，即 v247 那类报障的病根）。

    路由位置：**必须注册在 `/api/report-mappings/refs` 之后**、且不存在
    `GET /api/report-mappings/{mid}` 这类通配路径（只有 `PUT .../{mid}`），
    故 `alias-pool` 不会被路径参数吃掉。
    """
    _auth(request)
    return db.report_mapping_alias_pool()

@app.get("/api/report-mappings/legacy-stores")
def report_mapping_legacy_stores_endpoint(request: Request):
    """历史门店授权：在 `employee_stores` 里、但**未纳入报单配置**的员工 × 门店。

    2026-09-19 收敛：员工档案的「门店」配置入口已移除，写端只剩「报单配置」。
    但 `employee_stores` 作为历史层仍被读取（`employee_stores_get` 取并集）——
    这部分就变成「小程序看得到、后台没处改」的可见范围。本接口把它显式暴露给
    报单配置页（提示条），用户补一条映射即收敛：此后由映射派生，可停用、可收回。
    """
    _auth(request)
    return {"success": True, "items": db.report_mapping_legacy_stores()}

@app.delete("/api/report-mappings/legacy-stores/{employee_id}/{store_id}")
def report_mapping_legacy_store_revoke_endpoint(employee_id: int, store_id: int, request: Request):
    """**收回**一条历史门店授权（`employee_stores` 单行）—— 与上面那个 GET 成对。

    🔴 为什么补这个写端（2026-09-20）：员工档案的「分配门店」入口 2026-09-19 移除后，
    `employee_stores` 只剩**读**（`employee_stores_get` 取并集），而报单配置页的
    「历史门店授权」提示条只引导「补配收编」、**没有「收回」** ⇒ 落在这一层的门店
    （如用户配的「一分利」「一扫光」）变成「小程序看得到、后台改不掉」。
    GET 把它**列出来**，DELETE 把它**收回去**，提示条才闭环。

    ⚠️ 权限与其它写端一致走 `_admin`。语义边界：这是**可见范围收缩** ——
    只影响「该员工还能不能给这家门店报单」，**不删客户、不动历史报单与应收**。
    `removed=0` 表示该行本就不存在（幂等，不算失败）。
    """
    _admin(request)
    return db.employee_stores_remove(employee_id, store_id)

@app.get("/api/report-mappings/mine")
def report_mapping_mine_endpoint(request: Request):
    """小程序端：返回当前登录员工被分配的报单映射（单型只读，对象下拉用）。"""
    _auth(request)
    # 2026-09-15：改用唯一实现解析员工 id。原实现「employee_code 优先、仅在它为 None 时才
    # 看 employee_id」有两个坑：① 该列为**空串**时 `int('')` 抛 ValueError → eid 归 0 →
    # **员工过滤整个失效**，接口把全租户的报单映射都吐给该员工（小程序下拉越权可见）；
    # ② 选择顺序与 employee_list / employee_toggle 相反。现统一为 employee_id 优先、
    # 纯数字 employee_code 兜底存量。
    # v317（2026-09-29）：改走**报单主体**唯一实现 —— 报单人不再只有「员工」一种。
    # 外部客户（分销商）账号 `employee_id` 恒 0，在旧实现下**必然**落到下面的 fail-closed
    # 分支拿到空列表 ⇒ 客户能登录小程序、却永远看不到任何可报对象（本次需求的原点）。
    _kind, _sid = db.report_subject_of(_get_user(request))
    if _kind == "external":
        return db.report_mapping_list(external_user_id=_sid, include_inactive=0)
    if _kind != "employee" or _sid <= 0:
        logging.getLogger("hergent").warning(
            "[report-mapping] /mine 解析不到报单主体（该账号既未在员工档案绑定员工，"
            "也不是外部客户账号）→ 返回空列表（fail-closed，不回落为全租户映射）")
        return []
    return db.report_mapping_list(employee_id=_sid, include_inactive=0)

@app.post("/api/report-mappings/import")
async def report_mapping_import_endpoint(request: Request, file: UploadFile = File(...)):
    _auth(request)
    content = await file.read()
    try:
        import openpyxl, io
        wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        ws = wb.active
        rows = list(ws.iter_rows(values_only=True))
    except Exception as e:
        raise HTTPException(400, f"文件解析失败: {e}")
    if len(rows) < 2:
        raise HTTPException(400, "文件至少需要标题行+1行数据")
    headers = [str(c).strip() if c is not None else "" for c in rows[0]]
    col_map = {
        "员工": "employee", "对象类型": "counterparty_type", "对象全称": "system_name",
        "简称": "report_alias", "简称(列头)": "report_alias", "单型": "order_template",
        "源仓": "src_wh", "目标仓": "dst_wh",
    }
    idx = {}
    for i, h in enumerate(headers):
        key = col_map.get(h)
        if key and key not in idx:
            idx[key] = i
    missing = [k for k in ("employee", "system_name", "report_alias") if k not in idx]
    if missing:
        raise HTTPException(400, f"模板表头缺少必需列：{', '.join(missing)}")
    data_rows = []
    for r in rows[1:]:
        rec = {key: (r[i] if i < len(r) else "") for key, i in idx.items()}
        data_rows.append(rec)
    return db.report_mapping_import(data_rows)


# ---- v211 (2026-09-20): 小程序埋点（自建，替代微信原生「自定义分析」）----
# 端到端的分工：前端 `utils/track.js` 入本地队列 → 本 POST 落**本租户** `mp_events`
# → GET stats 出「按角色/按事件/按人」的可见度。**只写不读的埋点等于没有**，故读写成对。
# ⚠️ 本族端点在 rbac_middleware 里被豁免了**模块判定**（见中间件注释）：埋点要收的恰恰是
#    那些「`data` 权限都没有、每个动作都 403」的角色的事件，走模块判定就永远收不到他们。
@app.post("/api/track")
async def track_ingest_endpoint(request: Request):
    """小程序埋点上报。支持 `{events:[...]}` 批量 或 单条 `{event:...}`。登录即可上报。"""
    u = _auth(request)
    try:
        d = await request.json()
    except Exception:
        d = {}
    if not isinstance(d, dict):
        d = {}
    events = d.get("events")
    if events is None and d.get("event"):
        events = [d]
    if not isinstance(events, list):
        events = []
    # 页面可作为整批的公共字段（前端只发一次，不必逐条重复）
    _page = str(d.get("page") or "")[:64]
    events = [ev for ev in events if isinstance(ev, dict)]
    for ev in events:
        if not ev.get("page"):
            ev["page"] = _page
    # 🔴 租户**只从请求上下文取**，绝不接受 body 里的 tenant_id ——
    #    否则可以给事件打上别的租户标签（`get_db()` 已按上下文落库，但标签会撒谎）。
    try:
        tid = int(db.get_tenant_context() or 0)
    except Exception:
        tid = 0
    return db.mp_event_ingest(events, user_id=int(u.get("id") or 0),
                              username=u.get("username") or "",
                              role=u.get("role") or "", tenant_id=tid)


@app.get("/api/track/stats")
def track_stats_endpoint(request: Request, days: int = 7, limit_users: int = 20):
    """埋点汇总（近 N 天）。**收窄到 admin/boss** —— 它含「谁在用、谁在哪一步失败」，
    属经营数据而非人人可见；与 `/api/role-permissions` 同一纪律：读端收窄、写端放开。"""
    from core import _admin
    _admin(request)
    return {"ok": True, **db.mp_event_stats(days=days, limit_users=limit_users)}


# ---- P3 BI GET-friendly endpoints ----
@app.get("/api/bi/kpi-dashboard")
def bi_kpi_get(request: Request, period: str = "month"):
    _auth(request)
    return db.bi_kpi_dashboard(period=period)

@app.get("/api/bi/trend")
def bi_trend_get(request: Request, period: str = "month", measures: str = "revenue,profit"):
    _auth(request)
    return db.bi_trend(period, measures.split(","))

@app.get("/api/bi/top")
def bi_top_get(request: Request, dimension: str = "product_name", measure: str = "revenue", n: int = 10):
    _auth(request)
    return db.bi_top_n(dimension, measure, n)

@app.get("/api/bi/breakdown")
def bi_breakdown_get(request: Request, dimension: str = "category", measure: str = "revenue"):
    _auth(request)
    return db.bi_breakdown(dimension, measure)

# H1b: 404 catch-all for unknown /api/* sub-paths — return unified error envelope.
# Registered AFTER all specific /api routes (so legit paths are never shadowed)
# and BEFORE the generic static catch-all below. Prefix-matched-but-nonexistent
# sub-paths (e.g. /api/sale-orders/99999/widget) otherwise fell through to the
# SPA handler and returned index.html as 200. Totally-unknown /api/* paths are
# already denied by the RBAC middleware (403 MODULE_NOT_CONFIGURED) before routing.
@app.api_route("/api/{full_path:path}", methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"])
async def api_404_catchall(full_path: str, request: Request):
    return JSONResponse(
        error_envelope(404, f"接口不存在：/api/{full_path}", error_code="NOT_FOUND"),
        status_code=404,
    )


@app.get("/{path:path}")
async def serve(path: str):
    # v90 SECURITY FIX: prevent path traversal (../../etc/passwd etc.)
    static_real = os.path.realpath(STATIC)
    fp = os.path.realpath(os.path.join(STATIC, path))
    if not fp.startswith(static_real + os.sep) and fp != static_real:
        raise HTTPException(403, "Forbidden")
    return FileResponse(fp) if os.path.exists(fp) and os.path.isfile(fp) else FileResponse(os.path.join(STATIC,"index.html"))

if __name__ == "__main__":
    _init_users()
    from scheduler import start as start_scheduler
    start_scheduler()
    print(f"[ERP] http://0.0.0.0:{PORT}")
    # proxy_headers（2026-09-12）：nginx 已用 `proxy_set_header X-Forwarded-For $remote_addr`
    # 透传真实客户端 IP，但 uvicorn 默认不解析它 → `request.client.host` 恒为 127.0.0.1。
    # 后果一：注册/发码限流按 IP 计数退化成「全平台共用一把锁」（第一个注册成功后，
    #         所有人 10 分钟内都注册不了）；后果二：sessions.ip_address、audit_logs、
    #         以及邀请码核销流水里的来源 IP 全是 127.0.0.1，无法追溯。
    # forwarded_allow_ips 保持默认 127.0.0.1 —— 即只信任来自本机（nginx）的头；
    # 8700 端口在 iptables 上仅对本机放行（其余 DROP），外网无法直连伪造 XFF。
    # v254：默认只绑本机（nginx 反代走 127.0.0.1）。原为 0.0.0.0，仅靠 nftables 兜底
    # 防止外网直连 —— 那是「单点依赖」；改成默认 127.0.0.1 后即使防火墙规则被误改，
    # 也无法从公网直连 8700 伪造 X-Forwarded-For。需要外部直连时用 ERP_HOST 覆盖。
    uvicorn.run(app, host=os.environ.get("ERP_HOST", "127.0.0.1"), port=PORT,
                proxy_headers=True, forwarded_allow_ips="127.0.0.1")
