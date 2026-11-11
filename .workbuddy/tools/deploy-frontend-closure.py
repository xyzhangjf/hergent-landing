#!/usr/bin/env python3
"""部署后校验：入口依赖闭包是否全部可达（v583 血案工具化）。

为什么必须做（2026-10-18 v583 实测）：
  只把「改动的那几个 chunk」传上去是**不够**的 —— 一次本地构建产出的 chunk 文件名，
  可能与线上现有那套**完全不同**（本次 190 个闭包文件里有 99 个线上没有）。
  于是 index.html 指向新 entry，而新 entry 引用的 Login / Shell / Forecast 全是 404
  ⇒ **整站白屏**，且 nginx 日志里只是几个 404，很容易被当成「没传完」而漏掉。

判据：拿 dist/index.html 做种子，递归解析 chunk 里的 `./xxx-hash.js|css` 与 `assets/xxx`，
      得到**闭包**（不是全目录：本仓 dist 累积了 1900+ 历史文件，全传会把线上搞成垃圾场）。
      然后对闭包里每个文件 curl 一次，非 200 即缺失。

用法：
  cd hergent-cn-v2
  python3 ../.workbuddy/tools/deploy-frontend-closure.py              # 只体检
  python3 ../.workbuddy/tools/deploy-frontend-closure.py --push       # 缺失的用 rsync 补传后复检

发版前守卫（2026-11-08 接入 / 2026-11-09 v833 扩为守卫清单）：
  带 --push 时会**强制**先逐个跑守卫（均 --strict），任一不通过直接 exit 3，
  绝不进入 rsync。两条的来源：
  ① forecast-agg-import-guard.py：11-08「编辑态合计全空」——Vue 漏 import 组件时
     vite build 照样成功、页面也不报错，只有静态守卫能拦住。
  ② ui-devtext-leak-audit.py：全站「后端/接口/缓存/暂存」这类实现层措辞会**直接显示
     给用户**，build 与页面都不报错，只有文案审计能拦住。
  不挂 prebuild —— ① 读的是 dist，构建前读到的还是上一版产物会误报；② 读的是 src，
  但一样该在「build 之后、补传之前」判，避免改了忘了跑。
  环境变量 HG_GUARD_ROOT 可指定守卫的检查目录（多仓 / 沙箱自证用，默认项目内 hergent-cn-v2）。
"""
import re, os, sys, subprocess, urllib.request, concurrent.futures

DIST = os.path.abspath(os.path.dirname(__file__) + '/../../hergent-cn-v2/dist')
ASSETS = os.path.join(DIST, 'assets')
BASE = os.environ.get('HG_SITE', 'https://hergent.cn')
HOST = os.environ.get('HG_HOST', 'root@47.113.224.140')
REMOTE = os.environ.get('HG_REMOTE', '/opt/hergent-cn-v2/assets/')
TOOLS = os.path.dirname(os.path.abspath(__file__))

# (显示名, 脚本名) —— 顺序即执行顺序；新增守卫只加一行。
GUARDS = [
    ('ForecastAgg 组件注册', 'forecast-agg-import-guard.py'),
    ('界面文案实现层措辞', 'ui-devtext-leak-audit.py'),
    # v842：期次选择器能整句显示期次名。同一 bug 已复发两次（v619/v842），必须进闸门。
    ('期次选择器完整显示', 'verify-period-pill-v842.py'),
]

RE_REL = re.compile(r'["\'()]\./\.?([\w\-.]+\.(?:js|css))')
RE_ASSET = re.compile(r'assets/([\w\-.]+\.(?:js|css))')


def closure():
    have = set(os.listdir(ASSETS))
    entry = open(os.path.join(DIST, 'index.html'), encoding='utf8').read()
    seen, queue = set(), RE_ASSET.findall(entry)
    while queue:
        f = queue.pop()
        if f in seen:
            continue
        seen.add(f)
        if f not in have or not f.endswith('.js'):
            continue
        src = open(os.path.join(ASSETS, f), encoding='utf8', errors='ignore').read()
        queue.extend([m for m in RE_REL.findall(src) + RE_ASSET.findall(src) if m not in seen])
    return sorted(seen), sorted(seen - have)


def head(name):
    url = BASE + '/assets/' + name
    try:
        req = urllib.request.Request(url, method='HEAD')
        with urllib.request.urlopen(req, timeout=20) as r:
            return name, r.status
    except urllib.error.HTTPError as e:
        return name, e.code
    except Exception as e:
        return name, 'ERR:' + type(e).__name__


def check(names):
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
        res = list(ex.map(head, names))
    return [n for n, code in res if code != 200]


def run_guard():
    """发版动作前的强制静态闸门；任一条不通过绝不进入补传。"""
    for i, (label, script) in enumerate(GUARDS, 1):
        cmd = [sys.executable, os.path.join(TOOLS, script), '--strict']
        guard_root = os.environ.get('HG_GUARD_ROOT')
        if guard_root:
            cmd += ['--root', guard_root]
        print('=== 发版前守卫 %d/%d：%s（--strict）==='
              % (i, len(GUARDS), label))
        rc = subprocess.run(cmd).returncode
        if rc != 0:
            print('❌ 守卫「%s」未通过（exit %d），已中止补传。' % (label, rc))
            print('   先跑 npm run build（postbuild 会自动跑两条守卫），修好后再发版。')
            sys.exit(3)
        print('=== 守卫「%s」通过 ===\n' % label)


def push(missing):
    if not missing:
        return
    lst = '/tmp/hg-closure-missing.txt'
    open(lst, 'w').write('\n'.join(missing) + '\n')
    subprocess.run(['rsync', '-az', '--files-from=' + lst, '.', HOST + ':' + REMOTE],
                   cwd=ASSETS, check=True)
    print('已补传 %d 个文件' % len(missing))


if __name__ == '__main__':
    # --push 是真正的发版动作：任何 rsync 之前先过守卫。
    # 不带 --push 的纯体检不跑守卫（查的是线上现状，不该被本地 dist 状态挡住）。
    if '--push' in sys.argv:
        run_guard()

    names, local_missing = closure()
    print('闭包文件数：%d' % len(names))
    if local_missing:
        print('❌ 本地 dist 缺文件（构建不完整）：', local_missing)
        sys.exit(2)
    bad = check(names)
    print('线上可达：%d / %d' % (len(names) - len(bad), len(names)))
    if bad and '--push' in sys.argv:
        print('补传缺失 %d 个…' % len(bad))
        push(bad)
        bad = check(names)
    if bad:
        print('❌ 仍不可达 %d 个：' % len(bad))
        for n in bad[:20]:
            print('   ', n)
        sys.exit(1)
    print('✅ 入口依赖闭包全部 200（整站可加载）')
