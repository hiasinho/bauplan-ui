// Toolroom in a real browser: the lending loop across screens, who may do what,
// and a visual audit. A wrapper starts a disposable, seeded server and passes
// TOOLROOM_URL and TOOLROOM_PASSWORD. ENGINE=chromium|firefox|webkit picks the
// browser. Every record used by an assertion is created here, so seeds only add
// realistic surroundings to the screenshots.
//
// Screenshots go to <repo>/build/toolroom/<engine>/. Look at them: these checks
// catch overflow, contrast and dead links, not an awkward screen.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const pw = require('playwright-core');
const axeSource = require('axe-core').source;

const ENGINE = process.env.ENGINE || 'chromium';
const BASE = (process.env.TOOLROOM_URL || '').replace(/\/$/, '');
const PASSWORD = process.env.TOOLROOM_PASSWORD || '';
const OUT = path.resolve(__dirname, '../../../build/toolroom', ENGINE);
const MANAGER = 'manager@northbank.example';
const DESK = 'desk@northbank.example';
const RUN = `${ENGINE.slice(0, 2)}${Date.now().toString(36).slice(-5)}`.toUpperCase();
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// Flow steps stop at the first failure. Audit findings are collected so one run
// reports all of them.
const defects = [];
const soft = (ok, label) => { if (!ok) defects.push(label); };

const inDays = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function launch() {
  const type = pw[ENGINE];
  assert(type, `unknown ENGINE ${ENGINE}`);
  const executablePath = ENGINE === 'chromium'
    ? process.env.CHROME || '/usr/bin/google-chrome'
    : process.env[ENGINE.toUpperCase()];
  return type.launch(executablePath ? { executablePath } : {});
}

async function open(browser, { phone = false, theme = 'light', js = true } = {}) {
  const context = await browser.newContext({
    baseURL: BASE,
    colorScheme: theme,
    javaScriptEnabled: js,
    reducedMotion: 'reduce',
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    ...(phone && { hasTouch: true, deviceScaleFactor: 2 }),
    ...(phone && ENGINE !== 'firefox' && { isMobile: true })
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => soft(false, `page error on ${page.url()}: ${error.message}`));
  page.on('console', message => {
    // Browsers log every 4xx document. Expected statuses are asserted directly.
    if (message.type() === 'error' && !/Failed to load resource|status (code )?of 4\d\d/i.test(message.text())) {
      soft(false, `console on ${page.url()}: ${message.text()}`);
    }
  });
  page.on('response', response => soft(response.status() < 500, `${response.status()} from ${response.url()}`));
  return page;
}

const main = page => page.locator('main').first();
const text = async page => (await main(page).innerText()).replace(/\s+/g, ' ');
const sees = async (page, words) => assert((await text(page)).includes(words), `${page.url()} should show ${words}`);
const lacks = async (page, words) => assert(!(await text(page)).includes(words), `${page.url()} should not show ${words}`);

async function visit(page, route, status = 200) {
  const response = await page.goto(route);
  assert.equal(response.status(), status, `GET ${route}`);
  return response;
}

// Waits out a native navigation and a Turbo Drive render alike: the marked body
// is gone and Turbo is no longer busy or showing a preview.
async function settle(page, act) {
  await page.evaluate(() => document.body.setAttribute('data-qa-stale', ''));
  await act();
  await page.locator('html:not([aria-busy]):not([data-turbo-preview]) body:not([data-qa-stale])')
    .waitFor({ state: 'attached' });
  await page.waitForLoadState('domcontentloaded');
}

async function submit(page, button, status, keyboard = false) {
  let response;
  await settle(page, async () => {
    [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'POST' && r.url().startsWith(BASE)),
      keyboard ? page.keyboard.press('Enter') : button.click()
    ]);
  });
  assert.equal(response.status(), status, `POST ${response.url()}`);
  if (status === 422) {
    assert(await page.getByRole('alert').first().isVisible(), `${response.url()} should explain the rejection`);
  }
}

// Server validation is under test, so let an invalid value past the browser's.
const unchecked = button => button.evaluate(node => { node.form.noValidate = true; });

const button = (page, name) => page.getByRole('button', { name, exact: true });

const field = (page, label) => main(page)
  .getByLabel(new RegExp(`^\\s*${escape(label)}\\s*(\\*|$)`))
  .and(page.locator('input, select, textarea'));
const checkbox = (page, label) => main(page)
  .getByLabel(new RegExp(`^\\s*${escape(label)}`))
  .and(page.locator('input[type=checkbox]'));

// Click the visible label rather than a transparent input under its indicator.
async function tick(page, label) {
  const box = checkbox(page, label);
  assert(!await box.isChecked(), label + ' starts unchecked');
  await box.locator('xpath=ancestor::label[1]').click();
  assert(await box.isChecked(), label + ' checked');
}

