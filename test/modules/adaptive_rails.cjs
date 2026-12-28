// A route-opened edit sheet in a real Rails app: a Turbo Frame loads a
// model-bound bauplan_ui_form whose root is {ui: "sheet", open: true}. Covers the
// rejected save (frame replacement and morph), focus, persistence, scope
// stability, pointer and touch input, the same route without JavaScript, and
// drafts that survive a refresh caused by somebody else.
// SHOTS=1 also writes review screenshots to build/14-rails/.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'build', '14-rails');
const DESKTOP = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
const FIRST = 'Halve onboarding time';
const LONG = 'Reach 40 design partners across independent labels and distributors in Europe';
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// Mirrors the records created in test/rails/adaptive_server.rb.
const SEED = {
  1: { title: FIRST, description: 'New customers should publish their first release within a day.', status: 'on_track', shared: '1' },
  2: { title: LONG, description: 'Partners validate pricing before the public launch.', status: 'at_risk', shared: '0' },
  3: { title: 'Retire the legacy importer', description: '', status: 'done', shared: '1' }
};

// Scenarios share one server. Each starts from the seed, written through the real update route.
async function write(context, url, records) {
  const token = (await (await context.request.get(url + '/objectives')).text()).match(/name="csrf-token" content="([^"]+)"/)[1];
  for (const [id, record] of Object.entries(records)) {
    const form = { _method: 'patch', authenticity_token: token };
    for (const [key, value] of Object.entries(record)) form[`objective[${key}]`] = value;
    const response = await context.request.post(`${url}/objectives/${id}`, { form, maxRedirects: 0 });
    assert.equal(response.status(), 303, 'write objective ' + id);
  }
}
const reset = (context, url) => write(context, url,
  Object.fromEntries(Object.entries(SEED).map(([id, record]) => [id, { ...record, position: id }])));

async function open(browser, url, route, options = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce', ...DESKTOP, ...options });
  await reset(context, url);
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.problems = [];
  page.on('pageerror', error => page.problems.push(String(error)));
  page.on('console', message => {
    // Chrome logs every 4xx document. The rejected save is asserted by status instead.
    if (message.type() === 'error' && !/status of 422/.test(message.text())) page.problems.push(message.text());
  });
  const response = await page.goto(url + route);
  assert.equal(response.status(), 200, route);
  return page;
}

async function shot(page, name) {
  if (!process.env.SHOTS) return;
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, name + '.png') });
}

async function axe(page, label) {
  if (!await page.evaluate(() => 'axe' in window)) {
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  }
  const violations = await page.evaluate(async tags => (await axe.run(document, {
    runOnly: { type: 'tag', values: tags }
  })).violations.map(v => [v.id, v.nodes.slice(0, 3).map(n => n.target.join(' '))]), WCAG);
  assert.deepEqual(violations, [], `axe: ${label}`);
}

// Focus that ends up in the wrong place does not stop the remaining checks.
// Every miss is collected and fails the run at the end.
const defects = [];
async function expectFocus(page, locator, label) {
  // Removing [open] is synchronous, but the native dialog close event
  // (where a replaced frame's opener is restored) runs in a later task.
  try {
    await locator.and(page.locator(':focus')).waitFor({state: 'attached', timeout: 1500});
    return;
  } catch (error) {
    if (error.name !== 'TimeoutError') throw error;
  }
  defects.push(`${label}: focus is on <${await activeId(page)}>`);
}

const persisted = async (page, url, id) => (await page.request.get(`${url}/objectives/${id}`)).json();
const sheet = page => page.locator('#sheet dialog');
const activeId = page => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);

// Every ID in the sheet, plus the references that point at nothing.
const wiring = page => page.evaluate(() => {
  const names = ['for', 'aria-labelledby', 'aria-describedby', 'aria-controls', 'commandfor', 'form', 'href'];
  const all = [...document.querySelectorAll('#sheet *')];
  const broken = all.flatMap(el => names.filter(name => el.hasAttribute(name)).flatMap(name => {
    const value = el.getAttribute(name);
    if (name === 'href' && !value.startsWith('#')) return [];
    return (name === 'href' ? [value.slice(1)] : value.split(/\s+/)).filter(id => !document.getElementById(id))
      .map(id => `${el.localName}[${name}~=${id}]`);
  }));
  return { ids: all.filter(el => el.id).map(el => el.id), broken };
});

