// ENGINE=webkit SHOTS=1 node test/modules/empty_heading.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const {chromium, firefox, webkit} = require('playwright-core');
const root = path.resolve(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  variants = {stock: {}, section: {level: 2}}
  pages = variants.transform_values do |props|
    BauplanUI.render(ui: :page, padding: :lg, header: [{ui: :page_header, title: 'Drawings'}], main: [
      {ui: :empty, title: 'No drawings ready for the planning workshop', description: 'Add the latest revisions to start a shared review.', actions: [
        {ui: :dialog, title: 'Import drawing revisions',
         trigger: {ui: :button, label: 'Choose drawings to import', variant: :primary},
         children: [{ui: :text, text: 'Select a PDF or DWG drawing set.'}]}
      ], **props}
    ])
  end
  puts JSON.generate(pages: pages, css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));

async function check(browser, variant, theme, phone) {
  const page = await browser.newPage({colorScheme: theme, reducedMotion: 'reduce',
    viewport: {width: phone ? 320 : 1040, height: 760}, hasTouch: phone, isMobile: phone && engine !== 'firefox'});
  try {
    page.setDefaultTimeout(5000);
    await page.setContent(`<!doctype html><html lang="en"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1"><title>Drawings</title>
      <body class="bpu" data-theme="${theme}"><main>${fixture.pages[variant]}</main></body></html>`);
    await page.addStyleTag({content: fixture.css});
    await page.addScriptTag({content: fixture.js});
    await page.addScriptTag({path: require.resolve('axe-core/axe.min.js')});

    const level = variant === 'stock' ? 3 : 2;
    assert.deepEqual(await page.getByRole('heading').evaluateAll(nodes => nodes.map(node => node.tagName)), ['H1', `H${level}`]);
    const {violations} = await page.evaluate(() => axe.run({runOnly: ['heading-order']}));
    assert.deepEqual(violations.map(rule => rule.id), level === 3 ? ['heading-order'] : []);
    const title = page.locator('.bpu-empty-title').and(page.getByRole('heading', {level}));
    if (level === 3) assert.equal(await title.and(page.locator(violations[0].nodes[0].target[0])).count(), 1);
    const style = await title.evaluate(el => {
      const {fontFamily, fontSize, fontWeight, lineHeight, margin, letterSpacing, color} = getComputedStyle(el);
      const {width, height} = el.getBoundingClientRect();
      return {fontFamily, fontSize, fontWeight, lineHeight, margin, letterSpacing, color, width, height};
    });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    const shot = state => process.env.SHOTS === '1' && page.screenshot({animations: 'disabled',
      path: path.join(root, 'build/210-empty', engine, `${variant}-${phone ? 'phone' : 'desktop'}-${theme}-${state}.png`)});
    const opener = page.getByRole('button', {name: 'Choose drawings to import'});
    await page.keyboard.press('Tab');
    await opener.and(page.locator(':focus-visible')).waitFor();
    await shot('focus');
    if (phone) await opener.tap();
    else await page.keyboard.press('Enter');
    await page.getByRole('dialog', {name: 'Import drawing revisions'}).and(page.locator(':modal')).waitFor();
    await shot('open');
    return style;
  } finally { await page.close(); }
}

(async () => {
  const browser = await {chromium, firefox, webkit}[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) for (const theme of ['light', 'dark']) {
      const stock = await check(browser, 'stock', theme, phone);
      assert.deepEqual(await check(browser, 'section', theme, phone), stock, 'heading level should not change title styling');
    }
  } finally { await browser.close(); }
  console.log(`empty_heading ok (${engine})`);
})().catch(error => { console.error(error); process.exitCode = 1; });
