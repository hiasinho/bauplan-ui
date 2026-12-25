// npm ci && node test/modules/navigation.cjs
const {chromium} = require('playwright-core');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '../..'), read = file => fs.readFileSync(path.join(root, file), 'utf8');
const rendered = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require "./lib/timbre_ui"
  cat = JSON.parse(File.read("catalog/navigation.json"))
  puts JSON.generate(cat.to_h { |name, e| [name, [e["example"], *e["variants"].values].each_with_index.map { |n, i| Timbre.render(n, scope: "#{name}-#{i}") }] })
`], {cwd: root, encoding: 'utf8', maxBuffer: 1e8}));
const css = ['assets/timbre.css', 'assets/patterns.css', 'assets/modules/navigation.css'].map(read).join('\n');
const js = ['assets/timbre.js', 'assets/modules/navigation.js'].map(read).join('\n;');
const page = names => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Navigation</title><meta name="viewport" content="width=device-width"><style>${css} body{margin:0;background:var(--canvas)} main{padding:20px;display:grid;grid-template-columns:minmax(0,1fr);gap:36px;max-width:1040px;margin:auto}</style>
<body class="tmb" data-theme="light"><main>${names.map(n => rendered[n].map((h, i) => `<div data-demo="${n}-${i}">${h}</div>`).join('')).join('')}</main></body></html>`;
const SHOTS = process.env.SHOTS, SHARDS = 3;

