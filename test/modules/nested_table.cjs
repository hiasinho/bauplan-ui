// ENGINE=webkit node test/modules/nested_table.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const engine = process.env.ENGINE || 'chromium';
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  drawings = {ui: :data_table, id: 'drawings', label: 'Drawings', presentation: :adaptive,
    page_size: 3, select_name: 'drawings[]', row_key: 'drawing', column_menu: true,
    bulk_actions: [{ui: :button, label: 'Print'}],
    columns: [{key: 'drawing', label: 'Drawing'}, {key: 'stage', label: 'Stage', filter: true}],
    rows: [[{value: 'West elevation'}, {value: 'Draft'}], [{value: 'East elevation'}, {value: 'Draft'}],
           [{value: 'Roof plan'}, {value: 'Signed'}]]}
  dialog = {ui: :dialog, title: 'Studio construction drawings', children: [drawings],
    trigger: {ui: :button, label: 'View drawings'}}
  rooms = {ui: :data_table, id: 'rooms', label: 'Rooms', presentation: :adaptive, page_size: 2,
    columns: [{key: 'room', label: 'Room'}, {key: 'state', label: 'State', filter: true},
              {key: 'plans', label: 'Plans', sortable: false}],
    rows: [[{value: 'Studio'}, {value: 'Open'}, {value: '', content: dialog}],
           [{value: 'Atrium'}, {value: 'Open'}, {value: ''}], [{value: 'Yard'}, {value: 'Closed'}, {value: ''}]]}
  puts JSON.generate(css: BauplanUI.asset('css'), js: BauplanUI.asset('js'),
    desktop: BauplanUI.render(rooms.merge(select_name: 'rooms[]', row_key: 'room')),
    phone: BauplanUI.render(rooms.merge(search: false)))
`], {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));

async function check(browser, phone) {
  const page = await browser.newPage({viewport: {width: phone ? 375 : 960, height: 812},
    hasTouch: phone, isMobile: phone && engine !== 'firefox', reducedMotion: 'reduce'});
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width"><style>${fixture.css}</style>
    <body class="bpu" data-theme="${phone ? 'dark' : 'light'}">${phone ? fixture.phone : fixture.desktop}</body>`);
  await page.addScriptTag({content: fixture.js});
  await page.evaluate(() => document.addEventListener('bauplan-ui:change', e => { window.last = [e.target.id, e.detail]; }));
  const button = (root, name) => root.getByRole('button', {name, exact: true});
  const selectAll = root => root.getByRole('checkbox', {name: /Select all/}).press('Space');
  const names = root => root.locator('tbody td[data-bpu-col="0"]:visible').allTextContents();
  const dialog = page.getByRole('dialog'), trigger = button(page, 'View drawings');
  assert.equal(await page.getByRole('status').textContent(), '1–2 of 3');
  await trigger.press('Enter');
  await button(dialog, 'Drawing').press('Enter');
  await dialog.getByLabel('Filter by Stage').selectOption('Draft');
  assert.deepEqual(await names(dialog), ['East elevation', 'West elevation']);
  await dialog.getByRole('searchbox').fill('east');
  await selectAll(dialog);
  assert(await dialog.getByText('1 selected').isVisible());
  await button(dialog, 'Columns').click();
  await dialog.getByRole('checkbox', {name: 'Stage'}).press('Space');
  await page.keyboard.press('Escape');
  assert.equal(await dialog.getByRole('status').textContent(), '1–1 of 1 (3 total)');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state: 'hidden'});
  assert(await trigger.evaluate(el => el === document.activeElement));

  // A refresh without its own sort, search or selection must not borrow the dialog's state.
  await page.getByLabel('Filter by State').selectOption('Open');
  assert.deepEqual(await names(page), ['Studio', 'Atrium']);
  assert(await button(page, 'State').isVisible());
  assert.deepEqual(await page.evaluate(() => window.last), ['rooms',
    {page: 1, sort: null, direction: null, search: '', selected: []}]);
  await button(page, 'Reset').click();
  await button(page, 'Room').press('Enter');
  assert.deepEqual(await names(page), ['Atrium', 'Studio']);
  if (!phone) {
    await selectAll(page);
    assert.deepEqual(await page.evaluate(() => window.last[1].selected), ['Atrium', 'Studio']);
    await page.getByRole('searchbox').fill('east');
    assert.equal(await page.getByText('No rows match these filters').filter({visible: true}).count(), 1);
    await button(page, 'Reset').click();
  }
  await button(page, 'Next page').click();
  assert.deepEqual(await names(page), ['Yard']);
  await button(page, 'Previous page').click();
  await trigger.press('Enter');
  assert.equal(await dialog.getByRole('searchbox').inputValue(), 'east');
  assert.equal(await dialog.getByLabel('Filter by Stage').inputValue(), 'Draft');
  assert(!await button(dialog, 'Stage').isVisible());
  assert.equal(await dialog.getByRole('status').textContent(), '1–1 of 1 (3 total)');
  assert(await dialog.getByText('1 selected').isVisible());
  await button(dialog, 'Reset').click();
  assert.deepEqual(await names(dialog), ['East elevation', 'Roof plan', 'West elevation']);
  assert.deepEqual(await page.evaluate(() => window.last), ['drawings',
    {page: 1, sort: 'Drawing', direction: 'ascending', search: '', selected: ['East elevation']}]);
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    await check(browser, false);
    await check(browser, true);
    console.log(`Nested table passed (${engine})`);
  } finally { await browser.close(); }
})();