// The sheet is a modal in the top layer, named by its title, with the page behind it inert.
async function assertOpen(page, label) {
  await page.locator('#sheet dialog:modal').waitFor();
  assert.equal(await sheet(page).count(), 1, `${label}: one sheet`);
  assert.equal(await page.getByRole('dialog', { name: 'Edit objective' }).count(), 1, `${label}: named dialog`);
  const state = await page.evaluate(() => {
    const dialog = document.querySelector('#sheet dialog');
    const box = dialog.getBoundingClientRect();
    const behind = document.querySelector('ul a');
    const point = behind.getBoundingClientRect();
    const hit = document.elementFromPoint(point.x + point.width / 2, point.y + point.height / 2);
    return {
      focusInside: dialog.contains(document.activeElement),
      inViewport: box.left >= 0 && box.top >= 0 && box.right <= innerWidth + 0.5 && box.bottom <= innerHeight + 0.5,
      sideways: document.documentElement.scrollWidth > innerWidth,
      behindReachable: hit === behind || behind.contains(hit),
      duplicates: [...document.querySelectorAll('[id]')].map(el => el.id).filter((id, i, all) => all.indexOf(id) !== i)
    };
  });
  assert.deepEqual(state, { focusInside: true, inViewport: true, sideways: false, behindReachable: false, duplicates: [] }, label);
}

async function editLink(page, title, touch) {
  const link = page.getByRole('link', { name: `Edit ${title}` });
  // A hover may have already fetched the response. Assert the frame request
  // Turbo issues on activation, even when it reuses that response.
  await page.evaluate(() => {
    window.editRequest = null;
    document.querySelector('#sheet').addEventListener('turbo:before-fetch-request', event => {
      const {url, fetchOptions} = event.detail;
      window.editRequest = [url.href, new Headers(fetchOptions.headers).get('Turbo-Frame')];
    }, {once: true});
  });
  const href = await link.evaluate(el => el.href);
  if (touch) await link.tap(); else await link.click();
  await page.waitForFunction(() => window.editRequest !== null);
  assert.deepEqual(await page.evaluate(() => window.editRequest), [href, 'sheet']);
  return link;
}

async function save(page, status, touch, enter = false) {
  const button = page.getByRole('button', { name: 'Save objective' });
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && /\/objectives\/\d+(\?|$)/.test(r.url())),
    enter ? page.press('#objective_title', 'Enter') : touch ? button.tap() : button.click()
  ]);
  assert.equal(response.status(), status);
  assert.equal(response.request().headers()['turbo-frame'], 'sheet');
  return response;
}

// A regular Turbo Stream replace destroys the opener before the sheet closes.
async function replaceRow(browser, url) {
  const page = await open(browser, url, '/objectives?replace_row=1');
  const link = page.locator('#edit_objective_1');
  await link.evaluate(el => { el.original = true; });
  await link.press('Enter');
  await assertOpen(page, 'row replacement');
  await page.fill('#objective_title', 'One day to first release');
  await save(page, 200, false, true);
  await page.locator('#result').getByText('Saved One day to first release').waitFor();
  assert.equal(await sheet(page).count(), 0);
  assert.equal(await link.evaluate(el => !!el.original), false, 'new edit link, same record');
  await expectFocus(page, link, 'regular stream replacement restores the record’s edit link');
  await shot(page, 'row-replaced');
  await reset(page.context(), url);
  await page.context().close();
}

