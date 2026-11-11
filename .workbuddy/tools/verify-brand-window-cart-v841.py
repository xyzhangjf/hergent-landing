#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
verify-brand-window-cart-v841.py —— 「品牌报单日 × 购物车」三方互锁修复的结构守卫
v841（2026-11-09）

【为什么要单独一条守卫】
老板转述的业务事故：
  新希望只每周一、五可下单，业务员报 11/10 那期时，系统把**上期数量自动带了出来**；
  业务员删不掉（手输 0 / 点「−」都被弹窗退回），提交又被拦「请先把这几项的件数删掉」，
  最后只能整车清空重填 —— 而清空会把这一期其它已填的一起丢掉。
三个动作各自都没写错（带出是有意的跨期沿用、拦截是 v765 要的、清车是安全出口），
组合起来却把业务员锁死。这类"单看每处都对、串起来是死锁"的缺陷，
只能靠**跨函数的顺序判据**抓 —— 单看任何一个函数都发现不了。

【G 清单】（G = Gate）
  G1 `setQty` 的闸 = `p.orderable === false && qty > 0`
     · 必须有 `qty > 0` 这个合取项（只拦"加"，放行"删"）
     · 🔴 不许写成 `qty >= 0`（那样"改成 0"这个最自然的删除动作仍被挡，等于没修）
     · 🔴 不许出现 `qty > 0` 之外的负向变体（如 `!(qty <= 0)`）—— 等价改写会让下面
       的自证样本失去意义，判据只认这一种写法
  G2 `_bwPurgeCartOnLoad()` 与 `_bwPurgeAtSubmit()` 两个方法都必须存在
  G3 **顺序判据（本条最重要）**：`loadProducts` 内 `this._bwPurgeCartOnLoad(` 的位置
     必须在 `this._prodIndex = ` 之后。
     🔴 这是"空跑假绿"的唯一防线：`_bwPurgeCart` 里「查不到索引就放行」，
        挂在 `_prodIndex` 重建之前会返回 0 项、静默什么都不做，看起来全绿。
  G3b `restoreCart` 里**不许**直接调 `_bwPurgeCartOnLoad` —— 那是上面这个坑的典型挂法
      （onShow 第 408 行就跑 restoreCart，那时商品清单还没铺开）。
  G4 `_bwPurgePid` 三件套：`_bwPurgeCartOnLoad` 读它做短路、写完要置位、
     `restoreCart` 里要置空（车被整体换掉 ⇒ 标记作废，必须重判）。
  G5 提交拦截：`bwBadKeys` 必须声明 + 逐项 `push(c.key)` + showModal 的 `success`
     里调 `_bwPurgeAtSubmit`。只存名字剔不了（同商品可能箱/件两个键）。
  G6 `_bwPurgeAtSubmit` 必须是"只剔不提交"：有 `delete this.cartMap` + `syncCart()` +
     `applyQtyToRows()`，且**函数体内不许出现 `submit()`**（自动提交会得到空单报错）。
  G7 `_bwPurgeCartOnLoad` 剔除后必须 `showToast` 点名 —— 静默少几行数量＝用户以为系统吃单了
     （`_bwPurgeCart` 头注释里写死的纪律）。

【用法】
  python3 verify-brand-window-cart-v841.py                # 查默认文件
  python3 verify-brand-window-cart-v841.py --file X.js    # 查指定文件
  python3 verify-brand-window-cart-v841.py --selftest     # 反向自证：8 个坏样本必须全被抓

