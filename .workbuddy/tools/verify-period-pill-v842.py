#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v842 守卫：Web「本期预报」页顶部期次选择器必须能整句显示期次名。

背景 —— 同一个 bug 已经复发两次，两次都是「名字变长、上限是死的」：
  · v619（2026-09）上限 150px 装不下「2026-10-19 报单期次」⇒ 末段被裁；
  · v842（2026-11-11）上限 208px 装不下 v803 改格式后的「11月10日报单 · 11月14日到货」⇒ 末尾「货」被裁。
老板两次的原话都是「期次没有完整显示」。

本守卫守的是**这次定下的那几个判据**，不是守「字数」：
  G1 字号必须是 var(--fs-base)（13px，与同排按钮一致）。回到 --fs-md(14px) 就是复发的起点。
  G2 宽屏档 max-width 必须 ≥ 212px；窄档（≤1369）必须 ≥ 160px（v842 实测 1280 不折行上限 164）。
  G3 必须是 appearance:none + 自绘箭头（背景 svg + position）。删了背景图 = 用户看不到下拉暗示。
  G4 模板上必须有 :title 全名兜底，且 computed 里真的拼了「报单 / 到货」（窄档唯一读全名的途径）。
  G5 不许回退成 max-width:150px（v619/v842 两次的病灶值）。

⚠️ 本守卫**不**用「文字宽 + padding ≤ max-width」这种数值推导做判据 —— v842 连推两次都说
   「够」，截图一看末尾「货」就是没了（漏了浏览器给 select 的内部预留）。数值只能当提示，
   真判据是截图目视，见 .workbuddy/tools/v842-final.mjs。

用法：
  python3 verify-period-pill-v842.py            # 体检
  python3 verify-period-pill-v842.py --selftest # 反向自证：故意改坏，必须被抓
