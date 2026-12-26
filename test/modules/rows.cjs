const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const root = path.join(__dirname, '../..');
const fixture = String.raw`
require_relative "lib/bauplan_ui"
def variant(name) = BauplanUI.catalog.fetch(name).fetch("variants").fetch("Row actions")
queue = variant("data_table")
index = {ui: :index, title: "Shortlist", headers: ["Track"], rows: [
  {label: "Queue Atrium house", action: "queue#add", cells: [{ui: :text, text: "Atrium house"}]},
  [{ui: :text, text: "Canal house"}]
]}
puts '<!doctype html><html lang="en"><meta charset="utf-8"><title>Row actions</title>'
puts "<style>#{BauplanUI.asset('css')} body {background:var(--canvas)}</style>"
puts '<body class="bpu"><main><h1>Row actions</h1>'
puts BauplanUI.render(variant("table").merge("id" => "review"))
puts BauplanUI.render(queue.merge("id" => "queue"))
puts BauplanUI.render(queue.merge("id" => "picks", "select_name" => "tracks[]", "row_key" => "title"))
puts BauplanUI.render(index.merge(id: "shortlist"))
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
    assert.equal(await tabIntoRows(review), 'Open Atrium house');
    assert.equal(await queue.locator('td[data-bpu-col="1"] > [data-bpu-primary]:first-child').count(), 3);
    const script = render('require_relative "lib/bauplan_ui"; puts BauplanUI.asset("js")');
    await page.addScriptTag({content: script});
    await page.addScriptTag({content: script});
    await page.evaluate(() => {
      window.clicks = [];
      document.addEventListener('click', event => {
        const button = event.target.closest('[data-bpu-primary], [data-action]');
        if (!button) return;
        if (button.matches('a')) event.preventDefault();
        clicks.push(button.getAttribute('aria-label') || button.title);
      });
    });
    const clicks = () => page.evaluate(() => window.clicks.splice(0));
    await page.keyboard.press('Enter');
    await review.getByRole('button', {name: 'Play Atrium house'}).click();
    await review.getByText('Canal house', {exact: true}).click();
    assert.deepEqual(await clicks(), ['Open Atrium house', 'Play Atrium house', 'Open Canal house']);

    await queue.getByRole('button', {name: 'Plays'}).click();
    assert.deepEqual(await queue.locator('tbody [data-bpu-col="2"]').allInnerTexts(), ['94', '812', '1,200']);
    await queue.getByText('94', {exact: true}).click();
    await queue.getByText('812', {exact: true}).click();
    assert.deepEqual(await clicks(), ['Play Brick gallery']);
    await queue.getByRole('button', {name: 'Columns'}).click();
    await queue.locator('[data-bpu-column="1"]').uncheck({force: true});
    await page.keyboard.press('Escape');
    assert.equal(await queue.locator('td[data-bpu-col="2"] > [data-bpu-primary]:first-child').count(), 3);
    assert.equal(await queue.locator('[data-bpu-primary]').count(), 3);
    await queue.locator('.bpu-scroll').focus();
    await page.keyboard.press('Tab'); // Plays header
    await page.keyboard.press('Tab'); // first enabled action
    assert(await queue.getByRole('button', {name: 'Play Brick gallery'}).evaluate(el =>
      el === document.activeElement && getComputedStyle(el.closest('tr')).outlineStyle !== 'none'));
    await page.keyboard.press('Space');
    assert.deepEqual(await clicks(), ['Play Brick gallery']);
    await queue.getByRole('searchbox').fill('play');
    assert(await queue.locator('[data-bpu-none]').isVisible(), 'hidden action labels do not change search results');
    await queue.getByRole('searchbox').fill('Glass');
    await queue.getByText('1,200', {exact: true}).click();
    assert.deepEqual(await clicks(), ['Play Glass pavilion']);
    await queue.getByRole('searchbox').fill('');

    await picks.locator('tbody .bpu-choice').first().click();
    assert(await picks.getByLabel('Select Brick gallery').isChecked());
    assert.deepEqual(await clicks(), []);
    await picks.getByText('Brick gallery', {exact: true}).click();
    assert.deepEqual(await clicks(), ['Play Brick gallery']);

    await page.evaluate(() => {
      document.dispatchEvent(new Event('turbo:before-cache'));
      document.body.replaceWith(document.body.cloneNode(true));
      document.dispatchEvent(new Event('turbo:morph'));
    });
    assert.equal(await tabIntoRows(index), 'Queue Atrium house');
    await page.keyboard.press('Enter');
    await index.getByText('Canal house').click();
    await queue.getByText('812', {exact: true}).click();
    assert.deepEqual(await clicks(), ['Queue Atrium house', 'Play Brick gallery']);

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
