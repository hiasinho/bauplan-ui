// DATA_ENGINE=firefox or webkit to exercise the same fixture in another engine.
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const engine = process.env.DATA_ENGINE || 'chromium';
const root = path.join(__dirname, '../..');
const ruby = source => execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rtimbre_ui', '-e', source], {
  cwd: root, encoding: 'utf8', maxBuffer: 1e7
});
const html = ruby(String.raw`
def variant(ui, name = "Adaptive rows") = Timbre.catalog[ui]["variants"][name]
def example(ui) = Timbre.catalog[ui]["example"]
puts '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Adaptive data</title>'
puts "<style>#{Timbre.asset('css')} body{margin:0;background:var(--canvas)} main{padding:10px}</style>"
puts '<body class="tmb"><main>'
# A blank value beyond the viewport used to position its .tmb-sr text outside the scroller.
wide = example("data_table")
puts Timbre.render(wide.merge("id" => "wide", "rows" => [wide["rows"][0][0...-1] + [{"value"=>""}]]))
puts '<form>'
puts Timbre.render(variant("data_table").merge("id" => "mixes"))
puts '</form>'
puts Timbre.render(variant("table").merge("id" => "fees"))
puts Timbre.render(variant("data_table","Row actions").merge("id" => "queue", "presentation" => "adaptive"))
long = {"key" => "reference", "label" => "RecordingReference" * 3, "filter" => true}
puts Timbre.render(ui: :data_table, id: "long", label: "References", presentation: :adaptive,
  columns: [long], rows: [[{value: "Afterglow" * 9}]], column_menu: true)
puts Timbre.render(example("chart").merge("id" => "plays"))
puts Timbre.render(ui: :chart, id: "dense", label: "International exports", type: :line,
  labels: %w[September October November December January February March April May June July August],
  series: [{name: "InternationalReissues" * 3, values: (1..12).to_a}])
puts Timbre.render(ui: :calendar, label: "Release date", clearable: true, value: "2026-12-01")
puts '</main></body></html>'`);

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    const page = await browser.newPage({viewport: {width: 320, height: 800}, hasTouch: true, reducedMotion: 'reduce'});
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setContent(html);
    const mixes = page.locator('#mixes'), fees = page.locator('#fees'), queue = page.locator('#queue');
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    const rowLayout = () => mixes.locator('tbody tr').first().evaluate(row => getComputedStyle(row).display);
    const selected = () => page.locator('form').evaluate(f => new FormData(f).getAll('mixes[]'));
    assert(await fits(), 'standalone blank cells must scroll inside the table');
    assert(await page.locator('#wide .tmb-scroll').evaluate(el => el.scrollWidth > el.clientWidth));
    assert.equal(await mixes.locator('tbody tr:visible').count(), 3, 'all records before enhancement');
    assert.equal(await rowLayout(), 'grid');
    assert.equal(await mixes.getByRole('table', {name:'Mix approvals'}).count(), 1);
    assert.equal(await mixes.getByRole('columnheader').count(), 6);
    assert.equal(await fees.getByRole('rowheader').count(), 3);
    assert.equal(await fees.locator('tfoot [data-tmb-cell-label]:visible').count(), 4);
    assert.equal(await mixes.getByRole('link', {name:'Open Night Swim'}).getAttribute('href'), '#preview');
    await page.addScriptTag({content: ruby('puts Timbre.asset("js")')});
    if (engine === 'chromium') {
      await page.addScriptTag({path: require.resolve('axe-core/axe.min.js')});
      for (const theme of ['light','dark']) {
        await page.evaluate(value => { document.body.dataset.theme = value; }, theme);
        const violations = await page.evaluate(async () => (await axe.run(document, {
          runOnly: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']
        })).violations.map(v => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]));
        assert.deepEqual(violations, [], theme);
      }
    }
    await page.evaluate(() => {
      window.clicked = [];
      document.addEventListener('click', event => {
        const action = event.target.closest('[data-tmb-primary],[data-action]');
        if (!action) return;
        event.preventDefault();
        clicked.push(action.getAttribute('aria-label') || action.title);
      });
    });

    for (const dir of ['ltr', 'rtl']) for (const density of ['compact','standard','comfortable']) {
      await page.evaluate(([dir,density]) => {
        document.body.dir = dir;
        document.body.dataset.density = density;
      }, [dir,density]);
      assert(await fits(), dir + ' ' + density);
      const overflow = await page.locator('[data-tmb-presentation=adaptive] .tmb-scroll, .tmb-data-bar, .tmb-data-foot')
        .evaluateAll(items => items.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => [el.parentElement.id, el.className, el.scrollWidth, el.clientWidth]));
      assert.deepEqual(overflow, [], dir + ' ' + density);
    }
    await page.evaluate(() => { document.body.dir = 'ltr'; document.body.dataset.density = 'standard'; });
    await mixes.getByRole('button', {name:'Plays', exact:true}).press('Enter');
    assert.equal(await mixes.locator('tbody tr:visible').first().locator('[data-tmb-col="0"]').textContent(), 'Night Swim');
    await mixes.getByLabel('Filter by Artist').selectOption('Leo Kim');
    await mixes.locator('thead .tmb-choice').tap();
    assert.deepEqual(await selected(), ['Night Swim','Copper Rain']);
    await mixes.getByRole('searchbox').fill('updated');
    assert(await mixes.locator('[data-tmb-none]').isVisible(), 'visual column labels must not enter text search');
    await mixes.getByRole('button', {name:'Reset'}).tap();
    await mixes.getByText('Night Swim', {exact:true}).tap();
    await mixes.getByRole('button', {name:'Play Night Swim'}).tap();
    assert.deepEqual(await page.evaluate(() => clicked), ['Open Night Swim', 'Play Night Swim']);
    const action = mixes.getByRole('link', {name:'Open Night Swim'});
    await action.focus();
    await page.setViewportSize({width: 960, height: 800});
    assert.equal(await rowLayout(), 'table-row');
    await mixes.evaluate(el => { el.style.width = '310px'; });
    assert.equal(await rowLayout(), 'grid', 'a narrow panel on a wide screen uses adaptive rows');
    assert(await action.evaluate(el => document.activeElement === el));
    assert.deepEqual(await selected(), ['Night Swim','Copper Rain']);
    await page.setViewportSize({width: 390, height: 840});
    const queueWeight = index => queue.locator('tbody tr:visible').first().locator('[data-tmb-col="'+index+'"]').evaluate(td => getComputedStyle(td).fontWeight);
    const titleWeight = await queueWeight(1);
    assert.notEqual(await queueWeight(2), titleWeight);
    await queue.getByRole('button', {name:'Columns'}).tap();
    await queue.locator('[data-tmb-column="1"]').uncheck({force:true});
    await page.keyboard.press('Escape');
    assert.equal(await queue.locator('td[data-tmb-col="2"] > [data-tmb-primary]:first-child').count(), 3);

    assert.equal(await queueWeight(2), titleWeight, 'a visible column inherits the hidden primary column emphasis');
    const points = page.locator('#plays [data-tmb-point]');
    const visible = () => page.locator('#plays .tmb-viz-tip:visible').allTextContents();
    await points.first().tap();
    assert.match((await visible())[0], /Mon.*4,200/);
    await points.last().tap();
    assert.equal((await visible()).length, 1);
    assert.match((await visible())[0], /Sun.*7,300/);
    assert(await points.last().evaluate(el => el.tabIndex === 0 && el === document.activeElement));
    await points.last().tap();
    assert.deepEqual(await visible(), []);
    await points.nth(1).tap();
    await page.locator('#plays figcaption').tap();
    assert.deepEqual(await visible(), []);
    await points.first().tap();
    await page.keyboard.press('ArrowRight');
    assert.match((await visible())[0], /Tue.*5,100/);
    await page.keyboard.press('Escape');
    assert.deepEqual(await visible(), []);
    await points.last().tap();
    await page.evaluate(() => {
      document.dispatchEvent(new Event('turbo:before-cache'));
      document.body.replaceWith(document.body.cloneNode(true));
      document.dispatchEvent(new Event('turbo:morph'));
    });
    assert.equal(await page.locator('[data-tmb-inspect],[data-tmb-quiet]').count(), 0);
    assert.deepEqual(await selected(), ['Night Swim','Copper Rain']);
    await points.first().tap();
    assert.match((await visible())[0], /Mon/);
    await page.setViewportSize({width: 320, height: 840});
    const dense = page.locator('#dense');
    await dense.locator('[data-tmb-point]').last().tap();
    assert(await dense.locator('.tmb-viz-tip:visible b').evaluate(el =>
      el.textContent === '12' && el.clientHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight))));
    assert(await dense.locator('.tmb-viz-labels bdi:visible').evaluateAll(labels => {
      const bounds = labels.map(label => label.getBoundingClientRect());
      return bounds.length === 6 && bounds.every((rect, i) => !i || bounds[i - 1].right <= rect.left);
    }), 'dense month labels must not overlap');
    await mixes.evaluate(el => { el.style.width = '240px'; });
    assert(await mixes.locator('.tmb-scroll').evaluate(el => el.clientWidth === el.scrollWidth));
    // Calendar clear must not trigger the bundled multi-select handler.
    await page.getByRole('button', {name:'Clear', exact:true}).tap();
    assert.equal(await page.locator('[data-tmb-date=start]').inputValue(), '');
    assert.deepEqual(errors, []);
    console.log('PASS: ' + engine + ' adaptive tables, local overflow, touch inspection and Turbo');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
