// Browser checks for saved files and Active Storage direct uploads, against Rails' own activestorage.js and Turbo.
// Run: node test/modules/uploads.cjs. Screenshots land in build/visual/uploads-*.png.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const ruby = code => execFileSync('bundle', ['exec', 'ruby', '-e', code], { cwd: root, encoding: 'utf8' });

const long = 'blue-meridian-final-master-approved-by-everyone-24bit-96khz-take-17.wav';
const [form, retry] = JSON.parse(ruby(`
  require_relative "lib/bauplan_ui"
  url = {"direct-upload-url" => "/direct"}
  render = ->(node) { BauplanUI.render(node, scope: node[:id]) }
  cover = {ui: :file_upload, id: "cover", label: "Cover", name: "r[cover]", required: true, data: url, files: [{value: "saved-cover", label: "cover.png", detail: "42 KB"}]}
  stems = {ui: :file_upload, id: "stems", label: "Stems", name: "r[stems][]", multiple: true, data: url, description: "WAV or FLAC",
    files: [{value: "s1", label: "drums.wav", detail: "6 MB"}, {value: "s2", label: "${long}", detail: "88 MB"}]}
  notes = {ui: :input, id: "notes", type: "file", label: "Notes", name: "r[notes][]", multiple: true, data: url}
  save = {ui: :button, id: "save", label: "Save", type: "submit", variant: "primary"}
  failed = stems.merge(files: stems[:files] + [{value: "signed-1", label: "a.wav", detail: "1 KB"}])
  puts JSON.generate([[cover, stems, notes, save].map(&render).join, render.(failed)])
`));
const css = ['assets/bauplan-ui.css', 'assets/patterns.css', 'assets/modules/forms.css', 'assets/modules/fields.css'].map(read).join('\n');
const storage = ruby('puts File.join(Gem.loaded_specs.fetch("activestorage").full_gem_path, "app/assets/javascripts/activestorage.js")').trim();
const file = name => ({ name, mimeType: 'audio/wav', buffer: Buffer.alloc(1024, name) });

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 720, height: 900 } });
    page.setDefaultTimeout(4000);
    const errors = [], created = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => { errors.push(`dialog: ${dialog.message()}`); dialog.dismiss(); });
    let reject = null, hold = null;
    await page.route('https://uploads.test/**', async route => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/direct') {
        const { blob } = route.request().postDataJSON();
        if (blob.filename === reject) return route.fulfill({ status: 422, json: {} });
        created.push(blob.filename);
        return route.fulfill({ json: { ...blob, signed_id: `signed-${created.length}`, direct_upload: { url: '/store', headers: {} } } });
      }
      if (pathname === '/store') { await hold; return route.fulfill({ status: 204 }); }
      return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Uploads</title><link rel="icon" href="data:,">
        <style>${css} body { margin:0 } .bpu { background:var(--paper); padding:16px } form { display:grid; gap:18px }</style></head>
        <body><main class="bpu"><form id="form">${form}</form></main></body></html>` });
    });
    const load = async () => {
      await page.goto('https://uploads.test/');
      await page.addScriptTag({ path: storage });
      await page.addScriptTag({ path: require.resolve('@hotwired/turbo/dist/turbo.es2017-umd.js') });
      await page.addScriptTag({ content: read('assets/modules/fields.js') });
      await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
      await page.evaluate(() => {
        window.sent = [];
        document.addEventListener('submit', event => {
          if (event.defaultPrevented) return;
          event.preventDefault();
          window.sent.push([...new FormData(event.target)].filter(([, value]) => !(value instanceof File) || value.name).map(([key, value]) => `${key}=${value.name ?? value}`));
        });
      });
    };
    const kept = name => page.getByRole('checkbox', { name: `Keep ${name}`, exact: true });
    const sent = () => page.evaluate(() => window.sent.splice(0));
    const values = async key => (await page.evaluate(() => [...new FormData(document.querySelector('#form'))].map(([k, v]) => [k, v.name ?? v]))).filter(([k]) => k === key).map(([, v]) => v);
    const required = () => page.locator('#cover').evaluate(el => el.required);
    const axe = async label => {
      const bad = await page.evaluate(async () => (await axe.run('main', { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`));
      assert.deepEqual(bad, [], label);
    };
    const shot = async name => {
      fs.mkdirSync(path.join(root, 'build/visual'), { recursive: true });
      const theme = value => page.evaluate(value => document.querySelector('main').setAttribute('data-theme', value), value);
      for (const [scheme, width] of [['light', 720], ['dark', 320]]) {
        await theme(scheme);
        await page.setViewportSize({ width, height: 900 });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} overflows at ${width}`);
        await axe(`${name} ${scheme}`);
        await page.screenshot({ path: path.join(root, `build/visual/uploads-${name}-${scheme}.png`), fullPage: true });
      }
      await theme('light');
      await page.setViewportSize({ width: 720, height: 900 });
    };

    // Saved files: keeping, removing and required work on native checkboxes
    await load();
    assert.deepEqual(await values('r[stems][]'), ['', 's1', 's2', '']);
    assert.equal(await required(), false);
    await kept('cover.png').focus();
    await page.keyboard.press('Space');
    assert.equal(await required(), true, 'removing the only file asks for another');
    await kept('drums.wav').uncheck({ force: true });
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await shot('removed');
    await kept('cover.png').check({ force: true });
    assert.equal(await required(), false);

    // A new single file stands in for the saved one until it is taken back
    await page.setInputFiles('#cover', file('new.png'));
    assert.equal(await kept('cover.png').isVisible(), false);
    assert.deepEqual(await values('r[cover]'), ['', 'saved-cover', 'new.png'], 'the new file comes last');
    await page.getByRole('button', { name: 'Remove new.png' }).click();
    assert(await kept('cover.png').isVisible());

    // Progress while storing, and no edits to the selection meanwhile
    let release;
    hold = new Promise(done => { release = done; });
    await page.setInputFiles('#stems', [file('a.wav'), file(`b-${long}`)]);
    await page.setInputFiles('#notes', [file('n1.txt'), file('n2.txt')]);
    reject = 'n2.txt';
    await page.locator('#save').click();
    const bar = page.getByRole('progressbar', { name: 'Uploading a.wav' });
    await bar.waitFor();
    await page.locator('#stems').evaluate(el => ActiveStorage.dispatchEvent(el, 'direct-upload:progress', { detail: { file: el.files[0], progress: 60 } }));
    assert.equal(await bar.evaluate(el => el.value), 60);
    const [track, row] = await Promise.all([bar.boundingBox(), page.locator('.bpu-file-list .bpu-file-item').first().boundingBox()]);
    assert(track.x - row.x >= 8 && row.x + row.width - track.x - track.width >= 8, 'the bar stays inside its row');
    assert.notEqual(await bar.evaluate(el => getComputedStyle(el, '::-webkit-progress-value').backgroundColor), 'rgba(0, 0, 0, 0)');
    await page.getByRole('button', { name: 'Remove a.wav' }).click();
    assert.equal(await page.locator('.bpu-file-list .bpu-file-item').count(), 2, 'rows are fixed while uploading');
    await shot('progress');
    release();

    // A failure anywhere clears every signed ID, so the retry sends each file once
    await page.waitForFunction(() => !document.querySelector('#form').hasAttribute('data-direct-uploads-processing'));
    assert.deepEqual(await sent(), []);
    assert.equal(await page.locator('.bpu-file-drop input[type=hidden], .bpu-input input[type=hidden]').count(), 0);
    assert.equal(await page.locator('progress:visible').count(), 0);
    errors.splice(0, errors.length, ...errors.filter(e => !e.startsWith('dialog:'))); // the plain input keeps Rails' alert
    reject = `b-${long}`;
    await page.locator('#save').click();
    await page.locator('.bpu-file-error:visible', { hasText: 'Upload failed. Submit again to retry.' }).waitFor();
    await page.waitForFunction(() => !document.querySelector('#stems').disabled);
    await shot('error');
    reject = null;
    created.length = 0;
    await page.locator('#save').click();
    await page.waitForFunction(() => window.sent.length);
    assert.deepEqual(created, ['a.wav', `b-${long}`, 'n1.txt', 'n2.txt']);
    assert.deepEqual(await sent(), [['r[cover]=', 'r[cover]=saved-cover', 'r[stems][]=', 'r[stems][]=s2', 'r[stems][]=signed-1', 'r[stems][]=signed-2',
      'r[notes][]=signed-3', 'r[notes][]=signed-4']]);

    // A morphed 422 lists the uploaded file as saved; the browser's copy must not go up again
    await page.evaluate(html => {
      const next = document.createElement('template');
      next.innerHTML = html;
      Turbo.morphElements(document.querySelector('.bpu-field:has(#stems)'), next.content.firstElementChild);
    }, retry);
    await kept('a.wav').waitFor();
    assert.deepEqual(await page.locator('#stems').evaluate(el => [el.files.length, el.disabled]), [0, false]);
    assert.equal((await values('r[stems][]')).filter(id => id === 'signed-1').length, 1);

    // Turbo's snapshot carries no signed IDs or locked inputs back to the page
    await load();
    created.length = 0;
    await page.setInputFiles('#stems', file('a.wav'));
    await page.locator('#save').click();
    await page.waitForFunction(() => window.sent.length);
    assert(await page.locator('#stems').isDisabled());
    await page.evaluate(() => document.dispatchEvent(new Event('turbo:before-cache')));
    assert.equal(await page.locator('.bpu-file-drop input[type=hidden]').count(), 0);
    assert.equal(await page.locator('#stems').isDisabled(), false);

    // Dropping still reaches the file input when a signed ID sits before it
    await page.locator('.bpu-file-drop:has(#stems)').evaluate(zone => {
      zone.insertAdjacentHTML('afterbegin', '<input type="hidden" name="r[stems][]" value="x">');
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['x'], 'dropped.wav'));
      zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    });
    assert.equal(await page.locator('#stems').evaluate(el => el.files[0].name), 'dropped.wav');
    assert.deepEqual(errors, []);
    console.log('uploads browser checks passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
