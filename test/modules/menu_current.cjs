// SHOTS=1 ENGINE=webkit node test/modules/menu_current.cjs
// MENU_BASELINE_LIB=/absolute/path/to/approved/lib captures the same menus without the new props.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const baseline = !!process.env.MENU_BASELINE_LIB;
const shots = process.env.SHOTS_DIR || path.join(root, 'build/210-menu/shots');
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', `-I${process.env.MENU_BASELINE_LIB || path.join(root, 'lib')}`,
  '-rbauplan_ui', '-e', `
  fresh = ENV['MENU_BASELINE_LIB'].nil?
  here = fresh ? {current: true} : {}
  hooks = ->(name) { fresh ? {popover_data: {'menu-target' => 'popover', name: name, action: 'toggle->menu#toggled'}} : {} }
  button = ->(label, icon) { {ui: :button, label: label, icon: icon, trailing: 'chevron-down'} }
  tree = {ui: :stack, data: {controller: 'menu'}, children: [
    {ui: :dropdown_menu, id: 'project', trigger: button.('Garden court', 'folder'), **hooks.('project'), items: [
      {label: 'Overview', icon: 'panels-top-left', href: '#overview'},
      {label: 'Drawings and revised north elevations', icon: 'layers', detail: '12 sheets', href: '#drawings', **here},
      {label: 'Room names', checked: true},
      {label: 'Archive', icon: 'file-archive', disabled: true}]},
    {ui: :context_menu, id: 'sheet', trigger: button.('Site plan.pdf', 'file-text'), **hooks.('sheet'), items: [
      {label: 'File details', icon: 'info', href: '#details', disabled: true, **here},
      {label: 'Version history', icon: 'clock', href: '#history'}]},
    {ui: :menubar, id: 'studio', label: 'Studio', menus: [
      {label: 'Project', items: [{label: 'Overview', href: '#overview'}, {label: 'Plans', href: '#plans', **here}]},
      {label: 'Help', items: [{label: 'Shortcuts', href: '#shortcuts'}]}]},
    {ui: :popover, id: 'layers', title: 'Show on plan', trigger: button.('Layers', 'layers'), **hooks.('layers'),
      children: [{ui: :checkbox, label: 'Dimensions'}]}]}
  puts JSON.generate(html: BauplanUI.render(tree), css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));

async function check(browser, phone, theme) {
  const page = await browser.newPage({viewport: {width: phone ? 360 : 900, height: 640}, hasTouch: phone,
    isMobile: phone && engine !== 'firefox', colorScheme: theme, reducedMotion: 'reduce'});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const shot = name => process.env.SHOTS && page.screenshot({animations: 'disabled',
    path: `${shots}/${baseline ? 'before' : 'after'}-${engine}-${phone ? 'phone' : 'desktop'}-${theme}-${name}.png`});
  const activate = target => phone ? target.tap() : target.click();
  const focused = target => target.and(page.locator(':focus')).waitFor();
  // Native toggles are queued, and a quick open and close can merge. Wait for each one.
  const seen = [];
  const toggled = (name, state) => {
    if (baseline) return;
    seen.push([name, state]);
    return page.waitForFunction(value => JSON.stringify(window.toggles) === value, JSON.stringify(seen));
  };
  try {
    await page.setContent(`<!doctype html><html lang="en"><title>Project</title><meta name="viewport" content="width=device-width">
      <style>${fixture.css}</style><body class="bpu" data-theme="${theme}"><main style="padding:16px">${fixture.html}</main></body></html>`);
    for (const file of ['@hotwired/stimulus/dist/stimulus.umd.js', 'axe-core/axe.min.js']) {
      await page.addScriptTag({path: path.join(root, 'node_modules', file)});
    }
    await page.addScriptTag({content: fixture.js});
    await page.evaluate(() => {
      window.toggles = [];
      Stimulus.Application.start().register('menu', class extends Stimulus.Controller {
        static targets = ['popover'];
        connect() { window.connected = true; }
        toggled(event) {
          const box = event.currentTarget;
          if (!this.popoverTargets.includes(box) || event.target !== box || event.bubbles) throw new Error('Expected a native toggle');
          window.toggles.push([box.dataset.name, event.newState]);
        }
      });
    });
    await page.waitForFunction(() => window.connected);

    const trigger = page.locator('#project > button'), menu = page.locator('#project > [role=menu]');
    await activate(trigger);
    await focused(menu.getByRole('menuitem', {name: 'Overview'}));
    await toggled('project', 'open');
    await shot('open');
    await page.keyboard.press('ArrowDown');
    const drawings = menu.getByRole('menuitem', {name: /^Drawings/});
    await focused(drawings);
    await shot('current-focus');
    assert(await menu.evaluate(el => el.scrollWidth <= el.clientWidth));
    if (phone && engine !== 'firefox') assert((await drawings.boundingBox()).height >= 44);
    if (!baseline) {
      assert.equal(await drawings.getAttribute('aria-current'), 'page');
      const problems = await page.evaluate(async () => (await axe.run('#project')).violations.map(v => `${v.id}: ${v.nodes[0].failureSummary}`));
      assert.deepEqual(problems, []);
    }
    await page.keyboard.press('Enter');
    await menu.waitFor({state: 'hidden'});
    await focused(trigger);
    await toggled('project', 'closed');
    assert.equal(await page.evaluate(() => location.hash), '#drawings');

    const sheet = page.locator('#sheet > button');
    await sheet.press('Shift+F10');
    const details = page.locator('#sheet').getByRole('menuitem', {name: 'File details'});
    await focused(details);
    await toggled('sheet', 'open');
    await shot('disabled-current');
    if (!baseline) assert.equal(await details.getAttribute('aria-current'), 'page');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => location.hash), '#drawings');
    await page.keyboard.press('Escape');
    await focused(sheet);
    await toggled('sheet', 'closed');

    await page.locator('#studio').getByRole('menuitem', {name: 'Project', exact: true}).press('ArrowUp');
    await focused(page.locator('#studio').getByRole('menuitem', {name: 'Plans'}));
    await shot('menubar');
    await page.keyboard.press('Escape');

    const layers = page.locator('#layers > button');
    await activate(layers);
    await focused(page.locator('#layers > [role=dialog]'));
    await toggled('layers', 'open');
    await page.keyboard.press('Escape');
    await focused(layers);
    await toggled('layers', 'closed');
    if (engine === 'chromium') {
      await page.emulateMedia({forcedColors: 'active'});
      await activate(trigger);
      if (!baseline) assert.match(await drawings.locator('.bpu-item-label').evaluate(el => getComputedStyle(el).textDecorationLine), /underline/);
      await shot('forced-colors');
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

(async () => {
  if (process.env.SHOTS) fs.mkdirSync(shots, {recursive: true});
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) for (const theme of ['light', 'dark']) await check(browser, phone, theme);
  } finally { await browser.close(); }
  console.log(`menu_current ok (${engine}${baseline ? ', baseline' : ''})`);
})().catch(error => { console.error(error); process.exitCode = 1; });
