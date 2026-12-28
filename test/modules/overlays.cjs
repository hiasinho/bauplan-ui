const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const { execFileSync } = require('node:child_process');
const root = require('node:path').resolve(__dirname, '../..');

const markup = execFileSync('bundle', ['exec', 'ruby', '-e', `
  require_relative "lib/bauplan_ui"
  catalog = JSON.parse(File.read("catalog/overlays.json"))
  catalog.each { |name, entry| puts BauplanUI.render(entry.fetch("example"), scope: name) }
  puts BauplanUI.render(ui: :drawer, trigger: {ui: :button, label: "Settings"}, title: "Options", scope: "nested",
    id: "nested", children: [catalog.fetch("popover").fetch("example")])
  puts BauplanUI.render(ui: :popover, trigger: {ui: :button, label: "Mix"}, scope: "outer",
    id: "outer", children: [catalog.fetch("drawer").fetch("example")])
  puts BauplanUI.render(ui: :popover, trigger: {ui: :button, label: "Schedule"}, scope: "dates",
    id: "dates", children: [{ui: :date_picker, label: "Session date", value:"2027-01-01"}])
  puts BauplanUI.render(ui: :toast, title: "Welcome", id: "flash", duration: 0, scope: "flash")
`], { cwd: root, encoding: 'utf8' });

// Server-opened modals: each fixture is what a controller would render.
const served = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require "json"
  require_relative "lib/bauplan_ui"
  form = [{ui: :input, id: "track_title", label: "Title", name: "track[title]", value: "", error: "can't be blank"}]
  foot = [{ui: :button, label: "Cancel", close: true}, {ui: :button, label: "Save track", type: "submit", variant: "primary"}]
  long = "Rename the alternate take of the extended midnight session recording"
  edit = {title: "Edit track", description: "Fix the highlighted field.", children: form, footer: foot}
  opener = {ui: :button, label: "Edit track"}
  page = BauplanUI.render({ui: :button, label: "Refresh", id: "refresh"}, scope: "page")
  actions = {ui: :dropdown_menu, id: "actions", trigger: {ui: :button, label: "Actions"},
    items: [{label: "Rename"}, {label: "Archive", dialog: "archive"}]}
  menu = page + BauplanUI.render(actions, scope: "actions")
  archive = {ui: :alert_dialog, id: "archive", title: "Archive the west elevation?", description: "It leaves the current drawing set.",
    confirm: "Archive drawing", tone: :danger, accept: {action: "drawings#archive"}}
  puts JSON.generate(
    sheet: page + BauplanUI.render(edit.merge(ui: :sheet, open: true), scope: "sheet"),
    dialog: page + BauplanUI.render(edit.merge(ui: :dialog, open: true, title: long), scope: "dialog"),
    drawer: page + BauplanUI.render(edit.merge(ui: :drawer, open: true, trigger: opener), scope: "drawer"),
    closed: page + BauplanUI.render(edit.merge(ui: :drawer, trigger: opener), scope: "drawer") +
      BauplanUI.render(edit.merge(ui: :dialog, trigger: opener), scope: "dialog"),
    menu: BauplanUI.render(ui: :dropdown_menu, trigger: {ui: :button, label: "View"}, scope: "view",
      items: [{label: "Construction grid", value: "grid", checked: false, data: {"plan-id" => "42"}},
              {label: "Labels", checked: true, disabled: true},
              {label: "Locked", dialog: "edit:plan", disabled: true},
              {label: "Details", dialog: "edit:plan"}]) +
      BauplanUI.render(ui: :dialog, id: "edit:plan", open: false, title: "Plan details", scope: "plan",
        children: [{ui: :text, text: "West elevation"}]),
    nested_menu: BauplanUI.render(ui: :popover, trigger: {ui: :button, label: "Tools"}, children: [
      {ui: :dropdown_menu, trigger: {ui: :button, label: "View"}, items: [{label: "Details", dialog: "edit"}]}
    ]) + BauplanUI.render(edit.merge(ui: :dialog, id: "edit", open: false), scope: "edit"),
    archive: menu + BauplanUI.render(archive.merge(open: false), scope: "archive"),
    archive_trigger: menu + BauplanUI.render(archive.merge(trigger: {ui: :button, label: "Archive now"}), scope: "archive"),
    archive_mutation: menu + BauplanUI.render(archive.merge(open: false, accept: {href: "/drawings/7", method: "delete"}), scope: "archive"),
    archive_open: page + BauplanUI.render(archive.merge(open: true), scope: "archive"),
    archive_long: page + BauplanUI.render(archive.merge(open: true, description: "Long description. " * 60), scope: "archive"),
    archive_external: page + BauplanUI.render({ui: :sheet, id: "outer", title: "Drawing",
      trigger: {ui: :button, label: "Drawing"}, children: [actions]}, scope: "nested") +
      BauplanUI.render(archive.merge(open: false), scope: "archive"),
    **%i[sheet popover].to_h { |ui| [:"archive_#{ui}", page + BauplanUI.render({ui: ui, id: "outer", title: "Drawing",
      trigger: {ui: :button, label: "Drawing"}, children: [actions, archive.merge(open: false)]}, scope: "nested")] },
    idle: page + BauplanUI.render(edit.merge(ui: :sheet, open: false), scope: "sheet"),
    hidden: page + BauplanUI.render({ui: :sheet, trigger: {ui: :button, label: "Outer"}, title: "Outer",
      children: [edit.merge(ui: :dialog, open: true)]}, scope: "hidden"),
    autofocus: page + BauplanUI.render(edit.merge(ui: :drawer, open: true, trigger: opener,
      children: [{ui: :input, id: "track_title", label: "Title", name: "track[title]", autofocus: true}]), scope: "drawer"),
    **[true, false].to_h { |open| [open ? :floats : :floats_closed, page + BauplanUI.render({ui: :sheet, open: open, title: "Edit track",
      children: [{ui: :popover, id: "advanced", trigger: {ui: :button, label: "Advanced"}, children: [{ui: :switch, label: "Loop"}]},
                 {ui: :date_picker, label: "Session date", value: "2027-01-01"}]}, scope: "floats")] })
