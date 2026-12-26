// App-provided confirmation: Turbo-compatible, cancelable, fails closed, sends once.
// SHOTS=dir also captures the open question on phone and desktop in both schemes.
// ENGINE=firefox or webkit uses that installed Playwright browser instead of Chrome.
const playwright = require('playwright-core');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const build = path.resolve(root, process.env.BAUPLAN_UI_BUILD || 'build/site');
const shots = process.env.SHOTS === '1' ? 'build/14-actions/shots' : process.env.SHOTS;
const html = execFileSync('bundle', ['exec', 'ruby', '-e', `
  require_relative 'lib/bauplan_ui'
  remove = {label:'Delete track', href:'/tracks/42', method:'delete', confirm:'Delete “Golden Hour”?', frame:'result'}
  puts BauplanUI.render(ui: :stack, children:[
    {ui: :button, **remove, id:'delete', variant:'danger'},
    {ui: :button, label:'Publish', href:'/publish', method:'post', id:'publish'},
    {ui: :dropdown_menu, trigger:{ui: :button, label:'More'}, items:[remove.merge(label:'Remove from menu', href:'/tracks/7')]}])
  puts '<form id="editor" method="post" action="/tracks/42"><input type="hidden" name="_method" value="patch"><input name="title" value="Dusk">'
  puts BauplanUI.render({ui: :button, label:'Save copy', type:'submit', formaction:'/tracks/42/copies', id:'copy', data:{'turbo-confirm'=>'Copy it?', 'turbo-frame'=>'result'}}, scope:'form')
  puts '</form>'
`], {cwd: root, encoding: 'utf8'});
const page = (body, title = 'Confirm') => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width">
  <meta name="csrf-token" content="first"><meta name="csrf-param" content="authenticity_token"></head><body class="bpu" style="padding:24px">${body}</body></html>`;

// What an app would write: one styled dialog, resolved by its return value.
const dialogHandler = () => {
  BauplanUI.config.confirm = message => new Promise(resolve => {
    const box = document.createElement('dialog');
    box.className = 'bpu-panel';
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-labelledby', 'question');
    box.innerHTML = '<h2 id="question" class="bpu-text" data-role="heading"></h2><form method="dialog" class="bpu-cluster" data-justify="end" data-gap="sm"><button class="bpu-btn" data-variant="outline" data-size="md" value="">Keep it</button><button class="bpu-btn" data-variant="danger" data-size="md" value="yes">Delete</button></form>';
    box.querySelector('h2').textContent = message;
    box.addEventListener('close', () => { box.remove(); resolve(box.returnValue === 'yes'); });
    document.body.append(box);
    box.showModal();
  });
};
// A handler the test answers itself, in any order.
const manualHandler = () => {
  window.asked = [];
  BauplanUI.config.confirm = (message, form, submitter) => new Promise((yes, no) => asked.push({message, form, submitter, yes, no}));
};

(async () => {
  const engine = process.env.ENGINE || 'chromium';
  const browser = await playwright[engine].launch(engine === 'chromium' ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  async function open({turbo = true, before, ...options} = {}) {
    const p = await browser.newPage({reducedMotion: 'reduce', ...options});
    p.setDefaultTimeout(4000);
    p.sent = []; p.errors = []; p.native = [];
    p.on('pageerror', e => p.errors.push(e.message));
    p.on('dialog', d => { p.native.push(d.message()); return d.accept(); });
    await p.route('https://app.test/**', async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() === 'GET') return route.fulfill({contentType: 'text/html; charset=utf-8', body: page(url.pathname === '/' ? `${html}<turbo-frame id="result"></turbo-frame>` : '<p id="next">Next</p>')});
      p.sent.push({path: url.pathname, frame: request.headers()['turbo-frame'], params: Object.fromEntries(new URLSearchParams(request.postData()))});
      if (p.hold) await p.hold;
      await (p.reply ? p.reply(route) : route.fulfill({contentType: 'text/html; charset=utf-8', body: `<turbo-frame id="result">${url.pathname}</turbo-frame>`})).catch(() => {});
    });
    await p.goto('https://app.test/');
    await p.addStyleTag({path: path.join(build, 'bauplan-ui.css')});
    if (turbo) await p.addScriptTag({path: path.join(root, 'node_modules/@hotwired/turbo/dist/turbo.es2017-umd.js')});
    if (before) await p.evaluate(before);
    await p.addScriptTag({path: path.join(build, 'bauplan-ui.js')});
    return p;
  }
  const settled = p => p.evaluate(() => new Promise(done => setTimeout(done, 60)));
  const landed = (p, text) => p.waitForFunction(t => document.querySelector('#result').textContent === t, text);
  const tests = {
    async 'dialog: cancel, Escape, accept, focus and keyboard'() {
      const p = await open();
      await p.evaluate(dialogHandler);
      await p.locator('#delete').focus();
      for (const dismiss of [() => p.keyboard.press('Enter'), () => p.keyboard.press('Escape')]) {
        await p.keyboard.press('Enter');
        assert(await p.getByRole('alertdialog', {name: 'Delete “Golden Hour”?'}).isVisible());
        await dismiss();
        await p.waitForFunction(() => !document.querySelector('dialog[role=alertdialog]'));
        await settled(p);
        assert.equal(await p.evaluate(() => document.activeElement.id), 'delete');
        assert(await p.locator('#delete').isEnabled());
      }
      assert.equal(p.sent.length, 0);
      assert.equal(await p.locator('form[data-bpu-submission]').count(), 0);
      await p.keyboard.press('Enter');
      await p.getByRole('button', {name: 'Delete', exact: true}).click();
      await landed(p, '/tracks/42');
      await p.waitForFunction(() => !document.querySelector('#delete').disabled);
      assert.deepEqual(p.sent, [{path: '/tracks/42', frame: 'result', params: {_method: 'delete', authenticity_token: 'first'}}]);
      // The menu closes first, then asks, and the question keeps its own focus.
      await p.getByRole('button', {name: 'More'}).click();
      await p.getByRole('menuitem', {name: 'Remove from menu'}).click();
      await p.getByRole('button', {name: 'Delete', exact: true}).click();
      await landed(p, '/tracks/7');
      assert.deepEqual([p.sent.length, p.native, p.errors], [2, [], []]);
    },
    async 'pending: one question, snapshot, late CSRF token, single request'() {
      const p = await open();
      await p.evaluate(manualHandler);
      await p.evaluate(() => { const b = document.querySelector('#delete'); b.click(); b.click(); });
      assert.deepEqual(await p.evaluate(() => asked.map(a => [a.message, a.form.getAttribute('action'), a.form.isConnected, a.submitter.id])),
        [['Delete “Golden Hour”?', '/tracks/42', false, 'delete']]);
      assert.equal(p.sent.length, 0);
      // A stream replaces the button and rotates the token. Its twin may not ask again.
      await p.evaluate(() => {
        const old = document.querySelector('#delete'), twin = old.cloneNode(true);
        old.dataset.bpuUrl = '/tracks/99';
        old.replaceWith(twin);
        twin.click();
        document.querySelector('meta[name=csrf-token]').content = 'second';
        asked[0].yes(true); asked[0].yes(true); asked[0].no(new Error('late'));
      });
      await landed(p, '/tracks/42');
      await settled(p);
      assert.equal(await p.evaluate(() => asked.length), 1);
      assert.deepEqual(p.sent, [{path: '/tracks/42', frame: 'result', params: {_method: 'delete', authenticity_token: 'second'}}]);
      assert.deepEqual(p.errors, []);
    },
    async 'errors, falsy answers and disabled buttons send nothing and allow a retry'() {
      const p = await open();
      for (const handler of [() => { throw new Error('sync'); }, () => Promise.reject(new Error('async')), () => undefined, async () => false]) {
        await p.evaluate(source => { BauplanUI.config.confirm = eval(source); }, `(${handler})`);
        await p.locator('#delete').click();
        await settled(p);
        assert(await p.locator('#delete').isEnabled());
      }
      assert.deepEqual(p.errors, ['sync', 'async']);
      await p.evaluate(manualHandler);
      await p.locator('#delete').click();
      await p.evaluate(() => { document.querySelector('#delete').disabled = true; asked[0].yes(true); });
      await settled(p);
      assert.deepEqual([p.sent.length, p.native], [0, []]);
      await p.evaluate(() => { document.querySelector('#delete').disabled = false; BauplanUI.config.confirm = () => true; });
      await p.locator('#delete').click();
      await landed(p, '/tracks/42');
      assert.equal(p.sent.length, 1);
    },
    async 'an answer after a Turbo visit is ignored and does not block the next page'() {
      const p = await open();
      await p.evaluate(manualHandler);
      await p.locator('#delete').click();
      await p.evaluate(() => Turbo.visit('/next'));
      await p.locator('#next').waitFor();
      await p.evaluate(() => asked[0].yes(true));
      await settled(p);
      assert.equal(p.sent.length, 0);
      await p.goBack();
      await p.locator('#delete').click();
      assert.equal(await p.evaluate(() => asked.length), 2);
      await p.evaluate(() => asked[1].yes(true));
      await landed(p, '/tracks/42');
      assert.equal(p.sent.length, 1);
    },
    async 'precedence: BauplanUI, then Turbo, then native; config may come first'() {
      const p = await open({before: () => { window.BauplanUI = {config: {confirm: () => { window.used = 'bauplan_ui'; return false; }}}; }});
      await p.evaluate(() => { Turbo.config.forms.confirm = async (message, form, submitter) => { window.used = ['turbo', message, form.tagName, submitter.id]; return false; }; });
      await p.locator('#delete').click();
      assert.equal(await p.evaluate(() => used), 'bauplan_ui');
      await p.evaluate(() => { delete BauplanUI.config.confirm; });
      await p.locator('#delete').click();
      assert.deepEqual(await p.evaluate(() => used), ['turbo', 'Delete “Golden Hour”?', 'FORM', 'delete']);
      // Turbo asks the same handler for an ordinary submit button with a formaction.
      await p.locator('#copy').click();
      await settled(p);
      assert.deepEqual(await p.evaluate(() => used), ['turbo', 'Copy it?', 'FORM', 'copy']);
      assert.deepEqual([p.sent.length, p.native], [0, []]);
      await p.evaluate(() => { Turbo.config.forms.confirm = () => true; });
      await p.locator('#copy').click();
      await landed(p, '/tracks/42/copies');
      assert.deepEqual(p.sent[0].params, {_method: 'patch', title: 'Dusk'});
      await p.evaluate(() => { Turbo.config.forms.confirm = undefined; });
      await p.locator('#delete').click();
      await landed(p, '/tracks/42');
      assert.deepEqual([p.sent.length, p.native, p.errors], [2, ['Delete “Golden Hour”?'], []]);
    },
    async 'a request paused by the host stays locked'() {
      const p = await open();
      await p.evaluate(() => document.addEventListener('turbo:before-fetch-request', e => { e.preventDefault(); window.resume = e.detail.resume; }, {once: true}));
      await p.locator('#publish').click();
      await p.waitForTimeout(1200);
      assert(await p.locator('#publish').isDisabled());
      assert.equal(p.sent.length, 0);
      await p.evaluate(() => resume());
      await p.waitForFunction(() => !document.querySelector('#publish').disabled);
      assert.equal(p.sent.length, 1);
    },
    async 'without Turbo: slow native submissions are not repeated'() {
      const p = await open({turbo: false});
      let release;
      p.hold = new Promise(done => { release = done; });
      p.reply = route => route.fulfill({contentType: 'text/html; charset=utf-8', body: page('<p id="next">Saved</p>')});
      await p.evaluate(() => { BauplanUI.config.confirm = async () => true; });
      // Scheduled in the page: evaluate would wait for the navigation held here.
      await p.evaluate(() => { setTimeout(() => document.querySelector('#delete').click(), 1200); document.querySelector('#delete').click(); });
      await new Promise(done => setTimeout(done, 1600));
      release();
      await p.locator('#next').waitFor();
      assert.deepEqual(p.sent, [{path: '/tracks/42', frame: undefined, params: {_method: 'delete', authenticity_token: 'first'}}]);
    }
  };
  try {
    let failed = 0;
    // Each case has its own context, so they can run together.
    await Promise.all(Object.entries(tests).filter(([name]) => !process.env.ONLY || name.includes(process.env.ONLY)).map(async ([name, run]) => {
      let timer;
      const limit = new Promise((_, no) => { timer = setTimeout(() => no(new Error('timed out after 20 s')), 20000); });
      try { await Promise.race([run(), limit]); console.log('PASS:', name); }
      catch (error) { failed++; console.error('FAIL:', name, '\n', error); }
      finally { clearTimeout(timer); }
    }));
    if (shots) for (const [size, width, height] of [['phone', 390, 700], ['desktop', 1280, 800]]) for (const colorScheme of ['light', 'dark']) {
      const p = await open({viewport: {width, height}, colorScheme});
      await p.evaluate(theme => { document.body.dataset.theme = theme; }, colorScheme);
      await p.screenshot({path: `${shots}/${size}-${colorScheme}-closed.png`});
      await p.evaluate(dialogHandler);
      await p.locator('#delete').focus();
      await p.keyboard.press('Enter');
      await p.keyboard.press('Tab');
      await p.screenshot({path: `${shots}/${size}-${colorScheme}-open.png`});
    }
    if (failed) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
