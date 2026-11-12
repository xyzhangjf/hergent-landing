"""Contact CRUD queries with PII encryption (P1-3)."""
from datetime import date, datetime
from db.connection import get_db
from crypto_utils import encrypt_contact_dict, decrypt_contact_dict, SENSITIVE_FIELDS
from db.queries.entity_logs import log_entity_changes

try:
    from pypinyin import lazy_pinyin, Style
    def _gen_pinyin(text):
        try:
            return ' '.join(lazy_pinyin(text, style=Style.NORMAL)), ''.join(lazy_pinyin(text, style=Style.FIRST_LETTER))
        except Exception:
            return '', ''
except ImportError:
    def _gen_pinyin(text):
        return '', ''


# v316：`contacts.type` 的**唯一值域与归一化规则**（放这里 = 唯一实现）。
#
# 为什么必须只有一份：这条规则原先被抄了两处 —— 端点 `routers/data.py::create_contact`
# 不判（请求体原样展开，传什么写什么），导入管线 `import_router.py` 里另写一段 if/elif。
# 后果：导入时类型填「员工」，既不匹配「客户」也不匹配「供应商」⇒ 原值 `employee` 直接落库
# ⇒ 在客户档案里造出一条**列表看不见的伪客户**（客户列表按 `type IN ('customer','both')` 过滤）
# ⇒ 用户看到的是「导入成功 1 条，但档案里找不到」= 又一个静默失效。
#
# 值域只放三类：`contacts` 表里混着的 employee(14) / department(4) 是历史遗留，
# 客户档案的**任何建号口**都不该再产生它们。
CTYPE_ALIASES = {
    'customer': 'customer', '客户': 'customer', 'cust': 'customer',
    'supplier': 'supplier', '供应商': 'supplier',
    'both': 'both', '客户+供应商': 'both', '客户和供应商': 'both',
}


def normalize_ctype(raw, default='customer'):
    """把用户 / 旧系统给的「类型」归一化成 `contact_create` 认的三个值。

    无法识别 ⇒ 返回 `default`（默认 `'customer'`）。
    🔴 **归一化优先于硬拒**：旧前端 `onboarding.js` 传的是**中文**「客户/供应商」
       （批量导入解析出来的值就是中文），硬拒会把本来能用的调用方打死。
       需要"硬拒"的调用方（如建号端点）自己判 `None`：
       传 `default=None` 即可拿到 `None` 而不是兜底值。
    """
    s = str(raw or '').strip()
    if not s:
        return default
    hit = CTYPE_ALIASES.get(s) or CTYPE_ALIASES.get(s.lower())
    return hit if hit else default


