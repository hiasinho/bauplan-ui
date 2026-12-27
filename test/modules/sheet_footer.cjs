// ENGINE=firefox SHOTS=1 node test/modules/sheet_footer.cjs
// A sheet's footer stays in view below a scrolling body, and gives way when room is short.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const engine = process.env.ENGINE || 'chromium';
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-rjson', '-e', `
  button = ->(label, **rest) { {ui: :button, label: label, **rest} }
  rooms = (1..12).map { |i| {ui: :input, id: "room-#{i}", label: "Room #{i}", name: "rooms[#{i}]", value: "Studio #{i}"} }
  form = [{ui: :form, id: "edit", url: "/floors/2", method: :post, children: [
    {ui: :error_summary, title: "Fix the floor", errors: [{message: "Room 12 is taken", field: "room-12"}]},
    *rooms,
    {ui: :popover, id: "more", trigger: button.("Finishes"), children: [{ui: :switch, label: "Polished concrete"}]},
    {ui: :multi_select, id: "people", label: "People", name: "people[]", options: %w[Ada Ben Cleo].map { |v| {value: v.downcase, label: v} }},
    {ui: :textarea, id: "notes", label: "Notes", name: "notes"},
    {ui: :input, id: "code", label: "Drawing number", name: "code", required: true}]}]
  save = [button.("Cancel", close: true), button.("Save floor", type: :submit, variant: :primary, form: "edit")]
  tall = ["Cancel and keep the drawing", "Save as a private draft", "Duplicate for another floor",
          "Send to the workshop for review", "Archive the previous revision"].map { |label| button.(label) }
  sheet = {ui: :sheet, id: "floor", title: "Edit floor", description: "Changes apply to every room.", trigger: button.("Edit"), children: form, footer: save}
  trees = {
    form: sheet, start: sheet.merge(side: :start), tall: sheet.merge(footer: tall), served: sheet.except(:trigger).merge(open: true),
    served_tall: sheet.except(:trigger).merge(open: true, footer: tall),
    served_plain: sheet.except(:trigger, :footer).merge(open: true), plain: sheet.except(:footer),
    text: sheet.merge(children: [{ui: :text, text: "Check the window reveals. " * 200}]),
    fields: sheet.merge(children: rooms),
    short: sheet.merge(children: [{ui: :input, label: "Title"}])
  }
  puts JSON.generate(html: trees.transform_values { |tree| BauplanUI.render(tree, scope: "floor") },
                     css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {encoding: 'utf8', maxBuffer: 8 * 1024 * 1024}));

