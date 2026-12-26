// Browser checks for the fields module: axe in both themes, narrow widths, keyboard, drop and Turbo state.
// Run: node test/modules/fields.cjs
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const markup = execFileSync('bundle', ['exec', 'ruby', '-e', `
  require_relative "lib/bauplan_ui"
  catalog = JSON.parse(File.read("catalog/fields.json"))
  catalog.each do |name, entry|
    nodes = [entry.fetch("example"), *entry.fetch("variants").values]
    nodes.each_with_index { |node, i| puts "<div data-demo='#{name}-#{i}'>" + BauplanUI.render(node, scope: "#{name}-#{i}") + "</div>" }
  end
  people = [{value: "maya", label: "Maya Okafor", hint: "Mixing", group: "Studio"}, {value: "leo", label: "Léo Brandt", group: "Studio"},
            {value: "june", label: "June Park", disabled: true}, {value: "felix", label: "Felix Amara"}, {value: "ines", label: "Inés Duarte", hint: "Mastering"}]
  stores = [{value: "stream", label: "Streaming"}, {value: "download", label: "Downloads"}, {value: "vinyl", label: "Vinyl"}]
  puts "<form id='kit' enctype='multipart/form-data'>"
  puts BauplanUI.render(ui: :error_summary, id: "problems", title: "Fix these", scope: "kit-a", errors: [
    {message: "Enter a title", field: "title"}, {message: "Pick a format", field: "format"}, {message: "Add people", field: "crew"},
    {message: "Attach stems", field: "stems"}, {message: "Check the window", field: "window"}, {message: "Accept the terms", field: "terms"},
    {message: "Removed field", field: "missing"}, {message: "Edited elsewhere"}])
  puts BauplanUI.render(ui: :input, id: "title", label: "Title", name: "title", error: "Enter a title", scope: "kit-b")
  puts BauplanUI.render(ui: :radio_group, id: "format", label: "Format", name: "format", value: "flac", scope: "kit-c",
    options: [{value: "wav", label: "WAV"}, {value: "flac", label: "FLAC"}])
  puts BauplanUI.render(ui: :multi_select, id: "crew", label: "Crew", name: "crew[]", values: ["maya", "june"], options: people,
    placeholder: "Add people", scope: "kit-d")
  puts BauplanUI.render(ui: :file_upload, id: "stems", label: "Stems", name: "stems[]", multiple: true, description: "WAV or FLAC", scope: "kit-e")
  puts BauplanUI.render(ui: :file_upload, id: "cover", label: "Cover", name: "cover", accept: "image/png", scope: "kit-f")
  puts BauplanUI.render(ui: :fieldset, id: "window", label: "Window", scope: "kit-g", children: [
    {ui: :input, id: "from", label: "From", name: "from", type: "date"}, {ui: :input, id: "to", label: "To", name: "to", type: "date"}])
  puts BauplanUI.render(ui: :checkbox, id: "terms", label: "I accept the terms", name: "terms", scope: "kit-h")
  puts BauplanUI.render(ui: :multi_select, id: "stores", label: "Stores", name: "stores[]", variant: "inline", values: ["vinyl"], options: stores, scope: "kit-i")
  puts BauplanUI.render(ui: :button, id: "after", label: "Save", scope: "kit-j")
  puts "</form>"
  puts "<form id='strict'>"
  puts BauplanUI.render(ui: :multi_select, id: "need", label: "Needed", name: "need[]", required: true, searchable: false, options: stores, scope: "strict-a")
  puts "</form>"
  puts BauplanUI.render(ui: :file_upload, id: "locked", label: "Master", name: "master", disabled: true, scope: "kit-k")
  puts "<div id='tail'>" + BauplanUI.render(ui: :multi_select, id: "low", label: "Low", name: "low[]", options: people, scope: "kit-l") + "</div>"
`], { cwd: root, encoding: 'utf8' });

