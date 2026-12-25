const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const FIXTURE_HTML = '/tmp/timbre-display-test.html';

function buildFixture() {
  const ruby = `
    require "json"
    require_relative "${ROOT}/lib/timbre_ui"
    catalog = JSON.parse(File.read("${ROOT}/catalog/display.json"))
    sections = []
    catalog.each do |name, entry|
      sections << %(<section class="tmb-stack" data-gap="md" data-test-node="\#{name}">)
      sections << %(<div data-test-case="\#{name}-example">\#{Timbre.render(entry["example"], scope: "\#{name}-ex")}</div>)
      (entry["variants"] || {}).each_with_index do |(title, node), i|
        sections << %(<div data-test-case="\#{name}-v\#{i}">\#{Timbre.render(node, scope: "\#{name}-v\#{i}")}</div>)
      end
      sections << "</section>"
    end
    css = Timbre.asset("css")
    js = Timbre.asset("js")
    html = <<~HTML
      <!doctype html>
      <html lang="en">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Timbre Display Test</title>
        <style>
          body { margin: 0; background: var(--canvas, #f7f7f5); }
          .tmb-test-shell { max-width: 960px; margin: 0 auto; padding: 16px; display: flex; flex-direction: column; gap: 20px; }
          \#{css}
        </style>
      </head>
      <body class="tmb" data-theme="light">
        <main class="tmb-test-shell">
          <h1>Timbre Display Catalog</h1>
          \#{sections.join("\\n")}
        </main>
        <script>\#{js}</script>
      </body>
      </html>
    HTML
    File.write("${FIXTURE_HTML}", html)
  `;
  execFileSync('bundle', ['exec', 'ruby', '-e', ruby], { cwd: ROOT, stdio: 'inherit' });
}

