// ENGINE=chromium|firefox|webkit SHOTS=1 node test/modules/questionnaire_targets.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const shots = path.join(root, 'build/questionnaire-targets', engine);

const long = 'Coordinate the atrium, courtyard and roof drawings with the structural engineer before the design review';
const questions = [
  {id: 'phase', prompt: 'Project phase', required: true, options: {concept: 'Concept design', detail: 'Detail drawings', review: long}},
  {id: 'trades', prompt: 'Trades involved', multiple: true, selected: ['timber'], allow_other: true,
    options: {timber: 'Timber frame', glazing: 'Glazing', long: 'AtriumStructuralReviewAndAcousticCoordinationPackageRevision'}}
];
const trees = {
  list: {ui: 'questionnaire', id: 'list', title: 'Site check', name: 'survey', questions},
  stepped: {ui: 'questionnaire', id: 'stepped', title: 'Design brief', name: 'brief', mode: 'stepped', questions},
  submitted: {ui: 'questionnaire', id: 'submitted', title: 'Sent brief', name: 'sent', status: 'submitted',
    questions: [{...questions[0], value: 'detail'}, questions[1]]}
};
const data = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require 'json'
  require_relative 'lib/bauplan_ui'
  html = JSON.parse(STDIN.read).to_h { |name, node| [name, BauplanUI.render(node, scope: name)] }
  puts JSON.generate(html: html, css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, input: JSON.stringify(trees), maxBuffer: 8 * 1024 * 1024}));

// Playwright accepts opacity:0 as visible; Capybara does not. Measure the native target itself.
const targetIssues = scope => scope.locator('.bpu-q-option:visible input').evaluateAll(inputs => inputs.flatMap(input => {
  input.scrollIntoView({block: 'center'});
  const rect = input.getBoundingClientRect();
  const label = input.labels[0].getBoundingClientRect();
  const mark = input.nextElementSibling.getBoundingClientRect();
  const text = input.labels[0].querySelector('.bpu-q-label').getBoundingClientRect();
  const style = getComputedStyle(input);
  const coarse = matchMedia('(pointer:coarse)').matches;
  const forced = matchMedia('(forced-colors:active)').matches;
  const issues = [];
  if (style.opacity !== '1' || style.visibility !== 'visible' || rect.width < 17 || rect.height < 17) issues.push('hidden');
  if (coarse && (label.height < 44 || (!forced && (rect.width < 24 || rect.height < 24)))) issues.push('small tap target');
  if (rect.left < label.left || rect.right > label.right || rect.top < label.top || rect.bottom > label.bottom) issues.push('outside option');
  if (rect.left < text.right && rect.right > text.left) issues.push('covers label');
  if (document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) !== input) issues.push('obscured');
  if (forced) {
    if (style.appearance !== 'auto' || mark.width) issues.push('native state not shown');
  } else {
    // Firefox paints a disabled input background over the mark unless reset.
    if (style.appearance !== 'none' || style.backgroundColor !== 'rgba(0, 0, 0, 0)') issues.push('covers mark');
    if (rect.left > mark.left + 0.5 || rect.right < mark.right - 0.5 ||
        rect.top > mark.top + 0.5 || rect.bottom < mark.bottom - 0.5) issues.push('off mark');
  }
  return issues.map(issue => `${input.name}=${input.value} ${issue}`);
}));

