// npm ci && node test/modules/navigation.cjs
const {chromium} = require('playwright-core');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '../..'), read = file => fs.readFileSync(path.join(root, file), 'utf8');
const rendered = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require "./lib/bauplan_ui"
  cat = JSON.parse(File.read("catalog/navigation.json"))
  puts JSON.generate(cat.to_h { |name, e| [name, [e["example"], *e["variants"].values].each_with_index.map { |n, i| BauplanUI.render(n, scope: "#{name}-#{i}") }] })
`], {cwd: root, encoding: 'utf8', maxBuffer: 1e8}));
const css = ['assets/bauplan-ui.css', 'assets/patterns.css', 'assets/modules/actions.css', 'assets/modules/navigation.css'].map(read).join('\n');
const js = ['assets/bauplan-ui.js', 'assets/modules/actions.js', 'assets/modules/navigation.js'].map(read).join('\n;');
const page = names => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Navigation</title><meta name="viewport" content="width=device-width"><style>${css} body{margin:0;background:var(--canvas)} main{padding:20px;display:grid;grid-template-columns:minmax(0,1fr);gap:36px;max-width:1040px;margin:auto}</style>
<body class="bpu" data-theme="light"><main>${names.map(n => rendered[n].map((h, i) => `<div data-demo="${n}-${i}">${h}</div>`).join('')).join('')}</main></body></html>`;
const SHOTS = process.env.SHOTS === '1' ? 'build/14-navigation/shots' : process.env.SHOTS, SHARDS = 4;

