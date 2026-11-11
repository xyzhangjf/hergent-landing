#!/usr/bin/env python3
# v640：把「租户网关迁出后端 cgroup」接进代码（_spawn 拉起来就搬 + ensure_running 自愈补搬）
import re
import sys

P = "/opt/hergent-erp/hermes_tenants.py"
s = open(P, encoding="utf-8").read()
orig = s

# ---------- 1. 常量 ----------
A1 = 'TENANT_KILL_HELPER = "/opt/hergent-erp/tools/tenant_kill.sh"\n'
NEW1 = A1 + '''# v640：租户 cgroup 助手（root 白名单）。把网关从后端 cgroup 搬进自己的 cgroup，
# 否则网关(250~410MB)+MCP(76MB)+send 子进程全记在 hergent-erp 的 MemoryHigh 上。
TENANT_CGROUP_HELPER = "/opt/hergent-erp/tools/tenant_cgroup.sh"
TENANT_CG_ROOT = "/sys/fs/cgroup/hergent_tenants"
TENANT_CG_HIGH_MB = 640      # 单租户软限（超了只节流它自己）
TENANT_CG_MAX_MB = 768       # 单租户硬顶（超了只 OOM 它自己）
'''
assert s.count(A1) == 1, "常量锚点不唯一"
s = s.replace(A1, NEW1)

# ---------- 2. 函数（插在 _spawn 之前） ----------
A2 = "def _spawn(tenant_id) -> int:"
NEW2 = '''def _tenant_cg(tenant_id) -> str:
    return "%s/t%d" % (TENANT_CG_ROOT, tenant_id)


def in_tenant_cgroup(tenant_id, pid=None) -> bool:
    """该租户网关是否已在自己独立的 cgroup 里（而不是后端 cgroup）。"""
    pid = pid or gateway_pid(tenant_id)
    if not pid:
        return False
    try:
        with open("/proc/%d/cgroup" % int(pid), "r") as f:
            line = f.read()
    except (OSError, ValueError):
        return False
    return ("::" + _tenant_cg(tenant_id)) in line


def move_to_tenant_cgroup(tenant_id, pid=None) -> dict:
    """v640：把该租户的进程从**后端 cgroup** 搬进独立 cgroup（幂等、软失败）。

    🔴 为什么必须搬：v635 用 `sudo -u hergent_t<N>` 把网关拉成**后端子进程**，
       cgroup 沿 fork 继承（`start_new_session` 带不走）⇒ 网关 + 它的 MCP 读表子进程
       + 它的 `hermes send` 子进程全部记在 `hergent-erp.service` 的 MemoryHigh 头上。
       实测：后端本体 258MB，整个 cgroup 却 1130MB，长期顶穿 1024M ⇒ 节流 356 次/秒，
       主进程自己也卡在 D 状态（mem_cgroup_handle_over_high）⇒ **整站白屏**。
       搬出来以后：① 后端预算只算自己；② 每租户独立 High/Max，
       一个租户跑飞只打死它自己（多租户隔离的硬要求，不只是省内存）。

    · 走 root 助手（跨 UID 写 cgroup 需要特权）；助手按 UID 归集，
      连 MCP / send 等子进程一起搬。
    · 租户账号不存在时助手直接退出（**绝不回退去搬 hergent 的进程**）。
    · 任何失败只记日志、不影响网关拉起（搬家失败不该把通道打死）。
    """
    pid = pid or gateway_pid(tenant_id)
    if pid and in_tenant_cgroup(tenant_id, pid):
        return {"ok": True, "already": True}
    try:
        p = subprocess.run(
            ["sudo", "-n", TENANT_CGROUP_HELPER, str(tenant_id),
             str(TENANT_CG_HIGH_MB), str(TENANT_CG_MAX_MB)],
            capture_output=True, text=True, timeout=60,
        )
        out = ((p.stdout or "") + (p.stderr or "")).strip()
        if p.returncode == 0:
            log.info("[hermes_tenants] 网关已迁入独立 cgroup tenant=%s → %s",
                     tenant_id, out.replace("\\n", " | "))
            return {"ok": True, "msg": out}
        log.warning("[hermes_tenants] 迁 cgroup 失败 tenant=%s rc=%s → %s",
                    tenant_id, p.returncode, out)
        return {"ok": False, "rc": p.returncode, "msg": out}
    except Exception as e:                                      # noqa: BLE001
        log.warning("[hermes_tenants] 迁 cgroup 异常 tenant=%s: %s", tenant_id, e)
        return {"ok": False, "msg": str(e)}


''' + A2
assert s.count(A2) == 1, "_spawn 锚点不唯一"
s = s.replace(A2, NEW2)

# ---------- 3. _spawn 里立刻搬家 ----------
A3 = """    return p.pid


def _kill_pid_via_sudo(tenant_id) -> bool:"""
NEW3 = """    # v640：fork 后**立刻**搬进独立 cgroup —— 越早搬，滞留在后端 cgroup 的
    # "在途页面"越少（cgroup v2 已记账的页面不会随进程迁移，只能等进程重新分配）。
    move_to_tenant_cgroup(tenant_id, p.pid)
    return p.pid


def _kill_pid_via_sudo(tenant_id) -> bool:"""
assert s.count(A3) == 1, "_spawn return 锚点不唯一"
s = s.replace(A3, NEW3)

# ---------- 4. ensure_running 自愈补搬（存量 v635 网关） ----------
A4 = """                        "tenant=%s → %s", tenant_id, res)
            return res
        return None"""
NEW4 = """                        "tenant=%s → %s", tenant_id, res)
            return res
        if not in_tenant_cgroup(tenant_id):
            # v640：进程在、但还留在后端 cgroup 里（v635 时代拉起的）⇒ 顺手搬走。
            # 幂等：已在独立组里就一次 /proc 读，不打 sudo。
            move_to_tenant_cgroup(tenant_id)
        return None"""
assert s.count(A4) == 1, "ensure_running 锚点不唯一"
s = s.replace(A4, NEW4)

assert s != orig
open(P, "w", encoding="utf-8").write(s)
print("patched OK")
