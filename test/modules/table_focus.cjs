// ENGINE=webkit node test/modules/table_focus.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {join} = require('node:path');
const {describe, before, after, it} = require('node:test');
const engine = process.env.ENGINE || 'chromium';
const {css, js, html} = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  drawings = {ui: :data_table, id: 'drawings', label: 'Drawings', page_size: 2, presentation: :adaptive,
    columns: [{key: 'drawing', label: 'Drawing'}, {key: 'stage', label: 'Stage', filter: true}],
    rows: [[{value: 'West elevation'}, {value: 'Draft'}], [{value: 'East elevation'}, {value: 'Draft'}],
           [{value: 'Roof plan'}, {value: 'Signed'}]]}
  dialog = {ui: :dialog, title: 'Studio construction drawings', children: [drawings],
    trigger: {ui: :button, label: 'View drawings'}}
  rooms = {ui: :data_table, id: 'rooms', label: 'Rooms', page_size: 2, presentation: :adaptive, search: false,
    columns: [{key: 'room', label: 'Room', filter: true}, {key: 'status', label: 'Inspection status', filter: true},
              {key: 'plans', label: 'Plans', sortable: false}],
    rows: [[{value: 'Studio'}, {value: 'Awaiting structural review'}, {value: '', content: dialog}],
           [{value: 'Atrium'}, {value: 'Awaiting structural review'}, {value: ''}],
           [{value: 'Yard'}, {value: 'Approved'}, {value: ''}]]}
  supplies = {ui: :data_table, id: 'supplies', label: 'Supplies',
    columns: [{key: 'supply', label: 'Supply'}], rows: [[{value: 'Oak panels'}]]}
  puts JSON.generate(css: BauplanUI.asset('css'), js: BauplanUI.asset('js'),
    html: BauplanUI.render(rooms, scope: 'rooms') + BauplanUI.render(supplies, scope: 'supplies'))
`], {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));

async function focused(locator, message) {
  assert(await locator.evaluate(el => el === document.activeElement), message);
}
function table(page, id) {
  const root = page.locator(`#${id}`);
  const toolbar = root.locator(':scope > .bpu-data-bar');
  const footer = root.locator(':scope > .bpu-data-foot');
  return {root, search: toolbar.getByRole('searchbox'), reset: toolbar.getByRole('button', {name: 'Reset'}),
    size: footer.getByLabel('Rows per page'), pages: footer.locator('[data-bpu-pages]'),
    previous: footer.getByRole('button', {name: 'Previous page'}), next: footer.getByRole('button', {name: 'Next page'})};
}

async function checkPage(t, page, last) {
  assert.equal(await t.pages.textContent(), `Page ${page} of 2`);
  assert.equal(await t.previous.isDisabled(), !last);
  assert.equal(await t.next.isDisabled(), last);
}

let browser;
before(async () => {
  browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
});
after(async () => browser?.close());

for (const phone of [false, true]) for (const scheme of ['light', 'dark']) {
  const label = `${phone ? 'phone' : 'desktop'}-${scheme}`;
  describe(`${engine} ${label}`, () => {
    async function check(run) {
      const page = await browser.newPage({viewport: {width: phone ? 390 : 1120, height: 820}, colorScheme: scheme,
        hasTouch: phone, isMobile: phone && engine !== 'firefox', reducedMotion: 'reduce'});
      page.setDefaultTimeout(4000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      try {
        await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width"><style>${css}</style>
          <body class="bpu" data-theme="${scheme}">${html}</body>`);
        await page.addScriptTag({content: js});
        const shot = async name => {
          if (process.env.SHOTS) await page.screenshot({path: join(process.env.SHOTS_DIR || 'build/29-table-focus', engine, `${label}-${name}.png`)});
        };
        await run(page, table(page, 'rooms'), shot);
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    }

    it('returns keyboard focus from Reset to the active filter when search is absent', () => check(async (page, rooms, shot) => {
      const status = rooms.root.getByLabel('Filter by Inspection status');
      await status.selectOption('Awaiting structural review');
      await status.focus();
      await page.keyboard.press('Tab');
      await focused(rooms.reset, 'Tab from the filter should reach Reset');
      await page.keyboard.press('Enter');
      await shot('reset');
      assert.equal(await status.inputValue(), '');
      assert(await rooms.reset.isHidden());
      await checkPage(rooms, 1, false);
      await focused(status, 'Reset should focus the filter it cleared, not the untouched Room filter');
    }));

    it('returns keyboard focus to the newly enabled pager button in either direction', () => check(async (page, rooms, shot) => {
      await rooms.size.focus();
      await page.keyboard.press('Tab');
      await focused(rooms.next, 'Tab should skip disabled Previous on page one');
      await page.keyboard.press('Enter');
      await checkPage(rooms, 2, true);
      await focused(rooms.previous, 'Next on page one should focus Previous');
      await page.keyboard.press('Space');
      await shot('previous');
      await checkPage(rooms, 1, false);
      await focused(rooms.next, 'Previous on page two should focus the newly enabled Next');
    }));

    it('keeps focus transfers inside the nested table and preserves outside focus on refresh', () => check(async (page, rooms, shot) => {
      const supplies = table(page, 'supplies');
      await supplies.search.focus();
      await page.evaluate(() => document.dispatchEvent(new Event('turbo:morph')));
      await focused(supplies.search, 'refresh must not move focus into another table');
      const status = rooms.root.getByLabel('Filter by Inspection status');
      await status.selectOption('Awaiting structural review');
      await focused(supplies.search, 'changing another table must not steal focus');
      await rooms.reset.evaluate(el => el.click()); // activate without transferring focus
      await focused(supplies.search, 'unfocused Reset must not steal focus');
      assert.equal(await status.inputValue(), '');
      await status.selectOption('Awaiting structural review');

      await rooms.root.getByRole('button', {name: 'View drawings'}).press('Enter');
      const drawings = table(page, 'drawings');
      const stage = drawings.root.getByLabel('Filter by Stage');
      await stage.selectOption('Draft');
      await stage.focus();
      await page.keyboard.press('Tab');
      await focused(drawings.reset, 'Tab should reach the nested Reset');
      await page.keyboard.press('Enter');
      await focused(drawings.search, 'Reset should continue to prefer its own search');
      assert.equal(await stage.inputValue(), '');
      assert.equal(await status.inputValue(), 'Awaiting structural review');
      await drawings.next.press('Enter');
      await checkPage(drawings, 2, true);
      await focused(drawings.previous, 'nested Next should focus its own Previous');
      await page.keyboard.press('Enter');
      await shot('nested-open');
      await focused(drawings.next, 'nested Previous should focus its own Next');
      assert.equal(await rooms.pages.textContent(), 'Page 1 of 1');
    }));

    if (phone) it('supports touch Reset and paging', () => check(async (page, rooms) => {
      if (engine === 'chromium') assert(await page.evaluate(() => matchMedia('(pointer: coarse)').matches));
      const status = rooms.root.getByLabel('Filter by Inspection status');
      await status.selectOption('Awaiting structural review');
      await rooms.reset.tap();
      assert.equal(await status.inputValue(), '');
      assert(await rooms.reset.isHidden());
      await rooms.next.tap();
      await checkPage(rooms, 2, true);
      await rooms.previous.tap();
      await checkPage(rooms, 1, false);
    }));
  });
}
