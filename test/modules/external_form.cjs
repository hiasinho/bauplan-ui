// The catalog example has two native forms. The review controls sit inside the
// drawing form but belong to its sibling. No JavaScript is needed to edit or submit.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const playwright = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const ORIGIN = 'http://127.0.0.1:49152';
const ENGINE = process.env.ENGINE || 'chromium';
const html = execFileSync('bundle', ['exec', 'ruby', '-e', `
  require_relative 'lib/bauplan_ui'
  tree = BauplanUI.catalog.fetch('input').fetch('variants').fetch('Fields for a sibling form')
  puts <<~HTML
    <!doctype html><html lang="en"><head><meta charset="utf-8"><title>Drawing review</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>#{BauplanUI.asset('css')}</style></head>
    <body class="bpu"><main>#{BauplanUI.render(ui: :page, header: [{ui: :page_header, title: 'West studio'}], width: :form, padding: :lg, main: [tree])}</main></body></html>
  HTML
`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });

(async () => {
  const executablePath = ENGINE === 'chromium' ? process.env.CHROME ||
    (process.env.PLAYWRIGHT_BROWSERS_PATH ? undefined : '/usr/bin/google-chrome') : undefined;
  const browser = await playwright[ENGINE].launch({ executablePath });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    page.setDefaultTimeout(5000);
    const posts = [];
    await page.route(`${ORIGIN}/**`, async route => {
      const request = route.request();
      if (request.method() === 'POST') {
        posts.push([new URL(request.url()).pathname, Object.fromEntries(new URLSearchParams(request.postData()))]);
      }
      await route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    });
    await page.goto(ORIGIN);

    const drawing = page.locator('#drawing-metadata');
    const review = page.locator('#drawing-review');
    const drawingTitle = page.locator('#drawing-title');
    const title = page.locator('#review-title');
    const notes = page.locator('#review-notes');
    const priority = page.locator('#review-priority');
    const controls = page.locator('#review-fields :is(input,textarea,select)');
    const owners = () => controls.evaluateAll(els => els.map(el => el.form?.id ?? null));
    const entries = form => form.evaluate(el => Object.fromEntries(new FormData(el)));
    const names = form => form.evaluate(el => Array.from(el.elements, control => control.name).filter(Boolean));
    const valid = form => form.evaluate(el => el.checkValidity());
    const save = page.getByRole('button', { name: 'Save drawing' });
    const send = page.getByRole('button', { name: 'Send review' });
    const submit = (button, endpoint) => Promise.all([
      page.waitForURL(`${ORIGIN}${endpoint}`), button.click()
    ]);
    const expectedReview = { 'review[title]': 'Detail A-101', 'review[notes]': 'Check sill', 'review[priority]': 'urgent' };

    // Verify exact physical parentage and the native form.elements collections.
    assert.equal(await page.locator('form').count(), 2);
    assert.equal(await page.locator('form form').count(), 0);
    assert.equal(await drawing.locator(controls).count(), 3);
    assert.deepEqual(await owners(), Array(3).fill('drawing-review'));
    assert.deepEqual(await names(drawing), ['drawing[title]']);
    assert.deepEqual(await names(review), Object.keys(expectedReview));

    // Blank external required fields do not block the enclosing form.
    assert.equal(await valid(drawing), true);
    assert.equal(await valid(review), false);
    await submit(save, '/drawings');
    assert.deepEqual(posts, [['/drawings', { 'drawing[title]': 'West studio' }]]);

    // Native validation follows the actual owner when submitted from its button.
    await send.click();
    assert.equal(posts.length, 1);
    assert.equal(await title.evaluate(el => el.validity.valueMissing), true);
    await title.fill('Detail A-101');
    await notes.fill('Check sill');
    await send.click();
    assert.equal(posts.length, 1);
    assert.equal(await priority.evaluate(el => el.validity.valueMissing), true);
    await priority.selectOption('urgent');
    await drawingTitle.fill('');
    assert.equal(await valid(drawing), false);
    assert.equal(await valid(review), true);
    await submit(send, '/drawing-reviews');
    assert.deepEqual(posts, [
      ['/drawings', { 'drawing[title]': 'West studio' }],
      ['/drawing-reviews', expectedReview]
    ]);

    // The test endpoint renders a fresh copy. Prepare values to exercise reset and disable.
    await title.fill('Detail A-101');
    await notes.fill('Check sill');
    await priority.selectOption('urgent');
    await drawingTitle.fill('');
    // Directly disabling an external control or its physical fieldset excludes it
    // from the owner payload. The enclosing form still has its own enabled field.
    await notes.evaluate(el => { el.disabled = true; });
    assert.deepEqual(await entries(review), { 'review[title]': 'Detail A-101', 'review[priority]': 'urgent' });
    await notes.evaluate(el => { el.disabled = false; });
    const fieldset = page.locator('#review-fields');
    await fieldset.evaluate(el => { el.disabled = true; });
    assert.deepEqual(await owners(), Array(3).fill('drawing-review'));
    assert.deepEqual(await entries(review), {});
    assert.deepEqual(await entries(drawing), { 'drawing[title]': '' });
    await fieldset.evaluate(el => { el.disabled = false; });

    await drawing.evaluate(form => form.reset());
    assert.deepEqual(await entries(drawing), { 'drawing[title]': 'West studio' });
    assert.deepEqual(await entries(review), expectedReview);
    await drawingTitle.fill('Edited drawing');
    await review.evaluate(form => form.reset());
    assert.deepEqual(await controls.evaluateAll(els => els.map(el => el.value)), ['', '', '']);
    assert.equal(await drawingTitle.inputValue(), 'Edited drawing');

    // Match the lint rules in a browser: an explicit missing or incompatible
    // target detaches the controls; removing the attribute restores ancestry.
    await review.evaluate(el => { el.id = 'moved-review'; });
    assert.deepEqual(await owners(), Array(3).fill(null));
    await page.evaluate(() => {
      const nonForm = document.createElement('p');
      nonForm.id = 'drawing-review';
      document.body.prepend(nonForm);
    });
    assert.deepEqual(await owners(), Array(3).fill(null));
    await page.locator('p#drawing-review').evaluate(el => el.remove());
    await page.locator('#moved-review').evaluate(el => { el.id = 'drawing-review'; });
    assert.deepEqual(await owners(), Array(3).fill('drawing-review'));
    await controls.evaluateAll(els => els.forEach(el => el.removeAttribute('form')));
    assert.deepEqual(await owners(), Array(3).fill('drawing-metadata'));
    assert.deepEqual(await names(drawing), ['drawing[title]', ...Object.keys(expectedReview)]);
    assert.deepEqual(await names(review), []);
    assert.equal(await valid(drawing), false);
    assert.equal(await valid(review), true);

    console.log(`external form (${ENGINE}): ok`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