async function choose(page, label, words) {
  const select = field(page, label);
  const value = await select.evaluate((node, wanted) =>
    [...node.options].find(option => option.textContent.includes(wanted))?.value, words);
  assert(value, `no "${words}" option in ${label}`);
  await select.selectOption(value);
  return value;
}
const offers = (page, label, words) => field(page, label)
  .evaluate((node, wanted) => [...node.options].some(option => option.textContent.includes(wanted)), words);

// A real, visible link. Reaching a screen only by URL would hide a missing one.
async function follow(page, href) {
  const link = page.locator(`a[href="${href}"]`).filter({ visible: true }).first();
  assert(await link.count(), `${page.url()} has no visible link to ${href}`);
  await settle(page, () => link.click());
}

const idAt = (page, kind) => {
  const match = new URL(page.url()).pathname.match(new RegExp(`^/${kind}/(\\d+)$`));
  assert(match, `expected a /${kind}/:id page, got ${page.url()}`);
  return match[1];
};

const linksTo = (page, kind) => main(page).locator('a[href]').evaluateAll((links, wanted) =>
  [...new Set(links.map(link => link.getAttribute('href')).filter(href => new RegExp(`^/${wanted}/\\d+$`).test(href)))], kind);

// The one record of a kind that an index search returns.
async function find(page, route, kind) {
  await visit(page, route);
  const found = await linksTo(page, kind);
  assert.equal(found.length, 1, `${route} should list one ${kind} record, listed ${found}`);
  return found[0].split('/').pop();
}
async function listed(page, route, href) {
  await visit(page, route);
  return (await main(page).locator(`a[href="${href}"]`).count()) > 0;
}

// A hand-written request with a valid token, as a curious user could send it.
async function forge(page, route, data, method) {
  const token = await page.locator('meta[name=csrf-token]').getAttribute('content');
  return page.context().request.post(BASE + route, {
    form: { authenticity_token: token, ...(method && { _method: method }), ...data },
    maxRedirects: 0
  });
}

async function tabTo(page, target, label) {
  const tried = [];
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate(node => node === document.activeElement)) {
      // Custom controls may draw the ring on a neighbour or wrapper.
      const ringed = await target.evaluate(node => [node, node.nextElementSibling, node.parentElement].some(el => {
        if (!el) return false;
        const style = getComputedStyle(el);
        return (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none';
      }));
      soft(ringed, `no visible keyboard focus on ${label}`);
      return;
    }
    tried.push(await page.evaluate(() => document.activeElement?.getAttribute('href') || document.activeElement?.tagName));
  }
  assert.fail(`Tab never reached ${label}; visited ${tried.slice(0, 20).join(', ')}`);
}

async function signIn(page, email, { keyboard = false } = {}) {
  await visit(page, '/session/new');
  if (keyboard) {
    await tabTo(page, field(page, 'Email'), 'Email');
    await page.keyboard.type(email);
    await tabTo(page, field(page, 'Password'), 'Password');
    await page.keyboard.type(PASSWORD);
  } else {
    await field(page, 'Email').fill(email);
    await field(page, 'Password').fill(PASSWORD);
  }
  await submit(page, button(page, 'Sign in'), 303);
  assert.equal(new URL(page.url()).pathname, '/', 'sign in lands on the desk');
}

async function addTool(page, name, code, notes = 'Check the blade guard.') {
  await visit(page, '/tools/new');
  await field(page, 'Tool name').fill(name);
  await field(page, 'Asset code').fill(code);
  await field(page, 'Category').fill('Carpentry');
  await field(page, 'Notes').fill(notes);
  await submit(page, button(page, 'Add tool'), 303);
  return idAt(page, 'tools');
}

async function addMember(page, name, email) {
  await visit(page, '/members/new');
  await field(page, 'Name').fill(name);
  await field(page, 'Email').fill(email);
  await field(page, 'Phone').fill('0161 555 0142');
  await submit(page, button(page, 'Add member'), 303);
  return idAt(page, 'members');
}

async function checkOut(page, tool, member) {
  await visit(page, `/loans/new?tool_id=${tool.id}`);
  await choose(page, 'Member', member.name);
  await submit(page, button(page, 'Check out'), 303);
  return find(page, `/loans?view=open&q=${encodeURIComponent(tool.code)}`, 'loans');
}

