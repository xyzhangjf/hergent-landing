<template>
  <!--
    舟谱「客户档案」页高保真复刻（UI 演示，静态数据）。
    🔴 这是**独立复刻页**，路由挂在顶层（不经 Shell），自带舟谱式顶栏 + 左侧主导航，
       不触碰 CustomerArchive.vue 的任何业务逻辑 / 接口 / 权限。
    📐 规范对齐（冲突时以规范为准）：
       · 颜色一律 token：舟谱深蓝顶栏 → 品牌青绿 --p-dark；蓝色客户名链接 → --p-ink；
         舟谱浅蓝选中行 → --row-selected（规范里正是「借鉴舟谱选中层级、换我们青绿」的 token）。
       · 图标一律 <Icon>；按钮/输入复用全局 .btn/.input；间距/圆角/字级走 --sp/--radius/--fs。
  -->
  <div class="zp-root">
    <!-- ① 顶部全局栏 -->
    <header class="zp-topbar">
      <div class="zp-brand">
        <span class="zp-logo"><Icon name="grid" :size="18" /></span>
        <span class="zp-brand-txt">舟谱云管家</span>
        <span class="zp-edition">专业版</span>
      </div>
      <div class="zp-top-mid">
        <button class="zp-docBtn" type="button">查七日单据 <Icon name="list" :size="14" /></button>
        <label class="zp-globalSearch">
          <Icon name="search" :size="14" />
          <input v-model="globalNo" aria-label="输入单号模糊查询" placeholder="输入单号模糊查询" />
        </label>
        <button class="zp-adv" type="button">高级查询</button>
      </div>
      <div class="zp-top-right">
        <button class="zp-tb" type="button"><Icon name="audit" :size="16" /><span>审批</span><i class="zp-badge">3</i></button>
        <button class="zp-tb" type="button"><Icon name="message" :size="16" /><span>消息</span></button>
        <span class="zp-top-sep"></span>
        <button class="zp-tb" type="button"><Icon name="import" :size="16" /><span>导出/导入</span></button>
        <button class="zp-user" type="button"><span class="zp-avatar"><Icon name="users" :size="14" /></span><span>张俊*</span></button>
      </div>
    </header>

    <div class="zp-body">
      <!-- ② 左侧主导航 -->
      <nav class="zp-sidenav" aria-label="主菜单">
        <button v-for="m in mainNav" :key="m.label" class="zp-nav-item"
                :class="{ on: m.label === '档案管理' }" type="button" :title="m.label"
                @click="onNav(m.label)">
          <Icon :name="m.icon" :size="18" />
          <span>{{ m.label }}</span>
          <em v-if="m.corner" class="zp-corner">{{ m.corner }}</em>
          <Icon class="zp-nav-arrow" name="list" :size="14" />
        </button>
      </nav>

      <!-- ③ 内容区 -->
      <main class="zp-main">
        <!-- 页签条 -->
        <div class="zp-tabbar">
          <button class="zp-tabbar-ic" type="button" aria-label="折叠菜单"><Icon name="list" :size="16" /></button>
          <button class="zp-tabbar-ic" type="button" aria-label="首页"><Icon name="store" :size="16" /></button>
          <div class="zp-tabs" role="tablist">
            <div v-for="t in pageTabs" :key="t" class="zp-tab" :class="{ on: t === activeTab }"
                 role="tab" :aria-selected="t === activeTab" @click="activeTab = t">
              <Icon name="refresh" :size="14" class="zp-tab-refresh" />
              <span>{{ t }}</span>
              <button class="zp-tab-x" type="button" :aria-label="'关闭' + t" @click.stop="closeTab(t)">
                <Icon name="close" :size="14" />
              </button>
            </div>
          </div>
        </div>

        <!-- 筛选区 -->
        <section class="zp-filter card" aria-label="筛选条件">
          <div class="zp-frow">
            <span class="zp-flabel">创建时间</span>
            <div class="zp-seg" role="group" aria-label="创建时间">
              <button v-for="d in createRange" :key="d" type="button" :class="{ on: timeRange === d }"
                      @click="timeRange = d">{{ d }}</button>
            </div>
            <input v-model="dateFrom" class="input zp-date" type="date" aria-label="开始日期" />
            <span class="zp-tilde">~</span>
            <input v-model="dateTo" class="input zp-date" type="date" aria-label="结束日期" />
            <input v-model="keyword" class="input zp-kw" aria-label="按名称/编码/电话/地址/备注搜索"
                   placeholder="按名称/编码/电话/地址/备注1/备注2进行搜索" />
            <span class="zp-flabel">状态:</span>
            <select v-model="status" class="input zp-sel" aria-label="状态">
              <option>正常</option><option>停用</option><option>全部</option>
            </select>
            <span class="zp-flabel">结算单位:</span>
            <select v-model="settleUnit" class="input zp-sel" aria-label="结算单位">
              <option value="">请选择</option><option>现结</option><option>月结</option>
            </select>
            <button class="zp-searchIc" type="button" aria-label="按筛选查询" @click="onQuery"><Icon name="search" :size="16" /></button>
          </div>
          <div class="zp-frow">
            <span class="zp-flabel">片区:</span>
            <select v-model="f.area" class="input zp-sel2" aria-label="片区"><option value="">请选择</option><option v-for="a in areas" :key="a">{{ a }}</option></select>
            <span class="zp-flabel">渠道:</span>
            <select v-model="f.channel" class="input zp-sel2" aria-label="渠道"><option value="">请选择</option><option v-for="c in channels" :key="c">{{ c }}</option></select>
            <span class="zp-flabel">等级:</span>
            <select v-model="f.level" class="input zp-sel2" aria-label="等级"><option value="">请选择</option><option>A</option><option>B</option><option>C</option></select>
            <span class="zp-flabel">合作深度:</span>
            <select v-model="f.depth" class="input zp-sel2" aria-label="合作深度"><option value="">请选择</option><option>深度</option><option>一般</option></select>
            <span class="zp-flabel">专属员工:</span>
            <select v-model="f.owner" class="input zp-sel2" aria-label="专属员工"><option value="">请选择</option><option v-for="s in staff" :key="s">{{ s }}</option></select>
          </div>
          <div class="zp-frow">
            <span class="zp-flabel">服务员工:</span>
            <select v-model="f.serv" class="input zp-sel2" aria-label="服务员工"><option value="">请选择</option><option v-for="s in staff" :key="s">{{ s }}</option></select>
            <span class="zp-flabel">线路:</span>
            <select v-model="f.line" class="input zp-sel2" aria-label="线路"><option value="">请选择</option></select>
            <span class="zp-flabel">配送线路:</span>
            <select v-model="f.dline" class="input zp-sel2" aria-label="配送线路"><option value="">请选择</option></select>
            <span class="zp-flabel">结算方式:</span>
            <select v-model="f.pay" class="input zp-sel2" aria-label="结算方式"><option value="">请选择</option><option>现结</option><option>赊账</option></select>
            <span class="zp-flabel">店管家状态:</span>
            <select v-model="f.mgr" class="input zp-sel2" aria-label="店管家状态"><option value="">请选择</option></select>
          </div>
          <div class="zp-frow">
            <span class="zp-flabel">门店坐标定位:</span>
            <select v-model="f.geo" class="input zp-sel2" aria-label="门店坐标定位"><option value="">请选择</option><option>已定位</option><option>未定位</option></select>
            <span class="zp-flabel">是否自动核销:</span>
            <select v-model="f.auto" class="input zp-sel2" aria-label="是否自动核销"><option value="">请选择</option><option>是</option><option>否</option></select>
            <button class="zp-linkbtn" type="button" @click="customTagOpen = !customTagOpen">自定义标签筛选</button>
            <div class="zp-factions">
              <button class="btn btn-primary btn-sm" type="button" :disabled="querying" @click="onQuery">
                <Icon v-if="querying" name="loader" :size="14" class="zp-spin" />
                {{ querying ? '查询中…' : '查询' }}
              </button>
              <button class="btn btn-ghost btn-sm" type="button" @click="onReset">重置</button>
            </div>
          </div>
        </section>

        <!-- 主体：片区树 + 列表 -->
        <section class="zp-work">
          <aside class="zp-tree" aria-label="客户片区">
            <div class="zp-tree-hd">
              <b>客户片区</b>
              <span class="zp-tree-hd-ops">
                <button type="button" @click="treeTip('添加片区')">添加</button>
                <button type="button" @click="treeTip('修改片区')">修改</button>
                <button type="button" @click="treeTip('删除片区')">删除</button>
              </span>
            </div>
            <div class="zp-tree-bar">
              <span :class="{ on: selectedArea === '全部' }" @click="selectedArea = '全部'">全部</span>
              <button type="button" @click="treeCollapsed = !treeCollapsed">{{ treeCollapsed ? '展开' : '收起' }}</button>
            </div>
            <ul v-show="!treeCollapsed" class="zp-tree-list">
              <li v-for="a in areaTree" :key="a.name">
                <div class="zp-tree-node" :class="{ on: selectedArea === a.name, parent: !!a.children }"
                     @click="selectedArea = a.name">
                  <span class="zp-tree-caret">{{ a.children ? '▾' : '' }}</span>{{ a.name }}
                </div>
                <ul v-if="a.children && selectedArea !== '未分配片区'" class="zp-tree-sub">
                  <li v-for="c in a.children" :key="c"
                      :class="{ on: selectedArea === c }" @click="selectedArea = c">{{ c }}</li>
                </ul>
              </li>
            </ul>
          </aside>

          <div class="zp-list">
            <div class="zp-list-hd">
              <div class="zp-viewseg" role="group" aria-label="视图切换">
                <button type="button" :class="{ on: view === 'list' }" @click="view = 'list'">列表显示</button>
                <button type="button" :class="{ on: view === 'map' }" @click="view = 'map'">地图显示</button>
              </div>
              <div class="zp-list-actions">
                <button class="btn btn-ghost btn-sm" type="button"><Icon name="import" :size="14" />导入</button>
                <button class="btn btn-ghost btn-sm" type="button" aria-label="更多"><Icon name="list" :size="14" /></button>
              </div>
            </div>

            <!-- 表格 -->
            <div v-if="view === 'list'" class="zp-tbl-wrap">
              <table class="zp-tbl">
                <thead>
                  <tr>
                    <th class="zp-col-chk"><input type="checkbox" :checked="allChecked" aria-label="全选" @change="toggleAll" /></th>
                    <th class="zp-col-gear"><Icon name="settings" :size="14" /></th>
                    <th class="zp-col-no">序号</th>
                    <th v-for="c in columns" :key="c.key" :style="{ width: c.w }">
                      {{ c.label }}
                      <Icon v-if="c.sort" name="sort" :size="14" class="zp-sort" />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(r, i) in pagedRows" :key="r.no" :class="{ on: selectedRow === r.no }"
                      @click="selectedRow = r.no">
                    <td class="zp-col-chk"><input type="checkbox" :checked="checked.has(r.no)" aria-label="'选择' + r.name" @click.stop="toggleOne(r.no)" /></td>
                    <td class="zp-col-gear"><button type="button" class="zp-rowgear" aria-label="列设置" @click.stop><Icon name="settings" :size="14" /></button></td>
                    <td class="zp-col-no">{{ (page - 1) * pageSize + i + 1 }}</td>
                    <td class="zp-name"><a href="javascript:void(0)" @click.stop>{{ r.name }}</a></td>
                    <td>{{ r.code }}</td>
                    <td>{{ r.boss }}</td>
                    <td>{{ r.phone }}</td>
                    <td class="zp-addr" :title="r.addr">{{ r.addr }}</td>
                    <td>{{ r.area }}</td>
                  </tr>
                </tbody>
              </table>
              <div class="zp-pager">
                <span>共 {{ rows.length }} 条</span>
                <button class="btn btn-ghost btn-sm" type="button" :disabled="page === 1" @click="page--">上一页</button>
                <span class="zp-pageNow">{{ page }} / {{ totalPages }}</span>
                <button class="btn btn-ghost btn-sm" type="button" :disabled="page >= totalPages" @click="page++">下一页</button>
              </div>
            </div>
            <div v-else class="zp-mapempty">
              <Icon name="target" :size="22" />
              <p>地图显示（复刻占位）</p>
              <span>按片区串联客户、地图打点为后续阶段能力</span>
            </div>
          </div>
        </section>
      </main>
    </div>

    <!-- 轻提示 -->
    <transition name="zp-fade">
      <div v-if="toast" class="zp-toast">{{ toast }}</div>
    </transition>
  </div>
