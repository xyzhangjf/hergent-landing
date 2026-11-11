# -*- coding: utf-8 -*-
"""v647：修两件事（用户一句「修」）
1) 主动推送不可靠 —— `_run` 起 hermes CLI 时 stdin 是常开管道 ⇒ CLI 读到 EOF 才干活，
   整个推送挂死到超时（我 22:44 实测卡 120s 就是这个，不是企微的锅）。
2) 企微会话混进运维告警 —— 巡检告警与老板的 DM 共用同一 session_key，同步进 Web 历史。
   另：巡检的 ALERT_HOME 还指向已停用的 t1（v642 合并后凭证会静默过期）。

默认 dry-run；--apply 才落盘。每个文件先备份 .bak-v647。
"""
import io
import os
import shutil
import sys

APPLY = "--apply" in sys.argv
ROOT = "/opt/hergent-erp"


def read(p):
    with io.open(p, encoding="utf-8") as f:
        return f.read()


def write(p, s):
    with io.open(p, "w", encoding="utf-8") as f:
        f.write(s)


def patch(path, old, new, tag, count=1):
    p = os.path.join(ROOT, path)
    src = read(p)
    n = src.count(old)
    if n != count:
        print("  [FAIL] %s %s：期望 %d 处，实际 %d 处" % (path, tag, count, n))
        return False
    if not APPLY:
        print("  [dry ] %s %s：命中 %d 处，待写入" % (path, tag, n))
        return True
    bak = p + ".bak-v647"
    if not os.path.exists(bak):
        shutil.copy2(p, bak)
    write(p, src.replace(old, new))
    print("  [ OK ] %s %s：已改（备份 %s）" % (path, tag, os.path.basename(bak)))
    return True


ok = True

# ---------------------------------------------------------------- 1) _run stdin
old_run = '''    try:
        p = subprocess.run(
            _identity_kwargs(tenant_id) + [HERMES_BIN] + list(args),
            cwd=str(home),
            env=env,
            input=input_text,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        return p.returncode, (p.stdout or ""), (p.stderr or "")'''
new_run = '''    try:
        kw = dict(cwd=str(home), env=env, capture_output=True, text=True, timeout=timeout)
        # v647：`hermes send` 在 stdin 不是 TTY 时会 read() 到 EOF 才肯继续
        #   ⇒ 调用方 stdin 是**常开管道**时整个 CLI 挂死到超时，表现是
        #   "推送卡住不返回"（22:44 实测卡 120s，与企微无关）。无输入必须显式 DEVNULL。
        if input_text is None:
            kw["stdin"] = subprocess.DEVNULL
        else:
            kw["input"] = input_text
        p = subprocess.run(
            _identity_kwargs(tenant_id) + [HERMES_BIN] + list(args),
            **kw,
        )
        return p.returncode, (p.stdout or ""), (p.stderr or "")'''
ok &= patch("hermes_tenants.py", old_run, new_run, "_run stdin=DEVNULL")

# ---------------------------------------------------------------- 2) 巡检 ALERT_HOME
old_home = 'ALERT_HOME = os.environ.get("OPS_ALERT_HOME", "/opt/hermes-tenants/hergent_t1")'
new_home = '''# v647：企微入口已合并进根实例（v642）⇒ 告警必须走**真正生效**的那个 home。
#   老默认值指向已停用的 t1：① 老板在「能力中心」改密钥写的是根 .env，这里静默用过期的；
#   ② 告警持续写进一个没人读的死库。
ALERT_HOME = os.environ.get("OPS_ALERT_HOME", "/root/.hermes")'''
ok &= patch("scripts/llm_health_monitor.py", old_home, new_home, "ALERT_HOME→根实例")

old_push = '''    env = dict(os.environ)
    env["HERMES_HOME"] = ALERT_HOME
    try:
        p = subprocess.run(
            [HERMES_BIN, "send", "--to", ALERT_TARGET, "-s", title, body, "--json"],
            capture_output=True, text=True, timeout=45, env=env,
        )'''
new_push = '''    env = dict(os.environ)
    env["HERMES_HOME"] = ALERT_HOME
    env["HOME"] = ALERT_HOME          # v647：与 hermes_tenants._run 同口径
    try:
        p = subprocess.run(
            [HERMES_BIN, "send", "--to", ALERT_TARGET, "-s", title, body, "--json"],
            capture_output=True, text=True, timeout=45, env=env,
            stdin=subprocess.DEVNULL,   # v647：手动 --test 时 stdin 是管道 ⇒ CLI 挂死
        )'''
ok &= patch("scripts/llm_health_monitor.py", old_push, new_push, "push HOME+stdin")

old_doc = "走 `hermes send`，复用租户 home channel 的已授权凭证出站，无需网关在跑。\n告警只发给运维本人，不进客户门面。"
new_doc = """走 `hermes send`，复用 home channel 的已授权凭证出站（v647：默认 home 改为根实例
  `/root/.hermes`，即企微入口合并后真正生效的那个；老值指向已停用的 t1，凭证会静默过期）。
  ⚠️ 该路径是**独立短连接**，与正在跑的网关竞争同一 bot 的长连接配额：推送能成，
  但偶发把网关连接挤掉（网关 2 秒内自重连；2026-10-20 实测当日 3 次）。要彻底消除
  得改成「经网关代理发送」（未做，见 topics/backend-invariants.md §v647）。
告警只发给运维本人，不进客户门面。"""
ok &= patch("scripts/llm_health_monitor.py", old_doc, new_doc, "文档串修正")

# ---------------------------------------------------------------- 3) Web 历史滤掉运维告警
old_src = '_IM_SOURCES = ("wecom", "feishu", "dingtalk", "wechat", "wx", "lark", "slack", "telegram", "discord")'
new_src = old_src + '''

# v647：运维巡检告警标题前缀（llm_health_monitor._compose：图标 + " Hergent AI 出口" + 档位）。
#   告警与老板的企微 DM 共用同一 session_key ⇒ 不滤就会混进他的副驾历史。
#   只滤消息：纯告警会话随后被 `if not msgs: continue` 自动跳过。
_OPS_ALERT_RE = re.compile(r"^(?:🚨|⚠️|✅)\\s*Hergent AI 出口(?:严重|预警|恢复)\\s*·")'''
ok &= patch("routers/ai_assist.py", old_src, new_src, "告警正则")

old_loop = '''                txt = _strip_protocol_fences(m["content"])
                if txt:'''
new_loop = '''                txt = _strip_protocol_fences(m["content"])
                if txt and _OPS_ALERT_RE.match(txt.lstrip()):
                    continue        # v647：运维告警不进老板的副驾历史
                if txt:'''
ok &= patch("routers/ai_assist.py", old_loop, new_loop, "消息级过滤")

print()
print("结果：%s（%s）" % ("全部命中" if ok else "有失败，勿 apply", "dry-run" if not APPLY else "已写入"))
sys.exit(0 if ok else 1)