// Index -> frame-loaded sheet -> rejected save -> corrected save, with a mouse and keyboard.
async function frameFlow(browser, url, { morph, theme }) {
  const query = '?' + new URLSearchParams({ ...(morph && { morph: 1 }), ...(theme && { theme }) });
  const name = `desktop-${theme || 'light'}${morph ? '-morph' : ''}`;
  const page = await open(browser, url, '/objectives' + query, { colorScheme: theme || 'light' });
  assert.equal(await sheet(page).count(), 0);
  await page.evaluate(() => {
    document.querySelector('#objective_1').kept = true;
    document.querySelector('#objective_2').kept = true;
  });
  await shot(page, `${name}-1-index`);

  const link = await editLink(page, FIRST);
  await assertOpen(page, 'frame open');
  assert.equal(new URL(page.url()).pathname, '/objectives');
  assert.equal(await activeId(page), 'objective_title', 'autofocus lands on the first field');
  assert.equal(await page.getByRole('textbox', { name: 'Objective', exact: true }).inputValue(), FIRST);
  assert(await page.getByText('One outcome, written so the team can tell when it is reached.').isVisible());
  assert.match(await sheet(page).getAttribute('id'), /^bpu-edit_objective_1-\d+$/);
  const before = await wiring(page);
  assert.deepEqual(before.broken, [], 'every reference in the sheet resolves');
  await axe(page, `${name} open`);
  await shot(page, `${name}-2-open`);

  // Tab stays inside the modal sheet.
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const where = await page.evaluate(() => {
      const el = document.activeElement;
      return el === document.body || !!el.closest('#sheet dialog');
    });
    assert(where, 'focus left the sheet on Tab ' + (i + 1));
  }

  await page.evaluate(() => { document.querySelector('#sheet dialog').kept = true; });
  await page.fill('#objective_title', 'A');
  await page.fill('#objective_description', 'Ship <fast> & safely');
  await page.selectOption('#objective_status', 'at_risk');
  await page.press('#objective_shared', 'Space');
  // A replaced frame honors autofocus even on implicit submission. A morph may keep the active input.
  const rejected = await save(page, 422, false, !morph);
  assert.match(rejected.headers()['content-type'], morph ? /^text\/vnd\.turbo-stream\.html/ : /^text\/html/);
  await page.locator('#sheet dialog [role=alert]').waitFor();
  await assertOpen(page, 'rejected save');
  // Replacement swaps the dialog for a new one. Morphing must keep the open element.
  assert.equal(await page.evaluate(() => !!document.querySelector('#sheet dialog').kept), !!morph, 'dialog identity');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('role')), 'alert',
    'the error summary takes focus after a rejected save');
  assert.equal(await page.inputValue('#objective_title'), 'A');
  assert.equal(await page.inputValue('#objective_description'), 'Ship <fast> & safely');
  assert.equal(await page.inputValue('#objective_status'), 'at_risk');
  assert.equal(await page.isChecked('#objective_shared'), false);
  assert.equal(await page.getAttribute('#objective_title', 'aria-invalid'), 'true');
  const described = await page.evaluate(() => document.querySelector('#objective_title').getAttribute('aria-describedby')
    .split(' ').map(id => document.getElementById(id)?.textContent.trim()));
  assert(described.some(text => /too short/.test(text)), 'the field error is announced with the control');
  assert.deepEqual((await persisted(page, url, 1)).title, FIRST, 'a rejected save persists nothing');
  // The same scope yields the same generated IDs, so every earlier reference still resolves.
  const after = await wiring(page);
  assert.deepEqual(before.ids.filter(id => !after.ids.includes(id)), [], 'IDs changed between renders');
  assert.deepEqual(after.broken, [], 'every reference in the redisplayed sheet resolves');
  await axe(page, `${name} rejected`);
  await shot(page, `${name}-3-rejected`);

  await page.locator('#sheet [role=alert] a[href="#objective_title"]').click();
  assert.equal(await activeId(page), 'objective_title');
  await page.fill('#objective_title', 'Halve onboarding time to one day');
  await page.keyboard.press('Enter'); // Implicit submission from the text field.
  await page.locator('#result').getByText('Saved Halve onboarding time to one day').waitFor();
  assert.equal(await page.locator('dialog').count(), 0, 'the sheet is gone after saving');
  assert.deepEqual(await persisted(page, url, 1), {
    title: 'Halve onboarding time to one day', description: 'Ship <fast> & safely', status: 'at_risk', shared: false
  });
  const row = page.locator('#objective_1');
  await row.getByText('Halve onboarding time to one day', { exact: true }).waitFor();
  assert(await row.getByText('Ship <fast> & safely').isVisible());
  assert(await row.getByText('At risk').isVisible());
  assert.deepEqual(await page.evaluate(() => [1, 2].map(id => !!document.querySelector(`#objective_${id}`).kept)),
    [true, true], 'the saved row is morphed in place and its neighbour untouched');
  // Nothing behind the removed modal stays inert or scroll-locked.
  assert.equal(await page.evaluate(() => {
    const target = document.querySelector('#objective_2 a').getBoundingClientRect();
    const hit = document.elementFromPoint(target.x + target.width / 2, target.y + target.height / 2);
    return !!hit.closest('#objective_2 a') && !document.querySelector('[inert]') && getComputedStyle(document.body).overflow;
  }), 'visible');
  await shot(page, `${name}-4-saved`);
  await expectFocus(page, link, `${name}: saving removes the sheet and returns focus to the link that opened it`);

  // Dismissal, focus return, and a fresh load of the same route afterwards.
  const second = await editLink(page, LONG);
  await assertOpen(page, 'second record');
  assert.match(await sheet(page).getAttribute('id'), /^bpu-edit_objective_2-\d+$/);
  await page.fill('#objective_title', 'Discarded draft');
  await page.keyboard.press('Escape');
  await page.locator('#sheet dialog:not([open])').waitFor({ state: 'attached' });
  await expectFocus(page, second, name + ': Escape returns focus to the opener');
  await editLink(page, LONG);
  await assertOpen(page, 'reopened');
  await page.locator(`#objective_title[value="${LONG}"]`).waitFor();
  assert.equal(await page.inputValue('#objective_title'), LONG, 'reopening discards the abandoned draft');
  await shot(page, `${name}-5-long-title`);
  // The redisplay after a rejected save must not forget where the sheet was opened from.
  await page.fill('#objective_title', 'Z');
  await save(page, 422);
  await page.locator('#sheet dialog [role=alert]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#sheet dialog:not([open])').waitFor({ state: 'attached' });
  await expectFocus(page, second, `${name}: Escape after a rejected save returns focus to the link that opened the sheet`);
  await editLink(page, LONG);
  await assertOpen(page, 'reopened after a rejected save');
  assert.equal(await page.locator('#sheet [role=alert]').count(), 0, 'a fresh load carries no stale errors');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.locator('#sheet dialog:not([open])').waitFor({ state: 'attached' });
  assert.equal((await persisted(page, url, 2)).title, LONG);
  assert.deepEqual(page.problems, []);
  await page.context().close();
  return link;
}

