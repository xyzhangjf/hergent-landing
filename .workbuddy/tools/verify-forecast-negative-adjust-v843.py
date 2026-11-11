#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""预报交叉表「主管减单」判据守卫（v843，2026-11-11）

真实事故（老板报障，2026-11-11 17:1x）：
  主管在 Excel 里把若干客户的数量**往下调**（门店报 20 → 改成 15），粘进电脑端网格后
  点保存，弹出 **20 条**「第 N 行 · 商品 · 客户 / 不能为负数」，整单存不进去，
  只能整车清空重填。同类报障**第三次**（11-06 吾悦 7 处、11-06 又一次、今天 20 处）。

根因（不是"用户填了负数"，这是最容易走错的方向）：
  · 前端发的是**差额**，不是网格值：`qty_by_unit[k] = 合计 − 门店自报`
    （Forecast.vue 构造段，注释早写着「🔴 允许为负，用户 2026-11-03 拍板『主管有减单的权利』」）
    ⇒ 门店报 20、主管填 15 时，发给后端的是 **-5**。
  · 后端 `save_matrix` 的 v741 段**早就**会把负差额落成 `role='主管调整'` 明细，
    门店自报行分毫不动，汇总 = 20 + (-5) = 15。
  · 但写库**之前**还有一道门禁 `violations_for_matrix` → `normalize_qty`，
    无条件 `if n < 0: return VK_NEG` ⇒ 请求被 400 掉，那条减单分支**一次都没执行过**。
    铁证：生产 `forecast_submissions.source='web_adjust'` 恒为 **0 条**。

v843 修法：
  · `normalize_qty/qty_violation/collect_violations` 加 `allow_negative=False`（默认仍禁负）
  · **只有** `violations_for_matrix`（电脑端交叉表差额）默认 `allow_negative=True`
  · 小程序 `violations_for_items` 走默认值 ⇒ 绝对值仍禁负（它发的是绝对值，不是差额）
  · 只放符号：整数性 / 数字形态 / 上限一字不改

本守卫守七件事（每条都有反向坏样本，见 --selftest）：
  G1 `normalize_qty` 的默认值必须是 False，且负号判据必须 `and not allow_negative`
  G2 `violations_for_matrix` 默认必须是 True 且把开关透传给 `collect_violations`
  G3 `violations_for_items`（小程序）**不许**出现 allow_negative —— 绝对值必须仍禁负
  G4 `save_matrix` 写入段必须 `normalize_qty(..., allow_negative=True)`，且旧 `lstrip("-")` 已清除
  G5 全仓字面 `allow_negative=True` 只允许 2 处（G2 的默认值 + G4 的写入段）
  G6 「主管调整」分支必须还在（`if qty < 0` + `adj_items.append` + `role="主管调整"` 建单）
  G7 文件可编译（py_compile）—— 判据文件是热路径，语法错会整站 500

用法：
  python3 verify-forecast-negative-adjust-v843.py              # 检查上线候选副本
  python3 verify-forecast-negative-adjust-v843.py --dir D      # 指定目录
  python3 verify-forecast-negative-adjust-v843.py --selftest   # 反向自证（7 个坏样本）
