"""到货排程引擎（纯函数，无 DB 依赖）— v118

单一真相源：配置面板预填、均单试算、冲刺看板均单三处共用本文件算法，
杜绝前后端口径不一致（L2 当时把均单算在 Forecast.vue 前端，是隐患）。

两种到货模式：
  * interval  按间隔天数：首单 first_dom，此后每 cadence_days 天一次
  * weekday   按固定星期：weekdays 集合（"2,6" = 每周二、周六，1=周一..7=周日）

概念约定：
  * 所有"次数/均单"均以「自然月」为窗口（本月），与返利目标周期 month 对齐。
  * 均单单位跟随目标单位（元/箱）；引擎内部以「万」为均单单位返回
    （per_order_wan），由调用方按需拼接「万元/次」「万箱/次」。
  * 目标金额统一以「万元」录入与展示（需求 6）；规则表 target_value 仍存「元」，
    调用方传入前 /10000，保持 rebate_calc 既有口径不变。
"""
import calendar as _calendar
from datetime import date as _date, timedelta as _td

# 业务常量：报单提前天数上限（超过则销量预测准确性过低，业务上不允许）
MAX_EARLY_LIMIT = 2

# 模式常量（与前端 src/utils/arrivalSchedule.js 同一份契约，改动须双边同步）
MODE_INTERVAL = "interval"   # 按间隔天数
MODE_WEEKDAY = "weekday"     # 按固定星期
MODES = (MODE_INTERVAL, MODE_WEEKDAY)

MODE_LABELS = {
    MODE_INTERVAL: "按间隔天数",
    MODE_WEEKDAY: "按固定星期",
}

# 星期位映射：存储 1=周一..7=周日（贴合中文习惯）；
# Python calendar.weekday 返回 0=周一..6=周日，故 py_wd = stored_wd - 1
WEEKDAY_LABELS = {1: "一", 2: "二", 3: "三", 4: "四", 5: "五", 6: "六", 7: "日"}


def parse_weekdays(raw):
    """把 "2,6" / "2, 6" / [2,6] 归一化为升序 int 列表（1-7）。空/非法返回 []。"""
    if raw is None:
        return []
    if isinstance(raw, (list, tuple)):
        items = raw
    else:
        items = [s.strip() for s in str(raw).split(",") if s.strip()]
    out = []
    for it in items:
        try:
            v = int(it)
        except (TypeError, ValueError):
            continue
        if 1 <= v <= 7 and v not in out:
            out.append(v)
    return sorted(out)


def compute_arrivals(mode, first_dom, cadence_days, weekdays, year, month):
    """返回本月到货排程。

    Args:
        mode: MODE_INTERVAL | MODE_WEEKDAY
        first_dom: 首单日（月内日 1-31），仅 interval 模式使用
        cadence_days: 间隔天数（>=1），仅 interval 模式使用
        weekdays: "2,6" 或 [2,6]，仅 weekday 模式使用
        year, month: 目标年/月
    Returns:
        {"dates": ["YYYY-MM-DD", ...], "count": int}
    """
    try:
        ndays = _calendar.monthrange(int(year), int(month))[1]
    except (TypeError, ValueError):
        return {"dates": [], "count": 0}

    dates = []
    if mode == MODE_WEEKDAY:
        wd_set = set(parse_weekdays(weekdays))
        if not wd_set:
            return {"dates": [], "count": 0}
        for d in range(1, ndays + 1):
            py_wd = _calendar.weekday(int(year), int(month), d)  # 0=Mon..6=Sun
            stored_wd = py_wd + 1
            if stored_wd in wd_set:
                dates.append(f"{int(year):04d}-{int(month):02d}-{d:02d}")
    elif mode == MODE_INTERVAL:
        try:
            fdom = int(first_dom)
            cad = int(cadence_days)
        except (TypeError, ValueError):
            return {"dates": [], "count": 0}
        if cad < 1 or not (1 <= fdom <= ndays):
            return {"dates": [], "count": 0}
        d = fdom
        while d <= ndays:
            dates.append(f"{int(year):04d}-{int(month):02d}-{d:02d}")
            d += cad
    else:
        return {"dates": [], "count": 0}

    return {"dates": dates, "count": len(dates)}