// A morphing page refresh, as a broadcast from another session would trigger.
async function refresh(page, matches) {
  await Promise.all([
    page.waitForResponse(matches),
    page.evaluate(() => new Promise(done => {
      addEventListener('turbo:render', () => done(), { once: true });
      Turbo.session.refresh(document.baseURI);
    }))
  ]);
  await page.waitForFunction(() => !document.querySelector('[busy]'));
}

// A frame-loaded sheet survives a page refresh: the index is morphed and the
// frame reloads its own source in place, on every record scope.
async function refreshFlow(browser, url) {
  const page = await open(browser, url, '/objectives');
  await editLink(page, FIRST);
  await assertOpen(page, 'before refresh');
  await page.evaluate(() => { document.querySelector('#sheet dialog').kept = true; });
  await refresh(page, r => r.request().headers()['turbo-frame'] === 'sheet');
  await assertOpen(page, 'after refresh');
  assert(await page.evaluate(() => !!document.querySelector('#sheet dialog').kept), 'the open sheet is morphed, not replaced');
  await page.fill('#objective_title', 'Halve onboarding');
  await save(page, 200);
  await page.locator('#result').getByText('Saved Halve onboarding').waitFor();
  assert.equal(await page.locator('dialog').count(), 0);
  assert.deepEqual(page.problems, []);
  await page.context().close();
}

// Visiting the edit URL renders the page with the sheet already open.
async function directVisit(browser, url) {
  const page = await open(browser, url, '/objectives/3/edit');
  await assertOpen(page, 'direct visit');
  assert.equal(await activeId(page), 'objective_title');
  assert.equal(await page.locator('ul > li').count(), 3, 'the index renders behind the sheet');
  await shot(page, 'desktop-light-direct');

  // The frame was rendered inline, so the refresh morphs it with the rest of the page.
  await page.evaluate(() => {
    document.querySelector('#sheet dialog').kept = true;
    document.querySelector('#objective_1').kept = true;
  });
  await refresh(page, r => new URL(r.url()).pathname === '/objectives/3/edit');
  await assertOpen(page, 'page refresh');
  assert.deepEqual(await page.evaluate(() => [!!document.querySelector('#sheet dialog').kept, !!document.querySelector('#objective_1').kept]),
    [true, true], 'the refresh morphs the page and keeps the open sheet');

  // An empty required field never reaches Rails: the browser blocks the submission.
  await page.fill('#objective_title', '');
  await page.getByRole('button', { name: 'Save objective' }).click();
  assert.equal(await page.evaluate(() => document.activeElement.matches('#objective_title:invalid')), true);
  await page.fill('#objective_title', 'X');
  await save(page, 422);
  await page.locator('#sheet dialog [role=alert]').waitFor();
  await assertOpen(page, 'direct visit rejected');
  await page.fill('#objective_title', 'Retire the importer');
  await save(page, 200);
  await page.locator('#result').getByText('Saved Retire the importer').waitFor();
  assert.equal(await page.locator('dialog').count(), 0);
  assert.equal((await persisted(page, url, 3)).title, 'Retire the importer');
  assert.deepEqual(page.problems, []);
  await page.context().close();
}

const DRAFT = { title: 'Halve onboarding time by June', description: 'Ship the short path first.' };
const inFrame = r => r.request().headers()['turbo-frame'] === 'sheet';
const onPage = r => r.request().method() === 'GET' && !r.request().headers()['turbo-frame'] && /\/objectives/.test(r.url());
const values = page => page.evaluate(() => Object.fromEntries(['title', 'description', 'status']
  .map(name => [name, document.querySelector('#objective_' + name)?.value])));

// Unsaved input in every field, with the caret in the middle of the second one.
async function typeDraft(page) {
  await page.fill('#objective_title', DRAFT.title);
  await page.selectOption('#objective_status', 'done');
  await page.fill('#objective_description', DRAFT.description);
  await page.evaluate(() => {
    document.querySelector('#sheet dialog').kept = true;
    document.querySelectorAll('ul > li').forEach(row => { row.kept = row.id; });
    document.querySelector('#objective_description').setSelectionRange(5, 14, 'backward');
  });
}

async function assertDraft(page, label) {
  await assertOpen(page, label);
  // Turbo focuses autofocus fields a few frames after it rendered.
  await page.evaluate(() => new Promise(done => setTimeout(done, 150)));
  assert.deepEqual(await values(page), { ...DRAFT, status: 'done' }, `${label}: the draft survives`);
  assert.deepEqual(await page.evaluate(() => {
    const { id, selectionStart, selectionEnd } = document.activeElement;
    return [id, selectionStart, selectionEnd, !!document.querySelector('#sheet dialog').kept];
  }), ['objective_description', 5, 14, true], `${label}: focus, caret and dialog survive`);
}

