#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v646: v642 入口合并后的「运行态路径」补丁。

问题：v642 把老板的企微入口搬进根实例 /root/.hermes，但一批**读运行态**的
代码仍用 home_for(tid)（= 租户自己的目录 /opt/hermes-tenants/hergent_t1）。
后果按优先级：
  1. web 历史同步读老 state.db ⇒ 企微新消息在 Web 端永久看不到（用户报障）
  2. 配对审批 (_run pairing approve) 写老库 ⇒ 批准不生效
  3. 配方同步写老 skills 目录 ⇒ 改了配方 AI 用不上（静默失效）
  4. 副驾产出文件下载白名单指老目录 ⇒ 下载 403

修法：凡是「读/写运行态与凭证」的，一律 hermes_tenants._host_home(tid)
（平台租户→/root/.hermes，其余→home_for，identity）。建目录仍用 home_for。

默认 dry-run，--apply 才写。改动前自动备份 *.bak-v646。
"""
import sys, re, shutil, os

AI = "/opt/hergent-erp/routers/ai_assist.py"
RS = "/opt/hergent-erp/recipe_sync.py"
HT = "/opt/hergent-erp/hermes_tenants.py"

APPLY = "--apply" in sys.argv
errors = []


def sub(text, old, new, tag, expect=1):
    n = text.count(old)
    if n != expect:
        errors.append("%s: 期望 %d 处匹配，实际 %d 处" % (tag, expect, n))
        return text
    print("  ✓ %s" % tag)
    return text.replace(old, new)


# ---------------------------------------------------------------- ai_assist
ai = open(AI, encoding="utf-8").read()
orig_ai = ai

# 1) media 白名单根目录
ai = sub(
    ai,
    '''        from hermes_tenants import home_for
        home = home_for(db.get_tenant_context() or 1)''',
    '''        from hermes_tenants import _host_home
        # v646：平台租户（1）合并后副驾产出落在根实例 home，用 home_for 会 403
        home = _host_home(db.get_tenant_context() or 1)''',
    "ai_assist /media 白名单根",
)

# 2) IM 会话同步：抽成 _sync_one_im_db + 扫「根 home + 租户 home」两个库
start = ai.find("def _sync_im_sessions(c, tenant_id):")
end = ai.find("# --------------------------------------------------------------------------\n# ③c SOUL.md")
if start < 0 or end < 0 or end < start:
    errors.append("ai_assist: 找不到 _sync_im_sessions 边界")
else:
    old_block = ai[start:end]
    if "_sync_one_im_db" in old_block:
        print("  · _sync_im_sessions 已重构过，跳过")
    else:
        new_block = '''def _sync_one_im_db(c, owner, sdb):
    """把一个 Hermes `state.db` 里的 IM 渠道会话 upsert 进 chat_sessions。返回条数。"""
    import sqlite3 as _sq
    if not sdb.exists():
        return 0
    hc = _sq.connect(f"file:{sdb}?mode=ro", uri=True, timeout=5)
    hc.row_factory = _sq.Row
    try:
        sess = hc.execute(
            "SELECT id, source, title FROM sessions"
        ).fetchall()
        n = 0
        for s in sess:
            src = (s["source"] or "").lower()
            if not any(k in src for k in _IM_SOURCES):
                continue                      # 只收 IM 渠道，避免与 Web/api 会话重复
            sid = f"im:{src}:{s['id']}"
            # v636:created_at —— 必须把 `timestamp` 一起 select 出来（旧的只取 role/content，
            #   时间在同步这一步就丢了 ⇒ Web 端企微会话每条消息都没有时间，实测 171/171 全缺）。
            rows = hc.execute(
                "SELECT role, content, timestamp FROM messages WHERE session_id=? "
                "AND COALESCE(active,1)=1 ORDER BY timestamp ASC, id ASC",
                (s["id"],),
            ).fetchall()
            msgs = []
            last_ms = 0
            for m in rows:
                if (m["role"] or "") not in ("user", "assistant"):
                    continue
                txt = _strip_protocol_fences(m["content"])
                if txt:
                    item = {"role": m["role"], "content": txt}
                    # Hermes 存的是 unix **秒**（REAL，带小数）；前端要毫秒整数。
                    try:
                        ts = float(m["timestamp"])
                    except (TypeError, ValueError):
                        ts = 0.0
                    if ts > 1e9:                      # 只认看起来像真实时间的值（>2001 年）
                        ms = int(ts * 1000)
                        item["created_at"] = ms
                        last_ms = max(last_ms, ms)
                    msgs.append(item)
            if not msgs:
                continue
            title = (_strip_protocol_fences(s["title"]) or "").strip() or msgs[0]["content"][:20]
            # v636:updated_at —— 旧代码写 datetime.now() ⇒ 每打开一次历史面板，
            #   这条 IM 会话就被改成"刚刚"，永远钉在列表最顶上（实测：一条 9-11 的会话
            #   显示成今天）。改用该会话最后一条真实消息的时间；拿不到才退回 now。
            if last_ms:
                upd = datetime.fromtimestamp(last_ms / 1000.0).strftime("%Y-%m-%d %H:%M:%S")
            else:
                upd = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            c.execute(
                "INSERT INTO chat_sessions (user_id, session_id, title, messages_json, updated_at) "
                "VALUES (?,?,?,?,?) "
                "ON CONFLICT(user_id, session_id) DO UPDATE SET "
                "title=excluded.title, messages_json=excluded.messages_json, "
                "updated_at=excluded.updated_at",
                (owner, sid, f"[{src}] {title}"[:60],
                 json.dumps(msgs, ensure_ascii=False),
                 upd),
            )
            n += 1
        if n:
            c.commit()
        return n
    finally:
        hc.close()


def _sync_im_sessions(c, tenant_id):
    """把 Hermes `state.db` 里的 IM 渠道会话同步进本租户库 chat_sessions。

    🔴 v646（v642 入口合并后遗症）：平台租户（1）的 IM 对话写进**根实例**
       `/root/.hermes/state.db`，而这里原来只扫 `home_for(tid)`
       （= 合并前的老库）⇒ 企微新消息在 Web 历史里**永久看不到**，
       但老记录还在 ⇒ 看起来像"以前可以，现在不行"。
    修法：`_host_home(tid)` 优先，同时保留租户自家 home。
       两个都扫的理由：合并前的历史只存在老库；而且平台巡检告警仍在往老库写。
       非平台租户这两个路径相同，去重后只扫一遍 —— 行为零变化。

    幂等（按 `user_id+session_id` upsert）；**只读** Hermes 库（`mode=ro`）；
    失败绝不抛错 —— 历史面板不能因为同步失败而打不开。
    """
    try:
        from hermes_tenants import home_for, _host_home
        owner = _im_owner_username()
        if not owner:
            return 0
        dirs, seen = [], set()
        for d in (_host_home(tenant_id), home_for(tenant_id)):
            rp = str(d)
            if rp not in seen:
                seen.add(rp)
                dirs.append(d)
        n = 0
        for d in dirs:
            n += _sync_one_im_db(c, owner, d / "state.db")
        return n
    except Exception as e:                                              # noqa: BLE001
        try:
            import logging
            logging.getLogger("hergent").warning("[ai_assist] 同步 IM 会话失败: %s", e)
        except Exception:
            pass
        return 0


'''
        ai = ai[:start] + new_block + ai[end:]
        print("  ✓ ai_assist _sync_im_sessions 重构（扫根 home + 租户 home）")

# ---------------------------------------------------------------- recipe_sync
rs = open(RS, encoding="utf-8").read()
rs = sub(
    rs,
    '''    from hermes_tenants import home_for
    return home_for(tenant_id) / "skills"''',
    '''    from hermes_tenants import _host_home
    # v646：平台租户（1）的技能目录在根实例 home；用 home_for 会把配方写进
    #   /opt/hermes-tenants/hergent_t1/skills（合并后没人读）⇒ 静默失效。
    return _host_home(tenant_id) / "skills"''',
    "recipe_sync tenant_skills_dir",
)

# ---------------------------------------------------------------- hermes_tenants
ht = open(HT, encoding="utf-8").read()

# 3) _run：跑 hermes CLI（pairing approve/revoke 走这里）
ht = sub(
    ht,
    '''    租户自己反而写不了）。
    """
    home = home_for(tenant_id)''',
    '''    租户自己反而写不了）。
    """
    # v646：hermes CLI 操作的是**运行态**（HERMES_HOME）。平台租户必须指根实例，
    #   否则 `pairing approve` 写进老库 ⇒ 前端批了也不生效。
    home = _host_home(tenant_id)''',
    "hermes_tenants _run home",
)

# 3b) _env_head 读租户 .env（给 CLI 注入）——平台租户要读真正生效的那份
ht = sub(
    ht,
    '''            tenant_env = _parse_env(home_for(tenant_id) / ".env")''',
    '''            tenant_env = _parse_env(_host_home(tenant_id) / ".env")''',
    "hermes_tenants _env_head .env",
)

# 4) 配对读
ht = sub(
    ht,
    '''        f = home_for(tenant_id) / sub / name''',
    '''        f = _host_home(tenant_id) / sub / name''',
    "hermes_tenants _read_pairing_json",
)
ht = sub(
    ht,
    '''        d = home_for(tenant_id) / sub''',
    '''        d = _host_home(tenant_id) / sub''',
    "hermes_tenants _pairing_channels",
)

# 5) gateway_status 返回的 home（展示真实生效的 home）
ht = sub(
    ht,
    '''def gateway_status(tenant_id) -> dict:
    """单租户网关运行态：进程 + 各平台连接状态（经日志取证纠偏）。"""
    home = home_for(tenant_id)''',
    '''def gateway_status(tenant_id) -> dict:
    """单租户网关运行态：进程 + 各平台连接状态（经日志取证纠偏）。"""
    home = _host_home(tenant_id)          # v646：报告真实生效的 home''',
    "hermes_tenants gateway_status home",
)

# ---------------------------------------------------------------- 落盘
if errors:
    print("\n❌ 有 %d 处未按预期匹配，**未写入任何文件**：" % len(errors))
    for e in errors:
        print("   -", e)
    sys.exit(1)

print("\n待写文件：routers/ai_assist.py / recipe_sync.py / hermes_tenants.py")
if not APPLY:
    print("（dry-run，未写入。加 --apply 执行）")
    sys.exit(0)

for path, text in ((AI, ai), (RS, rs), (HT, ht)):
    bak = path + ".bak-v646"
    if not os.path.exists(bak):
        shutil.copy2(path, bak)
        print("  备份", bak)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    print("  已写", path)
print("\n✅ 完成")
