#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v635：给 hermes_tenants.py 插入「按租户的副驾 HTTP 出口」。

幂等：已插入过则直接返回。锚点用 ASCII 常量行，避免中文/引号转义踩坑。
"""
import sys

P = "/opt/hergent-erp/hermes_tenants.py"
ANCHOR = "GATEWAY_START_TIMEOUT = 30"
MARK = "# ---------------------------------------------------------------- 副驾 HTTP 出口（v635）"

BLOCK = r'''# ---------------------------------------------------------------- 副驾 HTTP 出口（v635）
# 🔴 为什么需要这一段（2026-10-20 实测）
#   web 副驾代理（routers/copilot_proxy.py）的上游此前**写死** 127.0.0.1:18765。
#   那个实例的 HERMES_HOME=/root/.hermes、属主 hergent ⇒ **所有租户的 web 会话共用
#   同一个 home**（同一份会话历史 / 记忆 / 上传文件），并以 hergent 身份运行
#   （可写 /opt/hergent-erp ⇒ 可改生产代码，且带 sudo 白名单）。
#   实测：演示租户（tenant 10）的账号进副驾拿到的就是这个超管身份。
# ⇒ 每个隔离租户在自己的 home 里开一个 api_server 端口，代理按 tenant_id 路由。
#   内核级隔离：hergent_t<N> 只能碰自己 home，改不了生产代码、读不到别家库。
#
# 端口 = API_PORT_BASE + tenant_id（默认 18800 ⇒ t10 = 18810），避开 18765/8765/8700。
# ⚠️ tenant 1 是**平台自有租户**，继续走 18765 根实例 —— 那是老板明确要保留的
#   「副驾可以改生产代码」的能力，仅此一个租户享有；其余租户一律走隔离实例。
API_PORT_BASE = int(os.environ.get("HERGENT_TENANT_API_PORT_BASE", "18800"))
PLATFORM_TENANT_ID = int(os.environ.get("HERGENT_PLATFORM_TENANT", "1"))
API_CORS_ORIGINS = os.environ.get(
    "HERGENT_TENANT_API_CORS", "https://hergent.cn,https://www.hergent.cn")


def api_port_for(tenant_id) -> int:
    """该租户隔离实例的 HTTP 端口。"""
    return API_PORT_BASE + int(tenant_id)


def _tenant_config_path(tenant_id):
    return home_for(tenant_id) / "config.yaml"


def _read_tenant_config(tenant_id) -> dict:
    """读租户 config.yaml（读不到就返回空 dict，绝不抛）。"""
    try:
        data = yaml.safe_load(_tenant_config_path(tenant_id).read_text(encoding="utf-8")) or {}
    except FileNotFoundError:
        return {}
    except Exception as e:                                          # noqa: BLE001
        log.warning("[hermes_tenants] 读 config.yaml 失败 tenant=%s: %s", tenant_id, e)
        return {}
    return data if isinstance(data, dict) else {}


def _extract_api_block(text):
    """从 config.yaml 原文里抽 platforms.api_server 块的位置与现值。

    为什么用文本块而不是 yaml.safe_dump 整份重写：种子 config.yaml 里有大段中文注释
    （安全基线的设计说明），safe_dump 会把注释**全部抹掉** —— 那是维护者的文档，
    不能为了加几行配置就丢掉。
    """
    lines = text.split("\n")
    p_idx = None
    for i, ln in enumerate(lines):
        if re.match(r"^platforms:\s*$", ln):
            p_idx = i
            break
    if p_idx is None:
        return None
    p_end = len(lines)
    for j in range(p_idx + 1, len(lines)):
        ln = lines[j]
        if ln.strip() and not ln.startswith(" "):
            p_end = j
            break
    for i in range(p_idx + 1, p_end):
        if re.match(r"^  api_server:\s*$", lines[i]):
            end = p_end
            for j in range(i + 1, p_end):
                ln = lines[j]
                if ln.strip() and not ln.startswith("    "):
                    end = j
                    break
            seg = "\n".join(lines[i:end])
            m_port = re.search(r"^\s+port:\s*(\d+)", seg, re.M)
            m_key = re.search(r"^\s+key:\s*(\S+)", seg, re.M)
            return {"start": i, "end": end,
                    "port": int(m_port.group(1)) if m_port else None,
                    "key": m_key.group(1) if m_key else "",
                    "p_idx": p_idx, "p_end": p_end}
    return {"start": None, "end": None, "port": None, "key": "",
            "p_idx": p_idx, "p_end": p_end}


def gateway_api(tenant_id):
    """返回该租户 web 副驾应使用的上游 {url,key,tenant,isolated}；无隔离实例返回 None。

    🔴 返回 None 时**调用方必须拒绝服务**，禁止回落到根实例 —— 回落等于把
       「所有租户共用超管身份」原样留着，而且是静默的。
    """
    try:
        tid = int(tenant_id or PLATFORM_TENANT_ID)
    except Exception:                                               # noqa: BLE001
        tid = PLATFORM_TENANT_ID
    if tid == PLATFORM_TENANT_ID:
        return {
            "url": os.environ.get("HERMES_API_URL",
                                  "http://127.0.0.1:18765/v1/chat/completions"),
            "key": os.environ.get("HERMES_GATEWAY_KEY", ""),
            "tenant": tid, "isolated": False,
        }
    cfg = _read_tenant_config(tid)
    extra = (((cfg.get("platforms") or {}).get("api_server") or {}).get("extra") or {})
    port, key = extra.get("port"), str(extra.get("key") or "").strip()
    if not port or not key:
        return None
    try:
        port = int(port)
    except Exception:                                               # noqa: BLE001
        return None
    return {"url": "http://127.0.0.1:%d/v1/chat/completions" % port,
            "key": key, "tenant": tid, "isolated": True}


def ensure_api_server(tenant_id) -> dict:
    """确保隔离租户的 config.yaml 里有 platforms.api_server（幂等）。

    · 已存在且端口/密钥正确 ⇒ 不动（changed=False）
    · 已存在但值不对 ⇒ 只替换 `  api_server:` 这一块，其余内容与注释原样保留
    · 不存在 ⇒ 插到 platforms: 块首；没有 platforms: 就在文件末尾新建
    写回前留一份 config.yaml.bak-api。
    """
    tid = int(tenant_id)
    if tid == PLATFORM_TENANT_ID:
        return {"changed": False, "reason": "platform-tenant"}
    path = _tenant_config_path(tid)
    if not path.exists():
        return {"changed": False, "reason": "no-home"}
    try:
        text = path.read_text(encoding="utf-8")
    except Exception as e:                                          # noqa: BLE001
        return {"changed": False, "reason": "read-failed: %s" % e}
    port = api_port_for(tid)
    info = _extract_api_block(text)
    if info and info.get("port") == port and info.get("key"):
        return {"changed": False, "port": port, "key": info["key"]}

    import secrets as _secrets
    key = (info or {}).get("key") or ("hm-t%d-%s" % (tid, _secrets.token_hex(16)))
    block = [
        "  api_server:",
        "    enabled: true",
        "    extra:",
        "      port: %d" % port,
        "      key: %s" % key,
        "      cors_origins: %s" % API_CORS_ORIGINS,
    ]
    lines = text.split("\n")
    if info and info.get("start") is not None:
        lines[info["start"]:info["end"]] = block
        new_text = "\n".join(lines)
    elif info and info.get("p_idx") is not None:
        lines[info["p_idx"] + 1:info["p_idx"] + 1] = block
        new_text = "\n".join(lines)
    else:
        sep = "" if (text.endswith("\n") or not text) else "\n"
        new_text = text + sep + "platforms:\n" + "\n".join(block) + "\n"

    # 写前校验：能解析、没把别的平台弄丢、目标值确实写进去了
    try:
        before = yaml.safe_load(text) or {}
        after = yaml.safe_load(new_text) or {}
        old_plats = set((before.get("platforms") or {}).keys())
        new_plats = set((after.get("platforms") or {}).keys())
        if not old_plats.issubset(new_plats):
            return {"changed": False,
                    "reason": "refused: would drop %s" % (old_plats - new_plats)}
        got = (((after.get("platforms") or {}).get("api_server") or {}).get("extra") or {})
        if int(got.get("port") or 0) != port or str(got.get("key") or "") != key:
            return {"changed": False, "reason": "refused: verify-failed"}
    except Exception as e:                                          # noqa: BLE001
        return {"changed": False, "reason": "refused: yaml-invalid %s" % e}

    try:
        shutil.copy2(path, str(path) + ".bak-api")
    except Exception:                                               # noqa: BLE001
        pass
    tmp = path.with_suffix(".yaml.tmp")
    tmp.write_text(new_text, encoding="utf-8")
    try:
        _try_chmod(tmp, 0o660)
    except Exception:                                               # noqa: BLE001
        pass
    os.replace(tmp, path)
    log.info("[hermes_tenants] 已为租户 %s 配置 api_server 端口 %s", tid, port)
    return {"changed": True, "port": port, "key": key}


'''

s = open(P, encoding="utf-8").read()
if MARK in s:
    print("ALREADY_PATCHED")
    sys.exit(0)
assert ANCHOR in s, "anchor missing"
s = s.replace(ANCHOR, BLOCK + ANCHOR, 1)

# ensure_home 末尾挂上 ensure_api_server（软失败，不影响开户）
CALL_ANCHOR = """    except Exception as e:                                            # noqa: BLE001
        log.warning("[hermes_tenants] 配置 MCP 失败 tenant=%s: %s", tenant_id, e)
    return home"""
CALL_NEW = """    except Exception as e:                                            # noqa: BLE001
        log.warning("[hermes_tenants] 配置 MCP 失败 tenant=%s: %s", tenant_id, e)
    # v635：给隔离租户开 web 副驾用的 api_server 端口（软失败 —— 开户不能因此中断）
    try:
        _api = ensure_api_server(tenant_id)
        if _api.get("changed"):
            log.info("[hermes_tenants] 租户 %s 的副驾出口已配置（重启网关生效）", tenant_id)
    except Exception as e:                                            # noqa: BLE001
        log.warning("[hermes_tenants] 配置副驾出口失败 tenant=%s: %s", tenant_id, e)
    return home"""
assert CALL_ANCHOR in s, "ensure_home tail anchor missing"
s = s.replace(CALL_ANCHOR, CALL_NEW, 1)

open(P, "w", encoding="utf-8").write(s)
print("PATCHED bytes=%d" % len(s.encode()))
