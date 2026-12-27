// ENGINE=webkit SHOTS=1 node test/modules/nested_focus.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const engine = process.env.ENGINE || 'chromium';
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  def button(label, **props) = {ui: :button, label:, **props}
  def fields(name, count) = (1..count).map { |i| {ui: :input, label: "#{name} #{i}"} }
  review = {ui: :dialog, id: 'review', title: 'Review plan', trigger: button('Review'),
    children: fields('Level', 6), footer: [button('Back', close: true), button('Apply')]}
  more = {ui: :popover, title: 'Corridor', trigger: button('More'), children: [button('Update')]}
  sheet = {ui: :sheet, title: 'Studio renovation', trigger: button('Edit'),
    children: [*fields('Room', 12), review, more], footer: [button('Save')]}
  puts JSON.generate(html: BauplanUI.render(sheet), css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));

async function check(browser, width, height, theme) {
  const touch = width < 1000;
  const page = await browser.newPage({viewport: {width, height}, hasTouch: touch,
    isMobile: touch && engine !== 'firefox', colorScheme: theme, reducedMotion: 'reduce'});
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const shot = state => process.env.SHOTS && page.screenshot({animations: 'disabled',
    path: `${process.env.SHOTS_DIR || 'build/29-nested/shots'}/${engine}-${width}-${theme}-${state}.png`});
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width">
    <body class="bpu" data-theme="${theme}"><main>${fixture.html}</main>`);
  await page.addStyleTag({content: fixture.css});
  await page.addScriptTag({content: fixture.js});
  await page.evaluate(() => {
    window.cancelledTabs = 0;
    window.addEventListener('keydown', e => {
      if (e.key === 'Tab' && e.defaultPrevented) window.cancelledTabs++;
    });
  });
  const button = name => page.getByRole('button', {name, exact: true});
  const focused = name => button(name).and(page.locator(':focus')).waitFor();
  const press = key => page.keyboard.press(key);
  const tab = engine === 'webkit' ? 'Alt+Tab' : 'Tab';
  await button('Edit').press('Enter');
  await page.getByLabel('Room 12').press(tab);
  await focused('Review');

  for (const back of [false, true]) {
    await press('Enter');
    const inner = page.locator('#review > dialog:modal');
    await inner.waitFor();
    if (back) await inner.getByRole('button', {name: 'Close'}).focus();
    else {
      await button('Back').press(tab);
      await focused('Apply');
    }
    // WebKit can refresh inertness when taking a screenshot. Test the boundary first.
    // The browser may visit chrome, the dialog itself or another control inside it.
    for (let i = 0; i < 3; i++) {
      await press(back ? `Shift+${tab}` : tab);
      const escaped = await inner.evaluate(box => {
        const el = document.activeElement;
        return el === document.body || box.contains(el) ? null : el.id || el.textContent.trim() || el.localName;
      });
      assert.equal(escaped, null, `${back ? 'Reverse' : 'Forward'} Tab reached ${escaped}`);
    }
    await shot(back ? 'reverse' : 'forward');
    if (back) await button('Back').press('Enter');
    else await press('Escape');
    await focused('Review');
  }
  await press(tab);
  await focused('More');
  await press('Enter');
  await press(tab);
  await focused('Update');
  await shot('popover');
  await press('Escape');
  await focused('More');
  await press('Escape');
  await focused('Edit');
  assert.equal(await page.evaluate(() => window.cancelledTabs), 0, 'leave Tab navigation to the browser');
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    await check(browser, 1040, 740, 'light');
    await check(browser, 360, 640, 'dark');
    await check(browser, 760, 350, 'dark');
  } finally { await browser.close(); }
  console.log(`nested_focus ok (${engine})`);
})().catch(error => { console.error(error); process.exitCode = 1; });