// Somebody else renames, updates and reorders records while a draft is open.
const ELSEWHERE = { 1: { status: 'at_risk', position: 9 }, 3: { title: 'Retire both importers', position: 0 } };
async function assertRows(page, label) {
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('ul > li')].map(row => [row.id, row.kept])),
    [3, 2, 1].map(id => ['objective_' + id, 'objective_' + id]), `${label}: rows are reordered, not rebuilt`);
  assert(await page.locator('#objective_3').getByText('Retire both importers', { exact: true }).count(), `${label}: rows are fresh`);
}

// A draft typed before an unrelated refresh survives it, in each way a sheet can be on the page.
async function draftFlow(browser, url, { route, query = '', matches }) {
  const label = route + query;
  const page = await open(browser, url, `${route}?draft=1${query}`);
  if (route === '/objectives') await editLink(page, FIRST);
  await assertOpen(page, label);
  await typeDraft(page);
  await write(page.context(), url, ELSEWHERE);
  await refresh(page, matches);
  await assertDraft(page, label);
  await assertRows(page, label);
  await refresh(page, matches);
  await assertDraft(page, label + ' again');
  await shot(page, 'draft' + (route + query).replace(/\W+/g, '-'));

  // A rejected save is the server's answer: its errors and focus win, and its values are still unsaved.
  await page.fill('#objective_title', 'A');
  await save(page, 422);
  await page.locator('#sheet dialog [role=alert]').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('role')), 'alert');
  await refresh(page, matches);
  await assertOpen(page, label + ' rejected');
  assert(await page.locator('#sheet [role=alert]').isVisible(), 'the errors survive a refresh');
  assert.equal((await values(page)).title, 'A', 'rejected values survive a refresh');

  // A successful save closes the sheet for good and updates the row.
  await page.fill('#objective_title', DRAFT.title);
  await save(page, 200);
  await page.locator('#result').getByText('Saved ' + DRAFT.title).waitFor();
  assert.equal(await page.locator('dialog').count(), 0);
  assert(await page.locator('#objective_1').getByText(DRAFT.title, { exact: true }).isVisible());
  assert.equal((await persisted(page, url, 1)).description, DRAFT.description);
  if (route === '/objectives') {
    await refresh(page, onPage);
    assert.equal(await page.locator('dialog').count(), 0, 'a refresh does not bring a saved sheet back');
  }
  assert.deepEqual(page.problems, []);
  await page.context().close();
}

