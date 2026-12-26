// Browser checks for v1.2 form redisplay gaps: switch/checkbox errors, maxlength redisplay,
// empty native_select & multi_select UX (preventing silent clearing), axe in both themes,
// narrow/wide viewports, keyboard focus, and optional screenshots via SCREENSHOT_DIR.
// Run: node test/modules/redisplay.cjs
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');

const bundle = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require "json"
  require_relative "lib/bauplan_ui"
  catalog = JSON.parse(File.read("catalog/core.json"))
  html = +""
  html << "<form id='redisplay'>"
  html << BauplanUI.render(ui: :card, title: "Edit project", description: "Fix the highlighted fields and save again.", scope: "rd-card", children: [
    {ui: :error_summary, id: "summary", title: "6 problems prevented this project from being saved", errors: [
      {message: "Name is too long (maximum is 12 characters)", field: "project_name"},
      {message: "Slug is too long (maximum is 10 characters)", field: "project_slug"},
      {message: "Description is too long (maximum is 24 characters)", field: "project_description"},
      {message: "Status has no available options", field: "project_status"},
      {message: "Accept the publishing terms", field: "project_terms"},
      {message: "Confirm public visibility", field: "project_public"}
    ]},
    {ui: :input, id: "project_name", label: "Project name", name: "project[name]", required: true,
     maxlength: 12, count: true, value: "Midnight Sessions Extended Cut",
     hint: "Shown on your release page.", error: "is too long (maximum is 12 characters)"},
    {ui: :input_group, id: "project_slug", label: "Public slug", name: "project[slug]", prefix: "bauplan-ui.test/",
     maxlength: 10, value: "midnight-sessions-deluxe", error: "is too long (maximum is 10 characters)"},
    {ui: :textarea, id: "project_description", label: "Description", name: "project[description]",
     maxlength: 24, count: true, rows: 3,
     value: "Recorded live to analog tape across three late nights.",
     hint: "Short summary for collaborators.", error: "is too long (maximum is 24 characters)"},
    {ui: :native_select, id: "project_status", label: "Status", name: "project[status]", options: [],
     required: true, hint: "Add workflow statuses in workspace settings.", error: "No statuses available"},
    {ui: :native_select, id: "project_category", label: "Category", name: "project[category_id]", options: [],
     empty: "Create a category first"},
    {ui: :multi_select, id: "project_tags", label: "Tags", name: "project[tag_ids][]", options: [],
     required: true, hint: "Tags help listeners filter your catalog.", error: "Add a tag before assigning"},
    {ui: :multi_select, id: "project_genres", label: "Genres", name: "project[genre_ids][]", options: [],
     variant: "inline", empty: "No genres created yet", error: "Create at least one genre"},
    {ui: :checkbox, id: "project_terms", label: "I confirm I hold the distribution rights to every track in this project",
     name: "project[terms]", required: true, hint: "Required before publishing to stores.",
     error: "You must confirm distribution rights before saving."},
    {ui: :switch, id: "project_public", label: "Public release", name: "project[public]",
     required: true, hint: "Anyone with the link can stream this project.",
     error: "Confirm visibility before publishing."}
  ], footer: [
    {ui: :button, label: "Save project", type: "submit", variant: "primary"}
  ])
  html << "</form>"
  html << "<section id='catalog-choices' class='bpu-stack'>"
  %w[checkbox switch].each do |name|
    entry = catalog.fetch(name)
    [entry.fetch("example"), *entry.fetch("variants").values].each_with_index do |node, i|
      html << BauplanUI.render(node, scope: "cat-#{name}-#{i}")
    end
  end
  html << "</section>"
  puts JSON.generate({ html: html, css: BauplanUI.asset("css"), js: BauplanUI.asset("js") })
