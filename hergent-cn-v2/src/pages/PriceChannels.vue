<template>
  <div class="page">
    <div class="page-hd split">
      <div>
        <h1>渠道与价格</h1>
        <span class="page-sub">一个渠道 = 一个下游系统（它自己的一套商品编码 + 一套价格）。你有几个系统就建几条。</span>
      </div>
      <div class="pc-act">
        <!-- v713：已停用渠道默认收起（卡片流，停用后仍占一格、只是变灰） -->
        <InactiveToggle
          v-model="showInactiveCh"
          :count="inactiveChCount"
          unit="个渠道"
          align="inline"
        />
        <button class="btn btn-ghost btn-sm" :disabled="loading" @click="load"><Icon name="refresh"/> 刷新</button>
        <!-- v335 按钮级门禁：POST /api/price-channels ⇒ 模块 data / 动作 create
             （🔴 本页 `pages.js` 的 `module` 是 `null`，但接口归 `data`
                —— 门禁必须用**接口**模块，用页面模块就等于没判据） -->
        <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" @click="openNew"><Icon name="plus"/> 新建渠道</button>
      </div>
    </div>

    <!-- 为什么这些要客户自己配 —— 一句话讲清设计取向，避免用户以为系统"应该"预置 -->
    <div class="pc-why">
      <b>为什么渠道要你自己建</b>
      <span>每家对接的系统不一样，所以系统<b>不预置任何零售商名</b> —— 渠道由你自己命名、自己决定取哪个价、加几条都行。</span>
    </div>

    <!-- 🔴 v726：加载中原先用 `.pc-empty`（居中灰字）说「正在加载渠道…」，
         形状与下方「还没有渠道」完全一致 ⇒ 用户分不出是「在加载」还是「真没有」。
         改成骨架（与全站其它列表一致，放在 card 内）。 -->
    <div v-if="loading" class="card">
      <Skeleton :rows="5" label="正在加载渠道" />
    </div>
    <!-- v713：空态分两种 —— 渠道全被停用时说「还没有渠道」是谎报（渠道在，只是被收起） -->
    <!-- v767：只读角色看不到页头「新建渠道」（v-if="canDo('data','create')"），
         空态不能再说「点右上角」。 -->
    <div v-else-if="!channelsAll.length" class="pc-empty">
      <template v-if="canDo('data', 'create')">还没有渠道。点右上角「新建渠道」开始。</template>
      <template v-else>{{ noNewPermHint('新建渠道') }}</template>
    </div>
    <div v-else-if="!channels.length" class="pc-empty">
      当前没有启用中的渠道（{{ inactiveChCount }} 个已停用，已收起）——<button type="button" class="lnk-btn" @click="showInactiveCh = true">显示已停用</button>
    </div>

    <div v-else class="pc-grid">
      <div
        v-for="c in channels" :key="c.id"
        class="pc-card" :class="{ 'is-off': !c.is_active, 'is-def': c.is_default }">
        <div class="pc-card-hd">
          <b>{{ c.name }}</b>
          <span v-if="c.is_default" class="pc-tag def">默认</span>
          <span v-if="!c.is_active" class="pc-tag off">已停用</span>
        </div>
        <div class="pc-card-bd">
          <div class="pc-ln"><span>取哪个价</span><em>{{ srcLabel(c.price_source) }}</em></div>
          <div class="pc-ln"><span>商品编码</span><em>{{ srcLabel(c.code_source) }}</em></div>
          <div class="pc-ln">
            <span>已录价</span>
            <em :class="{ warn: (stat[c.id] && stat[c.id].missing) > 0 }">
              {{ (stat[c.id] && stat[c.id].priced) || 0 }} / {{ (stat[c.id] && stat[c.id].total) || 0 }}
              <template v-if="stat[c.id] && stat[c.id].missing">（还缺 {{ stat[c.id].missing }} 个）</template>
            </em>
          </div>
          <div class="pc-ln"><span>用在</span><em>{{ used[c.id] || 0 }} 个报单对象</em></div>
          <div v-if="c.note" class="pc-note">{{ c.note }}</div>
        </div>
        <div class="pc-card-ft">
          <button
            v-if="c.price_source === 'matrix' || c.code_source === 'matrix'"
            class="btn btn-ghost btn-sm" @click="openMatrix(c)">管价格</button>
          <!-- v335 按钮级门禁（接口模块都是 data）：
               编辑 / 停用·启用 → PUT /api/price-channels/{cid} ⇒ update
               设为默认        → PUT /api/price-channels/{cid}/default ⇒ update
               删除            → DELETE /api/price-channels/{cid} ⇒ delete
               注：「管价格」只是打开弹窗（GET），不门禁；矩阵弹窗内的「保存」另判 create。 -->
          <button v-if="canDo('data', 'update')" class="btn btn-ghost btn-sm" @click="openEdit(c)">编辑</button>
          <button
            v-if="!c.is_default && c.is_active && canDo('data', 'update')"
            class="btn btn-ghost btn-sm" @click="makeDefault(c)">设为默认</button>
          <button
            v-if="!c.is_default && canDo('data', 'update')"
            class="btn btn-ghost btn-sm" @click="toggleActive(c)">{{ c.is_active ? '停用' : '启用' }}</button>
          <button
            v-if="!c.is_default && canDo('data', 'delete')"
            class="btn btn-ghost btn-sm pc-danger" @click="removeOne(c)">删除</button>
        </div>
      </div>
    </div>

    <!-- 客户专属价（v228）：与上面的「渠道价」互补 —— 渠道价按渠道统一定价，
         专属价只对**某一个客户**生效，且在定价引擎里优先级更高（第 4 层 customer_specific）。
         生产 tenant_1 已有 8024 行，但此前前端零界面 ⇒「数据存在却看不见」，本区块把它接出来。 -->
    <div class="card pc-cust">
      <div class="pc-sec">
        <b>客户专属价</b>
        <span class="page-sub">某个客户（门店）的专供货价。一行 = 一个「客户 × 商品」，小 / 中 / 大单位三档价可分别填。</span>
        <div class="pc-act">
          <button class="btn btn-ghost btn-sm" :disabled="cpLoading" @click="loadCustPrices(cpOffset)"><Icon name="refresh"/> 刷新</button>
          <!-- v335 按钮级门禁：POST /api/customer-prices ⇒ data/**create**（动作由 HTTP 方法推导） -->
          <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" :disabled="!cpDirtyCount || cpBusy" @click="saveCustPrices">
            {{ cpBusy ? '保存中…' : ('保存改动' + (cpDirtyCount ? '（' + cpDirtyCount + ' 行）' : '')) }}
          </button>
        </div>
      </div>

      <div class="pc-mx-bar">
        <input v-model="cpKw" placeholder="搜客户名 / 商品名 / 条码" @keyup.enter="cpSearch"/>
        <button class="btn btn-ghost btn-sm" @click="cpSearch">搜索</button>
        <label class="pc-ck">
          <input type="checkbox" v-model="cpOnlyPriced" @change="cpSearch"/> 只看有价的
        </label>
        <a class="btn btn-ghost btn-sm" :href="cpTemplateUrl" download="客户专属价导入模板.xlsx">下载导入模板</a>
      </div>

      <div v-if="cpSummary.total_rows != null" class="pc-mx-hint pc-cust-sum">
        共 <b>{{ cpSummary.total_rows }}</b> 行 ·
        小单位价 <b>{{ cpSummary.priced_rows || 0 }}</b> 行 ·
        中单位价 <b :class="{ warn: !(cpSummary.medium_rows > 0) }">{{ cpSummary.medium_rows || 0 }}</b> 行 ·
        大单位价 <b :class="{ warn: !(cpSummary.large_rows > 0) }">{{ cpSummary.large_rows || 0 }}</b> 行 ·
        覆盖 {{ cpSummary.customers || 0 }} 个客户 / {{ cpSummary.products || 0 }} 个商品
      </div>
      <div class="pc-mx-note">
        <b>三档价是联动的</b> —— 填了「小单位价」，中 / 大单位价按这个商品的换算比<b>自动算</b>
        （如 88 元/杯 × 8 = 704 元/组）。灰色斜体是算出来的价，直接留空即可；
        只有实际存在非整倍的特价时才手工填，填了就以你填的为准（标「手工」）。
        <br/>改动<b>只覆盖你填了的档</b>：某一档留空 = 不动库里已有的价（所以只改「中单位价」不会把小单位价清掉）。
      </div>

      <Skeleton v-if="cpLoading" :rows="5"
                :widths="['6%','20%','22%','10%','12%','12%','12%','6%']"
                label="正在加载客户专属价" />
      <template v-else-if="cpRows.length">
        <table class="pc-tb seq-host">
          <thead>
            <tr>
              <th class="seq-th col-gear-th"><button class="col-cfg gear" @click.stop="openColMenuCust" title="列设置"><Icon name="settings" :size="16" /></button></th><th>客户</th><th>商品</th><th v-if="isVisibleCust('spec')">规格</th>
              <th>小单位价</th><th>中单位价</th><th>大单位价</th><th v-if="isVisibleCust('updated')">更新时间</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in cpRows" :key="r._k" :class="{ dirty: cpDirty[r._k] }">
              <td class="seq-cell"><span class="seq-num">{{ cpOffset + i + 1 }}</span></td>
              <td class="pc-name">
                {{ r.customer_name || ('#' + r.customer_id) }}
                <span v-if="r.customer_code" class="pc-spec">编码 {{ r.customer_code }}</span>
              </td>
              <td class="pc-name">
                {{ r.product_name || ('#' + r.product_id) }}
                <span v-if="r.barcode" class="pc-spec">{{ r.barcode }}</span>
              </td>
              <td class="pc-mono" v-if="isVisibleCust('spec')">{{ r.spec || '—' }}</td>

              <!-- 小单位价：基准档，始终可填。中/大两档都是从这一档推出来的。 -->
              <td class="pc-px">
                <input v-model="cpEdit[r._k].price" class="pc-in" type="text" inputmode="decimal" placeholder="留空不动"
                       @input="cpTouch(r._k, 'price')"/>
                <span class="pc-px-u">{{ r.unit || '小单位' }}</span>
              </td>

              <!-- 中单位价：只有三级商品才有（杯→组→件）。两级/单单位商品显示「无中单位」，
                   而不是给一个永远填不出意义的输入框。 -->
              <td class="pc-px">
                <template v-if="cpHasUnit(r, 'medium')">
                  <input v-model="cpEdit[r._k].medium_unit_price" class="pc-in" type="text" inputmode="decimal"
                         :placeholder="cpPh(r, 'medium')"
                         @input="cpTouch(r._k, 'medium_unit_price')"/>
                  <span class="pc-px-u">
                    {{ r.medium_unit || '中单位' }}
                    <b v-if="cpClearedOf(r, 'medium_unit_price')" class="pc-flag"
                       title="该手工价将被清除，改回按换算比自动计算">将改为自动</b>
                    <b v-else-if="cpHand(r, 'medium_unit_price')" class="pc-flag hand">手工</b>
                    <b v-else-if="cpAutoOf(r, 'medium') != null" class="pc-flag auto"
                       title="按这个商品的换算比自动算出；留空即以系统计算为准">自动</b>
                  </span>
                  <button v-if="cpHand(r, 'medium_unit_price')" class="pc-clear"
                          title="清除手工价，改回按换算比自动计算"
                          @click="cpRestoreAuto(r, 'medium_unit_price')">恢复自动</button>
                </template>
                <span v-else class="pc-na">该商品无中单位</span>
              </td>

              <!-- 大单位价：两级与三级商品都有。 -->
              <td class="pc-px">
                <template v-if="cpHasUnit(r, 'large')">
                  <input v-model="cpEdit[r._k].large_unit_price" class="pc-in" type="text" inputmode="decimal"
                         :placeholder="cpPh(r, 'large')"
                         @input="cpTouch(r._k, 'large_unit_price')"/>
                  <span class="pc-px-u">
                    {{ r.large_unit || '大单位' }}
                    <b v-if="cpClearedOf(r, 'large_unit_price')" class="pc-flag"
                       title="该手工价将被清除，改回按换算比自动计算">将改为自动</b>
                    <b v-else-if="cpHand(r, 'large_unit_price')" class="pc-flag hand">手工</b>
                    <b v-else-if="cpAutoOf(r, 'large') != null" class="pc-flag auto"
                       title="按这个商品的换算比自动算出；留空即以系统计算为准">自动</b>
                  </span>
                  <button v-if="cpHand(r, 'large_unit_price')" class="pc-clear"
                          title="清除手工价，改回按换算比自动计算"
                          @click="cpRestoreAuto(r, 'large_unit_price')">恢复自动</button>
                </template>
                <span v-else class="pc-na">该商品无大单位</span>
              </td>

              <td class="pc-mono" v-if="isVisibleCust('updated')">{{ fmtDay(r.updated_at) }}</td>
            </tr>
          </tbody>
        </table>
        <ColMenuPanel ref="panelCust" :col-list="COLS_CUST" :is-visible="isVisibleCust" :toggle-col="toggleColCust" :reset-cols="resetColsCust" />
        <div class="pc-pager">
          <button class="btn btn-ghost btn-sm" :disabled="cpOffset <= 0" @click="loadCustPrices(cpOffset - cpLimit)">上一页</button>
          <span>{{ cpPageFrom }}–{{ cpPageTo }} / {{ cpTotal }}</span>
          <button class="btn btn-ghost btn-sm" :disabled="cpPageTo >= cpTotal" @click="loadCustPrices(cpOffset + cpLimit)">下一页</button>
        </div>
      </template>
      <div v-else class="pc-empty">
        没有匹配的客户专属价。
        <div class="pc-empty-sub">
          ① 点上方「下载导入模板」填好再导入（列：客户名称、商品名称、条码、小单位价、中单位价、大单位价）；
          ② 或先<GoLink to="/archive/customers">去「客户档案」</GoLink>、<GoLink to="/archive/products">「商品档案」</GoLink>把客户与商品建出来。
        </div>
      </div>
    </div>

    <!-- 试算：与模板生成同一个函数，看到的即得到的 -->
    <div class="card pc-try">
      <div class="pc-sec">
        <b>试算：这个客户的这个商品，会取到哪个价</b>
      </div>
      <div class="pc-try-row">
        <label class="pc-f">
          <span>报单对象</span>
          <select v-model="tryMapping">
            <option value="0">（不指定，按默认渠道）</option>
            <option v-for="m in mappings" :key="m.id" :value="String(m.id)">
              {{ m.report_alias }}{{ m.channel_id ? ' · 已指定渠道' : ' · 自动' }}
            </option>
          </select>
        </label>
        <label class="pc-f">
          <span>商品（可输入关键字筛）</span>
          <input v-model="tryKw" placeholder="商品名称 / 条码"/>
        </label>
        <label class="pc-f">
          <span>&nbsp;</span>
          <select v-model="tryProduct">
            <option value="0">请选择商品</option>
            <option v-for="p in tryProducts" :key="p.id" :value="String(p.id)">
              {{ p.name }}<template v-if="p.barcode"> · {{ p.barcode }}</template>
            </option>
          </select>
        </label>
        <label class="pc-f">
          <span>渠道（可选）</span>
          <select v-model="tryChannel">
            <option value="0">按报单对象（自动）</option>
            <option v-for="c in channels" :key="c.id" :value="String(c.id)">{{ c.name }}</option>
          </select>
        </label>
        <button
          class="btn btn-primary btn-sm pc-try-btn"
          :disabled="tryProduct === '0' || tryBusy" @click="runTry">
          {{ tryBusy ? '计算中…' : '试算' }}
        </button>
      </div>
      <div v-if="tryResult" class="pc-res" :class="{ bad: tryResult.missing }">
        <div class="pc-res-main">
          <span class="pc-res-k">取价结果</span>
          <b>{{ tryResult.missing ? '该渠道下没有这个商品的价' : ('¥ ' + fmt(tryResult.price)) }}</b>
          <span v-if="!tryResult.missing" class="pc-res-from">来自「{{ tryResult.channel_name }}」（{{ srcLabel(tryResult.price_source) }}）</span>
        </div>
        <div v-if="tryResult.code" class="pc-res-sub">
          该渠道的商品编码：<b class="pc-mono">{{ tryResult.code }}</b>
        </div>
        <div v-if="tryResult.reason" class="pc-res-warn">{{ tryResult.reason }}</div>
        <div v-if="tryResult.missing && tryResult.fallback_channel" class="pc-res-warn">
          生成时会按「{{ tryResult.fallback_channel }}」回退，并在结果里点名报出来（不会静默取错价）。
        </div>
      </div>
      <div v-else class="pc-res-hint">选一个报单对象和一个商品，点「试算」。</div>
    </div>

    <!-- 新建 / 编辑渠道（v691：骨架走公共 Modal —— 此前不 Teleport、不锁背景滚动、无 Esc，
         且 pc-mask 的 z-index 只有 60，比工具栏弹层(1120)还低，弹窗会被工具栏按钮盖住） -->
    <Modal guard-close :show="fmOpen" :width="440" :title="fmEdit ? '编辑渠道' : '新建渠道'" @close="fmOpen = false">
        <div class="pc-body">
          <label class="pc-f">
            <span>渠道名称（你自己叫它什么）</span>
            <input v-model="fm.name" maxlength="20" placeholder="例如：永辉系统 / 大润发 / 车销仓"/>
          </label>
          <label class="pc-f">
            <span>列名前缀（可选，留空自动取名称）</span>
            <input v-model="fm.col_prefix" maxlength="10" placeholder="导入模版里会写成「前缀价」「前缀系统商品编码」"/>
          </label>
          <label class="pc-f">
            <span>取哪个价</span>
            <select v-model="fm.price_source">
              <option v-for="o in srcOptions.price_sources" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
            <i class="pc-tip">{{ hintOf('price_sources', fm.price_source) }}</i>
          </label>
          <label class="pc-f">
            <span>商品编码从哪来</span>
            <select v-model="fm.code_source">
              <option v-for="o in srcOptions.code_sources" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
            <i class="pc-tip">{{ hintOf('code_sources', fm.code_source) }}</i>
          </label>
          <label class="pc-f">
            <span>备注（可选）</span>
            <input v-model="fm.note" maxlength="80"/>
          </label>
          <div v-if="fmErr" class="pc-err">{{ fmErr }}</div>
        </div>
        <template #footer>
          <button class="btn btn-ghost btn-sm" @click="fmOpen = false">取消</button>
          <button class="btn btn-primary btn-sm" :disabled="fmBusy || !fm.name.trim()" @click="saveChannel">
            {{ fmBusy ? '保存中…' : '保存' }}
          </button>
        </template>
    </Modal>

    <!-- 商品 × 渠道 价格维护 -->
    <Modal guard-close :show="mxOpen" :width="900" :title="'「' + mxChannel.name + '」的商品价格 / 编码'"
           @close="mxOpen = false">
        <div class="pc-body">
          <div class="pc-mx-bar">
            <input v-model="mxKw" placeholder="搜索商品名称 / 条码 / 厂家编码" @keyup.enter="loadMatrix(0)"/>
            <button class="btn btn-ghost btn-sm" @click="loadMatrix(0)">搜索</button>
            <span class="pc-mx-hint">
              共 {{ mxTotal }} 个商品 · 已录价 {{ mxSummary.priced }} 个<template v-if="mxSummary.missing"> · 还缺 {{ mxSummary.missing }} 个</template>
            </span>
          </div>
          <div class="pc-mx-note">
            价格是<b>「填了就覆盖」</b>（价格表每月会变，所以不是"只补空"）。留空不动已录的价；要清空就填 <b>0</b>。
          </div>
          <Skeleton v-if="mxLoading" :rows="6"
                    :widths="['6%','28%','16%','16%','14%','10%']"
                    label="正在加载商品" />
          <table v-else class="pc-tb seq-host">
            <thead>
              <tr><th class="seq-th col-gear-th"><button class="col-cfg gear" @click.stop="openColMenuMatrix" title="列设置"><Icon name="settings" :size="16" /></button></th><th>商品</th><th v-if="isVisibleMatrix('barcode')">条码</th><th v-if="isVisibleMatrix('extcode')">该渠道商品编码</th><th>该渠道价格</th><th>状态</th></tr>
            </thead>
            <tbody>
              <tr v-for="(r, i) in mxRows" :key="r.id" :class="{ dirty: mxDirty[r.id] }">
                <td class="seq-cell"><span class="seq-num">{{ mxOffset + i + 1 }}</span></td>
                <td class="pc-name">{{ r.name }}<span v-if="r.spec" class="pc-spec">规格 {{ r.spec }}</span></td>
                <td class="pc-mono" v-if="isVisibleMatrix('barcode')">{{ r.barcode || '—' }}</td>
                <td v-if="isVisibleMatrix('extcode')"><input v-model="mxEdit[r.id].external_code" class="pc-in" @input="touch(r.id)"/></td>
                <td><input v-model="mxEdit[r.id].price" class="pc-in" type="text" inputmode="decimal" @input="touch(r.id)"/></td>
                <td>
                  <span v-if="Number(mxEdit[r.id].price) > 0" class="pc-ok">已录</span>
                  <span v-else class="pc-miss">未录</span>
                </td>
              </tr>
              <tr v-if="!mxRows.length"><td :colspan="mxColspan" class="pc-empty">没有匹配的商品</td></tr>
            </tbody>
          </table>
          <ColMenuPanel ref="panelMatrix" :col-list="COLS_MATRIX" :is-visible="isVisibleMatrix" :toggle-col="toggleColMatrix" :reset-cols="resetColsMatrix" />
          <div class="pc-pager">
            <button class="btn btn-ghost btn-sm" :disabled="mxOffset <= 0" @click="loadMatrix(mxOffset - mxLimit)">上一页</button>
            <span>{{ mxPageFrom }}–{{ mxPageTo }} / {{ mxTotal }}</span>
            <button class="btn btn-ghost btn-sm" :disabled="mxPageTo >= mxTotal" @click="loadMatrix(mxOffset + mxLimit)">下一页</button>
          </div>
        </div>
        <template #footer>
          <span class="pc-dirty">{{ dirtyCount }} 行待保存</span>
          <button class="btn btn-ghost btn-sm" @click="mxOpen = false">关闭</button>
          <!-- v335 按钮级门禁：POST /api/price-channels/{cid}/matrix ⇒ data/**create** -->
          <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" :disabled="!dirtyCount || mxBusy" @click="saveMatrix">
            {{ mxBusy ? '保存中…' : '保存' }}
          </button>
        </template>
    </Modal>
  </div>
</template>

<script setup>
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import GoLink from '../components/GoLink.vue'
/* v713：已停用渠道默认收起 —— 全站统一件（口径见 composables/useInactiveFilter.js） */
import InactiveToggle from '../components/InactiveToggle.vue'
import { useInactiveFilter } from '../composables/useInactiveFilter'
import { ref, computed, onMounted } from 'vue'
import { priceChannelApi, reportMappingApi, productsApi, custPriceApi } from '../api/modules'
import { toast, canDo, confirm } from '../store'
import { noNewPermHint } from '../utils/permHint.js'
// 列设置齿轮（替换「序号」表头）：复用共享 useColSettings + ColMenuPanel，不新建基础设施。
import { useColSettings } from '../composables/useColSettings.js'
import ColMenuPanel from '../components/ColMenuPanel.vue'
import Skeleton from '../components/Skeleton.vue'