// What preservation must leave alone.
async function draftLimits(browser, url) {
  // Without the option the server's values win, as before.
  let page = await open(browser, url, '/objectives');
  await editLink(page, FIRST);
  await assertOpen(page, 'unmarked');
  await typeDraft(page);
  await refresh(page, inFrame);
  await page.waitForFunction(title => document.querySelector('#objective_title').value === title, FIRST);
  assert.deepEqual(await values(page), { title: FIRST, description: SEED[1].description, status: 'on_track' });
  await page.context().close();

  // A marked form without unsaved input takes the new values, and its focus stays where it was.
  page = await open(browser, url, '/objectives?draft=1');
  await editLink(page, FIRST);
  await assertOpen(page, 'clean');
  await page.focus('#objective_description');
  await write(page.context(), url, { 1: { title: 'Renamed elsewhere' } });
  await refresh(page, inFrame);
  await page.waitForFunction(() => document.querySelector('#objective_title').value === 'Renamed elsewhere');
  await page.evaluate(() => new Promise(done => setTimeout(done, 150)));
  assert.equal(await activeId(page), 'objective_description');

  // Cancel abandons the draft. No refresh reopens the sheet, and opening it again starts from the record.
  await typeDraft(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.locator('#sheet dialog:not([open])').waitFor({ state: 'attached' });
  await refresh(page, inFrame);
  await page.waitForFunction(() => document.querySelector('#objective_title').value === 'Renamed elsewhere');
  assert.equal(await page.locator('dialog[open]').count(), 0, 'a refresh does not reopen a cancelled sheet');
  await editLink(page, 'Renamed elsewhere');
  await assertOpen(page, 'after cancel');
  assert.equal((await values(page)).title, 'Renamed elsewhere');
  assert.deepEqual(page.problems, []);
  await page.context().close();

  // A preview is not a save. Input typed while a save runs is not part of it.
  page = await open(browser, url, '/objectives/1/edit?draft=1&preview=1');
  await assertOpen(page, 'preview');
  await typeDraft(page);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.locator('#result').getByText('Preview: ' + DRAFT.title).waitFor({ state: 'attached' });
  await page.focus('#objective_description');
  await page.evaluate(() => document.querySelector('#objective_description').setSelectionRange(5, 14));
  await refresh(page, onPage);
  await assertDraft(page, 'after a preview');

  // An autosave answers without touching the form. Pause either before submit-start
  // (Turbo has already built the body) or after the POST reaches the transport.
  const button = page.getByRole('button', { name: 'Save objective' });
  const pause = async () => {
    await button.evaluate(el => el.form.addEventListener('turbo:before-fetch-request', event => {
      event.preventDefault();
      el.resume = event.detail.resume;
    }, { once: true }));
    await button.click();
  };
  const resume = () => button.evaluate(el => el.resume());
  await page.evaluate(() => {
    window.autosaveResults = [];
    addEventListener('turbo:submit-end', event => window.autosaveResults.push(event.detail.success));
  });
  const ended = async () => {
    await page.waitForFunction(() => window.autosaveResults.length);
    return page.evaluate(() => window.autosaveResults.shift());
  };
  const autosave = async ({ paused, typed, cancelled, status } = {}) => {
    const response = Promise.withResolvers();
    await page.route(/objectives\/1(\?|$)/, async route => route.fulfill(await response.promise), { times: 1 });
    const [post] = await Promise.all([
      page.waitForRequest(r => r.method() === 'POST'),
      paused ? resume() : button.click()
    ]);
    const sent = new URLSearchParams(post.postData()).get('objective[title]');
    if (typed) await page.fill('#objective_title', typed);
    if (cancelled) {
      // Starting this save aborted its paused predecessor. Let the old submit-end arrive first.
      await resume();
      assert.equal(await ended(), undefined);
    }
    response.resolve(status ? { status } : { contentType: 'text/vnd.turbo-stream.html',
      body: '<turbo-stream action="update" target="result"><template>Autosaved</template></turbo-stream>' });
    assert.equal(await ended(), status !== 422);
    await refresh(page, onPage);
    return sent;
  };
  await pause();
  await page.fill('#objective_title', 'Typed while paused');
  assert.equal(await autosave({ paused: true, status: 204 }), DRAFT.title);
  await shot(page, 'draft-paused');
  assert.equal((await values(page)).title, 'Typed while paused', 'a 204 cannot settle unsent input');
  await autosave({ status: 422 });
  assert.equal((await values(page)).title, 'Typed while paused', 'a failed request leaves the draft');
  for (const edit of [false, true]) {
    await page.fill('#objective_title', 'First save');
    await pause();
    if (edit) await page.fill('#objective_title', 'Superseding save');
    assert.equal(await autosave({ cancelled: true, status: 204 }), edit ? 'Superseding save' : 'First save');
    assert.equal((await values(page)).title, FIRST, 'a late cancellation cannot undo the newer save');
  }
  await autosave({ typed: 'Typed during the save' });
  assert.equal((await values(page)).title, 'Typed during the save');
  await autosave();
  assert.equal((await values(page)).title, FIRST, 'after a save the server owns the form again');

  // The submit button can say whether its success saves the form.
  const mark = (name, value) => page.getByRole('button', { name, exact: true })
    .evaluate((button, keep) => button.setAttribute('data-preserve-draft', keep), value);
  await page.fill('#objective_title', 'Kept by the button');
  await mark('Save objective', 'true');
  await autosave();
  assert.equal((await values(page)).title, 'Kept by the button');
  await mark('Preview', 'false');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.locator('#result').getByText('Preview: Kept by the button').waitFor({ state: 'attached' });
  await refresh(page, onPage);
  assert.equal((await values(page)).title, FIRST, 'a button marked false settles the draft');
  assert.deepEqual(page.problems, []);
  await page.context().close();
}

// Inline forms in a list that is reordered live. The draft follows its record, never its position.
async function draftBoard(browser, url, anonymous) {
  const page = await open(browser, url, '/objectives/board?draft=1' + (anonymous ? '&anonymous=1' : ''));
  const label = anonymous ? 'board without IDs' : 'board';
  const field = id => page.locator(`form[action^="/objectives/${id}?"] input[name="objective[title]"]`);
  await field(2).fill('Forty  partners');
  await field(2).evaluate(el => { el.kept = true; el.setSelectionRange(3, 5); });
  const board = () => page.evaluate(() => [...document.querySelectorAll('ul form')].map(form =>
    [form.getAttribute('action').match(/\d+/)[0], form.querySelector('[name="objective[title]"]').value, form.querySelector('button').textContent.trim()]));
  for (const order of [[3, 1, 2], [2, 3, 1], [1, 2, 3]]) {
    await write(page.context(), url, Object.fromEntries(order.map((id, position) => [id, { position }])));
    await refresh(page, onPage);
    const titles = { 1: FIRST, 2: 'Forty  partners', 3: SEED[3].title };
    assert.deepEqual(await board(), order.map(id => [String(id), titles[id], `Save ${id}`]), `${label}: order ${order}`);
    assert.deepEqual(await field(2).evaluate(el => [!!el.kept, el === document.activeElement, el.selectionStart, el.selectionEnd]),
      [true, true, 3, 5], `${label}: focus and caret for order ${order}`);
  }
  assert.equal(await page.locator('[id^=bpu-draft-form]').count(), 0, 'no temporary IDs are left behind');
  if (!anonymous) {
    // The save redirects back to this page, which is a morph too. The stored value replaces the draft.
    await page.getByRole('button', { name: 'Save 2' }).click();
    await page.waitForFunction(() => document.querySelector('#inline_objective_2 input[name="objective[title]"]').value === 'Forty partners');
    await write(page.context(), url, { 2: { title: 'Fifty partners' } });
    await refresh(page, onPage);
    assert.equal(await field(2).inputValue(), 'Fifty partners', 'a saved form follows the server again');

    // So is publishing through another path: a redirected formaction is a success, not a preview.
    await field(2).fill('Sixty  partners');
    await page.getByRole('button', { name: 'Publish 2' }).click();
    await page.waitForFunction(() => document.querySelector('#inline_objective_2 input[name="objective[title]"]').value === 'Sixty partners');
    await write(page.context(), url, { 2: { title: 'Seventy partners' } });
    await refresh(page, onPage);
    assert.equal(await field(2).inputValue(), 'Seventy partners', 'a published form follows the server again');

    // A sheet opened by its trigger is closed in the server's markup. It stays open around a draft only.
    const trigger = page.getByRole('button', { name: 'Write notes' });
    const notes = page.getByRole('dialog', { name: 'Review notes' });
    await trigger.click();
    await page.fill('#notes', 'Ask the labels first');
    await refresh(page, onPage);
    assert(await notes.locator('xpath=self::*').evaluate(el => el.matches(':modal')));
    assert.equal(await page.inputValue('#notes'), 'Ask the labels first');
    assert.equal(await page.locator('[data-bpu-opener]').getAttribute('aria-expanded'), 'true');
    assert.equal(await activeId(page), 'notes');
    await shot(page, 'draft-board-sheet');
    await page.keyboard.press('Escape');
    await notes.waitFor({ state: 'hidden' });
    await refresh(page, onPage);
    assert.equal(await page.inputValue('#notes'), '', 'closing the sheet abandons the draft');
    assert.equal(await page.locator('dialog[open]').count(), 0);
  }
  assert.deepEqual(page.problems, []);
  await page.context().close();
}

// Two independent requests for the same record produce the same markup. Only
// the per-session authenticity token may differ.
async function scopeStability(browser, url) {
  const page = await open(browser, url, '/objectives');
  const frame = async (id, scope) => {
    const response = await page.request.get(`${url}/objectives/${id}/edit${scope ? '?scope=' + scope : ''}`,
      { headers: { 'Turbo-Frame': 'sheet' } });
    assert.equal(response.status(), 200);
    const html = (await response.text()).match(/<turbo-frame[^]*<\/turbo-frame>/)[0]
      .replace(/name="authenticity_token" value="[^"]+"/, 'name="authenticity_token"');
    return { html, ids: [...html.matchAll(/\sid="(bpu-[^"]+)"/g)].map(match => match[1]) };
  };
  const [record, again, other] = [await frame(2), await frame(2), await frame(3)];
  assert(record.ids.length > 0);
  assert(record.ids.every(id => id.startsWith('bpu-edit_objective_2-')), record.ids.join());
  assert.equal(record.html, again.html, 'record scope: repeated renders are identical');
  assert(other.ids.every(id => id.startsWith('bpu-edit_objective_3-')), 'each record has its own scope');

  const [named, namedAgain] = [await frame(2, 'string'), await frame(2, 'string')];
  assert(named.ids.every(id => id.startsWith('bpu-objective-editor-2-')), named.ids.join());
  assert.equal(named.html, namedAgain.html, 'string scope: repeated renders are identical');

  // Control: without a scope the IDs are random per render, so the comparison above can fail.
  const [loose, looseAgain] = [await frame(2, 'random'), await frame(2, 'random')];
  assert.notDeepEqual(loose.ids, looseAgain.ids);
  await page.context().close();
}

// A phone with touch input, in both schemes: the sheet fits, targets are large enough to tap.
async function touchFlow(browser, url, theme) {
  const query = theme ? `?theme=${theme}` : '';
  const page = await open(browser, url, '/objectives' + query, { ...PHONE, colorScheme: theme || 'light' });
  const name = `phone-${theme || 'light'}`;
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'index fits the phone');
  await shot(page, `${name}-1-index`);
  await editLink(page, LONG, true);
  await assertOpen(page, 'touch open');
  await axe(page, `${name} open`);
  await shot(page, `${name}-2-open`);
  const small = await page.evaluate(() => [...document.querySelectorAll('#sheet dialog :is(button, input, select, textarea, a)')]
    .filter(el => el.checkVisibility() && el.type !== 'hidden')
    // A switch is tapped through its wrapping label, not the input inside it.
    .map(el => [el.id || el.textContent.trim() || el.getAttribute('aria-label'), (el.closest('label') || el).getBoundingClientRect()])
    .filter(([, box]) => box.width < 24 || box.height < 24).map(([label]) => label));
  assert.deepEqual(small, [], 'tap targets under 24 CSS px');

  await page.locator('#objective_title').tap();
  await page.fill('#objective_title', 'No');
  await page.getByText('Visible to the whole company').tap();
  assert.equal(await page.isChecked('#objective_shared'), true);
  const footer = page.getByRole('button', { name: 'Save objective' });
  await footer.scrollIntoViewIfNeeded();
  assert(await footer.isVisible());
  await save(page, 422, true);
  await page.locator('#sheet dialog [role=alert]').waitFor();
  await assertOpen(page, 'touch rejected');
  assert.equal(await page.inputValue('#objective_title'), 'No');
  assert.equal(await page.isChecked('#objective_shared'), true);
  await shot(page, `${name}-3-rejected`);

  await page.locator('#sheet [role=alert] a[href="#objective_title"]').tap();
  assert.equal(await activeId(page), 'objective_title');
  await page.fill('#objective_title', LONG + ' by June');
  await save(page, 200, true);
  await page.locator('#result').getByText('Saved ' + LONG + ' by June').waitFor();
  assert.equal(await page.locator('dialog').count(), 0);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'saved index fits the phone');
  await shot(page, `${name}-4-saved`);
  // Restore the fixture title for the scenarios that follow.
  await editLink(page, LONG + ' by June', true);
  await assertOpen(page, 'touch reopen');
  await page.fill('#objective_title', LONG);
  await save(page, 200, true);
  await page.locator('#result').getByText('Saved ' + LONG, { exact: true }).waitFor();
  assert.deepEqual(page.problems, []);
  await page.context().close();
}

