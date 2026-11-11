"""
Hergent ERP Server — shared auth, RBAC, middleware
Extracted from server.py
"""

import os, hashlib, uuid, bcrypt, secrets, logging, base64, threading, json
from fastapi import Request, HTTPException
import erp_db as db

SECRET = os.environ.get("ERP_SECRET")
if not SECRET:
    raise RuntimeError("ERP_SECRET environment variable is required")

# 会话空闲超时（分钟）：超过该时长没有任何「已鉴权请求」即视为失效。
# 前端 IdleTimeout 组件使用同一时长做体验层登出；这里是不可绕过的安全兜底。
# 可用环境变量 SESSION_IDLE_MINUTES 覆盖；设 0 或负数 = 关闭空闲校验（仅保留 expires_at 绝对过期）。
try:
    SESSION_IDLE_MINUTES = int(os.environ.get("SESSION_IDLE_MINUTES", "30"))
except (TypeError, ValueError):
    SESSION_IDLE_MINUTES = 30


# ⚠️ bcrypt 只处理输入的前 72 字节，而 ERP_SECRET 本身就占 64 字节。
# 旧实现 `bcrypt.hashpw(pw + SECRET)` 导致密码最多只有 8 字节可用 ——
# 密码第 9 个字符起，bcrypt 5.x 会直接抛 ValueError（注册/改密 500）。
# 现改为「先 SHA-256 预哈希再 base64（固定 44 字节 ASCII）」彻底解除长度限制。
# 前缀 bcrypt2$ 与旧格式区分；旧 bcrypt$/SHA-256 哈希仍可验证，并在登录时懒迁移。
def _bcrypt2_pre(pw):
    """Pre-hash used by the current (bcrypt2$) format. Always 44 ASCII bytes."""
    return base64.b64encode(hashlib.sha256((pw + SECRET).encode()).digest()).decode()


def _hpw(pw):
    """Hash password. Returns bcrypt hash with 'bcrypt2$' prefix."""
    return "bcrypt2$" + bcrypt.hashpw(_bcrypt2_pre(pw).encode(), bcrypt.gensalt()).decode()


def _hpw_old(pw):
    """Legacy SHA-256 hash — kept for backward compat during migration."""
    return hashlib.sha256((pw + SECRET).encode()).hexdigest()


def _verify_password(pw, stored_hash):
    """Verify password against stored hash.
    Supports three formats: bcrypt2$ (current), bcrypt$ (legacy, 8-byte limit), SHA-256 (legacy).
    """
    if stored_hash is None:
        return False
    if stored_hash.startswith("bcrypt2$"):
        return bcrypt.checkpw(_bcrypt2_pre(pw).encode(), stored_hash[8:].encode())
    if stored_hash.startswith("bcrypt$"):
        # 旧格式：SECRET 占满 64 字节，密码 >8 字节时 bcrypt 会抛错 → 视为不匹配
        try:
            return bcrypt.checkpw((pw + SECRET).encode(), stored_hash[7:].encode())
        except ValueError:
            return False
    # Legacy SHA-256 (no prefix)
    return stored_hash == _hpw_old(pw)


def _needs_rehash(stored_hash):
    """Check if password hash should be upgraded to the current bcrypt2$ format."""
    if not stored_hash:
        return False
    return not stored_hash.startswith("bcrypt2$")


# ============================================================
# 🔴 密码策略的**唯一权威**（v289，2026-09-27 收敛）
# ------------------------------------------------------------
# 规则：**≥8 个字符，且同时包含字母和数字**。
#
# 为什么要有这段注释：这条规则历史上被抄成 10 份（7 份调本函数、3 份裸写长度判断），
# 其中「开通员工账号」那一份长期只要求 **4 位** ⇒ 既出现「界面写 4 位、后端要 8 位」的
# 不一致，又**真的能用 4 位建号**（比登录门槛还低）。v289 已把 3 处裸写全部收敛到本函数，
# 后端自此**只此一处**判密码。
#
# ⚠️ 改本函数，必须同步改下列「用户看得见的提示」，否则又会出现提示与门槛不一致
#    （这正是 v289 要修的缺陷本身）：
#   ① hergent-cn-v2/src/pages/EmployeeArchive.vue  初始密码 / 重置密码的 placeholder ＋ 按钮放行阈值
#   ② hergent-cn-v2/src/pages/Login.vue            注册页 placeholder ＋ 首次登录改密的前端校验
#   ③ hergent-erp/static/index.html                旧前端「首次登录改密」模态框
#   ④ hergent-erp/static/app.js                    旧前端 submitResetPwd 的前端预校验
# 复查口径是否漂移的现成判据：`grep -rn "_validate_password(" server/` 应覆盖**全部**密码写入口。
# ============================================================
def _validate_password(pw):
    """Validate password meets policy. Returns (ok, message)."""
    if not pw or len(pw) < 8:
        return False, "密码至少需要8位"
    if not (any(c.isdigit() for c in pw) and any(c.isalpha() for c in pw)):
        return False, "密码需要同时包含数字和字母"
    return True, ""


# ============================================================
# v288（2026-09-27）：登录账号（users.username）的**唯一**校验实现
# ------------------------------------------------------------
# 为什么必须只有一份：账号名有**两个写入口** ——
#   ① 本人自助改：`PUT /api/auth/profile`（routers/auth.py，2026-09 就有）
#   ② 老板代改：  `PUT /api/users/{uid}/username`（server.py，v288 新增）
# 此前校验只写在 ① 里（两句 raise），② 若照抄一份就成两个口径 ——
# 「同一规则两份拷贝、改一处漏一处」正是本项目反复踩过的病（见 _emp_link_expr 那次）。
# ⇒ 两处都调本函数。
# ============================================================

# 🔴 系统内置账号名：**不可改名**。判据不是"习惯"，而是两条硬依赖：
#   · core.py `_init_users()`：`if not SELECT id FROM users WHERE username='admin'`
#     ⇒ 把 admin 改掉，**下次重启会凭空再建一个随机密码的 admin**（密码只打进日志），
#       等于生产上多出一个不知道密码又踢不掉的管理员账号。
#   · erp_db.py 初始化时按 `username='admin'` 把平台管理员绑到 tenant 1。
USERNAME_IMMUTABLE = ("admin",)

_USERNAME_MIN = 2
_USERNAME_MAX = 32


def validate_username(nu):
    """校验「新登录账号」。返回 (ok: bool, msg: str)。msg 仅在 ok=False 时有意义。

    口径与 `routers/auth.py` 原有两句 raise **逐字一致**（2..32 字符），只做抽取、
    不顺手加严 —— 加严会让"本来能改的名字"突然被拒，属于未声明的行为变更。
    """
    nu = (nu or "").strip()
    if not nu:
        return False, "登录账号不能为空"
    if len(nu) < _USERNAME_MIN:
        return False, "登录账号至少 %d 个字符" % _USERNAME_MIN
    if len(nu) > _USERNAME_MAX:
        return False, "登录账号过长（最多 %d 个字符）" % _USERNAME_MAX
    if nu.lower() in USERNAME_IMMUTABLE:
        return False, "「%s」是系统内置账号，不可修改" % nu
    return True, ""


# v88: Account lockout after 5 failed attempts in 15 minutes
def _check_login_lockout(username, ip_address=""):
    """Check if username OR source IP is locked. Returns (is_locked, reason)."""
    try:
        import erp_db as _db
        return _db.login_is_locked(username, ip_address)
    except Exception:
        return False, ""


def _record_login_attempt(username, ip_address, success):
    """Record login attempt for rate limiting."""
    try:
        import erp_db as _db
        _db.login_attempt_record(username, ip_address, success)
    except Exception as e:
        logging.getLogger("hergent").warning(f"login_attempt_record failed for {username}: {e}")


def _master_db():
    conn = db.sqlite3.connect(db.DB_PATH)
    conn.row_factory = db.sqlite3.Row
    return conn


def _init_users():
    conn = _master_db()
    try:
        conn.executescript(
            "CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT,username TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL,display_name TEXT DEFAULT '',role TEXT DEFAULT 'user',is_active INTEGER DEFAULT 1,created_at TEXT DEFAULT (datetime('now','localtime')));"
        )
        conn.execute(
            "CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER, created_at TEXT DEFAULT (datetime('now','localtime')))"
        )
        # v1.1: add expires_at for session timeout support
        try:
            conn.execute("ALTER TABLE sessions ADD COLUMN expires_at TEXT DEFAULT ''")
            conn.commit()
        except Exception:
            logging.getLogger("hergent").debug("Column password_changed may already exist")
        # v1.8: add password_changed flag for force-password-change on first login
        try:
            conn.execute("ALTER TABLE users ADD COLUMN password_changed INTEGER DEFAULT 0")
            conn.commit()
        except Exception:
            logging.getLogger("hergent").debug("Column password_changed may already exist")
        # v266 角色可叠加：`users.roles` 存**附加角色**（逗号分隔，空 = 不兼任）。
        # 🔴 设计要点 —— **主角色仍是 `users.role`（单值）**，本列只**加**权限、不改语义：
        #   · 承载「这个人是干嘛的」的单值判断全部继续只看 `role`
        #     （`_doc_owner_ok` 的 sales 单据隔离、小程序角色、员工档案展示）；
        #   · 只有「权限裁决」取 `role ∪ roles` 的并集（见 `user_roles` / `_check_perm`）。
        # ⇒ 这样既有单值语义**零回归**，多角色唯一可见的效果就是「能进的模块变多」。
        # 反例（不这么做的代价）：若把 role 改成多值，则 `_doc_owner_ok` 等 9 处单值判断
        # 全部要重写，且销售数据隔离会变成「看运气」。
        try:
            conn.execute("ALTER TABLE users ADD COLUMN roles TEXT DEFAULT ''")
            conn.commit()
        except Exception:
            logging.getLogger("hergent").debug("Column roles may already exist")
        # v276 只读租户：`tenants.readonly=1` 的租户**拒绝一切写请求**（服务端裁决，
        # 见 `tenant_is_readonly` / `user_effective_readonly` 与 server.py 的 RBAC 中间件）。
        # 默认 0 ⇒ 对所有既有租户**零行为变化**；演示租户由运维显式置 1。
        try:
            conn.execute("ALTER TABLE tenants ADD COLUMN readonly INTEGER DEFAULT 0")
            conn.commit()
        except Exception:
            logging.getLogger("hergent").debug("Column readonly may already exist")
        # v307 登录范围：账号**允许从哪个端登录**（`mini`=仅小程序 / `web`=仅网页端 / `both`=两端）。
        #   · 业务诉求：业务员 / 促销员 / 分销商只需用小程序，不该出现在网页端后台里。
        #   · 🔴 默认值 `both` ⇒ **存量账号零行为变化**（不会有人在用的能力被收掉）；
        #     收紧只对「新建账号 / 手工改过的账号」生效。
        #   · 🔴 生效位置**只能**是登录端点内部（`routers/auth.py::login`）——
        #     `/api/auth` 整段在 `server._PUBLIC_PATHS`，RBAC 中间件对登录请求**根本不执行**，
        #     写在别处一律无效（登录时还不知道你是谁）。
        #   · 🔴 客户端可伪造端标识 ⇒ 这是**产品约束（防误登 / 防串岗），不是安全边界**；
        #     真正的边界仍是后端模块权限 `_check_perm`。
        #   · 合法值收敛见 `normalize_login_scope()`。
        try:
            conn.execute("ALTER TABLE users ADD COLUMN login_scope TEXT DEFAULT 'both'")
            conn.commit()
        except Exception:
            logging.getLogger("hergent").debug("Column login_scope may already exist")
        # v308 外部客户账号的**关联留痕**：空 = 本企业员工账号（走 `employee_id` 关联）；
        # 非空 = 外部客户（分销商）账号，值 = 企业侧的关联标识（客户名 / 客户编号 / 手机号，由调用方给）。
        # 🔴 **只加一列、不加 `is_external` 标记列** —— 两列表达同一件事是漂移源
        #    （历史上 `employee_code` 与 `employee_id` 双写就是这么来的），判据一律取「本列是否为空」。
        # 🔴 **刻意不复用 `employee_id`**：外部客户没有员工档案，塞一个假员工 id 会污染
        #    工资 / 人事 / 门店范围那一整套以员工为主体的口径（且会撞上 id 相同的真员工）。
        try:
            conn.execute("ALTER TABLE users ADD COLUMN external_ref TEXT DEFAULT ''")
            conn.commit()
        except Exception:
            logging.getLogger("hergent").debug("Column external_ref may already exist")
        # v82: session hardening — IP address, user agent hash, idle timeout
        try:
            conn.execute("ALTER TABLE sessions ADD COLUMN ip_address TEXT DEFAULT ''")
            conn.commit()
        except Exception:
            logging.getLogger("hergent").debug("Column may already exist")
        try:
            conn.execute("ALTER TABLE sessions ADD COLUMN user_agent_hash TEXT DEFAULT ''")
            conn.commit()
        except Exception:
            logging.getLogger("hergent").debug("Column may already exist")
        try:
            conn.execute("ALTER TABLE sessions ADD COLUMN last_activity TEXT DEFAULT ''")
            conn.commit()
        except Exception:
            logging.getLogger("hergent").debug("Column may already exist")
        # v137 会话加固：回填历史遗留会话的空字段。
        # 空 expires_at 会被运行时判定为「永不过期」，空 last_activity 又会被两个清理任务跳过
        # → 这类行（如 2026-06 创建后一直未更新的会话）可无限存活。用 created_at 回填后，
        # 它们会自然落入绝对过期 / 空闲超时区间，下次请求即失效（幂等，仅补空值行）。
        try:
            conn.execute(
                "UPDATE sessions SET last_activity=created_at "
                "WHERE (last_activity IS NULL OR last_activity='') AND created_at IS NOT NULL AND created_at!=''"
            )
            conn.execute(
                "UPDATE sessions SET expires_at=datetime(created_at,'+24 hours') "
                "WHERE (expires_at IS NULL OR expires_at='') AND created_at IS NOT NULL AND created_at!=''"
            )
            conn.commit()
        except Exception:
            logging.getLogger("hergent").debug("session backfill failed in _init_users")
        # 2026-09-12 邀请码注册：三张**主库**表（invite_codes 邀请码本体 /
        # invite_uses 核销流水=注册事件 / platform_admins 平台管理员名单）。
        # 放此处（而非 erp_db.init_db）是因为 init_db 走 get_db()，连接跟随调用者
        # 租户上下文，会把表建进 tenant_N.db；这三张表必须与 users/tenants 同库。
        # DDL 唯一定义在 invite_codes.DDL，这里只做延迟 import 调用，避免两处漂移。
        try:
            from invite_codes import ensure_tables as _ic_ensure
            _ic_ensure(conn)
        except Exception as _e:
            logging.getLogger("hergent").warning(f"invite_codes 建表失败: {_e}")
        # 2026-09-19 忘记密码自助重置：password_reset_codes 重置码表。
        # 同为**主库**表、同理由 —— 未登录路径没有租户上下文，`get_db()` 落主库；
        # 若建进 tenant_N.db，免登录的 /api/auth/forgot-reset 就查不到码。
        try:
            from password_reset import ensure_tables as _pr_ensure
            _pr_ensure(conn)
        except Exception as _e:
            logging.getLogger("hergent").warning(f"password_reset 建表失败: {_e}")
        # 2026-09-24 平台管理员操作审计：admin_audit 表。同为**主库**表、同理由 ——
        # 平台级动作必须落在与 users/tenants 相同的库里，且审计查询发生在租户上下文
        # 之外；若建进 tenant_N.db，停用租户后平台侧就查不到当时的操作记录了。
        try:
            from admin_audit import ensure_tables as _aa_ensure
            _aa_ensure(conn)
        except Exception as _e:
            logging.getLogger("hergent").warning(f"admin_audit 建表失败: {_e}")
        if not conn.execute("SELECT id FROM users WHERE username='admin'").fetchone():
            initial_pw = secrets.token_urlsafe(10)
            conn.execute(
                "INSERT INTO users (username,password_hash,display_name,role,password_changed) VALUES (?,?,?,?,?)",
                # password_changed=0：这里是「系统随机生成的初始密码」，首次登录必须改密。
                # 前端 Login.vue 已消费 require_password_change → 会强制弹出改密（2026-09-12 落地）。
                ("admin", _hpw(initial_pw), "管理员", "admin", 0),
            )
            conn.commit()
            print(f"\n{'='*60}\n[SECURITY] Default admin password: {initial_pw}\n"
                  f"Login with this password and change it immediately.\n{'='*60}\n", flush=True)
    finally:
        conn.close()