`], { cwd: root, encoding: 'utf8' }));

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.setDefaultTimeout(3000);

    await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Redisplay</title>
      <style>${bundle.css} body { margin:0; background:var(--canvas) } .bpu { min-height:100vh; background:var(--canvas); padding:20px; display:grid; gap:20px; align-content:start }</style></head>
      <body><main class="bpu" id="preview">${bundle.html}</main></body></html>`);
    await page.addScriptTag({ content: bundle.js });
    await page.addScriptTag({ content: bundle.js }); // idempotent second evaluation
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    const frame = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    await frame();

    // 1. Accessibility across both themes (WCAG 2.1 AA + label-content-name-mismatch)
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => {
        const main = document.querySelector('main');
        main.toggleAttribute('data-theme', false);
        if (theme === 'dark') main.setAttribute('data-theme', 'dark');
      }, theme);
      const violations = await page.evaluate(async () => (await axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        rules: { 'label-content-name-mismatch': { enabled: true } }
      })).violations.map(v => [v.id, v.nodes.slice(0, 3).map(n => n.target[0]), v.nodes[0].failureSummary]));
      assert.deepEqual(violations, [], `${theme}: ${JSON.stringify(violations, null, 1)}`);
    }
    await page.evaluate(() => document.querySelector('main').removeAttribute('data-theme'));

    // 2. Responsive layout without horizontal overflow
    for (const width of [320, 375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflows at ${width}`);
    }
    await page.setViewportSize({ width: 1280, height: 900 });

    // 3. Over-length value redisplay and live character counts
    assert.equal(await page.inputValue('#project_name'), 'Midnight Sessions Extended Cut');
    assert.equal(await page.textContent('.bpu-field:has(#project_name) [data-bpu-count]'), '30/12');
    assert.equal(await page.inputValue('#project_slug'), 'midnight-sessions-deluxe');
    assert.equal(await page.inputValue('#project_description'), 'Recorded live to analog tape across three late nights.');
    assert.equal(await page.textContent('.bpu-field:has(#project_description) [data-bpu-count]'), '54/24');

    // Editing down updates the live counter without losing reactivity
    await page.fill('#project_name', 'Midnight');
    assert.equal(await page.textContent('.bpu-field:has(#project_name) [data-bpu-count]'), '8/12');

    // 4. Empty native_select and multi_select prevent silent clearing in FormData
    const submitted = await page.evaluate(() => [...new FormData(document.querySelector('#redisplay')).entries()].map(([k, v]) => `${k}=${v}`));
    for (const absent of ['project[status]', 'project[category_id]', 'project[tag_ids][]', 'project[genre_ids][]']) {
      assert(!submitted.some(entry => entry.startsWith(`${absent}=`)), `empty collection ${absent} must not submit: ${submitted}`);
    }
    assert(submitted.includes('project[terms]=0'), 'unchecked checkbox submits hidden 0');
    assert(submitted.includes('project[public]=0'), 'unchecked switch submits hidden 0');
    assert(await page.locator('#project_status').isDisabled());
    assert.equal(await page.textContent('#project_status option'), 'No options available');
    assert.equal(await page.textContent('#project_category option'), 'Create a category first');
    assert(await page.locator('#project_tags-trigger').isDisabled());
    assert.equal(await page.textContent('#project_tags-value'), 'No options available');
    assert.equal(await page.textContent('#project_genres .bpu-multi-select-empty'), 'No genres created yet');

    // 5. Switch and checkbox errors: focus from error_summary, ARIA wiring, keyboard toggle
    await page.locator('#summary a', { hasText: 'Accept the publishing terms' }).click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'project_terms');
    await page.keyboard.press('Space');
    assert(await page.isChecked('#project_terms'));
    await page.locator('#summary a', { hasText: 'Confirm public visibility' }).click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'project_public');
    await page.keyboard.press('Space');
    assert(await page.isChecked('#project_public'));
    const updated = await page.evaluate(() => [...new FormData(document.querySelector('#redisplay')).entries()].map(([k, v]) => `${k}=${v}`));
    assert(updated.includes('project[terms]=1'));
    assert(updated.includes('project[public]=1'));

    // 6. Turbo snapshot & form reset do not throw on empty multi_selects
    await page.evaluate(() => {
      document.dispatchEvent(new Event('turbo:before-cache'));
      document.dispatchEvent(new Event('turbo:load'));
      document.querySelector('#redisplay').reset();
    });
    await frame();
    assert.equal(await page.inputValue('#project_name'), 'Midnight Sessions Extended Cut');
    assert.equal(await page.textContent('.bpu-field:has(#project_name) [data-bpu-count]'), '30/12');
    assert.equal(await page.isChecked('#project_terms'), false);
    assert.equal(await page.isChecked('#project_public'), false);

    // 7. Optional visual capture for manual inspection (wide light + narrow dark + keyboard focus)
    if (process.env.SCREENSHOT_DIR) {
      fs.mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true });
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.evaluate(() => { document.activeElement?.blur(); document.querySelector('main').removeAttribute('data-theme'); });
      await frame();
      await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'wide-light.png'), fullPage: true });

      await page.setViewportSize({ width: 360, height: 900 });
      await page.evaluate(() => document.querySelector('main').setAttribute('data-theme', 'dark'));
      await page.locator('#project_public').focus();
      await frame();
      await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'narrow-dark-focus.png'), fullPage: true });
    }

    assert.deepEqual(errors, []);
    console.log('redisplay browser checks passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
