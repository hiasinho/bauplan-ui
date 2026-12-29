// ENGINE=chromium|firefox|webkit SHOTS=1 node test/modules/sidebar_slots.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const shots = process.env.SHOTS_DIR || path.join(root, 'build/210-sidebar-slots/shots');
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  menu = lambda do |name|
    {ui: :dropdown_menu, trigger: {ui: :button, label: "Actions for #{name}", icon: :ellipsis, icon_only: true, variant: :ghost, size: :sm},
     items: [{label: 'Project settings', href: '#settings'}, {label: 'Pin project', action: 'projects#pin'}, {label: 'Rename project', dialog: 'rename'}]}
  end
  long = 'Riverside community library and west courtyard extension'
  tree = {ui: :app_shell, id: 'shell', label: 'Portfolio navigation', brand: {title: 'North Atelier', icon: :layers, href: '#home'},
    switcher: {ui: :dropdown_menu, trigger: {ui: :button, label: 'Civic portfolio', accessible_label: 'Switch from Civic portfolio',
        icon: :folder, trailing: 'chevrons-up-down'}, items: [
      {label: 'Civic portfolio', detail: '12 projects', href: '#civic', current: true},
      {label: 'Housing portfolio', detail: '8 projects', href: '#housing'}]},
    groups: [{label: 'Projects', links: [
      {label: 'West studio', icon: :pencil, href: '#west', current: true, primary: true, trailing: menu.('West studio')},
      {label: long, icon: :library, href: '#library', badge: '128', trailing: menu.(long)},
      {label: 'Calendar', icon: 'calendar-days', href: '#calendar', primary: true,
       trailing: {ui: :popover, title: 'Hours', trigger: {ui: :button, label: 'Hours', icon: :clock, icon_only: true, size: :sm},
         children: [{ui: :chart, label: 'Weekly hours', labels: %w[M T], series: [{name: 'North', values: [1,2]}, {name: 'South', values: [2,3]}]}]}},
      {label: 'Archive', icon: :folder, links: [{label: 'Garden court', href: '#garden'}]}]},
      {label: 'Studio', links: %w[Drawings Materials Models Clients Visits].map { |name| {label: name, icon: :file, href: "##{name}"} }}],
    footer: [{ui: :button, label: 'Studio settings', icon: 'settings-2'}],
    main: [{ui: :text, text: 'West studio', role: :title},
      {ui: :dialog, id: 'rename', title: 'Rename project', open: false, children: [{ui: :input, label: 'Name', name: 'name'}]}]}
  puts JSON.generate(html: BauplanUI.render(tree), css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));

