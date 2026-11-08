#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""预报汇总表「编辑态所有合计不显示」回归守卫。

背景（2026-11-08 排查）：f5286a2c 把 `import ForecastAgg` 整行替换成了
`import ForecastHeadCell`，模板里 16 个 `<ForecastAgg>` 使用点全留着。
<script setup> 不自动注册、Vite 无 unplugin-vue-components ⇒ 编译成
`resolveComponent("ForecastAgg")` ⇒ 运行时渲染成空元素，构建不报错、页面不报错。
结果：编辑态表尾 + 汇总条所有合计全空，展示态（直接插值）完全正常。

本守卫检查三件事：
  G1 源码里必须有 `import ForecastAgg ... ForecastAgg.vue`
  G2 线上入口所引用的 Forecast chunk 里不得有 `resolveComponent("ForecastAgg")`
     （压缩后形如 `bw("ForecastAgg")` / `_resolveComponent("ForecastAgg")`）
  G3 组件实现必须进包：每个 kind 在 chunk 中的出现次数应 >= 模板使用次数 + 1
     （+1 是 ForecastAgg.vue 里 val 的 switch case）

用法：
  python3 forecast-agg-import-guard.py                     # 默认查项目内 hergent-cn-v2
  python3 forecast-agg-import-guard.py --root /path/to/hergent-cn-v2
  python3 forecast-agg-import-guard.py --strict            # 自动闸门用：环境不完整也算失败

--strict 的必要性（2026-11-08 接入发版闸门时补）：
  默认模式下若 dist 里找不到入口 chunk / Forecast chunk，G2/G3 会被「跳过且不算失败」，
  只要 G1 有 import 就返回 0 —— 手工排查时这是合理的宽松行为，但作为自动闸门会**假绿**：
  构建中断、产物被清空、入口没引用预报页，都会一路放行。发版链路必须带 --strict。