def _extract_token_candidates(request: Request) -> list:
    """请求中携带的全部候选凭证，按优先级排序（去重、去空）。

    优先级：Authorization: Bearer <t>（显式） > erp_token cookie（隐式）。
    返回「全部候选」而非只取首个，供「哪个能用用哪个」的容错解析使用
    （见 _resolve_auth，2026-09-05 登录被误踢事故）。
    """
    out = []
    auth_header = (request.headers.get("Authorization") or "").strip()
    if auth_header[:7].lower() == "bearer ":
        t = auth_header[7:].strip()
        if t:
            out.append(t)
    ck = (request.cookies.get("erp_token") or "").strip()
    if ck and ck not in out:
        out.append(ck)
    return out


def _extract_token(request: Request) -> str:
    """优先级最高的非空凭证：显式 Authorization 头优先于隐式 cookie。

    仅用于「是否存在凭证」的判断。要拿到真正生效的凭证请用 _resolve_auth。
    """
    cands = _extract_token_candidates(request)
    return cands[0] if cands else ""


def _lookup_user_by_token(conn, token: str):
    """在 sessions / api_tokens / bot_tokens 中查找凭证对应的有效用户；查不到返回 None。"""
    if not token:
        return None
    # 1. Web 登录会话（拒绝过期会话 + 空闲超时会话）
    #    空闲判定以「最近一次已鉴权请求」为准（下方 UPDATE last_activity 即滑动续期）；
    #    last_activity 为空时回落到 created_at，避免遗留行因空值被永久豁免。
    #    SESSION_IDLE_MINUTES<=0 视为关闭空闲校验，仅保留 expires_at 绝对过期。
    try:
        r = conn.execute(
            "SELECT u.* FROM sessions s JOIN users u ON s.user_id=u.id "
            "WHERE s.token=? AND u.is_active=1 "
            "AND (s.expires_at='' OR datetime(s.expires_at) > datetime('now','localtime')) "
            "AND (? <= 0 OR datetime(COALESCE(NULLIF(s.last_activity,''), NULLIF(s.created_at,''))) "
            "     > datetime('now','localtime', ?))",
            (token, SESSION_IDLE_MINUTES, f"-{SESSION_IDLE_MINUTES} minutes"),
        ).fetchone()
    except Exception:
        logging.getLogger("hergent").debug("sessions lookup failed in _lookup_user_by_token")
        r = None
    if r:
        try:
            conn.execute("UPDATE sessions SET last_activity=datetime('now','localtime') WHERE token=?", (token,))
            conn.commit()
        except Exception:
            logging.getLogger("hergent").debug("Column may already exist in _lookup_user_by_token")
        return dict(r)
    # 2. API tokens（桌面端 / 外部集成）；G11: 拒绝已过期（NULL/空=永不过期，兼容存量）
    try:
        r2 = conn.execute(
            "SELECT u.* FROM api_tokens t JOIN users u ON t.user_id=u.id "
            "WHERE t.token=? AND t.is_active=1 AND u.is_active=1 "
            "AND (t.expires_at IS NULL OR t.expires_at='' OR datetime(t.expires_at) > datetime('now','localtime'))",
            (token,),
        ).fetchone()
    except Exception:
        logging.getLogger("hergent").debug("api_tokens expiry query failed (missing column?), retrying without expires_at")
        r2 = conn.execute(
            "SELECT u.* FROM api_tokens t JOIN users u ON t.user_id=u.id WHERE t.token=? AND t.is_active=1 AND u.is_active=1",
            (token,),
        ).fetchone()
    if r2:
        try:
            conn.execute("UPDATE api_tokens SET last_used_at=datetime('now','localtime') WHERE token=?", (token,))
            conn.commit()
        except Exception:
            logging.getLogger("hergent").debug("Failed updating api_tokens last_used_at")
        return dict(r2)
    # 3. Bot tokens（v85: 桌面端 ERP 集成）
    if token.startswith("hrt_"):
        try:
            r3 = conn.execute(
                "SELECT u.* FROM bot_tokens bt JOIN users u ON bt.user_id=u.id WHERE bt.token=? AND u.is_active=1",
                (token,),
            ).fetchone()
            if r3:
                return dict(r3)
        except Exception:
            logging.getLogger("hergent").debug("Column may already exist in _lookup_user_by_token")
    return None


def _resolve_auth(request: Request):
    """解析「真正生效」的凭证，返回 (user, effective_token)；均无效时 (None, "")。

    ⚠️ 设计要点（2026-09-05）：不能简单把 Authorization 头提到 cookie 之前了事——
    那只是把故障镜像到另一侧（localStorage 残留旧 token 又会盖掉 cookie 里的有效会话）。
    正确做法是「显式头优先尝试，失效再回退隐式 cookie」，任一凭证可用即通过。
    结果缓存在 request.state，避免同一请求内重复查库。
    """
    try:
        cached = getattr(request.state, "_hergent_auth", None)
    except Exception:
        cached = None
    if cached is not None:
        return cached

    result = (None, "")
    cands = _extract_token_candidates(request)
    if cands:
        conn = _master_db()
        try:
            for token in cands:
                u = _lookup_user_by_token(conn, token)
                if u:
                    result = (u, token)
                    break
        finally:
            conn.close()
    try:
        request.state._hergent_auth = result
    except Exception:
        pass
    return result


def _get_user(request: Request):
    u, _ = _resolve_auth(request)
    return u


def _auth(request: Request):
    u = _get_user(request)
    if not u:
        raise HTTPException(401, "未登录")
    return u


def _admin(request: Request):
    u = _auth(request)
    if u["role"] not in ("admin", "boss"):
        raise HTTPException(403)
    return u


def _platform_admin(request: Request):
    """平台管理员（创始人）专属操作 —— 发邀请码 / 一键开通客户 / 看注册流水。

    为什么不能复用 _admin：`_admin` 只判 `role in ("admin","boss")`，而**每个自注册
    用户的角色就是 boss**。注册链路一旦跑通，若这些接口仍挂在 boss 上，任何一个
    通过邀请码进来的客户都能自己发码、自己开租户 —— 等于把提权口子一起打开。

    判定用独立的 `platform_admins` 名单表（invite_codes.py），**不碰 RBAC 角色体系**：
    新增一个角色需要同步 `_DEFAULT_PERMS` + 租户库 role_permissions + 迁移兜底，
    任一环漏掉都会让该角色丢掉全部常规模块权限。名单表零副作用。
    名单表不存在时 fail-closed（false → 403）。
    """
    u = _auth(request)
    from invite_codes import is_platform_admin as _is_pa
    if not _is_pa(u):
        raise HTTPException(403, "此功能仅平台管理员可用")
    return u


def is_platform_admin_user(user):
    """不带 request 的平台管理员判定（供范围计算复用）。fail-closed。"""
    try:
        from invite_codes import is_platform_admin as _is_pa
        return bool(_is_pa(user))
    except Exception:
        return False


def manageable_user_ids(user):
    """调用者**可管理**的 user_id 集合；平台管理员返回 None（不设限）。

    🔴 v254 单一实现：`users` / `user_tenants` 都是**主库全局表**，而账号管理类
    接口此前只判 `role in (admin,boss)`、不判归属 ⇒ 任一租户的老板可按 uid 改
    **其它租户乃至平台管理员**账号的密码/角色/状态（跨租户接管）。
    判据 = 「与调用者同属至少一个租户的成员」。取不到范围时返回空集合（fail-closed）。
    server.py 与 routers/platform.py 都必须走这一份，不要再各写一遍。
    """
    if is_platform_admin_user(user):
        return None
    try:
        return db.users_in_tenants(db.get_user_tenants(user["id"]))
    except Exception:
        return set()


def _doc_owner_ok(order, user):
    """G7 (2026-07-25) 单据级 IDOR 防护。

    多租户隔离（G2）已在连接层按 DB 文件分隔，跨租户天然不可达；本函数只补
    "同租户内低权限用户越权访问他人单据" 这一层。

    规则与 B1 业务员数据隔离保持一致：仅 'sales' 角色受限——只能访问
    operator_id 等于本人 display_name 或 id 的单据；其余角色（boss/accountant/
    warehouse/supervisor 等）放行。越权时调用方应抛 404（不泄露单据存在性）。

    order: 单据 dict（含 operator_id / operator 字段）；可为 None（视为越权）。
    """
    if user.get("role") != "sales":
        return True
    if not order:
        return False
    op = order.get("operator_id") or order.get("operator") or ""
    me = user.get("display_name") or ""
    return op == me or op == str(user.get("id", ""))