def compute_per_order(target_wan, unit, count, override=None):
    """均单 = 本月目标(万元) ÷ 有效到货次数。

    Args:
        target_wan: 目标金额（万元）
        unit: '元' | '箱'（均单单位跟随目标单位）
        count: 系统计算的本月到货次数
        override: 手动覆盖次数（节假日停单等）；None/<=0 表示不覆盖
    Returns:
        {"per_order_wan": float, "effective_count": int, "unit": str, "overridden": bool}
    """
    eff = override if (override and int(override) > 0) else count
    eff = int(eff)
    if eff <= 0:
        return {"per_order_wan": 0.0, "effective_count": 0, "unit": unit or "元", "overridden": False}
    try:
        tw = float(target_wan)
    except (TypeError, ValueError):
        tw = 0.0
    per = tw / eff if eff else 0.0
    return {
        "per_order_wan": round(per, 4),
        "effective_count": eff,
        "unit": unit or "元",
        "overridden": bool(override and int(override) > 0 and override != count),
    }


# ===================== v364 按月停单（仅当月有效的手动调整） =====================
#
# 业务公理（2026-10-02 用户确认，改算法前先读）：
#   1. 节奏一旦配好就**无限延续**：跨月不重置、停单也不改节奏 ——
#      停单只是「这一次不进货」，序列本身不动（下一个到货日照旧）。
#   2. 手动调整**只对当月有效**，下个月自动回到系统推算。
#      ⇒ 所以它必须**按月存**，绝不能是规则上的一个永久标量。
#      （旧实现 `rebate_target_rules.arrival_count_override` 是永久列 ⇒
#        10 月填的次数会一路生效到 11/12 月，与「只用一个月」直接冲突；
#        实测：蒙牛鲜奶长期填 16，而 11 月系统推算只有 15。）
#   3. 停单是「**哪一天**」而不是「少几次」—— 只有这样，
#      到货日历 / 到货次数 / 均单分母三处才可能同口径。
#      （旧实现只改次数、不改日历 ⇒ 商品目标页「剩余期次」仍按含停单日的
#        日历算，与次数口径不一致 = 同屏两把尺子。）
#
# 口径优先级（唯一实现在 apply_month_skips + arrival_summary）：
#   日历 dates      = 系统日历 − 当月停单日
#   次数 count      = len(dates)
#   有效次数 eff    = count_override（若该月显式填了）否则 count
#   ⇒ 两者不一致时**不静默取一个**，而是回传 count_source / count_mismatch 让人看见。

# count 口径来源
COUNT_FROM_CALENDAR = "calendar"   # 由日历推导（默认，唯一真相源）
COUNT_FROM_OVERRIDE = "override"   # 该月显式填了次数（迁移自旧永久列等）


def normalize_skip_dates(raw, year, month):
    """归一化「当月停单日」→ (valid_sorted, invalid_raw)。

    接受 CSV 字符串 / list / tuple / set。**只保留落在 (year, month) 内的合法日期**；
    越月、格式错 → 归入 invalid（调用方负责呈现，不静默丢弃）。重复自动去重。
    """
    if raw is None:
        return [], []
    if isinstance(raw, (list, tuple, set)):
        items = [str(x) for x in raw]
    else:
        items = str(raw).split(",")
    valid, invalid = [], []
    for it in items:
        it = (it or "").strip()
        if not it:
            continue
        d = _parse_d(it)
        if not d or d.year != int(year) or d.month != int(month):
            invalid.append(it)
        elif d.isoformat() not in valid:
            valid.append(d.isoformat())
    valid.sort()
    return valid, invalid


def apply_month_skips(sched, skip_dates, year, month):
    """把当月停单日从系统日历里剔除（**不改节奏**）。

    ⚠️ 序列本身由 compute_arrivals / compute_arrival_dates_from_order 决定，
    本函数只从**当月日历**里拿掉被停的那几天 —— 下一个到货日照旧。
    这正是用户要的「10/5 停一单，下一个到货日仍是 10/7」。

    停单日若合法但**不在当月排程里**（用户记错日子），单独归入
    not_in_schedule 回传，不算静默丢弃、也不影响日历。

    Returns: {"dates", "count", "skipped", "invalid", "not_in_schedule", "system_count"}
    """
    base = [d for d in ((sched or {}).get("dates") or []) if d]
    valid, invalid = normalize_skip_dates(skip_dates, year, month)
    bset = set(base)
    skipped = [d for d in valid if d in bset]
    not_in = [d for d in valid if d not in bset]
    sset = set(skipped)
    dates = [d for d in base if d not in sset]
    return {
        "dates": dates,
        "count": len(dates),
        "skipped": skipped,
        "invalid": invalid,
        "not_in_schedule": not_in,
        "system_count": len(base),
    }


