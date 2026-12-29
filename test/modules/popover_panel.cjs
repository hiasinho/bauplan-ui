// ENGINE=chromium|firefox|webkit SHOTS=1 node test/modules/popover_panel.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require_relative 'lib/bauplan_ui'
  button = {ui: :button, label: "Review notes", popover_target: "review"}
  panel = {ui: :popover_panel, id: "review", label: "West studio",
    data: {controller: "review", action: "toggle->review#changed"},
    children: [{ui: :text, role: :heading, text: "West studio"},
      {ui: :text, text: "Changes to the stair landing on drawing S-211 need a second check."},
      {ui: :input, label: "Reviewer"}, button.merge(label: "Close notes", popover_action: :hide)]}
  trigger = {ui: :button, label: "Details", popover_target: "details"}
  long = {ui: :popover_panel, id: "details", label: "Revision history", children: [
    {ui: :input, label: "DrawingReference" * 6, autofocus: true},
    *30.times.map { |i| {ui: :text, text: "Revision #{i + 1} · West studio staircase"} },
    trigger.merge(label: "Close revision history", popover_action: :hide)]}
  dialog = {ui: :dialog, title: "Drawing", trigger: {ui: :button, label: "Open drawing"}, children: [trigger, long, {ui: :input, label: 'Sheet number'}]}
  html = BauplanUI.render(ui: :cluster, children: [button, button.merge(label: "Show notes", popover_action: :show),
    button.merge(disabled: true, label: "Unavailable"), panel, dialog])
  puts JSON.generate(html: html, css: BauplanUI.asset("css"), js: BauplanUI.asset("js"))
`], {cwd: root, encoding: 'utf8'}));

async function check(browser, phone, js) {
  const theme = phone ? 'dark' : 'light';
  const page = await browser.newPage({viewport: {width: phone ? 320 : 820, height: phone ? 600 : 450},
    javaScriptEnabled: js, hasTouch: phone, colorScheme: theme, reducedMotion: 'reduce'});
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const tab = engine === 'webkit' ? 'Alt+Tab' : 'Tab';
  const button = name => page.getByRole('button', {name, exact: true});
  const shot = state => process.env.SHOTS && page.screenshot({
    path: path.join(root, 'build/210-popover-panel', engine, `${theme}-${js ? 'js' : 'native'}-${state}.png`)
  });
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
    <style>${fixture.css}</style><body class="bpu" data-theme="${theme}">
    <main style="padding:16px" dir="${phone ? 'rtl' : 'ltr'}">${fixture.html}</main>`);
  if (phone) assert(await page.evaluate(() => matchMedia('(pointer: coarse)').matches));
  if (js) {
    await page.addScriptTag({content: fixture.js});
    await page.addScriptTag({path: require.resolve('@hotwired/stimulus')});
    await page.addScriptTag({content: `Stimulus.Application.start().register('review', class extends Stimulus.Controller {
      changed(event) { this.element.dataset.observed = event.newState }
    })`});
  }
  const panel = page.getByRole('region', {name: 'West studio'});
  assert(await button('Unavailable').isDisabled());
  assert.equal(await button('Unavailable').getAttribute('popovertarget'), null);
  await page.keyboard.press(tab);
  await page.keyboard.press('Enter');
  await page.keyboard.press(tab);
  assert(await panel.evaluate(el => el.matches(':popover-open:focus-visible')));
  if (js) await page.locator('#review[data-observed=open]').waitFor();
  await shot('open');
  await page.keyboard.press(tab);
  assert(await panel.getByRole('textbox').evaluate(el => el.matches(':focus')));
  await page.keyboard.press('Escape');
  await panel.waitFor({state: 'hidden'});
  assert(await button('Review notes').evaluate(el => el.matches(':focus')));
  if (js) await page.locator('#review[data-observed=closed]').waitFor({state: 'attached'});
  const press = name => phone ? button(name).tap() : button(name).click();
  await press('Show notes');
  await press('Close notes');
  await panel.waitFor({state: 'hidden'});
  await press('Review notes');
  await panel.waitFor();
  if (phone) await page.touchscreen.tap(4, 4);
  else await page.mouse.click(4, 4);
  await panel.waitFor({state: 'hidden'});

  if (js) {
    await press('Open drawing');
    await press('Details');
    const details = page.locator('#details');
    assert(await details.locator('input').evaluate(input => input.matches(':focus')));
    assert(await details.evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
        el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight > el.clientHeight;
    }));
    await shot('long');
    await page.keyboard.press(tab);
    assert(await button('Close revision history').evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.matches(':focus-visible') && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }));
    await shot('scrolled');
    await page.keyboard.press('Escape');
    await details.waitFor({state: 'hidden'});
    assert(await page.getByRole('dialog').isVisible(), 'Escape must dismiss only the panel');
    await button('Details').press('Enter');
    await button('Close revision history').press(tab);
    await details.waitFor({state: 'hidden'});
    assert(await page.getByLabel('Sheet number').evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.matches(':focus') && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), 'leaving the panel must uncover the next focused field');
    await shot('left');
  }
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) for (const js of [false, true]) await check(browser, phone, js);
    console.log(`popover_panel: shared native target, focus, touch, Stimulus and nested dialog passed (${engine})`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