async function exercise(browser, touch, theme) {
  const page = await browser.newPage({viewport: {width: touch ? 320 : 960, height: 900}, hasTouch: touch,
    isMobile: touch && engine !== 'firefox', colorScheme: theme, reducedMotion: 'reduce'});
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const activate = locator => touch ? locator.tap() : locator.click();
  const shot = async state => {
    if (process.env.SHOTS) await page.screenshot({fullPage: true, animations: 'disabled',
      path: path.join(shots, `${touch ? 'phone' : 'desktop'}-${theme}-${state}.png`)});
  };
  const show = async (html, {fields = false, dir = 'ltr'} = {}) => {
    await page.setContent(`<!doctype html><html dir="${dir}"><meta name="viewport" content="width=device-width, initial-scale=1">
      <style>${data.css} main{max-width:560px;margin:auto;padding:16px}</style>
      <body class="bpu" data-theme="${theme}" ${fields ? 'data-bpu-fields' : ''}><main>${html}</main></body></html>`);
  };
  const check = async () => assert.deepEqual(await targetIssues(page), []);
  const values = () => page.evaluate(() => [...new FormData(document.querySelector('form'))].map(pair => pair.join('=')));
  const named = (role, name) => page.getByRole(role, {name, exact: true});

  // Embedded in a form with ordinary Rails field styling, without the enhancement script.
  await show(`<form>${data.html.list}</form>`, {fields: true});
  assert.equal(await page.evaluate(() => matchMedia('(pointer:coarse)').matches), touch);
  await shot('list');
  await check();
  await activate(named('radio', 'Detail drawings'));
  await activate(named('checkbox', 'Glazing'));
  assert.deepEqual(await values(), ['survey[phase]=detail', 'survey[trades][]=timber', 'survey[trades][]=glazing', 'survey[trades_other]=']);
  // The label remains a target of its own.
  await activate(page.getByText('Concept design', {exact: true}));
  assert(await named('radio', 'Concept design').isChecked());
  await named('radio', 'Concept design').press('ArrowDown');
  const detail = named('radio', 'Detail drawings');
  assert(await detail.isChecked());
  assert(await detail.evaluate(el => el === document.activeElement && getComputedStyle(el.nextElementSibling).outlineStyle === 'solid'));
  await named('checkbox', 'Glazing').press('Space');
  assert(!await named('checkbox', 'Glazing').isChecked());
  await named('radio', 'Detail drawings').focus();
  await shot('focus');

  await show(data.html.stepped);
  await page.addScriptTag({content: data.js});
  await check();
  await activate(named('radio', 'Concept design'));
  await activate(page.locator('[data-bpu-q-next]'));
  assert(await named('checkbox', 'Timber frame').evaluate(el => el === document.activeElement));
  await check();
  await activate(named('checkbox', 'Glazing'));
  assert(await named('checkbox', 'Glazing').isChecked());
  await shot('step');

  await show(data.html.submitted);
  await check();
  assert(await named('radio', 'Detail drawings').isDisabled());
  assert(await named('radio', 'Detail drawings').isChecked());
  await shot('submitted');

  await show(`<form>${data.html.list}</form>`, {dir: 'rtl'});
  await check();
  await activate(named('checkbox', 'Glazing'));
  await shot('rtl');

  // Playwright emulates forced colors with system color substitution in Chromium.
  if (engine === 'chromium') {
    await page.emulateMedia({forcedColors: 'active'});
    await show(`<form>${data.html.list}</form>`);
    await check();
    const concept = named('radio', 'Concept design');
    const detail = named('radio', 'Detail drawings');
    await detail.check();
    // The checked control must look different, not merely expose a checked property.
    await page.evaluate(() => document.activeElement.blur());
    await page.mouse.move(0, 0);
    const [on, off] = [await detail.screenshot(), await concept.screenshot()];
    assert(!on.equals(off), 'forced colors: checked and unchecked radios look identical');
    const border = locator => locator.evaluate(el => getComputedStyle(el.labels[0]).borderTopColor);
    assert.notEqual(await border(detail), await border(concept));
    await detail.press('ArrowUp');
    assert(await concept.evaluate(el => el.checked && getComputedStyle(el).outlineStyle === 'solid'));
    await shot('forced');
  }
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const touch of [false, true]) for (const theme of ['light', 'dark']) await exercise(browser, touch, theme);
  } finally { await browser.close(); }
  console.log(`PASS: ${engine} questionnaire native targets, embedded no-JS form, steps, focus, touch, RTL, submitted${engine === 'chromium' ? ', forced colors' : ''}`);
})().catch(error => { console.error(error); process.exitCode = 1; });