// ---------------------------------------------------------------------------
// The lending loop: catalogue, borrow, return damaged, repair, borrow again.
// ---------------------------------------------------------------------------
async function lending(browser, label, { phone = false, js = true, keyboard = false } = {}) {
  const manager = await open(browser, { phone, js });
  const desk = await open(browser, { phone, js });
  await signIn(manager, MANAGER);
  await signIn(desk, DESK, { keyboard });

  // Names are stored as typed, including characters HTML treats specially.
  const tool = { name: `Ladder & "steps" <3.2 m> ${RUN}${label}`, code: `QA-${RUN}-${label}` };
  const member = { name: `Priya O'Neil-Fictional ${RUN}${label}`, email: `priya.${RUN}${label}@example.org`.toLowerCase() };

  // Catalogue: a rejected entry keeps what was typed.
  await visit(manager, '/tools');
  await follow(manager, '/tools/new');
  await field(manager, 'Tool name').fill('   ');
  await field(manager, 'Asset code').fill(tool.code);
  await field(manager, 'Category').fill('Access');
  await field(manager, 'Notes').fill('Two locking pins.\nStored by the roller door.');
  await unchecked(button(manager, 'Add tool'));
  await submit(manager, button(manager, 'Add tool'), 422);
  assert.equal(await field(manager, 'Asset code').inputValue(), tool.code);
  assert.match(await field(manager, 'Notes').inputValue(), /Two locking pins\.\r?\nStored by/);
  await field(manager, 'Tool name').fill(tool.name);
  await submit(manager, button(manager, 'Add tool'), 303);
  tool.id = idAt(manager, 'tools');
  await sees(manager, tool.name);

  // Desk staff add members and keep their contacts up to date.
  await visit(desk, '/members');
  await follow(desk, '/members/new');
  assert.equal(await checkbox(desk, 'Suspended').count(), 0, 'desk staff cannot set suspension');
  await field(desk, 'Name').fill('   ');
  await field(desk, 'Email').fill(member.email);
  await field(desk, 'Phone').fill('0161 555 0100');
  await unchecked(button(desk, 'Add member'));
  await submit(desk, button(desk, 'Add member'), 422);
  assert.equal(await field(desk, 'Email').inputValue(), member.email);
  await field(desk, 'Name').fill(member.name);
  await submit(desk, button(desk, 'Add member'), 303);
  member.id = idAt(desk, 'members');
  await follow(desk, `/members/${member.id}/edit`);
  await field(desk, 'Phone').fill('0161 555 0177');
  await submit(desk, button(desk, 'Save changes'), 303);
  await sees(desk, '0161 555 0177');

  // Check out from the tool: it arrives selected, with a due date suggested.
  await visit(desk, `/tools?q=${encodeURIComponent(tool.code)}`);
  await follow(desk, `/tools/${tool.id}`);
  await follow(desk, `/loans/new?tool_id=${tool.id}`);
  assert.equal(await field(desk, 'Tool').inputValue(), tool.id);
  assert(await field(desk, 'Due date').inputValue() > inDays(0), 'a future due date is suggested');
  await choose(desk, 'Member', member.name);
  await field(desk, 'Due date').fill(inDays(-30));
  await unchecked(button(desk, 'Check out'));
  await submit(desk, button(desk, 'Check out'), 422);
  assert.equal(await field(desk, 'Tool').inputValue(), tool.id, 'tool kept');
  assert.equal(await field(desk, 'Member').inputValue(), member.id, 'member kept');
  assert.equal(await field(desk, 'Due date').inputValue(), inDays(-30), 'due date kept');
  await field(desk, 'Due date').fill(inDays(7));
  await submit(desk, button(desk, 'Check out'), 303);
  const loan = await find(desk, `/loans?view=open&q=${encodeURIComponent(tool.code)}`, 'loans');

  // One open loan per tool, whatever the request says.
  assert(await listed(desk, `/tools?status=on_loan&q=${tool.code}`, `/tools/${tool.id}`), 'listed as on loan');
  assert(!await listed(desk, `/tools?status=available&q=${tool.code}`, `/tools/${tool.id}`), 'not listed as available');
  await visit(desk, '/loans/new');
  assert(!await offers(desk, 'Tool', tool.name), 'a lent tool is not offered');
  const double = await forge(desk, '/loans',
    { 'loan[tool_id]': tool.id, 'loan[member_id]': member.id, 'loan[due_on]': inDays(7) });
  assert.equal(double.status(), 422, 'second checkout of a lent tool');
  await find(desk, `/loans?view=open&q=${tool.code}`, 'loans');

  // A borrowed tool cannot be retired, nor its borrower suspended.
  await visit(manager, `/members/${member.id}/edit`);
  await tick(manager, 'Suspended');
  await submit(manager, button(manager, 'Save changes'), 422);
  await visit(manager, `/tools/${tool.id}/edit`);
  await tick(manager, 'Retired');
  await submit(manager, button(manager, 'Save changes'), 422);
  assert(await listed(manager, `/tools?status=on_loan&q=${tool.code}`, `/tools/${tool.id}`));

  // Back at the counter: find the loan from the desk, then return it damaged.
  await visit(desk, '/');
  await field(desk, 'Find a loan to return').fill(tool.code);
  await settle(desk, () => button(desk, 'Find loan').click());
  const direct = desk.locator(`a[href="/loans/${loan}/return"]`).filter({ visible: true });
  if (!await direct.count()) await follow(desk, `/loans/${loan}`);
  await follow(desk, `/loans/${loan}/return`);

  await sees(desk, tool.code);
  await sees(desk, 'Two locking pins.');
  const note = 'Back with mud on the feet.';
  const issue = `Left locking pin is bent ${RUN}${label}`;
  const needsRepair = checkbox(desk, 'Needs repair');
  const done = button(desk, 'Return tool');
  if (keyboard) {
    await tabTo(desk, field(desk, 'Return note'), 'Return note');
    await desk.keyboard.type(note);
    await tabTo(desk, needsRepair, 'Needs repair');
    await desk.keyboard.press('Space');
    assert(await needsRepair.isChecked());
    await tabTo(desk, field(desk, 'Issue'), 'Issue');
    await desk.keyboard.type('   ');
    await tabTo(desk, done, 'Return tool');
    await unchecked(done);
  } else {
    await field(desk, 'Return note').fill(note);
    await tick(desk, 'Needs repair');
    await field(desk, 'Issue').fill('   ');
    await unchecked(done);
  }
  await submit(desk, done, 422, keyboard);
  assert.equal(await field(desk, 'Return note').inputValue(), note, 'return note kept');
  assert(await needsRepair.isChecked(), 'repair flag kept');
  const errorLink = main(desk).getByRole('link', { name: 'Describe what needs repair' });
  assert(await errorLink.isVisible(), 'return rejection links to the issue');
  await errorLink.click();
  await desk.locator('#loan_issue:focus').waitFor({ state: 'attached' });
  await field(desk, 'Issue').fill(issue);
  await submit(desk, button(desk, 'Return tool'), 303);

  assert(await listed(desk, `/tools?status=in_repair&q=${tool.code}`, `/tools/${tool.id}`), 'listed as in repair');
  const repair = await find(desk, `/repairs?view=open&q=${tool.code}`, 'repairs');
  await follow(desk, `/repairs/${repair}`);
  await sees(desk, issue);
  assert.equal(await button(desk, 'Complete repair').count(), 0, 'desk staff cannot complete');
  const refused = await forge(desk, `/repairs/${repair}/complete`, { 'repair[resolution]': 'Forged' }, 'patch');
  assert.equal(refused.status(), 403, 'desk completion');

  // A second return of the same loan changes nothing.
  const again = await forge(desk, `/loans/${loan}/close`, { 'loan[return_note]': 'FORGED RETURN' }, 'patch');
  assert(again.status() < 500);
  await visit(desk, `/loans/${loan}`);
  await sees(desk, note);
  await lacks(desk, 'FORGED RETURN');

  // The manager completes the repair; a blank resolution is rejected.
  await visit(manager, `/repairs?view=open&q=${tool.code}`);
  await follow(manager, `/repairs/${repair}`);
  await lacks(manager, 'Forged');
  await field(manager, 'Resolution').fill('   ');
  await unchecked(button(manager, 'Complete repair'));
  await submit(manager, button(manager, 'Complete repair'), 422);
  const resolution = `Replaced both pins ${RUN}${label}`;
  await field(manager, 'Resolution').fill(resolution);
  await submit(manager, button(manager, 'Complete repair'), 303);
  await sees(manager, resolution);
  assert.equal(await button(manager, 'Complete repair').count(), 0);

  // Available again through the status filter, with history intact after reload.
  await visit(desk, '/tools');
  await field(desk, 'Search tools').fill(tool.code);
  await field(desk, 'Status').selectOption('available');
  await settle(desk, () => button(desk, 'Search').click());
  await follow(desk, `/tools/${tool.id}`);
  for (let pass = 0; pass < 2; pass++) {
    await sees(desk, member.name);
    await sees(desk, issue);
    await sees(desk, resolution);
    await desk.reload();
  }
  assert(await listed(desk, `/loans?view=returned&q=${tool.code}`, `/loans/${loan}`) ||
    (await linksTo(desk, 'loans')).includes(`/loans/${loan}`), 'returned loan is listed');
  assert(await listed(desk, `/repairs?view=completed&q=${tool.code}`, `/repairs/${repair}`), 'completed repair is listed');

  // Borrow again from the member, and return it sound. An issue typed while
  // "Needs repair" is unticked must not open a repair (no-JavaScript case).
  await visit(desk, `/members/${member.id}`);
  await follow(desk, `/loans/new?member_id=${member.id}`);
  assert.equal(await field(desk, 'Member').inputValue(), member.id);
  await choose(desk, 'Tool', tool.name);
  await submit(desk, button(desk, 'Check out'), 303);
  const second = await find(desk, `/loans?view=open&q=${tool.code}`, 'loans');
  await visit(desk, `/loans/${second}/return`);
  if (js) {
    assert(!await field(desk, 'Issue').isEnabled() || !await field(desk, 'Issue').isVisible(),
      'Issue waits for "Needs repair"');
  } else {
    await field(desk, 'Issue').fill('Stray text with the box unticked');
  }
  await submit(desk, button(desk, 'Return tool'), 303);
  assert(await listed(desk, `/tools?status=available&q=${tool.code}`, `/tools/${tool.id}`));
  await visit(desk, `/repairs?view=open&q=${tool.code}`);
  assert.deepEqual(await linksTo(desk, 'repairs'), [], 'no repair from an unticked box');

  // Retired tools and suspended members drop out of lending.
  await visit(manager, `/tools/${tool.id}/edit`);
  await tick(manager, 'Retired');
  await submit(manager, button(manager, 'Save changes'), 303);
  assert(await listed(manager, `/tools?status=retired&q=${tool.code}`, `/tools/${tool.id}`));
  await visit(manager, `/members/${member.id}/edit`);
  await tick(manager, 'Suspended');
  await submit(manager, button(manager, 'Save changes'), 303);
  assert(await listed(manager, `/members?view=suspended&q=${encodeURIComponent(member.email)}`, `/members/${member.id}`));
  await visit(desk, '/loans/new');
  assert(!await offers(desk, 'Tool', tool.name), 'retired tool is not offered');
  assert(!await offers(desk, 'Member', member.name), 'suspended member is not offered');
  const retired = await forge(desk, '/loans',
    { 'loan[tool_id]': tool.id, 'loan[member_id]': member.id, 'loan[due_on]': inDays(7) });
  assert.equal(retired.status(), 422, 'lending a retired tool to a suspended member');

  await manager.context().close();
  await desk.context().close();
  console.log(`PASS ${ENGINE}: lending loop ${label} (${phone ? 'phone' : 'desktop'}, js ${js ? 'on' : 'off'}${keyboard ? ', keyboard return' : ''})`);
}

