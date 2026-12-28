// ENGINE=chromium|firefox|webkit node test/modules/action_focus.cjs
// Real Turbo, with the response held until the disabled button has blurred.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const engine = process.env.ENGINE || 'chromium';
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-rjson', '-e', `
  action = {ui: :button, id: 'approve', label: 'Approve drawings', href: '/mutate', method: :patch}
  menu = {ui: :dropdown_menu, trigger: {ui: :button, id: 'more', label: 'More actions'},
    items: [{label: 'Reopen', href: '/mutate', method: :patch}]}
  html = BauplanUI.render(ui: :stack, children: [action, {ui: :button, id: 'peer', label: 'Next', action: 'review#next'}, menu,
    {ui: :text, id: 'status', text: 'Ready'}])
  puts JSON.generate(html: html, twin: BauplanUI.render(action), css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    const page = await browser.newPage({reducedMotion: 'reduce'});
    page.setDefaultTimeout(15000);
    const errors = [], sent = [];
    page.on('pageerror', e => errors.push(e.message));
    let reply;
    await page.route('https://app.test/**', route => {
      const request = route.request();
      if (request.method() === 'GET') return route.fulfill({contentType: 'text/html',
        body: `<!doctype html><body class="bpu">${fixture.html}<p inert>Drawing register</p></body>`});
      sent.push(new URLSearchParams(request.postData()).get('_method'));
      return route.fulfill(reply);
    });
    await page.goto('https://app.test/');
    await page.addStyleTag({content: fixture.css});
    await page.addScriptTag({path: 'node_modules/@hotwired/turbo/dist/turbo.es2017-umd.js'});
    await page.addScriptTag({content: fixture.js});
    const button = page.locator('#approve');
    const active = () => page.evaluate(() => document.activeElement.id || document.activeElement.tagName);
    const status = (name, extra = '') => ({contentType: 'text/vnd.turbo-stream.html',
      body: `<turbo-stream action="update" target="status"><template>${name}</template></turbo-stream>${extra}`});
    async function check(name, {during, stream, expected = 'BODY', unfocused = false, noContent = false} = {}) {
      reply = noContent ? {status: 204} : status(name, stream);
      const count = sent.length;
      await page.evaluate(() => {
        window.original = document.querySelector('#approve');
        window.resume = null;
        document.addEventListener('turbo:before-fetch-request', e => {
          e.preventDefault();
          window.resume = e.detail.resume;
        }, {once: true});
      });
      if (unfocused) await button.evaluate(b => b.click());
      else await button.press('Enter');
      await page.waitForFunction(() => window.resume && document.activeElement === document.body);
      assert(await button.isDisabled(), name);
      await button.evaluate(b => {
        b.click(); // a repeated activation while locked cannot submit again
        window.refocused = false;
        b.addEventListener('focus', () => { window.refocused = true; }, {once: true});
      });
      if (during) await during();
      await page.evaluate(() => resume());
      if (noContent) await page.waitForFunction(() => !original.disabled);
      else await page.waitForFunction(text => document.querySelector('#status').textContent === text, name);
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.equal(await active(), expected, name);
      assert.equal(await page.evaluate(() => window.refocused), expected === 'approve', name);
      assert(await button.isEnabled(), name);
      assert.deepEqual(sent.slice(count), ['patch'], name);
      assert.equal(await page.locator('form[data-bpu-submission]').count(), 0, name);
    }

    await check('Status only', {expected: 'approve'});
    assert(await button.evaluate(b => b === original && b.matches(':focus-visible')));
    await page.keyboard.press('Tab');
    assert.equal(await active(), 'peer');
    await check('No content', {noContent: true, expected: 'approve'});
    await check('No content after Tab', {noContent: true, during: () => page.keyboard.press('Tab'), expected: 'peer'});
    await page.locator('#peer').blur();
    await check('Not focused', {unfocused: true});
    await check('Tab', {during: () => page.keyboard.press('Tab'), expected: 'peer'});
    await check('Arrow', {during: () => page.keyboard.press('ArrowDown')});
    await check('Focus moved and lost', {during: () => page.locator('#peer').evaluate(b => { b.focus(); b.blur(); })});
    await page.getByText('Drawing register').hover({force: true});
    await check('Pointer elsewhere', {during: () => page.mouse.down()});
    await page.mouse.up();
    await check('Another action', {during: () => page.locator('#peer').evaluate(b => b.click())});
    for (const type of ['turbo:visit', 'turbo:before-cache']) {
      await check(type, {during: () => page.evaluate(type => document.dispatchEvent(new Event(type)), type)});
    }
    await check('Stream autofocus', {expected: 'notes', stream:
      '<turbo-stream target="status" action="after"><template><input id="notes" autofocus></template></turbo-stream>'});
    await check('Same id replacement', {stream:
      `<turbo-stream target="approve" action="replace"><template>${fixture.twin}</template></turbo-stream>`});
    assert(await button.evaluate(b => b !== original));
    await check('Different record', {during: () => button.evaluate(b => { b.dataset.bpuUrl = '/other'; })});
    await check('Hidden', {during: () => button.evaluate(b => { b.hidden = true; })});

    reply = status('Reopened');
    await page.locator('#more').press('Enter');
    await page.getByRole('menuitem').press('Enter');
    await page.getByText('Reopened').waitFor();
    assert.equal(await page.getByRole('menuitem').count(), 0);
    assert.equal(await active(), 'more');
    assert.deepEqual(errors, []);
    console.log(`Turbo standalone action focus ok (${engine})`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