退出码：0 全绿 / 1 有违规 / 2 找不到文件
"""

import argparse
import re
import sys
from pathlib import Path

DEFAULT_FILE = Path(__file__).resolve().parents[2] / (
    'forecast-order-miniprogram-20260812T023419087Z/miniprogram/pages/fill/fill.js')


def strip_comments(js):
    """剥掉 `/* */` 与整行 `//` 注释。
    🔴 判据必须先剥注释 —— 本项目已踩过两次同族坑：
       ① v837/v839 的"文案还在不在"扫到了自己的改造注释 ⇒ **假绿**（界面早没了、
          守卫说有）；
       ② 本脚本初版 G5 判"旧文案不许残留"，扫到了解释为什么删它的注释 ⇒ **假红**。
       注释是给未来的人看的，不是运行时行为，两边都会骗人。只剥整行 `//`，
       不动行内的 `//`（会把 'https://' 切坏）。"""
    js = re.sub(r'/\*[\s\S]*?\*/', '', js)
    return '\n'.join(re.sub(r'^\s*//.*$', '', ln) for ln in js.splitlines())


def body_of(js, name):
    """取 `  name(...) { ... }` 的方法体。缩进 2 空格的 Page 方法，以 `  },` 收尾。
    找不到返回 None。"""
    lines = js.splitlines()
    start = None
    for i, ln in enumerate(lines):
        if re.match(r'^  (?:async\s+)?' + re.escape(name) + r'\s*\(', ln) and ln.rstrip().endswith('{'):
            start = i
            break
    if start is None:
        return None
    for j in range(start + 1, len(lines)):
        if re.match(r'^  \},?\s*$', lines[j]):
            return '\n'.join(lines[start:j + 1])
    return None


def check(js):
    errs = []
    notes = []

    def body(name):
        """取方法体并**先剥注释**，判据只认真实代码。"""
        b = body_of(js, name)
        return None if b is None else strip_comments(b)

    # ── G1 ──────────────────────────────────────────────────────────────
    sq = body('setQty')
    if sq is None:
        errs.append('G1 找不到 setQty 方法')
    else:
        m = re.search(r'if\s*\(([^)]*orderable[^)]*)\)\s*\{', sq)
        if not m:
            errs.append('G1 setQty 里没有 orderable 判据（第一道闸被拆了）')
        else:
            cond = m.group(1)
            if 'orderable === false' not in cond:
                errs.append('G1 判据不是 `=== false`（真值判断会把字段缺失当成不许报）')
            if 'qty > 0' not in cond:
                errs.append('G1 判据缺 `qty > 0`（删到 0 会被一起拦住 ⇒ 用户没有出路）')
            if re.search(r'qty\s*>=\s*0', cond):
                errs.append('G1 判据写成了 `qty >= 0`（"改成 0"仍被挡，等于没修）')
        if re.search(r'!\s*\(\s*qty\s*<=\s*0\s*\)', sq):
            errs.append('G1 用了 `!(qty <= 0)` 等价改写（判据只认 `qty > 0` 这一种写法）')

    # ── G2 ──────────────────────────────────────────────────────────────
    pl = body('_bwPurgeCartOnLoad')
    ps = body('_bwPurgeAtSubmit')
    if pl is None:
        errs.append('G2 缺 _bwPurgeCartOnLoad（带出后自动清零没了）')
    if ps is None:
        errs.append('G2 缺 _bwPurgeAtSubmit（提交前一键移除没了）')

    # ── G3 顺序判据：必须在 _prodIndex 重建之后 ────────────────────────
    lp = body('loadProducts')
    if lp is None:
        errs.append('G3 找不到 loadProducts 方法')
    else:
        i_idx = lp.find('this._prodIndex =')
        i_call = lp.find('this._bwPurgeCartOnLoad(')
        if i_idx < 0:
            errs.append('G3 loadProducts 里没有重建 _prodIndex（判据失去锚点）')
        if i_call < 0:
            errs.append('G3 loadProducts 里没有调 _bwPurgeCartOnLoad（清零永不触发）')
        if i_idx >= 0 and i_call >= 0 and i_call < i_idx:
            errs.append('G3 🔴 清零调用在 _prodIndex 重建**之前** ⇒ 空跑假绿'
                        '（「查不到索引就放行」会返回 0 项）')
        if i_call >= 0 and '!append' not in lp[:i_call]:
            notes.append('G3 清零调用未用 !append 限流（翻页会重扫，功能无害、稍费）')

    # ── G3b 不许挂在 restoreCart 里 ────────────────────────────────────
    rc = body('restoreCart')
    if rc is not None and 'this._bwPurgeCartOnLoad(' in rc:
        errs.append('G3b 🔴 restoreCart 里直接调了清零 —— onShow 第 408 行就执行它，'
                    '那时商品清单还没铺开，必定空跑')

    # ── G4 _bwPurgePid 三件套 ──────────────────────────────────────────
    if pl is not None:
        if 'this._bwPurgePid === p' not in pl:
            errs.append('G4 _bwPurgeCartOnLoad 没做 `_bwPurgePid === p` 短路（每次 onShow 都重扫）')
        if not re.search(r'this\._bwPurgePid\s*=\s*p\b', pl):
            errs.append('G4 _bwPurgeCartOnLoad 没置位 `_bwPurgePid = p`（短路失效）')
    if rc is not None and not re.search(r'this\._bwPurgePid\s*=\s*\'\'', rc):
        errs.append('G4 restoreCart 没把 `_bwPurgePid` 置空 ⇒ 切店/断网恢复后新车不清零')

    # ── G5 提交拦截 ────────────────────────────────────────────────────
    ds = body('_doSubmit')
    if ds is None:
        errs.append('G5 找不到 _doSubmit')
    else:
        if 'const bwBadKeys' not in ds:
            errs.append('G5 缺 `bwBadKeys`（只有名字剔不了：同商品可能箱/件两个键）')
        if 'bwBadKeys.push(c.key)' not in ds:
            errs.append('G5 没有逐项收集购物车键 `bwBadKeys.push(c.key)`')
        if 'this._bwPurgeAtSubmit(bwBadKeys)' not in ds:
            errs.append('G5 showModal 没接一键移除（用户仍然只能自己删）')
        # success 必须在 showModal 里（点了才剔），不能无条件剔
        m = re.search(r'wx\.showModal\(\s*\{(.{0,1600}?)\n      \}\)', ds, re.S)
        if m:
            blk = m.group(1)
            if 'success' not in blk:
                errs.append('G5 showModal 没有 success 回调 ⇒ 一键移除按钮点不动')
            if 'res.confirm' not in blk:
                errs.append('G5 success 没判 `res.confirm`（点"返回修改"也会剔）')
        if re.search(r'请先把这几项的件数删掉', ds):
            errs.append('G5 还留着「请先把这几项的件数删掉再提交」—— 那是旧文案，'
                        '当前已给出一键移除的出路')

    # ── G6 只剔不提交 ──────────────────────────────────────────────────
    if ps is not None:
        if not re.search(r'delete this\.cartMap\[', ps):
            errs.append('G6 _bwPurgeAtSubmit 没删 cartMap 项')
        if 'this.syncCart()' not in ps:
            errs.append('G6 _bwPurgeAtSubmit 没 syncCart（界面不更新、也不落盘）')
        if 'this.applyQtyToRows()' not in ps:
            errs.append('G6 _bwPurgeAtSubmit 没 applyQtyToRows（行内数量还显示着旧值）')
        if re.search(r'this\.submit\(\)', ps):
            errs.append('G6 🔴 _bwPurgeAtSubmit 里自动提交了 —— 剔完可能一件不剩，'
                        '只会换来一句「还没填数量」，且用户没机会先核对')

    # ── G7 必须点名 ────────────────────────────────────────────────────
    if pl is not None:
        if 'this._bwPurgeCart()' not in pl:
            errs.append('G7 _bwPurgeCartOnLoad 没复用 _bwPurgeCart（另写一份判据＝第二份实现）')
        if 'showToast' not in pl:
            errs.append('G7 🔴 剔除后没有任何提示 —— 静默少几行数量，用户会以为系统吃单了')

    return errs, notes


def run(path, label):
    js = path.read_text(encoding='utf-8')
    errs, notes = check(js)
    print('── %s ── %s' % (label, path))
    for n in notes:
        print('  · %s' % n)
    if errs:
        for e in errs:
            print('  ❌ %s' % e)
        print('[%s] ❌ %d 项违规' % (label, len(errs)))
        return False
    print('[%s] ✅ G1~G7 全绿｜只拦加放行删 · 清零在 _prodIndex 之后 · 提示不静默 · '
          '一键移除不自动提交' % label)
    return True


def selftest():
    src = DEFAULT_FILE
    if not src.exists():
        print('❌ 自证需要真身文件：%s' % src)
        return False
    good = src.read_text(encoding='utf-8')
    base_errs, _ = check(good)
    if base_errs:
        print('❌ 真身文件本身就不干净，自证无从谈起：')
        for e in base_errs:
            print('   %s' % e)
        return False

    def sub(a, b, n=1):
        return good.replace(a, b, n)

    samples = []
    # S1 拆掉 G1 的 `qty > 0` ⇒ 回到"减到 0 也被拦"的死锁
    samples.append(('拆掉 qty > 0', 'G1',
                    sub('if (p.orderable === false && qty > 0) {',
                        'if (p.orderable === false) {')))
    # S2 写成 >= 0 ⇒ 看起来加了条件、其实"改成 0"仍被挡
    samples.append(('写成 qty >= 0', 'G1',
                    sub('if (p.orderable === false && qty > 0) {',
                        'if (p.orderable === false && qty >= 0) {')))
    # S3 把清零调用挪到 _prodIndex 重建之前 ⇒ 空跑假绿
    moved = sub("      if (!append) this._bwPurgeCartOnLoad(pid)\n", '')
    moved = moved.replace('      const idx = {}\n',
                          '      this._bwPurgeCartOnLoad(pid)\n      const idx = {}\n', 1)
    samples.append(('清零挪到 _prodIndex 之前', 'G3', moved))
    # S4 挂进 restoreCart ⇒ 空跑
    samples.append(('挂进 restoreCart', 'G3b',
                    sub('      this._bwPurgePid = \'\'\n      this.syncCart()',
                        '      this._bwPurgePid = \'\'\n      this._bwPurgeCartOnLoad((this.data.period || {}).id)\n      this.syncCart()')))
    # S5 restoreCart 不置空 ⇒ 切店后新车不清零
    samples.append(('restoreCart 不置空标记', 'G4',
                    sub('      this._bwPurgePid = \'\'\n      this.syncCart()',
                        '      this.syncCart()')))
    # S6 只存名字、不收集键 ⇒ 剔不了
    samples.append(('不收集购物车键', 'G5',
                    sub('      bwBadKeys.push(c.key)\n', '')))
    # S7 success 里顺手自动提交 ⇒ 空单报错
    samples.append(('剔完自动提交', 'G6',
                    sub("    wx.showToast({ title: '已移除 ' + n + ' 项，请确认后再次提交', icon: 'none', duration: 3000 })",
                        "    wx.showToast({ title: '已移除 ' + n + ' 项', icon: 'none' })\n    this.submit()")))
    # S8 静默清零（去掉 toast）⇒ 用户以为吃单
    samples.append(('静默清零', 'G7',
                    sub("""    wx.showToast({
      title: '已清零 ' + purged.n + ' 项（' + purged.brands.join('、') + '本期不可报）',
      icon: 'none', duration: 3000
    })""", '')))

    ok = 0
    for name, want, text in samples:
        errs, _ = check(text)
        hit = any(e.startswith(want) for e in errs)
        mark = '✅' if hit else '❌'
        print('  %s %-24s → %s %s' % (mark, name,
              '抓到' if hit else '**漏了**',
              ('（' + '；'.join(e for e in errs if e.startswith(want))[:70] + '）') if hit else ''))
        if hit:
            ok += 1
    print('自证 %d/%d %s' % (ok, len(samples), '全被抓' if ok == len(samples) else '有漏网'))
    return ok == len(samples)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', default=None, help='待检查的 fill.js 路径')
    ap.add_argument('--selftest', action='store_true', help='反向自证：坏样本必须被抓')
    a = ap.parse_args()
    if a.selftest:
        sys.exit(0 if selftest() else 1)
    p = Path(a.file) if a.file else DEFAULT_FILE
    if not p.exists():
        print('❌ 文件不存在：%s' % p)
        sys.exit(2)
    sys.exit(0 if run(p, '正式') else 1)


if __name__ == '__main__':
    main()
