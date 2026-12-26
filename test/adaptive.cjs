// Deterministic responsive composition sweep & interaction gate for BauplanUI.
//
// Usage:
//   node test/adaptive.cjs                         # Chromium (default)
//   ENGINES=chromium,webkit node test/adaptive.cjs # Multiple Playwright engines
//   SHOTS=1 node test/adaptive.cjs                 # Write screenshots & width report under build/adaptive/
//
// Assembles CSS, JS and HTML directly from source via BauplanUI.asset and BauplanUI.render.

const pw = require('playwright-core');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ORIGIN = 'http://bauplan-ui.test';
const ENGINES = ['chromium', 'firefox', 'webkit'];
const CHROME_FALLBACKS = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
const ENV_BIN = {chromium: 'CHROME', firefox: 'FIREFOX', webkit: 'WEBKIT'};

function resolveShotsDir() {
  const raw = process.env.SHOTS || (process.argv.includes('--shots') ? '1' : '');
  if (!raw) return null;
  const dir = raw === '1' || raw === 'true' ? path.join(ROOT, 'build', 'adaptive') : path.resolve(ROOT, raw);
  fs.mkdirSync(dir, {recursive: true});
  return dir;
}

function selectEngines() {
  const names = [...new Set((process.env.ENGINES || 'chromium').split(',').map(s => s.trim().toLowerCase()).filter(Boolean))];
  const bad = names.filter(n => !ENGINES.includes(n));
  if (bad.length) throw new Error(`Unknown engine(s): ${bad.join(', ')}`);
  return names.map(name => {
    const browserType = pw[name];
    const envPath = process.env[ENV_BIN[name]];
    if (envPath) {
      if (!fs.existsSync(envPath)) throw new Error(`Missing ${ENV_BIN[name]}: ${envPath}`);
      return {name, browserType, launchOptions: {executablePath: envPath}};
    }
    let bundled = null;
    try { bundled = browserType.executablePath(); } catch {}
    if (bundled && fs.existsSync(bundled)) return {name, browserType, launchOptions: {}};
    if (name === 'chromium') {
      const sys = CHROME_FALLBACKS.find(p => fs.existsSync(p));
      if (sys) return {name, browserType, launchOptions: {executablePath: sys}};
    }
    throw new Error(`Missing Playwright engine: ${name}`);
  });
}

function buildFixtures() {
  const ruby = String.raw`
    require "json"
    require "./lib/bauplan_ui"

    cat = ->(n) { BauplanUI.catalog.fetch(n).fetch("example") }
    grid = {
      ui: :grid, columns: "3",
      children: ["Active projects", "Awaiting review", "Completed"].zip(%w[32 18 105]).map { |t, v|
        {ui: :card, title: t, children: [{ui: :text, role: :number, text: v}]}
      }
    }
    sheet = {
      ui: :sheet, title: "Edit session", trigger: {ui: :button, label: "Edit session", size: :sm},
      children: [{ui: :input, label: "Session title", value: "Golden Hour"}, cat["multi_select"], grid]
    }
    app = cat["sidebar"].merge(
      "header" => [{ui: :text, role: :heading, text: "Studio overview"}, sheet],
      "children" => [grid, cat["data_table"]]
    )

    token = "supercalifragilisticexpialidocious_mastering_session_2026_v14"
    long_grid = {
      ui: :grid, columns: "3",
      children: [
        ["Cross-regional Mastering Sessions Awaiting Final Sign-off", "32"],
        [token, "18"],
        ["Completed Archival Deliveries & Stems Verification", "105"]
      ].map { |t, v| {ui: :card, title: t, children: [{ui: :text, role: :number, text: v}]} }
    }
    long_table = JSON.parse(JSON.generate(cat["data_table"]))
    long_table["rows"][0][0]["value"] = "Extended Orchestral Suite — #{token}"
    long_sidebar = JSON.parse(JSON.generate(cat["sidebar"]))
    long_sidebar["brand"]["title"] = "North Room Mastering & Archival Post-Production"
    long_sidebar["groups"][0]["links"][1]["label"] = token
    long_app = long_sidebar.merge(
      "header" => [{ui: :text, role: :heading, text: "International Mastering Operations Overview — Autumn Cycle"}, sheet],
      "children" => [long_grid, long_table]
    )

    puts JSON.generate(
      css: BauplanUI.asset("css"),
      js: BauplanUI.asset("js"),
      app: BauplanUI.render(app, scope: "app"),
      standaloneTable: BauplanUI.render(cat["data_table"], scope: "standalone"),
      longTextApp: BauplanUI.render(long_app, scope: "long")
    )
  `;
  return JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', ruby], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 100 * 1024 * 1024
  }));
}

