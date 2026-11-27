# -*- coding: utf-8 -*-
"""v908 · 新希望商品条码校正 + 本期清单补齐（B 方案）
用法:
  python3 fix_xw_barcode.py --plan     # 只生成计划，打印摘要，不写库
  python3 fix_xw_barcode.py --apply    # 备份 → 事务执行 → 验证
"""
import sqlite3, json, sys, os, time, glob

DB = '/opt/hergent-erp/tenant_1.db'
EXCEL = '/tmp/xw_excel.json'
PLAN_OUT = '/tmp/v908_plan.json'
P48 = 48


def ro():
    return sqlite3.connect('file:%s?mode=ro' % DB, uri=True)


def build_plan():
    xl = json.load(open(EXCEL, encoding='utf-8'))
    c = ro()
    cols = ['id', 'name', 'barcode', 'product_code', 'is_active', 'status']
    prods = [dict(zip(cols, r)) for r in c.execute(
        'SELECT %s FROM products WHERE brand=?' % ','.join(cols), ('新希望',))]
    p48 = {r[0] for r in c.execute(
        'SELECT product_id FROM forecast_import_products WHERE period_id=?', (P48,))}

    def ref(pid, t):
        try:
            return c.execute('SELECT COUNT(*) FROM "%s" WHERE product_id=?' % t, (pid,)).fetchone()[0]
        except Exception:
            return 0

    def score(p):
        return (p['id'] in p48,
                ref(p['id'], 'sale_order_items') * 10 + ref(p['id'], 'forecast_import_products')
                + ref(p['id'], 'forecast_extra_qty') * 2,
                p['is_active'] == 1, -p['id'])

    by_code = {}
    for p in prods:
        by_code.setdefault(str(p['product_code'] or '').strip(), []).append(p)

    keep = {}          # excel row -> main product
    miss = []
    for x in xl:
        hits = by_code.get(x['code'], [])
        if not hits:
            miss.append(x)
            continue
        keep[x['row']] = sorted(hits, key=score, reverse=True)[0]
    if miss:
        print('!! 有 %d 行找不到档案，终止：' % len(miss))
        for m in miss:
            print('   ', m)
        sys.exit(2)

    # 条码变更（主档案 → 厂家值）
    bc_updates = []
    for x in xl:
        p = keep[x['row']]
        cur = str(p['barcode'] or '').strip()
        want = x['barcode'].strip()
        if cur != want:
            bc_updates.append({'pid': p['id'], 'name': p['name'], 'row': x['row'],
                               'old': cur, 'new': want})

    # 让位：目标条码当前被「非该行主档案」持有
    owner = {}
    for x in xl:
        if x['barcode'].strip():
            owner[x['barcode'].strip()] = keep[x['row']]['id']
    keep_ids = {p['id'] for p in keep.values()}
    bc_clears = []
    for p in prods:
        bc = str(p['barcode'] or '').strip()
        if not bc or bc not in owner:
            continue
        if p['id'] in keep_ids:
            continue          # 主档案的旧码由【1】直接覆盖，不必先清空（少一半审计日志）
        if owner[bc] != p['id']:
            bc_clears.append({'pid': p['id'], 'name': p['name'], 'old': bc,
                              'kept_by': owner[bc], 'is_active': p['is_active']})

    # 清单：删非主档案的重复行，插两个新品
    rows48 = [dict(zip(['id', 'pid', 'pname', 'barcode', 'sort_no'], r)) for r in c.execute(
        'SELECT id, product_id, product_name, barcode, sort_no FROM forecast_import_products '
        'WHERE period_id=? AND product_id IN (SELECT id FROM products WHERE brand=?) '
        'ORDER BY sort_no', (P48, '新希望'))]
    del_rows = [r for r in rows48 if r['pid'] not in keep_ids]

    ins_rows = []
    base = max([r['sort_no'] for r in rows48] or [0])
    for i, x in enumerate(xl):
        p = keep[x['row']]
        if p['id'] in p48:
            continue
        ins_rows.append({'pid': p['id'], 'pname': p['name'], 'barcode': x['barcode'].strip(),
                         'sort_no': base + 10 * (len(ins_rows) + 1)})

    plan = {
        'generated_at': time.strftime('%Y-%m-%d %H:%M:%S'),
        'bc_updates': bc_updates, 'bc_clears': bc_clears,
        'del_rows': del_rows, 'ins_rows': ins_rows,
        'keep_count': len(keep_ids),
        'xw_rows_before': len(rows48),
    }
    c.close()
    return plan


