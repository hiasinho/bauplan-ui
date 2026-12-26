// Browser checks for dependent sections: no-JS access, predicates, nesting, validation and
// submission, reset, Turbo morph and restoration, axe, and screenshots via SCREENSHOT_DIR.
// Run: node test/modules/conditional.cjs
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');

const bundle = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require "json"
  require_relative "lib/bauplan_ui"
  when_ = ->(id, source, children, **props) { {ui: :conditional, id: id, source: source, children: children, **props} }
  field = ->(id, label, **props) { {ui: :input, id: id, name: id, label: label, **props} }
  methods = [{value: "post", label: "Post"}, {value: "courier", label: "Courier"}]
  form = {ui: :form, id: "order", url: "/orders", method: :post, children: [
    {ui: :checkbox, id: "gift", name: "gift", label: "This order is a gift"},
    when_.("gift-fields", "gift", [
      field.("message", "Card message", required: true, hint: "Printed exactly as typed, up to two lines on the card."),
      {ui: :checkbox, id: "wrap", name: "wrap", label: "Wrap it"},
      when_.("wrap-fields", "wrap", [field.("ribbon", "Ribbon colour", required: true)], checked: true, legend: "Wrapping"),
      {ui: :multi_select, id: "extras", name: "extras[]", label: "Extras", required: true,
       options: [{value: "card", label: "Card"}, {value: "stand", label: "Model stand"}]}
    ], checked: true, legend: "Gift details for the recipient, including everything printed on the accompanying card"),
    when_.("chained", "wrap", [field.("wrap_note", "Note for the wrapping desk")], checked: true),
    {ui: :native_select, id: "delivery", name: "delivery", label: "Delivery", options: methods, value: "post"},
    when_.("courier-fields", "delivery", [field.("slot", "Courier time slot", required: true)], equals: "courier", legend: "Courier"),
    {ui: :switch, id: "news", name: "news", label: "Send studio news", checked: true},
    when_.("no-news", "news", [field.("reason", "Why not?")], checked: false),
    field.("code", "Workshop code"),
    when_.("secret", "code", [{ui: :text, text: "Members entrance is on Lime Street."}], equals: "OPEN"),
    {ui: :cluster, children: [{ui: :button, label: "Place order", type: :submit, variant: :primary},
      {ui: :button, label: "Reset", type: :reset}]}
  ]}
  extra = {ui: :stack, id: "extra", dividers: true, children: [
    when_.("radio-fields", "kind_trade", [field.("vat", "VAT number")], checked: true, legend: "Trade account"),
    when_.("orphan", "nowhere", [field.("kept", "Always reachable")], equals: "x", legend: "Missing source")
  ]}
  radios = '<fieldset id="kinds"><legend>Account</legend><label><input type="radio" name="kind" id="kind_private" value="private" checked> Private</label> <label><input type="radio" name="kind" id="kind_trade" value="trade"> Trade</label></fieldset>'
  html = BauplanUI.render(form, scope: "f") + radios + BauplanUI.render(extra, scope: "x")
  choices = ->(id, name, values, **props) do
    {ui: :radio_group, id: id, name: name, label: id.capitalize, options: values.map { |v| {value: v, label: v.capitalize} }, **props}
  end
  method = choices.("method", "method", %w[post courier pickup])
  method[:options].last[:disabled] = true
  delivery = {ui: :form, id: "delivery-form", url: "/orders", method: :post, children: [
    method,
    when_.("courier", "method", [field.("slot", "Courier time slot", required: true), choices.("time", "time", %w[am pm]),
      when_.("pm-fields", "time", [field.("gate", "Gate code")], equals: "pm")], equals: "courier", legend: "Courier"),
    when_.("post-fields", "method", [field.("street", "Street")], equals: "post"),
    when_.("morning", "time", [field.("bell", "Bell")], equals: "am"),
    when_.("blank", "method", [field.("never", "Never")], equals: ""),
    {ui: :cluster, children: [{ui: :button, label: "Send order", type: :submit}, {ui: :button, label: "Clear order", type: :reset}]}
  ]}
  # The same radio name in another form, and a natively disabled group.
  scoped = {ui: :form, id: "second-form", url: "/orders", method: :post, children: [
    choices.("second", "method", %w[post courier], value: "courier"),
    when_.("scoped", "second", [field.("dock", "Dock")], equals: "courier"),
    choices.("locked", "locked", %w[post courier], value: "courier", disabled: true),
    when_.("locked-fields", "locked", [field.("seal", "Seal")], equals: "courier"),
    {ui: :button, label: "Clear second", type: :reset}
  ]}
  # Invalid in a validated tree, so written as another fragment would: both stay open.
  stray = %w[method plain].map.with_index do |source, i|
    %(<fieldset class="bpu-conditional" id="stray-#{i}" data-bpu-source="#{source}" #{i.zero? ? 'data-bpu-checked="true"' : 'data-bpu-equals="x"'}><input aria-label="Stray"></fieldset>)
  end.join
  radio_page = BauplanUI.render(delivery, scope: "r") + BauplanUI.render(scoped, scope: "s") +
    '<fieldset id="plain"><input type="radio" name="plain" value="x" aria-label="Plain"></fieldset>' + stray
  puts JSON.generate({html: html, radios: radio_page, css: BauplanUI.asset("css"), js: BauplanUI.asset("js")})
`], { cwd: root, encoding: 'utf8' }));

const turbo = fs.readFileSync(path.join(root, 'node_modules/@hotwired/turbo/dist/turbo.es2017-umd.js'), 'utf8');
const html = (body, theme) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>Conditional fixture</title>
  <link rel="stylesheet" href="/app.css"><script src="/turbo.js" defer></script><script src="/app.js" defer></script></head>
  <body style="margin:0"><main class="bpu" id="preview"${theme ? ` data-theme="${theme}"` : ''}
  style="background:var(--canvas);padding:16px;min-height:100vh"><div id="content" style="max-width:520px;display:grid;gap:18px">${body}</div></main></body></html>`;

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  const posts = [], errors = [];
  const open = async (options = {}) => {
    const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 720, height: 900 }, ...options });
    await context.route('http://bauplan.test/**', route => {
      const url = new URL(route.request().url());
      if (route.request().method() === 'POST') {
        posts.push(new URLSearchParams(route.request().postData()));
        return route.fulfill({ status: 204 });
      }
      const assets = { '/app.css': ['text/css', bundle.css], '/app.js': ['text/javascript', bundle.js], '/turbo.js': ['text/javascript', turbo] };
      const [contentType, body] = assets[url.pathname] ||
        ['text/html', html({ '/other': '<h1>Other page</h1>', '/radios': bundle.radios }[url.pathname] || bundle.html, url.searchParams.get('theme'))];
      return route.fulfill({ contentType, body });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error' && !message.location().url.endsWith('favicon.ico')) errors.push(message.text()); });
    page.setDefaultTimeout(4000);
    await page.goto('http://bauplan.test/');
    return page;
  };
  const frame = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const ids = ['gift-fields', 'wrap-fields', 'chained', 'courier-fields', 'no-news', 'secret', 'radio-fields', 'orphan'];
  const openSections = page => page.evaluate(ids => ids.filter(id => {
    const el = document.getElementById(id);
    // hidden and disabled always move together
    if (el.hidden !== el.disabled) throw new Error(`${id} hidden=${el.hidden} disabled=${el.disabled}`);
    return !el.hidden;
  }), ids);
  const data = page => page.evaluate(() => [...new FormData(document.getElementById('order'))]);
  const keys = async page => (await data(page)).map(([name]) => name);
  const submit = async page => {
    const before = posts.length;
    await page.getByRole('button', { name: 'Place order' }).click();
    await page.waitForTimeout(150);
    return posts.length > before ? posts.at(-1) : null;
  };
  const shot = async (page, name) => {
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `${name}.png`), fullPage: true });
  };

  try {
    // Without JavaScript every section is visible, reachable and submitted.
    const plain = await open({ javaScriptEnabled: false });
    for (const id of ids) assert(await plain.locator(`#${id}`).isVisible(), `${id} hidden without JS`);
    assert.equal(await plain.locator('fieldset:disabled').count(), 0);
    for (const id of ['message', 'ribbon', 'slot']) await plain.fill(`#${id}`, id);
    const native = await submit(plain);
    assert.equal(native.get('message'), 'message');
    assert.equal(native.get('gift'), '0');
    await plain.context().close();

    const page = await open();
    await page.addScriptTag({ content: bundle.js }); // a second evaluation must not double anything
    assert.deepEqual(await openSections(page), ['orphan']);
    await page.evaluate(() => {
      const area = document.createElement('div');
      area.className = 'bpu';
      area.id = 'cycle';
      area.innerHTML = ['a', 'b'].map((id, i) =>
        '<fieldset class="bpu-conditional" data-bpu-checked="true" data-bpu-source="' + (i ? 'a' : 'b') +
        '"><input id="' + id + '" type="checkbox"></fieldset>').join('');
      document.body.append(area);
    });
    await frame(page);
    assert.equal(await page.locator('#cycle input:visible:enabled').count(), 2);
    await page.locator('#cycle').evaluate(el => el.remove());
    // Inactive controls stay out of the submission; hidden fallbacks outside them stay in.
    assert.deepEqual(await keys(page), ['gift', 'delivery', 'news', 'news', 'code']);
    assert.equal(await page.locator('#extra > .bpu-divider').evaluateAll(all => all.filter(el => el.offsetParent).length), 0);
    await shot(page, 'conditional-closed-light');

    // Hidden required fields do not block submission.
    let sent = await submit(page);
    assert(sent, 'closed required fields blocked the submit');
    assert(!sent.has('message') && !sent.has('slot'));

    // Keyboard: opening keeps focus on the source and the next Tab enters the section.
    await page.focus('#gift');
    await page.keyboard.press('Space');
    assert.deepEqual(await openSections(page), ['gift-fields', 'orphan']);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'gift');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'message');

    // Active required fields block, including a multi-select that loaded while its section was closed.
    assert.equal(await submit(page), null);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'message');
    await page.fill('#message', 'Happy topping out');
    assert.equal(await submit(page), null, 'required multi-select did not block');
    await page.keyboard.press('Escape');
    await page.locator('#extras-trigger').click();
    await page.getByText('Model stand', { exact: true }).click();
    await page.keyboard.press('Escape');

    // Nesting, and a sibling that depends on a control inside another section.
    await page.check('#wrap');
    assert.deepEqual(await openSections(page), ['gift-fields', 'wrap-fields', 'chained', 'orphan']);
    await page.fill('#ribbon', 'Cobalt');
    await page.fill('#wrap_note', 'Flat box');
    await page.uncheck('#gift');
    assert.deepEqual(await openSections(page), ['orphan']);
    assert(!(await keys(page)).includes('wrap'));
    await page.check('#gift');
    assert.deepEqual(await openSections(page), ['gift-fields', 'wrap-fields', 'chained', 'orphan']);
    assert.deepEqual([await page.inputValue('#message'), await page.inputValue('#ribbon'), await page.inputValue('#wrap_note')],
      ['Happy topping out', 'Cobalt', 'Flat box']);
    sent = await submit(page);
    assert.equal(sent.get('ribbon'), 'Cobalt');
    assert.deepEqual(sent.getAll('extras[]'), ['', 'stand']);

    // Select, switch (checked: false) and text predicates.
    await page.selectOption('#delivery', 'courier');
    await page.click('#news');
    await page.fill('#code', 'OPE');
    assert(!(await openSections(page)).includes('secret'));
    await page.fill('#code', 'OPEN');
    assert.deepEqual(await openSections(page), ['gift-fields', 'wrap-fields', 'chained', 'courier-fields', 'no-news', 'secret', 'orphan']);
    assert.equal(await submit(page), null);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'slot');

    // A sibling radio closes the section although the source itself fires no event.
    await page.check('#kind_trade');
    assert((await openSections(page)).includes('radio-fields'));
    await page.check('#kind_private');
    assert(!(await openSections(page)).includes('radio-fields'));
    await page.check('#kind_trade');

    await shot(page, 'conditional-open-light');
    await page.fill('#slot', 'Morning');
    await page.locator('#order').getByRole('button', { name: 'Reset' }).click();
    await frame(page);
    assert.deepEqual(await openSections(page), ['radio-fields', 'orphan']); // the radios are outside the form
    assert.equal(await page.inputValue('#message'), '');

    // An application that reverts its source is followed.
    await page.evaluate(() => document.getElementById('gift').addEventListener('click', e => e.preventDefault(), { once: true }));
    await page.click('#gift', { force: true });
    await frame(page);
    assert(!(await openSections(page)).includes('gift-fields'));

    // Values set without events are still honored by the submit click.
    await page.evaluate(() => { document.getElementById('delivery').value = 'courier'; });
    assert.equal(await submit(page), null);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'slot');

    // Closing from script returns focus to the source and leaves nothing in the top layer.
    await page.check('#gift');
    await page.locator('#extras-trigger').click();
    assert.equal(await page.locator('#extras-panel:popover-open').count(), 1);
    await page.evaluate(() => {
      const gift = document.getElementById('gift');
      gift.checked = false;
      gift.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(await page.locator('#extras-panel:popover-open').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'gift');

    // A morph restores the server's open markup; the state is applied again from the controls.
    await page.evaluate(() => {
      const form = document.getElementById('order').cloneNode(true);
      form.querySelectorAll('.bpu-conditional').forEach(el => { el.hidden = false; el.disabled = false; });
      form.querySelector('#gift').setAttribute('checked', '');
      Turbo.renderStreamMessage(`<turbo-stream action="replace" method="morph" target="order"><template>${form.outerHTML}</template></turbo-stream>`);
    });
    await page.waitForFunction(() => !document.getElementById('gift-fields').hidden);
    await frame(page);
    assert((await openSections(page)).includes('gift-fields'));
    assert(!(await openSections(page)).includes('wrap-fields'));
    // A stream that replaces a section (and nothing else) is evaluated too.
    await page.evaluate(() => {
      const next = document.getElementById('wrap-fields').cloneNode(true);
      next.hidden = next.disabled = false;
      Turbo.renderStreamMessage(`<turbo-stream action="replace" target="wrap-fields"><template>${next.outerHTML}</template></turbo-stream>`);
    });
    await frame(page);
    assert(!(await openSections(page)).includes('wrap-fields'));

    // Turbo visit away and back through the snapshot cache, then the form still works.
    await page.check('#wrap');
    await page.fill('#ribbon', 'Lime');
    await page.evaluate(() => Turbo.visit('/other'));
    await page.getByRole('heading', { name: 'Other page' }).waitFor();
    await page.goBack();
    await page.locator('#order').waitFor();
    await frame(page);
    const restored = await openSections(page);
    assert.equal(restored.includes('gift-fields'), await page.isChecked('#gift'));
    assert.equal(restored.includes('wrap-fields'), await page.isChecked('#gift') && await page.isChecked('#wrap'));
    await page.locator('#gift').setChecked(false);
    assert(!(await openSections(page)).includes('gift-fields'));

    // A radio_group as the source: equals: follows the selected radio.
    const groupIds = ['courier', 'pm-fields', 'post-fields', 'morning', 'blank', 'scoped', 'locked-fields', 'stray-0', 'stray-1'];
    const shown = view => view.evaluate(ids => ids.filter(id => !document.getElementById(id).hidden), groupIds);
    const always = ['scoped', 'locked-fields', 'stray-0', 'stray-1'];
    const entries = view => view.evaluate(() => [...new FormData(document.getElementById('delivery-form'))].map(([k, v]) => `${k}=${v}`));
    const focused = view => view.evaluate(() => [document.activeElement.name, document.activeElement.value]);

    const bare = await open({ javaScriptEnabled: false });
    await bare.goto('http://bauplan.test/radios');
    for (const id of groupIds) assert(await bare.locator(`#${id}`).isVisible(), `${id} hidden without JS`);
    await bare.context().close();

    const radios = await open();
    await radios.goto('http://bauplan.test/radios');
    // No selection matches nothing, not even equals: "".
    assert.deepEqual(await shown(radios), always);
    assert.deepEqual(await entries(radios), []);

    // Keyboard: Space selects, arrows move the selection past the disabled choice, Tab enters.
    await radios.focus('#method input[value=post]');
    await radios.keyboard.press('Space');
    assert.deepEqual(await shown(radios), ['post-fields', ...always]);
    await radios.keyboard.press('ArrowDown');
    assert.deepEqual(await shown(radios), ['courier', ...always]);
    assert.deepEqual(await focused(radios), ['method', 'courier']);
    await radios.keyboard.press('Tab');
    assert.equal(await radios.evaluate(() => document.activeElement.id), 'slot');

    // Required fields, nested and sibling groups, and what is really sent.
    const send = async () => {
      const before = posts.length;
      await radios.getByRole('button', { name: 'Send order' }).click();
      await radios.waitForTimeout(150);
      return posts.length > before ? [...posts.at(-1)].map(([k, v]) => `${k}=${v}`) : null;
    };
    assert.equal(await send(), null);
    await radios.fill('#slot', 'Noon');
    await radios.check('#time input[value=am]');
    assert.deepEqual(await shown(radios), ['courier', 'morning', ...always]);
    // The controlling radio group itself disappears on a Turbo refresh. Return
    // focus from a dependent sibling to the closest still-reachable choice.
    await radios.fill('#bell', 'Left door');
    await radios.evaluate(() => {
      const next = document.getElementById('method').cloneNode(true);
      next.querySelector('input[value=post]').setAttribute('checked', '');
      Turbo.renderStreamMessage(`<turbo-stream action="replace" target="method"><template>${next.outerHTML}</template></turbo-stream>`);
    });
    await radios.locator('#morning').waitFor({state: 'hidden'});
    assert.deepEqual(await focused(radios), ['method', 'post']);
    // Restore the original server defaults for the reset checks below.
    await radios.locator('#method input[value=post]').evaluate(el => el.defaultChecked = false);
    await radios.check('#method input[value=courier]');
    assert.equal(await radios.inputValue('#bell'), 'Left door');
    await radios.check('#time input[value=pm]');
    assert.deepEqual(await shown(radios), ['courier', 'pm-fields', ...always]);
    await radios.fill('#gate', '42');
    assert.deepEqual(await send(), ['method=courier', 'slot=Noon', 'time=pm', 'gate=42']);
    await radios.check('#method input[value=post]');
    assert.deepEqual(await shown(radios), ['post-fields', ...always]);
    assert.deepEqual(await send(), ['method=post', 'street=']);
    await radios.check('#method input[value=courier]');
    assert.deepEqual(await shown(radios), ['courier', 'pm-fields', ...always]);
    assert.equal(await radios.inputValue('#gate'), '42');

    // Closing around focus returns it to the selected radio, or the first enabled one.
    for (const [value, expected] of [['post', 'post'], [null, 'post']]) {
      await radios.check('#method input[value=courier]');
      await radios.focus('#slot');
      await radios.evaluate(value => {
        const all = [...document.querySelectorAll('#method input')];
        all.forEach(radio => { radio.checked = radio.value === value; });
        all[0].dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
      assert.deepEqual(await focused(radios), ['method', expected]);
    }

    // Reset goes back to no selection, or to the server's choice.
    await radios.check('#method input[value=courier]');
    await radios.getByRole('button', { name: 'Clear order' }).click();
    await frame(radios);
    assert.deepEqual(await shown(radios), always);
    // Groups sharing a name in different forms answer for themselves.
    await radios.check('#second input[value=post]');
    await radios.check('#method input[value=courier]');
    assert.deepEqual(await shown(radios), ['courier', 'locked-fields', 'stray-0', 'stray-1']);
    await radios.getByRole('button', { name: 'Clear second' }).click();
    await frame(radios);
    assert.deepEqual(await shown(radios), ['courier', ...always]);

    // Disabled state is not a different answer: the checked radio still is the selection,
    // although the browser no longer submits it.
    await radios.locator('#method').evaluate(el => { el.disabled = true; });
    await frame(radios);
    assert.deepEqual(await shown(radios), ['courier', ...always]);
    assert(!(await entries(radios)).some(entry => entry.startsWith('method=')));
    await radios.locator('#method').evaluate(el => { el.disabled = false; });

    // Replaced choices are read afresh, without any event. No choices at all fails open.
    const replace = async html => {
      await radios.locator('#method > .bpu-radio-options').evaluate((el, html) => { el.innerHTML = html; }, html);
      await frame(radios);
      return shown(radios);
    };
    const choice = (value, checked = '') => `<label><input type="radio" name="method" value="${value}" ${checked}> ${value}</label>`;
    assert.deepEqual(await replace(choice('post') + choice('courier')), always);
    assert.deepEqual(await replace(choice('bike') + choice('courier', 'checked')), ['courier', ...always]);
    assert.deepEqual(await replace(choice('post', 'checked')), ['post-fields', ...always]);
    assert.deepEqual(await replace(''), ['courier', 'post-fields', 'blank', ...always]);
    await radios.evaluate(() => {
      const next = document.getElementById('method').cloneNode(true);
      next.querySelector('.bpu-radio-options').innerHTML = '<label><input type="radio" name="method" value="courier" checked> Courier</label>';
      Turbo.renderStreamMessage(`<turbo-stream action="replace" target="method"><template>${next.outerHTML}</template></turbo-stream>`);
    });
    await frame(radios);
    await frame(radios);
    assert.deepEqual(await shown(radios), ['courier', ...always]);
    // A missing group fails open.
    await radios.locator('#method').evaluate(el => el.remove());
    await frame(radios);
    assert.deepEqual(await shown(radios), ['courier', 'post-fields', 'blank', ...always]);
    await radios.context().close();

    // Accessibility and narrow layouts with every section open, in both themes.
    for (const theme of ['light', 'dark']) {
      const view = await open({ viewport: { width: 320, height: 800 }, hasTouch: true, isMobile: true });
      await view.goto(`http://bauplan.test/?theme=${theme}`);
      if (theme === 'dark') await shot(view, 'conditional-closed-mobile-dark');
      await view.check('#gift');
      await view.check('#wrap');
      await view.selectOption('#delivery', 'courier');
      await view.click('#news');
      await view.fill('#code', 'OPEN');
      await view.check('#kind_trade');
      await view.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
      const violations = await view.evaluate(async () => (await axe.run('#order, #extra', { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }))
        .violations.map(v => [v.id, v.nodes.slice(0, 3).map(n => n.target[0]), v.nodes[0].failureSummary]));
      assert.deepEqual(violations, [], `${theme}: ${JSON.stringify(violations)}`);
      assert(await view.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflows at 320');
      await view.focus('#gift');
      await view.keyboard.press('Tab');
      await shot(view, `conditional-open-mobile-${theme}`);
      await view.context().close();
    }
    assert.deepEqual(errors, []);
    console.log('conditional: ok');
  } finally {
    await browser.close();
  }
})();
