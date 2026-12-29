// Exercise a real Rails workbench. Use links, keyboard and native submissions,
// not application methods or state injected into the components.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {run} = require('./harness.cjs');
const reviewer = 'X-West-Studio-Reviewer';
const lead = {[reviewer]: 'noor@fernhill.example'};
const button = (page, name) => page.getByRole('button', {name});
const queue = page => page.getByRole('navigation', {name: 'Revision status'});
const field = page => page.getByRole('textbox', {name: 'Comment'});
const accept = page => button(page, 'Accept revision');

async function submit(page, target, status) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST'), target.press('Enter')
  ]);
  assert.equal(response.status(), status);
  const data = new URLSearchParams(response.request().postData());
  assert(data.get('authenticity_token'));
  return data;
}

run('workbench', async ({browser, url, audit, shot}) => {
  const {checkFocus} = await import('../../tools/focus.mjs');
  const page = await browser.newPage({viewport: {width: 1380, height: 900}, extraHTTPHeaders: lead});
  const docs = [];
  const open = async (p, path) => {
    const response = await p.goto(url + '/workbench' + path);
    assert.equal(response.status(), 200);
    docs.push(await response.text());
  };
  await open(page, '?state=open');
  await audit(page);
  const state = queue(page).locator('[aria-current=page]');
  assert.match(await state.innerText(), /Open\s*4/);
  await queue(page).getByRole('link', {name: /Accepted/}).press('Enter');
  await page.waitForURL(/state=accepted/);
  await page.reload();
  assert.match(await state.innerText(), /Accepted\s*2/);
  await page.goBack();
  await page.waitForURL(/state=open/);
  await page.getByRole('main').getByRole('link', {name: /A-201/}).click();
  await field(page).waitFor();
  await audit(page);
  await shot(page, 'review');

  const launcher = button(page, /Quick links/);
  await launcher.press('Enter');
  const links = page.getByRole('region', {name: 'Quick links'});
  await links.waitFor();
  assert.match(await links.locator('[aria-current=page]').innerText(), /A-201/);
  await page.keyboard.press('Tab');
  await shot(page, 'links');
  await page.keyboard.press('Escape');
  await links.waitFor({state: 'hidden'});
  assert(await launcher.evaluate(el => el === document.activeElement));
  const handle = page.locator('summary').filter({hasText: 'Discussion'});
  await field(page).fill('Fine');
  await handle.press('Space');
  await field(page).waitFor({state: 'hidden'});
  await handle.press('Space');
  assert.equal(await field(page).inputValue(), 'Fine');
  await submit(page, button(page, 'Add comment'), 422);
  await page.getByText('Comment not added').waitFor();
  await page.locator(':focus').filter({hasText: 'Comment not added'}).waitFor();
  assert((await checkFocus(page)).ok);
  assert.equal(await field(page).inputValue(), 'Fine');
  await page.getByRole('link', {name: /at least/}).click();
  assert(await field(page).evaluate(el => el === document.activeElement));
  const note = 'Keep the gate clear of the <east> stair.';
  await field(page).fill(note);
  await submit(page, button(page, 'Add comment'), 303);
  await page.getByText('Comment added').waitFor();
  await page.reload();
  await page.getByText(note, {exact: true}).waitFor();
  assert.match(await handle.innerText(), /4 comments/);
  assert.equal(await field(page).inputValue(), '');

  // A reviewer can read the same link, but cannot accept even with a valid token.
  const peer = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true});
  await open(peer, '/1?state=open&theme=dark');
  assert.equal(await accept(peer).count(), 0);
  const refused = await peer.request.post(url + '/workbench/1/acceptance', {
    headers: {'X-CSRF-Token': await peer.locator('meta[name=csrf-token]').getAttribute('content'), Origin: url}
  });
  assert.equal(refused.status(), 403);
  await open(peer, '/2?state=open&theme=dark');
  await field(peer).fill('Short');
  await button(peer, 'Add comment').tap();
  await peer.getByText('Comment not added').waitFor();
  await peer.locator(':focus').filter({hasText: 'Comment not added'}).waitFor();
  assert((await checkFocus(peer)).ok);
  await audit(peer);
  await shot(peer, 'phone-error');

  // A role change after rendering must be enforced on submit, not just by the view.
  await field(peer).fill('Do not publish this note.');
  await peer.setExtraHTTPHeaders({[reviewer]: 'tomas@fernhill.example'});
  await submit(peer, button(peer, 'Add comment'), 403);
  await peer.getByText('Only active reviewers can comment.').waitFor();
  assert.equal(await field(peer).count(), 0);
  await peer.setExtraHTTPHeaders(lead);
  await open(peer, '/2?state=open');
  assert.equal(await peer.getByText('Do not publish this note.').count(), 0);

  await page.getByRole('checkbox').check();
  assert(!(await submit(page, accept(page), 303)).has('comment[body]'));
  await page.getByText('Accepted: A-201 revision C').waitFor();
  assert.equal(await accept(page).count(), 0);
  assert.match(await state.innerText(), /Open\s*3/);
  await audit(page);
  await shot(page, 'accepted');

  const plain = await browser.newPage({javaScriptEnabled: false, extraHTTPHeaders: lead, viewport: {width: 360, height: 720}});
  await open(plain, '?state=open');
  await queue(plain).getByRole('link', {name: /Accepted/}).click();
  await plain.getByRole('main').getByRole('link', {name: /A-201/}).click();
  await plain.getByText(note, {exact: true}).waitFor();
  await field(plain).fill('Short');
  await submit(plain, button(plain, 'Add comment'), 422);
  await plain.getByText('Comment not added').waitFor();
  assert.equal(await field(plain).inputValue(), 'Short');
  await plain.getByRole('link', {name: /at least/}).click();
  assert(await field(plain).evaluate(el => el === document.activeElement));
  await field(plain).fill('Drawing checked without scripts.');
  await button(plain, 'Add comment').click();
  await plain.getByText('Comment added').waitFor();
  await plain.reload();
  await plain.getByText('Drawing checked without scripts.', {exact: true}).waitFor();
  await audit(plain, {scripts: false});

  // The phone without scripts accepts first; the other tab still has its original form.
  await queue(plain).getByRole('link', {name: /Open/}).click();
  await plain.getByRole('main').getByRole('link', {name: /A-502/}).click();
  await plain.getByRole('checkbox').check();
  await submit(plain, accept(plain), 303);
  await plain.getByText('Accepted: A-502 revision B').waitFor();
  await peer.getByRole('checkbox').check();
  await submit(peer, accept(peer), 303);
  await peer.getByText('A-502 revision B was already accepted').waitFor();
  assert.equal(await accept(peer).count(), 0);
  await plain.reload();
  assert.match(await queue(plain).innerText(), /Open\s*2/);
  execFileSync('bundle', ['exec', 'ruby', '-r./lib/bauplan_ui', '-e', `
    JSON.parse(STDIN.read).each do |html|
      issues = BauplanUI.lint_html(html, document: true)
      abort issues.inspect unless issues.empty?
    end`], {input: JSON.stringify(docs)});
});