async function check(browser, {phone, theme, dir}) {
  const page = await browser.newPage({viewport: phone ? {width: 360, height: 740} : {width: 1200, height: 760}, hasTouch: phone,
    isMobile: phone && engine !== 'firefox', colorScheme: theme, reducedMotion: 'reduce'});
  page.setDefaultTimeout(5000);
  const tag = `${engine}-${phone ? 'phone' : 'desktop'}-${theme}-${dir}`;
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const shot = name => process.env.SHOTS && page.screenshot({path: path.join(shots, `${tag}-${name}.png`), animations: 'disabled'});
  const activate = target => phone ? target.tap() : target.click();
  const focused = target => target.and(page.locator(':focus')).waitFor();
  const tab = engine === 'webkit' ? 'Alt+Tab' : 'Tab';
  try {
    await page.setContent(`<!doctype html><html lang="en" dir="${dir}"><title>Projects</title><meta name="viewport" content="width=device-width">
      <style>${fixture.css}</style><body class="bpu" data-theme="${theme}">${fixture.html}</body></html>`);
    await page.addScriptTag({path: path.join(root, 'node_modules/axe-core/axe.min.js')});
    await page.addScriptTag({content: fixture.js});
    const shell = page.locator('#shell'), panel = shell.locator('.bpu-sidebar-panel'), nav = panel.locator('> nav');
    const drawer = shell.locator('[data-bpu-toggle=drawer]'), rail = shell.locator('[data-bpu-toggle=rail]');
    const switcher = panel.getByRole('button', {name: 'Switch from Civic portfolio'});
    const west = nav.getByRole('link', {name: 'West studio', exact: true});
    const actions = nav.getByRole('button', {name: 'Actions for West studio'});
    const portfolios = panel.getByRole('menu', {name: 'Civic portfolio'}), menu = panel.getByRole('menu', {name: 'Actions for West studio'});
    const fits = target => target.evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
        el.contains(document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2));
    });
    const audit = async state => {
      const issues = await page.evaluate(async () => (await axe.run(document, {runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']})).violations
        .map(({id, nodes}) => [id, nodes[0].html]));
      assert.deepEqual(issues, [], `${tag} ${state}`);
    };

    assert.equal(await page.evaluate(() => {
      const ids = [...document.querySelectorAll('[id]')].map(el => el.id);
      return ids.length - new Set(ids).size;
    }), 0, 'IDs are unique');
    if (phone) {
      const bar = page.getByRole('navigation', {name: 'Portfolio navigation shortcuts'});
      assert.equal(await bar.getByRole('link').count(), 2);
      assert.equal(await bar.getByRole('button').count(), 0, 'the bottom bar does not repeat the menu');
      await drawer.tap();
    }
    await panel.waitFor();
    await shot('open');
    await audit('open');

    // The controls stay above the scrolling links, and every row keeps its link and menu apart.
    assert(await nav.evaluate(el => el.previousElementSibling.matches('.bpu-sidebar-switcher')));
    for (const row of await nav.locator('.bpu-sidebar-row').all()) {
      assert(await row.evaluate((el, touch) => {
        const [a, b] = [...el.children].map(child => child.getBoundingClientRect()), box = el.getBoundingClientRect();
        const apart = getComputedStyle(el).direction === 'rtl' ? b.right <= a.left : a.right <= b.left;
        return apart && b.left >= box.left - 1 && b.right <= box.right + 1 && el.scrollWidth <= el.clientWidth + 1 &&
          (!touch || Math.min(a.height, b.height, b.width) >= 44);
      }, phone), `${tag}: separate targets`);
    }

    // Link, then its menu, then the next link.
    await west.focus();
    await page.keyboard.press(tab);
    await focused(actions);
    assert(await actions.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'));
    await shot('focus');
    await page.keyboard.press('Enter');
    await focused(menu.getByRole('menuitem').first());
    assert(await fits(menu), 'the menu is on top and in view');
    await shot('row-menu');
    await audit('row menu');
    await page.keyboard.press('Escape');
    await focused(actions);
    assert(!await menu.isVisible());
    assert(await panel.isVisible(), 'Escape closes the menu before the drawer');

    await activate(actions);
    await menu.getByRole('menuitem', {name: 'Pin project'}).press('Enter');
    await focused(actions);
    assert(await panel.isVisible(), 'an action keeps the drawer and returns to its button');

    // The modal hides a phone drawer, but not the inline sidebar.
    await activate(actions);
    await menu.getByRole('menuitem', {name: 'Rename project'}).press('Enter');
    await page.getByRole('dialog', {name: 'Rename project'}).waitFor();
    await shot('rename');
    await page.keyboard.press('Escape');
    await focused(phone ? drawer : actions);
    if (phone) await drawer.tap();

    await activate(nav.getByRole('button', {name: 'Hours'}));
    const legend = nav.locator('.bpu-viz-legend');
    await legend.waitFor();
    assert.equal(await legend.evaluate(el => getComputedStyle(el).display), 'flex', 'sidebar lists must not restyle a chart legend');
    await shot('chart');
    await page.keyboard.press('Escape');

    await activate(switcher);
    assert(!await menu.isVisible());
    assert(await fits(portfolios));
    assert.deepEqual(await portfolios.locator('[aria-current=page]').evaluateAll(all => all.map(el => el.getAttribute('href'))), ['#civic']);
    await shot('switcher');
    await audit('switcher');
    await activate(portfolios.getByRole('menuitem', {name: /Housing/}));
    await page.waitForFunction(() => location.hash === '#housing');
    assert(!await portfolios.isVisible());

    if (phone) {
      assert(!await panel.isVisible(), 'navigation closes the drawer');
      await focused(drawer);
      // A tap outside dismisses both layers and leaves nothing marked open.
      await drawer.tap();
      await actions.tap();
      await menu.waitFor();
      await page.touchscreen.tap(dir === 'rtl' ? 8 : 352, 700);
      await panel.waitFor({state: 'hidden'});
      assert(!await menu.isVisible());
      assert.equal(await nav.locator('[aria-expanded=true]').count(), 0);
      // Landscape: the last link and the footer can still be reached.
      await page.setViewportSize({width: 640, height: 280});
      await drawer.tap();
      for (const target of [nav.getByRole('link', {name: 'Visits'}), panel.getByRole('button', {name: 'Studio settings'}), switcher]) {
        await target.scrollIntoViewIfNeeded();
        assert(await fits(target), `${tag}: reachable in a short drawer`);
      }
      await shot('short');
    } else {
      // The rail shows icons only. Its toggle always brings the controls back.
      await rail.focus();
      await page.keyboard.press('Enter');
      assert(await west.isVisible());
      assert(!await switcher.isVisible() && !await actions.isVisible(), 'the rail drops both slots');
      assert(await nav.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await shot('rail');
      await audit('rail');
      await west.focus();
      await page.keyboard.press(tab);
      await focused(nav.locator('> ul').first().locator('> li').nth(1).locator('> a'));
      assert(await rail.isVisible());
      await rail.press('Enter');
      assert(await switcher.isVisible() && await actions.isVisible());

      // Crossing into the drawer closes the menu. Narrow, the collapsed setting does not apply.
      await rail.press('Enter');
      await rail.press('Enter');
      await actions.press('Enter');
      await menu.waitFor();
      await page.setViewportSize({width: 700, height: 760});
      await focused(drawer);
      assert.equal(await nav.locator('[aria-expanded=true]').count(), 0);
      await shell.evaluate(el => { el.dataset.bpuCollapsed = 'true'; });
      await drawer.press('Enter');
      assert(await switcher.isVisible() && await actions.isVisible());
      // An active menu loses its entire row control when the collapsed rail returns.
      await actions.press('Enter');
      await menu.waitFor();
      await page.setViewportSize({width: 1320, height: 760});
      await focused(rail);
      assert.equal(await panel.locator(':popover-open, [aria-expanded=true]').count(), 0);
      await shot('rail-restored');
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no horizontal overflow');
    assert.deepEqual(errors, []);
  } catch (error) {
    error.message = `${tag}: ${error.message}`;
    throw error;
  } finally { await page.close(); }
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) {
      await check(browser, {phone, theme: 'light', dir: 'ltr'});
      await check(browser, {phone, theme: 'dark', dir: 'rtl'});
    }
  } finally { await browser.close(); }
  console.log(`sidebar_slots: menus, drawer, rail, focus and RTL passed (${engine})`);
})().catch(error => { console.error(error); process.exitCode = 1; });