def arrival_summary(rule, year, month, skips=None):
    """从规则 dict 直接算本月到货排程 + 均单（供 preview 接口复用）。

    rule 需含：arrival_mode / arrival_first_dom / arrival_cadence_days /
              arrival_weekdays / arrival_count_override / target_value / target_unit
    target_value 单位约定为「元」，内部转「万」。

    v121 合并（双轨兼容）：已配 order_first_date（报单语义锚点）时，到货次数改由
    【报单排程派生】compute_arrival_dates_from_order，与「智能报单表」预览同源；
    未迁移的老规则回退 arrival_* 月内日算法。返回 source 供前端提示口径来源。

    v364 按月停单：`skips` 是**该 (year, month) 的**手动调整 dict
        {"skip_dates": "2026-10-05,...", "count_override": 15}
      · 传 None / 当月无记录 ⇒ 纯系统推算（这正是「下月自动以系统推算为准」）
      · rule 里若残留旧的永久列 arrival_count_override 一律**忽略** ——
        它跨月生效正是本次要修掉的缺陷；存量兼容迁移在 erp_db 启动期完成。
    """
    order_fd = rule.get("order_first_date") or ""

    def _sched_for(y, m):
        """算 (y, m) 的到货日历 —— 本月与「下月系统推算」共用，避免抄两遍算法。"""
        if order_fd:
            return compute_arrival_dates_from_order(
                order_mode=rule.get("order_mode") or MODE_INTERVAL,
                order_first_date=order_fd,
                order_cadence_days=rule.get("order_cadence_days"),
                order_weekdays=rule.get("order_weekdays", ""),
                order_lead_days=rule.get("order_lead_days", 0),
                year=y,
                month=m,
            )
        return compute_arrivals(
            mode=rule.get("arrival_mode") or MODE_INTERVAL,
            first_dom=rule.get("arrival_first_dom", 1),
            cadence_days=rule.get("arrival_cadence_days", 0),
            weekdays=rule.get("arrival_weekdays", ""),
            year=y,
            month=m,
        )

    if order_fd:
        mode = rule.get("order_mode") or MODE_INTERVAL
        source = "order"
    else:
        mode = rule.get("arrival_mode") or MODE_INTERVAL
        source = "arrival"
    sched = _sched_for(int(year), int(month))
    # v364：下个月的**系统推算**次数 —— 面板要用它把「下月自动回到几次」说清楚。
    #   由后端算、不由前端推：前端另算一份必然与这里漂移（本项目反复栽的毛病）。
    #   取的是「系统推算」而不是「下月实到」—— 下月本来就没有停单记录。
    _ny, _nm = (int(year) + 1, 1) if int(month) == 12 else (int(year), int(month) + 1)
    try:
        next_system_count = _sched_for(_ny, _nm)["count"]
    except Exception:
        next_system_count = None
    # v364：当月手动调整（日期级停单 + 次数级覆盖）。
    # 注意这里**不读** rule["arrival_count_override"]（旧永久列，跨月生效 = 缺陷本体）。
    sk = apply_month_skips(sched, (skips or {}).get("skip_dates"), year, month)
    dates = sk["dates"]
    count = sk["count"]
    ov_raw = (skips or {}).get("count_override")
    ov = None
    try:
        if ov_raw is not None and int(ov_raw) > 0:
            ov = int(ov_raw)
    except (TypeError, ValueError):
        ov = None
    target_wan = (float(rule.get("target_value") or 0)) / 10000.0
    unit = rule.get("target_unit") or "元"
    # 有效次数：该月显式填了次数就用它，否则由日历长度推导（默认口径）。
    po = compute_per_order(target_wan, unit, count, ov)
    return {
        "year": year,
        "month": month,
        "ym": "%04d-%02d" % (int(year), int(month)),
        "mode": mode,
        "source": source,
        # 系统推算（未剔停单）
        "system_dates": [d for d in (sched.get("dates") or []) if d],
        "system_count": sk["system_count"],
        # 本月实际（已剔停单）
        "dates": dates,
        "count": count,
        "skipped": sk["skipped"],
        "skip_invalid": sk["invalid"],
        "skip_not_in_schedule": sk["not_in_schedule"],
        "count_override": ov,
        "count_source": COUNT_FROM_OVERRIDE if ov is not None else COUNT_FROM_CALENDAR,
        # 次数与日历不一致 ⇒ 显式回传，界面据此告警；绝不静默取其中一个
        "count_mismatch": (ov is not None and ov != count),
        # 下月：系统推算次数（面板据此说明「下月自动回到 N 次」）
        "next_ym": "%04d-%02d" % (_ny, _nm),
        "next_system_count": next_system_count,
        "target_wan": round(target_wan, 4),
        "per_order_wan": po["per_order_wan"],
        "effective_count": po["effective_count"],
        "unit": unit,
        "overridden": (ov is not None),
    }


