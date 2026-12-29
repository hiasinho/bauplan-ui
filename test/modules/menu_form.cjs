// SHOTS=1 ENGINE=webkit node test/modules/menu_form.cjs
// Menu items submit real forms to a local server. The exact list of received bodies proves what was not sent.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const shots = process.env.SHOTS_DIR || path.join(root, 'build/210-menu-form/shots');
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  archive = {label: 'Archive plan', icon: 'file-archive', form: 'plan-archive'}
  review = {label: 'Request a review from the structural engineer', icon: 'message-square', detail: '12 sheets', form: 'plan-review'}
  tree = {ui: :stack, children: [
    {ui: :form, id: 'plan-edit', url: '/plans/7', method: :patch, children: [
      {ui: :split, children: [
        {ui: :text, role: :heading, text: 'Garden court'},
        {ui: :dropdown_menu, id: 'actions', align: :end, trigger: {ui: :button, label: 'Plan actions', trailing: 'chevron-down'}, items: [
          {label: 'Save plan', icon: 'check', form: 'plan-edit'}, archive, review,
          {label: 'Publish plan', icon: 'upload', detail: 'Locked', form: 'plan-archive', disabled: true}]}]},
      {ui: :input, id: 'plan-title', name: 'plan[title]', label: 'Title', required: true},
      {ui: :button, label: 'Save', type: :submit, variant: :primary, name: 'commit', value: 'save'}]},
    {ui: :context_menu, id: 'sheet', trigger: {ui: :button, label: 'Site plan.pdf'}, items: [archive]},
    {ui: :menubar, id: 'studio', label: 'Studio', menus: [{label: 'Plan', items: [review]}]},
    {ui: :form, id: 'plan-review', url: '/plans/7/reviews', method: :post, children: [
      {ui: :input, id: 'review-note', name: 'review[note]', label: 'Review note', required: true}]},
    {ui: :stack, hidden: true, children: [
      {ui: :form, id: 'plan-archive', url: '/plans/7/archive', method: :patch, children: [
        {ui: :hidden_field, name: 'plan[reason]', value: 'superseded'}]}]}]}
  puts JSON.generate(html: BauplanUI.render(tree), css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));

const ARCHIVE = ['/plans/7/archive', {_method: 'patch', 'plan[reason]': 'superseded'}];
const REVIEW = ['/plans/7/reviews', {'review[note]': 'Check the lintel'}];
const turbo = fs.readFileSync(path.join(root, 'node_modules/@hotwired/turbo/dist/turbo.es2017-umd.js'));
let posts = [];
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/turbo.js') return response.setHeader('Content-Type', 'text/javascript').end(turbo);
  if (request.method === 'GET') {
    const theme = url.searchParams.get('theme');
    return response.setHeader('Content-Type', 'text/html; charset=utf-8').end(`<!doctype html><html lang="en"><head><title>Plan</title>
      <meta name="viewport" content="width=device-width"><link rel="icon" href="data:,"><style>${fixture.css}</style>
      ${url.searchParams.has('turbo') ? '<script src="/turbo.js"></script>' : ''}<script>${fixture.js.replaceAll('</script', '<\\/script')}</script></head>
      <body class="bpu" data-theme="${theme}" data-bpu-fields><main style="padding:16px">${fixture.html}</main></body></html>`);
  }
  let body = '';
  request.on('data', chunk => { body += chunk; }).on('end', () => {
    posts.push([url.pathname, Object.fromEntries(new URLSearchParams(body))]);
    // Return to the page that sent the form, marked so the test can wait for it.
    const back = new URL(request.headers.referer);
    back.searchParams.set('saved', posts.length);
    response.writeHead(303, {Location: back.pathname + back.search}).end();
  });
});

