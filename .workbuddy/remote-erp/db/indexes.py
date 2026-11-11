"""
Hergent ERP DB — Performance Indexes
Extracted from erp_db.py, 23 indexes created on import.

P1 (2026-07-25) fix: 4 composite indexes previously referenced wrong columns and
silently failed (the try/except swallowed the OperationalError):
  - idx_soi_order_product  was on sale_order_items(sale_order_id, ...) -> real col is order_id
  - idx_recv_cust_date     was on receivables(customer_id, ...)        -> real col is contact_id
  - idx_journal_date_acc   was on journal_entries(entry_date, ...)     -> real col is date
  - idx_pay_date_type      referenced a non-existent `payments` table  -> removed (payments live in cash_flow)
Now `_create_indexes_on(conn)` lets the tenant backfill apply indexes to every tenant_*.db.
"""

from db.connection import _connect
import logging

# All performance index DDL. Kept as a module-level list so the per-tenant
# backfill and the on-import path share exactly one source of truth.
INDEX_SQLS = [
    "CREATE INDEX IF NOT EXISTS idx_sale_orders_order_date ON sale_orders(order_date)",
    "CREATE INDEX IF NOT EXISTS idx_sale_orders_customer_id ON sale_orders(customer_id)",
    "CREATE INDEX IF NOT EXISTS idx_sale_orders_status ON sale_orders(status)",
    "CREATE INDEX IF NOT EXISTS idx_purchase_orders_order_date ON purchase_orders(order_date)",
    "CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier_id ON purchase_orders(supplier_id)",
    "CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON purchase_orders(status)",
    "CREATE INDEX IF NOT EXISTS idx_sale_order_items_order_id ON sale_order_items(order_id)",
    "CREATE INDEX IF NOT EXISTS idx_sale_order_items_product_id ON sale_order_items(product_id)",
    "CREATE INDEX IF NOT EXISTS idx_inventory_product_id ON inventory(product_id)",
    "CREATE INDEX IF NOT EXISTS idx_inventory_warehouse_id ON inventory(warehouse_id)",
    "CREATE INDEX IF NOT EXISTS idx_contacts_type ON contacts(type)",
    "CREATE INDEX IF NOT EXISTS idx_contacts_name ON contacts(name)",
    "CREATE INDEX IF NOT EXISTS idx_receivables_contact_id ON receivables(contact_id)",
    "CREATE INDEX IF NOT EXISTS idx_receivables_status ON receivables(status)",
    "CREATE INDEX IF NOT EXISTS idx_products_category ON products(category)",
    "CREATE INDEX IF NOT EXISTS idx_expense_orders_order_date ON expense_orders(order_date)",
    # v84: Composite indexes for high-frequency multi-column query paths
    "CREATE INDEX IF NOT EXISTS idx_so_cust_date_status ON sale_orders(customer_id, order_date, status)",
    "CREATE INDEX IF NOT EXISTS idx_soi_order_product ON sale_order_items(order_id, product_id)",
    "CREATE INDEX IF NOT EXISTS idx_inv_wh_product_batch ON inventory(warehouse_id, product_id, batch_no)",
    "CREATE INDEX IF NOT EXISTS idx_po_supplier_date ON purchase_orders(supplier_id, order_date)",
    "CREATE INDEX IF NOT EXISTS idx_recv_cust_date ON receivables(contact_id, due_date)",
    "CREATE INDEX IF NOT EXISTS idx_journal_date_acc ON journal_entries(date, account_code)",
    "CREATE INDEX IF NOT EXISTS idx_audit_user_module ON audit_logs(user_name, module, created_at)",
    # v211 (2026-09-20): 小程序埋点 —— 统计口径固定是「近 N 天 × 事件」，故按 (event, created_at)
    # 建复合索引。放在本清单里而不是单独 _safe_migrate，是为了让**每个租户库**也自动拿到
    # （`_create_indexes_on` 对每个 tenant_*.db 都跑同一份 INDEX_SQLS）。
    "CREATE INDEX IF NOT EXISTS idx_mp_events_event_time ON mp_events(event, created_at)",
    # v277 (2026-09-25): 加单/减单分配明细表。**教训**：`forecast_extra_alloc` 最初只在
    # `erp_db._safe_migrate_script('v277_…')` 里建，主库拿到了表 + 三个索引，但租户库的
    # 建表走的是「回放主库 DDL（`master_ddl`）」那条路 —— **只下发表、不下发索引**
    # （实测 tenant_1/9/10 建表成功但 `PRAGMA index_list` 为空）。索引必须登记在本清单，
    # 才能经 `_create_indexes_on` 覆盖每个 tenant_*.db。与 v211 mp_events 同一教训、同一修法。
    # ⚠️ 唯一索引在 `_create_indexes_on` 的 `except: pass` 里失败是**静默**的。
    #
    # v279 (2026-09-26): 归属键「窗口」→「`period_id`」（用户 2026-09-26 拍板方案 A）。
    #   病根：`save_matrix` 按**请求体** start/end 写、`GET /extra-alloc` 按**期次自身**窗口读
    #   ⇒ 不一致时保存成功、读取为空、零报错。窗口是期次的**属性**，拿属性当主键 ⇒
    #   属性一改所有行成孤儿。正解 = 用期次自己的 id 当归属键。
    #   🔴 旧索引**必须 DROP**：`uq_fea_period_prod_emp` 是 UNIQUE(period_start, period_end, …)，
    #     留着会与新键**两套约束并存** ⇒ 同一窗口挂两个期次时，旧键会误拒新键允许的行。
    #   🔴 为什么 DROP 也放进这份**常驻清单**、而不放进一次性迁移：本清单是**唯一**覆盖
    #     所有 `tenant_*.db` 的通道（`_create_indexes_on` 每次启动对每个库跑同一份）。
    #     放进 `_safe_migrate_script` 只会落主库、租户库永远拿不到 —— 正是 v277 踩过的那个洞。
    #     两条语句都幂等，重复执行的代价 = 在（实测 0 行的）小表上重建一个索引。
    "DROP INDEX IF EXISTS uq_fea_period_prod_emp",
    "DROP INDEX IF EXISTS idx_fea_period",
    # v658（2026-10-24）：维度 employee_id → store_name（门店）。先建新键、再删旧键。
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_fea_periodid_prod_store "
    "ON forecast_extra_alloc(period_id, product_id, store_name)",
    "DROP INDEX IF EXISTS uq_fea_periodid_prod_emp",
    "CREATE INDEX IF NOT EXISTS idx_fea_periodid_prod "
    "ON forecast_extra_alloc(period_id, product_id)",
    "CREATE INDEX IF NOT EXISTS idx_fea_emp ON forecast_extra_alloc(employee_id)",
    # v339 (2026-09-30): 加/减单分摊「**本期临时占比**」覆盖表（P1）。
    #   🔴 **同一教训第三次**（v211 mp_events → v277 forecast_extra_alloc → 本次）：
    #     我最初把这两条索引只写在 `erp_db._safe_migrate_script('v339_forecast_alloc_ratio')`
    #     里，结果**主库 erp.db 拿到了表 + 2 个索引，租户库拿了表、索引 0 个**
    #     （生产实测 tenant_1 / tenant_10 `PRAGMA index_list` 为空 —— 与 v277 的症状一字不差）。
    #   病根：租户库的建表走「回放主库 DDL（`master_ddl`）」那条路，它**只回放表、不回放索引**；
    #     本清单是**唯一**覆盖所有 `tenant_*.db` 的通道（`_create_indexes_on` 每次启动对每个库跑同一份）。
    #   🔴 为什么这两条索引**非有不可**（不是性能优化，是**正确性**）：
    #     `uq_far_period_prod_emp` 是 UNIQUE(period_id, product_id, employee_id)。没有它，
    #     写端点的「先 DELETE 后 INSERT」整组替换一旦被并发穿插，同一(期次,商品,人)会留下**两行**；
    #     读侧按行遍历 ⇒ **同一个人被算两遍**（多分一笔）而**界面上完全看不出来**。
    #   ⚠️ 与 `uq_fea_periodid_prod_emp` 是**两把不同的键、管两张不同的表**：
    #     那把管"算完的结果"（forecast_extra_alloc），这把管"用户设定的输入"（forecast_alloc_ratio）。
    #   ⚠️ 唯一索引在 `_create_indexes_on` 的 `except: pass` 里失败是**静默的** ⇒
    #     部署后必须**逐库** `PRAGMA index_list` 复核，不能只看"服务起来了、没报错"。
    # v658：维度 employee_id → store_name（先建新键、再删旧键）
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_far_period_prod_store "
    "ON forecast_alloc_ratio(period_id, product_id, store_name)",
    "DROP INDEX IF EXISTS uq_far_period_prod_emp",
    "CREATE INDEX IF NOT EXISTS idx_far_period "
    "ON forecast_alloc_ratio(period_id, product_id)",
    # v658：product_target_alloc 唯一键 (target_id, employee_id) → (target_id, store_name)
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_pt_alloc_store "
    "ON product_target_alloc(target_id, store_name)",
    "DROP INDEX IF EXISTS uq_pt_alloc",
    # NOTE: sale_orders.order_no 在建表 DDL 中已是 NOT NULL UNIQUE（erp_db.init_db），
    # 单据号唯一约束兜底已由列约束天然保证，无需在此再加冗余唯一索引。
]


def _create_indexes_on(conn):
    """Create all performance indexes on a specific sqlite connection.

    Tables that do not exist in `conn` (e.g. master lacks business tables) are
    silently skipped so the same list is safe for every DB in the deployment.
    """
    c = conn.cursor()
    for sql in INDEX_SQLS:
        try:
            c.execute(sql)
        except Exception:
            pass  # table/column may not exist in this particular DB (e.g. master)
    try:
        conn.commit()
    except Exception:
        pass


def _create_indexes():
    """Backward-compatible: create indexes on the current tenant/master DB."""
    db = _connect()
    _create_indexes_on(db)
    db.close()