// Without JavaScript the route still shows the form, rejects with 422 and redirects after saving.
async function withoutScript(browser, url) {
  const page = await open(browser, url, '/objectives/3/edit?preview=1', { javaScriptEnabled: false });
  const title = page.getByRole('textbox', { name: 'Objective', exact: true });
  assert(await title.isVisible(), 'the open sheet is visible without JavaScript');
  await title.fill('Draft preview');
  const [preview] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/objectives/3/preview')),
    page.getByRole('button', { name: 'Preview', exact: true }).click()
  ]);
  assert.equal(preview.status(), 200);
  assert.equal(await preview.text(), 'Preview: Draft preview');
  await page.goto(url + '/objectives/3/edit');
  await title.fill('X');
  const submit = async status => {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Save objective' }).click()
    ]);
    assert.equal(response.status(), status);
  };
  await submit(422);
  await page.locator('#objective_title[aria-invalid=true]').waitFor();
  assert(await page.getByRole('alert').isVisible());
  assert.equal(await title.inputValue(), 'X');
  await shot(page, 'desktop-light-noscript-rejected');
  await title.fill('Retire the legacy importer');
  await submit(303);
  await page.waitForURL(/\/objectives$/);
  assert(await page.locator('#objective_3').getByText('Retire the legacy importer', { exact: true }).isVisible());
  assert.equal((await persisted(page, url, 3)).title, 'Retire the legacy importer');
  await page.context().close();
}

