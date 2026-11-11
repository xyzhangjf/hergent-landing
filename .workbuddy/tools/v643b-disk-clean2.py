#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v643b 第二轮清理：erp-prod 实验目录 + /tmp 构建影子与测试库 + /root 旧安装包。
默认 dry-run，--apply 才删。全部为显式清单，无通配符。
"""
import os, sys, shutil, subprocess, datetime

APPLY = "--apply" in sys.argv
LOG = "/root/disk-cleanup-20261020.log"

FORBID = {
    "/", "/tmp", "/root", "/opt",
    "/opt/hergent-cn-v2", "/opt/hergent-erp", "/var", "/usr", "/home",
    "/swapfile",
}
# 绝对保留（再怎么写进清单也不删）
KEEP = {
    "/root/hergent/hermes.tar.gz",
    "/tmp/hergent-erp-bak-20261014-154628",
}

# ---------- 显式清单 ----------
TARGETS = []

# A. /tmp 构建影子 / 预览 / 恢复目录（8-10 月的一次性产物）
for d in [
    "v317-preview", "v381-src", "v325-shadow-k286d_u5", "v325-shadow-e2r8953_",
    "v312-shadow-51ga7pqb", "v369sh", "shadow_v386", "v310-shadow", "shadow_v305",
    "permfix_shadow_mtnnlp64", "permfix_shadow_93k_bn3j", "recover",
    "v362_prod_7d0d6bh3", "v362_prod_6c1ryb37", "v264probe", "t5_verify",
    "backup_v196_20260919_093910",
]:
    TARGETS.append(("/tmp/" + d, "构建影子/预览目录"))

# B. /tmp 一次性测试库与旧代码副本
for f in [
    "test-v525b.db", "test-transfer.db", "t1test.db", "v316d-tenant1-snapshot.db",
    "test-v525b.db.v525b-transfer-bak", "test-transfer.db.v525b-transfer-bak",
    "v364-tenant1-snap.db", "bk_ut.db", "tenant_1_test.db", "tenant_1_current_test.db",
    "t1_ps4096.db", "e2e_tenant.db",
    "tenant_1_import_bak_20260728_215804.db", "tenant_1_import_bak_20260728_215351.db",
    "tenant_1_import_bak_20260728_215221.db", "tenant_1_import_bak_20260728_214942.db",
    "tenant_1_import_bak_20260728_214840.db", "tenant_1_import_bak_20260728_214713.db",
    "tenant_1_import_bak_20260728_214519.db",
    "hergent-pre-zhoupu.db", "mainonly_erp.db", "erp_recovered.db",
    "tenant1_recovered.db", "mainonly_tenant_1.db",
    "v355-erp_db.py", "v339-erpdb.py", "js2.js", "hergent.log", "v.zip",
]:
    TARGETS.append(("/tmp/" + f, "一次性测试产物"))

# C. 6 月那套 Frappe/ERPNext 实验目录（无任何 systemd/nginx/cron 引用）
TARGETS.append(("/opt/hergent-erp-prod", "6 月 Frappe 实验目录（无引用）"))

# D. /root 旧版桌面端安装包 + NSIS 解包临时目录 + npm 缓存
for f in [
    "Hergent-Full-Setup-1.0.86.exe",
    "Hergent-1.0.86-setup.exe",
    "$PLUGINSDIR",
    "hergent/Hergent-Setup-1.0.82.exe",
    "hergent/hergent-setup-windows.zip",
    ".npm",
]:
    TARGETS.append(("/root/" + f, "旧安装包/解包临时/包缓存"))


def log(msg):
    line = msg if msg.endswith("\n") else msg + "\n"
    sys.stdout.write(line)
    sys.stdout.flush()
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(line)


def df_line():
    return subprocess.run(["df", "-h", "/"], capture_output=True, text=True).stdout.strip().splitlines()[-1]


def size_of(path):
    if os.path.isfile(path):
        return os.path.getsize(path)
    total = 0
    for root, dirs, files in os.walk(path):
        for fn in files:
            try:
                total += os.lstat(os.path.join(root, fn)).st_size
            except OSError:
                pass
    return total


def human(n):
    return "%.1f MB" % (n / 1048576.0) if n < 1073741824 else "%.2f GB" % (n / 1073741824.0)


def guard(p):
    if p in FORBID:
        return "禁止删除"
    if p in KEEP:
        return "保留项"
    if os.path.islink(p):
        return "符号链接"
    if not (os.path.isfile(p) or os.path.isdir(p)):
        return "不存在"
    return None


def main():
    log("\n" + "=" * 78)
    log("%s  v643b 第二轮清理  模式=%s" % (datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                                          "APPLY" if APPLY else "DRY-RUN"))
    log("df 前: " + df_line())

    freed = 0
    fail = 0
    for p, reason in TARGETS:
        bad = guard(p)
        if bad:
            log("   跳过  %-52s (%s)" % (p, bad))
            continue
        sz = size_of(p)
        if not APPLY:
            log("   待删  %-52s %10s  %s" % (p, human(sz), reason))
            freed += sz
            continue
        try:
            shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
            freed += sz
            log("   删除  %-52s %10s  %s" % (p, human(sz), reason))
        except Exception as e:
            fail += 1
            log("   失败  %s -> %s" % (p, e))

    log("-" * 78)
    log("释放: %s   失败: %d" % (human(freed), fail))
    log("df 后: " + df_line())
    if not APPLY:
        log("\n这是 dry-run。确认后加 --apply。")


if __name__ == "__main__":
    main()
