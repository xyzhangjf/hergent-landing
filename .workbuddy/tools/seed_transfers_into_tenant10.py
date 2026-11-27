#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v996（P2）：把沙箱 9997 的**调拨单演示数据**固化进正式演示账户 `tenant_10.db`。

迁移范围（白名单）：
  · transfer_orders        —— 4 张（草稿 / 待审批 / 已审待执行 / 已过账）
  · transfer_order_items   —— 对应明细（含 v996 修好 unit 后的 unit/base_ratio/base_qty）
  · inventory_logs         —— 只迁 `ref_type IN ('transfer_out','transfer_in')` 且 ref_id 命中的过账留痕

🔴 **不迁 inventory**：两个库的库存基线本来就不同（tenant_10 仓3商品2 已是 **-2**，
   沙箱是 22）。硬套"已过账单扣 2"会让两边口径互相污染，还不一定能扣（负数）。
   演示账户是 `readonly=1`，不会有人在这里过账 ⇒ 单据与库存不完全对应不影响演示，
   但**必须在文档里写明**，不能假装一致。
🔴 readonly 标志在主库 `erp.db`、数据在 `tenant_10.db` —— 迁数据**不需要**改 readonly。
🔴 停机窗口执行（铁律：运行中直连 sqlite 写库，WAL 下可能让在线进程 disk I/O error）。

用法：
  python3 seed_transfers_into_tenant10.py --dry-run   # 在备份副本上演练，不动真库
  python3 seed_transfers_into_tenant10.py             # 真跑（须在停机窗口内）
"""
import sqlite3
import os
import sys
import shutil
import datetime

ERP = "/opt/hergent-erp"
SRC = os.path.join(ERP, "tenant_9997.db")          # 沙箱（造数处）
DST = os.path.join(ERP, "tenant_10.db")            # 演示账户
DRY = "--dry-run" in sys.argv

TABLES = ["transfer_orders", "transfer_order_items"]


def _copy_snapshot(src_path, dst_path):
    """WAL 一致性快照：必须用 Connection.backup()，`shutil.copy2` 会漏 `-wal` 里的新数据。"""
    s = sqlite3.connect("file:%s?mode=ro" % src_path, uri=True)
    d = sqlite3.connect(dst_path)
    s.backup(d)
    d.close()
    s.close()


def migrate(dst_path, label):
    print("\n=== %s ===" % label)
    d = sqlite3.connect(dst_path)
    d.row_factory = sqlite3.Row
    try:
        n0 = d.execute("SELECT COUNT(*) FROM transfer_orders").fetchone()[0]
        if n0:
            raise SystemExit("目标库 transfer_orders 已有 %s 行 —— 不做重复迁移（请先确认）" % n0)

        d.execute("ATTACH DATABASE ? AS src", (SRC,))
        d.execute("BEGIN IMMEDIATE")

        # 1) 单头：按 id 升序整表复制（沙箱 transfer_orders 全是本次演示数据）
        src_cols = [r[1] for r in d.execute("PRAGMA src.table_info(transfer_orders)")]
        dst_cols = [r[1] for r in d.execute("PRAGMA main.table_info(transfer_orders)")]
        cols = [c for c in src_cols if c in dst_cols]
        d.execute("INSERT INTO main.transfer_orders (%s) SELECT %s FROM src.transfer_orders"
                  % (",".join(cols), ",".join(cols)))
        n_orders = d.execute("SELECT changes()").fetchone()[0]

        # 2) 明细
        src_cols = [r[1] for r in d.execute("PRAGMA src.table_info(transfer_order_items)")]
        dst_cols = [r[1] for r in d.execute("PRAGMA main.table_info(transfer_order_items)")]
        cols = [c for c in src_cols if c in dst_cols]
        d.execute("INSERT INTO main.transfer_order_items (%s) SELECT %s FROM src.transfer_order_items"
                  % (",".join(cols), ",".join(cols)))
        n_items = d.execute("SELECT changes()").fetchone()[0]

        # 3) 过账留痕（可选表：不存在就跳过，不因它整单失败）
        n_logs = 0
        try:
            d.execute("INSERT INTO main.inventory_logs "
                      "(product_id,warehouse_id,change_type,change_qty,before_qty,after_qty,"
                      " cost_price,ref_type,ref_id,created_at) "
                      "SELECT product_id,warehouse_id,change_type,change_qty,before_qty,after_qty,"
                      "       cost_price,ref_type,ref_id,created_at "
                      "  FROM src.inventory_logs "
                      " WHERE ref_type IN ('transfer_out','transfer_in')")
            n_logs = d.execute("SELECT changes()").fetchone()[0]
        except Exception as e:
            print("  ⚠️ inventory_logs 跳过：%s" % e)

        d.commit()
        d.execute("DETACH DATABASE src")

        print("  迁入 transfer_orders=%s  transfer_order_items=%s  inventory_logs=%s"
              % (n_orders, n_items, n_logs))
        for r in d.execute("SELECT id,order_no,status,from_warehouse_id,to_warehouse_id,"
                           "       (SELECT COUNT(*) FROM transfer_order_items i WHERE i.transfer_id=o.id) n "
                           "  FROM transfer_orders o ORDER BY id"):
            print("    #%s %s %s %s→%s 明细%s行"
                  % (r["id"], r["order_no"], r["status"], r["from_warehouse_id"],
                     r["to_warehouse_id"], r["n"]))
    finally:
        d.close()


if DRY:
    bk = os.path.join(ERP, "backups", "dryrun-transfer-seed-" + datetime.datetime.now().strftime("%Y%m%d-%H%M%S"))
    os.makedirs(bk, exist_ok=True)
    clone = os.path.join(bk, "tenant_10_clone.db")
    _copy_snapshot(DST, clone)
    print("演练副本：%s" % clone)
    migrate(clone, "DRY RUN（副本）")
    # 演练后核对只读标志来自主库、与本次迁移无关
    e = sqlite3.connect("file:%s/erp.db?mode=ro" % ERP, uri=True)
    print("\n主库 tenants.readonly(10) =", e.execute("SELECT readonly FROM tenants WHERE id=10").fetchone()[0],
          "（迁移不需要改它）")
    e.close()
    print("演练完成，真库未动。")
else:
    e = sqlite3.connect("file:%s/erp.db?mode=ro" % ERP, uri=True)
    ro = e.execute("SELECT readonly FROM tenants WHERE id=10").fetchone()[0]
    e.close()
    print("迁移前 tenants.readonly(10) =", ro)
    migrate(DST, "REAL（tenant_10）")
    e = sqlite3.connect("file:%s/erp.db?mode=ro" % ERP, uri=True)
    print("迁移后 tenants.readonly(10) =", e.execute("SELECT readonly FROM tenants WHERE id=10").fetchone()[0],
          "（应为 1，本次不改）")
    e.close()