</template>

<script setup>
import { ref, reactive, computed } from 'vue'
import Icon from '../components/Icon.vue'

// ——— 顶栏 / 导航 / 页签（静态，纯 UI）———
const globalNo = ref('')
const mainNav = [
  { label: '常用功能', icon: 'grid' },
  { label: '档案管理', icon: 'book' },
  { label: '采购管理', icon: 'package' },
  { label: '仓配管理', icon: 'store' },
  { label: '资金管理', icon: 'coins' },
  { label: '财务管理', icon: 'receipt' },
  { label: '对账助手', icon: 'audit' },
  { label: '市场营销', icon: 'target' },
  { label: '员工考核', icon: 'users' },
  { label: '数据报表', icon: 'bars' },
  { label: '应用中心', icon: 'sparkle', corner: '特价版' },
  { label: '设置', icon: 'settings' }
]
const pageTabs = ref(['客户标签', '客户档案', '创建客户'])
const activeTab = ref('客户档案')

// ——— 筛选 ———
const createRange = ['全部', '今', '昨', '近30天']
const timeRange = ref('全部')
const dateFrom = ref('')
const dateTo = ref('')
const keyword = ref('')
const status = ref('正常')
const settleUnit = ref('')
const querying = ref(false)
const customTagOpen = ref(false)
const areas = ['襄阳市内', '老河口', '南漳', '谷城']
const channels = ['商超', '便利店', '餐饮', '学校']
const staff = ['程欢欢', '刘小顶', '柏万红']
const f = reactive({ area: '', channel: '', level: '', depth: '', owner: '', serv: '', line: '', dline: '', pay: '', mgr: '', geo: '', auto: '' })

