// Browser checks for the forms module: axe in both themes, narrow widths, keyboard and state.
// Run: NODE_PATH=/tmp/bauplan-ui-deps/node_modules node test/modules/forms.cjs
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const markup = execFileSync('bundle', ['exec', 'ruby', '-e', `
  require_relative "lib/bauplan_ui"
  catalog = JSON.parse(File.read("catalog/forms.json"))
  catalog.each do |name, entry|
    nodes = [entry.fetch("example"), *entry.fetch("variants").values]
    nodes.each_with_index { |node, i| puts "<div data-demo='#{name}-#{i}'>" + BauplanUI.render(node, scope: "#{name}-#{i}") + "</div>" }
  end
  people = [{value: "maya", label: "Maya Okafor", hint: "Mixing", group: "Studio"}, {value: "leo", label: "Léo Brandt", group: "Studio"},
            {value: "june", label: "June Park", disabled: true}, {value: "felix", label: "Felix Amara"}]
  puts "<form id='kit'>"
  puts BauplanUI.render(ui: :combobox, id: "who", label: "Engineer", name: "engineer", value: "maya", options: people, scope: "kit-a")
  puts BauplanUI.render(ui: :input_otp, id: "code", label: "Code", name: "code", group: 3, autosubmit: true, scope: "kit-b")
  puts BauplanUI.render(ui: :input_otp, id: "pair", label: "Pairing", name: "pair", length: 4, mode: "alphanumeric", scope: "kit-c")
  puts BauplanUI.render(ui: :slider, id: "gain", label: "Gain", name: "gain", min: -60, max: 6, step: 0.5, value: -8.5, unit: "dB", scope: "kit-d")
  puts BauplanUI.render(ui: :textarea, id: "notes", label: "Notes", name: "notes", value: "Tape", maxlength: 20, count: true, scope: "kit-e")
  puts BauplanUI.render(ui: :input_group, id: "secret", label: "API key", name: "secret", type: "password", value: "hunter2", reveal: true, scope: "kit-f")
  puts BauplanUI.render(ui: :toggle, id: "solo", label: "Solo", name: "solo", scope: "kit-g")
  puts BauplanUI.render(ui: :toggle_group, id: "stems", label: "Stems", name: "stems[]", type: "multiple", values: ["drums"], scope: "kit-h",
    options: [{value: "drums", label: "Drums"}, {value: "bass", label: "Bass", disabled: true},
              {value: "keys", label: "Keys"}, {value: "guitar", label: "Guitar"}])
  puts BauplanUI.render(ui: :toggle_group, id: "view", label: "View", name: "view", value: "grid", scope: "kit-i",
    options: [{value: "grid", label: "Grid"}, {value: "list", label: "List"}])
  puts BauplanUI.render(ui: :radio_group, id: "format", label: "Format", name: "format", value: "wav", scope: "kit-j",
    options: [{value: "wav", label: "WAV"}, {value: "flac", label: "FLAC"}])
  puts "</form>"
`], { cwd: root, encoding: 'utf8' });