"""
import re
import sys
import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VUE = ROOT / 'hergent-cn-v2/src/pages/Forecast.vue'

HEAD = 'v842-期次选择器'


def strip_css_comments(s):
    return re.sub(r'/\*.*?\*/', '', s, flags=re.S)


def block_of(css, selector):
    """取某个选择器的声明块。selector 传裸类名（如 '.sel-period'），花括号由本函数补。"""
    # 必须锚行首：`.toolbar .sel-period{max-width:...}` 也在文件里，不锚会取到那条分档规则
    m = re.search(r'^[ \t]*' + re.escape(selector) + r'\s*\{([^}]*)\}', css, re.M)
    return m.group(1) if m else None


def check(css_text, vue_text):
    errs, notes = [], []
    css = strip_css_comments(css_text)

    # ---- G1 字号 ----
    base = block_of(css, '.sel-period')
    if base is None:
        # 源码里可能是 `.sel-period{width:auto;...` 换行写，正则已允许 \s*
        errs.append('G1 找不到 .sel-period 规则')
    else:
        if 'font-size:var(--fs-base)' not in base.replace(' ', ''):
            errs.append('G1 .sel-period 字号不是 var(--fs-base)（13px）—— 14px 装不下整句')
        if re.search(r'font-size:\s*var\(--fs-md\)', base):
            errs.append('G1 .sel-period 被改回 var(--fs-md)（14px）')
        # ---- G3 自绘箭头 ----
        flat = base.replace(' ', '').replace('\n', '')
        if 'appearance:none' not in flat:
            errs.append('G3 .sel-period 没有 appearance:none（原生箭头会吃掉宽度、外观也不可控）')
        if 'background-image:url(' not in flat:
            errs.append('G3 .sel-period 缺自绘箭头背景图（删了就没有下拉暗示了）')
        if 'background-position:right' not in flat:
            errs.append('G3 .sel-period 缺 background-position（箭头会跑到左上角）')

    # ---- G2 分档宽度（默认档必须从**主规则块**里取；不能用全文件第一个 .sel-period{max-width，
    #      那会取到 `.toolbar .sel-period{max-width:212px}` 这条分档规则 ⇒ 主规则改成 208 也放行）----
    if base is not None:
        m_mw = re.search(r'max-width:\s*(\d+)px', base)
        if not m_mw:
            errs.append('G2 主规则没有 max-width')
        elif int(m_mw.group(1)) < 212:
            errs.append('G2 默认 max-width=%spx < 212px' % m_mw.group(1))
        else:
            notes.append('G2 默认档 max-width=%spx' % m_mw.group(1))

    for mw, tag in re.findall(r'@media\(max-width:(\d+)px\)\s*\{', css)[:0] or []:
        pass
    narrow = re.search(r'@media\(max-width:1369px\)\{.*?\.toolbar \.sel-period\{max-width:(\d+)px',
                       css, re.S)
    if not narrow:
        errs.append('G2 找不到 ≤1369 档的 .toolbar .sel-period 宽度规则')
    elif int(narrow.group(1)) < 160:
        errs.append('G2 ≤1369 档 max-width=%spx < 160px' % narrow.group(1))

    # ---- G5 不许回到 150（编辑态 .tb-dense 的 150/126 是有意取舍，不在本条范围内）----
    for m in re.finditer(r'\.sel-period\{max-width:(\d+)px\}', css):
        ctx = css[max(0, m.start() - 40):m.start()]
        if 'tb-dense' in ctx:
            continue
        if int(m.group(1)) < 160:
            errs.append('G5 出现 max-width=%spx（<160，v619/v842 的病灶值）' % m.group(1))

    # ---- G4 title 兜底 ----
    tpl = re.search(r'<select[^>]*sel-period[^>]*>', vue_text)
    if not tpl:
        errs.append('G4 模板里找不到 class 含 sel-period 的 <select>')
    elif ':title="periodSelTitle"' not in tpl.group(0):
        errs.append('G4 select 缺 :title="periodSelTitle"（窄档没有别的途径读全名）')
    m_c = re.search(r'const\s+periodSelTitle\s*=\s*computed\(\(\)\s*=>\s*\{(.*?)\n\}\)', vue_text, re.S)
    if not m_c:
        errs.append('G4 找不到 periodSelTitle computed')
    else:
        body = m_c.group(1)
        for want, why in (('p.name', '期次名'), ('报单', '报单窗口'), ('到货', '到货日')):
            if want not in body:
                errs.append('G4 periodSelTitle 没拼「%s」' % why)
    return errs, notes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', default=None)
    # 发版脚本 deploy-frontend-closure.py 会给 GUARDS 里每条都传 --strict / --root，
    # 本守卫没有"宽松模式"（永远严格），但必须**接受**这两个参数 —— 否则 argparse 直接报
    # exit 2，发版被一条"参数不认识"拦下，而不是被真问题拦下。
    ap.add_argument('--strict', action='store_true')
    ap.add_argument('--root', default=None)
    ap.add_argument('--selftest', action='store_true')
    a = ap.parse_args()
    if a.file:
        f = Path(a.file)
    elif a.root:
        f = Path(a.root) / 'src/pages/Forecast.vue'
    else:
        f = VUE
    if not f.exists():
        print('✗ 文件不存在：%s' % f)
        sys.exit(4)
    src = f.read_text(encoding='utf-8')

    if a.selftest:
        errs, _ = check(src, src)
        if errs:
            print('✗ 自证前提不成立 —— 基线自己就有问题：%s' % errs)
            sys.exit(2)
        cases = [
            ('字号改回 14px', lambda s: s.replace(
                '.sel-period{width:auto;max-width:212px;height:32px;font-size:var(--fs-base);',
                '.sel-period{width:auto;max-width:212px;height:32px;font-size:var(--fs-md);'), 'G1'),
            ('删掉自绘箭头', lambda s: re.sub(r'background-image:url\("data:image/svg\+xml[^"]*"\);', '', s), 'G3'),
            ('默认宽度回退 208', lambda s: s.replace('max-width:212px;height:32px;font-size',
                                                    'max-width:208px;height:32px;font-size'), 'G2'),
            ('窄档回退 150', lambda s: s.replace('.toolbar .sel-period{max-width:160px}',
                                                '.toolbar .sel-period{max-width:150px}'), 'G2'),
            ('删掉 title 兜底', lambda s: s.replace(':title="periodSelTitle"', ''), 'G4'),
            ('title 不再拼到货日', lambda s: s.replace(
                '  if (p.arrival_date) seg.push(\'到货 \' + p.arrival_date)\n', ''), 'G4'),
            ('去掉 appearance:none', lambda s: s.replace('appearance:none;-webkit-appearance:none;',
                                                         '', 1), 'G3'),
        ]
        bad = 0
        for name, fn, tag in cases:
            mutated = fn(src)
            if mutated == src:
                print('[自证] ❌ %s —— 样本没改动文件，判据可能已失效' % name)
                bad += 1
                continue
            e, _ = check(mutated, mutated)
            hit = any(x.startswith(tag) for x in e)
            print('[自证] %s %s → %s' % ('✅' if hit else '❌', name, ('命中 ' + tag) if hit else ('未命中，实际：%s' % e[:2])))
            if not hit:
                bad += 1
        print('自证：%d/%d 抓到位' % (len(cases) - bad, len(cases)))
        sys.exit(0 if bad == 0 else 1)

    errs, notes = check(src, src)
    for n in notes:
        print('  · %s' % n)
    if errs:
        print('✗ %s：%d 项不达标' % (HEAD, len(errs)))
        for e in errs:
            print('   - %s' % e)
        sys.exit(1)
    print('✅ %s：G1~G5 全绿（13px · 212/160 · 自绘箭头 · title 兜底 · 无 150 回退）' % HEAD)
    sys.exit(0)


if __name__ == '__main__':
    main()