def contact_create(name, contact_type='customer', _user=None, **kw):
    allowed = ['phone','phone2','address','region','settlement_method','credit_days','employee_id',
               'price_level','credit_limit','industry','source','wechat','assigned_salesperson',
               'tax_id','tags','birthday','contact_person','email','note',
               # v107.15: 舟谱对标新增客户字段 — 列名以 tenant 库既有舟谱列为准
               'mnemonic','sales_region','remark1','remark2','level','cooperation_depth',
               'assigned_route','dedicated_employee_id','service_employee_id','delivery_route',
               'floor','default_warehouse_id','spec','enterprise_reg_no','food_license_no',
               'business_no','license_name','store_area','business_format','store_equipment',
               'employee_count','pos_usage','refrigerator_count','images',
               # v107.19: 供应商档案字段(批次码/银行户名/自动核销)
               'supplier_batch_code','bank_account_name','auto_writeoff',
               # v387（2026-10-06）：补齐「编辑写得进、新建写不进」的**卖家侧 4 列** —— 与 v316 同族。
               #   症状（用户看到的）：新建供应商时填了「开户行 / 银行账号 / 供应商类别 /
               #   营业执照号」→ 保存成功、零报错 → 打开一看是空的。
               #   原因就在这三行：`contact_update` 的 allowed 里**本来就有**这 4 列（见下方
               #   `contact_update` 的 'bank_name','bank_account','supplier_category','business_license'），
               #   而 `contact_create` 没有 ⇒ 新建时被 `{k: kw[k] for k in allowed if k in kw}` 静默丢掉。
               #   🔴 不是"顺手补全"：批次 1.2 要新建「供应商档案」页签，而这 4 列正是那一页存在的理由
               #      （生产 tenant_1 实测：38 个供应商里 `bank_name`/`bank_account` 各只有 3 家有值、
               #      `supplier_category` 2 家、`business_license` **0 家**）——
               #      新页建起来却补不上这四个值，等于白建。
               'bank_name','bank_account','supplier_category','business_license',
               # v316：补齐「编辑写得进、新建写不进」的 4 列（老板姓名/老板电话/业态/编码）。
               #   症状（用户会看到的）：新建客户时填了这三个格 → 保存成功 → 打开一看是空的
               #   → 再点一次编辑、重填一遍、再保存 → 这次进去了。
               #   原因就在这三行：`contact_update` 的白名单里**本来就有**它们，
               #   而 `contact_create` 没有 ⇒ 新建时被 `{k: kw[k] for k in allowed if k in kw}`
               #   静默丢掉（不报错、不告警）。生产数据可反推：`boss_name` 92% 有值，
               #   而导入走的是 contact_create ⇒ 只可能来自编辑路径。
               #   🔴 这是「填了不生效、零报错」的标准形态 ⇒ 见 v316 交付说明。
               'boss_name','boss_phone','channel','code',
               # v856（2026-11-12）T15 证照到期预警：证照类型 + 到期日。
               #   症状同 v316/v387：只加前端输入、这里不放行 ⇒ 新建时被
               #   `{k: kw[k] for k in allowed if k in kw}` 静默丢掉（保存成功、打开为空）。
               'license_type','license_expiry']
    fields = {'name':name,'type':normalize_ctype(contact_type)}
    for k in allowed:
        if k in kw: fields[k]=kw[k]
    # Encrypt PII fields before writing
    fields = encrypt_contact_dict(fields)
    with get_db() as db:
        cols = ','.join(fields.keys()); phs = ','.join('?'*len(fields))
        cur = db.execute(f"INSERT INTO contacts ({cols}) VALUES ({phs})",tuple(fields.values()))
        db.commit()
        cid = cur.lastrowid
    # v107.42: 创建记录写修改日志（entity_type='contact'，客户/供应商共用）
    try:
        log_entity_changes('contact', cid, _user or '', [('name', '', name)], 'create')
    except Exception:
        pass  # 日志失败不影响主流程
    return cid

def _contact_where(keyword='', contact_type='', include_inactive=False, channel=''):
    """列表与计数**共用**的过滤条件（v316：唯一实现）。

    为什么必须抽出来：分页列表要同时给出「本页行」与「共 N 条」，
    若两处各写一份 where，**症状是「共 N 条」与真能翻到的行数对不上** ——
    静默、无报错，只有用户翻到最后一页才发现少了几百条。

    ⚠️ 新增过滤维度（v316 的 `channel`）**只能加在这里** —— 加到任一处，
       就会出现「筛完只剩 3 行、却显示共 758 条」这种自相矛盾的界面。
    """
    where = [] if include_inactive else ["c.is_active=1"]
    params = []
    # Search: try both plaintext name match and encrypted phone prefix
    if keyword:
        where.append("(c.name LIKE ? OR c.phone LIKE ? OR c.phone2 LIKE ? OR c.code LIKE ? OR c.mnemonic LIKE ?)")
        k = f"%{keyword}%"
        params.extend([k, k, k, k, k])
    if contact_type: where.append("c.type IN (?,'both')"); params.append(contact_type)
    # v316：按「业态」筛（列表页的下拉）。`contacts.channel` 在生产里装的就是**业态**
    #   （20店/零食系统/便利店/校园…，697/758 有值），不是「渠道与价格」模块那个渠道。
    if channel: where.append("c.channel=?"); params.append(channel)
    w = " WHERE "+" AND ".join(where) if where else ""
    return w, params


