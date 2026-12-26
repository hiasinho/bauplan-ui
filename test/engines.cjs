// Cross-browser critical-path matrix for BauplanUI (Chromium, Firefox, WebKit).
//
// Usage:
//   node test/engines.cjs                              # run all installed engines
//   ENGINES=chromium,firefox,webkit node test/engines.cjs  # require specific engines
//   RAILS=1 node test/engines.cjs                      # also exercise test/rails/server.rb
//
// Requires built static docs in build/site (ruby bin/build && ruby site/build.rb).
// Captures screenshots and structured reports under build/engines/.

const pw = require('playwright-core');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SITE_DIR = path.join(ROOT, 'build', 'site');
const OUT_DIR = path.join(ROOT, 'build', 'engines');
const ORIGIN = 'https://bauplan-ui.test/';
const SUPPORTED_ENGINES = ['chromium', 'firefox', 'webkit'];
const CHROMIUM_FALLBACKS = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
const ENV_OVERRIDES = { chromium: 'CHROME', firefox: 'FIREFOX', webkit: 'WEBKIT' };

function resolveEngine(name) {
  const browserType = pw[name];
  const overrideVar = ENV_OVERRIDES[name];
  const overridePath = process.env[overrideVar];
  if (overridePath) {
    const ok = fs.existsSync(overridePath);
    return {
      name,
      installed: ok,
      browserType,
      launchOptions: { executablePath: overridePath },
      executable: overridePath,
      source: `env:${overrideVar}`,
      expected: overridePath
    };
  }

  let bundled = null;
  try {
    bundled = browserType.executablePath();
  } catch {
    bundled = null;
  }
  if (bundled && fs.existsSync(bundled)) {
    return {
      name,
      installed: true,
      browserType,
      launchOptions: {},
      executable: bundled,
      source: 'playwright',
      expected: bundled
    };
  }

  if (name === 'chromium') {
    const fallback = CHROMIUM_FALLBACKS.find(p => fs.existsSync(p));
    if (fallback) {
      return {
        name,
        installed: true,
        browserType,
        launchOptions: { executablePath: fallback },
        executable: fallback,
        source: 'system',
        expected: bundled || fallback
      };
    }
  }

  return {
    name,
    installed: false,
    browserType,
    launchOptions: {},
    executable: null,
    source: null,
    expected: bundled
  };
}

function selectEngines() {
  const raw = (process.env.ENGINES || '').trim();
  if (raw) {
    const requested = [...new Set(raw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean))];
    const unknown = requested.filter(e => !SUPPORTED_ENGINES.includes(e));
    if (unknown.length) {
      throw new Error(`Unknown engine(s): ${unknown.join(', ')}. Supported: ${SUPPORTED_ENGINES.join(', ')}`);
    }
    const resolved = requested.map(resolveEngine);
    const missing = resolved.filter(e => !e.installed);
    if (missing.length) {
      const details = missing.map(e => `${e.name} (expected ${e.expected || 'playwright binary'})`).join(', ');
      throw new Error(
        `Missing requested Playwright engine(s): ${details}. ` +
        `Install with: npx playwright-core install ${missing.map(e => e.name).join(' ')}`
      );
    }
    return { requested, selected: resolved, skipped: [] };
  }

  const all = SUPPORTED_ENGINES.map(resolveEngine);
  const selected = all.filter(e => e.installed);
  const skipped = all.filter(e => !e.installed).map(e => e.name);
  if (!selected.length) {
    throw new Error(
      'No Playwright browser engines found. Install with: npx playwright-core install chromium firefox webkit'
    );
  }
  return { requested: null, selected, skipped };
}

function extractMount(relPath) {
  const fullPath = path.join(SITE_DIR, relPath);
  const html = fs.readFileSync(fullPath, 'utf8');
  const previewIdx = html.indexOf('id="preview"');
  assert(previewIdx !== -1, `Could not find #preview in ${relPath}`);
  const mountStart = html.indexOf('<div class="mount">', previewIdx);
  assert(mountStart !== -1, `Could not find .mount in ${relPath}`);
  const snippetIdx = html.indexOf('<div class="snippet">', mountStart);
  assert(snippetIdx !== -1, `Could not find .snippet in ${relPath}`);
  const chunk = html.slice(mountStart + '<div class="mount">'.length, snippetIdx);
  return chunk.replace(/<\/div>\s*<\/div>\s*$/, '').trim();
}

function scopeIds(markup, prefix) {
  return markup.replace(/bpu-demo-\d+-/g, `${prefix}-`);
}