# ==================== v121 智能报单表 · 报单排程（报单语义） ====================
#
# 与上方 arrival_*（到货语义，v118）的分工：
#   arrival_*  回答「货哪天到」 —— 服务于均单 / 冲刺看板
#   order_*    回答「单哪天报」 —— 服务于报单表自动生成
# 用户直接配「我周几报单」，到货日 = 报单日 + order_lead_days 派生，不填第二遍。
#
# 业务公理（2026-09-08 用户确认，改算法前先读）：
#   1. 报单【只能提前、不能延后】—— 过了品牌方报单日即作废，只能等下期
#   2. 提前【最多 1~2 天】—— 提前太久，销量预测准确性非常低
#   3. 节奏各租户不同，必须可配（interval / weekday 双模式）
#
# 时间模型（2026-09-08 用户确认）：
#   T_open     = 报单日 -1 天 @ auto_open_time        （默认 20:00 开放填报）
#   T_close    = 报单日      @ auto_close_time        （默认 10:00 截止）
#   T_supplier = 报单日      @ supplier_deadline_time （默认 12:00 厂家系统下单截止，仅提醒不代下单）


def _parse_d(s):
    """'YYYY-MM-DD' / date -> date；非法返回 None。"""
    if isinstance(s, _date):
        return s
    try:
        y, m, d = [int(x) for x in str(s).strip().split("-")[:3]]
        return _date(y, m, d)
    except Exception:
        return None


def effective_interval(mode, cadence_days, weekdays):
    """等效报单间隔（天）—— 用于挑选主序列（最密节奏的品牌）。

    interval -> cadence_days；weekday -> 7/星期数（周二+周五 = 3.5 天）。
    非法或空返回 999（等效「无限稀疏」，不会被选为主序列）。
    """
    if mode == MODE_WEEKDAY:
        n = len(parse_weekdays(weekdays))
        return round(7.0 / n, 4) if n else 999.0
    try:
        cad = int(cadence_days)
    except (TypeError, ValueError):
        return 999.0
    return float(cad) if cad >= 1 else 999.0


def compute_order_dates(first_date, mode, cadence_days, weekdays, until):
    """生成 [first_date, until] 闭区间内的报单日序列（升序、去重）。

    first_date 必须是【绝对日期】锚点 —— 用月内日会导致每月重置、跨周期推算断裂。
    """
    d0, end = _parse_d(first_date), _parse_d(until)
    if not d0 or not end or d0 > end:
        return []
    if mode == MODE_WEEKDAY:
        wd = set(parse_weekdays(weekdays))
        if not wd:
            return []
        out, d = [], d0
        while d <= end:
            if d.weekday() + 1 in wd:      # 存储 1=周一..7=周日；py weekday 0=周一
                out.append(d)
            d += _td(days=1)
        return out
    try:
        cad = int(cadence_days)
    except (TypeError, ValueError):
        return []
    if cad < 1:
        return []
    out, k = [], 0
    while True:
        d = d0 + _td(days=k * cad)
        if d > end:
            break
        out.append(d)
        k += 1
    return out


