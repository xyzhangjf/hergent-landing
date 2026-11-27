/**
 * 商品档案「编码 ⇄ 名称」双向互认（v863）。
 *
 * 用途：预报编辑网格里**粘条码带名称 / 粘名称带条码**，以及保存前「认回档案、不重复建档」。
 * 单独成模块而不是写在 Forecast.vue 里，只有一个理由：**要能拿一份真实商品档案直接跑验证**。
 * 认错的代价是把一行的数量记到别的商品上、或在档案里多建一条重复商品 —— 这种逻辑不能靠肉眼审。
 *
 * 🔴 为什么需要**三张**表（barcode / product_code / name）：
 *    生产库实测（tenant_1，494 条）里 `barcode` 是 13 位 EAN（6941704426427），
 *    `product_code` 才是 8 位厂家编码（50006974）。而下单表（新希望/舟谱导出）给的是**厂家编码**，
 *    人眼也一律管它叫"条码"。只按 barcode 认 ⇒ 一条都认不出 ⇒ 整批被当新商品建一遍。
 *
 * 🔴 名称**只认全等**（原始 + 去掉括号内容/空白后的全等），**绝不认前缀**：
 *    实测「…冰淇淋酸奶110g*3/12」这类源表名，前缀规则会认到「…110g*30」上 —— 差 10 倍的数量
 *    记到别的 SKU 上，比"认不出"严重得多。前缀/模糊匹配在这里收益（45 行里多认十几行）
 *    远小于风险，故**不做**。
 *
 * ⚠️ 与 `Forecast.vue::buildNameOptions`（输入候选面板）**并存但不同职**：
 *    那个只管"打字时给建议"，只需要 name/barcode/拼音；这里要**回填规格/单位/价格**，所以带全字段。
 */

const _s = (v) => String(v == null ? '' : v).trim()

/** 名称归一化：去掉括号里的注释（「新希望(南山)塑瓶…」→「新希望塑瓶…」）、空白、全角空格。 */
const _normName = (v) => _s(v).replace(/[（(][^）)]*[）)]/g, '').replace(/[\s\u3000]+/g, '')

/**
 * v864：**厂家下单表的「简称」是档案名截断后的样子** —— 实测（2026-11-13 新希望下单表）
 * 源表 `新希望塑杯初心原味风味发酵乳100g*3/12` vs 档案 `新希望塑杯初心原味风味发酵乳100g*3杯*12组`。
 * 全等/归一化全等全都认不回来 ⇒ 45 行里 8 行被当新商品重复建档。
 *
 * 🔴 所以补一条**极窄**的前缀规则：一方是另一方的前缀，且**断点字符不是数字/字母、
 *    也不是规格分隔符 `*` `/` `×` `x`** 才认。
 *    这样「…110g*3」永远认不到「…110g*30」（断点是 `0`），
 *    「…110g」永远认不到「…110g*30」（断点是 `*`）—— 差 10 倍的量记错人的风险被关死。
 *    能过的只有「…100g*3」→「…100g*3杯*12组」（断点是「杯」）这种纯截断。
 * ⚠️ 归一化名短于 **10** 字不做 —— 实测「新希望塑杯香草」（7 字）会把整个香草系列都认成
 *    同一个商品（太短的前缀不是截断，是"只打了半截名字"）。多条命中一律判歧义。
 */
const _PREFIX_BREAK_BAD = /[0-9A-Za-z*/\\.\-_×]/
function _prefixHit (idx, k) {
  const a = _normName(k)
  if (!a || a.length < 10 || !idx || !idx.byNameNorm) return null
  let hit = null
  for (const [nk, rec] of idx.byNameNorm) {
    if (!rec || !nk || nk === a) continue
    let cut = ''
    if (nk.length > a.length && nk.startsWith(a)) cut = nk.charAt(a.length)
    else if (a.length > nk.length && a.startsWith(nk)) cut = a.charAt(nk.length)
    else continue
    if (!cut || _PREFIX_BREAK_BAD.test(cut)) continue
    if (hit && hit.pid !== rec.pid) return null      // 多条命中 ⇒ 歧义，宁可让用户手工确认
    hit = rec
  }
  return hit
}

/**
 * v864：**规格写法差异**才是名称认不回的主因 —— 实测同一商品两边的写法：
 *   源表 `…冰淇淋酸奶110g*3/12` vs 档案 `…冰淇淋酸奶110g*3杯12组`
 *   源表 `…牛角包椰椰牛乳200G*16` vs 档案 `…牛角包椰椰牛乳200g*16袋`（G/g 大小写）
 * 这类差异用前缀永远对不上（断点分别是 `/` 和 `G`）。
 *
 * ✅ 改用**主干 + 规格数字**双判据（比前缀更严、也更贴合实际）：
 *    ① 主干 = 只留汉字（去掉所有数字、单位字母、分隔符、括号注释）；
 *    ② 规格数字集合 = 名称里全部数字，排序后拼串（110,3,12 与 3,12,110 视为同一组）。
 *    两个都相同 ⇒ 同一商品。**主干 < 6 个汉字不做**，多条命中判歧义。
 *    「…110g*3」vs「…110g*30」数字集合不同（{110,3} vs {110,3,30}）⇒ 依然认不上，风险不变。
 */