# RBAC — default permissions (fallback if not configured in DB)
# Format: {role: {module: [action, ...]}} or legacy {role: [module, ...]}
# Actions: "read", "create", "update", "delete"
# "*" as module means all modules; "*" as action means all actions
# ---- v296（2026-09-27）：`data` 拆出两个窄模块 `cron` / `bid`，本表同步补齐 ----
# 拆的动机见 server.py `_PATH_MODULE_MAP` 的 v296 注释。这里只动**默认持有 `data` 的四个角色**
# （boss / sales / staff / supervisor）：给它们补 `cron`/`bid`，使「接口可达性」与拆之前**逐条一致**
# —— 它们原本就能调 `/api/cron`、`/api/bid-radar`（那两条前缀原本归 `data`）。
# 🔴 刻意**不**给 accountant / guide / driver 补（它们本来就没有 `data`，本来就调不到这两条）。
# 🔴 更要紧：**客户手工勾出来的 `data` 不算数**（典型：老板在权限页给会计勾「档案管理」），
#    那种情况**不补** `cron`/`bid` ⇒ 会计拿不到定时任务 —— 这正是拆模块要消除的"连带放开"。
#    所以迁移脚本的判据是**写死这四个角色名**，而不是"凡含 data 就补"（后者会把原问题原样带过去）。
#
# ---- v347（2026-09-30）：`data` 再拆出窄模块 `forecast` ＋ 撤主管的 `cron` --------------
# 背景（老板原话两条）：「**郝洋的账号不应该看到我的定时任务才对呀**」、
#   「招投标雷达**要给主管看**」、以及审计发现的「**库管能看见「预报订货管理」**」。
#
# ① **撤 `cron`**：主管本行原先含 `cron`（v296 拆模块时按"谁原本调得通 `/api/cron`"补的）
#    ⇒ `/cron` 页一旦让位（本租户改过该角色权限）就出现入口。前端 v345 已给 `/cron` 加
#    `lock`（入口 + 深链都断），本轮撤**数据层**：
#      · 主管不再持 `cron` ⇒ 直调 `/api/cron` 也 403（否则只是"看不见、拿得到"）。
#    🔴 **不影响 `bid`** —— 老板明确要主管看「招投标雷达」，故 `bid` 保留（数据层要留，
#       且前端 v347 把 `supervisor` 写进了 `/bid-radar` 的 `roles` 名单，隐式让位改显式）。
#    ⚠️ 影响面已核实：`/api/cron` 前缀下只有 `routers/cron_tasks.py` 一族，无连带。
#
# ② **拆 `forecast`**：`/api/forecast` 前缀（**不含** `-submissions` / `-audit`）原归 `data`
#    ⇒ 凡持 `data` 的角色一旦被改过权限，`/forecast` 就**让位**给他 —— 生产实测的受害者是
#    **库管**（tenant_1 自定义角色，持 `data` 是要管商品/客户档案，本意与"报单"无关）。
#    这与 v296 拆 `cron`/`bid`、v332 拆 `forecast-audit` 是**同一招**：把粗模块拆细，
#    让「勾了这一项」重新等于「想开这一页」。
#    🔴 三处缺一不可（v296 定的纪律，少任一处都是静默失效）：
#       ① 本表 `_ALL_MODULES`（权限页要能勾到它）；
#       ② `server.py::_PATH_MODULE_MAP`（接口要真按它裁决）；
#       ③ 迁移脚本（老租户的等价性）。
#    🔴 迁移判据 = **写死"原先真能调 `/api/forecast` 的人"**，即 `forecast_submissions.py::
#       SUMMARY_ROLES`（admin / boss / supervisor / accountant）＋ admin 经 `["*"]` 通配。
#       **刻意不给** `sales` / `staff` / `guide` / 库管 / `distributor`：他们调的报单链路
#       `/api/forecast-submissions/*` 在 `_PATH_MODULE_MAP` 里**另有登记、仍归 `data`**
#       （小程序代码全量扫过：只调 `-submissions`，**从不调** `/api/forecast/*`）⇒ 拆走不影响小程序。
_DEFAULT_PERMS = {
    "admin": ["*"],  # legacy format — wildcard all
    # 2026-09-19 P1：boss 增加 payroll（「算工资」窄模块）。**不给 accountant 默认值** ——
    # 「会计能不能算工资」按客户差异，由各租户在权限页自行授予，正是本次拆模块的目的。
    # v328：去掉 `marketing`（幽灵模块，0 接口映射 —— 见 `_ALL_MODULES` 上方 v328 注释）。
    # v328 批次 ④：再去 `ops-workbench` / `perf` —— 两者同样 **0 条接口映射**（与 marketing 同族），
    #   只是它们连 `_ALL_MODULES` 都没进 ⇒ 老板"持有但看不见、改不了"的隐形遗产。
    #   （`goals` 相反：它有 `/api/goals` ⇒ 已补进 `_ALL_MODULES` 变成可见可配。）
    # v349（2026-09-30）老板拍板两条，本表**两处同时改**（缺一即"改了没生效"）：
    #
    # ① **「经营看板」默认只给老板和管理员**（原话：「经营看板默认也只给老板和管理员」）。
    #    ⇒ 从 accountant / sales / guide / driver / supervisor 撤 `dashboard`
    #      （`staff` / `distributor` 本来就没有；`admin` 持 `"*"` 不受影响）。
    #    🔴 **撤之前先量化过影响面**（不要凭直觉）：`dashboard` 在 `_PATH_MODULE_MAP` 里
    #      只裁决 **2 个前缀** —— `/api/dashboard`、`/api/today`。所以撤它的可见后果是：
    #        · 「经营趋势」(`/dashboard`，挂 `module:'dashboard'`) 入口消失；
    #        · **首页 `/workbench` 的三块卡片读不到数据** —— 今日利润
    #          (`/api/dashboard/today-profit`)、最近操作 (`/api/dashboard/recent-actions`)、
    #          今日待办 (`/api/today`)。
    #      ⚠️ 首页不是白屏，但那三处 `catch` 都是**静默**的 ⇒ 会造出"有壳无说明的空卡片"
    #      （v347 刚修过同族问题）⇒ 已同步给首页加 `canModule('dashboard')` 判据隐藏，
    #      **本批必须一起上**，否则等于把 v347 修好的病又种回首页。
    #    ✅ **不是误伤**：未映射路由早在 P0-2 就改成 fail-closed（403 MODULE_NOT_CONFIGURED），
    #      不再默认落到 `dashboard`（`server.py` 那句 "held by EVERY role" 注释是**历史**），
    #      ⇒ 撤 `dashboard` 不会"顺带放开"任何东西，只会收紧上面那 2 个前缀。
    #    ✅ **可恢复**：`dashboard` 仍在 `_ALL_MODULES` 里 ⇒ 老板在权限页勾回即可，不是硬锁。
    #
    # ② **货损核算单独一个开关** ⇒ 新增窄模块 `loss`（见 `_ALL_MODULES` 上方 v349 段）。
    #    等价性原则：原持 `stock` 的角色**都能**看到「货损核算」，拆开后必须给他们**补 `loss`**，
    #    否则等于"拆模块顺手把货损核算关了" —— 那是变更，不是拆分。
    #    ⇒ boss / accountant / sales / guide / driver / staff / supervisor **补 `loss`**；
    #      `distributor` 本来就没有 `stock` ⇒ **不补**（保持现状）。
    #
    # 🔴 **本表只管「没被租户库覆盖」的角色** —— tenant_1 / tenant_10 的 accountant /
    #    supervisor / guide 等**都是存量覆盖**（整表覆盖语义）⇒ 必须**同批迁库**
    #    （`tools/v349-loss-split-and-dashboard-tighten-migrate.py`）。v293/v325/v332/v347
    #    在同一处栽过四次，别再栽第五次。
    # v469：+`funds`（资金管理）。🔴 等价性原则：28 页迁移前是 `module: null` + 纯角色轴
    #   （`[...ADMIN_ROLES, 'accountant']`）⇒ 会计本来**看得见**资金管理；开闸门时若不补，
    #   `canModule('funds')` 为假会让会计那边**静默消失** —— 那是变更，不是加固。
    #   ⚠️ 本表只管「没被租户库覆盖」的角色；tenant_1 / tenant_10 的 boss / accountant
    #      都是存量覆盖 ⇒ **必须同批迁库**（见 tools/v469-funds-gate-migrate.py）。
    "boss": ["dashboard", "data", "sales", "buying", "stock", "loss", "accounts", "crm", "hr", "payroll", "projects", "goals", "reports", "chat", "tasks", "cron", "bid", "messages", "forecast", "forecast-audit", "inventory", "funds"],
    # v325（2026-09-29）**撤掉默认 AI**：`chat` 只留 admin / boss，其余角色**不默认给**。
    #   业务理由（老板原话）：「使用 AI 会消耗积分有成本，大部分老板不会开放 AI 给员工」
    #   ⇒ 出厂默认收紧，但**权限配置入口一律保留** —— 老板可在「设置 › 权限」里
    #      给任一角色勾回 `chat`（`chat` 仍在 `_ALL_MODULES` 里，可勾）。
    #
    #   历史（2026-09-25，副驾代理层专项 P2）：本条曾**给全员补 `chat`**，理由是让所有人都能走
    #     「服务端转发 + 主模型异常自动降级」的代理通道。该理由已被成本口径覆盖 ⇒ 撤除。
    #     🔴 撤除**不影响降级保护本身**：降级发生在后端代理层内部，与调用者是否持有
    #        `chat` 模块无关；`chat` 只决定「能不能发起 AI 请求」。
    #     ✅ 且 v281（2026-09-26）已封堵 `/hermes/` 直连（nginx `location /hermes/ { return 403; }`）、
    #        前端 `hermesChat` 只打 `/api/ai/copilot/chat`（归 `chat`）⇒ **撤 `chat` 是真封锁，
    #        不是假封锁**。改这块前请复验这两条，别退回「撤了但还能直连」的假封锁。
    #   🔴 注：`_DEFAULT_PERMS` 只管**没有被租户库覆盖**的角色；tenant_1 里的
    #      supervisor / 库管 有自定义覆盖 ⇒ 必须另外改租户库（v325 迁移脚本已同批处理）。
    # v328：去掉 `marketing`（幽灵模块，0 接口映射）。
    #
    # v333（2026-09-30）老板拍板：**给「财务/文员」加 `data` + `sales`**。
    #   原话：「财务/文员需要导出舟谱订单模版，需要填达成填报，所以要默认给财务/文员
    #   预报订单管理 和 返利与目标 权限」。两条需求对应两个模块，一对一：
    #     · `data` —— 「预报订货管理」(`/forecast`) 整页数据都在 `data`
    #       （`/api/forecast/*`、`/api/forecast-submissions/*`、`/api/products`、
    #        `/api/report-mappings/*`）；**「导出舟谱订单模版」那个接口
    #        `POST /api/forecast/import-templates/{tid}/generate` 也在其中**，门槛只有
    #        `_auth(request)`（无角色白名单）⇒ 拿到 `data` 就能用。
    #     · `sales` —— 「目标与返利」(`/rebate`) 的页内数据（含「达成填报」页签）
    #       全在 `sales`（`/api/rebate-rules`、`/api/rebate-achievements`、`/api/rebate-*`
    #       整家族，见 server.py `_PATH_MODULE_MAP` 的 v112 R38 注释）。
    #   ⚠️ 只加 `sales` 不给 `data` 会重演本项目最典型的病灶：`/rebate` 入口按角色放开、
    #      页面进得去，但「预报订货管理」被 `data` 挡在外面 ⇒ 会计永远看不到那一页。
    #
    # 🔴 **这不是把 2026-09-20 的「会计不报单」决定反过来** —— 两件事的动词不同：
    #    那条讲的是「会计**不下单**」（不用小程序提交报单），本条讲的是「会计**看汇总 +
    #    导出模板 + 填达成**」。会计的登录端仍是 `web`（见 `ROLE_LOGIN_SCOPE`），
    #    拿不到小程序入口 ⇒ 报单链路对他**照样不通**。
    #
    # 🔴 连带效果（**有意**，且与 v305 用户原话吻合）：本行加 `data` + 本批把会计加进
    #    `forecast_submissions.py::SUMMARY_ROLES` 之后，会计一并获得 v305 的
    #    **「关单后授权改单」**。v305 原话正是「关单后要支持主管 / **文员**等有 web 端
    #    权限的人能够改单」—— 当时名单里还没有会计，本批把「文员」那一半补齐。
    #    若不希望会计改单，**不能**靠"只加 data 不加名单"绕过（那只会造出假入口：
    #    `/forecast` 的 `roles` 轴 = `FORECAST_SUMMARY_ROLES`，与后端 `SUMMARY_ROLES`
    #    逐项一致、有 AST 护栏）—— 正确做法是拆名单，属于产品决定，单独拍板。
    #
    # ⚠️ 本行只管「**没被租户库覆盖**」的角色；实测 tenant_1(id=321) / tenant_10(id=317)
    #    的 `accountant` 行**都是存量覆盖**（整表覆盖）⇒ 必须**同批迁库**
    #    （`tools/v333-accountant-guide-perms-migrate.py`），只改这里对那两个租户**无效**。
    #    —— v293 / v325 / v332 在同一处栽过三次。
    # ⚠️ tenant_10 的会计行还多一个 `bid`（招投标雷达），属**另一类**问题（旧默认没撤
    #    而租户库留着）；迁移脚本按「只补不删」纪律**不动它**，收紧权限须单独拍板。
    #
    # v332b（2026-09-30 同一晚，老板拍板）：加 `stock` —— 原话「给主管/会计开这两个权限」
    #   （指「货损计算工作流」`/loss` 与「库存效期补录」`/data-fill`）。两页的数据主体都在 `stock`：
    #     · `/api/loss/recipe|run`（货损配方与测算）、`/api/loss/accounting/*`（月度货损核算）
    #     · `/api/batch/expiry-scan`、`/api/inventory/near-expiry`（效期扫描 / 临期清单）
    #   ✅ 会计拿到 `stock` 后**顺带可用「货损核算」** —— 那正是会计该看的（金额与货损率），
    #      属好事而非副作用。
    #   ✅ 与 v333（上一段）合起来才**整页可用**：「库存效期补录」的**导入**那一步调
    #      `/api/import/*`（归 `data`），会计已由 v333 拿到 `data`；只有 `stock` 会卡在导入。
    #   ⚠️ `/loss` 页里的「建议徽标」调 `/api/payroll-workflow/advice`（归 `payroll`）——
    #      **刻意不给**：那是「算工资」模块，为一个徽标放开算工资是过授权；该调用有 `catch` 兜底。
    #   ⚠️ 本行同样只管「没被租户库覆盖」的角色 ⇒ tenant_1 / tenant_10 的会计行都是存量覆盖，
    #      必须**同批迁库**（`tools/v332b-stock-and-extra-perms-migrate.py`）。
    # v349：撤 `dashboard`（经营看板默认只给老板和管理员）＋ 补 `loss`（货损核算拆出后保权）。
    "accountant": ["data", "sales", "accounts", "reports", "stock", "loss", "messages", "forecast", "funds"],
    # vF3 alignment: sales needs buying (purchase side of 采销管理) + crm (客户关系) so the trimmed nav is actually usable
    # v328 批次 ④：去 `ops-workbench`（0 接口映射，隐形遗产）；
    #   撤 `cron` / `bid` —— 业务员**仅小程序登录**（`ROLE_LOGIN_SCOPE['sales']='mini'`），
    #   而小程序真实调用面只有 `data`（`MINI_MODULES` 实测）；批次③ 旧前端盘点也证明
    #   旧版后台 0 处调用 `/api/cron`、`/api/bid-radar` ⇒ 撤掉只减攻击面，不减功能。
    # v349：撤 `dashboard` ＋ 补 `loss`（同上）。
    "sales": ["sales", "buying", "stock", "loss", "crm", "data", "messages"],
    # v328 批次 ④：只去 `ops-workbench`（0 接口映射）。
    #   🔴 `sales`/`buying`/`stock`/`crm` **刻意保留**（报告曾建议收缩）—— 批次③ 旧前端盘点
    #     实测：旧版后台有 7/4/17 个文件分别调用 sales/buying/stock 的接口，而旧前端
    #     **没有按角色隐藏页面**的机制 ⇒ 撤掉 = 页面还在、接口 403（比"不给看"更糟）。
    #     要撤得先给旧前端做页面级角色过滤，那是另一件事。
    #
    # v333（2026-09-30）老板拍板：**导购默认改为「仅小程序」**。
    #   原话：「导购注意是这门店报单的时候要用小程序，所以把导购的权限改成默认小程序」。
    #   同批改动三处（缺一不可）：
    #     ① 本行加 `data`；② `ROLE_LOGIN_SCOPE['guide']` 由 `web` 改 `mini`；
    #     ③ 租户库覆盖行补 `data`（tenant_1 id=323 / tenant_10 id=319）。
    #   🔴 为什么**必须**加 `data`（不是"为了过护栏"）：小程序的核心能力是**报单**，
    #      链路 `/api/forecast-submissions/*`、`/api/products`、`/api/report-mappings/mine`
    #      在 `_PATH_MODULE_MAP` 里**全部归 `data`**。导购改成仅小程序登录后若没有 `data`，
    #      症状是「登得进去、一点报单就 403」—— 比登不进去更难解释。
    #      （这也是护栏 D 段那条断言的实质：标了「小程序」的角色必须有 `data`。）
    #   🔴 **不补** `cron` / `bid`：v296 拆这两个窄模块时写明判据是"写死 boss/sales/staff/
    #      supervisor 四个角色名"，且 v328 批次 ④ 已把 `sales`/`staff` 的 cron/bid 撤掉
    #      （小程序代码 0 处调 `/api/cron`、`/api/bid-radar`）。导购同理 —— 补了就是白送
    #      两个网页端接口给一线跑店的人。
    #   ⚠️ 本行只管「没被租户库覆盖」的角色；tenant_1 / tenant_10 的 `guide` 行都是存量
    #      覆盖 ⇒ 必须**同批迁库**（v293 / v325 / v332 在同一处栽过三次）。
    #   ⚠️ 与 `sales` 同构：登录端收紧为仅小程序后，本行的 `sales`/`buying`/`stock`/`crm`
    #      **仍刻意保留**（理由见上方 v328 批次 ④：旧前端没有按角色隐藏页面的机制，
    #      撤掉 = 页面还在、接口 403，比"不给看"更糟）。它们只在网页端有意义，
    #      而导购默认已登不进网页端 —— 属"留着无害"，不是"还开着门"。
    # v349：撤 `dashboard` ＋ 补 `loss`（同上）。
    "guide": ["data", "sales", "buying", "stock", "loss", "crm", "messages"],
    # v349：撤 `dashboard` ＋ 补 `loss`（同上）。⚠️ 撤后本行只剩 `stock`/`loss`/`messages`
    #   —— 司机的登录端是 `web`（`ROLE_LOGIN_SCOPE`）⇒ 登录后首页三块经营卡片会消失，
    #   这是本次收紧的**预期结果**；要还原就在权限页给司机勾回「经营看板」。
    "driver": ["stock", "loss", "messages"],
    # v107: 小程序员工（业务员/促销/导购）— 最小权限：填报数据
    # v325：撤 `chat`（原注释写「填报数据 + **AI 对话**」，AI 已改为**按需开通**，不再是默认能力）
    # v328 批次 ④：撤 `cron` / `bid`（与 sales 同判据：小程序只调 `data`，旧前端 0 处调用）。
    #   🔴 `stock` **刻意保留**：旧版后台 `mobile.html` 有扫码出入库链路
    #     （`/api/barcode/scan-in|scan-out` 归 stock）⇒ 撤了会打断一线扫码。
    # v349：补 `loss`（等价性 —— 他原本持 `stock`，拆模块不该顺手关掉他的货损核算）。
    #   本行**本来就没有** `dashboard`（v291 起），故①对本行无变化。
    "staff": ["data", "stock", "loss", "messages"],
    # v110: 主管（小程序审批/汇总）。此前 _DEFAULT_PERMS 缺 supervisor，只能手工插库到 role_permissions，
    # 一旦老板在权限页保存（写租户库）就会丢失、导致审批 403。这里写死为默认，不再依赖插库。
    # 所需模块：data（/api/forecast-submissions/* 与 /api/report-mappings/mine 均映射到 data）+ dashboard（可进首页）
    #
    # v293（2026-09-27）加 `sales`：主管要盯「返利冲刺看板」，而返利全家族
    #   （rules / achievements / claims / contracts / summary）连同销售域都归 `sales`
    #   —— 见 server.py `_PATH_MODULE_MAP` 的 v112 R38 注释（刻意统一，避免同页四接口跨两权限域）。
    #   🔴 缺 `sales` 的后果**不是"少一个入口"，而是"页面进得去、数据恒空、零报错"**：
    #     前端 `/forecast` 的可见性名单 = `FORECAST_SUMMARY_ROLES`（含 supervisor，与后端
    #     `forecast_submissions.py::SUMMARY_ROLES` 逐项一致），而页面内冲刺看板要读
    #     `/api/rebate-rules`（归 sales）⇒ 403 被前端 `catch` 静默吞掉，
    #     并且落到"尚未配置品牌/商品返利目标"那条空态 ⇒ 主管会以为是自己没配目标。
    #   ⚠️ 前端页面可见性走 `roles` 而非 `module`（`pages.js` 里**没有**任何一页挂
    #     `module: 'sales'`）⇒ 加这个模块**不会让主管的侧栏多出任何入口**，
    #     只放开后端接口（34 个 sales 域前缀，见 `_PATH_MODULE_MAP`）。
    #   🔴 本行只管「**没被租户库覆盖**」的角色；tenant_1 的 supervisor 有自定义覆盖
    #     ⇒ 必须**同时**改 `tenant_<id>.db::role_permissions`，只改这里对该租户**无效**。
    # v332（2026-09-29）：加 `forecast-audit`（从 `stock` 拆出的预报审核 / 定稿 / 厂家返利视图）。
    #   🔴 与 `forecast_submissions.py::SUMMARY_ROLES`（管理员 / 老板 / 主管）**逐项对齐** ——
    #      「能看全公司报单汇总的人」正是「该能审核它的人」，两份名单同源同语义。
    #   ⚠️ 本行只管「**没被租户库覆盖**」的角色；tenant_1 / tenant_10 的 supervisor 都有存量覆盖行
    #      ⇒ 必须**同批迁库**（`tools/v332-forecast-audit-and-supervisor-data-migrate.py`），
    #      只改这里对那两个租户**无效**（v293 / v325 都栽过同一处）。
    # v332b（2026-09-30）：加 `stock` —— 老板拍板「给主管/会计开这两个权限」
    #   （指「货损计算工作流」与「库存效期补录」两页）。两页的数据主体都在 `stock`：
    #     · `/api/loss/recipe|run`（货损配方与测算）→ stock
    #     · `/api/batch/expiry-scan`、`/api/inventory/near-expiry`（效期扫描/临期清单）→ stock
    #   ⚠️ **不是**给主管开「仓库管理」全域：`stock` 下的仓库档案/出入库同批放开，
    #     这是「模块粒度」的代价（本项目一贯如此，要更细就得再拆窄模块）。
    #   ⚠️ `/loss` 页里的「建议徽标」调 `/api/payroll-workflow/advice`（归 `payroll`）——
    #      **刻意不给**：那是「算工资」模块，为一个徽标放开算工资是过授权；该调用有 catch 兜底。
    # v349：撤 `dashboard` ＋ 补 `loss`。
    #   ⚠️ 主管撤 `dashboard` 的可见后果**最大**（他是盯板子的人）：首页今日利润/最近操作/
    #      今日待办三块会消失。老板本次拍板就是要这个结果（经营数据只给老板和管理员），
    #      若要给主管开，在权限页给 supervisor 勾回「经营看板」即可 —— 租户库覆盖优先。
    "supervisor": ["data", "sales", "stock", "loss", "bid", "messages", "forecast", "forecast-audit"],
    # v307（2026-09-28）**分销商 / 外部客户**：只给 `data`。
    # 🔴 角色键刻意用 `distributor` 而**不是** `dealer`：`dealer` 是**演示期遗留的视图令牌**
    #    （见 `constants/roles.js::ROLE_VIEW_TOKEN_NAMES`，历史 localStorage / 老配置里存着它）。
    #    复用它会把那些历史值**就地召回成真实权限**（`isCanonicalRole('dealer')` 由假变真），
    #    而没人复核过这些值 ⇒ 宁可换一个不冲突的键。"分销商"是中文名，键名换了不受影响。
    #   业务定位：他不是本企业员工，只是**用小程序给自己报单**的外部客户
    #   （与 `staff` 的区别：staff 是自家员工，还要看库存、跑定时任务）。
    #   🔴 为什么**只有** `data`：小程序报单链路（`/api/forecast-submissions/*`、
    #     `/api/products`、`/api/report-mappings/mine`）在 `_PATH_MODULE_MAP` 里全部映射到
    #     `data` ⇒ 只给 data 就够报单；多给一个模块等于**多开一批后台接口给外部人员**。
    #   🔴 不给 `dashboard`：分销商不该出现在网页端后台（他默认也**登不进网页端**，
    #     见 `login_scope`；两条防线互不等价 —— 一个是入口、一个是能力，别只留一条）。
    #   ⚠️ 本行同样只管「没被租户库覆盖」的角色。
    "distributor": ["data", "messages"],
}

