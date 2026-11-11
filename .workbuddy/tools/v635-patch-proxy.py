#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v635：copilot_proxy 按租户路由上游网关（不再全租户共用 18765 根实例）。

幂等：已打过的标记存在则跳过。
"""
import sys

P = "/opt/hergent-erp/routers/copilot_proxy.py"
MARK = "_upstream_for"

s = open(P, encoding="utf-8").read()
if MARK in s:
    print("ALREADY_PATCHED")
    sys.exit(0)

# ---- ① 头部注释追加设计说明 ----
HEAD_OLD = """软失败纪律：上游异常只降级/告警，绝不把异常抛成 500 打断对话。
\"\"\""""
HEAD_NEW = """软失败纪律：上游异常只降级/告警，绝不把异常抛成 500 打断对话。

🔴 v635（2026-10-20）**按租户路由上游**，不再全租户共用一个实例
   此前 `HERMES_URL` 写死 127.0.0.1:18765，那个实例的 HERMES_HOME=/root/.hermes、
   属主 hergent ⇒ **所有租户的 web 会话共用同一个 home**（同一份会话/记忆/上传文件），
   且以 hergent 身份运行（可写 /opt/hergent-erp ⇒ 能改生产代码，还带 sudo 白名单）。
   实测：演示租户 tenant 10 的账号进副驾拿到的就是这个超管身份。
   ⇒ 现在每个租户走**自己**的隔离实例（`hermes_tenants.gateway_api(tid)`），
     租户 1 是平台自有租户，仍走 18765 根实例（老板要保留的「副驾能改代码」只归他）。
   🔴 解析不到隔离实例时**直接 503**，绝不回落到根实例 —— 回落等于把洞留着且静默。
\"\"\""""
assert HEAD_OLD in s
s = s.replace(HEAD_OLD, HEAD_NEW, 1)

# ---- ② 上游解析函数 + 透传改造 ----
URL_OLD = '''def _iter_upstream(payload):
    """字节级透传上游 SSE。返回 bytes 生成器；异常向上抛给调用方降级。"""
    req = urllib.request.Request(
        HERMES_URL,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + HERMES_KEY,
        },
        method="POST",
    )'''
URL_NEW = '''def _upstream_for(tid):
    """按租户解析上游网关。返回 {url,key,tenant,isolated}；None = 该租户没有隔离实例。

    🔴 绝不为非平台租户回落根实例（见文件头 v635 说明）。
    """
    try:
        from hermes_tenants import gateway_api as _gw
        return _gw(tid)
    except Exception as e:  # noqa: BLE001
        log.warning("[copilot-proxy] 解析租户上游失败 tid=%s：%s", tid, e)
        try:
            if int(tid or 1) == 1:
                return {"url": HERMES_URL, "key": HERMES_KEY,
                        "tenant": 1, "isolated": False}
        except Exception:  # noqa: BLE001
            pass
        return None


def _iter_upstream(payload, url=None, key=None):
    """字节级透传上游 SSE。返回 bytes 生成器；异常向上抛给调用方降级。"""
    url = url or HERMES_URL
    key = key if key is not None else HERMES_KEY
    req = urllib.request.Request(
        url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + key,
        },
        method="POST",
    )'''
assert URL_OLD in s
s = s.replace(URL_OLD, URL_NEW, 1)

# ---- ③ handler：解析上游并 503 ----
H_OLD = '''    # ② v319（L2）：角色能力由**服务端**裁决 —— 人格与能力边界不再接受前端传入。'''
H_NEW = '''    # ①c v635：上游按租户路由。**早失败**：连不上就说清楚，不要等到透传时才 500。
    try:
        _up_tid = db.get_tenant_context() or 1
    except Exception:  # noqa: BLE001
        _up_tid = 1
    up = _upstream_for(_up_tid)
    if not up:
        log.warning("[copilot-proxy] 租户 %s 没有可用隔离实例"
                    "（config.yaml 缺 platforms.api_server）⇒ 拒绝，不回落根网关", _up_tid)
        raise HTTPException(503, "本租户的 AI 副驾尚未开通隔离实例，请联系管理员开通。")
    if not up.get("key"):
        log.warning("[copilot-proxy] 租户 %s 的上游网关缺少密钥", _up_tid)
        raise HTTPException(503, "AI 网关密钥未配置，暂时无法对话。")
    log.info("[copilot-proxy] 上游路由 tenant=%s isolated=%s", _up_tid, up.get("isolated"))

    # ② v319（L2）：角色能力由**服务端**裁决 —— 人格与能力边界不再接受前端传入。'''
assert H_OLD in s
s = s.replace(H_OLD, H_NEW, 1)

# ---- ④ 透传调用带上 url/key ----
G_OLD = '''            for chunk in _iter_upstream(payload):'''
G_NEW = '''            for chunk in _iter_upstream(payload, up.get("url"), up.get("key")):'''
assert G_OLD in s
s = s.replace(G_OLD, G_NEW, 1)

open(P, "w", encoding="utf-8").write(s)
print("PATCHED bytes=%d" % len(s.encode()))
