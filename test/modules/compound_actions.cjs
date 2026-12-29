// SHOTS=1 ENGINE=webkit node test/modules/compound_actions.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const playwright = require('playwright-core');
const root = path.resolve(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const origin = 'https://plans.test';
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  hooks = {action: 'click->draft#flush click->viewer#open'}
  tree = {ui: :page, padding: :lg, width: :prose, data: {controller: 'draft viewer'}, main: [
    {ui: :link, id: 'notes', label: 'Review the workshop notes', href: '/notes', data: hooks},
    {ui: :button, id: 'plan', label: 'View the revised north elevation and roof plans', href: '/plan', method: :get, data: hooks},
    {ui: :button, label: 'Archived plan', href: '/archive', disabled: true, data: hooks},
    {ui: :dialog, title: 'Preview', open: false, children: [{ui: :text, id: 'title', text: 'Drawing'}]}
  ]}
  puts JSON.generate(html: BauplanUI.render(tree), css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, encoding: 'utf8'}));

async function visit(browser, options) {
  const page = await browser.newPage(options);
  page.setDefaultTimeout(5000);
  await page.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const body = url.pathname === '/' ? `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <style>${fixture.css}</style><body class="bpu" data-theme="${options.colorScheme}"><main>${fixture.html}</main>`
      : `<main>${request.method()} ${url.pathname}</main>`;
    return route.fulfill({contentType: 'text/html', body});
  });
  await page.goto(origin);
  return page;
}

// The application decides when to cancel and replay. Stimulus does not await a handler.
function installControllers() {
  const app = Stimulus.Application.start();
  window.calls = [];
  let replay;
  app.register('draft', class extends Stimulus.Controller {
    async flush(event) {
      const anchor = event.currentTarget;
      if (event.ctrlKey) return;
      calls.push([anchor === replay ? 'replay' : 'flush', anchor.id, event.defaultPrevented]);
      if (anchor === replay) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (await new Promise(resolve => { window.finishFlush = resolve; })) {
        replay = anchor;
        anchor.click();
        replay = null;
      }
    }
  });
  app.register('viewer', class extends Stimulus.Controller {
    connect() { window.ready = true; }
    open(event) {
      if (event.ctrlKey) return;
      calls.push(['open', event.currentTarget === replay, event.defaultPrevented]);
      event.preventDefault();
      document.querySelector('#title').textContent = event.currentTarget.textContent;
      document.querySelector('dialog').showModal();
    }
  });
  // Observe the actual default decision after both controllers; avoid spawning a test tab.
  window.addEventListener('click', event => {
    if (event.ctrlKey) {
      calls.push(['modified', event.defaultPrevented]);
      event.preventDefault();
    }
  });
}

async function check(browser, phone, colorScheme) {
  const page = await visit(browser, {colorScheme, viewport: {width: phone ? 360 : 1000, height: 640},
    hasTouch: phone, isMobile: phone && engine !== 'firefox', reducedMotion: 'reduce'});
  const shot = state => process.env.SHOTS && page.screenshot({animations: 'disabled',
    path: `build/210-compound/${engine}-${phone ? 'phone' : 'desktop'}-${colorScheme}-${state}.png`});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addScriptTag({path: path.join(root, 'node_modules/@hotwired/stimulus/dist/stimulus.umd.js')});
  await page.addScriptTag({content: fixture.js});
  await page.evaluate(installControllers);
  await page.waitForFunction(() => window.ready);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const takeCalls = () => page.evaluate(() => calls.splice(0));
  const dialog = page.getByRole('dialog');
  const archived = page.getByRole('button', {name: 'Archived plan'});
  assert(await archived.isDisabled());
  await archived.evaluate(el => el.click());
  assert.deepEqual(await takeCalls(), []);
  const notes = page.getByRole('link', {name: /workshop/});
  const plan = page.getByRole('link', {name: /elevation/});
  await notes.press('Tab');
  await plan.and(page.locator(':focus-visible')).waitFor();
  await shot('focus');
  for (const [id, link, activate] of [
    ['notes', notes, () => notes.press('Enter')],
    ['plan', plan, () => phone ? plan.tap() : plan.click()]
  ]) {
    const title = await link.textContent();
    await activate();
    await page.evaluate(() => finishFlush(false));
    assert.deepEqual(await takeCalls(), [['flush', id, false]]);
    assert(!await dialog.isVisible());
    await activate();
    assert.deepEqual(await takeCalls(), [['flush', id, false]]);
    await page.evaluate(() => finishFlush(true));
    await dialog.waitFor();
    assert.deepEqual(await takeCalls(), [['replay', id, false], ['open', true, false]]);
    assert.equal(await dialog.locator('#title').textContent(), title);
    await shot(`open-${id}`);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    await link.click({modifiers: ['Control']});
    assert.deepEqual(await takeCalls(), [['modified', false]]);
  }
  assert.equal(page.url(), `${origin}/`);
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await playwright[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) for (const theme of ['light', 'dark']) await check(browser, phone, theme);
    const page = await visit(browser, {javaScriptEnabled: false, colorScheme: 'light'});
    for (const id of ['notes', 'plan']) {
      await page.locator(`#${id}`).click();
      await page.waitForURL(`${origin}/${id}`);
      assert.equal(await page.locator('main').textContent(), `GET /${id}`);
      await page.goBack();
    }
  } finally { await browser.close(); }
  console.log(`PASS: compound Stimulus actions, explicit replay and native GET fallback (${engine})`);
})().catch(error => { console.error(error); process.exitCode = 1; });