const docHtml = (body, css, theme = 'light') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>BauplanUI Adaptive</title><style>${css}\nbody{margin:0;background:var(--canvas)}</style></head><body class="bpu" data-theme="${theme}">${body}</body></html>`;

const settle = page =>
  page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

async function newLocalContext(browser, engineName, opts, pages, errors) {
  const ctx = await browser.newContext({
    viewport: opts.viewport || {width: 1280, height: 900},
    colorScheme: opts.colorScheme || 'light',
    reducedMotion: 'reduce',
    hasTouch: Boolean(opts.hasTouch),
    ...(opts.isMobile && engineName !== 'firefox' ? {isMobile: true} : {})
  });
  await ctx.route('**/*', route => {
    const raw = route.request().url();
    if (!raw.startsWith(`${ORIGIN}/`)) { errors.push(`blocked: ${raw}`); return route.abort(); }
    const pathname = new URL(raw).pathname;
    if (pages.has(pathname)) return route.fulfill({contentType: 'text/html; charset=utf-8', body: pages.get(pathname)});
    const file = path.resolve(ROOT, 'studio', pathname.replace(/^\/+/, ''));
    if (file.startsWith(path.join(ROOT, 'studio') + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      return route.fulfill({path: file});
    }
    errors.push(`missing local asset: ${pathname}`);
    return route.fulfill({status: 404, body: ''});
  });
  return ctx;
}

function measure(page, hostSel = 'body') {
  return page.evaluate(sel => {
    const host = document.querySelector(sel);
    const sidebar = host.querySelector('.bpu-sidebar');
    const panel = sidebar?.querySelector('.bpu-sidebar-panel');
    const drawerBtn = sidebar?.querySelector('[data-bpu-toggle=drawer]');
    const railBtn = sidebar?.querySelector('[data-bpu-toggle=rail]');
    const bar = sidebar?.querySelector('.bpu-sidebar-bar');
    const content = sidebar?.querySelector('.bpu-sidebar-content');
    const grid = content?.querySelector('.bpu-grid');
    const scroll = host.querySelector('.bpu-data > .bpu-scroll');
    const table = scroll?.querySelector('table');

    const box = el => el ? el.getBoundingClientRect() : null;
    const pBox = box(panel), dBox = box(drawerBtn), rBox = box(railBtn), tBox = box(table);
    const pPos = panel ? getComputedStyle(panel).position : null;
    const inlineRail = Boolean(pBox && pBox.width > 0 && (pPos === 'static' || pPos === 'sticky'));

    const cards = grid ? [...grid.children] : [];
    const cRects = cards.map(c => ({r: c.getBoundingClientRect(), sw: c.scrollWidth, cw: c.clientWidth}));
    const gridCols = grid ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length : 0;
    const topY = cRects.length ? Math.min(...cRects.map(c => c.r.top)) : 0;
    const firstRowCount = cRects.filter(c => Math.abs(c.r.top - topY) <= 2).length;
    const cardOverlap = cRects.some((a, i) => cRects.slice(i + 1).some(b =>
      a.r.left < b.r.right - 1 && a.r.right > b.r.left + 1 && a.r.top < b.r.bottom - 1 && a.r.bottom > b.r.top + 1
    ));
    const rootStyle = getComputedStyle(document.body);

    return {
      innerWidth: window.innerWidth,
      pageScrollWidth: document.documentElement.scrollWidth,
      hostScrollWidth: host.scrollWidth,
      coarse: matchMedia('(pointer: coarse)').matches,
      inlineRail,
      drawerVisible: Boolean(dBox && dBox.width > 0 && dBox.height > 0),
      railToggleVisible: Boolean(rBox && rBox.width > 0 && rBox.height > 0),
      drawerHeight: dBox ? Math.round(dBox.height) : 0,
      railWidth: inlineRail ? Math.round(pBox.width) : 0,
      contentWidth: content ? content.clientWidth : 0,
      gridCols,
      firstRowCount,
      cardOverlap,
      cardOverflow: cRects.some(c => c.sw > c.cw + 1),
      barOverflow: Boolean(bar && bar.scrollWidth > bar.clientWidth + 1),
      tableWidth: tBox ? Math.round(tBox.width) : 0,
      scrollClient: scroll ? scroll.clientWidth : 0,
      scrollWidth: scroll ? scroll.scrollWidth : 0,
      tablePans: Boolean(scroll && scroll.scrollWidth > scroll.clientWidth + 1),
      tokens: {
        control: rootStyle.getPropertyValue('--control').trim(),
        paper: rootStyle.getPropertyValue('--paper').trim(),
        ink: rootStyle.getPropertyValue('--ink').trim()
      }
    };
  }, hostSel);
}

async function findRailOpenWidth(page, lo = 700, hi = 1280) {
  await page.setViewportSize({width: hi, height: 900});
  await settle(page);
  if (!(await measure(page)).inlineRail) return null;
  let low = lo, high = hi;
  while (low + 1 < high) {
    const mid = Math.floor((low + high) / 2);
    await page.setViewportSize({width: mid, height: 900});
    await settle(page);
    if ((await measure(page)).inlineRail) high = mid;
    else low = mid;
  }
  return high;
}

async function runEngine(engine, fixtures, shotsDir) {
  const browser = await engine.browserType.launch(engine.launchOptions);
  const errors = [];
  const report = {engine: engine.name};
  const shot = (page, name, opts = {}) =>
    shotsDir ? page.screenshot({path: path.join(shotsDir, `${engine.name}-${name}.png`), animations: 'disabled', ...opts}) : null;

  const pages = new Map([
    ['/standalone-table', docHtml(fixtures.standaloneTable, fixtures.css, 'light')],
    ['/app-light', docHtml(fixtures.app, fixtures.css, 'light')],
    ['/app-dark', docHtml(fixtures.app, fixtures.css, 'dark')],
    ['/embedded-390', docHtml(`<section id="embed-host" style="width:390px">${fixtures.app}</section>`, fixtures.css, 'light')],
    ['/long-text', docHtml(fixtures.longTextApp, fixtures.css, 'light')]
  ]);

  const prep = page => { page.setDefaultTimeout(4000); page.on('pageerror', e => errors.push(e.message)); };

  try {
    // 1. BEFORE 1.3 regression: standalone data_table in NO-JS must not widen a 390px page
    //    (in 1.3, .bpu-data-blank > .bpu-sr escaped .bpu-scroll and widened scrollWidth to ~522px).
    {
      const ctx = await newLocalContext(browser, engine.name, {viewport: {width: 390, height: 844}}, pages, errors);
      const page = await ctx.newPage();
      prep(page);
      await page.goto(`${ORIGIN}/standalone-table`);
      await settle(page);
      const m = await page.evaluate(() => {
        const scroll = document.querySelector('.bpu-data > .bpu-scroll');
        const blankSr = [...document.querySelectorAll('.bpu-data-blank .bpu-sr')];
        return {
          innerWidth: window.innerWidth,
          docScroll: document.documentElement.scrollWidth,
          bodyScroll: document.body.scrollWidth,
          visibleRows: [...document.querySelectorAll('.bpu-data tbody tr')].filter(r => !r.hidden).length,
          blankSrCount: blankSr.length,
          scrollClient: scroll.clientWidth,
          scrollWidth: scroll.scrollWidth
        };
      });
      assert.equal(m.visibleRows, 12, 'no-JS data_table must render all 12 rows');
      assert(m.blankSrCount >= 4, 'fixture must include blank-cell .bpu-sr spans');
      assert(m.docScroll <= m.innerWidth, `BEFORE-1.3 regression: no-JS standalone data_table widened 390px page to ${m.docScroll}px`);
      assert(m.bodyScroll <= m.innerWidth, `no-JS body overflow: ${m.bodyScroll} > ${m.innerWidth}`);
      assert(m.scrollClient <= m.innerWidth && m.scrollWidth > m.scrollClient, 'table must pan locally inside .bpu-scroll at 390px');
      await shot(page, 'standalone-nojs-390', {fullPage: true});
      report.noJsTable390 = m.docScroll;
      await ctx.close();
    }

    // 2. Responsive sweep & transition gate (standard density): no 3->2 or table panning regression
    let railOpenWidth;
    {
      const ctx = await newLocalContext(browser, engine.name, {viewport: {width: 1280, height: 900}}, pages, errors);
      const page = await ctx.newPage();
      prep(page);
      await page.goto(`${ORIGIN}/app-light`);
      await page.addScriptTag({content: fixtures.js});
      await settle(page);

      railOpenWidth = await findRailOpenWidth(page, 700, 1280);
      assert(railOpenWidth !== null, 'inline rail never opened up to 1280px');
      assert(railOpenWidth > 768 && railOpenWidth <= 1280, `unexpected inline rail transition width: ${railOpenWidth}px (expected >768, ~944+)`);

      const widths = [...new Set([320, 390, 699, 700, 721, 722, 768, railOpenWidth - 1, railOpenWidth, 1280])].sort((a, b) => a - b);
      const sweep = [];
      let maxCols = 0;
      let tableFittedAt = null;

      for (const w of widths) {
        await page.setViewportSize({width: w, height: w < 420 ? 844 : 900});
        await settle(page);
        const m = await measure(page);
        sweep.push({w, mode: m.inlineRail ? 'rail' : 'drawer', railWidth: m.railWidth, contentWidth: m.contentWidth, gridCols: m.gridCols, tableWidth: m.tableWidth, tablePans: m.tablePans});

        assert(m.pageScrollWidth <= w, `overflow at ${w}px: scrollWidth=${m.pageScrollWidth}`);
        assert(!m.cardOverlap && !m.cardOverflow && !m.barOverflow, `layout defect at ${w}px`);
        assert.equal(m.gridCols, m.firstRowCount, `grid columns (${m.gridCols}) vs row count (${m.firstRowCount}) mismatch at ${w}px`);
        assert.equal(m.inlineRail ? m.railToggleVisible && !m.drawerVisible : m.drawerVisible && !m.railToggleVisible, true, `toggle mismatch at ${w}px`);
        assert(m.gridCols >= maxCols, `3->2 grid regression at ${w}px: dropped from ${maxCols} to ${m.gridCols} (content=${m.contentWidth}, rail=${m.railWidth})`);
        maxCols = Math.max(maxCols, m.gridCols);

        if (!m.tablePans && tableFittedAt === null) tableFittedAt = w;
        if (tableFittedAt !== null) {
          assert(!m.tablePans, `table panning regression at ${w}px: fitted at ${tableFittedAt}px then panned (${m.tableWidth} > ${m.scrollClient})`);
        }

        if (w === 722) await shot(page, 'transition-722-light', {fullPage: true});
        if (w === railOpenWidth - 1) await shot(page, `transition-${w}-drawer-light`, {fullPage: true});
        if (w === railOpenWidth) await shot(page, `transition-${w}-rail-light`, {fullPage: true});
        if (w === 1280) await shot(page, 'desktop-1280-light', {fullPage: true});
      }

      const byW = Object.fromEntries(sweep.map(s => [s.w, s]));
      assert.equal(byW[320].gridCols, 1);
      assert.equal(byW[390].gridCols, 1);
      assert.equal(byW[390].mode, 'drawer');
      for (const w of [721, 722, 768]) {
        assert.equal(byW[w].mode, 'drawer', `${w}px must remain in drawer mode`);
        assert.equal(byW[w].gridCols, 3, `${w}px must render 3 cards across`);
        assert.equal(byW[w].tablePans, false, `${w}px table must fit without panning`);
      }
      assert.equal(byW[railOpenWidth - 1].mode, 'drawer');
      assert.equal(byW[railOpenWidth].mode, 'rail');
      assert.equal(byW[railOpenWidth].gridCols, 3, `inline rail at ${railOpenWidth}px must keep 3 cards`);
      assert.equal(byW[railOpenWidth].tablePans, false, `inline rail at ${railOpenWidth}px must not pan table`);
      assert.equal(byW[1280].mode, 'rail');

      report.widths = {
        railOpenWidth,
        railWidth: byW[railOpenWidth].railWidth,
        contentBeforeRail: byW[railOpenWidth - 1].contentWidth,
        contentWithRail: byW[railOpenWidth].contentWidth,
        tableFittedAt,
        tableWidth: byW[railOpenWidth].tableWidth,
        sweep
      };
      await ctx.close();
    }

    // 3. 390px panel on wide (1280px) viewport + container-query resize promotion
    {
      const ctx = await newLocalContext(browser, engine.name, {viewport: {width: 1280, height: 900}}, pages, errors);
      const page = await ctx.newPage();
      prep(page);
      await page.goto(`${ORIGIN}/embedded-390`);
      await page.addScriptTag({content: fixtures.js});
      await settle(page);

      const m390 = await measure(page, '#embed-host');
      assert.equal(m390.innerWidth, 1280);
      assert.equal(m390.inlineRail, false, '390px panel on 1280px viewport must use drawer mode');
      assert.equal(m390.gridCols, 1, '390px panel must stack to 1 column');
      assert(m390.hostScrollWidth <= 391 && m390.pageScrollWidth <= 1280, 'embedded 390px panel overflowed');
      if (shotsDir) await page.locator('#embed-host').screenshot({path: path.join(shotsDir, `${engine.name}-embedded-390-on-1280.png`), animations: 'disabled'});

      // Open drawer inside 390px panel, then widen panel past railOpenWidth -> popover auto-dismisses & rail appears.
      await page.locator('#embed-host [data-bpu-toggle=drawer]').click();
      await page.locator('#embed-host .bpu-sidebar-panel').waitFor({state: 'visible'});
      const wideW = Math.min(1240, railOpenWidth + 20);
      await page.evaluate(w => { document.querySelector('#embed-host').style.width = `${w}px`; }, wideW);
      await page.waitForFunction(() => !document.querySelector('#embed-host .bpu-sidebar-panel:popover-open'));
      await settle(page);
      const mWide = await measure(page, '#embed-host');
      assert.equal(mWide.inlineRail, true, `embedded panel widened to ${wideW}px must promote to inline rail`);
      assert.equal(mWide.gridCols, 3);
      assert.equal(mWide.tablePans, false);
      await ctx.close();
    }

    // 4. Dark/light schemes & densities (compact, standard, comfortable) at phone & desktop
    {
      const ctx = await newLocalContext(browser, engine.name, {viewport: {width: 1280, height: 900}}, pages, errors);
      const page = await ctx.newPage();
      prep(page);
      await page.goto(`${ORIGIN}/app-light`);
      await page.addScriptTag({content: fixtures.js});
      await settle(page);

      const controlByDensity = {compact: '32px', standard: '38px', comfortable: '44px'};
      const themeTokens = {};
      for (const theme of ['light', 'dark']) {
        await page.emulateMedia({colorScheme: theme});
        for (const density of ['compact', 'standard', 'comfortable']) {
          await page.evaluate(([t, d]) => {
            document.body.dataset.theme = t;
            if (d === 'standard') delete document.body.dataset.density;
            else document.body.dataset.density = d;
          }, [theme, density]);
          for (const w of [390, 1280]) {
            await page.setViewportSize({width: w, height: w < 420 ? 844 : 900});
            await settle(page);
            const m = await measure(page);
            assert.equal(m.tokens.control, controlByDensity[density], `wrong --control for ${density}`);
            assert(m.pageScrollWidth <= w, `${theme}/${density} overflowed at ${w}px`);
            assert(!m.cardOverlap && !m.cardOverflow && !m.barOverflow, `${theme}/${density} layout defect at ${w}px`);
            assert.equal(m.gridCols, w === 390 ? 1 : 3, `${theme}/${density} wrong cols at ${w}px`);
            if (w === 1280) {
              assert.equal(m.inlineRail, true);
              assert.equal(m.tablePans, false);
              if (density === 'standard') {
                themeTokens[theme] = {paper: m.tokens.paper, ink: m.tokens.ink};
                if (theme === 'dark') await shot(page, 'desktop-1280-dark', {fullPage: true});
              }
            }
          }
        }
      }
      assert.notEqual(themeTokens.light.paper, themeTokens.dark.paper, 'light/dark --paper must differ');
      assert.notEqual(themeTokens.light.ink, themeTokens.dark.ink, 'light/dark --ink must differ');
      await ctx.close();
    }

    // 5. Long text resilience (verbose labels + unbroken token at phone & desktop)
    {
      const ctx = await newLocalContext(browser, engine.name, {viewport: {width: 390, height: 844}}, pages, errors);
      const page = await ctx.newPage();
      prep(page);
      await page.goto(`${ORIGIN}/long-text`);
      await page.addScriptTag({content: fixtures.js});
      await settle(page);

      for (const w of [390, 1280]) {
        await page.setViewportSize({width: w, height: w < 420 ? 844 : 900});
        await settle(page);
        const m = await measure(page);
        assert(m.pageScrollWidth <= w, `long-text overflow at ${w}px: ${m.pageScrollWidth}`);
        assert(!m.cardOverlap && !m.cardOverflow && !m.barOverflow, `long-text defect at ${w}px`);
        await shot(page, `long-text-${w}-light`, {fullPage: true});
      }

      await page.setViewportSize({width: 390, height: 844});
      await settle(page);
      await page.locator('[data-bpu-toggle=drawer]').click();
      const panel = page.locator('.bpu-sidebar-panel');
      await panel.waitFor({state: 'visible'});
      const box = await panel.evaluate(el => ({right: el.getBoundingClientRect().right, sw: el.scrollWidth, cw: el.clientWidth}));
      assert(box.right <= 391 && box.sw <= box.cw + 1, `long-text drawer overflow: ${JSON.stringify(box)}`);
      await page.keyboard.press('Escape');
      await panel.waitFor({state: 'hidden'});
      await ctx.close();
    }

    // 6. Tap (phone 390 dark) & keyboard focus (tablet 768 + desktop 1280)
    {
      const phoneCtx = await newLocalContext(browser, engine.name, {
        viewport: {width: 390, height: 844}, colorScheme: 'dark', isMobile: true, hasTouch: true
      }, pages, errors);
      const phone = await phoneCtx.newPage();
      prep(phone);
      await phone.goto(`${ORIGIN}/app-dark`);
      await phone.addScriptTag({content: fixtures.js});
      await settle(phone);

      const mp = await measure(phone);
      assert(mp.pageScrollWidth <= 390 && mp.gridCols === 1 && !mp.inlineRail);
      if (engine.name !== 'firefox') assert(mp.coarse && mp.drawerHeight >= 40, `coarse touch target too small: ${mp.drawerHeight}px`);
      await shot(phone, 'phone-390-dark', {fullPage: true});

      const drawerPanel = phone.locator('.bpu-sidebar-panel');
      await phone.locator('[data-bpu-toggle=drawer]').tap();
      await drawerPanel.waitFor({state: 'visible'});
      assert(await drawerPanel.evaluate(el => el.matches(':popover-open')));
      await shot(phone, 'phone-390-dark-drawer');
      const pBox = await drawerPanel.boundingBox();
      await phone.touchscreen.tap(Math.min(385, Math.round(pBox.x + pBox.width + 24)), 500);
      await drawerPanel.waitFor({state: 'hidden'});

      await phone.getByRole('button', {name: 'Edit session'}).tap();
      const sheet = phone.locator('dialog[open]');
      await sheet.waitFor({state: 'visible'});
      await sheet.locator('.bpu-multi-select-trigger').tap();
      const msPanel = sheet.locator('.bpu-multi-select-panel');
      await msPanel.waitFor({state: 'visible'});
      const pb = await msPanel.evaluate(el => { const r = el.getBoundingClientRect(); return {l: r.left, r: r.right, t: r.top, b: r.bottom}; });
      assert(pb.l >= -1 && pb.r <= 391 && pb.t >= -1 && pb.b <= 845, `picker escaped phone viewport: ${JSON.stringify(pb)}`);
      await shot(phone, 'phone-390-dark-sheet-picker');
      const landscape = msPanel.locator('.bpu-multi-select-option', {hasText:'Landscape'});
      const landscapeBox = landscape.locator('input');
      assert(!await landscapeBox.isChecked());
      await landscape.tap();
      await settle(phone);
      await shot(phone, 'phone-390-dark-tapped');
      assert(await landscapeBox.isChecked(), 'tapping the option label inside a modal must toggle the checkbox');
      assert(await msPanel.isVisible(), 'multi-select stays open after a touch selection');
      await phone.keyboard.press('Escape');
      await msPanel.waitFor({state: 'hidden'});
      assert(await sheet.isVisible(), 'Escape on picker must leave sheet open');
      await phone.keyboard.press('Escape');
      await sheet.waitFor({state: 'hidden'});
      await phoneCtx.close();

      // Tablet 768 + Desktop 1280 keyboard focus
      const deskCtx = await newLocalContext(browser, engine.name, {viewport: {width: 768, height: 900}, colorScheme: 'light'}, pages, errors);
      const desk = await deskCtx.newPage();
      prep(desk);
      await desk.goto(`${ORIGIN}/app-light`);
      await desk.addScriptTag({content: fixtures.js});
      await settle(desk);

      const dBtn = desk.locator('[data-bpu-toggle=drawer]'), dPanel = desk.locator('.bpu-sidebar-panel');
      await dBtn.focus();
      await desk.keyboard.press('Enter');
      await dPanel.waitFor({state: 'visible'});
      await settle(desk);
      assert(await dPanel.evaluate(el => el.matches(':popover-open')), '768px drawer must stay open (CSS/JS rail threshold agreement)');
      await desk.keyboard.press('Tab');
      assert(await dPanel.evaluate(el => el.contains(document.activeElement)), 'Tab must enter open drawer');
      await desk.keyboard.press('Escape');
      await dPanel.waitFor({state: 'hidden'});
      assert(await dBtn.evaluate(el => el === document.activeElement), 'Escape from drawer must restore focus to toggle');

      await desk.setViewportSize({width: 1280, height: 900});
      await settle(desk);
      const railBtn = desk.locator('[data-bpu-toggle=rail]');
      await railBtn.focus();
      await desk.keyboard.press('Enter');
      await settle(desk);
      assert.equal(await railBtn.getAttribute('aria-expanded'), 'false');
      await desk.keyboard.press('Enter');
      await settle(desk);
      assert.equal(await railBtn.getAttribute('aria-expanded'), 'true');

      const editBtn = desk.getByRole('button', {name: 'Edit session'});
      await editBtn.focus();
      await desk.keyboard.press('Enter');
      const dSheet = desk.locator('dialog[open]');
      await dSheet.waitFor({state: 'visible'});
      assert(await dSheet.evaluate(el => el.contains(document.activeElement)), 'sheet must receive focus on open');
      await desk.keyboard.press('Escape');
      await dSheet.waitFor({state: 'hidden'});
      assert(await editBtn.evaluate(el => el === document.activeElement), 'Escape from sheet must restore focus to trigger');
      await deskCtx.close();
    }
  } finally {
    await browser.close();
  }

  assert.deepEqual(errors, [], `runtime/network errors: ${errors.join('; ')}`);
  if (shotsDir) fs.writeFileSync(path.join(shotsDir, `${engine.name}-report.json`), JSON.stringify(report, null, 2) + '\n');
  return report;
}

(async () => {
  const engines = selectEngines();
  const shotsDir = resolveShotsDir();
  const fixtures = buildFixtures();
  for (const engine of engines) {
    const r = await runEngine(engine, fixtures, shotsDir);
    const w = r.widths;
    console.log(
      `PASS [${engine.name}]: adaptive layout gate — ` +
      `rail@${w.railOpenWidth}px (rail=${w.railWidth}px, content ${w.contentBeforeRail}px->${w.contentWithRail}px, table=${w.tableWidth}px fits@${w.tableFittedAt}px); ` +
      `no-JS standalone table@390=${r.noJsTable390}px`
    );
  }
  if (shotsDir) console.log(`Adaptive report & screenshots written to ${path.relative(ROOT, shotsDir)}/`);
})().catch(err => { console.error(err); process.exit(1); });
