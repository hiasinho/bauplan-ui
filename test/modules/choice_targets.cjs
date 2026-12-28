// Run with CHOICE_ENGINE=chromium (default), firefox or webkit.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const engine = process.env.CHOICE_ENGINE || 'chromium';
const options = [{value: 'west', label: 'West studio', icon: 'check'}, {value: 'east', label: 'East studio', hint: 'Level 2'}];
const children = [
  {ui: 'checkbox', id: 'share', label: 'Share drawings', hint: ['See ', {label: ['sharing ', {strong: 'policy'}], href: '#policy'}]},
  {ui: 'switch', id: 'notify', label: 'Notify reviewers about every change to the atrium and courtyard elevations',
    hint: ['Read ', {label: 'delivery notes', href: '#delivery'}]},
  {ui: 'checkbox', id: 'archive', label: 'Archive plans', checked: true, disabled: true},
  {ui: 'radio_group', name: 'wing', label: 'Wing', variant: 'card', options},
  {ui: 'multi_select', id: 'studios', name: 'studios[]', label: 'Studios', options},
  {ui: 'data_table', label: 'Drawings', search: false, columns: [{key: 'sheet', label: 'Sheet'}],
    rows: [[{value: 'A1'}], [{value: 'A2'}]], select_name: 'sheets[]', row_key: 'sheet'}
];
const segments = [
  {ui: 'segments', label: 'Drawing quality', name: 'quality', value: 'draft', options: {draft: 'Draft', print: 'Print',
    review: 'For review by the architectural team'}},
  {ui: 'segments', label: 'Studio', name: 'studio', value: 'west', disabled: true,
    options: {west: 'West', east: 'EastStudioWithAnUnusuallyLongUnbrokenLabel'}},
  {ui: 'segments', label: 'Floor', name: 'floor', value: 'a', options: {a: 'A', b: 'B', c: 'C', d: 'D', e: 'E', f: 'F', g: 'G'}}
];
const data = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require_relative 'lib/bauplan_ui'
  html, segments = JSON.parse(STDIN.read).map { |nodes| BauplanUI.render(ui: :stack, children: nodes) }
  puts JSON.generate(html: html, segments: segments, css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, input: JSON.stringify([children, segments]), maxBuffer: 8 * 1024 * 1024}));

// Playwright's visibility check alone accepts opacity:0. Check the real click target too.
async function checkTargets(scope) {
  const issues = await scope.locator('.bpu-choice:visible input').evaluateAll(inputs => inputs.flatMap(input => {
    const rect = input.getBoundingClientRect();
    const mark = input.nextElementSibling.getBoundingClientRect();
    const label = input.labels[0].getBoundingClientRect();
    const name = input.id || input.name || input.value;
    const style = getComputedStyle(input);
    if (style.opacity !== '1' || rect.width < 17 || rect.height < 17) return [name + ' hidden'];
    // Firefox paints a disabled input background over the check unless explicitly reset.
    if (style.backgroundColor !== 'rgba(0, 0, 0, 0)') return [name + ' covers indicator'];
    const coarse = matchMedia('(pointer:coarse)').matches;
    if (coarse && (label.height < 44 || rect.width < 24 || rect.height < 24)) return [name + ' small tap target'];
    if (rect.left > mark.left + 0.5 || rect.right < mark.right - 0.5 ||
        rect.top > mark.top + 0.5 || rect.bottom < mark.bottom - 0.5) return [name + ' off target'];
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    if (y >= 0 && y < innerHeight && document.elementFromPoint(x, y) !== input) return [name + ' obscured'];
    return [];
  }));
  assert.deepEqual(issues, []);
}

