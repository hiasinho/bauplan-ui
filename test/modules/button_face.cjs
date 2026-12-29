// ENGINE=chromium|firefox|webkit SHOTS=1 node test/modules/button_face.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const engine = process.env.ENGINE || 'chromium';
const root = path.resolve(__dirname, '../..');
const shots = path.join(root, 'build/210-button', engine);
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require_relative 'lib/bauplan_ui'
  button = ->(label, **props) { {ui: :button, label: label, **props} }
  plans = button.('Plans', icon: :layers, detail: 'North studio', trailing: 'chevron-down',
    badge: {label: '3', tone: :positive, dot: true})
  inbox = button.('Inbox', icon: :inbox, icon_only: true, badge: {label: '12', tone: :danger})
  review = button.('Review', href: '#plans', variant: :ghost, badge: {label: 'Due', icon: :clock, tone: :warning})
  send = button.('Send', type: :submit, name: 'intent', value: 'send', variant: :primary, detail: 'To the team')
  external = button.('Updates', icon: :bell, popover_target: 'updates', size: :sm, badge: {label: '2'})
  long = button.('South elevation and courtyard details', variant: :solid, icon: 'file-text', trailing: 'arrow-right',
    detail: 'Donaudampfschifffahrtsgesellschaftskapitän', badge: {label: 'Awaiting approval', icon: :check}, size: :lg)
  tree = {ui: :stack, children: [
    {ui: :cluster, children: [{ui: :dropdown_menu, trigger: plans, items: [{label: 'Open plan'}]}, inbox, review]},
    {ui: :form, url: '/send', method: :post, children: [{ui: :cluster, children: [send, external, plans.merge(loading: true)]}]}
  ]}
  puts JSON.generate(html: BauplanUI.render(tree), rtl: BauplanUI.render(long),
    close: BauplanUI.render(button.('Dismiss', popover_target: 'updates', popover_action: :hide)),
    css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024}));

async function check(browser, phone, theme) {
  const page = await browser.newPage({viewport: {width: phone ? 320 : 880, height: 600}, hasTouch: phone,
    isMobile: phone && engine !== 'firefox', colorScheme: theme, reducedMotion: 'reduce'});
  page.setDefaultTimeout(4000);
  const shot = async state => {
    if (process.env.SHOTS) await page.screenshot({path: path.join(shots, `${phone ? 'phone' : 'desktop'}-${theme}-${state}.png`)});
  };
  await page.setContent(`<!doctype html><html lang="en"><title>Studio</title><meta name="viewport" content="width=device-width">
    <body class="bpu" data-theme="${theme}" style="padding:16px"><main>${fixture.html}
    <p dir="rtl">${fixture.rtl}</p><div id="updates" popover>${fixture.close}</div></main>`);
  await page.addStyleTag({content: fixture.css});
  const button = name => page.getByRole('button', {name, exact: true});
  const plans = button('Plans North studio 3').first();
  const updates = button('Updates 2');
  const active = locator => locator.evaluate(el => el === document.activeElement);
  await plans.focus();
  await page.keyboard.press('Tab');
  assert(await active(button('Inbox 12')));
  await shot('focus');
  assert(await button('Plans North studio 3').last().isDisabled());
  assert(await page.locator('.bpu-btn,.bpu-btn-body,.bpu-btn-face,.bpu-badge').evaluateAll(nodes => nodes.every(el =>
    el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)));
  const badgeBelow = locator => locator.locator('.bpu-badge').evaluate(badge =>
    badge.getBoundingClientRect().top >= badge.previousElementSibling.getBoundingClientRect().bottom);
  assert.equal(await badgeBelow(plans), false, 'a one-digit count fits next to the label');
  assert.equal(await badgeBelow(page.locator('[dir=rtl] button')), phone, 'long badges wrap as a unit');
  if (phone) assert(await page.locator('.bpu-btn:visible').evaluateAll(nodes => nodes.every(el => el.offsetHeight >= 44)));
  if (engine === 'chromium') {
    await page.emulateMedia({forcedColors: 'active'});
    assert.equal(await plans.locator('.bpu-badge').evaluate(el => getComputedStyle(el).outlineStyle), 'solid');
    assert.equal(await plans.locator('.bpu-dot').evaluate(el => getComputedStyle(el).borderStyle), 'solid');
    await shot('forced');
    await page.emulateMedia({forcedColors: 'none'});
  }

  // Native invokers work inside a form before loading BauplanUI JavaScript.
  await updates.focus();
  await page.keyboard.press('Enter');
  assert(await button('Dismiss').isVisible());
  await shot('native');
  await page.keyboard.press('Escape');
  assert(await active(updates));
  await updates.click();
  await button('Dismiss').click();
  assert(await button('Dismiss').isHidden());

  await page.addScriptTag({content: fixture.js});
  await plans.focus();
  await page.keyboard.press('Enter');
  const item = page.getByRole('menuitem', {name: 'Open plan'});
  await item.waitFor();
  await shot('menu');
  await page.keyboard.press('Escape');
  await item.waitFor({state: 'hidden'});
  assert(await active(plans));
  await page.getByRole('link', {name: 'Review Due', exact: true}).click();
  assert.equal(await page.evaluate(() => location.hash), '#plans');
  await page.evaluate(() => document.addEventListener('submit', event => {
    event.preventDefault(); window.intent = new FormData(event.target, event.submitter).get('intent');
  }));
  const send = button('Send To the team');
  if (phone) await send.tap(); else await send.click();
  assert.equal(await page.evaluate(() => window.intent), 'send');
  await page.close();
}

(async () => {
  if (process.env.SHOTS) fs.mkdirSync(shots, {recursive: true});
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium' ?
    {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) for (const theme of ['light', 'dark']) await check(browser, phone, theme);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