# v296（2026-09-27）新增 `cron` / `bid` 两个**窄模块**（从 `data` 拆出，动机见 server.py
#   `_PATH_MODULE_MAP` 的 v296 注释）。🔴 登记在这里**不等于**生效，三处缺一不可：
#     ① 本表（权限页能勾到它）；
#     ② `_PATH_MODULE_MAP`（接口真的按它裁决）；
#     ③ 迁移脚本（老租户的等价性 —— 不迁 = 老租户定时任务全 403，且页面进得去、零报错）。
# v328（2026-09-29）**删幽灵模块** `marketing`（费用管理）/ `settings`（设置）：
#   判据 = `server.py::_PATH_MODULE_MAP` 里**没有任何一条接口前缀**映射到这两个键
#   ⇒ 权限页勾与不勾**完全等价**（勾了放开 0 个接口），是典型的"假配置"—— 老板
#   以为自己在授权，实际什么都没发生。删掉它比留着诚实。
#   🔴 三处同步纪律（v296 实证漏一处 = 全员 403 或"权限名与功能不一致"）：
#     ① 本表；② `server.py::list_modules` 的标签表；③ 迁移脚本清存量
#        （`tools/v328-drop-ghost-modules.py`）—— 老租户 `role_permissions` 里若存了
#        这两个键，不迁**不影响裁决**（0 接口），但会一直显示在权限页 ⇒ 必须清。
#   ⚠️ `tasks` / `projects` 是**另一类**，别一起删：后端 `/api/tasks`、`/api/projects`
#      **真有接口**，只是新前端没有页面 ⇒ 保留，改由「影响哪些页面」标注说明
#      「网页端暂无对应页面」（v328 批次 ④ 的 `MODULE_IMPACT`）。
# v328 批次 ④ **登记 `goals`**（它真有 1 条接口映射 `/api/goals`，此前只是没人把它写进
#   本表 ⇒ 老板持有却看不见、改不了 = 权限名与功能不一致的另一种形态）。
# v332（2026-09-29）**登记 `forecast-audit`**（从 `stock` 拆出的窄模块）。
# 🔴 拆的动机（老板 2026-09-29 报障「主管郝洋打不开报单汇总」时挖出来的）：
#     `/api/forecast-audit/*`（预报审核 / 定稿 / 采纳 / 厂家返利视图）整段归 `stock`，
#     而这条链上**没有任何角色白名单**（全是 `_auth(request)`）⇒ 后果两头都错：
#       · **过授权**：司机 / 导购 / 销售都持有 `stock` ⇒ 他们**能调 `/audit-period/adopt`
#         把报单定稿**。定稿是管理动作，不是一线动作。
#       · **该有的人没有**：主管 `supervisor` 默认**没有 `stock`** ⇒ 看得见「预报订货管理」
#         入口（前端名单 = `FORECAST_SUMMARY_ROLES`），进去却审核不了、返利区恒空。
#     这条链的真实语义与 `forecast_submissions.py::SUMMARY_ROLES` 是**同一批人**
#     （能看全公司报单汇总的人才能审核它）⇒ 新模块默认只给 管理员 / 老板 / 主管。
# 🔴 三处同步纪律（缺一即故障，v296 / v330 都实证过）：
#     ① 本表（权限页能勾到）；② `server.py::_PATH_MODULE_MAP`（接口真的按它裁决）；
#     ③ 迁移脚本（老租户 `role_permissions` 里 supervisor 行是**整表覆盖**的存量，
#        不迁 = 主管在新代码下**照样** 403）。
#     ⚠️ 第 ② 处还有个顺序陷阱：`/api/forecast-audit` 也 `startswith("/api/forecast")`，
#        而映射表是**首个命中即停** ⇒ 改完必须验「哪一条在生效」，别只看有没有写。
# v349（2026-09-30）：新增 `loss` —— 从 `stock` 拆出的**货损核算**（老板原话：「货损核算要
#   单独一个开关」）。此前 `/loss-accounting` 与 `/loss`（货损计算工作流）、`/data-fill`、
#   `/archive/warehouses` **共用 `stock` 一个开关** ⇒ 想关「货损核算」必须连关 3 页。
#   ⚠️ 顺序无语义（`_ALL_MODULES` 只决定权限页行序 + 护栏集合），放在 `stock` 之后仅为可读性。
# v380（2026-10-06）：新增 `inventory`（进销存）。这是**老板自研、先自用后卖**的**新能力**，
#   与既有 `stock`（库存/仓库，映射 `/api/inventory`）**不是一回事** —— 前者是「进货/销售/库存」
#   整套购销存，后者只是旧 ERP 的仓储域。故本模块接口用**独立前缀 `/api/psi`**（见 server.py），
#   避免与 `/api/inventory`→`stock` 撞车。默认**只给 boss**（见 `_DEFAULT_PERMS`），其他人看不到。
# v469（2026-10-11）：新增 `funds`（资金管理）。这是**老板自研、先自用后卖**的第二个新能力
#   （第一个是 v380 的 `inventory`）。它对应前端侧栏「资金管理」弹窗的 28 页
#   （`/funds/*`，见 hergent-cn-v2 `pages.js`）与后端 `routers/funds.py`（prefix `/api/funds`）。
#   🔴 **三处同批**才有效，缺一即坏（缺①=包括 boss 在内所有人都看不到入口且静默不报错；
#      缺②=页面有勾选框但接口不拦，是"假闸门"；缺③=有框有闸门但没人被授权）：
#        ① 本表加 `"funds"`；② `server.py::_PATH_MODULE_MAP` 加 `/api/funds` → `funds`；
#        ③ `_DEFAULT_PERMS`（+ 各租户库 `role_permissions`）给角色补授权。
#   等价性原则（与 v349 拆 `loss` 同一条纪律）：迁移前 28 页是 `module: null`（纯角色轴，
#      `[...ADMIN_ROLES, 'accountant']`）⇒ 开闸门**必须给 boss / accountant 补 `funds`**，
#      否则等于"顺手把会计关在资金管理外面" —— 那是变更，不是加固。
_ALL_MODULES = ["dashboard", "data", "sales", "buying", "stock", "loss", "accounts", "crm", "hr", "payroll", "projects", "goals", "reports", "chat", "tasks", "cron", "bid", "messages", "forecast", "forecast-audit", "inventory", "funds"]
_ALL_ACTIONS = ["read", "create", "update", "delete"]

# v347（2026-09-30）：**模块 → 中文名**的**唯一源**（19 项，与 `_ALL_MODULES` 逐项一致）。
#
# 为什么必须合并成一份：
#   此前同一个概念有**两份手工维护的表**，取值还不同 ——
#     · `server.list_modules()` 里内联的那份：管**权限页上这一行写什么**；
#     · `server._MODULE_CN`：管 **403 文案里让用户去勾哪一项**。
#   两份 19 项里 **10 项不一致**。后果不是"不好看"，而是 403 文案把用户**指到一个
#   权限页上不存在的名字**上：库管被挡在 `forecast` 外，收到「去开通「预报订货」」，
#   而权限页那一行写的是「预报订货管理」⇒ 老板照着这个名字找，找不到开关。
#   （这正是本项目铁律「第二份拷贝 = 静默漂移」，v189/v197/v213 都吃过。）
#   ⇒ 本表**同时**承担两个用途，取值只允许是同一个：
#      「权限页的行名」＝「403 文案里让用户去勾的那一项」。改这里一个字，两处同时变。
#   🔴 因此**本表的措辞必须能同时读进这两句话**：
#      「权限页行名」，以及「你的角色没有「X」的使用权限，请去开通「X」」。
#   ⚠️ 与 `MODULE_IMPACT.entries`（**页面名**）是**两条不同的轴**，别混：
#      那是「勾了会出现 / 消失哪些页面」，这里是「这个开关本身叫什么」。
#      护栏比对的是 `entries` ↔ `pages.js` 的 `module`，不是本表。
#   🔴 键集必须与 `_ALL_MODULES` **逐项一致**（缺项 = 403 渲染内部键；多键 = 永不命中的死键），
#      由护栏 `.workbuddy/tools/role-registry-consistency-check.py` 硬断言。
MODULE_LABEL = {
    "dashboard": "经营看板", "data": "档案管理", "sales": "销售管理", "buying": "采购管理",
    "stock": "仓库管理",
    # v349：从 `stock` 拆出的**货损核算**（`/api/loss/accounting/*`）。名字与侧栏页面名
    #   「货损核算」**逐字一致** —— 否则老板在权限页找不到"勾哪个能开出这一页"。
    "loss": "货损核算", "accounts": "收付款", "crm": "客户关系",
    "hr": "员工管理", "payroll": "算工资", "projects": "项目管理",
    # v328 批次 ④：`goals` 此前**有接口（/api/goals）却没登记进 `_ALL_MODULES`**
    #   ⇒ 老板持有却看不见、改不了。现在登记，给它一个名字。
    "goals": "经营目标", "reports": "数据报表", "messages": "消息通知",
    # v347：从 `data` 拆出的**报单主链**（`/api/forecast/*`）。🔴 名字必须与侧栏
    #   页面名「预报订单管理」**逐字一致** —— 权限页那一列「对应页面」直接拿 `MODULE_IMPACT.entries`
    #   跟 `pages.js` 的 `title` 对照，不一致老板就找不到"勾哪个能开出这一页"。
    # 🔴 v390（2026-10-07）：页面名由「预报订**货**管理」统一为「预报订**单**管理」（老板拍板；
    #   员工档案的跨页提示文案早就写的是「预报订单管理」，界面自己先不一致了）。
    #   ⚠️ 这个名字有 **8 份**，本次同一批全改（少改一处 = 403 文案/权限页比界面早一代）：
    #     本行（403 译名）· `MODULE_IMPACT["forecast"].entries`（权限页「对应页面」）·
    #     `pages.js` title · `router/index.js` meta.title · `Shell.vue::NAV` ·
    #     `permView.js` 行名 · `CommandPalette.vue` 标题 · `CopilotDrawer.vue` 斜杠命令标题。
    "forecast": "预报订单管理",
    # v332：从 `stock` 拆出的**预报审核 / 定稿 / 厂家返利视图**。名字要让老板一眼看出它管的是
    #   「预报那一页的审核」，而不是又一个业务域 —— 否则权限页上它会被误勾给一线岗位
    #   （正是拆它要防的事）。
    "forecast-audit": "预报审核与定稿",
    # v325：原先叫「AI对话」，老板看不出**成本**。改成现在这个名字，让「勾一个人要不要花钱」
    #   在勾之前就写在脸上 —— 这正是那轮需求的原点。
    #   ⚠️ 只改**显示名**：模块键仍是 `chat`（改键名会连带 `_PATH_MODULE_MAP`、
    #      租户库 `role_permissions` 存量值、前端 `canModule('chat')` 全线漂移）。
    "chat": "AI功能（消耗积分）",
    # v296：`tasks` 原先标作「定时任务」是**文案漂移** —— 它管的是 `/api/tasks` + `/api/projects`
    #   （任务看板 / 项目），与「定时任务」页（前端 `CronJobs.vue` ← `/api/cron`）是两回事。
    #   拆出 `cron` 后必须把两个名字分开，否则权限页会出现两个「定时任务」，老板勾哪个全凭猜。
    "tasks": "任务与项目", "cron": "定时任务", "bid": "招投标雷达",
    # v380：进销存（老板自研新能力）。名字必须与侧栏页面名「进销存」逐字一致，
    #   否则老板在权限页找不到「勾哪个能开出这一页」（与 v347 同一条纪律）。
    "inventory": "进销存",
    # v469：资金管理。🔴 名字必须与侧栏一级项名「资金管理」（`Shell.vue::NAV`）**逐字一致** ——
    #   权限页那一行（`permView.js`）与 403 文案都取这里；对不上就等于把用户
    #   指到一个权限页上不存在的开关上（v347 的原始病灶）。
    "funds": "资金管理",
}