async function permissions(browser) {
  const visitor = await open(browser);
  for (const route of ['/', '/loans', '/tools', '/members', '/repairs', '/loans/new', '/tools/new']) {
    await visit(visitor, route);
    assert.equal(new URL(visitor.url()).pathname, '/session/new', `${route} requires sign-in`);
  }
  await field(visitor, 'Email').fill(DESK);
  await field(visitor, 'Password').fill('not-the-password');
  await submit(visitor, button(visitor, 'Sign in'), 422);
  assert.equal(await field(visitor, 'Email').inputValue(), DESK, 'email kept after a failed sign-in');

  const manager = await open(browser);
  await signIn(manager, MANAGER);
  const id = await addTool(manager, `Permission drill ${RUN}`, `QA-${RUN}-P`);
  const memberId = await addMember(manager, `Permission member ${RUN}`, `perm.${RUN}@example.org`.toLowerCase());

  const desk = await open(browser);
  await signIn(desk, DESK);
  for (const [route, forbidden] of [['/tools', '/tools/new'], [`/tools/${id}`, `/tools/${id}/edit`],
    [`/tools/${id}`, `/repairs/new?tool_id=${id}`], ['/repairs', '/repairs/new']]) {
    await visit(desk, route);
    assert.equal(await desk.locator(`a[href="${forbidden}"]`).count(), 0, `${route} offers ${forbidden} to desk staff`);
  }
  for (const route of ['/tools/new', `/tools/${id}/edit`, '/repairs/new']) {
    const response = await visit(desk, route, 403);
    assert.match(response.headers()['content-type'], /text\/html/);
    await follow(desk, '/');
  }
  for (const [route, data, method] of [
    ['/tools', { 'tool[name]': 'Forged', 'tool[code]': `QA-${RUN}-F`, 'tool[category]': 'x' }],
    [`/tools/${id}`, { 'tool[retired]': '1' }, 'patch'],
    ['/repairs', { 'repair[tool_id]': id, 'repair[issue]': 'Forged' }]
  ]) {
    assert.equal((await forge(desk, route, data, method)).status(), 403, `desk ${method || 'post'} ${route}`);
  }
  // Allowed contact edit that smuggles suspension: contacts save, the flag does not.
  const smuggled = await forge(desk, `/members/${memberId}`,
    { 'member[phone]': '0161 555 0199', 'member[suspended]': '1' }, 'patch');
  assert(smuggled.status() === 303 || smuggled.status() === 403, `member update: ${smuggled.status()}`);
  assert(!await listed(desk, `/members?view=suspended&q=${encodeURIComponent(RUN)}`, `/members/${memberId}`),
    'desk staff suspended a member');

  // Sign out with the button staff see, then the session is gone.
  await visit(desk, '/');
  if (!await button(desk, 'Sign out').isVisible()) await desk.getByRole('button', { name: /^Open / }).click();
  await submit(desk, button(desk, 'Sign out'), 303);
  await visit(desk, '/loans');
  assert.equal(new URL(desk.url()).pathname, '/session/new');
  for (const page of [visitor, manager, desk]) await page.context().close();
  console.log(`PASS ${ENGINE}: sign-in, manager permissions and sign-out`);
}

