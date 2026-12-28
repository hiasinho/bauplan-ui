// ENGINE=chromium (default), firefox or webkit. Native controls, without the enhancement script.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const {html, css} = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require_relative 'lib/bauplan_ui'
  html = BauplanUI.render(ui: :stack, children: [
    {ui: :toggle, name: 'review', label: 'Ready for review'},
    {ui: :cluster, children: [
      {ui: :toggle, name: 'pin', label: 'Pin plan', icon: 'pin', icon_only: true, variant: :ghost, size: :sm},
      {ui: :toggle, label: 'Locked', pressed: true, disabled: true}
    ]},
    {ui: :toggle_group, label: 'View', name: 'view', value: 'list', icon_only: true, options: [
      {value: 'list', label: 'List view', icon: 'list'}, {value: 'grid', label: 'Grid view', icon: 'layout-grid'}]},
    {ui: :toggle_group, label: 'Drawing', name: 'drawing', variant: :ghost, size: :lg, options: [
      {value: 'plan', label: 'Floor plan'}, {value: 'section', label: 'Section'}]},
    {ui: :toggle_group, label: 'Layers', name: 'layers[]', type: :multiple, size: :sm, options: [
      {value: 'doors', label: 'Doors'}, {value: 'walls', label: 'Walls', disabled: true},
      {value: 'glass', label: 'Glass partitions on the mezzanine and upper floors of the west wing'}]},
    {ui: :toggle_group, label: 'Markers', name: 'markers[]', type: :multiple, variant: :ghost, icon_only: true, options: [
      {value: 'pins', label: 'Pins', icon: 'pin'}, {value: 'checks', label: 'Checks', icon: 'check'}]}
  ])
  puts JSON.generate(html: html, css: BauplanUI.asset('css'))
`], {cwd: root}));

async function exercise(browser, touch, theme, dir) {
  const page = await browser.newPage({viewport: {width: touch ? 320 : 960, height: 760}, hasTouch: touch,
    isMobile: touch && engine !== 'firefox', colorScheme: theme, reducedMotion: 'reduce'});
  page.setDefaultTimeout(3000);
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
    <style>${css} form{max-width:520px;margin:auto;padding:16px}</style>
    <body class="bpu" data-theme="${theme}" data-bpu-fields><form>${html}</form></body>`);
  const shot = state => page.screenshot({path: path.join(dir, `${touch ? 'phone' : 'desktop'}-${theme}-${state}.png`), fullPage: true});
  const box = name => page.getByRole('checkbox', {name});
  const radio = name => page.getByRole('radio', {name});
  const review = box('Ready for review'), pin = box('Pin plan'), grid = radio('Grid view');
  const glass = box(/Glass partitions/);
  const targets = async () => {
    assert.equal(await page.evaluate(() => matchMedia('(pointer:coarse)').matches), touch);
    assert.deepEqual(await page.locator('.bpu-toggle input').evaluateAll(inputs => inputs.flatMap(input => {
      const rect = input.getBoundingClientRect(), face = input.nextElementSibling.getBoundingClientRect();
      const min = matchMedia('(pointer:coarse)').matches ? 44 : 24;
      if (getComputedStyle(input).opacity !== '1' || rect.width < min || rect.height < min ||
          input.nextElementSibling.scrollWidth > input.nextElementSibling.clientWidth + 1 ||
          ['top', 'right', 'bottom', 'left'].some(side => Math.abs(rect[side] - face[side]) > 1) ||
          rect.left < 0 || rect.right > innerWidth || document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) !== input)
        return [input.value];
      return [];
    })), []);
  };

  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  assert(await review.isChecked());
  assert(await review.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el.nextElementSibling).outlineStyle !== 'none'));
  await shot('focus');
  await review.uncheck();
  await review.check();
  await targets();
  await pin.check();
  await grid.check();
  assert(!await radio('List view').isChecked());
  await grid.press('ArrowLeft');
  assert(await radio('List view').isChecked());
  assert(await radio('List view').evaluate(el => el === document.activeElement && getComputedStyle(el.nextElementSibling).outlineStyle !== 'none'));
  await shot('arrow');
  await radio('Section').check();
  await box('Doors').check();
  await glass.check();
  await box('Checks').check();
  assert(await box('Walls').isDisabled());
  assert(await box('Locked').isDisabled());
  assert.deepEqual(await page.locator('form').evaluate(form => [...new FormData(form).entries()]), [
    ['review', '0'], ['review', '1'], ['pin', '0'], ['pin', '1'], ['view', 'list'], ['drawing', 'section'],
    ['layers[]', 'doors'], ['layers[]', 'glass'], ['markers[]', 'checks']
  ]);
  await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
  await targets();
  if (touch) {
    await glass.tap();
    assert(!await glass.isChecked());
    await grid.tap();
    assert(await grid.isChecked());
    await pin.tap();
    assert(!await pin.isChecked());
  } else {
    for (const [input, title] of [[pin, 'Pin plan'], [grid, 'Grid view'], [box('Checks'), 'Checks']]) {
      await input.hover();
      assert.equal(await input.evaluate(el => el.matches(':hover') && el.closest('[title]')?.title), title);
    }
  }
  await box('Doors').press('Tab');
  assert(await glass.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el.nextElementSibling).outlineStyle !== 'none'));
  await page.keyboard.press('Space');
  assert.equal(await glass.isChecked(), touch);
  await shot('rtl');
  if (engine === 'chromium') {
    await page.emulateMedia({forcedColors: 'active'});
    assert(await page.evaluate(() => matchMedia('(forced-colors:active)').matches));
    const background = input => input.evaluate(el => getComputedStyle(el.nextElementSibling).backgroundColor);
    const pins = box('Pins'), checks = box('Checks');
    const on = await background(checks);
    assert.notEqual(await background(pins), on);
    await pins.check();
    await checks.uncheck();
    assert.equal(await background(pins), on);
    assert.notEqual(await background(checks), on);
    await grid.press('Space');
    assert.notEqual(await background(grid), await background(radio('List view')));
    await shot('forced');
  }
  await page.close();
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    fs.mkdirSync(path.join(root, 'build'), {recursive: true});
    const dir = fs.mkdtempSync(path.join(root, 'build', `toggle-targets-${engine}-`));
    for (const touch of [false, true]) for (const theme of ['light', 'dark']) await exercise(browser, touch, theme, dir);
    console.log(`PASS: ${engine} native toggles, keyboard, touch and RTL. Screenshots: ${dir}`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
