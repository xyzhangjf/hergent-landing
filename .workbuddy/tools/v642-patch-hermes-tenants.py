#!/usr/bin/env python3
# v642 A 方案：平台租户(1) 的入口合并到 root 托管的根实例（/root/.hermes，端口 18765 + 企微同进程）。
# 本补丁让 hermes_tenants 对租户 1 改为「代理根实例状态」，不再自己 spawn 一个网关进程。
import shutil
import sys
from pathlib import Path

P = Path("/opt/hergent-erp/hermes_tenants.py")
BAK = P.with_suffix(".py.bak-v642-platform")

EDITS = []


def E(old, new, note):
    EDITS.append((old, new, note))


EDITS.append((
    '''def _channel_log_error(tenant_id, channel) -> str:
    """从本轮日志里提取该渠道的最近一条错误；无则返回空串。"""
    path = _log_path(tenant_id)
    try:
        size = path.stat().st_size
    except OSError:
        return ""
    mark = _read_mark(tenant_id)''',
    '''def _channel_log_error(tenant_id, channel) -> str:
    """从本轮日志里提取该渠道的最近一条错误；无则返回空串。"""
    if is_platform_tenant(tenant_id):
        # 平台租户的日志在根实例（systemd 托管，没有 logs/.mark 这个"本轮起点"）。
        # 只看尾部 256KB —— 且**不能**用租户目录里的旧 mark：偏移对不上会 seek 到
        # 别的轮次，把 v642 合并前的 846609 当成当前错误（假报渠道异常）。
        path = PLATFORM_HOME / "logs" / "gateway.log"
    else:
        path = _log_path(tenant_id)
    try:
        size = path.stat().st_size
    except OSError:
        return ""
    mark = max(0, size - 256 * 1024) if is_platform_tenant(tenant_id) else _read_mark(tenant_id)''',
    "_channel_log_error 平台租户读根日志尾部",
))

# ---------- A. 常量 + helper ----------
E(
    'PLATFORM_TENANT_ID = int(os.environ.get("HERGENT_PLATFORM_TENANT", "1"))',
    'PLATFORM_TENANT_ID = int(os.environ.get("HERGENT_PLATFORM_TENANT", "1"))\n'
    '\n'
    '# v642（A 方案）：平台自有租户（1）的入口合并进 root 托管的**根实例** ——\n'
    '#   web 的 api_server(18765) 与企微 wecom 跑在同一个进程里（此前拆两个进程，\n'
    '#   老板一人占掉整机 45% 内存）。故租户 1 的凭证 / gateway_state / config.yaml\n'
    '#   都在根 HERMES_HOME 下，租户目录只剩日志与历史会话（只读留档）。\n'
    'PLATFORM_HOME = Path(os.environ.get("HERGENT_PLATFORM_HOME", "/root/.hermes"))\n'
    'PLATFORM_SERVICE = os.environ.get("HERGENT_PLATFORM_SERVICE", "hermes-gateway")',
    "常量 PLATFORM_HOME / PLATFORM_SERVICE",
)

E(
    '''def home_for(tenant_id) -> Path:
    return TENANTS_ROOT / slug_for(tenant_id)''',
    '''def home_for(tenant_id) -> Path:
    return TENANTS_ROOT / slug_for(tenant_id)


def _host_home(tenant_id) -> Path:
    """凭证 / gateway_state 实际所在的 home。

    平台租户（1）→ 根实例 HERMES_HOME（v642 合并后它与租户是同一个进程）；
    其余租户 → 自己的隔离 home。
    🔴 只用于「读写运行态与凭证」，不要拿它建目录（那是 home_for 的职责）。
    """
    return PLATFORM_HOME if int(tenant_id) == PLATFORM_TENANT_ID else home_for(tenant_id)


def is_platform_tenant(tenant_id) -> bool:
    return int(tenant_id) == PLATFORM_TENANT_ID''',
    "_host_home / is_platform_tenant",
)

# ---------- B. 凭证读写走 _host_home ----------
E(
    '''    home = home_for(tenant_id)
    env = _parse_env(home / ".env")
    out = {}
    for ch, spec in CHANNEL_SPECS.items():''',
    '''    home = _host_home(tenant_id)
    env = _parse_env(home / ".env")
    out = {}
    for ch, spec in CHANNEL_SPECS.items():''',
    "read_credentials → _host_home",
)

E(
    '''    spec = CHANNEL_SPECS[channel]
    ensure_home(tenant_id)
    home = home_for(tenant_id)
    env_file = home / ".env"''',
    '''    spec = CHANNEL_SPECS[channel]
    ensure_home(tenant_id)
    home = _host_home(tenant_id)
    env_file = home / ".env"''',
    "apply_channel → _host_home",
)