# v328 批次 ④：**模块 → 它真正影响哪些页面**（消灭"勾了不知道会怎样"）。
#
# 由来：权限页原先只说「功能模块：登进来后能用哪些功能」，但**多数页面入口走角色门槛、
# 不走模块**（⚠️ v333 起举例要按现状读：`/rebate` 已归 `sales`，但 `/loss`（货损计算工作流）
# 与 `/archive`（容器）仍是 `module: null`）
# ⇒ 老板给某角色勾「销售管理」，侧栏纹丝不动，只放开了一批接口。勾与不勾的差别
# **在界面上看不出来** ⇒ 界面在许诺一件兑现不了的事（v328 §1.3-2）。
#
# 两类影响必须分开说，混在一起又是一句空话：
#   `entries` = **勾了才会出现/消失的页面入口**（这些页在 `pages.js` 里挂了 `module`）；
#   `feeds`   = **页面入口不受它管，但页面里的数据要靠它才读得到**（勾了才不空/不 403）。
# 两者都空 = 勾了在**新前端**看不到任何变化（多为旧版后台或纯接口在用）。
#
# 🔴 唯一源纪律：本表的 `entries` 必须与 `constants/pages.js` 的 `module` 字段**逐项一致**，
#    由护栏 `.workbuddy/tools/role-registry-consistency-check.py` 比对（v328 加的 §5 段）；
#    `feeds` 由接口映射反查人工核定，改页面取数时**必须回来改这里**。
MODULE_IMPACT = {
    "dashboard": {"entries": ["经营趋势"], "feeds": []},
    # v347（2026-09-30）：「预报订货管理」**已移出本项** —— `/forecast` 改挂新窄模块
    #   （v390 起该页改名「预报订单管理」，下同）
    #   `forecast`（见本文件 `_ALL_MODULES` 上方 v347 段）。动机：库管持 `data`
    #   （本职是管商品/客户档案）却因此看见「预报订货管理」，而本租户一旦改过他的权限，
    #   `/forecast` 就让位 ⇒ 又一处「勾了 A 却开了 B」。
    # 🔴 v341 补正：「档案管理」由 feeds **升为 entries**。v341 把 `/archive` 容器从
    #   `moduleAny` 改成**单值 `module: 'data'`**（与权限页「档案管理」开关同源），
    #   而本项当时只改了 `pages.js`、没同步这里 ⇒ 护栏「说明不许漂移」那条一直红着
    #   （表=['品牌档案','商品档案','预报订货管理'] vs pages.js 多一个『档案管理』）。v347 一并补齐。
    # 🔴 v390（2026-10-07）**第三次**同族漏同步：v387（批次 1.2）给档案管理加了第 7 个页签
    #   `/archive/suppliers`（供应商档案，`module: 'data'`），`pages.js` 改了、**这里没改**
    #   ⇒ 护栏「MODULE_IMPACT 的入口页与 pages.js 逐项一致」自 v387 起一直红着（本轮实测到）。
    #   ⚠️ 病根不是"忘了"而是**没有接线**：`pages.js` 加一个 `module` 挂载点时，
    #      本表**不会**有任何提示。v341 → v347 → v387 → v390 已经重复四次。
    #      ⇒ 纪律：动 `pages.js` 任何一行的 `module` 字段，收尾必跑
    #      `python3 .workbuddy/tools/role-registry-consistency-check.py`（G 段就是这条）。
    "data":      {"entries": ["档案管理", "品牌档案", "商品档案", "供应商档案"], "feeds": ["舟谱单据导入"]},
    # v347：从 `data` 拆出的**报单主链** —— `/api/forecast/*`（**不含** `-submissions`：
    #   报单提交那条链仍归 `data`，小程序在用；也**不含** `-audit`：v332 已单独拆出）。
    #   入口 = 「预报订单管理」；页内的「审核 / 定稿」「厂家返利」另需 `forecast-audit`
    #   （见本表末项，故这里 `feeds` 为空）。⚠️ v390：页面名由「预报订货管理」统一而来，
    #   本 `entries` 必须与 `pages.js::PAGE_RULES['/forecast'].title` **逐字一致**（护栏 G 段锁）。
    "forecast":  {"entries": ["预报订单管理"], "feeds": []},
    # v333（2026-09-30）：「目标与返利」由 feeds **升为 entries**。
    #   前端 `pages.js` 给 `/rebate` 补上了 `module: 'sales'`（此前是 `module: null`，
    #   只看角色名单），于是这个页面的**入口**改由 `sales` 裁决 ⇒ 勾/不勾会让它出现或消失。
    #   🔴 补它的动机：权限页上**没有任何一个框**能控制「目标与返利」（`module: null` ⇒
    #      该页在权限页里根本不出现），而它的页内数据（含「达成填报」页签）全走 `/api/rebate-*`
    #      ⇒ 归 `sales`。老板原话：「角色权限界面怎么没有『预报订单管理和返利与目标』的权限配置框」。
    #   ⚠️ 这是本表**第一次**有 sales 的 entries —— 上面那段"多数页面入口走角色门槛、不走模块
    #      （`/rebate`、`/archive`、`/loss` 都是 `module: null`）"的举例因此要按现状读：
    #      `/rebate` 已归模块，`/loss`（货损计算工作流）与 `/archive`（容器）仍是 `module: null`。
    # v349 实测订正：`feeds` 里的「货损核算」**已清空**。原登记（v332）理由是「货损核算页内
    #   金额/返利口径要读 sales 域接口」，但 v335 改版后该页数据 **100% 来自
    #   `/api/loss/accounting/*`**（bootstrap/trend/summary/detail/health/config/manual/
    #   subjects/roles，全部归 `loss`）；反向也查过：`Rebate.vue` 只调 `rebateApi.*`，
    #   **不碰** `/api/loss/accounting/*` ⇒ 两边都不依赖 sales。留着会误导后来人
    #   以为「关 sales 会打空货损核算」（`feeds` 当前界面不显示，但它是**人工核定的口径**）。
    "sales":     {"entries": ["目标与返利"], "feeds": []},
    # v332：`/loss-accounting`（货损核算）与 `/archive/warehouses`（仓库档案）挂上
    #   `module: 'stock'` ⇒ 两者从 feeds **升为 entries**（勾 stock 才出现入口）。
    # v332b（2026-09-30）：`/loss`（货损计算工作流）与 `/data-fill`（库存效期补录）也挂上
    #   `module: 'stock'` ⇒ 四条全部升为 entries、feeds 清空。
    #   🔴 为什么这次敢挂（上一轮 v332 刻意没挂它们）：老板已拍板给 **主管 / 会计** 开 `stock`，
    #      于是逐角色核过一遍 —— `BIZ_ROLES` 里 5 类人现在**全都有 `stock`**
    #      （admin/boss 持 `"*"`；sales/guide/driver 本来就有；supervisor/accountant 本批补上）
    #      ⇒ 挂上它**对谁都不隐藏**，只是把"入口由谁裁决"从角色轴换成模块轴。
    #      这恰好修掉它们此前的病灶：会计/主管**看得见入口、点进去 403**（假入口）。
    #   ⚠️ 副作用（v332b 时有意为之，v349 已按老板拍板消除）：老板取消某角色的「仓库管理」，
    #      这四个入口会**一起消失** —— 「货损核算」已在 v349 移出本项，故只剩 3 个。
    # v349：「货损核算」**已从本项移出** —— `/loss-accounting` 改挂新窄模块 `loss`。
    #   移出前它是 4 个入口共用一个开关（想关货损核算必须连关 货损计算工作流/
    #   库存效期补录/仓库档案）；现在单独一个开关，副作用（连带 3 页）消失。
    # v469 补正（同族漏同步第 5 次）：v465e 给仓配管理 P1 的 9 页挂了 `module: 'stock'`
    #   （`/wh/inbound`、`/wh/outbound`、`/wh/other-in`、`/wh/other-out`、`/wh/stocktake`、
    #    `/wh/strategy`、`/wh/stock-alert`、`/wh/vehicle-stock`、`/wh/expiry-report`），
    #   `pages.js` 改了、**这里没改** ⇒ 护栏 G 段自 v465e 起一直红着（v341/v347/v387/v390 同族）。
    #   ⇒ 纪律不变：动 `pages.js` 任何一行的 `module`，收尾必跑护栏。
    "stock":     {"entries": ["仓库档案", "入库单", "其它入库单", "其它出库单", "出入库策略", "出库单", "库存效期补录", "库存预警", "效期预警表", "盘点单", "货损计算工作流", "车辆库存查询"], "feeds": []},
    # v349：新增窄模块。接口边界是**干净的** —— `routers/loss_accounting.py` 的
    #   `APIRouter(prefix="/api/loss/accounting")` 与 `routers/loss_workflow.py` 的
    #   `prefix="/api/loss"` **完全分离**，所以 `/api/loss/accounting` 归 `loss`、
    #   `/api/loss` 仍归 `stock`，两者互不牵连（前提：前者排在 `_PATH_MODULE_MAP` 更前面）。
    #   调用方也只有一个：`LossAccounting.vue`（页内 `LossDashboard.vue` 组件也只被它引用）
    #   ⇒ 拆模块**不会误伤首页或其它页**（已逐页 grep 复核）。
    "loss":      {"entries": ["货损核算"], "feeds": []},
    "payroll":   {"entries": ["算工资"], "feeds": []},
    "cron":      {"entries": ["定时任务"], "feeds": []},
    "bid":       {"entries": ["招投标雷达"], "feeds": []},
    # v380：进销存 —— 新前端页面「进销存」挂 `module: 'inventory'`（见 pages.js），
    #   入口随勾选出现/消失，属 `entries`（与 v333 给 `/rebate` 补 module 同一形态）。
    "inventory": {"entries": ["进销存"], "feeds": []},
    # v469：资金管理 —— 28 页（`/funds/*`）全部挂 `module: 'funds'` ⇒ 勾/不勾会让
    #   整个「资金管理」侧栏区出现或消失（`Shell.vue::resolveNavItem`：一列内一条不可见即收窄，
    #   全部收窄 ⇒ 整区隐藏）。⚠️ 本表 `entries` 必须与 `pages.js` 逐项一致（护栏 G 段锁）。
    "funds":     {"entries": ["收款单", "客户费用单", "预收款单", "核销单", "销货结算单", "退货结算单", "其他应收单", "客户对账单", "付款单", "供应商费用单", "预付款单", "采购结算单", "供应商对账明细", "供应商对账单", "内部费用单", "内部收入单", "资金调拨单", "资金余额表", "资金流水账", "银行流水对账", "员工欠款", "库存成本查询", "库存成本汇总", "入库核算单", "出库核算单", "数量成本价", "成本调价单", "成本异常调整"], "feeds": []},
    "chat":      {"entries": ["产出与用量", "AI 团队"], "feeds": ["AI 引擎"]},
    # 以下在**新前端**没有对应页面（多为旧版后台 / 纯接口在用）—— 保留可勾，但标注清楚。
    "accounts":  {"entries": [], "feeds": []},
    "reports":   {"entries": [], "feeds": []},
    # v332：`/archive/employees` 挂 `module: 'hr'`、`/archive/customers` 挂 `module: 'crm'`
    #   ⇒ 这两个页签的**入口**改由模块裁决（此前只受角色门槛管 ⇒ 会计/主管看得见、点进去 403）。
    "hr":        {"entries": ["员工档案"], "feeds": []},
    "crm":       {"entries": ["客户档案"], "feeds": []},
    "buying":    {"entries": [], "feeds": []},
    "projects":  {"entries": [], "feeds": []},
    "goals":     {"entries": [], "feeds": []},
    "tasks":     {"entries": [], "feeds": []},
    # v330+1：通知收件箱。🔴 它**没有页面入口**（铃铛在全局 Shell 上、
    #   小程序是 `pages/messages`），所以 entries/feeds 都空——这不等于"勾了没变化"：
    #   勾了才读得到通知数据（否则铃铛 403 / 小程序提示"读取通知失败"）。
    "messages":  {"entries": [], "feeds": []},
    # v332：从 `stock` 拆出的**预报审核 / 定稿 / 采纳 / 厂家返利视图**（拆法见 `_ALL_MODULES` 上方）。
    #   🔴 它是对 `/forecast` 那一页的**补充能力**，没有独立入口 ⇒ `entries` 为空；
    #      但 `feeds` 必须写明「预报订单管理」（v390 前的名字是「预报订货管理」）：不勾它，
    #      那一页的「审核/定稿」与「厂家返利」
    #      会恒空或 403，而**入口照样在**（页面可见性走 `forecast` ＋ `FORECAST_SUMMARY_ROLES`；
    #      v347 前那句写的是 `data`，模块拆分后已订正）。
    #      —— 正是 v328 说的「勾了/不勾在界面上看不出差别」的典型，必须写清楚。
    "forecast-audit": {"entries": [], "feeds": ["预报订单管理"]},
}

# v312（2026-09-28）：**手机端（小程序）真实在用**的权限模块。
#
# 🔴 这是「设置 › 权限」页里那一列只读标记「手机端」的唯一来源；**不参与任何裁决**
#    （裁决仍是 `_check_perm` 按模块判，与端无关）。
#
# 判据 = **小程序代码真的调用了该模块下的接口**，不是"我们觉得它应该能"。
#   实测（`forecast-order-miniprogram/miniprogram/**` 全量扫 `/api/` 字面量）：
#     · `/api/forecast-submissions/*`（报单：提交/查询/撤回/门店/期次/汇总）
#     · `/api/products`、`/api/products/fill-facets`、`/api/products/fill-search`
#     · `/api/product-targets/avg-target`
#   以上在 `server.py::_PATH_MODULE_MAP` 里**全部归 `data`**；
#   `/api/auth/*` 与 `/api/track` 不走模块判定（豁免）。
#   ⇒ 目前**只有 `data`**。
#
# 🔴 为什么这个常量必须存在、而且只有一个值：它挡住一类必然发生的误判 ——
#   老板看到"库存"也能勾，会以为勾了业务员就能在手机上查库存。**小程序没有那个页面**，
#   勾了不生效 ⇒ 又一个"勾了也没用"的假配置。所以这里只做**告知**（界面上打一个只读的
#   「手机端」标记 + 一句说明），不做成勾选框。
#   ⚠️ 日后小程序真做了新模块（要改小程序代码 + 重新提审），**必须回来加这一项** ——
#      它的"漏更新"后果是界面口径变旧（用户少看到一个标记），不会造成故障。
MINI_MODULES = ("data", "messages")

# ---- 租户级权限表（2026-09-19 P0：让「客户会计能算工资」成为可能）------------------------
# 🔴 背景：`role_permissions` 本来就是**每租户一份** —— v110 迁移已把主库那份灌进各租户库、
#    并在每个租户库建好了表（`erp_db.py` 的「v110: role_permissions 主库 → 租户库 迁移」，
#    注释里明写「收敛方向=以租户库为准」）。但这条链路只做了一半：
#      ① `/api/role-permissions` 仍挂在 `server._TENANT_MASTER_PREFIXES` ⇒ **写进主库**；
#      ② 读端是 `ROLE_PERMS` —— **进程级全局**，import 期在「无租户上下文」下装载
#         （`get_db()` 的 ContextVar 为 None 时落主库）⇒ **全平台一份**。
#    2026-09-19 实测判据：同一令牌带 `X-Tenant-Id: 1 / 9 / 10` 打 `GET /api/role-permissions`，
#    三次返回**逐字相同**；而 `tenant_1.db` 里的自定义角色 `库管` 在返回中根本不存在
#    （既读不到、也改不了）。⇒「给客户开 = 自己一起开」。**这是能力缺失，不是泄漏。**
#
# 现在：权限表按租户分叉。核心不变量 —— **权限必须由「本请求所属租户」的那份表裁决**。
#
# 🔴 最容易搞错的一点：RBAC 中间件是**最外层**（先于 auth / tenant 中间件执行，见 server.py
#    里那条 G2 注释 —— 它连非法 tenant id 都要先于 401 判掉），所以它调 `_check_perm` 时
#    `db.get_tenant_context()` **还没有值**。故 `_check_perm` 支持显式 `tenant_id=`，
#    中间件必须自己解析租户并传进来；否则会拿「默认权限」放行一个已被本租户撤销的模块
#    —— 那就是**撤销失效（越权）**，比没有这个功能更糟。
#
# 缓存按租户分键，值 = `{**_DEFAULT_PERMS, **本租户自定义}`（按角色整表覆盖，语义与旧
# `_load_perms` 一致）⇒ 某角色没被本租户配过时自动回落内置默认，不会因为「租户只配了
# 3 个角色」就让其余 5 个变成「每个模块都 403 的僵尸账号」。
_PERMS_CACHE = {}                 # {tenant_key(int): {role: perms}}；键 0 = 无租户上下文
_PERMS_CACHE_LOCK = threading.RLock()
_NO_TENANT = 0


def _tenant_key(tid):
    """把租户 id 收敛成缓存键。非法 / 空 / 非正 → 0（= 无租户上下文）。"""
    try:
        v = int(tid)
        return v if v > 0 else _NO_TENANT
    except (TypeError, ValueError):
        return _NO_TENANT


def current_tenant_key():
    """当前**请求**的租户键（取自 `db.connection` 的 ContextVar）。

    ⚠️ 只对「tenant 中间件之内」的代码有效。RBAC 中间件在最外层 ⇒ 必须显式传 tenant_id。
    """
    try:
        return _tenant_key(db.get_tenant_context())
    except Exception:
        return _NO_TENANT


