// ENGINE=chromium|firefox|webkit SHOTS=1 node test/modules/rejection.cjs
// Real Turbo, with disposable Rails-shaped HTML responses at the network boundary.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const engine = process.env.ENGINE || 'chromium';
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-rjson', '-e', `
  save = {ui: :button, label: 'Save floor', type: :submit, form: 'edit-floor', variant: :primary}
  rooms = (1..12).map { |i| {ui: :input, id: "room-#{i}", label: "Room #{i}", name: "rooms[#{i}]", value: "Studio #{i}"} }
  summary = {ui: :error_summary, id: 'errors', title: 'Check the following fields', focus: true,
    errors: [{message: 'Room 12 has the same name as another room on this floor', field: 'room-12'}]}
  forms = [false, true].map do |errors|
    fields = errors ? [summary, *rooms.take(11), rooms.last.merge(value: 'Studio 1', error: 'is already taken')] : rooms
    form = {ui: :form, id: 'edit-floor', url: '/floor', method: :patch, data: {'focus-errors' => 'true'}, children: fields}
    sheet = {ui: :sheet, id: 'editor', open: true, title: 'Edit floor', children: [form], footer: [save]}
    page = {ui: :page, padding: :lg, header: [{ui: :page_header, title: 'Edit floor'}], width: :form, main: [form, save]}
    [BauplanUI.render(page), BauplanUI.render(sheet)]
  end
  peer = [false, true].map do |errors|
    floors = (1..12).map { |i| {ui: :input, id: "floor-#{i}", label: "Floor #{i}", name: "floors[#{i}]", value: "Level #{i}"} }
    floors.unshift(summary.merge(id: 'peer-errors', title: 'Review the site', errors: [{message: 'Site is already taken'}])) if errors
    form = {ui: :form, id: 'peer', url: '/peer', method: :patch, data: {'focus-errors' => 'true'}, children: floors}
    BauplanUI.render(ui: :page, scope: 'peer', width: :form, padding: :lg, header: [{ui: :page_header, title: 'Edit site'}], main: [form])
  end
  puts JSON.generate(forms: forms, peer: peer, css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {encoding: 'utf8', maxBuffer: 8 * 1024 * 1024}));