E(
    '''        raise ValueError("缺少必填字段：" + "、".join(missing))

    _write_env(env_file, env)
    return {"channel": channel, "saved": True, "restart": gateway_restart(tenant_id)}''',
    '''        raise ValueError("缺少必填字段：" + "、".join(missing))

    _write_env(env_file, env)
    if is_platform_tenant(tenant_id):
        # 根实例的 .env 里还有 SPREADSHEET_MCP_KEY 等，必须保持 0600 + 属主 hergent
        # （_write_env 默认 0660 是给租户自己用的）。不 chown：写入者本就是 hergent。
        _try_chmod(env_file, 0o600)
    return {"channel": channel, "saved": True, "restart": gateway_restart(tenant_id)}''',
    "apply_channel 平台租户 .env 权限",
)

E(
    '''        raise ValueError("不支持的渠道：" + str(channel))
    home = home_for(tenant_id)
    env_file = home / ".env"
    env = _parse_env(env_file)
    for f in CHANNEL_SPECS[channel]["fields"]:
        env.pop(f["env"], None)
    _write_env(env_file, env)''',
    '''        raise ValueError("不支持的渠道：" + str(channel))
    home = _host_home(tenant_id)
    env_file = home / ".env"
    env = _parse_env(env_file)
    for f in CHANNEL_SPECS[channel]["fields"]:
        env.pop(f["env"], None)
    _write_env(env_file, env)
    if is_platform_tenant(tenant_id):
        _try_chmod(env_file, 0o600)''',
    "remove_channel → _host_home",
)

# ---------- C. 运行态：state 文件 ----------
E(
    '''def _state_path(tenant_id) -> Path:
    return home_for(tenant_id) / "gateway_state.json"''',
    '''def _state_path(tenant_id) -> Path:
    return _host_home(tenant_id) / "gateway_state.json"''',
    "_state_path → _host_home",
)

E(
    '''    try:
        st_m = _state_path(tenant_id).stat().st_mtime
    except OSError:
        return False
    try:
        mk_m = (home_for(tenant_id) / "logs" / ".mark").stat().st_mtime
    except OSError:
        return True          # 没有启动标记（首次）→ 信任 state
    return st_m >= mk_m''',
    '''    try:
        st_m = _state_path(tenant_id).stat().st_mtime
    except OSError:
        return False
    if is_platform_tenant(tenant_id):
        # 平台租户走 systemd，没有 logs/.mark ⇒ 拿进程启动时刻当标尺。
        # 进程启动后 state 还没重写时返回 False（界面显示「连接中」而不是假报已连）。
        pid = gateway_pid(tenant_id)
        started = _proc_start_ts(pid) if pid else None
        return bool(started) and st_m >= started
    try:
        mk_m = (home_for(tenant_id) / "logs" / ".mark").stat().st_mtime
    except OSError:
        return True          # 没有启动标记（首次）→ 信任 state
    return st_m >= mk_m''',
    "_state_is_fresh 平台租户分支",
)

# ---------- D. 进程发现：平台租户读 systemd MainPID ----------
E(
    '''    home = str(home_for(tenant_id))
    want_uid = None''',
    '''    if is_platform_tenant(tenant_id):
        # 根实例由 systemd 托管（属主 hergent），/proc/<pid>/environ 读得到但
        # HERMES_HOME 是 /root/.hermes —— 直接读 MainPID 更短更准，也不受
        # 「后端以 hergent 运行、读不到别人 environ」影响。
        return _systemd_main_pid()

    home = str(home_for(tenant_id))
    want_uid = None''',
    "_proc_pid_for_home 平台租户分支",
)

E(
    '''def _proc_pid_for_home(tenant_id):''',
    '''def _systemd_main_pid():
    """根实例的 MainPID（读不到 / 未运行 → None）。"""
    try:
        p = subprocess.run(
            ["systemctl", "show", PLATFORM_SERVICE, "-p", "MainPID", "--value"],
            capture_output=True, text=True, timeout=10,
        )
        pid = int((p.stdout or "0").strip() or 0)
    except Exception as e:                                          # noqa: BLE001
        log.warning("[hermes_tenants] 读根实例 MainPID 失败: %s", e)
        return None
    return pid if pid > 0 and _pid_alive(pid) else None


def _proc_pid_for_home(tenant_id):''',
    "_systemd_main_pid",
)

# ---------- E. 漂移判定：平台租户不判 ----------
E(
    '''    home = home_for(tenant_id)
    cfg = home / "config.yaml"
    if not cfg.exists():
        return {"pending": False, "judged": False, "reason": "无 config.yaml"}''',
    '''    if is_platform_tenant(tenant_id):
        # 平台租户的 config 在 /root/.hermes，改动只由运维（v642 合并）触发，
        # 不参与 60 秒保活的「配置漂移 ⇒ 自动重启」，否则会拿租户目录的
        # config.yaml mtime 去比根进程启动时间 ⇒ 恒判待重启 ⇒ 重启风暴。
        return {"pending": False, "judged": False,
                "reason": "平台租户由根实例（systemd）托管，不参与漂移重启"}
    home = home_for(tenant_id)
    cfg = home / "config.yaml"
    if not cfg.exists():
        return {"pending": False, "judged": False, "reason": "无 config.yaml"}''',
    "mcp_config_drift 平台租户短路",
)

