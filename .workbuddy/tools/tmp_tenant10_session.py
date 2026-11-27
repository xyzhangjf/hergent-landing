#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""临时注入/删除 tenant_10 demo_boss(user 4) 的验证会话，仅用于 API 可见性核验。
用法: python3 tmp_tenant10_session.py add | del
产出 token 到 /tmp/tenant10_verify.token。会话 5 分钟过期，用完即删。"""
import sqlite3, sys, uuid, datetime, os
ERP = "/opt/hergent-erp"
TOKF = "/tmp/tenant10_verify.token"
op = sys.argv[1] if len(sys.argv) > 1 else ""
mc = sqlite3.connect(os.path.join(ERP, "erp.db"))
if op == "add":
    tok = uuid.uuid4().hex + uuid.uuid4().hex
    now = datetime.datetime.now()
    mc.execute("INSERT INTO sessions(token,user_id,created_at,expires_at,last_activity) "
               "VALUES(?,?,?,?,?)",
               (tok, 4, now.isoformat(timespec="seconds"),
                (now + datetime.timedelta(minutes=5)).isoformat(timespec="seconds"),
                now.isoformat(timespec="seconds")))
    mc.commit()
    open(TOKF, "w").write(tok)
    print("added token for user 4")
elif op == "del":
    if os.path.exists(TOKF):
        tok = open(TOKF).read().strip()
        n = mc.execute("DELETE FROM sessions WHERE token=?", (tok,)).rowcount
        mc.commit()
        os.remove(TOKF)
        print("deleted sessions rows:", n)
    else:
        print("no token file")
else:
    print("usage: add|del"); sys.exit(2)
mc.close()