def summarize(plan):
    print('生成时间:', plan['generated_at'])
    print('主档案数:', plan['keep_count'], '| 本期新希望清单行(改前):', plan['xw_rows_before'])
    print()
    print('【1】条码改写 %d 条（主档案 ← 厂家表）' % len(plan['bc_updates']))
    for u in plan['bc_updates']:
        print('   pid=%-5d %-40s %-14s → %-14s' % (u['pid'], u['name'][:38], u['old'] or '(空)', u['new'] or '(清空)'))
    print()
    print('【2】让位清空 %d 条（这些档案持着别人商品的条码）' % len(plan['bc_clears']))
    for u in plan['bc_clears']:
        print('   pid=%-5d active=%d %-40s 交出 %s' % (u['pid'], u['is_active'], u['name'][:38], u['old']))
    print()
    print('【3】清单删除 %d 行（与主档案重名的重复登记）' % len(plan['del_rows']))
    for d in plan['del_rows']:
        print('   行id=%-6d pid=%-5d %-40s barcode=%s' % (d['id'], d['pid'], d['pname'][:38], d['barcode'] or '(空)'))
    print()
    print('【4】清单插入 %d 行（昨天新建、没被带进本期）' % len(plan['ins_rows']))
    for d in plan['ins_rows']:
        print('   pid=%-5d %-40s barcode=%s sort_no=%d' % (d['pid'], d['pname'][:38], d['barcode'], d['sort_no']))
    print()
    after = plan['xw_rows_before'] - len(plan['del_rows']) + len(plan['ins_rows'])
    print('→ 本期新希望清单行数:', plan['xw_rows_before'], '-', len(plan['del_rows']), '+', len(plan['ins_rows']), '=', after)


def backup():
    ts = time.strftime('%Y%m%d-%H%M%S')
    dst = '/opt/hergent-erp/_backup/tenant_1.pre-v908-barcode-%s.db' % ts
    os.makedirs('/opt/hergent-erp/_backup', exist_ok=True)
    src = sqlite3.connect(DB)
    out = sqlite3.connect(dst)
    with out:
        src.backup(out)
    out.close(); src.close()
    # 校验
    cc = sqlite3.connect('file:%s?mode=ro' % dst, uri=True)
    n1 = cc.execute('SELECT COUNT(*) FROM products').fetchone()[0]
    n2 = cc.execute('SELECT COUNT(*) FROM forecast_import_products').fetchone()[0]
    cc.close()
    print('备份 →', dst)
    print('  校验: products=%d, forecast_import_products=%d' % (n1, n2))
    return dst


