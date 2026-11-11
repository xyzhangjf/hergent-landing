#!/bin/bash
# v640：把某个租户的进程从**后端 cgroup** 搬进独立 cgroup（**以 root 运行，仅供 sudo 白名单调用**）
#
# 🔴 为什么需要它
#   v635 用 `sudo -u hergent_t<N>` 把租户网关拉成**后端的子进程**，而 cgroup 沿 fork 继承
#   （`start_new_session` 带不走）⇒ 租户网关(250~410MB)、它的 MCP 读表子进程(76MB)、
#   它的 `hermes send` 子进程全部记在 `hergent-erp.service` 的 MemoryHigh 头上。
#   实测：后端本体 258MB，一整个 cgroup 却 1127MB，被 1024M 上限永久顶穿 ⇒
#   节流 356 次/秒，主进程自己也卡在 D 状态（mem_cgroup_handle_over_high）⇒ 整站白屏。
#
#   搬出来以后：① 后端预算只算自己；② 每租户独立 MemoryHigh/Max，
#   一个租户跑飞只打死它自己（多租户隔离的硬要求，不只是省内存）。
#
# 🔴 为什么连 `sudo` 包装进程也要搬（2026-10-20 实测踩坑）
#   `sudo` 会把收到的信号**转发给子进程**。包装进程留在后端 cgroup 里 ⇒
#   `systemctl restart hergent-erp` 的 control-group kill 打到 sudo ⇒ sudo 把 SIGTERM
#   转给 hermes ⇒ **重启 ERP 顺手掐断所有租户的副驾通道**（实测 t1/t10 网关一起消失）。
#   包装搬走还有第二个好处：hermes 子进程从**出生**就继承租户 cgroup，
#   不会先在错的账上分配几十上百 MB（cgroup v2 已记账页面不随进程迁移）。
#
# 安全设计（本脚本以 root 跑，必须扛住参数注入）
#   · 参数只允许**纯数字**（严格白名单，`case` 拒绝一切其它字符与空值）
#   · uid 归集只搬「真实 UID 恰好等于该租户账号」的进程；账号不存在就直接退出，
#     **绝不回退去搬 hergent 的进程**（那会把后端自己搬走）
#   · 额外搬的 pid（可选第 4 参）与向上的 sudo 祖先，都必须命中
#     `hermes ... gateway ... run` 或 `sudo ... gateway ... run` 的命令行特征，
#     不是"给个 pid 就搬"
#   · 不杀进程、不改任何配置，只写 cgroup 归属
#
# 用法（sudoers 里只登记本脚本的绝对路径）
#   sudo /opt/hergent-erp/tools/tenant_cgroup.sh <tenant_id> [high_mb] [max_mb] [pid]
set -u

TID="${1:-}"
case "$TID" in
  ''|*[!0-9]*) echo "usage: tenant_cgroup.sh <tenant_id> [high_mb] [max_mb] [pid]（tenant_id 必须为纯数字）" >&2; exit 2;;
esac
HIGH_MB="${2:-640}"
MAX_MB="${3:-768}"
BOOT_PID="${4:-}"
case "$HIGH_MB$MAX_MB" in
  *[!0-9]*) echo "high_mb / max_mb 必须为纯数字" >&2; exit 2;;
esac
case "$BOOT_PID" in
  ''|*[!0-9]*) echo "pid 必须为纯数字" >&2; exit 2;;
esac

TENANTS_ROOT=/opt/hermes-tenants
HOME_DIR="$TENANTS_ROOT/hergent_t${TID}"
USER_NAME="hergent_t${TID}"

[ -d "$HOME_DIR" ] || { echo "没有该租户 home：$HOME_DIR" >&2; exit 3; }
id "$USER_NAME" >/dev/null 2>&1 || { echo "没有该租户账号：$USER_NAME（不搬，避免误搬后端进程）" >&2; exit 4; }
WANT_UID=$(id -u "$USER_NAME")

CG_ROOT=/sys/fs/cgroup/hergent_tenants
CG="$CG_ROOT/t${TID}"
CG_REL="/hergent_tenants/t${TID}"      # /proc/<pid>/cgroup 里是**相对挂载点**的路径
mkdir -p "$CG" || { echo "建 cgroup 失败：$CG" >&2; exit 5; }
echo "+memory" > "$CG_ROOT/cgroup.subtree_control" 2>/dev/null || true
echo "$HIGH_MB"M > "$CG/memory.high" 2>/dev/null || echo "（警告）写 memory.high 失败" >&2
echo "$MAX_MB"M  > "$CG/memory.max"  2>/dev/null || echo "（警告）写 memory.max 失败" >&2

in_cg() { [ "$(sed -n 's/^0:://p' "/proc/$1/cgroup" 2>/dev/null)" = "$CG_REL" ]; }
cmdline_of() { tr '\0' ' ' < "/proc/$1/cmdline" 2>/dev/null; }
ppid_of() { awk '/^PPid:/{print $2}' "/proc/$1/status" 2>/dev/null; }

moved=0
kept=0
move_pid() {          # $1=pid  $2=说明
  local pid="$1" why="$2"
  [ -d "/proc/$pid" ] || return 0
  if in_cg "$pid"; then kept=$((kept + 1)); return 0; fi
  if echo "$pid" > "$CG/cgroup.procs" 2>/dev/null; then
    moved=$((moved + 1))
    return 0
  fi
  echo "  迁移失败 PID=$pid（$why，cmd=$(cmdline_of "$pid" | cut -c1-60)）" >&2
}

# ① 本次刚拉起的进程（可能还是 sudo 包装，uid=0）：命令行必须命中 gateway run
if [ -n "$BOOT_PID" ]; then
  c=$(cmdline_of "$BOOT_PID")
  case "$c" in
    *gateway*run*) move_pid "$BOOT_PID" "boot" ;;
    *) echo "（忽略）boot pid=$BOOT_PID 不像网关：$(echo "$c" | cut -c1-80)" >&2 ;;
  esac
fi

# ② 该租户账号名下的全部进程（网关本体、MCP、send 子进程）
for p in /proc/[0-9]*; do
  pid="${p#/proc/}"
  [ -r "$p/status" ] || continue
  pid_uid=$(awk '/^Uid:/{print $2}' "$p/status" 2>/dev/null)
  [ "$pid_uid" = "$WANT_UID" ] || continue
  move_pid "$pid" "uid"
done

# ③ 向上找 sudo 包装（uid=0，命令行含 gateway run）一起搬，最多 4 层
walk="$BOOT_PID"
i=0
while [ -n "$walk" ] && [ "$walk" != "1" ] && [ "$i" -lt 4 ]; do
  pp=$(ppid_of "$walk")
  [ -n "$pp" ] && [ "$pp" != "1" ] || break
  c=$(cmdline_of "$pp")
  case "$c" in
    *sudo*gateway*run*) move_pid "$pp" "sudo-wrap" ;;
    *) break ;;
  esac
  walk="$pp"
  i=$((i + 1))
done

n=$(wc -l < "$CG/cgroup.procs" 2>/dev/null | tr -d ' ')
cur_mb=$(( $(cat "$CG/memory.current" 2>/dev/null || echo 0) / 1048576 ))
echo "tenant=${TID} user=${USER_NAME} cgroup=${CG} 新搬=${moved} 已在该组=${kept} 组内进程=${n} 记账=${cur_mb}MB 限额=high:${HIGH_MB}M/max:${MAX_MB}M"
exit 0