const css = ['assets/bauplan-ui.css', 'assets/patterns.css', 'assets/modules/forms.css'].map(read).join('\n');
const js = read('assets/modules/forms.js');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 720, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(3000);
    await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Forms</title>
      <style>${css} body { margin:0 } .bpu { background:var(--paper); padding:16px; display:grid; gap:18px }</style></head>
      <body><main class="bpu" id="preview">${markup}</main></body></html>`);
    await page.addScriptTag({ content: js });
    await page.addScriptTag({ content: js }); // a second evaluation must not double any listener
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    await page.evaluate(() => {
      window.seen = [];
      for (const type of ['change', 'bauplan-ui:otp-complete', 'bpu:otp-complete', 'submit']) {
        document.addEventListener(type, event => {
          if (type === 'submit') event.preventDefault();
          window.seen.push(`${type}:${event.target.name || event.target.id}:${event.detail?.value ?? event.target.value ?? ''}`);
        });
      }
    });
    const seen = () => page.evaluate(() => window.seen.splice(0));
    const frame = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    await frame();

    // Accessibility and layout, both themes
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => document.querySelector('main').toggleAttribute('data-theme', false) ||
        (theme === 'dark' && document.querySelector('main').setAttribute('data-theme', 'dark')), theme);
      const violations = await page.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }))
        .violations.map(v => [v.id, v.nodes.slice(0, 3).map(n => n.target[0]), v.nodes[0].failureSummary]));
      assert.deepEqual(violations, [], `${theme}: ${JSON.stringify(violations, null, 1)}`);
    }
    for (const width of [320, 375, 768, 1250]) {
      await page.setViewportSize({ width, height: 900 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflows at ${width}`);
    }
    await page.setViewportSize({ width: 720, height: 900 });

    // Slider: native keys, live value, fill and value text
    const gain = page.locator('#gain');
    assert.equal(await gain.evaluate(el => el.style.getPropertyValue('--bpu-ratio')), String((-8.5 + 60) / 66));
    await gain.focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await gain.inputValue(), '-8');
    assert.equal(await page.textContent('output[for=gain] [data-bpu-value]'), '-8');
    assert.equal(await gain.getAttribute('aria-valuetext'), '-8 dB');
    await page.keyboard.press('End');
    assert.equal(await gain.evaluate(el => el.style.getPropertyValue('--bpu-ratio')), '1');
    assert.deepEqual(await seen(), ['change:gain:-8', 'change:gain:6']);

    // Character count
    await page.fill('#notes', 'Recorded to tape');
    assert.equal(await page.textContent('[data-bpu-count]:near(#notes)'), '16/20');
    await seen();

    // Password reveal
    const reveal = page.locator('[data-bpu-reveal]').last();
    await page.locator('#secret').focus();
    await page.keyboard.press('Tab');
    assert(await reveal.evaluate(el => el === document.activeElement));
    await page.keyboard.press('Enter');
    assert.equal(await page.getAttribute('#secret', 'type'), 'text');
    assert.equal(await reveal.getAttribute('aria-pressed'), 'true');
    // A mutation can queue a refresh just before Turbo takes its snapshot.
    // Force that frame to run before checking the markup a clone would see.
    await page.evaluate(() => {
      document.querySelector('#preview').append(document.createComment('pending refresh'));
      document.dispatchEvent(new Event('turbo:before-cache'));
    });
    await frame();
    assert.equal(await page.getAttribute('#secret', 'type'), 'password');
    assert.equal(await reveal.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('.bpu-otp[data-bpu-ready]').count(), 0, 'snapshots keep the plain input');
    await page.evaluate(() => document.dispatchEvent(new Event('turbo:load'))); // restoration visit
    await frame();

    // One-time code: slots, filtering, completion, autosubmit
    const slots = id => page.locator(`.bpu-otp:has(#${id}) .bpu-otp-slot`).allTextContents();
    assert(await page.locator('.bpu-otp:has(#code)').evaluate(el => el.hasAttribute('data-bpu-ready')));
    await page.locator('#code').focus();
    assert.equal(await page.locator('.bpu-otp:has(#code) .bpu-otp-slot[data-active]').count(), 1);
    await page.keyboard.type('12x3');
    assert.equal(await page.inputValue('#code'), '123');
    assert.deepEqual(await slots('code'), ['1', '2', '3', '', '', '']);
    await page.keyboard.press('Backspace');
    await page.keyboard.type('3456');
    assert.deepEqual(await slots('code'), ['1', '2', '3', '4', '5', '6']);
    assert.deepEqual((await seen()).filter(e => !e.startsWith('change')), ['bauplan-ui:otp-complete:code:123456', 'bpu:otp-complete:code:123456', 'submit:kit:']);
    await page.locator('#pair').focus();
    await page.keyboard.type('k7-q');
    assert.equal(await page.inputValue('#pair'), 'K7Q');
    await page.locator('#pair').evaluate(el => el.blur());
    await frame();
    assert.equal(await page.locator('.bpu-otp:has(#pair) .bpu-otp-slot[data-active]').count(), 0);
    await seen();

    // Toggle and groups: native state, keyboard
    await page.locator('#solo').check();
    assert(await page.isChecked('#solo'));
    assert.deepEqual(await seen(), ['change:solo:1']);
    await page.locator('#stems input[value=drums]').focus();
    await page.keyboard.press('ArrowRight'); // skips the disabled option
    assert.equal(await page.evaluate(() => document.activeElement.value), 'keys');
    await page.keyboard.press('Space');
    await page.keyboard.press('End');
    assert.equal(await page.evaluate(() => document.activeElement.value), 'guitar');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.value), 'drums');
    await page.locator('#stems').evaluate(el => { el.dir = 'rtl'; });
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.value), 'guitar');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.activeElement.value), 'drums');
    await page.locator('#view input[value=grid]').focus();
    await page.keyboard.press('ArrowRight');
    assert(await page.isChecked('#view input[value=list]'));
    await page.locator('#format input[value=wav]').focus();
    await page.keyboard.press('ArrowDown');
    assert(await page.isChecked('#format input[value=flac]'));
    const data = await page.evaluate(() => [...new FormData(document.querySelector('#kit')).entries()].map(pair => pair.join('=')));
    for (const pair of ['solo=0', 'solo=1', 'stems[]=drums', 'stems[]=keys', 'view=list', 'format=flac', 'engineer=maya', 'gain=6', 'code=123456']) {
      assert(data.includes(pair), `missing ${pair} in ${data}`);
    }
    await seen();

    // Combobox: keyboard, filtering, restricted selection
    const who = page.locator('#who');
    const visible = () => page.locator('#who-list [role=option]:not([hidden])').evaluateAll(list => list.map(o => o.dataset.value));
    const active = () => page.evaluate(() => document.getElementById(document.querySelector('#who').getAttribute('aria-activedescendant'))?.dataset.value ?? null);
    const hidden = () => page.inputValue('input[name=engineer]');
    assert.equal(await who.inputValue(), 'Maya Okafor');
    await who.focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await who.getAttribute('aria-expanded'), 'true');
    assert(await page.locator('.bpu-combobox-pop:popover-open').count());
    assert.equal(await active(), 'maya');
    const [box, pop] = await Promise.all([page.locator('.bpu-combobox:has(#who)').boundingBox(), page.locator('.bpu-combobox-pop:popover-open').boundingBox()]);
    assert(Math.abs(box.x - pop.x) < 1 && Math.abs(box.width - pop.width) < 1 && pop.y >= box.y + box.height, 'list sits under its input');
    await page.keyboard.press('ArrowDown');
    assert.equal(await active(), 'leo');
    await page.keyboard.press('ArrowDown'); // skips disabled June
    assert.equal(await active(), 'felix');
    await page.keyboard.press('ArrowDown');
    assert.equal(await active(), 'maya');
    await page.keyboard.press('End');
    assert.equal(await active(), 'felix');
    await page.keyboard.press('Escape');
    assert.equal(await who.getAttribute('aria-expanded'), 'false');
    assert.equal(await who.inputValue(), 'Maya Okafor');
    assert.equal(await hidden(), 'maya');

    await who.fill('leo'); // matches the accented label
    assert.deepEqual(await visible(), ['leo']);
    assert.equal(await active(), 'leo');
    await page.keyboard.press('Enter');
    assert.equal(await hidden(), 'leo');
    assert.equal(await who.inputValue(), 'Léo Brandt');
    assert.equal(await page.getAttribute('#who-list [data-value=leo]', 'aria-selected'), 'true');
    assert.equal(await page.getAttribute('#who-list [data-value=maya]', 'aria-selected'), 'false');
    assert.deepEqual(await seen(), ['change:engineer:leo']);

    await who.fill('zzz');
    assert.deepEqual(await visible(), []);
    assert(await page.locator('.bpu-combobox:has(#who) .bpu-combobox-empty').isVisible());
    await page.keyboard.press('Enter'); // nothing to choose
    await page.locator('#notes').focus();
    assert.equal(await who.inputValue(), 'Léo Brandt', 'unfinished text falls back to the choice');
    assert.equal(await hidden(), 'leo');

    await who.fill('mix'); // matches a hint
    assert.deepEqual(await visible(), ['maya']);
    await page.locator('#who-list [data-value=maya]').click();
    assert.equal(await hidden(), 'maya');
    assert(await who.evaluate(el => el === document.activeElement), 'focus stays in the input');
    await page.locator('.bpu-combobox:has(#who) .bpu-combobox-toggle').click();
    assert.deepEqual(await visible(), ['maya', 'leo', 'june', 'felix']);
    await page.locator('#who-list [data-value=june]').click({ force: true }); // disabled: ignored
    assert.equal(await hidden(), 'maya');
    await page.evaluate(() => document.dispatchEvent(new Event('turbo:before-cache')));
    assert.equal(await who.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('.bpu-combobox-pop:popover-open').count(), 0);
    await page.evaluate(() => document.dispatchEvent(new Event('turbo:load')));
    await frame();

    await who.fill('');
    await page.locator('#notes').focus();
    assert.equal(await hidden(), '', 'clearing the text clears the value');
    assert.deepEqual(await seen(), ['change:engineer:maya', 'change:engineer:']);
    await page.evaluate(() => document.querySelector('#kit').reset());
    await page.waitForFunction(() => document.querySelector('input[name=engineer]').value === 'maya');
    assert.equal(await who.inputValue(), 'Maya Okafor');
    await frame();
    assert.equal(await page.textContent('output[for=gain] [data-bpu-value]'), '-8.5');
    assert.deepEqual(await slots('code'), ['', '', '', '', '', '']);

    // Content inserted later (Turbo streams, frames, morphs) is picked up without registration
    await page.evaluate(() => {
      const source = document.querySelector('.bpu-slider:has(#gain)').cloneNode(true);
      source.querySelector('input').removeAttribute('style');
      source.querySelector('input').id = 'late';
      document.querySelector('main').append(source);
    });
    await frame();
    assert.notEqual(await page.locator('#late').evaluate(el => el.style.getPropertyValue('--bpu-ratio')), '');

    assert.deepEqual(errors, []);
    console.log('forms browser checks passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
