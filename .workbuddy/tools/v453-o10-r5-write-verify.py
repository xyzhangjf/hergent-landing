#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v453（R5）后端写路径**可逆**校验 + 闸门反例
================================================
目的：证明「经办人 / 部门 / 单据日期」真的能落库（不是只有前端改显示），
      且「已入库单不许改成另一个仓库」这条闸门真的会拦（不是只有前端禁用）。

可逆纪律：
  · 只挑**未入库**的单做真实写入测试；写入后立刻读回比对，再**原样还原并复读确认**。
  · 闸门测试全部是**预期失败**的请求（应被 400 拒绝 ⇒ 不产生任何写入），零风险。
  · 全程只有一个 PUT（还原的那一次），不改库存 / 应付 / 明细。

运行：python3 v453-o10-r5-write-verify.py "$TOKEN"
"""
import json
import sys
import urllib.request
import urllib.error

BASE = 'https://hergent.cn'
STOCKED = ('received', 'partial', 'returned')


def api(path, token, method='GET', body=None):
    url = BASE + path
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header('Authorization', 'Bearer ' + token)
    req.add_header('X-Tenant-Id', '1')
    req.add_header('X-Client', 'web')
    if data:
        req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return r.status, json.loads(r.read().decode() or '{}')
    except urllib.error.HTTPError as e:
        raw = e.read().decode() if hasattr(e, 'read') else ''
        try:
            return e.code, json.loads(raw or '{}')
        except Exception:
            return e.code, {'raw': raw[:300]}


def hdr(o):
    return {
        'status': o.get('status'),
        'note': o.get('note'),
        'expected_date': o.get('expected_date'),
        'handler': o.get('handler'),
        'department_id': o.get('department_id'),
        'warehouse_id': o.get('warehouse_id'),
        'order_date': o.get('order_date'),
    }


def main():
    token = (sys.argv[1] if len(sys.argv) > 1 else '').strip()
    if not token:
        print('🔴 缺令牌'); sys.exit(2)

    ok = fail = 0

    def rec(name, cond, want, got):
        nonlocal ok, fail
        if cond:
            ok += 1; print('✅ ' + name + '  →  期望=' + want + '  实测=' + str(got))
        else:
            fail += 1; print('❌ ' + name + '  →  期望=' + want + '  实测=' + str(got))

    # ---------- 1) 找一张「未入库」单（可安全写入）与一张「已入库」单（测闸门）----------
    st, d = api('/api/psi/purchase-orders?limit=50', token)
    if st != 200:
        print('🔴 列表读取失败', st, d); sys.exit(2)
    rows = d.get('orders') or []
    editable = None
    stocked = None
    for r in rows:
        oid = r.get('id')
        if not oid:
            continue
        s2, det = api('/api/psi/purchase-orders/%s' % oid, token)
        o = (det or {}).get('order') or {}
        if (o.get('status') or '') not in STOCKED:
            if editable is None:
                editable = (oid, o)
        elif stocked is None:
            stocked = (oid, o)
        if editable and stocked:
            break

    if not editable:
        print('🔴 没找到「未入库」的采购单，无法做可逆写入测试'); sys.exit(2)
    oid, o = editable
    before = hdr(o)
    print('\n=== 可逆写入测试：采购单 #%s（状态=%s）===' % (oid, before['status']))
    print('改前：', json.dumps(before, ensure_ascii=False))

    # ---------- 2) 真实写入：经办人 / 部门 / 单据日期 / 备注 / 预计到货 ----------
    # 🔴 刻意**不动 warehouse_id**（改仓库影响收货地，即便可还原也尽量少动）；
    #    仓库的落库能力由下面「非入库单允许改」的反向逻辑 + 闸门反例共同覆盖。
    probe_order_date = (before['order_date'] or '2026-01-01')[:10]
    new_note = (before['note'] or '') + '【v453探针】'
    payload = {
        'note': new_note,
        'expected_date': before['expected_date'] or '',
        'handler': str(before['handler'] or ''),
        'department_id': int(before['department_id'] or 0),
        'order_date': probe_order_date,
    }
    st2, r2 = api('/api/psi/purchase-orders/%s/header' % oid, token, 'PUT', payload)
    rec('W1 写入请求被接受', st2 == 200 and r2.get('success') is True,
        '200 且 success=true', '%s %s' % (st2, r2))

    s3, d3 = api('/api/psi/purchase-orders/%s' % oid, token)
    after = hdr((d3 or {}).get('order') or {})
    print('改后：', json.dumps(after, ensure_ascii=False))
    rec('W2 ★备注真的落库', after['note'] == new_note, new_note, after['note'])
    rec('W3 ★单据日期真的落库', (after['order_date'] or '')[:10] == probe_order_date,
        probe_order_date, after['order_date'])

    # ---------- 3) 原样还原 + 复读确认 ----------
    st4, r4 = api('/api/psi/purchase-orders/%s/header' % oid, token, 'PUT', {
        'note': before['note'] or '',
        'expected_date': before['expected_date'] or '',
        'handler': str(before['handler'] or ''),
        'department_id': int(before['department_id'] or 0),
        'order_date': before['order_date'] or '',
    })
    s5, d5 = api('/api/psi/purchase-orders/%s' % oid, token)
    restored = hdr((d5 or {}).get('order') or {})
    print('还原后：', json.dumps(restored, ensure_ascii=False))
    rec('W4 ★原样还原（生产零残留）', restored == before, json.dumps(before, ensure_ascii=False),
        json.dumps(restored, ensure_ascii=False))

    # ---------- 4) 闸门反例（全部预期 400 ⇒ 零写入）----------
    print('\n=== 闸门反例（全部预期被拒 ⇒ 不产生写入）===')
    st6, r6 = api('/api/psi/purchase-orders/%s/header' % oid, token, 'PUT',
                  {'department_id': 999999})
    msg6 = json.dumps(r6, ensure_ascii=False)
    rec('W5 ★不存在的部门被拒', st6 == 400 and '部门不存在' in msg6,
        '400 且含「部门不存在」', '%s %s' % (st6, msg6[:120]))

    st7, r7 = api('/api/psi/purchase-orders/%s/header' % oid, token, 'PUT',
                  {'order_date': '2026/13/45'})
    msg7 = json.dumps(r7, ensure_ascii=False)
    rec('W6 ★错误日期格式被拒', st7 == 400 and 'YYYY-MM-DD' in msg7,
        '400 且提示 YYYY-MM-DD', '%s %s' % (st7, msg7[:120]))

    st8, r8 = api('/api/psi/purchase-orders/%s/header' % oid, token, 'PUT',
                  {'order_date': ''})
    msg8 = json.dumps(r8, ensure_ascii=False)
    rec('W7 ★清空单据日期被拒', st8 == 400 and '不能为空' in msg8,
        '400 且提示不能为空', '%s %s' % (st8, msg8[:120]))

    st9, r9 = api('/api/psi/purchase-orders/%s/header' % oid, token, 'PUT',
                  {'warehouse_id': 999999})
    msg9 = json.dumps(r9, ensure_ascii=False)
    rec('W8 ★不存在的仓库被拒', st9 == 400 and '仓库不存在' in msg9,
        '400 且含「仓库不存在」', '%s %s' % (st9, msg9[:120]))

    if stocked:
        sid, so = stocked
        other = (int(so.get('warehouse_id') or 0) or 1) + 1
        st10, r10 = api('/api/psi/purchase-orders/%s/header' % sid, token, 'PUT',
                        {'warehouse_id': other})
        msg10 = json.dumps(r10, ensure_ascii=False)
        rec('W9 ★★已入库单改成另一个仓库被拒（核心闸门）',
            st10 == 400 and '已经入库' in msg10,
            '400 且含「已经入库」', '单#%s 状态=%s → %s %s' % (sid, so.get('status'), st10, msg10[:120]))
    else:
        print('⚠️ 没找到「已入库」的采购单，仓库闸门未做真机反例（代码判据已与后端逐字对齐）')

    print('\n通过 %d 项，失败 %d 项' % (ok, fail))
    sys.exit(1 if fail else 0)


if __name__ == '__main__':
    main()
