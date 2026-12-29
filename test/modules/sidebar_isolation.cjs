// ENGINE=chromium|firefox|webkit SHOTS=1 node test/modules/sidebar_isolation.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const engine = process.env.ENGINE || 'chromium';
const root = path.resolve(__dirname, '../..');
const shotsDir = process.env.SHOTS_DIR || path.join(root, 'build/27-sidebar/shots');

const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  require 'json'

  BauplanUI.register :native_note, kind: :content, required: {summary: :text}, optional: BauplanUI::BASE.merge(open: :bool) do |n|
    details(**attrs(n), open: n[:open] ? true : nil) do
      summary { plain n[:summary] }
      ul do
        li { plain 'Check north facade elevations' }
        li { plain 'Verify daylight factor on level 2' }
      end
    end
  end

  BauplanUI.register :footer_list, kind: :content, optional: BauplanUI::BASE do |n|
    ul(**attrs(n)) do
      li { plain 'Studio notes' }
      li { plain 'Rev 2' }
    end
  end

  nested_shell = {
    ui: :app_shell, id: 'nested-shell', mode: :embedded, content: :compact,
    brand: {title: 'Archive wing', icon: :folder},
    label: 'Archive navigation',
    groups: [{
      label: 'Records',
      links: [
        {label: 'Drawings', icon: :file, href: '#nested-drawings', current: true},
        {label: 'Revisions', icon: :layers, open: true, links: [
          {label: 'Issue A', href: '#issue-a'},
          {label: 'Issue B', href: '#issue-b'}
        ]},
        {label: 'Minutes', icon: :calendar, open: false, links: [
          {label: 'Week 42', href: '#week-42'}
        ]}
      ]
    }],
    main: [
      {ui: :native_note, id: 'nested-native-closed', summary: 'Nested native details (closed)'},
      {ui: :native_note, id: 'nested-native-open', summary: 'Nested native details (open)', open: true}
    ]
  }

  mixed_dir = {
    ui: :direction, id: 'mixed-dir-box', dir: :ltr, children: [
      {ui: :breadcrumb, id: 'mixed-crumbs', items: [{label: 'Studio', href: '#studio'}, {label: 'Plans', href: '#plans'}, {label: 'North'}]}
    ]
  }

  shell = {
    ui: :app_shell, id: 'outer-shell', mode: :page, content: :wide,
    brand: {title: 'West studio', detail: 'Architecture', icon: :box},
    label: 'Studio navigation',
    groups: [{
      label: 'Workspace',
      links: [
        {label: 'Overview', icon: 'layout-grid', href: '#overview', primary: true, current: true},
        {label: 'Projects', icon: :folder, badge: '3', open: true, links: [
          {label: 'Atrium house', href: '#atrium'},
          {label: 'Courtyard wing', href: '#courtyard'}
        ]},
        {label: 'Schedules', icon: :calendar, open: false, links: [
          {label: 'Site visits', href: '#visits'}
        ]},
        {label: 'Library', icon: :library, href: '#library', primary: true}
      ]
    }],
    footer: [
      {ui: :footer_list, id: 'footer-native-list'},
      {ui: :native_note, id: 'footer-details', summary: 'Footer details'}
    ],
    main: [
      {ui: :native_note, id: 'main-native-closed', summary: 'Native details (closed)'},
      {ui: :native_note, id: 'main-native-open', summary: 'Native details (open)', open: true},
      {ui: :chart, id: 'main-chart', label: 'Daylight hours', labels: %w[Mon Tue], series: [{name: 'North', values: [6, 8]}]},
      {ui: :accordion, id: 'main-accordion', items: [
        {title: 'Closed section', children: [{ui: :text, text: 'Hidden body'}]},
        {title: 'Open section', open: true, children: [{ui: :text, text: 'Visible body'}]}
      ]},
      {ui: :collapsible, id: 'main-collapsible', label: 'Show notes', open_label: 'Hide notes', open: true,
       children: [{ui: :text, text: 'Collapsible body'}]},
      nested_shell,
      mixed_dir
    ]
  }

  base_closed = BauplanUI.render({ui: :native_note, id: 'baseline-closed', summary: 'Baseline closed'}, scope: 'base-c')
  base_open = BauplanUI.render({ui: :native_note, id: 'baseline-open', summary: 'Baseline open', open: true}, scope: 'base-o')
  html = BauplanUI.render(shell, scope: 'shell')
  puts JSON.generate(html: html, base_closed: base_closed, base_open: base_open, css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024}));

