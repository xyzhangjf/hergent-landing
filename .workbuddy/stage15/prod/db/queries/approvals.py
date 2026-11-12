# -*- coding: utf-8 -*-
"""多级可配审批流引擎（P1-2，v525）。

设计要点（与既有半埋的 `pending_approval` 状态机对齐，不重造轮子）：
- 规范状态机：draft → pending_approval(逐节点) → approved → 执行（入库/发货/confirm）。
- 每个单据类型（采购/销售/调拨/退货）在 `approval_flows` 表里存一串审批节点
  `[{role, name}, ...]`，默认单节点 `[{role:'boss'}]`。
- 提交后把当前链条快照进 `approval_chain`，`approval_node` 指向当前待审节点。
- 审批人资格：节点 role == 当前用户 role，或用户是 admin/boss（始终可终审/代审）。
- 每步写 `audit_logs`，留痕谁、第几节点、通过/驳回、备注。
- 与现有 `purchase_order_confirm` 等执行端兼容：`canReceive` 等前端判定已认 `approved`
  状态，所以终态用 `approved`（不污染既有 `confirmed`/`received` 语义）。

🚫 本文件只读自己新增的 3 列 + 1 表，不碰既有 `purchase_order_approve`/`confirm`，
   避免把历史半埋状态机搅乱。前端切换新引擎后再逐步弃用旧审核端点。
"""
import json
from db.connection import get_db, get_db_tx
from erp_db import audit_log
# 阶段 1（第 3 项）：本引擎写的是**业务表 status**，所以跃迁规则必须取自
# `doc_state`（唯一源）。原先这里自己判 `status != 'draft'`、自己报文，等于第二份状态机。
from db.queries.doc_state import (check_transition, guard_sql, status_label,
                                  IllegalTransition, set_doc_status)

# 本引擎的单据键 → doc_state 的单据键
_STATE_KEY = {
    'purchase': 'purchase_order',
    'sale': 'sale_order',
    'transfer': 'transfer_order',
    'return': 'return_order',
}

# 单据类型 → 物理表。新增类型只需在此登记。
DOC_TABLES = {
    'purchase': 'purchase_orders',
    'sale':     'sale_orders',
    'transfer': 'transfer_orders',
    'return':   'return_orders',
}
DEFAULT_FLOW = [{"role": "boss", "name": "老板审批"}]


def _jload(s, default):
    try:
        return json.loads(s) if s else default
    except Exception:
        return default


def get_flow(doc_type):
    """读当前租户的审批链；无配置则返回默认单节点老板审。"""
    t = DOC_TABLES.get(doc_type)
    if not t:
        return [dict(x) for x in DEFAULT_FLOW]
    try:
        with get_db() as db:
            r = db.execute("SELECT nodes FROM approval_flows WHERE doc_type=?", (doc_type,)).fetchone()
        if r and r[0]:
            nodes = _jload(r[0], None)
            if nodes:
                return nodes
    except Exception:
        pass
    return [dict(x) for x in DEFAULT_FLOW]


def set_flow(doc_type, nodes):
    """管理员配置审批链。nodes: [{'role','name'}, ...]，按序逐节点。"""
    if not isinstance(nodes, list) or not nodes:
        return {'error': '节点列表不能为空'}
    norm = []
    for n in nodes:
        role = (n.get('role') or '').strip()
        name = (n.get('name') or '').strip() or role
        if not role:
            continue
        norm.append({'role': role, 'name': name})
    if not norm:
        return {'error': '无有效节点（至少需要一个 role）'}
    with get_db_tx() as db:
        db.execute(
            "INSERT INTO approval_flows(doc_type,nodes,updated_at) VALUES(?,?,datetime('now','localtime')) "
            "ON CONFLICT(doc_type) DO UPDATE SET nodes=excluded.nodes, updated_at=excluded.updated_at",
            (doc_type, json.dumps(norm, ensure_ascii=False)))
        db.commit()
    return {'ok': True, 'doc_type': doc_type, 'nodes': norm}


def list_flows():
    return {dt: get_flow(dt) for dt in DOC_TABLES}


