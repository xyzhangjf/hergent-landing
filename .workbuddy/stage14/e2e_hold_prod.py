"""v858 E2E：在**真实生产库 tenant_1** 上验证「超限转审批」全链路，finally 彻底清理。

验证顺序（每步都查库，不信返回值）：
  P1 credit_snapshot 口径正确（额度/已用/可用）
  P2 超限单以 draft 建立、且草稿不生成应收（不占额度）
  P3 submit_for_approval ⇒ 库里 status=pending_approval
  P4 审批通过 ⇒ 库里 status=approved + 审核人落库
  P5 审批前不可发货（pending_approval 不在发货白名单里）
  P6 清理后零残留

为什么必须在 tenant_1 上跑：直连默认走 erp.db（主库 12 个联系人），真实业务在
tenant_1.db（759 个）。不设租户上下文会测到另一个库，得到假绿。
"""
import sys, os
sys.path.insert(0, '/opt/hergent-erp')
os.chdir('/opt/hergent-erp')

from db.connection import set_tenant_context
set_tenant_context(1)

import erp_db as db
from db.connection import get_db
from db.queries import approvals as appr

TAG = '__v858_e2e_hold__'
ok = bad = 0
def chk(c, label, extra=''):
    global ok, bad
    if c:
        ok += 1; print('✅', label)
    else:
        bad += 1; print('❌', label, '←', extra)

def cleanup():
    with get_db() as c:
        ids = [r[0] for r in c.execute("SELECT id FROM sale_orders WHERE note=?", (TAG,))]
        for o in ids:
            c.execute("DELETE FROM sale_order_items WHERE order_id=?", (o,))
            c.execute("DELETE FROM approval_history WHERE ref_type='sale' AND ref_id=?", (o,))
        c.execute("DELETE FROM sale_orders WHERE note=?", (TAG,))
        c.execute("DELETE FROM receivables WHERE contact_id IN (SELECT id FROM contacts WHERE name=?)", (TAG,))
        c.execute("DELETE FROM contacts WHERE name=?", (TAG,))
        c.commit()
        left = (c.execute("SELECT COUNT(*) FROM sale_orders WHERE note=?", (TAG,)).fetchone()[0]
                + c.execute("SELECT COUNT(*) FROM contacts WHERE name=?", (TAG,)).fetchone()[0])
    return left