`], { cwd: root, encoding: 'utf8' }));

async function serverOpened(browser, engine) {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: {width: 900, height: 700} });
  const errors = [];
  const load = async (name, viewport) => {
    const page = await context.newPage();
    if (viewport) await page.setViewportSize(viewport);
    page.on('pageerror', err => errors.push(name + ': ' + err.message));
    page.setDefaultTimeout(3000);
    if (name === 'archive_mutation') {
      // Requests need an origin. Nothing leaves this page.
      await page.route('https://app.test/**', route => route.fulfill({contentType: 'text/html', body: ''}));
      await page.goto('https://app.test/');
    }
    await page.setContent(`<!doctype html><html lang="en"><title>Tracks</title><style>.bpu { background:var(--canvas) }</style>
      <body><main class="bpu bpu-stack" id="app">${served[name]}</main></body></html>`);
    for (const file of ['bauplan-ui.css', 'patterns.css', 'modules/data.css', 'modules/forms.css', 'modules/overlays.css']) {
      await page.addStyleTag({path: root + '/assets/' + file});
    }
    // The script can arrive after the browser has honoured autofocus in the bare dialog.
    if (name === 'autofocus') await page.waitForFunction(() => document.activeElement.id === 'track_title');
    if (name.startsWith('floats')) {
      await page.addScriptTag({path: require.resolve('@hotwired/turbo/dist/turbo.es2017-umd.js')});
      await page.addScriptTag({path: root + '/assets/modules/data.js'});
    }
    if (name === 'archive_mutation') await page.addScriptTag({path: root + '/assets/modules/actions.js'});
    // Twice: connecting again must not reopen, close or double-bind anything.
    for (const file of ['bauplan-ui.js', 'modules/overlays.js', 'bauplan-ui.js', 'modules/overlays.js']) {
      await page.addScriptTag({path: root + '/assets/' + file});
    }
    await page.addScriptTag({path: require.resolve('axe-core/axe.min.js')});
    return page;
  };
  const piece = name => served[name].slice(served[name].indexOf('<div class="bpu-'));
  const state = page => page.evaluate(() => {
    const box = document.querySelector('#app dialog[open]');
    const active = document.activeElement;
    return {open: !!box, modal: !!box?.matches(':modal'), inside: !!box?.contains(active),
      focus: active === document.body ? 'body' : active.textContent.trim() || active.id,
      expanded: document.querySelector('[data-bpu-opener]')?.getAttribute('aria-expanded') ?? null};
  });
  // close and toggle are queued events and placement follows a frame, so wait for the state to settle.
  const settled = async (read, expected, label) => {
    let actual;
    for (let i = 0; i < 60; i++) {
      actual = await read();
      if (isDeepStrictEqual(actual, expected)) return;
      await new Promise(done => setTimeout(done, 50));
    }
    assert.deepEqual(actual, expected, label);
  };
  const focusIs = (page, expected, label) => settled(async () => (await state(page)).focus, expected, label);
  const scan = async page => assert.deepEqual(await page.evaluate(async () => (await axe.run(document, {runOnly: {
    type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
  }})).violations.map(v => [v.id, v.nodes.map(n => n.target)])), []);
  // An inert page swallows the click, so this proves the modal really let go.
  const reachable = async page => {
    await page.click('#refresh');
    await focusIs(page, 'Refresh');
  };
  const render = (page, name) => page.evaluate(html => { document.querySelector('#app').innerHTML = html; }, served[name]);

  // Menu selection proposes a value before any click handler. Cancellation leaves everything intact.
  {
    const page = await load('menu');
    const trigger = page.getByRole('button', {name: 'View'});
    const grid = page.locator('[data-plan-id="42"]');
    const check = grid.locator('.bpu-indicator svg');
    const press = key => page.keyboard.press(key);
    await page.evaluate(() => {
      window.selections = [];
      window.clicks = [];
      document.addEventListener('bauplan-ui:select', e => window.selections.push(e.detail));
      document.querySelector('[data-plan-id]').addEventListener('click', e =>
        window.clicks.push(e.currentTarget.getAttribute('aria-checked')));
      document.querySelector('dialog').addEventListener('focusin', () => {
        window.menuAtOpen = !!document.querySelector('[role=menu]:popover-open');
      }, {once: true});
    });
    const cancelNext = () => page.evaluate(() =>
      document.addEventListener('bauplan-ui:select', e => e.preventDefault(), {once: true}));
    await trigger.focus();
    await press('ArrowDown');
    await scan(page);
    await cancelNext();
    await press('Space');
    assert.equal(await grid.getAttribute('aria-checked'), 'false');
    assert(!await check.isVisible());
    await press('Space');
    assert(await check.isVisible());
    assert.equal(await grid.getAttribute('aria-checked'), 'true');
    await focusIs(page, 'Construction grid');
    await press('ArrowDown');
    await focusIs(page, 'Labels');
    await press('Space');
    assert.equal(await page.locator(':focus').getAttribute('aria-checked'), 'true');
    await press('ArrowDown');
    await focusIs(page, 'Locked');
    await press('Enter');
    await focusIs(page, 'Locked');
    assert.equal((await state(page)).open, false);
    await press('Home');
    await press('Enter');
    await focusIs(page, 'View');
    assert.equal(await grid.getAttribute('aria-checked'), 'false');
    assert.deepEqual(await page.evaluate(() => window.clicks), ['true', 'false']);
    assert.deepEqual(await page.evaluate(() => window.selections), [
      {value: 'grid', checked: true}, {value: 'grid', checked: true}, {value: 'grid', checked: false}
    ]);
    await press('ArrowUp');
    await cancelNext();
    await press('Enter');
    await focusIs(page, 'Details');
    assert.equal((await state(page)).open, false);
    await press('Enter');
    await page.waitForSelector('dialog:modal');
    assert.equal(await page.evaluate(() => window.menuAtOpen), false);
    assert.deepEqual(await page.evaluate(() => window.selections.at(-1)), {value: 'Details'});
    await press('Escape');
    await focusIs(page, 'View');
    await trigger.click();
    await page.getByText('Details', {exact: true}).click();
    await page.waitForSelector('dialog:modal');
    await press('Escape');
    await focusIs(page, 'View');

    // A hidden target must not turn the whole page inert behind an invisible modal.
    await page.locator('.bpu-dialog').evaluate(target => {
      const holder = document.createElement('div');
      holder.className = 'bpu-stack';
      holder.hidden = true;
      target.replaceWith(holder);
      holder.append(target);
    });
    await trigger.press('ArrowUp');
    await press('Enter');
    assert.equal((await state(page)).modal, false);
    await focusIs(page, 'View');
    await page.close();
  }

  // Opening a dialog outside a containing popover dismisses both floating layers.
  {
    const page = await load('nested_menu');
    await page.getByRole('button', {name:'Tools'}).press('Enter');
    await page.getByRole('button', {name:'View'}).press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForSelector('dialog:modal');
    assert.equal(await page.locator(':popover-open').count(), 0);
    await page.keyboard.press('Escape');
    await focusIs(page, 'Tools');
    await page.close();
  }

  // A confirmation opened from a menu item: no trigger of its own, safe default focus, one way back.
  {
    const page = await load('archive');
    const press = key => page.keyboard.press(key);
    const alert = page.getByRole('alertdialog', {name: 'Archive the west elevation?'});
    const closed = {open: false, modal: false, inside: false, focus: 'Actions', expanded: 'false'};
    // The menu trigger is the first opener on the page.
    const asking = {open: true, modal: true, inside: true, focus: 'Cancel', expanded: 'false'};
    const ask = async key => {
      await page.locator('#actions > button').press('ArrowUp');
      await focusIs(page, 'Archive');
      await press(key);
      await settled(() => state(page), asking, key);
    };
    assert.equal(await page.locator('#archive').evaluate(el => el.getClientRects().length), 0, 'the closed wrapper takes no space');
    await page.evaluate(() => {
      window.accepted = [];
      window.confirms = 0;
      // Stands in for the application's controller, which listens on the button itself.
      document.querySelector('[data-action="click->drawings#archive"]').addEventListener('click', () => window.accepted.push(!!document.querySelector('dialog:modal')));
      document.addEventListener('bauplan-ui:confirm', e => { window.confirms++; if (window.veto) e.preventDefault(); });
    });
    for (const key of ['Enter', 'Space']) {
      await ask(key);
      await scan(page);
      await press('Escape');
      await settled(() => state(page), closed, key);
    }
    await ask('Enter');
    await page.mouse.click(5, 5);
    assert(await alert.isVisible(), 'a click outside is not an answer');
    await press('Tab');
    await focusIs(page, 'Cancel');
    await press('Enter');
    await settled(() => state(page), closed, 'Cancel is the default');
    assert.deepEqual(await page.evaluate(() => [window.confirms, window.accepted]), [0, []]);
    // A veto keeps the question open and the action unsent.
    await ask('Enter');
    await page.evaluate(() => { window.veto = true; });
    await press('Tab');
    await focusIs(page, 'Archive drawing');
    await press('Enter');
    assert.deepEqual(await page.evaluate(() => [window.confirms, window.accepted]), [1, []]);
    await settled(() => state(page), {...asking, focus: 'Archive drawing'});
    await page.evaluate(() => { window.veto = false; });
    await press('Enter');
    await settled(() => state(page), closed, 'accepted');
    assert.deepEqual(await page.evaluate(() => [window.confirms, window.accepted]), [2, [true]]);
    await reachable(page);
    // The action may make the menu busy. Focus must not stay behind in the closed question.
    await page.evaluate(() => document.querySelector('[data-bpu-confirm]').addEventListener('click', () => {
      document.querySelector('#actions > button').disabled = true;
    }));
    await ask('Enter');
    await page.click('[data-bpu-confirm]');
    await settled(() => state(page), {...closed, focus: 'body'});
    await page.evaluate(() => { document.querySelector('#actions > button').disabled = false; });
    // Without a trigger there is nothing to click, but the wrapper may still be somewhere unseen.
    await page.locator('#archive').evaluate(el => {
      const holder = document.createElement('section');
      holder.hidden = true;
      el.replaceWith(holder);
      holder.append(el);
    });
    await page.locator('#actions > button').press('ArrowUp');
    await press('Enter');
    await settled(() => state(page), closed, 'hidden target');
    await reachable(page);
    await page.close();
  }

  // With a trigger as well, that button announces the state however the question was reached.
  {
    const page = await load('archive_trigger');
    const own = page.locator('#archive > button');
    await page.locator('#actions > button').press('ArrowUp');
    await page.keyboard.press('Enter');
    await focusIs(page, 'Cancel');
    assert.equal(await own.getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    await focusIs(page, 'Actions');
    assert.equal(await own.getAttribute('aria-expanded'), 'false');
    await own.press('Enter');
    await focusIs(page, 'Cancel');
    await page.keyboard.press('Escape');
    await focusIs(page, 'Archive now');
    await page.close();
  }

  // Inside a sheet or popover, only the question closes and the layer around it stays.
  for (const name of ['archive_sheet', 'archive_popover', 'archive_external']) {
    const page = await load(name);
    const layer = name === 'archive_popover' ? '#outer > :popover-open' : '#outer > dialog:modal';
    await page.locator('#outer > button').press('Enter');
    for (const answer of ['Escape', 'Enter']) {
      await page.locator('#actions > button').press('ArrowUp');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#archive > dialog:modal');
      await focusIs(page, 'Cancel', name);
      await page.keyboard.press(answer);
      await page.waitForFunction(() => !document.querySelector('#archive > dialog').open);
      await focusIs(page, 'Actions', name);
      assert.equal(await page.locator(layer).count(), 1, name);
    }
    await page.keyboard.press('Escape');
    await focusIs(page, 'Drawing', name);
    await reachable(page);
    await page.close();
  }

  // The request outlives the question. Asking again meanwhile offers Cancel, not a second request.
  {
    const page = await load('archive_mutation');
    await page.evaluate(() => {
      window.sent = [];
      document.addEventListener('submit', e => {
        e.preventDefault();
        window.sent.push([new URL(e.target.action).pathname, new FormData(e.target).get('_method')]);
        e.target.dispatchEvent(new Event('turbo:submit-start', {bubbles: true}));
        window.finish = () => e.target.dispatchEvent(new Event('turbo:submit-end', {bubbles: true}));
      });
    });
    const ask = async () => {
      await page.locator('#actions > button').press('ArrowUp');
      await page.keyboard.press('Enter');
      await focusIs(page, 'Cancel');
    };
    await ask();
    await page.click('[data-bpu-confirm]');
    await focusIs(page, 'Actions');
    await ask();
    assert(await page.locator('[data-bpu-confirm]').isDisabled());
    await page.keyboard.press('Escape');
    await focusIs(page, 'Actions');
    await page.evaluate(() => window.finish());
    await ask();
    assert(await page.locator('[data-bpu-confirm]').isEnabled());
    assert.deepEqual(await page.evaluate(() => window.sent), [['/drawings/7', 'delete']]);
    await page.close();
  }

  // A long translation on a landscape phone must not open scrolled past the title.
  {
    const page = await load('archive_long', {width: 568, height: 320});
    await focusIs(page, 'Cancel');
    const question = page.locator('#archive dialog > .bpu-stack[tabindex="0"]');
    await question.waitFor();
    assert(await question.evaluate(el => el.scrollHeight > el.clientHeight && el.parentElement.scrollTop === 0));
    const icon = await page.locator('.bpu-alert-dialog-icon').boundingBox();
    assert.equal(icon.width, icon.height);
    await page.keyboard.press('Shift+Tab');
    assert(await question.evaluate(el => el === document.activeElement));
    await page.keyboard.press('End');
    await page.waitForFunction(() => document.querySelector('#archive dialog > .bpu-stack').scrollTop > 0);
    await scan(page);
    await page.close();
  }

  // Rendered open by the server, the question fits a phone in both schemes and answers to Escape.
  {
    const page = await load('archive_open', {width: 320, height: 568});
    await settled(() => state(page), {open: true, modal: true, inside: true, focus: 'Cancel', expanded: null});
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => { document.querySelector('#app').dataset.theme = value; }, theme);
      const box = await page.getByRole('alertdialog').boundingBox();
      assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= 320 && box.y + box.height <= 568, 'inside viewport');
      await scan(page);
    }
    await page.keyboard.press('Escape');
    await settled(() => state(page), {open: false, modal: false, inside: false, focus: 'body', expanded: null});
    await reachable(page);
    await page.close();
  }

  // First render. No trigger, a real modal, a name from the visible heading, nothing laid out for the wrapper.
  for (const name of ['sheet', 'dialog', 'drawer']) {
    const page = await load(name);
    await settled(() => state(page), {open: true, modal: true, inside: true, focus: 'Close',
      expanded: name === 'drawer' ? 'true' : null}, name);
    assert.equal(await page.getByRole('dialog', {name: /track|take/}).count(), 1, name);
    await scan(page);
    if (name !== 'drawer') {
      assert.equal(await page.evaluate(() => document.querySelector('#app > :last-child').getClientRects().length), 0, name);
    }
    await page.keyboard.press('Escape');
    await settled(() => state(page), {open: false, modal: false, inside: false,
      focus: name === 'drawer' ? 'Edit track' : 'body', expanded: name === 'drawer' ? 'false' : null}, name);
    await reachable(page);
    await page.close();
  }

  // A long title keeps the close button on its row at a narrow width, in both schemes.
  {
    const page = await load('dialog', {width: 320, height: 568});
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => { document.querySelector('#app').dataset.theme = value; }, theme);
      const [title, close, box] = await Promise.all(['dialog h2', 'dialog .bpu-panel-head [data-bpu-close]', 'dialog']
        .map(selector => page.locator(selector).boundingBox()));
      assert(close.y < title.y + title.height && close.x >= title.x + title.width, 'close beside title');
      assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= 320 && box.y + box.height <= 568, 'inside viewport');
      await scan(page);
    }
    await page.close();
  }

  // 422 redisplay: the body is replaced while the user's drawer was open. The new trigger takes the focus back.
  {
    const page = await load('closed');
    await page.click('[data-bpu-overlay=drawer] > [data-bpu-opener]');
    await page.fill('#track_title', 'Tide');
    await page.evaluate(() => { window.closes = 0; document.addEventListener('close', () => window.closes++, true); });
    await render(page, 'drawer');
    await settled(() => state(page), {open: true, modal: true, inside: true, focus: 'Close', expanded: 'true'});
    assert.equal(await page.evaluate(() => document.querySelectorAll(':modal').length), 1);
    await page.click('dialog[open] footer [data-bpu-close]');
    await page.waitForFunction(() => document.activeElement.matches('[data-bpu-opener]'));
    await settled(() => state(page), {open: false, modal: false, inside: false, focus: 'Edit track', expanded: 'false'});
    assert.equal(await page.evaluate(() => window.closes), 1);
    await reachable(page);

    await page.close();
  }

  // Frame: the sheet arrives because of a control outside it. A rejected save replaces the sheet,
  // a saved one removes it, and either way focus goes back to that control.
  {
    const page = await load('closed');
    const frame = html => page.evaluate(html => {
      const slot = document.querySelector('#frame') || document.querySelector('#app').appendChild(document.createElement('section'));
      slot.id = 'frame';
      slot.innerHTML = html;
    }, html);
    await page.focus('#refresh');
    await frame(piece('sheet'));
    assert.equal((await state(page)).modal, true);
    await page.keyboard.press('Escape');
    await focusIs(page, 'Refresh', 'first render');
    await frame('');
    await page.focus('#refresh');
    await frame(piece('sheet'));
    await page.fill('#frame #track_title', 'Tide');
    await frame(piece('sheet'));
    await settled(() => state(page), {open: true, modal: true, inside: true, focus: 'Close', expanded: 'false'});
    await frame(piece('sheet'));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.activeElement.id === 'refresh');
    await frame('');
    await page.focus('#refresh');
    await frame(piece('sheet'));
    await frame(piece('sheet'));
    await frame('');
    await settled(() => state(page), {open: false, modal: false, inside: false, focus: 'Refresh', expanded: 'false'});
    // Focus the user has moved elsewhere is left alone.
    await frame(piece('sheet'));
    await page.evaluate(() => {
      document.querySelector('#frame dialog').close();
      document.querySelector('[data-bpu-opener]').focus();
    });
    await frame('');
    await focusIs(page, 'Edit track');
    await page.close();
  }

  // A row replacement must not move focus to an unrelated or ambiguous action.
  for (const scenario of ['same', 'dismiss', 'elsewhere', 'duplicate', 'changed', 'disabled', 'navigation', 'button', 'autofocus']) {
    const page = await load('closed');
    if (scenario === 'autofocus') await page.addScriptTag({path: require.resolve('@hotwired/turbo/dist/turbo.es2017-umd.js')});
    await page.evaluate(({html, scenario}) => {
      const row = document.querySelector('#refresh');
      row.insertAdjacentHTML('beforebegin', scenario === 'button' ? '<button id="edit:7">Edit</button>' :
        '<a id="edit:7" href="/tracks/7/edit">Edit</a>');
      row.previousElementSibling.focus();
      row.insertAdjacentHTML('afterend', '<section id="editor">' + html + '</section>');
    }, {html: piece('sheet'), scenario});
    await page.locator('#editor dialog:modal').waitFor();
    await page.evaluate(scenario => {
      const link = document.getElementById('edit:7');
      if (scenario === 'autofocus') {
        Turbo.renderStreamMessage(`
          <turbo-stream target="edit:7" action="replace"><template>${link.outerHTML}</template></turbo-stream>
          <turbo-stream target="editor" action="update"><template><input id="next-field" autofocus></template></turbo-stream>`);
        return;
      }
      const replacement = link.cloneNode(true);
      replacement.textContent = 'Edit again';
      if (scenario === 'button') replacement.dataset.bpuMethod = 'delete';
      if (scenario === 'changed') replacement.href = '/tracks/8/edit';
      if (scenario === 'disabled') replacement.setAttribute('aria-disabled', 'true');
      if (scenario === 'duplicate') link.after(replacement.cloneNode(true));
      link.replaceWith(replacement);
      if (scenario === 'dismiss') return;
      if (scenario === 'navigation') {
        const body = document.createElement('body');
        body.append(replacement);
        document.body.replaceWith(body);
        return;
      }
      document.querySelector('#editor').remove();
      if (scenario === 'elsewhere') document.querySelector('#refresh').focus();
    }, scenario);
    if (scenario === 'dismiss') await page.keyboard.press('Escape');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await focusIs(page, scenario === 'autofocus' ? 'next-field' : ['same', 'dismiss'].includes(scenario) ? 'Edit again' :
      scenario === 'elsewhere' ? 'Refresh' : 'body', scenario);
    await page.close();
  }

  // A late script finds focus already inside the bare dialog. Escape still returns it to the trigger.
  {
    const page = await load('autofocus');
    await settled(() => state(page), {open: true, modal: true, inside: true, focus: 'track_title', expanded: 'true'});
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.activeElement.matches('[data-bpu-opener]'));
    await reachable(page);
    await page.close();
  }

  // Rendered open inside something closed, it becomes a modal when that is revealed.
  for (const wrap of ['details', 'hidden']) {
    const page = await load('idle');
    await page.evaluate(([wrap, html]) => {
      document.querySelector('#app').insertAdjacentHTML('beforeend', wrap === 'details'
        ? `<details id="more"><summary>More</summary>${html}</details>`
        : `<button id="show" type="button" onclick="this.nextElementSibling.hidden = false">Show</button><section hidden>${html}</section>`);
    }, [wrap, piece('dialog')]);
    assert.equal(await page.evaluate(() => document.querySelectorAll(':modal').length), 0, wrap);
    await reachable(page);
    await page.click(wrap === 'details' ? '#more > summary' : '#show');
    await page.waitForSelector('#app dialog:modal');
    assert.equal((await state(page)).inside, true, wrap);
    await page.keyboard.press('Escape');
    await focusIs(page, wrap === 'details' ? 'More' : 'Show', wrap);
    await page.close();
  }

  // A Turbo morph of the same markup keeps an open float placed and announced. Closing the sheet closes what it holds.
  for (const float of ['popover', 'calendar']) {
    const page = await load('floats');
    const morph = name => page.evaluate(html => Turbo.renderStreamMessage(
      `<turbo-stream action="update" method="morph" target="app"><template>${html}</template></turbo-stream>`), served[name]);
    const floats = () => page.evaluate(() => {
      const box = document.querySelector(':popover-open');
      return {modal: document.querySelectorAll(':modal').length, open: document.querySelectorAll(':popover-open').length,
        placed: !!box?.style.left && box.getBoundingClientRect().top > 0,
        expanded: document.querySelector('#advanced > [data-bpu-opener]').getAttribute('aria-expanded')};
    });
    await page.click(float === 'popover' ? '#advanced > [data-bpu-opener]' : '.bpu-picker-open');
    await page.waitForSelector(':popover-open');
    const before = {modal: 1, open: 1, placed: true, expanded: String(float === 'popover')};
    await settled(floats, before, float);
    const place = () => page.evaluate(() => JSON.stringify(document.querySelector(':popover-open').getBoundingClientRect()));
    const at = await place();
    await morph('floats');
    await page.waitForTimeout(100);
    await settled(floats, before, float + ' after an identical morph');
    assert.equal(await place(), at, float);
    await morph('floats_closed');
    await page.waitForFunction(() => !document.querySelector(':modal'));
    await page.waitForFunction(() => !document.querySelector(':popover-open'));
    assert.equal((await floats()).expanded, 'false', float);
    await reachable(page);
    await page.close();
  }

  // Morph: the server's attribute is the state. Adding it opens a modal, omitting it closes one for real.
  for (const name of ['drawer', 'dialog']) {
    const page = await load('closed');
    const box = name === 'drawer' ? '.bpu-drawer' : '.bpu-dialog > dialog';
    const opener = name === 'drawer' ? '[data-bpu-overlay=drawer] > [data-bpu-opener]' : '.bpu-dialog > button';
    const modal = () => page.evaluate(selector => document.querySelector(selector).matches(':modal'), box);
    await page.focus(opener);
    await page.evaluate(selector => document.querySelector(selector).setAttribute('open', ''), box);
    assert.equal(await modal(), true, name + ' morphed open');
    const prevented = await page.evaluate(selector => !document.querySelector(selector).dispatchEvent(
      new CustomEvent('turbo:before-morph-attribute', {bubbles: true, cancelable: true,
        detail: {attributeName: 'open', mutationType: 'remove'}})), box);
    assert.equal(prevented, true, name + ' Turbo morph');
    assert.equal(await modal(), false, name);
    assert.equal(await page.evaluate(selector => document.activeElement === document.querySelector(selector), opener), true, name);
    // A morph that is not Turbo's only removes the attribute.
    await page.click(opener);
    assert.equal(await modal(), true, name + ' reopened');
    await page.evaluate(selector => document.querySelector(selector).removeAttribute('open'), box);
    assert.equal(await modal(), false, name + ' attribute removed');
    assert.equal(await page.evaluate(selector => document.activeElement === document.querySelector(selector), opener), true, name);
    if (name === 'drawer') assert.equal((await state(page)).expanded, 'false');
    await reachable(page);
    await page.close();
  }

  // Cache: a snapshot must not carry the open state, and restoring it must not reopen.
  for (const name of ['sheet', 'dialog']) {
    const page = await load(name);
    await page.evaluate(() => {
      document.dispatchEvent(new Event('turbo:before-cache'));
      const app = document.querySelector('#app');
      app.replaceWith(app.cloneNode(true));
    });
    await settled(() => state(page), {open: false, modal: false, inside: false, focus: 'body', expanded: null}, name);
    await reachable(page);
    await page.close();
  }

  // Rendered closed and without a trigger, it waits for the server. Inside a closed panel it stays out of the top layer.
  {
    const page = await load('idle');
    assert.equal((await state(page)).open, false);
    await reachable(page);
    await page.close();
    const nested = await load('hidden');
    assert.equal(await nested.evaluate(() => document.querySelectorAll(':modal').length), 0);
    await reachable(nested);
    await nested.click('[data-bpu-opener]');
    await nested.waitForFunction(() => document.querySelectorAll(':modal').length === 2);
    await nested.close();
  }

  // Touch: the drawer follows the finger, settles after a short pull and leaves on a flick.
  {
    const page = await load('drawer', {width: 390, height: 700});
    const handle = await page.locator('.bpu-drawer-handle').boundingBox();
    const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
    const offset = () => page.evaluate(() => document.querySelector('.bpu-drawer').getBoundingClientRect().top);
    const rest = await offset();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 40, {steps: 4});
    assert.equal(Math.round(await offset() - rest), 40);
    await page.waitForTimeout(250);
    await page.mouse.up();
    assert.equal(await offset(), rest);
    assert.equal((await state(page)).modal, true);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 30);
    await page.mouse.up();
    await page.waitForFunction(() => !document.querySelector('.bpu-drawer').open);
    await page.close();
  }
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`PASS overlays: menu confirmations, server-opened dialog, drawer, sheet and alert (${engine})`);
}

(async () => {
  const engine = process.env.OVERLAY_ENGINE || 'chromium';
  if (engine !== 'chromium') {
    const browser = await require('playwright-core')[engine].launch();
    try { return await serverOpened(browser, engine); } finally { await browser.close(); }
  }
  const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: {width: 900, height: 900} });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.setDefaultTimeout(3000);
    await page.setContent(`<!doctype html><html lang="en"><title>Studio</title><style>.bpu { background:var(--canvas) }</style>
      <body><main class="bpu bpu-stack" id="preview">${markup}</main></body></html>`);
    for (const file of ['bauplan-ui.css', 'patterns.css', 'modules/data.css', 'modules/overlays.css']) {
      await page.addStyleTag({path: root + '/assets/' + file});
    }
    for (const file of ['bauplan-ui.js', 'modules/data.js', 'modules/overlays.js', 'modules/overlays.js']) {
      await page.addScriptTag({path: root + '/assets/' + file});
    }
    await page.addScriptTag({path: require.resolve('axe-core/axe.min.js')});
    const scan = async () => {
      const result = await page.evaluate(async () => (await axe.run(document, {runOnly: {
        type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
      }})).violations.map(v => [v.id, v.nodes.map(n => [n.target, n.failureSummary])]));
      assert.deepEqual(result, []);
    };
    const open = name => page.locator(`[data-bpu-overlay="${name}"] > [data-bpu-opener]`).first();
    const press = key => page.keyboard.press(key);
    const focused = () => page.evaluate(() => document.activeElement.textContent.trim());
    const escape = async () => {
      await press('Escape');
      await page.waitForFunction(() => !document.querySelector('.bpu-modal[open],.bpu-float:popover-open'));
    };
    const visible = locator => locator.isVisible();
    assert(await visible(page.locator('#flash .bpu-toast')));
    await page.click('#flash [data-bpu-overlay-dismiss]');
    await page.evaluate(() => {
      const cached = document.querySelector('#flash');
      cached.replaceWith(cached.cloneNode(true));
    });
    assert(!await page.isVisible('#flash .bpu-toast'));
    await scan();
    await page.click('#dates > [data-bpu-opener]');
    await page.click('#dates .bpu-picker-open');
    await page.waitForSelector('#dates .bpu-pop:popover-open');
    await press('Escape');
    await page.waitForSelector('#dates .bpu-pop:popover-open', {state:'hidden'});
    assert(await page.isVisible('#dates .bpu-float'));
    await escape();
    await open('alert_dialog').click();
    assert.equal(await focused(), 'Cancel');
    await page.mouse.click(5, 5);
    assert(await page.isVisible('[role=alertdialog]'));
    await page.evaluate(() => document.addEventListener('bauplan-ui:confirm', e => e.preventDefault(), {once:true}));
    await page.click('[data-bpu-confirm]');
    assert(await page.isVisible('[role=alertdialog]'));
    await scan();
    await page.click('[data-bpu-confirm]');
    assert.equal(await focused(), 'Remove option');

    await open('sheet').click();
    await page.click('.bpu-sheet [data-bpu-close]');
    assert.equal(await focused(), 'Project team');
    await open('drawer').click();
    await scan();
    const handle = await page.locator('.bpu-drawer[open] .bpu-drawer-handle').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 10);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 90);
    await page.mouse.up();
    assert(!await page.isVisible('.bpu-drawer[open]'));
    await page.click('#nested > [data-bpu-opener]');
    await page.click('#nested .bpu-overlay > [data-bpu-opener]');
    await press('Escape');
    assert(await page.isVisible('#nested .bpu-drawer'));
    assert.equal(await focused(), 'Layer view');
    await escape();
    await page.click('#outer > [data-bpu-opener]');
    await page.click('#outer .bpu-overlay > [data-bpu-opener]');
    await press('Escape');
    assert(await page.isVisible('#outer .bpu-popover'));
    assert.equal(await focused(), 'Print options');
    await escape();

    await open('popover').click();
    await press('Tab');
    assert(await page.locator('.bpu-popover :focus').first().isChecked());
    await escape();
    await open('hover_card').hover();
    await page.waitForSelector('[data-bpu-overlay=hover_card] :popover-open');
    await escape();
    await open('hover_card').focus();
    await press('Enter');
    await escape();
    assert.equal(await focused(), 'Maya Chen');
    await open('tooltip').focus();
    await press('Enter');
    assert(await page.isVisible('[role=tooltip]'));
    await escape();

    await open('dropdown_menu').focus();
    await press('ArrowUp');
    assert.equal(await focused(), 'Archive');
    await press('Enter');
    assert(await page.isVisible('.bpu-menu:popover-open'));
    await press('t');
    assert.equal(await focused(), 'Team');
    await scan();
    await press('Home');
    assert.equal(await focused(), 'Overview');
    await press('Tab');
    assert.equal(await focused(), 'Site plan.pdf');
    await press('Shift+F10');
    assert.equal(await focused(), 'File details');
    await escape();
    await open('context_menu').click({button:'right'});
    assert.equal(await focused(), 'File details');
    await escape();

    await open('menubar').focus();
    await press('ArrowRight');
    assert.equal(await focused(), 'Drawings');
    await press('ArrowDown');
    assert.equal(await focused(), 'Plans');
    await press('ArrowRight');
    assert.equal(await focused(), 'Shortcuts');
    await scan();
    await escape();
    assert.equal(await focused(), 'Help');

    await open('command').click();
    const input = page.locator('.bpu-command-input');
    await input.fill('not found');
    assert(await page.isVisible('.bpu-command-empty'));
    assert.equal(await input.getAttribute('aria-activedescendant'), null);
    await input.fill('project');
    await press('ArrowDown');
    assert.equal(await page.textContent('[aria-selected=true] .bpu-item-label'), 'Garden court');
    await scan();
    await page.evaluate(() => document.addEventListener('bauplan-ui:select', e => {
      window.selection = e.detail.value;
      e.preventDefault();
    }, {once:true}));
    await press('Enter');
    assert.equal(await page.evaluate(() => window.selection), 'Garden court');
    assert(await input.isVisible());
    await press('Enter');
    assert(!await input.isVisible());

    await open('toast').click();
    assert.equal(await focused(), 'Preview notification');
    assert.match(await page.locator('.bpu-toast-live').first().textContent(), /Drawing set ready/);
    await page.click('.bpu-toast:popover-open [data-bpu-overlay-dismiss]');
    await page.evaluate(() => {
      const toast = document.querySelector('.bpu-toast');
      toast.dataset.bpuDuration = '150';
    });
    await open('toast').click();
    await press('Tab');
    await page.waitForTimeout(210);
    assert(await page.isVisible('.bpu-toast:popover-open'));
    await press('Shift+Tab');
    await page.waitForSelector('.bpu-toast:popover-open', {state:'hidden'});
    await page.evaluate(() => document.querySelector('.bpu').dataset.theme = 'dark');
    await page.setViewportSize({width:320, height:520});
    await scan();
    for (const name of ['sheet','drawer','command','alert_dialog','dropdown_menu','popover']) {
      await open(name).click();
      assert(await page.evaluate(() => {
        const {left,top,right,bottom} = document.querySelector('.bpu-modal[open],.bpu-float:popover-open').getBoundingClientRect();
        return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight;
      }), name);
      await escape();
    }
    await open('popover').click();
    await page.evaluate(() => {
      document.dispatchEvent(new Event('turbo:before-cache'));
      const el = document.querySelector('[data-bpu-overlay=popover]');
      el.replaceWith(el.cloneNode(true));
    });
    assert.equal(await open('popover').getAttribute('aria-expanded'), 'false');
    await open('popover').click();
    assert(await page.isVisible('.bpu-popover:popover-open'));
    await escape();
    assert.deepEqual(errors, []);
    console.log('PASS overlays: keyboard, pointer, events, axe, narrow screens and Turbo');
    await serverOpened(browser, 'chromium');
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
