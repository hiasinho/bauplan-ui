// Exercise the real Rails layout, two independent editors and the same reviewer in a routed sheet.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {run} = require('./harness.cjs');

// Check the response before the browser can repair the markup or extract a frame.
function lint(html) {
  const result = execFileSync('bundle', ['exec', 'ruby', '-r', './lib/bauplan_ui', '-e',
    'puts JSON.generate(BauplanUI.lint_html(STDIN.read))'], {input: html});
  assert.deepEqual(JSON.parse(result), []);
}

async function submit(page, label, status, scope) {
  const response = page.waitForResponse(r => r.request().method() === 'POST');
  await page.getByRole('button', {name: label, exact: true}).click();
  const res = await response;
  assert.equal(res.status(), status, res.url());
  const data = decodeURIComponent(res.request().postData());
  assert(data.includes('authenticity_token='));
  assert(data.includes(`${scope}[name]`));
  assert(!data.includes(scope === 'reviewer' ? 'studio[' : 'reviewer['));
  if (status === 422) {
    lint(await res.text());
    await page.getByRole('alert').first().waitFor();
  }
}

run('review', async ({browser, url, audit, shot}) => {
  const page = await browser.newPage({viewport: {width: 1380, height: 920}});
  const link = name => page.getByRole('link', {name});
  const name = page.getByLabel('Reviewer name');
  const weekly = page.getByLabel('Weekly summary');
  const edit = link('Edit reviewer');
  const detail = page.locator('#drawing');
  lint(await (await page.goto(url)).text());
  await audit(page);
  await shot(page, 'queue');
  await link(/^Changes requested$/).click();
  await page.getByText(/2 drawings/).waitFor();
  await link(/^A-502/).click();
  await page.waitForURL(/selected=5.*#drawing$/);
  await detail.getByText(/Entrance canopy/).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('status'), 'changes');
  const address = page.url();
  await page.evaluate(() => { window.originalDocument = true; });
  const frame = page.waitForRequest(r => r.headers()['turbo-frame'] === 'reviewer_editor');
  await edit.press('Enter');
  assert.equal(new URL((await frame).url()).pathname, '/reviews/5/reviewer');
  await page.locator('dialog:modal').waitFor();
  assert.equal(await name.inputValue(), 'Noor Haddad');
  await weekly.check();
  await name.fill('');
  await submit(page, 'Save reviewer', 422, 'reviewer');
  await page.locator('dialog:modal [role=alert]').waitFor();
  assert(await weekly.isChecked());
  await audit(page);
  await shot(page, 'sheet-invalid');
  await page.keyboard.press('Escape');
  await page.locator('#edit-reviewer:focus').waitFor();
  await edit.press('Enter');
  await page.locator('dialog:modal').waitFor();
  await page.getByLabel('Daily summary').waitFor();
  assert(await page.getByLabel('Daily summary').isChecked());
  await weekly.check();
  await name.fill('June Taylor');
  await submit(page, 'Save reviewer', 303, 'reviewer');
  await detail.getByText('June Taylor').waitFor();
  await page.locator('#edit-reviewer:focus').waitFor();
  assert(await page.evaluate(() => window.originalDocument));
  assert.equal(page.url(), address);
  await page.reload();
  await detail.getByText('Weekly summary').waitFor();
  await link('Settings').first().click();
  await name.waitFor();
  assert.equal(await page.locator('main form').count(), 2);
  const email = page.getByLabel('Studio email');
  await name.fill('Una Lee');
  await email.fill('not-an-email');
  await submit(page, 'Save studio', 422, 'studio');
  assert.equal(await name.inputValue(), 'Una Lee', 'invalid studio must not replace reviewer draft');
  assert.equal(await email.inputValue(), 'not-an-email');
  await shot(page, 'studio-invalid');
  await email.fill('plans@example.org');
  await submit(page, 'Save studio', 303, 'studio');
  await page.getByText('Studio saved').waitFor();
  assert.equal(await name.inputValue(), 'Una Lee', 'studio redirect must not replace reviewer draft');
  await name.fill('');
  await page.getByLabel('Email updates').uncheck();
  await submit(page, 'Save reviewer', 422, 'reviewer');
  await page.locator('#reviewer_settings [role=alert]').waitFor();
  assert(!await weekly.isEnabled());
  await name.fill('Una Lee');
  await submit(page, 'Save reviewer', 303, 'reviewer');
  await page.getByText('Reviewer saved').waitFor();
  lint(await (await page.reload()).text());
  assert.equal(await name.inputValue(), 'Una Lee');
  assert.equal(await email.inputValue(), 'plans@example.org');
  assert(!await page.getByLabel('Email updates').isChecked());
  await audit(page);
  await page.close();

  for (const javaScriptEnabled of [true, false]) {
    const phone = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true, javaScriptEnabled});
    const query = '?status=changes&selected=5&theme=dark';
    await phone.goto(url + '/reviews/5/reviewer' + query);
    const reviewer = phone.getByLabel('Reviewer name');
    const newName = javaScriptEnabled ? 'Amelia Tan' : 'Tom Hale';
    assert.equal(await phone.locator('dialog').count(), 0, 'direct visits need an ordinary edit page');
    await reviewer.fill('');
    await submit(phone, 'Save reviewer', 422, 'reviewer');
    await audit(phone, {scripts: javaScriptEnabled});
    await shot(phone, javaScriptEnabled ? 'direct-error' : 'nojs-error');
    await reviewer.fill(newName);
    await submit(phone, 'Save reviewer', 303, 'reviewer');
    await phone.locator('#drawing').getByText(newName).waitFor();
    assert.equal(new URL(phone.url()).pathname, '/');
    assert.equal(new URL(phone.url()).searchParams.get('status'), 'changes');
    await phone.getByRole('link', {name: 'Back to drawings'}).tap();
    await phone.waitForURL(/#drawings$/);
    await phone.getByRole('link', {name: /^A-502/}).tap();
    await phone.waitForURL(/#drawing$/);
    await phone.locator('html:not([aria-busy])').waitFor();
    const box = await phone.locator('#drawing').boundingBox();
    assert(box.y < phone.viewportSize().height && box.y + box.height > 0, 'selected detail in view');
    await audit(phone, {scripts: javaScriptEnabled});
    await shot(phone, javaScriptEnabled ? 'phone' : 'nojs');
    await phone.close();
  }
  // Archive the two remaining drawings under this filter, with and without Turbo.
  for (const [js, id, number] of [[true, 5, 'A-502'], [false, 2, 'A-203']]) {
    const queue = await browser.newPage({viewport: js ? {width: 1024, height: 768} : {width: 390, height: 844},
      javaScriptEnabled: js});
    const context = url + '/?status=changes&selected=' + id + '&theme=dark';
    await queue.goto(context);
    const action = queue.getByRole('link', {name: 'Archive drawing ' + number});
    await action.press('Enter');
    const cancel = queue.getByRole(js ? 'button' : 'link', {name: 'Cancel'});
    await cancel.waitFor();
    assert.equal(await queue.locator('dialog:modal').count(), js ? 1 : 0);
    await audit(queue, {scripts: js});
    await shot(queue, js ? 'archive' : 'archive-page');
    if (js) {
      await queue.keyboard.press('Escape');
      await queue.locator('#archive-drawing:focus').waitFor();
    } else await cancel.click();
    await action.click();
    // Another session may be looking at the same confirmation or a stale list.
    const peer = js ? await browser.newPage() : null;
    if (peer) {
      await peer.goto(context);
      await peer.locator('#archive-drawing').click();
      await peer.locator('dialog:modal').waitFor();
    }
    const archived = queue.waitForResponse(r => r.request().method() === 'POST');
    await queue.getByRole('button', {name: 'Archive drawing ' + number}).click();
    assert.equal((await archived).status(), 303);
    await queue.getByText('Archived ' + number, {exact: true}).first().waitFor();
    assert.equal(new URL(queue.url()).searchParams.get('status'), 'changes');
    if (js) {
      await queue.locator('#archive-feedback:focus').waitFor();
      const rejected = peer.waitForResponse(r => r.request().method() === 'POST');
      await peer.getByRole('button', {name: 'Archive drawing ' + number}).click();
      assert.equal((await rejected).status(), 404);
      await peer.locator('#archive-feedback:focus').waitFor();
      assert.equal(await peer.locator('#archive-drawing').getAttribute('aria-label'), 'Archive drawing A-203');
      await peer.close();
    } else {
      await queue.getByText('No drawings with this status').waitFor();
      await shot(queue, 'empty');
    }
    await queue.goto(context);
    await queue.getByText('That drawing is no longer in this queue.').waitFor();
    assert.equal(await action.count(), 0);
    await queue.close();
  }
});
