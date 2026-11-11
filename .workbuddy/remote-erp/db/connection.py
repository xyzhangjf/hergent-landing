"""
Hergent ERP DB — Connection & Tenant Management (P3-1: PostgreSQL support).
Automatically detects DATABASE_URL; uses PostgreSQL when configured, SQLite otherwise.
"""
import os, contextvars, re, logging, threading
from contextlib import contextmanager

DATABASE_URL = os.environ.get("DATABASE_URL", "")
DB_ENGINE = "postgresql" if DATABASE_URL.startswith("postgresql://") or DATABASE_URL.startswith("postgres://") else "sqlite"

DB_PATH = os.environ.get("ERP_DB_PATH", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "erp.db"))
DB_DIR = os.path.dirname(DB_PATH)

# Tenant context — contextvars for thread-safe per-request isolation
_tenant_id = contextvars.ContextVar('tenant_id', default=None)
_tenant_db = contextvars.ContextVar('tenant_db', default=None)


def log_migration_warn(err):
    """打印迁移告警，但**静默跳过已知幂等错误**（列/索引/表已存在）。

    为什么需要：`db/queries/*.py` 里有一批裸 try/except 的建表/加列块，与
    `erp_db.py` 的 `_safe_migrate` 是**同一批迁移的两份拷贝**。erp_db 那份经
    `_is_idempotent_migration_error` 过滤（幂等错误不算故障），而这份无条件打印 →
    每次重启固定刷 4 行 `[MIGRATION WARN] duplicate column name: ...`
    （实测：allocated_cost / vehicle_id / birthday / large_unit）。

    这些错误的含义是「期望的 schema 状态已经存在」，不是故障 —— 重复执行
    `ALTER TABLE ADD COLUMN` / `CREATE TABLE` 必然命中它们，属预期行为。
    真正的异常仍照常打印，不会被吞掉。
    """
    e = str(err or "").lower()
    if ("duplicate column name" in e
            or "already exists" in e
            or "duplicate index" in e):
        return
    import sys
    print(f"[MIGRATION WARN] {err}", file=sys.stderr, flush=True)

# PG connection pool (module-level, lazy init)
_pg_pool = None
_pg_pool_lock = threading.Lock()
_PG_POOL_MIN = 2
_PG_POOL_MAX = 20

# ---- SQLite per-thread connection pool (H3) ----
# Connections are cached per (thread_ident, db_path) and NEVER shared across
# threads, so the default check_same_thread=True stays valid (safe). A request
# runs entirely on one worker thread, so all get_db() calls within a request for
# the same tenant reuse one connection. Total cached connections are bounded by
# (threadpool size) x (distinct DB paths: master + tenants) — small and cheap.
# Re-entrant get_db() on the same thread (nested calls) gets a throwaway
# connection so transaction semantics match the old per-call-open behavior.
_sqlite_cache = {}
_sqlite_cache_lock = threading.Lock()
_sqlite_in_use = {}  # key -> refcount of active cached checkouts (re-entrancy tracking)

def _pg_init_pool():
    """Lazily initialize the psycopg2 ThreadedConnectionPool."""
    global _pg_pool
    if _pg_pool is not None:
        return _pg_pool
    with _pg_pool_lock:
        if _pg_pool is not None:
            return _pg_pool
        try:
            from psycopg2.pool import ThreadedConnectionPool
            import psycopg2.extras
            _pg_pool = ThreadedConnectionPool(
                _PG_POOL_MIN, _PG_POOL_MAX,
                DATABASE_URL,
                cursor_factory=psycopg2.extras.RealDictCursor
            )
            print(f"[DB] PG connection pool initialized (min={_PG_POOL_MIN}, max={_PG_POOL_MAX})", flush=True)
        except ImportError:
            print("[DB] psycopg2.pool not available — falling back to per-call connections", flush=True)
            _pg_pool = False  # Sentinel: pool unavailable, use fallback
        return _pg_pool

def set_tenant_context(tenant_id=None):
    """Set the current tenant context. None = master DB."""
    _tenant_id.set(tenant_id)
    if DB_ENGINE == "postgresql":
        if tenant_id:
            _tenant_db.set(f"tenant_{tenant_id}")
        else:
            _tenant_db.set(None)
    else:
        if tenant_id:
            tp = os.path.join(DB_DIR, f"tenant_{tenant_id}.db")
            _tenant_db.set(tp)
            # v88: Auto-create tenant DB if it doesn't exist
            if not os.path.exists(tp):
                _ensure_tenant_db(tenant_id, tp)
        else:
            _tenant_db.set(None)