"""
import argparse
import ast
import py_compile
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
DEFAULT_DIR = ROOT / '.workbuddy/stage6/v843-src'

RULES = 'forecast_rules.py'
SUBS = 'forecast_submissions.py'


def strip_comments(src: str) -> str:
    """剥掉 `#` 注释 —— 但**不碰字符串里的 `#`**。

    🔴 为什么必须剥：本项目注释里大量复述被删掉的旧写法（"原来用 lstrip('-')"），
       不剥会把注释判成代码 ⇒ G4 永久假红；反过来，守卫自己的改造注释也会骗绿
       （v837/v839/v841 三次踩过同族坑）。
    """
    out, i, n, q = [], 0, len(src), None
    while i < n:
        c = src[i]
        if q:
            out.append(c)
            if c == '\\' and i + 1 < n:
                out.append(src[i + 1])
                i += 2
                continue
            if c == q:
                q = None
            i += 1
            continue
        if c in ('"', "'"):
            q = c
            out.append(c)
            i += 1
            continue
        if c == '#':
            while i < n and src[i] != '\n':
                i += 1
            continue
        out.append(c)
        i += 1
    return ''.join(out)


def count_true_switches(tree):
    """数「真正把开关打开」的地方 = `allow_negative=True` 的调用实参 + 默认值 True。

    🔴 为什么用 AST 而不是 `src.count('allow_negative=True')`：
       ① docstring 里拿它当例子写（G2 的说明段）⇒ 字符串匹配会数成 4 处，假红；
       ② 用 tokenize 抹字符串又会把 `allow_negative` `=` `True` 拆成三个 token 加空格，
          `'allow_negative=True'` 恒为 0 处，假绿（实测踩过：0 vs 4，两种错法都出现过）。
       AST 只认语法结构，docstring 是 Constant 节点、不是 keyword 参数，天然排除。
    """
    n = 0
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            for kw in node.keywords:
                if (kw.arg == 'allow_negative' and isinstance(kw.value, ast.Constant)
                        and kw.value.value is True):
                    n += 1
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            a = node.args
            pos = [x.arg for x in a.args]
            if 'allow_negative' in pos:
                idx = pos.index('allow_negative') - (len(pos) - len(a.defaults))
                v = a.defaults[idx] if idx >= 0 else None
            elif 'allow_negative' in [x.arg for x in a.kwonlyargs]:
                v = dict(zip([x.arg for x in a.kwonlyargs], a.kw_defaults)).get('allow_negative')
            else:
                v = None
            if isinstance(v, ast.Constant) and v.value is True:
                n += 1
    return n


def func_src(tree, src, name):
    """取某个顶层函数的**源码段**（含装饰器之外的部分）。"""
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == name:
            seg = ast.get_source_segment(src, node) or ''
            return strip_comments(seg)
    return ''


def kwdefault_ok(tree, fname, arg, want):
    """函数某参数的**默认值**是否等于 want（支持位置默认与仅关键字默认）。"""
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == fname:
            a = node.args
            names = [x.arg for x in a.args] + [x.arg for x in a.kwonlyargs]
            if arg not in names:
                return None, '没有参数 %s' % arg
            pos = [x.arg for x in a.args]
            if arg in pos:
                idx = pos.index(arg) - (len(pos) - len(a.defaults))
                if idx < 0:
                    return False, '参数 %s 无默认值' % arg
                val = a.defaults[idx]
            else:
                kd = dict(zip([x.arg for x in a.kwonlyargs], a.kw_defaults))
                val = kd.get(arg)
                if val is None:
                    return False, '参数 %s 无默认值' % arg
            if isinstance(val, ast.Constant):
                return (val.value is want), '默认值 = %r' % (val.value,)
            return False, '默认值不是常量'
    return None, '找不到函数 %s' % fname


def run(d):
    """返回 [(名, ok, detail)]。d = 含两个 .py 的目录。"""
    d = Path(d)
    rp, sp = d / RULES, d / SUBS
    res = []
    if not rp.is_file() or not sp.is_file():
        return [('文件存在', False, '缺 %s 或 %s（%s）' % (RULES, SUBS, d))]
    rsrc = rp.read_text(encoding='utf-8')
    ssrc = sp.read_text(encoding='utf-8')
    rtree, stree = ast.parse(rsrc), ast.parse(ssrc)
    rc, sc = strip_comments(rsrc), strip_comments(ssrc)

    # G1 —— 默认禁负 + 判据带开关
    ok, det = kwdefault_ok(rtree, 'normalize_qty', 'allow_negative', False)
    body = func_src(rtree, rsrc, 'normalize_qty')
    neg_ok = 'if n < 0 and not allow_negative:' in body
    res.append(('G1 normalize_qty 默认 False 且判据带 allow_negative',
                bool(ok) and neg_ok, '%s / 负号判据=%s' % (det, neg_ok)))

    # G2 —— 矩阵适配器默认放行 + 透传
    ok, det = kwdefault_ok(rtree, 'violations_for_matrix', 'allow_negative', True)
    mx = func_src(rtree, rsrc, 'violations_for_matrix')
    pass_ok = 'collect_violations(entries, rules, allow_negative=allow_negative)' in mx
    res.append(('G2 violations_for_matrix 默认 True 且透传', bool(ok) and pass_ok,
                '%s / 透传=%s' % (det, pass_ok)))

    # G3 —— 小程序入口不许出现 allow_negative（反向断言）
    it = func_src(rtree, rsrc, 'violations_for_items')
    res.append(('G3 小程序 violations_for_items 仍禁负（无 allow_negative）',
                bool(it) and 'allow_negative' not in it,
                '函数段长度 %d' % len(it)))

    # G4 —— 写入段用同一开关；旧 lstrip 补丁已清除
    sm = func_src(stree, ssrc, 'save_matrix')
    w_ok = 'fr.normalize_qty(qb.get(cname), allow_negative=True)' in sm
    lstrip_gone = 'lstrip("-")' not in sc
    res.append(('G4 save_matrix 用 allow_negative=True 且旧 lstrip 补丁已除',
                w_ok and lstrip_gone, '调用=%s / lstrip=%s' % (w_ok, lstrip_gone)))

    # G5 —— 真开开关的地方只允许两处（越权放宽即失败）
    n_true = count_true_switches(rtree) + count_true_switches(stree)
    res.append(('G5 全仓 allow_negative=True 仅 2 处', n_true == 2, '实际 %d 处' % n_true))

    # G6 —— 减单分支必须还在
    adj = ('if qty < 0:' in sm and 'adj_items.append(_item)' in sm
           and '"主管调整"' in sm)
    res.append(('G6 「主管调整」落库分支仍在', adj, 'if qty<0 / append / role 三处'))

    # G7 —— 可编译
    tmp = tempfile.mkdtemp()
    try:
        ce = None
        for f in (rp, sp):
            try:
                py_compile.compile(str(f), cfile=str(Path(tmp) / (f.stem + '.pyc')), doraise=True)
            except py_compile.PyCompileError as e:
                ce = str(e)[:120]
        res.append(('G7 两个文件可编译', ce is None, ce or 'ok'))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return res


BAD_SAMPLES = [
    ('G1', RULES, 'def normalize_qty(raw, allow_negative=False):',
     'def normalize_qty(raw, allow_negative=True):'),
    ('G1b', RULES, 'if n < 0 and not allow_negative:',
     'if n < 0:'),
    ('G2', RULES, 'def violations_for_matrix(rows, customers, rules=None, allow_negative=True):',
     'def violations_for_matrix(rows, customers, rules=None, allow_negative=False):'),
    ('G3', RULES, '    return collect_violations(entries, rules)\n\n\ndef violations_for_matrix',
     '    return collect_violations(entries, rules, allow_negative=True)\n\n\ndef violations_for_matrix'),
    ('G4', SUBS, 'fr.normalize_qty(qb.get(cname), allow_negative=True)',
     'fr.normalize_qty(qb.get(cname))'),
    ('G5', SUBS, 'qty, _bad = fr.normalize_qty(qb.get(cname), allow_negative=True)',
     'qty, _bad = fr.normalize_qty(qb.get(cname), allow_negative=True)\n                    qty2 = fr.normalize_qty(None, allow_negative=True)'),
    ('G6', SUBS, 'if qty < 0:', 'if False:'),
]


def selftest():
    base = run(DEFAULT_DIR)
    bad = [x for x in base if not x[1]]
    print('基线 %d 项：通过 %d，失败 %d' % (len(base), len(base) - len(bad), len(bad)))
    for n, ok, det in base:
        print(('  ✅ ' if ok else '  ❌ ') + n + '  ' + str(det))
    if bad:
        print('基线本身不绿，自证无意义')
        return 1
    fails = 0
    print('\n反向自证（每个坏样本都必须让对应守卫变红）：')
    for tag, fname, old, new in BAD_SAMPLES:
        tmp = Path(tempfile.mkdtemp())
        try:
            for f in (RULES, SUBS):
                shutil.copy(DEFAULT_DIR / f, tmp / f)
            p = tmp / fname
            src = p.read_text(encoding='utf-8')
            if old not in src:
                print('  ⚠️  %s 样本锚点未命中（守卫可能已漂移）：%s' % (tag, old[:60]))
                fails += 1
                continue
            p.write_text(src.replace(old, new, 1), encoding='utf-8')
            got = {n.split()[0]: ok for n, ok, _ in run(tmp)}
            red = [k for k, v in got.items() if not v]
            if tag.startswith('G1') and 'G1' in red or tag.startswith('G2') and 'G2' in red \
                    or tag.startswith('G3') and 'G3' in red or tag.startswith('G4') and 'G4' in red \
                    or tag == 'G5' and 'G5' in red or tag == 'G6' and 'G6' in red:
                print('  ✅ %s 变红（%s）' % (tag, ','.join(red)))
            else:
                print('  ❌ %s 没变红，变红的是 %s' % (tag, red or '无'))
                fails += 1
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    print('\n自证结论：%s' % ('全绿' if not fails else '%d 个样本未如期变红' % fails))
    return 1 if fails else 0


def main():
    ap = argparse.ArgumentParser(add_help=True)
    ap.add_argument('--dir', default=str(DEFAULT_DIR))
    ap.add_argument('--selftest', action='store_true')
    ap.add_argument('--strict', action='store_true', help='兼容发版闸门（本守卫恒严格）')
    a, _unknown = ap.parse_known_args()
    if a.selftest:
        return selftest()
    res = run(a.dir)
    bad = [x for x in res if not x[1]]
    for n, ok, det in res:
        print(('  ✅ ' if ok else '  ❌ ') + n + '  ' + str(det))
    print('\n%d/%d 通过' % (len(res) - len(bad), len(res)))
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
