// Localized strings of the forms and fields modules, per root, with German beside English.
// Run: node test/modules/i18n_forms.cjs   (screenshots land in build/i18n_forms/)
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const markup = execFileSync('bundle', ['exec', 'ruby', '-e', `
  require "i18n"
  require_relative "lib/bauplan_ui"
  I18n.available_locales = %i[en de]
  I18n.backend.store_translations(:de, bauplan_ui: {
    input_group: {show: "%{label} anzeigen"}, slider: {value_text: "%{unit}: %{value}"},
    combobox: {show_options: "Auswahlmöglichkeiten für %{label} anzeigen", no_matches: "Keine passenden Einträge gefunden"},
    multi_select: {placeholder: "Auswählen …", no_matches: "Keine passenden Einträge gefunden", search: "Suchen",
                   search_label: "%{label} durchsuchen", clear: "Auswahl aufheben", clear_label: "%{label}: Auswahl aufheben",
                   selected: {one: "%{count} ausgewählt", other: "Ausgewählt: %{count}"},
                   required: "Bitte mindestens eine Option wählen.", list_separator: "; "},
    file_upload: {prompt_many: "Dateien auswählen oder in diesem Bereich ablegen", current_files: "Vorhandene Dateien für %{label}",
                  keep: "Behalten", keep_file: "%{name} behalten", selected_for: "Ausgewählt für %{label}",
                  remove: "Entfernen", remove_file: "%{name} entfernen", uploading: "%{name} wird hochgeladen",
                  failed: "Hochladen fehlgeschlagen. Zum Wiederholen erneut absenden.", size_b: "%{size} Byte", size_kb: "%{size} kB"}
  })
  options = [{value: "a", label: "Atrium"}, {value: "b", label: "Brick gallery"}, {value: "c", label: "Courtyard"}]
  def draw(node, scope) = BauplanUI.render(node, scope: scope)
  I18n.with_locale(:de) do
    puts "<form id='german' lang='de'>"
    puts draw({ui: :multi_select, id: "rooms", label: "Räume", name: "rooms[]", values: ["a"], options: options}, "a")
    puts draw({ui: :multi_select, id: "need", label: "Pflichtauswahl", name: "need[]", required: true, variant: "inline", options: options}, "b")
    puts draw({ui: :combobox, id: "who", label: "Büro", name: "who", options: options}, "c")
    puts draw({ui: :input_group, id: "secret", label: "Schlüssel", type: "password", value: "x", reveal: true}, "d")
    puts draw({ui: :slider, id: "height", label: "Raumhöhe", value: 40, unit: "cm"}, "e")
    puts draw({ui: :file_upload, id: "plans", label: "Pläne", name: "plans[]", multiple: true,
               files: [{value: "x", label: "Grundriss-Erdgeschoss-überarbeitet.pdf", detail: "2 MB"}]}, "f")
    puts "</form>"
  end
  puts "<form id='english' lang='en'>"
  puts draw({ui: :multi_select, id: "en-rooms", label: "Rooms", name: "en[]", values: ["a"], options: options}, "g")
  puts draw({ui: :slider, id: "en-height", label: "Height", value: 40, unit: "cm"}, "h")
  puts draw({ui: :file_upload, id: "en-plan", label: "Plan", name: "plan"}, "i")
  puts "</form>"
`], { cwd: root, encoding: 'utf8' });