/* 🔴 v726：初值必须 `true` —— `onMounted` 必然调 `load()`，而 onMounted 在首次渲染
   之后才跑。取 `false` 会先渲染「还没有渠道。点右上角「新建渠道」开始。」，
   那是**一句错误结论**（渠道在库里，只是还没取回来），比空白严重得多。 */
const loading = ref(true)

/* ---- 列设置齿轮（替换「序号」表头，复用共享 useColSettings）---- */
/* 两张表各自独立：客户价表 + 渠道价矩阵表，分别记各自的列显隐偏好。 */
const panelCust = ref(null)
function openColMenuCust (e) { if (panelCust.value) panelCust.value.open(e) }
const panelMatrix = ref(null)
function openColMenuMatrix (e) { if (panelMatrix.value) panelMatrix.value.open(e) }

const COLS_CUST = [
  { key: 'cust', label: '客户', core: true },
  { key: 'prod', label: '商品', core: true },
  { key: 'spec', label: '规格', core: false },
  { key: 'small', label: '小单位价', core: true },
  { key: 'medium', label: '中单位价', core: true },
  { key: 'large', label: '大单位价', core: true },
  { key: 'updated', label: '更新时间', core: false },
]
const { isVisible: isVisibleCust, toggleCol: toggleColCust, resetCols: resetColsCust } =
  useColSettings('price-channels-cust', COLS_CUST)