(async () => {
  const server = spawn('bundle', ['exec', 'ruby', 'test/rails/adaptive_server.rb'], {
    cwd: ROOT, stdio: ['pipe', 'pipe', 'inherit']
  });
  const closed = once(server, 'close');
  let browser;
  try {
    const [line] = await Promise.race([once(server.stdout, 'data'), closed]);
    assert(Buffer.isBuffer(line), 'Rails exited before announcing its URL');
    const url = line.toString().trim();
    browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
    const only = process.env.ONLY;
    const steps = {
      scope: () => scopeStability(browser, url),
      frame: () => frameFlow(browser, url, {}),
      morph: () => frameFlow(browser, url, { morph: true, theme: 'dark' }),
      replaceRow: () => replaceRow(browser, url),
      direct: () => directVisit(browser, url),
      refresh: () => refreshFlow(browser, url),
      draftFrame: () => draftFlow(browser, url, { route: '/objectives', matches: inFrame }),
      draftPlain: () => draftFlow(browser, url, { route: '/objectives', query: '&plain=1', matches: onPage }),
      draftDirect: () => draftFlow(browser, url, { route: '/objectives/1/edit', matches: onPage }),
      draftLimits: () => draftLimits(browser, url),
      draftBoard: () => draftBoard(browser, url),
      draftAnonymous: () => draftBoard(browser, url, true),
      touch: () => touchFlow(browser, url),
      touchDark: () => touchFlow(browser, url, 'dark'),
      noscript: () => withoutScript(browser, url)
    };
    for (const [name, step] of Object.entries(steps)) {
      if (only && !only.split(',').includes(name)) continue;
      try { await step(); } catch (error) { error.message = `[${name}] ${error.message}`; throw error; }
    }
    assert.deepEqual(defects, [], 'focus was lost');
    console.log('Adaptive Rails sheet checks passed');
  } finally {
    server.stdin.end();
    await browser?.close();
    await closed;
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