const css = ['assets/bauplan-ui.css', 'assets/patterns.css', 'assets/modules/forms.css', 'assets/modules/fields.css'].map(read).join('\n');
const scripts = ['assets/modules/forms.js', 'assets/modules/fields.js'].map(read);
const wav = name => ({ name, mimeType: 'audio/wav', buffer: Buffer.alloc(name.length * 700, 1) });

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 720, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.setDefaultTimeout(3000);
    await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fields</title>
      <style>${css} body { margin:0 } .bpu { background:var(--paper); padding:16px; display:grid; gap:18px }</style></head>
      <body><main class="bpu" id="preview">${markup}</main></body></html>`);

    // Before the script: the native file input is in flow and visible, and nothing pretends to search.
    assert.equal(await page.locator('.bpu-file-upload:has(#stems) .bpu-file-prompt').isVisible(), false);
    assert.equal(await page.locator('#stems').evaluate(el => getComputedStyle(el).opacity), '1');
    assert.equal(await page.locator('#stores input[type=search]').isVisible(), false);
    await page.locator('#crew-trigger').click(); // popovertarget opens the list with no script at all
    assert(await page.locator('#crew-panel').evaluate(el => el.matches(':popover-open')));
    assert(await page.locator('#crew-panel input[value=leo]').isVisible());
    await page.keyboard.press('Escape');

    for (const js of [...scripts, ...scripts]) await page.addScriptTag({ content: js }); // twice: no doubled listeners
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    await page.evaluate(() => {
      window.seen = [];
      for (const type of ['change', 'submit']) {
        document.addEventListener(type, event => {
          if (type === 'submit') event.preventDefault();
          const value = event.target.type === 'checkbox' ? `${event.target.value}=${event.target.checked}` : event.target.type === 'file' ? event.target.files.length : event.target.value ?? '';
          window.seen.push(`${type}:${event.target.name || event.target.id}:${value}`);
        });
      }
    });
    const seen = () => page.evaluate(() => window.seen.splice(0));
    const frame = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.value || document.activeElement.type || document.activeElement.tagName);
    const open = id => page.locator(`#${id}-panel`).evaluate(el => el.matches(':popover-open'));
    const data = form => page.evaluate(form => [...new FormData(document.querySelector(form)).entries()].map(([key, value]) => `${key}=${value instanceof File ? value.name : value}`), form);
    const axe = async label => {
      for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => document.querySelector('main').toggleAttribute('data-theme', false) ||
          (theme === 'dark' && document.querySelector('main').setAttribute('data-theme', 'dark')), theme);
        const violations = await page.evaluate(async () => (await axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
          rules: { 'label-content-name-mismatch': { enabled: true } }
        })).violations.map(v => [v.id, v.nodes.slice(0, 3).map(n => n.target[0]), v.nodes[0].failureSummary]));
        assert.deepEqual(violations, [], `${label}, ${theme}: ${JSON.stringify(violations, null, 1)}`);
      }
      await page.evaluate(() => document.querySelector('main').removeAttribute('data-theme'));
    };
    await frame();

    // Accessibility and layout at rest
    assert.equal(await page.locator('[data-bpu-multi-select]:not([data-bpu-ready]),[data-bpu-upload]:not([data-bpu-ready])').count(), 0);
    assert(await page.locator('#problems a').evaluateAll(links =>
      links.length > 1 && links.every(link => link.getBoundingClientRect().height >= 24)),
      'successive error links are independent pointer targets');
    await axe('at rest');
    for (const width of [320, 375, 768, 1250]) {
      await page.setViewportSize({ width, height: 900 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflows at ${width}`);
    }
    await page.setViewportSize({ width: 720, height: 900 });

    // Multi-select: opens under its trigger, search takes focus
    const trigger = page.locator('#crew-trigger'), value = () => page.textContent('#crew-value');
    const shown = id => page.locator(`#${id}-list .bpu-multi-select-option:not([hidden]) input`).evaluateAll(list => list.map(box => box.value));
    assert.equal(await value(), 'Maya Okafor, June Park');
    assert.equal(await page.textContent('#crew-count [data-bpu-selected]'), '2');
    await trigger.focus();
    await page.keyboard.press('Enter');
    assert(await open('crew'));
    await frame();
    assert.equal(await page.evaluate(() => document.activeElement.type), 'search');
    const [button, panel] = await Promise.all([trigger.boundingBox(), page.locator('#crew-panel').boundingBox()]);
    assert(Math.abs(button.x - panel.x) < 1 && Math.abs(button.width - panel.width) < 1 && panel.y >= button.y + button.height, 'list sits under its trigger');
    await axe('open list');

    // Search filters without touching the submitted values; keys move through real checkboxes
    const crewSearch = page.locator('#crew-panel input[type=search]');
    await crewSearch.fill('rmi'); // must not match the join of "Okafor" and "Mixing"
    assert.deepEqual(await shown('crew'), []);
    await crewSearch.fill('mast');
    assert.equal(await page.locator('#crew-list .bpu-multi-select-heading:visible').count(), 0);
    await page.evaluate(() => document.getElementById('strict').reset());
    await frame();
    assert.equal(await crewSearch.inputValue(), 'mast', 'reset stays in its own form');
    await page.keyboard.press('ArrowDown');
    assert.equal(await focused(), 'ines');
    await page.keyboard.press('Escape');
    assert(await open('crew'));
    assert.equal(await crewSearch.inputValue(), '');
    await crewSearch.focus();
    await page.keyboard.type('leo'); // matches the accented label
    assert.deepEqual(await shown('crew'), ['leo']);
    assert.equal(await page.locator('#crew-list [role=group]:not([hidden])').count(), 1);
    await page.keyboard.press('Enter'); // must not submit the form
    await page.keyboard.press('ArrowDown');
    assert.equal(await focused(), 'leo');
    await page.keyboard.press('Space');
    assert.equal(await value(), 'Maya Okafor, Léo Brandt, June Park');
    assert.equal(await page.textContent('#crew-count [data-bpu-selected]'), '3');
    assert.equal(await page.textContent('#crew-panel .bpu-multi-select-foot > span'), '3 selected');
    assert.deepEqual(await seen(), ['change:crew[]:leo=true']);
    assert((await data('#kit')).includes('crew[]=maya'), 'a filtered-out option stays submitted');
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.evaluate(() => document.activeElement.type), 'search');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('mast'); // matches a hint
    assert.deepEqual(await shown('crew'), ['ines']);
    await page.keyboard.press('Control+A');
    await page.keyboard.type('zzz');
    assert.deepEqual(await shown('crew'), []);
    assert(await page.locator('#crew-panel .bpu-multi-select-empty').isVisible());
    await page.keyboard.press('ArrowDown'); // nowhere to go
    assert.equal(await page.evaluate(() => document.activeElement.type), 'search');
    await page.keyboard.press('Escape'); // first clears the search
    assert(await open('crew'));
    assert.equal(await page.inputValue('#crew-panel input[type=search]'), '');
    assert.equal((await shown('crew')).length, 5);
    await page.keyboard.press('Escape'); // then closes
    assert.equal(await open('crew'), false);
    assert.equal(await focused(), 'crew-trigger', 'Escape returns focus to the trigger');

    await page.keyboard.press('ArrowDown'); // opens from the trigger with the filter cleared
    assert(await open('crew'));
    await frame();
    assert.deepEqual(await shown('crew'), ['maya', 'leo', 'june', 'felix', 'ines']);
    assert.equal(await page.inputValue('#crew-panel input[type=search]'), '');
    await page.keyboard.press('ArrowDown');
    assert.equal(await focused(), 'maya');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown'); // skips disabled June
    assert.equal(await focused(), 'felix');
    await page.keyboard.press('Enter'); // toggles instead of submitting
    assert(await page.isChecked('#crew input[value=felix]'));
    await page.keyboard.press('End');
    assert.equal(await focused(), 'ines');
    await page.keyboard.press('Home');
    assert.equal(await focused(), 'maya');
    await page.keyboard.type('fe'); // typing on an option carries on in the search box
    assert.equal(await page.inputValue('#crew-panel input[type=search]'), 'fe');
    assert.deepEqual(await shown('crew'), ['felix']);
    await page.keyboard.press('Escape');
    assert.deepEqual(await seen(), ['change:crew[]:felix=true']);

    // Clear leaves disabled choices alone and keeps focus inside the panel
    await page.locator('#crew-panel [data-bpu-clear]').click();
    assert.equal(await value(), 'June Park');
    assert.deepEqual(await seen(), ['change:crew[]:maya=false', 'change:crew[]:leo=false', 'change:crew[]:felix=false']);
    assert(await page.locator('#crew-panel [data-bpu-clear]').isDisabled());
    assert.equal(await page.evaluate(() => document.activeElement.type), 'search');
    assert(await open('crew'));
    await page.locator('#crew-list input[value=ines]').check();
    assert.deepEqual((await data('#kit')).filter(pair => pair.startsWith('crew')), ['crew[]=', 'crew[]=ines'], 'disabled June is not submitted');
    await page.locator('#crew-trigger').click(); // the trigger toggles
    assert.equal(await open('crew'), false);
    await page.locator('#crew-trigger').click();
    await page.locator('#crew-panel [data-bpu-clear]').focus();
    await page.keyboard.press('Tab'); // leaving the control closes it
    assert.equal(await open('crew'), false);
    assert.notEqual(await focused(), 'crew-trigger');
    await seen();

    // Narrow screens and low triggers: the panel stays inside the viewport
    await page.setViewportSize({ width: 320, height: 560 });
    await page.locator('#low-trigger').evaluate(el => el.scrollIntoView({ block: 'end' }));
    await page.locator('#low-trigger').click();
    await frame();
    const [low, lowPanel] = await Promise.all([page.locator('#low-trigger').boundingBox(), page.locator('#low-panel').boundingBox()]);
    assert(lowPanel.y + lowPanel.height <= low.y, 'flips above when there is no room below');
    assert(lowPanel.x >= 0 && lowPanel.x + lowPanel.width <= 320 && lowPanel.y >= 0, 'stays inside a narrow viewport');
    await page.evaluate(() => document.dispatchEvent(new Event('turbo:before-cache')));
    assert.equal(await open('low'), false, 'snapshots close the list');
    assert.equal(await page.locator('#low[data-bpu-ready]').count(), 0);
    await page.evaluate(() => document.dispatchEvent(new Event('turbo:load'))); // restoration visit
    await frame();
    assert.equal(await page.locator('#low[data-bpu-ready]').count(), 1);
    await page.setViewportSize({ width: 720, height: 900 });

    // Inline list: same checkboxes and search, no popover
    await page.locator('#stores input[type=search]').fill('down');
    assert.deepEqual(await shown('stores'), ['download']);
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    assert.deepEqual((await data('#kit')).filter(pair => pair.startsWith('stores')), ['stores[]=', 'stores[]=download', 'stores[]=vinyl']);
    assert.deepEqual(await seen(), ['change:stores[]:download=true'], 'neither search nor Enter in it reaches the form');

    // Required: native validation, with the list opened so the message has somewhere to show
    await page.evaluate(() => document.querySelector('#strict').requestSubmit());
    assert(await open('need'), 'the invalid group is revealed');
    assert.equal(await focused(), 'stream');
    assert.equal(await page.locator('#need input:invalid').count(), 1);
    await page.keyboard.press('Escape');
    assert.equal(await focused(), 'need-trigger', 'dismissal after validation restores focus');
    await page.evaluate(() => document.querySelector('#strict').requestSubmit());
    assert.deepEqual(await seen(), []);
    await page.keyboard.press('Space');
    assert.equal(await page.locator('#need input:invalid').count(), 0);
    await page.evaluate(() => document.querySelector('#strict').requestSubmit());
    assert.deepEqual(await seen(), ['change:need[]:stream=true', 'submit:strict:']);
    await page.keyboard.press('Escape');

    // File upload: the native input covers the zone, the list mirrors input.files
    const rows = id => page.locator(`.bpu-file-upload:has(#${id}) .bpu-file-item`).evaluateAll(list => list.map(item =>
      [item.querySelector('.bpu-file-name').textContent, item.querySelector('.bpu-file-size').textContent, item.querySelector('button').textContent.trim()].join('|')));
    const count = id => page.locator(`#${id}`).evaluate(el => el.files.length);
    const [zone, native] = await Promise.all([page.locator('.bpu-file-drop:has(#stems)').boundingBox(), page.locator('#stems').boundingBox()]);
    assert(Math.abs(zone.width - native.width) < 3 && Math.abs(zone.height - native.height) < 3, 'the input covers the drop zone');
    assert(await page.locator('.bpu-file-upload:has(#stems) .bpu-file-prompt').isVisible());
    // Keep interception active across both gestures. Tearing down and
    // re-enabling Chromium's chooser between click and Enter can lose Enter.
    const choosers = [];
    const record = chooser => choosers.push(chooser);
    page.on('filechooser', record);
    for (const act of [() => page.locator('.bpu-file-drop:has(#stems) .bpu-file-prompt').click({ force: true }), () => page.keyboard.press('Enter')]) {
      await page.locator('#stems').focus();
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), act()]);
      assert(chooser.isMultiple());
    }
    page.off('filechooser', record);
    assert.equal(choosers.length, 2);
    await page.setInputFiles('#stems', [wav('drums.wav'), wav('bass-take-2.wav'), wav('keys.wav')]);
    assert.equal(await page.getAttribute('.bpu-file-upload:has(#stems) .bpu-file-name', 'title'), 'drums.wav');
    assert.deepEqual(await rows('stems'), ['drums.wav|6.2 KB|Remove drums.wav', 'bass-take-2.wav|10.3 KB|Remove bass-take-2.wav', 'keys.wav|5.5 KB|Remove keys.wav']);
    assert.deepEqual(await seen(), ['change:stems[]:3']);
    await axe('files selected');
    await page.setViewportSize({ width: 320, height: 900 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'file rows overflow at 320');
    await page.setViewportSize({ width: 720, height: 900 });

    // Remove one by keyboard: the selection shrinks and focus lands on the next row, then on the input
    await page.locator('.bpu-file-upload:has(#stems) .bpu-file-item button').first().focus();
    await page.keyboard.press('Enter');
    assert.deepEqual((await rows('stems')).map(row => row.split('|')[0]), ['bass-take-2.wav', 'keys.wav']);
    assert.equal(await page.evaluate(() => document.activeElement.title), 'Remove bass-take-2.wav');
    assert.deepEqual((await data('#kit')).filter(pair => pair.startsWith('stems')), ['stems[]=bass-take-2.wav', 'stems[]=keys.wav']);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    assert.deepEqual(await rows('stems'), []);
    assert.equal(await count('stems'), 0);
    assert.equal(await focused(), 'stems');
    assert.deepEqual(await seen(), ['change:stems[]:2', 'change:stems[]:1', 'change:stems[]:0']);

    // Drop: highlight while dragging, one file for a single input, all of them for a multiple one
    const drag = (id, type, names) => page.locator(`.bpu-file-drop:has(#${id})`).evaluate((zone, [type, names]) => {
      const transfer = new DataTransfer();
      names.forEach(name => transfer.items.add(new File(['x'.repeat(2048)], name, { type: 'image/png' })));
      const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer });
      zone.querySelector('input').dispatchEvent(event);
      return event.defaultPrevented;
    }, [type, names]);
    assert(await drag('cover', 'dragover', ['a.png', 'b.png']), 'the zone accepts the drag');
    assert.equal(await page.locator('.bpu-file-drop:has(#cover)[data-bpu-drag]').count(), 1);
    await drag('cover', 'drop', ['a.png', 'b.png']);
    assert.equal(await page.locator('.bpu-file-drop[data-bpu-drag]').count(), 0);
    assert.deepEqual(await rows('cover'), ['a.png|2.0 KB|Remove a.png']);
    await drag('stems', 'drop', ['a.png', 'b.png']);
    assert.equal(await count('stems'), 2);
    assert.deepEqual(await seen(), ['change:cover:1', 'change:stems[]:2']);
    await drag('locked', 'dragover', ['a.png']);
    await drag('locked', 'drop', ['a.png']);
    assert.equal(await page.locator('.bpu-file-drop:has(#locked)[data-bpu-drag]').count(), 0);
    assert.equal(await count('locked'), 0, 'a disabled field takes no files');

    // Turbo: snapshots drop the script-built rows, restoration repaints them from the live input
    await page.evaluate(() => {
      // A repaint already queued by a morph must not race the cache snapshot.
      document.dispatchEvent(new Event('turbo:morph'));
      document.dispatchEvent(new Event('turbo:before-cache'));
    });
    await frame();
    assert.equal(await page.locator('.bpu-file-list .bpu-file-item').count(), 0);
    assert.equal(await page.locator('.bpu-file-kept .bpu-file-item').count(), 2);
    assert.equal(await page.locator('[data-bpu-upload][data-bpu-ready]').count(), 0);
    await page.evaluate(() => document.dispatchEvent(new Event('turbo:load')));
    await frame();
    assert.equal((await rows('stems')).length, 2);
    // A morph that only strips script-owned attributes and rows is repaired without any Turbo event
    await page.evaluate(() => {
      document.querySelector('.bpu-file-upload:has(#stems)').removeAttribute('data-bpu-ready');
      document.querySelector('.bpu-file-upload:has(#stems) .bpu-file-list').replaceChildren();
      document.querySelector('#crew').removeAttribute('data-bpu-ready');
    });
    await frame();
    assert.equal((await rows('stems')).length, 2);
    assert.equal(await page.locator('#crew[data-bpu-ready]').count(), 1);

    // Reset restores the server-rendered selection everywhere
    await page.evaluate(() => document.querySelector('#kit').reset());
    await page.waitForFunction(() => !document.querySelector('.bpu-file-list .bpu-file-item'));
    assert.equal(await value(), 'Maya Okafor, June Park');
    assert.equal(await page.textContent('#stores .bpu-multi-select-foot > span'), '1 selected');
    assert.deepEqual(await shown('stores'), ['stream', 'download', 'vinyl']);
    await seen();

    // Error summary: every link lands in a control that can take focus, by pointer and by keyboard
    const follow = async (text, key) => {
      const link = page.locator('#problems a', { hasText: text });
      if (key) { await link.focus(); await page.keyboard.press('Enter'); } else await link.click();
      return focused();
    };
    assert.equal(await follow('Enter a title'), 'title');
    assert.equal(await follow('Pick a format', true), 'flac', 'a radio group focuses its checked option');
    assert.equal(await follow('Add people'), 'crew-trigger');
    assert.equal(await follow('Attach stems', true), 'stems');
    assert.equal(await follow('Check the window'), 'from', 'a fieldset focuses its first control');
    assert.equal(await follow('Accept the terms'), 'terms');
    assert.equal(await page.evaluate(() => location.hash), '', 'handled links do not push a fragment');
    await page.locator('#terms').evaluate(el => el.closest('label').scrollIntoView());
    await follow('Enter a title');
    assert(await page.locator('#title').evaluate(el => { const box = el.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; }), 'the field is scrolled into view');
    await follow('Removed field'); // no such field: the browser handles it, nothing throws
    assert.equal(await page.evaluate(() => location.hash), '#missing');
    await page.locator('#problems').focus();
    assert.equal(await focused(), 'problems', 'the summary can take focus without being a tab stop');
    assert.equal(await page.locator('#problems').evaluate(el => el.tabIndex), -1);

    // Content inserted later (Turbo streams, frames, morphs) is picked up without registration
    await page.evaluate(() => {
      const source = document.querySelector('#need').cloneNode(true);
      source.removeAttribute('data-bpu-ready');
      source.id = 'late';
      source.querySelectorAll('[id]').forEach(el => { el.id = el.id.replace('need', 'late'); });
      source.querySelector('button[popovertarget]').setAttribute('popovertarget', 'late-panel');
      source.querySelector('input[type=checkbox]').checked = false;
      document.querySelector('main').append(source);
    });
    await frame();
    assert.equal(await page.locator('#late[data-bpu-ready]').count(), 1);
    assert.equal(await page.locator('#late input:invalid').count(), 1);

    // Resetting an earlier inline filter moves the next trigger. Its
    // fixed-position popover must follow it rather than cover the trigger.
    await page.evaluate(() => {
      const form = document.createElement('form');
      form.append(document.querySelector('#stores'), document.querySelector('#crew'));
      document.querySelector('main').replaceChildren(form);
    });
    await page.fill('#stores input[type=search]', 'vinyl');
    await trigger.click();
    await crewSearch.waitFor();
    await page.evaluate(() => document.querySelector('#stores').form.reset());
    await frame();
    const [anchor, list] = await Promise.all([trigger.boundingBox(), page.locator('#crew-panel').boundingBox()]);
    assert(Math.abs(list.y - anchor.y - anchor.height - 6) < 1, 'panel follows after an inline filter resets');
    assert.deepEqual(errors, []);
    console.log('fields browser checks passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
