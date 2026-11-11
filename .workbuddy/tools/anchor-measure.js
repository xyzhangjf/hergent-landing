// anchor-measure.js —— 对外印刷材料（一页纸 / 图文版）的量化验收工具
//
// 用法：
//   node anchor-measure.js <in.html>            # 逐块高度 + 逐页高度 + 水平越界
//
// 为什么需要它：这类材料的「装得下吗 / 溢出了吗」是**几何问题**，读 CSS 推算不准
// （实测踩过：字号只涨 8%，高度涨 19%）。必须真渲染真测量。
//
// 判据（A4 内容区 297 - 上 9 - 下 7 = 281mm）：
//   · 一页纸：单页总高 ≤ 281，且留 ≥4mm 余量（换机器渲染会有微差）
//   · 多页材料：每页 ≤ 281，逐页打印余量
//   · 水平越界必须为 0（任何元素的右边界不得超过 .page 右边界）
const path = require('path');
const puppeteer = require('puppeteer-core');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const MM = 96 / 25.4;          // 96dpi 下 1mm 的 CSS px
const BUDGET = 281.0;          // A4 297 - 9 - 7

(async () => {
  const src = path.resolve(process.argv[2]);
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--font-render-hinting=none']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 736, height: 1100, deviceScaleFactor: 2 });
  await page.goto('file://' + encodeURI(src), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts && document.fonts.ready);

  const r = await page.evaluate((MM) => {
    const pages = [...document.querySelectorAll('.page')];
    const single = pages.length === 1 ? pages[0] : null;
    const blocks = [];
    if (single) {
      [...single.children].forEach((el) => {
        blocks.push({
          h: +(el.getBoundingClientRect().height / MM).toFixed(1),
          tag: el.tagName + '.' + (el.className || ''),
          t: (el.innerText || '').replace(/\s+/g, ' ').slice(0, 44)
        });
      });
    }
    const rows = pages.map((pg, i) => {
      const pr = pg.getBoundingClientRect();
      const h = pg.querySelector('.pg-hd .tt, .cv h1');
      let worst = null;
      pg.querySelectorAll('*').forEach((el) => {
        const ov = el.getBoundingClientRect().right - pr.right;
        if (ov > 0.6 && (!worst || ov > worst.ov)) {
          worst = { ov: +ov.toFixed(1), tag: el.tagName + '.' + (el.className || ''), t: (el.innerText || '').replace(/\s+/g, ' ').slice(0, 28) };
        }
      });
      return {
        i: i + 1,
        title: (h ? h.textContent : '(封面)').slice(0, 24),
        w_mm: +(pr.width / MM).toFixed(1),
        h_mm: +(pr.height / MM).toFixed(1),
        svg: pg.querySelectorAll('svg').length,
        tables: pg.querySelectorAll('table').length,
        overflow: worst
      };
    });
    const total = pages.reduce((a, p) => a + p.getBoundingClientRect().height / MM, 0);
    return { single: !!single, blocks, rows, total: +total.toFixed(1) };
  }, MM);

  if (r.single) {
    console.log('【单页材料】逐块高度');
    r.blocks.forEach((b) => console.log(String(b.h).padStart(6) + '  ' + b.tag.padEnd(24) + b.t));
    const h = r.rows[0].h_mm;
    console.log('\n总高 ' + h + 'mm / 预算 ' + BUDGET + 'mm ｜ 余量 ' + (BUDGET - h).toFixed(1) + 'mm ｜ ' +
      (h > BUDGET ? '🔴 溢出' : (BUDGET - h) < 4 ? '🟠 余量偏小(<4mm)' : '✅ 通过'));
    console.log('水平越界：' + (r.rows[0].overflow ? '🔴 ' + JSON.stringify(r.rows[0].overflow) : '✅ 0'));
  } else {
    console.log('【多页材料】页 | 高mm | 余量mm | 图 | 表 | 标题');
    let bad = 0;
    r.rows.forEach((x) => {
      const slack = +(BUDGET - x.h_mm).toFixed(1);
      if (x.h_mm > BUDGET) bad++;
      console.log(
        String(x.i).padStart(2) + ' | ' + String(x.h_mm).padStart(6) + ' | ' + String(slack).padStart(6) +
        ' | ' + x.svg + ' | ' + x.tables + ' | ' + x.title +
        (x.h_mm > BUDGET ? '   <<< 溢出' : '') +
        (x.overflow ? '   <<< 水平越界 ' + x.overflow.ov + 'px ' + x.overflow.tag : '')
      );
    });
    console.log('\n合计 ' + r.rows.length + ' 页 ｜ 溢出 ' + bad + ' 页 ｜ 宽度 ' + r.rows[0].w_mm + 'mm（应 190）｜ 总高 ' + r.total + 'mm');
  }
  await browser.close();
})();