// Each session owns a context, so independent sessions can run side by side.
async function session(browser, {shard, theme}) {
  const context = await browser.newContext({reducedMotion: 'reduce', viewport: {width: 1100, height: 900}});
  const errors = [];
  await context.route('http://bauplan-ui.test/**', route => {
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
  const fresh = async () => { await p.setViewportSize({width: 1100, height: 900}); await p.goto('http://bauplan-ui.test/'); await p.addScriptTag({content: js}); await p.addScriptTag({content: js}); await frame(); };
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
      assert.equal((await s.innerText()).trim(), 'Show 2 more projects');
      await s.click(); assert.equal((await s.innerText()).trim(), 'Show fewer projects');
      assert(await demo('collapsible').getByText('Atrium house').isVisible());
    },
    async breadcrumb() {
      const b = demo('breadcrumb').locator('button'), menu = demo('breadcrumb').locator('[popover]');
      await b.focus(); await press('Enter'); assert(await menu.isVisible());
      const [x, y] = [await b.boundingBox(), await menu.boundingBox()];
      assert(Math.abs(x.x - y.x) < 2 && y.y >= x.y + x.height, 'menu sits below trigger');
      await press('Tab'); assert.equal(await focused(), 'Clients');
      await press('Escape'); assert(!await menu.isVisible()); assert.equal(await b.evaluate(e => e === document.activeElement), true);
      await b.click(); await menu.locator('a').first().click(); assert(!await menu.isVisible());
    },
    async navigation_menu() {
      const tops = demo('navigation_menu').locator('.bpu-navmenu-top'), panels = demo('navigation_menu').locator('.bpu-navmenu-panel');
      await tops.nth(0).focus(); await press('ArrowRight'); assert.equal(await focused(), 'Delivery');
      await press('ArrowLeft', 'ArrowLeft'); assert.equal(await focused(), 'Journal');
      await press('Home'); await tops.nth(0).focus(); await press('ArrowDown');
      assert(await panels.nth(0).isVisible()); assert.match(await focused(), /^Study 12/);
      await tops.nth(1).click(); assert(!await panels.nth(0).isVisible()); assert(await panels.nth(1).isVisible()); await frame();
      await p.mouse.click(5, 5); await frame(); assert.equal(await p.locator(':popover-open').count(), 0);
    },
    async navigation_menu_compact() {
      const host = demo('navigation_menu'), nav = host.locator('.bpu-navmenu'), toggle = host.locator('.bpu-navmenu-toggle'), list = host.locator('.bpu-navmenu-list');
      const tops = host.locator('.bpu-navmenu-top'), panels = host.locator('.bpu-navmenu-panel');
      const markup = () => nav.evaluate(e => [e, ...e.querySelectorAll('*')].map(x => [x.localName, ...[...x.attributes].map(a => `${a.name}=${a.value}`).sort()].join(' ')).join('\n'));
      const original = await markup();
      assert(!/ style=/.test(original), 'measuring leaves no inline style'); assert(!await toggle.isVisible());
      await tops.nth(1).focus();
      await p.setViewportSize({width: 375, height: 800}); await frame(); await frame();
      assert(await toggle.isVisible()); assert(!await list.isVisible());
      assert.equal(await toggle.evaluate(e => e === document.activeElement), true, 'focus moves to the button');
      assert.match(await toggle.innerText(), /Main navigation\s+Pricing/);
      await press('Enter'); assert(await list.isVisible()); assert.equal(await p.locator('[data-demo="navigation_menu-0"] .bpu-navmenu-panel:visible').count(), 0);
      await press('Tab'); assert.equal(await focused(), 'Create');
      await press('Enter'); assert.equal(await tops.nth(0).getAttribute('aria-expanded'), 'true'); assert(await panels.nth(0).isVisible());
      await press('ArrowDown'); assert.match(await focused(), /^Study 12/);
      await press('End'); assert.equal(await focused(), 'Journal'); await press('ArrowDown'); assert.equal(await focused(), 'Create');
      await tops.nth(1).click(); assert(!await panels.nth(0).isVisible()); assert(await panels.nth(1).isVisible());
      // Wherever the button is, the open list stays on screen and beside it.
      for (const y of [0, 380, 740]) {
        await press('Escape'); await toggle.evaluate((e, y) => { document.querySelector('main').style.padding = '1000px 20px'; scrollBy(0, e.getBoundingClientRect().top - y); }, y);
        await toggle.click(); await frame(); await frame();
        const [a, b] = [await toggle.boundingBox(), await list.boundingBox()];
        assert(b.x >= 0 && b.x + b.width <= 375 && b.y >= 0 && b.y + b.height <= 800, `on screen at ${y}`);
        assert(b.y >= a.y + a.height || b.y + b.height <= a.y, `the list covers its button at ${y}`);
      }
      await press('Escape'); assert(!await list.isVisible()); assert.equal(await toggle.evaluate(e => e === document.activeElement), true);
      await toggle.click(); await host.getByRole('link', {name: 'Journal'}).click(); assert(!await list.isVisible(), 'links close the menu');
      // Rotation while open restores the wide form exactly, with focus on a visible item.
      await toggle.click(); await tops.nth(1).focus();
      await p.setViewportSize({width: 1100, height: 900}); await frame(); await frame();
      assert.equal(await p.locator(':popover-open').count(), 0); assert.equal(await focused(), 'Delivery');
      assert.equal(await markup(), original, 'no compact state is left behind');
      // Turbo caches server markup and a morph keeps the compact form.
      await p.setViewportSize({width: 375, height: 800}); await frame(); await frame();
      const kept = await tops.nth(0).evaluate(e => !e.dispatchEvent(new CustomEvent('turbo:before-morph-attribute', {bubbles: true, cancelable: true, detail: {attributeName: 'popovertarget'}})));
      assert(kept);
      await p.evaluate(() => document.dispatchEvent(new Event('turbo:before-cache')));
      await frame(); await frame();
      assert.equal(await markup(), original, 'queued resizes must not rehydrate a pending cache snapshot');
      await p.evaluate(() => document.dispatchEvent(new Event('turbo:morph'))); assert(await toggle.isVisible());
      // A flex row shares its space: compact beside a wide sibling, a row again without it.
      await p.setViewportSize({width: 1100, height: 900}); await frame(); await frame();
      await nav.evaluate(e => { const row = document.createElement('div'); row.className = 'bpu-split'; row.style.cssText = 'flex-wrap:nowrap;width:420px'; row.innerHTML = '<div style="flex:none;width:200px">Brand</div>'; e.replaceWith(row); row.append(e); });
      await frame(); await frame(); assert(await toggle.isVisible());
      await nav.evaluate(e => { e.parentElement.style.width = '800px'; }); await frame(); await frame(); assert(!await toggle.isVisible());
    },
    async bottom_navigation() {
      const link = demo('bottom_navigation').getByRole('link', {name: /Sessions/}), acting = demo('bottom_navigation', 1);
      assert.equal(await link.getAttribute('aria-current'), 'page');
      await demo('bottom_navigation').getByRole('link').first().focus(); await press('Tab'); assert.match(await focused(), /^Sessions/);
      await p.evaluate(() => document.addEventListener('click', e => { if (e.target.closest('[data-action="click->search#open"]')) window.searched = true; }));
      await acting.getByRole('button', {name: 'Search'}).focus(); await press('Space'); assert(await p.evaluate(() => window.searched));
      assert(await acting.getByRole('button', {name: /Model archive/}).isDisabled());
      for (const width of [320, 375, 1100]) {
        await p.setViewportSize({width, height: 800}); await frame();
        const faults = await p.evaluate(() => [...document.querySelectorAll('.bpu-bottomnav-link')].filter(e => e.offsetWidth).flatMap(e => {
          const box = e.getBoundingClientRect(), badge = e.querySelector('.bpu-nav-badge'), out = [];
          if (box.width < 44 || box.height < 44) out.push(`target ${box.width}x${box.height}`);
          if (e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight) out.push(`${e.innerText} overflows`);
          if (badge && badge.scrollWidth > badge.clientWidth) out.push(`${e.innerText} clips its badge`);
          return out;
        }));
        assert.deepEqual(faults, [], `at ${width}`);
      }
      // page mode sits at the bottom of a short or long page and covers nothing.
      await p.setViewportSize({width: 375, height: 800});
      for (const tall of [100, 3000]) {
        const at = await p.evaluate(tall => {
          const bar = document.querySelector('[data-demo="bottom_navigation-0"] .bpu-bottomnav'); bar.dataset.bpuMode = 'page';
          document.querySelector('main').innerHTML = `<div style="height:${tall}px"></div><button id="last">Last</button>`; document.querySelector('main').append(bar);
          scrollTo(0, 1e6); document.querySelector('#last').focus();
          const list = bar.querySelector('ul').getBoundingClientRect(); return {gap: innerHeight - list.bottom, covered: document.querySelector('#last').getBoundingClientRect().bottom > list.top};
        }, tall);
        assert.deepEqual(at, {gap: 0, covered: false});
        await fresh();
      }
    },
    async pagination() {
      const nav = demo('pagination');
      assert(await nav.locator('ol').isVisible());
      assert.equal(await nav.locator('[aria-current]').textContent(), '6');
      await p.setViewportSize({width: 375, height: 800}); await frame();
      assert(!await nav.locator('ol').isVisible()); assert(await nav.getByText('Page 6 of 24').isVisible());
      await p.setViewportSize({width: 1100, height: 900});
      // No control may overlap, wrap or leave its row at any width, density or direction.
      const faults = await p.evaluate(async () => {
        const out = [], hosts = [...document.querySelectorAll('[data-demo^=pagination]')];
        for (const dir of ['ltr', 'rtl']) for (const density of ['compact', 'default', 'comfortable']) for (const width of [180, 240, 320, 339, 340, 375, 480, 559, 560, 640, 719, 720, 800, 919, 920, 1000]) {
          document.body.dataset.density = density;
          for (const host of hosts) {
            host.dir = dir; host.style.width = `${width}px`;
            const row = host.querySelector('.bpu-pages-row'), edge = row.getBoundingClientRect();
            const seen = [...row.querySelectorAll('.bpu-page,.bpu-pages-compact,.bpu-pages-gap')].filter(e => e.offsetWidth).map(e => [e, e.getBoundingClientRect()]);
            const at = `${host.dataset.demo} ${dir} ${density} ${width}`;
            if (seen.some(([, r]) => r.left < edge.left - 1 || r.right > edge.right + 1)) out.push(`${at} leaves row`);
            if (seen.some(([e]) => e.scrollWidth > e.clientWidth + 1)) out.push(`${at} clips text`);
            const order = seen.map(([, r]) => r).sort((a, b) => a.left - b.left);
            if (order.some((r, i) => i && r.left < order[i - 1].right - .5)) out.push(`${at} overlaps`);
            if (new Set(seen.filter(([e]) => e.matches('.bpu-page')).map(([, r]) => Math.round(r.top))).size > 1) out.push(`${at} wraps`);
          }
        }
        for (const host of hosts) { host.removeAttribute('dir'); host.style.width = ''; }
        delete document.body.dataset.density;
        return out;
      });
      assert.deepEqual(faults, []);
      // Shrink-to-fit parents still get a usable compact pager.
      assert(await nav.evaluate(e => { e.style.width = 'fit-content'; const w = e.offsetWidth; e.style.width = ''; return w; }) >= 176);
      const acting = demo('pagination', 3);
      await p.evaluate(() => document.addEventListener('click', e => { const b = e.target.closest('[data-action="click->revisions#page"]'); if (b) (window.pages ||= []).push(b.dataset.revisionsPageParam); }));
      await acting.getByRole('button', {name: 'Previous'}).focus(); await press('Enter', 'Tab', 'Tab', 'Tab', 'Space');
      assert.deepEqual(await p.evaluate(() => window.pages), ['1', '3']);
      assert.equal(await demo('pagination', 5).locator('button:not(:disabled)').count(), 0);
    },
    async actions() {
      const menu = demo('navigation_menu', 2), tops = menu.locator('.bpu-navmenu-top'), panel = menu.locator('.bpu-navmenu-panel');
      await tops.nth(0).focus(); await press('ArrowLeft'); assert.equal(await focused(), 'Shortcuts', 'arrows skip disabled items');
      await tops.nth(0).focus(); await press('ArrowDown'); assert.match(await focused(), /^Publish sheets/);
      await press('Enter'); assert(!await panel.isVisible(), 'actions close their panel');
      const side = demo('sidebar', 2), link = side.locator('a.bpu-nav-link').first(), button = side.getByRole('button', {name: 'Search'});
      const look = l => l.evaluate(e => { const s = getComputedStyle(e); return [s.fontSize, s.fontFamily, s.textAlign, s.borderTopWidth, s.paddingLeft, e.offsetHeight, e.offsetWidth]; });
      assert.deepEqual(await look(button), await look(link), 'actions match links');
      await p.setViewportSize({width: 375, height: 800}); await frame();
      await side.locator('[data-bpu-toggle=drawer]').click(); await button.click();
      assert(!await side.locator('.bpu-sidebar-panel').isVisible(), 'actions close the drawer');
      await p.setViewportSize({width: 1100, height: 900});
    },
    async sidebar() {
      const root = demo('sidebar').locator('.bpu-sidebar'), panel = root.locator('.bpu-sidebar-panel'), rail = root.locator('[data-bpu-toggle=rail]');
      await root.evaluate(e => e.addEventListener('bauplan-ui:change', x => (window.heard ||= []).push(x.detail)));
      const wide = (await panel.boundingBox()).width;
      await rail.focus(); await press('Enter');
      assert((await panel.boundingBox()).width < 80 && wide > 200); assert.equal(await rail.getAttribute('aria-expanded'), 'false');
      assert.equal(await root.getByRole('link', {name: 'Overview'}).getAttribute('title'), 'Overview');
      await root.locator('summary').click(); assert.equal(await rail.getAttribute('aria-expanded'), 'true');
      assert(await root.getByRole('link', {name: 'Drawings', exact: true}).isVisible());
      assert.deepEqual(await p.evaluate(() => window.heard), [{component: 'sidebar', collapsed: true}, {component: 'sidebar', collapsed: false}]);
      await p.setViewportSize({width: 375, height: 800}); await frame();
      const drawer = root.locator('[data-bpu-toggle=drawer]');
      assert(!await panel.isVisible()); await drawer.focus(); await press('Enter'); assert(await panel.isVisible());
      await press('Tab'); assert(await panel.evaluate(e => e.contains(document.activeElement)));
      await press('Escape'); assert(!await panel.isVisible());
      await drawer.click(); await p.setViewportSize({width: 1100, height: 900});
      await until(() => !document.querySelector(':popover-open')); assert(await panel.isVisible());
    },
    async sidebar_room() {
      // The column appears only when main keeps its promised width, and never costs a card column.
      const measure = (content, width) => p.evaluate(async ([content, width]) => {
        const host = document.querySelector('[data-demo="sidebar-0"]'), root = host.querySelector('.bpu-sidebar');
        const area = root.querySelector('.bpu-sidebar-content');
        if (!area.querySelector('[data-columns="3"]')) area.innerHTML = '<div class="bpu-grid" data-columns="3"><div>1</div><div>2</div><div>3</div></div>';
        document.querySelector('main').style.maxWidth = 'none'; host.style.width = `${width}px`; root.dataset.bpuContent = content;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        return {inline: getComputedStyle(root.querySelector('.bpu-sidebar-panel')).display !== 'none', main: root.querySelector('.bpu-sidebar-main').offsetWidth, cards: getComputedStyle(area.firstChild).gridTemplateColumns.split(' ').length};
      }, [content, width]);
      await p.setViewportSize({width: 1400, height: 900});
      for (const density of ['compact', 'default', 'comfortable']) {
        await p.evaluate(d => document.body.dataset.density = d, density);
        for (const width of [721, 722, 800, 993, 994, 1100]) assert.deepEqual(await measure('wide', width).then(({inline, cards}) => ({inline, cards})), {inline: width >= 994, cards: 3}, `${density} ${width}`);
      }
      assert((await measure('wide', 994)).main >= 748);
      assert.equal((await measure('compact', 721)).inline, false);
      assert.deepEqual(await measure('compact', 722).then(({inline, main}) => ({inline, main})), {inline: true, main: 476});
      // Crossing the threshold never strands keyboard focus on a hidden control.
      const root = demo('sidebar').locator('.bpu-sidebar'), drawer = root.locator('[data-bpu-toggle=drawer]'), rail = root.locator('[data-bpu-toggle=rail]');
      const has = l => l.evaluate(e => e === document.activeElement);
      await measure('wide', 1100); await rail.focus(); await measure('wide', 800); assert(await has(drawer));
      await measure('wide', 1100); assert(await has(rail));
      await root.getByRole('link', {name: 'Overview'}).focus(); await measure('wide', 800); assert(await has(drawer));
      await press('Enter'); await root.getByRole('link', {name: 'Overview'}).focus(); await measure('wide', 1100);
      assert.equal(await p.locator(':popover-open').count(), 0); assert(await has(root.getByRole('link', {name: 'Overview'})), 'focus stays in the inline column');
    },
    async sidebar_primary() {
      const root = demo('sidebar', 3).locator('.bpu-sidebar'), bar = root.locator('.bpu-bottomnav');
      assert(!await bar.isVisible(), 'the column replaces the bar');
      await p.setViewportSize({width: 375, height: 800}); await frame();
      assert.deepEqual(await bar.getByRole('link').allInnerTexts().then(x => x.map(t => t.split('\n')[0])), ['Overview', 'Sessions', 'Library', 'Calendar']);
      // As a page, the bar stays on screen and focused content scrolls clear of it.
      await root.evaluate(e => { e.dataset.bpuMode = 'page'; e.querySelector('.bpu-bottomnav').dataset.bpuMode = 'page'; const c = e.querySelector('.bpu-sidebar-content');
        c.innerHTML = Array.from({length: 40}, (_, i) => `<button class="probe">Row ${i}</button>`).join(''); document.body.replaceChildren(e); scrollTo(0, 0); });
      await frame();
      const faults = await p.evaluate(() => [...document.querySelectorAll('.probe')].filter(e => { e.focus(); return e.getBoundingClientRect().bottom > document.querySelector('.bpu-bottomnav').getBoundingClientRect().top; }).length);
      assert.equal(faults, 0); assert.equal(await p.evaluate(() => Math.round(document.querySelector('.bpu-bottomnav').getBoundingClientRect().bottom)), 800);
    },
    async tabs_scroll() {
      const host = demo('tabs', 3), list = host.getByRole('tablist'), tabs = host.getByRole('tab');
      const more = () => list.getAttribute('data-bpu-more');
      assert.equal(await more(), null);
      await p.setViewportSize({width: 375, height: 800}); await frame(); await frame();
      assert.equal(await more(), 'both', 'the initial tab is in view, between two cues');
      const seen = i => tabs.nth(i).evaluate(e => { const a = e.getBoundingClientRect(), b = e.parentElement.getBoundingClientRect(); return a.left >= b.left - 1 && a.right <= b.right + 1; });
      assert(await seen(2));
      await tabs.nth(2).focus(); await press('Home'); await frame(); assert.equal(await more(), 'right'); assert(await seen(0));
      await press('End'); await frame(); assert.equal(await more(), 'left'); assert(await seen(6));
      await host.evaluate(e => e.dir = 'rtl'); await list.evaluate(e => e.scrollLeft = 0); await frame(); await frame(); assert.equal(await more(), 'left');
      await press('End'); await list.evaluate(e => e.scrollLeft = -1e4); await frame(); await frame(); assert.equal(await more(), 'right');
      await p.setViewportSize({width: 1100, height: 900}); await frame(); await frame(); assert.equal(await more(), null);
    },
    async tabs_vertical() {
      const host = demo('tabs', 2), list = host.getByRole('tablist'), tabs = host.getByRole('tab'), panel = host.getByRole('tabpanel');
      assert.equal(await list.getAttribute('aria-orientation'), 'vertical');
      await p.setViewportSize({width: 375, height: 800}); await frame(); await frame();
      assert.equal(await list.getAttribute('aria-orientation'), null);
      const [a, b, c] = [await list.boundingBox(), await panel.boundingBox(), await host.boundingBox()];
      assert(b.y >= a.y + a.height && Math.abs(b.width - c.width) < 1, 'the panel uses the full width');
      await tabs.nth(0).focus(); await press('ArrowRight'); assert.equal(await focused(), 'Team'); await press('ArrowDown'); assert.equal(await focused(), 'Team');
      await p.setViewportSize({width: 1100, height: 900}); await frame(); await frame();
      assert.equal(await list.getAttribute('aria-orientation'), 'vertical'); await press('ArrowDown'); assert.equal(await focused(), 'Alerts');
    },
    async tabs() {
      const tabs = demo('tabs').getByRole('tab'), panel = () => demo('tabs').getByRole('tabpanel').innerText();
      await tabs.nth(0).focus(); await press('ArrowRight'); assert.match(await panel(), /Maya Chen/); assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true');
      await press('End'); assert.match(await focused(), /Session notes/); await press('ArrowRight'); assert.match(await focused(), /^Drawings/);
      await p.evaluate(() => { document.querySelectorAll('[data-demo="tabs-0"] [role=tab]')[1].addEventListener('click', () => window.loaded = true); });
      await press('ArrowRight'); assert(await p.evaluate(() => window.loaded), 'keyboard selection runs tab actions');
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
      assert(await p.evaluate(() => document.activeElement.matches('.bpu-carousel-track')), 'focus is not stranded');
      await press('Home'); await reads('1–3 of 5'); await press('ArrowRight'); await reads('2–4 of 5');
      await c.evaluate(e => e.dir = 'rtl'); await c.locator('.bpu-carousel-track').evaluate(e => e.scrollLeft = 0); await reads('1–3 of 5');
      await next.click(); await reads('2–4 of 5');
    },
    async resizable() {
      const c = demo('resizable'), h = c.getByRole('separator'), now = async () => +await h.getAttribute('aria-valuenow');
      await h.focus(); await press('ArrowRight'); assert.equal(await now(), 42); await press('Shift+ArrowLeft'); assert.equal(await now(), 32);
      await press('End'); assert.equal(await now(), 70); await press('Home'); assert.equal(await now(), 25);
      const frameBox = await c.locator('.bpu-resizable-frame').boundingBox(), box = await h.boundingBox();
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
      const box = await demo('aspect_ratio').locator('.bpu-ratio-box').boundingBox(); assert(Math.abs(box.width / box.height - 16 / 9) < .02);
      const img = await demo('aspect_ratio').locator('img').boundingBox(); assert(Math.abs(img.height - box.height) < 1);
    },
    async turbo_lifecycle() {
      // Streams insert after load; cache closes top-layer UI; morph keeps browser-owned state.
      await p.evaluate(() => { const c = document.querySelector('[data-demo="carousel-0"]'), copy = c.cloneNode(true); copy.dataset.demo = 'copy'; copy.querySelector('[role=status]').textContent = '?'; c.replaceWith(copy); });
      await until(() => document.querySelector('[data-demo=copy] [role=status]').textContent === '1–3 of 5');
      await demo('breadcrumb').locator('button').click();
      await p.evaluate(() => document.dispatchEvent(new Event('turbo:before-cache'))); assert.equal(await p.locator(':popover-open').count(), 0);
      const kept = (sel, attributeName) => p.evaluate(([s, a]) => !document.querySelector(s).dispatchEvent(new CustomEvent('turbo:before-morph-attribute', {bubbles: true, cancelable: true, detail: {attributeName: a}})), [sel, attributeName]);
      assert(await kept('.bpu-tab', 'aria-selected')); assert(await kept('.bpu-disclosure', 'open')); assert(!await kept('.bpu-tab', 'class'));
      await p.evaluate(() => { document.querySelector('[data-demo="tabs-0"] [aria-selected=true]').disabled = true; document.dispatchEvent(new Event('turbo:morph')); });
      assert.match(await demo('tabs').getByRole('tabpanel').innerText(), /project lead/);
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
      await demo('navigation_menu').locator('.bpu-navmenu-top').first().click(); await frame(); await audit(`${theme} flyout`);
      if (SHOTS) { await demo('navigation_menu').scrollIntoViewIfNeeded(); await frame(); await p.screenshot({path: `${SHOTS}/${theme}-menu.png`}); }
      await p.keyboard.press('Escape');
      await p.setViewportSize({width: 375, height: 800}); await frame();
      await demo('sidebar').locator('[data-bpu-toggle=drawer]').click(); await frame(); await audit(`${theme} drawer`);
      if (SHOTS) await p.screenshot({path: `${SHOTS}/${theme}-drawer.png`});
      await p.keyboard.press('Escape');
      await demo('navigation_menu').locator('.bpu-navmenu-toggle').click(); await demo('navigation_menu').locator('.bpu-navmenu-top').first().click(); await frame(); await audit(`${theme} compact menu`);
      if (SHOTS) await p.screenshot({path: `${SHOTS}/${theme}-compact-menu.png`});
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
