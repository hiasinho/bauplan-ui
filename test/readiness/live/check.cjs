const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const {chromium, firefox, webkit} = require('playwright-core');

const root = path.resolve(__dirname, '../../..');
const engine = process.env.READINESS_ENGINE || 'chromium';
assert(['chromium', 'firefox', 'webkit'].includes(engine), 'unsupported READINESS_ENGINE');
const output = path.join(root, 'build/25-live', engine);
const log = [];
const shot = (page, name) => page.screenshot({fullPage: true, path: path.join(output, `${name}.png`)});
const title = page => page.getByRole('textbox', {name: 'Title'});
const version = page => page.locator('input[type=hidden][name="drawing[lock_version]"]');

async function designer(browser, url, phone) {
  // browser.newPage creates a fresh browser context, including its own Rails session.
  const page = await browser.newPage(phone
    ? {viewport: {width: 360, height: 760}, colorScheme: 'dark', hasTouch: true}
    : {viewport: {width: 1100, height: 800}});
  page.setDefaultTimeout(8000);
  const name = phone ? 'phone' : 'desktop';
  const record = entry => log.push({name, ...entry});
  page.on('pageerror', error => record({error: error.message}));
  page.on('websocket', socket => {
    if (socket.url() !== url.replace('http:', 'ws:') + '/cable') return;
    socket.on('framereceived', ({payload}) => {
      const {type, message, identifier} = JSON.parse(payload);
      if (!identifier || JSON.parse(identifier).channel !== 'Turbo::StreamsChannel') return;
      if (type === 'confirm_subscription') record({subscribed: socket.url()});
      if (message?.includes('action="refresh"')) record({refresh: message});
    });
  });
  page.on('response', response => {
    const request = response.request();
    if (new URL(response.url()).pathname !== '/') return;
    const fields = new URLSearchParams(request.postData());
    record({method: request.method(), status: response.status(), requestId: request.headers()['x-turbo-request-id'],
      title: fields.get('drawing[title]') ?? undefined, revision: fields.get('drawing[lock_version]') ?? undefined});
  });
  await page.addInitScript(() => {
    window.morphs = 0;
    document.addEventListener('turbo:render', event => {
      if (event.detail.renderMethod === 'morph') window.morphs++;
    });
  });
  await page.goto(url + (phone ? '/?theme=dark' : '/'));
  await connected(page);
  assert(log.some(e => e.name === name && e.subscribed), `${name}: no websocket subscription`);
  if (phone) assert.equal(await page.locator('body').getAttribute('data-theme'), 'dark');
  await clean(page, 0, 'Roof lantern detail');
  return {page, name};
}

async function connected(page) {
  await page.locator('#studio[connected]').waitFor({state: 'attached'});
}

async function saved(page, revision, value) {
  const saved = page.locator('#saved');
  await saved.getByText(`Saved · Revision ${revision}`, {exact: true}).waitFor();
  assert.equal(await saved.getByRole('heading').innerText(), value);
}

async function clean(page, revision, value) {
  await saved(page, revision, value);
  await page.locator(`#drawing_lock_version[value="${revision}"]`).waitFor({state: 'attached'});
  assert.equal(await version(page).inputValue(), String(revision));
  const field = page.locator('#drawing_title');
  assert.equal(await field.inputValue(), value);
  assert.equal(await field.getAttribute('aria-invalid'), null);
}

async function draft(page, value) {
  await title(page).fill(value);
  await page.keyboard.press('Home');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
  const form = await page.locator('#editor').elementHandle();
  return async revision => {
    assert(await form.evaluate(el => el === document.querySelector('#editor')), 'original editor was replaced');
    assert.deepEqual(await title(page).evaluate(el => [el.value, document.activeElement === el,
      el.selectionStart, el.selectionEnd]), [value, true, 0, 3]);
    assert.equal(await version(page).inputValue(), String(revision));
  };
}

async function submit(page, status, value, revision, trigger) {
  const response = page.waitForResponse(r => r.request().method() === 'POST');
  await trigger();
  const result = await response;
  assert.equal(result.status(), status);
  const fields = new URLSearchParams(result.request().postData());
  assert.equal(fields.get('drawing[title]'), value);
  assert.equal(fields.get('drawing[lock_version]'), String(revision));
  return result.request().headers()['x-turbo-request-id'];
}