def _tenant_registered(tenant_id):
    """v206：该 tid 是否真的登记在主库 `tenants` 表里 → True / False / None。

    `None` = **无法判定**（PG 模式、主库不存在、`tenants` 表不可读…）。
    返回值必须是三态：调用方只在**能确证「不存在」**时才拒绝 —— 与
    `ai_roles._tenant_exists` 同一条既定策略（对账失败不能让正常租户集体失效）。

    背景：`set_tenant_context(tid)` 有一条 v88 兜底 —— 「库文件不存在就建一个」。
    而 tid 的来源里混着**客户端可控或会残留**的东西（旧 cookie、残留成员关系、
    手工探针），于是一个**早已不存在的租户 id** 也能造出一个 351 张表的空壳库
    （生产 `tenant_9.db` 即此形态：351 表、0 行、无 `users` 表、不在登记表、
    也没有任何成员关系）。这类空壳库随后又被「按文件名枚举租户」的调度器当真租户
    —— 两个缺陷叠在一起就是 2026-09-19 那场 `readonly database` 事故。
    """
    if DB_ENGINE != "sqlite":
        return None
    try:
        import sqlite3 as _sq
        if not os.path.exists(DB_PATH):
            return None
        con = _sq.connect("file:%s?mode=ro" % DB_PATH, uri=True)
        try:
            row = con.execute("SELECT 1 FROM tenants WHERE id=? LIMIT 1",
                              (int(tenant_id),)).fetchone()
            return row is not None
        finally:
            con.close()
    except Exception:
        return None


def _ensure_tenant_db(tenant_id, tenant_db_path):
    """Create a new tenant SQLite database containing the MASTER SCHEMA ONLY (no rows).

    🔴 隔离修复 2026-09-13：本函数原先用 `src.backup(dst)` 建租户库 —— 而 SQLite 的
    `backup()` 是**页级整库复制**，连同**数据**一起搬过去。于是每个走这条兜底路径
    新建的租户，在诞生的第一秒就拥有主库的 `users`（含密码哈希）、`sessions`、
    `user_tenants`、`invite_codes` 以及主库当时的全部业务行。生产物证：`tenant_1.db`
    里残留着**已不存在于主库**的 4 行 `tenants`（兴旺商贸/恒达贸易/测试租户/新鲜注册
    公司）——那是历史上某次 backup 的快照，主库早已换成另一批租户名。
    （另一条正道 `erp_db.tenant_db_init()` 用 `iterdump()` 只取 CREATE 语句，
    2/3/4/7/8/10 号库即由它建立 —— 实测 `tenants=0 users=0`，是正确形态。）

    权威实现只有一个：`erp_db.tenant_db_init()`（新租户注册 / tenant_create /
    seed_demo 走的都是它）。本函数是「租户库文件缺失」这条兜底路径，**必须与它同源**，
    否则两条路径建出的库 schema/seed 不一致 —— 这正是 `master_ddl` 那条「单一真相源」
    原则的同型问题，故此处不再自建第二份实现，而是直接委托。

    Fail-closed: 任何异常都清理半成品文件并向上抛，调用方（set_tenant_context）让该
    请求以 500 失败，而不是拿到一个半空的库继续跑或把写入落进无 schema 的文件。
    """
    import sqlite3, logging
    logger = logging.getLogger("hergent")
    # v206 (2026-09-19)：**只给登记表里确有其人的 tid 建库**。
    # 不这么做，任何携带「早已不存在的租户 id」的请求（旧 cookie / 残留成员关系 /
    # 手工探针）都会凭空造出一个 351 表的空壳库（生产 `tenant_9.db` 就是这样来的），
    # 而空壳库又会被「按文件名枚举租户」的代码当真租户 —— 2026-09-19 的
    # `readonly database` 事故正是这两个缺陷叠加的结果。
    # 三态语义：False（确证不存在）⇒ 拒绝；True/None（存在或无法判定）⇒ 照旧建库。
    if _tenant_registered(tenant_id) is False:
        raise RuntimeError(
            f"拒绝为未登记租户建库: tenant_id={tenant_id} 不在主库 tenants 表内"
            f"（疑似失效上下文：旧 cookie / 残留成员关系 / 手工探针）")
    # Lazy import：erp_db 顶部即 import 本模块，模块加载期不能再反向 import；
    # 但本函数只在运行期、且目标文件缺失时才会走到，那时 erp_db 已加载完毕。
    from erp_db import tenant_db_init
    try:
        path = tenant_db_init(tenant_id)
        if os.path.abspath(path) != os.path.abspath(tenant_db_path):
            # 两者都由 DB_DIR 拼接，正常情况下必然相等。不等说明语义漂移
            # （如 DB_DIR 在运行期被改写）——宁可报错，也不让连接指向另一个文件。
            raise RuntimeError(
                f"tenant db path mismatch: expected {tenant_db_path}, got {path}")
        # A2 (2026-07-25): tenant_db_init 不负责索引回填，但 P1 证明租户库曾以
        # 0 索引上线，故建库后必须补一次。
        try:
            from db.indexes import _create_indexes_on
            conn = sqlite3.connect(tenant_db_path)
            try:
                _create_indexes_on(conn)
            finally:
                conn.close()
        except Exception as e:
            logger.warning(f"[Tenant] index backfill for {tenant_id} failed: {e}")
        logger.info(f"[Tenant] Created tenant DB (schema-only): tenant_{tenant_id}.db")
        print(f"[Tenant] Created tenant DB (schema-only): tenant_{tenant_id}.db", flush=True)
    except Exception as e:
        # Fail-closed: do NOT continue with a broken/empty tenant DB.
        logger.error(f"[Tenant] Failed to create tenant DB {tenant_id}: {e}")
        # Clean up any partial file so a retry starts from a clean state.
        for _p in (tenant_db_path, tenant_db_path + "-wal", tenant_db_path + "-shm"):
            try:
                if os.path.exists(_p):
                    os.remove(_p)
            except Exception:
                pass
        raise

