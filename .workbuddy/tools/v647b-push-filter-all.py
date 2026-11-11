# -*- coding: utf-8 -*-
"""v647b：把 Web 历史过滤从「只滤运维告警」升级为「滤掉所有机器推送」。

背景（实测）：t1 老会话 212 条活跃消息里，机器推送占约一半 ——
  运维巡检 191、库存预警 24、备份异常 5、报单通知 3、简报 2、自检 2。
  老板的原话是「看不到我用企微给副驾发消息的记录」——他的对话被推送埋了。
判据只认**首行标题**且只作用于 role=assistant（老板自己打「库存预警」不会误滤；
agent 真实回复的首行也不是这些标题，它的签名是「经营副驾」）。
"""
import io
import os
import shutil
import sys

APPLY = "--apply" in sys.argv
P = "/opt/hergent-erp/routers/ai_assist.py"

OLD_RE = '''# v647：运维巡检告警标题前缀（llm_health_monitor._compose：图标 + " Hergent AI 出口" + 档位）。
#   告警与老板的企微 DM 共用同一 session_key ⇒ 不滤就会混进他的副驾历史。
#   只滤消息：纯告警会话随后被 `if not msgs: continue` 自动跳过。
_OPS_ALERT_RE = re.compile(r"^(?:🚨|⚠️|✅)\\s*Hergent AI 出口(?:严重|预警|恢复)\\s*·")'''

NEW_RE = '''# v647：机器推送标题（与老板的企微 DM 共用同一 session_key ⇒ 不滤就会混进他的副驾历史）。
#   🔴 判据是**首行标题**，且只作用于 role=assistant：老板自己打字说「库存预警」
#   （role=user）不会被误滤；agent 真实回复的首行也不是这些标题（它的签名是「经营副驾」）。
#   实测依据：t1 老会话 212 条活跃消息里推送约占一半（巡检 191 / 库存 24 / 备份 5 /
#   报单 3 / 简报 2 / 自检 2）。推送本身仍留在企微 App 与站内通知中心，不丢信息。
#   新增推送类型时往 _PUSH_TITLE_RES 加一行；纯推送会话会被 `if not msgs` 自动跳过。
_PUSH_TITLE_RES = tuple(re.compile(p) for p in (
    r"^(?:🚨|⚠️|✅)\\s*Hergent AI 出口(?:严重|预警|恢复)\\s*·",   # 运维巡检 llm_health_monitor
    r"^【警告】Hergent 每日备份异常",                          # 备份监控
    r"^Hergent 运维自检",                                     # 运维通道自检
    r"^库存预警\\s*$",                                         # scheduler._check_low_stock
    r"^效期预警·(?:紧急|提醒)",                                # scheduler 效期预警
    r"^\\d{1,2}月\\d{1,2}日\\s*经营卡简报",                     # _push_copilot_brief_current
    r"^本期报单",                                             # 期次：已开放 / 已截止 / 清单是空的
    r"^\\d{1,2}月\\d{1,2}日\\s*预报催单",                       # 预报催单
    r"^定时任务·",                                            # 定时任务输出
    r"^AI 提醒",                                              # AI 提醒
    r"^自动建表已自动恢复",                                    # 自动建表自愈
))


def _is_machine_push(role: str, content: str) -> bool:
    """v647：这条 IM 消息是机器推送还是对话？只看首行标题 + role。"""
    if (role or "") != "assistant" or not content:
        return False
    head = content.lstrip().split("\\n", 1)[0].strip()
    return any(r.match(head) for r in _PUSH_TITLE_RES)'''

OLD_LOOP = '''                if txt and _OPS_ALERT_RE.match(txt.lstrip()):
                    continue        # v647：运维告警不进老板的副驾历史'''

NEW_LOOP = '''                if txt and _is_machine_push(m["role"], m["content"]):
                    continue        # v647：机器推送不进老板的副驾历史'''


def main():
    with io.open(P, encoding="utf-8") as f:
        src = f.read()
    ok = True
    for tag, old, new in (("标题正则组", OLD_RE, NEW_RE), ("过滤调用", OLD_LOOP, NEW_LOOP)):
        n = src.count(old)
        if n != 1:
            print("  [FAIL] %s：期望 1 处，实际 %d 处" % (tag, n))
            ok = False
            continue
        if APPLY:
            src = src.replace(old, new)
        print("  [%s] %s：命中 1 处%s" % ("OK" if APPLY else "dry", tag, "，已写入" if APPLY else "，待写入"))
    if ok and APPLY:
        bak = P + ".bak-v647b"
        if not os.path.exists(bak):
            shutil.copy2(P, bak)
        with io.open(P, "w", encoding="utf-8") as f:
            f.write(src)
        print("  备份：%s" % os.path.basename(bak))
    print("结果：%s" % ("全部命中" if ok else "有失败，勿 apply"))
    return 0 if ok else 1


sys.exit(main())
