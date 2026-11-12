"""v856/T15 探针：真 import contacts.prod.py 的 license_expiring，内存库跑五类样本。

关键验证点（历史坑）：
  ① 空 license_expiry 必须跳过 —— 86 列原本无到期日，全库空串，若当 1970 会全变「已过期」。
  ② 非法日期（2026/1/5）不猜、跳过。
  ③ 过期 / 当天 / 临期 / 远期 四档分类正确，且 >days 不返回。
"""
import sys, types, sqlite3, contextlib, importlib.util
from datetime import date, timedelta

# ---- mock 掉 contacts.prod.py 的外部依赖 ----
cu = types.ModuleType('crypto_utils')
cu.encrypt_contact_dict = lambda d: d
cu.decrypt_contact_dict = lambda d: d
cu.SENSITIVE_FIELDS = set()
sys.modules['crypto_utils'] = cu

dbpkg = types.ModuleType('db'); dbpkg.__path__ = []
sys.modules['db'] = dbpkg

CONN = {}
conn_mod = types.ModuleType('db.connection')
@contextlib.contextmanager
def get_db():
    yield CONN['c']
conn_mod.get_db = get_db
sys.modules['db.connection'] = conn_mod

qdir = types.ModuleType('db.queries'); qdir.__path__ = []
sys.modules['db.queries'] = qdir
el = types.ModuleType('db.queries.entity_logs')
el.log_entity_changes = lambda *a, **k: None
sys.modules['db.queries.entity_logs'] = el

# ---- 真加载被测模块 ----
spec = importlib.util.spec_from_file_location('cprod', 'contacts.prod.py')
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

today = date.today()
d = lambda n: (today + timedelta(days=n)).isoformat()

c = sqlite3.connect(':memory:')
c.row_factory = sqlite3.Row
c.execute("CREATE TABLE contacts(id INTEGER PRIMARY KEY, name TEXT, type TEXT, is_active INT, "
          "license_type TEXT, license_expiry TEXT)")
rows = [
    (1, '过期客户', 'customer', 1, '食品经营许可证', d(-30)),   # 应返回 expired
    (2, '空到期日', 'customer', 1, '食品经营许可证', ''),        # 应跳过
    (3, 'NULL到期', 'supplier', 1, '营业执照', None),           # 应跳过
    (4, '临期10天', 'supplier', 1, '营业执照', d(10)),          # 应返回 10
    (5, '当天到期', 'customer', 1, '食品经营许可证', d(0)),      # 应返回 0
    (6, '远期100天', 'customer', 1, '食品经营许可证', d(100)),   # 应不返回
    (7, '脏日期', 'customer', 1, '食品经营许可证', '2026/1/5'),   # 应跳过
    (8, '已停用', 'customer', 0, '食品经营许可证', d(-5)),        # is_active=0 应不返回
]
c.executemany("INSERT INTO contacts VALUES(?,?,?,?,?,?)", rows)
CONN['c'] = c

res = mod.license_expiring(days=30, contact_type='')
ids = [r['id'] for r in res]
by_id = {r['id']: r for r in res}

fails = []
def chk(cond, msg):
    print(('  ✅ ' if cond else '  ❌ ') + msg)
    if not cond: fails.append(msg)

print('返回 id 顺序:', ids)
chk(1 in ids and by_id[1]['expired'] is True, '过期(id=1) 返回且 expired=True')
chk(2 not in ids, '空到期日(id=2) 跳过')
chk(3 not in ids, 'NULL到期(id=3) 跳过')
chk(4 in ids and by_id[4]['days_left'] == 10 and by_id[4]['expired'] is False, '临期10天(id=4) days_left=10')
chk(5 in ids and by_id[5]['days_left'] == 0 and by_id[5]['expired'] is False, '当天(id=5) days_left=0 非过期')
chk(6 not in ids, '远期100天(id=6) 不返回')
chk(7 not in ids, '脏日期(id=7) 跳过')
chk(8 not in ids, '已停用(id=8) 不返回')
chk(ids == sorted(ids, key=lambda i: by_id[i]['license_expiry']), '按到期日升序')
# days=0 只留已过期；days=200 才可见 id=6
chk(set(r['id'] for r in mod.license_expiring(days=0, contact_type='')) == {1, 5}, 'days=0 返回过期+当天(id=1,5)')
chk(6 in [r['id'] for r in mod.license_expiring(days=200, contact_type='')], 'days=200 可见远期(id=6)')
chk([r['id'] for r in mod.license_expiring(days=30, contact_type='supplier')] == [4], 'type=supplier 只出 id=4')

# 静态校验：白名单两处都放行
src = open('contacts.prod.py', encoding='utf8').read()
chk(src.count("'license_type','license_expiry'") == 2, "contact_create + contact_update 两处白名单都放行")
chk("license_expiring" in open('erp_db.prod.py', encoding='utf8').read().split('\n')[44], "erp_db 第45行 import 已加 license_expiring")

print('\n' + ('✅ 全部通过' if not fails else '❌ 失败 %d 项' % len(fails)))
sys.exit(1 if fails else 0)