function buildNestedOverlayHtml() {
  const drawer = scopeIds(extractMount('components/drawer.html'), 'nested-drawer');
  const innerPopover = scopeIds(extractMount('components/popover.html'), 'nested-inner-pop');
  const outerPopover = scopeIds(extractMount('components/popover.html'), 'nested-outer-pop');
  const datePicker = scopeIds(extractMount('components/date-picker.html'), 'nested-date');

  const drawerWithPopover = drawer.replace(
    '<footer class="bpu-panel-foot">',
    `<div id="nested-pop-in-drawer">${innerPopover}</div><footer class="bpu-panel-foot">`
  );
  assert(drawerWithPopover.includes('id="nested-pop-in-drawer"'), 'Failed to compose drawer + popover');

  const popoverWithDatePicker = outerPopover.replace(
    /<\/div>\s*<\/div>$/,
    `<div id="nested-date-in-pop">${datePicker}</div></div></div>`
  );
  assert(popoverWithDatePicker.includes('id="nested-date-in-pop"'), 'Failed to compose popover + date_picker');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Nested overlays · BauplanUI</title>
  <link rel="stylesheet" href="/bauplan-ui.css">
  <script defer src="/bauplan-ui.js"></script>
  <style>
    body { margin: 0; padding: 32px; background: var(--canvas); color: var(--ink); font-family: system-ui, sans-serif; }
    main { max-width: 720px; margin: 0 auto; display: grid; gap: 24px; }
    section { padding: 20px; border: 1px solid var(--line); border-radius: 12px; background: var(--paper); display: grid; gap: 12px; }
  </style>
</head>
<body class="bpu" data-theme="light">
  <main>
    <h1>Nested overlay matrix</h1>
    <section id="case-drawer-popover">
      <h2>Drawer containing popover</h2>
      ${drawerWithPopover}
    </section>
    <section id="case-popover-datepicker">
      <h2>Popover containing date picker</h2>
      ${popoverWithDatePicker}
    </section>
  </main>
</body>
</html>`;
}

async function waitFrames(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function attachSiteRoute(context, nestedHtml, onMissing) {
  await context.route(`${ORIGIN}**`, route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/__engines-nested.html') {
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: nestedHtml });
    }
    const rel = url.pathname.replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(SITE_DIR, rel);
    if (!file.startsWith(SITE_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      onMissing(`missing local asset: ${url.pathname}`);
      return route.abort();
    }
    return route.fulfill({ path: file });
  });
}

function assertInsideViewport(box, viewport, label) {
  assert(box, `${label}: missing bounding box`);
  assert(box.width > 0 && box.height > 0, `${label}: empty bounding box ${JSON.stringify(box)}`);
  assert(box.x >= -1, `${label}: clipped left (${box.x})`);
  assert(box.y >= -1, `${label}: clipped top (${box.y})`);
  assert(box.x + box.width <= viewport.width + 1, `${label}: clipped right (${box.x + box.width} > ${viewport.width})`);
  assert(box.y + box.height <= viewport.height + 1, `${label}: clipped bottom (${box.y + box.height} > ${viewport.height})`);
}

async function runCheck(engineReport, name, fn) {
  const start = Date.now();
  const entry = {
    name,
    status: 'passed',
    durationMs: 0,
    screenshots: [],
    consoleErrors: [],
    pageErrors: [],
    requestFailures: []
  };
  try {
    await fn(entry);
    if (entry.consoleErrors.length || entry.pageErrors.length || entry.requestFailures.length) {
      throw new Error(
        `Runtime errors detected: ` +
        JSON.stringify({
          consoleErrors: entry.consoleErrors,
          pageErrors: entry.pageErrors,
          requestFailures: entry.requestFailures
        })
      );
    }
  } catch (err) {
    entry.status = 'failed';
    entry.error = err?.stack || String(err);
  }
  entry.durationMs = Date.now() - start;
  engineReport.checks.push(entry);
  engineReport.screenshots.push(...entry.screenshots);
  const tag = entry.status === 'passed' ? 'PASS' : 'FAIL';
  console.log(`  [${engineReport.engine}] ${tag} ${name} (${entry.durationMs}ms)`);
  if (entry.error) console.error(`    ${entry.error.split('\n').slice(0, 4).join('\n    ')}`);
}

function wirePageListeners(page, entry, { ignoreConsole } = {}) {
  page.on('console', msg => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (!ignoreConsole || !ignoreConsole(text)) entry.consoleErrors.push(text);
    }
  });
  page.on('pageerror', err => {
    entry.pageErrors.push(err?.message || String(err));
  });
  page.on('requestfailed', req => {
    entry.requestFailures.push(`${req.method()} ${req.url()} (${req.failure()?.errorText || 'failed'})`);
  });
}

async function snap(target, engineName, filename, entry, opts = {}) {
  const dir = path.join(OUT_DIR, engineName);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, filename);
  await target.screenshot({ path: filePath, animations: 'disabled', ...opts });
  const rel = path.relative(OUT_DIR, filePath);
  entry.screenshots.push(rel);
  return rel;
}

async function runEngineSuite(engineInfo, nestedHtml, railsUrl) {
  const engineStart = Date.now();
  const engineDir = path.join(OUT_DIR, engineInfo.name);
  fs.rmSync(engineDir, { recursive: true, force: true });
  fs.mkdirSync(engineDir, { recursive: true });

  const report = {
    engine: engineInfo.name,
    source: engineInfo.source,
    executable: engineInfo.executable,
    version: null,
    status: 'passed',
    durationMs: 0,
    checks: [],
    screenshots: []
  };

  let browser;
  try {
    browser = await engineInfo.browserType.launch(engineInfo.launchOptions);
    report.version = browser.version();
    console.log(`\nRunning engine: ${engineInfo.name} (${report.version}, ${engineInfo.source})`);

    const makePage = async (entry, contextOpts = {}) => {
      const context = await browser.newContext({
        reducedMotion: 'reduce',
        viewport: { width: 1280, height: 800 },
        colorScheme: 'light',
        ...contextOpts
      });
      await attachSiteRoute(context, nestedHtml, msg => entry.requestFailures.push(msg));
      const page = await context.newPage();
      // Cold WebKit on shared runners can spend >6s waiting for its first
      // stable animation frame. Keep Playwright's actionability checks intact.
      page.setDefaultTimeout(20_000);
      wirePageListeners(page, entry);
      return { context, page };
    };

    // 1. Home controls, tabs, dialog, and keyboard command finder
    await runCheck(report, 'home_controls_and_search', async entry => {
      const { context, page } = await makePage(entry);
      try {
        await page.goto(`${ORIGIN}index.html`);
        await page.evaluate(() => document.fonts.ready);
        for(const drawing of ['model','plan','elevation','mark']){
          const button=page.locator('[data-drawing='+drawing+']');
          await button.press('Enter');
          await page.locator('.model img').evaluate(img=>img.decode());
          assert.equal(await button.getAttribute('aria-pressed'),'true');
          assert.equal(await page.locator('.model img').getAttribute('src'),drawing+'.webp');
          assert.equal(await page.locator('.model button[aria-pressed=true]').count(),1);
        }
        const bookmark=page.locator('[data-site=bookmark]');
        for(const pressed of ['true','false']){
          await bookmark.click();
          assert.equal(await bookmark.getAttribute('aria-pressed'),pressed);
        }

        await page.click('[data-site=invite]');
        await page.fill('#invite input', 'cross-engine@example.org');
        await page.click('#invite [type=submit]');
        assert.equal(await page.locator('[data-sample=team] .bpu-person').count(), 4);

        await page.click('[data-sample-tab="2"]');
        assert(await page.locator('[data-sample-view="2"]').isVisible(), 'sample tab 2 panel should be visible');

        await page.keyboard.press('Control+k');
        await page.locator('#finder[open]').waitFor();
        await page.fill('#finder input', 'combobox');
        await page.keyboard.press('Enter');
        await page.waitForURL('**/combobox.html');
      } catch (error) {
        await snap(page, engineInfo.name, 'home-failure.png', entry, { timeout: 5000 }).catch(() => {});
        throw error;
      } finally {
        await context.close();
      }
    });

    // 2. Forms, multi-select popover, keyboard switch, and parameter serialization
    await runCheck(report, 'forms_and_controls', async entry => {
      const { context, page } = await makePage(entry);
      try {
        await page.goto(`${ORIGIN}forms.html`);
        await page.evaluate(() => document.fonts.ready);
        await waitFrames(page);

        await page.fill('#project_name', 'Atrium <east>');
        await page.selectOption('#project_status', 'issued');
        await page.locator('#project_public').focus();
        await page.keyboard.press('Space');
        assert.equal(await page.isChecked('#project_public'), false);

        const trigger = page.locator('#project_tag_ids-trigger');
        await trigger.click();
        await page.locator('#project_tag_ids-panel:popover-open').waitFor();
        await waitFrames(page);
        const [triggerBox, panelBox] = await Promise.all([
          trigger.boundingBox(),
          page.locator('#project_tag_ids-panel').boundingBox()
        ]);
        assertInsideViewport(panelBox, { width: 1280, height: 800 }, 'forms multi-select panel');
        assert(
          Math.abs(panelBox.x - triggerBox.x) <= 4 &&
          (panelBox.y >= triggerBox.y + triggerBox.height - 2 || panelBox.y + panelBox.height <= triggerBox.y + 2),
          `multi-select panel should anchor to trigger: trigger=${JSON.stringify(triggerBox)} panel=${JSON.stringify(panelBox)}`
        );

        const search = page.locator('#project_tag_ids-panel input[type=search]');
        await search.fill('landscape');
        await page.keyboard.press('ArrowDown');
        assert.equal(await page.evaluate(() => document.activeElement?.type), 'checkbox');
        await page.keyboard.press('Escape');
        await waitFrames(page);
        assert.equal(await search.inputValue(), '');
        assert(await search.isVisible(), 'first Escape clears the filter without closing the list');
        await page.locator('#project_tag_ids-panel').getByText('Landscape', { exact: true }).click();
        await page.keyboard.press('Escape');
        await page.locator('#project_tag_ids-panel:popover-open').waitFor({ state: 'hidden' });
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'project_tag_ids-trigger');

        await page.click('#project-preview [type=submit]');
        assert.deepEqual(JSON.parse(await page.locator('.form-lab .params code').textContent()), {
          name: 'Atrium <east>',
          status: 'issued',
          tag_ids: ['', '3', '8'],
          public: '0'
        });

        await snap(page.locator('.form-lab'), engineInfo.name, 'forms-desktop-light.png', entry);

        const copies = page.getByLabel('Number of copies', {exact: true});
        await copies.waitFor({state: 'hidden'});
        assert(await copies.isDisabled());
        await page.getByRole('radio', {name:'Digital set'}).press('ArrowDown');
        await copies.waitFor();
        assert(await copies.isEnabled());
        await page.getByRole('radio', {name:'Printed set'}).press('ArrowUp');
        await copies.waitFor({state: 'hidden'});
        const lead = page.getByLabel('Site lead', {exact:true});
        await lead.selectOption('maya');
        await lead.selectOption('');
        assert.equal(await lead.inputValue(), '');
      } finally {
        await context.close();
      }
    });

    // 3. Keyboard navigation and focused states across combobox, tabs, slider, dropdown menu
    await runCheck(report, 'keyboard_and_focused_states', async entry => {
      const { context, page } = await makePage(entry);
      try {
        // Combobox: open via keyboard, verify focus ring, filter, select with Enter
        await page.goto(`${ORIGIN}components/combobox.html`);
        await page.evaluate(() => document.fonts.ready);
        await waitFrames(page);
        const combo = page.locator('#preview [role=combobox]');
        await combo.focus();
        await page.keyboard.press('ArrowDown');
        assert.equal(await combo.getAttribute('aria-expanded'), 'true');
        const comboPop = page.locator('#preview .bpu-combobox-pop:popover-open');
        await comboPop.waitFor();
        await waitFrames(page);

        const [comboBox, comboPopBox] = await Promise.all([
          page.locator('#preview .bpu-combobox').boundingBox(),
          comboPop.boundingBox()
        ]);
        assertInsideViewport(comboPopBox, { width: 1280, height: 800 }, 'combobox popover');
        assert(comboPopBox.y >= comboBox.y + comboBox.height - 2, 'combobox list should sit below input');

        const focusStyle = await combo.evaluate(el => {
          const wrap = el.closest('.bpu-input');
          const cs = getComputedStyle(wrap);
          const inputCs = getComputedStyle(el);
          return {
            active: document.activeElement === el,
            activeDesc: el.getAttribute('aria-activedescendant'),
            wrapOutline: cs.outlineStyle,
            wrapShadow: cs.boxShadow,
            inputOutline: inputCs.outlineStyle,
            inputShadow: inputCs.boxShadow
          };
        });
        assert(focusStyle.active, 'combobox input should remain focused');
        assert(focusStyle.activeDesc, 'combobox should set aria-activedescendant');
        assert(
          focusStyle.inputShadow !== 'none' || focusStyle.inputOutline !== 'none' ||
          focusStyle.wrapShadow !== 'none' || focusStyle.wrapOutline !== 'none',
          `combobox focused input should have visible focus indicator: ${JSON.stringify(focusStyle)}`
        );

        await snap(page, engineInfo.name, 'combobox-focus-light.png', entry);

        await combo.fill('leo');
        await page.keyboard.press('Enter');
        assert.equal(await page.locator('#preview input[name="review[architect_id]"]').inputValue(), 'leo');
        assert.equal(await combo.inputValue(), 'Leo Brandt');
        assert.equal(await combo.getAttribute('aria-expanded'), 'false');

        // Tabs: roving tabindex & automatic activation
        await page.goto(`${ORIGIN}components/tabs.html`);
        const tabs = page.locator('#preview [role=tab]');
        await tabs.nth(0).focus();
        await page.keyboard.press('ArrowRight');
        assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true');
        assert(await tabs.nth(1).evaluate(el => el === document.activeElement), 'focus should move to second tab');
        const tabFocus = await tabs.nth(1).evaluate(el => ({
          focusVisible: el.matches(':focus-visible'),
          outlineStyle: getComputedStyle(el).outlineStyle,
          outlineWidth: parseFloat(getComputedStyle(el).outlineWidth)
        }));
        assert(
          !tabFocus.focusVisible || (tabFocus.outlineStyle !== 'none' && tabFocus.outlineWidth >= 1),
          `focused tab should render a focus ring: ${JSON.stringify(tabFocus)}`
        );
        assert.match(await page.locator('#preview [role=tabpanel]:visible').innerText(), /Maya Chen/);

        // Slider: keyboard step updates output and aria-valuetext
        await page.goto(`${ORIGIN}components/slider.html`);
        const slider = page.locator('#preview input[type=range]');
        assert.equal(await slider.inputValue(), '-8.5');
        await slider.focus();
        await page.keyboard.press('ArrowRight');
        assert.equal(await slider.inputValue(), '-8');
        assert.equal(await page.locator('#preview output [data-bpu-value]').textContent(), '-8');
        assert.equal(await slider.getAttribute('aria-valuetext'), '-8 °');

        // Dropdown menu: keyboard open, arrow navigation, Escape focus restoration
        await page.goto(`${ORIGIN}components/dropdown-menu.html`);
        const menuOpener = page.locator('#preview [data-bpu-opener]');
        await menuOpener.focus();
        await page.keyboard.press('ArrowDown');
        await page.locator('#preview .bpu-menu:popover-open').waitFor();
        const firstItem = await page.evaluate(() => document.activeElement?.getAttribute('role'));
        assert.equal(firstItem, 'menuitem', 'dropdown menu should focus first menuitem');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Escape');
        await page.locator('#preview .bpu-menu:popover-open').waitFor({ state: 'hidden' });
        assert(await menuOpener.evaluate(el => el === document.activeElement), 'Escape should restore focus to menu trigger');

        const sheetMenu = page.getByRole('button', {name:'Sheet view'});
        await sheetMenu.evaluate(el => el.scrollIntoView({block:'center'}));
        await sheetMenu.press('ArrowDown');
        const dimensions = page.getByRole('menuitemcheckbox', {name:'Dimensions'});
        await dimensions.waitFor();
        assert(await dimensions.isChecked());
        await page.keyboard.press('Space');
        assert(!await dimensions.isChecked());
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Space');
        assert(await page.getByRole('menuitemcheckbox', {name:'Room names'}).isChecked());
        await snap(page, engineInfo.name, 'checked-menu.png', entry);
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        const dialog = page.locator('#sheet-export-dialog dialog[open]');
        await dialog.waitFor();
        assert(await dialog.evaluate(el => el.matches(':modal') && el.contains(document.activeElement)));
        await page.keyboard.press('Escape');
        await dialog.waitFor({state:'hidden'});
        await page.waitForFunction(() => document.activeElement?.textContent.trim() === 'Sheet view');
      } finally {
        await context.close();
      }
    });

    // 4. Popover, native dialog, alert dialog, and command palette
    await runCheck(report, 'popover_and_overlays', async entry => {
      const { context, page } = await makePage(entry);
      try {
        // Popover: keyboard open, internal control interaction, Escape focus return
        await page.goto(`${ORIGIN}components/popover.html`);
        await page.evaluate(() => document.fonts.ready);
        await waitFrames(page);
        const popOpener = page.locator('#preview [data-bpu-opener]');
        await popOpener.focus();
        await page.keyboard.press('Enter');
        const popover = page.locator('#preview .bpu-popover:popover-open');
        await popover.waitFor();
        await waitFrames(page);
        assert.equal(await popOpener.getAttribute('aria-expanded'), 'true');
        assertInsideViewport(await popover.boundingBox(), { width: 1280, height: 800 }, 'desktop popover');

        const firstCheck = popover.locator('input[type=checkbox]').first();
        const before = await firstCheck.isChecked();
        await firstCheck.focus();
        await page.keyboard.press('Space');
        assert.equal(await firstCheck.isChecked(), !before, 'Space should toggle focused checkbox inside popover');
        await snap(page, engineInfo.name, 'popover-open-light.png', entry);

        await page.keyboard.press('Escape');
        await popover.waitFor({ state: 'hidden' });
        assert.equal(await popOpener.getAttribute('aria-expanded'), 'false');
        assert(await popOpener.evaluate(el => el === document.activeElement), 'Escape should restore focus to popover trigger');

        // Dialog: native commandfor or bauplan-ui.js fallback
        await page.goto(`${ORIGIN}components/dialog.html`);
        const dlgOpener = page.locator('#preview .bpu-dialog > button');
        await dlgOpener.click();
        const dlg = page.locator('#preview dialog[open]');
        await dlg.waitFor();
        await dlg.locator('input[type=email]').fill('engineer@studio.example');
        await page.keyboard.press('Escape');
        await dlg.waitFor({ state: 'hidden' });

        // Alert dialog: backdrop click does not dismiss; confirm/cancel restores focus
        await page.goto(`${ORIGIN}components/alert-dialog.html`);
        const alertOpener = page.locator('#preview [data-bpu-opener]');
        await alertOpener.click();
        const alertDlg = page.locator('#preview [role=alertdialog][open]');
        await alertDlg.waitFor();
        await page.mouse.click(5, 5);
        assert(await alertDlg.isVisible(), 'clicking outside must not dismiss alert_dialog');
        await alertDlg.locator('[data-bpu-confirm]').click();
        await alertDlg.waitFor({ state: 'hidden' });
        assert(await alertOpener.evaluate(el => el === document.activeElement), 'alert_dialog close should restore focus');

        // Command palette: filter + ArrowDown + Escape
        await page.goto(`${ORIGIN}components/command.html`);
        const cmdOpener = page.locator('#preview [data-bpu-opener]');
        await cmdOpener.click();
        const cmdInput = page.locator('#preview .bpu-command[open] .bpu-command-input');
        await cmdInput.waitFor();
        await cmdInput.fill('project');
        await page.keyboard.press('ArrowDown');
        assert(await page.locator('#preview .bpu-command [aria-selected=true]').count() === 1);
        await page.keyboard.press('Escape');
        await page.locator('#preview .bpu-command[open]').waitFor({ state: 'hidden' });
      } finally {
        await context.close();
      }
    });

    // 5. Nested overlays (Drawer -> Popover, and Popover -> Date Picker)
    await runCheck(report, 'nested_overlay', async entry => {
      const { context, page } = await makePage(entry);
      try {
        await page.goto(`${ORIGIN}__engines-nested.html`);
        await waitFrames(page);

        // Case A: Popover inside Drawer
        const drawerOpener = page.locator('#case-drawer-popover > .bpu-overlay > [data-bpu-opener]');
        const drawer = page.locator('#case-drawer-popover dialog.bpu-drawer');
        const innerPopOpener = page.locator('#nested-pop-in-drawer [data-bpu-opener]');
        const innerPop = page.locator('#nested-pop-in-drawer .bpu-popover');

        await drawerOpener.click();
        await page.locator('#case-drawer-popover dialog.bpu-drawer[open]').waitFor();
        await waitFrames(page);

        await innerPopOpener.click();
        await page.locator('#nested-pop-in-drawer .bpu-popover:popover-open').waitFor();
        await waitFrames(page);
        assertInsideViewport(await innerPop.boundingBox(), { width: 1280, height: 800 }, 'nested popover in drawer');
        await snap(page, engineInfo.name, 'nested-overlay-light.png', entry);

        // First Escape closes only the inner popover; outer drawer remains open
        await page.keyboard.press('Escape');
        await page.locator('#nested-pop-in-drawer .bpu-popover:popover-open').waitFor({ state: 'hidden' });
        assert(await drawer.evaluate(el => el.open), 'outer drawer should remain open after closing inner popover');
        assert(await innerPopOpener.evaluate(el => el === document.activeElement), 'focus should return to inner popover opener');

        // Second Escape closes the outer drawer
        await page.keyboard.press('Escape');
        await page.locator('#case-drawer-popover dialog.bpu-drawer[open]').waitFor({ state: 'hidden' });

        // Case B: Date Picker popover="auto" inside Popover popover="manual"
        const outerPopOpener = page.locator('#case-popover-datepicker > .bpu-overlay > [data-bpu-opener]');
        const outerPop = page.locator('#case-popover-datepicker > .bpu-overlay > .bpu-popover');
        await outerPopOpener.click();
        await page.locator('#case-popover-datepicker > .bpu-overlay > .bpu-popover:popover-open').waitFor();
        await waitFrames(page);

        await page.locator('#nested-date-in-pop .bpu-picker-open').click();
        await page.locator('#nested-date-in-pop .bpu-pop:popover-open').waitFor();
        await waitFrames(page);

        await page.keyboard.press('Escape');
        await page.locator('#nested-date-in-pop .bpu-pop:popover-open').waitFor({ state: 'hidden' });
        assert(await outerPop.evaluate(el => el.matches(':popover-open')), 'outer popover should stay open when nested date picker closes');

        await page.keyboard.press('Escape');
        await page.locator('#case-popover-datepicker > .bpu-overlay > .bpu-popover:popover-open').waitFor({ state: 'hidden' });
      } finally {
        await context.close();
      }
    });

    // 6. Narrow viewports (390px and 320px) + dark theme + overlay containment
    await runCheck(report, 'narrow_dark_responsive', async entry => {
      const { context, page } = await makePage(entry, {
        viewport: { width: 390, height: 844 },
        colorScheme: 'dark'
      });
      try {
        const checkDarkPage = async rel => {
          await page.goto(`${ORIGIN}${rel}`);
          await page.evaluate(() => {
            document.body.dataset.theme = 'dark';
            return document.fonts.ready;
          });
          await waitFrames(page);
          const metrics = await page.evaluate(() => {
            const bg = getComputedStyle(document.body).backgroundColor;
            const rgb = (bg.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
            return {
              scrollWidth: document.documentElement.scrollWidth,
              innerWidth: window.innerWidth,
              bg,
              rgb
            };
          });
          assert(
            metrics.scrollWidth <= metrics.innerWidth + 1,
            `${rel} overflows at ${metrics.innerWidth}px: scrollWidth=${metrics.scrollWidth}`
          );
          assert(
            metrics.rgb.length === 3 && metrics.rgb.every(c => c < 80),
            `${rel} dark theme background is not dark: ${metrics.bg}`
          );
        };

        // Forms in narrow dark with open multi-select popover
        await checkDarkPage('forms.html');
        await page.click('#project_tag_ids-trigger');
        const tagPanel = page.locator('#project_tag_ids-panel:popover-open');
        await tagPanel.waitFor();
        await waitFrames(page);
        assertInsideViewport(await tagPanel.boundingBox(), { width: 390, height: 844 }, 'narrow dark forms multi-select');
        await snap(page, engineInfo.name, 'narrow-dark-forms.png', entry);
        await page.keyboard.press('Escape');

        // Popover in narrow dark with focused checkbox
        await checkDarkPage('components/popover.html');
        await page.click('#preview [data-bpu-opener]');
        const pop = page.locator('#preview .bpu-popover:popover-open');
        await pop.waitFor();
        await pop.locator('input[type=checkbox]').first().focus();
        await waitFrames(page);
        assertInsideViewport(await pop.boundingBox(), { width: 390, height: 844 }, 'narrow dark popover');
        await snap(page, engineInfo.name, 'narrow-dark-popover.png', entry);
        await page.keyboard.press('Escape');

        // Drawer in narrow dark
        await checkDarkPage('components/drawer.html');
        await page.click('#preview [data-bpu-opener]');
        const drawer = page.locator('#preview dialog.bpu-drawer[open]');
        await drawer.waitFor();
        await waitFrames(page);
        assertInsideViewport(await drawer.boundingBox(), { width: 390, height: 844 }, 'narrow dark drawer');
        await snap(page, engineInfo.name, 'narrow-dark-drawer.png', entry);
        await page.keyboard.press('Escape');

        // Data table and alert dialog overflow checks at 390px dark
        await checkDarkPage('components/data-table.html');
        await checkDarkPage('components/alert-dialog.html');

        // Ultra-narrow 320x568 containment checks
        await page.setViewportSize({ width: 320, height: 568 });
        await checkDarkPage('components/popover.html');
        await page.click('#preview [data-bpu-opener]');
        await page.locator('#preview .bpu-popover:popover-open').waitFor();
        await waitFrames(page);
        assertInsideViewport(await page.locator('#preview .bpu-popover').boundingBox(), { width: 320, height: 568 }, '320px dark popover');
        await page.keyboard.press('Escape');

        await checkDarkPage('components/alert-dialog.html');
        await page.click('#preview [data-bpu-opener]');
        await page.locator('#preview [role=alertdialog][open]').waitFor();
        await waitFrames(page);
        assertInsideViewport(await page.locator('#preview [role=alertdialog]').boundingBox(), { width: 320, height: 568 }, '320px dark alert-dialog');
        await page.keyboard.press('Escape');
      } finally {
        await context.close();
      }
    });

    // 7. Optional Rails fixture check (non-mutating 422 redisplay + focus jump)
    if (railsUrl) {
      await runCheck(report, 'rails_fixture_validation', async entry => {
        const context = await browser.newContext({
          reducedMotion: 'reduce',
          viewport: { width: 1024, height: 840 },
          colorScheme: 'light'
        });
        const page = await context.newPage();
        page.setDefaultTimeout(8000);
        wirePageListeners(page, entry, {
          ignoreConsole: text => /status of 422\b/.test(text)
        });
        try {
          const res = await page.goto(`${railsUrl}/projects/1/edit`);
          assert.equal(res.status(), 200);
          await page.click('#project_tag_ids-trigger');
          await page.locator('#project_tag_ids-panel:popover-open').waitFor();
          await page.keyboard.press('Escape');
          await page.fill('#project_name', 'A');
          const [submitRes] = await Promise.all([
            page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/projects/1'),
            page.getByRole('button', { name: 'Save project' }).click()
          ]);
          assert.equal(submitRes.status(), 422);
          await page.locator('#editor [role=alert]').waitFor();
          await page.locator('[role=alert] a[href="#project_name"]').click();
          assert.equal(await page.evaluate(() => document.activeElement?.id), 'project_name');
          await snap(page, engineInfo.name, 'rails-edit.png', entry);
        } finally {
          await context.close();
        }
      });
    }
  } catch (err) {
    report.status = 'failed';
    report.launchError = err?.stack || String(err);
    console.error(`  [${engineInfo.name}] LAUNCH ERROR: ${err?.message || err}`);
  } finally {
    await browser?.close();
  }

  if (report.checks.some(c => c.status !== 'passed') || report.launchError) {
    report.status = 'failed';
  }
  report.durationMs = Date.now() - engineStart;
  return report;
}

function writeHtmlReport(report) {
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const shotNames = [...new Set(report.engines.flatMap(e => e.screenshots.map(s => path.basename(s))))];
  const rows = shotNames.map(file => {
    const cells = report.engines.map(e => {
      const rel = `${e.engine}/${file}`;
      const exists = e.screenshots.includes(rel);
      return `<figure><figcaption>${esc(e.engine)} · ${esc(e.status)}</figcaption>${
        exists ? `<img src="${esc(rel)}" alt="${esc(e.engine)} ${esc(file)}" loading="lazy">` : '<p>No capture</p>'
      }</figure>`;
    }).join('');
    return `<section><h2>${esc(file)}</h2><div class="grid">${cells}</div></section>`;
  }).join('');

  const summaryRows = report.engines.map(e => {
    const passed = e.checks.filter(c => c.status === 'passed').length;
    return `<tr><td>${esc(e.engine)}</td><td>${esc(e.version || '-')}</td><td>${esc(e.status)}</td><td>${passed}/${e.checks.length}</td><td>${e.durationMs} ms</td></tr>`;
  }).join('');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>BauplanUI · Cross-browser Engine Report</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0 auto; max-width: 1440px; padding: 28px; font: 14px/1.5 system-ui, sans-serif; color: #181816; background: #fafaf8; }
    h1 { margin: 0 0 8px; }
    table { border-collapse: collapse; width: 100%; margin: 16px 0 28px; background: #fff; }
    th, td { border: 1px solid #d8d8d4; padding: 8px 12px; text-align: left; }
    section { border-top: 1px solid #d8d8d4; padding: 20px 0; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; align-items: start; }
    figure { margin: 0; }
    figcaption { font: 600 12px/1.5 monospace; margin-bottom: 6px; }
    img { width: 100%; height: auto; display: block; border: 1px solid #ccc; border-radius: 8px; background: #fff; }
  </style>
</head>
<body>
  <h1>BauplanUI · Cross-browser Engine Matrix</h1>
  <p>Generated ${esc(report.generatedAt)} · Playwright ${esc(report.playwrightVersion)} · Engines: ${esc(report.executedEngines.join(', '))}</p>
  <table><thead><tr><th>Engine</th><th>Version</th><th>Status</th><th>Checks</th><th>Duration</th></tr></thead><tbody>${summaryRows}</tbody></table>
  ${rows}
</body>
</html>`;
  fs.writeFileSync(path.join(OUT_DIR, 'report.html'), html);
}

