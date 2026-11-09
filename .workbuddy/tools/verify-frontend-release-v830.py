#!/usr/bin/env python3
"""v830 前端发版线上复核（B 组 v828 文案清理上线；A 组 v826/v827 不回退）。

判据（沿用 v826 G6 纪律：只扫**当前生效闭包**，不扫 assets 并集）：
  G1 线上首页返回新入口 index-CJfvqfYj.js，且与本地 dist/index.html 一致；
  G2 生效闭包全部文件线上逐字节一致（远端 md5sum vs 本地 hashlib）；
  G3 生效 .js 中 A 组(8)+B 组(19) 已清实现措辞 0 命中；
  G4 B 组改后 6 条新文案全部进包（证明 v828 真的生效，而非只换了入口）；
  G5 v823 判据特征 web_adjust 仍在生效 Forecast chunk（A 组上线成果未回退）；
  G6 生效闭包全部 HEAD 200；
  G7 非 hash 静态资源 + 旧入口 HEAD 200（回滚底牌仍在）。

用法：python3 .workbuddy/tools/verify-frontend-release-v830.py
"""
import hashlib
import os
import re
import shlex
import subprocess
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / 'hergent-cn-v2' / 'dist'
ASSETS = DIST / 'assets'
BASE = os.environ.get('HG_SITE', 'https://hergent.cn')
HOST = os.environ.get('HG_HOST', 'root@47.113.224.140')
REMOTE = os.environ.get('HG_REMOTE', '/opt/hergent-cn-v2/assets').rstrip('/')

RE_REL = re.compile(r'["\'()]\./\.?([\w\-.]+\.(?:js|css))')
RE_ASSET = re.compile(r'assets/([\w\-.]+\.(?:js|css))')
RE_STATIC = re.compile(r'(?:src|href)="(/[^"]+)"')

# v826 已删（A 组）且 v827 已验证线上 0 命中的高信号措辞
BAD_A = [
    '后端唯一实现', '并非接口异常', '不需要改后端代码', '全部读后端',
    '没有分车接口', '整单不落库', '所有筛选值都走数据库参数绑定',
    '数据来源：后端',
]
# v828 已删（B 组）的 19 个有效判串：全部来自被清 old、且 v828 复核确认
# 在当前全站源码零命中（按守则 §4 坑③，不用短通用词）
BAD_B = [
    '判据全部在服务端计算', '界面改写判据等于让', '不做任何二次加工',
    '数据由报表引擎按', '不做任何二次计算',
    '补齐方式：在', '保存会写进', '每一项以',
    '表示这张进项票与采购单的勾兑状态', '有值表示这张是某张蓝票的红冲票',
    '各用各的端点', '按地址字符串排序', '走批次感知的', '配送单的本体是',
    '不是独立单据表', '本地按「有配送状态」筛', '看板按文本精确分组',
    '创建后它立刻出现在下面的表格里', '点「配置权限」进入这个角色的明细',
]
BAD = BAD_A + BAD_B

# 正面证据：v828 改后新文案必须真的进生效 chunk
NEW_IN_BUILD = [
    '报表按已配置的数据口径生成', '请先完成这张报表的数据口径配置',
    '本页按统一判据给出自检结果', '只统计状态非已结清、且尚有余额的应收单',
    '配送信息记在', '司机姓名按填写的文字',
]
OLD_ENTRY = '/assets/index-D4H2wCNy.js'  # v827 入口，回滚底牌


def closure():
    have = set(os.listdir(ASSETS))
    entry = (DIST / 'index.html').read_text(encoding='utf8')
    seen, queue = set(), RE_ASSET.findall(entry)
    while queue:
        f = queue.pop()
        if f in seen:
            continue
        seen.add(f)
        if f not in have or not f.endswith('.js'):
            continue
        src = (ASSETS / f).read_text(encoding='utf8', errors='ignore')
        queue.extend([m for m in RE_REL.findall(src) + RE_ASSET.findall(src)
                      if m not in seen])
    return sorted(seen)


def md5_local(name):
    return hashlib.md5((ASSETS / name).read_bytes()).hexdigest()


def md5_remote(names):
    cmd = 'cd %s && md5sum -- %s' % (
        shlex.quote(REMOTE), ' '.join(shlex.quote(n) for n in names))
    p = subprocess.run(['ssh', '-o', 'BatchMode=yes', HOST, cmd],
                       capture_output=True, text=True)
    out = {}
    for line in p.stdout.splitlines():
        parts = line.split(None, 1)
        if len(parts) == 2 and re.fullmatch(r'[0-9a-f]{32}', parts[0]):
            out[parts[1].strip()] = parts[0]
    return out, p.returncode, p.stderr.strip()


def head(path):
    try:
        req = urllib.request.Request(BASE + path, method='HEAD')
        with urllib.request.urlopen(req, timeout=25) as r:
            return path, r.status
    except urllib.error.HTTPError as e:
        return path, e.code
    except Exception as e:
        return path, 'ERR:' + type(e).__name__


def get_js(name):
    try:
        with urllib.request.urlopen(BASE + '/assets/' + name, timeout=30) as r:
            return name, r.read().decode('utf8', 'ignore')
    except Exception as e:
        return name, 'ERR:' + type(e).__name__