// Each session owns a context, so independent sessions can run side by side.
async function session(browser, {shard, theme}) {
  const context = await browser.newContext({reducedMotion: 'reduce', viewport: {width: 1100, height: 900}});
  const errors = [];
  await context.route('http://timbre.test/**', route => {
    const url = new URL(route.request().url());
    const file = path.join(root, 'studio', url.pathname);
    if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: page(Object.keys(rendered))});
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({path: file});
    errors.push(`missing ${url.pathname}`);
    return route.fulfill({status: 404, body: ''});
  });
  const p = await context.newPage();
  p.setDefaultTimeout(4000);
  p.on('pageerror', e => errors.push(e.message));
  const fresh = async () => { await p.goto('http://timbre.test/'); await p.addScriptTag({content: js}); await p.addScriptTag({content: js}); await frame(); };
  const frame = () => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const demo = (name, i = 0) => p.locator(`[data-demo="${name}-${i}"]`);
  const press = async (...keys) => { for (const k of keys) await p.keyboard.press(k); await frame(); };
  const focused = () => p.evaluate(() => document.activeElement.textContent.trim());
  const until = (fn, arg) => p.waitForFunction(fn, arg);
  const tests = {
    async accordion() {
      const s = demo('accordion').locator('summary');
      await s.nth(1).focus(); await press('Enter');
      assert.deepEqual(await demo('accordion').locator('details').evaluateAll(x => x.map(d => d.open)), [false, true, false]);
      await press('Space'); assert.equal(await demo('accordion').locator('details[open]').count(), 0);
    },
    async collapsible() {
      const s = demo('collapsible').locator('summary');
      assert.equal((await s.innerText()).trim(), 'Show 2 more tracks');
      await s.click(); assert.equal((await s.innerText()).trim(), 'Show fewer tracks');
      assert(await demo('collapsible').getByText('Afterglow').isVisible());
    },
    async breadcrumb() {
      const b = demo('breadcrumb').locator('button'), menu = demo('breadcrumb').locator('[popover]');
      await b.focus(); await press('Enter'); assert(await menu.isVisible());
      const [x, y] = [await b.boundingBox(), await menu.boundingBox()];
      assert(Math.abs(x.x - y.x) < 2 && y.y >= x.y + x.height, 'menu sits below trigger');
      await press('Tab'); assert.equal(await focused(), 'Artists');
      await press('Escape'); assert(!await menu.isVisible()); assert.equal(await b.evaluate(e => e === document.activeElement), true);
      await b.click(); await menu.locator('a').first().click(); assert(!await menu.isVisible());
    },
    async navigation_menu() {
      const tops = demo('navigation_menu').locator('.tmb-navmenu-top'), panels = demo('navigation_menu').locator('.tmb-navmenu-panel');
      await tops.nth(0).focus(); await press('ArrowRight'); assert.equal(await focused(), 'Release');
      await press('ArrowLeft', 'ArrowLeft'); assert.equal(await focused(), 'Journal');
      await press('Home'); await tops.nth(0).focus(); await press('ArrowDown');
      assert(await panels.nth(0).isVisible()); assert.match(await focused(), /^Session 12/);
      await tops.nth(1).click(); assert(!await panels.nth(0).isVisible()); assert(await panels.nth(1).isVisible()); await frame();
      await p.mouse.click(5, 5); await frame(); assert.equal(await p.locator(':popover-open').count(), 0);
    },
    async pagination() {
      const nav = demo('pagination');
      assert(await nav.locator('ol').isVisible());
      assert.equal(await nav.locator('[aria-current]').textContent(), '6');
      await p.setViewportSize({width: 375, height: 800}); await frame();
      assert(!await nav.locator('ol').isVisible()); assert(await nav.getByText('Page 6 of 24').isVisible());
      await p.setViewportSize({width: 1100, height: 900});
    },
    async sidebar() {
      const root = demo('sidebar').locator('.tmb-sidebar'), panel = root.locator('.tmb-sidebar-panel'), rail = root.locator('[data-tmb-toggle=rail]');
      await root.evaluate(e => e.addEventListener('timbre:change', x => (window.heard ||= []).push(x.detail)));
      const wide = (await panel.boundingBox()).width;
      await rail.focus(); await press('Enter');
      assert((await panel.boundingBox()).width < 80 && wide > 200); assert.equal(await rail.getAttribute('aria-expanded'), 'false');
      assert.equal(await root.getByRole('link', {name: 'Overview'}).getAttribute('title'), 'Overview');
      await root.locator('summary').click(); assert.equal(await rail.getAttribute('aria-expanded'), 'true');
      assert(await root.getByRole('link', {name: 'Masters'}).isVisible());
      assert.deepEqual(await p.evaluate(() => window.heard), [{component: 'sidebar', collapsed: true}, {component: 'sidebar', collapsed: false}]);
      await p.setViewportSize({width: 375, height: 800}); await frame();
      const drawer = root.locator('[data-tmb-toggle=drawer]');
      assert(!await panel.isVisible()); await drawer.focus(); await press('Enter'); assert(await panel.isVisible());
      await press('Tab'); assert(await panel.evaluate(e => e.contains(document.activeElement)));
      await press('Escape'); assert(!await panel.isVisible());
      await drawer.click(); await p.setViewportSize({width: 1100, height: 900});
      await until(() => !document.querySelector(':popover-open')); assert(await panel.isVisible());
    },
    async tabs() {
      const tabs = demo('tabs').getByRole('tab'), panel = () => demo('tabs').getByRole('tabpanel').innerText();
      await tabs.nth(0).focus(); await press('ArrowRight'); assert.match(await panel(), /Maya Chen/); assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true');
      await press('End'); assert.match(await focused(), /Session notes/); await press('ArrowRight'); assert.match(await focused(), /^Tracks/);
      const manual = demo('tabs', 2).getByRole('tab');
      await manual.nth(0).focus(); await press('ArrowDown'); assert.equal(await manual.nth(1).getAttribute('aria-selected'), 'false');
      await press('Enter'); assert.equal(await manual.nth(1).getAttribute('aria-selected'), 'true');
    },
    async carousel() {
      const c = demo('carousel'), next = c.getByRole('button', {name: 'Next slide'}), prev = c.getByRole('button', {name: 'Previous slide'}), count = c.getByRole('status');
      const reads = text => until(t => document.querySelector('[data-demo="carousel-0"] [role=status]').textContent === t, text);
      await reads('1–3 of 5'); assert(await prev.isDisabled());
      await next.click(); await reads('2–4 of 5'); assert(!await prev.isDisabled());
      await next.click(); await reads('3–5 of 5'); assert(await next.isDisabled());
      assert(await p.evaluate(() => document.activeElement.matches('.tmb-carousel-track')), 'focus is not stranded');
      await press('Home'); await reads('1–3 of 5'); await press('ArrowRight'); await reads('2–4 of 5');
      await c.evaluate(e => e.dir = 'rtl'); await c.locator('.tmb-carousel-track').evaluate(e => e.scrollLeft = 0); await reads('1–3 of 5');
      await next.click(); await reads('2–4 of 5');
    },
    async resizable() {
      const c = demo('resizable'), h = c.getByRole('separator'), now = async () => +await h.getAttribute('aria-valuenow');
      await h.focus(); await press('ArrowRight'); assert.equal(await now(), 42); await press('Shift+ArrowLeft'); assert.equal(await now(), 32);
      await press('End'); assert.equal(await now(), 70); await press('Home'); assert.equal(await now(), 25);
      const frameBox = await c.locator('.tmb-resizable-frame').boundingBox(), box = await h.boundingBox();
      await p.mouse.move(box.x, box.y + 40); await p.mouse.down(); await p.mouse.move(frameBox.x + frameBox.width / 2, box.y + 40);
      assert(Math.abs(await now() - 50) < 1); await press('Escape'); assert.equal(await now(), 25); await p.mouse.up();
      await h.dblclick(); assert.equal(await now(), 40);
      const vertical = demo('resizable', 1).getByRole('separator'); await vertical.focus(); await press('ArrowDown'); assert.equal(await vertical.getAttribute('aria-valuenow'), '62');
    },
    async scroll_area() {
      const s = demo('scroll_area').getByRole('region');
      await s.focus(); await p.keyboard.press('End'); await until(() => document.querySelector('[data-demo="scroll_area-0"] [role=region]').scrollTop > 40);
    },
    async direction() {
      assert.equal(await demo('direction').locator('[dir=rtl]').evaluate(e => getComputedStyle(e).direction), 'rtl');
      assert.match(await demo('direction').locator('li > svg').first().evaluate(e => getComputedStyle(e).transform), /^matrix\(-1/);
    },
    async aspect_ratio() {
      const box = await demo('aspect_ratio').locator('.tmb-ratio-box').boundingBox(); assert(Math.abs(box.width / box.height - 16 / 9) < .02);
      const img = await demo('aspect_ratio').locator('img').boundingBox(); assert(Math.abs(img.height - box.height) < 1);
    },
    async turbo_lifecycle() {
      // Streams insert after load; cache closes top-layer UI; morph keeps browser-owned state.
      await p.evaluate(() => { const c = document.querySelector('[data-demo="carousel-0"]'), copy = c.cloneNode(true); copy.dataset.demo = 'copy'; copy.querySelector('[role=status]').textContent = '?'; c.replaceWith(copy); });
      await until(() => document.querySelector('[data-demo=copy] [role=status]').textContent === '1–3 of 5');
      await demo('breadcrumb').locator('button').click();
      await p.evaluate(() => document.dispatchEvent(new Event('turbo:before-cache'))); assert.equal(await p.locator(':popover-open').count(), 0);
      const kept = (sel, attributeName) => p.evaluate(([s, a]) => !document.querySelector(s).dispatchEvent(new CustomEvent('turbo:before-morph-attribute', {bubbles: true, cancelable: true, detail: {attributeName: a}})), [sel, attributeName]);
      assert(await kept('.tmb-tab', 'aria-selected')); assert(await kept('.tmb-disclosure', 'open')); assert(!await kept('.tmb-tab', 'class'));
      await p.evaluate(() => { document.querySelector('[data-demo="tabs-0"] [aria-selected=true]').disabled = true; document.dispatchEvent(new Event('turbo:morph')); });
      assert.match(await demo('tabs').getByRole('tabpanel').innerText(), /production/);
    }
  };
  if (!theme) {
    for (const [name, run] of Object.entries(tests).filter((_, i) => i % SHARDS === shard)) {
      await fresh();
      try { await run(); console.log(`ok ${name}`); } catch (e) { errors.push(`${name}: ${e.stack.split('\n').slice(0, 6).join('\n')}`); await p.setViewportSize({width: 1100, height: 900}); }
    }
  } else {
    await fresh();
    await p.addScriptTag({path: require.resolve('axe-core/axe.min.js')});
    const audit = async state => {
      const bad = await p.evaluate(async () => (await axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']}})).violations.map(v => [v.id, v.nodes.slice(0, 4).map(n => n.target.join(' ') + ' ' + n.failureSummary.split('\n')[1])]));
      if (bad.length) errors.push(JSON.stringify({state, bad}, null, 1));
    };
    {
      await p.evaluate(t => document.body.dataset.theme = t, theme);
      for (const width of [320, 375, 560, 768, 1100]) {
        await p.setViewportSize({width, height: 900}); await frame();
        const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (wide > 0) errors.push(`${theme} overflows ${wide}px at ${width}`);
        if ([375, 1100].includes(width)) {
          await audit(`${theme} ${width}`);
          if (SHOTS) await p.screenshot({path: `${SHOTS}/${theme}-${width}.png`, fullPage: true});
        }
      }
      await demo('navigation_menu').locator('button').first().click(); await frame(); await audit(`${theme} flyout`);
      if (SHOTS) { await demo('navigation_menu').scrollIntoViewIfNeeded(); await frame(); await p.screenshot({path: `${SHOTS}/${theme}-menu.png`}); }
      await p.keyboard.press('Escape');
      await p.setViewportSize({width: 375, height: 800}); await frame();
      await demo('sidebar').locator('[data-tmb-toggle=drawer]').click(); await frame(); await audit(`${theme} drawer`);
      if (SHOTS) await p.screenshot({path: `${SHOTS}/${theme}-drawer.png`});
      await p.keyboard.press('Escape');
    }
  }
  await context.close();
  return errors;
}

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
  let errors;
  try {
    const parts = [...Array(SHARDS).keys()].map(shard => ({shard})).concat({theme: 'light'}, {theme: 'dark'});
    errors = (await Promise.all(parts.map(part => session(browser, part)))).flat();
  } finally { await browser.close(); }
  if (errors.length) { console.error(errors.join('\n\n')); process.exit(1); }
  console.log('Navigation: interactions, axe, overflow and lifecycle pass');
})();
