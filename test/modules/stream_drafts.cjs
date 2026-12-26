// Real Rails stream tags, Turbo's own renderer and a fresh local editor per case.
// Run directly with node test/modules/stream_drafts.cjs; no build or Cable needed.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const path = require('node:path');
const { chromium, firefox, webkit } = require('playwright-core');

async function check(page, url) {
  const messages = await (await page.request.get(url + '/messages')).json();
  const card = page.locator('#card_1');
  const title = card.getByLabel('Title', { exact: true });
  const start = async () => {
    assert.equal((await page.goto(url)).status(), 200);
    assert.equal(await card.locator('form').getAttribute('data-preserve-draft'), 'true');
  };
  const edit = async () => {
    await title.fill('Local draft');
    await title.evaluate(el => {
      window.editor = el.form;
      el.setSelectionRange(2, 6, 'backward');
    });
  };
  const send = async name => {
    // Capture the actual tag Turbo receives. Wait for its own render promise,
    // not a timeout or a change to the field we expect to be protected.
    const attrs = await page.evaluate(async html => {
      Turbo.renderStreamMessage(html);
      const stream = document.querySelector('turbo-stream');
      const attributes = Object.fromEntries([...stream.attributes].map(a => [a.name, a.value]));
      await stream.render();
      return attributes;
    }, messages[name]);
    if (name === 'replace' || name === 'update') {
      assert.deepEqual(attrs, { action: name, target: 'card_1', method: 'morph', 'data-preserve-draft': 'true' });
    }
    if (name === 'ordinary') assert.equal(attrs['data-preserve-draft'], undefined);
    if (name === 'opt_out') assert.equal(attrs['data-preserve-draft'], 'false');
  };
  const expectCard = async (label, value = 'Remote', lock = '2') => {
    assert.deepEqual(await card.evaluate(el => [el.querySelector('h2').textContent,
      el.querySelector('#card_title').value, el.querySelector('#card_lock_version').value,
      el.querySelector('p').textContent]), ['Remote', value, lock, 'Revision 2'], label);
  };
  const save = async status => {
    await page.evaluate(() => document.addEventListener('turbo:submit-end', () => { window.done = true; }, { once: true }));
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Save' }).click()
    ]);
    assert.equal(response.status(), status);
    await page.waitForFunction(() => window.done);
    return response;
  };

  for (const action of ['replace', 'update']) {
    await start();
    await send(action);
    await expectCard(`${action}: clean editor`);

    await start();
    await edit();
    await send(action);
    await expectCard(`${action}: dirty editor`, 'Local draft', '1');
    assert.deepEqual(await title.evaluate(el => [el.form === window.editor, el === document.activeElement,
      el.selectionStart, el.selectionEnd, el.selectionDirection]), [true, true, 2, 6, 'backward'], `${action}: selection`);
    await send('ordinary');
    await expectCard(`${action}: no protection leaks into the next unmarked morph`);
  }

  for (const name of ['plain', 'opt_out', 'unmarked', 'anonymous', 'no_action', 'other_id', 'other_action',
    'ambiguous', 'multiple', 'invalid']) {
    await start();
    if (name === 'anonymous') await card.locator('form').evaluate(el => el.removeAttribute('id'));
    if (name === 'no_action') await card.locator('form').evaluate(el => el.removeAttribute('action'));
    if (name === 'multiple') await page.evaluate(() => { document.body.append(document.createElement('article')); });
    await edit();
    await send(name);
    await expectCard(name);
    if (name === 'multiple') assert.deepEqual(await page.locator('article h2').allTextContents(), ['Remote', 'Remote']);
    if (name === 'invalid') assert.equal(await title.getAttribute('aria-invalid'), 'true');
  }

  await start();
  await edit();
  await card.locator('form').evaluate(el => el.removeAttribute('data-preserve-draft'));
  await send('replace');
  await expectCard('unmarked local form');

  await start();
  await edit();
  await send('editor');
  assert.equal(await title.inputValue(), 'Local draft', 'the form itself can be the replace target');
  const saved = await save(204);
  const fields = new URLSearchParams(saved.request().postData());
  assert.equal(fields.get('card[title]'), 'Local draft');
  assert.equal(fields.get('card[lock_version]'), '1');
  await send('update');
  await expectCard('saved editor');

  await start();
  await title.fill(' X ');
  await send('update');
  const rejected = await save(422);
  assert.match(rejected.headers()['content-type'], /^text\/vnd\.turbo-stream\.html/);
  assert.doesNotMatch(await rejected.text(), /<turbo-stream[^>]*data-preserve-draft/);
  await card.locator('#card_title[aria-invalid=true]').waitFor();
  assert.equal(await title.inputValue(), 'X', 'Rails normalized the rejected value');
  await send('replace');
  await expectCard('the rejected edit survives a later broadcast', 'X', '1');

  // A stale request must not settle a newer edit, even if a validator
  // serializes it independently or Turbo reuses the form on a rejection.
  for (const pause of ['confirm', 'fetch']) {
    await start();
    await title.fill('Old title');
    await title.evaluate((el, pause) => {
      const form = el.form;
      if (pause === 'confirm') {
        form.dataset.turboConfirm = 'Save?';
        Turbo.config.forms.confirm = () => new Promise(resolve => { window.resume = () => resolve(true); });
      } else {
        form.addEventListener('turbo:before-fetch-request', e => {
          e.preventDefault();
          window.resume = e.detail.resume;
        }, { once: true });
      }
      form.addEventListener('turbo:submit-end', () => { window.done = true; }, { once: true });
      form.requestSubmit();
    }, pause);
    await page.waitForFunction(() => !!window.resume);
    const draft = pause === 'confirm' ? 'Unsent' : 'Rejected';
    if (pause === 'confirm') {
      await title.fill(draft);
      await title.evaluate(el => {
        new FormData(el.form).get('card[title]');
        // A second, locally vetoed save doesn't make the older request current.
        el.form.addEventListener('submit', event => event.preventDefault(), { once: true });
        el.form.requestSubmit();
      });
    } else {
      await send('rejected');
      await card.locator('[aria-invalid=true]').waitFor();
    }
    const post = page.waitForResponse(r => r.request().method() === 'POST');
    await page.evaluate(() => window.resume());
    const response = await post;
    assert.equal(response.status(), 204);
    assert.equal(new URLSearchParams(response.request().postData()).get('card[title]'), 'Old title');
    await page.waitForFunction(() => window.done);
    await send('replace');
    assert.equal(await title.inputValue(), draft);
  }

  for (const encoding of ['application/x-www-form-urlencoded', 'multipart/form-data']) {
    await start();
    await title.fill('Confirmed');
    await title.evaluate((el, encoding) => {
      el.form.enctype = encoding;
      el.form.dataset.turboConfirm = 'Save?';
      Turbo.config.forms.confirm = async () => true;
    }, encoding);
    await save(204);
    await send('replace');
    await expectCard('a confirmed save settles its own edit: ' + encoding);
  }

  for (const event of ['input', 'change']) {
    await start();
    await title.evaluate((el, event) => {
      el.addEventListener(event, () => el.form.requestSubmit(), { once: true });
      el.form.addEventListener('turbo:submit-end', () => { window.done = true; }, { once: true });
    }, event);
    await title.fill('Autosaved');
    if (event === 'change') await title.blur();
    await page.waitForFunction(() => window.done);
    await title.blur();
    await send('replace');
    await expectCard('synchronous autosave on ' + event);
  }

  for (const kind of ['checkbox', 'radio', 'select', 'multiple']) {
    await start();
    await title.evaluate((el, kind) => {
      const field = document.createElement(['select', 'multiple'].includes(kind) ? 'select' : 'input');
      field.name = field.id = 'choice';
      if (field instanceof HTMLSelectElement) {
        field.multiple = kind === 'multiple';
        field.add(new Option('A', 'a', true, true));
        field.add(new Option('B', 'b'));
      } else field.type = kind;
      el.form.append(field);
      field.addEventListener('input', () => el.form.requestSubmit(), { once: true });
      el.form.addEventListener('turbo:submit-end', e => { window.done = e.detail.success; }, { once: true });
    }, kind);
    const choice = page.locator('#choice');
    if (kind === 'select' || kind === 'multiple') await choice.selectOption(kind === 'multiple' ? ['a', 'b'] : 'b');
    else await choice.check();
    await page.waitForFunction(() => window.done);
    await send('replace');
    await expectCard(kind + ': change after input does not re-dirty a saved choice');
  }

  // A later change with no input is not a duplicate if the selection
  // changed, even when the first selected option is still the same.
  await start();
  await title.evaluate(el => {
    const field = document.createElement('select');
    field.multiple = true;
    field.name = 'zones[]';
    field.add(new Option('A', 'a', true, true));
    field.add(new Option('B', 'b'));
    el.form.append(field);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await save(204);
  await card.locator('select').evaluate(field => {
    field.options[1].selected = true;
    field.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await send('replace');
  await expectCard('later change retains a second selection', 'Original', '1');

  await start();
  await title.evaluate(el => {
    el.form.reset();
    el.value = 'After reset';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await send('replace');
  assert.equal(await title.inputValue(), 'After reset');

  for (const name of ['read_only', 'remove']) {
    await start();
    await edit();
    await send(name);
    assert.equal(await page.locator('form').count(), 0, name);
    assert.equal(await card.count(), name === 'remove' ? 0 : 1, name);
  }
}

(async () => {
  const server = spawn('bundle', ['exec', 'ruby', 'test/rails/stream_drafts.rb'], {
    cwd: path.resolve(__dirname, '../..'), stdio: ['pipe', 'pipe', 'inherit']
  });
  const closed = once(server, 'close');
  let browser;
  try {
    const [line] = await Promise.race([once(server.stdout, 'data'), closed]);
    assert(Buffer.isBuffer(line), 'Rails exited before announcing its URL');
    const url = line.toString().trim();
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
    const engine = process.env.READINESS_ENGINE || 'chromium';
    browser = await ({ chromium, firefox, webkit })[engine].launch(engine === 'chromium'
      ? { executablePath: process.env.CHROME || '/usr/bin/google-chrome' } : {});
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await check(page, url);
    assert.deepEqual(errors, []);
    console.log('Rails Turbo stream drafts passed', engine);
  } finally {
    server.stdin.end();
    await browser?.close();
    await closed;
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
