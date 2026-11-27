#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v910b 补丁 —— 清掉「清单快照」里残留的旧条码（v910 只清了商品档案，漏了快照）

为什么必须补：
  summary 下发的条码是 `COALESCE(NULLIF(p.barcode,''), r.barcode)` —— **档案空码时
  回退到清单快照**（erp_db.py::forecast_submission_summary）。v910 把 26 个重复档的
  档案条码清空后，这些商品在历史各期清单里仍留着旧码 ⇒ 网格上照样显示、看着像没修。
  这正是 v908 踩过的同一族坑（改条码必须连快照一起改）。

用法：
  python3 v910b-snapshot-barcode.py --plan
  python3 v910b-snapshot-barcode.py --apply
"""
import sqlite3, sys, os, time

DB = '/opt/hergent-erp/tenant_1.db'
BK_DIR = '/opt/hergent-erp/_backup'
PLAN = '--plan' in sys.argv
TS = time.strftime('%Y%m%d-%H%M%S')

# 与 v910 的 CLEAR_MAIN 完全同源：pid → 已从档案清掉的那个码
PIDS = {
    1335: '8003', 1336: '8003', 1337: '8003', 1338: '8003',
    1390: '6922577700227', 1398: '6922577700227',
    1359: '6922577743071', 1360: '6922577743071',
    1160: '6923061002988',
    1639: '6923644201524',
    1646: '6923644230098',
    1256: '6934665010521',
    1257: '6934665010545',
    2450: '6934665091254',
    2449: '6934665093944',
    2448: '6934665094026',
    1465: '6934665096808',
    1616: '6943442987871',
    1638: '6970618572487', 1648: '6970618572746', 1647: '6970618572753',
    1644: '6970618572784', 1643: '6970618572814', 1640: '6970618573019',
    1637: '6970618573279', 1636: '6970618573309',
}


def main():
    c = sqlite3.connect(DB if not PLAN else 'file:%s?mode=ro' % DB, uri=PLAN, timeout=30)
    cur = c.cursor()

    print('【预检】目标：落在「清单快照」里、且等于已清掉那个码的行')
    targets = []      # (row_id, pid, barcode, period_id)
    for pid, bc in PIDS.items():
        # 前置条件：档案里这个码确实已经空了（否则说明 v910 没生效，不该清快照）
        r = cur.execute('SELECT barcode FROM products WHERE id=?', (pid,)).fetchone()
        if r is None:
            print('  ⚠ pid=%s 档案不存在，跳过', pid)
            continue
        if (r[0] or '').strip():
            print('  ✗ 中止：pid=%s 档案里仍有条码 %r —— v910 未生效？' % (pid, r[0]))
            return 2
        rows = cur.execute("""SELECT id, period_id, barcode FROM forecast_import_products
                              WHERE product_id=? AND TRIM(COALESCE(barcode,''))<>''""", (pid,)).fetchall()
        for row in rows:
            if (row[2] or '').strip() != bc:
                print('  ✗ 中止：row=%s 快照码 %r 与预期 %r 不同' % (row[0], row[2], bc))
                return 2
            targets.append((row[0], pid, row[2], row[1]))
    print('  待清行数 = %d（涉及 %d 个商品）' % (len(targets), len({t[1] for t in targets})))
    per = {}
    for t in targets:
        per[t[1]] = per.get(t[1], 0) + 1
    for pid, n in sorted(per.items(), key=lambda x: -x[1]):
        print('     pid=%-5d %d 行' % (pid, n))

    # 反向保护：清完会不会让某商品「全期无码」且它本来唯一持有该码？
    print('\n【保护检查】每个码清空后，是否还有其它活跃档案持有它')
    for pid, bc in PIDS.items():
        others = cur.execute("SELECT id, name FROM products WHERE TRIM(barcode)=? AND id<>?",
                             (bc, pid)).fetchall()
        if not others:
            print('  ⚠ 码 %s 清空后全库无主（该码从此扫不出）—— pid=%s 那组两个商品共码，属预期' % (bc, pid))
        else:
            print('  ✓ 码 %-14s 仍归 pid=%s' % (bc, [o[0] for o in others]))

    if PLAN:
        print('\n===== PLAN 模式：不写库 =====')
        return 0

    os.makedirs(BK_DIR, exist_ok=True)
    bk = '%s/tenant_1.pre-v910b-snapshot-%s.db' % (BK_DIR, TS)
    src = sqlite3.connect(DB); dst = sqlite3.connect(bk); src.backup(dst); dst.close(); src.close()
    print('\n【备份】%s (%.1f MB)' % (bk, os.path.getsize(bk) / 1048576))

    c = sqlite3.connect(DB, timeout=30)
    cur = c.cursor()
    cur.execute('BEGIN IMMEDIATE')
    try:
        n = 0
        for row_id, pid, bc, period in targets:
            cur.execute("UPDATE forecast_import_products SET barcode=NULL "
                        "WHERE id=? AND product_id=? AND barcode=?", (row_id, pid, bc))
            if cur.rowcount != 1:
                raise RuntimeError('清快照影响行数异常 row=%s' % row_id)
            n += 1
        c.commit()
        print('✓ 已清 %d 行快照条码，事务提交' % n)
    except Exception as e:
        c.rollback()
        print('✗ 已回滚：%r\n  备份在 %s' % (e, bk))
        return 3

    print('\n【验证】')
    left = 0
    for pid, bc in PIDS.items():
        left += cur.execute("""SELECT COUNT(*) FROM forecast_import_products
                               WHERE product_id=? AND TRIM(COALESCE(barcode,''))<>''""", (pid,)).fetchone()[0]
    print('  残留快照旧码 = %d %s' % (left, '✓' if left == 0 else '✗'))
    # 全库再扫一遍「快照码在档案里找不到主人」的孤儿显示
    orphan = cur.execute("""
        SELECT COUNT(*) FROM forecast_import_products r
        WHERE TRIM(COALESCE(r.barcode,''))<>''
          AND NOT EXISTS (SELECT 1 FROM products p WHERE TRIM(COALESCE(p.barcode,''))=TRIM(r.barcode))
    """).fetchone()[0]
    print('  全库「快照码无档案主人」的行 = %d（历史快照允许存在，仅提示）' % orphan)
    c.close()
    return 0 if left == 0 else 4


if __name__ == '__main__':
    sys.exit(main())