def compute_arrival_dates_from_order(order_mode, order_first_date, order_cadence_days,
                                     order_weekdays, order_lead_days, year, month):
    """由【报单排程】派生某自然月的到货日 —— v121 合并后均单的唯一数据源。

    到货日 = 报单日 + order_lead_days。报单日以 order_first_date（绝对日期）为锚点，
    **跨月连续累加**；而 arrival_* 用「月内日」锚点、每月重置（跨月间隔会畸变）。
    统一到本函数后，「均单」与「智能报单表预览」同源，不会再算成两个结果。

    Returns:
        {"dates": ["YYYY-MM-DD", ...], "count": int}
    """
    try:
        ndays = _calendar.monthrange(int(year), int(month))[1]
        lead = int(order_lead_days or 0)
    except (TypeError, ValueError):
        return {"dates": [], "count": 0}
    if lead < 0:
        lead = 0
    m_start = _date(int(year), int(month), 1)
    m_end = _date(int(year), int(month), ndays)
    # 报单日上界取月末即可：到货日 = 报单日 + lead，落在当月的到货日其报单日必 <= 月末
    orders = compute_order_dates(order_first_date, order_mode,
                                 order_cadence_days, order_weekdays, m_end)
    if not orders:
        return {"dates": [], "count": 0}
    seen, dates = set(), []
    for od in orders:
        ad = od + _td(days=lead)
        if m_start <= ad <= m_end:
            s = ad.isoformat()
            if s not in seen:
                seen.add(s)
                dates.append(s)
    dates.sort()
    return {"dates": dates, "count": len(dates)}


def match_brands_to_periods(main_dates, brands):
    """把各品牌的报单日（= 品牌方截止日）归入主序列报单日 —— 提前窗口匹配。

    窗口 [C - E, C]（E = 该品牌可提前天数）；命中多个时取【最大】的，
    即提前量最少 → 数据最新最准。落在 C 之后的一律不归（延后即作废）。

    Returns:
        (per_period, missed)
        per_period 与 main_dates 一一对应：[{"order_date": date, "brands": [{"name","early_days"}]}]
        missed: [{"name", "cutoff"}] —— 窗口内无可用报单日，本期报不了
    """
    per_period = [{"order_date": d, "brands": []} for d in main_dates]
    missed = []
    for b in brands or []:
        name = b.get("name") or ""
        try:
            e = int(b.get("max_early", 0))
        except (TypeError, ValueError):
            e = 0
        e = max(0, min(e, MAX_EARLY_LIMIT))
        for c in (b.get("cutoffs") or []):
            lo = c - _td(days=e)
            hit_idx = -1
            for i, d in enumerate(main_dates):
                if lo <= d <= c:
                    hit_idx = i        # 升序遍历，最后命中的即 max(D_k) → 提前最少
            if hit_idx < 0:
                missed.append({"name": name, "cutoff": c})
            else:
                per_period[hit_idx]["brands"].append(
                    {"name": name, "early_days": (c - main_dates[hit_idx]).days}
                )
    return per_period, missed


# ===================== v365 停单 ⇒ 该期次不再自动新建 =====================
#
# 业务公理（用户 2026-10-02 确认，改算法前先读）：
#   用户在「到货节奏」里把某天点成「不到货」（= `rebate_arrival_skips.skip_dates`），
#   除了少一次到货之外，**那一天对应的报单期次也不该再被自动建出来** ——
#   因为那批货根本不来，建出期次 = 让业务员白报一轮单。
#
# 🔴 到货日 ↔ 期次的映射是 **1:1 的等值关系**，不是"同月"关系（这是最容易搞错的一条）：
#      期次.arrival_date == 停单日
#   而 `arrival_date = 报单日 + 基准品牌 order_lead_days` ⇒
#      停单 10-05 ⇒ 对应期次的**报单窗口在 9 月底**（报单日 10-01、开放 9/30）。
#   生产实证（tenant_1，2026-10-02 快照）：
#      期次#22「2026-10-01 报单期次」order_start=09-30 order_end=10-01 arrival_date=10-05
#   ⇒ 所以**判定绝不能按"期次所在月"去匹配停单记录**，只能拿 arrival_date 做等值比较。
#   （"只保留到本月"那条公理在这里自动成立：每条停单记录自带 ym = 该到货日所属月，
#     而每个到货日只出现一次 ⇒ 不需要任何月份运算。）
#
# 🔴 判定必须在**本函数内**完成（预览与调度器同源）：
#   若放到调度器的循环里，就会出现「预览说会建、实际不建」—— 正是本项目反复栽的
#   「预览与现实不符」。故唯一实现 = _apply_period_exclusions，全部调用方共享。