def get_tenant_context():
    return _tenant_id.get()


@contextmanager
def tenant_scope(tenant_id=None):
    """临时把当前上下文切到某租户，退出时**恢复原值**（可安全嵌套）。

    用途：极少数「在本请求里按另一个租户读库」的场景 —— 目前只有权限表按租户分叉后，
    RBAC 中间件需要按「本请求所属租户」读 `role_permissions`（它跑在 tenant 中间件
    **之外**，上下文里还没有租户值）。

    ⚠️ 两条约束必须由调用方保证：
    ① `tenant_id` 只能来自**已校验的成员关系**（`check_user_tenant` / `get_user_tenants`），
       **绝不可直接用请求头的裸值** —— `set_tenant_context` 在租户库缺失时会**建库**
       （v88 兜底），盲信外部值等于开了一个「发个 header 就建库」的口子；
    ② 它只是读库作用域的临时切换，**不替代** tenant 中间件（中间件还要做 400/403 判定）。
    """
    prev_tid = _tenant_id.get()
    prev_db = _tenant_db.get()
    try:
        set_tenant_context(tenant_id)
        yield
    finally:
        _tenant_id.set(prev_tid)
        _tenant_db.set(prev_db)

# ---- PostgreSQL Helpers ----

def _pg_connect():
    """Get a PostgreSQL connection from the pool, or create one directly as fallback."""
    global _pg_pool
    tenant_schema = _tenant_db.get()

    # Try pool first
    pool = _pg_init_pool()
    if pool and pool is not False:
        try:
            conn = pool.getconn()
            conn.autocommit = False
            if tenant_schema:
                try:
                    with conn.cursor() as cur:
                        cur.execute("CREATE SCHEMA IF NOT EXISTS " + tenant_schema.replace("-","_"))
                        cur.execute("SET search_path TO " + tenant_schema.replace("-","_") + ", public")
                        conn.commit()
                except Exception as e:
                    logging.getLogger("hergent").debug(f"optional step failed: {e}")
            return conn
        except Exception as e:
            logging.getLogger("hergent").debug(f"optional step failed: {e}")  # Fall through to direct connect

    # Fallback: direct connection (when pool unavailable or pool.getconn fails)
    import psycopg2, psycopg2.extras
    conn = psycopg2.connect(DATABASE_URL)
    conn.autocommit = False
    conn.cursor_factory = psycopg2.extras.RealDictCursor
    if tenant_schema:
        try:
            with conn.cursor() as cur:
                cur.execute("CREATE SCHEMA IF NOT EXISTS " + tenant_schema.replace("-","_"))
                cur.execute("SET search_path TO " + tenant_schema.replace("-","_") + ", public")
                conn.commit()
        except Exception as e:
            logging.getLogger("hergent").debug(f"optional step failed: {e}")
    return conn

# ---- SQLite Helpers ----

