// Run: node test/modules/inline_hints.cjs. Use the actual renderer and source assets, not Studio.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const engine = process.env.HINT_ENGINE || 'chromium';
const {chromium, firefox, webkit} = require('playwright-core');
const root = path.resolve(__dirname, '../..');
const shots = path.join(root, 'build/25-inline-browser', engine);

const long = 'AtriumStructuralReviewAndAcousticCoordinationPackageRevision2026Final';
const options = [{value: 'west', label: 'West studio', hint: 'Level <2>'}];
const dates = {ui: 'date_picker', mode: 'range', label: 'Review dates', name: 'start', name_end: 'end', value: '2027-01-15'};
const choices = [
  {ui: 'checkbox', id: 'share', name: 'share', label: 'Share drawings', error: 'Confirm sharing.'},
  {ui: 'switch', id: 'notify', name: 'notify', label: 'Notify reviewers'}
];
const rich = [
  ...choices,
  {ui: 'field', id: 'sheet', label: 'Drawing number'},
  {...dates, id: 'review'},
  {ui: 'select', id: 'scale', label: 'Scale', options: {'50': '1:50'}},
  {ui: 'input', id: 'title', label: 'Drawing title', error: 'Enter a <title>.'},
  {ui: 'textarea', id: 'notes', label: 'Review notes'},
  {ui: 'input_group', id: 'size', label: 'Height', suffix: 'mm'},
  {ui: 'input_otp', id: 'code', label: 'Verification code'},
  {ui: 'native_select', id: 'room', label: 'Room', options: [{value: 'west', label: 'West studio'}]},
  {ui: 'combobox', id: 'studio', label: 'Studio', options},
  {ui: 'multi_select', id: 'rooms', label: 'Rooms', name: 'rooms[]', options},
  {ui: 'radio_group', id: 'wing', label: 'Wing', name: 'wing', options},
  {ui: 'slider', id: 'rotation', label: 'Rotation'},
  {ui: 'file_upload', id: 'plans', label: 'Drawings', name: 'plans'},
  {ui: 'fieldset', id: 'signoff', label: 'Sign-off', description: 'For the lead architect.', children: [
    {ui: 'input', id: 'lead', label: 'Lead architect', hint: 'Include <name> & studio.'}
  ]},
  {ui: 'progress', id: 'export', label: 'Exporting sheets', value: 60}
];
const replaced = [
  {ui: 'field', id: 'missing', label: 'Revision'},
  {ui: 'select', id: 'unassigned', label: 'Reviewer', options: {maya: 'Maya'}},
  {...dates, id: 'invalid', name: 'from', name_end: 'until', label: 'Issue dates'}
];
const reference = id => ['sheet', 'notify', 'review', 'export', 'signoff'].includes(id) ? long : 'Atrium';
const hint = ({id}) => ['Read ', {strong: 'first'}, ': ', {label: ['the ', {strong: reference(id)}, ' ', {em: 'guide'}], href: `#guide-${id}`}, '.'];
const children = [
  ...rich.map(node => ({...node, hint: hint(node)})),
  ...replaced.map(node => ({...node, hint: hint(node), error: 'Check the <value>.'})),
  {ui: 'checkbox', id: 'print', label: 'Print sheets', hint: 'Use A3 paper.'},
  {ui: 'switch', id: 'archive', label: 'Archive sheets'},
  {ui: 'project_note', body: ['See ', {label: ['the ', {strong: long}, ' ', {em: 'guide'}], href: '#guide-project'}, '.']},
  {ui: 'item', id: 'locked', title: 'Archived review', disabled: true, href: '#archive', description: hint({id: 'locked'})}
];
const data = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require 'json'
  require_relative 'lib/bauplan_ui'
  BauplanUI.register :project_note, kind: :content, required: {body: :inline} do |n|
    p(id: "project-note") { inline_text(n[:body]) }
  end
  puts JSON.generate(html: BauplanUI.render(JSON.parse(STDIN.read)), css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, encoding: 'utf8', input: JSON.stringify({ui: 'stack', children}), maxBuffer: 8 * 1024 * 1024}));

