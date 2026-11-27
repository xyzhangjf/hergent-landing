import openpyxl

p = "/Users/zhangjunfeng/Documents/证照/福宝商贸-2026年9月工资表-v6.xlsx"
wb_f = openpyxl.load_workbook(p, data_only=False)  # 公式
wb_v = openpyxl.load_workbook(p, data_only=True)   # 计算值

print("SHEETS:", wb_f.sheetnames)

for sname in [wb_f.sheetnames[0], wb_f.sheetnames[5]]:
    print("=" * 100)
    print("SHEET:", sname)
    sf = wb_f[sname]
    sv = wb_v[sname]
    print("dims rows=%d cols=%d" % (sf.max_row, sf.max_column))
    for r in range(1, min(6, sf.max_row) + 1):
        parts = []
        for c in range(1, sf.max_column + 1):
            f = sf.cell(r, c).value
            v = sv.cell(r, c).value
            coord = sf.cell(r, c).coordinate
            s = "%s=%r" % (coord, f)
            if f != v:
                s += " [v=%r]" % (v,)
            parts.append(s)
        print("ROW %d: %s" % (r, " | ".join(parts)))
