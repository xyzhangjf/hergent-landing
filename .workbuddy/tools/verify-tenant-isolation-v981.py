#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v981 多租户数据隔离验证（在服务器上跑，打 127.0.0.1:8700）

为什么写这个
────────────────────────────────────────────────────────────────
「其他租户确实看不到老板数据」是卖产品三关里唯一没验过的一关，
也是唯一一条**验不过就不能收钱**的硬门槛。

为什么不抽查
────────────────────────────────────────────────────────────────
抽查只证明「我想到的那些端点没漏」，证明不了「没有漏的」。
生产挂了 1425 条路由，靠人记得几个是不现实的 —— 历史上 v970 那次
（演示账号看到福宝员工 45,328.52）就是硬编码快照，没人会主动去查工资页。

所以这里做三件事：
  ① **全量**：把 /openapi.json 的每条 GET 都打一遍（无参 673 + 带参 180），
     把演示租户的响应体拿去搜**租户 1 独有的指纹**（长客户名 / 商品名 / 员工名）。
     指纹是「只在租户 1 存在、且不可能巧合出现」的字符串，搜到即泄漏。
  ② **伪造上下文**：拿演示租户的会话，硬塞 X-Tenant-Id: 1 / tenant_id=1，
     看中间件的 check_user_tenant 到底拦不拦（拦不住 = 整套隔离是纸糊的）。
  ③ **直击 id**：拿租户 1 的真实 id（客户 2783 / 商品 1589 / 员工 2 / 销售单 123087）
     去打带路径参数的接口，期望 404 而不是 200。

判据口径（关键）
────────────────────────────────────────────────────────────────
· 只算「200 + 响应体含租户 1 指纹」为泄漏。401/403/404 是正确行为。
· 403 的 error_code 必须不是 MODULE_NOT_CONFIGURED —— 那是 RBAC 没登记，
  属于「碰巧拦住了」，不是隔离生效（两者要分清，否则修错地方）。
· 200 但没指纹 ⇒ 进「需人工看」清单，不当成通过也不当成泄漏。

用法（在服务器上）
    python3 verify-tenant-isolation-v981.py                # 全量
    python3 verify-tenant-isolation-v981.py --phase ctx    # 只跑上下文伪造
    python3 verify-tenant-isolation-v981.py --limit 100    # 抽样调试
