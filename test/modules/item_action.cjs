// SHOTS=1 ENGINE=webkit node test/modules/item_action.cjs
// ITEM_BASELINE_LIB=/absolute/path/to/approved/lib runs the same visual fixture without primary_data.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const playwright = require('playwright-core');

const root = path.resolve(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const baseline = !!process.env.ITEM_BASELINE_LIB;
const env = {...process.env, ITEM_BASELINE: baseline ? '1' : '0'};
const source = process.env.ITEM_BASELINE_LIB || path.join(root, 'lib');
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', `-I${source}`, '-rbauplan_ui', '-e', `
  baseline = ENV.fetch('ITEM_BASELINE') == '1'
  def entry(id, title, hook, **props)
    props[:variant] = :outline
    props[:primary_data] = {'drawing-target' => 'primary'}.merge(hook) unless ENV['ITEM_BASELINE'] == '1'
    {ui: :item, id: id, title: title, **props}
  end
  entries = [
    entry('get', 'Open the drawing set', {}, href: '/plans', frame: 'result', icon: 'file-text',
      description: 'Planning set · 12 sheets'),
    entry('split', 'Open the revised north elevation and planning drawings', {'turbo-frame' => 'result'},
      href: '/elevation', **(baseline ? {frame: 'result'} : {}), selected: true,
      badge: {ui: :badge, label: 'New', tone: 'positive'},
      description: ['See ', {label: 'revision notes', href: '#notes'}, ' before the next workshop.'],
      trailing: [{ui: :dropdown_menu, trigger: {ui: :button, label: 'More', icon: 'ellipsis', variant: 'ghost', size: 'sm'},
        items: [{label: 'Copy the reference number', action: 'drawing#copy'}, {label: 'Go to revision notes', href: '#notes'}]}]),
    entry('open', 'Switch to model preview', {'case-name' => 'direct'}, action: 'drawing#open',
      params: {number: '2'}, data: {'case-name' => 'root'}, description: 'North model room',
      leading: {ui: :badge, label: '3D'}),
    entry('publish', 'Publish the revised plan', {}, href: '/plans/2', method: :patch,
      frame: 'result', confirm: 'Publish the site plan?', icon: 'check'),
    entry('disabled', 'Open the archived drawing', {}, action: 'drawing#open', params: {number: '7'},
      disabled: true, description: 'The current review is complete.',
      trailing: [{ui: :button, label: 'Copy title', action: 'drawing#copy'}])
  ]
  tree = {ui: :stack, data: {controller: 'drawing'}, children: entries}
  puts JSON.generate(html: BauplanUI.render(tree), css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, env, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));
