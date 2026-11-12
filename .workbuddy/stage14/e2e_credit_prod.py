"""v857 E2E：在**真实生产库 tenant_1** 上验证信用拦截，用临时客户，finally 彻底清理。

为什么必须在 tenant_1 上跑：cron/脚本直连时默认走 erp.db（主库，12 个联系人），
真实业务在 tenant_1.db（759 个）。不设租户上下文会测到另一个库，得到假绿的「放行」。
"""
import sys, os
sys.path.insert(0, '/opt/hergent-erp')
os.chdir('/opt/hergent-erp')

from db.connection import set_tenant_context
set_tenant_context(1)

import erp_db as db
from db.connection import get_db

TAG = '__v857_e2e_credit__'
ok = bad = 0
def chk(c, label, extra=''):
    global ok, bad
    if c:
        ok += 1; print('✅', label)
    else:
        bad += 1; print('❌', label, '←', extra)

cid = None
try:
    with get_db() as c:
        c.execute("DELETE FROM receivables WHERE contact_id IN "
                  "(SELECT id FROM contacts WHERE name=?)", (TAG,))
        c.execute("DELETE FROM contacts WHERE name=?", (TAG,))
        cur = c.execute("INSERT INTO contacts(name,type,is_active,credit_limit) VALUES(?,?,1,1000)",
                        (TAG, 'customer'))
        cid = cur.lastrowid
        c.execute("INSERT INTO receivables(contact_id,type,amount,paid_amount,status) "
                  "VALUES(?,'ar',800,0,'unpaid')", (cid,))
        c.commit()
    print(f'-- 临时客户 id={cid} 额度1000 已欠800（tenant_1 真实库）')

    r1 = db.check_hierarchy_credit(cid, 300)
    chk(r1[0] is False and '超信用额度' in r1[1], 'P1 生产拦截生效：欠800+本单300 > 1000 ⇒ 拒绝', str(r1))
    chk('可用¥200' in r1[1], 'P2 文案含真实可用额度', str(r1))

    r2 = db.check_hierarchy_credit(cid, 200)
    chk(r2 == (True, ''), 'P3 边界 800+200=1000 ⇒ 放行', str(r2))

    r3 = db.check_hierarchy_credit(cid, 201)
    chk(r3[0] is False, 'P4 边界 800+201 ⇒ 拒绝', str(r3))

    # 作废单不计入（旧口径会误拦）
    with get_db() as c:
        c.execute("INSERT INTO receivables(contact_id,type,amount,paid_amount,status) "
                  "VALUES(?,'ar',9000,0,'void')", (cid,))
        c.commit()
    r4 = db.check_hierarchy_credit(cid, 200)
    chk(r4 == (True, ''), 'P5 ★作废单 void 9000 不计入 ⇒ 仍放行（旧 status!=\'paid\' 口径会误拦）', str(r4))

    # 真实建单：应被拦且不落单
    with get_db() as c:
        n0 = c.execute("SELECT COUNT(*) FROM sale_orders WHERE customer_id=?", (cid,)).fetchone()[0]
        prod = c.execute("SELECT id FROM products WHERE is_active=1 LIMIT 1").fetchone()
    if prod:
        p0 = prod[0]
        rr = db.sale_order_create(cid, [{'product_id': p0, 'quantity': 3, 'unit_price': 100}], 1)
        chk(isinstance(rr, dict) and rr.get('error'), 'P6 sale_order_create 真实拦截并返回 error', str(rr))
        with get_db() as c:
            n1 = c.execute("SELECT COUNT(*) FROM sale_orders WHERE customer_id=?", (cid,)).fetchone()[0]
        chk(n0 == n1, 'P7 ★被拒时生产库没有新增销售单', f'{n0}->{n1}')
    else:
        print('⚠️ 无在售商品，跳过 P6/P7')

    # 额度 0 的真实客户必须放行（不影响现网）
    with get_db() as c:
        real = c.execute("SELECT id FROM contacts WHERE type='customer' AND IFNULL(credit_limit,0)=0 "
                         "AND is_active=1 LIMIT 1").fetchone()
    if real:
        chk(db.check_hierarchy_credit(real[0], 999999) == (True, ''),
            f'P8 真实额度0客户(id={real[0]})大额下单仍放行 ⇒ 现网零影响')
finally:
    with get_db() as c:
        if cid:
            c.execute("DELETE FROM receivables WHERE contact_id=?", (cid,))
            c.execute("DELETE FROM sale_orders WHERE customer_id=?", (cid,))
            c.execute("DELETE FROM sale_order_items WHERE order_id NOT IN (SELECT id FROM sale_orders)")
            c.execute("DELETE FROM contacts WHERE id=?", (cid,))
        c.commit()
        left = c.execute("SELECT COUNT(*) FROM contacts WHERE name=?", (TAG,)).fetchone()[0]
    print(f'-- 清理完成，残留测试客户 {left} 行')

print(f'\n══ v857 生产 E2E：{ok} 通过 / {bad} 失败 ══')
sys.exit(1 if bad or left else 0)
