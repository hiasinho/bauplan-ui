const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const root = require('node:path').resolve(__dirname, '../..');

const markup = execFileSync('bundle', ['exec', 'ruby', '-e', `
  require_relative "lib/timbre_ui"
  catalog = JSON.parse(File.read("catalog/overlays.json"))
  catalog.each { |name, entry| puts Timbre.render(entry.fetch("example"), scope: name) }
  puts Timbre.render(ui: :drawer, trigger: {ui: :button, label: "Settings"}, title: "Options", scope: "nested",
    id: "nested", children: [catalog.fetch("popover").fetch("example")])
  puts Timbre.render(ui: :popover, trigger: {ui: :button, label: "Mix"}, scope: "outer",
    id: "outer", children: [catalog.fetch("drawer").fetch("example")])
  puts Timbre.render(ui: :popover, trigger: {ui: :button, label: "Schedule"}, scope: "dates",
    id: "dates", children: [{ui: :date_picker, label: "Session date", value:"2027-01-01"}])
  puts Timbre.render(ui: :toast, title: "Welcome", id: "flash", duration: 0, scope: "flash")
`], { cwd: root, encoding: 'utf8' });

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: {width: 900, height: 900} });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.setDefaultTimeout(3000);
    await page.setContent(`<!doctype html><html lang="en"><title>Studio</title><style>.tmb { background:var(--canvas) }</style>
      <body><main class="tmb tmb-stack" id="preview">${markup}</main></body></html>`);
    for (const file of ['timbre.css', 'patterns.css', 'modules/data.css', 'modules/overlays.css']) {
      await page.addStyleTag({path: root + '/assets/' + file});
    }
    for (const file of ['timbre.js', 'modules/data.js', 'modules/overlays.js', 'modules/overlays.js']) {
      await page.addScriptTag({path: root + '/assets/' + file});
    }
    await page.addScriptTag({path: require.resolve('axe-core/axe.min.js')});
    const scan = async () => {
      const result = await page.evaluate(async () => (await axe.run(document, {runOnly: {
        type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
      }})).violations.map(v => [v.id, v.nodes.map(n => [n.target, n.failureSummary])]));
      assert.deepEqual(result, []);
    };
    const open = name => page.locator(`[data-tmb-overlay="${name}"] > [data-tmb-opener]`).first();
    const press = key => page.keyboard.press(key);
    const focused = () => page.evaluate(() => document.activeElement.textContent.trim());
    const escape = async () => {
      await press('Escape');
      await page.waitForFunction(() => !document.querySelector('.tmb-modal[open],.tmb-float:popover-open'));
    };
    const visible = locator => locator.isVisible();
    assert(await visible(page.locator('#flash .tmb-toast')));
    await page.click('#flash [data-tmb-overlay-dismiss]');
    await page.evaluate(() => {
      const cached = document.querySelector('#flash');
      cached.replaceWith(cached.cloneNode(true));
    });
    assert(!await page.isVisible('#flash .tmb-toast'));
    await scan();
    await page.click('#dates > [data-tmb-opener]');
    await page.click('#dates .tmb-picker-open');
    await page.waitForSelector('#dates .tmb-pop:popover-open');
    await press('Escape');
    await page.waitForSelector('#dates .tmb-pop:popover-open', {state:'hidden'});
    assert(await page.isVisible('#dates .tmb-float'));
    await escape();
    await open('alert_dialog').click();
    assert.equal(await focused(), 'Cancel');
    await page.mouse.click(5, 5);
    assert(await page.isVisible('[role=alertdialog]'));
    await page.evaluate(() => document.addEventListener('timbre:confirm', e => e.preventDefault(), {once:true}));
    await page.click('[data-tmb-confirm]');
    assert(await page.isVisible('[role=alertdialog]'));
    await scan();
    await page.click('[data-tmb-confirm]');
    assert.equal(await focused(), 'Remove take');

    await open('sheet').click();
    await page.click('.tmb-sheet [data-tmb-close]');
    assert.equal(await focused(), 'Session credits');
    await open('drawer').click();
    await scan();
    const handle = await page.locator('.tmb-drawer[open] .tmb-drawer-handle').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 10);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 90);
    await page.mouse.up();
    assert(!await page.isVisible('.tmb-drawer[open]'));
    await page.click('#nested > [data-tmb-opener]');
    await page.click('#nested .tmb-overlay > [data-tmb-opener]');
    await press('Escape');
    assert(await page.isVisible('#nested .tmb-drawer'));
    assert.equal(await focused(), 'Channel view');
    await escape();
    await page.click('#outer > [data-tmb-opener]');
    await page.click('#outer .tmb-overlay > [data-tmb-opener]');
    await press('Escape');
    assert(await page.isVisible('#outer .tmb-popover'));
    assert.equal(await focused(), 'Playback options');
    await escape();

    await open('popover').click();
    await press('Tab');
    assert(await page.locator('.tmb-popover :focus').first().isChecked());
    await escape();
    await open('hover_card').hover();
    await page.waitForSelector('[data-tmb-overlay=hover_card] :popover-open');
    await escape();
    await open('hover_card').focus();
    await press('Enter');
    await escape();
    assert.equal(await focused(), 'Maya Chen');
    await open('tooltip').focus();
    await press('Enter');
    assert(await page.isVisible('[role=tooltip]'));
    await escape();

    await open('dropdown_menu').focus();
    await press('ArrowUp');
    assert.equal(await focused(), 'Archive');
    await press('Enter');
    assert(await page.isVisible('.tmb-menu:popover-open'));
    await press('c');
    assert.equal(await focused(), 'Credits');
    await scan();
    await press('Home');
    assert.equal(await focused(), 'Overview');
    await press('Tab');
    assert.equal(await focused(), 'Room tone.wav');
    await press('Shift+F10');
    assert.equal(await focused(), 'File details');
    await escape();
    await open('context_menu').click({button:'right'});
    assert.equal(await focused(), 'File details');
    await escape();

    await open('menubar').focus();
    await press('ArrowRight');
    assert.equal(await focused(), 'Tracks');
    await press('ArrowDown');
    assert.equal(await focused(), 'Stems');
    await press('ArrowRight');
    assert.equal(await focused(), 'Shortcuts');
    await scan();
    await escape();
    assert.equal(await focused(), 'Help');

    await open('command').click();
    const input = page.locator('.tmb-command-input');
    await input.fill('not found');
    assert(await page.isVisible('.tmb-command-empty'));
    assert.equal(await input.getAttribute('aria-activedescendant'), null);
    await input.fill('track');
    await press('ArrowDown');
    assert.equal(await page.textContent('[aria-selected=true] .tmb-item-label'), 'Ocean Floor');
    await scan();
    await page.evaluate(() => document.addEventListener('timbre:select', e => {
      window.selection = e.detail.value;
      e.preventDefault();
    }, {once:true}));
    await press('Enter');
    assert.equal(await page.evaluate(() => window.selection), 'Ocean Floor');
    assert(await input.isVisible());
    await press('Enter');
    assert(!await input.isVisible());

    await open('toast').click();
    assert.equal(await focused(), 'Preview notification');
    assert.match(await page.locator('.tmb-toast-live').first().textContent(), /Mixdown ready/);
    await page.click('.tmb-toast:popover-open [data-tmb-overlay-dismiss]');
    await page.evaluate(() => {
      const toast = document.querySelector('.tmb-toast');
      toast.dataset.tmbDuration = '150';
    });
    await open('toast').click();
    await press('Tab');
    await page.waitForTimeout(210);
    assert(await page.isVisible('.tmb-toast:popover-open'));
    await press('Shift+Tab');
    await page.waitForSelector('.tmb-toast:popover-open', {state:'hidden'});
    await page.evaluate(() => document.querySelector('.tmb').dataset.theme = 'dark');
    await page.setViewportSize({width:320, height:520});
    await scan();
    for (const name of ['sheet','drawer','command','alert_dialog','dropdown_menu','popover']) {
      await open(name).click();
      assert(await page.evaluate(() => {
        const {left,top,right,bottom} = document.querySelector('.tmb-modal[open],.tmb-float:popover-open').getBoundingClientRect();
        return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight;
      }), name);
      await escape();
    }
    await open('popover').click();
    await page.evaluate(() => {
      document.dispatchEvent(new Event('turbo:before-cache'));
      const el = document.querySelector('[data-tmb-overlay=popover]');
      el.replaceWith(el.cloneNode(true));
    });
    assert.equal(await open('popover').getAttribute('aria-expanded'), 'false');
    await open('popover').click();
    assert(await page.isVisible('.tmb-popover:popover-open'));
    await escape();
    assert.deepEqual(errors, []);
    console.log('PASS overlays: keyboard, pointer, events, axe, narrow screens and Turbo');
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
