#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v643 磁盘清理（方案 B）。默认 dry-run，加 --apply 才真删。
铁律：只处理白名单路径；绝不通配符整目录；每项先打印再删；删完对比 df。
"""
import os, sys, shutil, subprocess, datetime, time

APPLY = "--apply" in sys.argv
LOG = "/root/disk-cleanup-20261020.log"
CUTOFF_TMP = datetime.datetime(2026, 9, 21)   # /tmp 压缩包：9-20 及以前删（保留 9/21 以后的）
CUTOFF_BAK = datetime.datetime(2026, 10, 10)  # erp 日备：保留最近 10 天

# 白名单前缀 —— 不在此列的一律拒删
ALLOW_PREFIX = ("/tmp/", "/root/.cache/", "/opt/hergent-cn-v2/backup/", "/opt/hergent-erp/backups/")
# 绝对禁止
FORBID = {"/", "/tmp", "/root", "/opt", "/var", "/usr", "/opt/hergent-erp", "/opt/hergent-cn-v2"}
FORBID_EXACT = {
    "/opt/hergent-cn-v2/assets",
    "/var/www/hergent-updates",
    "/swapfile",
    "/opt/hergent-erp/erp.db",
    "/opt/hergent-erp/tenant_1.db",
    "/opt/hergent-erp/tenant_10.db",
}

ARCHIVE_EXT = (".tar.gz", ".tgz", ".zip", ".tar", ".tar.bz2", ".tar.xz")


def log(msg):
    line = msg if msg.endswith("\n") else msg + "\n"
    sys.stdout.write(line)
    sys.stdout.flush()
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(line)


def df_used():
    out = subprocess.run(["df", "-h", "/"], capture_output=True, text=True).stdout.strip().splitlines()
    return out[-1]


def guard(path):
    p = os.path.abspath(path)
    if p in FORBID or p in FORBID_EXACT:
        return "禁止删除的路径"
    if not any(p.startswith(x) for x in ALLOW_PREFIX):
        return "不在白名单前缀内"
    if os.path.islink(p):
        return "是符号链接"
    if not (os.path.isfile(p) or os.path.isdir(p)):
        return "不存在"
    return None


def size_of(path):
    if os.path.isfile(path):
        return os.path.getsize(path)
    total = 0
    for root, dirs, files in os.walk(path):
        for fn in files:
            fp = os.path.join(root, fn)
            try:
                total += os.lstat(fp).st_size
            except OSError:
                pass
    return total


def mtime_of(path):
    return datetime.datetime.fromtimestamp(os.path.getmtime(path))


def rm(path):
    if os.path.isdir(path):
        shutil.rmtree(path)
    else:
        os.remove(path)


def human(n):
    return "%.1f MB" % (n / 1048576.0) if n < 1073741824 else "%.2f GB" % (n / 1073741824.0)


def run_stage(name, items):
    """items: [(path, reason)]"""
    if not items:
        log("\n[%s] 无候选" % name)
        return 0
    total = sum(size_of(p) for p, _ in items)
    log("\n[%s] 共 %d 项 / %s" % (name, len(items), human(total)))
    freed = 0
    skipped = []
    for p, reason in items:
        bad = guard(p)
        if bad:
            skipped.append((p, bad))
            log("   跳过  %s  (%s)" % (p, bad))
            continue
        sz = size_of(p)
        if APPLY:
            try:
                rm(p)
                freed += sz
                log("   删除  %-58s %10s  %s" % (p, human(sz), reason))
            except Exception as e:
                log("   失败  %s  -> %s" % (p, e))
                skipped.append((p, str(e)))
        else:
            log("   待删  %-58s %10s  %s" % (p, human(sz), reason))
            freed += sz
    log("   >> 小计 %s%s" % (human(freed), "" if APPLY else "（dry-run 未执行）"))
    return freed


def main():
    log("\n" + "=" * 78)
    log("%s  v643 磁盘清理 模式=%s" % (datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                                      "APPLY" if APPLY else "DRY-RUN"))
    log("df 前: " + df_used())

    # ---------- S1: /tmp 压缩包 + /tmp/hergent-backup 目录 ----------
    s1 = []
    for fn in sorted(os.listdir("/tmp")):
        p = os.path.join("/tmp", fn)
        if not os.path.isfile(p):
            continue
        if not fn.lower().endswith(ARCHIVE_EXT):
            continue
        if mtime_of(p) <= CUTOFF_TMP:
            s1.append((p, "旧压缩包 %s" % mtime_of(p).strftime("%m-%d")))
    hb = "/tmp/hergent-backup"
    if os.path.isdir(hb) and mtime_of(hb) <= CUTOFF_TMP:
        s1.append((hb, "旧快照目录 %s" % mtime_of(hb).strftime("%m-%d")))
    f1 = run_stage("S1 /tmp 旧压缩包与快照（<= 2026-09-20）", s1)

    # ---------- S2: 系统日志 ----------
    log("\n[S2 journal 日志压缩到 150M]")
    before = subprocess.run(["journalctl", "--disk-usage"], capture_output=True, text=True).stdout.strip()
    log("   前: " + before)
    if APPLY:
        r = subprocess.run(["journalctl", "--vacuum-size=150M"], capture_output=True, text=True)
        log("   " + (r.stdout or r.stderr).strip().replace("\n", "\n   "))
        log("   后: " + subprocess.run(["journalctl", "--disk-usage"], capture_output=True, text=True).stdout.strip())
    else:
        log("   待执行: journalctl --vacuum-size=150M")

    # ---------- S3: 包管理器缓存 ----------
    s3 = []
    for sub in ("pip", "uv", "npm", "node-gyp"):
        p = "/root/.cache/" + sub
        if os.path.isdir(p):
            s3.append((p, "包管理器缓存（可重新下载）"))
    f3 = run_stage("S3 /root/.cache 包缓存", s3)

    # ---------- S4: 5 个月前的整站快照 ----------
    s4 = []
    p = "/opt/hergent-cn-v2/backup/20260514_155901"
    if os.path.isdir(p):
        s4.append((p, "2026-05-14 整站快照（差 90+ 版）"))
    f4 = run_stage("S4 超期整站快照", s4)

    # ---------- S5: 后端每日备份，保留最近 10 天 ----------
    bakdir = "/opt/hergent-erp/backups"
    s5 = []
    if os.path.isdir(bakdir):
        for fn in sorted(os.listdir(bakdir)):
            p = os.path.join(bakdir, fn)
            try:
                if mtime_of(p) < CUTOFF_BAK:
                    s5.append((p, "备份 %s" % mtime_of(p).strftime("%Y-%m-%d")))
            except OSError:
                pass
    f5 = run_stage("S5 后端备份（保留 2026-10-10 起）", s5)

    log("\n" + "-" * 78)
    log("预计/实际释放: %s" % human(f1 + f3 + f4 + f5))
    log("df 后: " + df_used())
    if not APPLY:
        log("\n这是 dry-run。确认后加 --apply 执行。")


if __name__ == "__main__":
    main()