const tab = page => page.keyboard.press('Tab');
async function publish(author, peer, revision, value, newer, trigger = tab) {
  const {page} = author;
  const count = await peer.page.evaluate(() => window.morphs);
  const start = log.length;
  await title(page).fill(value);
  // Hold a real outbound POST at the network boundary, not a synthetic response.
  let checkNewer, editError;
  if (newer) {
    await page.route(page.url(), async route => {
      try {
        assert.equal(route.request().method(), 'POST');
        checkNewer = await draft(page, newer);
        await checkNewer(revision - 1);
      } catch (error) {
        editError = error;
      } finally {
        await route.continue();
      }
    }, {times: 1});
  }
  const id = await submit(page, 200, value, revision - 1, () => trigger(page));
  if (editError) throw editError;
  assert(id, 'Turbo must assign a request ID');
  await saved(page, revision, value);
  await peer.page.waitForFunction(count => window.morphs > count, count);
  await saved(peer.page, revision, value);
  const events = log.slice(start).filter(e => e.name === peer.name);
  const delivery = events.findIndex(e => e.refresh?.includes(`request-id="${id}"`));
  assert(delivery >= 0, 'missing peer websocket refresh for this save');
  assert(events.slice(delivery + 1).some(e => e.method === 'GET' && e.status === 200), 'no refresh GET');
  log.push({name: peer.name, morph: revision, value});
  if (newer) {
    assert(checkNewer, 'POST was not delayed');
    await checkNewer(revision);
  } else await clean(page, revision, value);
  return checkNewer;
}

async function rejected(page, value, message, revision, previous, current = revision) {
  await submit(page, 422, value, revision, () => tab(page));
  await page.getByText(message).waitFor();
  assert.equal(await title(page).inputValue(), value);
  assert.equal(await title(page).getAttribute('aria-invalid'), 'true');
  await saved(page, current, previous);
  assert.equal(await version(page).inputValue(), String(current));
  await connected(page);
}