async function check(browser, origin, {phone = false, theme = 'light', withTurbo = false}) {
  const page = await browser.newPage({viewport: {width: phone ? 360 : 900, height: 640}, hasTouch: phone,
    isMobile: phone && engine !== 'firefox', colorScheme: theme, reducedMotion: 'reduce'});
  page.setDefaultTimeout(10000);
  posts = [];
  const errors = [], expected = [];
  page.on('pageerror', e => errors.push(e.message));
  const shot = name => process.env.SHOTS && page.screenshot({animations: 'disabled',
    path: `${shots}/after-${engine}-${phone ? 'phone' : 'desktop'}-${theme}-${name}.png`});
  const activate = target => phone ? target.tap() : target.click();
  const focused = target => target.and(page.locator(':focus')).waitFor();
  // Later submissions also expose an earlier one that should not have happened.
  const sends = async (post, action) => {
    expected.push(post);
    await Promise.all([page.waitForURL(url => url.searchParams.get('saved') === String(expected.length)), action()]);
    await page.waitForLoadState();
    assert.deepEqual(posts, expected);
  };
  const listen = cancel => page.evaluate(value => {
    window.selected = [];
    document.addEventListener('bauplan-ui:select', e => {
      window.selected.push(e.detail.value);
      if (value && window.selected.length === 1) e.preventDefault();
    });
  }, cancel);
  try {
    await page.goto(`${origin}/?theme=${theme}${withTurbo ? '&turbo' : ''}`);
    const trigger = page.locator('#actions > button'), menu = page.locator('#actions > [role=menu]');
    const choice = name => menu.getByRole('menuitem', {name});
    const title = page.getByRole('textbox', {name: 'Title'}), note = page.getByRole('textbox', {name: 'Review note'});

    // The enclosing form is invalid and must stay out of it. A canceled choice sends nothing.
    await listen(true);
    await activate(trigger);
    await focused(choice('Save plan'));
    await shot('open');
    assert.deepEqual(await choice(/^Request a review/).evaluate(el => {
      const text = el.querySelector('.bpu-item-detail').firstChild, word = document.createRange();
      word.setStart(text, 3);
      word.setEnd(text, text.length);
      return [word.getClientRects().length, el.scrollWidth <= el.clientWidth];
    }), [1, true], 'A long label must not break the detail inside a word');
    await activate(choice('Archive plan'));
    assert(await menu.isVisible());
    // Disabled items stay focusable, and cannot submit by pointer or key.
    const locked = choice(/^Publish plan/);
    await locked.dispatchEvent('click');
    await page.keyboard.press('End');
    await focused(locked);
    await shot('disabled-focus');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    assert(await menu.isVisible());
    assert.deepEqual(await page.evaluate(() => window.selected), ['Archive plan']);
    await sends(ARCHIVE, () => activate(choice('Archive plan')));

    // Validation belongs to the item's form and moves focus to its field.
    await activate(trigger);
    await activate(choice(/^Request a review/));
    await focused(note);
    assert(await menu.isHidden());
    await shot('invalid');
    await note.fill('Check the lintel');
    await trigger.press('ArrowDown');
    await page.keyboard.press('r');
    await focused(choice(/^Request a review/));
    await sends(REVIEW, () => page.keyboard.press('Enter'));

    await page.locator('#sheet > button').press('Shift+F10');
    await focused(page.locator('#sheet [role=menuitem]'));
    await sends(ARCHIVE, () => page.keyboard.press('Space'));

    await note.fill('Check the lintel');
    await page.locator('#studio').getByRole('menuitem', {name: 'Plan', exact: true}).press('ArrowDown');
    await focused(page.locator('#studio [role=menu] [role=menuitem]'));
    await shot('menubar');
    await sends(REVIEW, () => page.keyboard.press('Enter'));

    // An item can submit the form around it. Enter in a field stays native: the first submitter in
    // document order acts, here the closed menu's item, so Save's name is absent. That is no selection.
    await title.fill('Garden court');
    await activate(trigger);
    await sends(['/plans/7', {_method: 'patch', 'plan[title]': 'Garden court'}], () => activate(choice('Save plan')));
    await title.fill('North court');
    await page.evaluate(() => document.addEventListener('bauplan-ui:select', () => { throw new Error('Nothing was chosen'); }));
    await sends(['/plans/7', {_method: 'patch', 'plan[title]': 'North court'}], () => title.press('Enter'));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

// Menus need the script. Without it their items stay hidden and the forms' visible buttons work.
async function withoutScript(browser, origin) {
  const page = await browser.newPage({javaScriptEnabled: false});
  page.setDefaultTimeout(10000);
  posts = [];
  try {
    await page.goto(origin);
    await page.locator('#actions > button').click();
    assert.equal(await page.locator('.bpu-menu-item').filter({visible: true}).count(), 0);
    await page.getByRole('textbox', {name: 'Title'}).fill('Garden court');
    await page.getByRole('button', {name: 'Save', exact: true}).click();
    await page.waitForURL(/saved=1/);
    assert.deepEqual(posts, [['/plans/7', {_method: 'patch', 'plan[title]': 'Garden court', commit: 'save'}]]);
  } finally { await page.close(); }
}

(async () => {
  if (process.env.SHOTS) fs.mkdirSync(shots, {recursive: true});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) for (const theme of ['light', 'dark']) await check(browser, origin, {phone, theme});
    await check(browser, origin, {withTurbo: true});
    await withoutScript(browser, origin);
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`menu_form ok (${engine})`);
})().catch(error => { console.error(error); process.exitCode = 1; });