def _sqlite_connect():
    """Get a SQLite connection for the current tenant, reusing a per-thread cached
    one when possible. Re-entrant calls (same thread already holds a cached conn
    for this key) get a fresh throwaway connection to preserve transaction isolation."""
    import sqlite3
    db_path = _tenant_db.get() or DB_PATH
    tid = threading.get_ident()
    key = (tid, db_path)
    with _sqlite_cache_lock:
        reentrant = _sqlite_in_use.get(key, 0) > 0
        conn = _sqlite_cache.get(key) if not reentrant else None
    if conn is not None:
        try:
            conn.execute("SELECT 1")  # verify the cached handle is still alive
            with _sqlite_cache_lock:
                _sqlite_in_use[key] = _sqlite_in_use.get(key, 0) + 1
            return conn
        except Exception:
            try:
                conn.close()
            except Exception:
                pass
            with _sqlite_cache_lock:
                _sqlite_cache.pop(key, None)
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA busy_timeout=5000")
    conn.execute("PRAGMA cache_size=-64000")
    conn.execute("PRAGMA mmap_size=268435456")
    conn.execute("PRAGMA synchronous=NORMAL")
    conn.execute("PRAGMA temp_store=MEMORY")
    with _sqlite_cache_lock:
        _sqlite_in_use[key] = _sqlite_in_use.get(key, 0) + 1
        if not reentrant:
            _sqlite_cache[key] = conn  # only cache the outermost (re-entrant ones are throwaways)
    return conn


def _sqlite_return(conn):
    """Return a SQLite connection to the pool (or close it if it was a throwaway)."""
    try:
        conn.rollback()  # leave it in a clean state for the next user
    except Exception:
        pass
    db_path = _tenant_db.get() or DB_PATH
    key = (threading.get_ident(), db_path)
    with _sqlite_cache_lock:
        if conn is _sqlite_cache.get(key):
            # This is the cached (reusable) connection for this key.
            cnt = _sqlite_in_use.get(key, 1) - 1
            if cnt <= 0:
                _sqlite_in_use.pop(key, None)
            else:
                _sqlite_in_use[key] = cnt
            # conn stays in _sqlite_cache for reuse.
        else:
            # Throwaway connection (produced by a re-entrant call) — decrement refcount and close.
            cnt = _sqlite_in_use.get(key, 1) - 1
            if cnt <= 0:
                _sqlite_in_use.pop(key, None)
            else:
                _sqlite_in_use[key] = cnt
            try:
                conn.close()
            except Exception:
                pass

# ---- Unified API ----

def _connect():
    if DB_ENGINE == "postgresql":
        return _pg_connect()
    return _sqlite_connect()

@contextmanager
def get_db():
    conn = _connect()
    try:
        yield conn
    finally:
        if DB_ENGINE == "postgresql":
            try:
                conn.rollback()  # discard any uncommitted changes
            except Exception as e:
                logging.getLogger("hergent").debug(f"optional step failed: {e}")
            if _pg_pool and _pg_pool is not False:
                try:
                    _pg_pool.putconn(conn)
                except Exception:
                    try: conn.close()
                    except Exception:
                        logging.getLogger("hergent").debug("Failed closing PG connection")
            else:
                conn.close()
        else:
            try:
                conn.rollback()
            except Exception as e:
                logging.getLogger("hergent").debug(f"optional step failed: {e}")
            _sqlite_return(conn)

@contextmanager
def get_db_tx():
    """Transaction context — commits on clean exit, rolls back on exception."""
    conn = _connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        if DB_ENGINE == "postgresql" and _pg_pool and _pg_pool is not False:
            try:
                _pg_pool.putconn(conn)
            except Exception:
                try: conn.close()
                except Exception:
                    logging.getLogger("hergent").debug("Failed closing PG connection in tx")
        else:
            _sqlite_return(conn)

def _gen_no(prefix):
    from datetime import datetime
    import secrets
    today = datetime.now().strftime("%Y%m%d")
    # Use random 6-digit hex suffix to prevent race conditions under concurrency.
    # 16^6 = 16.7M combinations per prefix per day — collision probability negligible.
    suffix = secrets.token_hex(3)
    return f"{prefix}{today}{suffix}"

def db_engine():
    return DB_ENGINE

# Shell-friendly startup message
if DB_ENGINE == "postgresql":
    masked = re.sub(r':[^:@]+@', ':****@', DATABASE_URL) if DATABASE_URL else ""
    print(f"[DB] PostgreSQL engine — {masked}", flush=True)
else:
    print(f"[DB] SQLite engine — {DB_PATH}", flush=True)