def contact_count(keyword='', contact_type='', include_inactive=False, channel=''):
    """v316：列表页「共 N 条」的真数 —— 从 DB 直接 COUNT。

    旧实现（`routers/data.py` 里写 `total = len(items)`）的真实缺陷：
    `contact_list` 未接 limit 时默认只查 200 行 ⇒ 758 条客户里
    **只能翻到 200 条、且页面显示「共 200 条」**（两个数字一起错、还互相自洽 ⇒ 极难发现）。
    """
    w, params = _contact_where(keyword, contact_type, include_inactive, channel)
    with get_db() as db:
        return db.execute(f"SELECT COUNT(*) FROM contacts c{w}", params).fetchone()[0]


def contact_options(contact_type='customer', limit=50):
    """客户表单的「已有值补全」清单（v316）：区域 / 业态 / 业务员 / 结算方式。

    为什么需要它（不是锦上添花）：
      `contacts.channel` 在生产里被用户填进了 **12 种业态**（20店 / 零食系统 / 便利店 /
      校园 / 特通 / 同业 / 现代渠道 …），而旧前端的下拉是**固定 6 项**
      （KA / 流通 / 特通 / 校园 / 餐饮 / 电商）—— 生产数据证明没人用那 6 项
      （数据是导入进来的、绕过了下拉）。所以两种做法都不能要：
        · 继续给固定 6 项 ⇒ 把用户已用开的 12 个值硬塞回 6 个格子；
        · 纯自由文本     ⇒ 会造出「20店」/「20 店」这种**同义不同字**的重复值，
                            而档案匹配（预报 / 对账 / 价格方案）全都是**按名字匹配**的
                            ⇒ 从此开始静默漂移。
      正解 = 自由文本 + 已有值补全，清单**从库里现取**（这一处实现，见 v316）。
    """
    # 只放**非加密**的枚举类字段（是否 PII 以 crypto_utils.SENSITIVE_FIELDS 为准：
    # region/channel/assigned_salesperson/settlement_method/delivery_route 都不在其中 ⇒ 可直读直出）。
    # v386（2026-10-06）：补 `delivery_route`（配送线路）—— 客户档案要加这个输入框，
    #   而它与 region/channel 同性质（**自由文本 + 已有值补全**），必须走同一条补全通道；
    #   否则用户会把「城东线」「城东线路」填成两种值，而档案匹配是按名字匹配的
    #   （见本函数上方 v316 的长注释：渠道那 12 种业态就是这么被固定 6 项逼出来的）。
    # v387（2026-10-06）：补 `supplier_category`（供应商类别 / 品类）—— 理由与上面**逐字相同**：
    #   供应商档案页要加这个输入框，它同样是「自由文本 + 已有值补全」。
    #   ⚠️ 不要顺手把 `bank_name` / `bank_account` 也塞进来：
    #      `bank_account` 在 `crypto_utils.SENSITIVE_FIELDS` 里（加密列）⇒ 本函数是
    #      "直读直出"通道，塞进来就是把密文/明文混着往外吐；
    #      `bank_name` 虽未加密，但生产 38 个供应商里只有 3 家有值 ⇒ 补全清单给不出东西。
    safe = ('region', 'channel', 'assigned_salesperson', 'settlement_method', 'delivery_route',
            'supplier_category')
    where = ["is_active=1"]
    params = []
    if contact_type:
        where.append("type IN (?,'both')")
        params.append(contact_type)
    w = " AND ".join(where)
    out = {}
    with get_db() as db:
        for c in safe:
            # 列名取自上面的白名单常量（不是外部入参）⇒ 无注入面。
            rows = db.execute(
                f"SELECT TRIM({c}) AS v, COUNT(*) AS n FROM contacts WHERE {w} "
                f"AND {c} IS NOT NULL AND TRIM({c})<>'' "
                f"GROUP BY TRIM({c}) ORDER BY n DESC, v ASC LIMIT ?",
                params + [limit]).fetchall()
            out[c] = [dict(r)["v"] for r in rows]
    return out


