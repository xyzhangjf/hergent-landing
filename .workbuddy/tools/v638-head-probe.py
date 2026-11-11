import sys, os, glob, json
sys.path.insert(0, "/opt/hergent-erp")
from xlsx_stream import stream_xlsx

cands = []
for pat in ("/opt/hermes-tenants/hergent_t1/cache/documents/*.xlsx",
            "/opt/hergent-erp/data/chat_files/*/*.xlsx"):
    cands += glob.glob(pat)
cands.sort(key=lambda p: os.path.getmtime(p), reverse=True)

for p in cands[:6]:
    try:
        d = stream_xlsx(p)
    except Exception as e:
        print("ERR", p, e); continue
    for name, rows in list(d.items())[:1]:
        print("=" * 80)
        print(os.path.basename(p), "| sheet:", name, "| rows:", len(rows))
        for i, r in enumerate(rows[:9]):
            cells = ["" if c is None else str(c) for c in r]
            nonempty = sum(1 for c in cells if c.strip())
            print(" r%-2d ne=%-2d %s" % (i, nonempty, cells[:10]))
