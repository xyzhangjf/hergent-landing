#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v981 隔离修复后的定点复核（备份下载 / AI 记忆）。

在服务器上跑，打 127.0.0.1:8700。只做读，不做任何破坏性动作：
  · restore / memory reset / memory add 一律**不测** —— 万一闸门失效，
    前者会覆盖主库、后者会清空记忆，用生产库验证"破坏性端点是否被拦住"
    本身就是不该做的实验。四条 memory 端点共用同一道 `_platform_admin`，
    测到 GET 的 403 即可（写端点逐条判同一个函数的返回值，没有分叉）。
"""
import json
import secrets
import sqlite3
import sys
import urllib.error
import urllib.request

ERP = '/opt/hergent-erp/erp.db'
BASE = 'http://127.0.0.1:8700'

ok_n = bad_n = 0


def A(label, cond, extra=''):
    global ok_n, bad_n
    if cond:
        ok_n += 1
        print('  ✅', label)
    else:
        bad_n += 1
        print('  ❌', label, extra)


def mk_session(uid):
    c = sqlite3.connect(ERP)
    t = 'BK' + secrets.token_hex(8)
    c.execute("INSERT INTO sessions(token,user_id,created_at,expires_at,last_activity) "
              "VALUES(?,?,datetime('now','localtime'),datetime('now','localtime','+1 hours'),"
              "datetime('now','localtime'))", (t, uid))
    c.commit()
    c.close()
    return t


def get(path, tok, tid, raw=False):
    r = urllib.request.Request(BASE + path)
    r.add_header('Cookie', 'erp_token=%s; hergent_tenant=%s' % (tok, tid))
    try:
        with urllib.request.urlopen(r, timeout=120) as x:
            b = x.read()
            return x.status, (b if raw else b[:400])
    except urllib.error.HTTPError as e:
        return e.code, e.read()[:400]
    except Exception as e:
        return -1, str(e).encode()


def main():
    boss = mk_session(2)      # 平台管理员（platform_admins 名单内）
    demo = mk_session(4)      # tenant_10 的 boss，非平台管理员
    try:
        print('\n【备份下载】非平台管理员的 boss 只能拿到自己租户的库')
        st, b = get('/api/backup/download', demo, 10, raw=True)
        A('demo 下载 200', st == 200, 'status=%s' % st)
        A('demo 拿到的是自己的库（含「万华超市」）', '万华超市'.encode() in b)
        A('demo 拿不到主库（不含「湖北福宝」）', '湖北福宝'.encode() not in b)
        A('demo 拿不到主库 users 表结构', b'CREATE TABLE users' not in b,
          '（主库 users 含密码哈希/全部租户账号）')

        print('\n【备份下载】平台管理员仍能导主库（运维口径不变）')
        st, b = get('/api/backup/download', boss, 1, raw=True)
        A('boss 下载 200', st == 200, 'status=%s' % st)
        A('boss 拿到主库（含「湖北福宝」）', '湖北福宝'.encode() in b)

        print('\n【AI 记忆】平台管理员专属')
        st, b = get('/api/memory', demo, 10)
        j = {}
        try:
            j = json.loads(b.decode('utf-8', 'ignore') or '{}')
        except Exception:
            pass
        A('demo 读记忆被拒 403', st == 403, 'status=%s body=%s' % (st, b[:120]))
        A('拒绝文案是「仅平台管理员」', '平台管理员' in (j.get('message') or ''),
          j.get('message'))
        st, b = get('/api/memory', boss, 1)
        A('boss 读记忆 200', st == 200, 'status=%s' % st)

        print('\n【未登录】同一批端点仍先给 401（不泄露端点存在性）')
        for p in ('/api/memory', '/api/backup/download'):
            st, b = get(p, 'invalid-token', 1)
            A('未登录 %s ⇒ 401' % p, st == 401, 'status=%s' % st)
    finally:
        c = sqlite3.connect(ERP)
        c.execute('DELETE FROM sessions WHERE token IN (?,?)', (boss, demo))
        c.commit()
        c.close()

    print('\n通过 %d · 失败 %d' % (ok_n, bad_n))
    return 1 if bad_n else 0


if __name__ == '__main__':
    sys.exit(main())
