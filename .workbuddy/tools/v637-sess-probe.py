import sqlite3, json, datetime
DB = "/opt/hergent-erp/erp.db"
c = sqlite3.connect(DB)
c.row_factory = sqlite3.Row
tabs = [r[0] for r in c.execute("select name from sqlite_master where type='table' and (name like '%session%' or name like '%ai_%')")]
print("TABLES:", tabs)

for t in ("sessions",):
    if t not in tabs:
        continue
    cols = [r[1] for r in c.execute("pragma table_info(%s)" % t)]
    print("COLS", t, cols)
    rows = list(c.execute("select * from %s order by updated_at desc limit 40" % t))
    for r in rows:
        d = dict(r)
        msgs = d.get("messages") or ""
        try:
            n = len(json.loads(msgs)) if msgs else 0
        except Exception:
            n = -1
        print("|".join([
            str(d.get("session_id") or d.get("id")),
            "role=" + repr(d.get("role_id")),
            "upd=" + str(d.get("updated_at")),
            "created=" + str(d.get("created_at")),
            "msgs=%d" % n,
            "title=" + str(d.get("title"))[:40],
        ]))