const _cnStem = (v) => {
  /* 主干 = **第一个数字之前**的汉字串。不能简单「只留汉字」—— 那样档案名
     `…酸奶110g*3杯12组` 会把规格里的「杯」「组」也并进主干（→ `…酸奶杯组`），
     与源表 `…酸奶110g*3/12` 的主干（→ `…酸奶`）又对不上了。规格段一律在第一个数字处截断。 */
  const s = _normName(v)
  const i = s.search(/\d/)
  const head = i > 0 ? s.slice(0, i) : s
  return head.replace(/[^\u4e00-\u9fa5]/g, '')
}
const _numsKey = (v) => (_normName(v).match(/\d+/g) || []).map(Number).sort((a, b) => a - b).join(',')
const _skelKey = (v) => {
  const stem = _cnStem(v)
  if (stem.length < 6) return ''
  return stem + '\u0001' + _numsKey(v)
}

/** 从 `/api/products/grid` 的 items 建索引。返回 { byBarcode, byCode, byName, byNameNorm, bySkel, all }。 */
export function buildProdIndex (list) {
  const byBarcode = new Map(), byCode = new Map(), byName = new Map()
  const all = []              // v864：全量档案原始行（保存前建「全量基线」用，见 Forecast.vue::saveEdits）
  const norm = new Map()      // 归一化名 → rec | null（null = 多条同名，已判为歧义、永不命中）
  const skel = new Map()      // v864：主干+规格数字 → rec | null（null = 歧义）
  for (const p of (list || [])) {
    if (!p || !p.id) continue
    const rec = {
      pid: Number(p.id) || 0, name: _s(p.name), barcode: _s(p.barcode), product_code: _s(p.product_code),
      /* v867：**一商品多单位多 EAN**。实测 1226 简爱酸奶滑滑：
           基本单位「杯」→ 6970618570377 / 中单位「组」→ 6970618570933 / 大单位「件」→ 空。
         三档都进 rec，认回与「按单位取码」共用同一份数据（见 Forecast.vue / 导出模板）。 */
      medium_unit: _s(p.medium_unit), medium_barcode: _s(p.medium_barcode),
      large_unit: _s(p.large_unit), large_barcode: _s(p.large_barcode),
      order_unit: _s(p.order_unit),
      spec: _s(p.spec), unit: _s(p.unit), brand: _s(p.brand), yonghui_code: _s(p.yonghui_code),
      sale_price: Number(p.sale_price) || 0, purchase_price: Number(p.purchase_price) || 0,
      factory_price: Number(p.factory_price) || 0, dist_price: Number(p.dist_price) || 0,
      safety_stock: Number(p.safety_stock) || 0, expiry_days: Number(p.expiry_days) || 0,
      /* v864：**原始档案对象**。保存前要判「这一行到底有没有改过档案」，
         而基线必须是**全量在售档案**（不只是本期网格里的那几行）—— 否则
         「档案有、这期没进表」的商品一旦被补录/粘贴认回，拿不到基线就会被当新商品发，
         后端字段无条件覆盖 ⇒ 规格/价格整行清零（v612 踩过的那个坑）。 */
      raw: p,
    }
    if (!rec.pid) continue
    all.push(rec)
    /* 🔴 v867：三档条码**都**登记进 byBarcode，指向同一个 rec。
       理由（用户报障 2026-11-13）：单位改成「组」后，用户手上/表里拿到的是**组条码**
       6970618570933，而档案主条码是杯的 6970618570377。只认主条码 ⇒ 粘组条码认不到
       ⇒ 又走到「当新商品 bulk-upsert」⇒ 重复建档（v864 已经为此清过 8 条）。
       ⚠️ 先到先得（`!has()`）：万一 A 商品的中条码与 B 商品的主条码撞号，
         保留先出现的那条，后出现的不覆盖 —— 不猜、不合并，符合本文件「宁可认不出」的基调。 */
    for (const _bc of [rec.barcode, rec.medium_barcode, rec.large_barcode]) {
      if (_bc && !byBarcode.has(_bc)) byBarcode.set(_bc, rec)
    }
    if (rec.product_code && !byCode.has(rec.product_code)) byCode.set(rec.product_code, rec)
    if (rec.name && !byName.has(rec.name)) byName.set(rec.name, rec)
    const nk = _normName(rec.name)
    if (nk) {
      /* 归一化后同名 ⇒ 记 null（歧义），以后**永不命中**。
         宁可让用户手工确认，也不能"两个里挑一个"——挑错就是把量记到别人头上。 */
      if (!norm.has(nk)) norm.set(nk, rec)
      else if (norm.get(nk) && norm.get(nk).pid !== rec.pid) norm.set(nk, null)
    }
    const sk = _skelKey(rec.name)
    if (sk) {
      if (!skel.has(sk)) skel.set(sk, rec)
      else if (skel.get(sk) && skel.get(sk).pid !== rec.pid) skel.set(sk, null)
    }
    /* ⚠️ 这里**不做** `alias`（别名）匹配：本索引的数据源是 `GET /api/products/grid`，
       该端点（routers/data.py::products_grid）**不下发 alias** ⇒ 加了也是永远匹配不到的死代码，
       反而让人以为"别名也能认"。真要做，先把 alias 加进那个端点的字段清单。 */
  }
  return { byBarcode, byCode, byName, byNameNorm: norm, bySkel: skel, all }
}

