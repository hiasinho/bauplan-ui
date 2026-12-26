// Browser checks for server-hidden layouts and text: computed display, script reveal,
// stack dividers around hidden siblings and the empty text placeholder.
// Run: node test/modules/visibility.cjs
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');

const bundle = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require "json"
  require_relative "lib/bauplan_ui"
  text = ->(value, **props) { {ui: :text, text: value, **props} }
  layouts = %w[stack grid cluster split].map do |ui|
    {ui: ui, id: ui, hidden: true, align: "center", justify: "between", children: [text.(ui), text.("second")]}
  end
  dividers = {ui: :stack, id: "dividers", dividers: true, children: [
    text.("Alpha", id: "a"),
    {ui: :hidden_field, name: "token", value: "x"},
    {ui: :stack, id: "b", children: [text.("Bravo")]},
    {ui: :cluster, id: "c", children: [text.("Charlie")]},
    text.("Delta", id: "d")
  ]}
  status = text.("", id: "status", role: "muted", hidden: true)
  html = BauplanUI.render({ui: :stack, id: "page", children: [*layouts, status, dividers]})
  puts JSON.generate({html: html, css: BauplanUI.asset("css")})
`], { cwd: root, encoding: 'utf8' }));

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  try {
    // Server state needs no script.
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 720, height: 800 } });
    const page = await context.newPage();
    // An unlayered host rule must not reveal a hidden wrapper.
    await page.setContent(`<!doctype html><html lang="en"><head><style>${bundle.css}
      .bpu-stack,.bpu-grid,.bpu-cluster,.bpu-split { display:flex!important } .bpu-text { display:block }
      </style></head><body><main class="bpu">${bundle.html}</main></body></html>`);
    const display = id => page.locator(`#${id}`).evaluate(el => getComputedStyle(el).display);
    const hide = (id, hidden) => page.locator(`#${id}`).evaluate((el, value) => { el.hidden = value; }, hidden);
    for (const id of ['stack', 'grid', 'cluster', 'split', 'status']) {
      assert.equal(await display(id), 'none', `${id} is visible`);
      await hide(id, false);
      assert.notEqual(await display(id), 'none', `${id} did not reveal`);
      await hide(id, true);
      assert.equal(await display(id), 'none', `${id} did not hide again`);
    }
    await page.locator('#status').evaluate(el => { el.textContent = 'Saved'; el.hidden = false; });
    assert(await page.getByText('Saved', { exact: true }).isVisible());
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'visibility-status.png') });

    // Every combination: exactly one divider between neighbouring visible sections.
    const ids = ['a', 'b', 'c', 'd'];
    for (let mask = 0; mask < 16; mask++) {
      for (const [i, id] of ids.entries()) await hide(id, !(mask & (1 << i)));
      const flow = await page.locator('#dividers').evaluate(el => [...el.children]
        .filter(child => getComputedStyle(child).display !== 'none' && child.type !== 'hidden')
        .map(child => child.classList.contains('bpu-divider') ? '|' : child.id).join(''));
      assert.equal(flow, ids.filter((_, i) => mask & (1 << i)).join('|'), `mask ${mask}`);
    }
    await context.close();
    console.log('visibility: ok');
  } finally {
    await browser.close();
  }
})();