const html = theme => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Drawing register</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="csrf-token" content="synthetic-item-token"></head>
  <body class="bpu" data-theme="${theme}"><main style="max-width: 46rem; margin: 20px auto; padding: 0 12px">
    ${fixture.html}<p id="notes">Revision notes</p><turbo-frame id="result" aria-live="polite"></turbo-frame>
  </main></body></html>`;
const origin = 'http://127.0.0.1:41710';

async function check(browser, phone, theme) {
  const page = await browser.newPage({viewport: {width: phone ? 360 : 1040, height: 740}, hasTouch: phone,
    isMobile: phone && engine !== 'firefox', colorScheme: theme, reducedMotion: 'reduce'});
  page.setDefaultTimeout(5000);
  const errors = [], sent = [], questions = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', dialog => { questions.push(dialog.message()); return dialog.accept(); });
  await page.route(`${origin}/**`, async route => {
    const request = route.request(), pathname = new URL(request.url()).pathname;
    if (pathname === '/') return route.fulfill({contentType: 'text/html; charset=utf-8', body: html(theme)});
    if (!['/plans', '/plans/2', '/elevation'].includes(pathname)) return route.fulfill({status: 404});
    sent.push({path: pathname, method: request.method(), frame: request.headers()['turbo-frame'],
      fields: Object.fromEntries(new URLSearchParams(request.postData() || ''))});
    return route.fulfill({contentType: 'text/html; charset=utf-8', body: `<turbo-frame id="result">Loaded ${pathname}</turbo-frame>`});
  });
  const shot = name => process.env.SHOTS && page.screenshot({animations: 'disabled',
    path: `${process.env.SHOTS_DIR || 'build/28-item/shots'}/${baseline ? 'before' : 'after'}-${engine}-${phone ? 'phone' : 'desktop'}-${theme}-${name}.png`});
  const activate = target => phone ? target.tap() : target.click();
  const focused = target => target.and(page.locator(':focus-visible')).waitFor();
  const loaded = value => page.locator('#result').getByText(`Loaded ${value}`, {exact: true}).waitFor();
  try {
    await page.goto(origin);
    await page.addStyleTag({content: fixture.css});
    await page.addScriptTag({path: path.join(root, 'node_modules/@hotwired/turbo/dist/turbo.es2017-umd.js')});
    await page.addScriptTag({path: path.join(root, 'node_modules/@hotwired/stimulus/dist/stimulus.umd.js')});
    await page.addScriptTag({content: fixture.js});
    await page.evaluate(() => {
      window.itemActions = [];
      Stimulus.Application.start().register('drawing', class extends Stimulus.Controller {
        static targets = ['primary'];
        connect() { window.itemControllerReady = true; }
        copy() { window.itemActions.push('copy'); }
        open(event) {
          window.itemActions.push(['open', event.params.number, event.currentTarget.dataset.caseName,
            this.primaryTargets.includes(event.currentTarget)]);
        }
      });
    });
    await page.waitForFunction(() => window.itemControllerReady);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot('rest');

    const simpleLink = page.getByRole('link', {name: /Open the drawing set/});
    const splitLink = page.getByRole('link', {name: /Open the revised north elevation/});
    const mutation = page.getByRole('button', {name: /Publish the revised plan/});
    const disabled = page.getByRole('button', {name: 'Open the archived drawing'});
    const stimulus = page.getByRole('button', {name: 'Switch to model preview'});
    if (!baseline) {
      for (const action of [simpleLink, splitLink, mutation, disabled, stimulus])
        assert.equal(await action.getAttribute('data-drawing-target'), 'primary');
      assert.equal(await page.locator('#split').getAttribute('data-drawing-target'), null);
      assert.equal(await page.locator('#open').getAttribute('data-case-name'), 'root');
      assert.equal(await stimulus.getAttribute('data-case-name'), 'direct');
    }

    await simpleLink.press('Tab');  // Move from the root anchor to the nested title link.
    await focused(splitLink);
    await shot('focus');
    await splitLink.press('Enter');
    await loaded('/elevation');
    await simpleLink.press('Enter');
    await loaded('/plans');

    await page.getByRole('button', {name: 'More'}).press('Enter');
    const menu = page.getByRole('menu');
    await menu.waitFor();
    const copy = menu.getByRole('menuitem', {name: 'Copy the reference number'});
    await copy.and(page.locator(':focus')).waitFor();
    await shot('menu');
    await activate(copy);
    await menu.waitFor({state: 'hidden'});
    assert.deepEqual(await page.evaluate(() => window.itemActions), ['copy']);
    assert.equal(sent.length, 2);

    // Both the noninteractive part of a split row and its own keyboard action
    // must reach the same Stimulus event.currentTarget, not the row wrapper.
    await activate(page.getByText('North model room', {exact: true}));
    await stimulus.press('Enter');
    assert(await disabled.isDisabled());
    if (!baseline) {
      const copyTitle = page.getByRole('button', {name: 'Copy title'});
      assert(await copyTitle.isEnabled(), 'disabling the primary action must not announce sibling actions as disabled');
      assert.equal(await copyTitle.evaluate(button => !!button.closest('[aria-disabled=true]')), false);
    }
    await activate(page.getByText('The current review is complete.', {exact: true}));
    const expected = ['open', 2, baseline ? undefined : 'direct', !baseline];
    assert.deepEqual(await page.evaluate(() => window.itemActions), ['copy', expected, expected]);

    await activate(mutation);
    await loaded('/plans/2');
    assert.deepEqual(questions, ['Publish the site plan?']);
    assert.deepEqual(sent, [
      {path: '/elevation', method: 'GET', frame: 'result', fields: {}},
      {path: '/plans', method: 'GET', frame: 'result', fields: {}},
      {path: '/plans/2', method: 'POST', frame: 'result', fields: {_method: 'patch', authenticity_token: 'synthetic-item-token'}}
    ]);
    await activate(page.getByRole('link', {name: 'revision notes', exact: true}));
    await page.waitForURL(`${origin}/#notes`);
    assert.equal(sent.length, 3);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

(async () => {
  const browser = await playwright[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) for (const theme of ['light', 'dark']) await check(browser, phone, theme);
  } finally { await browser.close(); }
  console.log(`item primary_data ok (${engine}${baseline ? ', baseline' : ''})`);
})().catch(error => { console.error(error); process.exitCode = 1; });
