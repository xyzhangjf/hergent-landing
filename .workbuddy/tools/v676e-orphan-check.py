#!/usr/bin/env python3
"""v676：列设置面板「孤儿类」静态核对。

判据：模板里用到的 `.col-menu*` / `.cm-*` / `.scheme-*` 类，必须在
      src/styles/col-menu.css 或该页 <style> 里有定义。
由来：v676 之前 `.cm-label` / `.col-menu-add` / `.col-menu-schemes` / `.scheme-row` /
      `.scheme-name-ipt` 全站零样式，而 InvPurchaseList 的注释却写着「全局层已有」
      ⇒ 面板一半控件落回浏览器原生样式，观感突兀且没人发现。
      这类「注释说已有、实际没有」的缺陷只能靠机械核对兜住。
"""
import re, sys, pathlib

ROOT = pathlib.Path('/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/src')
GLOBAL_CSS = ROOT / 'styles' / 'col-menu.css'
PAGES = [ROOT / 'pages' / 'Forecast.vue', ROOT / 'pages' / 'inventory' / 'InvPurchaseList.vue']

PREFIX = re.compile(r'^(col-menu|cm-|scheme-)')


def defined_classes(css_text):
    return set(re.findall(r'\.([A-Za-z][\w-]*)', css_text))


def template_classes(vue_text):
    """取 `<template>`（根级）到 `<script`/`<style` 之前的整段模板 —— 不能用
    `<template>(.*?)</template>` 非贪婪：文件里先出现的往往是 `<template v-for>`，
    匹配会在它的内层闭合处截断，导致整页「0 个面板类」的假绿。"""
    start = vue_text.find('<template>')
    if start < 0:
        start = 0
    tail = len(vue_text)
    for marker in ('<script', '<style'):
        i = vue_text.find(marker, start)
        if 0 <= i < tail:
            tail = i
    tpl = vue_text[start:tail]
    out = set()
    for attr in re.findall(r'class="([^"]*)"', tpl):
        for tok in attr.split():
            if PREFIX.match(tok):
                out.add(tok)
    return out


def main():
    global_cls = defined_classes(GLOBAL_CSS.read_text(encoding='utf-8'))
    bad = 0
    for page in PAGES:
        text = page.read_text(encoding='utf-8')
        style = re.search(r'<style[^>]*>(.*?)</style>', text, re.S)
        local_cls = defined_classes(style.group(1)) if style else set()
        used = template_classes(text)
        missing = sorted(c for c in used if c not in global_cls and c not in local_cls)
        tag = page.name
        if missing:
            bad += 1
            print(f'FAIL | {tag} 有 {len(missing)} 个无样式类：{missing}')
        else:
            print(f'PASS | {tag} 用到 {len(used)} 个面板类，全部有样式定义')
    print('\n' + ('全部通过' if not bad else f'{bad} 个文件存在孤儿类'))
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
