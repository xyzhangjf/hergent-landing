"""v858/T15² 探针：超限**转审批**（不再硬拒绝）+ 开单页额度快照。

四部分，都跑**真实源码**（不是重写一份逻辑）：
  Part A —— `erp_db.credit_snapshot`：额度快照口径（与 check_hierarchy_credit 必须同源）
  Part B —— `routers/sales.py::create_sale` 的信用判定段：超限只置标记、不抛异常
  Part C —— **真跑** `db/queries/approvals.py`：draft → pending_approval → approved
  Part D —— 静态防回潮：status 强制 draft / skip_credit_check 透传 / psi 委派 / 旧 400 已删

历史坑（本探针专门盯的）：
  ① v843 类：分支写了但从未执行 —— Part B 用「真跑 + 计数」证明判定段被执行；
  ② 假成功：超限若仍返回 success 而单没落库 —— Part C 查库证明单在且是 pending_approval；
  ③ 口径分叉：界面显示可用 ¥500、保存却提示超限 —— Part A 与真实判定用同一份源码。
"""
import sys, types, sqlite3, contextlib, importlib.util, os, textwrap, json

HERE = os.path.dirname(os.path.abspath(__file__))
STAGE13 = os.path.join(os.path.dirname(HERE), 'stage13')

ok_n = bad_n = 0
def chk(cond, label, extra=''):
    global ok_n, bad_n
    if cond:
        ok_n += 1; print(f'✅ {label}')
    else:
        bad_n += 1; print(f'❌ {label}' + (f'  ← {extra}' if extra else ''))

# ══════════════════════════ Part A：额度快照 ══════════════════════════
src = open(os.path.join(STAGE13, 'erp_db.prod.py'), encoding='utf8').read()

def grab(a, b):
    i = src.index(a); j = src.index(b, i); return src[i:j]

CONN = {}
@contextlib.contextmanager
def get_db():
    yield CONN['c']

ns = {'get_db': get_db}
exec(compile(grab('def _collect_descendant_ids', 'def get_hierarchy_ar'), '<d>', 'exec'), ns)
exec(compile(grab('def check_hierarchy_credit', '_safe_migrate("v25_rebate_tiers_json"'),
              '<c>', 'exec'), ns)
check_credit  = ns['check_hierarchy_credit']
credit_snap   = ns['credit_snapshot']

c = sqlite3.connect(':memory:')
c.row_factory = sqlite3.Row
c.executescript("""
CREATE TABLE contacts(id INTEGER PRIMARY KEY, name TEXT, type TEXT, is_active INT DEFAULT 1,
                      credit_limit REAL DEFAULT 0, parent_id INT DEFAULT 0,
                      shared_credit_limit INT DEFAULT 0, credit_days INT DEFAULT 0,
                      settlement_method TEXT DEFAULT '');
CREATE TABLE receivables(id INTEGER PRIMARY KEY, contact_id INT, type TEXT DEFAULT 'ar',
                      amount REAL DEFAULT 0, paid_amount REAL DEFAULT 0, status TEXT);
""")
CONN['c'] = c
c.executemany(
    "INSERT INTO contacts(id,name,type,credit_limit,parent_id,shared_credit_limit,credit_days) "
    "VALUES(?,?,?,?,?,?,?)", [
    (1, '无额度客户',   'customer', 0,     0, 0, 30),
    (2, '普通额度客户', 'customer', 1000,  0, 0, 15),
    (3, '父-总部',      'customer', 5000,  0, 0, 0),
    (4, '子-共享',      'customer', 0,     3, 1, 0),
    (6, '大额度客户',   'customer', 10000, 0, 0, 0),
])
c.executemany("INSERT INTO receivables(contact_id,amount,paid_amount,status) VALUES(?,?,?,?)", [
    (2, 800,  0, 'unpaid'),
    (2, 5000, 0, 'void'),      # 作废单，不得计入已用
    (3, 2000, 0, 'unpaid'),
    (4, 1500, 0, 'partial'),
    (6, 800,  0, 'unpaid'),
])
c.commit()

s1 = credit_snap(1)
chk(s1['limit'] == 0 and s1['available'] is None,
    'A1 额度 0 ⇒ available=None（前端显示「不限制」而不是「可用 ¥0」）', str(s1))
s2 = credit_snap(2)
chk(s2['used'] == 800 and s2['available'] == 200,
    'A2 已用只算未结清(unpaid/partial/overdue)，作废 5000 不计入', str(s2))
chk(s2['credit_days'] == 15, 'A3 账期一并返回（开单页可提示账期）', str(s2))
# 与真实判定同源：快照说可用 200，则 200 放行、201 拒绝
chk(check_credit(2, s2['available'])[0] is True,
    'A4 ★同源：快照可用 200 ⇒ 按该金额下单正好放行（不会「显示可用却超限」）')