def _row(doc_type, oid):
    t = DOC_TABLES.get(doc_type)
    if not t:
        return None, '未知单据类型'
    with get_db() as db:
        cur = db.execute(
            f"SELECT id,status,COALESCE(approval_node,0) AS approval_node,approval_chain FROM {t} WHERE id=?",
            (oid,))
        row = cur.fetchone()
        if not row:
            return None, '单据不存在'
        cols = [d[0] for d in cur.description]
    return dict(zip(cols, row)), None


def _can_approve(user_role, chain, node):
    if user_role in ('admin', 'boss'):
        return True
    if not chain or not (0 <= node < len(chain)):
        return False
    return chain[node].get('role') == user_role


def submit_for_approval(doc_type, oid, operator_id='', user_name=''):
    """草稿 → 待审批（快照链条，node=0）。"""
    row, err = _row(doc_type, oid)
    if err:
        return {'error': err}
    if row['status'] != 'draft':
        return {'error': '只有草稿可以提交审核（当前是「%s」）'
                         % status_label(_STATE_KEY[doc_type], row['status'])}
    chain = get_flow(doc_type)
    # v859（T5-a）：状态写入收口到单一源。原先用 f-string 拼表名 + guard_sql，
    #   拦得住但**不留痕**（且动态表名让静态守卫看不见这条写入）。
    with get_db_tx() as db:
        try:
            set_doc_status(db, _STATE_KEY[doc_type], oid, 'pending_approval',
                           operator_id=operator_id,
                           extra_set=[('approval_node=?', [0]),
                                      ('approval_chain=?', [json.dumps(chain, ensure_ascii=False)])])
        except IllegalTransition as e:
            return {'error': '本次提交审核未生效：%s' % e}
        db.commit()
    audit_log(user_name or 'system', f'提交审批 #{oid}', doc_type, str(oid),
              '链条=' + json.dumps(chain, ensure_ascii=False))
    return {'ok': True, 'status': 'pending_approval', 'node': 0, 'chain': chain}


def approve_step(doc_type, oid, operator_id='', user_role='', user_name='', comment=''):
    """当前节点审批人通过。末节点→approved（终态，落审核人/时间）；否则 node+1。"""
    row, err = _row(doc_type, oid)
    if err:
        return {'error': err}
    if row['status'] != 'pending_approval':
        return {'error': '这张单不在待审批状态（当前是「%s」）'
                         % status_label(_STATE_KEY[doc_type], row['status'])}
    chain = _jload(row['approval_chain'], get_flow(doc_type))
    node = int(row['approval_node'] or 0)
    if not _can_approve(user_role, chain, node):
        need = chain[node].get('name') if chain and 0 <= node < len(chain) else '?'
        return {'error': f'当前节点需【{need}】审批，您无权限'}
    last = (node >= len(chain) - 1)
    # v859（T5-a）：终审走单一源（含留痕），节点号作为补充赋值。
    with get_db_tx() as db:
        if last:
            try:
                set_doc_status(db, _STATE_KEY[doc_type], oid, 'approved',
                               operator_id=operator_id,
                               extra_set=[('approval_node=?', [len(chain)])])
            except IllegalTransition as e:
                return {'error': '本次审批未生效：%s' % e}
            # 沿用既有 auditor_id / audit_time 列语义（首次写入，幂等保留）
            db.execute(
                f"UPDATE {DOC_TABLES[doc_type]} SET "
                f"auditor_id=CASE WHEN COALESCE(auditor_id,'')='' THEN ? ELSE auditor_id END, "
                f"audit_time=CASE WHEN COALESCE(audit_time,'')='' THEN datetime('now','localtime') ELSE audit_time END "
                f"WHERE id=?", (str(operator_id or ''), oid))
        else:
            db.execute(f"UPDATE {DOC_TABLES[doc_type]} SET approval_node=? WHERE id=?", (node + 1, oid))
        db.commit()
    msg = '终审通过' if last else f'第{node+1}节点通过'
    audit_log(user_name or 'system', f'{msg} #{oid}' + (f'：{comment}' if comment else ''), doc_type, str(oid),
              f'node={node}->{"approved" if last else node+1}')
    return {'ok': True, 'status': 'approved' if last else 'pending_approval',
            'node': len(chain) if last else node + 1, 'final': last}


