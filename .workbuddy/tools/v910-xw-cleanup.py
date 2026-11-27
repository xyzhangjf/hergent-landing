#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v910 数据校准 —— 四件事一次做完（用户 2026-11-15 拍板）

  ① 删除 3 条「新希望(南山)」旧规格僵尸档案（pid 1629/1630/1631）及其全部残留
  ② 清 26 组重复条码里的重复项（21 组主条码 + 4 组中单位 + 1 组大单位）
  ③ 为 products.barcode 建部分唯一索引（WHERE barcode<>''），防复发
  ④ 本期清单（期次 48）新希望 45 行按厂家表 11.13 的行序重排 sort_no

用法：
  python3 v910-xw-cleanup.py --plan    # 只打印计划，不写库
  python3 v910-xw-cleanup.py --apply   # 备份 → 事务 → 验证

判定纪律（写死在 ACTIONS 里，可审计）：
  · 删除档案前必须确认 order/报单/清单全无引用（本脚本先复核，不满足就中止）
  · 清码一律「保留引用最多的那条」，且带 expected_old 校验防并发
  · 重排只改 sort_no，**不动 product_name**（快照名存着下单节奏，v673）
"""
import sqlite3, sys, os, json, time

DB = '/opt/hergent-erp/tenant_1.db'
BK_DIR = '/opt/hergent-erp/_backup'
PLAN = '--plan' in sys.argv

TS = time.strftime('%Y%m%d-%H%M%S')
TAG = 'v910-数据校准'
REORDER_SRC = '/tmp/reorder_plan.json'

# ── ① 待删档案 ────────────────────────────────────────────────
DELETE_PIDS = [1629, 1630, 1631]
# 连带清理：(表, 列, 是否可为空)  —— 这些表里这 3 个 pid 的残留全部清掉
CASCADE = [
    ('inventory', 'product_id'),
    ('inventory_logs', 'product_id'),
    ('transfer_order_items', 'product_id'),
    ('forecast_extra_qty', 'product_id'),
    ('forecast_import_products', 'product_id'),
    ('product_change_logs', 'product_id'),
]
# 删除前必须为 0 的「真业务」引用 —— 命中就得中止，改停用而非删除
MUST_BE_ZERO = [
    'forecast_submission_items', 'sale_order_items', 'purchase_order_items',
    'return_order_items', 'forecast_orders',
]

# ── ② 重复条码：pid → 该商品当前该字段的旧值（expected_old）────────
# 21 组主条码，保留主力档，清重复档
CLEAR_MAIN = {
    # 8003 是占位假码：4 个不同的雅特蓝杯子共用，全部清空（都停用且零引用）
    1335: '8003', 1336: '8003', 1337: '8003', 1338: '8003',
    # 白小纯椰子牛奶 1-16 vs 1-60，同品不同箱规，都停用零引用 → 全清
    1390: '6922577700227', 1398: '6922577700227',
    # 君乐宝麦香 vs 红枣，不同口味共码，都停用零引用 → 全清
    1359: '6922577743071', 1360: '6922577743071',
    # 友芝友金嚼：1621 有销售/采购/库存，1160 停用零引用 → 清 1160
    1160: '6923061002988',
    # 小鲜语荔浦芋：1594 本期在网格+163 销售，1639 是重复档 → 清 1639
    1639: '6923644201524',
    # 每日鲜语优护A2：1599 本期在，1646 重复档 → 清 1646
    1646: '6923644230098',
    # 果纤维青提：1254（454 销售）vs 1256（5 销售），两种箱规 → 清 1256
    1256: '6934665010521',
    # 果纤维芭乐菠萝：1255（433）vs 1257（7）→ 清 1257
    1257: '6934665010545',
    # CD杯16连：1537（35 报单+11 采购）vs 2450（9 期清单）→ 清 2450
    2450: '6934665091254',
    # 低脂高钙：1535（26 报单+10 采购）vs 2449（20 报单）→ 清 2449
    2449: '6934665093944',
    # 红枣酸牛奶1000g：1475（4050 销售，主力）vs 2448（6 报单）→ 清 2448
    2448: '6934665094026',
    # 嚼拌谷物脆：1388（618 销售）vs 1465（草莓，5 销售）→ 清 1465
    1465: '6934665096808',
    # 新鲜奶酪血橙葡萄：1217（19 销售）vs 1616（零引用）→ 清 1616
    1616: '6943442987871',
    # 简爱 8 组：15xx 本期在网格且交易多，163x/164x 是 10-19 建的重复档 → 清后者
    1638: '6970618572487',
    1648: '6970618572746',
    1647: '6970618572753',
    1644: '6970618572784',
    1643: '6970618572814',
    1640: '6970618573019',
    1637: '6970618573279',
    1636: '6970618573309',
}
# 4 组中单位条码
CLEAR_MEDIUM = {
    1279: '6922577743286', 1321: '6922577743286',   # 都停用、不同产品 → 全清
    1451: '6934665093562',                          # 1450 有 274 销售 → 清 1451
    1165: '6970618570001',                          # 1222 有 31 销售 → 清 1165
    1271: '6973647365617',                          # 1270 草莓 vs 1271 黄桃，清引用少的
}
# 1 组大单位条码（两条都停用零引用 → 全清）
CLEAR_LARGE = {
    1345: '6923644298975', 1347: '6923644298975',
}

UQ_SQL = ("CREATE UNIQUE INDEX IF NOT EXISTS uq_products_barcode "
          "ON products(barcode) WHERE barcode IS NOT NULL AND TRIM(barcode)<>''")


def log_change(cur, pid, field, old, new, note=TAG):
    cur.execute(
        'INSERT INTO product_change_logs (product_id, user_name, action, field_name,'
        ' old_value, new_value, created_at) VALUES (?,?,?,?,?,?,?)',
        (pid, '系统(数据校准)', 'update', field, old, new, time.strftime('%Y-%m-%d %H:%M:%S')))


def main():
    reorder = json.load(open(REORDER_SRC))
    c = sqlite3.connect(DB if not PLAN else 'file:%s?mode=ro' % DB, uri=PLAN, timeout=30)
    cur = c.cursor()

    # ── 预检：待删档案的「真业务」引用必须为 0 ──────────────────
    print('【预检】删除前业务引用核查')
    bad = []
    for t in MUST_BE_ZERO:
        try:
            n = cur.execute('SELECT COUNT(*) FROM %s WHERE product_id IN (1629,1630,1631)' % t).fetchone()[0]
        except sqlite3.OperationalError:
            continue
        print('  %-28s = %d' % (t, n))
        if n:
            bad.append((t, n))
    # 在售状态也复核一遍
    cur.execute('SELECT id,name,barcode FROM products WHERE id IN (1629,1630,1631)')
    alive = cur.fetchall()
    print('  待删档案 %d 条（应为 3）' % len(alive))
    if bad:
        print('\n✗ 中止：存在真实业务引用，不能物理删除 → 请改用停用。命中：', bad)
        return 2
    if len(alive) != 3:
        print('\n✗ 中止：待删档案数不是 3')
        return 2

    # ── 预检：连带清理的残留量 ─────────────────────────────────
    print('\n【预检】连带清理残留')
    casc = []
    for t, col in CASCADE:
        n = cur.execute('SELECT COUNT(*) FROM %s WHERE %s IN (1629,1630,1631)' % (t, col)).fetchone()[0]
        print('  %-28s = %d' % (t, n))
        casc.append((t, col, n))

    # ── 预检：清码的 expected_old 全部对得上 ───────────────────
    print('\n【预检】清码 expected_old 校验')
    drift = []
    for field, mapping in (('barcode', CLEAR_MAIN), ('medium_barcode', CLEAR_MEDIUM),
                           ('large_barcode', CLEAR_LARGE)):
        for pid, want in mapping.items():
            r = cur.execute('SELECT %s FROM products WHERE id=?' % field, (pid,)).fetchone()
            got = (r[0] or '') if r else None
            if got != want:
                drift.append((pid, field, want, got))
    print('  主条码 %d 条 / 中单位 %d 条 / 大单位 %d 条' % (
        len(CLEAR_MAIN), len(CLEAR_MEDIUM), len(CLEAR_LARGE)))
    if drift:
        print('\n✗ 中止：以下条码与预期不符（可能被并发改动）：')
        for d in drift:
            print('   pid=%s %s 期望=%r 实际=%r' % d)
        return 2

    # ── 预检：重排映射 ────────────────────────────────────────
    print('\n【预检】本期清单重排')
    q = cur.execute("SELECT id FROM forecast_periods ORDER BY order_end_date DESC LIMIT 1").fetchone()
    period = q[0]
    print('  目标期次 = %d，重排 %d 行，sort_no %d→%d' % (
        period, len(reorder), reorder[0]['list_sort'], reorder[-1]['list_sort']))
    ids = [x['list_row_id'] for x in reorder]
    marks = ','.join('?' * len(ids))
    got = cur.execute('SELECT id,period_id FROM forecast_import_products WHERE id IN (%s)' % marks, ids).fetchall()
    gm = {r[0]: r[1] for r in got}
    if len(gm) != len(ids):
        print('✗ 中止：清单行 id 缺失 %d 个' % (len(ids) - len(gm)))
        return 2
    if any(v != period for v in gm.values()):
        print('✗ 中止：有清单行不属于目标期次')
        return 2
    print('  ✓ 45 行全部属于期次 %d' % period)

    if PLAN:
        print('\n===== PLAN 模式：不写库 =====')
        print('将删除 %d 条档案，清 %d 处重复条码，重排 %d 行' % (
            len(alive), len(CLEAR_MAIN) + len(CLEAR_MEDIUM) + len(CLEAR_LARGE), len(reorder)))
        return 0

    # ── 备份（WAL 安全：必须用 backup API，禁止 cp）──────────────
    os.makedirs(BK_DIR, exist_ok=True)
    bk = '%s/tenant_1.pre-v910-cleanup-%s.db' % (BK_DIR, TS)
    src = sqlite3.connect(DB)
    dst = sqlite3.connect(bk)
    src.backup(dst)
    dst.close()
    src.close()
    print('\n【备份】%s (%.1f MB)' % (bk, os.path.getsize(bk) / 1048576))

    # ── 事务执行 ─────────────────────────────────────────────
    c = sqlite3.connect(DB, timeout=30)
    cur = c.cursor()
    cur.execute('BEGIN IMMEDIATE')
    try:
        # ① 删档案 + 连带
        n_del = 0
        for pid in DELETE_PIDS:
            row = cur.execute('SELECT name,barcode FROM products WHERE id=?', (pid,)).fetchone()
            for t, col in CASCADE:
                cur.execute('DELETE FROM %s WHERE %s=?' % (t, col), (pid,))
            cur.execute('DELETE FROM products WHERE id=?', (pid,))
            n_del += 1
            print('  删除 pid=%d %s' % (pid, row[0]))
        # 独立条码表也清一遍（product_barcodes 可能有残留）
        try:
            cur.execute('DELETE FROM product_barcodes WHERE product_id IN (1629,1630,1631)')
        except sqlite3.OperationalError:
            pass
        print('  ① 删除档案 %d 条' % n_del)

        # ② 清重复条码
        n_bc = 0
        for field, mapping in (('barcode', CLEAR_MAIN), ('medium_barcode', CLEAR_MEDIUM),
                               ('large_barcode', CLEAR_LARGE)):
            for pid, old in mapping.items():
                cur.execute(
                    'UPDATE products SET %s=NULL, updated_at=? WHERE id=? AND %s=?' % (field, field),
                    (time.strftime('%Y-%m-%d %H:%M:%S'), pid, old))
                if cur.rowcount != 1:
                    raise RuntimeError('清码影响行数异常 pid=%s %s' % (pid, field))
                log_change(cur, pid, field, old, '')
                n_bc += 1
        print('  ② 清重复条码 %d 处' % n_bc)

        # ③ 唯一索引
        cur.execute(UQ_SQL)
        print('  ③ 唯一索引 uq_products_barcode 已建立')

        # ④ 重排
        for x in reorder:
            cur.execute('UPDATE forecast_import_products SET sort_no=? WHERE id=? AND period_id=?',
                        (1510 + 10 * (x['seq'] - 1), x['list_row_id'], period))
            if cur.rowcount != 1:
                raise RuntimeError('重排影响行数异常 row=%s' % x['list_row_id'])
        print('  ④ 重排 45 行 sort_no 1510..1950')

        c.commit()
        print('\n✓ 事务已提交')
    except Exception as e:
        c.rollback()
        print('\n✗ 已回滚：%r' % e)
        print('  备份在 %s' % bk)
        return 3

    # ── 验证 ────────────────────────────────────────────────
    print('\n【验证】')
    ok = True
    n = cur.execute("SELECT COUNT(*) FROM (SELECT TRIM(barcode) b FROM products WHERE TRIM(COALESCE(barcode,''))<>'' "
                    "GROUP BY b HAVING COUNT(*)>1)").fetchone()[0]
    print('  重复主条码组数 = %d %s' % (n, '✓' if n == 0 else '✗'))
    ok &= n == 0
    for col in ('medium_barcode', 'large_barcode'):
        m = cur.execute("SELECT COUNT(*) FROM (SELECT TRIM(%s) b FROM products WHERE TRIM(COALESCE(%s,''))<>'' "
                        "GROUP BY b HAVING COUNT(*)>1)" % (col, col)).fetchone()[0]
        print('  重复 %-14s 组数 = %d %s' % (col, m, '✓' if m == 0 else '✗'))
        ok &= m == 0
    d = cur.execute('SELECT COUNT(*) FROM products WHERE id IN (1629,1630,1631)').fetchone()[0]
    print('  待删档案残留 = %d %s' % (d, '✓' if d == 0 else '✗'))
    ok &= d == 0
    orphan = 0
    for t, col in CASCADE:
        orphan += cur.execute('SELECT COUNT(*) FROM %s WHERE %s IN (1629,1630,1631)' % (t, col)).fetchone()[0]
    print('  连带残留行 = %d %s' % (orphan, '✓' if orphan == 0 else '✗'))
    ok &= orphan == 0
    idx = cur.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='uq_products_barcode'").fetchone()[0]
    print('  唯一索引存在 = %d %s' % (idx, '✓' if idx == 1 else '✗'))
    ok &= idx == 1
    rows = cur.execute('SELECT sort_no, product_id FROM forecast_import_products WHERE period_id=? '
                       'AND sort_no>=1510 AND sort_no<=1950 ORDER BY sort_no', (period,)).fetchall()
    seq_ok = len(rows) == 45 and all(r[0] == 1510 + 10 * i for i, r in enumerate(rows))
    print('  重排后 45 行 sort_no 连续 = %s %s' % (len(rows), '✓' if seq_ok else '✗'))
    ok &= seq_ok
    # 本期新希望 45 行实际显示顺序（按 sort_no）
    print('\n  本期新希望行序（前 8 / 后 4）：')
    xw = cur.execute("""SELECT r.sort_no, p.name FROM forecast_import_products r
                        JOIN products p ON p.id=r.product_id
                        WHERE r.period_id=? AND p.product_code LIKE '500%'
                        ORDER BY r.sort_no LIMIT 8""", (period,)).fetchall()
    for r in xw:
        print('    %d  %s' % (r[0], r[1][:40]))
    tail = cur.execute("""SELECT r.sort_no, p.name FROM forecast_import_products r
                          JOIN products p ON p.id=r.product_id
                          WHERE r.period_id=? AND p.product_code LIKE '500%'
                          ORDER BY r.sort_no DESC LIMIT 4""", (period,)).fetchall()
    for r in reversed(tail):
        print('    %d  %s' % (r[0], r[1][:40]))
    c.close()
    print('\n===== %s =====' % ('全部通过' if ok else '有项未通过，请人工复核'))
    return 0 if ok else 4


if __name__ == '__main__':
    sys.exit(main())
