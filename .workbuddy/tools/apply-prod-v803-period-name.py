#!/usr/bin/env python3
"""v803 生产后端「定点增量补丁」生成器（2026-11-07）。

背景（必须保留，避免后来者又整文件覆盖）：
  生产 /opt/hergent-erp/erp_db.py 与本地 .workbuddy/remote-erp/erp_db.py **不是同一份**：
    · 生产 23718 行 / md5 56d9113968c17989a8f26954c27a1d5c
    · 本地 23800 行 / md5 7f0603c13d4fb3f23805f25bf615def1
  且生产 forecast_submission_list 里既没有 v771 的 arrival_date 补齐，
  也没有 v803 的 period_name —— 11-05 那次「我的预报提交显示到货日期」后端从未上生产。
  按部署纪律「生产领先本地、严禁整文件覆盖」，只能以**生产文件**为基准做定点插入。

做法：校验基准 md5 → 两处锚点各须命中且仅命中 1 次 → 纯插入（0 删除行）
      → 写出补丁版 → py_compile → 打印 unified diff 供人工复核。
      只新增两个键，不动 can_delete / _pw 等任何既有逻辑。
      异常、期次查不到、字段为空 ⇒ 回落 ''，小程序前端自动显示原来的两处日期。

用法：
  python3 apply-prod-v803-period-name.py       # 只生成 + 校验，不碰生产
  输出 /tmp/prod-erp_db-v803-patched.py，由部署命令 scp 具名上传。
"""
import difflib
import hashlib
import py_compile

SRC = '/tmp/prod-erp_db-v803.py'          # scp 拉回的生产原文件
DST = '/tmp/prod-erp_db-v803-patched.py'  # 待上传的补丁版
EXPECT_MD5 = '56d9113968c17989a8f26954c27a1d5c'

A_OLD = '''        _pw = {}
        if _pids:
'''

A_NEW = '''        # v771 / v803（2026-11-07 上线）：一次批量查补「到货日期 + 期次名称」。
        #   与下面 _pw 同理不做 N+1（列表上限 50 条）；只**新增**键，不动既有键。
        #   期次查不到 / 字段为空 / 查询异常 ⇒ 回落 ''，前端自动显示原来的两处日期。
        _parr = {}
        _pname = {}
        if _pids:
            try:
                _ph2 = ",".join(["?"] * len(_pids))
                for _pr in db.execute(
                    "SELECT * FROM forecast_periods WHERE id IN (%s)" % _ph2, _pids
                ).fetchall():
                    _prd = dict(_pr)
                    _k = int(_prd.get("id") or 0)
                    _parr[_k] = str(_prd.get("arrival_date") or "").strip()
                    _pname[_k] = str(_prd.get("name") or "").strip()
            except Exception:
                _parr = {}
                _pname = {}
        _pw = {}
        if _pids:
'''

B_OLD = '''            d["can_delete"] = bool(_owner and _writable)
        return result
'''

B_NEW = '''            d["can_delete"] = bool(_owner and _writable)
            # v771：period_id<=0 的历史行 / 期次已被删 ⇒ ''，前端整段不渲染
            d["arrival_date"] = _parr.get(_pid, "")
            # v803：期次名称同源补齐；'' ⇒ 前端显示原来的「报单／到货」两处日期
            d["period_name"] = _pname.get(_pid, "")
        return result
'''


def main():
    raw = open(SRC, 'rb').read()
    md5 = hashlib.md5(raw).hexdigest()
    assert md5 == EXPECT_MD5, '生产基准已变：%s != %s，停止' % (md5, EXPECT_MD5)
    src = raw.decode('utf-8')

    for name, old in (('A 批查', A_OLD), ('B 逐条', B_OLD)):
        n = src.count(old)
        assert n == 1, '%s 锚点命中 %d 次（应为 1），停止' % (name, n)
    assert '_parr' not in src and '_pname' not in src, '生产文件已有同名变量，停止'
    assert 'd["arrival_date"]' not in src and 'd["period_name"]' not in src, \
        '生产文件已有同名键，可能已部署过，停止'

    out = src.replace(A_OLD, A_NEW, 1).replace(B_OLD, B_NEW, 1)
    assert out.count('d["arrival_date"]') == 1
    assert out.count('d["period_name"]') == 1
    assert out.count('_parr = {}') == 2 and out.count('_pname = {}') == 2  # 初始化 + 异常回落

    with open(DST, 'w', encoding='utf-8', newline='') as f:
        f.write(out)
    py_compile.compile(DST, doraise=True)

    diff = list(difflib.unified_diff(
        src.splitlines(), out.splitlines(),
        fromfile='prod/orig', tofile='prod/patched', lineterm=''))
    plus = sum(1 for l in diff if l.startswith('+') and not l.startswith('+++'))
    minus = sum(1 for l in diff if l.startswith('-') and not l.startswith('---'))
    assert minus == 0, '出现 %d 行删除，停止（必须纯插入）' % minus

    print('基准 md5 :', md5, '行数', len(src.splitlines()))
    print('补丁 md5 :', hashlib.md5(open(DST, 'rb').read()).hexdigest(),
          '行数', len(out.splitlines()))
    print('差异     : +%d / -%d 行' % (plus, minus))
    print('py_compile OK')
    print('输出     :', DST)
    print('--- diff ---')
    for l in diff:
        print(l)


if __name__ == '__main__':
    main()