def effective_tenant_key(user=None):
    """尽力解析「这次该按哪个租户裁决」：先请求上下文，再退到该用户的首个租户。

    只在上下文无值时才去查用户归属（登录接口、后台脚本、RBAC 最外层）；那是**只读**的
    membership 查询，不设上下文、不会建库。
    """
    k = current_tenant_key()
    if k:
        return k
    if user:
        try:
            ts = db.get_user_tenants(user["id"])
            if ts:
                return _tenant_key(ts[0])
        except Exception:
            logging.getLogger("hergent").debug("resolve tenant for perms failed", exc_info=True)
    return _NO_TENANT


def _read_custom_perms(tid):
    """读某租户的自定义角色权限。任何失败都回落空 dict（= 全部用内置默认）。

    Fail-safe 方向刻意选「宽」：读不到租户配置时退回 `_DEFAULT_PERMS`，而不是「一个模块
    都不给」—— 后者会把老板连同他的权限页一起锁在门外，而且**无法自救**。
    """
    try:
        return db.get_all_role_permissions(tenant_id=tid) or {}
    except Exception as e:
        logging.getLogger("hergent").warning(
            "Failed to load custom permissions (tenant=%s): %s", tid, e)
        return {}


def perms_for(tid=None):
    """取某租户的有效权限表（带缓存）。`tid=None` → 当前请求的租户。

    有效权限 = 内置默认 ⊕ 本租户自定义（按角色整表覆盖）。
    """
    key = current_tenant_key() if tid is None else _tenant_key(tid)
    with _PERMS_CACHE_LOCK:
        hit = _PERMS_CACHE.get(key)
    if hit is not None:
        return hit
    merged = {**_DEFAULT_PERMS, **_read_custom_perms(key or None)}
    with _PERMS_CACHE_LOCK:
        _PERMS_CACHE[key] = merged
    return merged


def perms_for_effective(user=None):
    """`perms_for` 的「自动挑租户」版本 —— 供登录接口这类没有传参习惯的调用点使用。"""
    return perms_for(effective_tenant_key(user))


def reload_perms(tid=None):
    """让**某租户**的权限缓存失效（保存角色权限后调用）。`tid=None` → 当前请求的租户。

    只失效本租户 ⇒ 其它租户缓存不受影响。旧实现是全局单值，任何一次保存都会把全局换成
    「保存者所在租户」的那份 —— 那正是串味的根源。
    """
    key = current_tenant_key() if tid is None else _tenant_key(tid)
    with _PERMS_CACHE_LOCK:
        _PERMS_CACHE.pop(key, None)


# ---- 权限联动：版本号 + 「真实改过」的角色（v296，2026-09-27）--------------------------
# 🔴 要解决的缺陷（用户原话：「权限发生变更时，该角色对应的 UI 元素应同步动态调整」）：
#    老板在「设置 › 权限」里改完保存，**他自己这台机器**上菜单会立刻变（保存后前端强制
#    重拉一次）；但**别的会话 / 别的设备 / 已经开着的标签页**仍旧按旧权限显示菜单，
#    直到那个人重新登录。用户看到的就是「权限改了没生效」——一次假承诺。
#    根因：前端只知道自己那份缓存，**无从判断服务端那份有没有变过**。
#
# 解法（两件只读派生品，不落库、不新增写操作）：
#   · `perms_rev(tid)`    —— 本租户自定义权限表的**内容指纹**。内容不变则版本不变，
#                             前端拿它比对「变没变」，命中就不重拉（无谓请求为零）。
#   · `custom_roles(tid)` —— 本租户**真实改过**的角色名。决定「内置 `roles` 门槛是否让位」。
#
# 🔴 为什么版本号用「内容指纹」而不是 `updated_at` 之类的时间戳：
#    时间戳会因为「保存了一次但内容没变」而变化 ⇒ 前端每次比对都不同、每次都要重拉整份
#    权限表，把「每 60 秒一个几十字节的比对」放大成「每 60 秒一次全量拉取」。
#    指纹只认内容，且同一份内容在任何时刻算出同一个值（可断言、可缓存）。

def _canon_perms(v):
    """把任意形态的权限值规范化成**可比较、可序列化**的形状（模块名升序去重 list）。

    两种合法形态都收敛到同一形状（见 `_DEFAULT_PERMS` 注释）：
      · legacy list：`["stock", "data"]`（= 这些模块的全动作）
      · 新版 dict  ：`{"stock": ["read", "create"]}`
    ⇒ 两者只要**模块集合**相同就算同一份配置（本系统按模块粒度裁决 UI 入口，
      CRUD 动作粒度不影响任何入口显隐）。
    """
    if isinstance(v, dict):
        return sorted({str(k) for k in v.keys()})
    if isinstance(v, (list, tuple, set)):
        return sorted({str(x) for x in v})
    return []