def _norm_skips_by_rule(skips_by_rule):
    """归一化「停单日」入参 → {rule_id(int): set(ISO 日期)}。

    接受 {rule_id: [日期…] | "a,b"}；键也接受字符串数字。无法解析的项直接丢弃
    （调用方是服务端，出脏数据的唯一可能是表结构被改坏 —— 这里不值得因此 500）。
    """
    out = {}
    for k, v in (skips_by_rule or {}).items():
        try:
            rid = int(k)
        except (TypeError, ValueError):
            continue
        if rid <= 0:
            continue
        if isinstance(v, (list, tuple, set)):
            items = [str(x) for x in v]
        else:
            items = str(v or "").split(",")
        ds = set()
        for it in items:
            it = (it or "").strip()
            if it and _parse_d(it):
                ds.add(_parse_d(it).isoformat())
        if ds:
            out[rid] = ds
    return out


def _apply_period_exclusions(detail, skip_map):
    """判定一期里「哪些品牌的该批货被停了」→ 排除结论。

    detail: [{"name","rule_id","early_days","arrival_date"}]
    skip_map: {rule_id: set(停单日)}

    Returns: {"excluded", "exclude_reason", "exclude_hit", "exclude_partial"}
      · hit     = 该品牌这一期的到货日**被停**的（{name, arrival_date}）
      · partial = 该品牌这一期**照常到货**的
    🔴🔴 v368（老板拍板，推翻 v365 的保守侧）：**只要有任意一个品牌**在这一批里
       标记了「那天不到货」，这一期就**整期不建**（`excluded = bool(hit)`）。
       —— v365 原本取「全停才排除」（`hit and not partial`），理由是代价不对称
          （漏建一整期 = 报不了单要手工补救；多建一期 = 用户手动关掉即可）。
          **老板明确要反过来**：多建出来的那一期才是真的麻烦 —— 业务员会照着它
          去报一轮单，货不来，白报；而「少建一期」现在有 v368 的**一键作废**与
          「手动建表不受影响」兜底（真需要时 30 秒就补回来）。
       ⇒ `exclude_partial`（那天照常到货的品牌）**不再影响结论**，只用于界面
          如实交代「哪些品牌其实有货、但跟着这一期一起不建了」——
          🔴 不能因为改了判据就不说：否则用户会以为"另一个品牌也不到货"，
          那是**界面与事实相反**，正是 v365 抓到的那类病。
    """
    hit, partial = [], []
    for b in (detail or []):
        try:
            rid = int(b.get("rule_id") or 0)
        except (TypeError, ValueError):
            rid = 0
        arr = str(b.get("arrival_date") or "")
        if rid and arr and arr in (skip_map.get(rid) or ()):
            hit.append({"name": b.get("name") or "", "rule_id": rid, "arrival_date": arr})
        else:
            partial.append({"name": b.get("name") or "", "rule_id": rid, "arrival_date": arr})
    excluded = bool(hit)
    reason = ""
    if excluded:
        _names = "、".join(sorted({h["name"] for h in hit}))
        _dates = "、".join(sorted({h["arrival_date"] for h in hit}))
        reason = ("这期有品牌在到货日 %s 标记「不到货」（%s）⇒ 不再自动新建期次"
                  % (_dates, _names))
        if partial:
            reason += ("；「%s」那天其实仍有货到，但只要有一个品牌不到货，这一期就整期不建"
                       % "、".join(sorted({p["name"] for p in partial})))
    return {"excluded": excluded, "exclude_reason": reason,
            "exclude_hit": hit, "exclude_partial": partial}


