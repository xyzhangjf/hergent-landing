#!/usr/bin/env python3
"""v803「自动开表期次命名」生产定点补丁（2026-11-07）。

为什么必须补（上一轮调研的遗漏）：
  v803 只改了 Web **手工新建期次**的名称派生，但生产上日常期次几乎全部由
  `scheduler.py::_auto_period_open` 自动开表生成，名称写死为
  `f"{p['order_date']} 报单期次"`（实测生产期次 #42~#44 全是
  `2026-11-0X 报单期次`，**不带到货日**）。不改这里，小程序两页的
  「名称自带双日期」判据永远为 false ⇒ 老板要的「期次名直接体现报单/到货时间」
  在生产上永远不会生效，只会多出一行不带到货日的期次名。

  老板已拍板：A 案命名 `M月D日报单 · M月D日到货` + 历史期次原名不动。
  自动开表生成的就是**新期次** ⇒ 用 A 案；已有 44 期名称一个都不动。

安全性：
  · 生产与本地快照 scheduler.py 逐字同版（md5 7f3ddf3c5d331f4779d9b0eadb31c43b）。
  · 自动开表幂等闸按 `(order_start, order_end)` 查重、**不按名称** ⇒ 改名不影响幂等。
  · 催单/截止广播的 title 会拼期次名（变长，仅展示）；v775 起已显式传 event_key，
    不再由 `norm_event_key(title)` 现算 ⇒ 改名不破坏去重/受众判据。
  · 纯函数异常或日期缺失 ⇒ 逐字回落到原来的 `YYYY-MM-DD 报单期次`，绝不让建表失败。

用法：python3 apply-prod-v803-auto-period-name.py
  输出 /tmp/prod-scheduler-v803-patched.py，再由部署命令 scp 具名上传。
"""
import difflib
import hashlib
import py_compile

SRC = '/tmp/prod-scheduler-v803.py'
DST = '/tmp/prod-scheduler-v803-patched.py'
EXPECT_MD5 = '7f3ddf3c5d331f4779d9b0eadb31c43b'

A_OLD = '''def _auto_period_open(p, dry, close_time="", open_time=""):
'''

A_NEW = '''def _v803_auto_period_name(order_end, arrival_date, fallback=""):
    """v803（2026-11-07）：自动开表期次名由结构化日期派生。

    与 Web `src/utils/forecast/date.js::buildPeriodName` 同为 A 案
    「M月D日报单 · M月D日到货」，报单日取 **order_end**（下单截止），
    与手工新建期次、导出确认条口径一致。
    ⚠️ 只影响**本函数新建的期次**，历史期次名称一律不动（老板拍板）。
    ⚠️ 日期缺失 / 格式异常 ⇒ 逐字回落到原来的「YYYY-MM-DD 报单期次」，
       自动开表是每 5 分钟一轮的定时任务，宁可名字旧也绝不能建表失败。
    """
    try:
        def _md(s):
            parts = str(s or "").strip().split("-")
            if len(parts) != 3:
                return ""
            return "%d月%d日" % (int(parts[1]), int(parts[2]))
        _a, _b = _md(order_end), _md(arrival_date)
        if _a and _b:
            return "%s报单 · %s到货" % (_a, _b)
    except Exception:
        pass
    return fallback or ("%s 报单期次" % (order_end or ""))


def _auto_period_open(p, dry, close_time="", open_time=""):
'''

B_OLD = '''        pid = db.forecast_period_create(f"{p['order_date']} 报单期次", os_, oe, arr)
'''

B_NEW = '''        pid = db.forecast_period_create(_v803_auto_period_name(oe, arr, f"{p['order_date']} 报单期次"), os_, oe, arr)
'''


def main():
    raw = open(SRC, 'rb').read()
    md5 = hashlib.md5(raw).hexdigest()
    assert md5 == EXPECT_MD5, '生产基准已变：%s != %s，停止' % (md5, EXPECT_MD5)
    src = raw.decode('utf-8')

    for name, old in (('A 函数定义', A_OLD), ('B 建表命名', B_OLD)):
        n = src.count(old)
        assert n == 1, '%s 锚点命中 %d 次（应为 1），停止' % (name, n)
    assert '_v803_auto_period_name' not in src, '生产文件已有补丁，停止'

    out = src.replace(A_OLD, A_NEW, 1).replace(B_OLD, B_NEW, 1)
    assert out.count('_v803_auto_period_name') == 2  # 定义 + 调用
    assert 'f"{p[\'order_date\']} 报单期次", os_, oe, arr)' not in out, '旧命名仍在，停止'

    with open(DST, 'w', encoding='utf-8', newline='') as f:
        f.write(out)
    py_compile.compile(DST, doraise=True)

    # 纯函数实跑（从补丁源码里单独取出，不 import 整个 scheduler）
    ns = {}
    fn_src = A_NEW.split('\n\ndef _auto_period_open')[0]
    exec(compile(fn_src, DST, 'exec'), ns)
    fn = ns['_v803_auto_period_name']
    cases = [
        (('2026-11-08', '2026-11-12', '2026-11-08 报单期次'), '11月8日报单 · 11月12日到货'),
        (('2026-01-01', '2026-01-05', '2026-01-01 报单期次'), '1月1日报单 · 1月5日到货'),
        (('', '2026-11-12', 'X 报单期次'), 'X 报单期次'),
        (('bad', 'bad', 'X 报单期次'), 'X 报单期次'),
    ]
    for args, want in cases:
        got = fn(*args)
        assert got == want, '纯函数实跑不符：%r → %r（期望 %r）' % (args, got, want)
    print('纯函数实跑 4/4 通过（正常 / 跨月个位 / 缺日期回落 / 脏数据回落）')

    diff = list(difflib.unified_diff(
        src.splitlines(), out.splitlines(),
        fromfile='prod/orig', tofile='prod/patched', lineterm=''))
    plus = sum(1 for l in diff if l.startswith('+') and not l.startswith('+++'))
    minus = sum(1 for l in diff if l.startswith('-') and not l.startswith('---'))
    assert minus == 1, '除建表那一行外不应有任何删除，实际 -%d 行' % minus

    print('基准 md5 :', md5, '行数', len(src.splitlines()))
    print('补丁 md5 :', hashlib.md5(open(DST, 'rb').read()).hexdigest(),
          '行数', len(out.splitlines()))
    print('差异     : +%d / -%d 行（-1 即被替换的建表命名行）' % (plus, minus))
    print('py_compile OK')
    print('输出     :', DST)
    print('--- diff ---')
    for l in diff:
        print(l)


if __name__ == '__main__':
    main()