const MATRIX = {
  ltrClosed: 'matrix(1, 0, 0, 1, 0, 0)',
  ltrOpen: 'matrix(0, 1, -1, 0, 0, 0)',
  rtlClosed: 'matrix(-1, 0, 0, 1, 0, 0)',
  rtlOpen: 'matrix(0, 1, 1, 0, 0, 0)',
  flip180: 'matrix(-1, 0, 0, -1, 0, 0)'
};

function approxMatrix(actual, expected, label) {
  const parse = m => m.match(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi).map(Number);
  assert.match(actual, /^matrix\(/, `${label}: expected matrix transform, got ${actual}`);
  const a = parse(actual), b = parse(expected);
  assert.equal(a.length, b.length, `${label}: ${actual} vs ${expected}`);
  for (let i = 0; i < b.length; i++) {
    assert(Math.abs(a[i] - b[i]) < 1e-4, `${label}: expected ${expected}, got ${actual}`);
  }
}

async function frame(page) {
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectStyle(page, selector) {
  return page.locator(selector).evaluate(el => {
    const cs = getComputedStyle(el);
    const marker = getComputedStyle(el, '::-webkit-details-marker').display;
    return {
      listStyleType: cs.listStyleType,
      display: cs.display,
      cursor: cs.cursor,
      borderInlineStartWidth: cs.borderInlineStartWidth,
      marginInlineStart: cs.marginInlineStart,
      paddingInlineStart: cs.paddingInlineStart,
      transform: cs.transform,
      width: cs.width,
      marker
    };
  });
}

async function checkDirection(page, {phone, theme, dir, shot}) {
  const tag = `${engine}-${phone ? 'phone' : 'desktop'}-${theme}-${dir}`;
  const activate = locator => phone ? locator.tap() : locator.click();

  await page.evaluate(d => {
    document.documentElement.dir = d;
    document.getElementById('nested-shell').removeAttribute('dir');
  }, dir);
  await frame(page);

  const rtl = dir === 'rtl';
  const expectedClosed = rtl ? MATRIX.rtlClosed : MATRIX.ltrClosed;
  const expectedOpen = rtl ? MATRIX.rtlOpen : MATRIX.ltrOpen;
  const expectedToggle = rtl ? MATRIX.rtlClosed : MATRIX.ltrClosed;

  // 1. Native <details> in main, nested shell, chart, and footer keep native markers and clean lists.
  const baseClosed = await inspectStyle(page, '#baseline-closed > summary');
  const baseOpen = await inspectStyle(page, '#baseline-open > summary');
  const baseUl = await inspectStyle(page, '#baseline-open > ul');
  assert.notEqual(baseClosed.listStyleType, 'none', `${tag}: baseline closed marker`);
  assert.notEqual(baseOpen.listStyleType, 'none', `${tag}: baseline open marker`);

  for (const [id, open] of [
    ['main-native-closed', false],
    ['main-native-open', true],
    ['nested-native-closed', false],
    ['nested-native-open', true]
  ]) {
    const summary = await inspectStyle(page, `#${id} > summary`);
    const ul = await inspectStyle(page, `#${id} > ul`);
    const expected = open ? baseOpen : baseClosed;
    assert.equal(summary.listStyleType, expected.listStyleType, `${tag}: #${id} summary keeps native marker`);
    assert.equal(summary.display, expected.display, `${tag}: #${id} summary keeps display`);
    assert.equal(summary.cursor, expected.cursor, `${tag}: #${id} summary keeps native cursor`);
    assert.notEqual(summary.marker, 'none', `${tag}: #${id} keeps ::-webkit-details-marker`);
    assert.equal(ul.borderInlineStartWidth, '0px', `${tag}: #${id} ul has no sidebar border`);
    assert.equal(ul.listStyleType, baseUl.listStyleType, `${tag}: #${id} ul keeps list style`);
    assert.equal(ul.marginInlineStart, baseUl.marginInlineStart, `${tag}: #${id} ul keeps margin`);
    assert.equal(ul.paddingInlineStart, baseUl.paddingInlineStart, `${tag}: #${id} ul keeps padding`);
  }

  // Footer list inside .bpu-sidebar-foot is not reset by sidebar nav list styles.
  const footerUl = await inspectStyle(page, '#footer-native-list');
  assert.equal(footerUl.listStyleType, baseUl.listStyleType, `${tag}: footer ul keeps list style`);
  assert.equal(footerUl.display, baseUl.display, `${tag}: footer ul is not forced into nav grid`);

  // Chart data disclosure relies on native marker too.
  const chartSummary = await inspectStyle(page, '#main-chart .bpu-viz-data > summary');
  assert.equal(chartSummary.listStyleType, baseClosed.listStyleType, `${tag}: chart summary keeps native marker`);
  assert.equal(chartSummary.display, baseClosed.display, tag);
  assert.notEqual(chartSummary.marker, 'none', `${tag}: chart summary keeps webkit marker`);

  // 2. BauplanUI accordion and collapsible inside main keep their own icon sizes and transforms.
  const accClosed = await inspectStyle(page, '#main-accordion .bpu-disclosure:not([open]) > summary > .bpu-disclosure-row > .bpu-icon:last-of-type');
  const accOpen = await inspectStyle(page, '#main-accordion .bpu-disclosure[open] > summary > .bpu-disclosure-row > .bpu-icon:last-of-type');
  assert.equal(accClosed.width, '16px', `${tag}: accordion closed icon stays 16px`);
  assert.equal(accClosed.transform, 'none', `${tag}: accordion closed icon has no sidebar transform`);
  assert.equal(accOpen.width, '16px', `${tag}: accordion open icon stays 16px`);
  approxMatrix(accOpen.transform, MATRIX.flip180, `${tag}: accordion open icon rotates 180deg`);

  const colOpen = await inspectStyle(page, '#main-collapsible details[open] > summary > .bpu-icon:last-of-type');
  assert.equal(colOpen.width, '16px', `${tag}: collapsible icon stays 16px`);
  assert.equal(colOpen.transform, 'none', `${tag}: collapsible icon does not rotate sideways`);

  // 3. Sidebar-owned disclosures and toggles keep their library styling and directional arrows.
  const outerNavSummaryOpen = '#outer-shell > .bpu-sidebar-frame > .bpu-sidebar-panel > nav details[open] > summary.bpu-nav-link';
  const outerNavSummaryClosed = '#outer-shell > .bpu-sidebar-frame > .bpu-sidebar-panel > nav details:not([open]) > summary.bpu-nav-link';
  const nestedNavSummaryOpen = '#nested-shell > .bpu-sidebar-frame > .bpu-sidebar-panel > nav details[open] > summary.bpu-nav-link';
  const nestedNavSummaryClosed = '#nested-shell > .bpu-sidebar-frame > .bpu-sidebar-panel > nav details:not([open]) > summary.bpu-nav-link';

  const checkSidebarNav = async (label, openSel, closedSel, expOpen, expClosed, {hasBadge = false} = {}) => {
    for (const [state, sel, open] of [['open', openSel, true], ['closed', closedSel, false]]) {
      const sum = await inspectStyle(page, sel);
      const arrow = await inspectStyle(page, `${sel} > .bpu-icon:last-child`);
      const list = await inspectStyle(page, `${sel} + ul`);
      assert.equal(sum.listStyleType, 'none', `${tag}: ${label} ${state} sidebar summary hides native marker`);
      assert.equal(sum.cursor, 'pointer', `${tag}: ${label} ${state} sidebar summary has pointer cursor`);
      assert.equal(arrow.width, '14px', `${tag}: ${label} ${state} sidebar chevron is 14px`);
      approxMatrix(arrow.transform, open ? expOpen : expClosed, `${tag}: ${label} ${state} sidebar chevron orientation`);
      assert.equal(list.borderInlineStartWidth, '1px', `${tag}: ${label} ${state} sidebar sublist keeps guide border`);
      assert.equal(list.listStyleType, 'none', `${tag}: ${label} ${state} sidebar sublist hides bullets`);
    }
    if (hasBadge) {
      const badgedArrow = await inspectStyle(page, `${openSel} > .bpu-icon:last-child`);
      const plainArrow = await inspectStyle(page, `${closedSel} > .bpu-icon:last-child`);
      assert.equal(badgedArrow.marginInlineStart, '0px', `${tag}: badge sits flush beside chevron`);
      assert.notEqual(plainArrow.marginInlineStart, '0px', `${tag}: unbadged chevron pushes to inline end`);
    }
  };

  if (!phone) {
    await checkSidebarNav('outer', outerNavSummaryOpen, outerNavSummaryClosed, expectedOpen, expectedClosed, {hasBadge: true});
    await checkSidebarNav('nested', nestedNavSummaryOpen, nestedNavSummaryClosed, expectedOpen, expectedClosed);
    // Rail toggle icons flip in RTL and stay upright in LTR.
    const outerRailIcon = await inspectStyle(page, '#outer-shell > .bpu-sidebar-frame > .bpu-sidebar-main > .bpu-sidebar-bar > [data-bpu-toggle=rail] > .bpu-icon');
    const nestedRailIcon = await inspectStyle(page, '#nested-shell > .bpu-sidebar-frame > .bpu-sidebar-main > .bpu-sidebar-bar > [data-bpu-toggle=rail] > .bpu-icon');
    approxMatrix(outerRailIcon.transform, expectedToggle, `${tag}: outer rail toggle orientation`);
    approxMatrix(nestedRailIcon.transform, expectedToggle, `${tag}: nested rail toggle orientation`);
  } else {
    const outerDrawerIcon = await inspectStyle(page, '#outer-shell > .bpu-sidebar-frame > .bpu-sidebar-main > .bpu-sidebar-bar > [data-bpu-toggle=drawer] > .bpu-icon');
    const nestedDrawerIcon = await inspectStyle(page, '#nested-shell > .bpu-sidebar-frame > .bpu-sidebar-main > .bpu-sidebar-bar > [data-bpu-toggle=drawer] > .bpu-icon');
    approxMatrix(outerDrawerIcon.transform, expectedToggle, `${tag}: outer drawer toggle orientation`);
    approxMatrix(nestedDrawerIcon.transform, expectedToggle, `${tag}: nested drawer toggle orientation`);
  }

  // 4. Native <details> toggling in main and nested shell works without interfering with sidebars.
  const mainClosed = page.locator('#main-native-closed');
  await activate(mainClosed.locator('> summary'));
  await frame(page);
  assert.equal(await mainClosed.evaluate(el => el.open), true, `${tag}: main native details opens`);
  assert.equal((await inspectStyle(page, '#main-native-closed > summary')).listStyleType, baseOpen.listStyleType);
  await mainClosed.locator('> summary').focus();
  await page.keyboard.press('Enter');
  await frame(page);
  assert.equal(await mainClosed.evaluate(el => el.open), false, `${tag}: main native details closes on Enter`);

  const nestedClosed = page.locator('#nested-native-closed');
  await activate(nestedClosed.locator('> summary'));
  await frame(page);
  assert.equal(await nestedClosed.evaluate(el => el.open), true, `${tag}: nested native details opens`);
  await activate(nestedClosed.locator('> summary'));
  await frame(page);
  assert.equal(await nestedClosed.evaluate(el => el.open), false, `${tag}: nested native details closes`);

  // 5. Mixed-direction nesting: opposite-dir nested shell & breadcrumb keep their own arrow direction.
  const opposite = rtl ? 'ltr' : 'rtl';
  await page.evaluate(d => {
    document.getElementById('nested-shell').dir = d;
    document.getElementById('mixed-dir-box').dir = d;
  }, opposite);
  await frame(page);
  const oppClosed = opposite === 'rtl' ? MATRIX.rtlClosed : MATRIX.ltrClosed;
  const oppOpen = opposite === 'rtl' ? MATRIX.rtlOpen : MATRIX.ltrOpen;
  if (!phone) {
    approxMatrix((await inspectStyle(page, '#outer-shell > .bpu-sidebar-frame > .bpu-sidebar-main > .bpu-sidebar-bar > [data-bpu-toggle=rail] > .bpu-icon')).transform,
      expectedToggle, `${tag}: outer toggle stays ${dir}`);
    approxMatrix((await inspectStyle(page, '#nested-shell > .bpu-sidebar-frame > .bpu-sidebar-main > .bpu-sidebar-bar > [data-bpu-toggle=rail] > .bpu-icon')).transform,
      oppClosed, `${tag}: nested ${opposite} toggle follows own dir`);
    approxMatrix((await inspectStyle(page, `${nestedNavSummaryClosed} > .bpu-icon:last-child`)).transform,
      oppClosed, `${tag}: nested ${opposite} closed chevron follows own dir`);
    approxMatrix((await inspectStyle(page, `${nestedNavSummaryOpen} > .bpu-icon:last-child`)).transform,
      oppOpen, `${tag}: nested ${opposite} open chevron follows own dir`);
  } else {
    approxMatrix((await inspectStyle(page, '#nested-shell > .bpu-sidebar-frame > .bpu-sidebar-main > .bpu-sidebar-bar > [data-bpu-toggle=drawer] > .bpu-icon')).transform,
      oppClosed, `${tag}: nested ${opposite} drawer toggle follows own dir`);
  }
  approxMatrix((await inspectStyle(page, '#mixed-crumbs li:first-child > .bpu-icon')).transform,
    oppClosed, `${tag}: breadcrumb in ${opposite} follows own dir`);

  if (shot) await shot(`${dir}-default`);

  // Reset mixed-dir overrides before interactive sidebar toggle checks.
  await page.evaluate(() => {
    document.getElementById('nested-shell').removeAttribute('dir');
    document.getElementById('mixed-dir-box').dir = 'ltr';
  });
  await frame(page);

  // 6. Sidebar disclosure, navigation and toggle behavior on desktop vs phone.
  const outer = page.locator('#outer-shell');
  const outerPanel = outer.locator('> .bpu-sidebar-frame > .bpu-sidebar-panel');
  const nested = page.locator('#nested-shell');
  const nestedPanel = nested.locator('> .bpu-sidebar-frame > .bpu-sidebar-panel');

  if (!phone) {
    const outerRail = outer.locator('> .bpu-sidebar-frame > .bpu-sidebar-main > .bpu-sidebar-bar > [data-bpu-toggle=rail]');
    const nestedRail = nested.locator('> .bpu-sidebar-frame > .bpu-sidebar-main > .bpu-sidebar-bar > [data-bpu-toggle=rail]');

    // Toggle outer sidebar disclosure ("Schedules") and verify arrow rotation.
    const schedulesSummary = outerPanel.locator('> nav summary.bpu-nav-link', {hasText: 'Schedules'});
    await schedulesSummary.click();
    await frame(page);
    assert.equal(await schedulesSummary.evaluate(el => el.parentElement.open), true, `${tag}: outer nav group opens`);
    approxMatrix((await inspectStyle(page, '#outer-shell > .bpu-sidebar-frame > .bpu-sidebar-panel > nav details:has(summary:has-text("Schedules")) > summary > .bpu-icon:last-child')).transform,
      expectedOpen, `${tag}: opened outer nav chevron rotates`);
    await schedulesSummary.click();
    await frame(page);
    assert.equal(await schedulesSummary.evaluate(el => el.parentElement.open), false, `${tag}: outer nav group closes`);

    // Focus check on native summary + sidebar toggle before collapsing.
    await outerRail.focus();
    await page.keyboard.press('Enter');
    await frame(page);
    assert.equal(await outer.getAttribute('data-bpu-collapsed'), 'true', `${tag}: outer rail collapses`);
    assert.equal(await outerRail.getAttribute('aria-expanded'), 'false');
    assert.equal(await nestedPanel.locator('nav [title]').count(), 0, 'outer rail leaves nested link titles alone');
    assert.equal(await outerPanel.locator('#footer-details summary').getAttribute('title'), null);
    assert((await outerPanel.boundingBox()).width < 80, `${tag}: outer panel shrinks to rail`);
    assert.equal(await outerPanel.locator('> .bpu-sidebar-foot').isVisible(), false, `${tag}: outer footer hides when collapsed`);
    // Nested shell stays expanded and unaffected by outer collapse.
    assert.equal(await nested.getAttribute('data-bpu-collapsed'), 'false', `${tag}: nested shell stays expanded`);
    assert((await nestedPanel.boundingBox()).width > 200, `${tag}: nested panel keeps full width`);
    assert(await nestedPanel.getByRole('link', {name: 'Issue A'}).isVisible(), `${tag}: nested sublist stays visible`);
    if (shot && dir === 'ltr') await shot(`${dir}-collapsed`);

    // Clicking a nav summary while collapsed expands the outer rail and opens the group.
    await schedulesSummary.click();
    await frame(page);
    assert.equal(await outer.getAttribute('data-bpu-collapsed'), 'false', `${tag}: clicking collapsed summary expands rail`);
    assert.equal(await schedulesSummary.evaluate(el => el.parentElement.open), true, `${tag}: clicked group opens`);
    assert(await outerPanel.getByRole('link', {name: 'Site visits'}).isVisible());

    // Collapsing nested shell does not affect outer shell.
    await nestedRail.click();
    await frame(page);
    assert.equal(await nested.getAttribute('data-bpu-collapsed'), 'true', `${tag}: nested rail collapses independently`);
    assert.equal(await outer.getAttribute('data-bpu-collapsed'), 'false', `${tag}: outer shell remains expanded`);
    await nestedRail.click();
    await frame(page);
    assert.equal(await nested.getAttribute('data-bpu-collapsed'), 'false', `${tag}: nested rail expands back`);

    // Focus-visible ring on native summary in main.
    const mainSummary = page.locator('#main-native-closed > summary');
    await mainSummary.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await frame(page);
    if (shot && dir === 'ltr') await shot(`${dir}-focus`);

    // Close Schedules back to clean state before next direction.
    await schedulesSummary.click();
    await frame(page);
  } else {
    const outerDrawer = outer.locator('> .bpu-sidebar-frame > .bpu-sidebar-main > .bpu-sidebar-bar > [data-bpu-toggle=drawer]');
    const nestedDrawer = nested.locator('> .bpu-sidebar-frame > .bpu-sidebar-main > .bpu-sidebar-bar > [data-bpu-toggle=drawer]');

    assert.equal(await outerPanel.isVisible(), false, `${tag}: outer drawer starts closed on phone`);
    await outerDrawer.tap();
    await frame(page);
    assert.equal(await outerPanel.isVisible(), true, `${tag}: outer drawer opens on phone`);
    await checkSidebarNav('outer drawer', outerNavSummaryOpen, outerNavSummaryClosed, expectedOpen, expectedClosed, {hasBadge: true});
    const schedulesSummary = outerPanel.locator('> nav summary.bpu-nav-link', {hasText: 'Schedules'});
    await schedulesSummary.tap();
    await frame(page);
    assert.equal(await schedulesSummary.evaluate(el => el.parentElement.open), true, `${tag}: phone drawer nav group opens`);
    if (shot) await shot(`${dir}-drawer-open`);
    await outerPanel.getByRole('link', {name: 'Site visits'}).tap();
    await frame(page);
    assert.equal(await outerPanel.isVisible(), false, `${tag}: navigation closes phone drawer`);
    assert.equal(await page.evaluate(() => location.hash), '#visits');

    // Nested embedded drawer opens and closes independently.
    await nestedDrawer.scrollIntoViewIfNeeded();
    await nestedDrawer.tap();
    await frame(page);
    assert.equal(await nestedPanel.isVisible(), true, `${tag}: nested drawer opens on phone`);
    await checkSidebarNav('nested drawer', nestedNavSummaryOpen, nestedNavSummaryClosed, expectedOpen, expectedClosed);
    await nestedPanel.getByRole('link', {name: 'Issue A'}).tap();
    await frame(page);
    assert.equal(await nestedPanel.isVisible(), false, `${tag}: nested link closes nested drawer`);
    assert.equal(await page.evaluate(() => location.hash), '#issue-a');

    // Close Schedules back to clean state.
    await outerDrawer.tap();
    await frame(page);
    await schedulesSummary.tap();
    await page.keyboard.press('Escape');
    await frame(page);
  }

  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    `${tag}: no horizontal overflow`);
}

async function exercise(browser, {phone, theme}) {
  const page = await browser.newPage({
    viewport: {width: phone ? 360 : 1200, height: phone ? 800 : 960},
    hasTouch: phone,
    isMobile: phone && engine !== 'firefox',
    colorScheme: theme,
    reducedMotion: 'reduce'
  });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  await page.setContent(`<!doctype html><html lang="en"><title>Sidebar isolation</title><meta name="viewport" content="width=device-width">
    <body class="bpu" data-theme="${theme}">${fixture.html}<div id="baseline-wrap" style="padding:16px">${fixture.base_closed}${fixture.base_open}</div></body></html>`);
  await page.addStyleTag({content: fixture.css});
  await page.addScriptTag({content: fixture.js});
  await frame(page);

  const shot = process.env.SHOTS ? state => page.screenshot({
    path: path.join(shotsDir, `${engine}-${phone ? 'phone' : 'desktop'}-${theme}-${state}.png`),
    fullPage: true,
    animations: 'disabled'
  }) : null;

  for (const dir of ['ltr', 'rtl']) {
    await checkDirection(page, {phone, theme, dir, shot});
  }

  assert.deepEqual(errors, [], `${engine} ${phone ? 'phone' : 'desktop'} ${theme}: zero page errors`);
  await page.close();
}

(async () => {
  if (process.env.SHOTS) fs.mkdirSync(shotsDir, {recursive: true});
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) {
      for (const theme of ['light', 'dark']) {
        await exercise(browser, {phone, theme});
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`sidebar_isolation ok (${engine})`);
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