def ok(flag):
    return '✅' if flag else '❌'


def main():
    fails = []
    names = closure()
    print('生效闭包文件数：%d（本地 dist/index.html 递归解析）' % len(names))

    # ── G1 首页入口 ─────────────────────────────────────────────
    local_entry = (DIST / 'index.html').read_text(encoding='utf8')
    want = sorted(set(RE_ASSET.findall(local_entry)))
    with urllib.request.urlopen(BASE + '/', timeout=25) as r:
        online_html = r.read().decode('utf8', 'ignore')
        home_status = r.status
    got = sorted(set(RE_ASSET.findall(online_html)))
    g1 = home_status == 200 and got == want and 'index-CJfvqfYj.js' in online_html
    print('G1 线上首页入口：%s HTTP %d｜本地 %s｜线上 %s'
          % (ok(g1), home_status, ','.join(want), ','.join(got)))
    if not g1:
        fails.append('G1')

    # ── G2 生效闭包逐字节一致 ───────────────────────────────────
    loc = {n: md5_local(n) for n in names}
    rem, rc, err = md5_remote(names)
    missing = [n for n in names if n not in rem]
    differ = [n for n in names if n in rem and rem[n] != loc[n]]
    g2 = not missing and not differ and rc == 0
    print('G2 线上/本地逐字节一致：%s %d/%d 全等｜缺失 %d｜不一致 %d｜远端 rc=%d'
          % (ok(g2), len(names) - len(missing) - len(differ), len(names),
             len(missing), len(differ), rc))
    if missing:
        print('   缺失样例：', missing[:5])
    if differ:
        print('   不一致样例：', differ[:5])
    if err:
        print('   远端 stderr：', err[:300])
    if not g2:
        fails.append('G2')

    # ── G3/G4/G5 拉取生效 .js 内容扫描 ──────────────────────────
    js = [n for n in names if n.endswith('.js')]
    with ThreadPoolExecutor(max_workers=12) as ex:
        blobs = list(ex.map(get_js, js))
    errs = [n for n, s in blobs if s.startswith('ERR:')]
    alljs = '\n'.join(s for _, s in blobs if not s.startswith('ERR:'))
    hits = {b: alljs.count(b) for b in BAD if b in alljs}
    g3 = not errs and not hits
    print('G3 生效 %d 个 .js 中 A+B 组旧措辞（%d 个判串）：%s 命中 %d｜取回失败 %d'
          % (len(js), len(BAD), ok(g3), len(hits), len(errs)))
    if hits:
        print('   ', hits)
    if errs:
        print('   取回失败样例：', errs[:5])
    if not g3:
        fails.append('G3')

    new_hit = [s for s in NEW_IN_BUILD if s in alljs]
    g4 = len(new_hit) == len(NEW_IN_BUILD)
    print('G4 B 组改后新文案进包：%s %d/%d' % (ok(g4), len(new_hit), len(NEW_IN_BUILD)))
    if not g4:
        print('   缺失：', [s for s in NEW_IN_BUILD if s not in alljs])
        fails.append('G4')

    fc = [n for n in js if n.startswith('Forecast-')]
    fc_text = '\n'.join(s for n, s in blobs if n in fc)
    n_web_adjust = fc_text.count('web_adjust')
    g5 = bool(fc) and n_web_adjust >= 1
    print('G5 v823 判据同源特征 web_adjust：%s 生效 Forecast chunk %s，出现 %d 次'
          % (ok(g5), ','.join(fc), n_web_adjust))
    if not g5:
        fails.append('G5')

    # ── G6 闭包 HEAD 全 200 ─────────────────────────────────────
    with ThreadPoolExecutor(max_workers=12) as ex:
        res = list(ex.map(head, ['/assets/' + n for n in names]))
    bad = [(p, c) for p, c in res if c != 200]
    g6 = not bad
    print('G6 生效闭包 HEAD：%s %d/%d 200' % (ok(g6), len(res) - len(bad), len(res)))
    if bad:
        print('   ', bad[:5])
    if not g6:
        fails.append('G6')

    # ── G7 非 hash 静态资源 + 旧入口回滚底牌 ────────────────────
    statics = sorted(set(RE_STATIC.findall(local_entry)) - {'/'})
    statics = [s for s in statics if not s.startswith('/assets/')]
    with ThreadPoolExecutor(max_workers=8) as ex:
        sres = list(ex.map(head, statics + [OLD_ENTRY]))
    sbad = [(p, c) for p, c in sres if c != 200]
    g7 = not sbad
    print('G7 静态资源 + 旧入口回滚底牌：%s %d/%d 200｜%s'
          % (ok(g7), len(sres) - len(sbad), len(sres),
             ','.join(statics + [OLD_ENTRY])))
    if sbad:
        print('   ', sbad)
    if not g7:
        fails.append('G7')

    print('\n' + '=' * 62)
    if fails:
        print('❌ 未通过：' + '、'.join(fails))
        return 1
    print('✅ v830 线上复核全绿：B 组文案已生效且新文案进包、A 组/v823 未回退、'
          '产物逐字节一致、整站可加载、回滚底牌仍在')
    return 0


if __name__ == '__main__':
    sys.exit(main())
