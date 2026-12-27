// Run: node test/modules/button_context.cjs. Repeated labels, distinct names, unchanged pixels.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const {chromium, firefox, webkit} = require('playwright-core');
const engine = process.env.BUTTON_ENGINE || 'chromium';
const root = path.resolve(__dirname, '../..');
const shots = process.env.SHOTS_DIR || path.join(root, 'build/26-button/shots', engine);

// Each context button has a plain twin, so its appearance can be compared pixel by pixel.
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require 'json'
  require_relative 'lib/bauplan_ui'
  long = 'Replace the north window before the Donaudampfschifffahrtsgesellschaftskapitaen arrives'
  screen = ->(context) do
    button = ->(label, name, about = nil, **rest) do
      node = {ui: :button, label: label, **rest}
      context ? node.merge({accessible_label: name, described_by: about}.compact) : node
    end
    rooms = {north: 'North studio', south: 'South studio'}.map do |id, name|
      {ui: :card, title: name, children: [
        {ui: :text, id: "#{id}-status", role: :muted, text: "#{name} needs a window review."},
        {ui: :cluster, children: [
          button.('Edit', "Edit #{name}", "#{id}-status", href: "#edit-#{id}", icon: :pencil),
          button.('Archive', "Archive #{name}", "#{id}-status", action: 'rooms#archive'),
          button.('Remove', "Remove #{name}", variant: :danger, disabled: true),
          button.('Syncing', "Syncing #{name}", loading: true),
          button.('Pin', "Pin #{name}", pressed: id == :north, variant: :ghost)]},
        {ui: :form, url: "/rooms/#{id}", method: :post, children: [
          button.('Save', "Save #{name}", "#{id}-status", type: :submit, name: 'intent', value: id.to_s, variant: :primary)]}]}
    end
    body = [{ui: :text, text: 'Inside the overlay.'}]
    items = [{label: 'Rename'}]
    about = 'north-status'
    overlays = {
      tooltip: {text: 'Opens the drawing index'}, popover: {children: body}, dropdown_menu: {items: items},
      dialog: {title: 'Plans', children: body}, sheet: {title: 'Plans', children: body}, drawer: {title: 'Plans', children: body},
      alert_dialog: {title: 'Remove plans?', description: 'This cannot be undone.', confirm: 'Remove'}
    }.map { |ui, props| {ui: ui, id: "over-#{ui}", trigger: button.('Open', "Open #{ui.to_s.tr('_', ' ')} for North studio", about), **props} }
    tree = {ui: :stack, children: [{ui: :grid, columns: 2, children: rooms}, {ui: :cluster, children: overlays},
      button.(long, long + ' at North studio', about, full: true)]}
    raise BauplanUI.diagnose(tree).inspect unless BauplanUI.diagnose(tree).empty?
    raise BauplanUI.lint(tree, document: true).inspect unless BauplanUI.lint(tree, document: true).empty?
    BauplanUI.render(tree)
  end
  puts JSON.generate(plain: screen.(false), context: screen.(true), css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024}));

async function open(browser, html, {phone, theme}) {
  const context = await browser.newContext({viewport: {width: phone ? 360 : 1100, height: 900}, hasTouch: phone,
    isMobile: phone && engine !== 'firefox', reducedMotion: 'reduce'});
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  page.errors = [];
  page.on('pageerror', error => page.errors.push(error.message));
  await page.setContent(`<!doctype html><html lang="en"><title>Rooms</title><meta name="viewport" content="width=device-width">
    <body class="bpu" data-theme="${theme}" style="padding:16px"><main>${html}</main>`);
  await page.addStyleTag({content: fixture.css});
  await page.addScriptTag({content: fixture.js});
  await page.evaluate(() => {
    window.sent = [];
    document.addEventListener('submit', event => { event.preventDefault(); window.sent.push(event.submitter.value); });
  });
  return page;
}

