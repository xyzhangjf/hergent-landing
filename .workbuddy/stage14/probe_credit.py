"""v856/T15² 探针：信用超限拦截「真接上了」的行为验证。

分两部分：
  Part A —— 从 erp_db.prod.py **抽取真实源码文本** exec 进来跑（不是重写一份），
            验证额度 0 放行 / 边界 / 集团共享额度 / 作废单不误计。
  Part B —— 真加载 sales.prod.py，验证 sale_order_create 的信用分支**确实被执行到**
            （专治 v843「分支从未执行」类假绿），且拒绝时不落单。

历史坑：
  ① `check_hierarchy_credit` 原本全生产零调用 —— 静态看代码完整不等于跑过。
  ② 原口径 `status!='paid'` 会把作废/红冲算成欠款 ⇒ 误拦截。
  ③ 额度 0 必须连 AR 都不查（不是「查了正好不超」）。
"""
import sys, types, sqlite3, contextlib, importlib.util, io, os

HERE = os.path.dirname(os.path.abspath(__file__))
STAGE13 = os.path.join(os.path.dirname(HERE), 'stage13')

ok_n = bad_n = 0
def chk(cond, label, extra=''):
    global ok_n, bad_n
    if cond:
        ok_n += 1
        print(f'✅ {label}')
    else:
        bad_n += 1
        print(f'❌ {label}' + (f'  ← {extra}' if extra else ''))

# ============================ Part A ============================
src = open(os.path.join(STAGE13, 'erp_db.prod.py'), encoding='utf8').read()

def grab(start_marker, end_marker):
    i = src.index(start_marker)
    j = src.index(end_marker, i)
    return src[i:j]

fn_desc = grab('def _collect_descendant_ids', 'def get_hierarchy_ar')
fn_credit = grab('def check_hierarchy_credit', '_safe_migrate("v25_rebate_tiers_json"')

CONN = {}
@contextlib.contextmanager
def get_db():
    yield CONN['c']

ns = {'get_db': get_db}
exec(compile(fn_desc, '<desc>', 'exec'), ns)
exec(compile(fn_credit, '<credit>', 'exec'), ns)
check_credit = ns['check_hierarchy_credit']

c = sqlite3.connect(':memory:')
c.row_factory = sqlite3.Row
c.executescript("""
CREATE TABLE contacts(id INTEGER PRIMARY KEY, name TEXT, type TEXT, is_active INT DEFAULT 1,
                      credit_limit REAL DEFAULT 0, parent_id INT DEFAULT 0,
                      shared_credit_limit INT DEFAULT 0);
CREATE TABLE receivables(id INTEGER PRIMARY KEY, contact_id INT, type TEXT DEFAULT 'ar',
                      amount REAL DEFAULT 0, paid_amount REAL DEFAULT 0, status TEXT);
""")
CONN['c'] = c
c.executemany("INSERT INTO contacts(id,name,type,credit_limit,parent_id,shared_credit_limit) VALUES(?,?,?,?,?,?)", [
    (1, '无额度客户',   'customer', 0,    0, 0),
    (2, '普通额度客户', 'customer', 1000, 0, 0),
    (3, '父-总部',      'customer', 5000, 0, 0),
    (4, '子-共享',      'customer', 0,    3, 1),
    (5, '孙-共享',      'customer', 0,    4, 1),
    (6, '大额度客户',   'customer', 10000, 0, 0),
])
c.executemany("INSERT INTO receivables(contact_id,amount,paid_amount,status) VALUES(?,?,?,?)", [
    (2, 800, 0, 'unpaid'),
    (2, 5000, 0, 'void'),        # 作废单：旧口径会被算成欠款 ⇒ 误拦
    (3, 2000, 0, 'unpaid'),
    (4, 1500, 0, 'partial'),
    (5, 1300, 0, 'unpaid'),
    (6, 800, 0, 'unpaid'),
    (6, 5000, 0, 'void'),
])
c.commit()