const COLS_MATRIX = [
  { key: 'prod', label: '商品', core: true },
  { key: 'barcode', label: '条码', core: false },
  { key: 'extcode', label: '该渠道商品编码', core: false },
  { key: 'price', label: '该渠道价格', core: true },
  { key: 'status', label: '状态', core: true },
]
const { isVisible: isVisibleMatrix, toggleCol: toggleColMatrix, resetCols: resetColsMatrix } =
  useColSettings('price-channels-matrix', COLS_MATRIX)
// 渠道价矩阵表空态行的 colspan 必须跟着可见列数走。
const mxColspan = computed(() => 1 + COLS_MATRIX.filter(c => isVisibleMatrix(c.key)).length)
/* v713：`channelsAll` = 接口全量（后端 `list_price_channels(include_inactive=True)` 默认给全量，
   停用渠道**仍然可见、可以再启用回来**，不存在"停用即失踪"）；`channels` = 渲染视图。 */
const channelsAll = ref([])
const {
  showInactive: showInactiveCh,
  inactiveCount: inactiveChCount,
  list: channels,
} = useInactiveFilter(channelsAll)
const stat = ref({})
const used = ref({})
const srcOptions = ref({ price_sources: [], code_sources: [], kinds: [] })

/* ---------------- 渠道字典 ---------------- */