// ——— 片区树 ———
const areaTree = [
  { name: '襄阳市内', children: ['襄阳', '樊城', '襄州', '二汽', '老河口', '南漳', '谷城'] },
  { name: '未分配片区', children: null }
]
const selectedArea = ref('全部')
const treeCollapsed = ref(false)

// ——— 列表 ———
const view = ref('list')
const columns = [
  { key: 'name', label: '客户名称', w: '190px', sort: true },
  { key: 'code', label: '客户编码', w: '110px', sort: true },
  { key: 'boss', label: '老板名称', w: '96px' },
  { key: 'phone', label: '老板电话', w: '120px' },
  { key: 'addr', label: '客户地址', w: '260px' },
  { key: 'area', label: '片区', w: '80px' }
]
const rows = ref([
  { no: 1, name: '维也纳二汽店', code: '', boss: '李总', phone: '1527109112', addr: '', area: '二汽' },
  { no: 2, name: '同济医院超市', code: '', boss: '李双', phone: '18327552587', addr: '东津镇楚山路襄阳市中心医院(东津院区)内…', area: '襄州' },
  { no: 3, name: '吃货基地（板桥店）JM', code: '', boss: '张', phone: '18986350946', addr: '', area: '襄城' },
  { no: 4, name: '吃货基地襄职店JM', code: '', boss: '张', phone: '16769544', addr: '隆中街道卧龙路襄阳新宾馆(隆中大道…', area: '襄城' },
  { no: 5, name: '楚才中学', code: '', boss: '张', phone: '18971791333', addr: '', area: '襄城' },
  { no: 6, name: '美家源超市', code: '', boss: '李', phone: '13945664', addr: '真武山街道檀溪路137号檀溪新居内,马跃檀…', area: '襄城' },
  { no: 7, name: '吃货基地（襄阳新城店）JM', code: '', boss: '张店长', phone: '15872290969', addr: '张湾街道卧龙路襄阳新城内,湖北众合联诚…', area: '襄州' },
  { no: 8, name: '吃货基地文理学院卧龙校区（尹…', code: '', boss: '李老板', phone: '1832754857', addr: '', area: '襄城' },
  { no: 9, name: '吃货基地（檀龙国际店）JM', code: '', boss: '张', phone: '13678464614', addr: '檀溪街道双湖路骊龙国际内,甜润生鲜生活…', area: '襄城' },
  { no: 10, name: '吃货基地（麒麟中学）JM', code: '', boss: '刘', phone: '13649975587', addr: '檀溪街道檀南路麒麟家园内,翼风旺…', area: '襄城' }
])
const selectedRow = ref(1)
const checked = ref(new Set([1]))
const page = ref(1)
const pageSize = 10
const totalPages = computed(() => Math.max(1, Math.ceil(rows.value.length / pageSize)))
const pagedRows = computed(() => rows.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const allChecked = computed(() => pagedRows.value.length > 0 && pagedRows.value.every(r => checked.value.has(r.no)))

const toast = ref('')
let toastTimer = null
function say(msg) {
  toast.value = msg
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = '' }, 1800)
}
function onNav(label) { say('复刻演示：' + label + '（未接业务）') }
function closeTab(t) {
  const i = pageTabs.value.indexOf(t)
  if (i >= 0) pageTabs.value.splice(i, 1)
}
function treeTip(msg) { say('复刻演示：' + msg + '（未接业务）') }
function toggleAll(e) {
  const next = new Set(checked.value)
  pagedRows.value.forEach(r => e.target.checked ? next.add(r.no) : next.delete(r.no))
  checked.value = next
}
function toggleOne(no) {
  const next = new Set(checked.value)
  next.has(no) ? next.delete(no) : next.add(no)
  checked.value = next
}
function onQuery() {
  querying.value = true
  setTimeout(() => { querying.value = false; say('查询完成（复刻演示，静态数据）') }, 650)
}
function onReset() {
  keyword.value = ''
  timeRange.value = '全部'
  dateFrom.value = ''
  dateTo.value = ''
  status.value = '正常'
  settleUnit.value = ''
  Object.keys(f).forEach(k => { f[k] = '' })
  selectedArea.value = '全部'
  say('已重置筛选')
}
</script>

