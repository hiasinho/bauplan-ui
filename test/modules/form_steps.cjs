// ENGINE=chromium|firefox|webkit SHOTS=1 node test/modules/form_steps.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const turbo = fs.readFileSync(path.join(root, 'node_modules/@hotwired/turbo/dist/turbo.es2017-umd.js'), 'utf8');
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require 'json'
  require_relative 'lib/bauplan_ui'
  field = ->(id, label, **props) { {ui: :input, id: id, name: id, label: label, **props} }
  steps = {ui: :form_steps, id: 'walk', steps: [
    {title: 'Project', children: [
      field.('project', 'Project title', required: true),
      field.('locked', 'Drawing number', disabled: true, required: true),
      {ui: :checkbox, id: 'site', name: 'site', label: 'Schedule a site inspection'},
      {ui: :conditional, source: 'site', checked: true, children: [field.('room', 'Room', required: true)]},
      field.('reference', 'Separate lookup', form: 'lookup', required: true)
    ]},
    {title: 'Review and coordination with the structural engineering workshop', children: [
      field.('reviewer', 'Reviewer email', type: :email, required: true),
      {ui: :textarea, label: 'Review notes', name: 'notes', id: 'notes', rows: 2},
      {ui: :combobox, name: 'lead', label: 'Lead', options: [{value: 'lee', label: 'Lee Palmer'}]},
      {ui: :date_picker, name: 'issue', label: 'Issue date', value: '2027-01-15'}
    ]},
    {title: 'Delivery', children: [field.('office', 'Delivery office', required: true)]}
  ], actions: [{ui: :button, label: 'Send for review', id: 'send', name: 'commit', value: 'review', type: :submit, variant: :primary}]}
  form = ->(children) { BauplanUI.render({ui: :form, id: 'editor', method: :post, url: '/save',
    data: {turbo: 'false'}, children: children}) }
  extras = BauplanUI.render({ui: :form, id: 'lookup', method: :post, url: '/lookup',
    data: {turbo: 'false'}, children: [{ui: :button, label: 'Look up drawing', type: :submit}]}, scope: 'lookup') +
    BauplanUI.render({ui: :button, label: 'Preview', id: 'preview', form: 'editor', type: :submit,
      name: 'commit', value: 'preview', formnovalidate: true, formaction: '/preview'}, scope: 'preview')
  rejected = Marshal.load(Marshal.dump(steps))
  rejected[:steps][1][:children][0][:error] = 'Reviewer is not available'
  rejected[:steps][2][:children][0][:error] = 'Office has closed'
  summary = {ui: :error_summary, title: 'Review two changes', errors: [
    {field: 'office', message: 'Choose a different office'}, {field: 'reviewer', message: 'Check the reviewer'}]}
  checks = Marshal.load(Marshal.dump(steps))
  checks[:steps][1][:children].unshift(ui: :multi_select, id: 'team', name: 'team[]', label: 'Team', required: true,
    options: [{value: 'lee', label: 'Lee Palmer'}])
  puts JSON.generate(page: form.([steps]) + extras, checks: form.([checks]) + extras, rejected: form.([summary, rejected]), final: form.([steps.merge(current: 3)]),
    css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, encoding: 'utf8'}));

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  const errors = [], posts = [];
  const open = async ({phone = false, dark = false, js = true, route = '/'} = {}) => {
    const page = await browser.newPage({javaScriptEnabled: js, reducedMotion: 'reduce', hasTouch: phone,
      viewport: phone ? {width: 320, height: 720} : {width: 980, height: 840}, colorScheme: dark ? 'dark' : 'light'});
    page.setDefaultTimeout(5000);
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('request', req => { if (req.method() === 'POST') posts.push(new URL(req.url()).pathname); });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (route.request().method() === 'POST') return route.fulfill({status: 204});
      if (url.pathname === '/app.js') return route.fulfill({contentType: 'text/javascript', body: fixture.js});
      if (url.pathname === '/turbo.js') return route.fulfill({contentType: 'text/javascript', body: turbo});
      if (url.pathname === '/app.css') return route.fulfill({contentType: 'text/css', body: fixture.css});
      const body = url.pathname === '/away' ? '<h1>Drawing register</h1>' : url.pathname === '/rejected' ? fixture.rejected :
        url.pathname === '/checks' ? fixture.checks : fixture.page;
      return route.fulfill({contentType: 'text/html', body: `<!doctype html><html lang="en"><head><title>Review</title>
        <meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/app.css">
        <script defer src="/turbo.js"></script><script defer src="/app.js"></script></head>
        <body class="bpu" data-theme="${dark ? 'dark' : 'light'}"><main class="bpu-stack" style="padding:16px;max-width:560px">
        ${body}<a href="/away">Open register</a></main></body></html>`});
    });
    await page.goto('http://steps.test' + route);
    return page;
  };
  const shot = async (page, name) => {
    if (process.env.SHOTS) await page.screenshot({fullPage: true, path: path.join(root, 'build/29-form-steps', engine, name + '.png')});
  };
  const visible = async (page, index) => {
    assert.deepEqual(await page.locator('#walk > [data-bpu-step]').evaluateAll(steps =>
      steps.map((step, i) => step.getClientRects().length ? i + 1 : 0).filter(Boolean)), [index]);
    assert.equal(await page.locator('[data-bpu-step-back]').isVisible(), index > 1);
    assert.equal(await page.locator('[data-bpu-step-next]').isVisible(), index < 3);
    assert.equal(await page.locator('#send').isVisible(), index === 3);
    assert.equal(await page.locator('[data-bpu-step-count]:visible').innerText(), `Step ${index} of 3`);
  };
  const focused = (page, selector) => page.waitForFunction(selector => document.activeElement.matches(selector), selector);
  const submit = async (page, url, action) => {
    const [request] = await Promise.all([page.waitForRequest(r => r.url().endsWith(url) && r.method() === 'POST'), action()]);
    return new URLSearchParams(request.postData());
  };
  try {
    const plain = await open({js: false});
    assert.equal(await plain.locator('#walk > [data-bpu-step]:visible').count(), 3);
    assert(!await plain.locator('[data-bpu-step-next]').isVisible());
    assert(!await plain.locator('[data-bpu-step-back]').isVisible());
    assert(await plain.locator('#send').isVisible());
    for (const [id, value] of Object.entries({project: 'A', room: 'B', reviewer: 'a@b.test', office: 'C'})) await plain.fill('#' + id, value);
    assert.equal((await submit(plain, '/save', () => plain.click('#send'))).get('commit'), 'review');
    await plain.close();

    const page = await open();
    await page.addScriptTag({content: fixture.js}); // Duplicate evaluation must not advance twice.
    await visible(page, 1);
    await page.evaluate(() => {
      window.invalids = [];
      window.submits = [];
      document.addEventListener('invalid', event => invalids.push(event.target.id), true);
      document.addEventListener('submit', event => submits.push(event.target.id), true);
    });
    await page.locator('[data-bpu-step-next]').press('Enter');
    await focused(page, '#project');
    assert.deepEqual(await page.evaluate(() => invalids), ['project']);
    await page.fill('#project', 'North court');
    await page.check('#site');
    await page.press('#project', 'Enter');
    await focused(page, '#room');
    await page.fill('#room', 'Atrium');
    await page.uncheck('#site');
    assert(await page.locator('#room').isDisabled());
    assert(await page.locator('#locked').isDisabled());
    await page.fill('#reference', 'A-7');
    const lookup = await submit(page, '/lookup', () => page.press('#reference', 'Enter'));
    assert.deepEqual([...lookup], [['reference', 'A-7']]);
    await page.fill('#reference', ''); // An invalid field owned by another form must not block Next.
    const preview = await submit(page, '/preview', () => page.click('#preview'));
    assert.equal(preview.get('commit'), 'preview');
    assert.equal(preview.get('reviewer'), '');
    await visible(page, 1);
    await page.dispatchEvent('#project', 'keydown', {key: 'Enter', isComposing: true});
    await visible(page, 1);
    await page.press('#project', 'Enter');
    await visible(page, 2);
    await focused(page, '[data-bpu-step-title][tabindex="-1"]');
    await page.keyboard.press('Tab');
    await focused(page, '#reviewer');
    await page.press('#notes', 'Enter');
    assert.equal(await page.inputValue('#notes'), '\n');
    await page.click('[data-bpu-step-back]'); // Back never validates.
    await visible(page, 1);
    await page.check('#site');
    assert.equal(await page.inputValue('#room'), 'Atrium');
    await page.uncheck('#site');
    await page.click('[data-bpu-step-next]');
    await page.fill('#reviewer', 'lee@example.test');
    await page.locator('[role=combobox]').fill('Lee');
    await page.keyboard.press('Enter');
    await visible(page, 2);
    await page.click('.bpu-picker-open');
    await page.click('.bpu-cal-step[data-bpu-step="1"]');
    await visible(page, 2);
    await page.keyboard.press('Escape');
    await page.click('[data-bpu-step-next]');
    await visible(page, 3);
    assert.deepEqual(await page.evaluate(() => submits), ['lookup', 'editor']);
    await page.fill('#office', 'West');
    const saved = await submit(page, '/save', () => page.press('#office', 'Enter'));
    assert.deepEqual(Object.fromEntries(saved), {project: 'North court', site: '0', reviewer: 'lee@example.test',
      notes: '\r\n', lead: 'lee', issue: '2027-01-15', office: 'West', commit: 'review'});
    assert.deepEqual(await page.evaluate(() => submits), ['lookup', 'editor', 'editor']);
    // A Preview submitter for this form earlier in document order would
    // normally steal implicit submission, even from the final step.
    await page.evaluate(() => {
      const form = document.getElementById('editor');
      form.before(document.getElementById('preview'));
      document.getElementById('send').insertAdjacentHTML('beforebegin',
        '<button type="button">Cancel</button><button type="submit" form="lookup">Look up</button>');
    });
    await page.locator('#send').evaluate(button => { button.disabled = true; });
    await page.press('#office', 'Enter');
    assert.deepEqual(await page.evaluate(() => submits), ['lookup', 'editor', 'editor']);
    await page.locator('#send').evaluate(button => { button.disabled = false; });
    const confirmed = await submit(page, '/save', () => page.press('#office', 'Enter'));
    assert.equal(confirmed.get('commit'), 'review');
    assert.deepEqual(posts, ['/save', '/lookup', '/preview', '/save', '/save']);

    // Turbo puts a clone, not the original nodes or listeners, back on history restoration.
    await page.click('a[href="/away"]');
    await page.locator('h1').waitFor();
    await page.goBack();
    await page.locator('#walk').waitFor();
    await visible(page, 3);
    await page.click('[data-bpu-step-back]');
    await visible(page, 2);
    assert.equal(await page.inputValue('#reviewer'), 'lee@example.test');
    await page.close();

    const checks = await open({route: '/checks'});
    await checks.evaluate(() => {
      const form = document.getElementById('editor');
      form.before(document.getElementById('preview'));
      document.getElementById('project').addEventListener('input', () => form.checkValidity());
      document.getElementById('project').after(Object.assign(document.createElement('dialog'), {
        innerHTML: '<input id="contact">'
      }));
      document.querySelector('dialog').showModal();
    });
    await checks.press('#contact', 'Enter');
    await visible(checks, 1);
    assert(await checks.locator('dialog:modal').isVisible());
    await checks.keyboard.press('Escape');
    await checks.locator('#project').pressSequentially('XYZ');
    assert.equal(await checks.inputValue('#project'), 'XYZ');
    assert.equal(await checks.locator('#team-panel').evaluate(panel => panel.matches(':popover-open')), false);
    await visible(checks, 1);
    await checks.press('#site', 'Enter');
    await visible(checks, 2);
    assert.equal(posts.length, 5, 'Enter did not post Preview or submit the incomplete form');
    await checks.click('[data-bpu-step-next]');
    await checks.locator('#team-panel:popover-open').waitFor();
    await checks.keyboard.press('Escape');
    await checks.getByRole('button', {name: 'Look up drawing', exact: true}).click();
    await visible(checks, 1);
    await focused(checks, '#reference');
    await checks.close();

    const failed = await open({route: '/rejected'});
    await visible(failed, 2); // First error in field order, not summary order or current.
    await failed.click('.bpu-error-summary a[href="#office"]');
    await visible(failed, 3);
    await focused(failed, '#office');
    // A real field with this name hides HTMLFormElement.elements.
    await failed.locator('#notes').evaluate(el => { el.name = 'elements'; });
    await failed.click('#send'); // Three invalid fields; the first must stay visible and get native focus.
    await visible(failed, 1);
    await focused(failed, '#project');
    await failed.click('.bpu-error-summary a[href="#reviewer"]');
    await visible(failed, 2);
    await focused(failed, '#reviewer');
    await shot(failed, 'rejected');

    // Morph real server markup into the SAME root, including unchanged current=1.
    await failed.evaluate(() => { window.original = document.getElementById('walk'); });
    const morph = async (source, action) => {
      await failed.evaluate(({source, action}) => {
        const walk = new DOMParser().parseFromString(source, 'text/html').getElementById('walk');
        const html = action === 'update' ? walk.innerHTML : walk.outerHTML;
        window.morphed = false;
        document.addEventListener('turbo:morph-element', () => requestAnimationFrame(() => { window.morphed = true; }), {once: true});
        Turbo.renderStreamMessage(`<turbo-stream action="${action}" target="walk" method="morph"><template>${html}</template></turbo-stream>`);
      }, {source, action});
      await failed.waitForFunction(() => window.morphed);
      assert(await failed.evaluate(() => document.getElementById('walk') === original));
    };
    await morph(fixture.page, 'replace');
    await visible(failed, 2);
    assert.equal(await failed.locator('[aria-invalid=true]').count(), 0);
    await failed.click('[data-bpu-step-back]');
    await visible(failed, 1);
    await morph(fixture.rejected, 'update');
    await visible(failed, 2);
    await failed.click('.bpu-error-summary a[href="#office"]');
    await morph(fixture.page, 'replace');
    await visible(failed, 3); // Peer refresh: same server default, keep the visible step.
    await failed.locator('#editor').evaluate(form => form.dispatchEvent(new CustomEvent('turbo:submit-end', {
      bubbles: true, detail: {success: true, fetchResponse: {redirected: true}}
    })));
    await morph(fixture.page, 'replace');
    await visible(failed, 1); // New form returned to the same URL after a successful save.
    await morph(fixture.rejected, 'replace');
    await visible(failed, 2); // Validation wins over the preserved position.
    await morph(fixture.page, 'update');
    await visible(failed, 2);
    await morph(fixture.final, 'replace');
    await visible(failed, 3); // A changed server current overrides the user's position.
    for (const n of [2, 1, 3]) {
      await failed.locator('#walk').evaluate((root, n) => { root.dataset.bpuCurrent = n; }, n);
      await visible(failed, n);
    }
    await failed.close();

    for (const phone of [false, true]) for (const dark of [false, true]) {
      const prefix = `${phone ? 'phone' : 'desktop'}-${dark ? 'dark' : 'light'}`;
      if (process.env.SHOTS) {
        const before = await open({phone, dark, js: false});
        await shot(before, prefix + '-before');
        await before.close();
      }
      const view = await open({phone, dark});
      await view.fill('#project', 'West workshop');
      await view.press('#project', 'Enter');
      await focused(view, '[data-bpu-step-title]');
      await shot(view, prefix + '-focus');
      assert(await view.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await view.locator('[role=combobox]').click();
      await view.locator('.bpu-combobox-pop:popover-open').waitFor();
      await shot(view, prefix + '-open');
      await view.keyboard.press('Escape');
      await view.fill('#reviewer', 'studio@example.test');
      await view.press('#reviewer', 'Enter');
      await visible(view, 3);
      await shot(view, prefix + '-final');
      await view.close();
    }
    assert.deepEqual(errors, []);
    console.log(`Form steps: ${engine} passed`);
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