async function check(browser, mode, phone, theme) {
  const frame = mode.startsWith('frame');
  const name = [engine, mode, phone ? 'phone' : 'desktop', theme].join('-');
  const page = await browser.newPage({viewport: {width: phone ? 390 : 1120, height: 760}, hasTouch: phone,
    isMobile: phone && engine !== 'firefox', colorScheme: theme, reducedMotion: 'reduce'});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const shot = state => process.env.SHOTS && page.screenshot({animations: 'disabled',
    path: `${process.env.SHOTS_DIR || 'build/29-rejection'}/${name}-${state}.png`});
  const url = 'http://127.0.0.1/floor';
  const html = (rejected, content = fixture.forms[+rejected][+frame]) => `<!doctype html>
    <meta name="viewport" content="width=device-width"><meta name="turbo-refresh-method" content="morph">
    <link rel="stylesheet" href="/ui.css"><script defer src="/turbo.js"></script><script defer src="/ui.js"></script>
    <body class="bpu" data-theme="${theme}"><main>
      ${frame ? `<turbo-frame id="floor" refresh="morph">${content}</turbo-frame>` :
        `${fixture.peer[+rejected]}${content}`}
    </main></body>`;
  let response = {status: 422, body: html(true)};
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/turbo.js') return route.fulfill({path: 'node_modules/@hotwired/turbo/dist/turbo.es2017-umd.js'});
    if (path === '/ui.js') return route.fulfill({contentType: 'text/javascript', body: fixture.js});
    if (path === '/ui.css') return route.fulfill({contentType: 'text/css', body: fixture.css});
    if (path !== '/floor') return route.abort();
    if (route.request().isNavigationRequest()) return route.fulfill({contentType: 'text/html', body: html(false)});
    return route.fulfill({contentType: 'text/html', ...response});
  });
  try {
    await page.goto(url);
    if (frame) await page.locator('#editor dialog:modal').waitFor();
    await page.evaluate(mode => {
      window.renders = 0;
      window.morphs = 0;
      window.focused = [];
      document.addEventListener('focusin', e => focused.push(e.target.id));
      // Turbo 8 uses replacement for frame submissions by default. Exercise its
      // public morph renderer too, as in an application overriding frame rendering.
      if (mode === 'frame-morph') document.addEventListener('turbo:before-frame-render', e => {
        e.detail.render = Turbo.morphTurboFrameElements;
      });
      for (const type of ['turbo:morph', 'turbo:before-frame-morph']) document.addEventListener(type, () => morphs++);
      document.addEventListener(mode === 'page' ? 'turbo:render' : 'turbo:frame-render', () => {
        requestAnimationFrame(() => requestAnimationFrame(() => renders++));
      });
      window.original = document.querySelector('#room-12');
    }, mode);
    // A native field named "id" must not mask the submitted form's identity.
    await page.locator('#edit-floor').evaluate(form => form.insertAdjacentHTML('beforeend', '<input type="hidden" name="id" value="34">'));
    const field = page.locator('#room-12');
    const save = page.getByRole('button', {name: 'Save floor'});
    const summary = page.locator('#errors');
    const active = () => page.evaluate(() => document.activeElement.id);
    const render = async action => {
      const count = await page.evaluate(() => { focused.length = 0; return renders; });
      await action();
      await page.waitForFunction(count => renders > count, count);
      assert.deepEqual(errors, [], name);
      assert.equal(await page.locator('[data-bpu-rejection]').count(), 0);
    };
    async function submit(action, pause) {
      if (pause) await page.evaluate(() => document.addEventListener('turbo:before-fetch-request', e => {
        e.preventDefault(); window.resume = e.detail.resume;
      }, {once: true}));
      await render(async () => {
        const sent = page.waitForResponse(r => r.request().method() === 'POST');
        if (action === 'autosave') await field.evaluate(input => input.form.requestSubmit());
        else if (action === 'enter') await field.press('Enter');
        else if (phone) await save.tap();
        else await save.click();
        if (pause) { await pause(); await page.evaluate(() => resume()); }
        const result = await sent;
        assert.equal(result.status(), response.status);
        assert.equal(new URLSearchParams(result.request().postData()).get('rooms[12]'), 'Studio 1');
      });
    }
    for (const action of ['enter', 'click', 'enter']) {
      await field.fill('Studio 1');
      await field.press('End');
      await shot(`${action}-before`);
      await submit(action);
      await shot(`${action}-rejected`);
      assert.equal(await active(), 'errors', `${name} ${action}: ${await page.evaluate(() => focused)}`);
      assert.notEqual(await summary.getAttribute('autofocus'), null);
      assert.equal(await summary.evaluate(el => getComputedStyle(el).outlineStyle), 'solid', name);
      assert(!(await page.evaluate(() => focused.includes('peer-errors'))));
      assert(await summary.evaluate(el => {
        const {left, top, right, width, bottom, height} = el.getBoundingClientRect();
        return left >= 4 && right <= innerWidth - 4 && top >= 4 && bottom <= innerHeight - 4 &&
          [top + 2, top + height / 2, bottom - 2].every(y =>
            el.contains(document.elementFromPoint(left + width / 2, y)));
      }), `${name} summary is occluded`);
      assert.equal(await page.evaluate(() => original.isConnected), mode !== 'frame');
      assert.equal(await field.inputValue(), 'Studio 1');
      await summary.locator('a').click();
      assert.equal(await active(), 'room-12');
    }
    assert.equal(await page.evaluate(() => morphs), mode === 'frame' ? 0 : 3);

    if (mode === 'frame') {
      // Unmarked frames still get Turbo's own default autofocus on replacement.
      await page.locator('#edit-floor').evaluate(form => form.removeAttribute('data-focus-errors'));
      response.body = response.body.replace('data-focus-errors="true"', '');
      await submit('enter', () => page.locator('#room-11').focus());
      assert.equal(await active(), 'errors');
      return;
    }
    const untouched = async id => {
      assert.equal(await active(), id, name);
      assert.deepEqual(await page.evaluate(() => focused.filter(id => id.endsWith('errors'))), []);
    };
    // Same 422 markup, same stable ids, but the user continued working.
    await submit('enter', () => field.fill('Studio 14'));
    await untouched('room-12');
    await field.fill('Studio 1');
    // Change focus with a real POST in flight, after the response arrives but before Turbo handles it.
    await page.evaluate(() => document.addEventListener('turbo:before-fetch-response', () => {
      document.querySelector('#room-11').focus();
    }, {once: true}));
    await submit('enter');
    await untouched('room-11');
    // Same response during a background refresh, not a save.
    response = {status: 200, body: html(true)};
    await render(() => page.evaluate(frame => {
      if (frame) document.getElementById('floor').src = location.href;
      else Turbo.visit(location.href, {action: 'replace'});
    }, frame));
    await untouched('room-11');
    await shot('peer');
    if (frame) {
      await submit('enter'); // success without redirect is valid in a frame
      await untouched('room-12');
    } else {
      // A real autosave: neither side opts in, even though the same summary is returned.
      await page.locator('#edit-floor').evaluate(form => form.removeAttribute('data-focus-errors'));
      response = {status: 422, body: html(true, fixture.forms[1][0].replace('data-focus-errors="true"', ''))};
      await submit('autosave');
      await untouched('room-11');
      // Without a stable ID the marked form cannot claim any returned summary.
      await page.locator('#edit-floor').evaluate(form => {
        form.setAttribute('data-focus-errors', 'true');
        const button = document.querySelector('button[form="edit-floor"]');
        button.removeAttribute('form');
        form.append(button);
        form.removeAttribute('id');
      });
      response = {status: 422, body: html(true)};
      await submit('enter');
      await untouched('room-12');
      // A prevented 422 must not leave the next render armed, even for an identical body.
      await page.evaluate(() => {
        document.addEventListener('turbo:before-fetch-response', event => event.preventDefault(), {once: true});
        window.ended = new Promise(resolve => document.addEventListener('turbo:submit-end', () => resolve(), {once: true}));
      });
      await field.press('Enter');
      await page.evaluate(() => ended);
      response = {status: 200, body: html(true)};
      await render(() => page.evaluate(() => Turbo.visit(location.href, {action: 'replace'})));
      await untouched('room-12');
      response = {status: 422, body: html(true, fixture.forms[1][0].replace('autofocus', ''))};
      await submit('enter');
      await untouched('room-12');
    }
  } finally { await page.context().close(); }
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const mode of ['page', 'frame-morph', 'frame']) {
      await check(browser, mode, false, 'light');
      await check(browser, mode, true, 'dark');
      if (process.env.SHOTS) {
        await check(browser, mode, true, 'light');
        await check(browser, mode, false, 'dark');
      }
    }
  } finally { await browser.close(); }
  console.log(`Turbo HTML rejection focus ok (${engine})`);
})().catch(error => { console.error(error); process.exitCode = 1; });
