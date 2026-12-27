// ENGINE=webkit SHOTS=1 node test/modules/dialog_data.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const engine = process.env.ENGINE || 'chromium';
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  panels = {dialog: 'Site plan', sheet: 'North elevation', drawer: 'Section A'}.map do |ui, name|
    fields = [{ui: :input, label: 'Reviewer', autofocus: true}]
    if ui == :sheet
      16.times do |index|
        fields << {ui: :text, text: "Bay #{index + 1}: Check the depth of the window reveals against the revised elevation before the workshop."}
      end
      fields << {ui: :input, label: 'Notes for the next drawing review and print workshop'}
    end
    {ui: ui, title: name, id: "edit-#{ui}", data: {'review-target' => 'wrapper'},
     dialog_data: {'review-target' => 'panel', action: 'close->review#closed'},
     trigger: {ui: :button, label: "Review #{name}"}, children: fields,
     footer: [{ui: :button, label: 'Done', close: true}]}
  end
  tree = {ui: :stack, data: {controller: 'review'}, children: panels}
  puts JSON.generate(html: BauplanUI.render(tree), css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));

async function check(browser, phone, theme) {
  const page = await browser.newPage({viewport: {width: phone ? 360 : 1040, height: 740}, hasTouch: phone,
    isMobile: phone && engine !== 'firefox', colorScheme: theme, reducedMotion: 'reduce'});
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const shot = state => process.env.SHOTS && page.screenshot({animations: 'disabled',
    path: `${process.env.SHOTS_DIR || 'build/27-dialog/shots'}/${engine}-${phone ? 'phone' : 'desktop'}-${theme}-${state}.png`});
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width">
    <body class="bpu" data-theme="${theme}"><main>${fixture.html}</main>`);
  await page.addStyleTag({content: fixture.css});
  await page.addScriptTag({content: fixture.js});
  await page.addScriptTag({path: 'node_modules/@hotwired/stimulus/dist/stimulus.umd.js'});
  await page.evaluate(() => {
    window.closedPanels = [];
    Stimulus.Application.start().register('review', class extends Stimulus.Controller {
      static targets = ['wrapper', 'panel'];
      closed(event) {
        const panel = event.currentTarget;
        const wrapper = this.wrapperTargets[this.panelTargets.indexOf(panel)];
        if (!(panel instanceof HTMLDialogElement) || panel.open || panel.parentElement !== wrapper ||
            event.target !== panel || event.bubbles || !event.isTrusted) throw new Error('Expected native close on this panel');
        window.closedPanels.push(wrapper.id);
      }
    });
  });
  const expected = [];
  for (const kind of ['dialog', 'sheet', 'drawer']) {
    const root = page.locator(`#edit-${kind}`);
    const trigger = root.getByRole('button', {name: /^Review /});
    await trigger.press('Enter');
    const panel = root.locator('dialog:modal');
    await panel.getByLabel('Reviewer').and(page.locator(':focus')).waitFor();
    await shot(kind);
    if (kind === 'sheet') {
      await page.keyboard.press('Tab');
      const notes = panel.getByLabel(/Notes for/);
      await notes.and(page.locator(':focus')).waitFor();
      // WebKit can focus the final field before scrolling it, then clip its lower edge.
      await page.waitForFunction(() => {
        const box = document.querySelector('dialog:modal > .bpu-sheet-body');
        const field = document.activeElement.getBoundingClientRect();
        const bounds = box.getBoundingClientRect();
        return box.scrollTop > 0 && field.top - 4 >= bounds.top && field.bottom + 4 <= bounds.bottom;
      });
      assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await shot('sheet-end');
    }
    if (kind === 'drawer') {
      const done = panel.getByRole('button', {name: 'Done'});
      if (phone) await done.tap(); else await done.press('Enter');
    } else await page.keyboard.press('Escape');
    await panel.waitFor({state: 'hidden'});
    await trigger.and(page.locator(':focus')).waitFor();
    expected.push(`edit-${kind}`);
    await page.waitForFunction(count => window.closedPanels.length >= count, expected.length);
    assert.deepEqual(await page.evaluate(() => window.closedPanels), expected);
  }
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) for (const theme of ['light', 'dark']) await check(browser, phone, theme);
  } finally { await browser.close(); }
  console.log(`dialog_data ok (${engine})`);
})().catch(error => { console.error(error); process.exitCode = 1; });
