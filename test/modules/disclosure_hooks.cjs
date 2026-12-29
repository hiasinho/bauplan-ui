const {chromium, firefox, webkit} = require('playwright-core');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const shots = process.env.SHOTS === '1' ? path.join(root, 'build/210-navigation', engine) : null;
const css = ['assets/bauplan-ui.css', 'assets/patterns.css', 'assets/modules/actions.css',
  'assets/modules/forms.css', 'assets/modules/navigation.css', 'assets/modules/touch.css']
  .map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');
const rendered = execFileSync('bundle', ['exec', 'ruby', '-e', `
  require './lib/bauplan_ui'
  note = {ui: :text, text: 'Use the approved references for this drawing set.'}
  badge = {label: 'AwaitingDocumentationAndSignoff', icon: 'clock', tone: :warning, data: {'status-target' => 'badge'}}
  nodes = [
    {ui: :breadcrumb, max: 3, items: [
      {label: 'Studio', href: '#studio', data: {'trail-target' => 'studio'}},
      {label: 'Inventory', action: 'inventory#open', data: {'trail-target' => 'inventory'}},
      {label: 'Drawing sets', href: '#drawings', current: true, data: {'trail-target' => 'drawings'}},
      {label: 'Release notes', href: '#release'},
      {label: 'Rev. 07', data: {'trail-target' => 'revision'}}]},
    {ui: :accordion, level: 4, items: [
      {title: ['Review ', {strong: 'TechnicalSpecificationApproval'}, ' before copying the package'],
       icon: 'file-text', detail: 'Requires the latest measurements and a written disposition.', badge: badge,
       children: [{ui: :input, label: 'Disposition', name: 'disposition'}]},
      {title: 'Reference material', children: [note]},
      {title: '3D model export', disabled: true, badge: {label: 'Practice plan', dot: true}, children: [note]}]},
    {ui: :collapsible, label: ['Show optional ', {em: 'delivery settings'}], open_label: ['Hide optional ', {em: 'delivery settings'}],
     icon: 'layers', detail: 'Choose a format and include supporting information.', badge: badge,
     preview: [{ui: :text, text: 'Package defaults'}], children: [{ui: :button, label: 'Save draft'}]}
  ]
  puts nodes.map { |node| BauplanUI.render(node, scope: node[:ui].to_s) }
`], {cwd: root, encoding: 'utf8'});

async function check(browser, theme, phone) {
  const context = await browser.newContext({javaScriptEnabled: false, reducedMotion: 'reduce', colorScheme: theme,
    viewport: phone ? {width: 320, height: 780} : {width: 1040, height: 800},
    hasTouch: phone, ...(engine === 'firefox' ? {} : {isMobile: phone})});
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.setContent(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Drawing package</title><style>${css}
      body{margin:0;background:var(--canvas)}main{box-sizing:border-box;max-width:760px;margin:auto;padding:20px;display:grid;grid-template-columns:minmax(0,1fr);gap:24px}
      </style><body class="bpu" data-theme="${theme}"><main>${rendered}</main></body></html>`);
    if (phone) assert(await page.evaluate(() => matchMedia('(pointer: coarse)').matches));
    const shot = async state => {
      if (!shots) return;
      fs.mkdirSync(shots, {recursive: true});
      await page.screenshot({path: path.join(shots, `${phone ? 'phone' : 'desktop'}-${theme}-${state}.png`), fullPage: true});
    };
    const activate = async (control, key = 'Enter') => {
      if (phone) await control.tap();
      else { await control.focus(); await page.keyboard.press(key); }
    };
    assert.equal(await page.locator('.bpu-crumbs > ol > li > span[data-trail-target]').textContent(), 'Rev. 07');
    const trigger = page.locator('.bpu-crumb[popovertarget]');
    await activate(trigger);
    assert(await page.locator('.bpu-crumb-menu').isVisible());
    assert.equal(await page.locator('.bpu-crumb-menu [aria-current="page"]').getAttribute('data-trail-target'), 'drawings');
    assert.equal(await page.locator('.bpu-crumb-menu button[data-trail-target]').getAttribute('data-action'), 'click->inventory#open');
    await shot('crumb-open');
    if (phone) await page.touchscreen.tap(310, 10);
    else await page.keyboard.press('Escape');
    assert(!await page.locator('.bpu-crumb-menu').isVisible());

    const accordion = page.locator('.bpu-accordion');
    const [first, second] = await accordion.locator('summary').all();
    const input = accordion.getByLabel('Disposition');
    assert(!await input.isVisible());
    assert.equal(await first.locator('h4 strong').textContent(), 'TechnicalSpecificationApproval');
    const badge = first.locator('.bpu-badge[data-status-target="badge"]');
    assert(await badge.isVisible());
    const [labelBox, badgeBox, headBox] = await Promise.all([
      first.locator('.bpu-disclosure-face').boundingBox(), badge.boundingBox(), first.boundingBox()]);
    assert(badgeBox.x + badgeBox.width < headBox.x + headBox.width, 'badge stays inside the header');
    if (phone) assert(badgeBox.y >= labelBox.y + labelBox.height, 'status wraps below long text on narrow screens');
    else assert(badgeBox.x >= labelBox.x + labelBox.width, 'status aligns beside text when it fits');
    assert.equal(await accordion.locator('[data-bpu-disabled] .bpu-badge').textContent(), 'Practice plan');
    assert.equal(await page.locator('summary :is(a,button,input,[tabindex])').count(), 0);
    await activate(first);
    assert(await input.isVisible());
    if (!phone) assert(await first.evaluate(el => el.matches(':focus-visible')));
    await shot('accordion-open');
    if (!phone) {
      await page.keyboard.press('Tab');
      assert(await input.evaluate(el => document.activeElement === el));
    }
    await activate(second, 'Space');
    assert(!await input.isVisible(), 'details with the same name close without script');
    assert(await accordion.locator('details[open]').getByText(/Use the approved references/).isVisible());

    const collapsible = page.locator('.bpu-collapsible');
    const summary = collapsible.locator('summary');
    assert(await summary.getByText('Show optional', {exact: false}).isVisible());
    assert(await collapsible.getByText('Package defaults').isVisible());
    assert(!await collapsible.getByRole('button', {name: 'Save draft', includeHidden: true}).isVisible());
    await activate(summary);
    assert.match(await summary.innerText(), /^Hide optional delivery settings/);
    assert(await collapsible.getByRole('button', {name: 'Save draft'}).isVisible());
    assert(await summary.locator('.bpu-badge').isVisible());
    if (!phone) assert(await summary.evaluate(el => el.matches(':focus-visible')));
    assert(await page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth), 'long labels stay inside the fixture');
    await shot('collapsible-open');
  } finally { await context.close(); }
}

(async () => {
  const browser = await {chromium, firefox, webkit}[engine].launch(engine === 'chromium' ?
    {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) for (const theme of ['light', 'dark']) await check(browser, theme, phone);
    console.log(`Disclosure hooks passed (${engine}, desktop and phone, no script)`);
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