def contact_list(keyword='', contact_type='', include_inactive=False, limit=200, offset=0, channel=''):
    with get_db() as db:
        w, params = _contact_where(keyword, contact_type, include_inactive, channel)
        # v316d: 默认排序 = 「有应收的排前，组内有最近下单的按最近下单倒序」。
        #   旧行为 = `ORDER BY c.id DESC`（最新建档的排最前）⇒ 首屏恰好全是刚建档、
        #   既没下过单也没欠款的新客户，看起来像「应收余额整列是 —」。
        #   🔴 只改默认，不加 sort 参数、不动 8 个调用方（老板拍板口径）。
        #   🔴 优先级条件**限定在客户侧**（c.type IN ('customer','both')）—— 实测发现库里
        #   有一个【纯供应商】(id=2919) 挂着一条 type='ar' 未付 ¥3144（既有数据异常，
        #   非本次改动引入）。不限定就会让它跳进采购 / 入库 / 返利的「选供应商」下拉第一位。
        #   供应商都不进 sale_orders（38/38 的 last_order 为空）⇒ 前两键全部并列
        #   ⇒ 退化为 c.id DESC，与旧行为逐行一致 = 选供应商场景零影响。
        #   🔴 tie-breaker `c.id DESC` 必须有：同键行的相对次序不定 ⇒ 翻页会重复/漏行。
        #   0.005 阈值用于吸收浮点残差（金额单位元，半分钱以下不算欠款）。
        sql = f"""SELECT c.*,
            COALESCE((SELECT MAX(order_date) FROM sale_orders WHERE customer_id=c.id),'') as last_order,
            COALESCE((SELECT SUM(amount-paid_amount) FROM receivables WHERE contact_id=c.id AND type='ar' AND status!='paid'),0) as ar_balance,
            COALESCE((SELECT COUNT(*) FROM visit_logs WHERE contact_id=c.id),0) as visit_count,
            COALESCE((SELECT MAX(created_at) FROM visit_logs WHERE contact_id=c.id),'') as last_visit
            FROM contacts c{w}
            ORDER BY (CASE WHEN c.type IN ('customer','both') AND ar_balance > 0.005 THEN 0 ELSE 1 END),
                     last_order DESC, c.id DESC
            LIMIT ? OFFSET ?"""
        rows = [dict(r) for r in db.execute(sql, params + [limit, offset]).fetchall()]
        # Decrypt PII fields before returning
        return [decrypt_contact_dict(r) for r in rows]

def contact_get(cid):
    with get_db() as db:
        r = db.execute("SELECT * FROM contacts WHERE id=?",(cid,)).fetchone()
        if not r: return None
        d = decrypt_contact_dict(dict(r))
        d['receivable'] = dict(db.execute("SELECT COALESCE(SUM(amount-paid_amount),0) as balance, COUNT(*) as count FROM receivables WHERE contact_id=? AND type='ar' AND status!='paid'",(cid,)).fetchone())
        d['payable'] = dict(db.execute("SELECT COALESCE(SUM(amount-paid_amount),0) as balance FROM receivables WHERE contact_id=? AND type='ap' AND status!='paid'",(cid,)).fetchone())
        return d