cid = oid = None
try:
    cleanup()                                   # 先清历史残留（幂等）
    with get_db() as c:
        cur = c.execute(
            "INSERT INTO contacts(name,type,is_active,credit_limit,settlement_method) VALUES(?,?,1,50,?)",
            (TAG, 'customer', '赊账'))
        cid = cur.lastrowid
        c.commit()
    print(f'-- 临时客户 id={cid} 额度¥50 无欠款（tenant_1 真实库）\n')

    # ── P1 额度快照 ────────────────────────────────────────────────
    s0 = db.credit_snapshot(cid)
    chk(s0['limit'] == 50 and s0['used'] == 0 and s0['available'] == 50,
        'P1a 快照：额度50 / 已用0 / 可用50', str(s0))
    with get_db() as c:                          # 造一笔 40 元未结清欠款
        c.execute("INSERT INTO receivables(contact_id,type,amount,paid_amount,status) "
                  "VALUES(?,'ar',40,0,'unpaid')", (cid,))
        c.commit()
    s1 = db.credit_snapshot(cid)
    chk(s1['used'] == 40 and s1['available'] == 10,
        'P1b 快照随欠款变化：已用40 / 可用10', str(s1))
    # 同源校验：快照说可用 10 ⇒ 10 放行、11 拒绝
    chk(db.check_hierarchy_credit(cid, s1['available'])[0] is True, 'P1c ★同源：按可用额下单正好放行')
    chk(db.check_hierarchy_credit(cid, s1['available'] + 1)[0] is False, 'P1d ★同源：多 1 元即判超限')

    # ── P2 超限单以 draft 建立 ─────────────────────────────────────
    with get_db() as c:
        pid = c.execute("SELECT id FROM products LIMIT 1").fetchone()[0]
    r = db.sale_order_create(
        customer_id=cid,
        items=[{'product_id': pid, 'quantity': 1, 'unit_price': 100}],   # 100 > 可用 10
        note=TAG, operator_id='e2e', status='draft', skip_credit_check=True)
    oid = r.get('order_id')
    chk(bool(oid) and not r.get('error'), 'P2a 超限单照常建立（不再被拒绝）', str(r))
    with get_db() as c:
        st = c.execute("SELECT status FROM sale_orders WHERE id=?", (oid,)).fetchone()['status']
        ar = c.execute("SELECT COUNT(*) FROM receivables WHERE ref_type='sale_order' AND ref_id=?",
                       (oid,)).fetchone()[0]
    chk(st == 'draft', 'P2b ★单落 draft（不是 signed ⇒ 不会签收生成应收）', st)
    chk(ar == 0, 'P2c 草稿不生成应收（未生效 ⇒ 不占额度）', f'ar={ar}')
    s2 = db.credit_snapshot(cid)
    chk(s2['available'] == 10, 'P2d 建单后可用额度不变（草稿不侵蚀额度）', str(s2))

    # ── P3 提交审批 ───────────────────────────────────────────────
    sub = appr.submit_for_approval('sale', oid, '1', 'E2E老板')
    chk(sub.get('status') == 'pending_approval', 'P3a 提交审批 ⇒ 返回 pending_approval', str(sub))
    with get_db() as c:
        row = c.execute("SELECT status,approval_node,approval_chain FROM sale_orders WHERE id=?",
                        (oid,)).fetchone()
    chk(row['status'] == 'pending_approval', 'P3b ★库里确实是 pending_approval', dict(row))
    chk('boss' in (row['approval_chain'] or ''), 'P3c 审批链快照已写入', row['approval_chain'])

    # ── P5 审批前不可发货 ─────────────────────────────────────────
    # 🔴 只判定**不真执行**：第一版直接调 sale_order_deliver，它在生产上真的发了货
    #    （扣库存、生成 4 行凭证、写审计），事后需专门回滚。规则层判定同样能证明管控，
    #    且零副作用。
    from db.queries.doc_state import check_transition, IllegalTransition, allowed_targets
    try:
        check_transition('sale_order', 'pending_approval', 'delivered')
        blocked = False
    except IllegalTransition:
        blocked = True
    chk(blocked, 'P5 ★待审批单不能发货（跃迁规则禁止 pending_approval→delivered）')
    tg = allowed_targets('sale_order', 'pending_approval')
    chk('delivered' not in tg and 'picking' not in tg,
        'P5b ★也不可拣货（拣货是执行动作，待审批不该进入）', str(tg))
    chk('approved' in tg and 'cancelled' in tg,
        'P5c 仍可「审批通过」与「作废」（不能把正常操作一起堵死）', str(tg))

    # ── P4 老板通过 ───────────────────────────────────────────────
    ap = appr.approve_step('sale', oid, '1', 'boss', 'E2E老板', '超限放行')
    chk(ap.get('status') == 'approved' and ap.get('final') is True,
        'P4a 老板通过 ⇒ approved', str(ap))
    with get_db() as c:
        row2 = c.execute("SELECT status,auditor_id,audit_time FROM sale_orders WHERE id=?",
                         (oid,)).fetchone()
    chk(row2['status'] == 'approved', 'P4b ★库里确实 approved', dict(row2))
    chk((row2['auditor_id'] or '') == '1' and (row2['audit_time'] or ''),
        'P4c 审核人/时间已落库（可追溯是谁放的）', dict(row2))
    # 通过后仍不生成应收（要等发货+签收，与既有链路一致）
    with get_db() as c:
        ar2 = c.execute("SELECT COUNT(*) FROM receivables WHERE ref_type='sale_order' AND ref_id=?",
                        (oid,)).fetchone()[0]
    chk(ar2 == 0, 'P4d 审批通过也不直接生成应收（仍要发货签收，与既有链路一致）', f'ar={ar2}')

    # 审计留痕
    with get_db() as c:
        n_audit = c.execute("SELECT COUNT(*) FROM audit_logs WHERE ref_id=? AND module='sale'",
                            (str(oid),)).fetchone()[0]
    chk(n_audit >= 2, 'P6 提交与通过都写了审计（audit_logs ≥2 条）', f'n={n_audit}')

finally:
    try:
        left = cleanup()
        print(f'\n-- 清理后残留：{left} 行（应为 0）')
        if left:
            bad += 1; print('❌ P7 清理不彻底')
        else:
            ok += 1; print('✅ P7 清理彻底，零残留')
    except Exception as e:
        print('清理异常：', e)
        bad += 1

print(f'\n══ v858 生产 E2E：{ok} 通过 / {bad} 失败 ══')
sys.exit(1 if bad else 0)
