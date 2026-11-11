#!/usr/bin/env python3
# v642 A 方案：把 tenants/hergent_t1 的 platforms.wecom 合并进根实例 /root/.hermes/config.yaml
# 只做文本插入（不 yaml.dump），避免打乱既有键序；幂等。
import os
import re
import shutil
import sys
from pathlib import Path

ROOT_CFG = Path("/root/.hermes/config.yaml")
T1_CFG = Path("/opt/hermes-tenants/hergent_t1/config.yaml")
T1_ENV = Path("/opt/hermes-tenants/hergent_t1/.env")
ROOT_ENV = Path("/root/.hermes/.env")

WECOM_KEYS = ("WECOM_BOT_ID", "WECOM_SECRET", "WECOM_HOME_CHANNEL")


def extract_wecom_block(text: str) -> str:
    """从 t1 config 里抠出 platforms.wecom 整块（保留原文缩进与引号）。"""
    lines = text.splitlines(True)
    start = None
    for i, ln in enumerate(lines):
        if re.match(r"^platforms:\s*$", ln):
            # 往下找 `  wecom:`（2 空格缩进）
            for j in range(i + 1, len(lines)):
                if re.match(r"^  wecom:\s*$", lines[j]):
                    start = j
                    break
                if re.match(r"^\S", lines[j]):  # 已到下一个顶层键
                    break
            break
    if start is None:
        sys.exit("✗ t1 config 里找不到 platforms.wecom")
    end = len(lines)
    for k in range(start + 1, len(lines)):
        if re.match(r"^\S", lines[k]):
            end = k
            break
    return "".join(lines[start:end]).rstrip("\n") + "\n"


def read_env(path: Path) -> dict:
    out = {}
    if not path.exists():
        return out
    for ln in path.read_text(errors="replace").splitlines():
        ln = ln.strip()
        if not ln or ln.startswith("#") or "=" not in ln:
            continue
        k, v = ln.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def main() -> None:
    apply = "--apply" in sys.argv
    block = extract_wecom_block(T1_CFG.read_text())

    root_text = ROOT_CFG.read_text()
    if re.search(r"^  wecom:\s*$", root_text, re.M):
        print("· 根实例已有 platforms.wecom，跳过 config 插入")
        new_text = root_text
    else:
        m = re.search(r"^mcp_servers:\s*$", root_text, re.M)
        if not m:
            sys.exit("✗ 根 config 里找不到 mcp_servers: 锚点")
        new_text = root_text[: m.start()] + block + root_text[m.start():]
        print("· config：将在 mcp_servers 之前插入 platforms.wecom")

    # ---- .env ----
    t1_env = read_env(T1_ENV)
    root_env = read_env(ROOT_ENV)
    add = {k: t1_env.get(k, "") for k in WECOM_KEYS if t1_env.get(k) and not root_env.get(k)}
    missing = [k for k in WECOM_KEYS if not t1_env.get(k)]
    print(f"· .env：新增 {list(add)}；t1 缺失 {missing}")

    if not apply:
        print("\n--- 将写入的 wecom 块 ---")
        print(block)
        print("--- 新 config 预览 ---")
        print(new_text)
        return

    shutil.copy2(ROOT_CFG, ROOT_CFG.with_suffix(".yaml.bak-v642-wecom"))
    ROOT_CFG.write_text(new_text)

    if add:
        shutil.copy2(ROOT_ENV, ROOT_ENV.with_suffix(".env.bak-v642-wecom"))
        with ROOT_ENV.open("a") as f:
            if ROOT_ENV.read_text().strip() and not ROOT_ENV.read_text().endswith("\n"):
                f.write("\n")
            for k, v in add.items():
                f.write(f"{k}={v}\n")
        os.chmod(ROOT_ENV, 0o600)
        try:
            shutil.chown(ROOT_ENV, "hergent", "hergent")
        except Exception as e:  # noqa: BLE001
            print("  ! chown .env 失败:", e)
    print("✅ 已写入")


main()