def reject_step(doc_type, oid, operator_id='', user_role='', user_name='', reason=''):
    """当前节点审批人驳回 → 回草稿，记录驳回理由。"""
    row, err = _row(doc_type, oid)
    if err:
        return {'error': err}
    if row['status'] != 'pending_approval':
        return {'error': '这张单不在待审批状态（当前是「%s」）'
                         % status_label(_STATE_KEY[doc_type], row['status'])}
    chain = _jload(row['approval_chain'], get_flow(doc_type))
    node = int(row['approval_node'] or 0)
    if not _can_approve(user_role, chain, node):
        return {'error': '驳回需当前节点审批人操作'}
    # v859（T5-a）：驳回退回草稿也走单一源（含留痕），驳回理由作为补充赋值。
    with get_db_tx() as db:
        try:
            set_doc_status(db, _STATE_KEY[doc_type], oid, 'draft',
                           operator_id=operator_id,
                           extra_set=[('approval_node=?', [0]),
                                      ('reject_reason=?', [reason])])
        except IllegalTransition as e:
            return {'error': '本次驳回未生效：%s' % e}
        db.commit()
    audit_log(user_name or 'system', f'驳回 #{oid}' + (f'：{reason}' if reason else ''), doc_type, str(oid),
              f'node={node}')
    return {'ok': True, 'status': 'draft'}


def pending_for_user(user_role, doc_type=None):
    """当前用户待审清单（跨单据类型）。

    v859：补 `amount` / `party_name` / `reason` / `doc_date` —— 原清单只有单号与节点，
      退单没有详情页，老板点「通过」时**看不到金额和事由**，等于盲审。
      四张表的列名不统一（customer_id / supplier_id / contact_id；调拨单无金额），
      故按类型取列，缺的给中性值，**不编造**。
    """
    out = []
    types = [doc_type] if doc_type else list(DOC_TABLES.keys())
    with get_db() as db:
        for dt in types:
            t = DOC_TABLES.get(dt)
            if not t:
                continue
            # v525c：随行返回 `order_no` —— 待审清单直接显示单号，免得前端再 N 次查详情
            # （调拨单无详情页，不返回单号就只能在清单里摆一个裸 id）。四张表均有该列。
            if dt == 'purchase':
                extra = ("COALESCE(total_amount,0) AS amount, "
                         "COALESCE((SELECT name FROM contacts WHERE id=supplier_id),'') AS party_name, "
                         "'' AS reason, COALESCE(order_date,'') AS doc_date")
            elif dt == 'sale':
                extra = ("COALESCE(total_amount,0) AS amount, "
                         "COALESCE((SELECT name FROM contacts WHERE id=customer_id),'') AS party_name, "
                         "'' AS reason, COALESCE(order_date,'') AS doc_date")
            elif dt == 'return':
                extra = ("COALESCE(total_amount,0) AS amount, "
                         "COALESCE((SELECT name FROM contacts WHERE id=contact_id),'') AS party_name, "
                         "COALESCE(reason,'') AS reason, COALESCE(order_date,'') AS doc_date")
            else:  # transfer：无金额、无事由，用「调出 → 调入」当主体
                extra = ("0 AS amount, "
                         "COALESCE((SELECT name FROM warehouses WHERE id=from_warehouse_id),'') || ' → ' || "
                         "COALESCE((SELECT name FROM warehouses WHERE id=to_warehouse_id),'') AS party_name, "
                         "COALESCE(note,'') AS reason, '' AS doc_date")
            cur = db.execute(
                f"SELECT id,order_no,COALESCE(approval_node,0) AS approval_node,approval_chain,{extra} "
                f"FROM {t} WHERE status='pending_approval'"
            )
            cols = [d[0] for d in cur.description]
            for r in cur.fetchall():
                r = dict(zip(cols, r))
                chain = _jload(r['approval_chain'], get_flow(dt))
                node = int(r['approval_node'] or 0)
                if _can_approve(user_role, chain, node):
                    out.append({
                        'doc_type': dt, 'id': r['id'], 'order_no': r.get('order_no') or '', 'node': node,
                        'current_node_name': chain[node].get('name') if chain and 0 <= node < len(chain) else '',
                        'total_nodes': len(chain),
                        'amount': float(r.get('amount') or 0),
                        'party_name': r.get('party_name') or '',
                        'reason': r.get('reason') or '',
                        'doc_date': r.get('doc_date') or '',
                    })
    return out
