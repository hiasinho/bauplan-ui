const assert = require('node:assert/strict');
const {run} = require('./harness.cjs');

run('actions', async ({browser, url, shot, audit}) => {
  const open = async (options = {}, path = '/') => {
    const page = await browser.newPage({viewport: {width: 1100, height: 900}, ...options});
    page.errors = [];
    page.on('pageerror', error => page.errors.push(error.message));
    await page.goto(url + path);
    return page;
  };
  const log = async page => (await page.request.get(`${url}/log`)).json();
  const button = (page, name) => page.getByRole('button', {name, exact: true});

  // Run one activation and wait for the redirected page that reports it.
  const sends = async (page, activate, notice) => {
    const before = (await log(page)).length;
    await activate();
    await page.getByText(`${notice} · request ${before + 1}`).waitFor();
    const entries = await log(page);
    assert.equal(entries.length, before + 1, 'one activation sends one request');
    return entries.at(-1);
  };
  const verb = (entry, method, wire = 'POST') => {
    assert.equal(entry.method, method);
    assert.equal(entry.wire, wire);
    assert.equal(entry.token, method !== 'GET', `${method} CSRF token`);
    assert.equal(entry.params.authenticity_token, undefined);
  };

  async function structure(page) {
    assert.equal(await page.locator('form form').count(), 0, 'no nested forms');
    const forms = await page.locator('form[id$="-form"]').evaluateAll(list => list.map(form => [
      form.id, form.getAttribute('method'), form.getAttribute('action'),
      form.querySelector(':scope input[name=_method]')?.value || null,
      !!form.querySelector('input[name=authenticity_token]')
    ]));
    assert.deepEqual(forms, [
      ['search-form', 'get', '/', null, false],
      ['drawing-form', 'post', '/drawing', 'patch', true],
      ['status-form', 'post', '/status', 'put', true],
      ['comment-form', 'post', '/comments', null, true],
      ['delete-form', 'post', '/drawing', 'delete', true]
    ]);
  }

  async function verbs(page) {
    // Implicit submission takes the form's first submitter, not the destructive button before it.
    await page.locator('#title').fill('Stair core & <landing>');
    await page.locator('#notify').check();
    let sent = await sends(page, () => page.locator('#title').press('Enter'), 'Drawing issued');
    verb(sent, 'PATCH');
    assert.equal(sent.action, 'update');
    assert.equal(sent.params.intent, 'issue');
    assert.deepEqual(sent.params.drawing, {title: 'Stair core & <landing>', note: await page.locator('#note').inputValue(), notify: '1'});

    // A required empty title blocks Issue natively; formnovalidate lets the draft through.
    const before = (await log(page)).length;
    await page.locator('#title').fill('');
    await button(page, 'Issue drawing').click();
    assert.equal(await page.locator('#title').evaluate(el => el.validity.valueMissing), true);
    assert.equal((await log(page)).length, before, 'invalid form is not sent');
    sent = await sends(page, () => button(page, 'Save draft').click(), 'Draft saved');
    verb(sent, 'PATCH');
    assert.equal(sent.params.intent, 'draft');
    assert.equal(sent.params.drawing.title, '');

    // formaction sends the same PATCH form elsewhere, so its CSRF token must be valid there too.
    await page.locator('#title').fill('Stair core');
    const redirect = page.waitForResponse(r => new URL(r.url()).pathname === '/preview');
    sent = await sends(page, () => button(page, 'Preview').click(), 'Preview of Stair core');
    assert.equal((await redirect).status(), 303);
    verb(sent, 'PATCH');
    assert.equal(sent.action, 'preview');
    assert.equal(sent.params.drawing.title, 'Stair core');

    await page.locator('#status').selectOption('review');
    sent = await sends(page, () => button(page, 'Set status').click(), 'Status set');
    verb(sent, 'PUT');
    assert.deepEqual(sent.params, {status: 'review'});
    assert.equal(await page.locator('#status').inputValue(), 'review');

    await page.locator('#comment').fill('Widen the landing');
    sent = await sends(page, () => page.locator('#comment').press('Enter'), 'Comment added: Widen the landing');
    verb(sent, 'POST');
    assert.deepEqual(sent.params, {comment: 'Widen the landing'});
  }

  async function search(page) {
    const before = (await log(page)).length;
    await page.locator('#q').fill('landing & rail');
    await page.locator('#q').press('Enter');
    await page.waitForURL(/\?q=/);
    await page.locator('#q').waitFor();
    const query = new URL(page.url()).searchParams;
    assert.deepEqual([...query], [['q', 'landing & rail']], 'GET forms add no token or method field');
    const entries = await log(page);
    assert.equal(entries.length, before + 1);
    verb(entries.at(-1), 'GET', 'GET');
  }

  // Server rejection of an unbound form keeps what was typed and says why.
  async function rejected(page) {
    await page.locator('#title').fill('ab');
    const response = page.waitForResponse(r => new URL(r.url()).pathname === '/drawing');
    await button(page, 'Issue drawing').click();
    assert.equal((await response).status(), 422);
    await page.getByRole('heading', {name: 'The drawing was not issued'}).waitFor();
    assert.equal(await page.locator('#title').inputValue(), 'ab');
    assert.equal(await page.locator('#title').getAttribute('aria-invalid'), 'true');
  }

  const desktop = await open();
  await structure(desktop);
  await audit(desktop);
  await shot(desktop, 'desktop');

  const count = (await log(desktop)).length;
  for (const headers of [{}, {'X-CSRF-Token': 'forged'}]) {
    const forged = await desktop.request.post(`${url}/comments`, {form: {comment: 'forged'}, headers});
    assert.equal(forged.status(), 422, 'Rails CSRF protection is on');
  }
  assert.equal((await log(desktop)).length, count);

  await desktop.locator('#title').focus();
  await desktop.keyboard.press('Tab');
  await desktop.keyboard.press('Tab');
  await desktop.keyboard.press('Tab');
  assert.equal(await desktop.evaluate(() => document.activeElement.id), 'discard');
  await shot(desktop, 'keyboard-focus');

  await verbs(desktop);

  // The menu sits in an invalid editor. Rails should receive only the sibling form's
  // status, CSRF token and method override, not the editor's fields or submit intent.
  await desktop.locator('#title').fill('');
  await desktop.locator('#status').selectOption('draft');
  await button(desktop, 'More actions').click();
  await shot(desktop, 'status-menu');
  const status = await sends(desktop, () => desktop.getByRole('menuitem', {name: 'Apply selected status'}).click(), 'Status set');
  verb(status, 'PUT');
  assert.deepEqual(status.params, {status: 'draft'});
  assert.equal(await desktop.locator('#status').inputValue(), 'draft');
  await search(desktop);

  // Turbo asks before the sibling delete form; refusing sends nothing.
  for (const [name, question, notice] of [
    ['Delete drawing', 'Delete this drawing?', 'Drawing deleted'],
    ['Remove note', 'Remove the note?', 'Note removed']
  ]) {
    const before = (await log(desktop)).length;
    const refused = desktop.waitForEvent('dialog');
    const click = button(desktop, name).click();
    const dialog = await refused;
    assert.equal(dialog.message(), question);
    await dialog.dismiss();
    await click;
    await desktop.waitForTimeout(300);
    assert.equal((await log(desktop)).length, before, `${name} refused`);
    desktop.once('dialog', d => d.accept());
    const sent = await sends(desktop, () => button(desktop, name).click(), notice);
    verb(sent, 'DELETE');
    assert.deepEqual(sent.params, {});
  }

  await rejected(desktop);
  await audit(desktop);
  await shot(desktop, 'rejected');

  const {errors, standalone} = await (await desktop.request.get(`${url}/rejections`)).json();
  for (const [name, message] of Object.entries(errors)) assert.ok(message, `${name} must be rejected`);
  assert.match(standalone, /^<form\b/);
  assert.ok(!standalone.includes('authenticity_token'), 'standalone output is illustrative: no token');
  assert.deepEqual(desktop.errors, []);
  await desktop.close();

  const phone = await open({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true}, '/?theme=dark');
  await audit(phone);
  await shot(phone, 'phone');
  await rejected(phone);
  assert.equal(await phone.locator('body').getAttribute('data-theme'), 'dark');
  await audit(phone);
  await shot(phone, 'phone-rejected');
  assert.deepEqual(phone.errors, []);
  await phone.close();

  // Without scripts the same controls submit natively. Confirmation is script-only, and the
  // bound mutation button is inert, so destructive work that must function is its own form.
  const plain = await open({javaScriptEnabled: false});
  await structure(plain);
  await verbs(plain);
  await search(plain);
  const before = (await log(plain)).length;
  await button(plain, 'Remove note').click();
  await plain.waitForTimeout(300);
  assert.equal((await log(plain)).length, before);
  verb(await sends(plain, () => button(plain, 'Delete drawing').click(), 'Drawing deleted'), 'DELETE');
  await rejected(plain);
  await shot(plain, 'no-js-rejected');
  await plain.close();
});
