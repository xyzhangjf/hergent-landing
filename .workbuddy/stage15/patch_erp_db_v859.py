#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v859 一次性补丁：把 erp_db.py 里 9 处裸写状态收口到 set_doc_status。

按行区间替换（自下而上，避免行号漂移），缩进自动沿用被替换区首行。
运行后必须 py_compile + state-write-guard 复验。
"""
import io

PATH = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/stage15/prod/erp_db.py'

# (start, end, [body lines without indent])  —— 1-indexed，闭区间
PATCHES = [
    # 9. AI 撤销：采购单作废
    (21342, 21347, [
        "from db.queries.doc_state import set_doc_status as _set_st, IllegalTransition as _Illegal",
        "try:",
        "    _set_st(db, 'purchase_order', oid, 'cancelled')",
        "except _Illegal:",
        "    return {\"success\": False, \"detail\": \"采购单刚被别人改过状态，本次撤销未生效，请刷新后重试\"}",
    ]),
    # 8. 退货退款
    (18354, 18361, [
        "from db.queries.doc_state import set_doc_status as _set_st, IllegalTransition as _Illegal",
        "try:",
        "    _set_st(db, 'return_order', rma_id, 'refunded')",
        "except _Illegal as _e:",
        "    raise ValueError(\"不能退款（已退款的不重复退）：%s\" % _e)",
    ]),
    # 7. 退货处置
    (18277, 18284, [
        "from db.queries.doc_state import set_doc_status as _set_st, IllegalTransition as _Illegal",
        "try:",
        "    _set_st(db, 'return_order', rma_id, 'dispositioned')",
        "except _Illegal as _e:",
        "    raise ValueError(\"不能执行处置：%s\" % _e)",
    ]),
    # 6. RMA 驳回
    (18219, 18226, [
        "from db.queries.doc_state import set_doc_status as _set_st, IllegalTransition as _Illegal",
        "try:",
        "    _set_st(db, 'return_order', rma_id, 'rejected')",
        "except _Illegal as _e:",
        "    raise ValueError(\"不能驳回（只有草稿可以）：%s\" % _e)",
    ]),
    # 5. 调拨完成
    (16311, 16311, [
        "from db.queries.doc_state import set_doc_status as _set_st",
        "_set_st(db, 'transfer_order', tid, 'completed', operator_id=operator_id,",
        "        extra_set=[('operator_id=?', [operator_id])])",
    ]),
    # 4. 生成拣货单 → picking（批量打印场景：非草稿单原实现静默放过，此处保持不打断）
    (5363, 5363, [
        "from db.queries.doc_state import set_doc_status as _set_st, IllegalTransition as _Illegal",
        "try:",
        "    _set_st(db, 'sale_order', oid, 'picking')",
        "except _Illegal as _e:",
        "    # 原实现 rowcount=0 静默放过（拣货单照出、状态不动）——保持不打断批量打印，",
        "    # 但把原因记进日志，不再无声。",
        "    logging.getLogger(\"hergent\").debug(\"拣货未改状态 %s: %s\", oid, _e)",
    ]),
    # 3. AI 撤销：采购单作废（回滚）
    (3496, 3501, [
        "from db.queries.doc_state import set_doc_status as _set_st, IllegalTransition as _Illegal",
        "try:",
        "    _set_st(db, 'purchase_order', ref_id, 'cancelled')",
        "except _Illegal:",
        "    return False, \"这张单刚被别人改过状态，本次回滚未生效，请刷新后重试\"",
    ]),
    # 2. AI 撤销：销售单作废（回滚）
    (3464, 3469, [
        "from db.queries.doc_state import set_doc_status as _set_st, IllegalTransition as _Illegal",
        "try:",
        "    _set_st(db, 'sale_order', ref_id, 'cancelled')",
        "except _Illegal:",
        "    return False, \"这张单刚被别人改过状态，本次回滚未生效，请刷新后重试\"",
    ]),
    # 1. 装箱发货（tab 缩进区块，放最后便于校验）
    (8512, 8520, [
        "from db.queries.doc_state import set_doc_status as _set_st, IllegalTransition as _Illegal",
        "_sid = slip[\"sale_order_id\"]",
        "try:",
        "    _set_st(db, 'sale_order', _sid, 'delivered')",
        "except _Illegal as _e:",
        "    return {\"error\": \"销售单不能装箱发货：%s\" % _e}",
    ]),
]


def main():
    with io.open(PATH, encoding='utf-8') as f:
        lines = f.read().splitlines()
    # 自下而上应用
    for start, end, body in sorted(PATCHES, key=lambda p: -p[0]):
        head = lines[start - 1]
        indent = head[:len(head) - len(head.lstrip())]
        new = [indent + b if b else '' for b in body]
        old = lines[start - 1:end]
        # 安全校验：区间首行必须含 guard_sql/_gsql 或 db.execute，否则拒绝（防止行号漂移改错地方）
        assert any(('guard_sql' in l or '_gsql' in l or 'db.execute' in l) for l in old), \
            'patch@%d 区间内容不符：%r' % (start, old[:2])
        lines[start - 1:end] = new
        print('patched %d-%d (%d→%d 行)' % (start, end, len(old), len(new)))
    with io.open(PATH, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')
    print('done, total lines =', len(lines))


if __name__ == '__main__':
    main()
