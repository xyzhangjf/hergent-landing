#!/usr/bin/env python3
"""列设置复选框「防回归」静态护栏（v677）

为什么需要它：`@click.prevent="toggleCol(...)"` + 单向 `:checked` 这个写法**已经复发过一次**
（v669 修好 → 后来被改回 → v677 用户又报「勾选和取消勾选都没有变化」）。
它极难被测出来：JS `el.click()` 没有 pre-click activation，用 el.click() 的探针一律判 PASS
（v669、v677 各被骗一次），只有 CDP 真鼠标才复现。⇒ 必须靠静态扫描兜住。

判据（只认真正会坏的那种写法）：
  `<input type="checkbox">` 的 `@click` **带 `.prevent`** 修饰符，且处理函数是 toggle 系 ⇒ FAIL。
  为什么只有 `.prevent` 才坏：不带 prevent 时浏览器把 checked 翻到新值、Vue 随后写同向的值，
  两者一致，没问题；正是 `preventDefault()` 让浏览器在事件派发结束后**还原**翻转，
  而 Vue 只在 vnode prop 变化时写 DOM ⇒ 不再 patch ⇒ 勾选态与真值永久相反。
  （v677 实测：Forecast 行选中框 `@click.stop="toggleRowSel"` 不带 prevent，一直正常 ⇒ 不算。）
"""
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'hergent-cn-v2', 'src')
ROOT = os.path.normpath(ROOT)

INPUT_RE = re.compile(r'<input\b[^>]*type="checkbox"[^>]*>', re.S)
CLICK_RE = re.compile(r'@click((?:\.\w+)*)="([^"]*)"')
TOGGLE_RE = re.compile(r'[Tt]oggle\w*\(|onColCheck\(|onCheck\(')


def collect():
    files = []
    for dirpath, _dirs, names in os.walk(ROOT):
        if 'node_modules' in dirpath:
            continue
        for n in names:
            if n.endswith('.vue'):
                files.append(os.path.join(dirpath, n))
    return files


def main():
    fails, oks, wired = [], [], []
    for path in collect():
        with open(path, encoding='utf-8') as f:
            text = f.read()
        for m in INPUT_RE.finditer(text):
            tag = m.group(0)
            line = text[:m.start()].count('\n') + 1
            rel = os.path.relpath(path, ROOT)
            for cm in CLICK_RE.finditer(tag):
                mods, expr = cm.group(1), cm.group(2)
                if '.prevent' in mods and TOGGLE_RE.search(expr):
                    fails.append((rel, line, mods + '=' + expr, tag.replace('\n', ' ')[:150]))
                else:
                    oks.append((rel, line, mods + '=' + expr))
            # 列设置面板的复选框必须走 @change + onColCheck/onCheck
            ch = re.search(r'@change="((?:onColCheck|onCheck)\([^"]*)"', tag)
            if ch:
                wired.append((rel, line, ch.group(1)))

    for rel, line, expr in wired:
        print('WIRED | %s:%d  @change="%s"' % (rel, line, expr))
    for rel, line, expr in oks:
        print('PASS  | %s:%d  @click%s （不带 .prevent，安全）' % (rel, line, expr))
    for rel, line, expr, tag in fails:
        print('FAIL  | %s:%d  复选框 @click%s' % (rel, line, expr))
        print('        %s' % tag)
        print('        ⇒ 改 @change（不 prevent）+ nextTick 按状态回写 el.checked。参见 Forecast.vue::onColCheck')
    print()
    print('合计：列设置接线 %d 处 / PASS %d / FAIL %d' % (len(wired), len(oks), len(fails)))
    if not wired:
        print('⚠️ 一处列设置复选框接线都没扫到 —— 选择器或类名变了？护栏可能已空转，先核对再信它。')
        return 1
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