(async () => {
  buildFixture();
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e); });
    page.setDefaultTimeout(4000);

    await page.goto('file://' + FIXTURE_HTML);
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });

    // 1. WCAG 2.1 AA audit in light and dark mode + responsive overflow checks
    for (const mode of ['light', 'dark']) {
      await page.evaluate(m => { document.body.dataset.theme = m; }, mode);
      const violations = await page.evaluate(async () => {
        const res = await axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }
        });
        return res.violations.map(v => ({
          id: v.id,
          impact: v.impact,
          targets: v.nodes.slice(0, 3).map(n => n.target[0]),
          summary: v.nodes[0]?.failureSummary
        }));
      });
      assert.deepEqual(violations, [], `axe violations in ${mode} mode: ${JSON.stringify(violations, null, 2)}`);

      for (const width of [320, 375, 768, 1250]) {
        await page.setViewportSize({ width, height: 900 });
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth
        }));
        assert(
          overflow.scrollWidth <= overflow.innerWidth,
          `horizontal overflow in ${mode} mode at ${width}px: scrollWidth=${overflow.scrollWidth}`
        );
      }
    }

    await page.setViewportSize({ width: 1024, height: 900 });
    await page.evaluate(() => { document.body.dataset.theme = 'light'; });

    // 2. Test idempotence by evaluating display.js a second time
    await page.addScriptTag({ path: path.join(ROOT, 'assets/modules/display.js') });

    // 3. Alert dismissal + custom event
    const dismissed = await page.evaluate(() => new Promise(resolve => {
      const el = document.querySelector('[data-test-case="alert-example"] .tmb-alert');
      el.addEventListener('timbre:dismiss', () => resolve(true), { once: true });
      el.querySelector('[data-tmb-dismiss="alert"]').click();
    }));
    assert.equal(dismissed, true);
    assert.equal(await page.locator('[data-test-case="alert-example"] .tmb-alert').isHidden(), true);

    // 4. Code block copy (ensures line numbers excluded, live region updated, Turbo cache reset)
    const copiedInfo = await page.evaluate(async () => {
      let captured = null;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async txt => { captured = txt; } }
      });
      const block = document.querySelector('[data-test-case="code_block-example"] .tmb-code-block');
      const btn = block.querySelector('[data-tmb-copy="code"]');
      btn.click();
      await new Promise(r => setTimeout(r, 30));
      const stateAfter = btn.dataset.state;
      const labelAfter = btn.querySelector('[data-tmb-copy-label]').textContent;
      const liveAfter = block.querySelector('[data-tmb-copy-live]').textContent;
      document.dispatchEvent(new Event('turbo:before-cache'));
      const stateReset = btn.dataset.state || null;
      const labelReset = btn.querySelector('[data-tmb-copy-label]').textContent;
      return { captured, stateAfter, labelAfter, liveAfter, stateReset, labelReset };
    });
    assert.match(copiedInfo.captured, /^ffmpeg -i golden_hour_v4\.wav/);
    assert(!copiedInfo.captured.includes('1ffmpeg'), 'line numbers must not be copied');
    assert.equal(copiedInfo.stateAfter, 'copied');
    assert.equal(copiedInfo.labelAfter, 'Copied');
    assert.equal(copiedInfo.liveAfter, 'Copied to clipboard');
    assert.equal(copiedInfo.stateReset, null);
    assert.equal(copiedInfo.labelReset, 'Copy');

    // 5. Message scroller: unread jump button, scroll up/down, Home/End keys, Turbo morph
    const scroller = page.locator('[data-test-case="message_scroller-example"] .tmb-scroller');
    const jumpBtn = scroller.locator('[data-tmb-scroller-jump]');
    const viewport = scroller.locator('[data-tmb-scroller-viewport]');
    assert.equal(await jumpBtn.isVisible(), true);
    await jumpBtn.click();
    assert.equal(await jumpBtn.isHidden(), true);
    await viewport.focus();
    await page.keyboard.press('Home');
    await page.waitForTimeout(40);
    const topAfterHome = await viewport.evaluate(el => el.scrollTop);
    assert.equal(topAfterHome, 0);
    assert.equal(await jumpBtn.isVisible(), true);
    await page.keyboard.press('End');
    await page.waitForTimeout(40);
    assert.equal(await jumpBtn.isHidden(), true);

    // Simulate Turbo cache + morph replacement
    await page.evaluate(() => {
      document.dispatchEvent(new Event('turbo:before-cache'));
      const el = document.querySelector('[data-test-case="message_scroller-example"] .tmb-scroller');
      el.replaceWith(el.cloneNode(true));
      document.dispatchEvent(new Event('turbo:morph'));
    });

    // 6. Questionnaire stepped navigation + focus + list counter
    const stepped = page.locator('[data-test-case="questionnaire-example"] .tmb-questionnaire');
    assert.equal(await stepped.locator('[data-tmb-q-status]').textContent(), 'Step 1 of 2');
    assert.equal(await stepped.locator('[data-tmb-q-submit]').isHidden(), true);
    await stepped.locator('[data-tmb-q-next]').click();
    assert.equal(await stepped.locator('[data-tmb-q-status]').textContent(), 'Step 2 of 2');
    assert.equal(await stepped.locator('[data-tmb-q-submit]').isVisible(), true);
    assert.equal(await stepped.locator('[data-tmb-q-step="0"]').isHidden(), true);
    assert.equal(await stepped.locator('[data-tmb-q-step="1"]').isVisible(), true);
    const focusedInsideStep2 = await page.evaluate(() => {
      const s2 = document.querySelector('[data-test-case="questionnaire-example"] [data-tmb-q-step="1"]');
      return s2.contains(document.activeElement);
    });
    assert.equal(focusedInsideStep2, true);
    await stepped.locator('[data-tmb-q-prev]').click();
    assert.equal(await stepped.locator('[data-tmb-q-status]').textContent(), 'Step 1 of 2');

    // List questionnaire live count update
    const listQ = page.locator('[data-test-case="questionnaire-v0"] .tmb-questionnaire');
    assert.equal(await listQ.locator('[data-tmb-q-status]').textContent(), '0 / 1 answered');
    await listQ.locator('label.tmb-q-option').first().click();
    assert.equal(await listQ.locator('[data-tmb-q-status]').textContent(), '1 / 1 answered');

    // 7. Trace native <details> keyboard toggle
    const firstStep = page.locator('[data-test-case="trace-example"] details.tmb-trace-step').first();
    assert.equal(await firstStep.evaluate(el => el.open), false);
    await firstStep.locator('summary').focus();
    await page.keyboard.press('Enter');
    assert.equal(await firstStep.evaluate(el => el.open), true);

    assert.deepEqual(errors, []);
    console.log('PASS: display module axe WCAG 2.1 AA (light/dark), responsive 320-1250px, alert, code_block, message_scroller, questionnaire, trace, Turbo lifecycle');
  } finally {
    await browser.close();
    if (fs.existsSync(FIXTURE_HTML)) fs.unlinkSync(FIXTURE_HTML);
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
