// NODE_PATH=... node test/modules/data.cjs [screenshot-directory]. BUNDLE=1 tests alongside every other module.
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const root = path.join(__dirname, '../..');
const ruby = String.raw`
require "json"; require ARGV[0] + "/lib/bauplan_ui"
index = 0
page = JSON.parse(File.read(ARGV[0] + "/catalog/data.json")).flat_map { |name, e|
  [["example", e["example"]], *e["variants"].to_a].map { |title, node|
    index += 1
    %(<section data-demo="#{name}:#{title}"><h2>#{name}: #{title}</h2><form>#{BauplanUI.render(node, scope: "d#{index}")}</form></section>) } }.join
css = ENV["BUNDLE"] ? BauplanUI.asset("css") : %w[assets/bauplan-ui.css assets/patterns.css assets/modules/data.css].map { |f| File.read(File.join(ARGV[0], f)) }.join("\n")
css += BauplanUI::ComponentTokens.css unless ENV["BUNDLE"]
puts %(<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Data</title><style>#{css} body{margin:0}main{padding:16px;background:var(--canvas);display:grid;gap:24px;grid-template-columns:minmax(0,1fr)}section{background:var(--paper);padding:18px;border-radius:16px;min-width:0}h2{font-size:12px;margin:0 0 14px}</style><body class="bpu"><main>#{page}</main></body></html>)`;
const render = script => execFileSync('bundle', ['exec', 'ruby', '-e', script, root], {cwd: root, encoding: 'utf8', maxBuffer: 1e8});
const html = render(ruby);
const script = process.env.BUNDLE
  ? {content: render('require ARGV[0] + "/lib/bauplan_ui"; puts BauplanUI.asset("js")')}
  : {path: path.join(root, 'assets/modules/data.js')};

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
  try {
    const page = await browser.newPage({viewport: {width: 1000, height: 900}, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles', locale: 'en-US'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(3000);
    await page.setContent(html);
    const demo = name => page.locator(`[data-demo="${name}"]`);

    // Without JavaScript every record is still present, and enhancing keeps the served calendar unchanged.
    const served = () => page.$$eval('[data-bpu-cal]', list => list.map(cal => [...cal.querySelectorAll('td')].map(td =>
      [td.getAttribute('aria-selected'), td.dataset.bpuPart, td.firstChild.dataset.bpuDay, td.firstChild.getAttribute('aria-label'), td.firstChild.getAttribute('aria-disabled'), td.innerText, td.querySelectorAll('i').length].join('|'))));
    assert.equal(await demo('data_table:example').locator('tbody tr:visible').count(), 12);
    const before = await served();
    await page.addScriptTag(script);
    await page.addScriptTag(script);
    assert.deepEqual(await served(), before);

    // Data table
    const t = demo('data_table:example'), names = () => t.locator('tbody tr:visible td:nth-child(2)').allInnerTexts();
    const status = () => t.locator('[data-bpu-status]').innerText();
    assert.deepEqual(await names(), ['Atrium house', 'Garden court', 'Glass pavilion', 'Brick gallery', 'Stair hall']);
    await page.evaluate(() => { window.seen = []; document.addEventListener('bauplan-ui:change', e => seen.push(e.detail)); });
    await t.getByRole('button', {name: 'Views'}).click();
    assert.deepEqual((await names()).slice(0, 2), ['Garden court', 'Glass pavilion'], 'third press restores the served order');
    await t.getByRole('button', {name: 'Views'}).click();
    assert.deepEqual((await names()).slice(0, 2), ['Reading room', 'Canal house']);
    await t.getByRole('button', {name: 'Issued'}).focus(); await page.keyboard.press('Enter');
    assert.deepEqual((await names()).slice(0, 2), ['Orchard shed', 'Stair hall']);
    assert.equal(await t.locator('[aria-sort]').count(), 1);
    await t.getByRole('button', {name: 'Next page'}).click(); await t.getByRole('button', {name: 'Next page'}).click();
    assert.deepEqual(await names(), ['Timber annex', 'Linen workshop']);
    assert.equal(await status(), '11–12 of 12');
    assert.equal(await page.evaluate(() => document.activeElement.title), 'Previous page');
    await t.getByRole('searchbox').fill('leo pub');
    assert.equal(await status(), '1–3 of 3 (12 total)');
    await page.keyboard.press('Enter');
    await t.getByLabel('Select all rows on this page').check({force: true});
    assert.equal(await t.locator('[data-bpu-selected]').innerText(), '3 selected');
    await t.getByRole('searchbox').fill('zzz'); assert(await t.locator('[data-bpu-none]').isVisible());
    await t.getByRole('button', {name: 'Reset'}).click();
    assert.equal(await status(), '1–5 of 12');
    assert(await page.evaluate(() => document.activeElement.matches('[data-bpu-search]')));
    assert(await t.locator('[data-bpu-all]').evaluate(e => e.indeterminate || !e.checked));
    assert.deepEqual(await t.locator('form').evaluate(f => new FormData(f).getAll('project_ids[]').sort()), ['Glass pavilion', 'Orchard shed', 'Stair hall']);
    await t.getByLabel('Filter by Status').selectOption('Draft'); assert.equal(await status(), '1–2 of 2 (12 total)');
    await t.getByLabel('Filter by Status').selectOption('');
    await t.getByRole('button', {name: 'Columns'}).click();
    await t.locator('[data-bpu-column="1"]').uncheck({force: true}); assert(!await t.locator('[data-bpu-sort="1"]').isVisible());
    await t.locator('[data-bpu-column="1"]').check({force: true});
    await page.keyboard.press('Escape'); assert.equal(await page.locator(':popover-open').count(), 0);
    await t.locator('tbody').evaluate(b => { const r = b.rows[0].cloneNode(true); delete r.dataset.bpuIndex; b.append(r); });
    await page.waitForFunction(() => document.querySelector('[data-demo="data_table:example"] [data-bpu-status]').textContent === '1–5 of 13');
    assert(await page.evaluate(() => seen.length > 5 && seen.at(-1).selected.length === 3));

    // Calendar keyboard, limits, month and leap-year math
    const c = demo('calendar:example'), focused = () => page.evaluate(() => document.activeElement.dataset.bpuDay);
    await c.locator('[data-bpu-day="2026-12-18"]').focus();
    for (const [press, day] of [['ArrowRight', '2026-12-19'], ['ArrowDown', '2026-12-26'], ['Home', '2026-12-21'], ['End', '2026-12-27'], ['PageDown', '2027-01-27'], ['Shift+PageDown', '2027-03-31'], ['ArrowRight', '2027-03-31'], ['PageUp', '2027-02-28']]) {
      await page.keyboard.press(press); assert.equal(await focused(), day, press);
    }
    await page.keyboard.press('Enter'); // a Sunday, unavailable
    assert.equal(await c.locator('[name=session_on]').inputValue(), '2026-12-18');
    await page.keyboard.press('PageUp'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Space');
    assert.equal(await c.locator('[name=session_on]').inputValue(), '2027-01-30');
    assert.match(await c.locator('[data-bpu-agenda]').innerText(), /Nothing scheduled/);
    await c.getByRole('button', {name: 'Previous month'}).click();
    await c.locator('[data-bpu-day="2026-12-22"]').click(); assert.match(await c.locator('[data-bpu-agenda]').innerText(), /Daylight study/);
    assert.equal(await c.getByRole('button', {name: 'Previous month'}).getAttribute('aria-disabled'), 'true');
    assert.equal(await c.locator('[data-bpu-day][tabindex="0"]').count(), 1);
    await c.locator('form').evaluate(f => f.reset()); await page.waitForTimeout(30);
    assert.equal(await c.locator('td[aria-selected=true] button').getAttribute('data-bpu-day'), '2026-12-18');

    const r = demo('calendar:Date range'), span = () => r.locator('input[type=hidden]').evaluateAll(l => l.map(e => e.value));
    await r.locator('[data-bpu-day="2026-12-20"]').click(); assert.deepEqual(await span(), ['2026-12-20', '']);
    await r.locator('[data-bpu-day="2026-12-23"]').hover(); assert.equal(await r.locator('[data-bpu-preview]').count(), 3);
    await r.locator('[data-bpu-day="2026-12-16"]').click(); assert.deepEqual(await span(), ['2026-12-16', '2026-12-20']);
    await r.getByRole('button', {name: 'Last week'}).click(); assert.deepEqual(await span(), ['2026-12-25', '2026-12-31']);
    await r.getByRole('button', {name: 'Clear'}).click(); assert.deepEqual(await span(), ['', '']);
    const j = demo('calendar:Month and year menus');
    await j.getByLabel('Year').selectOption('2024'); await j.getByLabel('Month', {exact: true}).selectOption('2');
    assert(await j.locator('[data-bpu-day="2024-02-29"]').isVisible()); assert.equal(await j.locator('[data-bpu-title]').textContent(), 'February 2024');
    await demo('calendar:Disabled').locator('[data-bpu-day="2026-12-10"]').click({force: true}); assert.equal(await demo('calendar:Disabled').locator('[aria-selected=true] button').getAttribute('data-bpu-day'), '2026-12-18');

    // Picker
    const p = demo('date_picker:example'), input = p.locator('input[type=date]'), open = p.locator('[popovertarget]');
    await open.click(); await page.waitForTimeout(50); assert.equal(await focused(), '2027-01-15');
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Enter');
    assert.equal(await input.inputValue(), '2027-01-14'); assert.equal(await page.locator(':popover-open').count(), 0);
    assert(await open.evaluate(e => e === document.activeElement), 'focus returns to the button');
    await input.focus(); await page.keyboard.press('Alt+ArrowDown'); await page.waitForTimeout(50); assert.equal(await focused(), '2027-01-14');
    await page.keyboard.press('Escape');
    await input.focus(); await page.keyboard.type('01162027'); await page.keyboard.press('Tab');
    assert.equal(await input.inputValue(), '2027-01-16'); assert(await input.evaluate(e => e.validity.customError));
    const pr = demo('date_picker:Range with presets');
    await pr.locator('[popovertarget]').click(); await pr.getByRole('button', {name: 'Full week'}).click();
    assert.deepEqual(await pr.locator('form').evaluate(f => [...new FormData(f)].flat()), ['from', '2027-01-11', 'to', '2027-01-17']);

    // Chart readout
    const plot = demo('chart:example').locator('[data-bpu-point]');
    assert(await demo('chart:example').locator('summary').evaluate(el => el.offsetHeight >= 24));
    await plot.first().focus(); await page.keyboard.press('End');
    assert(await plot.last().evaluate(e => e === document.activeElement)); assert(await plot.last().locator('.bpu-viz-tip').isVisible());
    await page.keyboard.press('Escape'); assert(!await plot.last().locator('.bpu-viz-tip').isVisible());

    // Turbo: cached snapshot with an open popover, then a replaced fragment
    await open.click();
    await page.evaluate(() => { document.dispatchEvent(new Event('turbo:before-cache')); document.body.replaceWith(document.body.cloneNode(true)); });
    assert.equal(await page.locator(':popover-open').count(), 0);
    await t.getByRole('button', {name: 'Project'}).click(); assert.equal((await names())[0], 'Atrium house');

    await page.addScriptTag({path: require.resolve('axe-core/axe.min.js')});
    for (const theme of ['light', 'dark']) {
      await page.evaluate(v => { document.body.dataset.theme = v; }, theme);
      for (const width of [320, 480, 1000]) {
        await page.setViewportSize({width, height: 900});
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflow at ${width}`);
        if (process.argv[2]) await page.screenshot({path: `${process.argv[2]}/data-${theme}-${width}.png`, fullPage: true});
      }
      await p.locator('[popovertarget]').click(); await page.waitForTimeout(50);
      if (process.argv[2]) await page.screenshot({path: `${process.argv[2]}/pop-${theme}.png`});
      const found = await page.evaluate(async () => (await axe.run(document, {runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'], rules: {region: {enabled: false}, 'page-has-heading-one': {enabled: false}}})).violations.map(v => [v.id, v.nodes.length, v.nodes[0].target[0], v.nodes[0].failureSummary]));
      assert.deepEqual(found, [], theme);
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(errors, []);
    console.log('PASS: data tables, calendars, pickers, charts, Turbo lifecycle, axe in both themes, 320 to 1000px');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