chk(check_credit(1, 999999) == (True, ''), 'A1 额度 0 ⇒ 放行（不设限）')
chk(check_credit(99, 5000) == (True, ''), 'A2 客户不存在 ⇒ 放行（不因脏数据挡单）')
ok2, msg2 = check_credit(2, 300)
chk(ok2 is False and '超信用额度' in msg2, 'A3 已欠800+本单300 > 额度1000 ⇒ 拒绝', msg2)
chk('可用¥200' in msg2 and '本次¥300' in msg2, 'A4 文案与前端预期一致（可用¥200，本次¥300）', msg2)
chk(check_credit(2, 200)[0] is True, 'A5 边界：800+200=1000 恰好等于额度 ⇒ 放行（> 才拦）')
chk(check_credit(2, 201)[0] is False, 'A6 边界：800+201 超 1 元 ⇒ 拒绝')
okv, msgv = check_credit(6, 9000)
chk(okv is True, 'A7 ★作废单(void 5000)不计入欠款 ⇒ 额度1万欠800，本单9000仍放行（旧口径必拒）', msgv)
chk('超信用额度（可用¥200' not in msgv, 'A7b 同上：可用额度不被 void 单侵蚀', msgv)
okc, msgc = check_credit(4, 300)
chk(okc is False and '总部信用额度不足' in msgc, 'A8 集团共享：父+子+孙合计4800+300 > 5000 ⇒ 拒绝', msgc)
chk('总限额¥5000' in msgc and '已用¥4800' in msgc, 'A9 共享额度文案含总限额与已用', msgc)
chk(check_credit(4, 200)[0] is True, 'A10 共享额度边界：4800+200=5000 ⇒ 放行')
# shared=0 的子客户不该被父额度拦
c.execute("UPDATE contacts SET shared_credit_limit=0 WHERE id=4"); c.commit()
chk(check_credit(4, 4000)[0] is True, 'A11 shared=0 ⇒ 不受父额度约束（走本客户额度=0 放行）')
c.execute("UPDATE contacts SET shared_credit_limit=1 WHERE id=4"); c.commit()

# ============================ Part B ============================
calls = {'credit': 0}

m = types.ModuleType('db'); m.__path__ = []
sys.modules['db'] = m
q = types.ModuleType('db.queries'); q.__path__ = []
sys.modules['db.queries'] = q

cm = types.ModuleType('db.connection')
@contextlib.contextmanager
def get_db2():
    yield CONN['c']
cm.get_db = get_db2
cm.get_db_tx = get_db2
cm._gen_no = lambda p: f'{p}20261112000001'
cm.log_migration_warn = lambda *a, **k: None
sys.modules['db.connection'] = cm

inv = types.ModuleType('db.queries.inventory')
inv.inventory_adjust = lambda *a, **k: None
inv.fefo_deduct = lambda *a, **k: None
inv.SALEABLE_BATCH_COND = '1=1'
inv._allow_neg_inv = lambda *a, **k: True
sys.modules['db.queries.inventory'] = inv

el = types.ModuleType('db.queries.entity_logs')
el.log_entity_changes = lambda *a, **k: None
sys.modules['db.queries.entity_logs'] = el

ds = types.ModuleType('db.queries.doc_state')
class _IT(Exception): pass
ds.check_transition = lambda *a, **k: None
ds.guard_sql = lambda *a, **k: None
ds.status_label = lambda *a, **k: ''
ds.IllegalTransition = _IT
sys.modules['db.queries.doc_state'] = ds

un = types.ModuleType('db.queries.units')
un.ratio_to_base = lambda *a, **k: 1
un.base_qty_of = lambda *a, **k: (a[2] if len(a) > 2 else 0)
un.unit_options = lambda *a, **k: []
un.conversion_text = lambda *a, **k: ''
sys.modules['db.queries.units'] = un

edb = types.ModuleType('erp_db')
def _fake_credit(cid, amt):
    calls['credit'] += 1
    return calls['_ret']
edb.check_hierarchy_credit = _fake_credit
edb.money = lambda v: round(float(v), 2)
edb.idempotency_get = lambda *a, **k: None
edb.idempotency_put = lambda *a, **k: None
sys.modules['erp_db'] = edb

spec = importlib.util.spec_from_file_location('sprod', os.path.join(HERE, 'sales.prod.py'))
smod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smod)

c.executescript("""
CREATE TABLE IF NOT EXISTS sale_orders(id INTEGER PRIMARY KEY AUTOINCREMENT, order_no TEXT UNIQUE,
    customer_id INT, warehouse_id INT, total_amount REAL, discount REAL, note TEXT, operator_id TEXT,
    driver_id TEXT, delivery_date TEXT, delivery_address TEXT, order_date TEXT, status TEXT DEFAULT 'draft',
    delivery_time TEXT, vehicle_id INT, attachments TEXT, customer_po_no TEXT, promise_date TEXT,
    tax_rate REAL, tax_amount REAL, order_type TEXT, sub_order_no TEXT, department TEXT, handler TEXT);
CREATE TABLE IF NOT EXISTS sale_order_items(id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INT,
    product_id INT, quantity REAL, unit_price REAL, amount REAL, note TEXT, unit TEXT,
    ratio REAL, base_qty REAL);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT, unit TEXT, sale_price REAL);
""")
c.execute("DELETE FROM sale_orders")
c.execute("INSERT OR IGNORE INTO products(id,name,unit,sale_price) VALUES(1,'蒙牛鲜奶','箱',100)")
c.commit()

ITEM = [{'product_id': 1, 'quantity': 3, 'unit_price': 100}]   # 本单 300

calls['_ret'] = (False, '超信用额度（可用¥200，本次¥300）')
calls['credit'] = 0
r = smod.sale_order_create(2, ITEM, 1)
chk(r.get('error') == '超信用额度（可用¥200，本次¥300）',
    'B1 超限 ⇒ sale_order_create 返回 error，文案原样透出', str(r))