const SRC_FALLBACK = {
  products_factory: '用商品档案的进价',
  products_dist: '用商品档案的分销价',
  products_code: '用商品档案的厂家编码',
  matrix: '本渠道单独维护',
  none: '不需要',
}

function srcLabel(v) {
  const all = [...(srcOptions.value.price_sources || []), ...(srcOptions.value.code_sources || [])]
  const hit = all.find(o => o.value === v)
  return hit ? hit.label : (SRC_FALLBACK[v] || v || '—')
}

function hintOf(group, v) {
  const hit = (srcOptions.value[group] || []).find(o => o.value === v)
  return hit ? hit.hint : ''
}

async function load() {
  loading.value = true
  try {
    const r = await priceChannelApi.list()
    channelsAll.value = r.channels || []
    stat.value = r.summary || {}
    used.value = r.used || {}
  } catch (e) {
    toast(e.message || '加载渠道失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadSources() {
  try {
    srcOptions.value = await priceChannelApi.sources()
  } catch (e) {
    /* 枚举拉不到不阻塞页面：下拉回退到默认选项 */
  }
}

/* ---------------- 新建 / 编辑 ---------------- */

const fmOpen = ref(false)
const fmEdit = ref(null)
const fmBusy = ref(false)
const fmErr = ref('')
const fm = ref({ name: '', col_prefix: '', price_source: 'matrix', code_source: 'matrix', note: '' })

function openNew() {
  fmEdit.value = null
  fmErr.value = ''
  fm.value = { name: '', col_prefix: '', price_source: 'matrix', code_source: 'matrix', note: '' }
  fmOpen.value = true
}

function openEdit(c) {
  fmEdit.value = c
  fmErr.value = ''
  fm.value = {
    name: c.name, col_prefix: c.col_prefix || '',
    price_source: c.price_source || 'matrix',
    code_source: c.code_source || 'matrix', note: c.note || '',
  }
  fmOpen.value = true
}

async function saveChannel() {
  fmBusy.value = true
  fmErr.value = ''
  try {
    const body = { ...fm.value }
    if (fmEdit.value) await priceChannelApi.update(fmEdit.value.id, body)
    else await priceChannelApi.create(body)
    toast(fmEdit.value ? '渠道已更新' : '渠道已新建', 'ok')
    fmOpen.value = false
    await load()
  } catch (e) {
    fmErr.value = e.message || '保存失败'
  } finally {
    fmBusy.value = false
  }
}

async function makeDefault(c) {
  try {
    await priceChannelApi.setDefault(c.id)
    toast(`已把「${c.name}」设为默认渠道`, 'ok')
    await load()
  } catch (e) {
    toast(e.message || '设置失败', 'err')
  }
}

async function toggleActive(c) {
  try {
    await priceChannelApi.update(c.id, { is_active: c.is_active ? 0 : 1 })
    toast(c.is_active ? `「${c.name}」已停用` : `「${c.name}」已启用`, 'ok')
    await load()
  } catch (e) {
    toast(e.message || '操作失败', 'err')
  }
}

async function removeOne(c) {
  const n = used.value[c.id] || 0
  const tip = n
    ? `「${c.name}」已被 ${n} 个报单对象使用，删除会被拒绝。`
    : `确定删除「${c.name}」？它下面已录的价格/编码会一起删掉，不可恢复。`
  if (!await confirm(tip + '\n\n确定继续吗？')) return
  try {
    const r = await priceChannelApi.remove(c.id)
    toast(`已删除「${c.name}」` + (r.matrix_rows_removed ? `，连带清掉 ${r.matrix_rows_removed} 行价格` : ''), 'ok')
    await load()
  } catch (e) {
    toast(e.message || '删除失败', 'err')
  }
}

/* ---------------- 价格矩阵 ---------------- */

const mxOpen = ref(false)
const mxChannel = ref({})
const mxRows = ref([])
const mxEdit = ref({})
const mxDirty = ref({})
const mxKw = ref('')
const mxTotal = ref(0)
const mxOffset = ref(0)
const mxLimit = ref(50)
const mxLoading = ref(false)
const mxBusy = ref(false)
const mxSummary = ref({})

const dirtyCount = computed(() => Object.keys(mxDirty.value).length)
const mxPageFrom = computed(() => (mxTotal.value ? mxOffset.value + 1 : 0))
const mxPageTo = computed(() => Math.min(mxOffset.value + mxRows.value.length, mxTotal.value))

function openMatrix(c) {
  mxChannel.value = c
  mxKw.value = ''
  mxOpen.value = true
  loadMatrix(0)
}

function touch(id) {
  mxDirty.value = { ...mxDirty.value, [id]: true }
}

async function loadMatrix(offset = 0) {
  mxLoading.value = true
  mxOffset.value = Math.max(0, offset)
  try {
    const r = await priceChannelApi.matrix(mxChannel.value.id, {
      keyword: mxKw.value, offset: mxOffset.value, limit: mxLimit.value,
    })
    mxRows.value = r.items || []
    mxTotal.value = r.total || 0
    mxSummary.value = r.summary || {}
    const e = {}
    for (const it of mxRows.value) {
      e[it.id] = { external_code: it.external_code || '', price: it.price ? String(it.price) : '' }
    }
    mxEdit.value = e
    mxDirty.value = {}
  } catch (e) {
    toast(e.message || '加载商品失败', 'err')
  } finally {
    mxLoading.value = false
  }
}

async function saveMatrix() {
  const items = Object.keys(mxDirty.value).map(id => ({
    product_id: Number(id),
    external_code: mxEdit.value[id].external_code,
    price: mxEdit.value[id].price,
  }))
  if (!items.length) return
  mxBusy.value = true
  try {
    const r = await priceChannelApi.saveMatrix(mxChannel.value.id, items)
    let msg = `已写 ${r.updated} 行（价 ${r.prices_written} 个、编码 ${r.codes_written} 个）`
    if (r.skipped) msg += `，跳过 ${r.skipped} 行空值`
    toast(msg, 'ok')
    await loadMatrix(mxOffset.value)
    await load()
  } catch (e) {
    toast(e.message || '保存失败', 'err')
  } finally {
    mxBusy.value = false
  }
}

/* ---------------- 客户专属价（v228） ---------------- */

const cpRows = ref([])
/* 🔴 v726：初值 `true` —— `onMounted` 末尾必然调 `loadCustPrices(0)`（有意不 await，
   以不拖慢渠道列表），但首次渲染发生在 onMounted 之前 ⇒ 取 `false` 会先闪一帧
   「没有客户专属价」的假结论。 */
const cpLoading = ref(true)
const cpBusy = ref(false)
const cpKw = ref('')
const cpOnlyPriced = ref(false)
const cpOffset = ref(0)
const cpLimit = ref(30)
const cpTotal = ref(0)
const cpSummary = ref({})
const cpEdit = ref({})
const cpDirty = ref({})
/* 用户点了「恢复自动」的档：`{ _k: { medium_unit_price: true } }`。
   🔴 为什么需要它：输入框清空 ≠ 清掉库里的价 —— 空值在提交时被当作「不动这一档」跳过
   （`saveCustPrices` 的既有语义，也是 v228 修掉"整行 REPLACE 清零"后的正确行为）。
   所以「把已有的手工价改回自动」必须**显式写 0**，不能靠清空输入框。 */
const cpCleared = ref({})

const cpTemplateUrl = custPriceApi.templateUrl()
const cpDirtyCount = computed(() => Object.keys(cpDirty.value).length)
const cpPageFrom = computed(() => (cpTotal.value ? cpOffset.value + 1 : 0))
const cpPageTo = computed(() => Math.min(cpOffset.value + cpLimit.value, cpTotal.value))

function fmtDay(s) {
  const t = String(s || '').trim()
  return t ? t.slice(0, 10) : '—'
}

/* ---- 三档价联动（v229）：中/大单位价由小单位价 × 商品换算比「反推」 ----

   🔴 口径必须与后端逐字一致 —— `domain/pricing_engine._get_standard_price()`（:337）
      与 `db/queries/sales.py::_cp_auto_unit()` 都是 `round(小单位价 × ratio, 2)`。
      Python 的 `round()` 是**银行家舍入**（.5 取偶），JS `Math.round()` 是四舍五入，
      在 `.xx5` 边界上会差 0.01（界面显示 2.68、系统实算 2.67）⇒ 这里实现同款 pyRound。

      界面上算出的自动值只是**预告**：真正下单取价由后端算，保存后以后端返回值为准。

   🔴 为什么不是「三档各填各的」：用户口径原话「中单位/大单位价可以用小单位价反推呀，
      它们之间的价是联动的」。实证 —— 生产 93 个同时有分销价/厂价的商品里 **88 个**严格命中
      `大单位价 = 小单位价 × 换算数 × 0.9`（0.9 是厂价特有的整箱折扣，属厂价链）。
      所以中/大两档**留空即可**：库里的 0 会被定价引擎当成「没有专属价」而退回按换算比推算
      （`_check_customer_price`：专属档 > 0 优先，否则 `price × ratio`）。
      只有真实存在非等比例外价（实测有 0.81 = 两重折扣的样本）才需要手工覆盖。 */

/** 与 Python `round(v, n)` 同款（含 .5 取偶）。 */
function pyRound(v, n = 2) {
  const m = Math.pow(10, n)
  const x = v * m
  const f = Math.floor(x)
  if (Math.abs((x - f) - 0.5) < 1e-9) return (f % 2 === 0 ? f : f + 1) / m
  return Math.round(x) / m
}

/** 换算比 / 价格列的宽松取数。库里的 `medium_ratio` 可能是**空串**（两级商品没有中单位，
    实测 272 行）或 text 型空串，`Number('')` 是 0 所以安全；这里再挡住 null / 非数字串。 */
function cpNum(v) {
  if (v == null || v === '') return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** 这个商品有没有这一档单位 —— 决定要不要显示输入框。
    判据用**换算比**（定价引擎真正用的那个），不用 `medium_unit` 名字。
    实测两者一致（99 个三级商品既有单位名也有 ratio），但 ratio 才是算价依据。 */
function cpHasUnit(r, level) {
  return level === 'medium' ? cpNum(r.medium_ratio) > 0 : cpNum(r.large_ratio) > 0
}

/** 推算基准 = 小单位价。**优先取「正在编辑但还没保存」的输入框**，这样用户改小单位价时
    中/大的自动值会即时跟着变；输入框为空则退回库里已有的小单位价。 */
function cpBaseOf(r) {
  const e = cpEdit.value[r._k] || {}
  const s = String(e.price == null ? '' : e.price).trim()
  if (s !== '') {
    const n = Number(s)
    if (Number.isFinite(n) && n > 0) return n
  }
  return cpNum(r.small_unit_price) || cpNum(r.price)
}

/** 该档的自动推算值。推不出返回 `null` ⇒ 界面显示「留空即自动」而不是一个假的 0。 */
function cpAutoOf(r, level) {
  if (level === 'small') return null
  const field = level === 'medium' ? 'medium_unit_price' : 'large_unit_price'
  if (cpHand(r, field)) return null       // 手工填了 → 不再提示自动值
  if (cpClearedOf(r, field)) return null  // 点了「恢复自动」→ 回到未填状态
  const base = cpBaseOf(r)
  const ratio = cpNum(level === 'medium' ? r.medium_ratio : r.large_ratio)
  if (!(base > 0) || !(ratio > 0)) return null
  return pyRound(base * ratio, 2)
}

/** 输入框的 placeholder：中/大档直接显示算出来的价，用户一眼看到「不用填」。 */
function cpPh(r, level) {
  if (level === 'small') return '留空不动'
  const v = cpAutoOf(r, level)
  return v == null ? '留空即自动' : String(v)
}

async function loadCustPrices(offset = 0) {
  cpLoading.value = true
  cpOffset.value = Math.max(0, offset)
  try {
    const r = await custPriceApi.list({
      keyword: cpKw.value,
      onlyPriced: cpOnlyPriced.value ? '1' : '',
      offset: cpOffset.value,
      limit: cpLimit.value,
    })
    cpRows.value = (r.items || []).map(it => ({ ...it, _k: it.customer_id + '-' + it.product_id }))
    cpTotal.value = r.total || 0
    cpSummary.value = r.summary || {}
    const e = {}
    for (const it of cpRows.value) {
      e[it._k] = {
        price: it.price ? String(it.price) : '',
        medium_unit_price: it.medium_unit_price ? String(it.medium_unit_price) : '',
        large_unit_price: it.large_unit_price ? String(it.large_unit_price) : '',
      }
    }
    cpEdit.value = e
    cpDirty.value = {}
    cpCleared.value = {}
  } catch (e) {
    toast(e.message || '加载客户专属价失败', 'err')
  } finally {
    cpLoading.value = false
  }
}

function cpSearch() { loadCustPrices(0) }

/** 这一格的输入框里有没有用户填的值（空串 = 没填 = 提交时跳过这一档）。 */
function cpHasInput(r, field) {
  const e = cpEdit.value[r._k] || {}
  return String(e[field] == null ? '' : e[field]).trim() !== ''
}

/** 该档被**手工**填了值（区别于「恢复自动」标记出来的空）。 */
function cpHand(r, field) {
  return cpHasInput(r, field) && !cpClearedOf(r, field)
}

/** 该档被标了「恢复自动」⇒ 提交时显式写 0（见 `cpCleared` 的说明）。 */
function cpClearedOf(r, field) {
  const c = cpCleared.value[r._k]
  return !!(c && c[field])
}

/** 清除某一档的手工价，改回按换算比自动计算。 */
function cpRestoreAuto(r, field) {
  const e = cpEdit.value[r._k]
  if (e) e[field] = ''
  cpCleared.value = {
    ...cpCleared.value,
    [r._k]: Object.assign({}, cpCleared.value[r._k] || {}, { [field]: true }),
  }
  // 直接标脏，**不要**走 cpTouch —— 它会把刚设的「恢复自动」标记清掉（那是给手工输入用的）
  cpDirty.value = { ...cpDirty.value, [r._k]: true }
}

function cpTouch(k, field) {
  cpDirty.value = { ...cpDirty.value, [k]: true }
  // 用户重新手输 ⇒ 取消这一格的「恢复自动」标记，否则会把手工值提交成 0
  if (field) {
    const c = cpCleared.value[k]
    if (c && c[field]) {
      const nc = Object.assign({}, c)
      delete nc[field]
      cpCleared.value = { ...cpCleared.value, [k]: nc }
    }
  }
}

async function saveCustPrices() {
  const keys = Object.keys(cpDirty.value)
  if (!keys.length) return
  const byKey = {}
  for (const r of cpRows.value) byKey[r._k] = r
  const jobs = []
  const skipped = []
  for (const k of keys) {
    const r = byKey[k]
    if (!r) continue
    const e = cpEdit.value[k] || {}
    const cleared = cpCleared.value[k] || {}
    const body = { customer_id: r.customer_id, product_id: r.product_id }
    let any = false, invalid = false, autoN = 0
    for (const field of ['price', 'medium_unit_price', 'large_unit_price']) {
      if (cleared[field]) {
        // 「恢复自动」⇒ **显式写 0**。清空输入框做不到这件事 —— 空值在下面被当作
        // 「不动这一档」跳过，库里的手工价会留下来。写 0 后定价引擎才回退到按换算比推算。
        body[field] = 0
        any = true
        autoN++
        continue
      }
      const s = String(e[field] == null ? '' : e[field]).trim()
      if (s === '') continue // 🔴 留空 = 不动这一档（后端只覆盖传进去的列，不会清零）
      const n = Number(s)
      if (!Number.isFinite(n) || n < 0) { invalid = true; break }
      body[field] = n
      any = true
    }
    if (invalid || !any) { skipped.push(k); continue }
    jobs.push(custPriceApi.save(body).then(res => ({ res, autoN })))
  }
  if (!jobs.length) {
    toast('没有可保存的改动（价格要填非负数字；留空表示不动）', 'err')
    return
  }
  cpBusy.value = true
  try {
    const rs = await Promise.allSettled(jobs)
    const okN = rs.filter(x => x.status === 'fulfilled').length
    const failN = rs.length - okN
    const autoN = rs.reduce((s, x) => s + ((x.status === 'fulfilled' && x.value && x.value.autoN) || 0), 0)
    let msg = `已保存 ${okN} 行`
    if (autoN) msg += `，其中 ${autoN} 档改回自动计算`
    if (failN) msg += `，失败 ${failN} 行`
    if (skipped.length) msg += `，跳过 ${skipped.length} 行（没有任何一档填了值）`
    toast(msg, failN ? 'err' : 'ok')
    await loadCustPrices(cpOffset.value)
  } catch (e) {
    toast(e.message || '保存失败', 'err')
  } finally {
    cpBusy.value = false
  }
}

/* ---------------- 试算 ---------------- */

const mappings = ref([])
const allProducts = ref([])
const tryMapping = ref('0')
const tryProduct = ref('0')
const tryChannel = ref('0')
const tryKw = ref('')
const tryBusy = ref(false)
const tryResult = ref(null)

const tryProducts = computed(() => {
  const kw = tryKw.value.trim().toLowerCase()
  const list = allProducts.value
  if (!kw) return list.slice(0, 100)
  return list.filter(p =>
    (p.name || '').toLowerCase().includes(kw) || String(p.barcode || '').includes(kw)
  ).slice(0, 100)
})

function fmt(v) {
  const n = Number(v || 0)
  return n.toFixed(2)
}

async function runTry() {
  tryBusy.value = true
  tryResult.value = null
  try {
    tryResult.value = await priceChannelApi.resolve({
      productId: Number(tryProduct.value),
      mappingId: Number(tryMapping.value) || 0,
      channelId: Number(tryChannel.value) || 0,
    })
  } catch (e) {
    toast(e.message || '试算失败', 'err')
  } finally {
    tryBusy.value = false
  }
}

onMounted(async () => {
  await loadSources()
  await load()
  try {
    const m = await reportMappingApi.list({ include_inactive: 0 })
    mappings.value = Array.isArray(m) ? m : (m.items || m.mappings || [])
  } catch (e) { /* 报单对象拉不到不影响渠道维护 */ }
  try {
    const g = await productsApi.grid()
    allProducts.value = (g && (g.items || g.products)) || []
  } catch (e) { /* 商品拉不到只是试算不可用 */ }
  // 客户专属价是独立区块：**不 await** —— 它不该拖慢渠道列表的首屏
  // （内部已有 try/catch，不会产生未处理的 rejection）。
  loadCustPrices(0)
})
</script>

<style scoped>
/* v691：弹窗骨架统一由 components/Modal.vue 提供，本页只保留弹窗内排版 */
.pc-body{display:flex;flex-direction:column;gap:var(--sp-3)}
.pc-act{display:flex;gap:var(--sp-2);flex-wrap:wrap}
.pc-why{display:flex;gap:var(--sp-2);flex-wrap:wrap;align-items:baseline;margin:0 0 var(--sp-4);padding:var(--sp-h10) var(--sp-4);
  border-radius:var(--radius-sm);background:var(--bg2);border:1px solid var(--bd);font-size:var(--fs-sm);line-height:var(--lh-normal);color:var(--t2)}
.pc-why b{color:var(--t1);white-space:nowrap}
.pc-why>span b{color:var(--t1)}
.pc-empty{padding:26px;text-align:center;color:var(--t3);font-size:var(--fs-base)}

.pc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(258px,1fr));gap:var(--sp-3);margin-bottom:var(--sp-4)}
.pc-card{display:flex;flex-direction:column;border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--bg);
  padding:var(--sp-3) var(--sp-4);transition:border-color var(--dur-base),box-shadow var(--dur-base)}
