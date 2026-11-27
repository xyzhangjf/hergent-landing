#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v980 敏感字段审批闸 · 后端端到端验证（在服务器上跑，打 127.0.0.1:8700）

覆盖：
  A. boss 改敏感字段 ⇒ 直接生效，不入队
  B. sales 改 ⇒ 入库的仍是旧值 + 队列里出现 pending（这是整套东西的核心：
     "待审期间库里必须是旧值"，否则审批变成事后追认）
  C. 重复提交同一字段 ⇒ 旧请求自动 superseded，不堆一串
  D. boss 通过 ⇒ 值真正落库 + 走 contact_update（有 entity_change_logs 留痕）
  E. 前提过期 ⇒ approve 返回 409 STALE_REQUEST，且不覆盖别人的新值
  F. 非 admin 不能审批（403）
  G. 非 admin 的列表只看得到自己提的
  H. 收尾还原：把测试客户的三个字段恢复原状、清掉测试请求
"""
import json
import sqlite3
import sys
import urllib.error
import urllib.request

BASE = 'http://127.0.0.1:8700'
ERP = '/opt/hergent-erp/erp.db'
T1 = '/opt/hergent-erp/tenant_1.db'
CID = 2214                      # 众享供应链（测试前 credit_limit=0 / 现结）
BOSS_UID = 2
SALES_UID = 999899              # 刘小顶（sales，tenant 1 member）

ok_n = 0
bad_n = 0


def A(label, cond, extra=''):
    global ok_n, bad_n
    if cond:
        ok_n += 1
        print('  ✅', label)
    else:
        bad_n += 1
        print('  ❌', label, extra)


def mk_session(uid):
    c = sqlite3.connect(ERP)
    t = 'V980A%d%s' % (uid, __import__('secrets').token_hex(8))
    c.execute("INSERT INTO sessions(token,user_id,created_at,expires_at,last_activity) "
              "VALUES(?,?,datetime('now','localtime'),datetime('now','localtime','+4 hours'),datetime('now','localtime'))",
              (t, uid))
    c.commit()
    c.close()
    return t


def call(path, token, method='GET', body=None):
    req = urllib.request.Request(BASE + path, method=method)
    req.add_header('Cookie', 'erp_token=%s; csrf_token=abc980; hergent_tenant=1' % token)
    req.add_header('X-CSRF-Token', 'abc980')
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req, data) as r:
            return r.status, json.loads(r.read().decode() or '{}')
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        try:
            return e.code, json.loads(raw or '{}')
        except Exception:
            return e.code, {'raw': raw}


def contact_row():
    c = sqlite3.connect('file:%s?mode=ro' % T1, uri=True)
    r = c.execute("SELECT credit_limit,credit_days,settlement_method FROM contacts WHERE id=?", (CID,)).fetchone()
    c.close()
    return r


def reset_data():
    """只复位客户数据与请求队列 —— **不动 session**。
    早先 A 步之后调了这个（当时还兼删会话），结果后面每一步都 401：
    boss 的会话被自己删掉了，测试看起来像"接口挂了"。"""
    c = sqlite3.connect(T1)
    c.execute("UPDATE contacts SET credit_limit=0, credit_days=0, settlement_method='现结' WHERE id=?", (CID,))
    # 表是接口首次调用时惰性建的 ⇒ 脚本第一轮进来可能还不存在（手工幂等补一次）
    c.execute("CREATE TABLE IF NOT EXISTS contact_change_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, "
              "contact_id INTEGER NOT NULL, field_name TEXT NOT NULL, old_value TEXT DEFAULT '', "
              "new_value TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', requested_by TEXT DEFAULT '', "
              "requested_by_id INTEGER DEFAULT 0, requested_at TEXT DEFAULT (datetime('now','localtime')), "
              "reviewed_by TEXT DEFAULT '', reviewed_at TEXT, review_note TEXT DEFAULT '')")
    c.execute("DELETE FROM contact_change_requests WHERE contact_id=?", (CID,))
    c.commit()
    c.close()


def cleanup():
    reset_data()
    m = sqlite3.connect(ERP)
    m.execute("DELETE FROM sessions WHERE token LIKE 'V980A%'")
    m.commit()
    m.close()


def main():
    cleanup()
    boss = mk_session(BOSS_UID)
    sales = mk_session(SALES_UID)
    print('测试客户 %d 初始值: %s' % (CID, contact_row()))

    print('\nA. boss 改 ⇒ 直接生效')
    st, r = call('/api/contacts/%d' % CID, boss, 'PUT',
                 {'credit_limit': 1234, 'settlement_method': '赊账'})
    A('PUT 200', st == 200, (st, r))
    A('没有 pending 字段（boss 不需要审批）', not r.get('pending'), r)
    row = contact_row()
    A('库里已生效（1234 / 赊账）', row[0] == 1234 and row[2] == '赊账', row)
    reset_data()                      # 只复位数据；会话要留到最后一刻

    print('\nB. sales 改 ⇒ 库里保持旧值 + 入队')
    st, r = call('/api/contacts/%d' % CID, sales, 'PUT',
                 {'credit_limit': 5000, 'settlement_method': '赊账', 'note': 'sales改备注（非敏感，应直接生效）'})
    A('PUT 200', st == 200, (st, r))
    pend = r.get('pending') or []
    A('返回 2 条 pending（信用额度 + 结算方式）', len(pend) == 2, pend)
    A('message 里点了字段名', '信用额度' in (r.get('message') or ''), r.get('message'))
    row = contact_row()
    A('🔴 库里仍是旧值（0 / 现结）—— 待审期间不许生效', row[0] == 0 and row[2] == '现结', row)
    c = sqlite3.connect('file:%s?mode=ro' % T1, uri=True)
    note = c.execute("SELECT note FROM contacts WHERE id=?", (CID,)).fetchone()[0]
    A('非敏感字段照常保存了（note）', 'sales改备注' in (note or ''), note)
    c.close()

    print('\nC. 重复提交 ⇒ 旧请求 superseded')
    call('/api/contacts/%d' % CID, sales, 'PUT', {'credit_limit': 8000})
    c = sqlite3.connect('file:%s?mode=ro' % T1, uri=True)
    rows = c.execute("SELECT new_value,status FROM contact_change_requests "
                     "WHERE contact_id=? AND field_name='credit_limit' ORDER BY id", (CID,)).fetchall()
    c.close()
    A('只有 1 条 pending，且值是最新的 8000',
      [x for x in rows if x[1] == 'pending'] == [('8000', 'pending')], rows)
    A('旧的 5000 被标 superseded', ('5000', 'superseded') in rows, rows)

    print('\nD. boss 通过 ⇒ 真落库 + 留痕')
    st, lst = call('/api/contact-approvals?status=pending', boss)
    A('boss 能看到待审列表', st == 200 and len(lst.get('items') or []) >= 1, (st, lst if st != 200 else ''))
    A('列表里带客户名与中文字段名',
      all(i.get('contact_name') and i.get('field_label') for i in lst.get('items') or []), lst)
    rid = [i for i in lst['items'] if i['field_name'] == 'credit_limit'][0]['id']
    st, ap = call('/api/contact-approvals/%d/approve' % rid, boss, 'POST', {})
    A('approve 200', st == 200, (st, ap))
    A('库里 credit_limit 变成 8000', contact_row()[0] == 8000, contact_row())
    c = sqlite3.connect('file:%s?mode=ro' % T1, uri=True)
    log = c.execute("SELECT COUNT(*) FROM entity_change_logs WHERE entity_type='contact' AND entity_id=? "
                    "AND field_name='credit_limit'", (CID,)).fetchone()[0]
    c.close()
    A('走了 contact_update ⇒ entity_change_logs 有 credit_limit 留痕', log >= 1, 'log 行数=%d' % log)

    print('\nE. 前提过期 ⇒ 409，不覆盖别人的新值')
    # ⚠️ 必须用「有两个以上取值」的字段来制造冲突：settlement_method 只有现结/赊账，
    #    老板"改回现结"时值没变化 ⇒ 压根不写库 ⇒ 造不出"前提已变"。
    call('/api/contacts/%d' % CID, sales, 'PUT', {'credit_limit': 6600})   # 当前 8000 ⇒ pending(old=8000)
    c = sqlite3.connect('file:%s?mode=ro' % T1, uri=True)
    rid2 = c.execute("SELECT id FROM contact_change_requests WHERE contact_id=? AND field_name='credit_limit' "
                     "AND status='pending'", (CID,)).fetchone()[0]
    c.close()
    call('/api/contacts/%d' % CID, boss, 'PUT', {'credit_limit': 999})     # 老板期间自己改掉了
    st, r = call('/api/contact-approvals/%d/approve' % rid2, boss, 'POST', {})
    A('返回 409', st == 409, (st, r))
    A('带 STALE_REQUEST 与当前值', r.get('code') == 'STALE_REQUEST' and 'current' in r, r)
    A('没有把 6600 硬写进去（仍是老板的 999）', contact_row()[0] == 999, contact_row())

    print('\nF. 非 admin 不能审批')
    st, r = call('/api/contact-approvals/%d/approve' % rid2, sales, 'POST', {})
    A('sales 审批被拒（403）', st == 403, (st, r))
    A('被拒后请求仍是 pending（没被误判成已处理）',
      sqlite3.connect('file:%s?mode=ro' % T1, uri=True)
        .execute("SELECT status FROM contact_change_requests WHERE id=?", (rid2,)).fetchone()[0] == 'pending')

    print('\nG. 非 admin 列表只看自己提的')
    st, lst = call('/api/contact-approvals?status=pending', sales)
    A('sales 能看到列表', st == 200, (st,))
    A('can_approve=false', lst.get('can_approve') is False, lst.get('can_approve'))
    A('列表里的都是自己提的', all(i.get('requested_by') == '刘小顶' for i in lst.get('items') or []),
      [i.get('requested_by') for i in lst.get('items') or []])

    print('\nH. 还原')
    cleanup()
    A('客户三个字段已恢复（0 / 0 / 现结）', contact_row() == (0.0, 0, '现结'), contact_row())
    c = sqlite3.connect('file:%s?mode=ro' % T1, uri=True)
    n = c.execute("SELECT COUNT(*) FROM contact_change_requests WHERE contact_id=?", (CID,)).fetchone()[0]
    c.close()
    A('测试请求已清空', n == 0, n)

    print('\n结果：%d 通过 / %d 失败' % (ok_n, bad_n))
    return 1 if bad_n else 0


if __name__ == '__main__':
    sys.exit(main())