async function exercise(browser, touch, theme) {
  const page = await browser.newPage({viewport: {width: touch ? 320 : 960, height: 900}, hasTouch: touch,
    isMobile: touch && engine !== 'firefox', colorScheme: theme, reducedMotion: 'reduce'});
  page.setDefaultTimeout(4000);
  const activate = locator => touch ? locator.tap() : locator.click();
  const shot = state => page.screenshot({path: path.join(root, 'build/26-choice', engine,
    `${touch ? 'phone' : 'desktop'}-${theme}-${state}.png`), fullPage: true, animations: 'disabled'});
  const show = html => page.setContent(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
    <style>${data.css} main{max-width:500px;margin:auto;padding:16px}</style>
    <body class="bpu" data-theme="${theme}"><main>${html}</main></body>`);

  // Native selection must work without the enhancement script or a label-click fallback.
  await show(data.segments);
  const draft = page.getByRole('radio', {name: 'Draft'});
  const print = page.getByRole('radio', {name: 'Print'});
  assert(await draft.isChecked());
  await page.keyboard.press('Tab');
  assert(await draft.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'));
  await print.check();
  assert(!await draft.isChecked());
  await print.press('ArrowRight');
  const review = page.getByRole('radio', {name: /For review/});
  assert(await review.isChecked());
  assert(await review.evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle !== 'none'));
  assert(await page.getByRole('radio', {name: 'West'}).isDisabled());
  await shot('segments');
  await activate(draft);
  assert(await draft.isChecked());
  for (const zoom of [1, 2]) {
    await page.evaluate(scale => { document.body.style.zoom = scale; }, zoom);
    assert(await page.getByRole('radio').evaluateAll(radios => radios.every(input => {
      const rect = input.getBoundingClientRect();
      const label = input.labels[0].getBoundingClientRect();
      const fieldset = input.closest('fieldset');
      const min = matchMedia('(pointer:coarse)').matches ? 44 : 24;
      return getComputedStyle(input).opacity === '1' && rect.width >= min && rect.height >= min &&
        Math.abs(rect.width - label.width) < 1 && Math.abs(rect.height - label.height) < 1 &&
        fieldset.scrollWidth <= fieldset.clientWidth + 1;
    })));
  }
  await show(data.html);
  await page.addScriptTag({content: data.js});
  assert.equal(await page.evaluate(() => matchMedia('(pointer:coarse)').matches), touch);
  await page.keyboard.press('Tab');
  assert(await page.locator('#share:focus-visible + .bpu-indicator').evaluate(el => getComputedStyle(el).outlineStyle !== 'none'));
  await page.keyboard.press('Space');
  await shot('focus');
  await checkTargets(page);
  await activate(page.locator('#share-hint a strong'));
  assert(await page.locator('#share').isChecked());
  await activate(page.locator('#notify'));
  assert(await page.locator('#notify').isChecked());
  assert(await page.locator('#archive').isDisabled());
  assert(await page.locator('#archive').isChecked());
  await activate(page.getByRole('radio').first());
  assert(await page.getByRole('radio').first().isChecked());
  await page.getByRole('radio').first().press('ArrowRight');
  assert(await page.getByRole('radio').last().isChecked());
  await activate(page.locator('[data-bpu-pick]').first());
  assert(await page.locator('[data-bpu-all]').evaluate(el => el.indeterminate));
  await shot('mixed');
  await activate(page.locator('#studios-trigger'));
  const option = page.locator('#studios-panel input[type=checkbox]').first();
  await activate(option);
  assert(await option.isChecked());
  await checkTargets(page.locator('#studios-panel'));
  await shot('open');
  await page.keyboard.press('Escape');
  await page.locator('#studios-panel').waitFor({state: 'hidden'});
  await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
  await checkTargets(page);
  await shot('rtl');
  if (engine === 'chromium') {
    await page.emulateMedia({forcedColors: 'active'});
    assert(await page.locator('.bpu-choice:visible input').evaluateAll(inputs => inputs.every(input =>
      getComputedStyle(input).appearance === 'auto' && !input.nextElementSibling.getClientRects().length)));
    await shot('forced');
    await activate(page.locator('#share'));
    assert(!await page.locator('#share').isChecked());
    await show(data.segments);
    await print.check();
    assert(await print.evaluate(el => getComputedStyle(el).borderStyle === 'solid'));
    assert(await draft.evaluate(el => getComputedStyle(el).borderStyle === 'none'));
    await shot('segments-forced');
  }
  await page.close();
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const touch of [false, true]) for (const theme of ['light', 'dark']) await exercise(browser, touch, theme);
  } finally { await browser.close(); }
  console.log(`PASS: ${engine} choice targets, native segments, focus, touch, RTL, mixed selection and open options`);
})().catch(error => { console.error(error); process.exitCode = 1; });