.pc-card:hover{box-shadow:var(--shadow-sm)}
.pc-card.is-def{border-color:rgba(var(--p-rgb),.45);background:var(--p-bg)}
.pc-card.is-off{opacity:.6}
.pc-card-hd{display:flex;align-items:center;gap:var(--sp-2);margin-bottom:var(--sp-2);flex-wrap:wrap}
.pc-card-hd b{font-size:var(--fs-md);color:var(--t1)}
.pc-tag{font-size:var(--fs-xs);padding:1px var(--sp-h6);border-radius:var(--radius-2xs);border:1px solid var(--bd);color:var(--t2)}
.pc-tag.def{background:var(--p-solid);border-color:transparent;color:#fff}
.pc-tag.off{background:var(--bg2);color:var(--t3)}
.pc-card-bd{flex:1;display:flex;flex-direction:column;gap:var(--sp-1)}
.pc-ln{display:flex;justify-content:space-between;gap:var(--sp-h10);font-size:var(--fs-sm);line-height:var(--lh-normal)}
.pc-ln span{color:var(--t3);white-space:nowrap}
.pc-ln em{font-style:normal;color:var(--t1);text-align:right}
.pc-ln em.warn{color:var(--war)}
.pc-note{margin-top:var(--sp-h6);font-size:var(--fs-sm);color:var(--t3);line-height:var(--lh-normal)}
.pc-card-ft{display:flex;gap:var(--sp-h6);flex-wrap:wrap;margin-top:var(--sp-h10);padding-top:var(--sp-h10);border-top:1px solid var(--bd)}
.pc-danger{color:var(--dan)}
.pc-danger:hover{background:var(--dan-bg);color:var(--dan)}

.pc-sec{display:flex;flex-direction:column;gap:3px;margin-bottom:var(--sp-3)}
.pc-sec b{font-size:var(--fs-md);color:var(--t1)}
.pc-try-row{display:flex;gap:var(--sp-3);align-items:flex-end;flex-wrap:wrap}
.pc-f{display:flex;flex-direction:column;gap:var(--sp-1);font-size:var(--fs-sm);color:var(--t3);min-width:0;flex:1 1 190px}
.pc-f input,.pc-f select{height:32px;padding:0 var(--sp-h10);font-size:var(--fs-base);color:var(--t1);background:var(--bg);
  border:1px solid var(--bd);border-radius:var(--radius-sm)}
.pc-f input:focus,.pc-f select:focus{border-color:var(--p-dark)}
.pc-tip{font-style:normal;font-size:var(--fs-sm);color:var(--t3);line-height:var(--lh-normal)}
.pc-try-btn{flex:0 0 auto}
.pc-res{margin-top:var(--sp-4);padding:var(--sp-3) var(--sp-4);border-radius:var(--radius-sm);background:var(--bg2);border:1px solid var(--bd)}
.pc-res.bad{background:rgba(var(--war-rgb),.10);border-color:rgba(var(--war-rgb),.4)}
.pc-res-main{display:flex;align-items:baseline;gap:var(--sp-h10);flex-wrap:wrap}
.pc-res-k{font-size:var(--fs-sm);color:var(--t3)}
.pc-res-main b{font-size:var(--fs-xl);font-weight:600;color:var(--t1);font-variant-numeric:tabular-nums}
.pc-res.bad .pc-res-main b{font-size:var(--fs-md);color:var(--war)}
.pc-res-from{font-size:var(--fs-sm);color:var(--t2)}
.pc-res-sub{margin-top:var(--sp-h6);font-size:var(--fs-sm);color:var(--t2)}
.pc-res-warn{margin-top:var(--sp-h6);font-size:var(--fs-sm);color:var(--war);line-height:var(--lh-normal)}
.pc-res-hint{margin-top:var(--sp-3);font-size:var(--fs-sm);color:var(--t3)}

.pc-dirty{margin-right:auto;font-size:var(--fs-sm);color:var(--t2)}
.pc-err{font-size:var(--fs-sm);color:var(--dan);line-height:var(--lh-normal)}

.pc-mx-bar{display:flex;gap:var(--sp-2);align-items:center;flex-wrap:wrap}
.pc-mx-bar input{flex:1 1 220px;height:32px;padding:0 var(--sp-h10);font-size:var(--fs-base);background:var(--bg);
  color:var(--t1);border:1px solid var(--bd);border-radius:var(--radius-sm)}
.pc-mx-hint{font-size:var(--fs-sm);color:var(--t3)}
.pc-mx-note{padding:9px var(--sp-3);border-radius:var(--radius-xs);background:var(--bg2);border:1px solid var(--bd);
  font-size:var(--fs-sm);line-height:var(--lh-normal);color:var(--t2)}
.pc-mx-note b{color:var(--t1)}
.pc-tb{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}
.pc-tb th{text-align:left;font-weight:500;color:var(--t3);padding:7px var(--sp-2);border-bottom:1px solid var(--bd);white-space:nowrap}
.pc-tb td{padding:5px var(--sp-2);border-bottom:1px solid var(--border-subtle);vertical-align:middle}
/* v943（推广清单 B）：扫行定位时整行同色。规则排在 .dirty 之前 ⇒ 脏数据行的 td 级状态色压住悬停，不会被盖。 */
.pc-tb tbody tr:hover{background:var(--row-hover)}
.pc-tb tr.dirty td{background:rgba(var(--p-rgb),.07)}
.pc-tb tr.dirty td:first-child{box-shadow:inset 2px 0 0 var(--p-dark)}
.pc-name{color:var(--t1)}
.pc-spec{display:block;font-size:var(--fs-sm);color:var(--t3)}
.pc-mono{font-family:var(--font-mono,monospace);color:var(--t2)}
.pc-in{width:100%;height:28px;padding:0 var(--sp-2);font-size:var(--fs-sm);color:var(--t1);background:var(--bg);
  border:1px solid var(--bd);border-radius:var(--radius-xs);box-sizing:border-box}
.pc-in:focus{border-color:var(--p-dark)}
.pc-ok{color:var(--suc);font-size:var(--fs-sm)}
.pc-miss{color:var(--t3);font-size:var(--fs-sm)}
.pc-pager{display:flex;align-items:center;gap:var(--sp-h10);font-size:var(--fs-sm);color:var(--t2)}
.pc-pager .btn{margin:0}

/* v228 客户专属价：与「渠道价」互补的独立区块 */
.pc-cust{padding:var(--sp-5);margin-top:var(--sp-4)}
.pc-cust .pc-tb{margin-top:var(--sp-h2)}
.pc-cust-sum{margin:var(--sp-h10) 0 var(--sp-h6);line-height:var(--lh-loose)}
.pc-cust-sum b{color:var(--t1);font-weight:600}
.pc-cust-sum b.warn{color:var(--war)}
.pc-ck{display:inline-flex;align-items:center;gap:5px;font-size:var(--fs-sm);color:var(--t2);
  cursor:pointer;user-select:none;white-space:nowrap}
/* 🔴 必须覆盖上面 `.pc-mx-bar input` 的 `flex:1 1 220px; height:32px`
   —— 否则「只看有价的」复选框会被拉成 220px 宽 32px 高（后代选择器会命中它）。 */
.pc-ck input{flex:0 0 auto;width:14px;height:14px;padding:0;margin:0;border:none;background:none}
.pc-empty-sub{margin-top:var(--sp-h6);font-size:var(--fs-sm);color:var(--t3);line-height:var(--lh-normal)}

/* v229：三档价联动 —— 每个价格格 = 输入框 + 单位名 + 「自动 / 手工」标记。
   中/大两档的输入框 placeholder 直接显示按换算比算出来的价，用户一眼看到「不用填」。 */
.pc-cust .pc-px{min-width:104px}
.pc-cust .pc-px-u{display:block;margin-top:var(--sp-h2);font-size:var(--fs-xs);color:var(--t3);
  line-height:var(--lh-tight);white-space:nowrap}
.pc-cust .pc-flag{margin-left:var(--sp-1);font-size:var(--fs-xs)}
.pc-cust .pc-flag.hand{color:var(--war);font-weight:600}
.pc-cust .pc-flag.auto{color:var(--t3);font-weight:400}
/* 没有这一档单位的商品（实测 263 个两级商品没有中单位）—— 明说「无」，不给假输入框 */
.pc-cust .pc-na{font-size:var(--fs-sm);color:var(--t3)}
/* 「恢复自动」是个**可点的操作**（清手工价、改回按换算比算），字号比旁边只读的
   单位名/标记略大，否则在真机上小到看不见（v229 实测：10.5px 在整页截图里几乎认不出）。 */
.pc-cust .pc-clear{display:block;margin-top:var(--sp-h2);padding:0;border:0;background:none;
  font-size:var(--fs-sm);color:var(--p-ink);cursor:pointer;text-decoration:underline}
.pc-cust .pc-clear:hover{opacity:.75}
</style>
