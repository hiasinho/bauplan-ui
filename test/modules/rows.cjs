const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const root = path.join(__dirname, '../..');
const fixture = String.raw`
require_relative "lib/timbre_ui"
def variant(name) = Timbre.catalog.fetch(name).fetch("variants").fetch("Row actions")
queue = variant("data_table")
index = {ui: :index, title: "Shortlist", headers: ["Track"], rows: [
  {label: "Queue Afterglow", action: "queue#add", cells: [{ui: :text, text: "Afterglow"}]},
  [{ui: :text, text: "Low Tide"}]
]}
puts '<!doctype html><html lang="en"><meta charset="utf-8"><title>Row actions</title>'
puts "<style>#{Timbre.asset('css')} body {background:var(--canvas)}</style>"
puts '<body class="tmb"><main><h1>Row actions</h1>'
puts Timbre.render(variant("table").merge("id" => "review"))
puts Timbre.render(queue.merge("id" => "queue"))
puts Timbre.render(queue.merge("id" => "picks", "select_name" => "tracks[]", "row_key" => "title"))
puts Timbre.render(index.merge(id: "shortlist"))
puts '</main></body></html>'`;
const render = script => execFileSync('bundle', ['exec', 'ruby', '-e', script], {cwd: root, encoding: 'utf8', maxBuffer: 1e7});

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
  try {
    const page = await browser.newPage({viewport: {width: 1000, height: 900}, reducedMotion: 'reduce'});
    page.setDefaultTimeout(3000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setContent(render(fixture));
    const review = page.locator('#review'), queue = page.locator('#queue'), picks = page.locator('#picks');
    const index = page.locator('#shortlist');
    const tabIntoRows = async table => {
      await table.getByRole('region').focus();
      await page.keyboard.press('Tab');
      return page.evaluate(() => document.activeElement.getAttribute('aria-label'));
    };
    // A native link is reachable even before the delegated click handler loads.
    assert.equal(await tabIntoRows(review), 'Open Afterglow');
    assert.equal(await queue.locator('td[data-tmb-col="1"] > [data-tmb-primary]:first-child').count(), 3);
    const script = render('require_relative "lib/timbre_ui"; puts Timbre.asset("js")');
    await page.addScriptTag({content: script});
    await page.addScriptTag({content: script});
    await page.evaluate(() => {
      window.clicks = [];
      document.addEventListener('click', event => {
        const button = event.target.closest('[data-tmb-primary], [data-action]');
        if (!button) return;
        if (button.matches('a')) event.preventDefault();
        clicks.push(button.getAttribute('aria-label') || button.title);
      });
    });
    const clicks = () => page.evaluate(() => window.clicks.splice(0));
    await page.keyboard.press('Enter');
    await review.getByRole('button', {name: 'Play Afterglow'}).click();
    await review.getByText('Low Tide', {exact: true}).click();
    assert.deepEqual(await clicks(), ['Open Afterglow', 'Play Afterglow', 'Open Low Tide']);

    await queue.getByRole('button', {name: 'Plays'}).click();
    assert.deepEqual(await queue.locator('tbody [data-tmb-col="2"]').allInnerTexts(), ['94', '812', '1,200']);
    await queue.getByText('94', {exact: true}).click();
    await queue.getByText('812', {exact: true}).click();
    assert.deepEqual(await clicks(), ['Play Copper Rain']);
    await queue.getByRole('button', {name: 'Columns'}).click();
    await queue.locator('[data-tmb-column="1"]').uncheck({force: true});
    await page.keyboard.press('Escape');
    assert.equal(await queue.locator('td[data-tmb-col="2"] > [data-tmb-primary]:first-child').count(), 3);
    assert.equal(await queue.locator('[data-tmb-primary]').count(), 3);
    await queue.locator('.tmb-scroll').focus();
    await page.keyboard.press('Tab'); // Plays header
    await page.keyboard.press('Tab'); // first enabled action
    assert(await queue.getByRole('button', {name: 'Play Copper Rain'}).evaluate(el =>
      el === document.activeElement && getComputedStyle(el.closest('tr')).outlineStyle !== 'none'));
    await page.keyboard.press('Space');
    assert.deepEqual(await clicks(), ['Play Copper Rain']);
    await queue.getByRole('searchbox').fill('play');
    assert(await queue.locator('[data-tmb-none]').isVisible(), 'hidden action labels do not change search results');
    await queue.getByRole('searchbox').fill('Night');
    await queue.getByText('1,200', {exact: true}).click();
    assert.deepEqual(await clicks(), ['Play Night Swim']);
    await queue.getByRole('searchbox').fill('');

    await picks.locator('tbody .tmb-choice').first().click();
    assert(await picks.getByLabel('Select Copper Rain').isChecked());
    assert.deepEqual(await clicks(), []);
    await picks.getByText('Copper Rain', {exact: true}).click();
    assert.deepEqual(await clicks(), ['Play Copper Rain']);

    await page.evaluate(() => {
      document.dispatchEvent(new Event('turbo:before-cache'));
      document.body.replaceWith(document.body.cloneNode(true));
      document.dispatchEvent(new Event('turbo:morph'));
    });
    assert.equal(await tabIntoRows(index), 'Queue Afterglow');
    await page.keyboard.press('Enter');
    await index.getByText('Low Tide').click();
    await queue.getByText('812', {exact: true}).click();
    assert.deepEqual(await clicks(), ['Queue Afterglow', 'Play Copper Rain']);

    await page.addScriptTag({path: require.resolve('axe-core/axe.min.js')});
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => { document.body.dataset.theme = value; }, theme);
      for (const width of [1000, 320]) {
        await page.setViewportSize({width, height: 900});
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), theme + ' ' + width);
      }
      const violations = await page.evaluate(async () => (await axe.run(document, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
      })).violations.map(v => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]));
      assert.deepEqual(violations, [], theme);
    }
    assert.deepEqual(errors, []);
    console.log('PASS: row actions, nested controls, sort, search, column toggling, Turbo and axe in both themes');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