# ---------- F. 保活：平台租户不 spawn ----------
E(
    '''    if not available():
        return None
    if not enabled_channels(tenant_id) and not _has_api_server(tenant_id):
        return None
    if gateway_pid(tenant_id):''',
    '''    if not available():
        return None
    if is_platform_tenant(tenant_id):
        # v642：租户 1 的入口（api_server + wecom）已在根实例里跑，**绝不能**
        # 再 spawn 一个只有 wecom 的孤立实例 —— 同一个企微 bot 双连会被
        # 企微判成 846609「aibot websocket not subscribed」，且白吃一个核。
        return None
    if not enabled_channels(tenant_id) and not _has_api_server(tenant_id):
        return None
    if gateway_pid(tenant_id):''',
    "ensure_running 平台租户短路",
)

# ---------- G. start/stop/restart 走 systemd ----------
E(
    '''def gateway_start(tenant_id, wait=True) -> dict:
    ensure_home(tenant_id)''',
    '''def _platform_service_ctl(action: str, wait=True) -> dict:
    """对根实例做 start/restart/stop（经 sudo 白名单，后端无权直接操作系统服务）。"""
    try:
        p = subprocess.run(
            ["sudo", "-n", "/usr/bin/systemctl", action, PLATFORM_SERVICE],
            capture_output=True, text=True, timeout=90,
        )
    except Exception as e:                                          # noqa: BLE001
        return {"ok": False, "state": "error", "msg": f"调用 systemctl 失败：{e}"}
    if p.returncode != 0:
        msg = ((p.stderr or "") + (p.stdout or "")).strip() or f"systemctl {action} 返回 {p.returncode}"
        log.warning("[hermes_tenants] 根实例 %s 失败：%s", action, msg[:300])
        return {"ok": False, "state": "error", "msg": msg[:300]}
    if not wait:
        return {"ok": True, "state": "running", "msg": f"根实例{action}中"}
    deadline = time.time() + GATEWAY_START_TIMEOUT
    while time.time() < deadline:
        pid = _systemd_main_pid()
        if pid and _read_state(PLATFORM_TENANT_ID).get("platforms"):
            return {"ok": True, "state": "running", "pid": pid, "msg": "根实例已就绪"}
        time.sleep(1.0)
    pid = _systemd_main_pid()
    return {"ok": bool(pid), "state": "running" if pid else "error", "pid": pid,
            "msg": "根实例已启动（平台连接状态稍后上报）" if pid else "根实例启动超时，请查 journalctl -u " + PLATFORM_SERVICE}


def gateway_start(tenant_id, wait=True) -> dict:
    if is_platform_tenant(tenant_id):
        if gateway_pid(tenant_id):
            return {"ok": True, "state": "running", "msg": "根实例已在运行"}
        return _platform_service_ctl("start", wait=wait)
    ensure_home(tenant_id)''',
    "gateway_start 平台租户分支",
)

E(
    '''def gateway_stop(tenant_id) -> dict:
    pid = gateway_pid(tenant_id)''',
    '''def gateway_stop(tenant_id) -> dict:
    if is_platform_tenant(tenant_id):
        return _platform_service_ctl("stop", wait=False)
    pid = gateway_pid(tenant_id)''',
    "gateway_stop 平台租户分支",
)

E(
    '''    if not available():
        return {"ok": False, "state": "unsupported", "msg": "当前环境不支持租户网关"}
    gateway_stop(tenant_id)
    return gateway_start(tenant_id, wait=wait)''',
    '''    if not available():
        return {"ok": False, "state": "unsupported", "msg": "当前环境不支持租户网关"}
    if is_platform_tenant(tenant_id):
        # 根实例重启会连同 web 副驾一起断（20 秒内回来）；前端「重连」按钮即走这里。
        return _platform_service_ctl("restart", wait=wait)
    gateway_stop(tenant_id)
    return gateway_start(tenant_id, wait=wait)''',
    "gateway_restart 平台租户分支",
)


def main():
    apply = "--apply" in sys.argv
    if not P.exists():
        sys.exit("✗ 找不到 " + str(P))
    text = P.read_text()
    if "PLATFORM_HOME" in text and "_host_home" in text:
        print("· 已是 v642 状态，跳过")
        return
    new = text
    bad = 0
    for old, rep, note in EDITS:
        n = new.count(old)
        if n != 1:
            print(f"✗ [{note}] 命中 {n} 次（应为 1）")
            bad += 1
            continue
        new = new.replace(old, rep, 1)
        print(f"✓ [{note}]")
    if bad:
        sys.exit(f"\n✗ {bad} 处未命中，未写入")
    if not apply:
        print("\n(dry-run) 全部命中，加 --apply 写入")
        return
    shutil.copy2(P, BAK)
    P.write_text(new)
    print("✅ 已写入，备份 →", BAK)


main()