async function check(browser, view) {
  const name = `${view.phone ? 'phone' : 'desktop'}-${view.theme}`;
  const shot = async (page, state) => {
    const image = await page.screenshot({animations: 'disabled', fullPage: true});
    if (process.env.SHOTS) fs.writeFileSync(path.join(shots, `${name}-${state}.png`), image);
    return image;
  };
  const plain = await open(browser, fixture.plain, view);
  const page = await open(browser, fixture.context, view);
  const [before, after] = [await shot(plain, 'before'), await shot(page, 'after')];
  assert(before.equals(after), `${name}: naming a button must not change its pixels`);
  await plain.context().close();

  const press = locator => view.phone ? locator.tap() : locator.click();
  const get = (label, role = 'button') => page.getByRole(role, {name: label, exact: true});
  for (const room of ['North studio', 'South studio']) {
    assert.equal(await get(`Edit ${room}`, 'link').innerText(), 'Edit');
    assert(await get(`Remove ${room}`).isDisabled());
    assert(await get(`Syncing ${room}`).isDisabled());
    assert.equal(await get(`Syncing ${room}`).getAttribute('aria-busy'), 'true');
    assert.equal(await get(`Pin ${room}`).getAttribute('aria-pressed'), String(room === 'North studio'));
    await press(get(`Save ${room}`));
  }
  assert.deepEqual(await page.evaluate(() => window.sent), ['north', 'south'], 'each submitter keeps its value');
  await press(get('Edit South studio', 'link'));
  assert.equal(await page.evaluate(() => location.hash), '#edit-south');

  // Resolved text of every reference, in order.
  const description = locator => locator.evaluate(el => (el.getAttribute('aria-describedby') || '').split(' ')
    .filter(Boolean).map(id => document.getElementById(id).textContent));
  const status = 'North studio needs a window review.';
  assert.deepEqual(await description(get('Archive North studio')), [status]);
  assert.deepEqual(await description(get('Open tooltip for North studio')), [status, 'Opens the drawing index']);
  if (engine === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    const {nodes} = await cdp.send('Accessibility.getFullAXTree');
    const node = nodes.find(item => item.name?.value === 'Open tooltip for North studio');
    assert.equal(node.role.value, 'button');
    assert.equal(node.description.value, `${status} Opens the drawing index`);
  }

  // Focus shows the usual ring and the tooltip.
  await get('Pin South studio').focus();
  await page.keyboard.press('Tab');
  await get('Save South studio').and(page.locator(':focus-visible')).waitFor();
  await page.keyboard.press('Tab');
  const tip = get('Open tooltip for North studio');
  await tip.and(page.locator(':focus-visible')).waitFor();
  assert.equal(await tip.evaluate(el => getComputedStyle(el).outlineStyle), 'solid');
  await page.getByRole('tooltip').waitFor();
  assert.deepEqual(await description(tip), [status, 'Opens the drawing index'], 'an open tooltip keeps the description');
  await shot(page, 'focus-tooltip');
  await page.keyboard.press('Escape');

  for (const [ui, role] of [['popover', 'dialog'], ['dropdown menu', 'menu'], ['dialog', 'dialog'], ['sheet', 'dialog'],
    ['drawer', 'dialog'], ['alert dialog', 'alertdialog']]) {
    const trigger = get(`Open ${ui} for North studio`);
    assert.deepEqual(await description(trigger), [status], ui);
    await press(trigger);
    const popup = page.locator(`#over-${ui.replace(' ', '_')}`).locator(`[role=${role}], dialog`).first();
    await popup.waitFor();
    await shot(page, `open-${ui.replace(' ', '-')}`);
    await page.keyboard.press('Escape');
    await popup.waitFor({state: 'hidden'});
    if (!view.phone) await trigger.and(page.locator(':focus')).waitFor();
  }

  await page.addScriptTag({path: require.resolve('axe-core/axe.min.js')});
  const violations = await page.evaluate(async () => (await axe.run(document, {
    runOnly: ['button-name', 'link-name', 'aria-valid-attr-value', 'label-content-name-mismatch'],
    rules: {'label-content-name-mismatch': {enabled: true}}
  })).violations.map(item => [item.id, item.nodes.map(node => node.html)]));
  assert.deepEqual(violations, [], name);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: long labels wrap`);
  assert.deepEqual(page.errors, []);
  await page.context().close();
}

(async () => {
  if (process.env.SHOTS) fs.mkdirSync(shots, {recursive: true});
  const browser = await ({chromium, firefox, webkit})[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) for (const theme of ['light', 'dark']) await check(browser, {phone, theme});
  } finally { await browser.close(); }
  console.log(`button context ok (${engine})`);
})().catch(error => { console.error(error); process.exitCode = 1; });