def perms_rev(tid=None):
    """本租户自定义权限表的**版本号**（内容指纹，12 位十六进制）。`tid=None` → 当前请求租户。

    空表（从未配置过 / 读不到）⇒ 固定常量（空指纹），不会随时间变化。
    """
    key = current_tenant_key() if tid is None else _tenant_key(tid)
    custom = _read_custom_perms(key or None)
    canon = {str(r): _canon_perms(p) for r, p in (custom or {}).items()}
    blob = json.dumps(canon, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha1(blob.encode("utf-8")).hexdigest()[:12]


def custom_roles(tid=None):
    """本租户**真实改过**权限的角色名（升序）。`tid=None` → 当前请求租户。

    🔴 判据是「**内容 ≠ 内置默认**」，**不是**「表里有这一行」。这一字之差决定功能成败：
       前端「保存权限」是**按整张矩阵逐角色 POST** 的（`Settings.vue::savePerms` 遍历
       所有角色），所以老板只要点过一次「保存权限」，**每个角色都会在租户库里留下一行**
       （值与内置默认逐字相同）。若按「有行」判，`roles` 轴会对所有正常租户整体失效 ——
       等于把 v291 的「按角色收窄入口」悄悄拆掉，而且**不报任何错**。
       按内容判才等价于「老板真的动过这个角色」。

    🔴 租户自定义角色（如 `库管`，不在 `_DEFAULT_PERMS` 里）只要有非空模块即视为"改过"
       —— 它本来就是客户自己配的。这类角色在 `roles.js::roleIn()` 里走"未知角色放行"，
       本函数对它们不产生额外影响。
    """
    key = current_tenant_key() if tid is None else _tenant_key(tid)
    custom = _read_custom_perms(key or None) or {}
    out = []
    for role, perms in custom.items():
        if _canon_perms(perms) != _canon_perms(_DEFAULT_PERMS.get(role)):
            out.append(str(role))
    return sorted(out)


# ---- 角色白名单（2026-09-19）--------------------------------------------------------
# 唯一来源 = 上面那份 `_DEFAULT_PERMS`（+ 租户自定义角色）。**不另抄一份角色名表** ——
# 再抄一份就是下一个漂移源：2026-09-19 刚修完「前端四处各抄一份、四处都漏条目」那一轮
# （员工档案漏 supervisor → 开不出主管账号；Forecast 用了后端不存在的角色名 → 权限永不命中）。
#
# 为什么必须有这道校验：`PUT /api/users/{uid}/role`（server.py）与开账号 API
# （`POST /api/forecast-submissions/staff-accounts` → `erp_db.staff_account_create`）
# 此前**只校验「非空」**，外部字符串原样写进 `users.role`；而前端角色下拉里含
# `boss`（几乎全开）与 `admin`（`_DEFAULT_PERMS['admin'] = ['*']`）
# ⇒ 任何 admin/boss 都能一键造出新的全权限账号（提权面）。
# 前端下拉是**发现性**（帮人选对），不是安全边界 —— 边界必须落在服务端。
#
# 为什么取「有效权限表」而不是只用 _DEFAULT_PERMS：`_check_perm` 查的就是它
# ⇒ 写不进权限表的角色等于**「每个模块都 403 的僵尸账号」**（能登录、什么都打不开）。
# 取并集是为了兼容「**本租户**自定义角色」（老板在权限页显式配过的那种，派发它是合法用途）。
# 🔴 2026-09-19：这里也必须按租户取 —— 否则 tenant_A 能派发 tenant_B 的自定义角色，
#    而那个角色在 A 里没有任何权限（僵尸账号的另一种造法）。

def known_roles(tid=None):
    """合法角色集合：内置 8 个 + **该租户**已配置的自定义角色。"""
    return set(_DEFAULT_PERMS.keys()) | set(perms_for(tid).keys())


def normalize_role(role, default=None):
    """把外来角色字符串收敛到白名单。

    合法 → 返回去空白后的原值；非法/空 → 返回 `default`（`default=None` 时由调用方自行拒绝）。
    调用方一律用它来兜住「用户/接口传进来的角色」，别直接信 body 里的 role。
    """
    r = str(role or "").strip()
    return r if r in known_roles() else default


def role_reject_detail(role):
    """拒绝非法角色时给用户看的说明（列出可选角色）。"""
    return "角色不合法：%s。可选角色：%s" % (role, "、".join(_DEFAULT_PERMS.keys()))


# v328（2026-09-29）：**角色名校验** —— 堵住「造角色走后门」。
#
# 事故形态（v328 审计发现）：`save_role_perms` 此前只判「非空」，**任意字符串都能落库**
# ⇒ 一个拼错的角色名（"管理員" / "boss " / "admin;"）会**凭空新建一行**权限配置：
#   · 该行永远不被任何账号命中（没有人的 role 叫这个名字）⇒ 静默无效配置；
#   · 更糟的是它会进 `known_roles()` ⇒ 摇身变成"合法角色"，员工档案里**能派发**
#     ⇒ 派给谁，谁就"没有任何模块权限"（`_check_perm` 找不到匹配行 ⇒ 全员 403）。
# ⇒ 这不只是"少个校验"，而是**绕过了界面**造角色（界面上根本没有新建角色的入口）。
#
# 判据两条，缺一不可：
#   ① 内置角色（`_DEFAULT_PERMS` 的键）恒合法 —— 产品自带，界面上就在那儿；
#   ② 自定义角色：先过命名规则，且 `allow_new=False` 时还得**已存在于本租户**
#      （存在 = 之前经「新建角色」正门建出来的）。
# 🔴 ② 为什么要判"本租户"：`known_roles()` 不传 tid 时读**进程级全局**，会把别的
#    租户的自定义角色也算合法 ⇒ 跨租户串味（A 客户能往 B 客户的角色名上写权限）。
# 🔴 说明文案面向**老板**（非技术用户）：说"怎么做"而不是"哪个字段不合法"。
_ROLE_NAME_MAX = 16
# 用黑名单而不是正则：避免 Unicode 字符类在源码里的转义歧义，且报错能直接列出来。
_ROLE_NAME_BAD_CHARS = set(" \t\r\n/\\<>{}[]'\"&,;:=*?|`~$%^#@!")


def validate_role_name(role, tid=None, allow_new=False):
    """校验角色名。返回 `(是否合法, 给老板看的中文说明)`；合法时说明为空串。

    `allow_new=True` 用于「新建角色」专用端点（v328 批次 ⑥）；
    普通保存权限的端点一律 `False` —— 只能改**已经存在**的角色。
    """
    r = str(role or "").strip()
    if not r:
        return False, "角色名不能为空"
    if r in _DEFAULT_PERMS:
        return True, ""
    if len(r) > _ROLE_NAME_MAX:
        return False, "角色名最多 %d 个字，当前 %d 个" % (_ROLE_NAME_MAX, len(r))
    bad = [c for c in r if c in _ROLE_NAME_BAD_CHARS]
    if bad:
        return False, "角色名不能含空格或 / \\ < > 引号 等特殊符号（当前含：%s）" % \
            " ".join(sorted(set(bad)))
    if not allow_new:
        try:
            existing = db.get_all_role_permissions(tenant_id=tid)
        except Exception:
            existing = {}
        if r not in existing:
            return False, "还没有「%s」这个角色。请先在权限页新建角色，再给它配权限。" % r
    return True, ""


# v307：登录范围的**唯一合法值集**。顺序即语义：`both` 放最后做兜底。
LOGIN_SCOPES = ("mini", "web", "both")
DEFAULT_LOGIN_SCOPE = "both"

# v310：某角色的**默认**登录范围 —— 建账号时调用方没显式指定就用它。
# 🔴 这是「角色 → 默认端」的**唯一源**：前端 `roles.js::ROLE_END` 只是它的镜像
#    （由护栏 `role-registry-consistency-check.py` 逐项比对，两边不许各写一份 ——
#     本项目三次栽在"同一规则抄成两份"）。业务依据与前端那份注释同源：小程序的
#    核心能力是**报单**（归后端 `data` 模块权限），故"一线跑店的人"默认只开小程序，
#    坐办公室/管账的默认只开网页端。
# ⚠️ 未登记的角色（含客户的自定义角色）一律 `both` —— 宁可放宽也别把人锁在门外
#    （猜错 = 某客户的人登不进来，而唯一能改的人可能也被挡着）。
ROLE_LOGIN_SCOPE = {
    "staff": "mini",
    "distributor": "mini",
    "sales": "mini",       # v310：业务员收紧为「默认仅小程序」（与分销商同口径）
    "supervisor": "both",  # 主管要在电脑上看汇总、审报单 ⇒ 两端
    "boss": "both",
    "admin": "both",
    "guide": "mini",       # v333：导购收紧为「默认仅小程序」（门店报单要用小程序；原值 web）
    "driver": "web",
    "accountant": "web",
}


# v312（2026-09-28）：**租户可覆盖**的角色级登录端。
#
# 🔴 需求原话（老板）：「在设置中为角色配置权限后，编辑员工并为员工分配该角色时，应自动
#   继承对应权限。例如，若给业务员角色仅配置了小程序权限，则该员工只有小程序权限。」
#
# 现状核对（先分清"已有"与"缺的"，别把已经跑通的再实现一遍）：
#   · **功能模块权限**这条**早就联动了** —— 员工没有自己的模块权限，全部经
#     `users.role` → 本租户 `role_permissions[role]` → `_check_perm` 继承。
#     老板要的"配置角色 ⇒ 分给员工 ⇒ 自动继承"就是现行架构，**无需改造**。
#   · **登录端**这条**没联动** —— v310 把「角色 → 默认登录范围」收敛成本文件的
#     `ROLE_LOGIN_SCOPE`，但它是**代码常量**：老板在「设置 › 权限」里看不到、也改不了，
#     调一次要改代码 + 发版。而不同经销商的岗位分工天然不同（有的业务员要上电脑看提货，
#     有的不要）⇒ 必须可配。**本段就是补这一条。**
#
# 做法与 `_DEFAULT_PERMS` ⊕ 租户 `role_permissions` **完全同构**（本项目既有范式）：
#   · 内置默认 = 由 `ROLE_LOGIN_SCOPE` 派生（= 现网行为，**逐字不变**）；
#   · 租户覆盖 = 租户库新表 `role_end(role_name, allow_web, allow_mini)`；
#   · 没配过 ⇒ 回落内置默认（**绝不**变成"一个端都不许"）。
#
# 🔴 两条硬约束，成因都一样 —— **别把人锁在门外**：
#   ① **两端不得同时关闭**。那种角色建不出能登录的账号；而唯一有权改回来的人，
#      可能正是被锁住的那个。写接口拒 400；读接口也回落内置默认（双保险，
#      防历史脏数据/别的写入路径绕过）。
#   ② `admin` / `boss` 的**电脑端不可关** —— 关掉等于亲手把自己锁在后台之外。
#      与 `PROTECTED_ROLES` / `CRITICAL_MODULES`（设置页那两个"必选不可取消"的模块）同源纪律。
#
# ⚠️ 这条链是「角色政策」，**不是**账号事实：`users.login_scope` 仍是**每账号**一列，
#    建号时取角色政策作默认值，之后可由管理员单独改（v307 的"保留手动开通"）。
#    两层的分工写死在 `role_end_for` 的调用点（`erp_db.staff_account_create`），
#    不要在任何读端把两者混起来判 —— 账号事实永远优先。
ROLE_END_PROTECTED = ("admin", "boss")

_ROLE_END_CACHE = {}                 # {tenant_key(int): {role: {"web":..,"mini":..}}}；键 0 = 无租户上下文
_ROLE_END_CACHE_LOCK = threading.RLock()


def _read_custom_role_end(tid):
    """读某租户的角色端覆盖。任何失败回落空 dict（= 全部用内置默认）。

    Fail-safe 方向刻意选「宽」：读不到 ⇒ 用内置默认，而不是"一个端都不给" ——
    后者会把该角色的人全部关在门外，且唯一能改回来的人可能也进不来。
    """
    try:
        return db.get_all_role_end(tenant_id=tid) or {}
    except Exception as e:
        logging.getLogger("hergent").warning(
            "Failed to load role end overrides (tenant=%s): %s", tid, e)
        return {}


def role_end_map(tid=None):
    """本租户的角色端覆盖表（带缓存）。`tid=None` → 当前请求的租户。"""
    key = current_tenant_key() if tid is None else _tenant_key(tid)
    with _ROLE_END_CACHE_LOCK:
        hit = _ROLE_END_CACHE.get(key)
    if hit is not None:
        return hit
    got = _read_custom_role_end(key or None)
    with _ROLE_END_CACHE_LOCK:
        _ROLE_END_CACHE[key] = got
    return got


def reload_role_end(tid=None):
    """让**某租户**的角色端缓存失效（保存后调用）。只失效本租户。"""
    key = current_tenant_key() if tid is None else _tenant_key(tid)
    with _ROLE_END_CACHE_LOCK:
        _ROLE_END_CACHE.pop(key, None)


def builtin_role_end(role):
    """内置默认端：由 `ROLE_LOGIN_SCOPE` 派生 → `{"web": bool, "mini": bool}`。

    ⚠️ 这是**内置**值，不受租户配置影响；`role_end_for` 才是"实际生效值"。
    界面上的「恢复默认」比对的就是它。
    """
    s = ROLE_LOGIN_SCOPE.get(str(role or "").strip(), DEFAULT_LOGIN_SCOPE)
    return {"web": s in ("web", "both"), "mini": s in ("mini", "both")}


def role_end_for(role, tid=None):
    """该角色**允许**的端（租户覆盖优先，没配过 ⇒ 内置默认）。

    🔴 返回值恒为「至少有一个端为真」：覆盖值两端全关时**回落内置默认**。
       宁可放宽（多给一个端）也不造出"登不进任何地方"的角色 ——
       猜错方向的代价不对称：放宽了老板看得见、改得回；关死了他进不来。
    """
    r = str(role or "").strip()
    ov = role_end_map(tid).get(r)
    if isinstance(ov, dict):
        web, mini = bool(ov.get("web")), bool(ov.get("mini"))
        if web or mini:
            return {"web": web, "mini": mini}
    return builtin_role_end(r)


def role_end_is_custom(role, tid=None):
    """该角色的端是否被**本租户改过**（判据 = 覆盖表里有这一行）。

    ⚠️ 与 `custom_roles` 的判据**故意不同**：那边按"内容 ≠ 内置"判，因为权限是
       一次性整表 POST（每个角色都会留一行同值）。这里保存时**同值即删行**
       （见 `server.save_role_end`），所以"有行" 就等价于"改过"，不会误判。
    """
    return str(role or "").strip() in role_end_map(tid)


def end_to_scope(end):
    """`{"web":bool,"mini":bool}` → `login_scope` 单值（`both` / `mini` / `web`）。"""
    if end.get("web") and end.get("mini"):
        return "both"
    return "mini" if end.get("mini") else "web"


def default_login_scope_for_role(role, tid=None):
    """该角色的默认登录范围（**建账号时**调用方没显式指定就用它）。

    v310：唯一源 = `ROLE_LOGIN_SCOPE`（内置常量）。
    v312：先看**本租户**在「设置 › 权限」为该角色配的端（`role_end_for`）；
          没配过 ⇒ 内置默认（**与 v310 行为逐字相同**，现网零变化）。
    ⚠️ 未登记角色（含客户自定义角色）仍回落 `both`（理由见 `ROLE_LOGIN_SCOPE`）。
    """
    return end_to_scope(role_end_for(role, tid))


def normalize_login_scope(v, default=DEFAULT_LOGIN_SCOPE):
    """把外来的登录范围收敛到白名单（与 `normalize_role` 同款范式）。

    `mini`=仅小程序 / `web`=仅网页端 / `both`=两端（默认）。
    🔴 为什么必须收敛：这一列会被写进主库 `users` 并在登录时参与裁决，
    存进去一个拼错的值（如 `Mini` / `app`）会让该账号**永远登不进来**且界面无从察觉。
    """
    s = str(v or "").strip().lower()
    return s if s in LOGIN_SCOPES else default


def login_scope_of(user):
    """取用户的登录范围（兼容 dict / sqlite3.Row / 缺列的旧行对象）。

    🔴 缺列宽容：补列是启动期做的，若某个进程没跑到（或库是老备份），
    `Row` 里就没有这一列 ⇒ 一律按 `both` 处理（**fail-open**，宁可放行也别把人锁在门外）。
    """
    try:
        v = _user_field(user, "login_scope", "")
    except Exception:
        return DEFAULT_LOGIN_SCOPE
    return normalize_login_scope(v)


def login_scope_allows(scope, client):
    """判据：`scope`（账号允许的端）是否放行 `client`（本次登录的端）。

    单值语义，两端都要判 ⇒ 写在这里，登录端点与任何未来的校验点**共用一份**。
    """
    s = normalize_login_scope(scope)
    c = str(client or "").strip().lower()
    if c not in ("mini", "web"):
        # 🔴 端未知 ⇒ 视为小程序（fail-open），理由见 `client_of_request`。
        c = "mini"
    return s == "both" or s == c


def client_of_request(headers):
    """从请求头判本次登录来自哪一端：`X-Client: mini|web`。

    🔴 **缺头 / 未知值一律视为小程序（fail-open）**，不能设成"必带头"：
      存量小程序客户端不带这个头，且小程序已备案上线、改客户端要重新提审 ⇒
      一旦必带，会**当场切断所有存量小程序登录**。
      网页端一侧由前端统一补头（`src/api/client.js`），随时可发版，故由网页端来"自报家门"。
    """
    try:
        c = str((headers or {}).get("X-Client") or "").strip().lower()
    except Exception:
        return "mini"
    return c if c in ("mini", "web") else "mini"


def login_scope_deny_detail(scope):
    """端被拒时给用户看的话（面向不懂技术的业务员，说清"该去哪儿登"，不提字段名）。"""
    return ("该账号只能在手机小程序登录，请打开微信小程序登录"
            if normalize_login_scope(scope) == "mini"
            else "该账号只能在电脑网页端登录，请使用电脑浏览器打开")


def _user_field(obj, key, default=""):
    """从 dict / sqlite3.Row / 任意 mapping 里安全取字段。

    🔴 为什么需要它：`sqlite3.Row` **没有 `.get()`**，而本仓同一段代码会同时遇到
    dict（`dict(row)` 之后）与裸 Row（`SELECT u.*` 直出）两种形态。只写 `.get`
    会在 Row 上抛 AttributeError，且**只在部分调用路径触发** —— 典型「有的页面报错、
    有的不报」，最难定位。统一走这里，两种形态都安全。
    """
    try:
        v = obj[key]
    except (KeyError, IndexError, TypeError):
        try:
            v = obj.get(key, default)
        except AttributeError:
            return default
    return default if v is None else v


def user_roles(user):
    """用户的**全部**有效角色 = 主角色 + 兼任角色（去重、保序、去空）。

    v266 角色可叠加：`users.role` = **主角色**（单值，所有单值语义仍只看它 ——
    销售单据隔离、小程序角色、档案展示）；`users.roles` = **附加角色**
    （逗号分隔，容错中文逗号/分号/顿号）。只有权限裁决取并集。

    🔴 为什么不做成「role 改名 roles 数组」：全仓有 9 处按单值 role 判断的地方，
    改成数组要么全重写、要么静默失效（`role != 'sales'` 永远为真 = 隔离被关掉
    而无人发现）。这里让附加角色**只能加权限**，把「加权限」与「改语义」彻底分开。
    """
    if not user:
        return []
    out = []
    main = str(_user_field(user, "role") or "").strip()
    if main:
        out.append(main)
    raw = str(_user_field(user, "roles") or "")
    for sep in ("；", ";", "，", "、"):
        raw = raw.replace(sep, ",")
    for r in raw.split(","):
        r = r.strip()
        if r and r not in out:
            out.append(r)
    return out


def _perm_granted(perms, module, action):
    """单份权限表是否授予 module+action。兼容 legacy(list) 与 new(dict) 两种形态。

    （从原 `_check_perm` 抽出，判定语义**逐字保留** —— 这样单角色用户的裁决结果不变。）
    """
    if not perms:
        return False
    # Admin wildcard（dict 时判 key，list 时判元素）
    if "*" in perms:
        return True
    # Legacy format: list of module names — grants all actions
    if isinstance(perms, list):
        return module in perms
    # New format: dict {module: [action_list]}
    if isinstance(perms, dict):
        mod_perms = perms.get(module, [])
        return "*" in mod_perms or action in mod_perms
    return False


def user_modules(user, table=None):
    """该用户**全部角色**的模块并集（下发前端，决定侧栏/命令面板显示什么）。

    并集方向取「宽」：多角色存在的意义就是「能干的活变多」，任一角色授予即视为有。
    admin 的 `["*"]` 原样保留 —— 前端 `canModule` 已按 `includes('*')` 判通配。
    """
    t = perms_for_effective(user) if table is None else table
    out = []
    for r in user_roles(user):
        v = t.get(r)
        if not v:
            continue
        if isinstance(v, dict):
            names = ["*"] if "*" in v else list(v.keys())
        elif isinstance(v, list):
            names = list(v)
        else:
            continue
        for m in names:
            if m not in out:
                out.append(m)
    return out


# ---- v334（2026-09-30）：细粒度权限「模块 × 动作」的下发与形态收敛 -------------------------
# 背景：权限配置从「只勾模块」升级为「勾到动作」（对标舟谱「查看 / 编辑 / 导出 / 导入」那一排勾选框）。
# 🔴 本批**只启用后端早已具备的能力，不新造机制**：`_perm_granted`（core.py:1334）本来就支持
#    `{模块: [动作]}`；`_PATH_MODULE_MAP` + 中间件的 HTTP 方法 → 动作推导也早就在跑。
#    此前之所以「看起来没有细粒度」，根因是**所有角色的权限值都是 list** ⇒ 判定短路成
#    `module in perms`，动作参数从未被读过一次（生产两库 16 行实测全是 list）。

def normalize_perms_shape(v):
    """把任意形态的权限值收敛成**新版 dict**（`{模块: [动作]}`），语义**逐条等价**。

    · `list`  ⇒ `{模块: 全部动作}`。旧格式的本意就是「该模块全放行」，故等价。
    · `dict`  ⇒ **原样返回**（已是新格式，绝不改动用户细配过的动作）。
    · 其它    ⇒ `{}`（fail-closed 的**值**，但调用方会因空 dict 而回落默认表）。

    🔴 存在的唯一理由（这是一个真实的数据损坏风险）：
       本仓有**两个写端点写同一行的同一列** ——
         · `POST /api/role-permissions`         收 `list`（旧矩阵界面用）
         · `POST /api/role-permissions/detail`  收 `dict`（新细粒度界面用）
       两者都调 `erp_db.save_role_permissions(role_name, permissions)`（`erp_db.py:2567`，
       整列覆盖）。若不收敛，用户在**新界面**配好细粒度、再回**旧矩阵**点一次保存，
       整行会被拍平成「四动作全开」——**不报任何错**，用户只会觉得「我配的权限自己变回去了」。
       收敛之后，两个端点写进库的**形态一致**（都是 dict），互相覆盖只会覆盖"哪些模块"，
       不会把动作维度抹掉语义。

    ⚠️ 反过来**不**做：`dict` → `list`。那会把动作信息**真的丢掉**。
    """
    if isinstance(v, dict):
        return v
    if isinstance(v, (list, tuple, set)):
        out = {}
        for m in v:
            s = str(m)
            if s == "*":
                # 通配模块：字典形态下用 `{"*": ["*"]}` 表达（`_perm_granted` 判 `"*" in perms`）
                out["*"] = ["*"]
            else:
                out[s] = list(_ALL_ACTIONS)
        return out
    return {}


def merge_module_list_into(existing, modules):
    """把「**只有模块名**」的旧格式清单，合并进该角色**已有的**细粒度配置。

    🔴 为什么不能简单地 `list → {模块: 全部动作}` —— 那会**静默丢掉用户配好的动作**：
       本仓有两个写端点写同一行的同一列，而**旧矩阵界面只有模块勾选框、没有动作列**。
       用户在新细粒度界面把「档案管理」配成"只能查看"之后，回旧矩阵点一次保存 ——
       若把 list 直接展开成"全动作"，细配就被**悄悄重置**了，**不报任何错**
       （用户只会觉得"我配的权限自己变回去了"，正是本项目最怕的那类静默失效）。

    合并规则（保证旧界面**永不丢信息**）：
      · 两处都有的模块     ⇒ **沿用 `existing` 的动作**（旧界面无从表达"改成全开"，
                              沿用是唯一不丢信息的解释）
      · 新勾选的模块        ⇒ 给全部动作（旧格式的本意就是"该模块全放行"）
      · `existing` 里被取消的 ⇒ **移除**（这是旧界面**唯一**能表达的意图）
      · 含 `"*"`            ⇒ 整表通配，返回 `{"*": ["*"]}`（admin 类）
    """
    old = normalize_perms_shape(existing) if existing else {}
    keep = {str(m) for m in (modules or [])}
    if "*" in keep:
        return {"*": ["*"]}
    out = {}
    for m in keep:
        if m in old and isinstance(old[m], list):
            out[m] = list(old[m])
        else:
            out[m] = list(_ALL_ACTIONS)
    return out


def perms_action_map(v):
    """把任意形态的权限值折成**规范形** `{模块: set(动作)}`（`*` 展开成全部动作）。

    🔴 为什么需要它（`normalize_perms_shape` 的下游延伸，不是第二份规则）：
       「这份权限**改了什么**」这件事必须在**动作粒度**上算 ——
       `_canon_perms` 只比模块集合（`{"sales": ["read"]}` 与 `{"sales": [全动作]}` 会被判为"相同"），
       用它做审计会把「把销售从能改改成只能看」这种**最该留痕**的变更记成「无变化」。
       ⇒ 本函数是**唯一**把两形态统一成可比结构的实现；
         要判"有没有变"，用 `perms_change_summary`，不要自己比 dict。
    """
    out = {}
    for m, acts in normalize_perms_shape(v).items():
        s = str(m)
        if not isinstance(acts, list):
            continue
        out[s] = set(_ALL_ACTIONS) if "*" in acts else {str(a) for a in acts}
    return out


def perms_change_summary(before, after, limit=6):
    """「改前 → 改后」的**动作级**差异摘要（给审计留痕用，返回可直接读的中文一句话）。

    🔴 与 `_canon_perms` 的差别是本函数的全部意义：`_canon_perms` 只看**模块集合**
       （按本仓裁决粒度，模块决定侧栏入口显隐），而审计要回答的是
       「谁把哪个角色的哪个动作开/关了」—— 那是**动作粒度**。
       ⚠️ 因此**不要**用 `_canon_perms` / `perms_rev` 来判"这次保存有没有真的改东西"。

    超长摘要会截断并显式标出「另 N 项」—— 截断必须**可见**，
    否则审计里会出现"看起来很完整其实被砍过"的记录（本项目最恨的那类假象）。
    """
    b, a = perms_action_map(before), perms_action_map(after)
    added, removed = [], []
    for m in sorted(set(a) | set(b)):
        for act in sorted(a.get(m, set()) - b.get(m, set())):
            added.append("%s.%s" % (m, act))
        for act in sorted(b.get(m, set()) - a.get(m, set())):
            removed.append("%s.%s" % (m, act))
    if not added and not removed:
        return "无变化"

    def fmt(items):
        head = "、".join(items[:limit])
        rest = len(items) - limit
        return head + ("，另 %d 项" % rest if rest > 0 else "")

    parts = []
    if added:
        parts.append("新增 %d 项（%s）" % (len(added), fmt(added)))
    if removed:
        parts.append("取消 %d 项（%s）" % (len(removed), fmt(removed)))
    return "；".join(parts)


def user_module_actions(user, table=None):
    """该用户**全部角色**的「模块 → 动作」映射（下发前端，供 `canDo(module, action)` 判定）。

    为什么必须有它（而不是让前端从 `permissions` 数组里猜）：
       前端 `canModule(m)` 现在只知道「有没有这个模块」，签名里没有动作。要做到
       「可见的 UI 与真实权限强绑定」（点得动就一定能成），判据必须与后端 `_check_perm`
       **同构** —— 否则又会造出本项目反复出现的「假入口」：按钮看着能点，点了 403。

    并集方向与 `user_modules` **一致取宽**（任一角色授予即视为有）；多角色并集。
    `admin` 的 `["*"]` ⇒ 收敛成 `{"*": ["read","create","update","delete"]}`
    —— 前端按「模块键 `*` 或动作列表含 `*` 即通配」判定（与 `_perm_granted` 同规则）。

    返回形态：`{模块名: [动作...]}`；通配模块用键 `"*"` 表示。
    """
    t = perms_for_effective(user) if table is None else table
    out = {}

    def _add(mod, actions):
        cur = out.setdefault(mod, [])
        for a in actions:
            if a not in cur:
                cur.append(a)

    for r in user_roles(user):
        norm = normalize_perms_shape(t.get(r))
        for mod, acts in norm.items():
            if not isinstance(acts, list):
                continue
            if "*" in acts:
                _add(mod, list(_ALL_ACTIONS))
            else:
                _add(mod, acts)
    return out


def _check_perm(user, module, action='read', tenant_id=None):
    """Check if user has permission for module+action（**多角色并集**）。

    🔴 `tenant_id`：**RBAC 中间件必须显式传**（它跑在 tenant 中间件之外，上下文里还没有租户）。
    其余调用点（路由内的 `_auth_perm`）留空即可 —— 自动用当前请求的租户；上下文也没有时
    才退到该用户的首个租户。

    v266：裁决对象从「主角色那一份表」改为「**全部角色**的表取并集」，任一角色授予即通过。
    单角色用户的结果与旧实现**完全一致**（旧代码就是同一段判定，已抽成 `_perm_granted`）。

    Supports both legacy format {role: [module_list]} and new format {role: {module: [action_list]}}."""
    if not user:
        return False
    table = perms_for(tenant_id) if tenant_id is not None else perms_for_effective(user)
    return any(_perm_granted(table.get(r, []), module, action) for r in user_roles(user))


def _auth_perm(module):
    def _wrapper(request: Request):
        u = _auth(request)
        if not _check_perm(u, module):
            # v266：报文列出**全部**角色（主 + 兼任），否则兼任角色带来的权限变更
            # 在报错信息里看不出来，用户会以为「我明明有这个角色」。
            raise HTTPException(403, f"权限不足：你的角色'{'、'.join(user_roles(u))}'不能访问'{module}'")
        return u

    return _wrapper


# ---- 套餐能力分层（v266：定价「免费可看可导出，付费买自动化与规模」）--------------------------
# 权威源 = 下面这张表，**唯一**。`tenants.plan` 只存套餐标识，能力由本表派生、**不落库**
# —— 落库就会与代码漂移（改了代码忘了改库 = 客户看到的能力与实际不符，且无从判断谁对）。
# `max_users` 沿用本仓既有约定（`erp_db.register_user_and_tenant`：free=5 / pro=50 / 其他 999），
# 生产实测也一致（tenant 1 = free/5，tenant 10 = pro/50）。
#
# 🔴 一条铁律：**定价分层绝不回退已有功能。** 用户（正是 free 租户）已经在用「手动导出 CSV」，
#    若把 export 从免费版拿掉，上线当天就会看到「导出坏了」，且等于宣称「升级前的功能比升级后多」
#    —— 那是留存杀手。因此各档都给 `view` + `export`，**付费点一律放在增量能力上**：
#      · `bulk_export` 批量/自动化导出（定时导出、全量历史导出）
#      · `api`         API / MCP 拉取（对接客户自己的 ERP、BI）
#      · `max_users`   成员规模
#    这也正是微信小程序后台的做法：免费版**能看能操作**，专业版卖的是**下载与 API 拉取**。
# 🔴 未识别套餐一律回落 `free` —— 方向取**窄**（fail-closed）。宁可少给一次付费能力，
#    也不要因为写错一个字符串就把付费能力白送出去。
#
# ⚠️ 诚实的边界说明：`hergent-admin` 的 CSV 导出是**前端生成**的（`utils/csv.js`），所以
#    `export` 能力在当前形态下只是「**界面门禁**」—— 数据本来就在列表接口的返回里，
#    绕过界面仍可拿到。要构成硬边界，需要在**后端**提供导出端点或对列表接口按能力限量。
#    本表先把「谁该有什么能力」固定成唯一权威源，硬边界随产品侧接入时再补
#    —— 别把界面门禁讲成隔离。
_PLAN_CAPS = {
    "free":       {"view": True, "export": True, "bulk_export": False, "api": False, "max_users": 5},
    "pro":        {"view": True, "export": True, "bulk_export": True,  "api": True,  "max_users": 50},
    "enterprise": {"view": True, "export": True, "bulk_export": True,  "api": True,  "max_users": 999},
}


def plan_caps(plan):
    """套餐标识 → 能力字典（返回副本，调用方改动不影响本表）。未识别回落 free。"""
    return dict(_PLAN_CAPS.get(str(plan or "free").strip().lower(), _PLAN_CAPS["free"]))


def tenant_plan(tid):
    """取某租户的套餐标识（直连**主库**只读，不受租户上下文影响）。取不到回落 `free`。"""
    if not tid:
        return "free"
    try:
        conn = _master_db()
        try:
            row = conn.execute("SELECT plan FROM tenants WHERE id=?", (int(tid),)).fetchone()
            if not row:
                return "free"
            try:
                return (row["plan"] or "free")
            except (TypeError, IndexError, KeyError):
                return (row[0] or "free")
        finally:
            conn.close()
    except Exception:
        logging.getLogger("hergent").debug("tenant_plan lookup failed", exc_info=True)
        return "free"


def user_plan_caps(user, tid=None):
    """该用户所属租户的套餐能力。`tid` 为空时按 `effective_tenant_key` 解析。"""
    t = tid if tid else effective_tenant_key(user)
    return plan_caps(tenant_plan(t))


# ---- 只读租户（v276）------------------------------------------------------------------
# 为什么需要：演示租户（`subdomain='demo'`）与将来「开发版 / 体验版环境」共用**同一套后端**
# 与同一份数据库时，必须有一道**服务端**的写闸门。现有实现的三个问题：
#   ① 前端 `store.demo` 只用来显示「演示模式」标签，**不拦任何写操作**；
#   ② 后端注释与响应文案都写着「（只读）」，但**没有任何强制** —— 文案承诺了不存在的能力；
#   ③ `/api/auth/demo-login` 是**公网匿名入口**（免认证、免 CSRF、无限流），
#      任何人可拿到 demo 租户 boss 的 token。实测 `POST /api/sale-orders` 返回 422
#      「参数校验失败」⇒ 请求**穿过了 RBAC 中间件进了业务层**（否则应是 403）⇒ 补上合法
#      payload 即可真实写入。
# ⇒ 结论：读不能是「前端承诺」，必须是**服务端裁决**。
#
# 🔴 回落方向取**宽**（False）：读不到租户属性时**绝不能**把正常租户锁成只读 ——
#    那会让整租户的写操作集体 403，且用户无法自助恢复（比没有这个功能更糟）。
_READONLY_CACHE = {}          # {tenant_key(int): bool}
_READONLY_LOCK = threading.RLock()


def tenant_is_readonly(tid):
    """该租户是否只读（`tenants.readonly=1`）。取不到回落 `False`。带进程内缓存。"""
    if not tid:
        return False
    key = _tenant_key(tid)
    with _READONLY_LOCK:
        if key in _READONLY_CACHE:
            return _READONLY_CACHE[key]
    val = False
    try:
        conn = _master_db()
        try:
            row = conn.execute("SELECT readonly FROM tenants WHERE id=?", (int(tid),)).fetchone()
            if row:
                try:
                    val = bool(int(row["readonly"] or 0))
                except (TypeError, IndexError, KeyError):
                    try:
                        val = bool(int(row[0] or 0))
                    except (TypeError, ValueError, IndexError):
                        val = False
        finally:
            conn.close()
    except Exception:
        # 列不存在（迁移前）/ 库异常 ⇒ 一律 False。这是「不误锁正常租户」的方向。
        logging.getLogger("hergent").debug("tenant_is_readonly lookup failed", exc_info=True)
        val = False
    with _READONLY_LOCK:
        _READONLY_CACHE[key] = val
    return val


def reload_readonly(tid=None):
    """只读标记变更后失效缓存。`tid=None` 且无租户上下文 ⇒ 全清。"""
    key = current_tenant_key() if tid is None else _tenant_key(tid)
    with _READONLY_LOCK:
        if tid is None and key == _NO_TENANT:
            _READONLY_CACHE.clear()
        else:
            _READONLY_CACHE.pop(key, None)


def user_effective_readonly(user):
    """本次请求按「**生效租户**」判该用户是否只读。

    🔴 租户口径必须与 `_check_perm` **完全一致**（都走 `effective_tenant_key`）——
    否则「不带 `X-Tenant-Id`」就成了绕过只读闸门的方式（attacker 只需漏掉一个请求头）。
    `effective_tenant_key` 在无请求上下文时会退到「该用户的首个租户」，demo 用户只属于
    demo 租户 ⇒ 漏头照样被拦。
    """
    return tenant_is_readonly(effective_tenant_key(user))


# ============================================================
# Global Exception Handler (v75) — unified error envelope (H1b)
# ============================================================
def error_envelope(status_code, message, error_code=None):
    """Unified error envelope for API error responses (H1b).

    Shape: {ok:false, success:false, data:null, error:<msg>, code:<http>[, error_code]}
    - `success` is retained for frontend backward-compat (app.js checks r.success).
    - `ok`/`code` are the canonical unified-envelope fields.
    - `detail`/`message` mirror <msg> so the hergent-cn-v2 frontend api() (which
      reads `data.detail || data.message`) surfaces the real message instead of
      falling back to "请求失败 (status)" (P1 统一错误信封修复, 2026-08-22).
    Used by middleware-level errors (tenant/CSRF/rate-limit) and the
    unknown /api/* 404 catch-all defined in server.py.
    """
    body = {"ok": False, "success": False, "data": None,
            "detail": message, "message": message, "error": message, "code": status_code}
    if error_code:
        body["error_code"] = error_code
    return body


def pydantic_error_detail(e):
    """Convert a pydantic ValidationError into a Chinese error-detail dict for HTTPException(422).

    Routers raise `HTTPException(422, detail=pydantic_error_detail(e))`; the H1b
    http_exception_handler reads `detail['error']` as the envelope message.
    Format mirrors the global RequestValidationError handler: "参数校验失败: <loc>: <msg>".
    """
    msgs = []
    for err in e.errors():
        loc = ".".join(str(x) for x in err.get("loc", []) if x not in ("body", "query", "path", "header", "cookie"))
        text = f"{loc}: {err.get('msg', '')}".rstrip(": ").strip()
        if text:
            msgs.append(text)
    detail = "参数校验失败: " + "; ".join(msgs) if msgs else "参数校验失败"
    return {"error": detail, "detail": detail}


def register_exception_handler(app):
    """Register global exception handlers for consistent, unified error envelopes (H1b)."""
    from fastapi.responses import JSONResponse
    from fastapi import Request
    from fastapi.exceptions import RequestValidationError
    from pydantic import ValidationError
    import uuid as _uuid

    def _env(status_code, message, error_code=None):
        return error_envelope(status_code, message, error_code)

    @app.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception):
        import traceback, logging
        tb = traceback.format_exc()
        trace_id = _uuid.uuid4().hex[:12]
        logging.getLogger("hergent").error(f"[{trace_id}] {request.method} {request.url.path}: {exc}\n{tb[:500]}")
        try:
            from monitoring import record_error
            record_error("http:500", f"{request.method} {request.url.path}: {exc}")
        except Exception:
            pass
        resp = JSONResponse(status_code=500, content=_env(500, "Internal server error"))
        resp.headers["X-Trace-Id"] = trace_id
        return resp

    @app.exception_handler(HTTPException)
    async def http_exception_handler(request: Request, exc: HTTPException):
        detail = exc.detail
        if isinstance(detail, dict):
            msg = detail.get("error") or detail.get("detail") or str(detail)
            code = detail.get("error_code")
            resp = JSONResponse(status_code=exc.status_code, content=_env(exc.status_code, msg, code))
        else:
            msg = detail if isinstance(detail, str) else str(detail)
            resp = JSONResponse(status_code=exc.status_code, content=_env(exc.status_code, msg))
        if exc.status_code == 401:
            resp.headers["WWW-Authenticate"] = "Bearer"
        return resp

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(request: Request, exc: RequestValidationError):
        msgs = []
        for err in exc.errors():
            loc = ".".join(str(x) for x in err.get("loc", []) if x not in ("body", "query", "path", "header", "cookie"))
            text = f"{loc}: {err.get('msg', '')}".rstrip(": ").strip()
            if text:
                msgs.append(text)
        detail = "参数校验失败: " + "; ".join(msgs) if msgs else "参数校验失败"
        return JSONResponse(status_code=422, content=_env(422, detail))

    # v211b (2026-09-20)：**手工构造** Pydantic 模型时的 ValidationError，必须与
    # FastAPI 自动校验走同一条出口。
    #
    # 🔴 为什么必须有这一段：路由里常见 `body = XxxRequest(**d)` 这种手工构造，
    #    它抛的是 `pydantic.ValidationError`，而上面那个处理器注册的是
    #    `fastapi.exceptions.RequestValidationError` —— 生产实测**两者不是同一类**
    #    （MRO: RequestValidationError → ValidationException → Exception）。
    #    于是这类错误直接落到下方 `@app.exception_handler(Exception)` ⇒ 用户拿到
    #    **500「Internal server error」**，把「你密码太短」说成「服务器坏了」。
    #    生产实证（2026-09-20）：`POST /api/auth/password` 传 7 位新密码 → 500；
    #    正确回执应为 422「参数校验失败: new_password: String should have at least 8 characters」。
    #    受影响面 = **所有**没写 `try/except ValidationError` 的手工构造点
    #    （登录 `LoginRequest`、改密 `ChangePasswordRequest` 等），故在此一处收敛，
    #    不逐路由补 try。与既有 422 回执**同形**（同样的 _env + 中文 detail），
    #    保证前端只面对一种 422 形状。
    @app.exception_handler(ValidationError)
    async def manual_validation_exception_handler(request: Request, exc: ValidationError):
        import logging
        logging.getLogger("hergent").info(
            f"[422] {request.method} {request.url.path}: {exc}")
        return JSONResponse(status_code=422,
                           content=_env(422, pydantic_error_detail(exc)["error"]))


# ============================================================
# Standard API Response Helpers (v74)
# ============================================================
# All endpoints should use these for consistent response format.
# Old {"error":"...", ...} style is deprecated but kept for backward compat.

def ok(data=None, **kwargs):
    """Standard success response: {"success": true, "data": ..., ...}"""
    resp = {"success": True}
    if data is not None:
        resp["data"] = data
    resp.update(kwargs)
    return resp


def err(message, code=None, status_code=400):
    """Standard error response. Raise as HTTPException with uniform body."""
    body = {"success": False, "error": message}
    if code:
        body["error_code"] = code
    raise HTTPException(status_code, detail=body)


def err_dict(message, code=None):
    """Standard error as dict (for db functions that return dicts)."""
    resp = {"success": False, "error": message}
    if code:
        resp["error_code"] = code
    return resp