async function checkHints(page) {
  const described = async (id, ids, invalid = false) => {
    const control = page.locator(`#${id}`);
    assert.equal(await control.getAttribute('aria-describedby'), ids, id);
    assert.equal(await control.getAttribute('aria-invalid'), invalid ? 'true' : null, id);
  };
  for (const {ui, id, error, description} of rich) {
    const suffix = ['field', 'select', 'date_picker'].includes(ui) ? 'help' : 'hint';
    const help = `${id}-${suffix}`;
    const ids = [description && `${id}-description`, help, error && `${id}-error`].filter(Boolean).join(' ');
    await described(ui === 'progress' ? `${id}-bar` : id, ids, !!error);
    if (ui === 'date_picker') await described(`${id}-end`, ids);
    if (ui === 'multi_select') await described(`${id}-trigger`, ids);
    if (error) assert.equal(await page.locator(`#${id}-error`).textContent(), error);
    const text = page.locator(`#${help}`);
    assert.equal(await text.textContent(), `Read first: the ${reference(id)} guide.`, ui);
    assert.equal(await text.locator(':scope > strong').textContent(), 'first');
    const link = text.locator(`a[href="#guide-${id}"]`);
    assert.ok(await link.isVisible(), ui);
    assert.equal(await link.locator('strong').textContent(), reference(id));
    assert.equal(await link.locator('em').textContent(), 'guide');
  }
  for (const {ui, id} of replaced) {
    await described(id, `${id}-help`, true);
    if (ui === 'date_picker') await described(`${id}-end`, `${id}-help`, true);
    assert.equal(await page.locator(`#${id}-help`).textContent(), 'Check the <value>.');
    assert.equal(await page.locator(`a[href="#guide-${id}"]`).count(), 0);
  }
  await described('lead', 'lead-hint');
  await described('print', 'print-hint');
  await described('archive', null);
  assert.equal(await page.locator('#lead-hint').textContent(), 'Include <name> & studio.');
  assert.equal(await page.locator('#print-hint').textContent(), 'Use A3 paper.');
  assert.equal(await page.locator('#wing small').textContent(), 'Level <2>');
  assert.equal(await page.locator('#locked a').count(), 0);
  assert.deepEqual(await page.locator('#locked p strong, #locked p em').allTextContents(), ['first', 'Atrium', 'guide']);
  assert.equal(await page.locator('label a, button a, a a, [role=button] a, [role=option] a').count(), 0);
  const issues = await page.evaluate(() => {
    const view = document.documentElement;
    const problems = view.scrollWidth > view.clientWidth ? ['page scrolls horizontally'] : [];
    for (const link of document.querySelectorAll('a[href^="#guide-"]')) {
      const style = getComputedStyle(link);
      if (style.display !== 'inline' || parseFloat(style.paddingTop)) problems.push(`${link.hash} breaks the line`);
      if (!style.textDecorationLine.includes('underline')) problems.push(`${link.hash} not underlined`);
      const box = link.parentElement.getBoundingClientRect();
      for (const rect of link.getClientRects()) {
        if (rect.left < Math.max(0, box.left) - 1 || rect.right > Math.min(view.clientWidth, box.right) + 1)
          problems.push(`${link.hash} escapes hint`);
      }
    }
    for (const id of ['share', 'notify']) {
      const label = document.getElementById(id).labels[0];
      const caption = label.lastElementChild.getBoundingClientRect();
      const hint = document.getElementById(id + '-hint').getBoundingClientRect();
      const target = label.getBoundingClientRect();
      if (hint.top - caption.bottom > 12 || hint.top < target.bottom) problems.push(id + ' detached or overlapping hint');
      if (matchMedia('(pointer:coarse)').matches && target.height < 44) problems.push(id + ' small tap target');
    }
    return problems;
  });
  assert.deepEqual(issues, []);
}

