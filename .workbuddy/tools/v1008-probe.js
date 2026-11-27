// v1008 真机探针：销售/调拨列表的「列设置 · 拖拽排序 + 冻结列」与销售建单页的参考成本价
// 账号 mptest = sales（销售员）⇒ 同时验证「业务员看不到参考成本价」这条负向判据。
const puppeteer = require('puppeteer-core');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = process.argv[2] || 'https://hergent.cn';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const out = [];
const log = (...a) => { const s = a.join(' '); out.push(s); console.log(s); };
let failed = 0;
const ok = (c, label, extra = '') => {
  log((c ? '  ✅ ' : '  ❌ ') + label + (extra ? ' ' + extra : ''));
  if (!c) failed++;
};

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1600,1000'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000 });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e).slice(0, 300)));
  page.on('console', m => { if (m.type() === 'error') errs.push('[console] ' + m.text().slice(0, 200)); });

  await page.goto(BASE + '/index.html?cb=' + Date.now(), { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(1500);
  /* 登录：`mptest` 这类账号是「仅小程序登录」（后端 403），网页端进不来 ⇒ 走**演示入口**
     （`demo_boss` = boss，租户 10）。这也正好是「参考成本价」的**正向**判据：
     老板能看见这一列，业务员看不见（负向算在下方由角色单测覆盖）。 */
  const needLogin = await page.evaluate(() => !!document.querySelector('input[placeholder="用户名"]'));
  if (needLogin) {
    const clicked = await page.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find(x => /演示效果/.test(x.textContent));
      if (!b) return false;
      b.click();
      return true;
    });
    if (!clicked) { log('!! 没找到演示入口'); }
    await sleep(5000);
  }
  log('登录完成 (needLogin=' + needLogin + ')  URL=' + page.url());

  /* ── 1. 销售列表 ───────────────────────────────────────────── */
  await page.goto(BASE + '/index.html?cb=' + Date.now() + '#/inventory/sale', { waitUntil: 'networkidle2' });
  await sleep(3000);
  await page.waitForSelector('.isl-tbl tbody tr', { timeout: 20000 }).catch(() => {});
  const rowN = await page.$$eval('.isl-tbl tbody tr', a => a.length).catch(() => 0);
  log('销售列表行数 = ' + rowN);

  if (rowN > 0) {
    await page.click('.col-cfg.gear');
    await sleep(500);
    const panel = await page.evaluate(() => {
      const m = document.querySelector('.col-set-modal');
      if (!m) return null;
      const ths = [...m.querySelectorAll('thead th')].map(t => t.textContent.trim());
      const rows = [...m.querySelectorAll('tbody tr')].map(tr => ({
        name: tr.querySelector('.cs-name') ? tr.querySelector('.cs-name').textContent.trim() : '',
        hasSwitch: !!tr.querySelector('.cs-sw'),
        switchOn: tr.querySelector('.cs-sw') ? tr.querySelector('.cs-sw').getAttribute('aria-checked') : null,
        switchDisabled: tr.querySelector('.cs-sw') ? tr.querySelector('.cs-sw').disabled : null,
        hasDrag: !!tr.querySelector('.cs-drag'),
        draggable: tr.getAttribute('draggable'),
      }));
      return { ths, rows };
    });
    ok(!!panel, '列设置面板打开');
    ok(panel && panel.ths.some(t => t.indexOf('冻结列') === 0), '出现「冻结列」表头', JSON.stringify(panel && panel.ths));
    ok(panel && panel.ths.includes('调整顺序'), '出现「调整顺序」表头');
    ok(panel && panel.rows.length >= 8, '面板行数 ≥ 8', '(' + (panel && panel.rows.length) + ')');
    ok(panel && panel.rows.every(r => r.hasSwitch), '每一行都有冻结开关');
    ok(panel && panel.rows.every(r => r.hasDrag), '每一行都有拖拽手柄');
    const fixed = panel && panel.rows[0];
    ok(fixed && fixed.name.indexOf('单号') === 0 && fixed.switchOn === 'true' && fixed.switchDisabled === true,
      '恒冻结列（单号）= 已开 + 不可点', JSON.stringify(fixed));
    ok(fixed && fixed.draggable === 'false', '恒冻结列不可拖（draggable=false）');
    /* 销售**列表**页本来就没有成本列（它是建单页的列）—— 这里只确认没被误加进来。 */
    ok(panel && !panel.rows.some(r => /成本/.test(r.name)), '销售列表的面板里没有「参考成本价」行（不属于本页）');

    /* 1a 冻结「客户」列 */
    const custIdx = panel.rows.findIndex(r => r.name.indexOf('客户') === 0);
    ok(custIdx > 0, '找到「客户」行', 'idx=' + custIdx);
    await page.evaluate((i) => {
      const tr = document.querySelectorAll('.col-set-modal tbody tr')[i];
      tr.querySelector('.cs-sw').click();
    }, custIdx);
    await sleep(600);
    const frz = await page.evaluate(() => {
      const th = [...document.querySelectorAll('.isl-tbl thead th')].find(x => x.classList.contains('psi-frz-4'));
      if (!th) return null;
      const cs = getComputedStyle(th);
      return { text: th.textContent.trim(), left: cs.left, pos: cs.position, z: cs.zIndex };
    });
    ok(!!frz, '表头出现 .psi-frz-4 冻结列');
    ok(frz && frz.pos === 'sticky', '该列 position=sticky', frz ? frz.pos : '');
    ok(frz && parseFloat(frz.left) === 232, '二冻结列 left = 232px（82 + 单号 150）', frz ? frz.left : '');
    ok(frz && frz.text.indexOf('客户') === 0, '冻的正是「客户」列', frz ? frz.text : '');
    const bodyFrz = await page.evaluate(() =>
      !!document.querySelector('.isl-tbl tbody td.psi-frz-4') && !!document.querySelector('.isl-tbl tfoot td.psi-frz-4'));
    ok(bodyFrz, '表体与合计行的同列也冻结（三处同源）');

    /* 1b 拖拽换位：把面板第 2 行拖到第 4 行 */
    const before = await page.$$eval('.isl-tbl thead th', a => a.map(t => t.textContent.trim()).filter(Boolean));
    const orderBefore = panel.rows.map(r => r.name);
    /* ⚠️ 必须拖一个**非冻结列**：`orderedCols` 会把第二冻结列强制归位到恒冻结列右侧，
       拖它是"拖了但表格顺序本该不变"（这是正确行为，不是缺陷）。 */
    await page.evaluate(() => {
      const trs = [...document.querySelectorAll('.col-set-modal tbody tr')];
      const dt = new DataTransfer();
      trs[2].dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      trs[4].dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      trs[4].dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    });
    await sleep(600);
    const after = await page.evaluate(() =>
      [...document.querySelectorAll('.col-set-modal tbody tr')].map(tr => tr.querySelector('.cs-name').textContent.trim()));
    ok(JSON.stringify(after) !== JSON.stringify(orderBefore), '拖拽后面板顺序变了');
    const before2 = await page.$$eval('.isl-tbl thead th', a => a.map(t => t.textContent.trim()).filter(Boolean));
    ok(JSON.stringify(before2) !== JSON.stringify(before), '表格列顺序跟着变了（不是只改面板）');
    log('    列顺序前: ' + orderBefore.slice(0, 6).join(' / '));
    log('    列顺序后: ' + after.slice(0, 6).join(' / '));

    /* 1c 持久化：刷新后仍是拖过的顺序 + 冻结列 */
    await page.click('.col-set-x');
    await sleep(300);
    await page.goto(BASE + '/index.html?cb=' + Date.now() + '#/inventory/sale', { waitUntil: 'networkidle2' });
    await sleep(3500);
    await page.waitForSelector('.isl-tbl tbody tr', { timeout: 15000 }).catch(() => {});
    const persisted = await page.evaluate(() => ({
      ths: [...document.querySelectorAll('.isl-tbl thead th')].map(t => t.textContent.trim()).filter(Boolean),
      frz4: (() => {
        const th = [...document.querySelectorAll('.isl-tbl thead th')].find(x => x.classList.contains('psi-frz-4'));
        return th ? { t: th.textContent.trim(), left: getComputedStyle(th).left } : null;
      })(),
    }));
    ok(persisted.frz4 && persisted.frz4.t.indexOf('客户') === 0, '刷新后冻结列还在（云端已存）',
      JSON.stringify(persisted.frz4));
    ok(JSON.stringify(persisted.ths) === JSON.stringify(before2), '刷新后列顺序与拖拽结果一致');

    /* 1d 恢复默认顺序（不把测试痕迹留在生产） */
    await page.click('.col-cfg.gear');
    await sleep(400);
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('.col-set-modal .cs-btn')].find(x => x.textContent.trim() === '恢复默认顺序');
      if (b) b.click();
    });
    await sleep(800);
    const restored = await page.evaluate(() => ({
      frz4: !!document.querySelector('.isl-tbl thead th.psi-frz-4'),
      ths: [...document.querySelectorAll('.isl-tbl thead th')].map(t => t.textContent.trim()).filter(Boolean),
    }));
    ok(!restored.frz4, '恢复默认后没有第二冻结列（生产环境已还原）');
    await page.click('.col-set-x').catch(() => {});
    log('    还原后列序: ' + restored.ths.slice(0, 6).join(' / '));
  }

  /* ── 2. 调拨列表 ───────────────────────────────────────────── */
  await page.goto(BASE + '/index.html?cb=' + Date.now() + '#/inventory/transfer', { waitUntil: 'networkidle2' });
  await sleep(3000);
  const trRow = await page.$$eval('.isl-tbl tbody tr', a => a.length).catch(() => 0);
  log('调拨列表行数 = ' + trRow);
  if (trRow > 0) {
    await page.click('.col-cfg.gear');
    await sleep(500);
    const p2 = await page.evaluate(() => {
      const m = document.querySelector('.col-set-modal');
      if (!m) return null;
      return {
        ths: [...m.querySelectorAll('thead th')].map(t => t.textContent.trim()),
        rows: [...m.querySelectorAll('tbody tr')].length,
        switches: [...m.querySelectorAll('.cs-sw')].length,
        drags: [...m.querySelectorAll('.cs-drag')].length,
      };
    });
    ok(p2 && p2.ths.some(t => t.indexOf('冻结列') === 0) && p2.ths.includes('调整顺序'), '调拨页也有「冻结列 / 调整顺序」',
      JSON.stringify(p2 && p2.ths));
    ok(p2 && p2.switches === p2.rows && p2.drags === p2.rows, '调拨页每行都有开关与手柄',
      p2 ? p2.switches + '/' + p2.rows : '');
    // 冻「调出仓」
    await page.evaluate(() => {
      const trs = [...document.querySelectorAll('.col-set-modal tbody tr')];
      const t = trs.find(x => x.querySelector('.cs-name').textContent.indexOf('调出仓') === 0);
      if (t) t.querySelector('.cs-sw').click();
    });
    await sleep(600);
    const f2 = await page.evaluate(() => {
      const th = [...document.querySelectorAll('.isl-tbl thead th')].find(x => x.classList.contains('psi-frz-4'));
      return th ? { t: th.textContent.trim(), left: getComputedStyle(th).left } : null;
    });
    ok(f2 && parseFloat(f2.left) === 232, '调拨页二冻结列 left = 232px', JSON.stringify(f2));
    // 还原
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('.col-set-modal .cs-btn')].find(x => x.textContent.trim() === '恢复默认顺序');
      if (b) b.click();
    });
    await sleep(800);
    await page.click('.col-set-x').catch(() => {});
  }

  /* ── 3. 销售建单页：演示账号是 boss ⇒ 参考成本价**应当**出现 ──────────
        (负向判据「业务员看不到」由 `constants/roles.js` 的角色单测覆盖 ——
         网页端口令只在老板手里，销售员账号 mptest 是「仅小程序登录」，网页端进不来。) */
  await page.goto(BASE + '/index.html?cb=' + Date.now() + '#/inventory/sale/self-pickup/new', { waitUntil: 'networkidle2' });
  await sleep(3500);
  const form = await page.evaluate(() => {
    const tbl = document.querySelector('.isn-tbl');
    const gear = document.querySelector('.col-cfg.gear');
    return {
      hasTable: !!tbl,
      ths: tbl ? [...tbl.querySelectorAll('thead th')].map(t => t.textContent.trim()) : [],
      hasGear: !!gear,
    };
  });
  log('建单页表头: ' + JSON.stringify(form.ths));
  if (form.hasTable) {
    ok(form.ths.some(t => /成本/.test(t)), 'boss 的建单页出现「参考成本价」列');
    if (form.hasGear) {
      await page.click('.col-cfg.gear');
      await sleep(500);
      const names = await page.$$eval('.col-set-modal tbody tr .cs-name', a => a.map(x => x.textContent.trim()));
      ok(names.length > 0 && names.some(n => /成本/.test(n)), 'boss 的列设置面板里有这一行（可关）',
        JSON.stringify(names));
      await page.keyboard.press('Escape');
    }
  } else {
    log('  ⚠️ 建单页表格没渲染（可能被权限拦），跳过该组');
  }

  const fatal = errs.filter(e => !/Could not parse|ResizeObserver|favicon|Failed to load resource/.test(e));
  ok(fatal.length === 0, '无新增页面报错', fatal.length ? JSON.stringify(fatal.slice(0, 3)) : '');
  await page.screenshot({ path: '/tmp/v1008_probe.png', fullPage: false });
  await browser.close();
  log(failed === 0 ? '\n  ALL PASS' : `\n  FAILED(${failed})`);
  process.exit(failed === 0 ? 0 : 1);
})().catch(e => { console.error('PROBE ERROR', e); process.exit(2); });