(async () => {
  const {checkFocus} = await import('../../tools/focus.mjs');
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  const errors = [];

  async function load(name, {width = 1040, height = 740, touch = false, theme = 'light', dir = 'ltr', script = true, css = fixture.css, extra = ''} = {}) {
    const page = await browser.newPage({viewport: {width, height}, hasTouch: touch, isMobile: touch && engine !== 'firefox',
      colorScheme: theme, reducedMotion: 'reduce', javaScriptEnabled: script});
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    // Requests need an origin. Nothing leaves this page.
    await page.route('https://app.test/**', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: `<!doctype html>
      <html lang="en" dir="${dir}"><meta name="viewport" content="width=device-width"><title>Floors</title><style>${css}${extra}</style>
      <body class="bpu" data-theme="${theme}"><main>${fixture.html[name]}</main>`}));
    await page.goto('https://app.test/');
    if (!script) return page;
    await page.evaluate(() => addEventListener('error', e => { window.loopError = e.message; }));
    await page.addScriptTag({path: require.resolve('@hotwired/turbo/dist/turbo.es2017-umd.js')});
    await page.addScriptTag({content: fixture.js});
    if (!name.startsWith('served')) await page.getByRole('button', {name: 'Edit', exact: true}).press('Enter');
    await page.locator('dialog:modal').waitFor();
    return page;
  }
  const frame = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))));
  const look = page => page.evaluate(() => {
    const box = document.querySelector('.bpu-sheet[open]'), body = box.querySelector('.bpu-sheet-body');
    const foot = box.querySelector('.bpu-panel-foot').getBoundingClientRect(), active = document.activeElement.getBoundingClientRect();
    const scrolls = el => el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY === 'auto';
    return {box: scrolls(box), body: scrolls(body), top: [box.scrollTop, body.scrollTop], foot: [foot.top, foot.bottom],
      active: [active.top, active.bottom], label: document.activeElement.id || document.activeElement.textContent.trim(),
      inBody: body.contains(document.activeElement), wide: box.scrollWidth > box.clientWidth + 1 || body.scrollWidth > body.clientWidth + 1};
  });
  // WebKit focuses first and scrolls a frame later.
  async function settled(page, test, message) {
    let state;
    for (let i = 0; i < 40; i++) {
      await frame(page);
      state = await look(page);
      if (test(state)) return state;
    }
    assert.fail(`${message}: ${JSON.stringify(state)}`);
  }
  const pinned = height => s => s.body && !s.box && s.top[0] === 0 && Math.abs(s.foot[1] - height) < 2 && !s.wide;
  const flowing = s => s.box && !s.body && !s.wide;
  // WebKit reveals the caret of a textarea rather than the whole box, here as on any page.
  const caretOnly = s => engine === 'webkit' && s.label === 'notes';
  const clear = height => s => s.active[0] >= 3 && (caretOnly(s) ? s.active[0] + 36 : s.active[1] + 3) <= (s.inBody && !s.box ? s.foot[0] : height);
  const shot = (page, name) => process.env.SHOTS && page.screenshot({animations: 'disabled',
    path: `${process.env.SHOTS_DIR || 'build/28-sheet-footer/shots'}/${engine}-${name}.png`});
  const tab = back => (back ? 'Shift+' : '') + (engine === 'webkit' ? 'Alt+Tab' : 'Tab');

  // Every stop, forwards and backwards, is wholly visible with its ring, whichever region scrolls.
  async function walk(page, mode, height, name) {
    for (const back of [false, true]) {
      const seen = [];
      await page.locator(back ? '.bpu-panel-foot button >> nth=-1' : '.bpu-sheet [data-bpu-overlay-dismiss]').focus();
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press(tab(back));
        // Past the last control, browsers differ: their own chrome, the dialog, a scroller, then around again.
        if (await page.evaluate(() => document.activeElement.matches('body, dialog, .bpu-sheet-body'))) {
          if (seen.length) break;
          continue;
        }
        const state = await settled(page, s => mode(s) && clear(height)(s), `${name} ${back ? 'back' : 'forward'}`);
        if (seen.includes(state.label)) break;
        const focus = await checkFocus(page);
        assert(focus.ok || caretOnly(state), `${name}: ${JSON.stringify(focus)}`);
        seen.push(state.label);
      }
      assert(['room-1', 'room-8', 'room-12', 'more', 'notes', 'code'].every(id => seen.some(label => label === id || (id === 'more' && label === 'Finishes'))), seen.join());
      assert.equal(seen.length, new Set(seen).size, `${name}: no extra tab stops: ${seen.join()}`);
    }
  }

  try {
    for (const touch of [false, true]) for (const theme of ['light', 'dark']) {
      const height = touch ? 844 : 740, name = `${touch ? 'phone' : 'desktop'}-${theme}`;
      const page = await load('form', {width: touch ? 390 : 1040, height, touch, theme});
      await settled(page, s => pinned(height)(s) && s.label === 'Close', `${name}: open`);
      await shot(page, name);
      if (theme === 'light') await walk(page, pinned(height), height, name);

      // The jump from an error, and any script, lands above the footer.
      await page.locator('a[href="#room-12"]')[touch ? 'tap' : 'click']();
      let state = await settled(page, s => s.label === 'room-12' && clear(height)(s), `${name}: error link`);
      await shot(page, name + '-error');
      for (const block of ['end', 'nearest', 'start']) {
        await page.evaluate(block => {
          document.querySelector('.bpu-sheet-body').scrollTop = 0;
          const field = document.querySelector('#room-9');
          field.focus({preventScroll: true});
          field.scrollIntoView({block});
        }, block);
        await settled(page, s => pinned(height)(s) && clear(height)(s), `${name}: scrollIntoView ${block}`);
      }

      // Native validation from the footer's submitter reaches a field far above or below it.
      await page.evaluate(() => { document.querySelector('.bpu-sheet-body').scrollTop = 0; });
      await page.getByRole('button', {name: 'Save floor'})[touch ? 'tap' : 'click']();
      await settled(page, s => s.label === 'code' && clear(height)(s), `${name}: invalid field`);

      // Floating controls inside the body follow it, and Escape closes them first.
      await page.locator('#more > button')[touch ? 'tap' : 'click']();
      await page.locator('#more .bpu-popover:popover-open').waitFor();
      await frame(page);
      assert(await page.evaluate(() => {
        const panel = document.querySelector('#more .bpu-popover').getBoundingClientRect();
        const hit = document.elementFromPoint(panel.x + panel.width / 2, panel.y + panel.height / 2);
        return panel.top >= 0 && panel.bottom <= innerHeight && !!hit.closest('.bpu-popover');
      }), 'the popover is above the footer');
      await shot(page, name + '-popover');
      await page.keyboard.press('Escape');
      await page.locator('#people-trigger')[touch ? 'tap' : 'click']();
      await page.locator('#people-panel:popover-open').waitFor();
      await frame(page);
      await shot(page, name + '-select');
      for (const label of ['Ben', 'Cleo']) await page.locator('#people-panel').getByText(label, {exact: true})[touch ? 'tap' : 'click']();
      assert.equal(await page.locator('#people-panel:popover-open input:checked').count(), 2, 'choosing keeps the picker open');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#people-panel:popover-open').count(), 0);
      assert.equal(await page.locator('dialog:modal').count(), 1);

      await page.addScriptTag({path: require.resolve('axe-core/axe.min.js')});
      assert.deepEqual(await page.evaluate(async () => (await axe.run('dialog[open]', {runOnly: {
        type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']}})).violations.map(v => [v.id, v.nodes.map(n => n.target)])), []);

      await page.fill('#code', 'A-101');
      const request = page.waitForRequest(r => r.method() === 'POST');
      await page.getByRole('button', {name: 'Save floor'})[touch ? 'tap' : 'click']();
      const data = new URLSearchParams((await request).postData());
      assert.deepEqual([data.get('rooms[12]'), data.get('code')], ['Studio 12', 'A-101'], 'the footer submits the whole form');
      await page.close();
    }

    // A short viewport scrolls as one region. Rotation keeps the focused field, or the place, in view.
    {
      const page = await load('form', {width: 844, height: 390, touch: true});
      await settled(page, flowing, 'landscape');
      await walk(page, flowing, 390, 'landscape');
      await page.focus('#room-9');
      await settled(page, clear(390), 'landscape focus');
      await shot(page, 'landscape');
      await page.setViewportSize({width: 390, height: 844});
      await settled(page, s => pinned(844)(s) && clear(844)(s), 'portrait');
      await page.setViewportSize({width: 844, height: 390});
      await settled(page, s => flowing(s) && clear(390)(s), 'landscape again');
      await page.evaluate(() => { document.activeElement.blur(); document.querySelector('.bpu-sheet').scrollTop = 200; });
      await frame(page);
      await page.setViewportSize({width: 390, height: 844});
      await settled(page, s => pinned(844)(s) && Math.abs(s.top[1] - 200) < 2, 'the reading position survives');
      await page.close();
    }

    // A footer with many rows, or enlarged labels, joins the flow and returns when there is room.
    {
      const page = await load('tall', {width: 390, height: 740, touch: true});
      await settled(page, flowing, 'tall footer');
      await walk(page, flowing, 740, 'tall footer');
      await shot(page, 'tall');
      await page.setViewportSize({width: 390, height: 1400});
      await settled(page, s => !s.box && Math.abs(s.foot[1] - 1400) < 2, 'tall footer with room');
      await page.close();

      const large = await load('form', {width: 390, height: 740, touch: true});
      await settled(large, pinned(740), 'before enlarging');
      await large.focus('#room-9');
      await large.addStyleTag({content: '.bpu .bpu-btn,.bpu label,.bpu input { font-size:56px; height:auto; line-height:1.4 }'});
      await settled(large, s => flowing(s) && clear(740)(s), 'enlarged text');
      await shot(large, 'large-text');
      assert.equal(await large.evaluate(() => window.loopError), undefined, 'no ResizeObserver loop');
      await large.close();
    }

    // Text alone still scrolls from the keyboard: focus starts on Close, inside the scrolling body.
    {
      const page = await load('text');
      await settled(page, pinned(740), 'text');
      await page.keyboard.press('PageDown');
      await settled(page, s => s.top[1] > 100, 'PageDown');
      await page.close();
    }

    // Short content does not scroll, and a sheet without a footer keeps its single region.
    {
      const page = await load('short');
      await settled(page, s => !s.box && !s.body && Math.abs(s.foot[1] - 740) < 2, 'short');
      await page.close();
      const plain = await load('plain');
      assert.deepEqual(await plain.evaluate(() => {
        const box = document.querySelector('.bpu-sheet');
        return [box.querySelectorAll('.bpu-sheet-body').length, box.scrollHeight > box.clientHeight];
      }), [0, true]);
      await plain.close();
    }

    // Safe areas and direction: only the body's top, the footer's bottom and the outer edge grow.
    for (const [name, dir, left, right] of [['form', 'ltr', 0, 30], ['form', 'rtl', 20, 0], ['start', 'ltr', 20, 0], ['start', 'rtl', 0, 30]]) {
      const css = Object.entries({top: 44, bottom: 34, left: 20, right: 30})
        .reduce((text, [edge, size]) => text.replaceAll(`env(safe-area-inset-${edge},0px)`, size + 'px'), fixture.css);
      const page = await load(name, {width: 390, height: 844, dir, css});
      const plain = await load(name, {width: 390, height: 844, dir});
      const measure = page => page.evaluate(() => ['.bpu-sheet-body', '.bpu-panel-foot'].map(part => {
        const s = getComputedStyle(document.querySelector('.bpu-sheet[open] > ' + part));
        return [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(parseFloat);
      }));
      const [inset, base] = [await measure(page), await measure(plain)];
      assert.deepEqual(inset.map((part, i) => part.map((v, j) => Math.round(v - base[i][j]))),
        [[44, right, 0, left], [0, right, 34, left]], `${name} ${dir}`);
      await settled(page, pinned(844), `${name} ${dir}`);
      if (name === 'form') await shot(page, 'safe-' + dir);
      await Promise.all([page.close(), plain.close()]);
    }

    // A focused control that was in view stays there through every change of layout, in the body or the footer.
    // One the reader has scrolled away from does not pull the text back.
    const inView = (label, height, mode) => s => s.label === label && mode(s) && clear(height)(s);
    const morph = async (page, name) => {
      await page.evaluate(html => {
        document.querySelector('main').id = 'app';
        Turbo.renderStreamMessage(`<turbo-stream action="update" method="morph" target="app"><template>${html}</template></turbo-stream>`);
      }, fixture.html[name]);
      await page.waitForFunction(() => !document.querySelector('turbo-stream'));
    };
    {
      const phone = {width: 360, height: 640, touch: true};
      let page = await load('form', phone);
      const save = page.getByRole('button', {name: 'Save floor'});
      await save.focus();
      await settled(page, inView('Save floor', 640, pinned(640)), 'Save');
      await page.setViewportSize({width: 760, height: 350});
      await settled(page, inView('Save floor', 350, flowing), 'Save after rotation');
      await shot(page, 'save-rotated');
      await page.setViewportSize({width: 360, height: 640});
      await page.focus('#code');
      await settled(page, inView('code', 640, pinned(640)), 'last field');
      await page.setViewportSize({width: 360, height: 490});
      await settled(page, inView('code', 490, pinned(490)), 'last field in a lower sheet');
      await page.setViewportSize({width: 360, height: 640});
      await page.addStyleTag({content: '.bpu .bpu-btn,.bpu label,.bpu input { font-size:22px; height:auto; line-height:1.4 }'});
      await settled(page, inView('code', 640, pinned(640)), 'last field with larger text');
      await shot(page, 'larger-text');
      // Browsers anchor the text at the top of the view when something grows above the focused field.
      await page.evaluate(() => { document.querySelector('#room-11').style.height = '200px'; });
      await settled(page, inView('code', 640, pinned(640)), 'a field above grew');
      // Closing far down and opening again starts from the top, with Close in view.
      await page.keyboard.press('Escape');
      await page.getByRole('button', {name: 'Edit', exact: true}).press('Enter');
      await settled(page, inView('Close', 640, pinned(640)), 'reopened');
      await page.close();

      page = await load('fields', phone);
      await page.focus('#room-12');
      await settled(page, inView('room-12', 640, pinned(640)), 'separate fields');
      await page.addStyleTag({content: '.bpu .bpu-btn,.bpu label,.bpu input { font-size:22px; height:auto; line-height:1.4 }'});
      await settled(page, inView('room-12', 640, pinned(640)), 'separate fields with larger text');
      await page.close();

      page = await load('text', phone);
      await settled(page, inView('Close', 640, pinned(640)), 'text');
      await page.evaluate(() => { document.querySelector('.bpu-sheet-body').scrollTop = 420; });
      await settled(page, s => s.top[1] === 420, 'reader moved on');
      await page.setViewportSize({width: 760, height: 350});
      await settled(page, s => flowing(s) && Math.abs(s.top[0] - 420) < 2, 'the text stays after rotation');
      await page.setViewportSize({width: 360, height: 640});
      await settled(page, s => pinned(640)(s) && Math.abs(s.top[1] - 420) < 2, 'the text stays after rotating back');
      await page.close();

      // The server can grow, add and remove the footer of an open sheet.
      page = await load('served', phone);
      await page.locator('.bpu-panel-foot button').last().focus();
      await morph(page, 'served_tall');
      await settled(page, s => flowing(s) && !s.inBody && clear(640)(s), 'the footer grew around its focus');
      await page.close();
      page = await load('served_plain', phone);
      await page.focus('#code');
      await morph(page, 'served_tall');
      await settled(page, inView('code', 640, flowing), 'a tall footer arrived');
      await morph(page, 'served');
      await settled(page, inView('code', 640, pinned(640)), 'an ordinary footer replaced it');
      await morph(page, 'served_plain');
      await frame(page); await frame(page);
      assert.deepEqual(await page.evaluate(() => {
        const {top, bottom} = document.activeElement.getBoundingClientRect();
        return [document.activeElement.id, top > 0 && bottom <= innerHeight, document.querySelector('.bpu-sheet').matches('[data-bpu-flow]')];
      }), ['code', true, false], 'the footer left');
      await morph(page, 'served_tall');
      await settled(page, inView('code', 640, flowing), 'and came back');
      assert.equal(await page.evaluate(() => window.loopError), undefined, 'no ResizeObserver loop');
      await page.close();
    }

    // A Turbo morph keeps the place, the focus and the measured mode.
    for (const [name, height, mode] of [['served', 740, pinned(740)], ['served_tall', 740, flowing]]) {
      const page = await load(name, {width: 390, height, touch: true});
      await settled(page, mode, name);
      await page.focus('#room-9');
      const before = await settled(page, clear(height), name + ' focus');
      await morph(page, name);
      const after = await settled(page, mode, name + ' morph');
      assert.deepEqual([after.label, after.top], [before.label, before.top]);
      await page.close();
    }

    // A server-open fallback must not switch scrollers and lose the reader's place on rotation.
    {
      const page = await load('served', {width: 360, height: 640, touch: true, script: false, theme: 'dark'});
      const panel = page.locator('dialog[open]');
      await page.locator('#room-8').scrollIntoViewIfNeeded();
      const before = await panel.evaluate(el => el.scrollTop);
      assert(before > 0, 'the dialog is the single scroll region');
      await shot(page, 'no-script-reading');
      await page.setViewportSize({width: 760, height: 350});
      await shot(page, 'no-script-rotated');
      assert(await panel.evaluate(el => el.scrollTop) >= before - 1, 'rotation retained the reading position');
      await page.close();
    }
    // Both the fields and the footer stay reachable without the script.
    for (const [name, width, height] of [['served', 1040, 740], ['served', 844, 390], ['served_tall', 320, 568]]) {
      const page = await load(name, {width, height, script: false});
      const last = page.locator('.bpu-panel-foot button').last();
      assert(flowing(await look(page)), 'one scrolling dialog even for a tall footer');
      for (const target of [page.locator('#code'), last, page.locator('#room-1')]) {
        await target.scrollIntoViewIfNeeded();
        const box = await target.boundingBox();
        assert(box.y >= 0 && box.y + box.height <= height + 1, `${name} ${height}: ${JSON.stringify(box)}`);
      }
      await shot(page, `no-script-${name}-${height}`);
      await page.close();
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
  console.log(`sheet_footer ok (${engine})`);
})().catch(error => { console.error(error); process.exitCode = 1; });
