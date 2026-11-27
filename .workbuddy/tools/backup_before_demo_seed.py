#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""固化演示数据前的一致性备份：用 SQLite backup() 做页级快照（不用 cp，避免 WAL 撕裂）。
产出带时间戳的备份目录 + 指纹清单，供回滚与核验。只读生产数据，不改任何一行。"""
import sqlite3, os, hashlib, json, datetime
ERP = "/opt/hergent-erp"
STAMP = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
BK = os.path.join(ERP, "backups", "pre-demo-seed-" + STAMP)
os.makedirs(BK, exist_ok=True)

def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()

def table_counts(path):
    c = sqlite3.connect("file:%s?mode=ro" % path, uri=True)
    n = {}
    for (t,) in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"):
        try:
            n[t] = c.execute('SELECT COUNT(*) FROM "%s"' % t).fetchone()[0]
        except Exception:
            n[t] = "ERR"
    c.close()
    return n

manifest = {"stamp": STAMP, "files": {}}
for name in ("erp.db", "tenant_10.db"):
    src = os.path.join(ERP, name)
    dst = os.path.join(BK, name)
    s = sqlite3.connect("file:%s?mode=ro" % src, uri=True)
    d = sqlite3.connect(dst)
    try:
        s.backup(d)          # 页级一致快照，含未 checkpoint 的 WAL 内容
    finally:
        d.close(); s.close()
    manifest["files"][name] = {
        "sha256": sha256(dst),
        "tables": len(table_counts(dst)),
    }

# 记录回滚关键事实：tenant_10 readonly 状态（主库）
mc = sqlite3.connect("file:%s?mode=ro" % os.path.join(ERP, "erp.db"), uri=True)
mc.row_factory = sqlite3.Row
r = mc.execute("SELECT id, name, readonly FROM tenants WHERE id=10").fetchone()
manifest["tenant_10_readonly_before"] = int(r["readonly"]) if r else None
mc.close()
manifest["tenant_10_table_counts_after_backup"] = table_counts(os.path.join(BK, "tenant_10.db"))

mp = os.path.join(BK, "manifest.json")
with open(mp, "w") as f:
    json.dump(manifest, f, ensure_ascii=False, indent=2)
print(json.dumps({
    "ok": True, "backup_dir": BK,
    "erp_sha256": manifest["files"]["erp.db"]["sha256"],
    "tenant10_sha256": manifest["files"]["tenant_10.db"]["sha256"],
    "tenant10_readonly": manifest["tenant_10_readonly_before"],
    "manifest": mp,
}, ensure_ascii=False))
