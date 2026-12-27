// One real report, a related task and a dispatcher who can change the roster
// after the technician has chosen an owner. No database or test-only shortcuts.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {run} = require('./harness.cjs');
const button = (p, name) => p.getByRole('button', {name, exact: true});
const field = (p, key) => p.locator(`[name="commission_follow_up[${key}]"]`);
const report = (p, key) => p.locator(`[name="commission_report[${key}]"]`);
const draft = 'Recheck <east> & west.\nClose the stair door.';
const task = 'Measure air pressure', reason = 'Check the pressure after closing time.';
const confirm = 'Confirm and save both';

async function submit(p, label, status, intent, keyboard = false) {
  const target = button(p, label);
  const [response] = await Promise.all([p.waitForResponse(r => r.request().method() === 'POST'),
    keyboard ? target.press('Enter') : target.click()]);
  assert.equal(response.status(), status, label);
  const data = new URLSearchParams(response.request().postData());
  assert(data.get('authenticity_token'));
  assert.equal(data.get('_method'), 'patch');
  if (intent) assert.deepEqual(data.getAll('intent'), [intent]);
  return {data, response};
}

run('commissions', async ({browser, url, audit, shot}) => {
  const {checkFocus} = await import('../../tools/focus.mjs');
  const desktop = {viewport: {width: 1280, height: 800}};
  const observer = await browser.newPage(desktop);
  const dispatch = await browser.newPage({...desktop, extraHTTPHeaders: {'X-West-Studio-Role': 'dispatcher'}});
  const phone = {viewport: {width: 390, height: 844}, hasTouch: true};
  const p = await browser.newPage(phone);
  const documents = [];
  const state = async (page, name, scripts = true) => {
    await audit(page, {scripts});
    await shot(page, name);
  };
  const unsaved = async () => {
    const response = await observer.goto(url);
    documents.push(await response.text());
    const text = await observer.locator('main').innerText();
    assert.match(text, /No follow-ups yet/);
    assert(!text.includes('Recheck'), 'the technician is editing a draft, not the saved report');
  };
  const step = async (number, title) => {
    await p.getByRole('heading', {name: `Step ${number} of 3 ${title}`}).waitFor();
    assert.equal(await p.getByRole('heading', {name: /Step \d of 3/}).count(), 1);
    assert.equal(await button(p, confirm).isVisible(), number === 3);
  };
  await unsaved();
  await state(observer, 'saved-before');
  await p.goto(url + '/?theme=dark');
  await p.getByRole('link', {name: 'Edit report'}).tap();
  await report(p, 'note').fill(draft);
  await report(p, 'revisit_date').fill('2027-02-04');
  await report(p, 'score').fill('9');
  for (const name of ['Print room', 'Courtyard', 'North stair']) await p.getByText(name, {exact: true}).tap();
  await state(p, 'draft');
  const {data: handoff} = await submit(p, 'Add follow-up', 303, 'handoff');
  assert.deepEqual(handoff.getAll('commission_report[area_codes][]').filter(Boolean), ['courtyard', 'stair']);
  await step(1, 'Task');
  const first = await p.reload();
  documents.push(await first.text());
  await step(1, 'Task');
  assert.equal(await p.locator('body').getAttribute('data-theme'), 'dark');
  await unsaved();
  // Cancel an incomplete task, not the originating report.
  await field(p, 'title').fill('Do not keep this');
  await submit(p, 'Cancel follow-up', 303, 'cancel');
  await report(p, 'note').waitFor();
  assert.equal(await report(p, 'note').inputValue(), draft);
  assert.equal(await report(p, 'score').inputValue(), '9');
  assert.equal(await report(p, 'revisit_date').inputValue(), '2027-02-04');
  await state(p, 'cancelled');
  const {data: again} = await submit(p, 'Add follow-up', 303, 'handoff');
  assert.deepEqual(again.getAll('commission_report[area_codes][]'), handoff.getAll('commission_report[area_codes][]'));
  await step(1, 'Task');
  // A direct visit makes both rejected saves eligible for a real Turbo page morph.
  await p.reload();
  await step(1, 'Task');
  await p.evaluate(() => {
    window.rejections = 0;
    document.addEventListener('turbo:morph', () => window.rejections++);
  });
  assert.equal(await field(p, 'title').inputValue(), '');
  await button(p, 'Next').tap();
  await step(1, 'Task');
  await field(p, 'title').fill(task);
  await field(p, 'why').fill(reason);
  await field(p, 'title').press('Enter');
  await step(2, 'Schedule');
  await field(p, 'due_on').fill('2027-02-05');
  assert(!await field(p, 'access_note').isVisible());
  await p.getByText('Urgent', {exact: true}).tap();
  await button(p, 'Next').tap();
  await step(2, 'Schedule');
  await field(p, 'access_note').fill('Use the north stair.');
  await state(p, 'urgent');
  await button(p, 'Next').tap();
  await step(3, 'Assignment');
  const owner = field(p, 'owner_id');
  await owner.selectOption({label: 'Noor Haddad'});
  await button(p, 'Back').click();
  await step(2, 'Schedule');
  assert.equal(await field(p, 'access_note').inputValue(), 'Use the north stair.');
  await button(p, 'Next').click();
  await step(3, 'Assignment');
  const stale = await owner.inputValue();
  assert(stale);
  await dispatch.goto(url + '/dispatch');
  await submit(dispatch, 'Remove Noor Haddad', 303);
  await button(dispatch, 'Remove Noor Haddad').waitFor({state: 'detached'});
  await state(dispatch, 'roster');
  for (const keyboard of [false, true]) {
    const {response, data} = await submit(p, confirm, 422, 'confirm', keyboard);
    documents.push(await response.text());
    assert.equal(data.get('commission_follow_up[owner_id]'), stale);
    const summary = p.locator('[role=alert]:focus');
    await summary.waitFor();
    assert.equal(await p.evaluate(() => window.rejections), keyboard ? 2 : 1);
    assert.match(await summary.innerText(), /Owner is no longer available/);
    assert((await checkFocus(summary)).ok, 'the focused error is on screen');
    await step(3, 'Assignment');
    assert.equal(await owner.inputValue(), stale);
    assert.match(await owner.locator('option:checked').innerText(), /Unavailable/);
    await state(p, keyboard ? 'repeat-422' : 'removed-owner');
    await summary.getByRole('link').click();
    await p.locator('select:focus').waitFor();
    assert((await checkFocus(owner)).ok);
  }
  await unsaved();
  await owner.selectOption({label: 'Priya Raman'});
  const {data: saved} = await submit(p, confirm, 303, 'confirm');
  for (const [k,v] of Object.entries({title: task, why: reason, priority: 'urgent', due_on: '2027-02-05', access_note: 'Use the north stair.'})) {
    assert.equal(saved.get(`commission_follow_up[${k}]`), v);
  }
  await p.getByText(task, {exact: true}).waitFor();
  await state(p, 'confirmed');
  documents.push(await (await observer.goto(url)).text());
  const result = await observer.locator('main').textContent();
  for (const value of ['Recheck <east> & west.', 'Close the stair door.', 'Courtyard', 'North stair', '9 / 10',
    '2027-02-04', task, reason, '2027-02-05', 'Priya Raman', 'Use the north stair.']) assert(result.includes(value), value);
  await state(observer, 'persisted');

  // Without JS this remains a single complete Rails form, including routine work without access notes.
  const plain = await browser.newPage({...phone, javaScriptEnabled: false});
  await plain.goto(url + '/visits/1/edit');
  await submit(plain, 'Add follow-up', 303, 'handoff');
  await field(plain, 'owner_id').waitFor();
  assert.equal(await button(plain, 'Next').count(), 0);
  await field(plain, 'title').fill('File the report');
  await field(plain, 'why').fill('Record the results.');
  await field(plain, 'due_on').fill('2027-02-06');
  await field(plain, 'owner_id').selectOption({label: 'Priya Raman'});
  await state(plain, 'no-script', false);
  await submit(plain, confirm, 303, 'confirm');
  await plain.getByText('File the report', {exact: true}).waitFor();
  await observer.goto(url);
  assert.equal(await observer.getByText('File the report', {exact: true}).count(), 1);
  await observer.getByRole('link', {name: 'Edit report'}).click();
  await report(observer, 'note').fill('Rechecked after closing.');
  await submit(observer, 'Save report', 303, 'save');
  await observer.getByText('Rechecked after closing.', {exact: true}).waitFor();
  await observer.reload();
  for (const title of [task, 'File the report', 'Rechecked after closing.']) {
    assert.equal(await observer.getByText(title, {exact: true}).count(), 1);
  }
  const issues = execFileSync('bundle', ['exec', 'ruby', '-r', './lib/bauplan_ui', '-e',
    'puts JSON.generate(JSON.parse(STDIN.read).flat_map { |html| BauplanUI.lint_html(html) })'], {input: JSON.stringify(documents)});
  assert.deepEqual(JSON.parse(issues), []);
});