chk(check_credit(2, s2['available'] + 1)[0] is False,
    'A5 ★同源：多 1 元即被判定超限（快照与判定口径一致）')
s4 = credit_snap(4)
chk(s4['shared'] is True and s4.get('parent', {}).get('used') == 3500,
    'A6 共享额度：给 parent 快照（父+子合计已用 3500）', str(s4))
chk(s4['available'] == 1500,
    'A7 共享可用 = 父剩余 1500（本客户额度 0 ⇒ 取父层）', str(s4))
chk(credit_snap(999)['available'] is None, 'A8 客户不存在 ⇒ 不报错、不放限（只读接口要稳）')

# ══════════════════════════ Part B：超限判定段（真源码） ══════════════════════════
api_src = open(os.path.join(HERE, 'sales_api.prod.py'), encoding='utf8').read()

seg_start = '    cid = payload.customer_id\n    credit_hold = \'\'\n'
seg_end   = '                    logging.getLogger("hergent").warning(f"[credit] 校验异常，放行: {e}")\n'
i = api_src.index(seg_start); j = api_src.index(seg_end, i) + len(seg_end)
judge_src = textwrap.dedent(api_src[i:j])

_CREDIT = {'ret': (True, '')}
calls = {'n': 0}
def _fake_credit(cid, amt):
    calls['n'] += 1
    return _CREDIT['ret']

edb = types.ModuleType('erp_db')
edb.check_hierarchy_credit = _fake_credit
sys.modules['erp_db'] = edb

class _DB:
    def __init__(self, contacts): self.contacts = contacts
    def contact_get(self, cid): return self.contacts.get(cid)

class _Pay:
    def __init__(self, cid, settlement='赊账'):
        self.customer_id = cid
        self.settlement_method = settlement

def judge(cid, settlement='赊账', contacts=None, items=None):
    """跑真实判定段，返回 credit_hold。"""
    env = {
        'payload': _Pay(cid, settlement),
        'items': items if items is not None else [{'quantity': 3, 'unit_price': 100}],
        'db': _DB(contacts if contacts is not None else
                  {2: {'id': 2, 'settlement_method': '赊账'}}),
        'logging': __import__('logging'),
    }
    exec(compile(judge_src, '<judge>', 'exec'), env)
    return env['credit_hold']

calls['n'] = 0
_CREDIT['ret'] = (False, '超信用额度（可用¥200，本次¥300）')
hold = judge(2)
chk(hold == '超信用额度（可用¥200，本次¥300）',
    'B1 赊账 + 超限 ⇒ 只置 credit_hold（不再 raise，单照样建）', hold)
chk(calls['n'] == 1, 'B2 ★判定段真被执行（防「分支从未执行」假绿）', f"calls={calls['n']}")

_CREDIT['ret'] = (True, '')
chk(judge(2) == '', 'B3 额度内 ⇒ 无标记（走原路径，零行为变化）')

_CREDIT['ret'] = (False, '超信用额度')
chk(judge(2, settlement='现结') == '',
    'B4 ★现结客户超限也不压单（不赊就不占额度，业务语义）')
chk(calls['n'] == 2, 'B5 现结时根本不调校验函数（省一次 AR 查询）', f"calls={calls['n']}")

_CREDIT['ret'] = (False, '超信用额度')
chk(judge(9, contacts={}) == '', 'B6 客户不存在 ⇒ 放行（不因脏数据挡单）')

def _boom(cid, amt): raise RuntimeError('db down')
edb.check_hierarchy_credit = _boom
chk(judge(2) == '', 'B7 ★校验异常 ⇒ 放行（一次 DB 抖动不能让全线开不出单）')
edb.check_hierarchy_credit = _fake_credit

# ══════════════════════════ Part C：真跑审批引擎 ══════════════════════════
m = types.ModuleType('db'); m.__path__ = []; sys.modules['db'] = m
qq = types.ModuleType('db.queries'); qq.__path__ = []; sys.modules['db.queries'] = qq

cm = types.ModuleType('db.connection')
@contextlib.contextmanager
def _dbcm():
    yield CONN['c']
cm.get_db = _dbcm; cm.get_db_tx = _dbcm
sys.modules['db.connection'] = cm

ds = types.ModuleType('db.queries.doc_state')
class _IT(Exception): pass
ds.check_transition = lambda *a, **k: None
ds.guard_sql = lambda *a, **k: ('', [])          # 探针里不拼额外条件
ds.status_label = lambda dt, st: st
ds.IllegalTransition = _IT
sys.modules['db.queries.doc_state'] = ds

