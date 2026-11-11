import json, urllib.request

BASE = 'https://hergent.cn'


def post(path, body, token=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(),
                                 headers={'Content-Type': 'application/json'})
    if token:
        req.add_header('Authorization', 'Bearer ' + token)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


def get(path, token):
    req = urllib.request.Request(BASE + path, headers={'Authorization': 'Bearer ' + token})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())


tok = post('/api/auth/login', {'username': 'mptestsp', 'password': 'Mpsup@1'})['token']
print('login ok')

g = get('/api/products/grid', tok)
items = g.get('items') or []
print('grid items:', len(items), '| has order_days key:', 'order_days' in (items[0] if items else {}))

# 幂等性 + 写入：给 2437 设单号，再设一次（应为 changed=0），再清空
for label, rule in [('set p:odd', 'p:odd'), ('set same again', 'p:odd'), ('clear', ''), ('set again', 'p:odd'), ('cleanup', '')]:
    r = post('/api/products/batch-order-days', {'product_ids': [2437], 'rule': rule}, tok)
    print(label, '->', {k: r.get(k) for k in ('success', 'rule', 'requested', 'found', 'changed')})

# 非法规则必须 400
try:
    post('/api/products/batch-order-days', {'product_ids': [2437], 'rule': 'xx:9'}, tok)
    print('BAD: invalid rule accepted')
except urllib.error.HTTPError as e:
    print('invalid rule rejected:', e.code, e.read().decode()[:80])