async function run(browser, url) {
  const a = await designer(browser, url, false);
  const b = await designer(browser, url, true);
  const local = 'Oak frame · roof lantern';
  const remote = 'North roof lantern';
  const checkDraft = await draft(a.page, local);
  await checkDraft(0);
  await shot(a.page, 'before');
  await publish(b, a, 1, remote);
  await checkDraft(0);
  await shot(a.page, 'peer-refresh');

  // A preserved hidden revision is meaningful: Rails must reject the stale write.
  await rejected(a.page, local, /changed since you started/i, 0, remote, 1);
  await shot(a.page, 'conflict');
  const agreed = 'North roof lantern · oak frame';
  await publish(a, b, 2, agreed, null, page => page.getByRole('button', {name: 'Save title'}).click());
  await clean(b.page, 2, agreed);
  await title(b.page).fill('Oak');
  await rejected(b.page, 'Oak', /too short/i, 2, agreed);
  await shot(b.page, 'invalid');
  await a.page.reload();
  await connected(a.page);
  await clean(a.page, 2, agreed);

  const corrected = 'Oak frame · north elevation';
  await publish(b, a, 3, corrected);
  await clean(a.page, 3, corrected);
  await shot(b.page, 'recovered');
  const sent = 'Oak frame · joint detail';
  const unsent = 'Oak frame · joint detail and fixings';
  const pending = await publish(b, a, 4, sent, unsent);
  await clean(a.page, 4, sent);
  const final = 'Oak frame · joint detail at ridge';
  await publish(a, b, 5, final);
  await pending(4);
  await shot(b.page, 'pending');
  await a.page.reload();
  await clean(a.page, 5, final);
  // A second workflow: closing a popover saves, moving focus within it does not.
  await a.page.goto(url + '/?editor=popover');
  await connected(a.page);
  await rejected(b.page, unsent, /changed since you started/i, 4, final, 5);
  const opener = a.page.getByRole('button', {name: 'Edit title'});
  const edit = a.page.getByRole('dialog', {name: 'Drawing title'});
  await opener.press('Enter');
  await edit.waitFor();
  const tentative = 'Ridge detail · west';
  const keepOpen = await draft(a.page, tentative);
  await publish(b, a, 6, 'Ridge detail · north');
  await keepOpen(5);
  assert.equal(await opener.getAttribute('aria-expanded'), 'true');
  await shot(a.page, 'popover-refresh');
  await a.page.keyboard.press('Tab');
  assert.equal(await edit.getByRole('button', {name: 'Save title'}).evaluate(el => el === document.activeElement), true);
  const close = page => page.keyboard.press('Escape');
  await submit(a.page, 422, tentative, 5, () => close(a.page));
  await a.page.getByText(/changed since you started/i).waitFor();
  await saved(a.page, 6, 'Ridge detail · north');
  assert.equal(await title(a.page).inputValue(), tentative);
  await shot(a.page, 'popover-conflict');
  await publish(a, b, 7, 'Ridge detail · north and west');
  await clean(b.page, 7, 'Ridge detail · north and west');
  await opener.press('Enter');
  await edit.waitFor();
  const south = 'Ridge detail · south';
  await publish(a, b, 8, south, null, close);
  await edit.waitFor({state: 'hidden'});
  await clean(b.page, 8, south);
  await b.page.reload();
  await connected(b.page);
  await clean(b.page, 8, south);

  // A refresh visit can abort an in-flight Turbo submit. Hold the POST before
  // Rails sees it, then require visible recovery even with the popover shut.
  const interrupted = 'Ridge detail · awaiting review';
  const next = 'Ridge detail · approved';
  await opener.press('Enter');
  await title(a.page).fill(interrupted);
  let release, held;
  const gate = new Promise(resolve => { release = resolve; });
  const blocked = new Promise(resolve => { held = resolve; });
  const intercept = async route => {
    if (route.request().method() !== 'POST') return route.continue();
    held();
    await gate;
    await route.continue().catch(() => {}); // browser may already have canceled it
  };
  await a.page.route(a.page.url(), intercept);
  try {
    await close(a.page);
    await Promise.race([blocked, new Promise((_, reject) =>
      setTimeout(() => reject(new Error('No popover save')), 8000).unref())]);
    await publish(b, a, 9, next, null, page => page.getByRole('button', {name: 'Save title'}).click());
    await a.page.getByText(/Save interrupted/).waitFor();
    await shot(a.page, 'interrupted');
  } finally {
    release();
    await a.page.unrouteAll({behavior: 'wait'});
  }
  await opener.press('Enter');
  assert.equal(await title(a.page).inputValue(), interrupted);
  await submit(a.page, 422, interrupted, 8, () => close(a.page));
  await a.page.getByText(/changed since you started/i).waitFor();

  // A rejected editor must survive a later peer broadcast, including its
  // validation feedback and lock version, without any further local input.
  const last = 'Ridge detail · ready for issue';
  await publish(b, a, 10, last);
  assert.equal(await title(a.page).inputValue(), interrupted);
  assert.equal(await title(a.page).getAttribute('aria-invalid'), 'true');
  assert.equal(await version(a.page).inputValue(), '9');
  await b.page.reload();
  await clean(b.page, 10, last);
  // An older validation response must not erase text typed after submission.
  const newer = 'Lantern with roof framing';
  await title(b.page).fill('Oak');
  await b.page.route(b.page.url(), async route => {
    try { await title(b.page).fill(newer); }
    finally { await route.continue(); }
  }, {times: 1});
  await submit(b.page, 422, 'Oak', 10, () => tab(b.page));
  await b.page.getByText(/error is for “Oak”. Your newer edit has not been saved/i).waitFor();
  assert.equal(await title(b.page).inputValue(), newer);
  await shot(b.page, 'late-rejection');
  assert.deepEqual(log.filter(e => e.error), []);
  assert.deepEqual(log.filter(e => e.method === 'POST').map(e => e.status),
    [200, 422, 200, 422, 200, 200, 200, 422, 200, 422, 200, 200, 200, 422, 200, 422]);
}

async function main() {
  fs.mkdirSync(output, {recursive: true});
  const server = spawn('bundle', ['exec', 'ruby', 'test/readiness/live/server.rb'], {
    cwd: root, stdio: ['pipe', 'pipe', 'inherit']
  });
  const closed = once(server, 'close');
  let browser;
  try {
    const [line] = await Promise.race([once(server.stdout, 'data'), closed]);
    assert(Buffer.isBuffer(line), 'Rails exited before announcing its URL');
    const url = line.toString().trim();
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
    browser = await ({chromium, firefox, webkit})[engine].launch(engine === 'chromium'
      ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
    await run(browser, url);
  } catch (error) {
    for (const [i, context] of (browser?.contexts() || []).entries()) {
      for (const page of context.pages()) await shot(page, `failure-${i}`).catch(() => {});
    }
    throw error;
  } finally {
    try {
      await browser?.close();
    } finally {
      server.stdin.end();
      assert.equal((await closed)[0], 0, 'Rails exited abnormally');
      fs.writeFileSync(path.join(output, 'events.json'), JSON.stringify(log, null, 2) + '\n');
    }
  }
  console.log('live', engine, 'passed:', output);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