def contact_update(cid, _user=None, **kw):
    """Full-field update of an existing contact. PII is re-encrypted and the FTS
    pinyin columns are refreshed when the name changes (the AFTER UPDATE trigger
    then reindexes contacts_fts automatically)."""
    allowed = ['name','phone','phone2','address','region','settlement_method','credit_days',
               'price_level','credit_limit','industry','source','wechat','assigned_salesperson',
               'tax_id','tags','birthday','contact_person','email','note','code','boss_name',
               'boss_phone','channel','store_status','bank_name','bank_account',
               'supplier_category','business_license',
               # v107.15: 舟谱对标新增客户字段 — 列名以 tenant 库既有舟谱列为准
               'mnemonic','sales_region','remark1','remark2','level','cooperation_depth',
               'assigned_route','dedicated_employee_id','service_employee_id','delivery_route',
               'floor','default_warehouse_id','spec','enterprise_reg_no','food_license_no',
               'business_no','license_name','store_area','business_format','store_equipment',
               'employee_count','pos_usage','refrigerator_count','images',
               # v107.19: 供应商档案字段(批次码/银行户名/自动核销)
               'supplier_batch_code','bank_account_name','auto_writeoff',
               # v856（2026-11-12）T15 证照类型 + 到期日（与 contact_create 同步放行）
               'license_type','license_expiry']
    fields = {k: kw[k] for k in allowed if k in kw}
    if not fields:
        return
    # v107.42: 修改日志 diff（用加密前的明文比较，排除 SENSITIVE_FIELDS 敏感字段防日志泄密）
    try:
        old_row = None
        with get_db() as db:
            old_row = db.execute("SELECT * FROM contacts WHERE id=?", (cid,)).fetchone()
        if old_row is not None:
            changes = []
            for k in fields:
                if k in SENSITIVE_FIELDS:
                    continue  # PII 加密字段不入日志
                ov, nv = old_row[k], kw[k]
                if isinstance(nv, bool):
                    nv = 1 if nv else 0
                ov_empty = ov in (None, '')
                nv_empty = nv in (None, '')
                if ov_empty and nv_empty:
                    continue
                if ov != nv:
                    changes.append((k, ov, nv))
            if changes:
                log_entity_changes('contact', cid, _user or '', changes, 'update')
    except Exception:
        pass  # 日志失败不影响主流程
    # Refresh pinyin when the name changes so the FTS index stays accurate
    if 'name' in fields:
        full, first = _gen_pinyin(fields['name'])
        fields['pinyin'] = full
        fields['pinyin_first'] = first
    # Encrypt PII fields before writing
    fields = encrypt_contact_dict(fields)
    set_clause = ', '.join(f"{k}=?" for k in fields) + ", updated_at=datetime('now','localtime')"
    with get_db() as db:
        db.execute(f"UPDATE contacts SET {set_clause} WHERE id=?", list(fields.values()) + [cid])
        db.commit()


def license_expiring(days=30, contact_type=''):
    """v856（2026-11-12）T15：列出「已过期 / N 天内到期」的证照。

    数据源 = `contacts.license_expiry`（'YYYY-MM-DD' 文本；空串 / NULL 一律跳过）。
    只统计客户与供应商（`type IN ('customer','supplier','both')`），按到期日升序返回。

    🔴 空到期日必须跳过：历史上 86 列里没有任何到期日字段，全库都将是空串；
       若把空串当 ''<今日 处理，会把 740 家全算成「已过期」⇒ 预警页直接失真。
    🔴 name/phone 等 PII 走 `decrypt_contact_dict` 解密后再出（与 contact_list 同路），
       新增的 license_type/license_expiry 是明文列，解密函数对其幂等。
    """
    try:
        days = int(days)
    except (TypeError, ValueError):
        days = 30
    days = max(0, min(days, 3650))
    where = ["is_active=1", "license_expiry IS NOT NULL", "TRIM(license_expiry)<>''"]
    params = []
    if contact_type:
        where.append("type IN (?, 'both')")
        params.append(contact_type)
    else:
        where.append("type IN ('customer','supplier','both')")
    w = " AND ".join(where)
    out = []
    with get_db() as db:
        rows = db.execute(
            f"SELECT id, name, type, license_type, license_expiry FROM contacts WHERE {w}",
            params).fetchall()
        today = date.today()
        for r in rows:
            d = decrypt_contact_dict(dict(r))
            raw = str(d.get('license_expiry') or '').strip()[:10]
            try:
                exp = datetime.strptime(raw, '%Y-%m-%d').date()
            except (ValueError, TypeError):
                continue  # 非法日期（如 '2026/1/5' 或脏值）跳过，不猜
            left = (exp - today).days
            if left <= days:
                d['days_left'] = left
                d['expired'] = left < 0
                out.append(d)
    out.sort(key=lambda x: x['license_expiry'])
    return out
