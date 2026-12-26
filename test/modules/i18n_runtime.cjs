// Exercise the Ruby -> Phlex attribute -> browser path, without a shared locale.
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-ri18n', '-e', `
  I18n.backend.store_translations(:en, app: 'Plans')
  I18n.backend.store_translations(:ru, bauplan_ui: {plan: {
    rooms: {one: '%{count} комната', few: '%{count} комнаты', many: '%{count} комнат', other: '%{count} комнаты'},
    title: 'План "%{name}" &amp; <b>%{name}</b>'
  }})
  class Preview < BauplanUI::View
    ROOMS = {one: '%{count} room', other: '%{count} rooms'}
    def view_template
      div(data_bpu_i18n: ui_messages('plan', rooms: ROOMS, title: 'Plan %{name}', close: 'Close')) do
        p(id: 'outer') { plain ui_t('plan.rooms', ROOMS, count: 2) }
        I18n.with_locale(:ru) do
          div(id: 'inner', data_bpu_i18n: ui_messages('plan', rooms: ROOMS, title: 'Plan %{name}',
              files: {one: '%{count} file', other: '%{count} files'})) do
            button(type: 'button') { plain ui_t('plan.rooms', ROOMS, count: 1) }
            p(id: 'title') { plain ui_t('plan.title', 'Plan %{name}', name: 'A') }
          end
        end
      end
    end
  end
  puts JSON.generate(html: I18n.with_locale(:en) { Preview.new({}).call }, js: BauplanUI.asset('js'), css: BauplanUI.asset('css'))
`], {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
  try {
    for (const phone of [false, true]) {
      const page = await browser.newPage({viewport: {width: phone ? 360 : 900, height: 300}, hasTouch: phone});
      await page.setContent(`<!doctype html><body class="bpu" data-theme="${phone ? 'dark' : 'light'}">${fixture.html}`);
      await page.addStyleTag({content: `${fixture.css}\nbody.bpu { padding: 1rem; }`});
      const capture = state => process.env.SCREENSHOT_DIR && page.screenshot({
        path: `${process.env.SCREENSHOT_DIR}/messages-${phone ? 'phone' : 'desktop'}-${state}.png`
      });
      await capture('initial');
      await page.addScriptTag({content: fixture.js});
      const button = page.getByRole('button');
      assert.equal(await button.textContent(), '1 комната');
      assert.equal(await page.locator('#title').textContent(), 'План "A" &amp; <b>A</b>');
      const read = (selector, key, values) => page.locator(selector).evaluate((el, args) => window.BauplanUI.message(el, ...args), [key, values || {}]);
      assert.equal(await read('#outer', 'rooms', {count: 2}), '2 rooms');
      assert.equal(await read('#inner', 'rooms', {count: 5}), '5 комнат');
      assert.equal(await read('button', 'files', {count: 21}), '21 files');
      assert.equal(await read('button', 'close'), 'Close');
      assert.equal(await read('button', 'toString'), '');
      const name = '<img> $& %{count}';
      await button.evaluate((el, name) => el.addEventListener('click', () => {
        el.textContent = window.BauplanUI.message(el, 'rooms', {count: 2});
        document.querySelector('#title').textContent = window.BauplanUI.message(el, 'title', {name, count: 2});
      }), name);
      if (phone) await button.tap(); else await button.press('Enter');
      assert.equal(await button.textContent(), '2 комнаты');
      assert.equal(await page.locator('#title').textContent(), `План "${name}" &amp; <b>${name}</b>`);
      assert.equal(await page.locator('img,b').count(), 0);
      await capture('updated');

      await page.locator('#inner').evaluate(el => {
        const data = JSON.parse(el.dataset.bpuI18n);
        data.messages.rooms[0] = 'None';
        data.messages.rooms[1] = 'Just one';
        el.dataset.bpuI18n = JSON.stringify(data);
      });
      assert.equal(await read('button', 'rooms', {count: 0}), 'None');
      assert.equal(await read('button', 'rooms', {count: 1}), 'Just one');
      await page.locator('#inner').evaluate(el => {
        const data = JSON.parse(el.dataset.bpuI18n);
        data.locale = 'not a locale';
        data.messages.rooms.other = 'Updated: %{count}';
        el.dataset.bpuI18n = JSON.stringify(data);
      });
      assert.equal(await read('button', 'rooms', {count: 2}), 'Updated: 2');
      await page.locator('#inner').evaluate(el => { el.dataset.bpuI18n = '{'; });
      assert.equal(await read('button', 'rooms', {count: 1}), '1 room');
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(err => {console.error(err); process.exitCode = 1;});