def apply(plan):
    bak = backup()
    conn = sqlite3.connect(DB, timeout=30)
    cur = conn.cursor()
    now = time.strftime('%Y-%m-%d %H:%M:%S')
    log = []
    try:
        cur.execute('BEGIN IMMEDIATE')
        # 1 让位
        for u in plan['bc_clears']:
            cur.execute("UPDATE products SET barcode='', updated_at=? WHERE id=? AND barcode=?",
                        (now, u['pid'], u['old']))
            if cur.rowcount != 1:
                raise RuntimeError('清空失败 pid=%s 期望1行 实际%s' % (u['pid'], cur.rowcount))
            cur.execute('INSERT INTO product_change_logs(product_id,user_name,action,field_name,old_value,new_value,created_at) VALUES(?,?,?,?,?,?,?)',
                        (u['pid'], '系统(条码校正)', 'update', 'barcode', u['old'], '', now))
        # 2 写新
        for u in plan['bc_updates']:
            cur.execute('UPDATE products SET barcode=?, updated_at=? WHERE id=?',
                        (u['new'], now, u['pid']))
            if cur.rowcount != 1:
                raise RuntimeError('改写失败 pid=%s' % u['pid'])
            cur.execute('INSERT INTO product_change_logs(product_id,user_name,action,field_name,old_value,new_value,created_at) VALUES(?,?,?,?,?,?,?)',
                        (u['pid'], '系统(条码校正)', 'update', 'barcode', u['old'], u['new'], now))
        # 3 删重复清单行
        for d in plan['del_rows']:
            cur.execute('DELETE FROM forecast_import_products WHERE id=? AND period_id=?', (d['id'], P48))
            if cur.rowcount != 1:
                raise RuntimeError('删清单行失败 id=%s' % d['id'])
        # 4 插新品
        for d in plan['ins_rows']:
            cur.execute("""INSERT INTO forecast_import_products
                (period_id, order_date, product_id, product_name, barcode, action,
                 imported_at, imported_by, source_file, origin, sort_no)
                VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                        (P48, '2026-11-15', d['pid'], d['pname'], d['barcode'], 'add',
                         now, '张俊峰', 'v908 厂家表11.13补录', 'seeded', d['sort_no']))
        conn.commit()
        log.append('事务已提交')
    except Exception as e:
        conn.rollback()
        print('!! 回滚:', e)
        print('备份在', bak)
        raise
    finally:
        conn.close()
    return bak


def verify(plan):
    c = ro()
    print('=== 校验 ===')
    ok = True

    # 1 目标条码唯一且归属正确
    dup = []
    for x in json.load(open(EXCEL, encoding='utf-8')):
        bc = x['barcode'].strip()
        if not bc:
            continue
        rows = c.execute('SELECT id,name FROM products WHERE TRIM(barcode)=?', (bc,)).fetchall()
        if len(rows) != 1:
            dup.append((bc, rows))
    print('目标条码唯一性: %s' % ('全部唯一 ✓' if not dup else '异常 %d 个' % len(dup)))
    for d in dup:
        print('   ', d); ok = False

    # 2 45 主档案条码与厂家一致
    bad = []
    xl = json.load(open(EXCEL, encoding='utf-8'))
    codes = {x['code']: x for x in xl}
    for x in xl:
        r = c.execute("SELECT id,barcode FROM products WHERE product_code=? AND brand='新希望'", (x['code'],)).fetchall()
        if len(r) != 1:
            bad.append((x['code'], r)); continue
        if str(r[0][1] or '').strip() != x['barcode'].strip():
            bad.append((x['code'], r[0], x['barcode']))
    print('45 个商品编码唯一且条码一致: %s' % ('✓' if not bad else '异常 %d' % len(bad)))
    for b in bad:
        print('   ', b); ok = False

    # 3 本期清单
    rows = c.execute("""SELECT product_id, product_name FROM forecast_import_products
                        WHERE period_id=? AND product_id IN (SELECT id FROM products WHERE brand='新希望')""",
                     (P48,)).fetchall()
    names = {}
    for pid, nm in rows:
        names[nm] = names.get(nm, 0) + 1
    rep = {k: v for k, v in names.items() if v > 1}
    print('本期新希望清单: %d 行 / %d 个不同商品名' % (len(rows), len(names)))
    print('重名: %s' % ('无 ✓' if not rep else rep))
    if rep:
        ok = False

    # 4 两个新品在清单里
    for pid in (2471, 2472):
        n = c.execute('SELECT COUNT(*) FROM forecast_import_products WHERE period_id=? AND product_id=?', (P48, pid)).fetchone()[0]
        print('  pid %d 在清单: %d 行 %s' % (pid, n, '✓' if n == 1 else '✗'))
        if n != 1:
            ok = False

    # 5 全库条码总览
    n = c.execute("SELECT COUNT(*) FROM (SELECT TRIM(barcode) b FROM products WHERE TRIM(COALESCE(barcode,''))<>'' GROUP BY b HAVING COUNT(*)>1)").fetchone()[0]
    print('全库仍有重复条码的组数: %d（其它品牌历史遗留，本次不动）' % n)
    c.close()
    return ok


if __name__ == '__main__':
    mode = sys.argv[1] if len(sys.argv) > 1 else '--plan'
    plan = build_plan()
    if mode == '--plan':
        summarize(plan)
        json.dump(plan, open(PLAN_OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print('\n计划已写入', PLAN_OUT)
    elif mode == '--apply':
        summarize(plan)
        print('\n--- 开始执行 ---')
        apply(plan)
        json.dump(plan, open(PLAN_OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        verify(plan)