// ---------------------------------------------------------------------------
// Visual audit
// ---------------------------------------------------------------------------
async function inspect(page, name, { phone, theme }) {
  const width = page.viewportSize().width;
  const state = await page.evaluate(limit => {
    const content = document.querySelector('main');
    const scrolls = el => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true;
      }
      return false;
    };
    const outside = [...content.querySelectorAll('*')].filter(el => {
      const box = el.getBoundingClientRect();
      return box.width > 1 && box.height > 1 && (box.right > limit + 1 || box.left < -1) && !scrolls(el);
    }).slice(0, 3).map(el => `${el.tagName} "${el.textContent.trim().slice(0, 40)}"`);
    const ids = [...document.querySelectorAll('[id]')].map(el => el.id);
    // Paint the computed colour to read it whatever notation the engine reports.
    let paint = 'rgb(255, 255, 255)';
    for (let el = content; el; el = el.parentElement) {
      const color = getComputedStyle(el).backgroundColor;
      if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') { paint = color; break; }
    }
    const pen = document.createElement('canvas').getContext('2d');
    pen.fillStyle = paint;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b] = pen.getImageData(0, 0, 1, 1).data;
    const coarse = matchMedia('(pointer: coarse)').matches;
    const small = coarse ? [...content.querySelectorAll('button, select, textarea, input:not([type=hidden]):not([type=checkbox]):not([type=radio])')]
      .filter(el => { const box = el.getBoundingClientRect(); return box.height > 1 && box.height < 40; })
      .slice(0, 3).map(el => `${el.tagName} "${(el.textContent || el.name).trim().slice(0, 30)}" ${Math.round(el.getBoundingClientRect().height)}px`) : [];
    return {
      sideways: document.documentElement.scrollWidth > limit + 1,
      outside, small,
      mains: document.querySelectorAll('main').length,
      headings: document.querySelectorAll('h1').length,
      duplicates: [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))],
      clipped: [...content.querySelectorAll('table')].filter(el =>
        el.scrollWidth > el.parentElement.clientWidth + 1).map(el => el.outerHTML.slice(0, 100)),
      usable: content.getBoundingClientRect().width,
      light: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
    };
  }, width);
  soft(!state.clipped.length, `${name}: table needs horizontal scroll: ${state.clipped}`);
  soft(!state.sideways, `${name}: page scrolls sideways`);
  soft(!state.outside.length, `${name}: outside the viewport: ${state.outside.join('; ')}`);
  soft(!state.small.length, `${name}: small touch targets: ${state.small.join('; ')}`);
  soft(state.mains === 1, `${name}: ${state.mains} main landmarks`);
  soft(state.headings === 1, `${name}: ${state.headings} h1 elements`);
  soft(!state.duplicates.length, `${name}: duplicate ids ${state.duplicates.join(', ')}`);
  soft(!phone || state.usable >= width * 0.8, `${name}: main is only ${Math.round(state.usable)}px wide`);
  soft(theme === 'dark' ? state.light < 0.25 : state.light > 0.7,
    `${name}: background does not follow the ${theme} scheme (${state.light.toFixed(2)})`);

  // Evaluated rather than injected as a script tag, so a CSP cannot block it.
  await page.evaluate(axeSource);
  const violations = await page.evaluate(async tags => {
    const report = await axe.run(document, { elementRef: true, runOnly: { type: 'tag', values: tags } });
    const failures = [];
    for (const rule of report.violations) {
      for (const node of rule.nodes) {
        const el = node.element;
        // A sticky footer can cover a slice of a row at this scroll position.
        // Confirm that the real target scrolls clear and passes the same rule.
        if (rule.id === 'target-size' && el && node.failureSummary.includes('partially obscured')) {
          const { scrollX: x, scrollY: y } = window;
          el.scrollIntoView({ block: 'center' });
          const box = el.getBoundingClientRect();
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          const retry = await axe.run(el, { runOnly: ['target-size'] });
          window.scrollTo(x, y);
          if (el.contains(hit) && box.width >= 24 && box.height >= 24 &&
              retry.passes.some(r => r.id === 'target-size') && !retry.violations.length) continue;
        }
        failures.push(rule.id + ' ' + node.target.join(' ') + ': ' + node.failureSummary);
      }
    }
    return failures;
  }, WCAG);
  soft(!violations.length, `${name}: axe ${violations.join('; ')}`);
}