async function startRailsServer() {
  const server = spawn('bundle', ['exec', 'ruby', 'test/rails/server.rb'], {
    cwd: ROOT,
    stdio: ['pipe', 'pipe', 'inherit']
  });
  const closed = once(server, 'close');
  const [line] = await Promise.race([once(server.stdout, 'data'), closed]);
  assert(Buffer.isBuffer(line), 'Rails server exited before announcing its URL');
  return {
    url: line.toString().trim(),
    async stop() {
      server.stdin.end();
      await closed;
    }
  };
}

(async () => {
  if (!fs.existsSync(path.join(SITE_DIR, 'index.html'))) {
    throw new Error(`Missing built static site at ${SITE_DIR}. Run: ruby bin/build && ruby site/build.rb`);
  }

  const { requested, selected, skipped } = selectEngines();
  if (skipped.length) {
    console.log(`Skipping uninstalled engine(s): ${skipped.join(', ')}`);
  }

  const nestedHtml = buildNestedOverlayHtml();
  fs.mkdirSync(OUT_DIR, { recursive: true });

  let rails = null;
  if (process.env.RAILS === '1' || process.env.RAILS === 'true') {
    rails = await startRailsServer();
  }

  const results = [];
  try {
    for (const engineInfo of selected) {
      results.push(await runEngineSuite(engineInfo, nestedHtml, rails?.url || null));
    }
  } finally {
    if (rails) await rails.stop();
  }

  const checksTotal = results.reduce((n, r) => n + r.checks.length, 0);
  const checksPassed = results.reduce((n, r) => n + r.checks.filter(c => c.status === 'passed').length, 0);
  const report = {
    generatedAt: new Date().toISOString(),
    playwrightVersion: require('playwright-core/package.json').version,
    requestedEngines: requested,
    executedEngines: results.map(r => r.engine),
    skippedEngines: skipped,
    railsEnabled: Boolean(rails),
    summary: {
      enginesTotal: results.length,
      enginesPassed: results.filter(r => r.status === 'passed').length,
      enginesFailed: results.filter(r => r.status !== 'passed').length,
      checksTotal,
      checksPassed,
      checksFailed: checksTotal - checksPassed,
      screenshots: results.reduce((n, r) => n + r.screenshots.length, 0)
    },
    engines: results
  };

  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  writeHtmlReport(report);

  console.log(
    `\nSummary: ${report.summary.enginesPassed}/${report.summary.enginesTotal} engines passed, ` +
    `${checksPassed}/${checksTotal} checks passed, ${report.summary.screenshots} screenshots -> build/engines/report.json`
  );

  if (report.summary.enginesFailed > 0) {
    process.exitCode = 1;
  }
})().catch(err => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