def build_period_plan(rules, horizon_days=90, today=None, open_time="20:00",
                      close_time="10:00", supplier_time="12:00", skips_by_rule=None):
    """编排未来 horizon_days 天的报单表计划 —— 预览与后续调度共用的唯一入口。

    rules: [{"name", "order_mode", "order_cadence_days", "order_weekdays",
             "order_first_date", "order_lead_days", "order_max_early_days"}, ...]

    skips_by_rule（v365，可选）: {rule_id: [停单日…]} —— 各品牌规则**已标记「不到货」**
        的到货日。命中某一期的 arrival_date ⇒ 该期标 `excluded`（= 不再自动新建）。
        **不传 = 无任何排除**（老调用方行为零变化）。
        🔴 v368：命中判定改成「**任一**品牌停 ⇒ 整期不建」（原为「全停才排除」）。
        🔴 本函数**只服务自动建表**。手动建表（`POST /api/forecast/periods`）刻意
           **不读**这份停单数据 —— 老板拍板：停单管的是"系统别替我建"，
           不是"我不许建"；真要手动补一期，随时能建。

    Returns: {"main_brand", "main_interval", "periods", "missed", "warnings",
              "excluded_count"}
        periods[i] = {"seq", "order_date", "open_date", "close_date", "arrival_date",
                      "open_at", "close_at", "supplier_deadline_at",
                      "brands": [name],
                      "brand_detail": [{"name","rule_id","early_days","arrival_date"}],
                      "excluded": bool, "exclude_reason": str,
                      "exclude_hit": [{"name","rule_id","arrival_date"}],
                      "exclude_partial": [...]}
        🔴 被排除的期次**仍留在 periods 里**（带 excluded=True），不静默消失 ——
           否则用户只会看到「期次怎么少了一期」，无从知晓原因。
        日期一律 ISO 字符串，便于接口直接序列化。
    """
    today = _parse_d(today) or _date.today()
    until = today + _td(days=int(horizon_days or 90))
    warnings = []
    skip_map = _norm_skips_by_rule(skips_by_rule)      # v365

    usable = []
    for r in rules or []:
        fd = _parse_d(r.get("order_first_date"))
        mode = r.get("order_mode") or MODE_INTERVAL
        iv = effective_interval(mode, r.get("order_cadence_days"), r.get("order_weekdays"))
        if not fd or iv >= 999:
            continue
        usable.append((iv, r, fd))
    if not usable:
        return {"main_brand": "", "main_interval": 0, "periods": [], "missed": [],
                "excluded_count": 0,          # 契约统一：调用方不必区分"有没有排程"
                "warnings": ["没有任何品牌配置了有效的报单排程（需填「首次报单日」与周期/星期）"]}

    usable.sort(key=lambda x: x[0])
    main_iv, main_rule, main_fd = usable[0]
    main_name = main_rule.get("name") or ""
    try:
        main_lead = int(main_rule.get("order_lead_days") or 0)
    except (TypeError, ValueError):
        main_lead = 0

    main_dates = compute_order_dates(
        main_fd, main_rule.get("order_mode") or MODE_INTERVAL,
        main_rule.get("order_cadence_days"), main_rule.get("order_weekdays"), until)

    # 不追溯过去：只编排今天(含)之后的报单日。过去的既无法补建，也不该计入漏报统计
    # —— 否则「首次报单日填在今天之后」会把今天之前的截止日全算成漏报，误导用户。
    main_dates = [d for d in main_dates if d >= today]
    if not main_dates:
        return {"main_brand": main_name, "main_interval": main_iv, "periods": [],
                "missed": [], "excluded_count": 0,
                "warnings": [f"首次报单日 {main_fd.isoformat()} 起、未来 {horizon_days} 天内没有可编排的报单日"]}

    # 零漏报充分条件：cadence_main <= min(E) + 1（窗口长 E+1 天）。
    # 只统计【非主序列】品牌 —— 主序列自身的报单日就是它的截止日，early 恒为 0，
    # 把它算进 min(E) 会误报（实测蒙牛 E=0 时必然触发）。
    e_list = []
    for iv, r, fd in usable:
        if (r.get("name") or "") == main_name:
            continue
        try:
            e_list.append(max(0, min(int(r.get("order_max_early_days") or 0), MAX_EARLY_LIMIT)))
        except (TypeError, ValueError):
            e_list.append(0)
    min_e = min(e_list) if e_list else 0
    if e_list and main_iv > min_e + 1:
        warnings.append(
            f"主序列间隔 {main_iv:g} 天 > 最小可提前 {min_e} 天 + 1，"
            f"必有品牌错过报单日。请把主品牌周期调到 ≤ {min_e + 1} 天，或把可提前天数放宽（上限 {MAX_EARLY_LIMIT}）。")

    brand_schedules = []
    for iv, r, fd in usable:
        cutoffs = compute_order_dates(
            fd, r.get("order_mode") or MODE_INTERVAL,
            r.get("order_cadence_days"), r.get("order_weekdays"), until)
        cutoffs = [d for d in cutoffs if d >= today]      # 同上：不追溯过去
        try:
            lead = int(r.get("order_lead_days") or 0)
        except (TypeError, ValueError):
            lead = 0
        try:
            e = max(0, min(int(r.get("order_max_early_days") or 0), MAX_EARLY_LIMIT))
        except (TypeError, ValueError):
            e = 0
        brand_schedules.append({"name": r.get("name") or "", "cutoffs": cutoffs,
                                "max_early": e, "lead_days": lead,
                                "rule_id": int(r.get("id") or 0)})    # v365：停单要按规则定位

    per_period, missed = match_brands_to_periods(main_dates, brand_schedules)
    lead_by_brand = {b["name"]: b["lead_days"] for b in brand_schedules}
    rid_by_brand = {b["name"]: b["rule_id"] for b in brand_schedules}      # v365

    periods = []
    for i, p in enumerate(per_period):
        od = p["order_date"]
        detail = []
        for b in p["brands"]:
            detail.append({
                "name": b["name"],
                "rule_id": rid_by_brand.get(b["name"], 0),                 # v365
                "early_days": b["early_days"],
                "arrival_date": (od + _td(days=lead_by_brand.get(b["name"], 0))).isoformat(),
            })
        detail.sort(key=lambda x: (-x["early_days"], x["name"]))
        # v365：这一批有没有被「不到货」标记打中 ⇒ 该期次还要不要自动新建
        _ex = _apply_period_exclusions(detail, skip_map)
        periods.append({
            "seq": i + 1,
            "order_date": od.isoformat(),
            "open_date": (od - _td(days=1)).isoformat(),
            "close_date": od.isoformat(),
            "arrival_date": (od + _td(days=main_lead)).isoformat(),
            "open_at": f"{(od - _td(days=1)).isoformat()} {open_time}",
            "close_at": f"{od.isoformat()} {close_time}",
            "supplier_deadline_at": f"{od.isoformat()} {supplier_time}",
            "brands": [x["name"] for x in detail],
            "brand_detail": detail,
            "excluded": _ex["excluded"],
            "exclude_reason": _ex["exclude_reason"],
            "exclude_hit": _ex["exclude_hit"],
            "exclude_partial": _ex["exclude_partial"],
        })

    return {
        "main_brand": main_name,
        "main_interval": main_iv,
        "periods": periods,
        # v365：被「不到货」排除的期次数 —— 界面据此说明「本期不再自动新建 N 期」，
        #   绝不能静默少几期（用户会以为系统坏了）。
        "excluded_count": len([x for x in periods if x.get("excluded")]),
        "missed": [{"name": m["name"], "cutoff": m["cutoff"].isoformat()} for m in missed],
        "warnings": warnings,
    }