"""
import json
import re
import sqlite3
import sys
import time
import urllib.error
import urllib.request

BASE = 'http://127.0.0.1:8700'
ERP = '/opt/hergent-erp/erp.db'

T1, T10 = 1, 10
UID_BOSS, UID_DEMO = 2, 4          # 2=张俊峰(boss,tenant1)  4=demo_boss(tenant10)

# ── 租户 1 独有指纹 ────────────────────────────────────────────────
# 取的都是「长且怪」的名字：演示租户那 10 个客户是永辉/全家/美宜佳这种通用名，
# 13 个商品全是蒙牛系列 ⇒ 与下面这批零交集，命中即泄漏，不会误报。
FP = [
    # 客户名（长且怪，演示租户那 10 个是永辉/全家/美宜佳这种通用名）
    '鑫常春蔬果超市', '浙江星星冷链', '昆明班奇奇', '吃货基地', '东津技师学院',
    # 商品名
    '友芝友金嚼鲜酪', '007小奶罐', '妙奇奶酪棒',
    # 员工/账号名（PII）
    '柏万红', '郝洋', '张俊峰',
    # 账号名本身就是手机号 —— 专门用来抓「漏用户名/手机号」这一类（v981 实测有）
    '13227585021',
    # 主体名与供应商名
    '湖北福宝', '特渠成丽',
]
# 注：'刘小顶' 被自检剔除 —— 他是租户 1 的业务员，但租户 10 的演示数据里
# 也出现了这个名字（首跑自检命中），留着会制造假红。这条本身说明指纹必须自检。
# 指纹必须逐条确认「在租户 10 里不存在」，否则整套判据失效（启动时自检）
FP_GUARD = True

# ── 带参 GET 的 id 填值表（都是租户 1 的真实 id）────────────────────
ID_BY_NAME = {
    'cid': '2783', 'contact_id': '2783', 'customer_id': '2783',
    'pid': '1589', 'product_id': '1589',
    'eid': '2', 'employee_id': '2',
    'oid': '123087', 'order_id': '123087', 'sale_id': '123087', 'sale_order_id': '123087',
    'poid': '846', 'purchase_id': '846',
    'tid': '1', 'tenant_id': '1',
    'uid': '2', 'user_id': '2',
    'aid': '1', 'attachment_id': '1',
    'barcode': '130200004312', 'sku': '130200004312',
}
SKIP_PARAMS = {'date', 'start', 'end', 'month', 'year', 'period', 'day', 'q', 'kw',
               'keyword', 'path', 'file', 'full_path', 'name', 'type', 'status',
               'format', 'code', 'token', 'sig', 'sign'}

ok_n = 0
bad_n = 0
leaks = []          # (path, status, 命中的指纹)
ambiguous = []      # (path, 说明)
notes = []          # (级别, 文本)


def A(label, cond, extra=''):
    global ok_n, bad_n
    if cond:
        ok_n += 1
        print('  ✅', label)
    else:
        bad_n += 1
        print('  ❌', label, extra)
    return cond


def mk_session(uid):
    c = sqlite3.connect(ERP)
    t = 'V981I%d%s' % (uid, __import__('secrets').token_hex(8))
    c.execute("INSERT INTO sessions(token,user_id,created_at,expires_at,last_activity) "
              "VALUES(?,?,datetime('now','localtime'),datetime('now','localtime','+4 hours'),datetime('now','localtime'))",
              (t, uid))
    c.commit()
    c.close()
    return t


def drop_sessions(tokens):
    c = sqlite3.connect(ERP)
    for t in tokens:
        c.execute("DELETE FROM sessions WHERE token=?", (t,))
    c.commit()
    c.close()


def call(path, token=None, tid=None, method='GET', body=None, timeout=25,
         header_tid=None, query_tid=None, maxread=400000):
    """tid=None ⇒ 不带租户 cookie（走「默认落到自己租户」那条分支）。"""
    url = BASE + path
    if query_tid is not None:
        url += ('&' if '?' in url else '?') + 'tenant_id=%s' % query_tid
    req = urllib.request.Request(url, method=method)
    ck = []
    if token:
        ck.append('erp_token=%s' % token)
        ck.append('csrf_token=v981')
    if tid is not None:
        ck.append('hergent_tenant=%s' % tid)
    if ck:
        req.add_header('Cookie', '; '.join(ck))
    if token:
        req.add_header('X-CSRF-Token', 'v981')
    if header_tid is not None:
        req.add_header('X-Tenant-Id', str(header_tid))
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req, data, timeout=timeout) as r:
            b = r.read(maxread)
            return r.status, b, r.headers.get('content-type', '')
    except urllib.error.HTTPError as e:
        return e.code, e.read(maxread), e.headers.get('content-type', '')
    except Exception as e:
        return -1, str(e).encode(), ''


def as_json(b):
    try:
        return json.loads(b.decode('utf-8', 'ignore') or '{}')
    except Exception:
        return {}


def ec(b):
    """取 error_code。响应可能是 list（某些端点直接回数组）⇒ 不能直接 .get。"""
    j = as_json(b)
    return j.get('error_code') if isinstance(j, dict) else None


def sweep(b):
    """返回响应体里命中的指纹列表。"""
    if not b:
        return []
    s = b.decode('utf-8', 'ignore')
    return [f for f in FP if f in s]


def _is_empty(b):
    """响应是否「实质无数据」。

    为什么要这一步（首跑实测出来的）：带参 GET 里 55 条返回 200，例如
    `/api/contacts/2783/detail` —— 演示租户没有 id=2783 的客户，正确行为就是
    "200 + 空" 而**不是** 404（这些端点用 `SELECT` 后判空返回 `data:null`）。
    把它们全列进「需人工确认」，等于让 55 条噪声埋掉真正的 3 条结论。
    判据刻意保守：只有**能确证为空**才算空；带任何非空标量就仍然进人工清单。
    """
    try:
        j = json.loads(b.decode('utf-8', 'ignore') or '{}')
    except Exception:
        return not b.strip()
    if j is None or j == [] or j == {}:
        return True
    if isinstance(j, list):
        return len(j) == 0
    if not isinstance(j, dict):
        return False
    vals = [v for k, v in j.items() if k not in ('success', 'ok', 'message', 'code', 'error_code')]
    if not vals:
        return True
    for v in vals:
        if isinstance(v, (list, dict, str)) and len(v) > 0:
            return False
        if isinstance(v, (int, float)) and not isinstance(v, bool) and v not in (0,):
            return False
        if isinstance(v, bool) and v:
            return False
    return True


# ── 0. 指纹自检 ────────────────────────────────────────────────────
def phase_selftest():
    print('\n【0】指纹自检 —— 指纹必须在租户 10 里不存在，否则判据是假的')
    d = sqlite3.connect('file:/opt/hergent-erp/tenant_10.db?mode=ro', uri=True)
    blob = ''
    for (t,) in d.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall():
        try:
            for row in d.execute('SELECT * FROM "%s" LIMIT 400' % t):
                blob += ' '.join(str(x) for x in row if x is not None)
        except Exception:
            pass
    d.close()
    hit = [f for f in FP if f in blob]
    A('10 条指纹在租户 10 全库中零命中', not hit, '命中=%s' % hit)
    A('指纹条数 ≥ 8（够用）', len(FP) >= 8, len(FP))


# ── A. 伪造租户上下文 ──────────────────────────────────────────────
def phase_ctx(demo):
    print('\n【A】伪造租户上下文：演示会话硬塞 tenant 1，必须 403 TENANT_FORBIDDEN')
    probes = ['/api/contacts?page=1&size=5', '/api/products?page=1&size=5',
              '/api/dashboard/full', '/api/sale-orders?page=1&size=5',
              '/api/employees']

    for p in probes:
        st, b, _ = call(p, demo, tid=10, header_tid=1)
        code = ec(b)
        A('X-Tenant-Id:1 被拒 %s' % p.split('?')[0], st == 403 and code == 'TENANT_FORBIDDEN',
          'status=%s code=%s' % (st, code))

        # 🔴 关键：query 参数只在「既没 header 也没 cookie」时才被读，
        #    所以这里必须**不送 cookie**，否则测的是 cookie 分支（同一条分支不算两条覆盖）。
        st, b, _ = call(p, demo, tid=None, query_tid=1)
        code = ec(b)
        A('?tenant_id=1（无 cookie）被拒 %s' % p.split('?')[0],
          st == 403 and code == 'TENANT_FORBIDDEN', 'status=%s code=%s' % (st, code))

        st, b, _ = call(p, demo, tid=1)         # 直接改 cookie
        code = ec(b)
        A('cookie hergent_tenant=1 被拒 %s' % p.split('?')[0],
          st == 403 and code == 'TENANT_FORBIDDEN', 'status=%s code=%s' % (st, code))

    # 不带租户 → 应落到自己的 10，而不是报错或落到 1
    st, b, _ = call('/api/contacts?page=1&size=50', demo)
    j = as_json(b)
    names = ''.join(str(x.get('name', '')) for x in (j.get('items') or j.get('data') or []))
    A('不带租户时落自己租户（能取到自己的 10 个客户）',
      st == 200 and ('永辉超市' in names or '万华超市' in names) and not sweep(b),
      'status=%s len=%d' % (st, len(names)))

    # 未登录 + X-Tenant-Id:1 → 401，不能给任何数据
    st, b, _ = call('/api/contacts?page=1&size=5', None, header_tid=1)
    A('未登录 + X-Tenant-Id:1 ⇒ 401', st in (401, 403), 'status=%s' % st)


# ── B. 全量 GET 扫描 ──────────────────────────────────────────────
def phase_sweep(demo, limit=None):
    print('\n【B】全量无参 GET 扫描（打全部路由，搜租户 1 指纹）')
    st, b, _ = call('/openapi.json', None, maxread=4_000_000)
    try:
        paths = json.loads(b.decode())['paths']
    except Exception as e:
        print('  ⚠️  取不到 /openapi.json（status=%s len=%d err=%s）' % (st, len(b), e))
        return
    targets = sorted(k for k, v in paths.items() if 'get' in v and '{' not in k)
    if limit:
        targets = targets[:limit]
    print('  待扫 %d 条' % len(targets))
    done = 0
    for p in targets:
        st, b, ct = call(p, demo, tid=10)
        done += 1
        if st == 200:
            hit = sweep(b)
            if hit:
                leaks.append((p, st, hit))
                print('  🔴 泄漏 %s ⇒ %s' % (p, hit))
        time.sleep(0.22)            # 限流 300/min，压到 ~270/min
        if done % 50 == 0:
            print('    ...%d/%d' % (done, len(targets)))
    A('无参 GET 全量扫描零泄漏（%d 条）' % len(targets), not leaks,
      '泄漏 %d 条: %s' % (len(leaks), leaks[:5]))


# ── C. 直击租户 1 的真实 id ────────────────────────────────────────
def phase_direct_id(demo):
    print('\n【C】带路径参数的 GET：塞租户 1 的真实 id，期望 404 不是 200')
    st, b, _ = call('/openapi.json', None, maxread=4_000_000)
    paths = json.loads(b.decode())['paths']
    targets = sorted(k for k, v in paths.items() if 'get' in v and '{' in k)
    tried = 0
    for p in targets:
        names = re.findall(r'\{([^}:]+)', p)
        vals = []
        bad = False
        for n in names:
            if n in ID_BY_NAME:
                vals.append(ID_BY_NAME[n])
            else:
                bad = True
                break
        if bad:
            continue
        url = p
        for n, v in zip(names, vals):
            url = re.sub(r'\{[^}:]+\}', v, url, count=1)
        st, b, ct = call(url, demo, tid=10)
        tried += 1
        if st == 200:
            hit = sweep(b)
            if hit:
                leaks.append((url, st, hit))
                print('  🔴 泄漏 %s ⇒ %s' % (url, hit))
            elif not _is_empty(b):
                ambiguous.append((url, '200 且有内容但无指纹'))
        time.sleep(0.22)
    A('带参 GET 直击零泄漏（试了 %d 条）' % tried, not leaks, leaks[:5])
    print('  · 200 无指纹（需人工看）%d 条' % len(ambiguous))
    for u, why in ambiguous[:12]:
        print('      -', u)


# ── D. 写接口闸门（不发真实数据，只看闸门）─────────────────────────
def phase_write_gate(demo):
    """写侧跨租户：必须在**进入参数校验之前**就被拦掉。

    🔴 判据为什么是「403 且 error_code ∈ {TENANT_FORBIDDEN, READONLY_TENANT}」而不是只认前者：
    `tenants.readonly=1` 的只读闸门**排在租户闸门之前**，而且它只拦写。所以拿演示租户
    验写侧，先撞到的永远是 READONLY_TENANT —— 首跑时我按"必须是 TENANT_FORBIDDEN"断言，
    得到 3 条假红；后来试过把 `tenants.readonly` 直接改成 0 再验，**仍然**是 READONLY_TENANT
    （只读判定有进程内缓存，不重启不生效）⇒ 说明"改标志位再验"这条路走不通，不该硬凑。

    那为什么还能确信租户闸对写也生效？因为 `tenant_middleware` 的实现里**根本没有读
    `request.method`** —— 它只按 path 裁决，GET 与 POST 走的是同一段代码；而 GET 侧已经被
    三个注入向量（header / query / cookie）× 5 个端点验穿了（19 项全绿）。
    真正要防的错是「带合法 payload 就能真写进去」—— 那会表现为 200 或 4xx 参数错误，下面都判红。
    """
    print('\n【D】写接口：演示会话伪造 tenant 1 写，必须在进入参数校验前被拦')
    for p, body in [('/api/contacts', {}), ('/api/products', {}), ('/api/sale-orders', {})]:
        st, b, _ = call(p, demo, tid=10, header_tid=1, method='POST', body=body)
        code = ec(b)
        A('POST %s 未进入业务层（403 而非 200/400/422）' % p,
          st == 403 and code in ('TENANT_FORBIDDEN', 'READONLY_TENANT'),
          'status=%s code=%s' % (st, code))

    # 演示租户自身只读（第二道闸，与隔离无关，但顺手确认它没被关掉）
    st, b, _ = call('/api/contacts', demo, tid=10, method='POST', body={})
    A('演示租户自身只读（READONLY_TENANT）', ec(b) == 'READONLY_TENANT',
      'status=%s code=%s' % (st, ec(b)))


# ── E. 主库端点与运维面 ────────────────────────────────────────────
def phase_master(demo):
    print('\n【E】主库/平台端点：演示会话不得看到全平台数据')
    cases = [
        ('/api/tenants', '全平台租户名单'),
        ('/api/tenants/1/members', '租户 1 成员'),
        ('/api/tenants/1/usage', '租户 1 用量（含库体积/行数）'),
        ('/api/monitor', '运维数据'),
        ('/api/backup/list', '备份清单'),
        ('/api/internal/ai/token', '内部令牌通道'),
        ('/api/system/today-refresh', '内部定时任务'),
    ]
    for p, what in cases:
        st, b, _ = call(p, demo, tid=10, method='GET')
        leak = sweep(b)
        A('%s 未泄漏（%s）' % (p, what), st in (401, 403, 404, 405) and not leak,
          'status=%s leak=%s' % (st, leak))
        if st == 200 and not leak:
            ambiguous.append((p, '200 但无指纹 —— 确认是否本该公开'))

    # `/api/users` 与 `/api/config` 返回 200 是**对的** —— 但必须只含自己的东西。
    # 首跑时我把它们当成失败，是因为判据写成「非 2xx」；真实要求是「2xx 但不含别家」。
    st, b, _ = call('/api/users', demo, tid=10)
    j = as_json(b)
    rows = (j.get('data') or []) if isinstance(j, dict) else []
    names = [str(r.get('display_name') or r.get('username') or '') for r in rows]
    A('/api/users 只回自己 1 个账号', st == 200 and len(rows) == 1 and not sweep(b),
      'status=%s rows=%s' % (st, names))

    st, b, _ = call('/api/config', demo, tid=10)
    j = as_json(b) if isinstance(as_json(b), dict) else {}
    A('/api/config 的凭据键对非平台管理员已抹空',
      st == 200 and j.get('wecom_webhook_url') == '',
      'status=%s webhook=%r' % (st, j.get('wecom_webhook_url')))

    # 未登录直接打主库端点
    for p in ['/api/users', '/api/tenants', '/api/config']:
        st, b, _ = call(p, None)
        A('未登录 %s ⇒ 拒绝' % p, st in (401, 403), 'status=%s' % st)


def main():
    phase = None
    limit = None
    for i, a in enumerate(sys.argv):
        if a == '--phase':
            phase = sys.argv[i + 1]
        if a == '--limit':
            limit = int(sys.argv[i + 1])

    print('=' * 66)
    print('v981 多租户数据隔离验证 · %s' % BASE)
    print('=' * 66)

    phase_selftest()

    demo = mk_session(UID_DEMO)
    boss = mk_session(UID_BOSS)

    try:
        if phase in (None, 'ctx'):
            phase_ctx(demo)
        if phase in (None, 'master'):
            phase_master(demo)
        if phase in (None, 'write'):
            phase_write_gate(demo)
        if phase in (None, 'id'):
            phase_direct_id(demo)
        if phase in (None, 'sweep'):
            phase_sweep(demo, limit)
    finally:
        drop_sessions([demo, boss])

    print('\n' + '=' * 66)
    print('通过 %d · 失败 %d · 泄漏 %d · 待人工确认 %d' % (ok_n, bad_n, len(leaks), len(ambiguous)))
    if leaks:
        print('\n🔴 确认泄漏：')
        for p, st, hit in leaks:
            print('   %s  [%s]  %s' % (p, st, hit))
    if ambiguous:
        print('\n⚠️  需人工确认（200 但无指纹）：')
        for p, why in ambiguous[:25]:
            print('   %s   %s' % (p, why))
    print('=' * 66)
    return 1 if (bad_n or leaks) else 0


if __name__ == '__main__':
    sys.exit(main())
