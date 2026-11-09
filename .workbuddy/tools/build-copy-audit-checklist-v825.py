#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成「界面冗余文案排查清单 v825」HTML + CSV。

只读：不修改任何产品源码。数据源
  ① 既有 ui-devtext-leak-audit.py 的 FULL 输出（🔴 违规段 / 🟡 提示段，Web 端）
  ② 本轮两端只读人工排查（小程序端、预览板、Web 展示态/编辑态重复解释、边界项）
行号一律**重新回源码实测**，不直接采信上游报告的行号；查不到标「待核」。
输出 artifacts/界面冗余文案排查清单-2026-11-09.html / .csv
"""
import csv
import html
import re
from pathlib import Path

ROOT = Path('/Users/zhangjunfeng/Documents/laozhangai-product')
V2 = ROOT / 'hergent-cn-v2'
MP_REL = 'forecast-order-miniprogram-20260812T023419087Z/miniprogram'
ART = ROOT / 'artifacts'
LOG = ART / '界面文案审计原始日志-2026-11-09.txt'
OUT_HTML = ART / '界面冗余文案排查清单-2026-11-09.html'
OUT_CSV = ART / '界面冗余文案排查清单-2026-11-09.csv'

FIELDS = ['序号', '分组', '端', '页面或模块', '触发场景与位置', '现有文案',
          '冗余理由', '建议处理方式', '影响范围', '待确认项']

IMPACT_WEB = '仅该文案（模板/常量）；数据与逻辑不动；改动需重新构建 Web 前端并走闭包补传发版'
IMPACT_MP = '仅该文案（wxml/js）；数据与逻辑不动；改动需重新上传小程序代码包并发布'
IMPACT_DOC = '仅评审图/母版文案；不影响产品运行；改动需重新渲染 PNG'

# ── 解析既有审计器输出 ────────────────────────────────────────────────────────
RE_BAD_FILE = re.compile(r'^🔴\s+(.+?)\s+（\d+ 处）\s*$')
RE_TIP_FILE = re.compile(r'^(src/.+?\.vue)\s+（\d+ 处）\s*$')
RE_ITEM = re.compile(r'^\s{2}(?:⚠️|·)\s+\[(.+?)\]\s+<(.+?)>\s*(.*)$')


def locate(rel, snippet):
    """在源码中实测行号；返回 '文件:行号' 或 '文件:待核'。"""
    p = (V2 / rel) if rel.startswith('src/') and (V2 / rel).exists() else (ROOT / rel)
    if not p.exists():
        return rel + ':待核'
    try:
        lines = p.read_text(encoding='utf-8').splitlines()
    except Exception:
        return rel + ':待核'
    key = html.unescape(snippet).strip()
    # 审计器片段可能被截断，用前 12 个可见字符做锚
    key = re.sub(r'\s+', '', key)[:12]
    if not key:
        return rel + ':待核'
    for i, line in enumerate(lines, 1):
        if key in re.sub(r'\s+', '', html.unescape(line)):
            return '%s:%d' % (rel, i)
    return rel + ':待核'


def parse_audit():
    if not LOG.exists():
        return [], []
    bad, tip = [], []
    cur_file, cur_seg = None, None
    for raw in LOG.read_text(encoding='utf-8').splitlines():
        m = RE_BAD_FILE.match(raw)
        if m:
            cur_file, cur_seg = m.group(1), 'bad'
            continue
        m = RE_TIP_FILE.match(raw)
        if m:
            cur_file, cur_seg = m.group(1), 'tip'
            continue
        m = RE_ITEM.match(raw)
        if m and cur_file:
            cat, slot, text = m.group(1), m.group(2), m.group(3).strip()
            (bad if cur_seg == 'bad' else tip).append((cur_file, cat, slot, text))
    return bad, tip


def reason_of(cat, slot):
    if '枚举' in cat:
        return 'C 类：内部枚举值/字段名直接渲染，界面出现英文（hergent-ui-copy-guard 明令禁止）'
    if '自描述' in cat:
        return 'B 类：复述同屏已可见的按钮/表头，删掉零信息损失'
    if '字段名' in cat:
        return '疑似内部字段名；若用户无需照抄该值即属 A 类实现细节'
    if '研发视角' in cat or '实现层' in cat:
        return 'A 类：对开发者说的话（后端/接口/缓存/表名/发版状态），不是业务信息'
    return cat + '：命中既有文案审计判据'


def rows_from_audit(bad, tip):
    out = []
    for group, items in (('A｜审计器零假红违规（建议删）', bad),
                         ('B｜审计器提示段（须人工判，暂不动）', tip)):
        for f, cat, slot, text in items:
            pos = locate('src/' + f if not f.startswith('src/') else f, text)
            seg = group[0]
            suggest = ('按三问删除实现层措辞；若删掉用户会做不成事，则换词保留业务信息'
                       if seg == 'A' else '先人工判：同屏是否已有该按钮/表头、字段名是否需用户照抄；判定前不动')
            pending = ('无（零假红，命中即清）；若该句实为业务口径请标出' if seg == 'A'
                       else '是否属于「空态引导/跨屏指路/必要交互提示」——这三类按守则必须保留')
            out.append({
                '分组': group, '端': 'Web', '页面或模块': f,
                '触发场景与位置': '%s <%s>' % (pos, slot),
                '现有文案': text, '冗余理由': '审计器判据：' + cat + '｜' + reason_of(cat, slot),
                '建议处理方式': suggest, '影响范围': IMPACT_WEB, '待确认项': pending,
            })
    return out


# ── 人工排查补充项（位置行号一律实测） ────────────────────────────────────────
# (分组, 端, 文件相对路径, 文案锚点, 场景, 理由, 建议, 影响, 待确认)
EXTRA = [
    # 小程序端：展示规则说明 / 复述眼前物
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.wxml', '按紧急程度排 · 默认露 2 条 · 阻塞常显',
     '「本期要点」卡头副标题，常显', '解释卡片怎么排序、默认渲染几条、哪类不折叠 —— 纯展示规则',
     '整句删除，卡片行为不变', IMPACT_MP, '是否保留「默认露 2 条」作为可预期性提示'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.wxml', '功能入口与参考提示',
     '卡底「其余 N 条」展开条', '对折叠区内容做分类说明，用户只需知道还有几条',
     '删分类词，只留「其余 N 条」＋可展开态', IMPACT_MP, '删除后展开条是否仍能表明可点'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.wxml', '点此查看',
     '未读通知条副行', '整条已可点且右侧有 › 箭头，属复述眼前物',
     '删「· 点此查看」，保留通知类型说明', IMPACT_MP, '无'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.wxml', '把本期预报单分享到群里，同事点开直接报',
     '卡展开区分享条', '同行已有「分享到群」按钮，前半句复述功能',
     '删该句或压成按钮副标题', IMPACT_MP, '是否保留「同事点开直接报」这一跨屏结果说明'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.wxml', '把往期报过的单复制成本期样单，改完直接提交',
     '卡展开区样单条', '同行按钮「复制生成样单」已表达同一功能',
     '删前半句复述', IMPACT_MP, '「改完直接提交」是否属必要后果说明'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.wxml', '在上方商品行直接输入即可',
     '购物车空态', '教用户点自己面前的输入框，属复述眼前物',
     '删，只留「还没填数量」', IMPACT_MP, '无'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.wxml', '也可以清空搜索词，看本期的全部商品',
     '搜索无结果空态副句', '同空态已有「清空搜索」按钮，属复述',
     '删副句，保留按钮', IMPACT_MP, '无'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/summary/summary.wxml', '点商品行看来源 · 长名点开看全称',
     '汇总总表页头副标题', '每行已有「N 条来源 ▾ 展开」、长名本身可点，属交互规则复述；且与刚清理的弹层说明同源',
     '删这两个交互提示，只留期次与商品数', IMPACT_MP, '删后长名可点性是否仍需弱提示色'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/messages/messages.wxml', '已读状态在网页端与小程序共用',
     '我的通知页脚常显', '解释跨端同步机制，属实现说明',
     '删后半句，保留「定稿后发送」业务信息', IMPACT_MP, '无'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/no-permission/no-permission.wxml', '（点下面按钮可直接复制）',
     '无权限页解锁步骤第 1 步', '括号内复述下方按钮动作',
     '删括号内容', IMPACT_MP, '无'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/password/password.wxml', '密码至少 8 位，且需同时包含数字与字母',
     '修改密码页页脚提示', '同页输入框 placeholder 已写同一条规则，重复解释',
     '二选一：删页脚或删 placeholder', IMPACT_MP, '保留哪一处由你定'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.js', '去掉其中一项就能看到更多商品',
     '筛选无结果空态副句', '同空态已有「清除筛选条件」按钮，属复述',
     '删后半句，只留「当前条件：…」', IMPACT_MP, '无'),

    # 小程序端：实现说明（口径/机制）
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.wxml', '提交后更新这一单，单号不变',
     '样单「继续修改」回执', '解释幂等替换与单号不变的内部实现',
     '删括号，只留单号与项数', IMPACT_MP, '「单号不变」是否为老板对账必需信息'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.wxml', '不会多出一条',
     '提交前明细核对层改单提示', '解释幂等键机制',
     '删括号，只留「本期已报过，这次更新同一单」', IMPACT_MP, '同上'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.wxml', '数据已存本机，恢复后自动补传',
     '断网横幅', '状态必要，但夹带本地存储/续传实现口径',
     '压成「网络已断开，恢复后继续」', IMPACT_MP, '「数据没丢」是否必须明说'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.wxml', '均单目标是按月目标和剩余可报期次推算的参考值',
     '提交前明细核对层未达标说明', '解释指标推算口径，属实现说明',
     '压成「均单目标仅供参考」或整句删', IMPACT_MP, '该口径是否为业务必需（会影响是否算错）'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.js', '提交时系统会核对本期清单，不在的会自动跳过',
     '样单来源回执 tip', '解释系统核对/自动跳过机制',
     '删；真正跳过时已有逐项回执', IMPACT_MP, '无'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/mine/mine.js', '会更新这一张单，单号不变',
     '撤回确认弹窗 content 第二句', '解释幂等替换机制，非撤回后果',
     '删第二句，只留「撤回后不再进入本期汇总」', IMPACT_MP, '「改数量不用撤回」是否属必要引导'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/summary/summary.js', '先显示最近一期的数据',
     '期次列表失败 / 未建期次兜底条（2 处）', '解释默认期次兜底的渲染规则',
     '压成「期次列表没加载出来」/「还没建报单期次」，去掉后半句', IMPACT_MP, '用户是否需要知道显示的是哪一期的替代数据'),

    # 小程序端：重复解释（toast 与常显横幅同义）
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.js', '该期次还没到报单时间，可以先做样单，开放后再提交',
     '切到未开始期次 toast', '顶部警示条已常显同一句，切期次时再弹一遍',
     '删 toast 或改成极简「未开始」', IMPACT_MP, '无'),
    ('C｜小程序端候选', '小程序', MP_REL + '/pages/fill/fill.js', '该期次报单窗口已过，提交会被拒绝',
     '切到已过期次 toast', '顶部警示条已常显同义句',
     '删 toast 或改成极简「已截止」', IMPACT_MP, '无'),

    # Web 端：展示态/编辑态两套模板逐字重复（重复解释最大来源）
    ('D｜Web 双态模板逐字重复', 'Web', 'hergent-cn-v2/src/pages/Forecast.vue', '按品牌（供货方）筛选报单',
     '品牌筛选按钮 title，查看态 :548 / 编辑态 :1014', '同一面板抄两遍，逐字重复且易漂移',
     '抽成常量一处维护，或删其一（保留面板脚注）', IMPACT_WEB, '是否改为统一常量（涉及脚本改动）'),
    ('D｜Web 双态模板逐字重复', 'Web', 'hergent-cn-v2/src/pages/Forecast.vue', '按到货周期（下单后第几天到货）筛选',
     '到货周期按钮 title，:566 / :1032', '同上，查看态/编辑态逐字重复',
     '抽常量或删其一', IMPACT_WEB, '同上'),
    ('D｜Web 双态模板逐字重复', 'Web', 'hergent-cn-v2/src/pages/Forecast.vue', '拖拽调整顺序 · 勾选控制显示',
     '列设置面板副标题，:408 / :1130', '面板内解释交互规则且两态重复',
     '删副标题（勾选框本身已自解释）', IMPACT_WEB, '无'),
    ('D｜Web 双态模板逐字重复', 'Web', 'hergent-cn-v2/src/pages/Forecast.vue', '已隐藏零报单（点这里恢复显示）',
     '零报单角标 title，:512 / :918', '角标文字已表达，title 再复述；两态重复',
     '删 title', IMPACT_WEB, '无'),
    ('D｜Web 双态模板逐字重复', 'Web', 'hergent-cn-v2/src/pages/Forecast.vue', '放弃自上次保存以来的改动，回到起点',
     '回退按钮 title，:204 / :1084', '两处逐字重复，且括号长篇解释草稿基线/服务端内容',
     '抽常量并压缩括号内容', IMPACT_WEB, '压缩后是否仍说清「回到哪一步」'),
    ('D｜Web 双态模板逐字重复', 'Web', 'hergent-cn-v2/src/pages/Forecast.vue', '改动还没提交：点右侧「保存」才会生效',
     '保存状态条 title，:217 / :1094', '状态条文字已表达，两态重复',
     '删 title 或抽常量', IMPACT_WEB, '无'),
    ('D｜Web 双态模板逐字重复', 'Web', 'hergent-cn-v2/src/pages/Forecast.vue', '口径说明（合计/单价换算口径）',
     '表尾口径说明浮层，:867 / :1306', '两套浮层重复解释同一套换算口径',
     '合并为一份共享说明（业务口径需保留，只去重）', IMPACT_WEB, '🔴 口径公式属业务信息，按守则「只删实现措辞、不删业务信息」，需你确认范围'),
    ('D｜Web 双态模板逐字重复', 'Web', 'hergent-cn-v2/src/pages/Forecast.vue', '全站只有一套算法',
     '建议算法面板提示 :1402（另有按钮 title :1398）', '「全站唯一实现」是纯实现口径，且与按钮 title 重复',
     '删实现口径句；算法公式本身保留', IMPACT_WEB, '算法公式是否保留（属业务口径）'),
    ('D｜Web 双态模板逐字重复', 'Web', 'hergent-cn-v2/src/pages/wh/Wastage.vue', '并生成会计凭证',
     '新建表单 :61 / :66 / :214 三处', '同一生效机制说三遍',
     '保留一处，其余删', IMPACT_WEB, '会计科目括注属实现细节，倾向删'),
    ('D｜Web 双态模板逐字重复', 'Web', 'hergent-cn-v2/src/pages/CronJobs.vue', '到点自动执行',
     'page-sub :6 / KPI 副标 :22 / 记录区 :45', '同一句在一页出现三次',
     '只留 :6 一处', IMPACT_WEB, '无'),
    ('D｜Web 双态模板逐字重复', 'Web', 'hergent-cn-v2/src/components/forecast/AllocPanel.vue', '均完还能自己改',
     '选门店模式说明 :812 / :820', '同一段说明在两个分支各写一份',
     '抽常量或删其一', IMPACT_WEB, '无'),
    ('D｜Web 双态模板逐字重复', 'Web', 'hergent-cn-v2/src/components/forecast/BrandWindowCard.vue', '关掉后本功能完全不生效',
     'subtitle :11 / 正文 :20 / 开关副提示 :29 / 红字 :105', '启用与关闭效果在同一卡片解释四遍',
     '只留正文一处，其余删', IMPACT_WEB, '「已配的星期不会被删除」是否属必要后果说明'),

    # 预览板（非产品界面）
    ('E｜交付物预览板（非产品界面）', '预览板', 'artifacts/汇总总表长名全称预览-v824.html', '用改动后的真实样式、按 375 / 320 屏宽分别换算 rpx 渲染的静态模拟',
     'v824 预览板页头副标题', '解释这块板怎么渲染、不是真机、哪些没改',
     '建议保留（评审材料必要说明）；若纳入清理则整组删', IMPACT_DOC, '🔴 是否把评审板说明视作「面向用户展示」——请你定'),
    ('E｜交付物预览板（非产品界面）', '预览板', 'artifacts/汇总总表长名全称预览-v824.html', '交互口径：长名（≥12 个中文字当量）点名称看全称',
     'v824 预览板底部「交互口径」段', '逐条解释 catchtap 冒泡、CSS 属性、列宽行高等内部实现',
     '同上', IMPACT_DOC, '同上'),
    ('E｜交付物预览板（非产品界面）', '预览板', 'artifacts/汇总总表长名全称预览-v824.html', '不动清单：合计列、AI 建议列',
     'v824 预览板底部「不动清单」段', '实现口径清单，且与 v820/v822 板重复',
     '同上', IMPACT_DOC, '同上'),
    ('E｜交付物预览板（非产品界面）', '预览板', 'artifacts/填报页实施预览-v820.html', '用改动后的真实样式渲染的静态模拟（非真机截图）',
     'v820 预览板页头副标题', '同类渲染口径说明',
     '同上', IMPACT_DOC, '同上'),
    ('E｜交付物预览板（非产品界面）', '预览板', 'artifacts/小程序两页实施预览-v822.html', '不动清单：品牌色与四档浅色',
     'v822 预览板底部不动清单', '实现口径清单，与 v824 板重复',
     '同上', IMPACT_DOC, '同上'),
    ('E｜交付物预览板（非产品界面）', '预览板', 'artifacts/小程序三页成套改版稿-2026-11-08.html', '③ 默认只露 2 条',
     '成套稿总览板「四条规定」及三张分板', '同一套展示规则在总览板与三张分板重复 4 次以上',
     '同上', IMPACT_DOC, '同上'),

    # 边界：建议保留，仅备案
    ('F｜边界项（建议保留，仅备案）', 'Web', 'hergent-cn-v2/src/pages/Forecast.vue', '口径说明（合计/单价换算口径）报单金额',
     '表尾口径说明浮层正文', '属业务口径/算法定义，守则要求「只删实现措辞，不删业务信息」',
     '保留；仅去掉其中「档案缺则按规格串解析」等实现措辞', IMPACT_WEB, '🔴 需你确认是否把口径公式也纳入删除'),
    ('F｜边界项（建议保留，仅备案）', '小程序', MP_REL + '/pages/summary/summary.wxml', 'AI 建议 = 近 7 天销量预测（未来 7 天），仅供参考',
     '汇总总表表尾提示', '定义用户据以判断的数值含义与可信度，属必要业务信息',
     '保留', IMPACT_MP, '若认为「（未来 7 天）」是重复解释，可只删括号'),
    ('F｜边界项（建议保留，仅备案）', 'Web', 'hergent-cn-v2/src/constants/psiLabels.js', '选一个单位下单就行',
     'PSI_NOTES 复用提示（进销存建单页）', '项目已有 hergent-ui-copy-guard 约束并刻意抽出复用，属「不看会做错事」的必要提示',
     '保留', IMPACT_WEB, 'expiry / stockNoExpiry 两句带状态机制色彩，是否要改写请你定'),
    ('F｜边界项（建议保留，仅备案）', 'Web', 'hergent-cn-v2/src/pages/reports/InvoiceConfig.vue', '本页为只读展示，暂不支持在线修改',
     '报表页 footnote', '含研发排期口径，但也是「别白找编辑入口」的必要告知',
     '换词：删「后续集成工作」，保留「本页只读」', IMPACT_WEB, '是否连「只读」一起删'),
    ('F｜边界项（建议保留，仅备案）', '小程序', MP_REL + '/pages/mine/mine.wxml', '备案查询',
     '「我的提交」页备案号与查询网址', '合规要求显著位置展示，不可删不可折叠',
     '保留', IMPACT_MP, '无'),
    ('F｜边界项（建议保留，仅备案）', 'Web', 'hergent-cn-v2/src/pages/reports/SalesOrderSummary.vue', '前端只读展示、不重算',
     '销售订单汇总表口径说明卡', '接口路径属实现细节，但「与首页经营趋势同源」是可信度信息',
     '只删接口路径与「前端只读展示、不重算」', IMPACT_WEB, '是否保留「同源」'),
]


def build():
    bad, tip = parse_audit()
    rows = rows_from_audit(bad, tip)
    for (group,端, rel, anchor, scene, reason, suggest, impact, pending) in EXTRA:
        pos = locate(rel, anchor)
        rows.append({
            '分组': group, '端': 端, '页面或模块': rel.split('/')[-1],
            '触发场景与位置': '%s｜%s' % (scene, pos),
            '现有文案': anchor, '冗余理由': reason,
            '建议处理方式': suggest, '影响范围': impact, '待确认项': pending,
        })
    for i, r in enumerate(rows, 1):
        r['序号'] = i
    return rows, len(bad), len(tip)


def main():
    rows, n_bad, n_tip = build()
    with OUT_CSV.open('w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, '') for k in FIELDS})

    groups = []
    for r in rows:
        if r['分组'] not in groups:
            groups.append(r['分组'])
    css = '''
:root{--brand:#0f766e;--ink:#0a4c46;--bg:#f5f7f6}
*{box-sizing:border-box}body{margin:0;padding:28px 32px;background:var(--bg);
 font-family:"PingFang SC","Microsoft YaHei",sans-serif;color:#1d2b29}
h1{font-size:26px;margin:0 0 6px;color:var(--ink)}
.sub{font-size:13px;color:#5c716f;line-height:1.75;margin-bottom:20px}
.legend{font-size:13px;background:#fff;border-left:4px solid var(--brand);padding:12px 16px;
 border-radius:8px;margin-bottom:22px;line-height:1.8}
h2{font-size:17px;color:var(--ink);margin:26px 0 10px;padding-left:10px;border-left:5px solid var(--brand)}
table{width:100%;border-collapse:collapse;background:#fff;font-size:12px;table-layout:fixed}
th{background:#ecf4f3;color:var(--ink);text-align:left;padding:9px 8px;border:1px solid #dbeae9;font-weight:700}
td{padding:8px;border:1px solid #e8eeed;vertical-align:top;word-break:break-word;line-height:1.6}
tr:nth-child(even) td{background:#fafcfc}
code{color:var(--brand);font-size:11px}
'''
    parts = ['<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
             '<title>界面冗余文案排查清单 v825</title><style>', css,
             '</style></head><body>',
             '<h1>界面冗余文案排查清单 · 2026-11-09</h1>',
             '<p class="sub">仅排查，未删除清单内任何文案。判据沿用项目既有 '
             '<code>hergent-ui-copy-guard</code> 三问与 A/B/C 类病灶；'
             'Web 端叠加既有审计器 <code>ui-devtext-leak-audit.py</code> 的 FULL 输出，'
             '行号均回源码实测；「现有文案」列为原文片段或定位锚点，完整句子按行号回源码查看。审计器只覆盖 Web 端 .vue；小程序端由人工只读排查补齐。</p>',
             '<div class="legend">已执行的第一部分（不在本清单）：小程序汇总总表全称弹层内 '
             '「完整商品名称」标签与「表格里仍以省略号显示，避免撑开列宽；此处为完整名称。」'
             '已删除，弹层只留商品名与「关闭」按钮。<br>'
             '共 <b>%d</b> 项候选：审计器零假红违规 <b>%d</b> 条、提示段 <b>%d</b> 条、'
             '人工补充 <b>%d</b> 项。<b>清单内其它文案一律未删除</b>，待确认后再按确认范围一并处理。</p></div>'
             % (len(rows), n_bad, n_tip, len(rows) - n_bad - n_tip)]
    widths = ['4%', '15%', '7%', '13%', '15%', '17%', '13%', '9%', '7%']
    cols = ['序号', '页面或模块', '端', '触发场景与位置', '现有文案', '冗余理由',
            '建议处理方式', '影响范围', '待确认项']
    labels = {'现有文案': '现有文案（原文片段 / 定位锚点）'}
    for g in groups:
        sub = [r for r in rows if r['分组'] == g]
        parts.append('<h2>%s（%d 项）</h2>' % (html.escape(g), len(sub)))
        parts.append('<table><colgroup>' + ''.join('<col style="width:%s">' % w for w in widths) + '</colgroup>')
        parts.append('<tr>' + ''.join('<th>%s</th>' % labels.get(c, c) for c in cols) + '</tr>')
        for r in sub:
            parts.append('<tr>' + ''.join('<td>%s</td>' % html.escape(str(r.get(c, '')))
                                         for c in cols) + '</tr>')
        parts.append('</table>')
    parts.append('</body></html>')
    OUT_HTML.write_text('\n'.join(parts), encoding='utf-8')
    print('HTML:', OUT_HTML)
    print('CSV :', OUT_CSV)
    print('共 %d 项｜违规 %d｜提示 %d｜人工 %d' % (len(rows), n_bad, n_tip, len(rows) - n_bad - n_tip))
    for g in groups:
        print('  %-32s %d' % (g, len([r for r in rows if r['分组'] == g])))
    miss = [r['序号'] for r in rows if ':待核' in r['触发场景与位置']]
    print('行号未定位（待核）：', len(miss), miss[:15])


if __name__ == '__main__':
    main()
