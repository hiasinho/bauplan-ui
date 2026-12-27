// An explicit review should not write. Resolving should advance through today's queue,
// not the IDs that happened to be visible before a colleague finished a job.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {run} = require('./harness.cjs');
const role = (p, type, name) => p.getByRole(type, {name, exact: true});
const note = p => role(p, 'textbox', 'Note');
const open = (p, title) => role(p, 'link', title).click();
const handrail = 'Loose handrail bracket', door = 'Water below the courtyard door';
const store = 'Store door does not latch', paint = 'Paint on the courtyard paving';
const draft = 'Replaced <catch> & hinges.\nChecked twice.';

async function submit(p, label, status) {
  const [res] = await Promise.all([p.waitForResponse(r => r.request().method() === 'POST'),
    role(p, 'button', label).click()]);
  assert.equal(res.status(), status, label);
  const data = new URLSearchParams(res.request().postData());
  assert.equal(data.get('_method'), 'patch');
  assert(data.get('authenticity_token'));
  return data;
}

run('issues', async ({browser, url, audit, shot}) => {
  const {checkFocus} = await import('../../tools/focus.mjs');
  const p = await browser.newPage({viewport: {width: 1280, height: 800}});
  const peer = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true});
  const phone = url + '/?theme=dark';
  const state = async (page, name) => {
    await audit(page);
    await shot(page, name);
  };
  const response = await p.goto(url);
  const lint = execFileSync('bundle', ['exec', 'ruby', '-r', './lib/bauplan_ui', '-e',
    'puts JSON.generate(BauplanUI.lint_html(STDIN.read))'], {input: await response.text()});
  assert.deepEqual(JSON.parse(lint), []);
  const find = p.getByRole('searchbox');
  await find.waitFor();
  await state(p, 'queue');
  assert(await p.locator('table').evaluate(t => t.scrollWidth <= t.parentElement.clientWidth + 1), 'show priority without scrolling on desktop');
  const titles = () => p.getByRole('table').getByRole('link').allTextContents();
  for (const [q, expected] of [['urgent', []], ['threshold', []], ['PRiYa@', [handrail, 'Cracked rooflight pane', paint]],
    ['noor', [door]], ['paint', [paint]]]) {
    await find.fill(q);
    assert.deepEqual(await titles(), expected, q);
  }
  await find.fill('priya');
  await p.getByLabel('Filter by Priority').selectOption({label: 'Routine'});
  assert.deepEqual(await titles(), [paint]);
  await role(p, 'button', 'Reset').click();
  assert.equal((await titles()).length, 6);
  await peer.goto(phone);
  await peer.getByRole('searchbox').waitFor();
  await state(peer, 'phone');

  await open(peer, store);
  await note(peer).fill('');
  await peer.getByText('Urgent', {exact: true}).click();
  await submit(peer, 'Review changes', 422);
  const summary = peer.getByRole('alert');
  await summary.and(peer.locator(':focus')).waitFor();
  assert((await checkFocus(summary)).ok);
  assert.equal(await summary.getByRole('link').count(), 2);
  assert.match(await summary.innerText(), /Areas must include at least one area/);
  await state(peer, 'invalid');
  await note(peer).fill(draft);
  for (const label of ['Print room', 'North stair']) await peer.getByText(label, {exact: true}).click();
  await submit(peer, 'Review changes', 200);
  assert.equal(await role(peer, 'textbox', 'Proposed resolution note').inputValue(), draft);
  await state(peer, 'review');
  await open(p, store);
  assert.notEqual(await note(p).inputValue(), draft, 'review did not persist');
  assert.equal(await p.getByRole('checkbox', {checked: true}).count(), 0);
  await submit(peer, 'Back to editing', 200);
  assert.equal(await note(peer).inputValue(), draft);
  assert(await role(peer, 'radio', 'Urgent').isChecked());
  for (const name of ['Print room', 'North stair']) assert(await role(peer, 'checkbox', name).isChecked());
  await submit(peer, 'Review changes', 200);
  const saved = await submit(peer, 'Confirm resolution', 303);
  assert.deepEqual(saved.getAll('issue[area_ids][]').sort(), ['1', '3']);
  await role(peer, 'heading', paint).waitFor();
  await peer.getByText('Resolved: ' + store, {exact: true}).waitFor();
  await state(peer, 'next');

  await note(p).fill('A later draft');
  await p.getByText('Courtyard', {exact: true}).click();
  await submit(p, 'Resolve issue', 409);
  assert.equal(await role(p, 'textbox', 'Your unsaved changes note').inputValue(), 'A later draft');
  assert.equal(await role(p, 'textbox', 'Saved resolution note').inputValue(), draft);
  await state(p, 'conflict');
  await open(p, 'Open next issue');
  await role(p, 'heading', paint).waitFor();

  // A second session removes the next row while our decision is pending.
  await p.goto(url);
  await open(p, door);
  await submit(p, 'Review changes', 200);
  await peer.goto(phone);
  await open(peer, handrail);
  await submit(peer, 'Resolve issue', 303);
  await submit(p, 'Confirm resolution', 303);
  const next = p.getByRole('heading', {name: /^Temporary hoarding/});
  await next.waitFor();
  const success = p.locator(':focus').filter({hasText: 'Resolved: ' + door});
  await success.waitFor();
  assert((await checkFocus(success)).ok);
  await p.goto(url);
  assert.deepEqual((await titles()).map(t => t.split(' ')[0]), ['Temporary', 'Cracked', 'Paint']);

  const plain = await browser.newPage({javaScriptEnabled: false, viewport: {width: 360, height: 760}});
  await plain.goto(url);
  await plain.getByRole('link', {name: /^Temporary hoarding/}).click();
  await submit(plain, 'Review changes', 200);
  await submit(plain, 'Back to editing', 200);
  await submit(plain, 'Resolve issue', 303);
  await role(plain, 'heading', 'Cracked rooflight pane').waitFor();
  await submit(plain, 'Resolve issue', 303);
  await role(plain, 'heading', paint).waitFor();
  await submit(plain, 'Resolve issue', 303);
  await open(plain, 'Check for new issues');
  await plain.getByText('No open issues').waitFor();
  await audit(plain, {scripts: false});
  await shot(plain, 'empty-no-js');
});