const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });

async function audit(browser) {
  const manager = await open(browser);
  await signIn(manager, MANAGER);

  // Long names and an unbroken token, on loan and in repair, so they reach
  // the desk, every index and the detail pages.
  const token = 'ExtensionPoleAttachmentWithAnUnbrokenSupplierReference0123456789';
  const long = {
    name: `Heavy-duty petrol long-reach hedge trimmer with detachable pole saw and shoulder harness ${RUN}`,
    code: `QA-${RUN}-L1`
  };
  long.id = await addTool(manager, long.name, long.code, `${token}\nReturn with the blade cover fitted and the tank empty.`);
  const broken = { id: await addTool(manager, `Workbench ${token} ${RUN}`, `QA-${RUN}-L2`), code: `QA-${RUN}-L2` };
  const member = {
    name: `Alexandrina Featherstonehaugh-Oyelaran of the Northbank Allotment Association ${RUN}`,
    email: `alexandrina.featherstonehaugh.oyelaran.allotments.${RUN}@long-neighbourhood-domain.example.org`.toLowerCase()
  };
  member.id = await addMember(manager, member.name, member.email);
  const loan = await checkOut(manager, long, member);
  await visit(manager, `/repairs/new?tool_id=${broken.id}`);
  await field(manager, 'Issue').fill(`Vice jaw does not close.\n${token}`);
  await submit(manager, button(manager, 'Open repair'), 303);
  const repair = await find(manager, `/repairs?view=open&q=${broken.code}`, 'repairs');

  const screens = [
    ['desk', '/'], ['loans-open', '/loans'], ['loans-today', '/loans?view=today'], ['loans-overdue', '/loans?view=overdue'],
    ['loans-returned', '/loans?view=returned'], ['loan', `/loans/${loan}`], ['loan-new', '/loans/new'],
    ['loan-return', `/loans/${loan}/return`], ['tools', '/tools'], ['tool', `/tools/${long.id}`],
    ['tool-new', '/tools/new'], ['tool-edit', `/tools/${long.id}/edit`], ['members', '/members'],
    ['member', `/members/${member.id}`], ['member-new', '/members/new'], ['member-edit', `/members/${member.id}/edit`],
    ['repairs', '/repairs'], ['repair', `/repairs/${repair}`], ['repair-new', '/repairs/new'],
    ['search-empty', '/tools?q=nothing-matches-this-zzzz'], ['members-empty', '/members?q=nothing-matches-this-zzzz']
  ];
  // Rejected and open states, reached the way staff reach them.
  const states = {
    'loan-invalid': async page => {
      await visit(page, `/loans/new?member_id=${member.id}`);
      await unchecked(button(page, 'Check out'));
      await submit(page, button(page, 'Check out'), 422);
    },
    'return-repair-open': async page => {
      await visit(page, `/loans/${loan}/return`);
      await tick(page, 'Needs repair');
      await field(page, 'Issue').fill(`Starter cord frayed. ${token}`);
    },
    'return-invalid': async page => {
      await visit(page, `/loans/${loan}/return`);
      await tick(page, 'Needs repair');
      await field(page, 'Issue').fill('   ');
      await unchecked(button(page, 'Return tool'));
      await submit(page, button(page, 'Return tool'), 422);
    },
    'tool-invalid': async page => {
      await visit(page, '/tools/new');
      await unchecked(button(page, 'Add tool'));
      await submit(page, button(page, 'Add tool'), 422);
    },
    'member-invalid': async page => {
      await visit(page, '/members/new');
      await field(page, 'Email').fill('sam at example');
      await unchecked(button(page, 'Add member'));
      await submit(page, button(page, 'Add member'), 422);
      await page.locator('#member-form [role=alert]:focus').waitFor({ state: 'attached' });
      await main(page).getByRole('link', { name: "Name can't be blank" }).click();
      await page.locator('#member_name:focus').waitFor({ state: 'attached' });
      assert.equal(await field(page, 'Email').inputValue(), 'sam at example', 'email kept');
    },
    'member-suspend-rejected': async page => {
      await visit(page, `/members/${member.id}/edit`);
      await tick(page, 'Suspended');
      await submit(page, button(page, 'Save changes'), 422);
      assert(await checkbox(page, 'Suspended').isChecked(), 'suspension kept');
    }
  };

  const variants = [
    { id: 'desktop-light', phone: false, theme: 'light' },
    { id: 'phone-dark', phone: true, theme: 'dark' },
    { id: 'desktop-dark', phone: false, theme: 'dark', only: /^(desk|tools|loan-new|loan-invalid|member)$/ },
    { id: 'phone-light', phone: true, theme: 'light', only: /^(desk|tools|loan-new|loan-invalid|member)$/ }
  ];
  const links = new Set();
  for (const variant of variants) {
    const wanted = name => !variant.only || variant.only.test(name);
    const page = await open(browser, variant);
    await visit(page, '/session/new');
    await inspect(page, `${variant.id} sign-in`, variant);
    await shot(page, `${variant.id}-sign-in`);
    await signIn(page, MANAGER);
    await follow(page, '/loans?view=today');
    const due = main(page).locator('a[aria-current="page"]');
    assert.match(await due.first().innerText(), /Due today \([1-9]\d*\)/);
    assert.equal(await main(page).getByText('Overdue', { exact: true }).count(), 0);

    const take = async name => {
      await inspect(page, `${variant.id} ${name}`, variant);
      await shot(page, `${variant.id}-${name}`);
      if (variant.phone && name === 'return-invalid') {
        // The sticky navigation can sit just below this checkbox after a 422.
        const repair = page.locator('#loan_needs_repair');
        await repair.scrollIntoViewIfNeeded();
        await repair.focus();
        const usable = await repair.evaluate(input => {
          const r = input.getBoundingClientRect();
          return r.width >= 24 && r.height >= 24 &&
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === input;
        });
        soft(usable, 'Needs repair: native target hidden or too small on a rejected return');
        await page.screenshot({path: path.join(OUT, `${variant.id}-return-target.png`)});
      }
      for (const href of await page.locator('a[href^="/"]').evaluateAll(all => all.map(a => a.getAttribute('href')))) {
        links.add(href);
      }
    };
    for (const [name, route] of screens.filter(([name]) => wanted(name))) {
      await visit(page, route);
      await take(name);
    }
    for (const [name, prepare] of Object.entries(states).filter(([name]) => wanted(name))) {
      await prepare(page);
      await take(name);
    }

    if (variant.id === 'phone-dark') {
      // Check the gap between a stacked phone table and the desktop rail.
      // A page can fit while its last column is still out of reach.
      for (const route of ['/', '/loans', '/members', '/repairs', '/members/' + member.id]) {
        await visit(page, route);
        for (const width of [320, 690, 760, 994, 1024]) {
          await page.setViewportSize({ width, height: 844 });
          const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 &&
            [...document.querySelectorAll('main table')].every(el => el.scrollWidth <= el.parentElement.clientWidth + 1));
          soft(fits, route + ' has clipped columns at ' + width);
          if (route === '/loans' && [320, 994].includes(width)) await shot(page, 'loans-' + width);
        }
      }
      await page.setViewportSize({ width: 390, height: 844 });
    }

    if (variant.phone) {
      // Touch navigation: whatever the drawer holds must be usable when open.
      await visit(page, '/');
      const toggle = page.getByRole('button', { name: /^Open / });
      if (await toggle.isVisible()) {
        await toggle.tap();
        await button(page, 'Sign out').waitFor();
        await page.screenshot({ path: path.join(OUT, `${variant.id}-navigation-open.png`) });
      } else {
        soft(false, `${variant.id}: no navigation drawer button`);
      }
    } else {
      await visit(page, '/');
      await page.keyboard.press('Tab');
      // WebKit's Tab order leaves links out on some platforms.
      if (ENGINE !== 'webkit') {
        const skip = page.getByRole('link', { name: 'Skip to content' });
        soft(await skip.evaluate(node => node === document.activeElement), `${variant.id}: skip link is not first in Tab order`);
        await page.screenshot({ path: path.join(OUT, `${variant.id}-focus-skip.png`) });
        await page.keyboard.press('Enter');
        // Turbo updates fragment focus asynchronously.
        await page.locator('main:focus-within').waitFor({ state: 'attached' });
      }
      await visit(page, `/loans/${loan}/return`);
      await tabTo(page, button(page, 'Return tool'), 'Return tool');
      await page.screenshot({ path: path.join(OUT, `${variant.id}-focus-return.png`) });
    }
    await page.context().close();
  }

  // The desk account's 403 page.
  for (const variant of variants.slice(0, 2)) {
    const page = await open(browser, variant);
    await signIn(page, DESK);
    await visit(page, '/tools/new', 403);
    await inspect(page, `${variant.id} forbidden`, variant);
    await shot(page, `${variant.id}-forbidden`);
    await page.context().close();
  }

  // Every link rendered for a manager goes somewhere.
  for (const href of links) {
    const response = await manager.context().request.get(BASE + href);
    soft(response.status() < 400, `dead link ${href}: ${response.status()}`);
  }
  await manager.context().close();
  console.log(`PASS ${ENGINE}: visual audit captured in ${OUT}; ${links.size} links checked`);
}

(async () => {
  assert(BASE, 'TOOLROOM_URL is required');
  assert(PASSWORD.length >= 10, 'TOOLROOM_PASSWORD (10+ characters) is required');
  assert(/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(BASE),
    'this suite writes records: point it only at a disposable loopback server');
  assert(['chromium', 'firefox', 'webkit'].includes(ENGINE), 'unknown browser engine');
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  let failure;
  try {
    await lending(browser, 'A', { keyboard: true });
    await lending(browser, 'B', { phone: true, js: false });
    await permissions(browser);
    await audit(browser);
  } catch (error) {
    failure = error;
    // The last screen of each open page is usually the quickest explanation.
    const pages = browser.contexts().flatMap(context => context.pages());
    await Promise.all(pages.map((page, i) => shot(page, `failure-${i + 1}`).catch(() => {})));
  } finally {
    await browser.close();
  }
  if (defects.length) console.error(`\n${defects.length} audit finding(s):\n- ${[...new Set(defects)].join('\n- ')}`);
  if (failure) throw failure;
  assert.equal(defects.length, 0, 'audit findings');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
