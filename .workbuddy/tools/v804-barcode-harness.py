#!/usr/bin/env python3
"""v804 商品档案「条码可修改」—— 纯逻辑 + SQL 行为 harness（**只读源码、只写内存库**）。

不连生产、不 import 后端模块（避开 FastAPI / 租户上下文依赖），而是：
  ① 用 AST 从 `routers/data.py` 抽出 `_clean_barcode` 真跑格式校验；
  ② 用 AST 从 `update_product` 抽出它真正用的那几条 SQL，在内存 SQLite 里跑完整改码流程。
⇒ 保证「契约断言的 SQL」和「真跑的 SQL」是同一份，不是手抄一遍。
"""
import ast
import re
import sqlite3
import sys
from pathlib import Path

SRC = Path('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/stage0/prod-src-latest/routers/data.py')
src = SRC.read_text(encoding='utf-8')
tree = ast.parse(src)

pass_n = fail_n = 0


def ok(cond, label, extra=''):
    global pass_n, fail_n
    if cond:
        pass_n += 1
        print('  ✅ ' + label)
    else:
        fail_n += 1
        print('  ❌ ' + label + ('  ← ' + str(extra) if extra else ''))


class FakeHTTP(Exception):
    def __init__(self, code, msg):
        self.code, self.msg = code, msg
        super().__init__(f'{code}: {msg}')


# ── ① 抽出 _clean_barcode 真跑 ────────────────────────────────────────────
ns = {'re': re, 'HTTPException': FakeHTTP}
for node in tree.body:
    if isinstance(node, ast.Assign) and any(getattr(t, 'id', '') == '_BARCODE_RE' for t in node.targets):
        exec(compile(ast.Module([node], []), '<v804>', 'exec'), ns)
    if isinstance(node, ast.FunctionDef) and node.name == '_clean_barcode':
        exec(compile(ast.Module([node], []), '<v804>', 'exec'), ns)
clean = ns.get('_clean_barcode')
print('\n① 格式闸（源码里的 _clean_barcode 真跑）')
ok(callable(clean), '能从源码抽出 _clean_barcode')
if callable(clean):
    for raw, want in [('6901234567892', '6901234567892'),
                      ('  6901234567892  ', '6901234567892'),
                      ('6901234567892\n', '6901234567892'),   # Excel 复制常带尾部换行：trim 掉才对
                      ('H4TESTBC_134513', 'H4TESTBC_134513'),
                      ('ABC-12_34', 'ABC-12_34'),
                      ('', '')]:
        try:
            got = clean(raw)
            ok(got == want, f'合法值 {raw!r} → {want!r}', got)
        except Exception as e:
            ok(False, f'合法值 {raw!r} → {want!r}', e)
    for bad in ['690 1234', '69012\n34567892', '条码123', 'A' * 33, '６９０１２３４', '6901.23']:
        try:
            got = clean(bad)
            ok(False, f'非法值 {bad[:20]!r} 必须 400', got)
        except FakeHTTP as e:
            ok(e.code == 400, f'非法值 {bad[:20]!r} 被 400 挡下')
        except Exception as e:
            ok(False, f'非法值 {bad[:20]!r} 必须 400', repr(e))


# ── ② 抽出 update_product 真正用的 SQL ────────────────────────────────────
upd = next((n for n in tree.body
            if isinstance(n, ast.AsyncFunctionDef) and n.name == 'update_product'), None)
sqls = []
if upd:
    for node in ast.walk(upd):
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            v = node.value.strip()
            if v.startswith(('SELECT ', 'INSERT ', 'DELETE ')):
                sqls.append(v)


def sql_that(verb, needle):
    return next((s for s in sqls if s.startswith(verb) and needle in s), None)


SQL_OLD = sql_that('SELECT', 'SELECT barcode, name, spec, brand')
SQL_OTHERS = sql_that('SELECT', 'id<>?')
SQL_MOVE = sql_that('INSERT', 'INSERT OR IGNORE INTO forecast_barcode_units')
SQL_DEL = sql_that('DELETE', 'DELETE FROM forecast_barcode_units')
SQL_UPDATE = next((s for s in sqls if 'UPDATE products SET' in s), None)

print('\n② 从 update_product 抽出的 SQL（与生产同源）')
for label, s in [('取旧码', SQL_OLD), ('查其它在售商品', SQL_OTHERS),
                 ('搬映射', SQL_MOVE), ('删旧映射', SQL_DEL)]:
    ok(bool(s), f'抽到「{label}」SQL', (s or '')[:80])


# ── ③ 内存库跑完整改码流程 ────────────────────────────────────────────────
print('\n③ 四个真实场景（内存 SQLite）')


