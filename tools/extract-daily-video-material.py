#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
提取「某一天」的原始素材摘要，供视频号素材生成使用。

用法：
  python3 tools/extract-daily-video-material.py            # 默认昨天
  python3 tools/extract-daily-video-material.py 2026-10-24  # 指定日期

产出：
  workspace-tmp/daily-digest-YYYY-MM-DD.md

设计要点（踩过的坑，勿改）：
- 会话 jsonl 的真实结构是【顶层 role + type=="message" + content 为块数组，块类型是
  input_text / output_text / text】。不是 message.role，也不是块类型 "text"。
  早期按错误 schema 解析会得到 0 条，且不报错 —— 属于典型静默失效。
- 单个 jsonl 可能上百 MB（历史最大 310MB），必须逐行流式解析，禁止整体读入。
- 用户发言正文包在 <user_query> 里，且前面常带 <system-reminder> 垃圾，必须剥离。
- 每日自动化（代码审查/巡检/素材沉淀等）的提示词会重复出现，属于机器噪声，过滤掉。
"""

import json
import os
import re
import sys
import glob
import time
import datetime
import subprocess

PROJ = "/Users/zhangjunfeng/Documents/laozhangai-product"
ERP = "/Users/zhangjunfeng/Documents/hergent-erp"
BASE = "/Users/zhangjunfeng/.workbuddy/projects"
OUT_DIR = os.path.join(PROJ, "workspace-tmp")

# 机器生成的自动化提示词，重复出现且不含真实痛点，过滤
NOISE_PREFIX = (
    "对项目 /Users", "对 Hergent 生产环境", "把「昨天」的 AI 对话",
    "请对 Hermes", "对现有Claude开发的",
)
NOISE_KEYWORDS = ("严格只读的代码审查", "每日只读巡检", "视频号素材沉淀")

# 机器产物（后台任务通知 / 上下文压缩摘要 / 续写指令），不是人话，全部丢弃
NOISE_MARKERS = (
    "<task-notification",
    "<conversation_history_summary",
    "<cb_summary",
    "<system-reminder",
    "<user-prompt-submit-hook",
    "Please continue with the conversation based on",
    "[SYSTEM NOTIFICATION",
    "Use the TaskOutput tool",
    "CRITICAL: Respond with TEXT ONLY",
)

JUNK_RE = re.compile(
    r"<system-reminder[\s\S]*?</system-reminder>"
    r"|<[a-z_\-]*context[^>]*>[\s\S]*?</[a-z_\-]*context>"
    r"|<wecom_[^>]*>[\s\S]*?</wecom_[^>]*>",
    re.I,
)
UQ_RE = re.compile(r"<user_query>([\s\S]*?)</user_query>", re.I)


def clean(t):
    t = JUNK_RE.sub("", t or "")
    m = UQ_RE.search(t)
    if m:
        t = m.group(1)
    else:
        t = UQ_RE.sub("", t)
    t = re.sub(r"[ \t]+", " ", t)
    return re.sub(r"\n{3,}", "\n\n", t).strip()


def is_noise(t):
    s = t.strip()
    if len(s) < 6:
        return True
    head = s[:200]
    if any(m in head for m in NOISE_MARKERS):
        return True
    if s.startswith(NOISE_PREFIX):
        return True
    return any(k in head for k in NOISE_KEYWORDS)


def blocks_to_text(blocks):
    if isinstance(blocks, str):
        return blocks
    out = []
    for b in blocks or []:
        if isinstance(b, dict) and b.get("type") in ("input_text", "output_text", "text"):
            out.append(b.get("text") or "")
    return "\n".join(out)


def collect_sessions(day):
    """返回 (user_items, asst_items, stats)，元素为 (ts, text)

    🔴 必须按【每条消息自己的 timestamp】过滤，不能按文件 mtime 过滤：
    单个 jsonl 会话可能横跨数周（历史最大 296MB，从 6 月一直聊到 10 月），
    按 mtime 取会把它几周前的旧内容全当成"昨天"，素材里掺月份错乱的旧料。
    取文件时用 mtime >= day（同一天开始、次日还在写的会话也要包含）。
    """
    users, assts = [], []
    files = []
    for d in glob.glob(os.path.join(BASE, "*laozhangai-product*")):
        files.extend(glob.glob(os.path.join(d, "*.jsonl")))
    files = [p for p in files
             if datetime.date.fromtimestamp(os.path.getmtime(p)) >= day]
    files.sort(key=os.path.getmtime)

    stats = []
    for p in files:
        size_mb = os.path.getsize(p) / 1048576
        t0 = time.time()
        n_u = n_a = 0
        with open(p, encoding="utf-8", errors="ignore") as f:
            for line in f:
                if time.time() - t0 > 120:      # 单文件 120s 预算，防卡死
                    break
                if '"message"' not in line:
                    continue
                try:
                    o = json.loads(line)
                except Exception:
                    continue
                if o.get("type") != "message":
                    continue
                role = o.get("role")
                if role not in ("user", "assistant"):
                    continue
                ts = o.get("timestamp") or 0
                if not ts:
                    continue                    # 无时间戳的一律丢弃，宁缺勿错
                msg_day = datetime.date.fromtimestamp(ts / 1000)
                if msg_day != day:              # 只留当天的消息
                    continue
                txt = clean(blocks_to_text(o.get("content")))
                if len(txt) < 8:
                    continue
                if role == "user":
                    if is_noise(txt):
                        continue
                    users.append((ts, txt[:600]))
                    n_u += 1
                else:
                    if len(txt) < 500:          # 太短的多是过渡语
                        continue
                    assts.append((ts, txt[:300]))
                    n_a += 1
        stats.append((os.path.basename(p), size_mb, n_u, n_a))
    return users, assts, stats


def dedupe(items, head=60):
    seen, out = set(), []
    for ts, t in items:
        k = re.sub(r"\s+", "", t)[:head]
        if k in seen:
            continue
        seen.add(k)
        out.append((ts, t))
    return out


def git_log(repo, day):
    nxt = day + datetime.timedelta(days=1)
    try:
        r = subprocess.run(
            ["git", "-C", repo, "log",
             f'--since={day} 00:00', f'--until={nxt} 00:00',
             "--pretty=%h %s"],
            capture_output=True, text=True, timeout=90)
        return [l for l in r.stdout.strip().splitlines() if l.strip()]
    except Exception as e:
        return [f"(取不到：{e})"]


def memory_log(day):
    p = os.path.join(PROJ, ".workbuddy/memory", f"{day}.md")
    if not os.path.exists(p):
        return None
    with open(p, encoding="utf-8", errors="ignore") as f:
        return f.read()


def main():
    if len(sys.argv) > 1:
        day = datetime.date.fromisoformat(sys.argv[1])
    else:
        day = datetime.date.today() - datetime.timedelta(days=1)

    users, assts, stats = collect_sessions(day)
    users.sort(key=lambda x: x[0])
    assts.sort(key=lambda x: x[0])
    users = dedupe(users)
    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, f"daily-digest-{day}.md")

    L = []
    L.append(f"# 素材原料摘要 {day}\n")
    L.append("## 0. 采集统计（先看这里，近似空就说明当天没料）")
    L.append(f"- 会话文件：{len(stats)} 个")
    for name, mb, nu, na in stats:
        L.append(f"  - `{name}` {mb:.1f}MB → 用户 {nu} 条 / 助手 {na} 条")
    L.append(f"- 去重后用户发言：**{len(users)}** 条；助手长回复：{len(assts)} 条")
    L.append(f"- 记忆日志 {day}：{'有' if memory_log(day) else '**无**'}")
    L.append("")

    L.append("## 1. 用户发言（真实痛点 / 业务口径 / 临时纠正，最高价值）")
    if not users:
        L.append("_（当天没有可用的用户发言）_")
    for ts, t in users:
        hhmm = datetime.datetime.fromtimestamp(ts / 1000).strftime("%H:%M") if ts else "--:--"
        L.append(f"\n**[{hhmm}]** {t}")
    L.append("")

    L.append("## 2. AI 回复片段（用于判断当天实际做了什么，辅助）")
    if not assts:
        L.append("_（无）_")
    for ts, t in assts[:150]:
        hhmm = datetime.datetime.fromtimestamp(ts / 1000).strftime("%H:%M") if ts else "--:--"
        L.append(f"\n**[{hhmm}]** {t}")
    L.append("")

    L.append("## 3. 代码提交（用户可感知的功能变化）")
    L.append("### laozhangai-product")
    for l in git_log(PROJ, day) or ["(当天无提交)"]:
        L.append(f"- {l}")
    L.append("### hergent-erp")
    for l in git_log(ERP, day) or ["(当天无提交)"]:
        L.append(f"- {l}")
    L.append("")

    L.append(f"## 4. 记忆日志原文（{day}）")
    ml = memory_log(day)
    L.append(ml if ml else "_（当天没有记忆日志）_")

    with open(out, "w", encoding="utf-8") as f:
        f.write("\n".join(L))

    print(f"OK -> {out}")
    print(f"用户发言 {len(users)} 条 / 助手 {len(assts)} 条 / 会话 {len(stats)} 文件")
    if len(users) == 0 and not ml:
        print("WARN: 当天几乎没有素材，素材生成应如实说明'今天没料'，不要硬凑。")


if __name__ == "__main__":
    main()
