"""恢复 v858 E2E 误发货造成的副作用（订单 123089 / 库存行 975）。

E2E 里 P5「待审批不能发货」失败 —— 说明当时 sale_order_deliver 真的把单发出去、
扣了库存、写了会计凭证。该单已删，但下列副作用必须回退：
  · inventory        id=975：quantity -1 → 0，stock_value -1.8 → 0
  · inventory_logs   id=1301：出库流水 → 删除
  · journal_entries  ref_id=123089：4 行分录 → 删除
  · audit_logs       ref_id=123089：发货审计 → 删除
前置：/tmp/tenant_1.db.bak-v858-20261112-150653（15:06 备份，早于 E2E）可整体回滚。
"""
import sys, os
sys.path.insert(0, '/opt/hergent-erp')
os.chdir('/opt/hergent-erp')

from db.connection import set_tenant_context
set_tenant_context(1)
from db.connection import get_db

OID = '123089'
INV_ROW = 975
LOG_ID = 1301

with get_db() as c:
    before = {
        'inv_qty': c.execute("SELECT quantity FROM inventory WHERE id=?", (INV_ROW,)).fetchone()[0],
        'inv_val': c.execute("SELECT stock_value FROM inventory WHERE id=?", (INV_ROW,)).fetchone()[0],
        'logs': c.execute("SELECT COUNT(*) FROM inventory_logs WHERE id=?", (LOG_ID,)).fetchone()[0],
        'je': c.execute("SELECT COUNT(*) FROM journal_entries WHERE ref_id=?", (OID,)).fetchone()[0],
        'al': c.execute("SELECT COUNT(*) FROM audit_logs WHERE ref_id=?", (OID,)).fetchone()[0],
    }
    print('恢复前:', before)

    # 1) 库存回正（原 before_qty=0）
    c.execute("UPDATE inventory SET quantity=0, stock_value=0 WHERE id=? AND product_id=1621", (INV_ROW,))
    # 2) 删出库流水
    c.execute("DELETE FROM inventory_logs WHERE id=? AND ref_id=?", (LOG_ID, OID))
    # 3) 删会计凭证
    c.execute("DELETE FROM journal_entries WHERE ref_id=?", (OID,))
    # 4) 删发货审计
    c.execute("DELETE FROM audit_logs WHERE ref_id=?", (OID,))
    c.commit()

    after = {
        'inv_qty': c.execute("SELECT quantity FROM inventory WHERE id=?", (INV_ROW,)).fetchone()[0],
        'inv_val': c.execute("SELECT stock_value FROM inventory WHERE id=?", (INV_ROW,)).fetchone()[0],
        'logs': c.execute("SELECT COUNT(*) FROM inventory_logs WHERE id=?", (LOG_ID,)).fetchone()[0],
        'je': c.execute("SELECT COUNT(*) FROM journal_entries WHERE ref_id=?", (OID,)).fetchone()[0],
        'al': c.execute("SELECT COUNT(*) FROM audit_logs WHERE ref_id=?", (OID,)).fetchone()[0],
    }
    print('恢复后:', after)
    okall = (after['inv_qty'] == 0 and after['inv_val'] == 0
             and after['logs'] == 0 and after['je'] == 0 and after['al'] == 0)
    print('\n' + ('✅ 恢复干净' if okall else '❌ 仍有残留，请检查'))
    sys.exit(0 if okall else 1)