async function exercise(page, touch, shot, js) {
  const activate = locator => touch ? locator.tap() : locator.click();
  for (const {id, label, ui} of choices) {
    const choice = page.getByRole(ui, {name: label, exact: true});
    const link = page.locator(`#${id}-hint a`);
    if (!touch) {
      await page.keyboard.press('Tab');
      assert.ok(await choice.evaluate(el => el === document.activeElement), label);
      await page.keyboard.press('Space');
      assert.ok(await choice.isChecked());
      await page.keyboard.press('Tab');
      assert.ok(await link.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'));
      await shot(`${id}-focus`);
      await page.keyboard.press('Enter');
    } else {
      await activate(link.locator('em'));
    }
    await page.waitForURL(url => url.hash === `#guide-${id}`, {waitUntil: 'commit'});
    assert.equal(await choice.isChecked(), !touch, 'following a hint must not change the choice');
  }
  for (const {id, label} of choices) {
    const choice = page.locator(`#${id}`);
    await activate(page.getByText(label, {exact: true}));
    assert.equal(await choice.isChecked(), touch, 'the label must still toggle');
    await activate(page.locator(`#${id}-hint > strong`));
    assert.equal(await choice.isChecked(), touch, 'the linked hint must not be part of the label');
    await activate(page.locator(`#${id}-hint a strong`));
    await page.waitForURL(url => url.hash === `#guide-${id}`, {waitUntil: 'commit'});
    assert.equal(await choice.isChecked(), touch, 'clicking formatted link text must not toggle');
  }
  await activate(page.locator('[popovertarget="review-calendar"]'));
  // A just-opened popover can have a box but still be transparent while
  // the toggle handler positions it. Capture the settled, readable calendar.
  const calendar = page.locator('#review-calendar:popover-open');
  await calendar.waitFor();
  if (js) await page.waitForFunction(() => getComputedStyle(document.getElementById('review-calendar')).opacity === '1');
  assert(await calendar.evaluate(cal => {
    if (getComputedStyle(cal).opacity !== '1') return false;
    const rect = cal.getBoundingClientRect();
    return rect.width && rect.height && rect.left >= 0 && rect.right <= innerWidth &&
      rect.top >= 0 && rect.bottom <= innerHeight;
  }), 'calendar must open inside the viewport');
  await shot('calendar');
  await page.keyboard.press('Escape');
  await page.locator('#review-calendar').waitFor({state: 'hidden'});
}

(async () => {
  fs.mkdirSync(shots, {recursive: true});
  const browser = await ({chromium, firefox, webkit})[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const js of [true, false]) for (const touch of [false, true]) {
      const theme = touch === js ? 'dark' : 'light';
      const name = `${touch ? 'phone' : 'desktop'}-${theme}-${js ? 'js' : 'native'}`;
      const page = await browser.newPage({viewport: {width: touch ? 320 : 1000, height: 840}, hasTouch: touch,
        isMobile: touch && engine !== 'firefox', colorScheme: theme, javaScriptEnabled: js, reducedMotion: 'reduce'});
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.setDefaultTimeout(4000);
      const shot = state => page.screenshot({path: path.join(shots, `${name}-${state}.png`), fullPage: state === 'all'});
      await page.setContent(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Review</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>${data.css}#project-note{width:240px}body{background:var(--canvas)}main{max-width:640px;margin:auto;padding:12px}</style>
        <body class="bpu" data-theme="${theme}"><main>${data.html}</main></body></html>`);
      if (js) await page.addScriptTag({content: data.js});
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).colorScheme), theme);
      assert.equal(await page.evaluate(() => matchMedia('(pointer:coarse)').matches), touch);
      await shot('all');
      await checkHints(page);
      await exercise(page, touch, shot, js);
      assert.deepEqual(errors, [], name);
      await page.close();
    }
  } finally {
    await browser.close();
  }
  console.log('PASS: inline hints, descriptions, errors, keyboard and touch with and without JS');
})().catch(error => { console.error(error); process.exitCode = 1; });
