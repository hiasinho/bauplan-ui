// ENGINE=chromium|firefox|webkit SHOTS=1 node test/modules/overlay_alignment.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const engine = process.env.ENGINE || 'chromium';
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  fixtures = %w[ltr rtl].to_h do |dir|
    rtl = dir == 'rtl'
    title = rtl ? 'إزالة المخطط؟' : 'Remove this drawing?'
    detail = rtl ? 'سيبقى المخطط في الأرشيف، لكن لن يظهر بعد الآن ضمن مجموعة المراجعة الحالية.' :
      'The drawing will remain in the archive, but it will no longer appear in this workshop review set.'
    body = [{ui: :text, text: rtl ? 'المخطط الشمالي' : 'North elevation'}]
    overlays = %i[alert_dialog dialog sheet drawer popover hover_card tooltip toast command dropdown_menu].map do |ui|
      node = {ui: ui, id: "cell-#{ui}", trigger: {ui: :button, label: ui.to_s.tr('_', ' ')}}
      case ui
      when :alert_dialog
        node.merge!(title: title, description: detail, tone: :danger,
          confirm: rtl ? 'إزالة من مجموعة المراجعة' : 'Remove from review set', cancel: rtl ? 'إلغاء' : 'Cancel')
      when :dialog, :sheet, :drawer
        node.merge!(title: title, description: detail, children: body)
      when :popover, :hover_card
        node.merge!(title: title, children: [{ui: :text, text: detail}], align: :end)
      when :tooltip
        node.merge!(text: detail)
      when :toast
        node.merge!(title: title, description: detail, duration: 0)
      when :command
        node.merge!(label: 'Find drawings', items: [{label: 'North elevation', value: 'north'}])
      when :dropdown_menu
        node.merge!(items: [{label: 'Open drawing', detail: 'Details for the drawing'}])
      end
      node
    end
    overlays << {ui: :date_picker, id: 'cell-date', label: 'Review date', value: '2026-10-19'}
    rows = overlays.map do |node|
      cells = [{value: '1,240'}, {value: 'Ready'}, {value: ''}]
      cells[node[:ui] == :popover ? 1 : 2][:content] = node
      cells
    end
    table = {ui: :data_table, label: rtl ? 'مجموعة المراجعة' : 'Workshop drawings', search: false,
      presentation: :adaptive, page_size: rows.length,
      columns: [{key: 'total', label: 'Total', align: :end, sortable: false},
                {key: 'notes', label: 'Notes', align: :center, sortable: false},
                {key: 'actions', label: 'Actions', align: :end, sortable: false}], rows: rows}
    [dir, BauplanUI.render(table)]
  end
  puts JSON.generate(html: fixtures, css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));

const checkAlign = async (target, expected, label) => {
  assert.equal(await target.evaluate(el => getComputedStyle(el).textAlign), expected, label);
};

async function check(browser, phone, theme, dir) {
  const page = await browser.newPage({viewport: {width: phone ? 360 : 1000, height: 800},
    hasTouch: phone, isMobile: phone && engine !== 'firefox', colorScheme: theme, reducedMotion: 'reduce'});
  page.setDefaultTimeout(4000);
  const config = `${engine}-${phone ? 'phone' : 'desktop'}-${theme}-${dir}`;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const shot = state => process.env.SHOTS && page.screenshot({animations: 'disabled',
    path: `${process.env.SHOTS_DIR || 'build/29-overlays/shots'}/${config}-${state}.png`});
  try {
    await page.setContent(`<!doctype html><html dir="${dir}" lang="${dir === 'rtl' ? 'ar' : 'en'}">
      <meta name="viewport" content="width=device-width"><style>${fixture.css}</style>
      <body class="bpu" data-theme="${theme}"><main>${fixture.html[dir]}</main></body></html>`);
    await page.addScriptTag({content: fixture.js});
    const modalKinds = ['alert_dialog', 'dialog', 'sheet', 'drawer', 'command'];
    const panels = [...modalKinds, 'popover', 'hover_card', 'tooltip', 'toast', 'dropdown_menu'];
    for (const kind of panels) {
      const root = page.locator(`#cell-${kind}`), trigger = root.locator(':scope > button');
      const panel = root.locator(modalKinds.includes(kind) ? ':scope > dialog:modal' : ':scope > :popover-open');
      const label = `${config} ${kind}`;
      await checkAlign(root.locator('xpath=ancestor::td[1]'), kind === 'popover' ? 'center' : 'end', `${label}: column alignment`);
      if (kind === 'hover_card' || kind === 'tooltip') await trigger.focus();
      else await trigger.press(kind === 'dropdown_menu' ? 'ArrowDown' : 'Enter');
      await panel.waitFor();
      if (kind === 'alert_dialog') {
        const heading = panel.getByRole('heading');
        const description = panel.locator('p');
        await panel.getByRole('button').first().and(page.locator(':focus-visible')).waitFor();
        await shot(kind);
        for (const content of [heading, description]) {
          await checkAlign(content, 'start', `${label}: heading and description`);
          assert(await content.evaluate((el, direction) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const line = range.getClientRects()[0], block = el.getBoundingClientRect();
            return Math.abs(direction === 'rtl' ? line.right - block.right : line.left - block.left) < 2;
          }, dir), `${label}: text paints on the inline start edge`);
          assert(await content.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `${label}: text wraps within the panel`);
        }
      } else {
        if (kind === 'command') {
          await panel.getByRole('combobox').fill('Missing drawing');
          await checkAlign(panel.getByRole('status'), 'center', `${label}: centered empty state`);
        }
        if (kind === 'dropdown_menu') {
          const item = panel.getByRole('menuitem').and(page.locator(':focus-visible'));
          await checkAlign(item, 'start', `${label}: menu label`);
          await checkAlign(item.locator('small'), 'end', `${label}: menu detail`);
        }
        await shot(kind);
        await checkAlign(panel, 'start', `${label}: overlay surface`);
      }
      assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `${label}: no horizontal overflow`);
      if (kind === 'toast') await panel.getByRole('button').press('Enter');
      else await page.keyboard.press('Escape');
      await panel.waitFor({state: 'hidden'});
      await trigger.and(page.locator(':focus-visible')).waitFor();
    }

    // Data's native popover already isolates alignment; its calendar days stay centered.
    await page.locator('.bpu-picker-open').press('Enter');
    const calendar = page.locator('.bpu-pop:popover-open');
    await calendar.waitFor();
    await shot('calendar');
    await checkAlign(calendar, 'start', `${config}: calendar surface`);
    assert.equal(await calendar.evaluate(el => getComputedStyle(el).whiteSpace), 'normal', `${config}: calendar can wrap`);
    await checkAlign(calendar.locator('tbody td').first(), 'center', `${config}: calendar day`);
    await page.keyboard.press('Escape');
    await calendar.waitFor({state: 'hidden'});
    await checkAlign(page.locator('tbody td').first(), 'end', `${config}: end-aligned total`);
    const status = page.locator('tbody td').nth(1);
    await checkAlign(status, 'center', `${config}: centered status`);
    assert.equal(await status.evaluate(el => getComputedStyle(el).whiteSpace), phone ? 'normal' : 'nowrap');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) for (const theme of ['light', 'dark']) {
      for (const dir of ['ltr', 'rtl']) await check(browser, phone, theme, dir);
    }
  } finally { await browser.close(); }
  console.log(`Overlay alignment passed (${engine})`);
})().catch(error => { console.error(error); process.exitCode = 1; });
