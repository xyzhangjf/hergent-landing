#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""档案重复列口径探查（只读）。逐组统计非空行数与样本值，判定哪一列是"正式列"。
用法：python3 contact-dup-probe.py /opt/hergent-erp/tenant_1.db
"""
import sys
import sqlite3

DB = sys.argv[1] if len(sys.argv) > 1 else "tenant_1.db"

GROUPS = [
    ("等级", ["level", "grade", "price_level"]),
    ("执照名称", ["license_name", "biz_license", "business_license"]),
    ("经营业态", ["business_format", "business_type", "industry"]),
    ("片区", ["region", "sales_region"]),
    ("状态", ["status", "is_active", "store_status"]),
    ("POS机", ["pos_usage", "pos_status"]),
    ("冰箱冰柜", ["refrigerator_count", "freezer_count"]),
    ("专属/服务员工", ["dedicated_employee_id", "service_employee_id", "service_employee", "assigned_salesperson"]),
    ("默认仓库", ["default_warehouse_id", "default_warehouse"]),
    ("线路", ["route_designated", "assigned_route", "delivery_route"]),
    ("食品许可", ["food_license_no", "food_license"]),
    ("备注", ["remark1", "remark2", "note", "note2"]),
    ("助记码", ["mnemonic", "pinyin", "pinyin_first"]),
    ("联系电话", ["phone", "phone2", "boss_phone"]),
    ("客户编码", ["code", "business_no"]),
    ("地址", ["address", "province", "city", "district", "floor"]),
]


def is_empty(col, v):
    if v is None:
        return True
    if isinstance(v, str) and v.strip() == "":
        return True
    # 数值型 0 视为未填（仅对明确的计数/额度列）
    if col in ("refrigerator_count", "freezer_count", "credit_limit", "is_active") and v in (0, "0"):
        return True
    return False


def main():
    c = sqlite3.connect("file:%s?mode=ro" % DB, uri=True)
    c.row_factory = sqlite3.Row
    total = c.execute("SELECT COUNT(*) FROM contacts").fetchone()[0]
    print("contacts 总行数: %d" % total)
    print("=" * 78)

    cols_present = {r[1] for r in c.execute("PRAGMA table_info(contacts)").fetchall()}
    for title, cols in GROUPS:
        print("\n【%s】" % title)
        for col in cols:
            if col not in cols_present:
                print("  %-24s 列不存在" % col)
                continue
            rows = c.execute("SELECT [%s] AS v FROM contacts" % col).fetchall()
            filled = collections_count(rows, col)
            # 样本：出现最多的 3 个值
            tops = {}
            for r in rows:
                v = r["v"]
                if is_empty(col, v):
                    continue
                k = str(v)[:20]
                tops[k] = tops.get(k, 0) + 1
            top3 = sorted(tops.items(), key=lambda x: -x[1])[:3]
            sample = " / ".join("%s(%d)" % (k, n) for k, n in top3) or "-"
            print("  %-24s 非空 %4d / %d (%5.1f%%)   样本: %s"
                  % (col, filled, total, filled * 100.0 / max(total, 1), sample))

    print("\n" + "=" * 78)
    print("【附件表】")
    try:
        n = c.execute("SELECT COUNT(*) FROM attachments").fetchone()[0]
        print("  attachments 行数: %d" % n)
        for r in c.execute("SELECT ref_type, COUNT(*) n FROM attachments GROUP BY ref_type").fetchall():
            print("    %s: %d" % (r["ref_type"], r["n"]))
    except Exception as e:
        print("  查询失败: %s" % e)

    print("\n【关键：等级三列的交叉一致性】")
    try:
        rows = c.execute(
            "SELECT level a, grade b, price_level c FROM contacts"
        ).fetchall()
        both = same = 0
        for r in rows:
            a, b, cc = (r["a"], r["b"], r["c"])
            fa = not is_empty("level", a)
            fb = not is_empty("grade", b)
            if fa and fb:
                both += 1
                if str(a).strip() == str(b).strip():
                    same += 1
        print("  level 与 grade 同时有值 %d 行，其中相同 %d 行，不同 %d 行"
              % (both, same, both - same))
    except Exception as e:
        print("  失败: %s" % e)


def collections_count(rows, col):
    n = 0
    for r in rows:
        if not is_empty(col, r["v"]):
            n += 1
    return n


if __name__ == "__main__":
    main()