const css = ['assets/bauplan-ui.css', 'assets/patterns.css', 'assets/modules/forms.css', 'assets/modules/fields.css', 'assets/modules/touch.css'].map(read).join('\n');
const scripts = ['assets/bauplan-ui.js', 'assets/modules/fields.js', 'assets/modules/forms.js'].map(read);
const file = (name, bytes) => ({ name, mimeType: 'application/pdf', buffer: Buffer.alloc(bytes, 1) });

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  const shots = path.join(root, 'build/i18n_forms');
  fs.mkdirSync(shots, { recursive: true });
  try {
    for (const view of [{ name: 'desktop-light', width: 900, height: 900, theme: 'light' }, { name: 'mobile-dark', width: 360, height: 780, theme: 'dark', touch: true }]) {
      const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: view.width, height: view.height }, hasTouch: !!view.touch, isMobile: !!view.touch });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.setDefaultTimeout(3000);
      await page.setContent(`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>i18n forms</title><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>${css} body { margin:0 } .bpu { background:var(--paper); padding:16px; display:grid; gap:18px } .bpu form { display:grid; gap:18px; min-width:0 }</style></head>
        <body><main class="bpu" data-theme="${view.theme}">${markup}</main></body></html>`);
      for (const content of scripts) await page.addScriptTag({ content });
      await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
      const frame = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      await frame();
      const foot = id => page.textContent(`#${id} .bpu-multi-select-foot > span`);
      const badge = id => page.textContent(`#${id}-count`);

      // Counts, word order and list separator follow each control's own locale.
      assert.equal(await foot('rooms'), '1 ausgewählt');
      assert.equal(await badge('rooms'), '1 ausgewählt');
      assert.equal(await foot('en-rooms'), '1 selected');
      await page.locator('#rooms-trigger').click();
      await page.locator('#rooms-panel input[value=b]').locator('xpath=..').click();
      assert.equal(await foot('rooms'), 'Ausgewählt: 2');
      assert.equal(await badge('rooms'), '2 (Ausgewählt: 2)');
      assert.equal(await page.locator('#rooms-count [data-bpu-selected]').innerText(), '2');
      assert.equal(await page.textContent('#rooms-value'), 'Atrium; Brick gallery');
      assert.equal(await page.getByRole('button', { name: /Räume.*Atrium; Brick gallery.*2 \(Ausgewählt: 2\)/ }).count(), 1);
      assert.equal(await page.getByRole('button', { name: /Räume: Auswahl aufheben/ }).count(), 1);
      await page.screenshot({ path: path.join(shots, `${view.name}-multi-open.png`) });
      await page.locator('#rooms-panel input[type=search]').fill('zzz');
      assert(await page.getByText('Keine passenden Einträge gefunden').first().isVisible());
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await page.locator('#en-rooms-trigger').click();
      await page.locator('#en-rooms-panel input[value=c]').locator('xpath=..').click();
      assert.equal(await foot('en-rooms'), '2 selected');
      assert.equal(await page.textContent('#en-rooms-value'), 'Atrium, Courtyard');
      await page.keyboard.press('Escape');

      assert.equal(await page.locator('#need input[type=checkbox]').first().evaluate(el => el.validationMessage), 'Bitte mindestens eine Option wählen.');

      for (const [id, text] of [['height', 'cm: 41'], ['en-height', '41 cm']]) {
        await page.locator(`#${id}`).focus();
        await page.keyboard.press('ArrowRight');
        assert.equal(await page.getAttribute(`#${id}`, 'aria-valuetext'), text);
      }

      assert.equal(await page.getByRole('button', { name: 'Schlüssel anzeigen' }).count(), 1);
      assert.equal(await page.getByRole('checkbox', { name: /Grundriss.*überarbeitet\.pdf Behalten/ }).count(), 1);

      // Rows built by the script: names, progress label and a locale decimal mark.
      await page.setInputFiles('#plans', [file('Schnitt.pdf', 6300), file('Notiz.pdf', 12)]);
      await frame();
      const rows = id => page.locator(`.bpu-file-upload:has(#${id}) .bpu-file-list .bpu-file-item`).evaluateAll(list => list.map(item =>
        [item.querySelector('.bpu-file-size').textContent, item.querySelector('button').title, item.querySelector('button .bpu-sr').textContent,
          item.querySelector('progress').getAttribute('aria-label')].join('|')));
      assert.deepEqual(await rows('plans'), ['6,2 kB|Schnitt.pdf entfernen|Schnitt.pdf entfernen|Schnitt.pdf wird hochgeladen',
        '12 Byte|Notiz.pdf entfernen|Notiz.pdf entfernen|Notiz.pdf wird hochgeladen']);
      await page.setInputFiles('#en-plan', file('plan.pdf', 6300));
      await frame();
      assert.deepEqual(await rows('en-plan'), ['6.2 KB|Remove plan.pdf|Remove plan.pdf|Uploading plan.pdf']);
      await page.locator('.bpu-file-upload:has(#plans) .bpu-file-error').evaluateAll(list => { list[0].hidden = false; });

      await page.locator('#who').click();
      await page.locator('#who').fill('zzz');
      assert(await page.locator('#who').locator('xpath=ancestor::*[@data-bpu-combobox]').locator('.bpu-combobox-empty').isVisible());
      await page.screenshot({ path: path.join(shots, `${view.name}-combo-empty.png`) });
      await page.keyboard.press('Escape');

      await page.locator('#height').focus();
      await page.screenshot({ path: path.join(shots, `${view.name}-full.png`), fullPage: true });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${view.name}: no horizontal overflow`);
      const violations = await page.evaluate(async () => (await axe.run('main')).violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`));
      assert.deepEqual(violations, [], view.name);
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('i18n forms: ok');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
