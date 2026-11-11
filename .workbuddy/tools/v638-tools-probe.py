import asyncio, json
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

PY = "/opt/hergent-mcp-spreadsheet/venv/bin/python"
SRV = "/opt/hergent-mcp-spreadsheet/server.py"
fails = []

async def main():
    params = StdioServerParameters(command=PY, args=[SRV])
    async with stdio_client(params) as (r, w):
        async with ClientSession(r, w) as s:
            await s.initialize()
            tl = await s.list_tools()
            for t in tl.tools:
                if t.name != "spreadsheet_query":
                    continue
                props = (t.inputSchema or {}).get("properties", {})
                print("参数:", sorted(props.keys()))
                desc = t.description or ""
                for k, label in (("bys", "bys 新参数"), ("columns", "columns 新参数"),
                                 ("header_row", "header_row 新参数")):
                    ok = k in props
                    print(("PASS " if ok else "FAIL ") + label)
                    if not ok:
                        fails.append(label)
                for kw, label in (("交叉统计", "描述含「交叉统计」"),
                                  ("一次调用", "描述含「一次调用」"),
                                  ("header_row", "描述讲清表头行")):
                    ok = kw in desc
                    print(("PASS " if ok else "FAIL ") + label)
                    if not ok:
                        fails.append(label)
                print("by 描述片段:", props.get("by", {}).get("description", "")[:120])
            print("\n" + ("✅ ALL PASS" if not fails else "❌ FAIL: " + ", ".join(fails)))

asyncio.run(main())