_audits = []
edb2 = types.ModuleType('erp_db')
edb2.audit_log = lambda *a, **k: _audits.append(a)
sys.modules['erp_db'] = edb2

spec = importlib.util.spec_from_file_location('appr', os.path.join(HERE, 'approvals.prod.py'))
appr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(appr)

c.executescript("""
CREATE TABLE sale_orders(id INTEGER PRIMARY KEY AUTOINCREMENT, order_no TEXT, customer_id INT,
    total_amount REAL, status TEXT DEFAULT 'draft', approval_node INT DEFAULT 0,
    approval_chain TEXT DEFAULT '', auditor_id TEXT DEFAULT '', audit_time TEXT DEFAULT '');
CREATE TABLE approval_flows(id INTEGER PRIMARY KEY AUTOINCREMENT, doc_type TEXT, nodes TEXT,
    updated_at TEXT);
""")
c.execute("INSERT INTO approval_flows(doc_type,nodes) VALUES('sale','[{\"role\":\"boss\",\"name\":\"老板审批\"}]')")
c.execute("INSERT INTO sale_orders(order_no,customer_id,total_amount,status) VALUES('SO20261112001',2,300,'draft')")
c.commit()

r = appr.submit_for_approval('sale', 1, '1', '老板')
chk(r.get('status') == 'pending_approval',
    'C1 ★超限单提交审批 ⇒ pending_approval（不是停在 draft、更不是 signed）', str(r))
row = c.execute("SELECT status,approval_node,approval_chain FROM sale_orders WHERE id=1").fetchone()
chk(row['status'] == 'pending_approval' and row['approval_node'] == 0,
    'C2 库里的状态确实变了（防「返回成功但没落库」）', dict(row))
chk('boss' in (row['approval_chain'] or ''), 'C3 审批链快照已写入（老板审批）', row['approval_chain'])

chk(appr.submit_for_approval('sale', 1, '1', '老板').get('error'),
    'C4 重复提交被拒（已在待审批，不会叠第二份）')

r2 = appr.approve_step('sale', 1, '1', 'boss', '老板')
chk(r2.get('status') == 'approved' and r2.get('final') is True,
    'C5 老板通过 ⇒ approved（之后才能发货/签收生成应收）', str(r2))
row2 = c.execute("SELECT status,auditor_id,audit_time FROM sale_orders WHERE id=1").fetchone()
chk(row2['status'] == 'approved' and (row2['auditor_id'] or '') == '1',
    'C6 审批人/时间已落库（auditor_id / audit_time）', dict(row2))
chk(any('终审通过' in str(a[1]) for a in _audits), 'C7 每步写 audit_logs 留痕')

# 非 boss/非当前节点角色不能越权通过
c.execute("UPDATE sale_orders SET status='pending_approval',approval_node=0 WHERE id=1"); c.commit()
chk(appr.approve_step('sale', 1, '9', 'sales', '业务员').get('error'),
    'C8 无权限角色不能代审（节点需 boss）')

# ══════════════════════════ Part D：静态防回潮 ══════════════════════════
chk("status=('draft' if credit_hold else payload.status)" in api_src,
    'D1 ★超限单强制落 draft（防调用方传 signed 直接生效）')
chk("skip_credit_check=(bool(credit_hold) or" in api_src,
    'D2 已判定时透传 skip_credit_check（否则 db 层会二次拦截，转审批走不到）')
chk("submit_for_approval('sale'" in api_src, 'D3 建单成功后确实提交审批流')
chk("r['credit_hold'] = True" in api_src and "r['credit_reason']" in api_src,
    'D4 把标记回给前端（否则界面只说「已保存」，老板不知道单被压住）')
chk('raise HTTPException(400, f"超信用额度' not in api_src,
    'D5 ★旧的「超限直接 400」已删除（防回潮）')
chk('db.receivable_list(contact_type=' not in api_src,
    'D6 不再全量拉 702 家应收做内存筛（口径统一走 check_hierarchy_credit）')
chk('def credit_snapshot' in src, 'D7 erp_db 提供只读额度快照')
chk('def customer_credit_status' in api_src, 'D8 额度快照端点已注册')

psi_src = open(os.path.join(HERE, 'psi.prod.py'), encoding='utf8').read()
chk('customer_credit_status as _legacy_credit_status' in psi_src, 'D9 psi 层委派快照端点')
chk('psi_customer_credit_status' in psi_src, 'D10 开单页走 /api/psi 也能取额度')

print()
print(f'══ v858 结果：{ok_n} 通过 / {bad_n} 失败 ══')
sys.exit(1 if bad_n else 0)