退出码：0 = 全绿；1 = 发现问题（含 --strict 下的环境不完整）
"""
import argparse
import os
import re
import sys

KINDS = [
    "zeroReportCount", "footUnitSum", "footMaster", "footQty",
    "editTotalQty", "editTotalBoxes", "editTotalAmount",
    "editExtraQty", "editFinalQty", "footAmount", "footSuggest",
    "boxMissSpan",
]

RE_IMPORT = re.compile(r"import\s+ForecastAgg\s+from\s+['\"][^'\"]*ForecastAgg\.vue['\"]")
RE_RESOLVE = re.compile(r"(?:_?resolveComponent|[A-Za-z_$]{1,4})\s*\(\s*[\"']ForecastAgg[\"']\s*\)")


def read(path):
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        return f.read()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                                   "..", "..", "hergent-cn-v2"))
    ap.add_argument("--strict", action="store_true",
                    help="环境不完整（找不到入口/Forecast chunk）也视为失败，供发版闸门使用")
    args = ap.parse_args()
    root = os.path.abspath(args.root)
    print("检查目录: %s" % root)
    print("检查模式: %s" % ("严格（--strict，环境不完整视为失败）" if args.strict
                          else "默认（环境不完整仅跳过）"))
    src = os.path.join(root, "src", "pages", "Forecast.vue")
    agg = os.path.join(root, "src", "components", "forecast", "ForecastAgg.vue")
    idx = os.path.join(root, "dist", "index.html")

    fails = []
    for p in (src, agg, idx):
        if not os.path.isfile(p):
            print("❌ 缺文件: %s" % p)
            return 1

    body = read(src)
    agg_body = read(agg)

    # ── G1：源码 import ───────────────────────────────────────────────
    print("── G1 源码组件注册 ──")
    m = RE_IMPORT.search(body)
    if m:
        print("  ✓ 找到 import: %s" % m.group(0))
    else:
        fails.append("G1 缺少 `import ForecastAgg from '.../ForecastAgg.vue'`")
        print("  ✗ 缺少 import ForecastAgg（编辑态合计会全部空白）")

    use_count = len(re.findall(r"<ForecastAgg\b", body))
    print("  模板使用点: %d 处" % use_count)
    if use_count == 0:
        fails.append("G1 模板里已无 <ForecastAgg>，守卫需同步更新")
        print("  ✗ 模板里已无使用点 —— 本守卫的前提失效，需重写")

    # ── 找到线上入口引用的 Forecast chunk ────────────────────────────
    html = read(idx)
    entry = re.search(r'src="[^"]*?/assets/([^"/]+\.js)"', html)
    entry_path = os.path.join(root, "dist", "assets", entry.group(1)) if entry else None
    if not entry_path or not os.path.isfile(entry_path):
        note = "找不到入口 chunk，G2/G3 无法执行"
        if args.strict:
            fails.append("G2/G3 " + note + "（--strict：环境不完整视为失败）")
            print("  ✗ " + note + "（--strict 视为失败，禁止放行）")
        else:
            print("  ⚠ " + note + "（跳过，不算失败）")
        print("\n结果：%s" % ("❌ 未通过" if fails else "⚠ 部分检查跳过"))
        return 1 if fails else 0

    entry_body = read(entry_path)
    fore_chunks = sorted(set(re.findall(r"Forecast-[A-Za-z0-9_-]+\.js", entry_body)))
    print("\n  线上入口: %s" % entry.group(1))
    print("  引用 Forecast chunk: %s" % (", ".join(fore_chunks) or "(无)"))
    if not fore_chunks:
        note = "入口未引用 Forecast chunk，G2/G3 无法执行"
        if args.strict:
            fails.append("G2/G3 " + note + "（--strict：环境不完整视为失败）")
            print("  ✗ " + note + "（--strict 视为失败，禁止放行）")
        else:
            print("  ⚠ " + note + "（跳过，不算失败）")
        print("\n结果：%s" % ("❌ 未通过" if fails else "⚠ 部分检查跳过"))
        return 1 if fails else 0

    chunk_path = os.path.join(root, "dist", "assets", fore_chunks[0])
    chunk = read(chunk_path)
    print("  检查对象: %s (%d 字节)" % (fore_chunks[0], os.path.getsize(chunk_path)))

    # ── G2：不得残留 resolveComponent("ForecastAgg") ─────────────────
    print("\n── G2 构建产物组件解析方式 ──")
    hits = RE_RESOLVE.findall(chunk)
    if hits:
        fails.append("G2 产物里仍有 resolveComponent(\"ForecastAgg\") × %d" % len(hits))
        print("  ✗ 发现 %d 处组件解析调用 ⇒ 组件未注册、渲染成空元素" % len(hits))
        i = chunk.find("ForecastAgg")
        print("    片段: ...%s..." % chunk[max(0, i - 70):i + 40].replace("\n", " "))
    else:
        print("  ✓ 无 resolveComponent(\"ForecastAgg\")")

    # ── G3：组件实现必须进包 ─────────────────────────────────────────
    # 判据：产物里每个 kind 的出现数 >= 模板中的「非注释使用次数」+ 1。
    #   +1 = ForecastAgg.vue 里 val 的 switch case（组件实现进包的最少证据）。
    # ⚠️ 不能把注释里的 kind 算进阈值：Vite 压缩会删注释，修复后也会假红。
    # ⚠️ 也不能用「模板次数 + 组件文件次数」：组件文件里的注释同样不会进产物。
    print("\n── G3 组件实现是否进包（下界 = 模板非注释使用数 + 1 个 switch case）──")
    # 只取 <template> 区（Forecast.vue 的 <script setup> 在模板之后），
    # 再整段剥掉 HTML 注释 —— 否则 script 里的历史决策注释会把阈值抬高。
    # ⚠️ 不能用 body.find("</template>")：Vue 模板里有大量内层 `<template v-if>`，
    #    第一个闭合标签出现在很前面，会把绝大部分模板截掉（实测统计出 0 处使用点）。
    #    Forecast.vue 的结构是「<template> 在前、<script setup> 在后」，用 script 起点作边界最稳。
    tpl_end = body.find("<script setup>")
    tpl_part = body[:tpl_end] if tpl_end > 0 else body
    tpl_part = re.sub(r"<!--[\s\S]*?-->", "", tpl_part)
    code_body = "\n".join(
        ln for ln in tpl_part.splitlines()
        if not ln.lstrip().startswith(("//", "/*", "*", "#"))
    )
    bad_kinds = []
    for k in KINDS:
        in_tpl = len(re.findall(r'kind="%s"' % re.escape(k), code_body))
        in_chunk = chunk.count(k)
        need = in_tpl + 1
        ok = in_chunk >= need
        if not ok:
            bad_kinds.append(k)
        print("  %s %-18s 模板(非注释)=%d 产物=%d (需 >=%d)"
              % ("✓" if ok else "✗", k, in_tpl, in_chunk, need))
    if bad_kinds:
        fails.append("G3 组件实现未进包的 kind: %s" % ", ".join(bad_kinds))
        print("  ✗ %d 个 kind 在产物里数量不足 ⇒ 实现被 tree-shaking 掉了" % len(bad_kinds))

    print("\n" + "=" * 66)
    if fails:
        for f in fails:
            print("❌ " + f)
        print("\n修复：在 Forecast.vue 的 <script setup> 补一行")
        print("      import ForecastAgg from '../components/forecast/ForecastAgg.vue'")
        print("      然后 npm run build 并重新部署前端静态资源。")
        return 1
    print("✅ G1/G2/G3 全绿：组件已注册、产物直接引用组件、实现已进包")
    return 0


if __name__ == "__main__":
    sys.exit(main())