/**
 * v867：按**当前单位**取条码（一商品多单位多 EAN）。
 *
 * 用户报障（2026-11-13）：简爱酸奶滑滑 100g*6杯*8组
 *   杯（基本单位）= 6970618570377 / 组（中单位）= 6970618570933，
 *   报单单位已改成「组」，页面与导出却仍显示/写杯的条码。
 *
 * 对齐顺序与后端 `forecast.py::_barcode_for_unit` **同名同序**（unit → medium → large），
 * 两处必须一致：单位从哪一档来，条码就取哪一档，否则又会出现「单位=组 / 条码=杯」。
 *
 * ⚠️ 该单位没配条码 ⇒ 返回主条码（= 旧行为）。**绝不**拿别的单位的码顶上 ——
 *    条码是扫码/收货的身份字段，串码比缺码严重。
 */
export function barcodeForUnit (pd, unit) {
  if (!pd) return ''
  const u = _s(unit)
  const main = _s(pd.barcode)
  if (!u) return main
  const pairs = [[pd.unit, pd.barcode], [pd.medium_unit, pd.medium_barcode], [pd.large_unit, pd.large_barcode]]
  for (const [pu, pb] of pairs) {
    if (_s(pu) && _s(pu) === u) return _s(pb) || main
  }
  return main
}

/**
 * 按「编码」认档案。顺序：条码 → 厂家编码。
 * ⚠️ Excel 会把长数字存成文本 `6941704426427`，或被数值化后带尾 `.0`
 *    ⇒ 再补一次去尾 `.0` 的比对，否则同一张表有的行认得、有的行认不得。
 */
export function resolveArchiveByCode (idx, v) {
  const k = _s(v)
  if (!k || !idx) return null
  /* v867：`barcode-unit` = 命中的是**中/大单位**的条码（不是档案主条码）。
     单独标出来是为了让 toast 如实说「这几行是按组/件条码认回的」——
     用户粘的码与行内显示的主条码不同，不解释一句会被当成「系统改了我的条码」。 */
  const r1 = idx.byBarcode.get(k); if (r1) return { rec: r1, how: r1.barcode === k ? 'barcode' : 'barcode-unit' }
  const r2 = idx.byCode.get(k); if (r2) return { rec: r2, how: 'code' }
  const k2 = k.replace(/\.0+$/, '')
  if (k2 !== k) {
    const r3 = idx.byBarcode.get(k2); if (r3) return { rec: r3, how: r3.barcode === k2 ? 'barcode' : 'barcode-unit' }
    const r4 = idx.byCode.get(k2); if (r4) return { rec: r4, how: 'code' }
  }
  return null
}

/**
 * 按「名称」认档案。顺序：原始全等 → 归一化全等（去括号注释/空白）→ 数字边界前缀（纯截断）。
 * **不做**模糊/包含匹配（见文件头）。
 */
export function resolveArchiveByName (idx, v) {
  const k = _s(v)
  if (!k || !idx) return null
  const r1 = idx.byName.get(k); if (r1) return { rec: r1, how: 'name' }
  const nk = _normName(k)
  const r2 = nk && idx.byNameNorm ? idx.byNameNorm.get(nk) : null
  if (r2) return { rec: r2, how: 'name-norm' }
  const r3 = _prefixHit(idx, k)          // v864：源表「简称」是档案名截断的情形
  if (r3) return { rec: r3, how: 'name-prefix' }
  const r3b = idx.bySkel ? idx.bySkel.get(_skelKey(k)) : null   // v864：规格写法不同（*3/12 vs *3杯12组、G vs g）
  if (r3b) return { rec: r3b, how: 'name-skel' }
  /* v864：源表「简称」前面常粘着厂家编码（`50006974新希望塑杯…`）。用户说会先删掉，
     但真机粘贴经常删不干净（留下空格/不可见字符）⇒ 这里再兜一次：
     剥出前导 6~13 位数字当编码认，剩下的当名称认。 */
  const m = k.match(/^(\d{6,13})[\s\u3000\-_.:：]*(\S[\s\S]*)$/)
  if (m) {
    const r4 = idx.byCode.get(m[1]) || idx.byBarcode.get(m[1])
    if (r4) return { rec: r4, how: 'name-strip-code' }
    const rest = m[2].trim()
    if (rest && rest !== k) {
      const r5 = idx.byName.get(rest)
      if (r5) return { rec: r5, how: 'name-strip-code' }
      const nr = _normName(rest)
      const r6 = nr && idx.byNameNorm ? idx.byNameNorm.get(nr) : null
      if (r6) return { rec: r6, how: 'name-strip-code' }
      const r7 = _prefixHit(idx, rest)
      if (r7) return { rec: r7, how: 'name-strip-code' }
    }
  }
  return null
}