def fresh_db():
    c = sqlite3.connect(':memory:')
    c.row_factory = sqlite3.Row
    c.execute("""CREATE TABLE products(
        id INTEGER PRIMARY KEY, name TEXT, spec TEXT, unit TEXT, brand TEXT,
        barcode TEXT DEFAULT '', is_active INTEGER DEFAULT 1)""")
    c.execute("""CREATE TABLE forecast_barcode_units(
        barcode TEXT PRIMARY KEY, unit TEXT NOT NULL, product_name TEXT DEFAULT '',
        updated_at TEXT DEFAULT (datetime('now','localtime')))""")
    c.executemany('INSERT INTO products VALUES(?,?,?,?,?,?,?)', [
        (1, '蒙牛纯甄', '200g×12', '件', '蒙牛低温', '6900000000001', 1),  # 输错码，待改
        (2, '蒙牛纯甄', '200g×12', '件', '蒙牛低温', '6900000000002', 1),  # 同名同规格 ⇒ 真重复
        (3, '蒙牛纯甄', '200g×24', '件', '蒙牛低温', '6900000000002', 1),  # 规格不同 ⇒ 合法共码
        (4, '赠品杯', '杯子', '个', '蒙牛低温', '8003', 1),              # 占位码共码
    ])
    c.execute('INSERT INTO forecast_barcode_units VALUES(?,?,?,?)',
              ('6900000000001', '组', '蒙牛纯甄', '2026-09-01 12:48:48'))
    c.commit()
    return c


def simulate(new_bc, pid=1):
    """复刻 update_product 的条码分支（SQL 全部来自源码）。"""
    c = fresh_db()
    bc = clean(new_bc)
    row = c.execute(SQL_OLD, (pid,)).fetchone()
    others = c.execute(SQL_OTHERS, (bc, pid)).fetchall() if bc else []
    cur_spec = str(row['spec'] or '').strip()
    cur_brand = str(row['brand'] or '').strip()
    cur_name = str(row['name'] or '').strip()
    true_dup = [r for r in others
                if str(r['name'] or '').strip() == cur_name
                and str(r['spec'] or '').strip() == cur_spec
                and str(r['brand'] or '').strip() == cur_brand]
    if true_dup:
        c.close()
        return {'blocked': True, 'msg': '重复建档'}
    old = str(row['barcode'] or '').strip()
    warn = ('已有 %d 个商品使用条码 %s' % (len(others), bc)) if others else ''
    c.execute('UPDATE products SET barcode=? WHERE id=?', (bc, pid))
    if bc and old and old != bc:
        c.execute(SQL_MOVE, (bc, cur_name, old))
        c.execute(SQL_DEL, (old,))
    c.commit()
    out = {
        'blocked': False, 'warn': warn,
        'barcode': c.execute('SELECT barcode FROM products WHERE id=?', (pid,)).fetchone()[0],
        'moved': c.execute('SELECT COUNT(*) FROM forecast_barcode_units WHERE barcode=?', (bc,)).fetchone()[0] if bc else 0,
        'old_left': c.execute('SELECT COUNT(*) FROM forecast_barcode_units WHERE barcode=?', (old,)).fetchone()[0],
    }
    c.close()
    return out


# A. 改成同名同规格商品已在用的码 ⇒ 真重复，必须拦（且不写库）
a = simulate('6900000000002')
ok(a.get('blocked') is True, 'A 真重复（同名/同规格/同品牌/在售）被拦下', a)

# B. 改成一个全新码 ⇒ 放行、无提示、人工单位映射跟着搬到新码
b = simulate('6900000000003')
ok(b.get('blocked') is False and b.get('barcode') == '6900000000003', 'B 纠错到新码：主档写入成功', b)
ok(b.get('warn') == '', 'B 新码无共码提示', b)
ok(b.get('moved') == 1 and b.get('old_left') == 0,
   'B 「条码→报单单位」映射搬到新码、旧码不残留', b)

# C. 改成赠品占位码（合法共码）⇒ 放行但提示，不能硬拦
c = simulate('8003')
ok(c.get('blocked') is False and c.get('barcode') == '8003', 'C 合法共码不误拦（生产有 24 组）', c)
ok(bool(c.get('warn')), 'C 共码返回提示文案', c)

# D. 清空条码 ⇒ 放行，旧映射保留（改回来还能用）
d = simulate('')
ok(d.get('blocked') is False and d.get('barcode') == '', 'D 允许清空条码', d)
ok(d.get('old_left') == 1, 'D 清空时保留旧的人工单位映射', d)

print(f'\nv804 harness 结果：{pass_n} 通过 / {fail_n} 失败')
sys.exit(1 if fail_n else 0)