def suggest_first_date(rules, horizon_days=90, today=None, max_phase=7):
    """相位寻优 —— 首次报单日的「相位」直接决定命中率，不能让用户随便填。

    实测：蒙牛 cadence=2、简爱周二/周五，首次报单日 9/1(周二) 零漏报；
    9/2(周三) 漏 1 次。故保存时遍历相位取漏报最少者。

    Returns: {"suggested": "YYYY-MM-DD"|"", "missed": int,
              "current": "YYYY-MM-DD"|"", "current_missed": int, "better": bool}
    """
    today = _parse_d(today) or _date.today()
    usable = []
    for r in rules or []:
        fd = _parse_d(r.get("order_first_date"))
        if not fd:
            continue
        iv = effective_interval(r.get("order_mode") or MODE_INTERVAL,
                                r.get("order_cadence_days"), r.get("order_weekdays"))
        if iv < 999:
            usable.append((iv, r, fd))
    if not usable:
        return {"suggested": "", "missed": 0, "current": "", "current_missed": 0, "better": False}
    usable.sort(key=lambda x: x[0])
    _, main_rule, main_fd = usable[0]

    def _miss_count(base_fd):
        trial = []
        for r in rules or []:
            rr = dict(r)
            if (r.get("name") or "") == (main_rule.get("name") or ""):
                rr["order_first_date"] = base_fd.isoformat()
            trial.append(rr)
        return len(build_period_plan(trial, horizon_days=horizon_days, today=today).get("missed") or [])

    cur_miss = _miss_count(main_fd)
    best_fd, best_miss = main_fd, cur_miss
    # 双向遍历相位：只往后找救不了「截止日落在序列起点之前」的漏报（实测 9/2 起的序列
    # 永远命中不了 9/1 的简爱截止日，必须往前挪到 9/1 才零漏报）。
    for off in list(range(1, int(max_phase or 7))) + list(range(-1, -int(max_phase or 7), -1)):
        cand = main_fd + _td(days=off)
        n = _miss_count(cand)
        if n < best_miss:
            best_fd, best_miss = cand, n
    return {
        "suggested": best_fd.isoformat(),
        "missed": best_miss,
        "current": main_fd.isoformat(),
        "current_missed": cur_miss,
        "better": best_miss < cur_miss,
    }