<style scoped>
.zp-root{--zp-nav:150px;--zp-tree:184px;--zp-top:46px;height:100vh;display:flex;flex-direction:column;background:var(--bg);color:var(--t1);font-size:var(--fs-base);overflow:hidden}
.zp-root svg{display:block;flex:none}

/* ① 顶栏 —— 舟谱深蓝 → 规范品牌青绿 */
.zp-topbar{height:var(--zp-top);flex:none;display:flex;align-items:center;gap:var(--sp-5);padding:0 var(--sp-4);
  background:linear-gradient(90deg,var(--p-dark),var(--p-solid-h));color:#fff}
.zp-brand{display:flex;align-items:center;gap:var(--sp-2);min-width:200px}
.zp-logo{width:24px;height:24px;border-radius:var(--radius-sm);background:rgba(255,255,255,.18);display:grid;place-items:center}
.zp-brand-txt{font-weight:700;font-size:var(--fs-lg);letter-spacing:.5px}
.zp-edition{font-size:var(--fs-xs);padding:var(--sp-h2) var(--sp-h6);border-radius:var(--radius-sm);background:rgba(255,255,255,.2)}
.zp-top-mid{display:flex;align-items:center;gap:var(--sp-2);flex:1;min-width:0}
.zp-docBtn,.zp-adv{height:28px;padding:0 var(--sp-3);border:none;border-radius:var(--radius-sm);cursor:pointer;font-size:var(--fs-sm);color:inherit}
.zp-docBtn{background:rgba(255,255,255,.95);color:var(--p-ink);display:flex;align-items:center;gap:var(--sp-1);font-weight:600}
.zp-adv{background:transparent;color:#fff;text-decoration:underline;text-underline-offset:var(--sp-h2)}
.zp-globalSearch{display:flex;align-items:center;gap:var(--sp-h6);height:28px;padding:0 var(--sp-3);border-radius:var(--radius-sm);background:rgba(255,255,255,.95);color:var(--t3);width:220px}
.zp-globalSearch input{border:none;outline:none;background:transparent;width:100%;font-size:var(--fs-sm);color:var(--t1)}
.zp-top-right{display:flex;align-items:center;gap:var(--sp-3)}
.zp-tb{display:flex;align-items:center;gap:var(--sp-1);background:transparent;border:none;color:#fff;cursor:pointer;font-size:var(--fs-sm);padding:var(--sp-1) var(--sp-h2);position:relative}
.zp-tb:hover{color:#fff;opacity:.85}
.zp-badge{position:absolute;top:-4px;left:12px;min-width:15px;height:15px;display:flex;align-items:center;justify-content:center;line-height:var(--lh-none);border-radius:var(--radius-pill);background:var(--dan-solid);font-size:var(--fs-xs);font-style:normal}
.zp-top-sep{width:1px;height:16px;background:rgba(255,255,255,.35)}
.zp-user{display:flex;align-items:center;gap:var(--sp-h6);background:transparent;border:none;color:#fff;cursor:pointer;font-size:var(--fs-sm)}
.zp-avatar{width:24px;height:24px;border-radius:var(--radius-circle);background:rgba(255,255,255,.22);display:grid;place-items:center}

/* ② 左侧主导航 */
.zp-body{flex:1;display:flex;min-height:0}
.zp-sidenav{width:var(--zp-nav);flex:none;background:var(--bg2);border-right:1px solid var(--bd);padding:var(--sp-2) 0;overflow-y:auto}
.zp-nav-item{position:relative;width:100%;height:40px;display:flex;align-items:center;gap:var(--sp-2);padding:0 var(--sp-3);
  border:none;background:transparent;color:var(--t2);cursor:pointer;font-size:var(--fs-sm);text-align:left}
.zp-nav-item:hover{background:var(--bg4);color:var(--t1)}
.zp-nav-item.on{background:var(--p-bg);color:var(--p-ink);font-weight:600}
.zp-nav-item.on::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:var(--radius-pill);background:var(--p-dark)}
.zp-nav-arrow{margin-left:auto;opacity:.5}
.zp-corner{margin-left:auto;font-size:var(--fs-xs);font-style:normal;color:var(--war);background:var(--sum-bg);border-radius:var(--radius-sm);padding:var(--sp-h2) var(--sp-1)}
.zp-corner + .zp-nav-arrow{margin-left:var(--sp-h2)}

/* ③ 内容区 */
.zp-main{flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden}
.zp-tabbar{height:36px;flex:none;display:flex;align-items:center;gap:var(--sp-1);padding:0 var(--sp-2);background:var(--bg2);border-bottom:1px solid var(--bd)}
.zp-tabbar-ic{width:26px;height:26px;display:grid;place-items:center;border:none;background:transparent;color:var(--t2);border-radius:var(--radius-sm);cursor:pointer}
.zp-tabbar-ic:hover{background:var(--bg4)}
.zp-tabs{display:flex;gap:var(--sp-1);height:100%;align-items:flex-end;overflow-x:auto}
.zp-tab{height:28px;display:flex;align-items:center;gap:var(--sp-1);padding:0 var(--sp-2);background:var(--bg3);border:1px solid var(--bd);border-bottom:none;border-radius:var(--radius-sm) var(--radius-sm) 0 0;
  color:var(--t2);font-size:var(--fs-sm);cursor:pointer;white-space:nowrap}
.zp-tab:hover{background:var(--bg4)}
.zp-tab.on{background:var(--bg);color:var(--p-ink);font-weight:600}
.zp-tab-refresh{opacity:.55}
.zp-tab-x{width:16px;height:16px;border:none;background:transparent;color:var(--t3);cursor:pointer;display:grid;place-items:center;border-radius:var(--radius-sm)}
.zp-tab-x:hover{background:var(--bg4);color:var(--t1)}

/* 筛选区 */
.zp-filter{padding:var(--sp-3) var(--sp-3);border-radius:0;margin:0;box-shadow:none;display:flex;flex-direction:column;gap:var(--sp-2)}
.zp-filter:hover{box-shadow:none;border-color:var(--bd)}
.zp-frow{display:flex;align-items:center;gap:var(--sp-2);flex-wrap:nowrap;min-width:0}
.zp-flabel{font-size:var(--fs-sm);color:var(--t2);white-space:nowrap}
.zp-seg{display:flex;border:1px solid var(--bd);border-radius:var(--radius-sm);overflow:hidden}
.zp-seg button{height:28px;padding:0 var(--sp-2);border:none;background:var(--bg);color:var(--t2);font-size:var(--fs-sm);cursor:pointer;border-right:1px solid var(--bd)}
.zp-seg button:last-child{border-right:none}
.zp-seg button:hover{background:var(--bg2)}
.zp-seg button.on{background:var(--p-solid);color:#fff}
.zp-date{width:130px;height:28px;padding:0 var(--sp-2);font-size:var(--fs-sm)}
.zp-tilde{color:var(--t3)}
.zp-kw{width:260px;height:28px;padding:0 var(--sp-2);font-size:var(--fs-sm)}
.zp-sel{width:104px;height:28px;padding:0 var(--sp-2);font-size:var(--fs-sm)}
.zp-sel2{width:130px;height:28px;padding:0 var(--sp-2);font-size:var(--fs-sm)}
.zp-searchIc{width:28px;height:28px;display:grid;place-items:center;border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--p-bg);color:var(--p-ink);cursor:pointer}
.zp-linkbtn{border:none;background:transparent;color:var(--p-ink);font-size:var(--fs-sm);cursor:pointer;text-decoration:underline;text-underline-offset:var(--sp-h2)}
.zp-factions{margin-left:auto;display:flex;gap:var(--sp-2)}

/* 主体 */
.zp-work{flex:1;display:flex;min-height:0;border-top:1px solid var(--bd)}
.zp-tree{width:var(--zp-tree);flex:none;border-right:1px solid var(--bd);background:var(--bg);overflow-y:auto;padding:var(--sp-2)}
.zp-tree-hd{display:flex;flex-direction:column;align-items:stretch;gap:var(--sp-1);font-size:var(--fs-sm);padding-bottom:var(--sp-2);border-bottom:1px solid var(--border-subtle)}
.zp-tree-hd b{color:var(--t1);font-weight:600;white-space:nowrap}
.zp-tree-hd-ops{display:flex;gap:var(--sp-2)}
.zp-tree-hd-ops button{border:none;background:transparent;color:var(--p-ink);font-size:var(--fs-xs);cursor:pointer;padding:var(--sp-h2);white-space:nowrap}
.zp-tree-hd button:hover{text-decoration:underline}
.zp-tree-bar{display:flex;justify-content:space-between;align-items:center;padding:var(--sp-2) var(--sp-1);font-size:var(--fs-sm)}
.zp-tree-bar span{cursor:pointer;color:var(--t2)}
.zp-tree-bar span.on{color:var(--p-ink);font-weight:600}
.zp-tree-bar button{border:none;background:transparent;color:var(--t3);font-size:var(--fs-xs);cursor:pointer}
.zp-tree-list,.zp-tree-sub{list-style:none;margin:0;padding:0}
.zp-tree-node,.zp-tree-sub li{padding:var(--sp-h6) var(--sp-2);font-size:var(--fs-sm);color:var(--t2);cursor:pointer;border-radius:var(--radius-sm)}
.zp-tree-node:hover,.zp-tree-sub li:hover{background:var(--bg2)}
.zp-tree-node.on,.zp-tree-sub li.on{background:var(--p-bg);color:var(--p-ink);font-weight:600}
.zp-tree-node.parent{font-weight:600;color:var(--t1)}
.zp-tree-caret{display:inline-block;width:14px;color:var(--t3)}
.zp-tree-sub li{padding-left:34px}

/* 列表 */
.zp-list{flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden;background:var(--bg)}
.zp-list-hd{height:44px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 var(--sp-3)}
.zp-viewseg{display:flex;gap:var(--sp-1)}
.zp-viewseg button{height:28px;padding:0 var(--sp-3);border:1px solid var(--bd);background:var(--bg);color:var(--t2);font-size:var(--fs-sm);cursor:pointer;border-radius:var(--radius-sm)}
.zp-viewseg button:hover{background:var(--bg2)}
.zp-viewseg button.on{background:var(--p-solid);border-color:var(--p-solid);color:#fff}
.zp-list-actions{display:flex;gap:var(--sp-2)}
.zp-tbl-wrap{flex:1;min-height:0;overflow:auto;border-top:1px solid var(--bd)}
.zp-tbl{width:100%;border-collapse:collapse;font-size:var(--fs-sm);white-space:nowrap}
.zp-tbl thead th{position:sticky;top:0;z-index:1;background:var(--bg2);color:var(--t2);font-weight:600;text-align:left;
  padding:0 var(--sp-2);height:36px;border-bottom:1px solid var(--bd);border-right:1px solid var(--border-subtle)}
.zp-tbl tbody td{padding:0 var(--sp-2);height:38px;border-bottom:1px solid var(--border-subtle);color:var(--t1);max-width:280px;overflow:hidden;text-overflow:ellipsis}
.zp-tbl tbody tr{cursor:pointer}
.zp-tbl tbody tr:hover{background:var(--row-hover)}
.zp-tbl tbody tr.on{background:var(--row-selected)}
.zp-tbl tbody tr.on:hover{background:var(--row-selected-hover)}
.zp-col-chk{width:36px;text-align:center!important}
.zp-col-gear{width:32px;text-align:center!important}
.zp-col-no{width:50px;color:var(--t3)!important}
.zp-rowgear{border:none;background:transparent;color:var(--t3);cursor:pointer;padding:var(--sp-h2);border-radius:var(--radius-sm)}
.zp-rowgear:hover{color:var(--p-ink);background:var(--bg2)}
.zp-sort{display:inline-block;vertical-align:middle;margin-left:var(--sp-h2);color:var(--t3)}
.zp-name a{color:var(--p-ink);text-decoration:none;cursor:pointer}
.zp-name a:hover{text-decoration:underline;color:var(--p-ink)}
.zp-addr{color:var(--t2)!important}
.zp-pager{position:sticky;bottom:0;display:flex;align-items:center;justify-content:flex-end;gap:var(--sp-2);
  padding:var(--sp-2) var(--sp-3);background:var(--bg);border-top:1px solid var(--bd);font-size:var(--fs-sm);color:var(--t2)}
.zp-pageNow{color:var(--t1)}
.zp-mapempty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:var(--sp-2);color:var(--t3)}
.zp-mapempty p{margin:0;font-size:var(--fs-md);color:var(--t2)}
.zp-mapempty span{font-size:var(--fs-sm)}

/* 加载 / 提示 */
.zp-spin{animation:zp-spin .8s linear infinite}
@keyframes zp-spin{to{transform:rotate(360deg)}}
.zp-toast{position:fixed;left:50%;bottom:40px;transform:translateX(-50%);background:var(--t1);color:var(--bg);
  padding:var(--sp-2) var(--sp-4);border-radius:var(--radius-md);font-size:var(--fs-sm);box-shadow:var(--shadow-md);z-index:99}
.zp-fade-enter-active,.zp-fade-leave-active{transition:opacity .18s}
.zp-fade-enter-from,.zp-fade-leave-to{opacity:0}

/* 响应式：1280 收窄侧栏与搜索；1024 隐藏片区树、筛选换行堆叠 */
@media (max-width:1366px){
  .zp-kw{width:200px}
  .zp-globalSearch{width:170px}
}
@media (max-width:1100px){
  .zp-root{--zp-nav:56px;--zp-tree:0px}
  .zp-tree{display:none}
  .zp-brand{min-width:auto}.zp-brand-txt{display:none}
  /* 窄屏导航收成图标条：文字/角标/箭头隐藏，title 兜底识别，避免中文竖排 */
  .zp-nav-item{justify-content:center;padding:0}
  .zp-nav-item span,.zp-nav-arrow,.zp-corner{display:none}
  .zp-frow{flex-wrap:wrap}
  .zp-kw{flex:1;min-width:180px}
  .zp-factions{margin-left:0}
}
</style>