chk(calls['credit'] == 1, 'B2 ★信用校验真被调用（防「分支从未执行」假绿）', f"calls={calls['credit']}")
chk(c.execute("SELECT COUNT(*) FROM sale_orders").fetchone()[0] == 0,
    'B3 ★拒绝时不留半张单（无 sale_orders 落库）')

calls['_ret'] = (True, '')
calls['credit'] = 0
r2 = smod.sale_order_create(2, ITEM, 1)
chk('error' not in r2 and r2.get('order_id'), 'B4 额度内 ⇒ 正常建单', str(r2))
chk(calls['credit'] == 1, 'B5 放行路径也走同一校验函数（不是绕过）')
chk(c.execute("SELECT COUNT(*) FROM sale_orders").fetchone()[0] == 1, 'B6 放行时确实落库 1 张')

calls['_ret'] = (False, '不该被调用')
calls['credit'] = 0
r3 = smod.sale_order_create(2, ITEM, 1, skip_credit_check=True)
chk('error' not in r3 and calls['credit'] == 0,
    'B7 skip_credit_check=True ⇒ 完全跳过校验（导入/Agent 豁免通道仍有效）',
    f"calls={calls['credit']} r={r3}")

calls['_ret'] = (True, '')
r4 = smod.sale_order_create(0, ITEM, 1)
chk('error' not in r4, 'B8 customer_id=0（无客户/内部领用）⇒ 不校验、可建单')

# ---- 静态收口断言：内联老实现必须已不存在 ----
s_txt = open(os.path.join(HERE, 'sales.prod.py'), encoding='utf8').read()
chk('from erp_db import check_hierarchy_credit' in s_txt, 'B9 源码已 import 统一函数')
chk("赊账额度超限: 当前欠款" not in s_txt, 'B10 旧内联文案已清除（不再双实现）')

t_txt = open(os.path.join(HERE, 'trade_fair.prod.py'), encoding='utf8').read()
chk('INSERT INTO sale_orders' not in t_txt, 'B11 订货会已无裸 INSERT sale_orders')
chk('sale_order_create(' in t_txt, 'B12 订货会改走 canonical 建单')

# ==================== Part C：失败不得污染关联数据 ====================
c.executescript("""
CREATE TABLE IF NOT EXISTS quotations(id INTEGER PRIMARY KEY, customer_id INT, note TEXT,
    status TEXT DEFAULT 'draft');
CREATE TABLE IF NOT EXISTS quotation_items(id INTEGER PRIMARY KEY AUTOINCREMENT,
    quotation_id INT, product_name TEXT, quantity REAL, unit_price REAL);
""")
c.execute("DELETE FROM quotations")
c.execute("INSERT INTO quotations(id,customer_id,note,status) VALUES(7,2,'', 'draft')")
c.execute("INSERT INTO quotation_items(quotation_id,product_name,quantity,unit_price) VALUES(7,'蒙牛鲜奶',3,100)")
c.commit()

calls['_ret'] = (False, '超信用额度（可用¥200，本次¥300）')
calls['credit'] = 0
rq = smod.quotation_convert_to_order(7)
chk(rq.get('error') == '超信用额度（可用¥200，本次¥300）', 'C1 报价转单超限 ⇒ 返回 error', str(rq))
chk(c.execute("SELECT status FROM quotations WHERE id=7").fetchone()[0] == 'draft',
    'C2 ★失败时报价单仍为 draft（原实现会误标 converted ⇒ 已转单但单不存在）')

calls['_ret'] = (False, '超信用额度（可用¥200，本次¥300）')
rk = smod.sale_order_create(2, ITEM, 1, idempotency_key=None)
chk(rk.get('error'), 'C3 主路径失败返回 error（供端点转 400）')

# ---- 调用方错误处理（静态，防「拦了但提示看不到」）----
api_txt = open(os.path.join(HERE, 'sales_api.prod.py'), encoding='utf8').read()
chk("raise HTTPException(400, r['error'])" in api_txt,
    'C4 ★buyer-facing 端点把 error 转成 400（不再假成功 success:true）')
hc_txt = open(os.path.join(HERE, 'hermes_core.prod.py'), encoding='utf8').read()
chk('if _so.get("error")' in hc_txt, 'C5 Hermes AI 开单不再把 error dict 当 order_id')
dm_txt = open(os.path.join(HERE, 'dami.prod.py'), encoding='utf8').read()
chk("if result.get('error')" in dm_txt, 'C6 大秘开单失败返回真原因（不再是 KeyError 字符串）')
edb_txt = open(os.path.join(STAGE13, 'erp_db.prod.py'), encoding='utf8').read()
chk('if so.get("error"):' in edb_txt, 'C7 项目里程碑失败不打 invoiced 假标记')

print(f'\n══ T15² 探针结果：{ok_n} 通过 / {bad_n} 失败 ══')
sys.exit(1 if bad_n else 0)
